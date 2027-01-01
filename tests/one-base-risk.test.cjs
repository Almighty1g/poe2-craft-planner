'use strict';
// A riskier plan for the one item there is (craft-solver.js, solverRiskWork and solverRiskPlanWork): it may ruin the item, costs less, and says how likely that is.
// 1. On small graphs made by hand, and on random ones of which every plan is listed: it is the best plan there is at the worth of the item, it gives an item up only where nothing is sure to finish it, and its chance and its cost are those that the
//    tries of a craft have, worked out apart from the solver: N / (1 + N) and (E - N L) / (1 + N).
// 2. On whole crafts: the sure plan stays as it is, and the riskier one is followed through the rules and played out on full items at the cost and the chance that it says. The solver core gives the same to the last bit.
// (What the page and Practice do with it: tests/one-base-page.test.cjs.)
const test = require('node:test'), assert = require('node:assert/strict'), vm = require('node:vm'), path = require('node:path');
const {createEngine, prng, pick, SHIFT, LIFE, FIRE, flatOf, engineFor, foreseen, checkListedSteps, GUARD} = require('./support/solver-kit.cjs'), {plain, baseNamed, modNamed, craft} = require('./support/page-kit.cjs'), {crafts, load} = require('./bench/crafts.cjs');
const inside = (E, code) => vm.runInContext(code, E.context), near = (a, b, why, within = 1e-9) => assert.ok(Math.abs(a - b) <= within * Math.max(1, Math.abs(b)), `${why || ''}: ${a} against ${b}`), NONE = 0xffffffff;
const bench = (name, more) => load(path.resolve(__dirname, '..')).one(crafts.find(c => c.name === name), {oneBase: true, ...more});

// ---------- 1. small graphs ----------
// places: for each place a list of steps [name, [[place, chance], ...]]; "end": the item is finished; an empty list: nothing can be done with it any more. prices: by the name of a step. Place 0 is the start.
function graph(E, places, prices) {
  const lists = places.map(l => l === 'end' ? [] : l), names = [...new Set(lists.flat().map(s => s[0]))], menu = names.map(n => ({kind: 'x', ledger: {[`ess:${n}`]: 1}})), n = places.length, done = Uint8Array.from(places, l => l === 'end' ? 1 : 0);
  const flat = flatOf(E, lists.map(l => l.map(([name, to]) => [names.indexOf(name), to]))), p = k => prices[k.slice(4)], state = {f: [], jf: {prefix: 0, suffix: 0}};
  const G = new (inside(E, 'SolverGraph'))({C: {p}, M: {}, menu, keys: places, flat, done, through: new Uint8Array(n), gone: null, room: flat.room, start: 0, made: {read: new Map()}}); G.stateAt = () => state;
  return Object.assign(G, E.context.solverRun(E.context.solverSafeWork(flat, done, null, null, false)), {names});
}
// The sure plan (its cost, or null) and the riskier one for an item worth L: {way: what it does at every place, "give up" where it does, chance, spend, all, worth, S} or null.
function both(E, G, L) {
  const R = E.solverSolve(G, null, {}), S = E.context.solverRisk(R, L), way = S && [...S.taken].map((u, i) => S.lost[i] ? 'give up' : u === NONE ? '' : G.names[G.flat.entry(u)]);
  return {sure: R.certain ? R.expected : null, R, risky: S && {S, way, chance: S.ruin[0], spend: S.expected, all: S.all, worth: S.worth}};
}
// The unknowns x of x = c + A x, by elimination. A: rows of [column, value].
function solved(rows, c) {
  const n = c.length, a = rows.map((row, i) => { const r = new Array(n + 1).fill(0); r[i] = 1; for (const [j, v] of row) r[j] -= v; r[n] = c[i]; return r; });
  for (let k = 0; k < n; k++) { let p = k; for (let r = k + 1; r < n; r++) if (Math.abs(a[r][k]) > Math.abs(a[p][k])) p = r; if (Math.abs(a[p][k]) < 1e-11) return null; [a[k], a[p]] = [a[p], a[k]]; const d = a[k][k]; for (let j = k; j <= n; j++) a[k][j] /= d; for (let r = 0; r < n; r++) if (r !== k && a[r][k]) { const f = a[r][k]; for (let j = k; j <= n; j++) a[r][j] -= f * a[k][j]; } }
  return a.map(r => r[n]);
}

