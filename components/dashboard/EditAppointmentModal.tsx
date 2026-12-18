'use client';

import React, { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ChevronDown, MapPin } from 'lucide-react';
import type { Appointment, AppointmentStatus, Service } from '@/types/database';
import { PAYMENT_METHODS as PAYMENT_OPTIONS, PAYMENT_UNDECIDED } from '@/lib/payment';
import { updateAppointmentAction, updateAppointmentStatusAction } from '@/app/actions/professional';
import { reopenComandaAction } from '@/app/actions/comanda';
import { serviceIdsOf, sumDurationMinutes, sumPriceCents } from '@/lib/appointments/services';
import { addMinutesToTime, appointmentDurationMin, statusChangeSteps } from '@/lib/appointments/row-actions';
import { STATUS_ORDER } from '@/lib/appointments/agenda-kinds';
import { statusMeta } from '@/lib/appointments/status';
import { priceAt } from '@/lib/locations/prices';
import { formatPriceBRL } from '@/lib/whatsapp';
import { useToast } from '../ui/Toast';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';

const PAYMENT_METHODS: string[] = [...PAYMENT_OPTIONS, PAYMENT_UNDECIDED];

const optionClass = (on: boolean) =>
  `rounded-xl border text-caption font-semibold text-left transition-ui focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-wine-700 ${
    on ? 'bg-wine-700 text-white border-wine-700' : 'bg-surface text-muted border-line hover:border-wine-700/40'
  }`;

/**
 * EDITAR UM HORÁRIO — a mesma janela em Agendamentos e na Agenda.
 *
 * Junta o que cada tela tinha de melhor: da lista veio a duração que se pode
 * ajustar à mão (a Agenda recalculava pela soma dos serviços e desfazia, sem
 * avisar, um encaixe mais curto ou mais longo); da Agenda veio a situação, que
 * permite corrigir um toque errado depois que o "Desfazer" some, e o serviço
 * desativado que continua aparecendo quando já está no horário.
 *
 * A situação NÃO é gravada junto com os outros campos: ela passa pelas mesmas
 * ações dos botões do horário (`statusChangeSteps`), que limpam o motivo do
 * cancelamento, as marcas da recepção e o evento do Google Agenda, e desfazem a
 * comanda quando o horário deixa de estar finalizado.
 *
 * Quem usa dá uma `key` nova a cada abertura (o id do horário): a janela nasce
 * sempre com os dados dele.
 */
