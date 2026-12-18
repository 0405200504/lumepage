import { dbService } from '@/lib/supabase/db';
import { sendWhatsAppText } from '@/lib/uazapi';
import { rateLimit } from '@/lib/rate-limit';
import { formatDateBR } from '@/lib/format';
import type { Appointment } from '@/types/database';
import type { PushPayload } from '@/lib/push/messages';
import {
  PRESENCE_BUTTON_PREFIX, RESCHEDULE_BUTTON_PREFIX, presenceButtonChoice, pressedButtonId,
  rescheduleButtonChoice, wantsPresenceLink, withPresenceButton, withPresenceLink,
} from './presence';
import { presenceButtonToken, presenceUrl, readPresenceButtonToken } from './presence-token';
import { confirmPresenceByClient, presenceStateOf, requestRescheduleByClient } from './reception';

/**
 * BOTÕES DO LEMBRETE NO WHATSAPP — "Confirmar presença" e "Reagendar"
 * -------------------------------------------------------------------
 * Opcionais, dentro da recepção (settings.reception_button — migração v61;
 * settings.reception_reschedule — migração v62).
 *
 *   ida    o lembrete automático da véspera sai com os botões na conversa
 *          (sendPresenceReminder, chamado pelo cron);
 *   volta  o toque chega pelo webhook (handlePresenceButton):
 *            Confirmar presença  marca "Cliente confirmou";
 *            Reagendar           cancela o horário, manda o link da agenda
 *                                para o cliente e avisa o celular dela.
 *
 * O identificador de cada botão leva o mesmo token assinado do link: quem não
 * tem o segredo não monta o botão de outro horário, e o toque só vale se o
 * horário for da conta dona do WhatsApp por onde ele chegou.
 *
 * Só no servidor.
 */

// ── IDA ─────────────────────────────────────────────────────────────────────

export interface PresenceReminderInput {
  /** O lembrete dela, já com as variáveis preenchidas. */
  text: string;
  appointment: Pick<Appointment, 'id' | 'status' | 'date' | 'client_confirmed_at' | 'arrived_at'>;
  todayISO: string;
  /** settings.reception_enabled */
  receptionOn: boolean;
  /** settings.reception_button (só vale com a recepção ligada) */
  buttonOn: boolean;
  /** settings.reception_reschedule (só vale com o botão ligado): leva também "Reagendar". */
  rescheduleOn?: boolean;
  sendText: (text: string) => Promise<boolean>;
  sendMenu: (text: string, choices: string[]) => Promise<boolean>;
}

/**
 * Manda o lembrete da véspera do jeito que a conta escolheu:
 *
 *   recepção desligada              o texto dela, sem tirar nem pôr;
 *   recepção ligada                 o texto + a linha com o link;
 *   recepção ligada, com botão      o texto + "Confirmar presença" (e o link, de reserva);
 *   …e com reagendar pelo lembrete  o texto + "Confirmar presença" e "Reagendar".
 *
 * Se os botões não saírem (servidor recusou, caiu, o recurso parou), o
 * lembrete vai na hora como texto com link: o cliente nunca fica sem o aviso.
 */
export async function sendPresenceReminder(
  input: PresenceReminderInput,
): Promise<{ ok: boolean; message: string; via: 'text' | 'button' }> {
  const { text, appointment, todayISO } = input;
  const asks = input.receptionOn && wantsPresenceLink(appointment, todayISO);
  const url = asks ? presenceUrl(appointment.id) : null;
  const withLink = asks ? withPresenceLink(text, url) : text;

  const buttonToken = asks && input.buttonOn && url ? presenceButtonToken(appointment.id) : null;
  if (buttonToken && url) {
    const reschedule = input.rescheduleOn === true;
    const withButton = withPresenceButton(text, url, { reschedule });
    const choices = [presenceButtonChoice(buttonToken), ...(reschedule ? [rescheduleButtonChoice(buttonToken)] : [])];
    const sent = await input.sendMenu(withButton, choices).catch(() => false);
    if (sent) return { ok: true, message: withButton, via: 'button' };
  }

  const ok = await input.sendText(withLink);
  return { ok, message: withLink, via: 'text' };
}

// ── VOLTA ───────────────────────────────────────────────────────────────────

