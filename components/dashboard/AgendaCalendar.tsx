'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  ChevronLeft, ChevronRight, ChevronDown, CalendarDays, CalendarRange, LayoutGrid,
  X, MessageCircle, Clock, PartyPopper, NotebookPen, Plus, Check, CheckCircle, Trash2, GripVertical, Pencil,
  SlidersHorizontal, Lock, UtensilsCrossed, Layers, Moon,
} from 'lucide-react';
import { Appointment, Service, TimeBlock, Task, Client, AvailabilityRule, ExtraDay, ProfessionalLocation, Product } from '@/types/database';
import { bookingLocationId, isMultiPlace, locationIdForDate, placeOfAppointment, resolveLocation, placeForMessage } from '@/lib/locations/places';
import { priceAt } from '@/lib/locations/prices';
import { getHolidayMap, Holiday } from '@/lib/holidays/brazil';
import { statusMeta, appointmentStatusMeta, type StatusMeta } from '@/lib/appointments/status';
import { canMarkArrival, wantsPresenceLink } from '@/lib/appointments/presence';
import { buildReminderLink, formatPriceBRL } from '@/lib/whatsapp';
import { createTaskAction, toggleTaskAction, deleteTaskAction, updateTaskAction } from '@/app/actions/crm';
import { deleteAppointmentAction, updateAppointmentAction } from '@/app/actions/professional';
import { PAYMENT_METHODS, PAYMENT_UNDECIDED } from '@/lib/payment';
import { resolveAppointmentServices, formatServiceNames, serviceIdsOf, sumDurationMinutes, sumPriceCents } from '@/lib/appointments/services';
import { AppointmentStatus } from '@/types/database';
import { QuickAppointmentModal } from './QuickAppointmentModal';
import { FinishAppointmentModal } from './FinishAppointmentModal';
import { useReception } from './useReception';
import { QuickAddFab } from '../ui/QuickAddFab';
import { Button } from '../ui/Button';
import { Segmented } from '../ui/Segmented';
import { MonoTrail } from '../ui/Mono';
import { StatusLabel } from '../ui/StatusDot';
import { StatusPill } from '../ui/StatusPill';
import { EmptyState } from '../ui/EmptyState';
import { CalendarPlus, CalendarClock, ShoppingBag, MapPin, DoorOpen, UserCheck } from 'lucide-react';
import { useToast } from '../ui/Toast';

type View = 'year' | 'month' | 'week' | 'day';

interface AgendaCalendarProps {
  appointments: Appointment[];
  timeBlocks: TimeBlock[];
  reminderTemplate?: string;
  professionalId: string;
  initialTasks: Task[];
  services: Service[];
  clients: Client[];
  availabilityRules?: AvailabilityRule[];
  /** Datas abertas fora da semana (aba Disponibilidade → Dias extras). */
  extraDays?: ExtraDay[];
  /** Locais de atendimento: com dois ou mais, o dia e cada agendamento mostram onde. */
  locations?: ProfessionalLocation[];
  /** Catálogo de produtos: com algum à venda, finalizar pergunta se a cliente vai levar. */
  products?: Product[];
  /** Dia em que a agenda abre (YYYY-MM-DD). Sem ele, hoje. */
  initialDate?: string;
  /** Mostra as marcas da recepção ("Cliente confirmou", "Chegou") e o botão de marcar a resposta do cliente. */
  receptionEnabled?: boolean;
  /** Botão "Chegou" (Configurações → Recepção). Sem ele, vale `receptionEnabled`. */
  arrivalEnabled?: boolean;
  /** Recepção: link de confirmação de cada horário, para ir junto no lembrete. */
  presenceLinks?: Record<string, string>;
}

/** O que o painel do dia precisa para a recepção. */
interface DayReception {
  todayISO: string;
  busyId: string | null;
  onArrived: (a: Appointment, arrived: boolean) => void;
  onClientConfirmed: (a: Appointment, confirmed: boolean) => void;
  linkOf: (a: Appointment) => string | undefined;
  /** O botão "Chegou" está ligado nesta conta. */
  arrival: boolean;
}

const WEEKDAYS_SHORT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const MONTHS = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];

const pad = (n: number) => n.toString().padStart(2, '0');
const isoOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (d: Date, n: number) => { const r = new Date(d); r.setDate(r.getDate() + n); return r; };
const addMonths = (d: Date, n: number) => { const r = new Date(d); r.setMonth(r.getMonth() + n); return r; };
const startOfMonth = (d: Date) => new Date(d.getFullYear(), d.getMonth(), 1);
const startOfWeek = (d: Date) => addDays(d, -d.getDay());
const sameDay = (a: Date, b: Date) => isoOf(a) === isoOf(b);
const TASK_DND = 'application/lume-task';
const APPT_DND = 'application/lume-appt';
const EMPTY_MAP: Record<string, never> = {};
const SNAP = 30; // granularidade de horário na agenda (minutos)
const hhmmss = (min: number) => `${pad(Math.floor((min % 1440) / 60))}:${pad(min % 60)}:00`;

// Inicia o arraste de um agendamento guardando o id e o offset do ponto pego
// dentro do bloco (pra soltar alinhado embaixo do cursor).
const apptDragStart = (e: React.DragEvent, apptId: string) => {
  const offY = e.clientY - (e.currentTarget as HTMLElement).getBoundingClientRect().top;
  e.dataTransfer.setData(APPT_DND, JSON.stringify({ id: apptId, offY }));
  e.dataTransfer.effectAllowed = 'move';
};

