'use strict';
// What a plan says, and does, when the search has too little room or too little time: what is left out and in which order, how the time is
// shared out, and which claims still hold. ("Proven the cheapest" and "none below" are claims about every plan there is.)
const test = require('node:test');
const assert = require('node:assert/strict');
const {createEngine} = require('../engine.cjs');
const {setPrices} = require('./support/fixed-prices.cjs');
const {MARKETS} = require('./support/markets.cjs');
const {madeUpBase} = require('./support/solver-kit.cjs');

const near = (a, b, why) => assert.ok(Math.abs(a - b) < 1e-9 * Math.max(1, Math.abs(b)), `${why || ''}: ${a} against ${b}`);
const OMEN = 'Omen of Whittling', baseNamed = (E, name) => Object.values(E.BASES).find(b => b.name === name);
// A Rare body armour of item level 12 with two modifiers to remove and two to add, and nothing else on it. An Upgrading Forgemark makes it
// for less than half of what it costs without one. With the runes as steps there are about five times as many items; no plan uses them.
function armour({runes = false, prices = {}} = {}) {
  const E = createEngine(), base = baseNamed(E, 'Body Armour (DEX)'), tools = E.markToolsFor(base), flat = (name, level) => { const m = base.mods.find(x => x.name === name && !x.des && !x.essOnly); return E.flatten(m, m.tiers.findIndex(t => t.ilvl === level)); };
  setPrices(E, {...MARKETS.CHEAP_OMENS, [OMEN]: 5, [tools.plain]: 2, [tools.greater]: 2, [tools.perfect]: 10, [tools.upgrading]: 10, "Serle's Triumph": 60, "Astrid's Creativity": 60, "Artificer's Orb": 1, ...prices});
  const C = Object.assign(E.planContext(base, [], [flat('+# to Evasion Rating', 8), flat('# to # Physical Thorns damage', 1)], [flat('# Life Regeneration per second', 11), flat('Gain Deflection Rating equal to #% of Evasion Rating', 1)], 12, 'rare', 'finish', {leftovers: false, startPrice: 500, runeSteps: runes}), {league: 'challenge'});
  return {E, C, size: opts => E.solverGraph(C, opts).positions};
}
const LIMIT = /none below|not below/;

test('a lower limit is stated only where nothing was left out for size: with Forgemarks the armour costs less than the limit of the search without them', () => {
  const {E, C, size} = armour(), full = E.solvePlan(C), none = size({maxMarks: 0}), one = size({maxMarks: 1}); assert.ok(full.ok && full.converged && full.marksPerItem === 2 && none < one && one < size({}));
  assert.ok(full.whittling.atBest != null && full.whittling.atBest < full.expected); assert.equal([...full.caveats].filter(c => LIMIT.test(c)).length, 2, 'the sentence on the omen, and the one that says what the claim rests on');
  // The bound of the search without marks: a limit for plans without them, and far above the plan with one.
  const G = E.solverGraph(C, {maxMarks: 0}), without = E.context.solverWhittleBound(G, E.solverSolve(G, null, {}), {}).least; assert.ok(without > 1.3 * full.expected, `${without} against ${full.expected}`);
  for (const [opts, marks] of [[{maxStates: one - 1}, 0], [{maxStates: one}, 1], [{maxMarks: 0}, 0]]) { const plan = E.solvePlan(C, opts); assert.deepEqual([plan.ok, plan.marksPerItem, plan.provenCheapest, plan.whittling.atBest], [true, marks, false, null]); assert.ok(![...plan.caveats].some(c => /^(With|Omen of|For the) .*Whittling.*(none|not) below/.test(c)), JSON.stringify(plan.caveats)); }
  // The same for runes left out for size, and for Essence of the Abyss.
  const x = armour({runes: true, prices: {'Scarlet Hide': undefined, 'Incurable Hide': undefined, 'Undying Hide': undefined, 'Sanguar Thread': undefined}}), plain = armour({prices: {'Scarlet Hide': undefined, 'Incurable Hide': undefined, 'Undying Hide': undefined, 'Sanguar Thread': undefined}}), tight = x.E.solvePlan(x.C, {maxStates: plain.size({})}), room = x.E.solvePlan(x.C);
  assert.deepEqual([tight.runesDropped, tight.whittling.atBest, tight.provenCheapest], [true, null, false]); assert.ok(room.whittling.atBest != null && !room.runesDropped);
  const ring = (() => { const F = createEngine(), base = baseNamed(F, 'Ring'), of = (name, tier) => F.flatten(base.mods.find(m => m.name === name && !m.des && !m.essOnly), tier), des = base.mods.find(m => m.des && m.type === 'suffix' && !m.faction) || base.mods.find(m => m.des && m.type === 'suffix'); setPrices(F, {...MARKETS.CHEAP_OMENS, [OMEN]: 2, 'Essence of the Abyss': 5}); return {F, C: Object.assign(F.planContext(base, [of('+# to maximum Life', 1)], [of('+# to maximum Mana', 8)], [F.flatten(des, 0)], 82, 'rare', 'finish', {leftovers: true, startPrice: 300, desChance: 0.4}), {league: 'challenge'})}; })();
  const more = ring.F.solverGraph(ring.C).positions, less = ring.F.solvePlan(ring.C, {maxStates: more - 1}), all = ring.F.solvePlan(ring.C); assert.deepEqual([all.abyss, less.abyss, less.whittling && less.whittling.atBest, less.provenCheapest], [true, false, null, false]);
});

