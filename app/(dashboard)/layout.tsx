import React from 'react';
import { redirect } from 'next/navigation';
import { requireProfessional } from '@/lib/auth/session';
import { dbService } from '@/lib/supabase/db';
import { Sidebar } from '@/components/layout/Sidebar';
import { Header } from '@/components/layout/Header';
import { RouteTransition } from '@/components/layout/RouteTransition';
import { ActingBanner } from '@/components/salon/ActingBanner';
import { SalonInviteBanner, type InviteView } from '@/components/salon/SalonInviteBanner';
import { managedSalonId } from '@/lib/salon/access';
import { ImpersonationBanner } from '@/components/admin/ImpersonationBanner';
import { AdminNotices } from '@/components/dashboard/AdminNotices';
import { AIAgentChat } from '@/components/ai/AIAgentChat';
import { OnboardingTour } from '@/components/onboarding/OnboardingTour';
import { PlanosOverlay } from '@/components/subscription/PlanosOverlay';
import { ForcePasswordChange } from '@/components/auth/ForcePasswordChange';
import { AppSplash } from '@/components/ui/AppSplash';
import { mustChangePassword } from '@/lib/auth/must-change-password';
import { professionalPrecisaOnboarding } from '@/lib/auth/onboarding';
import { accessBlockFor, type AccessBlock } from '@/lib/subscription/access-rules';
import { ContaIndisponivelOverlay } from '@/components/subscription/ContaIndisponivelOverlay';
import type { CheckoutIdentity } from '@/lib/lp/site';

/**
 * Casca persistente do app (PWA).
 * Renderiza barra de navegação, header e chat UMA vez. Ao trocar de aba,
 * só o conteúdo (children) é substituído — a navegação não remonta, o que dá
 * a sensação de aplicativo nativo e elimina o "pisca/delay" a cada toque.
 */
