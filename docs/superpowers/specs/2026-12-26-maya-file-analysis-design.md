# MAYA reads files: spreadsheets, Google Sheets, Word, PDF and scans

Date: 2026-12-26 · Branch: `maya-file-analysis` · Status: approved by the user ("Sounds right, run with it")

## Intent

People in the Marketing team keep their numbers in Excel files and in Google Sheets shared as
"Anyone with the link can view" (ROMI sheets, KPI trackers, campaign plans). They want to drop a file
into MAYA, or paste a sheet link, and get a summary and findings, then ask follow-up questions —
in English or Bangla. It must be **free for every user**: no AI service, no keys, no server cost.

Spreadsheets are what people will use most; Word/PDF summaries and reading scanned pages are wanted too.

## Goals

1. **Attach or drop** `.xlsx`, `.xls`, `.csv`, `.docx`, `.pdf`, `.png`, `.jpg`/`.jpeg`, `.webp` into MAYA's chat.
2. **Paste a Google Sheet link** (`docs.google.com/spreadsheets/d/<id>/…`): MAYA fetches the whole workbook
   (`/export?format=xlsx`) and reads it like a dropped Excel file. Also offered on Monthly Leadership Report
   ROMI links and evidence links that are Google Sheets ("📊 Analyse this sheet").
3. **Spreadsheet first reply:** per sheet (first 3 shown, chips for the rest) — rows × columns; each column's
   kind (number, date, category, text); for number columns total, average, min, max; top/bottom 5 rows by the
   main number column; a month/quarter trend when there is a date column; blanks, duplicate rows, outliers;
   3–5 plain "findings" sentences (largest share, biggest growth/drop, outliers, gaps).
4. **Spreadsheet follow-ups** (exact answers, en and bn): total / average / count / highest / lowest / top N /
   bottom N of a column; "… by <column>"; filters ("where ROMI below 0", "in Dhaka", "for AIL");
   "compare October and November" / "compare A and B"; "growth by month"; "which <thing> grew most";
   "show rows where …" (up to 10 rows, as a small table).
5. **Word / PDF:** outline (headings), the 5–7 most important sentences in their original order (extractive),
   every money amount (৳, Tk, BDT, lakh, crore), percentage and date; "what does it say about X" → the best
   matching passages. Bangla text splits on "।".
6. **Scans (option D):** a PDF page with no text layer, or an image file, is read with OCR (English + Bangla),
   first 10 pages, with a progress line ("Reading page 3 of 10…") and a Stop chip; then the same document steps.
7. Everything also answers in Bangla when MAYA is in বাংলা mode or the question is in Bangla.

## Non-goals

- No AI model, cloud API or key. No Chrome built-in AI for now (could come later as an extra).
- No editing or saving files; nothing is stored after the chat is closed or reloaded.
- No private (company-only) Google Sheets or Drive files: those need a downloaded copy.
- No `.doc`, `.ppt/.pptx`; no charts (text and small tables only).

## Anti-goals (a failure even if it works)

- A file's contents leaving the user's PC. Only the pasted Google Sheet link is fetched, from Google, which
  already holds it. MAYA fetches **no other URL** for files.
- Made-up answers: if a question can't be matched to a column or value, MAYA says what columns she sees and
  asks — she never guesses a number.
- MAYA getting slow for people who never use files: the reading tools load only on first use.

## Constraints

- Plain browser JavaScript, same style as the other plug-ins (an IIFE file). No build step.
- Libraries are served from the MMS site itself (works if a public code host is blocked), under `maya/vendor/`
  (the `maya/` folder is already published by `.vercelignore`), loaded on first use:
  SheetJS CE 0.20.3 from cdn.sheetjs.com (npm `xlsx` 0.18.5 has known CVEs), pdf.js (pdfjs-dist, ES module),
  mammoth (browser build), tesseract.js + core (WASM) + `eng` and `ben` language data. All Apache-2.0 or BSD.
- Limits: 20 MB per file; spreadsheets read up to 50,000 rows per sheet (SheetJS `sheetRows`), MAYA says when
  cut; documents up to 200,000 characters; OCR first 10 pages.
- maya.js stays CRLF; v2.0/ mirrors the published files (copy).

## Approaches considered

1. **Rule-based in the browser (chosen)** — free, private, same answer on every PC; exact for spreadsheets,
   "highlighted notes" quality for documents.
2. Chrome built-in AI summariser — nicer English summaries, only on strong PCs, weak Bangla; maybe later.
3. In-browser LLM (WebLLM) — 1–2 GB download, slow on office laptops. Rejected.
4. Free cloud AI tiers — data leaves the company, daily limits, needs a key. Rejected.
5. Google Sheets: `export?format=xlsx` (chosen; all tabs, verified from the browser on 2026-12-26 with a public
   sample sheet: HTTP 200, xlsx) over `gviz/tq?tqx=out:csv` (one tab per call; kept as fallback).

