/* My KPIs → CBDO's KPI (window.CBDOKPI): the CBDO's own KPIs, typed in the same columns as HR's KPI sheet.
   Seen and submitted by the CBDO, the System Admin and Strategic Planning; the database (supabase/cbdo_kpi.sql) has the final say.
   The CBDO gives the actual, evidence and data source. Admin and Strategic Planning can also change the KPIs, weights and
   targets, and enter the supervisor's achievement. Score = actual ÷ target (never above 100%) × weightage. */
(function () {
  'use strict';
  const C = { data: null, busy: false, err: '', month: '', draft: {}, edit: false, saving: false, team: false };
  const K = () => window.KPIM;
  const isIt = () => !!cloud.me && cloud.me.function_key === 'cbdo' && cloud.me.role === 'leadership';
  const allowed = () => typeof cloudSignedIn === 'function' && cloudSignedIn() && !isGuest() && (isIt() || full());
  const full = () => !isGuest() && (isAdmin() || isStrategic());
  const num = v => { const s = String(v == null ? '' : v).replace(/,/g, '').replace(/\s*%$/, '').trim(); return s === '' || isNaN(s) ? null : +s; };
  const r2 = v => Math.round(v * 100) / 100, show = v => v == null || v === '' ? '' : String(v);
  const err = m => /does not exist|schema cache|could not find/i.test(m || '') ? 'The CBDO\'s KPIs are not set up in the database yet. The System Admin runs the CBDO KPI SQL in Supabase once.' : m || 'Please try again.';

  /* HR's columns, in HR's order: key, title, who may fill it (own: everyone here; full: Admin and Strategic Planning), kind */
  const COLS = [['objective', 'Objective', 'edit', 'area'], ['bsc', 'BSC', 'edit'], ['name', 'KPI Name', 'edit', 'area'], ['direction', 'KPI Direction', 'edit', 'dir'], ['srf', 'SRF', 'edit'], ['uom', 'UOM', 'edit'], ['weight', 'Weightage', 'edit', 'num'],
    ['target', 'Target', 'edit', 'num'], ['actual', 'Actual', 'own', 'num'], ['benchmark', 'Benchmark', 'edit', 'num'], ['evidence', 'Evidence Data link', 'own', 'area'], ['source', 'Data Source', 'own', 'area'], ['charter', 'Kpi Charter', 'edit', 'area'], ['driver', 'Kpi Driver', 'edit', 'area'], ['sup', 'Supervisor Achievement', 'full', 'num']];

  /* ---------- the months and figures ---------- */
  function load() {
    if (C.busy) return; C.busy = true; C.err = '';
    Promise.all([cloud.sb.from('cbdo_kpi').select('*').order('id'), K().cfgReady()]).then(([r]) => {
      if (r.error) throw new Error(r.error.message);
      C.data = {}; (r.data || []).forEach(x => { C.data[x.id] = x; });
    }).catch(e => { C.err = err(e.message); }).finally(() => { C.busy = false; if (ui.view === 'kpi') renderView(); });
  }
  const now = () => K().today().slice(0, 7);
  function months() {
    const first = K().cfg.firstMonth || '2026-12', last = full() ? now() : K().openMonth(), out = Object.keys(C.data || {});
    for (let m = last, i = 0; m >= first && i < 24; m = K().M.add(m, -1), i++) if (out.indexOf(m) === -1) out.push(m);
    return out.sort().reverse();
  }
  /* why this month cannot be changed by this person; '' when it can */
  function blocked(m) {
    if (full()) return m > now() || (K().cfg.firstMonth && m < K().cfg.firstMonth) ? 'This month is not open for KPI reporting.' : '';
    return m > K().openMonth() || K().monthClosed(m) ? K().mLabel(m) + ' has ended, so you can read it but not change it. Ask the System Admin or Strategic Planning if a figure needs to change.' : '';
  }
  /* the saved month, or a new one made from the KPIs of the month before it */
  function saved(m) {
    const d = C.data[m]; if (d) return { rows: d.rows, head: d.head || {}, seen: d.updated_at, at: d.updated_at, by: d.updated_by };
    const p = Object.keys(C.data).filter(x => x < m).sort().pop(); if (!p) return null;
    return { rows: C.data[p].rows.map(r => Object.assign({}, r, { actual: null, sup: null, evidence: '', source: '', by: null, at: null })), head: C.data[p].head || {}, seen: null, from: p };
  }
  function view(m) { const s = saved(m), d = C.draft[m]; return s && d ? Object.assign({}, s, { rows: d.rows, head: d.head, seen: d.seen, dirty: true }) : s; }
  function draft(m) {
    if (!C.draft[m]) { const s = saved(m); C.draft[m] = { rows: s.rows.map(r => Object.assign({}, r)), head: Object.assign({}, s.head), seen: s.seen }; }
    return C.draft[m];
  }
  const part = (r, v) => { const p = window.KPISCORE.calc.achOf(r.direction, num(r.target), num(v)); return num(v) == null ? null : (p == null ? (String(r.direction) === 'Min' && num(v) === 0 ? 1 : 0) : Math.max(0, p)) * (num(r.weight) || 0); };
  const status = r => num(r.actual) == null ? ['Pending', 'warning'] : num(r.sup) == null ? ['Submitted', 'info'] : ['Reviewed', 'success'];
  function totals(rows) {
    const s = f => rows.reduce((a, r) => a + (part(r, r[f]) || 0), 0), n = f => rows.filter(r => num(r[f]) != null).length;
    return { score: n('actual') ? r2(s('actual')) : null, sup: n('sup') ? r2(s('sup')) : null, done: n('actual'), checked: n('sup'), n: rows.length, weight: r2(rows.reduce((a, r) => a + (num(r.weight) || 0), 0)) };
  }

  /* ---------- the page ---------- */
  function render() {
    const { errBox, loadingBox, mLabel } = K();
    if (C.err) return errBox(C.err, 'cbdokpi-reload');
    if (!C.data) { if (!C.busy) setTimeout(load, 0); return loadingBox('Loading the CBDO\'s KPIs…'); }
    const list = months();
    if (!C.month || list.indexOf(C.month) === -1) C.month = list.indexOf(K().openMonth()) !== -1 ? K().openMonth() : list[0];
    const m = C.month, v = m && view(m);
    const bar = `<div class="toolbar mt-16"><select class="input filter-select" data-cbdokpi-month aria-label="Month">${list.map(x => `<option value="${x}"${x === m ? ' selected' : ''}>${esc(mLabel(x))}</option>`).join('')}</select>
      <div class="toolbar-spacer"></div><button type="button" class="btn sm" data-action="cbdokpi-reload">${icon('activity', 14)}<span>Refresh</span></button>
      ${v && full() && !blocked(m) ? `<button type="button" class="btn sm" data-action="cbdokpi-edit" aria-pressed="${C.edit}">${icon('edit', 14)}<span>${C.edit ? 'Close KPI details' : 'Edit KPI details'}</span></button>` : ''}
      ${v ? `<button type="button" class="btn sm" data-action="cbdokpi-xlsx">${icon('download', 14)}<span>Download Excel</span></button>` : ''}</div>`;
    if (!v) return bar + emptyState('target', 'No KPIs yet', 'The CBDO\'s KPIs are added once with the CBDO KPI SQL in Supabase.');
    const stop = blocked(m), edit = C.edit && full() && !stop, h = v.head, who = rosterBy('enroll', h.enroll) || {}, t = totals(v.rows), may = c => !stop && (c[2] === 'own' || (c[2] === 'full' && full()) || (c[2] === 'edit' && edit));
    const cell = (r, i, c) => {
      const [k, l, , kind] = c, id = `ck_${i}_${k}`, at = `id="${id}" data-ck="${k}" data-i="${i}" aria-label="${esc(l + ', ' + (r.name || 'new KPI'))}"`;
      if (!may(c)) return k === 'evidence' ? linkify(show(r[k])) || '—' : k === 'name' ? `<b>${esc(show(r[k]))}</b>` : esc(show(r[k])) || '—';
      if (kind === 'dir') return `<select class="input" ${at}><option${r[k] === 'Min' ? '' : ' selected'}>Max</option><option${r[k] === 'Min' ? ' selected' : ''}>Min</option></select>`;
      if (kind === 'area') return `<textarea class="input" rows="${edit ? 4 : 2}" maxlength="2000" ${at}${k === 'evidence' ? ' placeholder="Paste the link"' : ''}>${esc(show(r[k]))}</textarea>${k === 'evidence' && /^https?:\/\//.test(show(r[k])) ? `<small>${linkify(show(r[k]))}</small>` : ''}`;
      return `<input class="input${kind === 'num' ? ' ck-num' : ''}" ${kind === 'num' ? 'inputmode="decimal" ' : 'maxlength="200" '}${at} value="${esc(show(r[k]))}"${k === 'actual' ? ' placeholder="Enter"' : ''}>`;
    };
    const fact = (k, l, x) => x || edit ? `<div><dt>${l}</dt><dd>${edit && k ? `<input class="input" data-ckh="${k}" maxlength="200" aria-label="${l}" value="${esc(x || '')}">` : esc(x)}</dd></div>` : '';
    return bar + `
      ${stop ? `<div class="callout">${icon('alert', 18)}<div>${esc(stop)}</div></div>` : ''}
      ${v.from && !v.dirty && !stop ? `<div class="callout">${icon('calendar', 18)}<div><b>Nothing submitted for ${esc(mLabel(m))} yet.</b> The KPIs, weights and targets are the ones of ${esc(mLabel(v.from))}.${full() ? ' Check the targets against HR\'s sheet first.' : ''}</div></div>` : ''}
      <div class="card"><dl class="ck-head">${fact('', 'Enrollment', h.enroll)}${fact('', 'Employee Name', who.name)}${fact('unit', 'Business Unit', h.unit)}${fact('department', 'Department', h.department)}${fact('', 'Designation', h.designation || who.designation)}${fact('supervisor_id', 'Supervisor ID', h.supervisor_id)}${fact('supervisor', 'Supervisor', h.supervisor)}${fact('', 'Months', mLabel(m))}</dl></div>
      <div class="stat-grid mt-16" id="ckStats">${stats(t)}</div>
      <div class="card mt-16"><div class="kpim-h"><h3>KPI entry</h3></div>
        <p class="kpim-note">${stop ? '' : 'Type the <b>Actual</b> in the unit of the target (target 60: type 55, not 0.55), add the evidence link and data source, then press <b>Submit KPIs</b>. '}Score = actual ÷ target × weightage, never more than the weightage.</p>
        <div class="table-wrap flat"><table class="data-table ck-table${edit ? ' ck-edit' : ''}"><thead><tr>${COLS.map(c => `<th class="ck-${c[0]}${c[3] === 'num' ? ' num' : ''}">${c[1]}</th>`).join('')}<th class="num">Score</th><th class="num">Score(Sup)</th><th>KPI Status</th>${edit ? '<th></th>' : ''}</tr></thead><tbody>
        ${v.rows.map((r, i) => `<tr>${COLS.map(c => `<td class="ck-${c[0]}${c[3] === 'num' ? ' num' : ''}" data-l="${c[1]}">${cell(r, i, c)}</td>`).join('')}${calc(r, i)}${edit ? `<td data-l="Remove"><button type="button" class="btn sm" data-action="cbdokpi-del" data-i="${i}">Remove</button></td>` : ''}</tr>`).join('')}</tbody></table></div>
        ${edit ? `<div class="mt-12"><button type="button" class="btn sm" data-action="cbdokpi-add">${icon('plus', 14)}<span>Add KPI</span></button></div>` : ''}
        ${v.at ? `<p class="kpim-note mt-12">Last saved ${esc(K().M.stamp(v.at))}${v.by ? ' by ' + esc(nameOfEnroll(v.by)) : ''}.</p>` : ''}</div>
      ${stop ? '' : `<div class="kpim-bar"><span class="kpim-muted" id="ckState">${state(v, t)}</span><button type="button" class="btn primary" data-action="cbdokpi-save"${C.saving ? ' disabled' : ''}>${icon('send', 15)}<span>${C.saving ? 'Saving…' : 'Submit KPIs'}</span></button></div>`}
      ${history()}
      ${window.KPISCORE.allowed() ? `<div class="card mt-16"><div class="kpim-h"><h3>What the team's reports show</h3>${C.team ? '' : '<button type="button" class="btn sm" data-action="cbdokpi-team">Show</button>'}</div><p class="kpim-note">For comparison only. It is worked out from the employees' KPIs and does not change the figures above.</p>${C.team ? window.KPISCORE.cbdoFromTeam(m) : ''}</div>` : ''}`;
  }
  const state = (v, t) => (v.dirty ? '<b>Not submitted yet.</b> ' : '') + t.done + ' of ' + t.n + ' KPIs have an actual' + (t.weight !== 100 ? ' · <b>weights add up to ' + t.weight + ', not 100</b>' : '');
  const stats = t => statCard('KPI score', t.score == null ? '—' : t.score + ' / 100', t.done ? t.done < t.n ? 'so far: ' + t.done + ' of ' + t.n + ' KPIs' : 'all KPIs submitted' : 'nothing submitted yet') + statCard('Score(Sup)', t.sup == null ? '—' : t.sup + ' / 100', t.checked + ' of ' + t.n + ' checked by the supervisor') + statCard('KPIs submitted', t.done + ' of ' + t.n, t.done === t.n ? 'complete' : (t.n - t.done) + ' pending');
  const calc = (r, i) => { const s = part(r, r.actual), p = part(r, r.sup), q = status(r); return `<td class="num" data-l="Score" data-ckc="s${i}"><b>${s == null ? '—' : r2(s)}</b></td><td class="num" data-l="Score(Sup)" data-ckc="p${i}">${p == null ? '—' : r2(p)}</td><td data-l="KPI Status" data-ckc="q${i}">${badge(q[0], q[1])}</td>`; };
  function history() {
    const l = Object.keys(C.data).sort().reverse(); if (l.length < 2) return '';
    return `<div class="card mt-16"><div class="kpim-h"><h3>Months</h3></div><div class="table-wrap flat"><table class="data-table"><thead><tr><th>Month</th><th class="num">KPIs submitted</th><th class="num">Score</th><th class="num">Score(Sup)</th></tr></thead><tbody>${l.map(m => { const t = totals(C.data[m].rows); return `<tr><td>${esc(K().mLabel(m))}</td><td class="num">${t.done} of ${t.n}</td><td class="num"><b>${t.score == null ? '—' : t.score}</b></td><td class="num">${t.sup == null ? '—' : t.sup}</td></tr>`; }).join('')}</tbody></table></div></div>`;
  }
  /* while typing: only the figures change, so the cursor stays where it is */
  function retotal(i) {
    const v = view(C.month), t = totals(v.rows), put = (q, h) => { const e = $(q); if (e) e.innerHTML = h; };
    put('#ckStats', stats(t)); put('#ckState', state(v, t));
    if (i != null) { const r = v.rows[i], s = part(r, r.actual), p = part(r, r.sup), q = status(r); put(`[data-ckc="s${i}"]`, `<b>${s == null ? '—' : r2(s)}</b>`); put(`[data-ckc="p${i}"]`, p == null ? '—' : r2(p)); put(`[data-ckc="q${i}"]`, badge(q[0], q[1])); }
  }

  /* ---------- saving ---------- */
  function check(d) {
    const bad = [], out = d.rows.map((r, i) => {
      const o = Object.assign({}, r);
      ['weight', 'target', 'benchmark', 'actual', 'sup'].forEach(k => { const n = num(r[k]), el = $(`#ck_${i}_${k}`), wrong = (String(r[k] == null ? '' : r[k]).trim() !== '' && n == null) || n < 0 || ((k === 'weight' || k === 'target') && !(n > 0)) || (k === 'actual' && n == null && num(r.sup) != null);
        if (el) el.classList.toggle('kpim-bad', wrong); if (wrong) bad.push((r.name || 'New KPI') + ': ' + (k === 'actual' && num(r.sup) != null && n == null ? 'enter the actual before the supervisor\'s achievement' : COLS.find(c => c[0] === k)[1] + ' must be a number' + (k === 'weight' || k === 'target' ? ' above 0' : ''))); o[k] = n; });
      if (!String(r.name || '').trim()) bad.push('Every KPI needs a name');
      return o;
    }), w = totals(d.rows).weight;
    if (!bad.length && w !== 100) bad.push('The weights add up to ' + w + '. They must add up to 100');
    return { bad, out };
  }
  async function save() {
    const m = C.month, d = draft(m), c = check(d);
    if (C.saving) return;
    if (c.bad.length) { toast(c.bad[0] + (c.bad.length > 1 ? ' (and ' + (c.bad.length - 1) + ' more)' : '') + '.', 'warning'); return; }
    C.saving = true; renderView();
    const r = await cloud.sb.rpc('cbdo_kpi_save', { p_month: m, p_head: d.head, p_rows: c.out, p_seen: d.seen });
    C.saving = false;
    if (r.error) toast('Not saved: ' + err(r.error.message), 'danger');
    else { const x = Array.isArray(r.data) ? r.data[0] : r.data; C.data[m] = x; delete C.draft[m]; C.edit = false; const t = totals(x.rows); toast('KPIs of ' + K().mLabel(m) + ' submitted: ' + t.done + ' of ' + t.n + '.', 'success'); }
    if (ui.view === 'kpi') renderView();
  }

  /* ---------- Excel: the same sheet and columns as HR's file ---------- */
  function excel() {
    const m = C.month, v = view(m), h = v.head, who = rosterBy('enroll', h.enroll) || {}, book = window.KPISCORE.Book(), w = book.sheet('KPI Status Details', { cols: [11, 24, 14, 14, 26, 12, 20, 15, 48, 16, 28, 12, 10, 10, 11, 9, 9, 11, 34, 22, 20, 20, 14, 9, 11, 12] });
    ['Enrollment', 'Employee Name', 'Business Unit', 'Department', 'Designation', 'Supervisor ID', 'Supervisor', 'Months'].concat(COLS.map(c => c[1]), ['Score', 'Score(Sup)', 'KPI Status']).forEach((t, i) => w.set(1, i + 1, t, { b: 1, c: 'FFFFFF', bg: '0D2547', bd: 1, w: 1 }));
    v.rows.forEach((r, i) => {
      const y = i + 2, n = x => num(x), id = x => /^\d{1,15}$/.test(x || '') ? +x : x || '', s = part(r, r.actual), p = part(r, r.sup);
      [id(h.enroll), who.name || '', h.unit || '', h.department || '', h.designation || who.designation || '', id(h.supervisor_id), h.supervisor || '', K().mLabel(m).replace(' ', '-')]
        .concat(COLS.map(c => c[3] === 'num' ? (c[0] === 'sup' ? n(r.sup) : n(r[c[0]]) || 0) : show(r[c[0]])), [s == null ? 0 : r2(s), p == null ? 0 : r2(p), status(r)[0]]).forEach((x, j) => w.set(y, j + 1, x, { bd: 1, w: 1 }));
    });
    window.KPISCORE.saveFile(book.blob(), 'KPI-Status-Details-' + K().mLabel(m).replace(' ', '-') + '-' + (h.enroll || 'CBDO') + '.xlsx');
  }

  /* the CBDO's KPI score of a month, for their MMS score page; null when nothing is there yet */
  function card(month) {
    if (!allowed() || !isIt()) return null;
    if (!C.data) { if (!C.busy && !C.err) setTimeout(load, 0); return C.err ? null : statCard('KPI score', '…', 'Loading'); }
    if (!C.data[month]) return statCard('KPI score', '—', 'Separate score · nothing submitted yet');
    const t = totals(C.data[month].rows); return statCard('KPI score', t.score == null ? '—' : t.score + ' / 100', 'Separate score · ' + t.done + ' of ' + t.n + ' KPIs submitted');
  }

  /* ---------- wiring ---------- */
  document.addEventListener('input', e => {
    const el = e.target; if (!el || !el.dataset || !allowed()) return;
    if (el.dataset.ck) { draft(C.month).rows[+el.dataset.i][el.dataset.ck] = el.value; el.classList.remove('kpim-bad'); retotal(+el.dataset.i); }
    else if (el.dataset.ckh) { draft(C.month).head[el.dataset.ckh] = el.value; retotal(); }
  });
  document.addEventListener('change', e => { const el = e.target; if (el && el.matches && el.matches('[data-cbdokpi-month]')) { C.month = el.value; C.edit = false; renderView(); } });
  document.addEventListener('click', e => {
    const el = e.target && e.target.closest ? e.target.closest('[data-action^="cbdokpi-"]') : null; if (!el || !allowed()) return;
    e.preventDefault(); e.stopPropagation(); const a = el.dataset.action.slice(8);
    if (a === 'save') save();
    else if (a === 'xlsx') excel();
    else if (a === 'team') { C.team = true; renderView(); }
    else if (a === 'edit') { C.edit = !C.edit; renderView(); }
    else if (a === 'add') { const d = draft(C.month); let n = 1; while (d.rows.some(r => r.code === 'N' + n)) n++; d.rows.push({ code: 'N' + n, objective: '', bsc: '', name: '', direction: 'Max', srf: 'Monthly', uom: '%', weight: '', target: '', benchmark: 0, actual: null, evidence: '', source: '', charter: '', driver: '', sup: null }); renderView(); }
    else if (a === 'del') { draft(C.month).rows.splice(+el.dataset.i, 1); renderView(); }
    else if (a === 'reload') {
      const go = () => { C.draft = {}; C.data = null; C.err = ''; C.edit = false; renderView(); };
      if (Object.keys(C.draft).length) confirmDialog({ title: 'Load the saved figures again?', message: 'What you typed and did not submit will be cleared.', confirmLabel: 'Refresh', onConfirm: go }); else go();
    }
  }, true);
  const css = document.createElement('style');
  css.textContent = `.ck-head{display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:12px 18px;margin:0}.ck-head dt{font-size:12px;color:var(--text-2)}.ck-head dd{margin:2px 0 0;font-weight:600;overflow-wrap:anywhere}
    .ck-table{min-width:2150px}.ck-table td{vertical-align:top}.ck-table .input{width:100%;min-width:0;box-sizing:border-box}.ck-table textarea.input{resize:vertical;min-height:44px}.ck-num{text-align:right}
    .ck-objective{width:230px;font-size:12.5px}.ck-name{width:170px}.ck-actual,.ck-sup{width:112px}.ck-evidence{width:210px}.ck-source{width:170px}.ck-table small{overflow-wrap:anywhere}.ck-edit{min-width:2600px}.ck-edit .ck-weight,.ck-edit .ck-target,.ck-edit .ck-benchmark,.ck-edit .ck-direction{width:100px}.ck-edit .ck-objective{width:280px}
    @media(min-width:901px){.ck-table .ck-name{position:sticky;left:0;z-index:1;background:var(--surface);box-shadow:1px 0 0 var(--border)}}
    @media(max-width:900px){.ck-table,.ck-edit{min-width:0;display:block}.ck-table thead{display:none}.ck-table tbody,.ck-table tr{display:block}.ck-table tr{border-bottom:3px solid var(--border);padding:12px 0}.ck-table td{display:grid;grid-template-columns:118px minmax(0,1fr);gap:10px;width:auto!important;text-align:left!important;border:0;padding:5px 2px;overflow-wrap:anywhere}.ck-table td::before{content:attr(data-l);font-size:12px;font-weight:400;color:var(--text-2)}.ck-table td small{grid-column:2}}`;
  document.head.appendChild(css);
  window.CBDOKPI = { allowed, render, card, state: C, calc: { part, totals } };
})();
