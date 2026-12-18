'use client';

import React from 'react';
import { Ban, Bell, Check, CheckCircle, DoorOpen, MapPin, MessageCircle, Pencil, Trash2, UserCheck, X } from 'lucide-react';
import type { Appointment, ProductSale, Service } from '@/types/database';
import { appointmentStatusMeta } from '@/lib/appointments/status';
import { appointmentKind } from '@/lib/appointments/agenda-kinds';
import { appointmentActionFlags, appointmentDurationMin } from '@/lib/appointments/row-actions';
import { resolveAppointmentServices, sumPriceCents } from '@/lib/appointments/services';
import { priceAt } from '@/lib/locations/prices';
import { productSaleRevenueCents } from '@/lib/finance';
import { paymentKey } from '@/lib/payment';
import { formatPriceBRL } from '@/lib/whatsapp';
import { formatPhoneBR } from '@/lib/whatsapp/inbox-shared';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { StatusPill } from '../ui/StatusPill';
import { KIND_ICON } from './agendaKindIcon';
import type { AppointmentActions } from './useAppointmentActions';

const WEEKDAYS = ['Domingo', 'Segunda-feira', 'Terça-feira', 'Quarta-feira', 'Quinta-feira', 'Sexta-feira', 'Sábado'];
const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

/** "Hoje, sexta-feira, 18 de dezembro" — o dia do horário, por extenso. */
function dayLabel(iso: string, todayISO: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  const base = `${WEEKDAYS[date.getDay()]}, ${d} de ${MONTHS[m - 1]}`;
  const withYear = iso.slice(0, 4) === todayISO.slice(0, 4) ? base : `${base} de ${y}`;
  if (iso === todayISO) return `Hoje, ${withYear.charAt(0).toLowerCase()}${withYear.slice(1)}`;
  return withYear;
}

const toggleClass = (on: boolean, onClass: string) =>
  `tap inline-flex items-center justify-center gap-1.5 h-11 px-3.5 text-caption font-semibold rounded-full border transition-ui disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-wine-700 ${
    on ? onClass : 'bg-surface text-ink border-line hover:bg-surface-2'
  }`;

/**
 * A FICHA DO HORÁRIO — tudo de um agendamento, sem sair da Agenda.
 *
 * Tocar num bloco da grade abre esta ficha: quem é, o contato, o que vai
 * fazer, quanto custa, como paga, o que foi anotado, e todas as ações que a
 * aba Agendamentos tem (confirmar, finalizar com a comanda, falta, cancelar
 * avisando, lembrete, conversa, editar, excluir) e as marcas da recepção.
 *
 * As regras são as mesmas da lista: `appointmentActionFlags` decide o que
 * aparece e `useAppointmentActions` faz. No celular a ficha sobe de baixo; no
 * computador é uma janela no centro.
 */
