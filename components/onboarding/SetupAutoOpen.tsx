'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { setupStorageKey } from '@/lib/onboarding/storage';

/**
 * Plano B de quando o banco ainda não tem `professionals.tour_completed_at`
 * (migração v40): a conta não sabe se a configuração guiada já foi feita, então
 * o aparelho decide. Só monta para conta sem nenhum serviço — com serviço
 * cadastrado a agenda já funciona e ninguém é mandado para lugar nenhum.
 */
export function SetupAutoOpen({ professionalId }: { professionalId: string }) {
  const router = useRouter();
  useEffect(() => {
    let done = false;
    try { done = JSON.parse(localStorage.getItem(setupStorageKey(professionalId)) || '{}').done === true; } catch { /* ignore */ }
    if (!done) router.replace('/comecar');
  }, [professionalId, router]);
  return null;
}
