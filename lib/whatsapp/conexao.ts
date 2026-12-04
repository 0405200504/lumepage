/**
 * Conectar, conferir e desligar o WhatsApp de uma conta (instância uazapi).
 *
 * Quem chama já decidiu de quem é a conta: a aba WhatsApp da profissional
 * (sessão dela) ou o admin, para o número da Lume na conta interna das calls.
 * Só roda no servidor.
 */

import { dbService } from '@/lib/supabase/db';
import {
  configureUazapiWebhook, checkUazapiStatus, getUazapiQRCode,
  createUazapiInstance, uazapiAdminConfigured, disconnectUazapiInstance,
  isUazapiAdminServer, locateUazapiInstance,
  type UazapiStatus, type UazapiStatusResult,
} from '@/lib/uazapi';
import type { WhatsAppSettings } from '@/types/database';

export type ResultadoConexao =
  | {
      success: true; qrcode: string | null; paircode: string | null; alreadyConnected: boolean; criada: boolean;
      /** Conexão em andamento sem código: a sessão guardada está voltando sozinha ou o QR ainda não ficou pronto. */
      pending: boolean;
    }
  | { success: false; error: string; limitReached?: boolean; debug?: string };

/**
 * Um passo só: garante a instância da conta no servidor uazapi, registra o
 * webhook e devolve o QR Code para ler no celular.
 *
 * Se o servidor tem admintoken (UAZAPI_SERVER_URL + UAZAPI_ADMIN_TOKEN), a
 * instância é criada na hora — ninguém vê URL nem token. Sem admintoken, cai
 * no fluxo antigo: alguém precisa ter salvo as credenciais.
 *
 * `renovar`: a tela já tem um código e só quer o próximo — pula o webhook, que
 * já foi registrado na primeira chamada.
 *
 * `phone` (só dígitos, com DDI): pede o código de pareamento em vez do QR — é
 * como conecta quem só tem o celular na mão.
 */
export async function conectarWhatsApp(professionalId: string, opts: { renovar?: boolean; phone?: string } = {}): Promise<ResultadoConexao> {
  let waSettings = await dbService.getWhatsAppSettings(professionalId).catch(() => null);
  let criada = false;

  // 1. Sem credenciais? Cria a instância desta conta no servidor.
  if (!waSettings?.uazapi_url || !waSettings?.uazapi_token) {
    if (!uazapiAdminConfigured()) {
      return { success: false, error: 'Configure e salve a URL e o token da uazapi primeiro.' };
    }
    const nova = await criarInstancia(professionalId);
    if (!nova.ok) return { success: false, error: nova.error, limitReached: nova.limitReached };
    waSettings = nova.settings;
    criada = true;
  }

  // 2. Webhook: best-effort, não impede a conexão se falhar.
  if (!opts.renovar) await registrarWebhook(professionalId, waSettings).catch(() => null);

  // 3. QR Code para ler no celular — ou, se a sessão estava só pausada no
  //    servidor (hibernada), a reconexão sem código nenhum.
  let result = await getUazapiQRCode(waSettings.uazapi_url, waSettings.uazapi_token, opts.phone);

  // O servidor não conhece mais o token gravado (alguém apagou a instância no
  // painel da uazapi, por exemplo). Sem isto a conta ficava presa num erro
  // para sempre. A lista do servidor diz se sumiu mesmo: só então nasce outra.
  if (!result.success && result.instanceMissing && isUazapiAdminServer(waSettings.uazapi_url)) {
    const onde = await locateUazapiInstance(waSettings.uazapi_token, professionalId);
    if (onde.state === 'moved') {
      waSettings = await dbService.upsertWhatsAppSettings(professionalId, { uazapi_token: onde.token });
      console.log('[conectarWhatsApp] token da instância atualizado:', professionalId);
    } else if (onde.state === 'gone') {
      const nova = await criarInstancia(professionalId);
      if (!nova.ok) return { success: false, error: nova.error, limitReached: nova.limitReached };
      waSettings = nova.settings;
      criada = true;
    }
    if (onde.state === 'moved' || onde.state === 'gone') {
      await registrarWebhook(professionalId, waSettings).catch(() => null);
      result = await getUazapiQRCode(waSettings.uazapi_url, waSettings.uazapi_token, opts.phone);
    }
  }

  if (!result.success) {
    if (result.limitReached) console.error('[conectarWhatsApp] servidor uazapi sem vaga:', result.debug ?? '');
    return {
      success: false,
      error: result.error ?? 'Não foi possível gerar o QR Code.',
      limitReached: result.limitReached ?? false,
      debug: result.debug,
    };
  }

  return {
    success: true,
    qrcode: result.qrcode ?? null,
    paircode: result.paircode ?? null,
    alreadyConnected: result.alreadyConnected ?? false,
    pending: result.pending ?? false,
    criada,
  };
}

