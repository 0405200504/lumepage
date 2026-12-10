/** Catálogo de planos — tipos e fallback. Fora do arquivo 'use server', que só pode
 *  exportar funções assíncronas. */

export interface PlanRow {
  key: string;
  name: string;
  price_cents: number;
  billing_cycle: string;
  description: string | null;
  is_active: boolean;
  sort_order: number;
}

/**
 * Usado enquanto a migration v33 (tabela `plans`) não roda. Desde 10/12/2026 só
 * o `pro` ("Lume", tudo liberado) está à venda; Start e Premium ficam para as
 * assinaturas antigas que ainda renovam.
 */
export const FALLBACK_PLANS: PlanRow[] = [
  { key: 'pro', name: 'Lume', price_cents: 9990, billing_cycle: 'monthly', description: 'Plano único, com tudo liberado. Anual: 12x de R$ 79,90.', is_active: true, sort_order: 1 },
  { key: 'start', name: 'Start (antigo)', price_cents: 4900, billing_cycle: 'monthly', description: 'Fora de venda. Assinaturas antigas, hoje com tudo liberado.', is_active: false, sort_order: 2 },
  { key: 'premium', name: 'Premium (antigo)', price_cents: 14900, billing_cycle: 'monthly', description: 'Fora de venda. Assinaturas antigas, hoje com tudo liberado.', is_active: false, sort_order: 3 },
];
