'use strict';
// What the player sees: the worked-out plan as cards, its shopping list, the base price, and the older recipe under it.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const {createEngine} = require('../engine.cjs');
const {setPrices} = require('./support/fixed-prices.cjs');
const {MARKETS} = require('./support/markets.cjs');
const read = f => fs.readFileSync(path.join(__dirname, '../renderer', f), 'utf8');
const html = read('index.html');
const cut = (a, b) => html.slice(html.indexOf(a), html.indexOf(b, html.indexOf(a)));
const page = () => createEngine({extra: read('price-book.js') + read('plan-view.js') + cut("// The auto-simulator's verdict", '// UI runs the same search') +
  '\nglobalThis.V={planCards,planText,planStop,planViewHTML,planShoppingHTML,planAnswerHTML,cleanBases,basePriceExalted,baseProblem,set:(s,a)=>{SOLVED=s;AUTOSIM=a;},tally:()=>craftTally};let SOLVED=null,AUTOSIM=null;'
    .replace('let SOLVED=null,AUTOSIM=null;', '')});
const text = s => s.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
const plain = x => JSON.parse(JSON.stringify(x));
function ring(E, basePrice) {
  const b = E.BASES['1'], pick = id => E.flatten(b.mods.find(m => m.id === id), 2);
  setPrices(E, MARKETS.LIVE_LIKE); E.PRICES.basePrice = basePrice;
  return Object.assign(E.planContext(b, [], [], [pick('5042'), pick('5037')], 82, 'normal', 'custom', basePrice == null ? {} : {basePrice}), {league: 'challenge'});
}

