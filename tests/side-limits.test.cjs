'use strict';
// Some rings and amulets do not hold three prefixes and three suffixes: a Penumbra Ring holds five and one, others of its kind four and two, or the other way round. The search takes the limits of each
// side from the craft and knows no fixed three: its items, its keys, the notes of the levels, its count of what is to come and its arrays. Here made-up rings get such limits.
const test = require('node:test'), assert = require('node:assert/strict');
const {leastFound, createEngine, prng, pick, SHIFT, madeUpBase, onFullItems, foreseen, stepAgainstRules} = require('./support/solver-kit.cjs'), {setPrices} = require('./support/fixed-prices.cjs');
const OMEN = 'Omen of Whittling', LIMITS = [[5, 1], [4, 2], [2, 4], [1, 5]];
// A ring with these limits, seven modifiers that nobody asked for on the longer side and three on the other one, one wanted modifier on each side, and as many to remove as there is room for.
function ring([prefix, suffix], {leftovers = false, seed = 1, omen, most = 9} = {}) {
  const E = createEngine(), R = prng(9100 + seed + SHIFT), long = prefix > suffix ? 'prefix' : 'suffix', short = long === 'prefix' ? 'suffix' : 'prefix', mods = [], room = {prefix, suffix};
  E.context.limitsWith = (base, serles, astrids) => ({prefix, suffix: suffix + (serles ? 1 : 0), magic: {prefix: 1, suffix: 1}, ...(astrids ? {crafted: 2} : {})});
  for (let i = 0; i < 7; i++) mods.push(['L' + i, long, [[pick(R, [1, 8, 20, 35, 60]), 100]]]); for (let i = 0; i < 3; i++) mods.push(['S' + i, short, [[pick(R, [1, 25, 50]), 100]]]); mods.push(['W', long, [[70, 60], [40, 200]]], ['V', short, [[55, 80]]]);
  setPrices(E, {'Exalted Orb': 1, 'Orb of Annulment': 3, 'Omen of Dextral Annulment': 2, 'Omen of Sinistral Annulment': 2, 'Chaos Orb': 1.5, 'Regal Orb': 1, 'Orb of Transmutation': 0.1, 'Orb of Augmentation': 0.1, 'Orb of Alchemy': 0.6, 'Fracturing Orb': 25, ...(omen ? {[OMEN]: omen} : {})}, {});
  const base = madeUpBase('Ring', mods), flat = (id, tier = 0) => E.flatten(base.mods.find(m => m.id === id), tier), junk = []; for (const m of base.mods) if (/^[LS]/.test(m.id) && junk.length < most && junk.filter(x => x.type === m.type).length < room[m.type]) junk.push(flat(m.id));
  const C = Object.assign(E.planContext(base, [], junk, [flat('W', 1), flat('V')], 82, 'rare', 'finish', {leftovers, startPrice: 200, basePrice: 2}), {league: 'challenge'}); return {E, C, base, long, short, room, junk};
}

test('a ring of five and one, four and two, or the other way round: the plan fills it, every step is the rules\' own, and its number is what it costs on full items', () => {
  for (const limits of LIMITS) for (const leftovers of [false, true]) {
    const {E, C, base, long, room, junk} = ring(limits, {leftovers}), what = `${limits.join(' and ')}${leftovers ? ', others may stay' : ''}`; assert.equal(E.simStateError(E.craftStart(C), C.cap), null, what); assert.equal(junk.filter(m => m.type === long).length, room[long]);
    const G = E.solverGraph(C), M = G.M, count = side => Math.max(...G.keys.map((k, i) => { const s = G.stateAt(i); return s === 'dead' ? 0 : E.context.solverCount(M, s, side); })); assert.deepEqual([count('prefix'), count('suffix')], limits, `${what}: full on both sides, and never over`);
    // Random rings under these limits, every step of the search there against the rules.
    const R = prng(77 + SHIFT), kinds = {}; for (let n = 0; n < 60; n++) { const mods = []; for (let k = 0; k < 9; k++) { const m = pick(R, base.mods), on = mods.filter(x => x.type === m.type).length; if (on < room[m.type] && !mods.some(x => x.id === m.id)) mods.push(E.sMod(m, Math.floor(R() * m.tiers.length))); } const st = {rarity: 'rare', mods, corrupted: false, sanctified: false, mirrored: false}; assert.equal(E.simStateError(st, C.cap), null); for (const a of G.menu) if (!['restart', 'rebuy', 'roll', 'alch'].includes(a.kind) && !a.two && stepAgainstRules(assert, E, C, G, st, a)) kinds[a.kind] = (kinds[a.kind] || 0) + 1; }
    assert.ok(kinds.exalt > 20 && kinds.chaos > 40 && kinds.annul > 40, JSON.stringify(kinds));
    const plan = E.solvePlan(C, {simple: false}); assert.equal(plan.ok, true, what); assert.ok(plan.converged && plan.provenCheapest, what); const real = onFullItems(E, C, plan, 40000); assert.deepEqual(real.endless, [], what); assert.ok(Math.abs(real.cost / plan.expected - 1) < 0.02, `${what}: ${plan.expected} by the number, ${real.cost} on full items`);
  }
});

test('the count of what is to come goes by these limits too', () => {
  for (const limits of LIMITS) { const {E, C} = ring(limits, {leftovers: true}), said = E.solverGraph(C, {count: true}).size.items, real = E.solverGraph(C).positions; assert.ok(real > 100 && said / real > 0.7 && said / real < 1.6, `${limits.join(' and ')}: ${said} counted, ${real} there`); }
});

test('the omen on such rings: notes for five others of one side, and a plan that ends and costs what it says', () => {
  let used = 0; for (const limits of LIMITS) for (const seed of [1, 2]) {
    const {E, C, long, room} = ring(limits, {omen: 0.5, seed}), what = `${limits.join(' and ')}, ${seed}`, G = E.solverGraph(C), H = E.context.solverLevelGraph(G); assert.equal(H.limited, false); assert.ok([...H.note.keys()].some(i => H.base[i] >= 0 && H.note[i] > 0 && E.context.solverCount(G.M, G.stateAt(H.base[i]), long) === room[long]), 'a full side has a note');
    const plan = E.solvePlan(C); assert.equal(plan.ok, true, what); assert.ok(leastFound(plan) <= leastFound(E.solvePlan(C, {levels: false})) * (1 + 1e-9), what); if (!plan.tools.includes(OMEN)) continue; used++; assert.deepEqual([...E.context.solverEnds(plan.solution)], [], what); foreseen(assert, E, C, plan, {steps: 150, seed: 5 + seed + SHIFT, what});
    const sim = E.solverSimulate(C, plan.solution, 1500, 11 + seed, {maxMs: 60000}); assert.equal(sim.completed, sim.trials, what); assert.ok(Math.abs(sim.mean - plan.expected) <= 4 * sim.standardError + 0.03 * plan.expected, `${what}: ${plan.expected} by the number, ${sim.mean} played out`);
  }
  assert.ok(used >= 4, `${used} plans with the omen`);
});
