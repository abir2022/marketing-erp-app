-- ---------------------------------------------------------------------------
-- The System Admin edits monthly targets on the MMS (Admin Panel -> Employee KPIs -> Targets).
--
-- A Marketing-Led Revenue target is kept twice: in kpi_targets (My KPIs) and in mlr_targets
-- (Marketing Led Revenue and the Control Tower). From now on a change in the first is copied
-- to the second, whichever screen made it. The Digital team's target stays the sum of their SBUs.
--
--   kpi_targets_admin_save   save the changed cells of the targets table, all or none
--
-- Run after kpi_admin.sql, mlr.sql and mlr_digital_to_brand.sql. Safe to run more than once.
-- It changes no target by itself.
-- ---------------------------------------------------------------------------

-- The Digital team's revenue target: the sum of their SBUs. A month with a missing SBU target is left as it is.
-- After running this file again, run targets_from_sbus.sql again too: it gives every team except Brand and PR the sum of their SBUs.
create or replace function app.mlr_digital_sums() returns void
language plpgsql security definer set search_path = public, app as $$
begin
  insert into public.mlr_targets (enroll, month, target_crore)
  select mp.enroll, mo.month, round(sum(k.target), 2)
    from public.kpi_revenue_map mp
    join public.employees e on e.enroll = mp.enroll and e.active and e.function_key = 'digital'
    cross join (select distinct t.month from public.kpi_targets t
                  join public.kpi_defs d on d.enroll = t.enroll and d.code = t.code and d.is_revenue and d.active) mo
    cross join lateral app.kpi_revenue_sbu(mo.month) k
   where k.sbu = any (mp.sbus) and k.target > 0
   group by mp.enroll, mp.sbus, mo.month
  having count(*) = cardinality(mp.sbus)
  on conflict (enroll, month) do update set target_crore = excluded.target_crore
   where public.mlr_targets.target_crore is distinct from excluded.target_crore;
end $$;

create or replace function app.kpi_target_sync() returns trigger
language plpgsql security definer set search_path = public, app as $$
declare
  v_enroll text := case when tg_op = 'DELETE' then old.enroll else new.enroll end;
  v_code   text := case when tg_op = 'DELETE' then old.code   else new.code   end;
  v_month  date := case when tg_op = 'DELETE' then old.month  else new.month  end;
  v_target numeric := case when tg_op = 'DELETE' then null else new.target end;
begin
  if tg_op = 'UPDATE' and new.target is not distinct from old.target then return null; end if;
  if not exists (select 1 from public.kpi_defs d where d.enroll = v_enroll and d.code = v_code and d.is_revenue and d.active) then return null; end if;
  if exists (select 1 from public.employees e where e.enroll = v_enroll and e.function_key is distinct from 'digital') then
    if v_target is null then
      delete from public.mlr_targets where enroll = v_enroll and month = v_month;
    else
      insert into public.mlr_targets (enroll, month, target_crore) values (v_enroll, v_month, v_target)
      on conflict (enroll, month) do update set target_crore = excluded.target_crore;
    end if;
  end if;
  perform app.mlr_digital_sums();
  return null;
end $$;
drop trigger if exists kpi_targets_sync on public.kpi_targets;
create trigger kpi_targets_sync after insert or update or delete on public.kpi_targets
  for each row execute function app.kpi_target_sync();

-- when another person starts entering an SBU, that person's target counts for it
create or replace function app.kpi_roles_sync() returns trigger
language plpgsql security definer set search_path = public, app as $$
begin
  perform app.mlr_digital_sums();
  return null;
end $$;
drop trigger if exists kpi_revenue_roles_sync on public.kpi_revenue_roles;
create trigger kpi_revenue_roles_sync after insert or update or delete on public.kpi_revenue_roles
  for each statement execute function app.kpi_roles_sync();

drop trigger if exists mlr_targets_audit on public.mlr_targets;
create trigger mlr_targets_audit after insert or update or delete on public.mlr_targets
  for each row execute function app.audit();

-- p_cells: [{enroll, code, month: "2027-01", target: 10}]; a null target removes it.
create or replace function public.kpi_targets_admin_save(p_cells jsonb)
returns integer
language plpgsql security definer set search_path = public, app as $$
declare
  c       jsonb;
  v_def   public.kpi_defs;
  v_month date;
  v_t     numeric;
  n       integer := 0;
begin
  perform app.kpi_admin_only();
  if p_cells is null or jsonb_typeof(p_cells) <> 'array' or jsonb_array_length(p_cells) not between 1 and 1000 then
    raise exception 'Send 1 to 1000 changed targets';
  end if;
  for c in select * from jsonb_array_elements(p_cells) loop
    select * into v_def from public.kpi_defs d where d.enroll = c->>'enroll' and d.code = c->>'code' and d.active;
    if not found then raise exception 'KPI % of % is no longer in use. Refresh the list.', c->>'code', c->>'enroll'; end if;
    if coalesce(c->>'month', '') !~ '^\d{4}-(0[1-9]|1[0-2])$' then raise exception 'Months must be like 2027-01'; end if;
    v_month := ((c->>'month') || '-01')::date;
    begin v_t := nullif(c->>'target', '')::numeric;
    exception when others then raise exception '% %: the target must be a number', v_def.emp_name, v_def.code; end;
    if v_t < 0 or v_t = 'NaN'::numeric then raise exception '% %: the target cannot be below zero', v_def.emp_name, v_def.code; end if;
    if v_t is null then
      delete from public.kpi_targets t where t.enroll = v_def.enroll and t.code = v_def.code and t.month = v_month;
    else
      insert into public.kpi_targets (enroll, code, month, target) values (v_def.enroll, v_def.code, v_month, v_t)
      on conflict (enroll, code, month) do update set target = excluded.target, target_note = null, updated_at = now();
    end if;
    n := n + 1;
  end loop;
  perform app.kpi_revenue_recompute(app.kpi_open_month());
  return n;
end $$;

revoke execute on function app.mlr_digital_sums(), app.kpi_target_sync(), app.kpi_roles_sync() from public, anon, authenticated;
revoke execute on function public.kpi_targets_admin_save(jsonb) from public, anon;
grant execute on function public.kpi_targets_admin_save(jsonb) to authenticated;

-- Check: the first rows must say ok. Rows starting "differs" are people whose two copies are not equal today
-- (rounding aside); open Targets, correct the number and save.
select 'function ' || proname as item, 'ok' as detail from pg_proc where proname in ('kpi_targets_admin_save', 'mlr_digital_sums', 'kpi_target_sync')
union all
select 'trigger ' || tgname, 'ok' from pg_trigger where tgname in ('kpi_targets_sync', 'kpi_revenue_roles_sync', 'mlr_targets_audit')
union all
select 'differs: ' || e.name || ' ' || to_char(m.month, 'Mon YYYY'), 'My KPIs ' || t.target || ', Marketing Led Revenue ' || m.target_crore
  from public.mlr_targets m
  join public.employees e on e.enroll = m.enroll and e.active and e.function_key <> 'digital'
  join public.kpi_defs d on d.enroll = m.enroll and d.is_revenue and d.active
  join public.kpi_targets t on t.enroll = d.enroll and t.code = d.code and t.month = m.month
 where abs(t.target - m.target_crore) > 0.01;
