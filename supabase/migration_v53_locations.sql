-- =============================================================================
-- v53 · Vários locais de atendimento
-- -----------------------------------------------------------------------------
-- Pedido de dez/2026: um cliente atende em duas cidades (Laranjal Paulista e
-- Cerquilho) e queria uma conta só. É o caso de muita gente: a massagista que
-- passa por várias clínicas, a manicure com um dia fixo em outro salão.
--
-- Modelo: a profissional cadastra os LOCAIS e diz em qual deles atende cada dia
-- da semana (e cada dia extra). Um dia = um local. O agendamento guarda o local
-- em que foi marcado, para não mudar de cidade sozinho se ela trocar a semana
-- depois.
--
-- Conta sem nenhuma linha em professional_locations = um lugar só, exatamente
-- como sempre foi (vale o endereço do cadastro).
--
-- Sem esta migração nada quebra: a tela de locais avisa que o recurso ainda
-- não foi ativado e o resto segue como antes. Rode UMA vez no SQL Editor do
-- Supabase. Idempotente.
-- =============================================================================

create table if not exists public.professional_locations (
  id              uuid primary key default gen_random_uuid(),
  professional_id uuid not null references public.professionals(id) on delete cascade,
  name            text not null,              -- como a cliente reconhece: "Cerquilho", "Clínica Bem Viver"
  address         text,                       -- rua, número, sala
  city            text,
  state           text,
  note            text,                       -- "Sala 3, 2º andar", "Estacionamento na rua de trás"
  position        integer not null default 0, -- 0 = principal
  is_active       boolean not null default true,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create index if not exists professional_locations_prof_idx
  on public.professional_locations (professional_id, position);

-- Em que local ela atende naquele dia. NULL = o local principal (ou o endereço
-- do cadastro, para quem atende num lugar só). Apagar um local devolve os dias
-- dele ao principal, em vez de apagar o horário.
alter table public.availability_rules
  add column if not exists location_id uuid references public.professional_locations(id) on delete set null;
alter table public.availability_extra_days
  add column if not exists location_id uuid references public.professional_locations(id) on delete set null;

-- Onde o atendimento foi marcado (foto do momento).
alter table public.appointments
  add column if not exists location_id uuid references public.professional_locations(id) on delete set null;

-- RLS ligada e sem policy: só o service-role (servidor) lê e escreve. O
-- isolamento por profissional é feito nas server actions.
alter table public.professional_locations enable row level security;

-- O PostgREST só enxerga tabela e colunas novas depois de recarregar o esquema.
notify pgrst, 'reload schema';

-- Conferência depois de rodar:
--   select count(*) from public.professional_locations;
--   select column_name from information_schema.columns
--    where table_name in ('availability_rules','availability_extra_days','appointments')
--      and column_name = 'location_id';
