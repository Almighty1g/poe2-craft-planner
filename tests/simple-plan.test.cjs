'use strict';
// The simplest of the plans that cost about the same (craft-solver.js, solverSimpleWork). When the cheapest plan is there, the craft is solved again with the trouble of each step as a price on top.
// 1. On small graphs made by hand, and on random ones of which every plan is listed, it is the plan that it should be.
// 2. On whole crafts: what it costs is true and within the limit, it is never more trouble, the rules allow it, it plays out at what it says, and without it (simple: false) the cheapest plan is as before.
// (What the page says of it: tests/simple-plan-page.test.cjs.)
const test = require('node:test'), assert = require('node:assert/strict'), vm = require('node:vm'), path = require('node:path');
const {createEngine, planItem, prng, pick, SHIFT, LIFE, FIRE, flatOf, engineFor, randomCraft, agreesWithPlan, foreseen, checkListedSteps, awkwardCraft, contextOf, GUARD} = require('./support/solver-kit.cjs'), {plain} = require('./support/page-kit.cjs'), {crafts, load} = require('./bench/crafts.cjs');
const inside = (E, code) => vm.runInContext(code, E.context), near = (a, b, why, within = 1e-9) => assert.ok(Math.abs(a - b) <= within * Math.max(1, Math.abs(b)), `${why || ''}: ${a} against ${b}`), BASE = 'a fresh base', AGAIN = 'another item like the starting one';
const bench = (name, more) => load(path.resolve(__dirname, '..')).one(crafts.find(c => c.name === name), more);

// ---------- 1. small graphs ----------
// places: for each place a list of steps [name, [[place, chance], ...]]; none: the item is finished. prices: by the name of a step. A step "over" is a fresh base. Place 0 is the start.
function graph(E, places, prices) {
  const names = [...new Set(places.flat().map(s => s[0]))], menu = names.map(n => ({kind: n === 'over' ? 'restart' : 'x', ledger: n === 'over' ? {'base:new': 1} : {[`ess:${n}`]: 1}})), n = places.length, done = Uint8Array.from(places, l => l.length ? 0 : 1);
  const flat = flatOf(E, places.map(l => l.map(([name, to]) => [names.indexOf(name), to]))), p = k => prices[k === 'base:new' ? 'over' : k.slice(4)], state = {f: [], jf: {prefix: 0, suffix: 0}};
  const G = new (inside(E, 'SolverGraph'))({C: {p}, M: {}, menu, keys: places, flat, done, through: new Uint8Array(n), gone: null, room: flat.room, start: 0, made: {read: new Map()}}); G.stateAt = () => state;
  return Object.assign(G, E.context.solverRun(E.context.solverSafeWork(flat, done, null, null, false)), {names});
}
// The cheapest plan of a graph and the simple one (or null), each with what it takes at every place, its cost and its trouble.
function both(E, G) {
  const X = E.context, R = E.solverSolve(G, null, {}), of = S => ({S, way: [...S.taken].map((u, i) => G.done[i] || u === 0xffffffff ? '' : G.names[G.flat.entry(u)]), cost: S.expected, ...X.solverTrouble(S, X.solverPassing(S))}), a = of(R), got = X.solverRun(X.solverSimpleWork(R, a, {work: {done: 0, most: Infinity}}));
  return {cheapest: a, simple: got && of(got.S)};
}

test('two ways cost exactly the same and one throws a base away: that one is not taken', () => {
  // The start: a gamble of 10 ex that ends half the time and leaves junk else. Junk: a fresh base for 5 ex, or an orb for 5 ex that makes the item as good as new. V = 10 + (5 + V) / 2 = 25 either way.
  for (const core of [false, true]) {
    const E = createEngine({core}), places = [[['gamble', [[1, 0.5], [2, 0.5]]]], [], [['over', [[0, 1]]], ['fix', [[0, 1]]]]], {cheapest, simple} = both(E, graph(E, places, {gamble: 10, over: 5, fix: 5}));
    near(cheapest.cost, 25); assert.equal(cheapest.way[2], 'over'); near(cheapest.bases, 1); near(cheapest.steps, 3); near(simple.cost, 25); assert.equal(simple.way[2], 'fix'); assert.equal(simple.bases, 0);
    near(cheapest.all, 63, 'two gambles, one base and sixty more for it'); near(simple.all, 3);
    // Through another item, so that the two are not one step in two dresses.
    const other = both(E, graph(E, [places[0], [], [['over', [[0, 1]]], ['fix', [[3, 1]]]], [['gamble', [[1, 0.5], [2, 0.5]]]]], {gamble: 10, over: 5, fix: 5})); assert.deepEqual([other.cheapest.way[2], other.simple.way[2]], ['over', 'fix']); near(other.simple.cost, 25);
  }
});

test('the simple way costs a little more: it is taken as far as the limit allows, and not beyond it', () => {
  const E = createEngine(), {share, rate, base} = inside(E, 'SOLVER_SIMPLE'), places = [[['gamble', [[1, 0.5], [2, 0.5]]]], [], [['over', [[0, 1]]], ['fix', [[0, 1]]]]], at = fix => both(E, graph(E, places, {gamble: 10, over: 5, fix}));
  assert.deepEqual([share, rate, base], [0.05, 0.1, 60]);      // (the numbers below go by these)
  // V = 20 + fix. The cheapest costs 25 and is 63 of trouble, so a unit of it counts for 2.5 / 63 = 0.0397 ex, and a base for 61 of them, 2.42 ex.
  for (const [fix, taken] of [[5.01, true], [5.5, true], [6.2, true], [6.3, false], [7.2, false], [7.4, false], [50, false]]) {
    const {cheapest, simple} = at(fix), dearer = (20 + fix) / 25 - 1; near(cheapest.cost, 25, `${fix}`); assert.equal(!!simple, taken, `${fix}: ${(100 * dearer).toFixed(1)}% dearer`); if (!simple) continue;
    near(simple.cost, 20 + fix); assert.ok(dearer <= share); assert.deepEqual([simple.way[2], simple.bases], ['fix', 0]); near(simple.S.V[2], 20 + fix + fix, 'what is to go on junk, at the real prices');
  }
  // (Up to 7.38 ex the trouble alone would have it, nearly 10% dearer: there the limit speaks.)
  { const saved = inside(E, 'SOLVER_SIMPLE'); saved.share = 0.2; assert.ok(at(7.2).simple); assert.ok(!at(7.4).simple); saved.share = share; }
});

