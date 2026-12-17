'use server';

import { revalidatePath } from 'next/cache';
import { dbService } from '@/lib/supabase/db';
import { authorizeProfessional } from '@/lib/auth/authorize-professional';
import { isDemo } from '@/lib/demo';
import { buildSaleRows, recordSales, saleRowsTotalCents, undoSales, validSaleItems, type SaleItemInput } from '@/lib/products/comanda';
import { noteStockEdit } from '@/lib/products/stock-ops';
import type { Product, ProductUsage } from '@/types/database';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Hoje em São Paulo — o servidor roda em UTC. */
const todayInSaoPaulo = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());

const cents = (v: unknown) => Math.max(0, Math.round(Number(v) || 0));

/** Estoque informado: inteiro ≥ 0, ou null quando ela não controla estoque. */
const stockOf = (v: unknown): number | null =>
  v === null || v === undefined || v === '' ? null : Math.max(0, Math.floor(Number(v) || 0));

/** Produto vendido mexe no faturamento de quatro telas. */
function revalidateMoney() {
  revalidatePath('/dashboard');
  revalidatePath('/dashboard/products');
  revalidatePath('/dashboard/finance');
  revalidatePath('/dashboard/sales');
}

export interface ProductInput {
  name: string;
  priceCents: number;
  costCents?: number;
  /** null = não controla estoque. */
  stock?: number | null;
  isActive?: boolean;
  /** 'supply' = material de uso no atendimento: fica fora da venda. */
  usage?: ProductUsage;
  /** A partir de quantas unidades o painel avisa que está acabando. */
  minStock?: number;
  /** Material: serviços em que ele é usado (vazio = todos). */
  serviceIds?: string[] | null;
}

const usageOf = (v: unknown): ProductUsage => (v === 'supply' ? 'supply' : 'sale');
const minStockOf = (v: unknown) => Math.min(999, Math.max(0, Math.floor(Number(v) || 0)));

/** Só serviços DELA: id de outra conta é descartado. Nenhum = todos (null). */
async function ownServiceIds(professionalId: string, ids: string[] | null | undefined): Promise<string[] | null> {
  if (!ids || !ids.length) return null;
  const own = new Set((await dbService.getServicesByProfessional(professionalId)).map(s => s.id));
  const kept = [...new Set(ids)].filter(id => own.has(id));
  return kept.length ? kept : null;
}

// ===================== CATÁLOGO =====================
export async function createProductAction(professionalId: string, input: ProductInput) {
  try {
    if (isDemo(professionalId)) return { success: true as const };
    if (!await authorizeProfessional(professionalId)) return { success: false as const, error: 'Não autorizado.' };
    const name = (input.name || '').trim();
    if (!name) return { success: false as const, error: 'Dê um nome para o produto.' };

    const usage = usageOf(input.usage);
    const product = await dbService.createProduct({
      professional_id: professionalId,
      name,
      description: null,
      // Material de uso não tem preço de venda.
      price_cents: usage === 'supply' ? 0 : cents(input.priceCents),
      cost_cents: cents(input.costCents),
      stock: stockOf(input.stock),
      is_active: input.isActive !== false,
      usage,
      min_stock: input.minStock === undefined ? 2 : minStockOf(input.minStock),
      service_ids: usage === 'supply' ? await ownServiceIds(professionalId, input.serviceIds) : null,
    });
    // O estoque com que o produto nasce abre a história dele.
    await noteStockEdit(professionalId, product.id, null, product.stock, todayInSaoPaulo(), product.cost_cents);
    revalidatePath('/dashboard/products');
    return { success: true as const, product };
  } catch (e: unknown) {
    return { success: false as const, error: e instanceof Error ? e.message : 'Erro ao cadastrar o produto.' };
  }
}

