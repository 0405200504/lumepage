/**
 * ============================================================================
 * LUME · Registro de templates da página pública
 * ============================================================================
 * Templates são CÓDIGO. Profissionais são REGISTROS no banco.
 *
 * Para adicionar o Template 07 amanhã, bastam 3 passos — sem tocar no editor,
 * no banco ou no renderer:
 *   1. criar components/site/templates/<pasta>/index.tsx
 *   2. registrar o metadado aqui em SITE_TEMPLATES
 *   3. mapear o componente em components/site/SiteRenderer.tsx
 *
 * Este arquivo é PURO (sem imports de servidor nem de React): o editor no
 * cliente e a página pública no servidor usam os mesmos metadados.
 */

import type { SiteSectionId, SiteTheme } from '@/types/site';

export interface SiteTemplateMeta {
  id: string;
  name: string;
  /** Etiqueta curta mostrada no card de escolha. */
  category: string;
  /** Para quem esse visual foi desenhado. */
  bestFor: string;
  description: string;
  /**
   * Dupla de fontes que o template nasce usando. Não é uma trava: a
   * profissional troca a tipografia em "Cores e fontes" sem trocar de modelo,
   * porque quem carrega a folha do Google Fonts é o TEMA, não o template.
   */
  defaultFontPair: string;
  /** Cores iniciais ao escolher o template (a profissional pode trocar depois). */
  defaultTheme: SiteTheme;
  /** Seções que este template sabe desenhar. As demais são ignoradas. */
  supportedSections: SiteSectionId[];
  /** Miniatura do card — desenhada com as próprias cores, sem arquivo de imagem. */
  preview: {
    background: string;
    surface: string;
    accent: string;
    text: string;
    /** Estilo do mock: muda o desenho da miniatura no seletor. */
    layout: 'split' | 'centered' | 'editorial' | 'cards' | 'stacked';
    /** Fonte de título usada na miniatura. */
    titleFont: string;
  };
}

/** Todas as seções — atalho para templates que desenham o catálogo inteiro. */
const ALL: SiteSectionId[] = [
  'hero', 'stats', 'about', 'services', 'gallery',
  'beforeAfter', 'testimonials', 'faq', 'location', 'contact',
];

