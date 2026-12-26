'use strict';
// Omen of Whittling in the search: "your next Chaos Orb will remove the lowest level modifier". What counts is the level of
// the modifier, not its tier (players' reports). The rule functions and the checker know the step from the start
// (tests/common-orbs.test.cjs, tests/rules-checker.test.cjs); here it is a step of the order worked out per craft.
//
// The search uses it where a single unwanted modifier is on the item and its level is below that of every wanted one that can
// be removed: that modifier then goes for certain. So a position says how the levels of the unwanted modifiers compare with
// the wanted ones. That takes more items, and the search is only made where a bound says that the omen can save something.
const test = require('node:test');
const assert = require('node:assert/strict');
const {createEngine, planItem} = require('../engine.cjs');
const {prng, pick, randomStart} = require('./support/random-crafts.cjs');
const {setPrices} = require('./support/fixed-prices.cjs');
const {MARKETS} = require('./support/markets.cjs');
const {checkListedSteps, stepAgainstRules, agreesWithPlan} = require('./support/solver-kit.cjs');

// POE2_CHECK_SEED=n runs the random parts on other crafts (used for the verification rounds).
const SHIFT = Number(process.env.POE2_CHECK_SEED || 0) * 1000003;
const GUARD = {maxMs: 60000};
const agrees = (expected, sim) => Math.abs(sim.mean - expected) <= 4 * sim.standardError + 0.02 * expected;
const near = (a, b, why) => assert.ok(Math.abs(a - b) < 1e-9 * Math.max(1, Math.abs(b)), `${why || ''}: ${a} against ${b}`);
const baseNamed = (E, name) => Object.values(E.BASES).find(b => b.name === name);
const ordinary = (base, name) => base.mods.find(m => m.name === name && !m.des);
const rare = mods => ({rarity: 'rare', mods, corrupted: false, sanctified: false, mirrored: false});
const OMEN = 'Omen of Whittling', LIFE = '+# to maximum Life', MANA = '+# to maximum Mana', FIRE = '+#% to Fire Resistance', COLD = '+#% to Cold Resistance', STORM = '+#% to Lightning Resistance';
const whittle = (E, C, orb = 'chaos') => E.craftMenu(C).find(a => a.kind === 'chaos' && a.removal === 'whittle' && a.orb === orb);
const uses = plan => plan.tools.includes(OMEN);

// A Rare ring with Fire Resistance T1 (modifier level 82) to keep and an unwanted modifier (a Mana of level 25, or another
// one); Cold Resistance T3 or better wanted, nothing else on the finished ring. Another ring like it costs a lot.
function ringCraft(prices = {}, {junk = [MANA, 8], again = 20000, cold = 2, level = 82, ...opts} = {}) {
  const E = createEngine(); setPrices(E, {...MARKETS.LIVE_LIKE, [OMEN]: 1161.5, 'Chaos Orb': 12.1, ...prices}); const ring = baseNamed(E, 'Ring'), flat = (name, tier) => E.flatten(ordinary(ring, name), tier);
  const C = Object.assign(E.planContext(ring, [flat(FIRE, 0)], [flat(...junk)], [flat(COLD, cold)], level, 'rare', 'finish', {leftovers: false, startPrice: again, ...opts}), {league: 'challenge'});
  return {E, C, ring, plan: more => E.solvePlan(C, more)};
}

