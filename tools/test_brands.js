/* node tools/test_brands.js — the Brand and SKU rules (brands.js) */
const assert = require('assert');
const BR = require('../brands.js');

const rec = (id, name, extra) => Object.assign({ id, name, custodianIds: [], custodian: '', gateway: 'Activate' }, extra);
const base = () => ({
  bizUnits: [{ id: 'u-accl', name: 'ACCL', sector: 'Building Materials', mlrSbu: 'ACCL' }],
  sbus: [rec('s-accl', 'ACCL', { unitId: 'u-accl', custodianIds: ['1'], guideLink: 'https://x/g', profile: { tagline: 'Strong' } }),
    rec('s-benzol', 'Benzol', { custodianIds: ['2'] }),                       /* saved before SBUs existed */
    rec('s-tyre', 'Tyre', { custodianIds: ['3'] })]
});
let n = 0, failed = 0;
function test(name, fn) { n++; try { fn(); } catch (e) { failed++; console.log('FAIL', name, '-', e.message); } }
const names = (d) => d.bizUnits.map(u => u.name).sort();
const brand = (d, name) => d.bizUnits.find(u => u.name === name);
const skuNames = (d, name) => BR.skus(d, brand(d, name).id).map(s => s.name);
const withAuto = () => BR.addBrand(base(), { id: 'u-auto', name: 'Automobile', sector: 'Mobility', mlrSbu: '' }, rec('s-auto', 'Automobile'));