export const AgendaCalendar: React.FC<AgendaCalendarProps> = ({
  appointments, timeBlocks, reminderTemplate, professionalId, initialTasks, services, clients, availabilityRules = [], extraDays = [], locations = [], products = [], initialDate, receptionEnabled = false, arrivalEnabled, presenceLinks,
}) => {
  const router = useRouter();
  const { success, error } = useToast();
  const today = new Date();
  // Abre sempre na visão diária, apontando para hoje (desktop e mobile).
  // Valor inicial determinístico → sem mismatch de hidratação.
  const [view, setView] = useState<View>('day');
  const initialDay = initialDate ? new Date(`${initialDate}T12:00:00`) : today;
  const [cursor, setCursor] = useState<Date>(initialDay);
  const [selectedISO, setSelectedISO] = useState<string | null>(null);
  const [tasks, setTasks] = useState<Task[]>(initialTasks);
  // Estado local de agendamentos: permite mover (arrastar) com resposta imediata
  // antes do servidor responder. Re-sincroniza quando o servidor envia novos dados.
  const [appts, setAppts] = useState<Appointment[]>(appointments);
  const [dragOverISO, setDragOverISO] = useState<string | null>(null);
  const [quickBook, setQuickBook] = useState<{ date: string; time?: string } | null>(null);
  // Atendimento sendo finalizado (a comanda: produtos + como foi pago).
  const [finishing, setFinishing] = useState<Appointment | null>(null);

  // Recepção (opcional): o rótulo do horário ganha "Cliente confirmou" e "Chegou".
  const metaOf = (a: Appointment): StatusMeta => appointmentStatusMeta(a, receptionEnabled);
  const reception = useReception({
    professionalId,
    onChanged: (id, patch) => setAppts(list => list.map(x => (x.id === id ? { ...x, ...patch } : x))),
  });
  const todayISO = isoOf(today);
  const arrivalOn = arrivalEnabled ?? receptionEnabled;
  const dayReception: DayReception | undefined = receptionEnabled ? {
    todayISO,
    arrival: arrivalOn,
    busyId: reception.busyId,
    onArrived: (a, v) => { void reception.setArrived(a, v); },
    onClientConfirmed: (a, v) => { void reception.setClientConfirmed(a, v); },
    linkOf: (a) => (wantsPresenceLink(a, todayISO) ? presenceLinks?.[a.id] : undefined),
  } : undefined;

  // --- Filtros + opções avançadas (estilo painel lateral) ---
  const [filterStatus, setFilterStatus] = useState<'all' | AppointmentStatus>('all');
  const [filterClient, setFilterClient] = useState<string>('all'); // client_id | 'all'
  const [filterService, setFilterService] = useState<string>('all'); // service id | 'all'
  const [showWeekends, setShowWeekends] = useState(true);
  const [showHolidays, setShowHolidays] = useState(true);
  const [showTasks, setShowTasks] = useState(true);
  const [miniCursor, setMiniCursor] = useState<Date>(startOfMonth(initialDay));
  const [sidebarOpen, setSidebarOpen] = useState(false); // drawer no mobile

  // Celular: cabeçalho de app de calendário. `monthOpen` troca a tira da
  // semana pelo painel do mês; `mobileMonth` é o mês que o painel mostra (o
  // dia escolhido continua sendo `cursor`). O deslize lateral na grade
  // troca o dia.
  const [monthOpen, setMonthOpen] = useState(false);
  const [mobileMonth, setMobileMonth] = useState<Date>(startOfMonth(initialDay));
  const touchStart = useRef<{ x: number; y: number } | null>(null);

  const hasFilters = filterStatus !== 'all' || filterClient !== 'all' || filterService !== 'all';
  const clearFilters = () => { setFilterStatus('all'); setFilterClient('all'); setFilterService('all'); };

  useEffect(() => { setTasks(initialTasks); }, [initialTasks]);
  useEffect(() => { setAppts(appointments); }, [appointments]);

  // Agendamentos após filtros (status / cliente / serviço). Alimenta todas as visões.
  const filteredAppointments = useMemo(() => appts.filter(a => {
    if (filterStatus !== 'all' && a.status !== filterStatus) return false;
    if (filterClient !== 'all' && a.client_id !== filterClient) return false;
    if (filterService !== 'all') {
      const ids = a.service_ids && a.service_ids.length ? a.service_ids : [a.service_id];
      if (!ids.includes(filterService)) return false;
    }
    return true;
  }), [appts, filterStatus, filterClient, filterService]);

  const apptByDate = useMemo(() => {
    const map: Record<string, Appointment[]> = {};
    for (const a of filteredAppointments) (map[a.date] ||= []).push(a);
    for (const k in map) map[k].sort((x, y) => x.start_time.localeCompare(y.start_time));
    return map;
  }, [filteredAppointments]);

  const taskByDate = useMemo(() => {
    const map: Record<string, Task[]> = {};
    if (!showTasks) return map;
    for (const t of tasks) if (t.due_date) (map[t.due_date] ||= []).push(t);
    for (const k in map) map[k].sort((a, b) => (a.due_time || '99').localeCompare(b.due_time || '99'));
    return map;
  }, [tasks, showTasks]);

  const blockByDate = useMemo(() => {
    const map: Record<string, TimeBlock[]> = {};
    for (const b of timeBlocks) (map[b.date] ||= []).push(b);
    return map;
  }, [timeBlocks]);

  // Horário de almoço por dia da semana (0=Dom..6=Sáb), a partir das regras de
  // disponibilidade ativas que tenham pausa definida. Usado para desenhar o
  // almoço cinza na agenda do dia.
  const lunchByWeekday = useMemo(() => {
    const map: Record<number, { start: string; end: string }> = {};
    for (const r of availabilityRules) {
      if (r.is_active && r.break_start && r.break_end) {
        map[r.weekday] = { start: r.break_start, end: r.break_end };
      }
    }
    return map;
  }, [availabilityRules]);

  // Expediente por dia da semana: { start, end } se o dia atende, null se está
  // fechado. Sem nenhuma regra cadastrada o mapa fica vazio e a agenda não
  // sombreia nada — melhor não marcar do que marcar tudo como "fora".
  const workByWeekday = useMemo(() => {
    const map: WorkMap = {};
    if (!availabilityRules.length) return map;
    for (let wd = 0; wd < 7; wd++) {
      const r = availabilityRules.find(x => x.weekday === wd);
      map[wd] = r && r.is_active && r.start_time && r.end_time ? { start: tmin(r.start_time), end: tmin(r.end_time) } : null;
    }
    return map;
  }, [availabilityRules]);

  // Dia extra: naquela DATA vale o horário dele, no lugar do da semana.
  const extraByDate = useMemo(() => {
    const map: ExtraMap = {};
    for (const e of extraDays) {
      map[e.date] = {
        work: { start: tmin(e.start_time), end: tmin(e.end_time) },
        lunch: e.break_start && e.break_end ? { start: e.break_start, end: e.break_end } : undefined,
      };
    }
    return map;
  }, [extraDays]);

  // Vários locais: em qual ela está em cada dia (null = conta de um lugar só ou dia fechado).
  const multiPlace = isMultiPlace(locations);
  const placeOfDay = (iso: string): string | null => {
      if (!multiPlace) return null;
      const id = locationIdForDate(iso, availabilityRules, extraDays, locations);
      return id ? resolveLocation(id, locations)?.name ?? null : null;
    };
  const placeOfAppt = (a: Appointment): string | null =>
    multiPlace ? placeOfAppointment(a, availabilityRules, extraDays, locations)?.name ?? null : null;
  /** {local} do lembrete: o local do atendimento com endereço (vazio numa conta de um lugar só). */
  const placeMsgOfAppt = (a: Appointment): string | undefined =>
    multiPlace ? placeForMessage(placeOfAppointment(a, availabilityRules, extraDays, locations)) : undefined;
  /** Local em que cai um atendimento marcado numa data: é ele que decide o preço (null = um lugar só). */
  const placeIdOn = (iso: string): string | null => bookingLocationId(iso, availabilityRules, extraDays, locations);

  const holidayMap = useMemo<Record<string, Holiday>>(() => {
    const y = cursor.getFullYear();
    return getHolidayMap([y - 1, y, y + 1]);
  }, [cursor]);
  // Mapa de feriados visível nas visões (respeita o toggle). O DayDetail continua
  // usando o mapa completo, pois ali o feriado é informação útil mesmo escondido na grade.
  const visibleHolidayMap = showHolidays ? holidayMap : EMPTY_MAP;

  const activeOf = (list: Appointment[] = []) => list.filter(a => a.status !== 'cancelled');

  // ---- ações de tarefa ----
  const moveTask = async (id: string, iso: string) => {
    const task = tasks.find(t => t.id === id);
    if (!task || task.due_date === iso) return;
    const oldDueDate = task.due_date;
    setTasks(ts => ts.map(t => t.id === id ? { ...t, due_date: iso } : t));
    const res = await updateTaskAction(professionalId, id, { dueDate: iso });
    if (!res.success) {
      setTasks(initialTasks);
      error('Atenção', 'Não foi possível mover a tarefa.');
    } else {
      success('Tarefa movida', 'A data da tarefa foi atualizada.', {
        actionLabel: 'Desfazer',
        onAction: async () => {
          const undoRes = await updateTaskAction(professionalId, id, { dueDate: oldDueDate });
          if (undoRes.success) {
            setTasks(ts => ts.map(t => t.id === id ? { ...t, due_date: oldDueDate } : t));
            success('Desfeito', 'A tarefa voltou para a data original.');
            router.refresh();
          } else {
            error('Erro', 'Não foi possível reverter a tarefa.');
          }
        }
      });
      router.refresh();
    }
  };
  const addTask = async (iso: string, content: string, time: string) => {
    const res = await createTaskAction(professionalId, { content, dueDate: iso, dueTime: time || null });
    if (res.success) router.refresh();
    return res;
  };
  const toggleT = async (task: Task) => {
    setTasks(ts => ts.map(t => t.id === task.id ? { ...t, done: !t.done } : t));
    const res = await toggleTaskAction(professionalId, task.id, !task.done);
    if (!res.success) setTasks(initialTasks); else router.refresh();
  };
  const removeT = async (task: Task) => {
    setTasks(ts => ts.filter(t => t.id !== task.id));
    const res = await deleteTaskAction(professionalId, task.id);
    if (!res.success) setTasks(initialTasks); else router.refresh();
  };

  const removeAppt = async (apptId: string) => {
    if (!confirm('Tem certeza que deseja excluir este agendamento?')) return;
    const res = await deleteAppointmentAction(apptId, professionalId);
    if (res.success) router.refresh();
    else alert('Erro ao excluir agendamento.');
  };

  const editAppt = async (apptId: string, patch: { date?: string; startTime?: string; endTime?: string; serviceId?: string; serviceIds?: string[]; notes?: string; status?: AppointmentStatus; paymentMethod?: string }) => {
    const res = await updateAppointmentAction(apptId, professionalId, patch);
    if (res.success) {
      if (res.appointment) {
        setAppts(list => list.map(x => x.id === apptId ? { ...x, ...res.appointment } : x));
      }
      success('Agendamento atualizado!', 'As alterações foram salvas com sucesso.');
      router.refresh();
      return true;
    } else {
      error('Erro ao atualizar', res.error || 'Não foi possível salvar as alterações.');
      return false;
    }
  };

  // Move um agendamento (arrastado na grade) para nova data/horário, mantendo a
  // duração. Atualiza na hora (otimista) e persiste; reverte se o servidor recusar.
  const moveAppt = async (apptId: string, dateIso: string, startMin: number) => {
    const a = appts.find(x => x.id === apptId);
    if (!a) return;
    const oldDate = a.date;
    const oldStartTime = a.start_time;
    const oldEndTime = a.end_time;
    const startMM = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
    const dur = Math.max(startMM(a.end_time) - startMM(a.start_time), SNAP);
    const startTime = hhmmss(startMin);
    const endTime = hhmmss(startMin + dur);
    if (a.date === dateIso && a.start_time.startsWith(startTime.slice(0, 5))) return; // sem mudança
    // Recepção: remarcou → "cliente confirmou" e "chegou" eram do horário antigo (o servidor também limpa).
    setAppts(list => list.map(x => x.id === apptId ? { ...x, date: dateIso, start_time: startTime, end_time: endTime, client_confirmed_at: null, arrived_at: null } : x));
    const res = await updateAppointmentAction(apptId, professionalId, { date: dateIso, startTime, endTime });
    if (!res.success) { 
      setAppts(appointments); 
      error('Atenção', 'Não foi possível mover o agendamento.'); 
    } else {
      success('Horário alterado', 'O agendamento foi movido na sua agenda.', {
        actionLabel: 'Desfazer',
        onAction: async () => {
          const undoRes = await updateAppointmentAction(apptId, professionalId, { date: oldDate, startTime: oldStartTime, endTime: oldEndTime });
          if (undoRes.success) {
            setAppts(list => list.map(x => x.id === apptId ? { ...x, date: oldDate, start_time: oldStartTime, end_time: oldEndTime } : x));
            success('Desfeito', 'O agendamento voltou ao horário original.');
            router.refresh();
          } else {
            error('Erro', 'Não foi possível reverter o agendamento.');
          }
        }
      });
      router.refresh();
    }
  };

  const goToday = () => setCursor(view === 'day' || view === 'week' ? today : startOfMonth(today));
  const step = (dir: 1 | -1) => {
    if (view === 'year') setCursor(new Date(cursor.getFullYear() + dir, 0, 1));
    else if (view === 'month') setCursor(addMonths(cursor, dir));
    else if (view === 'day') setCursor(addDays(cursor, dir));
    else setCursor(addDays(cursor, dir * 7));
  };

  const title = useMemo(() => {
    if (view === 'year') return `${cursor.getFullYear()}`;
    if (view === 'month') return `${MONTHS[cursor.getMonth()]} de ${cursor.getFullYear()}`;
    if (view === 'day') return `${WEEKDAYS_SHORT[cursor.getDay()]}, ${cursor.getDate()} de ${MONTHS[cursor.getMonth()]}`;
    const ws = startOfWeek(cursor); const we = addDays(ws, 6);
    return ws.getMonth() === we.getMonth()
      ? `${ws.getDate()}–${we.getDate()} de ${MONTHS[ws.getMonth()]} ${ws.getFullYear()}`
      : `${ws.getDate()} ${MONTHS[ws.getMonth()].slice(0, 3)} – ${we.getDate()} ${MONTHS[we.getMonth()].slice(0, 3)} ${we.getFullYear()}`;
  }, [view, cursor]);

  /** Quantos agendamentos o período visível contém — alimenta a trilha mono
   *  do header. É a resposta a "quantos hoje/nesta semana" sem contar na mão. */
  const periodCount = useMemo(() => {
    const inRange = (d: Date) => {
      if (view === 'day') return isoOf(d) === isoOf(cursor);
      if (view === 'week') {
        const ws = startOfWeek(cursor);
        return d >= ws && d <= addDays(ws, 6);
      }
      if (view === 'month') return d.getMonth() === cursor.getMonth() && d.getFullYear() === cursor.getFullYear();
      return d.getFullYear() === cursor.getFullYear();
    };
    let n = 0;
    for (const iso in apptByDate) {
      const [y, mo, dd] = iso.split('-').map(Number);
      if (inRange(new Date(y, mo - 1, dd))) n += activeOf(apptByDate[iso]).length;
    }
    return n;
  }, [apptByDate, view, cursor, activeOf]);

  const dropProps = (iso: string) => ({
    onDragOver: (e: React.DragEvent) => { if (e.dataTransfer.types.includes(TASK_DND)) { e.preventDefault(); setDragOverISO(iso); } },
    onDragLeave: () => setDragOverISO(o => (o === iso ? null : o)),
    onDrop: (e: React.DragEvent) => { e.preventDefault(); const id = e.dataTransfer.getData(TASK_DND); setDragOverISO(null); if (id) moveTask(id, iso); },
  });

  // Vai para um dia específico (a partir do mini-calendário): abre a visão diária.
  const pickDay = (day: Date) => { setCursor(day); setView('day'); setMiniCursor(startOfMonth(day)); setSidebarOpen(false); };
  const jumpToday = () => { goToday(); setMiniCursor(startOfMonth(today)); };

  const pickMobileDay = (d: Date) => {
    setCursor(d); setView('day'); setMonthOpen(false); setMobileMonth(startOfMonth(d));
  };
  const onTouchStart = (e: React.TouchEvent) => {
    const t = e.touches[0]; touchStart.current = { x: t.clientX, y: t.clientY };
  };
  const onTouchEnd = (e: React.TouchEvent) => {
    const st = touchStart.current; touchStart.current = null; if (!st) return;
    const t = e.changedTouches[0]; const dx = t.clientX - st.x; const dy = t.clientY - st.y;
    // Só um deslize claramente horizontal vira troca de dia; rolar continua rolando.
    if (Math.abs(dx) > 56 && Math.abs(dx) > Math.abs(dy) * 1.5) pickMobileDay(addDays(cursor, dx < 0 ? 1 : -1));
  };

  // Painel de filtros (reutilizado no desktop e no drawer mobile).
  const sidebar = (
    <AgendaSidebar
      miniCursor={miniCursor}
      onStepMonth={(dir) => setMiniCursor(addMonths(miniCursor, dir))}
      today={today}
      selectedISO={isoOf(cursor)}
      apptByDate={apptByDate}
      onPickDay={pickDay}
      filterStatus={filterStatus} setFilterStatus={setFilterStatus}
      filterClient={filterClient} setFilterClient={setFilterClient}
      filterService={filterService} setFilterService={setFilterService}
      clients={clients} services={services}
      hasFilters={hasFilters} onClearFilters={clearFilters}
      showWeekends={showWeekends} setShowWeekends={setShowWeekends}
      showHolidays={showHolidays} setShowHolidays={setShowHolidays}
      showTasks={showTasks} setShowTasks={setShowTasks}
    />
  );

  const fabActions = [
    { label: 'Novo agendamento', icon: CalendarPlus, onClick: () => setQuickBook({ date: isoOf(view === 'day' ? cursor : today) }) },
    { label: 'Novo bloqueio de horário', icon: Lock, onClick: () => router.push('/dashboard/blocks') },
    { label: 'Vender produto', icon: ShoppingBag, onClick: () => router.push('/dashboard/products?vender=1') },
    { label: 'Abrir um dia extra', icon: CalendarClock, onClick: () => router.push(`/dashboard/availability?abrir=${isoOf(view === 'day' ? cursor : today)}`) },
    { label: 'Nova tarefa / lembrete', icon: NotebookPen, onClick: () => setSelectedISO(isoOf(view === 'day' ? cursor : today)) },
  ];

  return (
    <div className="select-none">
      <div className="flex gap-6 items-start">
        {/* Painel lateral (desktop) */}
        <div className="hidden lg:block w-60 shrink-0 sticky top-24">{sidebar}</div>

        {/* Coluna principal */}
        <div className="flex-1 min-w-0 space-y-4">
          <div className="hidden lg:block space-y-4">
          {/* Topbar. O título ganhou a trilha mono de contexto acima e os
              quatro botões de visão viraram um segmented retangular — antes
              eram pílulas com uma cápsula deslizando entre elas. */}
          <div className="flex items-end justify-between gap-3 flex-wrap">
            <div className="min-w-0">
              <MonoTrail
                items={[
                  'Agenda',
                  VIEW_LABEL[view],
                  `${periodCount} agendamento${periodCount === 1 ? '' : 's'}`,
                ]}
                className="mb-1"
              />
              <h2 className="text-h2 text-heading capitalize truncate">{title}</h2>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setSidebarOpen(true)}
                className="lg:hidden"
                leadingIcon={<SlidersHorizontal className="h-4 w-4" />}
              >
                Filtros
                {hasFilters && <span className="status-dot text-[color:var(--color-signal)]" aria-label="filtros ativos" />}
              </Button>

              {/* Contador de período: setas encostadas no "Hoje", numa moldura
                  só — o mesmo controle do financeiro. */}
              <div className="segmented">
                <button onClick={() => step(-1)} aria-label="Período anterior">
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <button onClick={jumpToday}>Hoje</button>
                <button onClick={() => step(1)} aria-label="Próximo período">
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>

              <Segmented
                ariaLabel="Visão da agenda"
                value={view}
                onChange={(k) => { if ((k === 'day' || k === 'week') && view !== k) setCursor(today); setView(k); }}
                items={[
                  { key: 'day', label: 'Dia' },
                  { key: 'week', label: 'Semana' },
                  { key: 'month', label: 'Mês' },
                  { key: 'year', label: 'Ano' },
                ]}
              />
            </div>
          </div>

          {/* Legenda — as cores saem de STATUS_META, a mesma fonte que pinta os
              blocos na grade. Enquanto eram hex escritos à mão aqui, a legenda
              podia mentir sobre o que estava desenhado ao lado. */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            {(['confirmed', 'pending', 'completed', 'no_show'] as const).map((st) => {
              const m = statusMeta(st);
              return <StatusLabel key={st} tone={m.tone}>{m.label}</StatusLabel>;
            })}
            {arrivalOn && <StatusLabel tone="signal">Chegou</StatusLabel>}
            {/* "Livre" entra na legenda porque o tracejado agora SIGNIFICA algo
                na grade — e um código só é código quando está explicado. */}
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 border-t border-dashed border-line-strong" aria-hidden />
              <span className="mono-micro text-n-600">Bloqueado</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-px bg-[color:var(--color-signal)]" aria-hidden />
              <span className="mono-micro text-n-600">Agora</span>
            </span>
            {showTasks && (
              <span className="inline-flex items-center gap-1.5">
                <NotebookPen className="h-3.5 w-3.5 text-wine-700" aria-hidden />
                <span className="mono-micro text-n-600">Tarefa</span>
              </span>
            )}
            {showHolidays && (
              <span className="inline-flex items-center gap-1.5">
                <PartyPopper className="h-3.5 w-3.5 text-wine-700" aria-hidden />
                <span className="mono-micro text-n-600">Feriado</span>
              </span>
            )}
          </div>
          </div>

          {/* CELULAR: mês + tira da semana (ou painel do mês), como um app de calendário. */}
          <MobileAgendaChrome
            cursor={cursor}
            today={today}
            monthOpen={monthOpen}
            onToggleMonth={() => { setMobileMonth(startOfMonth(cursor)); setMonthOpen((o) => !o); }}
            mobileMonth={mobileMonth}
            onStepMonth={(dir) => setMobileMonth(addMonths(mobileMonth, dir))}
            countOf={(iso) => activeOf(apptByDate[iso]).length}
            holidayMap={visibleHolidayMap}
            hasFilters={hasFilters}
            onOpenFilters={() => setSidebarOpen(true)}
            onPickDay={pickMobileDay}
            onToday={() => pickMobileDay(today)}
          />

          {view === 'day' && (
            <div onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
            <DayView cursor={cursor} today={today} apptByDate={apptByDate} taskByDate={taskByDate} holidayMap={visibleHolidayMap} blockByDate={blockByDate} lunchByWeekday={lunchByWeekday} workByWeekday={workByWeekday} extraByDate={extraByDate} activeOf={activeOf} onSelectDay={setSelectedISO} onQuickBook={(date: string, time?: string) => setQuickBook({ date, time })} onMoveAppt={moveAppt} placeOfDay={placeOfDay} metaOf={metaOf} />
            </div>
          )}
          {view === 'month' && (
            <MonthView cursor={cursor} today={today} apptByDate={apptByDate} taskByDate={taskByDate} holidayMap={visibleHolidayMap} blockByDate={blockByDate} activeOf={activeOf} onSelectDay={setSelectedISO} dropProps={dropProps} dragOverISO={dragOverISO} metaOf={metaOf} />
          )}
          {view === 'week' && (
            <WeekView cursor={cursor} today={today} apptByDate={apptByDate} taskByDate={taskByDate} holidayMap={visibleHolidayMap} blockByDate={blockByDate} lunchByWeekday={lunchByWeekday} workByWeekday={workByWeekday} extraByDate={extraByDate} activeOf={activeOf} onSelectDay={setSelectedISO} onQuickBook={(date: string, time?: string) => setQuickBook({ date, time })} onMoveAppt={moveAppt} showWeekends={showWeekends} placeOfDay={placeOfDay} metaOf={metaOf} />
          )}
          {view === 'year' && (
            <YearView cursor={cursor} today={today} apptByDate={apptByDate} taskByDate={taskByDate} holidayMap={visibleHolidayMap} activeOf={activeOf} onPickMonth={(m: number) => { setCursor(new Date(cursor.getFullYear(), m, 1)); setView('month'); }} />
          )}
        </div>
      </div>

      {/* Drawer de filtros (mobile) */}
      {sidebarOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex" role="dialog" aria-modal="true" aria-label="Filtros e opções">
          <div className="sheet-backdrop absolute inset-0" onClick={() => setSidebarOpen(false)} />
          <aside className="relative w-[88%] max-w-xs h-full bg-bg overflow-y-auto scroll-touch p-4 shadow-lg animate-slide-right">
            <div className="flex items-center justify-between mb-4">
              <p className="text-h3 text-heading">Filtros e opções</p>
              <Button variant="ghost" size="sm" iconOnly aria-label="Fechar filtros" onClick={() => setSidebarOpen(false)} leadingIcon={<X className="h-5 w-5" />} />
            </div>
            {sidebar}
          </aside>
        </div>
      )}

      {/* Botão flutuante (+) padrão com ações rápidas */}
      <QuickAddFab actions={fabActions} label="Novo" />

      {selectedISO && (
        <DayDetail
          iso={selectedISO}
          appts={apptByDate[selectedISO] || []}
          tasks={taskByDate[selectedISO] || []}
          holiday={holidayMap[selectedISO]}
          blocks={blockByDate[selectedISO] || []}
          reminderTemplate={reminderTemplate}
          services={services}
          dayPlace={placeOfDay(selectedISO)}
          placeOfAppt={placeOfAppt}
          placeMsgOfAppt={placeMsgOfAppt}
          placeIdOn={placeIdOn}
          onClose={() => setSelectedISO(null)}
          onAddTask={addTask}
          onToggleTask={toggleT}
          onRemoveTask={removeT}
          onRemoveAppt={removeAppt}
          onEditAppt={editAppt}
          onFinishAppt={setFinishing}
          onQuickBook={(iso: string) => { setSelectedISO(null); setQuickBook({ date: iso }); }}
          metaOf={metaOf}
          reception={dayReception}
        />
      )}

      {/* Depois do painel do dia no DOM: abre por cima dele. */}
      <FinishAppointmentModal
        key={finishing?.id ?? 'fechada'}
        appointment={finishing}
        onClose={() => setFinishing(null)}
        professionalId={professionalId}
        services={services}
        products={products}
        origin="Agenda"
        onChanged={(id, patch) => setAppts(list => list.map(x => (x.id === id ? { ...x, ...patch } : x)))}
      />

      {quickBook && (
        <QuickAppointmentModal
          professionalId={professionalId}
          services={services}
          clients={clients}
          initialDate={quickBook.date}
          initialTime={quickBook.time}
          onClose={() => setQuickBook(null)}
          onCreated={() => { setQuickBook(null); router.refresh(); }}
        />
      )}
    </div>
  );
};

