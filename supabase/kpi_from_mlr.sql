-- ---------------------------------------------------------------------------
-- The Marketing-Led Revenue KPI fills itself in from Marketing Led Revenue.
--
-- Until now the KPI tab waited for the SBU figure to be typed a second time in My KPIs. From now on:
--   * approved Marketing Led Revenue reports are the achievement (in BDT crore), as on the Marketing Led Revenue page:
--     Brand + PR of the person's SBUs, and only the PR part for the PR team;
--   * a report sent by someone who reports to the CBDO counts at once, marked "Waiting to approve", on every page;
--     it stops counting if the CBDO sends it back or rejects it;
--   * any other report that is not approved yet is shown as waiting and does not count;
--   * the target is the person's own target (Admin Panel -> Employee KPIs -> Targets); Digital's is the sum of their SBUs;
--   * a person whose Marketing Led Revenue coverage is empty still types the figure in My KPIs.
-- The SBUs come from Marketing Led Revenue -> Edit coverage (mlr_cover).
--
-- Run after kpi_revenue.sql, kpi_admin.sql, mlr.sql and targets_admin.sql, and again if kpi_revenue.sql is ever run again.
-- Safe to run more than once.
-- ---------------------------------------------------------------------------

-- Which reports count in the totals and in the KPI: approved ones, and a report that waits for the CBDO
-- (the person who sent it reports to the CBDO), which counts at once and is shown as "Waiting to approve".
create or replace function app.mlr_counts(p_status text, p_approver text) returns boolean
language sql stable security definer set search_path = public, app as $$
  select p_status = 'approved'
      or (p_status = 'pending' and exists (select 1 from public.employees e where e.enroll = p_approver and e.active and e.function_key = 'cbdo'))
$$;

-- The next two are the same as in mlr.sql.
drop function if exists public.mlr_status(date);
create or replace function public.mlr_status(p_month date)
returns table (sbu text, label text, sort integer, gate text, status text, submitted_by text, submitter text,
               submitted_at timestamptz, late boolean, batch_id text, signoff_id text, revenue numeric, spend numeric,
               approver text, covered_by_me boolean, sbu_total numeric, counts boolean)
language sql stable security definer set search_path = public, app as $$
  with g(gate) as (values ('offline'), ('pr')),
  need as (
    select s.sbu, s.label, s.sort, g.gate from public.mlr_sbus s cross join g
    where s.active and (g.gate = 'pr' or exists (select 1 from public.mlr_cover c join public.employees e on e.enroll = c.enroll
                         where c.sbu = s.sbu and e.active and e.function_key = app.mlr_fn_of_gate(g.gate))))
  select n.sbu, n.label, n.sort, n.gate, coalesce(r.status, 'missing'), r.submitted_by, se.name, r.submitted_at, r.late,
         r.batch_id, r.signoff_id,
         case when r.id is not null and app.mlr_can_see(r.gate, r.submitted_by, r.approver_enroll) then r.revenue end,
         case when r.id is not null and app.mlr_can_see(r.gate, r.submitted_by, r.approver_enroll) then r.spend end,
         ap.name,
         (app.my_fn() = app.mlr_fn_of_gate(n.gate) and (n.gate = 'pr' or exists (select 1 from public.mlr_cover c where c.enroll = app.my_enroll() and c.sbu = n.sbu))),
         -- the SBU's counted Marketing Led Revenue (Brand + PR), never a part of it: empty unless the caller covers
         -- the SBU, sees every report behind the total, or is Strategic Planning, admin or leadership
         case when app.my_role() in ('oversight','admin','leadership')
                or exists (select 1 from public.mlr_cover c where c.enroll = app.my_enroll() and c.sbu = n.sbu)
                or not exists (select 1 from public.mlr_reports x where x.month = p_month and x.sbu = n.sbu and x.gate in ('offline','pr')
                                 and app.mlr_counts(x.status, x.approver_enroll) and not app.mlr_can_see(x.gate, x.submitted_by, x.approver_enroll))
              then (select coalesce(sum(x.revenue), 0) from public.mlr_reports x
                    where x.month = p_month and x.sbu = n.sbu and x.gate in ('offline','pr') and app.mlr_counts(x.status, x.approver_enroll)) end,
         coalesce(app.mlr_counts(r.status, r.approver_enroll), false)
  from need n
  left join public.mlr_reports r on r.month = p_month and r.sbu = n.sbu and r.gate = n.gate
  left join public.employees se on se.enroll = r.submitted_by
  left join public.employees ap on ap.enroll = r.approver_enroll
  where app.my_enroll() is not null and app.my_enroll() not like 'guest:%'
     or app.my_role() = 'leadership'
  order by n.sort, n.gate
$$;

