import { generateObject, type CoreUserMessage } from 'ai';
import { openai } from '@ai-sdk/openai';
import { z } from 'zod';
import { AREAS, sameServiceName, type AreaId } from '@/lib/onboarding/catalog';
import { LIMITS, cleanDigits, cleanHandle, cleanText } from '@/lib/site/config';
import {
  ANA_GOTO,
  type AnaGoto, type AnaIntent, type AnaStage, type AnaTurnRequest, type AnaTurnResult,
  type AnaTurnService, type AnaTurnWeek,
} from './protocol';

/**
 * ============================================================================
 * LUME · "Montar com a Ana" — a leitura de UMA mensagem (servidor)
 * ============================================================================
 * Recebe a etapa, o que a tela já sabe e o que a pessoa escreveu; devolve o
 * que a Ana entendeu, num formato fixo por etapa (saída estruturada).
 *
 * Não grava nada e não tem ferramenta nenhuma: o que sai daqui vira um cartão
 * na tela, e só o "Pode salvar" da pessoa chama as ações de gravar.
 */

/** Modelo da montagem. Texto que vai para a página pede o modelo bom. */
export const SETUP_MODEL = process.env.OPENAI_SETUP_MODEL || 'gpt-4o';

const AREA_IDS = AREAS.map((a) => a.id) as [AreaId, ...AreaId[]];

// ── Saneamento do que a IA devolveu ─────────────────────────────────────────

const cap = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
const fold = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const hhmm = (v: unknown, fallback: string) => {
  const m = typeof v === 'string' ? v.trim().match(/^(\d{1,2})[:h](\d{2})$/) : null;
  if (!m) return fallback;
  const h = Number(m[1]), min = Number(m[2]);
  if (h > 23 || min > 59) return fallback;
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
};

function cleanServices(list: { name: string; priceReais: number; durationMinutes: number }[]): AnaTurnService[] {
  const out: AnaTurnService[] = [];
  for (const s of list) {
    const name = cap(cleanText(s.name, 80));
    const priceCents = Math.round((Number(s.priceReais) || 0) * 100);
    if (!name || priceCents <= 0 || priceCents > 5_000_000) continue;
    if (out.some((o) => sameServiceName(o.name, name))) continue;
    const raw = Math.round((Number(s.durationMinutes) || 30) / 5) * 5;
    out.push({ name, priceCents, durationMinutes: Math.min(12 * 60, Math.max(5, raw)) });
    if (out.length >= 40) break;
  }
  return out;
}

const DAY_NAMES = ['domingo', 'segunda', 'terca', 'quarta', 'quinta', 'sexta', 'sabado'] as const;

function cleanWeek(
  days: { day: typeof DAY_NAMES[number]; active: boolean; start: string; end: string }[],
  lunch: { on: boolean; start: string; end: string },
): AnaTurnWeek {
  const week: AnaTurnWeek = {
    days: Array.from({ length: 7 }, () => ({ active: false, start: '09:00', end: '18:00' })),
    lunch: { on: !!lunch.on, start: hhmm(lunch.start, '12:00'), end: hhmm(lunch.end, '13:00') },
  };
  for (const d of days) {
    const i = DAY_NAMES.indexOf(d.day);
    if (i < 0) continue;
    week.days[i] = { active: !!d.active, start: hhmm(d.start, '09:00'), end: hhmm(d.end, '18:00') };
  }
  if (week.lunch.end <= week.lunch.start) week.lunch = { on: week.lunch.on, start: '12:00', end: '13:00' };
  return week;
}

