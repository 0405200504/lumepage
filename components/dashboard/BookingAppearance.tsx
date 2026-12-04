'use client';

import React, { useMemo } from 'react';
import { Check } from 'lucide-react';
import { bookingColorVars, parseHex, satinStops, BOOKING_DEFAULT_COLOR } from '@/lib/booking/color';
import { BOOKING_FONTS, bookingFontVars, getBookingFont } from '@/lib/booking/fonts';

/**
 * Aparência da tela de agendamento: a cor e a letra que a cliente vê.
 *
 * UMA cor basta. Dela saem o tecido do topo (o mesmo cetim do Início do
 * painel, recolorido), os botões e os destaques; cor clara vira tecido claro
 * com texto escuro, sem a profissional precisar pensar em contraste.
 */

const PRESETS: { name: string; hex: string }[] = [
  { name: 'Vinho', hex: '#6B1525' },
  { name: 'Rosa', hex: '#C2185B' },
  { name: 'Rosé', hex: '#F2B8C6' },
  { name: 'Nude', hex: '#D2AB94' },
  { name: 'Dourado', hex: '#C9A227' },
  { name: 'Terracota', hex: '#B5543A' },
  { name: 'Verde', hex: '#0F6B4F' },
  { name: 'Petróleo', hex: '#0E5C6B' },
  { name: 'Marinho', hex: '#14213D' },
  { name: 'Lilás', hex: '#B39DDB' },
  { name: 'Roxo', hex: '#6A3FA0' },
  { name: 'Preto', hex: '#141414' },
];

