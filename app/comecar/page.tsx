import React from 'react';
import { redirect } from 'next/navigation';
import { requireProfessional } from '@/lib/auth/session';
import { dbService } from '@/lib/supabase/db';
import { professionalPrecisaOnboarding } from '@/lib/auth/onboarding';
import { accessBlockFor } from '@/lib/subscription/access-rules';
import { canAccess } from '@/lib/subscription/entitlements';
import { checkUazapiStatus, uazapiAdminConfigured } from '@/lib/uazapi';
import { isDemo } from '@/lib/demo';
import { SetupWizard, type SingleEntry } from '@/components/onboarding/setup/SetupWizard';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Vamos começar | Lume',
};

const SINGLE: SingleEntry[] = ['servicos', 'horarios', 'pagina', 'whatsapp'];

/**
 * Configuração guiada.
 *
 *   /comecar               → o caminho inteiro (abre sozinho na conta nova)
 *   /comecar?passo=servicos|horarios|pagina|whatsapp
 *                          → só aquele pedaço, vindo da lista de Primeiros
 *                            passos; no fim volta para a Início
 *
 * Fica FORA do painel de propósito: sem menu, sem abas, sem nada para clicar
 * além da pergunta da vez.
 */
export default async function ComecarPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const session = await requireProfessional();
  const professionalId = session.professional_id!;

  // Suporte "entrando como" em modo leitura: nada aqui conseguiria gravar.
  if (session.impersonated_by && session.readonly !== false) redirect('/dashboard');

  const prof = await dbService.getProfessionalById(professionalId);
  if (!prof) redirect('/login');

  // Conta bloqueada (teste vencido, plano encerrado…): quem explica é o painel.
  if (accessBlockFor(prof)) redirect('/dashboard');

  const sp = await searchParams;
  const passo = Array.isArray(sp.passo) ? sp.passo[0] : sp.passo;
  const needsProfile = professionalPrecisaOnboarding(prof);
  // Sem os dados básicos, o atalho vira o caminho inteiro (que começa por eles).
  const single = !needsProfile && SINGLE.includes(passo as SingleEntry) ? (passo as SingleEntry) : null;

  const [services, rules, waSettings, site] = await Promise.all([
    dbService.getServicesByProfessional(professionalId).catch(() => []),
    dbService.getAvailabilityRulesByProfessional(professionalId).catch(() => []),
    dbService.getWhatsAppSettings(professionalId).catch(() => null),
    dbService.getProfessionalSite(professionalId).catch(() => null),
  ]);
  // Página já começada (rascunho ou no ar): pelo atalho, quem mexe nela é o
  // editor. No caminho inteiro, a configuração decide (só retoma o rascunho
  // que ela mesma começou neste aparelho).
  if (single === 'pagina' && site) redirect('/dashboard/site');

  // Mensagens automáticas: só aparece se o plano tem e se dá para conectar
  // (instância já criada, ou o servidor sabe criar uma na hora).
  let whatsappConnected: boolean | null = null;
  if (canAccess(prof, 'whatsappBot') && !isDemo(professionalId)) {
    const hasInstance = !!(waSettings?.uazapi_url && waSettings?.uazapi_token);
    if (hasInstance) {
      const st = await checkUazapiStatus(waSettings!.uazapi_url!, waSettings!.uazapi_token!).catch(() => null);
      whatsappConnected = st?.status === 'open';
    } else if (uazapiAdminConfigured()) {
      whatsappConnected = false;
    }
  }
  if (single === 'whatsapp' && whatsappConnected === null) redirect('/dashboard/whatsapp');

  const baseUrl = (process.env.NEXT_PUBLIC_APP_URL || '').replace(/\/+$/, '') || 'https://www.lumepage.com.br';

  return (
    <SetupWizard
      professionalId={professionalId}
      name={prof.name || ''}
      brandName={prof.brand_name === prof.name && needsProfile ? '' : prof.brand_name || ''}
      whatsapp={prof.whatsapp || ''}
      slug={prof.slug || ''}
      primaryColor={prof.primary_color || '#6B1525'}
      baseUrl={baseUrl}
      needsProfile={needsProfile}
      services={services}
      rules={rules}
      whatsappConnected={whatsappConnected}
      isDemo={isDemo(professionalId)}
      existingSiteStatus={site?.status ?? null}
      seed={{
        photoUrl: prof.profile_image_url || '',
        instagram: (prof.instagram || '').replace(/^@/, ''),
        city: prof.city || '',
        address: prof.address || '',
        email: prof.email || '',
        logoUrl: prof.logo_url || '',
      }}
      single={single}
      // "Montar com a Ana": precisa da IA configurada e de conta que grava.
      ana={!!process.env.OPENAI_API_KEY && !isDemo(professionalId)}
    />
  );
}
