'use server';

import { headers } from 'next/headers';
import { dbService } from '@/lib/supabase/db';
import { authService } from '@/lib/auth/auth';
import { authorizeProfessional } from '@/lib/auth/authorize-professional';
import { AppointmentStatus, Service, AvailabilityRule, Professional, Setting, BlockType } from '@/types/database';
import { revalidatePath } from 'next/cache';
import { isSupabaseConfigured, supabase, getSupabaseAdmin, freshAuthClient } from '@/lib/supabase/client';
import { needsEmailConfirmation, sendConfirmationEmail } from '@/lib/auth/email-confirm';
import { isDemo } from '@/lib/demo';
import { rateLimit, ipFromHeaders } from '@/lib/rate-limit';
import { verifyTurnstile } from '@/lib/turnstile';
import { logAccessEvent } from '@/lib/access-tokens';
import { sendMail } from '@/lib/mail';
import { welcomeEmail } from '@/lib/mail-templates';
import { resolvePlan } from '@/lib/subscription/entitlements';
import { slugLivre } from '@/lib/auth/onboarding';
import { normalizeWhatsapp } from '@/lib/whatsapp';
import { validateSlug } from '@/lib/site/slug';
import { normalizeBookingFont } from '@/lib/booking/fonts';
import { locationIdForBooking } from '@/lib/locations/server';
import { paymentKey } from '@/lib/payment';
import { ownLocationPrices, LOCATION_PRICES_MIGRATION_HINT } from '@/lib/locations/price-ops';

/**
 * Valida se a sessão atual é do profissional dono da informação ou do Super Admin.
 */
/** Autorização compartilhada (admin, a própria profissional ou gerente do salão dela). */
const authorizeAction = authorizeProfessional;

const CAPTCHA_FAIL_MSG = 'Não foi possível confirmar que você não é um robô. Recarregue a página e tente de novo.';

/** O GoTrue responde em inglês; a tela fala português. */
function signupErrorMessage(message: string | undefined): string {
  if (message && /already (been )?registered|already exists|duplicate key/i.test(message)) {
    return 'Já existe uma conta com este e-mail. Entre, ou use "Esqueci a senha".';
  }
  return message || 'Erro ao realizar cadastro.';
}

/**
 * Marca o tutorial de boas-vindas como visto — na CONTA, não no aparelho.
 *
 * Antes isso morava só no localStorage, então quem fazia o tour no computador
 * e depois entrava pelo celular era tratada como primeira viagem de novo. A
 * memória do navegador continua existindo (é ela que guarda em qual passo a
 * pessoa parou), mas quem decide se o tour abre sozinho é este carimbo.
 *
 * Banco sem a migração v40: o upsert repete sem a coluna e devolve sucesso —
 * volta a valer o comportamento antigo, por aparelho, em vez de dar erro.
 */
export async function marcarTourConcluidoAction(professionalId: string) {
  try {
    if (!professionalId) return { success: false };
    if (isDemo(professionalId)) return { success: true };
    if (!await authorizeAction(professionalId)) {
      return { success: false, error: 'Não autorizado.' };
    }
    await dbService.upsertProfessional({
      id: professionalId,
      tour_completed_at: new Date().toISOString(),
    });
    return { success: true };
  } catch {
    // Não vale quebrar a tela por causa do tutorial: se não gravou, ele
    // reaparece no próximo aparelho e a pessoa fecha de novo.
    return { success: false };
  }
}

// 1. Atualizar Cadastro do Profissional
export async function updateProfessionalAction(professionalId: string, data: Partial<Professional>) {
  try {
    if (isDemo(professionalId)) return { success: true };
    if (!await authorizeAction(professionalId)) {
      return { success: false, error: 'Não autorizado.' };
    }

    const result = await dbService.upsertProfessional({
      ...data,
      id: professionalId
    });

    return { success: true, professional: result };
  } catch (e: any) {
    return { success: false, error: e.message || 'Erro ao atualizar dados.' };
  }
}

