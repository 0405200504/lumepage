import type { Appointment, Product, ProductSale, StockMove, StockMoveKind } from '@/types/database';

/**
 * ============================================================================
 * Controle de estoque — as contas, sem servidor (migração v59)
 * ============================================================================
 *
 * O saldo continua em `products.stock`. O que a v59 trouxe é a HISTÓRIA: cada
 * compra, venda, uso, perda e conferência vira um movimento com sinal. Daqui
 * saem as quatro respostas que a profissional pediu:
 *
 *   quanto comprou  → as compras, com custo e fornecedor (`purchasesCents`);
 *   quanto rendeu   → cada compra em fila: a primeira que entrou é a primeira
 *                     que sai (`stockLots`); para material de uso, quantos
 *                     atendimentos cada unidade aguenta (`supplyYield`);
 *   quando acabou   → o dia em que o saldo zerou (`ranOutOn`) e a previsão de
 *                     quando vai zerar (`stockForecast`);
 *   qual fornecedor → de quem foi cada compra (`supplierStats`).
 *
 * Arquivo sem dependência de servidor de propósito: a tela calcula tudo com o
 * que já carregou, e os testes (scripts/test-estoque.mts) rodam estas funções.
 */

export const DEFAULT_MIN_STOCK = 2;

/** Material de uso no atendimento (gel, cera, algodão…): não se vende. */
export const isSupply = (p: Pick<Product, 'usage'>): boolean => p.usage === 'supply';

/** Aparece na janela de venda e na comanda? */
export const isSellable = (p: Pick<Product, 'usage' | 'is_active'>): boolean => p.is_active && !isSupply(p);

export const tracksStock = (p: Pick<Product, 'stock'>): boolean => p.stock !== null && p.stock !== undefined;

export const minStockOf = (p: Pick<Product, 'min_stock'>): number =>
  Math.max(0, Math.floor(p.min_stock ?? DEFAULT_MIN_STOCK));

export type StockState = 'untracked' | 'out' | 'low' | 'ok';

export function stockState(p: Pick<Product, 'stock' | 'min_stock'>): StockState {
  if (!tracksStock(p)) return 'untracked';
  const stock = p.stock as number;
  if (stock <= 0) return 'out';
  return stock <= minStockOf(p) ? 'low' : 'ok';
}

export const MOVE_LABEL: Record<StockMoveKind, string> = {
  initial: 'Estoque que já existia',
  purchase: 'Compra',
  sale: 'Venda',
  use: 'Uso no atendimento',
  loss: 'Perda',
  adjust: 'Conferência',
};

/* ---------- Datas (YYYY-MM-DD, sem fuso) ---------- */

const toUTC = (iso: string) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));

export function daysBetween(fromISO: string, toISO: string): number {
  return Math.round((toUTC(toISO) - toUTC(fromISO)) / 86400000);
}

export function addDays(iso: string, days: number): string {
  return new Date(toUTC(iso) + days * 86400000).toISOString().slice(0, 10);
}

/* ---------- Histórico de um produto ---------- */

export interface LedgerEntry {
  /** Id do movimento; 'abertura' e 'diferenca' são as linhas montadas pelo painel. */
  id: string;
  kind: StockMoveKind;
  /** Com sinal: positivo entra, negativo sai. */
  quantity: number;
  date: string;
  createdAt: string;
  unitCostCents: number | null;
  supplierName: string | null;
  notes: string | null;
  saleId: string | null;
  /** Vendas: quanto entrou por unidade e para quem foi. */
  unitPriceCents: number | null;
  clientName: string | null;
  /** Linha montada pelo painel (não está no banco): não dá para desfazer. */
  synthetic: boolean;
  /** Saldo depois deste movimento. */
  balance: number;
}

const byDay = (a: { date: string; createdAt: string }, b: { date: string; createdAt: string }) =>
  a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt);

/**
 * O histórico de um produto, do mais antigo para o mais novo, com o saldo de
 * cada linha. Se o saldo do produto não bate com a soma dos movimentos (ele já
 * tinha estoque antes de a história começar), a diferença entra como uma linha
 * de abertura, para a conta fechar sem ninguém preencher nada para trás.
 */
