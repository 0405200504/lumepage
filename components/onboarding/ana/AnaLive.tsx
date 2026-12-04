'use client';

import React, { useCallback, useRef } from 'react';
import { setupStorageKey } from '@/lib/onboarding/storage';
import type { AnaHost } from '../setup/SetupWizard';
import { AnaSetup } from './AnaSetup';
import { clearAnaProgress, type AnaEngine, type AnaEngineInput } from './engine';
import { useAnaBrain } from './useAnaBrain';

/**
 * "Montar com a Ana" de verdade: a tela (AnaSetup) com o cérebro que conversa
 * com a IA e grava com as ações de sempre (engine.ts).
 */
export function AnaLive({ input, host, primaryColor }: {
  input: AnaEngineInput;
  host: AnaHost;
  primaryColor: string;
}) {
  const engineRef = useRef<AnaEngine | null>(null);

  /**
   * Sair para as telas. Se a conversa já gravou algo, as telas precisam abrir
   * com isso: a área e a página começada vão para o mesmo lugar onde a
   * configuração por telas guarda o progresso, e a tela recarrega (serviços e
   * horários vêm do banco).
   */
  const leave = useCallback(() => {
    const engine = engineRef.current;
    if (!engine || !engine.getSnapshot().dirty) { host.onExit(); return; }
    // Já terminou: não há tela para continuar, o caminho é o painel.
    if (engine.getSnapshot().phase === 'pronto') {
      clearAnaProgress(input.professionalId);
      host.onFinish();
      return;
    }
    try {
      const key = setupStorageKey(input.professionalId);
      const cur = JSON.parse(localStorage.getItem(key) || '{}') as Record<string, unknown>;
      // `step`: as telas abrem direto na primeira parte que falta, sem
      // perguntar de novo "como você prefere montar?".
      const { areas, page, step } = engine.exportForScreens();
      localStorage.setItem(key, JSON.stringify({
        ...cur, ...(areas.length ? { areas } : {}), ...(page ? { page } : {}), ...(step ? { step } : {}),
      }));
    } catch { /* modo privativo */ }
    clearAnaProgress(input.professionalId);
    // Recarrega de propósito: a configuração por telas precisa montar de novo.
    window.location.reload();
  }, [host, input.professionalId]);

  const brain = useAnaBrain(input, leave);
  // Guardado fora da renderização: `leave` só é chamado em resposta a um toque.
  const { engine } = brain;
  React.useEffect(() => { engineRef.current = engine; }, [engine]);

  // Chegou ao "Tudo pronto": a configuração está concluída, com ou sem o
  // toque em "Ir para o painel".
  const finished = brain.phase === 'pronto';
  const onDone = host.onDone;
  React.useEffect(() => { if (finished) onDone?.(); }, [finished, onDone]);

  return (
    <AnaSetup
      brain={brain}
      brandName={input.brandName}
      primaryColor={primaryColor}
      onExit={leave}
      onSkip={host.onSkip}
      onFinish={() => { clearAnaProgress(input.professionalId); host.onFinish(); }}
    />
  );
}

export default AnaLive;
