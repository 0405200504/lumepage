import 'server-only';
import { dbService } from '@/lib/supabase/db';
import { bookingLocationId, isMultiPlace } from './places';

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
  // Dia em que ela não atende por regra (encaixe marcado pelo painel): é do
  // local principal, a mesma regra que as telas já usam para mostrar o local.
  // Gravar o id (em vez de NULL) deixa o preço do atendimento igual ao do
  // local que aparece nele.
  return bookingLocationId(date, rules, extraDays, locations);
}
