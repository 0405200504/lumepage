import { dbService } from '@/lib/supabase/db';
import type { Product, ProductSupplier, StockMove } from '@/types/database';
import { isSupply } from './stock';

/**
 * ============================================================================
 * Controle de estoque — o que GRAVA, sem nada do Next (migração v59)
 * ============================================================================
 *
 * Toda mudança de saldo que não é venda passa por aqui: compra, baixa (uso no
 * atendimento ou perda) e conferência. Cada uma faz as duas coisas juntas:
 * grava o movimento (a história) e acerta `products.stock` (o saldo).
 *
 * A ordem é sempre história primeiro, saldo depois. Se a história não puder
 * ser gravada (migração pendente), nada muda e a tela avisa.
 *
 * As actions (app/actions/stock.ts) cuidam de sessão e cache; os testes
 * (scripts/test-estoque.mts) rodam estas funções no banco simulado.
 */

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_QTY = 9999;

type Fail = { success: false; error: string };
const fail = (error: string): Fail => ({ success: false, error });

const cents = (v: unknown) => Math.max(0, Math.round(Number(v) || 0));
const clean = (v: unknown, max = 300) => String(v ?? '').trim().slice(0, max);

/** Data informada, se válida e não futura; senão hoje. */
function dayOf(input: string | null | undefined, today: string): string {
  return input && DATE_RE.test(input) && input <= today ? input : today;
}

async function productOf(professionalId: string, productId: string): Promise<Product | null> {
  const catalog = await dbService.getProductsByProfessional(professionalId);
  return catalog.find(p => p.id === productId) || null;
}

/** Só dígitos; vazio vira null. */
const phoneOf = (v: unknown): string | null => String(v ?? '').replace(/\D/g, '').slice(0, 15) || null;

/* ---------- Fornecedores ---------- */

export interface SupplierInput {
  id?: string | null;
  name: string;
  whatsapp?: string | null;
  notes?: string | null;
}

export async function saveSupplier(
  professionalId: string,
  input: SupplierInput,
): Promise<{ success: true; supplier: ProductSupplier } | Fail> {
  const name = clean(input.name, 80);
  if (!name) return fail('Dê um nome para o fornecedor.');
  const list = await dbService.getSuppliersByProfessional(professionalId);
  const twin = list.find(s => s.name.trim().toLowerCase() === name.toLowerCase() && s.id !== input.id);
  if (twin) return fail('Você já tem um fornecedor com esse nome.');

  const data = { name, whatsapp: phoneOf(input.whatsapp), notes: clean(input.notes) || null };
  if (input.id) {
    const supplier = await dbService.updateSupplier(input.id, professionalId, data);
    if (!supplier) return fail('Fornecedor não encontrado.');
    return { success: true, supplier };
  }
  const supplier = await dbService.createSupplier({ professional_id: professionalId, ...data });
  return { success: true, supplier };
}

/**
 * O fornecedor de uma compra: o escolhido na lista (tem de ser dela) ou, se
 * ela digitou um nome, o que já existe com esse nome; se não existe, nasce.
 */
async function supplierFor(
  professionalId: string,
  supplierId: string | null | undefined,
  typedName: string | null | undefined,
): Promise<ProductSupplier | null> {
  const name = clean(typedName, 80);
  if (!supplierId && !name) return null;
  const list = await dbService.getSuppliersByProfessional(professionalId);
  if (supplierId) {
    const found = list.find(s => s.id === supplierId);
    if (found) return found;
  }
  if (!name) return null;
  return list.find(s => s.name.trim().toLowerCase() === name.toLowerCase())
    || dbService.createSupplier({ professional_id: professionalId, name, whatsapp: null, notes: null });
}

/* ---------- Compra ---------- */

export interface PurchaseInput {
  productId: string;
  quantity: number;
  /** Quanto custou cada unidade. Sem ele, vale o custo que já está no produto. */
  unitCostCents?: number;
  supplierId?: string | null;
  /** Nome digitado na hora: cadastra o fornecedor se ele ainda não existe. */
  supplierName?: string | null;
  date?: string | null;
  notes?: string | null;
  /** Lançar a compra em Contas, como saída. Só para material de uso. */
  postToFinance?: boolean;
}

