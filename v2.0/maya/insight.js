/* =====================================================================
   MAYA — insight instead of figures (window.MAYAINSIGHT)
   Pure arithmetic over rows MAYA has already loaded:
   - mlr_status (revenue, spend per brand, gate and month)
   - mlr_offline_calc (Brand ROMI)
   - mlr_kpi (each person's approved revenue against their target)
   Only counted, visible figures count (approved, or waiting for the CBDO: r.counts); a brand's month counts only when
   every report it owes that month is approved. No DOM, no fetching, no
   wording: maya.js turns these objects into sentences.
   ===================================================================== */
(function () {
  'use strict';
  const isNum = v => typeof v === 'number' && isFinite(v);
  const num = v => (v == null || v === '' ? null : (isFinite(+v) ? +v : null));
  const key = r => r.label || r.sbu || '';
  const pad = n => String(n).padStart(2, '0');
  /* 'YYYY-MM-01' moved by k months */
  function monthAdd(m, k) {
    const y = +m.slice(0, 4), mo = +m.slice(5, 7) - 1 + k;
    const d = new Date(y, mo, 1);
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-01';
  }
  const mkey = m => String(m || '').slice(0, 7) + '-01';

  function pct(now, before) {
    if (!isNum(now) || !isNum(before) || before === 0) return null;
    return (now - before) / Math.abs(before) * 100;
  }

  /* label → month → { complete, rev, sp, waiting, visible } */
  function sbuMonths(status) {
    const out = {};
    (status || []).forEach(r => {
      if (!r) return;   /* rejected, in revision, pending, missing: the month is not complete */
      const l = key(r), m = mkey(r.month);
      if (!l) return;
      const o = ((out[l] = out[l] || {})[m] = out[l][m] || { complete: true, rev: null, sp: null, waiting: [], visible: false });
      if (r.sbu_total != null) o.total = +r.sbu_total;   /* Brand + PR, added by the database */
      const ok = r.status === 'approved' || r.counts === true;
      if (ok && r.sbu_total === null && r.revenue === null) o.partial = true;   /* a figure this person may not see */
      if (!ok) { o.complete = false; if (r.gate && o.waiting.indexOf(r.gate) === -1) o.waiting.push(r.gate); return; }
      const rv = num(r.revenue), sp = num(r.spend);
      if (rv !== null) { o.rev = (o.rev || 0) + rv; o.visible = true; }
      if (sp !== null) { o.sp = (o.sp || 0) + sp; o.visible = true; }
    });
    /* a complete month uses the brand's own total; never pass off a part of it as the whole */
    Object.keys(out).forEach(l => Object.keys(out[l]).forEach(m => {
      const o = out[l][m];
      if (o.complete && o.total !== undefined) { o.rev = o.total; o.visible = true; } else if (o.partial) o.rev = null;
    }));
    return out;
  }

  const labelsOf = (sm, one) => one ? (sm[one] ? [one] : []) : Object.keys(sm);

  /* the last month against the one before, over brands complete in both */
  function moved(sm, months, opts) {
    const o = opts || {}, f = o.field === 'sp' ? 'sp' : 'rev';
    if (!months || months.length < 2) return null;
    const last = mkey(months[months.length - 1]), prev = mkey(months[months.length - 2]);
    let now = 0, before = 0, n = 0, spNow = 0, spBefore = 0, spN = 0;
    const left = [];
    labelsOf(sm, o.one).forEach(l => {
      const a = sm[l][last], b = sm[l][prev];
      if (!a || !b) return;
      if (!a.complete || !b.complete) { left.push({ label: l, gates: (a.complete ? b : a).waiting.slice() }); return; }
      if (a[f] === null || b[f] === null) return;
      now += a[f]; before += b[f]; n++;
      if (a.sp !== null && b.sp !== null) { spNow += a.sp; spBefore += b.sp; spN++; }
    });
    if (!n) return null;
    const p = pct(now, before);
    return { field: f, now, before, pct: p, flat: p !== null && Math.abs(p) < 5, spPct: f === 'rev' && spN ? pct(spNow, spBefore) : null,
      month: last, prevMonth: prev, n, left };
  }

  /* Brand ROMI: the last month against the one before (approved reports only) */
  function romiMoved(calc, months, one) {
    if (!months || months.length < 2) return null;
    const last = mkey(months[months.length - 1]), prev = mkey(months[months.length - 2]);
    const pick = m => (calc || []).filter(r => r && r.status === 'approved' && mkey(r.month) === m && (!one || key(r) === one) && num(r.romi) !== null);
    const a = pick(last), b = pick(prev);
    const both = a.filter(r => b.some(x => key(x) === key(r))).map(key);
    if (!both.length) return null;
    const agg = list => {
      const rows = list.filter(r => both.indexOf(key(r)) !== -1);
      const cost = rows.reduce((s, r) => s + (num(r.cost_month) || 0), 0), profit = rows.reduce((s, r) => s + (num(r.profit) || 0), 0);
      const rev = rows.reduce((s, r) => s + (num(r.revenue) || 0), 0);
      const romi = rows.length === 1 || !cost || rows.some(r => num(r.profit) === null) ? rows.reduce((s, r) => s + num(r.romi), 0) / rows.length : (profit - cost) / cost * 100;
      return { romi, cost, rev };
    };
    const A = agg(a), B = agg(b);
    return { label: one || (both.length === 1 ? both[0] : undefined), now: A.romi, before: B.romi, revPct: pct(A.rev, B.rev), costPct: pct(A.cost, B.cost),
      month: last, prevMonth: prev, n: both.length };
  }

  /* rank in the last month among brands complete and visible, and distance from the brand's own average */
  function compare(sm, months, opts) {
    const o = opts || {}, f = o.field === 'sp' ? 'sp' : 'rev';
    if (!months || !months.length) return null;
    const last = mkey(months[months.length - 1]);
    const all = Object.keys(sm).filter(l => sm[l][last]);
    const cand = all.filter(l => sm[l][last].complete && sm[l][last][f] !== null)
      .sort((x, y) => sm[y][last][f] - sm[x][last][f]);
    if (!cand.length) return null;
    const label = o.one ? o.one : (o.low ? cand[cand.length - 1] : cand[0]);
    const i = cand.indexOf(label);
    if (i === -1) return null;
    const total = cand.reduce((s, l) => s + sm[l][last][f], 0), val = sm[label][last][f];
    const prior = months.slice(0, -1).map(mkey).map(m => sm[label][m]).filter(x => x && x.complete && x[f] !== null).map(x => x[f]);
    const avg = prior.length >= 2 ? prior.reduce((s, v) => s + v, 0) / prior.length : null;
    return { rank: i + 1, of: cand.length, label, share: total ? val / total * 100 : null, avgDiffPct: avg === null ? null : pct(val, avg),
      prior: prior.length, partial: all.some(l => !sm[l][last].visible) };
  }

  /* quarter or year: approved months so far + run-rate (average of the last three) for the rest */
  function forecast(totals, opts) {
    const o = opts || {}, last = mkey(o.last);
    const ms = Object.keys(totals || {}).map(mkey).filter(m => m <= last && isNum(totals[m] != null ? totals[m] : totals[m.slice(0, 7)])).sort();
    const val = m => isNum(totals[m]) ? totals[m] : totals[m.slice(0, 7)];
    if (ms.length < 3) return { early: true, months: ms.length };
    const recent = ms.slice(-3), run = recent.reduce((s, m) => s + val(m), 0) / recent.length;
    const y = +last.slice(0, 4), mo = +last.slice(5, 7) - 1;
    const year = o.span === 'year';
    const start = year ? y + '-01-01' : y + '-' + pad(Math.floor(mo / 3) * 3 + 1) + '-01';
    const span = []; for (let k = 0; k < (year ? 12 : 3); k++) span.push(monthAdd(start, k));
    let projected = 0;
    span.forEach(m => { projected += ms.indexOf(m) !== -1 ? val(m) : run; });
    const out = { early: false, span: year ? 'year' : 'quarter', label: year ? String(y) : 'Q' + (Math.floor(mo / 3) + 1) + ' ' + y, projected, run };
    if (isNum(o.target) && o.target > 0) { out.target = o.target; out.gapPct = pct(projected, o.target); }
    return out;
  }

  /* people (and functions) against their Monthly Reports targets, lowest first */
  function kpiTargets(rows) {
    const people = (rows || []).filter(r => r && num(r.target_crore) > 0).map(r => {
      const target = num(r.target_crore) * 1e7, actual = num(r.actual) || 0;
      return { name: r.name || '', enroll: r.enroll || '', fn: r.function_key || '', actual, waiting: num(r.waiting) || 0, unapproved: num(r.unapproved) || 0, target, pct: actual / target * 100 };
    }).sort((a, b) => a.pct - b.pct);
    const by = {};
    people.forEach(p => { const k = p.fn || 'other'; by[k] = by[k] || { fn: k, actual: 0, target: 0, n: 0 }; by[k].actual += p.actual; by[k].target += p.target; by[k].n++; });
    const fns = Object.keys(by).map(k => Object.assign(by[k], { pct: by[k].actual / by[k].target * 100 })).sort((a, b) => a.pct - b.pct);
    return { people, fns };
  }

  /* the last month against the same month a year earlier, only when both are complete */
  function lastYear(sm, months, opts) {
    const o = opts || {}, f = o.field === 'sp' ? 'sp' : 'rev';
    if (!months || !months.length) return null;
    const last = mkey(months[months.length - 1]), ago = monthAdd(last, -12);
    let now = 0, before = 0, n = 0;
    labelsOf(sm, o.one).forEach(l => {
      const a = sm[l][last], b = sm[l][ago];
      if (a && b && a.complete && b.complete && a[f] !== null && b[f] !== null) { now += a[f]; before += b[f]; n++; }
    });
    const p = n ? pct(now, before) : null;
    return p === null ? null : { pct: p, month: ago };
  }

  /* each month's approved total over visible figures (for forecasts; like the answer's own total) */
  function totals(sm, months, opts) {
    const o = opts || {}, f = o.field === 'sp' ? 'sp' : 'rev', out = {};
    (months || []).map(mkey).forEach(m => {
      const ls = labelsOf(sm, o.one).filter(l => sm[l][m]);
      const vals = ls.map(l => sm[l][m][f]).filter(v => v !== null);
      if (vals.length) out[m] = vals.reduce((s, v) => s + v, 0);
    });
    return out;
  }

  window.MAYAINSIGHT = { pct, monthAdd, sbuMonths, moved, romiMoved, compare, forecast, kpiTargets, lastYear, totals };
})();
