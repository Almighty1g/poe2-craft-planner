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
const {playedThrough, checkListedSteps, agreesWithPlan} = require('./support/solver-kit.cjs');
const {MARKETS} = require('./support/markets.cjs');
const {setPrices} = require('./support/fixed-prices.cjs');
const checker = require('./checker/rules.cjs'), bridge = require('./checker/bridge.cjs');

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
  const apart = side => mace.mods.filter(m => !m.des && !m.essOnly && !m.blood && !m.tree && m.type === side).filter(m => {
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
  // 18 Perfect Essences (what the one of Sorcery gives rolls as well: tests/one-entry.test.cjs), 13 Alloys, five Corrupted Essences (Essence
  // of Hysteria gives ordinary modifiers), and the few lower essences whose modifier does not roll either.
  const list = [...names];
  assert.equal(list.filter(n => n.startsWith('Perfect Essence of ')).length, 18); assert.ok(!names.has('Perfect Essence of Sorcery'));
  assert.equal(list.filter(n => n.endsWith(' Alloy')).length, 13);
  for (const n of ['Essence of Delirium', 'Essence of Horror', 'Essence of Insanity', 'Essence of the Abyss', BREACH]) assert.ok(names.has(n), n);
  // Everything that works on a Rare item is marked so; an alloy is never a Magic-item essence.
  for (const base of Object.values(E.BASES)) for (const m of base.mods) for (const e of m.ess || [])
    if (e.n.startsWith('Perfect ') || e.n.endsWith(' Alloy')) assert.equal(e.kind, 'r', `${base.name}: ${e.n}`);
  // A roll never gives one of them: no weighted table holds one.
  const {mace} = maceSet(E), C = Object.assign(E.planContext(mace, [], [], [], 82, 'normal', 'custom', {}), {league: 'challenge'});
  for (const side of ['any', 'prefix', 'suffix']) assert.ok(C.table(side, 0).items.every(c => !c.mod.essOnly), side);
  assert.equal(E.weightsKnown(mace), true);
  // On jewels they are what a Liquid Emotion gives (tests/jewel-emotions.test.cjs); essences have no jewel to go on.
  assert.ok(Object.values(E.BASES).filter(b => b.jewel).every(b => b.mods.every(m => (m.ess || []).every(e => e.emotion))));
  assert.ok(Object.values(E.BASES).filter(b => !b.jewel).every(b => b.mods.every(m => !(m.ess || []).some(e => e.emotion))));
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
  const at71 = opts => Object.assign(E.planContext(mace, [], [], [], 71, 'normal', 'custom', opts), {league: 'challenge'});
  assert.equal(refusal(item('rare', [p1, s1]), plain, at71({})), null, 'one level below its modifier\'s: allowed (section 7)');
  assert.equal(refusal(item('rare', [p1, s1]), plain, at71({essencesBelowLevel: false})), 'essence_above_item_level');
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
  const plainMods = side => ring.mods.filter(m => !m.des && !m.essOnly && !m.blood && !m.tree && m.type === side).filter((m, i, list) => list.findIndex(x => x.groups.some(g => m.groups.includes(g))) === i).slice(0, 3);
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
  // Below item level 72 (the level of its modifier in the game's own table) it is a step too, unless the craft keeps
  // essences within the item's level.
  const low = opts => Object.assign(E.planContext(ring, [], [], [], 71, 'normal', 'custom', opts), {league: 'challenge'});
  assert.equal(E.craftRefusal(low({}), st, stepFor(E, low({}), BREACH, 'suffix')), null);
  const kept = low({essencesBelowLevel: false}); assert.equal(E.craftRefusal(kept, st, stepFor(E, kept, BREACH, 'suffix')), 'essence_above_item_level');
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
    const targets = [E.flatten(raw, raw.ess.find(e => e.n === essence).ti)], others = base.mods.filter(m => !m.des && !m.essOnly && !m.blood && !m.tree && m.tiers.some(x => x.ilvl <= ilvl) && !m.groups.some(g => raw.groups.includes(g)));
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
    assert.ok(agreesWithPlan(E, plan, sim).ok, `${what}: solver ${plan.expected.toFixed(1)}, played out ${sim.mean.toFixed(1)} ± ${sim.standardError.toFixed(1)}`);
    tally.plans++; if (usable) tally.withStart++;
  }
  t.diagnostic(`${tally.drawn} crafts drawn, ${tally.plans} plans checked (${tally.withStart} from a bought item); without a plan: ${JSON.stringify(tally.reasons)}`);
  assert.equal(tally.plans, 14, JSON.stringify(tally));
});