drop function if exists public.mlr_kpi(date);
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
              else case when p.function_key = 'brand' then 'Their brands (Brand + PR)' else 'Their SBUs (Brand + PR)' end end,
         coalesce((select array_agg(c.sbu order by s.sort) from public.mlr_cover c join public.mlr_sbus s on s.sbu = c.sbu where c.enroll = p.enroll), '{}'),
         coalesce(x.actual, 0), coalesce(x.waiting, 0), t.target_crore,
         case when t.target_crore > 0 then round(coalesce(x.actual, 0) / (t.target_crore * 10000000) * 100, 1) end,
         coalesce(x.unapproved, 0)   -- the part of actual that still waits for the CBDO
  from ppl p
  left join sums x on x.enroll = p.enroll
  left join public.mlr_targets t on t.enroll = p.enroll and t.month = p_month
  order by p.function_key, p.name
$$;

revoke all on function app.mlr_counts(text, text) from public, anon, authenticated;
revoke all on function public.mlr_status(date), public.mlr_kpi(date) from public, anon;
grant execute on function public.mlr_status(date), public.mlr_kpi(date) to authenticated;

-- A System Admin approves a report on the CBDO's behalf. Only a report that waits for the CBDO, never the admin's own,
-- and only to approve it. The comment on the report names the admin; the audit log keeps the change as well.
create or replace function public.mlr_approve_for_cbdo(p_signoff text) returns integer
language plpgsql volatile security definer set search_path = public, app as $$
declare n integer;
begin
  if app.my_role() is distinct from 'admin' then raise exception 'Only a System Admin can approve on behalf of the CBDO'; end if;
  update public.signoff_events s
     set decision = 'approved', decided_at = now(), seen_at = coalesce(s.seen_at, now()), owner_seen_at = null, revision_fields = null,
         decision_note = 'Approved by ' || (app.me()).name || ' (System Admin) on behalf of ' || c.name || ' (CBDO)'
    from public.employees c
   where s.id = p_signoff and s.cal_id like 'mlr:%' and s.kind = 'done' and s.decision = 'pending'
     and c.enroll = s.signoff_enroll and c.function_key = 'cbdo' and c.active and s.owner_enroll <> app.my_enroll();
  get diagnostics n = row_count;
  if n = 0 then raise exception 'This report is not waiting for the CBDO any more. Open the page again.'; end if;
  return n;
end $$;
revoke all on function public.mlr_approve_for_cbdo(text) from public, anon;
grant execute on function public.mlr_approve_for_cbdo(text) to authenticated;

-- Everyone whose revenue KPI is automatic: their KPI, SBUs and the gates that count for them.
create or replace function app.kpi_mlr_people()
returns table (enroll text, code text, fn text, gates text[], sbus text[])
language sql stable security definer set search_path = public, app as $$
  select e.enroll, d.code, e.function_key,
         case when e.function_key = 'pr' then array['pr'] else array['offline', 'pr'] end,
         (select array_agg(c.sbu order by s.sort, c.sbu) from public.mlr_cover c join public.mlr_sbus s on s.sbu = c.sbu where c.enroll = e.enroll)
    from public.employees e
    cross join lateral (select k.code from public.kpi_defs k where k.enroll = e.enroll and k.is_revenue and k.active order by k.code limit 1) d
   where e.active and exists (select 1 from public.mlr_cover c where c.enroll = e.enroll)
$$;

create or replace function app.kpi_mlr_target(p_enroll text, p_code text, p_fn text, p_month date) returns numeric
language sql stable security definer set search_path = public, app as $$
  select coalesce(
    case when p_fn is distinct from 'digital'
         then (select t.target from public.kpi_targets t where t.enroll = p_enroll and t.code = p_code and t.month = p_month) end,
    (select m.target_crore from public.mlr_targets m where m.enroll = p_enroll and m.month = p_month))
$$;

-- Used by kpi_report_save: these people do not type their revenue KPI.
create or replace function app.kpi_revenue_roles(p_month date)
returns table (enroll text, kind text, sbus text[])
language sql stable security definer set search_path = public, app as $$
  select p.enroll, 'sum'::text, p.sbus from app.kpi_mlr_people() p
$$;

-- Write (or remove) the automatic revenue rows of a month.
create or replace function app.kpi_revenue_recompute(p_month date) returns integer
language plpgsql security definer set search_path = public, app as $$
declare
  x      record;
  d      public.kpi_defs;
  v_ach  numeric;
  v_n    integer;
  v_open numeric;
  v_note text;
  v_tgt  numeric;
  v_acts jsonb;
  v_auto text[] := '{}';
  n      integer := 0;
