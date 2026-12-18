import { requireProfessional } from '@/lib/auth/session';
import { dbService } from '@/lib/supabase/db';
import { DashboardOverview } from '@/components/dashboard/DashboardOverview';
import { TasksWidget } from '@/components/dashboard/TasksWidget';
import { PushNotificationBanner } from '@/components/dashboard/PushNotificationBanner';
import { receptionFlags } from '@/lib/appointments/reception-settings';

export const metadata = {
  title: 'Início | Lume Agenda',
  description: 'Acompanhe seus agendamentos de hoje, faturamento acumulado e configurações comerciais.',
};

export default async function DashboardPage() {
  const session = await requireProfessional();
  const professionalId = session.professional_id!;

  const [professional, appointments, services, tasks, productSales, settings] = await Promise.all([
    dbService.getProfessionalById(professionalId),
    dbService.getAppointmentsByProfessional(professionalId),
    dbService.getServicesByProfessional(professionalId),
    dbService.getTasksByProfessional(professionalId),
    dbService.getProductSalesByProfessional(professionalId).catch(() => []),
    // Recepção (opcional): a lista de hoje mostra "Cliente confirmou" e "Chegou".
    dbService.getSettingsByProfessional(professionalId).catch(() => null),
  ]);

  return (
    <div className="space-y-4 lg:space-y-6">
      <DashboardOverview
        professionalName={session.name}
        brandName={professional?.brand_name || session.name}
        slug={professional?.slug || ''}
        appointments={appointments}
        services={services}
        productSales={productSales}
        receptionEnabled={receptionFlags(settings).marks}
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
