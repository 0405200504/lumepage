/**
 * ============================================================================
 * LUME · Modelos prontos ("looks") da página pública
 * ============================================================================
 * Um LOOK é a página inteira já decidida: layout + paleta + dupla de fontes +
 * cantos. É o que a profissional realmente quer escolher — ela não pensa
 * "quero o layout editorial com a paleta vinho-noturno e a fonte Bodoni",
 * ela pensa "quero AQUELE, o escuro bonito".
 *
 * Os três ingredientes continuam existindo separados (templates, palettes,
 * fonts) e podem ser trocados um a um depois. O look é só um atalho — e é o
 * que multiplica 6 layouts em 22 páginas visualmente diferentes sem escrever
 * um único componente novo.
 *
 * Arquivo PURO (sem React / sem servidor).
 */

import type { SiteTheme } from '@/types/site';
import { getTemplateMeta, type SiteTemplateMeta } from './templates';
import { getPalette, SITE_PALETTES, type SitePalette } from './palettes';
import { getFontPair, type SiteFontPair } from './fonts';
import type { NicheId } from './presets';
import { lighten, mix, luminance } from './theme';

export type LookVibe = 'elegante' | 'clean' | 'acolhedor' | 'ousado' | 'escuro' | 'doce';

export const LOOK_VIBE_LABEL: Record<LookVibe, string> = {
  elegante: 'Elegante',
  clean: 'Clean',
  acolhedor: 'Acolhedor',
  ousado: 'Ousado',
  escuro: 'Escuro',
  doce: 'Doce',
};

export interface SiteLook {
  id: string;
  name: string;
  /** Uma frase curta que descreve o clima — é o que vende o card. */
  tagline: string;
  vibe: LookVibe;
  templateId: string;
  paletteId: string;
  fontPairId: string;
  radius: SiteTheme['radius'];
  /** Nichos em que este look costuma cair bem (usado para recomendar). */
  niches: NicheId[];
}

