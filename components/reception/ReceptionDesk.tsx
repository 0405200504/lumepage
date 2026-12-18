'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  CalendarCheck, CalendarClock, CalendarPlus, ChevronLeft, ChevronRight, DoorOpen, LockKeyhole, MessageCircle,
  RefreshCw, UserCheck, X,
} from 'lucide-react';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { StatusLabel } from '@/components/ui/StatusDot';
import { useToast } from '@/components/ui/Toast';
import { statusMeta, type StatusTone } from '@/lib/appointments/status';
import { fillTemplate } from '@/lib/whatsapp';
import {
  deskBookAction, deskCancelAction, deskConfirmAction, deskDayAction, deskFreeTimesAction, deskRescheduleAction,
  deskSearchClientsAction, deskSetArrivedAction, deskSetClientConfirmedAction,
} from '@/app/actions/reception-desk';
import type { DeskAppointment, DeskClient, DeskService } from '@/lib/reception/desk';

/**
 * TELA DA RECEPÇÃO (/recepcao/<token>)
 *
 * A agenda de um dia, para quem recebe os clientes: marcar que o cliente
 * chegou (o celular de quem atende avisa), marcar que ele confirmou, aceitar
 * um pedido pendente, chamar no WhatsApp, agendar, remarcar e cancelar. Mais
 * nada.
 *
 * O aparelho só recebe o que está em `DeskAppointment` — nome, WhatsApp,
 * serviço, horário, local e situação. Valores, pagamentos e observações nem
 * chegam aqui (lib/reception/desk.ts escolhe os campos).
 *
 * Quem autoriza cada toque é o link (o `token`), conferido no servidor. Se o
 * link foi desligado ou trocado, a tela fecha na primeira resposta.
 */

export interface ReceptionDeskProps {
  token: string;
  brandName: string;
  photo?: string | null;
  /** Hoje em São Paulo (YYYY-MM-DD), dito pelo servidor. */
  today: string;
  /** Até onde a recepção navega para trás e para a frente. */
  minDate: string;
  maxDate: string;
  initialAppointments: DeskAppointment[];
  /** Há expediente hoje? */
  initialWorksOn: boolean;
  services: DeskService[];
  /** Texto da conta para avisar um cancelamento: {nome}, {servico}, {data}, {horario}, {motivo}. */
  cancelTemplate: string;
}

type Failure = { success: false; error: string; gone?: true };

/* ── Datas e textos (sem depender do fuso do aparelho) ───────────────────── */

const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

const longDate = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString('pt-BR', {
    weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC',
  });

const shortDate = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

const minutesLabel = (m: number) => {
  if (m < 60) return `${m} min`;
  const rest = m % 60;
  return `${Math.floor(m / 60)} h${rest ? ` ${rest} min` : ''}`;
};

/** "5515999990000" → "(15) 99999-0000" */
const phoneLabel = (digits: string) => {
  const d = digits.startsWith('55') && digits.length >= 12 ? digits.slice(2) : digits;
  if (d.length < 10) return d;
  const rest = d.slice(2);
  return `(${d.slice(0, 2)}) ${rest.slice(0, rest.length - 4)}-${rest.slice(-4)}`;
};

