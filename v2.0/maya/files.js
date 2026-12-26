/* =====================================================================
   MAYA reads files — spreadsheets (xlsx, xls, csv), public Google Sheets,
   Word (docx), PDF and scans/images (OCR). Everything runs in this browser:
   a file's contents never leave the PC. Rule-based: no AI model, no key.
   Reading tools live in maya/vendor/ and load on first use only.
   window.MAYAFILES = { ACCEPT, read, summary, answer, mentions,
                        sheetIdOf, readSheetUrl, cancel }
   ===================================================================== */
(function () {
  'use strict';
  const SRC = document.currentScript && document.currentScript.src;
  const VENDOR = (SRC ? SRC.replace(/[^/]*$/, '') : 'maya/') + 'vendor/';
  const MAX_BYTES = 20 * 1024 * 1024, MAX_ROWS = 50000, MAX_CHARS = 200000;
  const ACCEPT = '.xlsx,.xls,.csv,.docx,.pdf,.png,.jpg,.jpeg,.webp';
  const SHEET_EXT = /\.(xlsx|xls|csv)$/i;

  /* ---------- small helpers ---------- */
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const T = (lang, en, bn) => (lang === 'bn' ? bn : en);
  const BN_DIG = '০১২৩৪৫৬৭৮৯';
  const enDigits = s => String(s).replace(/[০-৯]/g, d => BN_DIG.indexOf(d));
  const MON = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  const MON_L = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const fail = (code, msg) => { const e = new Error(msg || code); e.code = code; return e; };
  /* en-IN grouping, with lakh / crore for big amounts */
  function fmt(n, lang) {
    if (n == null || isNaN(n)) return '—';
    const r = Math.abs(n) >= 100 ? Math.round(n) : Math.round(n * 100) / 100;
    let s = r.toLocaleString('en-IN');
    const a = Math.abs(r);
    if (a >= 1e7) s += ' (' + (r / 1e7).toFixed(2) + T(lang, ' crore', ' কোটি') + ')';
    else if (a >= 1e5) s += ' (' + (r / 1e5).toFixed(2) + T(lang, ' lakh', ' লাখ') + ')';
    return s;
  }
  const pct1 = n => (Math.round(n * 10) / 10).toLocaleString('en-IN') + '%';
  const loaded = {};
  function loadScript(file) {
    if (!loaded[file]) loaded[file] = new Promise((res, rej) => {
      const s = document.createElement('script'); s.src = VENDOR + file; s.async = true;
      s.onload = () => res(); s.onerror = () => { delete loaded[file]; rej(fail('load', 'Could not load ' + file)); };
      document.head.appendChild(s);
    });
    return loaded[file];
  }
  const readBuf = f => (f.arrayBuffer ? f.arrayBuffer() : new Response(f).arrayBuffer());

  /* ---------- value parsing ---------- */
  /* a number written as text: ৳1,20,000 · Tk 5,000 · 12.5% · (300) · ১২৩ */
  function parseNum(v) {
    if (typeof v === 'number') return isFinite(v) ? { n: v } : null;
    if (typeof v !== 'string') return null;
    let s = enDigits(v).trim();
    if (!s) return null;
    let neg = false, pc = false, money = false;
    if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
    if (/৳|\btk\.?|\bbdt\b|taka|টাকা/i.test(s)) money = true;
    s = s.replace(/৳|\btk\.?|\bbdt\b|taka|টাকা/gi, '').replace(/\s*(?:\/-|=\/-|\/=|\/)\s*$/, '').trim();
    let mult = 1;
    const mw = /\s*(lakhs?|lacs?|crores?|cr|thousand|k|লাখ|কোটি|হাজার)\.?$/i.exec(s);
    if (mw && mw.index > 0) { const w = mw[1].toLowerCase(); mult = /^(lakh|lac|লাখ)/.test(w) ? 1e5 : /^(crore|cr|কোটি)/.test(w) ? 1e7 : 1e3; s = s.slice(0, mw.index); money = money || mult >= 1e5; }
    s = s.replace(/[,\s]/g, '');
    if (/%$/.test(s)) { pc = true; s = s.slice(0, -1); }
    if (!/^[-+]?\d+(\.\d+)?$/.test(s) && !/^[-+]?\.\d+$/.test(s)) return null;
    const n = Number(s) * (neg ? -1 : 1) * mult;
    return isFinite(n) ? { n, pc, money } : null;
  }
  /* a date written as text: 2026-11-01 · Nov 2026 · Nov-26 · 1 Nov 2026 */
  function parseDate(v) {
    if (v instanceof Date) return isNaN(v) ? null : v;
    if (typeof v !== 'string') return null;
    const s = bnMonths(enDigits(v).trim().toLowerCase());
    let m;
    if ((m = /^(\d{4})-(\d{1,2})(?:-(\d{1,2}))?$/.exec(s))) return new Date(+m[1], +m[2] - 1, m[3] ? +m[3] : 1);
    if ((m = /^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4}|\d{2})$/.exec(s)) && +m[2] >= 1 && +m[2] <= 12 && +m[1] >= 1 && +m[1] <= 31) return new Date(yr(m[3]), +m[2] - 1, +m[1]);   /* day/month/year, as written in Bangladesh */
    if ((m = /^(\d{1,2})[\s\-/]+([a-z]{3})[a-z]*[\s\-/,']+(\d{2,4})$/.exec(s)) && MON.indexOf(m[2]) !== -1) return new Date(yr(m[3]), MON.indexOf(m[2]), +m[1]);
    if ((m = /^([a-z]{3})[a-z]*[\s\-/,']+(\d{2,4})$/.exec(s)) && MON.indexOf(m[1]) !== -1) return new Date(yr(m[2]), MON.indexOf(m[1]), 1);
    return null;
  }
  /* "১৫ নভেম্বর ২০২৬" → "15 nov 2026" (digits are already English here) */
  const BN_MON = [['জানুয়ারি', 'jan'], ['জানুয়ারী', 'jan'], ['ফেব্রুয়ারি', 'feb'], ['ফেব্রুয়ারী', 'feb'], ['মার্চ', 'mar'], ['এপ্রিল', 'apr'], ['জুলাই', 'jul'], ['জুন', 'jun'], ['আগস্ট', 'aug'], ['আগষ্ট', 'aug'], ['সেপ্টেম্বর', 'sep'], ['অক্টোবর', 'oct'], ['নভেম্বর', 'nov'], ['ডিসেম্বর', 'dec'], ['মে', 'may']];
  const bnMonths = s => (/[\u0980-\u09FF]/.test(s) ? BN_MON.reduce((a, [b, e]) => a.split(b).join(e), s) : s);
  const yr = y => (y.length === 2 ? 2000 + +y : +y);
  const monthKey = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
  const monthLabel = k => MON_L[+k.slice(5, 7) - 1] + ' ' + k.slice(0, 4);
  function fmtDate(d, monthly) { return monthly ? MON_L[d.getMonth()] + ' ' + d.getFullYear() : d.getDate() + ' ' + MON_L[d.getMonth()] + ' ' + d.getFullYear(); }
  const colLetter = i => { let s = ''; i++; while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };
  const blank = v => v == null || (typeof v === 'string' && !v.trim());

  /* ---------- spreadsheets ---------- */
  /* the header is the first row (of the first 15) that is mostly filled with text and has data under it */
  function findHeader(aoa, width) {
    for (let i = 0; i < Math.min(15, aoa.length - 1); i++) {
      const row = aoa[i] || [], filled = row.filter(v => !blank(v));
      if (filled.length < Math.max(2, Math.ceil(width * 0.5))) continue;
      const texty = filled.filter(v => typeof v === 'string' && !parseNum(v) && !parseDate(v)).length;
      /* a row of months or years across the top (Jan-26 | Feb-26 … or 2025 | 2026) is a header too */
      const periods = filled.filter(v => v instanceof Date || (typeof v === 'number' && Number.isInteger(v) && v >= 1900 && v <= 2100) || (typeof v === 'string' && parseDate(v))).length;
      if ((texty + (periods >= 2 && texty >= 1 ? periods : 0)) / filled.length < 0.5) continue;
      if ((aoa.slice(i + 1, i + 4).some(r => (r || []).some(v => !blank(v))))) return i;
    }
    return -1;
  }
  const TOTAL_ROW = /^(grand\s*|sub\s*-?\s*)?totals?\b|^মোট\b|^সর্বমোট\b|^সর্ব মোট\b/i;
  function headName(v) {
    if (v instanceof Date) return fmtDate(v, v.getDate() === 1);
    return String(v).trim().replace(/\s+/g, ' ');
  }
  function buildSheet(name, aoa, pctCols) {
    aoa = aoa.filter(r => r && r.some(v => !blank(v)) || false);
    const cut = aoa.length > MAX_ROWS + 1;
    if (cut) aoa = aoa.slice(0, MAX_ROWS + 1);
    const width = aoa.slice(0, 30).reduce((m, r) => Math.max(m, r.length), 0);
    const h = findHeader(aoa, width);
    const head = h >= 0 ? aoa[h] : [];
    /* "Total" / "Grand Total" / "মোট" rows repeat the data: leave them out (and say so) */
    let totals = 0;
    const data = aoa.slice(h + 1).filter(r => {
      const firstText = r.filter(v => typeof v === 'string' && v.trim()).slice(0, 2);
      if (firstText.some(v => TOTAL_ROW.test(v.trim()))) { totals++; return false; }
      return true;
    });
    const used = {};
    const cols = [];
    for (let c = 0; c < width; c++) {
      let nm = blank(head[c]) ? 'Column ' + colLetter(c) : headName(head[c]);
      if (used[nm.toLowerCase()]) nm += ' (' + colLetter(c) + ')';
      used[nm.toLowerCase()] = 1;
      const raw = data.map(r => (r[c] === undefined ? null : r[c]));
      const nonBlank = raw.filter(v => !blank(v));
      if (!nonBlank.length && blank(head[c])) continue;
      const nums = nonBlank.map(parseNum), dates = nonBlank.map(parseDate);
      const nNum = nums.filter(Boolean).length, nDate = dates.filter(Boolean).length;
      let type, values, pc = false, money = false;
      if (nonBlank.length && nDate / nonBlank.length >= 0.8 && nDate >= nNum) {
        type = 'date'; values = raw.map(v => (blank(v) ? null : parseDate(v)));
      } else if (nonBlank.length && nNum / nonBlank.length >= 0.8) {
        type = 'number';
        const pcFmt = !!(pctCols && pctCols.has(c));   /* Excel cells formatted as % hold 0.125 for 12.5% */
        if (pcFmt) pc = true;
        values = raw.map(v => { const p = blank(v) ? null : parseNum(v); if (p && p.pc) pc = true; if (p && p.money) money = true; return p ? (pcFmt && typeof v === 'number' ? p.n * 100 : p.n) : null; });
        if (/%|percent|romi|rate|share|margin|growth/i.test(nm)) pc = pc || /%|percent/i.test(nm);
        if (/revenue|sales|spend|cost|budget|amount|price|value|profit|income|expense|bdt|tk|taka|টাকা|খরচ|বিক্রি|আয়/i.test(nm)) money = true;
      } else {
        values = raw.map(v => (blank(v) ? null : v instanceof Date ? fmtDate(v) : String(v).trim()));
        const distinct = new Set(values.filter(v => v != null).map(v => v.toLowerCase())).size;
        const filled = values.filter(v => v != null).length;
        type = (distinct <= 30 || distinct <= filled * 0.2) && (distinct < filled * 0.8 || distinct <= 3) ? 'category' : 'text';
      }
      cols.push({ name: nm, type, values, pc, money, blanks: raw.length - nonBlank.length });
    }
    const keys = data.map(r => JSON.stringify(r.slice(0, width)));
    const seen = new Set(); let dups = 0;
    keys.forEach(k => { if (seen.has(k)) dups++; else seen.add(k); });
    const dateCol = cols.find(c => c.type === 'date');
    if (dateCol) dateCol.monthly = dateCol.values.every(d => !d || d.getDate() === 1);
    const title = aoa.slice(0, Math.max(h, 0)).reduce((a, row) => a.concat(row), []).filter(v => typeof v === 'string' && v.trim()).join(' ').slice(0, 300);   /* rows above the header: a title, units */
    return { name, cols, nRows: data.length, cut, dups, totals, title };
  }
  async function readSheet(buf, name) {
    await loadScript('xlsx.full.min.js');
    const u8 = new Uint8Array(buf);
    const isZip = u8[0] === 0x50 && u8[1] === 0x4b, isOle = u8[0] === 0xd0 && u8[1] === 0xcf && u8[2] === 0x11 && u8[3] === 0xe0;
    let wb;
    try {
      if (/\.csv$/i.test(name)) {
        const text = new TextDecoder('utf-8').decode(u8).replace(/^\ufeff/, '');
        if (/[\u0000-\u0008\u000e-\u001f]/.test(text.slice(0, 2000))) throw fail('corrupt');
        wb = XLSX.read(text, { type: 'string', raw: true, sheetRows: MAX_ROWS + 2 });   /* raw: our own parser reads dd/mm/yyyy */
      } else {
        if (/\.xlsx$/i.test(name) && !isZip) throw fail('corrupt');
        if (/\.xls$/i.test(name) && !isOle && !isZip && !/^\s*</.test(new TextDecoder().decode(u8.slice(0, 64)))) throw fail('corrupt');
        wb = XLSX.read(u8, { type: 'array', cellDates: true, cellNF: true, sheetRows: MAX_ROWS + 2 });
      }
    } catch (e) { throw e.code ? e : fail('corrupt', e.message); }
    const sheets = wb.SheetNames.map(n => {
      const ws = wb.Sheets[n];
      const aoa = ws ? XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null, blankrows: false }) : [];
      const pct = new Set();
      if (ws && ws['!ref']) {
        const c0 = XLSX.utils.decode_range(ws['!ref']).s.c;
        Object.keys(ws).forEach(k => { if (k[0] === '!') return; const cell = ws[k]; if (cell && cell.t === 'n' && cell.z && /%/.test(cell.z)) pct.add(XLSX.utils.decode_cell(k).c - c0); });
      }
      return buildSheet(n, aoa, pct);
    }).filter(s => s.cols.length);
    if (!sheets.length) throw fail('empty');
    return { kind: 'sheet', name, sheets };
  }

  /* ---------- statistics ---------- */
  const nums = col => col.values.filter(v => typeof v === 'number');
  const sum = a => a.reduce((x, y) => x + y, 0);
  function quart(a) { const s = a.slice().sort((x, y) => x - y); const q = p => { const i = (s.length - 1) * p, lo = Math.floor(i); return s[lo] + (s[Math.ceil(i)] - s[lo]) * (i - lo); }; return [q(0.25), q(0.75)]; }
  /* the number column people most likely care about */
  function mainCol(sh) {
    const n = sh.cols.filter(c => c.type === 'number' && !/^(sl|s\.?l\.?|serial|no\.?|id|#|year|code)$/i.test(c.name));
    return n.find(c => c.money && /revenue|sales|income|বিক্রি|আয়/i.test(c.name)) || n.find(c => c.money) || n.find(c => !c.pc) || n[0] || null;
  }
  const catCols = sh => sh.cols.filter(c => c.type === 'category');
  const dateColOf = sh => sh.cols.find(c => c.type === 'date') || null;
  function rowLabel(sh, i) {
    const d = dateColOf(sh), parts = [];
    if (d && d.values[i]) parts.push(fmtDate(d.values[i], d.monthly));
    catCols(sh).slice(0, 2).forEach(c => { if (c.values[i] != null) parts.push(c.values[i]); });
    if (!parts.length) { const t = sh.cols.find(c => c.type === 'text'); if (t && t.values[i] != null) parts.push(t.values[i]); }
    return parts.join(' · ') || ('row ' + (i + 1));
  }
  function showVal(col, v, lang) { return col.pc ? pct1(v) : fmt(v, lang); }
  function groupSum(sh, valCol, keyFn) {
    const g = {};
    valCol.values.forEach((v, i) => { if (typeof v !== 'number') return; const k = keyFn(i); if (k == null) return; g[k] = (g[k] || 0) + v; });
    return g;
  }
  function byMonth(sh, valCol, rowsOk) {
    const d = dateColOf(sh); if (!d) return null;
    const g = {}; valCol.values.forEach((v, i) => { if (typeof v !== 'number' || !d.values[i] || (rowsOk && !rowsOk(i))) return; const k = monthKey(d.values[i]); g[k] = (g[k] || 0) + v; });
    const ks = Object.keys(g).sort();
    return ks.length >= 2 ? ks.map(k => [k, g[k]]) : null;
  }
  /* 3–5 plain findings */
  function findings(sh, lang) {
    const out = [], main = mainCol(sh), cats = catCols(sh), d = dateColOf(sh);
    sh.cols.filter(c => c.type === 'number').forEach(c => {
      const neg = c.values.map((v, i) => [v, i]).filter(x => typeof x[0] === 'number' && x[0] < 0);
      if (neg.length && neg.length <= sh.nRows * 0.5) out.push(T(lang, `⚠️ <b>${esc(c.name)}</b> is negative in ${neg.length} row${neg.length > 1 ? 's' : ''}: `, `⚠️ <b>${esc(c.name)}</b> ${neg.length}টি সারিতে ঋণাত্মক: `) + neg.slice(0, 3).map(x => esc(rowLabel(sh, x[1])) + ' (' + esc(showVal(c, x[0], lang)) + ')').join(', '));
    });
    if (main && cats.length) {
      const c = cats[0], g = groupSum(sh, main, i => c.values[i]), tot = sum(Object.values(g));
      const top = Object.entries(g).sort((a, b) => b[1] - a[1])[0];
      if (top && tot > 0 && Object.keys(g).length > 1) out.push(T(lang, `🥇 <b>${esc(top[0])}</b> brings the most ${esc(main.name)}: ${pct1(top[1] / tot * 100)} of the total.`, `🥇 সবচেয়ে বেশি ${esc(main.name)} <b>${esc(top[0])}</b>-এর: মোটের ${pct1(top[1] / tot * 100)}।`));
      if (d) {
        let best = null;
        Object.keys(g).forEach(k => {
          const m = byMonth(sh, main, i => c.values[i] === k); if (!m || !m[0][1]) return;
          const ch = (m[m.length - 1][1] - m[0][1]) / Math.abs(m[0][1]) * 100;
          if (!best || ch > best.ch) best = { k, ch, from: m[0][0], to: m[m.length - 1][0] };
        });
        if (best) out.push(T(lang, `📈 <b>${esc(best.k)}</b> grew most: ${best.ch >= 0 ? '+' : ''}${pct1(best.ch)} in ${esc(main.name)} from ${monthLabel(best.from)} to ${monthLabel(best.to)}.`, `📈 সবচেয়ে বেশি বেড়েছে <b>${esc(best.k)}</b>: ${monthLabel(best.from)} থেকে ${monthLabel(best.to)} ${esc(main.name)} ${best.ch >= 0 ? '+' : ''}${pct1(best.ch)}।`));
      }
    }
    if (main) {
      const a = nums(main);
      if (a.length >= 8) {
        const [q1, q3] = quart(a), iqr = q3 - q1, hi = q3 + 3 * iqr, lo = q1 - 3 * iqr;
        const odd = main.values.map((v, i) => [v, i]).filter(x => typeof x[0] === 'number' && iqr > 0 && (x[0] > hi || x[0] < lo));
        if (odd.length) out.push(T(lang, `🔎 Unusual ${esc(main.name)}: `, `🔎 অস্বাভাবিক ${esc(main.name)}: `) + odd.slice(0, 3).map(x => esc(rowLabel(sh, x[1])) + ' (' + esc(fmt(x[0], lang)) + ')').join(', '));
      }
    }
    const bl = sh.cols.filter(c => c.blanks > 0 && c.blanks < sh.nRows);
    if (bl.length) out.push(T(lang, '🕳 Blank cells: ', '🕳 ফাঁকা ঘর: ') + bl.slice(0, 4).map(c => esc(c.name) + ' ' + c.blanks).join(', '));
    if (sh.dups) out.push(T(lang, `♊ ${sh.dups} duplicate row${sh.dups > 1 ? 's' : ''}.`, `♊ ${sh.dups}টি সারি হুবহু একই।`));
    return out.slice(0, 5);
  }
  const TYPE_BN = { number: 'সংখ্যা', date: 'তারিখ', category: 'ধরন', text: 'লেখা' };
  function sheetSummary(model, idx, lang) {
    const sh = model.sheets[idx], main = mainCol(sh), d = dateColOf(sh);
    let h = `<p>📊 <b>${esc(model.name)}</b>${model.sheets.length > 1 ? ' · ' + T(lang, 'sheet', 'শিট') + ' “' + esc(sh.name) + '”' : ''}</p>`;
    h += `<p>${T(lang, `<b>${sh.nRows.toLocaleString('en-IN')}</b> rows × <b>${sh.cols.length}</b> columns`, `সারাংশ: <b>${sh.nRows.toLocaleString('en-IN')}</b>টি সারি × <b>${sh.cols.length}</b>টি কলাম`)}${sh.cut ? T(lang, ' — only the first 50,000 rows were read', ' — শুধু প্রথম ৫০,০০০ সারি পড়া হয়েছে') : ''}.</p>`;
    if (sh.totals) h += `<p class="m-muted">${T(lang, `Left out ${sh.totals} total row${sh.totals > 1 ? 's' : ''} (“Total”, “Grand Total”) so nothing is counted twice.`, `${sh.totals}টি মোট-সারি (“Total”) বাদ দিয়েছি, যাতে কিছু দুবার না গোনা হয়।`)}</p>`;
    h += `<p class="m-muted">${T(lang, 'Columns', 'কলাম')}: ${sh.cols.map(c => esc(c.name) + ' <i>(' + (lang === 'bn' ? TYPE_BN[c.type] : c.type) + ')</i>').join(', ')}</p>`;
    const numCols = sh.cols.filter(c => c.type === 'number').slice(0, 6);
    if (numCols.length) h += '<ul>' + numCols.map(c => {
      const a = nums(c); if (!a.length) return '';
      const parts = c.pc ? [] : [T(lang, 'total ', 'মোট ') + esc(fmt(sum(a), lang))];
      parts.push(T(lang, 'average ', 'গড় ') + esc(showVal(c, sum(a) / a.length, lang)), 'min ' + esc(showVal(c, Math.min.apply(null, a), lang)), 'max ' + esc(showVal(c, Math.max.apply(null, a), lang)));
      return `<li><b>${esc(c.name)}</b> — ${parts.join(' · ')}</li>`;
    }).join('') + '</ul>';
    /* the most common values of the first category columns */
    const cats = catCols(sh).slice(0, numCols.length ? 2 : 4);
    if (cats.length) h += '<ul>' + cats.map(c => {
      const g = {}; c.values.forEach(v => { if (v != null) g[v] = (g[v] || 0) + 1; });
      const top = Object.entries(g).sort((a, b) => b[1] - a[1]);
      return `<li><b>${esc(c.name)}</b> — ${top.slice(0, 4).map(x => esc(x[0]) + ' ' + x[1]).join(' · ')}${top.length > 4 ? ` · ${T(lang, '+' + (top.length - 4) + ' more', 'আরও ' + (top.length - 4) + 'টি')}` : ''}</li>`;
    }).join('') + '</ul>';
    if (main) {
      const idxs = main.values.map((v, i) => [v, i]).filter(x => typeof x[0] === 'number').sort((a, b) => b[0] - a[0]).slice(0, 5);
      if (idxs.length > 1) h += `<p>🏆 ${T(lang, 'Top 5 by', 'সবচেয়ে বেশি')} ${esc(main.name)}:</p><ol>` + idxs.map(x => `<li>${esc(rowLabel(sh, x[1]))} — ${esc(showVal(main, x[0], lang))}</li>`).join('') + '</ol>';
      const m = d && byMonth(sh, main);
      if (m) {
        const last = m[m.length - 1], prev = m[m.length - 2];
        const ch = prev[1] ? (last[1] - prev[1]) / Math.abs(prev[1]) * 100 : null;
        h += `<p>📅 ${esc(main.name)} ${T(lang, 'by month', 'মাস অনুযায়ী')}: ` + m.map(x => monthLabel(x[0]) + ' ' + esc(fmt(x[1], lang))).join(' → ') + (ch != null ? ` <b>(${ch >= 0 ? '+' : ''}${pct1(ch)} ${T(lang, 'last month', 'শেষ মাসে')})</b>` : '') + '</p>';
      }
    }
    const f = findings(sh, lang);
    if (f.length) h += `<p><b>${T(lang, 'Findings', 'যা চোখে পড়ল')}</b></p><ul>` + f.map(x => '<li>' + x + '</li>').join('') + '</ul>';
    return h;
  }
  function summary(model, lang, idx) {
    lang = lang === 'bn' ? 'bn' : 'en';
    if (model.kind !== 'sheet') return docSummary(model, lang);
    idx = idx == null ? Math.max(0, model.sheets.findIndex(s => s.nRows > 0)) : idx;
    const sh = model.sheets[idx], main = mainCol(sh);
    const chips = [];
    if (main) chips.push({ label: T(lang, '🏆 Top 10', '🏆 সেরা ১০'), q: 'top 10 ' + main.name });
    if (main && dateColOf(sh)) chips.push({ label: T(lang, '📈 Growth by month', '📈 মাসভিত্তিক বৃদ্ধি'), q: 'growth by month' });
    if (main && catCols(sh).length) chips.push({ label: T(lang, '📊 ', '📊 ') + main.name + T(lang, ' by ', ' — ') + catCols(sh)[0].name, q: 'total ' + main.name + ' by ' + catCols(sh)[0].name });
    model.sheets.forEach((s, i) => { if (i !== idx) chips.push({ label: '📄 ' + s.name, q: 'sheet ' + s.name }); });
    chips.push({ label: T(lang, '❓ What can I ask?', '❓ কী জিজ্ঞেস করা যায়?'), q: 'what can i ask about this file' });
    return { html: sheetSummary(model, idx, lang), chips, sheet: idx };
  }

  /* ---------- questions about a spreadsheet ---------- */
  const BN_WORDS = [[/মোট|সর্বমোট/g, ' total '], [/গড়|গড়/g, ' average '], [/সর্বোচ্চ|সবচেয়ে বেশি|সবচেয়ে বেশি/g, ' highest '], [/সর্বনিম্ন|সবচেয়ে কম|সবচেয়ে কম/g, ' lowest '],
    [/তুলনা/g, ' compare '], [/বৃদ্ধি|প্রবৃদ্ধি/g, ' growth '], [/অনুযায়ী|অনুযায়ী|ভিত্তিক/g, ' by '], [/কতগুলো|কয়টি|কয়টি|সংখ্যা/g, ' count '], [/সারাংশ/g, ' summary '], [/কম|নিচে/g, ' below '], [/বেশি|বেশি|উপরে/g, ' above ']];
  const MONTH_RE = /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b(?:\s+(\d{4}))?/g;
  const AGG = /\b(total|sum|average|avg|mean|count|how many|highest|lowest|max(?:imum)?|min(?:imum)?|top|bottom|largest|smallest|biggest|best|worst|compare|growth|grew|trend|rows? where|show rows|list rows|which rows|summary|summari[sz]e|overview|findings|by month)\b/;
  const hasBnScript = s => /[\u0980-\u09ff]/.test(String(s || ''));
  function qnorm(t, orig) {
    let o = enDigits(String(orig || '')).toLowerCase();
    BN_WORDS.forEach(([re, w]) => { o = o.replace(re, w); });
    /* English questions are read once; a Bangla one keeps its own words (to match Bangla cells) plus MAYA's translation */
    const both = hasBnScript(orig) ? o + ' ' + enDigits(String(t || '')).toLowerCase() : enDigits(String(t || orig || '')).toLowerCase();
    return (' ' + both + ' ').replace(/[^a-z0-9\u0980-\u09ff%.\-<>=]+/g, ' ').replace(/\s+/g, ' ');
  }
  const cnorm = s => ' ' + String(s).toLowerCase().replace(/[^a-z0-9\u0980-\u09ff]+/g, ' ').trim() + ' ';
  function lev(a, b) {
    if (Math.abs(a.length - b.length) > 2) return 9;
    const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
    for (let j = 1; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    return d[a.length][b.length];
  }
  /* where (character index) a column name appears in the question, or -1 */
  function colPos(q, col) {
    const n = cnorm(col.name), words = n.trim().split(' ').filter(w => w.length >= 2);
    if (!words.length) return -1;
    let i = q.indexOf(n); if (i !== -1) return i;
    const qw = q.trim().split(' ');
    const hit = w => qw.findIndex(x => x === w || (w.length >= 4 && x.length >= 4 && (x.indexOf(w) === 0 || w.indexOf(x) === 0)) || (w.length >= 5 && lev(x, w) <= 2));
    const main = words.filter(w => !/^(of|the|and|in|no|%|total)$/.test(w));
    if (!main.length) return -1;
    const pos = main.map(hit);
    if (pos.every(p => p !== -1)) return q.indexOf(' ' + qw[pos[0]] + ' ');
    return -1;
  }
  function valueHits(q, sh) {
    const out = [];
    sh.cols.filter(c => c.type === 'category').forEach(c => {
      const seen = {};
      c.values.forEach(v => {
        if (v == null) return; const k = v.toLowerCase(); if (seen[k]) return; seen[k] = 1;
        if (k.length < 2 || /^\d+$/.test(k)) return;
        const kn = cnorm(k), i = /[\u0980-\u09ff]/.test(k) ? q.indexOf(k) : q.indexOf(kn);
        if (i !== -1) out.push({ col: c, val: v, pos: i });
      });
    });
    return out.sort((a, b) => a.pos - b.pos);
  }
  function monthHits(q) {
    const out = []; let m; MONTH_RE.lastIndex = 0;
    while ((m = MONTH_RE.exec(q))) {
      const h = { mi: MON.indexOf(m[1].slice(0, 3)), y: m[2] ? +m[2] : null, pos: m.index };
      if (!out.some(x => x.mi === h.mi && x.y === h.y)) out.push(h);
    }
    return out;
  }
  const KNOWN = new Set(('total totals sum average avg mean count counts how many much highest lowest max maximum min minimum top bottom largest smallest biggest best worst ' +
    'compare comparison vs versus growth grew grown grow trend trends increase increased increases decrease decreased decline declined fell rose drop dropped most least fastest slowest ' +
    'rows row records record entries where show list which what whats is are was were the a an of in on at for by per each and or with from to than below under less lower smaller above over ' +
    'more greater higher equal equals equal value values me give tell find get see sheet tab file this that these those data column columns month months monthly wise quarter quarterly year years yearly ' +
    'summary summarize summarise overview findings number numbers amount please did do does has have it its there their between all any only just same q1 q2 q3 q4 lakh crore percent ' +
    'can i ask about whole overall so far up till until since date dates day').split(' '));
  function wordKnown(w, sh) {
    if (KNOWN.has(w) || /^\d/.test(w) || /^q[1-4]$/.test(w) || MON.indexOf(w.slice(0, 3)) !== -1 && /^(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*$/.test(w)) return true;
    const near = x => x === w || (w.length >= 4 && x.length >= 4 && (x.indexOf(w) === 0 || w.indexOf(x) === 0)) || (w.length >= 5 && lev(x, w) <= 2);
    if (sh.cols.some(c => cnorm(c.name).trim().split(' ').some(near))) return true;
    return sh.cols.some(c => c.type === 'category' && c.values.some(v => v != null && cnorm(v).trim().split(' ').some(x => x === w)));
  }
  function leftovers(q, orig, sh) {
    if (hasBnScript(orig)) return [];   /* Bangla: no word-by-word check */
    return [...new Set(q.trim().split(' ').map(w => w.replace(/[^a-z0-9]/g, '')).filter(w => w.length >= 2 && !wordKnown(w, sh)))];
  }
  function sheetFor(model, idx, q, orig) {
    const named = model.sheets.findIndex(s => q.indexOf(cnorm(s.name)) !== -1 && /\bsheet|tab|শিট/.test(q));
    if (named !== -1) return { idx: named, switchOnly: true };
    const score = i => { const sh = model.sheets[i]; return sh.cols.filter(c => colPos(q, c) !== -1).length * 2 + valueHits(q, sh).length; };
    if (score(idx) > 0) return { idx };
    let best = -1, bs = 0; model.sheets.forEach((s, i) => { const v = score(i); if (v > bs) { bs = v; best = i; } });
    return { idx: best !== -1 ? best : idx };
  }
  /* is this question about the file in focus? */
  /* is this question about the file in focus? { sheet, sure }: sure = clearly the file's; otherwise MAYA's own answers go first */
  function mentions(model, idx, t, orig) {
    const q = qnorm(t, orig);
    if (/\b(where is|where are|open|go to|take me|navigate|how do i|how to)\b/.test(q) && !/\b(file|sheet|document|tab|ফাইল|শিট)\b/.test(q)) return null;
    if (/\b(this|the) (file|sheet|document|tab|pdf|excel|spreadsheet)\b|ফাইল|শিট|\bwhat can i ask\b/.test(q)) return { sheet: idx, sure: true };
    if (model.kind !== 'sheet') { const d = docMentions(model, q); return d ? { sheet: idx, sure: d === 'sure' } : null; }
    const s = sheetFor(model, idx, q, orig), sh = model.sheets[s.idx];
    if (s.switchOnly) return { sheet: s.idx, sure: true };
    if (sh.cols.some(c => colPos(q, c) !== -1) || valueHits(q, sh).length || AGG.test(q)) return { sheet: s.idx, sure: !leftovers(q, orig, sh).length };
    return null;
  }
  function filterRows(sh, filters) {
    const out = [];
    for (let i = 0; i < sh.nRows; i++) if (filters.every(f => f(i))) out.push(i);
    return out;
  }
  function answer(model, idx, t, orig, lang) {
    lang = lang === 'bn' ? 'bn' : 'en';
    if (model.kind !== 'sheet') return docAnswer(model, t, orig, lang);
    const q = qnorm(t, orig);
    const s = sheetFor(model, idx, q, orig);
    idx = s.idx;
    const sh = model.sheets[idx];
    if (s.switchOnly) { const r = summary(model, lang, idx); return { html: r.html, chips: r.chips, sheet: idx }; }
    const head = model.sheets.length > 1 ? `<p class="m-muted">📄 ${T(lang, 'Sheet', 'শিট')} “${esc(sh.name)}”</p>` : '';
    const done = (html, chips) => ({ html: head + html, chips: chips || [], sheet: idx });
    if (/\b(summary|summari[sz]e|overview|findings)\b/.test(q)) { const r = summary(model, lang, idx); return { html: r.html, chips: r.chips, sheet: idx }; }
    const numCols = sh.cols.filter(c => c.type === 'number');
    const left = /\bwhat can i ask\b/.test(q) ? [] : leftovers(q, orig, sh);
    if (left.length) return done(T(lang, `<p>I couldn't match “${esc(left.join(' '))}” to a column or value in this sheet, so I won't guess a number.</p>`, `<p>“${esc(left.join(' '))}” এই শিটের কোনো কলাম বা মানের সাথে মেলেনি, তাই অনুমান করে সংখ্যা বলছি না।</p>`) + `<p class="m-muted">${T(lang, 'Columns', 'কলাম')}: ${sh.cols.map(c => esc(c.name)).join(', ')}</p>`);
    if (/\bwhat can i ask\b/.test(q)) {
      const m = mainCol(sh), c = catCols(sh)[0], d = dateColOf(sh);
      const ex = [m && 'total ' + m.name, m && c && 'average ' + m.name + ' by ' + c.name, m && 'top 5 ' + m.name, m && d && 'growth by month', c && m && 'compare ' + (c.values.filter(Boolean)[0] || '') + ' and ' + (c.values.filter(v => v && v !== c.values.filter(Boolean)[0])[0] || ''), numCols[0] && 'rows where ' + numCols[numCols.length - 1].name + ' below 0'].filter(Boolean);
      return done(`<p>${T(lang, 'Ask about any column or value, for example:', 'যেকোনো কলাম বা মান নিয়ে জিজ্ঞেস করুন, যেমন:')}</p><ul>${ex.map(x => '<li>“' + esc(x) + '”</li>').join('')}</ul><p class="m-muted">${T(lang, 'Columns', 'কলাম')}: ${sh.cols.map(c => esc(c.name)).join(', ')}</p>`);
    }
    /* which columns and values the question names */
    const named = sh.cols.map(c => ({ c, p: colPos(q, c) })).filter(x => x.p !== -1).sort((a, b) => a.p - b.p);
    const byIdx = q.search(/\b(by|per|for each|each)\b/);
    let groupCol = null;
    if (byIdx !== -1) { const g = named.find(x => x.p > byIdx && x.c.type !== 'number'); if (g) groupCol = g.c; }
    const vals = valueHits(q, sh), months = monthHits(q), d = dateColOf(sh);
    const filters = [], why = [];
    /* numeric filter: "<column> below 0" */
    const nf = /(below|under|less than|lower than|smaller than|<|above|over|more than|greater than|higher than|>|equals?|=)\s*(-?\d[\d,]*(?:\.\d+)?)\s*(%|lakh|crore)?/.exec(q);
    let nfCol = null;
    if (nf) {
      const before = named.filter(x => x.c.type === 'number' && x.p < nf.index);
      nfCol = (before[before.length - 1] || named.find(x => x.c.type === 'number') || {}).c || mainCol(sh);
      let v = Number(nf[2].replace(/,/g, '')); if (nf[3] === 'lakh') v *= 1e5; if (nf[3] === 'crore') v *= 1e7;
      const op = /below|under|less|lower|smaller|</.test(nf[1]) ? -1 : /above|over|more|greater|higher|>/.test(nf[1]) ? 1 : 0;
      const col = nfCol;
      filters.push(i => typeof col.values[i] === 'number' && (op < 0 ? col.values[i] < v : op > 0 ? col.values[i] > v : col.values[i] === v));
      why.push(esc(col.name) + ' ' + esc(nf[1]) + ' ' + esc(nf[2]) + (nf[3] || ''));
    }
    const compare = /\b(compare|vs|versus)\b/.test(q);
    /* value filters (not when comparing two values of the same column) */
    const byCol = {};
    vals.forEach(v => { (byCol[v.col.name] = byCol[v.col.name] || []).push(v); });
    let cmp = null;
    Object.keys(byCol).forEach(k => {
      const list = byCol[k];
      if (compare && list.length >= 2 && !cmp) { cmp = { kind: 'cat', col: list[0].col, a: list[0].val, b: list[1].val }; return; }
      if (groupCol && groupCol.name === k) return;
      const col = list[0].col, set = list.map(x => x.val.toLowerCase());
      filters.push(i => col.values[i] != null && set.indexOf(col.values[i].toLowerCase()) !== -1);
      why.push(list.map(x => esc(x.val)).join(T(lang, ' or ', ' বা ')));
    });
    /* the latest year that has data for a month (computed once: big sheets) */
    const lastYear = {}; let maxYear = null;
    if (d) d.values.forEach(x => { if (!x) return; const y = x.getFullYear(), mo = x.getMonth(); if (!(lastYear[mo] >= y)) lastYear[mo] = y; if (!(maxYear >= y)) maxYear = y; });
    const yOf = m => m.y || lastYear[m.mi] || maxYear;
    const qm = /\b(?:q([1-4])|quarter ([1-4]))\b(?:\s+(\d{4}))?/.exec(q);
    const yearOnly = /\b(?:in|for|of|during|year)\s+((?:19|20)\d{2})\b/.exec(q);
    if ((qm || yearOnly) && !d) return done(T(lang, '<p>This sheet has no date or month column, so I can\'t pick out a quarter or year.</p>', '<p>এই শিটে তারিখ বা মাসের কলাম নেই, তাই কোয়ার্টার বা বছর আলাদা করতে পারছি না।</p>'));
    if (d && qm) {
      const qn = +(qm[1] || qm[2]), m0 = (qn - 1) * 3;
      const y = qm[3] ? +qm[3] : Math.max(...[m0, m0 + 1, m0 + 2].map(mo => lastYear[mo] || 0)) || maxYear;
      filters.push(i => d.values[i] && d.values[i].getFullYear() === y && d.values[i].getMonth() >= m0 && d.values[i].getMonth() <= m0 + 2);
      why.push(`Q${qn} ${y} (${MON_L[m0]}–${MON_L[m0 + 2]})`);
    } else if (d && yearOnly && !months.some(m => m.y)) {
      const y = +yearOnly[1];
      filters.push(i => d.values[i] && d.values[i].getFullYear() === y);
      why.push(String(y));
    }
    if (d && months.length) {
      if (compare && months.length >= 2 && !cmp) cmp = { kind: 'month', a: { mi: months[0].mi, y: yOf(months[0]) }, b: { mi: months[1].mi, y: yOf(months[1]) } };
      else if (!/\bgrowth|trend|by month\b/.test(q)) {
        const ms = months.map(m => ({ mi: m.mi, y: yOf(m) }));
        filters.push(i => d.values[i] && ms.some(m => d.values[i].getMonth() === m.mi && d.values[i].getFullYear() === m.y));
        why.push(ms.map(m => MON_L[m.mi] + ' ' + m.y).join(T(lang, ' or ', ' বা ')));
      }
    }
    /* the number column the question is about */
    let measure = (named.find(x => x.c.type === 'number' && x.c !== nfCol) || named.find(x => x.c.type === 'number') || {}).c || null;
    const aggWord = AGG.test(q);
    if (!measure) {
      const unknown = /\b(total|sum|average|avg|mean|highest|lowest|max|min|top|bottom)\s+(?:\d+\s+)?([a-z\u0980-\u09ff][a-z\u0980-\u09ff ]{1,30}?)(?=\s+(?:by|per|in|for|where|of)\b|\s*$)/.exec(q.trim());
      if (unknown && !named.length && !vals.length) {
        return done(T(lang, `<p>I don't see a column called “${esc(unknown[2].trim())}” in this sheet.</p>`, `<p>এই শিটে “${esc(unknown[2].trim())}” নামে কোনো কলাম দেখছি না।</p>`) + `<p class="m-muted">${T(lang, 'Columns', 'কলাম')}: ${sh.cols.map(c => esc(c.name)).join(', ')}</p>`);
      }
      measure = mainCol(sh);
    }
    if (!measure && !/\bcount|how many\b/.test(q)) return done(T(lang, '<p>This sheet has no number columns to work out.</p>', '<p>এই শিটে হিসাব করার মতো সংখ্যার কলাম নেই।</p>') + `<p class="m-muted">${T(lang, 'Columns', 'কলাম')}: ${sh.cols.map(c => esc(c.name)).join(', ')}</p>`);
    const rows = filterRows(sh, filters);
    const inRows = new Uint8Array(sh.nRows); rows.forEach(i => { inRows[i] = 1; });
    const whyTxt = why.length ? ` <span class="m-muted">(${why.join(' · ')})</span>` : '';
    const isAvg = /\b(average|avg|mean)\b/.test(q) || (measure && measure.pc && !/\b(total|sum)\b/.test(q));
    const agg = list => { const a = list.map(i => measure.values[i]).filter(v => typeof v === 'number'); return isAvg ? (a.length ? sum(a) / a.length : null) : sum(a); };
    const aggName = isAvg ? T(lang, 'Average', 'গড়') : T(lang, 'Total', 'মোট');
    /* compare two months / two values */
    if (cmp) {
      const pick = cmp.kind === 'month' ? (x => i => d.values[i] && d.values[i].getMonth() === x.mi && d.values[i].getFullYear() === x.y) : (x => i => cmp.col.values[i] != null && cmp.col.values[i].toLowerCase() === x.toLowerCase());
      const lab = x => (cmp.kind === 'month' ? MON_L[x.mi] + ' ' + x.y : x);
      const A = agg(rows.filter(pick(cmp.a))), B = agg(rows.filter(pick(cmp.b)));
      const ch = A ? (B - A) / Math.abs(A) * 100 : null;
      return done(`<p>⚖️ ${aggName} <b>${esc(measure.name)}</b>${whyTxt}</p><ul><li>${esc(lab(cmp.a))} — <b>${esc(showVal(measure, A, lang))}</b></li><li>${esc(lab(cmp.b))} — <b>${esc(showVal(measure, B, lang))}</b></li></ul>`
        + (ch != null ? `<p>${T(lang, 'Change', 'পরিবর্তন')}: <b>${B - A >= 0 ? '+' : ''}${esc(showVal(measure, B - A, lang))}</b> (${ch >= 0 ? '+' : ''}${pct1(ch)})</p>` : ''));
    }
    /* who grew most */
    if (/\b(grew|grown|growth|increase[ds]?|rose|declined?|fell|dropped|decrease[ds]?)\b.*\b(most|least|fastest|best|worst)\b|\b(most|fastest)\b.*\b(grew|growth|increase)\b/.test(q) && d) {
      const gc = (named.find(x => x.c.type === 'category') || {}).c || catCols(sh)[0];
      if (gc) {
        const keys = [...new Set(gc.values.filter(Boolean))];
        const res = keys.map(k => { const m = byMonth(sh, measure, i => inRows[i] && gc.values[i] === k); if (!m || !m[0][1]) return null; return { k, ch: (m[m.length - 1][1] - m[0][1]) / Math.abs(m[0][1]) * 100, from: m[0][0], to: m[m.length - 1][0] }; }).filter(Boolean);
        const down = /declin|fell|dropped|decrease|least|worst/.test(q);
        res.sort((a, b) => down ? a.ch - b.ch : b.ch - a.ch);
        if (res.length) return done(`<p>📈 ${esc(measure.name)} ${T(lang, 'growth by', 'বৃদ্ধি —')} ${esc(gc.name)}, ${monthLabel(res[0].from)} → ${monthLabel(res[0].to)}${whyTxt}:</p><ol>` + res.slice(0, 10).map(x => `<li><b>${esc(x.k)}</b> — ${x.ch >= 0 ? '+' : ''}${pct1(x.ch)}</li>`).join('') + '</ol>'
          + `<p>${T(lang, `<b>${esc(res[0].k)}</b> ${down ? 'fell most' : 'grew most'}.`, `সবচেয়ে বেশি ${down ? 'কমেছে' : 'বেড়েছে'} <b>${esc(res[0].k)}</b>।`)}</p>`);
      }
    }
    /* month-by-month */
    if (/\b(growth|trend|by month|monthly|month wise|month by month)\b/.test(q)) {
      const m = byMonth(sh, measure, i => inRows[i] === 1);
      if (!m) return done(T(lang, '<p>I need a date or month column to show a trend, and this sheet has none.</p>', '<p>ট্রেন্ড দেখাতে তারিখ বা মাসের কলাম দরকার — এই শিটে নেই।</p>'));
      return done(`<p>📅 ${esc(measure.name)} ${T(lang, 'by month', 'মাস অনুযায়ী')}${whyTxt}:</p><ul>` + m.map((x, i) => {
        const p = i ? m[i - 1][1] : null, ch = p ? (x[1] - p) / Math.abs(p) * 100 : null;
        return `<li>${monthLabel(x[0])} — <b>${esc(fmt(x[1], lang))}</b>${ch != null ? ` <span class="m-muted">(${ch >= 0 ? '+' : ''}${pct1(ch)})</span>` : ''}</li>`;
      }).join('') + '</ul>');
    }
    /* grouped: "... by SBU" */
    if (groupCol) {
      const g = {}, n = {};
      rows.forEach(i => { const k = groupCol.type === 'date' ? (groupCol.values[i] ? fmtDate(groupCol.values[i], groupCol.monthly) : null) : groupCol.values[i]; const v = measure.values[i]; if (k == null || typeof v !== 'number') return; g[k] = (g[k] || 0) + v; n[k] = (n[k] || 0) + 1; });
      const ent = Object.keys(g).map(k => [k, isAvg ? g[k] / n[k] : g[k]]).sort((a, b) => b[1] - a[1]);
      return done(`<p>📊 ${aggName} <b>${esc(measure.name)}</b> ${T(lang, 'by', '—')} ${esc(groupCol.name)}${whyTxt}:</p><ol>` + ent.slice(0, 15).map(x => `<li>${esc(x[0])} — <b>${esc(showVal(measure, x[1], lang))}</b></li>`).join('') + '</ol>' + (ent.length > 15 ? `<p class="m-muted">…${ent.length - 15} ${T(lang, 'more', 'আরও')}</p>` : ''));
    }
    /* ranking */
    const rk = /\b(top|bottom|highest|lowest|max(?:imum)?|min(?:imum)?|largest|smallest|biggest|best|worst)\b(?:\s+(\d+))?/.exec(q);
    if (rk) {
      const low = /bottom|lowest|min|smallest|worst/.test(rk[1]);
      const n = rk[2] ? Math.min(50, +rk[2]) : /top|bottom/.test(rk[1]) ? 5 : 1;
      const list = rows.filter(i => typeof measure.values[i] === 'number').sort((a, b) => low ? measure.values[a] - measure.values[b] : measure.values[b] - measure.values[a]).slice(0, n);
      if (!list.length) return done(T(lang, '<p>No rows match that.</p>', '<p>এমন কোনো সারি নেই।</p>'));
      if (n === 1) return done(`<p>${low ? '🔻' : '🏆'} ${low ? T(lang, 'Lowest', 'সবচেয়ে কম') : T(lang, 'Highest', 'সবচেয়ে বেশি')} <b>${esc(measure.name)}</b>${whyTxt}: <b>${esc(showVal(measure, measure.values[list[0]], lang))}</b> — ${esc(rowLabel(sh, list[0]))}</p>`);
      return done(`<p>${low ? '🔻' : '🏆'} ${low ? T(lang, 'Bottom', 'সবচেয়ে কম') : T(lang, 'Top', 'সেরা')} ${list.length} ${T(lang, 'by', '—')} <b>${esc(measure.name)}</b>${whyTxt}:</p><ol>` + list.map(i => `<li>${esc(rowLabel(sh, i))} — <b>${esc(showVal(measure, measure.values[i], lang))}</b></li>`).join('') + '</ol>');
    }
    /* list rows: "rows where ROMI below 0" */
    if (nf || /\b(rows?|show|list|which)\b/.test(q) && filters.length && !/\b(total|sum|average|avg|mean|count|how many)\b/.test(q)) {
      const show = [...new Set([nfCol, measure].filter(Boolean))];
      return done(`<p>🔎 <b>${rows.length}</b> ${T(lang, rows.length === 1 ? 'row' : 'rows', 'টি সারি')}${whyTxt}${rows.length ? ':' : '.'}</p>` + (rows.length ? '<ul>' + rows.slice(0, 10).map(i => `<li>${esc(rowLabel(sh, i))} — ${show.map(c => esc(c.name) + ' <b>' + esc(typeof c.values[i] === 'number' ? showVal(c, c.values[i], lang) : '—') + '</b>').join(' · ')}</li>`).join('') + '</ul>' + (rows.length > 10 ? `<p class="m-muted">…${rows.length - 10} ${T(lang, 'more', 'আরও')}</p>` : '') : ''));
    }
    if (/\b(count|how many)\b/.test(q)) return done(`<p>🔢 <b>${rows.length}</b> ${T(lang, rows.length === 1 ? 'row' : 'rows', 'টি সারি')}${whyTxt}.</p>`);
    /* plain total / average */
    const v = agg(rows), cnt = rows.filter(i => typeof measure.values[i] === 'number').length;
    if (!cnt) return done(`<p>🧮 ${T(lang, 'No rows match', 'কোনো সারি মেলেনি')}${whyTxt} — <b>0 ${T(lang, 'rows', 'সারি')}</b>.</p>`);
    return done(`<p>🧮 ${aggName} <b>${esc(measure.name)}</b>${whyTxt}: <b>${esc(showVal(measure, v, lang))}</b> <span class="m-muted">(${cnt} ${T(lang, cnt === 1 ? 'row' : 'rows', 'টি সারি')})</span></p>`);
  }

  /* ---------- documents: Word (.docx) and PDF ---------- */
  /* model: { kind:'doc', name, blocks:[{h, level, text, page}], headings:[{level,text}], pages, ocr, cut, scanPages:[] } */
  function finishDoc(name, blocks, pages, extra) {
    let n = 0, cut = false; const kept = [];
    for (const b of blocks) {
      b.text = b.text.replace(/\s+/g, ' ').trim(); if (!b.text) continue;
      if (n + b.text.length > MAX_CHARS) { cut = true; break; }
      n += b.text.length; kept.push(b);
    }
    return Object.assign({ kind: 'doc', name, blocks: kept, headings: kept.filter(b => b.h).map(b => ({ level: b.level, text: b.text })), pages, ocr: false, cut, chars: n, scanPages: [] }, extra || {});
  }
  async function readDocx(buf, name) {
    await loadScript('mammoth.browser.min.js');
    let html;
    try { html = (await mammoth.convertToHtml({ arrayBuffer: buf })).value; } catch (e) { throw fail('corrupt', e.message); }
    const dom = new DOMParser().parseFromString('<div>' + html + '</div>', 'text/html');
    const blocks = [];
    dom.body.querySelectorAll('h1,h2,h3,h4,h5,h6,p,li,td').forEach(el => {
      if (el.closest('li') && el.tagName !== 'LI' && el.closest('li') !== el) return;
      if (el.tagName === 'P' && el.closest('li,td')) return;
      const h = /^H\d$/.test(el.tagName);
      blocks.push({ h, level: h ? +el.tagName[1] : 0, text: el.textContent, page: null });
    });
    if (!blocks.some(b => b.text.trim())) throw fail('empty');
    /* tables are also kept as sheets, so a plan or a sales table in Word can be used like a spreadsheet */
    const tables = [];
    dom.body.querySelectorAll('table').forEach(tb => {
      if (tb.parentElement && tb.parentElement.closest('table')) return;
      const aoa = Array.from(tb.querySelectorAll('tr')).filter(tr => tr.closest('table') === tb)
        .map(tr => Array.from(tr.children).filter(c => /^T[DH]$/.test(c.tagName)).map(c => c.textContent.replace(/\s+/g, ' ').trim()));
      if (aoa.length < 2) return;
      const sh = buildSheet('Table ' + (tables.length + 1), aoa);
      if (sh.cols.length) tables.push(sh);
    });
    return finishDoc(name, blocks, null, { tables });
  }
  /* ---------- OCR (scans and images): Tesseract, English + Bangla, all files from maya/vendor/ ---------- */
  const OCR_PAGES = 10;
  let ocrWorker = null, ocrBusy = null;
  /* Stop: every slow step races this, so a stopped engine that never answers can't hold MAYA */
  let stopNow = null, stopP = null;
  function armStop() { stopP = new Promise((_, rej) => { stopNow = () => rej(fail('cancelled')); }); stopP.catch(() => {}); }
  const guard = p => (stopP ? Promise.race([p, stopP]) : p);
  async function ocr() {
    if (ocrWorker) return ocrWorker;
    await loadScript('tesseract.min.js');
    const base = VENDOR.replace(/\/$/, '');
    /* name the engine file exactly: left to itself Tesseract asks for builds we don't ship */
    let simd = false;
    try { simd = WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11])); } catch (e) { simd = false; }
    const core = VENDOR + (simd ? 'tesseract-core-simd-lstm.wasm.js' : 'tesseract-core-lstm.wasm.js');
    const made = Tesseract.createWorker('eng+ben', 1, { workerPath: VENDOR + 'worker.min.js', corePath: core, langPath: base, gzip: true });
    made.then(w => { if (cancelled && ocrWorker !== w) w.terminate(); }, () => {});   /* stopped while starting: close it once it's up */
    try { ocrWorker = await guard(made); }
    catch (e) { ocrWorker = null; throw fail(cancelled ? 'cancelled' : 'load', String(e && e.message || e)); }
    return ocrWorker;
  }
  async function ocrImage(src) {
    const w = await ocr();
    if (cancelled) throw fail('cancelled');
    ocrBusy = guard(w.recognize(src));
    try { return (await ocrBusy).data.text || ''; }
    catch (e) { throw cancelled ? fail('cancelled') : fail('corrupt', String(e && e.message || e)); }
    finally { ocrBusy = null; }
  }
  function textBlocks(text, page) {
    return String(text).replace(/\r/g, '').split(/\n\s*\n/).map(p => ({ h: false, level: 0, text: p.replace(/-\n(?=\w)/g, '').replace(/\n/g, ' '), page }));
  }
  async function readImage(file, name, opts) {
    const say = opts.onProgress || (() => {});
    say(T(opts.lang, 'Reading the text in the image…', 'ছবির লেখা পড়ছি…'));
    const text = await ocrImage(file);
    if (cancelled) throw fail('cancelled');
    if (text.replace(/\s/g, '').length < 3) throw fail('no_text');
    return finishDoc(name, textBlocks(text, null), null, { ocr: true });
  }
  let pdfLib = null;
  async function pdfjs() {
    if (!pdfLib) {
      try { pdfLib = await import(VENDOR + 'pdf.min.mjs'); } catch (e) { throw fail('load', e.message); }
      pdfLib.GlobalWorkerOptions.workerSrc = VENDOR + 'pdf.worker.min.mjs';
    }
    return pdfLib;
  }
  async function readPdf(buf, name, opts) {
    const lib = await pdfjs();
    let pdf;
    try { pdf = await lib.getDocument({ data: new Uint8Array(buf), isEvalSupported: false }).promise; }
    catch (e) { throw fail(/password/i.test(e && e.name || '') ? 'locked' : 'corrupt', e.message); }
    const lines = [], scanPages = [];
    let chars = 0;
    for (let p = 1; p <= pdf.numPages; p++) {
      if (cancelled) throw fail('cancelled');
      const page = await pdf.getPage(p);
      const tc = await page.getTextContent();
      let cur = null, pageChars = 0;
      tc.items.forEach(it => {
        if (!('str' in it)) return;
        const y = it.transform[5], hgt = Math.abs(it.height || it.transform[3]) || 0;
        if (!cur || Math.abs(cur.y - y) > Math.max(2, hgt * 0.4)) { cur = { y, hgt, text: '', page: p, gap: cur ? cur.y - y : 0 }; lines.push(cur); }
        cur.text += it.str; if (it.hasEOL) cur.eol = true;
        cur.hgt = Math.max(cur.hgt, hgt); pageChars += it.str.trim().length;
      });
      if (pageChars < 20) scanPages.push(p);
      page.cleanup();
      chars += pageChars;
      if (chars > MAX_CHARS * 1.2) break;
    }
    /* body size = the height that carries the most characters */
    const by = {}; lines.forEach(l => { const k = Math.round(l.hgt); by[k] = (by[k] || 0) + l.text.length; });
    const body = +Object.keys(by).sort((a, b) => by[b] - by[a])[0] || 10;
    const sizes = [...new Set(lines.filter(l => l.hgt >= body * 1.15).map(l => Math.round(l.hgt)))].sort((a, b) => b - a);
    const blocks = []; let para = null;
    lines.forEach(l => {
      const t = l.text.trim(); if (!t) return;
      if (l.hgt >= body * 1.15 && t.length <= 90) { para = null; blocks.push({ h: true, level: Math.min(3, sizes.indexOf(Math.round(l.hgt)) + 1), text: t, page: l.page }); return; }
      if (!para || para.page !== l.page || l.gap > l.hgt * 1.6) { para = { h: false, level: 0, text: '', page: l.page }; blocks.push(para); }
      para.text = /-$/.test(para.text) ? para.text.slice(0, -1) + t : (para.text ? para.text + ' ' : '') + t;
    });
    /* scanned pages: render at 2× and read them (first 10 only) */
    const ocrList = scanPages.slice(0, OCR_PAGES);
    if (ocrList.length) {
      const say = opts.onProgress || (() => {});
      for (let k = 0; k < ocrList.length; k++) {
        if (cancelled) throw fail('cancelled');
        say(T(opts.lang, `Reading scanned page ${k + 1} of ${ocrList.length}…`, `স্ক্যান করা পৃষ্ঠা পড়ছি — ${ocrList.length}টির মধ্যে ${k + 1}…`));
        const page = await pdf.getPage(ocrList[k]);
        const vp = page.getViewport({ scale: 2 });
        const c = document.createElement('canvas'); c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
        const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
        await guard(page.render({ canvasContext: g, viewport: vp }).promise);
        const text = await ocrImage(c);
        c.width = c.height = 0;
        textBlocks(text, ocrList[k]).forEach(b => blocks.push(b));
      }
      blocks.sort((a, b) => (a.page || 0) - (b.page || 0));
    }
    const m = finishDoc(name, blocks, pdf.numPages, { scanPages: scanPages.slice(OCR_PAGES), ocr: ocrList.length > 0, ocrPages: ocrList.length });
    if (!m.blocks.length) throw fail('no_text');
    return m;
  }

  /* sentences, words, facts */
  const STOP = new Set(('a an the and or but if of to in on at for from by with as is are was were be been being it its this that these those there here we you they he she i our your their his her them us me my ' +
    'will would shall should can could may might must do does did done have has had not no yes so than then also any all each per into over under about after before up down out more most less such very just only what which who whom whose when where why how ' +
    'say says said tell show mention mentions document doc file pdf report word paper text please give find ' +
    'এই ও এবং বা কি কী কে যে সে তা তার এটা এটি হয় হবে হলো হল ছিল আছে নেই করা করে করতে জন্য থেকে সাথে সঙ্গে মধ্যে উপর নিয়ে সম্পর্কে বলে বলো বলুন কোথায় কখন কেন কীভাবে আমি আমার আমরা তুমি আপনি ফাইল ফাইলে ডকুমেন্ট ডকুমেন্টে লেখা').split(' '));
  const words = s => String(s).toLowerCase().split(/[^a-z0-9\u0980-\u09ff%]+/).filter(w => w.length > 1 && !STOP.has(w) && !/^\d+$/.test(w));
  const stem = w => (/[\u0980-\u09ff]/.test(w) ? w : w.replace(/(ing|ings|ed|es|s|ly)$/, '').slice(0, 7));
  function sentences(model) {
    if (model._sent) return model._sent;
    const out = []; let head = '', inSec = 0;
    model.blocks.forEach((b, bi) => {
      if (b.h) { head = b.text; inSec = 0; return; }
      const parts = b.text.match(/[^.!?।]+(?:[.!?।]+|$)(?:["'”’)\]]*)/g) || [b.text];
      let first = true;
      parts.forEach(p => {
        p = p.trim(); if (!p) return;
        /* glue back "e.g." / "Tk." / decimals cut by the split */
        if (out.length && out[out.length - 1].bi === bi && /(?:\b(?:e\.g|i\.e|etc|vs|no|mr|mrs|dr|tk|rs)\.|\d\.)$/i.test(out[out.length - 1].text) && !/^[A-Z\u0980-\u09ff]/.test(p)) { out[out.length - 1].text += ' ' + p; return; }
        out.push({ text: p, head, bi, first: first && inSec === 0, page: b.page });
        first = false;
      });
      inSec++;
    });
    out.forEach((s, i) => { s.i = i; s.w = words(s.text); });
    return (model._sent = out);
  }
  const MONEY = /(?:৳|\btk\.?|\bbdt\b|\brs\.?|taka|টাকা)\s?[\d০-৯][\d০-৯,]*(?:\.\d+)?(?:\s?(?:lakh|lac|crore|million|mn|billion|thousand|k|লাখ|কোটি|হাজার)\b)?|[\d০-৯][\d০-৯,]*(?:\.\d+)?\s?(?:lakh|lac|crore|লাখ|কোটি)(?:\s?(?:taka|tk|টাকা))?/gi;
  const PCT = /[-+]?[\d০-৯]+(?:\.[\d০-৯]+)?\s?(?:%|percent\b|শতাংশ)/gi;
  const MONTHS = 'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?';
  const DATE = new RegExp('\\b\\d{1,2}(?:st|nd|rd|th)?\\s+(?:' + MONTHS + ')\\.?,?\\s+\\d{4}\\b|\\b(?:' + MONTHS + ')\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?,?\\s+\\d{4}\\b|\\b\\d{4}-\\d{2}-\\d{2}\\b|\\b\\d{1,2}[/.]\\d{1,2}[/.]\\d{4}\\b', 'gi');
  function facts(model) {
    if (model._facts) return model._facts;
    const f = { money: [], pct: [], date: [] }, seen = { money: {}, pct: {}, date: {} };
    sentences(model).forEach(s => {
      [['money', MONEY], ['pct', PCT], ['date', DATE]].forEach(([k, re]) => {
        re.lastIndex = 0; let m;
        while ((m = re.exec(s.text))) {
          const v = m[0].trim().replace(/\s+/g, ' '), key = v.toLowerCase();
          if (k === 'money' && !/\d|[০-৯]/.test(v)) continue;
          if (seen[k][key]) continue; seen[k][key] = 1;
          f[k].push({ v, head: s.head, s: s.text });
        }
      });
    });
    return (model._facts = f);
  }
  /* 5–7 key sentences: word-frequency score + bonuses, kept in document order */
  function keySentences(model, n) {
    const S = sentences(model).filter(s => s.w.length >= 3 && s.text.length <= 400);
    const freq = {};
    S.forEach(s => new Set(s.w.map(stem)).forEach(w => { freq[w] = (freq[w] || 0) + 1; }));
    const headW = new Set(model.headings.flatMap(h => words(h.text).map(stem)));
    const scored = S.map(s => {
      const ws = [...new Set(s.w.map(stem))];
      let sc = ws.reduce((a, w) => a + Math.log(1 + (freq[w] || 0)), 0) / Math.sqrt(ws.length);
      if (s.first) sc *= 1.35;
      if (/\d|[০-৯]/.test(s.text)) sc *= 1.2;
      if (ws.some(w => headW.has(w))) sc *= 1.15;
      return { s, sc };
    }).sort((a, b) => b.sc - a.sc);
    /* one or two per section first, so every part of the document is heard */
    const per = {}, pick = [];
    scored.forEach(x => { const k = x.s.head; if (pick.length < n && (per[k] || 0) < 2) { pick.push(x.s); per[k] = (per[k] || 0) + 1; } });
    scored.forEach(x => { if (pick.length < n && pick.indexOf(x.s) === -1) pick.push(x.s); });
    return pick.sort((a, b) => a.i - b.i);
  }
  function factList(list, label, lang) {
    if (!list.length) return '';
    return `<li><b>${label}</b>: ${list.slice(0, 8).map(x => esc(x.v) + (x.head ? ` <span class="m-muted">(${esc(x.head)})</span>` : '')).join(' · ')}${list.length > 8 ? ' …' : ''}</li>`;
  }
  function docSummary(model, lang) {
    const S = sentences(model);
    let h = `<p>📄 <b>${esc(model.name)}</b> — ${model.pages ? model.pages + T(lang, ' pages · ', ' পৃষ্ঠা · ') : ''}${S.length} ${T(lang, S.length === 1 ? 'sentence' : 'sentences', 'বাক্য')}${model.ocr ? (model.pages ? T(lang, ' · read from a scan', ' · স্ক্যান থেকে পড়া') : T(lang, ' · read from an image', ' · ছবি থেকে পড়া')) + (model.ocrPages ? ' (' + model.ocrPages + T(lang, ' page' + (model.ocrPages > 1 ? 's' : '') + ')', ' পৃষ্ঠা)') : '') : ''}${model.cut ? T(lang, ' — only the first 2 lakh characters were read', ' — শুধু প্রথম ২ লাখ অক্ষর পড়া হয়েছে') : ''}.</p>`;
    if (!S.length) return { html: h + `<p>${T(lang, 'I found no readable text in it.', 'এতে পড়ার মতো কোনো লেখা পাইনি।')}</p>`, chips: [] };
    const hs = model.headings.filter(x => x.text.length <= 90);
    if (hs.length > 1) h += `<p><b>${T(lang, 'Outline', 'বিষয়সূচি')}</b>: ${hs.slice(0, 12).map(x => esc(x.text)).join(' › ')}${hs.length > 12 ? ' …' : ''}</p>`;
    const keys = keySentences(model, Math.min(7, Math.max(5, Math.round(S.length / 6))));
    h += `<p><b>${T(lang, 'Key points', 'মূল কথা')}</b></p><ul>` + keys.map(s => '<li>' + esc(s.text) + '</li>').join('') + '</ul>';
    const f = facts(model), fl = factList(f.money, T(lang, '💰 Money', '💰 টাকা'), lang) + factList(f.pct, T(lang, '📊 Percentages', '📊 শতাংশ'), lang) + factList(f.date, T(lang, '📅 Dates', '📅 তারিখ'), lang);
    if (fl) h += `<p><b>${T(lang, 'Figures in it', 'যেসব সংখ্যা আছে')}</b></p><ul>${fl}</ul>`;
    if (model.scanPages && model.scanPages.length) h += `<p class="m-muted">${T(lang, `I read the first ${OCR_PAGES} scanned pages; ${model.scanPages.length} more scanned page${model.scanPages.length > 1 ? 's were' : ' was'} skipped.`, `প্রথম ${OCR_PAGES}টি স্ক্যান করা পৃষ্ঠা পড়েছি; আরও ${model.scanPages.length}টি বাদ গেছে।`)}</p>`;
    if (model.ocr) h += `<p class="m-muted">${T(lang, 'Text read from a scan or photo can have mistakes — check figures against the original.', 'স্ক্যান থেকে পড়া লেখায় ভুল থাকতে পারে — সংখ্যাগুলো মূল কপির সাথে মিলিয়ে নিন।')}</p>`;
    const chips = hs.filter(x => x.level >= 2 || hs.length <= 6).slice(0, 4).map(x => ({ label: '📑 ' + x.text, q: 'section ' + x.text }));
    chips.push({ label: T(lang, '❓ What can I ask?', '❓ কী জিজ্ঞেস করা যায়?'), q: 'what can i ask about this file' });
    return { html: h, chips };
  }
  /* 'sure' = plainly about the document; 'maybe' = MAYA's own answers go first */
  const DOC_SURE = /\b(summary|summari[sz]e|overview|key points?|main points?|findings|conclusion|outline|section|chapter|heading)\b|\bwhat (?:does|do) (?:it|this|the \w+) (?:say|mention|talk)|\bdoes (?:it|this|the \w+) (?:say|mention|talk)|সারাংশ|কী বলে|কি বলে|কী লেখা|কি লেখা/;
  const DOC_CUE = /\b(about|say|says|said|mention|mentions|mentioned|figures|numbers|amounts|dates?|deadlines?|percent(?:ages?)?|money|budget|costs?)\b|সম্পর্কে|উল্লেখ/;
  function docMentions(model, q) {
    if (DOC_SURE.test(q)) return 'sure';
    if (model.headings.some(h => { const n = cnorm(h.text); return n.trim().length > 3 && q.indexOf(n) !== -1; })) return 'sure';
    const vocab = model._vocab || (model._vocab = new Set(sentences(model).flatMap(s => s.w.map(stem))));
    const shared = new Set(words(q).map(stem).filter(w => vocab.has(w))).size;
    if (shared >= 2) return 'sure';
    if (DOC_CUE.test(q) || shared === 1) return 'maybe';
    return false;
  }
  function docAnswer(model, t, orig, lang) {
    const q = qnorm(t, orig), S = sentences(model);
    const ret = html => ({ html, chips: [] });
    if (/\bwhat can i ask\b/.test(q)) return ret(`<p>${T(lang, 'Ask me about anything in it, for example:', 'এতে থাকা যেকোনো বিষয়ে জিজ্ঞেস করুন, যেমন:')}</p><ul><li>“${T(lang, 'summary', 'সারাংশ')}”</li><li>“${T(lang, 'what does it say about', 'এটা কী বলে —')} ${esc((model.headings[1] || model.headings[0] || { text: 'budget' }).text.toLowerCase())}”</li><li>“${T(lang, 'list the dates', 'তারিখগুলো দেখাও')}”</li><li>“${T(lang, 'section', 'অংশ')} ${esc((model.headings[1] || model.headings[0] || { text: '…' }).text)}”</li></ul>`);
    if (/\b(summary|summari[sz]e|overview|key points?|findings|main points?)\b|সারাংশ/.test(q)) { const r = docSummary(model, lang); return { html: r.html, chips: r.chips }; }
    /* a section by its heading */
    const sec = model.headings.find(h => { const n = cnorm(h.text); return n.trim().length > 2 && q.indexOf(n) !== -1; });
    if (sec && /\b(section|chapter|part|heading)\b|অংশ/.test(q)) {
      const list = S.filter(s => s.head === sec.text);
      return ret(`<p>📑 <b>${esc(sec.text)}</b></p>` + (list.length ? '<ul>' + list.slice(0, 8).map(s => '<li>' + esc(s.text) + '</li>').join('') + '</ul>' + (list.length > 8 ? `<p class="m-muted">…${list.length - 8} ${T(lang, 'more sentences', 'আরও বাক্য')}</p>` : '') : `<p>${T(lang, 'That section has no text under it.', 'এই অংশের নিচে কোনো লেখা নেই।')}</p>`));
    }
    /* figures */
    const f = facts(model);
    const want = [/\b(money|amounts?|costs?|prices?|figures|numbers|taka)\b|টাকা/.test(q) && ['money', T(lang, '💰 Money', '💰 টাকা')], /\b(percent(?:ages?)?|rates?|%|figures|numbers)\b|শতাংশ/.test(q) && ['pct', T(lang, '📊 Percentages', '📊 শতাংশ')], /\b(dates?|deadlines?|when|timeline|schedule|figures)\b|তারিখ|কবে/.test(q) && ['date', T(lang, '📅 Dates', '📅 তারিখ')]].filter(Boolean);
    if (want.length && /\b(list|show|all|which|what are|give)\b|দেখাও|কোনগুলো/.test(q)) {
      const body = want.map(([k, l]) => factList(f[k], l, lang)).join('');
      return ret(body ? `<ul>${body}</ul>` : `<p>${T(lang, 'I found none of those in it.', 'এতে এমন কিছু পাইনি।')}</p>`);
    }
    /* topic search: sentences sharing the question's words */
    const kw = [...new Set(words(q).map(stem))].filter(w => !/^(what|does|it|say|about|tell|me|mention|this|file|document)$/.test(w));
    const label = words(orig || t).filter(w => !STOP.has(w)).slice(0, 4).join(' ') || words(t).slice(0, 4).join(' ');
    if (!kw.length) return ret(`<p>${T(lang, 'What would you like to know about it? Name a topic — for example “budget” or “timeline”.', 'এর কোন বিষয়ে জানতে চান? একটা বিষয়ের নাম বলুন — যেমন “বাজেট” বা “সময়সূচি”।')}</p>`);
    const hits = S.map(s => {
      const ws = new Set(s.w.map(stem)), lower = s.text.toLowerCase();
      const m = kw.filter(w => ws.has(w) || (w.length >= 4 && [...ws].some(x => x.indexOf(w) === 0 || w.indexOf(x) === 0 && x.length >= 4)) || (/[\u0980-\u09ff]/.test(w) && lower.indexOf(w) !== -1));
      return { s, n: m.length + (kw.some(w => cnorm(s.head).indexOf(' ' + w) !== -1) ? 0.5 : 0) };
    }).filter(x => x.n >= 1).sort((a, b) => b.n - a.n || a.s.i - b.s.i).slice(0, 3).sort((a, b) => a.s.i - b.s.i);
    if (!hits.length) return ret(`<p>🔎 ${T(lang, `The document doesn't mention “${esc(label)}”.`, `ডকুমেন্টে “${esc(label)}” নিয়ে কিছু উল্লেখ নেই।`)}</p>`);
    return ret(`<p>🔎 ${T(lang, `What it says about “${esc(label)}”:`, `“${esc(label)}” নিয়ে যা লেখা আছে:`)}</p><ul>` + hits.map(x => `<li>${esc(x.s.text)}${x.s.head ? ` <span class="m-muted">— ${esc(x.s.head)}${x.s.page ? ', p. ' + x.s.page : ''}</span>` : (x.s.page ? ` <span class="m-muted">— p. ${x.s.page}</span>` : '')}</li>`).join('') + '</ul>');
  }


  /* ---------- reading ---------- */
  let cancelled = false;
  async function read(file, name, opts) {
    opts = opts || {};
    name = name || file.name || 'file';
    cancelled = false; armStop();
    if (file.size > MAX_BYTES) throw fail('too_big');
    const buf = await readBuf(file);
    if (SHEET_EXT.test(name)) return readSheet(buf, name);
    if (/\.docx$/i.test(name)) return readDocx(buf, name);
    if (/\.pdf$/i.test(name)) return readPdf(buf, name, opts);
    if (/\.(png|jpe?g|webp)$/i.test(name)) return readImage(file, name, opts);
    throw fail('unsupported');
  }
  /* Stop: end the reading tools now; the next scan starts a fresh one */
  function cancel() {
    cancelled = true;
    if (stopNow) stopNow();
    if (ocrWorker) { const w = ocrWorker; ocrWorker = null; try { w.terminate(); } catch (e) { /* ignore */ } }
  }

  /* ---------- Google Sheets shared as "Anyone with the link can view" ---------- */
  const SHEET_URL = /https?:\/\/docs\.google\.com\/spreadsheets\/d\/([a-zA-Z0-9_-]{20,})/;
  const DRIVE_URL = /https?:\/\/drive\.google\.com\/(?:file\/d\/|open\?id=|uc\?)/;
  function sheetIdOf(url) { const m = SHEET_URL.exec(String(url || '')); return m ? m[1] : null; }
  async function readSheetUrl(url) {
    cancelled = false;
    if (DRIVE_URL.test(url)) throw fail('drive_file');
    const id = sheetIdOf(url);
    if (!id) throw fail('unsupported');
    const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    let timer;
    const late = new Promise((res, rej) => { timer = setTimeout(() => { if (ctl) ctl.abort(); rej(fail(navigator.onLine === false ? 'network' : 'not_public')); }, 15000); });
    let buf;
    try {
      const get = (async () => {
        let r;
        try { r = await fetch('https://docs.google.com/spreadsheets/d/' + id + '/export?format=xlsx', ctl ? { signal: ctl.signal, credentials: 'omit' } : { credentials: 'omit' }); }
        catch (e) { throw fail(navigator.onLine === false ? 'network' : 'not_public'); }
        if (!r.ok) throw fail('not_public');
        const b = await r.arrayBuffer(), u = new Uint8Array(b);
        if (!(u[0] === 0x50 && u[1] === 0x4b)) throw fail('not_public');   /* a sign-in page, not a workbook */
        if (b.byteLength > MAX_BYTES) throw fail('too_big');
        return b;
      })();
      buf = await Promise.race([get, late]);
    } finally { clearTimeout(timer); }
    const model = await readSheet(buf, 'Google Sheet.xlsx');
    model.name = 'Google Sheet'; model.url = 'https://docs.google.com/spreadsheets/d/' + id;
    return model;
  }

  window.MAYAFILES = { ACCEPT, read, summary, answer, mentions, sheetIdOf, buildSheet, readSheetUrl, isDriveUrl: u => DRIVE_URL.test(String(u || '')), cancel, _t: { parseNum, parseDate, buildSheet, fmt } };
})();