// 2. Atualizar Configurações Comerciais
export async function updateSettingsAction(professionalId: string, data: Partial<Setting>) {
  try {
    if (isDemo(professionalId)) return { success: true };
    if (!await authorizeAction(professionalId)) {
      return { success: false, error: 'Não autorizado.' };
    }

    // A letra do agendamento só aceita um id da lista (lib/booking/fonts.ts).
    const clean = 'booking_font' in data ? { ...data, booking_font: normalizeBookingFont(data.booking_font) } : data;
    // A chave da recepção só aceita ligado/desligado.
    if ('reception_enabled' in clean) clean.reception_enabled = clean.reception_enabled === true;
    if ('reception_button' in clean) clean.reception_button = clean.reception_button === true;
    if ('reception_reschedule' in clean) clean.reception_reschedule = clean.reception_reschedule === true;
    // O "Chegou" e o link da tela da recepção têm ações próprias (app/actions/reception.ts):
    // por este formulário eles não mudam, venha o que vier no pedido.
    const safe: Partial<Setting> = { ...clean };
    delete safe.reception_arrival;
    delete safe.reception_access;
    delete safe.reception_access_version;

    const result = await dbService.upsertSettings({
      ...safe,
      professional_id: professionalId
    });

    return { success: true, settings: result };
  } catch (e: any) {
    return { success: false, error: e.message || 'Erro ao atualizar configurações.' };
  }
}

// 3. Atualizar Regras de Disponibilidade Semanal
export async function updateAvailabilityAction(professionalId: string, rules: Omit<AvailabilityRule, 'id' | 'created_at' | 'updated_at'>[]) {
  try {
    if (isDemo(professionalId)) return { success: true };
    if (!await authorizeAction(professionalId)) {
      return { success: false, error: 'Não autorizado.' };
    }

    // Local de cada dia (quem atende em vários lugares). Só vale id de local
    // DESTA profissional; conta de um lugar só não manda nem grava a coluna.
    const sendsLocation = rules.some(r => r.location_id !== undefined);
    const ownLocations = sendsLocation
      ? new Set((await dbService.getLocationsByProfessional(professionalId).catch(() => [])).map(l => l.id))
      : new Set<string>();

    const results = [];
    for (const rule of rules) {
      const res = await dbService.upsertAvailabilityRule({
        ...(sendsLocation ? { location_id: rule.location_id && ownLocations.has(rule.location_id) ? rule.location_id : null } : {}),
        professional_id: professionalId,
        weekday: rule.weekday,
        start_time: rule.start_time,
        end_time: rule.end_time,
        break_start: rule.break_start || null,
        break_end: rule.break_end || null,
        slot_interval_minutes: rule.slot_interval_minutes,
        buffer_minutes: rule.buffer_minutes,
        is_active: rule.is_active
      });
      results.push(res);
    }

    return { success: true, availabilityRules: results };
  } catch (e: any) {
    return { success: false, error: e.message || 'Erro ao salvar disponibilidade.' };
  }
}

// 4. Gerenciar Serviços
export async function createServiceAction(professionalId: string, data: Omit<Service, 'id' | 'professional_id' | 'created_at' | 'updated_at'>) {
  try {
    if (isDemo(professionalId)) return { success: true };
    if (!await authorizeAction(professionalId)) {
      return { success: false, error: 'Não autorizado.' };
    }

    // Preço por local: só entra na gravação quando a tela mandou (quem atende em
    // vários lugares), e só com locais DELA.
    const withPrices = 'location_prices' in data
      ? { ...data, location_prices: await ownLocationPrices(professionalId, data.location_prices) }
      : data;

    // IMPORTANTE: não passar id manual — services.id é UUID e o banco gera sozinho
    const newService = await dbService.createService({
      ...withPrices,
      professional_id: professionalId
    });
    if (withPrices.location_prices && !newService.location_prices) {
      return { success: true, service: newService, warning: LOCATION_PRICES_MIGRATION_HINT };
    }

    return { success: true, service: newService };
  } catch (e: any) {
    return { success: false, error: e.message || 'Erro ao cadastrar serviço.' };
  }
}

