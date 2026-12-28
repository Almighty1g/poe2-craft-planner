'use strict';
// What a search will have in it can be counted before it is made: how many items (solverSize), and how many notes on their levels for Omen of
// Whittling (solverLevelSize). So one that cannot end in its time is not begun, or given up at once, and the time goes to one that can.
// And a finished graph without some tools (solverWithout) is as good as one that was listed without them.
const test = require('node:test'), assert = require('node:assert/strict');
const {createEngine} = require('../engine.cjs'), {setPrices} = require('./support/fixed-prices.cjs'), {MARKETS} = require('./support/markets.cjs'), {madeUpBase} = require('./support/solver-kit.cjs'), {prng, pick, randomStart} = require('./support/random-crafts.cjs');
const SHIFT = Number(process.env.POE2_CHECK_SEED || 0) * 1000003, OMEN = 'Omen of Whittling', ABYSS = 'Essence of the Abyss', near = (a, b, why) => assert.ok(a === b || Math.abs(a - b) < 1e-7 * Math.max(1, Math.abs(b)), `${why || ''}: ${a} against ${b}`);
const marked = s => s.up > 0 || [...s.mk.prefix, ...s.mk.suffix].some(Boolean), bases = E => Object.values(E.BASES).filter(b => !b.jewel && E.weightsKnown(b)), quantile = (l, q) => [...l].sort((a, b) => a - b)[Math.min(l.length - 1, Math.floor(l.length * q))];
// A random craft on a found item or from a base, with every tool priced: Forgemarks, both runes, Essence of the Abyss, the omen.
function randomCraft(E, R, {level = pick(R, [34, 60, 75, 82, 82]), most = 3, omen = pick(R, [2, 10, 40]), runes = R() < 0.4} = {}) {
  const base = pick(R, bases(E)), tools = E.markToolsFor(base), can = m => m.tiers.some(t => t.ilvl <= level), clash = (a, b) => a.id === b.id || a.groups.some(g => b.groups.includes(g));
  setPrices(E, {...pick(R, [MARKETS.LIVE_LIKE, MARKETS.CHEAP_OMENS]), [OMEN]: omen, [ABYSS]: 5, "Serle's Triumph": 60, "Astrid's Creativity": 60, "Artificer's Orb": 1, ...Object.fromEntries(Object.values(tools).map(t => [t, pick(R, [2, 20, 80])]))});
  const start = R() < 0.6 ? randomStart(E, R, base, level, {}) : null, keep = start ? start.mods.filter((m, i) => m.fractured || i === 0) : [], remove = start ? start.mods.filter(m => !keep.includes(m)) : [], want = [], des = base.mods.filter(m => m.des && can(m));
  const free = m => ![...keep, ...want].some(x => clash(x, m)) && [...keep, ...want].filter(x => x.type === m.type).length < 3; if (des.length && !keep.concat(remove).some(m => m.des) && R() < 0.4) { const m = pick(R, des); if (free(m)) want.push(E.flatten(m, m.tiers.findIndex(t => t.ilvl <= level))); }
  for (let k = 0, n = 1 + Math.floor(R() * most); k < 40 && want.length < n; k++) { const m = pick(R, base.mods.filter(m => !m.blood && !m.tree)), fit = m.tiers.map((t, i) => i).filter(i => m.tiers[i].ilvl <= level && m.tiers[i].weight > 0); if (!m.des && fit.length && free(m)) want.push(E.flatten(m, pick(R, fit.slice(0, 5)))); }
  return Object.assign(E.planContext(base, keep, remove, want, level, start ? start.rarity : 'normal', start ? 'finish' : 'custom', {leftovers: R() < 0.6, basePrice: 5, startPrice: start ? 50 : null, desChance: want.some(m => m.des) ? 0.3 : null, ...(runes ? {runeSteps: true} : {})}), {league: 'challenge'});
}
// Such crafts, one after another, whose goal is one, with the graph of each.
function* graphs(E, seed, n, opts = {}, more = {}) {
  const R = prng(seed + SHIFT); for (let k = 0, tries = 0; k < n && tries < 40 * n; tries++) { const C = randomCraft(E, R, more), X = E.context, D = X.solverContext(C, {}); if (X.craftGoalError(D) || E.simStateError(E.craftStart(D), X.itemCap(D, E.craftStart(D)))) continue; const G = E.solverGraph(D, {maxStates: 15000, ...opts}); if (G.limited || G.start < 0 || !G.safe[G.start]) continue; k++; yield {C, D, G, R}; }
}

