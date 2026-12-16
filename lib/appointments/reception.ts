import { dbService } from '@/lib/supabase/db';
import { pushToProfessional } from '@/lib/push/send';
import { clientArrivedPush, type PushPayload } from '@/lib/push/messages';
import { resolveAppointmentServices } from '@/lib/appointments/services';
import type { Appointment } from '@/types/database';

/**
 * RECEPÇÃO — as regras, sem tela nem sessão (quem autoriza é a ação).
 *
 *   cliente confirmou  →  marcado no painel ou pelo link do lembrete
 *   chegou             →  marcado no painel; o celular da profissional avisa
 *
 * Nada aqui muda `status`: são marcas por cima de um horário confirmado.
 */

type Result =
  | { success: true; appointment: Appointment; notified: number }
  | { success: false; error: string };

const NOT_READY = 'A recepção ainda está sendo ativada nesta conta. Tente de novo em alguns minutos.';
const NOT_FOUND = 'Agendamento não encontrado.';

type Push = (professionalId: string, payload: PushPayload) => Promise<number>;

async function ownAppointment(professionalId: string, appointmentId: string): Promise<Appointment | null> {
  const appt = await dbService.getAppointmentById(appointmentId);
  if (!appt || appt.deleted_at || appt.professional_id !== professionalId) return null;
  return appt;
}

/**
 * Marca (ou desfaz) a chegada. Ao marcar, avisa o celular da profissional —
 * uma vez só: marcar de novo um cliente que já chegou não repete o aviso.
 */
export async function markArrival(
  professionalId: string,
  appointmentId: string,
  arrived: boolean,
  opts: { push?: Push; now?: Date } = {},
): Promise<Result> {
  const appt = await ownAppointment(professionalId, appointmentId);
  if (!appt) return { success: false, error: NOT_FOUND };

  if (arrived) {
    if (appt.status !== 'confirmed') {
      return { success: false, error: 'Só dá para marcar a chegada de um horário confirmado.' };
    }
    if (appt.arrived_at) return { success: true, appointment: appt, notified: 0 };
  } else if (!appt.arrived_at) {
    return { success: true, appointment: appt, notified: 0 };
  }

  const saved = await dbService.setAppointmentPresence(appointmentId, professionalId, {
    arrived_at: arrived ? (opts.now ?? new Date()).toISOString() : null,
  });
  if (saved === 'missing') return { success: false, error: NOT_READY };
  if (!saved) return { success: false, error: NOT_FOUND };

  let notified = 0;
  if (arrived) {
    const services = await dbService.getServicesByProfessional(professionalId).catch(() => []);
    const names = resolveAppointmentServices(saved, services).map(s => s.name);
    const payload = clientArrivedPush({
      appointmentId,
      clientName: saved.client_name,
      serviceNames: names.length ? names : [saved.service?.name || ''],
      date: saved.date,
      startTime: saved.start_time.substring(0, 5),
    });
    // O aviso nunca derruba a marcação: se o envio falhar, a chegada fica marcada.
    notified = Number(await (opts.push ?? pushToProfessional)(professionalId, payload).catch(() => 0)) || 0;
  }
  return { success: true, appointment: saved, notified };
}

/** Marca (ou desfaz) "cliente confirmou" pelo painel — quando ele respondeu no WhatsApp, por exemplo. */
export async function markClientConfirmed(
  professionalId: string,
  appointmentId: string,
  confirmed: boolean,
  opts: { now?: Date } = {},
): Promise<Result> {
  const appt = await ownAppointment(professionalId, appointmentId);
  if (!appt) return { success: false, error: NOT_FOUND };

  if (confirmed) {
    if (appt.status !== 'confirmed') {
      return { success: false, error: 'Confirme o horário no painel antes de marcar a resposta do cliente.' };
    }
    if (appt.client_confirmed_at) return { success: true, appointment: appt, notified: 0 };
  } else if (!appt.client_confirmed_at) {
    return { success: true, appointment: appt, notified: 0 };
  }

  const saved = await dbService.setAppointmentPresence(appointmentId, professionalId, {
    client_confirmed_at: confirmed ? (opts.now ?? new Date()).toISOString() : null,
  });
  if (saved === 'missing') return { success: false, error: NOT_READY };
  if (!saved) return { success: false, error: NOT_FOUND };
  return { success: true, appointment: saved, notified: 0 };
}

/** Como a página pública de confirmação encontra o horário. */
export type PresenceState =
  /** dá para confirmar */
  | 'open'
  /** já está confirmado pelo cliente */
  | 'confirmed'
  /** cancelado, finalizado, falta ou de um dia que já passou */
  | 'inactive';

export function presenceStateOf(
  appt: Pick<Appointment, 'status' | 'date' | 'client_confirmed_at' | 'arrived_at' | 'deleted_at'>,
  todayISO: string,
): PresenceState {
  if (appt.deleted_at) return 'inactive';
  if (appt.status !== 'pending' && appt.status !== 'confirmed') return 'inactive';
  if (appt.date < todayISO) return 'inactive';
  return appt.client_confirmed_at || appt.arrived_at ? 'confirmed' : 'open';
}

/**
 * O cliente tocou em "Confirmar presença" na página do link. Quem chama já
 * validou a assinatura do link; aqui só se confere o horário em si.
 */
export async function confirmPresenceByClient(
  appointmentId: string,
  todayISO: string,
  opts: { now?: Date } = {},
): Promise<{ success: true; state: 'confirmed' } | { success: false; state: 'inactive' | 'error'; error: string }> {
  const appt = await dbService.getAppointmentById(appointmentId);
  const state = appt ? presenceStateOf(appt, todayISO) : 'inactive';
  if (!appt || state === 'inactive') {
    return { success: false, state: 'inactive', error: 'Este horário não está mais ativo.' };
  }
  if (state === 'confirmed') return { success: true, state: 'confirmed' };

  const saved = await dbService.setAppointmentPresence(appointmentId, appt.professional_id, {
    client_confirmed_at: (opts.now ?? new Date()).toISOString(),
  });
  if (saved === 'missing' || !saved) {
    return { success: false, state: 'error', error: 'Não foi possível confirmar agora. Tente de novo em instantes.' };
  }
  return { success: true, state: 'confirmed' };
}
