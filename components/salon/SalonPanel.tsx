'use client';

import React, { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  LogOut, Store, UserPlus, CalendarDays, Users, Wallet, Settings2, ChevronLeft, ChevronRight,
  ExternalLink, Copy, Crown, ShieldCheck, Percent, MoreHorizontal, Mail, CalendarRange, X,
} from 'lucide-react';
import { useToast } from '@/components/ui/Toast';
import { LumeLogo } from '@/components/ui/LumeLogo';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { Field } from '@/components/ui/Field';
import { Segmented } from '@/components/ui/Segmented';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { PeriodPicker } from '@/components/ui/PeriodPicker';
import { brl } from '@/lib/format';
import { formatPercent } from '@/lib/payment';
import { MAX_REPASSE_PERCENT, repasseCents, sanitizeRepasse } from '@/lib/repasse';
import { addDays, isoOf, periodFor, periodPhrase, type Period } from '@/lib/period';
import { formatDateBR } from '@/lib/whatsapp';
import type { SalonPanelData, SalonMember } from '@/lib/salon/panel-data';
import {
  actAsProfessionalAction, exitActingAction, createProfessionalForSalonAction, inviteProfessionalAction,
  cancelInviteAction, setSalonShareAction, removeFromSalonAction, setManagerAction, updateSalonInfoAction,
} from '@/app/actions/salon';

/**
 * ============================================================================
 * PAINEL DO SALÃO — a visão da dona/gerente
 * ============================================================================
 * Resumo do período (faturamento da equipe, parte do salão, ranking), a agenda
 * do dia de todo mundo, a equipe (comissão, gerente, convite, abrir o painel de
 * cada uma) e os dados da página pública do salão.
 */

type Tab = 'resumo' | 'agenda' | 'equipe' | 'salao';

const BILLED = new Set(['completed', 'confirmed']);
const STATUS_LABEL: Record<string, string> = {
  pending: 'Aguardando', confirmed: 'Confirmado', completed: 'Concluído', cancelled: 'Cancelado', no_show: 'Faltou',
};
const STATUS_TONE: Record<string, string> = {
  pending: 'bg-warning/10 text-warning', confirmed: 'bg-success/10 text-success', completed: 'bg-n-100 text-n-600',
  cancelled: 'bg-danger/10 text-danger', no_show: 'bg-danger/10 text-danger',
};
// Uma cor por pessoa da equipe na agenda (tons da marca, do mais escuro ao mais claro).
const MEMBER_TONES = ['#6B1525', '#C66E84', '#4B4446', '#A94257', '#DEA0B0', '#8C7A7E', '#8C2438', '#B7AFB1'];

const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]?.toUpperCase()).join('');
const onlyPercent = (v: string) => v.replace(/[^\d.,]/g, '').slice(0, 5);
const pctText = (v: number | null | undefined) => (v && v > 0 ? `${formatPercent(v)}%` : '—');

interface SalonPanelProps {
  data: SalonPanelData;
  managerName: string;
  /** A dona também atende: o topo mostra "Minha agenda". */
  hasOwnAgenda: boolean;
  /** Endereço público do app (para montar o link da página do salão). */
  origin: string;
}

