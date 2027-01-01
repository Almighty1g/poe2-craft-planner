'use strict';
// "I only have this one base: never start over" (opts.oneBase): no plan buys another base or another item like the first, whatever is typed for them, and every plan
// is sure to end on the one item there is.
const test = require('node:test'), assert = require('node:assert/strict');
const {MARKETS} = require('./support/markets.cjs'), {priced, baseNamed, modNamed, craft} = require('./support/page-kit.cjs'), {foreseen} = require('./support/solver-kit.cjs');
const E = priced({...MARKETS.LIVE_LIKE}), ring = baseNamed(E, 'Ring'), f = (n, t) => E.flatten(modNamed(ring, n), t), V = E.context.V;
const LIFE = '+# to maximum Life', FIRE = '+#% to Fire Resistance', COLD = '+#% to Cold Resistance', bought = plan => ['a fresh base', 'another item like the starting one'].filter(n => plan.expectedCounts[n] > 0);

test('the same crafts with and without: with it nothing is bought again, the plan is sure to finish, costs no less, and playing it on full items never loses the item', () => {
  let dearer = 0; for (const [want, more] of [[[f(LIFE, 2)], {leftovers: true}], [[f(LIFE, 2), f(FIRE, 2)], {leftovers: true}], [[f(LIFE, 4), f(COLD, 4)], {}]]) {
    const free = E.solvePlan(craft(E, ring, {want, basePrice: 5, ...more})), C = craft(E, ring, {want, basePrice: 5, startPrice: 5, oneBase: true, ...more}); assert.equal(C.basePrice, null); assert.equal(C.startPrice, null);
    const one = E.solvePlan(C); assert.equal(one.ok, true); assert.deepEqual(bought(one), []); assert.ok(one.expected >= free.expected - 1e-9); if (bought(free).length) dearer++;
    assert.ok(!E.craftMenu(C).some(a => a.kind === 'restart' || a.kind === 'rebuy')); foreseen(assert, E, C, one, {steps: 120, seed: 3, what: 'one base'});
    // Played out: every run ends on this item.
    const PL = E.practicePlan(V.planForPage(C, {trials: 0}).plan); for (let seed = 1; seed <= 6; seed++) { let P = E.practiceStart(PL.C, {seed}), k = 0; for (; k < 20000 && E.practiceView(PL.C, P, PL).finished !== true; k++) { const g = E.practiceGuide(PL.C, PL, P); assert.ok(g.step, g.text); P = E.practiceDo(PL.C, P, g.step, PL).P; } assert.equal(E.practiceView(PL.C, P, PL).finished, true); assert.ok(!Object.keys(P.spent).some(x => x.startsWith('base:'))); }
  }
  assert.ok(dearer >= 2, 'else the comparison says nothing');
});

test('where nothing is sure to finish on one base, the page says that and what to do, and does not ask for a price', () => {
  // A wanted fractured mod: the Fracturing Orb can lock another one, and nothing brings the item back from that.
  const want = [Object.assign(f(LIFE, 2), {mustFracture: true}), f(FIRE, 2)], with_ = more => V.planForPage(craft(E, ring, {want, ...more}), {trials: 0});
  assert.equal(with_({basePrice: 5}).plan.ok, true); const view = with_({basePrice: 5, oneBase: true}); assert.equal(view.plan.ok, false); assert.deepEqual([view.plan.reason, view.plan.detail], ['no-certain-plan', 'one_base']);
  const html = V.planNoneHTML(view, false); assert.match(html, /No safe plan for one base/); assert.match(html, /Untick “I only have this one base”/); assert.doesNotMatch(html, /typebase|typestart|Type that price/);
});

test('the page says under the cost that the plan is for one base, and does not ask for the price of another', () => {
  const view = V.planForPage(craft(E, ring, {want: [f(LIFE, 0), f(FIRE, 0), f(COLD, 0)], leftovers: true, basePrice: 5, oneBase: true}), {trials: 0}), said = o => V.planViewHTML(view, {basePrice: null, ...o});
  assert.match(said({oneBase: true}), /<b>For your one base:<\/b> this plan never starts over/); assert.doesNotMatch(said({oneBase: true}), /typebase|typestart/); assert.match(said({}), /typebase/); assert.doesNotMatch(said({}), /For your one base/);
});

test('planItem honors oneBase for the current call, including a must-fracture request and a starting item', () => {
  const {createEngine, planItem} = require('../engine.cjs');
  const api = createEngine();
  require('./support/markets.cjs').market(api, 'LIVE_LIKE');
  const life = {id: '5042', tier: 2}, fire = {id: '5037', tier: 2};
  const run = changes => planItem(api, {baseId: '1', basePrice: 5, targets: [life, fire], leftovers: true,
    solver: {trials: 0, maxMs: 0}, search: {screenN: 4, finalN: 10, screenMs: 0, finalMs: 0, minTrials: 1}, ...changes});
  const check = result => {
    assert.equal(result.solver.ok, true, result.solver.reason);
    assert.deepEqual(bought(result.solver), []);
    assert.ok(!result.solver.steps.some(s => s.kind === 'restart' || s.kind === 'rebuy'));
    assert.equal(result.basePriceExalted, undefined);
    assert.equal(result.startPriceExalted, undefined);
  };
  assert.ok(bought(run({}).solver).length, 'the control must actually use a replacement');
  check(run({oneBase: true}));
  check(run({oneBase: true, start: {rarity: 'rare', keep: [life]}, startPrice: 1, targets: [fire]}));
  const unsafe = run({oneBase: true, leftovers: false, targets: [{...life, mustFracture: true}, fire]}).solver;
  assert.deepEqual([unsafe.ok, unsafe.reason, unsafe.detail], [false, 'no-certain-plan', 'one_base']);
  for (const oneBase of ['true', 1, null]) assert.throws(() => run({oneBase}), /oneBase must be a boolean/);
  assert.ok(bought(run({oneBase: false}).solver).length, 'the next call can use a replacement again');
});
