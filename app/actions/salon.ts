'use server';

import { randomBytes } from 'crypto';
import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { authService } from '@/lib/auth/auth';
import { dbService } from '@/lib/supabase/db';
import { ACTING_COOKIE, managedSalonId, managesProfessional } from '@/lib/salon/access';
import { isSupabaseConfigured, getSupabaseAdmin } from '@/lib/supabase/client';
import { slugLivre } from '@/lib/auth/onboarding';
import { normalizeSlug } from '@/lib/site/slug';
import { normalizeWhatsapp } from '@/lib/whatsapp';
import { sanitizeRepasse } from '@/lib/repasse';
import type { Salon } from '@/types/database';

/**
 * ============================================================================
 * Salão com equipe — ações da DONA/GERENTE e da profissional da equipe
 * ============================================================================
 * Quem é quem e quem pode o quê: lib/salon/access.ts. Toda ação aqui confere
 * o papel no banco (não no cookie) e falha fechada.
 */

type Fail = { success: false; error: string };
const fail = (error: string): Fail => ({ success: false, error });
const errMsg = (e: unknown, fallback: string) => (e instanceof Error && e.message ? e.message : fallback);

function revalidateSalon() {
  revalidatePath('/salon');
  revalidatePath('/dashboard', 'layout');
}

async function currentManager() {
  const session = await authService.getCurrentUser('pro');
  const salonId = await managedSalonId(session);
  return session && salonId ? { session, salonId } : null;
}

/** Sessão da PRÓPRIA profissional (nunca a de quem está com o painel dela aberto). */
async function currentOwnProfessional() {
  const session = await authService.getCurrentUser('pro');
  if (!session?.professional_id || session.role !== 'professional') return null;
  if (session.impersonated_by) return null; // suporte do admin não aceita convite por ela
  const prof = await dbService.getProfessionalById(session.professional_id).catch(() => null);
  return prof && !prof.deleted_at ? { session, prof } : null;
}

// ─────────────────────────── Abrir o painel de alguém ───────────────────────────

/** A dona/gerente "abre o painel" de alguém da equipe. */
export async function actAsProfessionalAction(professionalId: string) {
  try {
    const session = await authService.getCurrentUser('pro');
    if (!await managesProfessional(session, professionalId)) {
      return fail('Essa profissional não faz parte do seu salão.');
    }
    const cookieStore = await cookies();
    // Abrir a própria agenda é só sair do modo gerência.
    if (session?.professional_id === professionalId) {
      cookieStore.delete(ACTING_COOKIE);
      return { success: true as const };
    }
    cookieStore.set(ACTING_COOKIE, professionalId, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: 60 * 60 * 12,
      path: '/',
    });
    return { success: true as const };
  } catch (e: unknown) {
    return fail(errMsg(e, 'Erro ao abrir o painel.'));
  }
}

/** Sai do modo gerência. Volta para o painel do salão. */
export async function exitActingAction() {
  const cookieStore = await cookies();
  cookieStore.delete(ACTING_COOKIE);
  return { success: true as const };
}

// ─────────────────────────── Equipe ───────────────────────────

/**
 * A dona cria a conta de alguém que ainda NÃO usa a Lume. A pessoa recebe
 * login e senha temporária e já entra na equipe.
 */
