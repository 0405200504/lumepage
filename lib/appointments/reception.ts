import { dbService } from '@/lib/supabase/db';
import { pushToProfessional } from '@/lib/push/send';
import { clientArrivedPush, rescheduleRequestedPush, type PushPayload } from '@/lib/push/messages';
import { resolveAppointmentServices } from '@/lib/appointments/services';
import type { Appointment } from '@/types/database';

/**
 * RECEPÇÃO — as regras, sem tela nem sessão (quem autoriza é a ação).
 *
 *   cliente confirmou  →  marcado no painel ou pelo link do lembrete
 *   chegou             →  marcado no painel; o celular da profissional avisa
 *   pediu p/ reagendar →  pelo botão ou pelo link do lembrete (opcional, v62):
 *                         o horário é cancelado e o celular dela avisa
 *
 * As duas primeiras não mudam `status`: são marcas por cima de um horário
 * confirmado. Só o pedido de reagendar cancela — e só ele.
 */

type Result =
  | { success: true; appointment: Appointment; notified: number }
  | { success: false; error: string };

const NOT_READY = 'A recepção ainda está sendo ativada nesta conta. Tente de novo em alguns minutos.';
const NOT_FOUND = 'Agendamento não encontrado.';

type Push = (professionalId: string, payload: PushPayload) => Promise<number>;

async function ownAppointment(professionalId: string, appointmentId: string): Promise<Appointment | null> {
  const appt = await dbService.getAppointmentById(appointmentId);
  if (!appt || appt.deleted_at || appt.professional_id !== professionalId) return null;
  return appt;
}

/**
 * Marca (ou desfaz) a chegada. Ao marcar, avisa o celular da profissional —
 * uma vez só: marcar de novo um cliente que já chegou não repete o aviso.
 */
export async function markArrival(
  professionalId: string,
  appointmentId: string,
  arrived: boolean,
  opts: { push?: Push; now?: Date } = {},
): Promise<Result> {
  const appt = await ownAppointment(professionalId, appointmentId);
  if (!appt) return { success: false, error: NOT_FOUND };

  if (arrived) {
    if (appt.status !== 'confirmed') {
      return { success: false, error: 'Só dá para marcar a chegada de um horário confirmado.' };
    }
    if (appt.arrived_at) return { success: true, appointment: appt, notified: 0 };
  } else if (!appt.arrived_at) {
    return { success: true, appointment: appt, notified: 0 };
  }

  const saved = await dbService.setAppointmentPresence(appointmentId, professionalId, {
    arrived_at: arrived ? (opts.now ?? new Date()).toISOString() : null,
  });
  if (saved === 'missing') return { success: false, error: NOT_READY };
  if (!saved) return { success: false, error: NOT_FOUND };

  let notified = 0;
  if (arrived) {
    const services = await dbService.getServicesByProfessional(professionalId).catch(() => []);
    const names = resolveAppointmentServices(saved, services).map(s => s.name);
    const payload = clientArrivedPush({
      appointmentId,
      clientName: saved.client_name,
      serviceNames: names.length ? names : [saved.service?.name || ''],
      date: saved.date,
      startTime: saved.start_time.substring(0, 5),
    });
    // O aviso nunca derruba a marcação: se o envio falhar, a chegada fica marcada.
    notified = Number(await (opts.push ?? pushToProfessional)(professionalId, payload).catch(() => 0)) || 0;
  }
  return { success: true, appointment: saved, notified };
}

/** Marca (ou desfaz) "cliente confirmou" pelo painel — quando ele respondeu no WhatsApp, por exemplo. */
export async function markClientConfirmed(
  professionalId: string,
  appointmentId: string,
  confirmed: boolean,
  opts: { now?: Date } = {},
): Promise<Result> {
  const appt = await ownAppointment(professionalId, appointmentId);
  if (!appt) return { success: false, error: NOT_FOUND };

  if (confirmed) {
    if (appt.status !== 'confirmed') {
      return { success: false, error: 'Confirme o horário no painel antes de marcar a resposta do cliente.' };
    }
    if (appt.client_confirmed_at) return { success: true, appointment: appt, notified: 0 };
  } else if (!appt.client_confirmed_at) {
    return { success: true, appointment: appt, notified: 0 };
  }

  const saved = await dbService.setAppointmentPresence(appointmentId, professionalId, {
    client_confirmed_at: confirmed ? (opts.now ?? new Date()).toISOString() : null,
  });
  if (saved === 'missing') return { success: false, error: NOT_READY };
  if (!saved) return { success: false, error: NOT_FOUND };
  return { success: true, appointment: saved, notified: 0 };
}

/** Como a página pública de confirmação encontra o horário. */
export type PresenceState =
  /** dá para confirmar */
  | 'open'
  /** já está confirmado pelo cliente */
  | 'confirmed'
  /** cancelado, finalizado, falta ou de um dia que já passou */
  | 'inactive';

export function presenceStateOf(
  appt: Pick<Appointment, 'status' | 'date' | 'client_confirmed_at' | 'arrived_at' | 'deleted_at'>,
  todayISO: string,
): PresenceState {
  if (appt.deleted_at) return 'inactive';
  if (appt.status !== 'pending' && appt.status !== 'confirmed') return 'inactive';
  if (appt.date < todayISO) return 'inactive';
  return appt.client_confirmed_at || appt.arrived_at ? 'confirmed' : 'open';
}

