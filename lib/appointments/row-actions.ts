import type { Appointment, AppointmentStatus } from '@/types/database';
import { canMarkArrival } from '@/lib/appointments/presence';

/**
 * O QUE DÁ PARA FAZER COM UM HORÁRIO — a mesma regra em Agendamentos e na Agenda.
 *
 * Antes cada tela decidia por conta própria quais botões mostrar, e a Agenda
 * ficou com menos opções que a lista. Agora as duas perguntam aqui.
 */
export interface AppointmentActionFlags {
  /** Pendente → confirmado. */
  confirm: boolean;
  /** Confirmado → abre a comanda (como foi pago, produto). */
  finish: boolean;
  /** Não compareceu. */
  noShow: boolean;
  /** Cancela com motivo e avisa pelo WhatsApp. */
  cancel: boolean;
  /** Lembrete pronto no WhatsApp. */
  reminder: boolean;
  /** Recepção: liga/desliga "chegou" (só no dia do atendimento). */
  toggleArrived: boolean;
  /** Recepção: liga/desliga "cliente confirmou" (enquanto o dia não passou). */
  toggleClientConfirmed: boolean;
}

type Fields = Pick<Appointment, 'status' | 'date' | 'arrived_at'>;

export function appointmentActionFlags(
  appt: Fields,
  opts: {
    /** Marcas da recepção ("Cliente confirmou", "Chegou") ligadas na conta. */
    receptionOn?: boolean;
    /** Botão "Chegou" ligado (Configurações → Recepção). Sem ele, vale `receptionOn`. */
    arrivalOn?: boolean;
    todayISO: string;
  },
): AppointmentActionFlags {
  const { status } = appt;
  const open = status === 'pending' || status === 'confirmed';
  const reception = !!opts.receptionOn && status === 'confirmed';
  const arrival = !!(opts.arrivalOn ?? opts.receptionOn) && status === 'confirmed';
  return {
    confirm: status === 'pending',
    finish: status === 'confirmed',
    noShow: open,
    cancel: open,
    reminder: status !== 'cancelled' && status !== 'no_show',
    toggleArrived: arrival && (!!appt.arrived_at || canMarkArrival(appt, opts.todayISO)),
    toggleClientConfirmed: reception && appt.date >= opts.todayISO,
  };
}

/** Duração real do horário (fim − início), em minutos. */
export function appointmentDurationMin(appt: Pick<Appointment, 'start_time' | 'end_time'>): number {
  const toMin = (t: string) => { const [h, m] = (t || '').split(':').map(Number); return (h || 0) * 60 + (m || 0); };
  return Math.max(0, toMin(appt.end_time) - toMin(appt.start_time));
}

/** Soma minutos a um horário "HH:MM" e devolve "HH:MM". */
export function addMinutesToTime(time: string, minutes: number): string {
  const [h, m] = (time || '').split(':').map(Number);
  const total = (h || 0) * 60 + (m || 0) + (minutes || 0);
  const hh = Math.floor(((total % 1440) + 1440) % 1440 / 60);
  const mm = ((total % 60) + 60) % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

/** O texto que a busca compara: nome, WhatsApp e serviços do horário. */
export function matchesAppointmentSearch(
  appt: Pick<Appointment, 'client_name' | 'client_whatsapp'> & { service?: { name?: string | null } | null },
  term: string,
  serviceLabel?: string,
): boolean {
  const q = term.trim().toLowerCase();
  if (!q) return true;
  if (appt.client_name.toLowerCase().includes(q)) return true;
  if ((appt.service?.name || '').toLowerCase().includes(q)) return true;
  if ((serviceLabel || '').toLowerCase().includes(q)) return true;
  // WhatsApp: só quando o que foi digitado é um número (com ou sem parênteses
  // e traço). "Ana 2" procura um nome, não todo telefone que tenha um 2.
  if (!/^[\d\s().+-]+$/.test(q)) return false;
  const digits = q.replace(/\D/g, '');
  return digits.length > 0 && (appt.client_whatsapp || '').replace(/\D/g, '').includes(digits);
}

/**
 * TROCAR A SITUAÇÃO À MÃO (o campo "Situação" da janela de editar).
 *
 * A situação não é um campo qualquer: cancelar limpa as marcas da recepção e
 * tira o evento do Google Agenda, reativar apaga o motivo do cancelamento, e
 * tirar de "Finalizado" desfaz a comanda (os produtos voltam ao estoque). Quem
 * faz tudo isso são as ações dos botões do horário. Aqui fica só a ordem dos
 * passos, para a janela de editar passar pelo mesmo caminho:
 *
 *  - `status`: a troca comum (a mesma ação de Confirmar, Falta, Cancelar…);
 *  - `reopen`: desfazer a finalização (a mesma ação do "Desfazer" da comanda),
 *    que só sabe voltar para pendente ou confirmado. Para ir de finalizado a
 *    falta ou cancelado, reabre como confirmado e segue com a troca comum.
 */
export type StatusChangeStep =
  | { via: 'reopen'; status: 'pending' | 'confirmed' }
  | { via: 'status'; status: AppointmentStatus };

export function statusChangeSteps(from: AppointmentStatus, to: AppointmentStatus): StatusChangeStep[] {
  if (from === to) return [];
  if (from !== 'completed') return [{ via: 'status', status: to }];
  const back = to === 'pending' ? 'pending' : 'confirmed';
  return back === to
    ? [{ via: 'reopen', status: back }]
    : [{ via: 'reopen', status: back }, { via: 'status', status: to }];
}
