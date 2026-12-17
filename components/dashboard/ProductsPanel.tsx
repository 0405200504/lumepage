'use client';

import React, { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Plus, Pencil, Trash2, ShoppingBag, Package } from 'lucide-react';
import type { Appointment, Client, Product, ProductSale, ProductSupplier, ProductUsage, Service, StockMove } from '@/types/database';
import {
  createProductAction, updateProductAction, deleteProductAction, deleteProductSaleAction,
} from '@/app/actions/products';
import { productSaleRevenueCents, productSaleCostCents } from '@/lib/finance';
import { DEFAULT_MIN_STOCK, isSellable, isSupply, minStockOf, stockState } from '@/lib/products/stock';
import { brl, formatDateBR } from '@/lib/format';
import { useToast } from '../ui/Toast';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { Modal } from '../ui/Modal';
import { Field, Toggle } from '../ui/Field';
import { PageHeader } from '../ui/PageHeader';
import { TechTable } from '../ui/TechTable';
import { StatusLabel } from '../ui/StatusDot';
import { EmptyState } from '../ui/EmptyState';
import { Segmented } from '../ui/Segmented';
import { SearchField } from '../ui/SearchField';
import { ProductSaleModal } from './ProductSaleModal';
import { StockPanel } from './StockPanel';

interface ProductsPanelProps {
  professionalId: string;
  initialProducts: Product[];
  sales: ProductSale[];
  clients: Client[];
  /** Estoque completo (migração v59): entradas e saídas, e de quem ela compra. */
  moves?: StockMove[];
  suppliers?: ProductSupplier[];
  /** Para o material de uso: em quais serviços entra e quantos atendimentos rendeu. */
  services?: Service[];
  appointments?: Appointment[];
  /** Abre já na janela de venda (atalho "Vender produto" da Agenda). */
  openSale?: boolean;
  /** Aba em que a tela abre (?aba=estoque). */
  initialTab?: Aba;
}

export type Aba = 'catalogo' | 'vendas' | 'estoque';

const pad = (n: number) => String(n).padStart(2, '0');
const todayISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const toMoney = (cents: number) => (cents / 100).toFixed(2).replace('.', ',');
const fromMoney = (v: string) => parseInt(v.replace(/\D/g, ''), 10) || 0;
const moneyInput = (set: (s: string) => void) => (e: React.ChangeEvent<HTMLInputElement>) =>
  set(toMoney(fromMoney(e.target.value)));

/** Estoque em palavras: o número, "Acabou" ou nada (quando ela não controla). */
const StockLabel: React.FC<{ product: Product }> = ({ product }) => {
  const state = stockState(product);
  const stock = product.stock ?? 0;
  if (state === 'untracked') return <span className="text-n-400">—</span>;
  if (state === 'out') return <StatusLabel tone="danger">Acabou</StatusLabel>;
  if (state === 'low') return <StatusLabel tone="warning">{stock} {stock === 1 ? 'unidade' : 'unidades'}</StatusLabel>;
  return <span className="num text-ink">{stock}</span>;
};

/**
 * PRODUTOS — o que a profissional vende além do serviço.
 *
 * Duas coisas moram aqui: o CATÁLOGO (nome, preço, custo e estoque) e as
 * VENDAS de produto. Cada venda entra no faturamento do Início, de Contas e de
 * Vendas pela data em que aconteceu, somada aos atendimentos.
 *
 * "Registrar venda" é o botão principal assim que existe um produto: cadastrar
 * se faz uma vez, vender se faz todo dia.
 */
