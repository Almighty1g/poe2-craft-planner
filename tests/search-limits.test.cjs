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
  const E = createEngine(), base = baseNamed(E, 'Body Armour (DEX)'), tools = E.markToolsFor(base), flat = (name, level) => { const m = base.mods.find(x => x.name === name && !x.des && !x.essOnly && !x.blood && !x.tree); return E.flatten(m, m.tiers.findIndex(t => t.ilvl === level)); };
  setPrices(E, {...MARKETS.CHEAP_OMENS, [OMEN]: 5, [tools.plain]: 2, [tools.greater]: 2, [tools.perfect]: 10, [tools.upgrading]: 10, "Serle's Triumph": 60, "Astrid's Creativity": 60, "Artificer's Orb": 1, ...prices});
  const C = Object.assign(E.planContext(base, [], [flat('+# to Evasion Rating', 8), flat('# to # Physical Thorns damage', 1)], [flat('# Life Regeneration per second', 11), flat('Gain Deflection Rating equal to #% of Evasion Rating', 1)], 12, 'rare', 'finish', {leftovers: false, startPrice: 500, runeSteps: runes}), {league: 'challenge'});
  return {E, C, size: opts => E.solverGraph(C, opts).positions};
}
const LIMIT = /none below|not below/;

// The same armour without a price for any Forgemark currency: no mark is a step of its search.
const NO_MARKS = {'Scarlet Hide': undefined, 'Incurable Hide': undefined, 'Undying Hide': undefined, 'Sanguar Thread': undefined};

