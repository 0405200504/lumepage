'use client';

import React, { useMemo, useState } from 'react';
import { PAYMENT_METHODS as PAYMENT_OPTIONS } from '@/lib/payment';
import { useRouter } from 'next/navigation';
import { Minus, Plus } from 'lucide-react';
import type { Client, Product } from '@/types/database';
import { sellProductsAction } from '@/app/actions/products';
import { brl } from '@/lib/format';
import { useToast } from '../ui/Toast';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { Field } from '../ui/Field';
import { SearchField } from '../ui/SearchField';

/** As mesmas formas do agendamento, para os relatórios somarem juntos. */
const PAYMENT_METHODS: string[] = [...PAYMENT_OPTIONS];

const pad = (n: number) => String(n).padStart(2, '0');
const todayISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const toMoney = (cents: number) => (cents / 100).toFixed(2).replace('.', ',');
const fromMoney = (v: string) => parseInt(v.replace(/\D/g, ''), 10) || 0;
const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

interface CartLine { quantity: number; price: string }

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

/** Estado inicial da venda: vazia, ou já com o produto da linha tocada. */
const initialCart = (products: Product[], productId?: string | null): Record<string, CartLine> => {
  const first = productId ? products.find(p => p.id === productId) : undefined;
  return first ? { [first.id]: { quantity: 1, price: toMoney(first.price_cents) } } : {};
};

/**
 * REGISTRAR VENDA DE PRODUTO.
 *
 * A venda acontece no balcão, com a cliente esperando: a janela é uma lista de
 * produtos com um "+" em cada um. Tocou, entrou na venda; tocou de novo, soma
 * mais um. Cliente e forma de pagamento são opcionais — quem só quer que o
 * dinheiro apareça no faturamento registra em dois toques.
 *
 * O preço de cada linha pode ser trocado na hora (desconto, promoção): a venda
 * guarda o valor cobrado, não o do catálogo.
 *
 * Quem usa dá uma `key` nova a cada abertura: a janela nasce sempre limpa, sem
 * efeito para "zerar" o formulário.
 */
