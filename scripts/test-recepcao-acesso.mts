// Harness de testes da RECEPÇÃO SEPARADA (migração v63):
//   - as chaves: pedir a confirmação de presença (Mensagens automáticas) e o
//     botão "Chegou" (Configurações) deixam de ser uma chave só;
//   - o link da tela da recepção: assinatura, versão, desligar e trocar;
//   - o que a tela da recepção enxerga (nada de valor, pagamento ou observação);
//   - o que ela faz: chegada, confirmação, agendar, remarcar, cancelar, buscar
//     cliente — sempre dentro da própria conta e só em horário livre.
//
// Roda sem rede e sem .env: sem as variáveis do Supabase o dbService cai no
// banco simulado (lib/supabase/mockDb.ts).
//
// Como rodar:
//   node scripts/test-recepcao-acesso.mts
//
import { createJiti } from 'jiti';

process.env.SESSION_SECRET = 'segredo-de-teste-da-recepcao-0123456789';
process.env.NEXT_PUBLIC_APP_URL = 'https://app.exemplo.test/';

const ROOT = process.cwd();
const jiti = createJiti(ROOT + '/', { alias: { '@': ROOT }, interopDefault: false });

const { dbService } = await jiti.import('@/lib/supabase/db') as typeof import('../lib/supabase/db');
const { isSupabaseConfigured } = await jiti.import('@/lib/supabase/client') as typeof import('../lib/supabase/client');
const keys = await jiti.import('@/lib/appointments/reception-settings') as typeof import('../lib/appointments/reception-settings');
const access = await jiti.import('@/lib/reception/access') as typeof import('../lib/reception/access');
const desk = await jiti.import('@/lib/reception/desk') as typeof import('../lib/reception/desk');
const slots = await jiti.import('@/lib/appointments/slots') as typeof import('../lib/appointments/slots');
const presenceToken = await jiti.import('@/lib/appointments/presence-token') as typeof import('../lib/appointments/presence-token');
const presence = await jiti.import('@/lib/appointments/presence') as typeof import('../lib/appointments/presence');
const button = await jiti.import('@/lib/appointments/presence-button') as typeof import('../lib/appointments/presence-button');
const pushMessages = await jiti.import('@/lib/push/messages') as typeof import('../lib/push/messages');
type PushPayload = import('../lib/push/messages').PushPayload;
type Setting = import('../types/database').Setting;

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
const OUTRA = 'c3c3c3c3-c3c3-4c3c-8c3c-c3c3c3c3c3c3'; // outra conta (não existe no banco)
const SOBRANCELHA = 'e5e5e5e5-e5e5-e5e5-e5e5-e5e5e5e5e5e5'; // 45 min, R$ 80
const MASSAGEM = 'f6f6f6f6-f6f6-f6f6-f6f6-f6f6f6f6f6f6'; // 60 min, R$ 120

// Um "agora" fixo: terça-feira, 12/01/2027, 10:10 em São Paulo (13:10 UTC).
// Longe dos agendamentos de exemplo do banco simulado, que ficam perto de hoje.
const NOW = new Date('2027-01-12T13:10:00Z');
const HOJE = '2027-01-12'; // terça: 09–18h, almoço 12–13h, de 30 em 30 min
const AMANHA = '2027-01-13'; // quarta
const DOMINGO = '2027-01-17'; // sem expediente
const ONTEM = '2027-01-11';

const pushes: PushPayload[] = [];
const push = async (_professionalId: string, payload: PushPayload) => { pushes.push(payload); return 1; };

const mock = (globalThis as unknown as { __mockDb: { professionals: Array<Record<string, unknown>>; clients: Array<Record<string, unknown>> } }).__mockDb;
const setKeys = (patch: Partial<Setting>) => dbService.upsertSettings({ professional_id: PROF, ...patch });

/* ───────────────────────────────────────────────────────────────────────── */
section('1. As chaves: pedido de confirmação e "Chegou" são coisas separadas');
{
  const f = keys.receptionFlags;
  const vazio = f(null);
  check('sem configurações: tudo desligado', !vazio.ask && !vazio.button && !vazio.reschedule && !vazio.arrival && !vazio.marks && !vazio.access);

  // Antes da migração v63 a coluna reception_arrival não existe: vale a chave antiga.
  const antigo = f({ reception_enabled: true });
  check('sem a coluna nova, quem tinha a recepção ligada continua com o "Chegou"', antigo.arrival === true && antigo.ask === true);
  const antigoOff = f({ reception_enabled: false });
  check('sem a coluna nova, recepção desligada = sem "Chegou"', antigoOff.arrival === false && antigoOff.marks === false);

  const soPedido = f({ reception_enabled: true, reception_arrival: false });
  check('só o pedido: lembrete pede, sem botão "Chegou"', soPedido.ask && !soPedido.arrival && soPedido.marks);
  const soChegou = f({ reception_enabled: false, reception_arrival: true });
  check('só o "Chegou": lembrete não pede nada', !soChegou.ask && soChegou.arrival && soChegou.marks);
  check('só o "Chegou": sem botão nem reagendar no lembrete', !soChegou.button && !soChegou.reschedule);

  const comBotao = f({ reception_enabled: true, reception_button: true, reception_reschedule: true, reception_arrival: false });
  check('pedido com botões e reagendar', comBotao.button && comBotao.reschedule);
  const botaoSemPedido = f({ reception_enabled: false, reception_button: true, reception_reschedule: true });
  check('botão ligado com o pedido desligado não vale', !botaoSemPedido.button && !botaoSemPedido.reschedule);
  check('reagendar: só `false` desliga', f({ reception_enabled: true }).reschedule === true && f({ reception_enabled: true, reception_reschedule: false }).reschedule === false);

  check('tela da recepção: precisa do "Chegou" ligado', f({ reception_arrival: false, reception_access: true }).access === false);
  check('tela da recepção: ligada com o "Chegou"', f({ reception_arrival: true, reception_access: true }).access === true);
  check('tela da recepção: sem a coluna, desligada', f({ reception_enabled: true }).access === false);
}

