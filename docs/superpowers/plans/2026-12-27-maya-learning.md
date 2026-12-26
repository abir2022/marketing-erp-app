# MAYA learns — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Unanswered questions reach admins and Strategic Planning, who can answer, link or ignore them, and the asker hears back. A policy library lets MAYA quote policies word for word, with the source.

**Architecture:**
- A new pure plug-in `maya/learn.js` (`window.MAYALEARN`) holds the text work: question keys, splitting into sections, matching, date parsing, the week span.
- `maya.js` §9–10 gets:
  - question outcomes;
  - the policy flows (add, update, remove, list, link);
  - the policy answer in `respond()`.
- `maya/alerts.js` gets two rules: the weekly note for editors, and the asker follow-up.
- One SQL file, `supabase/maya_learning.sql`, adds the columns, tables and rules.

**Tech Stack:**
- plain browser JavaScript;
- Supabase (Postgres + row-level security);
- the local mock test kit, which mirrors the SQL rules in `mock.js`.

**Spec:** docs/superpowers/specs/2026-12-27-maya-learning-design.md

## Global Constraints

- **MAYA stays rule-based:** no AI model, no paid API, no keys, no email or SMS.
- **Nothing is saved or sent without a click or tap.**
- **Testing:** only in the local kit, never on production.
  - Kit location: `C:/Users/ADMiN/AppData/Local/Temp/claude/s/523434734882/scratchpad/meettest/`, served at http://localhost:8769.
  - Run a suite with `eval(await (await fetch('/X.js?'+Date.now())).text())`.
- **Who edits policies:** the System Admin and Strategic Planning (`function_key = 'sp'`) only. In SQL that is `app.is_sp_or_admin()`, from kpi_approvals.sql. Teach mode stays admin-only.
- **Policy readers:** `audience` is one of:
  - `'all'`: everyone signed in;
  - `'staff'`: signed in and not `guest:%`;
  - `'editors'`: `app.is_sp_or_admin()`.
  The database enforces it.
- **MAYA never rewords policy text.** Quotes are verbatim, escaped with `escH`, and every quote carries the source line.
- **Source line, exact:** `📜 <title> · <heading> · <version>, effective <d Mon yyyy>`. A future date adds the line `Takes effect on <d Mon yyyy>.`
- **No good match**, when the question names a policy, SOP, rule or procedure: `I couldn't find that in the policies I have.` Then log the question as unanswered.
- **Weekly note title, exact:**
  - `<n> question(s) I couldn't answer last week`;
  - for admins with 👎 ratings, add `, <m> answer(s) rated 👎`;
  - use `plural()`.
  - The week is the previous Sunday–Saturday, the same as `ruleTeam`.
  - Key `learn:<from>`; no alert when the counts are zero.
- **Follow-up title, exact:** `You asked “<question>” on <d Mon>. Here's the answer now.` Key `answered:<question id>`; the action is `{ maya: <question> }`.
- **Before the SQL is run, or when signed out,** today's behaviour stays and nothing throws. Policy commands say: `The policy library needs the database — has supabase/maya_learning.sql been run?`
- **Editing maya.js:**
  - It is CRLF. Normalise to `\n`, assert each target occurs once, write back as `\r\n`, then run `node --check`.
  - The duplicate-function check must print nothing: `grep -oE "^\s*(async )?function [A-Za-z0-9_]+" maya.js | sed -E 's/.*function //' | sort | uniq -d`
- **v2.0 mirror:** `v2.0/maya.js`, `v2.0/maya/learn.js`, `v2.0/maya/alerts.js` and the `v2.0/index.html` script tag stay identical to the root copies.
- **Never print the Supabase publishable key.**
- **After code changes, run `graphify update .`.** Commit only on the branch `maya-learning`, cut from main. Don't push.

## Review Focus

