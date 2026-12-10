// Harness de testes de EDIÇÃO DE CONTATOS e TAXAS DA MAQUININHA (migração v54).
//
// Roda sem rede e sem .env (banco simulado).
//
// Como rodar:
//   node scripts/test-contatos-pagamento.mts
//
import { createJiti } from 'jiti';

const ROOT = process.cwd();
const jiti = createJiti(ROOT + '/', { alias: { '@': ROOT }, interopDefault: false });

const { dbService } = await jiti.import('@/lib/supabase/db') as typeof import('../lib/supabase/db');
const { isSupabaseConfigured } = await jiti.import('@/lib/supabase/client') as typeof import('../lib/supabase/client');
const pay = await jiti.import('@/lib/payment') as typeof import('../lib/payment');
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

section('Forma de pagamento: texto gravado → chave');
check('PIX', pay.paymentKey('PIX') === 'pix');
check('Dinheiro', pay.paymentKey('Dinheiro') === 'dinheiro');
check('Cartão de débito (com acento)', pay.paymentKey('Cartão de débito') === 'debito');
check('Cartão de crédito', pay.paymentKey('Cartão de crédito') === 'credito');
check('Crédito parcelado', pay.paymentKey('Crédito parcelado') === 'parcelado');
check('"Cartão" sozinho conta como crédito', pay.paymentKey('cartao') === 'credito');
check('"Não sei ainda" = não informado', pay.paymentKey('Não sei ainda') === '');
check('vazio / null = não informado', pay.paymentKey('') === '' && pay.paymentKey(null) === '');
check('texto desconhecido = outro', pay.paymentKey('Permuta') === 'outro');
check('toda opção da tela tem chave própria', new Set(pay.PAYMENT_METHODS.map(m => pay.paymentKey(m))).size === pay.PAYMENT_METHODS.length);

section('Taxas: limpeza do que vem do formulário');
const fees = pay.sanitizeFees({ debito: '1,99', credito: 3.49, parcelado: '4.99', pix: '', lixo: 9 });
check('aceita vírgula e ponto', fees.debito === 1.99 && fees.credito === 3.49 && fees.parcelado === 4.99, fees);
check('vazio vira 0', fees.pix === 0);
check('chave desconhecida é ignorada', !('lixo' in fees));
check('negativo e texto viram 0', pay.sanitizeFees({ debito: -2, credito: 'abc' }).debito === 0 && pay.sanitizeFees({ credito: 'abc' }).credito === 0);
check('teto de 30%', pay.sanitizeFees({ credito: 80 }).credito === 30);
check('null devolve tudo zerado', !pay.hasAnyFee(pay.sanitizeFees(null)));

section('Taxa por recebimento');
check('3,49% de R$ 100 = R$ 3,49', pay.feeCents(10000, 'credito', fees) === 349);
check('1,99% de R$ 85 arredonda para R$ 1,69', pay.feeCents(8500, 'debito', fees) === 169);
check('dinheiro nunca tem taxa', pay.feeCents(10000, 'dinheiro', { ...fees, pix: 5 }) === 0);
check('não informado não tem taxa', pay.feeCents(10000, '', fees) === 0);

section('Resumo do período');
const svc = { id: 's1', price_cents: 10000, cost_cents: 0, name: 'Corte', duration_minutes: 30 };
const byId = { s1: svc } as never;
const appt = (id: string, date: string, status: string, payment: string | null) =>
  ({ id, professional_id: 'p', service_id: 's1', client_name: 'Cliente', client_whatsapp: '5515999990000', date, start_time: '10:00:00', end_time: '10:30:00', status, payment_method: payment, service: svc }) as never;
