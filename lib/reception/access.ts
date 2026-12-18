import { createHmac, timingSafeEqual } from 'crypto';
import { appUrl } from '@/lib/mail-templates';
import { packId, unpackId } from '@/lib/appointments/presence-token';

/**
 * LINK DA TELA DA RECEPÇÃO
 * ------------------------
 * /recepcao/<token> abre a tela só da recepção: a agenda do dia, sem valores
 * e sem o resto da conta. Quem tem o link entra; não existe senha.
 *
 * O token é o id da conta, a versão do link e uma assinatura (HMAC com
 * SESSION_SECRET, prefixo próprio — não serve como cookie, nem como link de
 * confirmação de presença, e o contrário também não). Nada secreto fica no
 * banco: o painel remonta o link sempre que precisa mostrar.
 *
 * "Trocar o link" soma 1 em settings.reception_access_version. O link antigo
 * continua com a assinatura certa, mas carrega a versão velha — e quem
 * confere (lib/reception/desk.ts → resolveDeskAccess) recusa.
 *
 * Só no servidor (usa `crypto` e o segredo).
 */

function secret(): string | null {
  const s = process.env.SESSION_SECRET;
  return s && s.length >= 16 ? s : null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** 160 bits: é a chave de uma tela que mostra nomes e telefones, não só um "confirmo". */
const SIGN_BYTES = 20;

function sign(professionalId: string, version: number, key: string): string {
  return createHmac('sha256', key)
    .update(`recepcao:${professionalId}:${version}`)
    .digest()
    .subarray(0, SIGN_BYTES)
    .toString('base64url');
}

const validVersion = (v: unknown): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 1_000_000;

/** A versão gravada na conta (1 enquanto a coluna não existe ou nunca foi trocada). */
export function accessVersionOf(settings: { reception_access_version?: number | null } | null | undefined): number {
  const v = settings?.reception_access_version;
  return validVersion(v) ? v : 1;
}

/** Token do link desta conta, nesta versão. `null` sem SESSION_SECRET. */
export function receptionAccessToken(professionalId: string, version: number): string | null {
  const key = secret();
  if (!key || !professionalId || !validVersion(version)) return null;
  const id = UUID.test(professionalId) ? professionalId.toLowerCase() : professionalId;
  return `${packId(id)}.${version.toString(36)}.${sign(id, version, key)}`;
}

/** Lê o token. Devolve a conta e a versão, ou `null` se a assinatura não bate. */
export function readReceptionAccessToken(
  token: string | null | undefined,
): { professionalId: string; version: number } | null {
  const key = secret();
  if (!key || typeof token !== 'string' || token.length < 10 || token.length > 300) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [idPart, versionPart, signature] = parts;
  const professionalId = unpackId(idPart);
  if (!professionalId || !/^[0-9a-z]{1,6}$/.test(versionPart)) return null;
  const version = parseInt(versionPart, 36);
  if (!validVersion(version)) return null;
  const a = Buffer.from(signature);
  const b = Buffer.from(sign(professionalId, version, key));
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  // O token tem de voltar a ser ele mesmo: fecha a porta para grafias alternativas.
  return receptionAccessToken(professionalId, version) === token ? { professionalId, version } : null;
}

export function receptionDeskPath(token: string): string {
  return `/recepcao/${token}`;
}

/** O link completo, para a profissional copiar e mandar à recepção. */
export function receptionAccessUrl(professionalId: string, version: number): string | null {
  const token = receptionAccessToken(professionalId, version);
  return token ? `${appUrl()}${receptionDeskPath(token)}` : null;
}
