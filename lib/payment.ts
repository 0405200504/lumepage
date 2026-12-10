/**
 * Formas de pagamento e taxas da maquininha.
 *
 * A forma de pagamento é gravada como TEXTO no agendamento e na venda de
 * produto ("PIX", "Cartão de crédito"…), do jeito que a tela sempre gravou.
 * Aqui esse texto vira uma CHAVE estável (`pix`, `debito`, `credito`,
 * `parcelado`…), que é o que o financeiro usa para somar e aplicar a taxa.
 *
 * As taxas são da profissional (settings.payment_fees, migração v54) e valem
 * para o período inteiro que está na tela: mudar a taxa refaz a conta do
 * histórico. Quem nunca informou taxa nenhuma tem 0% em tudo.
 */
import type { Appointment, ProductSale } from '@/types/database';
import { appointmentRevenueCents, productSaleRevenueCents, type ServicesById } from '@/lib/finance';

export type PaymentKey = 'pix' | 'dinheiro' | 'debito' | 'credito' | 'parcelado' | 'outro' | '';

/** O que a profissional escolhe ao registrar (o texto é o que vai para o banco). */
export const PAYMENT_METHODS = ['PIX', 'Dinheiro', 'Cartão de débito', 'Cartão de crédito', 'Crédito parcelado'] as const;
export const PAYMENT_UNDECIDED = 'Não sei ainda';

const LABELS: Record<PaymentKey, string> = {
  pix: 'PIX',
  dinheiro: 'Dinheiro',
  debito: 'Cartão de débito',
  credito: 'Cartão de crédito',
  parcelado: 'Crédito parcelado',
  outro: 'Outro',
  '': 'Não informado',
};

const plain = (s: string) => s.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

/** Texto gravado (de hoje ou antigo) → chave estável. */
export function paymentKey(raw?: string | null): PaymentKey {
  const s = plain(raw || '');
  if (!s || s.startsWith('nao sei') || s === 'nao informado') return '';
  if (s.includes('pix')) return 'pix';
  if (s.includes('dinheiro') || s.includes('especie')) return 'dinheiro';
  if (s.includes('debito')) return 'debito';
  if (s.includes('parcel')) return 'parcelado';
  if (s.includes('credito') || s.includes('cartao')) return 'credito';
  return 'outro';
}

export function paymentKeyLabel(key: PaymentKey): string {
  return LABELS[key] ?? 'Outro';
}

/** Taxas em % sobre o valor da venda. Dinheiro nunca tem taxa. */
export interface PaymentFees { pix: number; debito: number; credito: number; parcelado: number }

export const NO_PAYMENT_FEES: PaymentFees = { pix: 0, debito: 0, credito: 0, parcelado: 0 };
export const FEE_FIELDS: Array<{ key: keyof PaymentFees; label: string; hint: string }> = [
  { key: 'debito', label: 'Cartão de débito', hint: 'Costuma ficar entre 1% e 2%.' },
  { key: 'credito', label: 'Crédito à vista', hint: 'Costuma ficar entre 3% e 5%.' },
  { key: 'parcelado', label: 'Crédito parcelado', hint: 'Use a taxa média do parcelado.' },
  { key: 'pix', label: 'PIX', hint: 'Deixe 0 se o seu PIX não cobra.' },
];
export const MAX_FEE_PERCENT = 30;

/** Aceita o que vier do banco ou do formulário e devolve taxas válidas. */
export function sanitizeFees(raw: unknown): PaymentFees {
  const src = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const out = { ...NO_PAYMENT_FEES };
  for (const k of Object.keys(out) as Array<keyof PaymentFees>) {
    const n = typeof src[k] === 'string' ? parseFloat((src[k] as string).replace(',', '.')) : Number(src[k]);
    if (!Number.isFinite(n) || n <= 0) continue;
    out[k] = Math.round(Math.min(n, MAX_FEE_PERCENT) * 100) / 100;
  }
  return out;
}

