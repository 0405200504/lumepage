// Harness de testes dos BOTÕES DO LEMBRETE NO WHATSAPP — "Confirmar presença" (migração v61)
// e "Reagendar" (migração v62):
//   - o que muda (e o que NÃO muda) no lembrete da véspera;
//   - o plano B quando o botão não sai;
//   - a leitura do toque que volta pelo webhook, nos formatos do servidor;
//   - o toque em "Confirmar presença" marca "Cliente confirmou" e responde o cliente uma vez só;
//   - o toque em "Reagendar" libera o horário, manda só o link da agenda e avisa a profissional;
//   - texto digitado nunca confirma nem cancela nada.
//
// Roda sem rede e sem .env: sem as variáveis do Supabase o dbService cai no
// banco simulado (lib/supabase/mockDb.ts). Nenhuma mensagem sai de verdade:
// os envios são funções falsas, e o teste do envio real troca o `fetch`.
//
// Como rodar:
//   node scripts/test-botao-presenca.mts
//
import { createJiti } from 'jiti';

process.env.SESSION_SECRET = 'segredo-de-teste-do-botao-0123456789';
process.env.NEXT_PUBLIC_APP_URL = 'https://app.exemplo.test/';

const ROOT = process.cwd();
const jiti = createJiti(ROOT + '/', { alias: { '@': ROOT }, interopDefault: false });

const { dbService } = await jiti.import('@/lib/supabase/db') as typeof import('../lib/supabase/db');
const { isSupabaseConfigured } = await jiti.import('@/lib/supabase/client') as typeof import('../lib/supabase/client');
const presence = await jiti.import('@/lib/appointments/presence') as typeof import('../lib/appointments/presence');
const token = await jiti.import('@/lib/appointments/presence-token') as typeof import('../lib/appointments/presence-token');
const button = await jiti.import('@/lib/appointments/presence-button') as typeof import('../lib/appointments/presence-button');
const reception = await jiti.import('@/lib/appointments/reception') as typeof import('../lib/appointments/reception');
const uazapi = await jiti.import('@/lib/uazapi') as typeof import('../lib/uazapi');
const status = await jiti.import('@/lib/appointments/status') as typeof import('../lib/appointments/status');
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

const PROF = 'b2b2b2b2-b2b2-b2b2-b2b2-b2b2b2b2b2b2';
const OTHER = 'c3c3c3c3-c3c3-c3c3-c3c3-c3c3c3c3c3c3';
const pad = (n: number) => String(n).padStart(2, '0');
const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const day = (offset: number) => { const d = new Date(); d.setDate(d.getDate() + offset); return iso(d); };
const TODAY = day(0), TOMORROW = day(1), YESTERDAY = day(-1);

const [service] = await dbService.getServicesByProfessional(PROF);
let n = 0;
async function book(over: Partial<Appointment> = {}, professionalId = PROF): Promise<Appointment> {
  n++;
  const created = await dbService.createAppointment({
    professional_id: professionalId, service_id: service.id, service_ids: null, client_id: null,
    client_name: `Cliente ${n}`, client_whatsapp: `55119999900${pad(n)}`, client_email: null,
    date: over.date ?? TOMORROW, start_time: `${pad(8 + (n % 10))}:00:00`, end_time: `${pad(8 + (n % 10))}:30:00`,
    notes: null, cancellation_reason: null, payment_method: null,
  });
  const st = over.status ?? 'confirmed';
  if (st !== created.status) await dbService.updateAppointmentStatus(created.id, st);
  return (await dbService.getAppointmentById(created.id))!;
}
const fresh = async (id: string) => (await dbService.getAppointmentById(id))!;
const choiceId = (choice: string) => choice.slice(choice.indexOf('|') + 1);

const LEMBRETE = 'Oi, Bia! Passando para lembrar do seu horário de Design amanhã às 14:00.';

// ---------------------------------------------------------------------------
section('TEXTO · o que o lembrete ganha');
{
  const url = 'https://app.exemplo.test/presenca/abc.def';
  const out = presence.withPresenceButton(LEMBRETE, url);
  check('o texto dela fica inteiro, no começo', out.startsWith(LEMBRETE));
  check('ganha a linha do botão e o link de reserva', out === `${LEMBRETE}\n\n${presence.PRESENCE_BUTTON_LINE}\n${presence.PRESENCE_BUTTON_FALLBACK} ${url}`, out);
  check('sem link, a mensagem volta igual', presence.withPresenceButton(LEMBRETE, null) === LEMBRETE && presence.withPresenceButton(LEMBRETE, '  ') === LEMBRETE);
  check('o texto do botão cabe no WhatsApp (até 20 letras)', presence.PRESENCE_BUTTON_LABEL.length <= 20, presence.PRESENCE_BUTTON_LABEL.length);
  const choice = presence.presenceButtonChoice('tokEN-1_2');
  check('formato do servidor: "texto|identificador"', choice === 'Confirmar presença|lume-presenca-tokEN-1_2', choice);
  const UUID = '3f2b8c1e-5a47-4d09-9b6e-0c1d2e3f4a5b';
  const real = presence.presenceButtonChoice(token.presenceButtonToken(UUID)!);
  check('o token não tem "|" nem quebra de linha (não confunde o formato)', real.split('|').length === 2 && !real.includes('\n'), real);
  check('o identificador só tem letra, número, "-" e "_" (sem ponto nem dois-pontos)', /^[A-Za-z0-9_-]+$/.test(choiceId(real)), choiceId(real));
  check('o identificador é curto (o WhatsApp aceita até 256)', choiceId(real).length <= 80, choiceId(real).length);
  check('token de botão vai e volta', token.readPresenceButtonToken(token.presenceButtonToken(UUID)) === UUID);
  check('token de botão de id que não é UUID vai e volta', token.readPresenceButtonToken(token.presenceButtonToken('appt_tdocy8k2o')) === 'appt_tdocy8k2o');
  const goodToken = token.presenceButtonToken(UUID)!;
  const badToken = goodToken.slice(0, -1) + (goodToken.endsWith('A') ? 'B' : 'A');
  check('token de botão adulterado, vazio ou na forma do link (com ponto): não vale',
    token.readPresenceButtonToken(badToken) === null && token.readPresenceButtonToken('') === null && token.readPresenceButtonToken(token.presenceToken(UUID)) === null);
}

