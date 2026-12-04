'use client';

import React from 'react';
import { ChevronDown } from 'lucide-react';

/**
 * Peças da configuração guiada. Tudo aqui é GRANDE de propósito: alvo de
 * toque de 48px ou mais, texto de 15–16px, uma pergunta por tela. Quem tem
 * dificuldade com sistema erra o dedo e desiste na terceira vez.
 */

export function StepTitle({ eyebrow, title, children }: { eyebrow?: string; title: string; children?: React.ReactNode }) {
  return (
    <div className="mb-6 sm:mb-8">
      {eyebrow && <p className="text-caption font-semibold text-wine-600 mb-2">{eyebrow}</p>}
      <h1 className="text-[1.625rem] sm:text-h1 font-bold tracking-tight text-heading leading-[1.15]">{title}</h1>
      {children && <p className="mt-2.5 text-body text-n-600 leading-relaxed">{children}</p>}
    </div>
  );
}

/** Seletor nativo vestido de pílula: no celular abre a roda do sistema, que ela já conhece. */
export function SelectPill({
  value, onChange, options, label, className = '', size = 'md',
}: {
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
  label: string;
  className?: string;
  size?: 'md' | 'lg';
}) {
  return (
    <span className={`relative inline-flex ${className}`}>
      <select
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={`appearance-none w-full rounded-full bg-surface ring-1 ring-inset ring-line-strong/80 pl-4 pr-9 font-semibold text-heading tabular-nums transition-ui hover:ring-line-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-wine-700 ${size === 'lg' ? 'h-14 text-body' : 'h-11 text-body-sm'}`}
      >
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
      <ChevronDown className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 text-n-500" aria-hidden />
    </span>
  );
}

/** Interruptor grande, com a frase inteira clicável. */
export function SwitchRow({
  checked, onChange, title, hint,
}: { checked: boolean; onChange: (v: boolean) => void; title: string; hint?: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="tap w-full flex items-center gap-4 text-left rounded-surface bg-surface p-4 shadow-[var(--shadow-xs)] ring-1 ring-inset ring-line transition-ui hover:ring-line-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-wine-700"
    >
      <span className="min-w-0 flex-1">
        <span className="block text-body font-semibold text-heading">{title}</span>
        {hint && <span className="block text-caption text-n-500 mt-0.5">{hint}</span>}
      </span>
      <span
        className={`relative shrink-0 h-7 w-12 rounded-full transition-ui ${checked ? 'bg-wine-700' : 'bg-n-200'}`}
        aria-hidden
      >
        <span className={`absolute top-0.5 h-6 w-6 rounded-full bg-white shadow-[var(--shadow-sm)] transition-all ${checked ? 'left-[22px]' : 'left-0.5'}`} />
      </span>
    </button>
  );
}

/** Lista numerada de "como fazer" — usada no WhatsApp e no Instagram. */
export function HowToList({ steps }: { steps: React.ReactNode[] }) {
  return (
    <ol className="space-y-3">
      {steps.map((s, i) => (
        <li key={i} className="flex gap-3">
          <span className="shrink-0 mt-px inline-flex h-6 w-6 items-center justify-center rounded-full bg-wine-50 text-wine-700 text-caption font-bold tabular-nums">
            {i + 1}
          </span>
          <span className="text-body-sm text-n-700 leading-relaxed">{s}</span>
        </li>
      ))}
    </ol>
  );
}
