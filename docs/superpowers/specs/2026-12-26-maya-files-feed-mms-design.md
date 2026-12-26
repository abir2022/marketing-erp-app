# MAYA group 2: files feed the MMS — design

Date: 26 December 2026. Approved by the user in chat ("Sounds right, run with it").

## Intent

MAYA already reads files people give her (Excel, CSV, Google Sheet links, Word, PDF, scans) and answers
questions about them (`maya/files.js`). This group makes that reading *do* something in the MMS, so people
retype less and wrong figures are caught before the Monthly Leadership Report goes up:

1. **Plan → calendar.** A campaign or activity plan becomes calendar activities, after the person confirms.
2. **Check a sales sheet** against the figures already submitted in the Monthly Leadership Reports.
3. **Pre-fill the report.** A Brand person's monthly summary sheet fills their unsent report draft.

## Goals

- Each of the three works from a file already open in MAYA's chat, in English and Bangla.
- Nothing is saved or sent without a click: activities are added only after a confirm list; the report
  draft is filled but never submitted.
- No new Supabase tables or SQL. No AI, no paid service, no keys. Everything runs in the browser.

## Non-goals

- Reading free-text plans with no table (a Word or PDF of paragraphs). Only tables are turned into activities.
- Assigning plan rows to other people's calendars (that is the existing "assign activity"/task order flow).
- Editing or correcting submitted reports. The check only reports differences.
- Filling the Recruitment or Direct-entry parts of the report, the campaign lines or the zone sales:
  the form already reads the database workbook and the registers for those.

## Anti-goals (would make it a failure even if it works)

- Activities added that the person didn't see in the confirm list, or a second copy of a plan added twice
  by accident without warning.
- A check that shows figures from reports the person isn't allowed to read.
- A pre-fill that silently overwrites figures the person already typed into their draft.

## 1. Plan → calendar

**When it's offered.** When the open file (any sheet of a workbook, or a table inside a Word file) has
a column that looks like an activity name and a column that looks like a date, MAYA adds a chip
"📅 Add these to my calendar" under the file summary. The person can also ask: "add this plan to my
calendar", "make activities from this", "এটা ক্যালেন্ডারে যোগ করো".

**Columns MAYA looks for** (header words, English and Bangla, case-insensitive):

| Field | Header words | Required |
|---|---|---|
| Activity | activity, task, campaign, action, title, work, program(me), কাজ, কার্যক্রম | yes (else the first text column) |
| Date / start | date, start, from, day, when, তারিখ, শুরু | yes (a date column) |
| End | end, to, till, until, deadline, শেষ | no → single day |
| Hours | hours, hrs, duration, ঘণ্টা | no → 1 hour |
| Objective | objective, goal, purpose, target, উদ্দেশ্য | no |
| Details | details, description, notes, remarks, channel, বিবরণ | no (joined into details) |

**Confirm list.** MAYA answers "I found 14 activities in *Q1 plan* — add them to your calendar?" with a
list (up to 40 rows shown, each with a tick box, activity, date or date range, hours):
- Rows with no activity or no date are left out and counted ("3 rows skipped: no date").
- A row whose activity and start date match something already on the calendar is shown unticked,
  marked "already on your calendar".
- Dates on a weekend or holiday are shown with the same note the single "add" flow uses.
- More than 40 dated rows: the first 40 are listed; MAYA says how many more and adds only what's listed.
  (A plan that big should be split; this keeps the confirm honest.)

**Saving.** "➕ Add N activities" adds the ticked rows in one save, using exactly the item shape MAYA's
single "add" flow uses (`saveAdd` in maya.js), with `details` holding objective/details text plus
"Added by MAYA from <file name>.", category 'Repetitive', status not_started, timeline 'single' or
'range' (start + end). After saving: "✅ Added 11 activities" with "↩️ Undo" (removes exactly those
ids) and "📅 Open the calendar" (goes to the month of the first one).

**Whose calendar.** The same rule as the single add: the calendar on screen, only when MAYA's
`writable()` allows it (own calendar, or one the person may edit). Guests can't add.

