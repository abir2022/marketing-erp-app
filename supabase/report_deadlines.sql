-- ===========================================================================
-- Extended deadlines for KPIs and Marketing Led Revenue.
-- Run once in Supabase → SQL Editor, after mlr.sql, kpi_from_mlr.sql and
-- kpi_first_month.sql. Safe to run again. If one of those files is ever run
-- again, run this one again after it.
--
-- Normal rules (unchanged when nothing is extended):
--   Marketing Led Revenue: opens on the 27th, due by the 28th; later is marked
--     late; closes when the next month opens on the 27th.
--   KPIs: open on the reporting day (27) until the day before it next month.
-- The System Admin may move the last day of one month, for everyone:
--   * nothing sent up to that day is late,
--   * the month stays open up to and including that day, next to the new month.
-- Reports already sent are re-marked late or on time to match.
-- ===========================================================================

create table if not exists public.report_deadlines (
  id      text generated always as (kind || ':' || extract(year from month)::int::text || '-' || extract(month from month)::int::text) stored,   -- for the audit log
  kind    text not null check (kind in ('kpi', 'mlr')),
  month   date not null check (extract(day from month) = 1),
  due     date not null,
  note    text check (char_length(note) <= 300),
  set_by  text,
  set_at  timestamptz not null default now(),
  primary key (kind, month)
);
alter table public.report_deadlines enable row level security;
drop policy if exists report_deadlines_read on public.report_deadlines;
create policy report_deadlines_read on public.report_deadlines for select to authenticated using (app.my_enroll() is not null);
revoke all on public.report_deadlines from anon, authenticated;
grant select on public.report_deadlines to authenticated;   -- changes only through report_deadline_set
drop trigger if exists report_deadlines_audit on public.report_deadlines;
create trigger report_deadlines_audit after insert or update or delete on public.report_deadlines
  for each row execute function app.audit();

-- The normal last day of a month's report
create or replace function app.report_normal_due(p_kind text, p_month date) returns date
language sql stable security definer set search_path = public, app as $$
  select case when p_kind = 'mlr' then p_month + 27
              else (p_month + interval '1 month')::date + app.kpi_open_day() - 2 end
$$;
-- Is this month kept open today by an extension?
create or replace function app.report_extended(p_kind text, p_month date) returns boolean
language sql stable security definer set search_path = public, app as $$
  select exists (select 1 from public.report_deadlines d
                  where d.kind = p_kind and d.month = p_month and d.due >= (now() at time zone 'Asia/Dhaka')::date)
$$;
-- The last day a Marketing Led Revenue report is on time
create or replace function app.mlr_due(p_month date) returns date
language sql stable security definer set search_path = public, app as $$
  select greatest(p_month + 27, (select d.due from public.report_deadlines d where d.kind = 'mlr' and d.month = p_month))
$$;
-- The month a new submission is for: the one asked for when it is extended, otherwise the open month
create or replace function app.mlr_submit_month(p_month date) returns date
language sql stable security definer set search_path = public, app as $$
  select case when app.report_extended('mlr', p_month) and p_month < app.mlr_report_month() then p_month else app.mlr_report_month() end
$$;

-- KPIs: an extended month is not closed yet
create or replace function app.kpi_month_closed(p_month date) returns boolean
language sql stable security definer set search_path = public, app as $$
  select p_month < app.kpi_open_month() and not app.report_extended('kpi', p_month)
$$;

-- Same as in kpi_first_month.sql, plus: an extended month may be reported until its new last day.
create or replace function app.kpi_report_month_block(p_month date) returns text
language plpgsql stable security definer set search_path = public, app as $$
declare
  v_open  date := app.kpi_open_month();
  v_cur   date := date_trunc('month', now() at time zone 'Asia/Dhaka')::date;
  v_day   integer := app.kpi_open_day();
  v_first date := app.kpi_first_month();
  v_lock  boolean := coalesce((select s.lock_previous_month from public.kpi_settings s where s.id = 1), true);
begin
  if p_month is null or p_month <> date_trunc('month', p_month)::date then return 'Choose a month'; end if;
  if p_month < v_first then
    return 'KPI reporting starts with ' || to_char(v_first, 'FMMonth YYYY') || '. Nothing can be reported for an earlier month.';
  end if;
  if p_month < v_open and app.report_extended('kpi', p_month) then return ''; end if;
  if coalesce(app.my_role(), '') = 'admin' then
    if p_month > v_cur or p_month < (v_open - interval '1 month')::date then return 'That month is closed for reporting.'; end if;
    return '';
  end if;
  if p_month > v_open then
    return 'Reporting for ' || to_char(p_month, 'FMMonth YYYY') || ' opens on ' || v_day || ' ' || to_char(p_month, 'FMMonth YYYY') || '.';
  end if;
  if p_month = v_open then return ''; end if;
  if not v_lock and p_month = (v_open - interval '1 month')::date then return ''; end if;
  return 'KPIs for a month that has ended are locked. Add the correction to this month''s report, or ask the System Admin.';
