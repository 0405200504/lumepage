'use client';

import React, { useCallback, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Transaction, Appointment, TransactionType, FixedExpense, ProductSale, Service } from '@/types/database';
import {
  ArrowDownLeft, ArrowUpRight, Plus, Trash2, X,
  Receipt, Wallet, TrendingUp, Calendar, Search, SlidersHorizontal,
  CreditCard, Store, PieChart, Repeat, AlertCircle, Clock4, CheckCircle2, ChevronRight as ChevronRightIcon
} from 'lucide-react';
import { useToast } from '../ui/Toast';
import {
  createTransactionAction, deleteTransactionAction,
  createFixedExpenseAction, deleteFixedExpenseAction, updatePaymentFeesAction,
} from '@/app/actions/crm';
import {
  paidItems, paymentSummary, paymentKeyLabel, sanitizeFees, hasAnyFee, formatPercent, feeRate,
  FEE_FIELDS, MAX_FEE_PERCENT, type PaymentFees,
} from '@/lib/payment';
import { formatDateBR } from '@/lib/whatsapp';
import { brl } from '@/lib/format';
import { indexServices, appointmentRevenueCents, productSaleRevenueCents, productSaleCostCents } from '@/lib/finance';
import {
  metricsForRange, compare, projectionForMonth, receivablesAging, inRange,
  fixedChargesInRange, seriesForRange,
  type DateRange,
} from '@/lib/analytics';
import {
  Period, periodFor, previousPeriod, periodLabel, periodPhrase, comparisonLabel, periodSlug,
  rangeLabel, addDays, isoOf,
} from '@/lib/period';
import {
  NO_REPASSE, MAX_REPASSE_PERCENT, hasRepasse, repasseItems, repasseSummary, sanitizeRepasse, type RepasseContext,
} from '@/lib/repasse';
import { isMultiPlace, activeLocations } from '@/lib/locations/places';
import { updateAccountRepasseAction } from '@/app/actions/locations';
import { Segmented } from '../ui/Segmented';
import { ExportMenu } from '../ui/ExportMenu';
import { Button } from '../ui/Button';
import { EmptyState } from '../ui/EmptyState';
import { DrillDownModal, DrillDownRow } from '../ui/DrillDownModal';
import { TechChart } from '../ui/charts/TechChart';
import { DonutChart, DonutSlice } from '../ui/charts/DonutChart';
import { AnimatedCounter } from '../ui/AnimatedCounter';
import { PeriodPicker } from '../ui/PeriodPicker';
import { toCSV, downloadCSV, centsToPlain } from '@/lib/export';

interface FinancePanelProps {
  professionalId: string;
  transactions: Transaction[];
  appointments: Appointment[];
  fixedExpenses: FixedExpense[];
  services: Service[];
  /** Produtos vendidos: entram como entrada no dia da venda (e o custo, como saída). */
  productSales?: ProductSale[];
  /** Taxas da maquininha salvas na conta (settings.payment_fees). */
  paymentFees?: Partial<PaymentFees> | null;
  /** Repasse ao espaço: locais, semana e o percentual da conta. */
  repasse?: RepasseContext;
}

const EXPENSE_CATS = ['Produtos e materiais', 'Aluguel', 'Energia/Água/Internet', 'Marketing', 'Salários/Comissões', 'Impostos', 'Equipamentos', 'Outros'];
const INCOME_CATS = ['Serviço avulso', 'Venda de produto', 'Pacote/Plano', 'Outros'];
const NO_SALES: ProductSale[] = [];
const DONUT_COLORS = ['#6B1525', '#8C2438', '#A94257', '#C66E84', '#DEA0B0', '#F0CBD5', '#CFCBCC', '#E3E0E1'];

const pad = (n: number) => n.toString().padStart(2, '0');
const idxOf = (y: number, m: number) => y * 12 + m;
const parseCents = (v: string) => {
  const clean = v.replace(/[^\d,.-]/g, '').replace(/\./g, '').replace(',', '.');
  return Math.round(parseFloat(clean) * 100);
};

interface LedgerItem {
  id: string; kind: TransactionType; amount_cents: number;
  category: string; description: string | null; date: string; auto?: boolean;
}

type TabType = 'overview' | 'ledger' | 'payments' | 'receivables' | 'categories' | 'fixed';
type DrillType = null | 'income' | 'expense' | 'profit' | 'receivable';