// ---------------------------------------------------------------------------
section('LEMBRETE DA VÉSPERA · o que sai em cada configuração');
{
  const appt = await book();
  const spy = () => {
    const calls: Array<{ kind: 'text' | 'menu'; text: string; choices?: string[] }> = [];
    return {
      calls,
      sendText: async (text: string) => { calls.push({ kind: 'text', text }); return true; },
      sendMenu: async (text: string, choices: string[]) => { calls.push({ kind: 'menu', text, choices }); return true; },
    };
  };
  const base = { text: LEMBRETE, appointment: appt, todayISO: TODAY };

  let s = spy();
  let out = await button.sendPresenceReminder({ ...base, receptionOn: false, buttonOn: false, ...s });
  check('recepção desligada: sai o texto dela, sem tirar nem pôr', out.ok && out.via === 'text' && s.calls.length === 1 && s.calls[0].kind === 'text' && s.calls[0].text === LEMBRETE, s.calls);

  s = spy();
  out = await button.sendPresenceReminder({ ...base, receptionOn: false, buttonOn: true, ...s });
  check('botão marcado mas recepção desligada: sai o texto dela', s.calls.length === 1 && s.calls[0].kind === 'text' && s.calls[0].text === LEMBRETE);

  s = spy();
  out = await button.sendPresenceReminder({ ...base, receptionOn: true, buttonOn: false, ...s });
  const comLink = presence.withPresenceLink(LEMBRETE, token.presenceUrl(appt.id));
  check('recepção ligada, sem botão: igual ao que já está no ar (texto + link)', s.calls.length === 1 && s.calls[0].kind === 'text' && s.calls[0].text === comLink && out.message === comLink, s.calls);

  s = spy();
  out = await button.sendPresenceReminder({ ...base, receptionOn: true, buttonOn: true, ...s });
  check('com botão: uma mensagem só, com botão', out.ok && out.via === 'button' && s.calls.length === 1 && s.calls[0].kind === 'menu', s.calls);
  check('com botão: o texto dela + a linha do botão + o link de reserva', s.calls[0].text === presence.withPresenceButton(LEMBRETE, token.presenceUrl(appt.id)) && out.message === s.calls[0].text);
  check('com botão: um botão, com o token deste horário', s.calls[0].choices?.length === 1 && token.readPresenceButtonToken(choiceId(s.calls[0].choices![0]).slice(presence.PRESENCE_BUTTON_PREFIX.length)) === appt.id, s.calls[0].choices);

  // O botão não saiu: o lembrete vai como texto com link, na mesma hora.
  s = spy();
  out = await button.sendPresenceReminder({ ...base, receptionOn: true, buttonOn: true, ...s, sendMenu: async (t, c) => { s.calls.push({ kind: 'menu', text: t, choices: c }); return false; } });
  check('botão recusado: cai para o texto com link', out.ok && out.via === 'text' && s.calls.length === 2 && s.calls[1].kind === 'text' && s.calls[1].text === comLink, s.calls.map(c => c.kind));

  s = spy();
  out = await button.sendPresenceReminder({ ...base, receptionOn: true, buttonOn: true, ...s, sendMenu: async () => { throw new Error('rede'); } });
  check('botão deu erro: cai para o texto com link', out.ok && out.via === 'text' && s.calls.length === 1 && s.calls[0].text === comLink);

  s = spy();
  out = await button.sendPresenceReminder({ ...base, receptionOn: true, buttonOn: true, ...s, sendMenu: async () => false, sendText: async () => false });
  check('nada saiu: devolve falha (o lembrete não é dado como enviado)', out.ok === false);

  // Quem já confirmou (ou já chegou) não recebe pedido de confirmação.
  const done = { ...appt, client_confirmed_at: new Date().toISOString() };
  s = spy();
  out = await button.sendPresenceReminder({ ...base, appointment: done, receptionOn: true, buttonOn: true, ...s });
  check('cliente já confirmou: sai o texto dela, sem botão nem link', s.calls.length === 1 && s.calls[0].kind === 'text' && s.calls[0].text === LEMBRETE);

  // Sem o segredo do servidor não há link nem botão: sai o texto dela.
  const keep = process.env.SESSION_SECRET;
  delete process.env.SESSION_SECRET;
  s = spy();
  out = await button.sendPresenceReminder({ ...base, receptionOn: true, buttonOn: true, ...s });
  process.env.SESSION_SECRET = keep;
  check('sem o segredo do servidor: sai o texto dela', s.calls.length === 1 && s.calls[0].kind === 'text' && s.calls[0].text === LEMBRETE, s.calls);
}

