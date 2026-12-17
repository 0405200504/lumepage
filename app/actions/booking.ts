'use server';

import { headers } from 'next/headers';
import { dbService, SlotTakenError } from '@/lib/supabase/db';
import { getAvailableSlots, getDaysAvailability, timeToMinutes } from '@/lib/appointments/slots';
import { ruleForDate } from '@/lib/appointments/day-rule';
import { rateLimit, ipFromHeaders } from '@/lib/rate-limit';
import { verifyTurnstile } from '@/lib/turnstile';
import { safeEqual } from '@/lib/auth/safe-equal';
import { sumDurationMinutes, sumPriceCents, formatServiceNames } from '@/lib/appointments/services';
import { authorizeProfessional } from '@/lib/auth/authorize-professional';
import { isDemo } from '@/lib/demo';
import { sendWhatsAppText } from '@/lib/uazapi';
import { fillTemplate, formatDateBR, formatPriceBRL, normalizeWhatsapp } from '@/lib/whatsapp';
import { pushToProfessional } from '@/lib/push/send';
import { newBookingPush } from '@/lib/push/messages';
import { isMultiPlace, locationIdForDate, publicPlaces, resolveLocation, placeForMessage, cityForNotice } from '@/lib/locations/places';
import { locationIdForBooking } from '@/lib/locations/server';

/**
 * Busca dados da profissional e serviços pelo slug para a página pública.
 */
export async function getBookingData(slug: string) {
  try {
    const professional = await dbService.getProfessionalBySlug(slug);
    if (!professional || professional.status !== 'active') {
      return { success: false, error: 'Profissional não encontrada ou inativa.' };
    }

    const services = await dbService.getServicesByProfessional(professional.id);
    // Público: só serviços ativos E visíveis para a cliente (client_visible).
    const activeServices = services.filter(s => s.is_active && s.client_visible !== false);

    const [settings, locations, rules] = await Promise.all([
      dbService.getSettingsByProfessional(professional.id),
      dbService.getLocationsByProfessional(professional.id).catch(() => []),
      dbService.getAvailabilityRulesByProfessional(professional.id).catch(() => []),
    ]);

    return {
      success: true,
      professional,
      services: activeServices,
      settings,
      // Vários locais: a cliente escolhe onde antes do dia. Vazio = um lugar só.
      places: publicPlaces(locations, rules),
    };
  } catch (e: any) {
    return { success: false, error: e.message || 'Erro ao carregar dados de agendamento.' };
  }
}

/**
 * Seleciona N itens distribuídos de forma natural ao longo do array (não sequenciais).
 * Ex.: de 12 horários livres, escolhe 4 espalhados pela manhã/tarde.
 */
function pickDistributed<T>(arr: T[], n: number): T[] {
  if (n <= 0 || arr.length <= n) return arr;
  if (n === 1) return [arr[Math.floor(arr.length / 2)]];
  const result: T[] = [];
  const seen = new Set<number>();
  const step = (arr.length - 1) / (n - 1);
  for (let i = 0; i < n; i++) {
    let idx = Math.round(i * step);
    while (seen.has(idx) && idx < arr.length - 1) idx++;
    if (seen.has(idx)) continue;
    seen.add(idx);
    result.push(arr[idx]);
  }
  return result;
}

/**
 * Retorna os slots de horários disponíveis para um dia e serviço específico (PÚBLICO).
 * Respeita o limite público (settings.public_slots_limit): mostra só N horários livres,
 * distribuídos naturalmente, sem revelar todos os horários vagos. A agenda real não muda.
 */
export async function getSlotsAction(professionalId: string, dateStr: string, serviceId: string) {
  try {
    const service = await dbService.getServiceById(serviceId);
    if (!service || !service.is_active || service.client_visible === false) {
      return { success: false, error: 'Serviço indisponível.' };
    }

    const slots = await getAvailableSlots(professionalId, dateStr, service.duration_minutes);

    const settings = await dbService.getSettingsByProfessional(professionalId);
    const limit = settings?.public_slots_limit ?? 0;
    if (limit && limit > 0) {
      // Só horários livres, distribuídos; ocupados nunca aparecem nessa visão limitada.
      const available = slots.filter(s => s.isAvailable);
      return { success: true, slots: pickDistributed(available, limit) };
    }

    return { success: true, slots };
  } catch (e: any) {
    return { success: false, error: e.message || 'Erro ao calcular horários livres.' };
  }
}