/**
 * Registra uma compra: entra no estoque, guarda quanto custou e de quem foi, e
 * o custo do produto passa a ser o desta compra (é o que as próximas vendas
 * descontam).
 *
 * Produto de venda NÃO vai para Contas: o custo dele já entra lá a cada venda.
 * Material de uso nunca é vendido, então a compra é a única hora de lançar.
 */
export async function registerPurchase(
  professionalId: string,
  input: PurchaseInput,
  today: string,
): Promise<{ success: true; move: StockMove; stock: number; totalCents: number; posted: boolean } | Fail> {
  const product = await productOf(professionalId, input.productId);
  if (!product) return fail('Produto não encontrado. Atualize a página e tente de novo.');
  const quantity = Math.floor(Number(input.quantity));
  if (!(quantity >= 1 && quantity <= MAX_QTY)) return fail('Informe quantas unidades você comprou.');

  const unitCost = input.unitCostCents !== undefined ? cents(input.unitCostCents) : (product.cost_cents || 0);
  const date = dayOf(input.date, today);
  const totalCents = quantity * unitCost;
  const supplier = await supplierFor(professionalId, input.supplierId, input.supplierName);

  const wantsFinance = !!input.postToFinance && isSupply(product) && totalCents > 0;
  let transactionId: string | null = null;
  if (wantsFinance) {
    const transaction = await dbService.createTransaction({
      professional_id: professionalId,
      type: 'expense',
      amount_cents: totalCents,
      category: 'Produtos e materiais',
      description: `Compra: ${quantity}× ${product.name}${supplier ? ` — ${supplier.name}` : ''}`,
      date,
    });
    transactionId = transaction.id;
  }

  let move: StockMove;
  try {
    move = await dbService.createStockMove({
      professional_id: professionalId,
      product_id: product.id,
      kind: 'purchase',
      quantity,
      unit_cost_cents: unitCost,
      supplier_id: supplier?.id ?? null,
      supplier_name: supplier?.name ?? null,
      transaction_id: transactionId,
      date,
      notes: clean(input.notes) || null,
    });
  } catch (e) {
    // A compra não ficou registrada: a saída de Contas também não pode ficar.
    if (transactionId) await dbService.deleteTransaction(transactionId, professionalId).catch(() => {});
    throw e;
  }

  // Primeira compra de um produto que não controlava estoque: passa a controlar.
  const stock = (product.stock ?? 0) + quantity;
  await dbService.updateProduct(product.id, professionalId, {
    stock,
    ...(unitCost > 0 && unitCost !== product.cost_cents ? { cost_cents: unitCost } : {}),
  });

  return { success: true, move, stock, totalCents, posted: !!transactionId };
}

/* ---------- Baixa (uso e perda) ---------- */

export interface ExitInput {
  productId: string;
  quantity: number;
  /** use = usou no atendimento; loss = perda, quebra ou vencido. */
  kind: 'use' | 'loss';
  date?: string | null;
  notes?: string | null;
}

export async function registerExit(
  professionalId: string,
  input: ExitInput,
  today: string,
): Promise<{ success: true; move: StockMove; stock: number } | Fail> {
  if (input.kind !== 'use' && input.kind !== 'loss') return fail('Escolha o motivo da baixa.');
  const product = await productOf(professionalId, input.productId);
  if (!product) return fail('Produto não encontrado. Atualize a página e tente de novo.');
  if (product.stock === null || product.stock === undefined) return fail('Este produto não controla estoque. Registre uma compra para começar.');
  const quantity = Math.floor(Number(input.quantity));
  if (!(quantity >= 1 && quantity <= MAX_QTY)) return fail('Informe quantas unidades saíram.');
  if (quantity > product.stock) {
    return fail(product.stock === 0
      ? `${product.name} já está sem estoque.`
      : `Você tem só ${product.stock} ${product.stock === 1 ? 'unidade' : 'unidades'} de ${product.name}.`);
  }

  const move = await dbService.createStockMove({
    professional_id: professionalId,
    product_id: product.id,
    kind: input.kind,
    quantity: -quantity,
    unit_cost_cents: product.cost_cents || null,
    supplier_id: null,
    supplier_name: null,
    date: dayOf(input.date, today),
    notes: clean(input.notes) || null,
  });
  const stock = product.stock - quantity;
  await dbService.updateProduct(product.id, professionalId, { stock });
  return { success: true, move, stock };
}

