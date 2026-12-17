'use server';

import { authorizeProfessional } from '@/lib/auth/authorize-professional';
import { isDemo } from '@/lib/demo';
import { saveLocationPrices, type LocationPriceChange } from '@/lib/locations/price-ops';

/**
 * Tabela "Preços por local" da tela de Serviços (migração v60): grava o preço
 * próprio de vários serviços em cada local, de uma vez. A regra mora em
 * lib/locations/price-ops.ts; aqui fica só a sessão.
 */
export async function saveLocationPricesAction(professionalId: string, changes: LocationPriceChange[]) {
  try {
    if (isDemo(professionalId)) return { success: true as const, saved: 0 };
    if (!await authorizeProfessional(professionalId)) return { success: false as const, error: 'Não autorizado.' };
    return await saveLocationPrices(professionalId, changes);
  } catch (e: unknown) {
    return { success: false as const, error: e instanceof Error ? e.message : 'Erro ao salvar os preços por local.' };
  }
}
