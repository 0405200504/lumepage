import type { Professional } from '@/types/database';

/**
 * Regras puras do salão (sem servidor), para valerem igual no app e nos testes.
 */

/** A profissional está na equipe deste salão? Falha FECHADA: salão nulo não casa com nada. */
export function inSalon(salonId: string | null | undefined, prof: Pick<Professional, 'salon_id' | 'deleted_at'> | null | undefined): boolean {
  return !!salonId && !!prof && !!prof.salon_id && prof.salon_id === salonId && !prof.deleted_at;
}
