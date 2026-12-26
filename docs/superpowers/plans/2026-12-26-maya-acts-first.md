# MAYA acts first (alerts in the bell) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** MAYA prepares alerts (morning brief, report and KPI deadlines, weekly team note, figure alerts) and shows them in a "MAYA" tab of the 🔔 bell, once per period per person on any device, with mutes set by asking her.

**Architecture:** A plug-in `maya/alerts.js` (`window.MAYAALERTS`) works out the signed-in person's alerts in their own browser when the MMS opens, from data the page already reads, and stores them in `maya_alerts` (unique per person and key). Mutes live in `maya_alert_mutes`. The bell learns a `maya` tab through `window.mayaAlertCount` / `window.mayaAlertTabHtml`, the same hooks `evidence.js` uses. MAYA gets the chat commands.

**Tech Stack:** plain browser JavaScript (no build), Supabase (Postgres + RLS), the kit at `C:/Users/ADMiN/AppData/Local/Temp/claude/s/523434734882/scratchpad/meettest/` (launch "meet-test", http://localhost:8769) for browser checks.

**Spec:** `docs/superpowers/specs/2026-12-26-maya-acts-first-design.md`

## Global Constraints

- Rule-based only; no AI model, no email/SMS, no paid API, no keys. Never print the Supabase publishable key.
- Every alert is about the recipient's own work, their own direct reports, or figures they may already read. No rows are written for other people (`to_enroll` = the signed-in person, enforced by RLS).
- Once per person per key: `brief:<YYYY-MM-DD>`, `mlr:<report month>:<day>`, `kpi:<month>:<close date or last>`, `team:<week start>`, `fig:<report month>`.
- Guests get nothing. No morning brief on a non-working day (`workingDay`).
- Text in English and Bangla through the page language (`T(en,bn)` in MAYA; alerts.js stores both and shows the one in use).
- Without `supabase/maya_alerts.sql`, alerts are kept in this browser (`localStorage` key `maya.alerts.v1`) and the tab says the System Admin must run the file.
- `maya.js` is CRLF: edit by normalising to `\n`, assert each target once, write back `\r\n`, `node --check`. Other files are LF.
- Load order in `index.html`: meetings.js, evidence.js, maya/files.js, **maya/alerts.js**, maya.js. `v2.0/` mirrors the published files (copy after each task). `.vercelignore` already allows `maya/`.
- No writes on production. Run `graphify update .` after code changes.

## Review Focus

- Two tabs or devices open at once: the unique key must stop a second copy (insert conflict ignored, not an error toast).
- Data still loading at first open (calendar empty, `MLR.status` not loaded, roster empty): no alert from empty data — wait or skip, never "0 tasks today" written for the day.
- A person who is both a supervisor and in Strategic Planning gets the team note and the figure alert, each once.
- A muted type is neither created nor counted; unmuting does not back-fill missed periods.
- Bangla page language: stored alerts show in Bangla; switching language re-renders.

Each line has a check in the task that owns the code (marked **RF**).

---

### Task 1: Store, bell tab and SQL

**Files:**
- Create: `supabase/maya_alerts.sql`, `maya/alerts.js`
- Modify: `index.html` (script tag; `notifCounts`; tab list at the `['in','so',…]` array; tab buttons; tab body), `supabase/SETUP.md`
- Test: kit `achecks.js` (`ACHECKS.a1`)

**Interfaces:**
- Produces: `MAYAALERTS.add({key, kind, title:{en,bn}, body:{en,bn}, action}) → Promise<boolean>` (false when the key exists or the kind is muted); `MAYAALERTS.list() → alert[]` newest first, last 30 days; `MAYAALERTS.unseen() → alert[]`; `MAYAALERTS.markSeen()`; `MAYAALERTS.mute(kind, on) → Promise`; `MAYAALERTS.muted(kind) → boolean`; `MAYAALERTS.KINDS = ['brief','deadline','kpi','team','figures']`; `MAYAALERTS.local → boolean` (no table); `window.mayaAlertCount()`, `window.mayaAlertTabHtml() → {tools, body}`. `action` is one of `{go:'<view>'}`, `{cal:'<YYYY-MM-DD>'}`, `{maya:'<question>'}`; a button runs it (`go` → the page's `go(view)`, `cal` → calendar on that day, `maya` → `MAYA.ask`).

- [ ] **Step 1: Write the failing checks** `ACHECKS.a1()` in kit `achecks.js`:
  - `typeof MAYAALERTS === 'object'` and `MAYAALERTS.KINDS.length === 5`
  - `await add({key:'test:1',…})` → true; a second `add` with the same key → false; `list().filter(a=>a.key==='test:1').length === 1` **RF (two copies)**
  - bell: `notifCounts().maya === 1`; opening the bell's MAYA tab shows the title; after opening, `mayaAlertCount() === 0`
  - `await mute('brief', true)`; `add({key:'brief:x',kind:'brief'})` → false; `muted('brief') === true` **RF (muted not created)**
  - page language set to Bangla → the tab shows the `bn` title **RF (Bangla)**
- [ ] **Step 2: Run** `ACHECKS.a1()` in tab after copying files to the kit. Expected: FAIL, `MAYAALERTS is not defined`.
- [ ] **Step 3: SQL** `maya_alerts(id text pk default gen_random_uuid()::text, to_enroll text not null references employees(enroll) on delete cascade, key text not null check (char_length(key) <= 120), kind text not null check (kind in ('brief','deadline','kpi','team','figures')), title jsonb not null, body jsonb, action jsonb, created_at timestamptz default now(), seen_at timestamptz, unique (to_enroll, key))`; `maya_alert_mutes(enroll text references employees(enroll) on delete cascade, kind text, primary key (enroll, kind))`. RLS on both: select/insert/update/delete only where the enroll column = `app.my_enroll()` and not a guest; update limited to `seen_at` via grant on that column. Audit trigger, Realtime publication, `revoke all … from anon`. Safe to re-run, as `evidence.sql`.
- [ ] **Step 4: Implement `maya/alerts.js`** following `evidence.js`: `on()` = signed in, not guest; load own rows (`created_at` ≥ 30 days ago) and mutes at sign-in and from `ordersLoad`; `add` uses `upsert(..., {onConflict:'to_enroll,key', ignoreDuplicates:true})` and returns whether a row came back; a missing-table error switches to `local` mode. Tab HTML: one row per alert (title, body, time, action button), unseen first; opening the tab calls `markSeen()` and `renderOrdersBell()`. Add the `maya` tab to `index.html` beside `evid` (count, `['in',…,'maya']` list, `tabBtn('maya','MAYA',c.maya)` first in the row, body branch).
- [ ] **Step 5: Run** `ACHECKS.a1()`. Expected: all PASS. Then run the earlier suites t1–t3, t5–t11 (t4 data caveat). Expected: unchanged.
- [ ] **Step 6: Commit** `maya/alerts.js supabase/maya_alerts.sql index.html supabase/SETUP.md` (+ v2.0 copies): "MAYA alerts: store, bell tab and SQL".

### Task 2: Morning brief and deadline alerts

**Files:** Modify `maya/alerts.js`; Test kit `achecks.js` (`ACHECKS.a2`)

**Interfaces:**
- Consumes: Task 1 `add`, `muted`.
- Produces: `MAYAALERTS.run(now?: Date) → Promise<string[]>` (keys created this run; runs all rules, each in try/catch); called once the calendar, roster and `MLR` are ready after sign-in, and again at most hourly. `MAYAALERTS.rules` = `{brief, mlr, kpi, team, figures}` (each `async (ctx) → alert|alert[]|null`, `ctx = {today:'YYYY-MM-DD', now:Date, me}`) so checks can call one rule with a fixed date.

- [ ] **Step 1: Failing checks** `ACHECKS.a2()`:
  - `rules.brief({today: <a working day with 2 open, 1 overdue, 1 done-without-evidence item seeded in the calendar>})` → title contains "2"; body mentions overdue 1 and evidence 1; `action.cal === today`
  - `rules.brief` on a holiday/weekend → null
  - with `state.calendar` empty because it hasn't loaded, `run()` creates no `brief:` key **RF (loading)**
  - `rules.mlr({today:'2026-12-02'})` for a person whose report for November is missing → title says "due 5 December 2026", key `mlr:2026-11-01:2`; on `'2026-12-05'` → "due today"; on `'2026-12-03'` → null; for a person who has submitted → null; for a person who doesn't report → null
  - `rules.kpi` with `KPIM.cfg = {hasDay:true, openDay:27}`, today 3 days before the window closes (`'2027-01-23'` for the window 27 Dec–26 Jan), the person has active `kpi_defs` and no `kpi_approvals` row for `2026-12-01` → alert; key `kpi:2026-12:3`; on `'2027-01-26'` → "last day"; with an approvals row → null
- [ ] **Step 2: Run.** Expected: FAIL (`rules` undefined).
- [ ] **Step 3: Implement.**
  - **brief:** open today = occurrences of today not done (`calOccursOn`/`occ` logic as MAYA's `todayOpenCount`), overdue = MAYA's `overdueList()` equivalent, meetings today from `MEET.meetings()`, done in the last 7 days without evidence. Reuse MAYA's helpers through `window.MAYA` where they exist (add `MAYA._brief()` returning `{open, overdue, meetings, noEvidence}` in maya.js rather than copying the logic).
  - **mlr:** month = `MLR` report month (`reportMonth()` equivalent: last month); the person reports if `MLR.cover` has their enroll or their function's gate is `pr`; submitted = `MLR.status` has a row for each of their SBUs that isn't `missing`. Days 2 and 5 only.
  - **kpi:** close date = day before `openDay` of the month after the open month (only when `cfg.hasDay`; otherwise the last day of the month). Has KPIs = `kpi_defs` active row for the enroll; submitted = `kpi_approvals` row for the month. Alert 3 days before close and on the close date.
- [ ] **Step 4: Run** `ACHECKS.a2()` then `a1`. Expected: PASS.
- [ ] **Step 5: Commit** "MAYA alerts: morning brief and report/KPI deadlines".

### Task 3: Weekly team note and figure alerts

**Files:** Modify `maya/alerts.js`; Test `ACHECKS.a3`

**Interfaces:**
- Consumes: `perfLive(cal, stats, period, name, start, leaveDays)` (index.html), `cloud.roster`, `employee_state`, `mlr_status` / `mlr_offline_calc` RPCs (same shapes MAYA's `loadReports` reads: `sbu, label, status, revenue, spend, romi`).

- [ ] **Step 1: Failing checks** `ACHECKS.a3()`:
  - roster where two people have `supervisor` = my name: `rules.team({today:'2026-12-27'})` (a Sunday) → one alert listing both names with done / late / without evidence for 20–26 Dec; key `team:2026-12-20`; on a Monday with no alert yet this week → the same week; with nobody reporting to me → null
  - a direct report whose `employee_state` the database hides → their line says "can't see their calendar" (no zeros)
  - `rules.figures({today:'2026-12-06'})` as Strategic Planning with November revenue for AIL −30% vs October and an SBU `missing` → one alert naming AIL (−30%) and the missing SBU; key `fig:2026-11-01`; as a plain member → null; on `'2026-12-04'` → null
  - a person who is both a supervisor and Strategic Planning gets both alerts, once each across two `run()` calls **RF**
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.** Week = Sunday to Saturday before `today`'s week; `perfLive` with `period = {from, to, cutoff: to}`; late = its overdue list; without evidence = done with blank `evidence`. Figures: from the 6th, compare the report month with the month before per SBU on `revenue` and `romi`; flag |change| > 25% where the earlier value is non-zero; list SBUs whose status is `missing`. Null when nothing to say.
- [ ] **Step 4: Run** `a3`, `a2`, `a1`. Expected: PASS.
- [ ] **Step 5: Commit** "MAYA alerts: weekly team note and figure alerts".

### Task 4: MAYA commands and wrap-up

**Files:** Modify `maya.js`, `supabase/SETUP.md`; v2.0 copies; Test `ACHECKS.a4`

- [ ] **Step 1: Failing checks** `ACHECKS.a4()`: `MAYA.ask('stop the morning brief')` → reply confirms and `MAYAALERTS.muted('brief')`; `'turn the morning brief back on'` → unmuted; `'mute figure alerts'` → `figures` muted; `'my alerts'` → lists the five types with on/off chips and the unseen alerts; Bangla "সকালের ব্রিফ বন্ধ করো" → brief muted; with two unseen alerts, `MAYA.ask('brief')` mentions "2 alerts from MAYA" with a chip opening the bell's MAYA tab; "stop" alone does not mute anything.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement** a `kbAlerts(q)` early in `respond` (before `kbDo`), matching mute/unmute verbs (stop, mute, turn off, pause / start, unmute, turn on, back on; বন্ধ / চালু) plus a type word (morning brief/brief, deadline/report reminder, kpi, weekly/team note, figure/figures/numbers alerts); "my alerts"/"alert settings". Add the unseen-alert line to `showBrief`. Help menu line in en and bn.
- [ ] **Step 4: Run** `a4`, `a1`–`a3`, and t1–t3, t5–t11. Expected: PASS (t4 data caveat).
- [ ] **Step 5:** SETUP.md section "MAYA alerts" (run `maya_alerts.sql`; what each alert is; mutes; no scheduled job). Copy to v2.0, `graphify update .`, commit "MAYA alerts: mute and list by chat".
