/**
 * ============================================================================
 * LUME · "Montar com a Ana" — o contrato entre a tela e o cérebro
 * ============================================================================
 * A tela (AnaSetup) só desenha: conversa, cartões de conferência e a prévia.
 * Quem decide o que a Ana diz e o que vai para o banco é o "cérebro"
 * (`AnaBrain`). Hoje existem dois:
 *  - o roteiro do protótipo (conversa simulada, nada grava);
 *  - o de verdade (a IA propõe, a tela mostra, só o "sim" grava).
 *
 * Regra que vale para os dois: a Ana NUNCA grava sem a pessoa confirmar o
 * cartão. Ela propõe (cartão `pending`), a pessoa toca em "Pode salvar" ou
 * responde "sim", e só então o cartão vira `saved`.
 *
 * Arquivo PURO (só tipos).
 */

import type { WeekHours } from '@/lib/onboarding/hours';
import type { SiteConfig } from '@/types/site';
import type { PublicService } from '@/components/site/types';

/** As etapas que a barra de cima acompanha. */
export type AnaPhase = 'servicos' | 'horarios' | 'pagina' | 'whatsapp';

export const ANA_PHASE_LABEL: Record<AnaPhase, string> = {
  servicos: 'Serviços',
  horarios: 'Horários',
  pagina: 'Sua página',
  whatsapp: 'WhatsApp',
};

export interface AnaServiceRow {
  name: string;
  durationMinutes: number;
  priceCents: number;
}

/** Um modelo pronto para escolher (ver lib/site/looks.ts). */
export interface AnaLookOption {
  id: string;
  /** "Foto ao lado do texto", "Tudo centralizado"… — o layout em palavras. */
  layoutLabel?: string;
}

/** O que a Ana mostra para conferir. Cada tipo vira um cartão. */
export type AnaCard =
  | { kind: 'services'; items: AnaServiceRow[] }
  | { kind: 'hours'; week: WeekHours }
  /** Modelos que combinam com a área dela; tocar num muda a prévia na hora. */
  | { kind: 'looks'; options: AnaLookOption[]; selectedId: string }
  /** Cores e letras que combinam com o modelo escolhido. */
  | {
      kind: 'style'; paletteIds: string[]; fontIds: string[]; paletteId: string; fontId: string;
      /** Amostra das letras com o nome dela ("Barbearia do Diego"), não um texto de salão. */
      sample?: { title: string; text: string };
    }
  /** Pedido de fotos: o cartão tem o botão que abre a galeria do aparelho. */
  | { kind: 'photos'; min: number; max: number }
  /** Frase da capa e "sobre você", escritas a partir do que ela contou. */
  | { kind: 'texts'; headline: string; subheadline: string; about: string }
  /** Os serviços com a explicação que vai na página. */
  | { kind: 'service-texts'; items: (AnaServiceRow & { description: string })[] }
  /** Depoimentos REAIS (print ou texto dela). Lista vazia = só o pedido. */
  | { kind: 'testimonials'; items: { name: string; text: string; fromPrint?: boolean }[] }
  | { kind: 'faq'; items: { question: string; answer: string }[] }
  /** Revisão antes de publicar: o modelo e o que a página tem. */
  | {
      kind: 'page';
      lookName: string;
      /** Cores do modelo para a amostra do cartão. */
      swatch: { background: string; primary: string; foreground: string };
      checks: { label: string; ok: boolean }[];
    }
  | { kind: 'published'; url: string }
  | { kind: 'whatsapp'; phone: string; code: string }
  | { kind: 'done'; url: string; checks: { label: string; ok: boolean }[] };

/**
 * - `pending`: esperando a pessoa conferir (mostra os botões);
 * - `saving`: gravando;
 * - `saved`: gravado (✓, sem botões);
 * - `replaced`: a Ana refez o cartão mais abaixo (fica apagadinho);
 * - `waiting` / `connected`: só no WhatsApp, enquanto espera o código.
 */
export type AnaCardStatus = 'pending' | 'saving' | 'saved' | 'replaced' | 'waiting' | 'connected' | 'info';

export type AnaMessage =
  | { id: string; from: 'ana'; text: string }
  | { id: string; from: 'me'; text: string; voice?: boolean }
  | { id: string; from: 'me'; photos: string[] }
  | { id: string; from: 'ana'; card: AnaCard; status: AnaCardStatus };

export interface AnaPreview {
  /** Para a prévia do agendamento (antes da página existir). */
  services: { name: string; duration: number; priceCents: number }[];
  hoursSummary?: string;
  /** A página montada até aqui (`null` = ainda não chegou nessa parte). */
  site: { config: SiteConfig; templateId: string } | null;
  siteServices: PublicService[];
  /** Parte da página que a prévia mostra (id de seção, ver SECTION_ANCHOR). */
  focusAnchor?: string;
}

export interface AnaBrain {
  messages: AnaMessage[];
  /** A Ana está escrevendo. */
  typing: boolean;
  /** O microfone está ouvindo. */
  listening: boolean;
  /** Respostas prontas para tocar — quem é leiga não precisa digitar. */
  suggestions: string[];
  phase: AnaPhase | 'pronto';
  /** Detalhe da etapa na barra de cima ("parte 2 de 8"). */
  phaseNote?: string;
  done: AnaPhase[];
  /** Etapas que existem nesta conta (WhatsApp só se o plano tem). */
  phases: AnaPhase[];
  preview: AnaPreview;

  send(text: string, opts?: { voice?: boolean }): void;
  sendPhotos(files: File[]): void;
  /** "Pode salvar" / "Pode publicar" do cartão. Igual a responder "sim". */
  confirm(messageId: string): void;
  /** "Mudar algo" do cartão: a Ana pergunta o quê. */
  change(messageId: string): void;
  /** Toque numa opção do cartão (modelo, cor, letra). Muda a prévia na hora;
   *  só o botão de confirmar encerra a escolha. */
  pick(messageId: string, value: string): void;
  /** Toque no microfone: começa a ouvir; outro toque, envia. */
  toggleMic(): void;
}
