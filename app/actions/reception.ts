'use server';

import { revalidatePath } from 'next/cache';
import { authorizeProfessional } from '@/lib/auth/authorize-professional';
import { isDemo } from '@/lib/demo';
import { dbService } from '@/lib/supabase/db';
import { confirmPresenceByClient, markArrival, markClientConfirmed, requestRescheduleByClient } from '@/lib/appointments/reception';
import { bookingPageUrl, readPresenceToken } from '@/lib/appointments/presence-token';
import { rotateDeskAccess, setDeskAccess, setDeskArrival } from '@/lib/reception/desk';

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

/**
 * Página pública /presenca/<token>: o cliente pede para reagendar. O horário é
 * cancelado na hora (a vaga volta para a agenda), o celular da profissional
 * recebe o aviso e a página mostra o link da agenda para ele escolher outro.
 *
 * Sem sessão — quem autoriza é a assinatura do link. Só vale se a conta deixa
 * reagendar pelo lembrete (recepção ligada + settings.reception_reschedule).
 * Como a confirmação, só grava num toque: abrir o link não cancela nada.
 */
export async function requestRescheduleAction(token: string) {
  const failed = { success: false as const, state: 'error' as const, error: 'Não foi possível reagendar agora. Tente de novo em instantes.' };
  try {
    const appointmentId = readPresenceToken(typeof token === 'string' ? token : null);
    if (!appointmentId) {
      return { success: false as const, state: 'inactive' as const, error: 'Este link não é válido.' };
    }
    const appt = await dbService.getAppointmentById(appointmentId);
    if (!appt) return { success: false as const, state: 'inactive' as const, error: 'Este horário não está mais ativo.' };

    const [settings, professional] = await Promise.all([
      dbService.getSettingsByProfessional(appt.professional_id),
      appt.professional ?? dbService.getProfessionalById(appt.professional_id),
    ]);
    if (!settings?.reception_enabled || settings.reception_reschedule === false) {
      return { success: false as const, state: 'error' as const, error: 'Este horário não pode ser reagendado por aqui. Para remarcar, fale pelo WhatsApp.' };
    }

    const bookingUrl = bookingPageUrl(professional?.slug);
    // Conta de demonstração: nada é gravado, como nas outras ações.
    if (isDemo(appt.professional_id)) return { success: true as const, state: 'rescheduled' as const, bookingUrl };

    const res = await requestRescheduleByClient(appointmentId, todayInSaoPaulo());
    if (!res.success) return { success: false as const, state: res.state, error: res.error };
    revalidateReception();
    return { success: true as const, state: 'rescheduled' as const, bookingUrl };
  } catch {
    return failed;
  }
}

/* ── Configurações → Recepção (salvam na hora, sem o "Salvar" do formulário) ── */

/** Liga ou desliga o botão "Chegou" (desligar fecha junto a tela da recepção). */
export async function setReceptionArrivalAction(professionalId: string, enabled: boolean) {
  try {
    const on = enabled === true;
    if (isDemo(professionalId)) return { success: true as const, enabled: on };
    if (!await authorizeProfessional(professionalId)) return { success: false as const, error: 'Não autorizado.' };

    const res = await setDeskArrival(professionalId, on);
    if (res.success) {
      revalidateReception();
      revalidatePath('/dashboard/settings');
    }
    return res;
  } catch (e: unknown) {
    return { success: false as const, error: e instanceof Error ? e.message : 'Erro ao salvar.' };
  }
}

/**
 * Liga ou desliga o link da tela da recepção (/recepcao/<token>): a agenda do
 * dia, sem valores e sem o resto da conta. Devolve o link para copiar.
 */
export async function setReceptionAccessAction(professionalId: string, enabled: boolean) {
  try {
    const on = enabled === true;
    // Demonstração: a chave liga na tela, mas não existe link (nada é gravado).
    if (isDemo(professionalId)) return { success: true as const, enabled: on, url: null };
    if (!await authorizeProfessional(professionalId)) return { success: false as const, error: 'Não autorizado.' };

    const res = await setDeskAccess(professionalId, on);
    if (res.success) {
      revalidateReception();
      revalidatePath('/dashboard/settings');
    }
    return res;
  } catch (e: unknown) {
    return { success: false as const, error: e instanceof Error ? e.message : 'Erro ao salvar.' };
  }
}

/** Troca o link da recepção: o antigo para de funcionar na hora, em todo aparelho. */
export async function rotateReceptionAccessAction(professionalId: string) {
  try {
    if (isDemo(professionalId)) return { success: true as const, enabled: true, url: null };
    if (!await authorizeProfessional(professionalId)) return { success: false as const, error: 'Não autorizado.' };

    const res = await rotateDeskAccess(professionalId);
    if (res.success) revalidatePath('/dashboard/settings');
    return res;
  } catch (e: unknown) {
    return { success: false as const, error: e instanceof Error ? e.message : 'Erro ao trocar o link.' };
  }
}
