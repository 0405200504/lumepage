// Harness de testes do CONTROLE DE ESTOQUE (migração v59):
//   - as contas (lib/products/stock.ts): histórico, fila de compras, rendimento,
//     previsão, fornecedores;
//   - o que grava (lib/products/stock-ops.ts): compra, baixa, conferência,
//     desfazer, fornecedor;
//   - a venda ligada à história (lib/products/comanda.ts).
//
// Roda sem rede e sem .env: sem as variáveis do Supabase o dbService cai no
// banco simulado (lib/supabase/mockDb.ts).
//
// Como rodar:
//   node scripts/test-estoque.mts
//
import { createJiti } from 'jiti';

const ROOT = process.cwd();
// interopDefault desligado: lib/supabase/client.ts exporta `default` nulo quando
// não há Supabase configurado, e o interop do jiti tropeça em default nulo.
const jiti = createJiti(ROOT + '/', { alias: { '@': ROOT }, interopDefault: false });

const { dbService } = await jiti.import('@/lib/supabase/db') as typeof import('../lib/supabase/db');
const { isSupabaseConfigured } = await jiti.import('@/lib/supabase/client') as typeof import('../lib/supabase/client');
const stock = await jiti.import('@/lib/products/stock') as typeof import('../lib/products/stock');
const ops = await jiti.import('@/lib/products/stock-ops') as typeof import('../lib/products/stock-ops');
const comanda = await jiti.import('@/lib/products/comanda') as typeof import('../lib/products/comanda');
type Product = import('../types/database').Product;
type StockMove = import('../types/database').StockMove;
type ProductSale = import('../types/database').ProductSale;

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
const OTHER = 'c3c3c3c3-c3c3-c3c3-c3c3-c3c3c3c3c3c3';
const pad = (n: number) => String(n).padStart(2, '0');
const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = iso(new Date());
const ago = (n: number) => stock.addDays(today, -n);

const baseProduct = (over: Partial<Product> = {}): Product => ({
  id: 'p1', professional_id: PROF, name: 'Sérum', description: null, price_cents: 9000, cost_cents: 4000,
  stock: 0, is_active: true, created_at: '2026-10-01T12:00:00Z', updated_at: '2026-10-01T12:00:00Z', ...over,
});
let seq = 0;
const move = (over: Partial<StockMove>): StockMove => ({
  id: `m${++seq}`, professional_id: PROF, product_id: 'p1', kind: 'purchase', quantity: 1, unit_cost_cents: null,
  supplier_id: null, supplier_name: null, sale_id: null, transaction_id: null, date: '2026-10-01', notes: null,
  created_at: `2026-10-01T12:00:${pad(seq % 60)}.${String(seq).padStart(3, '0')}Z`, ...over,
});
const sale = (id: string, price: number, over: Partial<ProductSale> = {}): ProductSale => ({
  id, professional_id: PROF, product_id: 'p1', product_name: 'Sérum', quantity: 1, unit_price_cents: price,
  unit_cost_cents: 4000, client_id: null, client_name: 'Bia', payment_method: 'Pix', date: '2026-10-05', notes: null,
  created_at: '2026-10-05T12:00:00Z', ...over,
});

// ---------------------------------------------------------------------------
section('CONTAS · estado do estoque e o que vai para a venda');
{
  check('sem número = não controla', stock.stockState({ stock: null }) === 'untracked');
  check('zero = acabou', stock.stockState({ stock: 0 }) === 'out');
  check('padrão: 2 ou menos = acabando', stock.stockState({ stock: 2 }) === 'low' && stock.stockState({ stock: 3 }) === 'ok');
  check('aviso próprio do produto (5)', stock.stockState({ stock: 5, min_stock: 5 }) === 'low' && stock.stockState({ stock: 6, min_stock: 5 }) === 'ok');
  check('aviso zerado: só avisa quando acaba', stock.stockState({ stock: 1, min_stock: 0 }) === 'ok' && stock.stockState({ stock: 0, min_stock: 0 }) === 'out');
  check('produto antigo (sem a coluna) usa 2', stock.minStockOf({}) === 2);
  check('produto ativo de venda entra na venda', stock.isSellable({ is_active: true }) && stock.isSellable({ is_active: true, usage: 'sale' }));
  check('material de uso fica fora da venda', !stock.isSellable({ is_active: true, usage: 'supply' }));
  check('produto desligado fica fora da venda', !stock.isSellable({ is_active: false, usage: 'sale' }));
  check('datas: diferença e soma', stock.daysBetween('2026-12-28', '2027-01-02') === 5 && stock.addDays('2026-12-28', 5) === '2027-01-02');
}

