-- ===========================================================================
-- Request to submit (Marketing Led Revenue and KPIs). Run after supabase/schema.sql,
-- mlr.sql and kpi_approvals.sql (it uses app.my_enroll() and app.is_sp_or_admin()).
-- Safe to run twice.
--   * submit_requests:    one request for a month (message, guideline PDF, who it went to)
--   * submit_request_to:  one row per recipient (opened, reminded)
--   * bucket submit-guides: the guideline PDFs (private; recipients read their own request's)
--   The app no longer uploads PDFs: the guide is built in, and the email PDF is
--   guides/AR-MMS-submit-guide.pdf. pdf_path/pdf_name and the bucket stay, unused.
-- Senders ("editors") are the System Admin and Strategic Planning.
-- ===========================================================================

create table if not exists public.submit_requests (
  id          bigint generated always as identity primary key,
  month       date not null check (month = date_trunc('month', month)::date),
  message     text not null check (char_length(message) between 1 and 4000),
  pdf_path    text check (char_length(pdf_path) <= 300),
  pdf_name    text check (char_length(pdf_name) <= 200),
  audience    jsonb not null default '{}'::jsonb,
  created_by  text default app.my_enroll(),
  created_at  timestamptz not null default now(),
  closed_at   timestamptz
);
create index if not exists submit_requests_month on public.submit_requests (month);

create table if not exists public.submit_request_to (
  request_id   bigint not null references public.submit_requests(id) on delete cascade,
  enroll       text not null references public.employees(enroll) on delete cascade,
  seen_at      timestamptz,
  reminded_at  timestamptz,
  primary key (request_id, enroll)
);
create index if not exists submit_request_to_enroll on public.submit_request_to (enroll);

alter table public.submit_requests   enable row level security;
alter table public.submit_request_to enable row level security;

-- Requests: editors do everything; a recipient reads the requests sent to them.
drop policy if exists sr_read   on public.submit_requests;
drop policy if exists sr_insert on public.submit_requests;
drop policy if exists sr_update on public.submit_requests;
drop policy if exists sr_delete on public.submit_requests;
create policy sr_read   on public.submit_requests for select to authenticated
  using (app.is_sp_or_admin()
         or exists (select 1 from public.submit_request_to t where t.request_id = submit_requests.id and t.enroll = app.my_enroll()));
create policy sr_insert on public.submit_requests for insert to authenticated
  with check (app.is_sp_or_admin() and created_by is not distinct from app.my_enroll());
create policy sr_update on public.submit_requests for update to authenticated using (app.is_sp_or_admin()) with check (app.is_sp_or_admin());
create policy sr_delete on public.submit_requests for delete to authenticated using (app.is_sp_or_admin());
revoke update on public.submit_requests from authenticated;
grant select, insert, delete on public.submit_requests to authenticated;
grant update (pdf_path, pdf_name, closed_at) on public.submit_requests to authenticated;

-- Recipients: editors add, remind and remove; each person reads their own row and marks it opened.
drop policy if exists srt_read   on public.submit_request_to;
drop policy if exists srt_insert on public.submit_request_to;
drop policy if exists srt_update on public.submit_request_to;
drop policy if exists srt_delete on public.submit_request_to;
create policy srt_read   on public.submit_request_to for select to authenticated
  using (app.is_sp_or_admin() or enroll = app.my_enroll());
create policy srt_insert on public.submit_request_to for insert to authenticated with check (app.is_sp_or_admin());
create policy srt_update on public.submit_request_to for update to authenticated
  using (app.is_sp_or_admin() or enroll = app.my_enroll())
  with check (app.is_sp_or_admin() or enroll = app.my_enroll());
create policy srt_delete on public.submit_request_to for delete to authenticated using (app.is_sp_or_admin());
revoke update on public.submit_request_to from authenticated;
grant select, insert, delete on public.submit_request_to to authenticated;
grant update (seen_at, reminded_at) on public.submit_request_to to authenticated;

-- Only editors set reminded_at; only the recipient marks their own row opened.
create or replace function app.submit_to_guard() returns trigger
language plpgsql security definer set search_path = public, app as $$
begin
  if new.reminded_at is distinct from old.reminded_at and not app.is_sp_or_admin() then
    raise exception 'Only the System Admin and Strategic Planning send reminders';
  end if;
  if new.seen_at is distinct from old.seen_at and old.enroll is distinct from app.my_enroll() then
    raise exception 'Only the recipient marks a request as opened';
  end if;
  return new;
end $$;
drop trigger if exists submit_to_guard on public.submit_request_to;
create trigger submit_to_guard before update on public.submit_request_to
  for each row execute function app.submit_to_guard();

-- Tracking: which recipients of a request have any KPI row for its month. Senders only; it exists
-- because Strategic Planning cannot read every kpi_approvals row under that table's own rules.
create or replace function public.submit_request_kpi_done(p_request bigint) returns setof text
language sql stable security definer set search_path = public, app as $$
  select distinct t.enroll
    from public.submit_request_to t
    join public.submit_requests r on r.id = t.request_id
    join public.kpi_approvals k on k.enroll = t.enroll and k.month = r.month
   where t.request_id = p_request and app.is_sp_or_admin()
$$;
revoke all on function public.submit_request_kpi_done(bigint) from public, anon;
grant execute on function public.submit_request_kpi_done(bigint) to authenticated;

-- Live updates: a new request or reminder reaches the person's bell at once.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables
                     where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'submit_request_to') then
    alter publication supabase_realtime add table public.submit_request_to;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Guideline PDFs: private bucket, PDF only, 10 MB at most. Path: <request id>/<file name>.
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('submit-guides', 'submit-guides', false, 10485760, array['application/pdf'])
on conflict (id) do update set public = false, file_size_limit = 10485760, allowed_mime_types = array['application/pdf'];

-- An editor, or a recipient of the request named by the file's folder.
create or replace function app.can_read_guide(p_name text) returns boolean
language plpgsql stable security definer set search_path = public, app as $$
declare v_folder text := (storage.foldername(p_name))[1];
begin
  if app.is_sp_or_admin() then return true; end if;
  if v_folder is null or v_folder !~ '^[0-9]+$' then return false; end if;
  return exists (select 1 from public.submit_request_to t
                  where t.request_id = v_folder::bigint and t.enroll = app.my_enroll());
end $$;
revoke execute on function app.can_read_guide(text) from public, anon;
grant execute on function app.can_read_guide(text) to authenticated;
revoke execute on function app.submit_to_guard() from public, anon;

drop policy if exists submit_guides_read   on storage.objects;
drop policy if exists submit_guides_insert on storage.objects;
drop policy if exists submit_guides_delete on storage.objects;
create policy submit_guides_read   on storage.objects for select to authenticated
  using (bucket_id = 'submit-guides' and app.can_read_guide(name));
create policy submit_guides_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'submit-guides' and app.is_sp_or_admin());
create policy submit_guides_delete on storage.objects for delete to authenticated
  using (bucket_id = 'submit-guides' and app.is_sp_or_admin());

-- Check
select tablename, policyname, cmd from pg_policies
 where tablename in ('submit_requests', 'submit_request_to')
    or (tablename = 'objects' and policyname like 'submit_guides_%')
 order by tablename, policyname;
