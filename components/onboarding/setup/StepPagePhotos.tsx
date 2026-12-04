'use client';

import React, { useRef, useState } from 'react';
import { ImagePlus, Loader2, Plus, Star, Trash2, X } from 'lucide-react';
import type { SiteBeforeAfterItem, SiteGalleryItem } from '@/types/site';
import type { PageEdits } from '@/lib/site/quick-build';
import { uploadSiteImage } from '@/components/site/editor/uploadImage';
import { newItemId } from '@/components/site/editor/fields';
import { LIMITS } from '@/lib/site/config';
import { StepTitle } from './parts';
import { inputClass } from './StepProfile';

const MAX_FOTOS = 24;

/**
 * Fotos do trabalho (o portfólio), qual delas vai na capa e, se ela tiver,
 * antes e depois. Dá para escolher várias fotos de uma vez na galeria do
 * celular — uma por uma ninguém tem paciência.
 */
export function StepPagePhotos({
  professionalId,
  edits,
  onEdits,
  profilePhotoUrl,
  onError,
}: {
  professionalId: string;
  edits: PageEdits;
  /** Aceita uma função: as fotos chegam uma a uma e cada uma precisa somar
   *  à lista mais recente, não à de quando o envio começou. */
  onEdits: (patch: Partial<PageEdits> | ((cur: PageEdits) => Partial<PageEdits>)) => void;
  profilePhotoUrl: string;
  onError: (msg: string) => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [subindo, setSubindo] = useState(0);

  const addPhotos = async (files: FileList | null) => {
    if (!files?.length) return;
    const lista = Array.from(files).slice(0, Math.max(0, MAX_FOTOS - edits.gallery.length));
    if (!lista.length) { onError(`Cabem até ${MAX_FOTOS} fotos aqui. O resto dá para pôr depois na Minha Página.`); return; }
    setSubindo((n) => n + lista.length);
    for (const file of lista) {
      const res = await uploadSiteImage(professionalId, file, 'galeria');
      setSubindo((n) => n - 1);
      if (res.ok && res.url) {
        const item: SiteGalleryItem = { id: newItemId('img'), url: res.url, caption: '' };
        onEdits((cur) => ({ gallery: [...cur.gallery, item] }));
      } else {
        onError(res.error || 'Uma das fotos não subiu. Tente de novo.');
      }
    }
  };

  const remove = (id: string) => {
    const item = edits.gallery.find((g) => g.id === id);
    onEdits({
      gallery: edits.gallery.filter((g) => g.id !== id),
      ...(item && edits.heroImageUrl === item.url ? { heroImageUrl: '' } : {}),
    });
  };

  const capa = edits.heroImageUrl || profilePhotoUrl;

  return (
    <div>
      <StepTitle eyebrow="Sua página" title="Fotos do seu trabalho">
        É o seu portfólio — o que mais convence a cliente a marcar. Escolha de 3 a 12 fotos; dá para pegar várias de uma vez.
      </StepTitle>

      <div className="space-y-9">
        <section>
          <div className="grid grid-cols-3 gap-2">
            {edits.gallery.map((g) => {
              const naCapa = edits.heroImageUrl === g.url;
              return (
                <div key={g.id} className="relative aspect-square overflow-hidden rounded-chip bg-n-100">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={g.url} alt="" className="h-full w-full object-cover" />
                  <button
                    type="button"
                    onClick={() => remove(g.id)}
                    aria-label="Tirar esta foto"
                    className="absolute top-1.5 right-1.5 inline-flex h-8 w-8 items-center justify-center rounded-full bg-ink/60 text-white backdrop-blur-sm hover:bg-ink/80"
                  >
                    <X className="h-4 w-4" aria-hidden />
                  </button>
                  <button
                    type="button"
                    onClick={() => onEdits({ heroImageUrl: naCapa ? '' : g.url })}
                    aria-pressed={naCapa}
                    className={`absolute bottom-1.5 left-1.5 inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-[11px] font-bold backdrop-blur-sm transition-ui ${
                      naCapa ? 'bg-wine-700 text-white' : 'bg-white/85 text-heading hover:bg-white'
                    }`}
                  >
                    <Star className={`h-3 w-3 ${naCapa ? 'fill-current' : ''}`} aria-hidden /> {naCapa ? 'Na capa' : 'Capa'}
                  </button>
                </div>
              );
            })}
            {Array.from({ length: subindo }).map((_, i) => (
              <div key={`up-${i}`} className="aspect-square rounded-chip bg-n-100 grid place-items-center" aria-label="Enviando foto">
                <Loader2 className="h-6 w-6 animate-spin text-n-400" aria-hidden />
              </div>
            ))}
            {edits.gallery.length + subindo < MAX_FOTOS && (
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="tap aspect-square rounded-chip border-2 border-dashed border-line-strong bg-surface flex flex-col items-center justify-center gap-1.5 text-wine-700 transition-ui hover:border-wine-700 hover:bg-wine-50/50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-wine-700"
              >
                <ImagePlus className="h-7 w-7" aria-hidden />
                <span className="text-caption font-bold">Adicionar fotos</span>
              </button>
            )}
          </div>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={(e) => { void addPhotos(e.target.files); e.target.value = ''; }}
          />
          <p className="mt-3 text-caption text-n-500">
            {edits.gallery.length === 0
              ? 'Sem fotos, a galeria simplesmente não aparece na página.'
              : edits.gallery.length < 3
                ? `Mais ${3 - edits.gallery.length} e a galeria fica com cara de portfólio.`
                : `${edits.gallery.length} fotos. Toque em “Capa” para escolher a foto do topo da página.`}
          </p>
        </section>

        <section className="flex items-center gap-4 rounded-surface bg-surface p-4 ring-1 ring-inset ring-line">
          <span className="shrink-0 h-16 w-16 overflow-hidden rounded-chip bg-n-100 grid place-items-center">
            {capa
              // eslint-disable-next-line @next/next/no-img-element
              ? <img src={capa} alt="" className="h-full w-full object-cover" />
              : <Star className="h-6 w-6 text-n-300" aria-hidden />}
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-body-sm font-semibold text-heading">Foto da capa</p>
            <p className="text-caption text-n-500 mt-0.5">
              {edits.heroImageUrl ? 'Uma das fotos do seu trabalho.' : profilePhotoUrl ? 'A sua foto (da tela anterior).' : 'Escolha uma das fotos acima, ou ponha a sua foto na tela anterior.'}
            </p>
          </div>
          {edits.heroImageUrl && profilePhotoUrl && (
            <button
              type="button"
              onClick={() => onEdits({ heroImageUrl: '' })}
              className="shrink-0 h-10 px-3.5 rounded-full text-caption font-semibold text-wine-700 hover:bg-wine-50 transition-ui"
            >
              Usar a minha foto
            </button>
          )}
        </section>

        <BeforeAfter professionalId={professionalId} items={edits.beforeAfter} onChange={(beforeAfter) => onEdits({ beforeAfter })} onError={onError} />
      </div>
    </div>
  );
}

function BeforeAfter({
  professionalId, items, onChange, onError,
}: {
  professionalId: string;
  items: SiteBeforeAfterItem[];
  onChange: (items: SiteBeforeAfterItem[]) => void;
  onError: (msg: string) => void;
}) {
  const update = (id: string, patch: Partial<SiteBeforeAfterItem>) =>
    onChange(items.map((it) => (it.id === id ? { ...it, ...patch } : it)));

  return (
    <section>
      <h2 className="text-label text-heading">Antes e depois <span className="font-normal text-n-500">(opcional)</span></h2>
      <p className="text-caption text-n-500 mt-0.5 mb-3">Mostra o resultado melhor do que qualquer texto. Precisa das duas fotos para aparecer.</p>

      <div className="space-y-3">
        {items.map((it) => (
          <div key={it.id} className="rounded-surface bg-surface p-3.5 ring-1 ring-inset ring-line">
            <div className="grid grid-cols-2 gap-2.5">
              <PhotoSlot label="Antes" url={it.beforeUrl} professionalId={professionalId} onError={onError} onChange={(beforeUrl) => update(it.id, { beforeUrl })} />
              <PhotoSlot label="Depois" url={it.afterUrl} professionalId={professionalId} onError={onError} onChange={(afterUrl) => update(it.id, { afterUrl })} />
            </div>
            <div className="mt-2.5 flex gap-2">
              <input
                className={`${inputClass} h-12`}
                value={it.title}
                maxLength={LIMITS.short}
                placeholder="O que foi feito? Ex.: Lash lifting"
                aria-label="O que foi feito"
                onChange={(e) => update(it.id, { title: e.target.value })}
              />
              <button
                type="button"
                onClick={() => onChange(items.filter((x) => x.id !== it.id))}
                aria-label="Tirar este antes e depois"
                className="icon-chip h-12 w-12 shrink-0"
              >
                <Trash2 className="h-4 w-4" aria-hidden />
              </button>
            </div>
          </div>
        ))}
      </div>

      <button
        type="button"
        onClick={() => onChange([...items, { id: newItemId('ba'), beforeUrl: '', afterUrl: '', title: '', description: '' }])}
        className="tap mt-3 inline-flex h-12 items-center gap-2 rounded-full bg-surface px-5 text-body-sm font-semibold text-heading ring-1 ring-inset ring-line-strong/70 transition-ui hover:bg-n-25"
      >
        <Plus className="h-4 w-4" aria-hidden /> Adicionar antes e depois
      </button>
    </section>
  );
}

function PhotoSlot({
  label, url, professionalId, onChange, onError,
}: {
  label: string;
  url: string;
  professionalId: string;
  onChange: (url: string) => void;
  onError: (msg: string) => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const pick = async (file?: File) => {
    if (!file) return;
    setBusy(true);
    const res = await uploadSiteImage(professionalId, file, 'antes-depois');
    setBusy(false);
    if (res.ok && res.url) onChange(res.url);
    else onError(res.error || 'A foto não subiu. Tente de novo.');
  };
  return (
    <button
      type="button"
      onClick={() => ref.current?.click()}
      className="tap relative aspect-[4/5] overflow-hidden rounded-chip border-2 border-dashed border-line-strong bg-n-25 grid place-items-center transition-ui hover:border-wine-700"
      aria-label={url ? `Trocar a foto de ${label.toLowerCase()}` : `Foto de ${label.toLowerCase()}`}
    >
      {url
        // eslint-disable-next-line @next/next/no-img-element
        ? <img src={url} alt="" className="absolute inset-0 h-full w-full object-cover" />
        : <span className="flex flex-col items-center gap-1 text-n-500"><ImagePlus className="h-6 w-6" aria-hidden /><span className="text-caption font-semibold">{label}</span></span>}
      {url && <span className="absolute top-1.5 left-1.5 rounded-full bg-ink/60 px-2 py-0.5 text-[11px] font-bold text-white">{label}</span>}
      {busy && <span className="absolute inset-0 grid place-items-center bg-ink/40"><Loader2 className="h-6 w-6 animate-spin text-white" aria-hidden /></span>}
      <input ref={ref} type="file" accept="image/*" className="hidden" onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ''; }} />
    </button>
  );
}