// ---------------------------------------------------------------------------
section('ENVIO · o pedido que vai para o servidor de WhatsApp');
{
  const realFetch = globalThis.fetch;
  const seen: Array<{ url: string; headers: Record<string, string>; body: Record<string, unknown> }> = [];
  let answer: { ok: boolean; status: number } | 'throw' = { ok: true, status: 200 };
  globalThis.fetch = (async (url: string, init: { headers: Record<string, string>; body: string }) => {
    seen.push({ url: String(url), headers: init.headers, body: JSON.parse(init.body) });
    if (answer === 'throw') throw new Error('timeout');
    return { ok: answer.ok, status: answer.status, text: async () => '' };
  }) as unknown as typeof fetch;
  const quiet = console.error;
  console.error = () => {};
  try {
    const ok = await uazapi.sendWhatsAppMenu('https://servidor.exemplo.test', 'token-falso', '5511999990000', { text: 'Olá', choices: ['Confirmar presença|lume-presenca:x.y'] });
    check('aceito pelo servidor: true', ok === true);
    check('vai para /send/menu', seen[0]?.url === 'https://servidor.exemplo.test/send/menu', seen[0]?.url);
    check('corpo no formato da documentação', JSON.stringify(seen[0]?.body) === JSON.stringify({ number: '5511999990000', type: 'button', text: 'Olá', choices: ['Confirmar presença|lume-presenca:x.y'] }), seen[0]?.body);
    check('a chave da conexão vai no cabeçalho, não no corpo', seen[0]?.headers.token === 'token-falso' && !JSON.stringify(seen[0]?.body).includes('token-falso'));

    answer = { ok: false, status: 400 };
    check('recusado pelo servidor: false', (await uazapi.sendWhatsAppMenu('https://servidor.exemplo.test', 't', '55', { text: 'x', choices: ['a|b'] })) === false);
    answer = 'throw';
    check('servidor fora do ar: false, sem estourar', (await uazapi.sendWhatsAppMenu('https://servidor.exemplo.test', 't', '55', { text: 'x', choices: ['a|b'] })) === false);
    const before = seen.length;
    check('sem conexão configurada: nem tenta', (await uazapi.sendWhatsAppMenu('', '', '55', { text: 'x', choices: ['a|b'] })) === false && seen.length === before);
    check('sem botão: nem tenta', (await uazapi.sendWhatsAppMenu('https://servidor.exemplo.test', 't', '55', { text: 'x', choices: [] })) === false && seen.length === before);
  } finally {
    globalThis.fetch = realFetch;
    console.error = quiet;
  }
}

// ---------------------------------------------------------------------------
section('TOQUE · ler o botão que voltou pelo webhook');
{
  const id = 'lume-presenca-uAbCdEf_123-xyz';
  check('campo próprio do servidor', presence.pressedButtonId({ buttonOrListid: id, messageType: 'InteractiveResponseMessage' }) === id);
  check('campo próprio com espaços em volta', presence.pressedButtonId({ buttonOrListid: `  ${id} ` }) === id);
  check('botão comum (formato anterior), só no conteúdo', presence.pressedButtonId({ messageType: 'ButtonsResponseMessage', content: { selectedButtonID: id, selectedDisplayText: 'Confirmar presença' } }) === id);
  check('botão de modelo, só no conteúdo', presence.pressedButtonId({ messageType: 'TemplateButtonReplyMessage', content: { selectedId: id } }) === id);
  check('botão do formato atual: JSON dentro de texto', presence.pressedButtonId({ messageType: 'InteractiveResponseMessage', content: { nativeFlowResponseMessage: { name: 'quick_reply', paramsJson: JSON.stringify({ id }) } } }) === id);
  check('conteúdo que chega como texto JSON', presence.pressedButtonId({ messageType: 'ButtonsResponseMessage', content: JSON.stringify({ selectedButtonId: id }) }) === id);

  // O formato que chegou de verdade num aparelho (servidor 3.1.5, 17/12/2026): a mensagem enviada como
  // "button" volta como ButtonsResponseMessage, com o texto vazio e o rótulo em `vote`.
  const visto = {
    messageType: 'ButtonsResponseMessage', fromMe: false, isGroup: false, text: '', vote: 'Confirmar presença', source: 'unknown', status: '',
    buttonOrListid: id, quoted: '3EB0AAAAAAAAAAAAAAAAAA',
    content: { Response: { SelectedDisplayText: 'Confirmar presença' }, contextInfo: { participant: 'x', quotedMessage: {}, stanzaID: '3EB0AAAAAAAAAAAAAAAAAA' }, selectedButtonID: id, type: 1 },
  };
  check('formato visto em aparelho de verdade', presence.pressedButtonId(visto) === id);
  check('formato de verdade sem o campo próprio (só o conteúdo)', presence.pressedButtonId({ ...visto, buttonOrListid: '' }) === id);

  check('mensagem de texto comum: nada', presence.pressedButtonId({ messageType: 'Conversation', text: 'oi' }) === '');
  check('quem DIGITA "Confirmar presença" não tocou em botão', presence.pressedButtonId({ messageType: 'ExtendedTextMessage', text: 'Confirmar presença' }) === '');
  // A cliente responde o lembrete por texto e a citação traz o botão junto.
  const citando = {
    messageType: 'ExtendedTextMessage', text: 'não vou poder ir',
    content: { text: 'não vou poder ir', contextInfo: { quotedMessage: { buttonsMessage: { buttons: [{ buttonId: id }] }, selectedButtonId: id } }, selectedButtonId: id },
  };
  check('resposta por TEXTO citando o lembrete não vale como toque', presence.pressedButtonId(citando) === '', presence.pressedButtonId(citando));
  check('resposta de botão sem conteúdo: nada', presence.pressedButtonId({ messageType: 'ButtonsResponseMessage' }) === '' && presence.pressedButtonId({ messageType: 'ButtonsResponseMessage', content: 'texto solto' }) === '');
  check('sem mensagem: nada', presence.pressedButtonId(null) === '' && presence.pressedButtonId(undefined) === '' && presence.pressedButtonId({}) === '');
}

