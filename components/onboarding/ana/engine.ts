'use client';

/**
 * ============================================================================
 * LUME · "Montar com a Ana" — o cérebro de verdade
 * ============================================================================
 * A conversa anda por etapas fixas e ESTE arquivo é quem manda nelas:
 *
 *   1. a pessoa escreve (ou dita, ou manda foto);
 *   2. a IA lê a mensagem e devolve o que entendeu (/api/onboarding/ana) —
 *      ela não grava nada e não decide a etapa;
 *   3. a Ana mostra um cartão com o que entendeu;
 *   4. só o "Pode salvar" (ou um "sim") chama as ações de gravar — as MESMAS
 *      que as telas de /comecar usam.
 *
 * É uma classe fora do React para as etapas poderem se chamar umas às outras
 * sem virar uma teia de hooks; a tela assina pelo `useAnaBrain`.
 */

import type { AvailabilityRule, Service } from '@/types/database';
import type { SiteConfig, SiteStatus } from '@/types/site';
import type { EssentialsValue } from '@/components/site/editor/EssentialsForm';
import { salvarServicosIniciaisAction } from '@/app/actions/onboarding';
import { updateAvailabilityAction, updateProfessionalAction, updateServiceAction } from '@/app/actions/professional';
import { publishSiteAction, saveSiteDraftAction } from '@/app/actions/site';
import { checkWhatsAppStatusAction, connectWhatsAppAction, setupWebhookAction } from '@/app/actions/whatsapp';
import { uploadSiteImage } from '@/components/site/editor/uploadImage';
import { SECTION_ANCHOR } from '@/components/site/shared';
import { AREA_BY_ID, sameServiceName, type AreaId } from '@/lib/onboarding/catalog';
import {
  WEEK_ORDER, WEEKDAY_LONG, hoursConfirmed, rulesFromWeek, weekFromRules, weekProblem, type WeekHours,
} from '@/lib/onboarding/hours';
import { fontCatalog, fontOptions, lookCatalog, looksForNiche, paletteCatalog, paletteOptions } from '@/lib/onboarding/ana/options';
import type {
  AnaGoto, AnaStage, AnaTurnError, AnaTurnRequest, AnaTurnResult, AnaTurnState,
} from '@/lib/onboarding/ana/protocol';
import { applyPageEdits, buildQuickSite, emptyPageEdits, type PageEdits } from '@/lib/site/quick-build';
import { getLook, resolveLook } from '@/lib/site/looks';
import { getPalette } from '@/lib/site/palettes';
import { NICHE_PRESETS, type NicheId } from '@/lib/site/presets';
import { summarizeWeek } from '@/lib/onboarding/hours';
import type { AnaCard, AnaCardStatus, AnaMessage, AnaPhase } from './types';

// ── O que entra ─────────────────────────────────────────────────────────────

export interface AnaEngineInput {
  professionalId: string;
  name: string;
  brandName: string;
  whatsapp: string;
  slug: string;
  baseUrl: string;
  services: Service[];
  rules: AvailabilityRule[];
  /** Situação da Minha Página que já existe (`null` = nenhuma). */
  existingSiteStatus: SiteStatus | null;
  /** `null` = sem mensagens automáticas no plano (ou servidor não configurado). */
  whatsappConnected: boolean | null;
  seed: { photoUrl: string; instagram: string; city: string; address: string; email: string; logoUrl: string };
}

// ── O que a conversa já sabe ────────────────────────────────────────────────

interface Row {
  /** Id no banco (depois de salvo, ou serviço que já existia). */
  id?: string;
  name: string;
  priceCents: number;
  durationMinutes: number;
  description?: string;
}

export interface AnaData {
  area: AreaId | null;
  role: string;
  services: Row[];
  week: WeekHours | null;
  pageStarted: boolean;
  lookId: string;
  /** Qual leva de modelos o cartão mostra (indicados × outros). */
  lookWave: 0 | 1;
  palettePage: number;
  /** `null` = a do próprio modelo. */
  paletteId: string | null;
  fontId: string | null;
  photos: string[];
  hero: { headline: string; highlight: string; subheadline: string } | null;
  aboutText: string | null;
  /**
   * Ela pulou o "sobre você". O texto pronto da área afirma coisas que ela
   * não disse (autoclave, anamnese, teste de mecha…), e a Ana não publica isso
   * por ela: a página sai sem essa parte e com a capa só convidando a agendar.
   */
  aboutSkipped?: boolean;
  showDescriptions: boolean;
  testimonials: { name: string; text: string; fromPrint?: boolean }[];
  faq: { question: string; answer: string }[];
  instagram: string;
  address: string;
  city: string;
  published: boolean;
  whatsapp: boolean;
  /** Parte da página que a prévia mostra. */
  focus?: string;
}

export interface AnaSnapshot {
  messages: AnaMessage[];
  typing: boolean;
  listening: boolean;
  suggestions: string[];
  phase: AnaPhase | 'pronto';
  phaseNote?: string;
  done: AnaPhase[];
  data: AnaData;
  /** Algo já foi gravado nesta conversa (as telas precisam recarregar). */
  dirty: boolean;
}

type Say = string | { card: AnaCard; status?: AnaCardStatus };

// ── Leitura local: só o que não tem como entender errado ─────────────────────

const fold = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[.!]+$/g, '').trim();
const YES = new Set([
  'sim', 'pode', 'pode sim', 'ok', 'isso', 'isso mesmo', 'ta certo', 'esta certo', 'tudo certo', 'certo',
  'pode salvar', 'pode publicar', 'pode usar', 'pode colocar', 'gostei desse', 'ficou bom', 'ficou bom assim',
]);
const SKIP = new Set([
  'agora nao tenho', 'pular essa parte', 'prefiro pular essa parte', 'mando as fotos depois', 'deixar pra depois', 'pular',
]);
const MORE = new Set(['ver outros modelos', 'ver outros', 'voltar aos primeiros']);

const AREA_HINT: [AreaId, RegExp][] = [
  ['barba', /barba|masculin|degrade|navalha|pezinho/],
  ['unhas', /unha|manicure|pedicure|esmalt|alongamento|blindagem|pe e mao/],
  ['cilios', /cilio|lash|volume (brasileiro|russo)|fio a fio/],
  ['sobrancelhas', /sobrancelha|brow|henna/],
  ['micro', /micropig/],
  ['cabelo', /escova|mecha|colora|progressiva|botox capilar|penteado|corte feminino|hidratacao/],
  ['maquiagem', /maqui/],
  ['estetica', /limpeza de pele|peeling|facial|microagulh/],
  ['corpo', /massag|drenagem|modeladora|pedras quentes/],
  ['depilacao', /depila/],
  ['podologia', /podolog|encravada/],
];

/** Área pelos nomes dos serviços — para quando eles já existiam na conta. */
function guessArea(names: string[]): AreaId {
  const text = names.map(fold).join(' | ');
  let best: AreaId = 'outro';
  let score = 0;
  for (const [area, re] of AREA_HINT) {
    const n = names.filter((x) => re.test(fold(x))).length || (re.test(text) ? 0.5 : 0);
    if (n > score) { best = area; score = n; }
  }
  return best;
}

const AREA_WORD: Record<NicheId, string> = {
  nails: 'unhas',
  lashes_brows: 'cílios e sobrancelhas',
  esthetics: 'estética',
  hair: 'cabelo',
  barber: 'barbearia',
  massage_spa: 'massagem e spa',
  general: 'o seu trabalho',
};

const PAGE_PARTS: Partial<Record<AnaStage, number>> = {
  look: 1, style: 2, photos: 3, about: 4, 'texts-check': 4, 'svc-texts': 5, 'svc-texts-check': 5,
  testimonials: 6, 'testimonials-check': 6, faq: 7, 'faq-check': 7, contacts: 8,
};

const digits = (s: string) => s.replace(/\D/g, '');
const maskPhone = (raw: string) => {
  const d = digits(raw).replace(/^55(?=\d{10,11}$)/, '');
  if (d.length < 10) return raw;
  return `(${d.slice(0, 2)}) ${d.slice(2, d.length - 4)}-${d.slice(-4)}`;
};

const ERROR_SAY: Record<AnaTurnError, string> = {
  limite: 'Não consigo continuar a conversa por aqui agora. O que já salvamos continua salvo, e você termina pelas telas, que é rapidinho.',
  indisponivel: 'Estou fora do ar neste momento. O que já salvamos continua salvo, e você pode terminar pelas telas.',
  bloqueada: 'Sua conta precisa de atenção antes de continuar. Dá uma olhada no painel.',
  sessao: 'Sua sessão expirou. Entre de novo pra gente continuar de onde parou.',
  calma: 'Calma, que eu me perdi com tanta mensagem. Espera um pouquinho e manda de novo.',
  erro: 'Tive um problema pra entender agora. Pode mandar de novo?',
};
const TO_SCREENS = 'Continuar pelas telas';

// ── A página montada com o que a conversa já sabe ───────────────────────────

export function nicheOf(area: AreaId | null): NicheId {
  return (area && AREA_BY_ID[area]?.niche) || 'general';
}

