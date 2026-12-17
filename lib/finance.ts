import { Appointment, ProductSale, Service } from '@/types/database';
import { priceAt } from '@/lib/locations/prices';

/** Índice rápido de serviços por id (para resolver multi-serviço e custos). */
export type ServicesById = Record<string, Service | undefined>;

export function indexServices(services: Service[]): ServicesById {
  const map: ServicesById = {};
  for (const s of services) map[s.id] = s;
  return map;
}

/**
 * Receita (em centavos) de UM atendimento — REGRA ÚNICA de faturamento.
 *
 * Considera multi-serviço: soma o preço de TODOS os serviços do agendamento
 * (`service_ids`), com fallbacks graciosos para o serviço primário embutido
 * (`service`) ou para o índice de serviços passado.
 *
 * Cada serviço entra pelo preço do LOCAL do atendimento (`location_id`): quem
 * atende em vários lugares pode cobrar diferente em cada um. Sem local gravado
 * ou sem preço próprio lá, vale o preço padrão (lib/locations/prices.ts).
 */
export function appointmentRevenueCents(a: Appointment, byId?: ServicesById): number {
  const ids = a.service_ids && a.service_ids.length ? a.service_ids : (a.service_id ? [a.service_id] : []);

  if (ids.length > 1 || byId) {
    let sum = 0;
    let resolvedAny = false;
    for (const id of ids) {
      // Preferimos o relacionamento embutido quando bate; senão o índice.
      const svc = (a.services?.find(s => s.id === id)) || byId?.[id] || (a.service?.id === id ? a.service : undefined);
      if (svc) { sum += priceAt(svc, a.location_id); resolvedAny = true; }
    }
    if (resolvedAny) return sum;
  }
  // Fallback final: serviço primário embutido.
  const only = a.service ?? byId?.[a.service_id];
  return only ? priceAt(only, a.location_id) : 0;
}

/**
 * Receita de UM serviço dentro de um atendimento (para o ranking por serviço):
 * o preço dele no local em que o atendimento aconteceu.
 */
export function serviceRevenueInAppointment(service: Service | undefined, a: Pick<Appointment, 'location_id'>): number {
  return service ? priceAt(service, a.location_id) : 0;
}

/** Custo variável (insumos) de UM atendimento, somando `cost_cents` dos serviços.
 *  Retorna 0 quando a coluna ainda não existe (migration v24 não rodou). */
export function appointmentCostCents(a: Appointment, byId?: ServicesById): number {
  const ids = a.service_ids && a.service_ids.length ? a.service_ids : (a.service_id ? [a.service_id] : []);
  let sum = 0;
  for (const id of ids) {
    const svc = (a.services?.find(s => s.id === id)) || byId?.[id] || (a.service?.id === id ? a.service : undefined);
    sum += svc?.cost_cents ?? 0;
  }
  return sum;
}

/**
 * Faturamento de serviços — usado na aba Início e na aba Contas para os
 * números sempre baterem. Considera confirmados e concluídos (faturamento
 * aprovado). Passe (year, month0) para filtrar um mês específico; omita para o total.
 */
export function serviceRevenueCents(
  appointments: Appointment[],
  year?: number,
  month0?: number,
  byId?: ServicesById,
): number {
  return appointments
    .filter(a => a.status === 'completed' || a.status === 'confirmed')
    .filter(a => {
      if (year === undefined || month0 === undefined) return true;
      const [y, m] = a.date.split('-').map(Number);
      return y === year && m === month0 + 1;
    })
    .reduce((sum, a) => sum + appointmentRevenueCents(a, byId), 0);
}

/* ---------- Produtos vendidos ---------- */

/** Receita (em centavos) de UMA venda de produto: quantidade × preço cobrado. */
export function productSaleRevenueCents(sale: ProductSale): number {
  return (sale.quantity || 0) * (sale.unit_price_cents || 0);
}

/** Custo (em centavos) de UMA venda de produto: quantidade × quanto ela pagou. */
export function productSaleCostCents(sale: ProductSale): number {
  return (sale.quantity || 0) * (sale.unit_cost_cents || 0);
}

/**
 * Faturamento de produtos num intervalo de datas (inclusive). Produto vendido
 * é dinheiro que entrou: conta pela data da venda, sem "confirmado/concluído".
 * Somado ao de serviços, é o faturamento do Início, de Contas e de Vendas.
 */
export function productRevenueCents(sales: ProductSale[], start?: string, end?: string): number {
  let total = 0;
  for (const s of sales) {
    if (start && s.date < start) continue;
    if (end && s.date > end) continue;
    total += productSaleRevenueCents(s);
  }
  return total;
}
