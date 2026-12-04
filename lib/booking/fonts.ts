/**
 * ============================================================================
 * LUME · Letras da tela de agendamento
 * ============================================================================
 * A profissional não escolhe "uma fonte": escolhe uma DUPLA já casada (título
 * + texto). O título carrega a personalidade; o texto continua fácil de ler
 * num celular, com o dedo, no meio do dia.
 *
 * A dupla padrão é a do próprio produto (Hanken Grotesk + Inter), que já vem
 * carregada pelo app: por isso ela não tem `href`. As demais pedem a folha do
 * Google Fonts só com os pesos que a tela usa.
 *
 * Arquivo PURO (sem React / sem servidor).
 */

export interface BookingFont {
  id: string;
  /** Nome mostrado nos ajustes. */
  name: string;
  /** Em poucas palavras: a sensação que a dupla passa. */
  mood: string;
  titleFamily: string;
  bodyFamily: string;
  /** Pilhas completas, com as fontes do produto como reserva. */
  titleStack: string;
  bodyStack: string;
  /** Peso do título: serifa de vitrine só existe em 400; grotesca pede 700. */
  titleWeight: number;
  titleTracking: string;
  /** Acerto óptico: famílias miúdas crescem para ocupar o mesmo espaço. */
  titleScale: number;
  /** Folha do Google Fonts. Ausente = a dupla já vem com o app. */
  href?: string;
}

const APP_TITLE = "var(--font-hanken), ui-sans-serif, system-ui, -apple-system, sans-serif";
const APP_BODY = "var(--font-inter), ui-sans-serif, system-ui, -apple-system, sans-serif";
const css2 = (families: string) => `https://fonts.googleapis.com/css2?${families}&display=swap`;

export const BOOKING_FONTS: BookingFont[] = [
  {
    id: 'lume',
    name: 'Lume',
    mood: 'Limpa e atual',
    titleFamily: 'Hanken Grotesk',
    bodyFamily: 'Inter',
    titleStack: APP_TITLE,
    bodyStack: APP_BODY,
    titleWeight: 700,
    titleTracking: '-0.025em',
    titleScale: 1,
  },
  {
    id: 'classica',
    name: 'Clássica',
    mood: 'Elegante, de revista',
    titleFamily: 'Playfair Display',
    bodyFamily: 'Inter',
    titleStack: `'Playfair Display', Georgia, 'Times New Roman', serif`,
    bodyStack: APP_BODY,
    titleWeight: 600,
    titleTracking: '-0.012em',
    titleScale: 1,
    href: css2('family=Playfair+Display:wght@500;600;700'),
  },
  {
    id: 'alta-costura',
    name: 'Alta-costura',
    mood: 'Fina e sofisticada',
    titleFamily: 'Cormorant Garamond',
    bodyFamily: 'Jost',
    titleStack: `'Cormorant Garamond', Georgia, 'Times New Roman', serif`,
    bodyStack: `'Jost', ${APP_BODY}`,
    titleWeight: 600,
    titleTracking: '-0.008em',
    titleScale: 1.16,
    href: css2('family=Cormorant+Garamond:wght@500;600;700&family=Jost:wght@400;500;600;700'),
  },
  {
    id: 'editorial',
    name: 'Editorial',
    mood: 'Calorosa, com personalidade',
    titleFamily: 'Fraunces',
    bodyFamily: 'Figtree',
    titleStack: `'Fraunces', Georgia, 'Times New Roman', serif`,
    bodyStack: `'Figtree', ${APP_BODY}`,
    titleWeight: 600,
    titleTracking: '-0.02em',
    titleScale: 1,
    href: css2('family=Fraunces:opsz,wght@9..144,500;9..144,600;9..144,700&family=Figtree:wght@400;500;600;700'),
  },
  {
    id: 'vitrine',
    name: 'Vitrine',
    mood: 'Marcante, de boutique',
    titleFamily: 'DM Serif Display',
    bodyFamily: 'DM Sans',
    titleStack: `'DM Serif Display', Georgia, 'Times New Roman', serif`,
    bodyStack: `'DM Sans', ${APP_BODY}`,
    titleWeight: 400,
    titleTracking: '-0.01em',
    titleScale: 1.04,
    href: css2('family=DM+Serif+Display&family=DM+Sans:opsz,wght@9..40,400;9..40,500;9..40,600;9..40,700'),
  },
  {
    id: 'moderna',
    name: 'Moderna',
    mood: 'Geométrica e jovem',
    titleFamily: 'Outfit',
    bodyFamily: 'Inter',
    titleStack: `'Outfit', ${APP_TITLE}`,
    bodyStack: APP_BODY,
    titleWeight: 600,
    titleTracking: '-0.022em',
    titleScale: 1,
    href: css2('family=Outfit:wght@500;600;700'),
  },
  {
    id: 'delicada',
    name: 'Delicada',
    mood: 'Arredondada e acolhedora',
    titleFamily: 'Quicksand',
    bodyFamily: 'Nunito',
    titleStack: `'Quicksand', ${APP_TITLE}`,
    bodyStack: `'Nunito', ${APP_BODY}`,
    titleWeight: 700,
    titleTracking: '-0.015em',
    titleScale: 1,
    href: css2('family=Quicksand:wght@600;700&family=Nunito:wght@400;500;600;700'),
  },
  {
    id: 'forte',
    name: 'Forte',
    mood: 'Direta, de barbearia',
    titleFamily: 'Barlow Condensed',
    bodyFamily: 'Barlow',
    titleStack: `'Barlow Condensed', ${APP_TITLE}`,
    bodyStack: `'Barlow', ${APP_BODY}`,
    titleWeight: 700,
    titleTracking: '0em',
    titleScale: 1.14,
    href: css2('family=Barlow+Condensed:wght@600;700&family=Barlow:wght@400;500;600;700'),
  },
];

export const BOOKING_DEFAULT_FONT = 'lume';

export function getBookingFont(id?: string | null): BookingFont {
  return BOOKING_FONTS.find((f) => f.id === id) ?? BOOKING_FONTS[0];
}

/** Só aceita um id da lista: o que vier de fora disso volta para a padrão. */
export function normalizeBookingFont(id?: string | null): string {
  return getBookingFont(id).id;
}

/** As variáveis que trocam a letra dentro da casca do agendamento. */
export function bookingFontVars(id?: string | null): Record<string, string> {
  const f = getBookingFont(id);
  return {
    '--font-display': f.titleStack,
    '--font-sans': f.bodyStack,
    '--bk-title-weight': String(f.titleWeight),
    '--bk-title-tracking': f.titleTracking,
    '--bk-title-scale': String(f.titleScale),
  };
}
