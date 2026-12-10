import { requireProfessional } from '@/lib/auth/session';
import { dbService } from '@/lib/supabase/db';
import { SettingsForm } from '@/components/dashboard/SettingsForm';
import { SalonSettingsCard } from '@/components/salon/SalonSettingsCard';
import { managedSalonId } from '@/lib/salon/access';

export const metadata = {
  title: 'Configurações | Lume',
};

interface PageProps {
  // ?google=success|error|cancelado|conta_diferente|nao_configurado — vem do
  // retorno do OAuth (/api/google/callback).
  searchParams: Promise<{ google?: string }>;
}

export default async function DashboardSettingsPage({ searchParams }: PageProps) {
  const session = await requireProfessional();
  const { google: googleStatus } = await searchParams;
  const professionalId = session.professional_id!;

  const [professional, settings, googleConnection] = await Promise.all([
    dbService.getProfessionalById(professionalId),
    dbService.getSettingsByProfessional(professionalId),
    dbService.getGoogleCalendarConnection(professionalId),
  ]);

  if (!professional) {
    return (
      <div className="bg-white border border-[var(--color-line)] rounded-3xl p-8 text-center max-w-md mx-auto my-12">
        <p className="text-caption text-n-500">Erro ao carregar dados do profissional.</p>
      </div>
    );
  }

  // O cartão do salão é da PRÓPRIA profissional: some quando a dona está com
  // o painel dela aberto e na sessão de suporte do admin.
  const ownView = !session.acting && !session.impersonated_by;
  const salon = ownView && professional.salon_id ? await dbService.getSalonById(professional.salon_id).catch(() => null) : null;
  const isManager = ownView && !!(await managedSalonId(session));

  return (
    <>
      <SettingsForm
        professional={professional}
        settings={settings}
        googleConnection={googleConnection}
        googleStatus={googleStatus ?? null}
      />
      {ownView && (
        <SalonSettingsCard
          salonName={salon?.name ?? null}
          isManager={isManager}
          sharePercent={professional.salon_share_percent ?? null}
        />
      )}
    </>
  );
}
