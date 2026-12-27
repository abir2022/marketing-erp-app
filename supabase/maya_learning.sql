-- ===========================================================================
-- MAYA learns (group 5). Run after supabase/maya.sql, maya_alerts.sql and
-- kpi_approvals.sql (it uses app.is_sp_or_admin()). Safe to run twice.
--   A. Unanswered questions get an outcome: open / answered / linked / ignored.
--      Admins and Strategic Planning work the list; each person can read their
--      own questions (so MAYA can tell them when one gets an answer).
--   B. The policy library (sections, and questions linked to sections).
--   C. Two new MAYA alert kinds: the weekly note and "answers to your questions".
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- A. Question outcomes
-- ---------------------------------------------------------------------------
alter table public.maya_questions add column if not exists qkey text check (char_length(qkey) <= 300);
alter table public.maya_questions add column if not exists status text not null default 'open';
alter table public.maya_questions add column if not exists settled_by text;
alter table public.maya_questions add column if not exists settled_at timestamptz;
alter table public.maya_questions add column if not exists answer_id bigint references public.maya_answers(id) on delete set null;
alter table public.maya_questions add column if not exists policy_id bigint;
alter table public.maya_questions add column if not exists policy_heading text check (char_length(policy_heading) <= 300);
alter table public.maya_questions drop constraint if exists maya_questions_status_check;
alter table public.maya_questions add constraint maya_questions_status_check check (status in ('open', 'answered', 'linked', 'ignored'));
create index if not exists maya_questions_qkey on public.maya_questions (qkey);
create index if not exists maya_questions_mine on public.maya_questions (enroll, settled_at desc);

-- Wordings an editor told MAYA to ignore: the same wording asked again is logged as ignored.
create table if not exists public.maya_ignored (
  qkey        text primary key check (char_length(qkey) between 1 and 300),
  question    text check (char_length(question) <= 300),
  created_by  text default app.my_enroll(),
  created_at  timestamptz not null default now()
);
alter table public.maya_ignored enable row level security;
drop policy if exists mi_read   on public.maya_ignored;
drop policy if exists mi_insert on public.maya_ignored;
drop policy if exists mi_delete on public.maya_ignored;
create policy mi_read   on public.maya_ignored for select to authenticated using (app.is_sp_or_admin());
create policy mi_insert on public.maya_ignored for insert to authenticated with check (app.is_sp_or_admin());
create policy mi_delete on public.maya_ignored for delete to authenticated using (app.is_sp_or_admin());
grant select, insert, delete on public.maya_ignored to authenticated;

-- Runs as its owner, so anyone's insert can check the ignore list without reading it.
create or replace function app.maya_q_ignored() returns trigger
language plpgsql security definer set search_path = public, app as $$
begin
  if new.qkey is not null and exists (select 1 from public.maya_ignored i where i.qkey = new.qkey) then
    new.status := 'ignored';
  end if;
  return new;
end $$;
drop trigger if exists maya_q_ignored on public.maya_questions;
create trigger maya_q_ignored before insert on public.maya_questions
  for each row execute function app.maya_q_ignored();

-- Rules: log your own (open, or ignored by the trigger); read your own, or all as an editor;
-- editors settle questions; only admins delete.
drop policy if exists maya_q_insert on public.maya_questions;
create policy maya_q_insert on public.maya_questions for insert to authenticated
  with check (enroll is not distinct from app.my_enroll() and status in ('open', 'ignored')
              and settled_by is null and settled_at is null and answer_id is null and policy_id is null);
drop policy if exists maya_q_read on public.maya_questions;
create policy maya_q_read on public.maya_questions for select to authenticated
  using (app.is_sp_or_admin() or enroll = app.my_enroll());
drop policy if exists maya_q_settle on public.maya_questions;
create policy maya_q_settle on public.maya_questions for update to authenticated
  using (app.is_sp_or_admin()) with check (app.is_sp_or_admin());
grant update (status, settled_by, settled_at, answer_id, policy_id, policy_heading) on public.maya_questions to authenticated;

