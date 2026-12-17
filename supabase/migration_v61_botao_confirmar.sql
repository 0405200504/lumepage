-- =========================================================
-- v61 — Botão "Confirmar presença" no lembrete do WhatsApp
-- ---------------------------------------------------------
-- Opcional, dentro da recepção (settings.reception_enabled, v58), e desligado
-- por padrão: nenhuma conta passa a mandar botão sem escolher.
--
-- Ligado, o lembrete AUTOMÁTICO de 1 dia antes sai com um botão na própria
-- conversa. O toque volta pelo webhook e marca "Cliente confirmou"
-- (appointments.client_confirmed_at, que já existe). O link de confirmação
-- continua na mensagem, para o celular em que o botão não aparecer.
--
-- Sem tabela nova e sem mexer no texto, no horário nem nas chaves das
-- mensagens automáticas de ninguém.
-- =========================================================

alter table public.settings
  add column if not exists reception_button boolean not null default false;

notify pgrst, 'reload schema';
