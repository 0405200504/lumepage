'use server';

import { headers } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { isDemo } from '@/lib/demo';
import { ipFromHeaders, rateLimit } from '@/lib/rate-limit';
import {
  DESK_DAYS_AHEAD, DESK_DAYS_BACK, addDaysISO, deskBook, deskCancel, deskConfirm, deskDay, deskFreeTimesForAppointment,
  deskFreeTimesForServices, deskReschedule, deskSearchClients, deskSetArrived, deskSetClientConfirmed,
  deskWorksOn, isISODate, resolveDeskAccess, saoPauloClock,
} from '@/lib/reception/desk';

/**
 * AÇÕES DA TELA DA RECEPÇÃO (/recepcao/<token>)
 * ---------------------------------------------
 * Sem sessão: quem autoriza é o link assinado, conferido em TODA ação
 * (`gate`). Nenhuma destas ações aceita um id de conta — a conta sai do
 * próprio link, então um link nunca age sobre outra conta.
 *
 * São o único caminho da recepção até os dados, e só existem as que a tela
 * usa: ver um dia, marcar chegada e confirmação, aceitar um pedido pendente,
 * horários livres, agendar, remarcar, cancelar e achar um cliente pelo nome. As ações do painel da
 * profissional continuam exigindo o login dela: este link não abre nenhuma.
 */

const GONE = 'Este acesso da recepção não está mais ativo. Peça um link novo.';
const SLOW = 'Muitas ações em pouco tempo. Espere um instante e tente de novo.';
const DEMO = 'Na conta de demonstração nada é gravado.';

type Gate =
  | { ok: true; professionalId: string }
  | { ok: false; res: { success: false; error: string; gone?: true } };

/** Limites por conta e por aparelho (IP): a tela se atualiza sozinha, então a leitura tem folga. */
const LIMITS = {
  read: { max: 300, windowMs: 10 * 60_000 },
  write: { max: 60, windowMs: 10 * 60_000 },
  search: { max: 90, windowMs: 10 * 60_000 },
} as const;

async function gate(token: unknown, kind: keyof typeof LIMITS): Promise<Gate> {
  const access = await resolveDeskAccess(token);
  if (!access.ok) return { ok: false, res: { success: false, error: GONE, gone: true } };
  const ip = ipFromHeaders(await headers());
  const { max, windowMs } = LIMITS[kind];
  const limit = await rateLimit(`recepcao:${kind}:${access.professionalId}:${ip}`, max, windowMs);
  if (!limit.ok) return { ok: false, res: { success: false, error: SLOW } };
  return { ok: true, professionalId: access.professionalId };
}

/** O que a recepção muda aparece no Início, na Agenda e em Agendamentos da profissional. */
function revalidatePanel() {
  revalidatePath('/dashboard');
  revalidatePath('/dashboard/agenda');
  revalidatePath('/dashboard/appointments');
}

/** Erro inesperado: registra no servidor e devolve uma frase fixa (nada interno vai para a tela). */
const failed = (e: unknown, fallback: string) => {
  console.error('[recepcao]', e);
  return { success: false as const, error: fallback };
};

/** A agenda de um dia. A tela chama ao trocar de dia e, sozinha, de tempos em tempos. */
export async function deskDayAction(token: string, date: string) {
  try {
    const g = await gate(token, 'read');
    if (!g.ok) return g.res;
    const { todayISO } = saoPauloClock();
    const day = isISODate(date) ? date : todayISO;
    if (day < addDaysISO(todayISO, -DESK_DAYS_BACK) || day > addDaysISO(todayISO, DESK_DAYS_AHEAD)) {
      return { success: false as const, error: 'Esse dia está fora do que a recepção consegue ver.' };
    }
    const [appointments, worksOn] = await Promise.all([
      deskDay(g.professionalId, day),
      deskWorksOn(g.professionalId, day),
    ]);
    return { success: true as const, date: day, today: todayISO, appointments, worksOn };
  } catch (e) {
    return failed(e, 'Não foi possível carregar a agenda. Tente de novo.');
  }
}

