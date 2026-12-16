// Harness de testes da RECEPÇÃO (opcional por conta — migração v58):
//   - rótulos "Cliente confirmou" e "Chegou" por cima do horário confirmado;
//   - marcar a chegada avisa o celular da profissional (uma vez só);
//   - link de confirmação assinado que vai no lembrete;
//   - remarcar ou cancelar limpa as marcas.
//
// Roda sem rede e sem .env: sem as variáveis do Supabase o dbService cai no
// banco simulado (lib/supabase/mockDb.ts).
//
// Como rodar:
//   node scripts/test-recepcao.mts
//
import { createJiti } from 'jiti';

process.env.SESSION_SECRET = 'segredo-de-teste-da-recepcao-0123456789';
process.env.NEXT_PUBLIC_APP_URL = 'https://app.exemplo.test/';

const ROOT = process.cwd();
const jiti = createJiti(ROOT + '/', { alias: { '@': ROOT }, interopDefault: false });

const { dbService } = await jiti.import('@/lib/supabase/db') as typeof import('../lib/supabase/db');
const { isSupabaseConfigured } = await jiti.import('@/lib/supabase/client') as typeof import('../lib/supabase/client');
const push = await jiti.import('@/lib/push/messages') as typeof import('../lib/push/messages');
const status = await jiti.import('@/lib/appointments/status') as typeof import('../lib/appointments/status');
const presence = await jiti.import('@/lib/appointments/presence') as typeof import('../lib/appointments/presence');
const token = await jiti.import('@/lib/appointments/presence-token') as typeof import('../lib/appointments/presence-token');
const reception = await jiti.import('@/lib/appointments/reception') as typeof import('../lib/appointments/reception');
const wa = await jiti.import('@/lib/whatsapp') as typeof import('../lib/whatsapp');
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
const OUTRA = 'a1a1a1a1-a1a1-a1a1-a1a1-a1a1a1a1a1a1';
const SERVICE = 'e5e5e5e5-e5e5-e5e5-e5e5-e5e5e5e5e5e5'; // Design de Sobrancelhas, R$ 80
const pad = (n: number) => String(n).padStart(2, '0');
const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = iso(new Date());
const daysFromToday = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return iso(d); };

let seq = 0;
async function newAppointment(over: { date?: string; start?: string; status?: 'pending' | 'confirmed'; name?: string } = {}) {
  seq++;
  const start = over.start ?? `${pad(8 + (seq % 10))}:00`;
  const appt = await dbService.createAppointment({
    professional_id: PROF,
    service_id: SERVICE,
    client_id: null,
    client_name: over.name ?? 'João Silva',
    client_whatsapp: `55159999${pad(seq)}000`,
    client_email: null,
    date: over.date ?? today,
    start_time: `${start}:00`,
    end_time: `${pad(Number(start.slice(0, 2)) + 1)}:00:00`,
    notes: null,
    cancellation_reason: null,
  } as never);
  if ((over.status ?? 'confirmed') === 'confirmed') await dbService.updateAppointmentStatus(appt.id, 'confirmed', undefined, PROF);
  return (await dbService.getAppointmentById(appt.id))!;
}

/** Guarda os avisos que sairiam para o celular. */
function fakePush() {
  const sent: Array<{ professionalId: string; payload: import('../lib/push/messages').PushPayload }> = [];
  const fn = async (professionalId: string, payload: import('../lib/push/messages').PushPayload) => {
    sent.push({ professionalId, payload });
    return 2; // dois aparelhos
  };
  return { sent, fn };
}