// ---------------------------------------------------------------------------
section('CONTAS · histórico com saldo, abertura e diferença');
{
  const p = baseProduct({ stock: 7 });
  const moves = [
    move({ kind: 'sale', quantity: -1, date: '2026-10-05', sale_id: 's1' }),
    move({ kind: 'purchase', quantity: 5, date: '2026-10-10', unit_cost_cents: 4200, supplier_name: 'Bela Pele' }),
    move({ kind: 'sale', quantity: -2, date: '2026-10-12', sale_id: 's2' }),
    move({ kind: 'purchase', quantity: 9, date: '2026-10-11', product_id: 'outro' }),
  ];
  const ledger = stock.productLedger(p, moves, [sale('s1', 9000), sale('s2', 8500, { client_name: 'Carla' })]);
  check('só os movimentos do produto', ledger.every(e => e.id !== moves[3].id), ledger.map(e => e.id));
  check('o que faltava para fechar vira "já existia" (5)', ledger[0].id === 'abertura' && ledger[0].quantity === 5 && ledger[0].synthetic, ledger[0]);
  check('abertura datada no cadastro do produto', ledger[0].date === '2026-10-01', ledger[0].date);
  check('saldo linha a linha', ledger.map(e => e.balance).join(',') === '5,4,9,7', ledger.map(e => e.balance));
  check('último saldo = estoque do produto', ledger[ledger.length - 1].balance === p.stock);
  check('a venda traz preço e cliente', ledger[3].unitPriceCents === 8500 && ledger[3].clientName === 'Carla', ledger[3]);

  const menos = stock.productLedger(baseProduct({ stock: 1 }), [move({ kind: 'purchase', quantity: 4, date: '2026-10-02' })]);
  check('saldo menor que a soma: linha de diferença no fim', menos.length === 2 && menos[1].id === 'diferenca' && menos[1].quantity === -3 && menos[1].balance === 1, menos);
  check('quem não controla estoque não ganha linha inventada', stock.productLedger(baseProduct({ stock: null }), []).length === 0);
  check('produto novo, estoque 0, sem história', stock.productLedger(baseProduct({ stock: 0 }), []).length === 0);
}

// ---------------------------------------------------------------------------
section('CONTAS · quando acabou');
{
  const p = baseProduct({ stock: 0 });
  const moves = [
    move({ kind: 'purchase', quantity: 2, date: '2026-10-01' }),
    move({ kind: 'sale', quantity: -2, date: '2026-10-08' }),
  ];
  check('zerou no dia da última saída', stock.ranOutOn(stock.productLedger(p, moves)) === '2026-10-08');
  const reposto = [...moves, move({ kind: 'purchase', quantity: 3, date: '2026-10-20' })];
  check('repôs: não está mais zerado', stock.ranOutOn(stock.productLedger(baseProduct({ stock: 3 }), reposto)) === null);
  const deNovo = [...reposto, move({ kind: 'loss', quantity: -3, date: '2026-11-02' })];
  check('zerou de novo: vale a data mais recente', stock.ranOutOn(stock.productLedger(p, deNovo)) === '2026-11-02');
  check('nunca teve estoque: sem data', stock.ranOutOn([]) === null);
}

// ---------------------------------------------------------------------------
section('CONTAS · quanto cada compra rendeu (a primeira que entra é a primeira que sai)');
{
  const p = baseProduct({ stock: 4 });
  const moves = [
    move({ kind: 'purchase', quantity: 3, date: '2026-10-01', unit_cost_cents: 4000, supplier_name: 'Bela Pele' }),
    move({ kind: 'sale', quantity: -1, date: '2026-10-03', sale_id: 'a' }),
    move({ kind: 'purchase', quantity: 5, date: '2026-10-06', unit_cost_cents: 4500, supplier_name: 'Dermo Sul' }),
    move({ kind: 'sale', quantity: -1, date: '2026-10-09', sale_id: 'b' }),
    move({ kind: 'loss', quantity: -1, date: '2026-10-11' }),
    move({ kind: 'sale', quantity: -1, date: '2026-10-15', sale_id: 'c' }),
  ];
  const sales = [sale('a', 9000), sale('b', 9000), sale('c', 8000)];
  const lots = stock.stockLots(stock.productLedger(p, moves, sales));
  check('duas compras, dois lotes', lots.length === 2 && lots[0].kind === 'purchase', lots.map(l => l.kind));
  check('1ª compra: 2 vendidas, 1 perdida, acabou em 11/10', lots[0].sold === 2 && lots[0].lost === 1 && lots[0].remaining === 0 && lots[0].finishedAt === '2026-10-11', lots[0]);
  check('1ª compra rendeu R$ 180', lots[0].revenueCents === 18000, lots[0].revenueCents);
  const y0 = stock.lotYield(lots[0]);
  check('1ª compra durou 10 dias, lucro R$ 100', y0.days === 10 && y0.profitCents === 18000 - 2 * 4000, y0);
  check('2ª compra só começa quando a 1ª acaba', lots[1].activeFrom === '2026-10-11' && lots[1].sold === 1 && lots[1].remaining === 4, lots[1]);
  check('2ª compra ainda tem: sem data de fim', lots[1].finishedAt === null && stock.lotYield(lots[1]).days === null);
  check('2ª compra guarda fornecedor e custo', lots[1].supplierName === 'Dermo Sul' && lots[1].unitCostCents === 4500);
  check('o que resta nos lotes = estoque', lots.reduce((s, l) => s + l.remaining, 0) === p.stock);

  const semCusto = stock.stockLots(stock.productLedger(baseProduct({ stock: 0, cost_cents: 0 }), [
    move({ kind: 'purchase', quantity: 1, date: '2026-10-01', unit_cost_cents: 0 }),
    move({ kind: 'sale', quantity: -1, date: '2026-10-01', sale_id: 'a' }),
  ], sales));
  check('acabou no mesmo dia: conta 1 dia', stock.lotYield(semCusto[0]).days === 1);
  check('sem custo: não inventa lucro', stock.lotYield(semCusto[0]).profitCents === null);

  const demais = stock.stockLots([
    { id: 'x', kind: 'purchase', quantity: 1, date: '2026-10-01', createdAt: 'a', unitCostCents: null, supplierName: null, notes: null, saleId: null, unitPriceCents: null, clientName: null, synthetic: false, balance: 1 },
    { id: 'y', kind: 'use', quantity: -3, date: '2026-10-02', createdAt: 'b', unitCostCents: null, supplierName: null, notes: null, saleId: null, unitPriceCents: null, clientName: null, synthetic: false, balance: -2 },
  ]);
  check('saída maior que a entrada não quebra a conta', demais[0].used === 1 && demais[0].remaining === 0, demais[0]);
}

