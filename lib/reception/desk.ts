import { dbService, SlotTakenError } from '@/lib/supabase/db';
import { accessBlockFor } from '@/lib/subscription/access-rules';
import { receptionFlags } from '@/lib/appointments/reception-settings';
import { markArrival, markClientConfirmed } from '@/lib/appointments/reception';
import { formatServiceNames, resolveAppointmentServices, sumDurationMinutes } from '@/lib/appointments/services';
import { getAvailableSlots, minutesToTime, timeToMinutes } from '@/lib/appointments/slots';
import { ruleForDate } from '@/lib/appointments/day-rule';
import {
  bookingLocationId, cityForNotice, isMultiPlace, placeOfAppointment, resolveLocation,
} from '@/lib/locations/places';
import { normalizeWhatsapp } from '@/lib/whatsapp';
import { pushToProfessional } from '@/lib/push/send';
import { deskCancelledPush, deskRescheduledPush, newBookingPush, type PushPayload } from '@/lib/push/messages';
import { accessVersionOf, readReceptionAccessToken, receptionAccessUrl } from './access';
import type { Appointment, AppointmentStatus, Professional, Service, Setting } from '@/types/database';

/**
 * TELA DA RECEPÇÃO — as regras, sem tela nem cookie.
 *
 * A recepção entra por um link (lib/reception/access.ts), não pela conta da
 * profissional. Tudo o que ela enxerga e faz passa por este arquivo, e ele só
 * sabe fazer isto:
 *
 *   ver a agenda de um dia      nome, WhatsApp, serviço, horário, local, situação
 *   marcar "Chegou"             avisa o celular da profissional
 *   marcar "Cliente confirmou"
 *   confirmar um pedido         o horário pendente passa a confirmado
 *   agendar em horário livre    entra confirmado, como o agendamento manual
 *   remarcar para horário livre
 *   cancelar                    a vaga volta para a agenda
 *
 * O que NÃO sai daqui, de propósito: valores, formas de pagamento,
 * observações do atendimento, faturamento, a lista de clientes, produtos,
 * configurações. `toDeskAppointment` escolhe campo por campo o que vai para o
 * aparelho da recepção — um campo novo no agendamento não vaza sozinho.
 *
 * As ações (app/actions/reception-desk.ts) só conferem o link e chamam isto.
 */

/* ── Quem entra ──────────────────────────────────────────────────────────── */

export type DeskAccess =
  | { ok: true; professionalId: string; professional: Professional; settings: Setting }
  /** `invalid` = link que não existe; `off` = acesso desligado, link trocado ou conta parada. */
  | { ok: false; reason: 'invalid' | 'off' };

export async function resolveDeskAccess(token: unknown): Promise<DeskAccess> {
  const parsed = readReceptionAccessToken(typeof token === 'string' ? token : null);
  if (!parsed) return { ok: false, reason: 'invalid' };

  const [professional, settings] = await Promise.all([
    dbService.getProfessionalById(parsed.professionalId).catch(() => null),
    dbService.getSettingsByProfessional(parsed.professionalId).catch(() => null),
  ]);
  if (!professional || professional.deleted_at) return { ok: false, reason: 'invalid' };
  // Precisa do "Chegou" ligado e do acesso ligado (receptionFlags junta os dois).
  if (!settings || !receptionFlags(settings).access) return { ok: false, reason: 'off' };
  // "Trocar o link" somou 1 na versão: o link antigo carrega a versão velha.
  if (accessVersionOf(settings) !== parsed.version) return { ok: false, reason: 'off' };
  // Conta com teste vencido ou pausada não opera pelo painel; pela recepção também não.
  if (accessBlockFor(professional) !== null) return { ok: false, reason: 'off' };

  return { ok: true, professionalId: professional.id, professional, settings };
}

/* ── O link, visto do painel da profissional ─────────────────────────────── */

