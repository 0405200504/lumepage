// Harness de testes do PREÇO POR LOCAL (migração v60):
//   - a regra (lib/locations/prices.ts): preço próprio do local ou o padrão;
//   - onde ela é usada: faturamento, soma do agendamento, ranking de serviços,
//     página pública ("a partir de"), local de um dia sem regra;
//   - o que grava (lib/locations/price-ops.ts): a tabela "Preços por local";
//   - a gravação que tolera coluna de migração pendente.
//
// Roda sem rede e sem .env: sem as variáveis do Supabase o dbService cai no
// banco simulado (lib/supabase/mockDb.ts).
//
// Como rodar:
//   node scripts/test-precos-local.mts
//
import { createJiti } from 'jiti';

const ROOT = process.cwd();
const jiti = createJiti(ROOT + '/', { alias: { '@': ROOT }, interopDefault: false });

const { dbService } = await jiti.import('@/lib/supabase/db') as typeof import('../lib/supabase/db');
const { isSupabaseConfigured } = await jiti.import('@/lib/supabase/client') as typeof import('../lib/supabase/client');
const prices = await jiti.import('@/lib/locations/prices') as typeof import('../lib/locations/prices');
const ops = await jiti.import('@/lib/locations/price-ops') as typeof import('../lib/locations/price-ops');
const places = await jiti.import('@/lib/locations/places') as typeof import('../lib/locations/places');
const svc = await jiti.import('@/lib/appointments/services') as typeof import('../lib/appointments/services');
const finance = await jiti.import('@/lib/finance') as typeof import('../lib/finance');
const analytics = await jiti.import('@/lib/analytics') as typeof import('../lib/analytics');
const pub = await jiti.import('@/lib/site/publicService') as typeof import('../lib/site/publicService');
const tolerant = await jiti.import('@/lib/supabase/tolerant-write') as typeof import('../lib/supabase/tolerant-write');
type Service = import('../types/database').Service;
type Appointment = import('../types/database').Appointment;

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
function nextWeekday(wd: number): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  while (d.getDay() !== wd) d.setDate(d.getDate() + 1);
  return iso(d);
}

const service = (over: Partial<Service> = {}): Service => ({
  id: 's1', professional_id: PROF, name: 'Design', description: null, duration_minutes: 30, price_cents: 8000,
  is_active: true, client_visible: true, created_at: '', updated_at: '', ...over,
});

// ---------------------------------------------------------------------------
section('REGRA · preço próprio do local, senão o padrão');
{
  const s = service({ location_prices: { tiete: 10000, boituva: 0 } });
  check('local com preço próprio', prices.priceAt(s, 'tiete') === 10000);
  check('local sem preço próprio: padrão', prices.priceAt(s, 'cerquilho') === 8000);
  check('sem local (um lugar só, ou marcado antes dos locais): padrão', prices.priceAt(s, null) === 8000 && prices.priceAt(s) === 8000);
  check('preço próprio de R$ 0 é respeitado', prices.priceAt(s, 'boituva') === 0 && prices.ownPriceAt(s, 'boituva') === 0);
  check('serviço sem tabela por local: padrão em qualquer lugar', prices.priceAt(service(), 'tiete') === 8000 && prices.priceAt(service({ location_prices: null }), 'tiete') === 8000);
  const sujo = service({ location_prices: { a: -5, b: Number.NaN, c: '120' as unknown as number, d: Infinity } });
  check('valor inválido no banco não vira preço', ['a', 'b', 'c', 'd'].every(id => prices.priceAt(sujo, id) === 8000));
  check('ownPriceAt: null onde vale o padrão', prices.ownPriceAt(s, 'cerquilho') === null && prices.ownPriceAt(s, null) === null);

  const b = service({ id: 's2', price_cents: 5000, location_prices: { tiete: 4000 } });
  check('soma num local', prices.sumPriceAt([s, b], 'tiete') === 14000 && prices.sumPriceAt([s, b], 'cerquilho') === 13000 && prices.sumPriceAt([s, b]) === 13000);
  check('sumPriceCents aceita o local', svc.sumPriceCents([s, b], 'tiete') === 14000 && svc.sumPriceCents([s, b]) === 13000);
}