export const BookingAppearance: React.FC<{
  brandName: string;
  bio?: string | null;
  color: string;
  font: string;
  onColorChange: (hex: string) => void;
  onFontChange: (id: string) => void;
}> = ({ brandName, bio, color, font, onColorChange, onFontChange }) => {
  const valid = parseHex(color);
  const current = valid ?? BOOKING_DEFAULT_COLOR;
  const light = useMemo(() => satinStops(current).light, [current]);
  const preview = useMemo(
    () => ({ ...bookingColorVars(current), ...bookingFontVars(font) }) as React.CSSProperties,
    [current, font],
  );
  const name = brandName.trim() || 'Sua marca';

  // As quebras medem a LARGURA DO CARTÃO (container query), não a da janela:
  // nos Ajustes o cartão divide a tela com o menu e a lista de abas.
  return (
    <div className="@container">
    <div className="grid gap-8 @4xl:grid-cols-[minmax(0,1fr)_20rem] @4xl:gap-10">
      {/* Só os títulos das duplas: é o que aparece nos cartões de escolha. */}
      {BOOKING_FONTS.filter((f) => f.href).map((f) => (
        <link key={f.id} rel="stylesheet" href={f.href} />
      ))}

      <div className="@container min-w-0 space-y-8">
        <section>
          <h4 className="text-label text-heading">Cor</h4>
          <p className="mt-1 text-caption text-n-600">
            Escolha uma cor só. O tecido do topo, os botões e os destaques saem dela.
          </p>

          <div className="mt-4 flex flex-wrap gap-2.5" role="group" aria-label="Cores prontas">
            {PRESETS.map((p) => {
              const on = current === p.hex;
              return (
                <button
                  key={p.hex}
                  type="button"
                  title={p.name}
                  aria-label={p.name}
                  aria-pressed={on}
                  onClick={() => onColorChange(p.hex)}
                  className={`grid h-11 w-11 place-items-center rounded-full transition-ui cursor-pointer ${
                    on ? 'ring-2 ring-heading ring-offset-2 ring-offset-surface' : 'ring-1 ring-inset ring-black/10 hover:scale-105'
                  }`}
                  style={{ backgroundColor: p.hex, color: satinStops(p.hex).light ? '#1C191A' : '#FFFFFF' }}
                >
                  {on && <Check className="h-4 w-4" strokeWidth={2.25} aria-hidden />}
                </button>
              );
            })}
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2.5">
            <label className="relative grid h-11 w-11 shrink-0 cursor-pointer place-items-center overflow-hidden rounded-full ring-1 ring-inset ring-black/10" style={{ backgroundColor: current }}>
              <span className="sr-only">Escolher outra cor</span>
              <input
                type="color"
                value={current.toLowerCase()}
                onChange={(e) => onColorChange(e.target.value.toUpperCase())}
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
              />
            </label>
            <input
              type="text"
              value={color}
              onChange={(e) => onColorChange(e.target.value)}
              aria-label="Código da cor"
              aria-invalid={valid ? undefined : 'true'}
              spellCheck={false}
              maxLength={7}
              className="field-input max-w-[9.5rem] uppercase tabular-nums"
            />
            <p className="basis-full text-caption text-n-500 sm:basis-auto">Outra cor: toque no círculo ou digite o código.</p>
          </div>
          {!valid && <p className="mt-2 text-caption text-danger">Código de cor incompleto. Use o formato #6B1525.</p>}
          {valid && light && (
            <p className="mt-2 text-caption text-n-600">Cor clara: o tecido fica claro e o texto, escuro, para continuar fácil de ler.</p>
          )}
        </section>

        <section>
          <h4 className="text-label text-heading">Letra</h4>
          <p className="mt-1 text-caption text-n-600">
            Cada opção já vem combinada: uma letra para os títulos e outra para o texto.
          </p>

          <div className="mt-4 grid grid-cols-2 gap-2.5 @2xl:grid-cols-4" role="group" aria-label="Letras">
            {BOOKING_FONTS.map((f) => {
              const on = getBookingFont(font).id === f.id;
              return (
                <button
                  key={f.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => onFontChange(f.id)}
                  className={`min-w-0 rounded-2xl px-4 py-3.5 text-left transition-ui cursor-pointer ${
                    on ? 'bg-accent-soft ring-1 ring-inset ring-wine-700/45' : 'bg-surface-2 hover:bg-surface-3'
                  }`}
                >
                  <span
                    className="block text-heading"
                    style={{
                      fontFamily: f.titleStack,
                      fontWeight: f.titleWeight,
                      letterSpacing: f.titleTracking,
                      fontSize: `${1.75 * f.titleScale}rem`,
                      lineHeight: 1.1,
                    }}
                    aria-hidden
                  >
                    Aa
                  </span>
                  <span className="mt-2 block text-body-sm font-semibold text-heading">{f.name}</span>
                  <span className="block text-caption text-n-600">{f.mood}</span>
                </button>
              );
            })}
          </div>
        </section>
      </div>

      {/* Prévia: um recorte da tela que a cliente vê, na cor e na letra escolhidas. */}
      <div className="min-w-0 max-w-[22rem]">
        <p className="text-caption font-semibold text-n-600">Como a cliente vê</p>
        <div className="booking-root mt-3 rounded-hero bg-bg p-2.5" style={preview} aria-hidden>
          {getBookingFont(font).href && <link rel="stylesheet" href={getBookingFont(font).href} />}
          <div className="surface-cetim rounded-[1.375rem] p-4">
            <div className="flex items-center gap-3">
              <span className="bk-glass bk-title grid h-11 w-11 shrink-0 place-items-center rounded-2xl text-body">
                {name.substring(0, 2).toUpperCase()}
              </span>
              <span className="min-w-0">
                <span className="bk-title bk-brand-sm block truncate">{name}</span>
                <span className="mt-0.5 block truncate text-caption opacity-80">{bio?.trim() || 'Agende seu horário em poucos toques.'}</span>
              </span>
            </div>
          </div>
          <div className="card mt-2.5 p-4">
            <p className="text-caption text-faint">Etapa 2 de 4</p>
            <p className="bk-title bk-brand-sm text-heading">Escolha o dia e o horário</p>
            <div className="mt-3 grid grid-cols-3 gap-2">
              {['09:00', '10:30', '14:00'].map((t, i) => (
                <span
                  key={t}
                  className={`grid h-10 place-items-center rounded-full text-body-sm font-semibold tabular-nums ${
                    i === 1 ? 'bg-accent text-on-accent' : 'bg-surface-2 text-heading'
                  }`}
                >
                  {t}
                </span>
              ))}
            </div>
            <div className="mt-4 flex items-center justify-between gap-3">
              <span>
                <span className="block text-caption text-muted">Total</span>
                <span className="bk-title bk-price block text-heading">R$ 150,00</span>
              </span>
              <span className="grid h-11 place-items-center rounded-full bg-accent px-5 text-body-sm font-semibold text-on-accent">Continuar</span>
            </div>
          </div>
        </div>
      </div>
    </div>
    </div>
  );
};

export default BookingAppearance;