// ---------------------------------------------------------------------------
section('RÓTULOS · marcas por cima do horário confirmado');
{
  const base = { status: 'confirmed' as const, client_confirmed_at: null, arrived_at: null };
  const meta = status.appointmentStatusMeta;
  check('recepção desligada: sempre "Confirmado"', meta({ ...base, arrived_at: 'x', client_confirmed_at: 'x' }, false).label === 'Confirmado');
  check('ligada, sem marca: "Confirmado"', meta(base, true).label === 'Confirmado');
  check('ligada + cliente confirmou', meta({ ...base, client_confirmed_at: 'x' }, true).label === 'Cliente confirmou');
  check('ligada + chegou (vence a confirmação)', meta({ ...base, client_confirmed_at: 'x', arrived_at: 'x' }, true).label === 'Chegou');
  check('"Chegou" usa o tom de sinal', meta({ ...base, arrived_at: 'x' }, true).tone === 'signal');
  check('"Cliente confirmou" fica na família do confirmado', meta({ ...base, client_confirmed_at: 'x' }, true).tone === 'success');
  check('finalizado continua "Finalizado" mesmo com as marcas', meta({ status: 'completed', client_confirmed_at: 'x', arrived_at: 'x' }, true).label === 'Finalizado');
  check('pendente não vira "Cliente confirmou"', meta({ status: 'pending', client_confirmed_at: 'x', arrived_at: null }, true).label === 'Pendente');
  check('falta e cancelado não mudam', meta({ status: 'no_show', client_confirmed_at: 'x', arrived_at: 'x' }, true).label === 'Falta'
    && meta({ status: 'cancelled', client_confirmed_at: 'x', arrived_at: 'x' }, true).label === 'Cancelado');
  check('os cinco status de sempre seguem iguais', ['Pendente', 'Confirmado', 'Finalizado', 'Cancelado', 'Falta'].join()
    === (['pending', 'confirmed', 'completed', 'cancelled', 'no_show'] as const).map(s => status.statusMeta(s).label).join());
}

// ---------------------------------------------------------------------------
section('AVISO · "cliente chegou" no celular');
{
  const p = push.clientArrivedPush({ appointmentId: 'abc', clientName: ' João  Silva ', serviceNames: ['Corte', 'Barba'], date: '2026-12-22', startTime: '14:00' });
  check('título com o nome', p.title === 'João Silva chegou', p.title);
  check('detalhe com serviço e horário', p.body === 'Corte + Barba, às 14h. Está te esperando.', p.body);
  check('sem valor em reais', !/R\$/.test(p.body) && !/\d,\d\d/.test(p.body), p.body);
  check('o toque abre a agenda no dia', p.url === '/dashboard/agenda?data=2026-12-22', p.url);
  check('um aviso por agendamento (tag)', p.tag === 'chegada-abc', p.tag);
  const semServico = push.clientArrivedPush({ appointmentId: 'x', clientName: '', serviceNames: [''], date: '2026-01-05', startTime: '09:30' });
  check('sem nome nem serviço não quebra', semServico.title === 'Seu cliente chegou' && semServico.body === 'às 9h30. Está te esperando.', semServico);
}

