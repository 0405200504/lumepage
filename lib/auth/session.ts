import { redirect } from 'next/navigation';
import { authService, SessionData, SessionScope } from './auth';
import { requireAdminPage } from './require-admin';
import { managedSalonId, withActing } from '@/lib/salon/access';

// O cookie de "abrir o painel" de alguém da equipe mora em lib/salon/access.ts.
export { ACTING_COOKIE } from '@/lib/salon/access';

/**
 * Garante que o usuário esteja logado.
 * Caso contrário, redireciona para /login.
 *
 * `scope` restringe a leitura a um painel: 'pro' ignora a sessão de admin e
 * vice-versa. Sem escopo, mantém o comportamento antigo (qualquer sessão serve).
 */
export async function requireAuth(scope?: SessionScope): Promise<SessionData> {
  const session = await authService.getCurrentUser(scope);
  if (!session) {
    redirect('/login');
  }
  return session;
}

/**
 * Garante que o usuário logado seja um profissional — OU a dona/gerente de um
 * salão "abrindo o painel" de alguém da equipe (ver lib/salon/access.ts).
 *
 * A dona que também atende tem a própria agenda: sem "abrir" ninguém, ela cai
 * no painel dela. A gerente que só administra (sem agenda) vai para /salon.
 */
export async function requireProfessional(): Promise<SessionData & { acting?: boolean; own_professional_id?: string | null }> {
  // Escopo 'pro': o painel da profissional nunca herda a sessão de admin.
  const session = await requireAuth('pro');

  if (session.role === 'super_admin') {
    redirect('/admin');
  }

  const panel = await withActing(session);
  if (panel.professional_id) return panel;

  if (await managedSalonId(session)) redirect('/salon');
  redirect('/login?error=no_professional_profile');
}

/**
 * Garante que o usuário logado seja DONA/GERENTE de um salão (papel lido do
 * banco, não do cookie). Devolve a sessão e o id do salão.
 */
export async function requireSalonManager(): Promise<SessionData & { salon_id: string }> {
  const session = await requireAuth('pro');
  if (session.role === 'super_admin') redirect('/admin');
  const salonId = await managedSalonId(session);
  if (!salonId) {
    redirect(session.professional_id ? '/dashboard' : '/login');
  }
  return { ...session, salon_id: salonId, is_salon_manager: true };
}

/**
 * Garante que o usuário logado seja um super administrador da Lume.
 * Lê apenas o cookie de admin (ver lib/auth/require-admin.ts).
 */
export async function requireAdmin(): Promise<SessionData> {
  return requireAdminPage();
}
