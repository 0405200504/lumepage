// Harness de testes de dois recursos:
//   - NOTIFICAÇÃO de agendamento novo sem o valor (cliente, serviço, data,
//     horário e cidade);
//   - COMANDA: produto vendido ao finalizar o atendimento (migração v57).
//
// Roda sem rede e sem .env: sem as variáveis do Supabase o dbService cai no
// banco simulado (lib/supabase/mockDb.ts).
//
// Como rodar:
//   node scripts/test-comanda.mts
//
import { createJiti } from 'jiti';

const ROOT = process.cwd();
// interopDefault desligado: lib/supabase/client.ts exporta `default` nulo quando
// não há Supabase configurado, e o interop do jiti tropeça em default nulo.
const jiti = createJiti(ROOT + '/', { alias: { '@': ROOT }, interopDefault: false });

const { dbService } = await jiti.import('@/lib/supabase/db') as typeof import('../lib/supabase/db');
const { isSupabaseConfigured } = await jiti.import('@/lib/supabase/client') as typeof import('../lib/supabase/client');
const push = await jiti.import('@/lib/push/messages') as typeof import('../lib/push/messages');
const places = await jiti.import('@/lib/locations/places') as typeof import('../lib/locations/places');
const comanda = await jiti.import('@/lib/products/comanda') as typeof import('../lib/products/comanda');
const pay = await jiti.import('@/lib/payment') as typeof import('../lib/payment');
const finance = await jiti.import('@/lib/finance') as typeof import('../lib/finance');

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
const SERVICE = 'e5e5e5e5-e5e5-e5e5-e5e5-e5e5e5e5e5e5'; // Design de Sobrancelhas, R$ 80
const pad = (n: number) => String(n).padStart(2, '0');
const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = iso(new Date());
const daysFromToday = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return iso(d); };

// ---------------------------------------------------------------------------
section('NOTIFICAÇÃO · agendamento novo sem o valor');
{
  const p = push.newBookingPush({
    clientName: 'João Silva', serviceNames: ['Corte', 'Barba'], date: '2026-12-22', startTime: '14:00', city: 'Cerquilho',
  });
  check('título', p.title === 'Novo agendamento!', p.title);
  check('frase pedida pelas clientes', p.body === 'João Silva, Corte + Barba, 22/12/2026 às 14h, em Cerquilho', p.body);
  check('sem valor em reais', !/R\$/.test(p.body) && !/\d,\d\d/.test(p.body), p.body);
  check('o toque abre a agenda no dia', p.url === '/dashboard/agenda?data=2026-12-22', p.url);

  const body = (over: Partial<Parameters<typeof push.newBookingPush>[0]>) => push.newBookingPush({
    clientName: 'Ana', serviceNames: ['Unha'], date: '2026-01-05', startTime: '09:00', ...over,
  }).body;
  check('hora cheia sem zero à esquerda', body({}) === 'Ana, Unha, 05/01/2026 às 9h', body({}));
  check('hora quebrada', body({ startTime: '14:30' }).endsWith('às 14h30'), body({ startTime: '14:30' }));
  check('minuto com um dígito', body({ startTime: '09:05' }).endsWith('às 9h05'), body({ startTime: '09:05' }));
  check('horário com segundos (HH:MM:SS)', body({ startTime: '16:45:00' }).endsWith('às 16h45'), body({ startTime: '16:45:00' }));
  check('sem cidade, a frase termina no horário', body({ city: null }) === 'Ana, Unha, 05/01/2026 às 9h' && body({ city: '  ' }) === 'Ana, Unha, 05/01/2026 às 9h');
  check('nome com espaços sobrando', body({ clientName: '  Maria   das  Dores ' }).startsWith('Maria das Dores, '), body({ clientName: '  Maria   das  Dores ' }));
  check('um serviço só', body({ serviceNames: ['Design de sobrancelha'], city: 'Tietê' }) === 'Ana, Design de sobrancelha, 05/01/2026 às 9h, em Tietê');

  check('resumo do dia continua com o valor', /R\$\s?350,00/.test(push.dailyRevenuePush('Júlia Roberta', 35000, today).body));
  check('resumo da semana continua com o valor', /R\$\s?1\.200,00/.test(push.weeklyRevenuePush('Júlia', 120000, today).body));

  check('cidade: a do local do agendamento', places.cityForNotice({ name: 'Studio Centro', city: ' Cerquilho ' }) === 'Cerquilho');
  check('cidade: local sem cidade usa o nome dele', places.cityForNotice({ name: 'Cerquilho', city: '' }) === 'Cerquilho');
  check('cidade: quem atende num lugar só fica sem cidade', places.cityForNotice(null) === '');
}