section('2. A escolha da tela de Mensagens automáticas vira as três chaves de sempre');
{
  check('modo: desligado', keys.presenceAskMode(null) === 'off' && keys.presenceAskMode({ reception_enabled: false, reception_button: true }) === 'off');
  check('modo: link', keys.presenceAskMode({ reception_enabled: true, reception_button: false }) === 'link');
  check('modo: botões', keys.presenceAskMode({ reception_enabled: true, reception_button: true }) === 'buttons');
  check('reagendar na tela: marcado por padrão', keys.presenceAskReschedule(null) === true && keys.presenceAskReschedule({ reception_reschedule: false }) === false);

  const off = keys.presenceAskPatch('off', true);
  check('"Não pedir" desliga só o pedido (o jeito fica guardado)', JSON.stringify(off) === JSON.stringify({ reception_enabled: false }));
  const link = keys.presenceAskPatch('link', false);
  check('"Com link"', link.reception_enabled === true && link.reception_button === false && link.reception_reschedule === false);
  const botoes = keys.presenceAskPatch('buttons', true);
  check('"Com botões"', botoes.reception_enabled === true && botoes.reception_button === true && botoes.reception_reschedule === true);
  check('nenhuma escolha mexe no "Chegou" nem no link da recepção',
    [off, link, botoes].every(p => !('reception_arrival' in p) && !('reception_access' in p) && !('reception_access_version' in p)));
  check('valor inválido não é modo', !keys.isPresenceAskMode('sim') && !keys.isPresenceAskMode(undefined) && keys.isPresenceAskMode('buttons'));

  // Ida e volta: gravar a escolha e ler de novo dá a mesma escolha.
  for (const mode of keys.PRESENCE_ASK_MODES) {
    for (const reschedule of [true, false]) {
      await setKeys({ reception_enabled: false, reception_button: false, reception_reschedule: true });
      const saved = await setKeys(keys.presenceAskPatch(mode, reschedule));
      const ok = keys.presenceAskMode(saved) === mode && (mode === 'off' || keys.presenceAskReschedule(saved) === reschedule);
      check(`ida e volta: ${mode}${mode === 'off' ? '' : reschedule ? ' + reagendar' : ' sem reagendar'}`, ok, saved);
    }
  }
}

section('3. O lembrete continua saindo igual (o envio lê as mesmas chaves)');
{
  const appt = { id: 'a0a0a0a0-0000-4000-8000-000000000001', status: 'confirmed' as const, date: AMANHA, client_confirmed_at: null, arrived_at: null };
  const texto = 'Olá, Ana! Lembrete: amanhã você tem Corte às 14:00.';
  const sentText: string[] = [];
  const sentMenu: Array<{ text: string; choices: string[] }> = [];
  const send = (receptionOn: boolean, buttonOn: boolean, rescheduleOn: boolean) => button.sendPresenceReminder({
    text: texto, appointment: appt, todayISO: HOJE, receptionOn, buttonOn, rescheduleOn,
    sendText: async (m: string) => { sentText.push(m); return true; },
    sendMenu: async (m: string, choices: string[]) => { sentMenu.push({ text: m, choices }); return true; },
  });

  const semPedido = keys.receptionFlags({ reception_enabled: false, reception_arrival: true, reception_button: true });
  await send(semPedido.ask, semPedido.button, semPedido.reschedule);
  check('só o "Chegou" ligado: o lembrete sai com o texto puro, sem link', sentText.at(-1) === texto, sentText.at(-1));

  const link = keys.receptionFlags({ reception_enabled: true, reception_button: false, reception_arrival: false });
  await send(link.ask, link.button, link.reschedule);
  const url = presenceToken.presenceUrl(appt.id)!;
  check('pedido com link: texto + a linha do link, numa mensagem só', sentText.at(-1) === presence.withPresenceLink(texto, url) && sentMenu.length === 0);

  const botoes = keys.receptionFlags({ reception_enabled: true, reception_button: true, reception_reschedule: true, reception_arrival: false });
  await send(botoes.ask, botoes.button, botoes.reschedule);
  check('pedido com botões: uma mensagem com os dois botões', sentMenu.length === 1 && sentMenu[0].choices.length === 2
    && sentMenu[0].text === presence.withPresenceButton(texto, url, { reschedule: true }), sentMenu[0]);

  const umBotao = keys.receptionFlags({ reception_enabled: true, reception_button: true, reception_reschedule: false });
  await send(umBotao.ask, umBotao.button, umBotao.reschedule);
  check('botões sem reagendar: um botão só', sentMenu.length === 2 && sentMenu[1].choices.length === 1);
  check('em nenhum caso saíram duas mensagens para o mesmo lembrete', sentText.length + sentMenu.length === 4);
}

section('4. Horários livres: a antecedência mínima só some para quem pede');
{
  const padrao = await slots.getAvailableSlots(PROF, AMANHA, 45);
  const equipe = await slots.getAvailableSlots(PROF, AMANHA, 45, { ignoreNotice: true });
  check('dia futuro: com ou sem a opção, a lista é a mesma', JSON.stringify(padrao) === JSON.stringify(equipe) && padrao.length > 0, padrao.length);
  check('dia sem expediente: lista vazia', (await slots.getAvailableSlots(PROF, DOMINGO, 45, { ignoreNotice: true })).length === 0);
  const semOpcao = await slots.getAvailableSlots(PROF, AMANHA, 45, {});
  check('opções vazias = comportamento de sempre', JSON.stringify(semOpcao) === JSON.stringify(padrao));
}

