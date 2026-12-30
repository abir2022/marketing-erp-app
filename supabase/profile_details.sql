-- Role Profile and Job Description of each employee. Both are optional.
-- Run once in the Supabase SQL Editor, after people_profiles.sql. Safe to run again.
--
-- Read: the person, their supervisor, their team, Strategic Planning,
--       oversight / leadership and the System Admin (the same people the app shows it to).
-- Write: the person's own, and the System Admin everyone's. Only the System Admin can delete a record.
--        The audit log keeps who changed it and when.
create table if not exists public.employee_details (
  enroll          text primary key references public.employees(enroll) on update cascade on delete cascade,
  role_profile    text check (char_length(role_profile) <= 20000),
  job_description text check (char_length(job_description) <= 20000),
  updated_at      timestamptz not null default now()
);
-- The signed-in person's team: their function; for Brand, the people on the same brands
-- (a Brand lead: the whole function). The app uses the same rule (myTeamPeople).
create or replace function app.on_my_team(p_enroll text) returns boolean
language sql stable security definer set search_path = public, app as $$
  select coalesce(app.fn_of(p_enroll) = app.my_fn() and (app.my_fn() <> 'brand' or app.my_role() = 'lead' or exists (
    select 1 from public.docs d, jsonb_array_elements(d.data->'sbus') r
     where d.key = 'brand' and r->'custodianIds' ? p_enroll and app.gateway_is_mine(r->'custodianIds'))), false)
$$;
revoke execute on function app.on_my_team(text) from public, anon;
grant execute on function app.on_my_team(text) to authenticated;

alter table public.employee_details enable row level security;
drop policy if exists ed_read   on public.employee_details;
drop policy if exists ed_insert on public.employee_details;
drop policy if exists ed_update on public.employee_details;
drop policy if exists ed_delete on public.employee_details;
create policy ed_read on public.employee_details for select to authenticated using (
  (select app.my_enroll()) not like 'guest:%' and (
    enroll = (select app.my_enroll()) or (select app.sees_all()) or (select app.my_fn()) = 'sp'
    or app.on_my_team(enroll) or app.is_supervisor_of(enroll)));
create policy ed_insert on public.employee_details for insert to authenticated with check (
  (select app.my_role()) = 'admin' or (enroll = (select app.my_enroll()) and (select app.my_enroll()) not like 'guest:%'));
create policy ed_update on public.employee_details for update to authenticated
  using ((select app.my_role()) = 'admin' or (enroll = (select app.my_enroll()) and (select app.my_enroll()) not like 'guest:%'))
  with check ((select app.my_role()) = 'admin' or (enroll = (select app.my_enroll()) and (select app.my_enroll()) not like 'guest:%'));
create policy ed_delete on public.employee_details for delete to authenticated using ((select app.my_role()) = 'admin');
drop trigger if exists employee_details_audit on public.employee_details;
create trigger employee_details_audit after insert or update or delete on public.employee_details
  for each row execute function app.audit();
revoke all on public.employee_details from anon;
grant select, insert, update, delete on public.employee_details to authenticated;

select 'Everyone can add their own Role Profile and JD' as item,
       case when count(*) = 2 then 'ready' else 'NOT READY' end as result, (select count(*) from public.employee_details) as filled_so_far
  from pg_policies where tablename = 'employee_details' and policyname in ('ed_insert', 'ed_update') and with_check like '%my_enroll%';
