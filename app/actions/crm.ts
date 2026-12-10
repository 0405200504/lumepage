'use server';

import { dbService } from '@/lib/supabase/db';
import { authorizeProfessional } from '@/lib/auth/authorize-professional';
import { TransactionType } from '@/types/database';
import { revalidatePath } from 'next/cache';
import { isDemo } from '@/lib/demo';
import { normalizeWhatsapp } from '@/lib/whatsapp';
import { sanitizeFees, type PaymentFees } from '@/lib/payment';

const onlyDigits = (s: string) => (s || '').replace(/\D/g, '');
/** Compara telefones ignorando o 55 da frente: "15988…" e "5515988…" são o mesmo contato. */
const phoneKey = (s: string) => {
  const d = onlyDigits(s).replace(/^0+/, '');
  return d.length >= 12 && d.startsWith('55') ? d.slice(2) : d;
};
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Autorização compartilhada (admin, a própria profissional ou gerente do salão dela). */
const authorize = authorizeProfessional;

// ===================== FINANCEIRO =====================
export async function createTransactionAction(professionalId: string, input: {
  type: TransactionType;
  amountCents: number;
  category: string;
  description?: string;
  date: string;
}) {
  try {
    if (isDemo(professionalId)) return { success: true };
    if (!await authorize(professionalId)) return { success: false, error: 'Não autorizado.' };
    if (!input.amountCents || input.amountCents <= 0) return { success: false, error: 'Informe um valor válido.' };

    const tx = await dbService.createTransaction({
      professional_id: professionalId,
      type: input.type,
      amount_cents: Math.round(input.amountCents),
      category: input.category || 'Geral',
      description: input.description || null,
      date: input.date,
    });
    return { success: true, transaction: tx };
  } catch (e: unknown) {
    return { success: false, error: e instanceof Error ? e.message : 'Erro ao salvar lançamento.' };
  }
}

export async function deleteTransactionAction(professionalId: string, id: string) {
  try {
    if (isDemo(professionalId)) return { success: true };
    if (!await authorize(professionalId)) return { success: false, error: 'Não autorizado.' };
    await dbService.deleteTransaction(id, professionalId);
    return { success: true };
  } catch (e: unknown) {
    return { success: false, error: e instanceof Error ? e.message : 'Erro ao excluir lançamento.' };
  }
}

// ===================== TAREFAS =====================
export async function createTaskAction(
  professionalId: string,
  input: string | { content: string; dueDate?: string | null; dueTime?: string | null }
) {
  try {
    if (isDemo(professionalId)) return { success: true };
    if (!await authorize(professionalId)) return { success: false, error: 'Não autorizado.' };
    const content = (typeof input === 'string' ? input : input.content || '').trim();
    if (!content) return { success: false, error: 'Escreva algo na tarefa.' };
    const dueDate = typeof input === 'string' ? null : (input.dueDate || null);
    const dueTime = typeof input === 'string' ? null : (input.dueTime || null);
    const task = await dbService.createTask({
      professional_id: professionalId, content,
      due_date: dueDate, due_time: dueTime,
    });
    return { success: true, task };
  } catch (e: unknown) {
    return { success: false, error: e instanceof Error ? e.message : 'Erro ao criar tarefa.' };
  }
}

export async function updateTaskAction(
  professionalId: string, id: string,
  fields: { content?: string; done?: boolean; dueDate?: string | null; dueTime?: string | null }
) {
  try {
    if (isDemo(professionalId)) return { success: true };
    if (!await authorize(professionalId)) return { success: false, error: 'Não autorizado.' };
    const payload: { content?: string; done?: boolean; due_date?: string | null; due_time?: string | null } = {};
    if (fields.content !== undefined) payload.content = fields.content.trim();
    if (fields.done !== undefined) payload.done = fields.done;
    if (fields.dueDate !== undefined) payload.due_date = fields.dueDate;
    if (fields.dueTime !== undefined) payload.due_time = fields.dueTime;
    await dbService.updateTask(id, payload, professionalId);
    revalidatePath('/dashboard/agenda');
    return { success: true };
  } catch (e: unknown) {
    return { success: false, error: e instanceof Error ? e.message : 'Erro ao atualizar tarefa.' };
  }
}

export async function toggleTaskAction(professionalId: string, id: string, done: boolean) {
  try {
    if (isDemo(professionalId)) return { success: true };
    if (!await authorize(professionalId)) return { success: false, error: 'Não autorizado.' };
    await dbService.toggleTask(id, done, professionalId);
    return { success: true };
  } catch (e: unknown) {
    return { success: false, error: e instanceof Error ? e.message : 'Erro ao atualizar tarefa.' };
  }
}