test('a record without unitId becomes a brand, input untouched', () => {
  const d0 = base(), d = BR.normal(d0);
  assert.deepStrictEqual(names(d), ['ACCL', 'Benzol', 'Tyre']);
  assert.strictEqual(d0.bizUnits.length, 1);
  assert.deepStrictEqual(skuNames(d, 'Benzol'), []);
});
test('first SKU takes over custodians and files; profile stays with the brand', () => {
  const d = BR.addSku(base(), 'u-accl', rec('s-new', 'OPC', { custodianIds: ['9'] }));
  assert.deepStrictEqual(skuNames(d, 'ACCL'), ['OPC']);
  const s = BR.skus(d, 'u-accl')[0];
  assert.strictEqual(s.id, 's-accl'); assert.deepStrictEqual(s.custodianIds, ['1', '9']); assert.strictEqual(s.guideLink, 'https://x/g');
  assert.strictEqual(brand(d, 'ACCL').profile.tagline, 'Strong');
});
test('first SKU keeps the gateway status and attached files', () => {
  const d0 = base(); Object.assign(d0.sbus[0], { gateway: 'Active', guide: true, gate: 'G2' });
  const s = BR.skus(BR.addSku(d0, 'u-accl', rec('s-new', 'OPC', { guide: false, gate: 'G0' })), 'u-accl')[0];
  assert.deepStrictEqual([s.gateway, s.guide, s.gate], ['Active', true, 'G2']);
});
test('a brand moved under another keeps its own row in Marketing Led Revenue', () => {
  const d0 = withAuto(); Object.assign(BR.normal(d0), {});
  d0.sbus.find(s => s.id === 's-tyre').mlrSbu = 'Tyre';
  const d = BR.moveUnder(d0, 'bu-s-tyre', 'u-auto');
  assert.strictEqual(brand(d, 'Automobile').mlrSbu, '');
  assert.strictEqual(d.sbus.find(s => s.id === 's-tyre').mlrUnit, 'Tyre');
  const out = BR.moveOut(d, 's-tyre', 'u-t2', 's-a2', 'Tyre');
  assert.strictEqual(brand(out, 'Tyre').mlrSbu, 'Tyre');
  assert.strictEqual(out.sbus.find(s => s.id === 's-tyre').mlrUnit, undefined);
});
test('second SKU is a new record with the brand link', () => {
  const d = BR.addSku(BR.addSku(base(), 'u-accl', rec('a', 'OPC')), 'u-accl', rec('b', 'PCC'));
  assert.deepStrictEqual(skuNames(d, 'ACCL'), ['OPC', 'PCC']);
  assert.strictEqual(d.sbus.find(s => s.id === 'b').mlrSbu, 'ACCL');
});
test('brands move under a new brand as SKUs, keeping ids and custodians', () => {
  let d = withAuto();
  d = BR.moveUnder(d, 'bu-s-benzol', 'u-auto'); d = BR.moveUnder(d, 'bu-s-tyre', 'u-auto');
  assert.deepStrictEqual(names(d), ['ACCL', 'Automobile']);
  assert.deepStrictEqual(skuNames(d, 'Automobile').sort(), ['Benzol', 'Tyre']);
  assert.deepStrictEqual(d.sbus.find(s => s.id === 's-benzol').custodianIds, ['2']);
  assert.ok(!d.sbus.some(s => s.id === 's-auto'), 'the empty placeholder record goes');
});
test('a brand with SKUs cannot move under another', () => {
  const d = BR.moveUnder(withAuto(), 'bu-s-tyre', 'u-auto');
  assert.throws(() => BR.moveUnder(d, 'u-auto', 'u-accl'), /has SKUs/);
});
test('a SKU moves out as its own brand; the old brand stays usable', () => {
  let d = BR.moveUnder(withAuto(), 'bu-s-tyre', 'u-auto');
  d = BR.moveOut(d, 's-tyre', 'u-tyre2', 's-auto2');
  assert.deepStrictEqual(names(d), ['ACCL', 'Automobile', 'Benzol', 'Tyre']);
  assert.ok(BR.own(d, 'u-auto'), 'Automobile has its own record again');
});
test('rename keeps ids; a brand without SKUs renames its record too', () => {
  const d = BR.rename(base(), 'brand', 'u-accl', 'Akij Cement');
  assert.strictEqual(brand(d, 'Akij Cement').id, 'u-accl');
  assert.strictEqual(d.sbus.find(s => s.id === 's-accl').name, 'Akij Cement');
  assert.throws(() => BR.rename(d, 'brand', 'u-accl', 'tyre'), /already/);
});
test('hiding the only SKU leaves the brand with its own record', () => {
  let d = BR.moveUnder(withAuto(), 'bu-s-tyre', 'u-auto');
  d = BR.hide(d, 'sku', 's-tyre', 's-auto3');
  assert.ok(brand(d, 'Automobile')); assert.deepStrictEqual(skuNames(d, 'Automobile'), []);
  assert.ok(BR.own(d, 'u-auto'));
  d = BR.show(d, 's-tyre');
  assert.deepStrictEqual(skuNames(d, 'Automobile'), ['Tyre']);
});
test('hide and show a brand', () => {
  let d = BR.hide(base(), 'brand', 'u-accl');
  assert.ok(!brand(d, 'ACCL')); assert.ok(!d.sbus.some(s => s.id === 's-accl'));
  assert.strictEqual(d.hiddenBrands.length, 1);
  d = BR.show(d, 'u-accl');
  assert.ok(brand(d, 'ACCL')); assert.strictEqual(d.hiddenBrands.length, 0);
});
test('showing is refused when the name is taken again', () => {
  let d = BR.hide(base(), 'brand', 'u-accl');
  d = BR.addBrand(d, { id: 'u2', name: 'ACCL' }, rec('s2', 'ACCL'));
  assert.throws(() => BR.show(d, 'u-accl'), /already/);
});
test('diff names what was added, removed, renamed, moved and hidden', () => {
  const a = BR.normal(base()), b = BR.moveUnder(withAuto(), 'bu-s-tyre', 'u-auto');
  const x = BR.diff(a, b);
  assert.deepStrictEqual(x.brandsAdded, ['Automobile']); assert.deepStrictEqual(x.brandsGone, ['Tyre']);
  assert.deepStrictEqual(x.moved, [{ name: 'Tyre', from: 'Tyre', to: 'Automobile' }]);
});
console.log(failed ? failed + ' of ' + n + ' FAILED' : 'ALL PASS (' + n + ')');
process.exit(failed ? 1 : 0);
