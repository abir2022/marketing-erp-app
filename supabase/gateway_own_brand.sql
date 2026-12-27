-- ---------------------------------------------------------------------------
-- Brand Custodian Gateway: each custodian changes only their own brand.
--
-- The Gateway records are one shared document (docs, key 'brand'). This rule keeps
-- every record as it was, unless the person saving is named as its custodian or is
-- the supervisor of someone named on it. They can change the status, gate, KPI
-- template, files and notes. Names, sectors, custodians, and adding or deleting
-- records stay with the System Admin.
--
-- Run after schema.sql. Safe to run more than once. It changes no data.
-- ---------------------------------------------------------------------------
create or replace function app.gateway_is_mine(p_custodian text) returns boolean
language sql stable security definer set search_path = public, app as $$
  select exists (
    select 1 from app.me() m
      join public.employees e on e.active
       and (e.enroll = m.enroll or (app.norm_name(e.supervisor) <> '' and app.norm_name(e.supervisor) = app.norm_name(m.name)))
      join regexp_split_to_table(coalesce(p_custodian, ''), '\s*[·,;/&]\s*') n on app.norm_name(n) <> '' and app.norm_name(n) = app.norm_name(e.name)
     where m.enroll is not null and m.enroll not like 'guest:%')
$$;
revoke execute on function app.gateway_is_mine(text) from public, anon;

create or replace function app.gateway_guard() returns trigger
language plpgsql security definer set search_path = public, app as $$
declare
  v_sbus jsonb;
  v_allowed text[] := array['gateway','gate','kpiTemplate','guide','icp','kb','audit','guideLink','icpLink','kbLink','auditLink','notes'];
begin
  if app.jwt_email() = '' or coalesce(app.my_role() = 'admin', false) then return new; end if;   -- SQL Editor, System Admin
  if new.key <> old.key then raise exception 'This document cannot be renamed'; end if;
  if jsonb_typeof(old.data->'sbus') is distinct from 'array' then return new; end if;
  if new.data->'sbus' = old.data->'sbus' then return new; end if;
  select jsonb_agg(
           case when n.v is not null and app.gateway_is_mine(o.v->>'custodian')
                then o.v || coalesce((select jsonb_object_agg(k.key, k.value) from jsonb_each(n.v) k where k.key = any (v_allowed)), '{}')
                else o.v end order by o.i)
    into v_sbus
    from jsonb_array_elements(old.data->'sbus') with ordinality o(v, i)
    left join lateral (select x.v from jsonb_array_elements(case when jsonb_typeof(new.data->'sbus') = 'array' then new.data->'sbus' else '[]' end) x(v)
                        where x.v->>'id' = o.v->>'id' limit 1) n on true;
  new.data := jsonb_set(new.data, '{sbus}', coalesce(v_sbus, '[]'::jsonb));
  return new;
end $$;
drop trigger if exists docs_gateway_guard on public.docs;
create trigger docs_gateway_guard before update on public.docs
  for each row when (old.key = 'brand') execute function app.gateway_guard();

-- Check: the rule is in place
select tgname as item, 'on ' || tgrelid::regclass::text as detail from pg_trigger where tgname = 'docs_gateway_guard';
