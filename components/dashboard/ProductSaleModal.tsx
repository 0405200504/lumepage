'use client';

import React, { useState } from 'react';
import { PAYMENT_METHODS as PAYMENT_OPTIONS } from '@/lib/payment';
import { useRouter } from 'next/navigation';
import type { Client, Product } from '@/types/database';
import { sellProductsAction } from '@/app/actions/products';
import { brl } from '@/lib/format';
import { useToast } from '../ui/Toast';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { Field } from '../ui/Field';
import { ProductPicker, initialCart, cartItems, cartTotalCents, cartUnits, type Cart } from './ProductPicker';

/** As mesmas formas do agendamento, para os relatórios somarem juntos. */
const PAYMENT_METHODS: string[] = [...PAYMENT_OPTIONS];

const pad = (n: number) => String(n).padStart(2, '0');
const todayISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

interface ProductSaleModalProps {
  open: boolean;
  onClose: () => void;
  professionalId: string;
  products: Product[];
  clients: Client[];
  /** Produto que já entra na venda com 1 unidade (botão "Vender" da linha). */
  initialProductId?: string | null;
  /** Dia sugerido para a venda. Padrão: hoje. */
  initialDate?: string;
}

/**
 * REGISTRAR VENDA DE PRODUTO.
 *
 * A venda acontece no balcão, com a cliente esperando: a janela é uma lista de
 * produtos com um "+" em cada um. Tocou, entrou na venda; tocou de novo, soma
 * mais um. Cliente e forma de pagamento são opcionais — quem só quer que o
 * dinheiro apareça no faturamento registra em dois toques.
 *
 * O preço de cada linha pode ser trocado na hora (desconto, promoção): a venda
 * guarda o valor cobrado, não o do catálogo. A lista é a mesma da comanda
 * (ProductPicker).
 *
 * Quem usa dá uma `key` nova a cada abertura: a janela nasce sempre limpa, sem
 * efeito para "zerar" o formulário.
 */
export const ProductSaleModal: React.FC<ProductSaleModalProps> = ({
  open, onClose, professionalId, products, clients, initialProductId, initialDate,
}) => {
  const router = useRouter();
  const { success, error } = useToast();

  const [cart, setCart] = useState<Cart>(() => initialCart(products, initialProductId));
  const [clientName, setClientName] = useState('');
  const [payment, setPayment] = useState('');
  const [date, setDate] = useState(() => (initialDate && initialDate <= todayISO() ? initialDate : todayISO()));
  const [saving, setSaving] = useState(false);

  const totalCents = cartTotalCents(cart);
  const units = cartUnits(cart);
  const hasItems = units > 0;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hasItems) { error('Escolha um produto', 'Toque no + do produto que foi vendido.'); return; }
    setSaving(true);
    try {
      // Nome igual ao de uma cliente cadastrada liga a venda à ficha dela.
      const typed = clientName.trim();
      const match = typed ? clients.find(c => fold(c.name) === fold(typed)) : undefined;
      const res = await sellProductsAction(professionalId, {
        items: cartItems(cart),
        clientId: match?.id ?? null,
        clientName: typed || null,
        paymentMethod: payment || null,
        date,
      });
      if (!res.success) { error('Não foi possível registrar', res.error || 'Tente novamente.'); return; }
      success('Venda registrada', `${brl(totalCents)} ${date === todayISO() ? 'no faturamento de hoje' : 'no faturamento'}.`);
      onClose();
      router.refresh();
    } catch {
      error('Erro', 'Não foi possível registrar a venda.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      busy={saving}
      title="Registrar venda"
      footer={
        <div className="flex w-full items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-caption text-n-500">
              {units > 0 ? `${units} ${units === 1 ? 'item' : 'itens'}` : 'Total'}
            </p>
            <p className="num text-h3 text-heading leading-tight">{brl(totalCents)}</p>
          </div>
          <Button type="submit" form="venda-produto-form" loading={saving} disabled={!hasItems}>
            Registrar venda
          </Button>
        </div>
      }
    >
      <form id="venda-produto-form" onSubmit={submit} className="space-y-5">
        <div>
          <p className="text-caption font-semibold text-n-600 mb-2">O que foi vendido</p>
          <ProductPicker products={products} cart={cart} onChange={setCart} />
        </div>

        <Field label="Cliente" hint="Opcional. Com o nome de uma cliente cadastrada, a compra entra no histórico dela.">
          <input
            list="venda-produto-clientes"
            value={clientName}
            onChange={(e) => setClientName(e.target.value)}
            placeholder="Quem comprou"
            autoComplete="off"
            className="field-input"
          />
        </Field>
        <datalist id="venda-produto-clientes">
          {clients.slice(0, 500).map(c => <option key={c.id} value={c.name} />)}
        </datalist>

        <div>
          <p className="text-caption font-semibold text-n-600 mb-2">Forma de pagamento</p>
          <div className="flex flex-wrap gap-2">
            {PAYMENT_METHODS.map((m) => {
              const on = payment === m;
              return (
                <button
                  key={m}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setPayment(on ? '' : m)}
                  className={`h-10 px-4 rounded-full text-caption font-semibold transition-ui focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-wine-700 ${
                    on ? 'bg-wine-700 text-white' : 'bg-n-100 text-n-700 hover:bg-n-150'
                  }`}
                >
                  {m}
                </button>
              );
            })}
          </div>
        </div>

        <Field label="Dia da venda">
          <input
            type="date"
            required
            max={todayISO()}
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="field-input"
          />
        </Field>
      </form>
    </Modal>
  );
};

export default ProductSaleModal;
