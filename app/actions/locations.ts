'use server';

import { revalidatePath } from 'next/cache';
import { dbService } from '@/lib/supabase/db';
import { authorizeProfessional } from '@/lib/auth/authorize-professional';
import { isDemo } from '@/lib/demo';
import { activeLocations } from '@/lib/locations/places';
import { sanitizeRepasse } from '@/lib/repasse';
import type { ProfessionalLocation } from '@/types/database';

/**
 * Locais de atendimento (migração v53). Quem atende em mais de um lugar
 * cadastra cada um aqui e escolhe, na semana, em qual atende cada dia.
 */

export interface LocationInput {
  id?: string;
  name: string;
  address?: string | null;
  city?: string | null;
  state?: string | null;
  note?: string | null;
  /** % do atendimento que fica com o espaço. Ausente = não mexe no que está salvo. */
  repassePercent?: number | string | null;
}

const clean = (v: string | null | undefined, max: number) => {
  const t = (v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
  return t || null;
};

function revalidateEverywhere() {
  revalidatePath('/dashboard/availability');
  revalidatePath('/dashboard/agenda');
  revalidatePath('/dashboard/site');
  // O repasse de cada local entra no financeiro.
  revalidatePath('/dashboard/finance');
  // A página pública e o agendamento leem os locais ao abrir.
  revalidatePath('/[slug]', 'page');
  revalidatePath('/agendar/[slug]', 'page');
}

/**
 * Salva um local. O PRIMEIRO local extra transforma o endereço do cadastro no
 * local principal — assim ela não digita de novo onde já atende, e os dias que
 * já tinha continuam nele.
 */
export async function saveLocationAction(professionalId: string, input: LocationInput) {
  try {
    if (isDemo(professionalId)) return { success: true as const, locations: [] as ProfessionalLocation[] };
    if (!await authorizeProfessional(professionalId)) return { success: false as const, error: 'Não autorizado.' };

    const name = clean(input.name, 60);
    if (!name) return { success: false as const, error: 'Dê um nome ao local (ex.: o nome da cidade ou da clínica).' };
    const row = {
      name,
      address: clean(input.address, 160),
      city: clean(input.city, 80),
      state: clean(input.state, 2)?.toUpperCase() ?? null,
      note: clean(input.note, 160),
      ...(input.repassePercent !== undefined && { repasse_percent: sanitizeRepasse(input.repassePercent) }),
    };
    if (!row.address && !row.city) return { success: false as const, error: 'Informe ao menos a cidade, para a cliente saber onde é.' };

    const existing = activeLocations(await dbService.getLocationsByProfessional(professionalId));

    if (input.id) {
      if (!existing.some(l => l.id === input.id)) return { success: false as const, error: 'Local não encontrado.' };
      await dbService.upsertLocation({ id: input.id, professional_id: professionalId, ...row });
    } else {
      let position = existing.length;
      if (existing.length === 0) {
        // Primeiro local extra: o endereço de hoje vira o principal, e leva o
        // repasse que ela tinha na conta (era o do lugar único).
        const [prof, settings] = await Promise.all([
          dbService.getProfessionalById(professionalId),
          dbService.getSettingsByProfessional(professionalId).catch(() => null),
        ]);
        await dbService.upsertLocation({
          professional_id: professionalId,
          name: clean(prof?.city, 60) || 'Principal',
          address: clean(prof?.address, 160),
          city: clean(prof?.city, 80),
          state: clean(prof?.state, 2)?.toUpperCase() ?? null,
          note: null,
          repasse_percent: sanitizeRepasse(settings?.repasse_percent),
          position: 0,
          is_active: true,
        });
        position = 1;
      }
      if (existing.length >= 10) return { success: false as const, error: 'Dá para cadastrar até 10 locais.' };
      await dbService.upsertLocation({ professional_id: professionalId, ...row, position, is_active: true });
    }

    revalidateEverywhere();
    return { success: true as const, locations: await dbService.getLocationsByProfessional(professionalId) };
  } catch (e: unknown) {
    return { success: false as const, error: e instanceof Error ? e.message : 'Não foi possível salvar o local.' };
  }
}

/**
 * Tira um local. Os dias que eram dele voltam para o principal (o banco faz
 * isso sozinho) e quem já agendou ali continua na agenda. Sobrando um local
 * só, a conta volta a ser de um lugar: o que sobrou vira o endereço do
 * cadastro e a lista é apagada.
 */
export async function deleteLocationAction(professionalId: string, id: string) {
  try {
    if (isDemo(professionalId)) return { success: true as const, locations: [] as ProfessionalLocation[] };
    if (!await authorizeProfessional(professionalId)) return { success: false as const, error: 'Não autorizado.' };

    const existing = activeLocations(await dbService.getLocationsByProfessional(professionalId));
    if (!existing.some(l => l.id === id)) return { success: false as const, error: 'Local não encontrado.' };

    await dbService.deleteLocation(id, professionalId);
    const left = existing.filter(l => l.id !== id);

    // Reordena (o primeiro é sempre o principal).
    for (const [i, l] of left.entries()) {
      if (l.position !== i) await dbService.upsertLocation({ id: l.id, professional_id: professionalId, name: l.name, position: i });
    }

    if (left.length === 1) {
      const only = left[0];
      await dbService.upsertProfessional({
        id: professionalId,
        address: only.address,
        city: only.city,
        state: only.state,
      });
      // Voltou a ser um lugar só: o repasse do que sobrou passa a ser o da conta.
      await dbService.upsertSettings({ professional_id: professionalId, repasse_percent: sanitizeRepasse(only.repasse_percent) });
      await dbService.deleteLocation(only.id, professionalId);
    }

    revalidateEverywhere();
    return { success: true as const, locations: await dbService.getLocationsByProfessional(professionalId) };
  } catch (e: unknown) {
    return { success: false as const, error: e instanceof Error ? e.message : 'Não foi possível remover o local.' };
  }
}

/**
 * Repasse de quem atende num lugar só (sem lista de locais). Com vários
 * locais, o repasse é o de cada local e é salvo junto com ele.
 */
export async function updateAccountRepasseAction(professionalId: string, percent: number | string) {
  try {
    const value = sanitizeRepasse(percent);
    if (isDemo(professionalId)) return { success: true as const, percent: value };
    if (!await authorizeProfessional(professionalId)) return { success: false as const, error: 'Não autorizado.' };
    const saved = await dbService.upsertSettings({ professional_id: professionalId, repasse_percent: value });
    // Coluna opcional (v55): se não existir, o salvamento não acusa erro — confere aqui.
    if (sanitizeRepasse(saved.repasse_percent) !== value) {
      return { success: false as const, error: 'Não foi possível salvar o repasse agora. Tente de novo em instantes.' };
    }
    revalidatePath('/dashboard/availability');
    revalidatePath('/dashboard/finance');
    return { success: true as const, percent: value };
  } catch (e: unknown) {
    return { success: false as const, error: e instanceof Error ? e.message : 'Não foi possível salvar o repasse.' };
  }
}
