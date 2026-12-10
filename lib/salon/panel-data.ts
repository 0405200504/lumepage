import 'server-only';
import { dbService } from '@/lib/supabase/db';
import { appointmentRevenueCents, indexServices, productSaleRevenueCents } from '@/lib/finance';
import { sanitizeRepasse } from '@/lib/repasse';
import type { Professional, Salon } from '@/types/database';

/**
 * Tudo o que o painel do salão mostra, já enxuto para ir ao navegador: nada de
 * telefone de cliente, só o necessário para os números e a agenda do dia.
 *
 * Lê conta por conta (a equipe é pequena) em vez das leituras globais da
 * plataforma que a versão anterior usava — que traziam os dados de TODO mundo
 * e, no Supabase, paravam em 1000 linhas.
 */

export interface SalonMember {
  id: string;
  name: string;
  brandName: string;
  slug: string;
  avatarUrl: string | null;
  status: Professional['status'];
  /** % de cada atendimento que fica com o salão (null = não definido). */
  sharePercent: number | null;
  isManager: boolean;
  isMe: boolean;
  hasLogin: boolean;
  onboardingDone: boolean;
}

export interface SalonAppt {
  id: string;
  pid: string;
  date: string;
  start: string;
  end: string;
  status: string;
  client: string;
  service: string;
  cents: number;
}

export interface SalonSale { pid: string; date: string; cents: number }

export interface SalonInviteView { id: string; name: string; email: string; sharePercent: number | null; createdAt: string }

export interface SalonPanelData {
  salon: Pick<Salon, 'id' | 'name' | 'slug' | 'city'>;
  members: SalonMember[];
  appointments: SalonAppt[];
  sales: SalonSale[];
  invites: SalonInviteView[];
  /** Gerentes sem agenda própria (só administram). */
  otherManagers: { name: string; email: string }[];
}

export async function loadSalonPanel(salonId: string, me: { profileId: string; professionalId: string | null }): Promise<SalonPanelData | null> {
  const salon = await dbService.getSalonById(salonId);
  if (!salon) return null;

  const [team, invites, profiles] = await Promise.all([
    dbService.getProfessionalsBySalon(salonId),
    dbService.getSalonInvites({ salonId }).catch(() => []),
    dbService.getProfiles().catch(() => []),
  ]);
  const salonProfiles = profiles.filter(p => p.salon_id === salonId && p.is_salon_manager);

  const perMember = await Promise.all(team.map(async p => {
    const [appointments, services, sales, profile] = await Promise.all([
      dbService.getAppointmentsByProfessional(p.id).catch(() => []),
      dbService.getServicesByProfessional(p.id).catch(() => []),
      dbService.getProductSalesByProfessional(p.id).catch(() => []),
      dbService.getProfileByProfessionalId(p.id).catch(() => null),
    ]);
    const byId = indexServices(services);
    return {
      member: {
        id: p.id,
        name: p.name,
        brandName: p.brand_name || p.name,
        slug: p.slug,
        avatarUrl: p.profile_image_url ?? p.logo_url ?? null,
        status: p.status,
        sharePercent: p.salon_share_percent == null ? null : sanitizeRepasse(p.salon_share_percent),
        isManager: !!(profile?.is_salon_manager && profile.salon_id === salonId),
        isMe: p.id === me.professionalId,
        hasLogin: !!profile,
        onboardingDone: !!p.onboarding_completed_at,
      } satisfies SalonMember,
      appointments: appointments.map(a => ({
        id: a.id, pid: p.id, date: a.date, start: (a.start_time || '').slice(0, 5), end: (a.end_time || '').slice(0, 5),
        status: a.status, client: a.client_name,
        service: (a.services?.length ? a.services.map(s => s.name).join(' + ') : a.service?.name) || 'Serviço',
        cents: appointmentRevenueCents(a, byId),
      } satisfies SalonAppt)),
      sales: sales.map(s => ({ pid: p.id, date: s.date, cents: productSaleRevenueCents(s) } satisfies SalonSale)),
    };
  }));

  const inviteViews: SalonInviteView[] = [];
  for (const inv of invites) {
    const prof = await dbService.getProfessionalById(inv.professional_id).catch(() => null);
    if (!prof) continue;
    inviteViews.push({ id: inv.id, name: prof.name, email: prof.email, sharePercent: inv.share_percent, createdAt: inv.created_at });
  }

  const members = perMember.map(m => m.member).sort((a, b) =>
    Number(b.isMe) - Number(a.isMe) || Number(b.isManager) - Number(a.isManager) || a.name.localeCompare(b.name));

  return {
    salon: { id: salon.id, name: salon.name, slug: salon.slug ?? null, city: salon.city ?? null },
    members,
    appointments: perMember.flatMap(m => m.appointments),
    sales: perMember.flatMap(m => m.sales),
    invites: inviteViews,
    otherManagers: salonProfiles
      .filter(p => !p.professional_id || !team.some(t => t.id === p.professional_id))
      .filter(p => p.id !== me.profileId || !me.professionalId)
      .map(p => ({ name: p.name, email: p.email })),
  };
}
