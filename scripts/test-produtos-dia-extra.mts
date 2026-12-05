// Harness de testes de dois recursos: DIA EXTRA na agenda e PRODUTOS.
//
// Roda sem rede e sem .env: sem as variáveis do Supabase o dbService cai no
// banco simulado (lib/supabase/mockDb.ts), então dá para exercitar o caminho
// inteiro — regra do dia, motor de horários, gravação e as contas do
// faturamento — do jeito que o app faz.
//
// Como rodar:
//   node scripts/test-produtos-dia-extra.mts
//
import { createJiti } from 'jiti';

const ROOT = process.cwd();
// interopDefault desligado: lib/supabase/client.ts exporta `default` nulo quando
// não há Supabase configurado, e o interop do jiti tropeça em default nulo.
const jiti = createJiti(ROOT + '/', { alias: { '@': ROOT }, interopDefault: false });

const { dbService } = await jiti.import('@/lib/supabase/db') as typeof import('../lib/supabase/db');
const { isSupabaseConfigured } = await jiti.import('@/lib/supabase/client') as typeof import('../lib/supabase/client');
const slots = await jiti.import('@/lib/appointments/slots') as typeof import('../lib/appointments/slots');
const dayRule = await jiti.import('@/lib/appointments/day-rule') as typeof import('../lib/appointments/day-rule');
const finance = await jiti.import('@/lib/finance') as typeof import('../lib/finance');
const analytics = await jiti.import('@/lib/analytics') as typeof import('../lib/analytics');

if (isSupabaseConfigured) {
  console.error('Este teste grava no banco: rode SEM o .env do Supabase (usa o banco simulado).');
  process.exit(1);
}

