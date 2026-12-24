'use strict';
// Perfect Essences, Corrupted Essences and Alloys on a Rare item: "Removes a random modifier and augments a Rare item
// with a new guaranteed modifier".
//
// 1. The data: the modifiers that only an essence or alloy gives.
// 2. The rule functions: what the step removes, with either Crystallisation omen and with none; what it refuses.
// 3. Essence of the Breach: a modifier that is crafted and fractured at once.
// 4. The search: its summary of the step against the rule functions; a method players use, as a benchmark; random
//    crafts that are after such a modifier, played out.
const test = require('node:test');
const assert = require('node:assert/strict');
const {createEngine, planItem} = require('../engine.cjs');
const {prng, pick, randomStart, contextOf} = require('./support/random-crafts.cjs');
const {playedThrough, checkListedSteps} = require('./support/solver-kit.cjs');
const {MARKETS} = require('./support/markets.cjs');
const {setPrices} = require('./support/fixed-prices.cjs');
const checker = require('./checker/rules.cjs');

// POE2_CHECK_SEED=n runs the random parts on other crafts (used for the verification rounds).
const SHIFT = Number(process.env.POE2_CHECK_SEED || 0) * 1000003;
const GUARD = {maxMs: 60000};
const agrees = (expected, sim) => Math.abs(sim.mean - expected) <= 4 * sim.standardError + 0.02 * expected;
const baseNamed = (E, name) => Object.values(E.BASES).find(b => b.name === name);
const BATTLE = 'Perfect Essence of Battle', SKILLS = '+# to Level of all Attack Skills', BREACH = 'Essence of the Breach', QUALITY = '+#% to Maximum Quality';
const DEXTRAL = 'Omen of Dextral Crystallisation', SINISTRAL = 'Omen of Sinistral Crystallisation';
const item = (rarity, mods = [], flags = {}) => ({rarity, mods, corrupted: false, sanctified: false, mirrored: false, ...flags});
const total = list => list.reduce((n, o) => n + o.p, 0);

// A two-handed mace: three prefixes and three suffixes that share no group, and the essence's own suffix.
function maceSet(E) {
  const mace = baseNamed(E, 'Two Hand Mace'), skills = mace.mods.find(m => m.name === SKILLS && m.essOnly), taken = new Set(skills.groups);
  const apart = side => mace.mods.filter(m => !m.des && !m.essOnly && m.type === side).filter(m => {
    if (m.groups.some(g => taken.has(g))) return false; m.groups.forEach(g => taken.add(g)); return true; });
  const [p1, p2, p3, spare] = apart('prefix'), suffixes = apart('suffix').slice(0, 3);
  assert.ok(spare); assert.equal(suffixes.length, 3);
  return {mace, skills, prefixes: [p1, p2, p3], spare, suffixes};
}
const stepFor = (E, C, essence, side) => E.craftMenu(C).find(a => a.kind === 'essence_replace' && a.random && a.essence === essence && a.side === side);

// ---------- 1. the data ----------

test('the data holds the modifiers that only an essence or alloy gives, each with what gives it; none of them can roll', () => {
  const E = createEngine(), names = new Set(), perBase = {};
  for (const base of Object.values(E.BASES)) for (const m of base.mods.filter(x => x.essOnly)) {
    assert.ok(!m.des && m.ess.length > 0 && m.tiers.every(t => t.weight === 0), `${base.name}: ${m.name}`);
    m.ess.forEach(e => { names.add(e.n); assert.ok(Number.isInteger(e.ti) && m.tiers[e.ti].ilvl === e.lvl, `${base.name}: ${e.n} gives a tier the data has`); });
    perBase[base.name] = (perBase[base.name] || 0) + 1;
  }
  // 19 Perfect Essences, 13 Alloys, five Corrupted Essences (Essence of Hysteria gives ordinary modifiers), and the
  // few lower essences whose modifier does not roll either.
  const list = [...names];
  assert.equal(list.filter(n => n.startsWith('Perfect Essence of ')).length, 19);
  assert.equal(list.filter(n => n.endsWith(' Alloy')).length, 13);
  for (const n of ['Essence of Delirium', 'Essence of Horror', 'Essence of Insanity', 'Essence of the Abyss', BREACH]) assert.ok(names.has(n), n);
  // Everything that works on a Rare item is marked so; an alloy is never a Magic-item essence.
  for (const base of Object.values(E.BASES)) for (const m of base.mods) for (const e of m.ess || [])
    if (e.n.startsWith('Perfect ') || e.n.endsWith(' Alloy')) assert.equal(e.kind, 'r', `${base.name}: ${e.n}`);
  // A roll never gives one of them: no weighted table holds one.
  const {mace} = maceSet(E), C = Object.assign(E.planContext(mace, [], [], [], 82, 'normal', 'custom', {}), {league: 'challenge'});
  for (const side of ['any', 'prefix', 'suffix']) assert.ok(C.table(side, 0).items.every(c => !c.mod.essOnly), side);
  assert.equal(E.weightsKnown(mace), true);
  // Time-Lost jewels have none, and a base without weights is still told apart by the modifiers that roll.
  assert.ok(Object.values(E.BASES).filter(b => b.timeless).every(b => !b.mods.some(m => m.essOnly)));
  // The modifier of Essence of the Breach has the level of the game's own table (72), not the 1 of the data's source.
  const ring = baseNamed(E, 'Ring'), quality = ring.mods.find(m => m.name === QUALITY && m.essOnly);
  assert.deepEqual([quality.type, quality.tiers.length, quality.tiers[0].ilvl, quality.ess[0].lvl], ['prefix', 1, 72, 72]);
});

// ---------- 2. the rule functions ----------

