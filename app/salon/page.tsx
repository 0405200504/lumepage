import React from 'react';
import { redirect } from 'next/navigation';
import { requireAuth } from '@/lib/auth/session';
import { managedSalonId } from '@/lib/salon/access';
import { loadSalonPanel } from '@/lib/salon/panel-data';
import { dbService } from '@/lib/supabase/db';
import { appUrl } from '@/lib/mail-templates';
import { SalonPanel } from '@/components/salon/SalonPanel';
import { CreateSalon } from '@/components/salon/CreateSalon';

export const metadata = { title: 'Meu salão | Lume' };

/**
 * /salon — o painel da dona/gerente do salão.
 * Quem atende sozinha e ainda não tem salão vê aqui o convite para montar o
 * dela. Quem é da equipe (sem ser gerente) volta para o próprio painel.
 */
export default async function SalonHomePage() {
  const session = await requireAuth('pro');
  if (session.role === 'super_admin') redirect('/admin');

  const salonId = await managedSalonId(session);
  if (!salonId) {
    const prof = session.professional_id ? await dbService.getProfessionalById(session.professional_id).catch(() => null) : null;
    if (prof && !prof.salon_id && !session.impersonated_by) {
      return <CreateSalon name={session.name} city={prof.city ?? ''} brandName={prof.brand_name || prof.name} />;
    }
    redirect(session.professional_id ? '/dashboard' : '/login');
  }

  const data = await loadSalonPanel(salonId, { profileId: session.profile_id, professionalId: session.professional_id });
  if (!data) redirect(session.professional_id ? '/dashboard' : '/login');

  return (
    <SalonPanel
      data={data}
      managerName={session.name}
      hasOwnAgenda={!!session.professional_id}
      origin={appUrl()}
    />
  );
}