test('the count of what a search will have in it is close to what it then has', t => {
  const E = createEngine(), X = E.context, off = []; let most = 0;
  for (const {G} of graphs(E, 1700, 45, {maxStates: 8000})) { const items = G.states.reduce((n, s, i) => n + (s === 'dead' || G.through[i] ? 0 : marked(s) ? 0.2 : 1), 0); if (items < 300) continue; const {work} = X.solverSize(G.M, G.menu); off.push(work / items); most = Math.max(most, items); }
  t.diagnostic(`${off.length} lists of 300 items and more, the largest of ${Math.round(most)}: the count is ${quantile(off, 0.1).toFixed(2)} to ${quantile(off, 0.9).toFixed(2)} times that, in the middle ${quantile(off, 0.5).toFixed(2)}`);
  assert.ok(off.length > 20); assert.ok(quantile(off, 0.1) > 0.45 && quantile(off, 0.9) < 2.6, `${quantile(off, 0.1)} ${quantile(off, 0.9)}`); assert.ok(quantile(off, 0.5) > 0.8 && quantile(off, 0.5) < 1.6, `${quantile(off, 0.5)}`);
});

test('a finished graph without some of its tools is the graph that is listed without them: the same items, the same cost from each', t => {
  const E = createEngine(), X = E.context, tally = {Forgemarks: 0, runes: 0, [ABYSS]: 0, all: 0, items: 0}; const listed = {Forgemarks: D => X.solverGraph(D, {maxMarks: 0}), runes: D => X.solverGraph(Object.assign({}, D, {runes: false, runeSteps: null, runeCaps: null, menu: null}), {}), [ABYSS]: D => X.solverGraph(D, {abyss: false})};
  // (Item level 36 and up: an Upgrading Forgemark splits a kind of modifier in two, which a graph listed without it does not know.)
  for (const {G, D} of graphs(E, 2900, 26, {maxStates: 22000}, {level: 75, most: 2})) {
    const large = [['Forgemarks', a => a.kind === 'mark'], ['runes', a => a.kind === 'socket'], [ABYSS, a => a.abyss]].filter(([, is]) => G.menu.some(is)).map(([n]) => n), R = X.solverSolve(G, null, {});
    for (const n of large) {
      const Q = X.solverWithout(G, [n]), own = listed[n](D), keys = H => H.states.map((s, i) => [s, i]).filter(([s, i]) => s !== 'dead' && !H.through[i] && (!H.seen || H.seen[i])); assert.equal(own.limited, false); assert.equal(Q.positions, own.positions, n); assert.deepEqual([Q.whole === G, [...Q.without]], [true, [n]]);
      // From a solution of the whole: carried over as a plan that ends for certain, and solved to the very cost.
      const P = X.solverSolve(Q, null, {from: X.solverCarry(Q, R)}), S = X.solverSolve(own, null, {}); assert.equal(P.certain, S.certain); if (!S.certain) continue; near(P.expected, S.expected, n); assert.ok(P.expected >= R.expected * (1 - 1e-9)); const first = X.solverSolve(Q, null, {from: X.solverCarry(Q, R), maxRounds: 1}); assert.ok(first.certain && first.expected < Infinity);
      if (P.converged && S.converged) for (const [s, i] of keys(Q)) { const j = own.index.get(X.solverKey(s)); assert.ok(j != null, X.solverKey(s)); near(P.V[i], S.V[j], X.solverKey(s)); tally.items++; } tally[n]++;
      // What the plan does not use costs nothing to leave out.
      if (!X.solverUses(G, R).has(n)) near(P.expected, R.expected, `${n}, not used`);
    }
    if (large.length > 1) { const Q = X.solverWithout(G, large); assert.ok(Q.positions < G.positions && Q.menu === G.menu); assert.ok(X.solverSolve(Q, null, {from: X.solverCarry(Q, R)}).expected >= R.expected * (1 - 1e-9)); tally.all++; }
  }
  t.diagnostic(JSON.stringify(tally)); assert.ok(tally.Forgemarks > 12 && tally.runes > 3 && tally[ABYSS] > 3 && tally.all > 5 && tally.items > 5000, JSON.stringify(tally));
});