test('a lower limit is stated only where the search had every tool and no limit of its own: none where something was left out for size, and none where the search placed fewer Forgemarks than an item can carry', () => {
  const {E, C, size} = armour(), full = E.solvePlan(C), none = size({maxMarks: 0}), one = size({maxMarks: 1}); assert.ok(full.ok && full.converged && full.marksPerItem === 7 && none < one && one < size({maxMarks: 2}) && size({maxMarks: 2}) < size({}));
  // With Forgemarks as steps the search places as many per item as is cheapest (seven: what this armour holds with a rune's suffix). No
  // limit of its own is in force. But it puts none on a wanted modifier, which the rules allow (marksUntried), so no lower limit is stated.
  assert.deepEqual([full.marksLimited, full.whittling.atBest, full.least, full.provenCheapest, [...full.marksUntried]], [undefined, null, null, false, ['Forgemark']]); assert.equal([...full.caveats].filter(c => LIMIT.test(c)).length, 1, 'only the one that says what the claim rests on');
  assert.ok([...full.caveats].some(c => /The game sets no limit on Forgemarks, and neither does the planner: a plan puts as many on one item as is cheapest\./.test(c)));
  // Where the search placed two per item at most (here on request; else for want of room), a plan with more could cost less than any limit
  // that search can give: none is stated, and the plan is not called the cheapest.
  { const two = E.solvePlan(C, {maxMarks: 2}); assert.deepEqual([two.marksPerItem, two.marksLimited, two.provenCheapest, two.least, two.whittling.atBest], [2, 2, false, null, null]); assert.ok(two.expected >= full.expected * (1 - 1e-9)); assert.equal([...two.caveats].filter(c => LIMIT.test(c)).length, 1, 'only the sentence that says what such a claim rests on');
    assert.ok([...two.caveats].some(c => /The game sets no limit on Forgemarks\. This search placed two Forgemarks per item at most\. A plan with more of them on one item can be cheaper, so this one is not called the cheapest\./.test(c))); }
  // Without a price for them no mark is a step: the limit is stated.
  const priceless = armour({prices: NO_MARKS}), bare = priceless.E.solvePlan(priceless.C);
  assert.ok(bare.whittling.atBest != null && bare.whittling.atBest < bare.expected && bare.marksPerItem === null && bare.marksLimited === undefined); assert.equal([...bare.caveats].filter(c => LIMIT.test(c)).length, 2, 'the sentence on the omen, and the one that says what the claim rests on');
  // The bound of the search without marks: a limit for plans without them, and far above the plan with one.
  const G = E.solverGraph(C, {maxMarks: 0}), without = E.context.solverWhittleBound(G, E.solverSolve(G, null, {}), {}).least; assert.ok(without > 1.3 * full.expected, `${without} against ${full.expected}`);
  for (const [opts, marks] of [[{maxStates: one - 1}, 0], [{maxStates: one}, 1], [{maxMarks: 0}, 0]]) { const plan = E.solvePlan(C, opts); assert.deepEqual([plan.ok, plan.marksPerItem, plan.provenCheapest, plan.whittling.atBest], [true, marks, false, null]); assert.ok(![...plan.caveats].some(c => /^(With|Omen of|For the) .*Whittling.*(none|not) below/.test(c)), JSON.stringify(plan.caveats)); }
  // The same for runes left out for size, and for Essence of the Abyss.
  const x = armour({runes: true, prices: NO_MARKS}), plain = armour({prices: NO_MARKS}), tight = x.E.solvePlan(x.C, {maxStates: plain.size({})}), room = x.E.solvePlan(x.C);
  assert.deepEqual([tight.runesDropped, tight.whittling.atBest, tight.provenCheapest], [true, null, false]); assert.ok(room.whittling.atBest != null && !room.runesDropped);
  const ring = (() => { const F = createEngine(), base = baseNamed(F, 'Ring'), of = (name, tier) => F.flatten(base.mods.find(m => m.name === name && !m.des && !m.essOnly && !m.blood && !m.tree), tier), des = base.mods.find(m => m.des && m.type === 'suffix' && !m.faction) || base.mods.find(m => m.des && m.type === 'suffix'); setPrices(F, {...MARKETS.CHEAP_OMENS, [OMEN]: 2, 'Essence of the Abyss': 5}); return {F, C: Object.assign(F.planContext(base, [of('+# to maximum Life', 1)], [of('+# to maximum Mana', 8)], [F.flatten(des, 0)], 82, 'rare', 'finish', {leftovers: true, startPrice: 300, desChance: 0.4}), {league: 'challenge'})}; })();
  const more = ring.F.solverGraph(ring.C).positions, less = ring.F.solvePlan(ring.C, {maxStates: more - 1}), all = ring.F.solvePlan(ring.C); assert.deepEqual([all.abyss, less.abyss, less.whittling && less.whittling.atBest, less.provenCheapest], [true, false, null, false]);
});

