'use client';

import React, { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { CalendarPlus, Trash2 } from 'lucide-react';
import type { AvailabilityRule, ExtraDay, ProfessionalLocation } from '@/types/database';
import { activeLocations, resolveLocation } from '@/lib/locations/places';
import { suggestedHours, weekdayOfISO } from '@/lib/appointments/day-rule';
import { openExtraDayAction, closeExtraDayAction } from '@/app/actions/extra-days';
import { useToast } from '../ui/Toast';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { Field, Toggle } from '../ui/Field';
import { IconChip } from '../ui/IconChip';
import { ConfirmDialog } from '../ui/ConfirmDialog';

interface ExtraDaysProps {
  professionalId: string;
  initialExtraDays: ExtraDay[];
  /** Horário da semana: sugere o horário e diz se ela já atende naquele dia. */
  rules: AvailabilityRule[];
  /** Locais de atendimento: com dois ou mais, o dia extra pergunta onde. */
  locations?: ProfessionalLocation[];
  /** Data para já abrir a janela preenchida (atalho da Agenda: ?abrir=YYYY-MM-DD). */
  openDate?: string;
}

interface HoursForm {
  start: string; end: string; hasBreak: boolean; breakStart: string; breakEnd: string;
}

/** Horário que entra na janela para uma data: o do dia extra que já existe
 *  nela, ou a sugestão a partir do horário da semana. */
function hoursFor(iso: string, extraDays: ExtraDay[], rules: AvailabilityRule[]): HoursForm {
  const existing = extraDays.find(e => e.date === iso);
  const s = existing
    ? {
        start_time: hhmm(existing.start_time), end_time: hhmm(existing.end_time),
        break_start: existing.break_start ? hhmm(existing.break_start) : null,
        break_end: existing.break_end ? hhmm(existing.break_end) : null,
      }
    : suggestedHours(iso || null, rules);
  return {
    start: s.start_time,
    end: s.end_time,
    hasBreak: !!(s.break_start && s.break_end),
    breakStart: s.break_start || '12:00',
    breakEnd: s.break_end || '13:00',
  };
}

const WEEKDAY_PLURAL = ['domingos', 'segundas', 'terças', 'quartas', 'quintas', 'sextas', 'sábados'];

const pad = (n: number) => String(n).padStart(2, '0');
const todayISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const hhmm = (t?: string | null) => (t || '').slice(0, 5);
const asDate = (iso: string) => new Date(`${iso}T12:00:00`);
/** "quarta-feira, 9 de dezembro" */
const longDate = (iso: string) =>
  asDate(iso).toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });

/**
 * DIAS EXTRAS — abrir a agenda só numa data.
 *
 * O horário da semana vale para todas as semanas: ligar a quarta abre todas as
 * quartas. Quem atende num dia fixo e de vez em quando abre outro (sobrou uma
 * quarta, o movimento está fraco na outra unidade) precisa liberar só AQUELA
 * data. É o que este cartão faz: escolhe o dia, o horário, e pronto — a data
 * aparece para as clientes agendarem e some sozinha depois que passa.
 */
