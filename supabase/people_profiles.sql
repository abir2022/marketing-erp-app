-- ===========================================================================
-- One profile per employee, linked by enroll. Run after schema.sql and mlr.sql.
-- Safe to run more than once. Replaces gateway_own_brand.sql (do not run that again).
--
--   1. employees.supervisor_enroll: who a person reports to, by enroll. The supervisor's
--      name is kept in step, so every approval rule that reads the name keeps working.
--   2. Gateway records hold custodianIds (enrolls). The names shown follow the profiles.
--   3. A Brand Custodian, or the supervisor of one, can only give the links of the four
--      gateway files and ask for activation. The System Admin does everything else and
--      can activate without a request.
--   4. Tagging a custodian on a brand also gives them that brand in Marketing Led
--      Revenue and its registers; removing the tag takes it away. Coverage that is
--      already there when this file is first run is left as it is.
--   5. Each person can have a profile picture.
-- ===========================================================================

-- ---------------------------------------------------------------- 1. Supervisor by enroll
alter table public.employees add column if not exists supervisor_enroll text references public.employees(enroll) on delete set null;
create index if not exists employees_supervisor_enroll on public.employees (supervisor_enroll);

create or replace function app.link_person() returns trigger
language plpgsql security definer set search_path = public, app as $$
begin
  if (tg_op = 'INSERT' or new.name is distinct from old.name) and app.norm_name(new.name) <> ''
     and exists (select 1 from public.employees x where x.enroll <> new.enroll and x.active and app.norm_name(x.name) = app.norm_name(new.name)) then
    raise exception 'Another active person has the same name. Add a middle name or initial.';
  end if;
  if tg_op = 'INSERT' then
    if new.supervisor_enroll is not null then
      new.supervisor := (select x.name from public.employees x where x.enroll = new.supervisor_enroll);
      return new;
    end if;
  elsif new.supervisor is not distinct from old.supervisor then
    if new.supervisor_enroll is distinct from old.supervisor_enroll then
      new.supervisor := (select x.name from public.employees x where x.enroll = new.supervisor_enroll);
    end if;
    return new;
  end if;
  new.supervisor_enroll := (select x.enroll from public.employees x
    where x.enroll <> new.enroll and app.norm_name(new.supervisor) <> '' and app.norm_name(x.name) = app.norm_name(new.supervisor)
    order by x.active desc, x.enroll limit 1);
  return new;
end $$;
drop trigger if exists employees_link on public.employees;
create trigger employees_link before insert or update of name, supervisor, supervisor_enroll on public.employees
  for each row execute function app.link_person();

