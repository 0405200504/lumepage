import React from 'react';
import { redirect } from 'next/navigation';
import { requireProfessional } from '@/lib/auth/session';
import { dbService } from '@/lib/supabase/db';
import { Sidebar } from '@/components/layout/Sidebar';
import { Header } from '@/components/layout/Header';
import { RouteTransition } from '@/components/layout/RouteTransition';
import { ActingBanner } from '@/components/salon/ActingBanner';
import { ImpersonationBanner } from '@/components/admin/ImpersonationBanner';
import { AdminNotices } from '@/components/dashboard/AdminNotices';
import { AIAgentChat } from '@/components/ai/AIAgentChat';
import { ScreenHelp } from '@/components/onboarding/ScreenHelp';
import { SetupAutoOpen } from '@/components/onboarding/SetupAutoOpen';
import { PlanosOverlay } from '@/components/subscription/PlanosOverlay';
import { ForcePasswordChange } from '@/components/auth/ForcePasswordChange';
import { AppSplash } from '@/components/ui/AppSplash';
import { mustChangePassword } from '@/lib/auth/must-change-password';
import { professionalPrecisaOnboarding } from '@/lib/auth/onboarding';
import { isDemo } from '@/lib/demo';
import { isNewAccount } from '@/lib/onboarding/first-steps';
import { planEnforced } from '@/lib/subscription/entitlements';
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
  let pendingConversations = 0;
  // Por que a conta está bloqueada (teste/plano vencido, assinatura encerrada,
  // pausada/encerrada pelo admin) — ou null se pode usar o painel.
  let accessBlock: AccessBlock | null = null;
  let subscriptionPlan: string | null = null;
  let subscriptionStatus: string | null = null;
  let enforcePlan = false;
  // Carimbo do checkout: faz o pagamento na Hubla voltar pra ESTA conta.
  let checkoutIdentity: CheckoutIdentity | null = null;
  let precisaBoasVindas = false;
  // Conta nova que ainda não passou pela configuração guiada (/comecar).
  // `undefined` = banco sem a migração v40: quem decide é o aparelho.
  let setupConcluido: boolean | undefined;
  let semServicos = false;
  // A ajuda "Como funciona esta tela" só abre sozinha nas primeiras semanas.
  let contaNova = false;

  if (session.professional_id) {
    try {
      const [prof, paused] = await Promise.all([
        dbService.getProfessionalById(session.professional_id),
        dbService.getPausedConversations(session.professional_id).catch(() => []),
      ]);
      if (prof) {
        // Conta criada com o Google que ainda não passou pelas boas-vindas.
        // O redirect acontece FORA do try: redirect() funciona lançando, e o
        // catch aqui embaixo engoliria o desvio.
        precisaBoasVindas = professionalPrecisaOnboarding(prof);

        brandName = prof.brand_name;
        avatarUrl = prof.profile_image_url ?? null;
        setupConcluido = prof.tour_completed_at === undefined ? undefined : prof.tour_completed_at !== null;
        contaNova = isNewAccount(prof.created_at);
        slug = prof.slug;
        subscriptionPlan = prof.subscription_plan ?? null;
        subscriptionStatus = prof.subscription_status ?? null;
        checkoutIdentity = {
          professionalId: prof.id,
          email: prof.email,
          name: prof.name || prof.brand_name,
          phone: prof.whatsapp,
        };

        // Contas legadas nunca são limitadas por plano.
        enforcePlan = planEnforced({ createdAt: prof.created_at, status: prof.subscription_status });

        // A MESMA regra que as actions e as rotas de IA usam
        // (lib/subscription/access-rules.ts): o que ela vê e o que ela consegue
        // fazer não podem divergir.
        accessBlock = accessBlockFor(prof);
      }
      pendingConversations = paused.length;

      // Só consulta os serviços de quem ainda pode precisar da configuração.
      if (setupConcluido !== true) {
        const services = await dbService.getServicesByProfessional(session.professional_id).catch(() => null);
        semServicos = services !== null && services.length === 0;
      }
    } catch (e) {
      console.error('Erro ao buscar profissional no layout:', e);
    }
  }

  // Quem pode ser mandado para a configuração guiada: a própria dona da
  // conta, sem bloqueio na frente. Suporte e gerente de salão olham o painel
  // como ele está.
  const podeConfigurar = !session.impersonated_by && !session.is_salon_manager
    && !isDemo(session.professional_id) && !accessBlock && !forcePasswordChange;

  // Sem negócio e sem WhatsApp o painel não tem o que mostrar — completa antes.
  // E conta nova sem nenhum serviço: ninguém conseguiria agendar, então o
  // primeiro login cai direto na configuração guiada.
  if (podeConfigurar && (precisaBoasVindas || (semServicos && setupConcluido === false))) redirect('/comecar');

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
        plan={subscriptionPlan}
        enforcePlan={enforcePlan}
        pendingConversations={pendingConversations}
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
        {session.is_salon_manager && <ActingBanner brandName={brandName || 'profissional'} />}
        <Header
          userName={session.name}
          userEmail={session.email}
          avatarUrl={avatarUrl}
          role="professional"
        />

        {/* Avisos publicados pelo admin em /admin/broadcast */}
        <AdminNotices professionalId={session.professional_id ?? ''} subscriptionStatus={subscriptionStatus} />

        {/* A rolagem é da JANELA, não de um contêiner interno: é o que faz a
            topbar colapsar e a barra do navegador sumir no celular. */}
        {/* pb-24 no celular: o botão da Ana (canto inferior direito) não pode cobrir
            a última linha da tela. */}
        <main className="flex-1 w-full max-w-[1440px] mx-auto px-4 lg:px-8 pt-1 pb-24 lg:pb-12">
          {session.professional_id && (
            <ScreenHelp professionalId={session.professional_id} autoShow={contaNova && !session.impersonated_by} />
          )}
          <RouteTransition>{children}</RouteTransition>
        </main>
      </div>

      {/* Barra de abas do celular. O `pb-24` do <main> já reservava o espaço
          que ela ocupa — antes, para o FAB solto. */}

      <AIAgentChat />

      {/* Banco sem a migração v40: a conta não guarda se a configuração
          guiada já foi feita, então o aparelho decide (components/onboarding). */}
      {podeConfigurar && semServicos && setupConcluido === undefined && session.professional_id && (
        <SetupAutoOpen professionalId={session.professional_id} />
      )}
    </div>
  );
}