test('misses that call for the same step become one card, and nothing reachable is lost', () => {
  const E = page(), V = E.context.V, view = E.solverForPage(ring(E, 5)), cards = V.planCards(view.plan);
  const open = view.plan.steps.filter(s => !s.done);
  assert.equal(cards.reduce((n, c) => n + c.merged, 0), open.length);
  assert.ok(cards.length < open.length);
  assert.equal(cards.filter(c => c.kind === 'restart' && c.position.rarity === 'magic' && !c.position.on.length).length, 1);
  for (const s of open) assert.ok(cards.some(c => c.step === s.step && c.position.rarity === s.position.rarity && String(c.position.on) === String(s.position.on)));
  // A card made from several positions must not show the odds of only one of them.
  const merged = text(V.planViewHTML(view, {basePrice: 5})).split('Magic item with none of your mods')[1].split(' Magic item with ')[0];
  assert.match(merged, /Start over on a fresh base/); assert.doesNotMatch(merged, /Then:/);
});
test('the plan leads with its cost and its check, and asks for a base price only when there is none', () => {
  const E = page(), V = E.context.V, view = E.solverForPage(ring(E, 5)), shown = text(V.planViewHTML(view, {basePrice: 5}));
  assert.match(shown, /^Cheapest plan for this craft 8\d ex average cost, start to finish/);
  assert.match(shown, /Checked by playing it 300 times: \d+ ex on average, give or take \d/);
  assert.doesNotMatch(shown, /Tip:/);
  const none = E.solverForPage(ring(E, null));
  assert.match(text(V.planViewHTML(none, {basePrice: null})), /first base not counted.*Tip: type what a new base costs/);
});
test('the shopping list comes from the new plan, counts bases apart, and leaves the old plan\'s list alone', () => {
  const E = page(), V = E.context.V, view = E.solverForPage(ring(E, 5)), before = JSON.stringify(V.tally());
  const shown = text(V.planShoppingHTML(view.sim, 5));
  assert.match(shown, /About \d+ bases in all, counting the first/); assert.match(shown, /Greater Orb of Transmutation/);
  assert.doesNotMatch(shown, /×\d+ 🦴 new/);
  assert.equal(JSON.stringify(V.tally()), before);
});
test('the older recipe is folded under a plan, and is the answer when there is no plan', () => {
  const E = page(), V = E.context.V, view = E.solverForPage(ring(E, 5));
  V.set(view, null);
  const led = V.planAnswerHTML('<i>OLD STEPS</i>', '', '<i>OLD LIST</i>');
  assert.ok(led.indexOf('Cheapest plan') < led.indexOf('<details class="oldplan">') && led.indexOf('<details') < led.indexOf('OLD STEPS'));
  V.set({plan: {ok: false}, html: '<i>NO PLAN</i>'}, null);
  const old = V.planAnswerHTML('<i>OLD STEPS</i>', '', '<i>OLD LIST</i>');
  assert.match(old, /NO PLAN.*OLD STEPS.*OLD LIST/); assert.doesNotMatch(old, /<details/);
});
test('base prices: zero is a price, nonsense is not, other currencies need a rate', () => {
  const V = page().context.V;
  assert.equal(V.basePriceExalted({amount: 0, unit: 'exalted'}, {}), 0); assert.equal(V.basePriceExalted({amount: 2, unit: 'divine'}, {divine: 300}), 600);
  assert.equal(V.basePriceExalted({amount: 2, unit: 'divine'}, {}), null); assert.equal(V.basePriceExalted(undefined, {}), null);
  for (const [a, u] of [[-1, 'exalted'], [NaN, 'exalted'], ['5', 'exalted'], [1, 'gold'], [Infinity, 'chaos']]) assert.ok(V.baseProblem(a, u));
  assert.deepEqual(plain(V.cleanBases({L: {1: {amount: 5, unit: 'exalted'}, nope: {amount: 1, unit: 'exalted'}, 2: {amount: -1, unit: 'exalted'}}, M: 3})), {L: {1: {amount: 5, unit: 'exalted'}}});
  assert.deepEqual(plain(V.cleanBases(null)), {});
});
test('the page passes both runes to the engine, saves them, and has dropped the old jewel hint', () => {
  assert.equal(html.match(/\{extraSuffix,extraCrafted,\.\.\.goalOptions\(/g).length, 2);
  assert.match(html, /\{extraSuffix,extraCrafted,jewel:!!b\.jewel\}/);
  assert.match(html, /astrids:\$\("#astrids"\)\.checked/); assert.match(html, /checked=c\.astrids===true/);
  assert.doesNotMatch(html, /5th mod comes from/);
});
test('copied steps are the cards of the plan, as plain text', () => {
  const E = page(), V = E.context.V, {plan} = E.solverForPage(ring(E, 5)), copied = V.planText(plan, 'Craft: Ring');
  assert.equal(copied.split('\n').filter(l => /^\d+\. /.test(l)).length, V.planCards(plan).length);
  assert.match(copied, /1\. A fresh Normal base: use Greater Orb of Transmutation/); assert.match(copied, /start over on a fresh base/);
  assert.doesNotMatch(copied, /<|&[a-z]+;/);
  assert.match(html, /function planToText\(\)\{\n  if\(SOLVED&&SOLVED\.plan&&SOLVED\.plan\.ok\) return planText\(/);
});
test('the plan says when to stop, for every kind of goal', () => {
  const V = page().context.V, stop = goal => V.planStop({goal});
  assert.equal(stop({wanted: 2, atLeast: 2, must: [], leftovers: false}), 'Stop when every mod you want is on and nothing else is.');
  assert.equal(stop({wanted: 2, atLeast: 2, must: [], leftovers: true}), 'Stop when every mod you want is on. Extra mods can stay.');
  assert.equal(stop({wanted: 4, atLeast: 3, must: ['A', 'B'], leftovers: true}), 'Stop when at least 3 of your 4 mods are on, including A and B. Extra mods can stay.');
  const E = page(), C = ring(E, 5), strict = E.solverForPage(C).plan.expected, loose = E.solverForPage(Object.assign(ring(E, 5), {leftovers: true}));
  assert.ok(loose.plan.expected < strict); assert.match(text(E.context.V.planViewHTML(loose, {basePrice: 5})), /Goal: Every mod you want is on\. Extra mods can stay\./);
});
test('both goal settings and the must-have marks are saved and loaded, and older crafts load as before', () => {
  assert.match(html, /leftovers:\$\("#leftovers"\)\.checked, atLeast:/); assert.match(html, /checked=c\.leftovers===true/); assert.match(html, /mustEl\.checked=p\.must===true/);
  // A must-have box is a flag, never a picked modifier.
  assert.equal(html.match(/input\[type=checkbox\]:checked"\)/g), null);
});
