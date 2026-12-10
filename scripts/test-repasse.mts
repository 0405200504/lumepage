// Testes do REPASSE AO ESPAÇO (migração v55): a porcentagem de cada
// atendimento que fica com o lugar onde a profissional atende.
//
// Roda sem rede e sem .env (banco simulado).
//
// Como rodar:
//   node scripts/test-repasse.mts
//
import { createJiti } from 'jiti';

const ROOT = process.cwd();
const jiti = createJiti(ROOT + '/', { alias: { '@': ROOT }, interopDefault: false });

const rep = await jiti.import('@/lib/repasse') as typeof import('../lib/repasse');
const { indexServices } = await jiti.import('@/lib/finance') as typeof import('../lib/finance');
const { dbService } = await jiti.import('@/lib/supabase/db') as typeof import('../lib/supabase/db');
const { isSupabaseConfigured } = await jiti.import('@/lib/supabase/client') as typeof import('../lib/supabase/client');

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

section('Percentual');
check('"30" → 30', rep.sanitizeRepasse('30') === 30);
check('"30,5" → 30.5', rep.sanitizeRepasse('30,5') === 30.5);
check('vazio → 0', rep.sanitizeRepasse('') === 0);
check('negativo → 0', rep.sanitizeRepasse(-5) === 0);
check('null → 0', rep.sanitizeRepasse(null) === 0);
check('acima do teto → 90', rep.sanitizeRepasse(150) === rep.MAX_REPASSE_PERCENT);
check('texto → 0', rep.sanitizeRepasse('abc') === 0);
check('30% de R$ 100,00 = R$ 30,00', rep.repasseCents(10000, 30) === 3000);
check('0% = nada', rep.repasseCents(10000, 0) === 0);

const svc = { id: 's1', price_cents: 10000, name: 'Corte' } as never;
const byId = indexServices([svc]);
const appt = (id: string, date: string, status: string, location_id: string | null = null) => ({
  id, date, status, location_id, service_id: 's1', service_ids: ['s1'], client_name: `Cliente ${id}`, service: svc,
}) as never;

section('Conta de um lugar só');
const single = { ...rep.NO_REPASSE, accountPercent: 30, accountPlaceName: 'Tatuí' };
const appts = [
  appt('a', '2026-12-01', 'completed'),
  appt('b', '2026-12-02', 'confirmed'),
  appt('c', '2026-12-03', 'cancelled'),
  appt('d', '2026-12-04', 'pending'),
  appt('e', '2026-12-05', 'no_show'),
];
const items = rep.repasseItems(appts, byId, single);
check('só concluído e confirmado entram', items.length === 2, items.map(i => i.id));
check('30% em cada', items.every(i => i.repasseCents === 3000));
const sum = rep.repasseSummary(items);
check('faturado R$ 200,00', sum.gross === 20000);
check('repasse R$ 60,00', sum.repasse === 6000);
check('fica com ela R$ 140,00', sum.keep === 14000);
check('nome do lugar = cidade', sum.rows[0].placeName === 'Tatuí');
check('hasRepasse liga com 30%', rep.hasRepasse(single));
check('hasRepasse desliga com 0%', !rep.hasRepasse(rep.NO_REPASSE));
check('sem repasse: repasse zero', rep.repasseSummary(rep.repasseItems(appts, byId, rep.NO_REPASSE)).repasse === 0);
check('período filtra', rep.repasseItems(appts, byId, single, { start: '2026-12-02', end: '2026-12-31' }).length === 1);

section('Vários locais');
const loc = (id: string, name: string, position: number, repasse_percent: number | null) =>
  ({ id, name, position, repasse_percent, is_active: true, created_at: '2026-01-01', professional_id: 'p', address: null, city: name, state: 'SP', note: null, updated_at: '' }) as never;
const locations = [loc('L1', 'Estúdio próprio', 0, 0), loc('L2', 'Salão da Ana', 1, 30)];
// 2026-12-07 é segunda (Salão da Ana), 2026-12-08 terça (principal, sem location_id no dia).
const rules = [
  { weekday: 1, is_active: true, location_id: 'L2' },
  { weekday: 2, is_active: true, location_id: null },
] as never[];
const multi = { locations, rules, extraDays: [], accountPercent: 50 };
const mItems = rep.repasseItems([
  appt('m1', '2026-12-07', 'completed'),          // segunda → Salão da Ana pelo dia
  appt('m2', '2026-12-08', 'completed'),          // terça → principal
  appt('m3', '2026-12-08', 'completed', 'L2'),    // gravado no Salão da Ana vale mais que o dia
], byId, multi);
const byIdItem = Object.fromEntries(mItems.map(i => [i.id, i]));
check('dia do Salão da Ana → 30%', byIdItem['appt-m1'].percent === 30 && byIdItem['appt-m1'].placeName === 'Salão da Ana');
check('dia do principal → 0%', byIdItem['appt-m2'].percent === 0);
check('local gravado no agendamento vence o do dia', byIdItem['appt-m3'].placeId === 'L2');
check('percentual da conta é ignorado com vários locais', mItems.every(i => i.percent !== 50));
const mSum = rep.repasseSummary(mItems);
check('duas linhas, uma por local', mSum.rows.length === 2);
check('repasse total R$ 60,00', mSum.repasse === 6000);
check('hasRepasse com vários locais', rep.hasRepasse(multi));
check('hasRepasse desliga se nenhum local tem', !rep.hasRepasse({ ...multi, locations: [loc('L1', 'A', 0, 0), loc('L2', 'B', 1, null)] }));

section('Gravação (banco simulado)');
const PROF = 'prof-repasse-teste';
const saved = await dbService.upsertSettings({ professional_id: PROF, repasse_percent: 30 } as never);
check('settings guarda repasse_percent', rep.sanitizeRepasse(saved.repasse_percent) === 30);
const l = await dbService.upsertLocation({ professional_id: PROF, name: 'Salão X', repasse_percent: 25 } as never);
check('local guarda repasse_percent', rep.sanitizeRepasse(l.repasse_percent) === 25);
const l2 = await dbService.upsertLocation({ id: l.id, professional_id: PROF, name: 'Salão X', repasse_percent: 0 } as never);
check('local zera o repasse', rep.sanitizeRepasse(l2.repasse_percent) === 0);

console.log(`\n${passed} ok, ${failed} falharam`);
process.exit(failed ? 1 : 0);