test('a Perfect Essence on a Rare item: one of the modifiers it can remove goes, at equal chances, and its own modifier comes as the crafted one', () => {
  const E = createEngine(), {mace, skills, prefixes, suffixes} = maceSet(E), C = Object.assign(E.planContext(mace, [], [], [], 82, 'normal', 'custom', {}), {league: 'challenge'});
  const mod = (raw, extra) => E.sMod(raw, raw.tiers.length - 1, extra), [p1, p2, p3] = prefixes.map(m => mod(m)), [s1, s2, s3] = suffixes.map(m => mod(m));
  const dextral = stepFor(E, C, BATTLE, 'suffix'), sinistral = stepFor(E, C, BATTLE, 'prefix'), plain = stepFor(E, C, BATTLE, 'any');
  assert.deepEqual(Object.keys(dextral.ledger).sort(), ['ess:' + BATTLE, 'omen:dex_cryst']);
  assert.deepEqual(Object.keys(sinistral.ledger).sort(), ['ess:' + BATTLE, 'omen:sin_cryst']); assert.deepEqual(Object.keys(plain.ledger), ['ess:' + BATTLE]);
  const removed = (st, a) => [...E.craftOutcomes(C, st, a)].map(o => o.removed.id).sort(), ids = list => list.map(m => m.id).sort();
  const full = item('rare', [p1, p2, p3, s1, s2]);
  // With Omen of Dextral Crystallisation only a suffix can go: the method "protect full prefixes, then swap a suffix".
  const out = E.craftOutcomes(C, full, dextral);
  assert.deepEqual(removed(full, dextral), ids([s1, s2])); assert.ok(out.every(o => Math.abs(o.p - 0.5) < 1e-12));
  for (const o of out) {
    assert.deepEqual([o.rarity, o.added.id, o.added.crafted, o.added.fractured, o.added.type], ['rare', skills.id, true, false, 'suffix']);
    const after = E.craftResultState(full, o);
    assert.equal(after.mods.length, 5); assert.equal(E.simStateError(after, C.cap), null);
    assert.ok([p1, p2, p3].every(p => after.mods.some(m => m.id === p.id)), 'no prefix can be lost');
  }
  // With the other omen a prefix goes; with none, any of the five.
  assert.deepEqual(removed(full, sinistral), ids([p1, p2, p3])); assert.deepEqual(removed(full, plain), ids([p1, p2, p3, s1, s2]));
  assert.ok(E.craftOutcomes(C, full, plain).every(o => Math.abs(o.p - 0.2) < 1e-12));
  // One is always removed, even with slots open; a fractured modifier is never the one.
  assert.deepEqual(removed(item('rare', [p1, s1]), plain), ids([p1, s1]));
  assert.deepEqual(removed(item('rare', [p1, p2, p3, mod(suffixes[0], {fractured: true}), s2]), dextral), [s2.id]);
  // The draw gives the same results as the list.
  const R = E.mulberry(7), seen = new Set(); for (let i = 0; i < 60; i++) seen.add(E.craftDraw(C, full, dextral, R).removed.id);
  assert.deepEqual([...seen].sort(), ids([s1, s2]));
  // What is refused, and why.
  const refusal = (st, a, ctx = C) => E.craftRefusal(ctx, st, a);
  assert.equal(refusal(item('rare', [p1, p2, p3]), dextral), 'no_removable_modifier', 'no suffix to take');
  assert.equal(refusal(item('rare', [p1, mod(suffixes[0], {fractured: true})]), dextral), 'no_removable_modifier', 'only a fractured suffix');
  assert.equal(refusal(item('magic', [p1]), plain), 'wrong_essence_rarity');
  assert.equal(refusal(item('rare', [p1, mod(suffixes[0], {crafted: true})]), plain), 'crafted_slot_occupied', 'it does not replace a crafted modifier');
  assert.equal(refusal(item('rare', [p1, s1], {corrupted: true}), plain), 'item_cannot_be_modified');
  assert.equal(refusal(item('rare', [p1, s1]), plain, Object.assign(E.planContext(mace, [], [], [], 71, 'normal', 'custom', {}), {league: 'challenge'})), 'essence_above_item_level',
    'not confirmed that an essence works below its modifier\'s level, so the planner does not use it there');
  assert.equal(refusal(item('rare', [p1, E.sMod(skills, 0, {crafted: false})]), plain), 'illegal_essence_output', 'a modifier of its group is on the item');
  // The new modifier needs a slot on its own side. With that side full the omen has to name it: an omen for the
  // other side is refused by the game, and without an omen the planner does not rely on the removal coming from it.
  const suffixesFull = item('rare', [p1, s1, s2, s3]);
  assert.equal(refusal(suffixesFull, sinistral), 'essence_needs_room_on_its_side'); assert.equal(refusal(suffixesFull, plain), 'essence_needs_room_on_its_side');
  assert.deepEqual(removed(suffixesFull, dextral), ids([s1, s2, s3]));
  // The tested strategies' own step is as it was: only when exactly one modifier can be hit.
  const certain = E.craftMenu(C).find(a => a.kind === 'essence_replace' && !a.random && a.essence === BATTLE && a.side === 'suffix');
  assert.equal(refusal(full, certain), 'unsafe_essence_replacement'); assert.equal(E.craftOutcomes(C, item('rare', [p1, s1]), certain).length, 1);
  // The independent checker lists the same results for the same tools, and allows what the planner holds back from.
  const says = (st, tools) => checker.use({base: mace, itemLevel: 82, rarity: st.rarity, mods: st.mods.map(m => ({id: m.id, tier: m.ti, crafted: !!m.crafted, fractured: !!m.fractured})),
    corrupted: false, sanctified: false, mirrored: false, plusSuffix: 0, plusCrafted: 0, pending: 0, owed: null}, tools);
  assert.deepEqual(says(full, [BATTLE, DEXTRAL]).results.map(r => r.removed.id).sort(), ids([s1, s2]));
  assert.deepEqual(says(full, [BATTLE]).results.map(r => r.removed.id).sort(), ids([p1, p2, p3, s1, s2]));
  assert.equal(says(suffixesFull, [BATTLE, SINISTRAL]).rule, 'omen-points-away');
  assert.deepEqual(says(suffixesFull, [BATTLE]).results.map(r => r.removed.id).sort(), ids([s1, s2, s3]), 'players report that the removal then comes from the full side');
});

// ---------- 3. Essence of the Breach ----------

test('Essence of the Breach adds a modifier that is crafted and fractured: it uses the crafted slot, is never removed, and closes the Fracturing Orb', () => {
  const E = createEngine(), ring = baseNamed(E, 'Ring'), C = Object.assign(E.planContext(ring, [], [], [], 82, 'normal', 'custom', {}), {league: 'challenge'});
  const plainMods = side => ring.mods.filter(m => !m.des && !m.essOnly && m.type === side).filter((m, i, list) => list.findIndex(x => x.groups.some(g => m.groups.includes(g))) === i).slice(0, 3);
  const mod = raw => E.sMod(raw, raw.tiers.length - 1), [p1, p2] = plainMods('prefix').map(mod), [s1, s2, s3] = plainMods('suffix').map(mod);
  const breach = stepFor(E, C, BREACH, 'suffix'), st = item('rare', [p1, p2, s1, s2]);
  const out = E.craftOutcomes(C, st, breach);
  assert.equal(out.length, 2);
  for (const o of out) assert.deepEqual([o.added.name, o.added.type, o.added.crafted, o.added.fractured], ['+20% to Maximum Quality', 'prefix', true, true]);
  const after = E.craftResultState(st, out[0]), quality = after.mods.find(m => m.crafted);
  assert.equal(E.simStateError(after, C.cap), null);
  // It is fractured: no removal can take it, and the item takes no Fracturing Orb although it has four other modifiers.
  const four = Object.assign({}, after, {mods: after.mods.concat([s3])});
  assert.equal(E.craftRefusal(C, four, {kind: 'fracture', ledger: {'orb:fracture': 1}}), 'ineligible_fracture');
  for (const a of E.legalCraftActions(C, four).filter(x => x.kind === 'annul' || x.kind === 'chaos')) for (const o of E.craftOutcomes(C, four, a)) assert.notEqual(o.removed, quality);
  // It is the crafted modifier: no other essence afterwards.
  assert.ok(E.legalCraftActions(C, after).every(a => a.kind !== 'essence_replace'));
  // Below item level 72 (the level of its modifier in the game's own table) the planner does not use it.
  const low = Object.assign(E.planContext(ring, [], [], [], 71, 'normal', 'custom', {}), {league: 'challenge'});
  assert.equal(E.craftRefusal(low, st, stepFor(E, low, BREACH, 'suffix')), 'essence_above_item_level');
  // The checker, from the essence's own text: the added modifier is marked fractured.
  const says = checker.use({base: ring, itemLevel: 82, rarity: 'rare', mods: st.mods.map(m => ({id: m.id, tier: m.ti, crafted: false, fractured: false})),
    corrupted: false, sanctified: false, mirrored: false, plusSuffix: 0, plusCrafted: 0, pending: 0, owed: null}, [BREACH, DEXTRAL]);
  assert.equal(says.results.length, 2); assert.ok(says.results.every(r => r.added.crafted && r.added.fractured));
  assert.ok(checker.after({base: ring, itemLevel: 82, rarity: 'rare', mods: [], pending: 0}, says.results[0]).mods.every(m => m.fractured && m.crafted));
  // The tested strategies' recipe for it is the same modifier.
  const wanted = E.flatten(ring.mods.find(m => m.name === QUALITY && m.essOnly), 0);
  const recipe = E.context.simEssenceRecipe(C, wanted, 'r');
  assert.deepEqual([recipe.name, recipe.output.crafted, recipe.output.fractured], [BREACH, true, true]);
});

