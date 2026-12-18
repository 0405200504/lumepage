'use client';

import React, { useMemo, useState } from 'react';
import { Check, CalendarClock, CalendarX2, MessageCircle } from 'lucide-react';
import { bookingColorVars } from '@/lib/booking/color';
import { bookingFontVars, getBookingFont } from '@/lib/booking/fonts';
import { confirmPresenceAction, requestRescheduleAction } from '@/app/actions/reception';

/**
 * A tela que abre no link do lembrete: o cliente confirma que vem — ou, se a
 * conta deixa, pede para reagendar (o horário é liberado e ele segue para a
 * agenda escolher outro).
 *
 * Mesma casca do agendamento público (o tecido na cor da profissional e a
 * letra que ela escolheu), para o cliente reconhecer de quem é a mensagem.
 * Só mostra o que já estava no lembrete: primeiro nome, serviço, dia, hora e
 * local. Nada de telefone, e-mail ou valor.
 */

export interface PresenceView {
  /** Token do link — é ele que autoriza a confirmação no servidor. */
  token: string;
  /** open = dá para confirmar · confirmed = já confirmou · rescheduled = pediu para reagendar · inactive = horário sem uso. */
  state: 'open' | 'confirmed' | 'rescheduled' | 'inactive';
  /** A conta deixa reagendar pelo lembrete: o botão "Reagendar" libera o horário aqui mesmo. */
  selfReschedule?: boolean;
  /** A agenda pública da conta, para escolher o novo horário. */
  bookingHref?: string;
  brandName: string;
  photo?: string | null;
  primaryColor?: string | null;
  bookingFont?: string | null;
  firstName: string;
  servicesLabel: string;
  /** "terça-feira, 22 de dezembro" — já escrito pelo servidor. */
  dateLabel: string;
  /** "14:00" */
  time: string;
  place?: string;
  /** Conversa com a profissional no WhatsApp, com a mensagem de remarcar pronta. */
  rescheduleHref?: string;
}

const PILL =
  'inline-flex items-center justify-center gap-2 h-12 rounded-full text-body-sm font-semibold tracking-[-0.01em] select-none transition-ui active:scale-[0.97] disabled:opacity-45 disabled:pointer-events-none cursor-pointer';
const PILL_PRIMARY = `${PILL} px-6 bg-accent text-on-accent shadow-[var(--shadow-wine)] hover:bg-accent-hover`;
const PILL_SECONDARY = `${PILL} px-5 bg-surface text-heading ring-1 ring-inset ring-line-strong/70 hover:bg-n-25`;