/* ───────────────────────────────────────────────────────────────────────── */
section('5. O link da tela da recepção');
{
  const t1 = access.receptionAccessToken(PROF, 1)!;
  const t2 = access.receptionAccessToken(PROF, 2)!;
  check('o link existe e só tem letras, números, "-", "_" e "."', /^[A-Za-z0-9_.-]+$/.test(t1), t1);
  check('lê de volta a conta e a versão', JSON.stringify(access.readReceptionAccessToken(t1)) === JSON.stringify({ professionalId: PROF, version: 1 }));
  check('cada versão tem um link diferente', t1 !== t2 && access.readReceptionAccessToken(t2)?.version === 2);
  check('cada conta tem um link diferente', access.receptionAccessToken(OUTRA, 1) !== t1);
  check('o mesmo link sempre (o painel remonta para mostrar)', access.receptionAccessToken(PROF, 1) === t1);
  check('id em maiúsculas dá o mesmo link', access.receptionAccessToken(PROF.toUpperCase(), 1) === t1);

  const trocado = t1.slice(0, -1) + (t1.endsWith('A') ? 'B' : 'A');
  check('uma letra trocada na assinatura: recusado', access.readReceptionAccessToken(trocado) === null);
  const [idPart, , sig] = t1.split('.');
  check('versão trocada com a assinatura antiga: recusado', access.readReceptionAccessToken(`${idPart}.2.${sig}`) === null);
  check('versão escrita de outro jeito ("01"): recusado', access.readReceptionAccessToken(`${idPart}.01.${sig}`) === null);
  const outraConta = access.receptionAccessToken(OUTRA, 1)!.split('.')[0];
  check('conta trocada com a assinatura antiga: recusado', access.readReceptionAccessToken(`${outraConta}.1.${sig}`) === null);
  check('lixo: recusado', [null, undefined, '', 'abc', 'a.b', 'a.b.c.d', 'x'.repeat(400)].every(v => access.readReceptionAccessToken(v as string) === null));

  // O link de confirmação de presença NÃO serve como link da recepção — nem o contrário.
  const presenca = presenceToken.presenceToken(PROF)!;
  check('link de confirmação de presença não abre a recepção', access.readReceptionAccessToken(presenca) === null
    && access.readReceptionAccessToken(`${presenca.split('.')[0]}.1.${presenca.split('.')[1]}`) === null);
  check('link da recepção não confirma presença', presenceToken.readPresenceToken(t1) === null
    && presenceToken.readPresenceToken(`${idPart}.${sig}`) === null);

  check('endereço completo', access.receptionAccessUrl(PROF, 1) === `https://app.exemplo.test/recepcao/${t1}`);
  check('versão da conta: 1 enquanto não há coluna ou valor', access.accessVersionOf(null) === 1 && access.accessVersionOf({}) === 1 && access.accessVersionOf({ reception_access_version: 7 }) === 7);
  check('versão inválida não vira link', access.receptionAccessToken(PROF, 0) === null && access.receptionAccessToken(PROF, 1.5) === null);

  const guardado = process.env.SESSION_SECRET;
  delete process.env.SESSION_SECRET;
  check('sem o segredo do servidor: não há link nem leitura', access.receptionAccessToken(PROF, 1) === null && access.readReceptionAccessToken(t1) === null);
  process.env.SESSION_SECRET = 'outro-segredo-do-servidor-0123456789';
  check('com outro segredo, o link antigo não vale', access.readReceptionAccessToken(t1) === null);
  process.env.SESSION_SECRET = guardado;
}

