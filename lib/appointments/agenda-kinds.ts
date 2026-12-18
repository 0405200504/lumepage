import type { Appointment, AppointmentStatus, Service } from '@/types/database';
import { presenceStage } from '@/lib/appointments/status';
import { serviceIdsOf } from '@/lib/appointments/services';

/**
 * AGENDA COLORIDA — o que cada coisa na grade É.
 *
 * A cor da agenda não é enfeite: cada TIPO de coisa tem a sua, para a pessoa
 * se localizar de relance. Este arquivo decide o tipo; a cor em si mora em
 * `app/styles/tokens.css` (`--agenda-*`) e chega à tela por `data-kind`
 * (globals.css → `.ag`).
 *
 * Regras, sem tela: dá para testar sem navegador (scripts/test-agenda.mts).
 */
export type AgendaKind =
  // Agendamento, pela situação dele
  | 'pending' | 'confirmed' | 'client_confirmed' | 'arrived' | 'completed' | 'no_show' | 'cancelled'
  // O que não é agendamento
  | 'task' | 'break' | 'block' | 'extra';

/** A palavra que acompanha cada cor. Cor nunca é a única pista. */
export const KIND_LABEL: Record<AgendaKind, string> = {
  pending: 'Pendente',
  confirmed: 'Confirmado',
  client_confirmed: 'Cliente confirmou',
  arrived: 'Chegou',
  completed: 'Finalizado',
  no_show: 'Falta',
  cancelled: 'Cancelado',
  task: 'Tarefa ou lembrete',
  break: 'Intervalo',
  block: 'Bloqueio',
  extra: 'Dia extra',
};

type KindFields = Pick<Appointment, 'status' | 'client_confirmed_at' | 'arrived_at'>;

/**
 * O tipo de um agendamento. Com a recepção ligada, um horário confirmado pode
 * ser "Cliente confirmou" ou "Chegou" (as marcas de lib/appointments/status).
 */
export function appointmentKind(appt: KindFields, receptionEnabled?: boolean | null): AgendaKind {
  const stage = receptionEnabled ? presenceStage(appt) : null;
  if (stage) return stage;
  return appt.status;
}

/** Como colorir os agendamentos: pela situação (padrão) ou pelo serviço. */
export type AgendaColorBy = 'status' | 'service';
export const AGENDA_COLOR_BY_KEY = 'lume-agenda-cores';
export const isAgendaColorBy = (v: unknown): v is AgendaColorBy => v === 'status' || v === 'service';

/** Quantos tons a paleta "por serviço" tem (`--agenda-s1..8`). */
export const SERVICE_TINTS = 8;

/**
 * O tom de cada serviço, de 1 a 8, pela ordem em que foram criados — assim o
 * serviço não muda de cor quando outro é renomeado. Com mais de oito serviços
 * os tons se repetem (o nome no bloco continua dizendo qual é).
 */
export function serviceTints(services: Pick<Service, 'id' | 'created_at'>[]): Record<string, number> {
  const ordered = [...services].sort((a, b) =>
    (a.created_at || '').localeCompare(b.created_at || '') || a.id.localeCompare(b.id));
  const map: Record<string, number> = {};
  ordered.forEach((s, i) => { map[s.id] = (i % SERVICE_TINTS) + 1; });
  return map;
}

/** O tom de um agendamento na opção "por serviço": o do primeiro serviço dele. */
export function appointmentTint(
  appt: Pick<Appointment, 'service_id' | 'service_ids'>,
  tints: Record<string, number>,
): number {
  for (const id of serviceIdsOf(appt)) if (tints[id]) return tints[id];
  return 1;
}

/** Ordem em que as situações aparecem na legenda e nos filtros. */
export const STATUS_ORDER: AppointmentStatus[] = ['pending', 'confirmed', 'completed', 'no_show', 'cancelled'];

export type StatusCounts = Record<'all' | AppointmentStatus, number>;

