import type { Setting } from '@/types/database';

/**
 * AS CHAVES DA RECEPÇÃO, LIDAS NUM LUGAR SÓ
 * -----------------------------------------
 * São duas coisas diferentes, ligadas em telas diferentes:
 *
 *   PEDIR A CONFIRMAÇÃO DE PRESENÇA   (Mensagens automáticas → lembrete do dia anterior)
 *     settings.reception_enabled      o lembrete pede a confirmação
 *     settings.reception_button       …com botões na conversa (senão, só o link)
 *     settings.reception_reschedule   …deixando o cliente reagendar por ali
 *
 *   A CHEGADA DO CLIENTE              (Configurações → Recepção)
 *     settings.reception_arrival      botão "Chegou" no painel e na tela da recepção
 *     settings.reception_access       o link da tela só da recepção está valendo
 *
 * O pedido de confirmação NÃO é uma mensagem à parte: vai dentro do lembrete
 * automático do dia anterior (e do botão "Enviar lembrete"). Por isso ele mora
 * no cartão desse lembrete — não há como sair duas mensagens.
 *
 * Sem servidor nem segredo: serve para página, ação e componente.
 */

type ReceptionSource = Pick<
  Setting,
  'reception_enabled' | 'reception_button' | 'reception_reschedule' | 'reception_arrival' | 'reception_access'
> | null | undefined;

export interface ReceptionFlags {
  /** O lembrete pede a confirmação de presença. */
  ask: boolean;
  /** …com botões na conversa. */
  button: boolean;
  /** …e o cliente pode reagendar por ali. */
  reschedule: boolean;
  /** Botão "Chegou". */
  arrival: boolean;
  /** O painel mostra as marcas ("Cliente confirmou", "Chegou") e o botão de marcar a resposta à mão. */
  marks: boolean;
  /** O link da tela da recepção está ligado (só vale com `arrival`). */
  access: boolean;
}

export function receptionFlags(settings: ReceptionSource): ReceptionFlags {
  const ask = !!settings?.reception_enabled;
  // Banco ainda sem a coluna (migração v63 pendente): vale o de antes, quando
  // uma chave só ligava as duas coisas. Ninguém perde o "Chegou" no intervalo.
  const arrival = typeof settings?.reception_arrival === 'boolean' ? settings.reception_arrival : ask;
  return {
    ask,
    button: ask && !!settings?.reception_button,
    reschedule: ask && settings?.reception_reschedule !== false,
    arrival,
    marks: ask || arrival,
    access: arrival && !!settings?.reception_access,
  };
}

/** Como o lembrete do dia anterior pede a confirmação. */
export type PresenceAskMode = 'off' | 'link' | 'buttons';

export const PRESENCE_ASK_MODES: readonly PresenceAskMode[] = ['off', 'link', 'buttons'];

export function isPresenceAskMode(value: unknown): value is PresenceAskMode {
  return typeof value === 'string' && (PRESENCE_ASK_MODES as readonly string[]).includes(value);
}

export function presenceAskMode(settings: ReceptionSource): PresenceAskMode {
  if (!settings?.reception_enabled) return 'off';
  return settings.reception_button ? 'buttons' : 'link';
}

/** A opção de reagendar como a tela mostra (quem nunca mexeu encontra marcada). */
export function presenceAskReschedule(settings: ReceptionSource): boolean {
  return settings?.reception_reschedule !== false;
}

/**
 * O que gravar em `settings` para a escolha feita na tela. "Não pedir" desliga
 * só o pedido: o jeito (link ou botões) e o reagendar ficam como estavam, para
 * quem religar encontrar a mesma configuração.
 */
export function presenceAskPatch(
  mode: PresenceAskMode,
  reschedule: boolean,
): Pick<Setting, 'reception_enabled' | 'reception_button' | 'reception_reschedule'> {
  if (mode === 'off') return { reception_enabled: false };
  return {
    reception_enabled: true,
    reception_button: mode === 'buttons',
    reception_reschedule: reschedule === true,
  };
}
