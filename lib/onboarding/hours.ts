/**
 * ============================================================================
 * LUME · Horários em linguagem de gente
 * ============================================================================
 * A tela de Disponibilidade fala em "regra por dia da semana", "buffer" e
 * "intervalo de slot". Na configuração guiada a pergunta é uma só: "quando
 * você atende?" — dias marcados, das tantas às tantas, com ou sem almoço.
 *
 * Este arquivo converte esse modelo simples nas 7 linhas de
 * `availability_rules` (e de volta), e escreve o resumo que a profissional lê
 * ("Seg a Sex, das 9h às 18h"). Arquivo PURO.
 */

import type { AvailabilityRule } from '@/types/database';

export const WEEKDAY_SHORT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
export const WEEKDAY_LONG = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
/** Ordem de exibição: a semana de trabalho começa na segunda. */
export const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];

export interface DayHours {
  active: boolean;
  start: string; // "HH:MM"
  end: string;
}

export interface WeekHours {
  /** Índice = dia da semana (0 = domingo), como no banco. */
  days: DayHours[];
  lunch: { on: boolean; start: string; end: string };
  /** Mantidos de como estavam: a configuração guiada não pergunta isso. */
  slotInterval: number;
  buffer: number;
}

export type RuleInput = Omit<AvailabilityRule, 'id' | 'created_at' | 'updated_at'>;

const hhmm = (t: string | null | undefined) => (t ? t.slice(0, 5) : '');

/** Seg–Sáb, 9h às 18h, almoço 12h–13h: o ponto de partida mais comum. */
export function defaultWeek(): WeekHours {
  return {
    days: Array.from({ length: 7 }, (_, d) => ({ active: d !== 0, start: '09:00', end: '18:00' })),
    lunch: { on: true, start: '12:00', end: '13:00' },
    slotInterval: 30,
    buffer: 15,
  };
}

/**
 * As regras que o cadastro grava sozinho (Seg–Sex 9–18 com almoço, Sáb 8–13).
 * Quando a conta ainda está assim, ninguém escolheu nada: a tela abre no
 * padrão limpo em vez de mostrar um sábado "diferente" que ela não pediu.
 */
function isFactoryDefault(rules: AvailabilityRule[]): boolean {
  if (rules.length !== 7) return false;
  return rules.every((r) => {
    const sat = r.weekday === 6;
    return hhmm(r.start_time) === (sat ? '08:00' : '09:00')
      && hhmm(r.end_time) === (sat ? '13:00' : '18:00')
      && r.is_active === (r.weekday !== 0);
  });
}

/**
 * Ela já disse quando atende? Vale qualquer gravação depois do cadastro (o
 * gatilho do banco mexe no `updated_at`) ou regras diferentes das de fábrica.
 * Sem coluna nova: a resposta sai dos próprios horários.
 */
export function hoursConfirmed(rules: AvailabilityRule[]): boolean {
  if (!rules.length) return false;
  if (!isFactoryDefault(rules)) return true;
  return rules.some((r) => {
    const created = Date.parse(r.created_at);
    const updated = Date.parse(r.updated_at);
    return Number.isFinite(created) && Number.isFinite(updated) && updated - created > 5000;
  });
}

export function weekFromRules(rules: AvailabilityRule[]): WeekHours {
  const base = defaultWeek();
  if (!rules.length || isFactoryDefault(rules)) {
    if (rules[0]) {
      base.slotInterval = rules[0].slot_interval_minutes || 30;
      base.buffer = rules[0].buffer_minutes ?? 15;
    }
    return base;
  }

  const byDay = new Map(rules.map((r) => [r.weekday, r]));
  const days = base.days.map((fallback, d) => {
    const r = byDay.get(d);
    return r
      ? { active: r.is_active, start: hhmm(r.start_time) || fallback.start, end: hhmm(r.end_time) || fallback.end }
      : { ...fallback, active: false };
  });
  const withBreak = rules.find((r) => r.is_active && r.break_start && r.break_end);
  const first = rules.find((r) => r.is_active) ?? rules[0];
  return {
    days,
    lunch: withBreak
      ? { on: true, start: hhmm(withBreak.break_start), end: hhmm(withBreak.break_end) }
      : { on: false, start: '12:00', end: '13:00' },
    slotInterval: first?.slot_interval_minutes || 30,
    buffer: first?.buffer_minutes ?? 15,
  };
}