test('a position says how the levels of the unwanted modifiers compare with those of the wanted ones', () => {
  const {E, C, ring} = ringCraft(), H = E.solverGraph(C, {levels: true}), M = H.M, at = (name, tier, extra) => E.sMod(ordinary(ring, name), tier, extra), level = (name, tier) => ordinary(ring, name).tiers[tier].ilvl;
  // The lines: Cold Resistance at its worst tier that is good enough, and Fire Resistance T1.
  assert.deepEqual([...M.lines], [level(COLD, 2), level(FIRE, 0)]); assert.deepEqual([...M.T].map(t => [t.name, t.line]).sort(), [[E.flatten(ordinary(ring, COLD), 2).name, 1], [E.flatten(ordinary(ring, FIRE), 0).name, 2]].sort());
  const says = mods => { const p = E.solverPosition(M, rare(mods)); return p === 'dead' ? p : [p.hp, p.hs]; }, fire = at(FIRE, 0), cold = at(COLD, 0), storm = tier => at(STORM, tier), mana = tier => at(MANA, tier);
  let classes = 0;
  for (const m of ring.mods.filter(x => !x.des && !x.essOnly && ![FIRE, COLD].includes(x.name))) m.tiers.forEach((t, i) => { if (t.ilvl > 82) return; const want = 1 + M.lines.filter(l => t.ilvl >= l).length; assert.deepEqual(says([fire, E.sMod(m, i)]), m.type === 'prefix' ? [want, 0] : [0, want], `${m.name} T${i + 1}, level ${t.ilvl}`); classes |= 1 << want; });
  assert.equal(classes, 14, 'all three classes come up'); assert.deepEqual([says([fire]), says([fire, cold])], [[0, 0], [0, 0]]);
  // One on each side: each its own class, whatever else is on the ring. Two on a side: 1, or the last class when one of them is
  // of the lowest line's level or a higher one.
  assert.deepEqual([level(STORM, 0), level(STORM, 1), level(STORM, 2)], [82, 71, 60]); const other = ring.mods.find(m => m.type === 'prefix' && !m.des && !m.essOnly && ![MANA, LIFE].includes(m.name) && m.tiers.some(t => t.ilvl < 60)), low = E.sMod(other, other.tiers.findIndex(t => t.ilvl < 60));
  assert.deepEqual([says([fire, mana(8), storm(0)]), says([fire, mana(8), storm(1)]), says([fire, cold, mana(0), storm(6)]), says([at(FIRE, 0, {fractured: true}), mana(8), storm(0)])], [[1, 3], [1, 2], [1 + M.lines.filter(l => level(MANA, 0) >= l).length, 1], [1, 3]]);
  assert.deepEqual([says([fire, mana(8), low]), says([fire, mana(0), low]), says([fire, mana(0), low, storm(1)])], [[1, 0], [3, 0], [3, 2]]);
  assert.deepEqual(says([fire, at(COLD, 6)]), [0, 1], 'a tier of a wanted modifier that is too low is an unwanted one'); assert.notEqual(E.solverKey(E.solverPosition(M, rare([fire, mana(8)]))), E.solverKey(E.solverPosition(M, rare([fire, mana(0)]))));
  // The limit follows the wanted modifiers on the ring that can be removed.
  const limit = mods => E.context.solverLimit(M, E.solverPosition(M, rare(mods))); assert.deepEqual([limit([]), limit([fire]), limit([cold]), limit([fire, cold]), limit([at(FIRE, 0, {fractured: true})]), limit([fire, at(COLD, 0, {fractured: true})])], [3, 2, 1, 1, 3, 2]);
  // The search without levels knows nothing of it, and has no such step.
  const G = E.solverGraph(C); assert.equal(G.M.lines, null); assert.ok(![...G.menu].some(a => a.removal === 'whittle')); assert.ok([...H.menu].some(a => a.removal === 'whittle')); assert.ok(H.positions > G.positions && H.positions < 5 * G.positions, `${G.positions} items, ${H.positions} with levels`);
});

test('at most two lines: the wanted modifiers with the least weight between them are held to the lower one', () => {
  const E = createEngine(); setPrices(E, {...MARKETS.LIVE_LIKE, [OMEN]: 60}); const ring = baseNamed(E, 'Ring'), flat = (name, tier) => E.flatten(ordinary(ring, name), tier);
  const C = Object.assign(E.planContext(ring, [flat(LIFE, 0), flat(MANA, 0), flat(FIRE, 0)], [flat(STORM, 6)], [flat(COLD, 1)], 82, 'rare', 'finish', {leftovers: true, startPrice: 4000}), {league: 'challenge'}), M = E.solverModel(C, {levels: true}), levels = [...M.T].map(t => E.context.modLevel(C, {id: t.id, ti: t.tier}));
  const all = [...new Set(levels)].sort((a, b) => a - b); assert.equal(all.length, 4, all.join(', ')); assert.equal(M.lines.length, 2); assert.equal(M.lines[0], all[0], 'the lowest one stays: it is the limit of most items'); assert.ok(all.includes(M.lines[1]));
  [...M.T].forEach((t, i) => { const line = M.lines[t.line - 1]; assert.ok(line <= levels[i] && !M.lines.some(l => l <= levels[i] && l > line), `${t.name}: level ${levels[i]}, held to ${line}`); });
  // The weight between two neighbours, added up here again: every other choice of the second line keeps less apart.
  const between = (a, b) => ring.mods.filter(m => !m.des && !m.crafted).reduce((n, m) => n + m.tiers.filter(t => t.ilvl <= 82 && t.ilvl >= a && t.ilvl < b).reduce((q, t) => q + t.weight, 0), 0); const parts = all.slice(1).map((l, i) => between(all[i], l));
  assert.equal(M.lines[1], all[1 + parts.indexOf(Math.max(...parts))], `${all.join(', ')}: ${parts.join(', ')}`);
});