/* ---------------- PAINEL LATERAL (mini-calendário + filtros + opções) ---------------- */
const MINI_WEEKDAYS = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'];

/** Rótulo da visão na trilha mono do header. */
const VIEW_LABEL: Record<string, string> = { day: 'Dia', week: 'Semana', month: 'Mês', year: 'Ano' };

const Toggle: React.FC<{ checked: boolean; onChange: (v: boolean) => void; label: string }> = ({ checked, onChange, label }) => (
  <button
    type="button"
    onClick={() => onChange(!checked)}
    role="switch"
    aria-checked={checked}
    className="flex items-center gap-2.5 w-full text-left min-h-11 rounded-chip transition-ui focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-wine-700"
  >
    {/* Retangular, raio 4 — `rounded-full` sobrou para avatar e ponto de status. */}
    <span className={`relative h-5 w-9 rounded-badge border shrink-0 transition-ui ${checked ? 'bg-wine-700 border-wine-700' : 'bg-n-100 border-line'}`}>
      <span className={`absolute top-0.5 h-3.5 w-3.5 rounded-[3px] bg-n-0 transition-ui ${checked ? 'left-[1.125rem]' : 'left-0.5'}`} />
    </span>
    <span className="text-body-sm text-ink">{label}</span>
  </button>
);

/** Rótulo em mono acima do campo — o arquétipo 4 do design system. */
const SelectField: React.FC<{ label: string; value: string; onChange: (v: string) => void; children: React.ReactNode }> = ({ label, value, onChange, children }) => (
  <label className="block">
    <span className="mono-micro text-n-500 mb-1.5 block">{label}</span>
    <div className="relative">
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="field-input appearance-none pr-9 cursor-pointer"
      >
        {children}
      </select>
      <ChevronDown className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 text-n-500" aria-hidden />
    </div>
  </label>
);

interface AgendaSidebarProps {
  miniCursor: Date;
  onStepMonth: (dir: 1 | -1) => void;
  today: Date;
  selectedISO: string;
  apptByDate: Record<string, Appointment[]>;
  onPickDay: (d: Date) => void;
  filterStatus: 'all' | AppointmentStatus;
  setFilterStatus: (v: 'all' | AppointmentStatus) => void;
  filterClient: string;
  setFilterClient: (v: string) => void;
  filterService: string;
  setFilterService: (v: string) => void;
  clients: Client[];
  services: Service[];
  hasFilters: boolean;
  onClearFilters: () => void;
  showWeekends: boolean; setShowWeekends: (v: boolean) => void;
  showHolidays: boolean; setShowHolidays: (v: boolean) => void;
  showTasks: boolean; setShowTasks: (v: boolean) => void;
}