export const SITE_LOOKS: SiteLook[] = [
  // ── Coleção Ateliê ────────────────────────────────────────────────────────
  // Os modelos novos vêm primeiro: são os que a escolha deve mostrar antes.
  // Cada um tem a SUA paleta e nenhuma família de título aparece mais de duas
  // vezes: é o que faz os 16 parecerem 16 marcas, não 4 páginas recoloridas.
  {
    id: 'atelie-bronze',
    name: 'Ateliê Bronze',
    tagline: 'Creme e bronze, foto em cartão com selo. O clássico que sempre parece caro.',
    vibe: 'elegante',
    templateId: 'atelie-retrato', paletteId: 'rose-champagne', fontPairId: 'playfair-poppins', radius: 'soft',
    niches: ['lashes_brows', 'esthetics', 'nails', 'general'],
  },
  {
    id: 'atelie-vinho',
    name: 'Ateliê Vinho',
    tagline: 'Fundo blush com vinho profundo e serifa fina de alta-costura.',
    vibe: 'elegante',
    templateId: 'atelie-retrato', paletteId: 'atelie-vinho', fontPairId: 'cormorant-jost', radius: 'soft',
    niches: ['nails', 'lashes_brows', 'general'],
  },
  {
    id: 'atelie-manteiga',
    name: 'Ateliê Manteiga',
    tagline: 'Amarelo-manteiga com cacau e serifa macia. Quente, atual e acolhedor.',
    vibe: 'acolhedor',
    templateId: 'atelie-retrato', paletteId: 'atelie-manteiga', fontPairId: 'fraunces-figtree', radius: 'round',
    niches: ['hair', 'massage_spa', 'general'],
  },
  {
    id: 'atelie-brasa',
    name: 'Ateliê Brasa',
    tagline: 'Carvão com laranja-brasa e título de letreiro antigo. Barbearia de respeito.',
    vibe: 'escuro',
    templateId: 'atelie-retrato', paletteId: 'atelie-brasa', fontPairId: 'dmserif-dmsans', radius: 'sharp',
    niches: ['barber', 'general'],
  },
  {
    id: 'maison-noir',
    name: 'Maison Noir',
    tagline: 'Foto de capa, preto e champagne, letra de revista de moda.',
    vibe: 'escuro',
    templateId: 'atelie-capa', paletteId: 'atelie-noir', fontPairId: 'bodoni-jost', radius: 'sharp',
    niches: ['barber', 'hair', 'lashes_brows', 'general'],
  },
  {
    id: 'maison-espresso',
    name: 'Maison Espresso',
    tagline: 'Café escuro e cobre, com cara de barbearia clássica de couro e madeira.',
    vibe: 'escuro',
    templateId: 'atelie-capa', paletteId: 'atelie-espresso', fontPairId: 'playfair-montserrat', radius: 'soft',
    niches: ['barber', 'general'],
  },
  {
    id: 'maison-meianoite',
    name: 'Maison Meia-noite',
    tagline: 'Azul quase preto com latão e letra romana de fachada. Sério e confiável.',
    vibe: 'escuro',
    templateId: 'atelie-capa', paletteId: 'atelie-meianoite', fontPairId: 'marcellus-jost', radius: 'sharp',
    niches: ['barber', 'hair', 'esthetics', 'general'],
  },
  {
    id: 'maison-pedra',
    name: 'Maison Pedra',
    tagline: 'Foto de capa e o resto em tom de pedra com tinta preta. Sóbrio, de arquitetura.',
    vibe: 'clean',
    templateId: 'atelie-capa', paletteId: 'atelie-pedra', fontPairId: 'instrument-hanken', radius: 'sharp',
    niches: ['nails', 'esthetics', 'hair', 'barber', 'general'],
  },
  {
    id: 'galeria-rose',
    name: 'Galeria Rosé',
    tagline: 'Foto em arco, pérola e rosé com muito respiro. Cara de boutique.',
    vibe: 'doce',
    templateId: 'atelie-arco', paletteId: 'atelie-rose', fontPairId: 'cormorant-montserrat', radius: 'round',
    niches: ['nails', 'lashes_brows', 'general'],
  },
  {
    id: 'galeria-lavanda',
    name: 'Galeria Lavanda',
    tagline: 'Lilás bem claro com ameixa e letra de marca de moda. Delicado e atual.',
    vibe: 'doce',
    templateId: 'atelie-arco', paletteId: 'atelie-lavanda', fontPairId: 'jost-cormorant', radius: 'round',
    niches: ['lashes_brows', 'nails', 'esthetics'],
  },
  {
    id: 'galeria-terracota',
    name: 'Galeria Terracota',
    tagline: 'Areia e terracota em arco, com letra romana de boutique. Quente e artesanal.',
    vibe: 'acolhedor',
    templateId: 'atelie-arco', paletteId: 'atelie-terracota', fontPairId: 'marcellus-karla', radius: 'round',
    niches: ['massage_spa', 'hair', 'esthetics'],
  },
  {
    id: 'galeria-bordo',
    name: 'Galeria Bordô',
    tagline: 'Vinho escuro com rosé, em arco. Boutique noturna.',
    vibe: 'escuro',
    templateId: 'atelie-arco', paletteId: 'atelie-bordo', fontPairId: 'instrument-hanken', radius: 'soft',
    niches: ['lashes_brows', 'nails'],
  },
  {
    id: 'revista-carvao',
    name: 'Revista Carvão',
    tagline: 'Título enorme em tinta preta sobre papel. Visual de editorial de moda.',
    vibe: 'ousado',
    templateId: 'atelie-revista', paletteId: 'atelie-carvao', fontPairId: 'bodoni-jost', radius: 'sharp',
    niches: ['hair', 'nails', 'barber', 'general'],
  },
  {
    id: 'revista-petroleo',
    name: 'Revista Petróleo',
    tagline: 'Névoa e azul-petróleo, letra moderna com a palavra-chave em itálico. Para clínica e estética.',
    vibe: 'clean',
    templateId: 'atelie-revista', paletteId: 'atelie-petroleo', fontPairId: 'hanken-instrument', radius: 'soft',
    niches: ['esthetics', 'massage_spa', 'general'],
  },
  {
    id: 'revista-chumbo',
    name: 'Revista Chumbo',
    tagline: 'Chumbo e prata com título de cartaz, em caixa alta. Barbearia moderna e tatuagem.',
    vibe: 'escuro',
    templateId: 'atelie-revista', paletteId: 'atelie-chumbo', fontPairId: 'barlow-barlow', radius: 'sharp',
    niches: ['barber', 'general'],
  },
  {
    id: 'revista-garrafa',
    name: 'Revista Garrafa',
    tagline: 'Verde-garrafa com ouro velho e serifa macia. Marca de herança.',
    vibe: 'escuro',
    templateId: 'atelie-revista', paletteId: 'atelie-garrafa', fontPairId: 'fraunces-figtree', radius: 'sharp',
    niches: ['barber', 'hair', 'massage_spa', 'general'],
  },
  // ── Editorial Nude ────────────────────────────────────────────────────────
  {
    id: 'nude-editorial',
    name: 'Nude Editorial',
    tagline: 'Creme, vinho e serifa em itálico. O clássico da beleza.',
    vibe: 'elegante',
    templateId: 'editorial-nude', paletteId: 'nude-vinho', fontPairId: 'playfair-inter', radius: 'round',
    niches: ['nails', 'general'],
  },
  {
    id: 'boutique-mocha',
    name: 'Boutique Mocha',
    tagline: 'Neutro do início ao fim, com letra de vitrine antiga.',
    vibe: 'elegante',
    templateId: 'editorial-nude', paletteId: 'mocha', fontPairId: 'marcellus-karla', radius: 'soft',
    niches: ['nails', 'esthetics', 'general'],
  },
  {
    id: 'nails-noturno',
    name: 'Nails Noturno',
    tagline: 'Fundo escuro e rosa antigo — a foto do trabalho salta da tela.',
    vibe: 'escuro',
    templateId: 'editorial-nude', paletteId: 'vinho-noturno', fontPairId: 'bodoni-jost', radius: 'soft',
    niches: ['nails', 'lashes_brows'],
  },

  // ── Gold Premium ──────────────────────────────────────────────────────────
  {
    id: 'ouro-discreto',
    name: 'Ouro Discreto',
    tagline: 'Marfim, dourado e muito respiro. Ar de revista de luxo.',
    vibe: 'elegante',
    templateId: 'gold-premium', paletteId: 'marfim-dourado', fontPairId: 'cormorant-inter', radius: 'sharp',
    niches: ['lashes_brows', 'esthetics'],
  },
  {
    id: 'suite-champagne',
    name: 'Suíte Champagne',
    tagline: 'Rosé e champanhe com letra romana. Delicado e caro.',
    vibe: 'elegante',
    templateId: 'gold-premium', paletteId: 'rose-champagne', fontPairId: 'marcellus-karla', radius: 'soft',
    niches: ['lashes_brows', 'general'],
  },
  {
    id: 'black-gold',
    name: 'Black & Gold',
    tagline: 'Preto profundo com dourado. O mais premium do catálogo.',
    vibe: 'escuro',
    templateId: 'gold-premium', paletteId: 'noite-ouro', fontPairId: 'bodoni-jost', radius: 'sharp',
    niches: ['lashes_brows', 'hair', 'general'],
  },
  {
    id: 'esmeralda-noturna',
    name: 'Esmeralda Noturna',
    tagline: 'Verde escuro e sereno. Clima de spa depois do expediente.',
    vibe: 'escuro',
    templateId: 'gold-premium', paletteId: 'esmeralda-escura', fontPairId: 'cormorant-inter', radius: 'sharp',
    niches: ['massage_spa', 'esthetics'],
  },

  // ── Terracota ─────────────────────────────────────────────────────────────
  {
    id: 'spa-terracota',
    name: 'Spa Terracota',
    tagline: 'Barro, bege e texto que explica o método com calma.',
    vibe: 'acolhedor',
    templateId: 'terracota', paletteId: 'terracota', fontPairId: 'cormorant-montserrat', radius: 'sharp',
    niches: ['massage_spa', 'esthetics'],
  },
  {
    id: 'refugio-oliva',
    name: 'Refúgio Oliva',
    tagline: 'Verde-oliva e serifa macia. Natural sem parecer amador.',
    vibe: 'acolhedor',
    templateId: 'terracota', paletteId: 'oliva', fontPairId: 'fraunces-nunito', radius: 'soft',
    niches: ['massage_spa', 'esthetics', 'general'],
  },
  {
    id: 'cafe-cuidado',
    name: 'Café & Cuidado',
    tagline: 'Tons de café com serifa cheia. Aconchego de casa.',
    vibe: 'acolhedor',
    templateId: 'terracota', paletteId: 'cafe-creme', fontPairId: 'dmserif-dmsans', radius: 'soft',
    niches: ['hair', 'massage_spa'],
  },
  {
    id: 'coral-suave',
    name: 'Coral Suave',
    tagline: 'Coral quente e leve, para quem não quer nada sério demais.',
    vibe: 'doce',
    templateId: 'terracota', paletteId: 'coral-suave', fontPairId: 'fraunces-nunito', radius: 'round',
    niches: ['general', 'esthetics'],
  },

  // ── Clínica Sage ──────────────────────────────────────────────────────────
  {
    id: 'clinica-sage',
    name: 'Clínica Sage',
    tagline: 'Branco e verde-sálvia. Calmo, clínico e confiável.',
    vibe: 'clean',
    templateId: 'clinic-sage', paletteId: 'sage', fontPairId: 'outfit-inter', radius: 'round',
    niches: ['esthetics', 'massage_spa'],
  },
  {
    id: 'derma-azul',
    name: 'Derma Azul',
    tagline: 'Azul sereno e sans geométrica. Cara de consultório sério.',
    vibe: 'clean',
    templateId: 'clinic-sage', paletteId: 'azul-noite', fontPairId: 'outfit-inter', radius: 'soft',
    niches: ['esthetics', 'general'],
  },
  {
    id: 'gelo-editorial',
    name: 'Gelo Editorial',
    tagline: 'Cinza gelo com serifa moderna. Neutro e atual.',
    vibe: 'clean',
    templateId: 'clinic-sage', paletteId: 'cinza-gelo', fontPairId: 'dmserif-dmsans', radius: 'round',
    niches: ['hair', 'general'],
  },
  {
    id: 'lavanda-serena',
    name: 'Lavanda Serena',
    tagline: 'Lilás claro e letra arredondada. Leve e relaxante.',
    vibe: 'doce',
    templateId: 'clinic-sage', paletteId: 'lavanda', fontPairId: 'quicksand-nunito', radius: 'round',
    niches: ['massage_spa', 'general'],
  },

  // ── Editorial Bronze ──────────────────────────────────────────────────────
  {
    id: 'bronze-editorial',
    name: 'Bronze Editorial',
    tagline: 'Títulos gigantes, layout torto de propósito. Puro portfólio.',
    vibe: 'ousado',
    templateId: 'editorial-bronze', paletteId: 'areia-bronze', fontPairId: 'playfair-montserrat', radius: 'sharp',
    niches: ['hair', 'nails'],
  },
  {
    id: 'alta-costura',
    name: 'Alta Costura',
    tagline: 'Preto no branco com contraste de revista de moda.',
    vibe: 'ousado',
    templateId: 'editorial-bronze', paletteId: 'preto-branco', fontPairId: 'bodoni-jost', radius: 'sharp',
    niches: ['hair', 'general'],
  },
  {
    id: 'grafite-studio',
    name: 'Grafite Studio',
    tagline: 'Cinza escuro e sans limpa. Funciona para público masculino.',
    vibe: 'escuro',
    templateId: 'editorial-bronze', paletteId: 'grafite', fontPairId: 'outfit-inter', radius: 'sharp',
    niches: ['hair', 'general'],
  },

  // ── Rosé Champagne ────────────────────────────────────────────────────────
  {
    id: 'rose-classico',
    name: 'Rosé Clássico',
    tagline: 'Rosé, cartões suaves e muita prova social. O mais "beleza".',
    vibe: 'doce',
    templateId: 'rose-champagne', paletteId: 'rose-champagne', fontPairId: 'playfair-poppins', radius: 'soft',
    niches: ['lashes_brows', 'general', 'nails'],
  },
  {
    id: 'doce-lilas',
    name: 'Doce Lilás',
    tagline: 'Lilás vibrante com tudo arredondado. Jovem e alegre.',
    vibe: 'doce',
    templateId: 'rose-champagne', paletteId: 'lilas-vibrante', fontPairId: 'quicksand-nunito', radius: 'round',
    niches: ['nails', 'general'],
  },
  {
    id: 'rosa-moderno',
    name: 'Rosa Moderno',
    tagline: 'Rosa forte e sans geométrica. Impossível de esquecer.',
    vibe: 'ousado',
    templateId: 'rose-champagne', paletteId: 'rosa-moderno', fontPairId: 'outfit-inter', radius: 'round',
    niches: ['nails', 'lashes_brows', 'general'],
  },
  {
    id: 'verao-turquesa',
    name: 'Verão Turquesa',
    tagline: 'Turquesa clarinho com ar de praia. Fresco e diferente.',
    vibe: 'doce',
    templateId: 'rose-champagne', paletteId: 'turquesa', fontPairId: 'outfit-inter', radius: 'round',
    niches: ['esthetics', 'general'],
  },

  // ── Novos (rodada "cara profissional") ────────────────────────────────────
  {
    id: 'perola-studio',
    name: 'Pérola Studio',
    tagline: 'Grafite sobre pérola, sem nenhuma cor forte. O mais sóbrio e profissional do catálogo.',
    vibe: 'clean',
    templateId: 'editorial-nude', paletteId: 'perola-grafite', fontPairId: 'lora-worksans', radius: 'soft',
    niches: ['nails', 'hair', 'esthetics', 'general'],
  },
  {
    id: 'bordo-grife',
    name: 'Bordô Grife',
    tagline: 'Bordô profundo e marfim com Garamond. Cara de maison clássica.',
    vibe: 'elegante',
    templateId: 'editorial-nude', paletteId: 'bordo-marfim', fontPairId: 'ebgaramond-raleway', radius: 'soft',
    niches: ['nails', 'lashes_brows', 'general'],
  },
  {
    id: 'marinho-atelier',
    name: 'Marinho Ateliê',
    tagline: 'Azul-marinho com latão. Sério, caro e confiável — sem parecer frio.',
    vibe: 'elegante',
    templateId: 'gold-premium', paletteId: 'marinho-latao', fontPairId: 'librebaskerville-sourcesans', radius: 'sharp',
    niches: ['esthetics', 'hair', 'general'],
  },
  {
    id: 'caramelo-salao',
    name: 'Caramelo Salão',
    tagline: 'Tons de caramelo e off-white, títulos de revista. Quente e profissional.',
    vibe: 'acolhedor',
    templateId: 'gold-premium', paletteId: 'caramelo', fontPairId: 'spectral-manrope', radius: 'soft',
    niches: ['hair', 'esthetics', 'general'],
  },
  {
    id: 'chocolate-noite',
    name: 'Chocolate à Noite',
    tagline: 'Fundo chocolate escuro com dourado queimado. Aconchegante e luxuoso.',
    vibe: 'escuro',
    templateId: 'gold-premium', paletteId: 'chocolate-noturno', fontPairId: 'lora-worksans', radius: 'soft',
    niches: ['hair', 'massage_spa', 'general'],
  },
  {
    id: 'ambar-spa',
    name: 'Âmbar Spa',
    tagline: 'Âmbar e linho com serifa calma. Luz de fim de tarde em forma de página.',
    vibe: 'acolhedor',
    templateId: 'terracota', paletteId: 'ambar-linho', fontPairId: 'ebgaramond-raleway', radius: 'soft',
    niches: ['massage_spa', 'esthetics'],
  },
  {
    id: 'floresta-natural',
    name: 'Floresta Natural',
    tagline: 'Verde floresta e creme. Para estética natural, terapias e produtos limpos.',
    vibe: 'acolhedor',
    templateId: 'terracota', paletteId: 'floresta-creme', fontPairId: 'lora-worksans', radius: 'soft',
    niches: ['massage_spa', 'esthetics', 'general'],
  },
  {
    id: 'mostarda-vibrante',
    name: 'Mostarda Vibrante',
    tagline: 'Terra e mostarda com título geométrico. Energia e personalidade.',
    vibe: 'ousado',
    templateId: 'terracota', paletteId: 'terra-mostarda', fontPairId: 'josefin-lato', radius: 'round',
    niches: ['hair', 'general'],
  },
  {
    id: 'ardosia-clinica',
    name: 'Ardósia Clínica',
    tagline: 'Cinza-ardósia com rosa pálido. Moderno, calmo e nada óbvio.',
    vibe: 'clean',
    templateId: 'clinic-sage', paletteId: 'ardosia-rosa', fontPairId: 'spectral-manrope', radius: 'soft',
    niches: ['esthetics', 'lashes_brows', 'general'],
  },
  {
    id: 'violeta-bem-estar',
    name: 'Violeta Bem-estar',
    tagline: 'Violeta profundo sobre creme. Suave, com personalidade.',
    vibe: 'doce',
    templateId: 'clinic-sage', paletteId: 'violeta-creme', fontPairId: 'lora-worksans', radius: 'round',
    niches: ['esthetics', 'massage_spa'],
  },
  {
    id: 'marinho-autoridade',
    name: 'Marinho Autoridade',
    tagline: 'Fundo marinho noturno com detalhes dourados. Sério e imponente.',
    vibe: 'escuro',
    templateId: 'clinic-sage', paletteId: 'marinho-noturno', fontPairId: 'librebaskerville-sourcesans', radius: 'soft',
    niches: ['esthetics', 'general'],
  },
  {
    id: 'pessego-editorial',
    name: 'Pêssego Editorial',
    tagline: 'Chocolate e pêssego em layout assimétrico. Quente e autoral.',
    vibe: 'ousado',
    templateId: 'editorial-bronze', paletteId: 'chocolate-pessego', fontPairId: 'spectral-manrope', radius: 'sharp',
    niches: ['lashes_brows', 'hair', 'nails'],
  },
  {
    id: 'noite-rose',
    name: 'Noite Rosé',
    tagline: 'Preto com rosé. Boutique noturna, para lash, nails e make.',
    vibe: 'escuro',
    templateId: 'rose-champagne', paletteId: 'preto-rose', fontPairId: 'ebgaramond-raleway', radius: 'soft',
    niches: ['lashes_brows', 'nails'],
  },
  {
    id: 'retro-caramelo',
    name: 'Retrô Caramelo',
    tagline: 'Caramelo com título geométrico anos 30. Charme de salão de bairro chique.',
    vibe: 'doce',
    templateId: 'rose-champagne', paletteId: 'caramelo', fontPairId: 'josefin-lato', radius: 'round',
    niches: ['hair', 'nails', 'general'],
  },
];