// ---------------------------------------------------------------------------
section('CONTAS · material de uso: atendimentos por unidade');
{
  const gel = baseProduct({ id: 'gel', usage: 'supply', price_cents: 0, cost_cents: 6000, stock: 2, service_ids: ['unha'] });
  const moves = [
    move({ product_id: 'gel', kind: 'purchase', quantity: 5, date: '2026-10-01', unit_cost_cents: 6000 }),
    move({ product_id: 'gel', kind: 'use', quantity: -1, date: '2026-10-02' }),
    move({ product_id: 'gel', kind: 'use', quantity: -1, date: '2026-10-16' }),
    move({ product_id: 'gel', kind: 'use', quantity: -1, date: '2026-11-01' }),
  ];
  const ledger = stock.productLedger(gel, moves);
  const appts = [
    ...Array.from({ length: 12 }, (_, i) => ({ date: stock.addDays('2026-10-02', i), status: 'completed', service_id: 'unha', service_ids: null, deleted_at: null })),
    ...Array.from({ length: 12 }, (_, i) => ({ date: stock.addDays('2026-10-16', i), status: 'completed', service_id: 'x', service_ids: ['unha', 'pe'], deleted_at: null })),
    { date: '2026-10-05', status: 'completed', service_id: 'sobrancelha', service_ids: null, deleted_at: null },
    { date: '2026-10-06', status: 'cancelled', service_id: 'unha', service_ids: null, deleted_at: null },
    { date: '2026-10-07', status: 'completed', service_id: 'unha', service_ids: null, deleted_at: '2026-10-08T00:00:00Z' },
    { date: '2026-11-01', status: 'completed', service_id: 'unha', service_ids: null, deleted_at: null },
    { date: '2027-06-01', status: 'confirmed', service_id: 'unha', service_ids: null, deleted_at: null },
  ] as Parameters<typeof stock.attendanceDatesFor>[1];
  const dates = stock.attendanceDatesFor(gel, appts, '2026-11-10');
  check('só atendimentos dos serviços do material, feitos e não apagados', dates.length === 25, dates.length);
  check('sem serviço escolhido contam todos', stock.attendanceDatesFor({ service_ids: null }, appts, '2026-11-10').length === 26);
  const y = stock.supplyYield(ledger, dates, gel.cost_cents)!;
  check('mede entre a primeira e a última baixa (30 dias, 2 unidades)', y.days === 30 && y.units === 2, y);
  check('24 atendimentos no período (o do último dia fica fora)', y.attendances === 24, y.attendances);
  check('12 atendimentos e 15 dias por unidade', y.attendancesPerUnit === 12 && y.daysPerUnit === 15, y);
  check('R$ 5,00 de material por atendimento', y.costPerAttendanceCents === 500, y.costPerAttendanceCents);
  check('uma baixa só: ainda não dá para medir', stock.supplyYield(stock.productLedger(gel, moves.slice(0, 2)), dates, 6000) === null);
  check('duas baixas no mesmo dia: ainda não dá', stock.supplyYield(stock.productLedger(gel, [moves[0], moves[1], move({ product_id: 'gel', kind: 'use', quantity: -1, date: '2026-10-02' })]), dates, 6000) === null);
  check('sem custo: sem custo por atendimento', stock.supplyYield(ledger, dates, 0)!.costPerAttendanceCents === null);
  check('sem atendimento no período: sem custo por atendimento', stock.supplyYield(ledger, [], 6000)!.costPerAttendanceCents === null);
}