section('6. Quem entra: ligar, desligar e trocar o link');
{
  await setKeys({ reception_enabled: false, reception_arrival: false, reception_access: false, reception_access_version: 1 });
  const link1 = access.receptionAccessToken(PROF, 1)!;

  check('nasce fechado: o link certo não entra', JSON.stringify(await desk.resolveDeskAccess(link1)) === JSON.stringify({ ok: false, reason: 'off' }));
  check('link que não existe', JSON.stringify(await desk.resolveDeskAccess('nao-e-um-link')) === JSON.stringify({ ok: false, reason: 'invalid' }));
  check('link de conta que não existe', (await desk.resolveDeskAccess(access.receptionAccessToken(OUTRA, 1))).ok === false);
  check('o que não é texto não entra', (await desk.resolveDeskAccess(undefined)).ok === false && (await desk.resolveDeskAccess({ token: link1 })).ok === false);

  const estadoFechado = desk.deskAccessState(PROF, await dbService.getSettingsByProfessional(PROF));
  check('painel, com o acesso desligado: não mostra link', estadoFechado.enabled === false && estadoFechado.url === null);

  const ligou = await desk.setDeskAccess(PROF, true);
  check('ligar devolve o link para copiar', ligou.success === true && ligou.enabled === true && ligou.url === `https://app.exemplo.test/recepcao/${link1}`, ligou);
  const depois = await dbService.getSettingsByProfessional(PROF);
  check('ligar a tela liga também o "Chegou"', depois?.reception_arrival === true && depois?.reception_access === true);
  check('ligar a tela NÃO liga o pedido de confirmação no lembrete', depois?.reception_enabled === false);

  const entrou = await desk.resolveDeskAccess(link1);
  check('agora o link entra, e na conta certa', entrou.ok === true && entrou.professionalId === PROF);

  await setKeys({ reception_arrival: false });
  check('"Chegou" desligado: a tela da recepção para de abrir', (await desk.resolveDeskAccess(link1)).ok === false);
  await setKeys({ reception_arrival: true });

  const trocou = await desk.rotateDeskAccess(PROF);
  const link2 = access.receptionAccessToken(PROF, 2)!;
  check('trocar o link devolve o novo', trocou.success === true && trocou.url === `https://app.exemplo.test/recepcao/${link2}`, trocou);
  check('o link antigo para de entrar na hora', JSON.stringify(await desk.resolveDeskAccess(link1)) === JSON.stringify({ ok: false, reason: 'off' }));
  check('o link novo entra', (await desk.resolveDeskAccess(link2)).ok === true);
  check('um link "do futuro" (versão 3) não entra', (await desk.resolveDeskAccess(access.receptionAccessToken(PROF, 3))).ok === false);

  mock.professionals[0].status = 'paused';
  check('conta pausada: a recepção também não entra', (await desk.resolveDeskAccess(link2)).ok === false);
  mock.professionals[0].status = 'active';
  mock.professionals[0].deleted_at = new Date().toISOString();
  check('conta na lixeira: link não encontrado', JSON.stringify(await desk.resolveDeskAccess(link2)) === JSON.stringify({ ok: false, reason: 'invalid' }));
  delete mock.professionals[0].deleted_at;

  const desligou = await desk.setDeskAccess(PROF, false);
  check('desligar: o link para de entrar', desligou.success === true && desligou.enabled === false && desligou.url === null
    && (await desk.resolveDeskAccess(link2)).ok === false);
  check('desligar a tela não desliga o "Chegou"', (await dbService.getSettingsByProfessional(PROF))?.reception_arrival === true);
  await desk.setDeskAccess(PROF, true);
  check('religar: volta o MESMO link (versão 2), não o antigo', (await desk.resolveDeskAccess(link2)).ok === true && (await desk.resolveDeskAccess(link1)).ok === false);

  // A chave do "Chegou" em Configurações.
  const semChegou = await desk.setDeskArrival(PROF, false);
  const s1 = await dbService.getSettingsByProfessional(PROF);
  check('desligar o "Chegou" desliga junto a tela da recepção', semChegou.success === true && semChegou.enabled === false
    && s1?.reception_arrival === false && s1?.reception_access === false && (await desk.resolveDeskAccess(link2)).ok === false);
  const comChegou = await desk.setDeskArrival(PROF, true);
  const s2 = await dbService.getSettingsByProfessional(PROF);
  check('religar o "Chegou" NÃO reabre o link sozinho', comChegou.success === true && s2?.reception_arrival === true
    && s2?.reception_access === false && (await desk.resolveDeskAccess(link2)).ok === false);
  check('a chave do "Chegou" não mexe no pedido de confirmação do lembrete', s1?.reception_enabled === false && s2?.reception_enabled === false);
  await setKeys({ reception_enabled: true, reception_button: true, reception_reschedule: true });
  await desk.setDeskArrival(PROF, false);
  await desk.setDeskAccess(PROF, true);
  await desk.rotateDeskAccess(PROF);
  const s3 = await dbService.getSettingsByProfessional(PROF);
  check('nem ligar, desligar ou trocar o link mexe no pedido de confirmação', s3?.reception_enabled === true && s3?.reception_button === true && s3?.reception_reschedule === true, s3);
  await setKeys({ reception_enabled: false, reception_button: false });
  check('a tela da recepção segue aberta para o resto dos testes', (await desk.resolveDeskAccess(access.receptionAccessToken(PROF, 3))).ok === true);
}

/* ───────────────────────────────────────────────────────────────────────── */
section('7. O que a tela da recepção enxerga');
let idConfirmado = '';
let idPendente = '';
{
  const a = await dbService.createAppointment({
    professional_id: PROF, service_id: SOBRANCELHA, client_id: null, client_name: '  João  Silva ', client_whatsapp: '5515999990001',
    client_email: 'joao@exemplo.test', date: HOJE, start_time: '14:00:00', end_time: '14:45:00',
    notes: 'Alergia a henna. Deve R$ 50 da última vez.', cancellation_reason: null, payment_method: 'Pix',
  });
  await dbService.updateAppointmentStatus(a.id, 'confirmed');
  idConfirmado = a.id;
  const b = await dbService.createAppointment({
    professional_id: PROF, service_id: MASSAGEM, service_ids: [MASSAGEM, SOBRANCELHA], client_id: null, client_name: 'Maria Souza',
    client_whatsapp: '5515999990002', client_email: null, date: HOJE, start_time: '09:00:00', end_time: '10:45:00',
    notes: null, cancellation_reason: null, payment_method: null,
  });
  idPendente = b.id;
  const c = await dbService.createAppointment({
    professional_id: PROF, service_id: SOBRANCELHA, client_id: null, client_name: 'Cancelado Teste', client_whatsapp: '5515999990003',
    client_email: null, date: HOJE, start_time: '16:00:00', end_time: '16:45:00', notes: null, cancellation_reason: null, payment_method: null,
  });
  await dbService.updateAppointmentStatus(c.id, 'cancelled', 'teste');

  const dia = await desk.deskDay(PROF, HOJE);
  check('o dia vem em ordem de horário, sem o cancelado', dia.length === 2 && dia[0].start === '09:00' && dia[1].start === '14:00', dia.map(d => d.start));
  const campos = Object.keys(dia[1]).sort().join(',');
  check('cada horário leva só os campos da recepção',
    campos === 'arrived,clientConfirmed,clientName,clientWhatsapp,date,end,id,place,services,start,status', campos);
  const cru = JSON.stringify(dia);
  check('nada de valor, pagamento, observação ou e-mail', !/price|cents|8000|12000|Pix|payment|Alergia|notes|R\$|joao@|email/i.test(cru), cru);
  check('nome limpo e WhatsApp só com números', dia[1].clientName === 'João  Silva'.replace(/\s+/g, ' ') || dia[1].clientName === 'João  Silva', dia[1].clientName);
  check('WhatsApp só com números', dia[1].clientWhatsapp === '5515999990001');
  check('vários serviços no mesmo horário', dia[0].services === 'Massagem Modeladora + Design de Sobrancelhas', dia[0].services);
  check('situação de cada um', dia[0].status === 'pending' && dia[1].status === 'confirmed' && !dia[1].arrived && !dia[1].clientConfirmed);
  check('conta de um lugar só: sem local', dia[0].place === null);
  check('outro dia: vazio', (await desk.deskDay(PROF, AMANHA)).length === 0);
  check('dia de outra conta: vazio', (await desk.deskDay(OUTRA, HOJE)).length === 0);
  check('data inválida: vazio', (await desk.deskDay(PROF, '2027-13-45')).length === 0 && (await desk.deskDay(PROF, 'hoje')).length === 0);

  const servicos = await desk.deskServices(PROF);
  check('serviços para agendar: nome e duração, sem preço',
    servicos.length === 3 && servicos.every(s => Object.keys(s).sort().join(',') === 'id,minutes,name'), servicos);
  check('expediente: terça sim, domingo não', await desk.deskWorksOn(PROF, HOJE) === true && await desk.deskWorksOn(PROF, DOMINGO) === false);
}

