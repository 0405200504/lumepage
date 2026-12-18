import { requireProfessional } from '@/lib/auth/session';
import { dbService } from '@/lib/supabase/db';
import { WhatsAppPanel } from '@/components/dashboard/WhatsAppPanel';
import { uazapiAdminConfigured } from '@/lib/uazapi';
import { presenceAskMode, presenceAskReschedule } from '@/lib/appointments/reception-settings';

export const metadata = {
  title: 'Mensagens automáticas | Lume',
  description: 'Conecte seu número e escolha as mensagens que o Lume envia sozinho.',
};

export default async function WhatsAppPage() {
  const session = await requireProfessional();
  const professionalId = session.professional_id!;


  let waSettings = null;
  try {
    waSettings = await dbService.getWhatsAppSettings(professionalId);
  } catch {
    // tabela ainda não existe — continua com null
  }

  // O pedido de confirmação de presença vai dentro do lembrete do dia anterior,
  // por isso é ajustado nesta tela — mas as chaves dele ficam em `settings`.
  const [settings, professional] = await Promise.all([
    dbService.getSettingsByProfessional(professionalId).catch(() => null),
    dbService.getProfessionalById(professionalId).catch(() => null),
  ]);

  return (
    <WhatsAppPanel
      initialSettings={waSettings}
      canAutoProvision={uazapiAdminConfigured()}
      initialPresence={{ mode: presenceAskMode(settings), reschedule: presenceAskReschedule(settings) }}
      professionalName={professional?.name ?? null}
    />
  );
}
