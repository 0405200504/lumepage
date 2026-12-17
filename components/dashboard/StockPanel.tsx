'use client';

import React, { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ChevronRight, ClipboardCheck, MessageCircle, PackageMinus, PackagePlus, Pencil, Plus, Trash2, Truck, Undo2 } from 'lucide-react';
import type { Appointment, Product, ProductSale, ProductSupplier, Service, StockMove } from '@/types/database';
import {
  countStockAction, deleteSupplierAction, registerPurchaseAction, registerStockExitAction,
  saveSupplierAction, undoStockMoveAction,
} from '@/app/actions/stock';
import {
  MOVE_LABEL, attendanceDatesFor, daysBetween, isSupply, lastPurchase, lotYield, productLedger,
  purchasesCents, ranOutOn, stockForecast, stockLots, stockState, stockValueCents, supplierStats,
  supplyYield, tracksStock, type LedgerEntry, type StockForecast, type StockLot,
} from '@/lib/products/stock';
import { buildWhatsappLink } from '@/lib/whatsapp';
import { brl, formatDateBR, formatDayMonthBR } from '@/lib/format';
import { useToast } from '../ui/Toast';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { Modal } from '../ui/Modal';
import { Field, Toggle } from '../ui/Field';
import { StatusLabel } from '../ui/StatusDot';
import { EmptyState } from '../ui/EmptyState';

interface StockPanelProps {
  professionalId: string;
  products: Product[];
  sales: ProductSale[];
  moves: StockMove[];
  suppliers: ProductSupplier[];
  services: Service[];
  appointments: Appointment[];
  /** Abre o cadastro do produto (a janela mora no painel de Produtos). */
  onEditProduct: (p: Product) => void;
  onNewProduct: () => void;
}

const pad = (n: number) => String(n).padStart(2, '0');
const todayISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const toMoney = (cents: number) => (cents / 100).toFixed(2).replace('.', ',');
const fromMoney = (v: string) => parseInt(v.replace(/\D/g, ''), 10) || 0;
const onlyDigits = (v: string, max = 4) => v.replace(/\D/g, '').slice(0, max);
const un = (n: number) => `${n} ${n === 1 ? 'unidade' : 'unidades'}`;
const dias = (n: number) => `${n} ${n === 1 ? 'dia' : 'dias'}`;
/** "23" ou "2,5": uma casa só quando o número é pequeno. */
const media = (n: number) => (n >= 10 ? String(Math.round(n)) : n.toFixed(1).replace('.', ',').replace(',0', ''));

interface ProductView {
  product: Product;
  ledger: LedgerEntry[];
  lots: StockLot[];
  forecast: StockForecast | null;
  ranOut: string | null;
  lastBuy: StockMove | null;
}

/** O saldo em palavras: quantas unidades, "Acabou" ou "Acabando". */
const StockPill: React.FC<{ product: Product }> = ({ product }) => {
  const state = stockState(product);
  if (state === 'untracked') return <span className="text-caption text-n-500">Não controla</span>;
  if (state === 'out') return <StatusLabel tone="danger">Acabou</StatusLabel>;
  if (state === 'low') return <StatusLabel tone="warning">{un(product.stock as number)}</StatusLabel>;
  return <span className="num text-body-sm font-semibold text-heading whitespace-nowrap">{un(product.stock as number)}</span>;
};

/** Uma frase sobre o futuro (ou o passado recente) do saldo. */
function outlook(v: ProductView, today: string): string {
  const state = stockState(v.product);
  if (state === 'out') {
    if (!v.ranOut) return 'Sem estoque';
    const ha = daysBetween(v.ranOut, today);
    return `Acabou em ${formatDayMonthBR(v.ranOut)}${ha > 0 ? `, há ${dias(ha)}` : ', hoje'}`;
  }
  if (v.forecast) return `No ritmo atual, dura até ${formatDayMonthBR(v.forecast.date)} (uns ${dias(v.forecast.daysLeft)})`;
  return 'Ainda sem saídas suficientes para prever quando acaba';
}

/**
 * ESTOQUE — a história por trás do número.
 *
 * A aba responde quatro perguntas, na ordem em que a profissional faz:
 * o que preciso repor? quanto tenho parado? quanto cada compra rendeu? de
 * quem eu compro? O número do estoque continua no catálogo; aqui mora o que
 * entrou, o que saiu, por quê e quando.
 */
