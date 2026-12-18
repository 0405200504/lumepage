// Harness de testes da AGENDA COMPLETA E COLORIDA:
//   - o tipo de cada coisa na grade (é ele que escolhe a cor);
//   - a paleta "por serviço" (estável, de 1 a 8);
//   - a legenda que conta e filtra por situação, e o que a grade mostra;
//   - os pontinhos de cada dia nos calendários pequenos;
//   - o que dá para fazer com um horário (a mesma regra em Agendamentos e na Agenda);
//   - a busca da lista;
//   - as CORES: cada bloco tem texto legível sobre o próprio fundo, no claro e
//     no escuro, os tipos não se confundem entre si e as duas cópias do tema
//     escuro em tokens.css dizem a mesma coisa.
//
// Só regras puras e leitura de arquivo: não usa banco, rede nem .env.
//
// Como rodar:
//   node scripts/test-agenda.mts
//
import { createJiti } from 'jiti';
import { readFileSync } from 'node:fs';

const ROOT = process.cwd();
const jiti = createJiti(ROOT + '/', { alias: { '@': ROOT }, interopDefault: false });

const kinds = await jiti.import('@/lib/appointments/agenda-kinds') as typeof import('../lib/appointments/agenda-kinds');
const rows = await jiti.import('@/lib/appointments/row-actions') as typeof import('../lib/appointments/row-actions');