// ---------------------------------------------------------------------------
section('REGRA · "a partir de" (menor e maior entre os locais)');
{
  const s = service({ location_prices: { tiete: 10000 } });
  const r = prices.priceSpread(s, ['cerquilho', 'tiete']);
  check('menor 80, maior 100, muda', r.min === 8000 && r.max === 10000 && r.varies, r);
  check('mesmo preço nos dois locais: não muda', !prices.priceSpread(service(), ['cerquilho', 'tiete']).varies);
  check('conta de um lugar só: o padrão', prices.priceSpread(s, []).min === 8000 && !prices.priceSpread(s, []).varies);
  check('preço próprio mais BARATO também entra no "a partir de"', prices.priceSpread(service({ location_prices: { tiete: 6000 } }), ['cerquilho', 'tiete']).min === 6000);
  check('local fora da lista não conta', !prices.priceSpread(s, ['cerquilho', 'boituva']).varies);

  // Um sobe e o outro desce na mesma medida: cada serviço muda, o total não.
  const a = service({ id: 'a', price_cents: 8000, location_prices: { tiete: 9000 } });
  const b = service({ id: 'b', price_cents: 5000, location_prices: { tiete: 4000 } });
  check('total igual nos dois locais: não diz "a partir de"', !prices.totalSpread([a, b], ['cerquilho', 'tiete']).varies);
  const t = prices.totalSpread([a, s], ['cerquilho', 'tiete']);
  check('total: 160 em Cerquilho, 190 em Tietê', t.min === 16000 && t.max === 19000 && t.varies, t);
  check('anyOwnPrice', prices.anyOwnPrice([service(), s], ['tiete']) && !prices.anyOwnPrice([service(), s], ['cerquilho']));
}

// ---------------------------------------------------------------------------
section('REGRA · o que pode ser gravado');
{
  const clean = prices.cleanLocationPrices({ tiete: 10000, de_outra: 5000, cerquilho: '90.4', boituva: null, x: -1, y: 'abc', z: '' }, ['tiete', 'cerquilho', 'boituva', 'x', 'y', 'z']);
  check('só locais dela e só valores válidos', JSON.stringify(clean) === JSON.stringify({ tiete: 10000, cerquilho: 90 }), clean);
  check('nada válido vira null', prices.cleanLocationPrices({ de_outra: 1 }, ['tiete']) === null && prices.cleanLocationPrices({}, ['tiete']) === null);
  check('entrada que não é mapa vira null', prices.cleanLocationPrices([1, 2], ['0', '1']) === null && prices.cleanLocationPrices('x', ['tiete']) === null && prices.cleanLocationPrices(null, ['tiete']) === null);
  check('preço absurdo é recusado', prices.cleanLocationPrices({ tiete: 999_999_999 }, ['tiete']) === null);
  check('preço igual ao padrão continua guardado (é escolha dela)', JSON.stringify(prices.cleanLocationPrices({ tiete: 8000 }, ['tiete'])) === '{"tiete":8000}');

  check('withLocationPrice: põe', JSON.stringify(prices.withLocationPrice(null, 'tiete', 10000)) === '{"tiete":10000}');
  check('withLocationPrice: troca sem mexer nos outros', JSON.stringify(prices.withLocationPrice({ a: 1, tiete: 5 }, 'tiete', 7)) === '{"a":1,"tiete":7}');
  check('withLocationPrice: tira; vazio vira null', prices.withLocationPrice({ tiete: 5 }, 'tiete', null) === null && JSON.stringify(prices.withLocationPrice({ a: 1, tiete: 5 }, 'tiete', null)) === '{"a":1}');
  const orig = { tiete: 5 };
  prices.withLocationPrice(orig, 'tiete', 9);
  check('withLocationPrice não altera o mapa original', orig.tiete === 5);

  check('ajuste +10%: 80 → 88', prices.adjustedPrice(8000, 10) === 8800);
  check('ajuste +10%: 75 → 83 (arredonda para o real cheio)', prices.adjustedPrice(7500, 10) === 8300, prices.adjustedPrice(7500, 10));
  check('ajuste −10%: 80 → 72', prices.adjustedPrice(8000, -10) === 7200);
  check('ajuste +12,5%: 120 → 135', prices.adjustedPrice(12000, 12.5) === 13500);
  check('ajuste nunca fica negativo', prices.adjustedPrice(8000, -150) === 0);
}

