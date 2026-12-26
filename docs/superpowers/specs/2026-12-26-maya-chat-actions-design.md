# MAYA group 3: do it for me in chat — design

## Intent

People should be able to ask MAYA to *do* everyday MMS work instead of hunting for the form:
send leave or movement, decide sign-offs and KPI reports, rate their team, and change several
calendar activities at once. The aim is fewer clicks for approvals and requests, and for MAYA to be
used daily, not only when someone is stuck.

MAYA stays rule-based (no AI model, no paid API, no keys, no email or SMS).

## Goals

1. **Leave** from chat: "leave on 5 and 6 Jan for a family event", "ছুটি ৫ জানুয়ারি".
2. **Movement** from chat: "official tour to Chattogram on Monday 9am–6pm", "out station Gazipur tomorrow".
3. **Sign-off decisions**: "my sign-offs" / "approve sign-offs" → list with Approve / Revision / Reject; "approve all".
4. **KPI report approvals**: "KPI approvals" → list with Approve / Send back (note).
5. **Rate your team** (supervisors and the CBDO only): "rate Rahim 4 4 5 3 4".
6. **Bulk calendar actions**: "mark all of today's vendor tasks done", "move Friday's work to Sunday".

## Non-goals

- No new approval rules, approvers or permissions except the one named under *Rating* below.
- No changes to the pages' own forms and lists.
- Evidence requests stay as they are (Strategic Planning, CBDO, admin) — the question was put to the
  owner and not taken up, so no database change (my call).
- No editing of repeating or ranged activities in bulk (one day of a repeat needs the Calendar).

## Anti-goals (a failure even if it works)

- Anything saved or sent without the person tapping a confirm button.
- MAYA approving, rejecting or rating on a guess (an ambiguous name, a vague "approve them").
- A request reaching a different approver than the page would send it to.
- Changes to someone else's calendar the person may not edit.

## Constraints

- Every action calls the **same database function the page uses**, so the existing checks and approvers apply:
  - `leave_request(p_from, p_to, p_reason)`;
  - `movement_request(p_kind, p_from, p_to, p_start, p_end, p_location, p_reason)`;
  - `signoff_decide(p_ids, p_decision, p_note, p_fields)`;
  - `kpi_approval_decide(p_ids, p_decision, p_note)`;
  - `kpi_assessment_save(p_enroll, p_month, p_ratings, p_note)`;
  - the calendar uses the app's `persist()`.
- After a save, refresh the page's lists in the same way the page does: `ordersLoad(false)` for leave,
  movement and sign-offs, and the KPI page's own reload if it is open.
- Signed in and not a guest for everything except the bulk calendar actions, which follow `writable()`.
- English and Bangla for every phrase and reply.
- `maya.js` is CRLF; test only in the local kit, never on production.

## Approaches considered

1. **Chat flows inside maya.js calling the page functions and RPCs** — the same pattern as the meeting
   flow (`S.flow` with steps), one confirm card each. *Chosen*: it reuses the code that already holds the
   rules, and it follows the pattern MAYA already uses.
2. **Open the page's own form, pre-filled.** Simpler and safe, but it isn't "do it for me", and the modals
   differ for each feature.
3. **A new generic "action" layer with server functions for MAYA.** It duplicates the rules and needs SQL
   for everything. Rejected.

## The design (as approved)

### Leave
- Phrases: leave / day off / ছুটি plus dates ("on 5 and 6 Jan", "from Sunday to Tuesday", "tomorrow"),
  with an optional reason ("for …", "because …", "কারণ …").
- MAYA reads the from and to dates. Anything missing is asked for (the dates; the reason is optional and
  can be skipped).
- The card shows: dates, days counted, reason, and who it goes to (`leaveApprover()` or "the System Admin").
  It notes non-working days in the range. Buttons: **Send** and **Cancel**.
- On Send: `leave_request`, then `ordersLoad(false)`. MAYA says it was sent to whom.
- "Cancel my leave" lists the person's cancellable requests (`leaveCanCancel`) with a Cancel button
  that calls `leave_cancel`.

### Movement
- Phrases: movement / official tour / out station / tour / অফিসিয়াল ট্যুর / আউট স্টেশন.
- Fields: kind (official_tour | out_station), from, to, start time, end time, location, reason.
  MAYA asks for each missing field in turn. The default times are 09:00–18:00, shown on the card and
  changeable by typing a time.
- The card has Send and Cancel. Validation is the same as the form: the to date is on or after the from
  date, the end is after the start, and location and reason are required. If `movement.missing` is set,
  MAYA says so.

### Sign-off decisions
- Phrases: "my sign-offs", "sign-offs waiting", "approve sign-offs", "approve all sign-offs",
  "সাইন-অফ".
- MAYA lists the pending sign-off events where the person is the sign-off person (the same source as the
  bell). Each shows the owner, the activity, the date and its evidence link.
- Buttons for each: **Approve**, **Revision**, **Reject**.
  - **Approve** saves at once with one tap. That tap is the confirm, as on the page.
  - **Revision** and **Reject** ask for a note in chat; revision needs a note. Then a confirm button.
    Revision fields are left out in chat; the note carries what to change (my call).
