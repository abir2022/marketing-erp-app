-- AKIJ Mediplex: online (Digital) and offline (ATL, BTL, OOH, price offers) campaigns for the Campaign Register.
-- Source: mediplex-management-dashboard.vercel.app/mediplex, activity register and planned activities, data to 14 Dec 2026.
-- Budgets are only those the dashboard shows. The MMS makes each ID and campaign code (MPX-26-0001 ...) on insert.
-- Status: 'active' = the dashboard shows it ran or is running; 'draft' = planned or unconfirmed, so it is left out of
-- reports until Mediplex sets it to active in the Campaign Register.
-- Run in the Supabase SQL Editor after mlr.sql. Safe to re-run: a campaign already registered under the same name is kept.

-- A budget needs a demarcation point: add Mediplex's single point (whole country) if it has none yet.
insert into public.mlr_demarc (sbu, level, name)
select 'Akij Mediplex', 'single', 'Single Point of Demarcation (whole country)'
 where not exists (select 1 from public.mlr_demarc where sbu = 'Akij Mediplex');

with point as (
  select id from public.mlr_demarc where sbu = 'Akij Mediplex' and parent_id is null order by id limit 1
), list (ref, name, activity_type, start_date, end_date, budget, status, note) as (values
  -- Ran or running
  ('ACT-009', 'AML50: 50% patient-claim offer',                          'Others',  '2026-08-01', '2026-08-31',       0, 'active', 'Price offer.'),
  ('ACT-011', 'Mediplex rebranding / showroom',                           'ATL',     '2026-08-14', '2026-08-15', 2058000, 'active', ''),
  ('ACT-012', 'Health camps and leaflet drops',                           'BTL',     '2026-08-14', '2026-09-18',       0, 'active', ''),
  ('ACT-013', 'Caravan activation (15 Mirpur routes)',                    'BTL',     '2026-08-18', '2026-10-20',  833000, 'active', '2,020 registrations.'),
  ('ACT-014', 'Apnar Aponjon digital campaign (Addcomm)',                 'Digital', '2026-08-30', '2026-09-30',  300000, 'active', ''),
  ('ACT-020', 'Metrorail median branding (Kazipara to Mirpur 12)',        'OOH',     '2026-09-28', '2026-10-25', 6009000, 'active', 'Actual recorded BDT 49.93 lakh.'),
  ('ACT-022', 'Meta (Facebook/Instagram) paid campaigns, 9',              'Digital', '2026-09-18', '2026-10-29',  140000, 'active', '0 leads recorded.'),
  ('ACT-032', 'World Diabetes Day camp and HbA1c package',                'BTL',     '2026-11-09', '2026-11-14',  100000, 'active', 'Part of the November activity plan.'),
  ('ACT-033', 'Basic diabetes screening package (BDT 1,850)',             'Others',  '2026-11-12', '2026-12-31',       0, 'active', 'Price offer, ongoing.'),
  ('ACT-034', 'Free child medical camp (20-21 Nov)',                      'BTL',     '2026-11-20', '2026-11-21',       0, 'active', ''),
  ('ACT-036', 'Awareness film with Dr. Rukaiya Jahan Chamak',             'Digital', '2026-11-28', '2026-12-31',       0, 'active', '366,000 views by 7 Dec.'),
  ('ACT-040', 'Home sample collection ad (''up to 20% off in December'')', 'Digital', '2026-12-08', '2026-12-31',       0, 'active', 'Ongoing.'),
  ('ACT-041', 'Pre-Hajj health-check package (BDT 1,770)',                'Others',  '2026-12-09', '2026-12-31',       0, 'active', 'Dashboard recommends pausing it.'),
  ('ACT-042', 'Facebook organic content programme',                       'Digital', '2026-11-11', '2026-12-10',       0, 'active', '21 posts, 1,179 interactions.'),
  -- Planned or unconfirmed on the dashboard: draft until Mediplex confirms it ran
  ('ACT-015', 'Campaign in Society',                                      'BTL',     '2026-09-13', '2026-09-13',   25000, 'draft',  'Shown as Planned: confirm it ran.'),
  ('ACT-016', 'World Alzheimer''s Day: CME and test discount',            'BTL',     '2026-09-20', '2026-09-21',   75000, 'draft',  'Shown as Planned: confirm it ran.'),
  ('ACT-017', 'World Heart Day: corporate, factory, CME, digital',        'BTL',     '2026-09-28', '2026-09-30',  130000, 'draft',  'Shown as Planned: confirm it ran.'),
  ('ACT-018', 'World Sepsis Day and World Lung Day digital posts',        'Digital', '2026-09-13', '2026-09-25',   40000, 'draft',  'Shown as Planned: confirm it ran.'),
  ('ACT-019', 'Paper insertion (leaflets), 2 drops',                      'BTL',     '2026-09-11', '2026-09-25',   70000, 'draft',  'Shown as Planned: confirm it ran.'),
  ('ACT-035', 'Digital media plan Nov 2026 to Jan 2027',                  'Digital', '2026-11-01', '2027-01-31',       0, 'draft',  'Plan of USD 7,735: confirm what ran.'),
  ('ACT-037', 'Doctor-talk / health-myths video series',                  'Digital', '2026-12-03', '2026-12-31',       0, 'draft',  'Shown as Unconfirmed.'),
  ('Planned', 'OVC brand films 1 (Dec) and 2 (Jan)',                      'ATL',     '2026-12-01', '2027-01-31', 8000000, 'draft',  'BDT 40 lakh per film budgeted; quotes BDT 46.16 lakh (Yolo) and 56.55 lakh (URBO).'),
  ('Planned', 'TV pop-up with two medical programmes',                    'ATL',     '2026-10-01', '2026-12-31',  900000, 'draft',  'Shown as Planned: confirm it ran.'),
  ('Planned', 'Outdoor 20-board sustain and 70-board burst',              'OOH',     '2026-11-01', '2026-12-31',  467000, 'draft',  'Burst quote pending.'),
  ('Planned', 'Pharmacy activation (Mirpur)',                             'BTL',     '2026-11-01', '2026-12-31',  500000, 'draft',  'Shown as Planned: confirm it ran.'),
  ('Planned', 'SMS campaigns incl. 7 Dec winter push',                    'Digital', '2026-10-01', '2026-12-31',  100000, 'draft',  'Winter push BDT 0.50 lakh more, unfunded.'),
  ('Planned', 'Victory Day reel and health camp',                         'BTL',     '2026-12-16', '2026-12-16',   50000, 'draft',  'Shown as Planned: confirm it ran.')
)
insert into public.mlr_campaigns (sbu, name, activity_type, channel, kind, status, start_date, end_date, kpi, readout, notes, budgets)
select 'Akij Mediplex', l.name, l.activity_type,
       case l.activity_type when 'ATL' then 'ATL (TV, print, radio)' when 'Digital' then 'Digital campaigns (brand-run)'
                            when 'BTL' then 'Activation / BTL / health camp' when 'OOH' then 'OOH (billboard, signage)' else 'Other' end,
       case when l.activity_type = 'OOH' then 'Brand asset / launch' else 'Campaign' end,
       l.status, l.start_date::date, l.end_date::date, '', false,
       concat_ws(' ', nullif(l.note, ''), case when l.budget = 0 then 'No budget on record.' end,
                 case when l.ref = 'Planned' then 'Dashboard planned activities.' else 'Dashboard ' || l.ref || '.' end),
       case when l.budget > 0 then jsonb_build_array(jsonb_build_object('demarc_id', p.id, 'amount', l.budget)) else '[]'::jsonb end
  from list l cross join point p
 where not exists (select 1 from public.mlr_campaigns c where c.sbu = 'Akij Mediplex' and c.name = l.name)
 order by l.start_date, l.ref;

-- Check: Mediplex campaigns by status (27 on a first run: 14 active, 13 draft).
select status, count(*) from public.mlr_campaigns where sbu = 'Akij Mediplex' group by status order by status;
