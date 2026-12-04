'use client';

import React from 'react';
import { ArrowRight } from 'lucide-react';
import { LumeLogo } from '@/components/ui/LumeLogo';

/**
 * A primeira tela depois do cadastro. Uma promessa só — "em 3 minutos sua
 * agenda recebe clientes" — e o mapa do que vem, para ela saber que tem fim.
 */
export function StepWelcome({
  firstName,
  items,
  onStart,
  onSkip,
}: {
  firstName: string;
  items: { title: string; hint: string }[];
  onStart: () => void;
  /** `null` = não pode pular (faltam os dados básicos da conta). */
  onSkip: (() => void) | null;
}) {
  return (
    <div className="surface-satin relative min-h-dvh flex flex-col text-white">
      <div className="relative z-10 flex-1 w-full max-w-lg mx-auto px-6 pt-[max(env(safe-area-inset-top),2.5rem)] pb-10 flex flex-col">
        <LumeLogo variant="light" className="h-7 self-start" />

        <div className="mt-auto pt-14">
          <p className="text-body text-wine-100/90">Oi{firstName ? `, ${firstName}` : ''}! Que bom ter você aqui.</p>
          <h1 className="mt-2 text-[2rem] sm:text-[2.5rem] font-bold leading-[1.08] tracking-tight">
            Vamos deixar sua agenda pronta para receber clientes.
          </h1>
          <p className="mt-3 text-body text-white/75">
            Leva uns 3 minutos. No fim, você já sai com o seu link de agendamento funcionando.
          </p>

          <ol className="mt-8 space-y-2.5">
            {items.map((it, i) => (
              <li
                key={it.title}
                className="stagger-item flex items-center gap-4 rounded-surface bg-white/[0.08] ring-1 ring-inset ring-white/10 px-4 py-3.5"
                style={{ ['--i' as string]: i }}
              >
                <span className="shrink-0 inline-flex h-8 w-8 items-center justify-center rounded-full bg-white text-wine-800 text-label font-bold tabular-nums">
                  {i + 1}
                </span>
                <span className="min-w-0">
                  <span className="block text-body font-semibold">{it.title}</span>
                  <span className="block text-caption text-white/65">{it.hint}</span>
                </span>
              </li>
            ))}
          </ol>

          <button
            type="button"
            onClick={onStart}
            className="tap mt-8 w-full h-14 inline-flex items-center justify-center gap-2 rounded-full bg-white text-wine-800 text-body font-bold shadow-[var(--shadow-lg)] transition-ui hover:bg-wine-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            Vamos começar <ArrowRight className="h-5 w-5" aria-hidden />
          </button>

          {onSkip && (
            <button
              type="button"
              onClick={onSkip}
              className="mt-3 w-full h-11 text-body-sm font-semibold text-white/70 hover:text-white transition-ui rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            >
              Prefiro explorar sozinha
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
