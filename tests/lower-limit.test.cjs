'use strict';
// The lower limit that knows the levels (solverLimitWork; the argument is in docs/review/remaining-mechanics.md, section 21), held against the cheapest craft there is: every item of small
// made-up rings with all its levels, every step that the rule functions allow, and the least cost from the equations. The averages of the planner are exact on these rings (exact-rings.cjs).
const test = require('node:test');
const assert = require('node:assert/strict');
const {createEngine} = require('../engine.cjs');
const {prng} = require('./support/random-crafts.cjs');
const {setPrices} = require('./support/fixed-prices.cjs');
const {madeUpBase} = require('./support/solver-kit.cjs');
const {exactCraft, solveExact, costOfPlan} = require('./support/exact-craft.cjs');
const {exactRing, lastRing, mixedRing} = require('./support/exact-rings.cjs');

const SHIFT = Number(process.env.POE2_CHECK_SEED || 0) * 1000003;
const SORTS = [{}, {tiers: 1}, {start: 1, tiers: 1}, {essences: 1, tiers: 1}, {fracture: 1, small: 1}, {fracture: 1, start: 1, tiers: 1}, {block: 1, tiers: 1}, {desecrate: 1, small: 1}, {essences: 1, tiers: 1, start: 1, block: 1, fracture: 1}];
const searched = (E, C) => { const G = E.solverGraph(E.context.solverContext(C, {}), {}); if (!G.whittles || !G.whittles.length) return null; const R = E.solverSolve(G, null, {}); return R.certain ? {G, R} : null; };

// Any costs at all on the real items: the least of those that read like a place are its cost. No step of the limit's graph may then be dearer than the same step by the rules on a real item. That is what
// the argument needs of every step by itself, so a way that is missing shows at once. Returns how many steps were looked at, and those that are dearer.
function anyCosts(G, H, T, R) {
  const f = H.flat, N = f.places, at = T.items.map(st => H.placeOf(st)), bad = []; let steps = 0; assert.ok(at.every(i => i >= 0), 'every real item has a place');
  for (const big of [1, 10, 1000]) {
    const V = T.items.map((st, i) => T.done[i] ? 0 : st.pending ? null : R() < 0.2 ? R() : big * R()), cost = i => { if (V[i] == null) { const s = T.steps[i][0]; V[i] = s ? s.to.reduce((sum, j, k) => sum + s.p[k] * cost(j), 0) : Infinity; } return V[i]; }; T.items.forEach((_, i) => cost(i));
    const low = new Float64Array(N).fill(Infinity), known = new Uint8Array(N), mean = u => { let sum = 0; f.each(u, (j, p) => { if (p > 0) sum += p * low[j]; }); return sum; }; at.forEach((i, k) => { low[i] = Math.min(low[i], V[k]); });
    const pass = i => { if (known[i]) return; known[i] = 1; if (H.base[i] >= 0 && !G.through[H.base[i]]) return; let v = Infinity; for (let u = f.from[i], end = u + f.count[i]; u < end; u++) { f.each(u, j => pass(j)); v = Math.min(v, mean(u)); } low[i] = v; }; for (let i = 0; i < N; i++) pass(i);
    T.items.forEach((st, k) => { if (T.done[k] || st.pending) return; const i = at[k], by = new Map(); for (let u = f.from[i], end = u + f.count[i]; u < end; u++) { const key = JSON.stringify(H.menu[f.entry(u)]), v = mean(u) / f.again(u) + (1 - 1 / f.again(u)) * low[i]; by.set(key, Math.min(v, by.has(key) ? by.get(key) : Infinity)); }
      for (const s of T.steps[k]) { steps++; const real = s.to.reduce((sum, j, q) => sum + s.p[q] * V[j], 0) * (1 - s.stay) + s.stay * V[k], mine = by.get(JSON.stringify(T.menu[s.m])); if (mine == null ? real < low[i] * (1 - 1e-9) : mine > real * (1 + 1e-9) + 1e-12) bad.push(`${JSON.stringify(s.a)} on ${st.mods.map(m => m.id + '.' + m.ti).join(' ')}: ${mine} against ${real}`); } });
  }
  return {steps, bad};
}

