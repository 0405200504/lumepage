import type { Appointment } from '@/types/database';

/**
 * Recepção — a parte que não depende de servidor: o que vai escrito no
 * lembrete e quando o link de confirmação faz sentido.
 */

/** A linha que o lembrete ganha quando a recepção está ligada. */
export const PRESENCE_LINE = 'Confirme sua presença aqui:';

/** Caminho da página pública em que o cliente confirma. */
export function presencePath(token: string): string {
  return `/presenca/${token}`;
}

/** Acrescenta o link de confirmação ao fim do lembrete. Sem link, a mensagem volta igual. */
export function withPresenceLink(message: string, url?: string | null): string {
  const link = (url || '').trim();
  if (!link) return message;
  return `${(message || '').trimEnd()}\n\n${PRESENCE_LINE} ${link}`;
}

/**
 * O lembrete deste horário deve levar o link? Só horário confirmado, de hoje
 * em diante, que o cliente ainda não confirmou (nem chegou).
 */
export function wantsPresenceLink(
  appt: Pick<Appointment, 'status' | 'date' | 'client_confirmed_at' | 'arrived_at'>,
  todayISO: string,
): boolean {
  return appt.status === 'confirmed'
    && appt.date >= todayISO
    && !appt.client_confirmed_at
    && !appt.arrived_at;
}

/** A chegada só se marca no dia do atendimento. */
export function canMarkArrival(
  appt: Pick<Appointment, 'status' | 'date' | 'arrived_at'>,
  todayISO: string,
): boolean {
  return appt.status === 'confirmed' && appt.date === todayISO && !appt.arrived_at;
}
