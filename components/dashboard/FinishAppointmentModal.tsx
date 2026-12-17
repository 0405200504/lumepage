'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import type { Appointment, Product, Service } from '@/types/database';
import { PAYMENT_METHODS, paymentKey } from '@/lib/payment';
import { closeComandaAction, reopenComandaAction } from '@/app/actions/comanda';
import { resolveAppointmentServices, sumPriceCents, formatServiceNames } from '@/lib/appointments/services';
import { brl } from '@/lib/format';
import { isSellable } from '@/lib/products/stock';
import { useToast } from '../ui/Toast';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { ProductPicker, cartItems, cartTotalCents, cartUnits, type Cart } from './ProductPicker';

interface FinishAppointmentModalProps {
  /** O atendimento sendo finalizado. null = janela fechada. */
  appointment: Appointment | null;
  onClose: () => void;
  professionalId: string;
  services: Service[];
  /** Catálogo de produtos. Sem nenhum à venda, a janela só pergunta como foi pago. */
  products?: Product[];
  /** Tela de onde veio, para a trilha ("Agendamentos", "Agenda"). */
  origin?: string;
  /**
   * O status mudou (finalizou, ou desfez a finalização): quem guarda uma cópia
   * local da lista atualiza na hora, sem esperar o servidor.
   */
  onChanged?: (appointmentId: string, patch: Partial<Appointment>) => void;
}

const optionClass = (on: boolean) =>
  `py-2.5 px-3 rounded-xl text-caption font-semibold border transition-ui text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-wine-700 ${
    on ? 'bg-wine-700 text-white border-wine-700' : 'bg-white text-n-600 border-n-200 hover:border-wine-700/40'
  }`;

/**
 * FINALIZAR ATENDIMENTO — a comanda.
 *
 * É a hora em que a cliente está de saída: a janela pergunta como foi pago e,
 * para quem vende produto, se ela vai levar algum. Respondeu que sim, os
 * produtos entram ali mesmo e fecham junto com o serviço: um total, uma forma
 * de pagamento, um toque em "Finalizar".
 *
 * Quem não tem produto à venda vê a janela de sempre, só com o pagamento.
 *
 * Quem usa dá uma `key` nova a cada abertura (o id do atendimento): a janela
 * nasce sempre limpa, sem efeito para "zerar" o formulário.
 */
