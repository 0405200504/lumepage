'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Store } from 'lucide-react';
import { useToast } from '@/components/ui/Toast';
import { Button } from '@/components/ui/Button';
import { respondSalonInviteAction } from '@/app/actions/salon';

export interface InviteView { id: string; salonName: string; invitedBy: string | null; sharePercent: number | null }

/**
 * Convite de um salão, no painel da profissional convidada. Nada muda até ela
 * aceitar: é aqui que ela consente que o salão veja a conta dela.
 */
export const SalonInviteBanner: React.FC<{ invites: InviteView[] }> = ({ invites }) => {
  const router = useRouter();
  const { success, error } = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const [hidden, setHidden] = useState<string[]>([]);

  const respond = async (inv: InviteView, accept: boolean) => {
    setBusy(`${inv.id}-${accept}`);
    try {
      const res = await respondSalonInviteAction(inv.id, accept);
      if (!res.success) { error('Não foi possível responder', res.error); return; }
      setHidden(h => [...h, inv.id]);
      if (accept) success(`Você entrou no ${res.salonName}`, 'A dona do salão já vê a sua agenda e o seu financeiro.');
      else success('Convite recusado', 'Nada mudou na sua conta.');
      router.refresh();
    } finally {
      setBusy(null);
    }
  };

  const visible = invites.filter(i => !hidden.includes(i.id));
  if (!visible.length) return null;

  return (
    <div className="max-w-[1440px] w-full mx-auto px-4 lg:px-8 pt-3 space-y-3">
      {visible.map(inv => (
        <section key={inv.id} className="card p-4 sm:p-5 flex flex-wrap items-center gap-4" aria-label={`Convite do ${inv.salonName}`}>
          <span className="grid h-10 w-10 place-items-center rounded-full bg-wine-50 text-wine-700 shrink-0"><Store className="h-5 w-5" aria-hidden /></span>
          <div className="min-w-0 flex-1 basis-64">
            <p className="text-body-sm font-bold text-heading">
              {inv.invitedBy ? `${inv.invitedBy} convidou você` : 'Você foi convidada'} para a equipe do {inv.salonName}
            </p>
            <p className="text-caption text-n-600 mt-0.5">
              Se aceitar, a dona e as gerentes do salão passam a ver e cuidar da sua agenda, dos seus contatos e do seu financeiro.
              {inv.sharePercent ? ` A comissão combinada é de ${String(inv.sharePercent).replace('.', ',')}% de cada atendimento para o salão.` : ''}
              {' '}A conta continua sendo sua, e dá para sair quando quiser em Configurações.
            </p>
          </div>
          <div className="flex gap-2 max-sm:w-full">
            <Button variant="secondary" size="sm" className="max-sm:flex-1" loading={busy === `${inv.id}-false`} disabled={!!busy} onClick={() => respond(inv, false)}>Recusar</Button>
            <Button size="sm" className="max-sm:flex-1" loading={busy === `${inv.id}-true`} disabled={!!busy} onClick={() => respond(inv, true)}>Aceitar</Button>
          </div>
        </section>
      ))}
    </div>
  );
};

export default SalonInviteBanner;