export interface DeskAccessState {
  enabled: boolean;
  /** O link para copiar. `null` com o acesso desligado (ou sem SESSION_SECRET). */
  url: string | null;
}

export function deskAccessState(professionalId: string, settings: Setting | null | undefined): DeskAccessState {
  const enabled = !!settings?.reception_access;
  return { enabled, url: enabled ? receptionAccessUrl(professionalId, accessVersionOf(settings)) : null };
}

const NOT_READY = 'O acesso da recepção ainda está sendo ativado nesta conta. Tente de novo em alguns minutos.';

type AccessResult = ({ success: true } & DeskAccessState) | { success: false; error: string };

/**
 * Liga ou desliga o botão "Chegou". Desligar não apaga o que já foi marcado,
 * e desliga junto a tela da recepção (ela existe para marcar a chegada): quem
 * religar o botão depois não reabre o link sem querer.
 */
export async function setDeskArrival(
  professionalId: string,
  enabled: boolean,
): Promise<{ success: true; enabled: boolean } | { success: false; error: string }> {
  const on = enabled === true;
  const saved = await dbService.upsertSettings({
    professional_id: professionalId,
    reception_arrival: on,
    ...(on ? {} : { reception_access: false }),
  });
  // Coluna ausente (migração v63 pendente) não derruba o salvamento: confere se pegou.
  if (saved?.reception_arrival !== on) return { success: false, error: NOT_READY };
  return { success: true, enabled: on };
}

/** Liga ou desliga o link. Ligar também liga o "Chegou": a tela da recepção existe para ele. */
export async function setDeskAccess(professionalId: string, enabled: boolean): Promise<AccessResult> {
  const saved = await dbService.upsertSettings({
    professional_id: professionalId,
    reception_access: enabled === true,
    ...(enabled === true ? { reception_arrival: true } : {}),
  });
  // Coluna ausente (migração v63 pendente) não derruba o salvamento: confere se pegou.
  if (saved?.reception_access !== (enabled === true)) return { success: false, error: NOT_READY };
  return { success: true, ...deskAccessState(professionalId, saved) };
}

/** Troca o link: o antigo para de funcionar na hora, em qualquer aparelho. */
export async function rotateDeskAccess(professionalId: string): Promise<AccessResult> {
  const current = await dbService.getSettingsByProfessional(professionalId);
  const next = accessVersionOf(current) + 1;
  const saved = await dbService.upsertSettings({ professional_id: professionalId, reception_access_version: next });
  if (saved?.reception_access_version !== next) return { success: false, error: NOT_READY };
  return { success: true, ...deskAccessState(professionalId, saved) };
}

/* ── Relógio e validação ─────────────────────────────────────────────────── */

/** Hoje e a hora de agora em São Paulo — o servidor roda em UTC. */
export function saoPauloClock(now: Date = new Date()): { todayISO: string; minutes: number } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(now);
  const get = (type: string) => parts.find(p => p.type === type)?.value ?? '';
  return {
    todayISO: `${get('year')}-${get('month')}-${get('day')}`,
    minutes: Number(get('hour')) * 60 + Number(get('minute')),
  };
}

export function isISODate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T12:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