export async function updateServiceAction(professionalId: string, serviceId: string, data: Partial<Service>) {
  try {
    if (isDemo(professionalId)) return { success: true };
    if (!await authorizeAction(professionalId)) {
      return { success: false, error: 'Não autorizado.' };
    }

    const withPrices = 'location_prices' in data
      ? { ...data, location_prices: await ownLocationPrices(professionalId, data.location_prices) }
      : data;

    const updated = await dbService.upsertService({
      ...withPrices,
      id: serviceId,
      professional_id: professionalId
    });
    if (withPrices.location_prices && !updated.location_prices) {
      return { success: true, service: updated, warning: LOCATION_PRICES_MIGRATION_HINT };
    }

    return { success: true, service: updated };
  } catch (e: any) {
    return { success: false, error: e.message || 'Erro ao atualizar serviço.' };
  }
}

/** Salva a ordem em que os serviços aparecem (painel, Minha Página e agendamento). */
export async function reorderServicesAction(professionalId: string, orderedIds: string[]) {
  try {
    if (isDemo(professionalId)) return { success: true };
    if (!await authorizeAction(professionalId)) {
      return { success: false, error: 'Não autorizado.' };
    }
    const ids = Array.isArray(orderedIds) ? orderedIds.filter(id => typeof id === 'string').slice(0, 500) : [];
    await dbService.reorderServices(professionalId, ids);
    return { success: true };
  } catch (e: any) {
    return { success: false, error: e.message || 'Erro ao salvar a ordem.' };
  }
}

export async function deleteServiceAction(professionalId: string, serviceId: string) {
  try {
    if (isDemo(professionalId)) return { success: true };
    if (!await authorizeAction(professionalId)) {
      return { success: false, error: 'Não autorizado.' };
    }

    await dbService.deleteService(serviceId, professionalId);
    return { success: true };
  } catch (e: any) {
    return { success: false, error: e.message || 'Erro ao excluir serviço.' };
  }
}

// 5. Gerenciar Bloqueios Manuais da Agenda
export async function createTimeBlockAction(professionalId: string, data: { date: string; start_time?: string; end_time?: string; reason?: string; block_type: BlockType }) {
  try {
    if (isDemo(professionalId)) return { success: true };
    if (!await authorizeAction(professionalId)) {
      return { success: false, error: 'Não autorizado.' };
    }

    const block = await dbService.createTimeBlock({
      professional_id: professionalId,
      date: data.date,
      start_time: data.start_time || null,
      end_time: data.end_time || null,
      reason: data.reason || null,
      block_type: data.block_type
    });

    return { success: true, timeBlock: block };
  } catch (e: any) {
    return { success: false, error: e.message || 'Erro ao bloquear horário.' };
  }
}

export async function deleteTimeBlockAction(professionalId: string, blockId: string) {
  try {
    if (isDemo(professionalId)) return { success: true };
    if (!await authorizeAction(professionalId)) {
      return { success: false, error: 'Não autorizado.' };
    }

    await dbService.deleteTimeBlock(blockId, professionalId);
    return { success: true };
  } catch (e: any) {
    return { success: false, error: e.message || 'Erro ao excluir bloqueio.' };
  }
}