export const ProductSaleModal: React.FC<ProductSaleModalProps> = ({
  open, onClose, professionalId, products, clients, initialProductId, initialDate,
}) => {
  const router = useRouter();
  const { success, error } = useToast();

  const [cart, setCart] = useState<Record<string, CartLine>>(() => initialCart(products, initialProductId));
  const [busca, setBusca] = useState('');
  const [clientName, setClientName] = useState('');
  const [payment, setPayment] = useState('');
  const [date, setDate] = useState(() => (initialDate && initialDate <= todayISO() ? initialDate : todayISO()));
  const [saving, setSaving] = useState(false);

  // Só o que está à venda.
  const available = useMemo(() => products.filter(p => p.is_active), [products]);

  const visible = useMemo(() => {
    const q = fold(busca);
    return q ? available.filter(p => fold(p.name).includes(q)) : available;
  }, [available, busca]);

  const setQty = (p: Product, quantity: number) =>
    setCart(prev => {
      const next = { ...prev };
      if (quantity <= 0) delete next[p.id];
      else next[p.id] = { quantity: Math.min(quantity, 999), price: prev[p.id]?.price ?? toMoney(p.price_cents) };
      return next;
    });

  const setPrice = (p: Product, raw: string) =>
    setCart(prev => (prev[p.id] ? { ...prev, [p.id]: { ...prev[p.id], price: toMoney(fromMoney(raw)) } } : prev));

  const lines = Object.entries(cart);
  const totalCents = lines.reduce((s, [, l]) => s + l.quantity * fromMoney(l.price), 0);
  const units = lines.reduce((s, [, l]) => s + l.quantity, 0);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lines.length) { error('Escolha um produto', 'Toque no + do produto que foi vendido.'); return; }
    setSaving(true);
    try {
      // Nome igual ao de uma cliente cadastrada liga a venda à ficha dela.
      const typed = clientName.trim();
      const match = typed ? clients.find(c => fold(c.name) === fold(typed)) : undefined;
      const res = await sellProductsAction(professionalId, {
        items: lines.map(([productId, l]) => ({ productId, quantity: l.quantity, unitPriceCents: fromMoney(l.price) })),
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
          <Button type="submit" form="venda-produto-form" loading={saving} disabled={!lines.length}>
            Registrar venda
          </Button>
        </div>
      }
    >
      <form id="venda-produto-form" onSubmit={submit} className="space-y-5">
        <div>
          <p className="text-caption font-semibold text-n-600 mb-2">O que foi vendido</p>
          {available.length > 8 && (
            <SearchField
              className="mb-2"
              label="Buscar produto"
              placeholder="Buscar produto"
              value={busca}
              onChange={setBusca}
            />
          )}
          <ul className="rounded-chip bg-n-50 divide-y divide-line overflow-hidden">
            {visible.length === 0 && (
              <li className="px-3.5 py-4 text-caption text-n-500 text-center">Nenhum produto com esse nome.</li>
            )}
            {visible.map((p) => {
              const line = cart[p.id];
              const semEstoque = p.stock !== null && p.stock <= 0;
              const acima = !!line && p.stock !== null && line.quantity > p.stock;
              return (
                <li key={p.id} className={`px-3.5 py-2.5 ${line ? 'bg-surface' : ''}`}>
                  <div className="flex items-center gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="text-body-sm font-semibold text-heading truncate">{p.name}</p>
                      <p className="text-caption text-n-500 num">
                        {brl(p.price_cents)}
                        {p.stock !== null && (
                          <span className={semEstoque ? 'text-danger' : ''}>
                            {' · '}{semEstoque ? 'sem estoque' : `${p.stock} em estoque`}
                          </span>
                        )}
                      </p>
                    </div>
                    {line ? (
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setQty(p, line.quantity - 1)}
                          aria-label={`Tirar um ${p.name}`}
                          className="h-11 w-11 sm:h-9 sm:w-9 inline-flex items-center justify-center rounded-full bg-n-100 text-heading hover:bg-n-150 transition-ui focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-wine-700"
                        >
                          <Minus className="h-4 w-4" />
                        </button>
                        <span className="num w-7 text-center text-body-sm font-bold text-heading" aria-live="polite">
                          {line.quantity}
                        </span>
                        <button
                          type="button"
                          onClick={() => setQty(p, line.quantity + 1)}
                          aria-label={`Somar um ${p.name}`}
                          className="h-11 w-11 sm:h-9 sm:w-9 inline-flex items-center justify-center rounded-full bg-wine-700 text-white hover:bg-wine-800 transition-ui focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-wine-700"
                        >
                          <Plus className="h-4 w-4" />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setQty(p, 1)}
                        aria-label={`Vender ${p.name}`}
                        className="h-11 w-11 sm:h-9 sm:w-9 shrink-0 inline-flex items-center justify-center rounded-full bg-surface text-wine-700 ring-1 ring-inset ring-line-strong/70 hover:bg-wine-50 transition-ui focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-wine-700"
                      >
                        <Plus className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                  {line && (
                    <div className="mt-2 flex items-center gap-2">
                      <label htmlFor={`preco-${p.id}`} className="text-caption text-n-500 shrink-0">Valor de cada</label>
                      <div className="relative w-32">
                        <span className="absolute left-3 top-1/2 -translate-y-1/2 text-caption text-n-500 pointer-events-none">R$</span>
                        <input
                          id={`preco-${p.id}`}
                          inputMode="numeric"
                          value={line.price}
                          onChange={(e) => setPrice(p, e.target.value)}
                          className="field-input num font-semibold pl-9 !h-9"
                        />
                      </div>
                      {acima && (
                        <span className="text-caption text-warning">Só {p.stock} em estoque</span>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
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
