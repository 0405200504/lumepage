import type { AvailabilityRule, ExtraDay } from '@/types/database';

/**
 * Qual horário vale numa DATA: a única regra de "esse dia abre ou não".
 *
 * A aba Disponibilidade guarda a semana (toda segunda, toda terça…). O dia
 * extra abre uma data só. Quando a data tem dia extra, ele vale no lugar da
 * regra da semana — abre um dia que costuma ficar fechado ou troca o horário
 * só naquela data. Sem dia extra, vale a regra ativa do dia da semana.
 *
 * Arquivo sem dependência de servidor de propósito: a Agenda (navegador) e o
 * motor de horários (servidor) precisam decidir igual.
 */

/** Dia da semana (0 = domingo) de "YYYY-MM-DD", sem tropeçar em fuso. */
export function weekdayOfISO(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, m - 1, d).getDay();
}

/** O dia extra no formato de uma regra de disponibilidade. */
export function extraDayAsRule(extra: ExtraDay): AvailabilityRule {
  return {
    id: extra.id,
    professional_id: extra.professional_id,
    weekday: weekdayOfISO(extra.date),
    start_time: extra.start_time,
    end_time: extra.end_time,
    break_start: extra.break_start,
    break_end: extra.break_end,
    slot_interval_minutes: extra.slot_interval_minutes,
    buffer_minutes: extra.buffer_minutes,
    is_active: true,
    location_id: extra.location_id ?? null,
    created_at: extra.created_at,
    updated_at: extra.created_at,
  };
}

/** Regra que vale na data, ou null se a profissional não atende nela. */
export function ruleForDate(
  dateStr: string,
  rules: AvailabilityRule[],
  extraDays: ExtraDay[] = [],
): AvailabilityRule | null {
  const extra = extraDays.find(e => e.date === dateStr);
  if (extra) return extraDayAsRule(extra);
  const weekday = weekdayOfISO(dateStr);
  return rules.find(r => r.weekday === weekday && r.is_active) ?? null;
}

/**
 * Horário sugerido ao abrir um dia extra: o do dia da semana, se ela já atende
 * nele; senão o do primeiro dia ativo (quem só atende segunda tende a repetir
 * o horário da segunda); senão 09:00–18:00.
 */
export function suggestedHours(dateStr: string | null, rules: AvailabilityRule[]) {
  const active = rules.filter(r => r.is_active);
  const sameWeekday = dateStr ? active.find(r => r.weekday === weekdayOfISO(dateStr)) : undefined;
  // Segunda primeiro, domingo por último — a ordem em que a tela mostra.
  const first = [...active].sort((a, b) => ((a.weekday + 6) % 7) - ((b.weekday + 6) % 7))[0];
  const base = sameWeekday ?? first;
  return {
    start_time: (base?.start_time ?? '09:00').slice(0, 5),
    end_time: (base?.end_time ?? '18:00').slice(0, 5),
    break_start: base?.break_start ? base.break_start.slice(0, 5) : null,
    break_end: base?.break_end ? base.break_end.slice(0, 5) : null,
    slot_interval_minutes: base?.slot_interval_minutes || 30,
    buffer_minutes: base?.buffer_minutes ?? 15,
  };
}
