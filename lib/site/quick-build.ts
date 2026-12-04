/**
 * ============================================================================
 * LUME · Página pronta a partir de poucas respostas
 * ============================================================================
 * Junta o que a profissional respondeu (área, modelo, formato, foto, contatos)
 * com os textos prontos do nicho e devolve a config inteira da página.
 *
 * Usado nos DOIS lugares que criam página sem editor: a criação em 3 passos
 * da Minha Página (SimpleSetup) e a configuração guiada do primeiro acesso
 * (/comecar). Uma função só = a mesma página, venha de onde vier.
 *
 * Arquivo PURO.
 */

import type {
  SiteBeforeAfterItem, SiteConfig, SiteFaqItem, SiteGalleryItem, SiteLinks, SitePageMode,
  SiteSectionId, SiteStatItem, SiteTestimonialItem, SiteTheme,
} from '@/types/site';
import type { EssentialsValue } from '@/components/site/editor/EssentialsForm';
import { buildNicheConfig, type NicheId } from './presets';
import type { ResolvedLook } from './looks';
import { LIMITS, cleanText } from './config';

export interface QuickSiteInput {
  niche: NicheId | null;
  templateId: string;
  look: ResolvedLook | null;
  mode: SitePageMode;
  essentials: EssentialsValue;
  email?: string;
  logoUrl?: string;
}

export function buildQuickSite(input: QuickSiteInput): { config: SiteConfig; templateId: string } {
  const { essentials, look, mode } = input;
  const templateId = look?.template.id || input.templateId;
  const cfg = buildNicheConfig(input.niche || 'general', templateId, {
    name: essentials.professionalName || undefined,
    brand_name: essentials.studioName || essentials.professionalName || undefined,
    city: essentials.city || undefined,
    address: essentials.address || undefined,
    whatsapp: essentials.whatsapp || undefined,
    instagram: essentials.instagram || undefined,
    email: input.email || undefined,
    logo_url: input.logoUrl || undefined,
    profile_image_url: essentials.photoUrl || undefined,
  });
  if (look) cfg.theme = { ...cfg.theme, ...look.theme };
  const role = cleanText(essentials.role, LIMITS.short);
  if (role) {
    cfg.identity.role = role;
    cfg.seo.title = `${cfg.identity.studioName || cfg.identity.professionalName} — ${role}`;
  }
  if (essentials.hours) cfg.content.location.hours = cleanText(essentials.hours, LIMITS.short);
  cfg.links.mode = mode;
  // Frase da página de links, sem a profissional escrever nada. A profissão
  // já aparece logo acima, no próprio modelo — aqui vai onde e o convite.
  cfg.links.bio = cleanText(
    [essentials.city ? `Em ${essentials.city}` : '', 'Agende online'].filter(Boolean).join(' · '),
    LIMITS.bio,
  );
  return { config: cfg, templateId };
}

// ============================================================================
// Página completa: o que ela personaliza depois do modelo
// ============================================================================

/**
 * O que a profissional mexeu na página na configuração guiada, guardado À
 * PARTE da página montada. Assim, se ela volta e troca o modelo ou a área, a
 * página é remontada e as fotos, depoimentos e textos dela continuam lá.
 *
 * Campo `undefined` = vale o que veio pronto do nicho.
 */
export interface PageEdits {
  /** Imagem da capa. Vazio = a foto dela. */
  heroImageUrl?: string;
  gallery: SiteGalleryItem[];
  beforeAfter: SiteBeforeAfterItem[];
  /** Começa VAZIO de propósito: o nicho traz depoimentos de exemplo, e
   *  publicar depoimento inventado na página de uma profissional de verdade
   *  é enganar a cliente dela. */
  testimonials: SiteTestimonialItem[];
  hero?: { headline: string; highlight: string; subheadline: string };
  about?: { title: string; highlight: string; text: string };
  faq?: SiteFaqItem[];
  /** Desligado até ela pôr os números dela — os do nicho são exemplo ("+800"). */
  stats: { on: boolean; items?: SiteStatItem[] };
  colors?: Pick<SiteTheme, 'primary' | 'secondary' | 'background' | 'foreground'>;
  fontPair?: string;
  radius?: SiteTheme['radius'];
  sections?: Partial<Record<SiteSectionId, boolean>>;
  links?: Partial<Pick<SiteLinks, 'items' | 'style' | 'showServices' | 'bio'>>;
}

export function emptyPageEdits(): PageEdits {
  return { gallery: [], beforeAfter: [], testimonials: [], stats: { on: false } };
}

const complete = (b: SiteBeforeAfterItem) => !!b.beforeUrl && !!b.afterUrl;

export function applyPageEdits(base: SiteConfig, edits: PageEdits): SiteConfig {
  const cfg: SiteConfig = JSON.parse(JSON.stringify(base));
  const c = cfg.content;

  if (edits.heroImageUrl) c.hero.imageUrl = edits.heroImageUrl;
  c.gallery.items = edits.gallery.filter((g) => g.url);
  c.beforeAfter.items = edits.beforeAfter.filter(complete);
  c.testimonials.items = edits.testimonials.filter((t) => t.text.trim());
  if (edits.hero) Object.assign(c.hero, edits.hero);
  if (edits.about) Object.assign(c.about, edits.about);
  if (edits.faq) c.faq.items = edits.faq.filter((f) => f.question.trim() && f.answer.trim());
  if (edits.stats.items) c.stats.items = edits.stats.items.filter((s) => s.value.trim() && s.label.trim());

  if (edits.colors) Object.assign(cfg.theme, edits.colors);
  if (edits.fontPair) cfg.theme.fontPair = edits.fontPair;
  if (edits.radius) cfg.theme.radius = edits.radius;

  cfg.sections.enabled.stats = edits.stats.on && c.stats.items.length > 0;
  // Antes e depois nasce desligado no nicho: liga sozinho com o 1º par completo.
  cfg.sections.enabled.beforeAfter = c.beforeAfter.items.length > 0;
  for (const [id, on] of Object.entries(edits.sections ?? {}) as [SiteSectionId, boolean][]) {
    if (id === 'hero') continue; // a capa é obrigatória
    if (id === 'stats' && !edits.stats.on) continue;
    cfg.sections.enabled[id] = on;
  }

  if (edits.links) Object.assign(cfg.links, edits.links);
  return cfg;
}
