-- Cobb Logistic CRM - Finance ledger, monthly earnings, and other expenses
-- Run in Supabase Dashboard -> SQL Editor (after 00008_package_tipo_cambio.sql)

-- 1. Finance settings
insert into public.settings (key, value)
values
  ('flete_usd_por_kg', '10'),
  ('lb_por_kg', '2.20462')
on conflict (key) do nothing;

-- 2. Paid timestamp on packages (preserved even if package rows are later deleted from finance lines)
alter table public.packages
  add column if not exists paid_at timestamptz;

update public.packages
set paid_at = updated_at
where pagado is true and paid_at is null;

create or replace function public.packages_set_paid_at()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'INSERT' then
    new.paid_at := case when new.pagado is true then now() else null end;
  else
    new.paid_at := case
      when new.pagado is true then coalesce(old.paid_at, now())
      else null
    end;
  end if;
  return new;
end;
$$;

drop trigger if exists packages_set_paid_at on public.packages;
create trigger packages_set_paid_at
  before insert or update on public.packages
  for each row execute function public.packages_set_paid_at();

-- 3. Finance package lines (no FK to packages so records survive list cleanup cascade)
create table if not exists public.finance_package_lines (
  id              uuid primary key default gen_random_uuid(),
  package_id      uuid not null unique,
  tracking_number text,
  cliente_nombre  text,
  peso_lb         numeric(10,2),
  tarifa_lb       numeric(10,2),
  flete_usd_por_kg numeric(10,5) not null,
  lb_por_kg       numeric(10,5) not null,
  tipo_cambio     numeric(10,2) not null,
  ingreso_usd     numeric(12,2) not null,
  flete_usd       numeric(12,2) not null,
  ganancia_usd    numeric(12,2) not null,
  ganancia_crc    numeric(14,2) not null,
  mes             date not null,
  paid_at         timestamptz,
  created_at      timestamptz not null default now()
);

create index if not exists finance_package_lines_mes_idx
  on public.finance_package_lines (mes desc);

-- 4. Other expenses
create table if not exists public.finance_expenses (
  id              uuid primary key default gen_random_uuid(),
  concepto        text not null,
  monto           numeric(12,2) not null check (monto > 0),
  moneda          text not null check (moneda in ('USD', 'CRC')),
  tipo_cambio     numeric(10,2) not null,
  monto_usd       numeric(12,2) not null,
  monto_crc       numeric(14,2) not null,
  fecha           date not null,
  mes             date not null,
  package_id      uuid,
  tracking_number text,
  notas           text,
  created_at      timestamptz not null default now()
);

create index if not exists finance_expenses_mes_idx
  on public.finance_expenses (mes desc);
create index if not exists finance_expenses_fecha_idx
  on public.finance_expenses (fecha desc);

-- 5. Monthly earnings snapshot
create table if not exists public.finance_monthly_earnings (
  mes                 date primary key,
  paquetes_pagados    integer not null default 0,
  peso_kg             numeric(12,3) not null default 0,
  ingreso_usd         numeric(14,2) not null default 0,
  flete_usd           numeric(14,2) not null default 0,
  otros_gastos_usd    numeric(14,2) not null default 0,
  otros_gastos_crc    numeric(16,2) not null default 0,
  ganancia_usd        numeric(14,2) not null default 0,
  ganancia_crc        numeric(16,2) not null default 0,
  updated_at          timestamptz not null default now()
);

-- 6. RLS
alter table public.finance_package_lines enable row level security;
alter table public.finance_expenses enable row level security;
alter table public.finance_monthly_earnings enable row level security;

create policy "authenticated_select_finance_package_lines"
  on public.finance_package_lines for select to authenticated using (true);
create policy "authenticated_insert_finance_package_lines"
  on public.finance_package_lines for insert to authenticated with check (true);
create policy "authenticated_update_finance_package_lines"
  on public.finance_package_lines for update to authenticated using (true) with check (true);
create policy "authenticated_delete_finance_package_lines"
  on public.finance_package_lines for delete to authenticated using (true);

create policy "authenticated_select_finance_expenses"
  on public.finance_expenses for select to authenticated using (true);
create policy "authenticated_insert_finance_expenses"
  on public.finance_expenses for insert to authenticated with check (true);
create policy "authenticated_update_finance_expenses"
  on public.finance_expenses for update to authenticated using (true) with check (true);
create policy "authenticated_delete_finance_expenses"
  on public.finance_expenses for delete to authenticated using (true);