test('where the simplest way is too dear, the one between is found', () => {
  // Junk: a fresh base for 5 ex; an orb for 5.6 ex that saves the item three times in four; one for 7 ex that always does.
  const E = createEngine(), {cheapest, simple} = both(E, graph(E, [[['gamble', [[1, 0.5], [2, 0.5]]]], [], [['over', [[0, 1]]], ['some', [[0, 0.75], [3, 0.25]]], ['fix', [[0, 1]]]], [['over', [[0, 1]]]]], {gamble: 10, over: 5, some: 4.9, fix: 7.2}));
  near(cheapest.cost, 25); assert.equal(cheapest.way[2], 'over'); near(simple.cost, 20 + 4.9 + 1.25); assert.equal(simple.way[2], 'some'); near(simple.bases, 0.25); assert.ok(simple.all < cheapest.all);
});

test('where the limit lies between two plans and there is none between them, one is put together from the two: on some items the step of the one, on the rest that of the other', () => {
  // Two kinds of junk that are alike, each a third as likely as the other two ways together: a fresh base for 5 ex, or an orb for 6 ex. At any price of trouble both get the same step, so the plans are "two bases" and "none", and what lies between costs 2% more.
  // (The orb leads to a clean item, place 4, that is worth as much as a new one: two steps with the very same results would be one step to the solver, the cheaper one.)
  for (const core of [false, true]) {
    const E = createEngine({core}), junk = [['over', [[0, 1]]], ['fix', [[4, 1]]]], roll = [['gamble', [[1, 0.4], [2, 0.36], [3, 0.24]]]], G = graph(E, [roll, [], junk, junk, roll], {gamble: 10, over: 5, fix: 6}), S0 = inside(E, 'SOLVER_SIMPLE'), at = share => { S0.share = share; return both(E, G); };
    const free = at(0.05), {cheapest} = free; near(cheapest.cost, 32.5); near(free.simple.cost, 34, 'both kinds are fixed, 4.6% more'); assert.deepEqual([free.simple.way[2], free.simple.way[3], free.simple.bases], ['fix', 'fix', 0]);
    // At most 4% more: the kind that comes up more often is fixed (0.9 of the 1.5 ex). At most 2%: that would be too much, and the other one is. At most 1%: neither.
    const some = at(0.04).simple, few = at(0.02).simple; assert.deepEqual([some.way[2], some.way[3], few.way[2], few.way[3]], ['fix', 'over', 'over', 'fix']); near(some.cost, 33.4); near(few.cost, 33.1); near(some.bases, 0.6); near(few.bases, 0.9); assert.equal(at(0.01).simple, null);
    // All of them save trouble at the same rate.
    const rate = x => (x.cost - cheapest.cost) / (cheapest.all - x.all); near(rate(some), rate(free.simple)); near(rate(few), rate(free.simple)); near(few.S.V[2], 5 + 33.1); near(few.S.V[3], 6 + 33.1); assert.equal(few.S.certain, true); S0.share = 0.05;
  }
});