// ---------- 4. the search ----------

// A mace with three kept prefixes, and Perfect Essence of Battle for "+3 to Level of all Attack Skills".
function maceCraft(prices, opts = {}) {
  const E = createEngine(); setPrices(E, {...MARKETS.LIVE_LIKE, [BATTLE]: 300, [DEXTRAL]: 40, [SINISTRAL]: 40, ...prices});
  const {mace, skills, prefixes, spare, suffixes} = maceSet(E), keep = opts.noPrefixes ? [] : prefixes.map(m => E.flatten(m, 1));
  const onItem = (opts.suffixes || []).map(([i, extra]) => Object.assign(E.flatten(suffixes[i], suffixes[i].tiers.length - 1), extra));
  const kept = onItem.filter(m => m.keeper), junk = onItem.filter(m => !m.keeper);
  const C = Object.assign(E.planContext(mace, keep.concat(kept), junk, [Object.assign(E.flatten(skills, 0), {must: true})], 82, 'rare', 'finish', opts.ctx || {}), {league: 'challenge'});
  return {E, C, mace, skills, prefixes, spare, suffixes};
}

// The search's results for one step on one item against the rule functions': the same positions with the same
// chances, or no step where the rules refuse. Returns whether the step was allowed.
function sameAsRules(E, C, M, st, a) {
  const s = E.solverPosition(M, st), mine = E.solverOutcomes(M, s, a), why = `${st.mods.map(m => m.name).join(' | ')}; ${a.essence}, ${a.side}`;
  assert.notEqual(s, 'dead', why);
  if (E.craftRefusal(C, st, a)) { assert.equal(mine, null, `refused by the rules, so no step: ${why}`); return false; }
  assert.ok(mine, `allowed by the rules: ${why}`);
  const real = new Map(), got = new Map();
  for (const o of E.craftOutcomes(C, st, a)) { const k = E.solverKey(E.solverPosition(M, E.craftResultState(st, o))); real.set(k, (real.get(k) || 0) + o.p); }
  for (const [p, u] of mine) { const k = E.solverKey(u); got.set(k, (got.get(k) || 0) + p); }
  assert.deepEqual([...got.keys()].sort(), [...real.keys()].sort(), why);
  for (const [k, p] of real) assert.ok(Math.abs(p - got.get(k)) < 1e-12, `${why}: ${p} against ${got.get(k)}`);
  return true;
}

test('the search\'s summary of the essence step agrees with the rule functions on every item of a hand-made set', () => {
  const {E, C, skills, prefixes, spare, suffixes} = maceCraft({}, {ctx: {leftovers: true}}), M = E.solverModel(C);
  const mod = (raw, extra) => E.sMod(raw, raw.tiers.length - 1, extra), P = prefixes.map(m => E.sMod(m, 1)), S = suffixes.map(m => mod(m));
  const items = [[...P, S[0]], [...P, S[0], S[1]], [...P, S[0], S[1], S[2]], [P[0], S[0], S[1], S[2]], [P[0], P[1], S[0]], [...P], [P[0]],
    [...P, mod(suffixes[0], {fractured: true}), S[1]], [...P, mod(suffixes[0], {crafted: true}), S[1]], [P[0], mod(spare, {fractured: true}), S[0]], [P[0], P[1], mod(spare), S[0], S[1]]];
  let compared = 0, refused = 0;
  for (const mods of items) for (const a of E.craftMenu(C).filter(x => x.kind === 'essence_replace' && x.random && x.essence === BATTLE)) {
    if (sameAsRules(E, C, M, item('rare', mods), a)) compared++; else refused++;
  }
  assert.ok(compared >= 18 && refused >= 8, `${compared} compared, ${refused} refused`);
  assert.equal(skills.essOnly, true);
});

test('benchmark, "protect full prefixes, then swap a suffix": the method can be written, costs the essence and its omen, and the plan costs no more', () => {
  // Three good prefixes, two suffixes the player does not care about. The method: Omen of Dextral Crystallisation and
  // Perfect Essence of Battle. Whichever suffix goes, the prefixes stay and the skill levels come.
  const whatever = [[0, {keeper: true, must: false}], [1, {keeper: true, must: false}]];
  const method = (item, steps) => steps.find(x => x.step.kind === 'essence_replace' && x.step.essence === BATTLE && x.step.side === 'suffix');
  const seen = {};
  for (const omen of [40, 2500]) {
    const {E, C, skills, prefixes} = maceCraft({[DEXTRAL]: omen}, {suffixes: whatever, ctx: {atLeast: 4}}), plan = E.solvePlan(C);
    assert.equal(plan.ok, true, plan.reason);
    assert.deepEqual({...plan.goal, must: plan.goal.must.length}, {wanted: 6, atLeast: 4, must: 4, leftovers: false});
    const followed = E.solverFollow(plan.solution, method);
    assert.equal(followed.ok, true, `the method can be written with the steps the search knows: ${followed.reason}`);
    assert.ok(Math.abs(followed.expected - (300 + omen)) < 1e-9, `${followed.expected}`);
    assert.deepEqual([...followed.tools].sort(), [DEXTRAL, BATTLE].sort());
    assert.ok(plan.expected <= followed.expected * (1 + 1e-9), `plan ${plan.expected.toFixed(1)}, method ${followed.expected.toFixed(1)}`);
    seen[omen] = plan;
    // Played out, every finished mace has the three prefixes and the skill levels.
    const policy = E.solverPolicy(C, plan.solution), rng = E.mulberry(3);
    for (let i = 0; i < 60; i++) {
      const trial = E.simTrial(C, policy, rng, {maxActions: 20000}); assert.equal(trial.status, 'completed', trial.reason);
      const ids = [...trial.terminalState.mods].map(m => m.id);
      assert.ok(prefixes.every(p => ids.includes(p.id)) && ids.includes(skills.id), 'three prefixes and the skill levels');
    }
  }
  // At 40 ex for the omen the plan is the method. It says what the step may remove and that the chances are assumed.
  assert.ok(Math.abs(seen[40].expected - 340) < 1e-9); assert.deepEqual([...seen[40].tools].sort(), [DEXTRAL, BATTLE].sort());
  assert.ok(seen[40].caveats.some(c => /removes one modifier before it adds its own/.test(c)));
  // (At 2,500 ex for the omen the method is still the cheapest way on this market: every other way risks a prefix,
  // and putting one back costs more.)
  assert.ok(Math.abs(seen[2500].expected - 2800) < 1e-6, `${seen[2500].expected.toFixed(1)} ex`);
  // Where nothing on the item has to stay, the omen is not needed: the plan uses the essence alone.
  const bare = maceCraft({[DEXTRAL]: 2500, [SINISTRAL]: 2500}, {noPrefixes: true, suffixes: [[0, {keeper: true, must: false}]], ctx: {atLeast: 1}}), alone = bare.E.solvePlan(bare.C);
  assert.equal(alone.ok, true, alone.reason); assert.ok(Math.abs(alone.expected - 300) < 1e-9, `${alone.expected}`); assert.deepEqual([...alone.tools], [BATTLE]);
});

