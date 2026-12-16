import type { Appointment, AppointmentStatus } from '@/types/database';

/** Tons semânticos do design system (components/ui/StatusPill). */
export type StatusTone = 'neutral' | 'success' | 'warning' | 'danger' | 'info' | 'signal';

export interface StatusMeta {
  label: string;
  /** Tom semântico — é o que a StatusPill consome. */
  tone: StatusTone;
  /** classes do selo (compatibilidade com telas que ainda montam o selo à mão) */
  badge: string;
  /** cor do ponto/indicador */
  dot: string;
  /**
   * Superfície do bloco no calendário. É a MESMA para todos os status, de
   * propósito: com um fundo pastel por status, um dia cheio virava um mosaico
   * de menta, âmbar, azul e salmão em que nada se destacava porque tudo
   * gritava. Quem carrega o status agora é `bar` — 3px na aresta esquerda.
   */
  block: string;
  /** Barra de 3px à esquerda do bloco. É aqui que a cor do status vive. */
  bar: string;
}

/**
 * Status usa as cores SEMÂNTICAS, nunca a escala wine-*.
 *
 * O motivo é concreto: vinho é a cor do botão primário. Enquanto "Finalizado"
 * também era vinho, o selo do atendimento e o botão de confirmar disputavam o
 * mesmo significado na mesma tela. E o "Falta", em vinho-avermelhado, era
 * indistinguível do primário — clicar em cancelar parecia confirmar.
 */
export const STATUS_META: Record<AppointmentStatus, StatusMeta> = {
  pending: {
    label: 'Pendente',
    tone: 'warning',
    badge: 'border border-line text-warning',
    dot: 'bg-warning',
    block: 'bg-surface border-line text-ink',
    bar: 'bg-warning',
  },
  confirmed: {
    label: 'Confirmado',
    tone: 'success',
    badge: 'border border-line text-success',
    dot: 'bg-success',
    block: 'bg-surface border-line text-ink',
    bar: 'bg-success',
  },
  completed: {
    label: 'Finalizado',
    tone: 'info',
    badge: 'border border-line text-info',
    dot: 'bg-info',
    block: 'bg-surface border-line text-ink',
    bar: 'bg-info',
  },
  cancelled: {
    label: 'Cancelado',
    tone: 'neutral',
    badge: 'border border-line text-n-500 line-through',
    dot: 'bg-n-400',
    block: 'bg-n-25 border-line text-n-500 line-through',
    bar: 'bg-n-400',
  },
  no_show: {
    label: 'Falta',
    tone: 'danger',
    badge: 'border border-line text-danger',
    dot: 'bg-danger',
    block: 'bg-surface border-line text-ink',
    bar: 'bg-danger',
  },
};

export function statusMeta(status: AppointmentStatus): StatusMeta {
  return STATUS_META[status] || STATUS_META.pending;
}

/* =========================================================
   RECEPÇÃO (opcional por conta — settings.reception_enabled)
   ---------------------------------------------------------
   "Cliente confirmou" e "Chegou" não são status novos: são marcas por cima
   de um horário CONFIRMADO (colunas client_confirmed_at e arrived_at, da
   migração v58). Quem olha `status` — faturamento, lembretes, relatórios —
   continua enxergando "confirmado"; só o rótulo na tela fica mais preciso.
   ========================================================= */

export type PresenceStage = 'client_confirmed' | 'arrived';

type PresenceFields = Pick<Appointment, 'status' | 'client_confirmed_at' | 'arrived_at'>;

/** Em que ponto da recepção o horário está. Só existe para horário confirmado. */
export function presenceStage(appt: PresenceFields): PresenceStage | null {
  if (appt.status !== 'confirmed') return null;
  if (appt.arrived_at) return 'arrived';
  if (appt.client_confirmed_at) return 'client_confirmed';
  return null;
}

const PRESENCE_META: Record<PresenceStage, StatusMeta> = {
  // Mesma família do "Confirmado": é a mesma notícia boa, dita com mais certeza.
  client_confirmed: {
    ...STATUS_META.confirmed,
    label: 'Cliente confirmou',
  },
  // O único estado "ao vivo" da agenda: tem alguém esperando AGORA. Usa o tom
  // de sinal (o do ponto que pisca), que nenhum outro status ocupa.
  arrived: {
    label: 'Chegou',
    tone: 'signal',
    badge: 'border border-line text-[color:var(--color-signal-ink)]',
    dot: 'bg-[color:var(--color-signal)]',
    block: 'bg-surface border-line text-ink',
    bar: 'bg-[color:var(--color-signal)]',
  },
};

/**
 * O rótulo do horário na tela. Com a recepção ligada, um horário confirmado
 * pode aparecer como "Cliente confirmou" ou "Chegou"; desligada (o padrão),
 * é o `statusMeta` de sempre.
 */
export function appointmentStatusMeta(appt: PresenceFields, receptionEnabled?: boolean | null): StatusMeta {
  const stage = receptionEnabled ? presenceStage(appt) : null;
  return stage ? PRESENCE_META[stage] : statusMeta(appt.status);
}
