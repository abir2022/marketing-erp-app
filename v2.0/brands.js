/* Brand and SKU (design of 29 December 2026). In the "brand" document, bizUnits are the Brands and sbus are the
   gateway records: a brand with no SKU has one record of its own name; otherwise each record is a SKU. Hidden ones
   move to hiddenBrands, so every other page leaves them out. The operations below never change their input. */
(function (root) {
  const norm = x => String(x || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const clone = x => JSON.parse(JSON.stringify(x));
  const no = msg => { throw new Error(msg); };
  const LINKS = ['guide', 'icp', 'kb', 'audit'];

  /* a copy with every record linked to a stored brand (records saved before brands had SBUs) */
  function normal(doc) {
    const d = { bizUnits: clone(doc.bizUnits || []), sbus: clone(doc.sbus || []), hiddenBrands: clone(doc.hiddenBrands || []) };
    d.sbus.forEach(s => {
      let u = d.bizUnits.find(x => x.id === s.unitId) || d.bizUnits.find(x => norm(x.name) === norm(s.name));
      if (!u) { u = { id: 'bu-' + s.id, name: s.name, full: '', sector: s.sector || '', mlrSbu: s.mlrSbu || '' }; d.bizUnits.push(u); }
      s.unitId = u.id;
    });
    return d;
  }
  const brandOf = (d, id) => d.bizUnits.find(u => u.id === id) || no('That brand is not there any more.');
  const records = (d, id) => d.sbus.filter(s => s.unitId === id);
  const isOwn = (d, u) => { const r = records(d, u.id); return r.length === 1 && norm(r[0].name) === norm(u.name) ? r[0] : null; };
  function own(doc, id) { const d = normal(doc); return isOwn(d, brandOf(d, id)); }
  function skus(doc, id) { const d = normal(doc), u = brandOf(d, id); return isOwn(d, u) ? [] : records(d, id); }
  const sync = (d, u) => records(d, u.id).forEach(s => { s.sector = u.sector || ''; s.mlrSbu = u.mlrSbu || ''; });
  const untouched = s => !(s.custodianIds || []).length && s.gateway !== 'Active' && !LINKS.some(k => s[k + 'Link']);

  function brandFree(d, name, selfId) {
    const n = norm(name);
    if (!n) no('Give a name.');
    if (d.bizUnits.some(u => u.id !== selfId && norm(u.name) === n)) no('There is already a brand called ' + name + '.');
    if (d.sbus.some(s => s.unitId !== selfId && norm(s.name) === n)) no('There is already a SKU called ' + name + '.');
  }
  function skuFree(d, name, brandId, selfId) {
    const n = norm(name);
    if (!n) no('Give a name.');
    if (d.sbus.some(s => s.id !== selfId && norm(s.name) === n)) no('There is already a SKU called ' + name + '.');
    if (d.bizUnits.some(u => u.id !== brandId && norm(u.name) === n)) no('There is already a brand called ' + name + '.');
    if (norm(brandOf(d, brandId).name) === n) no('A SKU needs a name of its own, not the brand name ' + name + '.');
  }
  function blank(d, u, id) {
    const t = d.sbus.map(x => Number(x.no)); let k = 1; while (t.indexOf(k) !== -1) k++;
    return { id, no: k, unitId: u.id, name: u.name, custodian: '', custodianIds: [], gateway: 'Activate', gate: 'G0', guide: false, icp: false, kb: false, audit: false, kpiTemplate: 'L1 / N1 / ER / SR / pSoV', notes: '', sector: u.sector || '', mlrSbu: u.mlrSbu || '' };
  }
  /* what `from` holds (people and files) joins `into` */
  function merge(into, from) {
    into.custodianIds = (from.custodianIds || []).concat((into.custodianIds || []).filter(x => (from.custodianIds || []).indexOf(x) === -1));
    into.custodian = [from.custodian, into.custodian].filter(Boolean).join(' · ');
    LINKS.forEach(k => { if (from[k + 'Link'] && !into[k + 'Link']) { into[k + 'Link'] = from[k + 'Link']; into[k] = true; } });
    if (from.gateway === 'Active') into.gateway = 'Active';
  }

  function addBrand(doc, brand, record) {
    const d = normal(doc);
    brandFree(d, brand.name, brand.id);
    const u = clone(brand);
    d.bizUnits.push(u);
    d.sbus.push(Object.assign(blank(d, u, record.id), record, { unitId: u.id, name: u.name }));
    sync(d, u);
    return d;
  }
  function addSku(doc, brandId, record) {
    const d = normal(doc), u = brandOf(d, brandId), mine = isOwn(d, u);
    skuFree(d, record.name, brandId, mine && mine.id);
    if (mine) {   /* the first SKU takes over the brand's custodians, gateway status and files */
      if (mine.profile && Object.keys(mine.profile).length && !(u.profile && Object.keys(u.profile).length)) u.profile = mine.profile;
      const before = clone(mine);
      mine.name = record.name; mine.profile = record.profile || {};
      mine.custodianIds = (before.custodianIds || []).concat((record.custodianIds || []).filter(x => (before.custodianIds || []).indexOf(x) === -1));
      mine.custodian = [before.custodian, record.custodian].filter(Boolean).join(' · ');
    } else d.sbus.push(Object.assign(blank(d, u, record.id), record, { unitId: u.id }));
    sync(d, u);
    return d;
  }
  function rename(doc, kind, id, name) {
    const d = normal(doc);
    if (kind === 'brand') {
      const u = brandOf(d, id), mine = isOwn(d, u);
      brandFree(d, name, id);
      if (!mine && records(d, id).some(s => norm(s.name) === norm(name))) no('A SKU of this brand is already called ' + name + '.');
      u.name = name.trim(); if (mine) mine.name = u.name;
    } else {
      const s = d.sbus.find(x => x.id === id) || no('That SKU is not there any more.');
      skuFree(d, name, s.unitId, id);
      s.name = name.trim();
    }
    return d;
  }
  function moveUnder(doc, brandId, targetId) {
    const d = normal(doc), u = brandOf(d, brandId), t = brandOf(d, targetId), rec = isOwn(d, u);
    if (brandId === targetId) no('Pick another brand.');
    if (!rec) no(records(d, u.id).length ? u.name + ' has SKUs. Move or hide them first.' : u.name + ' has no gateway record. Hide it instead.');
    const mine = isOwn(d, t);
    if (mine) {   /* the target's own record is replaced: its people and files go to this first SKU */
      if (mine.profile && Object.keys(mine.profile).length) t.profile = mine.profile;
      if (!untouched(mine)) merge(rec, mine);
      d.sbus = d.sbus.filter(s => s !== mine);
    }
    /* it keeps its own row in Marketing Led Revenue, with its reports and custodians (brand_sku_revenue.sql) */
    if (u.mlrSbu || rec.mlrSbu) rec.mlrUnit = u.mlrSbu || rec.mlrSbu;
    rec.unitId = t.id;
    d.bizUnits = d.bizUnits.filter(x => x.id !== u.id);
    sync(d, t);
    return d;
  }
  /* code: the SKU's row in Marketing Led Revenue, which the new brand goes on using */
  function moveOut(doc, skuId, newBrandId, newRecordId, code) {
    const d = normal(doc), s = d.sbus.find(x => x.id === skuId) || no('That SKU is not there any more.'), from = brandOf(d, s.unitId);
    if (isOwn(d, from)) no(s.name + ' is already a brand.');
    brandFree(d, s.name, from.id);
    if (norm(from.name) === norm(s.name)) no('There is already a brand called ' + s.name + '.');
    const u = { id: newBrandId, name: s.name, full: '', sector: from.sector || '', mlrSbu: code || '' };
    d.bizUnits.push(u);
    s.unitId = u.id; delete s.mlrUnit;
    sync(d, u);
    if (!records(d, from.id).length) d.sbus.push(blank(d, from, newRecordId));
    return d;
  }
  function hide(doc, kind, id, newRecordId) {
    const d = normal(doc);
    if (kind === 'brand') {
      const u = brandOf(d, id);
      d.hiddenBrands.push({ id, kind, brand: u, records: records(d, id) });
      d.bizUnits = d.bizUnits.filter(x => x.id !== id);
      d.sbus = d.sbus.filter(s => s.unitId !== id);
    } else {
      const s = d.sbus.find(x => x.id === id) || no('That SKU is not there any more.'), u = brandOf(d, s.unitId);
      d.hiddenBrands.push({ id, kind, brandId: u.id, records: [s] });
      d.sbus = d.sbus.filter(x => x.id !== id);
      if (!records(d, u.id).length) d.sbus.push(blank(d, u, newRecordId));
    }
    return d;
  }
  function show(doc, id) {
    const d = normal(doc), h = d.hiddenBrands.find(x => x.id === id) || no('That is not hidden.');
    d.hiddenBrands = d.hiddenBrands.filter(x => x !== h);
    if (h.kind === 'brand') {
      brandFree(d, h.brand.name, h.brand.id);
      h.records.forEach(r => { if (d.sbus.some(s => norm(s.name) === norm(r.name))) no('There is already a SKU called ' + r.name + '.'); });
      d.bizUnits.push(h.brand);
    } else {
      const u = d.bizUnits.find(x => x.id === h.brandId) || no('Show its brand first.');
      skuFree(d, h.records[0].name, u.id, h.records[0].id);
      const mine = isOwn(d, u);
      if (mine && untouched(mine)) d.sbus = d.sbus.filter(s => s !== mine);
      else if (mine) no(u.name + ' now has its own custodians or files. Use Add SKU instead.');
    }
    h.records.forEach(r => d.sbus.push(r));
    sync(d, brandOf(d, h.kind === 'brand' ? h.brand.id : h.brandId));
    return d;
  }
  /* what a change does, in names: for the preview */
  function diff(a0, b0) {
    const a = normal(a0), b = normal(b0);
    const by = list => list.reduce((m, x) => (m[x.id] = x, m), {});
    const au = by(a.bizUnits), bu = by(b.bizUnits), as = by(a.sbus), bs = by(b.sbus);
    const sku = (d, m, s) => !isOwn(d, m[s.unitId]);
    const out = { brandsAdded: [], brandsGone: [], renamed: [], moved: [], skusAdded: [], skusGone: [], custodians: [] };
    Object.keys(bu).forEach(id => { if (!au[id]) out.brandsAdded.push(bu[id].name); else if (au[id].name !== bu[id].name) out.renamed.push({ kind: 'brand', from: au[id].name, to: bu[id].name }); });
    Object.keys(au).forEach(id => { if (!bu[id]) out.brandsGone.push(au[id].name); });
    Object.keys(bs).forEach(id => {
      const x = as[id], y = bs[id];
      if (x && x.unitId !== y.unitId) out.moved.push({ name: y.name, from: au[x.unitId].name, to: bu[y.unitId].name });
      const was = x && sku(a, au, x), is = sku(b, bu, y);
      if (is && !was) out.skusAdded.push(y.name);
      if (x && was && is && x.name !== y.name) out.renamed.push({ kind: 'SKU', from: x.name, to: y.name });
      const before = x ? (x.custodianIds || []) : [], after = y.custodianIds || [];
      if (before.join() !== after.join() || (x && x.unitId !== y.unitId)) out.custodians.push({ name: y.name, ids: after, added: after.filter(e => before.indexOf(e) === -1), removed: before.filter(e => after.indexOf(e) === -1) });
    });
    Object.keys(as).forEach(id => { if (sku(a, au, as[id]) && (!bs[id] || !sku(b, bu, bs[id]))) out.skusGone.push(as[id].name); });
    return out;
  }
  const BR = { norm, normal, own, skus, addBrand, addSku, rename, moveUnder, moveOut, hide, show, diff };
  if (typeof module !== 'undefined' && module.exports) module.exports = BR; else root.BR = BR;
})(typeof window !== 'undefined' ? window : this);
