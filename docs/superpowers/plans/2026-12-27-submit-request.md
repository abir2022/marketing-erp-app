# Request to submit (MLR and KPIs) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Admins and Strategic Planning send one "Request to submit" for a month. Each recipient sees their own steps (MLR then KPIs for brand custodians and PR, KPIs only for everyone else) in the bell and on the dashboard, with the guideline PDF and the contact. The sender tracks who is done.

**Architecture:**
- A new plug-in, `requests.js` (`window.REQS`), loaded after `kpi.js` like `meetings.js`. It owns:
  - the Admin Panel tab;
  - the bell tab;
  - the dashboard banner.
- Data lives in two new tables and one private Storage bucket (`supabase/submit_requests.sql`).
- "Done" is computed from data MMS already has:
  - `mlr_status` and `mlr_cover` for MLR;
  - `kpi_approvals` for KPIs.
- Email uses the sender's own mail app (Gmail compose URL or `mailto:`); no email service.

**Tech Stack:** Plain browser JS (no build), Supabase (Postgres RLS, Storage, Realtime), the local test kit with mock.js.

**Spec:** docs/superpowers/specs/2026-12-27-submit-request-design.md

## Global Constraints

- Contact line, exact: `Problems? Contact Md. Abir Ul Islam, abirul.islam@akijresource.com`.
- Senders ("editors"): role `admin` or `function_key = 'sp'`, not a guest. In SQL this is `app.is_sp_or_admin()`; in JS, `cloud.me.role === 'admin' || cloud.me.function_key === 'sp'`, with `!isGuest()`.
- Two-step people: `function_key` in (`brand`, `pr`). Everyone else gets the KPIs step only.
- MLR is done for a person when `openSbus()`' rule holds for every SBU of theirs:
  - brand: their `mlr_cover` SBUs, gate `offline`;
  - pr: all active `mlr_sbus`, gate `pr`.
  - "Done" means an `mlr_status` row for that (sbu, gate, month) with status not `missing` or `rejected`.
- KPIs are done for a person when at least one `kpi_approvals` row exists for (enroll, month).
- Month: `YYYY-MM-01`. The default is the MLR report month (last month, Dhaka time).
- PDF: `application/pdf` only, at most 10 MB, one per request, in bucket `submit-guides`, path `<request id>/<file name>`.
- Nothing is sent, saved or reminded without a click. No timers that send.
- Guide, don't block: KPIs are never disabled because MLR is unsent.
- Never print the Supabase publishable key. No writes to production while testing; the local kit only.
- Mirror every changed app file into `v2.0/`. Add `!requests.js` to `.vercelignore`. Run `graphify update .` after code changes.
- Editing: `index.html` is CRLF. Edit by normalising to `\n`, asserting each target occurs once, and writing back `\r\n`.

## Review Focus

1. **People outside the selection, and guests, never see the request or open its PDF.** The bell, the banner and the signed URL all go through RLS and Storage rules. Test: Task 1, `r1 'outsider cannot read'`.
2. **Before the SQL is run, nothing changes and nothing throws.** The dashboard and bell look as they do today; the Admin tab shows the SQL message. Tests: Task 2, `r2 'no SQL yet'`; Task 3, `r3 'no SQL yet'`.
3. **A brand custodian with no SBUs covered.** Their MLR step must not show as done or block them. It shows "No SBUs assigned to you yet" plus the contact line, and the request counts them as done for MLR. Test: Task 3, `r3 'custodian without SBUs'`.
4. **A long recipient list for email (about 60 addresses).** Above 1,800 characters the link must not be opened half-cut. The card says the list is too long for a link and offers Copy addresses and Copy message instead. Test: Task 4, `r4 'long list falls back to copy'`.
5. **A wrong file.** A non-PDF or a file over 10 MB is refused before upload, with a plain message, and nothing is created. Test: Task 2, `r2 'bad file refused'`.

---

### Task 0: Refresh the kit page

The kit's `index.html` is an old copy, and this feature changes the real page. Copy the current root `index.html` to `meettest/index.html`. Insert `<script src="roster.js"></script><script src="mock.js"></script>` immediately before `</head>`; the real page already has the `MMS_SUPABASE_MOCK` hooks. Copy `maya/*.js`, `maya.js`, `kpi.js`, `mlr.js`, `mlr_reg.js`, `tracker.js` and `manual.js` into the kit if they are missing or older.

