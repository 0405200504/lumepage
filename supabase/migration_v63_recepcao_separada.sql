-- ============================================================================
-- v63 — Recepção separada do pedido de confirmação + acesso só da recepção
-- ----------------------------------------------------------------------------
-- Até aqui UMA chave (settings.reception_enabled) ligava duas coisas:
--   1. pedir a confirmação de presença no lembrete (link ou botões);
--   2. o botão "Chegou" no painel.
--
-- Elas passam a ser escolhidas em lugares diferentes:
--   · settings.reception_enabled (a de sempre) continua sendo o PEDIDO de
--     confirmação no lembrete, com reception_button e reception_reschedule.
--     Agora ele é ajustado em Mensagens automáticas, dentro do lembrete do dia
--     anterior. Nenhuma leitura dessas três chaves nos envios muda.
--   · settings.reception_arrival (nova) liga o botão "Chegou" — em
--     Configurações.
--
-- settings.reception_access + settings.reception_access_version: o link da
-- tela da recepção (/recepcao/<token>), que mostra só a agenda do dia, sem
-- valores nem o resto da conta. O token é assinado no servidor com a versão:
-- "Trocar o link" soma 1 e o link antigo para de valer na hora. Nada secreto
-- fica gravado aqui.
--
-- Nenhuma conta muda de comportamento com esta migração: quem JÁ usava a
-- recepção continua com o "Chegou" (reception_arrival = true) e com o
-- lembrete exatamente como estava. O acesso da recepção nasce desligado para
-- todo mundo.
--
-- Pode rodar mais de uma vez: a segunda rodada não mexe em nada.
-- ============================================================================

do $$
begin
  if not exists (
    select 1 from information_schema.columns
     where table_schema = 'public' and table_name = 'settings' and column_name = 'reception_arrival'
  ) then
    alter table public.settings add column reception_arrival boolean not null default false;
    update public.settings set reception_arrival = true where reception_enabled is true;
  end if;
end $$;

alter table public.settings add column if not exists reception_access boolean not null default false;
alter table public.settings add column if not exists reception_access_version integer not null default 1;

notify pgrst, 'reload schema';