section('8. Chegada e confirmação pela tela da recepção');
{
  pushes.length = 0;
  const chegou = await desk.deskSetArrived(PROF, idConfirmado, true, { push, now: NOW });
  check('marca a chegada e avisa o celular', chegou.success === true && chegou.appointment.arrived === true && chegou.notified === 1 && pushes.length === 1, chegou);
  check('o aviso diz quem chegou, sem valor', pushes[0]?.title === 'João Silva chegou' && !/R\$|80/.test(pushes[0].body), pushes[0]);
  const deNovo = await desk.deskSetArrived(PROF, idConfirmado, true, { push, now: NOW });
  check('marcar de novo não repete o aviso', deNovo.success === true && pushes.length === 1);
  const desfez = await desk.deskSetArrived(PROF, idConfirmado, false, { push, now: NOW });
  check('desfazer', desfez.success === true && desfez.appointment.arrived === false && pushes.length === 1);

  const pendente = await desk.deskSetArrived(PROF, idPendente, true, { push, now: NOW });
  check('horário pendente não recebe chegada', pendente.success === false);

  const futuro = await dbService.createAppointment({
    professional_id: PROF, service_id: SOBRANCELHA, client_id: null, client_name: 'Futuro Teste', client_whatsapp: '5515999990004',
    client_email: null, date: AMANHA, start_time: '10:00:00', end_time: '10:45:00', notes: null, cancellation_reason: null, payment_method: null,
  });
  await dbService.updateAppointmentStatus(futuro.id, 'confirmed');
  const cedo = await desk.deskSetArrived(PROF, futuro.id, true, { push, now: NOW });
  check('a chegada só se marca no dia do atendimento', cedo.success === false && pushes.length === 1, cedo);

  check('horário de outra conta: não encontrado', (await desk.deskSetArrived(OUTRA, idConfirmado, true, { push, now: NOW })).success === false);
  check('id que não é texto: não encontrado', (await desk.deskSetArrived(PROF, { id: idConfirmado }, true, { push, now: NOW })).success === false);

  // Aceitar um pedido pendente (conta com confirmação manual).
  check('confirmar horário de outra conta: não encontrado', (await desk.deskConfirm(OUTRA, idPendente)).success === false);
  const aceito = await desk.deskConfirm(PROF, idPendente);
  check('confirmar um pendente: passa a Confirmado', aceito.success === true && aceito.appointment.status === 'confirmed'
    && (await dbService.getAppointmentById(idPendente))?.status === 'confirmed', aceito);
  check('confirmar de novo: nada muda e não dá erro', (await desk.deskConfirm(PROF, idPendente)).success === true);
  check('confirmar não avisa o celular nem manda nada', pushes.length === 1);
  const finalizado = await dbService.createAppointment({
    professional_id: PROF, service_id: SOBRANCELHA, client_id: null, client_name: 'Finalizado Teste', client_whatsapp: '5515999990005',
    client_email: null, date: ONTEM, start_time: '10:00:00', end_time: '10:45:00', notes: null, cancellation_reason: null, payment_method: null,
  });
  await dbService.updateAppointmentStatus(finalizado.id, 'completed');
  check('finalizado não volta a Confirmado pela recepção', (await desk.deskConfirm(PROF, finalizado.id)).success === false
    && (await dbService.getAppointmentById(finalizado.id))?.status === 'completed');

  const confirmou = await desk.deskSetClientConfirmed(PROF, idConfirmado, true);
  check('marca "Cliente confirmou"', confirmou.success === true && confirmou.appointment.clientConfirmed === true);
  const desconfirmou = await desk.deskSetClientConfirmed(PROF, idConfirmado, false);
  check('desfaz "Cliente confirmou"', desconfirmou.success === true && desconfirmou.appointment.clientConfirmed === false);
  check('"Cliente confirmou" em outra conta: não encontrado', (await desk.deskSetClientConfirmed(OUTRA, idConfirmado, true)).success === false);
}

