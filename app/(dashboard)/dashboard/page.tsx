import type { ComponentProps } from 'react';
import { requireProfessional } from '@/lib/auth/session';
import { dbService } from '@/lib/supabase/db';
import { DashboardOverview } from '@/components/dashboard/DashboardOverview';
import { TasksWidget } from '@/components/dashboard/TasksWidget';
import { PushNotificationBanner } from '@/components/dashboard/PushNotificationBanner';
import { FirstSteps } from '@/components/onboarding/FirstSteps';
import { hoursConfirmed } from '@/lib/onboarding/hours';
import { isNewAccount } from '@/lib/onboarding/first-steps';
import { canAccess } from '@/lib/subscription/entitlements';
import { uazapiAdminConfigured } from '@/lib/uazapi';
import { isDemo } from '@/lib/demo';

export const metadata = {
  title: 'Início | Lume Agenda',
  description: 'Acompanhe seus agendamentos de hoje, faturamento acumulado e configurações comerciais.',
};

/** A lista de Primeiros passos é para quem está chegando, não para quem já usa. */
const FIRST_STEPS_DAYS = 30;

export default async function DashboardPage() {
  const session = await requireProfessional();
  const professionalId = session.professional_id!;

  const [professional, appointments, services, tasks] = await Promise.all([
    dbService.getProfessionalById(professionalId),
    dbService.getAppointmentsByProfessional(professionalId),
    dbService.getServicesByProfessional(professionalId),
    dbService.getTasksByProfessional(professionalId),
  ]);

  const contaNova = isNewAccount(professional?.created_at, FIRST_STEPS_DAYS);
  const showFirstSteps = !!professional && !isDemo(professionalId) && (contaNova || services.length === 0);

  let firstSteps: ComponentProps<typeof FirstSteps> | null = null;
  if (showFirstSteps && professional) {
    const [rules, waSettings, site] = await Promise.all([
      dbService.getAvailabilityRulesByProfessional(professionalId).catch(() => []),
      dbService.getWhatsAppSettings(professionalId).catch(() => null),
      dbService.getProfessionalSite(professionalId).catch(() => null),
    ]);
    const hasInstance = !!(waSettings?.uazapi_url && waSettings?.uazapi_token);
    firstSteps = {
      professionalId,
      slug: professional.slug,
      servicesCount: services.length,
      hoursSet: hoursConfirmed(rules),
      whatsapp: !canAccess(professional, 'whatsappBot')
        ? 'unavailable'
        : hasInstance ? 'check' : uazapiAdminConfigured() ? 'none' : 'unavailable',
      sitePublished: site?.status === 'published',
      siteExists: !!site,
      appointmentsCount: appointments.length,
    };
  }

  return (
    <div className="space-y-4 lg:space-y-6">
      {firstSteps && <FirstSteps {...firstSteps} />}

      <DashboardOverview
        professionalName={session.name}
        brandName={professional?.brand_name || session.name}
        slug={professional?.slug || ''}
        appointments={appointments}
        services={services}
      />

      {/* No celular, Tarefas tem destino próprio (menu "Mais" → Tarefas e notas). */}
      <div className="hidden lg:block">
        <TasksWidget professionalId={professionalId} initialTasks={tasks} />
      </div>

      {/* Flutua: não empurra o conteúdo acima. O botão da Ana fica na casca
          (components/ai/AIAgentChat), em todas as telas. */}
      <PushNotificationBanner />
    </div>
  );
}
