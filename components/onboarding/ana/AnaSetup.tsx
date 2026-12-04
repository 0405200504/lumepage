'use client';

import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowUp, Eye, Mic } from 'lucide-react';
import { LumeLogo } from '@/components/ui/LumeLogo';
import { AnaAvatar } from '@/components/ai/AnaBrand';
import { BookingPreview } from '../setup/BookingPreview';
import { SitePreview } from '../setup/SitePreview';
import { AnaCardView } from './cards';
import { ANA_PHASE_LABEL, type AnaBrain, type AnaMessage } from './types';

/**
 * "Montar com a Ana": a configuração guiada em forma de conversa.
 *
 * A pessoa conta do jeito dela (texto ou áudio), a Ana devolve um cartão com
 * o que entendeu e só grava depois do "Pode salvar". A prévia — a página de
 * verdade, com o mesmo renderizador da página pública — muda ao lado
 * conforme a conversa anda. No celular ela abre por cima, no "Ver".
 *
 * A tela só desenha. O que a Ana diz e o que vai para o banco vem do
 * `brain` (ver types.ts).
 */
export function AnaSetup({
  brain, brandName, primaryColor, onExit, onSkip, onFinish,
}: {
  brain: AnaBrain;
  brandName: string;
  primaryColor: string;
  /** Volta para a escolha "com a Ana" × "pelas telas". */
  onExit: () => void;
  /** "Fazer depois": vai para o painel sem terminar. */
  onSkip: () => void;
  /** "Ir para o painel" do cartão final. */
  onFinish: () => void;
}) {
  const { messages, typing, listening, suggestions, phase, done, phases, preview } = brain;
  const [text, setText] = useState('');
  const [previewOpen, setPreviewOpen] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const footerRef = useRef<HTMLElement>(null);
  /** Altura do rodapé (respostas prontas + caixa de escrever), que muda a
   *  cada pergunta: a conversa reserva esse espaço para nada ficar por baixo. */
  const [footerH, setFooterH] = useState(160);

  useEffect(() => {
    const el = footerRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setFooterH(el.offsetHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Cada fala nova da Ana (ou cartão) rola a conversa até o fim.
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, typing, suggestions.length, footerH]);

  const phaseIndex = phase === 'pronto' ? phases.length : phases.indexOf(phase);
  const hasPreview = preview.services.length > 0 || !!preview.site;

  const submit = () => {
    const t = text.trim();
    if (!t || typing) return;
    brain.send(t);
    setText('');
  };

  return (
    <div className="min-h-dvh bg-bg flex flex-col">
      <header className="sticky top-0 z-30 bg-bg/90 backdrop-blur-md pt-[env(safe-area-inset-top)]">
        <div className="max-w-5xl mx-auto px-3 sm:px-6 h-14 grid grid-cols-[1fr_auto_1fr] items-center">
          <div>
            <button type="button" onClick={onExit} aria-label="Voltar" className="icon-chip h-10 w-10">
              <ArrowLeft className="h-[18px] w-[18px]" aria-hidden />
            </button>
          </div>
          <LumeLogo variant="wine" className="h-5" />
          <div className="justify-self-end">
            <button
              type="button"
              onClick={onSkip}
              className="h-10 px-3 rounded-full text-body-sm font-semibold text-n-500 hover:text-heading hover:bg-n-100 transition-ui focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-wine-700"
            >
              Fazer depois
            </button>
          </div>
        </div>

        <div className="max-w-5xl mx-auto px-4 sm:px-6 pb-3">
          <div className="flex gap-1.5" aria-hidden>
            {phases.map((p, i) => (
              <span
                key={p}
                className={`h-1.5 flex-1 rounded-full transition-colors duration-500 ${done.includes(p) || i <= phaseIndex ? 'bg-wine-700' : 'bg-n-200'}`}
              />
            ))}
          </div>
          <div className="mt-2 flex items-center justify-between gap-3">
            <p className="min-w-0 truncate text-caption text-n-500" aria-live="polite">
              {phase === 'pronto'
                ? <span className="font-semibold text-heading">Tudo pronto</span>
                : <>
                    {/* No celular, com o detalhe ("parte 2 de 8"), o "Etapa X de Y"
                        sai para caber numa linha só — a barra já mostra a etapa. */}
                    <span className={brain.phaseNote ? 'hidden sm:inline' : undefined}>Etapa {phaseIndex + 1} de {phases.length} · </span>
                    <span className="font-semibold text-heading">{ANA_PHASE_LABEL[phase]}</span>
                    {brain.phaseNote && <span className="tabular-nums"> · {brain.phaseNote}</span>}
                  </>}
            </p>
            {hasPreview && (
              <button
                type="button"
                onClick={() => setPreviewOpen(true)}
                className="lg:hidden -my-1 inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-caption font-semibold text-wine-700 bg-wine-50 hover:bg-wine-100 transition-ui"
              >
                <Eye className="h-3.5 w-3.5" aria-hidden /> {preview.site ? 'Ver página' : 'Ver como fica'}
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1 w-full max-w-5xl mx-auto px-4 sm:px-6 lg:grid lg:grid-cols-[minmax(0,1fr)_340px] lg:gap-16">
        <div className="max-w-xl w-full pt-3">
          <ol className="space-y-4" aria-live="polite">
            {messages.map((m, i) => (
              <li key={m.id}>
                <MessageView
                  m={m}
                  firstOfAna={m.from === 'ana' && messages[i - 1]?.from !== 'ana'}
                  onConfirm={() => brain.confirm(m.id)}
                  onChange={() => { brain.change(m.id); textareaRef.current?.focus({ preventScroll: true }); }}
                  onPick={(v) => brain.pick(m.id, v)}
                  onPhotos={brain.sendPhotos}
                  onPreview={() => setPreviewOpen(true)}
                  onFinish={onFinish}
                />
              </li>
            ))}
            {typing && (
              <li className="flex items-center gap-2.5 animate-fade-in" aria-label="A Ana está escrevendo">
                {messages[messages.length - 1]?.from === 'ana' ? <span className="w-8 shrink-0" /> : <AnaAvatar className="h-8 w-8 shrink-0" />}
                <span className="inline-flex items-center gap-1.5 h-8">
                  <span className="w-2 h-2 bg-n-400 rounded-full animate-bounce" />
                  <span className="w-2 h-2 bg-n-400 rounded-full animate-bounce" style={{ animationDelay: '0.15s' }} />
                  <span className="w-2 h-2 bg-n-400 rounded-full animate-bounce" style={{ animationDelay: '0.3s' }} />
                </span>
              </li>
            )}
          </ol>
          <div ref={endRef} aria-hidden style={{ height: footerH + 16 }} />
        </div>

        <aside className="hidden lg:block">
          <div className="sticky top-32 pt-3">
            <PreviewPane brain={brain} brandName={brandName} primaryColor={primaryColor} />
            <p className="mt-4 text-center text-caption text-n-500">Muda na hora, conforme vocês conversam.</p>
          </div>
        </aside>
      </main>

      {/* Respostas prontas + caixa de escrever, sempre ao alcance do polegar. */}
      <footer ref={footerRef} className="fixed bottom-0 inset-x-0 z-30 bg-gradient-to-t from-bg via-bg/95 to-bg/0 pt-6 pb-[max(env(safe-area-inset-bottom),0.75rem)]">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:grid lg:grid-cols-[minmax(0,1fr)_340px] lg:gap-16">
          <div className="max-w-xl w-full">
            {suggestions.length > 0 && !typing && (
              <div className="mb-2.5 flex flex-wrap justify-end gap-2 animate-fade-up">
                {suggestions.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => brain.send(s)}
                    className="tap max-w-full rounded-2xl bg-surface px-4 py-2.5 text-left text-body-sm font-semibold text-wine-800 ring-1 ring-inset ring-wine-200 shadow-[var(--shadow-xs)] hover:bg-wine-50 transition-ui"
                  >
                    {s}
                  </button>
                ))}
              </div>
            )}
            <form
              onSubmit={(e) => { e.preventDefault(); submit(); }}
              className="flex items-end gap-1.5 rounded-[26px] border border-line bg-surface shadow-[var(--shadow-sm)] px-2 py-1.5 focus-within:border-wine-700/45 transition-ui"
            >
              <button
                type="button"
                onClick={brain.toggleMic}
                disabled={typing}
                aria-label={listening ? 'Ouvindo — toque para enviar' : 'Falar em vez de escrever'}
                className={`shrink-0 h-10 w-10 rounded-full inline-flex items-center justify-center transition-ui disabled:opacity-40 ${
                  listening ? 'bg-danger text-white animate-pulse' : 'text-n-600 hover:bg-n-100 hover:text-heading'
                }`}
              >
                <Mic className="h-5 w-5" />
              </button>
              <textarea
                ref={textareaRef}
                rows={1}
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(); } }}
                placeholder={listening ? 'Ouvindo… toque no microfone para enviar' : 'Escreva ou toque no microfone'}
                disabled={listening}
                // Sem o anel de foco global: aqui ele vira um retângulo dentro
                // da pílula. Quem mostra o foco é a borda da própria caixa.
                style={{ outline: 'none' }}
                className="flex-1 min-w-0 resize-none bg-transparent py-2.5 text-body text-heading placeholder:text-n-400 disabled:opacity-60 max-h-40"
              />
              <button
                type="submit"
                disabled={!text.trim() || typing}
                aria-label="Enviar"
                className="shrink-0 h-10 w-10 rounded-full inline-flex items-center justify-center bg-wine-700 text-white transition-ui disabled:bg-n-200 disabled:text-n-400"
              >
                <ArrowUp className="h-5 w-5" />
              </button>
            </form>
          </div>
        </div>
      </footer>

      {previewOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex flex-col justify-end" role="dialog" aria-modal="true" aria-label="Como fica">
          <button type="button" aria-label="Fechar" className="absolute inset-0 bg-ink/50 animate-fade-in" onClick={() => setPreviewOpen(false)} />
          <div className="relative rounded-t-hero bg-bg px-4 pt-5 pb-[max(env(safe-area-inset-bottom),1.25rem)] animate-fade-up max-h-[92dvh] overflow-y-auto">
            <PreviewPane brain={brain} brandName={brandName} primaryColor={primaryColor} compact />
            <button
              type="button"
              onClick={() => setPreviewOpen(false)}
              className="tap mt-5 w-full h-12 rounded-full bg-ink-surface text-white text-body-sm font-bold"
            >
              Voltar para a conversa
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function PreviewPane({ brain, brandName, primaryColor, compact = false }: {
  brain: AnaBrain; brandName: string; primaryColor: string; compact?: boolean;
}) {
  const { preview } = brain;
  if (preview.site) {
    return (
      <SitePreview
        config={preview.site.config}
        templateId={preview.site.templateId}
        services={preview.siteServices}
        focusAnchor={preview.focusAnchor}
        className={compact ? 'w-[min(300px,100%)]' : undefined}
      />
    );
  }
  return (
    <BookingPreview
      compact={compact}
      brandName={brandName}
      primaryColor={primaryColor}
      services={preview.services}
      hoursSummary={preview.hoursSummary}
    />
  );
}

function MessageView({
  m, firstOfAna, onConfirm, onChange, onPick, onPhotos, onPreview, onFinish,
}: {
  m: AnaMessage;
  firstOfAna: boolean;
  onConfirm: () => void;
  onChange: () => void;
  onPick: (value: string) => void;
  onPhotos: (files: File[]) => void;
  onPreview: () => void;
  onFinish: () => void;
}) {
  if (m.from === 'me') {
    if ('photos' in m) {
      return (
        <div className="flex justify-end animate-fade-up">
          <div className="grid grid-cols-3 gap-1.5 max-w-[78%]">
            {m.photos.map((src, i) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img key={i} src={src} alt="" className="aspect-square w-full rounded-xl object-cover" />
            ))}
          </div>
        </div>
      );
    }
    return (
      <div className="flex flex-col items-end animate-fade-up">
        <div className="max-w-[85%] rounded-3xl rounded-br-lg bg-n-100 text-heading px-4 py-2.5 text-body whitespace-pre-wrap break-words">
          {m.text}
        </div>
        {m.voice && (
          <span className="mt-1 mr-2 inline-flex items-center gap-1 text-caption text-n-400">
            <Mic className="h-3 w-3" aria-hidden /> por áudio
          </span>
        )}
      </div>
    );
  }

  const avatar = firstOfAna ? <AnaAvatar className="h-8 w-8 shrink-0" /> : <span className="w-8 shrink-0" aria-hidden />;
  if ('card' in m) {
    return (
      <div className="flex gap-2.5 animate-fade-up">
        {avatar}
        <div className="min-w-0 flex-1">
          <AnaCardView
            card={m.card}
            status={m.status}
            onConfirm={onConfirm}
            onChange={onChange}
            onPick={onPick}
            onPhotos={onPhotos}
            onPreview={onPreview}
            onFinish={onFinish}
          />
        </div>
      </div>
    );
  }
  return (
    <div className="flex gap-2.5 animate-fade-up">
      {avatar}
      <p className="min-w-0 flex-1 pt-1 text-body text-heading leading-relaxed whitespace-pre-wrap break-words">{m.text}</p>
    </div>
  );
}

export default AnaSetup;
