// Harness de testes de VÁRIOS LOCAIS DE ATENDIMENTO (migração v53).
//
// Roda sem rede e sem .env: sem as variáveis do Supabase o dbService cai no
// banco simulado, então dá para exercitar a regra do dia, a gravação dos locais
// e o texto que vai para as mensagens do jeito que o app faz.
//
// Como rodar:
//   node scripts/test-locais.mts
//
import { createJiti } from 'jiti';

const ROOT = process.cwd();
const jiti = createJiti(ROOT + '/', { alias: { '@': ROOT }, interopDefault: false });

const { dbService } = await jiti.import('@/lib/supabase/db') as typeof import('../lib/supabase/db');
const { isSupabaseConfigured } = await jiti.import('@/lib/supabase/client') as typeof import('../lib/supabase/client');
const places = await jiti.import('@/lib/locations/places') as typeof import('../lib/locations/places');
const dayRule = await jiti.import('@/lib/appointments/day-rule') as typeof import('../lib/appointments/day-rule');
const { fillTemplate } = await jiti.import('@/lib/whatsapp') as typeof import('../lib/whatsapp');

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

const PROF = 'b2b2b2b2-b2b2-b2b2-b2b2-b2b2b2b2b2b2';
const pad = (n: number) => String(n).padStart(2, '0');
const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
function nextWeekday(wd: number, weeksAhead = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  while (d.getDay() !== wd) d.setDate(d.getDate() + 1);
  d.setDate(d.getDate() + weeksAhead * 7);
  return iso(d);
}

// ---------------------------------------------------------------------------
section('Conta de um lugar só: nada muda');
{
  const locs = await dbService.getLocationsByProfessional(PROF);
  check('sem locais cadastrados', locs.length === 0, locs.length);
  check('isMultiPlace = false', !places.isMultiPlace(locs));
  const rules = await dbService.getAvailabilityRulesByProfessional(PROF);
  check('local do dia = null', places.locationIdForDate(nextWeekday(1), rules, [], locs) === null);
  check('página: lista vazia (cai no endereço do cadastro)', places.publicPlaces(locs, rules).length === 0);
  check('{local} = endereço do cadastro',
    places.placeForMessage(null, { address: 'Rua A, 10', city: 'Laranjal Paulista', state: 'SP' }) === 'Rua A, 10 · Laranjal Paulista - SP');
}

// ---------------------------------------------------------------------------
section('Dois locais: Laranjal (seg–qua) e Cerquilho (qui–sáb)');
const laranjal = await dbService.upsertLocation({ professional_id: PROF, name: 'Laranjal Paulista', address: 'Rua XV, 100', city: 'Laranjal Paulista', state: 'SP', position: 0 });
const cerquilho = await dbService.upsertLocation({ professional_id: PROF, name: 'Cerquilho', address: 'Av. Brasil, 55', city: 'Cerquilho', state: 'SP', note: 'Sala 3', position: 1 });
for (const wd of [1, 2, 3, 4, 5, 6]) {
  await dbService.upsertAvailabilityRule({
    professional_id: PROF, weekday: wd, start_time: '09:00:00', end_time: '18:00:00',
    break_start: null, break_end: null, slot_interval_minutes: 30, buffer_minutes: 0, is_active: true,
    location_id: wd >= 4 ? cerquilho.id : laranjal.id,
  });
}
// Domingo fechado.
await dbService.upsertAvailabilityRule({ professional_id: PROF, weekday: 0, start_time: '09:00:00', end_time: '18:00:00', is_active: false, location_id: null });

{
  const locs = await dbService.getLocationsByProfessional(PROF);
  const rules = await dbService.getAvailabilityRulesByProfessional(PROF);
  check('isMultiPlace = true', places.isMultiPlace(locs));
  check('principal = Laranjal (position 0)', places.activeLocations(locs)[0].id === laranjal.id);
  check('segunda → Laranjal', places.locationIdForDate(nextWeekday(1), rules, [], locs) === laranjal.id);
  check('quinta → Cerquilho', places.locationIdForDate(nextWeekday(4), rules, [], locs) === cerquilho.id);
  check('domingo fechado → null', places.locationIdForDate(nextWeekday(0), rules, [], locs) === null);

  const pp = places.publicPlaces(locs, rules);
  check('página: dois locais', pp.length === 2, pp.length);
  check('dias de Laranjal', pp[0].daysLabel === 'segunda, terça e quarta', pp[0].daysLabel);
  check('dias de Cerquilho', pp[1].daysLabel === 'quinta, sexta e sábado', pp[1].daysLabel);
  check('linha do endereço', pp[1].line === 'Av. Brasil, 55 · Cerquilho - SP', pp[1].line);
  check('link do mapa', !!pp[1].mapsUrl && pp[1].mapsUrl.includes('Cerquilho'), pp[1].mapsUrl);
  check('página pública não leva id de profissional', !('professional_id' in pp[0]));

  // Dia sem local escolhido → principal.
  const semLocal = rules.map(r => (r.weekday === 2 ? { ...r, location_id: null } : r));
  check('dia sem local → principal', places.locationIdForDate(nextWeekday(2), semLocal, [], locs) === laranjal.id);
  // Local apagado → principal.
  const apagado = rules.map(r => (r.weekday === 5 ? { ...r, location_id: 'loc_que_nao_existe' } : r));
  check('local apagado → principal', places.locationIdForDate(nextWeekday(5), apagado, [], locs) === laranjal.id);
}

