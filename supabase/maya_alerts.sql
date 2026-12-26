-- ---------------------------------------------------------------------------
-- MAYA alerts (maya/alerts.js). MAYA works out each person's alerts in their
-- own browser when the MMS opens — morning brief, report and KPI deadlines,
-- the weekly team note, figure alerts — and keeps them here, so each alert
-- appears once per period on any device and shows in the bell's MAYA tab.
-- maya_alert_mutes holds the alert types a person has asked MAYA to stop.
-- Every row belongs to one person; nobody can read or write anyone else's.
-- Run after schema.sql. Safe to run more than once.
-- ---------------------------------------------------------------------------
create table if not exists public.maya_alerts (
  id          text primary key default gen_random_uuid()::text,
  to_enroll   text not null references public.employees(enroll) on delete cascade,
  key         text not null check (char_length(key) between 1 and 120),
  kind        text not null check (kind in ('brief', 'deadline', 'kpi', 'team', 'figures')),
  title       jsonb not null,
  body        jsonb,
  action      jsonb,
  created_at  timestamptz not null default now(),
  seen_at     timestamptz,
  unique (to_enroll, key)
);
create index if not exists maya_alerts_mine on public.maya_alerts (to_enroll, created_at desc);

create table if not exists public.maya_alert_mutes (
  enroll      text not null references public.employees(enroll) on delete cascade,
  kind        text not null check (kind in ('brief', 'deadline', 'kpi', 'team', 'figures')),
  created_at  timestamptz not null default now(),
  primary key (enroll, kind)
);

-- Rules: only your own rows, and not for guest sign-ins
alter table public.maya_alerts enable row level security;
alter table public.maya_alert_mutes enable row level security;
drop policy if exists ma_read   on public.maya_alerts;
drop policy if exists ma_insert on public.maya_alerts;
drop policy if exists ma_update on public.maya_alerts;
drop policy if exists ma_delete on public.maya_alerts;
create policy ma_read   on public.maya_alerts for select to authenticated using (to_enroll = app.my_enroll());
create policy ma_insert on public.maya_alerts for insert to authenticated with check (
  to_enroll = app.my_enroll() and app.my_enroll() not like 'guest:%' and seen_at is null);
create policy ma_update on public.maya_alerts for update to authenticated
  using (to_enroll = app.my_enroll()) with check (to_enroll = app.my_enroll());
create policy ma_delete on public.maya_alerts for delete to authenticated using (to_enroll = app.my_enroll());

drop policy if exists mm_read   on public.maya_alert_mutes;
drop policy if exists mm_insert on public.maya_alert_mutes;
drop policy if exists mm_delete on public.maya_alert_mutes;
create policy mm_read   on public.maya_alert_mutes for select to authenticated using (enroll = app.my_enroll());
create policy mm_insert on public.maya_alert_mutes for insert to authenticated with check (
  enroll = app.my_enroll() and app.my_enroll() not like 'guest:%');
create policy mm_delete on public.maya_alert_mutes for delete to authenticated using (enroll = app.my_enroll());

-- Only "seen" can change on an alert after it is made
revoke all on public.maya_alerts from anon, authenticated;
revoke all on public.maya_alert_mutes from anon, authenticated;
grant select, insert, delete on public.maya_alerts to authenticated;
grant update (seen_at) on public.maya_alerts to authenticated;
grant select, insert, delete on public.maya_alert_mutes to authenticated;

-- Check: the rules are in place
select tablename, policyname, cmd from pg_policies
where tablename in ('maya_alerts', 'maya_alert_mutes') order by tablename, policyname;