/** As peças da página, no formato que as telas de /comecar também usam. */
export function anaPageParts(inp: AnaEngineInput, d: AnaData) {
  const niche = nicheOf(d.area);
  const look = resolveLook(getLook(d.lookId) ?? getLook(NICHE_PRESETS[niche].recommendedLookId)!);
  const palette = d.paletteId ? getPalette(d.paletteId) : null;
  const essentials: EssentialsValue = {
    photoUrl: inp.seed.photoUrl,
    professionalName: inp.name,
    studioName: inp.brandName,
    role: d.role || NICHE_PRESETS[niche].sampleRoles[0],
    whatsapp: digits(inp.whatsapp),
    instagram: d.instagram || inp.seed.instagram,
    city: d.city || inp.seed.city,
    address: d.address || inp.seed.address,
    hours: d.week ? summarizeWeek(d.week) : '',
  };
  const first = inp.name.trim().split(/\s+/)[0];
  const noAbout = !!d.aboutSkipped && !d.aboutText;
  const presetHero = NICHE_PRESETS[niche].content.hero;
  const edits: PageEdits = {
    ...emptyPageEdits(),
    // A foto dela (se a conta tem) continua na capa; sem ela, vai o 1º trabalho.
    heroImageUrl: inp.seed.photoUrl ? undefined : d.photos[0],
    gallery: d.photos.map((url, i) => ({ id: `g${i}`, url, caption: '' })),
    hero: d.hero ?? (noAbout
      ? { headline: presetHero.headline, highlight: presetHero.highlight, subheadline: 'Escolha o serviço, veja os horários livres e marque em poucos toques.' }
      : undefined),
    about: d.aboutText
      ? (first ? { title: 'Muito prazer,', highlight: `${first}.`, text: d.aboutText } : { title: 'Um pouco', highlight: 'sobre mim.', text: d.aboutText })
      : undefined,
    // Sem estrelas: a nota não foi dada por quem escreveu o elogio.
    testimonials: d.testimonials.map((t, i) => ({ id: `t${i}`, name: t.name, photoUrl: '', text: t.text, rating: 0 })),
    faq: d.faq.length ? d.faq.map((f, i) => ({ id: `f${i}`, ...f })) : undefined,
    colors: palette ? { ...palette.colors } : undefined,
    fontPair: d.fontId ?? undefined,
    // As dúvidas e os depoimentos que vêm com a área são exemplo: só aparecem os dela.
    sections: { faq: d.faq.length > 0, testimonials: d.testimonials.length > 0, ...(noAbout ? { about: false } : {}) },
  };
  return { niche, look, essentials, edits };
}

export function buildAnaSite(inp: AnaEngineInput, d: AnaData): { config: SiteConfig; templateId: string } | null {
  if (!d.pageStarted) return null;
  const { niche, look, essentials, edits } = anaPageParts(inp, d);
  const base = buildQuickSite({
    niche, templateId: look.template.id, look, mode: 'site', essentials,
    email: inp.seed.email, logoUrl: inp.seed.logoUrl,
  });
  return { config: applyPageEdits(base.config, edits), templateId: base.templateId };
}

function pickHero(config: SiteConfig | undefined) {
  const h = config?.content.hero;
  return h ? { headline: h.headline, highlight: h.highlight, subheadline: h.subheadline } : undefined;
}

/** As respostas prontas de cada pergunta — usadas ao retomar a conversa. */
const STAGE_SUGGESTIONS: Partial<Record<AnaStage, string[]>> = {
  'services-check': ['Pode salvar'],
  hours: ['Segunda a sexta, das 9h às 18h, com almoço do meio-dia à uma', 'Terça a sábado, das 9h às 19h'],
  'hours-check': ['Pode salvar'],
  look: ['Gostei desse', 'Ver outros modelos'],
  style: ['Ficou bom assim'],
  photos: ['Mando as fotos depois'],
  about: ['Prefiro pular essa parte'],
  'texts-check': ['Pode usar', 'Muda a frase da capa'],
  'svc-texts-check': ['Pode usar'],
  testimonials: ['Agora não tenho'],
  'testimonials-check': ['Pode colocar'],
  faq: ['Pular essa parte'],
  'faq-check': ['Pode usar'],
  contacts: ['Pular essa parte'],
  review: ['Pode publicar', 'Quero trocar o modelo', 'Quero outras cores'],
  'whatsapp-ask': ['Quero conectar', 'Deixar pra depois'],
};

// ── Guardado no aparelho (fechar o app no meio não perde a conversa) ─────────

interface Persisted {
  v: 1;
  stage: AnaStage;
  data: AnaData;
  messages: AnaMessage[];
  phase: AnaPhase | 'pronto';
  done: AnaPhase[];
  pending: string | null;
  createdIds: string[];
  dirty: boolean;
}
const storageKey = (professionalId: string) => `lume:ana-montagem:${professionalId}`;

export function clearAnaProgress(professionalId: string) {
  try { localStorage.removeItem(storageKey(professionalId)); } catch { /* modo privativo */ }
}

/** Tem conversa começada neste aparelho? (A configuração reabre direto nela.) */
export function hasAnaProgress(professionalId: string): boolean {
  try {
    const raw = JSON.parse(localStorage.getItem(storageKey(professionalId)) || 'null') as Persisted | null;
    return !!raw && raw.v === 1 && raw.stage !== 'done' && Array.isArray(raw.messages) && raw.messages.length > 0;
  } catch { return false; }
}

// ── O cérebro ───────────────────────────────────────────────────────────────

export class AnaEngine {
  private snap: AnaSnapshot;
  private listeners = new Set<() => void>();
  private stage: AnaStage = 'services';
  private pending: string | null = null;
  /** Mudou algo pela revisão: ao confirmar, volta direto para ela. */
  private backToReview = false;
  private busy = false;
  private opened = false;
  private seq = 0;
  /** Serviços que ESTA conversa criou — os únicos que ela pode apagar. */
  private createdIds = new Set<string>();
  private readonly lockedIds: Set<string>;
  private readonly phases: AnaPhase[];
  private readonly includePage: boolean;
  private poll: ReturnType<typeof setInterval> | null = null;
  private recorder: MediaRecorder | null = null;
  private limitHit = false;
  /** As respostas prontas da pergunta em aberto (voltam depois de uma dúvida). */
  private sug: string[] = [];
  private waCard: string | null = null;
  /** Chamado quando a conversa não pode continuar e ela escolhe ir pelas telas. */
  private onLeave: (() => void) | null = null;
  setOnLeave(fn: () => void) { this.onLeave = fn; }

  constructor(private readonly inp: AnaEngineInput) {
    this.lockedIds = new Set(inp.services.map((s) => s.id));
    const saved = this.readSaved();
    this.includePage = !inp.existingSiteStatus || (inp.existingSiteStatus === 'draft' && !!saved?.data.pageStarted);
    const wa = inp.whatsappConnected === false;
    this.phases = ['servicos', 'horarios', ...(this.includePage ? ['pagina' as const] : []), ...(wa ? ['whatsapp' as const] : [])];

    const existing: Row[] = inp.services
      .filter((s) => s.is_active !== false)
      .map((s) => ({ id: s.id, name: s.name, priceCents: s.price_cents, durationMinutes: s.duration_minutes, description: s.description ?? undefined }));
    this.snap = {
      messages: [], typing: false, listening: false, suggestions: [],
      phase: 'servicos', done: [], dirty: false,
      data: {
        area: existing.length ? guessArea(existing.map((s) => s.name)) : null,
        role: '',
        services: existing,
        week: hoursConfirmed(inp.rules) ? weekFromRules(inp.rules) : null,
        pageStarted: false,
        lookId: '', lookWave: 0, palettePage: 0, paletteId: null, fontId: null,
        photos: [], hero: null, aboutText: null, showDescriptions: false,
        testimonials: [], faq: [],
        instagram: '', address: '', city: '',
        published: false, whatsapp: inp.whatsappConnected === true,
      },
    };
    if (saved) this.restore(saved);
  }

  /**
   * O que as telas de /comecar precisam para continuar de onde a conversa
   * parou: a área, a tela em que o caminho segue (a primeira que ainda não
   * foi feita) e, se a página já tinha começado, o modelo e o que ela fez.
   */
  exportForScreens() {
    const d = this.d;
    const done = this.snap.done;
    const step: 'horarios' | 'pagina' | 'whatsapp' | null = !done.includes('servicos') ? null
      : !done.includes('horarios') ? 'horarios'
      : this.includePage && !d.published ? 'pagina'
      : this.phases.includes('whatsapp') && !done.includes('whatsapp') ? 'whatsapp'
      : null;
    const areas = d.area ? [d.area] : [];
    if (!d.pageStarted || d.published) return { areas, page: null, step };
    const { look, essentials, edits } = anaPageParts(this.inp, d);
    return { areas, page: { mode: 'site' as const, lookId: look.look.id, essentials, edits }, step };
  }

  // ── Assinatura (useSyncExternalStore) ──
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  getSnapshot = () => this.snap;
  get allPhases() { return this.phases; }