export async function updateProductAction(professionalId: string, productId: string, input: Partial<ProductInput>) {
  try {
    if (isDemo(professionalId)) return { success: true as const };
    if (!await authorizeProfessional(professionalId)) return { success: false as const, error: 'Não autorizado.' };

    const patch: Partial<Pick<Product, 'name' | 'price_cents' | 'cost_cents' | 'stock' | 'is_active' | 'usage' | 'min_stock' | 'service_ids'>> = {};
    if (input.name !== undefined) {
      const name = input.name.trim();
      if (!name) return { success: false as const, error: 'Dê um nome para o produto.' };
      patch.name = name;
    }
    if (input.priceCents !== undefined) patch.price_cents = cents(input.priceCents);
    if (input.costCents !== undefined) patch.cost_cents = cents(input.costCents);
    if (input.stock !== undefined) patch.stock = stockOf(input.stock);
    if (input.isActive !== undefined) patch.is_active = input.isActive;
    if (input.usage !== undefined) {
      patch.usage = usageOf(input.usage);
      if (patch.usage === 'supply') patch.price_cents = 0;
    }
    if (input.minStock !== undefined) patch.min_stock = minStockOf(input.minStock);
    if (input.serviceIds !== undefined) patch.service_ids = await ownServiceIds(professionalId, input.serviceIds);

    // O saldo de antes, para a diferença digitada aqui ficar na história do estoque.
    const before = patch.stock !== undefined
      ? (await dbService.getProductsByProfessional(professionalId)).find(p => p.id === productId)
      : undefined;

    const product = await dbService.updateProduct(productId, professionalId, patch);
    if (!product) return { success: false as const, error: 'Produto não encontrado.' };
    if (before) await noteStockEdit(professionalId, productId, before.stock, product.stock, todayInSaoPaulo(), product.cost_cents);
    revalidatePath('/dashboard/products');
    return { success: true as const, product };
  } catch (e: unknown) {
    return { success: false as const, error: e instanceof Error ? e.message : 'Erro ao atualizar o produto.' };
  }
}

export async function deleteProductAction(professionalId: string, productId: string) {
  try {
    if (isDemo(professionalId)) return { success: true as const };
    if (!await authorizeProfessional(professionalId)) return { success: false as const, error: 'Não autorizado.' };
    await dbService.deleteProduct(productId, professionalId);
    revalidatePath('/dashboard/products');
    return { success: true as const };
  } catch (e: unknown) {
    return { success: false as const, error: e instanceof Error ? e.message : 'Erro ao excluir o produto.' };
  }
}

// ===================== VENDAS =====================
/**
 * Registra uma venda de um ou mais produtos. Cada produto vira uma linha em
 * product_sales com o nome, o preço cobrado e o custo DAQUELE momento — o que
 * já foi vendido não muda se o catálogo mudar depois. Entra no faturamento
 * pela data da venda e, se o produto controla estoque, baixa a quantidade.
 */
export async function sellProductsAction(professionalId: string, input: {
  items: SaleItemInput[];
  clientId?: string | null;
  clientName?: string | null;
  paymentMethod?: string | null;
  date?: string;
  notes?: string | null;
}) {
  try {
    if (isDemo(professionalId)) return { success: true as const, totalCents: 0 };
    if (!await authorizeProfessional(professionalId)) return { success: false as const, error: 'Não autorizado.' };

    const items = validSaleItems(input.items);
    if (!items.length) return { success: false as const, error: 'Escolha pelo menos um produto.' };

    const today = todayInSaoPaulo();
    const date = input.date && DATE_RE.test(input.date) ? input.date : today;
    if (date > today) return { success: false as const, error: 'A data da venda não pode ser no futuro.' };

    // Cliente: se veio o id, tem de ser cliente dela; o nome vem do cadastro.
    let clientId: string | null = null;
    let clientName = (input.clientName || '').trim() || null;
    if (input.clientId) {
      const client = await dbService.getClientById(input.clientId);
      if (client && client.professional_id === professionalId) {
        clientId = client.id;
        clientName = client.name;
      }
    }

    // Só os produtos DELA: um id de outra conta não casa com nada.
    const catalog = await dbService.getProductsByProfessional(professionalId);
    const built = buildSaleRows(catalog, items, {
      professionalId,
      clientId,
      clientName,
      paymentMethod: (input.paymentMethod || '').trim() || null,
      date,
      notes: input.notes,
    });
    if (built.error !== undefined) return { success: false as const, error: built.error };

    // Grava e baixa o estoque (a baixa vem depois: se falhar, o faturamento
    // continua certo e o estoque se corrige à mão).
    const sales = await recordSales(professionalId, built.rows);

    revalidateMoney();
    return { success: true as const, sales, totalCents: saleRowsTotalCents(built.rows) };
  } catch (e: unknown) {
    return { success: false as const, error: e instanceof Error ? e.message : 'Erro ao registrar a venda.' };
  }
}

/** Desfaz uma venda: sai do faturamento e a quantidade volta para o estoque. */
export async function deleteProductSaleAction(professionalId: string, saleId: string) {
  try {
    if (isDemo(professionalId)) return { success: true as const };
    if (!await authorizeProfessional(professionalId)) return { success: false as const, error: 'Não autorizado.' };
    const sale = await dbService.getProductSaleById(saleId, professionalId);
    if (!sale) return { success: false as const, error: 'Venda não encontrada.' };
    await undoSales(professionalId, [sale]);
    revalidateMoney();
    return { success: true as const };
  } catch (e: unknown) {
    return { success: false as const, error: e instanceof Error ? e.message : 'Erro ao desfazer a venda.' };
  }
}