test('an orb that ruins the item half of the time against a dear sure way: which one is the plan goes by what the item is worth', () => {
  for (const core of [false, true]) {
    const E = createEngine({core}), G = graph(E, [[['sure', [[1, 1]]], ['orb', [[1, 0.5], [2, 0.5]]]], 'end', []], {sure: 100, orb: 5}), at = L => both(E, G, L);
    // A finished item takes two orbs and gives up one item on average: 10 + L. So the orb is the better way for an item worth less than 90.
    const {sure, risky} = at(10); near(sure, 100); assert.deepEqual(risky.way, ['orb', '', 'give up']); near(risky.all, 20); near(risky.chance, 0.5); near(risky.spend, 5, 'one orb, however it ends');
    assert.deepEqual([[89, 'orb'], [91, 'sure'], [1000, 'sure']].map(([L, way]) => at(L).risky.way[0] === way), [true, true, true]); assert.equal(at(91).risky.chance, 0); near(at(91).risky.spend, 100);
    // And the graph is as it was.
    const [a, b] = [E.solverSolve(G, null, {}), G.flat]; near(a.expected, 100); assert.equal(b.count[2], 0); assert.equal(b.steps, 2);
  }
});

test('an item that can still be finished for sure is never given up, however dear that is', () => {
  // The orb leaves the item finished, or bad but not lost: 1000 ex put it right. Starting over would cost 5 + L.
  const E = createEngine(), {risky} = both(E, graph(E, [[['sure', [[1, 1]]], ['orb', [[1, 0.5], [2, 0.5]]]], 'end', [['mend', [[1, 1]]]]], {sure: 100, orb: 5, mend: 1000}), 10);
  assert.equal(risky, null, 'nothing here is outside of the safe items, so there is no risk to take');
  // The same with an orb on it that can lose the item: 1000 ex for sure, or 5 ex and one in ten.
  const other = both(E, graph(E, [[['sure', [[1, 1]]], ['orb', [[1, 0.5], [2, 0.5]]]], 'end', [['mend', [[1, 1]]], ['last', [[1, 0.1], [3, 0.9]]]], []], {sure: 600, orb: 5, mend: 1000, last: 5}), 10).risky;
  assert.notEqual(other.way[2], 'give up'); assert.equal(other.way[3], 'give up');
});

test('no step is taken because it ruins the item: where being ruined would be a gain, the item counts for more', () => {
  // Place 2 is safe and dear to put right. "wreck" loses it for certain, and at a low worth a new item costs less than mending this one.
  const E = createEngine(), places = [[['orb', [[1, 0.5], [2, 0.5]]]], 'end', [['mend', [[1, 1]]], ['wreck', [[3, 1]]]], []], prices = {orb: 5, mend: 400, wreck: 1}, {sure, risky} = both(E, graph(E, places, prices), 10);
  near(sure, 205); assert.equal(risky.way[2], 'mend'); assert.equal(risky.chance, 0); near(risky.spend, 205);
  // By itself the solving would have wrecked it: 5 + (1 + 10 + V) / 2 = 21 for a finished item. The worth is doubled until that is no gain any more: mending costs 400, and what is worse than a new one by less than its worth is worth keeping.
  assert.ok(risky.worth >= 400 - 205 && risky.worth / 2 < 400 - 205, `${risky.worth}`);
  // With a chance to it the same step is a gamble like any other: "wreck" now finishes the item nine times in ten.
  const fair = both(E, graph(E, [places[0], 'end', [['mend', [[1, 1]]], ['wreck', [[1, 0.9], [3, 0.1]]]], []], prices), 10).risky; assert.equal(fair.way[2], 'wreck'); near(fair.chance, 0.05); near(fair.spend, 5.5); assert.equal(fair.worth, 10);
  // An item that the plan never comes to, but that somebody can ask about: there, too, it is not told to wreck it.
  const off = both(E, graph(E, [[['orb', [[1, 0.5], [4, 0.5]]], ['sure', [[1, 1]]]], 'end', [['mend', [[1, 1]]], ['wreck', [[3, 1]]]], [], []], {...prices, sure: 300}), 10).risky; assert.deepEqual([off.way[0], off.way[2], off.way[4]], ['orb', 'mend', 'give up']); assert.equal(off.worth, 10);
});

