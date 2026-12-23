-- Cobb Logistic CRM - Compras (buyer/package-owner mapping for future imports)
-- Run in Supabase Dashboard -> SQL Editor (after 00009_finanzas.sql)

create table if not exists public.compras (
  id                uuid primary key default gen_random_uuid(),
  persona_nombre    text not null,
  descripcion_producto text,
  tracking_number   text not null unique,
  client_id         uuid references public.clients(id) on delete set null,
  package_id        uuid,
  matched_at        timestamptz,
  created_at        timestamptz not null default now()
);

create index if not exists compras_tracking_number_idx
  on public.compras (tracking_number);
create index if not exists compras_client_id_idx
  on public.compras (client_id);
create index if not exists compras_created_at_idx
  on public.compras (created_at desc);

alter table public.compras enable row level security;

create policy "authenticated_select_compras"
  on public.compras for select to authenticated using (true);

create policy "authenticated_insert_compras"
  on public.compras for insert to authenticated with check (true);

create policy "authenticated_update_compras"
  on public.compras for update to authenticated using (true) with check (true);

create policy "authenticated_delete_compras"
  on public.compras for delete to authenticated using (true);
