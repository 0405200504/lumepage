'use client';

import React, { useState } from 'react';
import { CalendarCheck, Instagram, Link2, MapPin, MessageCircle, Plus, Trash2 } from 'lucide-react';
import type { SiteLinkItem, SiteLinkKind, SiteLinkStyle, SiteLinks } from '@/types/site';
import { LIMITS } from '@/lib/site/config';
import { newItemId } from '@/components/site/editor/fields';
import { StepTitle, SwitchRow } from './parts';
import { inputClass } from './StepProfile';

const KIND_ICON: Record<SiteLinkKind, typeof Link2> = {
  book: CalendarCheck, whatsapp: MessageCircle, instagram: Instagram, maps: MapPin, custom: Link2,
};

const STYLES: { id: SiteLinkStyle; name: string }[] = [
  { id: 'pill', name: 'Cheio' },
  { id: 'card', name: 'Cartão' },
  { id: 'outline', name: 'Contorno' },
];

/**
 * A página "só links": a frase embaixo do nome e os botões. Os quatro
 * principais já vêm prontos (pegam o WhatsApp, o Instagram e o endereço que
 * ela deu); aqui ela liga/desliga e acrescenta os dela (catálogo, Pix…).
 */
export function StepPageLinks({
  links,
  onChange,
  hasInstagram,
  hasAddress,
}: {
  links: SiteLinks;
  onChange: (patch: Partial<SiteLinks>) => void;
  hasInstagram: boolean;
  hasAddress: boolean;
}) {
  const [label, setLabel] = useState('');
  const [url, setUrl] = useState('');
  const [erro, setErro] = useState<string | null>(null);

  const setItem = (id: string, patch: Partial<SiteLinkItem>) =>
    onChange({ items: links.items.map((it) => (it.id === id ? { ...it, ...patch } : it)) });

  const add = () => {
    const l = label.trim();
    let u = url.trim();
    if (!l || !u) { setErro('Escreva o nome do botão e o endereço.'); return; }
    if (!/^https?:\/\//i.test(u)) u = `https://${u}`;
    try { new URL(u); } catch { setErro('Esse endereço não parece um link. Ex.: meucatalogo.com.br'); return; }
    onChange({ items: [...links.items, { id: newItemId('link'), kind: 'custom', label: l.slice(0, LIMITS.linkLabel), url: u, enabled: true }] });
    setLabel(''); setUrl(''); setErro(null);
  };

  const aviso = (it: SiteLinkItem) =>
    it.kind === 'instagram' && !hasInstagram ? 'Ponha seu Instagram na tela “Sua foto” para este botão funcionar.'
      : it.kind === 'maps' && !hasAddress ? 'Ponha seu endereço na tela “Sua foto” para este botão aparecer.'
        : null;

  return (
    <div>
      <StepTitle eyebrow="Sua página" title="Os botões da sua página">
        A cliente toca e vai direto. Os principais já estão prontos — ligue os que quiser e acrescente os seus.
      </StepTitle>

      <div className="space-y-8">
        <label className="block">
          <span className="block text-label text-heading mb-2">Frase embaixo do seu nome</span>
          <input className={inputClass} value={links.bio} maxLength={LIMITS.bio}
            placeholder="Ex.: Nail designer em Moema · Agende online"
            onChange={(e) => onChange({ bio: e.target.value })} />
        </label>

        <section>
          <h2 className="text-label text-heading mb-3">Botões</h2>
          <ul className="space-y-2">
            {links.items.map((it) => {
              const Icon = KIND_ICON[it.kind];
              const msg = it.enabled ? aviso(it) : null;
              return (
                <li key={it.id} className="rounded-surface bg-surface p-3 ring-1 ring-inset ring-line">
                  <div className="flex items-center gap-3">
                    <span className="shrink-0 inline-flex h-10 w-10 items-center justify-center rounded-full bg-wine-50 text-wine-700">
                      <Icon className="h-5 w-5" aria-hidden />
                    </span>
                    <input
                      className="min-w-0 flex-1 h-11 rounded-full bg-transparent px-3 text-body font-semibold text-heading ring-1 ring-inset ring-transparent hover:ring-line focus-visible:ring-line-strong focus-visible:outline-none"
                      value={it.label} maxLength={LIMITS.linkLabel} aria-label="Texto do botão"
                      onChange={(e) => setItem(it.id, { label: e.target.value })}
                    />
                    {it.kind === 'custom' ? (
                      <button type="button" onClick={() => onChange({ items: links.items.filter((x) => x.id !== it.id) })}
                        aria-label="Tirar este botão" className="icon-chip h-10 w-10 shrink-0">
                        <Trash2 className="h-4 w-4" aria-hidden />
                      </button>
                    ) : (
                      <button type="button" role="switch" aria-checked={it.enabled} aria-label={`Mostrar ${it.label}`}
                        onClick={() => setItem(it.id, { enabled: !it.enabled })}
                        className={`relative shrink-0 h-7 w-12 rounded-full transition-ui ${it.enabled ? 'bg-wine-700' : 'bg-n-200'}`}>
                        <span className={`absolute top-0.5 h-6 w-6 rounded-full bg-white shadow-[var(--shadow-sm)] transition-all ${it.enabled ? 'left-[22px]' : 'left-0.5'}`} />
                      </button>
                    )}
                  </div>
                  {msg && <p className="mt-2 pl-[3.25rem] text-caption text-warning">{msg}</p>}
                </li>
              );
            })}
          </ul>
        </section>

        <section className="rounded-surface bg-surface p-4 ring-1 ring-inset ring-line">
          <h2 className="text-label text-heading">Acrescentar um botão seu</h2>
          <p className="text-caption text-n-500 mt-0.5 mb-3">Catálogo, cardápio de serviços, Pix, TikTok…</p>
          <div className="space-y-2">
            <input className={`${inputClass} h-12`} value={label} maxLength={LIMITS.linkLabel} placeholder="Nome do botão — ex.: Meu catálogo"
              aria-label="Nome do novo botão" onChange={(e) => { setLabel(e.target.value); setErro(null); }} />
            <input className={`${inputClass} h-12`} value={url} maxLength={LIMITS.url} placeholder="Endereço — ex.: meucatalogo.com.br"
              aria-label="Endereço do novo botão" inputMode="url" autoCapitalize="none"
              onChange={(e) => { setUrl(e.target.value); setErro(null); }} />
          </div>
          {erro && <p role="alert" className="mt-2 text-caption font-semibold text-danger">{erro}</p>}
          <button type="button" onClick={add}
            className="tap mt-3 inline-flex h-12 items-center gap-2 rounded-full bg-ink-surface px-5 text-body-sm font-semibold text-white transition-ui hover:bg-ink-surface-hover">
            <Plus className="h-4 w-4" aria-hidden /> Adicionar botão
          </button>
        </section>

        <section>
          <h2 className="text-label text-heading mb-3">Jeito dos botões</h2>
          <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Jeito dos botões">
            {STYLES.map((s) => {
              const on = links.style === s.id;
              return (
                <button key={s.id} type="button" role="radio" aria-checked={on} onClick={() => onChange({ style: s.id })}
                  className={`tap h-14 rounded-control text-body-sm font-semibold transition-ui ${on ? 'bg-wine-50 text-wine-800 ring-2 ring-inset ring-wine-700' : 'bg-surface text-heading ring-1 ring-inset ring-line hover:ring-line-strong'}`}>
                  {s.name}
                </button>
              );
            })}
          </div>
        </section>

        <SwitchRow
          checked={links.showServices}
          onChange={(showServices) => onChange({ showServices })}
          title="Mostrar meus serviços com preço"
          hint="Aparecem embaixo dos botões, cada um com o botão de agendar."
        />
      </div>
    </div>
  );
}