**Word tables.** `maya/files.js` currently flattens Word tables into text. It will also keep each table
as a sheet (`model.tables`, same shape as workbook sheets, built with the existing `buildSheet`), so the
same column finding works. PDFs and scans: not in scope (their tables don't survive text extraction).

## 2. Check a sales sheet against the reports

**When it's offered.** When the open sheet has a column whose values match SBU names or codes
(`mlr_sbus.sbu` or `label`, case- and space-insensitive, also matching when the label contains the cell
text or the reverse, e.g. "AEL" ↔ "Akij Essentials (AEL)") for at least 2 rows, and at least one money
column, MAYA offers "🔎 Check against the reports". Also asked by "check this against November",
"compare with MMS", "রিপোর্টের সাথে মিলাও".

**Which month.** The month named in the question ("November", "নভেম্বর", "last month"); otherwise
the month named in the file name or a sheet name; otherwise the last report month (the month before
today, the month whose report is due on the 5th). MAYA states the month she used.

**Which figure.**
- A column whose header says marketing-led / MLR / attributed / marketing revenue is compared with
  each SBU's Marketing Led Revenue for that month (the `revenue` the reports give, summed over gates for the SBU).
- Otherwise the main sales column (header with sales / revenue / amount; else the first money column)
  is compared with each SBU's **total sales** from its Brand (offline) report.
- If the sheet has several rows for one SBU (e.g. by zone or by product), they are added up first.

**What it reads.** `mlr_reports` for the month through Supabase, so row-level security decides what the
person can see: Strategic Planning (oversight), leadership and admins see all; Brand sees Brand reports,
PR sees PR reports, approvers and supervisors see their people's. SBUs whose report the person can't see
or that isn't submitted show "no report in the MMS". Reports sent back for revision are still compared,
marked "(sent back)". Rejected ones are ignored.

**The answer.** A table: SBU · in the sheet · in the MMS · difference (amount and %). Rows whose
difference is more than 1% (or more than ৳1, whichever is larger) are marked ⚠️. Above it, one line:
"3 of 9 SBUs differ by more than 1%: AIL, AEL, Ispat." Sheet rows that match no SBU are listed
at the end as "not an SBU I know". Figures are shown in lakh/crore the way MAYA already shows money.

## 3. Pre-fill the report draft (Brand only)

**My call (the user's sheet layout wasn't settled):** build it for summary sheets, since it reuses the
SBU matching from the check and is skipped cheaply when the sheet doesn't fit.

**When it's offered.** The person's function is Brand (the report's offline gate), it's the report
window or they have open SBUs for the report month, and the open sheet matches at least one of *their*
SBUs and has a total sales column (and optionally gross profit % and new customers). Chip:
"📝 Fill my report from this". Also "fill my report from this sheet", "রিপোর্টে বসাও".

**What it fills.** For each of the person's open (not yet submitted) SBUs found in the sheet:
`total_sales`, `gp_pct` (a % column: gross profit / GP / margin), `new_customers` (new customers /
new outlets / নতুন গ্রাহক). Into the existing unsent draft (`localStorage` key
`mms_mlr_draft:<enroll>:<month>`, the same one the form saves), merging with what's there:
- A field the person already typed is **not** overwritten; MAYA lists those as "kept your figure".
- SBUs not in the sheet are left alone.
MAYA then shows what she filled and opens the report form (`MLR.openForm`, exposed for this), where
the person checks it and submits as usual. Never submitted by MAYA. Direct-entry or Recruitment SBUs
are not filled (those methods don't use these fields); MAYA says so.

## Constraints

- Rule-based only; no new tables, SQL or keys. Plain browser code in `maya.js` and `maya/files.js`
  (plus a one-line export in `mlr.js`). `v2.0/` copies stay in step.
- maya.js is CRLF; the others LF.
- Bangla for every reply, using the existing `T(en, bn)` helper.
- Never print the Supabase key. No writes to production during testing (the local test kit only).

## Approaches considered

- **A. Inside MAYA's file chat (chosen).** The file is already open in MAYA; the three actions are chips
  and phrases on it. Reuses the reader, the add flow and the report draft. One place to learn.
- **B. Upload buttons on the calendar and report pages.** Discoverable on each page, but a second
  file-reading path to keep in step, and the user asked for MAYA to do it.
- **C. A separate "import" screen.** Most room for a big preview, but heavy for three small jobs and it
  repeats MAYA's reader.

## Calls made after the builder check

A fresh reader of this document raised four questions; each is a builder-level decision, settled here.

1. **Units in the header.** A money column whose header (or a title row above it) says lakh / লাখ,
   crore / কোটি, thousand / '000 / k, or million is multiplied out (×1e5, ×1e7, ×1e3, ×1e6). MAYA always
   says which unit she read ("figures read as lakh taka"), so a wrong guess is visible before anything is
   saved. Cells that themselves say lakh/crore are already handled by the reader.
2. **The sheet's month.**
   - A sheet with a date or month column: only rows in the target month are used (check and pre-fill).
   - Months across the top (columns named like "Nov-26", "November 2026", "নভেম্বর"): the column for the
     target month is the figure; with none for that month, MAYA says so and stops.
   - A sheet with neither: taken to be for the target month, and MAYA says which month she assumed.
   - Pre-fill: when the month found in the file (name, sheet name, or the columns above) is not the report
     month, MAYA asks first: "This looks like October's sheet — your open report is November. Fill
     November with it anyway?" with Yes / No.
3. **Marketing Led Revenue when only some reports are there.** The check compares against the sum of the
   reports the person can see for that SBU and month, and names any required report (from `mlr_status`'s
   gates for the SBU) that is missing or not visible: "MMS: ৳80 lakh (Brand only; PR report not in the
   MMS)". Such rows get ⚠️ only if the visible part alone already exceeds the sheet by more than 1%;
   otherwise they are marked "incomplete", not "different".
4. **Plan rows dated in the past** (before today) are listed unticked with "date passed"; ticking them
   adds them as not started like any other. Rows today or later are ticked.

**SBU name matching** (from the live labels like "ACCL (Cement)", "AIL (Ispat)", "Akij Air"): a sheet cell
matches an SBU when, ignoring case, punctuation and the words Akij / Ltd / Limited / PLC, its words equal the
SBU code, or the code in the label, or the name in brackets, or the whole label; e.g. "ACCL", "Cement",
"Akij Cement", "ACCL (Cement)" all match ACCL; "Ispat" matches AIL. A cell matching two SBUs matches none
(it's listed as unknown).

## Left to the builder

Exact header-word lists beyond the table above, chip wording, the table layout of the check, how many
rows the confirm list shows at once on a small screen.