test('the step is offered where the rules take the unwanted modifier for certain, and nowhere else; every step\'s results are those of the rules', () => {
  const {E, C, ring} = ringCraft({}, {basePrice: 5}), H = E.solverGraph(C, {levels: true}), M = H.M, at = (name, tier, extra) => E.sMod(ordinary(ring, name), tier, extra); let offered = 0, held = 0, compared = 0;
  // Every ring with the wanted modifiers on or off and up to two unwanted ones of every level.
  // (Only the Mana is known to the search by name; beside any other unwanted modifier it takes the average of the pool.)
  const wanted = [[], [at(FIRE, 0)], [at(COLD, 0)], [at(COLD, 2)], [at(FIRE, 0), at(COLD, 2)], [at(FIRE, 0, {fractured: true})], [at(COLD, 2, {fractured: true}), at(FIRE, 0)]];
  const spare = ring.mods.filter(x => !x.des && !x.essOnly && ![FIRE, COLD].includes(x.name)).flatMap(m => m.tiers.map((t, i) => t.ilvl <= 82 ? E.sMod(m, i) : null)).filter(Boolean), few = [at(MANA, 8), at(MANA, 0), at(COLD, 6), at(LIFE, 5), at(STORM, 0), at(STORM, 6)];
  for (const w of wanted) for (const junk of [[], ...spare.map(m => [m]), ...few.flatMap((a, i) => few.slice(i + 1).map(b => [a, b]))]) {
    const st = rare([...w, ...junk]); if (E.simStateError(st, C.cap)) continue; const s = E.solverPosition(M, st); if (s === 'dead') continue;
    for (const a of [...H.menu].filter(x => x.removal === 'whittle')) {
      const mine = E.solverOutcomes(M, s, a), refused = E.craftRefusal(C, st, a), gone = refused ? null : [...new Set(E.craftOutcomes(C, st, a).map(o => o.removed))], certain = !!gone && junk.length === 1 && gone.length === 1 && gone[0] === junk[0];
      // (Conservative in one case: a wanted modifier better than it has to be counts at the level of its worst good tier.)
      if (mine) { assert.ok(certain, `${st.mods.map(m => m.name).join(' | ')}: only what is sure`); offered++; } else if (certain) { held++; // (sure, and still not used: see above)
        assert.ok(w.some(m => m.ti < M.T.find(t => t.id === m.id).tier && !m.fractured), `${st.mods.map(m => m.name).join(' | ')}: held back although it is sure`); }
    }
    // Exact on rings without an unwanted modifier, or with one that the search knows by name; and the omen's step wherever it is offered on one.
    if (junk.length < 2) for (const a of H.menu) if (!['restart', 'rebuy', 'roll', 'mark'].includes(a.kind) && !a.two && (a.removal === 'whittle' ? E.solverOutcomes(M, s, a) : junk.every(m => [ordinary(ring, MANA).id, ordinary(ring, COLD).id].includes(m.id))) && stepAgainstRules(assert, E, C, H, st, a)) compared++;
  }
  assert.ok(offered > 200 && held < offered / 2 && compared > 600, `${offered} uses offered, ${held} held back, ${compared} steps compared`);
  // Not with a modifier on the ring whose level the position does not know.
  const des = ring.mods.find(m => m.des && m.type === 'suffix'), odd = [[at(FIRE, 0), at(MANA, 8), at(STORM, 6, {crafted: true})], [at(FIRE, 0), at(MANA, 8), E.sMod(des, 0)]]; for (const mods of odd) { const s = E.solverPosition(M, rare(mods)); assert.ok(s === 'dead' || E.solverOutcomes(M, s, whittle(E, C)) === null); }
});

// A full Rare ring: three prefixes and two suffixes of the highest levels there are, to keep, and a Lightning Resistance of
// level 13. Cold Resistance T3 or better wanted. A full ring takes no other modifier, so it has to lose one first.
// Tools that are not named have no price and are left out.
function fullRing(prices = {}, more = {}) {
  const E = createEngine(); setPrices(E, {[OMEN]: 1161.5, 'Chaos Orb': 12.1, 'Orb of Annulment': 123.9, 'Fracturing Orb': 5000, 'Greater Exalted Orb': 5000, 'Perfect Exalted Orb': 5000, ...prices}, {}); const ring = baseNamed(E, 'Ring'), cold = ordinary(ring, COLD), taken = new Set([...cold.groups, ...ordinary(ring, STORM).groups]), top = m => m.tiers[0].ilvl;
  const best = (side, n) => ring.mods.filter(m => !m.des && !m.essOnly && m.type === side && m.tiers[0].ilvl <= 82 && !m.groups.some(g => taken.has(g))).sort((a, b) => top(b) - top(a)).filter(m => !m.groups.some(g => taken.has(g)) && (m.groups.forEach(g => taken.add(g)), true)).slice(0, n), kept = [...best('prefix', 3), ...best('suffix', 2)];
  const C = Object.assign(E.planContext(ring, kept.map(m => E.flatten(m, 0)), [E.flatten(ordinary(ring, STORM), 6)], [E.flatten(cold, 2)], 82, 'rare', 'finish', {leftovers: true, startPrice: 30000, ...more}), {league: 'challenge'});
  return {E, C, ring, kept, cold, line: Math.min(...kept.map(top))};
}

