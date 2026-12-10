// Testes do SALÃO COM EQUIPE (migração v55): regra de acesso, comissão no
// financeiro da profissional e o banco simulado (convites, equipe, papéis).
//
// Roda sem rede e sem .env (banco simulado).
//
// Como rodar:
//   node scripts/test-salao.mts
//
import { createJiti } from 'jiti';

const ROOT = process.cwd();
const jiti = createJiti(ROOT + '/', { alias: { '@': ROOT }, interopDefault: false });

const rules = await jiti.import('@/lib/salon/rules') as typeof import('../lib/salon/rules');
const rep = await jiti.import('@/lib/repasse') as typeof import('../lib/repasse');
const { indexServices } = await jiti.import('@/lib/finance') as typeof import('../lib/finance');
const { dbService } = await jiti.import('@/lib/supabase/db') as typeof import('../lib/supabase/db');
const { isSupabaseConfigured } = await jiti.import('@/lib/supabase/client') as typeof import('../lib/supabase/client');
const slug = await jiti.import('@/lib/site/slug') as typeof import('../lib/site/slug');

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

section('Regra de acesso (falha fechada)');
check('mesmo salão → sim', rules.inSalon('S1', { salon_id: 'S1', deleted_at: null }));
check('outro salão → não', !rules.inSalon('S1', { salon_id: 'S2', deleted_at: null }));
check('gerente sem salão × conta sem salão → NÃO (era a brecha)', !rules.inSalon(null, { salon_id: null, deleted_at: null }));
check('gerente sem salão × conta de salão → não', !rules.inSalon(null, { salon_id: 'S1', deleted_at: null }));
check('salão × conta sem salão → não', !rules.inSalon('S1', { salon_id: null, deleted_at: null }));
check('conta na lixeira → não', !rules.inSalon('S1', { salon_id: 'S1', deleted_at: '2026-12-01' }));
check('conta inexistente → não', !rules.inSalon('S1', null));
check('"salao" é endereço reservado', slug.RESERVED_SLUGS.has('salao'));

section('Comissão do salão no financeiro dela');
const svc = { id: 's1', price_cents: 10000, name: 'Corte' } as never;
const byId = indexServices([svc]);
const appt = (id: string, date: string, location_id: string | null = null) =>
  ({ id, date, status: 'completed', location_id, service_id: 's1', service_ids: ['s1'], client_name: id, service: svc }) as never;
const loc = (id: string, name: string, position: number, repasse_percent: number) =>
  ({ id, name, position, repasse_percent, is_active: true, created_at: '2026-01-01' }) as never;
const base = { locations: [loc('L1', 'Casa', 0, 0), loc('L2', 'Outro', 1, 20)], rules: [], extraDays: [], accountPercent: 50 };
const withSalon = { ...base, salon: { name: 'Studio Bella', percent: 40 } };
const its = rep.repasseItems([appt('a', '2026-12-07'), appt('b', '2026-12-08', 'L2')], byId, withSalon);
check('comissão do salão vale em todos os atendimentos', its.every(i => i.percent === 40 && i.placeName === 'Studio Bella'));
check('40% de R$ 100 = R$ 40', its[0].repasseCents === 4000);
check('ignora locais e percentual da conta', !its.some(i => i.percent === 20 || i.percent === 50));
check('hasRepasse liga com a comissão', rep.hasRepasse(withSalon));
check('comissão 0 → desliga', !rep.hasRepasse({ ...base, salon: { name: 'X', percent: 0 } }));
check('sem salão → volta à regra dos locais', rep.repasseItems([appt('c', '2026-12-08', 'L2')], byId, base)[0].percent === 20);

section('Banco simulado: equipe, papéis e convites');
const salon = await dbService.createSalon('Studio Bella');
await dbService.updateSalon(salon.id, { slug: 'studio-bella', city: 'Tatuí - SP' });
check('acha o salão pelo endereço', (await dbService.getSalonBySlug('studio-bella'))?.id === salon.id);
let dupErr = '';
const other = await dbService.createSalon('Outro');
try { await dbService.updateSalon(other.id, { slug: 'studio-bella' }); } catch (e) { dupErr = (e as Error).message; }
check('endereço repetido é recusado', /outro salão/.test(dupErr), dupErr);

const mk = (id: string, name: string) => dbService.createProfessional({
  id, owner_user_id: null, name, brand_name: name, slug: id, email: `${id}@teste.com`, whatsapp: '5515999990000',
  instagram: null, logo_url: null, profile_image_url: null, primary_color: '#500b18', secondary_color: '#eccbd2',
  address: null, city: null, state: null, description: null, public_bio: null, status: 'active',
} as never);
const a = await mk('prof-teste-a', 'Ana Teste');
const b = await mk('prof-teste-b', 'Bia Teste');
check('tem 2 contas de exemplo sem salão', !!a && !!b);
await dbService.setProfessionalSalon(a.id, salon.id, 30);
check('entrou na equipe com comissão', (await dbService.getProfessionalById(a.id))?.salon_share_percent === 30);
check('equipe lista quem entrou', (await dbService.getProfessionalsBySalon(salon.id)).some(p => p.id === a.id));
check('equipe não lista quem não entrou', !(await dbService.getProfessionalsBySalon(salon.id)).some(p => p.id === b.id));
await dbService.setProfessionalSalonShare(a.id, 45);
check('comissão muda', (await dbService.getProfessionalById(a.id))?.salon_share_percent === 45);
await dbService.setProfessionalSalon(a.id, null);
const left = await dbService.getProfessionalById(a.id);
check('saiu: sem salão e sem comissão', left?.salon_id === null && left?.salon_share_percent === null);

const inv = await dbService.createSalonInvite({ salon_id: salon.id, professional_id: b.id, share_percent: 25, invited_by_name: 'Dona' });
check('convite pendente aparece para ela', (await dbService.getSalonInvites({ professionalId: b.id })).length === 1);
check('convite pendente aparece para o salão', (await dbService.getSalonInvites({ salonId: salon.id })).length === 1);
let dupInv = '';
try { await dbService.createSalonInvite({ salon_id: salon.id, professional_id: b.id, share_percent: null, invited_by_name: null }); } catch (e) { dupInv = (e as Error).message; }
check('não duplica convite pendente', /já tem um convite/.test(dupInv));
const acc = await dbService.respondSalonInvite(inv.id, 'accepted');
check('aceitar responde o convite', acc?.status === 'accepted');
check('convite respondido não vale de novo', (await dbService.respondSalonInvite(inv.id, 'declined')) === null);
check('some da lista de pendentes', (await dbService.getSalonInvites({ professionalId: b.id })).length === 0);

const profile = (await dbService.getProfiles())[0];
await dbService.setProfileSalonRole(profile.id, salon.id, true);
const pr = await dbService.getProfileById(profile.id);
check('vira gerente do salão', !!pr?.is_salon_manager && pr?.salon_id === salon.id);
await dbService.setProfileSalonRole(profile.id, null, false);
const pr2 = await dbService.getProfileById(profile.id);
check('deixa de ser gerente', !pr2?.is_salon_manager && !pr2?.salon_id);
if (profile.professional_id) {
  check('acha o login pela profissional', (await dbService.getProfileByProfessionalId(profile.professional_id))?.id === profile.id);
}

console.log(`\n${passed} ok, ${failed} falharam`);
process.exit(failed ? 1 : 0);
