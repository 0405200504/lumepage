import type { Service } from '@/types/database';

/**
 * ============================================================================
 * Preço por local — a regra única (migração v60)
 * ============================================================================
 *
 * Quem atende em mais de um lugar pode cobrar diferente em cada um. O serviço
 * continua com o preço padrão (`price_cents`) e ganha, opcionalmente, um preço
 * próprio por local (`location_prices`).
 *
 * Uma regra só, usada em todo o app:
 *
 *   o preço de um serviço num local é o preço PRÓPRIO daquele local;
 *   sem preço próprio (ou sem local), é o preço PADRÃO.
 *
 * O local de um atendimento é o que ficou gravado nele (`location_id`).
 * Atendimento sem local gravado, que é todo atendimento de quem atende num
 * lugar só, usa o preço padrão: para essas contas nada muda.
 *
 * Arquivo sem dependência de servidor de propósito: agendamento público,
 * painel, mensagens e relatórios precisam chegar no mesmo número.
 */

type Priced = Pick<Service, 'price_cents' | 'location_prices'>;

const isPrice = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;

/** O preço próprio do serviço num local, ou null se lá vale o padrão. */
export function ownPriceAt(service: Pick<Service, 'location_prices'>, locationId: string | null | undefined): number | null {
  if (!locationId) return null;
  const own = service.location_prices?.[locationId];
  return isPrice(own) ? own : null;
}

/** Preço do serviço num local (sem local, ou sem preço próprio lá: o padrão). */
export function priceAt(service: Priced, locationId?: string | null): number {
  return ownPriceAt(service, locationId) ?? (service.price_cents || 0);
}

/** Soma dos preços de vários serviços num local. */
export function sumPriceAt(services: Priced[], locationId?: string | null): number {
  return services.reduce((sum, s) => sum + priceAt(s, locationId), 0);
}

export interface PriceSpread {
  min: number;
  max: number;
  /** O preço muda de um local para outro? */
  varies: boolean;
}

/**
 * O menor e o maior preço de um serviço entre os locais dados. É o que deixa a
 * página pública dizer "a partir de" antes de a cliente escolher onde.
 */
export function priceSpread(service: Priced, locationIds: string[]): PriceSpread {
  if (locationIds.length === 0) {
    const base = service.price_cents || 0;
    return { min: base, max: base, varies: false };
  }
  const prices = locationIds.map(id => priceAt(service, id));
  const min = Math.min(...prices);
  const max = Math.max(...prices);
  return { min, max, varies: min !== max };
}

/** O mesmo, para a soma de vários serviços (o total muda conforme o local?). */
export function totalSpread(services: Priced[], locationIds: string[]): PriceSpread {
  if (locationIds.length === 0) {
    const base = sumPriceAt(services);
    return { min: base, max: base, varies: false };
  }
  const totals = locationIds.map(id => sumPriceAt(services, id));
  const min = Math.min(...totals);
  const max = Math.max(...totals);
  return { min, max, varies: min !== max };
}

/** Algum serviço da lista tem preço próprio em algum dos locais? */
export function anyOwnPrice(services: Array<Pick<Service, 'location_prices'>>, locationIds: string[]): boolean {
  return services.some(s => locationIds.some(id => ownPriceAt(s, id) !== null));
}

/**
 * O mapa pronto para gravar: só locais DELA, só valores inteiros de zero para
 * cima. Vazio vira null (o serviço volta a ter um preço só).
 *
 * Um preço igual ao padrão é guardado mesmo assim: se ela escreveu "R$ 80 em
 * Tietê", Tietê continua R$ 80 no dia em que o padrão subir.
 */
export function cleanLocationPrices(
  input: unknown,
  ownLocationIds: Iterable<string>,
): Record<string, number> | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const allowed = new Set(ownLocationIds);
  const out: Record<string, number> = {};
  for (const [id, raw] of Object.entries(input as Record<string, unknown>)) {
    if (!allowed.has(id) || raw === null || raw === undefined || raw === '') continue;
    const value = Math.round(Number(raw));
    if (!Number.isFinite(value) || value < 0 || value > 100_000_00) continue;
    out[id] = value;
  }
  return Object.keys(out).length ? out : null;
}

/** Troca (ou apaga, com null) o preço de UM local, sem mexer nos outros. */
export function withLocationPrice(
  current: Record<string, number> | null | undefined,
  locationId: string,
  cents: number | null,
): Record<string, number> | null {
  const next = { ...(current || {}) };
  if (cents === null) delete next[locationId];
  else next[locationId] = Math.max(0, Math.round(cents));
  return Object.keys(next).length ? next : null;
}

/** Preço padrão com um ajuste em porcentagem, arredondado para o real cheio. */
export function adjustedPrice(baseCents: number, percent: number): number {
  return Math.max(0, Math.round((baseCents * (100 + percent)) / 10000) * 100);
}
