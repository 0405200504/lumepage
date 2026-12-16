'use client';

import { useCallback, useState } from 'react';
import { useToast } from '../ui/Toast';
import { setArrivedAction, setClientConfirmedAction } from '@/app/actions/reception';
import type { Appointment } from '@/types/database';

/** O que muda no agendamento depois de uma marca da recepção. */
export type PresencePatch = Pick<Appointment, 'client_confirmed_at' | 'arrived_at'>;

/**
 * Recepção: marcar que o cliente confirmou e que ele chegou.
 *
 * As duas marcas são liga/desliga (dá para corrigir um toque errado a qualquer
 * hora) e a notícia aparece no aviso da tela. Ao marcar a chegada, o servidor
 * manda a notificação para o celular da profissional; o aviso diz se chegou a
 * algum aparelho, para a recepção não ficar esperando à toa.
 */
export function useReception(opts: {
  professionalId: string;
  /** Depois de gravar: a tela atualiza a própria lista (estado local ou router.refresh). */
  onChanged: (appointmentId: string, patch: Partial<PresencePatch>) => void;
}) {
  const { professionalId, onChanged } = opts;
  const { success, error } = useToast();
  const [busyId, setBusyId] = useState<string | null>(null);

  // A gravação em si, sem aviso na tela: serve ao toque e ao "Desfazer".
  const sendArrived = useCallback(async (appt: Appointment, arrived: boolean) => {
    const res = await setArrivedAction(professionalId, appt.id, arrived);
    if (res.success) onChanged(appt.id, { arrived_at: arrived ? (res.arrivedAt ?? new Date().toISOString()) : null });
    return res;
  }, [professionalId, onChanged]);

  const sendClientConfirmed = useCallback(async (appt: Appointment, confirmed: boolean) => {
    const res = await setClientConfirmedAction(professionalId, appt.id, confirmed);
    if (res.success) onChanged(appt.id, { client_confirmed_at: confirmed ? (res.clientConfirmedAt ?? new Date().toISOString()) : null });
    return res;
  }, [professionalId, onChanged]);

  const setArrived = useCallback(async (appt: Appointment, arrived: boolean) => {
    setBusyId(appt.id);
    try {
      const res = await sendArrived(appt, arrived);
      if (!res.success) {
        error('Não deu para marcar', res.error || 'Tente de novo.');
        return;
      }
      if (!arrived) {
        success('Chegada desmarcada', `O horário de ${appt.client_name} voltou ao que era.`);
        return;
      }
      const undo = { actionLabel: 'Desfazer', onAction: () => { void sendArrived(appt, false); } };
      if ((res.notified ?? 0) > 0) {
        success(`${appt.client_name} chegou`, 'O aviso foi para o celular.', undo);
      } else {
        success(`${appt.client_name} chegou`, 'Chegada marcada. Nenhum celular recebeu o aviso: ative as notificações do Lume no aparelho da profissional.', undo);
      }
    } catch {
      error('Erro', 'Falha ao enviar. Tente de novo.');
    } finally {
      setBusyId(null);
    }
  }, [sendArrived, success, error]);

  const setClientConfirmed = useCallback(async (appt: Appointment, confirmed: boolean) => {
    setBusyId(appt.id);
    try {
      const res = await sendClientConfirmed(appt, confirmed);
      if (!res.success) {
        error('Não deu para marcar', res.error || 'Tente de novo.');
        return;
      }
      if (!confirmed) {
        success('Confirmação desmarcada', `O horário de ${appt.client_name} voltou ao que era.`);
        return;
      }
      success('Cliente confirmou', `${appt.client_name} vem no horário marcado.`, {
        actionLabel: 'Desfazer',
        onAction: () => { void sendClientConfirmed(appt, false); },
      });
    } catch {
      error('Erro', 'Falha ao enviar. Tente de novo.');
    } finally {
      setBusyId(null);
    }
  }, [sendClientConfirmed, success, error]);

  return { busyId, setArrived, setClientConfirmed };
}