test('the gamble: with a wanted suffix beside a junk one the essence takes either at 50 %; the plan starts with it, and its number agrees with the plan played out', () => {
  // One suffix is wanted (kept, a must), the other is marked for removal.
  const {E, C} = maceCraft(MARKETS.CHEAP_OMENS, {suffixes: [[0, {keeper: true}], [1, {}]]}), plan = E.solvePlan(C);
  assert.equal(plan.ok, true, plan.reason);
  const S = plan.solution, first = S.choice[S.start], step = S.menu[first.m];
  assert.deepEqual([step.kind, step.essence, step.side, step.random], ['essence_replace', BATTLE, 'suffix', true]);
  assert.deepEqual([...first.p], [0.5, 0.5], 'either suffix');
  // The search carries only the essence steps that can give a wanted modifier, each once: the game's own step.
  const essenceSteps = [...S.menu].filter(a => a.kind === 'essence_upgrade' || a.kind === 'essence_replace');
  assert.deepEqual(essenceSteps.map(a => `${a.essence} ${a.side} ${!!a.random}`).sort(), ['any', 'prefix', 'suffix'].map(side => `${BATTLE} ${side} true`));
  const done = [...first.to].map(i => E.solverDone(S.M, S.states[i]));
  assert.deepEqual(done.sort(), [false, true], 'one of the two results is the finished item');
  assert.ok(plan.expected > 340 && plan.expected < 2000, `${plan.expected.toFixed(1)} ex`);
  const sim = E.solverSimulate(C, S, 3000, 9, GUARD);
  assert.equal(sim.completed, sim.trials, JSON.stringify(sim.reasons));
  assert.ok(agrees(plan.expected, sim), `solver ${plan.expected.toFixed(1)}, played out ${sim.mean.toFixed(1)} ± ${sim.standardError.toFixed(1)}`);
});

test('through the Node API a modifier that only an essence gives is asked for by its id like any other; the plan and the tested strategy agree when the swap is certain', () => {
  const E = createEngine(), {mace, skills, prefixes, suffixes} = maceSet(E), baseId = Object.keys(E.BASES).find(k => E.BASES[k] === mace);
  const r = planItem(E, {baseId, itemLevel: 82, targets: [{id: skills.id, tier: 0, must: true}], solver: {trials: 200, sensitivity: false, compare: false},
    start: {rarity: 'rare', keep: prefixes.map(m => ({id: m.id, tier: 1})), remove: [{id: suffixes[1].id, tier: suffixes[1].tiers.length - 1}]},
    prices: {...MARKETS.CHEAP_OMENS, [BATTLE]: 300, [DEXTRAL]: 40, [SINISTRAL]: 40}, search: {screenN: 8, finalN: 20, screenMs: 0, finalMs: 0, minTrials: 5}});
  assert.equal(r.ok, true, r.reason); assert.equal(r.solver.ok, true, r.solver.reason);
  assert.ok(Math.abs(r.solver.expectedExalted - 340) < 1e-9 && Math.abs(r.budgetExalted - 340) < 1e-9, `${r.solver.expectedExalted} and ${r.budgetExalted}`);
  assert.deepEqual([...r.solver.tools].sort(), [DEXTRAL, BATTLE].sort());
});

test('on random crafts that are after a modifier only an essence or alloy gives, the solver\'s number agrees with the plan played out on full items', t => {
  const R = prng(7711 + SHIFT), tally = {plans: 0, withStart: 0, swaps: 0, drawn: 0, reasons: {}};
  while (tally.plans < 14 && tally.drawn < 400) {
    tally.drawn++;
    const E = createEngine(), base = pick(R, Object.values(E.BASES).filter(b => !b.timeless)), ilvl = pick(R, [75, 82, 86]);
    const given = base.mods.filter(m => m.essOnly && m.tiers[0].ilvl <= ilvl && m.ess.some(e => e.kind === 'r' && !e.alt));
    if (!given.length) continue;
    const raw = pick(R, given), essence = raw.ess.find(e => e.kind === 'r' && !e.alt).n;
    setPrices(E, {...MARKETS[pick(R, ['BUILTIN_LIKE', 'CHEAP_OMENS'])], [essence]: pick(R, [6, 60, 300]), [DEXTRAL]: pick(R, [2, 40, 400]), [SINISTRAL]: pick(R, [2, 40, 400])});
    const targets = [E.flatten(raw, raw.ess.find(e => e.n === essence).ti)], others = base.mods.filter(m => !m.des && !m.essOnly && m.tiers.some(x => x.ilvl <= ilvl) && !m.groups.some(g => raw.groups.includes(g)));
    for (let k = pick(R, [0, 1, 1, 2]); k > 0 && others.length; k--) {
      const m = pick(R, others), tiers = m.tiers.map((x, i) => i).filter(i => m.tiers[i].ilvl <= ilvl);
      if (targets.some(x => x.id === m.id || x.groups.some(g => m.groups.includes(g)))) continue;
      targets.push(E.flatten(m, tiers[Math.min(tiers.length - 1, tiers.length - 1 - Math.floor(R() * Math.min(3, tiers.length)))]));
    }
    const opts = {basePrice: pick(R, [null, 1, 5, 40]), leftovers: R() < 0.4}, start = R() < 0.6 ? randomStart(E, R, base, ilvl, {}) : null;
    const usable = start && !start.mods.some(m => m.crafted || targets.some(x => x.id === m.id || x.groups.some(g => (m.groups || []).includes(g))));
    const C = Object.assign(usable ? E.planContext(base, [], start.mods, targets, ilvl, start.rarity, 'finish', opts) : E.planContext(base, [], [], targets, ilvl, 'normal', 'custom', opts), {league: 'challenge'});
    if (E.craftGoalError(C)) continue;
    const plan = E.solvePlan(C, {maxMs: 20000}), what = `${base.name}, item level ${ilvl}, ${targets.map(x => x.name).join(' + ')}, ${usable ? 'from a ' + start.rarity + ' item' : 'from a fresh base'}, ${JSON.stringify(opts)}`;
    if (!plan.ok) { tally.reasons[plan.reason] = (tally.reasons[plan.reason] || 0) + 1; continue; }
    assert.ok(plan.tools.includes(essence), `${what}: the plan uses ${essence}`);
    const sim = E.solverSimulate(C, plan.solution, plan.expected > 3000 ? 250 : 600, 300 + tally.drawn, {maxActions: 400000, ...GUARD});
    assert.equal(sim.completed, sim.trials, `${what}: ${JSON.stringify(sim.reasons)}`);
    assert.ok(agrees(plan.expected, sim), `${what}: solver ${plan.expected.toFixed(1)}, played out ${sim.mean.toFixed(1)} ± ${sim.standardError.toFixed(1)}`);
    tally.plans++; if (usable) tally.withStart++;
  }
  t.diagnostic(`${tally.drawn} crafts drawn, ${tally.plans} plans checked (${tally.withStart} from a bought item); without a plan: ${JSON.stringify(tally.reasons)}`);
  assert.equal(tally.plans, 14, JSON.stringify(tally));
});