/**
 * Slots públicos para MÚLTIPLOS serviços: usa a soma das durações.
 * Respeita o mesmo limite público de getSlotsAction.
 */
export async function getSlotsForServicesAction(professionalId: string, dateStr: string, serviceIds: string[]) {
  try {
    const ids = serviceIds?.length ? serviceIds : [];
    if (!ids.length) return { success: false, error: 'Selecione ao menos um serviço.' };
    const services = (await dbService.getServicesByIds(ids)).filter(s => s.is_active && s.client_visible !== false);
    if (!services.length) return { success: false, error: 'Serviço indisponível.' };
    const totalDuration = sumDurationMinutes(services);

    const slots = await getAvailableSlots(professionalId, dateStr, totalDuration);
    const settings = await dbService.getSettingsByProfessional(professionalId);
    const limit = settings?.public_slots_limit ?? 0;
    if (limit && limit > 0) {
      const available = slots.filter(s => s.isAvailable);
      return { success: true, slots: pickDistributed(available, limit) };
    }
    return { success: true, slots };
  } catch (e: any) {
    return { success: false, error: e.message || 'Erro ao calcular horários livres.' };
  }
}

/**
 * Para a lista de dias da página pública: indica quais datas NÃO têm horário livre,
 * para a interface riscar essas datas. Calcula em lote (eficiente) com a duração
 * somada dos serviços escolhidos.
 */
export async function getDaysAvailabilityAction(professionalId: string, dateStrs: string[], serviceIds: string[], locationId?: string | null) {
  try {
    if (!dateStrs?.length) return { success: true, availability: {} as Record<string, boolean> };
    const services = (await dbService.getServicesByIds(serviceIds)).filter(s => s.is_active && s.client_visible !== false);
    if (!services.length) return { success: false, error: 'Serviço indisponível.' };
    const duration = sumDurationMinutes(services);
    const availability = await getDaysAvailability(professionalId, dateStrs, duration);
    // Local escolhido pela cliente: os dias de outro local saem do calendário.
    if (locationId) {
      const [locations, rules, extraDays] = await Promise.all([
        dbService.getLocationsByProfessional(professionalId).catch(() => []),
        dbService.getAvailabilityRulesByProfessional(professionalId),
        dbService.getExtraDaysByProfessional(professionalId).catch(() => []),
      ]);
      if (isMultiPlace(locations)) {
        for (const d of dateStrs) {
          if (availability[d] && locationIdForDate(d, rules, extraDays, locations) !== locationId) availability[d] = false;
        }
      }
    }
    return { success: true, availability };
  } catch (e: any) {
    return { success: false, error: e.message || 'Erro ao calcular disponibilidade dos dias.' };
  }
}

/**
 * Slots para uso INTERNO (painel da profissional): sempre TODOS os horários livres,
 * ignorando o limite público. Aceita duração personalizada (agendamento manual).
 */
export async function getSlotsInternalAction(professionalId: string, dateStr: string, durationMinutes: number) {
  try {
    // IDOR fechado: antes bastava ser gerente de QUALQUER salão. authorizeProfessional
    // confere se a profissional pertence ao salão de quem está pedindo.
    if (!await authorizeProfessional(professionalId)) {
      return { success: false, error: 'Não autorizado.' };
    }
    const slots = await getAvailableSlots(professionalId, dateStr, durationMinutes);
    return { success: true, slots };
  } catch (e: any) {
    return { success: false, error: e.message || 'Erro ao calcular horários livres.' };
  }
}

/**
 * Cria um agendamento MANUAL pelo painel, com duração personalizada opcional.
 * - Se durationMinutes não vier, usa a duração padrão do serviço.
 * - Permite horário de início arbitrário (não preso à grade de slots).
 * - Bloqueia conflito com outros agendamentos (considerando o buffer) e dia bloqueado.
 * - A duração padrão do serviço NÃO é alterada (vale só para este agendamento).
 */