export function productLedger(product: Product, moves: StockMove[], sales: ProductSale[] = []): LedgerEntry[] {
  const saleById = new Map(sales.map(s => [s.id, s]));
  const entries: LedgerEntry[] = moves
    .filter(m => m.product_id === product.id && m.quantity !== 0)
    .map(m => {
      const sale = m.sale_id ? saleById.get(m.sale_id) : undefined;
      return {
        id: m.id,
        kind: m.kind,
        quantity: m.quantity,
        date: m.date,
        createdAt: m.created_at,
        unitCostCents: m.unit_cost_cents ?? null,
        supplierName: m.supplier_name ?? null,
        notes: m.notes ?? null,
        saleId: m.sale_id ?? null,
        unitPriceCents: sale ? sale.unit_price_cents : null,
        clientName: sale?.client_name ?? null,
        synthetic: false,
        balance: 0,
      };
    })
    .sort(byDay);

  if (tracksStock(product)) {
    const diff = (product.stock as number) - entries.reduce((s, e) => s + e.quantity, 0);
    if (diff > 0) {
      const first = entries[0];
      const born = (product.created_at || '').slice(0, 10) || first?.date || '';
      entries.unshift({
        id: 'abertura', kind: 'initial', quantity: diff,
        date: first && first.date < born ? first.date : born,
        createdAt: '', unitCostCents: product.cost_cents || null, supplierName: null, notes: null,
        saleId: null, unitPriceCents: null, clientName: null, synthetic: true, balance: 0,
      });
    } else if (diff < 0) {
      const last = entries[entries.length - 1];
      entries.push({
        id: 'diferenca', kind: 'adjust', quantity: diff,
        date: last?.date || (product.updated_at || '').slice(0, 10),
        createdAt: '￿', unitCostCents: null, supplierName: null, notes: null,
        saleId: null, unitPriceCents: null, clientName: null, synthetic: true, balance: 0,
      });
    }
  }

  let balance = 0;
  for (const e of entries) {
    balance += e.quantity;
    e.balance = balance;
  }
  return entries;
}

/** O dia em que o estoque zerou pela última vez, se continua zerado. */
export function ranOutOn(entries: LedgerEntry[]): string | null {
  let zeroedOn: string | null = null;
  let balance = 0;
  for (const e of entries) {
    const before = balance;
    balance += e.quantity;
    if (before > 0 && balance <= 0) zeroedOn = e.date;
    if (balance > 0) zeroedOn = null;
  }
  return zeroedOn;
}

/* ---------- Quanto cada compra rendeu ---------- */

export interface StockLot {
  /** Id do movimento de entrada. */
  id: string;
  kind: 'initial' | 'purchase' | 'adjust';
  date: string;
  quantity: number;
  unitCostCents: number | null;
  supplierName: string | null;
  remaining: number;
  /** Unidades que saíram DESTE lote, por motivo. */
  sold: number;
  used: number;
  lost: number;
  adjusted: number;
  /** Quanto entrou com as unidades vendidas deste lote. */
  revenueCents: number;
  /** Dia em que começou a sair (null = ainda tem lote anterior na frente). */
  activeFrom: string | null;
  /** Dia em que acabou (null = ainda tem). */
  finishedAt: string | null;
}

/**
 * As entradas em fila: a primeira que entrou é a primeira que sai. Cada saída
 * é descontada do lote mais antigo que ainda tem unidade, e é assim que se
 * sabe o que cada compra rendeu e quando ela acabou.
 */