1. **A policy for `editors`, or for `staff`, must never be quoted to someone outside its readers.** That covers the answer, the list and the follow-up. The mock enforces this the way the SQL does. Test: Task 3, `l3 'editors policy hidden from staff'`.
2. **Action commands must still reach their action when a leave policy exists.** "apply casual leave tomorrow" and "request leave on Sunday" must not be answered with a quote. Test: Task 3, `l3 'leave action not stolen'`.
3. **A new version without a linked heading reopens that question.** The question returns to the list and the count, and asking it again never quotes the removed section. Removing a policy does the same. Test: Task 3, `l3 'relink reopens'`.
4. **Before the SQL is run** (new tables missing, `maya_questions` without the new columns), these behave as today: the unanswered list, Teach mode, "answer ratings". Policy commands give the SQL message. Nothing throws. Tests: Task 2, `l2 'no SQL yet'`; Task 3, `l3 'no SQL yet'`.
5. **Long sections and Bangla.** A section over 600 characters shows its best paragraph, with "Show the whole section". A Bangla question about a Bangla policy matches its own text. Test: Task 3, `l3 'long section'` and `l3 'bangla policy'`.

---

### Task 1: The text work (`maya/learn.js`)

**Files:**
- Create: `maya/learn.js`, and copy it to `v2.0/maya/learn.js`.
- Modify: `index.html`, `v2.0/index.html`, and the kit's `index.html`. Add `<script src="maya/learn.js"></script>` after `maya/insight.js`.
- Test: kit `lchecks.js` (new; it exports `LCHECKS = { l1, l2, l3, l4 }`, filled in task by task).

**Interfaces:** Produces `window.MAYALEARN`. Everything is pure, with no DOM or network.
- `qkey(text) → string`
  - Applies NFC, lowercases, and turns everything except letters, digits and Bangla characters into spaces.
  - Collapses spaces and trims.
- `headKey(heading) → string`
  - Applies `qkey` after stripping leading numbering: `4.`, `4.2`, `4)`, `section 4`, `chapter 4`, `article 4`, `part 4`.
- `splitSections(input, title) → [{ ord, heading, body }]`
  - `input` is either a document model from `MAYAFILES.read` (`{ kind:'doc', blocks:[{h, level, text}] }`) or pasted text.
  - Each heading block or heading-like line starts a section.
  - A heading-like line has at most 80 characters, does not end in `.`, and either:
    - starts with numbering as in `headKey`;
    - is all capitals (at least 3 letters);
    - or ends with `:`.
  - Text before the first heading becomes a section headed `Overview`.
  - A heading with no body joins the next one as `Parent › Child`.
  - With no headings at all, paragraphs are grouped into sections of about 1200 characters, headed `Part 1`, `Part 2`, ….
  - A body is cut at 8000 characters; at most 200 sections are kept. `ord` starts at 1.
- `matchSection(question, sections) → null | { section, score, para }`
  - `sections` are items carrying `{ heading, body }` plus any other fields.
  - Scoring uses its own tokens: `qkey` words, minus a stopword list, with a light stem (`s`, `es`, `ing`, `ed`).
  - Heading words weigh double.
  - It returns null below the confident threshold (tuned by the tests below).
  - `para = bestPara(section.body, question)`.
- `bestPara(body, question) → string`: the paragraph (blank-line separated, or about 600-character sentence groups) with the most question words. Returns the whole body when the body is 600 characters or less.
- `parseEffective(text) → 'YYYY-MM-DD' | null`
  - Accepts `2027-01-01`, `1/1/2027` or `01-01-2027` (day first), `1 Jan 2027`, `January 1, 2027`.
  - Returns null for anything else, including impossible dates.
- `weekSpan(todayIso) → { from, to }`: the previous Sunday–Saturday. `from` is today minus its weekday minus 7 days; `to` is `from` plus 6 days.

- [ ] **Step 1: Write `l1` in the kit's `lchecks.js` (pure checks, using the same `ok`/`res` helpers as ichecks.js)**

