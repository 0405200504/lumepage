'use client';

import React, { useRef, useState } from 'react';
import {
  CalendarClock, Check, CircleCheck, CircleHelp, Copy, ExternalLink, Eye, Globe, ImagePlus, Loader2,
  Palette, Quote, Scissors, Smartphone, LayoutTemplate, ListChecks, Type,
} from 'lucide-react';
import { brl } from '@/lib/onboarding/money';
import { getLook, resolveLook } from '@/lib/site/looks';
import { getPalette } from '@/lib/site/palettes';
import { getFontPair } from '@/lib/site/fonts';
import { LookThumb } from '@/components/site/editor/LookPicker';
import { FontCard, FontSampleStyles, PaletteCard } from '@/components/site/editor/StylePickers';
import { WEEK_ORDER, WEEKDAY_LONG, shortTime, type WeekHours } from '@/lib/onboarding/hours';
import { HowToList } from '../setup/parts';
import type { AnaCard, AnaCardStatus } from './types';

/**
 * Os cartões de conferência da Ana. Cada um mostra, do jeito que vai ficar,
 * o que ela entendeu — e só grava depois do "Pode salvar". Letra grande,
 * botão grande, uma decisão por cartão (ver parts.tsx: quem tem dificuldade
 * com sistema erra o dedo e desiste na terceira vez).
 */

