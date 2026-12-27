# Request to submit (Marketing Led Revenue and KPIs): design

Date: 2026-12-27. Status: approved in conversation ("Sounds right, run with it").

## Why

MMS is about to be launched to the Marketing team. The first reporting round has to be clean: every person knows what to send, in what order, where the guideline is, and who to ask. Today an admin has no way to send one message to a group, and nowhere in MMS to keep a guideline PDF.

## Who sends what

- **Brand custodians** (`function_key = 'brand'`) and **PR** (`'pr'`): ① Marketing Led Revenue for each SBU they cover (the existing MLR report, 1st–5th), then ② their KPIs (My KPIs).
- **Everyone else** in Marketing: ② KPIs only. Their own Marketing Led Revenue fills in by itself from the brand custodian and PR reports of the SBUs they cover. `mlr_kpi` already does this: approved reports count, pending ones show as "waiting".
- Problems: **Md. Abir Ul Islam, abirul.islam@akijresource.com**. This contact goes in every request, in the message and in the banner.

## What the admin does

A **Request to submit** card in the Admin Panel. It is open to the System Admin and Strategic Planning, the same "editors" as MAYA group 5 (`app.is_sp_or_admin()`). *My call: "admin team" read as admin and Strategic Planning.*

1. Pick the **month** being reported. The default is the MLR report month (last month).
2. Pick **who gets it**: all active Marketing staff (not guests), or chosen teams (functions). The card shows the count before sending.
3. **Message**: pre-written and editable. It includes the two-step order for brand custodians and PR, KPIs only for everyone else, the deadline (5th for MLR), and the contact line.
4. **Guideline PDF**: attach one PDF (up to 10 MB). It is stored once in Supabase Storage (private bucket); signed-in recipients open it from the request.
5. Two buttons, and nothing goes out until one is pressed:
   - **Send in MMS**: creates the request and one row per recipient. Recipients get a bell notice right away (live updates, as for meetings).
   - **Send by email**: until MMS has an email sender, this opens the admin's own email already written (subject, message, link to MMS). The recipients' addresses go in Bcc, with a "Copy addresses" button as a fallback for long lists. There is one button for Gmail and one for Outlook or the default mail app (mailto). The admin attaches the PDF by hand; the card says so. Later, when the sender exists (see the email setup talk), this button sends with the PDF attached instead.
6. **Tracking** for the request: each recipient shows Not opened / Opened / MLR sent (n of m SBUs, brand custodians and PR only) / KPIs sent. A **Remind the rest** button sends one more bell notice to everyone not finished. Nothing is sent automatically.

## What each person sees

- A **bell notice**: "Submit your <Month> Marketing Led Revenue and KPIs" (or "…KPIs" for others).
- A **banner at the top of the dashboard** while the request is open and they are not done:
  - brand custodians and PR: ① Marketing Led Revenue, with one tick per SBU and a button to the MLR page; then ② KPIs, with a button to My KPIs. Step ② is labelled "after ①".
  - others: ② KPIs, plus one line: "Your Marketing Led Revenue fills in from the Brand and PR reports for your SBUs."
  - **📄 Guideline (PDF)** and the contact line.
  - each step shows ✓ when done; the banner goes away when every step is done.
- Order is **guided, not blocked**: a brand custodian can still save KPIs before their MLR.

"Done" is computed from what already exists:
- MLR is done when every SBU of theirs has a report that isn't missing or rejected for that month (`mlr_status` / `mlr_cover`, the same rule as `openSbus()` in mlr.js).
- KPIs are done when they have `kpi_approvals` rows for that month.

## Data (new SQL file `supabase/submit_requests.sql`)

- `submit_requests`: id, month, message, pdf path, pdf name, created_by, created_at, recipient filter (for the record).
- `submit_request_to`: request_id, enroll, seen_at, reminded_at; one row per recipient.
- Rules:
  - editors create and read everything;
  - a recipient reads their own row and its request, and may set their own `seen_at` only.
- Storage bucket `submit-guides` (private):
  - editors upload and delete;
  - any signed-in non-guest may read, so a signed link works for recipients.

## Goals / non-goals / anti-goals

- Goals: one place to start the round, with the guideline in hand; each person sees only their own steps; the admin sees who is done.
- Non-goals: sending email from MMS (later, with the email sender); changing how MLR or KPIs are scored or approved; blocking KPIs behind MLR.
- Anti-goals: nothing sent or saved without a click; no nagging on a timer; no secrets or keys in the page.

## Approaches considered

1. **A request record plus bell and banner, email through the admin's own mail (chosen).** It works today and needs no email service. The tracking uses data MMS already has.
2. **Wait for the email sender** and send everything from MMS with the PDF attached. This was rejected for now because the email option would be unusable until IT sets up the sender. It stays the later upgrade path.
3. **A MAYA alert instead of a request record.** This was rejected: alerts are per-person and computed, with no attachment and no "who has opened it" tracking.

## Left to the builder

The exact message wording, the banner styling (follow the dashboard's existing callouts), where the card sits in the Admin Panel, and the mock and kit tests for the new tables and storage.