- [ ] Run the full kit (all suites, as in group 5) and write the baseline to the ledger. Any failure other than `t1 'english question → english reply'` is recorded by name, and every task's "suite green" means no new failures against this baseline.

### Task 1: SQL and mock rules

**Files:**
- Create: `supabase/submit_requests.sql`
- Modify (kit): `mock.js`
- Test (kit): `rchecks.js` (new; `window.RCHECKS`, same helpers as lchecks.js: `ok`, `as(role, fn)`, `wait`)

**Interfaces:**
- Produces:
  - table `submit_requests` with columns:
    - `id bigint identity pk`;
    - `month date` (check first of month);
    - `message text` (1–4000 chars);
    - `pdf_path text`, `pdf_name text` (≤200);
    - `audience jsonb` (e.g. `{"all":true}` or `{"fns":["brand","pr"]}`);
    - `created_by text default app.my_enroll()`;
    - `created_at timestamptz default now()`;
    - `closed_at timestamptz`.
  - table `submit_request_to` with columns `request_id bigint fk on delete cascade`, `enroll text fk employees`, `seen_at timestamptz`, `reminded_at timestamptz`, and primary key `(request_id, enroll)`.
  - bucket `submit-guides`: private, `file_size_limit 10485760`, `allowed_mime_types {application/pdf}`.
- Rules:
  - `sr_read`: `app.is_sp_or_admin()`, or there is a `submit_request_to` row for `app.my_enroll()`.
  - `sr_write`: insert and update for editors only (`closed_at` and the rest).
  - `srt_read`: editors, or `enroll = app.my_enroll()`.
  - `srt_insert` and `srt_remind`: editors only.
  - `srt_seen`: the recipient updates their own row, with `grant update (seen_at)` only to authenticated. Editors update `reminded_at` through an editors-only policy plus `grant update (reminded_at)`.
  - Deletes: editors.
  - Storage `storage.objects` for `bucket_id = 'submit-guides'`:
    - editors insert and delete;
    - select for anyone whose enroll is a recipient of the request in the path's first folder (`(storage.foldername(name))[1]::bigint`), or an editor.
- The file is safe to run twice: every policy is dropped before it is created; the bucket uses `insert … on conflict (id) do update`. It ends with a check `select` on `pg_policies`.

- [ ] **Step 1: Write r1 in rchecks.js (failing).**
  - `r1 'tables exist'`: an editor inserts a request and two recipients.
  - `r1 'recipient reads own'`: a recipient sees that one request and only their own `_to` row.
  - `r1 'outsider cannot read'`: a non-recipient employee and a guest get 0 rows, and `storage.from('submit-guides').createSignedUrl(path)` returns an error.
  - `r1 'seen only'`: a recipient can set `seen_at`; setting `reminded_at`, or another person's row, fails.
  - `r1 'staff cannot send'`: an employee insert into `submit_requests` fails.
  - `r1 'pdf rules'`: an upload of `text/plain` or of 11 MB fails; an editor's PDF upload succeeds.
- [ ] **Step 2: Run r1.** Expected: FAIL (tables unknown to the mock).
- [ ] **Step 3: Write the SQL file, and teach mock.js the two tables and the storage client.**
  - The mock tables follow the rules above.
  - The storage client is `storage.from(bucket)` with `.upload(path, file, {contentType})`, `.createSignedUrl(path, secs)`, `.remove([path])` and the same rules. Size and type checks come from the bucket settings.
  - Add `MOCK_NO_TABLE.submit_requests` emulation: PGRST205 on both tables, and a "Bucket not found" error on storage.
- [ ] **Step 4: Run r1.** Expected: PASS 6/6. Check SQL idempotency by reading it: count the drops against the creates.
- [ ] **Step 5: Commit** `supabase/submit_requests.sql` ("Request to submit: tables, rules, guideline bucket").

### Task 2: Admin "Request to submit" tab: compose and send in MMS

**Files:**
- Create: `requests.js`
- Modify: `index.html` (script tag after `kpi.js`; Admin Panel tab), `.vercelignore`
- Test (kit): `rchecks.js` r2