/**
 * Quantos horários de cada situação. "Todos" conta o que a grade mostra de
 * costume, ou seja, sem os cancelados (eles têm a contagem própria).
 */
export function countByStatus(appts: Pick<Appointment, 'status'>[]): StatusCounts {
  const counts: StatusCounts = { all: 0, pending: 0, confirmed: 0, completed: 0, cancelled: 0, no_show: 0 };
  for (const a of appts) {
    if (counts[a.status] === undefined) continue;
    counts[a.status]++;
    if (a.status !== 'cancelled') counts.all++;
  }
  return counts;
}

/**
 * O que a grade mostra de um conjunto de horários. Cancelado fica de fora (o
 * horário voltou a estar livre) — a não ser que a pessoa tenha pedido para ver
 * justamente os cancelados.
 */
export function visibleOnGrid<T extends Pick<Appointment, 'status'>>(
  appts: T[] | undefined,
  statusFilter: 'all' | AppointmentStatus,
): T[] {
  const list = appts || [];
  return statusFilter === 'cancelled' ? list : list.filter(a => a.status !== 'cancelled');
}

/**
 * Os pontinhos de um dia no calendário pequeno: até três tipos, o que pede atenção primeiro.
 * Cancelado não ocupa o dia e não ganha pontinho, a não ser quando a grade foi
 * filtrada para mostrar os cancelados (`includeCancelled`): aí o pontinho cinza
 * diz em que dias eles estão.
 */
const MARK_PRIORITY: AgendaKind[] = ['pending', 'arrived', 'confirmed', 'client_confirmed', 'completed', 'no_show', 'cancelled'];

export function dayMarks(
  appts: KindFields[] | undefined,
  opts: { receptionEnabled?: boolean | null; hasTask?: boolean; max?: number; includeCancelled?: boolean } = {},
): AgendaKind[] {
  const present = new Set<AgendaKind>();
  for (const a of appts || []) {
    if (a.status === 'cancelled' && !opts.includeCancelled) continue;
    const kind = appointmentKind(a, opts.receptionEnabled);
    // No pontinho, "cliente confirmou" e "confirmado" são o mesmo verde.
    present.add(kind === 'client_confirmed' ? 'confirmed' : kind);
  }
  const marks = MARK_PRIORITY.filter(k => present.has(k));
  if (opts.hasTask) marks.push('task');
  const max = opts.max ?? 3;
  if (marks.length <= max) return marks;
  // Não cabe tudo: o lembrete não some atrás dos horários.
  return opts.hasTask ? [...marks.slice(0, max - 1), 'task'] : marks.slice(0, max);
}

/** Um pontinho do dia: a cor de um tipo ou, no modo "por serviço", a de um serviço. */
export interface DayMark { kind: AgendaKind; tint?: number }

/**
 * Os pontinhos de um dia quando as cores são POR SERVIÇO: um por serviço
 * atendido no dia (até `max`), na cor dele, e o do lembrete por último. Assim o
 * pontinho usa a mesma régua de cores dos blocos da grade.
 */
export function dayServiceMarks(
  appts: Array<Pick<Appointment, 'service_id' | 'service_ids' | 'status'>> | undefined,
  tints: Record<string, number>,
  opts: { hasTask?: boolean; max?: number; includeCancelled?: boolean } = {},
): DayMark[] {
  const present = new Set<number>();
  for (const a of appts || []) {
    if (a.status === 'cancelled' && !opts.includeCancelled) continue;
    present.add(appointmentTint(a, tints));
  }
  const marks: DayMark[] = [...present].sort((x, y) => x - y).map(tint => ({ kind: 'confirmed', tint }));
  if (opts.hasTask) marks.push({ kind: 'task' });
  const max = opts.max ?? 3;
  if (marks.length <= max) return marks;
  // Não cabe tudo: o lembrete não some atrás dos horários.
  return opts.hasTask ? [...marks.slice(0, max - 1), { kind: 'task' }] : marks.slice(0, max);
}