test('an item that luck could still finish: the plan goes on with it or gives it up by what it is worth, and both count as they should', () => {
  // The orb finishes the item or leaves it with little hope (place 2): "try" brings it to the end one time in ten, for 5 ex, and loses it else.
  const E = createEngine(), G = graph(E, [[['orb', [[1, 0.5], [2, 0.5]]]], 'end', [['try', [[1, 0.1], [3, 0.9]]]], []], {orb: 5, try: 5}), {sure, risky: low} = both(E, G, 1), high = both(E, G, 200).risky;
  assert.equal(sure, null, 'nothing is sure here'); assert.deepEqual([low.way[2], high.way[2]], ['give up', 'try']); near(low.chance, 0.5); near(low.spend, 5); near(high.chance, 0.45); near(high.spend, 7.5);
  // At place 2 luck could go on. The planner says of it that nothing is sure to finish it, not that nothing can.
  const luck = S => [...E.context.solverRun(E.context.solverLuckWork(both(E, G, 1).R, S))]; assert.deepEqual(luck(low.S).slice(2), [1, 0]);
  // (With more to look at than it may, it is not known. Then it never says that nothing can.)
  inside(E, 'SOLVER_RISK.look=0'); assert.deepEqual(luck(low.S).slice(2), [1, 1]); inside(E, 'SOLVER_RISK.look=50');
  // (danger: outside of the safe items, how likely the item is ruined before it is safe again.)
  near(high.S.danger[2], 0.9); near(high.S.danger[0], 0.45);
});