export async function deleteTaskAction(professionalId: string, id: string) {
  try {
    if (isDemo(professionalId)) return { success: true };
    if (!await authorize(professionalId)) return { success: false, error: 'Não autorizado.' };
    await dbService.deleteTask(id, professionalId);
    return { success: true };
  } catch (e: unknown) {
    return { success: false, error: e instanceof Error ? e.message : 'Erro ao excluir tarefa.' };
  }
}

// ===================== CONTAS FIXAS =====================
export async function createFixedExpenseAction(professionalId: string, name: string, amountCents: number) {
  try {
    if (isDemo(professionalId)) return { success: true };
    if (!await authorize(professionalId)) return { success: false, error: 'Não autorizado.' };
    if (!name.trim()) return { success: false, error: 'Dê um nome para a conta fixa.' };
    if (!amountCents || amountCents <= 0) return { success: false, error: 'Informe um valor válido.' };
    const fx = await dbService.createFixedExpense({ professional_id: professionalId, name: name.trim(), amount_cents: Math.round(amountCents) });
    return { success: true, fixedExpense: fx };
  } catch (e: unknown) {
    return { success: false, error: e instanceof Error ? e.message : 'Erro ao salvar conta fixa.' };
  }
}

export async function deleteFixedExpenseAction(professionalId: string, id: string) {
  try {
    if (isDemo(professionalId)) return { success: true };
    if (!await authorize(professionalId)) return { success: false, error: 'Não autorizado.' };
    await dbService.deleteFixedExpense(id, professionalId);
    return { success: true };
  } catch (e: unknown) {
    return { success: false, error: e instanceof Error ? e.message : 'Erro ao excluir conta fixa.' };
  }
}

// ===================== CLIENTES =====================
export async function createClientAction(professionalId: string, input: {
  name: string; whatsapp: string; email?: string; birthday?: string; notes?: string;
}) {
  try {
    if (isDemo(professionalId)) return { success: true };
    if (!await authorize(professionalId)) return { success: false, error: 'Não autorizado.' };
    const name = input.name.trim();
    if (!name) return { success: false, error: 'Informe o nome da cliente.' };
    if (phoneKey(input.whatsapp).length < 10) return { success: false, error: 'Informe um WhatsApp válido com DDD.' };
    // Mesmo formato que o agendamento grava (com 55), para o próximo horário
    // marcado cair neste contato em vez de criar outro.
    const whatsapp = normalizeWhatsapp(input.whatsapp);

    const existing = await dbService.getClientsByProfessional(professionalId);
    if (existing.some(c => phoneKey(c.whatsapp) === phoneKey(whatsapp))) {
      return { success: false, error: 'Já existe uma cliente com esse WhatsApp.' };
    }

    const client = await dbService.createClient({
      professional_id: professionalId,
      name,
      whatsapp,
      email: input.email?.trim() || null,
    });
    if (input.birthday) {
      await dbService.setClientBirthday(professionalId, whatsapp, input.birthday);
    }
    if (input.notes?.trim()) {
      await dbService.updateClientNotes(client.id, input.notes.trim());
    }
    return { success: true, client };
  } catch (e: unknown) {
    return { success: false, error: e instanceof Error ? e.message : 'Erro ao cadastrar cliente.' };
  }
}

/**
 * Edita um contato: nome, WhatsApp, e-mail, aniversário e última visita.
 * Trocar o WhatsApp leva junto os agendamentos do contato, para a ficha não
 * perder o histórico e os lembretes irem para o número novo.
 */