test('what goes first when the search grows too large: the second Forgemark or a rune that is not needed, then the other, then the last Forgemark', () => {
  const off = {prices: {[OMEN]: undefined}}, {E, C, size} = armour({runes: true, ...off}), bare = armour(off), full = E.solvePlan(C), said = plan => [plan.marksPerItem, !!plan.runesDropped]; assert.deepEqual(said(full), [2, false]);
  const all = size({}), one = size({maxMarks: 1}), two = bare.size({}), noRune = bare.size({maxMarks: 1}), nothing = bare.size({maxMarks: 0}); assert.ok(all > one && one > 2 * two && two > noRune && noRune > nothing);
  // The mark is worth more than the runes: without them the armour costs the same, without a mark twice as much.
  const at = maxStates => E.solvePlan(C, {maxStates}), a = at(one), b = at(one - 1), c = at(two - 1), d = at(noRune - 1); assert.deepEqual([said(at(all)), said(a), said(b), said(at(two)), said(c), said(at(noRune)), said(d), said(at(nothing))], [[2, false], [1, false], [2, true], [2, true], [1, true], [1, true], [0, true], [0, true]]); for (const plan of [a, b, c]) near(plan.expected, full.expected); assert.ok(d.expected > 2 * full.expected);
  assert.equal([...b.caveats].filter(x => /^Socketing a rune was not considered/.test(x)).length, 1); assert.equal(at(nothing - 1).reason, 'search-limited');
  // In a hurry the runes go first of all: they are worth no more than the second mark, and add more. The answer is the same where there is time.
  for (const [maxStates, plan] of [[all, full], [all - 1, b], [one, b], [two, b], [two - 1, c], [noRune - 1, d]]) { const timed = E.solvePlan(C, {maxStates, maxMs: 1e9}); assert.deepEqual(said(timed), said(plan), `${maxStates} items`); near(timed.expected, plan.expected); }
  // A caller that has the plan without runes already can ask for one with them (keepRunes): then they stay to the end, and there is a plan with them or none.
  const kept = more => { const p = E.solvePlan(C, {keepRunes: true, ...more}); return p.ok ? said(p) : [p.reason, p.detail]; }, none = size({maxMarks: 0}); for (const timed of [{}, {maxMs: 1e9}]) assert.deepEqual([all, all - 1, one, one - 1, none, none - 1].map(maxStates => kept({maxStates, ...timed})), [[2, false], [1, false], [1, false], [0, false], [0, false], ['search-limited', 'positions']]);
});

