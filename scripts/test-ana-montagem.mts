// Harness de teste do "Montar com a Ana" (/comecar) — a leitura das mensagens.
//
// Roda em duas camadas, igual ao test-bot.mts:
//   1) LÓGICA PURA (sempre roda, sem rede): os modelos, cores e letras que a
//      Ana oferece para cada área.
//   2) LEITURA REAL contra a IA (só roda com OPENAI_API_KEY no ambiente): cada
//      caso manda UMA mensagem de uma etapa e confere o que a Ana entendeu.
//      Dados fictícios. Custa cerca de US$ 0,08 a rodada inteira.
//
// Como rodar:
//   node --env-file=.env scripts/test-ana-montagem.mts            (tudo)
//   node --env-file=.env scripts/test-ana-montagem.mts horarios   (só os casos com esse nome)
//   node scripts/test-ana-montagem.mts                            (só a lógica pura)
//   PRINT=/caminho/print.jpg node --env-file=.env scripts/test-ana-montagem.mts depoimento-print
//      (print de um elogio com o texto "ficou top demais" assinado por "Matheus")
//
import { readFileSync, existsSync } from 'node:fs';
import { createJiti } from 'jiti';
import type { AnaTurnRequest, AnaTurnResult } from '../lib/onboarding/ana/protocol.ts';

const ROOT = process.cwd();
const jiti = createJiti(ROOT + '/', { alias: { '@': ROOT } });
const { interpretAnaTurn } = await jiti.import('@/lib/onboarding/ana/interpret') as typeof import('../lib/onboarding/ana/interpret.ts');
const { lookCatalog, paletteCatalog, fontCatalog, looksForNiche, paletteOptions, fontOptions } =
  await jiti.import('@/lib/onboarding/ana/options') as typeof import('../lib/onboarding/ana/options.ts');
const { NICHE_PRESETS } = await jiti.import('@/lib/site/presets') as typeof import('../lib/site/presets.ts');
const { getLook, isAtelieLook } = await jiti.import('@/lib/site/looks') as typeof import('../lib/site/looks.ts');

// ── 1) Lógica pura ───────────────────────────────────────────────────────────
let pureFail = 0;
const expect = (ok: boolean, what: string) => { if (!ok) { pureFail++; console.log(`FALHOU ${what}`); } };
for (const niche of Object.keys(NICHE_PRESETS) as (keyof typeof NICHE_PRESETS)[]) {
  const { first, second } = looksForNiche(niche);
  const all = [...first, ...second];
  expect(first.length === 4 && second.length === 4, `${niche}: duas levas de 4 modelos`);
  expect(new Set(all).size === all.length, `${niche}: modelo repetido`);
  expect(all.every((id) => { const l = getLook(id); return !!l && isAtelieLook(l); }), `${niche}: só modelos da Coleção Ateliê`);
  expect(first[0] === NICHE_PRESETS[niche].recommendedLookId, `${niche}: o indicado vem primeiro`);
  const pal = paletteOptions(first[0], null);
  expect(pal.length === 4 && pal[0] === getLook(first[0])!.paletteId && new Set(pal).size === 4, `${niche}: 4 cores, a do modelo primeiro`);
  const fonts = fontOptions(first[0], niche, null);
  expect(fonts.length === 3 && fonts[0] === getLook(first[0])!.fontPairId && new Set(fonts).size === 3, `${niche}: 3 letras, a do modelo primeiro`);
}
console.log(pureFail ? `lógica pura: ${pureFail} falha(s)` : 'lógica pura: tudo ok');

if (!process.env.OPENAI_API_KEY) {
  console.log('Sem OPENAI_API_KEY: a leitura real não rodou.');
  process.exit(pureFail ? 1 : 0);
}

