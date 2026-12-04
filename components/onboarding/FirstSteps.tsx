'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Check, ChevronRight, PartyPopper, X } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { useToast } from '@/components/ui/Toast';
import { checkWhatsAppStatusAction } from '@/app/actions/whatsapp';
import { buildFirstSteps, firstStepsProgress, type FirstStep } from '@/lib/onboarding/first-steps';
import { linkSharedKey, markLinkShared, whatsappOkKey } from '@/lib/onboarding/storage';

const HIDDEN_PREFIX = 'lume_first_steps_hidden';

interface FirstStepsProps {
  professionalId: string;
  slug: string;
  servicesCount: number;
  hoursSet: boolean;
  /** `unavailable` = fora do plano; `none` = nunca conectou; `check` = tem
   *  instância, o estado é conferido depois que a tela abre (é uma chamada
   *  externa e não pode atrasar a Início). */
  whatsapp: 'unavailable' | 'none' | 'check';
  sitePublished: boolean;
  siteExists: boolean;
  appointmentsCount: number;
}

/**
 * O "e agora?" da profissional nova, no topo da Início.
 *
 * Os dois primeiros itens já chegam marcados para quem passou pela
 * configuração guiada: começar uma lista com progresso é o que faz terminar.
 * Some sozinha quando tudo está feito (depois de comemorar uma vez) ou quando
 * ela pede para esconder.
 */
export function FirstSteps(props: FirstStepsProps) {
  const { professionalId, slug } = props;
  const { success } = useToast();
  const hiddenKey = `${HIDDEN_PREFIX}:${professionalId}`;

  const [ready, setReady] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [linkShared, setLinkShared] = useState(false);
  const [waConnected, setWaConnected] = useState(false);
  /** No celular a lista inteira fica recolhida: o próximo passo basta. */
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    try {
      // localStorage só existe no aparelho: lido depois de montar, igual em todo o app.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setHidden(localStorage.getItem(hiddenKey) === '1');
      setLinkShared(localStorage.getItem(linkSharedKey(professionalId)) === '1');
      setWaConnected(localStorage.getItem(whatsappOkKey(professionalId)) === '1');
    } catch { /* modo privativo: mostra */ }
    setReady(true);
  }, [hiddenKey, professionalId]);

  useEffect(() => {
    if (props.whatsapp !== 'check' || hidden) return;
    let alive = true;
    checkWhatsAppStatusAction()
      .then((r) => {
        if (!alive || !r) return;
        const open = r.status === 'open';
        setWaConnected(open);
        try { localStorage.setItem(whatsappOkKey(professionalId), open ? '1' : '0'); } catch { /* ignore */ }
      })
      .catch(() => {});
    return () => { alive = false; };
  }, [props.whatsapp, hidden, professionalId]);

  const steps = useMemo(() => buildFirstSteps({
    servicesCount: props.servicesCount,
    hoursSet: props.hoursSet,
    whatsappConnected: props.whatsapp === 'unavailable' ? null : waConnected,
    linkShared,
    sitePublished: props.sitePublished,
    siteExists: props.siteExists,
    appointmentsCount: props.appointmentsCount,
  }), [props.servicesCount, props.hoursSet, props.whatsapp, waConnected, linkShared, props.sitePublished, props.siteExists, props.appointmentsCount]);
  const progress = firstStepsProgress(steps);

  if (!ready || hidden) return null;

  const hide = () => {
    try { localStorage.setItem(hiddenKey, '1'); } catch { /* ignore */ }
    setHidden(true);
  };

  const bookingUrl = typeof window !== 'undefined' ? `${window.location.origin}/agendar/${slug}` : `/agendar/${slug}`;

  const runAction = async (step: FirstStep) => {
    if (step.id === 'share') {
      try { await navigator.clipboard.writeText(bookingUrl); } catch { /* segue: o toast mostra o link */ }
      markLinkShared(professionalId);
      setLinkShared(true);
      success('Link copiado!', 'Cole na bio do Instagram e mande no WhatsApp das suas clientes.');
      return;
    }
    if (step.id === 'first-booking') {
      window.open(`/agendar/${slug}`, '_blank', 'noopener');
      success('Agende como se fosse uma cliente', 'Depois volte aqui: o agendamento aparece na sua Agenda.');
    }
  };

  // Tudo feito: comemora uma vez e deixa ela fechar.
  if (progress.complete) {
    return (
      <Card pad="p-5 sm:p-6" className="animate-fade-up flex items-center gap-4">
        <span className="shrink-0 inline-flex h-12 w-12 items-center justify-center rounded-full bg-wine-50 text-wine-700">
          <PartyPopper className="h-6 w-6" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-h3 text-heading">Sua agenda está completa!</h2>
          <p className="text-body-sm text-n-500 mt-0.5">Você fez todos os primeiros passos. Agora é só atender.</p>
        </div>
        <button type="button" onClick={hide} className="shrink-0 h-10 px-4 rounded-full text-body-sm font-semibold text-n-600 hover:bg-n-100 transition-ui">
          Fechar
        </button>
      </Card>
    );
  }

  const pct = Math.round((progress.done / progress.total) * 100);
  const faltam = progress.total - progress.done;

  return (
    <Card pad="p-0" className="animate-fade-up overflow-hidden" aria-labelledby="first-steps-title">
      <div className="lg:grid lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        {/* Esquerda: onde ela está e o PRÓXIMO passo, grande. */}
        <div className="p-5 sm:p-6 lg:border-r lg:border-line">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 id="first-steps-title" className="text-h3 text-heading">Primeiros passos</h2>
              <p className="text-body-sm text-n-500 mt-0.5">
                {faltam === 1 ? 'Falta só 1 coisa' : `Faltam ${faltam} coisas`} para sua agenda ficar completa.
              </p>
            </div>
            <span className="shrink-0 mono text-caption font-semibold text-n-500 tabular-nums">{progress.done}/{progress.total}</span>
          </div>

          <div className="mt-4 h-2 rounded-full bg-n-100 overflow-hidden" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Progresso dos primeiros passos">
            <div className="h-full rounded-full bg-wine-700 transition-[width] duration-700" style={{ width: `${pct}%` }} />
          </div>

          {progress.next && (
            <div className="mt-5 rounded-surface bg-wine-50/70 p-4">
              <p className="text-caption font-semibold text-wine-700">Próximo passo</p>
              <p className="mt-1 text-body font-semibold text-heading">{progress.next.title}</p>
              <p className="mt-1 text-body-sm text-n-600 leading-relaxed">{progress.next.why}</p>
              <StepButton step={progress.next} onAction={runAction} primary />
            </div>
          )}

          <div className="mt-4 flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => setShowAll((v) => !v)}
              aria-expanded={showAll}
              className="lg:hidden text-caption font-semibold text-wine-700 hover:text-wine-800 transition-ui rounded-chip"
            >
              {showAll ? 'Esconder os passos' : `Ver todos os ${progress.total} passos`}
            </button>
            <button type="button" onClick={hide} className="inline-flex items-center gap-1.5 text-caption font-semibold text-n-500 hover:text-heading transition-ui rounded-chip">
              <X className="h-3.5 w-3.5" aria-hidden /> Esconder esta lista
            </button>
          </div>
        </div>

        {/* Direita: a lista inteira, para ela ver que tem fim. */}
        <ol className={`border-t border-line lg:border-t-0 divide-y divide-line ${showAll ? '' : 'hidden lg:block'}`}>
          {steps.map((s) => (
            <li key={s.id}>
              <StepRow step={s} isNext={progress.next?.id === s.id} onAction={runAction} />
            </li>
          ))}
        </ol>
      </div>
    </Card>
  );
}