end $$;

-- Marketing Led Revenue: two lines of mlr_submit change; the rest of the function stays exactly as it is.
do $$
declare
  v_def text := pg_get_functiondef('public.mlr_submit(date, jsonb, text)'::regprocedure);
  a1 text := 'v_month date := app.mlr_report_month();';
  b1 text := 'v_month date := app.mlr_submit_month(p_month);';
  a2 text := 'v_today > (v_month + interval ''27 days'')::date';
  b2 text := 'v_today > app.mlr_due(v_month)';
begin
  if position(b1 in v_def) = 0 then
    if position(a1 in v_def) = 0 then raise exception 'mlr_submit is not the expected version: run mlr.sql first, then this file'; end if;
    v_def := replace(v_def, a1, b1);
  end if;
  if position(b2 in v_def) = 0 then
    if position(a2 in v_def) = 0 then raise exception 'mlr_submit is not the expected version: run mlr.sql first, then this file'; end if;
    v_def := replace(v_def, a2, b2);
  end if;
  execute v_def;
end $$;

-- Set a month's last day, or put it back to normal (p_due empty). System Admin only.
create or replace function public.report_deadline_set(p_kind text, p_month date, p_due date, p_note text default null)
returns date
language plpgsql security definer set search_path = public, app as $$
declare
  v_today  date := (now() at time zone 'Asia/Dhaka')::date;
  v_first  date;
  v_normal date;
begin
  if coalesce(app.my_role(), '') <> 'admin' or coalesce(app.my_enroll(), 'guest:') like 'guest:%' then
    raise exception 'Only the System Admin can change a deadline';
  end if;
  if p_kind is null or p_kind not in ('kpi', 'mlr') then raise exception 'Choose KPIs or Marketing Led Revenue'; end if;
  if p_month is null or extract(day from p_month) <> 1 then raise exception 'Choose a month'; end if;
  if p_due is null then
    delete from public.report_deadlines where kind = p_kind and month = p_month;
  else
    v_first := case when p_kind = 'kpi' then app.kpi_first_month() else date '2026-11-01' end;
    v_normal := app.report_normal_due(p_kind, p_month);
    if p_month < v_first then raise exception 'Reporting starts with %', to_char(v_first, 'FMMonth YYYY'); end if;
    if p_month > date_trunc('month', v_today)::date then raise exception 'That month has not started yet'; end if;
    if p_due < v_today then raise exception 'The new deadline cannot be in the past'; end if;
    if p_due <= v_normal then raise exception 'The normal deadline is %. Choose a later day.', to_char(v_normal, 'FMDD FMMonth YYYY'); end if;
    if p_due > v_today + 92 then raise exception 'Choose a day within the next three months'; end if;
    insert into public.report_deadlines as d (kind, month, due, note, set_by, set_at)
    values (p_kind, p_month, p_due, nullif(trim(p_note), ''), app.my_enroll(), now())
    on conflict (kind, month) do update set due = excluded.due, note = excluded.note, set_by = excluded.set_by, set_at = now();
  end if;
  if p_kind = 'mlr' and p_month >= date '2026-12-01' then
    -- a resubmission keeps its own mark unless the new deadline clears it: its first sending date is no longer stored
    update public.mlr_reports r set late = x.late
      from (select id, (submitted_at at time zone 'Asia/Dhaka')::date > app.mlr_due(p_month) as late from public.mlr_reports where month = p_month) x
     where x.id = r.id and r.late is distinct from x.late and (r.round = 0 or not x.late);
  end if;
  return p_due;
end $$;

revoke execute on function public.report_deadline_set(text, date, date, text) from public, anon;
grant execute on function public.report_deadline_set(text, date, date, text) to authenticated;
revoke execute on function app.report_normal_due(text, date), app.report_extended(text, date), app.mlr_due(date), app.mlr_submit_month(date) from public, anon;
grant execute on function app.report_normal_due(text, date), app.report_extended(text, date), app.mlr_due(date), app.mlr_submit_month(date) to authenticated;

-- Check: every row must say yes
select 'table' as item, case when to_regclass('public.report_deadlines') is not null then 'yes' else 'NO' end as ready
union all select 'KPIs follow the extension', case when pg_get_functiondef('app.kpi_report_month_block(date)'::regprocedure) like '%report_extended%' then 'yes' else 'NO' end
union all select 'Marketing Led Revenue follows the extension', case when pg_get_functiondef('public.mlr_submit(date, jsonb, text)'::regprocedure) like '%mlr_submit_month%mlr_due%' then 'yes' else 'NO' end;
