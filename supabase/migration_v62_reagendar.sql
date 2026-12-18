-- ============================================================================
-- v62 — Recepção: o cliente pode REAGENDAR pelo lembrete
-- ----------------------------------------------------------------------------
-- settings.reception_reschedule: com a recepção ligada, o lembrete (botão
-- "Reagendar" na conversa do WhatsApp e a página do link) deixa o cliente
-- liberar o próprio horário e receber o link da agenda para marcar outro.
--
-- Só vale com settings.reception_enabled = true. Quem liga a recepção daqui
-- para a frente já encontra a opção marcada (default true) e pode desmarcar.
--
-- Nenhuma conta muda de comportamento com esta migração: quem JÁ usava a
-- recepção antes de a opção existir fica com ela desligada (continua como
-- estava, com o "Preciso remarcar" que abre a conversa) até escolher ligar.
--
-- Pode rodar mais de uma vez: a segunda rodada não mexe em nada.
-- ============================================================================

do $$
begin
  if not exists (
    select 1 from information_schema.columns
     where table_schema = 'public' and table_name = 'settings' and column_name = 'reception_reschedule'
  ) then
    alter table public.settings add column reception_reschedule boolean not null default true;
    update public.settings set reception_reschedule = false where reception_enabled is true;
  end if;
end $$;

notify pgrst, 'reload schema';