test('the time for one craft is shared: every further search gets a part of what is left, and the solving has some too', () => {
  // A clock that moves on by one every time that somebody looks at it (the listing does after every 128 items).
  const run = (maxMs, {E, C} = armour({runes: true, prices: {[OMEN]: undefined}})) => { const X = E.context, graph = X.solverGraph, solve = X.solverSolve, log = []; let t = 0; const now = () => t++;
    X.solverGraph = (c, opts) => { if (opts.count) return graph(c, opts); const from = t, G = graph(c, opts); log.push({what: 'list', from, to: t, limited: G.limited, runes: (c.runeSteps || []).length, marks: G.marksPerItem, abyss: G.abyss}); return G; };
    X.solverSolve = (G, p, opts) => { const from = t, S = solve(G, p, opts); log.push({what: 'solve', from, to: t, maxMs: opts.maxMs}); return S; };
    const plan = E.solvePlan(C, {maxMs, now}); return {plan, log, end: t}; };
  const whole = armour({runes: true, prices: {[OMEN]: undefined}}), best = whole.E.solvePlan(whole.C), looks = whole.E.solverGraph(whole.C).positions / 128; assert.ok(looks > 60);
  // Not time enough to list everything: that used to be the end of it, with no plan. It has 45 in 100 for it, but it is far too large for that,
  // and is given up as soon as its pace is known; then comes the search without the runes, with the same answer.
  const {plan, log, end} = run(60), lists = log.filter(x => x.what === 'list'), first = log.find(x => x.what === 'solve'); assert.ok(plan.ok, plan.reason); near(plan.expected, best.expected); assert.deepEqual([plan.marksPerItem, plan.runesDropped, plan.converged], [2, true, true]);
  assert.deepEqual(lists.map(x => [x.limited, x.runes, x.marks]), [['size', 2, 2], [false, 0, 2]]); assert.ok(lists[0].to - lists[0].from <= 0.2 * 60, JSON.stringify(lists)); assert.ok(first.maxMs >= 0.5 * 60, JSON.stringify(first)); assert.ok(end < 0.8 * 60, `${end} looks at the clock`);
  // The whole of it takes some 70 looks. Where there is time for them it is not given up; where there is time for two thirds of them, it is before half are done.
  { const long = run(200), near_ = run(100), l = near_.log.filter(x => x.what === 'list'); assert.deepEqual([long.plan.marksPerItem, !!long.plan.runesDropped, long.log.filter(x => x.what === 'list').length], [2, false, 1]); assert.equal(l[0].limited, 'size'); assert.ok(l[0].to - l[0].from < 0.5 * looks, JSON.stringify(l)); }
  // However little there is: no search gets more than is left but for the last one, which has three tenths of the whole; and what comes of
  // it is a plan that ends, or none.
  let plans = 0, none = 0; for (let maxMs = 4; maxMs <= 120; maxMs += 4) { const r = run(maxMs), l = r.log.filter(x => x.what === 'list'); l.forEach((x, i) => assert.ok(x.to - x.from <= Math.max(0.3 * maxMs, (i === l.length - 1 ? 1 : 0.45) * (maxMs - x.from)) + 4, `${maxMs}: ${JSON.stringify(l)}`)); if (r.plan.ok) { plans++; assert.ok(r.plan.solution.certain && r.plan.expected >= best.expected * (1 - 1e-9)); assert.ok(r.end <= 1.6 * maxMs + 12, `${maxMs}: ${r.end}`); } else { none++; assert.deepEqual([r.plan.reason, r.plan.detail], ['search-limited', 'time']); } }
  assert.ok(plans > 15 && none > 0, `${plans} plans, ${none} without one`);
  // Where the time ran out on a smaller search as well, the next one is the smallest: no mark and no Essence of the Abyss, though the one with
  // the essence and no mark would come before it.
  const ring = () => { const E = createEngine(), base = baseNamed(E, 'Ring'), tools = E.markToolsFor(base), of = (name, tier) => E.flatten(base.mods.find(m => m.name === name && !m.des && !m.essOnly), tier), des = base.mods.find(m => m.des && m.type === 'suffix'); setPrices(E, {...MARKETS.CHEAP_OMENS, [OMEN]: undefined, 'Essence of the Abyss': 5, [tools.plain]: 2, [tools.greater]: 2, [tools.perfect]: 10, [tools.upgrading]: 10}); return {E, C: Object.assign(E.planContext(base, [of('+# to maximum Life', 1)], [of('+# to maximum Mana', 8)], [E.flatten(des, 0)], 82, 'rare', 'finish', {leftovers: true, startPrice: 300, desChance: 0.4}), {league: 'challenge'})}; };
  // (That is where two searches were thought to fit and did not: here the count says that there is next to nothing in them.)
  const blind = ring(); blind.E.context.solverSize = () => ({items: 1, work: 1}); const short = run(60, blind).log.filter(x => x.what === 'list'); assert.deepEqual(short.slice(0, 2).map(x => [x.limited, x.marks, x.abyss]), [['time', 2, true], ['time', 1, true]]); assert.deepEqual([short.length, short[2].marks, short[2].abyss], [3, 0, false]);
  // By its real count one that takes too long is passed over, at the pace of the one before: no time is lost on it. So with more time the ring
  // gets the first of them that fits: no mark and no Essence of the Abyss, the essence, a mark as well, two marks.
  const tried = maxMs => { const {E, C} = ring(), X = E.context, graph = X.solverGraph, order = []; let t = 0; X.solverGraph = (c, opts) => { order.push(opts.count ? 'count' : `${opts.maxMarks == null ? 2 : opts.maxMarks} ${opts.abyss !== false}`); return graph(c, opts); }; const plan = E.solvePlan(C, {maxMs, now: () => t++}); assert.ok(plan.ok, `${maxMs}: ${plan.reason}`); return [order.join(', '), plan.expected]; };
  const got = [40, 68, 100, 200].map(tried); assert.deepEqual(got.map(x => x[0]), ['2 true, count, count, 0 false', '2 true, count, count, 0 true', '2 true, count, 1 true', '2 true']); got.slice(1).forEach(([, ex], k) => assert.ok(ex < got[k][1], JSON.stringify(got)));
  // And three tenths of the whole time are for the smallest, also when less than that is left: here the first search took 90 of 100.
  { const {E, C} = armour({prices: {[OMEN]: undefined}}), X = E.context, graph = X.solverGraph; let t = 0; const asked = []; X.solverGraph = (c, opts) => { if (!t) { t = 90; return {limited: 'time', positions: 1, marksPerItem: 1, abyss: null}; } asked.push(opts.maxMs({marksPerItem: 0, abyss: null})); return graph(c, {...opts, maxMs: 0}); }; const plan = E.solvePlan(C, {maxMs: 100, now: () => t}); assert.deepEqual([plan.ok, plan.marksPerItem, asked], [true, 0, [30]]); }
});

