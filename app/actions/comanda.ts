'use server';

import { revalidatePath } from 'next/cache';
import { authorizeProfessional } from '@/lib/auth/authorize-professional';
import { isDemo } from '@/lib/demo';
import { closeComanda, reopenComanda, type SaleItemInput } from '@/lib/products/comanda';
import type { AppointmentStatus } from '@/types/database';

/** Hoje em São Paulo — o servidor roda em UTC. */
const todayInSaoPaulo = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());

/** Fechar (ou reabrir) a comanda mexe na agenda, na lista e no faturamento. */
function revalidateComanda() {
  revalidatePath('/dashboard');
  revalidatePath('/dashboard/agenda');
  revalidatePath('/dashboard/appointments');
  revalidatePath('/dashboard/products');
  revalidatePath('/dashboard/finance');
  revalidatePath('/dashboard/sales');
}

/**
 * Finaliza o atendimento fechando a comanda: os produtos que a cliente levou
 * entram junto, com a mesma forma de pagamento. Sem produto nenhum, é a
 * finalização de sempre (forma de pagamento + status concluído).
 */
export async function closeComandaAction(professionalId: string, appointmentId: string, input: {
  paymentMethod?: string | null;
  items?: SaleItemInput[];
}) {
  try {
    if (isDemo(professionalId)) return { success: true as const, sales: [], productsCents: 0 };
    if (!await authorizeProfessional(professionalId)) return { success: false as const, error: 'Não autorizado.' };

    const res = await closeComanda(professionalId, appointmentId, {
      paymentMethod: input?.paymentMethod,
      items: input?.items,
      today: todayInSaoPaulo(),
    });
    if (res.success) revalidateComanda();
    return res;
  } catch (e: unknown) {
    return { success: false as const, error: e instanceof Error ? e.message : 'Erro ao finalizar o atendimento.' };
  }
}

/** O "Desfazer" da finalização: status de antes e produtos de volta ao estoque. */
export async function reopenComandaAction(professionalId: string, appointmentId: string, input: {
  status: AppointmentStatus;
  saleIds?: string[];
}) {
  try {
    if (isDemo(professionalId)) return { success: true as const };
    if (!await authorizeProfessional(professionalId)) return { success: false as const, error: 'Não autorizado.' };

    const res = await reopenComanda(professionalId, appointmentId, { status: input?.status, saleIds: input?.saleIds });
    if (res.success) revalidateComanda();
    return res;
  } catch (e: unknown) {
    return { success: false as const, error: e instanceof Error ? e.message : 'Erro ao desfazer a finalização.' };
  }
}
