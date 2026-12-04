-- =============================================================================
-- v50 · Letra da tela de agendamento
-- -----------------------------------------------------------------------------
-- A profissional passa a escolher a dupla de letras (título + texto) da tela
-- pública de agendamento, do popup da Minha Página e do widget. O valor é o id
-- de uma dupla de lib/booking/fonts.ts; NULL = a dupla padrão do Lume.
--
-- Sem esta migração nada quebra: a escolha só não é gravada (o salvamento dos
-- outros ajustes segue normal) e a tela usa a dupla padrão.
-- =============================================================================

ALTER TABLE public.settings
  ADD COLUMN IF NOT EXISTS booking_font TEXT;
