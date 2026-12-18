import React from 'react';
import { requireProfessional } from '@/lib/auth/session';
import { dbService } from '@/lib/supabase/db';
import { AgendaCalendar } from '@/components/dashboard/AgendaCalendar';
import { presenceLinksFor } from '@/lib/appointments/presence-token';
import { receptionFlags } from '@/lib/appointments/reception-settings';

/** Hoje em São Paulo — o servidor roda em UTC. */
const todayInSaoPaulo = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());

export const metadata = {
  title: 'Agenda | Lume',
  description: 'Visualize seus agendamentos por ano, mês e semana, com feriados nacionais em destaque.'
};

// ?data=YYYY-MM-DD abre a agenda nesse dia (a assistente de voz usa isso).
export default async function AgendaPage({ searchParams }: { searchParams: Promise<{ data?: string }> }) {
  const { data } = await searchParams;
  const initialDate = data && /^\d{4}-\d{2}-\d{2}$/.test(data) ? data : undefined;
  const session = await requireProfessional();
  const professionalId = session.professional_id!;

  const [appointments, settings, timeBlocks, tasks, services, clients, availabilityRules, extraDays, locations, products, productSales] = await Promise.all([
    dbService.getAppointmentsByProfessional(professionalId),
    dbService.getSettingsByProfessional(professionalId),
    dbService.getTimeBlocksByProfessional(professionalId),
    dbService.getTasksByProfessional(professionalId),
    dbService.getServicesByProfessional(professionalId),
    dbService.getClientsByProfessional(professionalId).catch(() => []),
    dbService.getAvailabilityRulesByProfessional(professionalId).catch(() => []),
    dbService.getExtraDaysByProfessional(professionalId).catch(() => []),
    dbService.getLocationsByProfessional(professionalId).catch(() => []),
    // A comanda: ao finalizar, a janela pergunta se a cliente vai levar algum produto…
    dbService.getProductsByProfessional(professionalId).catch(() => []),
    // …e a ficha do horário (e a visão Lista) mostra o que já saiu em cada atendimento.
    dbService.getProductSalesByProfessional(professionalId).catch(() => []),
  ]);

  // Duas chaves opcionais (lib/appointments/reception-settings.ts): o pedido de
  // confirmação no lembrete — que traz o rótulo "Cliente confirmou" e o link no
  // "Enviar lembrete" — e o botão "Chegou".
  const reception = receptionFlags(settings);
  const receptionEnabled = reception.marks;
  const presenceLinks = reception.ask ? presenceLinksFor(appointments, todayInSaoPaulo()) : undefined;

  return (
    <AgendaCalendar
      key={initialDate ?? 'hoje'}
      initialDate={initialDate}
      appointments={appointments}
      timeBlocks={timeBlocks}
      settings={settings}
      professionalId={professionalId}
      initialTasks={tasks}
      services={services}
      clients={clients}
      availabilityRules={availabilityRules}
      extraDays={extraDays}
      locations={locations}
      products={products}
      productSales={productSales}
      receptionEnabled={receptionEnabled}
      arrivalEnabled={reception.arrival}
      presenceLinks={presenceLinks}
    />
  );
}
