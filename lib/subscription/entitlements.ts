/**
 * O que a assinatura entrega.
 *
 * Desde 10/12/2026 a Lume tem UM plano só, com tudo liberado: a pessoa escolhe
 * apenas se paga por mês ou por ano (preço em lib/lp/site.ts → PLANO). Não
 * existe mais recurso trancado por plano, nem tela de "faça upgrade".
 *
 * `subscription_plan` continua no banco com start/pro/premium porque guarda o
 * que cada conta comprou (quem assinou antes segue renovando pelos links
 * antigos). Para a profissional, qualquer um deles aparece como "Lume".
 *
 * Puro (sem dependências de servidor) — pode ser usado no client e no server.
 */

export type PlanType = 'start' | 'pro' | 'premium';

/** Nome que a profissional vê: o plano é um só, qualquer que seja o id gravado. */
export const PLAN_LABEL: Record<PlanType, string> = {
  start: 'Lume',
  pro: 'Lume',
  premium: 'Lume',
};

/** Plano nulo/desconhecido vira o plano à venda hoje. */
export function resolvePlan(plan?: string | null): PlanType {
  return plan === 'start' || plan === 'premium' ? plan : 'pro';
}

/**
 * Marco das contas LEGADAS: criadas antes desta data, nunca caem no paywall
 * (lib/subscription/access-rules.ts). Não tem a ver com plano — é o acordo com
 * quem entrou antes da cobrança existir.
 */
export const ENTITLEMENTS_CUTOFF = new Date('2026-07-03T00:00:00-03:00');

/** Conta criada antes do marco → nunca é cobrada pelo paywall. */
export function isLegacyAccount(createdAt?: string | Date | null): boolean {
  if (!createdAt) return false; // sem data → trata como nova
  return new Date(createdAt) < ENTITLEMENTS_CUTOFF;
}