export const ExtraDays: React.FC<ExtraDaysProps> = ({ professionalId, initialExtraDays, rules, locations = [], openDate }) => {
  const router = useRouter();
  const { success, error } = useToast();
  const places = activeLocations(locations);
  const multi = places.length >= 2;

  // Cópia local para a lista responder na hora; a lista nova do servidor
  // (router.refresh) substitui a cópia.
  const [extraDays, setExtraDays] = useState<ExtraDay[]>(initialExtraDays);
  const [synced, setSynced] = useState(initialExtraDays);
  if (synced !== initialExtraDays) {
    setSynced(initialExtraDays);
    setExtraDays(initialExtraDays);
  }

  const today = todayISO();
  // Atalho da Agenda: chega com ?abrir=YYYY-MM-DD e a janela já nasce aberta
  // e preenchida nessa data (a página remonta o cartão quando a data muda).
  const startDate = openDate && openDate >= today ? openDate : '';
  const startHours = hoursFor(startDate, initialExtraDays, rules);
  // Dia que já passou não interessa mais: some da lista sozinho.
  const upcoming = useMemo(
    () => extraDays.filter(e => e.date >= today).sort((a, b) => a.date.localeCompare(b.date)),
    [extraDays, today],
  );

  const [open, setOpen] = useState(!!startDate);
  const [date, setDate] = useState(startDate);
  const [start, setStart] = useState(startHours.start);
  const [end, setEnd] = useState(startHours.end);
  const [hasBreak, setHasBreak] = useState(startHours.hasBreak);
  const [breakStart, setBreakStart] = useState(startHours.breakStart);
  const [breakEnd, setBreakEnd] = useState(startHours.breakEnd);
  /** Depois que ela mexe no horário, trocar a data não sobrescreve o que digitou. */
  const [touched, setTouched] = useState(false);
  const [placeId, setPlaceId] = useState<string>(() => {
    const weekly = startDate ? rules.find(r => r.weekday === weekdayOfISO(startDate) && r.is_active) : undefined;
    return resolveLocation(weekly?.location_id, places)?.id ?? '';
  });
  const [saving, setSaving] = useState(false);
  const [toClose, setToClose] = useState<ExtraDay | null>(null);

  const fillFrom = (iso: string) => {
    const h = hoursFor(iso, extraDays, rules);
    setStart(h.start);
    setEnd(h.end);
    setHasBreak(h.hasBreak);
    setBreakStart(h.breakStart);
    setBreakEnd(h.breakEnd);
    // Local sugerido: o do dia extra que já existe, senão o do mesmo dia da semana.
    const existing = extraDays.find(e => e.date === iso);
    const weekly = iso ? rules.find(r => r.weekday === weekdayOfISO(iso) && r.is_active) : undefined;
    setPlaceId(resolveLocation(existing ? existing.location_id : weekly?.location_id, places)?.id ?? '');
  };

  const openModal = (iso = '') => {
    setDate(iso);
    setTouched(false);
    fillFrom(iso);
    setOpen(true);
  };

  const onDate = (iso: string) => {
    setDate(iso);
    if (!touched || extraDays.some(e => e.date === iso)) fillFrom(iso);
  };

  /** A frase que explica o que vai acontecer com a data escolhida. */
  const dateHint = useMemo(() => {
    if (!date) return 'Escolha o dia em que você vai atender.';
    if (date < today) return 'Essa data já passou.';
    const wd = weekdayOfISO(date);
    const label = longDate(date);
    const cap = label.charAt(0).toUpperCase() + label.slice(1);
    if (extraDays.some(e => e.date === date)) return `${cap} já está aberto como dia extra. Salvar troca o horário.`;
    const weekly = rules.find(r => r.weekday === wd && r.is_active);
    // Sábado e domingo são masculinos: "os outros domingos", "aos sábados".
    const masc = wd === 0 || wd === 6;
    if (weekly) {
      return `${cap}. Você já atende ${masc ? 'aos' : 'às'} ${WEEKDAY_PLURAL[wd]} (${hhmm(weekly.start_time)}–${hhmm(weekly.end_time)}): só nesta data vale o horário abaixo.`;
    }
    return masc
      ? `${cap}. A agenda abre só neste dia — os outros ${WEEKDAY_PLURAL[wd]} continuam fechados.`
      : `${cap}. A agenda abre só neste dia — as outras ${WEEKDAY_PLURAL[wd]} continuam fechadas.`;
  }, [date, today, extraDays, rules]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!date) { error('Escolha a data', 'Diga em que dia você vai atender.'); return; }
    setSaving(true);
    try {
      const res = await openExtraDayAction(professionalId, {
        date, startTime: start, endTime: end,
        breakStart: hasBreak ? breakStart : null,
        breakEnd: hasBreak ? breakEnd : null,
        ...(multi ? { locationId: placeId || null } : {}),
      });
      if (!res.success) { error('Não foi possível abrir o dia', res.error || 'Tente novamente.'); return; }
      if (res.extraDay) {
        const saved = res.extraDay;
        setExtraDays(prev => [...prev.filter(x => x.date !== saved.date), saved]);
      }
      const label = longDate(date);
      const where = multi ? ` em ${resolveLocation(placeId, places)?.name}` : '';
      success('Dia aberto', `${label.charAt(0).toUpperCase() + label.slice(1)}${where}, das ${start} às ${end}. Suas clientes já podem agendar.`);
      setOpen(false);
      router.refresh();
    } catch {
      error('Erro', 'Não foi possível abrir o dia.');
    } finally {
      setSaving(false);
    }
  };

  const confirmClose = async () => {
    if (!toClose) return;
    setSaving(true);
    try {
      const res = await closeExtraDayAction(professionalId, toClose.id);
      if (!res.success) { error('Não foi possível fechar', res.error || 'Tente novamente.'); return; }
      setExtraDays(prev => prev.filter(x => x.id !== toClose.id));
      success('Dia fechado', 'A agenda não abre mais nessa data.');
      router.refresh();
    } catch {
      error('Erro', 'Não foi possível fechar o dia.');
    } finally {
      setSaving(false);
      setToClose(null);
    }
  };

  return (
    <section className="card p-5 sm:p-6" aria-labelledby="dias-extras-titulo">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <IconChip accent><CalendarPlus className="h-5 w-5" /></IconChip>
        <div className="min-w-0 flex-1 basis-56">
          <h2 id="dias-extras-titulo" className="text-h3 text-heading">Dia extra</h2>
          <p className="text-body-sm text-n-600 mt-0.5">
            Vai atender num dia fora do seu horário da semana? Abra só aquela data, sem mexer nas outras semanas.
          </p>
        </div>
        <Button
          size="md"
          onClick={() => openModal()}
          leadingIcon={<CalendarPlus className="h-[18px] w-[18px]" />}
          className="max-sm:w-full"
        >
          Abrir um dia extra
        </Button>
      </div>

      {upcoming.length > 0 && (
        <ul className="mt-5 border-t border-line divide-y divide-line">
          {upcoming.map((e) => {
            const d = asDate(e.date);
            return (
              <li key={e.id} className="flex items-center gap-3 py-3 last:pb-0">
                <span className="flex h-12 w-12 shrink-0 flex-col items-center justify-center rounded-chip bg-wine-50 text-wine-700 leading-none">
                  <span className="text-micro font-bold uppercase">
                    {d.toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '')}
                  </span>
                  <span className="num text-body font-bold mt-0.5">{d.getDate()}</span>
                </span>
                <button
                  type="button"
                  onClick={() => openModal(e.date)}
                  className="min-w-0 flex-1 text-left rounded-chip focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-wine-700"
                  aria-label={`Editar o dia extra de ${longDate(e.date)}`}
                >
                  <span className="block text-body-sm font-semibold text-heading truncate">
                    {d.toLocaleDateString('pt-BR', { day: 'numeric', month: 'long' })}
                    {e.date === today ? ' · hoje' : ''}
                  </span>
                  <span className="block text-caption text-n-600 num">
                    {hhmm(e.start_time)} às {hhmm(e.end_time)}
                    {e.break_start && e.break_end ? ` · intervalo ${hhmm(e.break_start)}–${hhmm(e.break_end)}` : ''}
                    {multi ? ` · ${resolveLocation(e.location_id, places)?.name}` : ''}
                  </span>
                </button>
                <Button
                  variant="ghost" size="sm" iconOnly
                  aria-label={`Fechar o dia extra de ${longDate(e.date)}`}
                  onClick={() => setToClose(e)}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </li>
            );
          })}
        </ul>
      )}

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        busy={saving}
        title="Abrir um dia extra"
        footer={
          <>
            <Button variant="secondary" onClick={() => setOpen(false)} disabled={saving}>Cancelar</Button>
            <Button type="submit" form="dia-extra-form" loading={saving}>Abrir este dia</Button>
          </>
        }
      >
        <form id="dia-extra-form" onSubmit={save} className="space-y-5">
          <Field label="Data" required hint={dateHint}>
            <input
              type="date"
              required
              min={today}
              value={date}
              onChange={(e) => onDate(e.target.value)}
              className="field-input"
            />
          </Field>

          {multi && (
            <Field label="Onde" required hint="A cliente que escolher este local vê esta data.">
              <select value={placeId} onChange={(e) => { setPlaceId(e.target.value); setTouched(true); }} className="field-input">
                {places.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}
              </select>
            </Field>
          )}

          <div className="grid grid-cols-2 gap-3">
            <Field label="Atende das" required>
              <input
                type="time" required value={start}
                onChange={(e) => { setStart(e.target.value); setTouched(true); }}
                className="field-input num"
              />
            </Field>
            <Field label="Até" required>
              <input
                type="time" required value={end}
                onChange={(e) => { setEnd(e.target.value); setTouched(true); }}
                className="field-input num"
              />
            </Field>
          </div>

          <div className="border-t border-line pt-4 space-y-3">
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0">
                <p className="text-body-sm text-ink">Fazer um intervalo</p>
                <p className="text-caption text-n-500">Almoço ou pausa: ninguém agenda nesse horário.</p>
              </div>
              <Toggle
                checked={hasBreak}
                onChange={(v) => { setHasBreak(v); setTouched(true); }}
                label="Fazer um intervalo neste dia"
              />
            </div>
            {hasBreak && (
              <div className="grid grid-cols-2 gap-3">
                <Field label="Intervalo das">
                  <input
                    type="time" required value={breakStart}
                    onChange={(e) => { setBreakStart(e.target.value); setTouched(true); }}
                    className="field-input num"
                  />
                </Field>
                <Field label="Até">
                  <input
                    type="time" required value={breakEnd}
                    onChange={(e) => { setBreakEnd(e.target.value); setTouched(true); }}
                    className="field-input num"
                  />
                </Field>
              </div>
            )}
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        isOpen={!!toClose}
        title="Fechar este dia extra?"
        description={
          toClose
            ? `A agenda deixa de abrir em ${longDate(toClose.date)}. Quem já agendou nesse dia continua na sua agenda.`
            : ''
        }
        confirmText="Fechar o dia"
        cancelText="Voltar"
        onConfirm={confirmClose}
        onCancel={() => setToClose(null)}
        isLoading={saving}
      />
    </section>
  );
};

export default ExtraDays;