// 6. Editar Agendamento (reagendamento + troca de serviço/status/obs)
export async function updateAppointmentAction(
  appointmentId: string,
  professionalId: string,
  patch: { date?: string; startTime?: string; endTime?: string; serviceId?: string; serviceIds?: string[]; notes?: string; status?: AppointmentStatus; paymentMethod?: string }
) {
  try {
    if (isDemo(professionalId)) return { success: true };
    if (!await authorizeAction(professionalId)) return { success: false, error: 'Não autorizado.' };

    // Remarcou para outro dia: o local passa a ser o do dia novo. No mesmo dia,
    // o local fica como estava (e, com ele, o preço de quem cobra por local).
    let newLocation: string | null | undefined;
    if (patch.date) {
      const current = await dbService.getAppointmentById(appointmentId).catch(() => null);
      if (!current || current.date !== patch.date) newLocation = await locationIdForBooking(professionalId, patch.date);
    }

    const result = await dbService.updateAppointment(appointmentId, {
      ...(patch.date && { date: patch.date }),
      ...(newLocation !== undefined && { location_id: newLocation }),
      ...(patch.startTime && { start_time: patch.startTime }),
      ...(patch.endTime && { end_time: patch.endTime }),
      ...(patch.serviceId && { service_id: patch.serviceId }),
      ...(patch.serviceIds && { service_ids: patch.serviceIds.length > 1 ? patch.serviceIds : null }),
      ...('notes' in patch && { notes: patch.notes ?? null }),
      ...('paymentMethod' in patch && { payment_method: patch.paymentMethod ?? null }),
      ...(patch.status && { status: patch.status }),
    }, professionalId);
    if (!result) return { success: false, error: 'Agendamento não encontrado.' };
    await Promise.all([
      // Mantém a receita automática em sincronia com o status atual
      dbService.syncAppointmentRevenue(appointmentId).catch(() => {}),
      // A comanda é paga de uma vez: os produtos vendidos no atendimento seguem
      // a forma de pagamento dele ("Não sei ainda" fica em branco no produto).
      'paymentMethod' in patch
        ? dbService.setProductSalesPaymentByAppointment(
            appointmentId, professionalId, paymentKey(patch.paymentMethod) ? patch.paymentMethod! : null,
          ).catch(() => {})
        : null,
    ]);
    revalidatePath('/dashboard/agenda');
    return { success: true, appointment: result };
  } catch (e: unknown) {
    return { success: false, error: e instanceof Error ? e.message : 'Erro ao atualizar agendamento.' };
  }
}

// 7. Atualizar Status de Agendamento
export async function updateAppointmentStatusAction(appointmentId: string, professionalId: string, status: AppointmentStatus, cancellationReason?: string) {
  try {
    if (isDemo(professionalId)) return { success: true };
    if (!await authorizeAction(professionalId)) {
      return { success: false, error: 'Não autorizado.' };
    }

    const result = await dbService.updateAppointmentStatus(appointmentId, status, cancellationReason, professionalId);
    if (!result) {
      return { success: false, error: 'Agendamento não encontrado.' };
    }
    // Concluído → lança receita automática; outro status → remove a entrada vinculada
    await dbService.syncAppointmentRevenue(appointmentId).catch(() => {});

    return { success: true, appointment: result };
  } catch (e: any) {
    return { success: false, error: e.message || 'Erro ao alterar agendamento.' };
  }
}

export async function deleteAppointmentAction(appointmentId: string, professionalId: string) {
  try {
    if (isDemo(professionalId)) return { success: true };
    if (!await authorizeAction(professionalId)) {
      return { success: false, error: 'Não autorizado.' };
    }

    await dbService.deleteAppointment(appointmentId, professionalId);
    return { success: true };
  } catch (e: any) {
    return { success: false, error: e.message || 'Erro ao excluir agendamento.' };
  }
}

// Lixeira de agendamentos
export async function getTrashedAppointmentsAction(professionalId: string) {
  try {
    if (!await authorizeAction(professionalId)) return [];
    return await dbService.getTrashedAppointments(professionalId);
  } catch {
    return [];
  }
}

export async function restoreAppointmentAction(appointmentId: string, professionalId: string) {
  try {
    if (isDemo(professionalId)) return { success: true };
    if (!await authorizeAction(professionalId)) return { success: false, error: 'Não autorizado.' };
    await dbService.restoreAppointment(appointmentId, professionalId);
    return { success: true };
  } catch (e: any) {
    return { success: false, error: e.message || 'Erro ao restaurar agendamento.' };
  }
}

