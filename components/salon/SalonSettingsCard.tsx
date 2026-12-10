'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Store } from 'lucide-react';
import { useToast } from '@/components/ui/Toast';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { leaveSalonAction } from '@/app/actions/salon';

/**
 * O salão, em Configurações:
 *   · sem salão → convite para montar o dela (quem tem equipe);
 *   · dona/gerente → atalho para o painel do salão;
 *   · da equipe → de qual salão ela faz parte, a comissão, e o botão de sair.
 */
export const SalonSettingsCard: React.FC<{
  salonName: string | null;
  isManager: boolean;
  sharePercent: number | null;
}> = ({ salonName, isManager, sharePercent }) => {
  const router = useRouter();
  const { success, error } = useToast();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);

  const leave = async () => {
    setBusy(true);
    try {
      const res = await leaveSalonAction();
      if (!res.success) { error('Não foi possível sair', res.error); return; }
      success('Você saiu do salão', 'A sua conta continua igual. O salão deixou de ver a sua agenda e o seu financeiro.');
      router.refresh();
    } finally { setBusy(false); setConfirm(false); }
  };

  return (
    <section className="card p-5 sm:p-6 mt-6 flex flex-wrap items-center gap-4" aria-labelledby="salao-titulo">
      <span className="grid h-10 w-10 place-items-center rounded-full bg-wine-50 text-wine-700 shrink-0"><Store className="h-5 w-5" aria-hidden /></span>
      <div className="min-w-0 flex-1 basis-64">
        <h2 id="salao-titulo" className="text-body font-bold text-heading">
          {!salonName ? 'Salão com equipe' : isManager ? `Você administra o ${salonName}` : `Você faz parte do ${salonName}`}
        </h2>
        <p className="text-caption text-n-600 mt-0.5">
          {!salonName
            ? 'Tem outras profissionais trabalhando com você? Monte o seu salão: cada uma com a própria agenda, e você acompanhando tudo e definindo a comissão de cada uma.'
            : isManager
              ? 'No painel do salão você vê os números e a agenda da equipe, define comissões e adiciona pessoas.'
              : <>A dona do salão vê a sua agenda, os seus contatos e o seu financeiro. {sharePercent ? `A comissão do salão é de ${String(sharePercent).replace('.', ',')}% de cada atendimento.` : 'Não há comissão definida.'}</>}
        </p>
      </div>
      {!salonName || isManager ? (
        <Link href="/salon" className="inline-flex items-center justify-center rounded-full surface-wine px-4 py-2.5 text-caption font-semibold text-white max-sm:w-full">
          {!salonName ? 'Montar meu salão' : 'Abrir o painel do salão'}
        </Link>
      ) : (
        <Button variant="secondary" size="sm" onClick={() => setConfirm(true)} className="max-sm:w-full">Sair do salão</Button>
      )}

      <ConfirmDialog
        isOpen={confirm}
        title={`Sair do ${salonName ?? 'salão'}?`}
        description="A sua conta continua igual, com a agenda, os contatos e o financeiro. O salão deixa de ver e de mexer, e a comissão para de ser descontada."
        confirmText="Sair do salão"
        cancelText="Voltar"
        type="warning"
        onConfirm={leave}
        onCancel={() => setConfirm(false)}
        isLoading={busy}
      />
    </section>
  );
};

export default SalonSettingsCard;