test('on random small graphs of which every plan is listed it is the best one, and its chance and cost are those of its tries', () => {
  const R = prng(5077 + SHIFT), plainE = createEngine(), coreE = createEngine({core: true}), tally = {graphs: 0, risky: 0, unsure: 0, raised: 0, lucky: 0, wary: 0, hope: 0};
  while (tally.graphs < 2000) {
    // The start and three or four more items, a finished one, and one that is lost. Steps with up to three results; some can lose the item.
    const n = 5 + Math.floor(R() * 2), end = n - 2, dead = n - 1, names = ['a', 'b', 'c', 'd', 'e'], prices = Object.fromEntries(names.map(k => [k, 1 + 40 * R() ** 2 * (R() < 0.3 ? 20 : 1)])), sureStart = R() < 0.7;
    const to = i => { const all = [...Array(n).keys()].filter(j => j !== i && R() < (j === end ? 0.45 : j === dead ? 0.3 : 0.45)), list = all.length ? all : [end], w = list.map(() => 0.1 + R()), sum = w.reduce((x, y) => x + y, 0); return list.map((j, k) => [j, w[k] / sum]); };
    const places = Array.from({length: n}, (_, i) => i === end ? 'end' : i === dead ? [] : names.filter(() => R() < 0.5).slice(0, 3).map(k => [k, to(i)])); for (let i = 0; i < end; i++) if (!places[i].length) places[i] = [['a', to(i)]]; if (sureStart) places[0] = places[0].slice(0, 2).concat([['s', [[end, 1]]]]); prices.s = 20 + 400 * R();
    const L = pick(R, [1, 5, 20, 80, 300]) * (0.5 + R()), {sure, R: base, risky: got} = both(plainE, graph(plainE, places, prices), L), safe = [...base.safe]; tally.graphs++;
    // The same from the core, to the last bit.
    const other = both(coreE, graph(coreE, places, prices), L).risky; assert.equal(!!other, !!got); if (got) for (const k of ['V', 'value', 'ruin', 'danger', 'taken', 'lost']) assert.deepEqual([...other.S[k]], [...got.S[k]], k);
    // Every plan: at each item one of its steps, or giving it up where nothing is sure to finish it (not at the start: that would be the same item again).
    const open = [...Array(n).keys()].filter(i => i !== end), ways = open.map(i => [...places[i].map(([k, list]) => ({cost: prices[k], to: list, k})), ...(!safe[i] && i !== 0 ? [{cost: null, to: [[0, 1]], k: 'give up'}] : [])]);
    // What a craft costs with one of them at the worth W, buying the item again each time it is given up; null where it need not end.
    const along = (pick_, price, at) => { const reach = new Set([end]); for (let grew = true; grew;) { grew = false; for (const i of open) if (!reach.has(i) && pick_[i] && pick_[i].to.some(([j]) => reach.has(j))) { reach.add(i); grew = true; } } const come = new Set([at]), queue = [at]; while (queue.length) { const i = queue.pop(); if (i !== end) for (const [j] of pick_[i].to) if (!come.has(j)) { come.add(j); queue.push(j); } } if ([...come].some(i => !reach.has(i))) return null;
      const list = [...come].filter(i => i !== end), x = solved(list.map(i => pick_[i].to.filter(([j]) => j !== end).map(([j, p]) => [list.indexOf(j), p])), list.map(i => price(pick_[i]))); return x && x[list.indexOf(at)]; };
    const each = f => { const go = (k, mine) => { if (k === open.length) return f(mine); for (const w of ways[k]) go(k + 1, {...mine, [open[k]]: w}); if (!ways[k].length) go(k + 1, {...mine, [open[k]]: null}); }; go(0, {}); }, least = W => { let best = Infinity, by = null; each(mine => { const v = along(mine, w => w.cost == null ? W : w.cost, 0); if (v != null && v < best) { best = v; by = mine; } }); return [best, by]; };
    if (!got) { const [best] = least(L); assert.ok(!(best < Infinity) || !open.some(i => !safe[i] && i !== 0), 'there is a plan, and an item that could be given up'); continue; }
    const {worth: W, way, chance, spend, all, S} = got, [best] = least(W); near(all, best, 'no plan costs less, with every item given up at its worth', 1e-7); if (W !== L) tally.raised++; if (sure == null) tally.unsure++;
    // It gives up only what nothing is sure to finish.
    way.forEach((w, i) => { if (w === 'give up') assert.equal(safe[i], 0); });
    // How many items a finished craft gives up, and what it costs without them, from the steps alone. Then g = N / (1 + N) and c = (E - N L) / (1 + N).
    const mine = Object.fromEntries(open.map(i => [i, ways[open.indexOf(i)].find(w => w.k === way[i]) || null])), N = along(mine, w => w.cost == null ? 1 : 0, 0), money = along(mine, w => w.cost == null ? 0 : w.cost, 0);
    near(chance, N / (1 + N), 'the chance that the one item is ruined', 1e-8); near(spend, (all - N * W) / (1 + N), 'what is spent on it', 1e-7); near(spend, money / (1 + N), 'the same, from the money alone', 1e-7); near(all, spend + chance * (W + all), 'an item that is ruined costs its worth and all of it again', 1e-7);
    // Whether luck could still finish an item that is not safe: is there any way at all, by any of its steps.
    const hope = plainE.context.solverRun(plainE.context.solverLuckWork(base, S)), leads = new Set([end, ...open.filter(i => safe[i])]); for (let grew = true; grew;) { grew = false; for (const i of open) if (!leads.has(i) && places[i].some(([, list]) => list.some(([j]) => leads.has(j)))) { leads.add(i); grew = true; } } for (const i of open) if (!safe[i]) { assert.equal(hope[i], leads.has(i) ? 1 : 0, `luck from ${i}`); if (hope[i] && way[i] === 'give up') tally.hope++; }
    // From every item: what the plan goes by is what is spent from there, and that same loss as often as it comes to it.
    open.forEach(i => { if (S.safe[i]) near(S.value[i], S.V[i] + S.ruin[i] * (W + all), `at ${i}`, 1e-7); });
    // On a safe item no step that can lose it is taken because it may: at the worth that it goes by, going on costs no more than losing it. (And the worth is no higher than that takes.)
    const come = new Set([0]), queue = [0]; while (queue.length) { const i = queue.pop(); if (mine[i] && way[i] !== 'give up') for (const [j] of mine[i].to) if (!come.has(j)) { come.add(j); queue.push(j); } }
    // That holds for the items that it never comes to as well. From there on it takes the steps of the sure plan where it would not.
    for (const i of open) if (safe[i] && mine[i].to.some(([j]) => !safe[j])) assert.ok(S.value[i] <= (W + all) * (1 + 1e-8), `${i}: ${S.value[i]} against ${W + all}`);
    // (The first time it is raised it is raised to a hundredth of what a finished item costs at least.)
    if (W > L * 1.5 && W > 0.011 * all) { const V = W / 2, [was, by] = least(V), seen = new Set([0]), next = [0]; while (next.length) { const i = next.pop(); if (by[i] && by[i].cost != null) for (const [j] of by[i].to) if (!seen.has(j)) { seen.add(j); next.push(j); } } assert.ok([...seen].some(i => i !== end && safe[i] && by[i].to.some(([j]) => !safe[j]) && along(by, w => w.cost == null ? V : w.cost, i) > (V + was) * (1 - 1e-8)), 'at half of it one is'); }
    if (chance > 1e-9) tally.risky++; if (open.some(i => way[i] !== 'give up' && !safe[i] && i !== 0 && come.has(i))) tally.lucky++; if (W !== L && chance > 0) tally.wary++;
  }
  assert.ok(tally.risky >= 400 && tally.unsure >= 60 && tally.raised >= 30 && tally.lucky >= 100 && tally.wary >= 15 && tally.hope >= 100, JSON.stringify(tally));
});

