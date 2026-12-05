-- =============================================================================
-- v52 · Produtos (venda de shampoo, pomada, creme, esmalte…)
-- -----------------------------------------------------------------------------
-- Muitas profissionais vendem produto além do serviço. Até aqui a única saída
-- era lançar a venda à mão em Contas, como "entrada", sem catálogo, sem saber
-- o que mais vende e sem entrar no faturamento do Início e de Vendas.
--
--   products       → o catálogo: nome, preço, custo e (opcional) estoque.
--   product_sales  → cada produto vendido: quantidade, preço cobrado, cliente,
--                    forma de pagamento e data. Entra no faturamento pela data.
--
-- A venda guarda o NOME e os VALORES do momento (product_name, unit_price_cents,
-- unit_cost_cents): mudar o preço ou apagar o produto depois não reescreve o
-- que já foi vendido.
--
-- Sem esta migração nada quebra: a aba Produtos abre vazia e avisa, ao salvar,
-- que o recurso ainda não foi ativado; o faturamento segue só com serviços.
-- Rode UMA vez no SQL Editor do Supabase. Idempotente.
-- =============================================================================

create table if not exists public.products (
  id              uuid primary key default gen_random_uuid(),
  professional_id uuid not null references public.professionals(id) on delete cascade,
  name            text not null,
  description     text,
  price_cents     integer not null default 0 check (price_cents >= 0),
  cost_cents      integer not null default 0 check (cost_cents >= 0),
  stock           integer,                       -- NULL = não controla estoque
  is_active       boolean not null default true,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create index if not exists products_professional_idx
  on public.products (professional_id, name);

create table if not exists public.product_sales (
  id               uuid primary key default gen_random_uuid(),
  professional_id  uuid not null references public.professionals(id) on delete cascade,
  product_id       uuid references public.products(id) on delete set null,
  product_name     text not null,                -- nome no momento da venda
  quantity         integer not null default 1 check (quantity > 0),
  unit_price_cents integer not null check (unit_price_cents >= 0),  -- preço cobrado por unidade
  unit_cost_cents  integer not null default 0 check (unit_cost_cents >= 0),
  client_id        uuid references public.clients(id) on delete set null,
  client_name      text,
  payment_method   text,
  date             date not null,                -- dia da venda (entra no faturamento por ele)
  notes            text,
  created_at       timestamptz not null default now()
);

create index if not exists product_sales_professional_date_idx
  on public.product_sales (professional_id, date desc);

-- RLS ligada e sem policy: só o service-role (servidor) lê e escreve. O
-- isolamento por profissional é feito nas server actions.
alter table public.products enable row level security;
alter table public.product_sales enable row level security;

-- O PostgREST só enxerga tabela nova depois de recarregar o esquema.
notify pgrst, 'reload schema';

-- Conferência depois de rodar:
--   select count(*) from public.products;
--   select count(*) from public.product_sales;