export async function purgeAppointmentAction(appointmentId: string, professionalId: string) {
  try {
    if (isDemo(professionalId)) return { success: true };
    if (!await authorizeAction(professionalId)) return { success: false, error: 'Não autorizado.' };
    await dbService.purgeAppointment(appointmentId, professionalId);
    return { success: true };
  } catch (e: any) {
    return { success: false, error: e.message || 'Erro ao excluir definitivamente.' };
  }
}

// 7. Logout do sistema
export async function logoutAction() {
  const res = await authService.logout();
  return { success: res };
}

// 7b. Login da CONTA TESTE (demo Amanda Costa) — sem senha
export async function loginDemoAction() {
  await authService.loginDemo();
  return { success: true };
}

// 8b. Login/cadastro via Google — recebe o access_token do cliente (validado no servidor).
export async function googleAuthAction(accessToken: string) {
  if (!accessToken) return { success: false, error: 'Sessão do Google ausente.' };
  const ip = ipFromHeaders(await headers());
  const rl = await rateLimit(`google:${ip}`, 15, 5 * 60 * 1000);
  if (!rl.ok) return { success: false, error: `Muitas tentativas. Tente novamente em ${rl.retryAfterSeconds}s.` };
  return authService.loginWithGoogle(accessToken);
}

// 8. Login no sistema
export async function loginAction(email: string, password?: string, captchaToken?: string) {
  // Rate limit por IP: corta brute force de senha (best-effort por instância).
  const ip = ipFromHeaders(await headers());
  const rl = await rateLimit(`login:${ip}`, 10, 5 * 60 * 1000); // 10 tentativas / 5 min
  if (!rl.ok) {
    return { success: false, error: `Muitas tentativas. Tente novamente em ${rl.retryAfterSeconds}s.` };
  }
  // Captcha (Turnstile): o widget sempre esteve na tela de login, mas o token
  // nunca chegava aqui — e o rate limit em memória zera a cada instância da
  // Vercel. Só é exigido quando TURNSTILE_SECRET_KEY está configurada.
  if (!await verifyTurnstile(captchaToken, ip)) {
    return { success: false, error: CAPTCHA_FAIL_MSG };
  }
  // Não logar e-mail, senha nem o resultado do login (PII/credenciais nos logs da Vercel).
  const res = await authService.login(email, password);

  // Histórico de acesso da conta (aba "Acesso" do admin). Guarda o QUE aconteceu —
  // método, IP, sucesso/falha — e nunca a credencial usada.
  await logAccessEvent({
    professionalId: res.profile?.professional_id ?? null,
    email: email.trim().toLowerCase(),
    method: 'password',
    success: res.success,
  });

  return res;
}

// 9. Cadastro de profissional
/**
 * Boas-vindas do cadastro — best-effort.
 *
 * Nunca bloqueia nem falha o cadastro: a conta já existe, e um provedor de
 * e-mail fora do ar não pode impedir alguém de entrar no painel. Sem
 * RESEND_API_KEY configurada, o envio é simplesmente pulado.
 *
 * O e-mail NÃO leva a senha: quem se cadastra escolhe a própria senha e já a
 * conhece. Mandar em texto num canal encaminhável só criaria risco.
 */
async function enviarBoasVindas(email: string, nome: string, paid?: { plan: string; endsAt: string; months: number } | null) {
  try {
    // Mesmo prazo do DEFAULT de `trial_ends_at` (30 dias desde a migration v56).
    const trialEndsAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
    const r = await sendMail({
      to: email,
      ...welcomeEmail({
        name: nome, email, trialEndsAt,
        // Conta nascida de uma compra órfã: o e-mail fala do plano pago, não do teste.
        paid: paid ? { plan: resolvePlan(paid.plan), endsAt: paid.endsAt, months: paid.months } : null,
      }),
    });
    if (r.sent) console.log(`[cadastro] Boas-vindas enviadas para ${email}.`);
  } catch (e) {
    console.warn('[cadastro] Falha ao enviar boas-vindas:', e instanceof Error ? e.message : e);
  }
}

