# MAYA group 4 — Insight instead of figures

Status: approved in conversation ("Sounds right, run with it"), 27 Dec 2026.

## Intent

When someone asks MAYA about Marketing Led Revenue figures, she already answers with totals, rankings and
lists (`kbReports` → `reportAnswer` in `maya.js`). Nobody is told what changed, why, where it is heading, or how an
SBU stands against others. The CBDO and the Strategic Planning team want to see at a glance what moved and what
needs attention, without opening the Monthly Leadership Reports page.

Group 4 adds a short **"What this means"** part under MAYA's report answers, and a few new questions that ask for
it directly.

## Goals

- Every revenue / spend / ROMI answer from `reportAnswer` ends with at most **three** insight lines, only the ones
  that apply:
  1. **What moved** — the change against the previous month, with the driver when it can be read from the figures:
     "Revenue up 12% on October; spend up 30%, so ROMI fell from 210% to 160%."
  2. **Where it's heading** — a forecast for the quarter and the year, against the summed targets when known:
     "At this pace, Q4 lands near ৳4.1 crore, 8% under target."
  3. **How it compares** — rank among SBUs and distance from the SBU's own average:
     "Highest ROMI of 9 SBUs; 40 points above its own average."
- New questions route to the same answers with the insight first:
  "why did ROMI drop", "why is revenue down", "are we on track", "will we hit target", "forecast", 
  "how does Ice Cream compare", "compare Ice Cream with Snacks", and Bangla equivalents
  (কেন কমলো, টার্গেট পূরণ হবে, তুলনা …).
- Revenue target vs achievement from the **Monthly Reports targets** (per person, decided 27 Dec): "Rahim: 92% of
  his December target", "Brand function: 88% of target". Not per SBU — targets are set per person.

## Non-goals

- Team activity insight (done / overdue / evidence). Team answers already carry scores; left for later.
- Charts. Text only, like the rest of MAYA.
- Any AI model, paid API, or key. Pure rules and arithmetic.
- Changing what the Monthly Reports or KPI pages show.

## Anti-goals (a failure even if it works)

- **Guessing causes MAYA cannot see.** She says "spend rose 30%", never "the campaign failed" or "the market was
  slow".
- **Explaining with figures that aren't final.** Only *approved* reports feed insight. Pending / in-revision
  figures stay in the existing "Still waiting for approval" line and are never used in a "what moved" line.
- **Leaking figures.** A figure the person's role can't see (the RPCs return null) must not appear indirectly —
  no percentage change, rank or forecast built from a hidden figure.
- **Fake confidence.** With too little history MAYA says so ("too early to forecast — 2 months of data") instead
  of producing a number.

## Constraints

- Rule-based only; bilingual (`T(en, bn)`), every new line in English and Bangla.
- Reports start with November 2026. Rules for history:
  - "What moved" needs the previous month's approved figure for the same SBU (or the total).
  - A forecast needs **3 or more** months of approved data, or (for the running month) the month's target plus at
    least one approved earlier month — otherwise the "too early" sentence.
  - Comparison with last year appears only when the same month a year earlier has approved data (from Nov 2027).
- Money uses the existing `money()` format (BDT with crore).
- Never print the Supabase key; no writes to production while testing (local kit only).
- `v2.0/maya.js` stays identical to `maya.js`.

## Data

- **Monthly reports** — `loadReports(months)` → `mlr_status` (revenue, spend, status per SBU and gate) and
  `mlr_offline_calc` (ROMI, gross profit, verdict for Brand reports). Already loaded per month; insight needs the
  previous month(s) too, so the answer loads up to six months back (as the one-SBU trend already does).
- **Revenue targets (decided: Monthly Reports targets)** — `public.mlr_kpi(p_month)` already returns, per person
  the caller may see (`app.can_see_perf`: themself; Strategic Planning, admin, leadership; a lead's function):
  `actual` (approved report revenue of their SBUs, BDT; PR people count PR revenue only), `waiting`, `target_crore`
  and `achievement` (% of target). No new SQL file. A function's figure is the sum of its people's actual and
  target. The KPI page targets (`kpi_targets` via `app.kpi_revenue_sbu`) are **not** used: they compare against
  typed KPI figures, not approved reports, and would need a new SQL file.
- *(Not used, kept for the record)* KPI-side targets live in `kpi_targets`; the per-SBU roll-up is `app.kpi_revenue_sbu(p_month)`
  (target, achievement, submitted). The only public reader, `kpi_revenue_view`, returns just the caller's own
  scope, so the CBDO / Strategic Planning cannot see every SBU's target through it.

## Approaches considered

1. **Insight inside `reportAnswer` (chosen).** Add a pure helper that takes the loaded rows and returns up to three
   lines; call it at the end of each figure branch. Reuses the data already fetched, routing, permissions and
   bilingual helpers. Cost: `reportAnswer` grows; mitigated by keeping the arithmetic in separate small functions.
2. **A separate "insight" answer** triggered only by "why / on track / compare" words. Cleaner split, but ordinary
   figure answers would stay bare — the opposite of what was asked.
3. **Pre-computed insight in the database** (a view writing "what moved" text). Faster for many users, but moves
   wording into SQL, loses Bangla handling, and needs another file the user must run for everything.

## Decided in conversation

- Scope: monthly reports (revenue, spend, ROMI) **plus** revenue target vs achievement from the Monthly Reports
  targets (`mlr_kpi`). Team activity later.
- Three line kinds, max three lines, only those that apply.
- Approved-only, hidden stays hidden, no invented causes, honest "too early".
- Works in Bangla; new question wordings route to it.

## Calls made after the builder check (author's calls, open to correction)

- **No in-month forecast.** A month's report arrives after the month ends, so "where it's heading" is for the
  quarter and the year: approved months so far + the average of the last (up to three) approved months for each
  month still to come, against the sum of the monthly targets. Fewer than 3 approved months → "too early to
  forecast — N months of data".
- **A complete SBU-month** is one where every report the SBU owes that month (Brand and PR, as `mlr_status` lists
  them, ignoring rows that aren't owed) is approved. Incomplete SBU-months are left out of "what moved" and
  "how it compares", with a note ("PR still waiting for Ice Cream"). Totals keep using approved rows as today.
- **Partial visibility.** Insight is built only from figures the person can see (non-null), and labelled by what
  that is: "PR revenue up 12%" for someone who sees PR figures only; "3rd of the 9 SBUs you can see" when the
  count is smaller than all SBUs. Nothing derived from a hidden figure.
- Targets in crore are converted with × 10,000,000 (as `mlr_kpi` does) before using `money()`.

## Left to the builder

- Exact thresholds for calling a change worth mentioning (suggested: skip "what moved" under ±5%; say "flat").
- Forecast method: simple run-rate (average of the last three approved months for a month forecast; quarter =
  months reported so far + run-rate for the rest). Keep it explainable in one sentence.
- Wording of each line, within the examples above.
- Where the new trigger words sit in `kbReports` without stealing questions from the FAQ / glossary / team answers
  (the existing exclusions stay).
- Tests in the local kit (`mock.js` needs `mlr_kpi` and three or four months of seed reports, including a
  half-approved SBU-month and a PR-only viewer).
