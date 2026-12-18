import { brl, formatDateBR } from '@/lib/format';

/**
 * Textos das notificações da profissional: título curto em cima e o detalhe
 * embaixo. O ícone é o do app instalado (no iPhone não dá para trocar por
 * notificação).
 *
 * O aviso de agendamento novo NÃO leva o valor: as profissionais tiram print
 * dele para postar. O dinheiro aparece só nos resumos de faturamento.
 */
export interface PushPayload {
  title: string;
  body: string;
  /** Tela que abre no toque. */
  url?: string;
  /** Mesma tag = a notificação nova substitui a anterior em vez de empilhar. */
  tag?: string;
}

const firstName = (name?: string | null) => (name || '').trim().split(/\s+/)[0] || '';

const congrats = (name?: string | null) => {
  const n = firstName(name);
  return n ? `Parabéns, ${n}!` : 'Parabéns!';
};

/** "14h", "14h30", "9h05" — o horário como se fala. */
function spokenTime(time: string): string {
  const [h, m] = (time || '').split(':').map(Number);
  if (!Number.isFinite(h)) return time || '';
  return m ? `${h}h${String(m).padStart(2, '0')}` : `${h}h`;
}

/**
 * Agendamento novo marcado pela cliente na página pública:
 * "João Silva, Corte + Barba, 22/12/2026 às 14h, em Cerquilho".
 * Sem valor, de propósito (ver o comentário do topo).
 */
export function newBookingPush(input: {
  clientName: string;
  serviceNames: string[];
  date: string; // YYYY-MM-DD
  startTime: string; // HH:MM
  /** Cidade do atendimento. Sem ela, a frase termina no horário. */
  city?: string | null;
}): PushPayload {
  const client = (input.clientName || '').trim().replace(/\s+/g, ' ');
  const services = input.serviceNames.map(s => s.trim()).filter(Boolean).join(' + ');
  const when = `${formatDateBR(input.date)} às ${spokenTime(input.startTime)}`;
  const city = (input.city || '').trim();
  return {
    title: 'Novo agendamento!',
    body: [client, services, when].filter(Boolean).join(', ') + (city ? `, em ${city}` : ''),
    url: `/dashboard/agenda?data=${input.date}`,
  };
}

/**
 * Recepção: o cliente chegou e está aguardando ("João Silva chegou").
 * Sai quando alguém marca a chegada no painel. Também sem valor.
 */
export function clientArrivedPush(input: {
  appointmentId: string;
  clientName: string;
  serviceNames: string[];
  date: string; // YYYY-MM-DD
  startTime: string; // HH:MM
}): PushPayload {
  const client = (input.clientName || '').trim().replace(/\s+/g, ' ') || 'Seu cliente';
  const services = input.serviceNames.map(s => s.trim()).filter(Boolean).join(' + ');
  const when = `às ${spokenTime(input.startTime)}`;
  return {
    title: `${client} chegou`,
    body: `${[services, when].filter(Boolean).join(', ')}. Está te esperando.`,
    url: `/dashboard/agenda?data=${input.date}`,
    // Marcar, desfazer e marcar de novo troca o aviso em vez de empilhar.
    tag: `chegada-${input.appointmentId}`,
  };
}

/**
 * Recepção: o cliente pediu para reagendar pelo lembrete e o horário foi
 * liberado ("Maria pediu para reagendar"). Também sem valor.
 */
export function rescheduleRequestedPush(input: {
  appointmentId: string;
  clientName: string;
  serviceNames: string[];
  date: string; // YYYY-MM-DD
  startTime: string; // HH:MM
}): PushPayload {
  const client = (input.clientName || '').trim().replace(/\s+/g, ' ') || 'Seu cliente';
  const services = input.serviceNames.map(s => s.trim()).filter(Boolean).join(' + ');
  const when = `${formatDateBR(input.date)} às ${spokenTime(input.startTime)}`;
  return {
    title: `${client} pediu para reagendar`,
    body: `${[services, when].filter(Boolean).join(', ')}. O horário foi liberado e o cliente foi direcionado para a sua agenda.`,
    url: `/dashboard/agenda?data=${input.date}`,
    tag: `reagendar-${input.appointmentId}`,
  };
}

/**
 * Tela da recepção: a recepção cancelou um horário ("A recepção cancelou um
 * horário" + quem e quando). O agendamento novo feito por ela usa o aviso de
 * sempre (newBookingPush). Também sem valor.
 */
export function deskCancelledPush(input: {
  appointmentId: string;
  clientName: string;
  serviceNames: string[];
  date: string; // YYYY-MM-DD
  startTime: string; // HH:MM
  reason?: string | null;
}): PushPayload {
  const client = (input.clientName || '').trim().replace(/\s+/g, ' ') || 'Cliente';
  const services = input.serviceNames.map(s => s.trim()).filter(Boolean).join(' + ');
  const when = `${formatDateBR(input.date)} às ${spokenTime(input.startTime)}`;
  const reason = (input.reason || '').trim();
  return {
    title: 'A recepção cancelou um horário',
    body: `${[client, services, when].filter(Boolean).join(', ')}.${reason ? ` Motivo: ${reason}.` : ''} A vaga voltou para a agenda.`,
    url: `/dashboard/agenda?data=${input.date}`,
    tag: `recepcao-cancelou-${input.appointmentId}`,
  };
}

/** Tela da recepção: a recepção remarcou um horário (de quando para quando). Também sem valor. */
export function deskRescheduledPush(input: {
  appointmentId: string;
  clientName: string;
  serviceNames: string[];
  fromDate: string; // YYYY-MM-DD
  fromTime: string; // HH:MM
  toDate: string; // YYYY-MM-DD
  toTime: string; // HH:MM
}): PushPayload {
  const client = (input.clientName || '').trim().replace(/\s+/g, ' ') || 'Cliente';
  const services = input.serviceNames.map(s => s.trim()).filter(Boolean).join(' + ');
  const from = `${formatDateBR(input.fromDate)} às ${spokenTime(input.fromTime)}`;
  const to = `${formatDateBR(input.toDate)} às ${spokenTime(input.toTime)}`;
  return {
    title: 'A recepção remarcou um horário',
    body: `${[client, services].filter(Boolean).join(', ')}: de ${from} para ${to}.`,
    url: `/dashboard/agenda?data=${input.toDate}`,
    tag: `recepcao-remarcou-${input.appointmentId}`,
  };
}

/** Resumo do fim do dia. */
export function dailyRevenuePush(name: string | null | undefined, cents: number, todayISO: string): PushPayload {
  return {
    title: congrats(name),
    body: `Hoje você faturou ${brl(cents)}`,
    url: '/dashboard',
    tag: `faturamento-dia-${todayISO}`,
  };
}

/** Resumo da semana (domingo a sábado, como a agenda), no sábado à noite. */
export function weeklyRevenuePush(name: string | null | undefined, cents: number, saturdayISO: string): PushPayload {
  return {
    title: congrats(name),
    body: `Essa semana você faturou ${brl(cents)}`,
    url: '/dashboard',
    tag: `faturamento-semana-${saturdayISO}`,
  };
}
