/* =========================================================================
   Request to submit — loaded after kpi.js.
   The System Admin and Strategic Planning ("editors") send one request for a
   month to all of Marketing or chosen teams, with a guideline PDF:
     * Brand Custodians and PR: 1) Marketing Led Revenue for each SBU, 2) KPIs.
     * Everyone else: KPIs only (their Marketing Led Revenue fills in from the
       Brand and PR reports for their SBUs).
   Each recipient sees it in the bell and on the dashboard; the sender tracks
   who is done. Done is read from data MMS already has (mlr_status, mlr_cover,
   kpi_approvals). Email goes out from the sender's own mail app.
   Tables and bucket: supabase/submit_requests.sql.
   ========================================================================= */
(function () {
  'use strict';
  const CONTACT = 'Problems? Contact Md. Abir Ul Islam, abirul.islam@akijresource.com';
  const SQL_MSG = 'Run supabase/submit_requests.sql in Supabase first.';
  const BUCKET = 'submit-guides', MAX_BYTES = 10 * 1024 * 1024;
  const fresh = () => ({
    adm: { rows: null, busy: false, err: '', missing: false, loaded: false, to: {}, data: {}, open: null, filter: 'all', email: null },
    draft: null, file: null, sending: false,
    data: {}, toRows: {}, mine: { loaded: false, missing: false, req: null, to: null }
  });
  const R = window.REQS = Object.assign(fresh(), {});

  /* ---------- helpers ---------- */
  const on = () => typeof cloudSignedIn === 'function' && cloudSignedIn() && !!cloud.sb;
  const editor = () => on() && !isGuest() && (cloud.me.role === 'admin' || cloud.me.function_key === 'sp');
  const missing = e => !!e && (e.code === 'PGRST205' || e.code === '42P01' || /schema cache|does not exist|Bucket not found/i.test(String(e.message || '')));
  const errText = (e, fallback) => missing(e) ? SQL_MSG : ((e && e.message) || fallback);
  const pad = n => String(n).padStart(2, '0');
  /* the MLR report month: last month, Dhaka time (as mlr.js reportMonth) */
  function lastMonth() {
    const d = new Date(Date.now() + (6 * 60 + new Date().getTimezoneOffset()) * 60000);
    const p = new Date(d.getFullYear(), d.getMonth() - 1, 1);
    return p.getFullYear() + '-' + pad(p.getMonth() + 1);
  }
  const monthLabel = ym => { const s = String(ym || '').slice(0, 7); return new Date(+s.slice(0, 4), +s.slice(5, 7) - 1, 1).toLocaleString('en-US', { month: 'long', year: 'numeric' }); };
  const people = n => n + ' ' + (n === 1 ? 'person' : 'people');
  function defaultMessage(label) {
    return 'Dear colleague,\n\n'
      + 'Please submit your ' + label + ' reports in AR MMS (sign in with your company account).\n\n'
      + 'Brand Custodians and PR: first submit your Marketing Led Revenue for each SBU you cover (Marketing Led Revenue page, by the 5th), then your KPIs (My KPIs).\n'
      + 'Everyone else: submit your KPIs (My KPIs). Your Marketing Led Revenue fills in from the Brand and PR reports for your SBUs.\n\n'
      + 'The attached guideline explains each step.\n\n'
      + CONTACT;
  }
  function teams() {
    const t = Object.keys(FN_KEYS).map(k => ({ key: k, label: FN_KEYS[k] }));
    if ((cloud.roster || []).some(e => e.function_key === 'cbdo')) t.push({ key: 'cbdo', label: 'CBDO' });
    return t;
  }
  /* active, non-guest people the audience covers */
  function pool(d) {
    const ros = (cloud.roster || []).filter(e => e.active !== false && !/^guest:/.test(String(e.enroll || '')));
    return d.aud === 'all' ? ros : ros.filter(e => d.teams.indexOf(e.function_key) !== -1);
  }
  function draft() {
    if (!R.draft) { const m = lastMonth(); R.draft = { month: m, aud: 'all', teams: [], msg: defaultMessage(monthLabel(m)), edited: false }; }
    return R.draft;
  }
  const isPdf = f => !!f && (f.type === 'application/pdf' || (!f.type && /\.pdf$/i.test(f.name || '')));
  const safeName = n => { let s = String(n || 'guideline.pdf').replace(/[^\w.\- ()]+/g, '_').replace(/^\.+/, '').slice(-120); if (!/\.pdf$/i.test(s)) s += '.pdf'; return s; };
  const sizeTxt = b => b >= 1048576 ? (Math.round(b / 104857.6) / 10) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB';
  function refresh() { if (typeof ui !== 'undefined' && (ui.view === 'admin' || ui.view === 'requests')) renderView(); }

  /* ---------- sender: load ---------- */
  async function loadAdmin() {
    if (!editor()) return;
    if (R.adm.busy) { R.adm.again = true; return; }   /* asked again while loading: load once more after */
    const A = R.adm;
    A.busy = true; A.err = ''; A.again = false;
    try {
      const r = await cloud.sb.from('submit_requests').select('*').order('created_at', { ascending: false }).limit(12);
      if (r.error) throw r.error;
      const rows = (r.data || []).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)) || (b.id - a.id));
      const tos = await Promise.all(rows.map(q => cloud.sb.from('submit_request_to').select('*').eq('request_id', q.id).limit(1000)));
      const to = {};
      rows.forEach((q, i) => { if (tos[i].error) throw tos[i].error; to[q.id] = tos[i].data || []; });
      const data = {}, lists = rows.length ? await sbuLists() : null;
      for (const m of [...new Set(rows.map(q => mkey(q.month)))]) {
        const inMonth = rows.filter(q => mkey(q.month) === m);
        await monthData(m, () => kpiForSender(inMonth, to), data, lists);
      }
      Object.assign(A, { rows, to, data, missing: false });
    } catch (e) {
      A.missing = missing(e); A.err = A.missing ? '' : errText(e, 'Could not load the requests.');
    } finally {
      A.busy = false; A.loaded = true;
      if (A !== R.adm) return;                       /* reset meanwhile: this result is stale */
      if (A.again) { loadAdmin(); return; }
      refresh();
    }
  }

  /* ---------- sender: compose ---------- */
  function countText(d) { const n = pool(d).length; return n ? people(n) + ' will get this request.' : 'Nobody matches yet: choose at least one team.'; }
  function composeHtml() {
    const d = draft(), all = d.aud === 'all';
    return `<div class="card req-card" style="padding:16px 18px;margin:0 0 14px">
      <h3 style="margin:0 0 4px">Send a request to submit</h3>
      <p class="muted" style="margin:0 0 12px">Brand Custodians and PR are asked for their Marketing Led Revenue first, then their KPIs. Everyone else is asked for their KPIs only. Nothing is sent until you press a send button.</p>
      <div class="form-grid">
        <div class="field"><label for="reqMonth">Reports for</label><input type="month" id="reqMonth" class="input" value="${esc(d.month)}"></div>
        <div class="field"><label for="reqPdf">Guideline PDF (10 MB at most)</label><input type="file" id="reqPdf" accept="application/pdf,.pdf">
          <small class="muted" id="reqPdfName">${R.file ? esc(R.file.name) + ' · ' + esc(sizeTxt(R.file.size)) : 'No file attached yet.'}</small></div>
        <div class="field span-2"><label>Who gets it</label>
          <div style="display:flex;gap:16px;flex-wrap:wrap">
            <label><input type="radio" name="reqAud" value="all"${all ? ' checked' : ''}> All Marketing</label>
            <label><input type="radio" name="reqAud" value="teams"${all ? '' : ' checked'}> Chosen teams</label>
          </div>
          <div class="req-teams" style="display:flex;gap:6px 14px;flex-wrap:wrap;margin-top:6px">
            ${teams().map(t => `<label class="muted"><input type="checkbox" class="req-team" value="${esc(t.key)}"${d.teams.indexOf(t.key) !== -1 ? ' checked' : ''}${all ? ' disabled' : ''}> ${esc(t.label)}</label>`).join('')}
          </div>
          <strong id="reqCount" style="margin-top:6px">${esc(countText(d))}</strong></div>
        <div class="field span-2"><label for="reqMsg">Message</label><textarea id="reqMsg" rows="11" maxlength="4000">${esc(d.msg)}</textarea></div>
      </div>
      <div class="toolbar" style="margin-top:12px;gap:8px">
        <button type="button" class="btn primary" data-action="req-send"${R.sending ? ' disabled' : ''}>📨 <span>${R.sending ? 'Sending…' : 'Send in MMS'}</span></button>
        <button type="button" class="btn" data-action="req-email-draft">✉️ <span>Send by email</span></button>
      </div></div>`;
  }
  /* KPI rows of every recipient: a sender-only function, since Strategic Planning cannot read every kpi_approvals row */
  async function kpiForSender(reqs, to) {
    const out = new Set();
    for (const q of reqs) {
      const r = await cloud.sb.rpc('submit_request_kpi_done', { p_request: q.id });
      if (!r.error) { (r.data || []).forEach(x => out.add(typeof x === 'string' ? x : x.enroll || x.submit_request_kpi_done)); continue; }
      /* function not created yet: what this person's own read rules show */
      const ens = (to[q.id] || []).map(x => x.enroll);
      for (let i = 0; i < ens.length; i += 200) {
        const k = await cloud.sb.from('kpi_approvals').select('enroll').eq('month', mdate(q.month)).in('enroll', ens.slice(i, i + 200));
        if (!k.error) (k.data || []).forEach(x => out.add(x.enroll));
      }
    }
    return [...out];
  }

  /* ---------- sender: tracking ---------- */
  const teamName = fn => fn === 'cbdo' ? 'CBDO' : (FN_KEYS[fn] || fn || '—');
  function senderRows(q) {
    const D = R.adm.data[mkey(q.month)];
    return (R.adm.to[q.id] || []).map(t => {
      const p = personOf(t.enroll) || { enroll: t.enroll, name: t.enroll };
      const s = statusIn(D, q, t.enroll, t) || { mlr: 'na', kpi: 'todo', mlrDone: 0, mlrAll: 0 };
      return { to: t, p, s, done: finished(s) };
    }).sort((a, b) => (a.done - b.done) || String(a.p.name || '').localeCompare(String(b.p.name || '')));
  }
  const yes = '<span style="color:var(--success,#15803d);font-weight:700">✓</span>';
  function listHtml() {
    const rows = R.adm.rows || [];
    if (!rows.length) return R.adm.loaded ? '<p class="muted">No requests sent yet.</p>' : '<p class="muted">Loading…</p>';
    return `<table class="data-table"><thead><tr><th scope="col">Reports for</th><th scope="col">Sent</th><th scope="col">Progress</th><th scope="col" class="right"></th></tr></thead><tbody>
      ${rows.map(q => { const sr = senderRows(q), d = sr.filter(x => x.done).length;
        return `<tr class="req-row"><td>${esc(monthLabel(q.month))}${q.closed_at ? ' <span class="muted">(closed)</span>' : ''}</td>
          <td>${esc(new Date(q.created_at).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }))}</td>
          <td>done ${d} of ${sr.length}</td>
          <td class="right"><button type="button" class="btn sm${R.adm.open === q.id ? ' primary' : ''}" data-action="req-open" data-id="${esc(q.id)}">${R.adm.open === q.id ? 'Shown below' : 'Show'}</button></td></tr>`; }).join('')}
      </tbody></table>`;
  }
  function detailHtml(q) {
    const all = senderRows(q), rows = R.adm.filter === 'open' ? all.filter(x => !x.done) : all;
    const left = all.filter(x => !x.done).length;
    const mlrCell = s => s.mlr === 'na' ? '—' : s.mlr === 'unknown' ? '<span title="Could not load">?</span>' : s.mlr === 'none' ? 'No SBUs' : (s.mlr === 'done' ? yes + ' ' : '') + s.mlrDone + ' of ' + s.mlrAll;
    return `<div class="card" style="padding:14px 18px;margin:12px 0">
      <h3 style="margin:0 0 8px">${esc(monthLabel(q.month))} — ${esc(people(all.length))}, ${all.length - left} done</h3>
      <div class="toolbar" style="gap:8px;flex-wrap:wrap;margin:0 0 10px">
        <label class="muted"><input type="checkbox" id="reqOnlyOpen"${R.adm.filter === 'open' ? ' checked' : ''}> Not finished only</label>
        <span style="flex:1"></span>
        ${q.closed_at ? '' : `<button type="button" class="btn sm" data-action="req-remind" data-id="${esc(q.id)}"${left ? '' : ' disabled'}>🔔 <span>Remind the rest</span></button>`}
        <button type="button" class="btn sm" data-action="req-email" data-id="${esc(q.id)}">✉️ <span>Send by email</span></button>
        ${q.closed_at ? '' : `<button type="button" class="btn sm" data-action="req-close" data-id="${esc(q.id)}">Close request</button>`}
      </div>
      ${R.adm.email === q.id ? emailCard(q, rows.map(x => x.to)) : ''}
      <div class="table-wrap flat"><table class="data-table"><thead><tr><th scope="col">Name</th><th scope="col">Team</th><th scope="col">Opened</th><th scope="col">Marketing Led Revenue</th><th scope="col">KPIs</th></tr></thead><tbody>
        ${rows.map(x => `<tr data-enroll="${esc(x.to.enroll)}"><td>${esc(x.p.name || x.to.enroll)}${x.done ? '' : ' <small class="muted">Not finished</small>'}</td><td>${esc(teamName(x.p.function_key))}</td>
          <td>${x.to.seen_at ? yes : '—'}</td><td>${mlrCell(x.s)}</td><td>${x.s.kpi === 'done' ? yes : '—'}</td></tr>`).join('') || '<tr><td colspan="5" class="muted">Everyone has finished.</td></tr>'}
      </tbody></table></div></div>`;
  }
  function renderAdmin() {
    if (!editor()) return `<div class="callout">${icon('alert', 18)}<div>Only the System Admin and Strategic Planning send requests to submit.</div></div>`;
    if (!R.adm.loaded && !R.adm.busy) setTimeout(loadAdmin, 0);
    if (R.adm.missing) return `<div class="callout">${icon('alert', 18)}<div>${esc(SQL_MSG)}</div></div>`;
    const open = (R.adm.rows || []).find(q => q.id === R.adm.open);
    return composeHtml()
      + (R.adm.email === 'draft' ? emailCard(null, null) : '')
      + (R.adm.err ? `<div class="callout">${icon('alert', 18)}<div>${esc(R.adm.err)}</div></div>` : '')
      + `<div class="card" style="padding:14px 18px"><h3 style="margin:0 0 8px">Sent requests</h3>${listHtml()}</div>`
      + (open ? detailHtml(open) : '');
  }

  /* ---------- sender: remind and close (each asks first) ---------- */
  function remind(id) {
    const q = (R.adm.rows || []).find(x => String(x.id) === String(id));
    if (!q) return;
    const left = senderRows(q).filter(x => !x.done);
    if (!left.length) { toast('Everyone has finished.', 'info'); return; }
    confirmDialog({
      title: 'Send a reminder to ' + people(left.length) + '?',
      message: 'Each of them gets the request in their bell again. Nothing goes to anyone who has finished.',
      confirmLabel: 'Send reminder',
      onConfirm: async () => {
        const at = new Date().toISOString(), ens = left.map(x => x.to.enroll);
        for (let i = 0; i < ens.length; i += 200) {
          const u = await cloud.sb.from('submit_request_to').update({ reminded_at: at }).eq('request_id', q.id).in('enroll', ens.slice(i, i + 200));
          if (u.error) { toast(errText(u.error, 'Could not send the reminder.'), 'danger'); return; }
        }
        toast('Reminder sent to ' + people(ens.length) + '.', 'success');
        R.adm.loaded = false; loadAdmin();
      }
    });
  }
  function closeReq(id) {
    const q = (R.adm.rows || []).find(x => String(x.id) === String(id));
    if (!q) return;
    confirmDialog({
      title: 'Close the ' + monthLabel(q.month) + ' request?',
      message: 'It leaves everyone\'s bell and dashboard. The tracking stays here.',
      confirmLabel: 'Close request', danger: true,
      onConfirm: async () => {
        const u = await cloud.sb.from('submit_requests').update({ closed_at: new Date().toISOString() }).eq('id', q.id);
        if (u.error) { toast(errText(u.error, 'Could not close the request.'), 'danger'); return; }
        toast('Request closed.', 'success');
        R.adm.loaded = false; loadAdmin();
      }
    });
  }

  /* ---------- send by email: the sender's own mail app, PDF attached by hand ---------- */
  const LINK_MAX = 1800;
  function emailLinks(req, rows) {
    const addrs = [], none = [];
    (rows || []).forEach(t => { const p = personOf(t.enroll); const a = p && String(p.email || '').trim(); if (a) { if (addrs.indexOf(a) === -1) addrs.push(a); } else none.push((p && p.name) || t.enroll); });
    const bcc = addrs.join(','), subject = 'AR MMS: please submit your ' + monthLabel(req.month) + ' reports';
    const body = String(req.message || '').trim() + '\n\nOpen AR MMS: ' + location.origin + '/' + '\n\nThe guideline PDF is attached.';
    const enc = encodeURIComponent;
    let gmail = 'https://mail.google.com/mail/?view=cm&fs=1&bcc=' + enc(bcc) + '&su=' + enc(subject) + '&body=' + enc(body);
    let mailto = 'mailto:?bcc=' + enc(bcc) + '&subject=' + enc(subject) + '&body=' + enc(body);
    const tooLong = gmail.length > LINK_MAX || mailto.length > LINK_MAX;
    if (tooLong) { gmail = null; mailto = null; }
    return { gmail, mailto, bcc, subject, body, tooLong, none };
  }
  function emailCard(q, rows) {
    const d = draft();
    const req = q || { month: d.month + '-01', message: d.msg };
    const L = emailLinks(req, rows || pool(d).map(e => ({ enroll: e.enroll })));
    R.adm.lastEmail = L;
    const pdfLine = q ? (q.pdf_path ? `<button type="button" class="btn sm" data-action="req-dl" data-id="${esc(q.id)}">⬇ Download the PDF</button>` : '')
      : (R.file ? `<span class="muted">Attach ${esc(R.file.name)} (the file you chose above).</span>` : '<span class="muted">Choose the guideline PDF above, then attach it.</span>');
    return `<div class="callout req-email" style="display:block;margin:0 0 12px">
      <strong>Send by email from your own mail</strong>
      <p style="margin:4px 0">Bcc: ${esc(people(L.bcc ? L.bcc.split(',').length : 0))} · Subject: ${esc(L.subject)}</p>
      <p style="margin:4px 0"><strong>Attach the guideline PDF before sending.</strong> ${pdfLine}</p>
      ${L.tooLong ? '<p style="margin:4px 0">The list is too long for a link: copy the addresses and the message into a new email instead.</p>' : ''}
      <div style="display:flex;flex-wrap:wrap;gap:8px;margin:6px 0">
        ${L.tooLong ? '' : `<a class="btn sm primary" target="_blank" rel="noopener" href="${esc(L.gmail)}">Open in Gmail</a><a class="btn sm" href="${esc(L.mailto)}">Open in Outlook / mail app</a>`}
        <button type="button" class="btn sm" data-action="req-copy-addr">Copy addresses</button>
        <button type="button" class="btn sm" data-action="req-copy-msg">Copy message</button>
      </div>
      ${L.none.length ? `<p class="muted" style="margin:4px 0">No email on file: ${esc(L.none.join(', '))}. They still get it in MMS.</p>` : ''}
      <p class="muted" style="margin:4px 0">Nothing is sent from MMS: your mail app opens with the email written, and you press send there.</p></div>`;
  }
  async function copy(text, what) {
    try { await navigator.clipboard.writeText(text); toast(what + ' copied.', 'success'); }
    catch (e) { toast('Could not copy. Select and copy it by hand.', 'warning'); }
  }
  async function download(id) {
    const q = (R.adm.rows || []).find(x => String(x.id) === String(id));
    if (!q || !q.pdf_path) return;
    const w = window.open('', '_blank');
    const s = await cloud.sb.storage.from(BUCKET).createSignedUrl(q.pdf_path, 3600, { download: q.pdf_name || 'guideline.pdf' });
    if (s.error || !s.data) { if (w && w.close) w.close(); toast(errText(s.error, 'Could not get the PDF.'), 'danger'); return; }
    if (w && !w.closed) w.location = s.data.signedUrl; else window.location.href = s.data.signedUrl;
  }

  /* ---------- sender: send in MMS ---------- */
  async function send() {
    if (R.sending || !editor()) return;
    const d = draft(), f = R.file;
    if (!f) { toast('Attach the guideline PDF first.', 'warning'); return; }
    if (!isPdf(f) || f.size > MAX_BYTES) { toast('Attach a PDF of 10 MB or less.', 'warning'); return; }
    const ppl = pool(d);
    if (!ppl.length) { toast('Choose at least one team.', 'warning'); return; }
    if (!/^\d{4}-\d{2}$/.test(d.month)) { toast('Choose the month first.', 'warning'); return; }
    const msg = String(d.msg || '').trim().slice(0, 4000);
    if (!msg) { toast('Write the message first.', 'warning'); return; }
    R.sending = true; refresh();
    let req = null, path = '';
    const undo = async () => {
      if (path) { try { await cloud.sb.storage.from(BUCKET).remove([path]); } catch (e) { /* best effort */ } }
      if (req) { try { await cloud.sb.from('submit_requests').delete().eq('id', req.id); } catch (e) { /* best effort */ } }
    };
    try {
      const ins = await cloud.sb.from('submit_requests').insert({ month: d.month + '-01', message: msg, audience: d.aud === 'all' ? { all: true } : { teams: d.teams.slice() } }).select('*');
      if (ins.error) throw ins.error;
      req = (ins.data || [])[0];
      if (!req) throw new Error('Could not create the request.');
      const name = safeName(f.name), p = req.id + '/' + name;
      const up = await cloud.sb.storage.from(BUCKET).upload(p, f, { contentType: 'application/pdf', upsert: false });
      if (up.error) throw up.error;
      path = p;
      const u = await cloud.sb.from('submit_requests').update({ pdf_path: p, pdf_name: name }).eq('id', req.id);
      if (u.error) throw u.error;
      const rows = ppl.map(e => ({ request_id: req.id, enroll: e.enroll }));
      for (let i = 0; i < rows.length; i += 500) {
        const t = await cloud.sb.from('submit_request_to').insert(rows.slice(i, i + 500));
        if (t.error) throw t.error;
      }
      toast('Request sent to ' + people(rows.length) + '.', 'success');
      R.draft = null; R.file = null;
      R.adm.loaded = false;
    } catch (e) {
      await undo();
      toast(errText(e, 'Could not send the request.'), 'danger');
    } finally { R.sending = false; refresh(); }
  }

  /* ---------- done: read from what MMS already has ----------
     MLR (brand: the SBUs they cover, gate offline; pr: every active SBU, gate pr) is done for an SBU
     when its mlr_status row is not missing or rejected. KPIs are done when any kpi_approvals row
     exists for the person and month. */
  const GATE = { brand: 'offline', pr: 'pr' };
  const mkey = m => String(m || '').slice(0, 7);
  const mdate = m => mkey(m) + '-01';
  /* the SBU list and the Brand Custodian cover: read once per load, shared by every month */
  async function sbuLists() {
    const [s, c] = await Promise.all([cloud.sb.from('mlr_sbus').select('*'), cloud.sb.from('mlr_cover').select('*')]);
    const bad = r => !r || !!r.error;
    return { sbus: bad(s) ? [] : (s.data || []), cover: bad(c) ? [] : (c.data || []), sbusErr: bad(s), coverErr: bad(c) };
  }
  async function monthData(month, kpiOf, into, lists) {
    const [L, st, k] = await Promise.all([
      lists || sbuLists(),
      cloud.sb.rpc('mlr_status', { p_month: mdate(month) }),
      kpiOf(mdate(month))
    ]);
    (into || R.data)[mkey(month)] = {
      sbus: L.sbus, cover: L.cover, sbusErr: L.sbusErr, coverErr: L.coverErr,
      st: (st && !st.error && st.data) || [], stErr: !st || !!st.error, kpi: new Set(k || [])
    };
  }
  /* the signed-in person's own KPI rows for the month */
  async function myKpi(month) {
    const r = await cloud.sb.from('kpi_approvals').select('enroll').eq('enroll', cloud.me.enroll).eq('month', month).limit(1);
    return r.error ? [] : (r.data || []).map(x => x.enroll);
  }
  function personOf(enroll) { return enroll === cloud.me.enroll ? cloud.me : ((cloud.roster || []).find(e => e.enroll === enroll) || null); }
  /* public: the sender's figures when loaded, else the signed-in person's own */
  function status(req, enroll) {
    if (!req) return null;
    const k = mkey(req.month);
    return statusIn(R.adm.data[k] || R.data[k], req, enroll, R.toRows[req.id + '|' + enroll] || ((R.adm.to[req.id] || []).find(x => x.enroll === enroll)));
  }
  function statusIn(D, req, enroll, to) {
    if (!D || !req) return null;
    const p = personOf(enroll), gate = GATE[(p && p.function_key) || ''];
    let mlr = 'na', mlrDone = 0, mlrAll = 0;
    if (gate && (D.stErr || (gate === 'pr' ? D.sbusErr : D.coverErr))) {
      mlr = 'unknown';   /* a list failed to load: never shown as done or "No SBUs" */
    } else if (gate) {
      const list = gate === 'pr' ? D.sbus.filter(s => s.active !== false).map(s => s.sbu) : D.cover.filter(c => c.enroll === enroll).map(c => c.sbu);
      mlrAll = list.length;
      mlrDone = list.filter(s => { const r = D.st.find(x => x.sbu === s && x.gate === gate); return !!r && r.status !== 'missing' && r.status !== 'rejected'; }).length;
      mlr = !mlrAll ? 'none' : mlrDone === mlrAll ? 'done' : 'todo';
    }
    return { mlr, mlrDone, mlrAll, kpi: D.kpi.has(enroll) ? 'done' : 'todo', seen: !!(to && to.seen_at && !(to.reminded_at && to.reminded_at > to.seen_at)) };
  }
  const finished = s => !!s && s.kpi === 'done' && (s.mlr === 'na' || s.mlr === 'done' || s.mlr === 'none');
  const mineStatus = q => statusIn(R.data[mkey(q.month)], q, cloud.me.enroll, R.toRows[q.id + '|' + cloud.me.enroll]);

  /* ---------- recipient: load, count, opened ---------- */
  async function load(notify) {
    if (!on() || isGuest()) return;
    const me = cloud.me.enroll, before = count(), shown = bannerHtml();
    try {
      const t = await cloud.sb.from('submit_request_to').select('*').eq('enroll', me).limit(200);
      if (t.error) throw t.error;
      const tos = t.data || [];
      tos.forEach(x => { R.toRows[x.request_id + '|' + me] = x; });
      let pick = null;
      if (tos.length) {
        const r = await cloud.sb.from('submit_requests').select('*').in('id', tos.map(x => x.request_id)).is('closed_at', null);
        if (r.error) throw r.error;
        const reqs = (r.data || []).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)) || (b.id - a.id));
        let lists = null;
        for (const q of reqs.slice(0, 3)) {
          lists = lists || await sbuLists();
          await monthData(q.month, myKpi, null, lists);
          if (!finished(mineStatus(q))) { pick = q; break; }
        }
      }
      R.mine = { loaded: true, missing: false, req: pick, to: pick ? R.toRows[pick.id + '|' + me] : null };
    } catch (e) {
      R.mine = { loaded: true, missing: missing(e), req: null, to: null };
    }
    if (notify && R.mine.req && count() > before) toast('Please submit your ' + monthLabel(R.mine.req.month) + ' reports — open the bell to see.', 'info');
    if (typeof ui !== 'undefined' && ui.view === 'dashboard' && bannerHtml() !== shown && !document.body.classList.contains('modal-open')) renderView();
  }
  function count() {
    const m = R.mine, to = m && m.to;
    return m && m.req && to && (!to.seen_at || (to.reminded_at && to.reminded_at > to.seen_at)) ? 1 : 0;
  }
  async function markSeen() {
    const m = R.mine;
    if (!m || !m.req || !m.to || !count()) return;
    const at = new Date().toISOString();
    const u = await cloud.sb.from('submit_request_to').update({ seen_at: at }).eq('request_id', m.req.id).eq('enroll', cloud.me.enroll);
    if (u.error) return;
    m.to.seen_at = at;
    if (typeof renderOrdersBell === 'function') renderOrdersBell();
  }
  async function openGuide() {
    const q = R.mine && R.mine.req;
    if (!q || !q.pdf_path) { toast('This request has no guideline attached.', 'warning'); return; }
    const w = window.open('', '_blank');   /* opened now, before the wait, so the browser allows it */
    const s = await cloud.sb.storage.from(BUCKET).createSignedUrl(q.pdf_path, 3600);
    if (s.error || !s.data || !s.data.signedUrl) { if (w && w.close) w.close(); toast(errText(s.error, 'Could not open the guideline.'), 'danger'); return; }
    if (w && !w.closed) w.location = s.data.signedUrl; else window.location.href = s.data.signedUrl;
    markSeen();
  }

  /* ---------- recipient: what they see ---------- */
  const tick = on => on ? '<span class="req-tick" style="color:var(--success,#15803d);font-weight:700">✓</span> ' : '';
  function stepsHtml(q) {
    const s = mineStatus(q) || { mlr: 'na', kpi: 'todo' };
    const li = 'style="margin:0 0 8px;display:flex;flex-wrap:wrap;gap:6px 10px;align-items:center"';
    const kpiBtn = '<a class="btn sm primary" href="#/kpi/report">Open My KPIs</a>';
    let h = '';
    if (s.mlr !== 'na') {
      h += s.mlr === 'unknown'
        ? `<li ${li}><span>① Marketing Led Revenue — Could not load your Marketing Led Revenue status. Try again later.</span><a class="btn sm" href="#/mlr">Open Marketing Led Revenue</a></li>`
        : s.mlr === 'none'
        ? `<li ${li}><span>① Marketing Led Revenue — No SBUs assigned to you yet — ask the admin.</span></li>`
        : `<li ${li}><span>${tick(s.mlr === 'done')}① Marketing Led Revenue — ${s.mlrDone} of ${s.mlrAll} SBUs</span>${s.mlr === 'done' ? '' : '<a class="btn sm" href="#/mlr">Open Marketing Led Revenue</a>'}</li>`;
      h += `<li ${li}><span>${tick(s.kpi === 'done')}② KPIs (after ①)</span>${kpiBtn}</li>`;
    } else {
      h += `<li ${li}><span>${tick(s.kpi === 'done')}② KPIs</span>${kpiBtn}</li>`;
      h += `<li ${li}><span class="muted">Your Marketing Led Revenue fills in from the Brand and PR reports for your SBUs.</span></li>`;
    }
    return `<ul style="list-style:none;padding:0;margin:8px 0">${h}</ul>`;
  }
  function cardInner(q, withMessage) {
    return `<h3 style="margin:0 0 2px">📋 ${esc(monthLabel(q.month))} reports</h3>
      <p class="muted" style="margin:0">Please submit these in AR MMS.</p>
      ${stepsHtml(q)}
      ${withMessage && q.message ? `<details style="margin:0 0 8px"><summary>Message</summary><p style="white-space:pre-wrap;margin:6px 0 0">${esc(q.message)}</p></details>` : ''}
      <div style="display:flex;flex-wrap:wrap;gap:8px 14px;align-items:center">
        ${q.pdf_path ? '<button type="button" class="btn sm" data-action="req-pdf">📄 Guideline (PDF)</button>' : ''}
        <small class="muted">${esc(CONTACT)}</small></div>`;
  }
  function bannerHtml() {
    const q = R.mine && R.mine.req;
    return q ? `<div class="card req-banner" style="padding:14px 18px;margin:0 0 16px;border-left:4px solid var(--primary,#1d4ed8)">${cardInner(q, false)}</div>` : '';
  }
  function hasTab() { return !!(R.mine && R.mine.req); }
  function tabHtml() {
    const q = R.mine && R.mine.req;
    if (!q) return { tools: '', body: '<p class="muted" style="padding:12px">No requests to submit right now.</p>' };
    setTimeout(markSeen, 0);
    return { tools: '', body: `<div class="req-banner" style="padding:12px">${cardInner(q, true)}</div>` };
  }

  /* ---------- wiring ---------- */
  document.addEventListener('click', e => {
    const el = e.target && e.target.closest ? e.target.closest('[data-action^="req-"]') : null;
    if (!el) return;
    e.preventDefault(); e.stopPropagation();
    const a = el.dataset.action;
    const id = el.dataset.id ? (isNaN(+el.dataset.id) ? el.dataset.id : +el.dataset.id) : null;
    if (a === 'req-send') send();
    else if (a === 'req-pdf') openGuide();
    else if (a === 'req-open') { R.adm.open = R.adm.open === id ? null : id; R.adm.email = null; refresh(); }
    else if (a === 'req-remind') remind(id);
    else if (a === 'req-close') closeReq(id);
    else if (a === 'req-email') { R.adm.open = id; R.adm.email = R.adm.email === id ? null : id; refresh(); }
    else if (a === 'req-email-draft') { R.adm.email = R.adm.email === 'draft' ? null : 'draft'; refresh(); }
    else if (a === 'req-copy-addr') copy((R.adm.lastEmail || {}).bcc || '', 'Addresses');
    else if (a === 'req-copy-msg') { const L = R.adm.lastEmail || {}; copy((L.subject || '') + '\n\n' + (L.body || ''), 'Message'); }
    else if (a === 'req-dl') download(id);
  });
  function onField(e) {
    const t = e.target;
    if (t && t.id === 'reqOnlyOpen' && e.type === 'change') { R.adm.filter = t.checked ? 'open' : 'all'; refresh(); return; }
    if (!t || !t.closest || !t.closest('.req-card')) return;
    const d = draft();
    if (t.id === 'reqMonth') {
      if (/^\d{4}-\d{2}$/.test(t.value)) { d.month = t.value; if (!d.edited) { d.msg = defaultMessage(monthLabel(d.month)); const m = document.getElementById('reqMsg'); if (m) m.value = d.msg; } }
    } else if (t.id === 'reqMsg') { d.msg = t.value; d.edited = true; }
    else if (t.name === 'reqAud') { d.aud = t.value === 'teams' ? 'teams' : 'all'; document.querySelectorAll('.req-team').forEach(c => { c.disabled = d.aud === 'all'; }); }
    else if (t.classList.contains('req-team')) { d.teams = Array.prototype.filter.call(document.querySelectorAll('.req-team'), c => c.checked).map(c => c.value); }
    else if (t.id === 'reqPdf') {
      const f = t.files && t.files[0];
      R.file = f || null;
      const n = document.getElementById('reqPdfName');
      if (n) n.textContent = f ? f.name + ' · ' + sizeTxt(f.size) + (isPdf(f) && f.size <= MAX_BYTES ? '' : ' — attach a PDF of 10 MB or less') : 'No file attached yet.';
    }
    const c = document.getElementById('reqCount'); if (c) c.textContent = countText(d);
  }
  document.addEventListener('input', onField);
  document.addEventListener('change', onField);

  /* Strategic Planning sends too, but only System Admins open the Admin Panel: its own page as well */
  VIEWS.requests = { title: 'Request to submit', render: () => pageHead('Reports', 'Request to submit', 'Ask Marketing to submit their Marketing Led Revenue and KPIs for a month, with the guideline PDF.') + renderAdmin() };
  const home = NAV.find(g => (g.items || []).some(i => i.view === 'kpi' || i.view === 'tasks'));
  if (home && !home.items.some(i => i.view === 'requests')) {
    const at = home.items.findIndex(i => i.view === 'kpi');
    home.items.splice(at === -1 ? home.items.length : at + 1, 0, { view: 'requests', label: 'Request to submit', icon: 'send' });
  }

  Object.assign(R, {
    isEditor: editor,
    renderAdmin,
    load, count, tabHtml, bannerHtml, status, hasTab,
    emailLinks,
    defaultMessage,
    _mine: () => R.mine,
    _reset: () => { Object.assign(R, fresh()); }
  });
  window.reqLoad = load;
  window.reqCount = count;
  window.reqTabHtml = tabHtml;
})();
