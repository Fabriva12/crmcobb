-- Cobb Logistic CRM - Allow compras without tracking (assigned later)
-- Run in Supabase Dashboard -> SQL Editor (after 00010_compras.sql)

alter table public.compras
  alter column tracking_number drop not null;