/** 30 → "30 min" · 60 → "1h" · 90 → "1h30". */
export function durationLabel(min: number): string {
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h}h${String(m).padStart(2, '0')}` : `${h}h`;
}

/** "Terça a sexta · 9h às 19h" — dias seguidos com o mesmo horário juntos. */
export function weekRows(week: WeekHours): { label: string; hours: string }[] {
  const groups: { days: number[]; start: string; end: string }[] = [];
  for (const d of WEEK_ORDER) {
    const day = week.days[d];
    if (!day.active) continue;
    const last = groups[groups.length - 1];
    const prev = last?.days[last.days.length - 1];
    const seguido = last && WEEK_ORDER.indexOf(d) === WEEK_ORDER.indexOf(prev!) + 1;
    if (last && seguido && last.start === day.start && last.end === day.end) last.days.push(d);
    else groups.push({ days: [d], start: day.start, end: day.end });
  }
  const nome = (d: number) => WEEKDAY_LONG[d].toLowerCase();
  const rows = groups.map((g) => {
    const first = WEEKDAY_LONG[g.days[0]];
    const label = g.days.length === 1 ? first
      : g.days.length === 2 ? `${first} e ${nome(g.days[1])}`
      : `${first} a ${nome(g.days[g.days.length - 1])}`;
    return { label, hours: `${shortTime(g.start)} às ${shortTime(g.end)}` };
  });
  const fechados = WEEK_ORDER.filter((d) => !week.days[d].active);
  if (fechados.length) {
    const lista = fechados.map(nome);
    const texto = lista.length === 1 ? lista[0] : `${lista.slice(0, -1).join(', ')} e ${lista[lista.length - 1]}`;
    rows.push({ label: texto.charAt(0).toUpperCase() + texto.slice(1), hours: 'Fechado' });
  }
  return rows;
}

// ── Casca comum ──────────────────────────────────────────────────────────────

function Shell({
  icon, title, status, children, footer,
}: {
  icon: React.ReactNode;
  title: string;
  status: AnaCardStatus;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  const replaced = status === 'replaced';
  return (
    <div
      className={`rounded-surface bg-surface shadow-[var(--shadow-sm)] ring-1 ring-inset ring-line overflow-hidden transition-opacity duration-300 ${replaced ? 'opacity-50' : ''}`}
    >
      <div className="flex items-center gap-2 px-4 pt-4 text-caption font-semibold text-n-500">
        <span className="text-wine-700" aria-hidden>{icon}</span>
        {title}
        {replaced && <span className="ml-auto font-medium text-n-400">Atualizado logo abaixo</span>}
      </div>
      <div className="px-4 pt-2 pb-4">{children}</div>
      {footer && !replaced && <div className="border-t border-line px-4 py-3">{footer}</div>}
    </div>
  );
}

/** Rodapé de conferência: "Pode salvar" grande + "Mudar algo" ao lado. */
function ConfirmFooter({
  status, confirmLabel, savedLabel, onConfirm, onChange, changeLabel = 'Mudar algo',
}: {
  status: AnaCardStatus;
  confirmLabel: string;
  savedLabel: string;
  onConfirm: () => void;
  onChange: () => void;
  changeLabel?: string;
}) {
  if (status === 'saved') {
    return (
      <p className="flex items-center gap-1.5 text-body-sm font-semibold text-success animate-fade-in">
        <CircleCheck className="h-[18px] w-[18px]" aria-hidden /> {savedLabel}
      </p>
    );
  }
  if (status === 'saving') {
    return (
      <p className="flex items-center gap-2 text-body-sm font-semibold text-n-500" aria-live="polite">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Salvando…
      </p>
    );
  }
  return (
    <div className="flex gap-2">
      <button
        type="button"
        onClick={onConfirm}
        className="tap flex-1 h-12 inline-flex items-center justify-center gap-2 rounded-full bg-wine-700 text-white text-body-sm font-bold shadow-[var(--shadow-wine)] hover:bg-wine-800 transition-ui focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-wine-700"
      >
        <Check className="h-[18px] w-[18px]" aria-hidden /> {confirmLabel}
      </button>
      <button
        type="button"
        onClick={onChange}
        className="tap h-12 px-5 rounded-full text-body-sm font-semibold text-heading ring-1 ring-inset ring-line-strong/70 hover:bg-n-25 transition-ui focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-wine-700"
      >
        {changeLabel}
      </button>
    </div>
  );
}

// ── Cartões ──────────────────────────────────────────────────────────────────

export function AnaCardView({
  card, status, onConfirm, onChange, onPick, onPhotos, onPreview, onFinish,
}: {
  card: AnaCard;
  status: AnaCardStatus;
  onConfirm: () => void;
  onChange: () => void;
  /** Toque numa opção (modelo, cor, letra). */
  onPick: (value: string) => void;
  onPhotos: (files: File[]) => void;
  /** Abre a prévia da página (no celular, onde ela não fica ao lado). */
  onPreview: () => void;
  onFinish: () => void;
}) {
  switch (card.kind) {
    case 'services':
      return (
        <Shell icon={<Scissors className="h-4 w-4" />} title="Seus serviços" status={status}
          footer={<ConfirmFooter status={status} confirmLabel="Pode salvar" savedLabel="Serviços salvos" onConfirm={onConfirm} onChange={onChange} />}
        >
          <ul className="divide-y divide-line">
            {card.items.map((s) => (
              <li key={s.name} className="flex items-center gap-3 py-2.5">
                <span className="min-w-0 flex-1">
                  <span className="block text-body font-semibold text-heading truncate">{s.name}</span>
                  <span className="block text-caption text-n-500">{durationLabel(s.durationMinutes)}</span>
                </span>
                <span className="shrink-0 text-body font-bold text-heading tabular-nums">{brl(s.priceCents)}</span>
              </li>
            ))}
          </ul>
        </Shell>
      );

    case 'hours': {
      const rows = weekRows(card.week);
      return (
        <Shell icon={<CalendarClock className="h-4 w-4" />} title="Quando você atende" status={status}
          footer={<ConfirmFooter status={status} confirmLabel="Pode salvar" savedLabel="Horários salvos" onConfirm={onConfirm} onChange={onChange} />}
        >
          <ul className="divide-y divide-line">
            {rows.map((r) => (
              <li key={r.label} className="flex items-center gap-3 py-2.5">
                <span className="min-w-0 flex-1 text-body font-semibold text-heading">{r.label}</span>
                <span className={`shrink-0 text-body tabular-nums ${r.hours === 'Fechado' ? 'text-n-400' : 'font-semibold text-heading'}`}>{r.hours}</span>
              </li>
            ))}
          </ul>
          {card.week.lunch.on && (
            <p className="mt-2 rounded-xl bg-n-50 px-3 py-2 text-body-sm text-n-600">
              Pausa para o almoço das {shortTime(card.week.lunch.start)} às {shortTime(card.week.lunch.end)}: ninguém consegue marcar nesse horário.
            </p>
          )}
        </Shell>
      );
    }

    case 'photos':
      return <PhotosCard min={card.min} max={card.max} status={status} onPhotos={onPhotos} />;

    case 'looks':
      return <LooksCard card={card} status={status} onPick={onPick} onConfirm={onConfirm} onChange={onChange} />;

    case 'style':
      return <StyleCard card={card} status={status} onPick={onPick} onConfirm={onConfirm} onChange={onChange} />;

    case 'texts':
      return (
        <Shell icon={<Type className="h-4 w-4" />} title="Textos da página" status={status}
          footer={<ConfirmFooter status={status} confirmLabel="Pode usar" savedLabel="Textos na página" onConfirm={onConfirm} onChange={onChange} />}
        >
          <dl className="space-y-3">
            <div>
              <dt className="text-caption font-semibold text-n-500">Frase da capa</dt>
              <dd className="text-body font-semibold text-heading">{card.headline}</dd>
              <dd className="text-body-sm text-n-600">{card.subheadline}</dd>
            </div>
            <div>
              <dt className="text-caption font-semibold text-n-500">Sobre você</dt>
              <dd className="text-body-sm text-n-700 whitespace-pre-line">{card.about}</dd>
            </div>
          </dl>
        </Shell>
      );

    case 'service-texts':
      return (
        <Shell icon={<Scissors className="h-4 w-4" />} title="Explicação de cada serviço" status={status}
          footer={<ConfirmFooter status={status} confirmLabel="Pode usar" savedLabel="Explicações na página" onConfirm={onConfirm} onChange={onChange} />}
        >
          <ul className="divide-y divide-line">
            {card.items.map((s) => (
              <li key={s.name} className="py-2.5">
                <div className="flex items-baseline gap-3">
                  <span className="min-w-0 flex-1 text-body font-semibold text-heading">{s.name}</span>
                  <span className="shrink-0 text-body-sm font-semibold text-heading tabular-nums">{brl(s.priceCents)}</span>
                </div>
                <p className="mt-0.5 text-body-sm text-n-600 leading-relaxed">{s.description}</p>
                <p className="mt-0.5 text-caption text-n-400">{durationLabel(s.durationMinutes)}</p>
              </li>
            ))}
          </ul>
        </Shell>
      );

    case 'testimonials':
      return (
        <Shell icon={<Quote className="h-4 w-4" />} title="Depoimentos de clientes" status={status}
          footer={card.items.length ? (
            <ConfirmFooter status={status} confirmLabel="Pode colocar" savedLabel="Depoimentos na página" onConfirm={onConfirm} onChange={onChange} />
          ) : undefined}
        >
          {card.items.length === 0 ? (
            <p className="text-body-sm text-n-600">
              Print da conversa no WhatsApp ou de um comentário no Instagram. Eu leio e coloco só o primeiro nome do cliente.
            </p>
          ) : (
            <ul className="space-y-2">
              {card.items.map((t, i) => (
                <li key={i} className="rounded-xl bg-n-50 px-3.5 py-3">
                  <p className="text-body-sm text-heading leading-relaxed">“{t.text}”</p>
                  <p className="mt-1 text-caption font-semibold text-n-500">
                    {t.name}{t.fromPrint ? <span className="font-normal text-n-400"> · lido do print</span> : null}
                  </p>
                </li>
              ))}
            </ul>
          )}
          {status === 'pending' && (
            <FilePick
              label={card.items.length ? 'Mandar outro print' : 'Mandar print'}
              primary={!card.items.length}
              onFiles={onPhotos}
            />
          )}
        </Shell>
      );

    case 'faq':
      return (
        <Shell icon={<CircleHelp className="h-4 w-4" />} title="Dúvidas dos clientes" status={status}
          footer={<ConfirmFooter status={status} confirmLabel="Pode usar" savedLabel="Dúvidas na página" onConfirm={onConfirm} onChange={onChange} />}
        >
          <dl className="space-y-2.5">
            {card.items.map((f) => (
              <div key={f.question}>
                <dt className="text-body-sm font-semibold text-heading">{f.question}</dt>
                <dd className="text-body-sm text-n-600">{f.answer}</dd>
              </div>
            ))}
          </dl>
        </Shell>
      );

    case 'page':
      return (
        <Shell icon={<ListChecks className="h-4 w-4" />} title="Sua página, antes de publicar" status={status}
          footer={<ConfirmFooter status={status} confirmLabel="Pode publicar" savedLabel="Página publicada" onConfirm={onConfirm} onChange={onChange} />}
        >
          <div className="flex items-center gap-3 rounded-xl p-3" style={{ background: card.swatch.background, color: card.swatch.foreground }}>
            <span className="h-9 w-9 shrink-0 rounded-full" style={{ background: card.swatch.primary }} aria-hidden />
            <span className="min-w-0">
              <span className="block text-caption opacity-70">Modelo</span>
              <span className="block text-body font-bold truncate">{card.lookName}</span>
            </span>
          </div>
          <ul className="mt-3 space-y-1.5">
            {card.checks.map((c) => (
              <li key={c.label} className="flex items-start gap-2.5 text-body-sm">
                <span className={`mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${c.ok ? 'bg-success/15 text-success' : 'bg-n-100 text-n-400'}`} aria-hidden>
                  {c.ok ? <Check className="h-3.5 w-3.5" /> : <span className="h-1.5 w-1.5 rounded-full bg-current" />}
                </span>
                <span className={c.ok ? 'text-heading' : 'text-n-500'}>{c.label}</span>
              </li>
            ))}
          </ul>
          <button
            type="button"
            onClick={onPreview}
            className="lg:hidden tap mt-4 w-full h-11 inline-flex items-center justify-center gap-1.5 rounded-full bg-n-50 text-body-sm font-semibold text-heading hover:bg-n-100 transition-ui"
          >
            <Eye className="h-4 w-4" aria-hidden /> Ver a página inteira
          </button>
        </Shell>
      );

    case 'published':
      return <PublishedCard url={card.url} />;

    case 'whatsapp':
      return (
        <Shell icon={<Smartphone className="h-4 w-4" />} title="Conectar o WhatsApp" status={status}
          footer={status === 'connected' ? (
            <p className="flex items-center gap-1.5 text-body-sm font-semibold text-success animate-fade-in">
              <CircleCheck className="h-[18px] w-[18px]" aria-hidden /> WhatsApp conectado
            </p>
          ) : (
            <p className="flex items-center gap-2 text-body-sm font-semibold text-n-500" aria-live="polite">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Esperando você digitar o código…
            </p>
          )}
        >
          <p className="text-body-sm text-n-600">No celular com o número {card.phone}:</p>
          <div className="mt-3">
            <HowToList steps={[
              <>Abra o <b className="text-heading">WhatsApp</b> e toque nos <b className="text-heading">três pontinhos</b> (no iPhone, em <b className="text-heading">Configurações</b>).</>,
              <>Toque em <b className="text-heading">Dispositivos conectados</b> e depois em <b className="text-heading">Conectar dispositivo</b>.</>,
              <>Toque em <b className="text-heading">Conectar com número de telefone</b> e digite o código:</>,
            ]} />
          </div>
          <p className="mt-3 rounded-xl bg-n-50 py-3 text-center text-[1.75rem] font-bold tracking-[0.18em] text-heading tabular-nums select-all">
            {card.code}
          </p>
        </Shell>
      );

    case 'done':
      return (
        <div className="rounded-surface surface-satin text-white p-5 shadow-[var(--shadow-lg)] overflow-hidden">
          <p className="relative z-10 text-h3 font-bold">Tudo pronto!</p>
          <ul className="relative z-10 mt-3 space-y-2">
            {card.checks.map((c) => (
              <li key={c.label} className="flex items-center gap-2.5 text-body">
                <span className={`inline-flex h-6 w-6 items-center justify-center rounded-full ${c.ok ? 'bg-white text-wine-800' : 'bg-white/15 text-white/60'}`} aria-hidden>
                  {c.ok ? <Check className="h-4 w-4" /> : <span className="h-1.5 w-1.5 rounded-full bg-current" />}
                </span>
                <span className={c.ok ? '' : 'text-white/70'}>{c.label}</span>
              </li>
            ))}
          </ul>
          <div className="relative z-10 mt-5 flex flex-col gap-2">
            <CopyButton url={card.url} variant="light" />
            <button
              type="button"
              onClick={onFinish}
              className="tap h-12 rounded-full text-body-sm font-semibold text-white ring-1 ring-inset ring-white/30 hover:bg-white/10 transition-ui"
            >
              Ir para o painel
            </button>
          </div>
        </div>
      );
  }
}

function PhotosCard({ min, max, status, onPhotos }: { min: number; max: number; status: AnaCardStatus; onPhotos: (files: File[]) => void }) {
  return (
    <Shell icon={<ImagePlus className="h-4 w-4" />} title="Fotos do seu trabalho" status={status}>
      <p className="text-body-sm text-n-600">
        De {min} a {max} fotos. Pode mandar direto da galeria: eu deixo leves antes de subir.
      </p>
      {status === 'saved' ? (
        <p className="mt-3 flex items-center gap-1.5 text-body-sm font-semibold text-success">
          <CircleCheck className="h-[18px] w-[18px]" aria-hidden /> Fotos recebidas
        </p>
      ) : status === 'info' ? (
        <p className="mt-3 text-body-sm font-semibold text-n-500">Fica para depois.</p>
      ) : (
        <FilePick label="Escolher fotos" primary multiple max={max} onFiles={onPhotos} />
      )}
    </Shell>
  );
}

/** Botão grande que abre a galeria do aparelho. */
function FilePick({ label, primary = false, multiple = false, max = 9, onFiles }: {
  label: string; primary?: boolean; multiple?: boolean; max?: number; onFiles: (files: File[]) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <button
        type="button"
        onClick={() => input.current?.click()}
        className={`tap mt-3 w-full h-12 inline-flex items-center justify-center gap-2 rounded-full text-body-sm font-bold transition-ui ${
          primary
            ? 'bg-wine-700 text-white shadow-[var(--shadow-wine)] hover:bg-wine-800'
            : 'text-heading ring-1 ring-inset ring-line-strong/70 hover:bg-n-25'
        }`}
      >
        <ImagePlus className="h-[18px] w-[18px]" aria-hidden /> {label}
      </button>
      <input
        ref={input}
        type="file"
        accept="image/*"
        multiple={multiple}
        className="sr-only"
        tabIndex={-1}
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []).slice(0, max);
          e.target.value = '';
          if (files.length) onFiles(files);
        }}
      />
    </>
  );
}

const LAYOUT_LABEL: Record<string, string> = {
  split: 'Foto ao lado do texto',
  centered: 'Tudo centralizado',
  stacked: 'Foto grande em cima',
  cards: 'Em blocos organizados',
  editorial: 'Títulos grandes, estilo revista',
};

function LooksCard({ card, status, onPick, onConfirm, onChange }: {
  card: Extract<AnaCard, { kind: 'looks' }>; status: AnaCardStatus;
  onPick: (v: string) => void; onConfirm: () => void; onChange: () => void;
}) {
  const open = status === 'pending';
  const chosen = getLook(card.selectedId);
  // Depois de escolhido, o cartão encolhe para o modelo que ficou.
  const options = open ? card.options : card.options.filter((o) => o.id === card.selectedId);
  return (
    <Shell icon={<LayoutTemplate className="h-4 w-4" />} title="Escolha o modelo da página" status={status}
      footer={<ConfirmFooter status={status} confirmLabel="Gostei desse" changeLabel="Ver outros" savedLabel={`Modelo escolhido: ${chosen?.name ?? ''}`} onConfirm={onConfirm} onChange={onChange} />}
    >
      <FontSampleStyles />
      <div className="grid grid-cols-2 gap-2.5" role="radiogroup" aria-label="Modelos">
        {options.map((o) => {
          const look = getLook(o.id);
          if (!look) return null;
          const on = o.id === card.selectedId;
          return (
            <button
              key={o.id}
              type="button"
              role="radio"
              aria-checked={on}
              disabled={!open}
              onClick={() => onPick(o.id)}
              className={`tap relative text-left rounded-2xl overflow-hidden bg-surface transition-ui disabled:cursor-default ${on ? 'ring-2 ring-wine-700 shadow-[var(--shadow-sm)]' : 'ring-1 ring-line hover:ring-line-strong'}`}
            >
              <LookThumb resolved={resolveLook(look)} />
              <span className="block px-2.5 py-2">
                <span className="block text-body-sm font-bold text-heading truncate">{look.name}</span>
                <span className="block text-caption text-n-500 leading-snug">{o.layoutLabel || LAYOUT_LABEL[resolveLook(look).template.preview.layout]}</span>
              </span>
              {on && open && (
                <span className="absolute top-2 right-2 h-6 w-6 rounded-full bg-wine-700 text-white grid place-items-center" aria-hidden>
                  <Check className="h-3.5 w-3.5" />
                </span>
              )}
            </button>
          );
        })}
      </div>
      {open && <p className="mt-2.5 text-caption text-n-500">Toque num modelo para ver como fica. Seus textos e fotos vão junto.</p>}
    </Shell>
  );
}

function StyleCard({ card, status, onPick, onConfirm, onChange }: {
  card: Extract<AnaCard, { kind: 'style' }>; status: AnaCardStatus;
  onPick: (v: string) => void; onConfirm: () => void; onChange: () => void;
}) {
  const open = status === 'pending';
  const palettes = (open ? card.paletteIds : [card.paletteId]).map((id) => getPalette(id)).filter(Boolean);
  const fonts = (open ? card.fontIds : [card.fontId]).map((id) => getFontPair(id));
  return (
    <Shell icon={<Palette className="h-4 w-4" />} title="Cores e letras" status={status}
      footer={<ConfirmFooter status={status} confirmLabel="Ficou bom" changeLabel="Outras cores" savedLabel="Cores e letras escolhidas" onConfirm={onConfirm} onChange={onChange} />}
    >
      <FontSampleStyles />
      <div className={open ? '' : 'pointer-events-none'}>
        <p className="text-caption font-semibold text-n-500 mb-2">Cores {open && <span className="font-normal text-n-400">· a primeira é a do modelo</span>}</p>
        <div className="grid grid-cols-2 gap-2">
          {palettes.map((p) => (
            <PaletteCard key={p!.id} palette={p!} active={p!.id === card.paletteId} onSelect={() => onPick(`palette:${p!.id}`)} />
          ))}
        </div>
        <p className="text-caption font-semibold text-n-500 mt-4 mb-2">Letras</p>
        <div className="grid grid-cols-1 gap-2">
          {fonts.map((f) => (
            <FontCard key={f.id} pair={f} active={f.id === card.fontId} onSelect={() => onPick(`font:${f.id}`)}
              sampleTitle={card.sample?.title} sampleText={card.sample?.text} />
          ))}
        </div>
      </div>
    </Shell>
  );
}

function CopyButton({ url, variant = 'dark' }: { url: string; variant?: 'dark' | 'light' }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(url); } catch { /* sem permissão: o link continua visível */ }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2200);
  };
  return (
    <button
      type="button"
      onClick={() => void copy()}
      className={`tap h-12 inline-flex items-center justify-center gap-2 rounded-full text-body-sm font-bold transition-ui ${
        variant === 'light' ? 'bg-white text-wine-800 hover:bg-wine-50' : 'flex-1 bg-wine-700 text-white shadow-[var(--shadow-wine)] hover:bg-wine-800'
      }`}
    >
      {copied ? <Check className="h-[18px] w-[18px]" aria-hidden /> : <Copy className="h-[18px] w-[18px]" aria-hidden />}
      {copied ? 'Link copiado' : 'Copiar meu link'}
    </button>
  );
}

function PublishedCard({ url }: { url: string }) {
  const shown = url.replace(/^https?:\/\//, '');
  return (
    <Shell icon={<Globe className="h-4 w-4" />} title="Sua página está no ar" status="info">
      <p className="rounded-xl bg-n-50 px-3 py-3 text-body font-semibold text-heading break-all">{shown}</p>
      <div className="mt-3 flex gap-2">
        <CopyButton url={url} />
        <a
          href={url}
          target="_blank"
          rel="noreferrer"
          className="tap h-12 px-5 inline-flex items-center gap-1.5 rounded-full text-body-sm font-semibold text-heading ring-1 ring-inset ring-line-strong/70 hover:bg-n-25 transition-ui"
        >
          <ExternalLink className="h-4 w-4" aria-hidden /> Abrir
        </a>
      </div>
    </Shell>
  );
}
