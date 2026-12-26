# MAYA files feed the MMS — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A file open in MAYA's chat can become calendar activities, be checked against the Monthly Leadership Reports, and pre-fill a Brand person's report draft.

**Architecture:** A new plug-in `maya/feed.js` (`window.MAYAFEED`) holds the pure logic: finding columns, units and months, matching SBU names, building plan rows, comparing figures, merging a draft. `maya.js` wires it into chat (chips under a file summary, phrases, confirm lists) and does the saving. `maya/files.js` also keeps Word tables as sheets. `mlr.js` exposes `openForm`.

**Tech Stack:** Plain browser JavaScript, Supabase JS client (existing `cloud.sb`), the test kit at `C:/Users/ADMiN/AppData/Local/Temp/claude/s/523434734882/scratchpad/meettest/` (mock Supabase, http://localhost:8769).

**Spec:** `docs/superpowers/specs/2026-12-26-maya-files-feed-mms-design.md`

## Global Constraints

- Rule-based only; no new tables, SQL or keys; no AI or paid service.
- Nothing is saved or sent without a click; the report is never submitted by MAYA.
- Every reply in English and Bangla via `T(en, bn)`.
- maya.js is CRLF (edit via Python: normalise to `\n`, assert each target once, write `\r\n`, `node --check`); feed.js, files.js, mlr.js, index.html LF.
- `v2.0/` mirrors: copy maya.js, maya/feed.js, maya/files.js, mlr.js; add the script tag to `v2.0/index.html` too.
- Never print the Supabase key; no writes to production; test only in the kit.
- After code changes run `graphify update .`.

## Review Focus

- A plan bigger than 40 dated rows, or the same plan dropped twice: only 40 listed, the rest counted; rows already on the calendar unticked "already on your calendar".
- Bangla headers and months ("তারিখ", "কাজ", "নভেম্বর", Bangla digits) are found like English ones.
- The person is viewing someone else's calendar they may not edit, or is a guest: no add offered; MAYA says why.
- A sheet with a "Total" row or several rows per SBU (zones): totals row not counted twice; SBU rows summed.
- A draft field the person already typed: kept, listed as "kept your figure"; a month mismatch asks before filling.

---

### Task 1: Feed helpers and Word tables

**Files:**
- Create: `maya/feed.js`
- Modify: `maya/files.js` (readDocx keeps tables), `index.html` (script tag `<script src="maya/feed.js"></script>` after `maya/files.js`)
- Test: kit `gchecks.js` → `GCHECKS.g1()`

**Interfaces:**
- Consumes: `MAYAFILES` sheet shape `{ name, cols:[{name,type:'date'|'number'|'category'|'text',values,pc,money}], nRows }`; date values are `Date`.
- Produces (`window.MAYAFEED`):
  - `planCols(sheet) -> { act, start, end, hours, objective, details } | null` (column indexes; null without an activity-like and a date column)
  - `planRows(sheet, { today:'YYYY-MM-DD', calendar:[], max:40 }) -> { rows:[{activity, date, endDate, hours, objective, details, dup, past, tick}], skipped:{noDate, noAct}, more }`
  - `sbuOf(cell, sbus) -> sbu | ''` (rules in spec "SBU name matching"; ambiguous → '')
  - `unitOf(colName, titleText) -> { mult, name:'taka'|'thousand'|'lakh'|'crore'|'million' }`
  - `monthOf(text) -> 'YYYY-MM' | ''` (English and Bangla month names, "Nov-26", "11/2026", Bangla digits)
  - `figures(model, sheetIdx, sbus, month) -> { ok, reason, sbuCol, measure:{name, kind:'mlr'|'sales'}, unit, month, monthFrom:'column'|'rows'|'assumed', per:{sbu: number}, extra:{gp:{sbu},nc:{sbu}}, unknown:[cell] }`
  - `model.tables` on Word models: array of sheets built with `buildSheet` (export `MAYAFILES.buildSheet` too)

- [ ] **Step 1: Write g1 in kit `gchecks.js`**

Assertions (each `ok(name, cond, got)`):
```js
ok('plan cols found', MAYAFEED.planCols(sh([['Activity','Start date','End date','Hours'],['Billboard',d('2027-01-05'),d('2027-01-09'),2]])).act === 0)
ok('Bangla plan headers', MAYAFEED.planCols(sh([['কাজ','তারিখ'],['লিফলেট',d('2027-01-05')]])) !== null)
ok('no date col → null', MAYAFEED.planCols(sh([['Activity','Owner'],['x','y']])) === null)
// planRows: past row unticked, dup unticked, >40 rows → 40 listed and more === n-40, row without date counted in skipped.noDate
ok('sbuOf ACCL forms', ['ACCL','Cement','Akij Cement','ACCL (Cement)'].every(c => MAYAFEED.sbuOf(c, SBUS) === 'ACCL'))
ok('sbuOf Ispat', MAYAFEED.sbuOf('Ispat', SBUS) === 'AIL')
ok('sbuOf unknown', MAYAFEED.sbuOf('Akij', SBUS) === '')
ok('unit lakh', MAYAFEED.unitOf('Sales (Lakh)').mult === 1e5)
ok('unit crore bn', MAYAFEED.unitOf('বিক্রি (কোটি)').mult === 1e7)
ok('monthOf', MAYAFEED.monthOf('Sales Nov-26.xlsx') === '2026-11' && MAYAFEED.monthOf('নভেম্বর ২০২৬') === '2026-11')
// figures: SBU rows with zones summed; Total row ignored; months-across-top picks Nov column; date column filters to month; header lakh multiplied
ok('docx table kept', model.tables.length === 1 && model.tables[0].cols.length === 3)   // a 3-column Word table read through MAYAFILES.read
```
`sh(aoa)` = `MAYAFILES.buildSheet('t', aoa)`; `SBUS` = the 10 seed SBUs; `d(s)` = `new Date(s+'T00:00')`. Word test: build a .docx Blob with a table via the vendored mammoth-compatible fixture in the kit (`fixtures/plan.docx`; create it with python-docx in the scratchpad).

- [ ] **Step 2: Run `GCHECKS.g1()` in tab-6 — Expected: FAIL (MAYAFEED undefined)**
- [ ] **Step 3: Implement feed.js functions with the signatures above; in files.js `readDocx` also collect each `<table>` into an array of rows (cell text per `td/th`) and `model.tables = tables.map((aoa,i) => buildSheet('Table ' + (i+1), aoa))` (skip tables with < 2 rows); export `buildSheet`. Totals rows: rely on buildSheet's existing TOTAL_ROW drop; in `figures` also skip SBU cells matching /^(grand )?total|সর্বমোট|মোট$/i.**
- [ ] **Step 4: Run g1 — Expected: all PASS; run fchecks t6–t11 — Expected: all PASS (reader unchanged for sheets)**
- [ ] **Step 5: Copy to kit + v2.0, add the script tag to both index.html files, `graphify update .`, commit "MAYA feed: column, unit, month and SBU finding; Word tables"**

### Task 2: Plan → calendar

**Files:**
- Modify: `maya.js` (file chips, phrases, confirm list, save, undo; help lines en/bn)
- Test: `GCHECKS.g2()`

**Interfaces:**
- Consumes: `MAYAFEED.planCols/planRows`; maya.js `writable()`, `appState()`, `persist()`, `uid`, `whose()`, `currentProfileName()`, `personName()`, `S.file`.
- Produces: `feedChips(model, idx) -> chip[]` appended to `showFile` chips (used again by Tasks 3–4); `kbFeed(t, orig) -> fn | null` called in `respond()` right after `kbFile` (before learned answers).

- [ ] **Step 1: Write g2**
```js
// open a plan sheet (3 future rows, 1 past, 1 already on calendar, 1 no date) via MAYA.file(...)
ok('chip offered', /Add these to my calendar/.test(reply))
ok('confirm lists 5, ticks 3', listed === 5 && ticked === 3 && /1 row skipped/.test(reply))
ok('add saves 3 with plan details', added.length === 3 && added.every(c => /Added by MAYA from plan\.xlsx/.test(c.details)))
ok('range row is a range', added.find(c => c.activity === 'Billboard').endDate === '2027-01-09')
ok('undo removes exactly them', state.calendar.length === before)
ok('Bangla phrase "এটা ক্যালেন্ডারে যোগ করো" opens the confirm', /যোগ/.test(replyBn))
ok('not writable (guest) → no add, says why', !/Add these/.test(guestReply) && /sign in|can.t add/i.test(guestReply))
ok('60 dated rows → 40 listed, "20 more"', ...)
ok('help mentions plans', /plan/i.test(help))
```
- [ ] **Step 2: Run — Expected: FAIL (no chip)**
- [ ] **Step 3: Implement.** Confirm list is HTML checkboxes (`data-feed-i`) inside the MAYA bubble with buttons "➕ Add N activities" (count updates on tick change) and "Cancel". Item shape = `saveAdd`'s, plus `timeline:'range', endDate` when an end date exists and differs, `category:'Repetitive'`. One `persist()` for all. Undo = filter out those ids, `persist()`. Weekend/holiday dates carry the same note the single add flow shows (`holidayOn`, `workingDay`). After saving, chips "↩️ Undo" and "📅 Open the calendar" (sets `ui.calMonth` to the first row's month, `go('calendar')`). Month asked in a question is read with `MAYAFEED.monthOf(orig)` first, then the file name / sheet name, then the last report month.
- [ ] **Step 4: Run g2 — PASS; a1–a5 and t1–t11 — PASS**
- [ ] **Step 5: v2.0 copy, graphify, commit "MAYA feed: add a plan's rows to the calendar"**