export async function registerProfessionalAction(data: {
  name: string;
  brandName: string;
  email: string;
  whatsapp: string;
  password?: string;
  /** token do Turnstile — exigido só com TURNSTILE_SECRET_KEY configurada */
  captchaToken?: string;
}) {
  const cleanEmail = data.email.trim().toLowerCase();

  // Rate limit por IP: evita criação em massa de contas (lixo no banco / abuso).
  const ip = ipFromHeaders(await headers());
  const rl = await rateLimit(`register:${ip}`, 5, 60 * 60 * 1000); // 5 cadastros / hora
  if (!rl.ok) {
    return { success: false, error: `Muitas tentativas de cadastro. Tente novamente em ${Math.ceil(rl.retryAfterSeconds / 60)} min.` };
  }
  if (!await verifyTurnstile(data.captchaToken, ip)) {
    return { success: false, error: CAPTCHA_FAIL_MSG };
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return { success: false, error: 'Informe um e-mail válido.' };
  }

  // Exige senha forte no cadastro — sem mais fallback fixo ('lume123456') que deixava
  // contas com senha pública e adivinhável.
  if (!data.password || data.password.length < 8) {
    return { success: false, error: 'Crie uma senha de pelo menos 8 caracteres.' };
  }

  if (isSupabaseConfigured) {
    try {
      // 1. Gerar um ID de profissional
      const professionalId = crypto.randomUUID();
      
      // 2. Criar profissional no banco de dados (regras e settings padrão são criados internamente em dbService.createProfessional)
      // Slug LIVRE: o endereço é único no banco, e dois "Studio Bella" faziam o
      // segundo cadastro morrer num erro de chave duplicada.
      const slug = await slugLivre(data.brandName, professionalId);

      await dbService.createProfessional({
        id: professionalId,
        owner_user_id: null,
        name: data.name,
        brand_name: data.brandName,
        slug,
        email: cleanEmail,
        whatsapp: data.whatsapp,
        instagram: null,
        logo_url: null,
        profile_image_url: null,
        primary_color: '#500b18',
        secondary_color: '#eccbd2',
        address: null,
        city: null,
        state: null,
        description: null,
        public_bio: null,
        status: 'active',
        // Cadastro pelo formulário já traz negócio e WhatsApp — não precisa
        // passar pela tela de boas-vindas (/bem-vinda), só quem entra pelo Google.
        onboarding_completed_at: new Date().toISOString(),
      });

      // 3. Cadastrar no Supabase Auth via API Admin (sem rate limit de email)
      const clientAdmin = getSupabaseAdmin();
      if (!clientAdmin) {
        // Fallback: usar signUp normal se não tiver service_role key. Cliente
        // descartável: o compartilhado guardaria a sessão na memória do servidor.
        const { data: authData, error: authError } = await freshAuthClient().auth.signUp({
          email: cleanEmail,
          password: data.password,
          options: {
            data: {
              name: data.name,
              professional_id: professionalId
            }
          }
        });

        if (authError) {
          await supabase.from('professionals').delete().eq('id', professionalId);
          return { success: false, error: signupErrorMessage(authError.message) };
        }

        if (authData.user) {
          const { error: profileUpdateError } = await supabase
            .from('profiles')
            .update({ professional_id: professionalId })
            .eq('auth_user_id', authData.user.id);
          
          if (profileUpdateError) {
            console.error('Erro ao vincular professional_id no perfil:', profileUpdateError);
          }
        }

        // Compra órfã da Hubla: vinculada no primeiro login confirmado (lib/auth/auth.ts).
        await enviarBoasVindas(cleanEmail, data.name);
        // Sem sessão = o Supabase está exigindo confirmação e mandou o e-mail dele.
        return { success: true, needsConfirmation: !authData.session, plan: null };
      }

      // Caminho preferencial: API Admin. A conta nasce SEM confirmação de e-mail
      // e o link vai pelo nosso e-mail (lib/auth/email-confirm.ts). Antes nascia
      // confirmada: dava para criar conta com o e-mail de outra pessoa.
      const { data: authData, error: authError } = await clientAdmin.auth.admin.createUser({
        email: cleanEmail,
        password: data.password,
        email_confirm: false,
        user_metadata: {
          name: data.name,
          professional_id: professionalId
        }
      });

      if (authError || !authData.user) {
        await clientAdmin.from('professionals').delete().eq('id', professionalId);
        return { success: false, error: signupErrorMessage(authError?.message) };
      }

      // Forçar atualização do perfil criado pela trigger para associar o professional_id
      if (authData.user) {
        const { error: profileUpdateError } = await clientAdmin
          .from('profiles')
          .update({ professional_id: professionalId })
          .eq('auth_user_id', authData.user.id);
        
        if (profileUpdateError) {
          console.error('Erro ao vincular professional_id no perfil:', profileUpdateError);
        }
      }

      // Compra órfã da Hubla: NÃO é vinculada aqui. Só no primeiro login, que
      // só passa com o e-mail confirmado (lib/auth/auth.ts).
      const sent = await sendConfirmationEmail({ userId: authData.user.id, email: cleanEmail, name: data.name });
      if (!sent) {
        // Sem provedor de e-mail (RESEND_API_KEY) ou envio recusado: ninguém
        // fica trancado para fora. A conta é liberada já confirmada, como era
        // antes, e o aviso fica no log para corrigir o envio.
        console.warn('[cadastro] E-mail de confirmação não saiu; conta liberada sem confirmação.');
        await clientAdmin.auth.admin.updateUserById(authData.user.id, { email_confirm: true });
        await enviarBoasVindas(cleanEmail, data.name);
        return { success: true, needsConfirmation: false, plan: null };
      }
      return { success: true, needsConfirmation: true, plan: null };
    } catch (e: any) {
      return { success: false, error: e.message || 'Erro ao realizar cadastro.' };
    }
  }

  // --- FALLBACK MOCK ---
  try {
    const professionalId = 'prof_' + Math.random().toString(36).substring(2, 9);
    const slug = data.brandName.toLowerCase().replace(/[^a-z0-9]/g, '-');
    
    const prof = await dbService.createProfessional({
      id: professionalId,
      owner_user_id: null,
      name: data.name,
      brand_name: data.brandName,
      slug,
      email: cleanEmail,
      whatsapp: data.whatsapp,
      instagram: null,
      logo_url: null,
      profile_image_url: null,
      primary_color: '#500b18',
      secondary_color: '#eccbd2',
      address: null,
      city: null,
      state: null,
      description: null,
      public_bio: null,
      status: 'active'
    });

    const profileId = 'profile_' + Math.random().toString(36).substring(2, 9);
    await dbService.createProfile({
      id: profileId,
      auth_user_id: 'mock_auth_' + Math.random().toString(36).substring(2, 9),
      name: data.name,
      email: cleanEmail,
      role: 'professional',
      professional_id: professionalId
    });

    return { success: true, professional: prof };
  } catch (e: any) {
    return { success: false, error: e.message || 'Erro ao realizar cadastro.' };
  }
}