let passed = 0, failed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ok  ${name}`); }
  else { failed++; console.log(`  FALHOU  ${name}${detail !== undefined ? ` → ${JSON.stringify(detail)}` : ''}`); }
}
const section = (t: string) => console.log(`\n== ${t} ==`);

const PROF = 'b2b2b2b2-b2b2-b2b2-b2b2-b2b2b2b2b2b2'; // Amanda, a profissional do banco simulado
const pad = (n: number) => String(n).padStart(2, '0');
const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
/** Próxima data com o dia da semana pedido, de amanhã em diante (+ semanas). */
function nextWeekday(weekday: number, weeksAhead = 0) {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  while (d.getDay() !== weekday) d.setDate(d.getDate() + 1);
  d.setDate(d.getDate() + weeksAhead * 7);
  return iso(d);
}

// ---------------------------------------------------------------------------
section('DIA EXTRA · regra do dia (pura)');
{
  const rule = (weekday: number, is_active: boolean, start = '09:00', end = '18:00') => ({
    id: `r${weekday}`, professional_id: PROF, weekday, start_time: start, end_time: end,
    break_start: '12:00', break_end: '13:00', slot_interval_minutes: 30, buffer_minutes: 10,
    is_active, created_at: '', updated_at: '',
  });
  const rules = [rule(1, true), rule(3, false)];
  const wed = nextWeekday(3);
  const mon = nextWeekday(1);
  const extra = {
    id: 'e1', professional_id: PROF, date: wed, start_time: '10:00:00', end_time: '16:00:00',
    break_start: null, break_end: null, slot_interval_minutes: 30, buffer_minutes: 10, created_at: '',
  };

  check('quarta sem dia extra fica fechada', dayRule.ruleForDate(wed, rules) === null);
  check('segunda segue a regra da semana', dayRule.ruleForDate(mon, rules)?.start_time === '09:00');
  const r = dayRule.ruleForDate(wed, rules, [extra]);
  check('quarta com dia extra abre no horário dele', r?.start_time === '10:00:00' && r?.end_time === '16:00:00' && r?.is_active === true, r);
  check('o dia extra não abre a quarta seguinte', dayRule.ruleForDate(nextWeekday(3, 1), rules, [extra]) === null);
  const monExtra = { ...extra, id: 'e2', date: mon, start_time: '14:00:00', end_time: '17:00:00' };
  check('dia extra numa segunda troca o horário só naquela data',
    dayRule.ruleForDate(mon, rules, [monExtra])?.start_time === '14:00:00'
    && dayRule.ruleForDate(nextWeekday(1, 1), rules, [monExtra])?.start_time === '09:00');

  const sug = dayRule.suggestedHours(wed, rules);
  check('sugestão para um dia fechado copia o primeiro dia ativo', sug.start_time === '09:00' && sug.end_time === '18:00' && sug.buffer_minutes === 10, sug);
  check('sem nenhuma regra, sugere 09:00–18:00', dayRule.suggestedHours(wed, []).start_time === '09:00');
}

// ---------------------------------------------------------------------------
section('DIA EXTRA · motor de horários (banco simulado)');
{
  // Deixa a Amanda atendendo SÓ às segundas, como o cliente que pediu o recurso.
  for (const weekday of [0, 2, 3, 4, 5, 6]) {
    await dbService.upsertAvailabilityRule({ professional_id: PROF, weekday, is_active: false });
  }
  const wed = nextWeekday(3);
  const wedNext = nextWeekday(3, 1);
  const mon = nextWeekday(1);

  check('quarta fechada: nenhum horário', (await slots.getAvailableSlots(PROF, wed, 60)).length === 0);

  const saved = await dbService.upsertExtraDay({
    professional_id: PROF, date: wed, start_time: '10:00:00', end_time: '16:00:00',
    break_start: '12:00:00', break_end: '13:00:00', slot_interval_minutes: 30, buffer_minutes: 15,
  });
  const wedSlots = await slots.getAvailableSlots(PROF, wed, 60);
  const times = wedSlots.map(s => s.time);
  check('quarta aberta: há horários', wedSlots.length > 0, times);
  check('começa às 10:00', times[0] === '10:00', times[0]);
  check('último horário cabe até as 16:00', times[times.length - 1] === '15:00', times[times.length - 1]);
  check('ninguém agenda no intervalo (12:00–13:00)', !times.some(t => t > '11:00' && t < '13:00'), times);
  check('a quarta seguinte continua fechada', (await slots.getAvailableSlots(PROF, wedNext, 60)).length === 0);

  const days = await slots.getDaysAvailability(PROF, [wed, wedNext, mon], 60);
  check('calendário público: só a quarta aberta e a segunda', days[wed] === true && days[wedNext] === false && days[mon] === true, days);
  const cap = await slots.getFreeCapacity(PROF, [wed, wedNext], 60);
  check('capacidade livre conta o dia extra', cap[wed] > 0 && cap[wedNext] === 0, cap);

  // Mesma data de novo: troca o horário, não duplica.
  await dbService.upsertExtraDay({
    professional_id: PROF, date: wed, start_time: '13:00:00', end_time: '15:00:00',
    break_start: null, break_end: null, slot_interval_minutes: 30, buffer_minutes: 15,
  });
  const list = await dbService.getExtraDaysByProfessional(PROF);
  check('abrir a mesma data troca o horário (1 linha só)', list.filter(e => e.date === wed).length === 1 && list[0].start_time === '13:00:00', list);
  check('novo horário vale no motor', (await slots.getAvailableSlots(PROF, wed, 60))[0]?.time === '13:00');

  // Bloqueio de dia inteiro vence o dia extra.
  const block = await dbService.createTimeBlock({
    professional_id: PROF, date: wed, start_time: null, end_time: null, reason: 'teste', block_type: 'full_day',
  });
  check('bloqueio de dia inteiro fecha a data mesmo com dia extra', (await slots.getAvailableSlots(PROF, wed, 60)).length === 0);
  await dbService.deleteTimeBlock(block.id, PROF);

  await dbService.deleteExtraDay(saved.id, PROF);
  check('fechar o dia extra fecha a quarta de novo', (await slots.getAvailableSlots(PROF, wed, 60)).length === 0);
  check('lista de dias extras vazia', (await dbService.getExtraDaysByProfessional(PROF)).length === 0);
}

// ---------------------------------------------------------------------------
section('PRODUTOS · catálogo, venda e estoque (banco simulado)');
const today = iso(new Date());
{
  const shampoo = await dbService.createProduct({
    professional_id: PROF, name: 'Shampoo hidratante', description: null,
    price_cents: 6000, cost_cents: 3500, stock: 5, is_active: true,
  });
  const esmalte = await dbService.createProduct({
    professional_id: PROF, name: 'Esmalte', description: null,
    price_cents: 1500, cost_cents: 0, stock: null, is_active: true,
  });
  check('produtos cadastrados', (await dbService.getProductsByProfessional(PROF)).length === 2);

  await dbService.createProductSales([
    { professional_id: PROF, product_id: shampoo.id, product_name: shampoo.name, quantity: 2, unit_price_cents: 5500, unit_cost_cents: 3500, client_id: null, client_name: 'Maria', payment_method: 'PIX', date: today, notes: null },
    { professional_id: PROF, product_id: esmalte.id, product_name: esmalte.name, quantity: 1, unit_price_cents: 1500, unit_cost_cents: 0, client_id: null, client_name: null, payment_method: null, date: today, notes: null },
  ]);
  await dbService.adjustProductStock(shampoo.id, PROF, -2);
  await dbService.adjustProductStock(esmalte.id, PROF, -1);

  const after = await dbService.getProductsByProfessional(PROF);
  check('venda baixa o estoque (5 → 3)', after.find(p => p.id === shampoo.id)?.stock === 3);
  check('produto sem controle de estoque continua sem', after.find(p => p.id === esmalte.id)?.stock === null);
  await dbService.adjustProductStock(shampoo.id, PROF, -10);
  check('estoque não desce abaixo de zero', (await dbService.getProductsByProfessional(PROF)).find(p => p.id === shampoo.id)?.stock === 0);

  const sales = await dbService.getProductSalesByProfessional(PROF);
  check('2 linhas de venda gravadas', sales.length === 2);
  check('venda guarda o preço cobrado, não o do catálogo', sales.find(s => s.product_id === shampoo.id)?.unit_price_cents === 5500);
  check('vendas do dia pelo intervalo', (await dbService.getProductSalesInRange(PROF, today, today)).length === 2);

  // Apagar o produto não apaga o que já foi vendido.
  await dbService.deleteProduct(esmalte.id, PROF);
  const kept = (await dbService.getProductSalesByProfessional(PROF)).find(s => s.product_name === 'Esmalte');
  check('apagar o produto mantém a venda (sem vínculo)', !!kept && kept.product_id === null, kept);

  // Desfazer uma venda devolve ao estoque.
  const shampooSale = sales.find(s => s.product_id === shampoo.id)!;
  await dbService.updateProduct(shampoo.id, PROF, { stock: 3 });
  await dbService.deleteProductSale(shampooSale.id, PROF);
  await dbService.adjustProductStock(shampoo.id, PROF, shampooSale.quantity);
  check('desfazer a venda devolve a quantidade (3 → 5)', (await dbService.getProductsByProfessional(PROF)).find(p => p.id === shampoo.id)?.stock === 5);
  check('a venda saiu da lista', (await dbService.getProductSalesByProfessional(PROF)).length === 1);
}

// ---------------------------------------------------------------------------
section('PRODUTOS · faturamento (contas puras)');
{
  const sale = (over: Record<string, unknown>) => ({
    id: Math.random().toString(36).slice(2), professional_id: PROF, product_id: 'p1', product_name: 'Pomada',
    quantity: 1, unit_price_cents: 4000, unit_cost_cents: 2500, client_id: null, client_name: null,
    payment_method: 'PIX', date: '2026-12-05', notes: null, created_at: '2026-12-05T15:00:00Z', ...over,
  });
  const productSales = [
    sale({ quantity: 2 }),                                                        // R$ 80, custo R$ 50
    sale({ product_id: 'p2', product_name: 'Shampoo', unit_price_cents: 6000, unit_cost_cents: 0, client_id: 'c1', client_name: 'Maria', payment_method: 'Dinheiro' }), // R$ 60
    sale({ date: '2026-11-20' }),                                                 // fora de dezembro
  ];
  const service = { id: 's1', professional_id: PROF, name: 'Corte', description: null, duration_minutes: 30, price_cents: 5000, cost_cents: 500, is_active: true, client_visible: true, created_at: '', updated_at: '' };
  const appt = (over: Record<string, unknown>) => ({
    id: Math.random().toString(36).slice(2), professional_id: PROF, service_id: 's1', client_id: 'c1', client_name: 'Maria',
    client_whatsapp: '11999990000', client_email: null, date: '2026-12-05', start_time: '10:00:00', end_time: '10:30:00',
    status: 'completed', notes: null, cancellation_reason: null, payment_method: 'PIX', created_at: '', updated_at: '', ...over,
  });
  const appointments = [appt({}), appt({ date: '2026-12-06', status: 'confirmed', client_id: 'c2', client_name: 'Ana', client_whatsapp: '11988880000' })] as never[];
  const byId = finance.indexServices([service]);
  const dez = { start: '2026-12-01', end: '2026-12-31' };

  check('receita de uma venda = quantidade × preço cobrado', finance.productSaleRevenueCents(productSales[0] as never) === 8000);
  check('custo de uma venda = quantidade × custo', finance.productSaleCostCents(productSales[0] as never) === 5000);
  check('receita de produtos em dezembro', finance.productRevenueCents(productSales as never[], dez.start, dez.end) === 14000);
  check('receita de produtos sem recorte soma tudo', finance.productRevenueCents(productSales as never[]) === 18000);

  const semProdutos = analytics.metricsForRange(appointments, [], [], byId, dez);
  check('sem passar produtos, nada muda no cálculo antigo', semProdutos.productRevenue === 0 && semProdutos.netProfit === 10000 - 1000, semProdutos);

  const m = analytics.metricsForRange(appointments, [], [], byId, dez, { productSales: productSales as never[] });
  check('serviços continuam em grossRevenue (R$ 100)', m.grossRevenue === 10000);
  check('produtos entram em productRevenue (R$ 140)', m.productRevenue === 14000 && m.productUnits === 3, m);
  check('custo dos produtos vendidos (R$ 50)', m.productCosts === 5000);
  check('lucro = serviços + produtos − insumos − custo dos produtos', m.netProfit === 10000 + 14000 - 1000 - 5000, m.netProfit);
  check('ticket médio segue sendo dos atendimentos', m.ticket === 5000 && m.count === 2);

  const serie = analytics.seriesForRange(appointments, [], byId, dez, productSales as never[]);
  const dia5 = serie.points.find(p => p.start === '2026-12-05');
  check('gráfico do dia 5 soma atendimento + produtos', dia5?.gross === 5000 + 14000, dia5);
  check('total do gráfico = serviços + produtos', serie.points.reduce((s, p) => s + p.gross, 0) === 24000);

  const pagamentos = analytics.byPaymentMethod(appointments, byId, {}, dez, productSales as never[]);
  const pix = pagamentos.find(p => p.method === 'pix');
  check('PIX junta atendimentos e produtos', pix?.gross === 10000 + 8000 && pix?.count === 3, pagamentos);

  const clientes = analytics.topClientsBySpend(appointments, byId, dez, 10, productSales as never[]);
  const maria = clientes.find(c => c.key === 'c1');
  check('compra de produto soma no gasto da cliente, sem virar visita', maria?.spent === 5000 + 6000 && maria?.visits === 1, clientes);
  check('venda sem cliente fica fora do ranking', clientes.length === 2);

  const stats = analytics.productStats(productSales as never[], dez);
  check('produtos do que mais faturou ao que menos', stats[0].name === 'Pomada' && stats[0].units === 2 && stats[1].name === 'Shampoo', stats);
  check('lucro e participação por produto', stats[0].profit === 3000 && Math.round(stats[0].share + stats[1].share) === 100, stats);
  const semVinculo = analytics.productStats([sale({ product_id: null, product_name: 'Antigo' }), sale({ product_id: null, product_name: 'Antigo' })] as never[], dez);
  check('produto apagado do catálogo agrupa pelo nome', semVinculo.length === 1 && semVinculo[0].units === 2);
}

console.log(`\n${passed} ok, ${failed} falharam`);
process.exit(failed ? 1 : 0);
