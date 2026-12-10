import 'server-only';
import { cookies } from 'next/headers';
import { dbService } from '@/lib/supabase/db';
import type { SessionData } from '@/lib/auth/auth';
import type { Professional } from '@/types/database';
import { inSalon } from './rules';

/**
 * ============================================================================
 * Quem manda em qual salão — a regra única (dez/2026)
 * ============================================================================
 *
 * Hierarquia:
 *   · DONA / GERENTE: login com `profiles.is_salon_manager` e `profiles.salon_id`.
 *     Pode ter agenda própria (profiles.professional_id preenchido, o caso da
 *     dona que também atende) ou não (só administra).
 *   · EQUIPE: profissionais com `professionals.salon_id` = o salão. Cada uma
 *     tem o próprio login, agenda, clientes e financeiro.
 *
 * A dona/gerente vê e age sobre as contas da equipe. Três cuidados que a
 * versão anterior não tinha:
 *   1. O papel é lido do BANCO a cada checagem, não do cookie. Tirar alguém de
 *      gerente vale na hora (antes, valia só depois de 7 dias).
 *   2. Falha FECHADA: salão nulo não casa com nada. Antes, um gerente com
 *      salon_id nulo "era dono" de todas as contas sem salão da plataforma.
 *   3. Conta na lixeira não é gerenciável.
 */

export const ACTING_COOKIE = 'lume_acting';

/** O salão que este login administra, ou null (lido do banco). */
export async function managedSalonId(session: SessionData | null | undefined): Promise<string | null> {
  if (!session || session.role !== 'professional' || !session.profile_id) return null;
  // Sessão de suporte do admin ("Entrar como") nunca herda poder de gerente.
  if (session.impersonated_by) return null;
  try {
    const profile = await dbService.getProfileById(session.profile_id);
    if (!profile?.is_salon_manager || !profile.salon_id) return null;
    return profile.salon_id;
  } catch {
    return null;
  }
}

export { inSalon } from './rules';

/** A dona/gerente desta sessão pode agir sobre esta profissional? */
export async function managesProfessional(session: SessionData | null | undefined, professionalId: string): Promise<{ salonId: string; prof: Professional } | null> {
  const salonId = await managedSalonId(session);
  if (!salonId || !professionalId) return null;
  const prof = await dbService.getProfessionalById(professionalId).catch(() => null);
  return inSalon(salonId, prof) ? { salonId, prof: prof! } : null;
}

/**
 * A sessão do PAINEL: se a dona/gerente está "abrindo o painel" de alguém da
 * equipe (cookie lume_acting válido), a profissional da sessão passa a ser essa.
 * Cookie inválido (outra conta, saiu do salão, perdeu o papel) é ignorado.
 */
export async function withActing(session: SessionData): Promise<SessionData & { acting?: boolean; own_professional_id?: string | null }> {
  let acting: string | undefined;
  try { acting = (await cookies()).get(ACTING_COOKIE)?.value; } catch { acting = undefined; }
  if (!acting || acting === session.professional_id) return session;
  const ok = await managesProfessional(session, acting);
  if (!ok) return session;
  return { ...session, professional_id: acting, acting: true, own_professional_id: session.professional_id };
}