// ---------------------------------------------------------------------------
section('TOQUE · marca "Cliente confirmou"');
const sentTo: Array<{ phone: string; text: string }> = [];
const send = async (phone: string, text: string) => { sentTo.push({ phone, text }); return true; };
const onceKeys = new Set<string>();
const once = async (key: string) => { if (onceKeys.has(key)) return false; onceKeys.add(key); return true; };
const tap = (appointmentId: string, over: Record<string, unknown> = {}, professionalId = PROF) => button.handlePresenceButton({
  professionalId, settings: { uazapi_url: 'https://servidor.exemplo.test', uazapi_token: 'token-falso' }, todayISO: TODAY, send, once,
  message: { buttonOrListid: `${presence.PRESENCE_BUTTON_PREFIX}${token.presenceButtonToken(appointmentId)}`, messageType: 'ButtonsResponseMessage', fromMe: false, isGroup: false, text: '', vote: 'Confirmar presença', ...over },
});
{
  const appt = await book();
  check('antes do toque: sem confirmação', !appt.client_confirmed_at && status.appointmentStatusMeta(appt, true).label !== 'Cliente confirmou');

  let res = await tap(appt.id);
  let now = await fresh(appt.id);
  check('toque confirma', res.outcome === 'confirmed' && !!now.client_confirmed_at, res);
  check('o painel mostra "Cliente confirmou"', status.appointmentStatusMeta(now, true).label === 'Cliente confirmou', status.appointmentStatusMeta(now, true));
  check('o status do agendamento não muda', now.status === 'confirmed');
  check('o cliente recebe UMA resposta, no número do agendamento', res.replied && sentTo.length === 1 && sentTo[0].phone === appt.client_whatsapp, sentTo);
  check('a resposta diz o dia e a hora', sentTo[0].text === `Presença confirmada. Esperamos você dia ${TOMORROW.slice(8, 10)}/${TOMORROW.slice(5, 7)} às ${appt.start_time.slice(0, 5)}.`, sentTo[0].text);

  const stamp = now.client_confirmed_at;
  res = await tap(appt.id);
  now = await fresh(appt.id);
  check('segundo toque: já estava confirmado, não responde de novo', res.outcome === 'already' && !res.replied && sentTo.length === 1);
  check('segundo toque não mexe na hora da confirmação', now.client_confirmed_at === stamp);
}
{
  // Dois toques quase juntos, os dois lendo "ainda não confirmou": a trava segura a 2ª resposta.
  const appt = await book();
  sentTo.length = 0;
  const [a, b] = await Promise.all([tap(appt.id), tap(appt.id)]);
  check('toques simultâneos: confirma e responde uma vez só', !!(await fresh(appt.id)).client_confirmed_at && sentTo.length === 1, [a, b]);
}
{
  // Remarcado depois do lembrete: o botão antigo confirma o horário NOVO e a resposta diz qual é.
  const appt = await book();
  const nova = day(5);
  await dbService.updateAppointment(appt.id, { date: nova, start_time: '16:00:00', end_time: '16:30:00' });
  sentTo.length = 0;
  const res = await tap(appt.id);
  check('remarcado: o toque confirma o horário novo', res.outcome === 'confirmed' && !!(await fresh(appt.id)).client_confirmed_at);
  check('remarcado: a resposta traz a data nova', sentTo[0]?.text.includes(`${nova.slice(8, 10)}/${nova.slice(5, 7)} às 16:00`), sentTo[0]?.text);
}

// ---------------------------------------------------------------------------
section('TOQUE · o que NÃO confirma');
{
  const appt = await book();
  sentTo.length = 0;

  let res = await button.handlePresenceButton({ professionalId: PROF, settings: {}, todayISO: TODAY, send, once, message: { text: 'Confirmar presença', messageType: 'Conversation', fromMe: false } });
  check('texto digitado: passa direto', res.outcome === 'none' && !(await fresh(appt.id)).client_confirmed_at);

  res = await tap(appt.id, { fromMe: true });
  check('mensagem enviada pela própria conta: passa direto', res.outcome === 'none' && !(await fresh(appt.id)).client_confirmed_at);
  res = await tap(appt.id, { isGroup: true });
  check('mensagem de grupo: passa direto', res.outcome === 'none' && !(await fresh(appt.id)).client_confirmed_at);

  res = await tap(appt.id, { buttonOrListid: 'outro-botao:123' });
  check('botão que não é do Lume: passa direto', res.outcome === 'none');

  const good = token.presenceButtonToken(appt.id)!;
  const bad = good.slice(0, -1) + (good.endsWith('A') ? 'B' : 'A');
  res = await tap(appt.id, { buttonOrListid: `${presence.PRESENCE_BUTTON_PREFIX}${bad}` });
  check('assinatura adulterada: ignorado', res.outcome === 'ignored' && !(await fresh(appt.id)).client_confirmed_at, res);
  res = await tap(appt.id, { buttonOrListid: presence.PRESENCE_BUTTON_PREFIX });
  check('botão sem token: ignorado', res.outcome === 'ignored');

  // O botão é válido, mas chegou pelo WhatsApp de OUTRA conta.
  res = await tap(appt.id, {}, OTHER);
  check('horário de outra conta: ignorado, sem confirmar nem responder', res.outcome === 'ignored' && !res.replied && !(await fresh(appt.id)).client_confirmed_at && sentTo.length === 0, res);
}
{
  const cancelado = await book({ status: 'cancelled' });
  sentTo.length = 0;
  let res = await tap(cancelado.id);
  check('horário cancelado: não confirma', res.outcome === 'inactive' && !(await fresh(cancelado.id)).client_confirmed_at, res);
  check('horário cancelado: avisa o cliente', res.replied && sentTo.length === 1 && sentTo[0].text.startsWith('Este horário não está mais ativo.'), sentTo);
  res = await tap(cancelado.id);
  check('toque repetido no cancelado: não avisa de novo', res.outcome === 'inactive' && !res.replied && sentTo.length === 1);

  const passado = await book({ date: YESTERDAY });
  res = await tap(passado.id);
  check('horário de ontem: não confirma', res.outcome === 'inactive' && !(await fresh(passado.id)).client_confirmed_at);

  const finalizado = await book({ date: TODAY, status: 'completed' });
  res = await tap(finalizado.id);
  check('atendimento já finalizado: não confirma', res.outcome === 'inactive' && !(await fresh(finalizado.id)).client_confirmed_at);
}
{
  // Sem conexão de WhatsApp configurada, o toque ainda confirma; só não há como responder.
  const appt = await book();
  const res = await button.handlePresenceButton({
    professionalId: PROF, settings: {}, todayISO: TODAY, once: async () => true,
    message: { buttonOrListid: `${presence.PRESENCE_BUTTON_PREFIX}${token.presenceButtonToken(appt.id)}`, fromMe: false },
  });
  check('sem conexão para responder: confirma mesmo assim', res.outcome === 'confirmed' && !res.replied && !!(await fresh(appt.id)).client_confirmed_at, res);
}