- **"Approve all"** lists every item with its count first, and then one **Approve all N** button.
- Marketing Led Revenue items (`cal_id` 'mlr:') are handled the same way. Their revision is note only,
  as on the page.

### KPI report approvals
- Phrases: "KPI approvals", "KPI reports to approve", "approve KPI", "KPI অনুমোদন".
- Source: `rpc('kpi_queue')` minus the person's own items. Rows are grouped by person and month.
- Buttons for each person and month: **Approve all N** and **Send back** (asks for a note, which is
  required). Single KPI lines can be decided with "approve Rahim's KPI …" (my call: a person-and-month
  group is the usual unit, as on the page).

### Rating your team (supervisors and the CBDO only)
- Phrase: "rate <name> 4 4 5 3 4" (quality, ownership, working with others, communication, initiative),
  plus an optional "for November" and an optional note after "note:". With no scores given, MAYA asks for
  the five, one line at a time.
- **Who:** only a person's supervisor, or the CBDO (function `cbdo`), is offered rating in chat. Others,
  admins included, are told it's for supervisors and the CBDO.
- **Database change, approved by the owner:** the CBDO may rate anyone in Marketing.
  `supabase/kpi_assessments_cbdo.sql` widens the check in `kpi_assessment_save` to
  `app.is_supervisor_of(p_enroll) or app.my_fn() = 'cbdo' or app.my_role() = 'admin'`. Admin stays
  allowed in the database so the page keeps working as today. The owner runs the file once; until then a
  CBDO rating a non-direct report gets the database's refusal, worded by MAYA.
- The name is matched against the roster (the same matcher as meetings). An ambiguous name → pick
  from a list. Unknown → say so. Self → refused.
- Month: this month by default, or last month if named. Others are refused, as the database refuses them.
  A locked month is refused with the database's message.
- The card shows the five labelled scores and the average out of 5, plus the current rating if one exists
  ("replaces 3.8"). Buttons: Save and Cancel.

### Bulk calendar actions
- **Mark done / start:** "mark all of today's vendor tasks done", "mark everything today done",
  "mark all overdue done", "আজকের সব কাজ শেষ".
  - The pool is today's activities, overdue ones, or a named day. They are filtered by the words
    given ("vendor") against the activity, details and objective. MAYA lists them with tick boxes
    (all ticked, at most 30).
  - It saves through `setStatus` for each item, so sign-off sending (`signoffOnStatus`) still happens as
    today. Undo puts back the previous statuses.
- **Move:** "move Friday's work to Sunday", "move all of tomorrow's activities to next Monday",
  "শুক্রবারের কাজ রবিবারে নাও".
  - Only one-off, single-day activities are moved. Repeats and ranges are listed as "left — repeats or
    spans days".
  - Tick boxes, then one save and Undo. A target that isn't a working day is flagged, as single move does.
- Both need `writable()`.
- The existing single-item phrases keep working. A bulk phrase is one with all / every / everything / সব,
  or a day's possessive ("Friday's work").

### Shared rules
- Nothing is saved without a tap.
- After each save, MAYA says what happened and offers Undo where the database allows it:
  - calendar changes can be undone;
  - leave and movement can be cancelled with "cancel my leave";
  - decisions cannot be undone, and MAYA says so on the confirm card.
- The help list gets a "Do it for me" section in both languages.

## Calls made after the builder check

1. **Bulk "done" and sign-off evidence.** Marking an activity done that has a sign-off person normally opens
   the "Submit as done for sign-off" form. That form needs an evidence link, or the "no evidence to link"
   tick. Doing that once per item would stack the forms up, so in bulk:
   - **No sign-off person:** marked done.
   - **A sign-off person, and an evidence link or the "no evidence" tick already on the activity:** marked
     done and submitted to the sign-off person with that evidence. MAYA saves the status
     (`calSetStatus` + `persist`) and calls `signoffSend(c, 'done', {status:'done', date, evidence})`
     herself, not through the form. The confirm card names who each goes to.
   - **A sign-off person and no evidence:** listed unticked and disabled, marked "needs evidence first — mark
     it done on its own". The single "mark X done" path still opens the form as today.
   - Marketing Led Revenue items (`c.mlr`) are always left out of bulk, because they have their own flow.
   - Bulk "start" sends the status sign-off as today (`signoffSend(c, 'status', …)`); it needs no evidence.
2. **Undo after a sign-off has gone.** Undo puts back only the calendar status. It cannot recall a sign-off,
   so Undo is offered only for the items that sent no sign-off. The result message lists the ones that
   went: "sent to Rahim for sign-off — this can't be undone here".
3. **Rating overwrites.** One rating per person per month, so the last save wins, as the database already
   does. MAYA reads the existing row first. When it was given by someone else, the card says so:
   "replaces 3.8 from <name>, <date>". There is no blocking either way; the CBDO and the supervisor both
   see whose rating they replace.

## Left to the builder

- The exact regexes and where each new `kb*` sits in `respond()`. New action phrases must not take
  over questions such as "how do I apply for leave", which stays the guide answer.
- Card wording within the rules above.