export const SITE_TEMPLATES: SiteTemplateMeta[] = [
  {
    id: 'editorial-nude',
    name: 'Editorial Nude',
    category: 'Elegante',
    bestFor: 'Nail designer, manicure, estúdio de unhas',
    description:
      'Creme quente, nude e vinho, com títulos em serifa e itálico. Galeria em mosaico estilo Pinterest e cartões de serviço com foto.',
    defaultFontPair: 'playfair-inter',
    defaultTheme: {
      primary: '#6e2233',
      secondary: '#c9a88a',
      background: '#faf7f2',
      foreground: '#2b2724',
      radius: 'round',
      fontPair: 'playfair-inter',
    },
    supportedSections: ALL,
    preview: {
      background: '#faf7f2', surface: '#ffffff', accent: '#6e2233',
      text: '#2b2724', layout: 'split', titleFont: "'Playfair Display', serif",
    },
  },
  {
    id: 'gold-premium',
    name: 'Gold Premium',
    category: 'Premium',
    bestFor: 'Lash designer, sobrancelhas, estúdio do olhar',
    description:
      'Marfim, dourado e carvão. Tipografia serifada leve, muito respiro entre as seções e um ar de revista de luxo.',
    defaultFontPair: 'cormorant-inter',
    defaultTheme: {
      primary: '#b8956a',
      secondary: '#8e6d47',
      background: '#fdfcfa',
      foreground: '#1c1917',
      radius: 'sharp',
      fontPair: 'cormorant-inter',
    },
    supportedSections: ALL,
    preview: {
      background: '#fdfcfa', surface: '#f7f4f0', accent: '#b8956a',
      text: '#1c1917', layout: 'centered', titleFont: "'Cormorant Garamond', serif",
    },
  },
  {
    id: 'terracota',
    name: 'Terracota',
    category: 'Acolhedor',
    bestFor: 'Esteticista, massagista, terapias e bem-estar',
    description:
      'Marrom profundo, terracota e bege areia. Layout clássico e caloroso, com blocos de texto que explicam bem o método de trabalho.',
    defaultFontPair: 'cormorant-montserrat',
    defaultTheme: {
      primary: '#3b2e2a',
      secondary: '#8c4a3e',
      background: '#f9f8f6',
      foreground: '#1c1a19',
      radius: 'sharp',
      fontPair: 'cormorant-montserrat',
    },
    supportedSections: ALL,
    preview: {
      background: '#f9f8f6', surface: '#d8cebe', accent: '#8c4a3e',
      text: '#3b2e2a', layout: 'stacked', titleFont: "'Cormorant Garamond', serif",
    },
  },
  {
    id: 'clinic-sage',
    name: 'Clínica Sage',
    category: 'Clean',
    bestFor: 'Clínica de estética, dermato, procedimentos',
    description:
      'Branco, verde-sálvia e bege claro. Visual clínico, calmo e confiável, com blocos bem separados e leitura fácil.',
    defaultFontPair: 'outfit-inter',
    defaultTheme: {
      primary: '#718a7a',
      secondary: '#819888',
      background: '#faf9f6',
      foreground: '#2d312f',
      radius: 'round',
      fontPair: 'outfit-inter',
    },
    supportedSections: ALL,
    preview: {
      background: '#faf9f6', surface: '#e1e8e3', accent: '#718a7a',
      text: '#2d312f', layout: 'cards', titleFont: "'Outfit', sans-serif",
    },
  },
  {
    id: 'editorial-bronze',
    name: 'Editorial Bronze',
    category: 'Autoral',
    bestFor: 'Quem quer impacto visual e um site diferente de todos',
    description:
      'Títulos gigantes, layout assimétrico e bronze sobre areia. O visual mais ousado do catálogo — ótimo para portfólio forte.',
    defaultFontPair: 'playfair-montserrat',
    defaultTheme: {
      primary: '#8c7853',
      secondary: '#2a2826',
      background: '#f8f7f5',
      foreground: '#2a2826',
      radius: 'sharp',
      fontPair: 'playfair-montserrat',
    },
    supportedSections: ALL,
    preview: {
      background: '#f8f7f5', surface: '#efece6', accent: '#8c7853',
      text: '#2a2826', layout: 'editorial', titleFont: "'Playfair Display', serif",
    },
  },
  {
    id: 'rose-champagne',
    name: 'Rosé Champagne',
    category: 'Beauty',
    bestFor: 'Lash, brow, cílios, design de olhar e salões',
    description:
      'Rosé, champagne e off-white com cartões suaves. O mais "beleza" do catálogo: muitos blocos de prova social e antes/depois.',
    defaultFontPair: 'playfair-poppins',
    defaultTheme: {
      primary: '#875f46',
      secondary: '#d3ba9c',
      background: '#f7f2e9',
      foreground: '#2c2a29',
      radius: 'soft',
      fontPair: 'playfair-poppins',
    },
    supportedSections: ALL,
    preview: {
      background: '#f7f2e9', surface: '#ffffff', accent: '#875f46',
      text: '#2c2a29', layout: 'split', titleFont: "'Playfair Display', serif",
    },
  },

  // ── Coleção Ateliê ────────────────────────────────────────────────────────
  // Quatro composições sobre a mesma base de acabamento (components/site/
  // templates/Atelie.tsx). Ficam no fim da lista para não mudar o template
  // padrão nem o de quem já publicou.
  {
    id: 'atelie-retrato',
    name: 'Ateliê',
    category: 'Retrato',
    bestFor: 'Quem é a cara do próprio negócio: sobrancelhas, cílios, estética',
    description:
      'Sua foto num cartão com selo flutuante, título em dois tons e cartões brancos de sombra macia. O desenho mais elegante para quem atende sozinha.',
    defaultFontPair: 'playfair-poppins',
    defaultTheme: {
      primary: '#875f46', secondary: '#d3ba9c', background: '#f7f2e9', foreground: '#2c2a29',
      radius: 'soft', fontPair: 'playfair-poppins',
    },
    supportedSections: ALL,
    preview: {
      background: '#f7f2e9', surface: '#ffffff', accent: '#875f46',
      text: '#2c2a29', layout: 'split', titleFont: "'Playfair Display', serif",
    },
  },
  {
    id: 'atelie-capa',
    name: 'Maison',
    category: 'Capa cheia',
    bestFor: 'Barbearia, estúdio e salão com foto forte do espaço ou do trabalho',
    description:
      'A foto ocupa a tela inteira, com o título por cima. Serviços em lista de cardápio, seções numeradas e uma faixa final com título enorme.',
    defaultFontPair: 'bodoni-jost',
    defaultTheme: {
      primary: '#cbb083', secondary: '#8a7a60', background: '#121110', foreground: '#f2ece1',
      radius: 'sharp', fontPair: 'bodoni-jost',
    },
    supportedSections: ALL,
    preview: {
      background: '#121110', surface: '#1f1d1b', accent: '#cbb083',
      text: '#f2ece1', layout: 'stacked', titleFont: "'Bodoni Moda', serif",
    },
  },
  {
    id: 'atelie-arco',
    name: 'Galeria',
    category: 'Arco',
    bestFor: 'Unhas, cílios, spa e tudo que pede delicadeza',
    description:
      'Foto em arco com moldura de fio fino, tudo centralizado e muito respiro. Cara de boutique.',
    defaultFontPair: 'cormorant-montserrat',
    defaultTheme: {
      primary: '#9a5d55', secondary: '#e7cdc3', background: '#fdf8f5', foreground: '#34282a',
      radius: 'round', fontPair: 'cormorant-montserrat',
    },
    supportedSections: ALL,
    preview: {
      background: '#fdf8f5', surface: '#ffffff', accent: '#9a5d55',
      text: '#34282a', layout: 'centered', titleFont: "'Cormorant Garamond', serif",
    },
  },
  {
    id: 'atelie-revista',
    name: 'Revista',
    category: 'Editorial',
    bestFor: 'Quem tem portfólio forte e quer um visual de revista de moda',
    description:
      'Título enorme, foto deslocada para a borda, seções numeradas e depoimentos em frases grandes.',
    defaultFontPair: 'bodoni-jost',
    defaultTheme: {
      primary: '#262422', secondary: '#c2b8a9', background: '#f5f2ec', foreground: '#1c1b1a',
      radius: 'sharp', fontPair: 'bodoni-jost',
    },
    supportedSections: ALL,
    preview: {
      background: '#f5f2ec', surface: '#ffffff', accent: '#262422',
      text: '#1c1b1a', layout: 'editorial', titleFont: "'Bodoni Moda', serif",
    },
  },
];

/** Template padrão de quem ainda não escolheu (nunca deixa a página sem desenho). */
export const DEFAULT_TEMPLATE_ID = 'atelie-retrato';

/** Desenhos da Coleção Ateliê — os que a escolha mostra primeiro. */
export function isAtelieTemplate(id: string | null | undefined): boolean {
  return typeof id === 'string' && id.startsWith('atelie-');
}

/**
 * Os desenhos na ordem em que a escolha mostra: os da Coleção Ateliê na
 * frente. (No cadastro eles ficam no FIM da lista de propósito: o primeiro
 * item é o desenho de quem tem um id antigo ou inválido gravado.)
 */
export function templatesForPicker(): SiteTemplateMeta[] {
  return [
    ...SITE_TEMPLATES.filter(t => isAtelieTemplate(t.id)),
    ...SITE_TEMPLATES.filter(t => !isAtelieTemplate(t.id)),
  ];
}

export function getTemplateMeta(id: string | null | undefined): SiteTemplateMeta {
  return SITE_TEMPLATES.find(t => t.id === id) || SITE_TEMPLATES[0];
}

export function isValidTemplateId(id: unknown): id is string {
  return typeof id === 'string' && SITE_TEMPLATES.some(t => t.id === id);
}