export const SalonPanel: React.FC<SalonPanelProps> = ({ data, managerName, hasOwnAgenda, origin }) => {
  const router = useRouter();
  const { success, error, info } = useToast();
  const todayIso = isoOf(new Date());

  const [tab, setTab] = useState<Tab>('resumo');
  const [period, setPeriod] = useState<Period>(() => periodFor('month', todayIso));
  const [day, setDay] = useState(todayIso);
  const [busy, setBusy] = useState<string | null>(null);

  const { members, appointments, sales, invites, salon } = data;
  const toneOf = useMemo(() => Object.fromEntries(members.map((m, i) => [m.id, MEMBER_TONES[i % MEMBER_TONES.length]])), [members]);
  const memberById = useMemo(() => Object.fromEntries(members.map(m => [m.id, m])), [members]);
  const phrase = periodPhrase(period, todayIso);

  // ─── Números do período, por pessoa ───
  const rows = useMemo(() => members.map(m => {
    const mine = appointments.filter(a => a.pid === m.id && a.date >= period.start && a.date <= period.end);
    const billed = mine.filter(a => BILLED.has(a.status));
    const revenue = billed.reduce((s, a) => s + a.cents, 0);
    const products = sales.filter(s => s.pid === m.id && s.date >= period.start && s.date <= period.end).reduce((s, x) => s + x.cents, 0);
    const share = m.isMe ? 0 : sanitizeRepasse(m.sharePercent);
    const salonPart = billed.reduce((s, a) => s + repasseCents(a.cents, share), 0);
    return {
      m, revenue, products, count: billed.length,
      noShow: mine.filter(a => a.status === 'no_show').length,
      ticket: billed.length ? Math.round(revenue / billed.length) : 0,
      salonPart, keep: revenue - salonPart, share,
    };
  }).sort((a, b) => b.revenue - a.revenue), [members, appointments, sales, period]);

  const totals = rows.reduce((t, r) => ({
    revenue: t.revenue + r.revenue, products: t.products + r.products, count: t.count + r.count,
    salonPart: t.salonPart + r.salonPart, noShow: t.noShow + r.noShow,
  }), { revenue: 0, products: 0, count: 0, salonPart: 0, noShow: 0 });
  const ownRevenue = rows.filter(r => r.m.isMe).reduce((s, r) => s + r.revenue, 0);
  const maxRevenue = Math.max(1, ...rows.map(r => r.revenue));

  // ─── Agenda do dia ───
  const dayAppts = useMemo(() => appointments
    .filter(a => a.date === day && a.status !== 'cancelled')
    .sort((a, b) => a.start.localeCompare(b.start) || (memberById[a.pid]?.name ?? '').localeCompare(memberById[b.pid]?.name ?? '')),
  [appointments, day, memberById]);

  // ─── Ações ───
  const openPanel = async (m: SalonMember) => {
    setBusy(`open-${m.id}`);
    try {
      const res = await actAsProfessionalAction(m.id);
      if (!res.success) { error('Não foi possível abrir', res.error); setBusy(null); return; }
      if (!m.isMe) info(`Abrindo o painel de ${m.name}`, 'Tudo o que você fizer lá vale para a conta dela.');
      router.push('/dashboard');
    } catch { error('Erro', 'Tente novamente.'); setBusy(null); }
  };

  const goOwnAgenda = async () => {
    setBusy('own');
    await exitActingAction();
    router.push('/dashboard');
  };

  const logout = async () => {
    const { logoutAction } = await import('@/app/actions/professional');
    await logoutAction();
    router.push('/login');
  };

  // Comissão
  const [shareOf, setShareOf] = useState<SalonMember | null>(null);
  const [shareDraft, setShareDraft] = useState('');
  const saveShare = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shareOf) return;
    setBusy('share');
    try {
      const res = await setSalonShareAction(shareOf.id, shareDraft);
      if (!res.success) { error('Não foi possível salvar', res.error); return; }
      success('Comissão salva', res.percent > 0
        ? `${formatPercent(res.percent)}% de cada atendimento de ${shareOf.name} fica com o salão. O financeiro dela já mostra isso.`
        : `${shareOf.name} fica com 100% dos atendimentos.`);
      setShareOf(null);
      router.refresh();
    } finally { setBusy(null); }
  };

  // Gerente / remover
  const [menuOf, setMenuOf] = useState<string | null>(null);
  const [removing, setRemoving] = useState<SalonMember | null>(null);
  const toggleManager = async (m: SalonMember) => {
    setMenuOf(null);
    setBusy(`mgr-${m.id}`);
    try {
      const res = await setManagerAction(m.id, !m.isManager);
      if (!res.success) { error('Não foi possível mudar', res.error); return; }
      success(m.isManager ? 'Deixou de ser gerente' : 'Agora é gerente',
        m.isManager ? `${m.name} volta a ver só a própria conta.` : `${m.name} passa a ver e cuidar de toda a equipe, como você.`);
      router.refresh();
    } finally { setBusy(null); }
  };
  const confirmRemove = async () => {
    if (!removing) return;
    setBusy('remove');
    try {
      const res = await removeFromSalonAction(removing.id);
      if (!res.success) { error('Não foi possível tirar', res.error); return; }
      success('Saiu da equipe', `${removing.name} continua com a conta dela. O salão deixa de ver a agenda e o financeiro.`);
      router.refresh();
    } finally { setBusy(null); setRemoving(null); }
  };

  // Adicionar
  const [adding, setAdding] = useState(false);
  const [addMode, setAddMode] = useState<'novo' | 'convite'>('novo');
  const [aName, setAName] = useState(''); const [aEmail, setAEmail] = useState(''); const [aPhone, setAPhone] = useState(''); const [aShare, setAShare] = useState('');
  const [created, setCreated] = useState<{ name: string; email: string; password: string } | null>(null);
  const resetAdd = () => { setAName(''); setAEmail(''); setAPhone(''); setAShare(''); setCreated(null); };
  const submitAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy('add');
    try {
      if (addMode === 'novo') {
        const res = await createProfessionalForSalonAction({ name: aName, email: aEmail, whatsapp: aPhone, sharePercent: aShare });
        if (!res.success) { error('Não foi possível criar', res.error); return; }
        setCreated({ name: aName.trim(), email: res.email, password: res.tempPassword });
        router.refresh();
      } else {
        const res = await inviteProfessionalAction({ email: aEmail, sharePercent: aShare });
        if (!res.success) { error('Não foi possível convidar', res.error); return; }
        success('Convite enviado', `${res.name} vai ver o convite assim que abrir a Lume. Ela entra na equipe quando aceitar.`);
        setAdding(false); resetAdd();
        router.refresh();
      }
    } finally { setBusy(null); }
  };
  const cancelInvite = async (id: string) => {
    setBusy(`inv-${id}`);
    try {
      const res = await cancelInviteAction(id);
      if (!res.success) { error('Não foi possível cancelar', res.error); return; }
      router.refresh();
    } finally { setBusy(null); }
  };

  // Dados do salão
  const [sName, setSName] = useState(salon.name);
  const [sCity, setSCity] = useState(salon.city ?? '');
  const [sSlug, setSSlug] = useState(salon.slug ?? '');
  const salonDirty = sName !== salon.name || sCity !== (salon.city ?? '') || sSlug !== (salon.slug ?? '');
  const saveSalon = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy('salon');
    try {
      const res = await updateSalonInfoAction({ name: sName, city: sCity, slug: sSlug || null });
      if (!res.success) { error('Não foi possível salvar', res.error); return; }
      setSSlug(res.salon.slug ?? '');
      success('Salão salvo', 'As clientes já veem os dados novos.');
      router.refresh();
    } finally { setBusy(null); }
  };
  const publicUrl = salon.slug ? `${origin}/salao/${salon.slug}` : null;
  const copy = async (text: string, what: string) => {
    try { await navigator.clipboard.writeText(text); success('Copiado', what); } catch { info('Copie à mão', text); }
  };

  const tabs = [
    { key: 'resumo' as const, label: 'Resumo', icon: <Wallet className="h-4 w-4" /> },
    { key: 'agenda' as const, label: 'Agenda', icon: <CalendarDays className="h-4 w-4" /> },
    { key: 'equipe' as const, label: `Equipe (${members.length})`, icon: <Users className="h-4 w-4" /> },
    { key: 'salao' as const, label: 'Salão', icon: <Settings2 className="h-4 w-4" /> },
  ];

  return (
    <div className="min-h-dvh bg-bg">
      <header className="surface-wine text-white">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <LumeLogo variant="light" className="h-9 shrink-0" />
            <span className="hidden sm:inline text-caption font-semibold text-white/70 border-l border-white/20 pl-3 truncate">{salon.name}</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {hasOwnAgenda && (
              <button onClick={goOwnAgenda} disabled={busy === 'own'} className="inline-flex items-center gap-1.5 rounded-full bg-white/15 hover:bg-white/25 px-3.5 py-2 text-caption font-semibold transition-colors disabled:opacity-60">
                <CalendarRange className="h-4 w-4" /> Minha agenda
              </button>
            )}
            <button onClick={logout} className="inline-flex items-center gap-1.5 rounded-full px-3 py-2 text-caption font-semibold text-white/75 hover:text-white transition-colors" aria-label="Sair">
              <LogOut className="h-4 w-4" /> <span className="max-sm:hidden">Sair</span>
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6 animate-fade-up">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-0">
            <p className="inline-flex items-center gap-1.5 text-caption font-semibold text-wine-700"><Store className="h-3.5 w-3.5" /> {salon.name}</p>
            <h1 className="text-h2 font-semibold text-heading tracking-tight mt-1">Olá, {managerName.split(' ')[0]}</h1>
            <p className="text-body-sm text-n-600 mt-0.5">A equipe toda num lugar: números, agenda do dia e quem faz parte.</p>
          </div>
          <Button onClick={() => { setAdding(true); resetAdd(); setAddMode('novo'); }} leadingIcon={<UserPlus className="h-[18px] w-[18px]" />} className="max-sm:w-full">
            Adicionar à equipe
          </Button>
        </div>

        <div className="overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0">
          <Segmented items={tabs} value={tab} onChange={setTab} ariaLabel="Seções do salão" className="min-w-max" />
        </div>

        {/* ─────────────── RESUMO ─────────────── */}
        {tab === 'resumo' && (
          <div className="space-y-5">
            <PeriodPicker value={period} onChange={setPeriod} today={todayIso} />

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
              {([
                ['Faturamento da equipe', brl(totals.revenue), `${totals.count} ${totals.count === 1 ? 'atendimento' : 'atendimentos'}`],
                ['Fica com o salão', brl(totals.salonPart + ownRevenue), ownRevenue > 0 ? 'comissões + seus atendimentos' : 'pelas comissões da equipe'],
                ['Ticket médio', brl(totals.count ? Math.round(totals.revenue / totals.count) : 0), 'por atendimento'],
                ['Produtos vendidos', brl(totals.products), totals.noShow ? `${totals.noShow} ${totals.noShow === 1 ? 'falta' : 'faltas'} no período` : 'sem faltas no período'],
              ] as const).map(([label, value, sub]) => (
                <div key={label} className="card p-4 sm:p-5 min-w-0">
                  <p className="text-caption text-n-600">{label}</p>
                  <p className="text-h3 sm:text-h2 font-semibold text-heading num mt-1 truncate">{value}</p>
                  <p className="text-caption text-n-500 mt-0.5 truncate">{sub}</p>
                </div>
              ))}
            </div>

            <section className="card overflow-hidden">
              <div className="p-5 sm:p-6 border-b border-line">
                <h2 className="text-body font-bold text-heading">Quem faturou quanto {phrase}</h2>
                <p className="text-caption text-n-500 mt-0.5">Atendimentos concluídos ou confirmados. A parte do salão sai pela comissão de cada pessoa.</p>
              </div>
              {rows.length === 0 ? (
                <p className="py-10 text-center text-caption text-n-500">Ninguém na equipe ainda.</p>
              ) : (
                <ul className="divide-y divide-line">
                  {rows.map(r => (
                    <li key={r.m.id} className="px-5 sm:px-6 py-4">
                      <div className="flex items-start gap-3">
                        <MemberAvatar m={r.m} tone={toneOf[r.m.id]} />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-baseline justify-between gap-3">
                            <p className="text-body-sm font-bold text-heading truncate">{r.m.name}{r.m.isMe && <span className="font-normal text-n-500"> · você</span>}</p>
                            <p className="text-body-sm font-bold text-heading num shrink-0">{brl(r.revenue)}</p>
                          </div>
                          <div className="mt-2 h-1.5 rounded-full bg-n-100 overflow-hidden" aria-hidden>
                            <div className="h-full rounded-full" style={{ width: `${Math.max(2, (r.revenue / maxRevenue) * 100)}%`, background: toneOf[r.m.id] }} />
                          </div>
                          <p className="mt-2 text-caption text-n-500 num">
                            {r.count} {r.count === 1 ? 'atendimento' : 'atendimentos'}
                            {r.count > 0 && <> · ticket {brl(r.ticket)}</>}
                            {r.noShow > 0 && <> · {r.noShow} {r.noShow === 1 ? 'falta' : 'faltas'}</>}
                          </p>
                          {!r.m.isMe && (
                            <p className="text-caption text-n-500 num">
                              {r.share > 0
                                ? <>Salão {formatPercent(r.share)}%: <span className="font-semibold text-ink">{brl(r.salonPart)}</span> · fica com ela {brl(r.keep)}</>
                                : <>Sem comissão definida · <button type="button" onClick={() => { setShareOf(r.m); setShareDraft(''); }} className="font-semibold text-wine-700 underline underline-offset-2">definir</button></>}
                            </p>
                          )}
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        )}

        {/* ─────────────── AGENDA ─────────────── */}
        {tab === 'agenda' && (
          <section className="card overflow-hidden">
            <div className="p-4 sm:p-5 border-b border-line flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-1">
                <Button variant="ghost" size="sm" iconOnly aria-label="Dia anterior" onClick={() => setDay(d => addDays(d, -1))}><ChevronLeft className="h-4 w-4" /></Button>
                <label className="relative">
                  <span className="sr-only">Escolher o dia</span>
                  <input type="date" value={day} onChange={e => e.target.value && setDay(e.target.value)} className="field-input !py-2 !px-3 num" />
                </label>
                <Button variant="ghost" size="sm" iconOnly aria-label="Próximo dia" onClick={() => setDay(d => addDays(d, 1))}><ChevronRight className="h-4 w-4" /></Button>
                {day !== todayIso && <Button variant="secondary" size="sm" onClick={() => setDay(todayIso)}>Hoje</Button>}
              </div>
              <p className="text-caption text-n-600">{dayAppts.length} {dayAppts.length === 1 ? 'horário' : 'horários'} em {formatDateBR(day)}</p>
            </div>
            {members.length > 1 && (
              <div className="px-4 sm:px-5 py-3 border-b border-line flex flex-wrap gap-x-4 gap-y-1.5">
                {members.map(m => (
                  <span key={m.id} className="inline-flex items-center gap-1.5 text-caption text-n-600">
                    <span className="h-2.5 w-2.5 rounded-full" style={{ background: toneOf[m.id] }} aria-hidden /> {m.name.split(' ')[0]}
                  </span>
                ))}
              </div>
            )}
            {dayAppts.length === 0 ? (
              <p className="py-12 text-center text-caption text-n-500">Nenhum horário marcado neste dia.</p>
            ) : (
              <ul className="divide-y divide-line">
                {dayAppts.map(a => {
                  const m = memberById[a.pid];
                  return (
                    <li key={a.id} className="flex items-center gap-3 px-4 sm:px-5 py-3">
                      <span className="w-1 self-stretch rounded-full shrink-0" style={{ background: toneOf[a.pid] }} aria-hidden />
                      <div className="w-14 shrink-0">
                        <p className="text-body-sm font-bold text-heading num">{a.start}</p>
                        {a.end && <p className="text-caption text-n-500 num">{a.end}</p>}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-body-sm font-semibold text-heading truncate">{a.client}</p>
                        <p className="text-caption text-n-600 truncate">{a.service} · <span className="text-ink">{m?.name ?? 'Equipe'}</span></p>
                      </div>
                      <span className={`shrink-0 rounded-full px-2.5 py-1 text-micro font-semibold ${STATUS_TONE[a.status] ?? 'bg-n-100 text-n-600'}`}>{STATUS_LABEL[a.status] ?? a.status}</span>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        )}

        {/* ─────────────── EQUIPE ─────────────── */}
        {tab === 'equipe' && (
          <div className="space-y-5">
            <div className="grid gap-3 sm:gap-4 md:grid-cols-2">
              {members.map(m => (
                <article key={m.id} className="card p-4 sm:p-5">
                  <div className="flex items-start gap-3">
                    <MemberAvatar m={m} tone={toneOf[m.id]} />
                    <div className="min-w-0 flex-1">
                      <p className="text-body-sm font-bold text-heading truncate">{m.name}</p>
                      <p className="text-caption text-n-600 truncate">{m.brandName !== m.name ? m.brandName : `lume/${m.slug}`}</p>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {m.isMe && <Badge icon={<Crown className="h-3 w-3" />}>Você</Badge>}
                        {m.isManager && !m.isMe && <Badge icon={<ShieldCheck className="h-3 w-3" />}>Gerente</Badge>}
                        {m.status !== 'active' && <Badge tone="warn">Conta pausada</Badge>}
                        {!m.onboardingDone && <Badge tone="warn">Falta concluir o cadastro</Badge>}
                      </div>
                    </div>
                    {!m.isMe && (
                      <div className="relative shrink-0">
                        <Button variant="ghost" size="sm" iconOnly aria-label={`Mais opções de ${m.name}`} aria-expanded={menuOf === m.id} onClick={() => setMenuOf(v => (v === m.id ? null : m.id))}>
                          <MoreHorizontal className="h-4 w-4" />
                        </Button>
                        {menuOf === m.id && (
                          <div className="absolute right-0 top-full mt-1 z-20 w-56 rounded-2xl bg-surface shadow-lg border border-line p-1.5" role="menu">
                            {m.hasLogin && (
                              <button role="menuitem" onClick={() => toggleManager(m)} className="w-full text-left rounded-xl px-3 py-2.5 text-body-sm hover:bg-n-50">
                                {m.isManager ? 'Tirar de gerente' : 'Tornar gerente'}
                              </button>
                            )}
                            <button role="menuitem" onClick={() => { setMenuOf(null); setRemoving(m); }} className="w-full text-left rounded-xl px-3 py-2.5 text-body-sm text-danger hover:bg-danger/5">
                              Tirar da equipe
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3">
                    {m.isMe ? (
                      <p className="text-caption text-n-500">Dona do salão: tudo o que você atende fica com o salão.</p>
                    ) : (
                      <button type="button" onClick={() => { setShareOf(m); setShareDraft(m.sharePercent ? formatPercent(m.sharePercent) : ''); }} className="inline-flex items-center gap-1.5 text-caption text-n-600 hover:text-wine-700">
                        <Percent className="h-3.5 w-3.5" />
                        Comissão do salão: <span className="font-bold text-heading num">{pctText(m.sharePercent)}</span>
                        <span className="font-semibold text-wine-700 underline underline-offset-2">alterar</span>
                      </button>
                    )}
                    <Button size="sm" variant={m.isMe ? 'secondary' : 'primary'} loading={busy === `open-${m.id}`} onClick={() => openPanel(m)}>
                      {m.isMe ? 'Minha agenda' : 'Abrir painel'}
                    </Button>
                  </div>
                </article>
              ))}
            </div>

            {invites.length > 0 && (
              <section className="card overflow-hidden">
                <div className="px-5 sm:px-6 py-4 border-b border-line">
                  <h2 className="text-body font-bold text-heading">Convites esperando resposta</h2>
                  <p className="text-caption text-n-500 mt-0.5">A pessoa vê o convite quando abre a Lume. Só entra na equipe se aceitar.</p>
                </div>
                <ul className="divide-y divide-line">
                  {invites.map(inv => (
                    <li key={inv.id} className="flex items-center gap-3 px-5 sm:px-6 py-3">
                      <Mail className="h-4 w-4 text-n-500 shrink-0" aria-hidden />
                      <div className="min-w-0 flex-1">
                        <p className="text-body-sm font-semibold text-heading truncate">{inv.name}</p>
                        <p className="text-caption text-n-500 truncate">{inv.email} · comissão {pctText(inv.sharePercent)}</p>
                      </div>
                      <Button variant="ghost" size="sm" loading={busy === `inv-${inv.id}`} onClick={() => cancelInvite(inv.id)} leadingIcon={<X className="h-3.5 w-3.5" />}>Cancelar</Button>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {data.otherManagers.length > 0 && (
              <p className="text-caption text-n-500">
                Também administram o salão (sem agenda própria): {data.otherManagers.map(m => m.name).join(', ')}.
              </p>
            )}
          </div>
        )}

        {/* ─────────────── SALÃO ─────────────── */}
        {tab === 'salao' && (
          <div className="grid gap-5 lg:grid-cols-[1fr_22rem] items-start">
            <form onSubmit={saveSalon} className="card p-5 sm:p-6 space-y-5">
              <div>
                <h2 className="text-body font-bold text-heading">Dados do salão</h2>
                <p className="text-caption text-n-500 mt-0.5">Aparecem na página do salão, onde a cliente escolhe com quem quer agendar.</p>
              </div>
              <Field label="Nome do salão" required>
                <input required maxLength={80} value={sName} onChange={e => setSName(e.target.value)} className="field-input" />
              </Field>
              <Field label="Cidade">
                <input maxLength={80} value={sCity} onChange={e => setSCity(e.target.value)} placeholder="Ex.: Tatuí - SP" className="field-input" />
              </Field>
              <Field label="Endereço da página" hint="Só letras, números e hífen.">
                <div className="flex items-center rounded-xl bg-n-100 border border-line focus-within:border-wine-700 focus-within:ring-2 focus-within:ring-wine-700/15">
                  <span className="pl-4 text-body-sm text-n-500 shrink-0">/salao/</span>
                  <input maxLength={40} value={sSlug} onChange={e => setSSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))} className="min-w-0 flex-1 bg-transparent py-3 pr-4 text-body-sm text-ink outline-none" aria-label="Endereço da página do salão" />
                </div>
              </Field>
              <div className="flex justify-end">
                <Button type="submit" loading={busy === 'salon'} disabled={!salonDirty}>Salvar</Button>
              </div>
            </form>

            <aside className="card p-5 sm:p-6 space-y-3">
              <h2 className="text-body font-bold text-heading">Página do salão</h2>
              <p className="text-caption text-n-600">
                Mostra a equipe toda. A cliente toca em quem quer e cai na agenda daquela pessoa. Coloque na bio do Instagram do salão.
              </p>
              {publicUrl ? (
                <>
                  <p className="rounded-xl bg-n-50 px-3 py-2.5 text-caption text-ink break-all">{publicUrl}</p>
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" variant="secondary" leadingIcon={<Copy className="h-3.5 w-3.5" />} onClick={() => copy(publicUrl, 'O link da página do salão está na área de transferência.')}>Copiar link</Button>
                    <a href={publicUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-caption font-semibold text-wine-700 hover:bg-wine-50">
                      <ExternalLink className="h-3.5 w-3.5" /> Abrir
                    </a>
                  </div>
                </>
              ) : (
                <p className="text-caption text-warning">Escolha o endereço da página ao lado e salve.</p>
              )}
            </aside>
          </div>
        )}
      </main>

      {/* Comissão */}
      <Modal
        open={!!shareOf}
        onClose={() => setShareOf(null)}
        busy={busy === 'share'}
        title={shareOf ? `Comissão de ${shareOf.name.split(' ')[0]}` : 'Comissão'}
        footer={<>
          <Button variant="secondary" onClick={() => setShareOf(null)} disabled={busy === 'share'}>Cancelar</Button>
          <Button type="submit" form="share-form" loading={busy === 'share'}>Salvar</Button>
        </>}
      >
        {shareOf && (
          <form id="share-form" onSubmit={saveShare} className="space-y-4">
            <Field label="Quanto de cada atendimento fica com o salão (%)" hint={`Ex.: 30 se o salão fica com 30% e ela com 70%. Em branco = ela fica com tudo. Máximo de ${MAX_REPASSE_PERCENT}%.`}>
              <input inputMode="decimal" value={shareDraft} onChange={e => setShareDraft(onlyPercent(e.target.value))} placeholder="0" className="field-input num" autoFocus />
            </Field>
            <p className="rounded-card bg-n-25 px-4 py-3 text-caption text-n-600">
              {sanitizeRepasse(shareDraft) > 0
                ? `De cada R$ 100,00 em serviços, ${brl(Math.round(sanitizeRepasse(shareDraft) * 100))} ficam com o salão e ${brl(Math.round((100 - sanitizeRepasse(shareDraft)) * 100))} com ${shareOf.name.split(' ')[0]}.`
                : `${shareOf.name.split(' ')[0]} fica com 100% dos atendimentos.`}
              {' '}O financeiro dela passa a mostrar a parte do salão como saída. Vale também para os meses anteriores.
            </p>
          </form>
        )}
      </Modal>

      {/* Adicionar à equipe */}
      <Modal
        open={adding}
        onClose={() => { setAdding(false); resetAdd(); }}
        busy={busy === 'add'}
        title={created ? 'Conta criada' : 'Adicionar à equipe'}
        footer={created
          ? <Button onClick={() => { setAdding(false); resetAdd(); }}>Pronto</Button>
          : <>
            <Button variant="secondary" onClick={() => { setAdding(false); resetAdd(); }} disabled={busy === 'add'}>Cancelar</Button>
            <Button type="submit" form="add-form" loading={busy === 'add'}>{addMode === 'novo' ? 'Criar conta' : 'Enviar convite'}</Button>
          </>}
      >
        {created ? (
          <div className="space-y-4">
            <p className="text-body-sm text-ink">Envie para {created.name.split(' ')[0]} os dados de acesso. No primeiro acesso, ela troca a senha.</p>
            <div className="rounded-2xl bg-n-50 p-4 space-y-2 text-body-sm">
              <p><span className="text-n-500">E-mail:</span> <strong className="break-all">{created.email}</strong></p>
              <p><span className="text-n-500">Senha temporária:</span> <strong className="num break-all">{created.password}</strong></p>
            </div>
            <Button variant="secondary" size="sm" leadingIcon={<Copy className="h-3.5 w-3.5" />}
              onClick={() => copy(`Seu acesso à Lume do ${salon.name}:\nE-mail: ${created.email}\nSenha: ${created.password}\nEntre em ${origin}/login`, 'Os dados de acesso estão na área de transferência.')}>
              Copiar dados de acesso
            </Button>
            <p className="text-caption text-n-500">Esta senha não aparece de novo. Se perder, ela usa "Esqueci a senha" no login.</p>
          </div>
        ) : (
          <form id="add-form" onSubmit={submitAdd} className="space-y-5">
            <Segmented
              items={[{ key: 'novo' as const, label: 'Ainda não usa a Lume' }, { key: 'convite' as const, label: 'Já usa a Lume' }]}
              value={addMode}
              onChange={setAddMode}
              ariaLabel="Como adicionar"
            />
            {addMode === 'novo' ? (
              <>
                <Field label="Nome" required>
                  <input required maxLength={80} value={aName} onChange={e => setAName(e.target.value)} placeholder="Ex.: Camila Souza" className="field-input" />
                </Field>
                <Field label="E-mail" required hint="É com ele que ela entra na Lume.">
                  <input required type="email" maxLength={120} value={aEmail} onChange={e => setAEmail(e.target.value)} placeholder="camila@email.com" className="field-input" />
                </Field>
                <Field label="WhatsApp" required hint="Com DDD. É para onde vão os avisos dos agendamentos dela.">
                  <input required inputMode="tel" maxLength={20} value={aPhone} onChange={e => setAPhone(e.target.value)} placeholder="(15) 99876-5432" className="field-input" />
                </Field>
              </>
            ) : (
              <>
                <p className="rounded-card bg-n-25 px-4 py-3 text-caption text-n-600">
                  Ela recebe o convite no painel dela e decide. Se aceitar, o salão passa a ver a agenda, os contatos e o financeiro dela. A conta continua sendo dela.
                </p>
                <Field label="E-mail da conta dela na Lume" required>
                  <input required type="email" maxLength={120} value={aEmail} onChange={e => setAEmail(e.target.value)} placeholder="camila@email.com" className="field-input" />
                </Field>
              </>
            )}
            <Field label="Comissão do salão (%)" hint="Quanto de cada atendimento dela fica com o salão. Dá para mudar depois.">
              <input inputMode="decimal" value={aShare} onChange={e => setAShare(onlyPercent(e.target.value))} placeholder="Ex.: 30" className="field-input num" />
            </Field>
          </form>
        )}
      </Modal>

      <ConfirmDialog
        isOpen={!!removing}
        title={`Tirar ${removing?.name.split(' ')[0] ?? ''} da equipe?`}
        description={`A conta continua sendo dela, com a agenda, os contatos e o financeiro. O salão deixa de ver e de mexer, e ela some do resumo e da página do salão.`}
        confirmText="Tirar da equipe"
        cancelText="Voltar"
        type="danger"
        onConfirm={confirmRemove}
        onCancel={() => setRemoving(null)}
        isLoading={busy === 'remove'}
      />
    </div>
  );
};

const MemberAvatar: React.FC<{ m: SalonMember; tone: string }> = ({ m, tone }) => (
  m.avatarUrl
    // eslint-disable-next-line @next/next/no-img-element
    ? <img src={m.avatarUrl} alt="" className="h-11 w-11 rounded-full object-cover shrink-0" />
    : <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-body-sm font-bold text-white" style={{ background: tone }} aria-hidden>{initials(m.name)}</span>
);

const Badge: React.FC<{ children: React.ReactNode; icon?: React.ReactNode; tone?: 'warn' }> = ({ children, icon, tone }) => (
  <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-micro font-semibold ${tone === 'warn' ? 'bg-warning/10 text-warning' : 'bg-wine-50 text-wine-700'}`}>
    {icon}{children}
  </span>
);

export default SalonPanel;
