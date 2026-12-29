-- ---------------------------------------------------------------------------
-- "First-Pass Approval Rate" is better when it is higher. For some people it was
-- saved as lower-is-better (Min), so a good result scored too low. This sets it
-- to higher-is-better (Max) on the KPI and on reports already sent; the score of
-- those reports is worked out again by the database. Targets, achievements and
-- approvals are not touched, and a locked month is left as it is.
-- Safe to run more than once.
-- ---------------------------------------------------------------------------
begin;
update public.kpi_defs set direction = 'Max'
 where name ilike '%first-pass%approval rate%' and direction = 'Min';

update public.kpi_reports r set direction = 'Max'
 where r.kpi_name ilike '%first-pass%approval rate%' and r.direction = 'Min'
   and not exists (select 1 from public.kpi_approvals a
                    where a.enroll = r.enroll and a.kpi_code = r.code and a.month = r.month and a.status = 'locked');
commit;

-- Check: every row should say Max
select d.enroll, d.emp_name, d.code, d.direction as kpi, r.month, r.direction as report, t.target,
       r.achievement, round(r.counted_pct * 100, 1) as achievement_pct, round(r.weighted * 100, 1) as score_pct
  from public.kpi_defs d
  left join public.kpi_reports r on r.enroll = d.enroll and r.code = d.code
  left join public.kpi_targets t on t.enroll = d.enroll and t.code = d.code and t.month = coalesce(r.month, date '2026-12-01')
 where d.name ilike 'first-pass approval rate%'
 order by d.enroll, r.month;