// ---------------------------------------------------------------------------
section('FATURAMENTO · o atendimento vale o preço do local dele');
{
  const design = service({ id: 'design', price_cents: 8000, location_prices: { tiete: 10000 } });
  const lash = service({ id: 'lash', name: 'Lash', price_cents: 15000, location_prices: { tiete: 18000 } });
  const byId = finance.indexServices([design, lash]);
  const appt = (over: Partial<Appointment>): Appointment => ({
    id: 'a1', professional_id: PROF, service_id: 'design', service_ids: null, client_id: null, client_name: 'Bia',
    client_whatsapp: '', client_email: null, date: '2026-12-20', start_time: '09:00:00', end_time: '09:30:00',
    status: 'completed', notes: null, cancellation_reason: null, created_at: '', updated_at: '', ...over,
  } as Appointment);

  check('em Tietê: R$ 100', finance.appointmentRevenueCents(appt({ location_id: 'tiete' }), byId) === 10000);
  check('em Cerquilho (sem preço próprio): R$ 80', finance.appointmentRevenueCents(appt({ location_id: 'cerquilho' }), byId) === 8000);
  check('sem local gravado: R$ 80', finance.appointmentRevenueCents(appt({ location_id: null }), byId) === 8000 && finance.appointmentRevenueCents(appt({}), byId) === 8000);
  check('dois serviços em Tietê: 100 + 180', finance.appointmentRevenueCents(appt({ location_id: 'tiete', service_ids: ['design', 'lash'] }), byId) === 28000);
  check('serviço embutido no agendamento (sem índice)', finance.appointmentRevenueCents(appt({ location_id: 'tiete', service: design })) === 10000);
  check('serviços embutidos (multi, sem índice)', finance.appointmentRevenueCents(appt({ location_id: 'tiete', service_ids: ['design', 'lash'], services: [design, lash] })) === 28000);
  check('serviço que não existe mais: zero, sem quebrar', finance.appointmentRevenueCents(appt({ service_id: 'sumiu', location_id: 'tiete' }), byId) === 0);
  check('receita de um serviço dentro do atendimento', finance.serviceRevenueInAppointment(lash, { location_id: 'tiete' }) === 18000 && finance.serviceRevenueInAppointment(undefined, { location_id: 'tiete' }) === 0);

  const list = [
    appt({ id: '1', location_id: 'tiete', service_ids: ['design', 'lash'] }),
    appt({ id: '2', location_id: 'cerquilho' }),
    appt({ id: '3', location_id: null, status: 'confirmed' }),
    appt({ id: '4', location_id: 'tiete', status: 'cancelled' }),
  ];
  check('faturamento de serviços soma cada um no seu local', finance.serviceRevenueCents(list, undefined, undefined, byId) === 28000 + 8000 + 8000, finance.serviceRevenueCents(list, undefined, undefined, byId));
  const stats = analytics.serviceStats(list, [design, lash], byId, { start: '2026-12-01', end: '2026-12-31' });
  const d = stats.find(r => r.id === 'design')!;
  const l = stats.find(r => r.id === 'lash')!;
  check('ranking de serviços: Design 3 vezes, R$ 260', d.count === 3 && d.revenue === 26000, d);
  check('ranking de serviços: Lash 1 vez, R$ 180', l.count === 1 && l.revenue === 18000, l);
}

// ---------------------------------------------------------------------------
section('PÁGINA PÚBLICA · "a partir de" e nada de tabela exposta');
{
  const s = service({ location_prices: { tiete: 6000, boituva: 9000 } });
  const one = pub.toPublicService(s);
  check('um lugar só: preço padrão, sem "a partir de"', one.priceCents === 8000 && one.priceFrom === undefined, one);
  const two = pub.toPublicService(s, ['cerquilho', 'tiete']);
  check('dois locais: o menor preço, marcado', two.priceCents === 6000 && two.priceFrom === true, two);
  check('a tabela por local não vai para a página', !('location_prices' in two) && !JSON.stringify(two).includes('9000'), two);
  const same = pub.toPublicService(service(), ['cerquilho', 'tiete']);
  check('preço igual nos locais: sem "a partir de"', same.priceCents === 8000 && same.priceFrom === undefined);
  const list = pub.toPublicServices([s, service({ id: 'x', is_active: false }), service({ id: 'y', client_visible: false })], ['cerquilho', 'tiete']);
  check('só serviço ativo e visível entra', list.length === 1 && list[0].priceFrom === true);
}

