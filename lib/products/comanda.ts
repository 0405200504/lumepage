import { dbService } from '@/lib/supabase/db';
import { paymentKey } from '@/lib/payment';
import type { Appointment, AppointmentStatus, Product, ProductSale } from '@/types/database';

/**
 * ============================================================================
 * Venda de produto e COMANDA — as regras, sem nada do Next
 * ============================================================================
 *
 * Duas portas gravam produto vendido e passam por aqui:
 *   - a venda avulsa da aba Produtos (`sellProductsAction`);
 *   - a comanda: ao finalizar um atendimento, a profissional responde "vai
 *     levar algum produto?" e fecha serviço e produtos juntos (`closeComanda`).
 *
 * Em qualquer das duas, cada produto vira uma linha de product_sales com o
 * nome, o preço cobrado e o custo DAQUELE momento, entra no faturamento pela
 * data e baixa o estoque de quem controla estoque.
 *
 * Arquivo sem `next/*` de propósito: as actions cuidam de sessão e cache, e os
 * testes (scripts/test-comanda.mts) rodam estas funções no banco simulado.
 */

export interface SaleItemInput {
  productId: string;
  quantity: number;
  /** Preço cobrado por unidade. Sem ele, vale o preço do catálogo. */
  unitPriceCents?: number;
}

export type NewProductSale = Omit<ProductSale, 'id' | 'created_at'>;

const cents = (v: unknown) => Math.max(0, Math.round(Number(v) || 0));

/** Só o que tem produto e quantidade: linha vazia da tela não é erro. */
export function validSaleItems(items: SaleItemInput[] | null | undefined): SaleItemInput[] {
  return (items || []).filter(i => i && i.productId && Number(i.quantity) > 0);
}

/**
 * Linhas de venda prontas para gravar, conferidas contra o catálogo DELA: um
 * id de produto de outra conta não casa com nada e a venda inteira é recusada.
 */
export function buildSaleRows(
  catalog: Product[],
  items: SaleItemInput[],
  base: {
    professionalId: string;
    clientId: string | null;
    clientName: string | null;
    paymentMethod: string | null;
    date: string;
    notes?: string | null;
    /** Atendimento da comanda. Fora dela (venda avulsa), não informe. */
    appointmentId?: string;
  },
): { rows: NewProductSale[]; error?: undefined } | { rows?: undefined; error: string } {
  const byId = new Map(catalog.map(p => [p.id, p]));
  const rows: NewProductSale[] = [];
  for (const item of items) {
    const product = byId.get(item.productId);
    if (!product) return { error: 'Um dos produtos não existe mais. Atualize a página e tente de novo.' };
    // Material de uso (gel, cera, algodão…) não se vende: sai do estoque por baixa.
    if (product.usage === 'supply') return { error: `${product.name} é material de uso e não está à venda.` };
    const quantity = Math.floor(Number(item.quantity));
    if (quantity < 1 || quantity > 999) return { error: `Quantidade inválida para ${product.name}.` };
    rows.push({
      professional_id: base.professionalId,
      product_id: product.id,
      product_name: product.name,
      quantity,
      unit_price_cents: item.unitPriceCents !== undefined ? cents(item.unitPriceCents) : product.price_cents,
      unit_cost_cents: product.cost_cents || 0,
      client_id: base.clientId,
      client_name: base.clientName,
      payment_method: base.paymentMethod,
      date: base.date,
      notes: (base.notes || '').trim() || null,
      // A chave só existe na comanda: venda avulsa não depende da migração v57.
      ...(base.appointmentId ? { appointment_id: base.appointmentId } : {}),
    });
  }
  return { rows };
}

export const saleRowsTotalCents = (rows: Array<Pick<ProductSale, 'quantity' | 'unit_price_cents'>>) =>
  rows.reduce((s, r) => s + r.quantity * r.unit_price_cents, 0);

/**
 * Grava as vendas e baixa o estoque. A baixa vem depois da gravação: se ela
 * falhar, o faturamento continua certo e o estoque se corrige à mão.
 *
 * Cada baixa fica também na história do estoque (migração v59), ligada à
 * venda, com a quantidade que SAIU DE FATO (vender com o estoque em zero não
 * baixa nada). Sem a migração, a história é pulada e o resto segue igual.
 */
export async function recordSales(professionalId: string, rows: NewProductSale[]): Promise<ProductSale[]> {
  if (!rows.length) return [];
  const sales = await dbService.createProductSales(rows);
  // Sem as linhas gravadas de volta não há como ligar a baixa à venda: só o saldo.
  const lines: Array<NewProductSale & { id?: string }> = sales.length === rows.length ? sales : rows;
  for (const line of lines) {
    if (!line.product_id) continue;
    const applied = await dbService.adjustProductStock(line.product_id, professionalId, -line.quantity).catch(() => 0);
    if (applied && line.id) {
      const move = {
        professional_id: professionalId,
        product_id: line.product_id,
        kind: 'sale' as const,
        quantity: applied,
        unit_cost_cents: line.unit_cost_cents || null,
        supplier_id: null,
        supplier_name: null,
        sale_id: line.id,
        date: line.date,
        notes: null,
      };
      // Uma segunda tentativa: sem esta linha, desfazer a venda não devolveria o estoque.
      await dbService.createStockMove(move).catch(() => dbService.createStockMove(move)).catch(() => {});
    }
  }
  return sales;
}