test('the rounds after the first plan are quick, and it gets some of them when the time is over', () => {
  const {E, C} = armour(), G = E.solverGraph(C), best = E.solverSolve(G, null, {}); assert.ok(best.rounds > 4);
  // The first look at the clock is at the start, the second after the first plan, which took 1,000; every round after that takes 10.
  const clock = () => { let n = 0; return () => n++ === 0 ? 0 : 1000 + 10 * (n - 2); }, cut = E.solverSolve(G, null, {maxMs: 1, now: clock()}), more = E.solverSolve(G, null, {maxMs: 1, now: clock(), grace: 0.3}); assert.deepEqual([cut.rounds, cut.converged], [1, false]);
  assert.ok(cut.expected > 1.05 * best.expected, 'the first plan is a poor one'); assert.ok(more.rounds > 4 && more.converged); near(more.expected, best.expected);
  // And as long as a round still makes the plan cheaper by a hundredth, it goes on for a while (more: so long in all), then not.
  const longer = E.solverSolve(G, null, {maxMs: 1, now: clock(), more: 1e6}), little = E.solverSolve(G, null, {maxMs: 1, now: clock(), more: 1015}); assert.ok(longer.rounds > 3 && longer.expected < 1.1 * best.expected, `${longer.rounds} rounds, ${longer.expected} and ${best.expected}`); assert.ok(longer.rounds <= best.rounds); assert.deepEqual([little.rounds, little.converged], [3, false]); assert.ok(little.expected <= cut.expected && little.expected >= longer.expected);
  // So in a whole plan: time enough to list the items, and none left after the first plan, which takes 1,000 here.
  const X = E.context, first = X.solverFirstPlan; let t = 0; X.solverFirstPlan = (...a) => { t += 1000; return first(...a); }; try { const plan = E.solvePlan(C, {maxMs: 500, now: () => t, levels: false}); assert.ok(plan.converged); near(plan.expected, best.expected); } finally { X.solverFirstPlan = first; }
});

