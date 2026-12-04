/**
 * ============================================================================
 * LUME · Cor da tela de agendamento
 * ============================================================================
 * A profissional escolhe UMA cor. Daqui sai tudo o que a tela precisa dela:
 *
 *   · a escala de 11 degraus (50…950) na mesma matiz, com a claridade de cada
 *     degrau copiada da escala vinho do produto;
 *   · os papéis: preenchimento do botão, texto sobre ele, link, fundo suave;
 *   · as três paradas do cetim (sombra, meio, brilho) e a cor do texto que
 *     vai por cima dele.
 *
 * A conta é feita em OKLCH, que é o espaço onde "mesma claridade" quer dizer
 * a mesma coisa em qualquer matiz: é o que deixa um verde e um rosa com o
 * mesmo peso visual do vinho.
 *
 * Arquivo PURO (sem React / sem servidor): roda na página pública, nos
 * ajustes e nos testes.
 */

export const BOOKING_DEFAULT_COLOR = '#6B1525';

const STEPS = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950] as const;
export type BrandStep = (typeof STEPS)[number];

/** A escala vinho do produto: é dela que vem a claridade de cada degrau. */
const REFERENCE: Record<BrandStep, string> = {
  50: '#FDF4F6', 100: '#F9E7EC', 200: '#F0CBD5', 300: '#DEA0B0', 400: '#C66E84', 500: '#A94257',
  600: '#8C2438', 700: '#6B1525', 800: '#571120', 900: '#430D19', 950: '#2C070F',
};

const WHITE = '#FFFFFF';

export interface Oklch { L: number; C: number; h: number }

/** '#abc' / 'abc' / '#AABBCC' → '#AABBCC'. Qualquer outra coisa → null. */
export function parseHex(value: unknown): string | null {
  let h = String(value ?? '').trim().replace(/^#/, '');
  if (/^[0-9a-f]{3}$/i.test(h)) h = h.split('').map((c) => c + c).join('');
  return /^[0-9a-f]{6}$/i.test(h) ? '#' + h.toUpperCase() : null;
}

function toRgb(hex: string): [number, number, number] {
  const h = hex.slice(1);
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

const toLinear = (c: number) => { c /= 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
const fromLinear = (c: number) => 255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055);

export function hexToOklch(hex: string): Oklch {
  const [r, g, b] = toRgb(hex).map(toLinear);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s;
  let h = (Math.atan2(B, A) * 180) / Math.PI;
  if (h < 0) h += 360;
  return { L, C: Math.hypot(A, B), h };
}

function oklchToLinear(L: number, C: number, h: number): [number, number, number] {
  const rad = (h * Math.PI) / 180;
  const a = C * Math.cos(rad), b = C * Math.sin(rad);
  const l = Math.pow(L + 0.3963377774 * a + 0.2158037573 * b, 3);
  const m = Math.pow(L - 0.1055613458 * a - 0.0638541728 * b, 3);
  const s = Math.pow(L - 0.0894841775 * a - 1.2914855480 * b, 3);
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s,
  ];
}

const inGamut = (lin: number[]) => lin.every((v) => v >= -0.0005 && v <= 1.0005);

/** OKLCH → hex. Fora do sRGB, perde saturação até caber (matiz e claridade ficam). */
export function oklchToHex({ L, C, h }: Oklch): string {
  let lin = oklchToLinear(L, C, h);
  if (!inGamut(lin)) {
    let lo = 0, hi = C;
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) / 2;
      if (inGamut(oklchToLinear(L, mid, h))) lo = mid; else hi = mid;
    }
    lin = oklchToLinear(L, lo, h);
  }
  const p = (v: number) => Math.round(Math.min(255, Math.max(0, fromLinear(Math.min(1, Math.max(0, v)))))).toString(16).padStart(2, '0');
  return ('#' + p(lin[0]) + p(lin[1]) + p(lin[2])).toUpperCase();
}