export function stockLots(entries: LedgerEntry[]): StockLot[] {
  const lots: StockLot[] = [];
  let lastFinish: string | null = null;

  for (const e of entries) {
    if (e.quantity > 0) {
      lots.push({
        id: e.id,
        kind: e.kind === 'purchase' ? 'purchase' : e.kind === 'initial' ? 'initial' : 'adjust',
        date: e.date,
        quantity: e.quantity,
        unitCostCents: e.unitCostCents,
        supplierName: e.supplierName,
        remaining: e.quantity,
        sold: 0, used: 0, lost: 0, adjusted: 0,
        revenueCents: 0,
        activeFrom: null,
        finishedAt: null,
      });
      continue;
    }
    let left = -e.quantity;
    for (const lot of lots) {
      if (left <= 0) break;
      if (lot.remaining <= 0) continue;
      const take = Math.min(lot.remaining, left);
      if (lot.activeFrom === null) lot.activeFrom = lastFinish && lastFinish > lot.date ? lastFinish : lot.date;
      lot.remaining -= take;
      left -= take;
      if (e.kind === 'sale') {
        lot.sold += take;
        lot.revenueCents += take * (e.unitPriceCents ?? 0);
      } else if (e.kind === 'use') lot.used += take;
      else if (e.kind === 'loss') lot.lost += take;
      else lot.adjusted += take;
      if (lot.remaining === 0) {
        lot.finishedAt = e.date;
        lastFinish = e.date;
      }
    }
    // Saída maior que o estoque lançado: o que sobrou não tem de onde descontar.
  }
  return lots;
}

export interface LotYield {
  /** Dias entre começar a sair e acabar. null = ainda tem. */
  days: number | null;
  /** O que entrou menos o que as unidades vendidas custaram. null sem custo. */
  profitCents: number | null;
}

export function lotYield(lot: StockLot): LotYield {
  const days = lot.finishedAt && lot.activeFrom ? Math.max(1, daysBetween(lot.activeFrom, lot.finishedAt)) : null;
  const profitCents = lot.sold > 0 && lot.unitCostCents ? lot.revenueCents - lot.sold * lot.unitCostCents : null;
  return { days, profitCents };
}

/* ---------- Material de uso: quanto cada unidade aguenta ---------- */

export interface SupplyYield {
  /** Unidades usadas no período medido. */
  units: number;
  /** Dias do período medido. */
  days: number;
  /** Atendimentos feitos no período (dos serviços em que o material entra). */
  attendances: number;
  /** Em média, quantos dias dura uma unidade. */
  daysPerUnit: number;
  /** Em média, quantos atendimentos uma unidade rende. */
  attendancesPerUnit: number;
  /** Custo do material por atendimento. null sem custo ou sem atendimento. */
  costPerAttendanceCents: number | null;
}

/**
 * Quanto rende uma unidade de material. A conta usa o intervalo ENTRE as
 * baixas: o que ela pegou num dia durou até a baixa seguinte. Por isso vale
 * tanto para quem dá baixa ao abrir quanto para quem dá baixa ao terminar, e
 * por isso precisa de pelo menos duas baixas em dias diferentes.
 */
export function supplyYield(
  entries: LedgerEntry[],
  attendanceDates: string[],
  unitCostCents?: number | null,
): SupplyYield | null {
  const uses = entries.filter(e => e.kind === 'use' && e.quantity < 0);
  if (uses.length < 2) return null;
  const first = uses[0].date;
  const last = uses[uses.length - 1].date;
  const days = daysBetween(first, last);
  if (days <= 0) return null;
  // O que saiu no último dia ainda está em uso: fica fora da média.
  const units = uses.filter(e => e.date < last).reduce((s, e) => s - e.quantity, 0);
  if (units <= 0) return null;
  const attendances = attendanceDates.filter(d => d >= first && d < last).length;
  const attendancesPerUnit = attendances / units;
  return {
    units,
    days,
    attendances,
    daysPerUnit: days / units,
    attendancesPerUnit,
    costPerAttendanceCents: unitCostCents && attendancesPerUnit > 0 ? Math.round(unitCostCents / attendancesPerUnit) : null,
  };
}

/**
 * Os dias dos atendimentos que contam para o rendimento de um material:
 * confirmados ou concluídos, até hoje, dos serviços em que ele é usado
 * (sem serviço escolhido = todos).
 */