-- ---------------------------------------------------------------------------
-- B. The policy library: text sections only (no files are stored)
--    Readers per policy: 'all' = everyone signed in, 'staff' = not a guest,
--    'editors' = the System Admin and Strategic Planning. Editors write.
-- ---------------------------------------------------------------------------
create table if not exists public.maya_policies (
  id            bigint generated always as identity primary key,
  title         text not null check (char_length(title) between 2 and 200),
  owner         text check (char_length(owner) <= 200),
  version       text not null check (char_length(version) between 1 and 40),
  effective_on  date not null,
  audience      text not null default 'all' check (audience in ('all', 'staff', 'editors')),
  created_by    text default app.my_enroll(),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create table if not exists public.maya_policy_sections (
  id         bigint generated always as identity primary key,
  policy_id  bigint not null references public.maya_policies(id) on delete cascade,
  ord        int not null,
  heading    text not null check (char_length(heading) <= 300),
  body       text not null check (char_length(body) <= 8000)
);
create index if not exists maya_policy_sections_policy on public.maya_policy_sections (policy_id, ord);
create table if not exists public.maya_policy_links (
  id          bigint generated always as identity primary key,
  policy_id   bigint not null references public.maya_policies(id) on delete cascade,
  heading     text not null check (char_length(heading) <= 300),
  qkey        text not null check (char_length(qkey) <= 300),
  question    text not null check (char_length(question) <= 300),
  created_by  text default app.my_enroll(),
  created_at  timestamptz not null default now(),
  unique (policy_id, qkey)
);

alter table public.maya_questions drop constraint if exists maya_questions_policy_fk;
alter table public.maya_questions add constraint maya_questions_policy_fk
  foreign key (policy_id) references public.maya_policies(id) on delete set null;

create or replace function app.can_read_policy(p_audience text) returns boolean
language sql stable security definer set search_path = public, app as $$
  select coalesce(case p_audience
    when 'all'     then app.my_enroll() is not null
    when 'staff'   then app.my_enroll() is not null and app.my_enroll() not like 'guest:%'
    when 'editors' then app.is_sp_or_admin()
    else false end, false)
$$;
create or replace function app.can_read_policy_id(p_id bigint) returns boolean
language sql stable security definer set search_path = public, app as $$
  select coalesce((select app.can_read_policy(p.audience) from public.maya_policies p where p.id = p_id), false)
$$;
grant execute on function app.can_read_policy(text) to authenticated;
grant execute on function app.can_read_policy_id(bigint) to authenticated;

alter table public.maya_policies        enable row level security;
alter table public.maya_policy_sections enable row level security;
alter table public.maya_policy_links    enable row level security;

drop policy if exists mp_read  on public.maya_policies;
drop policy if exists mp_write on public.maya_policies;
create policy mp_read  on public.maya_policies for select to authenticated using (app.can_read_policy(audience));
create policy mp_write on public.maya_policies for all    to authenticated using (app.is_sp_or_admin()) with check (app.is_sp_or_admin());

drop policy if exists mps_read  on public.maya_policy_sections;
drop policy if exists mps_write on public.maya_policy_sections;
create policy mps_read  on public.maya_policy_sections for select to authenticated using (app.can_read_policy_id(policy_id));
create policy mps_write on public.maya_policy_sections for all    to authenticated using (app.is_sp_or_admin()) with check (app.is_sp_or_admin());

drop policy if exists mpl_read  on public.maya_policy_links;
drop policy if exists mpl_write on public.maya_policy_links;
create policy mpl_read  on public.maya_policy_links for select to authenticated using (app.can_read_policy_id(policy_id));
create policy mpl_write on public.maya_policy_links for all    to authenticated using (app.is_sp_or_admin()) with check (app.is_sp_or_admin());

grant select, insert, update, delete on public.maya_policies, public.maya_policy_sections, public.maya_policy_links to authenticated;

-- ---------------------------------------------------------------------------
-- C. Two new MAYA alert kinds (needs supabase/maya_alerts.sql):
--    'learn' = the weekly unanswered-questions note, 'answered' = your question has an answer.
--    maya_alerts.sql declared the kind checks inline, so Postgres named them <table>_kind_check.
-- ---------------------------------------------------------------------------
alter table public.maya_alerts      drop constraint if exists maya_alerts_kind_check;
alter table public.maya_alert_mutes drop constraint if exists maya_alert_mutes_kind_check;
alter table public.maya_alerts      add constraint maya_alerts_kind_check
  check (kind in ('brief', 'deadline', 'kpi', 'team', 'figures', 'learn', 'answered'));
alter table public.maya_alert_mutes add constraint maya_alert_mutes_kind_check
  check (kind in ('brief', 'deadline', 'kpi', 'team', 'figures', 'learn', 'answered'));

-- Check
select tablename, policyname, cmd from pg_policies
 where tablename in ('maya_questions', 'maya_ignored', 'maya_policies', 'maya_policy_sections', 'maya_policy_links')
 order by tablename, policyname;
