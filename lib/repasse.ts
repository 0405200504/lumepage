/**
 * Repasse ao espaço: a porcentagem do atendimento que fica com o lugar onde a
 * profissional atende (ex.: 30% para o espaço, 70% para ela). Migração v55.
 *
 * Regras, que valem em todo o app e moram só aqui:
 *   1. Conta de um lugar só: vale o percentual da conta (settings).
 *   2. Conta com vários locais: vale o percentual do LOCAL do atendimento
 *      (o que ficou gravado nele ou, se não ficou, o do dia). Cada local tem o
 *      seu, e o estúdio próprio fica com 0%.
 *   2b. Profissional da EQUIPE de um salão com comissão definida pela dona:
 *      vale a comissão do salão, em todos os atendimentos dela. Ela vê, mas
 *      não muda (quem combina é o salão). Sem comissão definida, valem 1 e 2.
 *   3. O repasse é sobre o valor do serviço, antes da taxa da maquininha.
 *      Produto vendido não entra: é venda dela, não serviço prestado no espaço.
 *   4. Só entra o que o financeiro já conta como faturado: atendimento
 *      concluído ou confirmado.
 *
 * O percentual vale para o histórico inteiro (mudar refaz a conta), igual às
 * taxas da maquininha em lib/payment.ts.
 */
import type { Appointment, AvailabilityRule, ExtraDay, ProfessionalLocation } from '@/types/database';
import { appointmentRevenueCents, type ServicesById } from '@/lib/finance';
import { isMultiPlace, placeOfAppointment } from '@/lib/locations/places';

export const MAX_REPASSE_PERCENT = 90;

/** Aceita "30", "30,5", 30… e devolve um percentual válido (0 = sem repasse). */
export function sanitizeRepasse(raw: unknown): number {
  const n = typeof raw === 'string' ? parseFloat(raw.replace(',', '.')) : Number(raw);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.round(Math.min(n, MAX_REPASSE_PERCENT) * 100) / 100;
}

export interface RepasseContext {
  locations: ProfessionalLocation[];
  rules: AvailabilityRule[];
  extraDays: ExtraDay[];
  /** Percentual da conta, usado só quando ela atende num lugar só. */
  accountPercent: number;
  /** Como chamar o lugar único nas telas (ex.: a cidade do cadastro). */
  accountPlaceName?: string | null;
  /** Comissão do salão da equipe dela (regra 2b). Presente = vale em tudo. */
  salon?: { name: string; percent: number } | null;
}

export const NO_REPASSE: RepasseContext = { locations: [], rules: [], extraDays: [], accountPercent: 0 };

export const SINGLE_PLACE_ID = 'conta';
export const SALON_PLACE_ID = 'salao';

/** Onde foi o atendimento e quanto desse lugar é repasse. */
export function repasseOf(
  appt: { date: string; location_id?: string | null },
  ctx: RepasseContext,
): { placeId: string; placeName: string; percent: number } {
  if (ctx.salon) return { placeId: SALON_PLACE_ID, placeName: ctx.salon.name, percent: sanitizeRepasse(ctx.salon.percent) };
  if (isMultiPlace(ctx.locations)) {
    const place = placeOfAppointment(appt, ctx.rules, ctx.extraDays, ctx.locations);
    if (place) return { placeId: place.id, placeName: place.name, percent: sanitizeRepasse(place.repasse_percent) };
  }
  return { placeId: SINGLE_PLACE_ID, placeName: ctx.accountPlaceName?.trim() || 'Onde você atende', percent: sanitizeRepasse(ctx.accountPercent) };
}

/** Alguma parte da conta tem repasse configurado? */
export function hasRepasse(ctx: RepasseContext): boolean {
  if (ctx.salon) return sanitizeRepasse(ctx.salon.percent) > 0;
  if (isMultiPlace(ctx.locations)) return ctx.locations.some(l => l.is_active !== false && sanitizeRepasse(l.repasse_percent) > 0);
  return sanitizeRepasse(ctx.accountPercent) > 0;
}

export function repasseCents(grossCents: number, percent: number): number {
  return percent > 0 && grossCents > 0 ? Math.round(grossCents * (percent / 100)) : 0;
}

export interface RepasseItem {
  id: string;
  date: string;
  placeId: string;
  placeName: string;
  percent: number;
  grossCents: number;
  repasseCents: number;
  description: string;
}

const billed = (a: Appointment) => a.status === 'completed' || a.status === 'confirmed';

/** Cada atendimento faturado, com o local e o repasse dele. */
export function repasseItems(
  appointments: Appointment[],
  byId: ServicesById,
  ctx: RepasseContext,
  range?: { start: string; end: string },
): RepasseItem[] {
  const out: RepasseItem[] = [];
  for (const a of appointments) {
    if (!billed(a)) continue;
    if (range && (a.date < range.start || a.date > range.end)) continue;
    const gross = appointmentRevenueCents(a, byId);
    if (gross <= 0) continue;
    const { placeId, placeName, percent } = repasseOf(a, ctx);
    out.push({
      id: `appt-${a.id}`, date: a.date, placeId, placeName, percent, grossCents: gross,
      repasseCents: repasseCents(gross, percent),
      description: `${a.service?.name ?? 'Serviço'} · ${a.client_name}`,
    });
  }
  return out;
}

export interface RepasseSummaryRow {
  placeId: string;
  placeName: string;
  percent: number;
  count: number;
  grossCents: number;
  repasseCents: number;
  keepCents: number;
}

/** Por local: quanto ela faturou ali, quanto repassa e com quanto fica. */
export function repasseSummary(items: RepasseItem[]): { rows: RepasseSummaryRow[]; gross: number; repasse: number; keep: number } {
  const map = new Map<string, RepasseSummaryRow>();
  for (const it of items) {
    const row = map.get(it.placeId) ?? {
      placeId: it.placeId, placeName: it.placeName, percent: it.percent, count: 0, grossCents: 0, repasseCents: 0, keepCents: 0,
    };
    row.count++;
    row.grossCents += it.grossCents;
    row.repasseCents += it.repasseCents;
    row.keepCents = row.grossCents - row.repasseCents;
    map.set(it.placeId, row);
  }
  const rows = [...map.values()].sort((a, b) => b.grossCents - a.grossCents);
  const gross = rows.reduce((s, r) => s + r.grossCents, 0);
  const repasse = rows.reduce((s, r) => s + r.repasseCents, 0);
  return { rows, gross, repasse, keep: gross - repasse };
}