// ---------------------------------------------------------------------------
section('CHEGADA · marcar, avisar e desfazer');
{
  const appt = await newAppointment({ name: 'Marina Souza' });
  const { sent, fn } = fakePush();

  const r1 = await reception.markArrival(PROF, appt.id, true, { push: fn });
  const after = await dbService.getAppointmentById(appt.id);
  check('marca a chegada', r1.success === true && !!after?.arrived_at, r1);
  check('o status continua confirmado', after?.status === 'confirmed', after?.status);
  check('avisa a profissional dona do horário', sent.length === 1 && sent[0].professionalId === PROF, sent);
  check('o aviso leva nome, serviço e horário', sent[0]?.payload.title === 'Marina Souza chegou'
    && /^Design de Sobrancelhas, às \d+h/.test(sent[0]?.payload.body || ''), sent[0]?.payload);
  check('devolve em quantos aparelhos chegou', r1.success === true && r1.notified === 2, r1);
  check('o rótulo vira "Chegou"', status.appointmentStatusMeta(after!, true).label === 'Chegou');

  const r2 = await reception.markArrival(PROF, appt.id, true, { push: fn });
  check('marcar de novo não repete o aviso', r2.success === true && sent.length === 1 && r2.notified === 0, { r2, n: sent.length });

  const r3 = await reception.markArrival(PROF, appt.id, false, { push: fn });
  const undone = await dbService.getAppointmentById(appt.id);
  check('desfazer tira a marca sem avisar', r3.success === true && !undone?.arrived_at && sent.length === 1, { r3, n: sent.length });
  check('e o rótulo volta a "Confirmado"', status.appointmentStatusMeta(undone!, true).label === 'Confirmado');

  const r4 = await reception.markArrival(PROF, appt.id, true, { push: async () => { throw new Error('sem rede'); } });
  const semAviso = await dbService.getAppointmentById(appt.id);
  check('falha no aviso não derruba a marcação', r4.success === true && r4.notified === 0 && !!semAviso?.arrived_at, r4);

  const pendente = await newAppointment({ status: 'pending' });
  const r5 = await reception.markArrival(PROF, pendente.id, true, { push: fn });
  check('horário pendente não recebe chegada', r5.success === false, r5);

  const r6 = await reception.markArrival(OUTRA, appt.id, false, { push: fn });
  const intacto = await dbService.getAppointmentById(appt.id);
  check('outra conta não mexe neste horário', r6.success === false && !!intacto?.arrived_at, r6);
  const r7 = await reception.markArrival(PROF, 'nao-existe', true, { push: fn });
  check('horário inexistente devolve erro', r7.success === false, r7);
}

// ---------------------------------------------------------------------------
section('CLIENTE CONFIRMOU · marcado no painel');
{
  const appt = await newAppointment({ date: daysFromToday(1) });
  const r1 = await reception.markClientConfirmed(PROF, appt.id, true);
  const after = await dbService.getAppointmentById(appt.id);
  check('marca a confirmação', r1.success === true && !!after?.client_confirmed_at, r1);
  check('o rótulo vira "Cliente confirmou"', status.appointmentStatusMeta(after!, true).label === 'Cliente confirmou');
  check('com a recepção desligada o rótulo é o de sempre', status.appointmentStatusMeta(after!, false).label === 'Confirmado');

  const r2 = await reception.markClientConfirmed(PROF, appt.id, false);
  const undone = await dbService.getAppointmentById(appt.id);
  check('desfazer tira a marca', r2.success === true && !undone?.client_confirmed_at, r2);

  const pendente = await newAppointment({ status: 'pending', date: daysFromToday(1) });
  const r3 = await reception.markClientConfirmed(PROF, pendente.id, true);
  check('pendente pede a confirmação da profissional primeiro', r3.success === false, r3);
  const r4 = await reception.markClientConfirmed(OUTRA, appt.id, true);
  check('outra conta não marca', r4.success === false, r4);
}