test('one unwanted modifier of a low level on a full ring: a Chaos Orb with the omen until the wanted one comes; the cost worked out by hand', () => {
  const {E, C, ring, kept, cold, line} = fullRing({'Chaos Orb': 2000, 'Orb of Annulment': 5000}, {startPrice: 5000}), plan = E.solvePlan(C); assert.equal(plan.ok, true, plan.reason); assert.ok(uses(plan)); assert.ok(line > cold.tiers[2].ilvl, `the kept modifiers are of level ${line} or higher`);
  // By hand. The omen's orb takes the only unwanted modifier for certain and, the prefix side being full, adds a suffix beside
  // the two that are kept. With p it is a Cold Resistance that is good enough. With h it is a modifier of the level of a kept
  // one or higher: the omen might take a kept one then, so the ring is bought again. (At the price the orb has here a last
  // try without the omen, one time in six the right modifier, is not worth it.) Anything else goes with the next orb.
  const held = new Set(kept.flatMap(m => m.groups)), pool = ring.mods.filter(m => !m.des && !m.essOnly && m.type === 'suffix' && !m.groups.some(g => held.has(g))), sum = (m, ok) => m.tiers.filter((t, i) => t.ilvl <= 82 && ok(t, i)).reduce((n, t) => n + t.weight, 0);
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
  // What the page gets: the level of the unwanted modifier, in words and as numbers; the note; how the search was made.
  const first = plan.steps[0], lines = [...plan.solution.M.lines]; assert.deepEqual({...first.position.unwantedLevel}, {from: null, below: lines[0]}); assert.match(first.item, new RegExp(`the unwanted modifier has a level below ${lines[0]}$`));
  const items = [...plan.steps].filter(s => s.position.unwantedLevel).map(s => s.item); assert.ok(items.some(x => /has a level from \d+ to \d+$/.test(x)), items.join('\n'));
  const note = [...plan.caveats].filter(c => /^Omen of Whittling: the Chaos Orb takes/.test(c)); assert.equal(note.length, 1); assert.match(note[0], /That is not the tier.*look before you click/); assert.ok(plan.steps.every(s => !s.unconfirmed));
  assert.equal(plan.whittling.searched, true); assert.ok(plan.whittling.atBest <= plan.expected); assert.equal(plan.whittling.tooLarge, undefined); assert.deepEqual([...plan.notModelled], []);
  checkListedSteps(assert, plan, 'the ring');
  const sim = E.solverSimulate(C, plan.solution, 1500, 5, GUARD); assert.equal(sim.completed, sim.trials, JSON.stringify(sim.reasons)); assert.ok(agrees(plan.expected, sim), `${plan.expected} and ${sim.mean}`);
});

test('several unwanted modifiers: the omen waits until one is left, and no detour makes a high one low', () => {
  const omens = Object.fromEntries(['Orb of Annulment', 'Omen of Dextral Annulment', 'Omen of Sinistral Annulment', 'Omen of Dextral Erasure', 'Omen of Sinistral Erasure'].map(n => [n, 60])), {E, C, ring} = ringCraft({[OMEN]: 40, ...omens}), plan = E.solvePlan(C), S = plan.solution, M = S.M, at = (name, tier) => E.sMod(ordinary(ring, name), tier); assert.ok(plan.whittling.searched);
  const fire = at(FIRE, 0), cold = at(COLD, 0); assert.equal(E.solverOutcomes(M, E.solverPosition(M, rare([fire, cold, at(MANA, 8), at(STORM, 6)])), whittle(E, C)), null, 'of two it takes the lowest, and the position does not say which one that is');
  // In every item of the search: a step for the other side only leaves the one unwanted modifier of a side at its class, and a
  // wanted one that comes or goes changes nothing either.
  const G = E.solverGraph(C, {levels: true}), count = (s, x) => [...E.context.solverUnwanted(G.M, s)].filter(k => E.context.solverSideOf(G.M, k) === x).length, field = x => x === 'prefix' ? 'hp' : 'hs'; let seen = 0;
  G.states.forEach((s, i) => { if (s === 'dead' || s.pend) return; for (const x of ['prefix', 'suffix']) { if (count(s, x) !== 1) continue; const y = x === 'prefix' ? 'suffix' : 'prefix';
    for (const a of G.acts[i]) { const step = G.menu[a.m]; if (!(step.kind === 'chaos' && step.removal === y || step.kind === 'annul' && step.side === y || step.kind === 'exalt' && !step.two && step.side === y)) continue; for (const j of a.to) { const u = G.states[j]; if (u === 'dead' || count(u, x) !== 1) continue; seen++; assert.equal(u[field(x)], s[field(x)], `${E.solverDescribe(G.M, s)} => ${E.solverStepText(step)} => ${E.solverDescribe(G.M, u)}`); } } } });
  assert.ok(seen > 1000, `${seen} results`);
  // Among several on a side: a high one is gone only when a removal has hit it. By hand, for two others on the side of the
  // prefixes with the weight w below the lowest line: half the removals hit the high one, and then the other is low with w.
  const left = (stay, went, m) => [...E.context.solverHighestLeft(M, stay, went, m)].map(x => [...x]), w = M.within.prefix[1], top = M.lines.length + 1, share = c => M.within.prefix[c] - M.within.prefix[c - 1]; assert.ok(w > 0 && w < 1);
  const two = left(['prefix'], 'prefix', top); assert.deepEqual(two.map(x => x[1]), [1, 2, 3]); near(two[0][0], w / 2); near(two[1][0], share(2) / 2); near(two[2][0], share(3) / 2 + 1 / 2); const three = left(['prefix', 'prefix'], 'prefix', top); near(three[0][0], w * w / 3); near(three[1][0], 1 - w * w / 3);
  assert.deepEqual([left(['prefix'], 'prefix', 1), left(['prefix', 'prefix'], 'prefix', 1), left([], 'prefix', top)], [[[1, 1]], [[1, 1]], [[1, 0]]]);
  // The Mana of the starting ring is known, and low (level 1): next to it, the high one is the other one for certain.
  const kind = M.mustGo.get(ordinary(ring, MANA).id); assert.equal(M.known[kind], 1); assert.deepEqual(left([kind], 'prefix', top), [[1, 1]]); assert.deepEqual(left(['prefix'], kind, top), [[1, top]]);
  // Mana T1 on another ring is of level 75, between the lines: when the other one goes, what is left is of just that class.
  const higher = ringCraft({[OMEN]: 40, ...omens}, {junk: [MANA, 0]}), Q = E.solverModel(higher.C, {levels: true}), k75 = Q.mustGo.get(ordinary(ring, MANA).id); assert.deepEqual([Q.known[k75], [...E.context.solverHighestLeft(Q, [k75], 'prefix', top)].map(x => [...x])], [2, [[1, 2]]]);
  const sim = E.solverSimulate(C, S, 1500, 7, {maxActions: 20000, ...GUARD}); assert.equal(sim.completed, sim.trials, JSON.stringify(sim.reasons)); assert.ok(agrees(plan.expected, sim), `${plan.expected} and ${sim.mean}`);
});