test('on random graphs of 40 items every number of it is what its own steps say, no other step would be cheaper, and nothing is ruined on purpose', () => {
  const R = prng(911 + SHIFT), E = createEngine({core: true}), tally = {risky: 0, raised: 0, far: 0};
  for (let g = 0; g < 500; g++) {
    const n = 40, end = n - 2, dead = n - 1, names = ['a', 'b', 'c', 'd'], prices = {...Object.fromEntries(names.map(k => [k, 1 + 60 * R() ** 3])), s: 200 + 3000 * R()};
    const to = (i, k) => { const w = new Map(); for (let x = Math.floor(R() * 3); x >= 0; x--) { const r = R(), j = r < 0.12 ? end : r < (k === 'a' ? 0.12 : 0.3) ? dead : Math.floor(R() * end); if (j !== i) w.set(j, (w.get(j) || 0) + 1); } if (!w.size) w.set((i + 1) % end, 1); const sum = [...w.values()].reduce((x, y) => x + y); return [...w].map(([j, x]) => [j, x / sum]); };
    const places = Array.from({length: n}, (_, i) => i === end ? 'end' : i === dead ? [] : names.slice(0, 1 + Math.floor(R() * 4)).map(k => [k, to(i, k)])); places[1].push(['s', [[end, 1]]]);
    const L = 1 + 50 * R(), G = graph(E, places, prices), {risky: got} = both(E, G, L); if (!got) continue; const {S, way, worth, all} = got, F = worth + all, step = i => places[i].find(x => x[0] === way[i])[1]; if (got.chance > 1e-9) tally.risky++; if (worth !== L) tally.raised++;
    // What is spent from every item on, how likely it ends ruined, and that before it is a safe one again: by elimination, from the steps alone.
    const on = [...places.keys()].filter(i => S.safe[i] && way[i] && way[i] !== 'give up'), by = (list, given) => solved(list.map(i => step(i).filter(([j]) => list.includes(j)).map(([j, p]) => [list.indexOf(j), p])), list.map(given)), lose = i => step(i).reduce((sum, [j, p]) => sum + (S.lost[j] ? p : 0), 0);
    const spend = by(on, i => prices[way[i]]), ruin = by(on, lose), open = on.filter(i => !S.sure[i]), danger = by(open, lose); on.forEach((i, k) => { near(S.V[i], spend[k], `spent from ${i}`); near(S.ruin[i], ruin[k], `ruined from ${i}`); near(S.value[i], spend[k] + ruin[k] * F, `value of ${i}`); }); open.forEach((i, k) => near(S.danger[i], danger[k], `danger at ${i}`));
    const value = j => j === end ? 0 : S.lost[j] ? F : S.safe[j] ? S.value[j] : Infinity, come = new Set([0]), queue = [0]; while (queue.length) { const i = queue.pop(); if (on.includes(i)) for (const [j] of step(i)) if (!come.has(j)) { come.add(j); queue.push(j); } }
    for (const i of on){ if (S.sure[i] && step(i).some(([j]) => j !== end && !S.sure[j])) assert.ok(S.value[i] <= F * (1 + 1e-8), `${i} is put at risk though it is worse than a ruined one`); if (!come.has(i)){ tally.far++; continue; } for (const [k, list] of places[i]) assert.ok(prices[k] + list.reduce((sum, [j, p]) => sum + p * value(j), 0) >= S.value[i] * (1 - 1e-7), `${k} is cheaper on ${i}`); if (!S.sure[i] && i) assert.ok(S.value[i] <= F * (1 + 1e-7)); }
  }
  assert.ok(tally.risky >= 80 && tally.raised >= 10 && tally.far >= 2000, JSON.stringify(tally));
});