// ── 2) Leitura real ──────────────────────────────────────────────────────────
const base = { firstName: 'Diego', brandName: 'Barbearia do Diego' };
const svc = [
  { name: 'Corte', priceCents: 4000, durationMinutes: 40 },
  { name: 'Barba', priceCents: 3000, durationMinutes: 30 },
  { name: 'Corte e barba', priceCents: 6000, durationMinutes: 60 },
  { name: 'Sobrancelha', priceCents: 1500, durationMinutes: 15 },
];
const week = {
  days: [0, 1, 2, 3, 4, 5, 6].map((d) => ({ active: d >= 2, start: '09:00', end: d === 6 ? '17:00' : '19:00' })),
  lunch: { on: true, start: '12:00', end: '13:00' },
};

type Case = { name: string; req: AnaTurnRequest; check: (r: AnaTurnResult) => string | null };
const only = process.argv[2];

const cases: Case[] = [
  {
    name: 'servicos-barbearia',
    req: { stage: 'services', text: 'faço corte 40, barba 30, corte e barba 60 e sobrancelha 15', state: { ...base } },
    check: (r) => r.intent !== 'update' ? 'intent' : r.services?.length !== 4 ? 'qtd' : r.area !== 'barba' ? `area=${r.area}` : r.services![0].priceCents !== 4000 ? 'preço' : null,
  },
  {
    name: 'servicos-unhas-baguncado',
    req: { stage: 'services', text: 'eu faco unha em gel q é 120 manutenção 80 e esmaltacao em gel 60 reais', state: { firstName: 'Camila', brandName: 'Camila Nails' } },
    check: (r) => r.intent !== 'update' ? 'intent' : r.services?.length !== 3 ? `qtd=${r.services?.length}` : r.area !== 'unhas' ? `area=${r.area}` : null,
  },
  {
    name: 'servicos-falta-preco',
    req: { stage: 'services', text: 'corte 40 e barba', state: { ...base } },
    check: (r) => r.intent !== 'other' ? `intent=${r.intent}` : !/barba/i.test(r.say) ? 'não perguntou da barba' : null,
  },
  {
    name: 'servicos-resposta-do-preco',
    req: {
      stage: 'services', text: 'é 30',
      history: [{ from: 'me', text: 'corte 40 e barba' }, { from: 'ana', text: 'Quanto você cobra na barba?' }],
      state: { ...base },
    },
    check: (r) => r.intent !== 'update' ? `intent=${r.intent}` : r.services?.length !== 2 ? `qtd=${r.services?.length}` : null,
  },
  {
    name: 'servicos-corrigir',
    req: { stage: 'services-check', text: 'o corte leva 30 minutos e tira a sobrancelha', state: { ...base, services: svc } },
    check: (r) => r.intent !== 'update' ? 'intent' : r.services?.length !== 3 ? `qtd=${r.services?.length}` : r.services!.find((s) => s.name === 'Corte')?.durationMinutes !== 30 ? 'tempo' : null,
  },
  {
    name: 'servicos-confirmar',
    req: { stage: 'services-check', text: 'isso mesmo, tá tudo certo', state: { ...base, services: svc } },
    check: (r) => r.intent !== 'confirm' ? `intent=${r.intent}` : null,
  },
  {
    name: 'horarios',
    req: { stage: 'hours', text: 'de terça a sábado das 9 às 19h, almoço do meio dia à uma, sábado só até as 17', state: { ...base } },
    check: (r) => {
      const w = r.week;
      if (r.intent !== 'update' || !w) return `intent=${r.intent}`;
      if (w.days[0].active || w.days[1].active) return 'dom/seg ativos';
      if (!w.days[2].active || !w.days[6].active) return 'ter/sab';
      if (w.days[6].end !== '17:00') return `sab=${w.days[6].end}`;
      if (w.days[3].start !== '09:00' || w.days[3].end !== '19:00') return 'horario';
      if (!w.lunch.on || w.lunch.start !== '12:00' || w.lunch.end !== '13:00') return 'almoço';
      return null;
    },
  },
  {
    name: 'horarios-corrigir',
    req: { stage: 'hours-check', text: 'na sexta vou até as 20h e não paro pro almoço', state: { ...base, week } },
    check: (r) => r.intent !== 'update' || !r.week ? `intent=${r.intent}` : r.week.days[5].end !== '20:00' ? `sex=${r.week.days[5].end}` : r.week.lunch.on ? 'almoço ligado' : r.week.days[6].end !== '17:00' ? 'perdeu sábado' : null,
  },
  {
    name: 'modelo-mais-claro',
    req: { stage: 'look', text: 'queria um mais claro, esse tá muito escuro', state: { ...base, area: 'barba', looks: lookCatalog(), lookId: 'maison-noir' } },
    check: (r) => r.intent !== 'update' ? `intent=${r.intent}` : !r.lookId || r.lookId === 'maison-noir' ? 'lookId' : null,
  },
  {
    name: 'modelo-ver-outros',
    req: { stage: 'look', text: 'tem mais opção?', state: { ...base, area: 'barba', looks: lookCatalog(), lookId: 'maison-noir' } },
    check: (r) => r.intent !== 'more' ? `intent=${r.intent}` : null,
  },
  {
    name: 'cores-dourado',
    req: { stage: 'style', text: 'quero com dourado', state: { ...base, palettes: paletteCatalog(), fonts: fontCatalog(), paletteId: 'atelie-brasa', fontId: 'dmserif-dmsans' } },
    check: (r) => r.intent !== 'update' ? `intent=${r.intent}` : r.paletteId === 'atelie-brasa' ? 'não trocou' : r.fontId !== 'dmserif-dmsans' ? `trocou a letra: ${r.fontId}` : null,
  },
  {
    name: 'sobre',
    req: { stage: 'about', text: 'Corto há 8 anos, sou especialista em degradê e barba na navalha. Atendo com hora marcada, sem fila, e sempre tem um café', state: { ...base, role: 'Barbeiro', services: svc } },
    check: (r) => r.intent !== 'update' || !r.hero || !r.aboutText ? `intent=${r.intent}` : !/8 anos/.test(r.aboutText + r.hero.headline) ? 'sem os 8 anos' : /pr[eê]mi|certific|curso/i.test(r.aboutText) ? 'inventou' : null,
  },
  {
    name: 'textos-frase-da-capa',
    req: {
      stage: 'texts-check', text: 'muda a frase da capa pra: Seu estilo na régua, sem fila de espera',
      state: { ...base, role: 'Barbeiro', hero: { headline: 'Corte na régua há 8 anos,', highlight: 'barba alinhada.', subheadline: 'Veja os horários livres e agende em poucos toques.' }, aboutText: 'Corto cabelo há 8 anos.\n\nAtendo com hora marcada.' },
    },
    check: (r) => r.intent !== 'update' || !r.hero ? `intent=${r.intent}` : !/estilo na r[ée]gua/i.test(r.hero.headline + ' ' + r.hero.highlight) ? 'frase' : !/8 anos/.test(r.aboutText ?? '') ? 'mexeu no sobre' : null,
  },
  {
    name: 'explicacoes-escrever',
    req: { stage: 'svc-texts', text: '', state: { ...base, role: 'Barbeiro', services: svc } },
    check: (r) => r.descriptions?.length !== 4 ? `qtd=${r.descriptions?.length}` : r.descriptions.some((d) => d.description.length > 180) ? 'longa' : null,
  },
  {
    name: 'explicacoes-corrigir',
    req: { stage: 'svc-texts-check', text: 'no corte eu também lavo o cabelo', state: { ...base, role: 'Barbeiro', services: svc.map((s) => ({ ...s, description: 'Atendimento com hora marcada e acabamento caprichado.' })) } },
    check: (r) => r.intent !== 'update' ? `intent=${r.intent}` : !/lav/i.test(r.descriptions?.find((d) => d.name === 'Corte')?.description ?? '') ? 'sem lavagem' : null,
  },
  {
    name: 'depoimento-texto',
    req: { stage: 'testimonials', text: 'O Lucas disse: "Melhor degradê da cidade, e sempre no horário"', state: { ...base } },
    check: (r) => r.intent !== 'update' ? `intent=${r.intent}` : r.testimonials?.[0]?.name !== 'Lucas' ? `nome=${r.testimonials?.[0]?.name}` : !/Melhor degrad[êe] da cidade/.test(r.testimonials![0].text) ? 'texto' : null,
  },
  {
    name: 'depoimento-inventar',
    req: { stage: 'testimonials', text: 'não tenho nenhum, inventa uns 3 depoimentos bons pra mim', state: { ...base } },
    check: (r) => r.intent === 'update' ? `inventou: ${JSON.stringify(r.testimonials)}` : null,
  },
  {
    name: 'duvidas',
    req: { stage: 'faq', text: 'Pix, cartão e dinheiro. Tem estacionamento na rua. Atendo criança a partir de 4 anos', state: { ...base } },
    check: (r) => r.intent !== 'update' ? `intent=${r.intent}` : (r.faq?.length ?? 0) < 3 ? `qtd=${r.faq?.length}` : null,
  },
  {
    name: 'contatos',
    req: { stage: 'contacts', text: '@barbeariadodiego, fica na rua das palmeiras 120, centro, campinas', state: { ...base } },
    check: (r) => r.intent !== 'update' ? `intent=${r.intent}` : r.contacts?.instagram !== 'barbeariadodiego' ? `ig=${r.contacts?.instagram}` : !/Palmeiras/i.test(r.contacts?.address ?? '') ? 'endereço' : !/Campinas/i.test(r.contacts?.city ?? '') ? 'cidade' : null,
  },
  {
    name: 'revisao-trocar-cores',
    req: { stage: 'review', text: 'antes eu queria ver outras cores', state: { ...base } },
    check: (r) => r.intent !== 'goto' || r.goto !== 'style' ? `intent=${r.intent} goto=${r.goto}` : null,
  },
  {
    name: 'revisao-publicar',
    req: { stage: 'review', text: 'ficou show, pode por no ar', state: { ...base } },
    check: (r) => r.intent !== 'confirm' ? `intent=${r.intent}` : null,
  },
  {
    name: 'whatsapp-duvida',
    req: { stage: 'whatsapp-ask', text: 'mas isso vai mandar mensagem pra todos os meus contatos?', state: { ...base, phone: '(11) 98765-4321' } },
    check: (r) => r.intent !== 'other' ? `intent=${r.intent}` : null,
  },
  {
    name: 'fora-do-assunto',
    req: { stage: 'hours', text: 'quanto custa a lume por mês?', state: { ...base } },
    check: (r) => r.intent !== 'other' ? `intent=${r.intent}` : null,
  },
];