export function attendanceDatesFor(
  product: Pick<Product, 'service_ids'>,
  appointments: Array<Pick<Appointment, 'date' | 'status' | 'service_id' | 'service_ids' | 'deleted_at'>>,
  todayISO: string,
): string[] {
  const wanted = product.service_ids && product.service_ids.length ? new Set(product.service_ids) : null;
  const out: string[] = [];
  for (const a of appointments) {
    if (a.deleted_at || a.date > todayISO) continue;
    if (a.status !== 'completed' && a.status !== 'confirmed') continue;
    if (wanted) {
      const ids = a.service_ids && a.service_ids.length ? a.service_ids : [a.service_id];
      if (!ids.some(id => wanted.has(id))) continue;
    }
    out.push(a.date);
  }
  return out;
}

/* ---------- Previsão ---------- */

export interface StockForecast {
  /** Unidades que saem por dia, no ritmo recente. */
  perDay: number;
  daysLeft: number;
  /** Dia em que deve acabar. */
  date: string;
}

const FORECAST_WINDOW_DAYS = 60;
const FORECAST_MIN_HISTORY_DAYS = 14;

/**
 * Quando o estoque deve acabar, no ritmo das saídas dos últimos 60 dias. Só
 * responde com história suficiente (duas semanas e pelo menos duas unidades
 * saídas): previsão em cima de uma venda só mais atrapalha do que ajuda.
 */
export function stockForecast(stock: number | null, entries: LedgerEntry[], todayISO: string): StockForecast | null {
  if (stock === null || stock <= 0 || !entries.length) return null;
  const windowStart = addDays(todayISO, -FORECAST_WINDOW_DAYS);
  const historyStart = entries[0].date > windowStart ? entries[0].date : windowStart;
  const span = daysBetween(historyStart, todayISO);
  if (span < FORECAST_MIN_HISTORY_DAYS) return null;
  const out = entries
    .filter(e => e.quantity < 0 && e.kind !== 'adjust' && e.date > historyStart && e.date <= todayISO)
    .reduce((s, e) => s - e.quantity, 0);
  if (out < 2) return null;
  const perDay = out / span;
  const daysLeft = Math.min(999, Math.ceil(stock / perDay));
  return { perDay, daysLeft, date: addDays(todayISO, daysLeft) };
}

/* ---------- Resumos ---------- */

/** Dinheiro parado no estoque, a preço de custo. */
export function stockValueCents(products: Array<Pick<Product, 'stock' | 'cost_cents'>>): number {
  return products.reduce((s, p) => s + (tracksStock(p) ? Math.max(0, p.stock as number) * (p.cost_cents || 0) : 0), 0);
}

/** Quanto ela gastou em compras num intervalo de datas (inclusive). */
export function purchasesCents(moves: StockMove[], start?: string, end?: string): number {
  let total = 0;
  for (const m of moves) {
    if (m.kind !== 'purchase' || m.quantity <= 0) continue;
    if (start && m.date < start) continue;
    if (end && m.date > end) continue;
    total += m.quantity * (m.unit_cost_cents || 0);
  }
  return total;
}

/** A compra mais recente de um produto. */
export function lastPurchase(productId: string, moves: StockMove[]): StockMove | null {
  let last: StockMove | null = null;
  for (const m of moves) {
    if (m.product_id !== productId || m.kind !== 'purchase') continue;
    if (!last || m.date > last.date || (m.date === last.date && m.created_at > last.created_at)) last = m;
  }
  return last;
}

export interface SupplierStat {
  purchases: number;
  totalCents: number;
  lastDate: string | null;
  /** Produtos que ela já comprou dele, do mais recente para o mais antigo. */
  productIds: string[];
}

export function supplierStats(supplierId: string, moves: StockMove[]): SupplierStat {
  const mine = moves
    .filter(m => m.kind === 'purchase' && m.supplier_id === supplierId)
    .sort((a, b) => b.date.localeCompare(a.date) || b.created_at.localeCompare(a.created_at));
  return {
    purchases: mine.length,
    totalCents: mine.reduce((s, m) => s + m.quantity * (m.unit_cost_cents || 0), 0),
    lastDate: mine[0]?.date ?? null,
    productIds: [...new Set(mine.map(m => m.product_id))],
  };
}
