-- =============================================================================
-- v57 · Produto na comanda (venda de produto ligada ao atendimento)
-- -----------------------------------------------------------------------------
-- Ao finalizar um atendimento, a profissional agora responde "vai levar algum
-- produto?" e fecha tudo junto: serviço e produtos com a mesma forma de
-- pagamento. Cada produto continua sendo uma linha de product_sales (entra no
-- faturamento e baixa o estoque como sempre); a novidade é saber de QUAL
-- atendimento ele saiu:
--
--   product_sales.appointment_id → o atendimento em que o produto foi vendido.
--                                  NULL = venda avulsa (aba Produtos), como
--                                  todas as que existem até aqui.
--
-- Com o vínculo, a lista de Agendamentos mostra o que a cliente levou, o
-- "Desfazer" da finalização devolve os produtos ao estoque e trocar a forma de
-- pagamento do atendimento troca a dos produtos da mesma comanda.
--
-- Apagar o agendamento de vez NÃO apaga a venda: o produto saiu do estoque e o
-- dinheiro entrou; a linha fica, só sem o vínculo (ON DELETE SET NULL).
--
-- Sem esta migração nada quebra: a comanda grava os produtos do mesmo jeito,
-- só sem o vínculo (viram vendas avulsas na data do atendimento).
-- Rode UMA vez no SQL Editor do Supabase. Idempotente.
-- =============================================================================

alter table public.product_sales
  add column if not exists appointment_id uuid references public.appointments(id) on delete set null;

-- Só as vendas de comanda entram no índice: as avulsas (NULL) são a maioria.
create index if not exists product_sales_appointment_idx
  on public.product_sales (appointment_id)
  where appointment_id is not null;

-- O PostgREST só enxerga coluna nova depois de recarregar o esquema.
notify pgrst, 'reload schema';

-- Conferência depois de rodar:
--   select column_name from information_schema.columns
--    where table_schema = 'public' and table_name = 'product_sales' and column_name = 'appointment_id';