**Interfaces:**
- Produces `window.REQS = { renderAdmin(): string, load(notify:boolean): Promise, count(): number, tabHtml(): string, bannerHtml(): string, status(req, enroll): {mlr:'na'|'todo'|'done'|'none', mlrDone:n, mlrAll:m, kpi:'todo'|'done', seen:boolean}, emailLinks(req, rows): {gmail:string|null, mailto:string|null, bcc:string, subject:string, body:string, tooLong:boolean} }`.
- Admin Panel: `renderTabs` gets `{ id: 'req', label: 'Request to submit' }` when `window.REQS` exists and the person is an editor. The tab body is `window.REQS.renderAdmin()`.
- Compose card fields:
  - month (`<input type=month>`, default last month);
  - audience: "All Marketing" or team checkboxes, from `FUNCTIONS`/function keys, with a live count of active non-guest employees matched;
  - message: a textarea pre-filled with `defaultMessage(monthLabel)`;
  - PDF file input.
- Buttons: `📨 Send in MMS` (`data-action="req-send"`) and `✉️ Send by email` (Task 4).
- The default message is exact copy, with the month filled in:

```
Dear colleague,

Please submit your <Month YYYY> reports in AR MMS (sign in with your company account).

Brand Custodians and PR: first submit your Marketing Led Revenue for each SBU you cover (Marketing Led Revenue page, by the 5th), then your KPIs (My KPIs).
Everyone else: submit your KPIs (My KPIs). Your Marketing Led Revenue fills in from the Brand and PR reports for your SBUs.

The attached guideline explains each step.

Problems? Contact Md. Abir Ul Islam, abirul.islam@akijresource.com
```

- On send:
  1. Check the PDF.
  2. Insert the request.
  3. Upload to `<id>/<file name>` and update `pdf_path`/`pdf_name`.
  4. Insert the recipient rows.
  5. Show the toast "Request sent to N people."
  6. If the upload fails, delete the request row and show the error. Nothing half-made remains.

- [ ] **Step 1: Write r2 (failing).**
  - `r2 'editor sees tab'`: admin and SP see the tab; an employee doesn't.
  - `r2 'default message'`: it contains the month label and the exact contact line.
  - `r2 'count by team'`: picking brand and pr shows the right count; guests and inactive people are excluded.
  - `r2 'send creates rows'`: one request, N recipient rows and the stored PDF path.
  - `r2 'bad file refused'`: a .txt file, or a fake 11 MB PDF, gives the message "Attach a PDF of 10 MB or less." and leaves 0 rows.
  - `r2 'no PDF refused'`: the message is "Attach the guideline PDF first.".
  - `r2 'no SQL yet'`: with `MOCK_NO_TABLE.submit_requests` set, the tab shows "Run supabase/submit_requests.sql in Supabase first." and no error is thrown.
- [ ] **Step 2: Run r2.** Expected: FAIL.
- [ ] **Step 3: Implement** the compose card and send in `requests.js`; add the script tag, the tab and the `.vercelignore` line.
- [ ] **Step 4: Run r2, then the full suite.** Expected: r2 7/7; the suite matches the baseline.
- [ ] **Step 5: Commit** ("Request to submit: compose and send in MMS").

### Task 3: What recipients see: bell, banner, opened

**Files:**
- Modify: `requests.js`, `index.html` (bell hooks and the dashboard banner)
- Test (kit): `rchecks.js` r3

**Interfaces:**
- Consumes `REQS.status` (Task 2 signature).
- `index.html` hooks:
  - `ordersLoad` calls `window.reqLoad(notify)` beside `kpiLoad`;
  - `notifCounts` gets `req: window.reqCount ? window.reqCount() : 0`;
  - the bell tabs get `tabBtn('req', 'Requests', c.req)` first, with its body from `window.reqTabHtml()`;
  - `ordersLive` subscribes to `submit_request_to` filtered by `enroll`;
  - `renderDashboard()` puts `${window.REQS ? window.REQS.bannerHtml() : ''}` at the top of the page body.
- The person's open request is the newest one that has a `_to` row for them, has no `closed_at`, and is not fully done. Only one banner shows.
- Counting: the request counts in the bell when it is not done and (`seen_at` is null, or `reminded_at > seen_at`). Opening the bell tab or the banner's guideline sets `seen_at = now()`.
- The banner shows:
  - the title "<Month YYYY> reports";
  - for brand and pr: "① Marketing Led Revenue — n of m SBUs", with a button to the MLR page, then "② KPIs (after ①)", with a button to My KPIs;
  - for everyone else: "② KPIs", plus the line "Your Marketing Led Revenue fills in from the Brand and PR reports for your SBUs.";
  - `📄 Guideline (PDF)`, which opens a 1-hour signed URL in a new tab;
  - the contact line;
  - a ✓ on each finished step.
