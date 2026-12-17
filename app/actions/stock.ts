'use server';

import { revalidatePath } from 'next/cache';
import { dbService } from '@/lib/supabase/db';
import { authorizeProfessional } from '@/lib/auth/authorize-professional';
import { isDemo } from '@/lib/demo';
import {
  countStock, registerExit, registerPurchase, saveSupplier, undoStockMove,
  type ExitInput, type PurchaseInput, type SupplierInput,
} from '@/lib/products/stock-ops';

/**
 * Controle de estoque (migração v59): compra, baixa, conferência e
 * fornecedores. As regras moram em lib/products/stock-ops.ts; aqui ficam só a
 * sessão e o cache.
 */

/** Hoje em São Paulo — o servidor roda em UTC. */
const todayInSaoPaulo = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());

const DENIED = { success: false as const, error: 'Não autorizado.' };
const oops = (e: unknown, fallback: string) =>
  ({ success: false as const, error: e instanceof Error ? e.message : fallback });

/** Compra de material lançada em Contas mexe no financeiro e no Início. */
function revalidateStock(money = false) {
  revalidatePath('/dashboard/products');
  if (money) {
    revalidatePath('/dashboard');
    revalidatePath('/dashboard/finance');
  }
}

export async function registerPurchaseAction(professionalId: string, input: PurchaseInput) {
  try {
    if (isDemo(professionalId)) return { success: true as const };
    if (!await authorizeProfessional(professionalId)) return DENIED;
    const res = await registerPurchase(professionalId, input, todayInSaoPaulo());
    if (res.success) revalidateStock(res.posted);
    return res;
  } catch (e: unknown) {
    return oops(e, 'Erro ao registrar a compra.');
  }
}

export async function registerStockExitAction(professionalId: string, input: ExitInput) {
  try {
    if (isDemo(professionalId)) return { success: true as const };
    if (!await authorizeProfessional(professionalId)) return DENIED;
    const res = await registerExit(professionalId, input, todayInSaoPaulo());
    if (res.success) revalidateStock();
    return res;
  } catch (e: unknown) {
    return oops(e, 'Erro ao dar baixa no estoque.');
  }
}

export async function countStockAction(professionalId: string, input: { productId: string; counted: number; notes?: string | null }) {
  try {
    if (isDemo(professionalId)) return { success: true as const };
    if (!await authorizeProfessional(professionalId)) return DENIED;
    const res = await countStock(professionalId, input, todayInSaoPaulo());
    if (res.success) revalidateStock();
    return res;
  } catch (e: unknown) {
    return oops(e, 'Erro ao salvar a conferência.');
  }
}

export async function undoStockMoveAction(professionalId: string, moveId: string) {
  try {
    if (isDemo(professionalId)) return { success: true as const };
    if (!await authorizeProfessional(professionalId)) return DENIED;
    const res = await undoStockMove(professionalId, moveId);
    if (res.success) revalidateStock(true);
    return res;
  } catch (e: unknown) {
    return oops(e, 'Erro ao desfazer o lançamento.');
  }
}

export async function saveSupplierAction(professionalId: string, input: SupplierInput) {
  try {
    if (isDemo(professionalId)) return { success: true as const };
    if (!await authorizeProfessional(professionalId)) return DENIED;
    const res = await saveSupplier(professionalId, input);
    if (res.success) revalidateStock();
    return res;
  } catch (e: unknown) {
    return oops(e, 'Erro ao salvar o fornecedor.');
  }
}

export async function deleteSupplierAction(professionalId: string, supplierId: string) {
  try {
    if (isDemo(professionalId)) return { success: true as const };
    if (!await authorizeProfessional(professionalId)) return DENIED;
    await dbService.deleteSupplier(supplierId, professionalId);
    revalidateStock();
    return { success: true as const };
  } catch (e: unknown) {
    return oops(e, 'Erro ao excluir o fornecedor.');
  }
}
