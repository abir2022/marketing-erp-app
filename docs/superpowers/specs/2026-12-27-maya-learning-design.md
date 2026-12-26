# MAYA learns: unanswered questions reach admins, and a policy library

Group 5 of the MAYA upgrades. Groups 1–4 (alerts, files feed the MMS, chat actions, insight) are done and merged. MAYA stays rule-based: no AI model, no paid API, no keys, no email or SMS.

## Why

MAYA says "I don't know" too often, and nobody hears about it unless an admin thinks to type "unanswered questions". Staff also ask about policies and SOPs. Today MAYA only knows the short policy commitments and the RACI built into the Governance section; the full policy documents are not in the MMS at all.

Success:
- fewer "I don't know" answers week by week;
- policy answers people trust, because MAYA quotes the policy itself and names the source and version.

## What exists today (keep it)

- **Unanswered log.** Every question MAYA can't answer goes to `public.maya_questions` (`logUnanswered`, maya.js §9), or to this browser when signed out.
- **Admin review.** Admins type "unanswered questions" and get the list grouped by how often each was asked (`showUnanswered`).
- **Teach mode.** An admin taps a question and teaches the answer (`startTeach`, `public.maya_answers`). Everyone gets it from then on (`kbLearned`).
- **Ratings.** 👍/👎 go to `public.maya_feedback`; admins see them with "answer ratings".
- **Alerts.** Each person's own browser works out their alerts (`maya/alerts.js`, `public.maya_alerts`, one row per person per key). Alerts show in the bell under Notifications → MAYA.
- **File reading.** `window.MAYAFILES.read` turns Word and PDF files into `{ kind:'doc', blocks:[{h, level, text, page}], headings }` in the browser. Scans go through OCR.

## Decided by the user

- Both parts are wanted: unanswered questions reaching admins, and the policy library (approved design, 27 Dec 2026).
- **Who edits policies:** the System Admin and the Strategic Planning team (`function_key = 'sp'`). No one else.
- Teach mode stays admin-only.
- Nothing is saved or sent without a click or tap. Testing only in the local kit, never on production.

## Goals

### 1. Unanswered questions come to the people who can fix them

**Weekly alert.** Admins and Strategic Planning get one alert a week, e.g. "7 questions I couldn't answer last week, 2 answers rated 👎".
- It covers the previous Sunday–Saturday week, the same week the team note uses.
- Only 👎 ratings are counted, not 👍.
- *My call:* the 👎 part goes to admins only. Ratings stay admin-only, as today, so Strategic Planning's alert counts unanswered questions alone.
- *My call:* the 👎 count is a number in the alert with an "Answer ratings" button leading to the existing ratings view. Ratings get no open/settled outcome.
- With nothing to report, there is no alert.
- Tapping it opens the unanswered list in MAYA.

**The list.** Questions are grouped by how often they were asked, as today. Each open question gets these buttons:
- **Answer it** (admins only): Teach mode, as today.
- **It's in a policy** (admins and Strategic Planning): pick the policy and the section that answers it. From then on, that question and close wordings of it get that section's answer.
- **Ignore** (admins and Strategic Planning): the question leaves the list and stops counting in the weekly alert.
  - *My call:* ignore covers that wording from now on. A later question whose normalised text is the same is logged as ignored straight away, so it never returns to the list or the count. Other wordings are not caught.
  - Editors can un-ignore a wording from a short "ignored questions" view.

A question that is answered, linked or ignored is kept with that outcome, not deleted, so the follow-up below can find it.

**Follow-up for the asker.** When a question someone asked gets an answer (taught or linked to a policy), that person gets a MAYA alert the next time they open the MMS: "You asked '…' on 12 Jan. Here's the answer now." Tapping it shows the answer.
- Ignored questions send nothing.
- Signed-out or guest askers get nothing; there's no one to tell.

### 2. Policy library

**Adding a policy.** An editor (admin or Strategic Planning) types "add a policy", or drops a Word or PDF file and chooses "Add to the policy library". MAYA then asks for:
- title and owner;
- version (free text, e.g. "v2") and effective date;
- who can read it:
  - **Everyone signed in**;
  - **Staff only** (not guest sign-ins);
  - **Admins and Strategic Planning only**.

Text can also be pasted instead of dropping a file.