- A custodian with no covered SBUs gets step ① as "No SBUs assigned to you yet — ask the admin." It counts as `'none'`, which is done for the request.

- [ ] **Step 1: Write r3 (failing).**
  - `r3 'brand banner'`: the MLR step shows 0 of 2, then the KPIs step.
  - `r3 'mlr ticks'`: after one SBU report it shows 1 of 2; after both, step ① is ✓.
  - `r3 'kpi tick'`: after a `kpi_approvals` row, step ② is ✓ and the banner is gone.
  - `r3 'other banner'`: a creative recipient sees only step ② and the "fills in" line.
  - `r3 'bell count and seen'`: the count is 1, opening the tab gives 0, and `seen_at` is set.
  - `r3 'custodian without SBUs'`.
  - `r3 'kpis not blocked'`: My KPIs save still works with MLR unsent.
  - `r3 'pdf opens'`: the signed URL is requested for the right path.
  - `r3 'no SQL yet'`: the dashboard and bell render as before and there are no errors.
- [ ] **Step 2: Run r3.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run r3, then the full suite.** Expected: r3 9/9; the suite matches the baseline.
- [ ] **Step 5: Commit** ("Request to submit: bell, dashboard banner, opened").

### Task 4: Tracking, remind, close, send by email

**Files:**
- Modify: `requests.js`
- Test (kit): `rchecks.js` r4

**Interfaces:**
- The Admin tab lists past requests (newest first): month, sent date, "done d of N".
- Opening one shows a table: name, team, Opened (✓/—), MLR ("n of m", "—" for others, "No SBUs"), KPIs ✓/—, with a filter "Not finished".
- Buttons:
  - `🔔 Remind the rest`: sets `reminded_at = now()` on not-done rows, then toasts "Reminder sent to N people.". It asks to confirm first: "Send a reminder to N people?".
  - `Close request`: sets `closed_at`, removes the banner for everyone, and also asks to confirm.
  - `✉️ Send by email`: shows `emailLinks(req, rows)`:
    - Gmail: `https://mail.google.com/mail/?view=cm&fs=1&bcc=<addrs>&su=<subject>&body=<body>`;
    - Outlook / mail app: `mailto:?bcc=<addrs>&subject=<subject>&body=<body>`.
    - Addresses are the recipients' `email`, comma-joined, with empty ones skipped and listed as "No email on file: …".
    - Subject: `AR MMS: please submit your <Month YYYY> reports`.
    - Body: the request message, plus `\n\nOpen AR MMS: <location.origin>/` and the line "The guideline PDF is attached." (the admin attaches it).
    - `tooLong` is true when either URL is over 1,800 characters; the links are then null and the card shows Copy addresses and Copy message.
    - The card always says "Attach the guideline PDF before sending." and offers `⬇ Download the PDF`.

- [ ] **Step 1: Write r4 (failing).**
  - `r4 'tracking table'`: the right states for brand, pr and other recipients after some reports.
  - `r4 'remind only unfinished'`: `reminded_at` is set only on not-done rows, and the recipient's bell count comes back.
  - `r4 'close hides banner'`.
  - `r4 'email links'`: Bcc has 3 addresses, the subject is exact, the body has the contact line and the MMS link, and newlines are encoded.
  - `r4 'missing email listed'`.
  - `r4 'long list falls back to copy'`: with 60 recipients, `tooLong` is true and the copy buttons show.
  - `r4 'nothing sent without click'`: a load or render alone makes 0 writes (check `MOCK_LOG`).
- [ ] **Step 2: Run r4.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run r4, then the full suite.** Expected: r4 7/7; the suite matches the baseline.
- [ ] **Step 5: Commit** ("Request to submit: tracking, remind, close, email").

### Final checks

- `cmp` `requests.js` against `v2.0/requests.js`. `v2.0/index.html` gets the same script tag, Admin tab, bell hooks and banner hook.
- `node --check requests.js`.
- The script tag appears once in each `index.html`; `.vercelignore` has `!requests.js`.
- SQL: every policy is dropped before it is created; the bucket insert is idempotent.
- Run `graphify update .`.
- Reminder for the final message: run `supabase/submit_requests.sql` (after `kpi_approvals.sql` and `mlr.sql`) before using the feature.