export const FinishAppointmentModal: React.FC<FinishAppointmentModalProps> = ({
  appointment, onClose, professionalId, services, products = [], origin = 'Agendamentos', onChanged,
}) => {
  const router = useRouter();
  const { success, error } = useToast();

  // Já vem marcado o que a cliente escolheu ao agendar, se ela escolheu.
  const [payment, setPayment] = useState(() =>
    appointment && paymentKey(appointment.payment_method) ? (appointment.payment_method || '') : '');
  const [takes, setTakes] = useState(false);
  const [cart, setCart] = useState<Cart>({});
  const [busy, setBusy] = useState(false);

  const sellsProducts = products.some(isSellable);
  const apptServices = appointment ? resolveAppointmentServices(appointment, services) : [];
  const serviceLabel = formatServiceNames(apptServices) || appointment?.service?.name || 'Serviço';
  // O serviço entra pelo preço do local em que o atendimento foi marcado.
  const serviceCents = sumPriceCents(apptServices, appointment?.location_id);
  const productsCents = takes ? cartTotalCents(cart) : 0;
  const units = takes ? cartUnits(cart) : 0;

  const finish = async () => {
    if (!appointment) return;
    if (takes && units === 0) {
      error('Escolha o produto', 'Toque no + do produto que vai junto, ou marque "Não".');
      return;
    }
    const app = appointment;
    setBusy(true);
    try {
      const res = await closeComandaAction(professionalId, app.id, {
        paymentMethod: payment || null,
        items: takes ? cartItems(cart) : [],
      });
      if (!res.success) { error('Falha', res.error || 'Não foi possível finalizar o atendimento.'); return; }

      const saleIds = (res.sales || []).map(s => s.id);
      const undo = async () => {
        const back = await reopenComandaAction(professionalId, app.id, { status: app.status, saleIds });
        if (!back.success) { error('Falha', back.error || 'Não foi possível desfazer.'); return; }
        onChanged?.(app.id, { status: app.status });
        router.refresh();
      };
      onChanged?.(app.id, { status: 'completed', ...(payment ? { payment_method: payment } : {}) });
      onClose();
      if (units > 0) {
        success(
          'Atendimento finalizado',
          `Comanda de ${brl(serviceCents + productsCents)}: serviço e ${units} ${units === 1 ? 'produto' : 'produtos'}.`,
          { actionLabel: 'Desfazer', onAction: undo },
        );
      } else {
        success('Atualizado!', 'Status do agendamento alterado.', { actionLabel: 'Desfazer', onAction: undo });
      }
      router.refresh();
    } catch {
      error('Erro', 'Ocorreu uma falha ao enviar solicitação.');
    } finally {
      setBusy(false);
    }
  };

  const paymentOptions = (
    <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Forma de pagamento">
      {PAYMENT_METHODS.map(method => {
        const on = payment === method;
        return (
          <button key={method} type="button" role="radio" aria-checked={on}
            onClick={() => setPayment(on ? '' : method)} className={optionClass(on)}>
            {method}
          </button>
        );
      })}
    </div>
  );

  // Sem produto à venda: a janela de sempre.
  if (!sellsProducts) {
    return (
      <Modal
        open={!!appointment}
        onClose={onClose}
        busy={busy}
        trail={[origin, 'Finalizar']}
        title="Como foi pago?"
        footer={
          <>
            <Button variant="secondary" onClick={onClose} disabled={busy}>Cancelar</Button>
            <Button onClick={finish} loading={busy}>Finalizar atendimento</Button>
          </>
        }
      >
        {appointment && (
          <div className="space-y-3">
            <p className="text-body-sm text-n-600">
              {appointment.client_name} · {serviceLabel}
            </p>
            {paymentOptions}
            <p className="text-caption text-n-500">
              Com a forma de pagamento, o financeiro desconta a taxa da maquininha. Se não souber agora, finalize assim mesmo e informe depois em Editar.
            </p>
          </div>
        )}
      </Modal>
    );
  }

  return (
    <Modal
      open={!!appointment}
      onClose={onClose}
      busy={busy}
      trail={[origin, 'Finalizar']}
      title="Finalizar atendimento"
      footer={
        <div className="flex w-full items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-caption text-n-500">
              {units > 0 ? `Serviço + ${units} ${units === 1 ? 'produto' : 'produtos'}` : 'Total'}
            </p>
            <p className="num text-h3 text-heading leading-tight" aria-live="polite">{brl(serviceCents + productsCents)}</p>
          </div>
          <Button onClick={finish} loading={busy}>Finalizar atendimento</Button>
        </div>
      }
    >
      {appointment && (
        <div className="space-y-5">
          {/* O atendimento: quem, o quê e quanto. */}
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-body-sm font-semibold text-heading truncate">{appointment.client_name}</p>
              <p className="text-caption text-n-500">{serviceLabel}</p>
            </div>
            {serviceCents > 0 && (
              <span className="num text-body-sm font-semibold text-heading shrink-0">{brl(serviceCents)}</span>
            )}
          </div>

          {/* A pergunta da comanda. */}
          <div>
            <p id="comanda-produto" className="text-caption font-semibold text-n-600 mb-2">Vai levar algum produto?</p>
            <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-labelledby="comanda-produto">
              <button type="button" role="radio" aria-checked={!takes} onClick={() => setTakes(false)} className={optionClass(!takes)}>
                Não
              </button>
              <button type="button" role="radio" aria-checked={takes} onClick={() => setTakes(true)} className={optionClass(takes)}>
                Sim
              </button>
            </div>
            {takes && (
              <div className="mt-3">
                <ProductPicker products={products} cart={cart} onChange={setCart} idPrefix="comanda-preco" />
              </div>
            )}
          </div>

          <div>
            <p className="text-caption font-semibold text-n-600 mb-2">Como foi pago?</p>
            {paymentOptions}
            <p className="mt-2 text-caption text-n-500">
              {units > 0
                ? 'Vale para o serviço e para os produtos. Se não souber agora, finalize assim mesmo e informe depois em Editar.'
                : 'Com a forma de pagamento, o financeiro desconta a taxa da maquininha. Se não souber agora, finalize assim mesmo e informe depois em Editar.'}
            </p>
          </div>
        </div>
      )}
    </Modal>
  );
};

export default FinishAppointmentModal;
