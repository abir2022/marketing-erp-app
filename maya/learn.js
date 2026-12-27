/* =========================================================================
   MAYA learns — the text work behind the policy library and the
   unanswered-question list (window.MAYALEARN). Pure: no DOM, no network.
   - qkey / headKey: the keys questions and headings are compared by
   - splitSections: policy text (pasted, or a Word/PDF model from
     MAYAFILES.read) → sections by heading
   - matchSection / bestPara: which section, and which paragraph of it,
     answers a question — or null when nothing fits well enough
   - parseEffective: "1 Jan 2027", "01/02/2027" (day first), ISO → ISO
   - weekSpan: last week, Sunday–Saturday (as the weekly team note)
   ========================================================================= */
(function () {
  'use strict';
  if (window.MAYALEARN) return;

  const MAX_BODY = 8000, MAX_SECTIONS = 200, PART = 1200, PARA = 600;

  function qkey(text) {
    return String(text == null ? '' : text).normalize('NFC').toLowerCase()
      .replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ').replace(/\s+/g, ' ').trim();
  }
  const NUMBERING = /^\s*(?:(?:section|chapter|article|part|clause)\s+\d+(?:\.\d+)*|\d+(?:\.\d+)*)\s*[-–—:.)]?\s*/i;
  function headKey(heading) { return qkey(String(heading || '').replace(NUMBERING, '')); }

  /* ---------- sections ---------- */
  function headingLike(line, next) {
    const s = line.trim();
    if (!s || s.length > 80 || /[.!?।]$/.test(s)) return false;
    if (NUMBERING.test(s) && s.replace(NUMBERING, '').trim()) return true;
    const letters = s.replace(/[^A-Za-z]/g, '');
    if (letters.length >= 3 && letters === letters.toUpperCase()) return true;
    if (/:$/.test(s)) return true;
    /* a short capitalised line followed by a sentence: "Hotels" above "Up to 5,000 BDT a night." */
    const nx = String(next || '').trim();
    return /^[A-Z]/.test(s) && s.split(/\s+/).length <= 6 && !!nx && /[.!?।:]$/.test(nx) && nx.length > s.length;
  }
  function fromText(text) {
    const lines = String(text || '').replace(/\r\n?/g, '\n').split('\n');
    const out = [];
    lines.forEach((ln, i) => {
      if (!ln.trim()) { out.push({ text: '' }); return; }
      let j = i + 1; while (j < lines.length && !lines[j].trim()) j++;
      out.push(headingLike(ln, lines[j]) ? { h: true, text: ln.trim().replace(/:$/, '') } : { text: ln.trim() });
    });
    return out;
  }
  function splitSections(input, title) {
    const blocks = input && typeof input === 'object' && Array.isArray(input.blocks)
      ? input.blocks.map(b => ({ h: !!b.h, text: String(b.text || '').trim(), doc: true }))
      : fromText(input);
    const secs = [];
    let cur = null, pendingHead = '';
    const open = h => { cur = { heading: h, parts: [] }; secs.push(cur); };
    blocks.forEach(b => {
      if (b.h) {
        if (cur && !cur.parts.join('').trim()) { secs.pop(); pendingHead = pendingHead ? pendingHead + ' › ' + cur.heading : cur.heading; cur = null; }
        if (b.text) open(pendingHead ? pendingHead + ' › ' + b.text : b.text);
        pendingHead = '';
        return;
      }
      if (!cur) {
        if (!b.text) return;
        open(null);
      }
      cur.parts.push(b.doc ? b.text + '\n' : b.text);
    });
    let list = secs.map(s => ({ heading: s.heading, body: s.parts.join('\n').replace(/\n{3,}/g, '\n\n').trim() })).filter(s => s.body);
    if (list.length && list.every(s => s.heading === null)) {
      /* no headings at all: paragraphs in parts of about 1200 characters */
      const paras = list.map(s => s.body).join('\n\n').split(/\n\s*\n/).map(p => p.trim()).filter(Boolean);
      const parts = []; let buf = '';
      paras.forEach(p => { if (buf && buf.length + p.length > PART) { parts.push(buf); buf = ''; } buf = buf ? buf + '\n\n' + p : p; });
      if (buf) parts.push(buf);
      list = parts.map((body, i) => ({ heading: 'Part ' + (i + 1), body }));
    } else list = list.map(s => ({ heading: s.heading === null ? 'Overview' : s.heading, body: s.body }));
    return list.slice(0, MAX_SECTIONS).map((s, i) => ({ ord: i + 1, heading: s.heading, body: s.body.slice(0, MAX_BODY) }));
  }

  /* ---------- matching ---------- */
  const STOP = new Set(('a an the is are was were be been am i me my mine we us our you your he she they it its this that these those '
    + 'what which who whom whose when where why how many much do does did can could should would will shall may might must '
    + 'of to for in on at by with from about as into over under and or not no yes if then than so get got give tell show list '
    + 'please know need want any some there here have has had per one each every policy policies rule rules sop sops procedure procedures '
    + 'কত কী কি কে কোন কোথায় কখন কেন কীভাবে আমি আমার আমরা আমাদের তুমি আপনি আপনার এর এই ওই সেই হবে হয় আছে নেই করে করতে জন্য থেকে ও এবং বা নিয়ম নীতি পলিসি').split(' '));
  /* the same stem for singular and plural ("leave"/"leaves", "expense"/"expenses", "day"/"days", "meeting"/"meetings") */
  function stem(w) {
    if (!/^[a-z]+$/.test(w) || w.length <= 3) return w;
    let s = w;
    if (/ies$/.test(s) && s.length > 4) s = s.slice(0, -3) + 'y';
    else if (/(ss|us|is)$/.test(s)) { /* class, bus, analysis */ }
    else if (/(s|x|z|ch|sh)es$/.test(s)) s = s.slice(0, -2);
    else if (/s$/.test(s)) s = s.slice(0, -1);
    if (/ing$/.test(s) && s.length >= 6) s = s.slice(0, -3);
    else if (/ed$/.test(s) && s.length >= 6) s = s.slice(0, -2);
    if (/e$/.test(s) && s.length > 3) s = s.slice(0, -1);
    return s;
  }
  function toks(text) { return qkey(text).split(' ').filter(w => w && !STOP.has(w)).map(stem); }
  function matchSection(question, sections) {
    const q = [...new Set(toks(question))];
    if (!q.length || !sections || !sections.length) return null;
    const prepared = sections.map(s => { const all = toks(s.body); return { s, hw: new Set(toks(headKey(s.heading))), bw: new Set(all), all }; });
    const N = prepared.length;
    const idf = w => { const df = prepared.filter(p => p.hw.has(w) || p.bw.has(w)).length; return df ? 1 + Math.log((N + 1) / df) : 0; };
    let best = null;
    prepared.forEach(p => {
      let hits = 0, head = 0, sc = 0, max = 0;
      q.forEach(w => {
        const f = idf(w) || 1; max += 2 * f;
        if (p.hw.has(w)) { hits++; head++; sc += 2 * f; } else if (p.bw.has(w)) { hits++; sc += f; }
      });
      const cover = hits / q.length;
      const sure = (head >= 1 && cover >= .5) || (hits >= 3 && cover >= .75);
      if (!sure) return;
      const score = sc / max, tf = p.all.filter(w => q.indexOf(w) !== -1).length;   /* a tie goes to the section that says it most */
      if (!best || score > best.score || (score === best.score && tf > best.tf)) best = { section: p.s, score, tf, cover };
    });
    return best ? { section: best.section, score: best.score, cover: best.cover, words: q.length, para: bestPara(best.section.body, question) } : null;
  }
  function bestPara(body, question) {
    const b = String(body || '');
    if (b.length <= PARA) return b;
    const q = new Set(toks(question));
    const paras = [];
    b.split(/\n\s*\n/).map(p => p.trim()).filter(Boolean).forEach(p => {
      if (p.length <= PARA) { paras.push(p); return; }
      let buf = '';
      (p.match(/[^.!?।]+[.!?।]*\s*/g) || [p]).forEach(sn => { if (buf && buf.length + sn.length > PARA) { paras.push(buf.trim()); buf = ''; } buf += sn; });
      if (buf.trim()) paras.push(buf.trim());
    });
    let best = paras[0] || b.slice(0, PARA), bs = -1;
    paras.forEach(p => { const set = new Set(toks(p)); let n = 0; q.forEach(w => { if (set.has(w)) n++; }); if (n > bs) { bs = n; best = p; } });
    return best.length > PARA * 1.5 ? best.slice(0, PARA) + '…' : best;
  }

  /* ---------- dates ---------- */
  const MON = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  function iso(y, m, d) {
    const dt = new Date(Date.UTC(y, m - 1, d));
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
    return y + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0');
  }
  function parseEffective(text) {
    const s = String(text || '').trim().toLowerCase().replace(/,/g, ' ').replace(/\s+/g, ' ');
    let m;
    if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/))) return iso(+m[1], +m[2], +m[3]);
    if ((m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/))) return iso(+m[3], +m[2], +m[1]);
    const mi = w => MON.indexOf(String(w).slice(0, 3)) + 1;
    if ((m = s.match(/^(\d{1,2})(?:st|nd|rd|th)? ([a-z]+) (\d{4})$/)) && mi(m[2])) return iso(+m[3], mi(m[2]), +m[1]);
    if ((m = s.match(/^([a-z]+) (\d{1,2})(?:st|nd|rd|th)? (\d{4})$/)) && mi(m[1])) return iso(+m[3], mi(m[1]), +m[2]);
    return null;
  }
  function weekSpan(todayIso) {
    const [y, mo, d] = String(todayIso).split('-').map(Number);
    const t = new Date(Date.UTC(y, mo - 1, d));
    const from = new Date(t.getTime() - (t.getUTCDay() + 7) * 864e5), to = new Date(from.getTime() + 6 * 864e5);
    const f = x => x.toISOString().slice(0, 10);
    return { from: f(from), to: f(to) };
  }

  window.MAYALEARN = { qkey, headKey, splitSections, matchSection, bestPara, parseEffective, weekSpan, _toks: toks };
})();