test('the limit is never above the cheapest craft for a player who sees every level, and never below the one without levels; no step of its graph is dearer than on a real item', t => {
  const R = prng(2121 + SHIFT), tally = {rings: 0, steps: 0, better: 0, now: 0, limit: 0}; let k = 0;
  while (tally.rings < 22) {
    const x = k % 5 === 4 ? lastRing(R) : exactRing(R, SORTS[k % SORTS.length]); k++; if (!x) continue; const {E, C, alike, what} = x, S = searched(E, C); if (!S) continue; const {G, R: P} = S, L = E.context.solverLimit(G, P, {keep: true}), today = E.context.solverWhittleBound(G, P, {}).least; if (L.least == null) { assert.equal(L.why, 'step', what); continue; }
    const T = exactCraft(E, C, {alike, most: 1200}); if (T.tooLarge) continue; solveExact(E, T); tally.rings++;
    assert.ok(L.least <= T.cost * (1 + 1e-8), `${what}: limit ${L.least}, the cheapest craft ${T.cost}`); assert.ok(L.least >= today * (1 - 1e-8), `${what}: ${L.least}, without levels ${today}`); if (L.least > today * 1.001) tally.better++; tally.now += today / T.cost; tally.limit += L.least / T.cost;
    // With fewer lines it is lower, and a limit all the same.
    const few = E.context.solverLimit(G, P, {lines: 1}); assert.ok(few.least <= T.cost * (1 + 1e-8), what);
    const any = anyCosts(G, L.H, T, R); tally.steps += any.steps; assert.deepEqual(any.bad.slice(0, 2), [], what);
  }
  t.diagnostic(`${tally.rings} rings, ${tally.steps} steps with any costs; the limit is ${(100 * tally.limit / tally.rings).toFixed(1)} % of the cheapest craft on average, the one without levels ${(100 * tally.now / tally.rings).toFixed(1)} %; better on ${tally.better}`); assert.ok(tally.better >= 1, JSON.stringify(tally));
});

test('the check finds a limit that is wrong: with wanted modifiers held to be higher than they are, the omen would not be seen to take them', () => {
  const R = prng(77), found = {steps: 0, rings: 0}; for (let k = 0; k < 60 && !(found.steps && found.rings >= 8); k++) {
    const x = exactRing(R, {tiers: 1, small: 1}); if (!x) continue; const {E, C, alike} = x, S = searched(E, C); if (!S) continue; E.context.solverLimitLevels = () => [98, 98]; const L = E.context.solverLimit(S.G, S.R, {keep: true}); if (!L.H) continue; const T = exactCraft(E, C, {alike, most: 1500}); if (T.tooLarge) continue; found.rings++;
    if (anyCosts(S.G, L.H, T, R).bad.length) found.steps++;
  }
  assert.ok(found.steps > 0, JSON.stringify(found));
});

test('with marks as steps the limit holds in every reading of the Reforge: the marked modifier comes back, or it, its tier, or its whole group does not', t => {
  const R = prng(1000914 + SHIFT), tally = {rings: 0, checks: 0, wanted: 0, two: 0, omen: 0}; let k = 0;
  while (tally.rings < 24) {
    const x = exactRing(R, {marks: 1, tiny: 1, tiers: k % 2, block: k % 5 === 1, fracture: k % 5 === 2, start: k % 5 === 0}); k++; if (!x || x.C.itemLvl <= 35) continue; const {E, C, what} = x, S = searched(E, C); if (!S || !S.G.menu.some(a => a.kind === 'mark')) continue; assert.equal(E.context.solverMarksBounded(C, {}), true);
    const B = E.context.solverWhittleBound(S.G, S.R, {marks: true}), L = E.context.solverLimit(S.G, S.R, {marks: true}); if (!B || L.least == null) continue; let some = false;
    for (const gone of [null, 'mod', 'tier', 'group']) {
      const T = exactCraft(E, C, {most: 1500, markAny: true, gone}); if (T.tooLarge) continue; solveExact(E, T); some = true; tally.checks++; for (const [name, v] of [['without levels', B.least], ['with levels', L.least]]) assert.ok(v <= T.cost * (1 + 1e-8), `${what}: limit ${name} ${v}, ${gone || 'all'} ${T.cost}`);
      // What the cheapest craft does: a mark on a wanted modifier, a second mark on an item, the omen.
      const seen = new Set([T.start]), queue = [T.start], does = {}; while (queue.length) { const i = queue.pop(); if (T.done[i]) continue; const s = T.taken(i), st = T.items[i]; if (s.a.kind === 'mark') { const m = st.mods.find(m => m.id === s.a.modId); assert.ok(!st.mods.some(m => m.fractured && !m.mark), 'no mark beside a fractured modifier'); if (T.M.T.some(t => E.simSatisfies(m, t.flat))) does.wanted = 1; if (st.mods.some(m => m.mark)) does.two = 1; } if (s.a.removal === 'whittle') does.omen = 1; for (const j of s.to) if (!seen.has(j)) { seen.add(j); queue.push(j); } } for (const d in does) tally[d]++;
    }
    if (some) tally.rings++;
  }
  t.diagnostic(JSON.stringify(tally)); assert.ok(tally.checks > 60, JSON.stringify(tally));
  // A ring where the mark goes on the wanted modifier, with the omen in reach as well: cheaper than any plan of the search, and not below the limit in any reading.
  const E = createEngine(), base = madeUpBase('Ring', [['p0', 'prefix', [[14, 100]]], ['p1', 'prefix', [[14, 100]]], ['s0', 'suffix', [[24, 250]]], ['s1', 'suffix', [[24, 250]]], ['W0', 'suffix', [[33, 100], [23, 40], [16, 40]]]]);
  setPrices(E, {'Exalted Orb': 1, 'Omen of Whittling': 1, 'Orb of Annulment': 1, 'Chaos Orb': 4, 'Greater Exalted Orb': 2, 'Orb of Transmutation': 0.1, 'Orb of Augmentation': 0.1, 'Regal Orb': 0.4, 'Orb of Alchemy': 0.6, 'Vermilion Gold': 3, 'Auric Gold': 1}, {});
  const C = Object.assign(E.planContext(base, [], [], [E.flatten(base.mods[4], 0)], 60, 'normal', 'custom', {leftovers: false, basePrice: 3}), {league: 'challenge'}), {G, R: P} = searched(E, C), bound = E.context.solverWhittleBound(G, P, {marks: true}).least, limit = E.context.solverLimit(G, P, {marks: true}).least, costs = [null, 'mod', 'tier', 'group'].map(gone => { const T = exactCraft(E, C, {most: 9000, markAny: true, gone}); return solveExact(E, T).cost; });
  const today = E.context.solverWhittleBound(G, P, {}).least; assert.ok(costs[0] < 0.99 * today, `${costs[0]}: below the limit without such marks, ${today}`); for (const cost of costs) assert.ok(bound <= cost * (1 + 1e-8) && limit <= cost * (1 + 1e-8), `${bound} and ${limit} against ${costs}`);
  // The rules refuse a mark beside a fractured modifier, and the limit's graph has none there.
  const M = G.M, s = E.context.solverFresh(M); s.r = 'rare'; s.t[0] = 1; assert.equal(E.context.solverMarkable(M, s).length, 1); s.f[0] = 1; assert.equal(E.context.solverMarkable(M, s).length, 0); s.f[0] = 0; s.jf.prefix = 1; assert.equal(E.context.solverMarkable(M, s).length, 0);
});

