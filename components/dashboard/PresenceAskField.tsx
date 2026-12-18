'use client';

import React, { useMemo, useSyncExternalStore } from 'react';
import { Check, CornerUpLeft } from 'lucide-react';
import { fillTemplate } from '@/lib/whatsapp';
import {
  PRESENCE_BUTTON_LABEL,
  RESCHEDULE_BUTTON_LABEL,
  withPresenceButton,
  withPresenceLink,
} from '@/lib/appointments/presence';
import type { PresenceAskMode } from '@/lib/appointments/reception-settings';

/**
 * PEDIR A CONFIRMAÇÃO DE PRESENÇA — dentro do cartão "Lembrete — dia anterior".
 *
 * Mora aqui de propósito: o pedido não é uma mensagem à parte, ele vai DENTRO
 * deste lembrete. Com a opção no mesmo cartão do texto e do horário de envio,
 * não existe um jeito de sair duas mensagens para o cliente na véspera — nem
 * de ligar o pedido com o lembrete desligado sem ver o aviso.
 *
 * A prévia usa as mesmas funções do envio (lib/appointments/presence), então
 * o que aparece aqui é o que sai.
 */

const MODES: Array<{ key: PresenceAskMode; label: string; hint: string }> = [
  { key: 'off', label: 'Não pedir', hint: 'O lembrete sai só com o seu texto.' },
  { key: 'link', label: 'Com link', hint: 'O lembrete termina com um link para o cliente confirmar.' },
  { key: 'buttons', label: 'Com botões', hint: 'Botões na própria conversa do WhatsApp. O link vai junto.' },
];

const SITE = (process.env.NEXT_PUBLIC_APP_URL || 'https://www.lumepage.com.br').replace(/\/+$/, '');
/** Só para a prévia: o link de verdade é único por horário e montado no envio. */
const SAMPLE_LINK = `${SITE}/presenca/…`;