test('two modifiers that only essences give: not on one item, unless Astrid\'s Creativity allows a second crafted modifier; then the plan uses both essences', () => {
  const HASTE = 'Perfect Essence of Haste';
  const craft = (opts, extra = {}) => {
    const E = createEngine(); setPrices(E, {...MARKETS.CHEAP_OMENS, [BATTLE]: 300, [HASTE]: 120, [DEXTRAL]: 40, [SINISTRAL]: 40});
    const {mace, skills, prefixes} = maceSet(E), onslaught = mace.mods.find(m => m.essOnly && m.ess.some(e => e.n === HASTE));
    assert.equal(onslaught.type, 'suffix');
    const targets = [skills, onslaught].map(m => Object.assign(E.flatten(m, 0), {must: true, ...extra}));
    return {E, skills, onslaught, C: Object.assign(E.planContext(mace, [], [E.flatten(prefixes[0], prefixes[0].tiers.length - 1)], targets, 82, 'magic', 'finish', {basePrice: 5, ...opts}), {league: 'challenge'})};
  };
  const one = craft({}), refused = one.E.solvePlan(one.C);
  assert.deepEqual([refused.ok, refused.reason, refused.detail], [false, 'impossible-goal', 'more_crafted_only_modifiers_than_one_item_holds']);
  // Either of the two is fine: "at least one of them".
  const either = craft({atLeast: 1}, {must: false}), plan1 = either.E.solvePlan(either.C);
  assert.equal(either.E.craftGoalError(either.C), null); assert.equal(plan1.ok, true, plan1.reason);
  assert.deepEqual([...plan1.tools].filter(n => /Perfect Essence/.test(n)), [HASTE], 'the cheaper essence');
  // With the rune both fit.
  const two = craft({extraCrafted: true}), plan = two.E.solvePlan(two.C);
  assert.equal(two.E.craftedCap(two.C.cap), 2); assert.equal(plan.ok, true, plan.reason);
  assert.ok(plan.tools.includes(BATTLE) && plan.tools.includes(HASTE), plan.tools.join(', '));
  const sim = two.E.solverSimulate(two.C, plan.solution, 1500, 4, GUARD);
  assert.equal(sim.completed, sim.trials, JSON.stringify(sim.reasons));
  assert.ok(agrees(plan.expected, sim), `solver ${plan.expected.toFixed(1)}, played out ${sim.mean.toFixed(1)} ± ${sim.standardError.toFixed(1)}`);
  const policy = two.E.solverPolicy(two.C, plan.solution), rng = two.E.mulberry(2);
  for (let i = 0; i < 40; i++) {
    const done = two.E.simTrial(two.C, policy, rng, {maxActions: 20000}); assert.equal(done.status, 'completed', done.reason);
    const crafted = [...done.terminalState.mods].filter(m => m.crafted).map(m => m.id).sort();
    assert.deepEqual(crafted, [two.skills.id, two.onslaught.id].sort(), 'both crafted modifiers on the finished mace');
  }
});


test('the search follows Essence of the Breach: its modifier is locked in the position too, and a plan that is after it plays out as the solver says', () => {
  const E = createEngine(); setPrices(E, {...MARKETS.CHEAP_OMENS, [BREACH]: 50, [DEXTRAL]: 40, [SINISTRAL]: 40});
  const ring = baseNamed(E, 'Ring'), quality = ring.mods.find(m => m.name === QUALITY && m.essOnly);
  const apart = side => ring.mods.filter(m => !m.des && !m.essOnly && m.type === side).filter((m, i, list) => list.findIndex(x => x.groups.some(g => m.groups.includes(g))) === i);
  const low = raw => E.sMod(raw, raw.tiers.length - 1), [p1] = apart('prefix').map(low), [s1, s2] = apart('suffix').map(low);
  const C = Object.assign(E.planContext(ring, [], [], [Object.assign(E.flatten(quality, 0), {must: true})], 82, 'normal', 'custom', {basePrice: 5, leftovers: true}), {league: 'challenge'}), M = E.solverModel(C);
  let compared = 0;
  for (const mods of [[p1, s1], [p1, s1, s2], [s1], [p1]]) for (const a of E.craftMenu(C).filter(x => x.kind === 'essence_replace' && x.random && x.essence === BREACH))
    if (sameAsRules(E, C, M, item('rare', mods), a)) compared++;
  assert.ok(compared >= 8, `${compared} compared`);
  // In the position the modifier is on the item, crafted and fractured; the Fracturing Orb is then no step.
  const after = E.solverPosition(M, E.craftResultState(item('rare', [p1, s1]), E.craftOutcomes(C, item('rare', [p1, s1]), stepFor(E, C, BREACH, 'suffix'))[0]));
  assert.deepEqual([[...after.t], [...after.c], [...after.f]], [[1], [1], [1]]);
  assert.equal(E.solverOutcomes(M, after, {kind: 'fracture', ledger: {'orb:fracture': 1}}), null);
  const plan = E.solvePlan(C);
  assert.equal(plan.ok, true, plan.reason); assert.ok(plan.tools.includes(BREACH), plan.tools.join(', '));
  const sim = E.solverSimulate(C, plan.solution, 2000, 6, GUARD);
  assert.equal(sim.completed, sim.trials, JSON.stringify(sim.reasons));
  assert.ok(agrees(plan.expected, sim), `solver ${plan.expected.toFixed(1)}, played out ${sim.mean.toFixed(1)} ± ${sim.standardError.toFixed(1)}`);
});

test('a modifier that never rolls does not tie the groups of other modifiers together in the search (found by a verification round)', () => {
  // The alloy modifier "+# to all Attributes, #% increased Physical Damage" is of the Strength, Dexterity and
  // Intelligence groups. Counted among the modifiers a roll can give, it made the search hold that Strength,
  // Dexterity and Intelligence modifiers cannot be on one item together, and that a Dexterity modifier on the item
  // keeps the other two out. The craft is the one the round drew: a spear with a Dexterity suffix to remove.
  const E = createEngine(); setPrices(E, MARKETS.BUILTIN_LIKE);
  const spear = baseNamed(E, 'Spear'), alloy = spear.mods.find(m => m.essOnly && m.groups.includes('Dexterity') && m.groups.includes('Strength'));
  assert.ok(alloy && alloy.tiers.every(t => t.weight === 0), 'the spear has such a modifier');
  const craft = {baseId: Object.keys(E.BASES).find(k => E.BASES[k] === spear), itemLvl: 82, rarity: 'rare', extraSuffix: false, league: 'standard', mode: 'finish',
    keepers: [{id: '5127', tier: 1, fractured: true}], junk: [{id: '5119', tier: 4}, {id: '5117', tier: 4}, {id: '5034', tier: 4}], targets: [{id: '5119', tier: 5}, {id: '5839', tier: 0, des: true}]};
  const C = contextOf(E, craft); C.desChance = 1; C.basePrice = 5; C.leftovers = true;
  const M = E.solverModel(C), st = E.craftStart(C), s = E.solverPosition(M, st);
  assert.ok(st.mods.some(m => m.groups.includes('Dexterity')), 'a Dexterity modifier is on the item');
  // Every Chaos Orb and Exalted Orb step on the starting item: the chances the search lists are the rules'.
  let compared = 0;
  for (const a of E.craftMenu(C).filter(x => (x.kind === 'chaos' && x.removal !== 'whittle') || (x.kind === 'exalt' && !x.two))) {
    if (E.craftRefusal(C, st, a)) continue;
    const real = new Map(), got = new Map();
    for (const o of E.craftOutcomes(C, st, a)) { const k = E.solverKey(E.solverPosition(M, E.craftResultState(st, o))); real.set(k, (real.get(k) || 0) + o.p); }
    for (const [p, u] of E.solverOutcomes(M, s, a)) { const k = E.solverKey(u); got.set(k, (got.get(k) || 0) + p); }
    assert.deepEqual([...got.keys()].sort(), [...real.keys()].sort(), E.solverStepText(a));
    for (const [k, p] of real) assert.ok(Math.abs(p - got.get(k)) < 1e-9, `${E.solverStepText(a)}: ${got.get(k)} listed, ${p} by the rules`);
    compared++;
  }
  assert.ok(compared >= 12, `${compared} steps compared`);
});