test('two modifiers that only essences give: not on one item, unless Astrid\'s Creativity allows a second crafted modifier; then the plan sockets it and uses both essences', () => {
  const HASTE = 'Perfect Essence of Haste';
  const craft = (opts, extra = {}) => {
    const E = createEngine(); setPrices(E, {...MARKETS.CHEAP_OMENS, [BATTLE]: 300, [HASTE]: 120, [DEXTRAL]: 40, [SINISTRAL]: 40});
    const {mace, skills, prefixes} = maceSet(E), onslaught = mace.mods.find(m => m.essOnly && m.ess.some(e => e.n === HASTE));
    assert.equal(onslaught.type, 'suffix');
    const targets = [skills, onslaught].map(m => Object.assign(E.flatten(m, 0), {must: true, ...extra}));
    return {E, skills, onslaught, C: Object.assign(E.planContext(mace, [], [E.flatten(prefixes[0], prefixes[0].tiers.length - 1)], targets, 82, 'magic', 'finish', {basePrice: 5, ...opts}), {league: 'challenge'})};
  };
  const one = craft({runeSteps: false}), refused = one.E.solvePlan(one.C);
  assert.deepEqual([refused.ok, refused.reason, refused.detail], [false, 'impossible-goal', 'more_crafted_only_modifiers_than_one_item_holds']);
  // Either of the two is fine: "at least one of them".
  const either = craft({atLeast: 1}, {must: false}), plan1 = either.E.solvePlan(either.C);
  assert.equal(either.E.craftGoalError(either.C), null); assert.equal(plan1.ok, true, plan1.reason);
  assert.deepEqual([...plan1.tools].filter(n => /Perfect Essence/.test(n)), [HASTE], 'the cheaper essence');
  // With the rune both fit.
  const two = craft({extraCrafted: true}), plan = two.E.solvePlan(two.C);
  assert.equal(two.E.craftedCap(two.C.cap), 2); assert.equal(plan.ok, true, plan.reason);
  assert.ok([BATTLE, HASTE, 'Astrid\'s Creativity', 'Artificer\'s Orb'].every(n => plan.tools.includes(n)), plan.tools.join(', '));
  // The goal needs the rune, so the plan sockets it whether or not the craft asks for it.
  const needed = craft({}), same = needed.E.solvePlan(needed.C); assert.ok(Math.abs(same.expected - plan.expected) < 1e-9 * plan.expected, `${same.expected} and ${plan.expected}`);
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
  const apart = side => ring.mods.filter(m => !m.des && !m.essOnly && !m.blood && !m.tree && m.type === side).filter((m, i, list) => list.findIndex(x => x.groups.some(g => m.groups.includes(g))) === i);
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
  const threePrefixes = {rarity: 'rare', mods: [E.sMod(raw(MELEE), 0)].concat(mace.mods.filter(m => !m.des && !m.essOnly && !m.blood && !m.tree && m.type === 'prefix').filter((m, i, list) => list.findIndex(x => x.groups.some(g => m.groups.includes(g))) === i).slice(0, 3).map(m => E.sMod(m, m.tiers.length - 1)))};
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

// ---------- 7. an essence on an item below its modifier's level ----------

// A ring of item level 30: Life rolls up to the fifth tier (level 24) there. Essence of the Body gives a ring the third
// tier, level 38. Other modifiers may stay; a fresh ring costs 5 ex.
const BODY = 'Essence of the Body', MAXLIFE = '+# to maximum Life';
function lowRing(o = {}) {
  const E = createEngine(); setPrices(E, {...MARKETS.LIVE_LIKE, [BODY]: 9.1, ...(o.prices || {})});
  const ring = baseNamed(E, 'Ring'), life = ring.mods.find(m => m.name === MAXLIFE && !m.des), itemLevel = o.itemLevel || 30;
  const C = Object.assign(E.planContext(ring, [], [], [E.flatten(life, o.tier == null ? 2 : o.tier)], itemLevel, 'normal', 'custom', {basePrice: 5, leftovers: true, ...(o.opts || {})}), {league: 'challenge'});
  return {E, C, ring, life, itemLevel};
}

test('a wanted tier above the item\'s level is within reach when an essence gives it, and only then', () => {
  const {E, ring, life} = lowRing(), baseId = Object.keys(E.BASES).find(k => E.BASES[k] === ring), flat = (tier, extra) => Object.assign(E.flatten(life, tier), extra || {});
  assert.deepEqual([2, 4].map(i => life.tiers[i].ilvl), [38, 24]); assert.deepEqual([...life.ess].filter(e => e.n === BODY).map(e => [e.ti, e.lvl]), [[2, 38]]);
  const reach = (tier, opts) => { const C = lowRing({tier, opts}).C; return [E.targetRollable(C, C.targets[0]), E.targetReachable(C, C.targets[0])]; };
  assert.deepEqual(reach(2), [false, true], 'the third tier: not by a roll, but by the essence'); assert.deepEqual(reach(0), [false, false], 'no essence gives the first tier'); assert.deepEqual(reach(4), [true, true]);
  assert.deepEqual(reach(2, {essencesBelowLevel: false}), [false, false], 'a craft set to keep essences within the item\'s level');
  assert.deepEqual([E.aboveItemLevel(flat(2), 30), E.aboveItemLevel(flat(0), 30), E.aboveItemLevel(flat(2), 30, false), E.aboveItemLevel(flat(2), 38)], [false, true, true, false]);
  // The Node API: planned, refused for a tier no essence gives, refused when set so, with the reason in the message.
  const ask = (tier, more = {}) => planItem(E, {baseId, itemLevel: 30, targets: [{id: life.id, tier}], leftovers: true, basePrice: 5, solver: {trials: 0}, search: {screenN: 4, finalN: 8, screenMs: 0, finalMs: 0, minTrials: 2}, ...more});
  assert.equal(ask(2).solver.ok, true);
  assert.equal(ask(0).reason, 'target-cannot-roll'); assert.match(ask(0).message, /needs item level 54; this item is level 30, and no essence or Upgrading Forgemark gives it/);
  assert.equal(ask(2, {essencesBelowLevel: false}).reason, 'target-cannot-roll'); assert.match(ask(2, {essencesBelowLevel: false}).message, /no essence within its level or Upgrading Forgemark gives it/);
  assert.throws(() => ask(2, {essencesBelowLevel: 'no'}), /essencesBelowLevel must be a boolean/);
  // An item in hand: a crafted modifier above the item's level is one an essence put there; an ordinary one is a wrong entry.
  const check = (keep, meta) => E.finishInputError([keep], [], [], 'rare', 30, meta || {});
  assert.equal(check(flat(2, {crafted: true})), null); assert.match(check(flat(2)), /needs item level 38/); assert.match(check(flat(0, {crafted: true})), /needs item level 54/);
  assert.match(check(flat(2, {crafted: true}), {essencesBelowLevel: false}), /needs item level 38/);
  assert.equal(E.finishInputError([], [], [flat(2)], 'magic', 30, {}), null); assert.match(E.finishInputError([], [], [flat(0)], 'magic', 30, {}), /needs item level 54, but your item is 30/);
});

test('its cost in closed form: Transmutation, start over when a Life modifier came, else the essence; the plan says what is not confirmed and marks the step', () => {
  const {E, C, ring, life} = lowRing(), plan = E.solvePlan(C), S = plan.solution;
  assert.equal(plan.ok, true, plan.reason); assert.deepEqual([...plan.tools].sort(), ['Orb of Transmutation', BODY, 'a fresh base'].sort());
  // By hand, from the raw weights: p is the chance that the Transmutation gives a Life modifier (too low a tier, and in
  // the way of the essence: "This item already has a mod of this type"). Each try costs the orb, and with chance p a
  // fresh ring as well; one try in 1/(1-p) goes on to the essence.
  const weight = m => m.tiers.filter(t => t.ilvl <= 30).reduce((n, t) => n + t.weight, 0), pool = ring.mods.filter(m => !m.des).reduce((n, m) => n + weight(m), 0);
  const p = weight(life) / pool, orb = 0.4, base = 5, essence = 9.1;
  // (4,000 of 73,000. Before patch 1.0.1 it was 4,000 of 71,500: the four kinds of damage on a ring and Cast Speed weigh more since, Life Regeneration less.)
  assert.ok(Math.abs(p - 4 / 73) < 1e-12, `${weight(life)} of ${pool}`);
  assert.ok(Math.abs(plan.expected - ((orb + p * base) / (1 - p) + essence)) < 1e-9, `${plan.expected}`);
  // The step is marked, and the note says what it rests on, for which essence.
  const step = plan.steps.find(s => s.kind === 'essence_upgrade');
  assert.deepEqual([...step.unconfirmed], ['essence_level']); assert.ok(plan.steps.filter(s => s.kind !== 'essence_upgrade').every(s => !('unconfirmed' in s)));
  const note = plan.caveats.find(c => /^Not confirmed in patch 1\.0: that an essence gives its modifier/.test(c));
  assert.match(note, /Essence of the Body \(modifier level 38\) on this item of level 30/); assert.match(note, /raises the character level needed to equip the item/);
  const sim = E.solverSimulate(C, S, 3000, 5, GUARD); assert.equal(sim.completed, sim.trials); assert.ok(agrees(plan.expected, sim), `solver ${plan.expected.toFixed(2)}, played out ${sim.mean.toFixed(2)} ± ${sim.standardError.toFixed(2)}`);
  const policy = E.solverPolicy(C, S), rng = E.mulberry(6);
  for (let i = 0; i < 50; i++) { const done = E.simTrial(C, policy, rng, {maxActions: 5000}); assert.equal(done.status, 'completed'); const m = done.terminalState.mods.find(x => x.id === life.id); assert.deepEqual([m.ti, m.crafted], [2, true]); }
});

test('two crafts that look alike: where the wanted tier can be rolled and the essence is dear it is not used; on an item of the modifier\'s level it is used and nothing is unconfirmed', () => {
  const says = plan => plan.caveats.some(c => /gives its modifier on an item whose level is below/.test(c)), marked = plan => plan.steps.some(s => (s.unconfirmed || []).includes('essence_level'));
  // The fifth tier of Life rolls on the ring of level 30. With the essence at 9.1 ex the plan still takes it (it gives
  // the third tier), at 300 ex the plan rolls, and then neither the note nor the mark is there.
  const cheap = lowRing({tier: 4}), dear = lowRing({tier: 4, prices: {[BODY]: 300}}), a = cheap.E.solvePlan(cheap.C), b = dear.E.solvePlan(dear.C);
  assert.ok(a.tools.includes(BODY) && says(a) && marked(a), a.tools.join(', ')); assert.ok(!b.tools.includes(BODY) && !says(b) && !marked(b), b.tools.join(', '));
  assert.ok(a.expected < b.expected);
  // The third tier at 300 ex: nothing else gives it, so the plan pays.
  const only = lowRing({prices: {[BODY]: 300}}), c = only.E.solvePlan(only.C); assert.ok(c.tools.includes(BODY) && c.expected > 300);
  // Item level 38: the same steps, all of them within the rules everyone agrees on.
  const at38 = lowRing({itemLevel: 38}), d = at38.E.solvePlan(at38.C); assert.ok(d.tools.includes(BODY) && !says(d) && !marked(d), d.tools.join(', '));
  // Set to keep essences within the item's level: the fifth tier is rolled, the third is out of reach.
  const kept = lowRing({tier: 4, opts: {essencesBelowLevel: false}}), e = kept.E.solvePlan(kept.C); assert.ok(!e.tools.includes(BODY)); assert.ok(e.expected >= a.expected);
  const none = lowRing({opts: {essencesBelowLevel: false}}), f = none.E.solvePlan(none.C); assert.deepEqual([f.ok, f.reason, f.detail], [false, 'impossible-goal', 'target_cannot_roll']);
});

test('a Perfect Essence below its modifier\'s level: on a mace of item level 60 the swap costs the essence and its omen, as it does at 82', () => {
  for (const [itemLevel, open] of [[60, true], [82, false]]) {
    const E = createEngine(); setPrices(E, {...MARKETS.LIVE_LIKE, [BATTLE]: 300, [DEXTRAL]: 40, [SINISTRAL]: 40});
    const {mace, skills, prefixes, suffixes} = maceSet(E), low = m => E.flatten(m, m.tiers.length - 1);
    assert.equal(skills.tiers[0].ilvl, 72);
    const C = Object.assign(E.planContext(mace, prefixes.map(low), [low(suffixes[0])], [E.flatten(skills, 0)], itemLevel, 'rare', 'finish', {}), {league: 'challenge'}), plan = E.solvePlan(C);
    assert.equal(plan.ok, true, plan.reason); assert.ok(Math.abs(plan.expected - 340) < 1e-9, `${plan.expected}`);
    assert.equal(plan.steps[0].step, 'Perfect Essence of Battle with Omen of Dextral Crystallisation'); assert.deepEqual([...(plan.steps[0].unconfirmed || [])], open ? ['essence_level'] : []);
    assert.equal(plan.caveats.some(c => /Perfect Essence of Battle \(modifier level 72\) on this item of level 60/.test(c)), open);
  }
});

test('the tested strategies know the rule too, and never roll for a modifier that no orb can give', () => {
  const {E, C, life} = lowRing(), list = [...E.candidateStrategies(C)];
  assert.ok(list.length > 0 && list.every(s => s.anchor === life.id), 'every strategy uses the essence, for nothing else gives the third tier');
  const run = E.runStrategy(C, list[0], 300, 4, 0, 1, {maxActions: 2000}); assert.equal(run.statuses.completed, 300);
  assert.ok([...E.oddsCaveats(C, run.policy)].some(c => /Essence of the Body \(modifier level 38\)/.test(c)));
  // Without the essence (a strategy the search does not offer): the trial ends with the reason instead of rolling for ever.
  const lost = E.simTrial(C, {anchor: null, repl: null}, E.mulberry(2), {});
  assert.deepEqual([lost.status, lost.reason], ['failed', 'target_cannot_roll']); assert.ok(lost.operations < 60, `${lost.operations} steps`);
  // Beside a rarer wanted modifier that also has an essence but can be rolled at this level (Chaos Resistance T5), the
  // one crafted slot is kept for the tier that only the essence gives. (Otherwise the rarest one gets the essence.)
  const ring = C.base, chaos = ring.mods.find(m => m.name === '+#% to Chaos Resistance' && !m.des), pair = level => Object.assign(E.planContext(ring, [], [], [E.flatten(life, 2), E.flatten(chaos, 4)], level, 'normal', 'custom', {}), {league: 'challenge'});
  assert.ok(chaos.tiers[4].weight < life.tiers[2].weight && chaos.tiers[4].ilvl === 30 && E.essenceRecipes(pair(30), pair(30).targets[1], 'u').length > 0);
  assert.deepEqual([...new Set([...E.candidateStrategies(pair(30))].map(s => s.anchor))], [life.id]);
  assert.deepEqual([...new Set([...E.candidateStrategies(pair(82))].map(s => s.anchor))], [null, chaos.id], 'at item level 82 both can be rolled');
  // The same for a modifier that only an essence gives at any level: each strategy has the swap.
  const {mace, skills} = maceSet(E), D = Object.assign(E.planContext(mace, [], [], [E.flatten(skills, 0)], 82, 'normal', 'custom', {}), {league: 'challenge'});
  assert.ok(E.candidateStrategies(D).length > 0 && [...E.candidateStrategies(D)].every(s => s.repl === skills.id));
});

test('on random crafts on items of low level, after a tier that only an essence can give there, the solver\'s number agrees with the plan played out', t => {
  const R = prng(3838 + SHIFT), tally = {plans: 0, swaps: 0, upgrades: 0, drawn: 0, reasons: {}};
  while (tally.plans < 14 && tally.drawn < 300) {
    tally.drawn++;
    const E = createEngine(), base = pick(R, Object.values(E.BASES).filter(b => !b.jewel && E.weightsKnown(b))), ilvl = pick(R, [12, 20, 30, 45, 60]);
    // A modifier with an essence whose tier is above the item's level.
    const given = base.mods.filter(m => !m.des).flatMap(m => (m.ess || []).filter(e => !e.alt && Number.isInteger(e.ti) && m.tiers[e.ti].ilvl > ilvl).map(e => ({m, e})));
    if (!given.length) continue;
    const {m: raw, e} = pick(R, given);
    setPrices(E, {...MARKETS[pick(R, ['BUILTIN_LIKE', 'CHEAP_OMENS'])], [e.n]: pick(R, [6, 60, 300]), [DEXTRAL]: pick(R, [2, 40]), [SINISTRAL]: pick(R, [2, 40])});
    const targets = [E.flatten(raw, e.ti)], others = base.mods.filter(m => !m.des && !m.essOnly && !m.blood && !m.tree && m.tiers.some(x => x.ilvl <= ilvl && x.weight > 0) && !m.groups.some(g => raw.groups.includes(g)));
    if (R() < 0.6 && others.length) { const m = pick(R, others), tiers = m.tiers.map((x, i) => i).filter(i => m.tiers[i].ilvl <= ilvl); targets.push(E.flatten(m, tiers[tiers.length - 1])); }
    const opts = {basePrice: pick(R, [1, 5, 40]), leftovers: R() < 0.6}, C = Object.assign(E.planContext(base, [], [], targets, ilvl, 'normal', 'custom', opts), {league: 'challenge'});
    if (E.craftGoalError(C)) continue;
    const plan = E.solvePlan(C, {maxMs: 20000}), what = `${base.name}, item level ${ilvl}, ${targets.map(x => `${x.name} (${x.tierLabel})`).join(' + ')}, ${JSON.stringify(opts)}`;
    if (!plan.ok) { tally.reasons[plan.reason] = (tally.reasons[plan.reason] || 0) + 1; continue; }
    const uses = E.context.solverPlanMenu(plan.solution).filter(a => /^essence_/.test(a.kind) && base.mods.find(m => m.id === a.targetId).tiers[a.output.ti].ilvl > ilvl);
    assert.ok(uses.length > 0, `${what}: an essence above the item's level is in the plan`); assert.ok(plan.caveats.some(c => /gives its modifier on an item whose level is below/.test(c)), what);
    const sim = E.solverSimulate(C, plan.solution, plan.expected > 3000 ? 250 : 600, 700 + tally.drawn, {maxActions: 400000, ...GUARD});
    assert.equal(sim.completed, sim.trials, `${what}: ${JSON.stringify(sim.reasons)}`);
    assert.ok(agreesWithPlan(E, plan, sim).ok, `${what}: solver ${plan.expected.toFixed(1)}, played out ${sim.mean.toFixed(1)} ± ${sim.standardError.toFixed(1)}`);
    // The same craft with essences kept within the item's level has no plan at all: nothing else gives the tier.
    const kept = Object.assign(E.planContext(base, [], [], targets, ilvl, 'normal', 'custom', {...opts, essencesBelowLevel: false}), {league: 'challenge'});
    assert.equal(E.solvePlan(kept, {maxMs: 20000}).ok, false, what);
    tally.plans++; if (uses.some(a => a.kind === 'essence_replace')) tally.swaps++; if (uses.some(a => a.kind === 'essence_upgrade')) tally.upgrades++;
  }
  t.diagnostic(`${tally.drawn} crafts drawn, ${tally.plans} plans checked, ${tally.upgrades} with an essence on a Magic item, ${tally.swaps} with one on a Rare item; without a plan: ${JSON.stringify(tally.reasons)}`);
  assert.equal(tally.plans, 14, JSON.stringify(tally));
});

// ---------- 7. what the client's table gives and Craft of Exile's file did not have ----------
// (build_data.py, add_essences: the Lesser, normal and Greater Essence of Sorcery on wands, staves and foci; Essence of Hysteria on
// gloves; every essence on Grasping Mail. tests/client-facts.test.cjs holds the data against the client's table.)
const SORCERY = ['Lesser Essence of Sorcery', 'Essence of Sorcery', 'Greater Essence of Sorcery'], SPELL = '#% more Spell Damage', HYSTERIA = 'Essence of Hysteria';
const plainly = x => JSON.parse(JSON.stringify(x));      // (lists made in the engine's own realm are no lists of this one to assert)
const fresh = (E, base, want, opts) => Object.assign(E.planContext(base, [], [], want, (opts && opts.level) || 82, 'normal', 'custom', {basePrice: 1, leftovers: true, ...opts}), {league: 'challenge'});

test('Essence of Sorcery on a wand: each grade gives the spell damage prefix at its own tier, and a plan takes the grade that is good enough instead of rolling', () => {
  const E = createEngine(); setPrices(E, {...MARKETS.LIVE_LIKE, 'Greater Essence of Sorcery': 6, 'Essence of Sorcery': 3, 'Lesser Essence of Sorcery': 1});
  const wand = baseNamed(E, 'Wand'), spell = wand.mods.find(m => m.name === SPELL && !m.des);
  assert.deepEqual(SORCERY.map(n => { const e = spell.ess.find(x => x.n === n); return [e.ti, e.lvl, e.kind, e.alt, spell.tiers[e.ti].val]; }), [[6, 8, 'u', false, '24–26% more Spell Damage'], [4, 33, 'u', false, '32–36% more Spell Damage'], [2, 60, 'u', false, '42–46% more Spell Damage']]);
  assert.deepEqual([1, 2, 3, 4, 6].map(ti => E.flatten(spell, ti).essence), [null, 'Greater Essence of Sorcery', 'Greater Essence of Sorcery', 'Essence of Sorcery', 'Lesser Essence of Sorcery']);
  // "42–46% more Spell Damage or better" on a fresh wand: Transmutation, then the Greater essence. In closed form, from the raw weights:
  // hit is the chance that the orb gives the prefix at a tier that is good enough already, low that it gives a lower tier (in the
  // essence's way: start over); else the essence. cost = orb + low x (base + cost) + (1 - hit - low) x essence.
  const C = fresh(E, wand, [E.flatten(spell, 2)]), plan = E.solvePlan(C); assert.equal(plan.ok, true, plan.reason);
  assert.deepEqual([...plan.tools].sort(), ['Greater Essence of Sorcery', 'Orb of Transmutation', 'a fresh base'].sort()); assert.equal(plan.provenCheapest, true);
  const weight = (m, from = 0, to = m.tiers.length) => m.tiers.slice(from, to).reduce((n, t) => n + t.weight, 0), pool = wand.mods.filter(m => !m.des).reduce((n, m) => n + weight(m), 0);
  const hit = weight(spell, 0, 3) / pool, low = weight(spell, 3) / pool, orb = E.PRICES.byName['Orb of Transmutation'], closed = (orb + low * 1 + (1 - hit - low) * 6) / (1 - low);
  assert.ok(Math.abs(plan.expected - closed) < 1e-9, `${plan.expected} against ${closed}`);
  const sim = E.solverSimulate(C, plan.solution, 3000, 5 + SHIFT, GUARD); assert.equal(sim.completed, sim.trials); assert.ok(agrees(plan.expected, sim), `solver ${plan.expected.toFixed(2)}, played out ${sim.mean.toFixed(2)} ± ${sim.standardError.toFixed(2)}`);
  const policy = E.solverPolicy(C, plan.solution), rng = E.mulberry(6); let crafted = 0;
  for (let i = 0; i < 60; i++) { const done = E.simTrial(C, policy, rng, {maxActions: 5000}); assert.equal(done.status, 'completed'); const m = done.terminalState.mods.find(x => x.id === spell.id); assert.ok(m.ti <= 2); if (m.crafted) { crafted++; assert.equal(m.ti, 2); } }
  assert.ok(crafted > 40, `${crafted} of 60 finished with the essence`);
  // A lower tier is asked of the cheaper grade, and the tier above the Greater one's of no essence.
  assert.deepEqual([...E.solvePlan(fresh(E, wand, [E.flatten(spell, 4)])).tools].sort(), ['Essence of Sorcery', 'Orb of Transmutation', 'a fresh base'].sort());
  assert.ok(!E.solvePlan(fresh(E, wand, [E.flatten(spell, 1)])).tools.some(n => /Sorcery/.test(n)));
  // Without a price for the three the plan has to roll for the tier, at more than ten times the cost, and the answer names them.
  const N = createEngine(); setPrices(N, {...MARKETS.LIVE_LIKE}); for (const n of SORCERY) { delete N.PRICES.byName[n]; delete N.PRICES.meta[n]; } const wandN = baseNamed(N, 'Wand'), rolled = N.solvePlan(fresh(N, wandN, [N.flatten(wandN.mods.find(m => m.name === SPELL && !m.des), 2)]));
  assert.ok(rolled.ok && rolled.expected > 10 * plan.expected, `${rolled.expected}`); assert.deepEqual(plainly(rolled.leftOut.filter(n => /Sorcery/.test(n)).sort()), [...SORCERY].sort());
  // On a staff and on a focus the same three, with their own numbers.
  const staff = baseNamed(E, 'Staff'), focus = baseNamed(E, 'Focus'), given = base => { const m = base.mods.find(x => x.name === SPELL && !x.des); return SORCERY.map(n => m.tiers[m.ess.find(e => e.n === n).ti].val.split('%')[0]); };
  assert.deepEqual([given(staff), given(focus)], [['38–43', '51–57', '67–76'], ['13–15', '16–17', '18–19']]);
  assert.deepEqual([...E.solvePlan(fresh(E, focus, [E.flatten(focus.mods.find(m => m.name === SPELL && !m.des), 1)])).tools].sort(), ['Greater Essence of Sorcery', 'Orb of Transmutation', 'a fresh base'].sort());
});

test('Essence of Hysteria on gloves: a suffix that gloves cannot roll, on all six kinds; the plan swaps it in on a Rare item, and the checker reads the step the same way', () => {
  const E = createEngine(); setPrices(E, {...MARKETS.LIVE_LIKE, [HYSTERIA]: 6, [DEXTRAL]: 2});
  const all = Object.values(E.BASES).filter(b => /^Gloves/.test(b.name)), own = b => b.mods.filter(m => (m.ess || []).some(e => e.n === HYSTERIA)); assert.equal(all.length, 6);
  for (const b of all) { const [m, more] = own(b); assert.equal(more, undefined, b.name);
    assert.deepEqual([m.name, m.type, m.essOnly, [...m.groups], [...m.tags], m.tiers.length, m.tiers[0].val, m.tiers[0].ilvl, m.tiers[0].weight, {...m.ess[0]}], ['#% increased Critical Damage Bonus', 'suffix', true, ['CriticalStrikeMultiplier'], ['damage', 'critical'], 1, '25–29% increased Critical Damage Bonus', 45, 0, {n: HYSTERIA, lvl: 45, kind: 'r', alt: false, ti: 0}], b.name);
    assert.ok(!b.mods.some(x => x !== m && x.groups.includes('CriticalStrikeMultiplier')), `${b.name} rolls no modifier of that family`); }
  const gloves = baseNamed(E, 'Gloves (STR)'), [crit] = own(gloves), C = fresh(E, gloves, [E.flatten(crit, 0)]), plan = E.solvePlan(C); assert.equal(plan.ok, true, plan.reason);
  assert.ok(plan.tools.includes(HYSTERIA) && plan.provenCheapest, plan.tools.join()); assert.equal(E.targetRollable(C, C.targets[0]), false); assert.equal(E.targetReachable(C, C.targets[0]), true);
  const sim = E.solverSimulate(C, plan.solution, 2000, 9 + SHIFT, GUARD); assert.equal(sim.completed, sim.trials); assert.ok(agrees(plan.expected, sim), `solver ${plan.expected.toFixed(2)}, played out ${sim.mean.toFixed(2)} ± ${sim.standardError.toFixed(2)}`);
  // The step on a Rare pair of gloves with two suffixes: one of them goes, at even chances, and the new one is the crafted modifier.
  const suffixes = gloves.mods.filter(m => !m.des && !m.essOnly && !m.blood && !m.tree && m.type === 'suffix').filter((m, i, list) => !list.slice(0, i).some(x => x.groups.some(g => m.groups.includes(g)))).slice(0, 2), prefix = gloves.mods.find(m => !m.des && !m.essOnly && !m.blood && !m.tree && m.type === 'prefix');
  const st = item('rare', [prefix, ...suffixes].map(m => E.sMod(m, m.tiers.length - 1))), step = stepFor(E, C, HYSTERIA, 'suffix'), outs = E.craftOutcomes(C, st, step);
  assert.ok(step && Math.abs(total(outs) - 1) < 1e-12); assert.deepEqual(plainly(outs.map(o => [o.p, o.removed.type, o.added.id, o.added.crafted])), [0, 1].map(() => [0.5, 'suffix', crit.id, true]));
  // The independent checker, from the same modifier data: the same results at the same chances, with the omen and without.
  // (The swap as the rules have it, a.random: the planner's own "only when it is certain" is no rule of the game.)
  const swaps = E.craftMenu(C).filter(x => x.kind === 'essence_replace' && x.essence === HYSTERIA && x.random); assert.ok(swaps.length >= 2);
  for (const a of swaps) { const c = bridge.compareAction(E, C, st, a); assert.ok(c.agree, JSON.stringify(c)); }
});

test('Grasping Mail is a body armour to the essences: what they give body armours they give it, but for Essence of Enhancement, which has no modifier for its three defences', () => {
  const E = createEngine(); setPrices(E, {...MARKETS.LIVE_LIKE, 'Greater Essence of the Body': 6});
  const mail = baseNamed(E, 'Grasping Mail'), named = n => mail.mods.find(m => m.name === n && !m.des), life = named('+# to maximum Life'), all = named('#% increased Armour, Evasion and Energy Shield');
  assert.deepEqual(plainly(life.ess.map(e => [e.n, life.tiers[e.ti].val, e.lvl]).sort()), [['Essence of the Body', '+100–119 to maximum Life', 46], ['Greater Essence of the Body', '+120–139 to maximum Life', 54], ['Lesser Essence of the Body', '+30–39 to maximum Life', 16]]);
  // The modifier of the three defences rolls on it at the very tier that Essence of Enhancement gives other armour, and yet no essence
  // is noted on it: the client's six modifiers are for armour with one or two defences.
  assert.equal(all.ess, undefined); assert.ok(all.tiers.some(t => t.ilvl === 46 && t.val === '56–67% increased Armour, Evasion and Energy Shield'));
  assert.ok(!E.craftMenu(fresh(E, mail, [E.flatten(all, 0)])).some(a => /Enhancement/.test(a.essence || '')));
  const other = baseNamed(E, 'Body Armour (STR/DEX)'); assert.ok(other.mods.some(m => (m.ess || []).some(e => e.n === 'Essence of Enhancement')));
  // One of three attributes, as on every base that rolls all three: noted, and no step that a plan can count on.
  for (const n of ['+# to Strength', '+# to Dexterity', '+# to Intelligence']) { const m = named(n); assert.deepEqual(plainly(m.ess.map(e => [e.n, e.alt, e.kind]).sort()), [['Essence of the Infinite', true, 'u'], ['Greater Essence of the Infinite', true, 'u'], ['Lesser Essence of the Infinite', true, 'u']]); assert.equal(E.flatten(m, 4).essence, null); }
  // What only an essence or alloy gives it is what the other body armours have, word for word.
  const only = b => b.mods.filter(m => m.essOnly).map(m => `${m.type} ${m.name} ${m.tiers.map(t => `${t.val}@${t.ilvl}`).join()} ${m.ess.map(e => `${e.n}/${e.kind}/${e.alt}`).join()}`).sort();
  assert.deepEqual(plainly(only(mail)), plainly(only(other).filter(x => only(baseNamed(E, 'Body Armour (INT)')).includes(x)))); assert.equal(only(mail).length, 9);
  // A plan: Life of 120 or more by the Greater essence.
  const C = fresh(E, mail, [E.flatten(life, life.ess.find(e => /^Greater/.test(e.n)).ti)]), plan = E.solvePlan(C); assert.equal(plan.ok, true, plan.reason); assert.ok(plan.tools.includes('Greater Essence of the Body'), plan.tools.join());
  const sim = E.solverSimulate(C, plan.solution, 2000, 11 + SHIFT, GUARD); assert.equal(sim.completed, sim.trials); assert.ok(agrees(plan.expected, sim), `solver ${plan.expected.toFixed(2)}, played out ${sim.mean.toFixed(2)} ± ${sim.standardError.toFixed(2)}`);
});

// ---------- 8. two fractured modifiers on one item ----------
test('two fractured modifiers, as on the owner\'s amulets: the Fracturing Orb or a Forgemark first, then Essence of the Breach; the other order is refused', () => {
  // REAL.amulet (tests/support/item-text.cjs): a fractured "+3 to Level of all Spell Skills" beside the fractured and crafted "+20% to Maximum
  // Quality" of Essence of the Breach. The orb takes no item that has a fractured modifier, so the essence came second.
  const E = createEngine(); setPrices(E, {...MARKETS.LIVE_LIKE, 'Fracturing Orb': 20, [BREACH]: 6});
  const amulet = baseNamed(E, 'Amulet'), named = (n, side) => amulet.mods.find(m => m.name === n && !m.des && !m.essOnly && !m.blood && !m.tree && (!side || m.type === side));
  const spell = named('+# to Level of all Spell Skills'), damage = named('#% increased Spell Damage'), rarity = named('#% increased Rarity of Items found', 'prefix'), fire = named('+#% to Fire Resistance'), quality = amulet.mods.find(m => m.name === QUALITY && m.essOnly);
  const C = fresh(E, amulet, [E.flatten(spell, 0), Object.assign(E.flatten(quality, 0), {must: true}), E.flatten(damage, 0)], {level: 81, basePrice: 10});
  const menu = E.craftMenu(C), orb = menu.find(a => a.kind === 'fracture'), swaps = menu.filter(a => a.kind === 'essence_replace' && a.random && a.essence === BREACH); assert.ok(orb && swaps.length === 3);
  const agrees = (st, a) => { const c = bridge.compareAction(E, C, st, a); assert.ok(c.agree, JSON.stringify(c)); return c; };
  // 1. The orb on a Rare amulet with four modifiers: any of them, at a quarter each.
  const four = item('rare', [E.sMod(spell, 0), E.sMod(damage, 2), E.sMod(rarity, 0), E.sMod(fire, 1)]);
  assert.equal(E.craftRefusal(C, four, orb), null); assert.deepEqual(plainly(E.craftOutcomes(C, four, orb).map(o => [o.p, o.fractured.id]).sort()), plainly([spell, damage, rarity, fire].map(m => [0.25, m.id]).sort())); agrees(four, orb);
  // 2. Then the essence: one of the three that are not fractured goes, and its own modifier comes, crafted and fractured.
  const locked = item('rare', [E.sMod(spell, 0, {fractured: true}), E.sMod(damage, 2), E.sMod(rarity, 0), E.sMod(fire, 1)]);
  for (const a of swaps) { assert.equal(E.craftRefusal(C, locked, a), null, a.side); const outs = E.craftOutcomes(C, locked, a); assert.ok(Math.abs(total(outs) - 1) < 1e-12);
    assert.ok(outs.every(o => o.removed.id !== spell.id && o.added.id === quality.id && o.added.crafted && o.added.fractured), a.side); agrees(locked, a); }
  assert.equal(E.craftOutcomes(C, locked, swaps.find(a => a.side === 'any')).length, 3);
  // 3. The amulet with both is an item that the rules allow, and nothing takes either modifier off it again.
  const both = item('rare', [E.sMod(spell, 0, {fractured: true}), E.sMod(quality, 0, {crafted: true, fractured: true}), E.sMod(rarity, 0), E.sMod(fire, 1)]);
  assert.equal(E.simStateError(both, C.cap), null); assert.deepEqual(checker.problems(bridge.itemOf(E, C, both)), []);
  for (const a of menu.filter(x => x.kind === 'annul' || x.kind === 'chaos')) if (!E.craftRefusal(C, both, a)) assert.ok(E.craftOutcomes(C, both, a).every(o => !o.removed.fractured), JSON.stringify(a.ledger));
  // 4. The other order does not exist: the orb refuses an item with a fractured modifier, and the essence's is one.
  const essenceFirst = item('rare', [E.sMod(spell, 0), E.sMod(quality, 0, {crafted: true, fractured: true}), E.sMod(rarity, 0), E.sMod(fire, 1), E.sMod(damage, 2)]);
  assert.equal(E.craftRefusal(C, essenceFirst, orb), 'ineligible_fracture'); assert.equal(agrees(essenceFirst, orb).rule, 'already-fractured'); assert.equal(E.craftRefusal(C, both, orb), 'ineligible_fracture');
  // 5. A Forgemark does what the orb does, on a modifier of the player's choice: before the essence it can be put on, after it no more.
  const marks = st => E.craftMarkActions(C, st).filter(a => a.modId === spell.id && a.grade === 'greater'); assert.equal(marks(four).length, 1);
  assert.equal(E.craftRefusal(C, four, marks(four)[0]), null); agrees(four, marks(four)[0]);
  assert.ok(E.craftRefusal(C, essenceFirst, marks(essenceFirst)[0]), 'no mark beside a fractured modifier'); agrees(essenceFirst, marks(essenceFirst)[0]);
});