```js
const L = window.MAYALEARN;
ok('qkey folds case and punctuation', L.qkey('How many days of  CASUAL leave?') === L.qkey('how many days of casual leave'));
ok('headKey strips numbering', L.headKey('4.2 Casual Leave:') === 'casual leave' && L.headKey('Section 4 – Casual leave') === 'casual leave');
const LEAVE = 'LEAVE POLICY\n1. Purpose\nThis policy sets out leave.\n2. Casual leave\nEach employee gets 10 days of casual leave a year. Casual leave cannot be carried forward.\n3. Sick leave\nUp to 14 days with a doctor\'s note.';
const S = L.splitSections(LEAVE, 'Leave policy');
ok('split by numbered headings', S.length === 3 && S[1].heading === '2. Casual leave' && /10 days/.test(S[1].body), JSON.stringify(S));
ok('heading with no body joins the next', S[0].heading === 'LEAVE POLICY › 1. Purpose');
ok('doc blocks split', L.splitSections({ kind: 'doc', blocks: [{ h: true, level: 1, text: 'Travel' }, { text: 'Economy class only.' }] }, 'T')[0].heading === 'Travel');
ok('no headings → Part 1', L.splitSections('just one paragraph of text here', 'X')[0].heading === 'Part 1');
ok('match casual leave', (L.matchSection('how many days of casual leave do I get', S) || {}).section === S[1]);
ok('match short wording', (L.matchSection('casual leave days', S) || {}).section === S[1]);
ok('no match for ROMI', L.matchSection('what is ROMI', S) === null);
ok('no match on stopwords alone', L.matchSection('what is the', S) === null);
const long = 'Intro sentence about travel. '.repeat(30) + '\n\nHotel limit is 5,000 BDT a night in Dhaka.\n\n' + 'Other rules apply. '.repeat(30);
ok('bestPara picks the hotel paragraph', /Hotel limit/.test(L.bestPara(long, 'hotel limit in dhaka')) && L.bestPara(long, 'hotel limit').length < 600);
ok('parseEffective forms', L.parseEffective('1 Jan 2027') === '2027-01-01' && L.parseEffective('01/02/2027') === '2027-02-01' && L.parseEffective('2027-03-05') === '2027-03-05' && L.parseEffective('January 1, 2027') === '2027-01-01');
ok('parseEffective rejects', L.parseEffective('31/02/2027') === null && L.parseEffective('soon') === null);
ok('weekSpan', JSON.stringify(L.weekSpan('2027-01-13')) === JSON.stringify({ from: '2027-01-03', to: '2027-01-09' }));
```

- [ ] **Step 2: Run `l1` in tab-6 after reloading the page.** Expected: it fails, or throws "MAYALEARN undefined".
- [ ] **Step 3: Implement `maya/learn.js` as specified in the Interfaces block, and add the script tags.**
- [ ] **Step 4: Run `l1`.** Expected: 14/14 PASS. Tune only the match threshold and the stopwords until the `match*` / `no match*` checks pass.
- [ ] **Step 5: Copy to v2.0, check, commit.**
  - Run `cmp maya/learn.js v2.0/maya/learn.js`.
  - Run `graphify update .`.
  - `git add maya/learn.js v2.0/maya/learn.js index.html v2.0/index.html && git commit -m "MAYA learns: text helpers (sections, matching, dates)"`

### Task 2: Question outcomes — answer, ignore, and the SQL for questions

**Files:**
- Create: `supabase/maya_learning.sql` (part A).
- Modify: `maya.js` §9–10 and `v2.0/maya.js`; kit `mock.js`.
- Test: kit `lchecks.js` → `l2`.

**SQL part A** (safe to run twice):
- `maya_questions`, new columns:
  - `qkey text`;
  - `status text not null default 'open' check (status in ('open','answered','linked','ignored'))`;
  - `settled_by text`, `settled_at timestamptz`;
  - `answer_id bigint references maya_answers(id) on delete set null`;
  - `policy_id bigint` (its foreign key is added in part B);
  - `policy_heading text`.
- `maya_ignored(qkey text primary key, question text, created_by text default app.my_enroll(), created_at timestamptz default now())`.
  - Read, insert and delete: `app.is_sp_or_admin()`.
- A `before insert` trigger on `maya_questions` sets `status='ignored'` when `new.qkey` is in `maya_ignored`. It is `security definer`, so a staff member's insert can see the ignore list.
- Insert rule: `with check (enroll is not distinct from app.my_enroll() and status in ('open','ignored'))`.
- Read rules: `app.is_sp_or_admin()`, or `enroll = app.my_enroll()` for one's own rows.
- Updates: grant `update (status, settled_by, settled_at, answer_id, policy_id, policy_heading)` to `app.is_sp_or_admin()`. Delete stays admin-only.

