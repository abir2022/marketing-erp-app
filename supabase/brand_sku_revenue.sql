-- ---------------------------------------------------------------------------
-- Brand and SKU in every module (stages 2 to 4 of docs/superpowers/specs/2026-12-29-brand-sku-design.md).
--
-- Marketing Led Revenue: a brand without SKUs sends one Brand report, as before. A brand with SKUs sends one per SKU,
-- by the custodians of that SKU. The brand's total is their sum. PR gives, per brand and month, one amount on the
-- brand or amounts on its SKUs, never both. An amount PR puts on the whole brand counts for each SKU custodian of
-- that brand, and once in the brand's total.
-- Reports sent before a brand had SKUs stay on the brand. Its SKUs start reporting in the open month, or in the
-- next month when the brand already has a Brand report for the open one.
--
-- Run after brands_skus.sql, targets_from_sbus.sql, mlr_read_speed.sql and report_deadlines.sql, and again if one of
-- them, mlr.sql, kpi_from_mlr.sql or people_profiles.sql is ever run again. Safe to run more than once.
-- With no SKU in Marketing Led Revenue, every figure stays exactly as it is.
-- ---------------------------------------------------------------------------

-- ---------------------------------------------------------------- 1. Reporting units
-- mlr_sbus holds one row per brand and one per SKU. "sbu" is the internal code and never changes; "label" is the name.
alter table public.mlr_sbus add column if not exists brand_id text;
alter table public.mlr_sbus add column if not exists sku_id text;
alter table public.mlr_sbus add column if not exists parent text references public.mlr_sbus (sbu) on update cascade;   -- a SKU's brand
alter table public.mlr_sbus add column if not exists sku_from date;                          -- first month it reports as a SKU
alter table public.mlr_sbus add column if not exists was_brand boolean not null default false;   -- reported as a brand before that
alter table public.mlr_sbus add column if not exists route text check (route in ('patient', 'direct'));   -- empty = the full Brand form
create unique index if not exists mlr_sbus_sku on public.mlr_sbus (sku_id) where sku_id is not null;
create index if not exists mlr_sbus_parent on public.mlr_sbus (parent);
-- a SKU that left its brand still belongs to it in the months before
create table if not exists public.mlr_sku_past (
  sku          text not null references public.mlr_sbus (sbu) on update cascade on delete cascade,
  brand        text not null references public.mlr_sbus (sbu) on update cascade on delete cascade,
  from_month   date not null,
  to_month     date not null,
  reports_from date,
  primary key (sku, from_month)
);
alter table public.mlr_sku_past enable row level security;   -- read only through the functions below
revoke all on public.mlr_sku_past from public, anon, authenticated;
update public.mlr_sbus set route = 'patient' where sbu = 'Akij Mediplex' and route is null;
update public.mlr_sbus set route = 'direct' where sbu in ('Akij Air', 'ORCA') and route is null;

-- a campaign or offer covers the whole brand (empty) or names one SKU
alter table public.mlr_campaigns add column if not exists sku text references public.mlr_sbus (sbu) on update cascade;
alter table public.mlr_offers add column if not exists sku text references public.mlr_sbus (sbu) on update cascade;
create or replace function app.mlr_reg_sku() returns trigger
language plpgsql security definer set search_path = public, app as $$
begin
  if new.sku is not null and not exists (select 1 from public.mlr_sbus s where s.sbu = new.sku and s.parent = new.sbu)
     and (tg_op = 'INSERT' or new.sku is distinct from old.sku) then
    raise exception 'That SKU is not one of this brand';
  end if;
  return new;
end $$;
drop trigger if exists mlr_campaigns_zsku on public.mlr_campaigns;
drop trigger if exists mlr_offers_zsku on public.mlr_offers;
create trigger mlr_campaigns_zsku before insert or update on public.mlr_campaigns for each row execute function app.mlr_reg_sku();
create trigger mlr_offers_zsku before insert or update on public.mlr_offers for each row execute function app.mlr_reg_sku();

-- the brand's code for a brand or a SKU
create or replace function app.mlr_brand(p_sbu text) returns text
language sql stable security definer set search_path = public, app as $$
  select coalesce((select s.parent from public.mlr_sbus s where s.sbu = p_sbu), p_sbu)
$$;
create or replace function app.mlr_route(p_sbu text) returns text
language sql stable security definer set search_path = public, app as $$
  select coalesce((select coalesce(b.route, s.route) from public.mlr_sbus s left join public.mlr_sbus b on b.sbu = s.parent where s.sbu = p_sbu), '')
$$;
-- the SKUs that belong to a brand in a month (a brand moved under another one belongs to it only from that month)
create or replace function app.mlr_links(p_month date) returns table (sku text, brand text, reports boolean, active boolean)
language sql stable security definer set search_path = public, app as $$
  select s.sbu, s.parent, s.was_brand or s.sku_from is null or s.sku_from <= p_month, s.active
    from public.mlr_sbus s
   where s.parent is not null and (not s.was_brand or s.sku_from is null or s.sku_from <= p_month)
     and not exists (select 1 from public.mlr_sku_past p where p.sku = s.sbu and p_month between p.from_month and p.to_month)
  union all
  select p.sku, p.brand, p.reports_from is null or p.reports_from <= p_month, true
    from public.mlr_sku_past p where p_month between p.from_month and p.to_month
$$;
-- the page groups the SKUs of the month under their brand
create or replace function public.mlr_sku_links(p_month date) returns table (sku text, brand text, reports boolean, active boolean)
language sql stable security definer set search_path = public, app as $$
  select l.* from app.mlr_links(p_month) l where app.my_enroll() is not null or app.my_role() = 'leadership'