/**
 * Modelo da Coleção Ateliê? São os que a escolha mostra. Os anteriores
 * continuam cadastrados (página publicada com um deles não muda) e aparecem
 * só para quem pede "ver os modelos antigos".
 */
export function isAtelieLook(look: SiteLook): boolean {
  return look.templateId.startsWith('atelie-');
}

/**
 * Os modelos indicados para uma área, na ordem em que aparecem na escolha: o
 * recomendado da área primeiro (`firstId`), depois um de cada desenho (quem vê
 * só os 4 primeiros vê 4 jeitos diferentes de página) e, por fim, os demais.
 * Só a Coleção Ateliê entra como "indicado".
 */
export function lookIdsForNiche(niche: NicheId, firstId?: string): string[] {
  // Dentro da área, vem antes o modelo que a cita mais cedo em `niches`.
  // "general" fica no fim de quase toda lista: para ela vale a ordem da coleção.
  const rank = (l: SiteLook) => (niche === 'general' ? 0 : l.niches.indexOf(niche));
  const pool = SITE_LOOKS
    .filter((l) => isAtelieLook(l) && l.niches.includes(niche))
    .sort((a, b) => rank(a) - rank(b));
  const first = pool.find((l) => l.id === firstId);
  const ordered = first ? [first, ...pool.filter((l) => l !== first)] : pool;
  const head: SiteLook[] = [];
  for (const l of ordered) if (!head.some((h) => h.templateId === l.templateId)) head.push(l);
  return [...head, ...ordered.filter((l) => !head.includes(l))].map((l) => l.id);
}