**Mock:**
- Add `maya_questions`, `maya_answers`, `maya_feedback` and `maya_ignored` with the same rules. Admin = `role() === 'admin'`; editor = admin or `fn() === 'sp'`.
- Emulate the insert trigger.
- Assign ids and `created_at`.
- `window.MOCK_NO_TABLE.maya_ignored = true` must make the questions behave like the old SQL: no status filter, as today.

**Interfaces:**
- Consumes: `MAYALEARN.qkey` (Task 1).
- Produces, in maya.js:
  - `editor() → boolean`: signed in, not a guest, and `cloud.me.function_key === 'sp'` or role `admin`.
  - `settleAsked(question, patch) → Promise<void>`
    - Replaces `clearAsked`.
    - Sets `patch` (`{ status, answer_id?, policy_id?, policy_heading? }`, plus `settled_by` = my enroll and `settled_at` = now) on every row whose `qkey`, or `norm` of the question, matches.
    - Without the new columns it falls back to today's delete.
    - Also drops the question from the local log.
  - `questionMenu(question)`: chips `✏️ Answer it` (admin), `📜 It's in a policy` (editor, runs `linkFlow` from Task 3), `🙈 Ignore` (editor).
  - `ignoreWording(question)`, `showIgnored()`, `unignore(qkey)`.
  - `logUnanswered` also sends `qkey`.
  - `showUnanswered` lists open questions only. Signed-in editors see all of them; other people see this browser's list, as today. Each of the top 5 gets a chip that opens `questionMenu`. Admins also get a `👎 Answer ratings` chip.
- The command words "ignored questions" and "unignore" route from `kbFollow`.

- [ ] **Step 1: Write `l2` in the kit**, switching roles by editing my own employee row, as ichecks.js does.
  - `'staff question logged with qkey'`: as `employee`/`brand`, ask a nonsense question. One `maya_questions` row has `status === 'open'` and `qkey === MAYALEARN.qkey(q)`.
  - `'sp sees list with menu'`: as `employee`/`sp`, "unanswered questions" shows that question. Its chip opens the menu with "It's in a policy" and "Ignore", and without "Answer it".
  - `'admin menu has answer'`: as admin, the menu includes "Answer it".
  - `'teach settles not deletes'`: as admin, teach an answer to it. The row is still there, with `status === 'answered'` and `answer_id` set. It is gone from "unanswered questions".
  - `'ignore covers wording'`:
    - as sp, ignore a second question;
    - as staff, ask the same words with different case and punctuation;
    - the new row's `status === 'ignored'`, and the list doesn't show it.
  - `'unignore'`: "ignored questions" lists it; "Un-ignore" removes it from `maya_ignored` and sets those rows to `open`.
  - `'staff cannot ignore'`: as employee/brand, the menu has no "Ignore"; a direct mock update is refused.
  - `'no SQL yet'`: with `MOCK_NO_TABLE` set for `maya_ignored`, `maya_questions`, `maya_answers` and `maya_feedback`:
    - asking, "unanswered questions", teach and "answer ratings" work from this browser;
    - no error text shows.
- [ ] **Step 2: Run `l2`.** Expected: fails (RED).
- [ ] **Step 3: Write SQL part A, the mock tables, and the maya.js changes in the Interfaces block.**
- [ ] **Step 4: Run `l2` and `h1`–`h5`** (hchecks covers Teach-mode routing). Expected: all PASS.
- [ ] **Step 5: Copy to v2.0, run graphify, commit.** `git add supabase/maya_learning.sql maya.js v2.0/maya.js && git commit -m "MAYA learns: answer, link or ignore unanswered questions"`

### Task 3: The policy library

**Files:**
- Modify: `supabase/maya_learning.sql` (part B), `maya.js` and `v2.0/maya.js`; kit `mock.js`.
- Test: kit `lchecks.js` → `l3`.

**SQL part B:**
- `maya_policies`:
  - `id bigint identity pk`;
  - `title text not null (2–200)`, `owner text`, `version text not null (≤40)`;
  - `effective_on date not null`;
  - `audience text not null check (audience in ('all','staff','editors'))`;
  - `created_by text default app.my_enroll()`;
  - `created_at`, `updated_at timestamptz default now()`.