export async function createProfessionalForSalonAction(input: {
  name: string; brandName?: string; email: string; whatsapp: string; sharePercent?: number | string | null;
}) {
  try {
    const mgr = await currentManager();
    if (!mgr) return fail('Não autorizado.');
    const name = input.name.trim().replace(/\s+/g, ' ');
    const brandName = (input.brandName || name).trim().replace(/\s+/g, ' ');
    const email = input.email.trim().toLowerCase();
    const whatsapp = normalizeWhatsapp(input.whatsapp || '');
    if (name.length < 2) return fail('Escreva o nome da profissional.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail('Escreva um e-mail válido. É com ele que ela vai entrar.');
    if (whatsapp.length < 12 || whatsapp.length > 13) return fail('Digite o WhatsApp com DDD. Ex.: (15) 99876-5432.');
    if (await dbService.getProfileByEmail(email)) {
      return fail('Esse e-mail já tem conta na Lume. Use "Convidar quem já usa a Lume".');
    }

    const profId = isSupabaseConfigured ? crypto.randomUUID() : 'prof_' + Math.random().toString(36).slice(2, 9);
    const slug = await slugLivre(brandName, profId);
    const share = sanitizeRepasse(input.sharePercent);
    // Aleatória e forte (ver app/actions/admin.ts).
    const tempPassword = 'Lm-' + randomBytes(9).toString('base64url');

    await dbService.createProfessional({
      id: profId, owner_user_id: null, salon_id: mgr.salonId,
      name, brand_name: brandName, slug, email, whatsapp,
      instagram: null, logo_url: null, profile_image_url: null,
      primary_color: '#500b18', secondary_color: '#eccbd2',
      address: null, city: null, state: null, description: null, public_bio: null, status: 'active',
    });
    // Comissão (v55): fora do insert para não derrubar o cadastro sem a coluna.
    await dbService.setProfessionalSalonShare(profId, share > 0 ? share : null).catch(() => undefined);

    if (isSupabaseConfigured) {
      const clientAdmin = getSupabaseAdmin();
      if (!clientAdmin) {
        await dbService.deleteProfessional(profId).catch(() => undefined);
        return fail('Não foi possível criar o login agora. Tente de novo em instantes.');
      }
      const { data: authUser, error: authErr } = await clientAdmin.auth.admin.createUser({
        email, password: tempPassword, email_confirm: true, user_metadata: { name, professional_id: profId },
      });
      if (authErr) {
        await clientAdmin.from('professionals').delete().eq('id', profId);
        return fail(authErr.message);
      }
      if (authUser.user) {
        await clientAdmin.from('professionals').update({ owner_user_id: authUser.user.id }).eq('id', profId);
        await clientAdmin.from('profiles').update({ professional_id: profId }).eq('auth_user_id', authUser.user.id);
      }
    } else {
      await dbService.createProfile({ id: 'pf_' + Math.random().toString(36).slice(2, 8), auth_user_id: 'mock_' + Math.random().toString(36).slice(2, 8), name, email, role: 'professional', professional_id: profId });
    }
    revalidateSalon();
    return { success: true as const, tempPassword, email, slug, professionalId: profId };
  } catch (e: unknown) {
    return fail(errMsg(e, 'Erro ao criar a conta.'));
  }
}

/**
 * A dona convida quem JÁ usa a Lume, pelo e-mail da conta. Nada muda até a
 * profissional aceitar no painel dela: só então o salão passa a ver a agenda,
 * os contatos e o financeiro dela.
 */
export async function inviteProfessionalAction(input: { email: string; sharePercent?: number | string | null }) {
  try {
    const mgr = await currentManager();
    if (!mgr) return fail('Não autorizado.');
    const email = input.email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail('Escreva o e-mail que ela usa para entrar na Lume.');

    const profile = await dbService.getProfileByEmail(email);
    const prof = profile?.professional_id ? await dbService.getProfessionalById(profile.professional_id) : null;
    if (!prof || prof.deleted_at) return fail('Não achamos uma conta da Lume com esse e-mail. Para quem ainda não usa, crie a conta dela.');
    if (prof.salon_id === mgr.salonId) return fail(`${prof.name} já faz parte do seu salão.`);
    if (prof.salon_id) return fail(`${prof.name} já faz parte de outro salão. Ela precisa sair dele antes.`);

    const share = sanitizeRepasse(input.sharePercent);
    await dbService.createSalonInvite({
      salon_id: mgr.salonId,
      professional_id: prof.id,
      share_percent: share > 0 ? share : null,
      invited_by_name: mgr.session.name,
    });
    revalidateSalon();
    return { success: true as const, name: prof.name };
  } catch (e: unknown) {
    return fail(errMsg(e, 'Não foi possível enviar o convite.'));
  }
}

export async function cancelInviteAction(inviteId: string) {
  try {
    const mgr = await currentManager();
    if (!mgr) return fail('Não autorizado.');
    const invites = await dbService.getSalonInvites({ salonId: mgr.salonId });
    if (!invites.some(i => i.id === inviteId)) return fail('Convite não encontrado.');
    await dbService.respondSalonInvite(inviteId, 'cancelled');
    revalidateSalon();
    return { success: true as const };
  } catch (e: unknown) {
    return fail(errMsg(e, 'Não foi possível cancelar o convite.'));
  }
}

/** A profissional responde o convite, no painel dela. */
export async function respondSalonInviteAction(inviteId: string, accept: boolean) {
  try {
    const me = await currentOwnProfessional();
    if (!me) return fail('Entre na sua conta para responder o convite.');
    const invites = await dbService.getSalonInvites({ professionalId: me.prof.id });
    const invite = invites.find(i => i.id === inviteId);
    if (!invite) return fail('Esse convite não está mais valendo.');
    if (accept && me.prof.salon_id && me.prof.salon_id !== invite.salon_id) {
      return fail('Você já faz parte de outro salão. Saia dele antes de aceitar.');
    }
    const salon = await dbService.getSalonById(invite.salon_id);
    if (accept && !salon) return fail('Esse salão não existe mais.');

    const done = await dbService.respondSalonInvite(inviteId, accept ? 'accepted' : 'declined');
    if (!done) return fail('Esse convite não está mais valendo.');
    if (accept) await dbService.setProfessionalSalon(me.prof.id, invite.salon_id, invite.share_percent ?? null);
    revalidateSalon();
    return { success: true as const, salonName: salon?.name ?? 'o salão' };
  } catch (e: unknown) {
    return fail(errMsg(e, 'Não foi possível responder o convite.'));
  }
}

/** A comissão do salão sobre os atendimentos de alguém da equipe. */
export async function setSalonShareAction(professionalId: string, sharePercent: number | string | null) {
  try {
    const session = await authService.getCurrentUser('pro');
    const managed = await managesProfessional(session, professionalId);
    if (!managed) return fail('Essa profissional não faz parte do seu salão.');
    const share = sanitizeRepasse(sharePercent);
    await dbService.setProfessionalSalonShare(professionalId, share > 0 ? share : null);
    revalidateSalon();
    revalidatePath('/dashboard/finance');
    return { success: true as const, percent: share };
  } catch (e: unknown) {
    return fail(errMsg(e, 'Não foi possível salvar a comissão.'));
  }
}

/**
 * Tira alguém da equipe. A conta continua dela (login, agenda, contatos e
 * financeiro); o salão só deixa de ver e mexer.
 */
export async function removeFromSalonAction(professionalId: string) {
  try {
    const session = await authService.getCurrentUser('pro');
    const managed = await managesProfessional(session, professionalId);
    if (!managed) return fail('Essa profissional não faz parte do seu salão.');
    if (session?.professional_id === professionalId) return fail('Você não pode tirar a si mesma do salão.');

    // Se ela também era gerente deste salão, perde o papel junto.
    const profile = await dbService.getProfileByProfessionalId(professionalId).catch(() => null);
    if (profile?.is_salon_manager && profile.salon_id === managed.salonId) {
      await dbService.setProfileSalonRole(profile.id, null, false);
    }
    await dbService.setProfessionalSalon(professionalId, null);
    const cookieStore = await cookies();
    if (cookieStore.get(ACTING_COOKIE)?.value === professionalId) cookieStore.delete(ACTING_COOKIE);
    revalidateSalon();
    return { success: true as const };
  } catch (e: unknown) {
    return fail(errMsg(e, 'Não foi possível tirar do salão.'));
  }
}

/** Dá ou tira o papel de gerente de alguém da equipe (vê e mexe em toda a equipe). */
export async function setManagerAction(professionalId: string, makeManager: boolean) {
  try {
    const session = await authService.getCurrentUser('pro');
    const managed = await managesProfessional(session, professionalId);
    if (!managed) return fail('Essa profissional não faz parte do seu salão.');
    if (session?.professional_id === professionalId) return fail('Você não pode mudar o seu próprio papel.');
    const profile = await dbService.getProfileByProfessionalId(professionalId);
    if (!profile) return fail('Essa profissional ainda não tem login.');
    await dbService.setProfileSalonRole(profile.id, makeManager ? managed.salonId : null, makeManager);
    revalidateSalon();
    return { success: true as const };
  } catch (e: unknown) {
    return fail(errMsg(e, 'Não foi possível mudar o papel.'));
  }
}

/** Quais da equipe são gerentes (para a tela). */
export async function salonManagersOf(professionalIds: string[]): Promise<string[]> {
  const mgr = await currentManager();
  if (!mgr) return [];
  const out: string[] = [];
  for (const id of professionalIds) {
    const p = await dbService.getProfileByProfessionalId(id).catch(() => null);
    if (p?.is_salon_manager && p.salon_id === mgr.salonId) out.push(id);
  }
  return out;
}

// ─────────────────────────── O salão ───────────────────────────

async function freeSalonSlug(base: string, exceptId?: string): Promise<string> {
  const root = normalizeSlug(base) || 'salao';
  for (let i = 0; i < 20; i++) {
    const candidate = i === 0 ? root : `${root}-${i + 1}`;
    const taken = await dbService.getSalonBySlug(candidate).catch(() => null);
    if (!taken || taken.id === exceptId) return candidate;
  }
  return `${root}-${randomBytes(2).toString('hex')}`;
}

/** Nome, cidade e endereço da página do salão. */
export async function updateSalonInfoAction(input: { name: string; city?: string | null; slug?: string | null }) {
  try {
    const mgr = await currentManager();
    if (!mgr) return fail('Não autorizado.');
    const name = input.name.trim().replace(/\s+/g, ' ').slice(0, 80);
    if (name.length < 2) return fail('Dê um nome ao salão.');
    const wanted = normalizeSlug(input.slug || '');
    if (input.slug !== undefined && input.slug !== null && wanted.length < 3) return fail('O endereço da página precisa ter pelo menos 3 letras.');
    const patch: { name: string; city: string | null; slug?: string } = {
      name,
      city: (input.city ?? '').trim().slice(0, 80) || null,
    };
    if (wanted) {
      const taken = await dbService.getSalonBySlug(wanted).catch(() => null);
      if (taken && taken.id !== mgr.salonId) return fail('Esse endereço já é de outro salão. Escolha outro.');
      patch.slug = wanted;
    }
    const salon = await dbService.updateSalon(mgr.salonId, patch);
    revalidateSalon();
    if (salon.slug) revalidatePath(`/salao/${salon.slug}`);
    return { success: true as const, salon };
  } catch (e: unknown) {
    return fail(errMsg(e, 'Não foi possível salvar o salão.'));
  }
}

/**
 * Quem tem equipe cria o próprio salão: vira a dona e entra nele com a agenda
 * que já tem. Não precisa do admin.
 */
export async function createOwnSalonAction(input: { name: string; city?: string | null }) {
  try {
    const me = await currentOwnProfessional();
    if (!me) return fail('Entre na sua conta para criar o salão.');
    if (me.prof.salon_id) return fail('Você já faz parte de um salão.');
    const profile = await dbService.getProfileById(me.session.profile_id);
    if (!profile) return fail('Não achamos o seu login. Entre de novo.');
    const name = input.name.trim().replace(/\s+/g, ' ').slice(0, 80);
    if (name.length < 2) return fail('Dê um nome ao salão.');

    const salon: Salon = await dbService.createSalon(name);
    try {
      await dbService.updateSalon(salon.id, {
        slug: await freeSalonSlug(name, salon.id),
        city: (input.city ?? me.prof.city ?? '').trim().slice(0, 80) || null,
      });
    } catch { /* sem a v55 o salão nasce sem página; o resto funciona */ }
    await dbService.setProfessionalSalon(me.prof.id, salon.id, null);
    await dbService.setProfileSalonRole(profile.id, salon.id, true);
    revalidateSalon();
    return { success: true as const, salonId: salon.id };
  } catch (e: unknown) {
    return fail(errMsg(e, 'Não foi possível criar o salão.'));
  }
}

/** A profissional sai do salão por conta própria (a gerente não sai assim). */
export async function leaveSalonAction() {
  try {
    const me = await currentOwnProfessional();
    if (!me) return fail('Entre na sua conta.');
    if (!me.prof.salon_id) return fail('Você não faz parte de nenhum salão.');
    if (await managedSalonId(me.session)) {
      return fail('Você é gerente deste salão. Peça a outra gerente para tirar você, ou fale com o suporte.');
    }
    await dbService.setProfessionalSalon(me.prof.id, null);
    revalidateSalon();
    return { success: true as const };
  } catch (e: unknown) {
    return fail(errMsg(e, 'Não foi possível sair do salão.'));
  }
}
