-- ---------------------------------------------------------------------------
-- Marketing Led Revenue target of the Networking, Partnership & BD team (function
-- 'bd'): the total of the Brand targets of the SBUs each person covers, the same
-- SBUs their achievement is added up from. Until now it was a small typed figure.
--
-- December 2026 to March 2027. My KPIs, Marketing Led Revenue and the automatic
-- KPI rows follow by themselves. Nobody else and no other KPI is changed. If an SBU
-- has no target in a month, nothing is saved and the message names it.
-- It is worked out once: run it again if a Brand target or their SBUs change.
-- Run after kpi_from_mlr.sql and targets_admin.sql. Safe to run more than once.
-- ---------------------------------------------------------------------------
do $$
declare
  p   record;
  m   date;
  gap text;
  tot numeric;
begin
  for p in
    select e.enroll, e.name, d.code,
           array(select case v.sbu when 'AKIJ Agro Feed Ltd.' then 'AAFL' when 'Akij Property Development Ltd.' then 'APDL' else v.sbu end
                   from public.mlr_cover v where v.enroll = e.enroll) as sbus
      from public.employees e
      join public.kpi_defs d on d.enroll = e.enroll and d.is_revenue and d.active
     where e.active and e.function_key = 'bd'
  loop
    if cardinality(p.sbus) = 0 then raise exception '% has no SBU in Marketing Led Revenue -> Edit coverage', p.name; end if;
    foreach m in array array['2026-12-01', '2027-01-01', '2027-02-01', '2027-03-01']::date[] loop
      select string_agg(x, ', ') into gap from unnest(p.sbus) x
       where not exists (select 1 from app.kpi_revenue_sbu(m) k where k.sbu = x and k.target > 0);
      if gap is not null then raise exception 'No Brand target in % for: %', to_char(m, 'Mon YYYY'), gap; end if;
      select round(sum(k.target), 2) into tot from app.kpi_revenue_sbu(m) k where k.sbu = any (p.sbus);
      insert into public.kpi_targets as t (enroll, code, month, target) values (p.enroll, p.code, m, tot)
      on conflict (enroll, code, month) do update set target = excluded.target, target_note = null, updated_at = now()
       where t.target is distinct from excluded.target;
    end loop;
  end loop;
end $$;

-- Check: the same total in both places for each month
select e.enroll, e.name, to_char(t.month, 'Mon YYYY') as month, t.target as my_kpis, g.target_crore as marketing_led_revenue,
       r.achievement, round(r.counted_pct * 100, 1) as achievement_pct
  from public.employees e
  join public.kpi_defs d on d.enroll = e.enroll and d.is_revenue and d.active
  join public.kpi_targets t on t.enroll = d.enroll and t.code = d.code
  left join public.mlr_targets g on g.enroll = e.enroll and g.month = t.month
  left join public.kpi_reports r on r.enroll = d.enroll and r.code = d.code and r.month = t.month
 where e.active and e.function_key = 'bd'
 order by e.name, t.month;