test('on random small graphs of which every plan is listed it is the best one: of those within the limit that are the best for some price of trouble, the one with the least, or a mix of that and the next one', t => {
  const R = prng(71 + SHIFT), tally = {graphs: 0, simple: 0, beyond: 0, none: 0, core: 0, mixes: 0, whole: 0, missed: 0}, plainE = createEngine(), coreE = createEngine({core: true});
  while (tally.graphs < 700) {
    const share = pick(R, [0.05, 0.05, 0.02, 0.005]); for (const E of [plainE, coreE]) Object.assign(inside(E, 'SOLVER_SIMPLE'), {tries: 30, share});
    // The start: a gamble or two that seldom end it and leave junk of several kinds. Junk: mostly a fresh base, and orbs for about as much that lead to a clean item, to other junk or, seldom, to the end.
    // (In half of them every kind of junk is there twice, alike in all: then two plans that follow each other differ on two items or more.)
    const pairs = R() < 0.5, n = pairs ? 6 : 5 + Math.floor(R() * 2), names = ['a', 'b', 'c', 'd', 'e', 'over'], cheap = 0.5 + 3 * R(), prices = {a: 3 + 12 * R(), b: 3 + 12 * R(), over: cheap, ...Object.fromEntries(['c', 'd', 'e'].map(k => [k, cheap * (0.6 + 1.6 * R())]))}, mix = (list, end) => { const w = list.map(() => 0.1 + R()), all = w.reduce((x, y) => x + y, 0); return list.map((j, k) => [j, (1 - end) * w[k] / all]).concat(end > 0 ? [[n - 1, end]] : []); };
    const some = i => { const list = Array.from({length: n - 1}, (_, j) => j).filter(j => j !== i && R() < 0.5); return list.length ? list : [i ? 0 : 1]; }, places = Array.from({length: n}, (_, i) => i === n - 1 ? [] : !i ? ['a', 'b'].filter((x, k) => !k || R() < 0.5).map(x => [x, mix(some(0), 0.05 + 0.3 * R())])
      : [...(R() < 0.9 ? [['over', [[0, 1]]]] : []), ...['c', 'd', 'e'].filter(() => R() < 0.6).map(x => [x, mix(some(i), R() < 0.2 ? 0.1 * R() : 0)])]).map((l, i) => l.length || i === n - 1 ? l : [['over', [[0, 1]]]]); if (pairs) { places[2] = places[1]; places[4] = places[3]; }
    // (Two steps that do the very same are one to the solver, the cheaper: an orb that always makes the item as good as new, beside a fresh base. Then there is nothing to mix.)
    const twins = places.some(l => l.filter(([, to]) => to.length === 1 && to[0][0] === 0).length > 1);
    const G = graph(plainE, places, prices); if (!G.safe[0] || G.done[0]) continue; const got = both(plainE, G); if (!got.cheapest.S.certain || !(got.cheapest.cost > 0)) continue; tally.graphs++;
    // Every plan: what it costs from the start, and its trouble, by the equations of its places (plain passes; one that does not end is left out).
    const live = places.map((l, i) => l.length ? i : -1).filter(i => i >= 0), plans = [], choose = (k, taken) => {
      if (k < live.length) { places[live[k]].forEach(s => choose(k + 1, {...taken, [live[k]]: s})); return; }
      const at = [0]; for (const i of at) if (taken[i]) for (const [j] of taken[i][1]) if (!at.includes(j)) at.push(j);      // (the places that the plan comes to: of another one nothing may be known)
      const solve = price => { const V = new Float64Array(n); for (let pass = 0; pass < 20000; pass++) { let far = 0; for (const i of at) if (taken[i]) { const v = price(taken[i][0]) + taken[i][1].reduce((a, [j, p]) => a + p * V[j], 0); far = Math.max(far, Math.abs(v - V[i])); V[i] = v; } if (far < 1e-13) return V[0]; if (V[0] > 1e7) return Infinity; } return Infinity; };
      const cost = solve(name => prices[name]); if (cost < Infinity) plans.push({cost, all: solve(name => name === 'over' ? 61 : 1)}); }; choose(0, {});
    const least = Math.min(...plans.map(p => p.cost)), what = JSON.stringify([places, prices]); near(got.cheapest.cost, least, what, 1e-7);
    const from = got.cheapest.all, h = 0.1 * least / from, best = h => Math.min(...plans.map(p => p.cost + h * p.all)), limit = least * (1 + share), top = plans.filter(p => p.cost + h * p.all <= best(h) + 1e-9), beyond = top.every(p => p.cost > limit);
    // The corners: the plans that are the best for a whole stretch of prices of trouble up to h. (Where two plans meet, others can be as good as both at that one price. Those are not looked for.)
    const meet = [0, h, ...plans.flatMap((p, k) => plans.slice(k + 1).map(q => (q.cost - p.cost) / (p.all - q.all)).filter(x => x > 0 && x < h))].sort((x, y) => x - y), corners = new Map();
    meet.forEach((x, k) => { if (!k || x - meet[k - 1] < 1e-9 * h) return; const mid = (x + meet[k - 1]) / 2, p = plans.reduce((a, b) => b.cost + mid * b.all < a.cost + mid * a.all ? b : a); if (p.cost <= limit * (1 + 1e-12)) corners.set(p.all, p); });
    const want = corners.size ? Math.min(...corners.keys()) : from;
    if (!got.simple) { tally.none++; assert.ok(want >= from - 1e-6, `${what}: none, and there is one with ${want} against ${from}`); }
    else { tally.simple++; if (beyond) tally.beyond++; const s = got.simple; assert.ok(s.cost <= limit * (1 + 1e-9), what); assert.ok(s.cost >= least * (1 - 1e-9) && s.all <= from * (1 + 1e-9), what); assert.ok(s.cost - least <= 0.1 * least * (from - s.all) / from + 1e-7 * least, `${what}: every hundredth more saves a tenth of the trouble`);
      assert.ok(plans.some(p => Math.abs(p.cost - s.cost) <= 1e-7 * p.cost && Math.abs(p.all - s.all) <= 1e-6 * p.all), `${what}: one of the plans`); near(s.S.V[0], s.cost); }
    // The least trouble: that of the best corner within the limit, or of a mix of it and of the next corner. Such a mix lies on the line between the two.
    const all = got.simple ? got.simple.all : from; assert.ok(all <= want * (1 + 1e-6), `${what}: ${all} against ${want}`); const low = corners.get(want) || {cost: least, all: from}, next = meet.map((x, k) => { if (!k || x - meet[k - 1] < 1e-9 * h) return null; const mid = (x + meet[k - 1]) / 2; return plans.reduce((a, b) => b.cost + mid * b.all < a.cost + mid * a.all ? b : a); }).filter(p => p && p.cost > limit * (1 + 1e-12)).sort((a, b) => a.cost - b.cost)[0];
    if (next) { const slope = (next.cost - low.cost) / (low.all - next.all), line = p => Math.abs(p.cost + slope * p.all - low.cost - slope * low.all) <= 1e-7 * least, least_ = Math.min(low.all, ...plans.filter(p => line(p) && p.cost <= limit * (1 - 1e-9)).map(p => p.all)); if (all < want * (1 - 1e-6)) { tally.mixes++; assert.ok(line(got.simple), `${what}: off the line`); assert.ok(all >= least_ * (1 - 1e-6), what); if (all <= least_ * (1 + 1e-6)) tally.whole++; } else if (!twins && least_ < want * (1 - 1e-6) && limit - low.cost > 0.05 * (limit - least)) tally.missed++; } else assert.ok(all >= want * (1 - 1e-6), what);
    // The core comes to the same plan.
    const c = both(coreE, graph(coreE, places, prices)); assert.deepEqual([c.cheapest.way, c.simple && c.simple.way, c.simple && c.simple.cost], [got.cheapest.way, got.simple && got.simple.way, got.simple && got.simple.cost], what); tally.core++;
  }
  t.diagnostic(JSON.stringify(tally)); assert.ok(tally.simple > 100 && tally.none > 100 && tally.beyond > 12 && tally.mixes >= 6 && tally.whole > 0.6 * tally.mixes && tally.missed <= 2, JSON.stringify(tally));
});