// ---------------------------------------------------------------------------
section('CONTAS · previsão de quando acaba');
{
  const p = baseProduct({ stock: 6, created_at: `${ago(30)}T12:00:00Z` });
  const moves = [
    move({ kind: 'purchase', quantity: 12, date: ago(30) }),
    move({ kind: 'sale', quantity: -3, date: ago(20) }),
    move({ kind: 'sale', quantity: -3, date: ago(4) }),
  ];
  const f = stock.stockForecast(6, stock.productLedger(p, moves), today)!;
  check('6 saídas em 30 dias = 0,2 por dia', Math.abs(f.perDay - 0.2) < 1e-9, f.perDay);
  check('6 unidades duram 30 dias', f.daysLeft === 30 && f.date === stock.addDays(today, 30), f);
  check('menos de duas semanas de história: sem previsão', stock.stockForecast(6, stock.productLedger(p, [
    move({ kind: 'purchase', quantity: 12, date: ago(10) }), move({ kind: 'sale', quantity: -6, date: ago(2) }),
  ]), today) === null);
  check('uma saída só: sem previsão', stock.stockForecast(11, stock.productLedger(baseProduct({ stock: 11 }), [
    move({ kind: 'purchase', quantity: 12, date: ago(30) }), move({ kind: 'sale', quantity: -1, date: ago(3) }),
  ]), today) === null);
  check('estoque zerado ou sem controle: sem previsão', stock.stockForecast(0, stock.productLedger(p, moves), today) === null && stock.stockForecast(null, [], today) === null);
  const velho = [move({ kind: 'purchase', quantity: 50, date: ago(200) }), move({ kind: 'sale', quantity: -20, date: ago(150) }), move({ kind: 'sale', quantity: -6, date: ago(10) })];
  const fv = stock.stockForecast(24, stock.productLedger(baseProduct({ stock: 24 }), velho), today)!;
  check('só conta as saídas dos últimos 60 dias', Math.abs(fv.perDay - 6 / 60) < 1e-9 && fv.daysLeft === 240, fv);
  const conf = [move({ kind: 'purchase', quantity: 10, date: ago(30) }), move({ kind: 'adjust', quantity: -4, date: ago(5) }), move({ kind: 'sale', quantity: -1, date: ago(3) })];
  check('conferência não conta como ritmo de saída', stock.stockForecast(5, stock.productLedger(baseProduct({ stock: 5 }), conf), today) === null);
}

// ---------------------------------------------------------------------------
section('CONTAS · resumos');
{
  check('parado no estoque: unidades × custo, só do que controla', stock.stockValueCents([
    { stock: 3, cost_cents: 4000 }, { stock: null, cost_cents: 9999 }, { stock: 0, cost_cents: 500 }, { stock: 2, cost_cents: 0 },
  ]) === 12000);
  const moves = [
    move({ kind: 'purchase', quantity: 3, unit_cost_cents: 4000, date: '2026-11-30', supplier_id: 'f1' }),
    move({ kind: 'purchase', quantity: 2, unit_cost_cents: 5000, date: '2026-12-01', supplier_id: 'f1', product_id: 'p2' }),
    move({ kind: 'purchase', quantity: 1, unit_cost_cents: 7000, date: '2026-12-31', supplier_id: 'f2' }),
    move({ kind: 'sale', quantity: -1, unit_cost_cents: 4000, date: '2026-12-10' }),
  ];
  check('comprado em dezembro', stock.purchasesCents(moves, '2026-12-01', '2026-12-31') === 17000, stock.purchasesCents(moves, '2026-12-01', '2026-12-31'));
  check('comprado no total', stock.purchasesCents(moves) === 29000);
  check('última compra do produto', stock.lastPurchase('p1', moves)?.date === '2026-12-31' && stock.lastPurchase('nada', moves) === null);
  const st = stock.supplierStats('f1', moves);
  check('fornecedor: 2 compras, R$ 220, última em 01/12, 2 produtos', st.purchases === 2 && st.totalCents === 22000 && st.lastDate === '2026-12-01' && st.productIds.join() === 'p2,p1', st);
  check('fornecedor sem compra', stock.supplierStats('zzz', moves).purchases === 0 && stock.supplierStats('zzz', moves).lastDate === null);
}

