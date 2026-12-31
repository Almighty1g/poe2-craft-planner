'use strict';
// Omen of Whittling in the search: "your next Chaos Orb will remove the lowest level modifier". What counts is the level of
// the modifier, not its tier (players' reports). The rule functions and the checker know the step from the start
// (tests/common-orbs.test.cjs, tests/rules-checker.test.cjs); here it is a step of the order worked out per craft.
//
// The search uses it where the lowest of the modifiers that can be removed is an unwanted one, for certain. So the search with
// levels adds a note to every item that has unwanted modifiers: how their levels compare with those of the wanted ones. A note
// never forgets what an item has shown before: a plan that can forget a level goes on hoping. That takes more items, and the
// search is only made where a bound says that the omen can save something.
const test = require('node:test');
const assert = require('node:assert/strict');
const {createEngine, planItem} = require('../engine.cjs');
const {prng, pick, randomStart} = require('./support/random-crafts.cjs');
const {setPrices} = require('./support/fixed-prices.cjs');
const {MARKETS} = require('./support/markets.cjs');
const {leastFound, flatOf, stepsAt, leadsTo, checkListedSteps, agreesWithPlan, foreseen, madeUpBase, onFullItems} = require('./support/solver-kit.cjs');

// POE2_CHECK_SEED=n runs the random parts on other crafts (used for the verification rounds).
const SHIFT = Number(process.env.POE2_CHECK_SEED || 0) * 1000003;
const GUARD = {maxMs: 60000};
const agrees = (expected, sim) => Math.abs(sim.mean - expected) <= 4 * sim.standardError + 0.02 * expected;
const near = (a, b, why, within = 1e-9) => assert.ok(Math.abs(a - b) < within * Math.max(1, Math.abs(b)), `${why || ''}: ${a} against ${b}`);
const baseNamed = (E, name) => Object.values(E.BASES).find(b => b.name === name);
const ordinary = (base, name) => base.mods.find(m => m.name === name && !m.des && !m.essOnly && !m.blood && !m.tree);
const rare = mods => ({rarity: 'rare', mods, corrupted: false, sanctified: false, mirrored: false});
const OMEN = 'Omen of Whittling', LIFE = '+# to maximum Life', MANA = '+# to maximum Mana', FIRE = '+#% to Fire Resistance', COLD = '+#% to Cold Resistance', STORM = '+#% to Lightning Resistance';
const whittles = a => a.kind === 'chaos' && a.removal === 'whittle', uses = plan => plan.tools.includes(OMEN);
// The search with levels of a craft (lines: at most so many of them).
const withLevels = (E, C, opts = {}) => { const G = E.solverGraph(C), H = E.context.solverLevelGraph(G, {maxStates: 200000, ...opts}); assert.equal(H.limited, false); return {G, H, M: H.M}; };

// A Rare ring with Fire Resistance T1 (modifier level 82) to keep and an unwanted modifier (a Mana of level 1, or another
// one); Cold Resistance T3 or better wanted, nothing else on the finished ring. Another ring like it costs a lot.
// The price of the omen at which the plan for the ring below just does without it: what the omen could save is then less than one part in
// a hundred. (2,000 ex before patch 1.0.1. Since then the four kinds of damage and Cast Speed weigh more on a ring, the ring costs more to
// make, and the omen pays up to a higher price.)
const DEAR = 2200;
function ringCraft(prices = {}, {junk = [MANA, 8], again = 20000, cold = 2, level = 82, ...opts} = {}) {
  const E = createEngine(); setPrices(E, {...MARKETS.LIVE_LIKE, [OMEN]: 1161.5, 'Chaos Orb': 12.1, ...prices}); const ring = baseNamed(E, 'Ring'), flat = (name, tier) => E.flatten(ordinary(ring, name), tier);
  const C = Object.assign(E.planContext(ring, [flat(FIRE, 0)], [flat(...junk)], [flat(COLD, cold)], level, 'rare', 'finish', {leftovers: false, startPrice: again, ...opts}), {league: 'challenge'});
  return {E, C, ring, plan: more => E.solvePlan(C, more)};
}
// A ring with three wanted modifiers of four different levels in all, and one to remove: the larger craft of several tests.
function largeRing(prices = {}) {
  const E = createEngine(); setPrices(E, {...MARKETS.LIVE_LIKE, [OMEN]: 300, ...prices}); const ring = baseNamed(E, 'Ring'), flat = (name, tier) => E.flatten(ordinary(ring, name), tier);
  return {E, ring, C: Object.assign(E.planContext(ring, [flat(LIFE, 0), flat(MANA, 0), flat(FIRE, 0)], [flat(STORM, 6)], [flat(COLD, 1)], 82, 'rare', 'finish', {leftovers: true, startPrice: 4000}), {league: 'challenge'})};
}

// ---------- the notes ----------