/* ───────────────────────────────────────────────────────────────────────── */
section('9. Horários livres da recepção');
{
  const hoje = await desk.deskFreeTimes(PROF, HOJE, 45, { now: NOW });
  check('hoje: só de agora em diante (10:10 → a partir das 10:30)', hoje.length > 0 && hoje[0] >= '10:30' && hoje.every(t => t >= '10:10'), hoje);
  check('hoje: o horário ocupado (14:00) e a folga depois dele não aparecem', !hoje.includes('14:00') && !hoje.includes('14:30'), hoje);
  check('hoje: nada no almoço', !hoje.includes('12:00') && !hoje.includes('12:30'));
  const amanha = await desk.deskFreeTimes(PROF, AMANHA, 45, { now: NOW });
  check('amanhã: o dia inteiro, menos o que está ocupado (10:00)', amanha[0] === '09:00' && !amanha.includes('10:00'), amanha);
  check('ontem: nada', (await desk.deskFreeTimes(PROF, ONTEM, 45, { now: NOW })).length === 0);
  check('domingo sem expediente: nada', (await desk.deskFreeTimes(PROF, DOMINGO, 45, { now: NOW })).length === 0);
  check('longe demais (mais de um ano): nada', (await desk.deskFreeTimes(PROF, '2028-06-01', 45, { now: NOW })).length === 0);
  check('duração absurda: nada', (await desk.deskFreeTimes(PROF, AMANHA, 0, { now: NOW })).length === 0 && (await desk.deskFreeTimes(PROF, AMANHA, 99999, { now: NOW })).length === 0);

  const porServico = await desk.deskFreeTimesForServices(PROF, AMANHA, [SOBRANCELHA, MASSAGEM], { now: NOW });
  check('por serviços: soma as durações', porServico.success === true && porServico.minutes === 105);
  check('serviço de outra conta ou inexistente: recusa', (await desk.deskFreeTimesForServices(PROF, AMANHA, ['nao-existe'], { now: NOW })).success === false
    && (await desk.deskFreeTimesForServices(OUTRA, AMANHA, [SOBRANCELHA], { now: NOW })).success === false);
  check('sem serviço: recusa', (await desk.deskFreeTimesForServices(PROF, AMANHA, [], { now: NOW })).success === false
    && (await desk.deskFreeTimesForServices(PROF, AMANHA, 'x', { now: NOW })).success === false);
}

section('10. Agendar pela tela da recepção');
let idNovo = '';
{
  pushes.length = 0;
  const base = { serviceIds: [SOBRANCELHA], clientName: 'Carla Dias', clientWhatsapp: '(15) 99999-0010', date: AMANHA, startTime: '15:00' };
  const res = await desk.deskBook(PROF, base, { push, now: NOW });
  check('agenda em horário livre', res.success === true, res);
  if (res.success) {
    idNovo = res.appointment.id;
    const gravado = await dbService.getAppointmentById(idNovo);
    check('entra CONFIRMADO, na conta certa', gravado?.status === 'confirmed' && gravado?.professional_id === PROF, gravado?.status);
    check('horário e duração do serviço', gravado?.start_time === '15:00:00' && gravado?.end_time === '15:45:00', [gravado?.start_time, gravado?.end_time]);
    check('WhatsApp gravado com DDI', gravado?.client_whatsapp === '5515999990010', gravado?.client_whatsapp);
    check('sem observação, sem forma de pagamento', gravado?.notes === null && (gravado?.payment_method ?? null) === null);
    check('a tela recebe o horário novo, sem valor', res.appointment.start === '15:00' && res.appointment.services === 'Design de Sobrancelhas'
      && !/price|cents|8000/i.test(JSON.stringify(res.appointment)));
  }
  check('o celular recebe o aviso de sempre, sem valor', pushes.length === 1 && pushes[0].title === 'Novo agendamento!'
    && pushes[0].body === 'Carla Dias, Design de Sobrancelhas, 13/01/2027 às 15h', pushes[0]);

  const repetido = await desk.deskBook(PROF, base, { push, now: NOW });
  check('o mesmo horário de novo: recusa', repetido.success === false && pushes.length === 1, repetido);
  const colado = await desk.deskBook(PROF, { ...base, startTime: '15:30' }, { push, now: NOW });
  check('em cima de outro atendimento: recusa', colado.success === false);
  const foraDaGrade = await desk.deskBook(PROF, { ...base, startTime: '15:07' }, { push, now: NOW });
  check('horário fora da grade: recusa', foraDaGrade.success === false);
  check('almoço: recusa', (await desk.deskBook(PROF, { ...base, startTime: '12:00' }, { push, now: NOW })).success === false);
  check('domingo: recusa', (await desk.deskBook(PROF, { ...base, date: DOMINGO, startTime: '10:00' }, { push, now: NOW })).success === false);
  check('ontem: recusa', (await desk.deskBook(PROF, { ...base, date: ONTEM, startTime: '15:00' }, { push, now: NOW })).success === false);
  check('hoje, em horário que já passou (09:30): recusa', (await desk.deskBook(PROF, { ...base, date: HOJE, startTime: '09:30' }, { push, now: NOW })).success === false);

  check('sem nome: recusa', (await desk.deskBook(PROF, { ...base, clientName: ' ', startTime: '16:30' }, { push, now: NOW })).success === false);
  check('telefone curto: recusa', (await desk.deskBook(PROF, { ...base, clientWhatsapp: '9999', startTime: '16:30' }, { push, now: NOW })).success === false);
  check('sem serviço: recusa', (await desk.deskBook(PROF, { ...base, serviceIds: [], startTime: '16:30' }, { push, now: NOW })).success === false);
  check('serviço que não existe: recusa', (await desk.deskBook(PROF, { ...base, serviceIds: ['nao-existe'], startTime: '16:30' }, { push, now: NOW })).success === false);
  check('data torta: recusa', (await desk.deskBook(PROF, { ...base, date: '13/01/2027', startTime: '16:30' }, { push, now: NOW })).success === false);
  check('hora torta: recusa', (await desk.deskBook(PROF, { ...base, startTime: '25:00' }, { push, now: NOW })).success === false);
  check('link de uma conta não agenda com serviço de outra', (await desk.deskBook(OUTRA, { ...base, startTime: '16:30' }, { push, now: NOW })).success === false);
  check('nenhuma recusa avisou o celular nem gravou', pushes.length === 1 && (await desk.deskDay(PROF, AMANHA)).length === 2);

  const dois = await desk.deskBook(PROF, { ...base, clientName: 'Duda Reis', clientWhatsapp: '15999990011', serviceIds: [MASSAGEM, SOBRANCELHA], startTime: '16:00' }, { push, now: NOW });
  check('dois serviços: um horário só, com a soma das durações', dois.success === true && dois.appointment.end === '17:45' && dois.appointment.services === 'Massagem Modeladora + Design de Sobrancelhas', dois);
}