- `maya_policy_sections(id bigint identity pk, policy_id bigint references maya_policies on delete cascade, ord int not null, heading text not null, body text not null check (char_length(body) <= 8000))`.
- `maya_policy_links(id bigint identity pk, policy_id bigint references maya_policies on delete cascade, heading text not null, qkey text not null, question text not null, created_by text default app.my_enroll(), unique (policy_id, qkey))`.
- `app.can_read_policy(p_audience text) → boolean`:
  - `'all'`: signed in;
  - `'staff'`: `app.my_enroll() not like 'guest:%'`;
  - `'editors'`: `app.is_sp_or_admin()`.
- Rules:
  - Read on all three tables goes through `app.can_read_policy` of the policy.
  - Insert, update and delete: `app.is_sp_or_admin()`.
- Add the foreign key `maya_questions.policy_id → maya_policies(id) on delete set null`.

**Mock:** the same three tables and rules, with cascade deletes.

**Interfaces:**
- Consumes: `MAYALEARN.splitSections`, `matchSection`, `bestPara`, `headKey`, `qkey`, `parseEffective` (Task 1); `editor()`, `settleAsked`, `questionMenu` (Task 2).
- Produces, in maya.js:
  - `loadPolicies(force) → Promise<{ policies, sections, links }>`: cached for 5 minutes, like `loadLearned`. Sections carry `policy` (the policy row).
  - `policyHit(t, orig) → null | { kind: 'link'|'match', section, policy, para }`
    - First, a link whose question matches with `phraseScore ≥ .85` (the learned-answer scorer). Its section is the one with the same `headKey`.
    - Otherwise `MAYALEARN.matchSection`, tried on `t`, then on `norm(orig)` when that differs.
  - `answerPolicy(hit)`:
    - the quote in `<div class="maya-quote">`;
    - the source line, plus the "Takes effect on" line when the date is in the future;
    - a `📖 Show the whole section` chip when `para` is shorter than the body;
    - `fb: 'policy'`.
  - `showPolicies()`: the readable library (title, version, effective date), followed by today's governance commitments. Editors also get `➕ Add a policy`.
  - `startPolicy(mode, policy)`, the flow `'policy'`. `mode` is `'add'` or `'update'`. Steps:
    1. text: use the open file when `S.file.model.kind === 'doc'`, otherwise "drop a Word or PDF file, or paste the text";
    2. title (default: the file name without its extension), owner, version, effective date (`parseEffective`; re-ask when null);
    3. readers (chips `Everyone signed in` / `Staff only` / `Admins and Strategic Planning`);
    4. preview: the section count and the first 10 headings;
    5. `💾 Save`.
    - On update, the title, owner and readers are kept, and the steps ask the version, the date and the text.
  - `relink(policyId, newSections) → Promise<{ kept, reopened }>`:
    - A link whose `headKey` is missing from `newSections` is deleted.
    - Its questions get `settleAsked(q, { status: 'open', policy_id: null, policy_heading: null })`.
    - It runs before the new sections replace the old ones.
  - `removePolicy(p)`: confirm (`🗑 Remove <title>` / `Cancel`), then reopen its linked questions, then delete.
  - `linkFlow(question)` (editor):
    1. choose a policy (chips, up to 8);
    2. choose a section (chips, up to 10 headings, with `More…` for the rest);
    3. confirm.
    - It then inserts the link and calls `settleAsked(question, { status: 'linked', policy_id, policy_heading: heading })`.
  - **Routing:**
    - In `respond()`, right after `kbAct` and before the early chain: `const P = policyHit(t, orig); if (P) return answerPolicy(P);`. Call `loadPolicies()` without awaiting, next to `loadLearned()`.
    - Commands in `kbFollow`:
      - "add a policy" / "new policy";
      - "update the <title>" / "new version of <title>";
      - "remove the <title> policy";
      - "list policies" / "policy library" / "what policies".
    - `kbPolicy` sends a bare "policy" or "policies" to `showPolicies()`.
    - A question naming `policy|policies|sop|procedure|rule|rules` that `policyHit` misses gets the exact no-match text and `logUnanswered`.
    - `feedChips()` adds `📜 Add to the policy library` for editors when a document is open.

