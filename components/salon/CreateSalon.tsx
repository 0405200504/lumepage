'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Store, Users, Wallet, CalendarDays, ArrowLeft } from 'lucide-react';
import { useToast } from '@/components/ui/Toast';
import { Button } from '@/components/ui/Button';
import { Field } from '@/components/ui/Field';
import { LumeLogo } from '@/components/ui/LumeLogo';
import { createOwnSalonAction } from '@/app/actions/salon';

/**
 * Quem tem equipe monta o próprio salão aqui, sem depender do suporte. Ela
 * vira a dona e continua com a agenda que já tem.
 */
export const CreateSalon: React.FC<{ name: string; city: string; brandName: string }> = ({ name, city, brandName }) => {
  const router = useRouter();
  const { success, error } = useToast();
  const [salonName, setSalonName] = useState(brandName);
  const [salonCity, setSalonCity] = useState(city);
  const [saving, setSaving] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await createOwnSalonAction({ name: salonName, city: salonCity });
      if (!res.success) { error('Não foi possível criar', res.error); return; }
      success('Salão criado', 'Agora adicione a sua equipe.');
      router.refresh();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-dvh bg-bg">
      <header className="surface-wine text-white">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 py-4 flex items-center justify-between">
          <LumeLogo variant="light" className="h-9" />
          <Link href="/dashboard" className="inline-flex items-center gap-1.5 rounded-full bg-white/15 hover:bg-white/25 px-3.5 py-2 text-caption font-semibold">
            <ArrowLeft className="h-4 w-4" /> Voltar ao painel
          </Link>
        </div>
      </header>
      <main className="max-w-3xl mx-auto px-4 sm:px-6 py-8 space-y-6 animate-fade-up">
        <div>
          <p className="inline-flex items-center gap-1.5 text-caption font-semibold text-wine-700"><Store className="h-3.5 w-3.5" /> Salão com equipe</p>
          <h1 className="text-h2 font-semibold text-heading tracking-tight mt-1">Monte o seu salão, {name.split(' ')[0]}</h1>
          <p className="text-body-sm text-n-600 mt-1">
            Para quem tem outras profissionais trabalhando com você. Cada uma continua com a própria agenda, e você acompanha tudo num lugar só.
          </p>
        </div>

        <ul className="grid gap-3 sm:grid-cols-3">
          {([
            [Users, 'Equipe', 'Crie a conta de quem ainda não usa a Lume ou convide quem já usa.'],
            [Wallet, 'Comissão', 'Defina quanto de cada atendimento fica com o salão. O financeiro de cada uma já desconta.'],
            [CalendarDays, 'Agenda do dia', 'Veja os horários de todo mundo e abra o painel de qualquer pessoa da equipe.'],
          ] as const).map(([Icon, title, text]) => (
            <li key={title} className="card p-4">
              <Icon className="h-5 w-5 text-wine-700" aria-hidden />
              <p className="mt-2 text-body-sm font-bold text-heading">{title}</p>
              <p className="text-caption text-n-600 mt-0.5">{text}</p>
            </li>
          ))}
        </ul>

        <form onSubmit={submit} className="card p-5 sm:p-6 space-y-5">
          <Field label="Nome do salão" required>
            <input required maxLength={80} value={salonName} onChange={e => setSalonName(e.target.value)} className="field-input" />
          </Field>
          <Field label="Cidade" hint="Aparece na página do salão.">
            <input maxLength={80} value={salonCity} onChange={e => setSalonCity(e.target.value)} placeholder="Ex.: Tatuí - SP" className="field-input" />
          </Field>
          <p className="text-caption text-n-500">
            Você vira a dona do salão. Tudo o que você atende continua na sua agenda, como hoje.
          </p>
          <div className="flex justify-end">
            <Button type="submit" loading={saving}>Criar meu salão</Button>
          </div>
        </form>
      </main>
    </div>
  );
};

export default CreateSalon;