test('a large group of items that are never ruined takes no longer than the rest: their chance is 0, and is not worked out', () => {
  // The orb ruins the item, or leaves it in a group of 2,000 that lead back to each other for some 2,500 steps and are all sure to end well. (To work out a chance of 0 as exactly as any other number took 50 times the work here, and four minutes on a real helmet.)
  for (const core of [false, true]) {
    const E = createEngine({core}), r = prng(3), m = 2000, places = [[['orb', [[3, 0.5], [2, 0.5]]], ['sure', [[1, 1]]]], 'end', []];
    for (let k = 0; k < m; k++) { const to = new Map([[3 + (k + 1) % m, 0.6]]), out = k % 50 === 0 ? 0.01 : 0; for (let x = 0; x < 3; x++) { const j = 3 + Math.floor(r() * m); to.set(j, (to.get(j) || 0) + (0.4 - out) / 3); } if (out) to.set(1, out); places.push([['mend', [...to]]]); }
    const G = graph(E, places, {orb: 5, sure: 1e5, mend: 1}), R = E.solverSolve(G, null, {}), work = {done: 0, most: Infinity}, S = E.context.solverRisk(R, 10, {work});
    assert.equal(S.ruin[0], 0.5); assert.ok(S.ruin.every((x, i) => x === (i === 0 ? 0.5 : i === 2 ? 1 : 0))); near(S.expected, 5 + S.V[3] / 2); assert.ok(S.V[3] > 2000); assert.ok(work.done < 3 * R.work, `${work.done} against ${R.work} for the sure plan`);
  }
});

// ---------- 2. whole crafts ----------
// The two plans of a craft: {E, C, plan, got: what solverRiskPlan answers}.
const planned = ({E, C}, opts) => { const plan = E.solvePlan(C, {gamble: true, ...opts}); return {E, C, plan, got: E.context.solverRiskPlan(plan.gamble, {})}; };
const shown = ({solution, memory, ...rest}) => plain(rest), ring = E => baseNamed(E, 'Ring'), wants = (E, ...list) => list.map(([n, t, more]) => Object.assign(E.flatten(modNamed(ring(E), n), t), more));

