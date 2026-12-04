'use client';

import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import type { PublicService } from '@/components/site/types';
import { summarizeWeek } from '@/lib/onboarding/hours';
import { AnaEngine, buildAnaSite, type AnaEngineInput } from './engine';
import type { AnaBrain } from './types';

/**
 * Liga o cérebro de verdade (engine.ts) à tela (AnaSetup). O cérebro vive
 * fora do React; aqui ele é criado uma vez, assinado e traduzido para o
 * contrato `AnaBrain`.
 *
 * `onLeave`: a conversa não pôde continuar (limite, IA fora do ar) e ela
 * escolheu terminar pelas telas.
 */
export function useAnaBrain(input: AnaEngineInput, onLeave: () => void): AnaBrain & { dirty: boolean; engine: AnaEngine } {
  const [engine] = useState(() => new AnaEngine(input));
  const snap = useSyncExternalStore(engine.subscribe, engine.getSnapshot, engine.getSnapshot);

  useEffect(() => {
    engine.setOnLeave(onLeave);
  }, [engine, onLeave]);

  useEffect(() => {
    engine.start();
    return () => engine.dispose();
  }, [engine]);

  const { data } = snap;
  const preview = useMemo(() => {
    const siteServices: PublicService[] = data.services.map((s, i) => ({
      id: s.id || `s${i}`,
      name: s.name,
      description: data.showDescriptions ? s.description ?? null : null,
      priceCents: s.priceCents,
      durationMinutes: s.durationMinutes,
      imageUrl: null,
    }));
    return {
      services: data.services.map((s) => ({ name: s.name, duration: s.durationMinutes, priceCents: s.priceCents })),
      hoursSummary: data.week ? summarizeWeek(data.week) : undefined,
      site: buildAnaSite(input, data),
      siteServices,
      focusAnchor: data.focus,
    };
  }, [data, input]);

  return {
    messages: snap.messages,
    typing: snap.typing,
    listening: snap.listening,
    suggestions: snap.suggestions,
    phase: snap.phase,
    phaseNote: snap.phaseNote,
    done: snap.done,
    phases: engine.allPhases,
    preview,
    dirty: snap.dirty,
    engine,
    send: engine.send,
    sendPhotos: engine.sendPhotos,
    confirm: engine.confirm,
    change: engine.change,
    pick: engine.pick,
    toggleMic: engine.toggleMic,
  };
}
