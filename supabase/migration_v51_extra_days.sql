-- =============================================================================
-- v51 · Dia extra na agenda
-- -----------------------------------------------------------------------------
-- A aba Disponibilidade só conhecia a SEMANA: ligar a quarta-feira abria todas
-- as quartas. Quem atende num dia fixo e, de vez em quando, abre a agenda em
-- outra data (o movimento está fraco na outra unidade, sobrou uma quarta) não
-- tinha como liberar só aquela data.
--
-- Cada linha desta tabela abre UMA data, com horário próprio. Naquele dia ela
-- vale no lugar do horário da semana — tanto para abrir um dia que costuma
-- ficar fechado quanto para atender num horário diferente do habitual.
-- Bloqueio de dia inteiro (aba Bloqueios) continua fechando a data.
--
-- Sem esta migração nada quebra: a agenda segue só com o horário da semana e
-- o botão "Abrir um dia extra" avisa que o recurso ainda não foi ativado.
-- Rode UMA vez no SQL Editor do Supabase. Idempotente.
-- =============================================================================

create table if not exists public.availability_extra_days (
  id                    uuid primary key default gen_random_uuid(),
  professional_id       uuid not null references public.professionals(id) on delete cascade,
  date                  date not null,
  start_time            time not null,
  end_time              time not null,
  break_start           time,
  break_end             time,
  slot_interval_minutes integer not null default 30,
  buffer_minutes        integer not null default 15,
  created_at            timestamptz not null default now(),
  unique (professional_id, date)
);

-- RLS ligada e sem policy: só o service-role (servidor) lê e escreve. O
-- isolamento por profissional é feito nas server actions.
alter table public.availability_extra_days enable row level security;

-- O PostgREST só enxerga tabela nova depois de recarregar o esquema.
notify pgrst, 'reload schema';

-- Conferência depois de rodar:
--   select count(*) from public.availability_extra_days;