test('three crafts on which a plan that lost sight of a level went round for ever: every try ends, and the number is right', () => {
  const crafts = [
    ['Shield (STR/INT)', 5, [['of Armour also applies to Elemental Damage', 2]], [['+# to Intelligence', 4], ['#% increased Block chance', 0], ['+# to Stun Threshold', 6]], [], {leftovers: true, startPrice: 500}],
    ['Boots (INT)', 60, [[MANA, 4], [COLD, 3]], [], [['+#% to Chaos Resistance', 2]], {leftovers: false, startPrice: 5000}],
    ['Crossbow', 5, [['of Physical Damage as Life', 2]], [['+# to Level of all Projectile Skills', 3], ['Grenade Skills have +# Cooldown Uses', 0], ['Adds # to # Physical Damage', 5]], [['#% increased Critical Hit Chance', 0]], {leftovers: true, startPrice: 50}],
  ];
  for (const [name, price, keep, junk, add, opts] of crafts) {
    const E = createEngine(); setPrices(E, {...MARKETS.CHEAP_OMENS, [OMEN]: price}); const base = baseNamed(E, name), flat = ([text, tier]) => { const found = base.mods.filter(m => !m.des && !m.essOnly && (m.name === text || m.name.includes(text) && !base.mods.some(q => q.name === text))); assert.equal(found.length, 1, `${name}: ${text}, ${found.map(m => m.name).join(' / ')}`); return E.flatten(found[0], tier); };
    const C = Object.assign(E.planContext(base, keep.map(flat), junk.map(flat), add.map(flat), 82, 'rare', 'finish', opts), {league: 'challenge'}), plan = E.solvePlan(C); assert.equal(plan.ok, true, plan.reason); assert.ok(uses(plan), name);
    // The bound comes from the search without levels: a number below it would be too good to be true.
    assert.ok(plan.whittling.atBest <= plan.expected * (1 + 1e-9), `${name}: ${plan.expected}, at best ${plan.whittling.atBest}`);
    const sim = E.solverSimulate(C, plan.solution, 400, 3, {maxActions: 400000, ...GUARD}), told = agreesWithPlan(E, plan, sim); assert.equal(sim.completed, sim.trials, `${name}: ${JSON.stringify(sim.reasons)}`); assert.ok(told.ok, `${name}: solver ${plan.expected.toFixed(1)}, played out ${sim.mean.toFixed(1)}, chance ${told.chance}`);
  }
});

