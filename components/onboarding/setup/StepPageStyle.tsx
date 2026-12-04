'use client';

import React, { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import type { SiteTheme } from '@/types/site';
import type { PageEdits } from '@/lib/site/quick-build';
import { PalettePicker, FontPicker } from '@/components/site/editor/StylePickers';
import { getFontPair } from '@/lib/site/fonts';
import { StepTitle } from './parts';

const RADIUS: { id: SiteTheme['radius']; label: string; r: string }[] = [
  { id: 'sharp', label: 'Reto', r: '4px' },
  { id: 'soft', label: 'Suave', r: '12px' },
  { id: 'round', label: 'Redondo', r: '22px' },
];

/**
 * Cores, letras e cantos. O modelo escolhido já combina os três — esta tela
 * é para quem tem a cor da marca e quer ver a página com ela. As letras ficam
 * recolhidas: são 16 opções, e quase ninguém precisa mexer.
 */
export function StepPageStyle({
  theme,
  onEdits,
}: {
  /** Tema já com as edições aplicadas (o que a prévia mostra). */
  theme: SiteTheme;
  onEdits: (patch: Partial<PageEdits>) => void;
}) {
  const [fontsOpen, setFontsOpen] = useState(false);

  return (
    <div>
      <StepTitle eyebrow="Sua página" title="Cores e letras">
        O modelo que você escolheu já vem combinado. Troque só se quiser — a página muda na hora.
      </StepTitle>

      <div className="space-y-9">
        <section>
          <h2 className="text-label text-heading mb-3">Cores</h2>
          <PalettePicker
            theme={theme}
            onSelect={(colors) => onEdits({ colors: { primary: colors.primary, secondary: colors.secondary, background: colors.background, foreground: colors.foreground } })}
          />
        </section>

        <section>
          <h2 className="text-label text-heading mb-3">Cantos dos botões e fotos</h2>
          <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Cantos">
            {RADIUS.map((o) => {
              const on = theme.radius === o.id;
              return (
                <button key={o.id} type="button" role="radio" aria-checked={on} onClick={() => onEdits({ radius: o.id })}
                  style={{ borderRadius: o.r }}
                  className={`tap h-14 text-body-sm font-semibold transition-ui ${on ? 'bg-wine-50 text-wine-800 ring-2 ring-inset ring-wine-700' : 'bg-surface text-heading ring-1 ring-inset ring-line hover:ring-line-strong'}`}>
                  {o.label}
                </button>
              );
            })}
          </div>
        </section>

        <section className="rounded-surface bg-surface ring-1 ring-inset ring-line">
          <button type="button" onClick={() => setFontsOpen((v) => !v)} aria-expanded={fontsOpen}
            className="tap w-full flex items-center gap-3 p-4 text-left">
            <span className="min-w-0 flex-1">
              <span className="block text-body font-semibold text-heading">Letras</span>
              <span className="block text-caption text-n-500 mt-0.5">Agora: {getFontPair(theme.fontPair).titleFamily}. Toque para ver outras.</span>
            </span>
            <ChevronDown className={`h-5 w-5 shrink-0 text-n-400 transition-transform ${fontsOpen ? 'rotate-180' : ''}`} aria-hidden />
          </button>
          {fontsOpen && (
            <div className="px-4 pb-4">
              <FontPicker value={theme.fontPair} onSelect={(fontPair) => onEdits({ fontPair })} />
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
