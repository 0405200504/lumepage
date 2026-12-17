-- =============================================================================
-- v59 · Controle de estoque completo (compras, fornecedores, saídas e rendimento)
-- -----------------------------------------------------------------------------
-- Até aqui o produto só guardava UM número (products.stock), que descia a cada
-- venda. Faltava a história: quanto ela comprou, de quem, por quanto, quando
-- acabou e quanto aquela compra rendeu. Esta migração guarda a história:
--
--   product_suppliers    → os fornecedores dela (nome, WhatsApp, anotação).
--   product_stock_moves  → cada entrada e saída do estoque. `quantity` tem
--                          sinal: positivo entra, negativo sai.
--       initial   estoque que já existia quando o controle começou
--       purchase  compra (com custo por unidade e fornecedor)
--       sale      venda (ligada à linha de product_sales; some junto com ela)
--       use       usou no atendimento (material: gel, cera, algodão…)
--       loss      perda, quebra ou vencido
--       adjust    conferência: a contagem deu diferente do sistema
--
--   products.usage       → 'sale' (para vender, como todos até hoje) ou
--                          'supply' (material de uso: não aparece na venda).
--   products.min_stock   → a partir de quantas unidades o painel avisa que está
--                          acabando. Padrão 2, que era a regra fixa até aqui.
--   products.service_ids → material: em quais serviços ele é usado (NULL =
--                          todos). É o que permite dizer "rendeu 46
--                          atendimentos".
--
-- products.stock continua sendo o saldo: o código antigo segue funcionando sem
-- saber das tabelas novas. A diferença entre o saldo e a soma dos movimentos
-- (produto que já tinha estoque antes desta migração) aparece no painel como
-- "estoque que já existia"; não é preciso preencher nada para trás.
--
-- Sem esta migração nada quebra: a aba Estoque abre vazia e as escritas avisam
-- que o recurso ainda não foi ativado; vendas e comanda seguem como estão.
-- Rode UMA vez no SQL Editor do Supabase. Idempotente.
-- =============================================================================

alter table public.products
  add column if not exists usage text not null default 'sale',
  add column if not exists min_stock integer not null default 2,
  add column if not exists service_ids uuid[];

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'products_usage_check') then
    alter table public.products add constraint products_usage_check check (usage in ('sale', 'supply'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'products_min_stock_check') then
    alter table public.products add constraint products_min_stock_check check (min_stock >= 0);
  end if;
end $$;

create table if not exists public.product_suppliers (
  id              uuid primary key default gen_random_uuid(),
  professional_id uuid not null references public.professionals(id) on delete cascade,
  name            text not null,
  whatsapp        text,
  notes           text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create index if not exists product_suppliers_professional_idx
  on public.product_suppliers (professional_id, name);

create table if not exists public.product_stock_moves (
  id              uuid primary key default gen_random_uuid(),
  professional_id uuid not null references public.professionals(id) on delete cascade,
  -- Apagar o produto apaga a história dele (as vendas ficam em product_sales).
  product_id      uuid not null references public.products(id) on delete cascade,
  kind            text not null check (kind in ('initial', 'purchase', 'sale', 'use', 'loss', 'adjust')),
  quantity        integer not null check (quantity <> 0),          -- + entra, − sai
  unit_cost_cents integer check (unit_cost_cents is null or unit_cost_cents >= 0),
  supplier_id     uuid references public.product_suppliers(id) on delete set null,
  supplier_name   text,                                            -- nome no momento da compra
  -- Venda desfeita apaga a linha de product_sales e, com ela, a saída do estoque.
  sale_id         uuid references public.product_sales(id) on delete cascade,
  -- Compra lançada também em Contas: desfazer a compra apaga a saída de lá.
  transaction_id  uuid references public.transactions(id) on delete set null,
  date            date not null,
  notes           text,
  created_at      timestamptz not null default now()
);

create index if not exists product_stock_moves_product_idx
  on public.product_stock_moves (professional_id, product_id, date);

-- Uma venda baixa o estoque uma vez só.
create unique index if not exists product_stock_moves_sale_idx
  on public.product_stock_moves (sale_id)
  where sale_id is not null;

-- A história começa com o que já foi vendido: cada venda de um produto que
-- controla estoque entra como uma saída, ligada à venda. Sem isso a ficha do
-- produto nasceria vazia e a previsão de quando acaba levaria semanas para
-- aparecer. O saldo (products.stock) NÃO é tocado: o que não fecha com as
-- vendas aparece na tela como "Estoque que já existia". Rodar de novo não
-- duplica: venda que já tem saída é pulada.
insert into public.product_stock_moves
  (professional_id, product_id, kind, quantity, unit_cost_cents, sale_id, date, created_at)
select s.professional_id, s.product_id, 'sale', -s.quantity, nullif(s.unit_cost_cents, 0), s.id, s.date, s.created_at
  from public.product_sales s
  join public.products p on p.id = s.product_id
 where p.stock is not null
   and not exists (select 1 from public.product_stock_moves m where m.sale_id = s.id);

-- RLS ligada e sem policy: só o service-role (servidor) lê e escreve. O
-- isolamento por profissional é feito nas server actions.
alter table public.product_suppliers enable row level security;
alter table public.product_stock_moves enable row level security;

-- O PostgREST só enxerga tabela e coluna novas depois de recarregar o esquema.
notify pgrst, 'reload schema';

-- Conferência depois de rodar:
--   select column_name from information_schema.columns
--    where table_schema = 'public' and table_name = 'products'
--      and column_name in ('usage', 'min_stock', 'service_ids');
--   select count(*) from public.product_suppliers;
--   select count(*) from public.product_stock_moves;
--   select relname, relrowsecurity from pg_class
--    where relname in ('product_suppliers', 'product_stock_moves');
