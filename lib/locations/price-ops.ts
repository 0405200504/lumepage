import { dbService } from '@/lib/supabase/db';
import type { Service } from '@/types/database';
import { cleanLocationPrices } from './prices';

/**
 * Preço por local — o que GRAVA, sem nada do Next (migração v60).
 *
 * As actions (app/actions/location-prices.ts) cuidam de sessão; os testes
 * (scripts/test-precos-local.mts) rodam estas funções no banco simulado.
 */

export const LOCATION_PRICES_MIGRATION_HINT =
  'O preço por local ainda não foi ativado nesta conta. Rode supabase/migration_v60_precos_por_local.sql no Supabase.';

export interface LocationPriceChange {
  serviceId: string;
  /** Por local: centavos, ou null para voltar ao preço padrão naquele local. */
  prices: Record<string, number | null>;
}

/** Os ids dos locais DELA (ativos ou não: um local desligado pode voltar). */
export async function ownLocationIds(professionalId: string): Promise<Set<string>> {
  const locations = await dbService.getLocationsByProfessional(professionalId).catch(() => []);
  return new Set(locations.map(l => l.id));
}

/**
 * O mapa de preços por local que pode ser gravado num serviço dela: só locais
 * DELA, só valores válidos. Usado ao criar e ao editar um serviço.
 */
export async function ownLocationPrices(professionalId: string, input: unknown): Promise<Record<string, number> | null> {
  if (!input) return null;
  return cleanLocationPrices(input, await ownLocationIds(professionalId));
}

/**
 * Grava os preços por local de vários serviços de uma vez (a tabela "Preços
 * por local"). Cada mudança mexe só nos locais que vieram: os outros locais do
 * serviço ficam como estavam. Serviço ou local de outra conta é ignorado.
 */
export async function saveLocationPrices(
  professionalId: string,
  changes: LocationPriceChange[],
): Promise<{ success: true; saved: number } | { success: false; error: string }> {
  if (!Array.isArray(changes) || changes.length === 0) return { success: true, saved: 0 };
  if (changes.length > 500) return { success: false, error: 'Muitos serviços de uma vez. Salve em partes.' };

  const [services, allowed] = await Promise.all([
    dbService.getServicesByProfessional(professionalId),
    ownLocationIds(professionalId),
  ]);
  if (allowed.size === 0) return { success: false, error: 'Cadastre seus locais de atendimento antes de definir o preço de cada um.' };
  const byId = new Map(services.map(s => [s.id, s]));

  let saved = 0;
  for (const change of changes) {
    const service = byId.get(change?.serviceId);
    if (!service || !change.prices || typeof change.prices !== 'object') continue;

    const merged: Record<string, number | null> = { ...(service.location_prices || {}) };
    for (const [locationId, cents] of Object.entries(change.prices)) {
      if (!allowed.has(locationId)) continue;
      merged[locationId] = cents === null ? null : cents;
    }
    const next = cleanLocationPrices(merged, allowed);
    if (sameMap(next, service.location_prices ?? null)) continue;

    const row: Service = await dbService.upsertService({ id: service.id, professional_id: professionalId, location_prices: next });
    // Banco sem a coluna (migração pendente): a gravação "passa" sem guardar o
    // preço. Melhor avisar do que deixar ela achar que salvou.
    if (next !== null && !row?.location_prices) return { success: false, error: LOCATION_PRICES_MIGRATION_HINT };
    saved++;
  }
  return { success: true, saved };
}

function sameMap(a: Record<string, number> | null, b: Record<string, number> | null): boolean {
  const ka = Object.keys(a || {});
  const kb = Object.keys(b || {});
  return ka.length === kb.length && ka.every(k => (a as Record<string, number>)[k] === (b || {})[k]);
}
