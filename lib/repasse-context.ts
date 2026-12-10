import { dbService } from '@/lib/supabase/db';
import { sanitizeRepasse, type RepasseContext } from '@/lib/repasse';

/**
 * Tudo que o cálculo do repasse precisa, lido de uma vez (só no servidor).
 * Qualquer leitura que falhe vira "sem repasse": o financeiro nunca quebra por
 * causa de um recurso opcional.
 */
export async function loadRepasseContext(professionalId: string): Promise<RepasseContext> {
  const [locations, rules, extraDays, settings, professional] = await Promise.all([
    dbService.getLocationsByProfessional(professionalId).catch(() => []),
    dbService.getAvailabilityRulesByProfessional(professionalId).catch(() => []),
    dbService.getExtraDaysByProfessional(professionalId).catch(() => []),
    dbService.getSettingsByProfessional(professionalId).catch(() => null),
    dbService.getProfessionalById(professionalId).catch(() => null),
  ]);
  // Equipe de um salão com comissão definida pela dona: ela vale (regra 2b).
  let salon: RepasseContext['salon'] = null;
  if (professional?.salon_id && professional.salon_share_percent != null) {
    const s = await dbService.getSalonById(professional.salon_id).catch(() => null);
    if (s) salon = { name: s.name, percent: sanitizeRepasse(professional.salon_share_percent) };
  }
  return {
    salon,
    locations,
    rules,
    extraDays,
    accountPercent: sanitizeRepasse(settings?.repasse_percent),
    accountPlaceName: professional?.city ?? null,
  };
}
