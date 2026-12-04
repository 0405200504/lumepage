/**
 * Chaves do aparelho (localStorage) da configuração guiada. Ficam aqui, e não
 * dentro dos componentes, para o painel poder lê-las sem carregar o assistente
 * inteiro junto.
 */

/** Etapa em que ela parou, áreas escolhidas e se já terminou: `{ step, areas, done }`. */
export const setupStorageKey = (professionalId: string) => `lume_setup_v2:${professionalId}`;

/** '1' quando ela copiou ou compartilhou o link (marca "Divulgar seu link"). */
export const linkSharedKey = (professionalId: string) => `lume_link_shared:${professionalId}`;

/** Último estado conhecido do WhatsApp: a Início abre certa enquanto confere de novo. */
export const whatsappOkKey = (professionalId: string) => `lume_wa_ok:${professionalId}`;

export function markLinkShared(professionalId: string) {
  try { localStorage.setItem(linkSharedKey(professionalId), '1'); } catch { /* modo privativo */ }
}
