-- ---------------------------------------------------------------------------
-- Faster access rules for Marketing Led Revenue and the Brand registers.
--
-- The first rules worked out "who approves each custodian of this brand?" again
-- for every register row, so for everyone except the System Admin the registers
-- stopped with "canceling statement due to statement timeout".
-- These rules work it out once per request. Who can read or change what does
-- not change.
--
-- The same rules are in mlr.sql. Run after mlr.sql. Safe to run more than once.
-- ---------------------------------------------------------------------------

-- The brands whose registers the signed-in person may use: every brand for the System Admin,
-- the brands they cover, and the brands of the custodians they approve.
create or replace function app.my_reg_sbus() returns setof text
language sql stable security definer set search_path = public, app as $$
  with me as materialized (
    select m.enroll, m.role from app.me() m where m.enroll is not null and m.enroll not like 'guest:%'),
  approved as materialized (
    select e.enroll from public.employees e, me
     where e.active and e.enroll <> me.enroll
       and exists (select 1 from public.mlr_cover c where c.enroll = e.enroll)
       and app.mlr_approver(e.enroll) = me.enroll)
  select s.sbu from public.mlr_sbus s, me where me.role = 'admin'
  union select c.sbu from public.mlr_cover c join me on me.enroll = c.enroll
  union select c.sbu from public.mlr_cover c join approved a on a.enroll = c.enroll
$$;
create or replace function app.mlr_reg_can(p_sbu text) returns boolean
language sql stable security definer set search_path = public, app as $$
  select coalesce(p_sbu in (select app.my_reg_sbus()), false)
$$;
-- The signed-in person's direct reports (the same function as in kpi_read_speed.sql).
create or replace function app.my_report_enrolls() returns setof text
language sql stable security definer set search_path = public, app as $$
  select t.enroll from public.employees t
   where t.active
     and coalesce(app.my_enroll(), 'guest:') not like 'guest:%'
     and app.norm_name(t.supervisor) <> ''
     and app.norm_name(t.supervisor) = app.norm_name((app.me()).name)
$$;
revoke execute on function app.my_reg_sbus(), app.my_report_enrolls() from public, anon;
grant execute on function app.my_reg_sbus(), app.my_report_enrolls() to authenticated;

drop policy if exists mlr_demarc_all    on public.mlr_demarc;
drop policy if exists mlr_campaigns_all on public.mlr_campaigns;
drop policy if exists mlr_offers_all    on public.mlr_offers;
drop policy if exists mlr_sbus_admin    on public.mlr_sbus;
drop policy if exists mlr_cover_read    on public.mlr_cover;
drop policy if exists mlr_cover_admin   on public.mlr_cover;
drop policy if exists mlr_targets_read  on public.mlr_targets;
drop policy if exists mlr_targets_admin on public.mlr_targets;
drop policy if exists mlr_reports_read  on public.mlr_reports;
drop policy if exists mlr_reports_admin on public.mlr_reports;
create policy mlr_demarc_all    on public.mlr_demarc    for all to authenticated using (sbu in (select app.my_reg_sbus())) with check (sbu in (select app.my_reg_sbus()));
create policy mlr_campaigns_all on public.mlr_campaigns for all to authenticated using (sbu in (select app.my_reg_sbus())) with check (sbu in (select app.my_reg_sbus()));
create policy mlr_offers_all    on public.mlr_offers    for all to authenticated using (sbu in (select app.my_reg_sbus())) with check (sbu in (select app.my_reg_sbus()));
create policy mlr_sbus_admin    on public.mlr_sbus    for all to authenticated using ((select app.my_role()) = 'admin') with check ((select app.my_role()) = 'admin');
create policy mlr_cover_read    on public.mlr_cover   for select to authenticated using ((select app.my_enroll()) not like 'guest:%');
create policy mlr_cover_admin   on public.mlr_cover   for all to authenticated using ((select app.my_role()) = 'admin') with check ((select app.my_role()) = 'admin');
create policy mlr_targets_read  on public.mlr_targets for select to authenticated using (
  enroll = (select app.my_enroll())
  or (select app.my_role()) in ('oversight', 'admin')
  or ((select app.my_role()) = 'leadership' and (select app.my_enroll()) not like 'guest:%')
  or ((select app.my_role()) = 'lead' and app.fn_of(enroll) = (select app.my_fn())));
create policy mlr_targets_admin on public.mlr_targets for all to authenticated using ((select app.my_role()) = 'admin') with check ((select app.my_role()) = 'admin');
create policy mlr_reports_read  on public.mlr_reports for select to authenticated using (
  (select app.my_enroll()) not like 'guest:%' and (
       (select app.my_role()) in ('oversight', 'admin', 'leadership')
    or (select app.my_fn()) = app.mlr_fn_of_gate(gate)
    or approver_enroll = (select app.my_enroll())
    or submitted_by in (select app.my_report_enrolls())));
create policy mlr_reports_admin on public.mlr_reports for delete to authenticated using ((select app.my_role()) = 'admin');

-- Check: ten rules are in place
select policyname as item, tablename as detail from pg_policies
 where policyname in ('mlr_demarc_all', 'mlr_campaigns_all', 'mlr_offers_all', 'mlr_sbus_admin', 'mlr_cover_read', 'mlr_cover_admin',
                      'mlr_targets_read', 'mlr_targets_admin', 'mlr_reports_read', 'mlr_reports_admin') order by 1;
