-- =============================================================================
-- v54 · Edição de contatos e taxas da maquininha
-- -----------------------------------------------------------------------------
-- Pedido de dez/2026 (sugestões de um cliente novo, valem para todas as contas):
--
-- 1. A profissional edita o contato: nome, WhatsApp, e-mail, aniversário e a
--    ÚLTIMA VISITA. A última visita informada à mão fica numa coluna própria,
--    porque `last_appointment_at` é reescrita a cada agendamento novo. Na tela
--    vale a data mais recente entre a informada e a que a agenda registra.
--
-- 2. Taxas da maquininha por forma de pagamento (débito, crédito à vista,
--    crédito parcelado e PIX), em %. O financeiro desconta a taxa de cada
--    entrada e mostra quanto sobrou.
--
-- Sem esta migração nada quebra: a última visita informada e as taxas apenas
-- não ficam salvas. Rode UMA vez no SQL Editor do Supabase. Idempotente.
-- =============================================================================

alter table public.clients
  add column if not exists manual_last_visit date;

-- Ex.: {"debito": 1.99, "credito": 3.49, "parcelado": 4.99, "pix": 0}
alter table public.settings
  add column if not exists payment_fees jsonb;

-- O PostgREST só enxerga colunas novas depois de recarregar o esquema.
notify pgrst, 'reload schema';
