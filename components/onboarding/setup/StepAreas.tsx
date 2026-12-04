'use client';

import React from 'react';
import { Check } from 'lucide-react';
import { AREAS, type AreaId } from '@/lib/onboarding/catalog';
import { AreaIcon } from '@/components/ui/BeautyIcons';
import { StepTitle } from './parts';

/**
 * "O que você faz?" — botões grandes com o ícone da área. Escolher a área
 * é o atalho para não ter que escrever os serviços um por um na tela seguinte.
 */
export function StepAreas({
  selected,
  onToggle,
  error,
}: {
  selected: AreaId[];
  onToggle: (id: AreaId) => void;
  error?: string | null;
}) {
  return (
    <div>
      <StepTitle eyebrow="Seus serviços" title="O que você faz?">
        Toque em tudo o que você atende. Na próxima tela eu já te mostro os serviços mais comuns de cada área.
      </StepTitle>

      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5" role="group" aria-label="Áreas de atendimento">
        {AREAS.map((a) => {
          const on = selected.includes(a.id);
          return (
            <button
              key={a.id}
              type="button"
              aria-pressed={on}
              onClick={() => onToggle(a.id)}
              className={`tap flex items-center gap-3 min-h-[64px] rounded-surface px-3.5 py-3 text-left transition-ui focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-wine-700 ${
                on
                  ? 'bg-wine-50 ring-2 ring-inset ring-wine-700'
                  : 'bg-surface ring-1 ring-inset ring-line shadow-[var(--shadow-xs)] hover:ring-line-strong'
              }`}
            >
              {/* Marcado: o ícone fica vinho e ganha um selo de "ok" — o nome
                  da área continua com a largura toda. */}
              <span
                className={`relative shrink-0 inline-flex h-10 w-10 items-center justify-center rounded-full transition-ui ${
                  on ? 'bg-wine-700 text-white' : 'bg-wine-50 text-wine-700'
                }`}
              >
                <AreaIcon area={a.id} className="h-5 w-5" />
                {on && (
                  <span className="absolute -bottom-0.5 -right-0.5 inline-flex h-[18px] w-[18px] items-center justify-center rounded-full bg-white text-wine-700 ring-2 ring-wine-50" aria-hidden>
                    <Check className="h-3 w-3" strokeWidth={3} />
                  </span>
                )}
              </span>
              <span className={`min-w-0 text-body-sm font-semibold leading-tight ${on ? 'text-wine-800' : 'text-heading'}`}>{a.label}</span>
            </button>
          );
        })}
      </div>

      {error && <p role="alert" className="mt-4 text-body-sm font-semibold text-danger">{error}</p>}
    </div>
  );
}
