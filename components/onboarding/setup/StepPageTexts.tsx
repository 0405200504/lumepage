'use client';

import React from 'react';
import { RotateCcw } from 'lucide-react';
import type { SiteConfig, SiteStatItem } from '@/types/site';
import type { PageEdits } from '@/lib/site/quick-build';
import { newItemId } from '@/components/site/editor/fields';
import { LIMITS } from '@/lib/site/config';
import { StepTitle, SwitchRow } from './parts';
import { inputClass } from './StepProfile';

const textareaClass =
  'block w-full rounded-control bg-surface px-4 py-3 text-body text-heading leading-relaxed ring-1 ring-inset ring-line-strong/80 placeholder:text-n-400 transition-ui hover:ring-line-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-wine-700';

/**
 * Os textos da página. Todos já vêm escritos para a área dela — a tela só
 * existe para ela LER, mudar o que não tem a ver e pôr a voz dela no "sobre
 * você". Números ficam desligados até ela colocar os de verdade.
 */
export function StepPageTexts({
  base,
  edits,
  onEdits,
  exampleStats,
}: {
  /** A página montada pelo nicho, ANTES das edições — de onde vêm as sugestões. */
  base: SiteConfig;
  edits: PageEdits;
  onEdits: (patch: Partial<PageEdits>) => void;
  /** Números do nicho, só como exemplo no campo vazio. */
  exampleStats: SiteStatItem[];
}) {
  const hero = edits.hero ?? { headline: base.content.hero.headline, highlight: base.content.hero.highlight, subheadline: base.content.hero.subheadline };
  const about = edits.about ?? { title: base.content.about.title, highlight: base.content.about.highlight, text: base.content.about.text };
  const stats = edits.stats.items ?? exampleStats.slice(0, 3).map(() => ({ id: newItemId('stat'), value: '', label: '' }));

  const setStat = (i: number, patch: Partial<SiteStatItem>) =>
    onEdits({ stats: { ...edits.stats, items: stats.map((s, j) => (j === i ? { ...s, ...patch } : s)) } });

  return (
    <div>
      <StepTitle eyebrow="Sua página" title="Os textos da sua página">
        Já escrevemos tudo para a sua área. Leia com calma e mude o que não tiver a sua cara.
      </StepTitle>

      <div className="space-y-9">
        <section className="space-y-3">
          <Header title="A frase da capa" hint="É a primeira coisa que a cliente lê." onReset={edits.hero ? () => onEdits({ hero: undefined }) : undefined} />
          <label className="block">
            <span className="block text-caption font-semibold text-n-600 mb-1.5">Frase principal</span>
            <input className={inputClass} value={hero.headline} maxLength={LIMITS.headline}
              onChange={(e) => onEdits({ hero: { ...hero, headline: e.target.value } })} />
          </label>
          <label className="block">
            <span className="block text-caption font-semibold text-n-600 mb-1.5">Final em destaque <span className="font-normal text-n-400">(aparece em outra cor)</span></span>
            <input className={inputClass} value={hero.highlight} maxLength={LIMITS.highlight}
              onChange={(e) => onEdits({ hero: { ...hero, highlight: e.target.value } })} />
          </label>
          <label className="block">
            <span className="block text-caption font-semibold text-n-600 mb-1.5">Texto embaixo da frase</span>
            <textarea className={textareaClass} rows={3} value={hero.subheadline} maxLength={LIMITS.subheadline}
              onChange={(e) => onEdits({ hero: { ...hero, subheadline: e.target.value } })} />
          </label>
        </section>

        <section className="space-y-3">
          <Header title="Sobre você" hint="Quem você é e como é o seu atendimento. Quem conta a própria história marca mais horários." onReset={edits.about ? () => onEdits({ about: undefined }) : undefined} />
          <textarea className={textareaClass} rows={8} value={about.text} maxLength={LIMITS.text}
            aria-label="Sobre você"
            onChange={(e) => onEdits({ about: { ...about, text: e.target.value } })} />
          <p className="text-caption text-n-500">Deixe uma linha em branco para separar parágrafos.</p>
        </section>

        <section className="space-y-3">
          <SwitchRow
            checked={edits.stats.on}
            onChange={(on) => onEdits({ stats: { on, items: stats } })}
            title="Mostrar números na página"
            hint="Ex.: quantas clientes já atendeu, há quantos anos trabalha. Só os seus números de verdade."
          />
          {edits.stats.on && (
            <div className="space-y-2">
              {stats.map((s, i) => (
                <div key={s.id} className="grid grid-cols-[110px_minmax(0,1fr)] gap-2">
                  <input className={`${inputClass} h-12 text-center font-semibold`} value={s.value} maxLength={LIMITS.statValue}
                    placeholder={exampleStats[i]?.value || '+100'} aria-label={`Número ${i + 1}`}
                    onChange={(e) => setStat(i, { value: e.target.value })} />
                  <input className={`${inputClass} h-12`} value={s.label} maxLength={LIMITS.statLabel}
                    placeholder={exampleStats[i]?.label || 'Clientes atendidas'} aria-label={`O que é o número ${i + 1}`}
                    onChange={(e) => setStat(i, { label: e.target.value })} />
                </div>
              ))}
              <p className="text-caption text-n-500">Linha vazia não aparece.</p>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

function Header({ title, hint, onReset }: { title: string; hint: string; onReset?: () => void }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <div>
        <h2 className="text-label text-heading">{title}</h2>
        <p className="text-caption text-n-500 mt-0.5">{hint}</p>
      </div>
      {onReset && (
        <button type="button" onClick={onReset} className="shrink-0 inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-caption font-semibold text-wine-700 hover:bg-wine-50 transition-ui">
          <RotateCcw className="h-3.5 w-3.5" aria-hidden /> Texto sugerido
        </button>
      )}
    </div>
  );
}