export async function updateClientAction(professionalId: string, clientId: string, input: {
  name: string; whatsapp: string; email?: string; birthday?: string; lastVisit?: string;
}) {
  try {
    if (isDemo(professionalId)) return { success: true };
    if (!await authorize(professionalId)) return { success: false, error: 'Não autorizado.' };

    const name = (input.name || '').trim();
    if (!name) return { success: false, error: 'Informe o nome do contato.' };
    if (phoneKey(input.whatsapp).length < 10) return { success: false, error: 'Informe um WhatsApp válido com DDD.' };
    const whatsapp = normalizeWhatsapp(input.whatsapp);

    const email = (input.email || '').trim() || null;
    if (email && !/^\S+@\S+\.\S+$/.test(email)) return { success: false, error: 'Confira o e-mail.' };

    const birthday = (input.birthday || '').trim() || null;
    if (birthday && !ISO_DATE.test(birthday)) return { success: false, error: 'Confira a data de aniversário.' };

    const lastVisit = (input.lastVisit || '').trim() || null;
    if (lastVisit) {
      if (!ISO_DATE.test(lastVisit)) return { success: false, error: 'Confira a data da última visita.' };
      // "Hoje" no fuso de Brasília: a última visita não pode estar no futuro.
      const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
      if (lastVisit > today) return { success: false, error: 'A última visita não pode ser uma data futura.' };
    }

    const clients = await dbService.getClientsByProfessional(professionalId);
    const current = clients.find(c => c.id === clientId);
    if (!current) return { success: false, error: 'Contato não encontrado.' };

    if (phoneKey(whatsapp) !== phoneKey(current.whatsapp)) {
      const taken = clients.find(c => c.id !== clientId && phoneKey(c.whatsapp) === phoneKey(whatsapp));
      if (taken) return { success: false, error: `Esse WhatsApp já é do contato ${taken.name}.` };
      const trashed = await dbService.getTrashedClients(professionalId).catch(() => []);
      const inTrash = trashed.find(c => phoneKey(c.whatsapp) === phoneKey(whatsapp));
      if (inTrash) {
        return { success: false, error: `Esse WhatsApp é de um contato que está na lixeira (${inTrash.name}). Restaure ou exclua de vez para usar o número.` };
      }
    }
    // Mesmo número, só escrito de outro jeito: mantém como já está gravado,
    // que é como os agendamentos antigos apontam para ele.
    const finalWhatsapp = phoneKey(whatsapp) === phoneKey(current.whatsapp) ? current.whatsapp : whatsapp;

    const res = await dbService.updateClient(professionalId, clientId, {
      name, whatsapp: finalWhatsapp, email, birthday, manual_last_visit: lastVisit,
    });
    if (res.duplicate) return { success: false, error: 'Já existe um contato com esse WhatsApp.' };
    if (!res.ok) return { success: false, error: 'Não foi possível salvar o contato.' };

    if (finalWhatsapp !== current.whatsapp || name !== current.name) {
      await dbService.relinkClientAppointments(professionalId, {
        oldWhatsapp: current.whatsapp, newWhatsapp: finalWhatsapp, oldName: current.name, newName: name,
      });
    }

    revalidatePath('/dashboard/clients');
    revalidatePath('/dashboard/agenda');
    revalidatePath('/dashboard/appointments');
    const lastVisitNotSaved = !!lastVisit && (res.missing || []).includes('manual_last_visit');
    return {
      success: true,
      client: { ...current, name, whatsapp: finalWhatsapp, email, birthday, manual_last_visit: lastVisitNotSaved ? current.manual_last_visit ?? null : lastVisit },
      warning: lastVisitNotSaved ? 'Os dados foram salvos, menos a última visita, que ainda não está disponível nesta conta.' : undefined,
    };
  } catch (e: unknown) {
    return { success: false, error: e instanceof Error ? e.message : 'Erro ao salvar o contato.' };
  }
}

// Ficha técnica / observações da cliente
export async function updateClientNotesAction(professionalId: string, clientId: string, notes: string) {
  try {
    if (isDemo(professionalId)) return { success: true };
    if (!await authorize(professionalId)) return { success: false, error: 'Não autorizado.' };
    const client = await dbService.getClientById(clientId);
    if (!client || client.professional_id !== professionalId) {
      return { success: false, error: 'Cliente não encontrada.' };
    }
    const ok = await dbService.updateClientNotes(clientId, notes, professionalId);
    if (!ok) return { success: false, error: 'Não foi possível salvar. Rode a migração v7 no Supabase.' };
    return { success: true };
  } catch (e: unknown) {
    return { success: false, error: e instanceof Error ? e.message : 'Erro ao salvar a ficha.' };
  }
}

interface ImportRow { name: string; whatsapp: string; email?: string; birthday?: string; }

