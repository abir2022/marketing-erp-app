# MAYA acts first: alerts in the bell (group 1 of 5)

Approved in conversation on 26 December 2026 ("Sounds right, run with it").
Groups 2–5 (files feed the MMS, actions from chat, insight, learning) get their own designs later.

## Intent

People should hear from MAYA without asking: what needs doing today, which reports are due,
how their team did last week, and when a business figure moves sharply. The goal is daily use
of MAYA and less chasing by Strategic Planning. Free and rule-based: no AI model, no email or
SMS service, no paid API.

## What people get

A **"MAYA" tab in the 🔔 notifications window**, with a count on the bell like the other tabs.
Each alert has a title, a short body, a time, and a button that opens the right place
(the day's calendar, the report form, the person's activities, the report status page).
Opening the tab marks its alerts as seen. Alerts older than 30 days drop off the list.

| Alert | Who gets it | When | What it says |
|---|---|---|---|
| Morning brief | everyone signed in (not guests) | first open of each working day | tasks open today, overdue items, meetings today, done work still missing evidence |
| Report deadline | people who submit a Monthly Leadership Report and haven't yet | the 2nd and the 5th of the month | "November's report is due 5 December — 3 days left" / "due today" |
| KPI deadline | people who report KPIs and haven't sent this month's | 3 days before the KPI window closes, and its last day | the month and the closing date |
| Weekly team note | anyone with direct reports (the roster's Supervisor field) | first open on or after Sunday, about the week before | per person: done, late, done without evidence |
| Figure alert | Strategic Planning, the CBDO, the System Admin | first open on or after the 6th, about the month just reported | an SBU's revenue or ROMI moved more than 25% from the month before; an SBU that hasn't submitted |

Each alert is created at most once per person per period (a day, a week, a month), on any
device. Nothing is sent to colleagues: every person's alerts are about their own work, their own
team, or figures they already have the right to see.

**Muting, by asking MAYA:** "stop the morning brief", "mute figure alerts", "turn the weekly
note back on", "my alerts" (lists each type with on/off chips). Mutes follow the person across
devices.

## Constraints

- Rule-based only. Bangla and English text, as the rest of MAYA (`T(en, bn)`).
- No writes about other people; no messages to anyone.
- Works without the new SQL: alerts then live in this browser only, and the tab says the
  System Admin needs to run `supabase/maya_alerts.sql`.
- Holidays and weekends follow the calendar's own rules (`workingDay`): no morning brief on a
  day off.

## Approaches considered

1. **A nightly Supabase job writes everyone's alerts** (what I first proposed). Rejected while
   designing: the calendar's repeat rules, holidays, leave and evidence logic live in the page's
   JavaScript, not in SQL. Rewriting them in SQL would give two versions that drift apart, and
   alerts can only be seen inside the MMS anyway.
2. **The person's own browser works out their alerts when the MMS opens, and stores them in
   Supabase** (chosen). Same data and rules the pages already use; stored alerts give the
   "once per period, any device" behaviour and the mute settings. Nothing is lost compared
   with option 1, since nobody can see an alert before opening the MMS.
3. Browser only, no table. Rejected: alerts would repeat on every device and mutes wouldn't
   follow the person.

**Change from what was approved, my call:** no scheduled job. Alerts are prepared at the
person's first visit of the day instead of overnight. What people see is the same.

## How it fits the code

- New plug-in `maya/alerts.js`, loaded after `evidence.js` and before `maya.js`, exposing
  `window.MAYAALERTS` and the bell hooks `window.mayaAlertCount()` and
  `window.mayaAlertTabHtml()`, the same pattern as `evidence.js`.
- `index.html`: the bell's `notifCounts`, tab list and tab body learn the `maya` tab
  (three small edits, as for `evid`).
- New `supabase/maya_alerts.sql`: `maya_alerts` (one row per person per alert key, unique)
  and `maya_alert_mutes`, row security "only your own rows", audit trigger, Realtime.
- Alert rules read what the page already loads: the calendar helpers MAYA uses for the brief,
  `window.MLR` for report status, the KPI plug-in for the KPI window, MAYA's team-data loader
  for the weekly note and `mlr_status` / `mlr_offline_calc` for figures.
- MAYA: the mute commands, "my alerts", and the brief mentions unseen MAYA alerts.

## Left to the builder

The exact wording of each alert, the button targets, how the KPI plug-in reports "sent this
month", and what to do when a supervisor's row security hides part of their team (show what
is visible and say so).