// ===========================================================================
// A partir daqui: o que grava, no banco simulado.
// ===========================================================================
const newProduct = async (over: Partial<Product> = {}) => dbService.createProduct({
  professional_id: PROF, name: `Produto ${++seq}`, description: null, price_cents: 9000, cost_cents: 4000,
  stock: null, is_active: true, usage: 'sale', min_stock: 2, service_ids: null, ...over,
});
const productNow = async (id: string) => (await dbService.getProductsByProfessional(PROF)).find(p => p.id === id)!;
const movesOf = async (id: string) => (await dbService.getStockMovesByProfessional(PROF)).filter(m => m.product_id === id);
const expenses = async () => (await dbService.getTransactionsByProfessional(PROF)).filter(t => t.type === 'expense' && t.category === 'Produtos e materiais');

// ---------------------------------------------------------------------------
section('GRAVA · compra');
{
  const p = await newProduct({ name: 'Sérum vitamina C', stock: 2, cost_cents: 4000 });
  const before = (await expenses()).length;
  const res = await ops.registerPurchase(PROF, {
    productId: p.id, quantity: 6, unitCostCents: 4500, supplierName: '  Bela Pele  ', date: ago(3), notes: 'nota 123', postToFinance: true,
  }, today);
  check('compra registrada', res.success === true, res);
  if (res.success) {
    check('estoque 2 + 6 = 8', res.stock === 8 && (await productNow(p.id)).stock === 8, res.stock);
    check('total da compra', res.totalCents === 27000, res.totalCents);
    check('produto de venda NÃO vai para Contas, mesmo pedindo', res.posted === false && (await expenses()).length === before);
    check('movimento: compra +6 com custo, fornecedor e dia', res.move.kind === 'purchase' && res.move.quantity === 6 && res.move.unit_cost_cents === 4500 && res.move.supplier_name === 'Bela Pele' && res.move.date === ago(3) && res.move.notes === 'nota 123', res.move);
  }
  check('o custo do produto passa a ser o da última compra', (await productNow(p.id)).cost_cents === 4500);
  const suppliers = await dbService.getSuppliersByProfessional(PROF);
  check('fornecedor digitado entrou na lista', suppliers.filter(s => s.name === 'Bela Pele').length === 1, suppliers.map(s => s.name));

  const again = await ops.registerPurchase(PROF, { productId: p.id, quantity: 1, supplierName: 'bela pele' }, today);
  check('mesmo nome (maiúscula diferente) reaproveita o fornecedor', again.success && again.move.supplier_id === suppliers.find(s => s.name === 'Bela Pele')!.id
    && (await dbService.getSuppliersByProfessional(PROF)).filter(s => s.name.toLowerCase() === 'bela pele').length === 1);
  check('sem informar custo, vale o do produto', again.success && again.move.unit_cost_cents === 4500 && again.totalCents === 4500);
  check('sem informar o dia, vale hoje', again.success && again.move.date === today);

  const futuro = await ops.registerPurchase(PROF, { productId: p.id, quantity: 1, date: stock.addDays(today, 5) }, today);
  check('dia no futuro vira hoje', futuro.success && futuro.move.date === today);
  for (const [nome, q] of [['zero', 0], ['negativa', -2], ['absurda', 10000], ['texto', Number('abc')]] as const) {
    const r = await ops.registerPurchase(PROF, { productId: p.id, quantity: q }, today);
    check(`quantidade ${nome} é recusada`, r.success === false);
  }
  const alheio = await ops.registerPurchase(OTHER, { productId: p.id, quantity: 1 }, today);
  check('produto de outra conta não é encontrado', alheio.success === false);
  check('nada mudou depois das recusas', (await productNow(p.id)).stock === 10, (await productNow(p.id)).stock);

  const semControle = await newProduct({ name: 'Máscara capilar', stock: null });
  const first = await ops.registerPurchase(PROF, { productId: semControle.id, quantity: 4, unitCostCents: 2500 }, today);
  check('primeira compra de quem não controlava: passa a controlar', first.success && first.stock === 4 && (await productNow(semControle.id)).stock === 4);
  const gratis = await ops.registerPurchase(PROF, { productId: semControle.id, quantity: 2, unitCostCents: 0 }, today);
  check('compra sem custo não zera o custo do produto', gratis.success && (await productNow(semControle.id)).cost_cents === 2500);
}

