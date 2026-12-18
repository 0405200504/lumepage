import { NextRequest, NextResponse } from 'next/server';
import { dbService } from '@/lib/supabase/db';
import { sendWhatsAppMenu, sendWhatsAppText } from '@/lib/uazapi';
import { fillTemplate, formatDateBR, formatPriceBRL } from '@/lib/whatsapp';
import { runWhatsAppHealthCheck } from '@/lib/whatsapp/health';
import { resolveAppointmentServices, formatServiceNames, sumPriceCents } from '@/lib/appointments/services';
import { sendRevenueDigests } from '@/lib/push/digest';
import { safeEqual } from '@/lib/auth/safe-equal';
import { rodarRobo } from '@/lib/meta/robo';
import { claimCronRun, getCronToken, REMINDERS_JOB } from '@/lib/cron/scheduler';
import { isMultiPlace, placeForMessage, placeOfAppointment } from '@/lib/locations/places';
import { sendPresenceReminder } from '@/lib/appointments/presence-button';

export const maxDuration = 60;

// Chamado a cada 5 minutos pelo pg_cron do Supabase (migração v49), com o
// segredo que a própria migração gerou no banco. O agendamento do GitHub
// Actions (CRON_SECRET) continua valendo como reserva e para acionar à mão:
// GET /api/cron/reminders com header Authorization: Bearer <segredo>.
export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  const auth = req.headers.get('authorization')?.replace('Bearer ', '');
  // Fail-closed: sem um segredo válido o endpoint é recusado. Antes, a ausência
  // da env deixava o endpoint PÚBLICO — qualquer um disparava o envio em massa
  // de WhatsApp (e custo).
  let allowed = safeEqual(auth, secret);
  if (!allowed) {
    const dbToken = await getCronToken(REMINDERS_JOB).catch(() => null);
    allowed = safeEqual(auth, dbToken);
    if (!allowed && !secret && !dbToken) {
      console.error('[cron/reminders] nenhum segredo configurado (CRON_SECRET ou migração v49) — endpoint desabilitado.');
      return NextResponse.json({ error: 'Cron disabled (missing secret)' }, { status: 503 });
    }
  }
  if (!allowed) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  // Uma rodada por vez: se o pg_cron e o GitHub chamam juntos, a segunda sai
  // sem fazer nada — senão as duas mandariam a mesma mensagem.
  if (await claimCronRun(REMINDERS_JOB).catch(() => 'unavailable') === 'busy') {
    return NextResponse.json({ ok: true, skipped: 'outra rodada em andamento' });
  }

  // Hora atual no fuso de Brasília
  const nowBR = new Date(
    new Date().toLocaleString('en-US', { timeZone: 'America/Sao_Paulo' })
  );
  const currentHour = nowBR.getHours();
  const currentMin = nowBR.getMinutes();

  const pad = (n: number) => String(n).padStart(2, '0');
  const todayISO = `${nowBR.getFullYear()}-${pad(nowBR.getMonth() + 1)}-${pad(nowBR.getDate())}`;
  const tomorrowDate = new Date(nowBR);
  tomorrowDate.setDate(tomorrowDate.getDate() + 1);
  const tomorrowISO = `${tomorrowDate.getFullYear()}-${pad(tomorrowDate.getMonth() + 1)}-${pad(tomorrowDate.getDate())}`;
  const in5DaysDate = new Date(nowBR);
  in5DaysDate.setDate(in5DaysDate.getDate() + 5);
  const in5DaysISO = `${in5DaysDate.getFullYear()}-${pad(in5DaysDate.getMonth() + 1)}-${pad(in5DaysDate.getDate())}`;

  // Notificação de faturamento do fim do dia (push). Vem antes do laço do
  // WhatsApp, que com fila cheia leva quase o minuto inteiro.
  const digests = await sendRevenueDigests(nowBR).catch((e) => {
    console.error('[cron/reminders] Falha no resumo de faturamento:', e);
    return { sent: 0 };
  });

  let sent = 0;
  let errors = 0;

  const allSettings = await dbService.getAllWhatsAppSettingsForCron();

  for (const settings of allSettings) {
    const anyEnabled =
      settings.automation_booking_enabled ||
      settings.automation_day_before_enabled ||
      settings.automation_day_of_enabled ||
      settings.automation_5days_enabled ||
      settings.automation_followup_enabled;
    if (!anyEnabled) continue;

    try {
      const [professional, appointments, allServices, locations] = await Promise.all([
        dbService.getProfessionalById(settings.professional_id),
        dbService.getAppointmentsByProfessional(settings.professional_id),
        dbService.getServicesByProfessional(settings.professional_id),
        dbService.getLocationsByProfessional(settings.professional_id).catch(() => []),
      ]);

      // {local}: o local do atendimento (quem atende em vários lugares) ou o
      // endereço do cadastro. Dia/regra só são lidos se ela tiver vários locais.
      const multiPlace = isMultiPlace(locations);
      const [placeRules, placeExtraDays] = multiPlace
        ? await Promise.all([
            dbService.getAvailabilityRulesByProfessional(settings.professional_id),
            dbService.getExtraDaysByProfessional(settings.professional_id).catch(() => []),
          ])
        : [[], []];
      const apptPlace = (appt: typeof appointments[number]) =>
        placeForMessage(placeOfAppointment(appt, placeRules, placeExtraDays, locations), professional);

      // Resolve TODOS os serviços de um agendamento (multi-serviço) para montar o
      // nome composto ("Serviço A + Serviço B") e o preço TOTAL na mensagem.
      // Antes usávamos apenas `appt.service` (o serviço primário), o que omitia os
      // demais serviços e cobrava só o preço de um deles.
      const apptServices = (appt: typeof appointments[number]) =>
        resolveAppointmentServices(appt, allServices);

      // {preco}: a soma dos serviços no preço do LOCAL do atendimento. Quem não
      // tem preço por local continua recebendo exatamente o valor de sempre.
      const apptPrice = (appt: typeof appointments[number]) =>
        sumPriceCents(apptServices(appt), appt.location_id)
        || (appt.service ? sumPriceCents([appt.service], appt.location_id) : undefined);

      // Só dispara automações para agendamentos CONFIRMADOS pela profissional.
      // Pendentes, finalizados (completed), no_show ou cancelados NÃO recebem lembretes.
      const activeAppts = appointments.filter(a => a.status === 'confirmed');
      // Para o follow-up, precisamos do histórico completo (inclusive completed) para saber
      // quando foi o último atendimento de cada cliente.
      const allNonCancelled = appointments.filter(a => a.status !== 'cancelled');

      // ── Automação 1: Confirmação após agendamento ──────────────────────────
      if (settings.automation_booking_enabled && settings.automation_booking_message) {
        const delayMs = (settings.automation_booking_delay_minutes ?? 30) * 1000;
        const eligible = activeAppts.filter(a =>
          !a.automation_booking_sent_at &&
          (Date.now() - new Date(a.created_at).getTime()) >= delayMs
        );
        for (const appt of eligible) {
          const msg = fillTemplate(settings.automation_booking_message, {
            nome: appt.client_name.split(' ')[0],
            servico: formatServiceNames(apptServices(appt)) || appt.service?.name || '',
            data: formatDateBR(appt.date),
            horario: appt.start_time.substring(0, 5),
            profissional: professional?.name || '',
            preco: formatPriceBRL(apptPrice(appt)),
            forma_pagamento: appt.payment_method || '',
            local: apptPlace(appt),
          }, settings.custom_variables);
          const ok = await sendWhatsAppText(settings.uazapi_url, settings.uazapi_token, appt.client_whatsapp, msg);
          if (ok) {
            await dbService.markReminderSent(appt.id, 'booking');
            dbService.setBotCooldown(settings.professional_id, appt.client_whatsapp, 3).catch(() => {});
            dbService.appendAutomatedMessage(settings.professional_id, appt.client_whatsapp, msg).catch(() => {});
            sent++;
          }
        }
      }

      // ── Automação 2: Lembrete dia anterior ───────────────────────────────
      if (settings.automation_day_before_enabled && settings.automation_day_before_message) {
        const [rh, rm] = (settings.automation_day_before_time || '10:00').split(':').map(Number);
        if (currentHour > rh || (currentHour === rh && currentMin >= rm)) {
          const eligible = activeAppts.filter(a => {
            if (a.date !== tomorrowISO || a.automation_day_before_sent_at) return false;
            // Se a cliente agendou faltando ≤1 dia (hoje ou depois), o lembrete "1 dia antes"
            // é redundante — ela já recebeu (ou vai receber) a confirmação.
            // Suprime para evitar mensagem duplicada no mesmo dia.
            const createdBR = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date(a.created_at));
            if (createdBR >= todayISO) return false;
            return true;
          });
          // Recepção ligada (opcional, em Configurações): o lembrete da véspera leva
          // o link para o cliente confirmar a presença e, se ela escolheu, também os
          // botões na conversa ("Confirmar presença" e, com o reagendar ligado,
          // "Reagendar"). As chaves só são lidas quando há lembrete para mandar; sem
          // elas (ou sem as colunas da v58/v61), sai como sempre.
          const reception = eligible.length > 0
            ? await dbService.getSettingsByProfessional(settings.professional_id).catch(() => null)
            : null;
          const receptionOn = !!reception?.reception_enabled;
          const buttonOn = receptionOn && !!reception?.reception_button;
          const rescheduleOn = buttonOn && reception?.reception_reschedule !== false;
          for (const appt of eligible) {
            const text = fillTemplate(settings.automation_day_before_message, {
              nome: appt.client_name.split(' ')[0],
              servico: formatServiceNames(apptServices(appt)) || appt.service?.name || '',
              data: formatDateBR(appt.date),
              horario: appt.start_time.substring(0, 5),
              profissional: professional?.name || '',
              preco: formatPriceBRL(apptPrice(appt)),
              forma_pagamento: appt.payment_method || '',
            local: apptPlace(appt),
            }, settings.custom_variables);
            // Sem recepção, sai o texto dela, sem tirar nem pôr. Com botão, se o
            // botão não sair, o lembrete vai na hora como texto com link.
            const out = await sendPresenceReminder({
              text, appointment: appt, todayISO, receptionOn, buttonOn, rescheduleOn,
              sendText: (m) => sendWhatsAppText(settings.uazapi_url, settings.uazapi_token, appt.client_whatsapp, m),
              sendMenu: (m, choices) => sendWhatsAppMenu(settings.uazapi_url, settings.uazapi_token, appt.client_whatsapp, { text: m, choices }),
            });
            if (out.ok) {
              await dbService.markReminderSent(appt.id, 'day_before');
              dbService.setBotCooldown(settings.professional_id, appt.client_whatsapp, 3).catch(() => {});
              dbService.appendAutomatedMessage(settings.professional_id, appt.client_whatsapp, out.message).catch(() => {});
              sent++;
            }
          }
        }
      }

      // ── Automação 4: Lembrete 5 dias antes ───────────────────────────────
      if (settings.automation_5days_enabled && settings.automation_5days_message) {
        const [rh, rm] = (settings.automation_5days_time || '10:00').split(':').map(Number);
        if (currentHour > rh || (currentHour === rh && currentMin >= rm)) {
          const eligible = activeAppts.filter(a => {
            if (a.date !== in5DaysISO || a.automation_5days_sent_at) return false;
            // Se a cliente agendou faltando ≤5 dias (ou seja, criou o agendamento hoje ou depois
            // do dia em que faltam 5 dias), o lembrete é redundante — ela já recebeu confirmação.
            // Ela vai receber normalmente: véspera + dia do agendamento.
            const createdBR = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date(a.created_at));
            if (createdBR >= todayISO) return false;
            return true;
          });
          for (const appt of eligible) {
            const msg = fillTemplate(settings.automation_5days_message, {
              nome: appt.client_name.split(' ')[0],
              servico: formatServiceNames(apptServices(appt)) || appt.service?.name || '',
              data: formatDateBR(appt.date),
              horario: appt.start_time.substring(0, 5),
              profissional: professional?.name || '',
              preco: formatPriceBRL(apptPrice(appt)),
              forma_pagamento: appt.payment_method || '',
            local: apptPlace(appt),
            }, settings.custom_variables);
            const ok = await sendWhatsAppText(settings.uazapi_url, settings.uazapi_token, appt.client_whatsapp, msg);
            if (ok) {
              await dbService.markReminderSent(appt.id, '5days');
              dbService.setBotCooldown(settings.professional_id, appt.client_whatsapp, 3).catch(() => {});
              dbService.appendAutomatedMessage(settings.professional_id, appt.client_whatsapp, msg).catch(() => {});
              sent++;
            }
          }
        }
      }

      // ── Automação 3: Lembrete no dia ─────────────────────────────────────
      if (settings.automation_day_of_enabled && settings.automation_day_of_message) {
        const [rh, rm] = (settings.automation_day_of_time || '08:00').split(':').map(Number);
        if (currentHour > rh || (currentHour === rh && currentMin >= rm)) {
          const eligible = activeAppts.filter(a => {
            if (a.date !== todayISO || a.automation_day_of_sent_at) return false;
            // Se a cliente agendou pro MESMO dia (hoje), o lembrete do dia é redundante
            // — ela acabou de receber (ou vai receber) a confirmação.
            const createdBR = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date(a.created_at));
            if (createdBR >= todayISO) return false;
            return true;
          });
          for (const appt of eligible) {
            const msg = fillTemplate(settings.automation_day_of_message, {
              nome: appt.client_name.split(' ')[0],
              servico: formatServiceNames(apptServices(appt)) || appt.service?.name || '',
              data: formatDateBR(appt.date),
              horario: appt.start_time.substring(0, 5),
              profissional: professional?.name || '',
              preco: formatPriceBRL(apptPrice(appt)),
              forma_pagamento: appt.payment_method || '',
            local: apptPlace(appt),
            }, settings.custom_variables);
            const ok = await sendWhatsAppText(settings.uazapi_url, settings.uazapi_token, appt.client_whatsapp, msg);
            if (ok) {
              await dbService.markReminderSent(appt.id, 'day_of');
              dbService.setBotCooldown(settings.professional_id, appt.client_whatsapp, 3).catch(() => {});
              dbService.appendAutomatedMessage(settings.professional_id, appt.client_whatsapp, msg).catch(() => {});
              sent++;
            }
          }
        }
      }

      // ── Automação 5: Follow-up de cliente sem retorno há N dias ───────────
      // Para cada cliente cujo ÚLTIMO atendimento foi há >= N dias (padrão 30) e
      // que NÃO tem horário futuro marcado, envia uma mensagem de reengajamento.
      // Janela de captura (N..N+30 dias) evita disparo em massa para clientes que
      // sumiram há muito tempo ao ativar a automação. Dedupe por followup_sent_at.
      if (settings.automation_followup_enabled && settings.automation_followup_message) {
        const [fh, fm] = (settings.automation_followup_time || '10:00').split(':').map(Number);
        if (currentHour > fh || (currentHour === fh && currentMin >= fm)) {
          const thresholdDays = settings.automation_followup_days || 30;
          const clients = await dbService.getClientsByProfessional(settings.professional_id);

          // Mapa por telefone: último atendimento passado + se tem horário futuro.
          const byPhone = new Map<string, { lastPast: string | null; hasUpcoming: boolean; lastPastAppt: typeof allNonCancelled[number] | null }>();
          for (const a of allNonCancelled) {
            const entry = byPhone.get(a.client_whatsapp) || { lastPast: null, hasUpcoming: false, lastPastAppt: null };
            if (a.date < todayISO) {
              if (!entry.lastPast || a.date > entry.lastPast) { entry.lastPast = a.date; entry.lastPastAppt = a; }
            } else {
              entry.hasUpcoming = true; // hoje ou futuro
            }
            byPhone.set(a.client_whatsapp, entry);
          }

          for (const client of clients) {
            const entry = byPhone.get(client.whatsapp);
            if (!entry || !entry.lastPast || entry.hasUpcoming) continue;
            const daysSince = Math.floor((Date.parse(`${todayISO}T00:00:00`) - Date.parse(`${entry.lastPast}T00:00:00`)) / 86400000);
            if (daysSince < thresholdDays || daysSince > thresholdDays + 30) continue;
            // Já enviou follow-up depois do último atendimento? (zera quando ela volta a agendar)
            if (client.followup_sent_at && Date.parse(client.followup_sent_at) >= Date.parse(`${entry.lastPast}T00:00:00`)) continue;

            const msg = fillTemplate(settings.automation_followup_message, {
              nome: (client.name || '').split(' ')[0],
              servico: (entry.lastPastAppt && formatServiceNames(apptServices(entry.lastPastAppt))) || entry.lastPastAppt?.service?.name || 'atendimento',
              profissional: professional?.name || '',
            }, settings.custom_variables);
            const ok = await sendWhatsAppText(settings.uazapi_url, settings.uazapi_token, client.whatsapp, msg);
            if (ok) {
              await dbService.markFollowupSent(settings.professional_id, client.whatsapp);
              dbService.setBotCooldown(settings.professional_id, client.whatsapp, 3).catch(() => {});
              dbService.appendAutomatedMessage(settings.professional_id, client.whatsapp, msg).catch(() => {});
              sent++;
            }
          }
        }
      }
    } catch (e) {
      console.error('[cron/reminders] erro pid:', settings.professional_id, e);
      errors++;
    }
  }

  // Monitor de saúde do bot (auto-cura do webhook + alerta push), aproveitando a
  // cadência já existente deste cron. Best-effort: nunca interrompe os lembretes.
  let health: unknown = null;
  try {
    health = await runWhatsAppHealthCheck();
  } catch (e) {
    console.error('[cron/reminders] health-check falhou:', e);
  }

  console.log(`[cron/reminders] enviados: ${sent}, erros: ${errors}`);
  // Robô de anúncios: avança quem já enviou a estruturação (acesso pode ter
  // chegado agora). Falha aqui nunca derruba os lembretes.
  const robo = await rodarRobo(20_000).catch((e) => {
    console.error('[cron/reminders] robô da Meta falhou:', e);
    return { vistas: 0, no_ar: 0 };
  });

  return NextResponse.json({ ok: true, sent, errors, digests: digests.sent, health, robo });
}