test('a plan with levels that would not lead on whatever lies behind a note is not taken: the steps in question are left out, and after a few tries the cheapest plan stays', () => {
  const {E, C} = bench('general-1052'), X = E.context, real = X.solverEnds, off = E.solvePlan(C, {simple: false}), R = off.solution, trouble = X.solverTrouble(R, X.solverPassing(R)), ask = () => X.solverRun(X.solverSimpleWork(R, trouble, {work: {done: 0, most: Infinity}})); assert.ok(R.base && R.converged);
  const free = ask(); assert.ok(free && real(free.S).length === 0 && free.trouble.all < trouble.all); const at = [...free.S.taken].findIndex((u, i) => u !== R.taken[i] && !free.S.done[i] && free.S.flat.count[i] > 1 && X.solverPassing(free.S).chain.ids.includes(i)), left = free.S.taken[at], had = R.room.used; assert.ok(at >= 0);
  try {
    let asked = 0; X.solverEnds = S => { asked++; return S.taken[at] === left ? [at] : []; }; const other = ask(); assert.ok(asked >= 2 && (!other || other.S.taken[at] !== left && other.S.expected <= 1.05 * R.expected), `${asked}`); R.room.back(had);
    asked = 0; X.solverEnds = S => { asked++; return [S.start]; }; assert.equal(ask(), null); assert.ok(asked > 0 && asked <= inside(E, 'SOLVER_ENDS_TRIES'), `${asked}`); assert.equal(R.room.used, had, 'nothing stays in the room');
  } finally { X.solverEnds = real; }
});

// ---------- 2. whole crafts ----------
// A plan without its solution, as plain data.
// (memory.used is what the search and what came after it kept at most: looking for a simpler plan takes a little, too.)
const shown = ({solution, memory, ...rest}) => plain({...rest, room: [memory.most, memory.short]});
// All that a simple plan (on) says of itself against the cheapest one of the same craft (off).
function checkSimple(E, C, on, off, what) {
  const x = on.simple, S = on.solution, R = off.solution, X = E.context, {share, base, fewer, rate} = inside(E, 'SOLVER_SIMPLE'); assert.ok(on.ok && off.ok && !off.simple, what);
  if (!x) { assert.deepEqual(shown(on), shown(off), `${what}: the same plan, word for word`); assert.deepEqual([...S.taken], [...R.taken], what); assert.ok(S.cheapest == null); return false; }
  // The cost: true at the real prices from every item, within the limit, and with nothing in it of the prices of trouble.
  assert.equal(x.cheapest.expected, off.expected, what); assert.ok(on.expected <= (1 + share) * off.expected * (1 + 1e-9) && on.expected >= off.expected * (1 - 1e-6) || off.solution.base, `${what}: ${on.expected} against ${off.expected}`); near(x.more, on.expected / off.expected - 1, what); near(x.expected, on.expected, what);
  near(X.solverEvaluate(S, C.p), S.expected, `${what}: worked out again`, 1e-7); let worst = 0; for (let i = 0; i < S.flat.places; i++) { const u = S.taken[i]; if (u === 0xffffffff || !(S.V[i] < Infinity)) continue; const own = S.cost[S.flat.entry(u)] * S.flat.again(u) + S.flat.mean(u, S.V); worst = Math.max(worst, Math.abs(own - S.V[i]) / Math.max(1, S.V[i])); } assert.ok(worst < 1e-7, `${what}: a cost that does not fit its step by ${worst}`);
  for (const [m, a] of S.menu.entries()) assert.equal(S.cost[m], Object.entries(a.ledger).reduce((sum, [k, q]) => sum + q * C.p(k), 0), what); assert.equal(S.menu, R.menu.length === S.menu.length ? S.menu : null);
  const spent = Object.entries(on.expectedCounts).reduce((sum, [name, n]) => sum + n * (name === BASE ? C.basePrice : name === AGAIN ? C.startPrice : X.unitPrice(name, 'orb')), 0); near(spent, on.expected, `${what}: what it uses adds up to its cost`, 1e-6);
  // The trouble: no more bases, clearly less of the one or the other, and a tenth of it for every hundredth that it costs more.
  const of = S => X.solverTrouble(S, X.solverPassing(S)), a = of(R), b = of(S), up = on.expected / on.calculated, was = off.expected / off.calculated; near(x.bases, up * b.bases, what, 1e-7); near(x.steps, up * b.steps, what, 1e-7); near(x.cheapest.bases, was * a.bases, what, 1e-7); near(x.cheapest.steps, was * a.steps, what, 1e-7);
  assert.ok(b.bases <= a.bases * (1 + 1e-6) + 1e-9, `${what}: bases ${a.bases} -> ${b.bases}`); assert.ok(b.all <= a.all * (1 + 1e-9), what); assert.ok([['bases'], ['steps']].some(([k]) => a[k] - b[k] >= Math.max(1, fewer * a[k])), `${what}: ${JSON.stringify([a, b])}`); near(b.all - b.steps, base * b.bases, what, 0.2);
  assert.ok(S.expected / R.expected - 1 <= rate * (1 - b.all / a.all) + 1e-7, `${what}: ${S.expected / R.expected - 1} more for ${1 - b.all / a.all} less`); near((on.expectedCounts[BASE] || 0) + (on.expectedCounts[AGAIN] || 0), x.bases, what, 1e-7);
  // It is certain, and what is said of "cheapest" is said of the other one.
  assert.ok(S.certain && on.converged === off.converged, what); if (S.base) assert.deepEqual([...X.solverEnds(S)], [], what); const dearer = x.more > 1e-6; assert.equal(on.least, off.least, what); assert.equal(x.cheapest.provenCheapest, off.provenCheapest, what); assert.equal(on.provenCheapest, off.provenCheapest && !dearer, what);
  for (const k of ['cheapestWithinMarks', 'cheapestButForMarks', 'otherwiseCheapest']) { assert.equal(x.cheapest[k], off[k], `${what}: ${k}`); assert.equal(on[k], off[k] && !dearer, `${what}: ${k}`); } assert.ok(on.least == null || on.least <= on.expected * (1 + 1e-6), what);
  assert.equal(on.caveats.some(t => /^Simplest good plan: /.test(t)), dearer, what); assert.ok(!/hassle|trouble/.test(JSON.stringify(shown(on))), what); assert.equal(S.cheapest.expected, R.expected); return true;
}

