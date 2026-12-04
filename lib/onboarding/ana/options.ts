/**
 * ============================================================================
 * LUME · "Montar com a Ana" — o que ela oferece para escolher
 * ============================================================================
 * Modelos, cores e letras que a Ana mostra em cada cartão, sempre da Coleção
 * Ateliê e sempre começando pelos que combinam com a área da pessoa.
 *
 * Arquivo PURO (sem React / sem servidor).
 */

import { SITE_LOOKS, getLook, isAtelieLook, LOOK_VIBE_LABEL, type SiteLook } from '@/lib/site/looks';
import { SITE_PALETTES, getPalette } from '@/lib/site/palettes';
import { SITE_FONT_PAIRS } from '@/lib/site/fonts';
import { NICHE_PRESETS, type NicheId } from '@/lib/site/presets';
import { luminance } from '@/lib/site/theme';
import type { AnaTurnOption } from './protocol';

const ATELIE = SITE_LOOKS.filter(isAtelieLook);
const ATELIE_PALETTES = SITE_PALETTES.filter((p) => p.group === 'atelie');
const isDark = (paletteId: string) => luminance(getPalette(paletteId)?.colors.background ?? '#ffffff') < 0.35;

/** Tira de `pool` até `n` modelos, primeiro um de cada desenho. */
function pickVaried(pool: SiteLook[], n: number): SiteLook[] {
  const out: SiteLook[] = [];
  for (const l of pool) {
    if (out.length >= n) break;
    if (!out.some((o) => o.templateId === l.templateId)) out.push(l);
  }
  for (const l of pool) {
    if (out.length >= n) break;
    if (!out.includes(l)) out.push(l);
  }
  return out;
}

/**
 * Os modelos em duas levas de 4: os indicados para a área (um de cada
 * desenho, com o recomendado na frente) e os "outros".
 */
export function looksForNiche(niche: NicheId): { first: string[]; second: string[] } {
  const rank = (l: SiteLook) => l.niches.indexOf(niche);
  const match = ATELIE.filter((l) => rank(l) >= 0).sort((a, b) => rank(a) - rank(b));
  const rec = match.find((l) => l.id === NICHE_PRESETS[niche]?.recommendedLookId);
  const ordered = rec ? [rec, ...match.filter((l) => l !== rec)] : match;

  const first = pickVaried(ordered, 4);
  const own = ordered.filter((l) => !first.includes(l));
  const others = ATELIE.filter((l) => rank(l) < 0);
  // Área com poucos modelos próprios: completa a primeira leva com os demais.
  while (first.length < 4 && others.length) first.push(others.shift()!);
  // Segunda leva: o que sobrou da área e, só então, um pouco de cada desenho.
  const second = own.slice(0, 4);
  for (const l of pickVaried(others, 4)) { if (second.length < 4) second.push(l); }
  return { first: first.map((l) => l.id), second: second.map((l) => l.id) };
}

/**
 * As cores do cartão: a do próprio modelo e mais três, primeiro as do mesmo
 * clima (claras com claras, escuras com escuras). `page` gira as outras
 * ("Outras cores"); `wanted` é a que ela pediu ou tocou e precisa aparecer.
 */
export function paletteOptions(lookId: string, wanted: string | null, page = 0): string[] {
  const own = getLook(lookId)?.paletteId ?? ATELIE_PALETTES[0].id;
  const dark = isDark(own);
  const others = [
    ...ATELIE_PALETTES.filter((p) => p.id !== own && isDark(p.id) === dark),
    ...ATELIE_PALETTES.filter((p) => p.id !== own && isDark(p.id) !== dark),
  ].map((p) => p.id);
  const start = others.length ? (page * 3) % others.length : 0;
  const turn = [...others.slice(start), ...others.slice(0, start)];
  const extra = wanted && wanted !== own ? [wanted, ...turn.filter((id) => id !== wanted)] : turn;
  return [own, ...extra].slice(0, 4);
}

const FONTS_BARBER = ['barlow-barlow', 'bodoni-jost', 'dmserif-dmsans', 'hanken-instrument', 'marcellus-jost'];
const FONTS_DEFAULT = ['cormorant-jost', 'instrument-hanken', 'fraunces-figtree', 'jost-cormorant', 'playfair-poppins', 'hanken-instrument', 'marcellus-jost'];

/** As letras do cartão: a do modelo e mais duas que combinam com a área. */
export function fontOptions(lookId: string, niche: NicheId, wanted: string | null): string[] {
  const own = getLook(lookId)?.fontPairId ?? SITE_FONT_PAIRS[0].id;
  const pool = (niche === 'barber' ? FONTS_BARBER : FONTS_DEFAULT).filter((id) => id !== own);
  const extra = wanted && wanted !== own ? [wanted, ...pool.filter((id) => id !== wanted)] : pool;
  return [own, ...extra].slice(0, 3);
}

// ── O que a IA enxerga para escolher pelo que a pessoa descreveu ────────────

export function lookCatalog(): AnaTurnOption[] {
  return ATELIE.map((l) => ({
    id: l.id,
    name: l.name,
    about: `${LOOK_VIBE_LABEL[l.vibe]}, ${isDark(l.paletteId) ? 'fundo escuro' : 'fundo claro'}. ${l.tagline}`,
  }));
}

export function paletteCatalog(): AnaTurnOption[] {
  return ATELIE_PALETTES.map((p) => ({
    id: p.id,
    name: p.name,
    about: `${isDark(p.id) ? 'Fundo escuro' : 'Fundo claro'}. ${p.bestFor}`,
  }));
}

export function fontCatalog(): AnaTurnOption[] {
  const ids = Array.from(new Set([...FONTS_DEFAULT, ...FONTS_BARBER]));
  return SITE_FONT_PAIRS.filter((f) => ids.includes(f.id)).map((f) => ({ id: f.id, name: f.name, about: f.mood }));
}