const dateBR = (d: Date) =>
  `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;

/** A data de exemplo ("amanhã"), lida no aparelho. O servidor não sabe em que dia o aparelho está. */
const noSubscription = () => () => {};
const tomorrowBR = () => {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return dateBR(d);
};
const noDate = () => '';

interface PresenceAskFieldProps {
  mode: PresenceAskMode;
  onModeChange: (mode: PresenceAskMode) => void;
  reschedule: boolean;
  onRescheduleChange: (value: boolean) => void;
  /** O texto do lembrete, como está escrito no campo acima. */
  message: string;
  /** Nome que entra em {profissional} na prévia. */
  professionalName?: string | null;
  /** Variáveis criadas pela conta ({instagram}, …). */
  customVariables?: Record<string, string> | null;
}

export function PresenceAskField({
  mode, onModeChange, reschedule, onRescheduleChange, message, professionalName, customVariables,
}: PresenceAskFieldProps) {
  // A data de exemplo só entra no aparelho: o servidor (UTC) e ele podem estar
  // em dias diferentes perto da meia-noite.
  const tomorrow = useSyncExternalStore(noSubscription, tomorrowBR, noDate);

  const preview = useMemo(() => {
    const text = fillTemplate(message, {
      nome: 'Ana',
      servico: 'Corte',
      data: tomorrow,
      horario: '14:00',
      profissional: (professionalName || '').trim(),
      preco: 'R$ 60,00',
      forma_pagamento: 'Pix',
      local: 'Rua das Flores, 120',
    }, customVariables);
    if (mode === 'buttons') return withPresenceButton(text, SAMPLE_LINK, { reschedule });
    if (mode === 'link') return withPresenceLink(text, SAMPLE_LINK);
    return text;
  }, [message, mode, reschedule, tomorrow, professionalName, customVariables]);

  const [before, after] = preview.includes(SAMPLE_LINK)
    ? [preview.slice(0, preview.indexOf(SAMPLE_LINK)), preview.slice(preview.indexOf(SAMPLE_LINK) + SAMPLE_LINK.length)]
    : [preview, ''];

  return (
    <div className="space-y-3 rounded-xl bg-surface-2/70 p-3.5">
      <div>
        <p className="text-caption font-bold text-n-700">Pedir confirmação de presença</p>
        <p className="text-caption text-n-600">
          Vai dentro deste mesmo lembrete. O cliente recebe uma mensagem só.
        </p>
      </div>

      {/* Três cartões em vez de um seletor de uma linha: no celular os três
          cabem inteiros, e cada um já diz o que faz. */}
      <div role="radiogroup" aria-label="Pedir confirmação de presença" className="grid gap-2 sm:grid-cols-3">
        {MODES.map((m) => {
          const active = m.key === mode;
          return (
            <button
              key={m.key}
              // Dentro do formulário das mensagens: sem isto, escolher salvaria tudo.
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => onModeChange(m.key)}
              className={`tap flex items-start gap-2.5 rounded-xl px-3 py-2.5 text-left transition-ui focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-wine-700 ${
                active ? 'bg-accent-soft ring-1 ring-inset ring-wine-700/35' : 'bg-surface ring-1 ring-inset ring-line hover:bg-n-25'
              }`}
            >
              <span
                className={`mt-0.5 grid h-[18px] w-[18px] shrink-0 place-items-center rounded-full ${
                  active ? 'bg-wine-700 text-white' : 'ring-1 ring-inset ring-line-strong'
                }`}
                aria-hidden
              >
                {active && <Check className="h-3 w-3" strokeWidth={3} />}
              </span>
              <span className="min-w-0">
                <span className={`block text-label ${active ? 'text-wine-700' : 'text-heading'}`}>{m.label}</span>
                <span className="block text-caption text-n-600">{m.hint}</span>
              </span>
            </button>
          );
        })}
      </div>

      {mode === 'link' && (
        <p className="text-caption text-n-600">
          O cliente abre o link, toca em &quot;Confirmar presença&quot; e o horário aparece como &quot;Cliente
          confirmou&quot; na sua agenda.
        </p>
      )}
      {mode === 'buttons' && (
        <p className="text-caption text-n-600">
          Um toque em &quot;Confirmar presença&quot; e o horário aparece como &quot;Cliente confirmou&quot; na sua
          agenda. O link continua na mensagem, para o celular em que o botão não aparecer.
        </p>
      )}

      {mode !== 'off' && (
        <div className="flex items-start gap-2.5">
          <input
            type="checkbox"
            id="presenceAskReschedule"
            checked={reschedule}
            onChange={(e) => onRescheduleChange(e.target.checked)}
            className="h-4.5 w-4.5 mt-0.5 shrink-0 rounded-sm border-n-200 accent-wine-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-wine-700 cursor-pointer"
          />
          <label htmlFor="presenceAskReschedule" className="cursor-pointer">
            <span className="text-caption font-bold text-n-700 block">Deixar o cliente reagendar por ali</span>
            <span className="text-caption text-n-600 block">
              {mode === 'buttons'
                ? 'A mensagem leva também o botão "Reagendar".'
                : 'A página do link ganha a opção "Reagendar".'}{' '}
              Se ele pedir, o horário é cancelado na hora, a vaga volta para a agenda, o seu celular recebe o aviso
              e ele recebe só o link da sua agenda para marcar outro.
            </span>
          </label>
        </div>
      )}

      {mode !== 'off' && (
        <div>
          <p className="mb-1.5 text-caption font-medium text-n-600">Como o cliente recebe</p>
          <div className="rounded-xl bg-n-150 p-3" aria-label="Prévia do lembrete">
            <div className="max-w-[340px]">
              <div className="rounded-xl rounded-tl-sm bg-surface px-3 py-2 shadow-soft">
                <p className="whitespace-pre-wrap break-words text-label text-heading">
                  {before}
                  {preview.includes(SAMPLE_LINK) && (
                    <span className="text-wine-700 underline decoration-1 underline-offset-2">{SAMPLE_LINK}</span>
                  )}
                  {after}
                </p>
              </div>
              {mode === 'buttons' && (
                <div className="mt-1 space-y-1">
                  {[PRESENCE_BUTTON_LABEL, ...(reschedule ? [RESCHEDULE_BUTTON_LABEL] : [])].map((label) => (
                    <div
                      key={label}
                      className="flex items-center justify-center gap-1.5 rounded-xl bg-surface px-3 py-2 text-label font-semibold text-wine-700 shadow-soft"
                    >
                      <CornerUpLeft className="h-4 w-4" aria-hidden />
                      {label}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
          <p className="mt-1.5 text-caption text-n-500">
            Exemplo com um cliente inventado. No envio, entram os dados de cada horário e um link só dele.
          </p>
        </div>
      )}

      {mode !== 'off' && (
        <p className="text-caption text-n-500">
          {mode === 'buttons'
            ? 'Os botões saem no lembrete automático, com o WhatsApp conectado. O botão "Enviar lembrete" da agenda leva o link.'
            : 'O botão "Enviar lembrete" da agenda também leva o link.'}
        </p>
      )}
    </div>
  );
}

export default PresenceAskField;