### Task 3: Check a sales sheet against the reports

**Files:**
- Modify: `maya.js`; `maya/feed.js` (`compare`)
- Test: `GCHECKS.g3()`; kit mock: `mlr_reports` rows and `mlr_status` RPC

**Interfaces:**
- Consumes: `MAYAFEED.figures`, `MLR.sbus` (or `mlr_sbus` select), `cloud.sb.from('mlr_reports').select('*').eq('month', m+'-01')`, `cloud.sb.rpc('mlr_status', { p_month })`.
- Produces: `MAYAFEED.compare(fig, reports, status) -> { rows:[{sbu, label, sheet, mms, diff, pct, flag:'ok'|'diff'|'none'|'incomplete', note}], nDiff }` — mms = total_sales of the offline report (kind 'sales') or sum of `revenue` over visible reports (kind 'mlr'); status 'rejected' ignored; 'revision' noted "(sent back)"; diff flagged when |diff| > max(1% of mms, 1); 'mlr' with a required gate missing → 'incomplete' unless the visible part already exceeds the sheet by > 1%.

- [ ] **Step 1: Write g3**
```js
ok('chip offered on SBU sheet', /Check against the reports/.test(r))
ok('names month used', /November 2026/.test(r))
ok('flags AIL only', /1 of 3 SBUs differ/.test(r) && /AIL/.test(r))
ok('lakh header read', /read as lakh/i.test(r))
ok('missing report named', /no report in the MMS/.test(r))
ok('unknown SBU row listed', /not an SBU I know/.test(r) && /Head Office/.test(r))
ok('MLR column vs revenue; PR missing → incomplete', /incomplete/i.test(r2) && /PR report/.test(r2))
ok('sent back marked', /sent back/.test(r3))
ok('Bangla phrase works', /নভেম্বর/.test(rbn))
```
- [ ] **Step 2: Run — FAIL**
- [ ] **Step 3: Implement** compare + chat answer (table, money via MAYA's existing lakh/crore formatter).
- [ ] **Step 4: Run g3 — PASS; regression — PASS**
- [ ] **Step 5: v2.0, graphify, commit "MAYA feed: check a sales sheet against the reports"**

### Task 4: Pre-fill the Brand report draft

**Files:**
- Modify: `mlr.js` (`M.openForm = openForm;` and `M.draftKey = draftKey;` after the functions are defined), `maya.js`, `maya/feed.js` (`mergeDraft`)
- Test: `GCHECKS.g4()`

**Interfaces:**
- Consumes: `MAYAFEED.figures` (extra.gp / extra.nc), `MLR.openForm()`, `MLR.draftKey(month)`, MLR's open SBUs for the gate 'offline' (load via `MLR` state, or `mlr_status` filtered to gate 'offline' + the person's `mlr_cover` SBUs + status 'missing').
- Produces: `MAYAFEED.mergeDraft(draft, fig, openSbus) -> { draft, filled:[{sbu, fields}], kept:[{sbu, field}], skipped:[{sbu, why:'method'|'not open'}] }` — draft shape `{ picked:[], items:[{sbu, total_sales, gp_pct, new_customers, lines:[] ...}] }`; never overwrites a non-empty field; skips items whose method is 'direct' or 'recruit'.

- [ ] **Step 1: Write g4**
```js
ok('chip only for Brand', brandReply has 'Fill my report from this' && prReply lacks it)
ok('fills open SBU', draft.items.find(i => i.sbu === 'ACCL').total_sales == 12500000)
ok('keeps typed figure', draft.items.find(i => i.sbu === 'AEL').total_sales == '999' && /kept your figure/.test(r))
ok('gp and new customers', item.gp_pct == 22.5 && item.new_customers == 14)
ok('direct-entry SBU skipped and said', /direct entry/i.test(r))
ok('month mismatch asks first', /looks like October/.test(rOct) && draftUnchanged)
ok('opens the form', openFormCalled)
ok('never submits', noInsertInMlrReports)
```
- [ ] **Step 2: Run — FAIL**
- [ ] **Step 3: Implement**
- [ ] **Step 4: Run g4 — PASS; full regression (a1–a5, g1–g3, t1–t11) — PASS**
- [ ] **Step 5: v2.0, graphify, commit "MAYA feed: fill the Brand report draft from a sheet"**