test('what goes first when the search grows too large: a rune that is not needed, then the Forgemarks beyond two per item, then the second, then the last one', () => {
  const off = {prices: {[OMEN]: undefined}}, {E, C, size} = armour({runes: true, ...off}), bare = armour(off), full = E.solvePlan(C), said = plan => [plan.marksPerItem, !!plan.runesDropped]; assert.deepEqual(said(full), [7, false]);
  const all = size({}), pair = size({maxMarks: 2}), plainAll = bare.size({}), plainPair = bare.size({maxMarks: 2}), noRune = bare.size({maxMarks: 1}), nothing = bare.size({maxMarks: 0}); assert.ok(all > pair && pair > plainAll && plainAll > plainPair && plainPair > noRune && noRune > nothing);
  // First the Forgemarks beyond two per item go, with the runes still in; then the runes, with every mark again (a third mark is taken to be worth less than the runes, and
  // both together more); then the marks beyond two, the second, and the last. On this armour two marks are all that the plan has a use for, and the runes none: only
  // without any mark does it cost more, three times as much.
  const at = (maxStates, more) => E.solvePlan(C, {maxStates, ...more}), a = at(all - 1), b = at(pair - 1), c = at(plainAll - 1), d = at(plainPair - 1), e = at(noRune - 1);
  assert.deepEqual([said(at(all)), said(a), said(at(pair)), said(b), said(at(plainAll)), said(c), said(at(plainPair)), said(d), said(at(noRune)), said(e), said(at(nothing))], [[7, false], [2, false], [2, false], [7, true], [7, true], [2, true], [2, true], [1, true], [1, true], [0, true], [0, true]]);
  for (const plan of [a, b, c, d]) near(plan.expected, full.expected); assert.ok(e.expected > 2 * full.expected);
  // Which limit was in force is said, and such a plan is not called the cheapest; with every mark and no rune it is the runes that are named.
  assert.deepEqual([full, a, b, c, d].map(plan => plan.marksLimited), [undefined, 2, undefined, 2, 1]); for (const plan of [a, c, d]) { assert.equal(plan.provenCheapest, false); assert.ok([...plan.caveats].some(x => new RegExp(`This search placed ${plan.marksLimited === 1 ? 'one Forgemark' : 'two Forgemarks'} per item at most`).test(x))); }
  assert.equal([...b.caveats].filter(x => /^Socketing a rune was not considered/.test(x)).length, 1); assert.equal(at(nothing - 1).reason, 'search-limited');
  // The same with a limit of time that is far away.
  for (const [maxStates, plan] of [[all, full], [all - 1, a], [pair - 1, b], [plainAll - 1, c], [plainPair - 1, d], [noRune - 1, e]]) { const timed = at(maxStates, {maxMs: 1e9}); assert.deepEqual(said(timed), said(plan), `${maxStates} items`); near(timed.expected, plan.expected); }
});

// The searches that a plan is made from, on a clock that moves on by one every time that somebody looks at it (the listing does after every 128 items).
// (The searches alone. simple: false, for the solving for a simpler plan comes after them, tests/simple-plan.test.cjs; and so does the one for what fixing an item would cost, solverGoOnWork.)
function watched({E, C}, options, size) {
  const X = E.context, list = X.solverGraphWork, solve = X.solverSolveWork, fix = X.solverGoOnWork, log = []; let t = 0, fixing = false; if (size) X.solverSize = size;
  X.solverGoOnWork = function* (...a) { fixing = true; try { return yield* fix(...a); } finally { fixing = false; } };
  X.solverGraphWork = function* (c, opts) { if (opts.count) return yield* list(c, opts); const from = t, G = yield* list(c, opts); log.push({what: 'list', from, to: t, limited: G.limited, runes: (c.runeSteps || []).length, marks: G.marksPerItem, abyss: G.abyss, items: G.positions}); return G; };
  X.solverSolveWork = function* (G, p, opts) { const from = t, S = yield* solve(G, p, opts); if (!fixing) log.push({what: 'solve', from, to: t, items: G.positions, expected: S.expected, begun: !!opts.from}); return S; };
  const plan = E.solvePlan(C, {now: () => t++, simple: false, ...options}); return {plan, log, lists: log.filter(x => x.what === 'list'), end: t};
}