export function hasAnyFee(fees: PaymentFees): boolean {
  return Object.values(fees).some(v => v > 0);
}

export function feeRate(key: PaymentKey, fees: PaymentFees): number {
  return key === 'pix' || key === 'debito' || key === 'credito' || key === 'parcelado' ? fees[key] : 0;
}

export function feeCents(grossCents: number, key: PaymentKey, fees: PaymentFees): number {
  const rate = feeRate(key, fees);
  return rate > 0 && grossCents > 0 ? Math.round(grossCents * (rate / 100)) : 0;
}

/** Uma entrada paga (atendimento ou produto) com a forma de pagamento e a taxa. */
export interface PaidItem {
  id: string;
  date: string;
  key: PaymentKey;
  grossCents: number;
  feeCents: number;
  description: string;
}

const billed = (a: Appointment) => a.status === 'completed' || a.status === 'confirmed';

/**
 * Tudo o que entra no faturamento, com a taxa de cada item. Mesma regra do
 * resto do financeiro: atendimento concluído ou confirmado, e produto vendido.
 */
export function paidItems(
  appointments: Appointment[],
  byId: ServicesById,
  productSales: ProductSale[],
  fees: PaymentFees,
  range?: { start: string; end: string },
): PaidItem[] {
  const inside = (d: string) => !range || (d >= range.start && d <= range.end);
  const out: PaidItem[] = [];
  for (const a of appointments) {
    if (!billed(a) || !inside(a.date)) continue;
    const gross = appointmentRevenueCents(a, byId);
    if (gross <= 0) continue;
    const key = paymentKey(a.payment_method);
    out.push({
      id: `appt-${a.id}`, date: a.date, key, grossCents: gross, feeCents: feeCents(gross, key, fees),
      description: `${a.service?.name ?? 'Serviço'} · ${a.client_name}`,
    });
  }
  for (const s of productSales) {
    if (!inside(s.date)) continue;
    const gross = productSaleRevenueCents(s);
    if (gross <= 0) continue;
    const key = paymentKey(s.payment_method);
    const what = `${s.quantity > 1 ? `${s.quantity}× ` : ''}${s.product_name}`;
    out.push({
      id: `sale-${s.id}`, date: s.date, key, grossCents: gross, feeCents: feeCents(gross, key, fees),
      description: s.client_name ? `${what} · ${s.client_name}` : what,
    });
  }
  return out;
}

export interface PaymentSummaryRow {
  key: PaymentKey;
  label: string;
  count: number;
  grossCents: number;
  feeCents: number;
  netCents: number;
  ratePercent: number;
}

const ORDER: PaymentKey[] = ['pix', 'dinheiro', 'debito', 'credito', 'parcelado', 'outro', ''];

/** Resumo por forma de pagamento: quanto entrou, quanto a maquininha levou e o que sobrou. */
export function paymentSummary(items: PaidItem[], fees: PaymentFees): { rows: PaymentSummaryRow[]; gross: number; fee: number; net: number } {
  const map = new Map<PaymentKey, PaymentSummaryRow>();
  for (const it of items) {
    const row = map.get(it.key) ?? {
      key: it.key, label: paymentKeyLabel(it.key), count: 0, grossCents: 0, feeCents: 0, netCents: 0, ratePercent: feeRate(it.key, fees),
    };
    row.count++;
    row.grossCents += it.grossCents;
    row.feeCents += it.feeCents;
    row.netCents = row.grossCents - row.feeCents;
    map.set(it.key, row);
  }
  const rows = [...map.values()].sort((a, b) => ORDER.indexOf(a.key) - ORDER.indexOf(b.key));
  const gross = rows.reduce((s, r) => s + r.grossCents, 0);
  const fee = rows.reduce((s, r) => s + r.feeCents, 0);
  return { rows, gross, fee, net: gross - fee };
}

/** "3,49" a partir de 3.49 (para mostrar e para o campo de taxa). */
export function formatPercent(n: number): string {
  return (Math.round(n * 100) / 100).toString().replace('.', ',');
}