/**
 * Desfaz vendas: saem do faturamento e as quantidades voltam para o estoque.
 *
 * Com a história do estoque, volta o que a venda tirou DE FATO: vendeu 3 com 1
 * em estoque, volta 1; vendeu com o estoque zerado, não volta nada (antes
 * voltavam as 3, e o estoque ganhava unidade que nunca existiu). Sem a
 * história (migração v59 pendente), devolve a quantidade vendida, como sempre.
 */
export async function undoSales(professionalId: string, sales: ProductSale[]): Promise<void> {
  for (const sale of sales) {
    const move = await dbService.getStockMoveBySale(sale.id, professionalId).catch(() => undefined);
    // A saída do estoque some junto com a venda (ON DELETE CASCADE).
    await dbService.deleteProductSale(sale.id, professionalId);
    if (!sale.product_id) continue;
    const back = move === undefined ? sale.quantity : move ? -move.quantity : 0;
    if (back) await dbService.adjustProductStock(sale.product_id, professionalId, back).catch(() => {});
  }
}

/* ---------- Comanda ---------- */

export type CloseComandaResult =
  | { success: true; appointment: Appointment; sales: ProductSale[]; productsCents: number }
  | { success: false; error: string };

/**
 * Fecha a comanda: registra os produtos que a cliente levou e finaliza o
 * atendimento, com UMA forma de pagamento para tudo.
 *
 * Ordem: produtos primeiro, status depois. Se a finalização falhar, os
 * produtos recém-gravados são desfeitos — ela nunca fica com produto vendido
 * num atendimento que não fechou (e tentar de novo não duplica a venda).
 *
 * - Sem forma de pagamento informada, o atendimento mantém a que já tinha (a
 *   que a cliente escolheu ao marcar) e os produtos seguem a mesma.
 * - Os produtos entram no faturamento no dia do atendimento; se ele for uma
 *   data futura (finalizado antes da hora), entram hoje.
 */
export async function closeComanda(
  professionalId: string,
  appointmentId: string,
  input: { paymentMethod?: string | null; items?: SaleItemInput[]; today: string },
): Promise<CloseComandaResult> {
  const appt = await dbService.getAppointmentById(appointmentId);
  if (!appt || appt.professional_id !== professionalId || appt.deleted_at) {
    return { success: false, error: 'Agendamento não encontrado.' };
  }
  // Toque duplo ou tela desatualizada: não finaliza (nem vende) duas vezes.
  if (appt.status === 'completed') {
    return { success: false, error: 'Este atendimento já foi finalizado. Atualize a página.' };
  }

  const chosen = (input.paymentMethod || '').trim();
  const payment = chosen || appt.payment_method || '';
  const items = validSaleItems(input.items);

  let rows: NewProductSale[] = [];
  if (items.length) {
    const catalog = await dbService.getProductsByProfessional(professionalId);
    const built = buildSaleRows(catalog, items, {
      professionalId,
      clientId: appt.client_id || null,
      clientName: appt.client_name || null,
      // "Não sei ainda" não é forma de pagamento: no produto fica em branco.
      paymentMethod: paymentKey(payment) ? payment : null,
      date: appt.date > input.today ? input.today : appt.date,
      appointmentId,
    });
    if (built.error !== undefined) return { success: false, error: built.error };
    rows = built.rows;
  }

  const sales = await recordSales(professionalId, rows);

  let updated: Appointment | null = null;
  try {
    updated = await dbService.updateAppointment(appointmentId, {
      status: 'completed',
      ...(chosen && chosen !== (appt.payment_method || '') ? { payment_method: chosen } : {}),
    }, professionalId);
  } catch (e) {
    await undoSales(professionalId, sales).catch(() => {});
    throw e;
  }
  if (!updated) {
    await undoSales(professionalId, sales).catch(() => {});
    return { success: false, error: 'Agendamento não encontrado.' };
  }

  // Concluído → lança a receita automática do atendimento (como sempre).
  await dbService.syncAppointmentRevenue(appointmentId).catch(() => {});

  return { success: true, appointment: updated, sales, productsCents: saleRowsTotalCents(rows) };
}

/** Para onde o "Desfazer" da finalização pode devolver o atendimento. */
const REOPEN_STATUSES: AppointmentStatus[] = ['pending', 'confirmed'];

/**
 * Desfaz o fechamento da comanda: o atendimento volta ao status de antes e os
 * produtos vendidos nela saem do faturamento e voltam para o estoque.
 *
 * O status é trocado sem passar pela reativação de lembretes: um atendimento
 * que só foi finalizado por engano não deve disparar mensagem de novo.
 */
export async function reopenComanda(
  professionalId: string,
  appointmentId: string,
  input: { status: AppointmentStatus; saleIds?: string[] },
): Promise<{ success: true } | { success: false; error: string }> {
  if (!REOPEN_STATUSES.includes(input.status)) return { success: false, error: 'Status inválido.' };

  const appt = await dbService.getAppointmentById(appointmentId);
  if (!appt || appt.professional_id !== professionalId) return { success: false, error: 'Agendamento não encontrado.' };

  // Só vendas DELA e desta comanda (o vínculo pode faltar sem a migração v57).
  const sales: ProductSale[] = [];
  for (const id of new Set(input.saleIds || [])) {
    const sale = await dbService.getProductSaleById(id, professionalId);
    if (sale && (!sale.appointment_id || sale.appointment_id === appointmentId)) sales.push(sale);
  }

  const updated = await dbService.updateAppointment(appointmentId, { status: input.status }, professionalId);
  if (!updated) return { success: false, error: 'Agendamento não encontrado.' };

  await undoSales(professionalId, sales);
  await dbService.syncAppointmentRevenue(appointmentId).catch(() => {});
  return { success: true };
}