// ---------------------------------------------------------------------------
section('GRAVAÇÃO TOLERANTE · coluna de migração pendente');
{
  const OPT = ['cost_cents', 'location_prices'] as const;
  const fake = (missing: string[], named = true) => {
    const calls: Record<string, unknown>[] = [];
    const run = async (row: Record<string, unknown>) => {
      calls.push(row);
      const hit = missing.find(c => c in row);
      if (hit) return { data: null, error: { code: 'PGRST204', message: named ? `Could not find the '${hit}' column of 'services' in the schema cache` : 'schema cache' } };
      return { data: { ...row, id: 'novo' }, error: null };
    };
    return { calls, run };
  };
  const row = { name: 'Design', price_cents: 8000, cost_cents: 500, location_prices: { tiete: 1 } };

  let f = fake([]);
  let out = await tolerant.writeTolerant<Record<string, unknown>>(row, OPT, f.run);
  check('banco em dia: grava tudo, numa tentativa', f.calls.length === 1 && 'location_prices' in out && 'cost_cents' in out);

  f = fake(['cost_cents']);
  out = await tolerant.writeTolerant<Record<string, unknown>>(row, OPT, f.run);
  check('falta o custo (produção hoje): repete sem ele e mantém o resto', f.calls.length === 2 && !('cost_cents' in out) && 'location_prices' in out && out.name === 'Design', out);

  f = fake(['cost_cents', 'location_prices']);
  out = await tolerant.writeTolerant<Record<string, unknown>>(row, OPT, f.run);
  check('faltam as duas: grava só o que o banco tem', f.calls.length === 3 && !('cost_cents' in out) && !('location_prices' in out) && out.price_cents === 8000, f.calls.length);

  f = fake(['location_prices'], false);
  out = await tolerant.writeTolerant<Record<string, unknown>>(row, OPT, f.run);
  check('banco não diz qual coluna faltou: tira as opcionais de uma vez', f.calls.length === 2 && !('cost_cents' in out) && !('location_prices' in out));

  check('a linha original não é alterada', 'cost_cents' in row && 'location_prices' in row);

  let thrown: unknown = null;
  try { await tolerant.writeTolerant(row, OPT, async () => ({ data: null, error: { code: '23505', message: 'duplicate key' } })); } catch (e) { thrown = e; }
  check('outro erro sobe como veio', (thrown as { code?: string })?.code === '23505');

  thrown = null;
  try { await tolerant.writeTolerant({ name: 'x' }, OPT, async () => ({ data: null, error: { code: '42703', message: 'column "nome" does not exist' } })); } catch (e) { thrown = e; }
  check('coluna obrigatória que falta não é engolida', (thrown as { code?: string })?.code === '42703');

  let n = 0;
  thrown = null;
  try { await tolerant.writeTolerant(row, OPT, async () => { n++; return { data: null, error: { code: '42703', message: 'column does not exist' } }; }); } catch (e) { thrown = e; }
  check('não fica tentando para sempre', !!thrown && n === 2, n);

  check('reconhece os dois jeitos de o banco dizer "coluna não existe"',
    tolerant.isMissingColumnError({ code: '42703' }) && tolerant.isMissingColumnError({ code: 'PGRST204' })
    && tolerant.isMissingColumnError({ message: 'column services.cost_cents does not exist' })
    && !tolerant.isMissingColumnError({ code: '23505', message: 'duplicate' }) && !tolerant.isMissingColumnError(null));
}

// ===========================================================================
// A partir daqui: banco simulado, com a conta da Amanda atendendo em dois lugares.
// ===========================================================================
section('CONTA DE UM LUGAR SÓ · nada muda');
{
  const res = await ops.saveLocationPrices(PROF, [{ serviceId: 'qualquer', prices: { x: 1000 } }]);
  check('sem locais cadastrados: a tabela por local não grava', res.success === false, res);
  check('sem mudança: nada a fazer', (await ops.saveLocationPrices(PROF, [])).success === true);
  check('local do dia: null', places.bookingLocationId(nextWeekday(1), await dbService.getAvailabilityRulesByProfessional(PROF), [], []) === null);
}