test('the same where no two unwanted modifiers are alike; and without the choices for the readings the limit would be wrong on such rings', t => {
  const R = prng(7919 + SHIFT), tally = {rings: 0, checks: 0, differ: 0, wrong: 0}; while (tally.rings < 14) {
    const x = mixedRing(R); if (!x) continue; const {E, C, what} = x, S = searched(E, C), X = E.context; if (!S || !S.G.menu.some(a => a.kind === 'mark')) continue; const bounds = () => [X.solverWhittleBound(S.G, S.R, {marks: true}), X.solverLimit(S.G, S.R, {marks: true})].map(b => b && b.least), [bound, limit] = bounds(); if (bound == null || limit == null) continue;
    const costs = [null, 'mod', 'tier', 'group'].map(gone => { const T = exactCraft(E, C, {most: 1500, markAny: true, gone}); return T.tooLarge ? null : solveExact(E, T).cost; }).filter(c => c != null); if (costs.length < 4) continue; tally.rings++;
    for (const cost of costs) { tally.checks++; assert.ok(bound <= cost * (1 + 1e-8) && limit <= cost * (1 + 1e-8), `${what}: ${bound} and ${limit}, the cheapest crafts ${costs}`); } if (Math.max(...costs) > Math.min(...costs) * (1 + 1e-6)) tally.differ++;
    X.solverReforges = () => []; if (Math.max(...bounds()) > Math.min(...costs) * (1 + 1e-6)) tally.wrong++;
  }
  t.diagnostic(JSON.stringify(tally)); assert.ok(tally.differ >= 3 && tally.wrong >= 3, JSON.stringify(tally));
});

test('what a plan costs by the averages of the limit: as by the equations on every item', t => {
  const R = prng(515 + SHIFT); let rings = 0, most = 0; for (let k = 0; rings < 6; k++) {
    const x = exactRing(R, SORTS[k % SORTS.length]); if (!x) continue; const {E, C, alike, what} = x, plan = E.solvePlan(C, {weigh: false}); if (!plan.ok || !plan.solution.base) continue; const T = exactCraft(E, C, {alike, most: 2500}); if (T.tooLarge) continue; solveExact(E, T); const real = costOfPlan(E, T, plan); if (real.stuck) continue; rings++;
    const got = E.context.solverRun(E.context.solverSameWork(plan.solution, {steps: plan.length, seed: k})); assert.ok(got && real.cost >= T.cost * (1 - 1e-9), what); const off = plan.expected * (1 + got.off) / real.cost - 1; most = Math.max(most, Math.abs(off)); assert.ok(Math.abs(off) < 5 * Math.max(0.001, got.margin), `${what}: ${off} +- ${got.margin}`);
  }
  t.diagnostic(`${rings} plans, at most ${(100 * most).toFixed(2)} % off`);
});
