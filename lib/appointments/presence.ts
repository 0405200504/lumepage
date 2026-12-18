import type { Appointment } from '@/types/database';

/**
 * Recepção — a parte que não depende de servidor: o que vai escrito no
 * lembrete e quando o link de confirmação faz sentido.
 */

/** A linha que o lembrete ganha quando a recepção está ligada. */
export const PRESENCE_LINE = 'Confirme sua presença aqui:';

/** Caminho da página pública em que o cliente confirma. */
export function presencePath(token: string): string {
  return `/presenca/${token}`;
}

/** Acrescenta o link de confirmação ao fim do lembrete. Sem link, a mensagem volta igual. */
export function withPresenceLink(message: string, url?: string | null): string {
  const link = (url || '').trim();
  if (!link) return message;
  return `${(message || '').trimEnd()}\n\n${PRESENCE_LINE} ${link}`;
}

/**
 * O lembrete deste horário deve levar o link? Só horário confirmado, de hoje
 * em diante, que o cliente ainda não confirmou (nem chegou).
 */
export function wantsPresenceLink(
  appt: Pick<Appointment, 'status' | 'date' | 'client_confirmed_at' | 'arrived_at'>,
  todayISO: string,
): boolean {
  return appt.status === 'confirmed'
    && appt.date >= todayISO
    && !appt.client_confirmed_at
    && !appt.arrived_at;
}

/* ── Botões na conversa (opcionais dentro da recepção — migrações v61 e v62) ── */

/** O que vai escrito em cada botão. O WhatsApp corta o texto de botão em 20 letras. */
export const PRESENCE_BUTTON_LABEL = 'Confirmar presença';
export const RESCHEDULE_BUTTON_LABEL = 'Reagendar';

/**
 * Começo do identificador de cada botão. O resto é o token assinado do horário
 * na forma de botão (presence-token → presenceButtonToken): só letras, números,
 * "-" e "_". Sem ponto nem dois-pontos de propósito — o servidor de envio usa
 * "copy:", "call:" e "url:" para outros tipos de botão, e foi um identificador
 * só com letras e hífen que voltou inteiro no teste em aparelho de verdade
 * (17/12/2026).
 */
export const PRESENCE_BUTTON_PREFIX = 'lume-presenca-';
export const RESCHEDULE_BUTTON_PREFIX = 'lume-reagendar-';

/** As duas linhas que o lembrete ganha quando sai com um botão… */
export const PRESENCE_BUTTON_LINE = 'Toque no botão abaixo para confirmar sua presença.';
export const PRESENCE_BUTTON_FALLBACK = 'Se o botão não aparecer, confirme por aqui:';
/** …e quando sai com os dois ("Confirmar presença" e "Reagendar"). */
export const PRESENCE_BUTTONS_LINE = 'Toque em um dos botões abaixo para confirmar sua presença ou reagendar.';
export const PRESENCE_BUTTONS_FALLBACK = 'Se os botões não aparecerem, use este link:';

/**
 * O lembrete que sai COM botão. O link continua na mensagem de propósito: o
 * WhatsApp não mostra botão em todo aparelho, e o servidor de envio avisa que
 * o recurso pode parar sem aviso. Sem link, a mensagem volta igual.
 * `reschedule` = a mensagem leva também o botão "Reagendar".
 */
export function withPresenceButton(message: string, url?: string | null, opts: { reschedule?: boolean } = {}): string {
  const link = (url || '').trim();
  if (!link) return message;
  const [line, fallback] = opts.reschedule
    ? [PRESENCE_BUTTONS_LINE, PRESENCE_BUTTONS_FALLBACK]
    : [PRESENCE_BUTTON_LINE, PRESENCE_BUTTON_FALLBACK];
  return `${(message || '').trimEnd()}\n\n${line}\n${fallback} ${link}`;
}

/** Os botões no formato do servidor de envio: "texto|identificador". */
export function presenceButtonChoice(buttonToken: string): string {
  return `${PRESENCE_BUTTON_LABEL}|${PRESENCE_BUTTON_PREFIX}${buttonToken}`;
}
export function rescheduleButtonChoice(buttonToken: string): string {
  return `${RESCHEDULE_BUTTON_LABEL}|${RESCHEDULE_BUTTON_PREFIX}${buttonToken}`;
}

/** Acha uma chave sem depender de maiúsculas (cada versão do servidor escreve de um jeito). */
function pick(obj: unknown, key: string): unknown {
  if (!obj || typeof obj !== 'object') return undefined;
  const want = key.toLowerCase();
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    if (k.toLowerCase() === want) return v;
  }
  return undefined;
}

function asObject(value: unknown): Record<string, unknown> | null {
  if (value && typeof value === 'object' && !Array.isArray(value)) return value as Record<string, unknown>;
  if (typeof value === 'string' && value.trim().startsWith('{')) {
    try {
      const parsed = JSON.parse(value);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
    } catch { return null; }
  }
  return null;
}

const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

/**
 * O identificador do botão que o cliente tocou, ou '' se a mensagem não é um
 * toque em botão.
 *
 * Lê o campo próprio do servidor (`buttonOrListid`). Se ele vier vazio, olha
 * só o topo do conteúdo de uma mensagem que É resposta de botão. De propósito
 * NÃO procura o identificador no conteúdo inteiro: quem responde o lembrete
 * por texto ("não vou poder ir") cita a mensagem com o botão, e o
 * identificador vem junto na citação. Texto digitado nunca confirma presença.
 */
export function pressedButtonId(message: Record<string, unknown> | null | undefined): string {
  if (!message) return '';
  const direct = text(message.buttonOrListid);
  if (direct) return direct;

  const type = `${text(message.messageType)} ${text(message.type)}`;
  if (!/response|reply/i.test(type)) return '';
  const content = asObject(message.content);
  if (!content) return '';

  // Botão comum, botão de modelo e item de lista.
  const simple = text(pick(content, 'selectedButtonId')) || text(pick(content, 'selectedId'))
    || text(pick(pick(content, 'singleSelectReply'), 'selectedRowId'));
  if (simple) return simple;

  // Botão do formato atual: o identificador vem dentro de um JSON em texto.
  const flow = asObject(pick(content, 'nativeFlowResponseMessage'));
  const params = asObject(pick(flow, 'paramsJson'));
  return text(pick(params, 'id'));
}

/** A chegada só se marca no dia do atendimento. */
export function canMarkArrival(
  appt: Pick<Appointment, 'status' | 'date' | 'arrived_at'>,
  todayISO: string,
): boolean {
  return appt.status === 'confirmed' && appt.date === todayISO && !appt.arrived_at;
}