section('11. Remarcar pela tela da recepção');
{
  pushes.length = 0;
  await dbService.setAppointmentPresence(idNovo, PROF, { client_confirmed_at: new Date().toISOString() });

  const livres = await desk.deskFreeTimesForAppointment(PROF, idNovo, AMANHA, { now: NOW });
  check('ao remarcar, o próprio horário não conta como ocupado', livres.success === true && livres.times.includes('15:00') && livres.minutes === 45, livres);
  check('horários livres para remarcar: só da própria conta', (await desk.deskFreeTimesForAppointment(OUTRA, idNovo, AMANHA, { now: NOW })).success === false);

  const mesmo = await desk.deskReschedule(PROF, idNovo, AMANHA, '15:00', { push, now: NOW });
  check('o mesmo dia e hora: não muda nada', mesmo.success === false && pushes.length === 0);
  const ocupado = await desk.deskReschedule(PROF, idNovo, AMANHA, '10:00', { push, now: NOW });
  check('para horário ocupado: recusa', ocupado.success === false);

  const meiaHora = await desk.deskReschedule(PROF, idNovo, AMANHA, '14:30', { push, now: NOW });
  check('meia hora antes, por cima do próprio horário: remarca', meiaHora.success === true && meiaHora.appointment.start === '14:30' && meiaHora.appointment.end === '15:15', meiaHora);
  check('remarcar limpa o "Cliente confirmou" (ele confirmou o horário antigo)', meiaHora.success === true && meiaHora.appointment.clientConfirmed === false);
  check('avisa o celular: de quando para quando, sem valor', pushes.length === 1 && pushes[0].title === 'A recepção remarcou um horário'
    && pushes[0].body === 'Carla Dias, Design de Sobrancelhas: de 13/01/2027 às 15h para 13/01/2027 às 14h30.', pushes[0]);

  const outroDia = await desk.deskReschedule(PROF, idNovo, '2027-01-14', '09:00', { push, now: NOW });
  check('para outro dia', outroDia.success === true && outroDia.appointment.date === '2027-01-14' && outroDia.appointment.start === '09:00');
  check('continua confirmado', (await dbService.getAppointmentById(idNovo))?.status === 'confirmed');
  check('para o passado: recusa', (await desk.deskReschedule(PROF, idNovo, ONTEM, '09:00', { push, now: NOW })).success === false);
  check('de outra conta: não encontrado', (await desk.deskReschedule(OUTRA, idNovo, AMANHA, '11:00', { push, now: NOW })).success === false);
  check('recusas não avisam', pushes.length === 2);
}

section('12. Cancelar pela tela da recepção');
{
  pushes.length = 0;
  check('de outra conta: não encontrado', (await desk.deskCancel(OUTRA, idNovo, 'x', { push })).success === false);
  const res = await desk.deskCancel(PROF, idNovo, '  o cliente   avisou que não vem  ', { push });
  const gravado = await dbService.getAppointmentById(idNovo);
  check('cancela e guarda quem cancelou e o motivo', res.success === true && gravado?.status === 'cancelled'
    && gravado?.cancellation_reason === 'Cancelado pela recepção: o cliente avisou que não vem', gravado?.cancellation_reason);
  check('avisa o celular, sem valor', pushes.length === 1 && pushes[0].title === 'A recepção cancelou um horário'
    && pushes[0].body === 'Carla Dias, Design de Sobrancelhas, 14/01/2027 às 9h. Motivo: o cliente avisou que não vem. A vaga voltou para a agenda.', pushes[0]);
  check('a vaga volta para a agenda', (await desk.deskFreeTimes(PROF, '2027-01-14', 45, { now: NOW })).includes('09:00'));
  check('some da lista do dia', (await desk.deskDay(PROF, '2027-01-14')).length === 0);
  check('cancelar de novo: não está mais ativo', (await desk.deskCancel(PROF, idNovo, '', { push })).success === false && pushes.length === 1);
  check('remarcar um cancelado: recusa', (await desk.deskReschedule(PROF, idNovo, AMANHA, '11:00', { push, now: NOW })).success === false);

  const semMotivo = await desk.deskBook(PROF, { serviceIds: [SOBRANCELHA], clientName: 'Sem Motivo', clientWhatsapp: '15999990012', date: '2027-01-15', startTime: '09:00' }, { push, now: NOW });
  if (semMotivo.success) {
    await desk.deskCancel(PROF, semMotivo.appointment.id, undefined, { push });
    check('sem motivo: fica só quem cancelou', (await dbService.getAppointmentById(semMotivo.appointment.id))?.cancellation_reason === 'Cancelado pela recepção');
  } else check('sem motivo: fica só quem cancelou', false, semMotivo);
}