// ---------- 5. a craft from the owner's build ----------

// A one-hand mace of item level 81 or higher (the level of "+4 to Level of all Melee Skills"), plain bases at 4 ex:
// the +4 (a suffix) and "Gain 15-20% of Damage as Extra Physical Damage" from Perfect Essence of Abrasion (a prefix);
// other modifiers may stay. The obvious route: roll the +4, then the essence with Omen of Sinistral Crystallisation,
// so that only a prefix can go.
const ABRASION = 'Perfect Essence of Abrasion', MELEE = '+# to Level of all Melee Skills', EXTRA = 'Gain #% of Damage as Extra Physical Damage', REQUIREMENTS = '#% reduced Attribute Requirements';
function ownerMace(omens, withRequirements) {
  const E = createEngine(); setPrices(E, {...MARKETS.LIVE_LIKE, [ABRASION]: 60, [SINISTRAL]: omens, [DEXTRAL]: omens});
  const mace = baseNamed(E, 'One Hand Mace'), raw = name => mace.mods.find(m => m.name === name && !m.des);
  const targets = [E.flatten(raw(MELEE), 0), E.flatten(raw(EXTRA), 0)].concat(withRequirements ? [E.flatten(raw(REQUIREMENTS), 1)] : []);
  const C = Object.assign(E.planContext(mace, [], [], targets, 82, 'normal', 'custom', {basePrice: 4, leftovers: true}), {league: 'challenge'});
  const plan = E.solvePlan(C), S = plan.solution, M = S.M, at = name => M.T.findIndex(t => t.name === name);
  return {E, C, mace, raw, plan, S, M, melee: at(targets[0].name), extra: at(targets[1].name), names: targets.map(t => t.name)};
}
// The route as a rule. Where the +4 is on the item and the essence's modifier is not: the essence, with the omen for
// prefixes or with none; where that step cannot be used (no prefix to give up, the item not Rare yet) and everywhere
// else: what the plan does.
const routeOf = (o, side) => (item, steps, id) => {
  const own = steps.find(x => x.act === o.S.choice[id]);
  if (item.dead || !item.on.includes(o.names[0]) || item.on.includes(o.names[1])) return own;
  return steps.find(x => x.step.kind === 'essence_replace' && x.step.essence === ABRASION && x.step.side === side) || own;
};
// The positions in which a plan uses the essence while the +4 is on the item and not locked.
const essenceBesideSkills = o => o.S.states.map((s, i) => ({s, a: s !== 'dead' && o.S.choice[i] ? o.S.menu[o.S.choice[i].m] : null}))
  .filter(x => x.a && x.a.kind === 'essence_replace' && x.s.t[o.melee] && !x.s.f[o.melee]);

test('benchmark from the owner\'s build, a one-hand mace with +4 melee skills and the Abrasion prefix: the obvious route is the plan; without the omen the plan changes and costs more', () => {
  const o = ownerMace(40, false), {E, mace, raw, plan} = o;
  // What the route rests on, from the data: the +4 needs item level 81; the essence's modifier is a prefix of level 72.
  assert.deepEqual([raw(MELEE).type, raw(MELEE).tiers[0].val, raw(MELEE).tiers[0].ilvl], ['suffix', '+4 to Level of all Melee Skills', 81]);
  assert.deepEqual([raw(EXTRA).type, raw(EXTRA).essOnly, raw(EXTRA).tiers[0].val, raw(EXTRA).tiers[0].ilvl, raw(EXTRA).ess.map(e => e.n).join()], ['prefix', true, 'Gain 15–20% of Damage as Extra Physical Damage', 72, ABRASION]);
  assert.equal(plan.ok, true, plan.reason);
  assert.ok(plan.tools.includes(ABRASION) && plan.tools.includes(SINISTRAL) && !plan.tools.includes(DEXTRAL), plan.tools.join(', '));
  // With the +4 on the item the plan uses the essence only with the omen for prefixes: only a prefix can go.
  const beside = essenceBesideSkills(o);
  assert.ok(beside.length >= 10 && beside.every(x => x.a.side === 'prefix' && x.a.random), `${beside.length} positions`);
  // The omen needs a prefix to take: on a Rare mace with the +4 and no prefix the essence is no step, with or without
  // the omen for prefixes, and the plan adds a modifier first.
  const skills = E.sMod(raw(MELEE), 0), suffix = E.sMod(raw(REQUIREMENTS), 4), bare = {rarity: 'rare', mods: [skills, suffix]};
  const withOmen = stepFor(E, o.C, ABRASION, 'prefix');
  assert.equal(E.craftRefusal(o.C, bare, withOmen), 'no_removable_modifier');
  assert.equal(E.solverOutcomes(o.M, E.solverPosition(o.M, bare), withOmen), null);
  const next = o.S.menu[o.S.choice[o.S.index.get(E.solverKey(E.solverPosition(o.M, bare)))].m];
  assert.equal(next.kind, 'exalt', 'a modifier is added first');
  // The route, written as a rule, is expressible and costs what the plan costs: the plan is the route.
  const route = E.solverFollow(o.S, routeOf(o, 'prefix'));
  assert.equal(route.ok, true, route.reason);
  assert.ok(Math.abs(route.expected - plan.expected) < 1e-6 * plan.expected, `route ${route.expected}, plan ${plan.expected}`);
  assert.ok(plan.expected > 400 && plan.expected < 500, `${plan.expected.toFixed(1)} ex`);
  // Played out: every finished mace has both, and the plan's number holds.
  const sim = E.solverSimulate(o.C, o.S, 1500, 21, GUARD);
  assert.equal(sim.completed, sim.trials, JSON.stringify(sim.reasons));
  assert.ok(agrees(plan.expected, sim), `solver ${plan.expected.toFixed(1)}, played out ${sim.mean.toFixed(1)} ± ${sim.standardError.toFixed(1)}`);
  const policy = E.solverPolicy(o.C, o.S), rng = E.mulberry(5);
  for (let i = 0; i < 40; i++) {
    const done = E.simTrial(o.C, policy, rng, {maxActions: 200000}); assert.equal(done.status, 'completed', done.reason);
    const ids = [...done.terminalState.mods].map(m => m.id);
    assert.ok(ids.includes(raw(MELEE).id) && ids.includes(raw(EXTRA).id));
    assert.equal(done.terminalState.mods.find(m => m.id === raw(MELEE).id).ti, 0, '+4, not less');
  }

  // Without a Crystallisation omen (neither is to be had at any sensible price).
  const w = ownerMace(1e7, false);
  assert.equal(w.plan.ok, true, w.plan.reason);
  assert.ok(!w.plan.tools.includes(SINISTRAL) && !w.plan.tools.includes(DEXTRAL) && w.plan.tools.includes(ABRASION), w.plan.tools.join(', '));
  assert.ok(w.plan.expected > plan.expected * 1.1 && w.plan.expected < plan.expected * 1.5, `${w.plan.expected.toFixed(1)} ex without, ${plan.expected.toFixed(1)} ex with`);
  // Beside an unlocked +4 the plan uses the essence only on a mace with two prefixes and three suffixes: as many
  // modifiers as fit while a prefix slot is open, so that the +4 is the one to go one time in five.
  const risky = essenceBesideSkills(w);
  assert.ok(risky.length >= 1 && risky.every(x => x.a.side === 'any'), `${risky.length} positions`);
  for (const x of risky) assert.deepEqual([E.context.solverCount(w.M, x.s, 'prefix'), E.context.solverCount(w.M, x.s, 'suffix')], [2, 3]);
  // (One time in four where a Fracturing Orb has locked one of the others instead of the +4.)
  const chances = risky.map(x => {
    const lost = w.E.solverOutcomes(w.M, x.s, x.a).filter(([p, u]) => u !== 'dead' && !u.t[w.melee]).reduce((n, [p]) => n + p, 0), locked = x.s.jf.prefix + x.s.jf.suffix;
    assert.ok(Math.abs(lost - 1 / (5 - locked)) < 1e-12, `the +4 goes with chance ${lost}, ${locked} of the others locked`);
    return lost;
  });
  assert.ok(Math.abs(Math.min(...chances) - 0.2) < 1e-12);
  // With three prefixes the essence without an omen is no step: players report that the removal then comes from the
  // prefixes, which would make the omen needless here, but the planner does not rely on it.
  const threePrefixes = {rarity: 'rare', mods: [E.sMod(raw(MELEE), 0)].concat(mace.mods.filter(m => !m.des && !m.essOnly && m.type === 'prefix').filter((m, i, list) => list.findIndex(x => x.groups.some(g => m.groups.includes(g))) === i).slice(0, 3).map(m => E.sMod(m, m.tiers.length - 1)))};
  assert.equal(w.E.craftRefusal(w.C, threePrefixes, stepFor(w.E, w.C, ABRASION, 'any')), 'essence_needs_room_on_its_side');
  // The route without the omen (the essence as soon as the +4 is there) is expressible and costs more than the plan.
  const plain = w.E.solverFollow(w.S, routeOf(w, 'any'));
  assert.equal(plain.ok, true, plain.reason);
  assert.ok(w.plan.expected < plain.expected, `plan ${w.plan.expected.toFixed(1)}, the essence at once ${plain.expected.toFixed(1)}`);
  const simW = w.E.solverSimulate(w.C, w.S, 1500, 22, GUARD);
  assert.equal(simW.completed, simW.trials, JSON.stringify(simW.reasons));
  assert.ok(agrees(w.plan.expected, simW), `solver ${w.plan.expected.toFixed(1)}, played out ${simW.mean.toFixed(1)} ± ${simW.standardError.toFixed(1)}`);
});