// ---------------------------------------------------------------------------
section('GRAVA · compra de material de uso vai para Contas');
{
  const gel = await newProduct({ name: 'Gel construtor', usage: 'supply', price_cents: 0, cost_cents: 6000, stock: 0 });
  const before = await expenses();
  const res = await ops.registerPurchase(PROF, { productId: gel.id, quantity: 3, unitCostCents: 6200, supplierName: 'Casa das Unhas', date: ago(1), postToFinance: true }, today);
  const after = await expenses();
  const tx = after.find(t => !before.some(b => b.id === t.id));
  check('saída lançada em Contas', res.success && res.posted && !!tx);
  check('valor, categoria e dia da compra', !!tx && tx.amount_cents === 18600 && tx.category === 'Produtos e materiais' && tx.date === ago(1), tx);
  check('descrição diz o que foi e de quem', !!tx && tx.description === 'Compra: 3× Gel construtor — Casa das Unhas', tx?.description);
  check('a compra guarda o lançamento', res.success && res.move.transaction_id === tx?.id);

  const semLancar = await ops.registerPurchase(PROF, { productId: gel.id, quantity: 1, unitCostCents: 6200, postToFinance: false }, today);
  check('desligado: não lança', semLancar.success && !semLancar.posted && (await expenses()).length === after.length);
  const semValor = await ops.registerPurchase(PROF, { productId: gel.id, quantity: 1, unitCostCents: 0, postToFinance: true }, today);
  check('compra de R$ 0 não lança nada', semValor.success && !semValor.posted && (await expenses()).length === after.length);

  if (res.success) {
    const undo = await ops.undoStockMove(PROF, res.move.id);
    check('desfazer a compra devolve o estoque', undo.success && undo.stock === 2, undo);
    check('e tira a saída de Contas', !(await expenses()).some(t => t.id === tx?.id));
    check('a linha sai da história', !(await movesOf(gel.id)).some(m => m.id === res.move.id));
  }
}

// ---------------------------------------------------------------------------
section('GRAVA · baixa (uso e perda)');
{
  const cera = await newProduct({ name: 'Cera quente', usage: 'supply', price_cents: 0, cost_cents: 3000, stock: 5 });
  const uso = await ops.registerExit(PROF, { productId: cera.id, quantity: 2, kind: 'use', date: ago(2), notes: 'abri 2 potes' }, today);
  check('usou 2: estoque 3', uso.success && uso.stock === 3 && (await productNow(cera.id)).stock === 3, uso);
  check('movimento de uso com sinal de saída', uso.success && uso.move.kind === 'use' && uso.move.quantity === -2 && uso.move.date === ago(2) && uso.move.unit_cost_cents === 3000);
  const perda = await ops.registerExit(PROF, { productId: cera.id, quantity: 1, kind: 'loss' }, today);
  check('perdeu 1: estoque 2', perda.success && perda.stock === 2 && perda.move.kind === 'loss');
  const demais = await ops.registerExit(PROF, { productId: cera.id, quantity: 3, kind: 'use' }, today);
  check('não deixa sair mais do que tem', demais.success === false && /só 2 unidades/.test((demais as { error: string }).error), demais);
  await ops.registerExit(PROF, { productId: cera.id, quantity: 2, kind: 'use' }, today);
  const vazio = await ops.registerExit(PROF, { productId: cera.id, quantity: 1, kind: 'use' }, today);
  check('sem estoque: avisa que acabou', vazio.success === false && /sem estoque/.test((vazio as { error: string }).error), vazio);
  const semControle = await newProduct({ stock: null });
  const nc = await ops.registerExit(PROF, { productId: semControle.id, quantity: 1, kind: 'use' }, today);
  check('produto que não controla não aceita baixa', nc.success === false);
  const motivo = await ops.registerExit(PROF, { productId: cera.id, quantity: 1, kind: 'sale' as 'use' }, today);
  check('baixa não serve para registrar venda', motivo.success === false);

  if (uso.success) {
    const undo = await ops.undoStockMove(PROF, uso.move.id);
    check('desfazer a baixa devolve as unidades', undo.success && undo.stock === 2 && (await productNow(cera.id)).stock === 2, undo);
  }
}

// ---------------------------------------------------------------------------
section('GRAVA · conferência');
{
  const p = await newProduct({ name: 'Óleo de cutícula', stock: 6 });
  const menos = await ops.countStock(PROF, { productId: p.id, counted: 4, notes: 'faltaram 2' }, today);
  check('contou 4 onde havia 6: saldo 4, diferença −2', menos.success && menos.stock === 4 && menos.diff === -2 && menos.move?.kind === 'adjust' && menos.move.quantity === -2, menos);
  const mais = await ops.countStock(PROF, { productId: p.id, counted: 5 }, today);
  check('contou 5 onde havia 4: diferença +1', mais.success && mais.diff === 1 && mais.move?.quantity === 1 && (await productNow(p.id)).stock === 5);
  const igual = await ops.countStock(PROF, { productId: p.id, counted: 5 }, today);
  check('contagem igual: nada entra na história', igual.success && igual.move === null && igual.diff === 0 && (await movesOf(p.id)).length === 2);
  const neg = await ops.countStock(PROF, { productId: p.id, counted: -1 }, today);
  check('contagem negativa é recusada', neg.success === false);

  const novo = await newProduct({ name: 'Esmalte', stock: null });
  const liga = await ops.countStock(PROF, { productId: novo.id, counted: 7 }, today);
  check('começar a controlar: vira "estoque que já existia"', liga.success && liga.move?.kind === 'initial' && liga.move.quantity === 7 && (await productNow(novo.id)).stock === 7, liga);
  const zerado = await newProduct({ name: 'Lixa', stock: null });
  const ligaZero = await ops.countStock(PROF, { productId: zerado.id, counted: 0 }, today);
  check('começar a controlar com zero: controla, sem linha na história', ligaZero.success && ligaZero.move === null && (await productNow(zerado.id)).stock === 0 && (await movesOf(zerado.id)).length === 0);
}