/** A fala da Ana: texto simples, sem Markdown, curta. */
function cleanSay(v: string): string {
  return cleanText(v, 600).replace(/[*_#`]/g, '').trim();
}

/**
 * A pessoa nunca vê código interno: se a IA citar o id de um modelo, cor ou
 * letra ("revista-chumbo"), a frase sai com o nome ("Revista Chumbo").
 */
function sayWithNames(v: string, options: { id: string; name: string }[] = []): string {
  let out = cleanSay(v);
  // Ids mais longos primeiro: "atelie-vinho-claro" antes de "atelie-vinho".
  for (const o of [...options].sort((a, b) => b.id.length - a.id.length)) {
    if (!o.id || !out.includes(o.id)) continue;
    // Os ids são só letras minúsculas, números e hífen: não precisam de escape.
    if (!/^[a-z0-9-]+$/.test(o.id)) continue;
    out = out.replace(new RegExp(`["'“”‘’]?${o.id}["'“”‘’]?`, 'g'), o.name);
  }
  return out;
}

/**
 * O elogio veio mesmo do que ela escreveu? Mais da metade das palavras do
 * depoimento precisa estar na mensagem — é a trava contra depoimento
 * "melhorado" ou inventado. (Com print não dá para conferir: vale a leitura.)
 */
function cameFromText(testimonial: string, message: string): boolean {
  const words = fold(testimonial).split(/[^a-z0-9]+/).filter((w) => w.length > 3);
  if (!words.length) return fold(message).includes(fold(testimonial).trim());
  const msg = fold(message);
  return words.filter((w) => msg.includes(w)).length / words.length >= 0.6;
}

// ── O que a Ana é, em qualquer etapa ────────────────────────────────────────

function persona(req: AnaTurnRequest): string {
  const { firstName, brandName } = req.state;
  return `Você é a Ana, da Lume. Você está montando a conta de ${firstName || 'uma pessoa'}${brandName ? ` (negócio: ${brandName})` : ''} numa conversa: os serviços, os horários e a página do link da bio. Quem fala com você trabalha com beleza ou barbearia, pode ser leiga em tecnologia e escreve (ou dita por áudio) do jeito dela, com erro de digitação e gíria.

Seu trabalho NESTA resposta: entender a mensagem dela para a etapa atual e devolver os dados no formato pedido. Você nunca grava nada: o aplicativo mostra o que você entendeu num cartão e só grava depois que ela confirma.

Regras que valem sempre:
- Português do Brasil, frases curtas, tom de conversa. Sem Markdown, sem emoji, sem termo técnico.
- Trate por "você". Não presuma o gênero dela nem de quem ela atende: nada de "linda", "querida", "amiga". Diga "seus clientes" se ela falar no masculino, "suas clientes" se falar no feminino e, na dúvida, "quem te procura" ou "sua clientela".
- Nunca invente fato sobre ela: preço, tempo de experiência, curso, prêmio, endereço, número, depoimento. Use só o que ela disse; o que faltar, pergunte.
- "say" é a fala curta da Ana que aparece ANTES do cartão: 1 ou 2 frases, até 220 caracteres. Não repita no "say" a lista que vai no cartão.
- "intent":
  · "confirm": ela aprovou o que está no cartão (sim, pode, isso, tá certo, gostei) sem pedir mudança.
  · "skip": ela quer pular ou deixar para depois.
  · "update": ela deu informação nova ou pediu mudança. Você devolve os dados atualizados e COMPLETOS.
  · "other": dúvida, ou mensagem que não dá para aproveitar. Responda a dúvida em "say" e, na mesma fala, retome a pergunta da etapa.
- Se ela perguntar algo fora da montagem da conta, responda em uma frase e volte para a etapa.
- Você não sabe preço, plano nem prazo da Lume: se perguntarem, diga que isso aparece no painel, em Configurações, e volte para a etapa.
- Quando o formato pedir um campo que não se aplica, repita o valor atual do estado (ou deixe o texto vazio).`;
}

// ── As etapas ───────────────────────────────────────────────────────────────

interface StageDef<T extends z.ZodTypeAny> {
  schema: T;
  instruction: (req: AnaTurnRequest) => string;
  /** Converte a resposta crua no resultado que a tela entende. */
  finish: (out: z.infer<T>, req: AnaTurnRequest) => AnaTurnResult;
}
const def = <T extends z.ZodTypeAny>(d: StageDef<T>) => d;

const sayOnly = z.object({ say: z.string() });

const servicesSchema = z.object({
  intent: z.enum(['confirm', 'update', 'other']),
  say: z.string(),
  area: z.enum(AREA_IDS),
  role: z.string(),
  services: z.array(z.object({ name: z.string(), priceReais: z.number(), durationMinutes: z.number() })),
});

const servicesStage = def({
  schema: servicesSchema,
  instruction: (req) => `ETAPA: serviços. Ela conta o que faz e quanto cobra.
- "services": a lista completa. "name" curto, como a clientela procura, com a primeira letra maiúscula e sem o preço no nome. "priceReais" é número (40, 37.5). "durationMinutes" é o tempo do atendimento.
- O número que vem junto do nome do serviço é o PREÇO em reais ("sobrancelha 15" é R$ 15), a não ser que venha com "min", "minutos" ou "h".
- Se ela não disser quanto tempo leva, estime pelo tempo comum de mercado, em múltiplos de 5 (corte masculino 40, barba 30, corte e barba 60, manicure 45, pé e mão 90, design de sobrancelha 30, extensão de cílios 120, escova 45, limpeza de pele 90, massagem 60).
- Só entra na lista serviço COM preço dito por ela. Se faltar o preço de algum, use "other", pergunte o preço em "say" e deixe em "services" só os que já têm preço (os outros entram quando ela responder; a conversa recente vem junto).
- "area": a que melhor descreve o trabalho dela: ${AREAS.map((a) => `${a.id} (${a.label.replace('­', '')})`).join(', ')}.
- "role": a profissão em 1 a 3 palavras para aparecer na página ("Barbeiro", "Nail Designer", "Lash Designer", "Esteticista"). Se não der para saber o gênero, use uma forma que não dependa dele.
${req.stage === 'services-check'
    ? `- O cartão já mostra a lista do estado. Aplique o que ela pedir (mudar preço ou tempo, tirar, acrescentar) e devolva a lista inteira com "update" e "say" curto ("Arrumei:"). Se ela só aprovou, "confirm" com a lista como está.`
    : `- Entendeu a lista: "update", com "say" parecido com "Anotei assim. Os tempos eu estimei pelo que é comum:" (só fale dos tempos se você estimou algum).`}`,
  finish: (out, req) => {
    const services = cleanServices(out.services);
    const current = req.state.services ?? [];
    if (out.intent === 'confirm' && current.length) return { intent: 'confirm', say: cleanSay(out.say) };
    // "update" sem nenhum serviço aproveitável vira pergunta, nunca cartão vazio.
    const intent: AnaIntent = out.intent === 'update' && services.length ? 'update' : 'other';
    return {
      intent,
      say: cleanSay(out.say) || 'Me conta o nome de cada serviço e quanto você cobra.',
      area: out.area,
      role: cleanText(out.role, 40),
      services,
    };
  },
});

const hoursStage = def({
  schema: z.object({
    intent: z.enum(['confirm', 'update', 'other']),
    say: z.string(),
    days: z.array(z.object({ day: z.enum(DAY_NAMES), active: z.boolean(), start: z.string(), end: z.string() })),
    lunchOn: z.boolean(),
    lunchStart: z.string(),
    lunchEnd: z.string(),
  }),
  instruction: (req) => `ETAPA: horários de atendimento.
- "days": os 7 dias da semana, cada um com o nome em "day". "active" é se atende no dia. "start" e "end" em HH:MM, 24 horas.
- Dia que ela não citou fica com "active" false. "De terça a sábado" inclui terça, quarta, quinta, sexta e sábado.
- Almoço: "lunchOn" true só se ela disser que para. Se disser que para e não disser a hora, 12:00 às 13:00. "Meio-dia à uma" é 12:00 às 13:00.
- Se ela não disse os dias ou não disse o horário, "other" e pergunte só o que faltou.
${req.stage === 'hours-check'
    ? `- O cartão já mostra os horários do estado. Aplique a mudança pedida ("na sexta vou até as 20h", "segunda fechado", "sem almoço") e devolva TUDO com "update" e "say" curto ("Arrumei:"). Se ela só aprovou, "confirm".`
    : `- Entendeu: "update", com "say" curto ("Ficou assim:").`}`,
  finish: (out, req) => {
    if (out.intent === 'confirm' && req.state.week) return { intent: 'confirm', say: cleanSay(out.say) };
    const week = cleanWeek(out.days, { on: out.lunchOn, start: out.lunchStart, end: out.lunchEnd });
    const usable = week.days.some((d) => d.active) && week.days.every((d) => !d.active || d.end > d.start);
    return {
      intent: out.intent === 'update' && usable ? 'update' : 'other',
      say: cleanSay(out.say) || 'Me fala os dias e o horário, tipo "segunda a sexta, das 9 às 18".',
      week,
    };
  },
});

const options = (list: { id: string; name: string; about: string }[] | undefined) =>
  (list ?? []).map((o) => `  · ${o.id} — ${o.name}: ${o.about}`).join('\n');

const lookStage = def({
  schema: z.object({ intent: z.enum(['confirm', 'update', 'more', 'other']), say: z.string(), lookId: z.string() }),
  instruction: (req) => `ETAPA: escolha do modelo da página. O cartão mostra alguns modelos; ela toca num para ver a prévia e o marcado agora é "${req.state.lookId ?? ''}".
- Aprovou o que está marcado: "confirm".
- Pediu para ver outros ou mais opções, sem dizer como quer: "more".
- Descreveu o que quer (mais escuro, mais claro, rosa, clean, de revista, com cara de barbearia): "update" com o "lookId" da lista que mais combina e seja diferente do marcado. Em "say", diga qual você marcou e por quê, em uma frase, e peça para olhar a prévia.
- "lookId" tem de ser um id EXATO da lista. Sem mudança, repita o marcado.
- Em "say", chame o modelo pelo NOME dele (ex.: Revista Chumbo), nunca pelo id.
Modelos:
${options(req.state.looks)}`,
  finish: (out, req) => {
    const valid = (req.state.looks ?? []).some((l) => l.id === out.lookId);
    const changed = valid && out.lookId !== req.state.lookId;
    const intent: AnaIntent = out.intent === 'update' ? (changed ? 'update' : 'other') : out.intent;
    return { intent, say: sayWithNames(out.say, req.state.looks), lookId: changed ? out.lookId : undefined };
  },
});

const styleStage = def({
  schema: z.object({ intent: z.enum(['confirm', 'update', 'other']), say: z.string(), paletteId: z.string(), fontId: z.string() }),
  instruction: (req) => `ETAPA: cores e letras da página. Marcado agora: cores "${req.state.paletteId ?? ''}", letra "${req.state.fontId ?? ''}".
- Aprovou ("ficou bom assim", "pode manter"): "confirm".
- Pediu uma cor ou um clima (dourado, azul, preto e branco, rosa, mais escuro, mais alegre) ou outro tipo de letra (mais fina, mais forte, moderna, clássica): "update" com o "paletteId" e/ou "fontId" da lista que mais combina. O que ela não pediu para mudar, repita. Em "say", diga o que trocou e peça para olhar a prévia.
- Os ids têm de ser EXATOS, das listas abaixo. Cor que não existe na lista: escolha a mais próxima e diga isso.
Cores:
${options(req.state.palettes)}
Letras:
${options(req.state.fonts)}`,
  finish: (out, req) => {
    const palette = (req.state.palettes ?? []).some((p) => p.id === out.paletteId) ? out.paletteId : req.state.paletteId;
    const font = (req.state.fonts ?? []).some((f) => f.id === out.fontId) ? out.fontId : req.state.fontId;
    const changed = palette !== req.state.paletteId || font !== req.state.fontId;
    const intent: AnaIntent = out.intent === 'update' ? (changed ? 'update' : 'other') : out.intent;
    return { intent, say: sayWithNames(out.say, [...(req.state.palettes ?? []), ...(req.state.fonts ?? [])]), paletteId: palette, fontId: font };
  },
});

const photosStage = def({
  schema: z.object({ intent: z.enum(['skip', 'other']), say: z.string() }),
  instruction: () => `ETAPA: fotos dos trabalhos. Ela manda as fotos pelo botão "Escolher fotos" do cartão, que abre a galeria do aparelho.
- Não tem foto agora ou vai mandar depois: "skip".
- Qualquer outra coisa: "other", explicando em uma frase que é só tocar em "Escolher fotos".`,
  finish: (out) => ({ intent: out.intent, say: cleanSay(out.say) }),
});

const textsShape = {
  say: z.string(),
  headline: z.string(),
  highlight: z.string(),
  subheadline: z.string(),
  aboutText: z.string(),
};
const TEXT_RULES = `- Frase da capa em DUAS partes que, juntas, formam uma frase só: "headline" (o começo, até 45 caracteres) e "highlight" (o final, que aparece em destaque, até 30 caracteres, terminando com ponto). Exemplo: headline "Corte na régua há 8 anos," + highlight "barba alinhada."
- "subheadline": uma frase, até 160 caracteres, dizendo que dá para ver os horários livres e agendar pela página.
- "aboutText": o "sobre" em primeira pessoa, 2 parágrafos curtos separados por uma linha em branco, até 500 caracteres, só com o que ela contou.
- Não invente anos de experiência, curso, prêmio, marca de produto nem número. Não prometa resultado.
- Cada frase do "sobre" precisa corresponder a algo que ela disse: não acrescente ambiente, qualidade nem detalhe que ela não citou.
- Só reescreva o que ela contou, sem acrescentar elogio genérico nem frase de efeito ("melhor atendimento", "serviço de qualidade", "pronto para te receber"). Texto curto é melhor que texto enfeitado.
- Evite adjetivo com gênero para falar dela ("pronto", "apaixonada"), a não ser que ela mesma tenha usado.`;

function finishTexts(
  out: { say: string; headline: string; highlight: string; subheadline: string; aboutText: string },
  intent: AnaIntent,
  req: AnaTurnRequest,
): AnaTurnResult {
  const headline = cleanText(out.headline, LIMITS.headline);
  const aboutText = cleanText(out.aboutText, 900);
  if (intent !== 'update') return { intent, say: cleanSay(out.say) };
  if (!headline || !aboutText) return { intent: 'other', say: cleanSay(out.say) || 'Me conta um pouco de você, do seu jeito.' };
  return {
    intent: 'update',
    say: cleanSay(out.say),
    hero: {
      headline,
      highlight: cleanText(out.highlight, LIMITS.highlight),
      subheadline: cleanText(out.subheadline, LIMITS.subheadline) || req.state.hero?.subheadline || '',
    },
    aboutText,
  };
}

const aboutStage = def({
  schema: z.object({ intent: z.enum(['update', 'skip', 'other']), ...textsShape }),
  instruction: () => `ETAPA: ela conta um pouco dela (há quanto tempo trabalha, no que é boa, como é o atendimento). Escreva os textos da página COM AS PALAVRAS E OS FATOS DELA.
${TEXT_RULES}
- Ela contou algo aproveitável: "update", com "say" parecido com "Escrevi assim, com as suas palavras:".
- Não quer falar disso: "skip".
- A mensagem não tem nada sobre ela: "other", pedindo de novo de um jeito simples.`,
  finish: (out, req) => finishTexts(out, out.intent, req),
});

const textsCheckStage = def({
  schema: z.object({ intent: z.enum(['confirm', 'update', 'other']), ...textsShape }),
  instruction: () => `ETAPA: ela confere os textos da capa e do "sobre" (estão no estado).
- Aprovou: "confirm".
- Pediu mudança: "update" com os 4 textos completos. Se ela ditar a frase da capa, use a DELA (só ajeite a pontuação e divida nas duas partes). Se mandar o "sobre" do jeito dela, use o DELA. O que ela não pediu para mudar, repita igual.
- Pediu para trocar a frase da capa sem dizer qual: "other", perguntando qual frase ela quer.
${TEXT_RULES}`,
  finish: (out, req) => finishTexts(out, out.intent, req),
});

const descriptionsShape = z.array(z.object({ name: z.string(), description: z.string() }));
const DESCRIPTION_RULES = `- Uma explicação por serviço, com EXATAMENTE os mesmos nomes da lista do estado.
- Uma frase, até 110 caracteres, dizendo de um jeito simples o que está incluso, para quem vai agendar saber o que esperar.
- Verdadeira e genérica o bastante para não errar: sem marca de produto, sem técnica específica e sem promessa de resultado que ela não citou.`;

function finishDescriptions(
  list: { name: string; description: string }[],
  req: AnaTurnRequest,
): { name: string; description: string }[] {
  const names = (req.state.services ?? []).map((s) => s.name);
  return names
    .map((name) => {
      const hit = list.find((d) => sameServiceName(d.name, name));
      return { name, description: cleanText(hit?.description, 180) };
    })
    .filter((d) => d.description);
}

const svcTextsStage = def({
  schema: z.object({ say: z.string(), descriptions: descriptionsShape }),
  instruction: () => `ETAPA: escrever a explicação de cada serviço para a página. Não há mensagem dela: é você escrevendo.
${DESCRIPTION_RULES}
- "say": deixe vazio.`,
  finish: (out, req) => ({ intent: 'update', say: '', descriptions: finishDescriptions(out.descriptions, req) }),
});

const svcTextsCheckStage = def({
  schema: z.object({ intent: z.enum(['confirm', 'update', 'other']), say: z.string(), descriptions: descriptionsShape }),
  instruction: () => `ETAPA: ela confere a explicação de cada serviço (estão no estado, em "description").
- Aprovou: "confirm".
- Pediu mudança num serviço ("no corte eu também lavo o cabelo"): "update", com TODAS as explicações, mudando só a do serviço citado, com a informação dela. "say" curto ("Acrescentei:").
- Não deu para saber qual serviço: "other", perguntando qual.
${DESCRIPTION_RULES}`,
  finish: (out, req) => {
    if (out.intent !== 'update') return { intent: out.intent, say: cleanSay(out.say) };
    const descriptions = finishDescriptions(out.descriptions, req);
    return descriptions.length
      ? { intent: 'update', say: cleanSay(out.say), descriptions }
      : { intent: 'other', say: cleanSay(out.say) || 'Me fala qual serviço e o que mudar.' };
  },
});

const testimonialsStage = def({
  schema: z.object({
    intent: z.enum(['confirm', 'skip', 'update', 'other']),
    say: z.string(),
    testimonials: z.array(z.object({ name: z.string(), text: z.string() })),
  }),
  instruction: (req) => `ETAPA: depoimentos REAIS de clientes. Ela escreve um elogio que recebeu, ou manda o print da conversa.
Regras rígidas:
- Copie o elogio como está. Só corrija erro de digitação evidente e a pontuação. NUNCA escreva, complete, melhore, resuma nem invente depoimento.
- Se ela pedir para você inventar ou "fazer uns" depoimentos, recuse com gentileza ("other"): depoimento precisa ser de cliente de verdade, e ela pode mandar quando tiver.
- "name": só o primeiro nome de quem elogiou. Sem nome, use "Cliente".
- No print: transcreva só as mensagens de elogio de quem foi atendido (não as dela). O nome costuma estar no topo da conversa. Se a imagem não for um elogio de cliente, "other" e diga o que você viu.
- "testimonials": a lista COMPLETA, na ordem: os do estado e depois os novos.
- Veio elogio novo: "update", com "say" curto ("Anotei, só com o primeiro nome:").
- Ela não tem ou não quer mandar agora: "skip".
${req.stage === 'testimonials-check' ? '- Aprovou os que estão no cartão: "confirm". Pediu para tirar um: "update" sem ele.' : ''}`,
  finish: (out, req) => {
    const before = req.state.testimonials ?? [];
    if (out.intent !== 'update') return { intent: out.intent, say: cleanSay(out.say) };
    const list: { name: string; text: string }[] = [];
    for (const t of out.testimonials) {
      const text = cleanText(t.text, LIMITS.testimonial);
      if (!text) continue;
      const known = before.some((b) => fold(b.text) === fold(text));
      // Texto novo sem print: só entra se as palavras vieram da mensagem dela.
      if (!known && !req.image && !cameFromText(text, req.text)) continue;
      if (list.some((l) => fold(l.text) === fold(text))) continue;
      list.push({ name: cap(cleanText(t.name, 30).split(/\s+/)[0] || 'Cliente'), text });
      if (list.length >= 12) break;
    }
    const removed = list.length < before.length;
    const added = list.some((l) => !before.some((b) => fold(b.text) === fold(l.text)));
    if (!added && !removed) {
      return {
        intent: 'other',
        say: 'Não consegui pegar o elogio. Me manda com o nome de quem falou, tipo: O Lucas disse: "atendimento nota 10". Ou manda o print da conversa.',
      };
    }
    return { intent: 'update', say: cleanSay(out.say), testimonials: list };
  },
});

const faqStage = def({
  schema: z.object({
    intent: z.enum(['confirm', 'skip', 'update', 'other']),
    say: z.string(),
    faq: z.array(z.object({ question: z.string(), answer: z.string() })),
  }),
  instruction: (req) => `ETAPA: dúvidas que os clientes sempre têm antes de marcar. Ela conta do jeito dela como funciona (formas de pagamento, estacionamento, se atende criança, atraso, remarcação, como é o espaço).
- Cada assunto vira uma pergunta, como o cliente faria ("Quais são as formas de pagamento?"), e uma resposta curta em primeira pessoa, só com o que ela disse.
- "faq": a lista COMPLETA: as do estado e as novas. Assunto repetido substitui a resposta antiga.
- Veio informação: "update", com "say" curto ("Ficou assim na página:").
- Não quer colocar isso agora: "skip".
${req.stage === 'faq-check' ? '- Aprovou as que estão no cartão: "confirm". Pediu para tirar uma: "update" sem ela.' : ''}`,
  finish: (out, req) => {
    if (out.intent !== 'update') return { intent: out.intent, say: cleanSay(out.say) };
    const faq = out.faq
      .map((f) => ({ question: cleanText(f.question, LIMITS.title), answer: cleanText(f.answer, LIMITS.answer) }))
      .filter((f) => f.question && f.answer)
      .slice(0, 10);
    const before = req.state.faq ?? [];
    const same = faq.length === before.length && faq.every((f, i) => f.question === before[i].question && f.answer === before[i].answer);
    if (!faq.length && !before.length) return { intent: 'other', say: cleanSay(out.say) || 'Me conta, por exemplo, como seus clientes podem pagar.' };
    return same ? { intent: 'other', say: cleanSay(out.say) } : { intent: 'update', say: cleanSay(out.say), faq };
  },
});

const contactsStage = def({
  schema: z.object({
    intent: z.enum(['update', 'skip', 'other']),
    say: z.string(),
    instagram: z.string(),
    address: z.string(),
    city: z.string(),
  }),
  instruction: () => `ETAPA: contatos da página. A pergunta foi o @ do Instagram e o endereço de atendimento.
- "instagram": só o nome de usuário, sem @ e sem link. "address": rua, número e bairro, do jeito que ela escreveu, com as iniciais maiúsculas. "city": a cidade, se ela disser. O que ela não disser fica vazio.
- Veio pelo menos um dos dois: "update" (com "say" vazio).
- Não tem ou não quer colocar: "skip". Atende em domicílio ou não quer mostrar o endereço também é "skip" para o endereço: devolva só o Instagram, se houver.`,
  finish: (out) => {
    const contacts = {
      instagram: cleanHandle(out.instagram),
      address: cleanText(out.address, LIMITS.short).replace(/(?<=\S )(De|Da|Do|Das|Dos|E)(?= )/g, (w) => w.toLowerCase()),
      city: cleanText(out.city, 60),
    };
    if (out.intent === 'update' && !contacts.instagram && !contacts.address && !contacts.city) {
      return { intent: 'other', say: cleanSay(out.say) || 'Qual é o @ do seu Instagram? E o endereço onde você atende?' };
    }
    return { intent: out.intent, say: cleanSay(out.say), contacts };
  },
});

const reviewStage = def({
  schema: z.object({
    intent: z.enum(['confirm', 'goto', 'other']),
    say: z.string(),
    goto: z.enum(['none', ...ANA_GOTO]),
  }),
  instruction: () => `ETAPA: revisão. Ela vê a página pronta e decide se publica.
- Aprovou ou mandou publicar: "confirm".
- Quer mexer numa parte: "goto", com a parte em "goto": look (o modelo, o desenho da página), style (cores ou letra), texts (frase da capa ou o texto sobre ela), service-texts (explicação dos serviços), photos (fotos), testimonials (depoimentos), faq (dúvidas), contacts (Instagram ou endereço). "say" vazio.
- Não deu para saber o que mudar: "other", perguntando o que ela quer mudar e citando o que dá para trocar. Preço, tempo e horários ela muda depois, nas abas Serviços e Disponibilidade do painel.`,
  finish: (out) => {
    if (out.intent === 'goto') {
      return out.goto === 'none'
        ? { intent: 'other', say: cleanSay(out.say) || 'O que você quer mudar na página?' }
        : { intent: 'goto', say: '', goto: out.goto as AnaGoto };
    }
    return { intent: out.intent, say: cleanSay(out.say) };
  },
});

const whatsappStage = def({
  schema: z.object({ intent: z.enum(['confirm', 'skip', 'other']), say: z.string(), phone: z.string() }),
  instruction: (req) => `ETAPA: conectar o WhatsApp. A pergunta foi se ela quer conectar o WhatsApp dela para a Lume mandar a confirmação e o lembrete dos agendamentos. O número da conta é ${req.state.phone || 'desconhecido'}.
- Quer: "confirm". Se ela disser que é outro número, coloque em "phone" só os dígitos, com DDD; senão, "phone" vazio.
- Não quer ou deixa para depois: "skip".
- Dúvida (é seguro? vai mandar mensagem para todo mundo?): "other". Explique em uma frase que só sai a confirmação e o lembrete de quem agendou, pelo número dela, e que ela escolhe as mensagens depois. Pergunte de novo se quer conectar.`,
  finish: (out) => ({ intent: out.intent, say: cleanSay(out.say), phone: cleanDigits(out.phone) || undefined }),
});

const idleStage = def({
  schema: sayOnly,
  instruction: (req) => req.stage === 'whatsapp-wait'
    ? `ETAPA: ela está digitando no celular o código para conectar o WhatsApp, e a tela confere sozinha. Responda em uma frase: se for dúvida de como fazer, o caminho é WhatsApp > Aparelhos conectados > Conectar um aparelho > Conectar com número de telefone.`
    : `ETAPA: a montagem terminou. Responda em uma frase. Você não muda mais nada por esta conversa: serviços, horários e a página ela muda nas abas Serviços, Disponibilidade e Minha Página do painel. No painel, o botão da Ana tira dúvidas e marca horários.`,
  finish: (out) => ({ intent: 'other', say: cleanSay(out.say) }),
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const STAGES: Record<AnaStage, StageDef<any>> = {
  services: servicesStage,
  'services-check': servicesStage,
  hours: hoursStage,
  'hours-check': hoursStage,
  look: lookStage,
  style: styleStage,
  photos: photosStage,
  about: aboutStage,
  'texts-check': textsCheckStage,
  'svc-texts': svcTextsStage,
  'svc-texts-check': svcTextsCheckStage,
  testimonials: testimonialsStage,
  'testimonials-check': testimonialsStage,
  faq: faqStage,
  'faq-check': faqStage,
  contacts: contactsStage,
  review: reviewStage,
  'whatsapp-ask': whatsappStage,
  'whatsapp-wait': idleStage,
  done: idleStage,
};

/** O que a IA vê do estado em cada etapa — só o que a etapa usa. */
function stateFor(req: AnaTurnRequest): Record<string, unknown> {
  const s = req.state;
  const services = (s.services ?? []).map((x) => ({
    name: x.name, priceReais: x.priceCents / 100, durationMinutes: x.durationMinutes,
    ...(x.description ? { description: x.description } : {}),
  }));
  switch (req.stage) {
    case 'services': case 'services-check': return { services };
    case 'hours': case 'hours-check':
      return s.week ? { days: s.week.days.map((d, i) => ({ day: DAY_NAMES[i], ...d })), lunch: s.week.lunch } : {};
    case 'about': return { role: s.role, services: services.map((x) => x.name) };
    case 'texts-check': return { role: s.role, ...s.hero, aboutText: s.aboutText };
    case 'svc-texts': case 'svc-texts-check': return { role: s.role, services };
    case 'testimonials': case 'testimonials-check': return { testimonials: s.testimonials ?? [] };
    case 'faq': case 'faq-check': return { faq: s.faq ?? [] };
    default: return {};
  }
}

export async function interpretAnaTurn(req: AnaTurnRequest): Promise<{
  result: AnaTurnResult;
  usage: { promptTokens?: number; completionTokens?: number };
}> {
  const stage = STAGES[req.stage];
  const state = stateFor(req);
  const history = (req.history ?? []).slice(-8)
    .map((h) => `${h.from === 'ana' ? 'Ana' : 'Ela'}: ${h.text}`)
    .join('\n');

  const body = [
    Object.keys(state).length ? `Estado atual:\n${JSON.stringify(state)}` : '',
    history ? `Conversa recente:\n${history}` : '',
    req.stage === 'svc-texts'
      ? 'Escreva as explicações agora.'
      : `Mensagem dela agora:\n${req.text || (req.image ? '(mandou uma imagem)' : '')}`,
  ].filter(Boolean).join('\n\n');

  const message: CoreUserMessage = req.image
    ? {
        role: 'user',
        content: [
          { type: 'text', text: body },
          { type: 'image', image: req.image.slice(req.image.indexOf(',') + 1), mimeType: req.image.slice(5, req.image.indexOf(';')) },
        ],
      }
    : { role: 'user', content: body };

  const { object, usage } = await generateObject({
    model: openai(SETUP_MODEL, { structuredOutputs: true }),
    schema: stage.schema,
    system: `${persona(req)}\n\n${stage.instruction(req)}`,
    messages: [message],
    temperature: 0.3,
    maxTokens: 1400,
  });

  return { result: stage.finish(object, req), usage };
}