export type PresenceButtonOutcome =
  /** confirmou agora */
  | 'confirmed'
  /** já estava confirmado (toque repetido) */
  | 'already'
  /** cancelado, finalizado ou de um dia que já passou */
  | 'inactive'
  /** pediu para reagendar agora: o horário foi liberado */
  | 'rescheduled'
  /** já tinha pedido para reagendar (toque repetido) */
  | 'reschedule-already'
  /** tocou em "Reagendar" num horário que não está mais ativo */
  | 'reschedule-inactive'
  /** não é um botão nosso, a assinatura não bate, o horário é de outra conta ou a conta não deixa reagendar */
  | 'ignored'
  /** não deu para gravar agora */
  | 'error';

/** O horário de um toque: só vale se o token confere e ele é desta conta. */
async function ownAppointmentOfButton(professionalId: string, buttonId: string, prefix: string): Promise<Appointment | null> {
  if (!buttonId || !buttonId.startsWith(prefix)) return null;
  const appointmentId = readPresenceButtonToken(buttonId.slice(prefix.length));
  if (!appointmentId) return null;
  const appt = await dbService.getAppointmentById(appointmentId);
  // O toque chegou pelo WhatsApp DESTA conta: só vale para horário dela.
  return appt && appt.professional_id === professionalId ? appt : null;
}

/** O cliente tocou em "Confirmar presença": confere o horário e marca "Cliente confirmou". */
export async function confirmPresenceFromButton(
  professionalId: string,
  buttonId: string,
  todayISO: string,
  opts: { now?: Date } = {},
): Promise<{ outcome: PresenceButtonOutcome; appointment?: Appointment }> {
  const appt = await ownAppointmentOfButton(professionalId, buttonId, PRESENCE_BUTTON_PREFIX);
  if (!appt) return { outcome: 'ignored' };

  const state = presenceStateOf(appt, todayISO);
  if (state === 'inactive') return { outcome: 'inactive', appointment: appt };
  if (state === 'confirmed') return { outcome: 'already', appointment: appt };

  const res = await confirmPresenceByClient(appt.id, todayISO, opts);
  if (res.success) return { outcome: 'confirmed', appointment: appt };
  return { outcome: res.state === 'inactive' ? 'inactive' : 'error', appointment: appt };
}

/**
 * O cliente tocou em "Reagendar": o horário é cancelado (a vaga volta para a
 * agenda) e o celular da profissional recebe o aviso.
 */
export async function rescheduleFromButton(
  professionalId: string,
  buttonId: string,
  todayISO: string,
  opts: { now?: Date; push?: (professionalId: string, payload: PushPayload) => Promise<number> } = {},
): Promise<{ outcome: PresenceButtonOutcome; appointment?: Appointment }> {
  const appt = await ownAppointmentOfButton(professionalId, buttonId, RESCHEDULE_BUTTON_PREFIX);
  if (!appt) return { outcome: 'ignored' };

  const res = await requestRescheduleByClient(appt.id, todayISO, opts);
  if (res.success) return { outcome: res.state === 'already' ? 'reschedule-already' : 'rescheduled', appointment: appt };
  return { outcome: res.state === 'inactive' ? 'reschedule-inactive' : 'error', appointment: appt };
}

/**
 * A resposta curta que o cliente recebe depois do toque. Texto fixo, sem
 * variável dela: não é uma das mensagens automáticas da conta. `null` = não
 * responde (toque repetido, botão que não é nosso, falha ao gravar).
 *
 * Quem pede para reagendar recebe só o link da agenda (`bookingUrl`), nada do
 * resto do site.
 */
export function presenceButtonReply(
  outcome: PresenceButtonOutcome,
  appointment?: Pick<Appointment, 'date' | 'start_time'> | null,
  opts: { bookingUrl?: string | null } = {},
): string | null {
  const link = (opts.bookingUrl || '').trim();
  const when = appointment
    ? `dia ${formatDateBR(appointment.date).slice(0, 5)} às ${appointment.start_time.substring(0, 5)}`
    : '';
  if (outcome === 'confirmed' && appointment) {
    return `Presença confirmada. Esperamos você ${when}.`;
  }
  if (outcome === 'rescheduled' && appointment) {
    return link
      ? `Tudo bem. Seu horário do ${when} foi liberado.\n\nEscolha o novo por aqui:\n${link}`
      : `Tudo bem. Seu horário do ${when} foi liberado. Para marcar o novo, é só responder por aqui.`;
  }
  if (outcome === 'reschedule-inactive' && link) {
    return `Este horário não está mais ativo. Para marcar um novo, é por aqui:\n${link}`;
  }
  if (outcome === 'inactive' || outcome === 'reschedule-inactive') {
    return 'Este horário não está mais ativo. Se quiser marcar outro, é só responder por aqui.';
  }
  return null;
}