// Counts how often a plan is put together from two (solverMixWork), and how often one of these is the answer.
function mixes(E, tally) { const X = E.context, real = X.solverMixWork; X.solverMixWork = function* (...a) { tally.asked++; const S = yield* real(...a); if (S) tally.mixes++; return S; }; }

test('on random crafts in three markets: true costs within the limit, never more bases, clearly less trouble, or else the cheapest plan word for word; the rules follow it on real items, and it plays out at what it says', t => {
  const R = prng(5150 + SHIFT), tally = {crafts: 0, simple: 0, bases: 0, steps: 0, longer: 0, tie: 0, played: 0, walked: 0, items: 0, more: 0, asked: 0, mixes: 0};
  while ((tally.simple < 25 || tally.crafts < 70) && tally.crafts < 400) {
    const name = pick(R, ['BUILTIN_LIKE', 'LIVE_LIKE', 'CHEAP_OMENS']), seed = 9000 + tally.crafts + SHIFT, odd = R() < 0.4, E = engineFor(name); tally.crafts++; mixes(E, tally); inside(E, 'SOLVER_SIMPLE').share = pick(R, [0.05, 0.05, 0.01, 0.002]);      // (a small limit now and then, so that it lies between two plans)
    // Plain crafts from a fresh base, and awkward items to finish, with a price for another one or for a fresh base.
    const craft = odd ? awkwardCraft(E, seed) : randomCraft(E, R), C = odd ? contextOf(E, craft) : Object.assign(E.planContext(craft.base, [], [], craft.targets, craft.ilvl, 'normal', 'custom', {basePrice: pick(R, [0, 1, 5, 40]), leftovers: R() < 0.4}), {league: 'challenge'}); if (odd) { C.basePrice = pick(R, [1, 5, 40]); if (craft.rarity !== 'normal' && R() < 0.5) C.startPrice = pick(R, [1, 5, 40]); }
    const what = `${name}, seed ${seed}: ${odd ? JSON.stringify(craft) : `${craft.base.name} ${craft.ilvl} ${craft.targets.map(x => x.tierLabel + ' ' + x.name).join(' + ')}`}, bases ${C.basePrice} and ${C.startPrice}`, opts = {maxStates: 6000}, off = E.solvePlan(C, {...opts, simple: false}); if (!off.ok) { assert.equal(E.solvePlan(C, opts).reason, off.reason); continue; }
    const on = E.solvePlan(C, opts); if (!checkSimple(E, C, on, off, what)) continue; const x = on.simple; tally.simple++; tally.more += x.more; if (x.cheapest.bases - x.bases >= 1) tally.bases++; if (x.cheapest.steps - x.steps >= 1) tally.steps++; if (x.steps - x.cheapest.steps >= 1) tally.longer++; if (x.more <= 1e-6) tally.tie++;
    checkListedSteps(assert, on, what); const seen = foreseen(assert, E, C, on, {steps: 40, seed, what}); tally.walked++; tally.items += seen.items;
    if (on.expected < 3000 && tally.played < 12) { const sim = E.solverSimulate(C, on.solution, 250, seed, {maxActions: 400000, ...GUARD}); assert.equal(sim.completed, sim.trials, `${what}: ${JSON.stringify(sim.reasons)}`); assert.ok(agreesWithPlan(E, on, sim).ok, `${what}: ${on.expected} by the plan, ${sim.mean} ± ${sim.standardError} played out`);
      // (And the bases that the tries threw away are those that the plan says it does.)
      const bases = (sim.counts['base:new'] || 0) + (sim.counts['base:start'] || 0); assert.ok(Math.abs(bases - x.bases) <= 5 * Math.sqrt((x.bases * x.bases + x.bases) / sim.completed) + 0.03 * x.bases + 0.05, `${what}: ${x.bases} bases by the plan, ${bases} played out`); tally.played++; }
  }
  t.diagnostic(JSON.stringify(tally)); assert.ok(tally.simple >= 25 && tally.bases >= 10 && tally.steps >= 10 && tally.played >= 6 && tally.items > 400, JSON.stringify(tally));
});

