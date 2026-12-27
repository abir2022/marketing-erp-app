/* AKIJ Mediplex Marketing Led Revenue (rule approved 27 Dec 2026). Every bill goes into one group only:
   Tracked > Stated > Doctor referral > Other.  Marketing Led Revenue = Tracked + Stated + Estimate
   (the estimate is daily revenue above the June-July line, from August 2026; held at the month's net revenue).
   "Assumed" (to Dec 2026 only) is shown beside it and never added. Patient IDs stay in the browser. */
(function () {
  const ANSWERS = ['Facebook', 'Billboard', 'Caravan', 'Leaflet', 'SMS', 'Health camp', 'Event', 'News'];
  const NOT_MARKETING = ['Friend or family', 'Passing by', 'Doctor', 'Other', 'Unknown'];
  const FOLLOW_DAYS = 90, DAY = 86400000;

  function csvRows(text) {
    const t = String(text || '').replace(/^﻿/, ''), first = t.split(/\r?\n/)[0] || '';
    const sep = first.indexOf('\t') >= 0 ? '\t' : ',', rows = []; let row = [], cell = '', q = false;
    for (let i = 0; i < t.length; i++) {
      const c = t[i];
      if (q) { if (c === '"') { if (t[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
      else if (c === '"' && cell === '') q = true;
      else if (c === sep) { row.push(cell.trim()); cell = ''; }
      else if (c === '\n') { row.push(cell.trim()); rows.push(row); row = []; cell = ''; }
      else if (c !== '\r') cell += c;
    }
    row.push(cell.trim()); rows.push(row);
    return rows.filter(r => r.some(x => x !== ''));
  }
  /* yyyy-mm-dd, dd/mm/yyyy, dd-mm-yyyy or an Excel date number -> yyyy-mm-dd ('' when not a date) */
  function isoDate(v) {
    const s = String(v == null ? '' : v).trim(); let y, m, d, x;
    if (/^\d{5}(\.\d+)?$/.test(s)) return new Date(Date.UTC(1899, 11, 30) + Math.floor(+s) * DAY).toISOString().slice(0, 10);
    if ((x = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) { y = +x[1]; m = +x[2]; d = +x[3]; }
    else if ((x = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/))) { d = +x[1]; m = +x[2]; y = +x[3]; }
    else return '';
    const t = new Date(Date.UTC(y, m - 1, d));
    return t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? t.toISOString().slice(0, 10) : '';
  }
  const money = v => { const x = parseFloat(String(v == null ? '' : v).replace(/,/g, '')); return isFinite(x) ? x : 0; };
  const days = (a, b) => (Date.parse(b) - Date.parse(a)) / DAY;
  const col = (head, re) => head.findIndex(h => re.test(h));
  const heads = r => (r || []).map(h => String(h).toLowerCase().replace(/[\s_\-]+/g, ' ').trim());

  /* the headings are not always on the first line: the sales report has title rows above them */
  function table(text) {
    const rows = csvRows(text);
    let at = rows.slice(0, 20).findIndex(r => { const h = heads(r); return h.some(x => /date/.test(x)) && h.some(x => /^(net|gross)/.test(x)); });
    if (at < 0) at = 0;
    return { h: heads(rows[at]), rows: rows.slice(at + 1).filter(r => !/^(total|grand total|printed by)/i.test(r[0] || '')) };
  }
  const PID = /^(patient|customer) ?(id|code|no)/, REF = /^referr?er|^referred|^refd/, BILL_NO = /^bill ?(no|number|id)?$/, CODE = /^(campaign|offer)( ?code| ?id)?$|^code$/;
  const COLS = [['bill_no', BILL_NO], ['patient_id', PID], ['bill_date', /date/], ['net_amount', /^net/], ['gross', /^gross/], ['discount', /^discount/], ['refund', /^refund/],
    ['referrer', REF], ['heard_from', /^heard|how did/], ['campaign_code', CODE]];
  /* keep only the columns the rule uses, so names and phone numbers never stay in the form */
  function clean(text) {
    const t = table(text), at = COLS.map(([name, re]) => [name, col(t.h, re)]).filter(x => x[1] >= 0);
    if (!at.some(x => x[0] === 'bill_date')) return String(text || '');
    const q = v => /[",\n\t]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
    return [at.map(x => x[0]).join(',')].concat(t.rows.map(r => at.map(x => q(String(r[x[1]] || ''))).join(','))).join('\n');
  }

  /* several report files into one table, keeping only the columns the rule uses */
  function merge(texts) {
    const parts = texts.map(x => csvRows(clean(x))).filter(r => r.length);
    const head = COLS.map(c => c[0]).filter(n => parts.some(p => p[0].indexOf(n) >= 0));
    const q = v => /[",\n\t]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
    const out = [head.join(',')];
    parts.forEach(p => { const at = head.map(n => p[0].indexOf(n)); p.slice(1).forEach(r => out.push(at.map(i => q(i < 0 ? '' : String(r[i] || ''))).join(','))); });
    return out.join('\n');
  }

  /* Estimated marketing effect: daily revenue above the line June to July was already on. Part of MLR (decision of 27 Dec 2026). */
  function estimate(bills, month) {
    const ym = String(month).slice(0, 7), by = new Map();
    bills.forEach(b => { const m = b.date.slice(0, 7), x = by.get(m) || { net: 0, days: new Set() }; x.net += b.amount; x.days.add(b.date); by.set(m, x); });
    const jun = by.get('2026-06'), jul = by.get('2026-07');
    if (!jun || !jul || ym < '2026-08') return null;
    const a = jun.net / jun.days.size, b = jul.net / jul.days.size, step = b - a, months = [], after = m => (+m.slice(0, 4) - 2026) * 12 + +m.slice(5) - 7;   /* months after July 2026 */
    [...by.keys()].sort().filter(m => m >= '2026-08' && m <= ym).forEach(m => {
      const x = by.get(m), expected = b + step * after(m), actual = x.net / x.days.size;
      months.push({ month: m, actual: Math.round(actual), expected: Math.round(expected), days: x.days.size, extra: Math.round((actual - expected) * x.days.size) });
    });
    const now = months.find(x => x.month === ym);
    return { jun: Math.round(a), jul: Math.round(b), step: Math.round(step), months, month_value: now ? Math.max(now.extra, 0) : 0, total: months.reduce((t, x) => t + Math.max(x.extra, 0), 0) };
  }

  function calc(billText, leadText, month, campText, mmsCodes) {
    /* a code counts only when the MMS made it (Campaign Register) */
    const plain = v => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, ''), made = new Map((mmsCodes || []).map(c => [plain(c), c])), strange = new Set();
    const t = table(billText), h = t.h;
    const cBill = col(h, BILL_NO), cId = col(h, PID), cDate = col(h, /date/), cNet = col(h, /^net/), cGross = col(h, /^gross/), cDisc = col(h, /^discount/), cRef = col(h, /^refund/),
      cDoc = col(h, REF), cHeard = col(h, /^heard|how did/), cCode = col(h, CODE);
    const missing = [cId < 0 && cBill < 0 && 'patient_id (or bill_no)', cDate < 0 && 'bill_date', cNet < 0 && cGross < 0 && 'net_amount', cDoc < 0 && 'referrer'].filter(Boolean);
    if (missing.length) return { rows: 0, error: 'The bill table needs the column(s): ' + missing.join(', ') + '.' };
    const noId = cId < 0;
    const camp = new Map(), cr = csvRows(campText), ch = heads(cr[0]), kBill = col(ch, BILL_NO), kCode = col(ch, /code|campaign/);
    if (cr.length && (kBill < 0 || kCode < 0)) return { rows: 0, error: 'The campaign bill list needs the columns bill_no and campaign_code.' };
    cr.slice(1).forEach(r => { const b = String(r[kBill] || '').trim(), c = String(r[kCode] || '').trim(); if (b && c) camp.set(b, c); });
    let bad = 0; const bills = [], unknown = new Set(), used = new Set();
    t.rows.forEach((r, i) => {
      const billNo = cBill < 0 ? '' : String(r[cBill] || '').trim();
      const id = noId ? 'bill:' + (billNo || i) : String(r[cId] || '').trim(), date = isoDate(r[cDate]);
      if (!id || !date) { bad++; return; }
      const amount = cNet >= 0 && String(r[cNet] || '') !== '' ? money(r[cNet]) : money(r[cGross]) - money(r[cDisc]) - money(r[cRef]);
      const heard = cHeard < 0 ? '' : String(r[cHeard] || '').trim(); let code = cCode < 0 ? '' : String(r[cCode] || '').trim();
      if (camp.has(billNo)) { used.add(billNo); if (!code) code = camp.get(billNo); }
      if (/^(-|0|na|n\/a|none|no)$/i.test(code)) code = '';
      if (code) { if (made.has(plain(code))) code = made.get(plain(code)); else { strange.add(code.toUpperCase()); code = ''; } }
      const known = a => a.some(x => x.toLowerCase() === heard.toLowerCase());
      if (heard && !known(ANSWERS) && !known(NOT_MARKETING)) unknown.add(heard);
      bills.push({ id, date, amount, doctor: String(r[cDoc] || '').trim(), stated: known(ANSWERS), heard, code: /^(|-|0|na|n\/a|none|no)$/i.test(code) ? '' : code });
    });
    const leads = new Map(), lr = csvRows(leadText), lh = heads(lr[0]), lId = col(lh, /^patient ?(id|code|no)/), lDate = col(lh, /date/);
    if (lr.length && (lId < 0 || lDate < 0)) return { rows: 0, error: 'The lead list needs the columns patient_id and lead_date.' };
    lr.slice(1).forEach(r => { const id = String(r[lId] || '').trim(), d = isoDate(r[lDate]); if (id && d) { if (!leads.has(id)) leads.set(id, []); leads.get(id).push(d); } });

    bills.sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
    const first = new Map(), follow = new Map(), ym = String(month).slice(0, 7), interim = ym <= '2026-12';
    const byCode = new Map();
    const out = { rows: bills.length, bad, no_id: noId, unmatched_bills: camp.size - used.size, tracked: 0, stated: 0, doctor: 0, other: 0, assumed: 0, total: 0, n_bills: 0, n_tracked: 0, n_stated: 0, n_new: 0, n_leads: leads.size, interim };
    const newIds = new Set();
    bills.forEach(b => {
      if (!first.has(b.id)) first.set(b.id, b.date);
      const isNew = !noId && b.date === first.get(b.id), doctor = b.doctor !== '' && !/^self$/i.test(b.doctor);
      const f = follow.get(b.id), within = g => f && f.group === g && days(f.start, b.date) <= FOLLOW_DAYS;
      const lead = (leads.get(b.id) || []).some(d => d <= b.date && days(d, b.date) <= FOLLOW_DAYS);
      const group = b.code || lead || within('tracked') ? 'tracked' : (isNew && !doctor && b.stated) || within('stated') ? 'stated' : doctor ? 'doctor' : 'other';
      if (isNew && !f && (group === 'tracked' || group === 'stated')) follow.set(b.id, { group, start: b.date });
      if (b.date.slice(0, 7) !== ym) return;
      out.n_bills++; out.total += b.amount; out[group] += b.amount;
      if (b.code) { const k = byCode.get(b.code) || { code: b.code, bills: 0, amount: 0 }; k.bills++; k.amount += b.amount; byCode.set(b.code, k); }
      if (group === 'tracked') out.n_tracked++; if (group === 'stated') out.n_stated++;
      if (!noId && first.get(b.id).slice(0, 7) === ym) newIds.add(b.id);
      if (interim && group === 'other' && isNew && !b.heard && /^self$/i.test(b.doctor)) out.assumed += b.amount;
    });
    ['tracked', 'stated', 'doctor', 'other', 'assumed', 'total'].forEach(k => { out[k] = Math.round(out[k] * 100) / 100; });
    out.n_new = newIds.size; out.proven = Math.round((out.tracked + out.stated) * 100) / 100;
    out.codes = [...byCode.values()].sort((a, b) => b.amount - a.amount);
    out.unknown_codes = [...strange];
    out.estimate = estimate(bills, month);
    out.estimated = out.estimate ? out.estimate.month_value : 0;
    /* Tracked + Stated + Estimate; marketing cannot have brought more than the month's net revenue */
    out.capped = out.proven + out.estimated > out.total;
    out.mlr = Math.round(Math.max(Math.min(out.proven + out.estimated, out.total), 0) * 100) / 100;
    out.first_date = bills.length ? bills[0].date : ''; out.unknown_answers = [...unknown];
    return out;
  }
  const BILL_HEAD = 'bill_no,patient_id,bill_date,net_amount,referrer,heard_from,campaign_code', LEAD_HEAD = 'patient_id,lead_date,source', CAMP_HEAD = 'bill_no,campaign_code';
  function section(it, label, esc) {
    const bx = 'border:1px solid var(--border,#e2e8f0);border-radius:10px;padding:10px 12px;margin:0 0 10px;background:var(--surface,#fff)', hd = 'margin:0 0 4px;font-size:14px';
    const v = k => esc(it[k] == null ? '' : it[k]), saved = it.method === 'patient';
    return `<div class="mlr-patient" style="margin-top:10px">
      <p class="small muted" style="margin:0 0 8px">Mediplex rule: each patient bill goes into <b>one</b> group only. <b>Marketing Led Revenue = Tracked + Stated + Estimate.</b> No ROMI yet.</p>
      <div style="${bx}"><h4 style="${hd}">Step 1. Get the two blank tables</h4>
        <button type="button" class="btn sm mlr-ptpl" data-t="bills">Download the bill table (CSV)</button>
        <button type="button" class="btn sm mlr-ptpl" data-t="leads" style="margin-left:6px">Download the lead list (CSV)</button><button type="button" class="btn sm mlr-ptpl" data-t="camp" style="margin-left:6px">Download the campaign bill list (CSV)</button>
        <p class="small muted" style="margin:6px 0 0">You do not need a bill table if you have the <b>Daily Sales Report Details</b> from the billing system: load it as it is in step 2.</p></div>
      <div style="${bx}"><h4 style="${hd}">Step 2. Patient bills: every bill from June 2026 to the end of ${esc(label)}</h4>
        <ul class="small muted" style="margin:0 0 8px 18px;padding:0">
          <li>The <b>Daily Sales Report Details</b> works as it is (Bill No, Entry Date/Time, Net Billable, Referred By Doctor). Names are dropped when the file is read.</li>
          <li><b>Customer ID</b> (or patient_id): add this column to the report. Without it, only campaign bills can be counted.</li>
          <li><b>net_amount</b>: Tk after discount and refund.</li>
          <li><b>referrer</b>: SELF, or the doctor or hospital.</li>
          <li><b>heard_from</b> (answer at first registration): ${ANSWERS.join(', ')} count as marketing. ${NOT_MARKETING.join(', ')} do not. Leave blank if not asked.</li>
          <li><b>campaign_code</b>: the code the MMS made for the campaign (see Campaign Register), for example MPX-26-0004. Blank if none.</li></ul>
        <div class="field" style="margin:0 0 8px"><label>Choose the sales report files (Excel or CSV). Select all of them together.</label><input type="file" multiple class="mlr-pfile" data-to="p_bills" accept=".xlsx,.xls,.csv,.txt"></div>
        <div class="field" style="margin:0"><label>Or paste from Excel, with the headings</label><textarea class="mlr-pin" data-k="p_bills" rows="4" placeholder="${BILL_HEAD}">${saved ? v('p_bills') : ''}</textarea></div></div>
      <div style="${bx}"><h4 style="${hd}">Step 3. Match bills to campaigns</h4>
        <p class="small muted" style="margin:0 0 6px"><b>A. Campaign bill list</b>: one line for each bill where the counter took a campaign offer: the Bill No and the MMS campaign code (for example MPX-26-0004). Not needed if your bill table already has campaign_code.</p>
        <div class="field" style="margin:0 0 8px"><label>Choose the file (.xlsx or .csv)</label><input type="file" class="mlr-pfile" data-to="p_camp" accept=".xlsx,.csv,.txt"></div>
        <div class="field" style="margin:0 0 10px"><label>Or paste from Excel, with the headings</label><textarea class="mlr-pin" data-k="p_camp" rows="3" placeholder="${CAMP_HEAD}">${saved ? v('p_camp') : ''}</textarea></div>
        <p class="small muted" style="margin:0 0 6px"><b>B. Marketing lead list</b> (needs patient_id):</p>
        <p class="small muted" style="margin:0 0 6px">People registered by the caravan, health camps, Facebook forms or WhatsApp. Mediplex matches the phone number to the patient ID. A bill counts if it is within ${FOLLOW_DAYS} days after the lead date.</p>
        <div class="field" style="margin:0 0 8px"><label>Choose the file (.xlsx or .csv)</label><input type="file" class="mlr-pfile" data-to="p_leads" accept=".xlsx,.csv,.txt"></div>
        <div class="field" style="margin:0"><label>Or paste from Excel, with the headings</label><textarea class="mlr-pin" data-k="p_leads" rows="3" placeholder="${LEAD_HEAD}">${saved ? v('p_leads') : ''}</textarea></div></div>
      <div class="mlr-pprev small" style="margin:0 0 10px;padding:10px 12px;background:var(--surface-2,#f1f5f9);border-radius:10px"></div>
      <div style="${bx}"><h4 style="${hd}">Step 4. Evidence and note</h4>
        <div class="field" style="margin:0 0 8px"><label>Link to the bill file and lead list</label><input type="url" class="mlr-pin" data-k="p_evidence" value="${saved ? v('romi_link') : ''}" placeholder="https://drive.google.com/…"></div>
        <div class="field" style="margin:0"><label>Note: where the figures come from and anything unusual</label><textarea class="mlr-pin" data-k="p_note" rows="2" maxlength="1000">${saved ? v('notes') : ''}</textarea></div></div>
      <p class="small muted" style="margin:0">Patient codes stay on this computer. Only the totals are sent.</p>
    </div>`;
  }
  /* the working, step by step, in plain words */
  function working(r, fmt) {
    const h4 = t => '<div style="font-weight:700;margin:12px 0 4px">' + t + '</div>';
    const name = m => new Date(m + '-01T00:00:00Z').toLocaleString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' });
    let h = h4('How Marketing Led Revenue is worked out') +
      '<div><b>Tracked</b> (' + fmt(r.tracked) + ') and <b>Stated</b> (' + fmt(r.stated) + ') are bills linked to marketing by an MMS campaign code, a lead record or the patient\'s own answer. They are added when there are any.</div>';
    const e = r.estimate;
    if (!e) return h + '<div class="muted">No estimate: it needs every bill from June 2026, and starts from August 2026.</div>';
    const cell = 'style="padding:2px 8px;text-align:right;border-bottom:1px solid #e2e8f0"';
    const row = (c, tag) => '<tr>' + c.map(x => '<' + tag + ' ' + cell + '>' + x + '</' + tag + '>').join('') + '</tr>';
    return h + h4('Estimate (added to Tracked and Stated)') +
      '<div>1. Daily revenue before the large campaigns: June ' + fmt(e.jun) + ', July ' + fmt(e.jul) + '. Rise in one month = <b>' + fmt(e.step) + '</b>.</div>' +
      '<div>2. Without marketing, each later month is assumed to add the same ' + fmt(e.step) + ' a day to July.</div>' +
      '<div>3. Extra revenue = (actual a day &minus; expected a day) &times; days with bills.</div>' +
      '<div style="overflow-x:auto"><table style="border-collapse:collapse;margin:6px 0">' + row(['Month', 'Actual a day', 'Expected a day', 'Days', 'Extra revenue'], 'th') +
      e.months.map(m => row([name(m.month), fmt(m.actual), fmt(m.expected), m.days, fmt(m.extra)], 'td')).join('') + '</table></div>' +
      '<div><b>This month: ' + fmt(e.month_value) + ' BDT. August to this month: ' + fmt(e.total) + ' BDT.</b></div>' +
      '<div class="muted" style="margin-top:4px">The estimate is not proof: it treats all growth above that line as due to marketing, and a new centre also grows by itself. A Tracked or Stated bill can also be inside that growth, so it may be counted twice.</div>';
  }
  /* result box, from a fresh calculation or from a saved report */
  function summary(r, fmt, esc) {
    const nameOf = code => window.MLR_REG && window.MLR_REG.codeName ? window.MLR_REG.codeName(code) : null;
    const pc = x => r.total > 0 ? ' (' + (Math.round(x / r.total * 1000) / 10) + '%)' : '';
    const line = (name, x, note) => '<tr><td style="padding:2px 10px 2px 0">' + name + '</td><td style="padding:2px 10px;text-align:right"><b>' + fmt(x) + '</b>' + pc(x) + '</td><td class="muted" style="padding:2px 0">' + note + '</td></tr>';
    let warn = '';
    if (r.no_id) warn += 'No patient_id column: only campaign bills are counted. Stated and Assumed cannot be worked out. ';
    if (r.unmatched_bills > 0) warn += r.unmatched_bills + ' Bill No(s) in the campaign list are not in the sales report. ';
    if (r.first_date && r.first_date > '2026-06-30') warn += 'The first bill in the table is dated ' + r.first_date + '. Include every bill from June 2026, or returning patients look new. ';
    if (r.bad) warn += r.bad + ' row(s) without a patient ID or a readable date were left out. ';
    if (r.unknown_answers && r.unknown_answers.length) warn += 'heard_from answers not on the list, so not counted: ' + esc(r.unknown_answers.slice(0, 6).join(', ')) + '.';
    const strange = r.unknown_codes || [];
    if (strange.length) warn += 'Not counted: code(s) the MMS did not make: ' + esc(strange.slice(0, 6).join(', ')) + '. Check them or register the campaign. ';
    return (warn ? '<div style="color:#b45309;font-weight:600;margin-bottom:6px">' + warn + '</div>' : '') +
      fmt(r.n_bills) + ' bills this month' + (r.no_id ? '' : ', ' + fmt(r.n_new) + ' new patients') + ', net revenue ' + fmt(r.total) + ' BDT.' +
      '<table style="margin:6px 0">' + line('1. Tracked', r.tracked, fmt(r.n_tracked) + ' bills with a code or a lead record') + line('2. Stated', r.stated, fmt(r.n_stated) + ' bills, patient said marketing brought them') +
      line('3. Doctor referral', r.doctor, 'not counted') + line('4. Everything else', r.other, 'not counted') + '</table>' +
      (r.codes && r.codes.length ? '<div class="muted" style="margin:0 0 4px">By campaign code: ' + r.codes.map(c => esc(c.code) + (nameOf(c.code) ? ' (' + esc(nameOf(c.code)) + ')' : '') + ' ' + fmt(c.amount) + ' (' + fmt(c.bills) + ' bills)').join(', ') + '</div>' : '') +
      '<b>Marketing Led Revenue = Tracked ' + fmt(r.tracked) + ' + Stated ' + fmt(r.stated) + ' + Estimate ' + fmt(r.estimated || 0) + ' = ' + fmt(r.mlr) + ' BDT</b>' +
      (r.capped ? '<div style="color:#b45309">Held at the month\'s net revenue.</div>' : '') +
      working(r, fmt) +
      (r.interim ? '<div class="muted" style="margin-top:4px">Assumed (weak): ' + fmt(r.assumed) + ' BDT, new self-referred patients nobody asked. Shown only up to December 2026, never added.</div>' : '');
  }
  window.MLR_PATIENT = { calc, clean, merge, csvRows, section, summary, ANSWERS, NOT_MARKETING, BILL_HEAD, LEAD_HEAD, CAMP_HEAD };
})();
