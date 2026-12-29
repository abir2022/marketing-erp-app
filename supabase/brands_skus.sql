-- Brand and SKU master records (stage 1 of docs/superpowers/specs/2026-12-29-brand-sku-design.md).
-- Run once in the Supabase SQL Editor, after people_profiles.sql and brands_by_sbu.sql. Safe to run again.
--
-- The "brand" document stays the only place the MMS writes: bizUnits are the Brands, sbus the gateway records (a brand
-- with no SKU has one record of its own name; otherwise each record is a SKU), hiddenBrands the hidden ones.
-- A trigger mirrors it into public.brands and public.skus, by the same ids. Nothing is ever deleted there.

create table if not exists public.brands (
  id         text primary key,
  name       text not null,
  full_name  text,
  sector     text,
  profile    jsonb not null default '{}'::jsonb,
  active     boolean not null default true,
  updated_at timestamptz not null default now()
);
create table if not exists public.skus (
  id         text primary key,
  brand_id   text not null references public.brands (id),
  name       text not null,
  profile    jsonb not null default '{}'::jsonb,
  active     boolean not null default true,
  updated_at timestamptz not null default now()
);
alter table public.brands enable row level security;
alter table public.skus enable row level security;
drop policy if exists brands_read on public.brands;
drop policy if exists skus_read on public.skus;
create policy brands_read on public.brands for select to authenticated using (true);
create policy skus_read on public.skus for select to authenticated using (true);
revoke all on public.brands, public.skus from public, anon;
revoke insert, update, delete on public.brands, public.skus from authenticated;
grant select on public.brands, public.skus to authenticated;

create or replace function app.sync_brands(p_data jsonb) returns void
language plpgsql security definer set search_path = public, app as $$
declare
  v_units jsonb := case when jsonb_typeof(p_data->'bizUnits') = 'array' then p_data->'bizUnits' else '[]' end;
  v_recs jsonb := case when jsonb_typeof(p_data->'sbus') = 'array' then p_data->'sbus' else '[]' end;
  v_hidden jsonb := case when jsonb_typeof(p_data->'hiddenBrands') = 'array' then p_data->'hiddenBrands' else '[]' end;
  b jsonb := '{}';   -- brand id -> {name, full, sector, profile, active}
  s jsonb := '[]';   -- records: {id, brand, name, profile, active}
  u jsonb; r jsonb; h jsonb; v_id text;
begin
  for u in select * from jsonb_array_elements(v_units) loop
    b := b || jsonb_build_object(u->>'id', u || '{"active": true}');
  end loop;
  for h in select * from jsonb_array_elements(v_hidden) where value->>'kind' = 'brand' loop
    b := b || jsonb_build_object(h->>'id', (h->'brand') || '{"active": false}');
    for r in select * from jsonb_array_elements(h->'records') loop
      s := s || jsonb_build_array(r || jsonb_build_object('brand', h->>'id', 'active', false));
    end loop;
  end loop;
  for h in select * from jsonb_array_elements(v_hidden) where value->>'kind' = 'sku' loop
    for r in select * from jsonb_array_elements(h->'records') loop
      s := s || jsonb_build_array(r || jsonb_build_object('brand', h->>'brandId', 'active', false, 'sku', true));
    end loop;
  end loop;
  for r in select * from jsonb_array_elements(v_recs) loop
    select x->>'id' into v_id from jsonb_array_elements(v_units) x where x->>'id' = r->>'unitId' limit 1;
    if v_id is null then
      select x->>'id' into v_id from jsonb_array_elements(v_units) x where lower(btrim(x->>'name')) = lower(btrim(r->>'name')) limit 1;
    end if;
    if v_id is null then
      v_id := 'bu-' || (r->>'id');
      b := b || jsonb_build_object(v_id, jsonb_build_object('name', r->>'name', 'sector', r->>'sector', 'active', true));
    end if;
    s := s || jsonb_build_array(r || jsonb_build_object('brand', v_id, 'active', true));
  end loop;

  -- a brand's own record (the only one, of the same name) is the brand itself, not a SKU
  select coalesce(jsonb_agg(x.v || jsonb_build_object('own',
           not coalesce((x.v->>'sku')::boolean, false)
           and (select count(*) from jsonb_array_elements(s) y where y->>'brand' = x.v->>'brand' and y->>'active' = x.v->>'active' and not coalesce((y->>'sku')::boolean, false)) = 1
           and lower(btrim(x.v->>'name')) = lower(btrim(b->(x.v->>'brand')->>'name')))), '[]')
    into s from jsonb_array_elements(s) x(v);

  insert into public.brands as t (id, name, full_name, sector, profile, active, updated_at)
  select k.key, coalesce(k.value->>'name', k.key), k.value->>'full', k.value->>'sector',
         coalesce(nullif(k.value->'profile', 'null'), (select y->'profile' from jsonb_array_elements(s) y where y->>'brand' = k.key and (y->>'own')::boolean limit 1), '{}'),
         (k.value->>'active')::boolean, now()
    from jsonb_each(b) k
  on conflict (id) do update set name = excluded.name, full_name = excluded.full_name, sector = excluded.sector,
    profile = excluded.profile, active = excluded.active, updated_at = now()
   where (t.name, t.full_name, t.sector, t.profile, t.active) is distinct from (excluded.name, excluded.full_name, excluded.sector, excluded.profile, excluded.active);
  update public.brands set active = false, updated_at = now() where active and not b ? id;

  insert into public.skus as t (id, brand_id, name, profile, active, updated_at)
  select y->>'id', y->>'brand', coalesce(y->>'name', y->>'id'), coalesce(y->'profile', '{}'), (y->>'active')::boolean, now()
    from jsonb_array_elements(s) y where not (y->>'own')::boolean and b ? (y->>'brand')
  on conflict (id) do update set brand_id = excluded.brand_id, name = excluded.name, profile = excluded.profile, active = excluded.active, updated_at = now()
   where (t.brand_id, t.name, t.profile, t.active) is distinct from (excluded.brand_id, excluded.name, excluded.profile, excluded.active);
  update public.skus set active = false, updated_at = now()
   where active and id not in (select y->>'id' from jsonb_array_elements(s) y where not (y->>'own')::boolean);