const AgendaSidebar: React.FC<AgendaSidebarProps> = ({
  miniCursor, onStepMonth, today, selectedISO, apptByDate, onPickDay,
  filterStatus, setFilterStatus, filterClient, setFilterClient, filterService, setFilterService,
  clients, services, hasFilters, onClearFilters,
  showWeekends, setShowWeekends, showHolidays, setShowHolidays, showTasks, setShowTasks,
}) => {
  const [advOpen, setAdvOpen] = useState(true);
  const gridStart = startOfWeek(startOfMonth(miniCursor));
  const days = Array.from({ length: 42 }, (_, i) => addDays(gridStart, i));
  const activeServices = services.filter(s => s.is_active);
  const namedClients = clients.filter(c => c.name);

  return (
    <div className="space-y-5">
      {/* Mini-calendário */}
      <div className="card p-4">
        <div className="flex items-center justify-between mb-2">
          <Button variant="ghost" size="sm" iconOnly aria-label="Mês anterior" onClick={() => onStepMonth(-1)} leadingIcon={<ChevronLeft className="h-4 w-4" />} />
          <p className="text-h3 text-heading">{MONTHS[miniCursor.getMonth()].slice(0, 3)} {miniCursor.getFullYear()}</p>
          <Button variant="ghost" size="sm" iconOnly aria-label="Próximo mês" onClick={() => onStepMonth(1)} leadingIcon={<ChevronRight className="h-4 w-4" />} />
        </div>
        <div className="grid grid-cols-7">
          {MINI_WEEKDAYS.map((w, i) => (
            <div key={i} className="mono-micro text-center py-1 text-n-400">{w}</div>
          ))}
          {days.map((d, i) => {
            const iso = isoOf(d);
            const inMonth = d.getMonth() === miniCursor.getMonth();
            const isToday = sameDay(d, today);
            const isSelected = iso === selectedISO;
            const has = (apptByDate[iso] || []).some(a => a.status !== 'cancelled');
            return (
              <button
                key={i}
                onClick={() => onPickDay(d)}
                aria-current={isToday ? 'date' : undefined}
                aria-label={`${d.getDate()} de ${MONTHS[d.getMonth()]}`}
                className="aspect-square flex items-center justify-center rounded-chip focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-wine-700"
              >
                <span className={`mono relative flex items-center justify-center h-7 w-7 text-micro rounded-badge transition-ui ${
                  isToday ? 'bg-wine-700 text-white font-semibold'
                  : isSelected ? 'bg-wine-50 text-wine-700 font-semibold'
                  : inMonth ? 'text-ink hover:bg-n-100' : 'text-n-400'}`}
                >
                  {d.getDate()}
                  {/* Ponto de "tem agendamento": 3px, e ele é o resumo do mês
                      inteiro — por isso fica no vinho da marca, não em signal,
                      que está reservado ao "agora". */}
                  {has && !isToday && <span className="absolute bottom-0 h-[3px] w-[3px] rounded-full bg-wine-700" aria-hidden />}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Filtros */}
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <p className="text-h3 text-heading">Filtros</p>
          <Button variant="ghost" size="sm" onClick={onClearFilters} disabled={!hasFilters}>Limpar</Button>
        </div>
        <SelectField label="Status" value={filterStatus} onChange={(v) => setFilterStatus(v as 'all' | AppointmentStatus)}>
          <option value="all">Todos</option>
          <option value="pending">Pendente</option>
          <option value="confirmed">Confirmado</option>
          <option value="completed">Finalizado</option>
          <option value="no_show">Falta</option>
          <option value="cancelled">Cancelado</option>
        </SelectField>
        <SelectField label="Cliente" value={filterClient} onChange={setFilterClient}>
          <option value="all">Todos</option>
          {namedClients.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
        </SelectField>
        <SelectField label="Serviço" value={filterService} onChange={setFilterService}>
          <option value="all">Todos</option>
          {activeServices.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
        </SelectField>
      </div>

      {/* Opções avançadas */}
      <div className="space-y-2.5">
        <button
          onClick={() => setAdvOpen(o => !o)}
          aria-expanded={advOpen}
          className="flex items-center gap-1.5 min-h-11 mono-micro text-wine-700 hover:text-wine-800 transition-ui rounded-chip focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-wine-700"
        >
          Opções avançadas
          <ChevronDown className={`h-4 w-4 transition-transform duration-[220ms] ease-out ${advOpen ? 'rotate-180' : ''}`} aria-hidden />
        </button>
        {advOpen && (
          <div className="space-y-2 pt-0.5">
            <Toggle checked={showWeekends} onChange={setShowWeekends} label="Mostrar finais de semana" />
            <Toggle checked={showTasks} onChange={setShowTasks} label="Mostrar tarefas e lembretes" />
            <Toggle checked={showHolidays} onChange={setShowHolidays} label="Mostrar feriados" />
          </div>
        )}
      </div>
    </div>
  );
};

/* ---- chip de tarefa (arrastável) ---- */
const TaskChip: React.FC<{ task: Task; onOpen?: () => void; compact?: boolean }> = ({ task, onOpen, compact }) => (
  <div
    draggable
    onDragStart={(e) => { e.dataTransfer.setData(TASK_DND, task.id); e.dataTransfer.effectAllowed = 'move'; }}
    onClick={(e) => { e.stopPropagation(); onOpen?.(); }}
    title={task.content}
    className={`group/task flex items-center gap-1 rounded-chip border px-1.5 py-0.5 cursor-grab active:cursor-grabbing bg-wine-50 border-wine-100 text-wine-700 ${task.done ? 'opacity-50 line-through' : ''}`}
  >
    <GripVertical className="h-4 w-4 shrink-0 opacity-40" aria-hidden />
    <span className={`truncate text-micro font-semibold ${compact ? 'max-w-full' : ''}`}>
      {task.due_time ? `${task.due_time.substring(0, 5)} ` : ''}{task.content}
    </span>
  </div>
);

/* ---------------- MÊS ---------------- */
const MonthView: React.FC<any> = ({ cursor, today, apptByDate, taskByDate, holidayMap, blockByDate, activeOf, onSelectDay, dropProps, dragOverISO, metaOf }) => {
  const gridStart = startOfWeek(startOfMonth(cursor));
  const days = Array.from({ length: 42 }, (_, i) => addDays(gridStart, i));
  return (
    <div className="card overflow-hidden">
      <div className="grid grid-cols-7 border-b border-line bg-n-25">
        {WEEKDAYS_SHORT.map((w) => (
          <div key={w} className="py-2.5 text-center overline text-n-500">{w}</div>
        ))}
      </div>
      <div className="grid grid-cols-7">
        {days.map((day, idx) => {
          const iso = isoOf(day);
          const inMonth = day.getMonth() === cursor.getMonth();
          const isToday = sameDay(day, today);
          const holiday = holidayMap[iso];
          const appts = activeOf(apptByDate[iso]);
          const dayTasks: Task[] = taskByDate[iso] || [];
          const hasBlock = (blockByDate[iso] || []).length > 0;
          const isSunday = day.getDay() === 0;
          const isDragOver = dragOverISO === iso;
          return (
            <div
              key={idx}
              onClick={() => onSelectDay(iso)}
              {...dropProps(iso)}
              className={`group relative min-h-[112px] text-left p-2 border-b border-r border-line transition-ui cursor-pointer ${!inMonth ? 'bg-n-25' : ''} ${(holiday || isSunday) && inMonth ? 'bg-wine-50/60' : ''} ${(idx + 1) % 7 === 0 ? 'border-r-0' : ''} ${isDragOver ? 'ring-2 ring-inset ring-wine-700 bg-wine-50' : 'hover:bg-n-50'}`}
            >
              <div className="flex items-center justify-between">
                <span className={`mono inline-flex items-center justify-center h-6 w-6 text-micro rounded-badge ${isToday ? 'bg-wine-700 text-white' : inMonth ? 'text-ink' : 'text-n-400'}`}>{day.getDate()}</span>
                {appts.length > 0 && <span className="mono-micro text-wine-700 border border-wine-200 bg-wine-50 rounded-badge px-1.5 py-0.5">{appts.length}</span>}
              </div>
              {holiday && <div className="mt-1 flex items-center gap-1 text-micro font-semibold text-wine-700 truncate"><PartyPopper className="h-4 w-4 shrink-0" aria-hidden /><span className="truncate">{holiday.name}</span></div>}
              {hasBlock && !holiday && <div className="mt-1 text-micro font-semibold text-n-500 truncate">Bloqueio</div>}
              <div className="mt-1 space-y-1">
                {appts.slice(0, 2).map((a: Appointment) => {
                  const m: StatusMeta = metaOf(a);
                  return (
                    <div key={a.id} className={`flex items-center gap-1 truncate rounded-badge border overflow-hidden ${m.block}`}>
                      <span className={`w-[3px] self-stretch shrink-0 ${m.bar}`} aria-hidden />
                      <span className="mono-micro truncate px-1 py-0.5">
                        {a.start_time.substring(0, 5)} {a.client_name.split(' ')[0]}
                      </span>
                    </div>
                  );
                })}
                {appts.length > 2 && <div className="text-micro font-semibold text-n-500 pl-1">+{appts.length - 2} agendamentos</div>}
                {dayTasks.slice(0, 2).map((t) => <TaskChip key={t.id} task={t} onOpen={() => onSelectDay(iso)} compact />)}
                {dayTasks.length > 2 && <div className="text-micro font-semibold text-wine-700 pl-1">+{dayTasks.length - 2} tarefas</div>}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

/* ---------------- DIA (timeline por hora, estilo Google Agenda) ---------------- */
const tmin = (t: string) => { const [h, m] = (t || '0:0').split(':').map(Number); return (h || 0) * 60 + (m || 0); };
const hhmmOf = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
const HOUR_H = 56;          // altura de 1 hora em px
const PXM = HOUR_H / 60;    // px por minuto

/* ---------------- EXPEDIENTE ---------------- */
// undefined = sem regras (não sombreia); null = dia fechado; senão minutos do dia.
type WorkHours = { start: number; end: number } | null;
type WorkMap = Record<number, WorkHours>;
type ExtraMap = Record<string, { work: WorkHours; lunch?: { start: string; end: string } }>;

// Faixas fora do expediente dentro da janela visível da timeline.
const offHourRanges = (work: WorkHours | undefined, from: number, to: number): [number, number][] => {
  if (work === undefined) return [];
  if (work === null) return [[from, to]];
  const out: [number, number][] = [];
  if (work.start > from) out.push([from, Math.min(work.start, to)]);
  if (work.end < to) out.push([Math.max(work.end, from), to]);
  return out.filter(([a, b]) => b > a);
};

const isOffHours = (work: WorkHours | undefined, s: number, e: number) =>
  work !== undefined && (work === null || s < work.start || e > work.end);

// Tom mais escuro atrás da grade: a profissional bate o olho e sabe onde o
// salão está fechado. Fica atrás de tudo e não bloqueia o clique — encaixar
// fora do horário continua permitido, só fica evidente.
const OffHoursBands: React.FC<{ ranges: [number, number][]; yOf: (m: number) => number }> = ({ ranges, yOf }) => (
  <>
    {ranges.map(([a, b]) => (
      <div
        key={a}
        className="absolute left-0 right-0 pointer-events-none"
        style={{ top: yOf(a), height: (b - a) * PXM, background: 'var(--color-offhours)' }}
        aria-hidden
      />
    ))}
  </>
);

const DayView: React.FC<any> = ({ cursor, today, apptByDate, taskByDate, holidayMap, blockByDate, lunchByWeekday, workByWeekday, extraByDate, activeOf, onSelectDay, onQuickBook, onMoveAppt, placeOfDay, metaOf }) => {
  const iso = isoOf(cursor);
  const isToday = sameDay(cursor, today);
  const holiday = holidayMap[iso];
  const appts: Appointment[] = activeOf(apptByDate[iso]).slice().sort((a: Appointment, b: Appointment) => a.start_time.localeCompare(b.start_time));
  const dayTasks: Task[] = taskByDate[iso] || [];
  const blocks: TimeBlock[] = blockByDate[iso] || [];
  const fullDayBlock = blocks.find(b => b.block_type === 'full_day');
  const timedBlocks = blocks.filter(b => b.block_type === 'custom_time' && b.start_time && b.end_time);

  // Horário de almoço deste dia da semana (se configurado na aba Disponibilidade).
  // Com dia extra nesta data, vale o horário dele.
  const extra: ExtraMap[string] | undefined = (extraByDate || {})[iso];
  const lunch: { start: string; end: string } | undefined = extra ? extra.lunch : (lunchByWeekday || {})[cursor.getDay()];
  const work: WorkHours | undefined = extra ? extra.work : (workByWeekday || {})[cursor.getDay()];

  // Separa tarefas com e sem horário
  const untimedTasks = dayTasks.filter(t => !t.due_time);
  const timedTasks = dayTasks.filter(t => !!t.due_time);

  // Faixa de horas: 7h–21h por padrão, expandida para caber tudo do dia.
  const startsEnds = [
    ...appts.flatMap(a => [tmin(a.start_time), tmin(a.end_time)]),
    ...timedBlocks.flatMap(b => [tmin(b.start_time!), tmin(b.end_time!)]),
    ...timedTasks.map(t => tmin(t.due_time!)),
    ...(lunch ? [tmin(lunch.start), tmin(lunch.end)] : []),
    ...(work ? [work.start, work.end] : []),
  ];
  let startHour = 7, endHour = 21;
  if (startsEnds.length) {
    startHour = Math.min(startHour, Math.floor(Math.min(...startsEnds) / 60));
    endHour = Math.max(endHour, Math.ceil(Math.max(...startsEnds) / 60));
  }
  const rangeStartMin = startHour * 60;
  const hours = endHour - startHour;
  const totalH = hours * HOUR_H;
  const yOf = (min: number) => (min - rangeStartMin) * PXM; // px a partir do topo da coluna

  // Distribui agendamentos sobrepostos em colunas (lanes), em % puro da coluna de eventos.
  const laneEnds: number[] = [];
  const placed = appts.map(a => {
    const s = tmin(a.start_time), e = Math.max(tmin(a.end_time), s + 15);
    let lane = laneEnds.findIndex(end => end <= s);
    if (lane === -1) { lane = laneEnds.length; laneEnds.push(e); } else { laneEnds[lane] = e; }
    return { a, s, e, lane };
  });
  const laneCount = Math.max(1, laneEnds.length);

  const nowMin = isToday ? (today.getHours() * 60 + today.getMinutes()) : -1;
  const nowInRange = nowMin >= rangeStartMin && nowMin <= endHour * 60;

  // Rola para perto do horário atual (ou do primeiro agendamento) ao abrir o dia.
  const scrollRef = useRef<HTMLDivElement>(null);
  const scrolledOnce = useRef(false);
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const targetMin = nowInRange ? nowMin : (appts.length ? tmin(appts[0].start_time) : 8 * 60);
    const y = Math.max(0, yOf(targetMin) - 80);
    if (el.scrollHeight > el.clientHeight + 4) {
      el.scrollTop = y;
    } else if (!scrolledOnce.current && window.matchMedia('(max-width: 1023px)').matches) {
      // Celular: a grade rola com a página. Leva a página até o horário uma
      // vez, ao abrir — ao trocar de dia a posição fica onde estava.
      window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY + y - 150 });
    }
    scrolledOnce.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [iso]);

  // Estado de interação na timeline (hover para "clique p/ encaixar" + arraste).
  const [hoverMin, setHoverMin] = useState<number | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);

  // Converte uma posição Y (relativa ao topo da coluna) em minutos, com snap.
  const minFromY = (clientY: number, rectTop: number, snap = SNAP) => {
    const min = rangeStartMin + Math.round(((clientY - rectTop) / PXM) / snap) * snap;
    return Math.max(rangeStartMin, Math.min(min, endHour * 60 - snap));
  };
  const bookAtY = (clientY: number, rectTop: number) => {
    const min = minFromY(clientY, rectTop);
    onQuickBook(iso, `${pad(Math.floor(min / 60))}:${pad(min % 60)}`);
  };

  return (
    <div className="agenda-day card p-0 overflow-hidden">
      {/* Cabeçalho do dia (no celular a tira da semana já diz o dia) */}
      <div className={`hidden lg:flex items-center justify-between gap-3 px-5 py-4 border-b border-line ${isToday ? 'bg-wine-50/60' : 'bg-surface'}`}>
        <div className="flex items-center gap-3">
          <span className={`num inline-flex items-center justify-center h-10 w-10 rounded-control text-label font-semibold ${isToday ? 'bg-wine-700 text-white' : 'text-heading bg-n-100'}`}>{cursor.getDate()}</span>
          <div>
            <p className="text-label font-semibold text-heading capitalize">{WEEKDAYS_SHORT[cursor.getDay()]}{isToday ? ' · Hoje' : ''}</p>
            {placeOfDay?.(iso) && (
              <p className="flex items-center gap-1 text-caption font-semibold text-wine-700"><MapPin className="h-3.5 w-3.5" aria-hidden />{placeOfDay(iso)}</p>
            )}
            <p className="num text-caption text-n-500">{appts.length} {appts.length === 1 ? 'agendamento' : 'agendamentos'}</p>
          </div>
        </div>
        {holiday && (
          <span className="inline-flex items-center gap-1.5 mono-micro text-wine-700 bg-wine-50 border border-wine-200 px-2 py-1 rounded-badge">
            <PartyPopper className="h-4 w-4" aria-hidden /> {holiday.name}
          </span>
        )}
      </div>

      {/* Tarefas sem horário */}
      {untimedTasks.length > 0 && (
        <div className="px-5 py-3 border-b border-line space-y-1.5 bg-n-25">
          {untimedTasks.map((t) => <TaskChip key={t.id} task={t} onOpen={() => onSelectDay(iso)} />)}
        </div>
      )}

      {extra?.work && !fullDayBlock && (
        <div className="mx-5 my-4 flex items-center gap-2 text-body-sm text-ink bg-wine-50 rounded-chip px-3 py-2.5">
          <CalendarPlus className="h-5 w-5 shrink-0 text-wine-700" aria-hidden />
          <span>
            <strong className="font-semibold text-heading">Dia extra</strong> — agenda aberta só nesta data, das {hhmmOf(extra.work.start)} às {hhmmOf(extra.work.end)}.
          </span>
        </div>
      )}

      {fullDayBlock && (
        <div className="mx-5 my-4 flex items-center gap-2 text-body-sm text-danger border border-line rounded-chip px-3 py-2.5">
          <Clock className="h-5 w-5 shrink-0" aria-hidden /> Dia bloqueado{fullDayBlock.reason ? ` — ${fullDayBlock.reason}` : ' (dia inteiro)'}
        </div>
      )}

      {/* Timeline rolável: régua de horas (esquerda) + coluna de eventos (direita) */}
      {!fullDayBlock && (
        <div ref={scrollRef} className="agenda-day__scroll overflow-y-auto" style={{ maxHeight: '68vh' }}>
          <div className="flex" style={{ height: totalH }}>
            {/* Régua de horas (rótulos de 30 em 30 min) */}
            <div className="relative w-16 lg:w-14 shrink-0 select-none">
              {/* Só a HORA CHEIA ganha rótulo. Antes a calha imprimia 08:00,
                  08:30, 09:00, 09:30… — o dobro de números, todos parecidos, e
                  o olho perdia a contagem das horas. A meia hora continua
                  marcada, mas por um TICK de 3px, não por texto. */}
              {Array.from({ length: hours * 2 + 1 }, (_, i) => {
                const min = rangeStartMin + i * 30;
                const isHour = min % 60 === 0;
                return (
                  <React.Fragment key={i}>
                    {isHour && (
                      <div
                        className="mono-micro absolute right-3 -translate-y-1/2 text-n-500"
                        style={{ top: yOf(min) }}
                      >
                        {pad(Math.floor(min / 60))}:{pad(min % 60)}
                      </div>
                    )}
                    {/* tick: 6px na hora cheia, 3px na meia */}
                    <div
                      className="absolute right-0 h-px bg-[color:var(--color-tick)] pointer-events-none"
                      style={{ top: yOf(min), width: isHour ? 6 : 3, opacity: isHour ? 1 : 0.7 }}
                    />
                  </React.Fragment>
                );
              })}
            </div>

            {/* Coluna de eventos */}
            <div
              className={`relative flex-1 border-l border-n-200 transition-colors ${isDragOver ? 'bg-wine-50/60' : ''}`}
              onDragOver={(e) => { if (e.dataTransfer.types.includes(APPT_DND)) { e.preventDefault(); setIsDragOver(true); } }}
              onDragLeave={() => setIsDragOver(false)}
              onDrop={(e) => {
                e.preventDefault(); setIsDragOver(false);
                const raw = e.dataTransfer.getData(APPT_DND); if (!raw) return;
                const { id, offY } = JSON.parse(raw);
                onMoveAppt?.(id, iso, minFromY(e.clientY - offY, e.currentTarget.getBoundingClientRect().top));
              }}
            >
              <OffHoursBands ranges={offHourRanges(work, rangeStartMin, endHour * 60)} yOf={yOf} />

              {/* Camada de clique (encaixa no horário tocado) */}
              <button
                type="button"
                aria-label="Encaixar cliente neste horário"
                onClick={(e) => bookAtY(e.clientY, e.currentTarget.getBoundingClientRect().top)}
                onMouseMove={(e) => setHoverMin(minFromY(e.clientY, e.currentTarget.getBoundingClientRect().top))}
                onMouseLeave={() => setHoverMin(null)}
                className="absolute inset-0 w-full cursor-pointer"
              />

              {/* Ghost de "clique p/ encaixar" no horário sob o cursor */}
              {hoverMin !== null && (
                <div className="absolute left-1 right-1 z-[5] rounded-chip border border-dashed border-wine-400 bg-wine-50 flex items-center px-2 pointer-events-none" style={{ top: yOf(hoverMin), height: SNAP * PXM }}>
                  <span className="num inline-flex items-center gap-1 text-micro font-semibold text-wine-700"><Plus className="h-4 w-4" aria-hidden /> Encaixar às {pad(Math.floor(hoverMin / 60))}:{pad(hoverMin % 60)}</span>
                </div>
              )}

              {/* A meia hora PERDEU a linha tracejada que atravessava a grade.
                  Dois motivos: ela tinha o mesmo peso da hora cheia e anulava
                  a hierarquia da régua; e gastava como decoração o tracejado
                  que no sistema novo significa "vazio/previsto" — o mesmo
                  traço do bloqueio logo abaixo. A meia hora agora é marcada
                  pelo tick de 3px na calha, e só. */}
              {Array.from({ length: hours }, (_, i) => {
                const h = startHour + i;
                return (
                  <div
                    key={h}
                    className="absolute left-0 right-0 h-px pointer-events-none"
                    style={{ top: yOf(h * 60), background: 'var(--color-grid)' }}
                  />
                );
              })}
              <div className="absolute left-0 right-0 border-t border-line pointer-events-none" style={{ top: yOf(endHour * 60) }} />

              {/* Horário de almoço (cinza claro) — sempre visível, atrás dos agendamentos */}
              {lunch && (
                <div
                  className="absolute left-1 right-1 rounded-chip bg-n-100 border border-line px-2 py-0.5 overflow-hidden pointer-events-none"
                  style={{ top: yOf(tmin(lunch.start)), height: Math.max((tmin(lunch.end) - tmin(lunch.start)) * PXM, 16) }}
                >
                  <p className="num flex items-center gap-1 text-micro font-semibold text-n-500 truncate">
                    <UtensilsCrossed className="h-4 w-4 shrink-0" aria-hidden /> Almoço · {lunch.start.substring(0, 5)}–{lunch.end.substring(0, 5)}
                  </p>
                </div>
              )}

              {/* Bloqueios de horário */}
              {timedBlocks.map((b, i) => (
                <div key={`b${i}`} className="absolute rounded-badge bg-n-25 line-dashed left-1 right-1 px-2 py-0.5 overflow-hidden pointer-events-none"
                  style={{ top: yOf(tmin(b.start_time!)), height: Math.max((tmin(b.end_time!) - tmin(b.start_time!)) * PXM, 16) }}>
                  <p className="num flex items-center gap-1 text-micro font-semibold text-n-600 truncate">
                    <Lock className="h-4 w-4 shrink-0" aria-hidden /> {b.reason || 'Bloqueado'} · {b.start_time!.substring(0, 5)}–{b.end_time!.substring(0, 5)}
                  </p>
                </div>
              ))}

              {/* Linha do "agora" — o único --signal da tela.
                  Era `--danger` com 2px e uma bolinha de 10px: vermelho de erro
                  atravessando a agenda inteira, competindo com o selo de
                  "cancelado" pelo mesmo vermelho. Agora é 1px em --signal, com
                  o ponto de 6px e o HORÁRIO em mono na ponta — quem olha de
                  longe sabe que horas são sem procurar a calha. */}
              {nowInRange && (
                <div className="absolute left-0 right-0 z-20 pointer-events-none" style={{ top: yOf(nowMin) }}>
                  <div className="now-line" />
                  <span className="mono-micro absolute right-0 -top-2 bg-surface pl-1 text-[color:var(--color-signal-ink)]">
                    {pad(Math.floor(nowMin / 60))}:{pad(nowMin % 60)}
                  </span>
                </div>
              )}

              {/* Agendamentos */}
              {placed.map(({ a, s, e, lane }) => {
                const m: StatusMeta = metaOf(a);
                const widthPct = 100 / laneCount;
                const height = Math.max((e - s) * PXM, 22);
                const off = isOffHours(work, s, e);
                return (
                  <button
                    key={a.id}
                    draggable
                    onDragStart={(e) => apptDragStart(e, a.id)}
                    onClick={() => onSelectDay(iso)}
                    title={off ? 'Fora do expediente · arraste para reagendar · clique para ver' : 'Arraste para reagendar · clique para ver'}
                    data-status={a.status}
                    className={`appt-block group absolute z-10 text-left rounded-badge border overflow-hidden cursor-grab active:cursor-grabbing transition-transform active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-wine-700 flex ${m.block}`}
                    style={{
                      top: yOf(s) + 1,
                      height: height - 2,
                      left: `calc(${lane * widthPct}% + 4px)`,
                      width: `calc(${widthPct}% - 8px)`,
                    }}
                  >
                    {/* A cor do status mora NESTA barra de 3px. O bloco em si é
                        neutro — com um fundo pastel por status, um dia cheio
                        virava mosaico e nada se destacava. */}
                    <span className={`max-lg:hidden w-[3px] shrink-0 ${m.bar}`} aria-hidden />
                    {/* Abaixo de 40px (um atendimento de 30min ocupa ~28px) o
                        bloco COLAPSA para uma linha: nome à esquerda, horário à
                        direita. Empilhado, a segunda linha era cortada no meio
                        e o que sumia era justamente o nome da cliente. */}
                    {height < 40 ? (
                      <span className="min-w-0 flex-1 px-2 flex items-center gap-2">
                        <span className="text-micro font-semibold truncate leading-tight">{a.client_name}</span>
                        {off && <Moon className="h-3.5 w-3.5 shrink-0 text-warning" aria-label="Fora do expediente" />}
                        <span className="mono-micro text-n-500 ml-auto shrink-0">{a.start_time.substring(0, 5)}</span>
                      </span>
                    ) : (
                      <span className="min-w-0 flex-1 px-2 py-1">
                        <GripVertical className="absolute right-0.5 top-0.5 h-4 w-4 opacity-0 group-hover:opacity-40 transition-opacity" aria-hidden />
                        <span className="mono-micro text-n-500 flex items-center gap-1.5 leading-tight">
                          {a.start_time.substring(0, 5)}–{a.end_time.substring(0, 5)}
                          {off && <span className="inline-flex items-center gap-0.5 font-sans font-semibold text-warning"><Moon className="h-3.5 w-3.5" aria-hidden /> Fora do expediente</span>}
                        </span>
                        <span className="text-caption font-semibold truncate leading-tight block">{a.client_name}</span>
                        {height > 60 && <span className="mono-micro text-n-500 truncate block">{a.service?.name}{a.service_ids && a.service_ids.length > 1 ? ` +${a.service_ids.length - 1}` : ''}</span>}
                      </span>
                    )}
                  </button>
                );
              })}

              {/* Tarefas com horário — posicionadas na timeline */}
              {timedTasks.map((t) => {
                const taskMin = tmin(t.due_time!);
                return (
                  <div
                    key={`task-${t.id}`}
                    onClick={(e) => { e.stopPropagation(); onSelectDay(iso); }}
                    className={`absolute z-10 left-1 right-1 flex items-center gap-1.5 rounded-chip border px-2 py-1 cursor-pointer shadow-xs bg-wine-50 border-wine-100 text-wine-700 ${t.done ? 'opacity-50 line-through' : ''}`}
                    style={{
                      top: yOf(taskMin),
                      height: Math.max(HOUR_H * 0.4, 22),
                    }}
                  >
                    <NotebookPen className="h-4 w-4 shrink-0" aria-hidden />
                    <span className="num text-micro font-semibold shrink-0">{t.due_time!.substring(0, 5)}</span>
                    <span className="text-caption font-semibold truncate">{t.content}</span>
                  </div>
                );
              })}
            </div>
          </div>

          {appts.length === 0 && timedBlocks.length === 0 && timedTasks.length === 0 && (
            <div className="border-t border-line">
              <EmptyState
                title="Dia livre"
                description="Nenhum agendamento, bloqueio ou tarefa aqui. Toque em qualquer horário da grade para encaixar uma cliente."
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
};

/* ---------------- CELULAR: cabeçalho de app de calendário ---------------- */
const WEEKDAY_INITIALS = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'];

/** Um dia da tira/painel: número num disco, ponto embaixo se há agendamento.
 *  Escopo de módulo (ver NavItem em Sidebar): dentro do componente seria
 *  um tipo novo a cada render. */
const MobileDayCell: React.FC<{
  d: Date; selected: boolean; isToday: boolean; dim?: boolean; count: number; holiday?: boolean;
  onPick: (d: Date) => void;
}> = ({ d, selected, isToday, dim, count, holiday, onPick }) => (
  <button
    type="button"
    onClick={() => onPick(d)}
    aria-label={`${d.getDate()} de ${MONTHS[d.getMonth()]}${count ? `, ${count} agendamento${count === 1 ? '' : 's'}` : ''}`}
    aria-pressed={selected}
    className="flex flex-col items-center gap-0.5 py-1 tap focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-wine-700 rounded-chip"
  >
    <span className={`num inline-flex h-9 w-9 items-center justify-center rounded-full text-body-sm font-semibold transition-ui ${
      selected ? 'bg-wine-700 text-white' : isToday ? 'text-wine-700 ring-1 ring-wine-300' : dim ? 'text-n-300' : holiday ? 'text-wine-600' : 'text-heading'
    }`}>{d.getDate()}</span>
    <span className={`h-1 w-1 rounded-full ${count > 0 ? (dim ? 'bg-n-300' : 'bg-wine-500') : 'bg-transparent'}`} aria-hidden />
  </button>
);

const MobileAgendaChrome: React.FC<{
  cursor: Date; today: Date;
  monthOpen: boolean; onToggleMonth: () => void;
  mobileMonth: Date; onStepMonth: (dir: 1 | -1) => void;
  countOf: (iso: string) => number;
  holidayMap: Record<string, Holiday>;
  hasFilters: boolean; onOpenFilters: () => void;
  onPickDay: (d: Date) => void; onToday: () => void;
}> = ({ cursor, today, monthOpen, onToggleMonth, mobileMonth, onStepMonth, countOf, holidayMap, hasFilters, onOpenFilters, onPickDay, onToday }) => {
  const ws = startOfWeek(cursor);
  const week = Array.from({ length: 7 }, (_, i) => addDays(ws, i));
  const gridStart = startOfWeek(startOfMonth(mobileMonth));
  const grid = Array.from({ length: 42 }, (_, i) => addDays(gridStart, i));
  const shown = monthOpen ? mobileMonth : cursor;

  return (
    <div className="lg:hidden -mx-4 bg-surface border-b border-line select-none">
      <div className="flex items-center justify-between pl-4 pr-2 h-12">
        <button type="button" onClick={onToggleMonth} aria-expanded={monthOpen} className="tap flex items-center gap-1 text-h3 text-heading rounded-chip focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-wine-700">
          {MONTHS[shown.getMonth()]} <span className="font-normal text-n-500">{shown.getFullYear()}</span>
          <ChevronDown className={`h-5 w-5 text-n-500 transition-transform ${monthOpen ? 'rotate-180' : ''}`} aria-hidden />
        </button>
        <div className="flex items-center gap-0.5">
          {monthOpen && (
            <>
              <button type="button" onClick={() => onStepMonth(-1)} aria-label="Mês anterior" className="icon-chip h-10 w-10"><ChevronLeft className="h-5 w-5" /></button>
              <button type="button" onClick={() => onStepMonth(1)} aria-label="Próximo mês" className="icon-chip h-10 w-10"><ChevronRight className="h-5 w-5" /></button>
            </>
          )}
          <button type="button" onClick={onToday} className="tap h-8 px-3 rounded-full border border-line text-caption font-semibold text-heading hover:bg-n-50 transition-ui">Hoje</button>
          <button type="button" onClick={onOpenFilters} aria-label="Filtros e opções" className="icon-chip h-10 w-10 relative">
            <SlidersHorizontal className="h-5 w-5" />
            {hasFilters && <span className="absolute top-2 right-2 h-2 w-2 rounded-full bg-[color:var(--color-signal)]" aria-label="filtros ativos" />}
          </button>
        </div>
      </div>

      {monthOpen ? (
        <div className="px-2 pb-2">
          <div className="grid grid-cols-7">
            {WEEKDAY_INITIALS.map((w, i) => <span key={i} className="text-center text-micro font-semibold text-n-500 py-1">{w}</span>)}
          </div>
          <div className="grid grid-cols-7">
            {grid.map((d) => {
              const iso = isoOf(d);
              return <MobileDayCell key={iso} d={d} selected={sameDay(d, cursor)} isToday={sameDay(d, today)} dim={d.getMonth() !== mobileMonth.getMonth()} count={countOf(iso)} holiday={!!holidayMap[iso]} onPick={onPickDay} />;
            })}
          </div>
        </div>
      ) : (
        <div className="flex items-center px-1 pb-1">
          <button type="button" onClick={() => onPickDay(addDays(cursor, -7))} aria-label="Semana anterior" className="icon-chip h-9 w-8 shrink-0"><ChevronLeft className="h-4 w-4" /></button>
          <div className="grid grid-cols-7 flex-1">
            {week.map((d, i) => {
              const iso = isoOf(d);
              return (
                <div key={iso} className="flex flex-col items-center">
                  <span className="text-micro font-semibold text-n-500">{WEEKDAY_INITIALS[i]}</span>
                  <MobileDayCell d={d} selected={sameDay(d, cursor)} isToday={sameDay(d, today)} count={countOf(iso)} holiday={!!holidayMap[iso]} onPick={onPickDay} />
                </div>
              );
            })}
          </div>
          <button type="button" onClick={() => onPickDay(addDays(cursor, 7))} aria-label="Próxima semana" className="icon-chip h-9 w-8 shrink-0"><ChevronRight className="h-4 w-4" /></button>
        </div>
      )}
    </div>
  );
};

/* ---------------- SEMANA (grade de horários, colunas por dia) ---------------- */
const WeekView: React.FC<any> = ({ cursor, today, apptByDate, taskByDate, holidayMap, blockByDate, lunchByWeekday, workByWeekday, extraByDate, activeOf, onSelectDay, onQuickBook, onMoveAppt, showWeekends, placeOfDay, metaOf }) => {
  const ws = startOfWeek(cursor);
  const allDays = Array.from({ length: 7 }, (_, i) => addDays(ws, i));
  const days = showWeekends ? allDays : allDays.filter(d => d.getDay() !== 0 && d.getDay() !== 6);

  // Faixa de horas considerando tudo da semana visível (padrão 7h–21h, expande p/ caber).
  const collected: number[] = [];
  days.forEach((d) => {
    const iso = isoOf(d);
    activeOf(apptByDate[iso]).forEach((a: Appointment) => collected.push(tmin(a.start_time), tmin(a.end_time)));
    (blockByDate[iso] || []).filter((b: TimeBlock) => b.start_time && b.end_time).forEach((b: TimeBlock) => collected.push(tmin(b.start_time!), tmin(b.end_time!)));
    (taskByDate[iso] || []).filter((t: Task) => t.due_time).forEach((t: Task) => collected.push(tmin(t.due_time!)));
    const w: WorkHours | undefined = (extraByDate || {})[iso]?.work ?? (workByWeekday || {})[d.getDay()];
    if (w) collected.push(w.start, w.end);
  });
  let startHour = 7, endHour = 21;
  if (collected.length) {
    startHour = Math.min(startHour, Math.floor(Math.min(...collected) / 60));
    endHour = Math.max(endHour, Math.ceil(Math.max(...collected) / 60));
  }
  const rangeStartMin = startHour * 60;
  const hours = endHour - startHour;
  const totalH = hours * HOUR_H;
  const yOf = (min: number) => (min - rangeStartMin) * PXM;

  const nowMin = today.getHours() * 60 + today.getMinutes();
  const weekKey = isoOf(ws);

  // Hover (clique p/ encaixar) e coluna alvo do arraste.
  const [hover, setHover] = useState<{ iso: string; min: number } | null>(null);
  const [dragOverIso, setDragOverIso] = useState<string | null>(null);
  const minFromY = (clientY: number, rectTop: number, snap = SNAP) => {
    const min = rangeStartMin + Math.round(((clientY - rectTop) / PXM) / snap) * snap;
    return Math.max(rangeStartMin, Math.min(min, endHour * 60 - snap));
  };

  // Rola para perto do horário atual ao abrir/trocar de semana.
  const scrollRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = scrollRef.current; if (!el) return;
    el.scrollTop = Math.max(0, yOf(nowMin >= rangeStartMin && nowMin <= endHour * 60 ? nowMin : 8 * 60) - 90);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [weekKey]);

  return (
    <div className="card p-0 overflow-hidden">
      {/* Cabeçalho dos dias */}
      <div className="flex border-b border-line bg-n-25">
        <div className="w-14 shrink-0" />
        {days.map((d) => {
          const iso = isoOf(d);
          const isToday = sameDay(d, today);
          const holiday = holidayMap[iso];
          const count = activeOf(apptByDate[iso]).length;
          return (
            <button
              key={iso}
              onClick={() => onSelectDay(iso)}
              aria-current={isToday ? 'date' : undefined}
              className={`flex-1 min-w-0 py-2 px-1 text-center border-l border-line transition-ui hover:bg-n-50 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-wine-700 ${(holiday || d.getDay() === 0) ? 'bg-wine-50/60' : ''}`}
            >
              <p className="overline text-n-500">{WEEKDAYS_SHORT[d.getDay()]}</p>
              <span className={`mono mt-0.5 inline-flex items-center justify-center h-7 w-7 text-caption rounded-badge ${isToday ? 'bg-wine-700 text-white' : 'text-ink'}`}>{d.getDate()}</span>
              {placeOfDay?.(iso) && <p className="text-micro font-semibold text-n-600 truncate" title={placeOfDay(iso)}>{placeOfDay(iso)}</p>}
              {count > 0 && <p className="num text-micro font-semibold text-wine-700 truncate">{count}</p>}
            </button>
          );
        })}
      </div>

      {/* Timeline rolável */}
      <div ref={scrollRef} className="overflow-y-auto" style={{ maxHeight: '68vh' }}>
        <div className="flex" style={{ height: totalH }}>
          {/* Régua de horas (rótulos de 30 em 30 min) */}
          <div className="relative w-14 shrink-0 select-none">
            {Array.from({ length: hours * 2 + 1 }, (_, i) => {
              const min = rangeStartMin + i * 30;
              const isHour = min % 60 === 0;
              return <div key={i} className={`num absolute right-2 -translate-y-1/2 text-micro ${isHour ? 'font-semibold text-n-600' : 'text-n-400'}`} style={{ top: yOf(min) }}>{pad(Math.floor(min / 60))}:{pad(min % 60)}</div>;
            })}
          </div>

          {/* Uma coluna por dia */}
          {days.map((d) => {
            const iso = isoOf(d);
            const isToday = sameDay(d, today);
            const appts: Appointment[] = activeOf(apptByDate[iso]).slice().sort((a: Appointment, b: Appointment) => a.start_time.localeCompare(b.start_time));
            const blocks: TimeBlock[] = (blockByDate[iso] || []).filter((b: TimeBlock) => b.block_type === 'custom_time' && b.start_time && b.end_time);
            const extra: ExtraMap[string] | undefined = (extraByDate || {})[iso];
            const lunch = extra ? extra.lunch : (lunchByWeekday || {})[d.getDay()];
            const work: WorkHours | undefined = extra ? extra.work : (workByWeekday || {})[d.getDay()];
            const tTasks: Task[] = (taskByDate[iso] || []).filter((t: Task) => t.due_time);

            const laneEnds: number[] = [];
            const placed = appts.map((a) => {
              const s = tmin(a.start_time), e = Math.max(tmin(a.end_time), s + 15);
              let lane = laneEnds.findIndex(end => end <= s);
              if (lane === -1) { lane = laneEnds.length; laneEnds.push(e); } else { laneEnds[lane] = e; }
              return { a, s, e, lane };
            });
            const laneCount = Math.max(1, laneEnds.length);

            return (
              <div key={iso}
                className={`relative flex-1 min-w-0 border-l border-line transition-ui ${dragOverIso === iso ? 'bg-wine-50' : isToday ? 'bg-wine-50/40' : ''}`}
                onDragOver={(e) => { if (e.dataTransfer.types.includes(APPT_DND)) { e.preventDefault(); setDragOverIso(iso); } }}
                onDragLeave={() => setDragOverIso(o => (o === iso ? null : o))}
                onDrop={(e) => {
                  e.preventDefault(); setDragOverIso(null);
                  const raw = e.dataTransfer.getData(APPT_DND); if (!raw) return;
                  const { id, offY } = JSON.parse(raw);
                  onMoveAppt?.(id, iso, minFromY(e.clientY - offY, e.currentTarget.getBoundingClientRect().top));
                }}
              >
                <OffHoursBands ranges={offHourRanges(work, rangeStartMin, endHour * 60)} yOf={yOf} />

                {/* Camada de clique (encaixa cliente no horário tocado) */}
                <button type="button" aria-label="Encaixar cliente neste horário"
                  onClick={(e) => {
                    const min = minFromY(e.clientY, e.currentTarget.getBoundingClientRect().top);
                    onQuickBook(iso, `${pad(Math.floor(min / 60))}:${pad(min % 60)}`);
                  }}
                  onMouseMove={(e) => setHover({ iso, min: minFromY(e.clientY, e.currentTarget.getBoundingClientRect().top) })}
                  onMouseLeave={() => setHover(h => (h && h.iso === iso ? null : h))}
                  className="absolute inset-0 w-full cursor-pointer" />

                {/* Ghost de "clique p/ encaixar" */}
                {hover && hover.iso === iso && (
                  <div className="absolute left-0.5 right-0.5 z-[5] rounded-chip border border-dashed border-wine-400 bg-wine-50 flex items-center justify-center pointer-events-none" style={{ top: yOf(hover.min), height: SNAP * PXM }}>
                    <span className="num text-micro font-semibold text-wine-700">+ {pad(Math.floor(hover.min / 60))}:{pad(hover.min % 60)}</span>
                  </div>
                )}

                {/* Só a hora cheia atravessa — mesma regra da visão de dia. */}
                {Array.from({ length: hours }, (_, i) => {
                  const h = startHour + i;
                  return (
                    <div
                      key={h}
                      className="absolute left-0 right-0 h-px pointer-events-none"
                      style={{ top: yOf(h * 60), background: 'var(--color-grid)' }}
                    />
                  );
                })}

                {/* Almoço */}
                {lunch && (
                  <div className="absolute left-0.5 right-0.5 rounded-chip bg-n-100 border border-line overflow-hidden pointer-events-none" style={{ top: yOf(tmin(lunch.start)), height: Math.max((tmin(lunch.end) - tmin(lunch.start)) * PXM, 12) }} aria-hidden />
                )}

                {/* Bloqueios */}
                {blocks.map((b, i) => (
                  <div key={`b${i}`} className="absolute left-0.5 right-0.5 rounded-badge bg-n-25 line-dashed overflow-hidden pointer-events-none px-1" style={{ top: yOf(tmin(b.start_time!)), height: Math.max((tmin(b.end_time!) - tmin(b.start_time!)) * PXM, 12) }}>
                    <p className="num flex items-center gap-0.5 text-micro font-semibold text-n-600 truncate"><Lock className="h-4 w-4 shrink-0" aria-hidden /> {b.start_time!.substring(0, 5)}</p>
                  </div>
                ))}

                {/* Linha do "agora" */}
                {isToday && nowMin >= rangeStartMin && nowMin <= endHour * 60 && (
                  <div className="absolute left-0 right-0 z-20 flex items-center pointer-events-none" style={{ top: yOf(nowMin) }}>
                    <div className="now-line flex-1" />
                  </div>
                )}

                {/* Agendamentos */}
                {placed.map(({ a, s, e, lane }) => {
                  const m: StatusMeta = metaOf(a);
                  const w = 100 / laneCount;
                  const height = Math.max((e - s) * PXM, 20);
                  const off = isOffHours(work, s, e);
                  return (
                    <button key={a.id} draggable onDragStart={(ev) => apptDragStart(ev, a.id)} onClick={() => onSelectDay(iso)} title={off ? 'Fora do expediente · arraste para reagendar · clique para ver' : 'Arraste para reagendar · clique para ver'}
                      className={`absolute z-10 text-left rounded-badge border overflow-hidden cursor-grab active:cursor-grabbing focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-wine-700 flex ${m.block}`}
                      style={{ top: yOf(s) + 1, height: height - 2, left: `calc(${lane * w}% + 2px)`, width: `calc(${w}% - 4px)` }}>
                      <span className={`w-[3px] shrink-0 ${m.bar}`} aria-hidden />
                      <span className="min-w-0 flex-1 px-1 py-0.5">
                        {height >= 34 && (
                          <span className="mono-micro text-n-500 block leading-tight">{a.start_time.substring(0, 5)}</span>
                        )}
                        <span className="flex items-center gap-0.5 min-w-0">
                          {off && <Moon className="h-3 w-3 shrink-0 text-warning" aria-label="Fora do expediente" />}
                          <span className="text-micro font-semibold truncate leading-tight">{a.client_name.split(' ')[0]}</span>
                        </span>
                      </span>
                    </button>
                  );
                })}

                {/* Tarefas com horário */}
                {tTasks.map((t) => (
                  <div key={`t${t.id}`} onClick={(ev) => { ev.stopPropagation(); onSelectDay(iso); }}
                    className={`absolute z-10 left-0.5 right-0.5 flex items-center gap-1 rounded-chip border px-1 py-0.5 cursor-pointer shadow-xs bg-wine-50 border-wine-100 text-wine-700 ${t.done ? 'opacity-50 line-through' : ''}`}
                    style={{ top: yOf(tmin(t.due_time!)), height: 20 }}>
                    <NotebookPen className="h-4 w-4 shrink-0" aria-hidden /><span className="text-micro font-semibold truncate">{t.content}</span>
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

/* ---------------- ANO ---------------- */
const YearView: React.FC<any> = ({ cursor, today, apptByDate, taskByDate, holidayMap, activeOf, onPickMonth }) => {
  const year = cursor.getFullYear();
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
      {Array.from({ length: 12 }, (_, m) => {
        const gridStart = startOfWeek(new Date(year, m, 1));
        const days = Array.from({ length: 42 }, (_, i) => addDays(gridStart, i));
        return (
          <div key={m} className="card p-4">
            <button
              onClick={() => onPickMonth(m)}
              className="w-full text-left mb-2 flex items-center justify-between gap-2 min-h-11 rounded-chip transition-ui hover:text-wine-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-wine-700"
            >
              <span className="text-label font-semibold text-heading capitalize">{MONTHS[m]}</span>
              <CalendarDays className="h-4 w-4 text-n-500" aria-hidden />
            </button>
            <div className="grid grid-cols-7 gap-0.5">
              {WEEKDAYS_SHORT.map((w) => <div key={w} className="text-center text-micro font-semibold text-n-500">{w[0]}</div>)}
              {days.map((day, i) => {
                const iso = isoOf(day);
                const inMonth = day.getMonth() === m;
                const isToday = sameDay(day, today);
                const holiday = holidayMap[iso];
                const count = activeOf(apptByDate[iso]).length + (taskByDate[iso]?.length || 0);
                return (
                  <div key={i} className="aspect-square flex items-center justify-center">
                    <span className={`mono relative flex items-center justify-center h-5 w-5 text-micro rounded-badge ${!inMonth ? 'text-n-400' : isToday ? 'bg-wine-700 text-white' : holiday ? 'text-wine-700 ring-1 ring-wine-200' : 'text-ink'}`}>
                      {day.getDate()}
                      {inMonth && count > 0 && !isToday && <span className="absolute -bottom-0.5 h-1 w-1 rounded-full bg-wine-700" aria-hidden />}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
};

/* ---------------- DETALHE DO DIA ---------------- */
const STATUS_OPTIONS: { value: AppointmentStatus; label: string }[] = [
  { value: 'pending', label: 'Pendente' },
  { value: 'confirmed', label: 'Confirmado' },
  { value: 'completed', label: 'Finalizado' },
  { value: 'cancelled', label: 'Cancelado' },
  { value: 'no_show', label: 'Falta' },
];

const DayDetail: React.FC<{
  iso: string; appts: Appointment[]; tasks: Task[]; holiday?: Holiday; blocks: TimeBlock[];
  reminderTemplate?: string; services: Service[]; onClose: () => void;
  /** Local do dia e de cada agendamento (só com vários locais). */
  dayPlace?: string | null; placeOfAppt?: (a: Appointment) => string | null; placeMsgOfAppt?: (a: Appointment) => string | undefined;
  /** Id do local de uma data: decide o preço ao remarcar (só com vários locais). */
  placeIdOn?: (iso: string) => string | null;
  onAddTask: (iso: string, content: string, time: string) => Promise<{ success: boolean; error?: string }>;
  onToggleTask: (t: Task) => void; onRemoveTask: (t: Task) => void; onRemoveAppt: (id: string) => void;
  onEditAppt: (apptId: string, patch: { date?: string; startTime?: string; endTime?: string; serviceId?: string; serviceIds?: string[]; notes?: string; status?: AppointmentStatus; paymentMethod?: string }) => Promise<boolean>;
  /** Abre a janela de finalizar (comanda) do atendimento. */
  onFinishAppt: (a: Appointment) => void;
  onQuickBook: (iso: string) => void;
  /** Rótulo do horário (com a recepção ligada, inclui "Cliente confirmou" e "Chegou"). */
  metaOf: (a: Appointment) => StatusMeta;
  /** Recepção ligada: os botões de marcar. Sem isto, o painel é o de sempre. */
  reception?: DayReception;
}> = ({ iso, appts, tasks, holiday, blocks, reminderTemplate, services, dayPlace, placeOfAppt, placeMsgOfAppt, placeIdOn, onClose, onAddTask, onToggleTask, onRemoveTask, onRemoveAppt, onEditAppt, onFinishAppt, onQuickBook, metaOf, reception }) => {
  const [y, mo, d] = iso.split('-').map(Number);
  const dateObj = new Date(y, mo - 1, d);
  const longLabel = `${WEEKDAYS_SHORT[dateObj.getDay()]}, ${d} de ${MONTHS[mo - 1]} de ${y}`;
  const ordered = [...appts].sort((a, b) => a.start_time.localeCompare(b.start_time));
  const [newTask, setNewTask] = useState('');
  const [newTime, setNewTime] = useState('');
  const [saving, setSaving] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editSaving, setEditSaving] = useState(false);

  const submitTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTask.trim()) return;
    setSaving(true);
    const res = await onAddTask(iso, newTask.trim(), newTime);
    setSaving(false);
    if (res.success) { setNewTask(''); setNewTime(''); }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="sheet-backdrop absolute inset-0" onClick={onClose} />
      <aside className="relative w-full max-w-md h-full bg-surface shadow-lg flex flex-col animate-slide-right" role="dialog" aria-modal="true" aria-label={`Detalhes de ${longLabel}`}>
        <div className="surface-wine text-white p-6 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="overline text-white/60">Detalhes do dia</p>
            <h3 className="text-h2 mt-1 capitalize">{longLabel}</h3>
            {dayPlace && (
              <span className="mt-2 mr-2 inline-flex items-center gap-1.5 text-caption font-semibold bg-white/15 rounded-badge px-2.5 py-1">
                <MapPin className="h-4 w-4" aria-hidden /> Atende em {dayPlace}
              </span>
            )}
            {holiday && (
              <span className="mt-2 inline-flex items-center gap-1.5 text-caption font-semibold bg-white/15 rounded-badge px-2.5 py-1">
                <PartyPopper className="h-4 w-4" aria-hidden /> {holiday.name}
              </span>
            )}
            <button
              onClick={() => onQuickBook(iso)}
              className="tap mt-4 inline-flex items-center gap-1.5 h-11 px-4 bg-white/15 hover:bg-white/25 rounded-control text-label font-semibold transition-ui focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            >
              <CalendarPlus className="h-4 w-4" aria-hidden /> Encaixar cliente neste dia
            </button>
          </div>
          <button
            onClick={onClose}
            aria-label="Fechar detalhes do dia"
            className="tap shrink-0 h-11 w-11 inline-flex items-center justify-center rounded-control hover:bg-white/12 transition-ui focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto scroll-touch p-5 space-y-6">
          {/* Tarefas / notas do dia */}
          <div>
            <p className="overline text-n-500 mb-2 flex items-center gap-1.5"><NotebookPen className="h-4 w-4" aria-hidden /> Tarefas e notas</p>
            <form onSubmit={submitTask} className="flex gap-2 mb-3">
              <input
                value={newTask}
                onChange={(e) => setNewTask(e.target.value)}
                placeholder="Nova tarefa neste dia…"
                className="field-input flex-1 min-w-0"
              />
              <input
                type="time"
                value={newTime}
                onChange={(e) => setNewTime(e.target.value)}
                title="Horário (opcional)"
                aria-label="Horário da tarefa (opcional)"
                className="field-input num w-24 shrink-0 px-2"
              />
              <Button type="submit" size="md" iconOnly loading={saving} aria-label="Adicionar tarefa" leadingIcon={<Plus className="h-5 w-5" />} />
            </form>
            <div className="space-y-1.5">
              {tasks.length === 0 ? (
                <p className="text-caption text-n-500 py-1">Nenhuma tarefa para este dia.</p>
              ) : tasks.map((t) => (
                <div key={t.id} className="group flex items-center gap-2.5 rounded-control border border-line px-2.5 py-2">
                  <button
                    type="button"
                    onClick={() => onToggleTask(t)}
                    role="checkbox"
                    aria-checked={t.done}
                    aria-label={`Marcar "${t.content}" como concluída`}
                    className={`h-5 w-5 shrink-0 rounded-chip border flex items-center justify-center transition-ui focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-wine-700 ${t.done ? 'bg-wine-700 border-wine-700 text-white' : 'border-n-300 hover:border-wine-700'}`}
                  >
                    {t.done && <Check className="h-4 w-4" />}
                  </button>
                  <span className={`flex-1 text-label ${t.done ? 'line-through text-n-500' : 'text-ink'}`}>
                    {t.due_time ? <b className="num text-wine-700">{t.due_time.substring(0, 5)} </b> : ''}{t.content}
                  </span>
                  <button
                    type="button"
                    onClick={() => onRemoveTask(t)}
                    aria-label={`Excluir tarefa "${t.content}"`}
                    className="h-9 w-9 inline-flex items-center justify-center shrink-0 rounded-chip text-n-500 hover:bg-n-100 hover:text-danger transition-ui focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-wine-700"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* Agendamentos do dia */}
          <div>
            <p className="overline text-n-500 mb-2 flex items-center gap-1.5"><CalendarDays className="h-4 w-4" aria-hidden /> Agendamentos</p>
            {blocks.length > 0 && (
              <div className="rounded-control border border-line bg-n-50 p-3 text-caption text-n-600 mb-3">
                <p className="text-label font-semibold text-heading mb-1">Bloqueios</p>
                {blocks.map((b) => (
                  <p key={b.id} className="num">
                    • {b.block_type === 'full_day' ? 'Dia inteiro' : `${b.start_time?.substring(0, 5)}–${b.end_time?.substring(0, 5)}`}{b.reason ? ` — ${b.reason}` : ''}
                  </p>
                ))}
              </div>
            )}
            {ordered.length === 0 ? (
              <EmptyState
                title="Nenhum agendamento"
                description="Este dia ainda não tem horários marcados."
                action={
                  <Button variant="secondary" size="sm" onClick={() => onQuickBook(iso)} leadingIcon={<CalendarPlus className="h-4 w-4" />}>
                    Encaixar cliente
                  </Button>
                }
              />
            ) : ordered.map((a) => {
              const m: StatusMeta = metaOf(a);
              const isEditing = editingId === a.id;
              return (
                <div key={a.id} className="card mb-2 p-0 overflow-hidden">
                  {/* Cabeçalho do card */}
                  <div className="flex items-center justify-between gap-2 px-4 pt-4 pb-2">
                    <span className="num inline-flex items-center gap-1.5 text-label font-semibold text-heading">
                      <Clock className="h-4 w-4 text-n-500" aria-hidden />{a.start_time.substring(0, 5)}–{a.end_time.substring(0, 5)}
                    </span>
                    <div className="flex items-center gap-1">
                      <StatusPill tone={m.tone}>{m.label}</StatusPill>
                      <button
                        onClick={() => setEditingId(isEditing ? null : a.id)}
                        aria-label={isEditing ? 'Fechar edição' : `Editar agendamento de ${a.client_name}`}
                        aria-expanded={isEditing}
                        className="h-9 w-9 inline-flex items-center justify-center rounded-chip text-n-500 hover:bg-n-100 hover:text-heading transition-ui focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-wine-700"
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                      <button
                        onClick={(e) => { e.stopPropagation(); onRemoveAppt(a.id); }}
                        aria-label={`Excluir agendamento de ${a.client_name}`}
                        className="h-9 w-9 inline-flex items-center justify-center rounded-chip text-n-500 hover:bg-n-100 hover:text-danger transition-ui focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-wine-700"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                  <div className="px-4 pb-3">
                    <h4 className="text-label font-semibold text-heading">{a.client_name}</h4>
                    <p className="text-caption text-n-500">{formatServiceNames(resolveAppointmentServices(a, services)) || a.service?.name}</p>
                    {placeOfAppt?.(a) && (
                      <p className={`mt-0.5 inline-flex items-center gap-1 text-caption font-semibold ${placeOfAppt(a) === dayPlace ? 'text-n-600' : 'text-warning'}`}>
                        <MapPin className="h-3.5 w-3.5" aria-hidden /> {placeOfAppt(a)}
                      </p>
                    )}
                  </div>

                  {/* Formulário de edição (inline) */}
                  {isEditing && (
                    <EditApptForm
                      appt={a}
                      services={services}
                      placeIdOn={placeIdOn}
                      saving={editSaving}
                      onSave={async (patch) => {
                        setEditSaving(true);
                        const ok = await onEditAppt(a.id, patch);
                        setEditSaving(false);
                        if (ok) setEditingId(null);
                      }}
                      onCancel={() => setEditingId(null)}
                    />
                  )}

                  {/* Finalizar e lembrete — só quando não está editando */}
                  {!isEditing && a.status !== 'cancelled' && (
                    <div className="px-4 pb-4 flex flex-wrap items-center gap-2">
                      {a.status === 'confirmed' && (
                        <button
                          type="button"
                          onClick={() => onFinishAppt(a)}
                          className="tap inline-flex items-center gap-1.5 h-9 px-3 text-caption font-semibold text-white bg-wine-700 hover:bg-wine-800 border border-wine-700 hover:border-wine-800 rounded-chip transition-ui focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-wine-700"
                        >
                          <CheckCircle className="h-4 w-4" aria-hidden /> Finalizar
                        </button>
                      )}
                      <a
                        href={buildReminderLink(a, reminderTemplate, placeMsgOfAppt?.(a), reception?.linkOf(a))}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="tap inline-flex items-center gap-1.5 h-9 px-3 text-caption font-semibold text-success bg-success-bg hover:bg-success hover:text-white border border-success-border hover:border-success rounded-chip transition-ui focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-wine-700"
                      >
                        <MessageCircle className="h-4 w-4" aria-hidden /> Enviar lembrete
                      </a>
                    </div>
                  )}

                  {/* Recepção (opcional): o cliente confirmou e o cliente chegou.
                      São liga/desliga — um toque errado se corrige no mesmo botão. */}
                  {!isEditing && reception && a.status === 'confirmed' && (
                    <div className="px-4 pb-4 -mt-1 flex flex-wrap items-center gap-2" role="group" aria-label={`Recepção de ${a.client_name}`}>
                      <button
                        type="button"
                        aria-pressed={!!a.client_confirmed_at}
                        disabled={reception.busyId === a.id}
                        onClick={() => reception.onClientConfirmed(a, !a.client_confirmed_at)}
                        className={`tap inline-flex items-center gap-1.5 h-9 px-3 text-caption font-semibold rounded-chip border transition-ui disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-wine-700 ${
                          a.client_confirmed_at
                            ? 'bg-success-bg text-success border-success-border'
                            : 'bg-surface text-n-700 border-line hover:bg-n-50'
                        }`}
                      >
                        <UserCheck className="h-4 w-4" aria-hidden /> Cliente confirmou
                      </button>
                      {reception.arrival && (a.arrived_at || canMarkArrival(a, reception.todayISO)) && (
                        <button
                          type="button"
                          aria-pressed={!!a.arrived_at}
                          disabled={reception.busyId === a.id}
                          onClick={() => reception.onArrived(a, !a.arrived_at)}
                          className={`tap inline-flex items-center gap-1.5 h-9 px-3 text-caption font-semibold rounded-chip border transition-ui disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-wine-700 ${
                            a.arrived_at
                              ? 'bg-[color:var(--color-signal-bg)] text-[color:var(--color-signal-ink)] border-transparent'
                              : 'bg-surface text-n-700 border-line hover:bg-n-50'
                          }`}
                        >
                          <DoorOpen className="h-4 w-4" aria-hidden /> Chegou
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </aside>
    </div>
  );
};

/* ---- Formulário de edição de agendamento ---- */
const EditApptForm: React.FC<{
  appt: Appointment;
  services: Service[];
  /** Id do local de uma data (vários locais): o preço acompanha o dia escolhido. */
  placeIdOn?: (iso: string) => string | null;
  saving: boolean;
  onSave: (patch: { date?: string; startTime?: string; endTime?: string; serviceId?: string; serviceIds?: string[]; notes?: string; status?: AppointmentStatus; paymentMethod?: string }) => void;
  onCancel: () => void;
}> = ({ appt, services, placeIdOn, saving, onSave, onCancel }) => {
  const { error: toastError } = useToast();
  const [date, setDate] = useState(appt.date);
  const [startTime, setStartTime] = useState(appt.start_time.substring(0, 5));

  // IDs iniciais dos serviços (suporte a multi-serviço)
  const initialServiceIds = useMemo(() => {
    const ids = serviceIdsOf(appt);
    return ids.length > 0 ? ids : (appt.service_id ? [appt.service_id] : []);
  }, [appt]);

  const [serviceIds, setServiceIds] = useState<string[]>(initialServiceIds);
  const [status, setStatus] = useState<AppointmentStatus>(appt.status);
  const [notes, setNotes] = useState(appt.notes || '');
  const [paymentMethod, setPaymentMethod] = useState(appt.payment_method || '');

  // Lista de serviços disponíveis (ativos + serviços já selecionados no agendamento mesmo se inativos)
  const availableServices = useMemo(() => {
    return services.filter(s => s.is_active || initialServiceIds.includes(s.id));
  }, [services, initialServiceIds]);

  const selectedServices = useMemo(() => {
    const byId = new Map(services.map(s => [s.id, s]));
    return serviceIds.map(id => byId.get(id)).filter(Boolean) as Service[];
  }, [services, serviceIds]);

  const totalDurationMinutes = useMemo(() => {
    return sumDurationMinutes(selectedServices);
  }, [selectedServices]);

  // Sem trocar o dia, o atendimento fica no local em que já estava; trocando,
  // vale o local do dia novo (e o preço de lá).
  const placeId = date === appt.date ? appt.location_id ?? null : placeIdOn?.(date) ?? null;
  const totalPriceCents = useMemo(() => {
    return sumPriceCents(selectedServices, placeId);
  }, [selectedServices, placeId]);

  const computedEndTime = (st: string, durMin: number) => {
    if (!st) return appt.end_time.substring(0, 5);
    const [h, m] = st.split(':').map(Number);
    const total = h * 60 + m + (durMin > 0 ? durMin : 30);
    return `${pad(Math.floor(total / 60) % 24)}:${pad(total % 60)}`;
  };

  const toggleService = (id: string) => {
    setServiceIds(prev => {
      return prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id];
    });
  };

  const handleSave = () => {
    if (serviceIds.length === 0) {
      toastError('Atenção', 'Selecione ao menos um serviço.');
      return;
    }
    const endTime = computedEndTime(startTime, totalDurationMinutes);
    onSave({
      date,
      startTime: startTime + ':00',
      endTime: endTime + ':00',
      serviceId: serviceIds[0],
      serviceIds,
      notes,
      status,
      // Só manda quando mudou: não reescreve o que a cliente escolheu ao marcar.
      ...(paymentMethod !== (appt.payment_method || '') && { paymentMethod }),
    });
  };

  return (
    <div className="border-t border-line bg-n-25 px-4 py-4 space-y-3">
      <div className="flex items-center justify-between">
        <p className="overline text-n-500">Reagendar ou editar</p>
        {serviceIds.length > 0 && (
          <span className="text-micro font-semibold text-wine-700 bg-wine-50 px-2 py-0.5 rounded-full border border-wine-100">
            {serviceIds.length} serviço{serviceIds.length > 1 ? 's' : ''}
          </span>
        )}
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="text-caption text-n-600 mb-1 block font-medium">Data</label>
          <input
            type="date"
            value={date}
            onChange={e => setDate(e.target.value)}
            className="num w-full h-11 px-2.5 text-label text-ink border border-line rounded-control bg-surface transition-ui hover:border-line-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-wine-700"
          />
        </div>
        <div>
          <label className="text-caption text-n-600 mb-1 block font-medium">Horário</label>
          <input
            type="time"
            value={startTime}
            onChange={e => setStartTime(e.target.value)}
            className="num w-full h-11 px-2.5 text-label text-ink border border-line rounded-control bg-surface transition-ui hover:border-line-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-wine-700"
          />
        </div>
      </div>

      {/* Seleção de Múltiplos Serviços */}
      <div>
        <label className="text-caption text-n-600 mb-1.5 flex items-center justify-between font-medium">
          <span className="flex items-center gap-1.5">
            <Layers className="h-3.5 w-3.5 text-wine-700" />
            Serviços <span className="text-n-400 font-normal">(escolha um ou mais)</span>
          </span>
        </label>

        {availableServices.length === 0 ? (
          <p className="text-caption text-n-400 italic py-2">Nenhum serviço ativo cadastrado.</p>
        ) : (
          <div className="grid grid-cols-1 gap-1.5 max-h-48 overflow-y-auto pr-0.5">
            {availableServices.map(s => {
              const isSelected = serviceIds.includes(s.id);
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => toggleService(s.id)}
                  className={`flex items-center justify-between p-2.5 rounded-control text-left transition-ui border ${
                    isSelected
                      ? 'bg-wine-700 text-white border-wine-700 shadow-xs'
                      : 'bg-surface text-ink border-line hover:border-wine-700/40 hover:bg-n-50'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0 pr-2">
                    <div
                      className={`h-4 w-4 rounded-chip border flex items-center justify-center shrink-0 transition-colors ${
                        isSelected
                          ? 'bg-white border-white text-wine-700'
                          : 'border-n-300 bg-surface'
                      }`}
                    >
                      {isSelected && <Check className="h-3 w-3 stroke-[3]" />}
                    </div>
                    <span className="text-caption font-semibold truncate leading-tight">
                      {s.name}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 text-right">
                    <span className={`num text-micro ${isSelected ? 'text-white/80' : 'text-n-500'}`}>
                      {s.duration_minutes}min
                    </span>
                    <span className={`num text-caption font-semibold ${isSelected ? 'text-white' : 'text-ink'}`}>
                      {formatPriceBRL(priceAt(s, placeId))}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {/* Resumo de Duração, Término e Valor */}
        {serviceIds.length > 0 ? (
          <div className="mt-2 p-2.5 rounded-control bg-wine-50/70 border border-wine-100 flex items-center justify-between text-caption">
            <span className="num font-semibold text-wine-900 flex items-center gap-1">
              <Clock className="h-3.5 w-3.5 text-wine-700" />
              {totalDurationMinutes} min · Término: {computedEndTime(startTime, totalDurationMinutes)}
            </span>
            <span className="num font-bold text-wine-800">
              Total: {formatPriceBRL(totalPriceCents)}
            </span>
          </div>
        ) : (
          <p className="text-micro text-danger mt-1.5 font-medium">
            Selecione pelo menos um serviço.
          </p>
        )}
      </div>

      <div>
        <label className="text-caption text-n-600 mb-1 block font-medium">Status</label>
        <select
          value={status}
          onChange={e => setStatus(e.target.value as AppointmentStatus)}
          className="w-full h-11 px-2.5 text-label text-ink border border-line rounded-control bg-surface transition-ui hover:border-line-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-wine-700"
        >
          {STATUS_OPTIONS.map(o => (
            <option key={o.value} value={o.value}>{o.label}</option>
          ))}
        </select>
      </div>

      <div>
        <label className="text-caption text-n-600 mb-1 block font-medium">Forma de pagamento</label>
        <select
          value={paymentMethod}
          onChange={e => setPaymentMethod(e.target.value)}
          className="w-full h-11 px-2.5 text-label text-ink border border-line rounded-control bg-surface transition-ui hover:border-line-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-wine-700"
        >
          <option value="">Não informado</option>
          {/* Valor antigo ou escrito de outro jeito continua aparecendo. */}
          {paymentMethod && ![...PAYMENT_METHODS, PAYMENT_UNDECIDED].includes(paymentMethod as never) && (
            <option value={paymentMethod}>{paymentMethod}</option>
          )}
          {PAYMENT_METHODS.map(m => <option key={m} value={m}>{m}</option>)}
          <option value={PAYMENT_UNDECIDED}>{PAYMENT_UNDECIDED}</option>
        </select>
      </div>

      <div>
        <label className="text-caption text-n-600 mb-1 block font-medium">Observações</label>
        <textarea
          rows={2}
          value={notes}
          onChange={e => setNotes(e.target.value)}
          placeholder="Observações sobre o agendamento..."
          className="w-full px-2.5 py-2 text-label text-ink border border-line rounded-control bg-surface resize-none transition-ui hover:border-line-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-wine-700"
        />
      </div>

      <div className="flex gap-2 pt-1">
        <Button onClick={handleSave} loading={saving} disabled={serviceIds.length === 0} className="flex-1">
          Salvar
        </Button>
        <Button variant="secondary" onClick={onCancel} disabled={saving} className="flex-1">
          Cancelar
        </Button>
      </div>
    </div>
  );
};

export default AgendaCalendar;