  private set(patch: Partial<AnaSnapshot>) {
    this.snap = { ...this.snap, ...patch };
    this.listeners.forEach((fn) => fn());
    this.persist();
  }
  private setData(patch: Partial<AnaData>) { this.set({ data: { ...this.snap.data, ...patch } }); }
  private get d() { return this.snap.data; }
  private nid() { this.seq += 1; return `m${Date.now().toString(36)}${this.seq}`; }
  private push(m: AnaMessage) { this.set({ messages: [...this.snap.messages, m] }); }
  private setCard(id: string, status: AnaCardStatus) {
    this.set({ messages: this.snap.messages.map((m) => (m.id === id && 'card' in m ? { ...m, status } : m)) });
  }
  private patchCard(id: string, patch: Partial<AnaCard>) {
    this.set({ messages: this.snap.messages.map((m) => (m.id === id && 'card' in m ? { ...m, card: { ...m.card, ...patch } as AnaCard } : m)) });
  }
  private setStage(s: AnaStage) {
    this.stage = s;
    const part = PAGE_PARTS[s];
    this.set({ phaseNote: part ? `parte ${part} de 8` : s === 'review' ? 'revisão' : undefined });
  }
  private wait(ms: number) { return new Promise<void>((r) => setTimeout(r, ms)); }

  /** A Ana fala uma sequência, com o "escrevendo…" entre as falas. */
  private async say(items: Say[], then: { stage?: AnaStage; suggestions?: string[] } = {}) {
    // A etapa muda já: o toque num cartão que acabou de aparecer precisa valer.
    if (then.stage) this.setStage(then.stage);
    this.set({ suggestions: [], typing: true });
    for (const it of items) {
      if (typeof it === 'string' && !it.trim()) continue;
      await this.wait(typeof it === 'string' ? 300 + Math.min(it.length * 8, 700) : 450);
      const id = this.nid();
      if (typeof it === 'string') {
        this.push({ id, from: 'ana', text: it });
      } else {
        const status = it.status ?? 'pending';
        if (status === 'pending') {
          // A versão anterior do mesmo cartão fica apagadinha.
          if (this.pending) this.setCard(this.pending, 'replaced');
          this.pending = id;
        }
        this.push({ id, from: 'ana', card: it.card, status });
      }
    }
    this.sug = then.suggestions ?? [];
    this.set({ typing: false, suggestions: this.sug });
  }

  private get first() { return this.inp.name.trim().split(/\s+/)[0] || ''; }
  private get niche() { return nicheOf(this.d.area); }
  /** "seus clientes" × "suas clientes": barbearia fala no masculino. */
  private get c() {
    return this.niche === 'barber'
      ? { seus: 'seus clientes', os: 'os clientes', outros: 'outros clientes', um: 'o cliente' }
      : { seus: 'suas clientes', os: 'as clientes', outros: 'outras clientes', um: 'a cliente' };
  }
  private get pageUrl() { return `${this.inp.baseUrl.replace(/\/+$/, '')}/${this.inp.slug}`; }
  private isDesktop() { return typeof window !== 'undefined' && window.matchMedia('(min-width: 1024px)').matches; }
  private site() { return buildAnaSite(this.inp, this.d); }

  // ── Começo ─────────────────────────────────────────────────────────────────

  start() {
    if (this.opened) return;
    this.opened = true;
    if (this.snap.messages.length) {
      // Conversa retomada do aparelho. Se parou enquanto a Ana escrevia as
      // explicações dos serviços, ela escreve de novo.
      if (this.stage === 'svc-texts') {
        void this.run(() => this.writeServiceTexts('Escrevi uma explicação curta pra cada serviço, pra quem for agendar saber o que está incluso:'));
      }
      return;
    }
    const hello: Say[] = [
      this.first ? `Oi, ${this.first}! Eu sou a Ana, da Lume.` : 'Oi! Eu sou a Ana, da Lume.',
      'Vou montar sua agenda e sua página com você. Você me conta do seu jeito, escrevendo ou por áudio, e eu preencho. Antes de salvar qualquer coisa, eu te mostro pra você conferir.',
    ];
    if (this.d.services.length) {
      void this.say([
        ...hello,
        'Vi que você já tem serviços cadastrados. Estão assim:',
        { card: { kind: 'services', items: this.d.services } },
        'Tá certo? Se quiser mudar, tirar ou acrescentar algum, é só falar.',
      ], { stage: 'services-check', suggestions: ['Pode salvar'] });
    } else {
      void this.say([
        ...hello,
        'Pra começar: quais serviços você faz e quanto cobra cada um? Pode mandar tudo de uma vez, só o nome e o preço de cada.',
      ], { stage: 'services' });
    }
  }

  /** A tela saiu: para o que estava rodando sozinho. */
  dispose() {
    if (this.poll) { clearInterval(this.poll); this.poll = null; }
    if (this.recorder && this.recorder.state !== 'inactive') {
      this.recorder.onstop = null;
      this.recorder.stream.getTracks().forEach((t) => t.stop());
      this.recorder.stop();
    }
    this.recorder = null;
  }

  // ── Conversa com a IA ──────────────────────────────────────────────────────

  private turnState(): AnaTurnState {
    const d = this.d;
    const look = getLook(d.lookId);
    const st = this.stage;
    return {
      firstName: this.first,
      brandName: this.inp.brandName,
      area: d.area,
      role: d.role,
      services: d.services.map((s) => ({ name: s.name, priceCents: s.priceCents, durationMinutes: s.durationMinutes, description: s.description })),
      week: d.week ? { days: d.week.days, lunch: d.week.lunch } : null,
      ...(st === 'look' ? { looks: lookCatalog(), lookId: d.lookId } : {}),
      ...(st === 'style'
        ? { palettes: paletteCatalog(), fonts: fontCatalog(), paletteId: d.paletteId ?? look?.paletteId, fontId: d.fontId ?? look?.fontPairId }
        : {}),
      hero: d.hero ?? pickHero(this.site()?.config),
      aboutText: d.aboutText ?? this.site()?.config.content.about.text,
      testimonials: d.testimonials.map(({ name, text }) => ({ name, text })),
      faq: d.faq,
      phone: maskPhone(this.inp.whatsapp),
    };
  }

