'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const {createEngine} = require('../engine.cjs');
const book = fs.readFileSync(path.join(__dirname, '../renderer/price-book.js'), 'utf8');
const make = () => { const E = createEngine({extra: book + '\nglobalThis.B={mergePrices,manualProblem,cleanManual,pricedNames,pricedTools,unitPrice,setTally:t=>{craftTally=t;}};'}); return {E, B: E.context.B}; };
const plain = x => JSON.parse(JSON.stringify(x));
const live = {byName: {'Orb of Annulment': 120, 'Chaos Orb': 12, 'Divine Orb': 300}, rates: {divine: 300, chaos: 12}, times: {'Orb of Annulment': 500}, ts: 900};
const m = (amount, unit = 'exalted') => ({amount, unit, ts: 1000});

test('a manual price beats the live one and says so; clearing it brings the live one back', () => {
  const {B} = make(), r = B.mergePrices(live, {'Orb of Annulment': m(50)});
  assert.equal(r.byName['Orb of Annulment'], 50); assert.deepEqual(plain(r.meta['Orb of Annulment']), {source: 'manual', ts: 1000});
  const back = B.mergePrices(live, {}); assert.equal(back.byName['Orb of Annulment'], 120); assert.deepEqual(plain(back.meta['Orb of Annulment']), {source: 'live', ts: 500});
});
test('Chaos and Divine prices convert, and a manual Divine or Chaos price sets the rate', () => {
  const {B} = make();
  assert.equal(B.mergePrices(live, {'Orb of Annulment': m(10, 'chaos')}).byName['Orb of Annulment'], 120);
  const r = B.mergePrices(live, {'Orb of Annulment': m(2, 'divine'), 'Divine Orb': m(20, 'chaos'), 'Chaos Orb': m(10)});
  assert.equal(r.rates.divine, 200); assert.equal(r.byName['Orb of Annulment'], 400); assert.equal(r.byName['Divine Orb'], 200);
});
test('it works fully offline, and says when a price has no exchange rate', () => {
  const {B} = make(), r = B.mergePrices(null, {'Orb of Annulment': m(2, 'divine'), 'Regal Orb': m(1.5)});
  assert.equal(r.loaded, true); assert.equal(r.byName['Regal Orb'], 1.5); assert.equal(r.byName['Orb of Annulment'], undefined); assert.deepEqual(plain(r.unusable), ['Orb of Annulment']);
  assert.equal(B.mergePrices(null, {}).loaded, false);
});
test('bad manual prices are refused and never survive loading', () => {
  const {B} = make();
  for (const [n, a, u] of [['Regal Orb', 0, 'exalted'], ['Regal Orb', -1, 'exalted'], ['Regal Orb', NaN, 'exalted'], ['Regal Orb', Infinity, 'exalted'], ['Regal Orb', '5', 'exalted'],
    ['Regal Orb', 1, 'gold'], ['Divine Orb', 1, 'divine'], ['Chaos Orb', 1, 'chaos'], ['Exalted Orb', 2, 'chaos']]) assert.ok(B.manualProblem(n, a, u), `${n} ${a} ${u}`);
  assert.deepEqual(plain(B.cleanManual({L: {'Regal Orb': m(2), 'Vaal Orb': {amount: 'x', unit: 'exalted'}, 'Exalted Orb': m(9)}, M: null})), {L: {'Regal Orb': m(2)}});
  assert.deepEqual(plain(B.cleanManual('junk')), {});
});
test('Exalted stays 1 whatever the inputs say', () => {
  const {B} = make(); assert.equal(B.mergePrices({byName: {'Exalted Orb': 7}, rates: {}}, {'Exalted Orb': m(9, 'chaos')}).byName['Exalted Orb'], 1);
});
test('every plan says where each price came from; guesses never look real', () => {
  const {E, B} = make(); B.setTally({'orb:exalt': 1, 'orb:annul': 2, 'orb:chaos': 3, 'orb:fracture': 1, 'omen:sin_annul': 1});
  const offline = E.shoppingListHTML(); assert.match(offline, /built-in estimate from/); assert.match(offline, /no price, rough guess/); assert.doesNotMatch(offline, /live from/);
  const r = B.mergePrices({...live, times: {'Orb of Annulment': Date.now() - 2 * 36e5}}, {'Chaos Orb': m(10)});
  Object.assign(E.PRICES, {byName: r.byName, meta: r.meta, rates: r.rates, loaded: true});
  const html = E.shoppingListHTML();
  assert.match(html, /your own price: Chaos Orb/); assert.match(html, /live from poe\.ninja \(2 hours old\): Orb of Annulment/);
  assert.match(html, /built-in estimate from [^<]+<\/b>: Fracturing Orb/); assert.match(html, /rough guess<\/b>: Omen of Sinistral Annulment/);
  assert.match(E.priceSourceNote(['Orb of Annulment'], Date.now() + 3 * 864e5), /3 days old.*over a day old/);
  delete E.PRICES.meta['Chaos Orb']; assert.equal(E.priceSource('Chaos Orb'), 'unknown');
});
test('the price list covers every orb, omen, bone and essence the engine can spend', () => {
  const {E, B} = make(), names = new Set(B.pricedNames());
  for (const o of [...Object.values(E.ORBS), ...Object.values(E.OMENS)]) if (o.n !== 'Exalted Orb' && o.n !== 'Essence') assert.ok(names.has(o.n), o.n);
  for (const n of ['Preserved Collarbone', 'Essence of the Body']) assert.ok(names.has(n), n);
  // The three grades of Essence of Sorcery came into the data from the client's table; a tool without a price box could not be planned with.
  for (const n of ['Lesser Essence of Sorcery', 'Essence of Sorcery', 'Greater Essence of Sorcery', 'Essence of Hysteria']) assert.equal(B.pricedTools().get(n), 'ess:' + n);
});
test('every tool that any step can use has a price box, with the kind the engine gives it: the Forgemark currencies too', () => {
  const {E, B} = make(), tools = B.pricedTools(), names = new Set(B.pricedNames()), missing = new Set();
  for (const base of Object.values(E.BASES)) for (const level of [30, 82]) {
    const des = base.mods.find(m => m.des), C = E.planContext(base, [], [], des ? [E.flatten(des, 0)] : [], level, 'normal', 'custom', {desChance: 0.5, basePrice: 1, runeSteps: true});
    for (const a of E.craftMenu(E.runeContext(C, () => true))) for (const key of Object.keys(a.ledger)) { const {name} = E.keyName(key); if (name === 'Exalted Orb' || key.startsWith('base:')) continue; if (!names.has(name)) missing.add(name); else assert.equal(tools.get(name), key); }
  }
  assert.deepEqual([...missing], []);
  for (const n of ['Sanguar Resin', 'Sanguar Thread', 'Sanguar Oil', 'Vermilion Gold', 'Raw Bloodstone', "Artificer's Orb", "Serle's Triumph", "Astrid's Creativity", 'Essence of the Abyss', 'Liquid Disgust', 'Omen of Whittling']) assert.ok(names.has(n), n);
  // The four Bloodvials: no price list has them, so a typed price is the only one a plan can have, and the box for it is there.
  for (const n of ['Bloodvial of Komaki', 'Bloodvial of Eldra', 'Bloodvial of Rithva', 'Bloodvial of Sevira']) { assert.equal(tools.get(n), 'mark:' + n); assert.equal(E.priceSource(n), 'guess', `${n} has no price of its own`); }
});
test('nothing on screen names the old price site', () => {
  for (const f of ['../renderer/craft-engine.js', '../renderer/index.html', '../renderer/price-book.js', '../main.js', '../preload.js']) assert.doesNotMatch(fs.readFileSync(path.join(__dirname, f), 'utf8'), /poe2scout/i, f);
});