/* ---------- Conferência ---------- */

/**
 * Conferência: ela contou as unidades e o número não bateu com o do painel. O
 * saldo passa a ser o que ela contou e a diferença fica na história.
 */
export async function countStock(
  professionalId: string,
  input: { productId: string; counted: number; notes?: string | null },
  today: string,
): Promise<{ success: true; move: StockMove | null; stock: number; diff: number } | Fail> {
  const product = await productOf(professionalId, input.productId);
  if (!product) return fail('Produto não encontrado. Atualize a página e tente de novo.');
  const counted = Math.floor(Number(input.counted));
  if (!(counted >= 0 && counted <= 99999)) return fail('Informe quantas unidades você contou.');

  const diff = counted - (product.stock ?? 0);
  // Contagem igual ao saldo (ou primeira contagem zerada): só garante que o produto controla estoque.
  if (diff === 0) {
    if (product.stock === null || product.stock === undefined) await dbService.updateProduct(product.id, professionalId, { stock: 0 });
    return { success: true, move: null, stock: counted, diff: 0 };
  }
  const move = await dbService.createStockMove({
    professional_id: professionalId,
    product_id: product.id,
    // Primeira contagem de um produto que não controlava: é o estoque que já existia.
    kind: product.stock === null || product.stock === undefined ? 'initial' : 'adjust',
    quantity: diff,
    unit_cost_cents: product.cost_cents || null,
    supplier_id: null,
    supplier_name: null,
    date: today,
    notes: clean(input.notes) || null,
  });
  await dbService.updateProduct(product.id, professionalId, { stock: counted });
  return { success: true, move, stock: counted, diff };
}

/* ---------- Desfazer ---------- */

/**
 * Desfaz uma compra, uma baixa ou uma conferência lançada por engano: o saldo
 * volta e a linha sai da história. Compra que foi para Contas leva a saída de
 * lá junto. Venda não se desfaz por aqui (é pela aba Vendas, para sair também
 * do faturamento).
 */
export async function undoStockMove(
  professionalId: string,
  moveId: string,
): Promise<{ success: true; stock: number | null } | Fail> {
  const move = await dbService.getStockMoveById(moveId, professionalId);
  if (!move) return fail('Lançamento não encontrado. Atualize a página.');
  if (move.kind === 'sale' || move.sale_id) return fail('Para desfazer uma venda, use a aba Vendas: assim ela sai também do faturamento.');

  const product = await productOf(professionalId, move.product_id);
  if (product && product.stock !== null && product.stock !== undefined && product.stock - move.quantity < 0) {
    return fail('Não dá para desfazer: parte dessas unidades já saiu do estoque.');
  }

  await dbService.deleteStockMove(move.id, professionalId);
  if (move.transaction_id) await dbService.deleteTransaction(move.transaction_id, professionalId).catch(() => {});

  let stock: number | null = null;
  if (product && product.stock !== null && product.stock !== undefined) {
    stock = product.stock - move.quantity;
    await dbService.updateProduct(product.id, professionalId, { stock });
  }
  return { success: true, stock };
}

/* ---------- Estoque digitado direto no cadastro do produto ---------- */

/**
 * O número do estoque mudou pela janela do produto (não por compra, venda ou
 * baixa): guarda a diferença na história, para o saldo nunca mudar sem deixar
 * rastro. "Melhor esforço": o cadastro do produto não pode falhar por isso.
 */
export async function noteStockEdit(
  professionalId: string,
  productId: string,
  before: number | null | undefined,
  after: number | null | undefined,
  today: string,
  unitCostCents?: number | null,
): Promise<void> {
  if (after === null || after === undefined) return;
  const was = before ?? null;
  const diff = after - (was ?? 0);
  if (diff === 0) return;
  await dbService.createStockMove({
    professional_id: professionalId,
    product_id: productId,
    kind: was === null ? 'initial' : 'adjust',
    quantity: diff,
    unit_cost_cents: unitCostCents || null,
    supplier_id: null,
    supplier_name: null,
    date: today,
    notes: null,
  }).catch(() => {});
}