function StepRow({ step, isNext, onAction }: { step: FirstStep; isNext: boolean; onAction: (s: FirstStep) => void }) {
  const body = (
    <>
      <span
        className={`shrink-0 inline-flex h-7 w-7 items-center justify-center rounded-full transition-ui ${
          step.done ? 'bg-wine-700 text-white' : isNext ? 'ring-2 ring-inset ring-wine-700 bg-surface' : 'ring-2 ring-inset ring-n-200 bg-surface'
        }`}
        aria-hidden
      >
        {step.done && <Check className="h-4 w-4" strokeWidth={3} />}
      </span>
      <span className="min-w-0 flex-1">
        <span className={`block text-body-sm font-semibold ${step.done ? 'text-n-400 line-through decoration-n-300' : 'text-heading'}`}>
          {step.title}
        </span>
        {!step.done && <span className="block text-caption text-n-500 mt-0.5 truncate">{step.why}</span>}
      </span>
      {!step.done && <ChevronRight className="h-4 w-4 shrink-0 text-n-400" aria-hidden />}
      <span className="sr-only">{step.done ? '(feito)' : '(a fazer)'}</span>
    </>
  );
  const cls = `tap w-full flex items-center gap-3.5 px-5 sm:px-6 py-3.5 text-left transition-ui ${step.done ? '' : 'hover:bg-n-25'} ${isNext ? 'bg-wine-50/40' : ''}`;

  if (step.done) return <div className={cls}>{body}</div>;
  if (step.href) return <Link href={step.href} className={cls}>{body}</Link>;
  return <button type="button" onClick={() => onAction(step)} className={cls}>{body}</button>;
}

function StepButton({ step, onAction, primary }: { step: FirstStep; onAction: (s: FirstStep) => void; primary?: boolean }) {
  const cls = `tap mt-3.5 inline-flex h-11 items-center gap-1.5 rounded-full px-5 text-body-sm font-semibold transition-ui focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-wine-700 ${
    primary ? 'bg-wine-700 text-white shadow-[var(--shadow-wine)] hover:bg-wine-800' : 'bg-surface text-heading ring-1 ring-inset ring-line-strong/70 hover:bg-n-25'
  }`;
  const label = <>{step.cta} <ArrowRight className="h-4 w-4" aria-hidden /></>;
  if (step.href) return <Link href={step.href} className={cls}>{label}</Link>;
  return <button type="button" onClick={() => onAction(step)} className={cls}>{label}</button>;
}

export default FirstSteps;
