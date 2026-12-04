'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Lightbulb, MessageCircleQuestion, RotateCcw, X } from 'lucide-react';
import { helpForPath } from '@/lib/onboarding/screen-help';
import { OPEN_AI_EVENT } from '@/components/ai/AIAgentChat';

/** O "?" do topo dispara este evento: mostra a ajuda da tela atual. */
export const OPEN_HELP_EVENT = 'lume:open-help';

const SEEN_PREFIX = 'lume_help_seen_v1';

function readSeen(key: string): string[] {
  try { return JSON.parse(localStorage.getItem(key) || '[]') as string[]; } catch { return []; }
}

/**
 * "Como funciona esta tela?" — no lugar do tour pelas 17 abas.
 *
 * Aparece sozinha na PRIMEIRA vez que a profissional abre cada tela (só nas
 * primeiras semanas da conta: para quem já usa o Lume seria ruído), em cima
 * do conteúdo, sem escurecer nada nem bloquear o clique. Depois disso, só
 * volta pelo "?" do topo. A Início fica de fora do automático: lá quem
 * orienta é a lista de Primeiros passos.
 */
export function ScreenHelp({ professionalId, autoShow }: { professionalId: string; autoShow: boolean }) {
  const pathname = usePathname() || '/dashboard';
  const found = helpForPath(pathname);
  const seenKey = `${SEEN_PREFIX}:${professionalId}`;
  const [openFor, setOpenFor] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  // Primeira visita a esta tela: mostra e já anota como vista — se ela sair
  // sem fechar, não volta a aparecer sozinha (o "?" continua trazendo).
  useEffect(() => {
    // Trocou de tela: a ajuda da anterior some; a desta abre se for a primeira vez.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setOpenFor(null);
    if (!found || !autoShow || found.key === '/dashboard') return;
    const seen = readSeen(seenKey);
    if (seen.includes(found.key)) return;
    try { localStorage.setItem(seenKey, JSON.stringify([...seen, found.key])); } catch { /* ignore */ }
    setOpenFor(found.key);
  }, [found?.key, autoShow, seenKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const open = useCallback(() => {
    if (!found) return;
    setOpenFor(found.key);
    requestAnimationFrame(() => {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      ref.current?.focus({ preventScroll: true });
    });
  }, [found]);

  useEffect(() => {
    window.addEventListener(OPEN_HELP_EVENT, open);
    return () => window.removeEventListener(OPEN_HELP_EVENT, open);
  }, [open]);

  if (!found || openFor !== found.key) return null;
  const { help } = found;

  return (
    <div
      ref={ref}
      tabIndex={-1}
      role="region"
      aria-label={`Como funciona: ${help.title}`}
      className="animate-fade-up mb-4 lg:mb-6 rounded-surface bg-surface shadow-[var(--shadow-sm)] ring-1 ring-inset ring-wine-100 outline-none"
    >
      <div className="flex items-start gap-3.5 p-4 sm:p-5">
        <span className="hidden sm:inline-flex shrink-0 h-10 w-10 items-center justify-center rounded-full bg-wine-50 text-wine-700">
          <Lightbulb className="h-5 w-5" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1.5 text-caption font-semibold text-wine-700">
            <Lightbulb className="sm:hidden h-4 w-4" aria-hidden /> Como funciona esta tela
          </p>
          <h2 className="mt-0.5 text-body font-semibold text-heading">{help.title}</h2>
          <p className="mt-1 text-body-sm text-n-600 leading-relaxed">{help.what}</p>

          <ol className="mt-3 space-y-2">
            {help.how.map((h, i) => (
              <li key={i} className="flex gap-2.5 text-body-sm text-n-700 leading-relaxed">
                <span className="shrink-0 mt-0.5 inline-flex h-5 w-5 items-center justify-center rounded-full bg-n-100 text-micro font-bold text-n-600 tabular-nums">{i + 1}</span>
                <span>{h}</span>
              </li>
            ))}
          </ol>

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setOpenFor(null)}
              className="tap h-10 px-5 rounded-full bg-ink-surface text-white text-body-sm font-semibold hover:bg-ink-surface-hover transition-ui focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-wine-700"
            >
              Entendi
            </button>
            <button
              type="button"
              onClick={() => { setOpenFor(null); window.dispatchEvent(new Event(OPEN_AI_EVENT)); }}
              className="tap h-10 px-4 inline-flex items-center gap-1.5 rounded-full text-body-sm font-semibold text-wine-700 hover:bg-wine-50 transition-ui focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-wine-700"
            >
              <MessageCircleQuestion className="h-4 w-4" aria-hidden /> Perguntar para a Ana
            </button>
            {found.key === '/dashboard' && (
              <Link
                href="/comecar"
                className="tap h-10 px-4 inline-flex items-center gap-1.5 rounded-full text-body-sm font-semibold text-n-600 hover:bg-n-100 transition-ui"
              >
                <RotateCcw className="h-4 w-4" aria-hidden /> Refazer a configuração guiada
              </Link>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={() => setOpenFor(null)}
          aria-label="Fechar a ajuda"
          className="-mr-1 -mt-1 shrink-0 inline-flex h-9 w-9 items-center justify-center rounded-full text-n-400 hover:bg-n-100 hover:text-heading transition-ui"
        >
          <X className="h-4 w-4" aria-hidden />
        </button>
      </div>
    </div>
  );
}

export default ScreenHelp;