test('the same mace with 30% reduced Attribute Requirements as well: dearer, and the omen saves more', () => {
  const o = ownerMace(40, true), w = ownerMace(1e7, true), two = ownerMace(40, false);
  assert.equal(o.raw(REQUIREMENTS).tiers[1].val, '30% reduced Attribute Requirements');
  assert.equal(o.plan.ok, true, o.plan.reason); assert.equal(w.plan.ok, true, w.plan.reason);
  assert.deepEqual({...o.plan.goal, must: o.plan.goal.must.length}, {wanted: 3, atLeast: 3, must: 0, leftovers: true});
  assert.ok(o.plan.tools.includes(SINISTRAL) && !w.plan.tools.includes(SINISTRAL) && !w.plan.tools.includes(DEXTRAL));
  assert.ok(o.plan.expected > two.plan.expected * 2, `${o.plan.expected.toFixed(1)} ex with the third modifier, ${two.plan.expected.toFixed(1)} ex without`);
  assert.ok(w.plan.expected > o.plan.expected * 1.15, `${w.plan.expected.toFixed(1)} ex without the omen, ${o.plan.expected.toFixed(1)} ex with`);
  // Beside an unlocked +4 the essence comes with the omen for prefixes, as in the route.
  const beside = essenceBesideSkills(o);
  assert.ok(beside.length >= 10 && beside.every(x => x.a.side === 'prefix'));
  for (const [x, seed] of [[o, 31], [w, 32]]) {
    const sim = x.E.solverSimulate(x.C, x.S, 600, seed, GUARD);
    assert.equal(sim.completed, sim.trials, JSON.stringify(sim.reasons));
    assert.ok(agrees(x.plan.expected, sim), `solver ${x.plan.expected.toFixed(1)}, played out ${sim.mean.toFixed(1)} ± ${sim.standardError.toFixed(1)}`);
    const policy = x.E.solverPolicy(x.C, x.S), rng = x.E.mulberry(seed);
    for (let i = 0; i < 20; i++) {
      const done = x.E.simTrial(x.C, policy, rng, {maxActions: 400000}); assert.equal(done.status, 'completed', done.reason);
      const requirement = done.terminalState.mods.find(m => m.id === x.raw(REQUIREMENTS).id);
      assert.ok(requirement && requirement.ti <= 1, '30% or 35%');
    }
  }
});

