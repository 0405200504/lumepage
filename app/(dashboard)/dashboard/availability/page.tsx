import React from 'react';
import { requireProfessional } from '@/lib/auth/session';
import { dbService } from '@/lib/supabase/db';
import { AvailabilityEditor } from '@/components/dashboard/AvailabilityEditor';
import { ExtraDays } from '@/components/dashboard/ExtraDays';
import { Locations } from '@/components/dashboard/Locations';

export const metadata = {
  title: 'Disponibilidade Semanal | Lume Agenda Dashboard',
  description: 'Defina os dias da semana em que você atende, horários de expediente e buffers de intervalo.'
};

// ?abrir=YYYY-MM-DD abre a janela do dia extra já nessa data (atalho da Agenda).
export default async function DashboardAvailabilityPage({ searchParams }: { searchParams: Promise<{ abrir?: string }> }) {
  const { abrir } = await searchParams;
  const openDate = abrir && /^\d{4}-\d{2}-\d{2}$/.test(abrir) ? abrir : undefined;
  const session = await requireProfessional();
  const professionalId = session.professional_id!;

  const [rules, extraDays, locations, professional, settings] = await Promise.all([
    dbService.getAvailabilityRulesByProfessional(professionalId),
    dbService.getExtraDaysByProfessional(professionalId).catch(() => []),
    dbService.getLocationsByProfessional(professionalId).catch(() => []),
    dbService.getProfessionalById(professionalId),
    dbService.getSettingsByProfessional(professionalId).catch(() => null),
  ]);

  const salon = professional?.salon_id && professional.salon_share_percent != null
    ? await dbService.getSalonById(professional.salon_id).catch(() => null)
    : null;
  const salonShare = salon ? { name: salon.name, percent: Number(professional?.salon_share_percent) || 0 } : null;

  return (
    <AvailabilityEditor initialRules={rules} professionalId={professionalId} locations={locations}>
      <Locations
        professionalId={professionalId}
        initialLocations={locations}
        rules={rules}
        accountRepasse={settings?.repasse_percent ?? 0}
        salonShare={salonShare}
        profileAddress={{ address: professional?.address ?? null, city: professional?.city ?? null, state: professional?.state ?? null }}
      />
      <ExtraDays
        locations={locations}
        key={openDate ?? 'sem-data'}
        professionalId={professionalId}
        initialExtraDays={extraDays}
        rules={rules}
        openDate={openDate}
      />
    </AvailabilityEditor>
  );
}
