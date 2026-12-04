'use client';

import React, { useState } from 'react';
import { ArrowRight, Check, Copy, ExternalLink, Pencil, Share2 } from 'lucide-react';
import { LumeLogo } from '@/components/ui/LumeLogo';
import { updateSiteSlugAction } from '@/app/actions/site';
import { normalizeSlug } from '@/lib/site/slug';
import { markLinkShared } from '@/lib/onboarding/storage';
import { HowToList } from './parts';


/**
 * O fim: a agenda está no ar e o link é dela. Tudo aqui empurra para o que
 * faz a primeira cliente chegar — copiar, mandar no WhatsApp, pôr na bio — e
 * para ela ver com os próprios olhos o que a cliente vai ver.
 */
export function StepDone({
  professionalId,
  brandName,
  baseUrl,
  slug,
  onSlugChange,
  onFinish,
  isDemo,
  sitePublished = false,
}: {
  professionalId: string;
  brandName: string;
  baseUrl: string;
  slug: string;
  onSlugChange: (slug: string) => void;
  onFinish: () => void;
  isDemo: boolean;
  /** A Minha Página foi ao ar agora: o link principal passa a ser o dela
   *  (que já tem o agendamento dentro). */
  sitePublished?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(slug);
  const [saving, setSaving] = useState(false);
  const [slugError, setSlugError] = useState<string | null>(null);

  const host = baseUrl.replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/+$/, '');
  // Com a página no ar, o link da bio é o da página; sem ela, o do agendamento.
  const path = sitePublished ? '' : 'agendar/';
  const url = `${baseUrl.replace(/\/+$/, '')}/${path}${slug}`;
  const shareText = `Agora dá para marcar seu horário comigo direto por aqui, a qualquer hora: ${url}`;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
      markLinkShared(professionalId);
    } catch { /* sem permissão: o link continua visível para copiar à mão */ }
  };

  const share = async () => {
    markLinkShared(professionalId);
    if (typeof navigator !== 'undefined' && navigator.share) {
      try { await navigator.share({ title: brandName, text: shareText, url }); return; } catch (e) {
        // Ela fechou a folha de compartilhar: não insiste. Recusado: cai no WhatsApp.
        if (e instanceof DOMException && e.name === 'AbortError') return;
      }
    }
    window.open(`https://wa.me/?text=${encodeURIComponent(shareText)}`, '_blank', 'noopener');
  };

  const saveSlug = async () => {
    const next = normalizeSlug(draft);
    if (next === slug) { setEditing(false); return; }
    setSaving(true);
    setSlugError(null);
    const res = await updateSiteSlugAction(professionalId, next).catch(() => null);
    setSaving(false);
    if (!res || !res.success) {
      setSlugError(res && !res.success ? res.error || 'Não deu para trocar.' : 'Não deu para trocar. Tente de novo.');
      return;
    }
    onSlugChange(res.slug);
    setDraft(res.slug);
    setEditing(false);
  };

  return (
    <div className="min-h-dvh bg-bg">
      <div className="surface-satin relative text-white">
        <div className="relative z-10 max-w-lg mx-auto px-6 pt-[max(env(safe-area-inset-top),2.5rem)] pb-24 text-center">
          <LumeLogo variant="light" star className="h-12 mx-auto animate-fade-up" />
          <h1 className="mt-6 text-[2rem] sm:text-[2.5rem] font-bold leading-[1.08] tracking-tight">
            {sitePublished ? 'Sua agenda e sua página estão no ar!' : 'Sua agenda está no ar!'}
          </h1>
          <p className="mt-3 text-body text-white/75">
            {sitePublished
              ? 'Sua página já mostra seus serviços e tem o botão de agendar. As clientes marcam sozinhas — de dia, de noite, no fim de semana.'
              : 'A partir de agora, suas clientes marcam horário sozinhas por este link — de dia, de noite, no fim de semana.'}
          </p>
        </div>
      </div>

      <div className="relative z-10 max-w-lg mx-auto px-4 -mt-16 pb-[max(env(safe-area-inset-bottom),2rem)] space-y-4">
        {/* O link: o objeto mais importante da tela. */}
        <section className="rounded-hero bg-surface p-5 sm:p-6 shadow-[var(--shadow-lg)]">
          <p className="text-caption font-semibold text-n-500">{sitePublished ? 'Seu link na bio' : 'Seu link de agendamento'}</p>

          {!editing ? (
            <div className="mt-2 flex items-center gap-2">
              {/* Endereço em duas linhas: o começo é igual para todo mundo, o
                  final é o dela — e nunca quebra no meio de uma palavra. */}
              <p className="min-w-0 flex-1">
                <span className="block text-body-sm text-n-500">{host}/{path}</span>
                <span className="block text-h3 font-bold text-wine-700 break-words">{slug}</span>
              </p>
              {!isDemo && (
                <button
                  type="button"
                  onClick={() => { setDraft(slug); setEditing(true); }}
                  aria-label="Trocar o final do link"
                  className="icon-chip h-10 w-10 shrink-0"
                >
                  <Pencil className="h-4 w-4" aria-hidden />
                </button>
              )}
            </div>
          ) : (
            <form onSubmit={(e) => { e.preventDefault(); void saveSlug(); }} className="mt-2">
              <div className="flex items-center rounded-control bg-n-25 ring-1 ring-inset ring-line-strong/80 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-wine-700">
                <span className="pl-3 text-body-sm text-n-500 whitespace-nowrap">…/{path}</span>
                <input
                  autoFocus
                  value={draft}
                  onChange={(e) => setDraft(e.target.value.toLowerCase())}
                  aria-label="Final do link"
                  className="min-w-0 flex-1 h-12 bg-transparent pr-3 text-body font-semibold text-heading outline-none"
                />
              </div>
              {slugError && <p role="alert" className="mt-2 text-caption font-semibold text-danger">{slugError}</p>}
              <div className="mt-3 flex gap-2">
                <button type="button" onClick={() => { setEditing(false); setSlugError(null); }} className="tap h-11 flex-1 rounded-full text-body-sm font-semibold text-n-600 hover:bg-n-100 transition-ui">Cancelar</button>
                <button type="submit" disabled={saving} className="tap h-11 flex-1 rounded-full bg-ink-surface text-body-sm font-semibold text-white hover:bg-ink-surface-hover transition-ui disabled:opacity-60">
                  {saving ? 'Salvando…' : 'Salvar link'}
                </button>
              </div>
            </form>
          )}

          <div className="mt-5 grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={copy}
              className="tap h-12 inline-flex items-center justify-center gap-2 rounded-full bg-wine-700 text-white text-body-sm font-bold shadow-[var(--shadow-wine)] transition-ui hover:bg-wine-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-wine-700"
            >
              {copied ? <Check className="h-4 w-4" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}
              {copied ? 'Copiado!' : 'Copiar link'}
            </button>
            <button
              type="button"
              onClick={share}
              className="tap h-12 inline-flex items-center justify-center gap-2 rounded-full bg-surface text-heading text-body-sm font-bold ring-1 ring-inset ring-line-strong/70 transition-ui hover:bg-n-25 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-wine-700"
            >
              <Share2 className="h-4 w-4" aria-hidden /> Compartilhar
            </button>
          </div>

          <a
            href={`/${path}${slug}`}
            target="_blank"
            rel="noopener"
            className="tap mt-2 h-12 w-full inline-flex items-center justify-center gap-2 rounded-full text-body-sm font-semibold text-wine-700 hover:bg-wine-50 transition-ui focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-wine-700"
          >
            {sitePublished ? 'Ver minha página' : 'Ver como a cliente vê'} <ExternalLink className="h-4 w-4" aria-hidden />
          </a>
        </section>

        <section className="rounded-surface bg-surface p-5 sm:p-6 shadow-[var(--shadow-sm)]">
          <h2 className="text-body font-semibold text-heading">Coloque o link na bio do Instagram</h2>
          <p className="mt-1 text-body-sm text-n-500">É de lá que vem a maioria dos agendamentos.</p>
          <div className="mt-4">
            <HowToList steps={[
              <>Toque em <b>Copiar link</b>, aqui em cima.</>,
              <>No Instagram, vá no seu perfil e toque em <b>Editar perfil</b> → <b>Links</b> → <b>Adicionar link externo</b>.</>,
              <>Cole o link, toque em <b>Concluir</b> e pronto.</>,
            ]} />
          </div>
        </section>

        <button
          type="button"
          onClick={onFinish}
          className="tap w-full h-14 inline-flex items-center justify-center gap-2 rounded-full bg-ink-surface text-white text-body font-bold transition-ui hover:bg-ink-surface-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-wine-700"
        >
          Ir para o meu painel <ArrowRight className="h-5 w-5" aria-hidden />
        </button>
      </div>
    </div>
  );
}