test('whole crafts: the riskier plan is followed through the rules, never buys anything again, and plays out at the cost and the chance that it says', () => {
  // A Fracturing Orb; Forgemarks, of which a Reforge turns two at once; a plan that goes by the levels of the modifiers; a wanted fractured modifier, for which nothing is sure.
  const list = [['the orb', bench('general-1002')], ['marks', bench('general-1016')], ['levels', bench('general-1043', {startPrice: 200})], ['nothing is sure', (() => { const E = engineFor('LIVE_LIKE'); return {E, C: craft(E, ring(E), {want: wants(E, [LIFE, 2, {mustFracture: true}], [FIRE, 2]), basePrice: 5, oneBase: true})}; })()]], kinds = new Set();
  for (const [what, own] of list) {
    const {E, C, plan, got} = planned(own), {plan: risky} = got, X = E.context; assert.ok(risky, `${what}: ${got.none || 'asks'}`); const {risk, solution: S} = risky, g = risk.chance;
    // The sure plan is what it is without all this.
    assert.deepEqual(shown(plan), shown(E.solvePlan(C, {})), what); assert.equal(risk.safe, plan.ok ? plan.expected : null);
    assert.ok(g > 0.01 && g < 0.99, `${what}: ${g}`); near(S.all * (1 - g), S.expected + g * S.worth, what, 1e-9); if (plan.ok) assert.ok(risk.all <= 0.75 * plan.expected && plan.expected - risky.expected >= risk.worth, what);
    // What it says it uses up is what it says it costs, and nothing is bought again.
    const cost = Object.fromEntries(S.menu.flatMap(a => Object.keys(a.ledger)).map(k => [X.solverToolName(k), C.p(k)])); near(Object.entries(risky.expectedCounts).reduce((n, [k, x]) => n + x * cost[k], 0), risky.expected, what, 1e-6);
    assert.ok(!Object.keys(risky.expectedCounts).some(n => /base|another item/.test(n)), what); assert.equal(risky.startOver.positions + risky.startOver.boughtAgain, 0); assert.ok(!risky.steps.some(s => s.kind === 'restart' || s.kind === 'rebuy'));
    // The steps that carry the risk: their parts are the whole of it, and each listed step says its own odds.
    near(risk.steps.reduce((n, x) => n + x.share, 0), 1, what, 1e-6); for (const x of risk.steps) { kinds.add(x.kind); assert.ok(x.least <= x.each + 1e-12 && x.each <= x.most + 1e-12 && x.least > 0, what); }
    assert.ok(risky.steps.some(s => s.ruined) && risky.steps.some(s => s.done)); for (const s of risky.steps) if (s.step) { const now = (s.results || []).filter(r => r.ruined).reduce((n, r) => n + r.chance, 0); if (s.kind !== 'reforge') near(s.risk ? s.risk.now : 0, now, `${what}: ${s.item}`, 1e-9); }
    checkListedSteps(assert, {...risky, steps: risky.steps.filter(s => !s.ruined)}, what);
    const seen = foreseen(assert, E, C, risky, {steps: 150, seed: 5, what}); assert.ok(seen.items >= 10, what);
    // Played out by the rules on full items.
    const sim = E.solverSimulate(C, S, 2500, 91 + SHIFT, GUARD), off = 4 * Math.sqrt(g * (1 - g) / sim.trials) + 0.01; assert.equal(sim.allFinished, true, what); assert.ok(Math.abs(sim.mean - risky.expected) <= 4 * sim.standardError + 0.02 * risky.expected, `${what}: ${sim.mean} against ${risky.expected}, give or take ${sim.standardError}`);
    assert.ok(Math.abs(sim.ruined / sim.trials - g) <= off, `${what}: ${sim.ruined} of ${sim.trials} against ${g}`);
    // Luck: how much a try costs that works.
    const won = [], X2 = E.solverPolicy(C, S), R = prng(7); for (let n = 0; n < 1500; n++) { const t = E.simTrial(C, X2, R, {}); if (t.status === 'completed') won.push(t.cost); } const mean = won.reduce((a, b) => a + b, 0) / won.length, error = Math.sqrt(won.reduce((a, b) => a + (b - mean) ** 2, 0) / won.length / (won.length - 1)); assert.ok(Math.abs(mean - risk.won) <= 4 * error + 0.03 * risk.won, `${what}: ${mean} against ${risk.won}`);
  }
  assert.deepEqual([...kinds].sort(), ['fracture', 'reforge']);
});

test('the solver core works out the same riskier plan, to the last bit', () => {
  for (const [name, more] of [['general-1002'], ['general-1016'], ['general-1043', {startPrice: 200}], ['general-1091', {startPrice: 40}]]) {
    const one = core => { const {E, C} = bench(name, more), made = createEngine({core}); Object.assign(made.PRICES, E.PRICES); const c = crafts.find(x => x.name === name), base = made.BASES[c.base], flat = ([id, tier, des]) => made.flatten(base.mods.find(m => String(m.id) === id && !!m.des === !!des), tier);
      const {leftovers, runeSteps, startPrice, basePrice, desChance} = c, opts = {leftovers, runeSteps, startPrice, basePrice, desChance, oneBase: true, ...more}; for (const k in opts) if (opts[k] === undefined) delete opts[k];
      return planned({E: made, C: craft(made, base, {keep: c.keep.map(flat), remove: c.remove.map(flat), want: c.want.map(flat), level: c.level, rarity: c.rarity, ...opts})}); }, a = one(false), b = one(true);
    assert.ok(a.got.plan, name); for (const k of ['V', 'value', 'ruin', 'danger', 'taken', 'lost', 'sure', 'done']) assert.deepEqual([...b.got.plan.solution[k]], [...a.got.plan.solution[k]], `${name}: ${k}`); assert.deepEqual(shown(b.got.plan), shown(a.got.plan), name);
  }
});

