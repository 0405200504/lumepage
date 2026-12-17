'use client';

import React, { useMemo, useState } from 'react';
import { Minus, Plus } from 'lucide-react';
import type { Product } from '@/types/database';
import { brl } from '@/lib/format';
import { isSellable } from '@/lib/products/stock';
import { SearchField } from '../ui/SearchField';

/**
 * ESCOLHER PRODUTOS — a lista com um "+" em cada produto.
 *
 * É a mesma peça nas duas portas de venda: a janela "Registrar venda" da aba
 * Produtos e a comanda, ao finalizar um atendimento. Tocou no "+", entrou;
 * tocou de novo, soma mais um. O preço de cada linha pode ser trocado na hora
 * (desconto, promoção): a venda guarda o valor cobrado, não o do catálogo.
 *
 * O carrinho mora em quem usa (`cart` / `onChange`): é ele que soma o total e
 * manda gravar.
 */

/** Uma linha do carrinho: quantidade e preço (como texto do campo, "45,00"). */
export interface CartLine { quantity: number; price: string }
export type Cart = Record<string, CartLine>;

export const toMoney = (cents: number) => (cents / 100).toFixed(2).replace('.', ',');
export const fromMoney = (v: string) => parseInt(v.replace(/\D/g, ''), 10) || 0;
const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

/** Carrinho inicial: vazio, ou já com um produto (botão "Vender" da linha). */
export const initialCart = (products: Product[], productId?: string | null): Cart => {
  const first = productId ? products.find(p => p.id === productId) : undefined;
  return first ? { [first.id]: { quantity: 1, price: toMoney(first.price_cents) } } : {};
};

export const cartTotalCents = (cart: Cart) =>
  Object.values(cart).reduce((s, l) => s + l.quantity * fromMoney(l.price), 0);

export const cartUnits = (cart: Cart) =>
  Object.values(cart).reduce((s, l) => s + l.quantity, 0);

/** O carrinho no formato que as actions de venda recebem. */
export const cartItems = (cart: Cart) =>
  Object.entries(cart).map(([productId, l]) => ({ productId, quantity: l.quantity, unitPriceCents: fromMoney(l.price) }));

export const ProductPicker: React.FC<{
  products: Product[];
  cart: Cart;
  onChange: (next: Cart) => void;
  /** Prefixo dos ids dos campos de preço (duas listas na mesma tela não colidem). */
  idPrefix?: string;
}> = ({ products, cart, onChange, idPrefix = 'preco' }) => {
  const [busca, setBusca] = useState('');

  // Só o que está à venda.
  const available = useMemo(() => products.filter(isSellable), [products]);
  const visible = useMemo(() => {
    const q = fold(busca);
    return q ? available.filter(p => fold(p.name).includes(q)) : available;
  }, [available, busca]);

  const setQty = (p: Product, quantity: number) => {
    const next = { ...cart };
    if (quantity <= 0) delete next[p.id];
    else next[p.id] = { quantity: Math.min(quantity, 999), price: cart[p.id]?.price ?? toMoney(p.price_cents) };
    onChange(next);
  };

  const setPrice = (p: Product, raw: string) => {
    if (cart[p.id]) onChange({ ...cart, [p.id]: { ...cart[p.id], price: toMoney(fromMoney(raw)) } });
  };

  return (
    <div>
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
                  <label htmlFor={`${idPrefix}-${p.id}`} className="text-caption text-n-500 shrink-0">Valor de cada</label>
                  <div className="relative w-32">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-caption text-n-500 pointer-events-none">R$</span>
                    <input
                      id={`${idPrefix}-${p.id}`}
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
  );
};

export default ProductPicker;
