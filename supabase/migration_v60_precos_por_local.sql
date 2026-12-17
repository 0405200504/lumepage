-- =============================================================================
-- v60 · Preço por local (quem atende em mais de um lugar)
-- -----------------------------------------------------------------------------
-- Quem atende em dois ou mais lugares às vezes cobra diferente em cada um (pelo
-- público, pela região, pelo aluguel da sala). Até aqui o serviço tinha UM
-- preço. Agora ele pode ter um preço próprio em cada local:
--
--   services.location_prices → mapa { "<id do local>": centavos }.
--       NULL ou sem a chave do local = vale o preço padrão (price_cents).
--
-- O preço padrão continua sendo a tabela dela: quem não preenche nada segue
-- exatamente como está. O preço de um atendimento é o do local em que ele foi
-- marcado (appointments.location_id, da v53); atendimento sem local gravado
-- (marcado antes de ela ter vários locais) usa o preço padrão.
--
-- Fica junto do serviço (e não numa tabela à parte) de propósito: todo lugar
-- que já carrega o serviço passa a enxergar os preços por local sem leitura
-- nova, e o agendamento público, o painel e as mensagens decidem igual.
--
-- Sem esta migração nada quebra: todo mundo usa o preço padrão e a tela avisa
-- ao tentar salvar um preço por local. Rode UMA vez no SQL Editor do Supabase.
-- Idempotente.
-- =============================================================================

alter table public.services
  add column if not exists location_prices jsonb;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'services_location_prices_check') then
    alter table public.services add constraint services_location_prices_check
      check (location_prices is null or jsonb_typeof(location_prices) = 'object');
  end if;
end $$;

-- O PostgREST só enxerga coluna nova depois de recarregar o esquema.
notify pgrst, 'reload schema';

-- Conferência depois de rodar:
--   select column_name, data_type from information_schema.columns
--    where table_schema = 'public' and table_name = 'services' and column_name = 'location_prices';
--   select count(*) from public.services where location_prices is not null;  -- 0 logo depois de rodar
