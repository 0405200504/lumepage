'use client';

import React from 'react';
import { Check, Clock, Eye } from 'lucide-react';
import { formatDuration } from '@/lib/onboarding/catalog';
import { brl } from '@/lib/onboarding/money';

export interface PreviewService {
  name: string;
  duration: number;
  priceCents: number;
}

/**
 * A página de agendamento da cliente, em miniatura, montada com o que ela
 * acabou de escrever. É o que transforma "preencher cadastro" em "estou
 * montando a minha agenda": cada serviço marcado aparece do lado na hora.
 *
 * Imita o cabeçalho e a lista da página real (components/booking/BookingFlow)
 * — sigla em vez de foto, cor da marca no topo — para não prometer algo que a
 * cliente não vai ver.
 */
export function BookingPreview({
  brandName,
  primaryColor = '#6B1525',
  services,
  hoursSummary,
  compact = false,
}: {
  brandName: string;
  primaryColor?: string;
  services: PreviewService[];
  hoursSummary?: string;
  compact?: boolean;
}) {
  const initials = (brandName || 'Seu negócio').substring(0, 2).toUpperCase();
  const shown = services.slice(0, compact ? 3 : 5);
  const rest = services.length - shown.length;

  return (
    <figure className="select-none" aria-label="Prévia da sua página de agendamento">
      <figcaption className="flex items-center justify-center gap-1.5 text-caption font-semibold text-n-500 mb-3">
        <Eye className="h-3.5 w-3.5" aria-hidden /> Como a cliente vê
      </figcaption>

      <div className={`mx-auto rounded-[38px] bg-n-900 p-2 shadow-[var(--shadow-lg)] ${compact ? 'w-[260px]' : 'w-[300px]'}`}>
        <div className="relative overflow-hidden rounded-[30px] bg-white">
          {/* Cabeçalho da página real: cor da marca, sigla e nome. */}
          <div className="flex flex-col items-center text-center px-5 pt-7 pb-5 text-white" style={{ background: primaryColor }}>
            <div className="h-12 w-12 rounded-2xl bg-white/10 border border-white/15 flex items-center justify-center text-lg font-black text-white/90">
              {initials}
            </div>
            <p className="mt-3 text-[15px] font-black tracking-tight leading-tight">{brandName || 'Seu negócio'}</p>
            <p className="mt-0.5 text-[11px] text-white/70">Agende seu horário</p>
          </div>

          <div className="px-4 pt-4 pb-5 space-y-2 min-h-[220px]">
            <p className="text-[12px] font-bold text-n-800">Escolha o serviço</p>

            {shown.length > 0 ? (
              shown.map((s, i) => (
                <div
                  key={`${s.name}-${i}`}
                  className="animate-fade-up flex items-center justify-between gap-3 rounded-2xl border border-n-200 bg-white px-3 py-2.5"
                >
                  <div className="min-w-0">
                    <p className="truncate text-[12px] font-bold text-n-800">{s.name}</p>
                    <p className="mt-1 flex items-center gap-1 text-[10px] font-semibold text-n-400">
                      <Clock className="h-3 w-3" aria-hidden /> {formatDuration(s.duration)}
                    </p>
                  </div>
                  <div className="shrink-0 flex items-center gap-2">
                    <span className="text-[12px] font-black text-n-900 tabular-nums">
                      {s.priceCents > 0 ? brl(s.priceCents) : 'R$ —'}
                    </span>
                    <span className="h-6 w-6 rounded-lg bg-n-50 text-n-500 flex items-center justify-center">
                      <Check className="h-3 w-3" aria-hidden />
                    </span>
                  </div>
                </div>
              ))
            ) : (
              <>
                {[0, 1, 2].map((i) => (
                  <div key={i} className="rounded-2xl border border-dashed border-n-200 px-3 py-3">
                    <div className="h-2.5 w-2/3 rounded-full bg-n-100" />
                    <div className="mt-2 h-2 w-1/3 rounded-full bg-n-100" />
                  </div>
                ))}
                <p className="pt-1 text-center text-[11px] text-n-400">Seus serviços aparecem aqui</p>
              </>
            )}

            {rest > 0 && <p className="text-center text-[11px] font-semibold text-n-400">+ {rest} {rest === 1 ? 'serviço' : 'serviços'}</p>}

            {hoursSummary && (
              <div className="mt-3 rounded-2xl bg-n-50 px-3 py-2.5">
                <p className="text-[10px] font-bold uppercase tracking-wider text-n-400">Horários</p>
                <p className="mt-0.5 text-[11px] font-semibold text-n-700 leading-snug">{hoursSummary}</p>
              </div>
            )}
          </div>
        </div>
      </div>
    </figure>
  );
}
