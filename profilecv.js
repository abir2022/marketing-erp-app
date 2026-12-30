/* Download a profile as PDF or Word (window.PROFILECV): a CV with the Control Tower banner.
   model() decides what it holds; pdf() and word() draw the same model, so both files always say the same.
   It never holds scores, targets, achievements, revenue figures, leave or approvals: people share this file outside the MMS.
   Everything is made in the browser; nothing is sent anywhere. Needs KPISCORE.zip for the Word file. */
(function () {
  'use strict';
  const NAVY = '0D2547', BLUE = '1D4ED8', INK = '1E293B', MUTE = '5B6B82', LINE = 'D5DDEA', SOFT = 'F1F5FC';
  const FREQ = { daily: 'Daily', weekly: 'Weekly', monthly: 'Monthly', quarterly: 'Quarterly', yearly: 'Yearly' };
  const clean = s => String(s == null ? '' : s).replace(/\r/g, '').replace(/[\u0000-\u0008\u000b-\u001f\ufffe\uffff]/g, ' ');
  const one = s => clean(s).replace(/\s+/g, ' ').trim();

  /* ---------------- what the file says ---------------- */
  /* one line per activity: how often it was done, when last, and whether it is still to do */
  function activities(cal, name) {
    const done = [], duties = [], plan = [], today = todayISO();
    let times = 0;
    (cal || []).forEach(c => {
      if (!c || !one(c.activity) || !perfIsOwn(c, name)) return;
      const freq = c.frequency || 'once', repeats = freq !== 'once', o = c.statusOverrides || {}, d = c.doneOn || {};
      const type = c.meetingId ? 'Meeting' : c.category || '', task = one(c.activity), ev = String(c.evidence || '').match(/https?:\/\/\S+/);
      if (repeats) {
        const days = Object.keys(d).concat(Object.keys(o)).filter((k, i, a) => /^\d{4}-/.test(k) && a.indexOf(k) === i && (d[k] || o[k] === 'done') && (!o[k] || o[k] === 'done')).sort();
        duties.push({ task, freq, type });
        if (days.length) { times += days.length; done.push({ task, type, n: days.length, date: days[days.length - 1], ev: ev && ev[0] }); }
        return;
      }
      const fin = c.status === 'done' || Object.keys(o).some(k => o[k] === 'done' && (!c.endDate || k === c.endDate)), date = (c.timeline === 'range' && c.endDate) || c.date || '';
      if (fin) { times++; done.push({ task, type, n: 1, date, ev: ev && ev[0] }); }
      else if (!date || date >= today || c.status === 'in_progress') plan.push({ task, type, date, status: c.status === 'in_progress' ? 'In progress' : 'Planned' });
    });
    done.sort((a, b) => b.date.localeCompare(a.date)); plan.sort((a, b) => (a.date || '9').localeCompare(b.date || '9'));
    return { done, duties, plan, times };
  }
  async function load(enroll) {
    const e = rosterBy('enroll', enroll), sb = cloud.sb, jd = orgJd(enroll) || {}, self = enroll === cloud.me.enroll;
    const [det, st, kp, cov, un] = await Promise.all([
      sb.from('employee_details').select('*').eq('enroll', enroll), sb.from('employee_state').select('enroll,data').eq('enroll', enroll),
      sb.from('kpi_defs').select('name,sort_order').eq('enroll', enroll).eq('active', true), sb.from('mlr_cover').select('sbu').eq('enroll', enroll), sb.from('mlr_sbus').select('*')]);
    if (st.error) throw st.error;
    const row = (st.data || [])[0], base = EMPLOYEE_DATA[e.name];
    /* the open calendar may hold changes that are not saved yet */
    const cal = cloud.viewing === e.name ? state.calendar : row && row.data && Array.isArray(row.data.calendar) ? row.data.calendar : (base && base.calendar) || [];
    const units = un.error ? [] : un.data || [], label = s => { const u = units.find(x => x.sbu === s), b = u && u.parent && units.find(x => x.sbu === u.parent); return u ? (u.label || s) + (b ? ' (' + (b.label || b.sbu) + ')' : '') : s; };
    const own = canReadDoc('brand') ? (state.sbus || []).filter(s => gwIds(s).indexOf(enroll) !== -1).map(buLabel) : [];
    return { e, jd, det: det.error ? {} : (det.data || [])[0] || {}, cal, own, cover: cov.error ? [] : (cov.data || []).map(x => label(x.sbu)),
      kpis: kp.error ? [] : (kp.data || []).sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0)).map(k => one(k.name)).filter((n, i, a) => n && a.indexOf(n) === i),
      /* somebody whose calendar this person may not read: their finished work is left out, not shown as none */
      hidden: !row && !self && !canViewPerson(e.name) };
  }
  function model(x, opt) {
    const { e, jd } = x, post = orgList().find(n => String(n.enroll) === String(e.enroll)), sup = supervisorOf(e), a = activities(x.cal, e.name);
    const title = one((post && post.title) || e.designation || jd.designation), fn = FN_KEYS[e.function_key] || '', brands = x.own.length ? x.own : x.cover;
    const team = cloud.roster.filter(p => p.active !== false && p.enroll !== e.enroll && reportsToEnroll(p, e)).length, B = [], h = t => B.push({ h: t });
    const num = n => n.toLocaleString('en-IN');
    if (!x.hidden) B.push({ tiles: [[num(a.times), 'Activities completed'], [num(a.done.filter(d => d.type === 'Innovative').length), 'Innovative work completed'], [num(a.duties.length), 'Regular responsibilities'], [num(x.kpis.length), 'KPIs owned']] });
    if (one(jd.purpose)) { h('Profile'); B.push({ p: one(jd.purpose) }); }
    h('Position');
    B.push({ kv: [['Name', e.name], ['Designation', title], ['Function', fn], ['Section', jd.section], ['Company', 'AKIJ Resource'], ['Location', jd.location], ['Enroll ID', e.enroll], ['Email', e.email],
      ['Reports to', sup ? sup.name + (sup.designation ? ', ' + sup.designation : '') : ''], ['Leads', team ? team + (team === 1 ? ' person' : ' people') : ''],
      [x.own.length ? 'Brand Custodian of' : 'Works on', brands.join(', ')]].map(([k, v]) => [k, one(v)]).filter(r => r[1]) });
    [['role_profile', 'Role profile'], ['job_description', 'Job description']].forEach(([k, l]) => { if (one(x.det[k])) { h(l); text(x.det[k], B); } });
    if (x.kpis.length) { h('Key performance areas'); B.push({ list: x.kpis }); }
    if (a.done.length && !x.hidden) {
      h('Completed work');
      B.push({ table: ['Activity', 'Type', 'Times done', 'Last done'].concat(opt.evidence ? ['Evidence'] : []), w: opt.evidence ? [46, 14, 12, 15, 13] : [57, 15, 12, 16], rows: a.done.map(d => [d.task, d.type || '–', String(d.n), d.date ? fmtDate(d.date) : '–'].concat(opt.evidence ? [d.ev ? { url: d.ev, t: 'Open' } : '–'] : [])) });
    }
    if (a.duties.length) { h('Regular responsibilities'); Object.keys(FREQ).forEach(f => { const l = a.duties.filter(d => d.freq === f).map(d => d.task).filter((t, i, z) => z.indexOf(t) === i); if (l.length) { B.push({ sub: FREQ[f] }); B.push({ list: l }); } }); }
    if (a.plan.length && !x.hidden) { h('Current and planned work'); B.push({ table: ['Activity', 'Type', 'Date', 'Status'], w: [54, 15, 16, 15], rows: a.plan.map(d => [d.task, d.type || '–', d.date ? fmtDate(d.date) : '–', d.status]) }); }
    return { name: e.name, role: [title, fn].filter(Boolean).join(' · '), line: [e.email, one(jd.location)].filter(Boolean).join('  |  '), chips: brands, blocks: B, photo: photos.map[e.enroll] || '', initials: orgInitials(e.name).toUpperCase(), date: fmtDate(todayISO()) };
  }
  /* a pasted text: blank lines divide paragraphs, lines that start with a dash, dot or star are bullets */
  function text(s, B) {
    let list = null;
    clean(s).split('\n').forEach(l => {
      const t = one(l), m = t.match(/^(?:[-–•*▪●◦]|\u2022)\s+(.+)$/);
      if (!t) { list = null; return; }
      if (m) { if (!list) B.push({ list: list = [] }); list.push(m[1]); } else { list = null; B.push({ p: t }); }
    });
  }
  /* text and links: [{ t, url }] */
  function parts(s) {
    const out = [], re = /https?:\/\/[^\s<>"]+[^\s<>".,;:!?)\]]/g; let at = 0, m;
    s = String(s);
    while ((m = re.exec(s))) { if (m.index > at) out.push({ t: s.slice(at, m.index) }); out.push({ t: m[0], url: m[0] }); at = m.index + m[0].length; }
    if (at < s.length) out.push({ t: s.slice(at) });
    return out;
  }

  /* ---------------- the banner picture: the colours and round photo of the Control Tower's welcome banner ---------------- */
  async function banner(m, w, h) {
    const k = 3, c = document.createElement('canvas'), g = c.getContext('2d'); c.width = Math.round(w * k); c.height = Math.round(h * k); g.scale(k, k);
    g.fillStyle = '#fff'; g.fillRect(0, 0, w, h);
    const box = (x, y, bw, bh, r) => { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + bw, y, x + bw, y + bh, r); g.arcTo(x + bw, y + bh, x, y + bh, r); g.arcTo(x, y + bh, x, y, r); g.arcTo(x, y, x + bw, y, r); g.closePath(); };
    /* linear-gradient(120deg) as CSS draws it */
    const an = 120 * Math.PI / 180, sx = Math.sin(an), sy = -Math.cos(an), L = Math.abs(w * sx) + Math.abs(h * sy), gr = g.createLinearGradient(w / 2 - sx * L / 2, h / 2 - sy * L / 2, w / 2 + sx * L / 2, h / 2 + sy * L / 2);
    gr.addColorStop(0, '#' + NAVY); gr.addColorStop(1, '#' + BLUE); box(0, 0, w, h, 14); g.fillStyle = gr; g.fill();
    const R = 40, cx = 24 + R, cy = h / 2;
    g.beginPath(); g.arc(cx, cy, R + 3, 0, 7); g.fillStyle = 'rgba(255,255,255,.6)'; g.fill();
    let im = null;
    if (m.photo) im = await new Promise(ok => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = m.photo; });
    g.save(); g.beginPath(); g.arc(cx, cy, R, 0, 7); g.clip();
    if (im) { const s = Math.max(2 * R / im.width, 2 * R / im.height); g.fillStyle = '#fff'; g.fillRect(cx - R, cy - R, 2 * R, 2 * R); g.drawImage(im, cx - im.width * s / 2, cy - im.height * s / 2, im.width * s, im.height * s); }
    else { g.fillStyle = '#dbe7ff'; g.fillRect(cx - R, cy - R, 2 * R, 2 * R); g.fillStyle = '#' + NAVY; g.font = '700 28px Poppins, Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(m.initials, cx, cy + 1); }
    g.restore();
    return { bytes: jpeg(c), w: c.width, h: c.height };
  }
  function jpeg(c) { const b = atob(c.toDataURL('image/jpeg', .92).split(',')[1]), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; }

  /* ---------------- PDF ---------------- */
  /* widths of the standard Helvetica fonts, characters 32 to 126; the fonts are part of every PDF reader */
  const WD = ['278 278 355 556 556 889 667 191 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 278 278 584 584 584 556 1015 667 667 722 722 667 611 778 722 278 500 667 556 833 722 778 667 778 722 667 611 722 667 944 667 667 611 278 278 278 469 556 333 556 556 500 556 556 278 556 556 222 222 500 222 833 556 556 556 556 333 500 278 556 500 722 500 500 500 334 260 334 584',
    '278 333 474 556 556 889 722 238 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 333 333 584 584 584 611 975 722 722 722 722 667 611 778 722 278 556 722 611 833 722 778 667 778 722 667 611 722 667 944 667 667 611 333 278 333 584 556 333 556 611 556 611 556 333 611 611 278 278 556 278 889 611 611 611 611 389 556 333 611 556 778 556 556 500 389 280 389 584'].map(s => s.split(' ').map(Number));
  const XTRA = { '\u2013': [150, 556, 556], '\u2014': [151, 1000, 1000], '\u2018': [145, 222, 278], '\u2019': [146, 222, 278], '\u201c': [147, 333, 500], '\u201d': [148, 333, 500], '\u2022': [149, 350, 350], '\u2026': [133, 1000, 1000], '\u00b7': [183, 278, 278], '\u00a0': [160, 278, 278], '\u00d7': [215, 584, 584], '\u00ae': [174, 737, 737], '\u2122': [153, 1000, 1000], '\u00b0': [176, 400, 400] };
  const SWAP = { '\u2010': '-', '\u2011': '-', '\u2012': '\u2013', '\u2212': '-', '\u2192': '->', '\u25cf': '\u2022', '\u25aa': '\u2022', '\u2009': ' ', '\u202f': ' ', '\u200b': '', '\ufeff': '', '\t': ' ' };
  const plain = s => String(s).replace(/[\u2010-\u2012\u2212\u2192\u25cf\u25aa\u2009\u202f\u200b\ufeff\t]/g, ch => SWAP[ch]);
  const known = s => { for (const ch of s) { const n = ch.charCodeAt(0); if (!((n >= 32 && n < 127) || XTRA[ch])) return false; } return true; };
  const wide = document.createElement('canvas').getContext('2d');
  const FACE = b => (b ? '700 ' : '400 ') + '40px "Nirmala UI","Noto Sans Bengali",Vrinda,Arial,sans-serif';
  function width(s, size, bold) {
    if (!known(s)) { wide.font = FACE(bold); return wide.measureText(s).width / 40 * size; }
    let w = 0; for (const ch of s) w += XTRA[ch] ? XTRA[ch][bold ? 2 : 1] : WD[bold ? 1 : 0][ch.charCodeAt(0) - 32];
    return w / 1000 * size;
  }
  async function pdf(m) {
    const W = 595.28, H = 841.89, M = 36, CW = W - 2 * M, pages = [], imgs = []; let P, y;
    const n2 = v => +v.toFixed(2), rgb = hex => [0, 2, 4].map(i => +(parseInt(hex.substr(i, 2), 16) / 255).toFixed(3)).join(' ');
    const lit = s => { let o = ''; for (const ch of s) { const c = XTRA[ch] ? XTRA[ch][0] : ch.charCodeAt(0); o += c > 126 ? '\\' + c.toString(8).padStart(3, '0') : /[\\()]/.test(ch) ? '\\' + ch : ch; } return o; };
    const page = () => { P = { s: '', links: [], im: [] }; pages.push(P); y = M; if (pages.length > 1) { P.s += `${rgb(BLUE)} rg ${M} ${n2(H - 30)} ${n2(CW)} 2 re f\n`; put(m.name, M, 24, 8.5, 1, NAVY); y = 52; } };
    const image = (o, x, top, w, h) => { let i = imgs.indexOf(o); if (i === -1) i = imgs.push(o) - 1; if (P.im.indexOf(i) === -1) P.im.push(i); P.s += `q ${n2(w)} 0 0 ${n2(h)} ${n2(x)} ${n2(H - top - h)} cm /I${i} Do Q\n`; };
    /* text with its baseline at y = base, measured from the top of the page; a script Helvetica does not have is drawn as a small picture */
    const put = (s, x, base, size, bold, color, bg) => {
      if (!s) return;
      if (known(s)) { P.s += `BT /F${bold ? 2 : 1} ${size} Tf ${rgb(color)} rg ${n2(x)} ${n2(H - base)} Td (${lit(s)}) Tj ET\n`; return; }
      const w = width(s, size, bold), c = document.createElement('canvas'), g = c.getContext('2d'), k = 4; c.width = Math.max(1, Math.ceil(w * k)); c.height = Math.ceil(size * 1.5 * k);
      g.fillStyle = '#' + (bg || 'FFFFFF'); g.fillRect(0, 0, c.width, c.height); g.scale(size * k / 40, size * k / 40); g.font = FACE(bold); g.fillStyle = '#' + color; g.textBaseline = 'alphabetic'; g.fillText(s, 0, 40 * 1.1);
      image({ bytes: jpeg(c), w: c.width, h: c.height }, x, base - size * 1.1, w, size * 1.5);
    };
    /* words into lines; every line is a list of { t, x, w, url } */
    const wrap = (s, size, bold, max) => {
      const lines = [[]]; let x = 0; const sp = width(' ', size, bold);
      const add = (t, url) => { const w = width(t, size, bold); lines[lines.length - 1].push({ t, x, w, url }); x += w; };
      (Array.isArray(s) ? s : parts(plain(s))).forEach(q => q.t.split(/(\s+)/).forEach(t => {
        if (!t) return;
        if (/^\s+$/.test(t)) { if (x) x += sp; return; }
        if (x && x + width(t, size, bold) > max) { lines.push([]); x = 0; }
        while (width(t, size, bold) > max) { let n = t.length - 1; while (n > 1 && width(t.slice(0, n), size, bold) > max) n--; add(t.slice(0, n), q.url); t = t.slice(n); lines.push([]); x = 0; }
        add(t, q.url);
      }));
      return lines.filter((l, i) => l.length || !i);
    };
    const line = (l, x, base, size, bold, color, bg) => {
      /* neighbouring words go into one text piece, so the text can be selected and searched */
      let run = null; const flush = () => { if (run) put(run.t, run.x, base, size, bold, color, bg); run = null; };
      l.forEach(q => {
        if (q.url) { flush(); put(q.t, x + q.x, base, size, bold, BLUE, bg); P.links.push([x + q.x, H - base - 2, x + q.x + q.w, H - base + size, q.url]); return; }
        const gap = run && q.x - run.end; if (run && known(q.t) && known(run.t) && Math.abs(gap - width(' ', size, bold)) < .01) { run.t += ' ' + q.t; run.end = q.x + q.w; return; }
        flush(); run = { t: q.t, x: x + q.x, end: q.x + q.w };
      });
      flush();
    };
    const room = h => { if (y + h > H - 50) { page(); return true; } return false; };
    page();
    /* banner */
    const tx = M + 24 + 80 + 22, tw = CW - (tx - M) - 20, nl = wrap(m.name, 22, 1, tw), rl = wrap(m.role, 10.5, 0, tw), ll = wrap([{ t: plain(m.line) }], 9, 0, tw);
    const chips = []; let cx = 0, cr = 0;
    for (let i = 0; i < m.chips.length; i++) { const t = plain(m.chips[i]), w = width(t, 8.5, 1) + 18; if (cx && cx + w > tw) { cr++; cx = 0; } if (cr > 1) { chips.more = m.chips.length - i; break; } chips.push({ t, w, x: cx, r: cr }); cx += w + 6; }
    if (chips.more) { let l = chips[chips.length - 1]; const t = '+' + (chips.more), w = width(t, 8.5, 1) + 18; if (l.x + l.w + 6 + w > tw) { chips.pop(); chips.more++; l = chips[chips.length - 1]; } chips.push({ t: '+' + chips.more, w, x: l.x + l.w + 6, r: l.r }); }
    const rows = chips.length ? chips[chips.length - 1].r + 1 : 0, th = 14 + nl.length * 26 + rl.length * 14 + (m.line ? ll.length * 13 : 0) + (rows ? 8 + rows * 23 : 0), bh = Math.max(124, th + 34);
    image(await banner(m, CW, bh), M, y, CW, bh);
    let b = y + (bh - th) / 2 + 8; put('AKIJ RESOURCE  ·  MARKETING MANAGEMENT SYSTEM', tx, b, 7.5, 1, 'DBE7FF', '17398F'); b += 6;
    nl.forEach(l => { b += 24; line(l, tx, b, 22, 1, 'FFFFFF', '17398F'); b += 2; }); b += 1;
    rl.forEach(l => { b += 14; line(l, tx, b, 10.5, 0, 'DBE7FF', '17398F'); });
    if (m.line) ll.forEach(l => { b += 13; line(l, tx, b, 9, 0, 'DBE7FF', '17398F'); });
    if (rows) {
      b += 9;
      chips.forEach(c => { const x = tx + c.x, t = b + c.r * 23, r = 9, bw = c.w, k = r * .5523, X = v => n2(x + v), Y = v => n2(H - t - v);
        P.s += `q /G1 gs 1 1 1 rg ${X(r)} ${Y(0)} m ${X(bw - r)} ${Y(0)} l ${X(bw - r + k)} ${Y(0)} ${X(bw)} ${Y(r - k)} ${X(bw)} ${Y(r)} c ${X(bw)} ${Y(r + k)} ${X(bw - r + k)} ${Y(18)} ${X(bw - r)} ${Y(18)} c ${X(r)} ${Y(18)} l ${X(r - k)} ${Y(18)} ${X(0)} ${Y(r + k)} ${X(0)} ${Y(r)} c ${X(0)} ${Y(r - k)} ${X(r - k)} ${Y(0)} ${X(r)} ${Y(0)} c f Q\n`;
        put(c.t, x + 9, t + 12, 8.5, 1, 'FFFFFF', '3B5BB5'); });
    }
    y += bh + 14;
    /* the sections; a heading never stays alone at the foot of a page */
    m.blocks.forEach((k, i) => {
      if (k.tiles) {
        const g = 8, w = (CW - 3 * g) / 4;
        k.tiles.forEach(([v, l], j) => { const x = M + j * (w + g); P.s += `${rgb(SOFT)} rg ${n2(x)} ${n2(H - y - 46)} ${n2(w)} 46 re f ${rgb(BLUE)} rg ${n2(x)} ${n2(H - y - 46)} 3 46 re f\n`; put(v, x + 13, y + 22, 17, 1, NAVY, SOFT); put(l, x + 13, y + 36, 8, 0, MUTE, SOFT); });
        y += 58;
      } else if (k.h) {
        room(70); y += 10; put(k.h.toUpperCase(), M, y + 9, 10.5, 1, BLUE); P.s += `${rgb(LINE)} rg ${M} ${n2(H - y - 15)} ${n2(CW)} .8 re f\n`; y += 23;
      } else if (k.sub) { room(32); put(k.sub, M, y + 9, 9.5, 1, NAVY); y += 15; }
      else if (k.p) { wrap(k.p, 9.5, 0, CW).forEach(l => { room(14); line(l, M, y + 9, 9.5, 0, INK); y += 13.6; }); y += 4; }
      else if (k.list) { k.list.forEach(t => { wrap(t, 9.5, 0, CW - 14).forEach((l, n) => { room(14); if (!n) put('\u2022', M + 3, y + 9, 9.5, 1, BLUE); line(l, M + 14, y + 9, 9.5, 0, INK); y += 13.4; }); y += 1.4; }); y += 4; }
      else if (k.kv) k.kv.forEach(([a, v]) => { const ls = wrap(v, 9.5, 0, CW - 120); room(16); put(a, M, y + 9, 9, 1, MUTE); ls.forEach(l => { room(14); line(l, M + 120, y + 9, 9.5, 0, INK); y += 13.4; }); y += 3; });
      else if (k.table) {
        const ws = k.w.map(v => v / 100 * CW), at = ws.map((_, j) => M + ws.slice(0, j).reduce((p, v) => p + v, 0));
        const head = () => { P.s += `${rgb(NAVY)} rg ${M} ${n2(H - y - 18)} ${n2(CW)} 18 re f\n`; k.table.forEach((t, j) => put(t, at[j] + 6, y + 12, 8.5, 1, 'FFFFFF', NAVY)); y += 18; };
        room(60); head();
        k.rows.forEach((r, n) => {
          const cells = r.map((c, j) => wrap(c && c.url ? [{ t: c.t, url: c.url }] : c, 9, 0, ws[j] - 12)), rh = Math.max(...cells.map(c => c.length)) * 12 + 7;
          if (room(Math.min(rh, 600))) head();
          cells.forEach((c, j) => c.forEach((l, q) => line(l, at[j] + 6, y + 12 + q * 12, 9, 0, j ? MUTE : INK)));
          y += rh; P.s += `${rgb(LINE)} rg ${M} ${n2(H - y)} ${n2(CW)} .6 re f\n`;
        });
        y += 6;
      }
    });
    pages.forEach((p, i) => { P = p; put('Profile of ' + m.name + '  ·  ' + m.date, M, H - 22, 8, 0, MUTE); const t = 'Page ' + (i + 1) + ' of ' + pages.length; put(t, W - M - width(t, 8, 0), H - 22, 8, 0, MUTE); });
    /* the file */
    const enc = s => { const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i) & 255; return u; };
    const hexs = s => '<FEFF' + Array.from({ length: s.length }, (_, i) => s.charCodeAt(i).toString(16).padStart(4, '0')).join('').toUpperCase() + '>';
    const objs = []; const obj = (d, bin) => objs.push([d, bin]);
    const PG = 6, IM = PG + pages.length * 2, AN = IM + imgs.length; let an = AN; const annots = [];
    obj('<< /Type /Catalog /Pages 2 0 R /Lang (en) >>'); obj(`<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => (PG + i * 2) + ' 0 R').join(' ')}] >>`);
    ['Helvetica', 'Helvetica-Bold'].forEach(f => obj(`<< /Type /Font /Subtype /Type1 /BaseFont /${f} /Encoding /WinAnsiEncoding >>`));
    obj(`<< /Title ${hexs('Profile of ' + m.name)} /Author ${hexs(m.name)} /Creator (AKIJ Resource MMS) >>`);
    pages.forEach((p, i) => {
      const ids = p.links.map(l => { annots.push(`<< /Type /Annot /Subtype /Link /Border [0 0 0] /Rect [${l.slice(0, 4).map(n2).join(' ')}] /A << /S /URI /URI (${encodeURI(decodeSafe(l[4])).replace(/[\\()]/g, c => '\\' + c)}) >> >>`); return an++ + ' 0 R'; });
      obj(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> /ExtGState << /G1 << /ca .18 >> >> /XObject << ${p.im.map(n => `/I${n} ${IM + n} 0 R`).join(' ')} >> >> /Contents ${PG + i * 2 + 1} 0 R /Annots [${ids.join(' ')}] >>`);
      obj(`<< /Length ${p.s.length} >>`, enc(p.s));
    });
    imgs.forEach(o => obj(`<< /Type /XObject /Subtype /Image /Width ${o.w} /Height ${o.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${o.bytes.length} >>`, o.bytes)); annots.forEach(a => obj(a));
    const out = [enc('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n')], off = []; let len = out[0].length; const push = u => { out.push(u); len += u.length; };
    objs.forEach(([d, bin], i) => { off.push(len); push(enc(`${i + 1} 0 obj\n${d}\n`)); if (bin) { push(enc('stream\n')); push(bin); push(enc('\nendstream\n')); } push(enc('endobj\n')); });
    const x = len; push(enc(`xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${off.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${x}\n%%EOF`));
    return new Blob(out, { type: 'application/pdf' });
  }
  const decodeSafe = u => { try { return decodeURI(u); } catch (e) { return u; } };

  /* ---------------- Word ---------------- */
  async function word(m) {
    const X = s => clean(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'), CW = 10466, PT = 12700, links = [], chips = m.chips.length > 6 ? m.chips.slice(0, 6).concat('+' + (m.chips.length - 6)) : m.chips;
    const bw = CW / 20, lines = 1 + Math.ceil(width(plain(m.name), 23, 1) / (bw - 150)) * 2 + Math.ceil(width(plain(m.role), 10.5, 0) / (bw - 150)) + (chips.length ? Math.ceil(width(plain(chips.join('   |   ')), 9.5, 1) / (bw - 150)) : 0), bh = Math.max(128, lines * 15 + 62), pic = await banner(m, bw, bh);
    const run = (t, o) => `<w:r><w:rPr>${o && o.b ? '<w:b/><w:bCs/>' : ''}${o && o.c ? `<w:color w:val="${o.c}"/>` : ''}${o && o.z ? `<w:sz w:val="${o.z}"/><w:szCs w:val="${o.z}"/>` : ''}${o && o.u ? '<w:u w:val="single"/>' : ''}</w:rPr><w:t xml:space="preserve">${X(t)}</w:t></w:r>`;
    const link = (t, url, o) => { let i = links.indexOf(url); if (i === -1) i = links.push(url) - 1; return `<w:hyperlink r:id="rL${i}">${run(t, Object.assign({}, o, { c: BLUE, u: 1 }))}</w:hyperlink>`; };
    const rich = (s, o) => s && s.url ? link(s.t, s.url, o) : parts(s).map(q => q.url ? link(q.t, q.url, o) : run(q.t, o)).join('');
    const para = (inner, style, pr) => `<w:p><w:pPr>${style ? `<w:pStyle w:val="${style}"/>` : ''}${pr || ''}</w:pPr>${inner}</w:p>`, tight = '<w:spacing w:before="0" w:after="0"/>';
    const cell = (w, inner, pr) => `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/>${pr || ''}</w:tcPr>${inner}</w:tc>`;
    const table = (ws, rows, border, mar) => `<w:tbl><w:tblPr><w:tblW w:w="${ws.reduce((a, b) => a + b, 0)}" w:type="dxa"/>${border ? `<w:tblBorders><w:bottom w:val="single" w:sz="4" w:space="0" w:color="${LINE}"/><w:insideH w:val="single" w:sz="4" w:space="0" w:color="${LINE}"/></w:tblBorders>` : ''}<w:tblLayout w:type="fixed"/><w:tblCellMar><w:top w:w="${mar}" w:type="dxa"/><w:left w:w="${border ? 110 : 0}" w:type="dxa"/><w:bottom w:w="${mar}" w:type="dxa"/><w:right w:w="110" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${ws.map(w => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>${rows}</w:tbl>`;
    const shade = c => `<w:shd w:val="clear" w:color="auto" w:fill="${c}"/>`, cx = Math.round(bw * PT), cy = Math.round(bh * PT);
    const anchor = `<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/></w:pPr><w:r><w:drawing><wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="1" behindDoc="1" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="margin"><wp:posOffset>0</wp:posOffset></wp:positionH><wp:positionV relativeFrom="margin"><wp:posOffset>0</wp:posOffset></wp:positionV><wp:extent cx="${cx}" cy="${cy}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapNone/><wp:docPr id="1" name="Banner" descr="Profile banner with the photo of ${X(m.name)}"/><wp:cNvGraphicFramePr/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="1" name="banner.jpg"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rImg"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:anchor></w:drawing></w:r></w:p>`;
    const side = 2520, top = [para(run('AKIJ RESOURCE  ·  MARKETING MANAGEMENT SYSTEM', { b: 1, c: 'DBE7FF', z: 15 }), '', tight), para(run(m.name, { b: 1, c: 'FFFFFF', z: 46 }), 'Title'), para(run(m.role, { c: 'DBE7FF', z: 21 }), '', tight), m.line ? para(run(m.line, { c: 'DBE7FF', z: 18 }), '', tight) : '', chips.length ? para(run(chips.join('   |   '), { b: 1, c: 'FFFFFF', z: 19 }), '', '<w:spacing w:before="100" w:after="0"/>') : ''].join('');
    let body = anchor + table([side, CW - side], `<w:tr><w:trPr><w:cantSplit/><w:trHeight w:val="${Math.round(bh * 20)}" w:hRule="exact"/></w:trPr>${cell(side, para('', '', tight))}${cell(CW - side, top, '<w:vAlign w:val="center"/>')}</w:tr>`, 0, 0) + para('', '', '<w:spacing w:before="0" w:after="60"/>');
    m.blocks.forEach(k => {
      if (k.tiles) { const gap = 150, w = Math.floor((CW - 3 * gap) / 4); body += table([w, gap, w, gap, w, gap, w], `<w:tr>${k.tiles.map(([v, l]) => cell(w, para(run(v, { b: 1, c: NAVY, z: 34 }), '', tight) + para(run(l, { c: MUTE, z: 16 }), '', tight), `<w:tcBorders><w:left w:val="single" w:sz="24" w:space="0" w:color="${BLUE}"/></w:tcBorders>${shade(SOFT)}<w:tcMar><w:left w:w="160" w:type="dxa"/></w:tcMar>`)).join(cell(gap, para('', '', tight)))}</w:tr>`, 0, 90) + para('', '', '<w:spacing w:before="0" w:after="0" w:line="120" w:lineRule="exact"/>'); }
      else if (k.h) body += para(run(k.h.toUpperCase()), 'Heading1');
      else if (k.sub) body += para(run(k.sub), 'Heading2');
      else if (k.p) body += para(rich(k.p));
      else if (k.list) body += k.list.map(t => para(rich(t), 'ListBullet')).join('');
      else if (k.kv) body += table([2300, CW - 2300], k.kv.map(([a, v]) => `<w:tr><w:trPr><w:cantSplit/></w:trPr>${cell(2300, para(run(a, { b: 1, c: MUTE, z: 18 }), '', tight))}${cell(CW - 2300, para(rich(v), '', tight))}</w:tr>`).join(''), 0, 30) + para('', '', '<w:spacing w:before="0" w:after="0" w:line="80" w:lineRule="exact"/>');
      else if (k.table) { const ws = k.w.map(v => Math.floor(v / 100 * CW)); body += table(ws, `<w:tr><w:trPr><w:cantSplit/><w:tblHeader/></w:trPr>${k.table.map((t, j) => cell(ws[j], para(run(t, { b: 1, c: 'FFFFFF', z: 17 }), '', tight), shade(NAVY))).join('')}</w:tr>` + k.rows.map(r => `<w:tr><w:trPr><w:cantSplit/></w:trPr>${r.map((c, j) => cell(ws[j], para(rich(c, { z: 18, c: j ? MUTE : INK }), '', tight))).join('')}</w:tr>`).join(''), 1, 50) + para('', '', '<w:spacing w:before="0" w:after="0" w:line="80" w:lineRule="exact"/>'); }
    });
    const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"', HD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n', REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/', fld = c => `<w:r><w:rPr><w:color w:val="${MUTE}"/><w:sz w:val="16"/></w:rPr><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:rPr><w:color w:val="${MUTE}"/><w:sz w:val="16"/></w:rPr><w:instrText xml:space="preserve"> ${c} </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>${run('1', { c: MUTE, z: 16 })}<w:r><w:fldChar w:fldCharType="end"/></w:r>`;
    const style = (id, name, ppr, rpr, extra) => `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/>${extra || ''}<w:qFormat/><w:pPr>${ppr}</w:pPr><w:rPr>${rpr}</w:rPr></w:style>`;
    return KPISCORE.zip([
      ['[Content_Types].xml', HD + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="jpg" ContentType="image/jpeg"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/><Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>'],
      ['_rels/.rels', HD + `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="${REL}officeDocument" Target="word/document.xml"/><Relationship Id="r2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`],
      ['docProps/core.xml', HD + `<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Profile of ${X(m.name)}</dc:title><dc:creator>${X(m.name)}</dc:creator></cp:coreProperties>`],
      ['word/_rels/document.xml.rels', HD + `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rSt" Type="${REL}styles" Target="styles.xml"/><Relationship Id="rNu" Type="${REL}numbering" Target="numbering.xml"/><Relationship Id="rFo" Type="${REL}footer" Target="footer1.xml"/><Relationship Id="rImg" Type="${REL}image" Target="media/banner.jpg"/>${links.map((u, i) => `<Relationship Id="rL${i}" Type="${REL}hyperlink" Target="${X(encodeURI(decodeSafe(u)))}" TargetMode="External"/>`).join('')}</Relationships>`],
      ['word/media/banner.jpg', pic.bytes],
      ['word/numbering.xml', HD + `<w:numbering ${NS}><w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="hybridMultilevel"/><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="340" w:hanging="240"/></w:pPr><w:rPr><w:color w:val="${BLUE}"/></w:rPr></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>`],
      ['word/footer1.xml', HD + `<w:ftr ${NS}>${para(run('Profile of ' + m.name + '  ·  ' + m.date, { c: MUTE, z: 16 }) + '<w:r><w:tab/></w:r>' + run('Page ', { c: MUTE, z: 16 }) + fld('PAGE') + run(' of ', { c: MUTE, z: 16 }) + fld('NUMPAGES'), '', `<w:tabs><w:tab w:val="right" w:pos="${CW}"/></w:tabs>` + tight)}</w:ftr>`],
      ['word/styles.xml', HD + `<w:styles ${NS}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Calibri" w:cs="Nirmala UI"/><w:color w:val="${INK}"/><w:sz w:val="21"/><w:szCs w:val="21"/><w:lang w:val="en-GB"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="90" w:line="264" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>`
        + style('Title', 'Title', '<w:spacing w:before="20" w:after="20" w:line="240" w:lineRule="auto"/>', '<w:b/><w:sz w:val="46"/>') + style('Heading1', 'heading 1', `<w:keepNext/><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="3" w:color="${LINE}"/></w:pBdr><w:spacing w:before="260" w:after="110"/><w:outlineLvl w:val="0"/>`, `<w:b/><w:color w:val="${BLUE}"/><w:sz w:val="23"/>`) + style('Heading2', 'heading 2', '<w:keepNext/><w:spacing w:before="100" w:after="50"/><w:outlineLvl w:val="1"/>', `<w:b/><w:color w:val="${NAVY}"/><w:sz w:val="21"/>`) + style('ListBullet', 'List Bullet', '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr><w:spacing w:after="40"/>', '') + '</w:styles>'],
      ['word/document.xml', HD + `<w:document ${NS}><w:body>${body}<w:sectPr><w:footerReference w:type="default" r:id="rFo"/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="720" w:right="720" w:bottom="860" w:left="720" w:header="400" w:footer="400" w:gutter="0"/></w:sectPr></w:body></w:document>`]
    ], 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
  }

  /* ---------------- the buttons in the profile pop-up ---------------- */
  /* the people who see the work part of a profile: the person, their supervisors and team, Strategic Planning and management */
  function row(enroll) {
    return `<div class="pf-dl"><strong>Download profile</strong><button type="button" class="btn sm" data-pfcv="pdf" data-id="${esc(enroll)}">${icon('file', 14)}<span>PDF</span></button><button type="button" class="btn sm" data-pfcv="word" data-id="${esc(enroll)}">${icon('file', 14)}<span>Word</span></button>
      <label class="small"><input type="checkbox" id="pfCvEv"> Add evidence links</label><p class="cell-sub">A CV with the position, role profile and all activities. No scores, targets or revenue figures.</p></div>`;
  }
  async function make(enroll, kind, opt) { const m = model(await load(enroll), opt || {}); return { blob: await (kind === 'pdf' ? pdf : word)(m), name: m.name + ' - Profile.' + (kind === 'pdf' ? 'pdf' : 'docx'), model: m }; }
  document.addEventListener('click', async ev => {
    const b = ev.target.closest && ev.target.closest('[data-pfcv]');
    if (!b || b.disabled) return;
    const s = b.querySelector('span'), was = s.textContent; b.disabled = true; s.textContent = 'Preparing…';
    try { const f = await make(b.dataset.id, b.dataset.pfcv, { evidence: !!($('#pfCvEv') || {}).checked }); KPISCORE.saveFile(f.blob, f.name); toast('Profile downloaded: ' + f.name); }
    catch (e) { toast('The file could not be made: ' + ((e && e.message) || 'please try again.'), 'danger'); }
    b.disabled = false; s.textContent = was;
  });
  window.PROFILECV = { row, make, activities };
})();