section('13. Achar um cliente pelo nome ou pelo número');
{
  mock.clients.push(
    { id: 'cli-1', professional_id: PROF, name: 'Fernanda Érica Lima', whatsapp: '5515988887777', email: 'fe@exemplo.test', notes: 'ficha privada', total_appointments: 3, last_appointment_at: null, created_at: '' },
    { id: 'cli-2', professional_id: PROF, name: 'Fernando Alves', whatsapp: '5515977776666', email: null, total_appointments: 1, last_appointment_at: null, created_at: '' },
    { id: 'cli-3', professional_id: OUTRA, name: 'Fernanda de Outra Conta', whatsapp: '5511900001111', email: null, total_appointments: 1, last_appointment_at: null, created_at: '' },
    { id: 'cli-4', professional_id: PROF, name: 'Fernanda Apagada', whatsapp: '5515966665555', email: null, total_appointments: 1, last_appointment_at: null, created_at: '', deleted_at: '2026-01-01' },
    ...Array.from({ length: 9 }, (_, i) => ({ id: `cli-m${i}`, professional_id: PROF, name: `Marcela ${i}`, whatsapp: `55159000000${i}0`, email: null, total_appointments: 0, last_appointment_at: null, created_at: '' })),
  );
  const fer = await desk.deskSearchClients(PROF, 'fern');
  check('acha pelo começo do nome, sem a outra conta e sem a lixeira', fer.length === 2 && fer.every(c => c.name.startsWith('Fern')), fer);
  check('cada sugestão leva só nome e WhatsApp', fer.every(c => Object.keys(c).sort().join(',') === 'name,whatsapp') && !/ficha|exemplo\.test/.test(JSON.stringify(fer)));
  check('sem acento também acha', (await desk.deskSearchClients(PROF, 'erica')).length === 1);
  // A Juliana do banco simulado tem 11988888888: o pedaço "98888" serve para as duas.
  const porNumero = await desk.deskSearchClients(PROF, '(15) 98888-7777');
  check('pelo número, com ou sem máscara', porNumero.length === 1 && porNumero[0].name === 'Fernanda Érica Lima', porNumero);
  check('pelo pedaço do número: todas que têm o pedaço', (await desk.deskSearchClients(PROF, '98888')).length === 2);
  check('duas letras: nada', (await desk.deskSearchClients(PROF, 'fe')).length === 0);
  check('três números: nada', (await desk.deskSearchClients(PROF, '988')).length === 0);
  check('vazio, espaço ou coisa que não é texto: nada', (await desk.deskSearchClients(PROF, '')).length === 0
    && (await desk.deskSearchClients(PROF, '   ')).length === 0 && (await desk.deskSearchClients(PROF, null)).length === 0);
  check('no máximo 6 por busca', (await desk.deskSearchClients(PROF, 'marcela')).length === 6);
  check('outra conta não acha os clientes desta', (await desk.deskSearchClients(OUTRA, 'fernando')).length === 0);
}

section('14. Os avisos novos');
{
  const cancel = pushMessages.deskCancelledPush({ appointmentId: 'x1', clientName: ' Ana   Paula ', serviceNames: ['Corte', ' Barba '], date: '2027-02-03', startTime: '14:00' });
  check('cancelamento sem motivo', cancel.title === 'A recepção cancelou um horário' && cancel.body === 'Ana Paula, Corte + Barba, 03/02/2027 às 14h. A vaga voltou para a agenda.', cancel);
  check('abre a agenda no dia', cancel.url === '/dashboard/agenda?data=2027-02-03' && cancel.tag === 'recepcao-cancelou-x1');
  const move = pushMessages.deskRescheduledPush({ appointmentId: 'x2', clientName: 'Ana', serviceNames: ['Corte'], fromDate: '2027-02-03', fromTime: '14:00', toDate: '2027-02-05', toTime: '09:30' });
  check('remarcação', move.body === 'Ana, Corte: de 03/02/2027 às 14h para 05/02/2027 às 9h30.' && move.url === '/dashboard/agenda?data=2027-02-05', move);
}

section('Botões da Agenda e da lista: "Chegou" com chave própria');
{
  const rows = await jiti.import('@/lib/appointments/row-actions') as typeof import('../lib/appointments/row-actions');
  const appt = { status: 'confirmed' as const, date: '2027-01-12', arrived_at: null };
  const f = (o: { receptionOn?: boolean; arrivalOn?: boolean }) => rows.appointmentActionFlags(appt, { ...o, todayISO: '2027-01-12' });
  check('sem a chave nova, vale a recepção (contas antigas)', f({ receptionOn: true }).toggleArrived === true);
  check('"Chegou" desligado: sem o botão, mesmo com as marcas', f({ receptionOn: true, arrivalOn: false }).toggleArrived === false);
  check('"Chegou" desligado: "Cliente confirmou" continua', f({ receptionOn: true, arrivalOn: false }).toggleClientConfirmed === true);
  check('"Chegou" ligado: botão no dia', f({ receptionOn: true, arrivalOn: true }).toggleArrived === true);
  check('tudo desligado: nenhum botão', !f({ receptionOn: false, arrivalOn: false }).toggleArrived && !f({ receptionOn: false }).toggleClientConfirmed);
}

console.log(`\n${passed} ok, ${failed} falharam`);
process.exit(failed ? 1 : 0);