const clockNow = () => {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

const dayTitle = (iso: string, today: string) => {
  if (iso === today) return 'Hoje';
  if (iso === addDays(today, 1)) return 'Amanhã';
  if (iso === addDays(today, -1)) return 'Ontem';
  return '';
};

/** A situação do horário, como a recepção lê. */
function stageOf(a: DeskAppointment): { label: string; tone: StatusTone } {
  if (a.arrived) return { label: 'Chegou', tone: 'signal' };
  if (a.clientConfirmed) return { label: 'Cliente confirmou', tone: 'success' };
  const meta = statusMeta(a.status);
  return { label: meta.label, tone: meta.tone };
}

const byTime = (a: DeskAppointment, b: DeskAppointment) => a.start.localeCompare(b.start);

/* ── Estilos ─────────────────────────────────────────────────────────────── */

const CHIP =
  'tap inline-flex items-center justify-center gap-1.5 h-10 sm:h-9 px-3.5 rounded-full text-caption font-semibold transition-ui disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-wine-700';
const CHIP_IDLE = 'bg-surface text-n-700 ring-1 ring-inset ring-line-strong/70 hover:bg-n-25';
const CHIP_ARRIVED = 'bg-[color:var(--color-signal-bg)] text-[color:var(--color-signal-ink)]';
const CHIP_CONFIRMED = 'bg-success-bg text-success';
const ROUND =
  'tap inline-flex h-10 w-10 items-center justify-center rounded-full bg-surface text-n-700 ring-1 ring-inset ring-line-strong/70 hover:bg-n-25 transition-ui disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-wine-700';

/* ── Link desligado ──────────────────────────────────────────────────────── */

export function ReceptionDeskClosed({ invalid = false }: { invalid?: boolean }) {
  return (
    <div className="min-h-dvh bg-bg flex flex-col items-center justify-center p-4">
      <div className="card max-w-md w-full p-8 text-center flex flex-col items-center">
        <span className="grid h-16 w-16 place-items-center rounded-full bg-surface-2 text-muted">
          <LockKeyhole className="h-8 w-8" strokeWidth={1.75} aria-hidden />
        </span>
        <h1 className="mt-5 text-h3 text-heading">
          {invalid ? 'Link não encontrado' : 'Este acesso não está ativo'}
        </h1>
        <p className="mt-2 text-body-sm text-muted">
          {invalid
            ? 'Este link da recepção não existe ou foi copiado pela metade. Peça o link de novo a quem cuida da conta.'
            : 'O acesso da recepção foi desligado ou o link foi trocado. Peça o link novo a quem cuida da conta.'}
        </p>
      </div>
    </div>
  );
}

/* ── Horários livres (agendar e remarcar usam a mesma lista) ─────────────── */

interface FreeTimes {
  loading: boolean;
  times: string[];
  worksOn: boolean;
  error: string;
}

/**
 * Horários livres de um dia: para um agendamento novo (`serviceKey` = ids dos
 * serviços, separados por vírgula) ou para remarcar (`appointmentId`).
 */
function useFreeTimes(
  token: string,
  date: string,
  serviceKey: string,
  appointmentId: string,
  onGone: () => void,
): FreeTimes {
  const key = serviceKey || appointmentId ? `${date}|${serviceKey}|${appointmentId}` : '';
  const [result, setResult] = useState<{ key: string; times: string[]; worksOn: boolean; error: string } | null>(null);

  useEffect(() => {
    if (!key) return;
    let alive = true;
    const target = appointmentId ? { appointmentId } : { serviceIds: serviceKey.split(',') };
    deskFreeTimesAction(token, date, target)
      .then((res) => {
        if (!alive) return;
        if (!res.success) {
          if ('gone' in res && res.gone) onGone();
          setResult({ key, times: [], worksOn: true, error: res.error });
          return;
        }
        setResult({ key, times: res.times, worksOn: res.worksOn, error: '' });
      })
      .catch(() => {
        if (alive) setResult({ key, times: [], worksOn: true, error: 'Não foi possível ver os horários livres.' });
      });
    return () => { alive = false; };
  }, [key, token, date, serviceKey, appointmentId, onGone]);

  if (!key) return { loading: false, times: [], worksOn: true, error: '' };
  if (!result || result.key !== key) return { loading: true, times: [], worksOn: true, error: '' };
  return { loading: false, times: result.times, worksOn: result.worksOn, error: result.error };
}

function TimePicker({
  free, value, onChange, waitingFor,
}: { free: FreeTimes; value: string; onChange: (t: string) => void; waitingFor?: string }) {
  if (waitingFor) return <p className="text-caption text-n-500">{waitingFor}</p>;
  if (free.loading) return <p className="text-caption text-n-500">Vendo os horários livres…</p>;
  if (free.error) return <p className="text-caption text-danger">{free.error}</p>;
  if (!free.worksOn) return <p className="text-caption text-n-600">Não há expediente neste dia. Escolha outro.</p>;
  if (free.times.length === 0) return <p className="text-caption text-n-600">Nenhum horário livre neste dia. Escolha outro.</p>;
  return (
    <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Horário">
      {free.times.map((t) => {
        const active = t === value;
        return (
          <button
            key={t}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(t)}
            className={`tap h-10 min-w-[68px] rounded-full px-3 text-label tabular-nums transition-ui focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-wine-700 ${
              active ? 'bg-wine-700 text-white' : 'bg-surface-2 text-heading hover:bg-n-150'
            }`}
          >
            {t}
          </button>
        );
      })}
    </div>
  );
}