-- A new person, or a new spelling of a name, reaches everyone linked to them.
-- p_doc with one person's old name replaced wherever it stands on its own: a whole value,
-- one of a list of names, or a name followed by a title in brackets.
create or replace function app.rename_in(p_doc jsonb, p_old text, p_new text) returns jsonb
language sql immutable set search_path = public, app as $$
  select regexp_replace(p_doc::text,
    '(["·,;/&]\s*)' || regexp_replace(trim(both '"' from to_json(p_old)::text), '([.*+?^${}()|\[\]\\])', '\\\1', 'g') || '(?=\s*["(·,;/&])',
    '\1' || replace(trim(both '"' from to_json(p_new)::text), '\', '\\'), 'g')::jsonb
$$;

create or replace function app.spread_name() returns trigger
language plpgsql security definer set search_path = public, app as $$
begin
  if tg_op = 'UPDATE' and new.name is not distinct from old.name then return null; end if;
  update public.employees set supervisor = new.name where supervisor_enroll = new.enroll and supervisor is distinct from new.name;
  update public.employees set supervisor_enroll = new.enroll
   where supervisor_enroll is null and enroll <> new.enroll and app.norm_name(new.name) <> '' and app.norm_name(supervisor) = app.norm_name(new.name);
  if tg_op = 'UPDATE' then
    if char_length(old.name) > 4 then
      update public.employee_state set data = app.rename_in(data, old.name, new.name) where position(old.name in data::text) > 0;
      update public.fn_ops set data = app.rename_in(data, old.name, new.name) where position(old.name in data::text) > 0;
      update public.docs set data = app.rename_in(data, old.name, new.name) where key <> 'brand' and position(old.name in data::text) > 0;
    end if;
    update public.docs d set data = d.data where d.key = 'brand' and exists (
      select 1 from jsonb_array_elements(case when jsonb_typeof(d.data->'sbus') = 'array' then d.data->'sbus' else '[]' end) r where r->'custodianIds' ? new.enroll);
  end if;
  return null;
end $$;
drop trigger if exists employees_spread_name on public.employees;
create trigger employees_spread_name after insert or update of name on public.employees
  for each row execute function app.spread_name();

-- Link the supervisors already on the list (the text stays as it is).
alter table public.employees disable trigger employees_link;
update public.employees t set supervisor_enroll = s.enroll
  from public.employees s
 where t.supervisor_enroll is null and s.enroll <> t.enroll and app.norm_name(t.supervisor) <> '' and app.norm_name(s.name) = app.norm_name(t.supervisor);
alter table public.employees enable trigger employees_link;

-- ---------------------------------------------------------------- 2. Gateway custodians by enroll
drop trigger if exists docs_gateway_guard on public.docs;
drop function if exists app.gateway_is_mine(text);

-- One record with custodianIds and the names shown in step. An old copy of the page that
-- still types names is understood too: the names are matched to profiles.
create or replace function app.gateway_people(p_new jsonb, p_old jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app as $$
declare
  v_text text := coalesce(p_new->>'custodian', '');
  v_same boolean := p_old is not null and p_old->'custodianIds' is not distinct from p_new->'custodianIds';
  v_ids jsonb;
  v_names text;
begin
  if jsonb_typeof(p_new->'custodianIds') = 'array' and not (v_same and v_text is distinct from coalesce(p_old->>'custodian', '')) then
    select coalesce(jsonb_agg(e.enroll order by i.n), '[]'),
           coalesce(string_agg(coalesce((select trim(t) from regexp_split_to_table(v_text, '\s*[·,;/&]\s*') t
                                          where app.norm_name(t) = app.norm_name(e.name) limit 1), e.name), ' · ' order by i.n), '')
      into v_ids, v_names
      from (select v, min(n) as n from jsonb_array_elements_text(p_new->'custodianIds') with ordinality a(v, n) group by v) i
      join public.employees e on e.enroll = i.v;
    if v_ids = '[]' and v_same then v_names := v_text; end if;
  else
    select coalesce(jsonb_agg(e.enroll order by t.n), '[]') into v_ids
      from regexp_split_to_table(v_text, '\s*[·,;/&]\s*') with ordinality t(v, n)
      join public.employees e on app.norm_name(t.v) <> '' and app.norm_name(e.name) = app.norm_name(t.v);
    v_names := v_text;
  end if;
  return p_new || jsonb_build_object('custodianIds', v_ids, 'custodian', v_names);
end $$;

create or replace function app.gateway_is_mine(p_ids jsonb) returns boolean
language sql stable security definer set search_path = public, app as $$
  select exists (
    select 1 from app.me() m
      join public.employees e on e.active and (e.enroll = m.enroll or e.supervisor_enroll = m.enroll)
     where m.enroll is not null and m.enroll not like 'guest:%' and coalesce(p_ids, '[]'::jsonb) ? e.enroll)
$$;

-- ---------------------------------------------------------------- 3. What a custodian may change
-- p_old with only the file links and the activation request of p_new.
create or replace function app.gateway_custodian_edit(p_old jsonb, p_new jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app as $$
declare r jsonb := p_old; f text; v text;
begin
  foreach f in array array['guide','icp','kb','audit'] loop
    if p_new ? (f || 'Link') then
      v := trim(coalesce(p_new->>(f || 'Link'), ''));
      if v <> '' and v !~* '^https?://' then raise exception 'A file link must start with http:// or https://'; end if;
      if v <> coalesce(p_old->>(f || 'Link'), '') then
        r := r || jsonb_build_object(f || 'Link', v, f, v <> '');
      end if;
    end if;
  end loop;
  if coalesce(p_old->>'gateway', '') <> 'Active' then
    if jsonb_typeof(p_new->'activeAsk') = 'object' then
      if jsonb_typeof(p_old->'activeAsk') is distinct from 'object' then
        r := (r - 'activeNote') || jsonb_build_object('activeAsk', jsonb_build_object('by', app.my_enroll(), 'at', now()));
      end if;
    else
      r := r - 'activeAsk';
    end if;
  end if;
  return r;
end $$;

create or replace function app.gateway_guard() returns trigger
language plpgsql security definer set search_path = public, app as $$
declare
  v_admin boolean := app.jwt_email() = '' or coalesce(app.my_role() = 'admin', false);   -- SQL Editor or System Admin
  v_old jsonb := case when jsonb_typeof(old.data->'sbus') = 'array' then old.data->'sbus' end;
  v_new jsonb := case when jsonb_typeof(new.data->'sbus') = 'array' then new.data->'sbus' end;
  v_out jsonb;
begin
  if new.key <> old.key and not v_admin then raise exception 'This document cannot be renamed'; end if;
  if v_admin then
    if v_new is null then return new; end if;
    select jsonb_agg(case when x.r->>'gateway' = 'Active' then x.r - 'activeAsk' - 'activeNote' else x.r end order by x.i) into v_out
      from (select app.gateway_people(n.v, (select o.v from jsonb_array_elements(coalesce(v_old, '[]')) o(v) where o.v->>'id' = n.v->>'id' limit 1)) as r, n.i
              from jsonb_array_elements(v_new) with ordinality n(v, i)) x;
  else
    if v_old is null then return new; end if;
    select jsonb_agg(case when n.v is not null and n.v <> o.v and app.gateway_is_mine(o.v->'custodianIds')
                          then app.gateway_custodian_edit(o.v, n.v) else o.v end order by o.i) into v_out
      from (select app.gateway_people(a.v, a.v) as v, a.i from jsonb_array_elements(v_old) with ordinality a(v, i)) o
      left join lateral (select x.v from jsonb_array_elements(coalesce(v_new, '[]')) x(v) where x.v->>'id' = o.v->>'id' limit 1) n on true;
  end if;
  new.data := jsonb_set(new.data, '{sbus}', coalesce(v_out, '[]'::jsonb));
  return new;
end $$;
create trigger docs_gateway_guard before update on public.docs
  for each row when (old.key = 'brand') execute function app.gateway_guard();

-- ---------------------------------------------------------------- 4. Tags give the brand in Marketing Led Revenue
-- Only what changed is applied. Brand people only: Digital, PR and others keep their own coverage.
create or replace function app.gateway_cover() returns trigger
language plpgsql security definer set search_path = public, app as $$
begin
  if to_regclass('public.mlr_cover') is null or new.data->'sbus' is not distinct from old.data->'sbus' then return null; end if;
  with o as (select r from jsonb_array_elements(case when jsonb_typeof(old.data->'sbus') = 'array' then old.data->'sbus' else '[]' end) r),
       n as (select r from jsonb_array_elements(case when jsonb_typeof(new.data->'sbus') = 'array' then new.data->'sbus' else '[]' end) r
              where not exists (select 1 from o where o.r->>'id' = r->>'id' and not (o.r ? 'custodianIds'))),   -- first link-up: leave coverage alone
       op as (select distinct o.r->>'mlrSbu' as sbu, i as enroll from o, jsonb_array_elements_text(case when o.r ? 'custodianIds' then o.r->'custodianIds' else '[]' end) i where coalesce(o.r->>'mlrSbu', '') <> ''),
       np as (select distinct n.r->>'mlrSbu' as sbu, i as enroll from n, jsonb_array_elements_text(case when n.r ? 'custodianIds' then n.r->'custodianIds' else '[]' end) i where coalesce(n.r->>'mlrSbu', '') <> ''),
       gone as (delete from public.mlr_cover c using public.employees e
                 where e.enroll = c.enroll and e.function_key = 'brand'
                   and (c.sbu, c.enroll) in (select sbu, enroll from op except select sbu, enroll from np) returning 1)
  insert into public.mlr_cover (enroll, sbu)
  select p.enroll, p.sbu from (select sbu, enroll from np except select sbu, enroll from op) p
    join public.employees e on e.enroll = p.enroll and e.function_key = 'brand'
    join public.mlr_sbus s on s.sbu = p.sbu
   where not exists (select 1 from public.mlr_cover c where c.enroll = p.enroll and c.sbu = p.sbu);
  return null;
end $$;
drop trigger if exists docs_gateway_cover on public.docs;
create trigger docs_gateway_cover after update on public.docs
  for each row when (new.key = 'brand') execute function app.gateway_cover();

revoke execute on function app.link_person(), app.spread_name(), app.gateway_people(jsonb, jsonb), app.gateway_is_mine(jsonb),
  app.rename_in(jsonb, text, text), app.gateway_custodian_edit(jsonb, jsonb), app.gateway_guard(), app.gateway_cover() from public, anon;

-- Link the records already there: names become profiles, and each brand gets its name in Marketing Led Revenue.
do $$
begin
  if to_regclass('public.mlr_sbus') is null then
    update public.docs set data = data where key = 'brand';
    return;
  end if;
  update public.docs d set data = jsonb_set(d.data, '{sbus}', (
    select jsonb_agg(case when a.v ? 'mlrSbu' then a.v else a.v || jsonb_build_object('mlrSbu', coalesce(
             (select s.sbu from public.mlr_sbus s where s.sbu = coalesce(
                (select m.b from (values ('AAFL', 'AKIJ Agro Feed Ltd.'), ('APDL', 'Akij Property Development Ltd.')) m(a, b) where m.a = a.v->>'name'), a.v->>'name')), '')) end order by a.i)
      from jsonb_array_elements(d.data->'sbus') with ordinality a(v, i)))
   where d.key = 'brand' and jsonb_typeof(d.data->'sbus') = 'array' and jsonb_array_length(d.data->'sbus') > 0;
end $$;

-- The organogram shows a registered person by enroll; keep the stored name the same as the profile.
update public.docs d set data = jsonb_set(d.data, '{orgChart}', (
    select jsonb_agg(case when e.enroll is not null and a.v->>'name' is distinct from e.name then a.v || jsonb_build_object('name', e.name) else a.v end order by a.i)
      from jsonb_array_elements(d.data->'orgChart') with ordinality a(v, i) left join public.employees e on e.enroll = a.v->>'enroll'))
 where d.key = 'orgchart' and jsonb_typeof(d.data->'orgChart') = 'array' and exists (
    select 1 from jsonb_array_elements(d.data->'orgChart') v join public.employees e on e.enroll = v->>'enroll' where v->>'name' is distinct from e.name);

-- ---------------------------------------------------------------- 5. Profile pictures
-- One small picture per person (the app shrinks it to 192 x 192). Everyone on the team
-- list can see them; only the person and the System Admin can change them.
create table if not exists public.employee_photos (
  enroll      text primary key references public.employees(enroll) on delete cascade,
  photo       text not null check (char_length(photo) <= 80000 and photo ~ '^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$'),
  updated_at  timestamptz not null default now()
);
alter table public.employee_photos enable row level security;
drop policy if exists ep_read   on public.employee_photos;
drop policy if exists ep_insert on public.employee_photos;
drop policy if exists ep_update on public.employee_photos;
drop policy if exists ep_delete on public.employee_photos;
create policy ep_read   on public.employee_photos for select to authenticated using ((select app.my_enroll()) not like 'guest:%');
create policy ep_insert on public.employee_photos for insert to authenticated with check (enroll = (select app.my_enroll()) or (select app.my_role()) = 'admin');
create policy ep_update on public.employee_photos for update to authenticated
  using (enroll = (select app.my_enroll()) or (select app.my_role()) = 'admin') with check (enroll = (select app.my_enroll()) or (select app.my_role()) = 'admin');
create policy ep_delete on public.employee_photos for delete to authenticated using (enroll = (select app.my_enroll()) or (select app.my_role()) = 'admin');
revoke all on public.employee_photos from anon;
grant select, insert, update, delete on public.employee_photos to authenticated;

-- Check: what is linked now
select 'Supervisors linked' as item, count(*) filter (where supervisor_enroll is not null)::text || ' of ' || count(*)::text as result from public.employees where active
union all
select 'Gateway records linked', count(*) filter (where jsonb_array_length(r->'custodianIds') > 0)::text || ' of ' || count(*)::text
  from public.docs d, jsonb_array_elements(d.data->'sbus') r where d.key = 'brand'
union all
select 'Active Brand people on no gateway', coalesce(string_agg(e.name, ', '), 'none') from public.employees e
 where e.active and e.function_key = 'brand' and not exists (
   select 1 from public.docs d, jsonb_array_elements(d.data->'sbus') r where d.key = 'brand' and r->'custodianIds' ? e.enroll);