$$;
revoke all on function public.mlr_sku_links(date) from public, anon;
grant execute on function public.mlr_sku_links(date) to authenticated;
-- ends a SKU's link to its brand; gives the first month without it
create or replace function app.mlr_end_link(p_sku text) returns date
language plpgsql security definer set search_path = public, app as $$
declare s public.mlr_sbus; v_open date := app.mlr_report_month(); v_last date;
begin
  select * into s from public.mlr_sbus where sbu = p_sku;
  v_last := case when exists (select 1 from public.mlr_reports m where m.month = v_open and m.sbu = p_sku and m.status <> 'rejected')
                 then v_open else (v_open - interval '1 month')::date end;
  if s.parent is not null and (not s.was_brand or s.sku_from is null or s.sku_from <= v_last) then
    insert into public.mlr_sku_past (sku, brand, from_month, to_month, reports_from)
    values (p_sku, s.parent, greatest(case when s.was_brand and s.sku_from is not null then s.sku_from else date '2000-01-01' end,
              coalesce((select (max(p.to_month) + interval '1 month')::date from public.mlr_sku_past p where p.sku = p_sku), date '2000-01-01')), v_last, s.sku_from)
    on conflict (sku, from_month) do update set brand = excluded.brand, to_month = excluded.to_month, reports_from = excluded.reports_from;
  end if;
  return (v_last + interval '1 month')::date;
end $$;
-- does this brand report per SKU in this month?
create or replace function app.mlr_by_sku(p_brand text, p_month date) returns boolean
language sql stable security definer set search_path = public, app as $$
  select exists (select 1 from app.mlr_links(p_month) l where l.brand = p_brand and l.reports
    and (l.active or exists (select 1 from public.mlr_reports r where r.sbu = l.sku and r.month = p_month and r.gate = 'offline' and r.status <> 'rejected')))
