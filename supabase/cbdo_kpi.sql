-- ---------------------------------------------------------------------------
-- The CBDO's own KPIs, as HR's KPI sheet has them (My KPIs → CBDO's KPI, cbdokpi.js).
-- One row a month: head = employee and supervisor details, rows = one entry per KPI.
--
-- Read and submit: the CBDO, the System Admin and Strategic Planning. Nobody else, guests included.
--   The CBDO gives the actual, evidence and data source while the month is open for KPI reporting.
--   System Admin and Strategic Planning can also change the KPIs, weights and targets, and enter the
--   supervisor's achievement, for any month from the first KPI month up to now.
-- Changes go only through cbdo_kpi_save, and the audit log keeps who and when.
--
-- The KPIs themselves are not in this file: a private script adds them.
-- Run after report_deadlines.sql. Safe to run more than once.
-- ---------------------------------------------------------------------------
create table if not exists public.cbdo_kpi (
  id         text primary key check (id ~ '^\d{4}-(0[1-9]|1[0-2])$'),   -- the month, 2026-12
  head       jsonb not null default '{}'::jsonb,
  rows       jsonb not null check (jsonb_typeof(rows) = 'array'),
  updated_by text,
  updated_at timestamptz not null default clock_timestamp()
);

create or replace function app.cbdo_kpi_access() returns boolean
language sql stable security definer set search_path = public, app as $$
  select coalesce(app.my_enroll() not like 'guest:%'
     and (app.is_sp_or_admin() or (app.my_fn() = 'cbdo' and app.my_role() = 'leadership')), false)
$$;

alter table public.cbdo_kpi enable row level security;
drop policy if exists cbdokpi_read on public.cbdo_kpi;
create policy cbdokpi_read on public.cbdo_kpi for select to authenticated using ((select app.cbdo_kpi_access()));
revoke all on public.cbdo_kpi from anon, authenticated;
grant select on public.cbdo_kpi to authenticated;
drop trigger if exists cbdo_kpi_audit on public.cbdo_kpi;
create trigger cbdo_kpi_audit after insert or update or delete on public.cbdo_kpi for each row execute function app.audit();

-- p_month '2026-12'; p_rows [{ code, actual, evidence, source, ... }]; p_seen = updated_at of the version on the
-- person's screen (null when the month had none), so two people never overwrite each other unseen.
create or replace function public.cbdo_kpi_save(p_month text, p_head jsonb, p_rows jsonb, p_seen timestamptz default null)
returns public.cbdo_kpi
language plpgsql security definer set search_path = public, app as $$
declare
  v_full boolean := app.is_sp_or_admin();
  v_day  date;
  v_why  text;
  v_cur  public.cbdo_kpi;
  v_base public.cbdo_kpi;
  v_out  jsonb := '[]'::jsonb;
  v_seen text[] := '{}';
  v_wt   numeric := 0;
  r jsonb; o jsonb; n jsonb; k text; v text; x numeric;
begin
  if not app.cbdo_kpi_access() then raise exception 'Only the CBDO, the System Admin and Strategic Planning can submit these KPIs.'; end if;
  if p_month is null or p_month !~ '^\d{4}-(0[1-9]|1[0-2])$' then raise exception 'Choose a month.'; end if;
  v_day := (p_month || '-01')::date;
  if v_full then
    if v_day > date_trunc('month', now() at time zone 'Asia/Dhaka')::date then raise exception 'That month has not started yet.'; end if;
    if v_day < app.kpi_first_month() then raise exception 'KPI reporting starts with %.', to_char(app.kpi_first_month(), 'FMMonth YYYY'); end if;
  else
    v_why := app.kpi_report_month_block(v_day);
    if v_why <> '' then raise exception '%', v_why; end if;
  end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) not between 1 and 30 then raise exception 'There are no KPIs to save.'; end if;

  perform pg_advisory_xact_lock(hashtext('cbdo_kpi'));
  select * into v_cur from public.cbdo_kpi where id = p_month;
  if v_cur.updated_at is distinct from p_seen then
    raise exception 'Someone else saved this month after you opened it. Press Refresh to see their figures.';
  end if;
  v_base := v_cur;
  if v_base.id is null then select * into v_base from public.cbdo_kpi where id < p_month order by id desc limit 1; end if;
  if not v_full then
    if v_base.id is null then raise exception 'The KPIs are not set up yet. Ask the System Admin.'; end if;
    if jsonb_array_length(p_rows) <> jsonb_array_length(v_base.rows) then raise exception 'The list of KPIs has changed. Press Refresh.'; end if;
  end if;

  for r in select value from jsonb_array_elements(p_rows) loop
    if jsonb_typeof(r) <> 'object' or coalesce(r->>'code', '') !~ '^[A-Za-z0-9_-]{1,20}$' or r->>'code' = any(v_seen) then raise exception 'A KPI in the list is not valid. Press Refresh.'; end if;
    v_seen := v_seen || (r->>'code');
    o := (select value from jsonb_array_elements(coalesce(v_base.rows, '[]'::jsonb)) where value->>'code' = r->>'code' limit 1);
    if v_full then
      n := jsonb_build_object('code', r->>'code');
      foreach k in array array['objective','bsc','name','direction','srf','uom','charter','driver'] loop
        v := btrim(coalesce(r->>k, ''));
        if char_length(v) > 2000 then raise exception 'A text is too long (2,000 letters at most).'; end if;
        n := n || jsonb_build_object(k, v);
      end loop;
      if n->>'name' = '' then raise exception 'Every KPI needs a name.'; end if;
      if n->>'direction' not in ('Max', 'Min') then raise exception '%: the KPI direction is Max or Min.', n->>'name'; end if;
      foreach k in array array['weight','target','benchmark'] loop
        begin x := nullif(btrim(coalesce(r->>k, '')), '')::numeric; exception when others then raise exception '%: % is not a number.', n->>'name', k; end;
        if x < 0 or x > 1e12 or x = 'NaN' then raise exception '%: % is not valid.', n->>'name', k; end if;
        if k = 'weight' and coalesce(x, 0) <= 0 or k = 'target' and coalesce(x, 0) <= 0 then raise exception '%: % must be more than 0.', n->>'name', k; end if;
        n := n || jsonb_build_object(k, x);
      end loop;
    else
      if o is null then raise exception 'The list of KPIs has changed. Press Refresh.'; end if;
      n := o - array['actual','evidence','source','sup','by','at'];
    end if;
    v_wt := v_wt + (n->>'weight')::numeric;
    foreach k in array array['evidence','source'] loop
      v := btrim(coalesce(r->>k, ''));
      if char_length(v) > 2000 then raise exception '%: a text is too long (2,000 letters at most).', n->>'name'; end if;
      n := n || jsonb_build_object(k, v);
    end loop;
    foreach k in array array['actual','sup'] loop
      if k = 'sup' and not v_full then
        x := case when v_cur.id is null then null else (o->>'sup')::numeric end;   -- the supervisor's figure stays as it is
      else
        begin x := nullif(btrim(coalesce(r->>k, '')), '')::numeric; exception when others then raise exception '%: enter a number.', n->>'name'; end;
        if abs(x) > 1e12 or x = 'NaN' or x < 0 then raise exception '%: enter a number of 0 or more.', n->>'name'; end if;
      end if;
      n := n || jsonb_build_object(k, x);
    end loop;
    if n->>'sup' is not null and n->>'actual' is null then raise exception '%: enter the actual before the supervisor''s achievement.', n->>'name'; end if;
    if n->>'actual' is not null then
      if v_cur.id is not null and (o->>'actual')::numeric is not distinct from (n->>'actual')::numeric then
        n := n || jsonb_build_object('by', o->>'by', 'at', o->>'at');
      else n := n || jsonb_build_object('by', app.my_enroll(), 'at', now()); end if;
    end if;
    v_out := v_out || jsonb_build_array(n);
  end loop;
  if round(v_wt, 4) <> 100 then raise exception 'The weights add up to %. They must add up to 100.', trim_scale(v_wt); end if;

  if v_full and p_head is not null and jsonb_typeof(p_head) = 'object' then
    n := coalesce(v_base.head, '{}'::jsonb);
    foreach k in array array['unit','department','supervisor_id','supervisor'] loop
      if p_head ? k then n := n || jsonb_build_object(k, left(btrim(coalesce(p_head->>k, '')), 200)); end if;
    end loop;
  else n := coalesce(v_base.head, '{}'::jsonb); end if;

  insert into public.cbdo_kpi as t (id, head, rows, updated_by, updated_at) values (p_month, n, v_out, app.my_enroll(), clock_timestamp())
  on conflict (id) do update set head = excluded.head, rows = excluded.rows, updated_by = excluded.updated_by, updated_at = excluded.updated_at
  returning * into v_cur;
  return v_cur;
end $$;

revoke execute on function app.cbdo_kpi_access() from public, anon;
grant execute on function app.cbdo_kpi_access() to authenticated;
revoke execute on function public.cbdo_kpi_save(text, jsonb, jsonb, timestamptz) from public, anon;
grant execute on function public.cbdo_kpi_save(text, jsonb, jsonb, timestamptz) to authenticated;
notify pgrst, 'reload schema';