test('the smallest search comes first, and no plan costs more than its plan: whatever the time, and also where a larger search does not get done', () => {
  const off = {prices: {[OMEN]: undefined}}, make = () => armour({runes: true, ...off}), {E, C} = make(), best = E.solvePlan(C, {simple: false}), least = watched(make(), {}).log.find(x => x.what === 'solve').expected; assert.ok(least > 2 * best.expected);
  // No limit: the smallest, then everything at once. The second search begins with the plan of the first.
  { const {lists, log, plan} = watched(make(), {}); assert.deepEqual(lists.map(x => [x.limited, x.runes, x.marks]), [[false, 0, 0], [false, 2, 7]]); assert.deepEqual(log.filter(x => x.what === 'solve').map(x => x.begun), [false, true]); near(plan.expected, best.expected); }
  // A limit of time: whatever is begun after the smallest one is a search that its count and pace say there is time for, so nearly all of them get done. The more time, the more is in it.
  const seen = new Set(), at = {}; let plans = 0, none = 0, given = 0; for (let maxMs = 4; maxMs <= 400; maxMs += maxMs < 60 ? 4 : 20) {
    const {plan, lists, log, end} = watched(make(), {maxMs}); if (!plan.ok) { none++; assert.deepEqual([plan.reason, plan.detail], ['search-limited', 'time']); continue; } plans++;
    assert.deepEqual([lists[0].runes, lists[0].marks], [0, 0], `${maxMs}`); assert.ok(plan.solution.certain && plan.expected <= log.find(x => x.what === 'solve').expected * (1 + 1e-9) && plan.expected >= best.expected * (1 - 1e-9), `${maxMs}: ${plan.expected}`); assert.ok(end <= 1.6 * maxMs + 14, `${maxMs}: ${end}`); given += lists.filter(x => x.limited).length; const what = `${plan.marksPerItem} ${!!plan.runesDropped}`; seen.add(what); at[maxMs] = what; }
  assert.ok(plans > 20 && none > 0 && given <= 3, `${plans} plans, ${none} without one, ${given} given up`); assert.equal(at[400], '7 false'); assert.ok(seen.has('0 true') && seen.has('7 true'), [...seen].join());
  // One that was thought to fit and does not (here every count says that there is next to nothing in a search): it costs its time, but the plan of the smallest stays.
  let lost = 0, got = 0; for (let maxMs = 26; maxMs <= 290; maxMs += 8) { const {plan, lists, log} = watched(make(), {maxMs}, () => ({items: 3000, work: 1})), own = log.find(x => x.what === 'solve').expected, late = lists.slice(1).filter(x => x.limited); assert.ok(plan.ok && plan.expected <= own * (1 + 1e-9), `${maxMs}`); assert.ok(late.length <= 2 && late.every(x => x.limited === 'time')); if (late.length && late.length === lists.length - 1) { lost++; near(plan.expected, own); assert.deepEqual([plan.marksPerItem, plan.runesDropped], [0, true]); } else if (lists.length > 1) { got++; assert.deepEqual([plan.marksPerItem, !!plan.runesDropped], [lists[lists.length - 1].marks, false]); near(plan.expected, best.expected); } }
  // (lost: the search with every mark was begun and not done, and then the one with two per item; got: with more time the largest was done.)
  assert.ok(lost > 5 && got > 0, `${lost} with nothing but the smallest, ${got} with a larger one that was done`);
  // And where the smallest itself is too large there is no plan. A small craft is searched with everything at once.
  assert.deepEqual([E.solvePlan(C, {maxStates: 50}).reason, watched(make(), {maxMs: 3}).lists.length], ['search-limited', 1]); { const x = armour(off), few = watched(x, {}, () => ({items: 2000, work: 2000})); assert.deepEqual(few.lists.map(x => x.marks), [7]); }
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
  const jewel = omen => { const E = createEngine(); setPrices(E, {...MARKETS.CHEAP_OMENS, [OMEN]: omen}); const base = baseNamed(E, 'Ruby'), own = base.mods.filter(m => !m.des && !m.essOnly && !m.blood && !m.tree), [p, s] = ['prefix', 'suffix'].map(x => own.filter(m => m.type === x)), flat = m => E.flatten(m, 0); return {E, base, C: Object.assign(E.planContext(base, [flat(p[0])], [flat(p[1]), flat(s[0])], [flat(s[1])], 82, 'rare', 'finish', {leftovers: false, startPrice: 200}), {league: 'challenge'})}; };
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
  const {E, C} = armour({prices: NO_MARKS}), plan = E.solvePlan(C), notes = [...plan.caveats]; assert.equal(notes.filter(c => /That no plan is cheaper, or none below some cost, holds by this average too/.test(c)).length, 1); assert.equal(notes.filter(c => /, but none below [\d,.]+ ex by the planner's averages: /.test(c)).length, 1);
});