$$;
-- Whose figures reach whom: covering a brand gives its SKUs too; covering a SKU gives what is put on the whole brand
-- (PR's amount, and the Brand reports from before the SKUs).
create or replace function app.mlr_cover_all(p_month date) returns table (enroll text, sbu text)
language sql stable security definer set search_path = public, app as $$
  select c.enroll, c.sbu from public.mlr_cover c
  union select c.enroll, l.sku from public.mlr_cover c join app.mlr_links(p_month) l on l.brand = c.sbu
  union select c.enroll, l.brand from public.mlr_cover c join app.mlr_links(p_month) l on l.sku = c.sbu
$$;
-- The reports expected in a month, and every report that is there.
create or replace function app.mlr_need(p_month date) returns table (sbu text, gate text)
language sql stable security definer set search_path = public, app as $$
  with l as materialized (select * from app.mlr_links(p_month)),
  brand_people as materialized (select distinct c.sbu from app.mlr_cover_all(p_month) c join public.employees e on e.enroll = c.enroll
                                 where e.active and e.function_key = 'brand'),
  pr_sku as (select distinct l.brand from l join public.mlr_reports r on r.sbu = l.sku and r.month = p_month and r.gate = 'pr' and r.status <> 'rejected')
  select s.sbu, 'offline' from public.mlr_sbus s left join l on l.sku = s.sbu
   where s.active and s.sbu in (select b.sbu from brand_people b)
     and case when l.sku is not null then l.reports when s.parent is not null then s.was_brand else not app.mlr_by_sku(s.sbu, p_month) end
  union
  select s.sbu, 'pr' from public.mlr_sbus s left join l on l.sku = s.sbu
   where s.active and case when l.sku is null then (s.parent is null or s.was_brand) and s.sbu not in (select p.brand from pr_sku p)
                           else l.brand in (select p.brand from pr_sku p) end
  union
  -- a rejected report of a brand with SKUs, or of a SKU, asks for nothing by itself: the rules above say what is expected
  select r.sbu, r.gate from public.mlr_reports r where r.month = p_month and r.gate in ('offline', 'pr')
     and (r.status <> 'rejected' or not exists (select 1 from l where r.sbu in (l.sku, l.brand)))
$$;

-- What mlr_submit may take for a brand with SKUs. A report sent back for revision is always taken again.
create or replace function app.mlr_sku_check(p_month date, p_sbu text, p_gate text, p_revision boolean) returns void
language plpgsql security definer set search_path = public, app as $$
declare v_name text; v_brand text; v_from date; v_other text;
begin
  if p_revision then return; end if;
  select s.label, s.sku_from into v_name, v_from from public.mlr_sbus s where s.sbu = p_sbu;
  select l.brand into v_brand from app.mlr_links(p_month) l where l.sku = p_sbu;
  if p_gate = 'pr' then
    if v_brand is not null then
      if exists (select 1 from public.mlr_reports r where r.month = p_month and r.sbu = v_brand and r.gate = 'pr' and r.status <> 'rejected') then
        raise exception '%: PR already gave one amount for the whole brand % this month. Use either the brand or its SKUs.', v_name, v_brand;
      end if;
    else
      select string_agg(s.label, ', ') into v_other from app.mlr_links(p_month) l join public.mlr_sbus s on s.sbu = l.sku
       where l.brand = p_sbu and exists (select 1 from public.mlr_reports r where r.month = p_month and r.sbu = l.sku and r.gate = 'pr' and r.status <> 'rejected');
      if v_other is not null then
        raise exception '%: PR already gave amounts for its SKUs this month (%). Use either the brand or its SKUs.', v_name, v_other;
      end if;
    end if;
  elsif v_brand is not null then
    if not exists (select 1 from app.mlr_links(p_month) l where l.sku = p_sbu and l.reports) then
      raise exception '% starts to report as a SKU in %', v_name, to_char(v_from, 'FMMonth YYYY');
    end if;
  elsif app.mlr_by_sku(p_sbu, p_month) then
    raise exception '% has SKUs: send one report for each SKU', v_name;
  end if;
end $$;

-- ---------------------------------------------------------------- 2. Submitting: the lines of mlr_submit that change
do $$
declare
  v_def text := pg_get_functiondef('public.mlr_submit(date, jsonb, text)'::regprocedure);
  p text[];
begin
  if position('app.mlr_sku_check' in v_def) = 0 then
    foreach p slice 1 in array array[
      ['not exists (select 1 from public.mlr_cover where enroll = v_me.enroll and sbu = v_sbu) then',
       'not exists (select 1 from app.mlr_cover_all(v_month) c where c.enroll = v_me.enroll and c.sbu = v_sbu) then'],
      ['    select * into v_old from public.mlr_reports where month = v_month and sbu = v_sbu and gate = v_gate;',
       E'    perform app.mlr_sku_check(v_month, v_sbu, v_gate, p_prev is not null);\n    select * into v_old from public.mlr_reports where month = v_month and sbu = v_sbu and gate = v_gate;'],
      ['where c.id = v_reg and c.sbu = v_sbu;', 'where c.id = v_reg and c.sbu in (v_sbu, app.mlr_brand(v_sbu)) and coalesce(c.sku, v_sbu) = v_sbu;'],
      ['where o.id = v_reg and o.sbu = v_sbu;', 'where o.id = v_reg and o.sbu in (v_sbu, app.mlr_brand(v_sbu)) and coalesce(o.sku, v_sbu) = v_sbu;'],
      -- the budget of a whole-brand campaign is shared by the SKUs, in this month too
      ['r2.sbu = v_sbu and r2.status <> ''rejected'' and r2.month < v_month and',
       'r2.status <> ''rejected'' and (r2.month < v_month or (r2.month = v_month and r2.sbu <> v_sbu)) and'],
      ['v_sbu = ''Akij Mediplex'' and', 'app.mlr_route(v_sbu) = ''patient'' and'],
      ['v_sbu in (''Akij Air'', ''ORCA'') and', 'app.mlr_route(v_sbu) = ''direct'' and'],
      ['v_sbu <> ''Akij Mediplex'' and', 'app.mlr_route(v_sbu) <> ''patient'' and']] loop
      if position(p[1] in v_def) = 0 then
        raise exception 'mlr_submit is not the expected version (%): run mlr.sql and report_deadlines.sql first, then this file', left(p[1], 60);
      end if;
      v_def := replace(v_def, p[1], p[2]);
    end loop;
    execute replace(v_def, 'SBU', 'brand');   -- the wording of its messages
  end if;
end $$;

-- ---------------------------------------------------------------- 3. Who has reported, and the KPI
create or replace function public.mlr_status(p_month date)
returns table (sbu text, label text, sort integer, gate text, status text, submitted_by text, submitter text,
               submitted_at timestamptz, late boolean, batch_id text, signoff_id text, revenue numeric, spend numeric,
               approver text, covered_by_me boolean, sbu_total numeric, counts boolean)
language sql stable security definer set search_path = public, app as $$
  with cov as materialized (select c.sbu from app.mlr_cover_all(p_month) c where c.enroll = app.my_enroll()),
  need as materialized (select s.sbu, s.label, s.sort, s.parent, n.gate from app.mlr_need(p_month) n join public.mlr_sbus s on s.sbu = n.sbu
                         where s.active or s.parent is not null)
  select n.sbu, n.label, n.sort, n.gate, coalesce(r.status, 'missing'), r.submitted_by, se.name, r.submitted_at, r.late,
         r.batch_id, r.signoff_id,
         case when r.id is not null and app.mlr_can_see(r.gate, r.submitted_by, r.approver_enroll) then r.revenue end,
         case when r.id is not null and app.mlr_can_see(r.gate, r.submitted_by, r.approver_enroll) then r.spend end,
         ap.name,
         (app.my_fn() = app.mlr_fn_of_gate(n.gate) and (n.gate = 'pr' or n.sbu in (select c.sbu from cov c))),
         -- this row's counted Marketing Led Revenue (Brand + PR), never a part of it: empty unless the caller covers
         -- it, sees every report behind the total, or is Strategic Planning, admin or leadership
         case when app.my_role() in ('oversight','admin','leadership')
                or n.sbu in (select c.sbu from cov c)
                or not exists (select 1 from public.mlr_reports x where x.month = p_month and x.sbu = n.sbu and x.gate in ('offline','pr')
                                 and app.mlr_counts(x.status, x.approver_enroll) and not app.mlr_can_see(x.gate, x.submitted_by, x.approver_enroll))
              then (select coalesce(sum(x.revenue), 0) from public.mlr_reports x
                    where x.month = p_month and x.sbu = n.sbu and x.gate in ('offline','pr') and app.mlr_counts(x.status, x.approver_enroll)) end,
         coalesce(app.mlr_counts(r.status, r.approver_enroll), false)
  from need n
  left join public.mlr_reports r on r.month = p_month and r.sbu = n.sbu and r.gate = n.gate
  left join public.employees se on se.enroll = r.submitted_by
  left join public.employees ap on ap.enroll = r.approver_enroll
  where app.my_enroll() is not null and app.my_enroll() not like 'guest:%'
     or app.my_role() = 'leadership'
  order by n.sort, coalesce(n.parent, n.sbu), n.parent nulls first, n.label, n.gate
$$;

create or replace function public.mlr_kpi(p_month date)
returns table (enroll text, name text, function_key text, basis text, sbus text[], actual numeric, waiting numeric,
               target_crore numeric, achievement numeric, unapproved numeric)
language sql stable security definer set search_path = public, app as $$
  with ppl as (
    select e.enroll, e.name, e.function_key,
           case e.function_key when 'pr' then 'pr' else 'all' end as gate_rule
    from public.employees e
    where e.active and app.can_see_perf(e.enroll)
      and (exists (select 1 from public.mlr_cover c where c.enroll = e.enroll)
           or exists (select 1 from public.mlr_targets t where t.enroll = e.enroll and t.month = p_month))),
  -- nobody's brand: what they submitted themselves in My KPIs
  own as (
    select p.enroll, sum(r.achievement) * 10000000 as actual
      from ppl p
      join public.kpi_defs d on d.enroll = p.enroll and d.is_revenue and d.active
      join public.kpi_reports r on r.enroll = d.enroll and r.code = d.code and r.month = p_month and not r.auto
     where p.function_key is distinct from 'brand' and p.function_key is distinct from 'pr'
       and not exists (select 1 from public.mlr_cover c where c.enroll = p.enroll)
     group by p.enroll),
  sums as (   -- mlr_cover_all gives each person a brand or SKU once, so nothing is added twice
    select p.enroll,
           coalesce(sum(r.revenue) filter (where app.mlr_counts(r.status, r.approver_enroll)), 0) as actual,
           coalesce(sum(r.revenue) filter (where r.status = 'pending' and app.mlr_counts(r.status, r.approver_enroll)), 0) as unapproved,
           coalesce(sum(r.revenue) filter (where r.status in ('pending','revision') and not app.mlr_counts(r.status, r.approver_enroll)), 0) as waiting
    from ppl p
    join app.mlr_cover_all(p_month) c on c.enroll = p.enroll
    join public.mlr_reports r on r.sbu = c.sbu and r.month = p_month and r.gate in ('offline','pr')
                             and (p.gate_rule = 'all' or r.gate = p.gate_rule)
    group by p.enroll)
  select p.enroll, p.name, p.function_key,
         case when p.gate_rule = 'pr' then 'PR revenue of their brands'
              when p.function_key = 'brand' or exists (select 1 from public.mlr_cover c where c.enroll = p.enroll) then 'Their brands (Brand + PR)'
              else 'Submitted by them in My KPIs' end,
         coalesce((select array_agg(c.sbu order by s.sort, c.sbu) from public.mlr_cover c join public.mlr_sbus s on s.sbu = c.sbu where c.enroll = p.enroll), '{}'),
         coalesce(x.actual, o.actual, 0), coalesce(x.waiting, 0), t.target_crore,
         case when t.target_crore > 0 then round(coalesce(x.actual, o.actual, 0) / (t.target_crore * 10000000) * 100, 1) end,
         coalesce(x.unapproved, 0)   -- the part of actual that still waits for the CBDO
  from ppl p
  left join sums x on x.enroll = p.enroll
  left join own o on o.enroll = p.enroll
  left join public.mlr_targets t on t.enroll = p.enroll and t.month = p_month
  order by p.function_key, p.name
$$;

-- Everyone whose revenue KPI is automatic, with every brand and SKU that counts for them in the month.
create or replace function app.kpi_mlr_people_in(p_month date)
returns table (enroll text, code text, fn text, gates text[], sbus text[])
language sql stable security definer set search_path = public, app as $$
  select e.enroll, d.code, e.function_key,
         case when e.function_key = 'pr' then array['pr'] else array['offline', 'pr'] end,
         c.sbus
    from (select a.enroll, array_agg(a.sbu order by s.sort, s.parent nulls first, a.sbu) as sbus
            from app.mlr_cover_all(p_month) a join public.mlr_sbus s on s.sbu = a.sbu group by a.enroll) c
    join public.employees e on e.enroll = c.enroll and e.active
    cross join lateral (select k.code from public.kpi_defs k where k.enroll = e.enroll and k.is_revenue and k.active order by k.code limit 1) d
$$;
create or replace function app.kpi_revenue_roles(p_month date)
returns table (enroll text, kind text, sbus text[])
language sql stable security definer set search_path = public, app as $$
  select p.enroll, 'sum'::text, p.sbus from app.kpi_mlr_people_in(p_month) p
$$;
do $$
declare v_def text; v_new text;
begin
  v_def := pg_get_functiondef('app.kpi_revenue_recompute(date)'::regprocedure);
  if position('kpi_mlr_people_in' in v_def) = 0 then
    v_new := replace(v_def, 'app.kpi_mlr_people() loop', 'app.kpi_mlr_people_in(p_month) loop');
    if v_new = v_def then raise exception 'kpi_revenue_recompute is not the expected version: run kpi_from_mlr.sql first, then this file'; end if;
    execute v_new;
  end if;
  v_def := pg_get_functiondef('public.kpi_revenue_view(date)'::regprocedure);
  if position('kpi_mlr_people_in' in v_def) = 0 then
    v_new := replace(v_def, 'app.kpi_mlr_people() p', 'app.kpi_mlr_people_in(p_month) p');
    v_new := replace(v_new, 'from public.mlr_sbus s where s.sbu = any (x.sbus)',
      'from public.mlr_sbus s where s.sbu = any (x.sbus) and (exists (select 1 from r where r.sbu = s.sbu) or exists (select 1 from app.mlr_need(p_month) n where n.sbu = s.sbu and n.gate = any (x.gates)))');
    if position('app.mlr_need' in v_new) = 0 then raise exception 'kpi_revenue_view is not the expected version: run kpi_from_mlr.sql first, then this file'; end if;
    execute replace(v_new, 'of your SBUs', 'of your brands');
  end if;
end $$;

-- ---------------------------------------------------------------- 4. Targets: the KPI revenue list stays at brand level
alter table public.kpi_revenue_sbus add column if not exists brand_id text;
alter table public.kpi_revenue_sbus add column if not exists label text;   -- the brand's name now; "sbu" is the unchanging code
create or replace function app.mlr_kpi_sbu(p_sbu text) returns text
language sql stable security definer set search_path = public, app as $$
  select coalesce(
    (select k.sbu from public.kpi_revenue_sbus k join public.mlr_sbus m on m.brand_id = k.brand_id and m.parent is null where m.sbu = p_sbu order by k.sbu limit 1),
    case p_sbu when 'AKIJ Agro Feed Ltd.' then 'AAFL' when 'Akij Property Development Ltd.' then 'APDL' else p_sbu end)
$$;
create or replace function app.mlr_auto_targets(p_month date default null) returns integer
language plpgsql security definer set search_path = public, app as $$
declare
  n integer := 0;
  c integer;
  r record;
begin
  perform set_config('app.target_sums', 'on', true);   -- the target triggers leave these writes alone
  for r in
    with mo as (select distinct t.month from public.kpi_targets t
                  join public.kpi_defs d on d.enroll = t.enroll and d.code = t.code and d.is_revenue and d.active
                 where p_month is null or t.month = p_month),
    st as materialized (select mo.month, k.sbu, k.target from mo cross join lateral app.kpi_revenue_sbu(mo.month) k where k.target > 0),
    -- a brand's target covers its SKUs; somebody who follows only one SKU keeps the target typed for them
    cov as materialized (select distinct v.enroll, app.mlr_kpi_sbu(v.sbu) as sbu
              from public.mlr_cover v left join public.mlr_sbus s on s.sbu = v.sbu
             where not exists (select 1 from public.mlr_cover b where b.enroll = v.enroll and b.sbu = s.parent)),
    ppl as (select e.enroll, count(*) as need, array_agg(v.sbu) as sbus,
                   (select k.code from public.kpi_defs k where k.enroll = e.enroll and k.is_revenue and k.active order by k.code limit 1) as code
              from public.employees e join cov v on v.enroll = e.enroll
             where e.active and coalesce(e.function_key, '') not in ('brand', 'pr')
             group by e.enroll)
    select p.enroll, p.code, st.month, sum(st.target) as target
      from ppl p join st on st.sbu = any (p.sbus)
     group by p.enroll, p.code, p.need, st.month
    having count(*) = p.need
  loop
    insert into public.mlr_targets as m (enroll, month, target_crore) values (r.enroll, r.month, round(r.target, 2))
    on conflict (enroll, month) do update set target_crore = excluded.target_crore
     where m.target_crore is distinct from excluded.target_crore;
    get diagnostics c = row_count; n := n + c;
    if r.code is not null then
      insert into public.kpi_targets as k (enroll, code, month, target) values (r.enroll, r.code, r.month, r.target)
      on conflict (enroll, code, month) do update set target = excluded.target, target_note = null, updated_at = now()
       where k.target is distinct from excluded.target;
      get diagnostics c = row_count; n := n + c;
    end if;
  end loop;
  perform set_config('app.target_sums', 'off', true);
  return n;
end $$;

-- ---------------------------------------------------------------- 5. Registers belong to the brand, and its SKUs use them
create or replace function app.my_reg_sbus() returns setof text
language sql stable security definer set search_path = public, app as $$
  with me as materialized (
    select m.enroll, m.role from app.me() m where m.enroll is not null and m.enroll not like 'guest:%'),
  approved as materialized (
    select e.enroll from public.employees e, me
     where e.active and e.enroll <> me.enroll
       and exists (select 1 from public.mlr_cover c where c.enroll = e.enroll)
       and app.mlr_approver(e.enroll) = me.enroll),
  base as materialized (
    select s.sbu from public.mlr_sbus s, me where me.role = 'admin'
    union select c.sbu from public.mlr_cover c join me on me.enroll = c.enroll
    union select c.sbu from public.mlr_cover c join approved a on a.enroll = c.enroll)
  select b.sbu from base b
  union select s.parent from base b join public.mlr_sbus s on s.sbu = b.sbu where s.parent is not null
  union select s.sbu from base b join public.mlr_sbus s on s.parent = b.sbu
$$;

-- ---------------------------------------------------------------- 6. The brand document makes the units
-- The gateway records of a brand document: which brand each belongs to, and whether it is a SKU or the brand's own record.
create or replace function app.brand_records(p_data jsonb)
returns table (id text, name text, brand_id text, brand_name text, code text, is_sku boolean, ids jsonb, was_unit text)
language sql stable set search_path = public, app as $$
  with u as (select x->>'id' as id, x->>'name' as name, nullif(x->>'mlrSbu', '') as code
               from jsonb_array_elements(case when jsonb_typeof(p_data->'bizUnits') = 'array' then p_data->'bizUnits' else '[]' end) x),
  r as (select x.v, x.n, coalesce(a.id, b.id, 'bu-' || (x.v->>'id')) as uid, coalesce(a.name, b.name, x.v->>'name') as uname,
               case when a.id is null and b.id is null then nullif(x.v->>'mlrSbu', '') else coalesce(a.code, b.code) end as code
          from jsonb_array_elements(case when jsonb_typeof(p_data->'sbus') = 'array' then p_data->'sbus' else '[]' end) with ordinality x(v, n)
          left join lateral (select * from u where u.id = x.v->>'unitId' limit 1) a on true
          left join lateral (select * from u where lower(btrim(u.name)) = lower(btrim(x.v->>'name')) limit 1) b on true)
  select r.v->>'id', btrim(r.v->>'name'), r.uid, r.uname, r.code,
         not (count(*) over (partition by r.uid) = 1 and lower(btrim(r.v->>'name')) = lower(btrim(r.uname))),
         case when jsonb_typeof(r.v->'custodianIds') = 'array' then r.v->'custodianIds' end, nullif(r.v->>'mlrUnit', '')
    from r order by r.n
$$;

create or replace function app.sync_units(p_new jsonb, p_old jsonb) returns void
language plpgsql security definer set search_path = public, app as $$
declare
  u jsonb; r record; x public.mlr_sbus; v_code text; v_from date; v_n integer := 0; c integer;
  v_open date := app.mlr_report_month();
begin
  -- brands
  for u in select * from jsonb_array_elements(case when jsonb_typeof(p_new->'bizUnits') = 'array' then p_new->'bizUnits' else '[]' end) loop
    update public.mlr_sbus s set brand_id = null where s.brand_id = u->>'id' and s.parent is null and s.sbu <> coalesce(u->>'mlrSbu', '');
    perform app.mlr_end_link(s.sbu) from public.mlr_sbus s where s.sbu = nullif(u->>'mlrSbu', '') and s.parent is not null;
    update public.mlr_sbus s
       set brand_id = u->>'id', sku_id = null, parent = null, sku_from = null, was_brand = false,
           label = case when exists (select 1 from jsonb_array_elements(case when jsonb_typeof(p_old->'bizUnits') = 'array' then p_old->'bizUnits' else '[]' end) o
                                      where o->>'id' = u->>'id' and o->>'name' is distinct from u->>'name')
                          or s.parent is not null then btrim(u->>'name') else s.label end
     where s.sbu = nullif(u->>'mlrSbu', '')
       and ((s.brand_id, s.parent) is distinct from (u->>'id', null::text)
            or exists (select 1 from jsonb_array_elements(case when jsonb_typeof(p_old->'bizUnits') = 'array' then p_old->'bizUnits' else '[]' end) o
                        where o->>'id' = u->>'id' and o->>'name' is distinct from u->>'name'));
    get diagnostics c = row_count; v_n := v_n + c;
  end loop;
  -- SKUs of the brands that are in Marketing Led Revenue
  for r in select b.* from app.brand_records(p_new) b where b.is_sku and exists (select 1 from public.mlr_sbus s where s.sbu = b.code) loop
    select case when exists (select 1 from public.mlr_reports m where m.month = v_open and m.sbu = r.code and m.gate = 'offline' and m.status <> 'rejected')
                then (v_open + interval '1 month')::date else v_open end into v_from;
    x := null;
    select * into x from public.mlr_sbus s where s.sku_id = r.id;
    if x.sbu is not null then
      if x.parent is distinct from r.code then v_from := greatest(v_from, app.mlr_end_link(x.sbu)); end if;
      if (x.parent, x.brand_id, x.label, x.active) is distinct from (r.code, r.brand_id, r.name, true) then
        update public.mlr_sbus set brand_id = r.brand_id, label = r.name, active = true, parent = r.code,
               sku_from = case when x.parent is distinct from r.code then v_from else sku_from end,
               was_brand = was_brand or x.parent is distinct from r.code
         where sbu = x.sbu;
        v_n := v_n + 1;
      end if;
      continue;
    end if;
    -- a brand that was moved here keeps its code, with its reports and custodians
    select * into x from public.mlr_sbus s where s.sbu = r.was_unit and s.parent is null and s.sbu <> r.code
       and not exists (select 1 from jsonb_array_elements(p_new->'bizUnits') o where o->>'mlrSbu' = s.sbu);
    if x.sbu is not null then
      if exists (select 1 from public.mlr_reports m where m.month = v_open and m.sbu = x.sbu and m.status <> 'rejected') then
        v_from := (v_open + interval '1 month')::date;   -- it already reported this month as a brand
      end if;
      update public.mlr_sbus set parent = r.code where parent = x.sbu;
      update public.mlr_sbus set brand_id = r.brand_id, sku_id = r.id, parent = r.code, label = r.name, active = true, sku_from = v_from, was_brand = true where sbu = x.sbu;
    else
      v_code := r.name;
      if exists (select 1 from public.mlr_sbus s where lower(s.sbu) = lower(v_code)) then v_code := r.name || ' (' || r.brand_name || ')'; end if;
      if exists (select 1 from public.mlr_sbus s where lower(s.sbu) = lower(v_code)) then v_code := r.name || ' (' || r.id || ')'; end if;
      insert into public.mlr_sbus (sbu, label, sort, active, brand_id, sku_id, parent, sku_from)
      select v_code, r.name, b.sort, true, r.brand_id, r.id, r.code, v_from from public.mlr_sbus b where b.sbu = r.code;
    end if;
    v_n := v_n + 1;
  end loop;
  -- hidden SKUs, and SKUs of a brand that is no longer linked: their reports stay
  update public.mlr_sbus s set active = false
   where s.sku_id is not null and s.active
     and not exists (select 1 from app.brand_records(p_new) b where b.id = s.sku_id and b.is_sku and exists (select 1 from public.mlr_sbus q where q.sbu = b.code));
  get diagnostics c = row_count; v_n := v_n + c;
  -- the KPI revenue list: one line per brand, found by its ID from now on
  update public.kpi_revenue_sbus k set brand_id = y.id
    from (select o->>'id' as id, o->>'name' as name, o->>'mlrSbu' as code
            from jsonb_array_elements(case when jsonb_typeof(p_new->'bizUnits') = 'array' then p_new->'bizUnits' else '[]' end) o) y
   where k.brand_id is null
     and (lower(btrim(y.name)) = lower(k.sbu) or k.sbu = case y.code when 'AKIJ Agro Feed Ltd.' then 'AAFL' when 'Akij Property Development Ltd.' then 'APDL' else y.code end)
     and not exists (select 1 from public.kpi_revenue_sbus z where z.brand_id = y.id);
  update public.kpi_revenue_sbus k set label = btrim(o->>'name')
    from jsonb_array_elements(case when jsonb_typeof(p_new->'bizUnits') = 'array' then p_new->'bizUnits' else '[]' end) o
   where o->>'id' = k.brand_id and k.label is distinct from btrim(o->>'name');
  -- figures and targets follow the new links
  if v_n > 0 then
    perform app.mlr_auto_targets();
    for v_from in select m.month from public.mlr_reports m union select k.month from public.kpi_reports k where k.auto loop
      perform app.kpi_revenue_recompute(v_from);
    end loop;
  end if;
end $$;

-- ---------------------------------------------------------------- 7. Saved work names a brand or SKU by its ID
-- p_map: {"ids": {id: name now}, "names": {name in small letters: {"brandId", "skuId"}}, "renamed": {old name: new name}}
-- Every record with an "sbu" field gets brandId (and skuId), and the name that belongs to the ID.
create or replace function app.brand_link(d jsonb, p_map jsonb) returns jsonb
language plpgsql immutable set search_path = public, app as $$
declare k text; v jsonb; out_v jsonb; ids jsonb; nm text;
begin
  if jsonb_typeof(d) = 'array' then
    if position('"sbu' in d::text) = 0 then return d; end if;
    select coalesce(jsonb_agg(app.brand_link(e, p_map) order by n), '[]') into out_v from jsonb_array_elements(d) with ordinality a(e, n);
    return out_v;
  elsif jsonb_typeof(d) <> 'object' or position('"sbu' in d::text) = 0 then
    return d;
  end if;
  out_v := d;
  for k, v in select * from jsonb_each(d) loop
    if k = 'sbus' and jsonb_typeof(v) = 'array' then
      select coalesce(jsonb_agg(case when jsonb_typeof(e) = 'string' and p_map->'renamed' ? (e #>> '{}') then p_map->'renamed'->(e #>> '{}') else app.brand_link(e, p_map) end order by n), '[]')
        into v from jsonb_array_elements(v) with ordinality a(e, n);
      out_v := jsonb_set(out_v, array[k], v);
    elsif jsonb_typeof(v) in ('object', 'array') then
      out_v := jsonb_set(out_v, array[k], app.brand_link(v, p_map));
    end if;
  end loop;
  if jsonb_typeof(d->'sbu') = 'string' and d->>'sbu' <> '' then
    ids := p_map->'names'->lower(btrim(d->>'sbu'));
    -- the name chosen in the record wins; the ID finds it when the name is an old one
    if ids is null and p_map->'ids' ? coalesce(d->>'skuId', d->>'brandId', '') then
      nm := p_map->'ids'->>coalesce(d->>'skuId', d->>'brandId');
      ids := p_map->'names'->lower(btrim(nm));
    end if;
    if ids is not null then
      out_v := (out_v - 'brandId' - 'skuId') || ids;
      nm := coalesce(p_map->'ids'->>coalesce(ids->>'skuId', ids->>'brandId'), nm);
      if nm is not null then out_v := out_v || jsonb_build_object('sbu', nm); end if;
    end if;
  end if;
  return out_v;
end $$;

create or replace function app.brand_map(p_old jsonb, p_new jsonb) returns jsonb
language sql stable set search_path = public, app as $$
  with n as (   -- everything that exists now, the hidden ones too
    select 1 as k, r.brand_id as b, r.id as s, r.name from app.brand_records(p_new) r where r.is_sku
    union all select 0, x->>'id', null, btrim(x->>'name') from jsonb_array_elements(case when jsonb_typeof(p_new->'bizUnits') = 'array' then p_new->'bizUnits' else '[]' end) x
    union all select 2, h->>'id', null, btrim(h->'brand'->>'name') from jsonb_array_elements(case when jsonb_typeof(p_new->'hiddenBrands') = 'array' then p_new->'hiddenBrands' else '[]' end) h where h->>'kind' = 'brand'
    union all select 3, coalesce(h->>'brandId', h->>'id'), r->>'id', btrim(r->>'name')
      from jsonb_array_elements(case when jsonb_typeof(p_new->'hiddenBrands') = 'array' then p_new->'hiddenBrands' else '[]' end) h, jsonb_array_elements(h->'records') r
     where h->>'kind' = 'sku' or lower(btrim(r->>'name')) <> lower(btrim(h->'brand'->>'name'))),
  -- the old name of what still exists under the same ID
  o as (select r.brand_id as b, r.id as s, r.name from app.brand_records(p_old) r where r.is_sku
        union all select x->>'id', null, btrim(x->>'name') from jsonb_array_elements(case when jsonb_typeof(p_old->'bizUnits') = 'array' then p_old->'bizUnits' else '[]' end) x),
  -- a brand that became a SKU, or a SKU that became a brand, keeps its record ID
  ren as (select o.name as was, n.name as now, n.b, n.s from o join n on coalesce(n.s, n.b) = coalesce(o.s, o.b) and n.name <> o.name),
  names as (select lower(n.name) as nm, n.b, n.s, n.k from n union all select lower(ren.was), ren.b, ren.s, 9 from ren)
  select jsonb_build_object(
    'ids', coalesce((select jsonb_object_agg(coalesce(n.s, n.b), n.name) from n where coalesce(n.s, n.b) is not null), '{}'),
    'names', coalesce((select jsonb_object_agg(q.nm, jsonb_strip_nulls(jsonb_build_object('brandId', q.b, 'skuId', q.s)))
                         from (select distinct on (nm) * from names where coalesce(nm, '') <> '' order by nm, k) q), '{}'),
    'renamed', coalesce((select jsonb_object_agg(ren.was, ren.now) from ren where not exists (select 1 from n where lower(n.name) = lower(ren.was))), '{}'))
$$;

create or replace function app.brand_link_all(p_old jsonb, p_new jsonb) returns void
language plpgsql security definer set search_path = public, app as $$
declare m jsonb := app.brand_map(p_old, p_new);
begin
  update public.employee_state t set data = q.d from (select e.ctid as c, app.brand_link(e.data, m) as d from public.employee_state e where position('"sbu' in e.data::text) > 0) q
   where t.ctid = q.c and t.data is distinct from q.d;
  update public.fn_ops t set data = q.d from (select e.ctid as c, app.brand_link(e.data, m) as d from public.fn_ops e where position('"sbu' in e.data::text) > 0) q
   where t.ctid = q.c and t.data is distinct from q.d;
  update public.docs t set data = q.d from (select e.key, app.brand_link(e.data, m) as d from public.docs e where e.key <> 'brand' and position('"sbu' in e.data::text) > 0) q
   where t.key = q.key and t.data is distinct from q.d;
end $$;

-- For the System Admin: names in saved work that match no brand or SKU.
create or replace function public.brand_unmatched() returns table (name text, place text, records bigint)
language plpgsql stable security definer set search_path = public, app as $$
declare v jsonb;
begin
  if not coalesce(app.my_role() = 'admin', false) then raise exception 'Only the System Admin can see this'; end if;
  select app.brand_map(null, d.data)->'names' into v from public.docs d where d.key = 'brand';
  return query
    select x.nm, x.pl, count(distinct x.id) from (
      select btrim(j #>> '{}') as nm, 'Team members'' own work' as pl, e.enroll::text as id from public.employee_state e, jsonb_path_query(e.data, '$.**.sbu', '{}', true) j where jsonb_typeof(j) = 'string'
      union all select btrim(j #>> '{}'), 'Team registers', o.ctid::text from public.fn_ops o, jsonb_path_query(o.data, '$.**.sbu', '{}', true) j where jsonb_typeof(j) = 'string'
      union all select btrim(j #>> '{}'), 'Shared documents', d.key from public.docs d, jsonb_path_query(d.data, '$.**.sbu', '{}', true) j where d.key <> 'brand' and jsonb_typeof(j) = 'string') x
     where x.nm <> '' and lower(x.nm) not like 'enterprise%' and not coalesce(v, '{}') ? lower(x.nm)
     group by 1, 2 order by 3 desc, 1;
end $$;
revoke all on function public.brand_unmatched() from public, anon;
grant execute on function public.brand_unmatched() to authenticated;

-- ---------------------------------------------------------------- 8. After a change to the brand document
-- Runs after docs_brand_sync (the records) and before docs_gateway_cover (who covers what): triggers go by name.
create or replace function app.brand_units_tg() returns trigger
language plpgsql security definer set search_path = public, app as $$
declare v_old jsonb := case when tg_op = 'UPDATE' then old.data end;
begin
  if tg_op = 'UPDATE' and new.data->'bizUnits' is not distinct from old.data->'bizUnits' and new.data->'hiddenBrands' is not distinct from old.data->'hiddenBrands'
     and (select jsonb_agg(jsonb_build_array(r.id, r.name, r.brand_id, r.is_sku, r.code)) from app.brand_records(new.data) r)
         is not distinct from (select jsonb_agg(jsonb_build_array(r.id, r.name, r.brand_id, r.is_sku, r.code)) from app.brand_records(old.data) r) then
    return null;   -- only people, files or campaigns changed
  end if;
  perform app.sync_units(new.data, v_old);
  perform app.brand_link_all(v_old, new.data);
  return null;
end $$;
drop trigger if exists docs_brand_sync_units on public.docs;
create trigger docs_brand_sync_units after insert or update on public.docs
  for each row when (new.key = 'brand') execute function app.brand_units_tg();

-- Custodians get the brand, or the SKU they are tagged on, in Marketing Led Revenue. Only what changed is applied.
-- Brand people only: Digital, PR and others keep their own coverage.
create or replace function app.gateway_cover() returns trigger
language plpgsql security definer set search_path = public, app as $$
begin
  if new.data->'sbus' is not distinct from old.data->'sbus' and new.data->'bizUnits' is not distinct from old.data->'bizUnits' then return null; end if;
  with o as (select r.*, case when r.is_sku then (select s.sbu from public.mlr_sbus s where s.sku_id = r.id) else r.code end as unit from app.brand_records(old.data) r),
       n as (select r.*, case when r.is_sku then (select s.sbu from public.mlr_sbus s where s.sku_id = r.id and s.active) else r.code end as unit from app.brand_records(new.data) r
              where not exists (select 1 from o where o.id = r.id and o.ids is null)),   -- first link-up: leave coverage alone
       op as (select distinct o.unit as sbu, i as enroll from o, jsonb_array_elements_text(coalesce(o.ids, '[]')) i where o.unit is not null),
       np as (select distinct n.unit as sbu, i as enroll from n, jsonb_array_elements_text(coalesce(n.ids, '[]')) i where n.unit is not null),
       gone as (delete from public.mlr_cover c using public.employees e
                 where e.enroll = c.enroll and e.function_key = 'brand'
                   and (c.sbu, c.enroll) in (select sbu, enroll from op except select sbu, enroll from np) returning 1)
  insert into public.mlr_cover (enroll, sbu)
  select p.enroll, p.sbu from (select sbu, enroll from np except select sbu, enroll from op) p
    join public.employees e on e.enroll = p.enroll and e.function_key = 'brand'
    join public.mlr_sbus s on s.sbu = p.sbu
   where not exists (select 1 from public.mlr_cover c where c.enroll = p.enroll and c.sbu = p.sbu);
  return null;
end $$;

-- The preview counts a brand's SKUs with it, and says how many people's figures include it.
create or replace function public.brand_impact(p_names text[], p_unit text)
returns table (place text, records bigint)
language plpgsql stable security definer set search_path = public, app as $$
declare
  t record; v_n bigint;
  v_units text[] := array(select s.sbu from public.mlr_sbus s where s.sbu = p_unit or s.parent = p_unit);
begin
  if not coalesce(app.my_role() = 'admin', false) then raise exception 'Only the System Admin can see this'; end if;
  for t in select * from (values
      ('Marketing Led Revenue reports', 'mlr_reports'), ('People covering it in Marketing Led Revenue', 'mlr_cover'),
      ('Campaign register entries', 'mlr_campaigns'), ('Offer register entries', 'mlr_offers'),
      ('Demarcation register rows', 'mlr_demarc')) v(label, tbl) loop
    execute format('select count(*) from public.%I where sbu = any ($1)%s', t.tbl,
                   case when t.tbl in ('mlr_campaigns', 'mlr_offers') then ' or sku = any ($1)' else '' end) into v_n using v_units;
    place := t.label; records := v_n; return next;
  end loop;
  place := 'People whose revenue KPI includes it';
  select count(distinct p.enroll) into records from app.kpi_mlr_people_in(app.mlr_report_month()) p where p.sbus && v_units; return next;
  place := 'KPI revenue lines';
  select count(*) into records from public.kpi_revenue_sbus k where k.sbu = any (p_names) or k.sbu = app.mlr_kpi_sbu(p_unit); return next;
  for t in select * from (values
      ('Team members whose saved work names it', 'employee_state'), ('Team registers that name it', 'fn_ops'), ('Shared documents that name it', 'docs')) v(label, tbl) loop
    execute format('select count(*) from public.%I d where exists (select 1 from unnest($1) n where n <> '''' and position(to_json(n)::text in d.data::text) > 0)%s',
                   t.tbl, case when t.tbl = 'docs' then ' and d.key <> ''brand''' else '' end) into v_n using p_names;
    place := t.label; records := v_n; return next;
  end loop;
end $$;

revoke execute on function app.mlr_reg_sku(), app.mlr_links(date), app.mlr_end_link(text), app.mlr_by_sku(text, date), app.mlr_cover_all(date), app.mlr_need(date),
  app.mlr_sku_check(date, text, text, boolean), app.mlr_brand(text), app.mlr_route(text), app.kpi_mlr_people_in(date), app.kpi_revenue_roles(date),
  app.mlr_kpi_sbu(text), app.mlr_auto_targets(date), app.brand_records(jsonb), app.sync_units(jsonb, jsonb), app.brand_link(jsonb, jsonb),
  app.brand_map(jsonb, jsonb), app.brand_link_all(jsonb, jsonb), app.brand_units_tg(), app.gateway_cover() from public, anon, authenticated;

-- Link what is there now
do $$
declare d jsonb;
begin
  select data into d from public.docs where key = 'brand';
  if d is null then return; end if;
  perform app.sync_units(d, d);
  perform app.brand_link_all(d, d);
end $$;

-- Check
select 'Brands in Marketing Led Revenue' as item, count(*)::text as result from public.mlr_sbus where active and parent is null
union all select 'of them linked to a brand record', count(*)::text from public.mlr_sbus where active and parent is null and brand_id is not null
union all select 'SKUs that report', count(*)::text from public.mlr_sbus where active and parent is not null
union all select 'Submitting knows SKUs', case when pg_get_functiondef('public.mlr_submit(date, jsonb, text)'::regprocedure) like '%mlr_sku_check%' then 'yes' else 'NO' end;