/**
 * O cliente tocou em "Confirmar presença" na página do link. Quem chama já
 * validou a assinatura do link; aqui só se confere o horário em si.
 */
export async function confirmPresenceByClient(
  appointmentId: string,
  todayISO: string,
  opts: { now?: Date } = {},
): Promise<{ success: true; state: 'confirmed' } | { success: false; state: 'inactive' | 'error'; error: string }> {
  const appt = await dbService.getAppointmentById(appointmentId);
  const state = appt ? presenceStateOf(appt, todayISO) : 'inactive';
  if (!appt || state === 'inactive') {
    return { success: false, state: 'inactive', error: 'Este horário não está mais ativo.' };
  }
  if (state === 'confirmed') return { success: true, state: 'confirmed' };

  const saved = await dbService.setAppointmentPresence(appointmentId, appt.professional_id, {
    client_confirmed_at: (opts.now ?? new Date()).toISOString(),
  });
  if (saved === 'missing' || !saved) {
    return { success: false, state: 'error', error: 'Não foi possível confirmar agora. Tente de novo em instantes.' };
  }
  return { success: true, state: 'confirmed' };
}

/* ── Reagendar pelo lembrete (opcional — settings.reception_reschedule, migração v62) ── */

/** O motivo que fica gravado no horário quando é o cliente que pede para reagendar. */
export const RESCHEDULE_REASON = 'Cliente pediu para reagendar pelo lembrete';

export type RescheduleState =
  /** dá para liberar o horário */
  | 'open'
  /** o cliente já pediu (o horário já foi liberado por este caminho) */
  | 'requested'
  /** cancelado por outro motivo, finalizado, falta, já chegou, ou o horário já passou */
  | 'inactive';

/** "HH:MM" de agora em São Paulo — o servidor roda em UTC. */
export function timeInSaoPaulo(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(now);
  const part = (type: string) => (parts.find(p => p.type === type)?.value ?? '00').padStart(2, '0');
  // Algumas versões escrevem a meia-noite como "24".
  return `${part('hour') === '24' ? '00' : part('hour')}:${part('minute')}`;
}

/**
 * O cliente ainda pode reagendar este horário sozinho? `nowHHMM` (hora de São
 * Paulo) fecha a porta para o horário de hoje que já começou: reagendar depois
 * da hora é falta, e isso quem decide é a profissional.
 */
export function rescheduleStateOf(
  appt: Pick<Appointment, 'status' | 'date' | 'start_time' | 'arrived_at' | 'deleted_at' | 'cancellation_reason'>,
  todayISO: string,
  nowHHMM?: string,
): RescheduleState {
  if (appt.deleted_at) return 'inactive';
  if (appt.status === 'cancelled') return appt.cancellation_reason === RESCHEDULE_REASON ? 'requested' : 'inactive';
  if (appt.status !== 'pending' && appt.status !== 'confirmed') return 'inactive';
  if (appt.date < todayISO || appt.arrived_at) return 'inactive';
  if (appt.date === todayISO && nowHHMM && (appt.start_time || '').substring(0, 5) <= nowHHMM) return 'inactive';
  return 'open';
}

/**
 * O cliente pediu para reagendar (botão da conversa ou página do link). Quem
 * chama já validou a assinatura e se a conta deixa; aqui se confere o horário,
 * cancela do mesmo jeito que o painel cancela e avisa o celular dela.
 *
 * Cancela na hora de propósito: é o que libera a vaga para outro cliente. O
 * horário novo é um agendamento comum, que o cliente marca pelo link da agenda.
 */
export async function requestRescheduleByClient(
  appointmentId: string,
  todayISO: string,
  opts: { now?: Date; push?: Push } = {},
): Promise<
  | { success: true; state: 'rescheduled' | 'already'; appointment: Appointment; notified: number }
  | { success: false; state: 'inactive' | 'error'; error: string }
> {
  const appt = await dbService.getAppointmentById(appointmentId);
  const state = appt ? rescheduleStateOf(appt, todayISO, timeInSaoPaulo(opts.now)) : 'inactive';
  if (!appt || state === 'inactive') {
    return { success: false, state: 'inactive', error: 'Este horário não está mais ativo.' };
  }
  if (state === 'requested') return { success: true, state: 'already', appointment: appt, notified: 0 };

  const saved = await dbService
    .updateAppointmentStatus(appointmentId, 'cancelled', RESCHEDULE_REASON, appt.professional_id)
    .catch(() => null);
  if (!saved) {
    return { success: false, state: 'error', error: 'Não foi possível reagendar agora. Tente de novo em instantes.' };
  }
  // A mesma faxina do cancelamento feito no painel.
  await dbService.syncAppointmentRevenue(appointmentId).catch(() => {});

  const services = await dbService.getServicesByProfessional(appt.professional_id).catch(() => []);
  const names = resolveAppointmentServices(appt, services).map(s => s.name);
  const payload = rescheduleRequestedPush({
    appointmentId,
    clientName: appt.client_name,
    serviceNames: names.length ? names : [appt.service?.name || ''],
    date: appt.date,
    startTime: appt.start_time.substring(0, 5),
  });
  // O aviso nunca derruba o pedido: se o envio falhar, o horário fica liberado do mesmo jeito.
  const notified = Number(await (opts.push ?? pushToProfessional)(appt.professional_id, payload).catch(() => 0)) || 0;
  return { success: true, state: 'rescheduled', appointment: { ...appt, ...saved }, notified };
}
