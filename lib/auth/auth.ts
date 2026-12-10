import { cookies } from 'next/headers';
import { isSupabaseConfigured, getSupabaseAdmin, freshAuthClient } from '../supabase/client';
import { dbService } from '../supabase/db';
import { Profile } from '@/types/database';
import { DEMO_PROFESSIONAL_ID, DEMO_PROFILE_ID, DEMO_EMAIL, DEMO_NAME } from '@/lib/demo';
import { signSession, verifySession } from './cookie';
import { logAccessEvent } from '../access-tokens';
import { precisaOnboarding, slugLivre } from './onboarding';
import { claimOrphanOnSignup } from '../subscription/orphans';
import { resolvePlan } from '../subscription/entitlements';
import { sendMail } from '../mail';
import { welcomeEmail } from '../mail-templates';
import { needsEmailConfirmation, createdAfterConfirmationCutoff } from './email-confirm';

const EMAIL_NOT_CONFIRMED_MSG = 'Confirme seu e-mail antes de entrar. Procure a mensagem da Lume na sua caixa de entrada (e no spam).';

/**
 * ESCOPOS DE SESSÃO
 * -----------------
 * Antes existia um único cookie (`lume_session`) para admin e profissional. Como o
 * login (inclusive o da conta teste) sempre sobrescrevia esse cookie, entrar na conta
 * demo derrubava a sessão de Super Admin. Agora cada escopo tem o seu cookie e os dois
 * convivem: dá para estar logado como admin e como profissional ao mesmo tempo.
 *
 * O cookie legado continua sendo LIDO (ninguém é deslogado no deploy) e é apagado assim
 * que a pessoa faz login de novo.
 */
const LEGACY_COOKIE_NAME = 'lume_session';
export const ADMIN_COOKIE_NAME = 'lume_admin_session';
export const PRO_COOKIE_NAME = 'lume_pro_session';

/** 'admin' = Super Admin da Lume. 'pro' = profissional ou gerente de salão. */
export type SessionScope = 'admin' | 'pro';

const SESSION_COOKIE_OPTS = {
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'lax' as const,
  maxAge: 60 * 60 * 24 * 7, // 7 dias
  path: '/',
};

/** Em qual escopo esta sessão vive. */
export const scopeOfRole = (role: string): SessionScope =>
  role === 'super_admin' ? 'admin' : 'pro';

const cookieForScope = (scope: SessionScope): string =>
  scope === 'admin' ? ADMIN_COOKIE_NAME : PRO_COOKIE_NAME;

/** Grava a sessão no cookie do escopo certo e limpa o cookie legado. */
async function writeSessionCookie(data: SessionData): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.set(cookieForScope(scopeOfRole(data.role)), signSession(data), SESSION_COOKIE_OPTS);
  cookieStore.delete(LEGACY_COOKIE_NAME);
}

export interface SessionData {
  profile_id: string;
  auth_user_id: string | null;
  name: string;
  email: string;
  role: 'super_admin' | 'professional';
  professional_id: string | null;
  salon_id?: string | null;
  is_salon_manager?: boolean;
  /** E-mail do admin que está "entrando como" esta profissional (FASE 1.3). */
  impersonated_by?: string;
  /**
   * Sessão de suporte em modo LEITURA: nenhuma mutação passa (ver
   * lib/auth/authorize-professional.ts). É o que permite investigar a conta de uma
   * cliente real sem risco de mexer no dado dela por engano.
   */
  readonly?: boolean;
  /** Para onde o botão "Sair" do banner devolve o admin (o detalhe da conta). */
  return_to?: string;
  /** Expiração em epoch-ms. Usada pela impersonação (30 min); ausente = validade do cookie. */
  exp?: number;
}

/** Monta o SessionData a partir do perfil (inclui dados de gerente de salão). */
function buildSession(profile: Profile, authUserId: string | null): SessionData {
  return {
    profile_id: profile.id,
    auth_user_id: authUserId,
    name: profile.name,
    email: profile.email,
    role: profile.role,
    professional_id: profile.professional_id,
    salon_id: profile.salon_id ?? null,
    is_salon_manager: profile.is_salon_manager ?? false,
  };
}