export function rulesFromWeek(professionalId: string, week: WeekHours): RuleInput[] {
  return week.days.map((day, weekday) => {
    // Almoço só vale se couber dentro do expediente daquele dia.
    const lunchFits = week.lunch.on && week.lunch.start > day.start && week.lunch.end < day.end && week.lunch.start < week.lunch.end;
    return {
      professional_id: professionalId,
      weekday,
      start_time: `${day.start}:00`,
      end_time: `${day.end}:00`,
      break_start: lunchFits ? `${week.lunch.start}:00` : null,
      break_end: lunchFits ? `${week.lunch.end}:00` : null,
      slot_interval_minutes: week.slotInterval,
      buffer_minutes: week.buffer,
      is_active: day.active,
    };
  });
}

/** Algum dia ativo começa antes de terminar? (fim depois do início) */
export function weekProblem(week: WeekHours): string | null {
  const active = week.days.filter((d) => d.active);
  if (!active.length) return 'Marque pelo menos um dia em que você atende.';
  if (active.some((d) => d.end <= d.start)) return 'O horário de saída precisa ser depois do de entrada.';
  if (week.lunch.on && week.lunch.end <= week.lunch.start) return 'O fim do almoço precisa ser depois do começo.';
  return null;
}

/** Todos os dias ativos com o mesmo horário? */
export function sameHoursEveryDay(week: WeekHours): boolean {
  const active = week.days.filter((d) => d.active);
  return active.every((d) => d.start === active[0]?.start && d.end === active[0]?.end);
}

/** "09:00" → "9h" · "09:30" → "9h30". */
export function shortTime(t: string): string {
  const [h, m] = t.split(':');
  return `${Number(h)}h${m && m !== '00' ? m : ''}`;
}

/**
 * "Seg a Sex, das 9h às 18h · Sáb, das 9h às 13h".
 * Junta dias seguidos com o mesmo horário, na ordem da semana de trabalho.
 */
export function summarizeWeek(week: WeekHours): string {
  const groups: { days: number[]; start: string; end: string }[] = [];
  for (const d of WEEK_ORDER) {
    const day = week.days[d];
    if (!day.active) continue;
    const last = groups[groups.length - 1];
    const prevDay = last?.days[last.days.length - 1];
    const contiguous = last && WEEK_ORDER.indexOf(d) === WEEK_ORDER.indexOf(prevDay!) + 1;
    if (last && contiguous && last.start === day.start && last.end === day.end) last.days.push(d);
    else groups.push({ days: [d], start: day.start, end: day.end });
  }
  if (!groups.length) return 'Nenhum dia marcado';
  return groups
    .map((g) => {
      const label = g.days.length === 1
        ? WEEKDAY_SHORT[g.days[0]]
        : g.days.length === 2
          ? `${WEEKDAY_SHORT[g.days[0]]} e ${WEEKDAY_SHORT[g.days[1]]}`
          : `${WEEKDAY_SHORT[g.days[0]]} a ${WEEKDAY_SHORT[g.days[g.days.length - 1]]}`;
      return `${label}, das ${shortTime(g.start)} às ${shortTime(g.end)}`;
    })
    .join(' · ');
}

/** Opções de 30 em 30 minutos, das 5h às 23h30 — o seletor nativo do celular. */
export const TIME_OPTIONS: string[] = Array.from({ length: 38 }, (_, i) => {
  const total = 5 * 60 + i * 30;
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
});