export const AppointmentSheet: React.FC<{
  /** O horário aberto. null = ficha fechada. */
  appointment: Appointment | null;
  onClose: () => void;
  services: Service[];
  /** Produtos que saíram na comanda deste atendimento. */
  comanda?: ProductSale[];
  /** Vários locais: onde é o atendimento. */
  placeName?: string | null;
  /** Vários locais: o horário está num local diferente do que ela atende naquele dia. */
  placeIsUnusual?: boolean;
  receptionOn?: boolean;
  /** Botão "Chegou" ligado. Sem ele, vale `receptionOn`. */
  arrivalOn?: boolean;
  todayISO: string;
  actions: AppointmentActions;
  reception: {
    busyId: string | null;
    setArrived: (a: Appointment, arrived: boolean) => void;
    setClientConfirmed: (a: Appointment, confirmed: boolean) => void;
  };
  onEdit: (a: Appointment) => void;
  onFinish: (a: Appointment) => void;
  /** Tela de onde veio, para a trilha. */
  origin?: string;
}> = ({
  appointment: a, onClose, services, comanda = [], placeName, placeIsUnusual, receptionOn = false, arrivalOn, todayISO,
  actions, reception, onEdit, onFinish, origin = 'Agenda',
}) => {
  if (!a) return null;

  const meta = appointmentStatusMeta(a, receptionOn);
  const kind = appointmentKind(a, receptionOn);
  const KindIcon = KIND_ICON[kind];
  const flags = appointmentActionFlags(a, { receptionOn, arrivalOn, todayISO });
  const busy = actions.busyId === a.id;
  const receptionBusy = reception.busyId === a.id;

  const apptServices = resolveAppointmentServices(a, services);
  const serviceCents = sumPriceCents(apptServices, a.location_id);
  const productsCents = comanda.reduce((sum, sale) => sum + productSaleRevenueCents(sale), 0);
  const lines = apptServices.length + comanda.length;
  const paid = paymentKey(a.payment_method) ? a.payment_method : null;

  const primary = flags.confirm ? (
    <Button type="button" className="flex-1 sm:flex-none" loading={busy} leadingIcon={<Check className="h-[18px] w-[18px]" />}
      onClick={() => { void actions.changeStatus(a, 'confirmed', { undoTo: a.status }); }}>
      Confirmar
    </Button>
  ) : flags.finish ? (
    <Button type="button" className="flex-1 sm:flex-none" disabled={busy} leadingIcon={<CheckCircle className="h-[18px] w-[18px]" />}
      onClick={() => onFinish(a)}>
      Finalizar
    </Button>
  ) : null;

  return (
    <Modal
      open
      onClose={onClose}
      trail={[origin, 'Horário']}
      title={a.client_name}
      wrapTitle
      footer={
        <div className="flex w-full items-center gap-2 sm:justify-end">
          <Button type="button" variant="secondary" className="flex-1 sm:flex-none" disabled={busy}
            leadingIcon={<Pencil className="h-4 w-4" />} onClick={() => onEdit(a)}>
            Editar
          </Button>
          {primary}
        </div>
      }
    >
      {/* select-text: dentro da Agenda (que trava a seleção por causa do arrastar) o WhatsApp
          e as observações da ficha continuam podendo ser copiados. */}
      <div className="space-y-5 select-text">
        {/* Quando, e em que pé está. A cor é a mesma do bloco na grade. */}
        <div className="flex items-start gap-3">
          <span className="ag ag-soft ag-text h-11 w-11 shrink-0 inline-flex items-center justify-center rounded-2xl" data-kind={kind} aria-hidden>
            <KindIcon className="h-5 w-5" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-label font-semibold text-heading">{dayLabel(a.date, todayISO)}</p>
            <p className="num text-body-sm text-muted">
              {a.start_time.substring(0, 5)}–{a.end_time.substring(0, 5)} · {appointmentDurationMin(a)} min
            </p>
            {placeName && (
              <p className={`mt-1 flex items-center gap-1 text-caption font-semibold ${placeIsUnusual ? 'text-warning' : 'text-muted'}`}>
                <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden />
                <span className="min-w-0 truncate">{placeName}</span>
              </p>
            )}
            <StatusPill tone={meta.tone} className="mt-2">{meta.label}</StatusPill>
          </div>
        </div>

        {/* Recepção (opcional): liga/desliga — um toque errado se corrige no mesmo botão. */}
        {(flags.toggleClientConfirmed || flags.toggleArrived) && (
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label={`Recepção de ${a.client_name}`}>
            {flags.toggleClientConfirmed && (
              <button type="button" aria-pressed={!!a.client_confirmed_at} disabled={receptionBusy}
                onClick={() => reception.setClientConfirmed(a, !a.client_confirmed_at)}
                className={toggleClass(!!a.client_confirmed_at, 'bg-success-bg text-success border-success-border')}>
                <UserCheck className="h-4 w-4" aria-hidden /> Cliente confirmou
              </button>
            )}
            {flags.toggleArrived && (
              <button type="button" aria-pressed={!!a.arrived_at} disabled={receptionBusy}
                onClick={() => reception.setArrived(a, !a.arrived_at)}
                className={toggleClass(!!a.arrived_at, 'bg-[color:var(--color-signal-bg)] text-[color:var(--color-signal-ink)] border-transparent')}>
                <DoorOpen className="h-4 w-4" aria-hidden /> Chegou
              </button>
            )}
          </div>
        )}

        {/* Contato */}
        <section>
          <p className="mono-micro text-faint mb-1.5">Contato</p>
          <p className="num text-body-sm text-heading">{formatPhoneBR(a.client_whatsapp)}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button type="button" variant="secondary" size="sm" leadingIcon={<MessageCircle className="h-4 w-4" />}
              onClick={() => actions.openChat(a)}>
              Conversar
            </Button>
            {flags.reminder && (
              <Button type="button" variant="secondary" size="sm" leadingIcon={<Bell className="h-4 w-4" />}
                onClick={() => actions.sendReminder(a)}>
                Enviar lembrete
              </Button>
            )}
          </div>
        </section>

        {/* O que vai fazer e quanto custa (no preço do local do atendimento). */}
        <section>
          <p className="mono-micro text-faint mb-1.5">{apptServices.length > 1 ? 'Serviços' : 'Serviço'}</p>
          <ul className="space-y-1.5">
            {apptServices.length === 0 && (
              <li className="text-body-sm text-ink">{a.service?.name || 'Serviço'}</li>
            )}
            {apptServices.map(s => (
              <li key={s.id} className="flex items-baseline justify-between gap-3 text-body-sm">
                <span className="min-w-0 text-ink">{s.name} <span className="num text-faint">· {s.duration_minutes} min</span></span>
                <span className="num shrink-0 text-muted">{formatPriceBRL(priceAt(s, a.location_id))}</span>
              </li>
            ))}
            {/* O que a cliente levou na comanda deste atendimento. */}
            {comanda.map(sale => (
              <li key={sale.id} className="flex items-baseline justify-between gap-3 text-body-sm">
                <span className="min-w-0 text-ink">+ {sale.quantity > 1 ? `${sale.quantity}× ` : ''}{sale.product_name}</span>
                <span className="num shrink-0 text-muted">{formatPriceBRL(productSaleRevenueCents(sale))}</span>
              </li>
            ))}
          </ul>
          {lines > 1 && (
            <p className="mt-2 pt-2 border-t border-line flex items-baseline justify-between gap-3 text-body-sm font-semibold text-heading">
              <span>Total</span>
              <span className="num">{formatPriceBRL(serviceCents + productsCents)}</span>
            </p>
          )}
          <p className="mt-2 text-caption text-faint">
            Pagamento: <span className="font-semibold text-ink">{paid || 'ainda não informado'}</span>
          </p>
        </section>

        {a.notes && (
          <section>
            <p className="mono-micro text-faint mb-1.5">Observações</p>
            <p className="text-body-sm text-ink border-l-2 border-wine-200 pl-3 whitespace-pre-line break-words">{a.notes}</p>
          </section>
        )}

        {a.cancellation_reason && (
          <section>
            <p className="mono-micro text-faint mb-1.5">Motivo do cancelamento</p>
            <p className="text-body-sm text-ink break-words">{a.cancellation_reason}</p>
          </section>
        )}

        {/* As ações menos comuns ficam aqui embaixo, longe do botão principal. */}
        <section className="pt-1">
          <p className="mono-micro text-faint mb-1.5">Outras ações</p>
          <div className="flex flex-wrap gap-2">
            {flags.noShow && (
              <Button type="button" variant="secondary" size="sm" disabled={busy} leadingIcon={<Ban className="h-4 w-4" />}
                onClick={async () => { if (await actions.changeStatus(a, 'no_show', { undoTo: a.status })) onClose(); }}>
                Marcar falta
              </Button>
            )}
            {flags.cancel && (
              <Button type="button" variant="secondary" size="sm" disabled={busy} leadingIcon={<X className="h-4 w-4" />}
                onClick={() => actions.askCancel(a)}>
                Cancelar
              </Button>
            )}
            <Button type="button" variant="secondary" size="sm" disabled={busy} leadingIcon={<Trash2 className="h-4 w-4" />}
              onClick={async () => { if (await actions.remove(a)) onClose(); }}>
              Excluir
            </Button>
          </div>
          <p className="mt-2 text-caption text-faint">
            Excluir manda para a lixeira: dá para desfazer na hora ou restaurar depois, na lista.
          </p>
        </section>
      </div>
    </Modal>
  );
};

export default AppointmentSheet;