// ---------------------------------------------------------------------------
section('LINK · assinatura do link de confirmação');
{
  const uuid = '3f2b8c1e-7a4d-4e9b-9c1f-0a2b3c4d5e6f';
  const t = token.presenceToken(uuid)!;
  check('gera o token', typeof t === 'string' && t.length > 20, t);
  check('token curto (até 46 letras) para um id do banco', t.length <= 46, t.length);
  check('só letras de link', /^[A-Za-z0-9_.-]+$/.test(t), t);
  check('lê de volta o mesmo id', token.readPresenceToken(t) === uuid, token.readPresenceToken(t));
  check('o link completo usa o endereço do app', token.presenceUrl(uuid) === `https://app.exemplo.test/presenca/${t}`, token.presenceUrl(uuid));

  const outro = token.presenceToken('3f2b8c1e-7a4d-4e9b-9c1f-0a2b3c4d5e70')!;
  check('cada horário tem o seu token', outro !== t);
  const [idPart, sig] = t.split('.');
  const [outroId] = outro.split('.');
  check('assinatura de um horário não serve em outro', token.readPresenceToken(`${outroId}.${sig}`) === null);
  check('assinatura adulterada é recusada', token.readPresenceToken(`${idPart}.${sig.slice(0, -1)}${sig.endsWith('A') ? 'B' : 'A'}`) === null);
  check('lixo é recusado', [null, undefined, '', 'abc', '.', 'u.', `${idPart}.`, 'x'.repeat(500)].every(v => token.readPresenceToken(v as never) === null));

  const simples = token.presenceToken('app1')!;
  check('id que não é UUID também funciona', token.readPresenceToken(simples) === 'app1', simples);
  check('UUID em maiúsculas dá o mesmo link (um id, um link)',
    token.presenceToken(uuid.toUpperCase()) === t && token.readPresenceToken(token.presenceToken(uuid.toUpperCase())!) === uuid);

  const guardado = process.env.SESSION_SECRET;
  delete process.env.SESSION_SECRET;
  check('sem segredo não há link', token.presenceToken(uuid) === null && token.presenceUrl(uuid) === null && token.readPresenceToken(t) === null);
  process.env.SESSION_SECRET = 'outro-segredo-qualquer-0123456789';
  check('token de outro segredo é recusado', token.readPresenceToken(t) === null);
  process.env.SESSION_SECRET = guardado;
  check('com o segredo de volta, vale de novo', token.readPresenceToken(t) === uuid);
}

// ---------------------------------------------------------------------------
section('LEMBRETE · quando o link vai junto');
{
  const base = { status: 'confirmed' as const, date: today, client_confirmed_at: null, arrived_at: null };
  check('confirmado de hoje leva o link', presence.wantsPresenceLink(base, today));
  check('confirmado futuro leva o link', presence.wantsPresenceLink({ ...base, date: daysFromToday(3) }, today));
  check('quem já confirmou não recebe de novo', !presence.wantsPresenceLink({ ...base, client_confirmed_at: 'x' }, today));
  check('quem já chegou não recebe', !presence.wantsPresenceLink({ ...base, arrived_at: 'x' }, today));
  check('pendente não leva', !presence.wantsPresenceLink({ ...base, status: 'pending' }, today));
  check('dia que já passou não leva', !presence.wantsPresenceLink({ ...base, date: daysFromToday(-1) }, today));

  check('mensagem ganha a linha do link', presence.withPresenceLink('Oi, Ana! Até amanhã. ', 'https://x.test/presenca/t')
    === 'Oi, Ana! Até amanhã.\n\nConfirme sua presença aqui: https://x.test/presenca/t');
  check('sem link, a mensagem não muda', presence.withPresenceLink('Oi, Ana!', null) === 'Oi, Ana!' && presence.withPresenceLink('Oi, Ana!', '') === 'Oi, Ana!');

  const appt = await newAppointment({ date: daysFromToday(1), name: 'Ana Paula' });
  const semLink = decodeURIComponent(wa.buildReminderLink(appt, 'Oi, {nome}! Amanhã às {horario}.').split('?text=')[1]);
  const comLink = decodeURIComponent(wa.buildReminderLink(appt, 'Oi, {nome}! Amanhã às {horario}.', undefined, 'https://x.test/presenca/t').split('?text=')[1]);
  check('lembrete manual sem a recepção sai como sempre', !/presenca/.test(semLink) && /^Oi, Ana! Amanhã às \d\d:\d\d\.$/.test(semLink), semLink);
  check('lembrete manual com a recepção leva o link no fim', comLink.endsWith('\n\nConfirme sua presença aqui: https://x.test/presenca/t'), comLink);

  const confirmado = await newAppointment({ date: daysFromToday(2) });
  await reception.markClientConfirmed(PROF, confirmado.id, true);
  const passado = await newAppointment({ date: daysFromToday(-2) });
  const pendente = await newAppointment({ date: daysFromToday(2), status: 'pending' });
  const lista = await dbService.getAppointmentsByProfessional(PROF);
  const links = token.presenceLinksFor(lista, today);
  check('painel recebe link só dos horários que ainda podem confirmar',
    !!links[appt.id] && !links[confirmado.id] && !links[passado.id] && !links[pendente.id], Object.keys(links).length);
  check('cada link do painel abre o horário certo', token.readPresenceToken(links[appt.id].split('/presenca/')[1]) === appt.id);

  check('chegada só se marca no dia', presence.canMarkArrival({ status: 'confirmed', date: today, arrived_at: null }, today)
    && !presence.canMarkArrival({ status: 'confirmed', date: daysFromToday(1), arrived_at: null }, today)
    && !presence.canMarkArrival({ status: 'pending', date: today, arrived_at: null }, today)
    && !presence.canMarkArrival({ status: 'confirmed', date: today, arrived_at: 'x' }, today));
}

