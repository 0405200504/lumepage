-- v56 — Teste grátis de 30 dias (decisão de 10/12/2026).
-- O prazo do teste de conta nova vem só deste DEFAULT; o e-mail de boas-vindas
-- (app/actions/professional.ts) repete a mesma conta. Contas que já estão em
-- teste mantêm o prazo que receberam.
ALTER TABLE professionals
  ALTER COLUMN trial_ends_at SET DEFAULT (CURRENT_TIMESTAMP + interval '30 days');