export const EditAppointmentModal: React.FC<{
  /** O horário sendo editado. null = janela fechada. */
  appointment: Appointment | null;
  onClose: () => void;
  professionalId: string;
  services: Service[];
  /** Vários locais: o local em que cai um atendimento marcado numa data (decide o preço). */
  placeIdOn?: (iso: string) => string | null;
  /** Vários locais: o nome de um local. */
  placeNameOf?: (locationId: string | null) => string | null;
  /** Tela de onde veio, para a trilha ("Agendamentos", "Agenda"). */
  origin?: string;
  /** Salvou: quem guarda uma cópia da lista atualiza na hora. */
  onSaved?: (appointmentId: string, patch: Partial<Appointment>) => void;
  /** Produtos lançados na comanda deste horário: voltam ao estoque se ele deixar de estar finalizado. */
  comandaSaleIds?: string[];
}> = ({ appointment, onClose, professionalId, services, placeIdOn, placeNameOf, origin = 'Agendamentos', onSaved, comandaSaleIds = [] }) => {
  const router = useRouter();
  const { success, error } = useToast();

  const initialIds = useMemo(() => (appointment ? serviceIdsOf(appointment) : []), [appointment]);
  const [serviceIds, setServiceIds] = useState<string[]>(initialIds);
  const [date, setDate] = useState(appointment?.date || '');
  const [time, setTime] = useState(appointment?.start_time.substring(0, 5) || '');
  const [duration, setDuration] = useState<number>(() => (appointment ? appointmentDurationMin(appointment) || 60 : 60));
  const [notes, setNotes] = useState(appointment?.notes || '');
  const [paymentMethod, setPaymentMethod] = useState(appointment?.payment_method || '');
  const [status, setStatus] = useState<AppointmentStatus>(appointment?.status || 'pending');
  const [saving, setSaving] = useState(false);

  // Os serviços à venda, mais os que já estão no horário mesmo desativados.
  const available = useMemo(
    () => services.filter(s => s.is_active || initialIds.includes(s.id)),
    [services, initialIds],
  );
  const selected = available.filter(s => serviceIds.includes(s.id));

  // Sem trocar o dia, o atendimento fica no local em que já estava; trocando,
  // vale o local do dia novo (e o preço de lá).
  const placeId = appointment && date === appointment.date
    ? appointment.location_id ?? null
    : (date ? placeIdOn?.(date) ?? null : null);
  const placeName = placeNameOf?.(placeId) ?? null;
  const totalCents = sumPriceCents(selected, placeId);

  const toggleService = (id: string) => {
    setServiceIds(prev => {
      const next = prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id];
      // Trocou o serviço: a duração volta a ser a soma deles (dá para ajustar em seguida).
      const sum = sumDurationMinutes(available.filter(s => next.includes(s.id)));
      if (sum > 0) setDuration(sum);
      return next;
    });
  };

  // Tirar de "Finalizado" desfaz a comanda: a janela avisa antes de salvar.
  const leavingCompleted = appointment?.status === 'completed' && status !== 'completed';

  // Forma de pagamento antiga, escrita de outro jeito: continua aparecendo.
  const legacyPayment = paymentMethod && !PAYMENT_METHODS.includes(paymentMethod) ? paymentMethod : '';

  const save = async () => {
    if (!appointment) return;
    if (serviceIds.length === 0) { error('Atenção', 'Selecione ao menos um serviço.'); return; }
    if (!date || !time) { error('Atenção', 'Informe a data e o horário de início.'); return; }
    setSaving(true);
    try {
      const startTime = `${time}:00`;
      const endTime = `${addMinutesToTime(time, duration)}:00`;
      const res = await updateAppointmentAction(appointment.id, professionalId, {
        serviceId: serviceIds[0],
        serviceIds,
        date,
        startTime,
        endTime,
        notes: notes || '',
        // Só manda o que mudou: não reescreve o que a cliente escolheu ao marcar.
        ...(paymentMethod !== (appointment.payment_method || '') && { paymentMethod }),
      });
      if (!res.success) {
        error('Falha', res.error || 'Não foi possível salvar as alterações.');
        return;
      }
      let patch: Partial<Appointment> = res.appointment ?? {
        date, start_time: startTime, end_time: endTime,
        service_id: serviceIds[0], service_ids: serviceIds.length > 1 ? serviceIds : null,
        notes: notes || null, payment_method: paymentMethod || null,
      };

      // A situação vem depois dos outros campos e pelo caminho dos botões do
      // horário. (Depois, e não antes: ao cancelar, o evento do Google Agenda é
      // apagado por último e não volta a ser criado pela gravação dos campos.)
      for (const step of statusChangeSteps(appointment.status, status)) {
        const moved = step.via === 'reopen'
          ? await reopenComandaAction(professionalId, appointment.id, { status: step.status, saleIds: comandaSaleIds })
          : await updateAppointmentStatusAction(appointment.id, professionalId, step.status);
        if (!moved.success) {
          // Os outros campos já foram gravados: a tela mostra o que ficou valendo.
          onSaved?.(appointment.id, patch);
          error('A situação não mudou', `${moved.error || 'Não foi possível trocar a situação.'} As outras alterações foram salvas.`);
          router.refresh();
          return;
        }
        const fresh = 'appointment' in moved ? moved.appointment : undefined;
        patch = {
          ...patch,
          ...(fresh ?? { status: step.status, ...(step.via === 'status' && { cancellation_reason: null }) }),
        };
      }
      onSaved?.(appointment.id, patch);
      success('Agendamento atualizado!', 'As alterações foram salvas.');
      onClose();
      router.refresh();
    } catch {
      error('Erro', 'Falha ao salvar o agendamento.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={!!appointment}
      onClose={onClose}
      busy={saving}
      trail={[origin, 'Editar']}
      title="Editar agendamento"
      footer={
        <>
          <Button type="button" variant="secondary" onClick={onClose} disabled={saving}>Cancelar</Button>
          <Button type="button" onClick={save} loading={saving}>Salvar alterações</Button>
        </>
      }
    >
      {appointment && (
        <div className="space-y-4">
          <p className="text-body-sm text-muted">Cliente: <strong className="text-heading">{appointment.client_name}</strong></p>

          <div>
            <p className="mono-micro text-faint mb-1.5">Serviços * <span className="text-faint normal-case font-medium">(pode escolher mais de um)</span></p>
            <div className="grid grid-cols-1 gap-1.5">
              {available.map(s => {
                const on = serviceIds.includes(s.id);
                return (
                  <button key={s.id} type="button" aria-pressed={on} onClick={() => toggleService(s.id)}
                    className={`flex items-center justify-between gap-3 py-2.5 px-3 ${optionClass(on)}`}>
                    <span className="min-w-0 truncate">{s.name} · {s.duration_minutes} min{!s.is_active ? ' · desativado' : ''}</span>
                    <span className={`num shrink-0 ${on ? 'text-white/90' : 'text-faint'}`}>{formatPriceBRL(priceAt(s, placeId))}</span>
                  </button>
                );
              })}
            </div>
            {serviceIds.length > 0 ? (
              <p className="num text-caption font-bold text-accent mt-1.5">Total: {formatPriceBRL(totalCents)}</p>
            ) : (
              <p className="text-caption font-medium text-danger mt-1.5">Selecione pelo menos um serviço.</p>
            )}
            {placeName && (
              <p className="mt-1 flex items-center gap-1 text-caption text-faint">
                <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden />
                Valores de {placeName}, o local deste atendimento.
              </p>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="min-w-0">
              <label htmlFor="editar-data" className="mono-micro text-faint block mb-1.5">Data *</label>
              <input id="editar-data" type="date" value={date} onChange={(e) => setDate(e.target.value)} className="field-input" />
            </div>
            <div className="min-w-0">
              <label htmlFor="editar-inicio" className="mono-micro text-faint block mb-1.5">Início *</label>
              <input id="editar-inicio" type="time" value={time} onChange={(e) => setTime(e.target.value)} className="field-input" />
            </div>
          </div>

          <div>
            <label htmlFor="editar-duracao" className="mono-micro text-faint block mb-1.5">Duração (min) *</label>
            <input id="editar-duracao" type="number" min={5} step={5} value={duration}
              onChange={(e) => setDuration(Math.max(5, parseInt(e.target.value, 10) || 0))}
              className="field-input" />
            {time && duration > 0 && (
              <span className="text-caption text-faint mt-1 block">
                Ocupa <strong className="text-ink">{time}</strong> → <strong className="text-ink">{addMinutesToTime(time, duration)}</strong>. Vale só para este horário.
              </span>
            )}
          </div>

          <div>
            <p className="mono-micro text-faint mb-1.5">Forma de pagamento</p>
            <div className="grid grid-cols-2 gap-2">
              {PAYMENT_METHODS.map(method => {
                const on = paymentMethod === method;
                return (
                  <button key={method} type="button" aria-pressed={on}
                    onClick={() => setPaymentMethod(on ? '' : method)}
                    className={`py-2.5 px-3 ${optionClass(on)}`}>
                    {method}
                  </button>
                );
              })}
            </div>
            {legacyPayment && (
              <p className="text-caption text-faint mt-1.5">Registrado hoje: <strong className="text-ink">{legacyPayment}</strong>. Toque numa opção para trocar.</p>
            )}
          </div>

          <div>
            <label htmlFor="editar-situacao" className="mono-micro text-faint block mb-1.5">Situação</label>
            <div className="relative">
              <select id="editar-situacao" value={status} onChange={(e) => setStatus(e.target.value as AppointmentStatus)}
                className="field-input appearance-none pr-9 cursor-pointer">
                {STATUS_ORDER.map(st => <option key={st} value={st}>{statusMeta(st).label}</option>)}
              </select>
              <ChevronDown className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 text-faint" aria-hidden />
            </div>
            <span className="text-caption text-faint mt-1 block">
              Serve para corrigir um toque errado. Para finalizar com a forma de pagamento ou cancelar avisando no WhatsApp, use os botões do horário.
            </span>
            {leavingCompleted && comandaSaleIds.length > 0 && (
              <span role="status" className="text-caption text-warning font-semibold mt-1.5 block">
                {comandaSaleIds.length === 1
                  ? 'Este atendimento tem 1 produto na comanda. Ao deixar de estar finalizado, a venda dele é desfeita e o produto volta para o estoque.'
                  : `Este atendimento tem ${comandaSaleIds.length} produtos na comanda. Ao deixar de estar finalizado, as vendas deles são desfeitas e os produtos voltam para o estoque.`}
              </span>
            )}
          </div>

          <div>
            <label htmlFor="editar-obs" className="mono-micro text-faint block mb-1.5">Observações</label>
            <textarea id="editar-obs" value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} placeholder="Opcional"
              className="field-input resize-y" />
          </div>
        </div>
      )}
    </Modal>
  );
};

export default EditAppointmentModal;