// ---------------------------------------------------------------------------
section('DOIS BOTÕES · o lembrete com "Confirmar presença" e "Reagendar"');
{
  const url = 'https://app.exemplo.test/presenca/abc.def';
  const two = presence.withPresenceButton(LEMBRETE, url, { reschedule: true });
  check('o texto dela inteiro + a linha dos dois botões + o link', two === `${LEMBRETE}\n\n${presence.PRESENCE_BUTTONS_LINE}\n${presence.PRESENCE_BUTTONS_FALLBACK} ${url}`, two);
  check('sem reagendar, o texto de um botão não muda', presence.withPresenceButton(LEMBRETE, url) === `${LEMBRETE}\n\n${presence.PRESENCE_BUTTON_LINE}\n${presence.PRESENCE_BUTTON_FALLBACK} ${url}`);
  check('"Reagendar" cabe no botão (até 20 letras)', presence.RESCHEDULE_BUTTON_LABEL.length <= 20);
  check('formato do segundo botão', presence.rescheduleButtonChoice('tokEN-1_2') === 'Reagendar|lume-reagendar-tokEN-1_2');
  check('os dois começos não se confundem', !presence.PRESENCE_BUTTON_PREFIX.startsWith(presence.RESCHEDULE_BUTTON_PREFIX) && !presence.RESCHEDULE_BUTTON_PREFIX.startsWith(presence.PRESENCE_BUTTON_PREFIX));

  const appt = await book();
  const calls: Array<{ kind: string; text: string; choices?: string[] }> = [];
  const io = {
    sendText: async (text: string) => { calls.push({ kind: 'text', text }); return true; },
    sendMenu: async (text: string, choices: string[]) => { calls.push({ kind: 'menu', text, choices }); return true; },
  };
  const base = { text: LEMBRETE, appointment: appt, todayISO: TODAY, ...io };
  let out = await button.sendPresenceReminder({ ...base, receptionOn: true, buttonOn: true, rescheduleOn: true });
  const sent = calls[0];
  check('sai uma mensagem só, com dois botões', out.ok && out.via === 'button' && calls.length === 1 && sent.choices?.length === 2, calls);
  check('primeiro "Confirmar presença", depois "Reagendar"', !!sent.choices && sent.choices[0].startsWith('Confirmar presença|') && sent.choices[1].startsWith('Reagendar|'), sent.choices);
  check('os dois levam o token DESTE horário', !!sent.choices
    && token.readPresenceButtonToken(choiceId(sent.choices[0]).slice(presence.PRESENCE_BUTTON_PREFIX.length)) === appt.id
    && token.readPresenceButtonToken(choiceId(sent.choices[1]).slice(presence.RESCHEDULE_BUTTON_PREFIX.length)) === appt.id);
  check('o texto fala dos dois botões e guarda o link de reserva', sent.text === presence.withPresenceButton(LEMBRETE, token.presenceUrl(appt.id), { reschedule: true }) && out.message === sent.text);

  calls.length = 0;
  out = await button.sendPresenceReminder({ ...base, receptionOn: true, buttonOn: true, rescheduleOn: false });
  check('reagendar desligado: um botão só', calls[0].choices?.length === 1 && calls[0].choices[0].startsWith('Confirmar presença|'), calls);
  calls.length = 0;
  out = await button.sendPresenceReminder({ ...base, receptionOn: true, buttonOn: true });
  check('quem chama não fala de reagendar: um botão só (como antes)', calls[0].choices?.length === 1);
  calls.length = 0;
  out = await button.sendPresenceReminder({ ...base, receptionOn: true, buttonOn: false, rescheduleOn: true });
  check('botão desligado: texto com link, sem botão nenhum', out.via === 'text' && calls.length === 1 && calls[0].kind === 'text' && calls[0].text === presence.withPresenceLink(LEMBRETE, token.presenceUrl(appt.id)));
  calls.length = 0;
  out = await button.sendPresenceReminder({ ...base, receptionOn: false, buttonOn: true, rescheduleOn: true });
  check('recepção desligada: o texto dela, sem tirar nem pôr', out.via === 'text' && calls.length === 1 && calls[0].text === LEMBRETE);
  calls.length = 0;
  out = await button.sendPresenceReminder({ ...base, receptionOn: true, buttonOn: true, rescheduleOn: true, sendMenu: async () => false });
  check('os botões não saíram: vai o texto com link na hora', out.ok && out.via === 'text' && calls.length === 1 && calls[0].kind === 'text');
}

