'use client';

import React, { useRef, useState } from 'react';
import { Camera, Instagram, Loader2, MapPin } from 'lucide-react';
import type { EssentialsValue } from '@/components/site/editor/EssentialsForm';
import { uploadSiteImage } from '@/components/site/editor/uploadImage';
import { LIMITS } from '@/lib/site/config';
import { StepTitle } from './parts';
import { inputClass } from './StepProfile';

/**
 * Foto, profissão e onde encontrar. Nome, negócio e WhatsApp ela já deu no
 * cadastro e o horário saiu da etapa anterior — aqui só o que falta para a
 * página não parecer de mentira. Tudo opcional.
 *
 * Mesmos dados (EssentialsValue) do formulário "Meus dados" da Minha Página,
 * em campos do tamanho da configuração guiada.
 */
export function StepPageProfile({
  professionalId,
  value,
  onChange,
  roleSuggestions,
  onError,
}: {
  professionalId: string;
  value: EssentialsValue;
  onChange: (v: EssentialsValue) => void;
  roleSuggestions: string[];
  onError: (msg: string) => void;
}) {
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const patch = (p: Partial<EssentialsValue>) => onChange({ ...value, ...p });

  const onPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploading(true);
    const res = await uploadSiteImage(professionalId, file, 'retrato');
    setUploading(false);
    if (res.ok && res.url) patch({ photoUrl: res.url });
    else onError(res.error || 'Não foi possível enviar a foto.');
  };

  return (
    <div>
      <StepTitle eyebrow="Sua página" title="Sua foto e onde te encontrar">
        A cliente confia mais quando vê quem vai atender. Nada aqui é obrigatório.
      </StepTitle>

      <div className="space-y-7">
        <section className="flex items-center gap-5">
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            disabled={uploading}
            aria-label={value.photoUrl ? 'Trocar foto' : 'Escolher foto'}
            className="tap relative shrink-0 h-28 w-28 overflow-hidden rounded-full bg-surface border-2 border-dashed border-line-strong grid place-items-center transition-ui hover:border-wine-700 disabled:opacity-70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-wine-700"
          >
            {value.photoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={value.photoUrl} alt="" className="h-full w-full object-cover" />
            ) : (
              <Camera className="h-8 w-8 text-n-400" aria-hidden />
            )}
            {uploading && (
              <span className="absolute inset-0 grid place-items-center bg-ink/40 text-white">
                <Loader2 className="h-6 w-6 animate-spin" aria-hidden />
              </span>
            )}
          </button>
          <div className="min-w-0">
            <p className="text-body font-semibold text-heading">Sua foto</p>
            <p className="text-caption text-n-500 mt-0.5">Do seu rosto ou do seu espaço.</p>
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              disabled={uploading}
              className="tap mt-3 inline-flex h-11 items-center gap-2 rounded-full bg-ink-surface px-5 text-body-sm font-semibold text-white transition-ui hover:bg-ink-surface-hover disabled:opacity-60"
            >
              <Camera className="h-4 w-4" aria-hidden /> {value.photoUrl ? 'Trocar foto' : 'Escolher foto'}
            </button>
            <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={onPhoto} />
          </div>
        </section>

        <section>
          <h2 className="text-label text-heading mb-2">Sua profissão</h2>
          {roleSuggestions.length > 0 && (
            <div className="flex flex-wrap gap-2 mb-3">
              {roleSuggestions.map((r) => {
                const on = value.role === r;
                return (
                  <button
                    key={r}
                    type="button"
                    aria-pressed={on}
                    onClick={() => patch({ role: r })}
                    className={`tap h-10 px-4 rounded-full text-body-sm font-semibold transition-ui ${
                      on ? 'bg-wine-700 text-white' : 'bg-surface text-heading ring-1 ring-inset ring-line-strong/70 hover:ring-line-strong'
                    }`}
                  >
                    {r}
                  </button>
                );
              })}
            </div>
          )}
          <input
            className={inputClass}
            value={value.role}
            maxLength={LIMITS.short}
            placeholder="Ex.: Nail designer"
            aria-label="Sua profissão"
            onChange={(e) => patch({ role: e.target.value })}
          />
          <p className="text-caption text-n-500 mt-1.5">Aparece embaixo do seu nome.</p>
        </section>

        <label className="block">
          <span className="flex items-center gap-1.5 text-label text-heading mb-2">
            <Instagram className="h-4 w-4 text-n-500" aria-hidden /> Seu Instagram
          </span>
          <span className="relative block">
            <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-body text-n-400">@</span>
            <input
              className={`${inputClass} pl-9`}
              value={value.instagram}
              maxLength={40}
              autoCapitalize="none"
              autoCorrect="off"
              placeholder="seuperfil"
              onChange={(e) => patch({ instagram: e.target.value.replace(/^@/, '').replace(/\s/g, '') })}
            />
          </span>
        </label>

        <section className="space-y-3">
          <h2 className="flex items-center gap-1.5 text-label text-heading">
            <MapPin className="h-4 w-4 text-n-500" aria-hidden /> Onde você atende
          </h2>
          <input
            className={inputClass}
            value={value.city}
            maxLength={LIMITS.short}
            placeholder="Bairro e cidade — ex.: Moema, São Paulo"
            aria-label="Bairro e cidade"
            onChange={(e) => patch({ city: e.target.value })}
          />
          <input
            className={inputClass}
            value={value.address}
            maxLength={LIMITS.short}
            placeholder="Endereço (opcional) — ex.: Av. Ibirapuera, 1200, sala 42"
            aria-label="Endereço"
            onChange={(e) => patch({ address: e.target.value })}
          />
          <p className="text-caption text-n-500">Com o endereço, a página ganha o botão “Como chegar”. Atende em domicílio? Deixe só o bairro.</p>
        </section>
      </div>
    </div>
  );
}
