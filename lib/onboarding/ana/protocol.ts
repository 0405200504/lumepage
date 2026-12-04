/**
 * ============================================================================
 * LUME · "Montar com a Ana" — o que a tela pergunta e o que a IA devolve
 * ============================================================================
 * A conversa anda por etapas fixas (serviços → horários → página → WhatsApp).
 * Quem decide a etapa e o que vai para o banco é a TELA
 * (components/onboarding/ana/useAnaBrain). A IA só faz uma coisa: lê o que a
 * pessoa escreveu naquela etapa e devolve, em formato fixo, o que entendeu.
 *
 * Por isso a IA não tem ferramenta nenhuma de gravar: mesmo que ela entenda
 * errado, o máximo que acontece é um cartão errado na tela, que a pessoa
 * corrige antes do "Pode salvar".
 *
 * Arquivo PURO (só tipos e listas) — usado pela tela e pelo servidor.
 */

import type { AreaId } from '@/lib/onboarding/catalog';

export const ANA_STAGES = [
  'services', 'services-check', 'hours', 'hours-check',
  'look', 'style', 'photos', 'about', 'texts-check',
  'svc-texts', 'svc-texts-check',
  'testimonials', 'testimonials-check', 'faq', 'faq-check',
  'contacts', 'review', 'whatsapp-ask', 'whatsapp-wait', 'done',
] as const;

export type AnaStage = typeof ANA_STAGES[number];

/** Partes da página que dá para reabrir pela revisão ("quero trocar o modelo"). */
export const ANA_GOTO = ['look', 'style', 'texts', 'service-texts', 'photos', 'testimonials', 'faq', 'contacts'] as const;
export type AnaGoto = typeof ANA_GOTO[number];

export interface AnaTurnService {
  name: string;
  priceCents: number;
  durationMinutes: number;
  description?: string;
}

export interface AnaTurnWeek {
  /** Índice = dia da semana (0 = domingo). */
  days: { active: boolean; start: string; end: string }[];
  lunch: { on: boolean; start: string; end: string };
}

export interface AnaTurnOption { id: string; name: string; about: string }

/** O que a tela já sabe — vai junto para a IA corrigir em cima, não do zero. */
export interface AnaTurnState {
  firstName: string;
  brandName: string;
  area?: AreaId | null;
  role?: string;
  services?: AnaTurnService[];
  week?: AnaTurnWeek | null;
  looks?: AnaTurnOption[];
  lookId?: string;
  palettes?: AnaTurnOption[];
  fonts?: AnaTurnOption[];
  paletteId?: string;
  fontId?: string;
  hero?: { headline: string; highlight: string; subheadline: string };
  aboutText?: string;
  testimonials?: { name: string; text: string }[];
  faq?: { question: string; answer: string }[];
  phone?: string;
}

export interface AnaTurnRequest {
  stage: AnaStage;
  /** O que ela escreveu (ou ditou). Vazio só em `svc-texts`, que é a Ana escrevendo. */
  text: string;
  /** Print de um elogio (data URL). Só nas etapas de depoimento. */
  image?: string;
  /** As últimas falas, para "é 30" fazer sentido depois de "quanto é a barba?". */
  history?: { from: 'ana' | 'me'; text: string }[];
  state: AnaTurnState;
}

/**
 * - `confirm`: aprovou o cartão;
 * - `skip`: quer pular / deixar para depois;
 * - `update`: deu informação nova ou pediu mudança (os dados vêm completos);
 * - `more`: quer ver outras opções (modelos);
 * - `goto`: na revisão, quer mexer numa parte (`goto`);
 * - `other`: dúvida ou mensagem que não deu para aproveitar — só a fala.
 */
export type AnaIntent = 'confirm' | 'skip' | 'update' | 'more' | 'goto' | 'other';

export interface AnaTurnResult {
  intent: AnaIntent;
  /** A fala da Ana (texto simples). */
  say: string;
  area?: AreaId;
  role?: string;
  services?: AnaTurnService[];
  week?: AnaTurnWeek;
  lookId?: string;
  paletteId?: string;
  fontId?: string;
  hero?: { headline: string; highlight: string; subheadline: string };
  aboutText?: string;
  descriptions?: { name: string; description: string }[];
  testimonials?: { name: string; text: string }[];
  faq?: { question: string; answer: string }[];
  contacts?: { instagram: string; address: string; city: string };
  goto?: AnaGoto;
  phone?: string;
}

/** Erros que a tela trata com uma fala própria. */
export type AnaTurnError = 'limite' | 'indisponivel' | 'bloqueada' | 'sessao' | 'calma' | 'erro';
