# MAYA explains report figures — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Under every revenue / spend / ROMI answer MAYA adds "What this means" (what moved, where it's heading, how it compares, at most three lines), answers "are we on track" from the Monthly Reports targets, and understands "why / compare / on track" questions in English and Bangla.

**Architecture:** A new pure plug-in `maya/insight.js` (`window.MAYAINSIGHT`, the `maya/feed.js` pattern: arithmetic and wording data only, no DOM, no fetching) turns rows already loaded by `loadReports` / `mlr_kpi` into insight objects. `maya.js` section 6p fetches the extra months, calls it, renders the lines with `T()`, and routes the new questions. No SQL file.

**Tech Stack:** Plain browser JavaScript, Supabase JS client (`cloud.sb.rpc`), test kit at `C:/Users/ADMiN/AppData/Local/Temp/claude/s/523434734882/scratchpad/meettest/` (mock Supabase, http://localhost:8769, tab-6).

**Spec:** `docs/superpowers/specs/2026-12-27-maya-insight-design.md`

## Global Constraints

- Rule-based only; no AI, paid API or key; **no SQL file** (targets come from the existing `public.mlr_kpi(p_month)`).
- At most **three** insight lines per answer, only those that apply; heading `What this means` / `এর মানে`.
- Insight uses **approved** figures only, and only **complete SBU-months** (every row `mlr_status` returns for that SBU and month — Brand, PR, any gate it lists — has status `approved`). Rows with status `missing`, `pending`, `revision` make the SBU-month incomplete; `rejected` rows are ignored.
- A figure that comes back `null` is hidden: never used in a change, rank, average or forecast. Scope is labelled from what is visible ("PR revenue", "of the 9 SBUs you can see").
- Change under **±5 %** → "flat". Forecast needs **≥ 3** approved months, else `too early to forecast — N months of data`. Run-rate = average of the last (up to) three complete months. Last-year comparison only when the same month a year earlier is complete.
- Never name a cause MAYA can't see: only figure words (revenue, spend, ROMI, target), never "campaign", "market", "failed".
- Targets: `target_crore × 10,000,000` = BDT, then `money()`. Targets are per person; a function's target = sum of its people's.
- Every reply in English and Bangla via `T(en, bn)`; DB text through `escH`.
- maya.js is CRLF (edit via Python: normalise to `\n`, assert each target once, write `\r\n`, `node --check`); after each edit run the duplicate-function check `grep -oE "^\s*(async )?function [A-Za-z0-9_]+" maya.js | sed -E 's/.*function //' | sort | uniq -d` (must print nothing). New file `maya/insight.js` is LF.
- `v2.0/` mirrors: copy `maya.js` and `maya/insight.js`, and add the `<script>` tag to `v2.0/index.html` too. `.vercelignore` already publishes `maya/`.
- Never print the Supabase key; no writes to production; test only in the kit (stub `window.todayISO`).
- After code changes run `graphify update .`.
- Work on branch `maya-insight`, cut from main.

## Review Focus

- An SBU whose Brand report is approved but whose PR report is pending must not produce "revenue down" — it is left out with "PR still waiting for <SBU>".
- A PR-only viewer (Brand figures `null`) gets PR-only insight labelled "PR revenue", never a total that silently drops Brand.
- Today's real data has one owed month (November 2026): every insight line must degrade to the "too early" / nothing-to-compare wording without errors or `NaN`, `Infinity`, `undefined` in the text.
- Previous month zero (new SBU, or revenue 0): no "up ∞ %" — say "first month with revenue" or skip.
- "explain ROMI", "what is ROMI", "how is ROMI calculated", "my kpi target" keep their current answers (glossary / KPI), while "why did ROMI drop" and "are we on track" reach the new ones.

---

### Task 1: The insight arithmetic (`maya/insight.js`)

**Files:**
- Create: `maya/insight.js` (+ copy to `v2.0/maya/insight.js`)
- Modify: `index.html`, `v2.0/index.html` — `<script src="maya/insight.js"></script>` right after `maya/alerts.js`
- Test: kit `ichecks.js` → `ICHECKS.i1()` (new file, `gchecks.js` helper style: `ok(name, pass, got)`, returns `res.slice()`); kit `index.html` gets the same script tag; copy `maya/insight.js` into the kit

**Interfaces:**
- Consumes: rows shaped as `mlr_status` (`{ month:'YYYY-MM-01', sbu, label, gate, status, revenue, spend }`), `mlr_offline_calc` (`{ month, sbu, label, status, revenue, cost_month, romi }`), `mlr_kpi` (`{ enroll, name, function_key, actual, waiting, target_crore, achievement }`).
- Produces (`window.MAYAINSIGHT`):
  - `sbuMonths(status: Row[]) → { [label]: { [ 'YYYY-MM-01' ]: { complete: bool, rev: number|null, sp: number|null, waiting: string[] /* gates not approved */, visible: bool } } }` — `rev`/`sp` summed over the SBU's approved rows; `null` when every row's figure is null; `visible` false when all figures null.
  - `pct(now: number, before: number) → number|null` — `null` when `before` is 0/null or `now` null.
  - `moved(sm, months: string[], opts: { field: 'rev'|'sp', one?: string }) → null | { field, now, before, pct, flat: bool, spPct: number|null, month, prevMonth, n: number /* SBUs counted */, left: [{ label, gates: string[] }] }` — last month vs the month before, over SBUs complete in **both**; `one` restricts to that label.
  - `romiMoved(calc: Row[], months, one?: string) → null | { label?, now, before, revPct, costPct, month, prevMonth }` — approved calc rows only.
  - `compare(sm, months, opts: { field, one?: string }) → null | { rank, of, label, share, avgDiffPct: number|null, prior: number /* months in own average */, partial: bool }` — rank among SBUs complete and visible in the last month; own average over its earlier complete months (needs ≥ 2, else `avgDiffPct: null`); `partial` true when fewer SBUs are visible than exist.
  - `forecast(totalsByMonth: { [m]: number }, opts: { span: 'quarter'|'year', last: 'YYYY-MM-01', target?: number }) → { early: true, months: n } | { early: false, span, label: 'Q1 2027'|'2027', projected, target?: number, gapPct?: number }`.
  - `kpiTargets(rows: KpiRow[]) → { people: [{ name, fn, actual, target /* BDT */, pct }], fns: [{ fn, actual, target, pct }] }` — people with `target_crore > 0` only; sorted by `pct` ascending.
  - `lastYear(sm, months, opts) → null | { pct, month }` — only when month −12 is complete.

- [ ] **Step 1: Write `ICHECKS.i1()` with these checks (all on literal rows; `M=MAYAINSIGHT`)**

```js
const S = (month, label, gate, status, revenue, spend) => ({ month, sbu: label, label, gate, status, revenue, spend });
const rows = [S('2026-12-01','A','offline','approved',3e6,1e6), S('2026-12-01','A','pr','approved',1e6,2e5),
              S('2027-01-01','A','offline','approved',3.3e6,1.3e6), S('2027-01-01','A','pr','approved',1.1e6,2.6e5),
              S('2026-12-01','B','offline','approved',2e6,5e5), S('2027-01-01','B','offline','approved',2e6,5e5), S('2027-01-01','B','pr','pending',1e6,1e5),
              S('2026-12-01','C','offline','approved',1e6,1e5), S('2027-01-01','C','offline','approved',1.02e6,1e5)];
const sm = M.sbuMonths(rows), ms = ['2026-12-01','2027-01-01'];
ok('complete month', sm.A['2027-01-01'].complete === true && sm.A['2027-01-01'].rev === 4.4e6);
ok('half-approved month is incomplete, names the gate', sm.B['2027-01-01'].complete === false && sm.B['2027-01-01'].waiting.includes('pr'));
const mv = M.moved(sm, ms, { field: 'rev' });
ok('moved counts only SBUs complete in both months', mv.n === 2 && Math.round(mv.pct) === 8 && mv.left.some(x => x.label === 'B'));   // A 4.0→4.4, C 1.0→1.02: 5.0→5.42 = +8.4 %
ok('spend change alongside', Math.round(mv.spPct) === 28);                                                                     // A+C spend 1.3e6 → 1.66e6
ok('flat under 5 %', M.moved(sm, ms, { field: 'rev', one: 'C' }).flat === true);
ok('pct guards zero', M.pct(5, 0) === null && M.pct(null, 5) === null);
const hid = M.sbuMonths(rows.map(r => r.gate === 'offline' ? Object.assign({}, r, { revenue: null, spend: null }) : r));
ok('hidden figures are not zeros', hid.C['2027-01-01'].visible === false && M.moved(hid, ms, { field: 'rev', one: 'C' }) === null);
ok('PR-only viewer: change from visible gates only', Math.round(M.moved(hid, ms, { field: 'rev', one: 'A' }).pct) === 10);
const cp = M.compare(sm, ms, { field: 'rev', one: 'A' });
ok('rank among complete SBUs', cp.rank === 1 && cp.of === 2 && cp.avgDiffPct === null);                                        // B incomplete in Jan; only 1 prior month
ok('forecast too early under 3 months', M.forecast({ '2026-12-01': 5e6, '2027-01-01': 5.4e6 }, { span: 'quarter', last: '2027-01-01' }).early === true);
const fc = M.forecast({ '2026-11-01': 4e6, '2026-12-01': 5e6, '2027-01-01': 6e6 }, { span: 'quarter', last: '2027-01-01', target: 18e6 });
ok('quarter forecast = so far + run-rate', fc.early === false && fc.label === 'Q1 2027' && fc.projected === 6e6 + 2 * 5e6 && Math.round(fc.gapPct) === -11);
const kt = M.kpiTargets([{ name: 'Rahim', function_key: 'brand', actual: 9.2e6, target_crore: 1 }, { name: 'Sumi', function_key: 'brand', actual: 5e6, target_crore: 0.5 }, { name: 'X', function_key: 'pr', actual: 1, target_crore: null }]);
ok('people with targets only, BDT', kt.people.length === 2 && kt.people[0].name === 'Rahim' && Math.round(kt.people[0].pct) === 92 && kt.people[0].target === 1e7);
ok('function totals', kt.fns[0].fn === 'brand' && kt.fns[0].target === 1.5e7 && Math.round(kt.fns[0].pct) === 95);
ok('no NaN anywhere', !/NaN|Infinity/.test(JSON.stringify([mv, cp, fc, kt, M.moved(sm, ['2027-01-01'], { field: 'rev' })])));
```

- [ ] **Step 2: Run it to verify it fails**

Copy nothing yet; reload tab-6, then `eval(await (await fetch('/ichecks.js?'+Date.now())).text()); await ICHECKS.i1()`.
Expected: first check FAIL (`MAYAINSIGHT` undefined), rest not run or FAIL.

- [ ] **Step 3: Implement `maya/insight.js` with the signatures in Interfaces**

IIFE, `'use strict'`, no DOM. `forecast`: quarter of `last` = 3 months; `so far` = sum of the given months inside that quarter up to `last`; remaining months × run-rate (average of the last ≤ 3 values by month); `early` when fewer than 3 months are given. `label` `Q<n> YYYY` or `YYYY`. `gapPct = pct(projected, target)`.

- [ ] **Step 4: Add the script tag (root, v2.0, kit) and copy the file to v2.0 and the kit; run `ICHECKS.i1()`**

Expected: all PASS.

- [ ] **Step 5: Commit**

```bash
git add maya/insight.js v2.0/maya/insight.js index.html v2.0/index.html
git commit -m "MAYA insight: the arithmetic (what moved, compare, forecast, targets)"
```

---

### Task 2: "What this means" under the report answers

**Files:**
- Modify: `maya.js` section 6p (`reportAnswer`, new helpers next to it)
- Modify: kit `mock.js` — `mlr_status` / `mlr_offline_calc` read `window.__mlrSeed` when set (`{ status: { 'YYYY-MM': Row[] }, calc: { 'YYYY-MM': Row[] } }`), else today's built-in seed; visibility per row: a `pr`-function viewer sees `revenue`/`spend` only on `gate: 'pr'` rows (others `null`), calc `[]`.
- Test: kit `ichecks.js` → `ICHECKS.i2()`

**Interfaces:**
- Consumes: Task 1's `MAYAINSIGHT.sbuMonths/moved/romiMoved/compare/forecast/lastYear`; existing `loadReports(months)`, `owedMonths`, `MLABEL`, `ym`, `money`, `T`, `escH`.
- Produces: `async function insightFor(R, months, opts: { field: 'rev'|'sp'|'romi', one?: string, scope: string /* 'revenue' | 'PR revenue' */ }) → string` (HTML `<div class="m-insight"><p><b>What this means</b></p><ul>…≤3 li…</ul></div>`, or `''` when no line applies); `function monthsBack(last: string, n: number) → string[]` (owed months only, oldest first).

Line wording (English; Bangla equivalent alongside in `T`):
- moved: `Revenue up 8% on December (5.0 → 5.4 crore); spend up 28%.` / flat: `Revenue flat on December.`; ROMI: `ROMI fell from 210% to 160%: revenue up 4%, cost up 30%.` Append `Not counted: B (PR still waiting).` when `left` is non-empty.
- heading: `At this pace, Q1 2027 lands near <money>.` or `Too early to forecast — 2 months of data.`
- compare: `A has the highest revenue of 2 SBUs (55% of the total); 12% above its own average.` with ` you can see` after `SBUs` when `partial`; last-year clause `, 9% up on January 2026` only when `lastYear` returns.

- [ ] **Step 1: Write `ICHECKS.i2()`**

Stub `window.todayISO = () => '2027-02-10'`; seed `__mlrSeed` with Nov, Dec, Jan for SBUs A, B, C (Brand + PR rows; B's January PR `pending`; calc rows for A and B with ROMI 210 → 160). Restore both in `finally`. Checks (on the reply text after `MAYA.ask`):

```js
a = await ask('marketing led revenue last month', 4000);
ok('has the insight heading', /What this means/.test(a));
ok('what moved line with the change', /Revenue (up|down) \d+% on December/.test(a));
ok('half-approved SBU left out and named', /Not counted:.*B.*PR still waiting/.test(a) && !/B[^.]*down/.test(a));
ok('forecast with 3 months', /At this pace, Q1 2027 lands near/.test(a));
ok('compare line', /highest revenue of 2 SBUs/.test(a));
ok('at most three lines', (a.split('What this means')[1] || '').split(/\n/).filter(l => /^(Revenue|ROMI|At this|Too early|[A-Z]\w* has)/.test(l.trim())).length <= 3);
a = await ask('highest romi last month', 4000);
ok('ROMI moved with drivers', /ROMI fell from 210% to 160%/.test(a) && /cost up/.test(a));
a = await ask('alpha revenue', 4000);   // one SBU (label 'Alpha …' in the seed)
ok('one SBU: its own change and rank', /What this means/.test(a) && /Alpha/.test(a));
// one owed month only
window.todayISO = () => '2026-12-27'; window.__mlrSeed = null;
a = await ask('marketing led revenue last month', 4000);
ok('one month: too early, no NaN', /Too early to forecast — 1 month/.test(a) && !/NaN|Infinity|undefined/.test(a));
// PR-only viewer
(sign in the kit as a seed employee with function_key 'pr'; restore admin after)
a = await ask('marketing led revenue last month', 4000);
ok('PR viewer: PR revenue wording', /PR revenue (up|down|flat)/.test(a) && !/spend/.test((a.split('What this means')[1] || '')));
MAYA.setLang('bn'); a = await ask('marketing led revenue last month', 4000); MAYA.setLang('en');
ok('Bangla heading', /এর মানে/.test(a));
```

- [ ] **Step 2: Run to verify it fails** — Expected: insight checks FAIL (no heading); existing report text still present.
- [ ] **Step 3: Implement `monthsBack`, `insightFor`, and call it at the end of the ROMI branch and the revenue/spend branch of `reportAnswer`** (load up to six owed months ending at the asked month with one `loadReports` call, reusing the trend's months when already loaded). Not on the submission-status branch.
- [ ] **Step 4: Run `ICHECKS.i1()` + `ICHECKS.i2()`, then the report checks already in the kit (`CHECKS.t5`, `FCHECKS.t9`)** — Expected: all PASS.
- [ ] **Step 5: Copy `maya.js` to v2.0, commit**

```bash
git add maya.js v2.0/maya.js
git commit -m "MAYA insight: What this means under report answers"
```

---

### Task 3: "Are we on track", "why", "compare" questions (English + Bangla)

**Files:**
- Modify: `maya.js` — `kbReports` routing, new `trackAnswer(t)`, `BN_WORDS` entries, help line
- Modify: kit `mock.js` — `mlr_kpi` RPC from `window.__mlrSeed.kpi[M]` (rows as in Task 1), visible to admin / `sp` / `cbdo` / leadership, else only the caller's own row
- Test: kit `ichecks.js` → `ICHECKS.i3()`

**Interfaces:**
- Consumes: `MAYAINSIGHT.kpiTargets`, `forecast`; Task 2's `insightFor`, `monthsBack`.
- Produces: `async function trackAnswer(t: string) → void` (an `ans()` reply): `Revenue against target — <Month>`; function lines (`Brand: 95% of target (<money> of <money>)`), then the lowest five people, then a quarter forecast line per function (`At this pace, Brand lands near <money> for Q1 2027, 5% under target`) or the too-early line. Signed out / guest → the existing sign-in sentence. No rows with targets → `No revenue targets are set for <Month> yet.`

Routing rules in `kbReports` (existing exclusions stay first; `explain|mean|meaning|formula|calculat\w*|what is` still go to the glossary):
- `trackAnswer` when `/\b(on track|on target|hit (the |our |my )?target|meet (the |our |my )?target|reach (the |our )?target|against target|target achievement|forecast)\b/` and not `/\bkpis?\b/`.
- Insight-first figure answer (`reportAnswer`, insight lines placed above the list) when a figure word (`romi|mlr|marketing led revenue|revenue|spend`) meets `/\b(why|drop(ped)?|fell|fall(en)?|rose|rise|risen|increase\w*|decrease\w*|went (up|down)|change\w*|compare\w*|vs|versus|against)\b/`.
- `BN_WORDS`: `'কেন': 'why', 'কমলো': 'dropped', 'কমেছে': 'dropped', 'কমল': 'dropped', 'বাড়লো': 'rose', 'বেড়েছে': 'rose', 'বাড়ল': 'rose', 'তুলনা': 'compare', 'টার্গেট': 'target', 'লক্ষ্য': 'target', 'লক্ষ্যমাত্রা': 'target', 'রাজস্ব': 'revenue', 'খরচ': 'spend'`, and the phrase `টার্গেট পূরণ` / `লক্ষ্য পূরণ` → `hit target` in `BN_PHRASES`.

- [ ] **Step 1: Write `ICHECKS.i3()`** (same seed as i2 plus `kpi` for Dec and Jan: Rahim brand 0.92 of 1 crore, Sumi brand 1.1 of 0.5 crore, Nila pr 0.2 of 0.4 crore)

```js
a = await ask('are we on track', 4000);
ok('track: function lines', /Brand: \d+% of target/.test(a) && /PR: \d+% of target/.test(a));
ok('track: lowest people listed', /Nila/.test(a));
ok('track: quarter forecast per function', /At this pace, Brand lands near .* for Q1 2027/.test(a));
a = await ask('will we hit target this quarter', 4000); ok('hit target routes to track', /of target/.test(a));
a = await ask('why did romi drop', 4000); ok('why → insight first', /ROMI fell/.test(a) && a.indexOf('What this means') !== -1 && a.indexOf('What this means') < a.indexOf('Highest ROMI first'));
a = await ask('compare alpha with beta revenue', 4000); ok('compare routes to reports', /What this means/.test(a));
a = await ask('ROMI কেন কমলো', 4000); ok('Bangla why', /এর মানে|What this means/.test(a));
a = await ask('টার্গেট পূরণ হবে?', 4000); ok('Bangla on track', /টার্গেট|target/i.test(a) && /%/.test(a));
// unchanged answers
a = await ask('what is romi', 3000); ok('glossary keeps "what is romi"', !/What this means/.test(a) && /gross profit|ROMI =/i.test(a));
a = await ask('explain romi', 3000); ok('glossary keeps "explain romi"', !/What this means/.test(a));
a = await ask('my kpi target', 3000); ok('KPI keeps "my kpi target"', !/of target \(/.test(a));
// signed out
(sign out in the kit) a = await ask('are we on track', 3000); ok('signed out → sign in', /sign in/i.test(a)); (sign back in)
a = await ask('help', 3000); ok('help names on track', /on track/.test(a));
```

- [ ] **Step 2: Run to verify it fails** — Expected: track, why and Bangla checks FAIL; glossary/KPI checks PASS.
- [ ] **Step 3: Implement `trackAnswer`, the routing, the Bangla words and the help line** (English help: `<li><b>Reports</b> — … "are we on track", "why did ROMI drop", "compare Alpha with Beta"</li>` added to the existing reports help line, with the Bangla line too).
- [ ] **Step 4: Run `ICHECKS.i1()`–`i3()`, then the full regression (`HCHECKS.h1–h5`, `GCHECKS.g1–g5`, `ACHECKS.a1–a5`, `CHECKS.t1–t5`, `FCHECKS.t6–t11b`)** — Expected: all PASS except `CHECKS.t1` "english question → english reply", which fails on main too on working days (date-dependent test; record, don't fix).
- [ ] **Step 5: Copy to v2.0, `graphify update .`, commit**

```bash
git add maya.js v2.0/maya.js
git commit -m "MAYA insight: on track, why and compare questions"
```

---

## Final checks

- `cmp maya.js v2.0/maya.js && cmp maya/insight.js v2.0/maya/insight.js` — Expected: no output.
- `node --check maya.js && node --check maya/insight.js` — Expected: no output.
- Duplicate-function check on `maya.js` — Expected: no output.
- `grep -n "maya/insight.js" index.html v2.0/index.html` — Expected: one line each.