export async function createManualAppointmentAction(input: {
  professionalId: string;
  serviceId: string;
  serviceIds?: string[];
  clientName: string;
  clientWhatsapp: string;
  date: string;
  startTime: string; // "HH:MM"
  durationMinutes?: number;
  notes?: string;
  allowOverlap?: boolean;
  paymentMethod?: string;
}) {
  try {
    const { professionalId, serviceId, clientName, clientWhatsapp, date, startTime } = input;

    // IDOR fechado: antes bastava ser gerente de QUALQUER salão. authorizeProfessional
    // confere se a profissional pertence ao salão de quem está pedindo.
    if (!await authorizeProfessional(professionalId)) {
      return { success: false, error: 'Não autorizado.' };
    }
    if (isDemo(professionalId)) return { success: true, appointmentId: 'demo' };
    if (!serviceId || !clientName?.trim() || !clientWhatsapp?.trim() || !date || !startTime) {
      return { success: false, error: 'Preencha serviço, cliente, data e horário.' };
    }

    // Multi-serviço: serviceIds (todos) ou fallback no serviceId primário
    const serviceIds = input.serviceIds && input.serviceIds.length ? input.serviceIds : [serviceId];
    const services = await dbService.getServicesByIds(serviceIds);
    if (!services.length) return { success: false, error: 'Serviço inválido.' };
    const service = services[0];

    // Duração = soma das durações dos serviços (a menos que venha override manual)
    const duration = input.durationMinutes && input.durationMinutes > 0
      ? Math.round(input.durationMinutes)
      : sumDurationMinutes(services);

    const startMin = timeToMinutes(startTime);
    const endMin = startMin + duration;
    if (endMin <= startMin) return { success: false, error: 'Duração inválida.' };

    // Dia bloqueado?
    const dayBlocks = (await dbService.getTimeBlocksByProfessional(professionalId)).filter(b => b.date === date);
    if (dayBlocks.some(b => b.block_type === 'full_day')) {
      return { success: false, error: 'A agenda está bloqueada (dia inteiro) nesta data.' };
    }

    // Conflito com outros agendamentos (considerando o buffer pós-atendimento)
    // allowOverlap=true permite que a profissional agende múltiplas clientes no mesmo horário
    if (!input.allowOverlap) {
      const settings = await dbService.getSettingsByProfessional(professionalId);
      // Buffer por dia (aba Disponibilidade) tem prioridade sobre o default global.
      const [rules, extraDays] = await Promise.all([
        dbService.getAvailabilityRulesByProfessional(professionalId),
        dbService.getExtraDaysByProfessional(professionalId).catch(() => []),
      ]);
      const dayRule = ruleForDate(date, rules, extraDays);
      const buffer = dayRule?.buffer_minutes ?? settings?.default_buffer_minutes ?? 0;
      const dayAppts = (await dbService.getAppointmentsByProfessional(professionalId))
        .filter(a => a.date === date && a.status !== 'cancelled');
      const conflict = dayAppts.some(a => {
        const aStart = timeToMinutes(a.start_time);
        const aEnd = timeToMinutes(a.end_time) + buffer;
        return Math.max(startMin, aStart) < Math.min(endMin, aEnd);
      });
      if (conflict) {
        return { success: false, error: 'Esse intervalo conflita com outro agendamento. Escolha outro horário ou ajuste a duração.' };
      }
    }

    const endTime = `${String(Math.floor(endMin / 60)).padStart(2, '0')}:${String(endMin % 60).padStart(2, '0')}:00`;
    const finalStart = startTime.length === 5 ? `${startTime}:00` : startTime;
    // Vários locais: o atendimento fica no local daquele dia.
    const locationId = await locationIdForBooking(professionalId, date);

    const appointment = await dbService.createAppointment({
      professional_id: professionalId,
      service_id: service.id,
      service_ids: serviceIds.length > 1 ? serviceIds : null,
      client_id: null,
      client_name: clientName.trim(),
      client_whatsapp: normalizeWhatsapp(clientWhatsapp),
      client_email: null,
      date,
      start_time: finalStart,
      end_time: endTime,
      notes: input.notes?.trim() || null,
      cancellation_reason: null,
      payment_method: input.paymentMethod || null,
      ...(locationId !== undefined ? { location_id: locationId } : {}),
    });

    // Agendamento criado pela profissional já entra como confirmado
    try { await dbService.updateAppointmentStatus(appointment.id, 'confirmed'); } catch {}

    // Garante que a cliente esteja na base de clientes (ignoreDuplicates = não sobrescreve)
    dbService.upsertWhatsAppClient(professionalId, normalizeWhatsapp(clientWhatsapp), clientName.trim()).catch(() => {});

    // Envio instantâneo via automação se delay = 0
    try {
      const waSettings = await dbService.getWhatsAppSettings(professionalId);
      const cleanPhone = normalizeWhatsapp(clientWhatsapp);
      if (
        waSettings?.automation_booking_enabled &&
        waSettings?.automation_booking_message &&
        (waSettings?.automation_booking_delay_minutes ?? 30) === 0 &&
        waSettings.uazapi_url &&
        waSettings.uazapi_token
      ) {
        const professional = await dbService.getProfessionalById(professionalId).catch(() => null);
        const msg = fillTemplate(waSettings.automation_booking_message, {
          nome: clientName.trim().split(' ')[0],
          servico: formatServiceNames(services),
          data: formatDateBR(date),
          horario: startTime.substring(0, 5),
          profissional: '',
          // Preço do local do dia (quem atende em vários lugares pode cobrar diferente em cada um).
          preco: formatPriceBRL(sumPriceCents(services, locationId)),
          forma_pagamento: input.paymentMethod || '',
          local: await messagePlace(professionalId, locationId),
        }, waSettings.custom_variables);
        const ok = await sendWhatsAppText(waSettings.uazapi_url, waSettings.uazapi_token, cleanPhone, msg);
        if (ok) {
          dbService.markReminderSent(appointment.id, 'booking').catch(() => {});
          await dbService.setBotCooldown(professionalId, cleanPhone, 3);
          dbService.appendAutomatedMessage(professionalId, cleanPhone, msg).catch(() => {});
        }
      }
    } catch {}

    return { success: true, appointmentId: appointment.id };
  } catch (e: any) {
    console.error('Erro ao criar agendamento manual:', e);
    return { success: false, error: e.message || 'Erro ao criar agendamento.' };
  }
}

