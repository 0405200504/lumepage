'use client';

import React from 'react';
import { LayoutTemplate, List } from 'lucide-react';
import type { SitePageMode, SiteTheme } from '@/types/site';
import { NICHE_PRESETS, type NicheId } from '@/lib/site/presets';
import { lookIdsForNiche, type ResolvedLook } from '@/lib/site/looks';
import { LookPicker } from '@/components/site/editor/LookPicker';
import { StepTitle } from './parts';

const MODES: { id: SitePageMode; title: string; desc: string; icon: typeof LayoutTemplate }[] = [
  { id: 'site', title: 'Site completo', desc: 'Capa, serviços, fotos, depoimentos e o botão de agendar.', icon: LayoutTemplate },
  { id: 'links', title: 'Só links', desc: 'Sua foto e botões grandes: agendar, WhatsApp, Instagram.', icon: List },
];

/**
 * "Como vai ser a sua página?" — o jeito (site ou só links) e o modelo. Os
 * textos ela não escreve: vêm prontos da área que marcou lá no começo, com
 * os serviços e os horários que acabou de preencher.
 */
export function StepPage({
  niche,
  mode,
  onMode,
  templateId,
  theme,
  onLook,
}: {
  niche: NicheId;
  mode: SitePageMode;
  onMode: (m: SitePageMode) => void;
  templateId: string;
  theme: SiteTheme;
  onLook: (r: ResolvedLook) => void;
}) {
  return (
    <div>
      <StepTitle eyebrow="Sua página" title="Agora, a sua página na internet">
        É o link da bio do Instagram, com seus serviços e o botão de agendar. Os textos a gente já escreveu — você só escolhe o jeito dela.
      </StepTitle>

      <section>
        <h2 className="text-label text-heading mb-3">Que tipo de página?</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5" role="radiogroup" aria-label="Tipo de página">
          {MODES.map((o) => {
            const Icon = o.icon;
            const on = mode === o.id;
            return (
              <button
                key={o.id}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => onMode(o.id)}
                className={`tap flex items-start gap-3.5 rounded-surface p-4 text-left transition-ui focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-wine-700 ${
                  on ? 'bg-wine-50 ring-2 ring-inset ring-wine-700' : 'bg-surface ring-1 ring-inset ring-line shadow-[var(--shadow-xs)] hover:ring-line-strong'
                }`}
              >
                <span className={`shrink-0 inline-flex h-10 w-10 items-center justify-center rounded-full ${on ? 'bg-wine-700 text-white' : 'bg-wine-50 text-wine-700'}`}>
                  <Icon className="h-5 w-5" aria-hidden />
                </span>
                <span className="min-w-0">
                  <span className={`block text-body font-semibold ${on ? 'text-wine-800' : 'text-heading'}`}>{o.title}</span>
                  <span className="block text-caption text-n-500 mt-0.5 leading-snug">{o.desc}</span>
                </span>
              </button>
            );
          })}
        </div>
      </section>

      <section className="mt-8">
        <h2 className="text-label text-heading mb-1">Escolha um modelo</h2>
        <p className="text-caption text-n-500 mb-3">Cores, letras e desenho já vêm combinados. Dá para trocar depois sem perder nada.</p>
        <LookPicker
          templateId={templateId}
          theme={theme}
          onSelect={onLook}
          priorityIds={lookIdsForNiche(niche, NICHE_PRESETS[niche].recommendedLookId)}
          limit={4}
        />
      </section>
    </div>
  );
}