/** Cria a instância desta conta no servidor uazapi e grava as credenciais dela. */
async function criarInstancia(professionalId: string): Promise<
  | { ok: true; settings: WhatsAppSettings }
  | { ok: false; error: string; limitReached: boolean }
> {
  const professional = await dbService.getProfessionalById(professionalId).catch(() => null);
  // Nome único no servidor: slug ajuda a reconhecer no painel da uazapi, e o
  // sufixo evita colisão com uma instância antiga de mesmo nome.
  const base = (professional?.slug || professional?.brand_name || 'lume')
    .toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24) || 'lume';
  const instanceName = `${base}-${professionalId.slice(0, 8)}`;

  const created = await createUazapiInstance(instanceName, {
    adminField01: professionalId,
    adminField02: professional?.email || '',
  });
  if (!created.success) {
    console.error('[conectarWhatsApp] falha ao criar instância:', created.error, created.debug ?? '');
    return { ok: false, error: created.error ?? 'Não foi possível preparar o WhatsApp.', limitReached: created.limitReached ?? false };
  }

  const settings = await dbService.upsertWhatsAppSettings(professionalId, {
    uazapi_url: created.url,
    uazapi_token: created.token,
  });
  console.log('[conectarWhatsApp] instância criada:', instanceName);
  return { ok: true, settings };
}

/** Aponta o webhook da instância para o Lume (mensagens recebidas, status). */
export async function registrarWebhook(
  professionalId: string,
  waSettings?: { uazapi_url: string; uazapi_token: string; webhook_secret?: string | null } | null,
): Promise<boolean> {
  const s = waSettings ?? await dbService.getWhatsAppSettings(professionalId).catch(() => null);
  const appUrl = process.env.NEXT_PUBLIC_APP_URL;
  if (!s?.uazapi_url || !s.uazapi_token || !s.webhook_secret || !appUrl || appUrl.includes('SEU_APP')) return false;
  const webhookUrl = `${appUrl}/api/whatsapp/webhook?pid=${professionalId}&secret=${s.webhook_secret}`;
  const r = await configureUazapiWebhook(s.uazapi_url, s.uazapi_token, webhookUrl);
  return r.success;
}

/**
 * Desliga o número conectado sem apagar a instância ("trocar número"). A tela
 * vê o status cair e mostra o QR Code novo.
 */
export async function desconectarWhatsApp(professionalId: string): Promise<{ success: true } | { success: false; error: string }> {
  const waSettings = await dbService.getWhatsAppSettings(professionalId).catch(() => null);
  if (!waSettings?.uazapi_url || !waSettings?.uazapi_token) return { success: false, error: 'Nenhum número conectado.' };
  const ok = await disconnectUazapiInstance(waSettings.uazapi_url, waSettings.uazapi_token);
  return ok ? { success: true } : { success: false, error: 'Não foi possível desconectar agora. Tente de novo.' };
}

export type StatusWhatsApp = UazapiStatus | 'not_configured';

export interface SituacaoWhatsApp {
  status: StatusWhatsApp;
  /** Código atual quando há uma conexão esperando a leitura — a tela troca o QR por ele. */
  qrcode: string | null;
  paircode: string | null;
}

/** Estado da conexão e, se houver uma em andamento, o código para ler agora. */
export async function situacaoWhatsApp(professionalId: string): Promise<SituacaoWhatsApp> {
  const waSettings = await dbService.getWhatsAppSettings(professionalId).catch(() => null);
  if (!waSettings?.uazapi_url || !waSettings?.uazapi_token) return { status: 'not_configured', qrcode: null, paircode: null };
  const result: UazapiStatusResult = await checkUazapiStatus(waSettings.uazapi_url, waSettings.uazapi_token)
    .catch(() => ({ status: 'error' as const }));
  return { status: result.status, qrcode: result.qrcode ?? null, paircode: result.paircode ?? null };
}

export async function statusWhatsApp(professionalId: string): Promise<StatusWhatsApp> {
  return (await situacaoWhatsApp(professionalId)).status;
}