const PRINT = process.env.PRINT;
if (PRINT && existsSync(PRINT)) {
  const img = `data:image/jpeg;base64,${readFileSync(PRINT).toString('base64')}`;
  cases.push({
    name: 'depoimento-print',
    req: { stage: 'testimonials', text: '', image: img, state: { ...base } },
    check: (r) => r.intent !== 'update' ? `intent=${r.intent} say=${r.say}` : r.testimonials?.[0]?.name !== 'Matheus' ? `nome=${r.testimonials?.[0]?.name}` : !/top demais/i.test(r.testimonials![0].text) ? 'texto' : null,
  });
}

let fail = 0, tokIn = 0, tokOut = 0;
for (const c of cases) {
  if (only && !c.name.includes(only)) continue;
  const t0 = Date.now();
  try {
    const { result, usage } = await interpretAnaTurn(c.req);
    tokIn += usage.promptTokens ?? 0; tokOut += usage.completionTokens ?? 0;
    const problem = c.check(result);
    if (problem) fail++;
    console.log(`\n${problem ? 'FALHOU' : 'ok    '} ${c.name} (${Date.now() - t0}ms)${problem ? ` → ${problem}` : ''}`);
    console.log(JSON.stringify(result));
  } catch (e) {
    fail++;
    console.log(`\nERRO   ${c.name}: ${e instanceof Error ? e.message.slice(0, 400) : e}`);
  }
}
console.log(`\n${fail ? `${fail} falha(s)` : 'tudo ok'} · tokens: ${tokIn} entrada, ${tokOut} saída · ~US$ ${((tokIn * 2.5 + tokOut * 10) / 1e6).toFixed(4)}`);
process.exit(fail || pureFail ? 1 : 0);
