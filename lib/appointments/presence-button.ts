import { dbService } from '@/lib/supabase/db';
import { sendWhatsAppText } from '@/lib/uazapi';
import { rateLimit } from '@/lib/rate-limit';
import { formatDateBR } from '@/lib/format';
import type { Appointment } from '@/types/database';
import {
  PRESENCE_BUTTON_PREFIX, presenceButtonChoice, pressedButtonId,
  wantsPresenceLink, withPresenceButton, withPresenceLink,
} from './presence';
import { presenceToken, presenceUrl, readPresenceToken } from './presence-token';
import { confirmPresenceByClient, presenceStateOf } from './reception';

/**
 * BOTÃO "CONFIRMAR PRESENÇA" NO WHATSAPP
 * --------------------------------------
 * Opcional, dentro da recepção (settings.reception_button — migração v61).
 *
 *   ida    o lembrete automático da véspera sai com um botão na conversa
 *          (sendPresenceReminder, chamado pelo cron);
 *   volta  o toque chega pelo webhook e marca "Cliente confirmou"
 *          (handlePresenceButton).
 *
 * O identificador do botão é o mesmo token assinado do link: quem não tem o
 * segredo não monta o botão de outro horário, e o toque só vale se o horário
 * for da conta dona do WhatsApp por onde ele chegou.
 *
 * Só no servidor.
 */

// ── IDA ────────────────────────────────────────────────────────────────────

export interface PresenceReminderInput {
  /** O lembrete dela, já com as variáveis preenchidas. */
  text: string;
  appointment: Pick<Appointment, 'id' | 'status' | 'date' | 'client_confirmed_at' | 'arrived_at'>;
  todayISO: string;
  /** settings.reception_enabled */
  receptionOn: boolean;
  /** settings.reception_button (só vale com a recepção ligada) */
  buttonOn: boolean;
  sendText: (text: string) => Promise<boolean>;
  sendMenu: (text: string, choices: string[]) => Promise<boolean>;
}

/**
 * Manda o lembrete da véspera do jeito que a conta escolheu:
 *
 *   recepção desligada           o texto dela, sem tirar nem pôr;
 *   recepção ligada              o texto + a linha com o link;
 *   recepção ligada, com botão   o texto + o botão (e o link, de reserva).
 *
 * Se o botão não sair (servidor recusou, caiu, o recurso parou), o lembrete
 * vai na hora como texto com link: o cliente nunca fica sem o aviso.
 */
export async function sendPresenceReminder(
  input: PresenceReminderInput,
): Promise<{ ok: boolean; message: string; via: 'text' | 'button' }> {
  const { text, appointment, todayISO } = input;
  const asks = input.receptionOn && wantsPresenceLink(appointment, todayISO);
  const url = asks ? presenceUrl(appointment.id) : null;
  const withLink = asks ? withPresenceLink(text, url) : text;

  const token = asks && input.buttonOn && url ? presenceToken(appointment.id) : null;
  if (token && url) {
    const withButton = withPresenceButton(text, url);
    const sent = await input.sendMenu(withButton, [presenceButtonChoice(token)]).catch(() => false);
    if (sent) return { ok: true, message: withButton, via: 'button' };
  }

  const ok = await input.sendText(withLink);
  return { ok, message: withLink, via: 'text' };
}

// ── VOLTA ──────────────────────────────────────────────────────────────────

export type PresenceButtonOutcome =
  /** confirmou agora */
  | 'confirmed'
  /** já estava confirmado (toque repetido) */
  | 'already'
  /** cancelado, finalizado ou de um dia que já passou */
  | 'inactive'
  /** não é um botão nosso, a assinatura não bate ou o horário é de outra conta */
  | 'ignored'
  /** não deu para gravar agora */
  | 'error';

/** O cliente tocou no botão: confere o horário e marca "Cliente confirmou". */
export async function confirmPresenceFromButton(
  professionalId: string,
  buttonId: string,
  todayISO: string,
  opts: { now?: Date } = {},
): Promise<{ outcome: PresenceButtonOutcome; appointment?: Appointment }> {
  if (!buttonId || !buttonId.startsWith(PRESENCE_BUTTON_PREFIX)) return { outcome: 'ignored' };
  const appointmentId = readPresenceToken(buttonId.slice(PRESENCE_BUTTON_PREFIX.length));
  if (!appointmentId) return { outcome: 'ignored' };

  const appt = await dbService.getAppointmentById(appointmentId);
  // O toque chegou pelo WhatsApp DESTA conta: só vale para horário dela.
  if (!appt || appt.professional_id !== professionalId) return { outcome: 'ignored' };

  const state = presenceStateOf(appt, todayISO);
  if (state === 'inactive') return { outcome: 'inactive', appointment: appt };
  if (state === 'confirmed') return { outcome: 'already', appointment: appt };

  const res = await confirmPresenceByClient(appointmentId, todayISO, opts);
  if (res.success) return { outcome: 'confirmed', appointment: appt };
  return { outcome: res.state === 'inactive' ? 'inactive' : 'error', appointment: appt };
}

/**
 * A resposta curta que o cliente recebe depois do toque. Texto fixo, sem
 * variável dela: não é uma das mensagens automáticas da conta. `null` = não
 * responde (toque repetido, botão que não é nosso, falha ao gravar).
 */
export function presenceButtonReply(
  outcome: PresenceButtonOutcome,
  appointment?: Pick<Appointment, 'date' | 'start_time'> | null,
): string | null {
  if (outcome === 'confirmed' && appointment) {
    return `Presença confirmada. Esperamos você dia ${formatDateBR(appointment.date).slice(0, 5)} às ${appointment.start_time.substring(0, 5)}.`;
  }
  if (outcome === 'inactive') {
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
  /** Trocáveis no teste. */
  send?: (phone: string, text: string) => Promise<boolean>;
  once?: (key: string) => Promise<boolean>;
}

/**
 * Recebe uma mensagem do webhook e, se ela for o toque no botão do lembrete,
 * confirma a presença e responde o cliente. Mensagem comum passa direto
 * (`outcome: 'none'`): texto digitado nunca confirma nada.
 */
export async function handlePresenceButton(
  event: PresenceButtonEvent,
): Promise<{ outcome: PresenceButtonOutcome | 'none'; replied: boolean }> {
  const m = event.message;
  // Só toque de cliente, em conversa de um para um.
  if (!m || m.fromMe === true || m.isGroup === true) return { outcome: 'none', replied: false };
  const pressed = pressedButtonId(m);
  if (!pressed.startsWith(PRESENCE_BUTTON_PREFIX)) return { outcome: 'none', replied: false };

  const { outcome, appointment } = await confirmPresenceFromButton(event.professionalId, pressed, event.todayISO, { now: event.now });
  const reply = presenceButtonReply(outcome, appointment);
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
