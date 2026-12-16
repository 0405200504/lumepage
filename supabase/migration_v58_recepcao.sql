-- =========================================================
-- v58 — Recepção: confirmação do cliente e aviso de chegada
-- ---------------------------------------------------------
-- Opcional por conta (settings.reception_enabled, desligado por padrão).
--
-- O status do agendamento NÃO ganha valores novos: "cliente confirmou" e
-- "chegou" são marcas por cima de um horário confirmado. Assim o
-- faturamento, os lembretes e os relatórios, que olham `status`, seguem
-- exatamente como estão.
--
--   client_confirmed_at  o cliente confirmou a presença (pelo link do
--                        lembrete ou marcado à mão no painel)
--   arrived_at           o cliente chegou e está aguardando
--
-- Sem tabela nova: as colunas herdam as regras de acesso que já existem.
-- =========================================================

alter table public.appointments
  add column if not exists client_confirmed_at timestamptz,
  add column if not exists arrived_at timestamptz;

alter table public.settings
  add column if not exists reception_enabled boolean not null default false;

notify pgrst, 'reload schema';
