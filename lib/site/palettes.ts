/**
 * ============================================================================
 * LUME · Paletas prontas da página pública
 * ============================================================================
 * Escolher 4 cores em um seletor hexadecimal é tarefa de designer. Aqui a
 * profissional escolhe UMA paleta com nome ("Nude & Vinho", "Noite & Ouro") e
 * as 4 cores entram casadas — inclusive as escuras, porque `themeToCssVars`
 * detecta fundo escuro e inverte as superfícies sozinho.
 *
 * O seletor de cor manual continua existindo, escondido atrás de "ajuste fino":
 * quem quiser a cor exata da marca ainda consegue.
 *
 * Arquivo PURO (sem React / sem servidor).
 */

import type { SiteTheme } from '@/types/site';

export type PaletteGroupId = 'atelie' | 'nude' | 'quente' | 'fria' | 'escura' | 'vibrante';

export const PALETTE_GROUP_LABEL: Record<PaletteGroupId, string> = {
  atelie: 'Coleção Ateliê',
  nude: 'Nude & neutras',
  quente: 'Quentes e acolhedoras',
  fria: 'Frias e serenas',
  escura: 'Escuras e luxuosas',
  vibrante: 'Vibrantes e modernas',
};

export interface SitePalette {
  id: string;
  name: string;
  group: PaletteGroupId;
  /** Em uma linha: para quem essa combinação funciona. */
  bestFor: string;
  colors: Pick<SiteTheme, 'primary' | 'secondary' | 'background' | 'foreground'>;
}

