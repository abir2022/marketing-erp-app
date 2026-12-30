-- ---------------------------------------------------------------------------
-- CRM's "Customer Acquisition" KPI fills itself in from the Brand team.
--
--   * Achievement = the sum of the "Customer Acquisition" achievements the Brand team submitted for the month.
--     Everyone in CRM who has this KPI gets the same sum. A figure counts as soon as it is submitted.
--   * Target = the sum of the Brand team's targets for the month (confirmed on 30 December 2026). It is saved as the CRM
--     person's own target for every month, so all pages show it; a number typed over it is replaced by the sum again.
--     The audit log keeps the old targets. The weight stays the CRM person's own (Admin Panel -> Employee KPIs).
--   * CRM does not type this KPI any more: the row is written by the database (kpi_reports.auto).
--   * It follows every change: a new or corrected brand report, a deleted one, a changed brand target, KPI or team.
--
-- Run after kpi_revenue.sql and kpi_from_mlr.sql. Safe to run more than once.
-- ---------------------------------------------------------------------------

create or replace function app.kpi_is_acq(p_name text) returns boolean
language sql immutable as $$ select lower(trim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'))) = 'customer acquisition' $$;

-- the brand figures of a month: everyone in Brand who has the KPI, or reported it that month
create or replace function app.kpi_acq_parts(p_month date)
returns table (enroll text, who text, code text, target numeric, ach numeric)
language sql stable security definer set search_path = public, app as $$
  select e.enroll, e.name, coalesce(r.code, d.code),
         coalesce((select t.target from public.kpi_targets t where t.enroll = e.enroll and t.code = coalesce(r.code, d.code) and t.month = p_month), r.target),
         r.achievement
    from public.employees e
    left join lateral (select k.code from public.kpi_defs k where k.enroll = e.enroll and k.active and app.kpi_is_acq(k.name) order by k.code limit 1) d on e.active
    left join lateral (select x.code, x.target, x.achievement from public.kpi_reports x
                        where x.enroll = e.enroll and x.month = p_month and not x.auto and app.kpi_is_acq(x.kpi_name) order by x.code limit 1) r on true
   where e.function_key = 'brand' and (d.code is not null or r.achievement is not null)
$$;

-- CRM's target of a month: the brand targets added up. A month without any brand target is left as it is.
create or replace function app.kpi_acq_target_sync(p_month date) returns void
language plpgsql security definer set search_path = public, app as $$
declare v_t numeric;
begin
  select sum(p.target) into v_t from app.kpi_acq_parts(p_month) p;
  if v_t is null then return; end if;
  insert into public.kpi_targets as k (enroll, code, month, target)
  select d.enroll, d.code, p_month, v_t from public.kpi_defs d join public.employees e on e.enroll = d.enroll
   where e.active and e.function_key = 'crm' and d.active and app.kpi_is_acq(d.name)
  on conflict (enroll, code, month) do update set target = excluded.target, target_note = null, updated_at = now()
   where k.target is distinct from excluded.target;
end $$;

create or replace function app.kpi_acq_recompute(p_month date) returns integer
language plpgsql security definer set search_path = public, app as $$
declare
  v_sum numeric; v_n integer; v_all integer; v_acts jsonb; n integer := 0;
begin
  if p_month is null then return 0; end if;
  perform app.kpi_acq_target_sync(p_month);
  select sum(p.ach), count(p.ach), count(*),
         coalesce(jsonb_agg(jsonb_build_object('adate', '', 'edate', '', 'evid', '',
           'act', p.who || ': ' || trim_scale(p.ach) || coalesce(' of target ' || trim_scale(p.target), '')) order by p.who) filter (where p.ach is not null), '[]'::jsonb)
    into v_sum, v_n, v_all, v_acts from app.kpi_acq_parts(p_month) p;

  if v_n > 0 then
    insert into public.kpi_reports as k (enroll, code, month, emp_name, wing, kpi_name, uom, direction, target, achievement, weight, acts, remarks, auto, submitted_by, submitted_at)
    select d.enroll, d.code, p_month, d.emp_name, d.wing, d.name, d.uom, d.direction,
           (select t.target from public.kpi_targets t where t.enroll = d.enroll and t.code = d.code and t.month = p_month), v_sum, d.weight,
           v_acts, 'AUTO – sum of the Brand team''s Customer Acquisition: ' || v_n || ' of ' || v_all || ' submitted', true, null, now()
      from public.kpi_defs d join public.employees e on e.enroll = d.enroll
     where e.active and e.function_key = 'crm' and d.active and app.kpi_is_acq(d.name)
    on conflict (enroll, code, month) do update set
      emp_name = excluded.emp_name, wing = excluded.wing, kpi_name = excluded.kpi_name, uom = excluded.uom, direction = excluded.direction,
      target = excluded.target, achievement = excluded.achievement, weight = excluded.weight, plan1 = null, plan2 = null, plan3 = null,
      acts = excluded.acts, remarks = excluded.remarks, auto = true, submitted_by = null, submitted_at = now()
     where (k.emp_name, k.wing, k.kpi_name, k.uom, k.direction, k.target, k.achievement, k.weight, k.acts, k.remarks, k.auto)
           is distinct from (excluded.emp_name, excluded.wing, excluded.kpi_name, excluded.uom, excluded.direction, excluded.target,
                             excluded.achievement, excluded.weight, excluded.acts, excluded.remarks, true);
    get diagnostics n = row_count;
  end if;
  -- nothing submitted any more, or the person no longer has the KPI
  delete from public.kpi_reports r
   where r.month = p_month and r.auto and app.kpi_is_acq(r.kpi_name)
     and (v_n = 0 or not exists (select 1 from public.kpi_defs d join public.employees e on e.enroll = d.enroll
                                  where d.enroll = r.enroll and d.code = r.code and d.active and app.kpi_is_acq(d.name) and e.active and e.function_key = 'crm'));
  return n;
end $$;

create or replace function app.kpi_acq_recompute_all() returns void
language plpgsql security definer set search_path = public, app as $$
declare m date; begin
  for m in select r.month from public.kpi_reports r where app.kpi_is_acq(r.kpi_name)
           union select t.month from public.kpi_targets t join public.kpi_defs d on d.enroll = t.enroll and d.code = t.code where app.kpi_is_acq(d.name) loop perform app.kpi_acq_recompute(m); end loop;
end $$;

-- a brand report changed
create or replace function app.kpi_acq_on_report() returns trigger
language plpgsql security definer set search_path = public, app as $$
begin
  if tg_op <> 'INSERT' and not old.auto and app.kpi_is_acq(old.kpi_name)
     and exists (select 1 from public.employees e where e.enroll = old.enroll and e.function_key = 'brand') then
    perform app.kpi_acq_recompute(old.month);
  elsif tg_op <> 'DELETE' and not new.auto and app.kpi_is_acq(new.kpi_name)
     and exists (select 1 from public.employees e where e.enroll = new.enroll and e.function_key = 'brand') then
    perform app.kpi_acq_recompute(new.month);
  end if;
  return null;
end $$;
drop trigger if exists kpi_reports_acq on public.kpi_reports;
create trigger kpi_reports_acq after insert or update or delete on public.kpi_reports for each row execute function app.kpi_acq_on_report();

-- CRM does not type it
create or replace function app.kpi_acq_guard() returns trigger
language plpgsql security definer set search_path = public, app as $$
begin
  if not new.auto and app.kpi_is_acq(new.kpi_name)
     and exists (select 1 from public.employees e where e.enroll = new.enroll and e.function_key = 'crm') then
    raise exception 'Customer Acquisition fills in by itself from the Brand team. Refresh the page and submit your other KPIs.';
  end if;
  return new;
end $$;
drop trigger if exists kpi_reports_acq_guard on public.kpi_reports;
create trigger kpi_reports_acq_guard before insert or update of achievement, auto on public.kpi_reports for each row execute function app.kpi_acq_guard();

-- a target, a KPI or somebody's team changed
create or replace function app.kpi_acq_on_target() returns trigger
language plpgsql security definer set search_path = public, app as $$
declare v_e text; v_c text; v_m date;
begin
  if tg_op = 'DELETE' then v_e := old.enroll; v_c := old.code; v_m := old.month; else v_e := new.enroll; v_c := new.code; v_m := new.month; end if;
  if tg_op = 'UPDATE' and new.target is not distinct from old.target then return null; end if;
  if exists (select 1 from public.kpi_defs d join public.employees e on e.enroll = d.enroll
              where d.enroll = v_e and d.code = v_c and app.kpi_is_acq(d.name) and e.function_key in ('brand', 'crm')) then
    perform app.kpi_acq_recompute(v_m);
  end if;
  return null;
end $$;
drop trigger if exists kpi_targets_acq on public.kpi_targets;
create trigger kpi_targets_acq after insert or update or delete on public.kpi_targets for each row execute function app.kpi_acq_on_target();

create or replace function app.kpi_acq_on_def() returns trigger
language plpgsql security definer set search_path = public, app as $$
begin
  if (tg_op <> 'DELETE' and app.kpi_is_acq(new.name)) or (tg_op <> 'INSERT' and app.kpi_is_acq(old.name)) then perform app.kpi_acq_recompute_all(); end if;
  return null;
end $$;
drop trigger if exists kpi_defs_acq on public.kpi_defs;
create trigger kpi_defs_acq after insert or update or delete on public.kpi_defs for each row execute function app.kpi_acq_on_def();

create or replace function app.kpi_acq_on_person() returns trigger
language plpgsql security definer set search_path = public, app as $$
begin
  if (new.function_key, new.active, new.name) is distinct from (old.function_key, old.active, old.name)
     and (new.function_key in ('brand', 'crm') or old.function_key in ('brand', 'crm')) then perform app.kpi_acq_recompute_all(); end if;
  return null;
end $$;
drop trigger if exists employees_kpi_acq on public.employees;
create trigger employees_kpi_acq after update on public.employees for each row execute function app.kpi_acq_on_person();

-- What the signed-in CRM person sees on this KPI (null for everyone else)
create or replace function public.kpi_acq_view(p_month date) returns jsonb
language sql stable security definer set search_path = public, app as $$
  select jsonb_build_object('type', 'sum', 'acq', true, 'code', d.code,
           'target', (select t.target from public.kpi_targets t where t.enroll = d.enroll and t.code = d.code and t.month = p_month),
           'ach', (select sum(p.ach) from app.kpi_acq_parts(p_month) p),
           'parts', coalesce((select jsonb_agg(jsonb_build_object('who', p.who, 'target', p.target, 'ach', p.ach, 'submitted', p.ach is not null,
                       'status', (select a.status from public.kpi_approvals a where a.enroll = p.enroll and a.month = p_month and a.kpi_code = p.code limit 1)) order by p.who)
                     from app.kpi_acq_parts(p_month) p), '[]'::jsonb))
    from public.kpi_defs d join public.employees e on e.enroll = d.enroll
   where d.enroll = app.my_enroll() and e.active and e.function_key = 'crm' and d.active and app.kpi_is_acq(d.name)
   order by d.code limit 1
$$;

revoke all on function app.kpi_is_acq(text), app.kpi_acq_parts(date), app.kpi_acq_target_sync(date), app.kpi_acq_recompute(date), app.kpi_acq_recompute_all(), app.kpi_acq_on_report(),
  app.kpi_acq_guard(), app.kpi_acq_on_target(), app.kpi_acq_on_def(), app.kpi_acq_on_person() from public, anon, authenticated;
revoke all on function public.kpi_acq_view(date) from public, anon;
grant execute on function public.kpi_acq_view(date) to authenticated;

-- Fill in every month that has brand targets or figures
select app.kpi_acq_recompute_all();
notify pgrst, 'reload schema';

-- Check: one line for each CRM person and month
select to_char(r.month, 'Mon YYYY') as month, r.emp_name, r.achievement as sum_of_brands, r.target as sum_of_brand_targets, r.remarks
  from public.kpi_reports r where r.auto and app.kpi_is_acq(r.kpi_name) order by r.month, r.emp_name;
