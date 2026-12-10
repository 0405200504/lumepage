import 'server-only';
import { dbService } from '@/lib/supabase/db';
import { isMultiPlace, locationIdForDate } from './places';

/**
 * Local do dia, lido do banco: o que se grava no agendamento ao marcar ou
 * remarcar. `undefined` = conta de um lugar só (não mexe na coluna — e assim
 * nada depende da migração v53 para quem não usa o recurso).
 */
export async function locationIdForBooking(professionalId: string, date: string): Promise<string | null | undefined> {
  const locations = await dbService.getLocationsByProfessional(professionalId).catch(() => []);
  if (!isMultiPlace(locations)) return undefined;
  const [rules, extraDays] = await Promise.all([
    dbService.getAvailabilityRulesByProfessional(professionalId),
    dbService.getExtraDaysByProfessional(professionalId).catch(() => []),
  ]);
  return locationIdForDate(date, rules, extraDays, locations);
}
