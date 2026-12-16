import React from 'react';
import { requireProfessional } from '@/lib/auth/session';
import { dbService } from '@/lib/supabase/db';
import { AppointmentsList } from '@/components/dashboard/AppointmentsList';
import { presenceLinksFor } from '@/lib/appointments/presence-token';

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

  const [appointments, settings, services, clients, products, productSales] = await Promise.all([
    dbService.getAppointmentsByProfessional(professionalId),
    dbService.getSettingsByProfessional(professionalId),
    dbService.getServicesByProfessional(professionalId),
    dbService.getClientsByProfessional(professionalId),
    // A comanda: catálogo para vender ao finalizar e o que já saiu em cada atendimento.
    dbService.getProductsByProfessional(professionalId).catch(() => []),
    dbService.getProductSalesByProfessional(professionalId).catch(() => []),
  ]);

  // Recepção ligada: o lembrete de cada horário leva o link para o cliente confirmar.
  const presenceLinks = settings?.reception_enabled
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
    />
  );
}
