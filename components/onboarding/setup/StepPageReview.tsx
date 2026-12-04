'use client';

import React from 'react';
import { Check, ChevronRight } from 'lucide-react';
import type { SiteConfig, SiteSectionId } from '@/types/site';
import { buildChecklist, type ChecklistTab } from '@/lib/site/checklist';
import { getTemplateMeta } from '@/lib/site/templates';
import { StepTitle } from './parts';

/** Nome de cada parte do jeito que ela chamaria. */
const SECTION_NAME: Partial<Record<SiteSectionId, string>> = {
  stats: 'Números',
  about: 'Sobre você',
  services: 'Serviços e preços',
  gallery: 'Fotos do trabalho',
  beforeAfter: 'Antes e depois',
  testimonials: 'Depoimentos',
  faq: 'Perguntas frequentes',
  location: 'Onde me encontrar',
  contact: 'Chamada final para agendar',
};

/** Onde se preenche cada parte que pode estar vazia. */
const FILL_STEP: Partial<Record<SiteSectionId, string>> = {
  stats: 'sobre', beforeAfter: 'fotos', gallery: 'fotos', testimonials: 'depoimentos', faq: 'perguntas',
};

/** Parte vazia não aparece mesmo ligada — o aviso evita a surpresa. */
function emptyNote(id: SiteSectionId, c: SiteConfig): string | null {
  const k = c.content;
  if (id === 'gallery' && !k.gallery.items.length) return 'Sem fotos, não aparece.';
  if (id === 'beforeAfter' && !k.beforeAfter.items.length) return 'Sem antes e depois, não aparece.';
  if (id === 'testimonials' && !k.testimonials.items.length) return 'Sem depoimentos, não aparece.';
  if (id === 'faq' && !k.faq.items.length) return 'Sem perguntas, não aparece.';
  if (id === 'stats' && !k.stats.items.length) return 'Sem números, não aparece.';
  return null;
}

/**
 * Última parada antes de publicar: quanto a página está completa (a MESMA
 * lista que o editor usa, lib/site/checklist), um atalho para o que falta e
 * quais partes aparecem.
 */
export function StepPageReview({
  config,
  templateId,
  serviceCount,
  stepForTab,
  stepAvailable,
  onGo,
  onToggleSection,
}: {
  config: SiteConfig;
  templateId: string;
  serviceCount: number;
  /** Para onde levar cada pendência — `null` = não dá para resolver daqui. */
  stepForTab: (tab: ChecklistTab) => string | null;
  /** A tela existe no caminho atual? */
  stepAvailable: (step: string) => boolean;
  onGo: (step: string) => void;
  onToggleSection: (id: SiteSectionId, on: boolean) => void;
}) {
  const check = buildChecklist(config, serviceCount);
  const pending = check.items.filter((i) => !i.done && i.id !== 'seo');
  const isLinks = config.links.mode === 'links';
  const sections = getTemplateMeta(templateId).supportedSections.filter((id) => id !== 'hero' && SECTION_NAME[id]);

  return (
    <div>
      <StepTitle eyebrow="Sua página" title="Confira e publique">
        {check.percent >= 100 ? 'Sua página está completa.' : `Sua página está ${check.percent}% completa.`} Dá para mudar tudo depois, na Minha Página.
      </StepTitle>

      <div className="space-y-9">
        <section>
          <div className="h-2.5 rounded-full bg-n-100 overflow-hidden" role="progressbar" aria-valuenow={check.percent} aria-valuemin={0} aria-valuemax={100} aria-label="Quanto a página está completa">
            <div className="h-full rounded-full bg-wine-700 transition-[width] duration-700" style={{ width: `${check.percent}%` }} />
          </div>

          {pending.length > 0 ? (
            <ul className="mt-4 rounded-surface bg-surface ring-1 ring-inset ring-line divide-y divide-line">
              {pending.map((it) => {
                const target = stepForTab(it.tab);
                const body = (
                  <>
                    <span className="shrink-0 h-6 w-6 rounded-full ring-2 ring-inset ring-n-200" aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className="block text-body-sm font-semibold text-heading">{it.label}</span>
                      <span className="block text-caption text-n-500 mt-0.5">{it.why}</span>
                    </span>
                    {target && <span className="shrink-0 inline-flex items-center gap-0.5 text-caption font-semibold text-wine-700">Fazer <ChevronRight className="h-4 w-4" aria-hidden /></span>}
                  </>
                );
                return (
                  <li key={it.id}>
                    {target ? (
                      <button type="button" onClick={() => onGo(target)} className="tap w-full flex items-center gap-3 px-4 py-3.5 text-left hover:bg-n-25 transition-ui">{body}</button>
                    ) : (
                      <div className="flex items-center gap-3 px-4 py-3.5">{body}</div>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="mt-4 flex items-center gap-2 text-body-sm font-semibold text-success">
              <Check className="h-4 w-4" aria-hidden /> Tudo preenchido. Pode publicar.
            </p>
          )}
        </section>

        {!isLinks && (
          <section>
            <h2 className="text-label text-heading">O que aparece na página</h2>
            <p className="text-caption text-n-500 mt-0.5 mb-3">Desligue o que não quiser mostrar.</p>
            <ul className="rounded-surface bg-surface ring-1 ring-inset ring-line divide-y divide-line">
              {sections.map((id) => {
                const on = !!config.sections.enabled[id];
                const empty = emptyNote(id, config);
                const note = on ? empty : null;
                // Desligada E vazia: ligar não mostraria nada. O toque leva para
                // a tela onde ela preenche (se essa tela estiver no caminho).
                const fill = !on && empty && FILL_STEP[id] && stepAvailable(FILL_STEP[id]!) ? FILL_STEP[id]! : null;
                if (fill) {
                  return (
                    <li key={id}>
                      <button type="button" onClick={() => onGo(fill)}
                        className="tap w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-n-25 transition-ui">
                        <span className="min-w-0 flex-1">
                          <span className="block text-body-sm font-semibold text-n-400">{SECTION_NAME[id]}</span>
                          <span className="block text-caption text-n-500 mt-0.5">{empty}</span>
                        </span>
                        <span className="shrink-0 inline-flex items-center gap-0.5 text-caption font-semibold text-wine-700">Preencher <ChevronRight className="h-4 w-4" aria-hidden /></span>
                      </button>
                    </li>
                  );
                }
                return (
                  <li key={id}>
                    <button type="button" role="switch" aria-checked={on} onClick={() => onToggleSection(id, !on)}
                      className="tap w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-n-25 transition-ui">
                      <span className="min-w-0 flex-1">
                        <span className={`block text-body-sm font-semibold ${on ? 'text-heading' : 'text-n-400'}`}>{SECTION_NAME[id]}</span>
                        {note && <span className="block text-caption text-n-500 mt-0.5">{note}</span>}
                      </span>
                      <span className={`relative shrink-0 h-7 w-12 rounded-full transition-ui ${on ? 'bg-wine-700' : 'bg-n-200'}`} aria-hidden>
                        <span className={`absolute top-0.5 h-6 w-6 rounded-full bg-white shadow-[var(--shadow-sm)] transition-all ${on ? 'left-[22px]' : 'left-0.5'}`} />
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        )}
      </div>
    </div>
  );
}
