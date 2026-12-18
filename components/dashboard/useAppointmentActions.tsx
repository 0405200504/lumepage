'use client';

import { useCallback, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { Appointment, AppointmentStatus, Setting } from '@/types/database';
import { useToast } from '../ui/Toast';
import {
  updateAppointmentStatusAction, deleteAppointmentAction, restoreAppointmentAction,
} from '@/app/actions/professional';
import { wantsPresenceLink } from '@/lib/appointments/presence';
import { buildReminderLink, buildWhatsappLink, fillTemplate, formatDateBR } from '@/lib/whatsapp';

/** Mensagem de cancelamento de quem nunca escreveu a sua (Configurações). */
const DEFAULT_CANCEL_MESSAGE =
  'Oi, {nome}! Seu agendamento de {servico} no dia {data} às {horario} precisou ser cancelado. Motivo: {motivo}.';

/**
 * O QUE SE FAZ COM UM HORÁRIO — as mesmas ações em Agendamentos e na Agenda.
 *
 * Confirmar, marcar falta, cancelar avisando no WhatsApp, mandar o lembrete,
 * abrir a conversa e excluir (para a lixeira, com "Desfazer"). Antes isto
 * morava dentro da lista de Agendamentos e a Agenda tinha uma versão menor,
 * escrita de novo. Agora as duas telas chamam este mesmo código: mudou uma
 * regra, mudou nas duas.
 *
 * Finalizar (a comanda) continua no FinishAppointmentModal e as marcas da
 * recepção no useReception: já eram compartilhados.
 */
export function useAppointmentActions(opts: {
  professionalId: string;
  /** Os textos de lembrete e de cancelamento, e se a recepção está ligada. */
  settings?: Pick<Setting, 'whatsapp_confirmation_message' | 'whatsapp_cancel_message' | 'reception_enabled'> | null;
  /** Recepção ligada: link de confirmação de cada horário, para ir junto no lembrete. */
  presenceLinks?: Record<string, string>;
  todayISO: string;
  /** {local} do lembrete (quem atende em vários lugares). */
  placeMsgOf?: (app: Appointment) => string | undefined;
  /**
   * Depois de gravar: quem guarda uma cópia da lista atualiza na hora, sem
   * esperar o servidor. `null` = o horário saiu da lista (foi para a lixeira).
   */
  onChanged?: (appointmentId: string, patch: Partial<Appointment> | null) => void;
}) {
  const { professionalId, settings, presenceLinks, todayISO, placeMsgOf, onChanged } = opts;
  const router = useRouter();
  const { success, error, info } = useToast();
  const [busyId, setBusyId] = useState<string | null>(null);
  // O horário que está com a janela de cancelamento aberta.
  const [cancelTarget, setCancelTarget] = useState<Appointment | null>(null);

  /** Troca a situação. Com `undoTo`, o aviso oferece voltar ao que era. */
  const changeStatus = useCallback(async (
    app: Appointment, status: AppointmentStatus, o: { reason?: string; undoTo?: AppointmentStatus } = {},
  ): Promise<boolean> => {
    setBusyId(app.id);
    try {
      const res = await updateAppointmentStatusAction(app.id, professionalId, status, o.reason);
      if (!res.success) {
        error('Falha', res.error || 'Ocorreu um erro ao atualizar status.');
        return false;
      }
      onChanged?.(app.id, {
        status,
        cancellation_reason: o.reason || null,
        // Cancelou: as marcas da recepção saem junto (o servidor também limpa).
        ...(status === 'cancelled' ? { client_confirmed_at: null, arrived_at: null } : {}),
      });
      const undoTo = o.undoTo;
      if (undoTo && undoTo !== status) {
        success('Atualizado!', 'Status do agendamento alterado.', {
          actionLabel: 'Desfazer',
          onAction: async () => {
            const back = await updateAppointmentStatusAction(app.id, professionalId, undoTo);
            if (back.success) onChanged?.(app.id, { status: undoTo, cancellation_reason: null });
            router.refresh();
          },
        });
      } else {
        success('Atualizado!', 'Status do agendamento alterado com sucesso.');
      }
      router.refresh();
      return true;
    } catch {
      error('Erro', 'Ocorreu uma falha ao enviar solicitação.');
      return false;
    } finally {
      setBusyId(null);
    }
  }, [professionalId, onChanged, router, success, error]);

  /** Cancela com o motivo e abre o WhatsApp com o aviso pronto para o cliente. */
  const cancelWithNotice = useCallback(async (app: Appointment, reason: string): Promise<boolean> => {
    const msg = fillTemplate(settings?.whatsapp_cancel_message || DEFAULT_CANCEL_MESSAGE, {
      nome: app.client_name.split(' ')[0],
      servico: app.service?.name || '',
      data: formatDateBR(app.date),
      horario: app.start_time.substring(0, 5),
      motivo: reason || app.cancellation_reason || 'readequação de agenda',
    });
    window.open(buildWhatsappLink(app.client_whatsapp, msg), '_blank');
    const ok = await changeStatus(app, 'cancelled', { reason });
    setCancelTarget(null);
    return ok;
  }, [settings?.whatsapp_cancel_message, changeStatus]);

  /** O endereço do lembrete pronto no WhatsApp (com o link de confirmar, se a recepção pede). */
  const reminderHref = useCallback((app: Appointment): string => {
    const presenceUrl = settings?.reception_enabled && wantsPresenceLink(app, todayISO) ? presenceLinks?.[app.id] : undefined;
    return buildReminderLink(app, settings?.whatsapp_confirmation_message || undefined, placeMsgOf?.(app), presenceUrl);
  }, [settings?.reception_enabled, settings?.whatsapp_confirmation_message, presenceLinks, todayISO, placeMsgOf]);

  const sendReminder = useCallback((app: Appointment) => {
    window.open(reminderHref(app), '_blank');
    info('Lembrete pronto', 'Abrimos o WhatsApp com a mensagem preenchida.');
  }, [reminderHref, info]);

  /** Abre a conversa com o cliente, sem mensagem. */
  const openChat = useCallback((app: Appointment) => {
    window.open(buildWhatsappLink(app.client_whatsapp, ''), '_blank');
  }, []);

  /** Manda para a lixeira. Não pergunta antes: o aviso traz o "Desfazer". */
  const remove = useCallback(async (app: Appointment): Promise<boolean> => {
    setBusyId(app.id);
    try {
      const res = await deleteAppointmentAction(app.id, professionalId);
      if (!res.success) {
        error('Falha', res.error || 'Ocorreu um erro ao excluir o agendamento.');
        return false;
      }
      onChanged?.(app.id, null);
      success('Movido para a lixeira', 'O agendamento pode ser restaurado.', {
        actionLabel: 'Desfazer',
        onAction: async () => {
          await restoreAppointmentAction(app.id, professionalId);
          router.refresh();
        },
      });
      router.refresh();
      return true;
    } catch {
      error('Erro', 'Ocorreu uma falha ao enviar solicitação.');
      return false;
    } finally {
      setBusyId(null);
    }
  }, [professionalId, onChanged, router, success, error]);

  return {
    busyId,
    changeStatus,
    cancelTarget,
    askCancel: setCancelTarget,
    closeCancel: () => setCancelTarget(null),
    cancelWithNotice,
    reminderHref,
    sendReminder,
    openChat,
    remove,
  };
}

export type AppointmentActions = ReturnType<typeof useAppointmentActions>;
