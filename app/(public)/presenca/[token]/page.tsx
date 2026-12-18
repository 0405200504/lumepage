import React from 'react';
import { CalendarX2 } from 'lucide-react';
import { dbService } from '@/lib/supabase/db';
import { bookingPageUrl, readPresenceToken } from '@/lib/appointments/presence-token';
import { presenceStateOf, rescheduleStateOf } from '@/lib/appointments/reception';
import { resolveAppointmentServices, formatServiceNames } from '@/lib/appointments/services';
import { isMultiPlace, placeForMessage, placeOfAppointment } from '@/lib/locations/places';
import { buildWhatsappLink, formatDateBR } from '@/lib/whatsapp';
import { PresenceCard, type PresenceView } from '@/components/booking/PresenceCard';

/**
 * /presenca/<token> — o link que vai no lembrete (recepção ligada).
 *
 * Abrir a página NÃO confirma nem cancela nada: o WhatsApp e os antivírus
 * abrem links sozinhos para montar a prévia. Tudo acontece no toque de um
 * botão (app/actions/reception.ts → confirmPresenceAction e, para quem deixa
 * reagendar pelo lembrete, requestRescheduleAction).
 */

// Cada abertura lê o agendamento de novo: ele pode ter sido remarcado ou cancelado.
export const dynamic = 'force-dynamic';

// Título genérico de propósito: é o que aparece na prévia do link no WhatsApp.
export const metadata = {
  title: 'Confirme sua presença',
  description: 'Toque para confirmar o seu horário.',
  robots: { index: false, follow: false },
};

interface PageProps {
  params: Promise<{ token: string }>;
}

/** Hoje em São Paulo — o servidor roda em UTC. */
const todayInSaoPaulo = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());

/** "terça-feira, 22 de dezembro" — escrito aqui para não depender do relógio do aparelho. */
const dateLong = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString('pt-BR', {
    weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC',
  });

function InvalidLink() {
  return (
    <div className="min-h-dvh bg-bg flex flex-col items-center justify-center p-4">
      <div className="card max-w-md w-full p-8 text-center flex flex-col items-center">
        <span className="grid h-16 w-16 place-items-center rounded-full bg-surface-2 text-muted">
          <CalendarX2 className="h-8 w-8" strokeWidth={1.75} aria-hidden />
        </span>
        <h1 className="mt-5 text-h3 text-heading">Link não encontrado</h1>
        <p className="mt-2 text-body-sm text-muted">
          Este link de confirmação não existe ou foi copiado pela metade. Abra de novo pela mensagem que você recebeu.
        </p>
      </div>
    </div>
  );
}

export default async function PresencePage({ params }: PageProps) {
  const { token } = await params;
  const appointmentId = readPresenceToken(token);
  const appt = appointmentId
    ? await dbService.getAppointmentById(appointmentId).catch(() => null)
    : null;
  if (!appt) return <InvalidLink />;

  const professionalId = appt.professional_id;
  const [professional, settings, services, locations] = await Promise.all([
    appt.professional ?? dbService.getProfessionalById(professionalId).catch(() => null),
    dbService.getSettingsByProfessional(professionalId).catch(() => null),
    dbService.getServicesByProfessional(professionalId).catch(() => []),
    dbService.getLocationsByProfessional(professionalId).catch(() => []),
  ]);
  if (!professional) return <InvalidLink />;

  // Onde vai ser: o local do horário (quem atende em vários lugares) ou o endereço do cadastro.
  const [rules, extraDays] = isMultiPlace(locations)
    ? await Promise.all([
        dbService.getAvailabilityRulesByProfessional(professionalId).catch(() => []),
        dbService.getExtraDaysByProfessional(professionalId).catch(() => []),
      ])
    : [[], []];
  const place = placeForMessage(placeOfAppointment(appt, rules, extraDays, locations), professional);

  const servicesLabel = formatServiceNames(resolveAppointmentServices(appt, services)) || appt.service?.name || '';
  const time = appt.start_time.substring(0, 5);
  const brandName = professional.brand_name || professional.name || 'Sua profissional';

  const today = todayInSaoPaulo();
  const view: PresenceView = {
    token,
    // Quem já pediu para reagendar por aqui vê o caminho para a agenda, não um "link sem uso".
    state: rescheduleStateOf(appt, today) === 'requested' ? 'rescheduled' : presenceStateOf(appt, today),
    // A conta deixa reagendar pelo lembrete? (recepção ligada + a opção — migração v62)
    selfReschedule: !!settings?.reception_enabled && settings.reception_reschedule !== false,
    bookingHref: bookingPageUrl(professional.slug) ?? undefined,
    brandName,
    photo: professional.profile_image_url ?? null,
    primaryColor: professional.primary_color ?? null,
    bookingFont: settings?.booking_font ?? null,
    firstName: (appt.client_name || '').trim().split(/\s+/)[0] || '',
    servicesLabel,
    dateLabel: dateLong(appt.date),
    time,
    place: place || undefined,
    rescheduleHref: professional.whatsapp
      ? buildWhatsappLink(
          professional.whatsapp,
          `Oi! Preciso remarcar meu horário${servicesLabel ? ` de ${servicesLabel}` : ''} do dia ${formatDateBR(appt.date)} às ${time}.`,
        )
      : undefined,
  };

  return (
    <div className="min-h-dvh bg-bg">
      <PresenceCard view={view} />
    </div>
  );
}
