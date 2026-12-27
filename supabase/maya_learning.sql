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

-- Check
select policyname, cmd from pg_policies where tablename in ('maya_questions', 'maya_ignored') order by tablename, policyname;