// ---------------------------------------------------------------------------
section('COMANDA · linhas de venda (contas puras)');
const product = (over: Record<string, unknown>) => ({
  id: 'p1', professional_id: PROF, name: 'Pomada', description: null, price_cents: 4500, cost_cents: 2000,
  stock: null, is_active: true, created_at: '', updated_at: '', ...over,
});
{
  const catalog = [product({}), product({ id: 'p2', name: 'Shampoo', price_cents: 6000, cost_cents: 0 })] as never[];
  const base = { professionalId: PROF, clientId: 'c1', clientName: 'Maria', paymentMethod: 'PIX', date: '2026-12-16' };

  const avulsa = comanda.buildSaleRows(catalog, [{ productId: 'p1', quantity: 2 }], base);
  check('venda avulsa não leva a chave do atendimento', !!avulsa.rows && !('appointment_id' in avulsa.rows[0]), avulsa);
  check('sem preço informado vale o do catálogo', avulsa.rows?.[0].unit_price_cents === 4500 && avulsa.rows?.[0].unit_cost_cents === 2000);

  const naComanda = comanda.buildSaleRows(catalog, [
    { productId: 'p1', quantity: 2, unitPriceCents: 4000 }, { productId: 'p2', quantity: 1 },
  ], { ...base, appointmentId: 'a1' });
  check('produto de comanda leva o atendimento', naComanda.rows?.every(r => r.appointment_id === 'a1') === true, naComanda);
  check('preço trocado na hora é o que vale', naComanda.rows?.[0].unit_price_cents === 4000);
  check('total das linhas', comanda.saleRowsTotalCents(naComanda.rows || []) === 2 * 4000 + 6000);

  check('produto de outra conta recusa a venda inteira', !!comanda.buildSaleRows(catalog, [{ productId: 'p1', quantity: 1 }, { productId: 'de-outra', quantity: 1 }], base).error);
  check('quantidade acima de 999 é recusada', !!comanda.buildSaleRows(catalog, [{ productId: 'p1', quantity: 1000 }], base).error);
  check('linha vazia da tela não conta', comanda.validSaleItems([{ productId: '', quantity: 1 }, { productId: 'p1', quantity: 0 }, { productId: 'p1', quantity: 1 }]).length === 1);
}

// ---------------------------------------------------------------------------
section('COMANDA · fechar e desfazer (banco simulado)');
const newAppointment = async (over: Record<string, unknown> = {}) => {
  const appt = await dbService.createAppointment({
    professional_id: PROF, service_id: SERVICE, service_ids: null, client_id: null,
    client_name: 'João Silva', client_whatsapp: '5515999990000', client_email: null,
    date: today, start_time: '14:00:00', end_time: '14:45:00', notes: null, cancellation_reason: null,
    payment_method: null, ...over,
  } as never);
  await dbService.updateAppointmentStatus(appt.id, 'confirmed');
  return (await dbService.getAppointmentById(appt.id))!;
};
const stockOf = async (id: string) => (await dbService.getProductsByProfessional(PROF)).find(p => p.id === id)?.stock;
const salesOf = (apptId: string) => dbService.getProductSalesByAppointment(apptId, PROF);

