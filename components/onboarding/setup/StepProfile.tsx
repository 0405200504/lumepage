'use client';

import React from 'react';
import { StepTitle } from './parts';

/** (11) 91234-5678 enquanto digita. */
export function maskPhone(raw: string): string {
  const d = raw.replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '').slice(0, 11);
  if (d.length <= 2) return d;
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
}

export const inputClass =
  'block w-full h-14 rounded-control bg-surface px-4 text-body text-heading ring-1 ring-inset ring-line-strong/80 placeholder:text-n-400 transition-ui hover:ring-line-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-wine-700';

export interface ProfileDraft {
  name: string;
  brandName: string;
  whatsapp: string;
}

/**
 * Só para quem entrou com o Google: a conta nasceu sem o nome do negócio e
 * sem WhatsApp. São os três campos sem os quais a página da cliente não tem
 * nem o que mostrar no topo.
 */
export function StepProfile({
  value,
  onChange,
}: {
  value: ProfileDraft;
  onChange: (v: ProfileDraft) => void;
}) {
  return (
    <div>
      <StepTitle eyebrow="Seus dados" title="Primeiro, como as clientes te conhecem?">
        É o que aparece no topo da sua página de agendamento.
      </StepTitle>

      <div className="space-y-5">
        <label className="block">
          <span className="block text-label text-heading mb-2">Seu nome</span>
          <input
            className={inputClass}
            value={value.name}
            autoComplete="name"
            onChange={(e) => onChange({ ...value, name: e.target.value })}
            placeholder="Ex.: Juliana Souza"
          />
        </label>

        <label className="block">
          <span className="block text-label text-heading mb-2">Nome do seu negócio</span>
          <input
            className={inputClass}
            value={value.brandName}
            autoComplete="organization"
            onChange={(e) => onChange({ ...value, brandName: e.target.value })}
            placeholder="Ex.: Studio Juliana Nails"
          />
          <span className="block text-caption text-n-500 mt-1.5">Não tem um nome? Pode usar o seu.</span>
        </label>

        <label className="block">
          <span className="block text-label text-heading mb-2">Seu WhatsApp</span>
          <input
            className={inputClass}
            type="tel"
            inputMode="numeric"
            autoComplete="tel-national"
            value={value.whatsapp}
            onChange={(e) => onChange({ ...value, whatsapp: maskPhone(e.target.value) })}
            placeholder="(00) 00000-0000"
          />
          <span className="block text-caption text-n-500 mt-1.5">É para onde a cliente fala com você depois de agendar.</span>
        </label>
      </div>
    </div>
  );
}