begin
  if p_month is null then return 0; end if;
  for x in select * from app.kpi_mlr_people() loop
    select count(*), round(coalesce(sum(r.revenue), 0) / 10000000, 4), sum(r.revenue) filter (where r.status = 'pending') into v_n, v_ach, v_open
      from public.mlr_reports r where r.month = p_month and app.mlr_counts(r.status, r.approver_enroll) and r.sbu = any (x.sbus) and r.gate = any (x.gates);
    if v_n = 0 then continue; end if;
    v_note := case when v_open is null then 'AUTO – approved Marketing Led Revenue'
                   else 'AUTO – Marketing Led Revenue. Waiting to approve: BDT ' || to_char(v_open, 'FM999,999,999,990') end;
    v_auto := v_auto || x.enroll;
    select * into d from public.kpi_defs k where k.enroll = x.enroll and k.code = x.code;
    v_tgt := app.kpi_mlr_target(x.enroll, x.code, x.fn, p_month);
    -- one line per SBU with its total; the evidence link only on the person's own report
    select coalesce(jsonb_agg(jsonb_build_object('adate', '', 'edate', '',
             'act', g.label || ': BDT ' || to_char(g.rev, 'FM999,999,999,990') || case when g.open then ' in Marketing Led Revenue (waiting to approve)' else ' approved in Marketing Led Revenue' end, 'evid', g.link) order by g.sort), '[]'::jsonb)
      into v_acts
      from (select s.label, s.sort, sum(r.revenue) as rev, bool_or(r.status = 'pending') as open, coalesce(max(r.romi_link) filter (where r.submitted_by = x.enroll), '') as link
              from public.mlr_reports r join public.mlr_sbus s on s.sbu = r.sbu
             where r.month = p_month and app.mlr_counts(r.status, r.approver_enroll) and r.sbu = any (x.sbus) and r.gate = any (x.gates)
             group by s.label, s.sort) g;
    insert into public.kpi_reports as k (enroll, code, month, emp_name, wing, kpi_name, uom, direction, target, achievement, weight,
                                         acts, remarks, auto, locked, review_note, submitted_by, submitted_at)
    values (x.enroll, d.code, p_month, d.emp_name, d.wing, d.name, d.uom, d.direction, v_tgt, v_ach, d.weight,
            v_acts, v_note, true, false, '', null, now())
    on conflict (enroll, code, month) do update set
      emp_name = excluded.emp_name, wing = excluded.wing, kpi_name = excluded.kpi_name, uom = excluded.uom, direction = excluded.direction,
      target = excluded.target, achievement = excluded.achievement, weight = excluded.weight, plan1 = null, plan2 = null, plan3 = null,
      acts = excluded.acts, remarks = excluded.remarks, auto = true, locked = false, review_note = '', submitted_by = null, submitted_at = now()
     where (k.emp_name, k.wing, k.kpi_name, k.uom, k.direction, k.target, k.achievement, k.weight, k.acts, k.remarks, k.auto)
           is distinct from (excluded.emp_name, excluded.wing, excluded.kpi_name, excluded.uom, excluded.direction, excluded.target,
                             excluded.achievement, excluded.weight, excluded.acts, excluded.remarks, true);
    n := n + 1;
  end loop;
  -- automatic rows of people who no longer get one
  delete from public.kpi_reports r using public.kpi_defs k
   where r.month = p_month and r.auto and k.enroll = r.enroll and k.code = r.code and k.is_revenue and not (r.enroll = any (v_auto));
  return n;
end $$;

-- What the signed-in person sees on their revenue KPI for a month (null when they have none).
create or replace function public.kpi_revenue_view(p_month date)
returns jsonb
language plpgsql stable security definer set search_path = public, app as $$
declare
  v_me   text := app.my_enroll();
  v_code text;
  x      record;