test('a larger search begins with the plan of the smaller one: the same steps on the same items, and so the same cost', t => {
  const E = createEngine(), X = E.context, tally = {crafts: 0, larger: 0, items: 0};
  const begun = (C, D, what) => { const small = X.solverGraph(C, {maxMarks: 0, abyss: false}), R = X.solverSolve(small, null, {}), G = X.solverGraph(D, {}); if (small.limited || G.limited || !R.certain) return null; const carried = X.solverCarry(G, R), first = X.solverSolve(G, null, {from: carried, maxRounds: 1}); near(first.expected, R.expected, what); assert.ok(first.certain); assert.ok(X.solverSolve(G, null, {from: carried}).expected <= R.expected * (1 + 1e-9)); tally.crafts++; tally.items += small.keys.length; if (G.keys.length > 1.2 * small.keys.length) tally.larger++; return {small, G, R, carried}; };
  for (const {D} of graphs(E, 3500, 24, {maxStates: 9000}, {level: 75, most: 2})) begun(Object.assign({}, D, {runes: false, runeSteps: null, runeCaps: null, menu: null}), D, 'a random craft');
  // Two kinds of modifier in the way of the wanted one, each by another group of it. They look the same but for that group, and an item with one of them is not one with the other.
  const F = createEngine(), mods = [['W', 'suffix', [[60, 40]], {groups: ['ga', 'gb']}], ['a', 'suffix', [[1, 100]], {groups: ['ga']}], ['b', 'suffix', [[1, 300]], {groups: ['gb']}], ...['c', 'd'].map(id => [id, 'suffix', [[1, 100]]]), ...['p', 'q', 'r', 's'].map(id => [id, 'prefix', [[1, 100]]])], base = madeUpBase('Ring', mods), flat = id => F.flatten(base.mods.find(m => m.id === id), 0), tools = F.markToolsFor(base);
  setPrices(F, {'Exalted Orb': 1, 'Chaos Orb': 2, 'Orb of Annulment': 5, 'Fracturing Orb': 9, [tools.plain]: 20, [tools.greater]: 40}, {}); const C = Object.assign(F.planContext(base, [flat('p')], [flat('a'), flat('q')], [flat('W')], 82, 'rare', 'finish', {leftovers: true, startPrice: 60}), {league: 'challenge'});
  const Y = F.context, small = Y.solverGraph(C, {maxMarks: 0}), R = Y.solverSolve(small, null, {}), G = Y.solverGraph(C, {}), alike = new Map(); for (const b of G.M.btypes) { const k = [b.side, b.mask.join(), b.flag, b.name].join(); alike.set(k, (alike.get(k) || 0) + 1); } assert.ok([...alike.values()].some(n => n > 1), 'two kinds that differ by their group only'); assert.ok(G.keys.length > 1.5 * small.keys.length);
  near(Y.solverSolve(G, null, {from: Y.solverCarry(G, R), maxRounds: 1}).expected, R.expected, 'two kinds in its way'); const of = Y.solverStepsOf(G, R); let known = 0; for (let i = 0; i < small.keys.length; i++) { const at = G.index.get(small.keys[i]); if (R.done[i] || !R.safe[i] || R.choice[i] == null) continue; assert.equal(G.flat.entry(of(at)) >= 0 && Y.solverStepText(G.menu[G.flat.entry(of(at))]), Y.solverStepText(R.menu[R.choice[i].m]), small.keys[i]); known++; } assert.ok(known > 50, `${known}`);
  t.diagnostic(JSON.stringify(tally)); assert.ok(tally.crafts > 12 && tally.larger > 8 && tally.items > 2000, JSON.stringify(tally));
});

// ---------- Omen of Whittling when there is little time: how many levels, and with which tools ----------

// A graph with its solution, on which the omen is worth a search with several lines, and what the engine makes of it at a pace of so many
// milliseconds an item, with a clock that stands still. (So only what is worked out beforehand decides.)
function heavy(E, C, opts = {}) { const X = E.context, D = X.solverContext(C, {}), G = X.solverGraph(D, opts), R = X.solverSolve(G, null, {}); return {X, G, R, ask: (maxMs, pace = 1, more = {}) => X.solverWithOmen(Object.assign(Object.create(Object.getPrototypeOf(G)), G, {pace}), R, {maxMs, now: () => 0, used: 0, ...more})}; }
const need1 = (X, G, groups, lines) => X.solverLevelSize(groups, X.solverLines(G.M, lines)).work, need = (...a) => 0.4 * 0.6 * need1(...a);      // (what a search is thought to take at a pace of 1)