// ---------------------------------------------------------------------------
section('TOQUE EM "REAGENDAR" · libera o horário, manda o link da agenda e avisa');
const AGENDA = 'https://app.exemplo.test/agendar/bia-design';
const pushes: Array<{ professionalId: string; title: string; body: string; tag?: string; url?: string }> = [];
const push = async (professionalId: string, payload: { title: string; body: string; tag?: string; url?: string }) => { pushes.push({ professionalId, ...payload }); return 1; };
const NOON = new Date(`${TODAY}T15:00:00Z`); // meio-dia em São Paulo
const tapReschedule = (
  appointmentId: string, over: Record<string, unknown> = {},
  opts: { professionalId?: string; on?: boolean; bookingUrl?: string | null; now?: Date } = {},
) => button.handlePresenceButton({
  professionalId: opts.professionalId ?? PROF,
  settings: { uazapi_url: 'https://servidor.exemplo.test', uazapi_token: 'token-falso' }, todayISO: TODAY, send, once, push, now: opts.now,
  reschedule: async () => ({ on: opts.on ?? true, bookingUrl: opts.bookingUrl === undefined ? AGENDA : opts.bookingUrl }),
  message: { buttonOrListid: `${presence.RESCHEDULE_BUTTON_PREFIX}${token.presenceButtonToken(appointmentId)}`, messageType: 'ButtonsResponseMessage', fromMe: false, isGroup: false, text: '', vote: 'Reagendar', ...over },
});
{
  const appt = await book();
  sentTo.length = 0; pushes.length = 0;
  let res = await tapReschedule(appt.id);
  let now = await fresh(appt.id);
  check('o toque libera o horário', res.outcome === 'rescheduled' && now.status === 'cancelled', { res, status: now.status });
  check('o motivo fica gravado no horário', now.cancellation_reason === reception.RESCHEDULE_REASON, now.cancellation_reason);
  check('o cliente recebe UMA resposta, no número do agendamento', res.replied && sentTo.length === 1 && sentTo[0].phone === appt.client_whatsapp, sentTo);
  check('a resposta diz o horário liberado e traz o link da agenda', sentTo[0].text === `Tudo bem. Seu horário do dia ${TOMORROW.slice(8, 10)}/${TOMORROW.slice(5, 7)} às ${appt.start_time.slice(0, 5)} foi liberado.\n\nEscolha o novo por aqui:\n${AGENDA}`, sentTo[0].text);
  check('só um link na resposta, e é o da agenda', (sentTo[0].text.match(/https?:\/\//g) || []).length === 1 && sentTo[0].text.includes('/agendar/'));
  check('o celular dela recebe UM aviso', pushes.length === 1 && pushes[0].professionalId === PROF, pushes);
  check('o aviso diz quem pediu, sem valor', pushes[0].title === `${appt.client_name} pediu para reagendar` && pushes[0].body.includes('O horário foi liberado') && !/R\$/.test(pushes[0].body), pushes[0]);
  check('o aviso não afirma que uma mensagem saiu (vale também para o pedido feito pela página do link)', pushes[0].body.endsWith('O horário foi liberado e o cliente foi direcionado para a sua agenda.') && !/enviad/i.test(pushes[0].body), pushes[0].body);
  check('o aviso abre a agenda no dia do horário', pushes[0].url === `/dashboard/agenda?data=${TOMORROW}` && pushes[0].tag === `reagendar-${appt.id}`, pushes[0]);

  res = await tapReschedule(appt.id);
  check('segundo toque: não cancela de novo, não responde, não avisa', res.outcome === 'reschedule-already' && !res.replied && sentTo.length === 1 && pushes.length === 1, res);

  // Depois de reagendar, o "Confirmar presença" da mesma mensagem não ressuscita o horário.
  res = await tap(appt.id);
  now = await fresh(appt.id);
  check('"Confirmar presença" depois de reagendar: continua cancelado', res.outcome === 'inactive' && now.status === 'cancelled' && !now.client_confirmed_at, res);
}
{
  // Quem já tinha confirmado também pode reagendar.
  const appt = await book();
  await tap(appt.id);
  check('estava como "Cliente confirmou"', !!(await fresh(appt.id)).client_confirmed_at);
  sentTo.length = 0; pushes.length = 0;
  const res = await tapReschedule(appt.id);
  const now = await fresh(appt.id);
  check('confirmou e depois pediu para reagendar: libera e tira a marca', res.outcome === 'rescheduled' && now.status === 'cancelled' && !now.client_confirmed_at && pushes.length === 1, res);
}
{
  const appt = await book();
  sentTo.length = 0; pushes.length = 0;
  let res = await tapReschedule(appt.id, {}, { on: false });
  check('a conta desligou o reagendar: o toque não cancela nem responde', res.outcome === 'ignored' && !res.replied && (await fresh(appt.id)).status === 'confirmed' && pushes.length === 0, res);

  res = await button.handlePresenceButton({
    professionalId: PROF, settings: {}, todayISO: TODAY, send, once, push,
    message: { buttonOrListid: `${presence.RESCHEDULE_BUTTON_PREFIX}${token.presenceButtonToken(appt.id)}`, fromMe: false },
  });
  check('quem chama não diz se a conta deixa: não cancela', res.outcome === 'ignored' && (await fresh(appt.id)).status === 'confirmed');

  res = await tapReschedule(appt.id, { fromMe: true });
  check('mensagem enviada pela própria conta: passa direto', res.outcome === 'none' && (await fresh(appt.id)).status === 'confirmed');
  res = await tapReschedule(appt.id, { isGroup: true });
  check('mensagem de grupo: passa direto', res.outcome === 'none');
  res = await tapReschedule(appt.id, { buttonOrListid: '', vote: '', text: 'Reagendar', messageType: 'Conversation' });
  check('quem DIGITA "Reagendar" não cancela nada', res.outcome === 'none' && (await fresh(appt.id)).status === 'confirmed');

  const good = token.presenceButtonToken(appt.id)!;
  const bad = good.slice(0, -1) + (good.endsWith('A') ? 'B' : 'A');
  res = await tapReschedule(appt.id, { buttonOrListid: `${presence.RESCHEDULE_BUTTON_PREFIX}${bad}` });
  check('assinatura adulterada: ignorado', res.outcome === 'ignored' && (await fresh(appt.id)).status === 'confirmed');
  res = await tapReschedule(appt.id, {}, { professionalId: OTHER });
  check('toque que chegou pelo WhatsApp de outra conta: ignorado', res.outcome === 'ignored' && (await fresh(appt.id)).status === 'confirmed' && pushes.length === 0, res);

  sentTo.length = 0;
  res = await tapReschedule(appt.id, {}, { bookingUrl: null });
  check('conta sem link de agenda: libera e pede para responder por ali', res.outcome === 'rescheduled' && sentTo.length === 1 && !/https?:/.test(sentTo[0].text) && sentTo[0].text.includes('é só responder por aqui'), sentTo);
}
{
  sentTo.length = 0; pushes.length = 0;
  const cancelado = await book({ status: 'cancelled' });
  let res = await tapReschedule(cancelado.id);
  check('horário cancelado por ela: não mexe, responde com o link da agenda', res.outcome === 'reschedule-inactive' && res.replied && sentTo[0]?.text === `Este horário não está mais ativo. Para marcar um novo, é por aqui:\n${AGENDA}` && pushes.length === 0, { res, sentTo });
  const finalizado = await book({ status: 'completed' });
  res = await tapReschedule(finalizado.id);
  check('atendimento finalizado: não cancela', res.outcome === 'reschedule-inactive' && (await fresh(finalizado.id)).status === 'completed');
  const passado = await book({ date: YESTERDAY });
  res = await tapReschedule(passado.id);
  check('horário de ontem: não cancela', res.outcome === 'reschedule-inactive' && (await fresh(passado.id)).status === 'confirmed');

  // Hoje: antes da hora ainda dá; depois que o horário começou, não.
  const hojeTarde = await book({ date: TODAY });
  await dbService.updateAppointmentSchedule(hojeTarde.id, TODAY, '16:00:00', '16:30:00');
  res = await tapReschedule(hojeTarde.id, {}, { now: NOON });
  check('hoje, antes da hora: libera', res.outcome === 'rescheduled' && (await fresh(hojeTarde.id)).status === 'cancelled', res);
  const hojeCedo = await book({ date: TODAY });
  await dbService.updateAppointmentSchedule(hojeCedo.id, TODAY, '09:00:00', '09:30:00');
  res = await tapReschedule(hojeCedo.id, {}, { now: NOON });
  check('hoje, depois que o horário começou: não cancela', res.outcome === 'reschedule-inactive' && (await fresh(hojeCedo.id)).status === 'confirmed', res);

  const chegou = await book({ date: TODAY });
  await dbService.updateAppointmentSchedule(chegou.id, TODAY, '18:00:00', '18:30:00');
  await reception.markArrival(PROF, chegou.id, true, { push: async () => 0 });
  res = await tapReschedule(chegou.id, {}, { now: NOON });
  check('cliente que já chegou: não cancela', res.outcome === 'reschedule-inactive' && (await fresh(chegou.id)).status === 'confirmed', res);
}
{
  // O aviso falhou: o horário fica liberado do mesmo jeito e o cliente recebe o link.
  const appt = await book();
  sentTo.length = 0;
  const res = await button.handlePresenceButton({
    professionalId: PROF, settings: {}, todayISO: TODAY, send, once,
    push: async () => { throw new Error('sem aparelho'); },
    reschedule: async () => ({ on: true, bookingUrl: AGENDA }),
    message: { buttonOrListid: `${presence.RESCHEDULE_BUTTON_PREFIX}${token.presenceButtonToken(appt.id)}`, fromMe: false },
  });
  check('aviso falhou: libera e responde mesmo assim', res.outcome === 'rescheduled' && res.replied && (await fresh(appt.id)).status === 'cancelled', res);
}

// ---------------------------------------------------------------------------
section('REAGENDAR · as regras do horário');
{
  const base = { status: 'confirmed' as const, date: TOMORROW, start_time: '14:00:00', arrived_at: null, deleted_at: null, cancellation_reason: null };
  check('confirmado, de amanhã: dá', reception.rescheduleStateOf(base, TODAY, '12:00') === 'open');
  check('pendente: dá', reception.rescheduleStateOf({ ...base, status: 'pending' }, TODAY, '12:00') === 'open');
  check('na lixeira: não', reception.rescheduleStateOf({ ...base, deleted_at: 'x' }, TODAY, '12:00') === 'inactive');
  check('cancelado por ela: não', reception.rescheduleStateOf({ ...base, status: 'cancelled', cancellation_reason: 'imprevisto' }, TODAY) === 'inactive');
  check('cancelado pelo próprio pedido: já pediu', reception.rescheduleStateOf({ ...base, status: 'cancelled', cancellation_reason: reception.RESCHEDULE_REASON }, TODAY) === 'requested');
  check('falta: não', reception.rescheduleStateOf({ ...base, status: 'no_show' }, TODAY) === 'inactive');
  check('hoje às 14h, agora 13h59: dá', reception.rescheduleStateOf({ ...base, date: TODAY }, TODAY, '13:59') === 'open');
  check('hoje às 14h, agora 14h00: não', reception.rescheduleStateOf({ ...base, date: TODAY }, TODAY, '14:00') === 'inactive');
  check('hora de São Paulo, não a do servidor', reception.timeInSaoPaulo(new Date('2026-12-18T15:07:00Z')) === '12:07' && reception.timeInSaoPaulo(new Date('2026-12-19T02:30:00Z')) === '23:30', [reception.timeInSaoPaulo(new Date('2026-12-18T15:07:00Z')), reception.timeInSaoPaulo(new Date('2026-12-19T02:30:00Z'))]);
  check('meia-noite sai como 00, não 24', reception.timeInSaoPaulo(new Date('2026-12-18T03:05:00Z')) === '00:05', reception.timeInSaoPaulo(new Date('2026-12-18T03:05:00Z')));

  const direct = await book();
  const res = await reception.requestRescheduleByClient(direct.id, TODAY, { push: async () => 1 });
  check('pedido direto (página do link): libera e conta o aviso', res.success && res.state === 'rescheduled' && res.notified === 1 && (await fresh(direct.id)).status === 'cancelled', res);
  const again = await reception.requestRescheduleByClient(direct.id, TODAY, { push: async () => 1 });
  check('pedir de novo: já pediu, sem novo aviso', again.success && again.state === 'already' && again.notified === 0, again);
  const missing = await reception.requestRescheduleByClient('nao-existe', TODAY, { push: async () => 1 });
  check('horário que não existe: inativo', !missing.success && missing.state === 'inactive');

  // Ela reativa o horário no painel: o pedido antigo não fica grudado.
  await dbService.updateAppointmentStatus(direct.id, 'confirmed');
  const back = await fresh(direct.id);
  check('reativado no painel: volta a valer e dá para pedir de novo', back.status === 'confirmed' && !back.cancellation_reason && reception.rescheduleStateOf(back, TODAY, '00:00') === 'open', back.cancellation_reason);
}

// ---------------------------------------------------------------------------
section('RESPOSTAS · texto fixo');
{
  check('confirmou', button.presenceButtonReply('confirmed', { date: '2026-12-18', start_time: '14:00:00' }) === 'Presença confirmada. Esperamos você dia 18/12 às 14:00.');
  check('inativo', button.presenceButtonReply('inactive', null) === 'Este horário não está mais ativo. Se quiser marcar outro, é só responder por aqui.');
  check('toque repetido, botão de fora e falha: sem resposta', button.presenceButtonReply('already', { date: '2026-12-18', start_time: '14:00:00' }) === null && button.presenceButtonReply('ignored') === null && button.presenceButtonReply('error') === null);
  const all = [button.presenceButtonReply('confirmed', { date: '2026-12-18', start_time: '14:00:00' })!, button.presenceButtonReply('inactive')!, presence.PRESENCE_BUTTON_LINE, presence.PRESENCE_BUTTON_FALLBACK, presence.PRESENCE_BUTTON_LABEL];
  check('sem emoji em nenhum texto', all.every(t => !/\p{Extended_Pictographic}/u.test(t)));
  const quando = { date: '2026-12-18', start_time: '14:00:00' };
  check('reagendou, com o link da agenda', button.presenceButtonReply('rescheduled', quando, { bookingUrl: 'https://x.test/agendar/bia' }) === 'Tudo bem. Seu horário do dia 18/12 às 14:00 foi liberado.\n\nEscolha o novo por aqui:\nhttps://x.test/agendar/bia');
  check('reagendou, conta sem link', button.presenceButtonReply('rescheduled', quando) === 'Tudo bem. Seu horário do dia 18/12 às 14:00 foi liberado. Para marcar o novo, é só responder por aqui.');
  check('reagendar num horário inativo: manda o link', button.presenceButtonReply('reschedule-inactive', null, { bookingUrl: 'https://x.test/agendar/bia' }) === 'Este horário não está mais ativo. Para marcar um novo, é por aqui:\nhttps://x.test/agendar/bia');
  check('reagendar inativo, sem link: a mesma frase do confirmar', button.presenceButtonReply('reschedule-inactive') === button.presenceButtonReply('inactive'));
  check('toque repetido em reagendar: sem resposta', button.presenceButtonReply('reschedule-already', quando, { bookingUrl: 'https://x.test' }) === null);
  check('confirmar não leva link nenhum, mesmo se vier um', button.presenceButtonReply('confirmed', quando, { bookingUrl: 'https://x.test/agendar/bia' }) === 'Presença confirmada. Esperamos você dia 18/12 às 14:00.');
  const novos = [button.presenceButtonReply('rescheduled', quando, { bookingUrl: 'https://x.test' })!, button.presenceButtonReply('rescheduled', quando)!, presence.PRESENCE_BUTTONS_LINE, presence.PRESENCE_BUTTONS_FALLBACK, presence.RESCHEDULE_BUTTON_LABEL, reception.RESCHEDULE_REASON];
  check('sem emoji nos textos novos', novos.every(t => !/\p{Extended_Pictographic}/u.test(t)));
}

// ---------------------------------------------------------------------------
section('CONFIGURAÇÃO · a chave fica guardada, desligada por padrão');
{
  const before = await dbService.getSettingsByProfessional(PROF);
  check('desligado por padrão', !before?.reception_button);
  await dbService.upsertSettings({ professional_id: PROF, reception_enabled: true, reception_button: true });
  const on = await dbService.getSettingsByProfessional(PROF);
  check('liga e fica guardado', on?.reception_enabled === true && on?.reception_button === true);
  await dbService.upsertSettings({ professional_id: PROF, reception_button: false });
  const off = await dbService.getSettingsByProfessional(PROF);
  check('desligar o botão não desliga a recepção', off?.reception_enabled === true && off?.reception_button === false);
  check('reagendar: quem nunca mexeu conta como ligado (só `false` desliga)', before?.reception_reschedule !== false && off?.reception_reschedule !== false);
  await dbService.upsertSettings({ professional_id: PROF, reception_reschedule: false });
  const noReschedule = await dbService.getSettingsByProfessional(PROF);
  check('desligar o reagendar fica guardado e não mexe no resto', noReschedule?.reception_reschedule === false && noReschedule?.reception_enabled === true && noReschedule?.reception_button === false);
  await dbService.upsertSettings({ professional_id: PROF, reception_reschedule: true });
  check('ligar de novo fica guardado', (await dbService.getSettingsByProfessional(PROF))?.reception_reschedule === true);
}

console.log(`\n${passed} ok, ${failed} falharam`);
process.exit(failed ? 1 : 0);