interface CreateAppointmentInput {
  professionalId: string;
  serviceId: string;
  serviceIds?: string[];
  clientName: string;
  clientWhatsapp: string;
  clientEmail?: string;
  date: string;
  startTime: string; // "HH:MM"
  notes?: string;
  clientBirthday?: string;
  paymentMethod?: string;
  captchaToken?: string; // token do Turnstile (só exigido se o captcha estiver configurado)
  locationId?: string | null; // local que a cliente escolheu (quem atende em vários lugares)
  fromAssistant?: boolean; // marcado pela Ana (só vale em chamada interna): sem notificação
}

/**
 * Cria um agendamento público com dupla validação (evita double-booking no servidor).
 */
export async function createAppointmentAction(input: CreateAppointmentInput) {
  try {
    const {
      professionalId, serviceId, clientName, clientWhatsapp,
      clientEmail, date, startTime, notes, clientBirthday
    } = input;

    // Conta demo: não persiste agendamentos (reseta ao atualizar)
    if (isDemo(professionalId)) {
      return { success: true, appointmentId: 'demo' };
    }

    // Rate limit do agendamento público por IP: corta spam que enche a agenda e o banco.
    const ip = ipFromHeaders(await headers());
    const rl = await rateLimit(`booking:${ip}`, 8, 10 * 60 * 1000); // 8 agendamentos / 10 min
    if (!rl.ok) {
      return { success: false, error: `Muitas tentativas. Aguarde ${rl.retryAfterSeconds}s e tente de novo.` };
    }

    // Captcha (Turnstile): exigido só quando configurado. Chamadas internas confiáveis
    // (bot do WhatsApp / assistente) passam o INTERNAL_BOOKING_TOKEN e pulam o captcha.
    const isInternalCall = safeEqual(input.captchaToken, process.env.INTERNAL_BOOKING_TOKEN);
    if (!isInternalCall) {
      const captchaOk = await verifyTurnstile(input.captchaToken, ip);
      if (!captchaOk) {
        return { success: false, error: 'Não foi possível confirmar que você não é um robô. Recarregue a página e tente novamente.' };
      }
    }

    // 1. Validar inputs básicos
    if (!professionalId || !serviceId || !clientName || !clientWhatsapp || !date || !startTime) {
      return { success: false, error: 'Por favor, preencha todos os campos obrigatórios.' };
    }

    // 2. Obter serviço(s) e calcular horário final. Multi-serviço soma a duração.
    const serviceIds = input.serviceIds && input.serviceIds.length ? input.serviceIds : [serviceId];
    const services = await dbService.getServicesByIds(serviceIds);
    // Agendamento público: só serviços ativos E visíveis para a cliente.
    const activeServices = services.filter(s => s.is_active && s.client_visible !== false);
    if (!activeServices.length) {
      return { success: false, error: 'O serviço selecionado é inválido ou foi inativado.' };
    }
    const service = activeServices[0];
    const totalDuration = sumDurationMinutes(activeServices);

    // 3. Validação preventiva de concorrência (Double Booking)
    // Calcula os slots disponíveis para o dia e verifica se o slot de interesse continua livre
    const availableSlots = await getAvailableSlots(professionalId, date, totalDuration);
    const targetSlot = availableSlots.find(s => s.time === startTime && s.isAvailable);

    if (!targetSlot) {
      return {
        success: false,
        error: 'O horário selecionado acabou de ser reservado por outro cliente. Por favor, escolha outro horário.'
      };
    }

    // Calcular end_time ("HH:MM")
    const parts = startTime.split(':');
    const startHour = parseInt(parts[0], 10);
    const startMin = parseInt(parts[1], 10);
    const totalStartMinutes = startHour * 60 + startMin;
    const totalEndMinutes = totalStartMinutes + totalDuration;
    
    const endHour = Math.floor(totalEndMinutes / 60);
    const endMin = totalEndMinutes % 60;
    const endTime = `${endHour.toString().padStart(2, '0')}:${endMin.toString().padStart(2, '0')}:00`;
    const finalStartTime = `${startTime}:00`;

    // 4. Salvar agendamento no banco — COM trava de concorrência.
    //
    // A validação do passo 3 sozinha não basta: entre "o horário está livre?" e
    // o INSERT existe uma janela de milissegundos em que outra cliente pode
    // gravar o mesmo horário. Passando o buffer aqui, a gravação vai pela função
    // `lume_claim_slot`, que re-checa e insere na mesma transação, serializada
    // por (profissional, dia). A segunda cliente perde a corrida de forma limpa.
    //
    // O buffer efetivo segue a MESMA precedência do motor de horários: regra do
    // dia (aba Disponibilidade) → default global → 15 min.
    const [dayRules, agendaSettings, extraDays, locations] = await Promise.all([
      dbService.getAvailabilityRulesByProfessional(professionalId).catch(() => []),
      dbService.getSettingsByProfessional(professionalId).catch(() => null),
      dbService.getExtraDaysByProfessional(professionalId).catch(() => []),
      dbService.getLocationsByProfessional(professionalId).catch(() => []),
    ]);
    const dayRule = ruleForDate(date, dayRules, extraDays);
    const bufferMinutes = dayRule?.buffer_minutes ?? agendaSettings?.default_buffer_minutes ?? 15;

    // Vários locais: o local é SEMPRE o do dia (decidido aqui, não no navegador).
    // Se a cliente escolheu outro, a agenda mudou enquanto ela marcava: avisa
    // em vez de mandá-la para a cidade errada.
    const multiPlace = isMultiPlace(locations);
    const locationId = multiPlace ? locationIdForDate(date, dayRules, extraDays, locations) : null;
    if (multiPlace && input.locationId && locationId && input.locationId !== locationId) {
      const real = resolveLocation(locationId, locations);
      return { success: false, error: `Nesse dia o atendimento é em ${real?.name ?? 'outro local'}. Volte e escolha outro dia.` };
    }

    let appointment;
    try {
      appointment = await dbService.createAppointment({
        professional_id: professionalId,
        service_id: service.id,
        service_ids: serviceIds.length > 1 ? serviceIds : null,
        client_id: null, // será vinculado internamente
        client_name: clientName,
        client_whatsapp: normalizeWhatsapp(clientWhatsapp), // apenas números
        client_email: clientEmail || null,
        date,
        start_time: finalStartTime,
        end_time: endTime,
        notes: notes || null,
        cancellation_reason: null,
        payment_method: input.paymentMethod || null,
        ...(multiPlace ? { location_id: locationId } : {}),
      }, { concurrencyBufferMinutes: bufferMinutes });
    } catch (e: unknown) {
      if (e instanceof SlotTakenError) {
        return {
          success: false,
          error: 'O horário selecionado acabou de ser reservado por outro cliente. Por favor, escolha outro horário.',
        };
      }
      throw e;
    }

    // Best-effort: registrar aniversário da cliente (requer migração v2 — não bloqueia o agendamento)
    if (clientBirthday) {
      await dbService.setClientBirthday(professionalId, normalizeWhatsapp(clientWhatsapp), clientBirthday);
    }

    // Confirmação automática: se a profissional ativou em Configurações → Agenda,
    // o agendamento já entra como CONFIRMADO (em vez de pendente).
    try {
      const settings = await dbService.getSettingsByProfessional(professionalId);
      if (settings?.confirmation_mode === 'automatic') {
        await dbService.updateAppointmentStatus(appointment.id, 'confirmed');
      }
    } catch (e) {
      console.error('Falha ao aplicar confirmação automática:', e);
    }

    // O local do agendamento, só para quem atende em mais de um: serve à
    // notificação e à mensagem de confirmação logo abaixo.
    const bookedPlace = multiPlace ? resolveLocation(locationId, locations) : null;

    // 5. Notificação no aparelho da profissional ("Novo agendamento!"): quem
    // marcou, o quê e quando. Sem o valor — elas postam o print. A cidade só
    // entra para quem atende em mais de um lugar (num lugar só, ela já sabe).
    // Quem marcou pela Ana foi a própria profissional: não precisa avisar.
    if (!(isInternalCall && input.fromAssistant)) {
      await pushToProfessional(professionalId, newBookingPush({
        clientName,
        serviceNames: activeServices.map(s => s.name),
        date,
        startTime,
        city: cityForNotice(bookedPlace),
      }));
    }

    // 6. Enviar confirmação via WhatsApp automaticamente (best-effort, não bloqueia)
    try {
      const [waSettings, agendaSettings] = await Promise.all([
        dbService.getWhatsAppSettings(professionalId),
        dbService.getSettingsByProfessional(professionalId),
      ]);
      const cleanPhone = normalizeWhatsapp(clientWhatsapp);

      // Automação ativa com delay=0 → envio instantâneo usando a mensagem configurada
      if (
        waSettings?.automation_booking_enabled &&
        waSettings?.automation_booking_message &&
        (waSettings?.automation_booking_delay_minutes ?? 30) === 0 &&
        waSettings.uazapi_url &&
        waSettings.uazapi_token
      ) {
        const professional = await dbService.getProfessionalById(professionalId).catch(() => null);
        const msg = fillTemplate(waSettings.automation_booking_message, {
          nome: clientName.split(' ')[0],
          servico: formatServiceNames(activeServices),
          data: formatDateBR(date),
          horario: startTime,
          profissional: professional?.name || '',
          // O mesmo valor que a cliente viu ao escolher o local.
          preco: formatPriceBRL(sumPriceCents(activeServices, locationId)),
          forma_pagamento: input.paymentMethod || '',
          local: placeForMessage(bookedPlace, professional),
        }, waSettings.custom_variables);
        const ok = await sendWhatsAppText(waSettings.uazapi_url, waSettings.uazapi_token, cleanPhone, msg);
        if (ok) {
          dbService.markReminderSent(appointment.id, 'booking').catch(() => {});
          await dbService.setBotCooldown(professionalId, cleanPhone, 3);
          dbService.appendAutomatedMessage(professionalId, cleanPhone, msg).catch(() => {});
        }
      // Nota: o sistema legado (confirmation_enabled) foi removido.
      // Apenas a automação (automation_booking_enabled) controla o envio de
      // confirmação. Se a profissional desativou as automações, nenhuma
      // mensagem de booking é enviada.
      }
    } catch (waErr) {
      console.error('Falha ao enviar confirmação WhatsApp:', waErr);
    }

    return {
      success: true,
      appointmentId: appointment.id
    };
  } catch (e: any) {
    console.error('Erro ao agendar:', e);
    return { success: false, error: e.message || 'Ocorreu um erro interno ao realizar seu agendamento.' };
  }
}

/** Texto do {local} para mensagens fora do agendamento público. */
async function messagePlace(professionalId: string, locationId: string | null | undefined): Promise<string> {
  const [professional, locations] = await Promise.all([
    dbService.getProfessionalById(professionalId).catch(() => null),
    locationId ? dbService.getLocationsByProfessional(professionalId).catch(() => []) : Promise.resolve([]),
  ]);
  return placeForMessage(locationId ? resolveLocation(locationId, locations) : null, professional);
}