// ---------------------------------------------------------------------------
section('PÁGINA DO LINK · o cliente confirma');
{
  const appt = await newAppointment({ date: daysFromToday(1) });
  check('horário confirmado e futuro: aberto', reception.presenceStateOf(appt, today) === 'open');

  const r1 = await reception.confirmPresenceByClient(appt.id, today);
  const after = await dbService.getAppointmentById(appt.id);
  check('o toque do cliente grava a confirmação', r1.success === true && !!after?.client_confirmed_at, r1);
  check('o status continua confirmado', after?.status === 'confirmed');
  check('a página passa a mostrar "confirmada"', reception.presenceStateOf(after!, today) === 'confirmed');
  const quando = after?.client_confirmed_at;
  const r2 = await reception.confirmPresenceByClient(appt.id, today);
  const again = await dbService.getAppointmentById(appt.id);
  check('tocar duas vezes não muda nada', r2.success === true && again?.client_confirmed_at === quando, r2);

  const pendente = await newAppointment({ date: daysFromToday(1), status: 'pending' });
  const r3 = await reception.confirmPresenceByClient(pendente.id, today);
  const pendAfter = await dbService.getAppointmentById(pendente.id);
  check('pendente também guarda a resposta do cliente', r3.success === true && !!pendAfter?.client_confirmed_at && pendAfter?.status === 'pending', r3);

  const cancelado = await newAppointment({ date: daysFromToday(1) });
  await dbService.updateAppointmentStatus(cancelado.id, 'cancelled', 'teste', PROF);
  const r4 = await reception.confirmPresenceByClient(cancelado.id, today);
  check('cancelado: link sem uso', r4.success === false && r4.state === 'inactive', r4);

  const ontem = await newAppointment({ date: daysFromToday(-1) });
  const r5 = await reception.confirmPresenceByClient(ontem.id, today);
  check('dia que já passou: link sem uso', r5.success === false && r5.state === 'inactive', r5);
  const r6 = await reception.confirmPresenceByClient('nao-existe', today);
  check('horário inexistente: link sem uso', r6.success === false && r6.state === 'inactive', r6);

  const finalizado = await newAppointment({ date: today });
  await dbService.updateAppointment(finalizado.id, { status: 'completed' }, PROF);
  check('finalizado: link sem uso', reception.presenceStateOf((await dbService.getAppointmentById(finalizado.id))!, today) === 'inactive');
}