test('what the item counts as being worth, and when a riskier plan is worth a question', () => {
  const E = createEngine(), {solverWorth} = E.context, worth = (typed, safe) => solverWorth({worth: typed}, safe), ask = inside(E, 'solverWorthAsking'); assert.deepEqual(plain(inside(E, 'SOLVER_RISK')), {worth: 100, parts: [0.1, 0.01], less: 0.25, turns: 12, first: 0.01, work: 1, least: 1e10, look: 50});      // (the numbers below go by these)
  // What the player has typed for the item itself counts as it is, free too. The price of a new base is the least that the item is worth.
  assert.deepEqual([worth({item: 7, base: 50}, 9000), worth({item: 0, base: null}, null)].map(plain), [{worth: 7, typed: true}, {worth: 0, typed: true}]); assert.deepEqual([worth({item: null, base: 50}, 9000), worth({item: null, base: 5000}, 9000), worth({item: null, base: null}, 200), worth({item: null, base: 20}, null)].map(x => x.worth), [900, 5000, 100, 100]);
  assert.equal(worth({item: null, base: null}, null), null, 'nothing sure and nothing typed: the player is asked');
  // (The second guess: a hundredth, and no less than the first ever is. What is typed is no guess.)
  assert.deepEqual([[{item: null, base: 50}, 90000], [{item: null, base: 5000}, 90000], [{item: null, base: null}, 9000], [{item: 7, base: null}, 90000]].map(([t, safe]) => solverWorth({worth: t}, safe, 1).worth), [900, 5000, 100, 7]);
  // Cheaper by a quarter in the long run, and by what the item is worth. Where nothing is sure, any plan is worth the question.
  assert.deepEqual([[1000, 750, 400, 100], [1000, 751, 400, 100], [1000, 700, 650, 400], [150, 100, 80, 100], [null, 1e6, 1e5, 100]].map(([safe, all, spend, w]) => ask({safe, all, spend, worth: w})), [true, false, false, false, true]);
  // On a craft: nothing is said where a risk saves nothing, and the player is asked where nobody knows what the item is worth.
  const P = engineFor('LIVE_LIKE'), one = (want, more) => planned({E: P, C: craft(P, ring(P), {want, oneBase: true, ...more})}).got; assert.deepEqual(plain(one(wants(P, [LIFE, 2]), {basePrice: 5, leftovers: true})), {none: 'same'}); const locked = wants(P, [LIFE, 2, {mustFracture: true}], [FIRE, 2]); assert.deepEqual(plain(one(locked, {})), {ask: true}); assert.equal(one(locked, {basePrice: 5}).plan.risk.safe, null); assert.equal(one(locked, {startPrice: 30}).plan.risk.worth, 30);
  // A risk that is worth it for a dear item is worth it for a cheap one. (At a low worth the solving would first ruin items on purpose, and has to go on from there: that takes more work.)
  const {E: B, C} = bench('general-1173'), {gamble} = B.solvePlan(C, {gamble: true}), at = w => { C.worth = {item: w, base: null}; return B.context.solverRiskPlan(gamble, {}); }, all = [0, 1, 30, 300, 1500].map(w => at(w).plan.risk.all); all.forEach((x, k) => assert.ok(k === 0 || x >= all[k - 1] * (1 - 1e-9), `${all}`));
  // Where the work that it may take is used up before that, it says so, and not that there is nothing to gain.
  inside(B, 'SOLVER_RISK.work=0; SOLVER_RISK.least=10'); assert.deepEqual(plain(at(0)), {none: 'work'}); inside(B, 'SOLVER_RISK.work=1; SOLVER_RISK.least=1e10'); assert.ok(at(0).plan);
});