test('crafts that are measured, plans with levels among them: the same, and the solver core comes to the very same plan', () => {
  // (general-1012: no levels, a fifth fewer bases for 0.2%. 1015, 1052: with Omen of Whittling. 1026, 1042: the cheapest plan is proven. 1030: fewer bases and more steps. 1009, 1053: the cheapest stays.)
  let levels = 0, simple = 0; for (const name of ['general-1012', 'general-1015', 'general-1052', 'general-1026', 'general-1042', 'general-1030', 'general-1009', 'general-1053']) {
    const {E, C} = bench(name), on = E.solvePlan(C), {E: F, C: D} = bench(name), off = F.solvePlan(D, {simple: false}); if (checkSimple(E, C, on, off, name)) simple++; if (on.simple && on.solution.base) { levels++; assert.ok(on.weighed && on.weighed.tries > 10, 'weighed on full items'); }
    process.env.POE2_SOLVER_CORE = process.env.POE2_SOLVER_CORE || ''; const was = process.env.POE2_SOLVER_CORE; try { process.env.POE2_SOLVER_CORE = was === '1' ? '0' : '1'; const twin = bench(name), same = twin.E.solvePlan(twin.C); assert.equal(inside(twin.E, 'solverCore') != null, was !== '1'); assert.deepEqual(shown(same), shown(on), `${name}: JavaScript and the core`); assert.deepEqual([...same.solution.taken], [...on.solution.taken], name); assert.deepEqual([...same.solution.V], [...on.solution.V], name); } finally { process.env.POE2_SOLVER_CORE = was; }
  }
  assert.ok(simple >= 6 && levels >= 2, `${simple} simple plans, ${levels} with levels`);
});

test('with a limit that lies between two plans, on crafts that are measured, with levels and without: the mix of the two is a plan like any other, and the same in JavaScript and the core', t => {
  // (Each limit is a little below what the simple plan of that craft costs more at 5%.)
  const tally = {asked: 0, mixes: 0}, seen = {plans: 0, levels: 0, used: 0}; for (const [name, share] of [['general-1015', 0.0067], ['general-1026', 0.0293], ['general-1107', 0.0041], ['general-1138', 0.0111], ['general-1138', 0.0047], ['general-1164', 0.0124]]) {
    const plans = [false, true].map(core => { const was = process.env.POE2_SOLVER_CORE; process.env.POE2_SOLVER_CORE = core ? '1' : '0'; try { const {E, C} = bench(name); inside(E, 'SOLVER_SIMPLE').share = share; if (core) mixes(E, tally); const on = E.solvePlan(C), off = E.solvePlan(C, {simple: false}); return {E, C, on, off}; } finally { if (was == null) delete process.env.POE2_SOLVER_CORE; else process.env.POE2_SOLVER_CORE = was; } });
    const [a, b] = plans; if (checkSimple(b.E, b.C, b.on, b.off, name)) { seen.plans++; if (b.on.solution.base) seen.levels++; const x = b.on.simple; if (x.more > 0.5 * share) seen.used++; foreseen(assert, b.E, b.C, b.on, {steps: 40, seed: 5, what: name}); } assert.deepEqual(shown(a.on), shown(b.on), name); assert.deepEqual([...a.on.solution.taken], [...b.on.solution.taken], name); assert.deepEqual([...a.on.solution.V], [...b.on.solution.V], name);
  }
  t.diagnostic(JSON.stringify({...tally, ...seen})); assert.ok(seen.plans >= 5 && seen.levels >= 2 && seen.used >= 5 && tally.mixes >= 5, JSON.stringify({...tally, ...seen}));
});

// ---------- 3. ended early, or short of room, of work or of time ----------
// The steps of a plan without what is said of fixing the items that it gives up.
const bare = plan => shown({...plan, steps: plan.steps.map(({over, ...s}) => s)});
// A whole search, driven look by look. at: the look (counted from the first) from which on it is told to stop. Returns {plan, words: what every look was about, after: how many looks came after the first stop}.
function drive({E, C}, opts, at = Infinity) {
  const stop = inside(E, 'SOLVER_STOP'), work = E.context.solvePlanWork(C, opts || {}), words = []; let x = work.next(), after = 0; while (!x.done) { words.push(x.value ? x.value.what : ''); if (words.length > at) { after++; x = work.throw(stop); } else x = work.next(); } return {plan: x.value, words, after};
}

test('stopped while it looks for a simpler plan: the cheapest one is the answer, and it says that it was stopped; stopped after that, the plan is whole', () => {
  // (The last one with a limit at which the plan is put together from two.)
  for (const [name, levels, share] of [['general-1012', false], ['general-1026', false], ['general-1015', true], ['general-1107', false, 0.004]]) {
    const craft = () => { const kit = bench(name); if (share) inside(kit.E, 'SOLVER_SIMPLE').share = share; return kit; }, {plan: on, words} = drive(craft()), off = drive(craft(), {simple: false}).plan, first = words.indexOf('simple'), last = words.lastIndexOf('simple'), over = words.indexOf('over'); assert.ok(on.simple && first > 0 && over === last + 1 && !!on.solution.base === levels, `${name}: ${first}, ${last}, ${over}`);
    for (const at of new Set([first, first + 1, Math.floor((first + last) / 2), last])) {
      const {plan, after} = drive(craft(), {}, at); assert.ok(after <= 4, `${name}: ${after} looks after the stop`); assert.equal(plan.simple, undefined, `${name}: stopped at ${at}`); assert.deepEqual([plan.ok, plan.stopped, plan.converged, plan.expected, plan.calculated], [true, true, false, off.expected, off.calculated], `${name}, ${at}`); assert.deepEqual([...plan.solution.taken], [...off.solution.taken]);
      // (Nothing else is another: what the search had proven by then stays proven. What fixing an item would cost was not worked out.)
      const {stopped, ...rest} = bare(plan); assert.deepEqual({...rest, converged: true}, bare(off), `${name}, ${at}`); for (const s of plan.steps) if (s.over) assert.equal('more' in s.over, false);
    }
    // In what comes after it: the plan is the finished one, simple as it is.
    for (const at of new Set([over, words.length - 1])) { const {plan} = drive(craft(), {}, at); assert.deepEqual(bare(plan), bare(on), `${name}, ${at}`); assert.equal(plan.stopped, undefined); for (const s of plan.steps) if (s.over) assert.deepEqual([s.over.more, s.over.simple], [undefined, true]); }
  }
});

