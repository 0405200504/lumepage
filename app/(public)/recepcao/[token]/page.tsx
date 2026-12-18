import React from 'react';
import {
  DESK_DAYS_AHEAD, DESK_DAYS_BACK, addDaysISO, deskDay, deskServices, deskWorksOn, resolveDeskAccess, saoPauloClock,
} from '@/lib/reception/desk';
import { ReceptionDesk, ReceptionDeskClosed } from '@/components/reception/ReceptionDesk';

/**
 * /recepcao/<token> — a tela só da recepção.
 *
 * Abre pelo link que a profissional copia em Configurações → Recepção, sem
 * login. Mostra a agenda de um dia e deixa marcar a chegada, a confirmação,
 * agendar, remarcar e cancelar. Valores, financeiro e o resto da conta não
 * passam por aqui: os dados saem de lib/reception/desk.ts, campo por campo.
 *
 * O link é conferido aqui e de novo em cada ação (app/actions/reception-desk.ts):
 * desligar o acesso ou trocar o link vale na hora, com a tela aberta ou não.
 */

// Cada abertura lê a agenda de novo e confere se o link ainda vale.
export const dynamic = 'force-dynamic';

// Título genérico e fora dos buscadores. Sem "referrer": o endereço desta
// página É a chave de acesso e não pode seguir para outro site num clique.
export const metadata = {
  title: 'Recepção',
  description: 'Agenda do dia.',
  robots: { index: false, follow: false },
  referrer: 'no-referrer' as const,
};

interface PageProps {
  params: Promise<{ token: string }>;
}

const DEFAULT_CANCEL_MESSAGE =
  'Oi, {nome}! Seu agendamento de {servico} no dia {data} às {horario} precisou ser cancelado. Motivo: {motivo}.';

export default async function ReceptionDeskPage({ params }: PageProps) {
  const { token } = await params;
  const access = await resolveDeskAccess(token);
  if (!access.ok) return <ReceptionDeskClosed invalid={access.reason === 'invalid'} />;

  const { professionalId, professional, settings } = access;
  const { todayISO } = saoPauloClock();
  const [appointments, services, worksOn] = await Promise.all([
    deskDay(professionalId, todayISO),
    deskServices(professionalId),
    deskWorksOn(professionalId, todayISO),
  ]);

  return (
    <ReceptionDesk
      token={token}
      brandName={professional.brand_name || professional.name || 'Agenda'}
      photo={professional.profile_image_url ?? null}
      today={todayISO}
      minDate={addDaysISO(todayISO, -DESK_DAYS_BACK)}
      maxDate={addDaysISO(todayISO, DESK_DAYS_AHEAD)}
      initialAppointments={appointments}
      initialWorksOn={worksOn}
      services={services}
      cancelTemplate={settings.whatsapp_cancel_message || DEFAULT_CANCEL_MESSAGE}
    />
  );
}
