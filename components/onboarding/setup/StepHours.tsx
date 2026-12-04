'use client';

import React, { useState } from 'react';
import { CalendarCheck, ChevronDown } from 'lucide-react';
import {
  TIME_OPTIONS, WEEKDAY_LONG, WEEKDAY_SHORT, WEEK_ORDER,
  sameHoursEveryDay, shortTime, summarizeWeek, type WeekHours,
} from '@/lib/onboarding/hours';
import { SelectPill, StepTitle, SwitchRow } from './parts';

const TIME_SELECT = TIME_OPTIONS.map((t) => ({ value: t, label: t }));

/**
 * "Quando você atende?" em três perguntas: quais dias, das quantas às
 * quantas, e se para para o almoço. Dia com horário diferente (o sábado que
 * fecha meio-dia) fica escondido atrás de um link — quem precisa acha, quem
 * não precisa não se assusta com sete linhas de horário.
 */
export function StepHours({
  week,
  onChange,
  error,
}: {
  week: WeekHours;
  onChange: (w: WeekHours) => void;
  error?: string | null;
}) {
  const uniform = sameHoursEveryDay(week);
  const [perDay, setPerDay] = useState(!uniform);
  const firstActive = WEEK_ORDER.map((d) => week.days[d]).find((d) => d.active) ?? week.days[1];

  const toggleDay = (d: number) => {
    const days = week.days.map((day, i) => {
      if (i !== d) return day;
      // Dia religado herda o horário dos outros, não o que tinha antes.
      return day.active ? { ...day, active: false } : { active: true, start: firstActive.start, end: firstActive.end };
    });
    onChange({ ...week, days });
  };

  const setAll = (patch: { start?: string; end?: string }) =>
    onChange({ ...week, days: week.days.map((day) => (day.active ? { ...day, ...patch } : day)) });

  const setDay = (d: number, patch: { start?: string; end?: string }) =>
    onChange({ ...week, days: week.days.map((day, i) => (i === d ? { ...day, ...patch } : day)) });

  return (
    <div>
      <StepTitle eyebrow="Seus horários" title="Quando você atende?">
        A cliente só consegue marcar dentro desses horários. Dá para mudar quando quiser.
      </StepTitle>

      <div className="space-y-7">
        <section>
          <h2 className="text-label text-heading mb-3">Em quais dias?</h2>
          <div className="grid grid-cols-7 gap-1.5" role="group" aria-label="Dias de atendimento">
            {WEEK_ORDER.map((d) => {
              const on = week.days[d].active;
              return (
                <button
                  key={d}
                  type="button"
                  aria-pressed={on}
                  aria-label={WEEKDAY_LONG[d]}
                  onClick={() => toggleDay(d)}
                  className={`tap h-14 rounded-control text-body-sm font-bold transition-ui focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-wine-700 ${
                    on
                      ? 'bg-wine-700 text-white shadow-[var(--shadow-wine)]'
                      : 'bg-surface text-n-500 ring-1 ring-inset ring-line hover:ring-line-strong'
                  }`}
                >
                  {WEEKDAY_SHORT[d]}
                </button>
              );
            })}
          </div>
        </section>

        {!perDay ? (
          <section>
            <h2 className="text-label text-heading mb-3">Que horas?</h2>
            <div className="flex items-center gap-3">
              <SelectPill size="lg" label="Começo do expediente" value={firstActive.start} onChange={(v) => setAll({ start: v })} options={TIME_SELECT} className="flex-1" />
              <span className="shrink-0 text-body text-n-500">até</span>
              <SelectPill size="lg" label="Fim do expediente" value={firstActive.end} onChange={(v) => setAll({ end: v })} options={TIME_SELECT} className="flex-1" />
            </div>
            <button
              type="button"
              onClick={() => setPerDay(true)}
              className="mt-3 inline-flex items-center gap-1 text-body-sm font-semibold text-wine-600 hover:text-wine-700 transition-ui rounded-chip focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-wine-700"
            >
              Algum dia tem horário diferente? <ChevronDown className="h-4 w-4" aria-hidden />
            </button>
          </section>
        ) : (
          <section>
            <h2 className="text-label text-heading mb-3">Que horas, em cada dia?</h2>
            <ul className="rounded-surface bg-surface ring-1 ring-inset ring-line divide-y divide-line">
              {WEEK_ORDER.filter((d) => week.days[d].active).map((d) => (
                <li key={d} className="flex items-center gap-2 px-3 py-2.5">
                  <span className="w-[4.5rem] shrink-0 text-body-sm font-semibold text-heading">{WEEKDAY_LONG[d]}</span>
                  <SelectPill label={`Começo — ${WEEKDAY_LONG[d]}`} value={week.days[d].start} onChange={(v) => setDay(d, { start: v })} options={TIME_SELECT} className="flex-1 min-w-0" />
                  <span className="shrink-0 text-caption text-n-500">até</span>
                  <SelectPill label={`Fim — ${WEEKDAY_LONG[d]}`} value={week.days[d].end} onChange={(v) => setDay(d, { end: v })} options={TIME_SELECT} className="flex-1 min-w-0" />
                </li>
              ))}
            </ul>
            {uniform && (
              <button
                type="button"
                onClick={() => setPerDay(false)}
                className="mt-3 text-body-sm font-semibold text-wine-600 hover:text-wine-700 transition-ui rounded-chip focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-wine-700"
              >
                Voltar para o mesmo horário todo dia
              </button>
            )}
          </section>
        )}

        <section className="space-y-3">
          <SwitchRow
            checked={week.lunch.on}
            onChange={(on) => onChange({ ...week, lunch: { ...week.lunch, on } })}
            title="Paro para almoçar"
            hint="Esse intervalo fica fechado para agendamento."
          />
          {week.lunch.on && (
            <div className="flex items-center gap-3">
              <SelectPill label="Começo do almoço" value={week.lunch.start} onChange={(v) => onChange({ ...week, lunch: { ...week.lunch, start: v } })} options={TIME_SELECT} className="flex-1" />
              <span className="shrink-0 text-body-sm text-n-500">até</span>
              <SelectPill label="Fim do almoço" value={week.lunch.end} onChange={(v) => onChange({ ...week, lunch: { ...week.lunch, end: v } })} options={TIME_SELECT} className="flex-1" />
            </div>
          )}
        </section>

        {error ? (
          <p role="alert" className="text-body-sm font-semibold text-danger">{error}</p>
        ) : (
          <div className="flex gap-3 rounded-surface bg-wine-50/70 p-4">
            <CalendarCheck className="h-5 w-5 shrink-0 text-wine-700 mt-0.5" aria-hidden />
            <p className="text-body-sm text-n-700 leading-relaxed">
              <span className="font-semibold text-heading">Suas clientes vão poder marcar: </span>
              {summarizeWeek(week)}
              {week.lunch.on && `. Fechado das ${shortTime(week.lunch.start)} às ${shortTime(week.lunch.end)} para o almoço`}.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