// ---------------------------------------------------------------------------
section('REMARCAR E CANCELAR · as marcas eram do horário antigo');
{
  const marcar = async (date = today) => {
    const a = await newAppointment({ date, start: '10:00' });
    await reception.markClientConfirmed(PROF, a.id, true);
    await reception.markArrival(PROF, a.id, true, { push: async () => 0 });
    return a;
  };
  const marks = async (id: string) => {
    const a = await dbService.getAppointmentById(id);
    return { c: !!a?.client_confirmed_at, a: !!a?.arrived_at };
  };

  const a1 = await marcar();
  await dbService.updateAppointment(a1.id, { notes: 'trouxe a referência', payment_method: 'PIX' }, PROF);
  check('editar observação e pagamento mantém as marcas', JSON.stringify(await marks(a1.id)) === '{"c":true,"a":true}', await marks(a1.id));
  await dbService.updateAppointment(a1.id, { date: a1.date, start_time: '10:00', end_time: '11:30:00' }, PROF);
  check('mudar só a duração mantém as marcas', JSON.stringify(await marks(a1.id)) === '{"c":true,"a":true}', await marks(a1.id));
  await dbService.updateAppointment(a1.id, { start_time: '15:00:00', end_time: '16:00:00' }, PROF);
  check('mudar a hora limpa as marcas', JSON.stringify(await marks(a1.id)) === '{"c":false,"a":false}', await marks(a1.id));

  const a2 = await marcar();
  await dbService.updateAppointment(a2.id, { date: daysFromToday(3) }, PROF);
  check('mudar o dia limpa as marcas', JSON.stringify(await marks(a2.id)) === '{"c":false,"a":false}', await marks(a2.id));

  const a3 = await marcar();
  await dbService.updateAppointmentSchedule(a3.id, a3.date, '10:00:00', '11:00:00', PROF);
  check('arrastar para o mesmo horário mantém', JSON.stringify(await marks(a3.id)) === '{"c":true,"a":true}', await marks(a3.id));
  await dbService.updateAppointmentSchedule(a3.id, daysFromToday(1), '10:00:00', '11:00:00', PROF);
  check('arrastar para outro dia limpa', JSON.stringify(await marks(a3.id)) === '{"c":false,"a":false}', await marks(a3.id));

  const a4 = await marcar();
  await dbService.updateAppointmentStatus(a4.id, 'cancelled', 'cliente pediu', PROF);
  check('cancelar limpa as marcas', JSON.stringify(await marks(a4.id)) === '{"c":false,"a":false}', await marks(a4.id));

  const a5 = await marcar();
  await dbService.updateAppointment(a5.id, { status: 'completed', payment_method: 'PIX' }, PROF);
  const fim = await dbService.getAppointmentById(a5.id);
  check('finalizar guarda a hora da chegada (histórico)', !!fim?.arrived_at && fim?.status === 'completed');
  check('e o rótulo é "Finalizado"', status.appointmentStatusMeta(fim!, true).label === 'Finalizado');
}

// ---------------------------------------------------------------------------
section('NADA MUDA NO RESTO · faturamento e configuração');
{
  const antes = await dbService.getAppointmentsByProfessional(PROF);
  const services = await dbService.getServicesByProfessional(PROF);
  const byId = finance.indexServices(services);
  const soma = (list: typeof antes) => list
    .filter(a => a.date === today && (a.status === 'confirmed' || a.status === 'completed'))
    .reduce((s, a) => s + (byId[a.service_id]?.price_cents ?? 0), 0);
  const total = soma(antes);
  const alvo = antes.find(a => a.date === today && a.status === 'confirmed' && !a.arrived_at);
  if (alvo) await reception.markArrival(PROF, alvo.id, true, { push: async () => 0 });
  const depois = await dbService.getAppointmentsByProfessional(PROF);
  check('marcar a chegada não mexe no faturamento do dia', !!alvo && soma(depois) === total && total > 0, { total, depois: soma(depois) });

  const s0 = await dbService.getSettingsByProfessional(PROF);
  check('a recepção nasce desligada', !s0?.reception_enabled, s0?.reception_enabled);
  await dbService.upsertSettings({ professional_id: PROF, reception_enabled: true });
  const s1 = await dbService.getSettingsByProfessional(PROF);
  check('ligar grava a chave', s1?.reception_enabled === true);
  check('e não apaga as outras configurações', s1?.confirmation_mode === s0?.confirmation_mode && s1?.min_notice_hours === s0?.min_notice_hours);
  await dbService.upsertSettings({ professional_id: PROF, reception_enabled: false });
  check('desligar volta ao de sempre', (await dbService.getSettingsByProfessional(PROF))?.reception_enabled === false);
}

console.log(`\n${passed} ok, ${failed} falharam`);
process.exit(failed ? 1 : 0);