**Sections.** MAYA splits the text into sections by its headings: the file reader's headings for Word and PDF, and heading-like lines for pasted text. Before saving, she shows the section list for the editor to confirm. Only text is saved; the file itself is not stored.

**Answering.** A question like "how many days of casual leave?" gets:
- the best-matching section, quoted word for word (MAYA never rewords policy text);
- a source line: "📜 Leave policy · section 4 · v2, effective 1 Jan 2027";
- a "Show the whole section" button.

Further rules:
- A long section shows the best-matching paragraph first, with the button showing the rest.
- A policy whose effective date is in the future says "takes effect on …".
- If no section matches well enough, MAYA says she couldn't find it in the policies and logs the question as unanswered.

**Commands.**
- "list policies" shows the library a person can read: title, version, effective date.
- Editors can update a policy: a new version replaces the old text. They can also remove it, after a confirm step.

**Linked questions when a policy changes (my call).**
- A link is stored as the policy plus the section heading, not a section number.
- On a new version, each link re-attaches to the section with the same heading (normalised).
- If that heading is gone, or the policy is removed, the linked questions go back to open. They return to the list and the weekly count, so nothing quotes a section that no longer exists.
- Answers always quote the current version, with its own version and date.

**Order with other answers.**
1. A taught answer (`kbLearned`) wins over the policy library.
2. A question linked to a policy section is treated like a taught answer.
3. The library answers when its match is confident.
4. "policy" or "policies" on its own shows the library list together with today's governance commitments.

## Non-goals

- Version history, or "what changed in the leave policy". The old version is replaced.
- Storing or serving the original files.
- Approval workflows for policies. Editors publish directly.
- Translating policies. A Bangla policy answers Bangla questions from its own text. English questions use the English text, with the existing Bangla word map helping where it can.
- Any AI summarising.

## Anti-goals (a failure even if it "works")

- MAYA states anything a policy doesn't say, or mixes two policies in one answer.
- Someone sees a policy, or a quote from it, outside its readers. The database must enforce this, not just the screen.
- A quote with no source, version or date.
- The weekly alert nags: more than one a week, or an alert with zero items.
- A follow-up alert reaches anyone other than the person who asked.

## Constraints

- One new SQL file to run, like earlier groups. It must be safe to run twice.
- **`maya_questions`:**
  - Add an outcome (open / answered / linked / ignored), the time and person who settled it, and what answered it (a taught answer or a policy section).
  - Strategic Planning gets read access, alongside admins (`app.is_sp_or_admin()` already exists in kpi_approvals.sql).
  - Each person can read their own questions, which the follow-up needs.
  - Admins and Strategic Planning can update the outcome; only admins can delete.
- **Policies table(s):** readable by row according to the policy's readers; writable by admins and Strategic Planning only.
- **`maya_alerts.kind`:** must allow two new kinds, for the weekly unanswered note and the asker follow-up. Mutes work for both, as for other kinds.
- **Signed out, or before the SQL is run:** MAYA keeps today's behaviour and must not break. The policy library says it needs the database.
- **Files:** a new plug-in `maya/learn.js` (or similar), mirrored in `v2.0/`, with `.vercelignore` already publishing `maya/`.
- **Editing maya.js:** it is CRLF; the duplicate-function check must stay clean.
- **Never print the Supabase publishable key.**

## Approaches considered

1. **Policy text in the database, split into sections, matched by words (picked).** Fast for everyone and works offline-free with the existing word matching. Readers are enforced per row. Costs: a policy is only as good as its headings, and updating means re-adding the text.
2. **Store the files and read them when asked.** Every question would download and parse a PDF in the user's browser: slow on phones. Visibility rules would also have to cover file storage. Rejected.
3. **Teach mode only, with no library.** Admins would have to write every answer by hand, and answers would carry no source or version. Rejected: it doesn't meet the "trust" goal.

## Left to the builder

- Table shapes (one table with sections as JSON, or two tables), and the exact score threshold for a confident match. The threshold must be tuned in the kit so that "casual leave days" finds the leave section and "what is ROMI" does not.
- How pasted text is split into sections.
- Wording of prompts and chips, in English and Bangla, matching MAYA's existing tone.
- Where exactly the policy check sits in `respond()`, as long as the order above holds and existing answers (glossary, KPI, reports, actions) keep working. The kit's full regression must stay green.