  private async ask(text: string, opts: { stage?: AnaStage; image?: string } = {}): Promise<AnaTurnResult | AnaTurnError> {
    const history = this.snap.messages
      .filter((m): m is Extract<AnaMessage, { text: string }> => 'text' in m)
      .slice(-9, -1) // a mensagem de agora vai à parte
      .map((m) => ({ from: m.from, text: m.text }));
    const body: AnaTurnRequest = { stage: opts.stage ?? this.stage, text, image: opts.image, history, state: this.turnState() };
    try {
      const res = await fetch('/api/onboarding/ana', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const json = await res.json().catch(() => null) as (AnaTurnResult & { error?: AnaTurnError }) | null;
      if (!res.ok || !json || json.error) return json?.error ?? 'erro';
      return json;
    } catch {
      return 'erro';
    }
  }

  private async fail(error: AnaTurnError) {
    const stop = error === 'limite' || error === 'indisponivel';
    if (stop) this.limitHit = true;
    await this.say([ERROR_SAY[error]], { suggestions: stop ? [TO_SCREENS] : this.sug });
  }

  // ── O que a pessoa manda ───────────────────────────────────────────────────

  send = (raw: string, opts?: { voice?: boolean }) => {
    const text = raw.trim();
    if (!text || this.busy) return;
    if (this.limitHit && text === TO_SCREENS) { this.onLeave?.(); return; }
    this.set({ suggestions: [] });
    this.push({ id: this.nid(), from: 'me', text, voice: opts?.voice });
    void this.run(() => this.handle(text));
  };

  private async run(fn: () => Promise<void>) {
    if (this.busy) return;
    this.busy = true;
    try { await fn(); } catch {
      await this.say([ERROR_SAY.erro]);
    } finally {
      this.busy = false;
      if (this.snap.typing) this.set({ typing: false });
    }
  }

  private async handle(text: string) {
    const st = this.stage;
    const t = fold(text);

    // Atalhos que não precisam de IA: os botões de resposta pronta.
    if (YES.has(t) && this.pending && st !== 'testimonials' && st !== 'photos') { await this.saveCurrent(); return; }
    if (st === 'look' && MORE.has(t)) { await this.otherLooks(); return; }
    if (SKIP.has(t) && (st === 'photos' || st === 'about' || st === 'testimonials' || st === 'testimonials-check' || st === 'faq' || st === 'faq-check' || st === 'contacts' || st === 'whatsapp-ask' || st === 'whatsapp-wait')) {
      await this.skip(st);
      return;
    }

    this.set({ typing: true });
    const res = await this.ask(text);
    if (typeof res === 'string') { await this.fail(res); return; }
    await this.apply(st, res, text);
  }

  private async apply(st: AnaStage, res: AnaTurnResult, text: string) {
    const again = (fallback: string) => this.say([res.say || fallback], { suggestions: this.sug });

    switch (st) {
      case 'services':
      case 'services-check': {
        if (res.intent === 'confirm') { await this.saveCurrent(); return; }
        if (res.intent !== 'update' || !res.services?.length) { await again('Me conta o nome de cada serviço e quanto você cobra.'); return; }
        // Mantém o id (e a explicação) de quem já existia; quem estava na conta
        // antes desta conversa não some daqui — apagar é na aba Serviços.
        const before = this.d.services;
        const next: Row[] = res.services.map((s) => {
          const old = before.find((b) => sameServiceName(b.name, s.name));
          return { ...s, id: old?.id, description: old?.description };
        });
        const kept = before.filter((b) => b.id && this.lockedIds.has(b.id) && !next.some((n) => n.id === b.id));
        const note = kept.length
          ? ` ${kept.length === 1 ? `Deixei "${kept[0].name}" na lista porque já estava` : 'Deixei na lista os que já estavam'} na sua conta antes: pra apagar, é na aba Serviços.`
          : '';
        this.setData({ services: [...next, ...kept], area: res.area ?? this.d.area, role: res.role || this.d.role });
        await this.proposeServices((res.say || 'Anotei assim:') + note);
        return;
      }

      case 'hours':
      case 'hours-check': {
        if (res.intent === 'confirm') { await this.saveCurrent(); return; }
        if (res.intent !== 'update' || !res.week) { await again('Me fala os dias e o horário, tipo "segunda a sexta, das 9 às 18".'); return; }
        const base = this.d.week ?? weekFromRules(this.inp.rules);
        const week: WeekHours = { days: res.week.days, lunch: res.week.lunch, slotInterval: base.slotInterval, buffer: base.buffer };
        const problem = weekProblem(week);
        if (problem) { await this.say([problem], { suggestions: this.sug }); return; }
        this.setData({ week });
        await this.proposeHours(res.say || 'Ficou assim:');
        return;
      }

      case 'look': {
        if (res.intent === 'confirm') { await this.saveCurrent(); return; }
        if (res.intent === 'more') { await this.otherLooks(); return; }
        if (res.intent === 'update' && res.lookId) {
          this.setData({ lookId: res.lookId, paletteId: null, fontId: null, focus: SECTION_ANCHOR.hero });
          const shown = this.lookIds();
          const ids = shown.includes(res.lookId) ? shown : [res.lookId, ...shown.slice(0, 3)];
          await this.say([res.say || 'Marquei esse. Olha a prévia.', { card: { kind: 'looks', options: ids.map((id) => ({ id })), selectedId: res.lookId } }], {
            stage: 'look', suggestions: ['Gostei desse', 'Ver outros modelos'],
          });
          return;
        }
        await this.say([res.say || 'Toca num dos modelos ali em cima pra ver como fica. Quando gostar de um, é só tocar em "Gostei desse".'], {
          suggestions: ['Gostei desse', 'Ver outros modelos'],
        });
        return;
      }

      case 'style': {
        if (res.intent === 'confirm') { await this.saveCurrent(); return; }
        if (res.intent === 'update') {
          const look = getLook(this.d.lookId);
          this.setData({
            paletteId: res.paletteId && res.paletteId !== look?.paletteId ? res.paletteId : null,
            fontId: res.fontId && res.fontId !== look?.fontPairId ? res.fontId : null,
            focus: SECTION_ANCHOR.hero,
          });
          await this.proposeStyle(res.say || 'Troquei. Olha a prévia:');
          return;
        }
        await this.say([res.say || 'Me fala uma cor (dourado, azul, rosa, preto e branco…) ou toca numa das opções ali em cima.'], { suggestions: ['Ficou bom assim'] });
        return;
      }

      case 'photos': {
        if (res.intent === 'skip') { await this.skip('photos'); return; }
        await this.say([res.say || 'Toca em "Escolher fotos", ali em cima, que abre a sua galeria.'], { suggestions: ['Mando as fotos depois'] });
        return;
      }

      case 'about':
      case 'texts-check': {
        if (res.intent === 'confirm' && st === 'texts-check') { await this.saveCurrent(); return; }
        if (res.intent === 'skip') { await this.skip('about'); return; }
        if (res.intent === 'update' && res.hero && res.aboutText) {
          this.setData({ hero: res.hero, aboutText: res.aboutText, aboutSkipped: false });
          await this.proposeTexts(res.say || 'Escrevi assim, com as suas palavras:');
          return;
        }
        await again(st === 'about' ? 'Me conta um pouco de você, do seu jeito.' : 'Me manda o texto do jeito que você quer que fique, ou a frase que você quer na capa.');
        return;
      }

      case 'svc-texts-check': {
        if (res.intent === 'confirm') { await this.saveCurrent(); return; }
        if (res.intent === 'update' && res.descriptions?.length) {
          this.applyDescriptions(res.descriptions);
          await this.proposeServiceTexts(res.say || 'Arrumei:');
          return;
        }
        await again('Me fala qual serviço e o que mudar.');
        return;
      }

      case 'testimonials':
      case 'testimonials-check': {
        if (res.intent === 'confirm' && st === 'testimonials-check') { await this.saveCurrent(); return; }
        if (res.intent === 'skip') { await this.skip(st); return; }
        if (res.intent === 'update' && res.testimonials) {
          const before = this.d.testimonials;
          this.setData({
            testimonials: res.testimonials.map((x) => ({ ...x, fromPrint: before.find((b) => b.text === x.text)?.fromPrint })),
            focus: SECTION_ANCHOR.testimonials,
          });
          if (!this.d.testimonials.length) { await this.skip('testimonials'); return; }
          await this.proposeTestimonials(res.say || 'Anotei, só com o primeiro nome:');
          return;
        }
        await again('Me manda o elogio com o nome de quem falou, ou o print da conversa.');
        return;
      }

      case 'faq':
      case 'faq-check': {
        if (res.intent === 'confirm' && st === 'faq-check') { await this.saveCurrent(); return; }
        if (res.intent === 'skip') { await this.skip(st); return; }
        if (res.intent === 'update' && res.faq) {
          this.setData({ faq: res.faq, focus: SECTION_ANCHOR.faq });
          if (!res.faq.length) { await this.skip('faq'); return; }
          await this.proposeFaq(res.say || 'Ficou assim na página:');
          return;
        }
        await again('Me conta, por exemplo, como dá pra pagar ou se tem estacionamento.');
        return;
      }

      case 'contacts': {
        if (res.intent === 'skip') { await this.skip('contacts'); return; }
        if (res.intent === 'update' && res.contacts) {
          this.setData({
            instagram: res.contacts.instagram || this.d.instagram,
            address: res.contacts.address || this.d.address,
            city: res.contacts.city || this.d.city,
            focus: SECTION_ANCHOR.location,
          });
          this.saveDraft();
          await this.proposeReview('Pronto! Sua página ficou assim:');
          return;
        }
        await again('Qual é o @ do seu Instagram? E o endereço onde você atende?');
        return;
      }

      case 'review': {
        if (res.intent === 'confirm') { await this.saveCurrent(); return; }
        if (res.intent === 'goto' && res.goto) { await this.reopen(res.goto); return; }
        await this.say([res.say || 'Posso trocar o modelo, as cores, a letra, os textos ou as fotos. O que você quer mudar?'], {
          suggestions: ['Pode publicar', 'Quero trocar o modelo', 'Quero outras cores'],
        });
        return;
      }

      case 'whatsapp-ask': {
        if (res.intent === 'confirm') { await this.connectWhatsApp(res.phone); return; }
        if (res.intent === 'skip') { await this.skip('whatsapp-ask'); return; }
        await this.say([res.say || 'Quer conectar agora ou deixar pra depois?'], { suggestions: ['Quero conectar', 'Deixar pra depois'] });
        return;
      }

      default:
        void text;
        await this.say([res.say || 'Tá tudo pronto por aqui.']);
    }
  }

  // ── Cartões ────────────────────────────────────────────────────────────────

  private async proposeServices(intro: string) {
    await this.say([intro, { card: { kind: 'services', items: this.d.services } }, 'Tá certo? Se quiser mudar um tempo ou um preço, é só falar.'], {
      stage: 'services-check', suggestions: ['Pode salvar'],
    });
  }

  private async proposeHours(intro: string) {
    const week = this.d.week!;
    await this.say([intro, { card: { kind: 'hours', week } }, 'Posso salvar?'], {
      stage: 'hours-check', suggestions: ['Pode salvar', ...(week.lunch.on ? ['Não paro pro almoço'] : [])],
    });
  }

  private lookIds(): string[] {
    const { first, second } = looksForNiche(this.niche);
    return this.d.lookWave === 0 ? first : second;
  }

  private async proposeLooks(intro: string[]) {
    const ids = this.lookIds();
    if (!ids.includes(this.d.lookId)) this.setData({ lookId: ids[0], paletteId: null, fontId: null });
    this.setData({ focus: SECTION_ANCHOR.hero });
    await this.say([...intro, { card: { kind: 'looks', options: ids.map((id) => ({ id })), selectedId: this.d.lookId } }], {
      stage: 'look', suggestions: ['Gostei desse', this.d.lookWave === 0 ? 'Ver outros modelos' : 'Voltar aos primeiros'],
    });
  }

  private async otherLooks() {
    const wave = this.d.lookWave === 0 ? 1 : 0;
    this.setData({ lookWave: wave });
    await this.proposeLooks([wave === 1 ? 'Tem esses também:' : 'Os primeiros de novo:']);
  }

  private styleCard(): AnaCard {
    const d = this.d;
    const look = getLook(d.lookId)!;
    return {
      kind: 'style',
      paletteIds: paletteOptions(d.lookId, d.paletteId, d.palettePage),
      fontIds: fontOptions(d.lookId, this.niche, d.fontId),
      paletteId: d.paletteId ?? look.paletteId,
      fontId: d.fontId ?? look.fontPairId,
      sample: { title: this.inp.brandName || this.first || 'Seu nome aqui', text: 'Atendimento com hora marcada.' },
    };
  }

  private async proposeStyle(intro: string) {
    this.setData({ focus: SECTION_ANCHOR.hero });
    await this.say([intro, { card: this.styleCard() }], { stage: 'style', suggestions: ['Ficou bom assim'] });
  }

  private async askPhotos(intro: string[]) {
    this.setData({ focus: SECTION_ANCHOR.gallery });
    await this.say([...intro, { card: { kind: 'photos', min: 3, max: 9 } }], { stage: 'photos', suggestions: ['Mando as fotos depois'] });
  }

  private async askAbout(intro: string[]) {
    this.setData({ focus: SECTION_ANCHOR.about });
    await this.say([
      ...intro,
      'Agora me conta um pouco de você, do seu jeito: há quanto tempo trabalha com isso, no que você é mais forte, como é o seu atendimento. Eu escrevo o texto da página com as suas palavras.',
    ], { stage: 'about', suggestions: ['Prefiro pular essa parte'] });
  }

  private async proposeTexts(intro: string) {
    const site = this.site();
    const hero = this.d.hero ?? site?.config.content.hero;
    const about = this.d.aboutText ?? site?.config.content.about.text ?? '';
    this.setData({ focus: SECTION_ANCHOR.about });
    await this.say([
      intro,
      { card: { kind: 'texts', headline: `${hero?.headline ?? ''} ${hero?.highlight ?? ''}`.trim(), subheadline: hero?.subheadline ?? '', about } },
      'Pode usar?',
    ], { stage: 'texts-check', suggestions: ['Pode usar', 'Muda a frase da capa'] });
  }

  private applyDescriptions(list: { name: string; description: string }[]) {
    this.setData({
      showDescriptions: true,
      services: this.d.services.map((s) => {
        const hit = list.find((x) => sameServiceName(x.name, s.name));
        return hit ? { ...s, description: hit.description } : s;
      }),
    });
  }

  /** A Ana escreve a explicação de cada serviço e mostra para conferir. */
  private async writeServiceTexts(intro: string) {
    this.setStage('svc-texts');
    this.set({ typing: true, suggestions: [] });
    if (this.d.services.some((s) => !s.description)) {
      const res = await this.ask('', { stage: 'svc-texts' });
      if (typeof res === 'string' || !res.descriptions?.length) {
        await this.say(['Não consegui escrever a explicação dos serviços agora. Você coloca depois, na aba Serviços.']);
        await this.afterServiceTexts();
        return;
      }
      // Quem já tinha explicação (serviço antigo) fica com a dela.
      this.applyDescriptions(res.descriptions.filter((x) => !this.d.services.find((s) => sameServiceName(s.name, x.name))?.description));
    }
    await this.proposeServiceTexts(intro);
  }

  private async proposeServiceTexts(intro: string) {
    this.setData({ showDescriptions: true, focus: SECTION_ANCHOR.services });
    const items = this.d.services.map((s) => ({ name: s.name, priceCents: s.priceCents, durationMinutes: s.durationMinutes, description: s.description ?? '' }));
    await this.say([intro, { card: { kind: 'service-texts', items } }, 'Quer mudar alguma?'], {
      stage: 'svc-texts-check', suggestions: ['Pode usar'],
    });
  }

  private async afterServiceTexts() {
    if (this.backToReview) { await this.proposeReview('Pronto.'); return; }
    await this.askTestimonials();
  }

  private async askTestimonials() {
    this.setData({ focus: SECTION_ANCHOR.testimonials });
    await this.say([
      'Agora uma parte que faz muita diferença: elogio de quem você já atendeu. Quem chega pela página confia mais quando vê o que outras pessoas falaram.',
      'Tem algum elogio que você recebeu? Pode mandar o print da conversa ou escrever aqui. Eu nunca invento depoimento.',
      { card: { kind: 'testimonials', items: [] } },
    ], { stage: 'testimonials', suggestions: ['Agora não tenho'] });
  }

  private async proposeTestimonials(intro: string) {
    // O cartão do pedido (sem depoimentos) não foi "corrigido": só respondido.
    if (this.stage === 'testimonials' && this.pending) { this.setCard(this.pending, 'info'); this.pending = null; }
    const one = this.d.testimonials.length === 1;
    await this.say([intro, { card: { kind: 'testimonials', items: [...this.d.testimonials] } }, `Tem mais algum? Se não, posso colocar ${one ? 'esse' : 'esses'}.`], {
      stage: 'testimonials-check', suggestions: ['Pode colocar'],
    });
  }

  private async askFaq(intro: string[] = []) {
    this.setData({ focus: SECTION_ANCHOR.faq });
    await this.say([
      ...intro,
      `Agora as dúvidas que ${this.c.os} sempre têm antes de marcar: como pagar, se tem estacionamento, se atende criança.`,
      'Me conta do seu jeito que eu coloco as respostas na página.',
    ], { stage: 'faq', suggestions: ['Pular essa parte'] });
  }

  private async proposeFaq(intro: string) {
    await this.say([intro, { card: { kind: 'faq', items: [...this.d.faq] } }, 'Posso colocar?'], {
      stage: 'faq-check', suggestions: ['Pode usar'],
    });
  }

  private async askContacts(intro: string[] = []) {
    const hasIg = !!(this.d.instagram || this.inp.seed.instagram);
    const hasAddress = !!(this.d.address || this.inp.seed.address);
    if (hasIg && hasAddress && !this.backToReview) {
      await this.proposeReview([...intro, 'O Instagram e o endereço eu já peguei da sua conta. Sua página ficou assim:'].join(' '));
      return;
    }
    this.setData({ focus: SECTION_ANCHOR.location });
    const question = this.backToReview || (!hasIg && !hasAddress)
      ? 'qual é o @ do seu Instagram? E o endereço onde você atende?'
      : hasIg ? 'qual é o endereço onde você atende?' : 'qual é o @ do seu Instagram?';
    await this.say([...intro, `Por último na página: ${question}`], { stage: 'contacts', suggestions: ['Pular essa parte'] });
  }

  private reviewCard(): AnaCard {
    const d = this.d;
    const look = resolveLook(getLook(d.lookId)!);
    const palette = d.paletteId ? getPalette(d.paletteId) : null;
    const colors = palette?.colors ?? look.theme;
    const site = this.site();
    const hero = site?.config.content.hero;
    const n = d.services.length;
    const described = d.services.every((s) => s.description);
    const address = d.address || this.inp.seed.address;
    const ig = d.instagram || this.inp.seed.instagram;
    return {
      kind: 'page',
      lookName: palette ? `${look.look.name} · cores ${palette.name}` : look.look.name,
      swatch: { background: colors.background, primary: colors.primary, foreground: colors.foreground },
      checks: [
        { label: `Capa: “${`${hero?.headline ?? ''} ${hero?.highlight ?? ''}`.trim()}”`, ok: true },
        {
          label: d.aboutText ? 'Sobre você, com as suas palavras'
            : d.aboutSkipped ? 'Sem o "sobre você" por enquanto'
            : 'Sobre você, com um texto pronto da sua área',
          ok: !!d.aboutText,
        },
        { label: `${n} ${n === 1 ? 'serviço' : 'serviços'} com ${described ? 'preço, tempo e explicação' : 'preço e tempo'}`, ok: true },
        { label: d.photos.length ? `${d.photos.length} ${d.photos.length === 1 ? 'foto do seu trabalho' : 'fotos dos seus trabalhos'}` : 'Sem fotos por enquanto', ok: d.photos.length > 0 },
        { label: d.testimonials.length ? `${d.testimonials.length} ${d.testimonials.length === 1 ? 'depoimento' : 'depoimentos'}` : 'Sem depoimentos por enquanto', ok: d.testimonials.length > 0 },
        { label: d.faq.length ? `${d.faq.length} ${d.faq.length === 1 ? 'dúvida respondida' : 'dúvidas respondidas'}` : 'Sem dúvidas frequentes', ok: d.faq.length > 0 },
        { label: [address ? 'Endereço' : '', address ? 'horários' : 'Horários', ig ? 'Instagram' : ''].filter(Boolean).join(', ').replace(/, ([^,]*)$/, ' e $1'), ok: true },
        { label: 'Botão de agendar em toda a página', ok: true },
      ],
    };
  }

  private async proposeReview(intro: string) {
    this.backToReview = false;
    this.setData({ focus: SECTION_ANCHOR.hero });
    await this.say([
      intro,
      { card: this.reviewCard() },
      this.isDesktop()
        ? 'Dá uma olhada na prévia ao lado, rolando até o fim. Posso publicar?'
        : 'Dá uma olhada na página inteira, no botão "Ver página" ali em cima. Posso publicar?',
    ], { stage: 'review', suggestions: ['Pode publicar', 'Quero trocar o modelo', 'Quero outras cores'] });
  }

  /** Pela revisão: reabre uma parte e, ao confirmar, volta para a revisão. */
  private async reopen(part: AnaGoto) {
    this.backToReview = true;
    switch (part) {
      case 'look': await this.proposeLooks(['Claro. Toca num modelo pra ver como fica:']); return;
      case 'style': await this.proposeStyle('Essas cores e letras combinam com o seu modelo:'); return;
      case 'texts':
        // Sem texto dela ainda (pulou ou nem chegou): em vez de mostrar o
        // texto pronto da área, a Ana pede que ela conte.
        if (!this.d.aboutText) { await this.askAbout(['Claro.']); return; }
        await this.proposeTexts('Os textos estão assim. Me fala o que você quer mudar:');
        return;
      case 'service-texts': await this.proposeServiceTexts('As explicações estão assim. Me fala qual você quer mudar:'); return;
      case 'photos': await this.askPhotos(['Pode mandar as fotos por aqui:']); return;
      case 'testimonials': await this.askTestimonials(); return;
      case 'faq': await this.askFaq(); return;
      case 'contacts': await this.askContacts(); return;
    }
  }

  // ── Pular uma parte ────────────────────────────────────────────────────────

  private closePending(status: AnaCardStatus) {
    if (this.pending) { this.setCard(this.pending, status); this.pending = null; }
  }

  private async skip(st: AnaStage) {
    const back = this.backToReview;
    switch (st) {
      case 'photos':
        this.closePending('info');
        if (back) { await this.proposeReview('Tudo bem.'); return; }
        await this.askAbout(['Sem problema. A galeria fica escondida por enquanto, e você coloca as fotos depois na aba Minha Página.']);
        return;
      case 'about':
        this.closePending('replaced');
        if (back) { await this.proposeReview('Tudo bem.'); return; }
        // Pulou: sai junto o texto que estava em conferência.
        this.setData({ hero: null, aboutText: null, aboutSkipped: true });
        await this.say(['Tudo bem. A parte "sobre você" fica fora da página por enquanto: eu não escrevo sobre você sem você me contar. Dá pra colocar depois na aba Minha Página.']);
        await this.writeServiceTexts(`Agora escrevi uma explicação curta pra cada serviço, pra quem for agendar saber o que está incluso:`);
        return;
      case 'testimonials':
      case 'testimonials-check':
        this.closePending(this.d.testimonials.length ? 'saved' : 'replaced');
        if (back) { await this.proposeReview('Tudo bem.'); return; }
        await this.askFaq(this.d.testimonials.length ? [] : ['Sem problema. A parte de depoimentos fica escondida até você ter algum, e você coloca depois na aba Minha Página.']);
        return;
      case 'faq':
      case 'faq-check':
        this.closePending(this.d.faq.length ? 'saved' : 'replaced');
        if (back) { await this.proposeReview('Tudo bem.'); return; }
        await this.askContacts(this.d.faq.length ? [] : ['Tranquilo, dá pra colocar depois.']);
        return;
      case 'contacts':
        await this.proposeReview('Sem problema. Sua página ficou assim:');
        return;
      case 'whatsapp-ask':
      case 'whatsapp-wait':
        this.stopPoll();
        if (this.waCard) { this.setCard(this.waCard, 'replaced'); this.waCard = null; }
        await this.say(['Tranquilo. Quando quiser conectar, é na aba Mensagens automáticas do painel.']);
        await this.finish();
        return;
      default:
    }
  }

  // ── Gravar (só depois do "sim") ────────────────────────────────────────────

  confirm = (id: string) => {
    if (id !== this.pending || this.busy) return;
    void this.run(() => this.saveCurrent());
  };

  /** Rascunho no banco a cada parte da página. Não segura a conversa. */
  private saveDraft() {
    const site = this.site();
    if (!site) return;
    void saveSiteDraftAction(this.inp.professionalId, site).catch(() => null);
    this.set({ dirty: true });
  }

  private async saveFailed(id: string, why: string, keep: string[]) {
    this.pending = id;
    this.setCard(id, 'pending');
    await this.say([why], { suggestions: keep });
  }

  /** Etapa de conferir sem cartão aberto (conversa retomada): mostra de novo. */
  private async represent() {
    switch (this.stage) {
      case 'services-check': await this.proposeServices('Seus serviços estão assim:'); return;
      case 'hours-check': if (this.d.week) await this.proposeHours('Seus horários estão assim:'); return;
      case 'look': await this.proposeLooks(['Toca num modelo pra ver como fica:']); return;
      case 'style': await this.proposeStyle('As cores e a letra estão assim:'); return;
      case 'texts-check': await this.proposeTexts('Os textos estão assim:'); return;
      case 'svc-texts-check': await this.proposeServiceTexts('As explicações estão assim:'); return;
      case 'testimonials-check': await this.proposeTestimonials('Os depoimentos estão assim:'); return;
      case 'faq-check': await this.proposeFaq('As dúvidas estão assim:'); return;
      case 'review': await this.proposeReview('Sua página está assim:'); return;
      default:
    }
  }

  private async saveCurrent() {
    const id = this.pending;
    if (!id) { await this.represent(); return; }
    const st = this.stage;
    const back = this.backToReview;
    const keep = this.sug;
    this.pending = null;
    this.set({ suggestions: [] });
    this.setCard(id, 'saving');
    const pid = this.inp.professionalId;

    if (st === 'services-check') {
      const rows = this.d.services;
      const remove = [...this.createdIds].filter((x) => !rows.some((r) => r.id === x));
      const res = await salvarServicosIniciaisAction({
        upsert: rows.map((r) => ({ id: r.id, name: r.name, price_cents: r.priceCents, duration_minutes: r.durationMinutes })),
        remove,
      }).catch(() => null);
      if (!res || !res.success) {
        await this.saveFailed(id, res && !res.success ? res.error : 'Não consegui salvar agora. Toca em "Pode salvar" de novo?', keep);
        return;
      }
      remove.forEach((x) => this.createdIds.delete(x));
      this.setData({
        area: this.d.area ?? guessArea(rows.map((r) => r.name)),
        services: rows.map((r) => {
          if (r.id) return r;
          const saved = res.services.find((s) => sameServiceName(s.name, r.name));
          if (saved) { this.createdIds.add(saved.id); return { ...r, id: saved.id }; }
          return r;
        }),
      });
      this.setCard(id, 'saved');
      this.set({ done: [...this.snap.done, 'servicos'], phase: 'horarios', dirty: true });
      const n = rows.length;
      const saved = `Salvei! ${n === 1 ? 'Esse serviço já aparece' : `Esses ${n} serviços já aparecem`} pra quem for agendar.`;
      if (this.d.week) {
        await this.say([saved, 'Seus horários de atendimento estão assim:', { card: { kind: 'hours', week: this.d.week } }, 'É isso mesmo? Se mudou, me fala.'], {
          stage: 'hours-check', suggestions: ['Pode salvar'],
        });
      } else {
        await this.say([saved, 'Agora me diz: em que dias e horários você atende? Se tiver pausa pro almoço, fala também.'], {
          stage: 'hours',
          suggestions: ['Segunda a sexta, das 9h às 18h, com almoço do meio-dia à uma', 'Terça a sábado, das 9h às 19h'],
        });
      }
      return;
    }

    if (st === 'hours-check') {
      const res = await updateAvailabilityAction(pid, rulesFromWeek(pid, this.d.week!)).catch(() => null);
      if (!res || !res.success) {
        await this.saveFailed(id, 'Não consegui salvar os horários agora. Toca em "Pode salvar" de novo?', keep);
        return;
      }
      this.setCard(id, 'saved');
      this.set({ done: [...this.snap.done, 'horarios'], dirty: true });
      if (this.includePage) {
        this.set({ phase: 'pagina' });
        this.setData({ pageStarted: true, lookWave: 0 });
        await this.proposeLooks([
          'Horários salvos.',
          `Agora a sua página pro link da bio. Nela ${this.c.um} vê suas fotos, seus serviços explicados, o que ${this.c.outros} falaram, e já agenda ali mesmo. Vamos montar em 8 partes rapidinhas.`,
          `Primeiro, a cara dela. Separei os modelos que mais combinam com ${AREA_WORD[this.niche]}, cada um com um jeito diferente de organizar a página. Toca num pra ver como fica:`,
        ]);
        return;
      }
      await this.say(['Horários salvos.', 'Sua página já existe, então por aqui eu não mexo nela: pra mudar, é na aba Minha Página.']);
      await this.afterPage();
      return;
    }

    if (st === 'look') {
      await this.wait(250);
      this.setCard(id, 'saved');
      this.saveDraft();
      const name = getLook(this.d.lookId)?.name ?? 'modelo';
      if (back) { await this.proposeReview(`Trocado pro ${name}.`); return; }
      await this.proposeStyle(`Boa escolha! Agora as cores e a letra. Essas combinam com o ${name}, e a primeira é a original do modelo:`);
      return;
    }

    if (st === 'style') {
      await this.wait(250);
      this.setCard(id, 'saved');
      this.saveDraft();
      if (back) { await this.proposeReview('Pronto, trocado.'); return; }
      await this.askPhotos(['Ficou com a sua cara.', 'Agora as fotos dos seus trabalhos. É o que mais faz alguém marcar um horário.']);
      return;
    }

    if (st === 'texts-check') {
      this.setCard(id, 'saved');
      this.saveDraft();
      if (back) { await this.proposeReview('Texto trocado.'); return; }
      await this.writeServiceTexts('Agora escrevi uma explicação curta pra cada serviço, pra quem for agendar saber o que está incluso:');
      return;
    }

    if (st === 'svc-texts-check') {
      const results = await Promise.all(this.d.services
        .filter((s) => s.id && s.description)
        .map((s) => updateServiceAction(pid, s.id!, { description: s.description }).catch(() => null)));
      if (results.some((r) => !r || !r.success)) {
        await this.saveFailed(id, 'Não consegui salvar as explicações agora. Toca em "Pode usar" de novo?', keep);
        return;
      }
      this.setCard(id, 'saved');
      this.set({ dirty: true });
      this.saveDraft();
      await this.afterServiceTexts();
      return;
    }

    if (st === 'testimonials-check') {
      this.setCard(id, 'saved');
      this.saveDraft();
      if (back) { await this.proposeReview('Depoimentos na página.'); return; }
      await this.askFaq();
      return;
    }

    if (st === 'faq-check') {
      this.setCard(id, 'saved');
      this.saveDraft();
      if (back) { await this.proposeReview('Dúvidas na página.'); return; }
      await this.askContacts();
      return;
    }

    if (st === 'review') {
      const site = this.site()!;
      const res = await publishSiteAction(pid, site).catch(() => null);
      if (!res || !res.success) {
        await this.saveFailed(id, (res && !res.success && res.error) || 'Não consegui publicar agora. Toca em "Pode publicar" de novo?', keep);
        return;
      }
      // Instagram e endereço também valem para a conta — só onde estava vazio.
      const conta: Record<string, string> = {};
      if (this.d.instagram && !this.inp.seed.instagram) conta.instagram = this.d.instagram;
      if (this.d.city && !this.inp.seed.city) conta.city = this.d.city;
      if (this.d.address && !this.inp.seed.address) conta.address = this.d.address;
      if (Object.keys(conta).length) await updateProfessionalAction(pid, conta).catch(() => null);
      this.setCard(id, 'saved');
      this.setData({ published: true });
      this.set({ done: [...this.snap.done, 'pagina'], phaseNote: undefined, dirty: true });
      await this.say([
        { card: { kind: 'published', url: this.pageUrl }, status: 'info' },
        'Sua página está no ar! Esse é o link pra colocar na bio do Instagram.',
      ]);
      await this.afterPage();
      return;
    }

    // Cartão sem gravação própria (não deveria chegar aqui).
    this.setCard(id, 'saved');
  }

  // ── Fotos e prints ─────────────────────────────────────────────────────────

  sendPhotos = (files: File[]) => {
    const list = files.filter((f) => f.type.startsWith('image/'));
    if (!list.length || this.busy) return;
    const st = this.stage;
    const msgId = this.nid();
    this.set({ suggestions: [] });
    this.push({ id: msgId, from: 'me', photos: list.map((f) => URL.createObjectURL(f)) });
    void this.run(async () => {
      if (st === 'testimonials' || st === 'testimonials-check') { await this.readPrints(list); return; }
      if (!this.d.pageStarted) {
        await this.say(['Guarda essas fotos aí: elas entram na parte da página, daqui a pouco, e eu te peço na hora certa.'], { suggestions: this.sug });
        return;
      }
      await this.receivePhotos(list, msgId, st);
    });
  };

  private async receivePhotos(files: File[], msgId: string, st: AnaStage) {
    this.set({ typing: true });
    const room = Math.max(0, 12 - this.d.photos.length);
    const urls: string[] = [];
    let failed = '';
    for (const file of files.slice(0, room)) {
      const res = await uploadSiteImage(this.inp.professionalId, file, 'galeria');
      if (res.ok && res.url) urls.push(res.url); else failed = res.error || 'Não consegui enviar uma das fotos.';
    }
    if (!urls.length) {
      await this.say([failed || 'A galeria já está cheia. Você troca as fotos depois, na aba Minha Página.'], { suggestions: this.sug });
      return;
    }
    // A mensagem dela passa a apontar para as fotos guardadas (o endereço
    // temporário do aparelho some ao recarregar).
    this.set({ messages: this.snap.messages.map((m) => (m.id === msgId && 'photos' in m ? { ...m, photos: urls } : m)) });
    const cover = !this.inp.seed.photoUrl && !this.d.photos.length;
    this.setData({ photos: [...this.d.photos, ...urls], focus: SECTION_ANCHOR.gallery });
    this.saveDraft();
    const got = `Recebi! Coloquei ${urls.length === 1 ? 'a foto' : `as ${urls.length} fotos`} na galeria${cover ? ' e usei a primeira na capa' : ''}.${failed ? ` ${failed}` : ''}`;
    if (st !== 'photos') { await this.say([got], { suggestions: this.sug }); return; }
    this.closePending('saved');
    if (this.backToReview) { await this.proposeReview(got); return; }
    await this.askAbout([got]);
  }

  /** Print de elogio: a IA lê e devolve só o que o cliente escreveu. */
  private async readPrints(files: File[]) {
    this.set({ typing: true });
    const before = this.d.testimonials.length;
    for (const file of files.slice(0, 3)) {
      const image = await toJpegDataUrl(file).catch(() => null);
      if (!image) continue;
      const res = await this.ask('', { image, stage: 'testimonials' });
      if (typeof res === 'string') { await this.fail(res); return; }
      if (res.intent === 'update' && res.testimonials) {
        const known = this.d.testimonials;
        this.setData({
          testimonials: res.testimonials.map((x) => ({ ...x, fromPrint: known.find((k) => k.text === x.text)?.fromPrint ?? !known.some((k) => k.text === x.text) })),
          focus: SECTION_ANCHOR.testimonials,
        });
      } else if (files.length === 1) {
        await this.say([res.say || 'Não achei um elogio de cliente nessa imagem. Manda o print da conversa ou do comentário?'], { suggestions: this.sug });
        return;
      }
    }
    const got = this.d.testimonials.length - before;
    if (got <= 0) {
      await this.say(['Não achei elogio de cliente nessas imagens. Manda o print da conversa ou do comentário?'], { suggestions: this.sug });
      return;
    }
    await this.proposeTestimonials(files.length === 1 ? 'Li o print. Ficou assim, só com o primeiro nome:' : 'Li os prints. Ficou assim, só com o primeiro nome:');
  }

  // ── Botões dos cartões ─────────────────────────────────────────────────────

  /** "Mudar algo": a Ana pergunta o quê. */
  change = (id: string) => {
    if (this.busy) return;
    const m = this.snap.messages.find((x) => x.id === id);
    if (!m || !('card' in m) || id !== this.pending) return;
    const kind = m.card.kind;
    void this.run(async () => {
      if (kind === 'looks') { await this.otherLooks(); return; }
      if (kind === 'style') {
        this.setData({ palettePage: this.d.palettePage + 1 });
        await this.proposeStyle('Tem essas também. Se quiser uma cor específica, é só me falar:');
        return;
      }
      const ask: Record<string, [string, string[]]> = {
        services: ['O que você quer mudar? Pode ser o preço, o tempo, tirar ou pôr um serviço.', []],
        hours: ['O que você quer mudar? Pode ser um dia, o horário de fechar ou o almoço.', ['Não paro pro almoço']],
        texts: ['O que você quer mudar? Pode me mandar o texto do jeito que preferir.', ['Muda a frase da capa']],
        'service-texts': ['Qual serviço e o que mudar?', []],
        testimonials: ['Quer tirar algum ou mandar outro? Pode mandar mais prints também.', ['Pode colocar']],
        faq: ['O que você quer mudar ou acrescentar?', ['Pode usar']],
        page: ['O que você quer mudar?', ['Quero trocar o modelo', 'Quero outras cores', 'Muda a frase da capa']],
      };
      const [q, sug] = ask[kind] ?? ['O que você quer mudar?', []];
      await this.say([q], { suggestions: sug });
    });
  };

  /** Toque numa opção do cartão (modelo, cor, letra): muda a prévia na hora. */
  pick = (id: string, value: string) => {
    if (id !== this.pending) return;
    if (this.stage === 'look') {
      this.setData({ lookId: value, paletteId: null, fontId: null, focus: SECTION_ANCHOR.hero });
      this.patchCard(id, { selectedId: value });
      return;
    }
    if (this.stage !== 'style') return;
    const look = getLook(this.d.lookId);
    if (value.startsWith('palette:')) {
      const p = value.slice(8);
      this.setData({ paletteId: p === look?.paletteId ? null : p, focus: SECTION_ANCHOR.hero });
      this.patchCard(id, { paletteId: p });
    } else if (value.startsWith('font:')) {
      const f = value.slice(5);
      this.setData({ fontId: f === look?.fontPairId ? null : f, focus: SECTION_ANCHOR.hero });
      this.patchCard(id, { fontId: f });
    }
  };

  // ── WhatsApp e fim ─────────────────────────────────────────────────────────

  private async afterPage() {
    if (this.phases.includes('whatsapp') && !this.d.whatsapp) {
      this.set({ phase: 'whatsapp', phaseNote: undefined });
      await this.say([
        'Última coisa: quer conectar seu WhatsApp? Aí a confirmação e o lembrete saem sozinhos, pelo seu número, pra quem agendou. Cai muito a falta.',
      ], { stage: 'whatsapp-ask', suggestions: ['Quero conectar', 'Deixar pra depois'] });
      return;
    }
    await this.finish();
  }

  private async connectWhatsApp(otherPhone?: string) {
    const phone = otherPhone && otherPhone.length >= 10 ? otherPhone : this.inp.whatsapp;
    this.set({ typing: true });
    const res = await connectWhatsAppAction({ phone }).catch(() => null);
    if (!res || !res.success) {
      await this.say([
        !res ? 'Não consegui falar com o WhatsApp agora.' : res.error || 'Não deu certo agora.',
        'Quer tentar de novo ou deixar pra depois?',
      ], { stage: 'whatsapp-ask', suggestions: ['Quero conectar', 'Deixar pra depois'] });
      return;
    }
    if (res.alreadyConnected) { await this.whatsappConnected(null); return; }
    if (!res.paircode) {
      await this.say(['O WhatsApp não me devolveu o código agora. Você conecta depois, na aba Mensagens automáticas do painel.']);
      await this.finish();
      return;
    }
    await this.say([
      `Vou conectar no número ${maskPhone(phone)}. Pega o celular:`,
      { card: { kind: 'whatsapp', phone: maskPhone(phone), code: res.paircode }, status: 'waiting' },
    ], { stage: 'whatsapp-wait', suggestions: ['Deixar pra depois'] });
    const cardId = this.snap.messages[this.snap.messages.length - 1].id;
    this.waCard = cardId;
    const started = Date.now();
    this.poll = setInterval(async () => {
      if (document.hidden) return;
      if (Date.now() - started > 5 * 60 * 1000) {
        this.stopPoll();
        this.setCard(cardId, 'replaced');
        this.waCard = null;
        void this.say(['Esse código venceu. Quer que eu gere outro?'], { stage: 'whatsapp-ask', suggestions: ['Quero conectar', 'Deixar pra depois'] });
        return;
      }
      const r = await checkWhatsAppStatusAction().catch(() => null);
      if (r?.status === 'open' && this.poll) void this.whatsappConnected(cardId);
    }, 3000);
  }

  private stopPoll() { if (this.poll) { clearInterval(this.poll); this.poll = null; } }

  private async whatsappConnected(cardId: string | null) {
    this.stopPoll();
    this.waCard = null;
    if (cardId) this.setCard(cardId, 'connected');
    void setupWebhookAction().catch(() => {});
    this.setData({ whatsapp: true });
    this.set({ done: [...this.snap.done, 'whatsapp'], dirty: true });
    await this.say([`Conectou! A partir de agora ${this.c.seus} recebem a confirmação e o lembrete pelo seu WhatsApp.`]);
    await this.finish();
  }

  private hoursLabel(): string {
    const week = this.d.week;
    const on = week ? WEEK_ORDER.filter((x) => week.days[x].active) : [];
    if (!on.length) return 'Horários salvos';
    const n = (x: number) => WEEKDAY_LONG[x].toLowerCase();
    return on.length === 1 ? `Atende ${n(on[0])}` : `Atende de ${n(on[0])} a ${n(on[on.length - 1])}`;
  }

  private async finish() {
    this.stopPoll();
    const d = this.d;
    const n = d.services.length;
    const base = this.inp.baseUrl.replace(/\/+$/, '');
    const hasPage = d.published || this.inp.existingSiteStatus === 'published';
    const card: AnaCard = {
      kind: 'done',
      url: hasPage ? this.pageUrl : `${base}/agendar/${this.inp.slug}`,
      checks: [
        { label: `${n} ${n === 1 ? 'serviço' : 'serviços'} com preço${d.services.every((s) => s.description) ? ' e explicação' : ''}`, ok: true },
        { label: this.hoursLabel(), ok: true },
        ...(this.includePage || hasPage ? [{ label: hasPage ? 'Página no ar' : 'Página: falta publicar', ok: hasPage }] : []),
        ...(this.inp.whatsappConnected !== null
          ? [{ label: d.whatsapp ? 'WhatsApp conectado' : 'WhatsApp: conecte quando quiser', ok: d.whatsapp }]
          : []),
      ],
    };
    this.set({ phase: 'pronto', phaseNote: undefined });
    await this.say([
      { card, status: 'info' },
      'Pra mudar qualquer coisa depois, é nas abas Serviços, Disponibilidade e Minha Página do painel. E pode me chamar no botão da Ana pra tirar dúvida ou marcar um horário.',
    ], { stage: 'done' });
  }

  // ── Microfone (ditado) ─────────────────────────────────────────────────────

  toggleMic = () => {
    if (this.recorder) {
      if (this.recorder.state !== 'inactive') this.recorder.stop();
      return;
    }
    if (this.busy) return;
    void this.startMic();
  };

  private async startMic() {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      void this.say(['Não consegui usar o microfone neste aparelho. Pode escrever que eu entendo do mesmo jeito.'], { suggestions: this.sug });
      return;
    }
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      void this.say(['O microfone está bloqueado neste aparelho. Libera nas permissões do navegador ou escreve aqui, que eu entendo do mesmo jeito.'], { suggestions: this.sug });
      return;
    }
    const chunks: Blob[] = [];
    const rec = new MediaRecorder(stream);
    this.recorder = rec;
    rec.ondataavailable = (e) => { if (e.data.size > 0) chunks.push(e.data); };
    rec.onstop = () => {
      stream.getTracks().forEach((t) => t.stop());
      this.recorder = null;
      this.set({ listening: false });
      void this.transcribe(new Blob(chunks, { type: rec.mimeType || 'audio/webm' }));
    };
    rec.start();
    this.set({ listening: true });
  }

  private async transcribe(audio: Blob) {
    if (audio.size < 800) return; // toque sem fala
    this.set({ typing: true });
    try {
      const form = new FormData();
      form.append('file', audio, 'audio.webm');
      const res = await fetch('/api/transcribe?montagem=1', { method: 'POST', body: form });
      const json = res.ok ? await res.json().catch(() => null) as { text?: string } | null : null;
      this.set({ typing: false });
      const text = json?.text?.trim();
      if (text) { this.send(text, { voice: true }); return; }
      void this.say([res.status === 402 ? ERROR_SAY.limite : 'Não consegui ouvir direito. Pode falar de novo ou escrever?'], { suggestions: this.sug });
    } catch {
      void this.say(['Não consegui ouvir direito. Pode falar de novo ou escrever?'], { suggestions: this.sug });
    }
  }

  // ── Aparelho ───────────────────────────────────────────────────────────────

  private readSaved(): Persisted | null {
    try {
      const raw = JSON.parse(localStorage.getItem(storageKey(this.inp.professionalId)) || 'null') as Persisted | null;
      return raw && raw.v === 1 && raw.stage !== 'done' && Array.isArray(raw.messages) && raw.messages.length ? raw : null;
    } catch { return null; }
  }

  private restore(s: Persisted) {
    // O código do WhatsApp não sobrevive: volta para a pergunta.
    const waiting = s.stage === 'whatsapp-wait';
    this.stage = waiting ? 'whatsapp-ask' : s.stage;
    this.pending = s.pending;
    this.createdIds = new Set(s.createdIds);
    const messages = s.messages
      // Foto que ainda não tinha subido aponta para um endereço que morreu.
      .filter((m) => !('photos' in m) || m.photos.every((p) => !p.startsWith('blob:')))
      .map((m) => ('card' in m && (m.status === 'saving' || (waiting && m.status === 'waiting'))
        ? { ...m, status: (m.status === 'saving' ? 'pending' : 'replaced') as AnaCardStatus }
        : m));
    const part = PAGE_PARTS[this.stage];
    this.snap = {
      ...this.snap,
      messages,
      data: { ...this.snap.data, ...s.data, whatsapp: this.inp.whatsappConnected === true || s.data.whatsapp },
      phase: s.phase,
      done: s.done,
      dirty: s.dirty,
      phaseNote: part ? `parte ${part} de 8` : this.stage === 'review' ? 'revisão' : undefined,
      suggestions: STAGE_SUGGESTIONS[this.stage] ?? [],
    };
    this.sug = this.snap.suggestions;
  }

  private persist() {
    if (!this.opened) return;
    try {
      const s: Persisted = {
        v: 1, stage: this.stage, data: this.snap.data, messages: this.snap.messages.slice(-80),
        phase: this.snap.phase, done: this.snap.done, pending: this.pending,
        createdIds: [...this.createdIds], dirty: this.snap.dirty,
      };
      localStorage.setItem(storageKey(this.inp.professionalId), JSON.stringify(s));
    } catch { /* modo privativo ou aparelho cheio */ }
  }
}

/** Print reduzido para JPEG (lado maior até 1400px): leve para a IA ler. */
async function toJpegDataUrl(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('imagem inválida'));
      el.src = url;
    });
    const scale = Math.min(1, 1400 / Math.max(img.width, img.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.width * scale);
    canvas.height = Math.round(img.height * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('sem canvas');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.8);
  } finally {
    URL.revokeObjectURL(url);
  }
}