create policy "authenticated_select_finance_monthly_earnings"
  on public.finance_monthly_earnings for select to authenticated using (true);
create policy "authenticated_insert_finance_monthly_earnings"
  on public.finance_monthly_earnings for insert to authenticated with check (true);
create policy "authenticated_update_finance_monthly_earnings"
  on public.finance_monthly_earnings for update to authenticated using (true) with check (true);
create policy "authenticated_delete_finance_monthly_earnings"
  on public.finance_monthly_earnings for delete to authenticated using (true);

-- 7. Recalculate monthly earnings
create or replace function public.finance_recalc_month(p_mes date)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_lines record;
  v_expenses record;
  v_exists boolean := false;
begin
  if p_mes is null then
    return;
  end if;

  select
    count(*)::integer as paquetes_pagados,
    coalesce(sum(peso_lb / nullif(lb_por_kg, 0)), 0)::numeric(12,3) as peso_kg,
    coalesce(sum(ingreso_usd), 0)::numeric(14,2) as ingreso_usd,
    coalesce(sum(flete_usd), 0)::numeric(14,2) as flete_usd,
    coalesce(sum(ganancia_usd), 0)::numeric(14,2) as ganancia_usd,
    coalesce(sum(ganancia_crc), 0)::numeric(16,2) as ganancia_crc
  into v_lines
  from public.finance_package_lines
  where mes = p_mes;

  select
    count(*) > 0 as has_rows,
    coalesce(sum(monto_usd), 0)::numeric(14,2) as otros_gastos_usd,
    coalesce(sum(monto_crc), 0)::numeric(16,2) as otros_gastos_crc
  into v_expenses
  from public.finance_expenses
  where mes = p_mes;

  v_exists := coalesce(v_lines.paquetes_pagados, 0) > 0 or coalesce(v_expenses.has_rows, false);

  if not v_exists then
    delete from public.finance_monthly_earnings where mes = p_mes;
    return;
  end if;

  insert into public.finance_monthly_earnings (
    mes,
    paquetes_pagados,
    peso_kg,
    ingreso_usd,
    flete_usd,
    otros_gastos_usd,
    otros_gastos_crc,
    ganancia_usd,
    ganancia_crc,
    updated_at
  )
  values (
    p_mes,
    coalesce(v_lines.paquetes_pagados, 0),
    coalesce(v_lines.peso_kg, 0),
    coalesce(v_lines.ingreso_usd, 0),
    coalesce(v_lines.flete_usd, 0),
    coalesce(v_expenses.otros_gastos_usd, 0),
    coalesce(v_expenses.otros_gastos_crc, 0),
    coalesce(v_lines.ganancia_usd, 0) - coalesce(v_expenses.otros_gastos_usd, 0),
    coalesce(v_lines.ganancia_crc, 0) - coalesce(v_expenses.otros_gastos_crc, 0),
    now()
  )
  on conflict (mes) do update set
    paquetes_pagados = excluded.paquetes_pagados,
    peso_kg = excluded.peso_kg,
    ingreso_usd = excluded.ingreso_usd,
    flete_usd = excluded.flete_usd,
    otros_gastos_usd = excluded.otros_gastos_usd,
    otros_gastos_crc = excluded.otros_gastos_crc,
    ganancia_usd = excluded.ganancia_usd,
    ganancia_crc = excluded.ganancia_crc,
    updated_at = now();
end;
$$;

-- 8. Keep finance expense month in sync with fecha (America/Costa_Rica)
create or replace function public.finance_expenses_set_mes()
returns trigger
language plpgsql
as $$
begin
  new.mes := date_trunc('month', new.fecha at time zone 'America/Costa_Rica')::date;
  return new;
end;
$$;

drop trigger if exists finance_expenses_set_mes on public.finance_expenses;
create trigger finance_expenses_set_mes
  before insert or update on public.finance_expenses
  for each row execute function public.finance_expenses_set_mes();

-- 9. Sync package finance line on package changes
create or replace function public.finance_sync_package_line()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_old_mes date;
  v_new_mes date;
  v_flete_usd_por_kg numeric(10,5);
  v_lb_por_kg numeric(10,5);
  v_global_rate numeric(10,2);
  v_tipo_cambio numeric(10,2);
  v_ingreso_usd numeric(12,2);
  v_flete_usd numeric(12,2);
  v_ganancia_usd numeric(12,2);
  v_ganancia_crc numeric(14,2);
  v_cliente_nombre text;
  v_paid_at timestamptz;
