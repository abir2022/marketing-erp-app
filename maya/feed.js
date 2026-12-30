/* =====================================================================
   MAYA — files feed the MMS (window.MAYAFEED)
   Pure helpers over a file MAYA has read (maya/files.js):
   - planCols / planRows: a plan's rows → calendar activities
   - sbuOf, unitOf, monthOf, figures: a sheet's figures per brand for a month
   - compare: those figures against the Monthly Leadership Reports
   - mergeDraft: those figures into a Brand report draft
   No saving here: maya.js shows, confirms and saves.
   ===================================================================== */
(function () {
  'use strict';
  const BN_DIGIT = { '০': 0, '১': 1, '২': 2, '৩': 3, '৪': 4, '৫': 5, '৬': 6, '৭': 7, '৮': 8, '৯': 9 };
  const enDigits = s => String(s == null ? '' : s).replace(/[০-৯]/g, c => BN_DIGIT[c]);
  const pad = n => String(n).padStart(2, '0');
  const iso = dt => dt.getFullYear() + '-' + pad(dt.getMonth() + 1) + '-' + pad(dt.getDate());
  const ym = dt => dt.getFullYear() + '-' + pad(dt.getMonth() + 1);
  const isDate = v => v instanceof Date && !isNaN(v);
  const low = s => String(s == null ? '' : s).toLowerCase();

  /* ---------- months ---------- */
  const MON_EN = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  const MON_BN = ['জানুয়ারি', 'ফেব্রুয়ারি', 'মার্চ', 'এপ্রিল', 'মে', 'জুন', 'জুলাই', 'আগস্ট', 'সেপ্টেম্বর', 'অক্টোবর', 'নভেম্বর', 'ডিসেম্বর'];
  const MON_BN_ALT = { 'জানুয়ারী': 0, 'ফেব্রুয়ারী': 1, 'আগষ্ট': 7 };
  const EN_RE = /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b[\s\-_'’.,/]*(\d{4}|\d{2})?(?!\d)/i;
  /* 'YYYY-MM', or '' — a month name with a year; a month name alone only when `now` is given
     (then the latest such month not after now's month). */
  function monthOf(text, now) {
    const s = enDigits(text);
    const yr = y => (y.length === 2 ? 2000 + +y : +y);
    const pick = (m, y) => {
      if (y) return yr(y) + '-' + pad(m + 1);
      if (!now) return '';
      const n = now instanceof Date ? now : new Date();
      const Y = m <= n.getMonth() ? n.getFullYear() : n.getFullYear() - 1;
      return Y + '-' + pad(m + 1);
    };
    let m = /\b(20\d\d)[-/.](0?[1-9]|1[0-2])(?![\d])/.exec(s);
    if (m) return m[1] + '-' + pad(+m[2]);
    m = /(?:^|[^\d])(0?[1-9]|1[0-2])[-/.](20\d\d)\b/.exec(s);
    if (m) return m[2] + '-' + pad(+m[1]);
    m = EN_RE.exec(s);
    if (m) {
      const i = MON_EN.indexOf(m[1].slice(0, 3).toLowerCase());
      if (i !== 4 || m[2]) return pick(i, m[2]);   /* "may" without a year is a word, not a month */
    }
    for (let i = 0; i < 12; i++) {
      const k = s.indexOf(MON_BN[i]);
      if (k === -1) continue;
      const y = /^[\s\-,']*(\d{4}|\d{2})(?!\d)/.exec(s.slice(k + MON_BN[i].length));
      if (i === 4 && !y) continue;   /* "মে" alone is too short to trust */
      return pick(i, y && y[1]);
    }
    for (const w in MON_BN_ALT) {
      const k = s.indexOf(w); if (k === -1) continue;
      const y = /^[\s\-,']*(\d{4}|\d{2})(?!\d)/.exec(s.slice(k + w.length));
      return pick(MON_BN_ALT[w], y && y[1]);
    }
    return '';
  }

  /* ---------- units in a header or title ---------- */
  function unitOf(colName, titleText) {
    const s = low(colName) + ' ' + low(titleText);
    if (/\bcrores?\b|\bcr\b|কোটি/.test(s)) return { mult: 1e7, name: 'crore' };
    if (/\blakhs?\b|\blacs?\b|লাখ|লক্ষ/.test(s)) return { mult: 1e5, name: 'lakh' };
    if (/\bmillions?\b|\bmn\b/.test(s)) return { mult: 1e6, name: 'million' };
    if (/\bthousands?\b|['’]000|\(000\)|\b000s\b|\(k\)|হাজার/.test(s)) return { mult: 1e3, name: 'thousand' };
    return { mult: 1, name: 'taka' };
  }

  /* ---------- brand names ---------- */
  const STOP = /\b(akij|ltd|limited|plc|pvt|private|company|co|group)\b/g;
  const nrm = s => low(enDigits(s)).replace(/[^a-z0-9\u0980-\u09ff]+/g, ' ').replace(STOP, ' ').replace(/\s+/g, ' ').trim();
  const TOTAL = /^(grand\s*)?(sub\s*)?totals?$|^সর্বমোট$|^মোট$/i;
  function sbuKeys(o) {
    const label = String(o.label || o.sbu || ''), br = /\(([^)]*)\)/.exec(label);
    return [o.sbu, label, label.replace(/\(.*?\)/g, ''), br ? br[1] : ''].map(nrm).filter(Boolean);
  }
  /* the brand a cell names, or '' when none or more than one */
  function sbuOf(cell, sbus) {
    const c = nrm(cell);
    if (!c) return '';
    const hit = new Set();
    (sbus || []).forEach(o => { if (sbuKeys(o).indexOf(c) !== -1) hit.add(o.sbu); });
    if (hit.size < 2) return [...hit][0] || '';
    /* a brand and a SKU of the same name: the brand */
    const top = [...hit].filter(s => !(sbus.find(o => o.sbu === s) || {}).parent);
    return top.length === 1 ? top[0] : '';
  }

  /* ---------- plans ---------- */
  const H = {
    act: /activit|task|campaign|action|title|^work|program|কাজ|কার্যক্রম|কর্মসূচি/i,
    start: /date|start|from|^day|when|তারিখ|শুরু/i,
    end: /\bend|^to$|\bto\b|till|until|deadline|শেষ/i,
    hours: /hour|hrs|duration|ঘণ্টা|ঘন্টা/i,
    objective: /objective|goal|purpose|target|উদ্দেশ্য|লক্ষ্য/i,
    details: /detail|descr|note|remark|channel|বিবরণ|মন্তব্য/i
  };
  function planCols(sheet) {
    if (!sheet || !sheet.cols) return null;
    const cols = sheet.cols, find = (re, ok, not) => cols.findIndex((c, i) => re.test(c.name) && ok(c) && (not || []).indexOf(i) === -1);
    const words = c => c.type === 'text' || c.type === 'category';
    let act = find(H.act, words);
    const dates = cols.map((c, i) => (c.type === 'date' ? i : -1)).filter(i => i !== -1);
    if (!dates.length) return null;
    let end = find(H.end, c => c.type === 'date');
    let start = find(H.start, c => c.type === 'date', [end]);
    if (start === -1) start = dates.find(i => i !== end);
    if (start === undefined || start === -1) { start = end; end = -1; }
    if (end === start) end = -1;
    if (act === -1 && !cols.some(c => c.money)) act = cols.findIndex(words);   /* a sales sheet (money, no activity column) is not a plan */
    if (act === -1) return null;
    const hours = find(H.hours, c => c.type === 'number');
    const objective = find(H.objective, words, [act]);
    const details = cols.map((c, i) => (i !== act && i !== objective && words(c) && H.details.test(c.name) ? i : -1)).filter(i => i !== -1);
    return { act, start, end, hours, objective, details };
  }
  /* rows → [{activity, date, endDate, hours, objective, details, dup, past, tick}] */
  function planRows(sheet, opts) {
    opts = opts || {};
    const pc = planCols(sheet), out = { rows: [], skipped: { noDate: 0, noAct: 0 }, more: 0, cols: pc };
    if (!pc) return out;
    const max = opts.max || 40, today = opts.today || iso(new Date()), cal = opts.calendar || [];
    const have = new Set(cal.map(c => nrmAct(c.activity) + '|' + (c.date || '')));
    const cols = sheet.cols, n = sheet.nRows || (cols[0] ? cols[0].values.length : 0);
    const all = [];
    for (let i = 0; i < n; i++) {
      const a = String(cols[pc.act].values[i] == null ? '' : cols[pc.act].values[i]).trim();
      const sd = cols[pc.start].values[i], ed = pc.end !== -1 ? cols[pc.end].values[i] : null;
      if (!a) { if (isDate(sd)) out.skipped.noAct++; continue; }
      if (!isDate(sd)) { out.skipped.noDate++; continue; }
      const date = iso(sd), endDate = isDate(ed) && iso(ed) > date ? iso(ed) : '';
      const hv = pc.hours !== -1 ? cols[pc.hours].values[i] : null;
      const txt = j => { const v = cols[j].values[i]; return v == null ? '' : String(v).trim(); };
      const dup = have.has(nrmAct(a) + '|' + date), past = (endDate || date) < today;
      all.push({ activity: a, date, endDate, hours: typeof hv === 'number' && hv > 0 ? hv : 1,
        objective: pc.objective !== -1 ? txt(pc.objective) : '', details: pc.details.map(txt).filter(Boolean).join(' · '),
        dup, past, tick: !dup && !past });
    }
    out.rows = all.slice(0, max); out.more = Math.max(0, all.length - max);
    return out;
  }
  function nrmAct(s) { return low(s).replace(/\s+/g, ' ').trim(); }

  /* ---------- a sheet's figures per brand for a month ---------- */
  const MEAS = {
    mlr: /marketing[\s-]*led|\bmlr\b|attributed|marketing revenue|মার্কেটিং/i,
    sales: /sales|revenue|amount|turnover|value|বিক্রি|আয়|বিক্রয়/i,
    gp: /gross\s*profit|\bgp\b|margin|মুনাফা/i,
    nc: /new\s*(customers?|outlets?|dealers?|retailers?)|নতুন\s*(গ্রাহক|ক্রেতা)/i
  };
  function sheetOf(model, idx) {
    if (!model) return null;
    const list = model.kind === 'doc' ? model.tables || [] : model.sheets || [];
    return list[idx || 0] || null;
  }
  function figures(model, sheetIdx, sbus, month, opts) {
    const want = (opts && opts.want) || '';   /* 'sales': never take a marketing-led column */
    const sh = sheetOf(model, sheetIdx), fail = reason => ({ ok: false, reason, month, per: {}, extra: { gp: {}, nc: {} }, unknown: [] });
    if (!sh) return fail('no_sheet');
    const cols = sh.cols, n = sh.nRows || (cols[0] ? cols[0].values.length : 0);
    /* the brand column: the text column naming the most brands */
    let sbuCol = -1, best = 0;
    cols.forEach((c, i) => {
      if (c.type !== 'text' && c.type !== 'category') return;
      const k = new Set(c.values.map(v => sbuOf(v, sbus)).filter(Boolean)).size;
      if (k > best) { best = k; sbuCol = i; }
    });
    if (sbuCol === -1) return fail('no_sbu');
    const nums = cols.map((c, i) => (c.type === 'number' ? i : -1)).filter(i => i !== -1);
    /* a month in a header or cell; a bare "November" / "নভেম্বর" is read in the target month's year */
    const ty = +String(month).slice(0, 4), tm = +String(month).slice(5, 7);
    const mo = x => monthOf(x) || (ty ? (() => { const k = monthOf(x, new Date(ty, 11, 31)); return k && +k.slice(5, 7) > tm + 6 ? (ty - 1) + k.slice(4) : k; })() : '');
    /* months across the top */
    const monthCols = nums.filter(i => mo(cols[i].name));
    let measure = -1, monthFrom = 'assumed', kind = 'sales', rowOk = () => true;
    if (monthCols.length >= 2) {
      measure = monthCols.find(i => mo(cols[i].name) === month);
      if (measure === undefined) return Object.assign(fail('no_month'), { sbuCol: cols[sbuCol].name, months: monthCols.map(i => mo(cols[i].name)) });
      monthFrom = 'column';
    } else {
      const rest = nums.filter(i => !MEAS.gp.test(cols[i].name) && !MEAS.nc.test(cols[i].name) && !cols[i].pc);
      measure = want === 'sales' ? undefined : rest.find(i => MEAS.mlr.test(cols[i].name));
      if (measure !== undefined) kind = 'mlr';
      else {
        const plain = want === 'sales' ? rest.filter(i => !MEAS.mlr.test(cols[i].name)) : rest;
        measure = plain.find(i => MEAS.sales.test(cols[i].name));
        if (measure === undefined) measure = plain.find(i => cols[i].money);
        if (measure === undefined) measure = plain[0];
      }
      if (measure === undefined) return fail('no_figure');
      const dc = cols.findIndex(c => c.type === 'date');
      const mc = dc === -1 ? cols.findIndex((c, i) => i !== sbuCol && (c.type === 'category' || c.type === 'text') && c.values.filter(v => v != null).length && c.values.filter(v => v != null).every(v => mo(v))) : -1;
      if (dc !== -1) { rowOk = i => isDate(cols[dc].values[i]) && ym(cols[dc].values[i]) === month; monthFrom = 'rows'; }
      else if (mc !== -1) { rowOk = i => mo(cols[mc].values[i]) === month; monthFrom = 'rows'; }
    }
    const unit = unitOf(cols[measure].name, (sh.title || '') + ' ' + (model.name || ''));
    /* GP % only from a percent column (or one whose values all sit in 0–100), never gross profit in taka */
    const pctLike = i => cols[i].pc || (!cols[i].money && cols[i].values.every(v => typeof v !== 'number' || (v >= 0 && v <= 100)));
    const gpCol = nums.find(i => MEAS.gp.test(cols[i].name) && pctLike(i)), ncCol = nums.find(i => MEAS.nc.test(cols[i].name));
    const per = {}, gp = {}, nc = {}, unknown = [], gpW = {}, gpV = {};
    let used = 0, last = '';
    for (let i = 0; i < n; i++) {
      const cell = cols[sbuCol].values[i], blankCell = cell == null || !String(cell).trim();
      if (!blankCell && TOTAL.test(String(cell).trim())) { last = ''; continue; }
      /* zone layouts leave the brand cell blank under its first row: carry the brand above down */
      if (blankCell && !(last && typeof cols[measure].values[i] === 'number')) continue;
      if (!rowOk(i)) { if (!blankCell) last = sbuOf(cell, sbus); continue; }
      const s = blankCell ? last : sbuOf(cell, sbus);
      if (!blankCell) last = s;
      if (!s) { const t = String(cell).trim(); if (t && unknown.indexOf(t) === -1) unknown.push(t); continue; }
      const v = cols[measure].values[i];
      if (typeof v === 'number') { per[s] = (per[s] || 0) + v * unit.mult; used++; }
      const g = gpCol !== undefined ? cols[gpCol].values[i] : null;
      if (typeof g === 'number') {
        if (gp[s] == null) gp[s] = g;
        if (typeof v === 'number' && v > 0) { gpW[s] = (gpW[s] || 0) + g * v; gpV[s] = (gpV[s] || 0) + v; }
      }
      if (ncCol !== undefined && typeof cols[ncCol].values[i] === 'number') nc[s] = (nc[s] || 0) + cols[ncCol].values[i];
    }
    /* several zone rows: GP % weighted by their sales */
    Object.keys(gpV).forEach(k => { if (gpV[k]) gp[k] = Math.round(gpW[k] / gpV[k] * 100) / 100; });
    if (!used) return Object.assign(fail(monthFrom === 'rows' ? 'no_rows_for_month' : 'no_figure'), { sbuCol: cols[sbuCol].name });
    Object.keys(per).forEach(k => { per[k] = Math.round(per[k] * 100) / 100; });
    return { ok: true, reason: '', sheet: sh.name, sbuCol: cols[sbuCol].name, measure: { name: cols[measure].name, kind }, unit, month, monthFrom, per, extra: { gp, nc }, unknown, matched: Object.keys(per).length };
  }

  /* the text column naming the most brands: { idx, n } (n distinct brands) */
  function sbuColumn(sheet, sbus) {
    let idx = -1, n = 0;
    ((sheet && sheet.cols) || []).forEach((c, i) => {
      if (c.type !== 'text' && c.type !== 'category') return;
      const k = new Set(c.values.map(v => sbuOf(v, sbus)).filter(Boolean)).size;
      if (k > n) { n = k; idx = i; }
    });
    return { idx, n };
  }

  /* ---------- a sheet's figures against the reports ----------
     reports: mlr_reports rows for the month (what the person may read); status: mlr_status rows (sbu, gate, status).
     Each row: { sbu, label, sheet, mms, diff, pct, flag:'ok'|'diff'|'none'|'incomplete', missing:[gate], sentBack } */
  function compare(fig, reports, status, sbus) {
    const lab = s => { const o = (sbus || []).find(x => x.sbu === s); return o ? o.label || s : s; };
    const order = s => { const i = (sbus || []).findIndex(x => x.sbu === s); return i === -1 ? 999 : i; };
    const live = (reports || []).filter(x => x.status !== 'rejected');
    const rows = Object.keys(fig.per || {}).sort((a, b) => order(a) - order(b)).map(sbu => {
      const sheet = fig.per[sbu], mine = live.filter(x => x.sbu === sbu);
      let mms = null, missing = [], sentBack = false;
      if (fig.measure && fig.measure.kind === 'mlr') {
        if (mine.length) mms = mine.reduce((a, x) => a + (+x.revenue || 0), 0);
        const need = (status || []).filter(x => x.sbu === sbu).map(x => x.gate);
        missing = need.filter((g, i) => need.indexOf(g) === i && !mine.some(x => x.gate === g));
        sentBack = mine.some(x => x.status === 'revision');
      } else {
        const r = mine.find(x => x.gate === 'offline');
        if (r && r.total_sales != null && r.total_sales !== '') mms = +r.total_sales;
        sentBack = !!(r && r.status === 'revision');
      }
      if (mms == null) return { sbu, label: lab(sbu), sheet, mms: null, diff: null, pct: null, flag: 'none', missing, sentBack };
      const diff = Math.round((sheet - mms) * 100) / 100, tol = Math.max(Math.abs(mms) * 0.01, 1);
      const pct = mms ? diff / mms * 100 : null;
      let flag = Math.abs(diff) > tol ? 'diff' : 'ok';
      if (missing.length) flag = mms - sheet > tol ? 'diff' : 'incomplete';
      return { sbu, label: lab(sbu), sheet, mms, diff, pct, flag, missing, sentBack };
    });
    return { rows, nDiff: rows.filter(x => x.flag === 'diff').length, n: rows.length };
  }

  /* ---------- a sheet's figures into a Brand report draft ----------
     draft: { picked:[], items:[{ sbu, total_sales, gp_pct, new_customers, method, lines }] } (mlr.js's unsent draft).
     Only the person's open brands; a field already typed is kept; direct-entry and recruitment brands are skipped. */
  const FIELDS = [['total_sales', f => f.per], ['gp_pct', f => f.extra.gp], ['new_customers', f => f.extra.nc]];
  const empty = v => v == null || String(v).trim() === '';
  function mergeDraft(draft, fig, openSbus) {
    const d = JSON.parse(JSON.stringify(draft && typeof draft === 'object' ? draft : {}));
    if (!Array.isArray(d.items)) d.items = [];
    if (!Array.isArray(d.picked)) d.picked = [];
    const filled = [], kept = [], skipped = [];
    Object.keys(fig.per || {}).forEach(sbu => {
      if ((openSbus || []).indexOf(sbu) === -1) { skipped.push({ sbu, why: 'not open' }); return; }
      let it = d.items.find(x => x.sbu === sbu);
      const route = typeof window !== 'undefined' && window.MLR && window.MLR.routeOf ? window.MLR.routeOf(sbu) : '';
      if (route) { skipped.push({ sbu, why: 'method', method: route }); return; }
      if (it && (it.method === 'direct' || it.method === 'recruit')) { skipped.push({ sbu, why: 'method', method: it.method }); return; }
      if (!it) { it = { sbu, lines: [] }; d.items.push(it); }
      const got = [];
      FIELDS.forEach(([k, src]) => {
        const v = src(fig)[sbu];
        if (v == null) return;
        if (!empty(it[k])) { if (String(it[k]) !== String(v)) kept.push({ sbu, field: k, value: it[k] }); return; }
        it[k] = k === 'total_sales' ? Math.round(v) : v; got.push(k);
      });
      if (got.length) filled.push({ sbu, fields: got });
      if (d.picked.indexOf(sbu) === -1) d.picked.push(sbu);
    });
    return { draft: d, filled, kept, skipped };
  }

  window.MAYAFEED = { planCols, planRows, sbuOf, sbuColumn, unitOf, monthOf, figures, compare, mergeDraft, sheetOf, iso, _nrm: nrm };
})();