end $$;

create or replace function app.brand_sync_tg() returns trigger
language plpgsql security definer set search_path = public, app as $$
begin
  begin
    perform app.sync_brands(new.data);
  exception when others then   -- the mirror must never stop a save
    raise warning 'brand and SKU records were not updated: %', sqlerrm;
  end;
  return null;
end $$;
drop trigger if exists docs_brand_sync on public.docs;
create trigger docs_brand_sync after insert or update on public.docs
  for each row when (new.key = 'brand') execute function app.brand_sync_tg();
revoke execute on function app.sync_brands(jsonb), app.brand_sync_tg() from public, anon, authenticated;

-- Only the System Admin changes brands, SKU places and what is hidden.
create or replace function app.brand_units_guard() returns trigger
language plpgsql security definer set search_path = public, app as $$
declare
  v_admin boolean := app.jwt_email() = '' or coalesce(app.my_role() = 'admin', false);   -- SQL Editor or System Admin
  k text;
begin
  foreach k in array array['bizUnits', 'hiddenBrands'] loop
    if v_admin and new.data ? k then continue; end if;
    -- anyone else, or a page opened before this update that does not know the list: keep it as it was
    if old.data ? k then new.data := jsonb_set(new.data, array[k], old.data->k);
    else new.data := new.data - k; end if;
  end loop;
  return new;
end $$;
drop trigger if exists docs_brand_units on public.docs;
create trigger docs_brand_units before update on public.docs
  for each row when (old.key = 'brand') execute function app.brand_units_guard();
revoke execute on function app.brand_units_guard() from public, anon;

-- What a change would touch, for the preview on Brands & SKUs.
create or replace function public.brand_impact(p_names text[], p_unit text)
returns table (place text, records bigint)
language plpgsql stable security definer set search_path = public, app as $$
declare t record; v_n bigint;
begin
  if not coalesce(app.my_role() = 'admin', false) then raise exception 'Only the System Admin can see this'; end if;
  for t in select * from (values
      ('Marketing Led Revenue reports', 'mlr_reports'), ('People covering it in Marketing Led Revenue', 'mlr_cover'),
      ('Campaign register entries', 'mlr_campaigns'), ('Offer register entries', 'mlr_offers'),
      ('Demarcation register rows', 'mlr_demarc'), ('KPI revenue lines', 'kpi_revenue_sbus')) v(label, tbl) loop
    if to_regclass('public.' || t.tbl) is null then continue; end if;
    execute format('select count(*) from public.%I where sbu = any ($1)', t.tbl) into v_n
      using case when t.tbl = 'kpi_revenue_sbus' then p_names else array[p_unit] end;
    place := t.label; records := v_n; return next;
  end loop;
  for t in select * from (values
      ('Team members whose saved work names it', 'employee_state'), ('Team registers that name it', 'fn_ops'), ('Shared documents that name it', 'docs')) v(label, tbl) loop
    if to_regclass('public.' || t.tbl) is null then continue; end if;
    execute format('select count(*) from public.%I d where exists (select 1 from unnest($1) n where n <> '''' and position(to_json(n)::text in d.data::text) > 0)%s',
                   t.tbl, case when t.tbl = 'docs' then ' and d.key <> ''brand''' else '' end) into v_n using p_names;
    place := t.label; records := v_n; return next;
  end loop;
end $$;
revoke all on function public.brand_impact(text[], text) from public, anon;
grant execute on function public.brand_impact(text[], text) to authenticated;

select app.sync_brands(data) from public.docs where key = 'brand';
select 'Brand and SKU records ready' as item,
       (select count(*) from public.brands where active)::text || ' brands, ' || (select count(*) from public.skus where active)::text || ' SKUs' as result;