begin
  if tg_op = 'UPDATE' then
    select mes into v_old_mes from public.finance_package_lines where package_id = old.id;
  end if;

  if new.status = 'entregado' and new.pagado is true then
    select coalesce(nullif(value, '')::numeric, 10)
      into v_flete_usd_por_kg
      from public.settings
      where key = 'flete_usd_por_kg';
    if v_flete_usd_por_kg is null then v_flete_usd_por_kg := 10; end if;

    select coalesce(nullif(value, '')::numeric, 2.20462)
      into v_lb_por_kg
      from public.settings
      where key = 'lb_por_kg';
    if v_lb_por_kg is null or v_lb_por_kg <= 0 then v_lb_por_kg := 2.20462; end if;

    select coalesce(nullif(value, '')::numeric, 450)
      into v_global_rate
      from public.settings
      where key = 'cambio_usd_crc';
    if v_global_rate is null or v_global_rate <= 0 then v_global_rate := 450; end if;

    v_tipo_cambio := coalesce(nullif(new.tipo_cambio, 0), v_global_rate, 450);
    v_ingreso_usd := round((coalesce(new.peso_lb, 0) * coalesce(new.tarifa_lb, 0))::numeric, 2);
    v_flete_usd := round((coalesce(new.peso_lb, 0) / v_lb_por_kg * v_flete_usd_por_kg)::numeric, 2);
    v_ganancia_usd := round((v_ingreso_usd - v_flete_usd)::numeric, 2);
    v_ganancia_crc := round((v_ganancia_usd * v_tipo_cambio)::numeric, 2);
    v_paid_at := coalesce(new.paid_at, new.updated_at, now());
    v_new_mes := date_trunc('month', v_paid_at at time zone 'America/Costa_Rica')::date;

    select c.nombre into v_cliente_nombre
    from public.clients c
    where c.id = new.client_id;

    insert into public.finance_package_lines (
      package_id,
      tracking_number,
      cliente_nombre,
      peso_lb,
      tarifa_lb,
      flete_usd_por_kg,
      lb_por_kg,
      tipo_cambio,
      ingreso_usd,
      flete_usd,
      ganancia_usd,
      ganancia_crc,
      mes,
      paid_at
    )
    values (
      new.id,
      new.tracking_number,
      v_cliente_nombre,
      new.peso_lb,
      new.tarifa_lb,
      v_flete_usd_por_kg,
      v_lb_por_kg,
      v_tipo_cambio,
      v_ingreso_usd,
      v_flete_usd,
      v_ganancia_usd,
      v_ganancia_crc,
      v_new_mes,
      v_paid_at
    )
    on conflict (package_id) do update set
      tracking_number = excluded.tracking_number,
      cliente_nombre = excluded.cliente_nombre,
      peso_lb = excluded.peso_lb,
      tarifa_lb = excluded.tarifa_lb,
      flete_usd_por_kg = excluded.flete_usd_por_kg,
      lb_por_kg = excluded.lb_por_kg,
      tipo_cambio = excluded.tipo_cambio,
      ingreso_usd = excluded.ingreso_usd,
      flete_usd = excluded.flete_usd,
      ganancia_usd = excluded.ganancia_usd,
      ganancia_crc = excluded.ganancia_crc,
      mes = excluded.mes,
      paid_at = excluded.paid_at;
  else
    delete from public.finance_package_lines where package_id = new.id;
  end if;

  if v_old_mes is not null then
    perform public.finance_recalc_month(v_old_mes);
  end if;
  if v_new_mes is not null and (v_old_mes is null or v_new_mes <> v_old_mes) then
    perform public.finance_recalc_month(v_new_mes);
  elsif v_new_mes is not null then
    perform public.finance_recalc_month(v_new_mes);
  end if;

  return new;
end;
$$;

drop trigger if exists finance_sync_package_line on public.packages;
create trigger finance_sync_package_line
  after insert or update on public.packages
  for each row execute function public.finance_sync_package_line();

-- 10. On package delete keep finance line (historical record), no recalc needed
create or replace function public.finance_keep_package_line_on_delete()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Intentionally no-op: finance_package_lines.package_id has no FK and must survive package deletion.
  return old;
end;
$$;

drop trigger if exists finance_keep_package_line_on_delete on public.packages;
create trigger finance_keep_package_line_on_delete
  after delete on public.packages
  for each row execute function public.finance_keep_package_line_on_delete();

-- 11. Recalc month when expenses change
create or replace function public.finance_sync_expense_month()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_old_mes date;
  v_new_mes date;