export async function importClientsAction(professionalId: string, rows: ImportRow[]) {
  try {
    if (isDemo(professionalId)) return { success: true };
    if (!await authorize(professionalId)) return { success: false, error: 'Não autorizado.' };
    if (!Array.isArray(rows) || rows.length === 0) return { success: false, error: 'Nenhuma linha válida encontrada no arquivo.' };

    const existing = await dbService.getClientsByProfessional(professionalId);
    const seen = new Set(existing.map(c => phoneKey(c.whatsapp)));

    let imported = 0, skipped = 0;
    for (const r of rows) {
      const name = (r.name || '').trim();
      const key = phoneKey(r.whatsapp || '');
      if (!name || key.length < 10 || seen.has(key)) { skipped++; continue; }
      seen.add(key);
      const whatsapp = normalizeWhatsapp(r.whatsapp);
      try {
        await dbService.createClient({
          professional_id: professionalId,
          name,
          whatsapp,
          email: (r.email || '').trim() || null,
        });
        if (r.birthday) await dbService.setClientBirthday(professionalId, whatsapp, r.birthday);
        imported++;
      } catch { skipped++; }
    }
    return { success: true, imported, skipped };
  } catch (e: unknown) {
    return { success: false, error: e instanceof Error ? e.message : 'Erro ao importar lista.' };
  }
}

// Exclusão em lote de clientes
export async function deleteClientsAction(professionalId: string, ids: string[]) {
  try {
    if (isDemo(professionalId)) return { success: true };
    if (!await authorize(professionalId)) return { success: false, error: 'Não autorizado.' };
    if (!ids?.length) return { success: false, error: 'Nenhum cliente selecionado.' };
    await dbService.deleteClientsByIds(ids, professionalId);
    return { success: true, count: ids.length };
  } catch (e: unknown) {
    return { success: false, error: e instanceof Error ? e.message : 'Erro ao excluir clientes.' };
  }
}

export async function deleteAllClientsAction(professionalId: string) {
  try {
    if (isDemo(professionalId)) return { success: true };
    if (!await authorize(professionalId)) return { success: false, error: 'Não autorizado.' };
    await dbService.deleteAllClientsForProfessional(professionalId);
    return { success: true };
  } catch (e: unknown) {
    return { success: false, error: e instanceof Error ? e.message : 'Erro ao excluir clientes.' };
  }
}

// ===================== LIXEIRA DE CLIENTES =====================
export async function getTrashedClientsAction(professionalId: string) {
  try {
    if (!await authorize(professionalId)) return [];
    return await dbService.getTrashedClients(professionalId);
  } catch {
    return [];
  }
}

export async function restoreClientsAction(professionalId: string, ids: string[]) {
  try {
    if (isDemo(professionalId)) return { success: true };
    if (!await authorize(professionalId)) return { success: false, error: 'Não autorizado.' };
    if (!ids?.length) return { success: false, error: 'Nenhum cliente selecionado.' };
    await dbService.restoreClients(ids, professionalId);
    return { success: true, count: ids.length };
  } catch (e: unknown) {
    return { success: false, error: e instanceof Error ? e.message : 'Erro ao restaurar clientes.' };
  }
}

export async function purgeClientsAction(professionalId: string, ids: string[]) {
  try {
    if (isDemo(professionalId)) return { success: true };
    if (!await authorize(professionalId)) return { success: false, error: 'Não autorizado.' };
    if (!ids?.length) return { success: false, error: 'Nenhum cliente selecionado.' };
    await dbService.purgeClients(ids, professionalId);
    return { success: true, count: ids.length };
  } catch (e: unknown) {
    return { success: false, error: e instanceof Error ? e.message : 'Erro ao excluir definitivamente.' };
  }
}

// ===================== TAXAS DA MAQUININHA =====================
/** Salva as taxas (%) por forma de pagamento. O financeiro desconta de cada entrada. */
export async function updatePaymentFeesAction(professionalId: string, input: Partial<PaymentFees>) {
  try {
    const fees = sanitizeFees(input);
    if (isDemo(professionalId)) return { success: true, fees };
    if (!await authorize(professionalId)) return { success: false, error: 'Não autorizado.' };
    const saved = await dbService.upsertSettings({ professional_id: professionalId, payment_fees: fees });
    // Coluna opcional: se a migração v54 ainda não rodou, o salvamento não acusa erro — confere aqui.
    if (JSON.stringify(sanitizeFees(saved.payment_fees)) !== JSON.stringify(fees)) {
      return { success: false, error: 'Não foi possível salvar as taxas agora. Tente de novo em instantes.' };
    }
    revalidatePath('/dashboard/finance');
    revalidatePath('/dashboard/sales');
    return { success: true, fees };
  } catch (e: unknown) {
    return { success: false, error: e instanceof Error ? e.message : 'Erro ao salvar as taxas.' };
  }
}