test('the listed steps tell how to finish: on the owner\'s mace, which uses up some fifty bases, the essence step is listed, and the list\'s chances are those of crafts played out', () => {
  // At the prices of the review: the essence at 3.14 ex, the omen at 67.5 ex, a mace of item level 81. One base in
  // fifty or so gets the +4, so counted from one fresh base every item with the +4 is rarer than one in a hundred;
  // yet every finished craft passes through one of them.
  const E = createEngine(); setPrices(E, {...MARKETS.LIVE_LIKE, [ABRASION]: 3.14, [SINISTRAL]: 67.5, [DEXTRAL]: 67.5});
  const mace = baseNamed(E, 'One Hand Mace'), raw = name => mace.mods.find(m => m.name === name && !m.des);
  const C = Object.assign(E.planContext(mace, [], [], [E.flatten(raw(MELEE), 0), E.flatten(raw(EXTRA), 0)], 81, 'normal', 'custom', {basePrice: 4, leftovers: true}), {league: 'challenge'});
  const plan = E.solvePlan(C), S = plan.solution;
  assert.equal(plan.ok, true, plan.reason);
  assert.ok(plan.expectedCounts['a fresh base'] > 30, `${plan.expectedCounts['a fresh base'].toFixed(1)} bases per finished mace`);
  // The essence and its omen: one of each per finished mace, and in the list.
  assert.ok(Math.abs(plan.expectedCounts[ABRASION] - 1) < 1e-9 && Math.abs(plan.expectedCounts[SINISTRAL] - 1) < 1e-9);
  const named = checkListedSteps(assert, plan, 'the owner\'s mace');
  assert.ok(named.has(ABRASION) && named.has(SINISTRAL), [...named].join(', '));
  const essence = plan.steps.filter(s => !s.done && s.tools.includes(ABRASION)), finished = plan.steps.filter(s => s.done);
  assert.ok(essence.length >= 1 && essence.every(s => s.kind === 'essence_replace' && /Perfect Essence of Abrasion with Omen of Sinistral Crystallisation/.test(s.step)));
  assert.ok(finished.length >= 1 && plan.steps.length <= 30, `${plan.steps.length} items listed`);
  // Asked for every item that one craft in a hundred passes through: every finished mace passes through exactly
  // one of the essence steps and ends on exactly one finished item, so their chances add up to 1.
  const all = E.solvePlan(C, {max: 500}), sum = list => list.reduce((n, s) => n + s.chance, 0);
  const allEssence = all.steps.filter(s => !s.done && s.tools.includes(ABRASION)), allFinished = all.steps.filter(s => s.done);
  assert.ok(allEssence.length >= 6 && sum(allEssence) > 0.97 && sum(allEssence) <= 1 + 1e-9, `${allEssence.length} essence steps: ${sum(allEssence).toFixed(3)} of all finished maces`);
  assert.ok(sum(allFinished) > 0.97 && sum(allFinished) <= 1 + 1e-9, `the finished items: ${sum(allFinished).toFixed(3)}`);
  // The list as it comes is shorter and leaves out no kind of step: items that show the same wanted modifiers and
  // take the same step read as one, and every such kind of the long list is in the short one.
  const kinds = list => new Set(list.map(s => [...s.position.on].join('+') + '|' + [...s.position.blocked].join('+') + '|' + s.position.rarity + '|' + (s.done ? 'done' : s.step)));
  assert.ok(all.steps.length > plan.steps.length); assert.deepEqual([...kinds(plan.steps)].sort(), [...kinds(all.steps)].sort());
  // With still less room the way to a finished mace is there all the same, and it is the likeliest finished mace.
  const short = E.solvePlan(C, {max: 6}), likeliest = allFinished.slice().sort((x, y) => y.chance - x.chance)[0];
  assert.ok(short.steps.length < plan.steps.length, `${short.steps.length} items`);
  assert.ok(checkListedSteps(assert, short, 'the short list').has(ABRASION));
  assert.ok(plan.steps.some(s => s.id === likeliest.id) && short.steps.some(s => s.id === likeliest.id), 'the likeliest finished item is listed');
  assert.deepEqual([...short.steps].filter(s => s.done).map(s => s.id), [likeliest.id], 'and with so little room no other');
  // The threshold: asked for the items that one craft in five passes through, the list holds every such item and
  // fewer items than the list from one in a hundred.
  const common = E.solvePlan(C, {max: 500, minChance: 0.2}), ids = new Set(common.steps.map(s => s.id));
  assert.ok(common.steps.length < all.steps.length, `${common.steps.length} items from one in five, ${all.steps.length} from one in a hundred`);
  for (const s of all.steps) if (s.chance >= 0.2) assert.ok(ids.has(s.id), s.item);
  checkListedSteps(assert, common, 'the list from one in five');
  // Played out 2,500 times: for every listed item the share of finished maces that passed through it, and for every
  // tool the number a finished mace used, are what the plan says.
  const played = playedThrough(E, C, S, 2500, 41);
  assert.equal(played.finished, 2500);
  for (const s of plan.steps) {
    const seen = played.passed(s.id), margin = 4 * Math.sqrt(Math.max(s.chance * (1 - s.chance), 1e-4) / played.finished) + 0.003;
    assert.ok(Math.abs(seen - s.chance) <= margin, `${s.item}: ${(100 * s.chance).toFixed(1)} % by the plan, ${(100 * seen).toFixed(1)} % played out`);
  }
  for (const [tool, count] of Object.entries(plan.expectedCounts))
    assert.ok(Math.abs((played.mean[tool] || 0) - count) <= 4 * (played.error[tool] || 0) + 0.02 * count + 0.01, `${tool}: ${count.toFixed(2)} by the plan, ${(played.mean[tool] || 0).toFixed(2)} ± ${(played.error[tool] || 0).toFixed(2)} played out`);
  // A tool that half of the finished maces used or more is in a listed step.
  for (const [tool, share] of Object.entries(played.share)) if (share >= 0.5) assert.ok(named.has(tool), `${tool}: used by ${(100 * share).toFixed(0)} % of the finished maces`);
});

// ---------- 6. which grade of an essence ----------

test('every grade of an essence that gives the wanted tier or better competes on its price, not only the one with the lowest modifier level', () => {
  const GRADES = ['Lesser Essence of the Body', 'Essence of the Body', 'Greater Essence of the Body'], LIFE = '+# to maximum Life';
  // An amulet that wants Life at the fifth tier: the plain essence gives the fourth tier, the Greater one the third,
  // the Lesser one only the eighth. (Greater essences are often the cheapest: more of them drop late in a league.)
  const solve = (prices, tier = 4) => {
    const E = createEngine(); setPrices(E, {...MARKETS.LIVE_LIKE, ...prices});
    const amulet = baseNamed(E, 'Amulet'), life = amulet.mods.find(m => m.name === LIFE && !m.des);
    const C = Object.assign(E.planContext(amulet, [], [], [E.flatten(life, tier)], 82, 'normal', 'custom', {basePrice: 5, leftovers: true}), {league: 'challenge'});
    return {E, C, life, plan: E.solvePlan(C)};
  };
  const used = p => [...p.tools].filter(n => /Essence of the Body/.test(n));
  const {E, C, life, plan} = solve({[GRADES[0]]: 2, [GRADES[1]]: 9, [GRADES[2]]: 0.5});
  assert.deepEqual([...life.ess].filter(e => e.kind === 'u').map(e => `${e.n} T${e.ti + 1}`).sort(), ['Essence of the Body T4', 'Greater Essence of the Body T3', 'Lesser Essence of the Body T8']);
  assert.equal(plan.ok, true, plan.reason); assert.deepEqual(used(plan), [GRADES[2]], 'the Greater one at 0.5 ex, not the plain one at 9 ex');
  assert.deepEqual([...E.essenceRecipes(C, C.targets[0], 'u')].map(r => r.name), [GRADES[1], GRADES[2]], 'the two that are good enough, the lowest modifier level first');
  // The other way round the plain one is used; at equal prices the plan has one of them, not both.
  const turned = solve({[GRADES[1]]: 0.5, [GRADES[2]]: 9}).plan; assert.deepEqual(used(turned), [GRADES[1]]);
  assert.ok(Math.abs(turned.expected - plan.expected) < 1e-9, `${turned.expected} and ${plan.expected}: only the name of the essence differs`);
  assert.deepEqual(used(solve({[GRADES[1]]: 3, [GRADES[2]]: 3}).plan), [GRADES[1]]);
  // Without the Greater essence's price the plan is the dearer one it always was, and says what was left out.
  const only = createEngine(); setPrices(only, {...MARKETS.LIVE_LIKE, [GRADES[1]]: 9, [GRADES[2]]: undefined});
  const amulet = baseNamed(only, 'Amulet'), D = Object.assign(only.planContext(amulet, [], [], [only.flatten(amulet.mods.find(m => m.name === LIFE && !m.des), 4)], 82, 'normal', 'custom', {basePrice: 5, leftovers: true}), {league: 'challenge'}), without = only.solvePlan(D);
  assert.ok(without.leftOut.includes(GRADES[2])); assert.ok(without.expected > plan.expected * 2, `${without.expected.toFixed(2)} ex without the Greater essence, ${plan.expected.toFixed(2)} ex with it`);
  // The eighth tier: all three are good enough, and the cheapest is taken.
  assert.deepEqual(used(solve({[GRADES[0]]: 0.2, [GRADES[1]]: 9, [GRADES[2]]: 0.5}, 7).plan), [GRADES[0]]);
  const sim = E.solverSimulate(C, plan.solution, 1500, 12, GUARD);
  assert.equal(sim.completed, sim.trials); assert.ok(agrees(plan.expected, sim), `solver ${plan.expected.toFixed(2)}, played out ${sim.mean.toFixed(2)} ± ${sim.standardError.toFixed(2)}`);
});
