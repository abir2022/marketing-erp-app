# MAYA File Analysis Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** MAYA reads a dropped spreadsheet, Word, PDF or image file, or a public Google Sheet link, in the browser, and answers summary, findings and follow-up questions in English or Bangla — free, rule-based, nothing uploaded.

**Architecture:** A new plug-in `maya/files.js` (`window.MAYAFILES`) holds reading, analysis and question answering and returns HTML strings; it knows nothing of MAYA's internals. `maya.js` wires it in (📎 button, drag-drop, link detection, `S.file` focus, routing, chips, Bangla). Reading tools in `maya/vendor/` load on first use.

**Tech Stack:** plain browser JS (IIFE, no build), SheetJS CE 0.20.3, pdf.js 5.4.394 (ES module), mammoth 1.13.1, tesseract.js 7.0.0 + core 6.1.2 + eng/ben data.

**Spec:** `docs/superpowers/specs/2026-12-26-maya-file-analysis-design.md`

## Global Constraints

- No AI service, API key or server; a file's contents never leave the PC. Only `docs.google.com/spreadsheets/d/<id>` links are fetched (`/export?format=xlsx`); no other URL is fetched for files.
- Vendor files served from `maya/vendor/`, loaded on first use only (script tag / `import()`), never at page load.
- Limits: 20 MB per file; 50,000 rows per sheet (`sheetRows: 50001`, say when cut); 200,000 characters per document; OCR first 10 pages.
- Never guess a number: an unmatched question lists the columns seen and asks.
- Numbers en-IN with lakh/crore when ≥ 1 lakh; percentages 1 decimal; Bangla digits ০–৯ accepted in files and questions.
- maya.js is CRLF; edit by normalising, asserting each target once, writing back CRLF; `node --check` after every edit.
- `v2.0/` mirrors published files (`maya.js`, `maya/`); `index.html` and `v2.0/index.html` load `maya/files.js` before `maya.js`.
- After code changes run `graphify update .`. Commit only when the user asks (ledger ruling as before).

## Review Focus

1. A sheet whose first rows are a title / blank / merged header → header found correctly, not "Column A…" for everything (Task 1 test `title rows skipped`).
2. Numbers stored as text with ৳, commas, %, Bangla digits → treated as numbers (Task 1 test `text numbers parsed`).
3. A question naming nothing in the file while a file is open (e.g. "where is the calendar") → MAYA's usual answer, not a file answer (Task 2 test `non-file question ignored`).
4. A private/non-public Google Sheet or a Drive file link → a clear "can't open, download it" reply, no hang (Task 3 tests).
5. A large or corrupt file / OCR on a slow PC → refused or cut with a message; Stop works; MAYA never stays on "thinking" (Task 1 `too big`, `corrupt`; Task 5 `stop`).

---

### Task 1: Reader, spreadsheet summary, 📎 and drop in MAYA

**Files:** Create `maya/files.js`; Modify `maya.js`, `index.html` (script tag), test kit `checks.js` (`t6`), kit `index.html`.

**Interfaces:**
- Produces `window.MAYAFILES`:
  - `ACCEPT: string` — `.xlsx,.xls,.csv,.docx,.pdf,.png,.jpg,.jpeg,.webp`
  - `read(file: File|Blob, name?: string, opts?: {onProgress?(msg:string), lang?:'en'|'bn'}) → Promise<Model>`; rejects `Error` with `.code` in `'too_big'|'unsupported'|'corrupt'|'cancelled'|'not_public'|'drive_file'`.
  - `Model` = `{kind:'sheet', name, sheets:[{name, cols:[{name, type:'number'|'date'|'category'|'text', values:any[]}], nRows, cut:boolean}]}` or `{kind:'doc', name, text, headings:string[], pages:number, ocr:boolean}`.
  - `summary(model, lang) → {html:string, chips:[{label:string, q:string}]}`
  - `cancel() → void`
- Produces `window.MAYA.openFile(file: File) → Promise<void>` (tests and drop both use it); `S.file = {model, sheet:number}`.