// ---------------------------------------------------------------------------
section('Dia extra num domingo em Cerquilho');
{
  const domingo = nextWeekday(0);
  const extra = await dbService.upsertExtraDay({
    professional_id: PROF, date: domingo, start_time: '10:00:00', end_time: '14:00:00',
    break_start: null, break_end: null, slot_interval_minutes: 30, buffer_minutes: 0, location_id: cerquilho.id,
  });
  check('dia extra guarda o local', extra.location_id === cerquilho.id);
  check('extraDayAsRule leva o local', dayRule.extraDayAsRule(extra).location_id === cerquilho.id);
  const locs = await dbService.getLocationsByProfessional(PROF);
  const rules = await dbService.getAvailabilityRulesByProfessional(PROF);
  const extras = await dbService.getExtraDaysByProfessional(PROF);
  check('domingo extra → Cerquilho', places.locationIdForDate(domingo, rules, extras, locs) === cerquilho.id);
  // Dia extra numa segunda (que é de Laranjal) mudando para Cerquilho só naquela data.
  const segunda = nextWeekday(1, 1);
  await dbService.upsertExtraDay({
    professional_id: PROF, date: segunda, start_time: '09:00:00', end_time: '12:00:00',
    break_start: null, break_end: null, slot_interval_minutes: 30, buffer_minutes: 0, location_id: cerquilho.id,
  });
  const extras2 = await dbService.getExtraDaysByProfessional(PROF);
  check('segunda com dia extra → Cerquilho só nela', places.locationIdForDate(segunda, rules, extras2, locs) === cerquilho.id);
  check('a segunda seguinte continua em Laranjal', places.locationIdForDate(nextWeekday(1, 2), rules, extras2, locs) === laranjal.id);
}

// ---------------------------------------------------------------------------
section('Agendamento guarda o local');
{
  const locs = await dbService.getLocationsByProfessional(PROF);
  const rules = await dbService.getAvailabilityRulesByProfessional(PROF);
  const quinta = nextWeekday(4, 3);
  const services = await dbService.getServicesByProfessional(PROF);
  const appt = await dbService.createAppointment({
    professional_id: PROF, service_id: services[0].id, service_ids: null, client_id: null,
    client_name: 'Teste Locais', client_whatsapp: '15999990000', client_email: null,
    date: quinta, start_time: '10:00:00', end_time: '11:00:00', notes: null, cancellation_reason: null,
    location_id: places.locationIdForDate(quinta, rules, [], locs),
  });
  check('agendamento de quinta grava Cerquilho', appt.location_id === cerquilho.id, appt.location_id);
  check('placeOfAppointment usa o gravado', places.placeOfAppointment(appt, rules, [], locs)?.id === cerquilho.id);
  // Ela muda a quinta para Laranjal depois: o agendamento já marcado não muda de cidade.
  const mudou = rules.map(r => (r.weekday === 4 ? { ...r, location_id: laranjal.id } : r));
  check('trocar a semana não move o agendamento', places.placeOfAppointment(appt, mudou, [], locs)?.id === cerquilho.id);
  // Agendamento antigo (sem local gravado) usa o local do dia.
  check('agendamento sem local usa o do dia', places.placeOfAppointment({ date: quinta, location_id: null }, rules, [], locs)?.id === cerquilho.id);

  const msg = fillTemplate('Te espero {data} às {horario} em {local}.', {
    data: '10/12', horario: '10:00',
    local: places.placeForMessage(places.placeOfAppointment(appt, rules, [], locs)),
  });
  // O nome do local já aparece no endereço (a cidade): não repete.
  check('{local} na mensagem', msg === 'Te espero 10/12 às 10:00 em Av. Brasil, 55 · Cerquilho - SP.', msg);
  check('{local} com nome de clínica leva o nome',
    places.placeForMessage({ name: 'Clínica Bem Viver', address: 'Rua 1, 2', city: 'Tatuí', state: 'SP' }) === 'Clínica Bem Viver — Rua 1, 2 · Tatuí - SP');
}

// ---------------------------------------------------------------------------
section('Variável {local}');
{
  check('sem local e sem variável própria some', fillTemplate('Em {local}.', {}) === 'Em .');
  check('variável própria {local} antiga continua valendo sem endereço', fillTemplate('Em {local}.', {}, { local: 'Studio X' }) === 'Em Studio X.');
  check('com endereço, o local do dia vence', fillTemplate('Em {local}.', { local: 'Cerquilho' }, { local: 'Studio X' }) === 'Em Cerquilho.');
  check('dias: um só', places.weekdaysLabel([4]) === 'quinta');
  check('dias: dois', places.weekdaysLabel([6, 1]) === 'segunda e sábado');
  check('dias: domingo por último', places.weekdaysLabel([0, 1, 2]) === 'segunda, terça e domingo');
}

// ---------------------------------------------------------------------------
section('Remover um local');
{
  await dbService.deleteLocation(cerquilho.id, PROF);
  const locs = await dbService.getLocationsByProfessional(PROF);
  const rules = await dbService.getAvailabilityRulesByProfessional(PROF);
  check('sobrou um local → conta de um lugar só', !places.isMultiPlace(locs));
  check('dias de Cerquilho voltam para o principal (location_id null)', rules.filter(r => r.weekday >= 4).every(r => r.location_id == null));
  await dbService.deleteLocation(laranjal.id, PROF);
}

console.log(`\n${passed} ok, ${failed} falharam`);
process.exit(failed ? 1 : 0);
