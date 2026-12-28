'use strict';
// Crafts from an item that cannot be bought again, with a modifier on it that cannot be put back: once it is lost the craft is over. Omen of Whittling can spare it where nothing else does for certain.
// So items that can never be finished for certain without the omen can be finished with it, and the lower limit has to count them (solverBoundWork). Held against every item of small rings.
const test = require('node:test');
const assert = require('node:assert/strict');
const {createEngine} = require('../engine.cjs');
const {setPrices} = require('./support/fixed-prices.cjs');
const {madeUpBase} = require('./support/solver-kit.cjs');
const {prng} = require('./support/random-crafts.cjs');
const {exactCraft, solveExact} = require('./support/exact-craft.cjs');
const {lastRing} = require('./support/exact-rings.cjs');
const SHIFT = Number(process.env.POE2_CHECK_SEED || 0) * 1000003, near = (a, b) => assert.ok(Math.abs(a / b - 1) < 1e-6, `${a} against ${b}`);

test('a kept modifier that cannot be put back and no other ring to buy: the plan has the omen that spares it, and the limit is the cheapest craft', () => {
  // K (level 80) stays, W is wanted, all others are of level 1 and may not stay. A prefix that comes beside K could not be taken off for certain but by the omen. (Until it was put right: 364 and 378.5 ex, "proven the cheapest".)
  const E = createEngine(), base = madeUpBase('Ring', [['K', 'prefix', [[80, 0]]], ...['p0', 'p1'].map(id => [id, 'prefix', [[1, 100]]]), ...['s0', 's1'].map(id => [id, 'suffix', [[1, 100]]]), ['W', 'suffix', [[75, 50]]]]), flat = (id, more = {}) => Object.assign(E.flatten(base.mods.find(m => m.id === id), 0), more);
  setPrices(E, {'Exalted Orb': 1, 'Chaos Orb': 1, 'Omen of Whittling': 1, 'Orb of Annulment': 20, 'Omen of Dextral Annulment': 40, 'Omen of Dextral Exaltation': 30}, {});
  for (const [junk, cost] of [[['s0'], 18], [['s0', 's1'], 78]]) {
    const C = Object.assign(E.planContext(base, [flat('K', {crafted: true})], junk.map(id => flat(id)), [flat('W')], 82, 'rare', 'finish', {leftovers: false}), {league: 'challenge'}), plan = E.solvePlan(C), T = solveExact(E, exactCraft(E, C)); near(T.cost, cost);
    near(plan.expected, cost); near(plan.least, cost); assert.equal(plan.provenCheapest, true); assert.ok(plan.tools.includes('Omen of Whittling')); const sim = E.solverSimulate(C, plan.solution, 300, 5, {maxMs: 60000}); assert.ok(sim.allFinished && Math.abs(sim.mean - cost) < 4 * sim.standardError + 0.02 * cost, `${sim.mean}`);
  }
});

test('random rings like that: no limit is above the cheapest craft, and none is called the cheapest that is not', t => {
  const R = prng(4242 + SHIFT), tally = {rings: 0, opened: 0, proven: 0}; while (tally.rings < 60) {
    const x = lastRing(R); if (!x) continue; const {E, C, alike, what} = x, plan = E.solvePlan(C, {weigh: false}); if (!plan.ok) continue; const T = exactCraft(E, C, {alike, most: 3000}); if (T.tooLarge) continue; solveExact(E, T); tally.rings++;
    assert.ok(plan.least == null || plan.least <= T.cost * (1 + 1e-7), `${what}: limit ${plan.least}, the cheapest craft ${T.cost}`); if (plan.provenCheapest) { tally.proven++; assert.ok(plan.expected <= T.cost * (1 + 1e-6), `${what}: ${plan.expected}, the cheapest craft ${T.cost}`); }
    // Is it such a ring: one with an item that the omen makes one which can be finished for certain?
    const G = E.solverGraph(E.context.solverContext(C, {}), {}), H = E.context.solverLevelGraph(G, {lines: 7}); if (!H.limited && [...H.safe].some((ok, i) => ok && H.base[i] >= 0 && !G.safe[H.base[i]])) tally.opened++;
  }
  t.diagnostic(JSON.stringify(tally)); assert.ok(tally.opened >= 15, JSON.stringify(tally));
});