- [ ] **Step 1: Write failing checks `t6`** in kit `checks.js`. Fixtures built in the page with `XLSX` loaded from `maya/vendor/xlsx.full.min.js`:
  - `sales.xlsx`: row1 title "Monthly Sales 2026", row2 blank, row3 header `Month | SBU | Region | Revenue | Spend | ROMI %`, 24 data rows (Jul–Dec 2026 × 4 SBUs AIL/ACCL/AEL/AAFL), Revenue as numbers, Spend as text like "৳1,20,000", ROMI as "12.5%" with AEL-November = "-8%", one Region value "ঢাকা"; second sheet "Notes" with 2 text rows.
  - Assertions: `title rows skipped` (summary names columns Month, SBU, Region, Revenue); `text numbers parsed` (Spend total shown, equals the fixture sum in en-IN); `summary finds negative ROMI` (mentions AEL and -8); `two sheets` (chip "📄 Notes"); `too big` (a 21 MB Blob → "too large" reply, no hang); `corrupt` (random bytes named bad.xlsx → "couldn't read" reply); `csv` (same data as CSV → same Revenue total); `nothing uploaded` (no network request other than `maya/vendor/*` during read); `bn summary` (in bn mode heading in Bangla).
- [ ] **Step 2: Run** `CHECKS.t6()` — Expected: all FAIL (`MAYA.openFile` undefined).
- [ ] **Step 3: Implement** `maya/files.js` loader (`loadScript(src)` once per lib), `read` for xlsx/xls/csv via SheetJS (`XLSX.read(buf,{type:'array',cellDates:true,sheetRows:50001})`, `sheet_to_json(ws,{header:1,raw:true,defval:null})`), header detection and column typing per spec, `summary` per spec goal 3 (findings: largest share, biggest month-on-month change, negatives, outliers beyond 3×IQR, blanks, duplicate rows). maya.js: 📎 button in the input row (hidden file input with `ACCEPT`), dragover/drop on the panel, `openFile`, "Reading <name>…" quiet line, error codes → friendly en/bn replies, chips `{label, q}` run `respond(q)`.
- [ ] **Step 4: Run** `CHECKS.t6()` — Expected: all PASS; `node --check maya.js maya/files.js`.
- [ ] **Step 5: Ledger** `task-done PLAN 1 BASE -- node --check maya.js`.

### Task 2: Spreadsheet questions and routing

**Files:** Modify `maya/files.js`, `maya.js`; Test kit `checks.js` (`t7`).

**Interfaces:**
- Consumes Task 1 `Model`, `S.file`.
- Produces `MAYAFILES.mentions(model, sheetIdx, t:string, orig:string) → {sheet:number}|null` and `MAYAFILES.answer(model, sheetIdx, t, orig, lang) → {html, sheet:number}|null` (null = not understood; caller then lists columns).

- [ ] **Step 1: Failing checks `t7`** (after opening `sales.xlsx`): `total revenue` = fixture sum; `average ROMI by SBU` lists 4 SBUs; `highest revenue` names the right Month+SBU; `top 3 revenue` 3 rows; `revenue in Dhaka` and `ঢাকা-এর revenue` same total; `rows where ROMI below 0` shows the AEL November row; `compare October and November` both totals and the % change; `which SBU grew most` names the fixture's answer; `growth by month` 6 months; `মোট revenue` = total (Bangla question); `non-file question ignored`: "where is the calendar" gives the page answer; `unknown column`: "total profit" → lists the columns, no number; `close file` → next "total revenue" no longer answered from the file; `sheet switch`: chip "📄 Notes" then a Revenue question switches back and names the sheet.
- [ ] **Step 2: Run** — Expected FAIL.
- [ ] **Step 3: Implement** matcher (column fuzzy match; category values → filters; number + below/above/under/over/less than/more than/= → numeric filter; month names/Q1–Q4 → date filter; aggregates total/sum/average/mean/count/highest/max/lowest/min/top N/bottom N; "by <col>"; compare; growth); Bangla words মোট→total, গড়→average, সর্বোচ্চ→highest, সর্বনিম্ন→lowest, তুলনা→compare (in files.js, applied to `orig`). maya.js routing in `respond()` exactly where the spec says (after `S.flow`/yes-no, before learned answers), and "close file".
- [ ] **Step 4: Run** `t7` PASS and `t1`–`t5` still PASS.
- [ ] **Step 5: Ledger.**