- [ ] **Step 1: Write `l3` in the kit.**
  - Seed through the mock as sp:
    - "Leave policy", v2, effective `2027-01-01`, audience `all`, with the LEAVE text from Task 1;
    - "Pay bands", v1, audience `editors`, with section "Grade 5" containing "Band 5 pays 80,000".
  - Stub the date with `todayISO = () => '2026-12-28'`, and restore it afterwards.
  - Checks:
    - `'staff gets quote and source'`: as employee/brand, "how many days of casual leave do I get" gives the verbatim "Each employee gets 10 days of casual leave a year", `📜 Leave policy · 2. Casual leave · v2, effective 1 Jan 2027`, and `Takes effect on 1 Jan 2027.`
    - `'editors policy hidden from staff'`: as employee/brand, "what does band 5 pay" contains no "80,000". "list policies" doesn't list "Pay bands".
    - `'sp sees editors policy'`: as sp, the same question quotes "Band 5 pays 80,000".
    - `'leave action not stolen'`: "apply casual leave tomorrow" and "request leave on Sunday" give the same reply kind as on main (the leave action prompt), not `📜`.
    - `'glossary unchanged'`: "what is ROMI" still gives the glossary answer.
    - `'no match policy wording'`: "what is the policy on company cars" gives "I couldn't find that in the policies I have." and logs an open question.
    - `'add from pasted text'`: as sp, run "add a policy" with pasted text "TRAVEL\nHotels\nUp to 5,000 BDT a night." and finish the steps. The preview shows 1 section, `Save` stores it, and a staff member asking "hotel limit" gets the quote.
    - `'add from open document'`: with `S.file` set to a doc model, `feedChips()` includes `📜 Add to the policy library` for sp and not for employee/brand.
    - `'staff cannot add'`: as employee/brand, "add a policy" says only admins and Strategic Planning can, and nothing is saved.
    - `'link answers everyone'`:
      - as sp, link the open question "can i carry over casual leave" to "Leave policy" › "2. Casual leave";
      - the row becomes `status === 'linked'`;
      - a staff member asking "can I carry over casual leave?" gets that section's quote.
    - `'relink keeps same heading'`: update Leave policy to v3, with the same headings and new text. The link survives and the quote shows the v3 text and `v3`.
    - `'relink reopens'`:
      - update to v4 without "Casual leave";
      - the linked question is back to `open` and in "unanswered questions";
      - asking it gives no `2. Casual leave` quote.
    - `'remove reopens'`: remove "Pay bands" after confirming. Its sections and links are gone and its linked questions are open.
    - `'long section'`: the travel-style long text from `l1` gives the hotel paragraph and the `📖 Show the whole section` chip, which shows the full body.
    - `'bangla policy'`: a policy with section `ছুটি` and body `প্রত্যেক কর্মী বছরে ১০ দিন নৈমিত্তিক ছুটি পাবেন।` answers `নৈমিত্তিক ছুটি কত দিন` with that sentence.
    - `'no SQL yet'`: with `MOCK_NO_TABLE` set for the three policy tables, "add a policy" and "list policies" give the exact SQL message, and other answers are unchanged.
- [ ] **Step 2: Run `l3`.** Expected: fails (RED).
- [ ] **Step 3: Write SQL part B, the mock tables, and the maya.js changes in the Interfaces block.** Add `“add a policy”, “list policies”` to the help line for editors.
- [ ] **Step 4: Run `l1`–`l3`, then the full regression** (i1–i4, h1–h5, g1–g5, a1–a5, t1–t11b). Expected:
  - all PASS, except the known date-dependent `CHECKS.t1 'english question → english reply'`;
  - the duplicate-function check prints nothing.
- [ ] **Step 5: Copy to v2.0, run graphify, commit.** `git add supabase/maya_learning.sql maya.js v2.0/maya.js && git commit -m "MAYA learns: policy library with quoted answers"`

### Task 4: Alerts — the weekly note and the asker follow-up

**Files:**
- Modify: `maya/alerts.js` and `v2.0/maya/alerts.js`; `maya.js` (`AL_NAME`, `alertKind`) and `v2.0/maya.js`; `supabase/maya_learning.sql` (part C); kit `mock.js`.
- Test: kit `lchecks.js` → `l4`.