export function isHHMM(value: unknown): value is string {
  return typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

export function addDaysISO(iso: string, days: number): string {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Até quando a recepção agenda (e até onde ela navega para a frente). */
export const DESK_DAYS_AHEAD = 366;
/** Quanto ela olha para trás (conferir quem veio ontem, por exemplo). */
export const DESK_DAYS_BACK = 31;

/* ── O que vai para o aparelho da recepção ───────────────────────────────── */

export interface DeskAppointment {
  id: string;
  date: string; // YYYY-MM-DD
  start: string; // HH:MM
  end: string; // HH:MM
  status: AppointmentStatus;
  clientName: string;
  /** Só dígitos, com DDI: é por ele que a recepção chama o cliente. */
  clientWhatsapp: string;
  /** "Corte + Barba" */
  services: string;
  /** Nome do local — só para quem atende em mais de um. */
  place: string | null;
  clientConfirmed: boolean;
  arrived: boolean;
}

export interface DeskService {
  id: string;
  name: string;
  minutes: number;
}

/** Campo por campo, de propósito (ver o comentário do topo). */
export function toDeskAppointment(appt: Appointment, services: Service[], place: string | null): DeskAppointment {
  return {
    id: appt.id,
    date: appt.date,
    start: (appt.start_time || '').substring(0, 5),
    end: (appt.end_time || '').substring(0, 5),
    status: appt.status,
    clientName: (appt.client_name || '').trim(),
    clientWhatsapp: (appt.client_whatsapp || '').replace(/\D/g, ''),
    services: formatServiceNames(resolveAppointmentServices(appt, services)) || appt.service?.name || '',
    place: place || null,
    clientConfirmed: appt.status === 'confirmed' && !!appt.client_confirmed_at,
    arrived: appt.status === 'confirmed' && !!appt.arrived_at,
  };
}

/** Dados para dizer onde é cada horário (só quem atende em mais de um lugar precisa). */
async function placeContext(professionalId: string) {
  const locations = await dbService.getLocationsByProfessional(professionalId).catch(() => []);
  if (!isMultiPlace(locations)) return { multi: false as const, locations, rules: [], extraDays: [] };
  const [rules, extraDays] = await Promise.all([
    dbService.getAvailabilityRulesByProfessional(professionalId).catch(() => []),
    dbService.getExtraDaysByProfessional(professionalId).catch(() => []),
  ]);
  return { multi: true as const, locations, rules, extraDays };
}

type PlaceContext = Awaited<ReturnType<typeof placeContext>>;

const placeNameOf = (appt: Appointment, ctx: PlaceContext): string | null =>
  ctx.multi ? (placeOfAppointment(appt, ctx.rules, ctx.extraDays, ctx.locations)?.name || null) : null;

/** A agenda de UM dia, em ordem de horário. Cancelados e a lixeira ficam de fora. */
export async function deskDay(professionalId: string, dateISO: string): Promise<DeskAppointment[]> {
  if (!isISODate(dateISO)) return [];
  const [appts, services, ctx] = await Promise.all([
    dbService.getAppointmentsByProfessionalAndDate(professionalId, dateISO),
    dbService.getServicesByProfessional(professionalId).catch(() => []),
    placeContext(professionalId),
  ]);
  return appts
    .filter(a => !a.deleted_at && a.status !== 'cancelled')
    .sort((a, b) => a.start_time.localeCompare(b.start_time))
    .map(a => toDeskAppointment(a, services, placeNameOf(a, ctx)));
}

/** Os serviços que a recepção pode marcar: os ativos, com nome e duração. Sem preço. */
export async function deskServices(professionalId: string): Promise<DeskService[]> {
  const services = await dbService.getServicesByProfessional(professionalId).catch(() => []);
  return services
    .filter(s => s.is_active)
    .map(s => ({ id: s.id, name: s.name, minutes: s.duration_minutes }));
}

/* ── Chegada e confirmação ───────────────────────────────────────────────── */

type Push = (professionalId: string, payload: PushPayload) => Promise<number>;
type Fail = { success: false; error: string };
const fail = (error: string): Fail => ({ success: false, error });

const NOT_FOUND = 'Agendamento não encontrado. Atualize a tela.';

async function ownAppointment(professionalId: string, appointmentId: unknown): Promise<Appointment | null> {
  if (typeof appointmentId !== 'string' || !appointmentId || appointmentId.length > 80) return null;
  const appt = await dbService.getAppointmentById(appointmentId).catch(() => null);
  if (!appt || appt.deleted_at || appt.professional_id !== professionalId) return null;
  return appt;
}

/** O horário como a recepção vê, depois de uma mudança. */
async function viewOf(professionalId: string, appt: Appointment): Promise<DeskAppointment> {
  const [services, ctx] = await Promise.all([
    dbService.getServicesByProfessional(professionalId).catch(() => []),
    placeContext(professionalId),
  ]);
  return toDeskAppointment(appt, services, placeNameOf(appt, ctx));
}

/**
 * "Chegou" pela tela da recepção. Diferente do painel, aqui o dia é conferido
 * no servidor: a chegada só se marca no dia do atendimento. Desfazer vale sempre.
 */
export async function deskSetArrived(
  professionalId: string,
  appointmentId: unknown,
  arrived: boolean,
  opts: { push?: Push; now?: Date } = {},
): Promise<{ success: true; appointment: DeskAppointment; notified: number } | Fail> {
  const appt = await ownAppointment(professionalId, appointmentId);
  if (!appt) return fail(NOT_FOUND);
  if (arrived && !appt.arrived_at && appt.date !== saoPauloClock(opts.now).todayISO) {
    return fail('A chegada só se marca no dia do atendimento.');
  }
  const res = await markArrival(professionalId, appt.id, arrived === true, opts);
  if (!res.success) return res;
  return { success: true, appointment: await viewOf(professionalId, res.appointment), notified: res.notified };
}

export async function deskSetClientConfirmed(
  professionalId: string,
  appointmentId: unknown,
  confirmed: boolean,
  opts: { now?: Date } = {},
): Promise<{ success: true; appointment: DeskAppointment } | Fail> {
  const appt = await ownAppointment(professionalId, appointmentId);
  if (!appt) return fail(NOT_FOUND);
  const res = await markClientConfirmed(professionalId, appt.id, confirmed === true, opts);
  if (!res.success) return res;
  return { success: true, appointment: await viewOf(professionalId, res.appointment) };
}

/* ── Horários livres ─────────────────────────────────────────────────────── */

/**
 * Os horários livres de um dia para um atendimento desta duração. É a mesma
 * conta da agenda (expediente, intervalo, bloqueios, outros agendamentos e a
 * folga entre eles), sem a antecedência mínima da página pública — quem está
 * marcando é a equipe. Hoje, só de agora em diante.
 */
export async function deskFreeTimes(
  professionalId: string,
  dateISO: string,
  durationMinutes: number,
  opts: { now?: Date; ignoreAppointmentId?: string } = {},
): Promise<string[]> {
  const clock = saoPauloClock(opts.now);
  if (!isISODate(dateISO) || dateISO < clock.todayISO || dateISO > addDaysISO(clock.todayISO, DESK_DAYS_AHEAD)) return [];
  if (!(durationMinutes > 0) || durationMinutes > 24 * 60) return [];
  const slots = await getAvailableSlots(professionalId, dateISO, Math.round(durationMinutes), {
    ignoreNotice: true,
    ignoreAppointmentId: opts.ignoreAppointmentId,
  });
  return slots
    .filter(s => s.isAvailable)
    .map(s => s.time)
    .filter(t => dateISO > clock.todayISO || timeToMinutes(t) >= clock.minutes);
}

/** Os serviços escolhidos, conferidos: todos desta conta e ativos. */
async function pickServices(professionalId: string, serviceIds: unknown): Promise<Service[] | null> {
  const ids = Array.isArray(serviceIds)
    ? [...new Set(serviceIds.filter((x): x is string => typeof x === 'string' && !!x && x.length <= 80))].slice(0, 8)
    : [];
  if (!ids.length) return null;
  const services = await dbService.getServicesByIds(ids).catch(() => []);
  if (services.length !== ids.length) return null;
  if (services.some(s => s.professional_id !== professionalId || !s.is_active)) return null;
  return services;
}

export async function deskFreeTimesForServices(
  professionalId: string,
  dateISO: string,
  serviceIds: unknown,
  opts: { now?: Date } = {},
): Promise<{ success: true; times: string[]; minutes: number } | Fail> {
  const services = await pickServices(professionalId, serviceIds);
  if (!services) return fail('Escolha o serviço.');
  const minutes = sumDurationMinutes(services);
  return { success: true, times: await deskFreeTimes(professionalId, dateISO, minutes, opts), minutes };
}

/* ── Agendar, remarcar, cancelar ─────────────────────────────────────────── */

/** O local que o agendamento recebe naquela data (`undefined` = conta de um lugar só: não mexe na coluna). */
function locationForDate(dateISO: string, ctx: PlaceContext): string | null | undefined {
  return ctx.multi ? bookingLocationId(dateISO, ctx.rules, ctx.extraDays, ctx.locations) : undefined;
}

export interface DeskBookInput {
  serviceIds: string[];
  clientName: string;
  clientWhatsapp: string;
  date: string;
  startTime: string;
}

/**
 * A recepção marca um horário. Só em horário livre da agenda (sem encaixe por
 * cima de outro atendimento) e já confirmado, como o agendamento manual do
 * painel. A mensagem automática de confirmação segue o que a conta já tem
 * ligado — este arquivo não envia nada ao cliente.
 */
export async function deskBook(
  professionalId: string,
  input: DeskBookInput,
  opts: { push?: Push; now?: Date } = {},
): Promise<{ success: true; appointment: DeskAppointment } | Fail> {
  const name = String(input?.clientName ?? '').trim().replace(/\s+/g, ' ');
  if (name.length < 2 || name.length > 80) return fail('Escreva o nome do cliente.');
  const phone = normalizeWhatsapp(String(input?.clientWhatsapp ?? ''));
  if (phone.length < 12 || phone.length > 13) return fail('Confira o WhatsApp do cliente, com DDD.');
  if (!isISODate(input?.date) || !isHHMM(input?.startTime)) return fail('Escolha o dia e o horário.');

  const services = await pickServices(professionalId, input.serviceIds);
  if (!services) return fail('Escolha o serviço. Se ele sumiu da lista, atualize a tela.');
  const duration = sumDurationMinutes(services);

  // Mesma lista que a tela mostrou, conferida de novo na hora de gravar.
  const free = await deskFreeTimes(professionalId, input.date, duration, { now: opts.now });
  if (!free.includes(input.startTime)) return fail('Esse horário não está mais livre. Escolha outro.');

  const ctx = await placeContext(professionalId);
  const locationId = locationForDate(input.date, ctx);
  const end = minutesToTime(timeToMinutes(input.startTime) + duration);

  let created: Appointment;
  try {
    created = await dbService.createAppointment({
      professional_id: professionalId,
      service_id: services[0].id,
      service_ids: services.length > 1 ? services.map(s => s.id) : null,
      client_id: null,
      client_name: name,
      client_whatsapp: phone,
      client_email: null,
      date: input.date,
      start_time: `${input.startTime}:00`,
      end_time: `${end}:00`,
      notes: null,
      cancellation_reason: null,
      payment_method: null,
      ...(locationId !== undefined ? { location_id: locationId } : {}),
    });
  } catch (e) {
    if (e instanceof SlotTakenError) return fail('Esse horário não está mais livre. Escolha outro.');
    throw e;
  }
  // Marcado pela equipe: entra confirmado.
  const confirmed = await dbService.updateAppointmentStatus(created.id, 'confirmed', undefined, professionalId).catch(() => null);
  const saved = confirmed ?? created;
  // Deixa o cliente na base (não sobrescreve quem já existe).
  await dbService.upsertWhatsAppClient(professionalId, phone, name).catch(() => {});

  // O aviso de sempre de agendamento novo, sem valor.
  const place = ctx.multi ? resolveLocation(saved.location_id ?? locationId ?? null, ctx.locations) : null;
  await (opts.push ?? pushToProfessional)(professionalId, newBookingPush({
    clientName: name,
    serviceNames: services.map(s => s.name),
    date: input.date,
    startTime: input.startTime,
    city: cityForNotice(place),
  })).catch(() => 0);

  return { success: true, appointment: toDeskAppointment(saved, services, place?.name || null) };
}

/**
 * Aceita um horário pendente (conta com confirmação manual): passa a
 * "Confirmado", como o botão de confirmar do painel. É a partir daí que as
 * mensagens automáticas da conta contam esse horário — nada é enviado daqui.
 */
export async function deskConfirm(
  professionalId: string,
  appointmentId: unknown,
): Promise<{ success: true; appointment: DeskAppointment } | Fail> {
  const appt = await ownAppointment(professionalId, appointmentId);
  if (!appt) return fail(NOT_FOUND);
  if (appt.status === 'confirmed') return { success: true, appointment: await viewOf(professionalId, appt) };
  if (appt.status !== 'pending') return fail('Este horário não está mais esperando confirmação.');
  const saved = await dbService.updateAppointmentStatus(appt.id, 'confirmed', undefined, professionalId);
  if (!saved) return fail(NOT_FOUND);
  await dbService.syncAppointmentRevenue(appt.id).catch(() => {});
  return { success: true, appointment: await viewOf(professionalId, saved) };
}

/** Só horário que ainda vai acontecer pode ser remarcado ou cancelado pela recepção. */
const isOpen = (appt: Appointment) => appt.status === 'pending' || appt.status === 'confirmed';

export async function deskFreeTimesForAppointment(
  professionalId: string,
  appointmentId: unknown,
  dateISO: string,
  opts: { now?: Date } = {},
): Promise<{ success: true; times: string[]; minutes: number } | Fail> {
  const appt = await ownAppointment(professionalId, appointmentId);
  if (!appt || !isOpen(appt)) return fail(NOT_FOUND);
  const minutes = Math.max(5, timeToMinutes(appt.end_time) - timeToMinutes(appt.start_time));
  const times = await deskFreeTimes(professionalId, dateISO, minutes, { now: opts.now, ignoreAppointmentId: appt.id });
  return { success: true, times, minutes };
}

/** Remarca para outro horário livre, com a mesma duração. As marcas de presença voltam a zero. */
export async function deskReschedule(
  professionalId: string,
  appointmentId: unknown,
  dateISO: string,
  startTime: string,
  opts: { push?: Push; now?: Date } = {},
): Promise<{ success: true; appointment: DeskAppointment } | Fail> {
  const appt = await ownAppointment(professionalId, appointmentId);
  if (!appt) return fail(NOT_FOUND);
  if (!isOpen(appt)) return fail('Este horário não está mais ativo.');
  if (!isISODate(dateISO) || !isHHMM(startTime)) return fail('Escolha o dia e o horário.');
  const from = { date: appt.date, time: appt.start_time.substring(0, 5) };
  if (from.date === dateISO && from.time === startTime) return fail('Esse já é o horário marcado.');

  const duration = Math.max(5, timeToMinutes(appt.end_time) - timeToMinutes(appt.start_time));
  const free = await deskFreeTimes(professionalId, dateISO, duration, { now: opts.now, ignoreAppointmentId: appt.id });
  if (!free.includes(startTime)) return fail('Esse horário não está mais livre. Escolha outro.');

  const ctx = await placeContext(professionalId);
  // Outro dia: o local passa a ser o do dia novo. No mesmo dia, fica como estava.
  const newLocation = from.date !== dateISO ? locationForDate(dateISO, ctx) : undefined;
  const end = minutesToTime(timeToMinutes(startTime) + duration);
  const saved = await dbService.updateAppointment(appt.id, {
    date: dateISO,
    start_time: `${startTime}:00`,
    end_time: `${end}:00`,
    ...(newLocation !== undefined ? { location_id: newLocation } : {}),
  }, professionalId);
  if (!saved) return fail(NOT_FOUND);
  await dbService.syncAppointmentRevenue(appt.id).catch(() => {});

  const services = await dbService.getServicesByProfessional(professionalId).catch(() => []);
  await (opts.push ?? pushToProfessional)(professionalId, deskRescheduledPush({
    appointmentId: appt.id,
    clientName: saved.client_name,
    serviceNames: resolveAppointmentServices(saved, services).map(s => s.name),
    fromDate: from.date,
    fromTime: from.time,
    toDate: dateISO,
    toTime: startTime,
  })).catch(() => 0);

  return { success: true, appointment: toDeskAppointment(saved, services, placeNameOf(saved, ctx)) };
}

/** Cancela. A vaga volta para a agenda e o celular da profissional avisa. */
export async function deskCancel(
  professionalId: string,
  appointmentId: unknown,
  reason: unknown,
  opts: { push?: Push } = {},
): Promise<{ success: true } | Fail> {
  const appt = await ownAppointment(professionalId, appointmentId);
  if (!appt) return fail(NOT_FOUND);
  if (!isOpen(appt)) return fail('Este horário não está mais ativo.');
  const why = (typeof reason === 'string' ? reason : '').trim().replace(/\s+/g, ' ').slice(0, 140);

  const saved = await dbService.updateAppointmentStatus(
    appt.id, 'cancelled', why ? `Cancelado pela recepção: ${why}` : 'Cancelado pela recepção', professionalId,
  );
  if (!saved) return fail(NOT_FOUND);
  await dbService.syncAppointmentRevenue(appt.id).catch(() => {});

  const services = await dbService.getServicesByProfessional(professionalId).catch(() => []);
  await (opts.push ?? pushToProfessional)(professionalId, deskCancelledPush({
    appointmentId: appt.id,
    clientName: appt.client_name,
    serviceNames: resolveAppointmentServices(appt, services).map(s => s.name),
    date: appt.date,
    startTime: appt.start_time.substring(0, 5),
    reason: why,
  })).catch(() => 0);

  return { success: true };
}

/* ── Achar um cliente pelo nome ou pelo número ───────────────────────────── */

const fold = (s: string) =>
  (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

export interface DeskClient {
  name: string;
  whatsapp: string;
}

/**
 * Sugestões para o formulário de agendar: no máximo 6, a partir de 3 letras
 * (ou 4 números). A lista de clientes inteira nunca vai para o aparelho.
 */
export async function deskSearchClients(professionalId: string, query: unknown): Promise<DeskClient[]> {
  const raw = typeof query === 'string' ? query.slice(0, 60) : '';
  const text = fold(raw);
  const digits = raw.replace(/\D/g, '');
  const byName = text.replace(/[^a-z]/g, '').length >= 3;
  const byPhone = digits.length >= 4;
  if (!byName && !byPhone) return [];

  const clients = await dbService.getClientsByProfessional(professionalId).catch(() => []);
  const found: DeskClient[] = [];
  for (const c of clients) {
    if (c.deleted_at) continue;
    const hit = (byName && fold(c.name).includes(text)) || (byPhone && (c.whatsapp || '').includes(digits));
    if (!hit) continue;
    found.push({ name: c.name, whatsapp: (c.whatsapp || '').replace(/\D/g, '') });
    if (found.length >= 6) break;
  }
  return found;
}

/** Dia em que ela atende? Serve para a tela dizer "sem expediente" em vez de "sem horário livre". */
export async function deskWorksOn(professionalId: string, dateISO: string): Promise<boolean> {
  if (!isISODate(dateISO)) return false;
  const [rules, extraDays] = await Promise.all([
    dbService.getAvailabilityRulesByProfessional(professionalId).catch(() => []),
    dbService.getExtraDaysByProfessional(professionalId).catch(() => []),
  ]);
  return !!ruleForDate(dateISO, rules, extraDays);
}