### Task 3: Google Sheet links

**Files:** Modify `maya/files.js`, `maya.js`; Test `t8`.

**Interfaces:** Produces `MAYAFILES.sheetIdOf(url:string) → string|null`, `MAYAFILES.readSheetUrl(url) → Promise<Model>` (rejects `not_public` when the response is not an xlsx, `drive_file` for `drive.google.com/file/d/…`).

- [ ] **Step 1: Failing checks `t8`**: pasting `https://docs.google.com/spreadsheets/d/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms/edit` → summary with column "Student Name" and 30 rows; a made-up id → "not shared publicly / download it" within 10 s; a `drive.google.com/file/d/abc/view` link → "download and drop it"; a page with a Sheet link gets a 📊 button and clicking it opens the summary; any other http link is not fetched.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement** fetch with 15 s timeout, content-type/zip-signature check, `S.file` focus; link detection at the top of `respond()` for a message that is (or contains) a Sheet/Drive link; debounced MutationObserver adding `<button class="maya-sheet-btn">📊</button>` after `a[href*="docs.google.com/spreadsheets"]` outside MAYA's panel.
- [ ] **Step 4: Run** `t8` PASS.
- [ ] **Step 5: Ledger.**

### Task 4: Word and PDF documents

**Files:** Modify `maya/files.js`, `maya.js`; fixtures via python (`python-docx`, `pymupdf`) into kit `fixtures/`; Test `t9`.

**Interfaces:** `read` handles `.docx` (mammoth `convertToHtml` → headings h1–h3 + text) and `.pdf` with a text layer (pdf.js `getTextContent`; headings from larger-than-body items). `summary` for docs: outline, 5–7 key sentences in order, money/percent/date lists. `answer` for docs: "what does it say about X" / "about X" / any question while a doc is in focus → top 3 passages by keyword overlap, or "not mentioned".

- [ ] **Step 1: Fixtures + failing checks `t9`**: `plan.docx` (headings "Objectives", "Budget", "Timeline"; sentences with "৳ 25 lakh", "18%", "15 January 2027"; one Bangla paragraph ending in "।"); `report.pdf` (2 text pages, same facts). Checks: outline lists the 3 headings; money list has 25 lakh; percent list has 18%; date list has 15 January 2027; "what does it say about budget" returns the budget sentence; "what does it say about weather" → not mentioned; Bangla paragraph sentence-split (a key sentence ends with "।"); PDF gives the same facts.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement** per spec "Documents" decision (frequency scoring, stop-words en+bn, position/number/heading bonuses).
- [ ] **Step 4: Run** `t9` PASS.
- [ ] **Step 5: Ledger.**

### Task 5: Scans and images (OCR)

**Files:** Modify `maya/files.js`, `maya.js`; fixtures `scan.pdf` (image-only, pymupdf) and in-page canvas PNG with English + Bangla text; Test `t10`.

**Interfaces:** `read` on a PDF page with < 20 characters of text renders it at 2× and OCRs (`Tesseract.createWorker('eng+ben', 1, {workerPath, corePath, langPath, gzip:true})` all under `maya/vendor/`); images OCR directly; `opts.onProgress("Reading page 3 of 10…")`; `cancel()` terminates the worker and rejects `cancelled`. Model `ocr:true`.

- [ ] **Step 1: Failing checks `t10`**: `scan.pdf` → summary contains "25 lakh" and says it was read from a scan; canvas PNG "Budget 18% বাজেট" → text found incl. "বাজেট"; Stop chip during a 3-page scan → "stopped" reply and MAYA answers the next question; no request outside `localhost` during OCR.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `t10` PASS.
- [ ] **Step 5: Ledger.**

### Task 6: Help, docs, sync, regression

- [ ] Help menu lines (en + bn) for files and sheet links; SETUP.md note (no database change; vendor folder; limits; Drive/private sheets need a download).
- [ ] Copy `maya.js`, `maya/` (incl. vendor) to `v2.0/`; add the `maya/files.js` tag to `v2.0/index.html`.
- [ ] Full regression `t1`–`t10` + older answers; `graphify update .`; ledger.