export function getLook(id: string | null | undefined): SiteLook | undefined {
  return SITE_LOOKS.find(l => l.id === id);
}

/** Ingredientes já resolvidos — o editor não precisa cruzar três listas. */
export interface ResolvedLook {
  look: SiteLook;
  template: SiteTemplateMeta;
  palette: SitePalette;
  font: SiteFontPair;
  theme: SiteTheme;
}

export function resolveLook(look: SiteLook): ResolvedLook {
  const template = getTemplateMeta(look.templateId);
  const palette = getPalette(look.paletteId) || SITE_PALETTES[0];
  const font = getFontPair(look.fontPairId);
  return {
    look,
    template,
    palette,
    font,
    theme: { ...palette.colors, radius: look.radius, fontPair: font.id },
  };
}

export function resolvedLooks(): ResolvedLook[] {
  return SITE_LOOKS.map(resolveLook);
}

/**
 * Qual look corresponde ao estado atual (para marcar o card selecionado).
 * Devolve undefined assim que a profissional mexe em qualquer ingrediente —
 * o que é correto: a página deixou de ser aquele modelo pronto.
 */
export function matchLook(templateId: string, theme: SiteTheme): SiteLook | undefined {
  const eq = (a: string, b: string) => (a || '').toLowerCase() === (b || '').toLowerCase();
  return SITE_LOOKS.find(l => {
    if (l.templateId !== templateId) return false;
    if (l.radius !== theme.radius) return false;
    if (l.fontPairId !== theme.fontPair) return false;
    const p = getPalette(l.paletteId);
    return !!p
      && eq(p.colors.primary, theme.primary)
      && eq(p.colors.secondary, theme.secondary)
      && eq(p.colors.background, theme.background)
      && eq(p.colors.foreground, theme.foreground);
  });
}

/** Ordena os looks pondo os do nicho da profissional na frente. */
export function looksForNiche(niche: NicheId | undefined): ResolvedLook[] {
  const all = resolvedLooks();
  if (!niche) return all;
  const inNiche = all.filter(r => r.look.niches.includes(niche));
  const rest = all.filter(r => !r.look.niches.includes(niche));
  return [...inNiche, ...rest];
}

/**
 * Cores derivadas para a MINIATURA do card. É a mesma lógica de superfície do
 * `themeToCssVars` (um degrau acima do fundo, no sentido que dá mais
 * separação), duplicada aqui em versão mínima porque a miniatura é HTML solto
 * no editor, não uma página renderizada com as variáveis do tema.
 */
export function lookSwatch(theme: SiteTheme): { surface: string; line: string; isDark: boolean } {
  const isDark = luminance(theme.background) < 0.35;
  return {
    surface: isDark ? lighten(theme.background, 0.08) : '#ffffff',
    line: mix(theme.background, theme.foreground, isDark ? 0.25 : 0.12),
    isDark,
  };
}
