'use server';

import { revalidatePath } from 'next/cache';
import { dbService } from '@/lib/supabase/db';
import { authorizeProfessional } from '@/lib/auth/authorize-professional';
import { isDemo } from '@/lib/demo';
import { suggestedHours } from '@/lib/appointments/day-rule';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Hoje em São Paulo — o servidor roda em UTC. */
const todayInSaoPaulo = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());

/**
 * Abre a agenda em UMA data (dia extra). A mesma data aberta de novo troca o
 * horário. Intervalo entre horários e folga entre atendimentos não aparecem na
 * janela: seguem os do horário da semana, para o dia extra se comportar como
 * os outros dias dela.
 */
export async function openExtraDayAction(professionalId: string, input: {
  date: string;
  startTime: string;
  endTime: string;
  breakStart?: string | null;
  breakEnd?: string | null;
  /** Em qual local atende nesse dia (quem tem vários). Vazio = o principal. */
  locationId?: string | null;
}) {
  try {
    if (isDemo(professionalId)) return { success: true as const };
    if (!await authorizeProfessional(professionalId)) return { success: false as const, error: 'Não autorizado.' };

    const { date, startTime, endTime } = input;
    const breakStart = input.breakStart || null;
    const breakEnd = input.breakEnd || null;

    if (!DATE_RE.test(date || '')) return { success: false as const, error: 'Escolha a data.' };
    if (date < todayInSaoPaulo()) return { success: false as const, error: 'Essa data já passou. Escolha hoje ou um dia à frente.' };
    if (!TIME_RE.test(startTime || '') || !TIME_RE.test(endTime || '')) {
      return { success: false as const, error: 'Informe o horário de início e de fim.' };
    }
    if (endTime <= startTime) return { success: false as const, error: 'O horário de fim precisa ser depois do início.' };

    if (breakStart || breakEnd) {
      if (!breakStart || !breakEnd || !TIME_RE.test(breakStart) || !TIME_RE.test(breakEnd)) {
        return { success: false as const, error: 'Informe o início e o fim do intervalo.' };
      }
      if (breakEnd <= breakStart) return { success: false as const, error: 'O fim do intervalo precisa ser depois do início.' };
      if (breakStart < startTime || breakEnd > endTime) {
        return { success: false as const, error: 'O intervalo precisa ficar dentro do horário de atendimento.' };
      }
    }

    // Bloqueio de dia inteiro fecha a data mesmo com dia extra: avisa em vez
    // de deixar a profissional achar que abriu.
    const blocks = await dbService.getTimeBlocksByProfessional(professionalId);
    if (blocks.some(b => b.date === date && b.block_type === 'full_day')) {
      return { success: false as const, error: 'Esse dia está bloqueado na aba Bloqueios. Remova o bloqueio para abrir a agenda.' };
    }

    const rules = await dbService.getAvailabilityRulesByProfessional(professionalId);
    const base = suggestedHours(date, rules);

    // Local só entra se for desta profissional (id vindo do navegador não é confiável).
    let locationId: string | null | undefined;
    if (input.locationId !== undefined) {
      const locations = await dbService.getLocationsByProfessional(professionalId).catch(() => []);
      locationId = locations.some(l => l.id === input.locationId) ? input.locationId : null;
    }

    const extraDay = await dbService.upsertExtraDay({
      professional_id: professionalId,
      date,
      start_time: `${startTime}:00`,
      end_time: `${endTime}:00`,
      break_start: breakStart ? `${breakStart}:00` : null,
      break_end: breakEnd ? `${breakEnd}:00` : null,
      slot_interval_minutes: base.slot_interval_minutes,
      buffer_minutes: base.buffer_minutes,
      ...(locationId !== undefined ? { location_id: locationId } : {}),
    });

    revalidatePath('/dashboard/availability');
    revalidatePath('/dashboard/agenda');
    return { success: true as const, extraDay };
  } catch (e: unknown) {
    return { success: false as const, error: e instanceof Error ? e.message : 'Não foi possível abrir o dia.' };
  }
}

/** Fecha um dia extra. Quem já agendou naquela data continua na agenda. */
export async function closeExtraDayAction(professionalId: string, id: string) {
  try {
    if (isDemo(professionalId)) return { success: true as const };
    if (!await authorizeProfessional(professionalId)) return { success: false as const, error: 'Não autorizado.' };
    await dbService.deleteExtraDay(id, professionalId);
    revalidatePath('/dashboard/availability');
    revalidatePath('/dashboard/agenda');
    return { success: true as const };
  } catch (e: unknown) {
    return { success: false as const, error: e instanceof Error ? e.message : 'Não foi possível fechar o dia.' };
  }
}