begin
  if tg_op = 'DELETE' then
    v_old_mes := old.mes;
  else
    v_new_mes := new.mes;
  end if;
  if tg_op = 'UPDATE' then
    v_old_mes := old.mes;
  end if;

  if v_old_mes is not null then
    perform public.finance_recalc_month(v_old_mes);
  end if;
  if v_new_mes is not null and (v_old_mes is null or v_new_mes <> v_old_mes) then
    perform public.finance_recalc_month(v_new_mes);
  elsif v_new_mes is not null and tg_op = 'INSERT' then
    perform public.finance_recalc_month(v_new_mes);
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

drop trigger if exists finance_sync_expense_month on public.finance_expenses;
create trigger finance_sync_expense_month
  after insert or update or delete on public.finance_expenses
  for each row execute function public.finance_sync_expense_month();

-- 12. Backfill finance lines from existing delivered+paid packages
insert into public.finance_package_lines (
  package_id,
  tracking_number,
  cliente_nombre,
  peso_lb,
  tarifa_lb,
  flete_usd_por_kg,
  lb_por_kg,
  tipo_cambio,
  ingreso_usd,
  flete_usd,
  ganancia_usd,
  ganancia_crc,
  mes,
  paid_at
)
select
  p.id,
  p.tracking_number,
  c.nombre,
  p.peso_lb,
  p.tarifa_lb,
  coalesce((select nullif(value, '')::numeric from public.settings where key = 'flete_usd_por_kg'), 10) as flete_usd_por_kg,
  coalesce((select nullif(value, '')::numeric from public.settings where key = 'lb_por_kg'), 2.20462) as lb_por_kg,
  coalesce(nullif(p.tipo_cambio, 0), (select nullif(value, '')::numeric from public.settings where key = 'cambio_usd_crc'), 450) as tipo_cambio,
  round((coalesce(p.peso_lb, 0) * coalesce(p.tarifa_lb, 0))::numeric, 2) as ingreso_usd,
  round((coalesce(p.peso_lb, 0) / coalesce((select nullif(value, '')::numeric from public.settings where key = 'lb_por_kg'), 2.20462) * coalesce((select nullif(value, '')::numeric from public.settings where key = 'flete_usd_por_kg'), 10))::numeric, 2) as flete_usd,
  round((coalesce(p.peso_lb, 0) * coalesce(p.tarifa_lb, 0) - (coalesce(p.peso_lb, 0) / coalesce((select nullif(value, '')::numeric from public.settings where key = 'lb_por_kg'), 2.20462) * coalesce((select nullif(value, '')::numeric from public.settings where key = 'flete_usd_por_kg'), 10)))::numeric, 2) as ganancia_usd,
  round(((coalesce(p.peso_lb, 0) * coalesce(p.tarifa_lb, 0) - (coalesce(p.peso_lb, 0) / coalesce((select nullif(value, '')::numeric from public.settings where key = 'lb_por_kg'), 2.20462) * coalesce((select nullif(value, '')::numeric from public.settings where key = 'flete_usd_por_kg'), 10))) * coalesce(nullif(p.tipo_cambio, 0), (select nullif(value, '')::numeric from public.settings where key = 'cambio_usd_crc'), 450))::numeric, 2) as ganancia_crc,
  date_trunc('month', coalesce(p.paid_at, p.updated_at, now()) at time zone 'America/Costa_Rica')::date as mes,
  coalesce(p.paid_at, p.updated_at, now()) as paid_at
from public.packages p
left join public.clients c on c.id = p.client_id
where p.status = 'entregado' and p.pagado is true
on conflict (package_id) do update set
  tracking_number = excluded.tracking_number,
  cliente_nombre = excluded.cliente_nombre,
  peso_lb = excluded.peso_lb,
  tarifa_lb = excluded.tarifa_lb,
  flete_usd_por_kg = excluded.flete_usd_por_kg,
  lb_por_kg = excluded.lb_por_kg,
  tipo_cambio = excluded.tipo_cambio,
  ingreso_usd = excluded.ingreso_usd,
  flete_usd = excluded.flete_usd,
  ganancia_usd = excluded.ganancia_usd,
  ganancia_crc = excluded.ganancia_crc,
  mes = excluded.mes,
  paid_at = excluded.paid_at;

-- 13. Recalc all affected months (lines + expenses)
do $$
declare
  r record;
begin
  for r in
    select distinct mes from public.finance_package_lines
    union
    select distinct mes from public.finance_expenses
  loop
    perform public.finance_recalc_month(r.mes);
  end loop;
end;
$$;