export const PresenceCard: React.FC<{ view: PresenceView }> = ({ view }) => {
  const [state, setState] = useState<PresenceView['state']>(view.state);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  // Reagendar pede um segundo toque: cancelar um horário não pode sair de um esbarrão.
  const [asking, setAsking] = useState(false);
  const [bookingHref, setBookingHref] = useState(view.bookingHref);

  const font = getBookingFont(view.bookingFont);
  const theme = useMemo(
    () => ({ ...bookingColorVars(view.primaryColor), ...bookingFontVars(view.bookingFont) }) as React.CSSProperties,
    [view.primaryColor, view.bookingFont],
  );

  const confirm = async () => {
    setBusy(true);
    setProblem('');
    try {
      const res = await confirmPresenceAction(view.token);
      if (res.success) setState('confirmed');
      else if (res.state === 'inactive') setState('inactive');
      else setProblem(res.error || 'Não foi possível confirmar agora. Tente de novo.');
    } catch {
      setProblem('Não foi possível confirmar agora. Confira a internet e tente de novo.');
    } finally {
      setBusy(false);
    }
  };

  const reschedule = async () => {
    setBusy(true);
    setProblem('');
    try {
      const res = await requestRescheduleAction(view.token);
      if (res.success) {
        if (res.bookingUrl) setBookingHref(res.bookingUrl);
        setAsking(false);
        setState('rescheduled');
      } else if (res.state === 'inactive') {
        setAsking(false);
        setState('inactive');
      } else {
        setProblem(res.error || 'Não foi possível reagendar agora. Tente de novo.');
      }
    } catch {
      setProblem('Não foi possível reagendar agora. Confira a internet e tente de novo.');
    } finally {
      setBusy(false);
    }
  };

  const active = state === 'open' || state === 'confirmed';
  const rows = ([
    ['Serviço', view.servicesLabel],
    ['Dia', view.dateLabel],
    ['Horário', view.time],
    ...(view.place ? [['Local', view.place]] : []),
  ] as [string, string][]).filter(([, value]) => !!value);

  return (
    <div className="booking-root mx-auto w-full max-w-md px-3 py-3 sm:px-6 sm:py-10" style={theme}>
      {font.href && <link rel="stylesheet" href={font.href} />}

      {/* O tecido: de quem é o horário. */}
      <header className="surface-cetim rounded-hero shadow-[var(--shadow-md)]">
        <div className="flex items-center gap-4 p-5 sm:p-6">
          <div className="bk-glass bk-title grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-[1.125rem] text-h3">
            {view.photo ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={view.photo} alt="" className="h-full w-full object-cover" />
            ) : (
              view.brandName.substring(0, 2).toUpperCase()
            )}
          </div>
          <div className="min-w-0">
            <p className="text-caption font-semibold opacity-70">Seu horário com</p>
            <h1 className="bk-title bk-brand-sm mt-0.5 truncate">{view.brandName}</h1>
          </div>
        </div>
      </header>

      <main className="card mt-3 p-5 sm:p-6">
        {state === 'open' && (
          <div className="bk-enter">
            <h2 className="bk-title bk-step text-heading">Confirme sua presença</h2>
            <p className="mt-2 text-body-sm text-muted">
              {view.firstName ? `Oi, ${view.firstName}! ` : ''}Seu horário está reservado. Você vem?
            </p>
          </div>
        )}

        {state === 'confirmed' && (
          <div className="bk-enter flex flex-col items-center text-center" role="status">
            <span className="grid h-16 w-16 place-items-center rounded-full bg-accent-soft text-accent-link">
              <Check className="h-8 w-8" strokeWidth={2} aria-hidden />
            </span>
            <h2 className="bk-title bk-step mt-5 text-heading">Presença confirmada</h2>
            <p className="mt-2 max-w-sm text-body-sm text-muted">
              Combinado{view.firstName ? `, ${view.firstName}` : ''}. {view.brandName} já sabe que você vem.
            </p>
          </div>
        )}

        {state === 'rescheduled' && (
          <div className="bk-enter flex flex-col items-center text-center" role="status">
            <span className="grid h-16 w-16 place-items-center rounded-full bg-accent-soft text-accent-link">
              <CalendarClock className="h-8 w-8" strokeWidth={1.75} aria-hidden />
            </span>
            <h2 className="bk-title bk-step mt-5 text-heading">Horário liberado</h2>
            <p className="mt-2 max-w-sm text-body-sm text-muted">
              Tudo certo{view.firstName ? `, ${view.firstName}` : ''}. {view.brandName} já recebeu o aviso. Agora é só escolher o novo horário.
            </p>
          </div>
        )}

        {state === 'inactive' && (
          <div className="bk-enter flex flex-col items-center text-center" role="status">
            <span className="grid h-16 w-16 place-items-center rounded-full bg-surface-2 text-muted">
              <CalendarX2 className="h-8 w-8" strokeWidth={1.75} aria-hidden />
            </span>
            <h2 className="bk-title bk-step mt-5 text-heading">Este horário não está mais ativo</h2>
            <p className="mt-2 max-w-sm text-body-sm text-muted">
              Ele pode ter sido remarcado, cancelado ou já ter passado. Fale com {view.brandName} para combinar um novo.
            </p>
          </div>
        )}

        {active && (
          <dl className="well mt-6 divide-y divide-line px-5">
            {rows.map(([label, value]) => (
              <div key={label} className="flex items-baseline justify-between gap-6 py-3.5">
                <dt className="shrink-0 text-body-sm text-muted">{label}</dt>
                <dd className="min-w-0 text-right text-body-sm font-semibold text-heading first-letter:uppercase">{value}</dd>
              </div>
            ))}
          </dl>
        )}

        {problem && (
          <p className="mt-4 rounded-2xl bg-danger-bg px-4 py-3 text-body-sm text-danger" role="alert">{problem}</p>
        )}

        {active && asking && (
          <div className="bk-enter mt-6 rounded-2xl bg-surface-2 px-4 py-3.5" role="alert">
            <p className="text-body-sm font-semibold text-heading">Reagendar este horário?</p>
            <p className="mt-1 text-body-sm text-muted">
              Ele será cancelado agora e a vaga volta para a agenda. Em seguida você escolhe o novo.
            </p>
          </div>
        )}

        <div className="mt-6 flex flex-col gap-2.5">
          {active && asking ? (
            <>
              <button type="button" onClick={reschedule} disabled={busy} className={PILL_PRIMARY}>
                <CalendarClock className="h-[18px] w-[18px]" strokeWidth={1.75} aria-hidden />
                {busy ? 'Liberando…' : 'Sim, reagendar'}
              </button>
              <button type="button" onClick={() => { setAsking(false); setProblem(''); }} disabled={busy} className={PILL_SECONDARY}>
                Voltar
              </button>
            </>
          ) : (
            <>
              {state === 'open' && (
                <button type="button" onClick={confirm} disabled={busy} className={PILL_PRIMARY}>
                  <Check className="h-[18px] w-[18px]" strokeWidth={2} aria-hidden />
                  {busy ? 'Confirmando…' : 'Confirmar presença'}
                </button>
              )}
              {state === 'rescheduled' && bookingHref && (
                <a href={bookingHref} className={PILL_PRIMARY}>
                  <CalendarClock className="h-[18px] w-[18px]" strokeWidth={1.75} aria-hidden />
                  Escolher novo horário
                </a>
              )}
              {active && view.selfReschedule ? (
                <button type="button" onClick={() => { setAsking(true); setProblem(''); }} disabled={busy} className={PILL_SECONDARY}>
                  <CalendarClock className="h-[18px] w-[18px]" strokeWidth={1.75} aria-hidden />
                  Reagendar
                </button>
              ) : view.rescheduleHref && (
                <a href={view.rescheduleHref} target="_blank" rel="noreferrer" className={PILL_SECONDARY}>
                  <MessageCircle className="h-[18px] w-[18px]" strokeWidth={1.75} aria-hidden />
                  {state === 'open' ? 'Preciso remarcar' : `Falar com ${view.brandName}`}
                </a>
              )}
            </>
          )}
        </div>
      </main>
    </div>
  );
};