export const ProductsPanel: React.FC<ProductsPanelProps> = ({
  professionalId, initialProducts, sales, clients, openSale, initialTab,
  moves = [], suppliers = [], services = [], appointments = [],
}) => {
  const router = useRouter();
  const { success, error } = useToast();

  // Cópia local para o interruptor da linha responder na hora. Quando o
  // servidor manda a lista nova (router.refresh), ela substitui a cópia.
  const [products, setProducts] = useState<Product[]>(initialProducts);
  const [synced, setSynced] = useState(initialProducts);
  if (synced !== initialProducts) {
    setSynced(initialProducts);
    setProducts(initialProducts);
  }

  const [aba, setAba] = useState<Aba>(initialTab ?? 'catalogo');
  const [busca, setBusca] = useState('');
  const [togglingId, setTogglingId] = useState<string | null>(null);

  // Janela de produto
  const [editOpen, setEditOpen] = useState(false);
  const [selected, setSelected] = useState<Product | null>(null);
  const [name, setName] = useState('');
  const [priceStr, setPriceStr] = useState('0,00');
  const [costStr, setCostStr] = useState('0,00');
  const [tracksStock, setTracksStock] = useState(false);
  const [stockStr, setStockStr] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [usage, setUsage] = useState<ProductUsage>('sale');
  const [minStockStr, setMinStockStr] = useState(String(DEFAULT_MIN_STOCK));
  const [usedIn, setUsedIn] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);

  const [toDelete, setToDelete] = useState<Product | null>(null);
  const [saleToUndo, setSaleToUndo] = useState<ProductSale | null>(null);

  // Janela de venda. Com `openSale` (atalho da Agenda) ela já nasce aberta.
  // `saleRound` muda a cada abertura: a janela é remontada e começa limpa.
  const [saleOpen, setSaleOpen] = useState(() => !!openSale && initialProducts.some(isSellable));
  const [saleProductId, setSaleProductId] = useState<string | null>(null);
  const [saleRound, setSaleRound] = useState(0);
  const openSaleModal = (productId: string | null = null) => {
    setSaleProductId(productId);
    setSaleRound(n => n + 1);
    setSaleOpen(true);
  };

  const filtrados = useMemo(() => {
    const q = busca.trim().toLowerCase();
    return q ? products.filter(p => p.name.toLowerCase().includes(q)) : products;
  }, [products, busca]);

  // Resumo do mês corrente — o período que ela tem na cabeça.
  const mes = useMemo(() => {
    const ym = todayISO().slice(0, 7);
    const doMes = sales.filter(s => s.date.startsWith(ym));
    const revenue = doMes.reduce((t, s) => t + productSaleRevenueCents(s), 0);
    const cost = doMes.reduce((t, s) => t + productSaleCostCents(s), 0);
    const units = doMes.reduce((t, s) => t + s.quantity, 0);
    return { revenue, units, profit: revenue - cost, hasCost: cost > 0 };
  }, [sales]);

  const ativos = products.filter(isSellable).length;
  const acabando = products.filter(p => { const s = stockState(p); return s === 'out' || s === 'low'; }).length;
  const podeVender = ativos > 0;
  const activeServices = services.filter(s => s.is_active);

  const openCreate = () => {
    setSelected(null);
    setName('');
    setPriceStr('0,00');
    setCostStr('0,00');
    // Na aba Estoque, produto novo já nasce controlando a quantidade.
    setTracksStock(aba === 'estoque');
    setStockStr('');
    setIsActive(true);
    setUsage('sale');
    setMinStockStr(String(DEFAULT_MIN_STOCK));
    setUsedIn([]);
    setEditOpen(true);
  };

  const openEdit = (p: Product) => {
    setSelected(p);
    setName(p.name);
    setPriceStr(toMoney(p.price_cents));
    setCostStr(toMoney(p.cost_cents || 0));
    setTracksStock(p.stock !== null);
    setStockStr(p.stock !== null ? String(p.stock) : '');
    setIsActive(p.is_active);
    setUsage(isSupply(p) ? 'supply' : 'sale');
    setMinStockStr(String(minStockOf(p)));
    setUsedIn(p.service_ids || []);
    setEditOpen(true);
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) { error('Falta o nome', usage === 'supply' ? 'Dê um nome para o material.' : 'Dê um nome para o produto.'); return; }
    const payload = {
      name: name.trim(),
      priceCents: usage === 'supply' ? 0 : fromMoney(priceStr),
      costCents: fromMoney(costStr),
      stock: tracksStock ? parseInt(stockStr.replace(/\D/g, ''), 10) || 0 : null,
      isActive,
      usage,
      minStock: parseInt(minStockStr.replace(/\D/g, ''), 10) || 0,
      serviceIds: usage === 'supply' ? usedIn : null,
    };
    setSubmitting(true);
    try {
      const res = selected
        ? await updateProductAction(professionalId, selected.id, payload)
        : await createProductAction(professionalId, payload);
      if (!res.success) { error('Não foi possível salvar', res.error || 'Tente novamente.'); return; }
      success(
        selected ? 'Produto atualizado' : 'Produto cadastrado',
        selected ? 'As alterações foram salvas.' : usage === 'supply' ? 'Ele já aparece na aba Estoque.' : 'Ele já pode ser vendido.',
      );
      setEditOpen(false);
      router.refresh();
    } catch {
      error('Erro', 'Não foi possível salvar o produto.');
    } finally {
      setSubmitting(false);
    }
  };

  /** Liga/desliga direto na linha, com reversão em caso de falha. */
  const toggleActive = async (p: Product, next: boolean) => {
    setTogglingId(p.id);
    const apply = (v: boolean) => setProducts(prev => prev.map(x => (x.id === p.id ? { ...x, is_active: v } : x)));
    apply(next);
    try {
      const res = await updateProductAction(professionalId, p.id, { isActive: next });
      if (!res.success) { apply(!next); error('Não foi possível alterar', res.error || 'Tente novamente.'); }
      else router.refresh();
    } catch {
      apply(!next);
      error('Erro', 'Não foi possível alterar o produto.');
    } finally {
      setTogglingId(null);
    }
  };

  const confirmDelete = async () => {
    if (!toDelete) return;
    setSubmitting(true);
    try {
      const res = await deleteProductAction(professionalId, toDelete.id);
      if (!res.success) { error('Não foi possível excluir', res.error || 'Tente novamente.'); return; }
      success('Produto excluído', 'As vendas já feitas continuam no seu faturamento.');
      router.refresh();
    } catch {
      error('Erro', 'Não foi possível excluir o produto.');
    } finally {
      setSubmitting(false);
      setToDelete(null);
    }
  };

  const confirmUndoSale = async () => {
    if (!saleToUndo) return;
    setSubmitting(true);
    try {
      const res = await deleteProductSaleAction(professionalId, saleToUndo.id);
      if (!res.success) { error('Não foi possível desfazer', res.error || 'Tente novamente.'); return; }
      success('Venda desfeita', 'O valor saiu do faturamento.');
      router.refresh();
    } catch {
      error('Erro', 'Não foi possível desfazer a venda.');
    } finally {
      setSubmitting(false);
      setSaleToUndo(null);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        trail={[
          'Produtos',
          `${products.length} ${products.length === 1 ? 'cadastrado' : 'cadastrados'}`,
          acabando > 0 ? `${acabando} acabando` : null,
        ]}
        title="Produtos"
        description="O que você vende e o material que você usa. Cada venda entra no faturamento, e o estoque guarda cada compra e cada saída."
        actions={
          podeVender ? (
            <>
              <Button variant="secondary" size="md" onClick={openCreate} leadingIcon={<Plus className="h-[18px] w-[18px]" />}>
                Novo produto
              </Button>
              <Button size="md" onClick={() => openSaleModal()} leadingIcon={<ShoppingBag className="h-[18px] w-[18px]" />}>
                Registrar venda
              </Button>
            </>
          ) : (
            <Button size="md" onClick={openCreate} leadingIcon={<Plus className="h-[18px] w-[18px]" />}>
              Novo produto
            </Button>
          )
        }
      />

      {/* O mês em três números. Some enquanto não há venda nenhuma: três
          zeros no topo de uma tela nova não informam nada. */}
      {sales.length > 0 && (
        <Card pad="p-5 sm:p-6">
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-6 gap-y-4">
            <div className="col-span-2 sm:col-span-1">
              <p className="text-caption font-semibold text-n-500">Vendido em produtos neste mês</p>
              <p className="num text-h1 font-bold text-heading mt-1 leading-none">{brl(mes.revenue)}</p>
            </div>
            <div>
              <p className="text-caption font-semibold text-n-500">Unidades</p>
              <p className="num text-h3 text-heading mt-1">{mes.units}</p>
            </div>
            <div>
              <p className="text-caption font-semibold text-n-500">Lucro dos produtos</p>
              <p className="num text-h3 text-heading mt-1">{mes.hasCost ? brl(mes.profit) : '—'}</p>
            </div>
          </div>
        </Card>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <Segmented
          ariaLabel="Ver catálogo ou vendas"
          value={aba}
          onChange={setAba}
          items={[
            { key: 'catalogo', label: 'Catálogo' },
            { key: 'vendas', label: `Vendas${sales.length ? ` (${sales.length})` : ''}` },
            { key: 'estoque', label: `Estoque${acabando ? ` (${acabando})` : ''}` },
          ]}
        />
        {aba === 'catalogo' && products.length > 6 && (
          <SearchField
            className="flex-1 min-w-[12rem] max-w-sm"
            label="Buscar produto"
            placeholder="Buscar produto"
            value={busca}
            onChange={setBusca}
          />
        )}
      </div>

      {/* ===================== CATÁLOGO ===================== */}
      {aba === 'catalogo' && (
        <Card pad="p-0" className="overflow-hidden">
          <TechTable
            rows={filtrados}
            rowKey={(p) => p.id}
            initialSort={{ key: 'name', dir: 'asc' }}
            empty={
              products.length === 0 ? (
                <EmptyState
                  framed={false}
                  icon={<Package className="h-[22px] w-[22px]" />}
                  title="Nenhum produto cadastrado"
                  description="Cadastre o shampoo, a pomada, o creme ou o esmalte que você vende. Depois é só registrar cada venda e ela entra no seu faturamento."
                  actionText="Novo produto"
                  onAction={openCreate}
                />
              ) : (
                <EmptyState framed={false} title="Nenhum resultado" description="Nenhum produto com esse nome." />
              )
            }
            columns={[
              {
                key: 'name',
                header: 'Produto',
                width: '100%',
                sortValue: (p) => p.name,
                cell: (p) => <p className="text-ink truncate">{p.name}</p>,
              },
              {
                key: 'price',
                header: 'Preço',
                num: true,
                className: 'whitespace-nowrap',
                sortValue: (p) => p.price_cents,
                cell: (p) => isSupply(p)
                  ? <span className="text-n-400">—</span>
                  : <span className="num font-semibold text-heading">{brl(p.price_cents)}</span>,
              },
              {
                key: 'stock',
                header: 'Estoque',
                className: 'whitespace-nowrap',
                sortValue: (p) => (p.stock === null ? -1 : p.stock),
                cell: (p) => <StockLabel product={p} />,
              },
              {
                key: 'active',
                header: 'À venda',
                className: 'whitespace-nowrap',
                sortValue: (p) => (isSupply(p) ? -1 : p.is_active ? 1 : 0),
                cell: (p) => isSupply(p) ? (
                  <span className="text-caption text-n-500">Uso no atendimento</span>
                ) : (
                  <div onClick={(e) => e.stopPropagation()}>
                    <Toggle
                      checked={p.is_active}
                      disabled={togglingId === p.id}
                      onChange={(v) => toggleActive(p, v)}
                      label={`${p.is_active ? 'Tirar de venda' : 'Colocar à venda'} ${p.name}`}
                    />
                  </div>
                ),
              },
            ]}
            onRowClick={openEdit}
            mobileRow={(p) => (
              <>
                {/* Nome inteiro (até 2 linhas): com três botões ao lado, uma linha só cortava "Shampoo hidr…". */}
                <p className="text-body-sm font-semibold text-heading line-clamp-2">{p.name}</p>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-1 text-caption text-n-500">
                  {isSupply(p)
                    ? <span>Uso no atendimento</span>
                    : <span className="num font-semibold text-heading">{brl(p.price_cents)}</span>}
                  {p.stock !== null && (
                    <>
                      <span className="text-n-300" aria-hidden>·</span>
                      {p.stock <= 0
                        ? <StatusLabel tone="danger">Acabou</StatusLabel>
                        : <span className="num">{p.stock} em estoque</span>}
                    </>
                  )}
                  {!p.is_active && !isSupply(p) && (
                    <>
                      <span className="text-n-300" aria-hidden>·</span>
                      <span>Fora de venda</span>
                    </>
                  )}
                </div>
              </>
            )}
            actions={(p) => (
              <>
                {isSellable(p) && (
                  <Button
                    variant="ghost" size="sm" iconOnly
                    aria-label={`Vender ${p.name}`}
                    onClick={(e) => { e.stopPropagation(); openSaleModal(p.id); }}
                  >
                    <ShoppingBag className="h-4 w-4" />
                  </Button>
                )}
                <Button
                  variant="ghost" size="sm" iconOnly
                  aria-label={`Editar ${p.name}`}
                  onClick={(e) => { e.stopPropagation(); openEdit(p); }}
                >
                  <Pencil className="h-4 w-4" />
                </Button>
                <Button
                  variant="ghost" size="sm" iconOnly
                  aria-label={`Excluir ${p.name}`}
                  onClick={(e) => { e.stopPropagation(); setToDelete(p); }}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </>
            )}
          />
        </Card>
      )}

      {/* ===================== VENDAS ===================== */}
      {aba === 'vendas' && (
        <Card pad="p-0" className="overflow-hidden">
          {sales.length === 0 ? (
            <EmptyState
              framed={false}
              icon={<ShoppingBag className="h-[22px] w-[22px]" />}
              title="Nenhuma venda registrada"
              description={podeVender
                ? 'Vendeu um produto? Registre aqui e o valor entra no faturamento do dia.'
                : 'Cadastre um produto no catálogo para começar a registrar as vendas.'}
              actionText={podeVender ? 'Registrar venda' : 'Novo produto'}
              onAction={podeVender ? () => openSaleModal() : openCreate}
            />
          ) : (
            <ul className="divide-y divide-line">
              {sales.slice(0, 200).map((s) => (
                <li key={s.id} className="flex items-center gap-3 px-4 sm:px-5 py-3.5">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-wine-50 text-wine-700" aria-hidden>
                    <ShoppingBag className="h-[18px] w-[18px]" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-body-sm font-semibold text-heading line-clamp-2">
                      {s.quantity > 1 ? `${s.quantity}× ` : ''}{s.product_name}
                    </p>
                    <p className="text-caption text-n-500 truncate">
                      {formatDateBR(s.date)}
                      {s.client_name ? ` · ${s.client_name}` : ''}
                      {s.payment_method ? ` · ${s.payment_method}` : ''}
                    </p>
                  </div>
                  <span className="num text-body-sm font-bold text-heading shrink-0">{brl(productSaleRevenueCents(s))}</span>
                  <Button
                    variant="ghost" size="sm" iconOnly
                    aria-label={`Desfazer a venda de ${s.product_name}`}
                    onClick={() => setSaleToUndo(s)}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}

      {/* ===================== ESTOQUE ===================== */}
      {aba === 'estoque' && (
        <StockPanel
          professionalId={professionalId}
          products={products}
          sales={sales}
          moves={moves}
          suppliers={suppliers}
          services={services}
          appointments={appointments}
          onEditProduct={openEdit}
          onNewProduct={openCreate}
        />
      )}

      {/* ===================== JANELA DO PRODUTO ===================== */}
      <Modal
        open={editOpen}
        onClose={() => setEditOpen(false)}
        busy={submitting}
        title={selected ? selected.name : 'Novo produto'}
        footer={
          <>
            <Button variant="secondary" onClick={() => setEditOpen(false)} disabled={submitting}>Cancelar</Button>
            <Button type="submit" form="produto-form" loading={submitting}>Salvar</Button>
          </>
        }
      >
        <form id="produto-form" onSubmit={save} className="space-y-4">
          <div>
            <p className="text-caption font-semibold text-n-600 mb-2">Para que serve</p>
            <Segmented
              ariaLabel="Para que serve o produto"
              value={usage}
              onChange={setUsage}
              items={[
                { key: 'sale', label: 'Para vender' },
                { key: 'supply', label: 'Uso no atendimento' },
              ]}
            />
            {usage === 'supply' && (
              <p className="text-caption text-n-500 mt-2">
                Material que você gasta atendendo: gel, cera, algodão, descartáveis. Não aparece na venda; sai do estoque quando você dá baixa.
              </p>
            )}
          </div>

          <Field
            label={usage === 'supply' ? 'Nome do material' : 'Nome do produto'}
            required
            inputProps={{
              value: name,
              onChange: (e) => setName(e.target.value),
              placeholder: usage === 'supply' ? 'Ex.: Gel construtor 30 g' : 'Ex.: Shampoo hidratante 300 ml',
              autoFocus: !selected,
            }}
          />

          <div className="grid grid-cols-2 gap-3">
            {usage === 'sale' && (
              <Field
                label="Preço de venda (R$)"
                required
                inputProps={{
                  value: priceStr,
                  onChange: moneyInput(setPriceStr),
                  inputMode: 'numeric',
                  className: 'field-input num font-semibold',
                }}
              />
            )}
            <Field
              label={usage === 'supply' ? 'Quanto custa cada unidade (R$)' : 'Quanto você paga (R$)'}
              className={usage === 'supply' ? 'col-span-2' : undefined}
              inputProps={{
                value: costStr,
                onChange: moneyInput(setCostStr),
                inputMode: 'numeric',
                className: 'field-input num font-semibold',
              }}
            />
          </div>
          <p className="text-caption text-n-500 -mt-1">
            {usage === 'supply'
              ? 'Opcional. Com o custo, o Lume mostra quanto de material vai em cada atendimento. Ele se atualiza sozinho a cada compra registrada.'
              : 'O custo é opcional: com ele, o Lume desconta o valor a cada venda e mostra o seu lucro. Ele se atualiza sozinho a cada compra registrada no estoque. Se você lança a compra dos produtos em Contas, deixe zerado.'}
          </p>

          {usage === 'supply' && activeServices.length > 0 && (
            <fieldset>
              <legend className="text-caption font-semibold text-n-600 mb-2">Em quais serviços você usa</legend>
              <div className="flex flex-wrap gap-2">
                {activeServices.map(s => {
                  const on = usedIn.includes(s.id);
                  return (
                    <button
                      key={s.id}
                      type="button"
                      role="checkbox"
                      aria-checked={on}
                      onClick={() => setUsedIn(prev => (on ? prev.filter(id => id !== s.id) : [...prev, s.id]))}
                      className={`h-11 sm:h-9 px-3.5 rounded-full text-caption font-semibold transition-ui focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-wine-700 ${on ? 'bg-wine-700 text-n-0' : 'bg-surface-2 text-n-700 hover:bg-n-200'}`}
                    >
                      {s.name}
                    </button>
                  );
                })}
              </div>
              <p className="text-caption text-n-500 mt-2">
                {usedIn.length ? 'O rendimento conta só os atendimentos desses serviços.' : 'Sem escolher, o rendimento conta todos os atendimentos.'}
              </p>
            </fieldset>
          )}

          <div className="border-t border-line pt-4 space-y-4">
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0">
                <p className="text-body-sm text-ink">Controlar o estoque</p>
                <p className="text-caption text-n-500">
                  {usage === 'supply'
                    ? 'Você dá baixa quando usa, e o Lume avisa quando está acabando.'
                    : 'Cada venda baixa a quantidade sozinha, e você vê quando está acabando.'}
                </p>
              </div>
              <Toggle checked={tracksStock} onChange={setTracksStock} label="Controlar o estoque deste produto" />
            </div>
            {tracksStock && (
              <div className="grid grid-cols-2 gap-3">
                <Field
                  label="Quantas unidades você tem agora"
                  inputProps={{
                    value: stockStr,
                    onChange: (e) => setStockStr(e.target.value.replace(/\D/g, '').slice(0, 5)),
                    inputMode: 'numeric',
                    placeholder: '0',
                    className: 'field-input num font-semibold',
                  }}
                />
                <Field
                  label="Avisar quando chegar em"
                  inputProps={{
                    value: minStockStr,
                    onChange: (e) => setMinStockStr(e.target.value.replace(/\D/g, '').slice(0, 3)),
                    inputMode: 'numeric',
                    placeholder: '0',
                    className: 'field-input num font-semibold',
                  }}
                />
              </div>
            )}
            {tracksStock && selected && selected.stock !== null && (
              <p className="text-caption text-n-500 -mt-1">
                Mudar a quantidade aqui fica registrado como conferência. Compras e baixas se lançam na aba Estoque.
              </p>
            )}
            {usage === 'sale' && (
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <p className="text-body-sm text-ink">Produto à venda</p>
                  <p className="text-caption text-n-500">
                    Desligado, ele some da janela de venda. O que já foi vendido continua no histórico.
                  </p>
                </div>
                <Toggle checked={isActive} onChange={setIsActive} label="Produto à venda" />
              </div>
            )}
          </div>
        </form>
      </Modal>

      <ProductSaleModal
        key={saleRound}
        open={saleOpen}
        onClose={() => setSaleOpen(false)}
        professionalId={professionalId}
        products={products}
        clients={clients}
        initialProductId={saleProductId}
      />

      <ConfirmDialog
        isOpen={!!toDelete}
        title="Excluir produto"
        description={toDelete ? `“${toDelete.name}” sai do seu catálogo. As vendas já registradas continuam no faturamento.` : ''}
        confirmText="Excluir"
        cancelText="Voltar"
        onConfirm={confirmDelete}
        onCancel={() => setToDelete(null)}
        isLoading={submitting}
      />

      <ConfirmDialog
        isOpen={!!saleToUndo}
        title="Desfazer esta venda?"
        description={
          saleToUndo
            ? `${brl(productSaleRevenueCents(saleToUndo))} de ${saleToUndo.product_name} sai do faturamento de ${formatDateBR(saleToUndo.date)} e a quantidade volta para o estoque.`
            : ''
        }
        confirmText="Desfazer venda"
        cancelText="Voltar"
        onConfirm={confirmUndoSale}
        onCancel={() => setSaleToUndo(null)}
        isLoading={submitting}
      />
    </div>
  );
};

export default ProductsPanel;
