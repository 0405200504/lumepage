'use server';

import { revalidatePath } from 'next/cache';
import { dbService } from '@/lib/supabase/db';
import { authorizeProfessional } from '@/lib/auth/authorize-professional';
import { isDemo } from '@/lib/demo';
import type { Product, ProductSale } from '@/types/database';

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
}

// ===================== CATÁLOGO =====================
export async function createProductAction(professionalId: string, input: ProductInput) {
  try {
    if (isDemo(professionalId)) return { success: true as const };
    if (!await authorizeProfessional(professionalId)) return { success: false as const, error: 'Não autorizado.' };
    const name = (input.name || '').trim();
    if (!name) return { success: false as const, error: 'Dê um nome para o produto.' };

    const product = await dbService.createProduct({
      professional_id: professionalId,
      name,
      description: null,
      price_cents: cents(input.priceCents),
      cost_cents: cents(input.costCents),
      stock: stockOf(input.stock),
      is_active: input.isActive !== false,
    });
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

    const patch: Partial<Pick<Product, 'name' | 'price_cents' | 'cost_cents' | 'stock' | 'is_active'>> = {};
    if (input.name !== undefined) {
      const name = input.name.trim();
      if (!name) return { success: false as const, error: 'Dê um nome para o produto.' };
      patch.name = name;
    }
    if (input.priceCents !== undefined) patch.price_cents = cents(input.priceCents);
    if (input.costCents !== undefined) patch.cost_cents = cents(input.costCents);
    if (input.stock !== undefined) patch.stock = stockOf(input.stock);
    if (input.isActive !== undefined) patch.is_active = input.isActive;

    const product = await dbService.updateProduct(productId, professionalId, patch);
    if (!product) return { success: false as const, error: 'Produto não encontrado.' };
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
export interface SaleItemInput {
  productId: string;
  quantity: number;
  /** Preço cobrado por unidade. Sem ele, vale o preço do catálogo. */
  unitPriceCents?: number;
}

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

    const items = (input.items || []).filter(i => i && i.productId && Number(i.quantity) > 0);
    if (!items.length) return { success: false as const, error: 'Escolha pelo menos um produto.' };

    const today = todayInSaoPaulo();
    const date = input.date && DATE_RE.test(input.date) ? input.date : today;
    if (date > today) return { success: false as const, error: 'A data da venda não pode ser no futuro.' };

    // Só os produtos DELA: um id de outra conta não casa com nada.
    const catalog = await dbService.getProductsByProfessional(professionalId);
    const byId = new Map(catalog.map(p => [p.id, p]));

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

    const rows: Omit<ProductSale, 'id' | 'created_at'>[] = [];
    for (const item of items) {
      const product = byId.get(item.productId);
      if (!product) return { success: false as const, error: 'Um dos produtos não existe mais. Atualize a página e tente de novo.' };
      const quantity = Math.floor(Number(item.quantity));
      if (quantity < 1 || quantity > 999) return { success: false as const, error: `Quantidade inválida para ${product.name}.` };
      rows.push({
        professional_id: professionalId,
        product_id: product.id,
        product_name: product.name,
        quantity,
        unit_price_cents: item.unitPriceCents !== undefined ? cents(item.unitPriceCents) : product.price_cents,
        unit_cost_cents: product.cost_cents || 0,
        client_id: clientId,
        client_name: clientName,
        payment_method: (input.paymentMethod || '').trim() || null,
        date,
        notes: (input.notes || '').trim() || null,
      });
    }

    const sales = await dbService.createProductSales(rows);
    // Baixa do estoque depois de gravada a venda: se a baixa falhar, o
    // faturamento continua certo e o estoque se corrige à mão.
    for (const row of rows) {
      if (row.product_id) await dbService.adjustProductStock(row.product_id, professionalId, -row.quantity).catch(() => {});
    }

    revalidateMoney();
    const totalCents = rows.reduce((s, r) => s + r.quantity * r.unit_price_cents, 0);
    return { success: true as const, sales, totalCents };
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
    await dbService.deleteProductSale(saleId, professionalId);
    if (sale.product_id) await dbService.adjustProductStock(sale.product_id, professionalId, sale.quantity).catch(() => {});
    revalidateMoney();
    return { success: true as const };
  } catch (e: unknown) {
    return { success: false as const, error: e instanceof Error ? e.message : 'Erro ao desfazer a venda.' };
  }
}
