import { after } from 'next/server';
import { NextRequest, NextResponse } from 'next/server';
import { dbService } from '@/lib/supabase/db';
import { rateLimit } from '@/lib/rate-limit';
import { recordInboxEvent, type InboxWebhookBody } from '@/lib/whatsapp/inbox-ingest';
import { handlePresenceButton } from '@/lib/appointments/presence-button';
import { bookingPageUrl } from '@/lib/appointments/presence-token';

/**
 * Webhook da uazapi: guarda no nosso banco tudo o que passa pelo WhatsApp da
 * profissional (mensagens, recibos, histórico), que é o que alimenta a aba
 * WhatsApp do painel. A uazapi apaga tudo em 7 dias.
 *
 * A Lume NÃO responde clientes com IA: o robô de atendimento saiu do produto em
 * 10/12/2026. Confirmações e lembretes são as mensagens automáticas, que saem
 * pelo cron (/api/cron/reminders) e não passam por aqui.
 *
 * A única coisa que este webhook faz além de guardar: quando o cliente toca no
 * botão "Confirmar presença" do lembrete (recepção com botão, opcional), marca
 * o horário como confirmado pelo cliente. Texto digitado não confirma nada.
 */

export const maxDuration = 60;

// Formato real desta instância (fork uazapiGO) — difere da doc genérica:
// não tem `event`/`data`, e sim `EventType`/`message`, com o texto em
// `message.text` (não `message.body`) e o telefone em `message.chatid`
// (não `message.from`). Confirmado inspecionando o payload bruto recebido.
interface UazapiMessagePayload extends InboxWebhookBody {
  EventType?: string;
  instanceName?: string;
  message?: {
    id?: string;
    messageid?: string;
    chatid?: string;
    fromMe?: boolean;
    isGroup?: boolean;
    text?: string;
    type?: string;
    messageType?: string;
    senderName?: string;
    messageTimestamp?: number;
    [key: string]: unknown;
  };
}

export async function POST(req: NextRequest) {
  const pid = req.nextUrl.searchParams.get('pid');
  // A uazapi (addUrlEvents/addUrlTypesMessages) ANEXA o tipo do evento ao final da
  // URL, ex.: "…&secret=<uuid>/messages/text". Como `secret` é o último parâmetro,
  // o sufixo "/messages/text" gruda no valor e quebra a comparação com o secret do
  // banco — rejeitando TODAS as mensagens. O secret é um UUID (sem "/"), então
  // recuperamos o valor limpo cortando a partir da primeira barra.
  const secret = req.nextUrl.searchParams.get('secret')?.split('/')[0] || null;

  console.log('[WhatsApp Webhook] recebido — pid:', pid);

  if (!pid) {
    console.warn('[WhatsApp Webhook] pid ausente na URL');
    return NextResponse.json({ ok: true });
  }

  // Sem secret na URL não há como autenticar a chamada — rejeita sem tocar no banco.
  // (Antes, a ausência de secret ainda processava a mensagem e gravava no banco,
  // permitindo a qualquer um queimar OpenAI/uazapi e inflar linhas só com o pid.)
  if (!secret) {
    console.warn('[WhatsApp Webhook] secret ausente na URL — recusado');
    return NextResponse.json({ ok: true });
  }

  // Rate limit por instância (pid): teto de chamadas processadas por minuto. O
  // secret ainda é validado dentro de processMessage; isto é uma barreira
  // adicional barata contra enxurrada de webhooks.
  const rl = await rateLimit(`wh:${pid}`, 240, 60 * 1000);
  if (!rl.ok) {
    console.warn('[WhatsApp Webhook] rate limit atingido para pid', pid);
    return NextResponse.json({ ok: true });
  }

  let body: UazapiMessagePayload;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: true });
  }

  console.log('[WhatsApp Webhook] evento:', body.EventType, '| tipo:', body.message?.type, '| fromMe:', body.message?.fromMe, '| de:', body.message?.chatid);

  // O registro de diagnóstico (_debug_last_call) só é gravado DEPOIS de validar o
  // secret, dentro de processMessage — evita escrita não autenticada no banco.

  // after() responde à uazapi IMEDIATAMENTE (< 200ms) e continua o processamento
  // em background — elimina qualquer risco de timeout da uazapi.
  after(async () => {
    await processMessage(pid, secret, body);
  });

  return NextResponse.json({ ok: true });
}

async function processMessage(professionalId: string, secret: string | null, body: UazapiMessagePayload) {
  try {
    const waSettings = await dbService.getWhatsAppSettings(professionalId);
    if (!waSettings) { console.warn('[Webhook] sem configurações no banco'); return; }
    // Fail-closed, para TODO evento: exige webhook_secret configurado E igual ao
    // recebido. Sem secret configurado, ninguém grava nada desta conta.
    if (!waSettings.webhook_secret || waSettings.webhook_secret !== secret) { console.warn('[Webhook] secret inválido ou não configurado'); return; }

    // Caixa de entrada: mensagens recebidas e enviadas (de qualquer tipo),
    // recibos de leitura e lotes de histórico.
    const inbox = await recordInboxEvent(professionalId, waSettings, body);
    if (inbox === 'done' || !body.message) return;

    // Toque num botão do lembrete ("Confirmar presença" ou "Reagendar"). Mensagem comum passa direto.
    const todayISO = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
    const pressed = await handlePresenceButton({
      professionalId, settings: waSettings, message: body.message, todayISO,
      // Só é lido quando o toque é em "Reagendar": a conta deixa? e qual é a agenda dela?
      reschedule: async () => {
        const [settings, professional] = await Promise.all([
          dbService.getSettingsByProfessional(professionalId),
          dbService.getProfessionalById(professionalId),
        ]);
        return {
          on: !!settings?.reception_enabled && settings.reception_reschedule !== false,
          bookingUrl: bookingPageUrl(professional?.slug),
        };
      },
    }).catch((e) => { console.warn('[Webhook] botão do lembrete falhou:', e instanceof Error ? e.message : e); return null; });
    if (pressed && pressed.outcome !== 'none') console.log('[Webhook] botão do lembrete:', pressed.outcome);

    // Diagnóstico do suporte ("o webhook está chegando?"): registra a última
    // mensagem DEPOIS de validar o secret (escrita autenticada).
    await dbService.upsertWhatsAppConversation(professionalId, '_debug_last_call', [
      { role: 'user' as const, content: JSON.stringify({ EventType: body.EventType, fromMe: body.message?.fromMe, isGroup: body.message?.isGroup, type: body.message?.type, chatid: body.message?.chatid }), at: Date.now() }
    ]).catch(() => {});
  } catch (e) {
    console.error('[Webhook] erro ao processar', e);
  }
}