begin
  if v_me is null or v_me like 'guest:%' then return null; end if;
  select k.code into v_code from public.kpi_defs k where k.enroll = v_me and k.is_revenue and k.active order by k.code limit 1;
  if v_code is null then return null; end if;
  select * into x from app.kpi_mlr_people() p where p.enroll = v_me;
  if not found then return jsonb_build_object('type', 'own', 'sbus', '[]'::jsonb, 'code', v_code, 'review', '[]'::jsonb); end if;
  return (
    with r as (select m.*, app.mlr_counts(m.status, m.approver_enroll) as counts from public.mlr_reports m where m.month = p_month and m.sbu = any (x.sbus) and m.gate = any (x.gates))
    select jsonb_build_object('type', 'sum', 'mlr', true, 'pr', x.fn = 'pr', 'sbus', to_jsonb(x.sbus), 'code', v_code, 'review', '[]'::jsonb,
      'desc', case when x.fn = 'pr' then 'the PR part of Marketing Led Revenue' else 'the Marketing Led Revenue (Brand + PR) of your SBUs' end,
      'target', app.kpi_mlr_target(v_me, v_code, x.fn, p_month),
      'ach', (select round(sum(r.revenue) / 10000000, 4) from r where r.counts),
      'unapproved', (select round(sum(r.revenue) / 10000000, 4) from r where r.counts and r.status = 'pending'),
      'waiting', (select round(sum(r.revenue) / 10000000, 4) from r where r.status = 'pending' and not r.counts),
      'approvers', (select string_agg(distinct e.name, ', ') from r join public.employees e on e.enroll = r.approver_enroll where r.status = 'pending'),
      'parts', (select jsonb_agg(jsonb_build_object('sbu', s.label,
                  'who', coalesce((select string_agg(distinct e.name, ', ') from r join public.employees e on e.enroll = r.submitted_by where r.sbu = s.sbu), ''),
                  'target', null, 'locked', false,
                  'submitted', exists (select 1 from r where r.sbu = s.sbu and r.counts),
                  'approved', exists (select 1 from r where r.sbu = s.sbu and r.status = 'approved'),
                  'ach', (select round(sum(r.revenue) / 10000000, 4) from r where r.sbu = s.sbu and r.counts),
                  'waiting', exists (select 1 from r where r.sbu = s.sbu and r.status = 'pending'),
                  'back', exists (select 1 from r where r.sbu = s.sbu and r.status in ('revision', 'rejected'))) order by s.sort)
                 from public.mlr_sbus s where s.sbu = any (x.sbus))));
end $$;

-- Keep the KPI rows in step with the reports, the coverage and the targets.
create or replace function app.kpi_mlr_refresh() returns trigger
language plpgsql security definer set search_path = public, app as $$
declare m date;
begin
  for m in select r.month from public.mlr_reports r union select k.month from public.kpi_reports k where k.auto loop
    perform app.kpi_revenue_recompute(m);
  end loop;
  return null;
end $$;
drop trigger if exists mlr_reports_kpi on public.mlr_reports;
create trigger mlr_reports_kpi after insert or update or delete on public.mlr_reports
  for each statement execute function app.kpi_mlr_refresh();
drop trigger if exists mlr_cover_kpi on public.mlr_cover;
create trigger mlr_cover_kpi after insert or update or delete on public.mlr_cover
  for each statement execute function app.kpi_mlr_refresh();

-- After running this file again, run targets_from_sbus.sql again too: it gives every team except Brand and PR the sum of their SBUs.
create or replace function app.kpi_target_refresh() returns trigger
language plpgsql security definer set search_path = public, app as $$
declare
  v_enroll text := case when tg_op = 'DELETE' then old.enroll else new.enroll end;
  v_code   text := case when tg_op = 'DELETE' then old.code   else new.code   end;
  v_month  date := case when tg_op = 'DELETE' then old.month  else new.month  end;
begin
  if tg_op = 'UPDATE' and new.target is not distinct from old.target then return null; end if;
  if exists (select 1 from public.kpi_reports k where k.month = v_month and k.auto)
     and exists (select 1 from public.kpi_defs d where d.enroll = v_enroll and d.code = v_code and d.is_revenue) then
    perform app.kpi_revenue_recompute(v_month);
  end if;
  return null;
end $$;
-- the name sorts after kpi_targets_sync, so Digital's sums are already right when this runs
drop trigger if exists kpi_targets_zkpi on public.kpi_targets;
create trigger kpi_targets_zkpi after insert or update or delete on public.kpi_targets
  for each row execute function app.kpi_target_refresh();

revoke execute on function app.kpi_mlr_people(), app.kpi_mlr_target(text, text, text, date), app.kpi_mlr_refresh(), app.kpi_target_refresh(),
  app.kpi_revenue_recompute(date) from public, anon, authenticated;
revoke execute on function public.kpi_revenue_view(date) from public, anon;
grant execute on function public.kpi_revenue_view(date) to authenticated;

-- Bring the months that already have reports up to date
do $$ declare m date; begin
  for m in select distinct r.month from public.mlr_reports r loop perform app.kpi_revenue_recompute(m); end loop;
end $$;

-- Check
select 'people whose revenue KPI is automatic' as item, count(*)::text as detail from app.kpi_mlr_people()
union all
select to_char(r.month, 'Mon YYYY') || ' ' || r.sbu || case r.gate when 'pr' then ' (PR)' else ' (Brand)' end,
       r.status || ', ' || round(r.revenue / 10000000, 2) || ' crore' from public.mlr_reports r
union all
select 'automatic KPI rows ' || to_char(k.month, 'Mon YYYY'), count(*)::text from public.kpi_reports k where k.auto group by k.month;
