-- v64: ordem dos serviços escolhida pela profissional.
-- Vazio (null) = ainda não ordenou: esses vão para o fim, em ordem alfabética.
alter table public.services add column if not exists sort_order integer;
create index if not exists services_professional_sort_idx
  on public.services (professional_id, sort_order);
