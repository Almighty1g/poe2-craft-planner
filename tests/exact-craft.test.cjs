'use strict';
// Plans against the cheapest craft there is: every item of small made-up rings listed by the rule functions, with every step that they allow, and the least cost from
// the equations (tests/support/exact-craft.cjs).
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const {createEngine} = require('../engine.cjs');
const {priced} = require('./support/page-kit.cjs');
const {setPrices} = require('./support/fixed-prices.cjs');
const {madeUpBase} = require('./support/solver-kit.cjs');
const {exactCraft, solveExact} = require('./support/exact-craft.cjs');

// A ring of few modifiers: two prefixes and two suffixes like each other, and the wanted ones. alike: those of a side differ in nothing.
const PRICES = {'Exalted Orb': 1, 'Orb of Annulment': 1, 'Chaos Orb': 4, 'Greater Exalted Orb': 2, 'Orb of Transmutation': 0.1, 'Orb of Augmentation': 0.1, 'Regal Orb': 0.4, 'Orb of Alchemy': 0.6, 'Omen of Sinistral Annulment': 4, 'Omen of Sinistral Erasure': 3, 'Omen of Dextral Exaltation': 2};
const few = (side, tiers, n = 2) => Array.from({length: n}, (_, i) => i).map(i => [side[0] + i, side, tiers]), alike = id => /^[ps]\d/.test(id) ? id[0] : id;
function ring(mods, wants, level, prices, opts) {
  const E = createEngine(); setPrices(E, {...PRICES, ...prices}, {}); const base = madeUpBase('Ring', mods);
  return {E, C: Object.assign(E.planContext(base, [], [], wants.map(([id, tier]) => E.flatten(base.mods.find(m => m.id === id), tier)), level, 'normal', 'custom', opts), {league: 'challenge'})};
}
const least = (E, C, markAny) => { const T = exactCraft(E, C, {alike, markAny}); assert.ok(!T.tooLarge); return solveExact(E, T).cost; };
const near = (a, b) => assert.ok(Math.abs(a / b - 1) < 1e-7, `${a} against ${b}`);
const WHY = /doesn't yet try putting a Forgemark on a mod you want to keep/, NOTE = /The game's rules let a Forgemark go on a modifier you want as well/;
function notProven(E, plan) {
  assert.deepEqual([plan.provenCheapest, plan.least, plan.whittling && plan.whittling.atBest, [...plan.marksUntried]], [false, null, null, ['Forgemark']]); assert.equal([...plan.caveats].filter(c => NOTE.test(c)).length, 1);
}

test('a Forgemark can also go on a wanted modifier, which the search does not try: such a plan is not the cheapest, and no lower limit is stated', () => {
  const mods = [...few('prefix', [[14, 100]]), ...few('suffix', [[24, 250]]), ['W0', 'suffix', [[33, 100], [23, 40], [16, 40]]]], opts = {leftovers: false, basePrice: 3}, marks = {'Vermilion Gold': 3, 'Auric Gold': 1};
  const {E, C} = ring(mods, [['W0', 0]], 60, marks, opts), plan = E.solvePlan(C, {simple: false}), all = least(E, C, true); near(plan.expected, 6.526884529362268); near(all, 4.682258568548478); near(least(E, C, false), plan.expected);
  notProven(E, plan); assert.equal(plan.cheapestButForMarks, true);
  // With the omen priced as well, on request with fewer marks, and stopped halfway.
  const omen = ring(mods, [['W0', 0]], 60, {...marks, 'Omen of Whittling': 1}, opts), wide = omen.E.solvePlan(omen.C); notProven(omen.E, wide); assert.ok(least(omen.E, omen.C, true) < wide.expected);
  const one = E.solvePlan(C, {maxMarks: 1}); notProven(E, Object.assign({}, one, {whittling: {atBest: null}})); assert.equal(one.cheapestWithinMarks, false);
  const stop = vm.runInContext('SOLVER_STOP', omen.E.context), work = () => omen.E.context.solvePlanWork(omen.C, {}); let steps = 0, stopped = 0; for (const w = work(); !w.next().done;) steps++;
  for (let n = 1; n < steps; n++) { const w = work(); let x = null; for (let k = 0; k < n; k++) x = w.next(); while (!x.done) x = w.throw(stop); if (!x.value.ok) continue; stopped++; assert.deepEqual([x.value.stopped, x.value.provenCheapest, x.value.least, [...x.value.marksUntried]], [true, false, null, ['Forgemark']]); } assert.ok(stopped > 0, `${steps} looks`);
  // What the page says, before and after the check in the background corrects the cost.
  const P = priced({...PRICES, ...marks}), view = Object.assign({}, plan, {marksUntried: ['Forgemark']}); for (const expected of [plan.expected, 1.2 * plan.expected]) { const open = P.context.V.planOpen({...view, expected}); assert.match(open.why.join(' '), WHY); assert.equal(open.most, "How much a better plan could save isn't known."); }
  assert.match(P.context.V.planOpen({...view, marksUntried: ['Bloodmark']}).why.join(' '), /putting a Bloodmark on a mod you want to keep/);
  // The same ring without a price for a Forgemark: as it was, proven, with its limit.
  const bare = ring(mods, [['W0', 0]], 60, {}, opts), p = bare.E.solvePlan(bare.C); near(p.expected, least(bare.E, bare.C, true)); assert.deepEqual([p.provenCheapest, p.marksUntried, p.cheapestButForMarks], [true, undefined, undefined]); near(p.least, p.expected); assert.ok(![...p.caveats].some(c => NOTE.test(c)));
});

test('an Upgrading Forgemark on a wanted modifier that is good enough: not tried where the highest tier can roll, and then nothing is proven, though it is no step of the search', () => {
  const mods = [...few('prefix', [[28, 100], [26, 100]]), ...few('suffix', [[31, 250], [6, 100]], 3), ['W0', 'prefix', [[16, 100], [13, 250]]], ['W1', 'suffix', [[28, 100]]]], opts = {leftovers: false, basePrice: 20}, cheap = {'Orb of Annulment': 4, 'Chaos Orb': 0.5, 'Greater Chaos Orb': 1, 'Greater Exalted Orb': null, 'Omen of Sinistral Annulment': null, 'Sanguar Oil': 1};
  const {E, C} = ring(mods, [['W0', 1], ['W1', 0]], 35, cheap, opts), plan = E.solvePlan(C), all = least(E, C, true); near(plan.expected, 24.50793251070259); near(all, 10.702986615818803); assert.ok(!E.solverGraph(C).menu.some(a => a.kind === 'mark'));
  assert.deepEqual([plan.provenCheapest, plan.least, [...plan.marksUntried]], [false, null, ['Forgemark']]);
  // Above item level 35 it cannot be used: nothing changes there.
  const high = ring(mods, [['W0', 1], ['W1', 0]], 36, cheap, opts), p = high.E.solvePlan(high.C); assert.deepEqual([p.provenCheapest, p.marksUntried], [true, undefined]); near(p.least, p.expected);
});
