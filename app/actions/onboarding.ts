'use server';

import { revalidatePath } from 'next/cache';
import { authService } from '@/lib/auth/auth';
import { authorizeProfessional } from '@/lib/auth/authorize-professional';
import { dbService } from '@/lib/supabase/db';
import { isDemo } from '@/lib/demo';
import type { Service } from '@/types/database';

/**
 * Ações da configuração guiada (/comecar).
 *
 * Os horários, a foto e o link usam as actions que as telas do painel já usam
 * (updateAvailabilityAction, uploadSiteImageAction, updateSiteSlugAction): o
 * dado é um só, venha de onde vier. Aqui ficam só o que a configuração tem de
 * próprio — gravar vários serviços de uma vez e carimbar que ela terminou.
 */

/** Id da profissional da sessão, já autorizado para gravar. */
async function professionalDaSessao(): Promise<string | null> {
  const session = await authService.getCurrentUser('pro');
  const id = session?.professional_id;
  if (!id) return null;
  if (!await authorizeProfessional(id)) return null;
  return id;
}

export interface SetupServiceInput {
  /** Presente quando o serviço já foi gravado numa passada anterior. */
  id?: string;
  name: string;
  price_cents: number;
  duration_minutes: number;
}

/**
 * Grava a lista de serviços que ela marcou.
 *
 * Idempotente de propósito: ela pode voltar, desmarcar, mudar um preço e
 * avançar de novo quantas vezes quiser. Quem tem `id` é atualizado, quem não
 * tem é criado, e `remove` apaga o que ela desmarcou — sempre restrito aos
 * serviços DELA (o id de outra conta não casa com nada).
 */
export async function salvarServicosIniciaisAction(input: {
  upsert: SetupServiceInput[];
  remove: string[];
}): Promise<{ success: true; services: Service[] } | { success: false; error: string }> {
  const professionalId = await professionalDaSessao();
  if (!professionalId) return { success: false, error: 'Sua sessão expirou. Entre de novo.' };

  const lista = input.upsert
    .map((s) => ({
      ...s,
      name: s.name.trim().slice(0, 80),
      price_cents: Math.round(Number(s.price_cents) || 0),
      duration_minutes: Math.round(Number(s.duration_minutes) || 0),
    }))
    .filter((s) => s.name.length > 0);

  if (!lista.length) return { success: false, error: 'Escolha pelo menos um serviço.' };
  if (lista.some((s) => s.price_cents <= 0)) return { success: false, error: 'Coloque o preço de cada serviço marcado.' };
  if (lista.some((s) => s.duration_minutes < 5 || s.duration_minutes > 12 * 60)) {
    return { success: false, error: 'Confira a duração dos serviços.' };
  }
  if (lista.length > 60) return { success: false, error: 'São serviços demais de uma vez. Cadastre o resto na aba Serviços.' };

  if (isDemo(professionalId)) return { success: true, services: [] };

  try {
    const atuais = await dbService.getServicesByProfessional(professionalId);
    const meus = new Set(atuais.map((s) => s.id));

    for (const id of input.remove) {
      if (meus.has(id)) await dbService.deleteService(id, professionalId);
    }

    for (const s of lista) {
      const campos = { name: s.name, price_cents: s.price_cents, duration_minutes: s.duration_minutes };
      if (s.id && meus.has(s.id)) {
        await dbService.upsertService({ id: s.id, professional_id: professionalId, ...campos });
      } else {
        await dbService.createService({
          professional_id: professionalId,
          ...campos,
          description: null,
          is_active: true,
          client_visible: true,
        });
      }
    }

    revalidatePath('/dashboard');
    revalidatePath('/dashboard/services');
    const services = await dbService.getServicesByProfessional(professionalId);
    return { success: true, services };
  } catch {
    return { success: false, error: 'Não foi possível salvar os serviços. Tente de novo.' };
  }
}

/**
 * Ela chegou ao fim (ou preferiu explorar sozinha): a configuração guiada não
 * abre mais sozinha, em nenhum aparelho. A lista de Primeiros passos da Início
 * continua mostrando o que falta.
 *
 * Usa `tour_completed_at` (migração v40). Sem a coluna, o upsert regrava sem
 * ela e o aparelho guarda a resposta (localStorage, no componente).
 */
export async function concluirConfiguracaoAction(): Promise<{ success: boolean }> {
  try {
    const professionalId = await professionalDaSessao();
    if (!professionalId) return { success: false };
    if (isDemo(professionalId)) return { success: true };
    await dbService.upsertProfessional({ id: professionalId, tour_completed_at: new Date().toISOString() });
    revalidatePath('/dashboard');
    return { success: true };
  } catch {
    return { success: false };
  }
}
