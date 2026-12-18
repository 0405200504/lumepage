import React from 'react';
import { requireProfessional } from '@/lib/auth/session';
import { dbService } from '@/lib/supabase/db';
import { AppointmentsList } from '@/components/dashboard/AppointmentsList';
import { presenceLinksFor } from '@/lib/appointments/presence-token';
import { receptionFlags } from '@/lib/appointments/reception-settings';
import { isMultiPlace } from '@/lib/locations/places';

/** Hoje em São Paulo — o servidor roda em UTC. */
const todayInSaoPaulo = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());

export const metadata = {
  title: 'Gerenciar Agendamentos | Lume Agenda Dashboard',
  description: 'Visualize a lista de atendimentos futuros, pendentes, confirmados e finalize ou cancele horários.'
};

export default async function DashboardAppointmentsPage() {
  const session = await requireProfessional();
  const professionalId = session.professional_id!;

  const [appointments, settings, services, clients, products, productSales, locations] = await Promise.all([
    dbService.getAppointmentsByProfessional(professionalId),
    dbService.getSettingsByProfessional(professionalId),
    dbService.getServicesByProfessional(professionalId),
    dbService.getClientsByProfessional(professionalId),
    // A comanda: catálogo para vender ao finalizar e o que já saiu em cada atendimento.
    dbService.getProductsByProfessional(professionalId).catch(() => []),
    dbService.getProductSalesByProfessional(professionalId).catch(() => []),
    dbService.getLocationsByProfessional(professionalId).catch(() => []),
  ]);

  // Quem atende em vários lugares: o local de cada dia decide o preço mostrado
  // ao marcar ou remarcar. Conta de um lugar só não lê nada a mais.
  const [availabilityRules, extraDays] = isMultiPlace(locations)
    ? await Promise.all([
        dbService.getAvailabilityRulesByProfessional(professionalId).catch(() => []),
        dbService.getExtraDaysByProfessional(professionalId).catch(() => []),
      ])
    : [[], []];

  // Lembrete que pede a confirmação de presença: o de cada horário leva o link.
  const presenceLinks = receptionFlags(settings).ask
    ? presenceLinksFor(appointments, todayInSaoPaulo())
    : undefined;

  return (
    <AppointmentsList
      initialAppointments={appointments}
      professionalId={professionalId}
      settings={settings}
      services={services}
      clients={clients}
      products={products}
      productSales={productSales}
      presenceLinks={presenceLinks}
      locations={locations}
      availabilityRules={availabilityRules}
      extraDays={extraDays}
    />
  );
}