// ---------------------------------------------------------------------------
section('GRAVA · desfazer com segurança');
{
  const p = await newProduct({ name: 'Protetor solar', stock: 0 });
  const buy = await ops.registerPurchase(PROF, { productId: p.id, quantity: 3, unitCostCents: 5000 }, today);
  if (!buy.success) throw new Error('compra falhou');
  const out = await ops.registerExit(PROF, { productId: p.id, quantity: 2, kind: 'loss' }, today);
  const cedo = await ops.undoStockMove(PROF, buy.move.id);
  check('compra cujas unidades já saíram não se desfaz', cedo.success === false && (await productNow(p.id)).stock === 1, cedo);
  if (out.success) await ops.undoStockMove(PROF, out.move.id);
  const agora = await ops.undoStockMove(PROF, buy.move.id);
  check('desfeita a saída, a compra se desfaz', agora.success && agora.stock === 0 && (await movesOf(p.id)).length === 0, agora);
  check('lançamento que não existe', (await ops.undoStockMove(PROF, 'nao-existe')).success === false);
  const again = await ops.registerPurchase(PROF, { productId: p.id, quantity: 1 }, today);
  check('lançamento de outra conta não é encontrado', again.success && (await ops.undoStockMove(OTHER, again.move.id)).success === false && (await productNow(p.id)).stock === 1);
}

// ---------------------------------------------------------------------------
section('GRAVA · a venda entra na história do estoque');
{
  const p = await newProduct({ name: 'Shampoo', stock: 2, price_cents: 6000, cost_cents: 2500 });
  const livre = await newProduct({ name: 'Brinde', stock: null, price_cents: 1000 });
  const catalog = await dbService.getProductsByProfessional(PROF);
  const base = { professionalId: PROF, clientId: null, clientName: 'Bia', paymentMethod: 'Pix', date: today };

  const built = comanda.buildSaleRows(catalog, [{ productId: p.id, quantity: 1 }, { productId: livre.id, quantity: 2 }], base);
  const sales = await comanda.recordSales(PROF, built.rows!);
  const sold = sales.find(s => s.product_id === p.id)!;
  let mv = (await movesOf(p.id)).filter(m => m.kind === 'sale');
  check('venda baixou o estoque (2 → 1)', (await productNow(p.id)).stock === 1);
  check('e deixou a saída ligada à venda', mv.length === 1 && mv[0].quantity === -1 && mv[0].sale_id === sold.id && mv[0].date === today && mv[0].unit_cost_cents === 2500, mv);
  check('produto que não controla estoque não ganha história', (await movesOf(livre.id)).length === 0 && (await productNow(livre.id)).stock === null);

  // Vender 3 com 1 em estoque: a venda vale (o faturamento é o que importa), o estoque para no zero.
  const big = await comanda.recordSales(PROF, comanda.buildSaleRows(await dbService.getProductsByProfessional(PROF), [{ productId: p.id, quantity: 3 }], base).rows!);
  mv = (await movesOf(p.id)).filter(m => m.sale_id === big[0].id);
  check('vendeu 3 com 1 em estoque: saiu 1, não 3', (await productNow(p.id)).stock === 0 && mv.length === 1 && mv[0].quantity === -1, mv);
  const semEstoque = await comanda.recordSales(PROF, comanda.buildSaleRows(await dbService.getProductsByProfessional(PROF), [{ productId: p.id, quantity: 1 }], base).rows!);
  check('vendeu com o estoque zerado: nenhuma saída inventada', (await movesOf(p.id)).filter(m => m.sale_id === semEstoque[0].id).length === 0);

  await comanda.undoSales(PROF, [big[0]]);
  check('desfazer devolve o que saiu de fato (1, não 3)', (await productNow(p.id)).stock === 1, (await productNow(p.id)).stock);
  check('e a saída some com a venda', (await movesOf(p.id)).filter(m => m.sale_id === big[0].id).length === 0);
  await comanda.undoSales(PROF, [semEstoque[0]]);
  check('desfazer venda que não baixou nada não cria estoque', (await productNow(p.id)).stock === 1, (await productNow(p.id)).stock);

  const mvSale = (await movesOf(p.id)).find(m => m.sale_id === sold.id)!;
  const tryUndo = await ops.undoStockMove(PROF, mvSale.id);
  check('venda não se desfaz pela aba Estoque', tryUndo.success === false && /aba Vendas/.test((tryUndo as { error: string }).error));

  const ledger = stock.productLedger(await productNow(p.id), await dbService.getStockMovesByProfessional(PROF), await dbService.getProductSalesByProfessional(PROF));
  check('a ficha fecha com o saldo', ledger[ledger.length - 1].balance === 1 && ledger[0].id === 'abertura' && ledger[0].quantity === 2, ledger.map(e => [e.kind, e.quantity, e.balance]));

  const gel = await newProduct({ name: 'Gel de teste', usage: 'supply', stock: 3, price_cents: 0 });
  const blocked = comanda.buildSaleRows(await dbService.getProductsByProfessional(PROF), [{ productId: gel.id, quantity: 1 }], base);
  check('material de uso não entra numa venda', !!blocked.error && /material de uso/.test(blocked.error), blocked);
}

