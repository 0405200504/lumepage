'use client';

import React, { useState } from 'react';
import type { Appointment } from '@/types/database';
import { formatDateBR } from '@/lib/whatsapp';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';

/**
 * CANCELAR UM HORÁRIO — a mesma janela em Agendamentos e na Agenda.
 *
 * Pergunta o motivo (opcional) e, ao confirmar, quem chamou abre o WhatsApp
 * com o aviso pronto e grava o cancelamento (useAppointmentActions →
 * cancelWithNotice).
 *
 * Quem usa dá uma `key` nova a cada abertura (o id do horário): o campo do
 * motivo nasce sempre vazio.
 */
export const CancelAppointmentDialog: React.FC<{
  /** O horário sendo cancelado. null = janela fechada. */
  appointment: Appointment | null;
  busy?: boolean;
  onClose: () => void;
  onConfirm: (appointment: Appointment, reason: string) => void;
  /** Tela de onde veio, para a trilha ("Agendamentos", "Agenda"). */
  origin?: string;
}> = ({ appointment, busy = false, onClose, onConfirm, origin = 'Agendamentos' }) => {
  const [reason, setReason] = useState('');

  return (
    <Modal
      open={!!appointment}
      onClose={onClose}
      busy={busy}
      trail={[origin, 'Cancelar']}
      title="Cancelar agendamento"
      footer={
        <>
          <Button type="button" variant="secondary" onClick={onClose} disabled={busy}>Voltar</Button>
          <Button type="button" loading={busy} onClick={() => appointment && onConfirm(appointment, reason.trim())}>
            Cancelar e avisar no WhatsApp
          </Button>
        </>
      }
    >
      {appointment && (
        <div className="space-y-4">
          <p className="text-body-sm text-muted leading-relaxed">
            Você está prestes a cancelar o agendamento de <strong className="text-heading">{appointment.client_name}</strong> em{' '}
            {formatDateBR(appointment.date)} às {appointment.start_time.substring(0, 5)}.
          </p>
          <div>
            <label htmlFor="cancelar-motivo" className="mono-micro text-faint block mb-1.5">Motivo (opcional)</label>
            <textarea
              id="cancelar-motivo"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              rows={2}
              placeholder="Ex: imprevisto, readequação de agenda..."
              className="field-input"
            />
          </div>
          <p className="text-caption text-faint">
            O WhatsApp abre com o aviso pronto para você enviar. O horário volta a ficar livre na agenda.
          </p>
        </div>
      )}
    </Modal>
  );
};

export default CancelAppointmentDialog;