test('the count of the notes says how large the search with levels will be', t => {
  const E = createEngine(), X = E.context, off = [], all = []; for (const {G, R: random} of graphs(E, 4300, 30, {maxStates: 2500})) {
    const R = X.solverSolve(G, null, {}); if (!R.certain || !G.whittles.length) continue; const groups = X.solverLevelGroups(G), top = X.solverLines(G.M, 4).wanted, lines = 1 + Math.floor(random() * top), size = X.solverLevelSize(groups, X.solverLines(G.M, lines)), H = X.solverLevelGraph(G, {lines, maxStates: 200000, rolls: X.solverRolls(R)}); assert.equal(H.limited, false);
    assert.equal(groups.reduce((n, g) => n + g[2], 0), G.states.filter((s, i) => s !== 'dead' && !G.through[i] && G.safe[i]).length); assert.ok(size.work <= size.items); if (H.positions > 500) off.push(H.positions / size.items); all.push(H.positions); }
  t.diagnostic(`${off.length} searches of 500 items and more, the largest of ${Math.max(...all)}: ${quantile(off, 0.1).toFixed(2)} to ${quantile(off, 0.9).toFixed(2)} of the count come up, in the middle ${quantile(off, 0.5).toFixed(2)}`);
  assert.ok(off.length > 10 && quantile(off, 0.5) > 0.3 && quantile(off, 0.5) < 0.95 && quantile(off, 0.9) < 1.4, `${quantile(off, 0.5)} ${quantile(off, 0.9)}`);
});

test('with little time the omen\'s search has fewer levels, but first it does without the tools that the plan has no use for; Forgemarks that it uses are tried without only after that', t => {
  const E = createEngine(), tally = {idle: 0, used: 0, fewer: 0, without: 0, marksGone: 0, asked: 0}; let worst = 1;
  for (const {C} of graphs(E, 6100, 200, {maxStates: 3800}, {omen: 2, runes: false, level: 82, most: 2})) {
    const {X, G, R, ask} = heavy(E, C), all = X.solverLines(G.M, 4).wanted; if (!R.certain || !R.converged || !G.whittles.length || all < 2) continue; const free = ask(0).whittling; if (!free.searched || free.atBest > 0.99 * R.expected) continue;      // (with a limit of time the omen has to be worth one part in a hundred)
    const marks = G.menu.some(a => a.kind === 'mark'), uses = X.solverUses(G, R), large = ['Forgemarks', ABYSS].filter(n => G.menu.some(a => n === ABYSS ? a.abyss : a.kind === 'mark')), idle = large.filter(n => !uses.has(n)), small = names => { const Q = X.solverWithout(G, names); return Q.positions <= 0.75 * G.positions ? X.solverLevelGroups(Q) : null; };
    const whole = X.solverLevelGroups(G), lean = idle.length ? small(idle) : null, kind = uses.has('Forgemarks') ? 'used' : 'idle'; if (tally.idle >= 3 && tally.used >= 3) break; if (tally[kind] >= 3 || kind === 'idle' && !lean) continue; tally[kind]++;
    // Which one it should be, by the rule: with all lines and tools where that takes a quarter of the time (or three fifths, where nothing is idle), without the idle
    // ones where that takes three fifths, else with a line less.
    const rule = maxMs => { for (let l = all; l > 0; l--) { if (l === 1 && !idle.length ? 0.4 * 0.35 * need1(X, G, whole, 1) <= 0.8 * maxMs : need(X, G, whole, l) <= (idle.length ? 0.25 : 0.6) * maxMs) return [l, false]; if (lean && (l === 1 ? 0.4 * 0.35 * need1(X, G, lean, 1) <= 0.8 * maxMs : need(X, G, lean, l) <= 0.6 * maxMs)) return [l, true]; } return null; };
    const most = need(X, G, whole, all) / 0.25, full = ask(1.01 * most), plain = full.R; assert.deepEqual([full.whittling.lines, full.whittling.linesOf, full.whittling.without], [all, undefined, undefined]);
    for (const part of [0.6, 0.35, 0.2, 0.1, 0.05]) {
      const maxMs = part * most, got = ask(maxMs), w = got.whittling, said = rule(maxMs); tally.asked++; assert.ok(got.R.expected <= R.expected * (1 + 1e-9)); if (!w.searched) { if (kind !== 'used') assert.equal(said, null, JSON.stringify([kind, part, said])); assert.equal(w.tooLarge, true); continue; }
      if (kind !== 'used') { assert.deepEqual([w.lines, !!w.without], said, `${kind} ${part}`); assert.equal(w.linesOf, w.lines < all ? all : undefined); if (w.lines < all) tally.fewer++; if (w.without) { tally.without++; assert.deepEqual([...w.without], idle); if (w.lines === all) worst = Math.max(worst, got.R.expected / plain.expected); } }
      // With a mark in the plan: the same, but where that is less than all levels the search without marks has its turn, and the cheaper plan is taken.
      else if (w.without && w.without.includes('Forgemarks')) { tally.marksGone++; assert.ok(!said || w.lines > said[0], JSON.stringify([w, said])); } }
  }
  t.diagnostic(`${JSON.stringify(tally)}; without idle tools at most ${(100 * (worst - 1)).toFixed(2)} % dearer`); assert.ok(tally.idle === 3 && tally.used === 3 && tally.fewer > 1 && tally.without > 3 && tally.marksGone > 0, JSON.stringify(tally)); assert.ok(worst < 1.1, `${worst}`);
});

