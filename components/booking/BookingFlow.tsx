'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Professional, Service, Setting } from '@/types/database';
import { ArrowLeft, Check, ChevronLeft, ChevronRight, MapPin, MessageCircle, X } from 'lucide-react';
import { getSlotsForServicesAction, createAppointmentAction, getDaysAvailabilityAction } from '@/app/actions/booking';
import { addToWaitlistAction } from '@/app/actions/waitlist';
import { sumDurationMinutes, formatServiceNames } from '@/lib/appointments/services';
import { priceAt, priceSpread, sumPriceAt, totalSpread } from '@/lib/locations/prices';
import { bookingColorVars } from '@/lib/booking/color';
import { bookingFontVars, getBookingFont } from '@/lib/booking/fonts';
import { useToast } from '../ui/Toast';
import { Field } from '../ui/Field';
import { Modal } from '../ui/Modal';
import { Portal } from '../ui/Portal';
import TurnstileWidget, { turnstileConfigured } from './TurnstileWidget';
import type { PublicPlace } from '@/lib/locations/places';

const PAYMENT_METHODS = ['PIX', 'Dinheiro', 'Cartão de crédito', 'Cartão de débito', 'Não sei ainda'];

/** 1 = serviços, 2 = dia e horário, 3 = dados, 4 = revisão, 5 = pronto. */
const STEPS = [
  { title: 'Escolha os serviços', hint: 'Você pode marcar mais de um para o mesmo horário.' },
  { title: 'Escolha o dia e o horário', hint: '' },
  { title: 'Seus dados', hint: 'Para confirmar o horário e falar com você pelo WhatsApp.' },
  { title: 'Confira e confirme', hint: '' },
] as const;

const WEEKDAYS = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'];
const WEEKDAYS_FULL = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];

/* Botões da tela. Mesma geometria do <Button> do produto (pílula), mas lendo
   os papéis da cor — `accent` e `on-accent` —, porque aqui a cor é a da
   profissional e pode ser clara, com texto escuro por cima. */
const PILL =
  'inline-flex items-center justify-center gap-2 h-12 rounded-full text-body-sm font-semibold tracking-[-0.01em] select-none transition-ui active:scale-[0.97] disabled:opacity-45 disabled:pointer-events-none cursor-pointer';
const PILL_PRIMARY = `${PILL} px-6 bg-accent text-on-accent shadow-[var(--shadow-wine)] hover:bg-accent-hover`;
const PILL_SECONDARY = `${PILL} px-5 bg-surface text-heading ring-1 ring-inset ring-line-strong/70 hover:bg-n-25`;
const PILL_GHOST = `${PILL} px-4 text-muted hover:bg-surface-2 hover:text-heading`;
const DISC =
  'grid h-11 w-11 sm:h-9 sm:w-9 shrink-0 place-items-center rounded-full bg-surface-2 text-ink transition-ui hover:bg-surface-3 disabled:opacity-40 disabled:pointer-events-none cursor-pointer';

const formatPrice = (cents: number) =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(cents / 100);

const formatDuration = (minutes: number) => {
  if (minutes < 60) return `${minutes} min`;
  const rest = minutes % 60;
  return `${Math.floor(minutes / 60)}h${rest ? ` ${rest}` : ''}`;
};

const asDate = (dateStr: string) => new Date(`${dateStr}T12:00:00`);
const dateLong = (dateStr: string) =>
  asDate(dateStr).toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });
const hhmm = (time: string) => time.substring(0, 5);

interface BookingFlowProps {
  professional: Professional;
  services: Service[];
  settings: Setting | null;
  /** Locais de atendimento (quem atende em vários lugares). Com dois ou mais, a
   *  cliente escolhe onde antes do dia, e o calendário mostra só os dias dali. */
  places?: PublicPlace[];
  /** Dentro do popup da Minha Página ou do widget: sem a coluna do tecido, com o cabeçalho compacto. */
  isEmbed?: boolean;
  onSuccessClose?: () => void;
  /** Mostra o "fechar" sobre o cabeçalho (popup). */
  onClose?: () => void;
  onAnalyticsEvent?: (eventName: string, data?: any) => void;
  /** Serviços já marcados ao abrir (ex.: a cliente clicou em "Agendar" num
   *  serviço específico na página pública). Opcional — sem isto o fluxo abre
   *  exatamente como sempre abriu, na etapa 1 com nada selecionado. */
  initialServiceIds?: string[];
}