**SQL part C:**
- Drop and re-add `maya_alerts_kind_check` and `maya_alert_mutes_kind_check` with `('brief','deadline','kpi','team','figures','learn','answered')`.

**Mock:** `maya_alerts.insert` accepts the two new kinds.

**Interfaces:**
- `KINDS` gains `'learn'` and `'answered'`.
- `AL_NAME` gains:
  - `learn: ['Unanswered questions (weekly)', 'উত্তর না পাওয়া প্রশ্ন (সাপ্তাহিক)']`;
  - `answered: ['Answers to your questions', 'আপনার প্রশ্নের উত্তর']`.
- `alertKind` recognises "unanswered questions alert", "weekly questions note", "answers to my questions".
- `ruleLearn(ctx)`:
  - Only for editors (admin role, or `function_key === 'sp'`).
  - Uses `MAYALEARN.weekSpan(ctx.today)`.
  - Counts `maya_questions` created in that span with `status !== 'ignored'`.
  - Admins only: also counts `maya_feedback` with `vote = -1` in that span.
  - Returns null when both counts are zero.
  - Body: the top 5 questions by count.
  - Action: `{ maya: 'unanswered questions' }`.
- `ruleAnswered(ctx)`:
  - For any signed-in non-guest.
  - Reads one's own `maya_questions` with `status in ('answered','linked')` and `settled_at` in the last 30 days.
  - Returns one alert per question, with the exact follow-up title and action from the Global Constraints.
  - Without the new columns, returns null.

- [ ] **Step 1: Write `l4` in the kit**, calling `MAYAALERTS.run(new Date('2027-01-13T09:00'))`.
  - `'weekly note for sp'`:
    - seed 3 open, 1 answered and 1 ignored questions created on 2027-01-05, and one from 2026-12-20;
    - as sp, one alert `learn:2027-01-03` titled `4 questions I couldn't answer last week`;
    - no 👎 part.
  - `'weekly note for admin with ratings'`: add two `vote:-1` ratings dated 2027-01-06. As admin, the title ends `, 2 answers rated 👎`.
  - `'no weekly note when empty'`: with no rows in the span, there is no `learn:` alert.
  - `'once a week'`: running twice makes one alert.
  - `'staff gets no weekly note'`: as employee/brand, there is no `learn:` alert.
  - `'asker follow-up'`:
    - the staff member's own question, answered on 2027-01-10, gives an alert `answered:<id>` titled `You asked “<q>” on 5 Jan. Here's the answer now.`;
    - tapping it, via `runAction`, asks MAYA the question and the learned answer shows.
  - `'no follow-up for ignored or others'`: an ignored own question, and someone else's answered question, give no alert.
  - `'mute works'`: "turn off unanswered questions alert" mutes `learn`, and no new `learn` alert is made.
  - `'no SQL yet'`: with `MOCK_NO_TABLE` set for `maya_ignored`, and `maya_questions` rows without `status`, `run` makes no `learn` or `answered` alert and does not throw.
- [ ] **Step 2: Run `l4`.** Expected: fails (RED).
- [ ] **Step 3: Write SQL part C, the mock change, and the alert rules and names.**
- [ ] **Step 4: Run `l1`–`l4`, then the full regression.** Expected: all PASS except the known `CHECKS.t1` date check.
- [ ] **Step 5: Copy to v2.0, run graphify, commit.** `git add supabase/maya_learning.sql maya/alerts.js v2.0/maya/alerts.js maya.js v2.0/maya.js && git commit -m "MAYA learns: weekly unanswered note and answers to your questions"`

## Final checks

- `cmp` each root file with its v2.0 copy: `maya.js`, `maya/learn.js`, `maya/alerts.js`. Expected: no output.
- `node --check maya.js maya/learn.js maya/alerts.js`. Expected: no output.
- `grep -c 'maya/learn.js' index.html v2.0/index.html`. Expected: `1` each.
- The duplicate-function check. Expected: no output.
- Read `supabase/maya_learning.sql` top to bottom. Every `create` is `if not exists` or `create or replace`, every policy is dropped before it is created, and the constraint swaps use `drop constraint if exists`.