test('on a jewel every modifier has the same level: the omen does nothing there, and the plan is proven as it is without a price for it', () => {
  const jewel = omen => { const E = createEngine(); setPrices(E, {...MARKETS.CHEAP_OMENS, [OMEN]: omen}); const base = baseNamed(E, 'Ruby'), own = base.mods.filter(m => !m.des && !m.essOnly), [p, s] = ['prefix', 'suffix'].map(x => own.filter(m => m.type === x)), flat = m => E.flatten(m, 0); return {E, base, C: Object.assign(E.planContext(base, [flat(p[0])], [flat(p[1]), flat(s[0])], [flat(s[1])], 82, 'rare', 'finish', {leftovers: false, startPrice: 200}), {league: 'challenge'})}; };
  const {E, base, C} = jewel(5), plan = E.solvePlan(C), other = jewel(undefined), plain = other.E.solvePlan(other.C); assert.deepEqual([...new Set(base.mods.filter(m => !m.des).flatMap(m => m.tiers.map(t => t.ilvl)))], [1]);
  // By the rules: with the omen the orb takes any of the four, as it does without.
  const st = E.craftStart(C), chaos = whittle => E.craftMenu(C).find(a => a.kind === 'chaos' && a.orb === 'chaos' && (whittle ? a.removal === 'whittle' : a.removal === 'any')), goes = a => { const m = {}; for (const o of E.craftOutcomes(C, st, a)) m[o.removed.name] = (m[o.removed.name] || 0) + o.p; return Object.entries(m).map(([k, v]) => [k, v.toFixed(9)]).sort(); }; assert.deepEqual(goes(chaos(true)), goes(chaos(false))); assert.equal(goes(chaos(true)).length, 3);
  near(plan.expected, plain.expected); assert.deepEqual([plan.whittling, plan.provenCheapest, plan.converged], [null, true, true]); assert.deepEqual([...plan.leftOut], [...plain.leftOut]); assert.ok(!plain.leftOut.includes(OMEN), 'and nobody is asked for its price');
  // Elsewhere it is a step, and is named where it has no price.
  const a = armour({prices: {[OMEN]: undefined}}); assert.ok(a.E.solvePlan(a.C).leftOut.includes(OMEN));
  // Also where everything that can roll has one level, and only a modifier of the starting item another: one to keep, above the item's own
  // level. The omen never takes it, so all goes well for certain, for less than a tenth.
  const ring = level => { const F = createEngine(), odd = madeUpBase('Ring', [['p0', 'prefix', [[10, 100]]], ['p1', 'prefix', [[10, 100]]], ['s0', 'suffix', [[10, 100]]], ['s1', 'suffix', [[10, 100]]], ['K', 'suffix', [[level, 100]]], ['W', 'prefix', [[10, 100]]]]), of = (id, x) => Object.assign(F.flatten(odd.mods.find(m => m.id === id), 0), x || {}); setPrices(F, {'Exalted Orb': 1, 'Chaos Orb': 1, 'Orb of Annulment': 5, [OMEN]: 0.5}, {}); return F.solvePlan(Object.assign(F.planContext(odd, [of('K', {crafted: true})], [of('p0')], [of('W')], 40, 'rare', 'finish', {leftovers: true, startPrice: 50}), {league: 'challenge'})); };
  const high = ring(60), same = ring(10); assert.ok(high.tools.includes(OMEN) && high.expected < 0.1 * same.expected, `${high.expected} against ${same.expected}`); assert.equal(same.whittling, null);
});

test('"proven" and "none below" hold by the averages the planner goes by, and every plan says so', () => {
  const {E, C} = armour(), plan = E.solvePlan(C), notes = [...plan.caveats]; assert.equal(notes.filter(c => /That no plan is cheaper, or none below some cost, holds by this average too/.test(c)).length, 1); assert.equal(notes.filter(c => /, but none below [\d,.]+ ex by the planner's averages: /.test(c)).length, 1);
});
