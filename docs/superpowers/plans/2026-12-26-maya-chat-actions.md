# MAYA does it for you in chat — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** From chat, MAYA sends leave and movement, decides sign-offs and KPI reports, rates a team member (supervisors and CBDO), and marks done / moves several calendar activities at once — each after a confirm tap.

**Architecture:** One new section in `maya.js` ("6t. Do it for me") with a `kbAct(q0, orig)` router and one flow per action (the `S.flow = { name, data, step, handle }` pattern of meetings). Every save calls the page's own database function or calendar helper. One SQL file widens team rating to the CBDO.

**Tech Stack:** Plain browser JavaScript, Supabase JS client (`cloud.sb`), the test kit at `C:/Users/ADMiN/AppData/Local/Temp/claude/s/523434734882/scratchpad/meettest/` (mock Supabase, http://localhost:8769, tab-6).

**Spec:** `docs/superpowers/specs/2026-12-26-maya-chat-actions-design.md`

## Global Constraints

- Rule-based only; no AI or paid service; one SQL file only (`supabase/kpi_assessments_cbdo.sql`).
- Nothing is saved, sent or decided without a tap on a confirm chip.
- Each save calls the same function the page uses: `leave_request`, `leave_cancel`, `movement_request`, `signoff_decide`, `kpi_approval_decide`, `kpi_assessment_save`, the app's `calSetStatus`/`persist`, `signoffSend`; then `ordersLoad(false)` where the page does.
- Every reply in English and Bangla via `T(en, bn)`; all user and DB text through `escH`.
- maya.js is CRLF (edit via Python: normalise to `\n`, assert each target once, write `\r\n`, `node --check`); index.html, SQL LF.
- `v2.0/` mirrors: copy maya.js after each task.
- Never print the Supabase key; no writes to production; test only in the kit.
- After code changes run `graphify update .`.
- `kbAct` sits in `respond()` just before `kbDo` (after the `early` chain); its patterns are commands only — "how do I apply for leave", "who approves my leave", "what is a sign-off" keep their current answers (existing kit suites t1–t11, a1–a5, g1–g5 stay green).

## Review Focus

- A how-to question ("how do I apply for leave", "how to rate my team", "how do I move a task") must not start a flow.
- A name that matches two people (rating), or a day with no matching activities (bulk): MAYA asks or says so, never guesses.
- Bulk done on items with a sign-off person: with evidence → submitted with it; without → left out with the reason; MLR items always left out; Undo only for items that sent no sign-off.
- Signed out, guest, or viewing another calendar read-only: each action refuses with the reason (bulk follows `writable()`).
- A database refusal (locked month, not your team member, leave already started) reaches the person as a plain sentence, and nothing is shown as saved.

---

### Task 1: Leave and movement from chat

**Files:**
- Modify: `maya.js` (new section "6t. Do it for me" before `/* a 📊 button after every Google Sheet link`; `kbAct` call in `respond()`; help lines)
- Test: kit `hchecks.js` → `HCHECKS.h1()` (new file, same helper style as `gchecks.js`)

**Interfaces:**
- Consumes: `leaveApprover()`, `leaveMine()`, `leaveCanCancel(l)`, `movement.missing`, `ordersLoad(false)`, `parseDateQ(t)`, `workingDay(ds)`, `MEET.normTime(v)` (time parsing), `signedIn()`, `guest()`.
- Produces:
  - `kbAct(q0, orig) -> fn | null` (router; later tasks add branches)
  - `parseLeave(text) -> { from, to, reason } | null` (null when the text isn't a leave command)
  - `parseMovement(text) -> { kind, from, to, start, end, location, reason } | null`
  - `actCard(html, chips)` small helper: `say(html, { pose:'think', noFb:true, chips })`

- [ ] **Step 1: Write h1** (kit `hchecks.js`; reset `mockdb` leave/movement rows before and restore after):
```js
ok('leave: dates and reason read', /5 Jan 2027/.test(r) && /6 Jan 2027/.test(r) && /family event/i.test(r) && /2 days/.test(r))   // ask('leave on 5 and 6 Jan 2027 for a family event')
ok('leave: names the approver', /goes to/i.test(r))
ok('leave: nothing saved before Send', MOCK_DB().leave_requests.length === n0)
ok('leave: Send saves one request', MOCK_DB().leave_requests.length === n0 + 1 && last.from_date === '2027-01-05' && last.to_date === '2027-01-06')
ok('leave: asks for the date when missing', /which day|কোন দিন/i.test(await ask('I need leave')))
ok('leave: Bangla', /5 Jan 2027|৫ জানু/.test(await ask('৫ জানুয়ারি ২০২৭ ছুটি চাই')))
ok('leave: how-to stays a guide answer', !/goes to/i.test(await ask('how do I apply for leave')))
ok('cancel my leave lists cancellable', /Cancel/.test(await ask('cancel my leave')))
ok('movement: asks location then reason', ...)   // ask('official tour on 7 Jan 2027') → asks where → 'Chattogram factory' → asks why → 'dealer audit'
ok('movement: card shows 9:00 AM – 6:00 PM default', /9:00 AM/.test(r) && /6:00 PM/.test(r))
ok('movement: Send saves kind official_tour', last.kind === 'official_tour' && last.location === 'Chattogram factory')
ok('movement: out station from Bangla', /Out Station/i.test(await ask('আউট স্টেশন গাজীপুর আগামীকাল')))
ok('guest refused', /registered|নিবন্ধিত/i.test(...))   // with isGuest stubbed true
ok('help mentions leave', /leave/i.test(await ask('help')))
```

- [ ] **Step 2: Run h1 in tab-6** — Expected: FAIL (no card; nothing saved).
- [ ] **Step 3: Implement** `kbAct`, `parseLeave`, `parseMovement`, the leave flow (`S.flow.name === 'leave'`, steps `dates` → card), the movement flow (steps `kind`, `dates`, `location`, `reason` → card; time typed at the card step changes start/end), the "cancel my leave/movement" list (`leave_cancel` / `movement_cancel`), the help lines in both languages. Command patterns: leave/ছুটি/day off with a date or "I need/want/apply/take leave"; not when the text starts with how/what/who/where/when/why/can I/should I.
- [ ] **Step 4: Run h1** — Expected: PASS all; then the full regression (`g1–g5, a1–a5, t1–t11`) — Expected: all pass.
- [ ] **Step 5: Commit** `git add -- maya.js v2.0/maya.js && git commit -m "MAYA acts: leave and movement from chat"`

### Task 2: Sign-off decisions from chat

**Files:** Modify `maya.js`; Test kit `HCHECKS.h2()`.

**Interfaces:**
- Consumes: `orders.so` (rows with `signoff_enroll`, `owner_enroll`, `activity`, `occ_date`, `evidence`, `decision`, `kind`, `cal_id`), `nameOfEnroll`, `ordersLoad(false)`, `rpc('signoff_decide', { p_ids, p_decision, p_note, p_fields: null })`.
- Produces: `pendingSignoffs() -> rows` (kind 'done', decision 'pending', signoff_enroll = me); `kbAct` branch for sign-offs.

- [ ] **Step 1: Write h2** (seed 3 pending sign-off events for the signed-in user, one with `cal_id 'mlr:…'`):
```js
ok('lists 3 with owner and activity', /3/.test(r) && /Dealer meet/.test(r))     // ask('my sign-offs')
ok('Approve on one saves approved', ev(id1).decision === 'approved')
ok('Revision asks for a note, then confirms', /what needs to change|কী বদলাতে/i.test(r1) && ev(id2).decision === 'pending' && (after confirm) ev(id2).decision === 'revision' && ev(id2).decision_note === 'add shelf photos')
ok('Reject with a note', ...)
ok('approve all lists first, then Approve all N', /Approve all 2/.test(r) && none decided before the tap && all approved after)
ok('none pending → says so', /no sign-offs|কোনো সাইন-অফ/i.test(...))
ok('decisions say they cannot be undone', /can't be undone|ফেরানো যাবে না/i.test(card))
ok('Bangla phrase', ... ask('আমার সাইন-অফ'))
ok('what is a sign-off stays an answer', !/Approve/.test(await ask('what is a sign-off')))
```
- [ ] **Step 2: Run h2** — Expected: FAIL.
- [ ] **Step 3: Implement** the list (at most 10 shown, "N more" counted), per-item chips Approve / Revision / Reject, the note step (`S.flow.name === 'so-note'`), approve-all, `ordersLoad(false)` after each save, help lines.
- [ ] **Step 4: Run h2, then the full regression** — Expected: all pass.
- [ ] **Step 5: Commit** `"MAYA acts: decide sign-offs from chat"`

### Task 3: KPI approvals and team rating

**Files:**
- Create: `supabase/kpi_assessments_cbdo.sql` (re-creates `kpi_assessment_save` with the check `app.is_supervisor_of(p_enroll) or app.my_fn() = 'cbdo' or app.my_role() = 'admin'`; everything else unchanged; ends with a check select; safe to run twice)
- Modify: `maya.js`; kit `mock.js` (rpc `kpi_queue`, `kpi_approval_decide`, `kpi_assessment_save` with the new rule, table `kpi_approvals`, `kpi_assessments`)
- Test: kit `HCHECKS.h3()`

**Interfaces:**
- Consumes: `rpc('kpi_queue')` → `kpi_approvals` rows (`id, enroll, emp_name, month, kpi_code, kpi_name, unit, target, actual, status`); `rpc('kpi_approval_decide', { p_ids, p_decision:'approved'|'revision', p_note })`; `rpc('kpi_assessment_save', { p_enroll, p_month:'YYYY-MM-01', p_ratings:{quality,ownership,collaboration,communication,initiative}, p_note })`; `from('kpi_assessments').select('*').eq('enroll', e).eq('month', m)`; roster matcher used by meetings (`parseAttendees` people part) or `cloud.roster`; `cloud.me.function_key`, supervisor via `normName(e.supervisor) === normName(cloud.me.name)`.
- Produces: `canRate(enroll) -> bool` (supervisor of them, or function `cbdo`; never self); `parseRate(text) -> { who, scores:[5]|null, month, note } | null`.

- [ ] **Step 1: Write h3:**
```js
ok('KPI approvals grouped by person and month', /Rahim/.test(r) && /November 2026/.test(r) && /Approve all 2/.test(r))   // ask('KPI approvals')
ok('Approve all saves approved', rows.every(x => x.status === 'approved'))
ok('Send back needs a note', ...status 'revision' with note)
ok('rate: card shows five labelled scores and 4.0 of 5', /Quality of work: 4/.test(r) && /4\.0/.test(r))   // ask('rate Rahim 4 4 5 3 4') as Rahim's supervisor
ok('rate: nothing saved before Save', no kpi_assessments row)
ok('rate: Save stores ratings', row.ratings.collaboration === 5 && row.score === 0.8)
ok('rate: replaces names the earlier rater', /replaces 3\.8 from/.test(r2))
ok('rate: asks scores one by one when missing', ...)
ok('rate: ambiguous name asks which', ...)
ok('rate: not supervisor nor CBDO → refused with reason', /supervisors and the CBDO/i.test(r))   // admin without team included
ok('rate: CBDO may rate a non-direct report', saved)
ok('rate: self refused', ...)
ok('rate: database refusal (locked month) shown, nothing saved', ...)
ok('how to rate my team stays an answer', !/Save/.test(...))
ok('Bangla: KPI অনুমোদন', ...)
```
- [ ] **Step 2: Run h3** — Expected: FAIL.
- [ ] **Step 3: Implement** the SQL file, the KPI approvals list and decisions, the rating parse / ask-scores flow (`S.flow.name === 'rate'`), the existing-row read for "replaces …", help lines; mark the KPI page to reload (`KPIM.team.rows = null; KPIM.ms.loaded = false` when present).
- [ ] **Step 4: Run h3, then the full regression** — Expected: all pass.
- [ ] **Step 5: Commit** `"MAYA acts: KPI approvals and team rating (CBDO may rate anyone)"` with the SQL file.

### Task 4: Bulk mark done / start / move

**Files:** Modify `maya.js` (extend `kbDo` or a `kbAct` branch before the single-item regexes); Test kit `HCHECKS.h4()`.

**Interfaces:**
- Consumes: `todayPool()`, `overduePool()`, `occ(c, ds)` / the day pool used by `showDay`, `findTasks(phrase, pool)`, `st(c, ds)`, `calSetStatus(c, ds, status)`, `persist()`, `signoffPerson(c)`, `signoffSend(c, kind, x)`, `evidLink(v)`, `writable()`, `parseDateQ`, `workingDay`.
- Produces: `bulkPool(scope, words) -> [{ c, ds, so, ev, why }]` where `why` ∈ '', 'needs evidence', 'mlr', 'repeats'; the bulk confirm list (`data-act-list`, `input[data-act-i]`, at most 30).

- [ ] **Step 1: Write h4** (seed today: 'Vendor visit A', 'Vendor call B' (sign-off person, evidence link), 'Vendor brief C' (sign-off person, no evidence), 'Shop audit' ; Friday: two one-off items and one weekly repeat; an MLR item today):
```js
ok('bulk done lists vendor items only', /Vendor visit A/.test(r) && !/Shop audit/.test(r))   // ask("mark all of today's vendor tasks done")
ok('needs evidence item unticked and disabled with reason', box(C).disabled && /needs evidence/i.test(r))
ok('nothing changed before the tap', statuses unchanged)
ok('done: A done, B done and submitted with its evidence', st(A)==='done' && st(B)==='done' && signoff_events has B kind done evidence)
ok('Undo offered only for items without a sign-off; result names B as sent', /sent to .* for sign-off/i.test(r) && Undo restores A only)
ok('MLR item never in bulk', !/MLR item/.test(r))
ok('move Friday to Sunday: one-offs ticked, repeat listed as left', /repeats/i.test(r))
ok('move saves dates; Undo restores', ...)
ok('non-working target flagged', ...)
ok('single "mark Vendor visit A done" still the single path', no data-act-list)
ok('read-only calendar refused via writable()', ...)
ok('Bangla: আজকের সব কাজ শেষ', ...)
ok('how do I move a task stays an answer', ...)
```
- [ ] **Step 2: Run h4** — Expected: FAIL.
- [ ] **Step 3: Implement** bulk detection (all / every / everything / সব, or a day possessive "Friday's"), the pools, the tick list, done/start save (`calSetStatus` + one `persist()`, then `signoffSend` for evidence items; start sends `'status'` as `signoffOnStatus` does), move save, Undo, help lines.
- [ ] **Step 4: Run h4, then the full regression** — Expected: all pass.
- [ ] **Step 5: Commit** `"MAYA acts: bulk mark done, start and move"`

## Final checks

- Full kit regression `h1–h4, g1–g5, a1–a5, t1–t11` green.
- `v2.0/maya.js` identical to `maya.js`.
- `graphify update .`