/** Uma resposta por horário e por situação a cada 6 horas: toque repetido não vira enxurrada. */
const REPLY_WINDOW_MS = 6 * 60 * 60 * 1000;

export interface PresenceButtonEvent {
  professionalId: string;
  /** A conexão de WhatsApp da conta (para responder o cliente). */
  settings: { uazapi_url?: string | null; uazapi_token?: string | null };
  /** `message` do webhook. */
  message: Record<string, unknown>;
  todayISO: string;
  now?: Date;
  /**
   * Só é chamado quando o toque é em "Reagendar": a conta deixa reagendar pelo
   * lembrete (recepção ligada + settings.reception_reschedule) e qual é o link
   * da agenda dela. Sem isso, o toque em "Reagendar" não faz nada.
   */
  reschedule?: () => Promise<{ on: boolean; bookingUrl: string | null }>;
  /** Trocáveis no teste. */
  send?: (phone: string, text: string) => Promise<boolean>;
  once?: (key: string) => Promise<boolean>;
  push?: (professionalId: string, payload: PushPayload) => Promise<number>;
}

/**
 * Recebe uma mensagem do webhook e, se ela for o toque num botão do lembrete,
 * faz o que o botão diz e responde o cliente. Mensagem comum passa direto
 * (`outcome: 'none'`): texto digitado nunca confirma nem cancela nada.
 */
export async function handlePresenceButton(
  event: PresenceButtonEvent,
): Promise<{ outcome: PresenceButtonOutcome | 'none'; replied: boolean }> {
  const m = event.message;
  // Só toque de cliente, em conversa de um para um.
  if (!m || m.fromMe === true || m.isGroup === true) return { outcome: 'none', replied: false };
  const pressed = pressedButtonId(m);
  const wantsReschedule = pressed.startsWith(RESCHEDULE_BUTTON_PREFIX);
  if (!wantsReschedule && !pressed.startsWith(PRESENCE_BUTTON_PREFIX)) return { outcome: 'none', replied: false };

  let outcome: PresenceButtonOutcome;
  let appointment: Appointment | undefined;
  let bookingUrl: string | null = null;
  if (wantsReschedule) {
    // A conta pode ter desligado a opção depois de o lembrete sair: aí o toque não cancela nada.
    const allowed = event.reschedule ? await event.reschedule().catch(() => null) : null;
    if (!allowed?.on) return { outcome: 'ignored', replied: false };
    bookingUrl = allowed.bookingUrl;
    ({ outcome, appointment } = await rescheduleFromButton(event.professionalId, pressed, event.todayISO, { now: event.now, push: event.push }));
  } else {
    ({ outcome, appointment } = await confirmPresenceFromButton(event.professionalId, pressed, event.todayISO, { now: event.now }));
  }

  const reply = presenceButtonReply(outcome, appointment, { bookingUrl });
  if (!reply || !appointment?.client_whatsapp) return { outcome, replied: false };

  const once = event.once ?? (async (key: string) => (await rateLimit(key, 1, REPLY_WINDOW_MS)).ok);
  const first = await once(`presenca-botao:${outcome}:${appointment.id}`).catch(() => true);
  if (!first) return { outcome, replied: false };

  const { uazapi_url, uazapi_token } = event.settings;
  const send = event.send ?? (async (phone: string, text: string) =>
    uazapi_url && uazapi_token ? sendWhatsAppText(uazapi_url, uazapi_token, phone, text) : false);
  // A resposta vai para o número do agendamento (o mesmo que recebeu o lembrete).
  const replied = await send(appointment.client_whatsapp, reply).catch(() => false);
  return { outcome, replied };
}