export const BookingFlow: React.FC<BookingFlowProps> = ({
  professional,
  services,
  settings,
  places = [],
  isEmbed = false,
  onSuccessClose,
  onClose,
  onAnalyticsEvent,
  initialServiceIds
}) => {
  const { success, error } = useToast();

  const [step, setStep] = useState(1);

  // Seleções (multi-serviço)
  const [selectedServices, setSelectedServices] = useState<Service[]>(
    () => (initialServiceIds?.length ? services.filter(s => initialServiceIds.includes(s.id)) : []),
  );
  const selectedService = selectedServices[0] || null; // serviço primário (compatibilidade de exibição)
  const servicesLabel = formatServiceNames(selectedServices);
  const totalDuration = sumDurationMinutes(selectedServices);
  const [selectedDate, setSelectedDate] = useState<string>('');
  const [selectedTime, setSelectedTime] = useState<string>('');
  /** Mês aberto no calendário quando a cliente navega; vazio = acompanha o dia escolhido. */
  const [viewMonth, setViewMonth] = useState<string>('');

  // Formulário do Cliente
  const [clientName, setClientName] = useState('');
  const [clientWhatsapp, setClientWhatsapp] = useState('');
  const [clientEmail, setClientEmail] = useState('');
  const [clientBirthday, setClientBirthday] = useState('');
  const [notes, setNotes] = useState('');

  // Estado de Slots e Carregamento
  const [slots, setSlots] = useState<{ time: string; isAvailable: boolean }[]>([]);
  const [isLoadingSlots, setIsLoadingSlots] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  // Forma de pagamento
  const [paymentMethod, setPaymentMethod] = useState('');

  // Captcha (Turnstile) — só relevante quando configurado (NEXT_PUBLIC_TURNSTILE_SITE_KEY)
  const [captchaToken, setCaptchaToken] = useState('');

  // Lista de espera (cliente)
  const [showWaitlist, setShowWaitlist] = useState(false);
  const [waitlistSent, setWaitlistSent] = useState(false);
  const [wlBusy, setWlBusy] = useState(false);
  const [wlName, setWlName] = useState('');
  const [wlPhone, setWlPhone] = useState('');
  const [wlPeriod, setWlPeriod] = useState('');
  const [wlPref, setWlPref] = useState('');
  const [wlNotes, setWlNotes] = useState('');

  const openWaitlist = () => {
    setWlName(clientName || '');
    setWlPhone(clientWhatsapp || '');
    setWlPeriod(selectedDate ? asDate(selectedDate).toLocaleDateString('pt-BR') : '');
    setWlPref(''); setWlNotes(''); setWaitlistSent(false);
    setShowWaitlist(true);
  };

  const submitWaitlist = async (e: React.FormEvent) => {
    e.preventDefault();
    setWlBusy(true);
    try {
      const res = await addToWaitlistAction({
        professionalId: professional.id,
        clientName: wlName,
        clientWhatsapp: wlPhone,
        serviceId: selectedService?.id,
        desiredDate: selectedDate || undefined,
        desiredPeriod: wlPeriod || undefined,
        timePreference: wlPref || undefined,
        notes: wlNotes || undefined,
      });
      if (res.success) {
        setWaitlistSent(true);
        success('Tudo certo!', 'Você entrou na lista de espera. Avisaremos se abrir um horário.');
      } else {
        error('Ops', res.error || 'Não foi possível entrar na lista.');
      }
    } catch {
      error('Erro', 'Falha ao entrar na lista de espera.');
    } finally {
      setWlBusy(false);
    }
  };

  // A cor e a letra da profissional: variáveis que recolorem tudo o que está
  // dentro da casca (ver lib/booking/color.ts e lib/booking/fonts.ts).
  const font = getBookingFont(settings?.booking_font);
  const theme = useMemo(
    () => ({ ...bookingColorVars(professional.primary_color), ...bookingFontVars(settings?.booking_font) }) as React.CSSProperties,
    [professional.primary_color, settings?.booking_font],
  );

  // Dias que a cliente pode escolher (de hoje até a antecedência máxima)
  const [availableDays, setAvailableDays] = useState<{ dateStr: string }[]>([]);

  // Vários locais: a cliente escolhe onde antes do dia. Com um só, nada muda.
  const multiPlace = places.length >= 2;
  const [placeId, setPlaceId] = useState('');
  const selectedPlace = multiPlace ? places.find(p => p.id === placeId) ?? null : null;

  // Preço por local: quem atende em vários lugares pode cobrar diferente em
  // cada um. Com o local escolhido, vale o preço de lá; antes disso, o menor
  // entre os locais, dito como "a partir de". Conta de um lugar só: o preço de sempre.
  const placeIds = useMemo(() => (multiPlace ? places.map(p => p.id) : []), [multiPlace, places]);
  const priceOf = (s: Service) => (selectedPlace ? priceAt(s, selectedPlace.id) : priceSpread(s, placeIds).min);
  const priceVaries = (s: Service) => !selectedPlace && priceSpread(s, placeIds).varies;
  const totalRange = totalSpread(selectedServices, placeIds);
  const totalCents = selectedPlace ? sumPriceAt(selectedServices, selectedPlace.id) : totalRange.min;
  /** O total ainda depende do local que ela vai escolher. */
  const totalFrom = !selectedPlace && totalRange.varies;
  /** Algum serviço da lista custa diferente conforme o local (para o aviso da etapa 1). */
  const listVaries = useMemo(() => services.some(s => priceSpread(s, placeIds).varies), [services, placeIds]);
  const totalLabel = `${totalFrom ? 'a partir de ' : ''}${formatPrice(totalCents)}`;

  // Disparar evento de abertura do fluxo
  useEffect(() => {
    if (onAnalyticsEvent) {
      onAnalyticsEvent('booking_modal_opened', { professional_slug: professional.slug });
    }
  }, [professional.slug, onAnalyticsEvent]);

  useEffect(() => {
    const days = [];
    // Respeita a antecedência máxima configurada pela profissional. Teto de
    // segurança de 365 dias para não gerar uma lista infinita por engano.
    const maxDays = Math.min(settings?.max_days_ahead || 30, 365);
    const today = new Date();

    for (let i = 0; i < maxDays; i++) {
      const current = new Date();
      current.setDate(today.getDate() + i);

      const year = current.getFullYear();
      const month = (current.getMonth() + 1).toString().padStart(2, '0');
      const day = current.getDate().toString().padStart(2, '0');
      days.push({ dateStr: `${year}-${month}-${day}` });
    }
    setAvailableDays(days);
  }, [settings]);

  // Datas SEM horário livre (apagadas no calendário). Recalculado quando muda a
  // seleção de serviços (a duração afeta a disponibilidade) ou a lista de dias.
  const [unavailableDays, setUnavailableDays] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (selectedServices.length === 0 || availableDays.length === 0 || (multiPlace && !placeId)) {
      setUnavailableDays(new Set());
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const res = await getDaysAvailabilityAction(
          professional.id,
          availableDays.map(d => d.dateStr),
          selectedServices.map(s => s.id),
          multiPlace ? placeId : undefined,
        );
        if (cancelled || !res.success || !res.availability) return;
        const closed = new Set<string>();
        for (const [dateStr, hasSlot] of Object.entries(res.availability)) {
          if (!hasSlot) closed.add(dateStr);
        }
        setUnavailableDays(closed);
      } catch { /* silencioso: em erro, nenhum dia é apagado */ }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [availableDays, selectedServices.map(s => s.id).join(','), professional.id, placeId]);

  /** Trocar de local zera o dia: o calendário passa a mostrar só os dias de lá. */
  const handleSelectPlace = (id: string) => {
    if (id === placeId) return;
    setPlaceId(id);
    setSelectedDate('');
    setSelectedTime('');
    setSlots([]);
    setViewMonth('');
    if (onAnalyticsEvent) onAnalyticsEvent('place_selected', { place_id: id });
  };

  // Carregar slots quando mudar de data (usa a soma das durações dos serviços escolhidos)
  useEffect(() => {
    if (selectedServices.length > 0 && selectedDate) {
      const fetchSlots = async () => {
        setIsLoadingSlots(true);
        setSelectedTime('');
        try {
          const res = await getSlotsForServicesAction(professional.id, selectedDate, selectedServices.map(s => s.id));
          if (res.success && res.slots) {
            setSlots(res.slots);
          } else {
            error('Erro', res.error || 'Erro ao carregar horários.');
            setSlots([]);
          }
        } catch (e) {
          error('Erro', 'Não foi possível carregar os horários livres.');
        } finally {
          setIsLoadingSlots(false);
        }
      };
      fetchSlots();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedDate, selectedServices.map(s => s.id).join(','), professional.id]);

  // Ações do fluxo — multi-serviço: alterna a seleção (não avança sozinho)
  const toggleService = (service: Service) => {
    setSelectedServices(prev =>
      prev.some(s => s.id === service.id) ? prev.filter(s => s.id !== service.id) : [...prev, service]
    );
  };

  const continueFromServices = () => {
    if (selectedServices.length === 0) {
      error('Escolha um serviço', 'Selecione ao menos um serviço para continuar.');
      return;
    }
    if (onAnalyticsEvent) {
      onAnalyticsEvent('service_selected', { service_ids: selectedServices.map(s => s.id) });
    }
    setStep(2);
    // Com vários locais o dia só vem depois de escolher onde.
    if (!multiPlace && availableDays.length > 0 && !selectedDate) {
      setSelectedDate(availableDays[0].dateStr);
    }
  };

  // Quando a disponibilidade dos dias carrega: se o dia atualmente selecionado não
  // tem horário (ou nenhum está selecionado), move a seleção para o primeiro dia livre.
  useEffect(() => {
    if (availableDays.length === 0) return;
    if (multiPlace && !placeId) return;
    const currentIsBad = !selectedDate || unavailableDays.has(selectedDate);
    if (!currentIsBad) return;
    const firstFree = availableDays.find(d => !unavailableDays.has(d.dateStr));
    setSelectedDate(firstFree ? firstFree.dateStr : '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unavailableDays, availableDays]);

  const handleSelectDate = (dateStr: string) => {
    setSelectedDate(dateStr);
    setViewMonth('');
    if (onAnalyticsEvent) {
      onAnalyticsEvent('date_selected', { date: dateStr });
    }
  };

  const handleSelectTime = (time: string) => {
    setSelectedTime(time);
    if (onAnalyticsEvent) {
      onAnalyticsEvent('time_selected', { time });
    }
  };

  const continueFromSchedule = () => {
    if (!selectedDate || !selectedTime) {
      error('Escolha um horário', 'Toque em um dia e em um horário livre para continuar.');
      return;
    }
    setStep(3);
  };

  const handleClientDetailsSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!clientName || !clientWhatsapp) {
      error('Preencha os dados', 'Nome e WhatsApp são obrigatórios.');
      return;
    }
    // Validar WhatsApp básico (apenas dígitos, mínimo de 10)
    const rawWhatsapp = clientWhatsapp.replace(/\D/g, '');
    if (rawWhatsapp.length < 10) {
      error('WhatsApp inválido', 'Informe o WhatsApp com o DDD.');
      return;
    }

    if (onAnalyticsEvent) {
      onAnalyticsEvent('booking_submitted', { name: clientName, email: clientEmail });
    }
    setStep(4);
  };

  // Confirmar e criar agendamento no Supabase
  const handleConfirmBooking = async () => {
    // Se o captcha está ativo mas ainda não foi resolvido, não deixa enviar.
    if (turnstileConfigured && !captchaToken) {
      setSubmitError('Aguarde a verificação de segurança terminar e tente de novo.');
      return;
    }
    setIsSubmitting(true);
    setSubmitError(null);
    try {
      const res = await createAppointmentAction({
        professionalId: professional.id,
        serviceId: selectedServices[0].id,
        serviceIds: selectedServices.map(s => s.id),
        clientName,
        clientWhatsapp,
        clientEmail: clientEmail || undefined,
        clientBirthday: clientBirthday || undefined,
        date: selectedDate,
        startTime: selectedTime,
        notes: notes || undefined,
        paymentMethod: paymentMethod || undefined,
        captchaToken: captchaToken || undefined,
        ...(selectedPlace ? { locationId: selectedPlace.id } : {}),
      });

      if (res.success && res.appointmentId) {
        if (onAnalyticsEvent) {
          onAnalyticsEvent('booking_completed', { appointment_id: res.appointmentId });
        }
        // Avisa o site que incorporou o widget (iframe) que o agendamento foi concluído
        if (typeof window !== 'undefined' && window.parent !== window) {
          window.parent.postMessage(
            { type: 'lume:booked', appointmentId: res.appointmentId, service: selectedService?.name, date: selectedDate, time: selectedTime },
            '*'
          );
        }
        setStep(5);
      } else {
        setSubmitError(res.error || 'Este horário acabou de ser reservado por outra pessoa.');
        if (onAnalyticsEvent) {
          onAnalyticsEvent('booking_failed', { error: res.error });
        }
      }
    } catch (e: any) {
      setSubmitError('Ocorreu um erro técnico ao confirmar. Tente novamente.');
      if (onAnalyticsEvent) {
        onAnalyticsEvent('booking_failed', { error: e.message });
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  // Link do WhatsApp na tela de sucesso
  const getWhatsAppLink = () => {
    if (!selectedService || !selectedDate || !selectedTime) return '#';
    const formattedDate = asDate(selectedDate).toLocaleDateString('pt-BR');
    const where = selectedPlace ? ` em ${selectedPlace.name}` : '';
    const message = `Oi, ${professional.name}! Acabei de solicitar um agendamento de ${servicesLabel} para o dia ${formattedDate} às ${hhmm(selectedTime)}${where} pelo Lume Agenda.`;
    const cleanPhone = professional.whatsapp.replace(/\D/g, '') || '';
    return `https://wa.me/55${cleanPhone}?text=${encodeURIComponent(message)}`;
  };

  // ── Calendário ───────────────────────────────────────────────────────────
  const dayKeys = useMemo(() => new Set(availableDays.map(d => d.dateStr)), [availableDays]);
  const months = useMemo(() => Array.from(new Set(availableDays.map(d => d.dateStr.slice(0, 7)))), [availableDays]);
  const month = viewMonth || selectedDate.slice(0, 7) || months[0] || '';
  const monthIndex = months.indexOf(month);
  const today = availableDays[0]?.dateStr;

  const monthCells = useMemo(() => {
    if (!month) return [];
    const [y, m] = month.split('-').map(Number);
    const lead = new Date(y, m - 1, 1).getDay();
    const count = new Date(y, m, 0).getDate();
    const cells: (string | null)[] = Array.from({ length: lead }, () => null);
    for (let d = 1; d <= count; d++) cells.push(`${month}-${String(d).padStart(2, '0')}`);
    return cells;
  }, [month]);

  const monthLabel = useMemo(() => {
    if (!month) return '';
    const [y, m] = month.split('-').map(Number);
    const raw = new Date(y, m - 1, 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
    return raw.charAt(0).toUpperCase() + raw.slice(1);
  }, [month]);

  // Só os horários livres aparecem: o ocupado não ajuda a cliente a escolher.
  const freeSlots = slots.filter(s => s.isAvailable);
  const slotGroups = [
    { label: 'Manhã', items: freeSlots.filter(s => s.time < '12:00') },
    { label: 'Tarde', items: freeSlots.filter(s => s.time >= '12:00' && s.time < '18:00') },
    { label: 'Noite', items: freeSlots.filter(s => s.time >= '18:00') },
  ].filter(g => g.items.length > 0);
  const hasFreeSlot = freeSlots.length > 0;

  // ── Casca ────────────────────────────────────────────────────────────────
  const page = !isEmbed;
  const done = step === 5;
  const showPrice = !!settings?.show_price_public;
  const photo = professional.logo_url || professional.profile_image_url;
  const bio = professional.public_bio || professional.description;
  const place = multiPlace
    ? places.map(p => p.name).join(' · ')
    : [professional.address, [professional.city, professional.state].filter(Boolean).join(' - ')].filter(Boolean).join(' · ');
  /** No celular o tecido encolhe depois da primeira etapa: o assunto passa a ser a escolha. */
  const compact = isEmbed || step > 1;

  // A cada troca de etapa, o topo do cartão volta para a vista (a lista de
  // serviços pode ter deixado a cliente lá embaixo).
  const cardRef = useRef<HTMLElement>(null);
  const firstStep = useRef(true);
  useEffect(() => {
    if (firstStep.current) { firstStep.current = false; return; }
    const el = cardRef.current;
    if (el && el.getBoundingClientRect().top < 0) el.scrollIntoView({ block: 'start' });
  }, [step]);

  const summary = selectedServices.length > 0 && (
    <dl className="mt-4 space-y-4">
      <div>
        <dt className="text-caption opacity-70">{selectedServices.length > 1 ? 'Serviços' : 'Serviço'}</dt>
        <dd className="mt-0.5 text-body-sm font-medium">{servicesLabel}</dd>
      </div>
      {selectedPlace && (
        <div>
          <dt className="text-caption opacity-70">Local</dt>
          <dd className="mt-0.5 text-body-sm font-medium">{selectedPlace.name}</dd>
          {selectedPlace.line && <dd className="text-caption opacity-70">{selectedPlace.line}</dd>}
        </div>
      )}
      {selectedDate && selectedTime && (
        <div>
          <dt className="text-caption opacity-70">Dia e horário</dt>
          <dd className="mt-0.5 text-body-sm font-medium first-letter:uppercase">{dateLong(selectedDate)}, às {hhmm(selectedTime)}</dd>
        </div>
      )}
      <div>
        <dt className="text-caption opacity-70">{showPrice ? 'Total' : 'Duração'}</dt>
        <dd className="bk-title bk-total mt-1.5">
          {showPrice && totalFrom && <span className="block text-caption font-normal opacity-70">a partir de</span>}
          {showPrice ? formatPrice(totalCents) : formatDuration(totalDuration)}
        </dd>
        {showPrice && <dd className="mt-1.5 text-caption opacity-70">{formatDuration(totalDuration)} de atendimento</dd>}
      </div>
    </dl>
  );

  return (
    <div
      className={`booking-root w-full select-none ${page
        ? 'mx-auto max-w-[1080px] px-3 pt-3 pb-3 sm:px-6 sm:pt-6 sm:pb-6 lg:grid lg:grid-cols-[minmax(0,400px)_minmax(0,1fr)] lg:items-start lg:gap-6 lg:px-8 lg:py-10'
        : 'flex min-h-full flex-col bg-surface'}`}
      style={theme}
    >
      {font.href && <link rel="stylesheet" href={font.href} />}

      {/* O tecido: quem é a profissional e, no computador, o resumo do que já foi escolhido. */}
      <header
        className={`surface-cetim ${page
          ? 'rounded-hero shadow-[var(--shadow-md)] lg:sticky lg:top-10 lg:flex lg:min-h-[min(calc(100dvh-5rem),50rem)] lg:flex-col'
          : 'm-3 mb-0 rounded-[1.5rem]'}`}
      >
        <div className={`flex items-center gap-4 ${compact ? 'p-4' : 'p-5'} ${page ? 'sm:p-6 lg:flex-col lg:items-start lg:gap-5 lg:p-8' : ''} ${onClose ? 'pr-14' : ''}`}>
          <div
            className={`bk-glass bk-title grid shrink-0 place-items-center overflow-hidden ${compact ? 'h-11 w-11 rounded-2xl text-body' : 'h-14 w-14 rounded-[1.125rem] text-h3'} ${page ? 'lg:h-16 lg:w-16 lg:rounded-[1.25rem] lg:text-h3' : ''}`}
          >
            {photo ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={photo} alt="" className="h-full w-full object-cover" />
            ) : (
              professional.brand_name.substring(0, 2).toUpperCase()
            )}
          </div>
          <div className="min-w-0">
            <h1 className={`bk-title ${isEmbed ? 'bk-brand-sm' : 'bk-brand lg:text-balance'}`} data-compact={compact || undefined}>{professional.brand_name}</h1>
            {bio && (
              <p className={`mt-1 text-body-sm leading-snug opacity-80 ${compact ? 'hidden' : 'line-clamp-2'} ${page ? 'lg:mt-2.5 lg:line-clamp-none lg:block lg:text-body' : ''}`}>
                {bio}
              </p>
            )}
          </div>
        </div>

        {(professional.instagram || place) && (
          <div className={`flex-wrap items-center gap-x-4 gap-y-2 px-5 pb-5 ${compact ? 'hidden' : 'flex'} ${page ? 'sm:px-6 lg:flex lg:px-8 lg:pb-0' : ''}`}>
            {professional.instagram && (
              <a
                href={`https://instagram.com/${professional.instagram.replace('@', '')}`}
                target="_blank"
                rel="noreferrer"
                className="bk-glass inline-flex h-9 items-center rounded-full px-3.5 text-caption font-semibold transition-ui"
              >
                {professional.instagram.startsWith('@') ? professional.instagram : `@${professional.instagram}`}
              </a>
            )}
            {place && page && (
              <p className="flex min-w-0 items-center gap-1.5 text-caption opacity-80">
                <MapPin className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden />
                <span className="truncate">{place}</span>
              </p>
            )}
          </div>
        )}

        {page && (
          <div className="mt-auto hidden p-8 pt-10 lg:block">
            <div className="mb-6 h-px bg-current opacity-15" aria-hidden />
            <p className="text-caption font-semibold opacity-70">{done ? 'Agendamento realizado' : 'Seu agendamento'}</p>
            {summary || (
              <p className="mt-2 text-body-sm opacity-80">Escolha um serviço e o resumo aparece aqui.</p>
            )}
          </div>
        )}

        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="bk-glass absolute right-3 top-3 grid h-9 w-9 place-items-center rounded-full transition-ui cursor-pointer"
          >
            <X className="h-[18px] w-[18px]" strokeWidth={1.75} />
          </button>
        )}
      </header>

      {/* O cartão das etapas */}
      <main
        ref={cardRef}
        className={`flex min-w-0 scroll-mt-3 flex-col ${page ? 'card mt-3 lg:mt-0' : 'flex-1'}`}
      >
        {!done && (
          <div className={`${page ? 'px-5 pt-5 sm:px-6 sm:pt-6 lg:px-8 lg:pt-8' : 'px-5 pt-5'}`}>
            <div className="flex items-center gap-3">
              {step > 1 && (
                <button type="button" onClick={() => setStep(step - 1)} aria-label="Voltar para a etapa anterior" className={DISC}>
                  <ArrowLeft className="h-[18px] w-[18px]" strokeWidth={1.75} />
                </button>
              )}
              <div className="min-w-0 flex-1">
                <p className="text-caption text-faint">Etapa {step} de {STEPS.length}</p>
                <h2 className="bk-title bk-step text-heading">{STEPS[step - 1].title}</h2>
              </div>
            </div>
            <div className="mt-4 flex gap-1.5" aria-hidden>
              {STEPS.map((s, i) => (
                <span key={s.title} className={`h-1 flex-1 rounded-full transition-ui ${i < step ? 'bg-accent' : 'bg-surface-3'}`} />
              ))}
            </div>
            {STEPS[step - 1].hint && <p className="mt-4 text-body-sm text-muted">{STEPS[step - 1].hint}</p>}
          </div>
        )}

        <div key={step} className={`bk-enter flex-1 ${page ? 'p-5 sm:p-6 lg:px-8 lg:pb-8' : 'p-5'}`}>

          {/* ETAPA 1: serviços */}
          {step === 1 && (
            services.length > 0 ? (
              <>
              {showPrice && listVaries && (
                <p className="mb-3 text-caption text-muted">
                  {selectedPlace
                    ? `Valores para ${selectedPlace.name}.`
                    : 'O valor muda conforme o local do atendimento. Você escolhe onde no próximo passo.'}
                </p>
              )}
              <ul className="space-y-2.5">
                {services.map((service) => {
                  const sel = selectedServices.some(s => s.id === service.id);
                  return (
                    <li key={service.id}>
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={sel}
                        onClick={() => toggleService(service)}
                        className={`flex w-full items-start gap-4 rounded-2xl p-4 text-left transition-ui cursor-pointer ${
                          sel ? 'bg-accent-soft ring-1 ring-inset ring-accent/50' : 'bg-surface-2 hover:bg-surface-3'
                        }`}
                      >
                        {service.image_url && (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={service.image_url} alt="" className="h-14 w-14 shrink-0 rounded-chip object-cover" />
                        )}
                        <span className="min-w-0 flex-1">
                          <span className="flex items-start justify-between gap-3">
                            <span className="text-body font-semibold text-heading">{service.name}</span>
                            <span
                              aria-hidden
                              className={`grid h-6 w-6 shrink-0 place-items-center rounded-full transition-ui ${
                                sel ? 'bg-accent text-on-accent' : 'bg-surface text-transparent ring-1 ring-inset ring-line-strong'
                              }`}
                            >
                              <Check className="h-3.5 w-3.5" strokeWidth={2.5} />
                            </span>
                          </span>
                          {service.description && (
                            <span className="mt-0.5 block pr-9 text-body-sm leading-snug text-muted line-clamp-2">{service.description}</span>
                          )}
                          <span className="mt-2.5 flex items-baseline justify-between gap-3">
                            <span className="text-caption text-faint tabular-nums">{formatDuration(service.duration_minutes)}</span>
                            {showPrice && (
                              <span className="flex items-baseline gap-1.5">
                                {priceVaries(service) && <span className="text-caption text-faint">a partir de</span>}
                                <span className="bk-title bk-price text-heading">{formatPrice(priceOf(service))}</span>
                              </span>
                            )}
                          </span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
              </>
            ) : (
              <div className="well px-5 py-10 text-center">
                <p className="text-body-sm font-semibold text-heading">Nenhum serviço disponível agora</p>
                <p className="mt-1 text-body-sm text-muted">Fale com {professional.brand_name} pelo WhatsApp para marcar.</p>
              </div>
            )
          )}

          {/* ETAPA 2: dia e horário */}
          {step === 2 && selectedService && (
            <div className="space-y-7">
              {multiPlace && (
                <section aria-label="Local">
                  <h3 className="font-sans text-body font-semibold text-heading">Escolha o local</h3>
                  <div className={`mt-3 grid gap-2.5 ${places.length === 2 ? 'sm:grid-cols-2' : ''}`} role="radiogroup" aria-label="Local do atendimento">
                    {places.map(p => {
                      const on = p.id === placeId;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          role="radio"
                          aria-checked={on}
                          onClick={() => handleSelectPlace(p.id)}
                          className={`flex min-w-0 items-start gap-3 rounded-2xl px-4 py-3.5 text-left transition-ui cursor-pointer ${
                            on
                              ? 'bg-accent-soft ring-2 ring-inset ring-accent'
                              : 'bg-surface-2 hover:bg-surface-3'
                          }`}
                        >
                          <span className={`mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-full ${on ? 'bg-accent text-on-accent' : 'bg-surface text-muted'}`}>
                            <MapPin className="h-4 w-4" strokeWidth={1.75} aria-hidden />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block text-body-sm font-semibold text-heading">{p.name}</span>
                            {p.line && <span className="mt-0.5 block text-caption text-muted">{p.line}</span>}
                            {p.daysLabel && <span className="mt-1 block text-caption text-faint first-letter:uppercase">{p.daysLabel}</span>}
                          </span>
                          {/* O total muda conforme o local: cada um mostra o seu. */}
                          {showPrice && totalRange.varies && (
                            <span className="bk-title bk-price shrink-0 text-heading tabular-nums">{formatPrice(sumPriceAt(selectedServices, p.id))}</span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                  {selectedPlace?.note && <p className="mt-2.5 text-caption text-muted">{selectedPlace.note}</p>}
                </section>
              )}

              {(!multiPlace || placeId) && (<>
              <section aria-label="Dia">
                <div className="flex items-center justify-between gap-3">
                  <h3 className="font-sans text-body font-semibold text-heading">{monthLabel}</h3>
                  <div className="flex gap-1.5">
                    <button type="button" className={DISC} aria-label="Mês anterior" disabled={monthIndex <= 0} onClick={() => setViewMonth(months[monthIndex - 1])}>
                      <ChevronLeft className="h-[18px] w-[18px]" strokeWidth={1.75} />
                    </button>
                    <button type="button" className={DISC} aria-label="Próximo mês" disabled={monthIndex < 0 || monthIndex >= months.length - 1} onClick={() => setViewMonth(months[monthIndex + 1])}>
                      <ChevronRight className="h-[18px] w-[18px]" strokeWidth={1.75} />
                    </button>
                  </div>
                </div>

                <div className="mt-3 grid grid-cols-7 gap-y-1 text-center">
                  {WEEKDAYS.map((w, i) => (
                    <span key={i} className="pb-1 text-caption text-faint" title={WEEKDAYS_FULL[i]}>{w}</span>
                  ))}
                  {monthCells.map((dateStr, i) => {
                    if (!dateStr) return <span key={`v${i}`} />;
                    const inRange = dayKeys.has(dateStr);
                    const free = inRange && !unavailableDays.has(dateStr);
                    const isSelected = selectedDate === dateStr;
                    return (
                      <button
                        key={dateStr}
                        type="button"
                        disabled={!free}
                        onClick={() => handleSelectDate(dateStr)}
                        aria-pressed={isSelected}
                        aria-label={`${dateLong(dateStr)}${free ? '' : ', sem horário livre'}`}
                        className={`relative mx-auto grid h-11 w-11 place-items-center rounded-full text-body-sm tabular-nums transition-ui ${
                          isSelected
                            ? 'bg-accent font-semibold text-on-accent'
                            : free
                              ? 'font-medium text-heading hover:bg-surface-2 cursor-pointer'
                              : 'text-disabled'
                        }`}
                      >
                        {Number(dateStr.slice(8))}
                        {dateStr === today && (
                          <span className={`absolute bottom-1.5 h-1 w-1 rounded-full ${isSelected ? 'bg-current' : 'bg-accent'}`} aria-hidden />
                        )}
                      </button>
                    );
                  })}
                </div>

                {unavailableDays.size > 0 && (
                  <p className="mt-3 text-caption text-faint">Os dias apagados não têm horário livre para o que você escolheu.</p>
                )}
              </section>

              <section aria-label="Horário" aria-live="polite">
                <h3 className="font-sans text-body font-semibold text-heading first-letter:uppercase">
                  {selectedDate ? dateLong(selectedDate) : 'Horários'}
                </h3>

                {isLoadingSlots ? (
                  <div className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-4" aria-label="Buscando horários livres">
                    {Array.from({ length: 8 }, (_, i) => <span key={i} className="skeleton h-11 rounded-full" />)}
                  </div>
                ) : hasFreeSlot ? (
                  <div className="mt-3 space-y-4">
                    {slotGroups.map((group) => (
                      <div key={group.label}>
                        <p className="text-caption text-faint">{group.label}</p>
                        <div className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-4">
                          {group.items.map((slot) => {
                            const isSelected = selectedTime === slot.time;
                            return (
                              <button
                                key={slot.time}
                                type="button"
                                onClick={() => handleSelectTime(slot.time)}
                                aria-pressed={isSelected}
                                className={`h-11 rounded-full text-body-sm font-semibold tabular-nums transition-ui cursor-pointer ${
                                  isSelected
                                    ? 'bg-accent text-on-accent shadow-[var(--shadow-wine)]'
                                    : 'bg-surface-2 text-heading hover:bg-surface-3'
                                }`}
                              >
                                {hhmm(slot.time)}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="well mt-3 px-5 py-8 text-center">
                    <p className="text-body-sm font-semibold text-heading">Sem horário livre neste dia</p>
                    <p className="mt-1 text-body-sm text-muted">Escolha outro dia no calendário.</p>
                  </div>
                )}

                <button
                  type="button"
                  onClick={openWaitlist}
                  className="mt-4 inline-flex min-h-11 items-center text-body-sm font-semibold text-accent-link hover:underline cursor-pointer"
                >
                  Não achou um horário? Entre na lista de espera
                </button>
              </section>
              </>)}
            </div>
          )}

          {/* ETAPA 3: dados da cliente */}
          {step === 3 && selectedService && (
            <form id="bk-dados" onSubmit={handleClientDetailsSubmit} className="space-y-5">
              <Field label="Nome completo" required>
                <input
                  type="text"
                  required
                  autoComplete="name"
                  placeholder="Como você se chama"
                  value={clientName}
                  onChange={(e) => setClientName(e.target.value)}
                  className="field-input"
                />
              </Field>

              <Field label="WhatsApp" required hint="Com DDD. É por ele que o horário é confirmado.">
                <input
                  type="tel"
                  required
                  inputMode="tel"
                  autoComplete="tel"
                  placeholder="11 99999-9999"
                  value={clientWhatsapp}
                  onChange={(e) => setClientWhatsapp(e.target.value)}
                  className="field-input"
                />
              </Field>

              <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                <Field label="E-mail (opcional)">
                  <input
                    type="email"
                    autoComplete="email"
                    placeholder="voce@email.com"
                    value={clientEmail}
                    onChange={(e) => setClientEmail(e.target.value)}
                    className="field-input"
                  />
                </Field>
                <Field label="Aniversário (opcional)">
                  <input
                    type="date"
                    value={clientBirthday}
                    onChange={(e) => setClientBirthday(e.target.value)}
                    className="field-input"
                  />
                </Field>
              </div>

              <Field label="Observações (opcional)">
                <textarea
                  rows={2}
                  placeholder="Alergias, pele sensível, alguma preferência"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="field-input"
                />
              </Field>

              <fieldset>
                <legend className="mb-2 block text-caption font-semibold text-n-600">Forma de pagamento (opcional)</legend>
                <div className="flex flex-wrap gap-2">
                  {PAYMENT_METHODS.map(method => {
                    const on = paymentMethod === method;
                    return (
                      <button
                        key={method}
                        type="button"
                        aria-pressed={on}
                        onClick={() => setPaymentMethod(on ? '' : method)}
                        className={`h-11 rounded-full px-4 text-body-sm font-semibold transition-ui cursor-pointer ${
                          on ? 'bg-accent text-on-accent' : 'bg-surface-2 text-ink hover:bg-surface-3'
                        }`}
                      >
                        {method}
                      </button>
                    );
                  })}
                </div>
              </fieldset>
            </form>
          )}

          {/* ETAPA 4: revisão */}
          {step === 4 && selectedService && (
            <div className="space-y-4">
              <dl className="well divide-y divide-line px-5">
                {([
                  ['Profissional', professional.name],
                  [selectedServices.length > 1 ? 'Serviços' : 'Serviço', `${servicesLabel} · ${formatDuration(totalDuration)}`],
                  ...(selectedPlace ? [['Local', [selectedPlace.name, selectedPlace.line].filter(Boolean).join(' · ')]] : []),
                  ['Dia', dateLong(selectedDate)],
                  ['Horário', hhmm(selectedTime)],
                  ['Seu nome', clientName],
                  ['WhatsApp', clientWhatsapp],
                  ...(paymentMethod ? [['Pagamento', paymentMethod]] : []),
                ] as [string, string][]).map(([label, value]) => (
                  <div key={label} className="flex items-baseline justify-between gap-6 py-3.5">
                    <dt className="shrink-0 text-body-sm text-muted">{label}</dt>
                    <dd className="min-w-0 text-right text-body-sm font-semibold text-heading first-letter:uppercase">{value}</dd>
                  </div>
                ))}
                {showPrice && (
                  <div className="flex items-baseline justify-between gap-6 py-4">
                    <dt className="text-body-sm text-muted">Total</dt>
                    <dd className="bk-title bk-step text-heading tabular-nums">{totalLabel}</dd>
                  </div>
                )}
              </dl>

              {settings?.requires_deposit && (
                <div className="rounded-2xl bg-accent-soft px-5 py-4">
                  <p className="text-body-sm font-semibold text-accent-link">Este atendimento pede um sinal</p>
                  <p className="mt-1 whitespace-pre-line text-body-sm leading-relaxed text-muted">
                    {settings.deposit_instructions || 'O sinal confirma a reserva. As instruções chegam pelo WhatsApp.'}
                  </p>
                </div>
              )}

              {submitError && (
                <div role="alert" className="rounded-2xl bg-danger-bg px-5 py-4">
                  <p className="text-body-sm font-semibold text-danger">Não deu para confirmar</p>
                  <p className="mt-1 text-body-sm text-ink">{submitError}</p>
                </div>
              )}

              {/* Captcha invisível (só aparece se NEXT_PUBLIC_TURNSTILE_SITE_KEY estiver configurada) */}
              <TurnstileWidget onVerify={setCaptchaToken} />
            </div>
          )}

          {/* PRONTO */}
          {done && selectedService && (
            <div className={`flex flex-col items-center text-center ${page ? 'py-4 lg:py-10' : 'py-4'}`}>
              <span className="grid h-16 w-16 place-items-center rounded-full bg-accent-soft text-accent-link">
                <Check className="h-8 w-8" strokeWidth={2} />
              </span>
              <h2 className="bk-title bk-step mt-5 text-heading">Agendamento realizado</h2>
              <p className="mt-2 max-w-sm text-body-sm text-muted">
                {settings?.confirmation_mode === 'manual'
                  ? `${professional.brand_name} recebeu o seu pedido e confirma o horário pelo WhatsApp.`
                  : 'Seu horário está reservado. Os detalhes chegam pelo WhatsApp.'}
              </p>

              <dl className="well mt-6 w-full max-w-md divide-y divide-line px-5 text-left">
                {([
                  [selectedServices.length > 1 ? 'Serviços' : 'Serviço', servicesLabel],
                  ...(selectedPlace ? [['Local', [selectedPlace.name, selectedPlace.line].filter(Boolean).join(' · ')]] : []),
                  ['Dia', dateLong(selectedDate)],
                  ['Horário', hhmm(selectedTime)],
                  ...(paymentMethod ? [['Pagamento', paymentMethod]] : []),
                ] as [string, string][]).map(([label, value]) => (
                  <div key={label} className="flex items-baseline justify-between gap-6 py-3.5">
                    <dt className="shrink-0 text-body-sm text-muted">{label}</dt>
                    <dd className="min-w-0 text-right text-body-sm font-semibold text-heading first-letter:uppercase">{value}</dd>
                  </div>
                ))}
              </dl>

              {settings?.requires_deposit && (
                <div className="mt-4 w-full max-w-md rounded-2xl bg-accent-soft px-5 py-4 text-left">
                  <p className="text-body-sm font-semibold text-accent-link">Garanta a reserva com o sinal</p>
                  <p className="mt-1 whitespace-pre-line text-body-sm leading-relaxed text-muted">
                    {settings.deposit_instructions || 'Envie o sinal e o comprovante pelo WhatsApp para confirmar o horário.'}
                  </p>
                </div>
              )}

              <div className="mt-6 flex w-full max-w-md flex-col gap-2.5">
                <a href={getWhatsAppLink()} target="_blank" rel="noreferrer" className={PILL_PRIMARY}>
                  <MessageCircle className="h-[18px] w-[18px]" strokeWidth={1.75} aria-hidden />
                  Chamar no WhatsApp
                </a>
                {onSuccessClose && (
                  <button type="button" onClick={onSuccessClose} className={PILL_SECONDARY}>Fechar</button>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Barra de ação: gruda no pé da tela enquanto o cartão está à vista. */}
        {!done && (
          <div
            className={`sticky bottom-0 z-10 flex items-center gap-3 bg-surface/95 px-5 py-3.5 backdrop-blur pb-[max(0.875rem,env(safe-area-inset-bottom))] ${
              page ? 'rounded-b-surface border-t border-line sm:px-6 lg:px-8' : 'border-t border-line'
            }`}
          >
            <div className="min-w-0 flex-1">
              {step === 1 && (
                selectedServices.length > 0 ? (
                  <>
                    <p className="truncate text-caption text-muted tabular-nums">
                      {selectedServices.length} {selectedServices.length === 1 ? 'serviço' : 'serviços'} · {formatDuration(totalDuration)}
                    </p>
                    {showPrice && (
                      <p className="bk-title bk-price text-heading">
                        {totalFrom && <span className="font-sans text-caption font-normal text-muted">a partir de </span>}
                        {formatPrice(totalCents)}
                      </p>
                    )}
                  </>
                ) : (
                  <p className="text-body-sm text-muted">Toque nos serviços que você quer.</p>
                )
              )}
              {step === 2 && (
                selectedTime ? (
                  <>
                    <p className="truncate text-caption text-muted first-letter:uppercase">{dateLong(selectedDate)}</p>
                    <p className="bk-title bk-price text-heading">{hhmm(selectedTime)}</p>
                  </>
                ) : (
                  <p className="text-body-sm text-muted">Escolha um horário livre.</p>
                )
              )}
              {step >= 3 && (
                <>
                  <p className="truncate text-caption text-muted first-letter:uppercase">{dateLong(selectedDate)}, às {hhmm(selectedTime)}</p>
                  <p className="truncate text-body-sm font-semibold text-heading">
                    {showPrice ? totalLabel : servicesLabel}
                  </p>
                </>
              )}
            </div>

            {step === 1 && (
              <button type="button" onClick={continueFromServices} disabled={selectedServices.length === 0} className={PILL_PRIMARY}>
                Continuar
              </button>
            )}
            {step === 2 && (
              <button type="button" onClick={continueFromSchedule} disabled={!selectedTime} className={PILL_PRIMARY}>
                Continuar
              </button>
            )}
            {step === 3 && (
              <button type="submit" form="bk-dados" className={PILL_PRIMARY}>
                Continuar
              </button>
            )}
            {step === 4 && (
              <button type="button" onClick={handleConfirmBooking} disabled={isSubmitting} className={PILL_PRIMARY}>
                {isSubmitting ? 'Confirmando…' : 'Confirmar agendamento'}
              </button>
            )}
          </div>
        )}
      </main>

      {/* Lista de espera. Vai por <Portal> (sai de qualquer ancestral animado)
          e leva a cor e a letra junto, porque fica fora da casca. */}
      {showWaitlist && (
        <Portal>
          <div className="booking-root" style={theme}>
            <Modal
              open
              onClose={() => setShowWaitlist(false)}
              title="Lista de espera"
              busy={wlBusy}
              footer={waitlistSent ? (
                <button type="button" onClick={() => setShowWaitlist(false)} className={PILL_PRIMARY}>Fechar</button>
              ) : (
                <>
                  <button type="button" onClick={() => setShowWaitlist(false)} className={PILL_GHOST}>Cancelar</button>
                  <button type="submit" form="bk-espera" disabled={wlBusy} className={PILL_PRIMARY}>
                    {wlBusy ? 'Enviando…' : 'Entrar na lista'}
                  </button>
                </>
              )}
            >
              {waitlistSent ? (
                <div className="py-6 text-center">
                  <span className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-accent-soft text-accent-link">
                    <Check className="h-7 w-7" strokeWidth={2} />
                  </span>
                  <p className="mt-4 text-body font-semibold text-heading">Você está na lista</p>
                  <p className="mt-1 text-body-sm text-muted">Se abrir um horário, o aviso chega no seu WhatsApp.</p>
                </div>
              ) : (
                <form id="bk-espera" onSubmit={submitWaitlist} className="space-y-4">
                  <p className="text-body-sm text-muted">
                    Deixe seus dados e avisamos assim que abrir um horário
                    {selectedServices.length > 0 ? <> para <strong className="font-semibold text-heading">{servicesLabel}</strong></> : null}.
                  </p>
                  <Field label="Seu nome" required>
                    <input required value={wlName} onChange={(e) => setWlName(e.target.value)} autoComplete="name" className="field-input" />
                  </Field>
                  <Field label="WhatsApp" required hint="Com DDD.">
                    <input required type="tel" inputMode="tel" autoComplete="tel" value={wlPhone} onChange={(e) => setWlPhone(e.target.value)} className="field-input" />
                  </Field>
                  <Field label="Dia ou período que você prefere">
                    <input value={wlPeriod} onChange={(e) => setWlPeriod(e.target.value)} placeholder="Sábado, de manhã" className="field-input" />
                  </Field>
                  <Field label="Melhor horário">
                    <input value={wlPref} onChange={(e) => setWlPref(e.target.value)} placeholder="Depois das 18h" className="field-input" />
                  </Field>
                  <Field label="Observação (opcional)">
                    <textarea value={wlNotes} onChange={(e) => setWlNotes(e.target.value)} rows={2} className="field-input" />
                  </Field>
                </form>
              )}
            </Modal>
          </div>
        </Portal>
      )}
    </div>
  );
};
export default BookingFlow;