test('short of memory: the cheapest plan stays, and nothing says that the search was short of it', () => {
  let without = 0, simple = 0, unknown = 0; for (const name of ['general-1042', 'general-1052', 'general-1035']) {
    const one = opts => { const {E, C} = bench(name); return E.solvePlan(C, opts); }, off = one({simple: false}), on = one(), low = off.memory.used, high = on.memory.used; assert.ok(on.simple && high > low, `${name}: ${low} and ${high}`);
    for (const part of [0, 0.2, 0.5, 0.9, 1]) { const maxBytes = Math.ceil(low + part * (high - low)), plan = one({maxBytes}), was = one({maxBytes, simple: false}); assert.ok(plan.memory.used <= maxBytes, `${name}: ${plan.memory.used} of ${maxBytes}`);
      if (plan.simple) { simple++; assert.equal(plan.expected, on.expected); assert.equal(plan.memory.short, was.memory.short); } else { without++; assert.deepEqual(bare(plan), bare(was), `${name} with ${maxBytes} bytes`); } if (plan.steps.some(s => s.over && !('more' in s.over))) unknown++; }
  }
  assert.ok(without >= 3 && simple >= 3, `${without} times the cheapest, ${simple} times the simple plan, ${unknown} times without the cost of fixing`);
});

test('the work of the search used up, or its time: the cheapest plan stays, and is not said to have been short of it', () => {
  // (The least work that the search itself does with, and the plan that it gives then. What is left of it is all that there is for a simpler one.)
  for (const name of ['general-1012', 'general-1035']) {
    const one = opts => { const {E, C} = bench(name); return E.solvePlan(C, opts); }, off = one({simple: false}); let low = 1e5, high = 1e9; while (high / low > 1.02) { const mid = Math.sqrt(low * high), p = one({simple: false, maxWork: mid}); if (p.ok && !p.spent) high = mid; else low = mid; }
    const plan = one({maxWork: high}); assert.deepEqual([plan.simple, plan.spent, plan.converged], [undefined, undefined, true]); assert.deepEqual(bare(plan), bare(off)); const more = one({maxWork: 4 * high}); assert.ok(more.simple && !more.spent, name); assert.deepEqual(bare(more), bare(one()));
    // Somewhere in between, with a limit at which it is solved several times: whatever there was work for is a plan within the limit, or the cheapest one.
    if (name === 'general-1012') { const seen = new Set(); for (const part of [0.9, 1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.8, 3]) { const kit = bench('general-1107'); inside(kit.E, 'SOLVER_SIMPLE').share = 0.004; const opts = {maxWork: part * 1.13e7}, a = kit.E.solvePlan(kit.C, opts), b = kit.E.solvePlan(kit.C, {...opts, simple: false}); if (!a.ok) continue; assert.deepEqual([a.spent, a.converged], [b.spent, b.converged]); if (b.spent) assert.equal(a.simple, undefined); else { checkSimple(kit.E, kit.C, a, b, `${part}`); seen.add(a.expected); } } assert.ok(seen.size >= 3, [...seen].join()); }
    // Of a search that used its work up itself there is no simpler plan: what it has is not the cheapest.
    const cut = one({maxWork: 0.9 * low}); assert.ok(!cut.ok || cut.spent && !cut.simple);
  }
  // A clock on which the search is as quick as can be, and whatever comes after it takes for ever.
  const {E, C} = bench('general-1012'), X = E.context, real = X.solverSimpleWork; let t = 0, late = 0; X.solverSimpleWork = function* (...a) { late++; return yield* real(...a); }; const plan = E.solvePlan(C, {maxMs: 1000, now: () => late ? t += 1e6 : t}), {E: F, C: D} = bench('general-1012'), off = F.solvePlan(D, {maxMs: 1000, now: () => 0, simple: false});
  assert.equal(late, 1); assert.deepEqual([plan.simple, plan.stopped, plan.converged, plan.expected], [undefined, undefined, true, off.expected]); assert.deepEqual(bare(plan), bare(off));
});

