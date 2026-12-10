-- =============================================================================
-- v55 · Repasse ao espaço (a parte que fica com o lugar onde ela atende)
-- -----------------------------------------------------------------------------
-- Pedido de dez/2026: muita profissional atende no espaço de outra pessoa e
-- deixa uma porcentagem do que fatura ali (ex.: 30% para o espaço, 70% para
-- ela). O financeiro passa a descontar esse repasse de cada atendimento.
--
-- Quem atende em VÁRIOS locais informa o repasse de cada um (pode ser 30% num
-- e 0% no próprio estúdio). Quem atende num lugar só não tem linha em
-- professional_locations, então o percentual fica em settings.
--
-- Sem esta migração nada quebra: o repasse apenas não fica salvo. Rode UMA vez
-- no SQL Editor do Supabase. Idempotente.
-- =============================================================================

alter table public.professional_locations
  add column if not exists repasse_percent numeric(5,2);

alter table public.settings
  add column if not exists repasse_percent numeric(5,2);

notify pgrst, 'reload schema';

-- =============================================================================
-- Salão com equipe (dez/2026)
-- -----------------------------------------------------------------------------
-- A v6 criou só o esqueleto (salons com nome; professionals.salon_id;
-- profiles.salon_id + is_salon_manager). Aqui entra o resto:
--   · página pública do salão (/salao/<slug>) e cidade;
--   · comissão: quanto de cada atendimento da profissional fica com o salão,
--     definido pela dona (professionals.salon_share_percent);
--   · convite: a dona chama quem JÁ usa a Lume, e a profissional aceita no
--     painel dela (o salão passa a ver agenda, clientes e financeiro dela).
-- =============================================================================

alter table public.salons add column if not exists slug text;
alter table public.salons add column if not exists city text;
alter table public.salons add column if not exists updated_at timestamptz default now();
create unique index if not exists salons_slug_key on public.salons (slug) where slug is not null;

alter table public.professionals add column if not exists salon_share_percent numeric(5,2);

create table if not exists public.salon_invites (
  id uuid primary key default gen_random_uuid(),
  salon_id uuid not null references public.salons(id) on delete cascade,
  professional_id uuid not null references public.professionals(id) on delete cascade,
  share_percent numeric(5,2),
  invited_by_name text,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'cancelled')),
  created_at timestamptz not null default now(),
  responded_at timestamptz
);
create unique index if not exists salon_invites_one_pending
  on public.salon_invites (salon_id, professional_id) where status = 'pending';
create index if not exists salon_invites_professional on public.salon_invites (professional_id) where status = 'pending';

-- Tabela nova = RLS ligado e nenhuma policy (o app usa a service role).
alter table public.salon_invites enable row level security;

notify pgrst, 'reload schema';