/**
 * Reenvia o link de confirmação do cadastro.
 *
 * Resposta sempre igual: não revela se o e-mail tem conta. Sem captcha de
 * propósito — o token do Turnstile é de uso único e esta tela vem logo depois
 * de outro envio. O freio é o limite por IP e por e-mail, e só sai mensagem
 * para conta que existe e ainda não confirmou.
 */
export async function resendConfirmationAction(email: string) {
  const generic = {
    success: true,
    message: 'Se houver uma conta esperando confirmação com este e-mail, mandamos um link novo. Confira também o spam.',
  };
  const cleanEmail = (email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return { success: false, error: 'Informe um e-mail válido.' };
  }

  const ip = ipFromHeaders(await headers());
  const [byIp, byEmail] = await Promise.all([
    rateLimit(`confirm-resend:${ip}`, 5, 10 * 60 * 1000),
    rateLimit(`confirm-resend-email:${cleanEmail}`, 3, 60 * 60 * 1000),
  ]);
  if (!byIp.ok || !byEmail.ok) {
    return { success: false, error: 'Muitos pedidos seguidos. Espere alguns minutos e tente de novo.' };
  }

  const admin = getSupabaseAdmin();
  if (!admin) return generic;
  try {
    const { data: profile } = await admin.from('profiles')
      .select('auth_user_id, name')
      .eq('email', cleanEmail)
      .limit(1)
      .maybeSingle();
    const pf = profile as { auth_user_id: string | null; name: string | null } | null;
    if (!pf?.auth_user_id) return generic;

    const { data: found } = await admin.auth.admin.getUserById(pf.auth_user_id);
    const user = found?.user;
    if (!user || !needsEmailConfirmation(user)) return generic;

    await sendConfirmationEmail({ userId: user.id, email: cleanEmail, name: pf.name });
  } catch (e) {
    console.warn('[confirmação] Falha ao reenviar:', e instanceof Error ? e.message : e);
  }
  return generic;
}