// ---------------------------------------------------------------------------
section('GRAVA · estoque digitado no cadastro do produto');
{
  const p = await newProduct({ name: 'Pomada', stock: 5 });
  await ops.noteStockEdit(PROF, p.id, null, 5, today, 4000);
  let mv = await movesOf(p.id);
  check('produto que nasce com 5: abre a história com 5', mv.length === 1 && mv[0].kind === 'initial' && mv[0].quantity === 5 && mv[0].unit_cost_cents === 4000, mv);
  await ops.noteStockEdit(PROF, p.id, 5, 8, today);
  await ops.noteStockEdit(PROF, p.id, 8, 8, today);
  await ops.noteStockEdit(PROF, p.id, 8, null, today);
  mv = await movesOf(p.id);
  check('mudou de 5 para 8: conferência de +3; sem mudança, nada', mv.length === 2 && mv.some(m => m.kind === 'adjust' && m.quantity === 3), mv.map(m => [m.kind, m.quantity]));
  await ops.noteStockEdit(PROF, p.id, null, 0, today);
  check('ligar o controle com zero não cria linha', (await movesOf(p.id)).length === 2);
}

// ---------------------------------------------------------------------------
section('GRAVA · fornecedores');
{
  const a = await ops.saveSupplier(PROF, { name: '  Distribuidora Aurora ', whatsapp: '(11) 98888-7777', notes: ' entrega em 2 dias ' });
  check('cadastra com nome limpo e telefone só com dígitos', a.success && a.supplier.name === 'Distribuidora Aurora' && a.supplier.whatsapp === '11988887777' && a.supplier.notes === 'entrega em 2 dias', a);
  check('sem nome é recusado', (await ops.saveSupplier(PROF, { name: '   ' })).success === false);
  check('nome repetido é recusado', (await ops.saveSupplier(PROF, { name: 'distribuidora aurora' })).success === false);
  if (!a.success) throw new Error('fornecedor falhou');
  const upd = await ops.saveSupplier(PROF, { id: a.supplier.id, name: 'Distribuidora Aurora', whatsapp: '', notes: '' });
  check('editar o próprio fornecedor com o mesmo nome passa', upd.success && upd.supplier.whatsapp === null && upd.supplier.notes === null, upd);
  check('editar fornecedor de outra conta não acha', (await ops.saveSupplier(OTHER, { id: a.supplier.id, name: 'Outro nome' })).success === false);

  const p = await newProduct({ name: 'Tônico', stock: 0 });
  const buy = await ops.registerPurchase(PROF, { productId: p.id, quantity: 2, unitCostCents: 3000, supplierId: a.supplier.id }, today);
  check('compra pelo fornecedor escolhido na lista', buy.success && buy.move.supplier_id === a.supplier.id && buy.move.supplier_name === 'Distribuidora Aurora');
  const alheio = await ops.registerPurchase(PROF, { productId: p.id, quantity: 1, supplierId: 'id-de-outra-conta' }, today);
  check('fornecedor que não é dela é ignorado', alheio.success && alheio.move.supplier_id === null && alheio.move.supplier_name === null);
  const stat = stock.supplierStats(a.supplier.id, await dbService.getStockMovesByProfessional(PROF));
  check('resumo do fornecedor', stat.purchases === 1 && stat.totalCents === 6000 && stat.lastDate === today, stat);

  await dbService.deleteSupplier(a.supplier.id, PROF);
  const mv = (await movesOf(p.id)).find(m => buy.success && m.id === buy.move.id)!;
  check('excluir o fornecedor mantém o nome dele na compra', mv.supplier_id === null && mv.supplier_name === 'Distribuidora Aurora', mv);
  check('e ele sai da lista', !(await dbService.getSuppliersByProfessional(PROF)).some(s => s.id === a.supplier.id));
}

// ---------------------------------------------------------------------------
section('GRAVA · apagar o produto leva a história dele');
{
  const p = await newProduct({ name: 'Descartável', stock: 0 });
  await ops.registerPurchase(PROF, { productId: p.id, quantity: 2 }, today);
  await dbService.deleteProduct(p.id, PROF);
  check('sem movimentos órfãos', (await movesOf(p.id)).length === 0);
}

console.log(`\n${passed} ok, ${failed} falharam`);
process.exit(failed ? 1 : 0);