const appts = [
  appt('a1', '2026-12-01', 'completed', 'Cartão de crédito'),
  appt('a2', '2026-12-02', 'confirmed', 'Cartão de débito'),
  appt('a3', '2026-12-03', 'completed', 'PIX'),
  appt('a4', '2026-12-04', 'completed', null),
  appt('a5', '2026-12-05', 'cancelled', 'Cartão de crédito'),
  appt('a6', '2026-12-06', 'pending', 'Cartão de crédito'),
  appt('a7', '2026-11-30', 'completed', 'Cartão de crédito'),
];
const sales = [{ id: 'v1', professional_id: 'p', product_id: null, product_name: 'Pomada', quantity: 2, unit_price_cents: 4000, unit_cost_cents: 1500, client_id: null, client_name: null, payment_method: 'Crédito parcelado', date: '2026-12-03', notes: null, created_at: '' }] as never;
const dez = { start: '2026-12-01', end: '2026-12-31' };
const items = pay.paidItems(appts, byId, sales, fees, dez);
check('só entra concluído/confirmado e produto, dentro do período', items.length === 5, items.map(i => i.id));
const sum = pay.paymentSummary(items, fees);
check('recebido = 4 atendimentos + produto', sum.gross === 40000 + 8000, sum);
check('taxas = crédito 349 + débito 199 + parcelado 399', sum.fee === 349 + 199 + 399, sum);
check('sobra = recebido − taxas', sum.net === sum.gross - sum.fee);
check('linha "Não informado" aparece e sem taxa', sum.rows.some(r => r.key === '' && r.feeCents === 0 && r.count === 1));
check('sem taxa cadastrada, nada é descontado', pay.paymentSummary(pay.paidItems(appts, byId, sales, pay.NO_PAYMENT_FEES, dez), pay.NO_PAYMENT_FEES).fee === 0);
const antigo = analytics.byPaymentMethod(appts, byId, { credito: 3.49 }, dez, sales);
check('agrupamento antigo agora usa a chave (crédito recebe a taxa)', antigo.find(p => p.method === 'credito')?.fee === 349, antigo);

section('Editar contato (banco simulado)');
const PROF = 'b2b2b2b2-b2b2-b2b2-b2b2-b2b2b2b2b2b2';
const c = await dbService.createClient({ professional_id: PROF, name: 'Joao Silva', whatsapp: '5515999990001', email: null });
const svcs = await dbService.getServicesByProfessional(PROF);
const mk = async (name: string, date: string) => dbService.createAppointment({
  professional_id: PROF, service_id: svcs[0].id, client_id: c.id, client_name: name, client_whatsapp: '5515999990001', client_email: null,
  date, start_time: '09:00:00', end_time: '09:30:00', status: 'confirmed', notes: null, cancellation_reason: null,
} as never);
const ap1 = await mk('Joao Silva', '2031-01-06');
const ap2 = await mk('Pedro Silva', '2031-01-07'); // filho, mesmo telefone
const res = await dbService.updateClient(PROF, c.id, { name: 'João Silva', whatsapp: '5515988887777', email: 'joao@teste.com', birthday: '1990-05-10', manual_last_visit: '2026-11-20' });
check('salvou', res.ok === true, res);
const after = (await dbService.getClientsByProfessional(PROF)).find(x => x.id === c.id);
check('nome, WhatsApp e e-mail novos', after?.name === 'João Silva' && after?.whatsapp === '5515988887777' && after?.email === 'joao@teste.com', after);
check('aniversário e última visita gravados', after?.birthday === '1990-05-10' && after?.manual_last_visit === '2026-11-20', after);
await dbService.relinkClientAppointments(PROF, { oldWhatsapp: '5515999990001', newWhatsapp: '5515988887777', oldName: 'Joao Silva', newName: 'João Silva' });
const all = await dbService.getAppointmentsByProfessional(PROF);
const r1 = all.find(a => a.id === ap1.id), r2 = all.find(a => a.id === ap2.id);
check('agendamento acompanha o número novo', r1?.client_whatsapp === '5515988887777' && r2?.client_whatsapp === '5515988887777');
check('nome corrigido no agendamento dele', r1?.client_name === 'João Silva');
check('agendamento de outra pessoa no mesmo telefone mantém o nome', r2?.client_name === 'Pedro Silva');
const cleared = await dbService.updateClient(PROF, c.id, { name: 'João Silva', whatsapp: '5515988887777', email: null, birthday: null, manual_last_visit: null });
const after2 = (await dbService.getClientsByProfessional(PROF)).find(x => x.id === c.id);
check('dá para apagar aniversário, e-mail e última visita', cleared.ok && after2?.birthday === null && after2?.email === null && after2?.manual_last_visit === null, after2);

section('Taxas salvas na conta (banco simulado)');
const saved = await dbService.upsertSettings({ professional_id: PROF, payment_fees: fees });
check('taxas voltam como foram salvas', JSON.stringify(pay.sanitizeFees(saved.payment_fees)) === JSON.stringify(fees), saved.payment_fees);
const again = await dbService.getSettingsByProfessional(PROF);
check('taxas persistem na leitura', pay.sanitizeFees(again?.payment_fees).credito === 3.49);

console.log(`\n${passed} ok, ${failed} falharam`);
process.exit(failed ? 1 : 0);