test('an item says how the levels of its unwanted modifiers compare with those of the wanted ones that can be removed', () => {
  const {E, C, ring} = ringCraft(), {G, H, M} = withLevels(E, C), X = E.context, level = (name, tier) => ordinary(ring, name).tiers[tier].ilvl;
  // The lines: Cold Resistance at its worst tier that is good enough, and Fire Resistance T1.
  assert.deepEqual([...M.lines], [level(COLD, 2), level(FIRE, 0)]); assert.deepEqual([...M.T].map(t => [t.name, t.line]).sort(), [[E.flatten(ordinary(ring, COLD), 2).name, 1], [E.flatten(ordinary(ring, FIRE), 0).name, 2]].sort());
  // Rings with the wanted modifiers on, off or fractured and one to four others, drawn at random; what the note says is worked out
  // here again from the levels: the class of one or two unwanted modifiers whatever else is on the ring; of more of them the class of
  // the lowest, and how many are below each wanted modifier on the ring that can be removed.
  const R = prng(31 + SHIFT), at = (name, tier, extra) => E.sMod(ordinary(ring, name), tier, extra), wanted = [[], [at(FIRE, 0)], [at(COLD, 0)], [at(FIRE, 0), at(COLD, 2)], [at(FIRE, 0, {fractured: true})], [at(FIRE, 0), at(COLD, 1, {fractured: true})]];
  const pool = ring.mods.filter(m => !m.des && !m.essOnly && !m.blood && !m.tree && ![FIRE, COLD].includes(m.name)).concat([ordinary(ring, COLD)]), says = mods => X.solverNoteData(M, X.solverPosition(M, rare(mods))), kinds = {}, texts = new Map(), datas = new Map(); let read = 0, open = 0;
  while (read < 4000) {
    const on = pick(R, wanted), others = []; for (let n = 1 + Math.floor(R() * 4), k = 0; k < 20 && others.length < n; k++) { const m = pick(R, pool), tiers = m.tiers.map((t, i) => i).filter(i => m.tiers[i].ilvl <= 82 && (m.name !== COLD || i > 2)), o = E.sMod(m, pick(R, R() < 0.5 ? tiers.slice(0, 2) : tiers)); if (![...on, ...others].some(x => x.groups.some(g => o.groups.includes(g)))) others.push(o); }
    const mods = [...on, ...others]; if (E.simStateError(rare(mods), C.cap) || E.solverPosition(M, rare(mods)) === 'dead') continue; read++;
    const lvl = m => X.modLevel(C, m), held = [...new Set(on.filter(m => !m.fractured).map(m => level(m.name.includes('Fire') ? FIRE : COLD, m.name.includes('Fire') ? 0 : 2)))].sort((a, b) => a - b), lines = [...M.lines], limit = held.length ? held[0] : Infinity, low = others.filter(m => lvl(m) < limit);
    const range = m => ({from: Math.max(0, ...lines.filter(l => l <= lvl(m))) || null, below: lines.find(l => l > lvl(m)) || null});
    // (The Mana of the starting ring is followed by name; a Cold Resistance that is too low is in the way of the wanted one.)
    const what = m => m.id === ordinary(ring, MANA).id ? ordinary(ring, MANA).name : m.id === ordinary(ring, COLD).id ? `a modifier that blocks ${E.flatten(ordinary(ring, COLD), 2).name}` : 'another ' + m.type, d = says(mods), text = X.solverNoteText(M, E.solverPosition(M, rare(mods))), why = mods.map(m => `${m.name} ${lvl(m)}`).join(' | ');
    // What the omen would take: the lowest one, or every kind that has one in the same class.
    const least = others.reduce((a, b) => lvl(b) < lvl(a) ? b : a), first = others.filter(m => JSON.stringify(range(m)) === JSON.stringify(range(least)));
    assert.equal(d.of, others.length, why); assert.deepEqual([...d.lowest].map(x => x.what).sort(), [...new Set(first.map(what))].sort(), why); assert.deepEqual({...d.range}, range(least), why);
    if (others.length < 3) { const mine = others.map(m => JSON.stringify({side: m.type, what: what(m), ...range(m)})).sort(); assert.deepEqual([...d.mods].map(m => JSON.stringify(m)).sort(), mine, why); assert.equal(d.counts, undefined); }
    else {
      assert.equal(d.mods, undefined); assert.deepEqual([...d.counts].map(x => ({below: x.below, count: x.count})), held.map(l => ({below: l, count: others.filter(m => lvl(m) < l).length})), why);
      // By kind as well: another prefix, another suffix, one in the way, one to be removed.
      for (const x of d.counts) assert.deepEqual([...x.by].map(k => `${k.side} ${k.what}: ${k.count} of ${k.of}`).sort(), [...new Set(others.map(m => `${m.type} ${what(m)}`))].map(k => `${k}: ${others.filter(m => `${m.type} ${what(m)}` === k && lvl(m) < x.below).length} of ${others.filter(m => `${m.type} ${what(m)}` === k).length}`).sort(), why);
      if (held.length) assert.ok(text.startsWith(low.length === others.length ? `every unwanted modifier has a level below ${limit}` : low.length ? `${low.length} of ${others.length} unwanted modifiers ${low.length > 1 ? 'have' : 'has'} a level below ${limit}` : `no unwanted modifier has a level below ${limit}`), text); else assert.ok(text.startsWith('the lowest unwanted modifier '), text);
    }
    const kind = `${Math.min(3, others.length)}/${limit === Infinity ? 'none' : low.length ? 'low' : 'high'}`; kinds[kind] = (kinds[kind] || 0) + 1;
    // Two items that read the same, or have the same data, are the same item to the plan.
    const s = X.solverPosition(M, rare(mods)), key = E.solverKey(s), item = E.solverDescribe(M, s), data = key.split('~')[0] + JSON.stringify(d); if (/\(/.test(text) && d.counts && d.counts.some(x => x.count > 1 && x.count < others.length)) open++;
    for (const [map, says] of [[texts, item], [datas, data]]) { if (!map.has(says)) map.set(says, key); assert.equal(map.get(says), key, `${says}: two items`); }
  }
  assert.ok(open > 20, `${open} items on which it matters which modifiers are the low ones`);
  assert.ok(['1/none', '1/low', '1/high', '2/none', '2/low', '2/high', '3/none', '3/low', '3/high'].every(k => kinds[k] >= 10), JSON.stringify(kinds));
  // In words, for one and for two of them.
  const told = mods => X.solverNoteText(M, E.solverPosition(M, rare(mods)));
  assert.equal(told([at(FIRE, 0), at(MANA, 8)]), 'the unwanted prefix has a level below 60'); assert.equal(told([at(FIRE, 0), at(STORM, 1)]), 'the unwanted suffix has a level from 60 to 81'); assert.equal(told([at(COLD, 0), at(STORM, 1)]), 'the unwanted suffix has a level from 60 to 81');
  assert.equal(told([at(FIRE, 0), at(MANA, 8), at(STORM, 6)]), 'both unwanted modifiers have a level below 60'); assert.equal(told([at(FIRE, 0), at(MANA, 8), at(STORM, 0)]), 'the unwanted prefix has a level below 60, the unwanted suffix level 82 or higher'); assert.equal(told([at(FIRE, 0)]), '');
  const many = [at(MANA, 8), at(LIFE, 1), at(STORM, 1)]; assert.deepEqual(many.map(m => [X.modLevel(C, m) < 60, X.modLevel(C, m) < 82]), [[true, true], [true, true], [false, true]]);
  assert.equal(told([at(FIRE, 0), at(COLD, 0), ...many]), `2 of 3 unwanted modifiers have a level below 60 (another prefix, ${ordinary(ring, MANA).name}), all below 82; the lowest is another prefix or ${ordinary(ring, MANA).name}`); assert.equal(told([at(FIRE, 0), ...many]), `every unwanted modifier has a level below 82; the lowest has a level below 60 (another prefix or ${ordinary(ring, MANA).name})`); assert.equal(told(many), `the lowest unwanted modifier has a level below 60 (another prefix or ${ordinary(ring, MANA).name})`);
  // The search without levels knows nothing of it, and has no such step.
  assert.equal(G.M.lines, null); assert.ok(![...G.menu].some(whittles)); assert.ok([...H.menu].some(whittles)); assert.ok(H.positions > 2 * G.positions && H.positions < 15 * G.positions, `${G.positions} items, ${H.positions} with levels`);
});

test('all the levels of the wanted modifiers are lines; with fewer lines those with the least weight between them are held to the lower one; where a base has few levels every one of them is a line', () => {
  const {E, C, ring} = largeRing(), G = E.solverGraph(C), X = E.context, full = X.solverLines(G.M, 7), levels = [...full.T].map(t => X.modLevel(C, {id: t.id, ti: t.tier})), all = [...new Set(levels)].sort((a, b) => a - b);
  assert.equal(all.length, 4, all.join(', ')); assert.deepEqual([...full.lines], all); assert.equal(full.allLines, 4); assert.deepEqual([...full.T].map(t => full.lines[t.line - 1]), levels);
  const two = X.solverLines(G.M, 2); assert.equal(two.lines.length, 2); assert.equal(two.allLines, 4); assert.equal(two.lines[0], all[0], 'the lowest one stays: it is the limit of most items');
  [...two.T].forEach((t, i) => { const line = two.lines[t.line - 1]; assert.ok(line <= levels[i] && !two.lines.some(l => l <= levels[i] && l > line), `${t.name}: level ${levels[i]}, held to ${line}`); });
  // The weight between two neighbours, added up here again: every other choice of the second line keeps less apart.
  const between = (a, b) => ring.mods.filter(m => !m.des && !m.crafted).reduce((n, m) => n + m.tiers.filter(t => t.ilvl <= 82 && t.ilvl >= a && t.ilvl < b).reduce((q, t) => q + t.weight, 0), 0); const parts = all.slice(1).map((l, i) => between(all[i], l));
  assert.equal(two.lines[1], all[1 + parts.indexOf(Math.max(...parts))], `${all.join(', ')}: ${parts.join(', ')}`);
  // A ring of item level 20: its modifiers have 16 different levels at most, so each is a line, and an unwanted modifier shows its own.
  const low = m => m.tiers.findIndex(t => t.ilvl <= 20), at = name => E.flatten(ordinary(ring, name), low(ordinary(ring, name))), early = Object.assign(E.planContext(ring, [at(FIRE)], [at(MANA)], [at(COLD)], 20, 'rare', 'finish', {leftovers: true, startPrice: 50}), {league: 'challenge'}), every = [...new Set(ring.mods.filter(m => !m.des && !m.essOnly && !m.blood && !m.tree).flatMap(m => m.tiers.filter(t => t.weight > 0 && t.ilvl <= 20).map(t => t.ilvl)))].sort((a, b) => a - b);
  const few = X.solverLines(E.solverGraph(early).M, 7); assert.ok(every.length > 5 && every.length <= 16); assert.deepEqual([...few.lines], every); assert.ok(few.allLines < every.length); assert.equal(few.wanted, few.allLines); assert.equal(X.solverLines(E.solverGraph(early).M, 1).lines.length, 1, 'not where there is no room even for the lines of the wanted ones');
  const own = E.sMod(ordinary(ring, STORM), low(ordinary(ring, STORM))), told = X.solverNoteData(few, E.solverPosition(few, rare([at(FIRE), own]))).mods[0], next = every.find(l => l > X.modLevel(early, own)) || null; assert.deepEqual([told.from, told.below], [X.modLevel(early, own), next]);
  // The model of the first search is left as it was: its wanted modifiers have no lines.
  assert.equal(G.M.lines, null); assert.ok([...G.M.T].every(t => t.line === undefined));
});

test('what a step makes of a note is what the levels behind it make of it: every way they can lie, counted out', () => {
  const {E, C} = largeRing({'Orb of Annulment': 60}), {M} = withLevels(E, C), N = M.notes, {prior, draw, top} = M.lv, R = prng(77 + SHIFT); assert.equal(top, 5);
  const share = g => Array.from(prior(g).cls), add = (m, k, p) => m.set(k, (m.get(k) || 0) + p), same = (got, want, why) => { const a = new Map(); for (const [n, p] of got) add(a, n, p); const sum = [...want.values()].reduce((x, y) => x + y, 0); assert.deepEqual([...a.keys()].sort((x, y) => x - y), [...want.keys()].filter(k => want.get(k) > 0).sort((x, y) => x - y), why); for (const [k, p] of want) if (p > 0) near(a.get(k), p / sum, why); };
  // Kinds 0 and 1 are the other prefixes and suffixes, 2 and more the kinds of blockers; at most one of a kind of blocker is on an item.
  const kinds = [0, 1, ...M.btypes.map((b, k) => k + 2).filter(g => share(g).some(p => p > 0))], keys = {0: E.context.solverDrawKey(M, 'prefix', 0, 1, 1), 1: E.context.solverDrawKey(M, 'suffix', 1, 0, 2)}; let checked = 0;
  for (let round = 0; round < 60; round++) {
    const list = []; for (let n = 1 + Math.floor(R() * 4); list.length < n;) { const g = pick(R, kinds); if (g < 2 || !list.includes(g)) list.push(g); } list.sort((a, b) => a - b); const s = N.listOf(list), some = () => N.cutOf([1, 2, 3, 4].filter(() => R() < 0.4)), L = some(), L2 = some(), g = pick(R, list), why = `kinds ${list}, cut ${L.hi}`;
    // All ways: the class of each, with the chance that its kind gives it.
    let ways = [[[], 1]]; for (const k of list) ways = ways.flatMap(([c, p]) => share(k).flatMap((q, x) => q > 0 ? [[[...c, x], p * q]] : []));
    const by = new Map(); for (const [c, p] of ways) { const n = N.noteOf(s, c, L); if (!by.has(n)) by.set(n, []); by.get(n).push([c, p]); }
    const rest = N.without(s, g), key = keys[pick(R, [0, 1])], fresh = key === keys[0] ? 0 : 1, wider = N.withOne(s, fresh), put = (c, x) => { const at = wider.kinds.indexOf(fresh); return [...c.slice(0, at), x, ...c.slice(at)]; };
    for (const [note, list2] of by) {
      const classes = Array.from(N.fresh(s, note, key).cls); near(classes.reduce((a, b) => a + b, 0), 1, why, 1e-6); assert.ok(Array.from(draw(key).cls).every((q, x) => (q > 0) === (classes[x] > 0)), 'every class that can come by its weight is there');
      const moved = new Map(), gone = new Map(), best = new Map(), came = new Map(), taken = new Map();
      for (const [c, p] of list2) {
        add(moved, N.noteOf(s, c, L2), p);
        const mine = list.map((k, i) => k === g ? i : -1).filter(i => i >= 0), without = i => N.noteOf(rest, c.filter((_, j) => j !== i), L); for (const i of mine) add(gone, without(i), p / mine.length); add(best, without(mine.reduce((a, b) => c[b] > c[a] ? b : a)), p);
        classes.forEach((q, x) => { if (q > 0) add(came, N.noteOf(wider, put(c, x), L), p * q); });
        // The omen: one of those in the lowest class. Which kind of them it is, the levels inside the class decide (pick).
        const least = Math.min(...c); if (least <= L.limit) { const e = s.sorts.map(k => c.filter((x, i) => x === least && list[i] === k).length); N.pick(s, e, least).forEach((q, x) => { if (!(q > 0)) return; const i = c.findIndex((v, j) => v === least && list[j] === s.sorts[x]); add(taken, `${s.sorts[x]}/${N.noteOf(N.without(s, s.sorts[x]), c.filter((_, j) => j !== i), L)}`, p * q); }); }
      }
      same(N.move(s, note, L, L2), moved, `${why} to ${L2.hi}`); same(N.drop(s, note, g, false), gone, `${why}, one of kind ${g} goes`); same(N.drop(s, note, g, true), best, `${why}, the highest of kind ${g} goes`); same(N.add(s, note, fresh, key, L), came, `${why}, one of kind ${fresh} comes`);
      const omen = N.lowest(s, note, L), high = list2.every(([c]) => Math.min(...c) > L.limit); assert.equal(omen === null, high, `${why}: the omen only where the lowest is low`);
      if (omen) { const got = new Map(); for (const [p, k, n] of omen) add(got, `${k}/${n}`, p); const sum = [...taken.values()].reduce((a, b) => a + b, 0); assert.deepEqual([...got.keys()].sort(), [...taken.keys()].sort(), why); for (const [k, p] of taken) near(got.get(k), p / sum, `${why}, the omen: ${k}`); }
      checked++;
    }
  }
  assert.ok(checked > 400, `${checked} notes`);
  // Nothing an item has shown is forgotten. One or two unwanted modifiers keep their classes whatever comes or goes; of more of them the
  // class of the lowest stays, and how many lie below each wanted modifier that stays on the item.
  const three = N.listOf([0, 0, 1]), wide = N.cutOf([1, 3]), narrow = N.cutOf([3]), note = N.noteOf(three, [2, 4, 5], wide); assert.deepEqual([...N.move(N.listOf([0, 1]), N.noteOf(N.listOf([0, 1]), [5, 4], narrow), narrow, wide)].map(x => [...x]), [[N.noteOf(N.listOf([0, 1]), [5, 4], wide), 1]]);
  assert.deepEqual([...N.move(three, note, wide, narrow)].map(x => [...x]), [[N.noteOf(three, [2, 4, 5], narrow), 1]], 'the lower of the two wanted ones goes: the numbers below the other one are known'); for (const [n] of N.move(three, N.noteOf(three, [2, 4, 5], narrow), narrow, wide)) assert.equal(N.least(three, n), 2, 'and when it comes back the lowest one is still where it was');
  // One of the starting item's modifiers that are to be removed is most likely the very one it started with: a Lightning Resistance of level 13.
  const mine = M.btypes.findIndex(b => b.name === STORM); assert.ok(mine >= 0 && prior(mine + 2).cls[M.lv.classOf(13)] > 0.9);
  // Which of two in one class is the lower one: from their levels. By hand for the other prefixes and suffixes in the first class.
  const s = N.listOf([0, 1]), a = [...prior(0).at[1]], b = [...prior(1).at[1]]; let first = 0; for (const [l, p] of a) for (const [m, q] of b) first += p * q * (l < m ? 1 : l === m ? 0.5 : 0); near(N.pick(s, [1, 1], 1)[0], first);
});

// Every item of a small base with at most two unwanted modifiers, each of them on a side and a level that no other has (but for one pair
// of the same level; and a tier of the wanted suffix that is too low is of one kind with another modifier of its group, w0): there the note says all there is to know, and the chances of the search have to be the rules' own to the last one.
// The modifiers have very different weights. So the chance of a wanted one hangs on which others are on the item (with s0 on it, of weight
// 300, more than twice that with s1), and the average that the search without levels takes would be wrong on every item.
test('where a note tells the modifiers apart, every step has exactly the chances of the rules: what comes, what goes, and what the omen takes', () => {
  const E = createEngine(), base = madeUpBase('Ring', [['p0', 'prefix', [[8, 100]]], ['p1', 'prefix', [[20, 250]]], ['p2', 'prefix', [[31, 100]]], ['p3', 'prefix', [[66, 40]]], ['s0', 'suffix', [[14, 300]]], ['s1', 'suffix', [[20, 20]]], ['s2', 'suffix', [[52, 100]]], ['s3', 'suffix', [[75, 60]]], ['W0', 'suffix', [[70, 50], [40, 100], [37, 80], [3, 200]], {groups: ['w0']}], ['w0', 'suffix', [[58, 40], [33, 60]], {groups: ['w0']}], ['W1', 'prefix', [[60, 80]]]]), marks = E.markToolsFor(base), mod = id => base.mods.find(m => m.id === id), flat = (id, tier = 0) => E.flatten(mod(id), tier);
  setPrices(E, {'Exalted Orb': 1, [OMEN]: 2, 'Orb of Annulment': 5, 'Omen of Dextral Annulment': 3, 'Chaos Orb': 1, 'Greater Chaos Orb': 2, 'Omen of Sinistral Erasure': 3, 'Fracturing Orb': 60, [marks.plain]: 5, [marks.greater]: 9}, {}); const C = Object.assign(E.planContext(base, [flat('W1')], [flat('p2')], [flat('W0', 1)], 82, 'rare', 'finish', {leftovers: true, startPrice: 40}), {league: 'challenge'}), {H, M} = withLevels(E, C);
  const at = (id, tier = 0, extra) => E.sMod(mod(id), tier, extra), unwanted = [at('p0'), at('p1'), at('p2'), at('p3'), at('s0'), at('s1'), at('s2'), at('s3'), at('W0', 2), at('W0', 3), at('w0', 0), at('w0', 1)], wanted = [[], [at('W1')], [at('W0', 0)], [at('W0', 1), at('W1')], [at('W1', 0, {fractured: true})], [at('W0', 0, {fractured: true}), at('W1')]], kinds = {}; let items = 0;
  for (const on of wanted) for (let i = 0; i < unwanted.length; i++) for (let k = i; k < unwanted.length; k++) {
    const others = i === k ? [unwanted[i]] : [unwanted[i], unwanted[k]], st = rare([...on, ...others]); if (E.simStateError(st, C.cap)) continue; const s = E.solverPosition(M, st), n = s === 'dead' ? null : H.index.get(E.solverKey(s)); if (n == null || H.done[n]) continue; items++;
    for (const act of H.acts[n]) {
      // (A Forgemark goes on the modifier of its class with the highest level.)
      const step = H.menu[act.m], mark = step.kind === 'mark' ? E.context.solverMarkTarget(M, st, step.cls) : null, a = mark ? {...step, modId: mark.id} : step; if (['rebuy', 'restart', 'roll'].includes(a.kind)) continue; const want = new Map(), got = new Map(), add = (m, j, p) => m.set(j, (m.get(j) || 0) + p); act.to.forEach((j, x) => add(got, j, act.p[x]));
      for (const o of E.craftOutcomes(C, st, a)) { const u = E.solverPosition(M, E.craftResultState(st, o)); add(want, u === 'dead' ? H.index.get('dead') : H.index.get(E.solverKey(u)), o.p); }
      const why = `${E.solverStepText(a)} on ${st.mods.map(m => m.name).join(' | ')}`; for (const j of new Set([...want.keys(), ...got.keys()])) assert.ok(j != null && Math.abs((want.get(j) || 0) - (got.get(j) || 0)) < 1e-7, `${why}: ${E.solverDescribe(M, H.states[j])}, ${got.get(j)} in the search, ${want.get(j)} by the rules`); const kind = whittles(a) ? 'whittle' : a.kind; kinds[kind] = (kinds[kind] || 0) + 1;
    }
  }
  assert.ok(items > 100 && ['exalt', 'annul', 'chaos', 'whittle', 'mark'].every(k => kinds[k] >= 100) && kinds.fracture >= 5, `${items} items, ${JSON.stringify(kinds)}`);
});

// The same for a group with two modifiers: p3 and s4, one on either side, cannot be on one ring, nor can p1 and p5.
test('a new modifier is none that the ring keeps away: with p3 on it, whose group has a suffix as well, that suffix does not come', () => {
  const E = createEngine(), base = madeUpBase('Ring', [['p0', 'prefix', [[8, 100]]], ['p1', 'prefix', [[20, 100]]], ['p3', 'prefix', [[66, 100]]], ['p5', 'prefix', [[35, 100]], {groups: ['gp1']}], ['s0', 'suffix', [[14, 100]]], ['s1', 'suffix', [[25, 100]]], ['s4', 'suffix', [[47, 100]], {groups: ['gp3']}], ['W', 'suffix', [[70, 50]]]]), flat = id => E.flatten(base.mods.find(m => m.id === id), 0); setPrices(E, {'Exalted Orb': 1, 'Chaos Orb': 1, [OMEN]: 2}, {});
  const C = Object.assign(E.planContext(base, [], [], [flat('W')], 82, 'normal', 'custom', {leftovers: true, basePrice: 1}), {league: 'challenge'}), {M} = withLevels(E, C), N = M.notes, {classOf} = M.lv, key = E.context.solverDrawKey(M, 'suffix', 0, 0, 1), shares = on => N.fresh(N.listOf([0]), classOf(on), key).cls, third = [14, 25, 47].map(l => [l, 1 / 3]);
  for (const [l, p] of third) near(shares(8)[classOf(l)], p, `level ${l} beside p0`, 1e-6); for (const [l] of third) near(shares(66)[classOf(l)], l === 47 ? 0 : 1 / 2, `level ${l} beside p3`, 1e-6);
  // (Not quite nothing: which groups go together through a third is not known here, and what is left out altogether no plan foresees.)
  assert.ok(shares(66)[classOf(47)] > 0);
  // A second prefix that the note does not list (it is crafted, or fractured): it may be p3, so s4 comes less often than s0 and s1. It takes
  // nothing off the suffixes themselves. And the weight of all three is then less than with p0 alone.
  const two = N.fresh(N.listOf([0]), classOf(8), E.context.solverDrawKey(M, 'suffix', 0, 0, 2)); near(two.cls[classOf(14)], two.cls[classOf(25)]); assert.ok(two.cls[classOf(47)] < 0.3 && two.cls[classOf(14)] > 0.35, [14, 25, 47].map(l => two.cls[classOf(l)]).join(' '));
  // How much of the others is left, against the average (room): with p0 on the ring all three suffixes, with p3 two of them. The average, over
  // the four prefixes by weight: 100 of 400 are p3.
  near(N.fresh(N.listOf([0]), classOf(8), key).room, 300 / (300 - 100 / 4), 'p0', 1e-6); near(N.fresh(N.listOf([0]), classOf(66), key).room, 200 / (300 - 100 / 4), 'p3', 1e-6);
  // Of which levels one comes for certain, whatever the others on the ring are (a plan must not wait for any other, see solverEnds): with
  // nothing on it any of the three; with a prefix, which may be p3, not that of s4; with a suffix on it no single one, for it may be the only
  // one of its level, but one of any two; with one on each side the two of s0 and s1, not those of s1 and s4, which may both be taken.
  const sure = (kx, ky, ...levels) => { const good = []; for (const l of levels) good[classOf(l)] = true; return M.lv.comesFor(E.context.solverDrawKey(M, 'suffix', 0, kx, ky), [], good); }, each = (kx, ky) => [[14], [25], [47], [14, 25], [25, 47], [14, 25, 47]].map(l => sure(kx, ky, ...l));
  assert.deepEqual([each(0, 0), each(0, 1), each(1, 0), each(1, 1)], [[true, true, true, true, true, true], [true, true, false, true, true, true], [false, false, false, true, true, true], [false, false, false, true, false, true]]);
  // And with p1, which the search follows by name because it is to be removed: p5 does not come beside it.
  const D = Object.assign(E.planContext(base, [], [flat('p1')], [flat('W')], 82, 'rare', 'finish', {leftovers: true, startPrice: 10}), {league: 'challenge'}), {M: K} = withLevels(E, D), kind = K.btypes.findIndex(b => b.name === 'mod p1') + 2, top = E.context.solverDrawKey(K, 'prefix', 0, 0, 0), beside = K.notes.fresh(K.notes.listOf([kind]), K.lv.classOf(20), top).cls, alone = K.notes.fresh(K.notes.listOf([]), 0, top).cls; assert.ok(kind > 1);
  for (const l of [8, 35, 66]) { near(alone[K.lv.classOf(l)], 1 / 3, `level ${l} on a ring without another prefix`, 1e-6); near(beside[K.lv.classOf(l)], l === 35 ? 0 : 1 / 2, `level ${l} beside p1`, 1e-6); }
  // So no plan may wait for a prefix of level 35 while p1 is there; nor where a crafted modifier of the starting item keeps p5 out (held).
  const one = K.notes.listOf([kind]), none = K.notes.listOf([]), waits = (list, held) => { const [asks] = K.notes.coming(list, K.lv.classOf(20), 0, top, K.notes.cutOf([]), note => note, 0, held); return asks(note => (list.n ? K.notes.pairOf(note)[0] : note) === K.lv.classOf(35)); };
  assert.equal(one.gone.length, 1); assert.deepEqual([waits(none, []), waits(one, []), waits(none, one.gone)], [true, false, false]);
  // The step's own chances know already that p1 keeps p5 out, so that is no part of the room.
  near(K.notes.fresh(one, K.lv.classOf(20), top).room, 1, 'the room beside p1', 1e-6);
});

test('the levels that a note does not tell are guessed from the orbs that the plan rolls with, a tenth of them without a minimum', () => {
  const {E, C, ring} = largeRing({'Greater Chaos Orb': 13, 'Greater Exalted Orb': 1.2, 'Omen of Greater Exaltation': undefined}), X = E.context, G = E.solverGraph(C), R = E.solverSolve(G, null, {}), rolls = Array.from(X.solverRolls(R)), levels = [...G.M.levels]; assert.deepEqual(levels, [0, 35, 44, 50, 70]);
  // How often each orb is used, by the plan's own counts: each of them adds one modifier.
  const counts = E.solvePlan(C, {levels: false, simple: false}).expectedCounts, all = Object.entries(counts).filter(([n]) => /(Chaos|Exalted) Orb$/.test(n)), sum = all.reduce((s, [, v]) => s + v, 0), of = re => all.filter(([n]) => re.test(n)).reduce((s, [, v]) => s + v, 0) / sum; assert.ok(of(/^Greater /) > 0.2 && of(/^(Chaos|Exalted)/) > 0 && of(/^Perfect /) > 0, JSON.stringify(counts)); assert.ok(!Object.keys(counts).some(n => /Alchemy|Regal|Greater Exaltation/.test(n)));
  near(rolls[0], 0.1 + 0.9 * of(/^(Chaos|Exalted)/)); near(rolls[1], 0.9 * of(/^Greater /)); near(rolls[3], 0.9 * of(/^Perfect /)); near(rolls.reduce((a, b) => a + b, 0), 1);
  // The guess for another prefix, worked out here again: at each minimum level its share of the pool there, each draw by the plan's share of it.
  const M = X.solverLines(G.M, 7, rolls), plain = X.solverLines(G.M, 7), own = ring.mods.filter(m => !m.des && !m.essOnly && !m.blood && !m.tree), others = own.filter(m => m.type === 'prefix' && !M.T.some(t => t.groups.some(g => m.groups.includes(g))) && !M.mustGo.has(m.id)), want = new Float64Array(M.lv.top + 1);
  levels.forEach((L, k) => { const pool = own.reduce((s, m) => s + X.eligibleTiers(m, L, 82).reduce((q, {t}) => q + t.weight, 0), 0); for (const m of others) for (const {t} of X.eligibleTiers(m, L, 82)) want[M.lv.classOf(t.ilvl)] += rolls[k] * t.weight / pool; }); const total = want.reduce((a, b) => a + b, 0);
  M.lv.prior(0).cls.forEach((p, c) => near(p, want[c] / total, `class ${c}`)); assert.ok(M.lv.prior(0).cls[1] < 0.9 * plain.lv.prior(0).cls[1], 'fewer low ones than plain orbs give'); assert.ok(M.lv.prior(0).cls[1] > 0);
});
test('one of the starting item\'s modifiers that the data does not know is among the others, and its level is taken to be above all lines', () => {
  // Nobody knows the level of "old", so the omen must not count on it: it stands above every line, where no modifier of this base is.
  const E = createEngine(), base = madeUpBase('Ring', [['p0', 'prefix', [[45, 100]]], ['p1', 'prefix', [[52, 100]]], ['s0', 'suffix', [[44, 100]]], ['s1', 'suffix', [[61, 100]]], ['W', 'suffix', [[70, 50]]]]), other = madeUpBase('Ring', [['old', 'suffix', [[3, 100]]]]), flat = (b, id) => E.flatten(b.mods.find(m => m.id === id), 0); setPrices(E, {'Exalted Orb': 1, 'Chaos Orb': 2, [OMEN]: 1, 'Orb of Annulment': 9}, {});
  const C = Object.assign(E.planContext(base, [], [flat(other, 'old'), flat(base, 'p0'), flat(base, 'p1')], [flat(base, 'W')], 82, 'rare', 'finish', {leftovers: false, startPrice: 400}), {league: 'challenge'}), {M} = withLevels(E, C), top = M.lv.top, others = M.lv.draw(E.context.solverDrawKey(M, 'suffix', 0, 0, 0)).cls; assert.deepEqual([others[top], M.lv.classOf(E.context.modLevel(C, E.craftStart(C).mods.find(m => m.id === 'old')))], [0, top]); assert.ok(M.lv.prior(1).cls[top] > 0.05 && M.lv.prior(1).cls[top] < 0.2, `${M.lv.prior(1).cls}`);
  const plan = E.solvePlan(C), real = onFullItems(E, C, plan); assert.deepEqual(real.endless, []); assert.ok(Math.abs(real.cost / plan.expected - 1) < 0.03, `${plan.expected} by the number, ${real.cost} on real items`);
});

// ---------- the step ----------

test('the omen is a step where the rules take an unwanted modifier for certain, and its results are those of the rules', () => {
  const {E, C, ring} = ringCraft({}, {basePrice: 5, leftovers: true}), {H, M} = withLevels(E, C), X = E.context, R = prng(91 + SHIFT), at = (name, tier, extra) => E.sMod(ordinary(ring, name), tier, extra); let offered = 0, held = 0, several = 0;
  const wanted = [[], [at(FIRE, 0)], [at(COLD, 0)], [at(COLD, 2)], [at(FIRE, 0), at(COLD, 2)], [at(FIRE, 0, {fractured: true})], [at(COLD, 2, {fractured: true}), at(FIRE, 0)]], pool = ring.mods.filter(m => !m.des && !m.essOnly && !m.blood && !m.tree && m.name !== FIRE);
  for (let round = 0; round < 6000; round++) {
    const on = pick(R, wanted), others = []; for (let n = 1 + Math.floor(R() * 5), k = 0; k < 20 && others.length < n; k++) { const m = pick(R, pool), tiers = m.tiers.map((t, i) => i).filter(i => m.tiers[i].ilvl <= 82 && (m.name !== COLD || i > 2)), o = E.sMod(m, pick(R, R() < 0.3 ? tiers.slice(0, 2) : tiers)); if (![...on, ...others].some(x => x.groups.some(g => o.groups.includes(g)))) others.push(o); }
    const st = rare([...on, ...others]); if (E.simStateError(st, C.cap)) continue; const s = E.solverPosition(M, st), i = s === 'dead' ? null : H.index.get(E.solverKey(s)); if (i == null || H.done[i]) continue;
    for (const a of [...H.menu].filter(whittles)) {
      const mine = [...H.acts[i]].find(x => H.menu[x.m] === a), lost = new Set(E.craftOutcomes(C, st, a).map(o => o.removed)), sure = [...lost].every(m => others.includes(m));
      if (!mine) { if (sure) held++; continue; }
      assert.ok(sure, `${st.mods.map(m => `${m.name} ${X.modLevel(C, m)}`).join(' | ')}: only what is sure`); offered++; if (others.length > 1) several++;
      const to = new Set(mine.to); for (const o of E.craftOutcomes(C, st, a)) if (o.p > 0) { const u = E.solverPosition(M, E.craftResultState(st, o)); assert.ok(to.has(H.index.get(E.solverKey(u))), `${E.solverKey(s)}: ${E.solverKey(u)}`); }
    }
  }
  // (Held back though it is sure: where a wanted modifier is better than it has to be, the note holds the others against the level it
  // has to have at least.)
  assert.ok(offered > 1500 && several > 1000 && held < offered / 2, `${offered} uses offered, ${several} of them with several unwanted modifiers, ${held} held back`);
  // Exact chances where nothing is only counted: one unwanted modifier, known by name.
  const st = rare([at(FIRE, 0), at(MANA, 8)]), i = H.index.get(E.solverKey(E.solverPosition(M, st))), a = [...H.menu].find(x => whittles(x) && x.orb === 'chaos'), step = [...H.acts[i]].find(x => H.menu[x.m] === a), want = new Map(), got = new Map(); step.to.forEach((j, k) => got.set(j, step.p[k]));
  for (const o of E.craftOutcomes(C, st, a)) { const j = H.index.get(E.solverKey(E.solverPosition(M, E.craftResultState(st, o)))); want.set(j, (want.get(j) || 0) + o.p); } assert.deepEqual([...got.keys()].sort(), [...want.keys()].sort()); for (const [j, p] of want) near(got.get(j), p, E.solverDescribe(M, H.states[j]));
  // Not with something on the ring that the note does not follow: a crafted or a desecrated modifier nobody asked for, one that is not
  // revealed yet, the Mark of the Abyssal Lord, a Forgemark. Every item of a search in which all of these come up; and of one in which the
  // crafted one is in the way of a wanted one.
  const F = createEngine(), ring2 = baseNamed(F, 'Ring'), flat = (name, tier, more) => ({...F.flatten(ordinary(ring2, name), tier), ...more}); setPrices(F, {...MARKETS.CHEAP_OMENS, [OMEN]: 5, 'Essence of the Abyss': 5, [F.markToolsFor(ring2).greater]: 5});
  const des = F.flatten(ring2.mods.find(m => m.des && m.type === 'suffix'), 0), odd = {used: 0}, inWay = (M, s) => M.btypes.some((b, k) => s.b[k] && b.flag === 'c');
  for (const want of [des, flat(STORM, 0)]) {
    const D = Object.assign(F.planContext(ring2, [flat(FIRE, 0)], [flat(MANA, 8), flat(STORM, 6, {crafted: true})], [want], 82, 'rare', 'finish', {leftovers: true, startPrice: 500, desChance: 0.4}), {league: 'challenge'}), {H: all} = withLevels(F, D);
    const what = s => [['crafted, in the way', inWay(all.M, s)], ['crafted', s.jc.prefix + s.jc.suffix], ['desecrated', s.jd.prefix + s.jd.suffix], ['unrevealed', s.u], ['Mark', s.am], ['Forgemark', s.up || [...s.mk.prefix, ...s.mk.suffix].some(Boolean)]].filter(([, on]) => on).map(([n]) => n);
    all.states.forEach((s, i) => { if (s === 'dead' || all.done[i] || all.through[i]) return; const w = what(s), steps = [...all.acts[i]].filter(x => whittles(all.menu[x.m])).length; if (!w.length) { if (steps) odd.used++; return; } assert.equal(steps, 0, F.solverDescribe(all.M, s)); for (const n of w) odd[n] = (odd[n] || 0) + 1; });
  }
  assert.ok(odd.used > 100 && ['crafted', 'crafted, in the way', 'desecrated', 'unrevealed', 'Mark', 'Forgemark'].every(n => odd[n] > 10), JSON.stringify(odd));
});

// A full Rare ring: three prefixes and two suffixes of the highest levels there are, to keep, and a Lightning Resistance of
// level 13. Cold Resistance T3 or better wanted. A full ring takes no other modifier, so it has to lose one first.
// Tools that are not named have no price and are left out.
function fullRing(prices = {}, more = {}) {
  const E = createEngine(); setPrices(E, {[OMEN]: 1161.5, 'Chaos Orb': 12.1, 'Orb of Annulment': 123.9, 'Fracturing Orb': 5000, 'Greater Exalted Orb': 5000, 'Perfect Exalted Orb': 5000, ...prices}, {}); const ring = baseNamed(E, 'Ring'), cold = ordinary(ring, COLD), taken = new Set([...cold.groups, ...ordinary(ring, STORM).groups]), top = m => m.tiers[0].ilvl;
  const best = (side, n) => ring.mods.filter(m => !m.des && !m.essOnly && !m.blood && !m.tree && m.type === side && m.tiers[0].ilvl <= 82 && !m.groups.some(g => taken.has(g))).sort((a, b) => top(b) - top(a)).filter(m => !m.groups.some(g => taken.has(g)) && (m.groups.forEach(g => taken.add(g)), true)).slice(0, n), kept = [...best('prefix', 3), ...best('suffix', 2)];
  const C = Object.assign(E.planContext(ring, kept.map(m => E.flatten(m, 0)), [E.flatten(ordinary(ring, STORM), 6)], [E.flatten(cold, 2)], 82, 'rare', 'finish', {leftovers: true, startPrice: 30000, ...more}), {league: 'challenge'});
  return {E, C, ring, kept, cold, line: Math.min(...kept.map(top))};
}

test('one unwanted modifier of a low level on a full ring: a Chaos Orb with the omen until the wanted one comes; the cost worked out by hand', () => {
  const {E, C, ring, kept, cold, line} = fullRing({'Chaos Orb': 2000, 'Orb of Annulment': 5000}, {startPrice: 5000}), plan = E.solvePlan(C); assert.equal(plan.ok, true, plan.reason); assert.ok(uses(plan)); assert.ok(line > cold.tiers[2].ilvl, `the kept modifiers are of level ${line} or higher`);
  // By hand. The omen's orb takes the only unwanted modifier for certain and, the prefix side being full, adds a suffix beside
  // the two that are kept. With p it is a Cold Resistance that is good enough. With h it is a modifier of the level of a kept
  // one or higher: the omen might take a kept one then, so the ring is bought again. (At the price the orb has here a last
  // try without the omen, one time in six the right modifier, is not worth it.) Anything else goes with the next orb.
  const held = new Set(kept.flatMap(m => m.groups)), pool = ring.mods.filter(m => !m.des && !m.essOnly && !m.blood && !m.tree && m.type === 'suffix' && !m.groups.some(g => held.has(g))), sum = (m, ok) => m.tiers.filter((t, i) => t.ilvl <= 82 && ok(t, i)).reduce((n, t) => n + t.weight, 0);
  const W = pool.reduce((n, m) => n + sum(m, () => true), 0), p = sum(cold, (t, i) => i <= 2) / W, h = pool.reduce((n, m) => n + sum(m, (t, i) => t.ilvl >= line && !(m === cold && i <= 2)), 0) / W, w = 1161.5 + 2000;
  assert.ok(p > 0.02 && h > 0, `p ${p}, h ${h}`);
  near(plan.expected, (w + h * 5000) / p, 'V = w + (1 - p - h) V + h (5000 + V)'); near(plan.expectedCounts[OMEN], 1 / p);
  assert.deepEqual([...new Set([...plan.steps].filter(s => s.step).map(s => s.step))], [`Chaos Orb with ${OMEN}`, 'start over on another item like the starting one']);
  // The plan's own spread, by hand too: a step ends the craft, or costs w, or costs w and another ring. And what it is for: a
  // run that never met a dear turn is not taken for proof against the number.
  const V = plan.expected, spread = Math.sqrt((p * (w - V) ** 2 + h * (w + 5000) ** 2 + (1 - p - h) * w * w) / p), run = (mean, own) => ({asked: 600, trials: 600, completed: 600, cut: 0, allFinished: true, mean, standardError: own, reasons: {targets_satisfied: 600}}); near(E.solverSpread(plan.solution), spread);
  const lucky = run(V - 3 * spread / Math.sqrt(600), 1), verdict = (sim, of) => { const c = E.solverCheck(V, sim, of); return [c.verdict, c.agrees]; }, own = () => spread;
  assert.deepEqual([verdict(lucky), verdict(lucky, own), verdict(run(V - 5 * spread / Math.sqrt(600) - 0.02 * V, 1), own)], [['differs', false], ['within-chance', true], ['differs', false]]); assert.match(E.solverCheck(V, lucky, own).note, /a rare and very dear turn that few of these tries took, or none/);
  // Without the omen every way to lose the Lightning Resistance puts a kept modifier at risk.
  const without = E.solvePlan(C, {levels: false}); assert.ok(without.ok && !uses(without) && without.whittling === null); assert.ok(without.expected > 1.2 * plan.expected, `${without.expected.toFixed(0)} ex without, ${plan.expected.toFixed(0)} ex with`);
  // What the page gets: the level of the unwanted modifier, in words and as numbers; the note; how the search was made. (A small
  // craft has more lines than the wanted modifiers have levels. The Lightning Resistance is of level 13.)
  const first = plan.steps[0], lines = [0, ...plan.solution.M.lines], k = lines.findIndex(l => l > 13), range = {from: lines[k - 1] || null, below: lines[k]}; assert.deepEqual({...first.position.unwantedLevel}, range); assert.deepEqual([...first.position.levels.mods].map(m => ({...m})), [{side: 'suffix', what: STORM, ...range}]);
  assert.match(first.item, new RegExp(range.from ? `the unwanted suffix has a level from ${range.from} to ${range.below - 1}$` : `the unwanted suffix has a level below ${range.below}$`)); assert.ok(first.item.endsWith(first.position.levels.text));
  const note = [...plan.caveats].filter(c => /^Omen of Whittling: the Chaos Orb takes/.test(c)); assert.equal(note.length, 1); assert.match(note[0], /That is not the tier.*only where the lowest one that can be removed is a modifier you did not ask for, for certain\. .*look before you click/); assert.ok(plan.steps.every(s => !s.unconfirmed));
  assert.equal(plan.whittling.searched, true); assert.ok(plan.whittling.atBest <= plan.expected * (1 + 1e-9)); assert.equal(plan.whittling.tooLarge, undefined); assert.deepEqual([...plan.notModelled], []);
  checkListedSteps(assert, plan, 'the ring');
  const sim = E.solverSimulate(C, plan.solution, 1500, 5, GUARD); assert.equal(sim.completed, sim.trials, JSON.stringify(sim.reasons)); assert.ok(agrees(plan.expected, sim), `${plan.expected} and ${sim.mean}`);
});

test('several unwanted modifiers: the omen is used on them too, and the bow of the review costs little more than half of what it did', () => {
  // Two wanted modifiers on a bow and one to remove, two to add; the wanted ones are of four levels. The search used to tell two of
  // them apart and to use the omen on a single unwanted modifier only: 26,582 ex. With three levels it was 15,418 ex.
  const E = createEngine(); setPrices(E, {...MARKETS.LIVE_LIKE, [OMEN]: 60}); const bow = baseNamed(E, 'Bow'), flat = ([text, t]) => { const hits = bow.mods.filter(m => !m.des && !m.essOnly && !m.blood && !m.tree).flatMap(m => m.tiers.map((x, i) => [m, i, x])).filter(([, , x]) => x.val === text && x.t === t); assert.equal(hits.length, 1, text); return E.flatten(hits[0][0], hits[0][1]); };
  const C = Object.assign(E.planContext(bow, [flat(['Grants 5 Life per Enemy Hit', 'T1']), flat(['5–7% increased Attack Speed', 'T5'])], [flat(['Adds 47–59 to 74–97 Fire Damage', 'T3'])], [flat(['55–64% increased Physical Damage, +124–149 to Accuracy Rating', 'T3']), flat(['+28–30 to Dexterity', 'T2'])], 82, 'rare', 'finish', {leftovers: false, startPrice: 500}), {league: 'challenge'});
  const plan = E.solvePlan(C), S = plan.solution; assert.ok(plan.ok && plan.converged && uses(plan)); assert.deepEqual([plan.whittling.lines, plan.whittling.linesOf], [4, undefined]); assert.ok(plan.expected < 15000, `${plan.expected} ex`);
  // On items with how many unwanted modifiers the plan uses the omen, by the visits of a craft.
  const P = E.context.solverPassing(S), by = {}; P.chain.ids.forEach((i, v) => { const a = S.choice[i]; if (a && !S.done[i] && whittles(S.menu[a.m])) { const n = E.context.solverKinds(S.M, S.states[i]).length; by[n] = (by[n] || 0) + P.visits[v]; } }); assert.ok((by[2] || 0) + (by[3] || 0) > by[1] * 0.2, JSON.stringify(by));
  const sim = E.solverSimulate(C, S, 2500, 11, GUARD); assert.equal(sim.completed, sim.trials, JSON.stringify(sim.reasons)); assert.ok(agrees(plan.expected, sim), `${plan.expected} and ${sim.mean}`);
});

test('a Forgemark together with the omen: every result of every step on real items is one the plan foresees, and every try ends', () => {
  // The quiver of the review: 189 of 400 tries of the plan with both priced came to an item it had no step for.
  const quiver = createEngine().BASES[4], request = {baseId: '4', itemLevel: 75, leftovers: true, startPrice: 5000, targets: [{id: '5046', tier: 2}, {id: '6280', tier: 1}], start: {rarity: 'rare', keep: [{id: '5095', tier: 3}], remove: [{id: '5053', tier: 1}, {id: '5048', tier: 5}, {id: '5093', tier: 0}]}, prices: {...MARKETS.LIVE_LIKE, [OMEN]: 5, 'Crimson Iron': 10, 'Sanguine Iron': 40, 'Sovereign Iron': 40, 'Sanguar Resin': 40}};
  const s = planItem(createEngine(), {...request, solver: {trials: 400, maxMs: 0, simMs: 0}}).solver; assert.equal(s.ok, true); assert.ok(s.tools.includes(OMEN) && s.tools.some(n => / Iron$/.test(n)), s.tools.join(', ')); assert.equal(s.simulated.completed, 400, JSON.stringify(s.simulated.reasons)); assert.equal(s.simulated.agrees, true, s.simulated.note);
  assert.ok(s.expectedExalted < 5000, `${s.expectedExalted} ex; 5,521 with the unsound plan, 7,394 without the omen`);
  const E = createEngine(); setPrices(E, request.prices); const flat = m => E.flatten(quiver.mods.find(x => x.id === m.id && !x.des), m.tier), C = Object.assign(E.planContext(E.BASES[4], request.start.keep.map(flat), request.start.remove.map(flat), request.targets.map(flat), 75, 'rare', 'finish', {leftovers: true, startPrice: 5000}), {league: 'challenge'}), plan = E.solvePlan(C); assert.ok(plan.ok && uses(plan) && plan.expected < 5000);
  const seen = foreseen(assert, E, C, plan, {steps: 500, seed: 3 + SHIFT, what: 'the quiver'}); assert.ok(seen.kinds.mark > 10 && seen.kinds.reforge > 10 && seen.kinds.whittle > 40, JSON.stringify(seen)); assert.deepEqual([...E.context.solverEnds(plan.solution)], []);
  // A mark goes on the highest one of its class, and the plan says so: it counts on what stays being the lower one.
  assert.equal([...plan.caveats].filter(c => /it goes on the one with the highest modifier level\.$/.test(c)).length, 1);
  const M = plan.solution.M, prefixes = quiver.mods.filter(m => !m.des && !m.essOnly && !m.blood && !m.tree && m.type === 'prefix' && !M.T.some(t => t.groups.some(g => m.groups.includes(g))) && !M.mustGo.has(m.id)), pair = [prefixes.find(m => m.tiers.some(t => t.ilvl < 20)), prefixes.slice().reverse().find(m => m.tiers.some(t => t.ilvl > 50 && t.ilvl <= 75))], low = E.sMod(pair[0], pair[0].tiers.findIndex(t => t.ilvl < 20)), high = E.sMod(pair[1], pair[1].tiers.findIndex(t => t.ilvl > 50 && t.ilvl <= 75)); assert.notEqual(low.id, high.id);
  for (const mods of [[low, high], [high, low]]) assert.equal(E.context.solverMarkTarget(M, rare(mods), {j: 'prefix'}).id, high.id);
});

test('on random crafts with Forgemarks, runes and the omen priced, real items never come to one that the plan does not foresee', t => {
  const R = prng(909 + SHIFT), tally = {drawn: 0, plans: 0, items: 0, results: 0, kinds: {}, lines: {}};
  while ((tally.plans < 12 || !(tally.kinds.mark > 20)) && tally.drawn < 400) {
    tally.drawn++; const E = createEngine(), base = pick(R, Object.values(E.BASES).filter(b => !b.jewel && E.weightsKnown(b))), level = pick(R, [60, 75, 82]), tools = E.markToolsFor(base), marks = Object.fromEntries(['plain', 'greater', 'perfect'].filter(g => tools[g]).map(g => [tools[g], pick(R, [2, 10, 40])]));
    setPrices(E, {...MARKETS[pick(R, ['BUILTIN_LIKE', 'LIVE_LIKE', 'CHEAP_OMENS'])], [OMEN]: pick(R, [2, 5, 30]), ...marks, ...(R() < 0.4 ? {"Serle's Triumph": 20, "Artificer's Orb": 1} : {})}); const start = randomStart(E, R, base, level, {}); if (!start || start.rarity !== 'rare' || start.mods.length < 2) continue;
    const taken = start.mods, k = pick(R, [1, 1, 2]), others = base.mods.filter(m => !m.des && !m.essOnly && !m.blood && !m.tree && m.tiers.length > 1 && m.tiers.some(x => x.ilvl <= level) && !taken.some(x => x.id === m.id || x.groups.some(g => m.groups.includes(g)))), m = pick(R, others), ok = m.tiers.map((x, i) => i).filter(i => m.tiers[i].ilvl <= level);
    const C = Object.assign(E.planContext(base, taken.slice(0, k), taken.slice(k), [E.flatten(m, pick(R, ok.slice(0, 4)))], level, 'rare', 'finish', {leftovers: R() < 0.7, startPrice: pick(R, [50, 500]), ...(R() < 0.4 ? {runeSteps: true} : {})}), {league: 'challenge'}); if (E.craftGoalError(C)) continue;
    const plan = E.solvePlan(C, {maxStates: 3000}); if (!plan.ok || !uses(plan)) continue; const what = `${base.name}, level ${level}, ${taken.map(x => x.name).join(' + ')} (${k} kept), ${m.name}`;
    const seen = foreseen(assert, E, C, plan, {steps: 250, seed: tally.drawn, what}); assert.deepEqual([...E.context.solverEnds(plan.solution)], [], what); tally.plans++; tally.items += seen.items; tally.results += seen.results; for (const x in seen.kinds) tally.kinds[x] = (tally.kinds[x] || 0) + seen.kinds[x]; tally.lines[plan.whittling.lines] = (tally.lines[plan.whittling.lines] || 0) + 1;
  }
  t.diagnostic(`${tally.drawn} crafts drawn, ${tally.plans} plans: ${tally.items} items, ${tally.results} results, steps ${JSON.stringify(tally.kinds)}, lines ${JSON.stringify(tally.lines)}`); assert.ok(tally.plans >= 12 && tally.kinds.whittle > 100 && tally.kinds.mark > 20, JSON.stringify(tally));
});

// ---------- a plan ends, and its number is that of full items ----------

test('three crafts on which a plan that lost sight of a level went round for ever, and one on which it waited for a level that could not come: every try ends, and the number is right', () => {
  const crafts = [
    ['Shield (STR/INT)', 5, [['of Armour also applies to Elemental Damage', 2]], [['+# to Intelligence', 4], ['#% increased Block chance', 0], ['+# to Stun Threshold', 6]], [], {leftovers: true, startPrice: 500}],
    ['Boots (INT)', 60, [[MANA, 4], [COLD, 3]], [], [['+#% to Chaos Resistance', 2]], {leftovers: false, startPrice: 5000}],
    ['Crossbow', 5, [['of Physical Damage as Life', 2]], [['+# to Level of all Projectile Skills', 3], ['Grenade Skills have +# Cooldown Uses', 0], ['Adds # to # Physical Damage', 5]], [['#% increased Critical Hit Chance', 0]], {leftovers: true, startPrice: 50}],
    ['Bow', 5, [['increased Light Radius, +# to Accuracy Rating', 0]], [['of Physical Damage as Mana', 0]], [['+#% to Critical Damage Bonus', 3]], {leftovers: true, startPrice: 50, basePrice: 5}],
  ];
  for (const [name, price, keep, junk, add, opts] of crafts) {
    const E = createEngine(); setPrices(E, {...MARKETS.CHEAP_OMENS, [OMEN]: price}); const base = baseNamed(E, name), flat = ([text, tier]) => { const found = base.mods.filter(m => !m.des && !m.essOnly && !m.blood && !m.tree && (m.name === text || m.name.includes(text) && !base.mods.some(q => q.name === text))); assert.equal(found.length, 1, `${name}: ${text}, ${found.map(m => m.name).join(' / ')}`); return E.flatten(found[0], tier); };
    const C = Object.assign(E.planContext(base, keep.map(flat), junk.map(flat), add.map(flat), 82, 'rare', 'finish', opts), {league: 'challenge'}), plan = E.solvePlan(C); assert.equal(plan.ok, true, plan.reason);
    // The bound comes from the search without levels: a number below it would be too good to be true.
    assert.ok(plan.whittling.atBest <= plan.expected * (1 + 1e-9), `${name}: ${plan.expected}, at best ${plan.whittling.atBest}`); if (uses(plan)) assert.deepEqual([...E.context.solverEnds(plan.solution)], [], name);
    const sim = E.solverSimulate(C, plan.solution, 400, 3, {maxActions: 400000, ...GUARD}), told = agreesWithPlan(E, plan, sim); assert.equal(sim.completed, sim.trials, `${name}: ${JSON.stringify(sim.reasons)}`); assert.ok(told.ok, `${name}: solver ${plan.expected.toFixed(1)}, played out ${sim.mean.toFixed(1)}, chance ${told.chance}`);
  }
});

// A plan that can forget a level hopes for it again. Three wanted suffixes of level 60 to 70 and a wanted prefix L of level 10, which an
// essence puts on for next to nothing. While L is on the ring no unwanted modifier is low enough for the omen; a search that then noted
// "a higher one" took L off again and counted on the same modifier to be a low one this time: 36 ex by its number, 140 on real items.
test('what a ring has shown is not forgotten: a low wanted modifier that comes and goes does not make a high unwanted one a low one', () => {
  const E = createEngine(), essence = 'Perfect Essence of Haste', base = madeUpBase('Ring', [['p0', 'prefix', [[17, 100]]], ['p1', 'prefix', [[66, 100]]], ['p2', 'prefix', [[68, 100]]], ['s0', 'suffix', [[49, 100]]], ['s1', 'suffix', [[22, 100]]], ['s2', 'suffix', [[31, 100]]], ['L', 'prefix', [[10, 30]], {ess: [{n: 'Essence of the Body', lvl: 1, kind: 'u', alt: false, ti: 0}, {n: essence, lvl: 1, kind: 'r', alt: false, ti: 0}]}], ['W0', 'suffix', [[63, 40]]], ['W1', 'suffix', [[70, 40]]], ['W2', 'suffix', [[60, 40]]]]), flat = id => E.flatten(base.mods.find(m => m.id === id), 0);
  setPrices(E, {'Exalted Orb': 1, [OMEN]: 2, 'Orb of Annulment': 12, 'Omen of Sinistral Annulment': 3, 'Chaos Orb': 1, 'Omen of Sinistral Erasure': 3, [essence]: 1, 'Omen of Sinistral Crystallisation': 1, 'Fracturing Orb': 60}, {});
  const C = Object.assign(E.planContext(base, ['W0', 'W1'].map(flat), [flat('s1')], ['L', 'W2'].map(flat), 82, 'rare', 'finish', {leftovers: true, startPrice: 400}), {league: 'challenge'}), plan = E.solvePlan(C), real = onFullItems(E, C, plan); assert.ok(plan.ok && uses(plan)); assert.deepEqual(real.endless, []);
  assert.ok(real.cost < 60 && Math.abs(real.cost / plan.expected - 1) < 0.15, `${plan.expected} by the number, ${real.cost} on real items`);
  // The note itself: p1 (level 66) next to W0 and W1, then with L on the ring as well, then without it again.
  const {M} = withLevels(E, C), at = id => E.sMod(base.mods.find(m => m.id === id), 0), said = ids => E.context.solverNoteText(M, E.solverPosition(M, rare(ids.map(at)))); assert.equal(said(['W0', 'W1', 'p1', 'L']), said(['W0', 'W1', 'p1'])); assert.match(said(['W0', 'W1', 'p1']), /^the unwanted prefix has a level from 66 to 67$/);
});

// The check itself, on a graph of three places: from the first one the only step leads to the finished one (1) and to one that leads back (2).
// What is hidden behind that step comes in four lists, each in the one before: of what goes or comes any, of the ways the levels can lie all, of
// what is alike to the plan any, of the notes that can follow all.
test('does a plan end whatever is hidden: any thing that can go or come may lead on, but every way the levels can lie has to', () => {
  const E = createEngine(), flat = flatOf(E, [[[0, [[1, 0.5], [2, 0.5]]]], [], [[0, [[0, 1]]]]]), NONE = 0xffffffff, ends = hidden => E.context.solverEnds({flat, taken: [flat.from[0], NONE, flat.from[2]], done: [false, true, false], V: [2, 0, 3], base: [0, 1, 2], start: 0, hidden: i => i === 0 ? hidden : [[[[0]]]]}).length === 0;
  assert.equal(ends([[[[1]]]]), true, 'it leads to the finished one'); assert.equal(ends([[[[2]]]]), false, 'it leads back');
  assert.equal(ends([[[[2]]], [[[1]]]]), true, 'two things can come, and one of them leads on'); assert.equal(ends([[[[1]], [[2]]]]), false, 'the levels can lie in two ways, and one of them does not lead on');
  assert.equal(ends([[[[1], [2]]]]), true, 'two alike can go, and one of them leads on'); assert.equal(ends([[[[1, 2]]]]), false, 'two notes can follow, and one of them does not lead on'); assert.equal(ends([[]]), false);
  // An entry of the first list can be a question instead: do the places that lead on take in one that comes for certain?
  let asked = 0; assert.equal(ends([ok => { asked++; return ok(1) && !ok(2); }]), true); assert.ok(asked > 0); assert.equal(ends([ok => ok(2)]), false);
});

test('which of two alike the omen takes is as it is: the plan has to lead on from every one of them, not from any', () => {
  const {E, C} = largeRing({[OMEN]: 60}), {H, M} = withLevels(E, C), {flat} = H, at = H.menu.findIndex(whittles); let several = 0, single = 0;
  for (let i = 0; i < H.base.length; i++) for (const u of stepsAt(flat, i)) { if (flat.entry(u) !== at) continue; const to = leadsTo(flat, u).sort((a, b) => a - b), hidden = H.hidden(i, at); assert.deepEqual([hidden.length, hidden[0].length, hidden[0][0].length], [1, 1, 1]); const all = [...new Set(hidden[0][0][0])].sort((a, b) => a - b); assert.deepEqual(all, to); if (all.length > 1) several++; else single++; }
  assert.ok(several > 100 && single > 100, `${several} items where the omen can take one of several, ${single} others`);
});
test('where a plan may not end whatever is left out, the last resort does without the omen on those items, and is no finished search', () => {
  // The check is made to complain about one item with the omen again and again, five times in all.
  const {E, C} = ringCraft({[OMEN]: 60}), X = E.context, real = X.solverEnds, free = E.solvePlan(C); assert.ok(uses(free) && free.converged); let asked = 0, last = null;
  X.solverEnds = S => { asked++; if (asked > 5) return real(S); const on = [...S.taken.keys()].filter(i => S.choice[i] && whittles(S.menu[S.choice[i].m])); last = asked <= 5 && on.length ? on[0] : last; return on.slice(0, 1); };
  const plan = E.solvePlan(C); X.solverEnds = real; assert.ok(asked > 5 && last != null, `${asked} times`); const S = plan.solution; assert.ok(S.flat, 'a plan of the search with levels');
  assert.ok(S.choice[last] == null || !whittles(S.menu[S.choice[last].m]), 'not the omen there'); assert.deepEqual([plan.converged, plan.provenCheapest, S.converged], [false, false, false]); assert.deepEqual([...real(S)], []); assert.ok(plan.expected > free.expected && plan.expected < E.solvePlan(C, {levels: false}).expected * (1 + 1e-9));
});

// Small made-up rings: three or four other prefixes and suffixes of one weight and any level, one to three wanted modifiers.
function smallRing(R) {
  const E = createEngine(), lvl = () => R() < 0.6 ? 1 + Math.floor(R() * 30) : 45 + Math.floor(R() * 35), some = (p, v) => R() < p ? v : undefined, mods = [], count = x => pick(R, x ? [3, 4] : [2, 3, 4]);
  for (const [x, side] of [['p', 'prefix'], ['s', 'suffix']]) for (let i = 0, n = count(x === 'p'); i < n; i++) mods.push([x + i, side, [[lvl(), 100]]]); const wants = pick(R, [1, 2, 2, 3]); for (let i = 0; i < wants; i++) mods.push(['W' + i, pick(R, ['prefix', 'suffix']), R() < 0.5 ? [[pick(R, [40, 60, 75]), pick(R, [40, 100])]] : [[70, 50], [pick(R, [40, 60]), 100], [3, 200]]]);
  setPrices(E, {'Exalted Orb': 1, [OMEN]: pick(R, [0.5, 2, 8]), 'Orb of Annulment': pick(R, [2, 12]), 'Omen of Dextral Annulment': some(0.4, 4), 'Omen of Sinistral Annulment': some(0.4, 4), 'Chaos Orb': pick(R, [1, 4]), 'Greater Chaos Orb': some(0.5, 2), 'Omen of Sinistral Erasure': some(0.4, 3), 'Omen of Dextral Erasure': some(0.4, 3), 'Fracturing Orb': pick(R, [3, 60])}, {});
  const base = madeUpBase('Ring', mods), flat = id => E.flatten(base.mods.find(m => m.id === id), 0), on = Math.floor(R() * wants), keep = Array.from({length: on}, (_, i) => flat('W' + i)), add = Array.from({length: wants - on}, (_, i) => flat('W' + (on + i))), junk = [];
  for (const m of base.mods) if (!m.id.startsWith('W') && R() < 0.5 && [...keep, ...junk].filter(x => x.type === m.type).length < 3) junk.push(flat(m.id)); if (!junk.length || ['prefix', 'suffix'].some(x => [...keep, ...add].filter(m => m.type === x).length > 3)) return null;
  const C = Object.assign(E.planContext(base, keep, junk, add, 82, 'rare', 'finish', {leftovers: R() < 0.6, startPrice: pick(R, [10, 60, 400])}), {league: 'challenge'}); return E.craftGoalError(C) ? null : {E, C, what: mods.map(([id, , t]) => `${id}:${t.map(x => x[0]).join('/')}`).join(' ')};
}
// The check that a plan ends (solverEnds) asks of a step whether it can lead on from an item, whatever the note does not say (hidden, in
// solverLevelGraph). Here every ring of a small base stands for its note, with all that is on it: a step that leads to one of two places
// for certain, as the check has it, has to lead to one of them from every ring with that note. (s1 is of one group with p2, and s3,
// which reads like s0, with p0, which has to go and is followed by name. On a few rings nothing can come at all: no step leads on there.)
test('what the check counts on is so on every real item, whatever the levels are that a note does not tell', () => {
  const E = createEngine(), X = E.context, base = madeUpBase('Ring', [['p0', 'prefix', [[10, 100]]], ['p1', 'prefix', [[30, 100]]], ['p2', 'prefix', [[66, 100]]], ['s0', 'suffix', [[20, 100]]], ['s1', 'suffix', [[47, 100]], {groups: ['gp2']}], ['s2', 'suffix', [[55, 100]]], ['s3', 'suffix', [[20, 100]], {groups: ['gp0']}], ['W0', 'prefix', [[70, 50], [40, 100]]], ['W1', 'suffix', [[60, 60], [25, 200]]]]), raw = id => base.mods.find(m => m.id === id), flat = (id, tier = 0) => E.flatten(raw(id), tier);
  setPrices(E, {'Exalted Orb': 1, 'Chaos Orb': 1, 'Orb of Annulment': 5, 'Omen of Dextral Annulment': 4, 'Omen of Sinistral Erasure': 3, [OMEN]: 2, ...NEVER}, {}); const C = Object.assign(E.planContext(base, [], [flat('p0'), flat('s2')], [flat('W0', 1), flat('W1', 1)], 82, 'rare', 'finish', {leftovers: true, startPrice: 60}), {league: 'challenge'});
  const {H, M} = withLevels(E, C), one = (id, tier = 0) => E.sMod(raw(id), tier), side = list => list.reduce((all, choices) => all.flatMap(l => [l, ...choices.map(m => [...l, m])]), [[]]).filter(l => l.length <= 3), sides = [side([[one('p0')], [one('p1')], [one('p2')], [one('W0'), one('W0', 1)]]), side([[one('s0')], [one('s1')], [one('s2')], [one('s3')], [one('W1'), one('W1', 1)]])], rings = new Map();
  const placeOf = st => { const s = E.solverPosition(M, st); return s === 'dead' ? -1 : H.index.get(E.solverKey(s)); }; for (const p of sides[0]) for (const q of sides[1]) { const st = {rarity: 'rare', mods: [...p, ...q], corrupted: false, sanctified: false, mirrored: false}; if (E.simStateError(st, C.cap)) continue; const i = placeOf(st); if (i == null || i < 0 || H.done[i]) continue; if (!rings.has(i)) rings.set(i, []); rings.get(i).push(st); }
  const says = (h, ok) => h.some(all => typeof all === 'function' ? all(ok) : all.length > 0 && all.every(any => any.some(l => l.every(ok)))), leads = (i, at, set) => says(H.hidden(i, at), j => H.base[j] < 0 ? leads(j, 0, set) : set.has(j)), seen = {rings: 0, steps: 0, one: 0, two: 0, open: 0};
  for (const [i, list] of rings) { seen.rings += list.length; if (list.length < 2) continue; for (const u of stepsAt(H.flat, i)) { const at = H.flat.entry(u), a = H.menu[at]; if (!['chaos', 'exalt', 'annul'].includes(a.kind)) continue; seen.steps++;
    const to = list.map(st => { const no = E.craftRefusal(C, st, a); if (no) { assert.equal(no, 'empty_eligible_pool', E.solverStepText(a)); return new Set(); } return new Set(E.craftOutcomes(C, st, a).filter(o => o.p > 0).map(o => placeOf(E.craftResultState(st, o)))); }), all = [...new Set(to.flatMap(x => [...x]))].filter(j => j >= 0), what = (...js) => `${E.solverDescribe(M, H.stateAt(i))}; ${E.solverStepText(a)}; ${js.map(j => E.solverDescribe(M, H.stateAt(j))).join(' or ')}`;
    const sure = new Set(); for (const j of all) { if (!leads(i, at, new Set([j]))) continue; sure.add(j); seen.one++; assert.ok(to.every(x => x.has(j)), what(j)); }
    for (const j of all) for (const k of all) { if (j >= k || sure.has(j) || sure.has(k)) continue; if (leads(i, at, new Set([j, k]))) { seen.two++; assert.ok(to.every(x => x.has(j) || x.has(k)), what(j, k)); } else seen.open++; } } }
  assert.ok(seen.rings > 200 && seen.steps > 100 && seen.one > 100 && seen.two > 20 && seen.open > 100, JSON.stringify(seen));
});

// By the chances of the search every plan ends. This one does not on nine real rings, all of them full: the omen takes the low suffix, the
// only suffixes that can come are low as well, and so it never takes a prefix, which the plan waits for. The check finds that, and the plan
// that is given out ends from every item.
test('a plan that would go round for ever on some real rings is found, and another one is given out', () => {
  const E = createEngine(), one = (id, side, l) => [id, side, [[l, 100]]], base = madeUpBase('Ring', [one('p0', 'prefix', 45), one('p1', 'prefix', 54), one('p2', 'prefix', 70), one('p3', 'prefix', 23), one('s0', 'suffix', 2), one('s1', 'suffix', 75), one('s2', 'suffix', 12), one('s3', 'suffix', 11), ['W0', 'prefix', [[60, 100]]], ['W1', 'suffix', [[70, 50], [60, 100], [3, 200]]], ['W2', 'prefix', [[40, 40]]]]), flat = id => E.flatten(base.mods.find(m => m.id === id), 0);
  setPrices(E, {'Exalted Orb': 1, 'Chaos Orb': 4, 'Orb of Annulment': 2, 'Fracturing Orb': 3, 'Omen of Sinistral Annulment': 4, 'Omen of Dextral Annulment': 4, [OMEN]: 2}, {}); const C = Object.assign(E.planContext(base, [flat('W0')], ['p0', 'p1'].map(flat), ['W1', 'W2'].map(flat), 82, 'rare', 'finish', {leftovers: true, startPrice: 60}), {league: 'challenge'});
  const {G, H} = withLevels(E, C), S = E.solverSolve(H, null, {upper: H.costsOf(E.solverSolve(G, null, {}))}); assert.ok(S.certain && S.converged); assert.ok(onFullItems(E, C, {solution: S}).endless.length > 0, 'the plan without the check'); assert.ok(E.context.solverEnds(S).length > 0);
  const plan = E.solvePlan(C), real = onFullItems(E, C, plan); assert.ok(uses(plan)); assert.deepEqual([[...E.context.solverEnds(plan.solution)], real.endless], [[], []]); assert.ok(Math.abs(real.cost / plan.expected - 1) < 0.02, `${plan.expected} by the number, ${real.cost} on real items`);
});

// Mod s1 of the starting mace has to go, and is of one group with p0, of which the plan only knows "another prefix". While p0 is on a full
// mace s1 cannot come back, and s0, the only other suffix, comes back for ever: a plan that counts on s1 to come never ends there.
test('a modifier to be removed cannot come back while another of its group is on the item, and no plan waits for it', () => {
  const E = createEngine(), base = madeUpBase('One Hand Mace', [['p0', 'prefix', [[72, 180], [4, 120]]], ['p1', 'prefix', [[76, 5], [14, 20]]], ['s0', 'suffix', [[76, 60], [3, 40]]], ['s1', 'suffix', [[78, 60], [16, 240]], {groups: ['gp0']}], ['W0', 'prefix', [[70, 50], [40, 100], [3, 200]]], ['W1', 'prefix', [[75, 100]]], ['W2', 'prefix', [[70, 50], [40, 100], [3, 200]]]]), flat = (id, tier) => E.flatten(base.mods.find(m => m.id === id), tier);
  setPrices(E, {'Exalted Orb': 1, [OMEN]: 1, 'Orb of Annulment': 5, 'Omen of Sinistral Annulment': 4, 'Chaos Orb': 1, 'Omen of Dextral Erasure': 3, 'Fracturing Orb': 60}, {}); const C = Object.assign(E.planContext(base, [flat('W0', 1)], [flat('p1', 1), flat('s0', 0), flat('s1', 1)], [flat('W1', 0), flat('W2', 0)], 82, 'rare', 'finish', {leftovers: false, startPrice: 10}), {league: 'challenge'});
  const {G, H} = withLevels(E, C), S = E.solverSolve(H, null, {upper: H.costsOf(E.solverSolve(G, null, {}))}); assert.ok(onFullItems(E, C, {solution: S}).endless.length > 0, 'the plan without the check'); assert.ok(E.context.solverEnds(S).length > 0, 'which finds it');
  const plan = E.solvePlan(C), real = onFullItems(E, C, plan); assert.ok(uses(plan)); assert.deepEqual([[...E.context.solverEnds(plan.solution)], real.endless], [[], []]); assert.ok(Math.abs(real.cost / plan.expected - 1) < 0.03, `${plan.expected} by the number, ${real.cost} on real items`);
});

// The steps that might not end are left out and the plan is worked out again. On this ring the check named items with a single step (a
// modifier that an Orb of Alchemy still owes): p0 or p1 can come, whichever is not there yet, and neither for certain, but one of them
// does. With that step gone the item had none, passed for a finished one, and the ring cost 3.52 ex where it cannot be had below 12.87.
const NEVER = {'Greater Exalted Orb': 1e7, 'Perfect Exalted Orb': 1e7, 'Fracturing Orb': 1e7};      // (no step at such a price)
test('no plan costs less than it can: an item keeps its last step, and a plan below its own lower limit is not used', () => {
  const E = createEngine(), base = madeUpBase('Ring', [['p0', 'prefix', [[19, 300]]], ['p1', 'prefix', [[29, 100]]], ['s0', 'suffix', [[56, 100]]], ['s1', 'suffix', [[33, 100]]], ['W', 'prefix', [[60, 60], [20, 200]]]]); setPrices(E, {'Exalted Orb': 1, 'Chaos Orb': 1, 'Orb of Annulment': 2, 'Orb of Transmutation': 0.1, 'Orb of Augmentation': 0.1, 'Regal Orb': 0.4, 'Orb of Alchemy': 0.6, [OMEN]: 3, ...NEVER}, {});
  const C = Object.assign(E.planContext(base, [], [], [E.flatten(base.mods[4], 0)], 82, 'normal', 'custom', {leftovers: true, basePrice: 6}), {league: 'challenge'}), plan = E.solvePlan(C), least = plan.whittling.atBest, real = onFullItems(E, C, plan);
  assert.ok(least > 12.8 && least < 12.9 && plan.expected >= least, `${plan.expected} ex, at least ${least}`); assert.equal(plan.provenCheapest, false); assert.deepEqual(real.endless, []); assert.ok(Math.abs(real.cost / plan.expected - 1) < 0.01, `${plan.expected} by the number, ${real.cost} on real items`);
  // By its own number the plan with the omen saves three parts in a thousand here. Held against the rules it is off by more than that, so
  // the one without it is the plan.
  const own = E.solvePlan(C, {weigh: false}), without = E.solvePlan(C, {levels: false}), dearer = onFullItems(E, C, own); assert.ok(uses(own) && own.expected < 0.998 * without.expected && dearer.cost > without.expected, `${own.expected} by the number, ${dearer.cost} on real items; without the omen ${without.expected}`); assert.ok(!uses(plan)); near(plan.expected, without.expected); assert.equal(plan.weighed, null);
  // What the check says of this ring: nothing, one of the two comes for certain. And were it to name every step of every item, each would
  // still have one, and none would cost nothing.
  const {G, H} = withLevels(E, C), upper = H.costsOf(E.solverSolve(G, null, {})), S = E.solverSolve(H, null, {upper}); assert.deepEqual([...E.context.solverEnds(S)], []);
  const none = E.solverSolve(H, null, {upper, skip: new Set(Array.from({length: H.flat.steps}, (_, u) => u))}); assert.ok(none.certain); near(none.expected, S.expected); const NONE = 0xffffffff; assert.ok(none.taken.every((u, i) => H.done[i] || u !== NONE));
  // So where the check names an item with a single step there is nothing to leave out: the last resort comes at once. (Here it is made to
  // name one, once.)
  const X = E.context, check = X.solverEnds; let asked = 0, single = null; X.solverEnds = T => { if (asked++) return []; single = [...T.taken.keys()].find(i => T.base[i] >= 0 && T.taken[i] !== NONE && T.flat.count[i] === 1); return [single]; };
  try { const last = E.solvePlan(C, {weigh: false}); assert.ok(single != null); assert.deepEqual([asked, last.converged], [2, false]); } finally { X.solverEnds = check; }
  // The two safeguards by themselves. An item without a step: no cost, no plan. A search with levels that comes to less than the limit: the
  // plan without the omen, and it says that there was no other.
  const lost = E.solverSolve(Object.assign(Object.create(Object.getPrototypeOf(H)), H, {flat: Object.assign(Object.create(Object.getPrototypeOf(H.flat)), H.flat, {count: H.flat.count.map(() => 0)}), safe: H.safe.map((x, i) => i === 1 ? 0 : x)}), null, {}); assert.deepEqual([lost.certain, lost.expected, lost.converged], [false, Infinity, false]);
  const ring = ringCraft({[OMEN]: 60}), g = ring.E.solverGraph(ring.C), R = ring.E.solverSolve(g, null, {}), level = ring.E.context.solverLevelGraph(g, {lines: 7}); level.wanted = level.M.wanted; const honest = ring.E.context.solverWithOmen(g, R, {graphs: [level]}); assert.ok(honest.R !== R && honest.whittling.searched && !honest.whittling.refused);
  level.done = level.done.map((x, i) => x || (i !== level.start && !level.through[i])); level.safe = level.safe.map(() => 1); const cheap = ring.E.context.solverWithOmen(g, R, {graphs: [level]}); assert.equal(cheap.R, R); assert.equal(cheap.whittling.refused, true);
});
// A search without a limit of time still has to end: its solvings get so much work (work, SOLVER_BUDGET) and no more. No clock is in it. Listing is not cut short.
test('a budget of work: when it is used up the plan without the omen is the answer and says that the omen was not worked out; with enough of it nothing changes', () => {
  const ring = ringCraft({[OMEN]: 60}), X = ring.E.context, g = ring.E.solverGraph(ring.C), R = ring.E.solverSolve(g, null, {}), whole = X.solverWithOmen(g, R, {});
  assert.ok(whole.R !== R && whole.R.converged && whole.R.expected < R.expected && whole.whittling.searched);
  const hasty = X.solverWithOmen(g, R, {bound: {least: whole.whittling.atBest}, work: {done: 0, most: 1}});
  assert.equal(hasty.R, R); assert.deepEqual([hasty.whittling.searched, hasty.whittling.tooLarge, hasty.whittling.atBest], [false, true, whole.whittling.atBest]);
  const calm = X.solverWithOmen(g, R, {work: {done: 0, most: 1e12}}); assert.equal(calm.R.expected, whole.R.expected); assert.equal(calm.R.converged, true); assert.equal(JSON.stringify(calm.whittling), JSON.stringify(whole.whittling));
  // The plan of the page: no limit of time, and the same answer with the budget and without (a small craft never comes near it).
  const a = ring.E.solvePlan(ring.C, {}), b = ring.E.solvePlan(ring.C, {maxWork: false}); assert.equal(a.expected, b.expected); assert.equal(a.converged, true);
  // Whatever the budget is there is an answer, the same one each time: no plan and why, or a plan that is no cheaper than the finished one and says that it is not the end, or that one.
  const seen = new Set(); for (let k = 0; k < 14; k++) { const [p, q] = [1, 2].map(n => { const one = ringCraft({[OMEN]: 60}); let now = 0; return one.E.solvePlan(one.C, {maxWork: 1 + 300 * 2 ** k, now: () => now += n * 37}); }); assert.deepEqual([p.ok, p.expected, p.converged, p.detail], [q.ok, q.expected, q.converged, q.detail]); seen.add(p.ok ? p.converged ? 'done' : 'cut' : p.detail); if (p.ok) assert.ok(p.expected >= a.expected * (1 - 1e-9)); }
  assert.ok(seen.has('done') && seen.size > 1, [...seen].join());
});
test('small made-up rings from a fresh base: every plan costs at least what its own lower limit says, has a first step, and every try ends', t => {
  const R = prng(7368 + SHIFT), tally = {crafts: 0, used: 0, limit: 0, refused: 0}, lvl = () => 1 + Math.floor(R() * 58), some = (p, v) => R() < p ? v : undefined;
  while (tally.crafts < 250) {
    const E = createEngine(), wants = pick(R, [1, 1, 2]), tiers = [], mods = [['p', 'prefix'], ['s', 'suffix']].flatMap(([x, side]) => Array.from({length: pick(R, [2, 3, 4])}, (_, i) => [x + i, side, [[lvl(), pick(R, [100, 300])]]])); for (let i = 0; i < wants; i++) { const two = R() < 0.5; mods.push(['W' + i, pick(R, ['prefix', 'suffix']), two ? [[60, 60], [20, 200]] : [[60, pick(R, [50, 100])]]]); tiers.push(two ? pick(R, [0, 1]) : 0); }
    const base = madeUpBase('Ring', mods); setPrices(E, {'Exalted Orb': 1, 'Chaos Orb': pick(R, [1, 4]), 'Orb of Annulment': pick(R, [2, 12]), 'Orb of Transmutation': 0.1, 'Orb of Augmentation': 0.1, 'Regal Orb': 0.4, 'Orb of Alchemy': some(0.8, 0.6), [OMEN]: pick(R, [0.5, 3]), ...NEVER, 'Fracturing Orb': pick(R, [2, 60, 1e7]), 'Omen of Greater Exaltation': some(0.5, 1.5), 'Omen of Sinistral Annulment': some(0.3, 4), 'Omen of Dextral Annulment': some(0.3, 4)}, {});
    const C = Object.assign(E.planContext(base, [], [], tiers.map((tier, i) => E.flatten(base.mods.find(m => m.id === 'W' + i), tier)), 82, 'normal', 'custom', {leftovers: R() < 0.7, basePrice: pick(R, [1, 6])}), {league: 'challenge'}); if (E.craftGoalError(C)) continue; const plan = E.solvePlan(C, {weigh: false}); if (!plan.ok) continue; tally.crafts++;
    const what = mods.map(([id, , t]) => `${id}:${t.map(x => x.join('x')).join('/')}`).join(' '), S = plan.solution; assert.ok(S.choice[S.start] && plan.expected > 0, what); if (plan.whittling.refused) { tally.refused++; assert.ok(!uses(plan), what); } if (plan.whittling.atBest != null) { tally.limit++; assert.ok(plan.expected >= plan.whittling.atBest * (1 - 1e-9), `${what}: ${plan.expected} ex, at least ${plan.whittling.atBest}`); } if (uses(plan)) tally.used++;
    const sim = E.solverSimulate(C, S, 20, tally.crafts, GUARD); assert.deepEqual(Object.keys(sim.reasons), ['targets_satisfied'], what);
  }
  t.diagnostic(`${tally.crafts} rings, ${tally.used} plans use the omen, ${tally.limit} state a lower limit, ${tally.refused} do without a plan far below it`); assert.ok(tally.used > 30 && tally.limit > 200 && tally.refused < 10, JSON.stringify(tally));
});

test('small made-up rings, every item listed: a craft that follows the plan ends from each of them, and costs what the plan says', t => {
  // (weigh: false. It is the plan's own number that is looked at here.)
  const R = prng(4242 + SHIFT), tally = {crafts: 0, used: 0, off: 0, size: 0, open: 0, saved: 0, worst: 0};
  while (tally.crafts < 60) {
    const x = smallRing(R); if (!x) continue; const {E, C, what} = x, plan = E.solvePlan(C, {weigh: false}); if (!plan.ok) continue; const plain = E.solvePlan(C, {levels: false}), real = onFullItems(E, C, plan); if (real.tooLarge) continue;
    assert.equal(real.stuck, undefined, what); assert.deepEqual(real.endless, [], what); tally.crafts++; if (!uses(plan)) continue; tally.used++;
    // (Not to the last digit: with three and more unwanted modifiers the note does not tell all of them apart.)
    const off = (real.cost - plan.expected) / plan.expected; tally.off += off; tally.size += Math.abs(off); if (Math.abs(off) > Math.abs(tally.worst)) tally.worst = off; tally.saved += 1 - real.cost / plain.expected;
    // Without the check that a plan ends some would go round for ever on such a base.
    const G = E.solverGraph(C), first = E.solverSolve(G, null, {}), H = E.context.solverLevelGraph(G, {lines: 7}), S = E.solverSolve(H, null, {upper: H.costsOf(first)}); if (E.context.solverEnds(S).length) tally.open++;
  }
  t.diagnostic(`${tally.crafts} rings, ${tally.used} plans use the omen; their real cost is ${(100 * tally.off / tally.used).toFixed(2)} % above the number on average, ${(100 * tally.worst).toFixed(1)} % at worst, and ${(100 * tally.saved / tally.used).toFixed(1)} % below that of the plan without it; ${tally.open} would not have ended for certain without the check`);
  assert.ok(tally.used >= 15, JSON.stringify(tally)); assert.ok(tally.size / tally.used < 0.02, JSON.stringify(tally)); assert.ok(tally.saved / tally.used > 0.05); assert.ok(Math.abs(tally.worst) < 0.12, JSON.stringify(tally));
});

test('similar rings where the omen is not used: too dear, no price, or the unwanted modifier has the higher level', () => {
  const a = ringCraft({[OMEN]: 200000}).plan(), plain = ringCraft().plan({levels: false}); assert.ok(!uses(a)); near(a.expected, plain.expected); assert.deepEqual({...a.whittling}, {searched: false, atBest: a.expected}, 'the bound says that nothing can be saved, so no search was made'); assert.equal(a.positions, plain.positions);
  const b = ringCraft({[OMEN]: undefined}).plan(); assert.ok(b.leftOut.includes(OMEN) && b.whittling === null); near(b.expected, plain.expected);
  // Lightning Resistance T1 has level 82 like Fire Resistance T1: the omen would take either. The first step is another one.
  const high = ringCraft({}, {junk: [STORM, 0]}).plan(); assert.equal(high.ok, true); assert.doesNotMatch(high.steps[0].step, /Whittling/); assert.match(high.steps[0].item, /the unwanted suffix has level 82 or higher/);
  // A cheap craft is not searched twice: what is left to pay never reaches the price of the omen.
  const E = createEngine(); setPrices(E, {...MARKETS.LIVE_LIKE, [OMEN]: 1161.5}); const ring = baseNamed(E, 'Ring'), flat = (name, tier) => E.flatten(ordinary(ring, name), tier), cheap = E.solvePlan(Object.assign(E.planContext(ring, [], [], [flat(LIFE, 2), flat(FIRE, 2)], 82, 'normal', 'custom', {basePrice: 5, leftovers: true}), {league: 'challenge'}));
  assert.ok(cheap.expected < 1161); assert.deepEqual({...cheap.whittling}, {searched: false, atBest: cheap.expected}); assert.ok(!cheap.caveats.some(c => /Whittling/.test(c)));
});

test('a wanted modifier of a low level: the omen is used before it is on the item, never after', () => {
  // Any Cold Resistance will do, also one of level 1. While it is missing the omen takes what is below Fire Resistance; once
  // it is there an unwanted modifier may well have the higher level, and the omen could take the Cold Resistance.
  const {E, C, ring} = ringCraft({[OMEN]: 60}, {cold: 7}), plan = E.solvePlan(C), S = plan.solution, M = S.M; assert.equal(plan.ok, true, plan.reason); assert.ok(uses(plan)); assert.equal(M.lines[0], ordinary(ring, COLD).tiers[7].ilvl);
  const cold = M.T.findIndex(t => t.id === ordinary(ring, COLD).id); let used = 0;
  S.choice.forEach((a, i) => { if (a && whittles(S.menu[a.m])) { const s = S.states[i]; used++; assert.ok(!s.t[cold] || s.f[cold], E.solverDescribe(M, s)); } }); assert.ok(used > 0);
  const sim = E.solverSimulate(C, S, 1500, 6, GUARD); assert.ok(agrees(plan.expected, sim), `${plan.expected} and ${sim.mean}`);
});

// ---------- what a plan says ----------

test('what nobody confirms is marked: the level of a crafted modifier or a desecrated one, and a fractured one with a lower level than the unwanted one', () => {
  // A ring with one of the kept modifiers crafted, desecrated or fractured; a second one is there that an orb could take.
  const craft = (kept, junk, opts = {}) => {
    const E = createEngine(); setPrices(E, {...MARKETS.LIVE_LIKE, [OMEN]: 300, 'Chaos Orb': 12.1}); const ring = baseNamed(E, 'Ring'), flat = ([name, tier, more = {}]) => name === 'desecrated' ? E.flatten(ring.mods.filter(m => m.des && m.type === 'suffix').sort((a, b) => b.tiers[0].ilvl - a.tiers[0].ilvl)[0], tier) : ({...E.flatten(ordinary(ring, name), tier), ...more});
    const C = Object.assign(E.planContext(ring, kept.map(flat), [flat(junk)], [flat([COLD, 2])], 82, 'rare', 'finish', {leftovers: false, startPrice: 20000, ...opts}), {league: 'challenge'}), plan = E.solvePlan(C);
    assert.equal(plan.ok, true, plan.reason); assert.ok(uses(plan), 'the omen is in the plan'); const steps = [...plan.steps].filter(s => s.step && s.tools.includes(OMEN)), note = [...plan.caveats].filter(c => /^Omen of Whittling: the Chaos Orb takes/.test(c));
    assert.equal(note.length, 1); assert.ok([...plan.steps].every(s => !s.step || s.tools.includes(OMEN) || !(s.unconfirmed || []).includes('whittle_level')), 'only steps with the omen carry the code');
    // (Every item on which the plan uses the omen, also those that are not listed: its code against what is on the item.)
    const S = plan.solution, locks = new Set(), all = []; S.choice.forEach((a, i) => { if (a && whittles(S.menu[a.m])) all.push({s: S.states[i], marked: [...E.context.solverUnconfirmed(S.M, S.states[i], S.menu[a.m], locks)].includes('whittle_level')}); });
    return {steps, all, M: S.M, marked: steps.filter(s => (s.unconfirmed || []).includes('whittle_level')), note: note[0]};
  };
  const level = (name, tier) => { const E = createEngine(); return ordinary(baseNamed(E, 'Ring'), name).tiers[tier].ilvl; };
  const plain = craft([[FIRE, 0]], [MANA, 8]); assert.equal(plain.marked.length, 0); assert.ok(plain.all.every(x => !x.marked)); assert.doesNotMatch(plain.note, /Not confirmed/);
  const crafted = craft([[FIRE, 0, {crafted: true}]], [MANA, 8]), on = crafted.steps.filter(s => /Fire Resistance on \(crafted\)/.test(s.item)); assert.ok(on.length >= 1); assert.deepEqual(crafted.marked, on); assert.match(crafted.note, /Not confirmed in game: that a crafted modifier counts with its own modifier level \(one player's report fits\)\.$/);
  for (const {s, marked} of crafted.all) assert.equal(marked, s.c.some(Boolean));
  // A desecrated modifier: the omen marks it "if it can be rerolled" (patch notes 0.3.1), so it is among those it can take. That it
  // counts with its own modifier level is taken from that.
  const des = craft([['desecrated', 0], [FIRE, 0]], [MANA, 8]), at = des.M.T.findIndex(t => t.des); assert.ok(at >= 0 && des.all.some(x => x.s.t[at])); { const t = des.M.T[at]; assert.equal(t.level, baseNamed(createEngine(), 'Ring').mods.find(m => m.des && m.id === t.id).tiers[0].ilvl); assert.equal(des.M.lines[t.line - 1], t.level, 'its level is a line like the others'); } for (const {s, marked} of des.all) assert.equal(marked, !!s.t[at] || s.c.some(Boolean)); assert.match(des.note, /Not confirmed in game: that a desecrated modifier counts with its own modifier level/);
  // Fire Resistance T7, level 12, is fractured. It has no line of its own, and the unwanted modifier can be of a higher level:
  // then it goes only when the omen passes over what cannot be removed. Fire Resistance T1 is above it in any case.
  const kept = tier => [[FIRE, tier, {fractured: true}], [MANA, 0]], locked = craft(kept(6), [STORM, 4]), above = craft(kept(0), [STORM, 4]); assert.deepEqual([level(FIRE, 6), level(FIRE, 0), level(MANA, 0), level(COLD, 2)], [12, 82, 75, 60]);
  for (const x of [locked, above]) assert.equal([...x.M.lines].join(), '60,75', 'a fractured one has no line'); assert.ok(locked.steps.length >= 1 && locked.steps.every(s => /\(fractured\)/.test(s.item))); assert.ok(locked.marked.length > 0); assert.match(locked.note, /Not confirmed in game: that the omen passes over a fractured modifier\.$/); assert.ok(above.steps.length >= 1 && above.marked.length === 0); assert.doesNotMatch(above.note, /Not confirmed/);
  // By the levels: the code is there exactly when the one that goes can be of the level of a fractured one or of a higher one.
  const below = (M, s) => { const {range} = E0.context.solverNoteData(M, s); return range.below == null ? Infinity : range.below; }, E0 = createEngine(); assert.ok(locked.all.length > 3);
  for (const x of [locked, above]) for (const {s, marked} of x.all) assert.equal(marked, [...s.f].some((f, i) => f && x.M.T[i].level < below(x.M, s)), `note ${s.note}, fractured ${[...s.f]}`);
  // An unwanted modifier that a Fracturing Orb has locked, where other modifiers may stay: the same.
  const {E, C} = largeRing(), big = E.solvePlan(C), S = big.solution; let left = 0, none = 0; S.choice.forEach((a, i) => { if (!a || !whittles(S.menu[a.m])) return; const s = S.states[i], mark = [...E.context.solverUnconfirmed(S.M, s, S.menu[a.m], new Set())].includes('whittle_level'); if (s.jf.prefix + s.jf.suffix > 0) { left++; assert.ok(mark, E.solverDescribe(S.M, s)); } else if (!s.f.some(Boolean)) { none++; assert.ok(!mark); } }); assert.ok(left > 0 && none > 0, `${left} with a locked other modifier, ${none} without anything fractured`);
});

test('an item from which the craft hardly ever ends has no cost that can be told: the search goes round it, and comes to the same plan wherever it starts', () => {
  // A focus with a fractured Chaos Resistance to keep. On a fresh base that one would have to be fractured again, with everything else on it: the
  // first plans cost 10^18 from there, more than the arithmetic can hold next to a price of 1. It came to costs below nothing, and to no plan at all.
  const E = createEngine(), X = E.context, focus = baseNamed(E, 'Focus'), flat = (name, tier, more) => Object.assign(E.flatten(ordinary(focus, name), tier), more); setPrices(E, {...MARKETS.LIVE_LIKE, [OMEN]: 30}, {orb: 1, omen: 40, ess: 6, bone: 3});
  const C = Object.assign(E.planContext(focus, [flat('+#% to Fire Resistance', 7), flat('+#% to Chaos Resistance', 4, {fractured: true})], [flat('#% increased Mana Regeneration Rate', 3), flat('#% increased Energy Shield', 6)], [flat('#% increased Critical Hit Chance for Spells', 3), flat('+# to maximum Energy Shield', 2), flat('#% more Spell Damage', 0)], 75, 'rare', 'finish', {leftovers: false, basePrice: 5, startPrice: 20}), {league: 'challenge'});
  const G = E.solverGraph(C, {maxMarks: 0}), R = E.solverSolve(G, null, {}), H = X.solverLevelGraph(G, {lines: 1, maxStates: 200000, rolls: X.solverRolls(R)}), never = X.solverPosition(H.M, {rarity: 'normal', mods: []}); assert.ok(R.certain && R.converged && !H.limited);
  // From the plan without the omen, from a first plan made from the prices, and with one pass a round.
  const S = [{upper: H.costsOf(R)}, {}, {passes: 1, upper: H.costsOf(R)}].map(opts => E.solverSolve(H, null, {...opts, trace: true})); for (const x of S) { assert.deepEqual([x.certain, x.converged], [true, true]); near(x.expected, S[0].expected, 'the same cost', 1e-8); x.trace.slice(1).forEach((r, k) => assert.ok(r.value <= x.trace[k].value * (1 + 1e-6), JSON.stringify(x.trace.map(y => y.value)))); assert.ok(x.V.every(v => v >= 0), 'no cost below nothing'); }
  assert.ok(S[0].expected > 0.9 * R.expected && S[0].expected < 1.1 * R.expected, `${S[0].expected} and ${R.expected}`); assert.ok(H.index.get(X.solverKey(never)) != null); assert.deepEqual([...X.solverEnds(S[0])], []);
});

test('little room or little time: fewer levels told apart, or the plan without the omen; the plan always says which, and never claims more than was searched', () => {
  const {E, C} = largeRing({[OMEN]: 60}), size = E.solverGraph(C).positions, full = E.solvePlan(C), plain = E.solvePlan(C, {levels: false}), best = full.whittling.atBest; assert.ok(uses(full) && full.converged && full.expected < 0.98 * plain.expected && best <= full.expected);
  assert.deepEqual({...full.whittling}, {searched: true, atBest: best, lines: 4});
  const said = (plan, about) => [...plan.caveats].filter(c => about.test(c)).length, FEW = /^For the omen the plan tells \d of the 4 levels of the wanted modifiers apart: .* A cheaper plan may exist(, but none below .*)?\.$/, NOT = /^Omen of Whittling was not worked out for this craft: .* It could make the craft cheaper(, but not below .*)?\.$/;
  const check = (plan, what) => {
    if (!plan.ok) { assert.equal(plan.reason, 'search-limited', what); return plan.reason; }
    const w = plan.whittling, kind = w.tooLarge ? 'none' : w.linesOf ? 'few' : 'all'; assert.equal(w.searched, kind !== 'none', what); assert.equal(uses(plan), kind !== 'none', what); assert.deepEqual([said(plan, FEW), said(plan, NOT)], [kind === 'few' ? 1 : 0, kind === 'none' ? 1 : 0], what); if (kind === 'few') assert.ok(w.lines < 4 && w.linesOf === 4);
    // A lower limit is only stated when it is one, and no plan passes for the cheapest that is not known to be.
    if (w.atBest != null) near(w.atBest, best, what, 1e-6); else assert.ok(!/not below/.test([...plan.caveats].find(c => NOT.test(c)) || ''), what);
    assert.equal(plan.provenCheapest, false, what); assert.ok(plan.expected >= best * (1 - 1e-9) && (kind === 'none' || plan.expected <= plain.expected * (1 + 1e-9)), what); return kind;
  };
  // Room: the second search may have four times as many items as the first one; how many it takes depends on the levels.
  assert.deepEqual([size, 5000, 12000].map(maxStates => check(E.solvePlan(C, {maxStates}), `at most ${maxStates} items`)), ['none', 'few', 'all']);
  const few = E.solvePlan(C, {maxStates: 5000}); { const sim = E.solverSimulate(C, few.solution, 1500, 9, GUARD); assert.equal(sim.completed, sim.trials); assert.ok(agrees(few.expected, sim), `${few.expected} and ${sim.mean}`); }
  // Time: a clock that moves on by one at every look. With little of it the plan does without the omen, with more it has everything. (Where it has
  // fewer lines or tools for want of time is worked out beforehand: tests/search-size.test.cjs.)
  const small = ringCraft({[OMEN]: 60}), timed = (after, to, more = {}) => { let looks = 0; const plan = small.E.solvePlan(small.C, {maxMs: 1000, now: () => looks++ < after ? 0 : to, ...more}); return {plan, looks}; }, {looks} = timed(Infinity, 0, {levels: false}), kindOf = plan => !plan.ok ? plan.reason : plan.whittling.tooLarge ? 'none' : plan.whittling.linesOf ? 'few' : 'all';
  const ticking = maxMs => { let t = 0; const plan = small.E.solvePlan(small.C, {maxMs, now: () => t++}); return [kindOf(plan), plan.expected]; }, waits = [10, 20, 40, 160, 400, 1000].map(ticking); assert.deepEqual(waits.map(([kind]) => kind), ['none', 'none', 'none', 'all', 'all', 'all']); waits.slice(1).forEach(([, ex], k) => assert.ok(ex <= waits[k][1] * (1 + 1e-9), JSON.stringify(waits)));
  // The clock jumps to the end at any look: before the first plan, in the middle of it, in the bound, in the second search. Whatever
  // comes of it is a plan that ends.
  const kinds = {}, all = timed(Infinity, 0).looks; assert.ok(all > looks + 5); for (let after = 0; after <= all; after += after < 6 || (after > looks - 3 && after < looks + 8) ? 1 : Math.ceil(all / 12)) { const {plan} = timed(after, 5000), kind = kindOf(plan); kinds[kind] = (kinds[kind] || 0) + 1; if (plan.ok) { assert.ok(plan.solution.certain && plan.expected < Infinity); if (uses(plan)) assert.deepEqual([...small.E.context.solverEnds(plan.solution)], []); if (kind === 'none') assert.equal(plan.provenCheapest, false); assert.equal(uses(plan), kind !== 'none', `cut off at look ${after}: a search that found nothing in the time it had does not pass for one that was made`); } } assert.ok(kinds.none >= 3 && kinds.all >= 1, JSON.stringify(kinds));
  // Cut short before it has found anything cheaper: the plan without the omen, and it says that the omen was not worked out.
  { const G = small.E.solverGraph(small.C), R = small.E.solverSolve(G, null, {}), nothing = small.E.context.solverWithOmen(G, R, {solve: {passes: 0, maxRounds: 1}}); assert.equal(nothing.R, R); assert.deepEqual([nothing.whittling.searched, nothing.whittling.tooLarge], [false, true]); }
  // Through the Node API.
  const E2 = createEngine(), ring = baseNamed(E2, 'Ring'), id = (name, tier) => ({id: ordinary(ring, name).id, tier}), r = planItem(E2, {baseId: Object.keys(E2.BASES).find(k => E2.BASES[k] === ring), targets: [id(COLD, 5)], start: {rarity: 'rare', keep: [id(FIRE, 0)], remove: [id(MANA, 8)]}, startPrice: 20000, prices: {...MARKETS.LIVE_LIKE, [OMEN]: 1161.5}, solver: {trials: 200, simMs: 0}});
  assert.equal(r.solver.ok, true); assert.ok(r.solver.tools.includes(OMEN)); assert.equal(r.solver.whittling.searched, true); assert.equal(r.solver.simulated.agrees, true, r.solver.simulated.note); assert.deepEqual([r.solver.searchFinished, r.solver.provenCheapest], [true, false]);
});

test('"proven the cheapest" is said only where nothing was left out and no use of the omen could cost less', () => {
  // No price for the omen: the search without levels is all there is. Too dear: the bound says that it cannot help.
  const said = plan => [plan.converged, plan.provenCheapest]; assert.deepEqual(said(ringCraft({[OMEN]: undefined}).plan()), [true, true]); assert.deepEqual(said(ringCraft({[OMEN]: 200000}).plan()), [true, true]);
  // It could help a little, less than one part in a hundred. With a limit of time it is not worked out then: not proven. In the plan: not proven either, because a
  // player sees more of the levels than the planner notes; the bound says how far off the cheapest plan can be at most.
  const little = ringCraft({[OMEN]: DEAR}).plan({maxMs: 60000}); assert.ok(!little.whittling.searched && !little.whittling.tooLarge && little.whittling.atBest < little.expected && little.whittling.atBest > 0.99 * little.expected, JSON.stringify(little.whittling)); assert.deepEqual(said(little), [true, false]);
  const tried = ringCraft({[OMEN]: DEAR}).plan(); assert.equal(tried.whittling.searched, true); near(tried.expected, little.expected, 'nothing to gain here'); assert.equal(tried.solution.base, undefined, 'at the same cost the plan without levels'); assert.deepEqual(said(tried), [true, false]);
  const used = ringCraft({[OMEN]: 60}).plan(); assert.ok(uses(used) && used.whittling.atBest < used.expected); assert.deepEqual(said(used), [true, false]);
  // Such a plan says so in a sentence, with the lower limit; one that is proven, or that has little to gain, does not.
  const more = plan => [...plan.caveats].filter(c => /^With Omen of Whittling a cheaper plan than this one may exist, but none below /.test(c)).length; assert.deepEqual([used, little, ringCraft({[OMEN]: 200000}).plan()].map(more), [1, 0, 0]);
  // The omen can also be of use on a wanted modifier: at least three of A, B, C and D, where B, C and D have to be there, and A, of the
  // lowest level, is in the place of D. The planner has no such step. The limit knows of it: Omen and orb (12), again and again,
  // until D comes, one time in ten (a lower one that comes instead is the next to go).
  const X = createEngine(), small = madeUpBase('Ring', [['A', 'prefix', [[1, 100]]], ...['B', 'C', 'D'].map(id => [id, 'prefix', [[60, 50]]]), ['J1', 'prefix', [[1, 150]]], ['J2', 'prefix', [[1, 200]]]]); setPrices(X, {'Chaos Orb': 2, [OMEN]: 10, 'Exalted Orb': 1, 'Orb of Annulment': 3}, {});
  const want = (id, must) => ({...X.flatten(small.mods.find(m => m.id === id), 0), must}), three = Object.assign(X.planContext(small, [want('A', false), want('B', true), want('C', true)], [], [want('D', true)], 82, 'rare', 'finish', {leftovers: false, atLeast: 3, startPrice: 100}), {league: 'challenge'}), found = X.solvePlan(three);
  assert.ok([...X.craftOutcomes(three, X.craftStart(three), X.craftMenu(three).find(a => whittles(a) && a.orb === 'chaos'))].every(o => o.removed.name === 'A T1'), 'the rules: the omen takes A for certain'); near(found.whittling.atBest, 12 / (50 / 500)); assert.ok(found.expected > 1.1 * found.whittling.atBest && uses(found)); assert.deepEqual(said(found), [true, false]);
  // A first search that was cut short says nothing about a lower limit.
  { const {E, C} = ringCraft({[OMEN]: 200000}), G = E.solverGraph(C), R = E.solverSolve(G, null, {}), of = R => E.context.solverWhittleBound(G, R, {}); near(of(R).least, R.expected); assert.equal(of(Object.assign(Object.create(Object.getPrototypeOf(R)), R, {converged: false})), null); }
  // Cut short; Forgemarks left out for size, or on request; the omen left out on request.
  assert.deepEqual(said(ringCraft({[OMEN]: undefined}).plan({maxRounds: 1})), [false, false]);
  const E = createEngine(); setPrices(E, {...MARKETS.LIVE_LIKE, 'Vermilion Gold': 5, 'Auric Gold': 20, 'Eternal Gold': 60}); const ring = baseNamed(E, 'Ring'), flat = (name, tier) => E.flatten(ordinary(ring, name), tier), C = Object.assign(E.planContext(ring, [flat(FIRE, 0)], [flat(MANA, 8)], [flat(COLD, 2)], 82, 'rare', 'finish', {leftovers: true, startPrice: 500}), {league: 'challenge'}), sizes = [0, 1, 2].map(maxMarks => E.solverGraph(C, {maxMarks}).positions); assert.ok(sizes[0] < sizes[1] && sizes[1] < sizes[2]);
  // (With Forgemarks as steps no plan is proven, because the search puts none on a wanted modifier: solverMarksUntried. Where the search had room for fewer per item only, or was
  // asked for fewer, that stands against it as well: the game sets no limit.)
  const both = E.solvePlan(C), one = E.solvePlan(C, {maxStates: sizes[2] - 1}); assert.deepEqual([both.marksPerItem, ...said(both), both.marksLimited, both.cheapestButForMarks], [6, true, false, undefined, true]);
  { const two = E.solvePlan(C, {maxMarks: 2}); assert.deepEqual([two.marksPerItem, ...said(two), two.marksLimited, two.cheapestWithinMarks], [2, true, false, 2, false]); } assert.deepEqual([one.marksPerItem, ...said(one), one.marksLimited], [1, true, false, 1]);
  assert.deepEqual(said(E.solvePlan(C, {maxMarks: 1})), [true, false]); assert.deepEqual(said(ringCraft({[OMEN]: 200000}).plan({levels: false})), [true, false]); assert.deepEqual(said(ringCraft({[OMEN]: undefined}).plan({levels: false})), [true, true]);
});

test('other prices: sensitivity and compare have the omen where it pays, also when the plan itself does without it; a time limit, and what it left out is named', () => {
  // At 2,200 the omen is a little too dear for this ring. At a tenth of that the plan with it costs little more than half.
  const {E, C, plan: solve} = ringCraft({[OMEN]: DEAR}), plan = solve({simple: false}); assert.ok(!uses(plan)); const afresh = Object.fromEntries([2, 10].map(n => [n, ringCraft({[OMEN]: DEAR / n}).plan({simple: false})])); assert.ok(uses(afresh[2]) && uses(afresh[10]) && afresh[10].expected < 0.7 * plan.expected);
  const rows = Object.fromEntries([...E.solverCompare(plan.solution, {today: {}, half: {[OMEN]: DEAR / 2}, tenth: {[OMEN]: DEAR / 10}})].map(r => [r.market, r])); near(rows.today.expected, plan.expected); near(rows.half.expected, afresh[2].expected); near(rows.tenth.expected, afresh[10].expected); assert.ok(rows.tenth.tools.includes(OMEN) && !rows.today.tools.includes(OMEN)); assert.equal(rows.tenth.whittling.searched, true);
  // What each of these plans costs at the other prices: never less than the best one there.
  for (const a of Object.values(rows)) for (const [m, cost] of Object.entries(a.costOfThisPlanAt)) assert.ok(cost >= rows[m].expected * (1 - 1e-9), `${a.market} at ${m}`); near(rows.today.costOfThisPlanAt.tenth, plan.expected);
  const list = E.solverSensitivity(plan.solution, {maxMs: 0}), omen = list.find(x => x.tool === OMEN); assert.ok(omen && omen.factor === 0.5 && omen.toolsThen.includes(OMEN)); near(omen.expectedBestThen, afresh[2].expected); near(omen.expectedIfPlanKept, plan.expected); assert.equal(omen.whittling.searched, true); assert.deepEqual([...list.left], []);
  for (const x of list) assert.ok(x.expectedBestThen <= x.expectedIfPlanKept * (1 + 1e-9), `${x.tool} at ${x.factor}`);
  // From a plan that has the omen: what is said of another price of it is what planning afresh finds, and at ten times its price that is the
  // plan without it.
  const with1 = ringCraft({[OMEN]: DEAR / 10}), S1 = with1.plan({simple: false}).solution, back = with1.E.solverSensitivity(S1, {maxMs: 0}).find(x => x.tool === OMEN && x.factor > 1), then = ringCraft({[OMEN]: DEAR / 10 * back.factor}).plan({simple: false}); near(back.expectedBestThen, then.expected); assert.deepEqual([...back.toolsThen].sort(), [...then.tools].sort()); assert.ok(back.expectedIfPlanKept > back.expectedBestThen);
  const dear = [...with1.E.solverCompare(S1, {dear: {[OMEN]: DEAR}})][0]; near(dear.expected, plan.expected); assert.ok(!dear.tools.includes(OMEN));
  // No room for the omen's search: a row says so and does not pass for the best there is.
  const tight = [...E.solverCompare(plan.solution, {tenth: {[OMEN]: DEAR / 10}}, {maxStates: 50})][0]; assert.equal(tight.whittling.tooLarge, true); near(tight.expected, plan.expected);
  // The time limit: a clock that runs out in the middle. Nothing is said about the tools it did not come to, and they are named; the ones the
  // plan spends most on come first.
  let looks = 0; const cut = E.solverSensitivity(plan.solution, {maxMs: 1000, now: () => looks++ < 60 ? 0 : 5000}), names = new Set([...list].map(x => x.tool)); assert.ok(cut.left.length > 0 && cut.length < list.length); assert.ok([...cut].every(x => names.has(x.tool) && !cut.left.includes(x.tool)));
  const spent = Object.entries(plan.expectedCounts).map(([n, k]) => [n, k * (MARKETS.LIVE_LIKE[n] || (n === 'another item like the starting one' ? 20000 : n === 'Chaos Orb' ? 12.1 : 0))]).sort((a, b) => b[1] - a[1])[0][0]; assert.ok(!cut.left.includes(spent), spent);
  // Through the Node API: the answer has the list and the names.
  const E2 = createEngine(), ring = baseNamed(E2, 'Ring'), id = (name, tier) => ({id: ordinary(ring, name).id, tier}), ask = solver => planItem(createEngine(), {baseId: Object.keys(E2.BASES).find(k => E2.BASES[k] === ring), targets: [id(COLD, 2)], start: {rarity: 'rare', keep: [id(FIRE, 0)], remove: [id(MANA, 8)]}, startPrice: 20000, prices: {...MARKETS.LIVE_LIKE, 'Chaos Orb': 12.1, [OMEN]: DEAR}, solver: {trials: 0, ...solver}, search: {screenMs: 20, finalMs: 20}}).solver;
  const all = ask({sensitivity: true, sensitivityMs: 0, compare: {tenth: {[OMEN]: DEAR / 10}}}), none = ask({sensitivity: true, sensitivityMs: 1}); assert.ok(all.sensitivity.some(x => x.tool === OMEN)); assert.deepEqual(all.sensitivityLeftOut, []); assert.ok(all.compare[0].tools.includes(OMEN) && all.compare[0].expected < 0.8 * all.expectedExalted); assert.equal(all.compare[0].whittling.searched, true); assert.ok(none.sensitivityLeftOut.length > 5);
});

test('other prices: a search that told fewer levels apart is not taken for the one with all of them', () => {
  const {E, C} = largeRing({[OMEN]: 60}), few = E.solvePlan(C, {maxStates: 5000}), full = E.solvePlan(C); assert.ok(few.whittling.linesOf === 4 && few.whittling.lines < 4 && !full.whittling.linesOf);
  const [now] = E.solverCompare(few.solution, {now: {}}, {}); assert.deepEqual([now.whittling.lines, now.whittling.linesOf], [4, undefined]); near(now.expected, full.calculated, 'with room for all of them', 1e-6);
  const [same] = E.solverCompare(few.solution, {now: {}}, {maxStates: 5000}); assert.equal(same.whittling.lines, few.whittling.lines); near(same.expected, few.calculated, 'with the room it had', 1e-6);
});

test('a larger craft: with loops of more than 400 items the visits still add up to its cost; the search ends with all levels told apart', () => {
  const {E, C} = largeRing(), plan = E.solvePlan(C, {simple: false}), S = plan.solution, P = E.context.solverPassing(S), {chain} = P; assert.equal(plan.ok, true, plan.reason); assert.ok(uses(plan) && plan.converged && plan.whittling.lines === 4);
  assert.ok(Math.max(...[...E.context.solverLoops(chain.succ)].map(g => g.length)) > 400, 'too large for the elimination');
  near(chain.ids.reduce((sum, i, v) => sum + (chain.results[v] ? P.visits[v] * S.cost[S.choice[i].m] : 0), 0), plan.expected, 'visits times prices'); near(chain.ids.reduce((sum, i, v) => sum + (S.done[i] ? P.visits[v] : 0), 0), 1, 'a craft finishes once');
  // A method of one's own on such a graph: the plan's steps as a rule cost what the plan costs, and only the items they come to are made
  // into objects (all of them would take gigabytes).
  S.made.acts = undefined; const same = E.solverFollow(S, (item, steps, i) => steps.find(x => x.act.m === S.choice[i].m)); assert.equal(same.ok, true, same.reason); near(same.expected, plan.expected, 'the plan as a method'); assert.ok(same.positions < S.positions); assert.equal(S.made.acts, undefined);
  // The costs of all items fit their steps, and none has a cheaper one: that is what "the search came to its end" says.
  const F = S.flat, cost = S.cost; let looked = 0; for (let i = 0; i < S.V.length; i++) { if (S.done[i] || !S.safe[i]) continue; let least = Infinity; for (const u of stepsAt(F, i)) { const v = cost[F.entry(u)] * F.again(u) + F.mean(u, S.V); if (v < least) least = v; if (u === S.taken[i]) near(v, S.V[i], `place ${i}`, 1e-8); } looked++; assert.ok(least >= S.V[i] * (1 - 1e-8), `place ${i}: ${least} against ${S.V[i]}`); } assert.ok(looked > 30000);
});

test('the spread of a plan with an orb that adds several modifiers: what each of them changes counts too; worked out by hand', () => {
  // A fresh base, an Orb of Alchemy, and another base when the wanted modifier is not among the four. With the chance p per try the number of
  // tries is geometric: V = (a + (1 - p) b) / p, and the cost spreads by (a + b) times the square root of 1 - p, over p. (Both are cheap, so
  // that no other orb is worth a step.)
  const E = createEngine(), base = madeUpBase('Ring', [...['p0', 'p1', 'p2', 'p3'].map(id => [id, 'prefix', [[1, 100]]]), ...['s0', 's1', 's2', 's3'].map(id => [id, 'suffix', [[1, 100]]]), ['W', 'suffix', [[1, 30]]]]), a = 0.02, b = 0.03; setPrices(E, {'Orb of Alchemy': a}, {});
  const C = Object.assign(E.planContext(base, [], [], [E.flatten(base.mods.find(m => m.id === 'W'), 0)], 82, 'normal', 'custom', {leftovers: true, basePrice: b}), {league: 'challenge'}), plan = E.solvePlan(C); assert.deepEqual([...plan.tools].sort(), ['Orb of Alchemy', 'a fresh base']); const p = (a + b) / (plan.expected + b); assert.ok(p > 0.1 && p < 0.9, `p ${p}`);
  near(E.solverSpread(plan.solution), (a + b) * Math.sqrt(1 - p) / p); const sim = E.solverSimulate(C, plan.solution, 4000, 3, GUARD); assert.ok(agrees(plan.expected, sim)); assert.ok(Math.abs(sim.standardError * Math.sqrt(sim.completed) / E.solverSpread(plan.solution) - 1) < 0.15);
});

test('the passes that solve large plans give what the elimination gives', () => {
  const E = createEngine(), R = prng(808 + SHIFT); let far = 0;
  for (let round = 0; round < 12; round++) {
    // Random chains, some with long loops: from item i on to a few others, most of them near, and with a small chance to the end.
    const n = 1300 + Math.floor(R() * 500), out = pick(R, [0.3, 0.01, 0.0005]), steps = Array.from({length: n}, (_, i) => { const to = new Map(); for (let k = 0, m = 2 + Math.floor(R() * 5); k < m; k++) { const j = Math.min(n - 1, Math.max(0, i + Math.floor((R() - 0.4) * 60))); to.set(j, (to.get(j) || 0) + R()); } const sum = [...to.values()].reduce((a, b) => a + b, 0), end = R() < 0.3 ? out : 0; return {m: i, to: [...to.keys(), n], p: [...[...to.values()].map(x => x / sum * (1 - end)), end]}; }), price = Float64Array.from({length: n + 1}, () => 0.1 + R() * 10);
    const exact = E.solverExactValues(n + 1, i => i < n ? {m: i, to: Int32Array.from(steps[i].to), p: Float64Array.from(steps[i].p)} : null, price); if (![...exact].every(Number.isFinite)) continue;
    const V = new Float64Array(n + 1), at = [0], to = [], p = [], over = []; steps.forEach((s, i) => { let stay = 0; s.to.forEach((j, k) => { if (j === i) stay += s.p[k]; else { to.push(j); p.push(s.p[k]); } }); at.push(to.length); over.push(1 / (1 - stay)); });
    if (!E.context.solverPasses(V, Int32Array.from({length: n}, (_, i) => i), Int32Array.from(at), Int32Array.from(to), Float64Array.from(p), price.slice(0, n), Float64Array.from(over))) continue; far++; for (let i = 0; i < n; i++) near(V[i], exact[i], `item ${i} of ${n}`, 1e-8);
  }
  assert.ok(far >= 6, `${far} chains compared`);
});

test('on random crafts with the omen priced, the solver\'s number agrees with the plan played out, and no plan is dearer for it', t => {
  const R = prng(6464 + SHIFT), tally = {plans: 0, telling: 0, used: 0, searched: 0, drawn: 0, reasons: {}};
  // (telling: the average played out can be off by no more than a quarter of the cost. With the omen a cheap plan often has a
  // rare and dear turn, buying the item again; then a few hundred tries say little.)
  while ((tally.telling < 12 || tally.used < 7) && tally.drawn < 400) {
    tally.drawn++;
    const E = createEngine(), base = pick(R, Object.values(E.BASES).filter(b => !b.jewel && E.weightsKnown(b)));
    setPrices(E, {...MARKETS[pick(R, ['BUILTIN_LIKE', 'LIVE_LIKE', 'CHEAP_OMENS'])], [OMEN]: pick(R, [5, 60, 400])});
    const start = randomStart(E, R, base, 82, {}); if (!start || start.rarity !== 'rare' || start.mods.some(m => m.crafted || m.fractured)) continue;
    const taken = start.mods, others = base.mods.filter(m => !m.des && !m.essOnly && !m.blood && !m.tree && m.tiers.length > 1 && !taken.some(x => x.id === m.id || x.groups.some(g => m.groups.includes(g)))), m = pick(R, others), targets = R() < 0.7 ? [E.flatten(m, Math.floor(R() * m.tiers.length))] : [];
    const keep = taken.slice(0, pick(R, [1, 2])), junk = taken.slice(keep.length); if (!junk.length && !targets.length) continue;
    const opts = {leftovers: R() < 0.5, startPrice: pick(R, [50, 500, 5000]), basePrice: pick(R, [null, null, 5])}, C = Object.assign(E.planContext(base, keep, junk, targets, 82, 'rare', 'finish', opts), {league: 'challenge'}); if (E.craftGoalError(C)) continue;
    const plan = E.solvePlan(C, {maxStates: 9000}), what = `${base.name}, kept ${keep.map(x => x.name).join(' + ')}, to remove ${junk.map(x => x.name).join(' + ')}, to add ${targets.map(x => x.name).join(' + ') || 'nothing'}, ${JSON.stringify(opts)}`;
    if (!plan.ok) { tally.reasons[plan.reason] = (tally.reasons[plan.reason] || 0) + 1; continue; }
    const plain = E.solvePlan(C, {maxStates: 9000, levels: false}); assert.ok(leastFound(plan) <= leastFound(plain) * (1 + 1e-9), what); assert.ok(!plan.whittling || plan.whittling.atBest == null || plan.whittling.atBest <= plan.expected * (1 + 1e-6), `${what}: at best ${plan.whittling && plan.whittling.atBest}, plan ${plan.expected}`);
    const sim = E.solverSimulate(C, plan.solution, plan.expected > 3000 ? 250 : 600, 400 + tally.drawn, {maxActions: 400000, ...GUARD});
    assert.equal(sim.completed, sim.trials, `${what}: ${JSON.stringify(sim.reasons)}`); const told = agreesWithPlan(E, plan, sim); assert.ok(told.ok, `${what}: solver ${plan.expected.toFixed(1)}, played out ${sim.mean.toFixed(1)} ± ${sim.standardError.toFixed(1)}, chance ${told.chance}`);
    if (told.chance <= 0.25) tally.telling++; checkListedSteps(assert, plan, what); assert.equal(plan.caveats.some(c => /^Omen of Whittling: the Chaos Orb takes/.test(c)), uses(plan), what);
    tally.plans++; if (uses(plan)) tally.used++; if (plan.whittling && plan.whittling.searched) tally.searched++;
  }
  t.diagnostic(`${tally.drawn} crafts drawn, ${tally.plans} plans checked (${tally.telling} of them telling), ${tally.searched} searched with levels, ${tally.used} use the omen; without a plan: ${JSON.stringify(tally.reasons)}`);
  assert.ok(tally.telling >= 12 && tally.used >= 7, JSON.stringify(tally));
});

// ---------- is the number right? ----------

// Two crafts of the second review. The planner took levels that a note does not tell to be those a plain orb gives, although the sceptre's plan
// rolls with Greater orbs; and the chance of a wanted modifier to be the average, although the staff's note says which others are on it. So the
// sceptre was said to cost 3,799 ex and cost 4,600, and the staff 727 and cost 800; and other plans were cheaper than these.
const REVIEW = {
  sceptre: {baseId: '17', itemLevel: 60, leftovers: true, atLeast: 4, startPrice: 5000, targets: [{id: '5043', tier: 4}, {id: '5135', tier: 3}], start: {rarity: 'rare', keep: [{id: '5143', tier: 2}, {id: '5035', tier: 5, fractured: true}], remove: [{id: '5133', tier: 4}]}, prices: {...MARKETS.CHEAP_OMENS, [OMEN]: 1}},
  staff: {baseId: '21', itemLevel: 52, leftovers: true, startPrice: 100, targets: [{id: '5158', tier: 2}], start: {rarity: 'rare', keep: [{id: '5035', tier: 3}, {id: '7118', tier: 1}], remove: [{id: '7098', tier: 1}, {id: '7094', tier: 3}]}, prices: {...MARKETS.LIVE_LIKE, [OMEN]: 5}},
};
test('the sceptre and the staff of the second review cost what is said of them, and less than they did', () => {
  for (const [name, craft, most] of [['sceptre', REVIEW.sceptre, 4350], ['staff', REVIEW.staff, 830]]) {
    const r = planItem(createEngine(), {...craft, seed: 21, solver: {trials: 4000, maxMs: 0, simMs: 0}, search: {screenMs: 20, finalMs: 20}}).solver, m = r.simulated; assert.ok(r.tools.includes(OMEN) && m.completed === 4000, name);
    // (Four standard errors, and no two hundredths on top: 4,000 tries tell a tenth from chance.)
    assert.ok(Math.abs(m.meanExalted - r.expectedExalted) < 4 * m.standardErrorExalted, `${name}: ${r.expectedExalted} ex, played out ${m.meanExalted} +- ${m.standardErrorExalted}`); assert.equal(m.agrees, true); assert.ok(r.expectedExalted < most && m.meanExalted < most, `${name}: ${r.expectedExalted}, ${m.meanExalted}`); assert.ok(r.expectedExalted < 1.06 * r.calculatedExalted, 'and the plan\'s own calculation is close');
  }
});

test('a plan held against the rules step by step: the error of its number comes out as it is, worked out on every item of small rings', t => {
  const R = prng(5151 + SHIFT), tally = {rings: 0, off: 0, part: 0, most: 0};
  while (tally.rings < 16) {
    const x = smallRing(R); if (!x) continue; const {E, C, what} = x, plan = E.solvePlan(C, {weigh: false}); if (!plan.ok || !uses(plan)) continue; assert.equal(plan.weighed, null); near(plan.expected, plan.calculated); const real = onFullItems(E, C, plan); if (real.tooLarge || real.endless.length) continue; tally.rings++;
    const S = plan.solution, w = E.context.solverWeigh(S, {steps: 1, seed: tally.rings}), off = real.cost / plan.expected - 1; assert.ok(w && w.tries >= 20, what); assert.ok(Math.abs(w.off - off) < 5 * w.margin + 1e-6, `${what}: ${w.off} +- ${w.margin}, by the equations ${off}`); tally.most = Math.max(tally.most, Math.abs(off)); if (Math.abs(off) > 0.005) tally.off++;
    // A share of the steps only, as in a long craft: the same on average, less sharp. (An error that sits in one step of many can be missed.)
    const part = E.context.solverWeigh(S, {steps: 60, seed: tally.rings}); assert.ok(Math.abs(part.off - off) < 5 * part.margin + 0.01, `${what}: a share of the steps, ${part.off} +- ${part.margin}, by the equations ${off}`); tally.part += part.off - off;
  }
  assert.ok(Math.abs(tally.part / tally.rings) < 0.003, `on average over the rings a share of the steps says ${tally.part / tally.rings} more`);
  // And with a number that is wrong on purpose, by a tenth at every item: it is found.
  const {E, C} = ringCraft({[OMEN]: 60}), S = E.solvePlan(C).solution, low = Object.assign(Object.create(Object.getPrototypeOf(S)), S, {V: S.V.map(v => 0.9 * v), expected: 0.9 * S.expected}), found = E.context.solverWeigh(low, {steps: 5}); assert.ok(Math.abs(found.off - 1 / 9) < 5 * found.margin + 0.02 && found.margin < 0.02, JSON.stringify(found));
  // (With one step in three weighed, each counts for three.)
  const third = E.context.solverWeigh(low, {steps: 60}); assert.ok(Math.abs(third.off - 1 / 9) < 5 * third.margin + 0.01 && third.margin < 0.01, JSON.stringify(third));
  t.diagnostic(`${tally.rings} rings, ${tally.off} with a number that is off by more than half a hundredth, the most ${(100 * tally.most).toFixed(1)} %`);
  // Time: a clock that moves on by one at every look, of which each step takes one. It ends when the time is over; but not before the first
  // twelve tries, nor while the number seems too low and chance could be why, for up to two and a half times as long.
  const run = (S, maxMs, steps) => { let n = 0; return {w: E.context.solverWeigh(S, {steps, maxMs, now: () => n++}), looks: n}; }, bent = x => Object.assign(Object.create(Object.getPrototypeOf(S)), S, {V: S.V.map((v, i) => i === S.start ? v * (1 - x) : v * (1 + 0.1 * (i % 3 - 1))), expected: S.expected * (1 - x)});      // (numbers that are wrong up and down, too)
  const sharp = run(S, 400, 1), few = run(S, 20, 1); assert.ok(sharp.looks >= 400 && sharp.looks < 440 && sharp.w.tries >= 12, JSON.stringify(sharp)); assert.ok(few.looks > 20 && few.looks <= 52, JSON.stringify(few)); { let open = 0, shut = 0; /* (from a number that chance could explain to one that is a third too low, which is plain at once) */ for (let f = 0.002; f < 0.32; f += 0.016) { const x = run(bent(f), 300, 1), o = x.w && x.w.off; if (x.looks > 340) { open++; assert.ok(x.looks <= 752, JSON.stringify(x)); } else { shut++; assert.ok(o == null || o <= 0.01 || o > 2 * x.w.margin, JSON.stringify(x)); } } assert.ok(open > 0 && shut > 0, `${open} took the longer time, ${shut} did not`); }
  // The same for the most steps it weighs, 6,000, where there is no limit of time.
  { let open = 0; for (const f of [0, 0.03, 0.05]) { const x = run(bent(f), 0, 1), o = x.w.off; assert.ok(x.looks >= 6000 && x.looks < 15700, JSON.stringify(x)); if (x.looks > 6700) open++; else assert.ok(o <= 0.01 || o > 2 * x.w.margin, JSON.stringify(x)); } assert.ok(open > 0, 'some of them took more'); }
  // No time, or a try that does not end well: no answer, and no fault.
  assert.equal(E.context.solverWeigh(S, {steps: 5, maxMs: 1, now: (() => { let n = 0; return () => n++; })()}), null); const stuck = Object.assign(Object.create(Object.getPrototypeOf(S)), S, {choice: S.choice.map(() => null)}); assert.equal(E.context.solverWeigh(stuck, {steps: 5}), null);
});

test('where a plan surely costs more than its number the higher number is given out, with all that goes with it; and a plan that is then no better than the one without the omen is not used', () => {
  const {E, C} = ringCraft({[OMEN]: 60}), X = E.context, weigh = X.solverWeighWork, plain = E.solvePlan(C, {levels: false}), at = (off, margin, opts) => { X.solverWeighWork = function* () { return {off, margin, tries: 100}; }; try { return E.solvePlan(C, opts); } finally { X.solverWeighWork = weigh; } }, note = p => [...p.caveats].filter(c => /^The cost given is /.test(c)); const exact = at(0, 0.001); assert.ok(uses(exact) && exact.expected < 0.8 * plain.expected); near(exact.expected, exact.calculated); assert.deepEqual(note(exact), []);
  const up = at(0.1, 0.02); near(up.calculated, exact.expected); near(up.expected, 1.1 * exact.expected); assert.deepEqual({...up.weighed}, {off: 0.1, margin: 0.02, tries: 100}); near(up.steps[0].toGo, up.expected, 'what is still to go on the first item'); near(up.steps[1].toGo, 1.1 * exact.steps[1].toGo); for (const n in exact.expectedCounts) near(up.expectedCounts[n], 1.1 * exact.expectedCounts[n], n); assert.equal(up.provenCheapest, false);
  assert.equal(note(up).length, 1); assert.match(note(up)[0], /^The cost given is 10% above the plan's own calculation \(/); assert.equal(up.solution.expected, exact.expected, 'the solution itself is left as it was');
  // Nor is it proven any more. (On this ring every other modifier lies below the wanted ones, and no use of the omen could cost less.)
  const low = createEngine(), base = madeUpBase('Ring', [['p0', 'prefix', [[14, 300]]], ['p1', 'prefix', [[11, 300]]], ['s0', 'suffix', [[10, 300]]], ['s1', 'suffix', [[29, 300]]], ['s2', 'suffix', [[22, 300]]], ['s3', 'suffix', [[27, 300]]], ['W0', 'prefix', [[62, 100]]], ['W1', 'suffix', [[75, 100]]]]), flat = id => low.flatten(base.mods.find(m => m.id === id), 0); setPrices(low, {'Exalted Orb': 1, [OMEN]: 0.3, 'Orb of Annulment': 12, 'Chaos Orb': 1, ...NEVER}, {});
  const D = Object.assign(low.planContext(base, [flat('W0')], [flat('p0'), flat('s0')], [flat('W1')], 82, 'rare', 'finish', {leftovers: false, startPrice: 400}), {league: 'challenge'}), proven = low.solvePlan(D); low.context.solverWeighWork = function* () { return {off: 0.1, margin: 0.02, tries: 100}; }; const raised = low.solvePlan(D); assert.ok(uses(proven) && uses(raised)); near(raised.expected, 1.1 * proven.expected); assert.deepEqual([proven, raised].map(p => p.provenCheapest), [true, false]);
  // Not when it is less than two standard errors or one part in a hundred, and never downwards.
  for (const [off, margin] of [[0.1, 0.06], [0.009, 0.001], [-0.2, 0.01]]) { const same = at(off, margin); near(same.expected, exact.expected, `${off} +- ${margin}`); assert.equal(same.weighed.off, off); assert.deepEqual(note(same), []); }
  // Dearer than the plan without the omen: that one.
  const instead = at(plain.expected / exact.expected, 0.01); assert.ok(!uses(instead)); near(instead.expected, plain.expected); assert.deepEqual([instead.weighed, instead.whittling.searched, instead.solution.base], [null, true, undefined]);
  // How long it may take: a sixth of the whole time while there is time left, half of that when there is none; a plan without levels is not weighed.
  const given = []; X.solverWeighWork = function* (S, o) { given.push(o.maxMs); return null; }; try { E.solvePlan(C, {maxMs: 60000}); E.solvePlan(C, {maxMs: 6000, now: () => 0}); E.solvePlan(C); E.solvePlan(C, {levels: false}); } finally { X.solverWeighWork = weigh; } assert.deepEqual(given, [1500, 1000, 0]);
  // The number the page shows is that of the plan, and the check of the tries is one of that number.
  X.solverWeighWork = function* () { return {off: 0.1, margin: 0.02, tries: 100}; }; try { const view = E.solverForPage(C, {maxMs: 0, trials: 200, simMs: 0}); near(view.plan.expected, 1.1 * exact.expected); near(view.check.difference, view.sim.mean - view.plan.expected); } finally { X.solverWeighWork = weigh; }
});

test('steps[].unlike: at which levels the same item needs another step, taken from the whole plan', () => {
  const {E, C} = largeRing({[OMEN]: 60}), plan = E.solvePlan(C), S = plan.solution, M = S.M; let seen = 0, none = 0; assert.ok(S.base);
  // Worked out here again from every item the plan comes to: the same but for the levels, with another step.
  const all = [...S.choice.keys()].filter(i => S.choice[i] && S.base[i] >= 0 && !S.through[i]).map(i => ({b: S.base[i], step: E.solverStepText(S.menu[S.choice[i].m]), d: E.context.solverNoteData(M, S.stateAt(i))})), says = x => JSON.stringify([x.step, x.range, x.lowest, x.mods || x.counts]);
  for (const s of plan.steps) { if (!s.step) continue; const want = [...new Set(all.filter(x => x.b === S.base[s.id] && x.step !== s.step).map(x => says({step: x.step, ...x.d})))].sort(), got = [...(s.unlike || [])].map(says).sort(); assert.deepEqual(got, want, s.item); if (got.length) seen++; else { none++; assert.equal(s.unlike, undefined); } }
  assert.ok(seen > 0 && none > 0, `${seen} listed items that need another step at other levels, ${none} that do not`); assert.ok(E.solvePlan(C, {levels: false}).steps.every(s => s.unlike === undefined));
  // It is plain data: a worker can hand it on.
  assert.deepEqual(JSON.parse(JSON.stringify(plan.steps.map(s => s.unlike || 0))).length, plan.steps.length);
});