export const SITE_PALETTES: SitePalette[] = [
  // ── Coleção Ateliê ────────────────────────────────────────────────────────
  // Feitas para os modelos Ateliê: `primary` é o tom forte (botão e título),
  // `secondary` é o tom suave que vira fio, ícone e faixa de fundo. Os fundos
  // claros têm COR (blush, lavanda, manteiga, pedra…), não só creme: é o que
  // faz uma página não parecer igual à outra. As dez primeiras são claras.
  {
    id: 'atelie-vinho',
    name: 'Blush & Vinho',
    group: 'atelie',
    bestFor: 'Unhas, cílios e marcas femininas com ar de grife',
    colors: { primary: '#6a2233', secondary: '#dbb7ac', background: '#f7ece7', foreground: '#2b1b1f' },
  },
  {
    id: 'atelie-rose',
    name: 'Pérola & Rosé',
    group: 'atelie',
    bestFor: 'Estúdios delicados: lash, nails e noivas',
    colors: { primary: '#9a5d55', secondary: '#e7cdc3', background: '#fdf8f5', foreground: '#34282a' },
  },
  {
    id: 'atelie-lavanda',
    name: 'Lavanda & Ameixa',
    group: 'atelie',
    bestFor: 'Lash, estética e quem tem o lilás como cor da marca',
    colors: { primary: '#54335a', secondary: '#cbb9d2', background: '#f3eef4', foreground: '#2a202d' },
  },
  {
    id: 'atelie-manteiga',
    name: 'Manteiga & Cacau',
    group: 'atelie',
    bestFor: 'Salão, cabelo e bronze com clima quente e atual',
    colors: { primary: '#5a3a28', secondary: '#dcc596', background: '#f7efd9', foreground: '#2b1e16' },
  },
  {
    id: 'atelie-terracota',
    name: 'Areia & Terracota',
    group: 'atelie',
    bestFor: 'Spa, massagem e estética com calor de coisa feita à mão',
    colors: { primary: '#9c5233', secondary: '#e0bf9f', background: '#f6ecdf', foreground: '#2f231c' },
  },
  {
    id: 'atelie-oliva',
    name: 'Linho & Oliva',
    group: 'atelie',
    bestFor: 'Terapias, spa e marcas naturais',
    colors: { primary: '#4c5636', secondary: '#c5c4a2', background: '#f1eee3', foreground: '#23261c' },
  },
  {
    id: 'atelie-petroleo',
    name: 'Névoa & Petróleo',
    group: 'atelie',
    bestFor: 'Clínica, estética avançada e quem quer parecer técnico',
    colors: { primary: '#23474f', secondary: '#b3c5c4', background: '#eff2f0', foreground: '#18272b' },
  },
  {
    id: 'atelie-ceu',
    name: 'Céu & Marinho',
    group: 'atelie',
    bestFor: 'Clínica e consultório com ar limpo e confiável',
    colors: { primary: '#1f3a5c', secondary: '#b5c6d8', background: '#eef2f6', foreground: '#17202c' },
  },
  {
    id: 'atelie-pedra',
    name: 'Pedra & Grafite',
    group: 'atelie',
    bestFor: 'Tom de pedra com tinta preta: sóbrio, de arquitetura',
    colors: { primary: '#2b2927', secondary: '#b5a999', background: '#ebe5db', foreground: '#1f1d1b' },
  },
  {
    id: 'atelie-carvao',
    name: 'Papel & Tinta',
    group: 'atelie',
    bestFor: 'Preto no papel creme: o mais atemporal',
    colors: { primary: '#262422', secondary: '#c2b8a9', background: '#f5f2ec', foreground: '#1c1b1a' },
  },
  {
    id: 'atelie-noir',
    name: 'Noir & Champagne',
    group: 'atelie',
    bestFor: 'Barbearia, estúdio e marcas premium à noite',
    colors: { primary: '#cbb083', secondary: '#8a7a60', background: '#121110', foreground: '#f2ece1' },
  },
  {
    id: 'atelie-espresso',
    name: 'Espresso & Cobre',
    group: 'atelie',
    bestFor: 'Barbearia clássica, couro e madeira',
    colors: { primary: '#c9976b', secondary: '#8b6b52', background: '#1b1410', foreground: '#f4eadf' },
  },
  {
    id: 'atelie-brasa',
    name: 'Carvão & Brasa',
    group: 'atelie',
    bestFor: 'Barbearia e tatuagem com uma cor só, bem quente',
    colors: { primary: '#d2713c', secondary: '#6f655c', background: '#151413', foreground: '#f1ede7' },
  },
  {
    id: 'atelie-meianoite',
    name: 'Meia-noite & Latão',
    group: 'atelie',
    bestFor: 'Barbearia e clínica com ar de autoridade',
    colors: { primary: '#c6a56c', secondary: '#63708a', background: '#0e1622', foreground: '#edeff2' },
  },
  {
    id: 'atelie-garrafa',
    name: 'Verde-garrafa & Ouro',
    group: 'atelie',
    bestFor: 'Spa noturno, barbearia e marcas de herança',
    colors: { primary: '#c9af7c', secondary: '#5e7567', background: '#0f1e18', foreground: '#eeece3' },
  },
  {
    id: 'atelie-chumbo',
    name: 'Chumbo & Prata',
    group: 'atelie',
    bestFor: 'Barbearia moderna e tatuagem, sem cor nenhuma',
    colors: { primary: '#d8d4cb', secondary: '#7f7c77', background: '#17181a', foreground: '#f1f0ec' },
  },
  {
    id: 'atelie-bordo',
    name: 'Bordô & Rosé',
    group: 'atelie',
    bestFor: 'Lash e nails com clima de boutique noturna',
    colors: { primary: '#e0b2a8', secondary: '#84505a', background: '#220f14', foreground: '#f7ebe7' },
  },
  {
    id: 'atelie-ameixa',
    name: 'Ameixa & Lilás',
    group: 'atelie',
    bestFor: 'Estúdio feminino à noite, fora do óbvio',
    colors: { primary: '#cdb2dc', secondary: '#6f5a7c', background: '#17111c', foreground: '#f1ecf4' },
  },
  // ── Nude & neutras ────────────────────────────────────────────────────────
  {
    id: 'nude-vinho',
    name: 'Nude & Vinho',
    group: 'nude',
    bestFor: 'Unhas, nail art e estúdios que querem parecer sofisticados',
    colors: { primary: '#6e2233', secondary: '#c9a88a', background: '#faf7f2', foreground: '#2b2724' },
  },
  {
    id: 'marfim-dourado',
    name: 'Marfim & Dourado',
    group: 'nude',
    bestFor: 'Cílios, sobrancelhas e serviços premium',
    colors: { primary: '#b8956a', secondary: '#8e6d47', background: '#fdfcfa', foreground: '#1c1917' },
  },
  {
    id: 'rose-champagne',
    name: 'Rosé & Champagne',
    group: 'nude',
    bestFor: 'Salões, lash e tudo que pede um clima romântico',
    colors: { primary: '#875f46', secondary: '#d3ba9c', background: '#f7f2e9', foreground: '#2c2a29' },
  },
  {
    id: 'mocha',
    name: 'Mocha Cremoso',
    group: 'nude',
    bestFor: 'Marcas neutras e atemporais, sem cor forte nenhuma',
    colors: { primary: '#7a5c4e', secondary: '#c9b3a3', background: '#f7f2ee', foreground: '#2a221e' },
  },
  {
    id: 'preto-branco',
    name: 'Preto & Branco',
    group: 'nude',
    bestFor: 'Quem quer o visual mais minimalista possível',
    colors: { primary: '#1a1a1a', secondary: '#8a8a8a', background: '#ffffff', foreground: '#141414' },
  },

  {
    id: 'perola-grafite',
    name: 'Pérola & Grafite',
    group: 'nude',
    bestFor: 'Quem quer o visual mais sóbrio e profissional possível, sem cor forte',
    colors: { primary: '#3a3a3a', secondary: '#b9ada0', background: '#f6f3ee', foreground: '#262626' },
  },
  {
    id: 'caramelo',
    name: 'Caramelo & Off-white',
    group: 'nude',
    bestFor: 'Cabelo, bronzeamento e estúdios de clima quente e discreto',
    colors: { primary: '#8a5a2e', secondary: '#d9b991', background: '#fbf8f3', foreground: '#2a241f' },
  },
  {
    id: 'bordo-marfim',
    name: 'Bordô & Marfim',
    group: 'nude',
    bestFor: 'Unhas e estúdios que querem ar de grife clássica',
    colors: { primary: '#5a1c2c', secondary: '#a88d6d', background: '#fcfaf6', foreground: '#2a2224' },
  },
  // ── Quentes ───────────────────────────────────────────────────────────────
  {
    id: 'terracota',
    name: 'Terracota & Barro',
    group: 'quente',
    bestFor: 'Massagem, spa, terapias e estética natural',
    colors: { primary: '#8c4a3e', secondary: '#3b2e2a', background: '#f9f8f6', foreground: '#1c1a19' },
  },
  {
    id: 'areia-bronze',
    name: 'Areia & Bronze',
    group: 'quente',
    bestFor: 'Portfólio forte, com títulos grandes e muita foto',
    colors: { primary: '#8c7853', secondary: '#2a2826', background: '#f8f7f5', foreground: '#2a2826' },
  },
  {
    id: 'cafe-creme',
    name: 'Café & Creme',
    group: 'quente',
    bestFor: 'Cabelo, coloração e estúdios com pegada aconchegante',
    colors: { primary: '#4a3729', secondary: '#a98467', background: '#f6f1ea', foreground: '#2a211b' },
  },
  {
    id: 'coral-suave',
    name: 'Coral Suave',
    group: 'quente',
    bestFor: 'Depilação, maquiagem e públicos mais jovens',
    colors: { primary: '#c1533f', secondary: '#e8a598', background: '#fff8f4', foreground: '#2e211d' },
  },

  {
    id: 'chocolate-pessego',
    name: 'Chocolate & Pêssego',
    group: 'quente',
    bestFor: 'Maquiagem, sobrancelha e quem gosta de tom de pele quente',
    colors: { primary: '#4a2c22', secondary: '#e3a98f', background: '#fbf5f0', foreground: '#2b1f1a' },
  },
  {
    id: 'ambar-linho',
    name: 'Âmbar & Linho',
    group: 'quente',
    bestFor: 'Spa, massagem e terapias com clima de luz de fim de tarde',
    colors: { primary: '#8f5f1e', secondary: '#cdb48e', background: '#faf6ef', foreground: '#2d2619' },
  },
  // ── Frias ─────────────────────────────────────────────────────────────────
  {
    id: 'sage',
    name: 'Verde Sálvia',
    group: 'fria',
    bestFor: 'Clínicas de estética, skincare e procedimentos',
    colors: { primary: '#718a7a', secondary: '#819888', background: '#faf9f6', foreground: '#2d312f' },
  },
  {
    id: 'azul-noite',
    name: 'Azul Sereno',
    group: 'fria',
    bestFor: 'Podologia, fisioterapia e serviços de saúde',
    colors: { primary: '#24405e', secondary: '#8aa7bf', background: '#f5f7fa', foreground: '#1b2430' },
  },
  {
    id: 'lavanda',
    name: 'Lavanda',
    group: 'fria',
    bestFor: 'Relaxamento, aromaterapia e bem-estar',
    colors: { primary: '#6b5b8c', secondary: '#b6a6cb', background: '#f8f6fb', foreground: '#2b2733' },
  },
  {
    id: 'oliva',
    name: 'Oliva & Linho',
    group: 'fria',
    bestFor: 'Estética natural, produtos orgânicos e terapias',
    colors: { primary: '#5a6b3f', secondary: '#a3b18a', background: '#f7f7f2', foreground: '#2b2f26' },
  },
  {
    id: 'cinza-gelo',
    name: 'Cinza Gelo',
    group: 'fria',
    bestFor: 'Barbearia, estúdio unissex e visual mais técnico',
    colors: { primary: '#46505a', secondary: '#9aa7b4', background: '#f6f8fa', foreground: '#1f262c' },
  },

  {
    id: 'marinho-latao',
    name: 'Marinho & Latão',
    group: 'fria',
    bestFor: 'Clínicas, barbearias e quem quer parecer sério e caro',
    colors: { primary: '#1f2f4a', secondary: '#b0905a', background: '#f7f7f4', foreground: '#1b2130' },
  },
  {
    id: 'floresta-creme',
    name: 'Verde Floresta & Creme',
    group: 'fria',
    bestFor: 'Estética natural, terapias e produtos veganos',
    colors: { primary: '#2f4a3a', secondary: '#b7a989', background: '#f8f6f1', foreground: '#1f2a24' },
  },
  {
    id: 'ardosia-rosa',
    name: 'Ardósia & Rosa Pálido',
    group: 'fria',
    bestFor: 'Moderno e calmo, para quem acha o rosa tradicional demais',
    colors: { primary: '#454d5a', secondary: '#d9b8b4', background: '#f6f5f3', foreground: '#262a31' },
  },
  // ── Escuras ───────────────────────────────────────────────────────────────
  {
    id: 'noite-ouro',
    name: 'Noite & Ouro',
    group: 'escura',
    bestFor: 'Estúdio premium — o fundo escuro faz a foto saltar',
    colors: { primary: '#d4af6a', secondary: '#8f7742', background: '#14110f', foreground: '#f3ece2' },
  },
  {
    id: 'vinho-noturno',
    name: 'Vinho Noturno',
    group: 'escura',
    bestFor: 'Nail art autoral e marcas com personalidade forte',
    colors: { primary: '#c98b98', secondary: '#6e2233', background: '#191113', foreground: '#f5e9ec' },
  },
  {
    id: 'esmeralda-escura',
    name: 'Esmeralda Escura',
    group: 'escura',
    bestFor: 'Spa noturno, massagem e experiências sensoriais',
    colors: { primary: '#7fbfa1', secondary: '#2f5d4a', background: '#0f1714', foreground: '#eaf3ee' },
  },
  {
    id: 'grafite',
    name: 'Grafite & Prata',
    group: 'escura',
    bestFor: 'Barbearia, tatuagem e público masculino',
    colors: { primary: '#c9ccd1', secondary: '#6b7480', background: '#16181c', foreground: '#eceef1' },
  },

  {
    id: 'chocolate-noturno',
    name: 'Chocolate Noturno',
    group: 'escura',
    bestFor: 'Cabelo, barbearia e estúdios de ar aconchegante à noite',
    colors: { primary: '#d9b48f', secondary: '#8a6a4f', background: '#1f1612', foreground: '#f4ebe2' },
  },
  {
    id: 'preto-rose',
    name: 'Preto & Rosé',
    group: 'escura',
    bestFor: 'Lash, nails e makeup com visual de boutique noturna',
    colors: { primary: '#e0aeae', secondary: '#8c5e5e', background: '#141214', foreground: '#f5efef' },
  },
  {
    id: 'marinho-noturno',
    name: 'Marinho Noturno',
    group: 'escura',
    bestFor: 'Clínicas e profissionais que querem autoridade e sofisticação',
    colors: { primary: '#d4bd85', secondary: '#6c7a95', background: '#10172a', foreground: '#eef0f5' },
  },
  // ── Vibrantes ─────────────────────────────────────────────────────────────
  {
    id: 'rosa-moderno',
    name: 'Rosa Moderno',
    group: 'vibrante',
    bestFor: 'Marcas alegres que querem ser lembradas pela cor',
    colors: { primary: '#b8446a', secondary: '#f0c3d2', background: '#fff7fa', foreground: '#2b1e24' },
  },
  {
    id: 'lilas-vibrante',
    name: 'Lilás Vibrante',
    group: 'vibrante',
    bestFor: 'Nail art colorida, maquiagem e público jovem',
    colors: { primary: '#7a4bd6', secondary: '#cbb4f5', background: '#faf7ff', foreground: '#241d33' },
  },
  {
    id: 'turquesa',
    name: 'Turquesa',
    group: 'vibrante',
    bestFor: 'Estética corporal e serviços com clima de verão',
    colors: { primary: '#12776f', secondary: '#8fd4cb', background: '#f3fbfa', foreground: '#122522' },
  },
  {
    id: 'violeta-creme',
    name: 'Violeta & Creme',
    group: 'vibrante',
    bestFor: 'Estética, bem-estar e marcas com personalidade',
    colors: { primary: '#5b3a8e', secondary: '#c7b5e3', background: '#faf8fd', foreground: '#241b33' },
  },
  {
    id: 'terra-mostarda',
    name: 'Terra & Mostarda',
    group: 'vibrante',
    bestFor: 'Tranças, cachos e estúdios com energia e cor',
    colors: { primary: '#a4522a', secondary: '#d9a24a', background: '#fcf8f1', foreground: '#2c2219' },
  },
];