export async function deskSetArrivedAction(token: string, appointmentId: string, arrived: boolean) {
  try {
    const g = await gate(token, 'write');
    if (!g.ok) return g.res;
    if (isDemo(g.professionalId)) return { success: false as const, error: DEMO };
    const res = await deskSetArrived(g.professionalId, appointmentId, arrived === true);
    if (res.success) revalidatePanel();
    return res;
  } catch (e) {
    return failed(e, 'Não foi possível marcar a chegada. Tente de novo.');
  }
}

export async function deskSetClientConfirmedAction(token: string, appointmentId: string, confirmed: boolean) {
  try {
    const g = await gate(token, 'write');
    if (!g.ok) return g.res;
    if (isDemo(g.professionalId)) return { success: false as const, error: DEMO };
    const res = await deskSetClientConfirmed(g.professionalId, appointmentId, confirmed === true);
    if (res.success) revalidatePanel();
    return res;
  } catch (e) {
    return failed(e, 'Não foi possível marcar a confirmação. Tente de novo.');
  }
}

/** Aceita um horário pendente: passa a "Confirmado". */
export async function deskConfirmAction(token: string, appointmentId: string) {
  try {
    const g = await gate(token, 'write');
    if (!g.ok) return g.res;
    if (isDemo(g.professionalId)) return { success: false as const, error: DEMO };
    const res = await deskConfirm(g.professionalId, appointmentId);
    if (res.success) revalidatePanel();
    return res;
  } catch (e) {
    return failed(e, 'Não foi possível confirmar. Tente de novo.');
  }
}

/** Horários livres para um agendamento novo (pelos serviços) ou para remarcar um que já existe. */
export async function deskFreeTimesAction(
  token: string,
  date: string,
  target: { serviceIds: string[] } | { appointmentId: string },
) {
  try {
    const g = await gate(token, 'read');
    if (!g.ok) return g.res;
    if (!isISODate(date)) return { success: false as const, error: 'Escolha o dia.' };
    const res = target && 'appointmentId' in target
      ? await deskFreeTimesForAppointment(g.professionalId, target.appointmentId, date)
      : await deskFreeTimesForServices(g.professionalId, date, target?.serviceIds);
    if (!res.success) return res;
    return { ...res, worksOn: res.times.length > 0 || await deskWorksOn(g.professionalId, date) };
  } catch (e) {
    return failed(e, 'Não foi possível ver os horários livres. Tente de novo.');
  }
}

export async function deskBookAction(token: string, input: {
  serviceIds: string[];
  clientName: string;
  clientWhatsapp: string;
  date: string;
  startTime: string;
}) {
  try {
    const g = await gate(token, 'write');
    if (!g.ok) return g.res;
    if (isDemo(g.professionalId)) return { success: false as const, error: DEMO };
    const res = await deskBook(g.professionalId, {
      serviceIds: input?.serviceIds,
      clientName: input?.clientName,
      clientWhatsapp: input?.clientWhatsapp,
      date: input?.date,
      startTime: input?.startTime,
    });
    if (res.success) revalidatePanel();
    return res;
  } catch (e) {
    return failed(e, 'Não foi possível agendar. Tente de novo.');
  }
}

export async function deskRescheduleAction(token: string, appointmentId: string, date: string, startTime: string) {
  try {
    const g = await gate(token, 'write');
    if (!g.ok) return g.res;
    if (isDemo(g.professionalId)) return { success: false as const, error: DEMO };
    const res = await deskReschedule(g.professionalId, appointmentId, date, startTime);
    if (res.success) revalidatePanel();
    return res;
  } catch (e) {
    return failed(e, 'Não foi possível remarcar. Tente de novo.');
  }
}

export async function deskCancelAction(token: string, appointmentId: string, reason?: string) {
  try {
    const g = await gate(token, 'write');
    if (!g.ok) return g.res;
    if (isDemo(g.professionalId)) return { success: false as const, error: DEMO };
    const res = await deskCancel(g.professionalId, appointmentId, reason);
    if (res.success) revalidatePanel();
    return res;
  } catch (e) {
    return failed(e, 'Não foi possível cancelar. Tente de novo.');
  }
}

/** Sugestões de cliente para o formulário de agendar (no máximo 6 por busca). */
export async function deskSearchClientsAction(token: string, query: string) {
  try {
    const g = await gate(token, 'search');
    if (!g.ok) return g.res;
    return { success: true as const, clients: await deskSearchClients(g.professionalId, query) };
  } catch (e) {
    return failed(e, 'Não foi possível buscar.');
  }
}