export const FinancePanel: React.FC<FinancePanelProps> = ({
  professionalId, transactions, appointments, fixedExpenses, services, productSales = NO_SALES, paymentFees = null, repasse = NO_REPASSE
}) => {
  const router = useRouter();
  const { success, error } = useToast();
  const now = new Date();
  const byId = useMemo(() => indexServices(services), [services]);
  const todayIso = isoOf(now);
  const [period, setPeriod] = useState<Period>(() => periodFor('month', todayIso));
  const range = useMemo<DateRange>(() => ({ start: period.start, end: period.end }), [period]);
  const prevRange = useMemo(() => previousPeriod(period), [period]);
  const phrase = periodPhrase(period, todayIso);
  const label = periodLabel(period, todayIso);

  const [activeTab, setActiveTab] = useState<TabType>('overview');
  const [drill, setDrill] = useState<DrillType>(null);
  const [searchLedger, setSearchLedger] = useState('');

  // Taxas da maquininha: valem para a conta toda e ficam salvas no servidor.
  const [fees, setFees] = useState<PaymentFees>(() => sanitizeFees(paymentFees));
  const [feeDraft, setFeeDraft] = useState<Record<string, string>>(() => {
    const f = sanitizeFees(paymentFees);
    return Object.fromEntries(FEE_FIELDS.map(({ key }) => [key, f[key] > 0 ? formatPercent(f[key]) : '']));
  });
  const [savingFees, setSavingFees] = useState(false);

  // Repasse ao espaço. Com vários locais, cada local tem o seu (editado em
  // Disponibilidade); num lugar só, o percentual é da conta e se edita aqui.
  const multiPlace = isMultiPlace(repasse.locations);
  const [accountRepasse, setAccountRepasse] = useState(() => sanitizeRepasse(repasse.accountPercent));
  const [repasseDraft, setRepasseDraft] = useState(() => { const p = sanitizeRepasse(repasse.accountPercent); return p > 0 ? formatPercent(p) : ''; });
  const [savingRepasse, setSavingRepasse] = useState(false);
  const repasseCtx = useMemo<RepasseContext>(() => ({ ...repasse, accountPercent: accountRepasse }), [repasse, accountRepasse]);
  const repasseOn = hasRepasse(repasseCtx);
  const saveRepasse = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingRepasse(true);
    try {
      const res = await updateAccountRepasseAction(professionalId, repasseDraft);
      if (!res.success) { error('Não foi possível salvar', res.error || 'Tente novamente.'); return; }
      setAccountRepasse(res.percent);
      setRepasseDraft(res.percent > 0 ? formatPercent(res.percent) : '');
      success('Repasse salvo', res.percent > 0 ? `O financeiro já separa ${formatPercent(res.percent)}% de cada atendimento para o espaço.` : 'O financeiro não desconta mais repasse.');
      router.refresh();
    } catch {
      error('Erro', 'Não foi possível salvar o repasse.');
    } finally {
      setSavingRepasse(false);
    }
  };
  const draftFees = useMemo(() => sanitizeFees(feeDraft), [feeDraft]);
  const feesDirty = JSON.stringify(draftFees) !== JSON.stringify(fees);
  const saveFees = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingFees(true);
    try {
      const res = await updatePaymentFeesAction(professionalId, draftFees);
      if (res.success && res.fees) {
        setFees(res.fees);
        success('Taxas salvas', 'O financeiro já desconta a taxa de cada pagamento.');
        router.refresh();
      } else error('Não deu para salvar', res.error || 'Tente de novo.');
    } finally { setSavingFees(false); }
  };

  // Formulário lançamento
  const [showForm, setShowForm] = useState(false);
  const [formType, setFormType] = useState<TransactionType>('expense');
  const [amount, setAmount] = useState('');
  const [category, setCategory] = useState('');
  const [description, setDescription] = useState('');
  const [date, setDate] = useState(`${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Contas fixas
  const [fxName, setFxName] = useState('');
  const [fxAmount, setFxAmount] = useState('');
  const [fxSaving, setFxSaving] = useState(false);

  // Itens do período: atendimentos faturados, lançamentos manuais e as contas
  // fixas — estas caem no dia 1º de cada mês, então só entram no período que
  // passa por um dia 1º.
  const periodAuto: LedgerItem[] = useMemo(() =>
    appointments
      .filter(a => (a.status === 'completed' || a.status === 'confirmed') && inRange(a.date, range.start, range.end))
      .map(a => ({
        id: `appt-${a.id}`, kind: 'income' as TransactionType, amount_cents: appointmentRevenueCents(a, byId),
        category: a.status === 'completed' ? 'Atendimento concluído' : 'Atendimento confirmado',
        description: `${a.service?.name ?? 'Serviço'} · ${a.client_name}`, date: a.date, auto: true,
      })).filter(i => i.amount_cents > 0),
  [appointments, range, byId]);

  // Produtos vendidos no período: a venda é uma entrada e o custo do que saiu
  // da prateleira, uma saída — é assim que o lucro do produto aparece.
  const periodProducts: LedgerItem[] = useMemo(() =>
    productSales
      .filter(s => inRange(s.date, range.start, range.end))
      .flatMap(s => {
        const what = `${s.quantity > 1 ? `${s.quantity}× ` : ''}${s.product_name}`;
        const items: LedgerItem[] = [{
          id: `sale-${s.id}`, kind: 'income', amount_cents: productSaleRevenueCents(s),
          category: 'Venda de produto', description: s.client_name ? `${what} · ${s.client_name}` : what,
          date: s.date, auto: true,
        }];
        const cost = productSaleCostCents(s);
        if (cost > 0) items.push({
          id: `sale-cost-${s.id}`, kind: 'expense', amount_cents: cost,
          category: 'Custo de produto vendido', description: what, date: s.date, auto: true,
        });
        return items;
      }).filter(i => i.amount_cents > 0),
  [productSales, range]);

  const periodManual: LedgerItem[] = useMemo(() =>
    transactions.filter(t => inRange(t.date, range.start, range.end))
      .map(t => ({ id: t.id, kind: t.type, amount_cents: t.amount_cents, category: t.category, description: t.description, date: t.date })),
  [transactions, range]);

  const periodFixed: LedgerItem[] = useMemo(() =>
    fixedChargesInRange(fixedExpenses, range).map(({ fixed: f, date: day }) => ({
      id: `fixed-${f.id}-${day}`, kind: 'expense' as TransactionType, amount_cents: f.amount_cents,
      category: 'Conta fixa', description: f.name, date: day, auto: true,
    })),
  [fixedExpenses, range]);

  // Taxa da maquininha: cada entrada paga no cartão (ou PIX com taxa) gera uma
  // saída automática, para o lucro mostrar o que de fato sobra.
  const periodPaid = useMemo(() => paidItems(appointments, byId, productSales, fees, range), [appointments, byId, productSales, fees, range]);
  const paySummary = useMemo(() => paymentSummary(periodPaid, fees), [periodPaid, fees]);
  const periodFees: LedgerItem[] = useMemo(() =>
    periodPaid.filter(p => p.feeCents > 0).map(p => ({
      id: `fee-${p.id}`, kind: 'expense' as TransactionType, amount_cents: p.feeCents,
      category: 'Taxa da maquininha',
      description: `${paymentKeyLabel(p.key)} ${formatPercent(feeRate(p.key, fees))}% · ${p.description}`,
      date: p.date, auto: true,
    })),
  [periodPaid, fees]);

  // Repasse ao espaço: a parte de cada atendimento que fica com o lugar onde
  // ela atende. Sai como despesa automática, igual à taxa.
  const periodRepasse = useMemo(() => repasseItems(appointments, byId, repasseCtx, range), [appointments, byId, repasseCtx, range]);
  const repSummary = useMemo(() => repasseSummary(periodRepasse), [periodRepasse]);
  const periodRepasseLedger: LedgerItem[] = useMemo(() =>
    periodRepasse.filter(p => p.repasseCents > 0).map(p => ({
      id: `rep-${p.id}`, kind: 'expense' as TransactionType, amount_cents: p.repasseCents,
      category: repasse.salon ? 'Comissão do salão' : 'Repasse ao espaço',
      description: `${p.placeName} ${formatPercent(p.percent)}% · ${p.description}`,
      date: p.date, auto: true,
    })),
  [periodRepasse, repasse.salon]);

  const periodItems = useMemo(
    () => [...periodAuto, ...periodProducts, ...periodManual, ...periodFixed, ...periodFees, ...periodRepasseLedger].sort((a, b) => b.date.localeCompare(a.date)),
    [periodAuto, periodProducts, periodManual, periodFixed, periodFees, periodRepasseLedger]
  );

  // Métricas — as contas fixas entram pela mesma regra do extrato acima.
  const resultFor = useCallback((r: DateRange) => {
    const m = metricsForRange(appointments, transactions, [], byId, r, { productSales });
    const fixedTotal = fixedChargesInRange(fixedExpenses, r).reduce((sum, c) => sum + c.fixed.amount_cents, 0);
    const income = m.grossRevenue + m.productRevenue + m.manualIncome;
    const cardFees = paidItems(appointments, byId, productSales, fees, r).reduce((sum, p) => sum + p.feeCents, 0);
    const placeShare = repasseItems(appointments, byId, repasseCtx, r).reduce((sum, p) => sum + p.repasseCents, 0);
    const expense = m.variableCosts + m.productCosts + m.fixedCosts + fixedTotal + cardFees + placeShare;
    const profit = income - expense;
    return { income, expense, profit, margin: income > 0 ? (profit / income) * 100 : 0 };
  }, [appointments, transactions, fixedExpenses, byId, productSales, fees, repasseCtx]);

  const current = useMemo(() => resultFor(range), [resultFor, range]);
  const previous = useMemo(() => resultFor(prevRange), [resultFor, prevRange]);
  const { income, expense } = current;
  const cmpProfit = compare(current.profit, previous.profit);
  // Sem nenhum movimento no período anterior não há base: o selo some em vez
  // de mostrar um "+100%" que não quer dizer nada.
  const hasPrevious = previous.income !== 0 || previous.expense !== 0;
  // Percentual só faz sentido sobre um lucro anterior positivo. Sobre prejuízo
  // ou quase zero (o dia 1º, que leva as contas fixas) ele vira "-4189%":
  // nesses casos o selo mostra a diferença em reais.
  const profitDelta = previous.profit > 0 && Math.abs(cmpProfit.deltaPct) < 1000
    ? `${cmpProfit.deltaPct >= 0 ? '+' : ''}${cmpProfit.deltaPct.toFixed(0)}%`
    : `${cmpProfit.abs >= 0 ? '+' : '−'} ${brl(Math.abs(cmpProfit.abs))}`;

  // Saldo acumulado
  const totalBalance = useMemo(() => {
    const today = new Date();
    const realIdx = idxOf(today.getFullYear(), today.getMonth());
    const incomeAll = appointments
      .filter(a => (a.status === 'completed' || a.status === 'confirmed'))
      .filter(a => { const [y, m] = a.date.split('-').map(Number); return idxOf(y, m - 1) <= realIdx; })
      .reduce((s, a) => s + appointmentRevenueCents(a, byId), 0)
      + transactions.filter(t => t.type === 'income').filter(t => { const [y, m] = t.date.split('-').map(Number); return idxOf(y, m - 1) <= realIdx; }).reduce((s, t) => s + t.amount_cents, 0)
      + productSales.filter(p => { const [y, m] = p.date.split('-').map(Number); return idxOf(y, m - 1) <= realIdx; }).reduce((s, p) => s + productSaleRevenueCents(p), 0);
    const manualExpenseAll = transactions.filter(t => t.type === 'expense').filter(t => { const [y, m] = t.date.split('-').map(Number); return idxOf(y, m - 1) <= realIdx; }).reduce((s, t) => s + t.amount_cents, 0);
    const fixedAll = fixedExpenses.filter(f => f.active).reduce((s, f) => {
      const c = new Date(f.created_at);
      const startIdx = idxOf(c.getFullYear(), c.getMonth());
      if (startIdx > realIdx) return s;
      return s + f.amount_cents * (realIdx - startIdx + 1);
    }, 0);
    const feesAll = paidItems(appointments, byId, productSales, fees)
      .filter(p => { const [y, m] = p.date.split('-').map(Number); return idxOf(y, m - 1) <= realIdx; })
      .reduce((s, p) => s + p.feeCents, 0);
    const repasseAll = repasseItems(appointments, byId, repasseCtx)
      .filter(p => { const [y, m] = p.date.split('-').map(Number); return idxOf(y, m - 1) <= realIdx; })
      .reduce((s, p) => s + p.repasseCents, 0);
    return incomeAll - manualExpenseAll - fixedAll - feesAll - repasseAll;
  }, [appointments, transactions, fixedExpenses, byId, productSales, fees, repasseCtx]);

  // Projeção & Pagamentos
  const projection = useMemo(() => projectionForMonth(appointments, byId), [appointments, byId]);
  const receivables = useMemo(() => receivablesAging(appointments, byId), [appointments, byId]);

  // Gráfico: o próprio período, dia a dia (ou semana/mês, se for longo). Um
  // dia sozinho não forma linha, então o dia mostra os 7 dias até ele.
  const chartRange = useMemo<DateRange>(
    () => (period.kind === 'day' ? { start: addDays(period.start, -6), end: period.end } : range),
    [period, range]
  );
  const chart = useMemo(() => seriesForRange(appointments, transactions, byId, chartRange, productSales), [appointments, transactions, byId, chartRange, productSales]);
  const chartCaption = period.kind === 'day'
    ? `7 dias até ${rangeLabel({ start: period.start, end: period.start }, todayIso)}`
    : chart.granularity === 'day' ? 'Dia a dia' : chart.granularity === 'week' ? 'Semana a semana' : 'Mês a mês';

  // "Todo o período" do calendário: do primeiro ao último movimento.
  const allTime = useMemo<DateRange | null>(() => {
    const dates = [...appointments.map(a => a.date), ...transactions.map(t => t.date), ...productSales.map(p => p.date)].filter(Boolean).sort();
    if (!dates.length) return null;
    const last = dates[dates.length - 1];
    return { start: dates[0], end: last > todayIso ? last : todayIso };
  }, [appointments, transactions, productSales, todayIso]);

  // Categorias
  const expenseByCat = useMemo(() => {
    const map: Record<string, number> = {};
    periodItems.filter(i => i.kind === 'expense').forEach(i => { map[i.category] = (map[i.category] || 0) + i.amount_cents; });
    return Object.entries(map).sort((a, b) => b[1] - a[1]);
  }, [periodItems]);

  const fixedMonthlyTotal = fixedExpenses.filter(f => f.active).reduce((s, f) => s + f.amount_cents, 0);

  // Olhando um dia que não é hoje, o lançamento novo já nasce naquele dia.
  const openForm = () => {
    setDate(period.kind === 'day' ? period.start : todayIso);
    setShowForm(true);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cents = parseCents(amount);
    if (!cents || cents <= 0) { error('Valor inválido', 'Informe um valor maior que zero.'); return; }
    setSaving(true);
    try {
      const res = await createTransactionAction(professionalId, {
        type: formType, amountCents: cents, category: category || (formType === 'expense' ? 'Outros' : 'Serviço avulso'),
        description, date,
      });
      if (res.success) { success('Lançamento salvo!', 'Controle financeiro atualizado.'); setShowForm(false); setAmount(''); setCategory(''); setDescription(''); router.refresh(); }
      else error('Falha', res.error || 'Não foi possível salvar.');
    } finally { setSaving(false); }
  };

  const remove = async (id: string) => {
    setDeletingId(id);
    try {
      const res = await deleteTransactionAction(professionalId, id);
      if (res.success) { success('Removido', 'Lançamento excluído.'); router.refresh(); }
      else error('Falha', res.error || 'Não foi possível excluir.');
    } finally { setDeletingId(null); }
  };

  const addFixed = async (e: React.FormEvent) => {
    e.preventDefault();
    const cents = parseCents(fxAmount);
    if (!fxName.trim()) { error('Nome obrigatório', 'Dê um nome para a conta fixa.'); return; }
    if (!cents || cents <= 0) { error('Valor inválido', 'Informe um valor maior que zero.'); return; }
    setFxSaving(true);
    try {
      const res = await createFixedExpenseAction(professionalId, fxName, cents);
      if (res.success) { success('Conta fixa adicionada!', 'Ela entra automaticamente em todo mês.'); setFxName(''); setFxAmount(''); router.refresh(); }
      else error('Falha', res.error || 'Não foi possível salvar.');
    } finally { setFxSaving(false); }
  };

  const removeFixed = async (id: string) => {
    const res = await deleteFixedExpenseAction(professionalId, id);
    if (res.success) { success('Removida', 'Conta fixa excluída.'); router.refresh(); }
    else error('Falha', res.error || 'Erro.');
  };

  const drillData = useMemo((): { title: string; rows: DrillDownRow[] } => {
    if (drill === 'income') return {
      title: `Entradas ${phrase}`,
      rows: periodItems.filter(i => i.kind === 'income').map(i => ({ id: i.id, title: i.category, subtitle: `${i.description ?? ''} · ${formatDateBR(i.date)}`, amountCents: i.amount_cents, tone: 'in' as const })),
    };
    if (drill === 'expense') return {
      title: `Saídas ${phrase}`,
      rows: periodItems.filter(i => i.kind === 'expense').map(i => ({ id: i.id, title: i.category, subtitle: `${i.description ?? ''} · ${formatDateBR(i.date)}`, amountCents: i.amount_cents, tone: 'out' as const })),
    };
    if (drill === 'profit') return {
      title: `Composição do lucro ${phrase}`,
      rows: periodItems.map(i => ({ id: i.id, title: i.category, subtitle: `${i.description ?? ''} · ${formatDateBR(i.date)}`, amountCents: i.amount_cents, tone: i.kind === 'income' ? 'in' as const : 'out' as const })),
    };
    if (drill === 'receivable') return {
      title: 'Contas a receber',
      rows: [...receivables.overdue.items, ...receivables.dueSoon.items].map(r => ({
        id: r.appointment.id, title: r.appointment.client_name,
        subtitle: `${r.appointment.service?.name ?? 'Serviço'} · ${formatDateBR(r.appointment.date)}${r.daysOverdue > 0 ? ` · ${r.daysOverdue}d vencido` : ''}`,
        amountCents: r.amount, tone: 'neutral' as const,
      })),
    };
    return { title: '', rows: [] };
  }, [drill, periodItems, receivables, phrase]);

  const exportLedgerCSV = () => {
    const csv = toCSV(periodItems, [
      { header: 'Data', value: i => formatDateBR(i.date) },
      { header: 'Tipo', value: i => i.kind === 'income' ? 'Entrada' : 'Saída' },
      { header: 'Categoria', value: i => i.category },
      { header: 'Descrição', value: i => i.description ?? '' },
      { header: 'Valor', value: i => `${i.kind === 'expense' ? '-' : ''}${centsToPlain(i.amount_cents)}` },
    ]);
    downloadCSV(`extrato-${periodSlug(period)}`, csv);
  };

  const tabs = [
    { key: 'overview' as const, label: 'Visão geral' },
    { key: 'ledger' as const, label: 'Extrato' },
    { key: 'payments' as const, label: 'Pagamentos e repasse' },
    { key: 'receivables' as const, label: 'A receber' },
    { key: 'categories' as const, label: 'Categorias' },
    { key: 'fixed' as const, label: 'Contas fixas' },
  ];

  const filteredLedgerItems = useMemo(() => {
    if (!searchLedger.trim()) return periodItems;
    const q = searchLedger.toLowerCase();
    return periodItems.filter(i => i.category.toLowerCase().includes(q) || (i.description && i.description.toLowerCase().includes(q)));
  }, [periodItems, searchLedger]);

  return (
    <div className="space-y-5 max-w-5xl mx-auto">
      {/* 1. SELETOR DE PERÍODO / CABEÇALHO BANCÁRIO */}
      <PeriodPicker
        value={period}
        onChange={setPeriod}
        today={todayIso}
        allTime={allTime}
        className="no-print pt-1"
        action={
          <Button
            size="sm"
            data-tour="module-action"
            onClick={openForm}
            aria-label="Novo lançamento"
            className="rounded-full bg-wine-700 hover:bg-wine-800 text-white font-bold max-sm:w-11 max-sm:px-0"
            leadingIcon={<Plus className="h-5 w-5 sm:h-4 sm:w-4" aria-hidden />}
          >
            {/* No celular fica só o +, redondo, ao lado da data. */}
            <span className="hidden sm:inline">Novo lançamento</span>
          </Button>
        }
      />
      <p className="print-only text-body-sm text-n-600">Período: {label}</p>

      {/* 2. ABAS NAVEGAÇÃO LIMPA */}
      <div className="no-print">
        <Segmented items={tabs} value={activeTab} onChange={setActiveTab} />
      </div>

      {/* ===================== TAB 1: VISÃO GERAL (INTERFACE BANCO MODERNO) ===================== */}
      {activeTab === 'overview' && (
        <div className="space-y-4 animate-fade-up">
          
          {/* HERO BANCO: Saldo & Lucro com Clareza Absoluta */}
          <div className="bg-surface rounded-2xl p-6 sm:p-7 border border-line shadow-xs space-y-5">
            <div>
              <span className="text-caption font-semibold text-n-500 block">
                Lucro líquido {phrase}
              </span>
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 mt-1">
                <p className={`text-display font-bold num tracking-tight leading-none ${current.profit >= 0 ? 'text-heading' : 'text-danger'}`}>
                  <AnimatedCounter value={current.profit} format={brl} />
                </p>
                {hasPrevious && (
                  <span className="inline-flex items-center gap-1.5">
                    <span className={`text-caption font-bold px-2 py-0.5 rounded-full num ${cmpProfit.abs >= 0 ? 'bg-success-bg text-success' : 'bg-danger-bg text-danger'}`}>
                      {profitDelta}
                    </span>
                    <span className="text-caption text-n-500">{comparisonLabel(period.kind)}</span>
                  </span>
                )}
              </div>
              <span className="text-caption text-n-500 block mt-1.5">
                Saldo total em caixa: <strong className="text-heading num font-bold">{brl(totalBalance)}</strong>
              </span>
            </div>

            {/* ENTRADAS vs SAÍDAS: 2 Blocos Limpos */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-3 border-t border-line">
              
              {/* Bloco Entradas */}
              <div
                onClick={() => setDrill('income')}
                className="p-4 rounded-xl bg-surface-2/60 hover:bg-success-bg/30 border border-line/60 transition-colors cursor-pointer flex items-center justify-between"
              >
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-full bg-success-bg text-success flex items-center justify-center shrink-0">
                    <ArrowDownLeft className="h-5 w-5" />
                  </div>
                  <div>
                    <span className="text-micro font-bold text-n-500 uppercase tracking-wider block">Entradas</span>
                    <span className="text-body font-bold text-heading num">{brl(income)}</span>
                  </div>
                </div>
                <ChevronRightIcon className="h-4 w-4 text-n-400" />
              </div>

              {/* Bloco Saídas */}
              <div
                onClick={() => setDrill('expense')}
                className="p-4 rounded-xl bg-surface-2/60 hover:bg-danger-bg/30 border border-line/60 transition-colors cursor-pointer flex items-center justify-between"
              >
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-full bg-danger-bg text-danger flex items-center justify-center shrink-0">
                    <ArrowUpRight className="h-5 w-5" />
                  </div>
                  <div>
                    <span className="text-micro font-bold text-n-500 uppercase tracking-wider block">Saídas</span>
                    <span className="text-body font-bold text-danger num">− {brl(expense)}</span>
                  </div>
                </div>
                <ChevronRightIcon className="h-4 w-4 text-n-400" />
              </div>
            </div>
          </div>

          {/* GRÁFICO DE EVOLUÇÃO LIMPO (SEM RUÍDO) */}
          <div className="bg-surface rounded-2xl p-5 sm:p-6 border border-line shadow-xs">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="text-body font-bold text-heading">Evolução do faturamento</h3>
                <p className="text-caption text-n-500">{chartCaption}</p>
              </div>
              <span className="text-caption font-bold text-wine-700 bg-wine-50 px-2.5 py-1 rounded-full">
                Margem {current.margin.toFixed(0)}%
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
                { name: 'Faturamento', color: 'var(--color-wine-700)', values: chart.points.map(p => p.gross / 100) },
              ]}
            />
          </div>

          {/* ÚLTIMAS MOVIMENTAÇÕES (FEED BANCÁRIO) */}
          <div className="bg-surface rounded-2xl border border-line shadow-xs overflow-hidden">
            <div className="p-4 sm:p-5 border-b border-line flex items-center justify-between">
              <h3 className="text-body font-bold text-heading">Últimas movimentações</h3>
              <button
                onClick={() => setActiveTab('ledger')}
                className="text-caption font-bold text-wine-700 hover:text-wine-800"
              >
                Ver extrato completo →
              </button>
            </div>

            <div className="divide-y divide-line">
              {periodItems.length === 0 ? (
                <p className="text-caption text-n-500 py-8 text-center">Nenhuma movimentação registrada no período.</p>
              ) : (
                periodItems.slice(0, 5).map((item) => {
                  const isInc = item.kind === 'income';
                  return (
                    <div key={item.id} className="p-4 flex items-center justify-between gap-3 hover:bg-n-25 transition-colors">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${isInc ? 'bg-success-bg text-success' : 'bg-danger-bg text-danger'}`}>
                          {isInc ? <ArrowDownLeft className="h-4 w-4" /> : <ArrowUpRight className="h-4 w-4" />}
                        </div>
                        <div className="min-w-0">
                          <p className="text-body-sm font-bold text-heading truncate">{item.category}</p>
                          <p className="text-caption text-n-500 truncate">
                            {formatDateBR(item.date)}{item.description ? ` · ${item.description}` : ''}
                          </p>
                        </div>
                      </div>
                      <span className={`text-body-sm font-bold num shrink-0 ${isInc ? 'text-success' : 'text-heading'}`}>
                        {isInc ? '+' : '−'} {brl(item.amount_cents)}
                      </span>
                    </div>
                  );
                })
              )}
            </div>
          </div>

        </div>
      )}

      {/* ===================== TAB: FORMAS DE PAGAMENTO E TAXAS ===================== */}
      {activeTab === 'payments' && (
        <div className="space-y-4 animate-fade-up">
          <div className="bg-surface rounded-2xl border border-line shadow-xs overflow-hidden">
            <div className="p-5 sm:p-6 border-b border-line">
              <h3 className="text-body font-bold text-heading">Como você recebeu {phrase}</h3>
              <p className="text-caption text-n-500 mt-0.5">
                Atendimentos concluídos ou confirmados e produtos vendidos, pela forma de pagamento registrada.
              </p>
            </div>

            {paySummary.rows.length === 0 ? (
              <p className="text-caption text-n-500 py-10 text-center">Nenhum recebimento no período.</p>
            ) : (
              <>
                <div className="divide-y divide-line">
                  {paySummary.rows.map((r) => (
                    <div key={r.key || 'none'} className="px-5 sm:px-6 py-3.5 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-body-sm font-bold text-heading">{r.label}</p>
                        <p className="text-caption text-n-500">
                          {r.count} {r.count === 1 ? 'recebimento' : 'recebimentos'}
                          {paySummary.gross > 0 && <> · {Math.round((r.grossCents / paySummary.gross) * 100)}% do total</>}
                        </p>
                        {r.feeCents > 0 && (
                          <p className="text-caption text-n-500 num">
                            Taxa de {formatPercent(r.ratePercent)}%: − {brl(r.feeCents)}
                          </p>
                        )}
                      </div>
                      <div className="text-right shrink-0">
                        <p className="text-body-sm font-bold text-heading num">{brl(r.grossCents)}</p>
                        {r.feeCents > 0 && (
                          <p className="text-caption text-n-500 num whitespace-nowrap">sobra {brl(r.netCents)}</p>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
                <div className="grid grid-cols-3 border-t border-line bg-surface-2">
                  {([['Recebido', paySummary.gross, 'text-heading'], ['Taxas', paySummary.fee, paySummary.fee > 0 ? 'text-danger' : 'text-heading'], ['Sobra', paySummary.net, 'text-success']] as const).map(([k, v, tone], i) => (
                    <div key={k} className={`px-4 sm:px-6 py-3.5 ${i > 0 ? 'border-l border-line' : ''}`}>
                      <p className="text-caption font-semibold text-n-500">{k}</p>
                      <p className={`text-body font-bold num mt-0.5 ${tone}`}>{k === 'Taxas' && v > 0 ? '− ' : ''}{brl(v)}</p>
                    </div>
                  ))}
                </div>
              </>
            )}
            {paySummary.rows.some(r => r.key === '') && (
              <p className="px-5 sm:px-6 py-3 border-t border-line text-caption text-n-500">
                “Não informado” são recebimentos sem forma de pagamento. Abra o agendamento ou a venda e escolha como foi pago para a taxa entrar na conta.
              </p>
            )}
          </div>

          {/* Repasse ao espaço */}
          <div className="bg-surface rounded-2xl border border-line shadow-xs overflow-hidden">
            <div className="p-5 sm:p-6 flex items-start gap-3">
              <div className="w-9 h-9 rounded-full bg-n-100 text-wine-700 flex items-center justify-center shrink-0">
                <Store className="h-4 w-4" aria-hidden />
              </div>
              <div className="min-w-0">
                <h3 className="text-body font-bold text-heading">{repasse.salon ? 'Comissão do salão' : 'Repasse ao espaço'}</h3>
                <p className="text-caption text-n-500 mt-0.5">
                  Atende no espaço de outra pessoa e deixa uma porcentagem lá? Informe quanto, e o Lume separa de cada atendimento a parte do espaço e a sua.
                </p>
              </div>
            </div>

            {repasseOn && repSummary.rows.length > 0 && (
              <>
                <div className="divide-y divide-n-100 border-t border-line">
                  {repSummary.rows.map(r => (
                    <div key={r.placeId} className="flex items-start justify-between gap-3 px-5 sm:px-6 py-3.5">
                      <div className="min-w-0">
                        <p className="text-body-sm font-bold text-heading">{r.placeName}</p>
                        <p className="text-caption text-n-500">
                          {r.count} {r.count === 1 ? 'atendimento' : 'atendimentos'} · {brl(r.grossCents)} faturados
                        </p>
                        <p className="text-caption text-n-500 num">
                          {r.percent > 0 ? `Repasse de ${formatPercent(r.percent)}%: − ${brl(r.repasseCents)}` : 'Sem repasse neste local'}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="text-micro text-n-500">Fica com você</p>
                        <p className="text-body-sm font-bold text-heading num">{brl(r.keepCents)}</p>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="grid grid-cols-3 border-t border-line bg-surface-2">
                  {([['Faturado', repSummary.gross, 'text-heading'], ['Repasse', repSummary.repasse, repSummary.repasse > 0 ? 'text-danger' : 'text-heading'], ['Fica com você', repSummary.keep, 'text-success']] as const).map(([k, v, tone], i) => (
                    <div key={k} className={`px-3 sm:px-6 py-3.5 ${i > 0 ? 'border-l border-line' : ''}`}>
                      <p className="text-micro text-n-500">{k}</p>
                      <p className={`text-body-sm font-bold num ${tone}`}>{brl(v)}</p>
                    </div>
                  ))}
                </div>
              </>
            )}
            {repasseOn && repSummary.rows.length === 0 && (
              <p className="border-t border-line px-5 sm:px-6 py-4 text-caption text-n-500">Nenhum atendimento faturado {phrase}.</p>
            )}

            {repasse.salon ? (
              <p className="border-t border-line px-5 sm:px-6 py-4 text-caption text-n-600">
                Você faz parte da equipe do <strong className="text-heading">{repasse.salon.name}</strong>.{' '}
                {sanitizeRepasse(repasse.salon.percent) > 0
                  ? <>A comissão do salão é de <strong className="text-heading num">{formatPercent(sanitizeRepasse(repasse.salon.percent))}%</strong> de cada atendimento, definida pela dona do salão.</>
                  : 'A dona do salão definiu que você fica com 100% dos atendimentos.'}
              </p>
            ) : multiPlace ? (
              <div className="border-t border-line px-5 sm:px-6 py-4">
                <ul className="space-y-1.5">
                  {activeLocations(repasse.locations).map(l => (
                    <li key={l.id} className="flex items-center justify-between gap-3 text-body-sm">
                      <span className="min-w-0 truncate text-ink">{l.name}</span>
                      <span className="shrink-0 num font-semibold text-heading">
                        {sanitizeRepasse(l.repasse_percent) > 0 ? `${formatPercent(sanitizeRepasse(l.repasse_percent))}% para o espaço` : 'Sem repasse'}
                      </span>
                    </li>
                  ))}
                </ul>
                <p className="mt-3 text-caption text-n-500">
                  Cada local tem o seu repasse. Para mudar, abra <a href="/dashboard/availability" className="font-semibold text-wine-700 underline underline-offset-2">Disponibilidade</a> e toque no local.
                </p>
              </div>
            ) : (
              <form onSubmit={saveRepasse} className="border-t border-line px-5 sm:px-6 py-4">
                <label htmlFor="repasse-conta" className="text-caption font-semibold text-ink">Quanto do atendimento fica com o espaço</label>
                <div className="mt-1.5 flex flex-wrap items-center gap-3">
                  <div className="relative w-36">
                    <input
                      id="repasse-conta"
                      inputMode="decimal"
                      value={repasseDraft}
                      onChange={e => setRepasseDraft(e.target.value.replace(/[^\d.,]/g, '').slice(0, 5))}
                      placeholder="0"
                      className="w-full pl-4 pr-9 py-3 bg-n-100 border border-line rounded-xl text-base font-bold text-heading num focus:outline-none focus:border-wine-700 focus:ring-2 focus:ring-wine-700/15 transition-ui"
                    />
                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-body-sm font-bold text-n-500" aria-hidden>%</span>
                  </div>
                  <Button type="submit" loading={savingRepasse} disabled={sanitizeRepasse(repasseDraft) === accountRepasse}>Salvar repasse</Button>
                </div>
                <p className="mt-2 text-caption text-n-500">
                  {sanitizeRepasse(repasseDraft) > 0
                    ? `De cada R$ 100,00 em serviços, ${brl(Math.round(sanitizeRepasse(repasseDraft) * 100))} vão para o espaço e ${brl(Math.round((100 - sanitizeRepasse(repasseDraft)) * 100))} ficam com você.`
                    : 'Deixe em branco se o espaço é seu ou se você paga um aluguel fixo (esse entra em Contas fixas).'}
                  {' '}O máximo aceito é {MAX_REPASSE_PERCENT}%. Vale para os serviços, não para os produtos vendidos. Mudar o percentual refaz a conta dos períodos anteriores.
                </p>
              </form>
            )}
          </div>

          <form onSubmit={saveFees} className="bg-surface rounded-2xl p-5 sm:p-6 border border-line shadow-xs space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-full bg-n-100 text-wine-700 flex items-center justify-center shrink-0">
                <CreditCard className="h-4 w-4" aria-hidden />
              </div>
              <div>
                <h3 className="text-body font-bold text-heading">Taxas da maquininha</h3>
                <p className="text-caption text-n-500 mt-0.5">
                  Informe quanto a sua maquininha cobra em cada forma de pagamento. O Lume desconta a taxa de cada recebimento e lança como saída no extrato.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {FEE_FIELDS.map(({ key, label: fieldLabel, hint }) => (
                <label key={key} className="block">
                  <span className="text-caption font-bold text-heading">{fieldLabel}</span>
                  <span className="relative block mt-1">
                    <input
                      inputMode="decimal"
                      placeholder="0"
                      value={feeDraft[key] ?? ''}
                      onChange={(e) => setFeeDraft(prev => ({ ...prev, [key]: e.target.value.replace(/[^\d.,]/g, '').slice(0, 5) }))}
                      aria-label={`Taxa de ${fieldLabel}, em porcentagem`}
                      className="w-full pl-3 pr-9 py-2.5 bg-surface-2 border border-line rounded-xl text-base sm:text-body-sm font-bold text-heading num focus-visible:outline-2 focus-visible:outline-wine-700"
                    />
                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-body-sm font-bold text-n-500" aria-hidden>%</span>
                  </span>
                  <span className="text-caption text-n-500 block mt-1">{hint}</span>
                </label>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-caption text-n-500">
                Dinheiro não tem taxa. O máximo aceito é {MAX_FEE_PERCENT}%. Mudar a taxa refaz a conta dos períodos anteriores também.
              </p>
              <Button type="submit" loading={savingFees} disabled={!feesDirty} className="rounded-xl bg-wine-700 text-white">
                Salvar taxas
              </Button>
            </div>
            {!hasAnyFee(fees) && (
              <p className="text-caption text-n-600 bg-n-50 border border-line rounded-xl px-3 py-2">
                Nenhuma taxa informada ainda: o lucro está sendo calculado sem desconto de maquininha.
              </p>
            )}
          </form>
        </div>
      )}

      {/* ===================== TAB 2: EXTRATO COMPLETO ===================== */}
      {activeTab === 'ledger' && (
        <div className="bg-surface rounded-2xl border border-line shadow-xs overflow-hidden animate-fade-up">
          <div className="p-4 sm:p-5 border-b border-line flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-n-500" />
              <input
                value={searchLedger}
                onChange={(e) => setSearchLedger(e.target.value)}
                placeholder="Buscar no extrato..."
                className="w-full pl-9 pr-3 py-2 bg-surface-2 rounded-xl text-body-sm text-heading border border-line focus-visible:outline-2 focus-visible:outline-wine-700"
              />
            </div>
            <ExportMenu onCSV={exportLedgerCSV} />
          </div>

          <div className="divide-y divide-line max-h-[600px] overflow-y-auto">
            {filteredLedgerItems.length === 0 ? (
              <p className="text-caption text-n-500 py-12 text-center">Nenhum lançamento encontrado.</p>
            ) : (
              filteredLedgerItems.map((item) => {
                const isInc = item.kind === 'income';
                return (
                  <div key={item.id} className="p-4 flex items-center justify-between gap-3 hover:bg-n-25 transition-colors group">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${isInc ? 'bg-success-bg text-success' : 'bg-danger-bg text-danger'}`}>
                        {isInc ? <ArrowDownLeft className="h-4 w-4" /> : <ArrowUpRight className="h-4 w-4" />}
                      </div>
                      <div className="min-w-0">
                        <p className="text-body-sm font-bold text-heading truncate">{item.category}</p>
                        <p className="text-caption text-n-500 truncate">
                          {formatDateBR(item.date)}{item.description ? ` · ${item.description}` : ''}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <span className={`text-body-sm font-bold num ${isInc ? 'text-success' : 'text-heading'}`}>
                        {isInc ? '+' : '−'} {brl(item.amount_cents)}
                      </span>
                      {!item.auto && (
                        <button
                          onClick={() => remove(item.id)}
                          disabled={deletingId === item.id}
                          className="p-1 text-n-400 hover:text-danger opacity-0 group-hover:opacity-100 transition-opacity"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* ===================== TAB 3: CONTAS A RECEBER ===================== */}
      {activeTab === 'receivables' && (
        <div className="space-y-4 animate-fade-up">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="bg-surface rounded-2xl p-5 border border-line shadow-xs">
              <span className="text-micro font-bold text-danger uppercase tracking-wider block">Vencidos</span>
              <p className="text-h1 font-bold text-danger num mt-1">{brl(receivables.overdue.total)}</p>
              <span className="text-caption text-n-500 block mt-1">
                {receivables.overdue.items.length} agendamento(s) com data passada
              </span>
            </div>

            <div className="bg-surface rounded-2xl p-5 border border-line shadow-xs">
              <span className="text-micro font-bold text-n-500 uppercase tracking-wider block">A Vencer</span>
              <p className="text-h1 font-bold text-heading num mt-1">{brl(receivables.dueSoon.total)}</p>
              <span className="text-caption text-n-500 block mt-1">
                {receivables.dueSoon.items.length} agendamentos confirmados
              </span>
            </div>
          </div>

          <div className="bg-surface rounded-2xl border border-line shadow-xs overflow-hidden">
            <div className="p-4 border-b border-line">
              <h3 className="text-body font-bold text-heading">Detalhamento a receber</h3>
            </div>
            <div className="divide-y divide-line">
              {[...receivables.overdue.items, ...receivables.dueSoon.items].length === 0 ? (
                <p className="text-caption text-n-500 py-8 text-center">Nenhum valor pendente a receber.</p>
              ) : (
                [...receivables.overdue.items, ...receivables.dueSoon.items].map((r) => (
                  <div key={r.appointment.id} className="p-4 flex items-center justify-between gap-3">
                    <div>
                      <p className="text-body-sm font-bold text-heading">{r.appointment.client_name}</p>
                      <p className="text-caption text-n-500">
                        {r.appointment.service?.name ?? 'Serviço'} · {formatDateBR(r.appointment.date)}
                        {r.daysOverdue > 0 && <span className="text-danger font-bold"> · {r.daysOverdue}d vencido</span>}
                      </p>
                    </div>
                    <span className="text-body font-bold text-heading num">{brl(r.amount)}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* ===================== TAB 4: CATEGORIAS ===================== */}
      {activeTab === 'categories' && (
        <div className="bg-surface rounded-2xl p-5 sm:p-6 border border-line shadow-xs space-y-4 animate-fade-up">
          <h3 className="text-body font-bold text-heading">Gastos por categoria</h3>
          {expenseByCat.length === 0 ? (
            <p className="text-caption text-n-500 py-8 text-center">Sem saídas registradas neste período.</p>
          ) : (
            <DonutChart format={brl} data={expenseByCat.map(([cat, val], i): DonutSlice => ({ label: cat, value: val, color: DONUT_COLORS[i % DONUT_COLORS.length] }))} />
          )}
        </div>
      )}

      {/* ===================== TAB 5: CONTAS FIXAS ===================== */}
      {activeTab === 'fixed' && (
        <div className="bg-surface rounded-2xl p-5 sm:p-6 border border-line shadow-xs space-y-5 animate-fade-up">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-body font-bold text-heading">Contas fixas mensais</h3>
              <p className="text-caption text-n-500">Lançadas automaticamente todo mês</p>
            </div>
            {fixedMonthlyTotal > 0 && (
              <span className="text-body font-bold text-danger num">{brl(fixedMonthlyTotal)}/mês</span>
            )}
          </div>

          <form onSubmit={addFixed} className="flex flex-col sm:flex-row gap-2">
            <input
              placeholder="Ex: Aluguel, Internet..."
              value={fxName}
              onChange={(e) => setFxName(e.target.value)}
              className="flex-1 px-3 py-2 bg-surface-2 border border-line rounded-xl text-body-sm text-heading"
            />
            <input
              inputMode="decimal"
              placeholder="R$ 0,00"
              value={fxAmount}
              onChange={(e) => setFxAmount(e.target.value)}
              className="w-full sm:w-32 px-3 py-2 bg-surface-2 border border-line rounded-xl text-body-sm font-bold text-heading"
            />
            <Button type="submit" loading={fxSaving} className="rounded-xl bg-wine-700 text-white">Adicionar</Button>
          </form>

          <div className="divide-y divide-line">
            {fixedExpenses.filter(f => f.active).length === 0 ? (
              <p className="text-caption text-n-500 py-6 text-center">Nenhuma conta fixa cadastrada.</p>
            ) : (
              fixedExpenses.filter(f => f.active).map(f => (
                <div key={f.id} className="py-3 flex items-center justify-between">
                  <div>
                    <p className="text-body-sm font-bold text-heading">{f.name}</p>
                    <p className="text-caption text-n-500">Desde {formatDateBR(f.created_at.split('T')[0])}</p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="text-body-sm font-bold text-danger num">{brl(f.amount_cents)}</span>
                    <button onClick={() => removeFixed(f.id)} className="p-1 text-n-400 hover:text-danger">
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* MODAL NOVO LANÇAMENTO */}
      {showForm && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4" role="dialog" aria-modal="true">
          <div className="sheet-backdrop absolute inset-0 bg-black/40 backdrop-blur-xs" onClick={() => setShowForm(false)} />
          <div className="relative w-full sm:max-w-md bg-surface rounded-t-3xl sm:rounded-2xl p-6 shadow-xl border border-line z-10">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-h3 font-bold text-heading">Novo lançamento</h3>
              <button onClick={() => setShowForm(false)} className="p-1.5 rounded-full hover:bg-surface-2 text-n-500">
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={submit} className="space-y-4">
              <div className="grid grid-cols-2 gap-1 bg-surface-2 rounded-xl p-1">
                <button type="button" onClick={() => setFormType('expense')} className={`py-2 rounded-lg text-caption font-bold ${formType === 'expense' ? 'bg-danger text-white' : 'text-n-600'}`}>Saída</button>
                <button type="button" onClick={() => setFormType('income')} className={`py-2 rounded-lg text-caption font-bold ${formType === 'income' ? 'bg-success text-white' : 'text-n-600'}`}>Entrada</button>
              </div>
              <div>
                <label className="text-micro font-bold text-n-500 uppercase tracking-wider block mb-1">Valor</label>
                <input inputMode="decimal" required placeholder="0,00" value={amount} onChange={(e) => setAmount(e.target.value)} className="w-full px-3 py-2.5 bg-surface-2 border border-line rounded-xl text-h2 font-bold num text-heading" />
              </div>
              <div>
                <label className="text-micro font-bold text-n-500 uppercase tracking-wider block mb-1">Categoria</label>
                <input list="fin-cats-modal" placeholder="Selecione ou digite" value={category} onChange={(e) => setCategory(e.target.value)} className="w-full px-3 py-2 bg-surface-2 border border-line rounded-xl text-body-sm text-heading" />
                <datalist id="fin-cats-modal">{(formType === 'expense' ? EXPENSE_CATS : INCOME_CATS).map(c => <option key={c} value={c} />)}</datalist>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-micro font-bold text-n-500 uppercase tracking-wider block mb-1">Data</label>
                  <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="w-full px-3 py-2 bg-surface-2 border border-line rounded-xl text-body-sm text-heading" />
                </div>
                <div>
                  <label className="text-micro font-bold text-n-500 uppercase tracking-wider block mb-1">Descrição</label>
                  <input placeholder="Opcional" value={description} onChange={(e) => setDescription(e.target.value)} className="w-full px-3 py-2 bg-surface-2 border border-line rounded-xl text-body-sm text-heading" />
                </div>
              </div>
              <Button type="submit" size="lg" loading={saving} className="w-full rounded-xl bg-wine-700 text-white font-bold">Salvar lançamento</Button>
            </form>
          </div>
        </div>
      )}

      {/* Drill Down Modal */}
      <DrillDownModal
        open={drill !== null}
        title={drillData.title}
        subtitle={label}
        rows={drillData.rows}
        onClose={() => setDrill(null)}
      />
    </div>
  );
};

export default FinancePanel;