const cerquilho = await dbService.upsertLocation({ professional_id: PROF, name: 'Cerquilho', address: 'Av. Brasil, 55', city: 'Cerquilho', state: 'SP', position: 0 });
const tiete = await dbService.upsertLocation({ professional_id: PROF, name: 'Tietê', address: 'Rua do Comércio, 12', city: 'Tietê', state: 'SP', position: 1 });
const alheio = await dbService.upsertLocation({ professional_id: OTHER, name: 'De outra conta', position: 0 });
for (const wd of [1, 2, 3, 4, 5]) {
  await dbService.upsertAvailabilityRule({
    professional_id: PROF, weekday: wd, start_time: '09:00:00', end_time: '18:00:00',
    break_start: null, break_end: null, slot_interval_minutes: 30, buffer_minutes: 0, is_active: true,
    location_id: wd >= 4 ? tiete.id : cerquilho.id,
  });
}
await dbService.upsertAvailabilityRule({ professional_id: PROF, weekday: 6, start_time: '09:00:00', end_time: '13:00:00', is_active: false, location_id: null });
await dbService.upsertAvailabilityRule({ professional_id: PROF, weekday: 0, start_time: '09:00:00', end_time: '13:00:00', is_active: false, location_id: null });

const mine = await dbService.getServicesByProfessional(PROF);
const [sA, sB] = mine;
const foreign = await dbService.createService({
  professional_id: OTHER, name: 'Serviço de outra conta', description: null, duration_minutes: 30, price_cents: 5000, is_active: true, client_visible: true,
});

// ---------------------------------------------------------------------------
section('LOCAL DO DIA · o que o agendamento grava');
{
  const locs = await dbService.getLocationsByProfessional(PROF);
  const rules = await dbService.getAvailabilityRulesByProfessional(PROF);
  check('segunda é Cerquilho', places.bookingLocationId(nextWeekday(1), rules, [], locs) === cerquilho.id);
  check('quinta é Tietê', places.bookingLocationId(nextWeekday(4), rules, [], locs) === tiete.id);
  check('sábado (não atende): encaixe fica no local principal', places.bookingLocationId(nextWeekday(6), rules, [], locs) === cerquilho.id);
  check('locationIdForDate continua dizendo "não atende" (calendário público)', places.locationIdForDate(nextWeekday(6), rules, [], locs) === null);
}

// ---------------------------------------------------------------------------
section('TABELA "PREÇOS POR LOCAL" · gravar');
{
  check('a conta tem pelo menos dois serviços para o teste', !!sA && !!sB, mine.length);
  const up = sA.price_cents + 2000;
  let res = await ops.saveLocationPrices(PROF, [
    { serviceId: sA.id, prices: { [tiete.id]: up } },
    { serviceId: sB.id, prices: { [tiete.id]: sB.price_cents + 1000, [cerquilho.id]: null } },
  ]);
  check('salvou os dois serviços', res.success && res.saved === 2, res);
  let now = await dbService.getServicesByProfessional(PROF);
  const a1 = now.find(s => s.id === sA.id)!;
  check('Tietê com preço próprio, Cerquilho no padrão', prices.priceAt(a1, tiete.id) === up && prices.priceAt(a1, cerquilho.id) === sA.price_cents, a1.location_prices);
  check('o preço padrão não foi tocado', a1.price_cents === sA.price_cents);

  res = await ops.saveLocationPrices(PROF, [{ serviceId: sA.id, prices: { [tiete.id]: up } }]);
  check('salvar o mesmo valor de novo não grava nada', res.success && res.saved === 0, res);

  res = await ops.saveLocationPrices(PROF, [{ serviceId: sA.id, prices: { [cerquilho.id]: sA.price_cents - 500 } }]);
  now = await dbService.getServicesByProfessional(PROF);
  const a2 = now.find(s => s.id === sA.id)!;
  check('mexer num local não apaga o outro', prices.priceAt(a2, tiete.id) === up && prices.priceAt(a2, cerquilho.id) === sA.price_cents - 500, a2.location_prices);

  res = await ops.saveLocationPrices(PROF, [{ serviceId: sA.id, prices: { [cerquilho.id]: null } }]);
  now = await dbService.getServicesByProfessional(PROF);
  check('voltar um local ao padrão', prices.ownPriceAt(now.find(s => s.id === sA.id)!, cerquilho.id) === null && prices.priceAt(now.find(s => s.id === sA.id)!, tiete.id) === up);

  res = await ops.saveLocationPrices(PROF, [{ serviceId: sA.id, prices: { [alheio.id]: 100, 'inventado': 200 } }]);
  now = await dbService.getServicesByProfessional(PROF);
  check('local de outra conta é ignorado', res.success && res.saved === 0 && !(alheio.id in (now.find(s => s.id === sA.id)!.location_prices || {})));

  res = await ops.saveLocationPrices(PROF, [{ serviceId: foreign.id, prices: { [tiete.id]: 100 } }]);
  const stillForeign = (await dbService.getServicesByProfessional(OTHER)).find(s => s.id === foreign.id)!;
  check('serviço de outra conta é ignorado', res.success && res.saved === 0 && !stillForeign.location_prices, stillForeign.location_prices);

  res = await ops.saveLocationPrices(PROF, [{ serviceId: sB.id, prices: { [tiete.id]: null } }]);
  now = await dbService.getServicesByProfessional(PROF);
  check('tirar o último preço próprio: o serviço volta a ter um preço só', now.find(s => s.id === sB.id)!.location_prices === null);

  const own = await ops.ownLocationPrices(PROF, { [tiete.id]: 12345, [alheio.id]: 1, lixo: 5 });
  check('criar/editar serviço: só locais dela entram', JSON.stringify(own) === JSON.stringify({ [tiete.id]: 12345 }), own);
  check('sem mapa: null', (await ops.ownLocationPrices(PROF, null)) === null && (await ops.ownLocationPrices(PROF, undefined)) === null);
}

