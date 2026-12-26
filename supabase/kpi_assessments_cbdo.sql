-- MAYA group 3: the CBDO may rate anyone in Marketing (not only direct reports).
-- Run once in the Supabase SQL editor, after kpi_assessments.sql. Safe to run again.
-- Changes two things and nothing else:
--   1. kpi_assessment_save: a person's supervisor, the CBDO, or an admin may rate them
--      (before: supervisor or admin). Everything else is unchanged: nobody rates
--      themself, this month or last only, locked months are refused, 1-5 each.
--   2. The read rule on kpi_assessments also lets the CBDO read ratings, so MAYA can
--      show "replaces 3.8 from <name>" before the CBDO overwrites a rating.

create or replace function public.kpi_assessment_save(p_enroll text, p_month date, p_ratings jsonb, p_note text default null)
returns numeric
language plpgsql security definer set search_path = public, app as $$
declare
  v_me    public.employees := app.me();
  v_today date := (now() at time zone 'Asia/Dhaka')::date;
  v_cur   date := date_trunc('month', v_today)::date;
  v_keys  text[] := array['quality','ownership','collaboration','communication','initiative'];
  k       text;
  v_n     numeric;
  v_sum   numeric := 0;
  v_score numeric;
  v_name  text;
begin
  if v_me.enroll is null or v_me.enroll like 'guest:%' then raise exception 'Only registered employees can rate'; end if;
  if p_enroll is null or p_enroll = v_me.enroll then raise exception 'You cannot rate yourself'; end if;
  if not exists (select 1 from public.employees e where e.enroll = p_enroll and e.active) then
    raise exception 'That person is not on the active team list';
  end if;
  if not (app.is_supervisor_of(p_enroll) or app.my_fn() = 'cbdo' or app.my_role() = 'admin') then
    raise exception 'Only the person''s supervisor or the CBDO can rate them';
  end if;
  if p_month is null or p_month <> date_trunc('month', p_month)::date then raise exception 'Choose a month'; end if;
  if p_month not in (v_cur, (v_cur - interval '1 month')::date) then raise exception 'A rating can be given only for this month or the last one'; end if;
  if exists (select 1 from public.kpi_approvals a where a.enroll = p_enroll and a.month = p_month and a.status = 'locked') then
    raise exception 'This month is locked. Ask Strategic Planning to reopen it.';
  end if;
  if p_ratings is null or jsonb_typeof(p_ratings) <> 'object' then raise exception 'Give all five ratings'; end if;

  foreach k in array v_keys loop
    if coalesce(p_ratings->>k, '') !~ '^[1-5]$' then raise exception 'Give each rating from 1 to 5'; end if;
    v_n := (p_ratings->>k)::numeric;
    v_sum := v_sum + v_n;
  end loop;
  v_score := round(v_sum / (5 * 5), 3);

  select e.name into v_name from public.employees e where e.enroll = p_enroll;
  insert into public.kpi_assessments(enroll, emp_name, month, ratings, score, note, rated_by, rated_at)
  values (p_enroll, v_name, p_month,
          jsonb_build_object('quality', (p_ratings->>'quality')::int, 'ownership', (p_ratings->>'ownership')::int,
                             'collaboration', (p_ratings->>'collaboration')::int, 'communication', (p_ratings->>'communication')::int,
                             'initiative', (p_ratings->>'initiative')::int),
          v_score, nullif(trim(coalesce(p_note, '')), ''), v_me.enroll, now())
  on conflict (enroll, month) do update
    set ratings = excluded.ratings, score = excluded.score, note = excluded.note,
        emp_name = excluded.emp_name, rated_by = excluded.rated_by, rated_at = now();
  return v_score;
end $$;

drop policy if exists kpias_read on public.kpi_assessments;
create policy kpias_read on public.kpi_assessments for select to authenticated using (
  enroll = app.my_enroll() or rated_by = app.my_enroll()
  or app.is_supervisor_of(enroll) or app.sees_all() or app.my_fn() = 'cbdo');

revoke execute on function public.kpi_assessment_save(text, date, jsonb, text) from public, anon;
grant execute on function public.kpi_assessment_save(text, date, jsonb, text) to authenticated;

-- Check: should show the CBDO rule in the function and the read policy
select 'save allows CBDO' as item, (position('my_fn() = ''cbdo''' in pg_get_functiondef('public.kpi_assessment_save(text, date, jsonb, text)'::regprocedure)) > 0)::text as detail
union all
select 'read policy allows CBDO', (position('cbdo' in coalesce(qual, '')) > 0)::text from pg_policies where tablename = 'kpi_assessments' and policyname = 'kpias_read';