// ---------- 4. what else goes by the plan ----------
test('what fixing an item would cost: below a new one where the plan goes for less work, and never for the cheapest plan', () => {
  // Junk: a fresh base for 5 ex, or an orb for 0.1 ex that works one time in forty, 4 ex and 40 steps on average. With 1 ex for every step the fresh base is the better way.
  const E = createEngine(), X = E.context, places = [[['gamble', [[1, 0.5], [2, 0.5]]]], [], [['over', [[0, 1]]], ['fix', [[0, 1 / 40], [2, 39 / 40]]]]], G = graph(E, places, {gamble: 10, over: 5, fix: 0.1}), R = E.solverSolve(G, null, {}), S = X.solverRun(X.solverSolveWork(R, null, {from: R, trouble: () => 1})), way = S => G.names[G.flat.entry(S.taken[2])], fix = S => X.solverRun(X.solverGoOnWork(S, {}));
  assert.deepEqual([way(R), way(S)], ['fix', 'over']); near(S.expected, 25); assert.equal(fix(R), null, 'this plan never starts over'); S.simple = true; const list = fix(S); near(list[2], -1, 'four for the orbs, against five', 1e-6); assert.ok(list[0] !== list[0] && list[1] !== list[1], 'nothing of the items that it does not give up');
  // (Of a plan that is the cheapest, a number below zero can only be rounding.)
  S.simple = false; assert.equal(fix(S)[2], 0); S.goOn = list; assert.deepEqual(plain(X.solverOver(Object.assign(S, {M: {leftovers: true}, simple: true}), 2)), {more: list[2], extras: true, simple: true}); assert.deepEqual(plain(X.solverOver(Object.assign(S, {goOn: null, M: {}, simple: false}), 2)), {});
  // Nothing is sure to fix it: the orb can also ruin the item for good, or there is only the fresh base.
  for (const junk of [[['over', [[0, 1]]], ['fix', [[0, 0.5], [3, 0.5]]]], [['over', [[0, 1]]]]]) { const H = graph(E, [places[0], [], junk, [['over', [[0, 1]]]]], {gamble: 10, over: 5, fix: 4}), T = E.solverSolve(H, null, {}); assert.equal(H.names[H.flat.entry(T.taken[2])], 'over'); assert.equal(fix(T)[2], Infinity); T.goOn = fix(T); T.M = {}; assert.deepEqual(plain(X.solverOver(T, 2)), {more: null}); }
});

test('the better limit in the background, which prices decide, and planItem: all of it knows a simple plan', () => {
  // The limit is one for every plan, so it is that of the cheapest plan. A simple plan that costs more is never proven the cheapest, however good the limit is; the cheapest one can be, and the page then says so.
  let proofs = 0; for (const name of ['general-1012', 'general-1035', 'general-1056']) {
    const {E, C} = bench(name, {proof: true}), X = E.context, V = X.V, on = E.solvePlan(C, {proof: true}), {E: F, C: D} = bench(name), off = F.solvePlan(D, {proof: true, simple: false}); assert.ok(on.simple && on.simple.more > 1e-6, name); assert.equal(!!on.proof, !!off.proof, name); if (!on.proof) continue; proofs++;
    const a = X.solverProve(on, on.proof), b = F.context.solverProve(off, off.proof); assert.equal(a.least, b.least, name); assert.ok(a.least <= off.expected * (1 + 1e-9) && a.least < on.expected, name); const told = X.solverRun(X.planProveWork(on, on.proof, {cost: null})); assert.equal(told.proven, false, name); assert.equal(told.least, a.least);
  }
  assert.ok(proofs > 0, `${proofs} with a limit to better`);
  // Which prices decide is asked of the cheapest plan.
  { const {E, C} = bench('general-1035'), on = E.solvePlan(C), off = E.solvePlan(C, {simple: false}); assert.ok(on.simple && !off.simple); const list = E.solverSensitivity(on.solution, {maxMs: 0}); assert.ok(list.length > 0); assert.deepEqual(plain([...list]), plain([...E.solverSensitivity(off.solution, {maxMs: 0})])); }
  // Through the Node API: the option, and the answer that says what the plan is. The ring of the acceptance example, with a base for 40 ex.
  const ring = Object.entries(createEngine().BASES).find(([, b]) => b.name === 'Ring'), id = n => ring[1].mods.find(m => m.name === n && !m.des).id, ask = solver => planItem(engineFor('LIVE_LIKE'), {baseId: ring[0], targets: [{id: id(LIFE), tier: 2}, {id: id(FIRE), tier: 2}], basePrice: 40, seed: 7, search: {screenN: 8, finalN: 20, screenMs: 0, finalMs: 0, minTrials: 5}, solver: {trials: 400, simMs: 0, maxMs: 0, ...solver}}).solver;
  const some = ask({}), least = ask({simple: false}), x = some.simple; assert.ok(some.ok && least.ok && x && !('simple' in least && least.simple)); near(x.cheapest.expected, least.expectedExalted); near(x.expected, some.expectedExalted); assert.ok(x.more > 0 && x.more <= 0.05 && x.bases < x.cheapest.bases, JSON.stringify(x)); assert.deepEqual([some.provenCheapest, some.least], [false, least.least]);
  assert.equal(some.simulated.agrees, true); assert.ok(some.caveats.some(t => /^Simplest good plan: /.test(t)) && !least.caveats.some(t => /^Simplest good plan: /.test(t)));
});

test('a search with a bone that used up its work, and one without a bone after it: the two are held against each other by the cheapest plan of each', () => {
  // (Made up: the craft without a bone has a simple plan for 104 that costs more than its cheapest one, 100. Which of the two crafts is the cheaper one must not hang on that. A search that used up its work has no simple plan.)
  const {E, C} = bench('general-1012', {desChance: 0.0005}), X = E.context, real = X.solverPlanWork, of = cost => { let asked = 0; X.solverPlanWork = function* (c, opts) { asked++; yield {what: 'solve'}; return opts.boneDropped ? {ok: true, expected: 104, simple: {cheapest: {expected: 100}}, name: 'without'} : {ok: true, spent: true, expected: cost, solution: {slim: true, flat: {steps: 0}}, name: 'with'}; }; try { const plan = E.solvePlan(C, {}); return [plan.name, asked]; } finally { X.solverPlanWork = real; } };
  assert.ok(C.desChance > 0); assert.deepEqual([of(102), of(105), of(98)], [['without', 2], ['without', 2], ['with', 2]]);
});
