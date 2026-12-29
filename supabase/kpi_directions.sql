-- ---------------------------------------------------------------------------
-- Corrects KPIs that were saved the wrong way round, on the KPI and on reports
-- already sent (the database works their score out again):
--   * First-Pass Approval Rate            -> higher is better (Max)
--   * Delivery measured in days           -> lower is better (Min)
--   * Brand communication expenses        -> lower is better (Min)
-- Two delivery KPIs had "7%" where 7 days was meant: unit and targets become 7.
-- Any report already sent for those two is converted the same way. Approvals are
-- not touched, and a locked month is left as it is. Safe to run more than once.
-- ---------------------------------------------------------------------------
do $$
declare f record;
begin
  for f in
    select enroll, code,
           case when name ilike '%first-pass%approval rate%' then 'Max' else 'Min' end as dir,
           (uom = '%' and name ilike '%days on-time%') as to_days
      from public.kpi_defs
     where name ilike '%first-pass%approval rate%'
        or name ilike '%days on-time%delivery%'
        or (name ilike 'on-time creative delivery rate%' and uom = '#')
        or name ilike '%brand communication expenses%budget%'
  loop
    -- 0.07 (7%) becomes 7 days
    if f.to_days then
      update public.kpi_targets set target = target * 100
       where enroll = f.enroll and code = f.code and target < 1;
    end if;

    update public.kpi_defs set direction = f.dir, uom = case when f.to_days then '#' else uom end
     where enroll = f.enroll and code = f.code and (direction <> f.dir or f.to_days);

    update public.kpi_reports r
       set direction   = f.dir,
           uom         = case when f.to_days then '#' else r.uom end,
           target      = case when f.to_days and r.uom = '%' then r.target * 100 else r.target end,
           achievement = case when f.to_days and r.uom = '%' then r.achievement * 100 else r.achievement end
     where r.enroll = f.enroll and r.code = f.code and (r.direction <> f.dir or f.to_days)
       and not exists (select 1 from public.kpi_approvals a
                        where a.enroll = r.enroll and a.kpi_code = r.code and a.month = r.month and a.status = 'locked');
  end loop;
end $$;

-- Check: First-Pass rows say Max, all the others say Min
select d.enroll, d.emp_name, d.name, d.uom, d.direction as kpi, r.direction as report, t.target as december_target,
       r.achievement, round(r.counted_pct * 100, 1) as achievement_pct
  from public.kpi_defs d
  left join public.kpi_targets t on t.enroll = d.enroll and t.code = d.code and t.month = date '2026-12-01'
  left join public.kpi_reports r on r.enroll = d.enroll and r.code = d.code and r.month = date '2026-12-01'
 where d.name ilike 'first-pass approval rate%' or d.name ilike '%days on-time%delivery%'
    or (d.name ilike 'on-time creative delivery rate%' and d.uom = '#') or d.name ilike '%brand communication expenses%budget%'
 order by d.direction, d.enroll;