let passed = 0, failed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ok  ${name}`); }
  else { failed++; console.log(`  FALHOU  ${name}${detail !== undefined ? ` → ${JSON.stringify(detail)}` : ''}`); }
}
const section = (t: string) => console.log(`\n== ${t} ==`);
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

type Status = 'pending' | 'confirmed' | 'completed' | 'cancelled' | 'no_show';
const appt = (over: Partial<{
  status: Status; date: string; start_time: string; end_time: string;
  client_confirmed_at: string | null; arrived_at: string | null;
  service_id: string; service_ids: string[] | null; client_name: string; client_whatsapp: string;
}> = {}) => ({
  status: 'confirmed' as Status, date: '2026-12-18', start_time: '14:00:00', end_time: '14:45:00',
  client_confirmed_at: null, arrived_at: null, service_id: 's1', service_ids: null,
  client_name: 'Ana Paula Souza', client_whatsapp: '5511999990001',
  ...over,
});
const TODAY = '2026-12-18';
const NOW = '2026-12-18T12:00:00.000Z';

/* ───────────────────────── o tipo de cada coisa ───────────────────────── */
section('Tipo do agendamento (é ele que escolhe a cor)');
{
  for (const st of ['pending', 'confirmed', 'completed', 'cancelled', 'no_show'] as Status[]) {
    check(`sem recepção, "${st}" é o próprio status`, kinds.appointmentKind(appt({ status: st }), false) === st);
  }
  check('recepção ligada: confirmado sem marca continua "confirmed"', kinds.appointmentKind(appt(), true) === 'confirmed');
  check('recepção ligada: cliente confirmou', kinds.appointmentKind(appt({ client_confirmed_at: NOW }), true) === 'client_confirmed');
  check('recepção ligada: chegou vence cliente confirmou', kinds.appointmentKind(appt({ client_confirmed_at: NOW, arrived_at: NOW }), true) === 'arrived');
  check('recepção DESLIGADA ignora as marcas', kinds.appointmentKind(appt({ arrived_at: NOW }), false) === 'confirmed');
  check('marca velha num horário finalizado não muda o tipo', kinds.appointmentKind(appt({ status: 'completed', arrived_at: NOW }), true) === 'completed');
  check('marca num horário cancelado não muda o tipo', kinds.appointmentKind(appt({ status: 'cancelled', client_confirmed_at: NOW }), true) === 'cancelled');

  const all = ['pending', 'confirmed', 'client_confirmed', 'arrived', 'completed', 'no_show', 'cancelled', 'task', 'break', 'block', 'extra'] as const;
  check('todo tipo tem uma palavra (cor nunca vai sozinha)', all.every(k => !!kinds.KIND_LABEL[k]?.trim()), kinds.KIND_LABEL);
  check('o intervalo se chama "Intervalo", como na Disponibilidade', kinds.KIND_LABEL.break === 'Intervalo');
}

/* ───────────────────────── cor por serviço ───────────────────────── */
section('Paleta "por serviço"');
{
  const services = [
    { id: 'c', created_at: '2026-03-01T10:00:00Z' },
    { id: 'a', created_at: '2026-01-01T10:00:00Z' },
    { id: 'b', created_at: '2026-02-01T10:00:00Z' },
  ];
  const tints = kinds.serviceTints(services);
  check('o tom segue a ordem de criação, não a da lista', same(tints, { a: 1, b: 2, c: 3 }), tints);
  check('embaralhar a lista não troca a cor de ninguém', same(kinds.serviceTints([...services].reverse()), tints));
  const later = kinds.serviceTints([...services, { id: 'd', created_at: '2026-04-01T10:00:00Z' }]);
  check('criar um serviço novo não muda a cor dos antigos', later.a === 1 && later.b === 2 && later.c === 3 && later.d === 4, later);

  const many = Array.from({ length: 11 }, (_, i) => ({ id: `s${String(i).padStart(2, '0')}`, created_at: `2026-01-${String(i + 1).padStart(2, '0')}T10:00:00Z` }));
  const manyTints = kinds.serviceTints(many);
  const values = Object.values(manyTints);
  check('os tons ficam sempre entre 1 e 8', values.every(v => v >= 1 && v <= kinds.SERVICE_TINTS), values);
  check('com mais de 8 serviços, o nono repete o primeiro tom', manyTints.s08 === 1 && manyTints.s09 === 2, manyTints);
  check('datas iguais desempatam pelo id (sempre a mesma resposta)', same(
    kinds.serviceTints([{ id: 'z', created_at: 'x' }, { id: 'y', created_at: 'x' }]), { y: 1, z: 2 }));

  check('agendamento de um serviço usa o tom dele', kinds.appointmentTint({ service_id: 'b', service_ids: null }, tints) === 2);
  check('com vários serviços, vale o primeiro', kinds.appointmentTint({ service_id: 'c', service_ids: ['c', 'a'] }, tints) === 3);
  check('serviço que saiu do catálogo cai no tom 1 (não quebra)', kinds.appointmentTint({ service_id: 'sumiu', service_ids: null }, tints) === 1);
  check('pula o serviço desconhecido e usa o próximo', kinds.appointmentTint({ service_id: 'sumiu', service_ids: ['sumiu', 'b'] }, tints) === 2);

  check('a preferência só aceita "status" ou "service"', kinds.isAgendaColorBy('status') && kinds.isAgendaColorBy('service')
    && !kinds.isAgendaColorBy('local') && !kinds.isAgendaColorBy(null) && !kinds.isAgendaColorBy(undefined));
}

/* ───────────────────────── legenda que conta e filtra ───────────────────────── */
section('Legenda: contagem por situação e o que a grade mostra');
{
  const list = [
    appt({ status: 'pending' }), appt({ status: 'pending' }),
    appt({ status: 'confirmed' }), appt({ status: 'confirmed' }), appt({ status: 'confirmed' }),
    appt({ status: 'completed' }),
    appt({ status: 'no_show' }),
    appt({ status: 'cancelled' }), appt({ status: 'cancelled' }),
  ];
  const c = kinds.countByStatus(list);
  check('conta cada situação', c.pending === 2 && c.confirmed === 3 && c.completed === 1 && c.no_show === 1 && c.cancelled === 2, c);
  check('"Todos" não soma os cancelados (é o que a grade mostra)', c.all === 7, c.all);
  check('lista vazia zera tudo', same(kinds.countByStatus([]), { all: 0, pending: 0, confirmed: 0, completed: 0, cancelled: 0, no_show: 0 }));

  check('sem filtro, a grade esconde os cancelados', kinds.visibleOnGrid(list, 'all').length === 7);
  check('"Todos" bate com o que a grade mostra', kinds.visibleOnGrid(list, 'all').length === c.all);
  const onlyCancelled = list.filter(a => a.status === 'cancelled');
  check('filtro "Cancelados" MOSTRA os cancelados (antes a grade ficava vazia)', kinds.visibleOnGrid(onlyCancelled, 'cancelled').length === 2);
  check('outro filtro continua sem cancelado', kinds.visibleOnGrid(list, 'pending').every(a => a.status !== 'cancelled'));
  check('lista indefinida não quebra', kinds.visibleOnGrid(undefined, 'all').length === 0);

  check('a ordem das situações é a da vida do horário', same(kinds.STATUS_ORDER, ['pending', 'confirmed', 'completed', 'no_show', 'cancelled']));
}

/* ───────────────────────── pontinhos do dia ───────────────────────── */
section('Pontinhos de cada dia (calendário pequeno e tira da semana)');
{
  check('dia vazio não tem ponto', same(kinds.dayMarks([]), []));
  check('dia só com cancelado não tem ponto', same(kinds.dayMarks([appt({ status: 'cancelled' })]), []));
  check('um ponto por tipo, não por horário', same(kinds.dayMarks([appt(), appt(), appt()]), ['confirmed']));
  check('pendente vem primeiro (é o que pede atenção)', same(
    kinds.dayMarks([appt({ status: 'completed' }), appt(), appt({ status: 'pending' })]), ['pending', 'confirmed', 'completed']));
  check('"cliente confirmou" conta como confirmado (mesmo verde)', same(
    kinds.dayMarks([appt({ client_confirmed_at: NOW })], { receptionEnabled: true }), ['confirmed']));
  check('"chegou" tem ponto próprio com a recepção ligada', same(
    kinds.dayMarks([appt({ arrived_at: NOW }), appt()], { receptionEnabled: true }), ['arrived', 'confirmed']));
  check('lembrete do dia entra por último', same(kinds.dayMarks([appt()], { hasTask: true }), ['confirmed', 'task']));
  check('dia só com lembrete tem o ponto do lembrete', same(kinds.dayMarks([], { hasTask: true }), ['task']));
  const full = [appt({ status: 'pending' }), appt(), appt({ status: 'completed' }), appt({ status: 'no_show' })];
  check('no máximo três pontos', kinds.dayMarks(full).length === 3, kinds.dayMarks(full));
  check('sem espaço, o lembrete não some atrás dos horários', same(kinds.dayMarks(full, { hasTask: true }), ['pending', 'confirmed', 'task']));
  check('o máximo pode ser outro', kinds.dayMarks(full, { max: 2 }).length === 2);
  check('com a grade filtrada em "Cancelados", o cancelado ganha o ponto cinza', same(
    kinds.dayMarks([appt({ status: 'cancelled' })], { includeCancelled: true }), ['cancelled']));
  check('…e o lembrete do dia continua aparecendo ao lado dele', same(
    kinds.dayMarks([appt({ status: 'cancelled' })], { includeCancelled: true, hasTask: true }), ['cancelled', 'task']));
}

section('Pontinhos no modo "por serviço"');
{
  const tints = { a: 1, b: 2, c: 3, d: 4 };
  const of = (service_id: string, status: Status = 'confirmed') => ({ service_id, service_ids: null, status });
  check('um ponto por serviço do dia, na ordem da paleta', same(
    kinds.dayServiceMarks([of('c'), of('a'), of('c')], tints), [{ kind: 'confirmed', tint: 1 }, { kind: 'confirmed', tint: 3 }]));
  check('cancelado não deixa ponto', same(kinds.dayServiceMarks([of('a', 'cancelled')], tints), []));
  check('lembrete entra por último, na cor dele', same(
    kinds.dayServiceMarks([of('b')], tints, { hasTask: true }), [{ kind: 'confirmed', tint: 2 }, { kind: 'task' }]));
  const four = [of('a'), of('b'), of('c'), of('d')];
  check('no máximo três pontos', kinds.dayServiceMarks(four, tints).length === 3);
  check('sem espaço, o lembrete continua aparecendo', same(
    kinds.dayServiceMarks(four, tints, { hasTask: true }), [{ kind: 'confirmed', tint: 1 }, { kind: 'confirmed', tint: 2 }, { kind: 'task' }]));
  check('dia vazio não tem ponto', same(kinds.dayServiceMarks(undefined, tints), []));
  check('com a grade filtrada em "Cancelados", o cancelado deixa o ponto do serviço dele', same(
    kinds.dayServiceMarks([of('b', 'cancelled')], tints, { includeCancelled: true }), [{ kind: 'confirmed', tint: 2 }]));
}

/* ───────────────────────── o que dá para fazer ───────────────────────── */
section('O que dá para fazer com um horário (igual nas duas telas)');
{
  const f = (over: Parameters<typeof appt>[0], receptionOn = false) =>
    rows.appointmentActionFlags(appt(over), { receptionOn, todayISO: TODAY });

  const pending = f({ status: 'pending' });
  check('pendente: confirmar, falta, cancelar e lembrete', pending.confirm && pending.noShow && pending.cancel && pending.reminder && !pending.finish, pending);
  const confirmed = f({ status: 'confirmed' });
  check('confirmado: finalizar, falta, cancelar e lembrete', confirmed.finish && confirmed.noShow && confirmed.cancel && confirmed.reminder && !confirmed.confirm, confirmed);
  const completed = f({ status: 'completed' });
  check('finalizado: só o lembrete (como na lista)', completed.reminder && !completed.confirm && !completed.finish && !completed.noShow && !completed.cancel, completed);
  const noShow = f({ status: 'no_show' });
  check('falta: nenhuma ação de situação nem lembrete', !noShow.reminder && !noShow.confirm && !noShow.finish && !noShow.noShow && !noShow.cancel, noShow);
  const cancelled = f({ status: 'cancelled' });
  check('cancelado: nenhuma ação de situação nem lembrete', !cancelled.reminder && !cancelled.confirm && !cancelled.finish && !cancelled.noShow && !cancelled.cancel, cancelled);

  check('recepção desligada: sem os botões dela', !confirmed.toggleArrived && !confirmed.toggleClientConfirmed);
  const today = f({}, true);
  check('recepção, confirmado de HOJE: "chegou" e "cliente confirmou"', today.toggleArrived && today.toggleClientConfirmed, today);
  const tomorrow = f({ date: '2026-12-19' }, true);
  check('recepção, amanhã: só "cliente confirmou" (ninguém chega antes do dia)', !tomorrow.toggleArrived && tomorrow.toggleClientConfirmed, tomorrow);
  const yesterday = f({ date: '2026-12-17' }, true);
  check('recepção, ontem: nenhum dos dois', !yesterday.toggleArrived && !yesterday.toggleClientConfirmed, yesterday);
  const arrivedYesterday = f({ date: '2026-12-17', arrived_at: NOW }, true);
  check('chegada já marcada continua podendo ser desmarcada', arrivedYesterday.toggleArrived, arrivedYesterday);
  const pendingToday = f({ status: 'pending' }, true);
  check('recepção não marca horário pendente (só confirmado)', !pendingToday.toggleArrived && !pendingToday.toggleClientConfirmed, pendingToday);
  const doneToday = f({ status: 'completed', arrived_at: NOW }, true);
  check('recepção não aparece em horário finalizado', !doneToday.toggleArrived && !doneToday.toggleClientConfirmed, doneToday);
}

section('Duração e horário de término');
{
  check('duração real = fim − início', rows.appointmentDurationMin(appt()) === 45);
  check('encaixe mais longo que o serviço é respeitado', rows.appointmentDurationMin(appt({ start_time: '09:00:00', end_time: '11:30:00' })) === 150);
  check('horário invertido não dá número negativo', rows.appointmentDurationMin(appt({ start_time: '10:00:00', end_time: '09:00:00' })) === 0);
  check('soma minutos', rows.addMinutesToTime('14:00', 45) === '14:45');
  check('vira a hora', rows.addMinutesToTime('09:50', 25) === '10:15');
  check('vira o dia', rows.addMinutesToTime('23:30', 60) === '00:30');
  check('aceita horário com segundos', rows.addMinutesToTime('08:15:00', 30) === '08:45');
  check('zero minutos devolve o mesmo horário', rows.addMinutesToTime('07:05', 0) === '07:05');
}

section('Trocar a situação à mão (campo "Situação" do editar): o mesmo caminho dos botões');
{
  const steps = rows.statusChangeSteps;
  check('sem mudança, nenhum passo', same(steps('confirmed', 'confirmed'), []));
  check('pendente → confirmado: a troca comum', same(steps('pending', 'confirmed'), [{ via: 'status', status: 'confirmed' }]));
  check('confirmado → cancelado: a troca comum (é ela que limpa recepção e Google Agenda)', same(steps('confirmed', 'cancelled'), [{ via: 'status', status: 'cancelled' }]));
  check('cancelado → confirmado: a troca comum (é ela que apaga o motivo)', same(steps('cancelled', 'confirmed'), [{ via: 'status', status: 'confirmed' }]));
  check('confirmado → finalizado: a troca comum', same(steps('confirmed', 'completed'), [{ via: 'status', status: 'completed' }]));
  check('finalizado → confirmado: desfaz a comanda', same(steps('completed', 'confirmed'), [{ via: 'reopen', status: 'confirmed' }]));
  check('finalizado → pendente: desfaz a comanda', same(steps('completed', 'pending'), [{ via: 'reopen', status: 'pending' }]));
  check('finalizado → falta: desfaz a comanda e só então marca a falta',
    same(steps('completed', 'no_show'), [{ via: 'reopen', status: 'confirmed' }, { via: 'status', status: 'no_show' }]));
  check('finalizado → cancelado: desfaz a comanda e só então cancela',
    same(steps('completed', 'cancelled'), [{ via: 'reopen', status: 'confirmed' }, { via: 'status', status: 'cancelled' }]));
  const all: Status[] = ['pending', 'confirmed', 'completed', 'cancelled', 'no_show'];
  check('toda troca termina na situação pedida',
    all.every(from => all.every(to => from === to || steps(from, to).at(-1)?.status === to)));
  check('só sai de "finalizado" quem passa pelo desfazer da comanda',
    all.every(from => all.every(to => steps(from, to).some((x: { via: string }) => x.via === 'reopen') === (from === 'completed' && to !== 'completed'))));
}

section('Busca da lista (cliente, WhatsApp ou serviço)');
{
  const a = { ...appt(), service: { name: 'Design de Sobrancelhas' } };
  const m = (term: string, label?: string) => rows.matchesAppointmentSearch(a, term, label);
  check('busca vazia traz tudo', m('') && m('   '));
  check('pelo nome, sem ligar para maiúscula', m('ana') && m('SOUZA') && m('paula so'));
  check('pelo serviço principal', m('sobrancelha'));
  check('pelo segundo serviço do horário', m('limpeza', 'Design de Sobrancelhas + Limpeza de Pele'));
  check('pelo WhatsApp só com números', m('99999') && m('5511'));
  check('pelo WhatsApp digitado com parênteses e traço', m('(11) 99999-0001'));
  check('nome que não existe não traz nada', !m('beatriz'));
  check('letras com um número não varrem os telefones', !m('bia 9'));
  check('número que não está no telefone não traz nada', !m('8888'));
  check('horário sem WhatsApp não quebra', !rows.matchesAppointmentSearch({ client_name: 'Rui', client_whatsapp: '' }, '99'));
}

/* ───────────────────────── as cores ───────────────────────── */
section('Cores: texto legível, tipos distintos, tema escuro em dia');

type Rgb = [number, number, number];
const hexToRgb = (hex: string): Rgb => {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? h.split('').map(c => c + c).join('') : h;
  return [0, 2, 4].map(i => parseInt(full.slice(i, i + 2), 16) / 255) as Rgb;
};
const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toGamma = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
const clamp01 = (n: number) => Math.min(1, Math.max(0, n));
// sRGB ↔ OKLab (Björn Ottosson) — o espaço em que o CSS faz `color-mix(in oklab, …)`.
const toOklab = ([r, g, b]: Rgb): Rgb => {
  const [lr, lg, lb] = [toLinear(r), toLinear(g), toLinear(b)];
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  return [
    0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s,
  ];
};
const fromOklab = ([L, a, b]: Rgb): Rgb => {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.2914855480 * b) ** 3;
  return [
    clamp01(toGamma(+4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s)),
    clamp01(toGamma(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s)),
    clamp01(toGamma(-0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s)),
  ];
};
/** `color-mix(in oklab, a p%, b)` */
const mix = (a: Rgb, p: number, b: Rgb): Rgb => {
  const [x, y] = [toOklab(a), toOklab(b)];
  return fromOklab([0, 1, 2].map(i => x[i] * p + y[i] * (1 - p)) as Rgb);
};
const luminance = ([r, g, b]: Rgb) => 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
const contrast = (x: Rgb, y: Rgb) => {
  const [hi, lo] = [luminance(x), luminance(y)].sort((p, q) => q - p);
  return (hi + 0.05) / (lo + 0.05);
};
const distance = (x: Rgb, y: Rgb) => Math.hypot(...toOklab(x).map((v, i) => v - toOklab(y)[i]));

const css = readFileSync(`${ROOT}/app/styles/tokens.css`, 'utf8');
/** Variáveis declaradas num trecho do arquivo, já resolvendo `var(--outra)`. */
function varsOf(chunk: string, base: Record<string, string> = {}): Record<string, string> {
  const out: Record<string, string> = { ...base };
  for (const m of chunk.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) out[m[1]] = m[2].trim();
  const resolve = (v: string, depth = 0): string => {
    const ref = /^var\((--[\w-]+)\)$/.exec(v);
    return ref && depth < 8 && out[ref[1]] ? resolve(out[ref[1]], depth + 1) : v;
  };
  for (const k of Object.keys(out)) out[k] = resolve(out[k]);
  return out;
}
const darkAt = css.indexOf("[data-theme='dark'] {");
const systemAt = css.indexOf('@media (prefers-color-scheme: dark)');
check('tokens.css tem o tema claro, o escuro e a cópia do "seguir o sistema"', darkAt > 0 && systemAt > darkAt);
const light = varsOf(css.slice(0, darkAt));
const dark = varsOf(css.slice(darkAt, systemAt), light);
const system = varsOf(css.slice(systemAt), light);

const KIND_VARS = ['pending', 'confirmed', 'arrived', 'completed', 'noshow', 'cancelled', 'task', 'break', 'block', 'extra'].map(k => `--agenda-${k}`);
const TINT_VARS = Array.from({ length: 8 }, (_, i) => `--agenda-s${i + 1}`);
const MIX_VARS = ['--agenda-fill', '--agenda-edge', '--agenda-ink'];
const pct = (v: string) => parseFloat(v) / 100;
const isHex = (v?: string) => !!v && /^#[0-9a-f]{6}$/i.test(v);

for (const [name, theme] of [['claro', light], ['escuro', dark]] as const) {
  const missing = [...KIND_VARS, ...TINT_VARS].filter(v => !isHex(theme[v]));
  check(`tema ${name}: todas as cores da agenda existem`, missing.length === 0, missing);
  check(`tema ${name}: as três medidas da mistura existem`, MIX_VARS.every(v => /^\d+(\.\d+)?%$/.test(theme[v] || '')), MIX_VARS.map(v => theme[v]));
  if (missing.length) continue;

  const surface = hexToRgb(theme['--color-surface']);
  const heading = hexToRgb(theme['--color-heading']);
  const [fill, ink] = [pct(theme['--agenda-fill']), pct(theme['--agenda-ink'])];

  // O texto do bloco sobre o fundo do próprio bloco: é assim que se lê o nome da cliente.
  const weak: string[] = [];
  let lowest = 99;
  for (const v of [...KIND_VARS, ...TINT_VARS]) {
    const base = hexToRgb(theme[v]);
    const ratio = contrast(mix(base, ink, heading), mix(base, fill, surface));
    lowest = Math.min(lowest, ratio);
    if (ratio < 4.5) weak.push(`${v} ${ratio.toFixed(2)}`);
  }
  check(`tema ${name}: texto do bloco sobre o fundo do bloco ≥ 4,5 (pior caso ${lowest.toFixed(2)})`, weak.length === 0, weak);

  // O mesmo tom de texto sobre a superfície lisa (ícone da ficha, "+2 tarefas" no mês).
  const weakOnSurface = [...KIND_VARS, ...TINT_VARS]
    .map(v => [v, contrast(mix(hexToRgb(theme[v]), ink, heading), surface)] as const)
    .filter(([, r]) => r < 4.5).map(([v, r]) => `${v} ${r.toFixed(2)}`);
  check(`tema ${name}: texto do tom sobre a superfície lisa ≥ 4,5`, weakOnSurface.length === 0, weakOnSurface);

  // O bloco precisa se destacar do fundo branco/escuro do cartão: senão não é "colorido".
  const faint = KIND_VARS.filter(v => v !== '--agenda-cancelled')
    .map(v => [v, distance(mix(hexToRgb(theme[v]), fill, surface), surface)] as const)
    .filter(([, d]) => d < 0.03).map(([v, d]) => `${v} ${d.toFixed(3)}`);
  check(`tema ${name}: o fundo de cada bloco se distingue da superfície`, faint.length === 0, faint);

  // Tipos diferentes não podem parecer a mesma cor (comparando os fundos pintados).
  const close: string[] = [];
  for (let i = 0; i < KIND_VARS.length; i++) {
    for (let j = i + 1; j < KIND_VARS.length; j++) {
      const d = distance(hexToRgb(theme[KIND_VARS[i]]), hexToRgb(theme[KIND_VARS[j]]));
      if (d < 0.07) close.push(`${KIND_VARS[i]} × ${KIND_VARS[j]} ${d.toFixed(3)}`);
    }
  }
  check(`tema ${name}: nenhum par de tipos tem cores parecidas demais`, close.length === 0, close);

  const closeTints: string[] = [];
  for (let i = 0; i < TINT_VARS.length; i++) {
    for (let j = i + 1; j < TINT_VARS.length; j++) {
      const d = distance(hexToRgb(theme[TINT_VARS[i]]), hexToRgb(theme[TINT_VARS[j]]));
      if (d < 0.07) closeTints.push(`${TINT_VARS[i]} × ${TINT_VARS[j]} ${d.toFixed(3)}`);
    }
  }
  check(`tema ${name}: os oito tons de serviço são distintos entre si`, closeTints.length === 0, closeTints);

  // No modo "por serviço", um agendamento não pode parecer lembrete, intervalo, bloqueio ou dia extra.
  const OTHER_KINDS = ['task', 'break', 'block', 'extra'].map(k => `--agenda-${k}`);
  const mistaken: string[] = [];
  for (const t of TINT_VARS) {
    for (const k of OTHER_KINDS) {
      const d = distance(hexToRgb(theme[t]), hexToRgb(theme[k]));
      if (d < 0.07) mistaken.push(`${t} × ${k} ${d.toFixed(3)}`);
    }
  }
  check(`tema ${name}: nenhum tom de serviço se parece com lembrete, intervalo, bloqueio ou dia extra`, mistaken.length === 0, mistaken);
}

// As duas cópias do tema escuro (escolhido à mão e "seguir o sistema") têm de dizer o mesmo.
const drift = [...KIND_VARS, ...TINT_VARS, ...MIX_VARS].filter(v => dark[v] !== system[v]);
check('as duas cópias do tema escuro têm as mesmas cores da agenda', drift.length === 0, drift);
check('o escuro não é cópia do claro (cores próprias)', KIND_VARS.some(v => dark[v] !== light[v]));

// O estilo usa os tokens: nenhuma cor escrita à mão nas classes da agenda.
const globals = readFileSync(`${ROOT}/app/globals.css`, 'utf8');
const agStart = globals.indexOf('AGENDA COLORIDA');
const agBlock = agStart >= 0 ? globals.slice(agStart, globals.indexOf('\n}\n', agStart) + 3) : '';
check('as classes da agenda existem em globals.css', agBlock.includes('.ag-block') && agBlock.includes('.ag-hatch'));
check('as classes da agenda não têm cor escrita à mão (só tokens)', !/#[0-9a-f]{3,8}\b/i.test(agBlock), agBlock.match(/#[0-9a-f]{3,8}\b/gi));
check('as classes da agenda ficam em @layer components', /@layer components\s*\{[\s\S]*\.ag-block/.test(agBlock));
for (const kind of ['pending', 'confirmed', 'client_confirmed', 'arrived', 'completed', 'no_show', 'cancelled', 'task', 'break', 'block', 'extra']) {
  check(`a classe pinta o tipo "${kind}"`, agBlock.includes(`[data-kind='${kind}']`));
}

console.log(`\n${passed} ok, ${failed} falharam`);
process.exit(failed ? 1 : 0);
