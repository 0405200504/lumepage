'use server';

import { revalidatePath } from 'next/cache';
import { authorizeProfessional } from '@/lib/auth/authorize-professional';
import { isDemo } from '@/lib/demo';
import { confirmPresenceByClient, markArrival, markClientConfirmed } from '@/lib/appointments/reception';
import { readPresenceToken } from '@/lib/appointments/presence-token';

/** Hoje em São Paulo — o servidor roda em UTC. */
const todayInSaoPaulo = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());

/** As marcas da recepção aparecem no Início, na Agenda e em Agendamentos. */
function revalidateReception() {
  revalidatePath('/dashboard');
  revalidatePath('/dashboard/agenda');
  revalidatePath('/dashboard/appointments');
}

/**
 * Recepção: o cliente chegou (ou o "Desfazer" disso). Ao marcar, o celular da
 * profissional recebe o aviso; `notified` diz em quantos aparelhos ele chegou.
 */
export async function setArrivedAction(professionalId: string, appointmentId: string, arrived: boolean) {
  try {
    if (isDemo(professionalId)) return { success: true as const, notified: 0 };
    if (!await authorizeProfessional(professionalId)) return { success: false as const, error: 'Não autorizado.' };

    const res = await markArrival(professionalId, appointmentId, arrived === true);
    if (!res.success) return res;
    revalidateReception();
    return {
      success: true as const,
      notified: res.notified,
      arrivedAt: res.appointment.arrived_at ?? null,
    };
  } catch (e: unknown) {
    return { success: false as const, error: e instanceof Error ? e.message : 'Erro ao marcar a chegada.' };
  }
}

/** Recepção: o cliente respondeu que vem (ou o "Desfazer" disso), marcado no painel. */
export async function setClientConfirmedAction(professionalId: string, appointmentId: string, confirmed: boolean) {
  try {
    if (isDemo(professionalId)) return { success: true as const };
    if (!await authorizeProfessional(professionalId)) return { success: false as const, error: 'Não autorizado.' };

    const res = await markClientConfirmed(professionalId, appointmentId, confirmed === true);
    if (!res.success) return res;
    revalidateReception();
    return { success: true as const, clientConfirmedAt: res.appointment.client_confirmed_at ?? null };
  } catch (e: unknown) {
    return { success: false as const, error: e instanceof Error ? e.message : 'Erro ao marcar a confirmação.' };
  }
}

/**
 * Página pública /presenca/<token>: o cliente confirma a presença.
 *
 * Sem sessão — quem autoriza é a assinatura do link, que só o servidor sabe
 * fazer. Só grava num toque no botão (nunca ao abrir o link): o WhatsApp e os
 * antivírus abrem links sozinhos para montar a prévia.
 */
export async function confirmPresenceAction(token: string) {
  try {
    const appointmentId = readPresenceToken(typeof token === 'string' ? token : null);
    if (!appointmentId) {
      return { success: false as const, state: 'inactive' as const, error: 'Este link não é válido.' };
    }
    const res = await confirmPresenceByClient(appointmentId, todayInSaoPaulo());
    if (res.success) revalidateReception();
    return res;
  } catch {
    return { success: false as const, state: 'error' as const, error: 'Não foi possível confirmar agora. Tente de novo em instantes.' };
  }
}
