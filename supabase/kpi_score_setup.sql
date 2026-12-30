-- ---------------------------------------------------------------------------
-- KPI score setup (one row): the weights behind the "Marketing Team KPI" page and
-- the Excel KPI report (kpiscore.js).
--
--   data.fy_start     first month of the financial year (7 = July)
--   data.categories   [{ name, weight, sections: [{ fn, label, weight }] }]
--                     fn = the team key of the person (brand, digital, pr, ...)
--   data.cbdo         the CBDO's KPIs: [{ code, name, perspective, charter,
--                     objective, driver, weight, target, uom, srf, from }]
--                     from says which employee KPIs fill it in:
--                       { "kind": "team" }                    the final team KPI score
--                       { "kind": "revenue", "fns": [...] }   Marketing Led Revenue of these teams
--                       { "kind": "kpi", "has": [...] }       KPIs whose name contains one of these words
--
-- Read by the people who see every KPI (System Admin, CBDO, Strategic Planning
-- oversight). Nobody changes it from the app. The real weights are business
-- figures, so they are not in this file: they are added by a private script.
--
-- Run after kpi_hide_from_guests.sql. Safe to run more than once.
-- ---------------------------------------------------------------------------
create table if not exists public.kpi_score_setup (
  id         integer primary key default 1 check (id = 1),
  data       jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.kpi_score_setup enable row level security;
drop policy if exists kpiscore_read on public.kpi_score_setup;
create policy kpiscore_read on public.kpi_score_setup for select to authenticated using ((select app.kpi_sees_all()));
revoke all on public.kpi_score_setup from anon, authenticated;
grant select on public.kpi_score_setup to authenticated;