const pomada = await dbService.createProduct({
  professional_id: PROF, name: 'Pomada modeladora', description: null, price_cents: 4500, cost_cents: 2000, stock: 3, is_active: true,
});
const shampoo = await dbService.createProduct({
  professional_id: PROF, name: 'Shampoo', description: null, price_cents: 6000, cost_cents: 0, stock: null, is_active: true,
});
{
  const appt = await newAppointment();
  const res = await comanda.closeComanda(PROF, appt.id, {
    paymentMethod: 'PIX', today,
    items: [{ productId: pomada.id, quantity: 2, unitPriceCents: 4000 }, { productId: shampoo.id, quantity: 1 }],
  });
  check('fecha a comanda', res.success === true, res);
  const after = await dbService.getAppointmentById(appt.id);
  check('atendimento finalizado', after?.status === 'completed', after?.status);
  check('forma de pagamento gravada no atendimento', after?.payment_method === 'PIX', after?.payment_method);

  const sales = await salesOf(appt.id);
  check('2 produtos ligados ao atendimento', sales.length === 2, sales);
  check('produtos com a mesma forma de pagamento', sales.every(s => s.payment_method === 'PIX'));
  check('produtos no dia do atendimento', sales.every(s => s.date === today));
  check('produtos no nome (e na ficha) da cliente', sales.every(s => s.client_name === 'João Silva' && s.client_id === after?.client_id), sales.map(s => [s.client_name, s.client_id]));
  check('total dos produtos', res.success && res.productsCents === 2 * 4000 + 6000, res);
  check('estoque baixou (3 → 1)', await stockOf(pomada.id) === 1, await stockOf(pomada.id));
  check('produto sem controle de estoque continua sem', await stockOf(shampoo.id) === null);

  const again = await comanda.closeComanda(PROF, appt.id, { today, items: [{ productId: pomada.id, quantity: 1 }] });
  check('fechar de novo é recusado', again.success === false, again);
  check('e não vende em dobro', (await salesOf(appt.id)).length === 2 && await stockOf(pomada.id) === 1);

  const back = await comanda.reopenComanda(PROF, appt.id, { status: 'confirmed', saleIds: res.success ? res.sales.map(s => s.id) : [] });
  check('desfazer reabre o atendimento', back.success === true && (await dbService.getAppointmentById(appt.id))?.status === 'confirmed', back);
  check('desfazer tira os produtos do faturamento', (await salesOf(appt.id)).length === 0);
  check('desfazer devolve ao estoque (1 → 3)', await stockOf(pomada.id) === 3, await stockOf(pomada.id));
  check('desfazer só volta para pendente ou confirmado', (await comanda.reopenComanda(PROF, appt.id, { status: 'cancelled' })).success === false);
}
{
  const appt = await newAppointment();
  const res = await comanda.closeComanda(PROF, appt.id, { paymentMethod: 'Dinheiro', today, items: [] });
  check('sem produto, é a finalização de sempre', res.success === true && res.sales.length === 0 && res.productsCents === 0, res);
  check('status e pagamento gravados', (await dbService.getAppointmentById(appt.id))?.status === 'completed' && (await dbService.getAppointmentById(appt.id))?.payment_method === 'Dinheiro');
}
{
  const appt = await newAppointment();
  const res = await comanda.closeComanda(PROF, appt.id, { today, items: [{ productId: 'nao-existe', quantity: 1 }] });
  check('produto inválido: recusa', res.success === false, res);
  check('…e o atendimento NÃO é finalizado', (await dbService.getAppointmentById(appt.id))?.status === 'confirmed');
  check('…nem sobra venda', (await salesOf(appt.id)).length === 0);

  const alheia = await comanda.closeComanda('outra-conta', appt.id, { today, items: [] });
  check('atendimento de outra conta não é encontrado', alheia.success === false && (await dbService.getAppointmentById(appt.id))?.status === 'confirmed', alheia);
}
{
  const futuro = await newAppointment({ date: daysFromToday(3) });
  const res = await comanda.closeComanda(PROF, futuro.id, { paymentMethod: 'PIX', today, items: [{ productId: shampoo.id, quantity: 1 }] });
  check('atendimento de data futura: o produto entra hoje', res.success === true && res.sales[0]?.date === today, res);

  const ontem = await newAppointment({ date: daysFromToday(-1) });
  const res2 = await comanda.closeComanda(PROF, ontem.id, { paymentMethod: 'PIX', today, items: [{ productId: shampoo.id, quantity: 1 }] });
  check('atendimento de ontem finalizado hoje: o produto entra ontem', res2.success === true && res2.sales[0]?.date === daysFromToday(-1), res2);
}
{
  const indeciso = await newAppointment({ payment_method: 'Não sei ainda' });
  const res = await comanda.closeComanda(PROF, indeciso.id, { today, items: [{ productId: shampoo.id, quantity: 1 }] });
  check('sem escolher pagamento: o atendimento mantém o que tinha', res.success === true && (await dbService.getAppointmentById(indeciso.id))?.payment_method === 'Não sei ainda');
  check('"Não sei ainda" fica em branco no produto', res.success === true && res.sales[0]?.payment_method === null, res);

  const jaEscolhido = await newAppointment({ payment_method: 'Dinheiro' });
  const res2 = await comanda.closeComanda(PROF, jaEscolhido.id, { today, items: [{ productId: shampoo.id, quantity: 1 }] });
  check('sem escolher pagamento: o produto segue o do atendimento', res2.success === true && res2.sales[0]?.payment_method === 'Dinheiro', res2);

  // Informou depois, em Editar: os produtos da comanda acompanham.
  await dbService.updateAppointment(indeciso.id, { payment_method: 'Cartão de crédito' }, PROF);
  await dbService.setProductSalesPaymentByAppointment(indeciso.id, PROF, 'Cartão de crédito');
  check('trocar o pagamento do atendimento troca o dos produtos dele', (await salesOf(indeciso.id)).every(s => s.payment_method === 'Cartão de crédito'));
  check('…e não mexe nos de outra comanda', (await salesOf(jaEscolhido.id)).every(s => s.payment_method === 'Dinheiro'));
}

// ---------------------------------------------------------------------------
section('COMANDA · faturamento e taxa da maquininha');
{
  const appt = await newAppointment();
  const res = await comanda.closeComanda(PROF, appt.id, {
    paymentMethod: 'Cartão de crédito', today, items: [{ productId: pomada.id, quantity: 1 }],
  });
  const [services, sales, after] = await Promise.all([
    dbService.getServicesByProfessional(PROF), salesOf(appt.id), dbService.getAppointmentById(appt.id),
  ]);
  const fees = pay.sanitizeFees({ credito: 5 });
  const items = pay.paidItems([after!] as never[], finance.indexServices(services), sales, fees, { start: today, end: today });
  check('serviço e produto entram no dia', res.success === true && items.length === 2, items);
  check('os dois no crédito', items.every(i => i.key === 'credito'), items.map(i => i.key));
  check('taxa sobre o serviço (5% de R$ 80) e sobre o produto (5% de R$ 45)',
    items.find(i => i.id.startsWith('appt-'))?.feeCents === 400 && items.find(i => i.id.startsWith('sale-'))?.feeCents === 225, items);
  check('faturamento de produtos do dia soma a comanda', finance.productRevenueCents(sales, today, today) === 4500);
}

console.log(`\n${passed} ok, ${failed} falharam`);
process.exit(failed ? 1 : 0);