// ---------------------------------------------------------------------------
section('PONTA A PONTA · agendamento em cada local');
{
  const svcNow = (await dbService.getServicesByProfessional(PROF)).find(s => s.id === sA.id)!;
  const up = sA.price_cents + 2000;
  const make = async (date: string, locationId: string | null | undefined) => dbService.createAppointment({
    professional_id: PROF, service_id: sA.id, service_ids: null, client_id: null, client_name: 'Cliente Teste',
    client_whatsapp: '5511999990000', client_email: null, date, start_time: '10:00:00', end_time: '10:30:00',
    notes: null, cancellation_reason: null, payment_method: null,
    ...(locationId !== undefined ? { location_id: locationId } : {}),
  });
  const locs = await dbService.getLocationsByProfessional(PROF);
  const rules = await dbService.getAvailabilityRulesByProfessional(PROF);
  const seg = nextWeekday(1), qui = nextWeekday(4);
  const emCerquilho = await make(seg, places.bookingLocationId(seg, rules, [], locs));
  const emTiete = await make(qui, places.bookingLocationId(qui, rules, [], locs));
  const antigo = await make(qui, undefined);
  const byId = finance.indexServices(await dbService.getServicesByProfessional(PROF));

  check('segunda (Cerquilho): preço padrão', finance.appointmentRevenueCents(emCerquilho, byId) === sA.price_cents, finance.appointmentRevenueCents(emCerquilho, byId));
  check('quinta (Tietê): preço de Tietê', finance.appointmentRevenueCents(emTiete, byId) === up, finance.appointmentRevenueCents(emTiete, byId));
  check('marcado antes dos locais (sem local gravado): preço padrão, mesmo numa quinta', finance.appointmentRevenueCents(antigo, byId) === sA.price_cents);
  check('{preco} das mensagens: soma no local do atendimento', svc.sumPriceCents(svc.resolveAppointmentServices(emTiete, [svcNow]), emTiete.location_id) === up);

  // Ela muda o preço de Tietê: quem ainda não foi atendido passa a valer o novo (como já é com o preço padrão).
  await ops.saveLocationPrices(PROF, [{ serviceId: sA.id, prices: { [tiete.id]: up + 1000 } }]);
  const byId2 = finance.indexServices(await dbService.getServicesByProfessional(PROF));
  check('mudou a tabela de Tietê: o atendimento de lá acompanha', finance.appointmentRevenueCents(emTiete, byId2) === up + 1000);
  check('e o de Cerquilho não', finance.appointmentRevenueCents(emCerquilho, byId2) === sA.price_cents);

  const pubList = pub.toPublicServices(await dbService.getServicesByProfessional(PROF), places.publicPlaces(locs, rules).map(p => p.id));
  const pA = pubList.find(s => s.id === sA.id)!;
  check('página pública: "a partir de" o menor dos dois locais', pA.priceFrom === true && pA.priceCents === sA.price_cents, pA);
}

console.log(`\n${passed} ok, ${failed} falharam`);
process.exit(failed ? 1 : 0);