const LABEL = 'text-caption font-semibold text-n-600 block mb-2';

/* ── Agendar ─────────────────────────────────────────────────────────────── */

function BookingDialog({
  token, services, today, maxDate, defaultDate, onClose, onBooked, onGone,
}: {
  token: string;
  services: DeskService[];
  today: string;
  maxDate: string;
  defaultDate: string;
  onClose: () => void;
  onBooked: (a: DeskAppointment) => void;
  onGone: () => void;
}) {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [picked, setPicked] = useState<string[]>(services.length === 1 ? [services[0].id] : []);
  const [day, setDay] = useState(defaultDate);
  const [time, setTime] = useState('');
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState('');
  const [suggestions, setSuggestions] = useState<DeskClient[]>([]);
  // Depois de escolher uma sugestão, a busca só volta quando o nome for mexido.
  const [searchFor, setSearchFor] = useState('');

  const free = useFreeTimes(token, day, picked.join(','), '', onGone);

  useEffect(() => {
    const q = searchFor.trim();
    if (q.length < 3) return;
    let alive = true;
    const timer = window.setTimeout(() => {
      deskSearchClientsAction(token, q)
        .then((res) => { if (alive && res.success) setSuggestions(res.clients); })
        .catch(() => {});
    }, 350);
    return () => { alive = false; window.clearTimeout(timer); };
  }, [searchFor, token]);

  const toggleService = (id: string) => {
    setPicked((list) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]));
    setTime('');
  };

  const total = services.filter((s) => picked.includes(s.id)).reduce((sum, s) => sum + s.minutes, 0);
  const ready = name.trim().length >= 2 && phone.replace(/\D/g, '').length >= 10 && picked.length > 0 && !!time;

  const submit = async () => {
    if (!ready || saving) return;
    setSaving(true);
    setProblem('');
    try {
      const res = await deskBookAction(token, {
        serviceIds: picked, clientName: name, clientWhatsapp: phone, date: day, startTime: time,
      });
      if (!res.success) {
        if ('gone' in res && res.gone) { onGone(); return; }
        setProblem(res.error);
        return;
      }
      onBooked(res.appointment);
    } catch {
      setProblem('Não foi possível agendar. Tente de novo.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="Agendar"
      busy={saving}
      footer={(
        <>
          <Button variant="ghost" onClick={onClose} disabled={saving}>Voltar</Button>
          <Button onClick={submit} loading={saving} disabled={!ready}>Agendar</Button>
        </>
      )}
    >
      <div className="space-y-5">
        <div>
          <label htmlFor="deskClientName" className={LABEL}>Cliente</label>
          <input
            id="deskClientName"
            className="field-input"
            value={name}
            autoComplete="off"
            placeholder="Nome do cliente"
            onChange={(e) => {
              setName(e.target.value);
              setSearchFor(e.target.value);
              if (e.target.value.trim().length < 3) setSuggestions([]);
            }}
          />
          {suggestions.length > 0 && (
            <ul className="mt-2 space-y-1" aria-label="Clientes já cadastrados">
              {suggestions.map((c) => (
                <li key={c.whatsapp}>
                  <button
                    type="button"
                    onClick={() => { setName(c.name); setPhone(phoneLabel(c.whatsapp)); setSuggestions([]); setSearchFor(''); }}
                    className="tap flex w-full items-center justify-between gap-3 rounded-xl bg-surface-2 px-3 py-2 text-left hover:bg-n-150 transition-ui"
                  >
                    <span className="min-w-0 truncate text-label text-heading">{c.name}</span>
                    <span className="shrink-0 text-caption text-n-600 tabular-nums">{phoneLabel(c.whatsapp)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div>
          <label htmlFor="deskClientPhone" className={LABEL}>WhatsApp, com DDD</label>
          <input
            id="deskClientPhone"
            className="field-input"
            value={phone}
            inputMode="tel"
            autoComplete="off"
            placeholder="(15) 99999-9999"
            onChange={(e) => setPhone(e.target.value)}
          />
        </div>

        <div>
          <p className={LABEL}>Serviço</p>
          {services.length === 0 ? (
            <p className="text-caption text-n-600">Esta conta ainda não tem serviço ativo para agendar.</p>
          ) : (
            <ul className="space-y-1.5">
              {services.map((s) => {
                const active = picked.includes(s.id);
                return (
                  <li key={s.id}>
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={active}
                      onClick={() => toggleService(s.id)}
                      className={`tap flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left transition-ui focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-wine-700 ${
                        active ? 'bg-accent-soft ring-1 ring-inset ring-wine-700/30' : 'bg-surface-2 hover:bg-n-150'
                      }`}
                    >
                      <span className={`min-w-0 truncate text-label ${active ? 'text-wine-700' : 'text-heading'}`}>{s.name}</span>
                      <span className="shrink-0 text-caption text-n-600">{minutesLabel(s.minutes)}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          {picked.length > 1 && (
            <p className="mt-1.5 text-caption text-n-500">Juntos: {minutesLabel(total)}.</p>
          )}
        </div>

        <div>
          <label htmlFor="deskBookDay" className={LABEL}>Dia</label>
          <input
            id="deskBookDay"
            type="date"
            className="field-input"
            value={day}
            min={today}
            max={maxDate}
            onChange={(e) => { if (e.target.value) { setDay(e.target.value); setTime(''); } }}
          />
          <p className="mt-1.5 text-caption text-n-500 first-letter:uppercase">{longDate(day)}</p>
        </div>

        <div>
          <p className={LABEL}>Horário livre</p>
          <TimePicker
            free={free}
            value={time}
            onChange={setTime}
            waitingFor={picked.length === 0 ? 'Escolha o serviço para ver os horários livres.' : undefined}
          />
        </div>

        {problem && <p className="text-caption text-danger" role="alert">{problem}</p>}
      </div>
    </Modal>
  );
}

/* ── Remarcar ────────────────────────────────────────────────────────────── */

function MoveDialog({
  token, appointment, today, maxDate, onClose, onMoved, onGone,
}: {
  token: string;
  appointment: DeskAppointment;
  today: string;
  maxDate: string;
  onClose: () => void;
  onMoved: (a: DeskAppointment) => void;
  onGone: () => void;
}) {
  const [day, setDay] = useState(appointment.date < today ? today : appointment.date);
  const [time, setTime] = useState('');
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState('');
  const free = useFreeTimes(token, day, '', appointment.id, onGone);
  // O próprio horário aparece livre (ele não ocupa a si mesmo): escolher o mesmo não muda nada.
  const same = day === appointment.date && time === appointment.start;

  const submit = async () => {
    if (!time || same || saving) return;
    setSaving(true);
    setProblem('');
    try {
      const res = await deskRescheduleAction(token, appointment.id, day, time);
      if (!res.success) {
        if ('gone' in res && res.gone) { onGone(); return; }
        setProblem(res.error);
        return;
      }
      onMoved(res.appointment);
    } catch {
      setProblem('Não foi possível remarcar. Tente de novo.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="Remarcar"
      busy={saving}
      footer={(
        <>
          <Button variant="ghost" onClick={onClose} disabled={saving}>Voltar</Button>
          <Button onClick={submit} loading={saving} disabled={!time || same}>Remarcar</Button>
        </>
      )}
    >
      <div className="space-y-5">
        <div className="rounded-xl bg-surface-2 px-3 py-2.5">
          <p className="text-label text-heading">{appointment.clientName}</p>
          <p className="text-caption text-n-600">
            {[appointment.services, `${shortDate(appointment.date)} às ${appointment.start}`].filter(Boolean).join(' · ')}
          </p>
        </div>

        <div>
          <label htmlFor="deskMoveDay" className={LABEL}>Novo dia</label>
          <input
            id="deskMoveDay"
            type="date"
            className="field-input"
            value={day}
            min={today}
            max={maxDate}
            onChange={(e) => { if (e.target.value) { setDay(e.target.value); setTime(''); } }}
          />
          <p className="mt-1.5 text-caption text-n-500 first-letter:uppercase">{longDate(day)}</p>
        </div>

        <div>
          <p className={LABEL}>Horário livre</p>
          <TimePicker free={free} value={time} onChange={setTime} />
          {same && <p className="mt-1.5 text-caption text-n-500">Esse já é o horário marcado. Escolha outro.</p>}
        </div>

        <p className="text-caption text-n-500">
          O atendimento continua com a mesma duração. Quem atende recebe o aviso da mudança.
        </p>
        {problem && <p className="text-caption text-danger" role="alert">{problem}</p>}
      </div>
    </Modal>
  );
}

/* ── Cancelar ────────────────────────────────────────────────────────────── */

function CancelDialog({
  token, appointment, onClose, onCancelled, onGone,
}: {
  token: string;
  appointment: DeskAppointment;
  onClose: () => void;
  onCancelled: (a: DeskAppointment, reason: string) => void;
  onGone: () => void;
}) {
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState('');

  const submit = async () => {
    if (saving) return;
    setSaving(true);
    setProblem('');
    try {
      const res = await deskCancelAction(token, appointment.id, reason);
      if (!res.success) {
        if ('gone' in res && res.gone) { onGone(); return; }
        setProblem(res.error);
        return;
      }
      onCancelled(appointment, reason.trim());
    } catch {
      setProblem('Não foi possível cancelar. Tente de novo.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="Cancelar o horário"
      busy={saving}
      footer={(
        <>
          <Button variant="ghost" onClick={onClose} disabled={saving}>Manter o horário</Button>
          <Button variant="destructive" onClick={submit} loading={saving}>Cancelar o horário</Button>
        </>
      )}
    >
      <div className="space-y-5">
        <div className="rounded-xl bg-surface-2 px-3 py-2.5">
          <p className="text-label text-heading">{appointment.clientName}</p>
          <p className="text-caption text-n-600">
            {[appointment.services, `${shortDate(appointment.date)} às ${appointment.start}`].filter(Boolean).join(' · ')}
          </p>
        </div>
        <div>
          <label htmlFor="deskCancelReason" className={LABEL}>Motivo (se quiser)</label>
          <input
            id="deskCancelReason"
            className="field-input"
            value={reason}
            maxLength={140}
            placeholder="O cliente avisou que não vem"
            onChange={(e) => setReason(e.target.value)}
          />
        </div>
        <p className="text-caption text-n-500">
          A vaga volta para a agenda e quem atende recebe o aviso. O cliente não é avisado sozinho: depois de
          cancelar, dá para mandar a mensagem pelo WhatsApp.
        </p>
        {problem && <p className="text-caption text-danger" role="alert">{problem}</p>}
      </div>
    </Modal>
  );
}

/* ── A tela ──────────────────────────────────────────────────────────────── */

export function ReceptionDesk({
  token, brandName, photo, today: initialToday, minDate, maxDate, initialAppointments, initialWorksOn, services,
  cancelTemplate,
}: ReceptionDeskProps) {
  const toast = useToast();
  // O aviso é lido por ref: as funções dele mudam a cada aviso na tela e não
  // podem reiniciar a atualização automática.
  const toastRef = useRef(toast);
  useEffect(() => { toastRef.current = toast; });

  const [today, setToday] = useState(initialToday);
  const [date, setDate] = useState(initialToday);
  const [appointments, setAppointments] = useState<DeskAppointment[]>(initialAppointments);
  const [worksOn, setWorksOn] = useState(initialWorksOn);
  const [loading, setLoading] = useState(false);
  const [gone, setGone] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [updatedAt, setUpdatedAt] = useState('');

  const [booking, setBooking] = useState(false);
  const [moving, setMoving] = useState<DeskAppointment | null>(null);
  const [cancelling, setCancelling] = useState<DeskAppointment | null>(null);

  // O dia que está na tela agora: uma resposta atrasada de outro dia é descartada.
  const showing = useRef(initialToday);
  const onGone = useCallback(() => setGone(true), []);

  const fail = useCallback((res: Failure) => {
    if (res.gone) { setGone(true); return; }
    toastRef.current.error('Não deu certo', res.error);
  }, []);

  const load = useCallback(async (day: string, silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await deskDayAction(token, day);
      if (showing.current !== day) return;
      if (!res.success) {
        if ('gone' in res && res.gone) setGone(true);
        else if (!silent) toastRef.current.error('Não deu para carregar', res.error);
        return;
      }
      setAppointments(res.appointments);
      setWorksOn(res.worksOn);
      setToday(res.today);
      setUpdatedAt(clockNow());
    } catch {
      if (!silent) toastRef.current.error('Sem conexão', 'Não foi possível carregar a agenda. Tente de novo.');
    } finally {
      if (!silent) setLoading(false);
    }
  }, [token]);

  const goTo = useCallback((day: string) => {
    const clamped = day < minDate ? minDate : day > maxDate ? maxDate : day;
    showing.current = clamped;
    setDate(clamped);
    void load(clamped);
  }, [load, minDate, maxDate]);

  // A agenda muda sozinha (cliente que marca pelo link, confirmação pelo
  // lembrete): a tela busca de novo a cada 45 s e sempre que volta a ser vista.
  useEffect(() => {
    if (gone) return;
    const refresh = () => {
      if (document.visibilityState === 'visible') void load(showing.current, true);
    };
    const timer = window.setInterval(refresh, 45_000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [gone, load]);

  const replace = (next: DeskAppointment) => {
    setAppointments((list) => list.map((a) => (a.id === next.id ? next : a)).sort(byTime));
  };

  const toggleArrived = async (a: DeskAppointment) => {
    setBusyId(a.id);
    try {
      const res = await deskSetArrivedAction(token, a.id, !a.arrived);
      if (!res.success) { fail(res); return; }
      replace(res.appointment);
      if (!res.appointment.arrived) {
        toast.success('Chegada desmarcada', `O horário de ${a.clientName} voltou ao que era.`);
      } else if (res.notified > 0) {
        toast.success(`${a.clientName} chegou`, 'O aviso foi para o celular de quem atende.');
      } else {
        toast.success(`${a.clientName} chegou`, 'Chegada marcada. Nenhum celular recebeu o aviso: as notificações do Lume precisam estar ativadas no aparelho de quem atende.');
      }
    } catch {
      toast.error('Sem conexão', 'Não foi possível marcar. Tente de novo.');
    } finally {
      setBusyId(null);
    }
  };

  const toggleConfirmed = async (a: DeskAppointment) => {
    setBusyId(a.id);
    try {
      const res = await deskSetClientConfirmedAction(token, a.id, !a.clientConfirmed);
      if (!res.success) { fail(res); return; }
      replace(res.appointment);
      if (res.appointment.clientConfirmed) toast.success('Cliente confirmou', `${a.clientName} vem no horário marcado.`);
      else toast.success('Confirmação desmarcada', `O horário de ${a.clientName} voltou ao que era.`);
    } catch {
      toast.error('Sem conexão', 'Não foi possível marcar. Tente de novo.');
    } finally {
      setBusyId(null);
    }
  };

  const confirmPending = async (a: DeskAppointment) => {
    setBusyId(a.id);
    try {
      const res = await deskConfirmAction(token, a.id);
      if (!res.success) { fail(res); return; }
      replace(res.appointment);
      toast.success('Horário confirmado', `${a.clientName}, às ${a.start}.`);
    } catch {
      toast.error('Sem conexão', 'Não foi possível confirmar. Tente de novo.');
    } finally {
      setBusyId(null);
    }
  };

  const onBooked = (a: DeskAppointment) => {
    setBooking(false);
    if (a.date === showing.current) {
      setAppointments((list) => [...list.filter((x) => x.id !== a.id), a].sort(byTime));
      toast.success('Agendado', `${a.clientName}, às ${a.start}.`);
    } else {
      toast.success('Agendado', `${a.clientName}, ${shortDate(a.date)} às ${a.start}.`, {
        actionLabel: 'Ver o dia', onAction: () => goTo(a.date),
      });
    }
  };

  const onMoved = (a: DeskAppointment) => {
    setMoving(null);
    if (a.date === showing.current) {
      replace(a);
      toast.success('Remarcado', `${a.clientName}, às ${a.start}.`);
    } else {
      setAppointments((list) => list.filter((x) => x.id !== a.id));
      toast.success('Remarcado', `${a.clientName}, ${shortDate(a.date)} às ${a.start}.`, {
        actionLabel: 'Ver o dia', onAction: () => goTo(a.date),
      });
    }
  };

  const onCancelled = (a: DeskAppointment, reason: string) => {
    setCancelling(null);
    setAppointments((list) => list.filter((x) => x.id !== a.id));
    const message = fillTemplate(cancelTemplate, {
      nome: a.clientName.split(' ')[0],
      servico: a.services,
      data: shortDate(a.date),
      horario: a.start,
      motivo: reason || 'readequação de agenda',
    });
    toast.success('Horário cancelado', 'A vaga voltou para a agenda.', a.clientWhatsapp ? {
      actionLabel: 'Avisar no WhatsApp',
      onAction: () => { window.open(`https://wa.me/${a.clientWhatsapp}?text=${encodeURIComponent(message)}`, '_blank', 'noopener'); },
    } : undefined);
  };

  if (gone) return <ReceptionDeskClosed />;

  const title = dayTitle(date, today);
  const arrivedCount = appointments.filter((a) => a.arrived).length;
  const defaultBookingDay = date < today ? today : date;

  return (
    <div className="min-h-dvh bg-bg">
      <div className="mx-auto w-full max-w-3xl px-3 pb-24 pt-3 sm:px-5 sm:pt-5">
        {/* Topo: de quem é a agenda e o botão principal */}
        <header className="card flex items-center gap-3 p-3 sm:p-4">
          <Avatar name={brandName} src={photo} size="md" />
          <div className="min-w-0 flex-1">
            <p className="text-caption text-n-500">Recepção</p>
            <h1 className="truncate text-body font-bold text-heading">{brandName}</h1>
          </div>
          <Button
            size="sm"
            leadingIcon={<CalendarPlus className="h-4 w-4" aria-hidden />}
            onClick={() => setBooking(true)}
          >
            Agendar
          </Button>
        </header>

        {/* O dia */}
        <section className="card mt-3 p-3 sm:p-4" aria-label="Dia">
          <div className="flex items-center gap-2">
            <button
              type="button"
              className={ROUND}
              onClick={() => goTo(addDays(date, -1))}
              disabled={date <= minDate}
              aria-label="Dia anterior"
            >
              <ChevronLeft className="h-5 w-5" aria-hidden />
            </button>
            <div className="min-w-0 flex-1 text-center">
              {title && <p className="text-caption font-semibold text-wine-700">{title}</p>}
              <p className="truncate text-body-sm font-bold text-heading first-letter:uppercase">{longDate(date)}</p>
            </div>
            <button
              type="button"
              className={ROUND}
              onClick={() => goTo(addDays(date, 1))}
              disabled={date >= maxDate}
              aria-label="Próximo dia"
            >
              <ChevronRight className="h-5 w-5" aria-hidden />
            </button>
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {date !== today && (
                <button type="button" className={`${CHIP} ${CHIP_IDLE}`} onClick={() => goTo(today)}>
                  Voltar para hoje
                </button>
              )}
              <label className="sr-only" htmlFor="deskDay">Escolher o dia</label>
              <input
                id="deskDay"
                type="date"
                value={date}
                min={minDate}
                max={maxDate}
                onChange={(e) => { if (e.target.value) goTo(e.target.value); }}
                className="h-10 sm:h-9 rounded-full bg-surface-2 px-3 text-caption font-semibold text-heading outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-wine-700"
              />
            </div>
            <button
              type="button"
              onClick={() => void load(date)}
              disabled={loading}
              className="tap inline-flex items-center gap-1.5 text-caption font-semibold text-n-600 hover:text-heading transition-ui disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden />
              {loading ? 'Atualizando…' : updatedAt ? `Atualizado às ${updatedAt}` : 'Atualizar'}
            </button>
          </div>
        </section>

        {/* Os horários */}
        <section className="mt-3" aria-label="Horários do dia">
          {appointments.length > 0 && (
            <p className="mb-2 px-1 text-caption text-n-600">
              {appointments.length === 1 ? '1 horário' : `${appointments.length} horários`}
              {arrivedCount > 0 && ` · ${arrivedCount === 1 ? '1 cliente chegou' : `${arrivedCount} clientes chegaram`}`}
            </p>
          )}

          {appointments.length === 0 ? (
            <div className="card flex flex-col items-center px-6 py-12 text-center">
              <span className="grid h-14 w-14 place-items-center rounded-full bg-surface-2 text-muted">
                <CalendarClock className="h-7 w-7" strokeWidth={1.75} aria-hidden />
              </span>
              <p className="mt-4 text-body-sm font-bold text-heading">
                {worksOn ? 'Nenhum horário marcado neste dia' : 'Não há expediente neste dia'}
              </p>
              <p className="mt-1 text-caption text-n-600">
                {worksOn ? 'Quando alguém marcar, aparece aqui sozinho.' : 'Use as setas para ver outro dia.'}
              </p>
            </div>
          ) : (
            <ul className="space-y-2.5">
              {appointments.map((a) => {
                const stage = stageOf(a);
                const active = a.status === 'pending' || a.status === 'confirmed';
                const canArrive = a.status === 'confirmed' && (a.arrived || a.date === today);
                const canConfirm = a.status === 'confirmed' && (a.clientConfirmed || a.date >= today);
                const canChange = active && a.date >= today;
                const canAccept = a.status === 'pending' && a.date >= today;
                const busy = busyId === a.id;
                return (
                  <li key={a.id} className="card p-3.5 sm:p-4">
                    <div className="flex items-start gap-3">
                      <div className="w-[58px] shrink-0">
                        <p className="text-body font-bold text-heading tabular-nums">{a.start}</p>
                        <p className="text-caption text-n-500 tabular-nums">até {a.end}</p>
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <p className="min-w-0 break-words text-body-sm font-bold text-heading">{a.clientName}</p>
                          <StatusLabel tone={stage.tone} live={a.arrived}>{stage.label}</StatusLabel>
                        </div>
                        <p className="mt-0.5 text-caption text-n-600">
                          {[a.services, a.place].filter(Boolean).join(' · ')}
                        </p>
                        {a.clientWhatsapp && (
                          <p className="text-caption text-n-500 tabular-nums">{phoneLabel(a.clientWhatsapp)}</p>
                        )}
                      </div>
                    </div>

                    <div className="mt-3 flex flex-wrap items-center gap-2" role="group" aria-label={`Ações de ${a.clientName}`}>
                      {canAccept && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void confirmPending(a)}
                          className={`${CHIP} bg-wine-700 text-white hover:bg-wine-800`}
                        >
                          <CalendarCheck className="h-4 w-4" aria-hidden />
                          Confirmar horário
                        </button>
                      )}
                      {canArrive && (
                        <button
                          type="button"
                          aria-pressed={a.arrived}
                          disabled={busy}
                          onClick={() => void toggleArrived(a)}
                          className={`${CHIP} ${a.arrived ? CHIP_ARRIVED : 'bg-wine-700 text-white hover:bg-wine-800'}`}
                        >
                          <DoorOpen className="h-4 w-4" aria-hidden />
                          {a.arrived ? 'Chegou' : 'Marcar que chegou'}
                        </button>
                      )}
                      {canConfirm && (
                        <button
                          type="button"
                          aria-pressed={a.clientConfirmed}
                          disabled={busy}
                          onClick={() => void toggleConfirmed(a)}
                          className={`${CHIP} ${a.clientConfirmed ? CHIP_CONFIRMED : CHIP_IDLE}`}
                        >
                          <UserCheck className="h-4 w-4" aria-hidden />
                          {a.clientConfirmed ? 'Cliente confirmou' : 'Marcar que confirmou'}
                        </button>
                      )}
                      {a.clientWhatsapp && (
                        <a
                          href={`https://wa.me/${a.clientWhatsapp}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className={`${CHIP} ${CHIP_IDLE}`}
                        >
                          <MessageCircle className="h-4 w-4" aria-hidden />
                          WhatsApp
                        </a>
                      )}
                      {canChange && (
                        <>
                          <button type="button" disabled={busy} onClick={() => setMoving(a)} className={`${CHIP} ${CHIP_IDLE}`}>
                            <CalendarClock className="h-4 w-4" aria-hidden />
                            Remarcar
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setCancelling(a)}
                            className={`${CHIP} bg-surface text-danger ring-1 ring-inset ring-danger-border hover:bg-danger-bg`}
                          >
                            <X className="h-4 w-4" aria-hidden />
                            Cancelar
                          </button>
                        </>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <p className="mt-6 px-1 text-center text-caption text-n-500">
          Esta é a tela da recepção: mostra só a agenda. Valores e o resto da conta não aparecem aqui.
        </p>
      </div>

      {booking && (
        <BookingDialog
          token={token}
          services={services}
          today={today}
          maxDate={maxDate}
          defaultDate={defaultBookingDay}
          onClose={() => setBooking(false)}
          onBooked={onBooked}
          onGone={onGone}
        />
      )}
      {moving && (
        <MoveDialog
          token={token}
          appointment={moving}
          today={today}
          maxDate={maxDate}
          onClose={() => setMoving(null)}
          onMoved={onMoved}
          onGone={onGone}
        />
      )}
      {cancelling && (
        <CancelDialog
          token={token}
          appointment={cancelling}
          onClose={() => setCancelling(null)}
          onCancelled={onCancelled}
          onGone={onGone}
        />
      )}
    </div>
  );
}

export default ReceptionDesk;