export const StockPanel: React.FC<StockPanelProps> = ({
  professionalId, products, sales, moves, suppliers, services, appointments, onEditProduct, onNewProduct,
}) => {
  const router = useRouter();
  const { success, error } = useToast();
  const today = todayISO();

  const [fichaId, setFichaId] = useState<string | null>(null);
  const [purchase, setPurchase] = useState<{ productId: string | null; round: number } | null>(null);
  const [exit, setExit] = useState<{ productId: string | null; round: number } | null>(null);
  const [countId, setCountId] = useState<string | null>(null);
  const [supplierEdit, setSupplierEdit] = useState<ProductSupplier | 'new' | null>(null);
  const [supplierToDelete, setSupplierToDelete] = useState<ProductSupplier | null>(null);
  const [toUndo, setToUndo] = useState<{ entry: LedgerEntry; product: Product } | null>(null);
  const [busy, setBusy] = useState(false);
  const [round, setRound] = useState(0);
  const nextRound = () => { const n = round + 1; setRound(n); return n; };

  const views = useMemo<ProductView[]>(() => products.map(product => {
    const ledger = productLedger(product, moves, sales);
    return {
      product,
      ledger,
      lots: stockLots(ledger),
      forecast: stockForecast(product.stock, ledger, today),
      ranOut: ranOutOn(ledger),
      lastBuy: lastPurchase(product.id, moves),
    };
  }), [products, moves, sales, today]);

  const tracked = views.filter(v => tracksStock(v.product));
  const untracked = views.filter(v => !tracksStock(v.product));
  const toRestock = tracked
    .filter(v => stockState(v.product) !== 'ok')
    .sort((a, b) => (a.product.stock as number) - (b.product.stock as number) || a.product.name.localeCompare(b.product.name));
  const ficha = fichaId ? views.find(v => v.product.id === fichaId) ?? null : null;
  const supplierById = useMemo(() => new Map(suppliers.map(s => [s.id, s])), [suppliers]);
  const month = today.slice(0, 7);
  const boughtThisMonth = purchasesCents(moves, `${month}-01`, `${month}-31`);
  const parked = stockValueCents(products);

  const openPurchase = (productId: string | null = null) => setPurchase({ productId, round: nextRound() });
  const openExit = (productId: string | null = null) => setExit({ productId, round: nextRound() });

  /** Chama o fornecedor da última compra no WhatsApp, já com o pedido escrito. */
  const callSupplier = (v: ProductView) => {
    const supplier = v.lastBuy?.supplier_id ? supplierById.get(v.lastBuy.supplier_id) : undefined;
    if (!supplier?.whatsapp) return;
    window.open(buildWhatsappLink(supplier.whatsapp, `Oi! Preciso repor ${v.product.name}. Você tem para pronta entrega?`), '_blank', 'noopener');
  };
  const supplierPhoneOf = (v: ProductView) =>
    (v.lastBuy?.supplier_id ? supplierById.get(v.lastBuy.supplier_id)?.whatsapp : null) || null;

  const confirmUndo = async () => {
    if (!toUndo) return;
    setBusy(true);
    try {
      const res = await undoStockMoveAction(professionalId, toUndo.entry.id);
      if (!res.success) { error('Não foi possível desfazer', res.error || 'Tente novamente.'); return; }
      success('Lançamento desfeito', 'O estoque voltou ao que era antes.');
      router.refresh();
    } catch {
      error('Erro', 'Não foi possível desfazer o lançamento.');
    } finally {
      setBusy(false);
      setToUndo(null);
    }
  };

  const confirmDeleteSupplier = async () => {
    if (!supplierToDelete) return;
    setBusy(true);
    try {
      const res = await deleteSupplierAction(professionalId, supplierToDelete.id);
      if (!res.success) { error('Não foi possível excluir', res.error || 'Tente novamente.'); return; }
      success('Fornecedor excluído', 'As compras já registradas continuam no histórico.');
      router.refresh();
    } catch {
      error('Erro', 'Não foi possível excluir o fornecedor.');
    } finally {
      setBusy(false);
      setSupplierToDelete(null);
    }
  };

  if (products.length === 0) {
    return (
      <Card pad="p-0" className="overflow-hidden">
        <EmptyState
          framed={false}
          icon={<PackagePlus className="h-[22px] w-[22px]" />}
          title="Nenhum produto para controlar"
          description="Cadastre o que você vende e também o material que usa no atendimento. Depois, cada compra, venda e baixa fica registrada aqui."
          actionText="Novo produto"
          onAction={onNewProduct}
        />
      </Card>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2.5">
        <Button size="md" onClick={() => openPurchase()} leadingIcon={<PackagePlus className="h-[18px] w-[18px]" />}>
          Registrar compra
        </Button>
        {tracked.some(v => (v.product.stock as number) > 0) && (
          <Button variant="secondary" size="md" onClick={() => openExit()} leadingIcon={<PackageMinus className="h-[18px] w-[18px]" />}>
            Dar baixa
          </Button>
        )}
      </div>

      {/* ===================== RESUMO ===================== */}
      {tracked.length > 0 && (
        <Card pad="p-5 sm:p-6">
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-6 gap-y-4">
            <div className="col-span-2 sm:col-span-1">
              <p className="text-caption font-semibold text-n-500">Parado no estoque, a preço de custo</p>
              <p className="num text-h1 font-bold text-heading mt-1 leading-none">{parked > 0 ? brl(parked) : '—'}</p>
            </div>
            <div>
              <p className="text-caption font-semibold text-n-500">Comprado neste mês</p>
              <p className="num text-h3 text-heading mt-1">{boughtThisMonth > 0 ? brl(boughtThisMonth) : '—'}</p>
            </div>
            <div>
              <p className="text-caption font-semibold text-n-500">Para repor</p>
              <p className="num text-h3 text-heading mt-1">{toRestock.length}</p>
            </div>
          </div>
        </Card>
      )}

      {/* ===================== PARA REPOR ===================== */}
      {toRestock.length > 0 && (
        <Card pad="p-0" className="overflow-hidden">
          <div className="px-4 sm:px-5 pt-4 pb-2">
            <h2 className="text-h3 text-heading">Para repor</h2>
            <p className="text-caption text-n-500 mt-0.5">O que acabou ou chegou no aviso que você definiu.</p>
          </div>
          <ul className="divide-y divide-line">
            {toRestock.map(v => {
              const phone = supplierPhoneOf(v);
              return (
                <li key={v.product.id} className="px-4 sm:px-5 py-3.5 flex flex-wrap items-center gap-x-4 gap-y-2.5">
                  <div className="min-w-0 flex-1 basis-56">
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                      <p className="text-body-sm font-semibold text-heading">{v.product.name}</p>
                      <StockPill product={v.product} />
                    </div>
                    <p className="text-caption text-n-500 mt-0.5">
                      {v.lastBuy
                        ? `Última compra: ${un(v.lastBuy.quantity)} em ${formatDateBR(v.lastBuy.date)}${v.lastBuy.supplier_name ? `, de ${v.lastBuy.supplier_name}` : ''}`
                        : 'Nenhuma compra registrada ainda'}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {phone && (
                      <Button variant="secondary" size="sm" onClick={() => callSupplier(v)} leadingIcon={<MessageCircle className="h-4 w-4" />}>
                        Chamar fornecedor
                      </Button>
                    )}
                    <Button size="sm" onClick={() => openPurchase(v.product.id)}>Registrar compra</Button>
                  </div>
                </li>
              );
            })}
          </ul>
        </Card>
      )}

      {/* ===================== TODOS OS PRODUTOS ===================== */}
      <Card pad="p-0" className="overflow-hidden">
        <div className="px-4 sm:px-5 pt-4 pb-2">
          <h2 className="text-h3 text-heading">Estoque de cada produto</h2>
          <p className="text-caption text-n-500 mt-0.5">Toque num produto para ver as compras, as saídas e quanto cada compra rendeu.</p>
        </div>
        <ul className="divide-y divide-line">
          {tracked.map(v => (
            <li key={v.product.id}>
              <button
                type="button"
                onClick={() => setFichaId(v.product.id)}
                aria-label={`Abrir o estoque de ${v.product.name}`}
                className="w-full text-left px-4 sm:px-5 py-3.5 flex items-center gap-3 transition-ui hover:bg-surface-2/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-wine-700"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                    <p className="text-body-sm font-semibold text-heading">{v.product.name}</p>
                    {isSupply(v.product) && <StatusLabel tone="neutral">Uso no atendimento</StatusLabel>}
                  </div>
                  <p className="text-caption text-n-500 mt-0.5">{outlook(v, today)}</p>
                </div>
                <StockPill product={v.product} />
                <ChevronRight className="h-4 w-4 shrink-0 text-n-400" aria-hidden />
              </button>
            </li>
          ))}
          {untracked.map(v => (
            <li key={v.product.id} className="px-4 sm:px-5 py-3.5 flex flex-wrap items-center gap-x-4 gap-y-2">
              <div className="min-w-0 flex-1 basis-48">
                <p className="text-body-sm font-semibold text-heading">{v.product.name}</p>
                <p className="text-caption text-n-500 mt-0.5">Ainda não controla estoque.</p>
              </div>
              <Button variant="secondary" size="sm" onClick={() => setCountId(v.product.id)}>Começar a controlar</Button>
            </li>
          ))}
        </ul>
      </Card>

      {/* ===================== FORNECEDORES ===================== */}
      <Card pad="p-0" className="overflow-hidden">
        <div className="px-4 sm:px-5 pt-4 pb-2 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-h3 text-heading">Fornecedores</h2>
            <p className="text-caption text-n-500 mt-0.5">De quem você compra. Cada compra guarda o fornecedor dela.</p>
          </div>
          <Button variant="secondary" size="sm" onClick={() => setSupplierEdit('new')} leadingIcon={<Plus className="h-4 w-4" />}>
            Novo fornecedor
          </Button>
        </div>
        {suppliers.length === 0 ? (
          <p className="px-4 sm:px-5 pb-5 pt-1 text-body-sm text-n-500">
            Nenhum fornecedor ainda. Você pode cadastrar aqui ou só digitar o nome ao registrar uma compra.
          </p>
        ) : (
          <ul className="divide-y divide-line">
            {suppliers.map(s => {
              const stat = supplierStats(s.id, moves);
              return (
                <li key={s.id} className="px-4 sm:px-5 py-3.5 flex items-center gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-wine-50 text-wine-700" aria-hidden>
                    <Truck className="h-[18px] w-[18px]" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-body-sm font-semibold text-heading break-words">{s.name}</p>
                    <p className="text-caption text-n-500">
                      {stat.purchases
                        ? `${stat.purchases} ${stat.purchases === 1 ? 'compra' : 'compras'} · ${brl(stat.totalCents)} · última em ${formatDateBR(stat.lastDate)}`
                        : 'Nenhuma compra registrada'}
                    </p>
                    {s.notes && <p className="text-caption text-n-500 line-clamp-2">{s.notes}</p>}
                  </div>
                  {s.whatsapp && (
                    <Button
                      variant="ghost" size="sm" iconOnly aria-label={`Chamar ${s.name} no WhatsApp`}
                      onClick={() => window.open(buildWhatsappLink(s.whatsapp as string, 'Oi! Tudo bem?'), '_blank', 'noopener')}
                    >
                      <MessageCircle className="h-4 w-4" />
                    </Button>
                  )}
                  <Button variant="ghost" size="sm" iconOnly aria-label={`Editar ${s.name}`} onClick={() => setSupplierEdit(s)}>
                    <Pencil className="h-4 w-4" />
                  </Button>
                  <Button variant="ghost" size="sm" iconOnly aria-label={`Excluir ${s.name}`} onClick={() => setSupplierToDelete(s)}>
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      {/* ===================== FICHA DO PRODUTO ===================== */}
      {ficha && (
        <ProductSheet
          view={ficha}
          today={today}
          services={services}
          appointments={appointments}
          onClose={() => setFichaId(null)}
          onPurchase={() => openPurchase(ficha.product.id)}
          onExit={() => openExit(ficha.product.id)}
          onCount={() => setCountId(ficha.product.id)}
          onEdit={() => { setFichaId(null); onEditProduct(ficha.product); }}
          onUndo={(entry) => setToUndo({ entry, product: ficha.product })}
        />
      )}

      {purchase && (
        <PurchaseModal
          key={`compra-${purchase.round}`}
          professionalId={professionalId}
          products={products}
          suppliers={suppliers}
          moves={moves}
          initialProductId={purchase.productId}
          today={today}
          onClose={() => setPurchase(null)}
        />
      )}

      {exit && (
        <ExitModal
          key={`baixa-${exit.round}`}
          professionalId={professionalId}
          products={products.filter(p => tracksStock(p) && (p.stock as number) > 0)}
          initialProductId={exit.productId}
          today={today}
          onClose={() => setExit(null)}
        />
      )}

      {countId && (
        <CountModal
          key={`conta-${countId}`}
          professionalId={professionalId}
          product={products.find(p => p.id === countId) ?? null}
          onClose={() => setCountId(null)}
        />
      )}

      {supplierEdit && (
        <SupplierModal
          key={supplierEdit === 'new' ? 'novo' : supplierEdit.id}
          professionalId={professionalId}
          supplier={supplierEdit === 'new' ? null : supplierEdit}
          onClose={() => setSupplierEdit(null)}
        />
      )}

      <ConfirmDialog
        isOpen={!!toUndo}
        title="Desfazer este lançamento?"
        description={toUndo
          ? `${MOVE_LABEL[toUndo.entry.kind]} de ${un(Math.abs(toUndo.entry.quantity))} de ${toUndo.product.name}, em ${formatDateBR(toUndo.entry.date)}. O estoque volta ao que era antes.`
          : ''}
        confirmText="Desfazer"
        cancelText="Voltar"
        onConfirm={confirmUndo}
        onCancel={() => setToUndo(null)}
        isLoading={busy}
      />

      <ConfirmDialog
        isOpen={!!supplierToDelete}
        title="Excluir fornecedor"
        description={supplierToDelete ? `“${supplierToDelete.name}” sai da sua lista. As compras já registradas continuam com o nome dele.` : ''}
        confirmText="Excluir"
        cancelText="Voltar"
        onConfirm={confirmDeleteSupplier}
        onCancel={() => setSupplierToDelete(null)}
        isLoading={busy}
      />
    </div>
  );
};

/* ============================================================================
 * FICHA DO PRODUTO — saldo, previsão, quanto cada compra rendeu e a história
 * ========================================================================== */

const LOT_TITLE: Record<StockLot['kind'], string> = {
  purchase: 'Compra',
  initial: 'Estoque que já existia',
  adjust: 'Sobra na conferência',
};

const ProductSheet: React.FC<{
  view: ProductView;
  today: string;
  services: Service[];
  appointments: Appointment[];
  onClose: () => void;
  onPurchase: () => void;
  onExit: () => void;
  onCount: () => void;
  onEdit: () => void;
  onUndo: (entry: LedgerEntry) => void;
}> = ({ view, today, services, appointments, onClose, onPurchase, onExit, onCount, onEdit, onUndo }) => {
  const { product, ledger, lots } = view;
  const supply = isSupply(product);
  const [showAll, setShowAll] = useState(false);

  const usedIn = (product.service_ids || []).map(id => services.find(s => s.id === id)?.name).filter(Boolean) as string[];
  const perUnit = useMemo(
    () => (supply ? supplyYield(ledger, attendanceDatesFor(product, appointments, today), product.cost_cents) : null),
    [supply, ledger, product, appointments, today],
  );

  // Do mais novo para o mais antigo: o que acabou de acontecer vem primeiro.
  const history = [...ledger].reverse();
  const shown = showAll ? history : history.slice(0, 8);
  const recentLots = [...lots].reverse().slice(0, 6);

  return (
    <Modal
      open
      onClose={onClose}
      title={product.name}
      wrapTitle
      trail={[supply ? 'Uso no atendimento' : 'Para vender']}
      footer={
        <>
          <Button variant="secondary" onClick={onEdit}>Editar produto</Button>
          <Button onClick={onClose}>Fechar</Button>
        </>
      }
    >
      <div className="space-y-6">
        <section aria-label="Saldo">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="text-caption font-semibold text-n-500">Em estoque</p>
              <p className="num text-h1 font-bold text-heading leading-none mt-1">{un(product.stock ?? 0)}</p>
            </div>
            {stockState(product) === 'out' && <StatusLabel tone="danger">Acabou</StatusLabel>}
            {stockState(product) === 'low' && <StatusLabel tone="warning">Acabando</StatusLabel>}
          </div>
          <p className="text-body-sm text-n-600 mt-2">{outlook(view, today)}.</p>
          <div className="flex flex-wrap gap-2 mt-4">
            <Button size="sm" onClick={onPurchase} leadingIcon={<PackagePlus className="h-4 w-4" />}>Registrar compra</Button>
            {(product.stock ?? 0) > 0 && (
              <Button variant="secondary" size="sm" onClick={onExit} leadingIcon={<PackageMinus className="h-4 w-4" />}>Dar baixa</Button>
            )}
            <Button variant="secondary" size="sm" onClick={onCount} leadingIcon={<ClipboardCheck className="h-4 w-4" />}>Conferir</Button>
          </div>
        </section>

        {supply && (
          <section aria-label="Quanto cada unidade rende" className="rounded-2xl bg-surface-2/70 p-4">
            <p className="text-caption font-semibold text-n-500">Quanto cada unidade rende</p>
            {perUnit ? (
              <>
                <p className="text-body text-heading font-semibold mt-1">
                  Em média, {media(perUnit.attendancesPerUnit)} {perUnit.attendancesPerUnit === 1 ? 'atendimento' : 'atendimentos'} e {media(perUnit.daysPerUnit)} {perUnit.daysPerUnit === 1 ? 'dia' : 'dias'} por unidade
                </p>
                <p className="text-caption text-n-600 mt-1">
                  {perUnit.costPerAttendanceCents !== null
                    ? `São ${brl(perUnit.costPerAttendanceCents)} de material por atendimento. `
                    : ''}
                  Conta feita com {un(perUnit.units)} em {dias(perUnit.days)}, sobre {usedIn.length ? usedIn.join(', ') : 'todos os serviços'}.
                </p>
              </>
            ) : (
              <p className="text-body-sm text-n-600 mt-1">
                Dê baixa sempre que abrir uma unidade. A partir da segunda baixa, o Lume mostra quantos atendimentos cada unidade rende e quanto de material vai em cada um.
              </p>
            )}
          </section>
        )}

        {recentLots.length > 0 && (
          <section aria-label="Quanto cada compra rendeu">
            <h3 className="text-body-sm font-semibold text-heading">Quanto cada compra rendeu</h3>
            <ul className="mt-2.5 space-y-2.5">
              {recentLots.map(lot => {
                const y = lotYield(lot);
                const out = lot.quantity - lot.remaining;
                const parts: string[] = [];
                if (lot.sold) parts.push(`${lot.sold} ${lot.sold === 1 ? 'vendida' : 'vendidas'}`);
                if (lot.used) parts.push(`${lot.used} ${lot.used === 1 ? 'usada' : 'usadas'}`);
                if (lot.lost) parts.push(`${lot.lost} ${lot.lost === 1 ? 'perdida' : 'perdidas'}`);
                if (lot.adjusted) parts.push(`${lot.adjusted} a menos na conferência`);
                return (
                  <li key={lot.id} className="rounded-2xl bg-surface-2/70 p-4">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                      <p className="text-body-sm font-semibold text-heading">
                        {LOT_TITLE[lot.kind]}{lot.date ? ` de ${formatDateBR(lot.date)}` : ''} · {un(lot.quantity)}
                      </p>
                      {lot.finishedAt
                        ? <span className="text-caption font-semibold text-n-600">Acabou em {formatDateBR(lot.finishedAt)}</span>
                        : <span className="text-caption font-semibold text-success">{lot.remaining === lot.quantity ? 'Ainda inteira' : `${lot.remaining === 1 ? 'Resta' : 'Restam'} ${lot.remaining}`}</span>}
                    </div>
                    {(lot.supplierName || lot.unitCostCents) && (
                      <p className="text-caption text-n-500 mt-0.5">
                        {[lot.supplierName, lot.unitCostCents ? `${brl(lot.unitCostCents)} cada` : null, lot.unitCostCents ? `${brl(lot.unitCostCents * lot.quantity)} no total` : null].filter(Boolean).join(' · ')}
                      </p>
                    )}
                    {out > 0 && (
                      <p className="text-body-sm text-n-700 mt-2">
                        {parts.join(', ')}
                        {y.days !== null ? ` · durou ${dias(y.days)}` : ''}
                        {lot.sold > 0 ? ` · rendeu ${brl(lot.revenueCents)}` : ''}
                        {y.profitCents !== null ? ` (lucro de ${brl(y.profitCents)})` : ''}
                      </p>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        <section aria-label="Entradas e saídas">
          <h3 className="text-body-sm font-semibold text-heading">Entradas e saídas</h3>
          {history.length === 0 ? (
            <p className="text-body-sm text-n-500 mt-2">Nada registrado ainda.</p>
          ) : (
            <ul className="mt-1.5 divide-y divide-line">
              {shown.map(e => {
                const detail = e.kind === 'sale'
                  ? [e.clientName, e.unitPriceCents ? `${brl(e.unitPriceCents)} cada` : null].filter(Boolean).join(' · ')
                  : [e.supplierName, e.kind === 'purchase' && e.unitCostCents ? `${brl(e.unitCostCents)} cada` : null, e.notes].filter(Boolean).join(' · ');
                return (
                  <li key={e.id} className="py-2.5 flex items-center gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="text-body-sm text-ink">{MOVE_LABEL[e.kind]}</p>
                      <p className="text-caption text-n-500 break-words">{formatDateBR(e.date)}{detail ? ` · ${detail}` : ''}</p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className={`num text-body-sm font-bold ${e.quantity > 0 ? 'text-success' : 'text-heading'}`}>
                        {e.quantity > 0 ? `+${e.quantity}` : `−${Math.abs(e.quantity)}`}
                      </p>
                      <p className="num text-caption text-n-500">saldo {e.balance}</p>
                    </div>
                    {!e.synthetic && e.kind !== 'sale' ? (
                      <Button variant="ghost" size="sm" iconOnly aria-label={`Desfazer ${MOVE_LABEL[e.kind].toLowerCase()} de ${formatDateBR(e.date)}`} onClick={() => onUndo(e)}>
                        <Undo2 className="h-4 w-4" />
                      </Button>
                    ) : <span className="w-11 sm:w-9 shrink-0" aria-hidden />}
                  </li>
                );
              })}
            </ul>
          )}
          {history.length > 8 && (
            <button
              type="button"
              onClick={() => setShowAll(v => !v)}
              className="mt-2 text-caption font-semibold text-wine-700 rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-wine-700"
            >
              {showAll ? 'Mostrar só os últimos' : `Ver os ${history.length} lançamentos`}
            </button>
          )}
        </section>
      </div>
    </Modal>
  );
};

/* ============================================================================
 * REGISTRAR COMPRA
 * ========================================================================== */

const PurchaseModal: React.FC<{
  professionalId: string;
  products: Product[];
  suppliers: ProductSupplier[];
  moves: StockMove[];
  initialProductId: string | null;
  today: string;
  onClose: () => void;
}> = ({ professionalId, products, suppliers, moves, initialProductId, today, onClose }) => {
  const router = useRouter();
  const { success, error } = useToast();
  const startAt = initialProductId ?? (products.length === 1 ? products[0].id : '');
  /** Custo e fornecedor da última compra: é o que ela mais provavelmente repete. */
  const lastOf = (id: string) => {
    const p = products.find(x => x.id === id);
    const buy = id ? lastPurchase(id, moves) : null;
    return { cost: buy?.unit_cost_cents ?? p?.cost_cents ?? 0, supplier: buy?.supplier_name ?? '' };
  };

  const [productId, setProductId] = useState(startAt);
  const [qtyStr, setQtyStr] = useState('');
  const [costStr, setCostStr] = useState(() => toMoney(lastOf(startAt).cost));
  const [supplierName, setSupplierName] = useState(() => lastOf(startAt).supplier);
  const [date, setDate] = useState(today);
  const [notes, setNotes] = useState('');
  const [toFinance, setToFinance] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const product = products.find(p => p.id === productId) ?? null;
  const supply = !!product && isSupply(product);
  const quantity = parseInt(qtyStr, 10) || 0;
  const unitCost = fromMoney(costStr);
  const total = quantity * unitCost;
  const typed = supplierName.trim();
  const known = suppliers.find(s => s.name.trim().toLowerCase() === typed.toLowerCase());

  const pickProduct = (id: string) => {
    setProductId(id);
    const last = lastOf(id);
    setCostStr(toMoney(last.cost));
    setSupplierName(last.supplier);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!product) { error('Falta o produto', 'Escolha o que você comprou.'); return; }
    if (quantity < 1) { error('Falta a quantidade', 'Informe quantas unidades você comprou.'); return; }
    setSubmitting(true);
    try {
      const res = await registerPurchaseAction(professionalId, {
        productId: product.id,
        quantity,
        unitCostCents: unitCost,
        supplierId: known?.id ?? null,
        supplierName: typed || null,
        date,
        notes: notes.trim() || null,
        postToFinance: supply && toFinance,
      });
      if (!res.success) { error('Não foi possível registrar', res.error || 'Tente novamente.'); return; }
      success('Compra registrada', `${un(quantity)} de ${product.name} entraram no estoque.`);
      onClose();
      router.refresh();
    } catch {
      error('Erro', 'Não foi possível registrar a compra.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      busy={submitting}
      title="Registrar compra"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>Cancelar</Button>
          <Button type="submit" form="compra-form" loading={submitting}>Registrar compra</Button>
        </>
      }
    >
      <form id="compra-form" onSubmit={submit} className="space-y-4">
        <Field label="Produto" required>
          <select className="field-input" value={productId} onChange={(e) => pickProduct(e.target.value)} required>
            <option value="" disabled>Escolha o produto</option>
            {products.map(p => <option key={p.id} value={p.id}>{p.name}{isSupply(p) ? ' (uso no atendimento)' : ''}</option>)}
          </select>
        </Field>

        <div className="grid grid-cols-2 gap-3">
          <Field
            label="Quantas unidades"
            required
            inputProps={{
              value: qtyStr,
              onChange: (e) => setQtyStr(onlyDigits(e.target.value)),
              inputMode: 'numeric',
              placeholder: '0',
              className: 'field-input num font-semibold',
              autoFocus: !!startAt,
            }}
          />
          <Field
            label="Quanto pagou em cada (R$)"
            inputProps={{
              value: costStr,
              onChange: (e) => setCostStr(toMoney(fromMoney(e.target.value))),
              inputMode: 'numeric',
              className: 'field-input num font-semibold',
            }}
          />
        </div>
        {total > 0 && (
          <p className="text-body-sm text-n-700 -mt-1">
            Total da compra: <strong className="num text-heading">{brl(total)}</strong>
          </p>
        )}

        <Field
          label="Fornecedor"
          hint={typed && !known ? `“${typed}” entra na sua lista de fornecedores.` : 'Opcional. Escolha da lista ou digite um nome novo.'}
          inputProps={{
            value: supplierName,
            onChange: (e) => setSupplierName(e.target.value),
            list: 'estoque-fornecedores',
            placeholder: 'De quem você comprou',
            maxLength: 80,
          }}
        />
        <datalist id="estoque-fornecedores">
          {suppliers.map(s => <option key={s.id} value={s.name} />)}
        </datalist>

        <div className="grid grid-cols-2 gap-3">
          <Field label="Dia da compra" inputProps={{ type: 'date', value: date, max: today, onChange: (e) => setDate(e.target.value || today) }} />
          <Field label="Observação" inputProps={{ value: notes, onChange: (e) => setNotes(e.target.value), placeholder: 'Opcional', maxLength: 300 }} />
        </div>

        {product && (
          <div className="border-t border-line pt-4">
            {supply ? (
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <p className="text-body-sm text-ink">Lançar em Contas como saída</p>
                  <p className="text-caption text-n-500">
                    Material de uso não é vendido, então a compra é a hora de o gasto entrar nas suas contas. Desligue se você já lançou por lá.
                  </p>
                </div>
                <Toggle checked={toFinance} onChange={setToFinance} label="Lançar esta compra em Contas como saída" />
              </div>
            ) : (
              <p className="text-caption text-n-500">
                O custo deste produto passa a ser o desta compra e entra em Contas a cada venda. Por isso a compra em si não é lançada lá: seria contar o mesmo gasto duas vezes.
              </p>
            )}
          </div>
        )}
      </form>
    </Modal>
  );
};

/* ============================================================================
 * DAR BAIXA — usou no atendimento, ou perdeu
 * ========================================================================== */

const ExitModal: React.FC<{
  professionalId: string;
  /** Só o que tem estoque para sair. */
  products: Product[];
  initialProductId: string | null;
  today: string;
  onClose: () => void;
}> = ({ professionalId, products, initialProductId, today, onClose }) => {
  const router = useRouter();
  const { success, error } = useToast();
  const start = products.find(p => p.id === initialProductId) ?? (products.length === 1 ? products[0] : null);

  const [productId, setProductId] = useState(start?.id ?? '');
  const [kind, setKind] = useState<'use' | 'loss'>(start && !isSupply(start) ? 'loss' : 'use');
  const [qtyStr, setQtyStr] = useState('1');
  const [date, setDate] = useState(today);
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const product = products.find(p => p.id === productId) ?? null;
  const quantity = parseInt(qtyStr, 10) || 0;
  const available = product?.stock ?? 0;
  const tooMany = !!product && quantity > available;

  const pickProduct = (id: string) => {
    setProductId(id);
    const p = products.find(x => x.id === id);
    if (p) setKind(isSupply(p) ? 'use' : 'loss');
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!product) { error('Falta o produto', 'Escolha de qual produto é a baixa.'); return; }
    if (quantity < 1 || tooMany) { error('Confira a quantidade', `Você tem ${un(available)} de ${product.name}.`); return; }
    setSubmitting(true);
    try {
      const res = await registerStockExitAction(professionalId, {
        productId: product.id, quantity, kind, date, notes: notes.trim() || null,
      });
      if (!res.success) { error('Não foi possível dar baixa', res.error || 'Tente novamente.'); return; }
      success('Baixa registrada', `${un(quantity)} de ${product.name} ${quantity === 1 ? 'saiu' : 'saíram'} do estoque.`);
      onClose();
      router.refresh();
    } catch {
      error('Erro', 'Não foi possível dar baixa.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      busy={submitting}
      title="Dar baixa"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>Cancelar</Button>
          <Button type="submit" form="baixa-form" loading={submitting}>Dar baixa</Button>
        </>
      }
    >
      <form id="baixa-form" onSubmit={submit} className="space-y-4">
        <p className="text-body-sm text-n-600">
          Para o que saiu do estoque sem ser venda. Produto vendido baixa sozinho, na venda ou ao finalizar o atendimento.
        </p>
        <Field label="Produto" required>
          <select className="field-input" value={productId} onChange={(e) => pickProduct(e.target.value)} required>
            <option value="" disabled>Escolha o produto</option>
            {products.map(p => <option key={p.id} value={p.id}>{p.name} ({un(p.stock ?? 0)})</option>)}
          </select>
        </Field>

        {/* Duas opções de rótulo comprido: em pílulas que quebram de linha, para
            nenhuma ficar cortada no celular. */}
        <fieldset>
          <legend className="text-caption font-semibold text-n-600 mb-2">Por que saiu</legend>
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Motivo da baixa">
            {([['use', 'Usei no atendimento'], ['loss', 'Perda, quebra ou vencido']] as const).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="radio"
                aria-checked={kind === key}
                onClick={() => setKind(key)}
                className={`h-11 sm:h-9 px-3.5 rounded-full text-caption font-semibold transition-ui focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-wine-700 ${kind === key ? 'bg-wine-700 text-n-0' : 'bg-surface-2 text-n-700 hover:bg-n-200'}`}
              >
                {label}
              </button>
            ))}
          </div>
        </fieldset>

        <div className="grid grid-cols-2 gap-3">
          <Field
            label="Quantas unidades"
            required
            error={tooMany ? `Você tem só ${un(available)}.` : undefined}
            inputProps={{
              value: qtyStr,
              onChange: (e) => setQtyStr(onlyDigits(e.target.value)),
              inputMode: 'numeric',
              className: 'field-input num font-semibold',
            }}
          />
          <Field label="Dia" inputProps={{ type: 'date', value: date, max: today, onChange: (e) => setDate(e.target.value || today) }} />
        </div>
        <Field label="Observação" inputProps={{ value: notes, onChange: (e) => setNotes(e.target.value), placeholder: 'Opcional', maxLength: 300 }} />
      </form>
    </Modal>
  );
};

/* ============================================================================
 * CONFERIR — a contagem de verdade vale mais que o número do painel
 * ========================================================================== */

const CountModal: React.FC<{
  professionalId: string;
  product: Product | null;
  onClose: () => void;
}> = ({ professionalId, product, onClose }) => {
  const router = useRouter();
  const { success, error } = useToast();
  const starting = !product || !tracksStock(product);
  const current = product?.stock ?? 0;
  const [countStr, setCountStr] = useState(starting ? '' : String(current));
  const [submitting, setSubmitting] = useState(false);
  if (!product) return null;

  const counted = countStr === '' ? null : parseInt(countStr, 10) || 0;
  const diff = counted === null ? 0 : counted - current;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (counted === null) { error('Falta a contagem', 'Informe quantas unidades você tem.'); return; }
    setSubmitting(true);
    try {
      const res = await countStockAction(professionalId, { productId: product.id, counted });
      if (!res.success) { error('Não foi possível salvar', res.error || 'Tente novamente.'); return; }
      success(starting ? 'Estoque ligado' : 'Conferência salva', `${product.name} está com ${un(counted)}.`);
      onClose();
      router.refresh();
    } catch {
      error('Erro', 'Não foi possível salvar a conferência.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      busy={submitting}
      title={starting ? 'Começar a controlar' : 'Conferir estoque'}
      trail={[product.name]}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>Cancelar</Button>
          <Button type="submit" form="conta-form" loading={submitting}>Salvar</Button>
        </>
      }
    >
      <form id="conta-form" onSubmit={submit} className="space-y-4">
        <Field
          label={starting ? 'Quantas unidades você tem agora' : 'Quantas unidades você contou'}
          required
          inputProps={{
            value: countStr,
            onChange: (e) => setCountStr(onlyDigits(e.target.value, 5)),
            inputMode: 'numeric',
            placeholder: '0',
            className: 'field-input num font-semibold',
            autoFocus: true,
          }}
        />
        {starting ? (
          <p className="text-caption text-n-500">
            A partir de agora, cada venda baixa a quantidade sozinha e as compras e baixas ficam registradas.
          </p>
        ) : diff === 0 ? (
          <p className="text-caption text-n-500">O painel está com {un(current)}. Se a contagem der diferente, o saldo passa a ser o que você contou.</p>
        ) : (
          <p className="text-body-sm text-n-700">
            O painel estava com {un(current)}. A diferença de <strong className="num text-heading">{diff > 0 ? `+${diff}` : `−${Math.abs(diff)}`}</strong> fica registrada como conferência.
          </p>
        )}
      </form>
    </Modal>
  );
};

/* ============================================================================
 * FORNECEDOR
 * ========================================================================== */

const maskPhone = (digits: string) => {
  const d = digits.replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '').slice(0, 11);
  if (d.length <= 2) return d;
  if (d.length <= 6) return `${d.slice(0, 2)} ${d.slice(2)}`;
  if (d.length <= 10) return `${d.slice(0, 2)} ${d.slice(2, 6)}-${d.slice(6)}`;
  return `${d.slice(0, 2)} ${d.slice(2, 7)}-${d.slice(7)}`;
};

const SupplierModal: React.FC<{
  professionalId: string;
  supplier: ProductSupplier | null;
  onClose: () => void;
}> = ({ professionalId, supplier, onClose }) => {
  const router = useRouter();
  const { success, error } = useToast();
  const [name, setName] = useState(supplier?.name ?? '');
  const [phone, setPhone] = useState(maskPhone(supplier?.whatsapp ?? ''));
  const [notes, setNotes] = useState(supplier?.notes ?? '');
  const [submitting, setSubmitting] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) { error('Falta o nome', 'Dê um nome para o fornecedor.'); return; }
    setSubmitting(true);
    try {
      const res = await saveSupplierAction(professionalId, {
        id: supplier?.id ?? null, name: name.trim(), whatsapp: phone, notes: notes.trim() || null,
      });
      if (!res.success) { error('Não foi possível salvar', res.error || 'Tente novamente.'); return; }
      success(supplier ? 'Fornecedor atualizado' : 'Fornecedor cadastrado', 'Ele já aparece ao registrar uma compra.');
      onClose();
      router.refresh();
    } catch {
      error('Erro', 'Não foi possível salvar o fornecedor.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      busy={submitting}
      title={supplier ? supplier.name : 'Novo fornecedor'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>Cancelar</Button>
          <Button type="submit" form="fornecedor-form" loading={submitting}>Salvar</Button>
        </>
      }
    >
      <form id="fornecedor-form" onSubmit={submit} className="space-y-4">
        <Field
          label="Nome"
          required
          inputProps={{ value: name, onChange: (e) => setName(e.target.value), placeholder: 'Ex.: Distribuidora Bela Pele', maxLength: 80, autoFocus: !supplier }}
        />
        <Field
          label="WhatsApp"
          hint="Com DDD. Com ele, o botão de repor já abre a conversa com o pedido escrito."
          inputProps={{ value: phone, onChange: (e) => setPhone(maskPhone(e.target.value)), inputMode: 'tel', placeholder: '11 99999-9999' }}
        />
        <Field label="Anotação">
          <textarea
            className="field-input min-h-[5rem] py-2.5"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            maxLength={300}
            placeholder="O que ele vende, prazo de entrega, pedido mínimo…"
          />
        </Field>
      </form>
    </Modal>
  );
};

export default StockPanel;
