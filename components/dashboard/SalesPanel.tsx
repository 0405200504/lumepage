'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { Appointment, ProductSale, Service } from '@/types/database';
import {
  DollarSign, Receipt, Sparkles, Users, Search, Filter,
  ArrowUpRight, ArrowDownLeft, CheckCircle2, ChevronRight, User, ShoppingBag
} from 'lucide-react';
import { formatDateBR } from '@/lib/whatsapp';
import { brl } from '@/lib/format';
import { indexServices, appointmentRevenueCents, productRevenueCents, productSaleRevenueCents } from '@/lib/finance';
import {
  compare, clientRecurrence, serviceStats, productStats, topClientsBySpend, seriesForRange,
  inRange as inDateRange, type DateRange,
} from '@/lib/analytics';
import {
  Period, periodFor, previousPeriod, periodLabel, periodPhrase, comparisonLabel, periodSlug,
  rangeLabel, addDays, isoOf,
} from '@/lib/period';
import { Segmented } from '../ui/Segmented';
import { ExportMenu } from '../ui/ExportMenu';
import { DataTable, Column } from '../ui/DataTable';
import { TechChart } from '../ui/charts/TechChart';
import { AnimatedCounter } from '../ui/AnimatedCounter';
import { PeriodPicker } from '../ui/PeriodPicker';
import { toCSV, downloadCSV, centsToPlain } from '@/lib/export';

interface SalesPanelProps {
  appointments: Appointment[];
  services: Service[];
  /** Produtos vendidos: somam no total, no gráfico, no histórico e nas clientes. */
  productSales?: ProductSale[];
}

type TabType = 'overview' | 'sales' | 'services' | 'products' | 'clients';

const NO_SALES: ProductSale[] = [];

const STATUS_LABEL: Record<string, string> = {
  completed: 'Concluído', confirmed: 'Confirmado', pending: 'Pendente', cancelled: 'Cancelado', no_show: 'Falta',
  product: 'Produto',
};

interface SaleRow {
  id: string; date: string; time: string; client: string; serviceName: string; extra: number;
  status: string; payment: string; amount: number;
  /** Linha de produto vendido (as demais são atendimentos). */
  product?: boolean;
}