## Design decisions

- **New file `maya/files.js`** (window.MAYAFILES): reading (file → model), sheet analysis, document analysis,
  OCR, question answering. maya.js only wires it in: 📎 button + drag-drop on the panel, Google Sheet link
  detection, `S.file` (the file in focus) so follow-ups go to the file first, chips, Bangla strings.
- **Model:** `{ kind: 'sheet', name, sheets: [{ name, cols: [{ name, type, values }], rows, cut }] }` or
  `{ kind: 'doc', name, text, headings, pages, ocr }`.
- **Header detection:** skip title rows; the header is the first row where ≥ 50 % of cells are non-empty text
  and the next rows hold data. Merged/blank headers become "Column C".
- **Column type:** ≥ 80 % of non-blank cells numeric → number (strips ৳, Tk, commas, %; Bangla digits ০–৯);
  dates (Excel serial dates, ISO, "Nov 2026", "Nov-26") → date; ≤ 30 distinct values or ≤ 20 % distinct →
  category; else text.
- **Question matching:** column names matched fuzzily (word overlap, prefix, edit distance ≤ 2); category values
  matched against the question to form filters; numbers + "below/above/over/under/less/more than/=" form
  numeric filters; month names / "Q1" match date columns.
- **Follow-up routing:** while a file is in focus and the question names one of its columns or values (or says
  "this file/sheet/document"), the file answers first; otherwise MAYA's usual answers run. "close file" /
  a new file replaces focus.
- **Documents:** sentence score = sum of word frequencies (stop-words removed, en + bn) ÷ length, + bonus for
  the first sentences, for sentences with numbers, and for words in headings. Headings: docx from mammoth's
  h1–h3; PDF from text items noticeably larger than the page's body size, or short lines in Title Case.
- **OCR:** pdf.js renders the page at 2× to a canvas → tesseract (`eng+ben`); images go straight in.
- Numbers shown en-IN with lakh/crore when ≥ 1 lakh (the existing `money` style); percentages to 1 decimal.

## Calls made after the builder check (implementer's calls, marked as such)

- **Bangla questions:** the file matcher gets both the original text and MAYA's English translation, and
  matches column names/values against both (Bangla headers and values like "ঢাকা" must match as typed).
- **Routing:** inside `respond()`, after an active flow (`S.flow`) and yes/no handling, and *before* learned
  answers, glossary and the kb* answers — but only when a file is in focus *and* the question names one of its
  columns or values, says "this file/sheet/document/it", or is a plain analysis verb ("summary", "findings",
  "top 5", "total"). Otherwise the file stays quiet and MAYA answers as usual.
- **Google Drive-hosted files** (`drive.google.com/file/d/…`, an uploaded .xlsx/.pdf rather than a native
  Sheet): Google does not allow a browser to fetch these, so MAYA says so and asks for the file to be
  downloaded and dropped in. Native Sheet links only.
- **"📊 Analyse" on Sheet links in the MMS:** maya.js adds a small 📊 button after any
  `docs.google.com/spreadsheets` link on the page (MLR ROMI links, evidence links), using a debounced
  MutationObserver — no edits to mlr.js or evidence.js.
- **Multi-sheet workbooks:** `S.file.sheet` points at the sheet last shown; a follow-up whose column exists
  only on another sheet switches to it; answers always name the sheet. A "📄 <sheet>" chip switches sheets.
- **Vendor files are committed** under `maya/vendor/` (and copied to `v2.0/maya/vendor/`, which mirrors the
  site). tesseract core is the `.wasm.js` build (WASM embedded), language data as `.traineddata.gz`; Vercel
  serves `.mjs`/`.js`/`.gz` without extra headers; `maya/` is already published.
- **Closing the panel keeps the file;** a reload, "close file", or a new file clears it.
- **Testing kit:** the mock MMS copy in the session scratchpad (`meettest/`, launch config "meet-test",
  http://localhost:8769 — workers, ES modules and WASM need http), with `checks.js` holding the browser checks.

## What's left to the builder

Exact stop-word lists, scoring weights, finding thresholds (e.g. outlier = beyond 3× IQR), wording of
replies, chip labels, and the layout of small result tables — following MAYA's existing style.

## Testing

Browser checks in the existing mock test kit (`checks.js`), with fixtures generated locally: an xlsx with a
title row, merged header, dates, categories, Bangla text and a negative ROMI; a csv; a docx with headings and
money/percent/date mentions; a text PDF; an image-only PDF and a PNG with English + Bangla text for OCR; a
Google Sheet link (the public sample sheet) and a non-public link. Red first, then green; full MAYA regression
(53 checks) stays green.