// 12. Boas-vindas (/bem-vinda) — completa a conta criada com o Google
/**
 * Quem entra pelo Google não preenche o formulário de cadastro: a conta nasce
 * com o nome do perfil Google, sem WhatsApp e com um endereço público chutado.
 * Esta action recebe o que falta, marca a conta como completa e manda o e-mail
 * de boas-vindas (que o cadastro por senha já enviava).
 */
export async function completeOnboardingAction(data: {
  name: string;
  brandName: string;
  whatsapp: string;
  slug: string;
}) {
  const session = await authService.getCurrentUser('pro');
  const professionalId = session?.professional_id;
  if (!professionalId) return { success: false, error: 'Sessão expirada. Entre de novo.' };
  if (isDemo(professionalId)) return { success: true, slug: data.slug };

  const name = data.name.trim();
  const brandName = data.brandName.trim();
  if (name.length < 2) return { success: false, error: 'Escreva o seu nome.' };
  if (brandName.length < 2) return { success: false, error: 'Escreva o nome do seu negócio.' };

  // WhatsApp: é por ele que saem confirmação e lembrete — sem número válido a
  // conta fica muda, então validamos o tamanho (DDI 55 + DDD + 8 ou 9 dígitos).
  const whatsapp = normalizeWhatsapp(data.whatsapp);
  if (whatsapp.length < 12 || whatsapp.length > 13) {
    return { success: false, error: 'Digite o WhatsApp com DDD. Ex.: (11) 91234-5678.' };
  }

  const check = validateSlug(data.slug);
  if (!check.ok) return { success: false, error: check.error || 'Endereço inválido.' };

  try {
    const prof = await dbService.getProfessionalById(professionalId);
    if (!prof) return { success: false, error: 'Conta não encontrada.' };

    if (prof.slug !== check.slug && await dbService.isSlugTaken(check.slug, professionalId)) {
      return { success: false, error: 'Esse endereço já está sendo usado. Tente outro.' };
    }

    await dbService.upsertProfessional({
      id: professionalId,
      name,
      brand_name: brandName,
      whatsapp,
      slug: check.slug,
      onboarding_completed_at: new Date().toISOString(),
    });

    // Mesmo e-mail do cadastro por senha — quem entrou pelo Google nunca recebia.
    if (prof.email) await enviarBoasVindas(prof.email, name);

    revalidatePath('/dashboard');
    revalidatePath(`/${check.slug}`);
    if (prof.slug && prof.slug !== check.slug) revalidatePath(`/${prof.slug}`);

    return { success: true, slug: check.slug };
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : '';
    if (/duplicate key|unique/i.test(msg)) {
      return { success: false, error: 'Esse endereço acabou de ser reservado por outra pessoa. Tente outro.' };
    }
    return { success: false, error: 'Não foi possível salvar. Tente de novo.' };
  }
}