export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await requireProfessional();

  // Senha temporária definida pelo suporte: destrava só depois que ela escolher a dela.
  const forcePasswordChange = await mustChangePassword(session);

  let brandName = '';
  let avatarUrl: string | null = null;
  let slug = '';
  // Por que a conta está bloqueada (teste/plano vencido, assinatura encerrada,
  // pausada/encerrada pelo admin) — ou null se pode usar o painel.
  let accessBlock: AccessBlock | null = null;
  let subscriptionStatus: string | null = null;
  // Carimbo do checkout: faz o pagamento na Hubla voltar pra ESTA conta.
  let checkoutIdentity: CheckoutIdentity | null = null;
  let precisaBoasVindas = false;
  // undefined = banco sem a migração v40; aí o tour cai no localStorage,
  // como era antes. true/false vêm da conta e valem em qualquer aparelho.
  let tourCompleted: boolean | undefined;

  if (session.professional_id) {
    try {
      const prof = await dbService.getProfessionalById(session.professional_id);
      if (prof) {
        // Conta criada com o Google que ainda não passou pelas boas-vindas.
        // O redirect acontece FORA do try: redirect() funciona lançando, e o
        // catch aqui embaixo engoliria o desvio.
        precisaBoasVindas = professionalPrecisaOnboarding(prof);

        brandName = prof.brand_name;
        avatarUrl = prof.profile_image_url ?? null;
        tourCompleted = prof.tour_completed_at === undefined ? undefined : prof.tour_completed_at !== null;
        slug = prof.slug;
        subscriptionStatus = prof.subscription_status ?? null;
        checkoutIdentity = {
          professionalId: prof.id,
          email: prof.email,
          name: prof.name || prof.brand_name,
          phone: prof.whatsapp,
        };

        // A MESMA regra que as actions e as rotas de IA usam
        // (lib/subscription/access-rules.ts): o que ela vê e o que ela consegue
        // fazer não podem divergir.
        accessBlock = accessBlockFor(prof);
      }
    } catch (e) {
      console.error('Erro ao buscar profissional no layout:', e);
    }
  }

  // Sem negócio e sem WhatsApp o painel não tem o que mostrar — completa antes.
  if (precisaBoasVindas) redirect('/bem-vinda');

  // Salão: "Meu salão" no menu da dona/gerente, e convites para a profissional
  // (só no painel DELA; não quando a dona está com o painel de alguém aberto).
  const salonManager = !session.acting && !!(await managedSalonId(session));
  const salonInvites: InviteView[] = [];
  if (!session.acting && !session.impersonated_by && session.professional_id) {
    const invites = await dbService.getSalonInvites({ professionalId: session.professional_id }).catch(() => []);
    for (const inv of invites) {
      const salon = await dbService.getSalonById(inv.salon_id).catch(() => null);
      if (salon) salonInvites.push({ id: inv.id, salonName: salon.name, invitedBy: inv.invited_by_name, sharePercent: inv.share_percent });
    }
  }

  return (
    <div className="flex min-h-screen bg-bg">
      {/* Cortina de abertura: só na primeira entrada de cada sessão, e some
          sozinha por CSS. Fica ANTES de tudo porque precisa estar no HTML do
          primeiro paint — inclusive por cima do paywall e da troca de senha,
          que são o que a profissional vê logo depois dela. */}
      <AppSplash />

      {(accessBlock === 'paused' || accessBlock === 'cancelled') && (
        <ContaIndisponivelOverlay reason={accessBlock} />
      )}
      {(accessBlock === 'trial_ended' || accessBlock === 'plan_expired' || accessBlock === 'subscription_ended') && (
        <PlanosOverlay identity={checkoutIdentity} reason={accessBlock} />
      )}
      {forcePasswordChange && <ForcePasswordChange />}

      <Sidebar
        role="professional"
        name={session.name}
        brandName={brandName || session.name}
        slug={slug}
        avatarUrl={avatarUrl}
        salonManager={salonManager}
      />

      <div className="flex-1 flex flex-col min-w-0">
        {/* Admin "entrando como": faixa fixa, impossível de ignorar. */}
        {session.impersonated_by && (
          <ImpersonationBanner
            brandName={brandName || session.name}
            adminEmail={session.impersonated_by}
            readOnly={session.readonly !== false}
            expiresAt={session.exp}
          />
        )}
        {session.acting && <ActingBanner brandName={brandName || 'profissional'} />}
        <Header
          userName={session.name}
          userEmail={session.email}
          avatarUrl={avatarUrl}
          role="professional"
        />

        {salonInvites.length > 0 && <SalonInviteBanner invites={salonInvites} />}

        {/* Avisos publicados pelo admin em /admin/broadcast */}
        <AdminNotices professionalId={session.professional_id ?? ''} subscriptionStatus={subscriptionStatus} />

        {/* A rolagem é da JANELA, não de um contêiner interno: é o que faz a
            topbar colapsar e a barra do navegador sumir no celular. */}
        {/* pb-24 no celular: o botão da Ana (canto inferior direito) não pode cobrir
            a última linha da tela. */}
        <main className="flex-1 w-full max-w-[1440px] mx-auto px-4 lg:px-8 pt-1 pb-24 lg:pb-12">
          <RouteTransition>{children}</RouteTransition>
        </main>
      </div>

      {/* Barra de abas do celular. O `pb-24` do <main> já reservava o espaço
          que ela ocupa — antes, para o FAB solto. */}

      <AIAgentChat />

      {/* Tour de boas-vindas — só no primeiro contato da profissional (o
          controle é por localStorage, dentro do componente).

          NÃO monta enquanto houver um bloqueio na frente: com o paywall ou a
          troca de senha obrigatória abertos, o tour navegaria por baixo de uma
          tela que ela não consegue fechar. */}
      {!accessBlock && !forcePasswordChange && (
        <OnboardingTour
          firstName={session.name?.split(' ')[0]}
          professionalId={session.professional_id ?? undefined}
          tourCompleted={tourCompleted}
        />
      )}
    </div>
  );
}