function luminance(hex: string): number {
  const [r, g, b] = toRgb(hex).map(toLinear);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Contraste WCAG 2 entre duas cores (1 a 21). */
export function contrast(a: string, b: string): number {
  const la = luminance(a), lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

const PROFILE = Object.fromEntries(STEPS.map((s) => [s, hexToOklch(REFERENCE[s])])) as Record<BrandStep, Oklch>;

const hueDiff = (a: number, b: number) => {
  let d = a - b;
  while (d > 180) d -= 360;
  while (d < -180) d += 360;
  return d;
};
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

export interface BrandPalette {
  /** A cor escolhida, normalizada. */
  color: string;
  scale: Record<BrandStep, string>;
  /** Preenchimento do botão principal e do que está selecionado. */
  accent: string;
  accentHover: string;
  /** Texto e ícone sobre o preenchimento: branco, ou tinta escura em cor clara. */
  onAccent: string;
  /** A cor da marca quando ela é TEXTO sobre branco (sempre 4,5:1 ou mais). */
  link: string;
}

/**
 * A escala e os papéis a partir de uma cor.
 *
 * Cada degrau herda a claridade do degrau vinho correspondente, a saturação
 * proporcional à da cor nova e a matiz dela. Os degraus mais escuros que a
 * cor têm a saturação contida (até 1,3× a do vinho): é o que mantém o fundo
 * sóbrio mesmo quando a cor é um azul ou um rosa elétrico.
 */
export function brandPalette(input: unknown): BrandPalette {
  const color = parseHex(input) ?? BOOKING_DEFAULT_COLOR;
  const base = hexToOklch(color);

  let anchor: BrandStep = STEPS[0];
  for (const s of STEPS) {
    if (Math.abs(PROFILE[s].L - base.L) < Math.abs(PROFILE[anchor].L - base.L)) anchor = s;
  }
  const neutral = base.C < 0.012;
  const ratio = neutral ? 0 : Math.min(2.6, base.C / PROFILE[anchor].C);
  // O vinho puxa para o rosa nos tons claros. Esse desvio é dele: a 30° de
  // distância já zerou, senão um roxo ganharia tons claros azulados.
  const closeness = Math.max(0, 1 - Math.abs(hueDiff(base.h, PROFILE[700].h)) / 30);

  const scale = {} as Record<BrandStep, string>;
  for (const s of STEPS) {
    const p = PROFILE[s];
    const drift = clamp(hueDiff(p.h, PROFILE[anchor].h), -20, 20) * closeness;
    const r = p.L < PROFILE[anchor].L ? Math.min(ratio, 1.3) : ratio;
    scale[s] = oklchToHex({ L: p.L, C: p.C * r, h: base.h + drift });
  }
  scale[anchor] = color;

  const onWhite = contrast(color, WHITE);
  const ink = oklchToHex({ L: 0.22, C: neutral ? 0 : Math.min(base.C, 0.05), h: base.h });
  const onAccent = onWhite >= 4.5 || onWhite >= contrast(color, ink) ? WHITE : ink;
  const accentHover = oklchToHex({ L: Math.max(0.05, base.L - 0.045), C: base.C * 0.9, h: base.h });
  // Texto na cor da marca: a própria cor quando ela lê no branco; senão, o
  // degrau escuro mais próximo da mesma matiz.
  const link = onWhite >= 4.5 ? color : scale[600];

  return { color, scale, accent: color, accentHover, onAccent, link };
}

export interface SatinStops {
  /** As três paradas do tecido: o fundo da dobra, o corpo e o brilho. */
  shadow: string;
  mid: string;
  highlight: string;
  /** As duas tintas que o CSS mescla sobre a sombra para chegar ao meio e ao
   *  brilho (ver `.surface-cetim` em globals.css). */
  midVeil: string;
  highlightVeil: string;
  /** Cor do texto sobre o tecido. */
  ink: string;
  /** true = tecido claro com texto escuro (cores como rosa-bebê, bege, dourado). */
  light: boolean;
}

/**
 * A tinta K que, multiplicada pelo mapa em cinza e somada em "screen" sobre a
 * cor `from`, dá exatamente a passagem de `from` para `to`:
 *   screen(from, g·K) = from + g·K·(1 − from) = from + g·(to − from)
 * quando K = (to − from) / (1 − from), canal a canal.
 */
function veil(from: string, to: string): string {
  const a = toRgb(from), b = toRgb(to);
  const k = a.map((v, i) => {
    const f = v / 255, t = b[i] / 255;
    return f >= 0.999 ? 0 : clamp((t - f) / (1 - f), 0, 1);
  });
  return '#' + k.map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('').toUpperCase();
}

/** A partir desta claridade o tecido sai claro, com texto escuro por cima. */
const LIGHT_FROM = 0.7;

/**
 * O cetim do painel em qualquer cor.
 *
 * A foto do tecido é monocromática: da sombra ao brilho só a claridade e a
 * saturação mudam. Então ela vira dois mapas em cinza (public/textures/
 * cetim-meio.webp e cetim-brilho.webp) e a cor entra por três paradas. As distâncias abaixo foram medidas na foto
 * original, com a cor da marca como referência: para o vinho padrão o
 * resultado é o mesmo tecido do hero do Início.
 *
 * Cor escura ou média → tecido escuro, texto branco, e o brilho nunca passa
 * da claridade em que o branco ainda lê. Cor clara → o tecido fica na cor
 * dela, com brilho quase branco e texto escuro.
 */
export function satinStops(input: unknown): SatinStops {
  const color = parseHex(input) ?? BOOKING_DEFAULT_COLOR;
  const b = hexToOklch(color);
  const neutral = b.C < 0.012;
  const c = (v: number) => (neutral ? 0 : v);
  const light = b.L >= LIGHT_FROM;

  const done = (shadow: string, mid: string, highlight: string, ink: string): SatinStops => ({
    shadow, mid, highlight, ink, light,
    midVeil: veil(shadow, mid),
    highlightVeil: veil(mid, highlight),
  });

  if (light) {
    return done(
      oklchToHex({ L: b.L - 0.085, C: c(b.C * 1.18), h: b.h }),
      oklchToHex({ L: b.L + 0.015, C: c(b.C * 0.95), h: b.h }),
      oklchToHex({ L: Math.min(0.975, b.L + 0.1), C: c(b.C * 0.45), h: b.h }),
      oklchToHex({ L: 0.22, C: c(Math.min(b.C, 0.05)), h: b.h }),
    );
  }

  // 0 = escura como o vinho; 1 = no limite de virar tecido claro.
  const e = clamp((b.L - 0.35) / (LIGHT_FROM - 0.35), 0, 1);
  const sL = clamp(b.L - 0.19, 0.12, 0.33);
  const hL = Math.min(b.L + 0.24, 0.6 + 0.07 * e);
  return done(
    oklchToHex({ L: sL, C: c(Math.min(b.C * lerp(0.51, 0.72, e), 0.13)), h: b.h }),
    oklchToHex({ L: lerp(sL, hL, 0.6), C: c(b.C * lerp(1.26, 1.0, e)), h: b.h }),
    oklchToHex({ L: hL, C: c(b.C * lerp(1.34, 0.92, e)), h: b.h }),
    WHITE,
  );
}

/**
 * As variáveis CSS que recolorem a tela. Vão no `style` da casca do
 * agendamento: como os utilitários do Tailwind e as classes de componente
 * leem `var(--color-…)`, tudo o que está dentro troca de cor sozinho.
 */
export function bookingColorVars(input: unknown): Record<string, string> {
  const p = brandPalette(input);
  const s = satinStops(p.color);
  const vars: Record<string, string> = {};
  for (const step of STEPS) vars[`--color-wine-${step}`] = p.scale[step];
  return {
    ...vars,
    '--color-accent': p.accent,
    '--color-accent-hover': p.accentHover,
    '--color-on-accent': p.onAccent,
    '--color-accent-link': p.link,
    '--color-accent-soft': p.scale[50],
    '--color-accent-soft-border': p.scale[100],
    '--shadow-wine': `0 12px 28px -14px color-mix(in srgb, ${p.accent} 42%, transparent)`,
    '--cetim-sombra': s.shadow,
    '--cetim-meio': s.midVeil,
    '--cetim-brilho': s.highlightVeil,
    '--cetim-tinta': s.ink,
  };
}