export const authService = {
  // Login
  login: async (email: string, password?: string): Promise<{ success: boolean; profile?: Profile; error?: string; needsConfirmation?: boolean }> => {
    const cleanEmail = email.trim().toLowerCase();

    if (isSupabaseConfigured) {
      try {
        // 1. Confere a senha num cliente DESCARTÁVEL (ver freshAuthClient): o
        //    cliente compartilhado guardava a sessão na memória do servidor.
        const { data: authData, error: authError } = await freshAuthClient().auth.signInWithPassword({
          email: cleanEmail,
          password: password || '',
        });

        if (authError) {
          // Com "Confirm email" ligado no Supabase, o próprio GoTrue recusa assim.
          if (authError.code === 'email_not_confirmed' || /not confirmed/i.test(authError.message)) {
            return { success: false, needsConfirmation: true, error: EMAIL_NOT_CONFIRMED_MSG };
          }
          return { success: false, error: 'E-mail ou senha incorretos.' };
        }

        // E com ele desligado, quem barra somos nós.
        if (authData.user && needsEmailConfirmation(authData.user)) {
          return { success: false, needsConfirmation: true, error: EMAIL_NOT_CONFIRMED_MSG };
        }

        if (authData.user) {
          // 2. Buscar o perfil correspondente
          const profile = await dbService.getProfileByAuthUserId(authData.user.id);
          if (!profile) {
            // Se o profile não existe, mas o login passou, podemos estar sem profile configurado
            return { success: false, error: 'Perfil do usuário não encontrado nas tabelas do sistema.' };
          }

          // 3. Salvar cookie de sessão para redundância e rapidez nas rotas do servidor
          const sessionData: SessionData = buildSession(profile, authData.user.id);

          await writeSessionCookie(sessionData);

          // Compra órfã da Hubla: antes era vinculada no cadastro, o que deixava
          // quem soubesse o e-mail de quem pagou criar a conta e ficar com o plano.
          // Agora só depois de provar o e-mail (este login só passa confirmado).
          // Uma consulta, só para contas novas; nas seguintes não acha nada.
          if (profile.role === 'professional' && profile.professional_id && createdAfterConfirmationCutoff(authData.user.created_at)) {
            const paid = await claimOrphanOnSignup(cleanEmail, profile.professional_id, 'signup');
            if (paid) {
              await sendMail({ to: cleanEmail, ...welcomeEmail({ name: profile.name, email: cleanEmail, paid: { plan: resolvePlan(paid.plan), endsAt: paid.endsAt, months: paid.months } }) })
                .catch(() => undefined);
            }
          }

          return { success: true, profile };
        }
      } catch (e: any) {
        return { success: false, error: e.message || 'Ocorreu um erro ao autenticar.' };
      }
    }

    // --- FALLBACK MOCK ---
    // Buscar perfil no mock
    const profile = await dbService.getProfileByEmail(cleanEmail);
    if (!profile) {
      return { success: false, error: 'Usuário não encontrado. Use admin@lume.com ou amanda@estetica.com.' };
    }

    // No Mock aceitamos qualquer senha para fins de facilidade de testes
    const sessionData: SessionData = buildSession(profile, null);

    await writeSessionCookie(sessionData);

    return { success: true, profile };
  },

  /**
   * Login/cadastro via Google. O cliente faz o OAuth (Supabase) e nos envia o
   * access_token; aqui validamos esse token no servidor (não confiar no cliente),
   * resolvemos/criamos a profissional e montamos o MESMO cookie assinado do login
   * por senha. Conta nova via Google já nasce com o trial de 7 dias (default do banco).
   */
  loginWithGoogle: async (accessToken: string): Promise<{ success: boolean; error?: string; role?: string; needsOnboarding?: boolean; salonOnly?: boolean }> => {
    if (!isSupabaseConfigured) return { success: false, error: 'Login indisponível no momento.' };
    const admin = getSupabaseAdmin();
    if (!admin) return { success: false, error: 'Serviço de login indisponível.' };

    // 1. Valida o token contra o Supabase (verifica a assinatura do JWT) e obtém o usuário.
    const { data: userData, error: userErr } = await admin.auth.getUser(accessToken);
    const user = userData?.user;
    if (userErr || !user?.email) return { success: false, error: 'Não foi possível validar sua conta Google.' };

    const cleanEmail = user.email.trim().toLowerCase();
    const meta = (user.user_metadata || {}) as { full_name?: string; name?: string };
    const displayName = meta.full_name || meta.name || cleanEmail.split('@')[0];

    try {
      // 2. Perfil já existente (por auth_user_id ou por e-mail).
      let profile = await dbService.getProfileByAuthUserId(user.id);
      if (!profile) profile = await dbService.getProfileByEmail(cleanEmail);

      // 3. Resolve a profissional vinculada (existente ou cria uma nova).
      let professionalId = profile?.professional_id ?? null;
      let criouAgora = false;
      // Gerente de salão sem agenda própria: entra como gerente. Antes, o login
      // com Google criava uma profissional "fantasma" no e-mail dela.
      const soGerente = !!profile?.is_salon_manager && !professionalId;
      if (!professionalId && !soGerente) {
        const { data: existing } = await admin
          .from('professionals')
          .select('id')
          .eq('email', cleanEmail)
          .is('deleted_at', null)
          .limit(1)
          .maybeSingle();

        if (existing?.id) {
          professionalId = existing.id;
        } else {
          professionalId = crypto.randomUUID();
          await dbService.createProfessional({
            id: professionalId, owner_user_id: null, name: displayName, brand_name: displayName,
            slug: await slugLivre(displayName, professionalId), email: cleanEmail, whatsapp: '',
            instagram: null, logo_url: null, profile_image_url: null,
            primary_color: '#500b18', secondary_color: '#eccbd2',
            address: null, city: null, state: null, description: null, public_bio: null,
            status: 'active',
          });
          criouAgora = true;
        }
      }

      // 4. Garante o profile vinculado (auth_user_id + professional_id + role).
      if (!profile) {
        const { data: created, error: insErr } = await admin
          .from('profiles')
          .insert({ auth_user_id: user.id, email: cleanEmail, name: displayName, role: 'professional', professional_id: professionalId })
          .select()
          .single();
        if (insErr || !created) return { success: false, error: 'Falha ao criar o perfil de acesso.' };
        profile = created;
      } else if (soGerente) {
        if (profile.auth_user_id !== user.id) {
          const { data: updated } = await admin.from('profiles').update({ auth_user_id: user.id }).eq('id', profile.id).select().single();
          if (updated) profile = updated;
        }
      } else if (profile.professional_id !== professionalId || profile.auth_user_id !== user.id) {
        const { data: updated } = await admin
          .from('profiles')
          .update({ professional_id: professionalId, auth_user_id: user.id })
          .eq('id', profile.id)
          .select()
          .single();
        if (updated) profile = updated;
      }

      if (!profile) return { success: false, error: 'Não foi possível carregar o perfil de acesso.' };

      // 5. Monta o cookie de sessão assinado (mesmo formato do login por senha).
      const sessionData: SessionData = buildSession(profile, user.id);
      await writeSessionCookie(sessionData);
      await logAccessEvent({ professionalId, email: cleanEmail, method: 'google' });

      // Conta nova de quem já tinha pago na Hubla com este e-mail (o Google já
      // provou que o e-mail é dela): o plano ativa agora.
      if (criouAgora && professionalId) {
        const paid = await claimOrphanOnSignup(cleanEmail, professionalId, 'google');
        if (paid) {
          await sendMail({ to: cleanEmail, ...welcomeEmail({ name: displayName, email: cleanEmail, paid: { plan: resolvePlan(paid.plan), endsAt: paid.endsAt, months: paid.months } }) })
            .catch(() => undefined);
        }
      }

      // 6. Quem entra pelo Google pula o formulário de cadastro: chega sem nome
      //    de negócio e sem WhatsApp. Sinaliza para a tela de boas-vindas
      //    (/bem-vinda) coletar isso antes de soltar no painel.
      const needsOnboarding = profile.role === 'professional' && !!professionalId
        ? (criouAgora || await precisaOnboarding(professionalId))
        : false;

      return { success: true, role: profile.role, needsOnboarding, salonOnly: soGerente };
    } catch (e: any) {
      return { success: false, error: e.message || 'Erro ao entrar com Google.' };
    }
  },

  // Login da CONTA TESTE (demo) — sem senha; sessão self-contained
  loginDemo: async (): Promise<boolean> => {
    const sessionData: SessionData = {
      profile_id: DEMO_PROFILE_ID,
      auth_user_id: null,
      name: DEMO_NAME,
      email: DEMO_EMAIL,
      role: 'professional',
      professional_id: DEMO_PROFESSIONAL_ID,
      salon_id: null,
      is_salon_manager: false,
    };
    // Escopo 'pro': entrar na conta teste NÃO derruba mais a sessão de admin.
    await writeSessionCookie(sessionData);
    return true;
  },

  /**
   * Logout. Sem escopo, encerra tudo (comportamento antigo). Com escopo, encerra só
   * aquele painel — sair do admin não desloga a profissional e vice-versa.
   */
  logout: async (scope?: SessionScope): Promise<boolean> => {
    try {
      const cookieStore = await cookies();
      if (!scope || scope === 'admin') cookieStore.delete(ADMIN_COOKIE_NAME);
      if (!scope || scope === 'pro') cookieStore.delete(PRO_COOKIE_NAME);
      if (!scope) cookieStore.delete(LEGACY_COOKIE_NAME);
      // A sessão é só o nosso cookie: não há sessão do Supabase no servidor a encerrar.
      return true;
    } catch (e) {
      console.error('Erro ao realizar logout:', e);
      return false;
    }
  },

  /**
   * Sessão atual.
   * - `scope` definido → lê SÓ aquele escopo (é o que o /admin e o /dashboard usam).
   * - `scope` omitido → profissional primeiro, admin como fallback. Mantém o
   *   comportamento das rotas que não distinguem painel (API, bot, página inicial).
   */
  getCurrentUser: async (scope?: SessionScope): Promise<SessionData | null> => {
    let cookieStore;
    try {
      cookieStore = await cookies();
    } catch (e: any) {
      if (e.message && e.message.includes('Dynamic server usage')) {
        throw e;
      }
      return null;
    }

    /** Lê e valida o cookie de um escopo (com fallback no cookie legado). */
    const readScope = (want: SessionScope): SessionData | null => {
      const scoped = verifySession<SessionData>(cookieStore!.get(cookieForScope(want))?.value);
      // Sessão de impersonação expirada é sessão inexistente (o cookie até dura mais,
      // mas o payload assinado carrega o prazo real).
      if (scoped?.exp && Date.now() > scoped.exp) return null;
      if (scoped && scopeOfRole(scoped.role) === want) return scoped;
      // Compatibilidade: quem já estava logado antes da separação continua logado.
      const legacy = verifySession<SessionData>(cookieStore!.get(LEGACY_COOKIE_NAME)?.value);
      if (legacy && scopeOfRole(legacy.role) === want) return legacy;
      return null;
    };

    try {
      if (scope) return readScope(scope);

      // Sem cookie = sem sessão. Antes havia um "plano B" que perguntava ao
      // cliente do Supabase compartilhado quem estava logada — no servidor ele
      // devolvia a ÚLTIMA pessoa que entrou naquela instância, e uma requisição
      // sem cookie nenhum (chat da Ana, voz, push) agia em nome dela.
      return readScope('pro') ?? readScope('admin');
    } catch (e: any) {
      if (e.digest === 'DYNAMIC_SERVER_USAGE' || (e.message && e.message.includes('Dynamic server usage'))) {
        throw e;
      }
      console.error('Falha ao decodificar sessão:', e);
      return null;
    }
  }
};
export default authService;