export const DEFAULT_PALETTE_ID = 'nude-vinho';

export function getPalette(id: string | null | undefined): SitePalette | undefined {
  return SITE_PALETTES.find(p => p.id === id);
}

/** Agrupa as paletas para o editor mostrar em blocos com título. */
export function palettesByGroup(): { group: PaletteGroupId; label: string; items: SitePalette[] }[] {
  const order: PaletteGroupId[] = ['atelie', 'nude', 'quente', 'fria', 'escura', 'vibrante'];
  return order.map(g => ({
    group: g,
    label: PALETTE_GROUP_LABEL[g],
    items: SITE_PALETTES.filter(p => p.group === g),
  }));
}

/**
 * Qual paleta corresponde ao tema atual (para marcar o card selecionado).
 * Compara as 4 cores; devolve undefined se a profissional ajustou na mão.
 */
export function matchPalette(theme: Pick<SiteTheme, 'primary' | 'secondary' | 'background' | 'foreground'>): SitePalette | undefined {
  const eq = (a: string, b: string) => (a || '').toLowerCase() === (b || '').toLowerCase();
  return SITE_PALETTES.find(p =>
    eq(p.colors.primary, theme.primary)
    && eq(p.colors.secondary, theme.secondary)
    && eq(p.colors.background, theme.background)
    && eq(p.colors.foreground, theme.foreground));
}
