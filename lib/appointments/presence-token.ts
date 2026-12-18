import { createHmac, timingSafeEqual } from 'crypto';
import { appUrl } from '@/lib/mail-templates';
import { presencePath } from './presence';

/**
 * LINK DE CONFIRMAÇÃO DE PRESENÇA
 * -------------------------------
 * Vai no lembrete do WhatsApp e abre a página pública /presenca/<token>.
 *
 * O token é o id do agendamento mais uma assinatura (HMAC com SESSION_SECRET,
 * prefixo próprio — não serve como cookie nem como link de e-mail). Nada fica
 * gravado no banco: quem não tem o segredo não monta o link de outro horário,
 * e trocar uma letra do id invalida a assinatura.
 *
 * Não tem prazo próprio de validade de propósito: a página confere o
 * agendamento na hora (cancelado ou de um dia que já passou = link sem uso).
 *
 * Só no servidor (usa `crypto` e o segredo).
 */

function secret(): string | null {
  const s = process.env.SESSION_SECRET;
  return s && s.length >= 16 ? s : null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** 128 bits da assinatura: sobra para um link que só confirma presença, e o link fica curto. */
function sign(appointmentId: string, key: string): string {
  return createHmac('sha256', key).update(`presenca:${appointmentId}`).digest().subarray(0, 16).toString('base64url');
}

/** id → pedaço do link. UUID vai nos 16 bytes dele ("u…", 23 letras); o resto, em texto ("s…"). */
export function packId(id: string): string {
  if (UUID.test(id)) return `u${Buffer.from(id.replace(/-/g, ''), 'hex').toString('base64url')}`;
  return `s${Buffer.from(id, 'utf8').toString('base64url')}`;
}

export function unpackId(part: string): string | null {
  const body = part.slice(1);
  if (!body) return null;
  try {
    if (part[0] === 'u') {
      const hex = Buffer.from(body, 'base64url').toString('hex');
      if (hex.length !== 32) return null;
      return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
    }
    if (part[0] === 's') return Buffer.from(body, 'base64url').toString('utf8') || null;
  } catch {
    return null;
  }
  return null;
}

/** Token do link deste agendamento. `null` sem SESSION_SECRET (aí o lembrete sai sem link). */
export function presenceToken(appointmentId: string): string | null {
  const key = secret();
  if (!key || !appointmentId) return null;
  // UUID sempre em minúsculas (é como o banco devolve): um id, um link.
  const id = UUID.test(appointmentId) ? appointmentId.toLowerCase() : appointmentId;
  return `${packId(id)}.${sign(id, key)}`;
}

/** Lê o token do link. Devolve o id do agendamento, ou `null` se a assinatura não bate. */
export function readPresenceToken(token: string | null | undefined): string | null {
  const key = secret();
  if (!key || !token || token.length > 200) return null;
  const dot = token.lastIndexOf('.');
  if (dot <= 1) return null;
  const id = unpackId(token.slice(0, dot));
  if (!id) return null;
  const a = Buffer.from(token.slice(dot + 1));
  const b = Buffer.from(sign(id, key));
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  // O id tem de voltar ao MESMO link: fecha a porta para grafias alternativas do mesmo id.
  return presenceToken(id) === token ? id : null;
}

/** O link completo que vai na mensagem. */
export function presenceUrl(appointmentId: string): string | null {
  const token = presenceToken(appointmentId);
  return token ? `${appUrl()}${presencePath(token)}` : null;
}

/** A assinatura tem sempre este tamanho (16 bytes em base64url, sem preenchimento). */
const SIGN_LENGTH = 22;

/**
 * O mesmo token, na forma que vai DENTRO de um botão do WhatsApp: sem o ponto
 * que separa o id da assinatura. Sobra só letra, número, "-" e "_" (ver o
 * comentário de PRESENCE_BUTTON_PREFIX). A assinatura é sempre o final.
 */
export function presenceButtonToken(appointmentId: string): string | null {
  const token = presenceToken(appointmentId);
  if (!token) return null;
  const dot = token.lastIndexOf('.');
  return token.slice(0, dot) + token.slice(dot + 1);
}

/** Lê o token que voltou num toque de botão. `null` se a assinatura não bate. */
export function readPresenceButtonToken(buttonToken: string | null | undefined): string | null {
  if (!buttonToken || buttonToken.length <= SIGN_LENGTH + 1 || buttonToken.length > 200) return null;
  if (!/^[A-Za-z0-9_-]+$/.test(buttonToken)) return null;
  return readPresenceToken(`${buttonToken.slice(0, -SIGN_LENGTH)}.${buttonToken.slice(-SIGN_LENGTH)}`);
}

/** A agenda pública da conta: é o link que vai para quem pede para reagendar. */
export function bookingPageUrl(slug?: string | null): string | null {
  const clean = (slug || '').trim();
  return clean ? `${appUrl()}/agendar/${clean}` : null;
}

/**
 * Os links de confirmação dos horários que ainda podem levá-lo no lembrete
 * (confirmados, de hoje em diante, sem resposta do cliente). É o que as telas
 * do painel recebem para o botão "Enviar lembrete".
 */
export function presenceLinksFor(
  appointments: Array<{ id: string; status: string; date: string; client_confirmed_at?: string | null; arrived_at?: string | null }>,
  todayISO: string,
): Record<string, string> {
  const links: Record<string, string> = {};
  for (const a of appointments) {
    if (a.status !== 'confirmed' || a.date < todayISO || a.client_confirmed_at || a.arrived_at) continue;
    const url = presenceUrl(a.id);
    if (url) links[a.id] = url;
  }
  return links;
}