test('time that is left goes to more levels, and a list that had too many items shows how many the next one will have', t => {
  const E = createEngine(), X = E.context, made = X.solverLevelGraph, work = X.solverLevelWork; let again = 0, vain = 0, crafts = 0, tried = 0;
  for (const {C} of graphs(E, 6700, 200, {maxStates: 1500}, {omen: 2, runes: false, level: 82, most: 2})) {
    if (again >= 3 && vain >= 3 || tried++ > 60) break; const {G, R, ask} = heavy(E, C), all = X.solverLines(G.M, 4).wanted; if (!R.certain || !R.converged || !G.whittles.length || all < 2) continue; const full = ask(0); if (!full.whittling.searched || full.whittling.linesOf || full.whittling.refused) continue; crafts++;
    const groups = X.solverLevelGroups(G), log = []; X.solverLevelWork = function* (...given) { const H = yield* work(...given); log.push([H.M.lines.length, (H.G.without || []).join(), H.limited, H.came, X.solverLevelSize(X.solverLevelGroups(H.G), H.M).items]); return H; };
    // By the pace that it is told, there is time for half of all the levels at most. On a clock that stands still it stays with that. On one by which a list takes next to
    // nothing it sees so from the first list, and makes the search with all of them: the plan is the one without a limit.
    const maxMs = 0.5 * need(X, G, groups, all) / 0.6, slow = ask(maxMs); let ticks = 0; if (slow.whittling.searched && slow.whittling.linesOf) { const quick = ask(maxMs, 1, {now: () => ticks += maxMs * 1e-7}); assert.deepEqual([quick.whittling.lines, quick.whittling.linesOf], [all, undefined]); assert.ok(quick.R.expected <= slow.R.expected * (1 + 1e-9)); if (!quick.whittling.without) near(quick.R.expected, full.R.expected); again++; }
    // Without a limit of time, but with less room than all the levels need: every list after one that had too many is one that can fit by what that one has shown.
    log.length = 0; const top = made(G, {lines: all, maxStates: 1e6, rolls: X.solverRolls(R)}).positions, maxStates = Math.floor(top / 6 / 2.2), room = 6 * maxStates; ask(0, 1, {maxStates}); let shown = 0; for (const [, , limited, came, items] of log) { if (shown) assert.ok(shown * items <= room * (1 + 1e-9), JSON.stringify(log)); if (limited === 'positions') { assert.ok(came > 0 && came <= 1, `${came}`); shown = Math.max(shown, 0.7 * (room + 1) / came / items); vain++; } } assert.ok(log.filter(x => x[2]).length <= 3, JSON.stringify(log));
    X.solverLevelWork = work;
  }
  t.diagnostic(`${crafts} crafts, ${again} with time left, ${vain} lists with too many items`); assert.ok(again >= 3 && vain >= 3, JSON.stringify([crafts, again, vain]));
});
