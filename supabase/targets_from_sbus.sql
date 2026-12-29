-- ---------------------------------------------------------------------------
-- Only the Brand team and the PR team have their own Marketing Led Revenue target
-- (confirmed on 29 December 2026). Everybody else gets it from the SBUs they cover:
--   achievement = Brand + PR revenue of those SBUs (as before, kpi_from_mlr.sql)
--   target      = the Brand targets of those SBUs added up (until now only Digital's was)
-- A person with no SBU submits their own achievement in My KPIs, against the target in Employee KPIs.
-- An SBU's target is the target of whoever "Types the figure" for it in KPI Responses ->
-- Marketing-Led Revenue roles. The SBUs come from Marketing Led Revenue -> Edit coverage.
--
-- When a Brand target, a person's SBUs or their function changes, the sums follow by themselves,
-- in My KPIs and in Marketing Led Revenue. A month in which an SBU has no target is left as it is,
-- and so is a person without SBUs. PR's own target is not added in.
--
-- Run after targets_admin.sql and kpi_from_mlr.sql, and again if either is ever run again.
-- Safe to run more than once. The audit log keeps the old targets.
-- ---------------------------------------------------------------------------

-- Two SBUs have another name in the KPI lists.
create or replace function app.mlr_kpi_sbu(p_sbu text) returns text
language sql immutable as $$
  select case p_sbu when 'AKIJ Agro Feed Ltd.' then 'AAFL' when 'Akij Property Development Ltd.' then 'APDL' else p_sbu end
$$;

-- Work out the sums and save the ones that changed; returns how many did. One month, or every month with targets.
create or replace function app.mlr_auto_targets(p_month date default null) returns integer
language plpgsql security definer set search_path = public, app as $$
declare
  n integer := 0;
  c integer;
  r record;
begin
  perform set_config('app.target_sums', 'on', true);   -- the triggers below leave these writes alone
  for r in
    with mo as (select distinct t.month from public.kpi_targets t
                  join public.kpi_defs d on d.enroll = t.enroll and d.code = t.code and d.is_revenue and d.active
                 where p_month is null or t.month = p_month),
    st as materialized (select mo.month, k.sbu, k.target from mo cross join lateral app.kpi_revenue_sbu(mo.month) k where k.target > 0),
    ppl as (select e.enroll, count(*) as need, array_agg(app.mlr_kpi_sbu(v.sbu)) as sbus,
                   (select k.code from public.kpi_defs k where k.enroll = e.enroll and k.is_revenue and k.active order by k.code limit 1) as code
              from public.employees e join public.mlr_cover v on v.enroll = e.enroll
             where e.active and coalesce(e.function_key, '') not in ('brand', 'pr')
             group by e.enroll)
    select p.enroll, p.code, st.month, sum(st.target) as target
      from ppl p join st on st.sbu = any (p.sbus)
     group by p.enroll, p.code, p.need, st.month
    having count(*) = p.need
  loop
    insert into public.mlr_targets as m (enroll, month, target_crore) values (r.enroll, r.month, round(r.target, 2))
    on conflict (enroll, month) do update set target_crore = excluded.target_crore
     where m.target_crore is distinct from excluded.target_crore;
    get diagnostics c = row_count; n := n + c;
    if r.code is not null then
      insert into public.kpi_targets as k (enroll, code, month, target) values (r.enroll, r.code, r.month, r.target)
      on conflict (enroll, code, month) do update set target = excluded.target, target_note = null, updated_at = now()
       where k.target is distinct from excluded.target;
      get diagnostics c = row_count; n := n + c;
    end if;
  end loop;
  perform set_config('app.target_sums', 'off', true);
  return n;
end $$;

-- the older triggers still call this name
create or replace function app.mlr_digital_sums() returns void
language plpgsql security definer set search_path = public, app as $$
begin
  perform app.mlr_auto_targets();
end $$;

-- a saved target goes to Marketing Led Revenue too; then the sums, so a number typed for somebody whose
-- target is a sum is replaced by the sum again
create or replace function app.kpi_target_sync() returns trigger
language plpgsql security definer set search_path = public, app as $$
declare
  v_enroll text := case when tg_op = 'DELETE' then old.enroll else new.enroll end;
  v_code   text := case when tg_op = 'DELETE' then old.code   else new.code   end;
  v_month  date := case when tg_op = 'DELETE' then old.month  else new.month  end;
  v_target numeric := case when tg_op = 'DELETE' then null else new.target end;
begin
  if current_setting('app.target_sums', true) = 'on' then return null; end if;
  if tg_op = 'UPDATE' and new.target is not distinct from old.target then return null; end if;
  if not exists (select 1 from public.kpi_defs d where d.enroll = v_enroll and d.code = v_code and d.is_revenue and d.active) then return null; end if;
  if exists (select 1 from public.employees e where e.enroll = v_enroll) then
    if v_target is null then
      delete from public.mlr_targets where enroll = v_enroll and month = v_month;
    else
      insert into public.mlr_targets (enroll, month, target_crore) values (v_enroll, v_month, v_target)
      on conflict (enroll, month) do update set target_crore = excluded.target_crore;
    end if;
  end if;
  perform app.mlr_auto_targets(v_month);
  return null;
end $$;

create or replace function app.kpi_target_refresh() returns trigger
language plpgsql security definer set search_path = public, app as $$
declare
  v_enroll text := case when tg_op = 'DELETE' then old.enroll else new.enroll end;
  v_code   text := case when tg_op = 'DELETE' then old.code   else new.code   end;
  v_month  date := case when tg_op = 'DELETE' then old.month  else new.month  end;
begin
  if current_setting('app.target_sums', true) = 'on' then return null; end if;
  if tg_op = 'UPDATE' and new.target is not distinct from old.target then return null; end if;
  if exists (select 1 from public.kpi_reports k where k.month = v_month and k.auto)
     and exists (select 1 from public.kpi_defs d where d.enroll = v_enroll and d.code = v_code and d.is_revenue) then
    perform app.kpi_revenue_recompute(v_month);
  end if;
  return null;
end $$;

-- other changes that move the sums: a person's SBUs, their function, a new revenue KPI
create or replace function app.mlr_auto_targets_tg() returns trigger
language plpgsql security definer set search_path = public, app as $$
declare m date;
begin
  if app.mlr_auto_targets() > 0 then
    for m in select distinct k.month from public.kpi_reports k where k.auto loop perform app.kpi_revenue_recompute(m); end loop;
  end if;
  return null;
end $$;
-- the name sorts before mlr_cover_kpi, so the KPI rows are written with the new sums
drop trigger if exists mlr_cover_auto on public.mlr_cover;
create trigger mlr_cover_auto after insert or update or delete on public.mlr_cover
  for each statement execute function app.mlr_auto_targets_tg();
drop trigger if exists employees_auto_targets on public.employees;
create trigger employees_auto_targets after update of function_key, active on public.employees
  for each statement execute function app.mlr_auto_targets_tg();
drop trigger if exists kpi_defs_auto_targets on public.kpi_defs;
create trigger kpi_defs_auto_targets after insert or update of is_revenue, active on public.kpi_defs
  for each statement execute function app.mlr_auto_targets_tg();

revoke execute on function app.mlr_kpi_sbu(text), app.mlr_auto_targets(date), app.mlr_auto_targets_tg(), app.mlr_digital_sums(),
  app.kpi_target_sync(), app.kpi_target_refresh() from public, anon, authenticated;

-- Marketing Led Revenue page and Control Tower: a person with no SBU is shown with the figure they submitted
-- themselves. The rest is the same as in kpi_from_mlr.sql.
create or replace function public.mlr_kpi(p_month date)
returns table (enroll text, name text, function_key text, basis text, sbus text[], actual numeric, waiting numeric,
               target_crore numeric, achievement numeric, unapproved numeric)
language sql stable security definer set search_path = public, app as $$
  with ppl as (
    select e.enroll, e.name, e.function_key,
           case e.function_key when 'pr' then 'pr' else 'all' end as gate_rule
    from public.employees e
    where e.active and app.can_see_perf(e.enroll)
      and (exists (select 1 from public.mlr_cover c where c.enroll = e.enroll)
           or exists (select 1 from public.mlr_targets t where t.enroll = e.enroll and t.month = p_month))),
  -- nobody's SBU: what they submitted themselves in My KPIs
  own as (
    select p.enroll, sum(r.achievement) * 10000000 as actual
      from ppl p
      join public.kpi_defs d on d.enroll = p.enroll and d.is_revenue and d.active
      join public.kpi_reports r on r.enroll = d.enroll and r.code = d.code and r.month = p_month and not r.auto
     where p.function_key is distinct from 'brand' and p.function_key is distinct from 'pr'
       and not exists (select 1 from public.mlr_cover c where c.enroll = p.enroll)
     group by p.enroll),
  sums as (
    select p.enroll,
           coalesce(sum(r.revenue) filter (where app.mlr_counts(r.status, r.approver_enroll)), 0) as actual,
           coalesce(sum(r.revenue) filter (where r.status = 'pending' and app.mlr_counts(r.status, r.approver_enroll)), 0) as unapproved,
           coalesce(sum(r.revenue) filter (where r.status in ('pending','revision') and not app.mlr_counts(r.status, r.approver_enroll)), 0) as waiting
    from ppl p
    join public.mlr_cover c on c.enroll = p.enroll
    join public.mlr_reports r on r.sbu = c.sbu and r.month = p_month and r.gate in ('offline','pr')
                             and (p.gate_rule = 'all' or r.gate = p.gate_rule)
    group by p.enroll)
  select p.enroll, p.name, p.function_key,
         case p.gate_rule when 'pr' then 'PR revenue of their SBUs'
              else case when p.function_key = 'brand' then 'Their brands (Brand + PR)' when exists (select 1 from public.mlr_cover c where c.enroll = p.enroll) then 'Their SBUs (Brand + PR)'
                        else 'Submitted by them in My KPIs' end end,
         coalesce((select array_agg(c.sbu order by s.sort) from public.mlr_cover c join public.mlr_sbus s on s.sbu = c.sbu where c.enroll = p.enroll), '{}'),
         coalesce(x.actual, o.actual, 0), coalesce(x.waiting, 0), t.target_crore,
         case when t.target_crore > 0 then round(coalesce(x.actual, o.actual, 0) / (t.target_crore * 10000000) * 100, 1) end,
         coalesce(x.unapproved, 0)   -- the part of actual that still waits for the CBDO
  from ppl p
  left join sums x on x.enroll = p.enroll
  left join own o on o.enroll = p.enroll
  left join public.mlr_targets t on t.enroll = p.enroll and t.month = p_month
  order by p.function_key, p.name
$$;

-- Set the sums now and bring the automatic KPI rows up to date
do $$ declare m date; begin
  perform app.mlr_auto_targets();
  for m in select distinct r.month from public.mlr_reports r loop perform app.kpi_revenue_recompute(m); end loop;
end $$;

-- Check: every person outside Brand and PR, with their target per month.
-- "adds up" = the sum of their SBUs; "typed" = no SBU is set, so the number typed in Targets stays.
select e.name, e.function_key as team, count(distinct v.sbu) as sbus,
       case when count(v.sbu) > 0 then 'adds up' else 'typed' end as target_is,
       (select string_agg(to_char(t.month, 'Mon YYYY') || ': ' || t.target_crore, ' | ' order by t.month)
          from public.mlr_targets t where t.enroll = e.enroll) as targets
  from public.employees e left join public.mlr_cover v on v.enroll = e.enroll
 where e.active and coalesce(e.function_key, '') not in ('brand', 'pr')
   and exists (select 1 from public.mlr_targets t where t.enroll = e.enroll)
 group by e.enroll, e.name, e.function_key
 order by target_is, e.function_key, e.name;