export const SalesPanel: React.FC<SalesPanelProps> = ({ appointments, services, productSales = NO_SALES }) => {
  const [activeTab, setActiveTab] = useState<TabType>('overview');
  const todayIso = isoOf(new Date());
  const [period, setPeriod] = useState<Period>(() => periodFor('month', todayIso));
  const byId = useMemo(() => indexServices(services), [services]);

  const sales = useMemo(() => appointments.filter(a => a.status === 'completed' || a.status === 'confirmed'), [appointments]);

  const range = useMemo<DateRange>(() => ({ start: period.start, end: period.end }), [period]);
  const prevRange = useMemo(() => previousPeriod(period), [period]);
  const phrase = periodPhrase(period, todayIso);

  const inR = (iso: string) => inDateRange(iso, range.start, range.end);

  // Serviços e produtos somam no total; ticket médio e atendimentos seguem
  // sendo dos ATENDIMENTOS (um shampoo vendido não é um atendimento a mais).
  const serviceRevenue = sales.filter(s => inR(s.date)).reduce((a, s) => a + appointmentRevenueCents(s, byId), 0);
  const productRevenue = productRevenueCents(productSales, range.start, range.end);
  const productUnits = productSales.filter(s => inR(s.date)).reduce((a, s) => a + s.quantity, 0);
  const curRevenue = serviceRevenue + productRevenue;
  const curCount = sales.filter(s => inR(s.date)).length;
  const prevRevenue = sales.filter(s => inDateRange(s.date, prevRange.start, prevRange.end)).reduce((a, s) => a + appointmentRevenueCents(s, byId), 0)
    + productRevenueCents(productSales, prevRange.start, prevRange.end);
  const curTicket = curCount ? Math.round(serviceRevenue / curCount) : 0;
  // O cartão de produtos só aparece para quem vende produto.
  const sellsProducts = productSales.length > 0;

  const cmpRev = compare(curRevenue, prevRevenue);

  const recurrence = useMemo(() => clientRecurrence(appointments, byId, range), [appointments, byId, range]);
  const svcStats = useMemo(() => serviceStats(appointments, services, byId, range), [appointments, services, byId, range]);
  const prodStats = useMemo(() => productStats(productSales, range), [productSales, range]);
  const topClients = useMemo(() => topClientsBySpend(appointments, byId, range, 10, productSales), [appointments, byId, range, productSales]);

  // Gráfico do próprio período; o dia sozinho mostra os 7 dias até ele.
  const chartRange = useMemo<DateRange>(
    () => (period.kind === 'day' ? { start: addDays(period.start, -6), end: period.end } : range),
    [period, range]
  );
  const chart = useMemo(() => seriesForRange(appointments, [], byId, chartRange, productSales), [appointments, byId, chartRange, productSales]);
  const chartCaption = period.kind === 'day'
    ? `7 dias até ${rangeLabel({ start: period.start, end: period.start }, todayIso)}`
    : chart.granularity === 'day' ? 'Dia a dia' : chart.granularity === 'week' ? 'Semana a semana' : 'Mês a mês';

  // "Todo o período" do calendário: da primeira à última venda.
  const allTime = useMemo<DateRange | null>(() => {
    const dates = [...sales.map(s => s.date), ...productSales.map(s => s.date)].filter(Boolean).sort();
    if (!dates.length) return null;
    const last = dates[dates.length - 1];
    return { start: dates[0], end: last > todayIso ? last : todayIso };
  }, [sales, productSales, todayIso]);

  const [search, setSearch] = useState('');
  const [fService, setFService] = useState('');

  // Vendas do período, da mais recente para a mais antiga.
  const allRows: SaleRow[] = useMemo(() => {
    const fromAppointments: SaleRow[] = sales.filter(s => inDateRange(s.date, range.start, range.end)).map(s => {
      const ids = s.service_ids && s.service_ids.length ? s.service_ids : [s.service_id];
      return {
        id: s.id, date: s.date, time: s.start_time ?? '', client: s.client_name,
        serviceName: s.service?.name ?? byId[s.service_id]?.name ?? 'Serviço',
        extra: Math.max(0, ids.length - 1),
        status: s.status, payment: s.payment_method ?? '', amount: appointmentRevenueCents(s, byId),
      };
    });
    const fromProducts: SaleRow[] = productSales.filter(s => inDateRange(s.date, range.start, range.end)).map(s => ({
      id: `produto-${s.id}`, date: s.date,
      // Hora em que a venda foi registrada: só para ordenar dentro do dia.
      time: new Date(s.created_at).toTimeString().slice(0, 8),
      client: s.client_name || 'Venda de produto',
      serviceName: `${s.quantity > 1 ? `${s.quantity}× ` : ''}${s.product_name}`,
      extra: 0, status: 'product', payment: s.payment_method ?? '', amount: productSaleRevenueCents(s), product: true,
    }));
    return [...fromAppointments, ...fromProducts]
      .sort((a, b) => b.date.localeCompare(a.date) || b.time.localeCompare(a.time));
  }, [sales, productSales, byId, range]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allRows.filter(r => {
      if (q && !(`${r.client} ${r.serviceName}`.toLowerCase().includes(q))) return false;
      if (fService && r.serviceName !== fService) return false;
      return true;
    });
  }, [allRows, search, fService]);

  const exportSalesCSV = () => {
    const csv = toCSV(filteredRows, [
      { header: 'Data', value: r => formatDateBR(r.date) },
      { header: 'Cliente', value: r => r.client },
      { header: 'Serviço ou produto', value: r => r.serviceName + (r.extra ? ` +${r.extra}` : '') },
      { header: 'Pagamento', value: r => r.payment },
      { header: 'Status', value: r => STATUS_LABEL[r.status] ?? r.status },
      { header: 'Valor', value: r => centsToPlain(r.amount) },
    ]);
    downloadCSV(`vendas-${periodSlug(period)}`, csv);
  };

  const tabs = [
    { key: 'overview' as const, label: 'Visão geral' },
    { key: 'sales' as const, label: 'Histórico' },
    { key: 'services' as const, label: 'Serviços' },
    { key: 'products' as const, label: 'Produtos' },
    { key: 'clients' as const, label: 'Clientes' },
  ];

  return (
    <div className="space-y-5 max-w-5xl mx-auto">
      {/* 1. SELETOR DE PERÍODO / CABEÇALHO BANCÁRIO */}
      <PeriodPicker
        value={period}
        onChange={setPeriod}
        today={todayIso}
        allTime={allTime}
        dataTour="module-action"
        className="no-print pt-1"
        action={<ExportMenu onCSV={exportSalesCSV} compact />}
      />
      <p className="print-only text-body-sm text-n-600">Período: {periodLabel(period, todayIso)}</p>

      {/* 2. ABAS NAVEGAÇÃO LIMPA */}
      <div className="no-print">
        <Segmented items={tabs} value={activeTab} onChange={setActiveTab} />
      </div>

      {/* ===================== TAB 1: VISÃO GERAL (INTERFACE BANCO) ===================== */}
      {activeTab === 'overview' && (
        <div className="space-y-4 animate-fade-up">
          
          {/* HERO BANCO: Faturamento Total */}
          <div className="bg-surface rounded-2xl p-6 sm:p-7 border border-line shadow-xs space-y-4">
            <div>
              <span className="text-caption font-semibold text-n-500 block">
                Total de vendas {phrase}
              </span>
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 mt-1">
                <p className="text-display font-bold num text-heading tracking-tight leading-none">
                  <AnimatedCounter value={curRevenue} format={brl} />
                </p>
                {/* Sem venda no período anterior não há base de comparação. */}
                {prevRevenue > 0 && (
                  <span className="inline-flex items-center gap-1.5">
                    <span className={`text-caption font-bold px-2 py-0.5 rounded-full ${cmpRev.deltaPct >= 0 ? 'bg-success-bg text-success' : 'bg-danger-bg text-danger'}`}>
                      {cmpRev.deltaPct >= 0 ? `+${cmpRev.deltaPct.toFixed(0)}%` : `${cmpRev.deltaPct.toFixed(0)}%`}
                    </span>
                    <span className="text-caption text-n-500">{comparisonLabel(period.kind)}</span>
                  </span>
                )}
              </div>
            </div>

            {/* CHIPS RESUMO: Ticket Médio & Volume */}
            <div className={`grid grid-cols-2 gap-3 pt-3 border-t border-line ${sellsProducts ? 'sm:grid-cols-4' : 'sm:grid-cols-3'}`}>
              <div className="p-3 rounded-xl bg-surface-2/60">
                <span className="text-micro font-bold text-n-500 uppercase tracking-wider block">Ticket médio</span>
                <span className="text-body font-bold text-heading num">{brl(curTicket)}</span>
              </div>

              <div className="p-3 rounded-xl bg-surface-2/60">
                <span className="text-micro font-bold text-n-500 uppercase tracking-wider block">Atendimentos</span>
                <span className="text-body font-bold text-heading num">{curCount}</span>
              </div>

              {sellsProducts && (
                <button
                  type="button"
                  onClick={() => setActiveTab('products')}
                  className="p-3 rounded-xl bg-surface-2/60 text-left hover:bg-wine-50 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-wine-700"
                >
                  <span className="text-micro font-bold text-n-500 uppercase tracking-wider block">Produtos</span>
                  <span className="text-body font-bold text-heading num">{brl(productRevenue)}</span>
                  <span className="text-caption text-n-500 num"> · {productUnits} un.</span>
                </button>
              )}

              <div className={`p-3 rounded-xl bg-surface-2/60 ${sellsProducts ? '' : 'col-span-2 sm:col-span-1'}`}>
                <span className="text-micro font-bold text-n-500 uppercase tracking-wider block">Taxa de retorno</span>
                <span className="text-body font-bold text-wine-700 num">{recurrence.returnRate.toFixed(0)}% fiéis</span>
              </div>
            </div>
          </div>

          {/* GRÁFICO DE VENDAS SUAVE */}
          <div className="bg-surface rounded-2xl p-5 sm:p-6 border border-line shadow-xs">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="text-body font-bold text-heading">Evolução de vendas</h3>
                <p className="text-caption text-n-500">{chartCaption}</p>
              </div>
              <span className="text-caption font-bold text-wine-700 bg-wine-50 px-2.5 py-1 rounded-full">
                {curCount} atendimentos
              </span>
            </div>
            <TechChart
              height={180}
              labels={chart.points.map(p => p.label)}
              format={(v) => brl(Math.round(v * 100))}
              axisFormat={(v) => {
                const r = Math.round(v);
                return Math.abs(r) >= 1000 ? `${(r / 1000).toFixed(1).replace('.', ',')}k` : String(r);
              }}
              series={[
                { name: 'Receita', color: 'var(--color-wine-700)', values: chart.points.map(p => p.gross / 100) },
              ]}
            />
          </div>

          {/* FEED DE ÚLTIMAS VENDAS */}
          <div className="bg-surface rounded-2xl border border-line shadow-xs overflow-hidden">
            <div className="p-4 sm:p-5 border-b border-line flex items-center justify-between">
              <h3 className="text-body font-bold text-heading">Últimas vendas</h3>
              <button
                onClick={() => setActiveTab('sales')}
                className="text-caption font-bold text-wine-700 hover:text-wine-800"
              >
                Ver histórico completo →
              </button>
            </div>

            <div className="divide-y divide-line">
              {allRows.length === 0 ? (
                <p className="text-caption text-n-500 py-8 text-center">Nenhuma venda registrada no período.</p>
              ) : (
                allRows.slice(0, 5).map((row) => (
                  <div key={row.id} className="p-4 flex items-center justify-between gap-3 hover:bg-n-25 transition-colors">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-9 h-9 rounded-full bg-wine-50 text-wine-700 flex items-center justify-center font-bold text-caption shrink-0">
                        {row.product ? <ShoppingBag className="h-4 w-4" aria-hidden /> : row.client.charAt(0).toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <p className="text-body-sm font-bold text-heading truncate">{row.client}</p>
                        <p className="text-caption text-n-500 truncate">
                          {row.serviceName} · {formatDateBR(row.date)}
                        </p>
                      </div>
                    </div>
                    <span className="text-body-sm font-bold text-heading num shrink-0">
                      {brl(row.amount)}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>

        </div>
      )}

      {/* ===================== TAB 2: HISTÓRICO COMPLETO ===================== */}
      {activeTab === 'sales' && (
        <div className="bg-surface rounded-2xl border border-line shadow-xs overflow-hidden animate-fade-up">
          <div className="p-4 border-b border-line">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-n-500" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar cliente, serviço ou produto..."
                className="w-full pl-9 pr-3 py-2 bg-surface-2 rounded-xl text-body-sm text-heading border border-line focus-visible:outline-2 focus-visible:outline-wine-700"
              />
            </div>
          </div>

          <div className="divide-y divide-line max-h-[600px] overflow-y-auto">
            {filteredRows.length === 0 ? (
              <p className="text-caption text-n-500 py-12 text-center">Nenhuma venda encontrada.</p>
            ) : (
              filteredRows.map((row) => (
                <div key={row.id} className="p-4 flex items-center justify-between gap-3 hover:bg-n-25 transition-colors">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-9 h-9 rounded-full bg-wine-50 text-wine-700 flex items-center justify-center font-bold text-caption shrink-0">
                      {row.product ? <ShoppingBag className="h-4 w-4" aria-hidden /> : row.client.charAt(0).toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <p className="text-body-sm font-bold text-heading truncate">{row.client}</p>
                      <p className="text-caption text-n-500 truncate">
                        {row.serviceName} · {formatDateBR(row.date)}
                        {row.payment && <span className="capitalize"> · {row.payment}</span>}
                      </p>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <span className="text-body-sm font-bold text-heading num block">{brl(row.amount)}</span>
                    <span className={`text-micro font-bold capitalize ${row.product ? 'text-wine-700' : 'text-success'}`}>{STATUS_LABEL[row.status] ?? row.status}</span>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* ===================== TAB 3: SERVIÇOS MAIS VENDIDOS ===================== */}
      {activeTab === 'services' && (
        <div className="bg-surface rounded-2xl p-5 sm:p-6 border border-line shadow-xs space-y-4 animate-fade-up">
          <h3 className="text-body font-bold text-heading">Serviços mais vendidos</h3>
          <div className="divide-y divide-line">
            {svcStats.length === 0 ? (
              <p className="text-caption text-n-500 py-8 text-center">Nenhuma venda no período.</p>
            ) : (
              svcStats.map((s, idx) => (
                <div key={s.id} className="py-3.5 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="w-6 text-caption font-bold text-n-400">{idx + 1}.</span>
                    <div className="min-w-0">
                      <p className="text-body-sm font-bold text-heading truncate">{s.name}</p>
                      <p className="text-caption text-n-500">{s.count} vendas · {s.share.toFixed(0)}% da receita</p>
                    </div>
                  </div>
                  <span className="text-body-sm font-bold text-heading num shrink-0">{brl(s.revenue)}</span>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* ===================== TAB: PRODUTOS MAIS VENDIDOS ===================== */}
      {activeTab === 'products' && (
        <div className="bg-surface rounded-2xl p-5 sm:p-6 border border-line shadow-xs space-y-4 animate-fade-up">
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-body font-bold text-heading">Produtos mais vendidos</h3>
            <Link href="/dashboard/products" className="text-caption font-bold text-wine-700 hover:text-wine-800 shrink-0">
              Abrir Produtos →
            </Link>
          </div>
          <div className="divide-y divide-line">
            {prodStats.length === 0 ? (
              <p className="text-caption text-n-500 py-8 text-center">
                {sellsProducts
                  ? 'Nenhum produto vendido no período.'
                  : 'Vende shampoo, pomada, creme ou esmalte? Cadastre em Produtos e cada venda entra aqui e no seu faturamento.'}
              </p>
            ) : (
              prodStats.map((p, idx) => (
                <div key={p.key} className="py-3.5 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="w-6 text-caption font-bold text-n-400">{idx + 1}.</span>
                    <div className="min-w-0">
                      <p className="text-body-sm font-bold text-heading truncate">{p.name}</p>
                      <p className="text-caption text-n-500">
                        {p.units} {p.units === 1 ? 'unidade' : 'unidades'} · {p.share.toFixed(0)}% dos produtos
                        {p.cost > 0 ? ` · lucro ${brl(p.profit)}` : ''}
                      </p>
                    </div>
                  </div>
                  <span className="text-body-sm font-bold text-heading num shrink-0">{brl(p.revenue)}</span>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* ===================== TAB 4: CLIENTES & FIDELIDADE ===================== */}
      {activeTab === 'clients' && (
        <div className="bg-surface rounded-2xl p-5 sm:p-6 border border-line shadow-xs space-y-4 animate-fade-up">
          <h3 className="text-body font-bold text-heading">Melhores clientes por valor investido</h3>
          <div className="divide-y divide-line">
            {topClients.length === 0 ? (
              <p className="text-caption text-n-500 py-8 text-center">Nenhum cliente registrado no período.</p>
            ) : (
              topClients.map((c, idx) => (
                <div key={c.key} className="py-3.5 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="w-6 text-caption font-bold text-n-400">{idx + 1}.</span>
                    <div className="min-w-0">
                      <p className="text-body-sm font-bold text-heading truncate">{c.name}</p>
                      <p className="text-caption text-n-500">{c.visits > 0 ? `${c.visits} visita(s)` : 'Comprou produto'}</p>
                    </div>
                  </div>
                  <span className="text-body-sm font-bold text-heading num shrink-0">{brl(c.spent)}</span>
                </div>
              ))
            )}
          </div>
        </div>
      )}

    </div>
  );
};

export default SalesPanel;