test('similar rings where the omen is not used: too dear, no price, or the unwanted modifier has the higher level', () => {
  const a = ringCraft({[OMEN]: 200000}).plan(), plain = ringCraft().plan({levels: false}); assert.ok(!uses(a)); near(a.expected, plain.expected); assert.deepEqual({...a.whittling}, {searched: false, atBest: a.expected}, 'the bound says that nothing can be saved, so no search was made'); assert.equal(a.positions, plain.positions);
  const b = ringCraft({[OMEN]: undefined}).plan(); assert.ok(b.leftOut.includes(OMEN) && b.whittling === null); near(b.expected, plain.expected);
  // Lightning Resistance T1 has level 82 like Fire Resistance T1: the omen would take either. The first step is another one.
  const high = ringCraft({}, {junk: [STORM, 0]}).plan(); assert.equal(high.ok, true); assert.doesNotMatch(high.steps[0].step, /Whittling/); assert.match(high.steps[0].item, /the unwanted modifier has level 82 or higher/);
  // A cheap craft is not searched twice: what is left to pay never reaches the price of the omen.
  const E = createEngine(); setPrices(E, {...MARKETS.LIVE_LIKE, [OMEN]: 1161.5}); const ring = baseNamed(E, 'Ring'), flat = (name, tier) => E.flatten(ordinary(ring, name), tier), cheap = E.solvePlan(Object.assign(E.planContext(ring, [], [], [flat(LIFE, 2), flat(FIRE, 2)], 82, 'normal', 'custom', {basePrice: 5, leftovers: true}), {league: 'challenge'}));
  assert.ok(cheap.expected < 1161); assert.deepEqual({...cheap.whittling}, {searched: false, atBest: cheap.expected}); assert.ok(!cheap.caveats.some(c => /Whittling/.test(c)));
});

test('a wanted modifier of a low level: the omen is used before it is on the item, never after', () => {
  // Any Cold Resistance will do, also one of level 1. While it is missing the omen takes what is below Fire Resistance; once
  // it is there an unwanted modifier may well have the higher level, and the omen could take the Cold Resistance.
  const {E, C, ring} = ringCraft({[OMEN]: 60}, {cold: 7}), plan = E.solvePlan(C), S = plan.solution, M = S.M; assert.equal(plan.ok, true, plan.reason); assert.ok(uses(plan)); assert.equal(M.lines[0], ordinary(ring, COLD).tiers[7].ilvl);
  const cold = M.T.findIndex(t => t.id === ordinary(ring, COLD).id); let used = 0;
  S.states.forEach((s, i) => { const a = S.choice[i] && S.menu[S.choice[i].m]; if (a && a.removal === 'whittle') { used++; assert.ok(!s.t[cold] || s.f[cold], E.solverDescribe(M, s)); } }); assert.ok(used > 0);
  const sim = E.solverSimulate(C, S, 1500, 6, GUARD); assert.ok(agrees(plan.expected, sim), `${plan.expected} and ${sim.mean}`);
});

test('what nobody confirms is marked: the level of a crafted or desecrated modifier, and a fractured one with a lower level than the unwanted one', () => {
  // A ring with one of the kept modifiers crafted or fractured; a second one is there that an orb could take.
  const craft = (kept, junk) => {
    const E = createEngine(); setPrices(E, {...MARKETS.LIVE_LIKE, [OMEN]: 300, 'Chaos Orb': 12.1}); const ring = baseNamed(E, 'Ring'), flat = ([name, tier, more = {}]) => ({...E.flatten(ordinary(ring, name), tier), ...more});
    const C = Object.assign(E.planContext(ring, kept.map(flat), [flat(junk)], [flat([COLD, 2])], 82, 'rare', 'finish', {leftovers: false, startPrice: 20000}), {league: 'challenge'}), plan = E.solvePlan(C);
    assert.equal(plan.ok, true, plan.reason); assert.ok(uses(plan), 'the omen is in the plan'); const steps = [...plan.steps].filter(s => s.step && s.tools.includes(OMEN)), note = [...plan.caveats].filter(c => /^Omen of Whittling: the Chaos Orb takes/.test(c));
    assert.equal(note.length, 1); assert.ok([...plan.steps].every(s => !s.step || s.tools.includes(OMEN) || !(s.unconfirmed || []).includes('whittle_level')), 'only steps with the omen carry the code');
    return {steps, marked: steps.filter(s => (s.unconfirmed || []).includes('whittle_level')), note: note[0]};
  };
  const level = (name, tier) => { const E = createEngine(); return ordinary(baseNamed(E, 'Ring'), name).tiers[tier].ilvl; };
  const plain = craft([[FIRE, 0]], [MANA, 8]); assert.equal(plain.marked.length, 0); assert.doesNotMatch(plain.note, /Not confirmed/);
  const crafted = craft([[FIRE, 0, {crafted: true}]], [MANA, 8]), on = crafted.steps.filter(s => /Fire Resistance on \(crafted\)/.test(s.item)); assert.ok(on.length >= 3); assert.deepEqual(crafted.marked, on); assert.match(crafted.note, /Not confirmed in game: that a crafted or desecrated modifier counts with its own modifier level \(one player's report fits\)\.$/);
  // Fire Resistance T7, level 12, is fractured. It has no line of its own, and the unwanted modifier can be of a higher level:
  // then it goes only when the omen passes over what cannot be removed. Fire Resistance T1 is above it in any case.
  const kept = tier => [[FIRE, tier, {fractured: true}], [MANA, 0]], locked = craft(kept(6), [STORM, 4]), above = craft(kept(0), [STORM, 4]); assert.deepEqual([level(FIRE, 6), level(FIRE, 0), level(MANA, 0), level(COLD, 2)], [12, 82, 75, 60]);
  assert.ok(locked.steps.length >= 4 && locked.steps.every(s => /\(fractured\)/.test(s.item))); assert.deepEqual(locked.marked, locked.steps); assert.match(locked.steps[0].item, /the unwanted modifier has a level below 60$/); assert.ok(above.steps.length >= 4 && above.marked.length === 0); assert.doesNotMatch(above.note, /Not confirmed/);
  assert.match(locked.note, /Not confirmed in game: that the omen passes over a fractured modifier\.$/);
});

test('little room or little time: the narrow search, or the plan without the omen; the plan always says which', () => {
  const {E, C, plan: solve} = ringCraft(), size = E.solverGraph(C).positions, whole = E.solverGraph(C, {levels: true}).positions, full = solve(), plain = solve({levels: false}), best = full.whittling.atBest;
  assert.deepEqual({...full.whittling}, {searched: true, atBest: best}); assert.ok(full.converged && full.expected < 0.98 * plain.expected && best <= full.expected);
  const said = (plan, about) => [...plan.caveats].filter(c => about.test(c)), PART = /^Omen of Whittling was worked out only in part for this craft: .* A cheaper plan may exist, but none below .* the way the planner uses the omen\.$/, NOT = /^Omen of Whittling was not worked out for this craft: .* It could make the craft cheaper(, but not below .* the way the planner uses it)?\.$/;
  const check = (plan, what) => {
    if (!plan.ok) { assert.equal(plan.reason, 'search-limited', what); return plan.reason; }
    const w = plan.whittling, kind = w.tooLarge ? 'none' : w.narrow ? 'narrow' : 'whole'; assert.equal(w.searched, kind !== 'none', what); assert.deepEqual([said(plan, PART).length, said(plan, NOT).length], [kind === 'narrow' ? 1 : 0, kind === 'none' ? 1 : 0], what);
    // A lower limit is only stated when it is one, and a plan that is not known to be the cheapest never passes for it.
    if (w.atBest != null) near(w.atBest, best, what); else assert.ok(kind !== 'narrow' && !/not below/.test(said(plan, NOT)[0] || ''), what);
    if (kind === 'narrow') assert.equal(plan.converged, false, what); if (plan.expected > full.expected * (1 + 1e-9)) assert.ok(!plan.converged || kind === 'none', `${what}: ${plan.expected} ex and nothing said`);
    assert.ok(plan.expected <= plain.expected * (1 + 1e-9) || !plan.converged, what); return kind;
  };
  // Room: the second search may have twice as many items as the first one.
  assert.ok(3 * size > 700 && whole > 1000, `${size} and ${whole} items`); assert.deepEqual([size, 350, 600].map(maxStates => check(solve({maxStates}), `at most ${maxStates} items`)), ['none', 'narrow', 'whole']);
  const narrow = solve({maxStates: 350}); assert.ok(uses(narrow) && narrow.expected < plain.expected); { const sim = E.solverSimulate(C, narrow.solution, 1500, 9, GUARD); assert.equal(sim.completed, sim.trials); assert.ok(agrees(narrow.expected, sim), `${narrow.expected} and ${sim.mean}`); }
  // Time: a clock that jumps after so many looks at it. The first plan and the bound took "to" of 1,000 milliseconds: the whole
  // search needs twice that again, the narrow one as much again, and neither begins with less than 300 left.
  const timed = (after, to, more = {}) => { let looks = 0; const plan = E.solvePlan(C, {maxMs: 1000, now: () => looks++ < after ? 0 : to, ...more}); return {plan, looks}; }, {looks} = timed(Infinity, 0, {levels: false});
  assert.deepEqual([250, 330, 340, 500, 510, 900].map(to => check(timed(looks, to).plan, `${to} of 1,000 gone`)), ['whole', 'whole', 'narrow', 'narrow', 'none', 'none']);
  // The clock jumps to the end at any look: before the first plan, in the middle of it, in the bound, in the second search.
  const kinds = {}, all = timed(Infinity, 0).looks; assert.ok(all > looks + 5); for (let after = 0; after <= all; after++) { const kind = check(timed(after, 5000).plan, `the time is up after ${after} looks`); kinds[kind] = (kinds[kind] || 0) + 1; } assert.ok(kinds.none >= 3 && kinds.whole >= 1, JSON.stringify(kinds));
  // Through the Node API.
  const ring = baseNamed(E, 'Ring'), id = (name, tier) => ({id: ordinary(ring, name).id, tier}), r = planItem(createEngine(), {baseId: Object.keys(E.BASES).find(k => E.BASES[k] === ring), targets: [id(COLD, 5)], start: {rarity: 'rare', keep: [id(FIRE, 0)], remove: [id(MANA, 8)]}, startPrice: 20000, prices: {...MARKETS.LIVE_LIKE, [OMEN]: 1161.5}, solver: {trials: 200, simMs: 0}});
  assert.equal(r.solver.ok, true); assert.ok(r.solver.tools.includes(OMEN)); assert.equal(r.solver.whittling.searched, true); assert.equal(r.solver.simulated.agrees, true, r.solver.simulated.note);
});

test('a larger craft: with loops of more than 400 items the visits still add up to its cost; when the whole search hits its limit the narrow one is made', () => {
  const E = createEngine(); setPrices(E, {...MARKETS.LIVE_LIKE, [OMEN]: 300}); const ring = baseNamed(E, 'Ring'), flat = (name, tier) => E.flatten(ordinary(ring, name), tier);
  const C = Object.assign(E.planContext(ring, [flat(LIFE, 0), flat(MANA, 0), flat(FIRE, 0)], [flat(STORM, 6)], [flat(COLD, 1)], 82, 'rare', 'finish', {leftovers: true, startPrice: 4000}), {league: 'challenge'});
  const plan = E.solvePlan(C), S = plan.solution, P = E.context.solverPassing(S), {chain} = P; assert.equal(plan.ok, true, plan.reason); assert.ok(uses(plan));
  // (3,100 items, 13,735 with levels: with 12,000 allowed the whole search is begun and given up.)
  const tight = E.solvePlan(C, {maxStates: 6000}), size = E.solverGraph(C).positions; assert.ok(3 * size < 12000 && plan.positions > 12000, `${size} and ${plan.positions} items`); assert.deepEqual([tight.ok, tight.whittling.searched, tight.whittling.narrow, tight.converged, uses(tight)], [true, true, true, false, true]); assert.ok(tight.expected >= plan.expected * (1 - 1e-9) && tight.expected < 1.01 * plan.expected && tight.whittling.atBest <= plan.expected);
  assert.ok(Math.max(...[...E.context.solverLoops(chain.succ)].map(g => g.length)) > 400, 'too large for the elimination');
  near(chain.ids.reduce((sum, i, v) => sum + (chain.results[v] ? P.visits[v] * S.cost[S.choice[i].m] : 0), 0), plan.expected, 'visits times prices'); near(P.finishes * chain.ids.reduce((sum, i, v) => sum + (S.done[i] ? P.visits[v] : 0), 0), P.finishes, 'a craft finishes once');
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
    const taken = start.mods, others = base.mods.filter(m => !m.des && !m.essOnly && m.tiers.length > 1 && !taken.some(x => x.id === m.id || x.groups.some(g => m.groups.includes(g)))), m = pick(R, others), targets = R() < 0.7 ? [E.flatten(m, Math.floor(R() * m.tiers.length))] : [];
    const keep = taken.slice(0, pick(R, [1, 2])), junk = taken.slice(keep.length); if (!junk.length && !targets.length) continue;
    const opts = {leftovers: R() < 0.5, startPrice: pick(R, [50, 500, 5000]), basePrice: pick(R, [null, null, 5])}, C = Object.assign(E.planContext(base, keep, junk, targets, 82, 'rare', 'finish', opts), {league: 'challenge'}); if (E.craftGoalError(C)) continue;
    const plan = E.solvePlan(C, {maxStates: 9000}), what = `${base.name}, kept ${keep.map(x => x.name).join(' + ')}, to remove ${junk.map(x => x.name).join(' + ')}, to add ${targets.map(x => x.name).join(' + ') || 'nothing'}, ${JSON.stringify(opts)}`;
    if (!plan.ok) { tally.reasons[plan.reason] = (tally.reasons[plan.reason] || 0) + 1; continue; }
    const plain = E.solvePlan(C, {maxStates: 9000, levels: false}); assert.ok(plan.expected <= plain.expected * (1 + 1e-9), what); assert.ok(!plan.whittling || plan.whittling.atBest == null || plan.whittling.atBest <= plan.expected * (1 + 1e-6), `${what}: at best ${plan.whittling && plan.whittling.atBest}, plan ${plan.expected}`);
    const sim = E.solverSimulate(C, plan.solution, plan.expected > 3000 ? 250 : 600, 400 + tally.drawn, {maxActions: 400000, ...GUARD});
    assert.equal(sim.completed, sim.trials, `${what}: ${JSON.stringify(sim.reasons)}`); const told = agreesWithPlan(E, plan, sim); assert.ok(told.ok, `${what}: solver ${plan.expected.toFixed(1)}, played out ${sim.mean.toFixed(1)} ± ${sim.standardError.toFixed(1)}, chance ${told.chance}`);
    if (told.chance <= 0.25) tally.telling++; checkListedSteps(assert, plan, what); assert.equal(plan.caveats.some(c => /^Omen of Whittling: the Chaos Orb takes/.test(c)), uses(plan), what);
    tally.plans++; if (uses(plan)) tally.used++; if (plan.whittling && plan.whittling.searched) tally.searched++;
  }
  t.diagnostic(`${tally.drawn} crafts drawn, ${tally.plans} plans checked (${tally.telling} of them telling), ${tally.searched} searched with levels, ${tally.used} use the omen; without a plan: ${JSON.stringify(tally.reasons)}`);
  assert.ok(tally.telling >= 12 && tally.used >= 7, JSON.stringify(tally));
});
