'use strict';
// An ordinary modifier through a bone. A reveal at the Well of Souls can offer a modifier of the item's ordinary list, and the item then
// has it as a desecrated one. Three of the owner's items have one: the plain rarity suffix of amulets ("{ Desecrated Suffix Modifier
// "of Archaeology" (Tier: 1) } 17(15-18)% increased Rarity of Items found"), flat fire damage on a ring ("Cremating") and critical
// damage on another amulet ("of Destruction"). The planner had no way to ask for that.
//
// Since "the bone for any wanted modifier": the goal is the set of modifiers on the finished item, not how each came. The modifier is an ordinary wish, satisfied by itself and
// by its desecrated self; a bone may give any wanted modifier that a reveal could offer, and bone: true only keeps the bone for one (tests/bone-any.test.cjs has the search).
const test = require('node:test'), assert = require('node:assert/strict');
const {createEngine, planItem} = require('../engine.cjs');
const {MARKETS} = require('./support/markets.cjs'), {setPrices} = require('./support/fixed-prices.cjs'), {prng} = require('./support/random-crafts.cjs');
const {foreseen} = require('./support/solver-kit.cjs');
const checker = require('./checker/rules.cjs'), bridge = require('./checker/bridge.cjs');

const SHIFT = Number(process.env.POE2_CHECK_SEED || 0) * 1000003, plain = x => JSON.parse(JSON.stringify(x));
const named = (X, name) => Object.values(X.BASES).find(b => b.name === name), mod = (base, name, side) => base.mods.find(m => m.name === name && !m.des && !m.essOnly && !m.blood && !m.tree && (!side || m.type === side));
const LIFE = '+# to maximum Life', MANA = '+# to maximum Mana', RARITY = '#% increased Rarity of Items found', FIRE = '+#% to Fire Resistance', COLD = '+#% to Cold Resistance', CRIT = '#% increased Critical Damage Bonus', SPIRIT = '+# to Spirit';
const BONE = 'Preserved Collarbone', ANCIENT = 'Ancient Collarbone', NECRO = 'Omen of Dextral Necromancy', LIGHT = 'Omen of Light';
// Every tool dear, except those a test names: so that the plan is the one worked out by hand.
const priced = cheap => { const X = createEngine(); setPrices(X, {...Object.fromEntries(Object.keys(MARKETS.LIVE_LIKE).map(n => [n, 5000])), ...cheap}, {orb: 5000, omen: 5000, ess: 5000, bone: 5000, rune: 5000, mark: 5000}); return X; };
const item = (rarity, mods) => ({rarity, mods, corrupted: false, sanctified: false, mirrored: false});
// The amulet of the tests: three prefixes and two suffixes to keep, one suffix slot open, and the rarity suffix wanted through a bone.
function amuletCraft(X, {chance = 0.25, tier = 0, level = 82, more = {}, keep = [[LIFE, 'prefix'], [MANA, 'prefix'], [RARITY, 'prefix'], [FIRE, 'suffix'], [COLD, 'suffix']], remove = []} = {}) {
  const amulet = named(X, 'Amulet'), flat = ([name, side]) => { const m = mod(amulet, name, side); return X.flatten(m, m.tiers.length - 1); }, rarity = mod(amulet, RARITY, 'suffix');
  const C = Object.assign(X.planContext(amulet, keep.map(flat), remove.map(flat), [X.flattenBone(rarity, tier)], level, 'rare', 'finish', {leftovers: false, ...(chance ? {desChance: chance} : {}), ...more}), {league: 'challenge'});
  return {X, C, amulet, rarity};
}
const step = (X, C, kind, test) => X.craftMenu(C).find(a => a.kind === kind && (!test || test(a)));
const one = (X, C, st, a, pick) => { const outs = X.craftOutcomes(C, st, a), o = pick ? outs.find(pick) : outs[0]; assert.ok(o, 'no such result'); return X.craftResultState(st, o); };

test('a wanted modifier that the bone is kept for is an ordinary wish: either form of it on the item satisfies it, and the reveal gives the desecrated one', () => {
  const X = priced({}), {C, amulet, rarity} = amuletCraft(X), flat = X.flattenBone(rarity, 0);
  assert.deepEqual(plain([flat.id, flat.type, flat.des, flat.bone, flat.tierIdx, flat.name, flat.ilvl]), [rarity.id, 'suffix', false, true, 0, '15–18% increased Rarity of Items found', 40]);
  // On an item it is the id of the ordinary one, desecrated: boneOrdinary tells such a modifier. The wish is satisfied by both.
  const on = X.sMod(rarity, 0, {des: true}), plainOne = X.sMod(rarity, 0); assert.equal(X.boneOrdinary(amulet, on), true); assert.equal(X.boneOrdinary(amulet, plainOne), false, 'the ordinary one is not'); const lich = amulet.mods.find(m => m.des && m.faction); assert.equal(X.boneOrdinary(amulet, X.sMod(lich, 0)), false, 'nor is a modifier that only desecration gives');
  assert.deepEqual([X.simSatisfies(on, flat), X.simSatisfies(plainOne, flat), X.simSatisfies(on, X.flatten(rarity, 0)), X.simSatisfies(X.sMod(rarity, 1, {des: true}), flat)], [true, true, true, false]);
  // A modifier that only desecration gives is still satisfied by nothing else.
  assert.equal(X.simSatisfies(Object.assign(X.sMod(lich, 0), {des: false}), X.flatten(lich, 0)), false);
  // No modifier of the craft is tied to the bone: the bone may give it, and it is the only one that could here.
  assert.equal(X.craftDesWanted(C), null); assert.deepEqual(plain(X.boneCandidates(C).map(t => t.id)), [rarity.id]); assert.equal(X.context.desWantedLevel(C, X.boneCandidates(C)[0]), 40);
  assert.deepEqual(plain(X.boneCandidates(amuletCraft(X, {chance: null}).C)), [], 'without a typed chance a bone gives nothing');
  // The goal: all six. Its own ordinary self beside it is two modifiers of one group.
  assert.equal(X.craftGoal(C).wanted, 6); assert.equal(X.craftGoalError(C), null); assert.ok(X.findConflict([X.flattenBone(rarity, 0), X.flatten(rarity, 1)]));
});

test('the rules: a bone, then the reveal gives it as a desecrated modifier with the typed chance; and where it cannot be offered', () => {
  const X = priced({}), {C, amulet, rarity} = amuletCraft(X), start = X.craftStart(C), agrees = (C, st, a) => { const c = bridge.compareAction(X, C, st, a); assert.ok(c.agree, JSON.stringify(c)); return c; };
  const bone = step(X, C, 'desecrate', a => a.bone === BONE && a.side === 'suffix' && !a.lord), reveal = step(X, C, 'reveal', a => !a.echoes), echoes = step(X, C, 'reveal', a => a.echoes);
  assert.equal(X.craftRefusal(C, start, bone), null); agrees(C, start, bone); const hidden = one(X, C, start, bone); assert.ok(hidden.mods.some(m => m.unrevealed && m.type === 'suffix'));
  const outs = X.craftOutcomes(C, hidden, reveal); assert.deepEqual(plain(outs.map(o => [o.p, o.added.id, o.added.des, !!o.added.unknown]).sort()), [[0.25, rarity.id, true, false], [0.75, 'desecrated:other', true, true]].sort()); agrees(C, hidden, reveal);
  const hit = outs.find(o => o.added.id === rarity.id).added; assert.deepEqual(plain([hit.type, hit.ti, hit.name, hit.crafted, hit.fractured, hit.faction]), ['suffix', 0, '15–18% increased Rarity of Items found', false, false, null]);
  // With Omen of Abyssal Echoes: a second set of three, taken to be as likely to hold it.
  assert.ok(Math.abs(X.craftOutcomes(C, hidden, echoes).find(o => o.added.id === rarity.id).p - (1 - 0.75 * 0.75)) < 1e-12); agrees(C, hidden, echoes);
  // The finished amulet: six modifiers, one of them desecrated. Engine and checker take it for an item, and for finished.
  const done = one(X, C, hidden, reveal, o => o.added.id === rarity.id); assert.equal(X.simStateError(done, C.cap), null); assert.deepEqual(checker.problems(bridge.itemOf(X, C, done)), []); assert.equal(X.solverDone(X.solverModel(C), X.solverPosition(X.solverModel(C), done)), true);
  // Where the reveal cannot offer it: only "one that was not asked for" is left.
  const never = (C, st, what) => { const o = X.craftOutcomes(C, st, step(X, C, 'reveal', a => !a.echoes)); assert.deepEqual(plain(o.map(x => [x.p, x.added.id])), [[1, 'desecrated:other']], what); agrees(C, st, step(X, C, 'reveal', a => !a.echoes)); };
  // 1. The same modifier is on the item as an ordinary one: one group, one modifier.
  const withIt = amuletCraft(X, {keep: [[LIFE, 'prefix'], [MANA, 'prefix'], [FIRE, 'suffix']], remove: [[RARITY, 'suffix']]}); never(withIt.C, one(X, withIt.C, X.craftStart(withIt.C), step(X, withIt.C, 'desecrate', a => a.bone === BONE && a.side === 'suffix' && !a.lord)), 'its ordinary self is on the item');
  // 2. The hidden modifier is a prefix.
  const open = amuletCraft(X, {keep: [[LIFE, 'prefix'], [MANA, 'prefix'], [FIRE, 'suffix'], [COLD, 'suffix']]}); never(open.C, one(X, open.C, X.craftStart(open.C), step(X, open.C, 'desecrate', a => a.bone === BONE && a.side === 'prefix' && !a.lord)), 'the bone went to the other side');
  // 3. An Ancient bone: "minimum modifier level 40". The first tier of the rarity suffix has level 40 and can come; the second (24) cannot.
  const ancient = C => one(X, C, X.craftStart(C), step(X, C, 'desecrate', a => a.bone === ANCIENT && a.side === 'suffix' && !a.lord));
  assert.equal(X.craftOutcomes(C, ancient(C), reveal).length, 2); agrees(C, ancient(C), reveal); const second = amuletCraft(X, {tier: 1}); never(second.C, ancient(second.C), 'below the bone\'s minimum modifier level');
  assert.equal(X.craftOutcomes(second.C, one(X, second.C, X.craftStart(second.C), step(X, second.C, 'desecrate', a => a.bone === BONE && a.side === 'suffix' && !a.lord)), reveal).length, 2, 'a Preserved bone has no minimum');
  // 4. The item's level is below the modifier's.
  // Then no reveal can ever offer it in this craft, so the bone is for nothing (boneCandidates) and the reveal is no step at all.
  const low = amuletCraft(X, {level: 35}); assert.deepEqual(plain(X.boneCandidates(low.C)), []);
  assert.equal(X.craftRefusal(low.C, one(X, low.C, X.craftStart(low.C), step(X, low.C, 'desecrate', a => a.bone === BONE && a.side === 'suffix' && !a.lord)), step(X, low.C, 'reveal', a => !a.echoes)), 'reveal_needs_a_chance', 'the amulet is of level 35 and the tier needs 40');
  // 5. No lich omen is a step for it: those guarantee a modifier of their lord.
  assert.ok(!X.craftMenu(C).some(a => a.kind === 'desecrate' && a.lord));
});

test('the modifier on the item is a desecrated one: it cannot be fractured, no second bone goes on, and Omen of Light takes it off', () => {
  const X = priced({}), {C, amulet, rarity} = amuletCraft(X), agrees = (st, a) => { const c = bridge.compareAction(X, C, st, a); assert.ok(c.agree, JSON.stringify(c)); return c; }, m = (name, side) => X.sMod(mod(amulet, name, side), 3);
  const four = item('rare', [m(LIFE, 'prefix'), m(MANA, 'prefix'), m(FIRE, 'suffix'), m(COLD, 'suffix'), X.sMod(rarity, 0, {des: true})]);
  assert.equal(X.simStateError(four, C.cap), null); assert.deepEqual(checker.problems(bridge.itemOf(X, C, four)), []);
  // The Fracturing Orb: one of the four others, a quarter each. "Desecrated modifiers do not count" (patch notes 1.0.0): with three
  // others the orb is refused, and on an item with the ordinary rarity suffix it is one of five.
  const orb = step(X, C, 'fracture'), locked = X.craftOutcomes(C, four, orb); assert.deepEqual(plain(locked.map(o => [o.fractured.id, o.p]).sort()), plain([[LIFE, 'prefix'], [MANA, 'prefix'], [FIRE, 'suffix'], [COLD, 'suffix']].map(([n, side]) => [mod(amulet, n, side).id, 0.25]).sort())); agrees(four, orb);
  const three = item('rare', [...four.mods.slice(0, 3), four.mods[4]]); assert.equal(X.craftRefusal(C, three, orb), 'ineligible_fracture'); agrees(three, orb);
  assert.equal(X.craftOutcomes(C, item('rare', [...four.mods.slice(0, 4), X.sMod(rarity, 0)]), orb).length, 5);
  // No bone on an item that has a desecrated modifier; the Orb of Annulment with Omen of Light takes exactly that one.
  const bone = step(X, C, 'desecrate', a => a.bone === BONE && a.side === 'suffix' && !a.lord); assert.equal(X.craftRefusal(C, four, bone), 'already_desecrated'); agrees(four, bone);
  const light = step(X, C, 'annul', a => a.side === 'des'), gone = X.craftOutcomes(C, four, light); assert.deepEqual(plain(gone.map(o => [o.p, o.removed.id, o.removed.des])), [[1, rarity.id, true]]); agrees(four, light);
  // The modifier and its ordinary self on one item: no item. So is a second desecrated modifier.
  const both = item('rare', [...four.mods, X.sMod(rarity, 2)]), lich = amulet.mods.find(x => x.des && x.type === 'prefix'), two = item('rare', [...four.mods, X.sMod(lich, 0)]);
  for (const st of [both, two]) { assert.ok(X.simStateError(st, C.cap)); assert.ok(checker.problems(bridge.itemOf(X, C, st)).length > 0); }
});

test('a plan worked out by hand: the bone, the reveal, and Omen of Light after a miss', () => {
  // Bone 10 ex, Omen of Dextral Necromancy 5 ex, Orb of Annulment 2 ex, Omen of Light 3 ex; the reveal costs nothing and offers the
  // rarity suffix one time in four. A miss leaves a desecrated modifier that was not asked for; the Annulment with Omen of Light takes
  // it off for certain, and the amulet is where it was. V = 15 + 0.75 x (5 + V), so V = (15 + 3.75) / 0.25 = 75 ex.
  const X = priced({[BONE]: 10, [NECRO]: 5, 'Orb of Annulment': 2, [LIGHT]: 3}), {C, amulet, rarity} = amuletCraft(X), plan = X.solvePlan(C, {maxMs: 0});
  assert.equal(plan.ok, true, plan.reason); assert.ok(Math.abs(plan.expected - 75) < 1e-9, String(plan.expected)); assert.deepEqual([...plan.tools].sort(), [BONE, LIGHT, NECRO, 'Orb of Annulment'].sort());
  for (const [tool, count] of [[BONE, 4], [NECRO, 4], ['Orb of Annulment', 3], [LIGHT, 3]]) assert.ok(Math.abs(plan.expectedCounts[tool] - count) < 1e-9, `${tool}: ${plan.expectedCounts[tool]}`);
  assert.deepEqual([...plan.steps].slice(0, 2).map(s => s.kind), ['desecrate', 'reveal']);
  const sim = X.solverSimulate(C, plan.solution, 4000, 5, {maxMs: 60000}); assert.equal(sim.completed, sim.trials); assert.ok(Math.abs(sim.mean - 75) < 4 * sim.standardError, `${sim.mean} ± ${sim.standardError}`);
  const walk = foreseen(assert, X, C, plan, {steps: 40, seed: 3 + SHIFT, what: 'the amulet'}); assert.ok(walk.items >= 3, JSON.stringify(walk));
  // What the plan says of it: the chance is the player's own, and the same modifier by an orb is not counted.
  const notes = [...plan.caveats]; assert.ok(notes.some(c => /^What the Well of Souls offers is not published\. The plan uses the chance you typed: 25%/.test(c)));
  const note = notes.find(c => /^A bone for any wanted mod:/.test(c)); assert.equal(note, 'A bone for any wanted mod: a reveal can give “15–18% increased Rarity of Items found” here, as a desecrated mod. Reveals have offered ordinary mods like this one on real items; how often is not published, so the chance is yours. You kept the bone for this one. A mod counts however it comes: from the bone, from an orb or from an essence.');
  // It is not called the cheapest: a bone without the Necromancy omen costs 5 ex less, and the plan never counts on what that does. (The limit itself: tests/bone-any.test.cjs.)
  assert.deepEqual([plan.provenCheapest, plan.boneOpen], [false, true]);
  // Twice the chance: half the tries. Without a chance there is no bone in the plan, and the whole amulet is planned and paid for all the same: the suffix comes from orbs (dear ones, here).
  const twice = X.solvePlan(amuletCraft(X, {chance: 0.5}).C, {maxMs: 0}); assert.ok(Math.abs(twice.expected - (15 + 0.5 * 5) / 0.5) < 1e-9, String(twice.expected));
  const none = X.solvePlan(amuletCraft(X, {chance: null}).C, {maxMs: 0}); assert.equal(none.ok, true, none.reason); assert.ok(!none.conditional); assert.ok(!none.tools.includes(BONE)); assert.ok(none.expected > 5000); assert.deepEqual(plain(none.boneUntyped), ['15–18% increased Rarity of Items found']); assert.equal(none.desecration, null);
});

test('its ordinary self counts: an amulet that has the modifier from an orb is finished, and one that has a worse tier of it keeps that out of the reveal', () => {
  const X = priced({[BONE]: 10, [NECRO]: 5, 'Orb of Annulment': 2, [LIGHT]: 3, 'Omen of Dextral Annulment': 1}), {C, amulet, rarity} = amuletCraft(X), M = X.solverModel(C), i = M.T.findIndex(t => t.id === rarity.id && t.side === 'suffix');
  assert.ok(i >= 0 && !M.T[i].des); assert.deepEqual(plain(M.des.cands.map(c => [c.i, c.side, c.level, c.lord])), [[i, 'suffix', 40, null]]);
  const five = X.craftStart(C).mods, as = last => ({rarity: 'rare', mods: five.concat(last), corrupted: false, sanctified: false, mirrored: false});
  // By an orb: on, not the desecrated one, finished. From the bone: on, the desecrated one, finished.
  const rolled = X.solverPosition(M, as([X.sMod(rarity, 0)])), revealed = X.solverPosition(M, as([X.sMod(rarity, 0, {des: true})]));
  assert.deepEqual([rolled.t[i], rolled.dz, X.solverDone(M, rolled), revealed.t[i], revealed.dz, X.solverDone(M, revealed)], [1, 0, true, 1, i + 1, true]);
  // The two are different items to the search: a bone goes on the first and not on the second, and Omen of Light takes the modifier off the second only.
  assert.notEqual(X.context.solverKey(rolled), X.context.solverKey(revealed));
  // A worse tier of it on the amulet, marked to remove: the plan takes it off first (the reveal could not offer the modifier beside it), and plays out as it says.
  const low = amuletCraft(X, {remove: [[RARITY, 'suffix']], more: {startPrice: 40}}), plan = X.solvePlan(low.C, {maxMs: 0}); assert.equal(plan.ok, true, plan.reason); assert.equal(plan.steps[0].kind, 'annul'); assert.ok(plan.tools.includes(BONE));
  const sim = X.solverSimulate(low.C, plan.solution, 3000, 7, {maxMs: 60000}); assert.equal(sim.completed, sim.trials); assert.ok(Math.abs(sim.mean - plan.expected) < 4 * sim.standardError + 1e-9, `${plan.expected} against ${sim.mean} ± ${sim.standardError}`);
  foreseen(assert, X, low.C, plan, {steps: 60, seed: 5 + SHIFT, what: 'the amulet with a low rarity suffix'});
});

test('planItem: {id, tier, bone: true} asks for a modifier through a bone; the answer names it so', () => {
  const E = createEngine(), amulet = named(E, 'Amulet'), id = Object.keys(E.BASES).find(k => E.BASES[k] === amulet), m = (name, side) => mod(amulet, name, side).id, low = (name, side) => ({id: m(name, side), tier: mod(amulet, name, side).tiers.length - 1});
  const prices = {...Object.fromEntries(Object.keys(MARKETS.LIVE_LIKE).map(n => [n, 5000])), [BONE]: 10, [NECRO]: 5, 'Orb of Annulment': 2, [LIGHT]: 3};
  const ask = more => planItem(createEngine(), {baseId: id, itemLevel: 82, prices, targets: [{id: m(RARITY, 'suffix'), tier: 0, bone: true}], start: {rarity: 'rare', keep: [low(LIFE, 'prefix'), low(MANA, 'prefix'), low(RARITY, 'prefix'), low(FIRE, 'suffix'), low(COLD, 'suffix')]}, leftovers: false, solver: {trials: 0, maxMs: 0}, search: {screenMs: 0, finalMs: 0, screenN: 4, finalN: 8, minTrials: 4}, ...more});
  const got = ask({desChance: 0.25}); assert.equal(got.solver.ok, true, got.solver.reason); assert.ok(Math.abs(got.solver.expectedExalted - 75) < 1e-6, String(got.solver.expectedExalted));
  assert.deepEqual(got.targets.find(t => t.id === m(RARITY, 'suffix')), {id: m(RARITY, 'suffix'), name: '15–18% increased Rarity of Items found', type: 'suffix', tier: 'T1', bone: true});
  // A modifier that only desecration gives needs no such word, and a modifier that only an essence gives cannot come through a bone.
  assert.throws(() => ask({targets: [{id: amulet.mods.find(x => x.des).id, tier: 0, bone: true}]}), /bone: true is for an ordinary modifier/);
  assert.throws(() => ask({targets: [{id: amulet.mods.find(x => x.essOnly).id, tier: 0, bone: true}]}), /bone: true is for an ordinary modifier/);
  assert.throws(() => ask({targets: [{id: m(RARITY, 'suffix'), tier: 0, bone: 1}]}), /bone must be a boolean/);
});

// ---------- the paste box ----------
const {page} = require('./support/page-kit.cjs'), {REAL, itemText} = require('./support/item-text.cjs'), {asker, pasteAlong} = require('./support/paste-along.cjs');
const pricedPage = cheap => { const P = page(); setPrices(P, {...Object.fromEntries(Object.keys(MARKETS.LIVE_LIKE).map(n => [n, 5000])), ...cheap}, {orb: 5000, omen: 5000, ess: 5000, bone: 5000, rune: 5000, mark: 5000}); return P; };

test('the paste box reads the modifier as the desecrated one it is: finished with it, and finished with its ordinary self', async () => {
  const P = pricedPage({[BONE]: 10, [NECRO]: 5, 'Orb of Annulment': 2, [LIGHT]: 3}), V = P.context.V, {C, amulet, rarity} = amuletCraft(P), {plan} = V.planForPage(C, {maxMs: 0, simMs: 0, trials: 0}); assert.equal(plan.ok, true, plan.reason);
  const p = asker(P, C, plan), words = r => V.askHTML(r, p.about, true).replace(/<[^>]*>/g, ' ').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim(), R = prng(9);
  const kept = [[LIFE, 'prefix'], [MANA, 'prefix'], [RARITY, 'prefix'], [FIRE, 'suffix'], [COLD, 'suffix']].map(([n, side]) => { const m = mod(amulet, n, side); return P.sMod(m, m.tiers.length - 1); }), text = last => itemText(amulet, {rarity: 'rare', mods: [...kept, ...last]}, 82, R);
  // With the desecrated rarity suffix: finished, and the answer says what it read.
  const done = await p.paste(text([P.sMod(rarity, 0, {des: true})])); assert.ok(done.answer && done.answer.done, words(done)); assert.match(words(done), /increased Rarity of Items found \(T1, desecrated, level 40\)/);
  // The amulet as it started: the bone. With an unrevealed suffix from that bone: the reveal.
  const first = await p.paste(text([])); assert.match(words(first), /Preserved Collarbone/);
  // With the rarity suffix as an ordinary mod: finished as well. The goal is the mods on the item, not how each came.
  const ordinary = await p.paste(text([P.sMod(rarity, 0)])); assert.ok(ordinary.answer && ordinary.answer.done, words(ordinary)); assert.match(words(ordinary), /increased Rarity of Items found \(T1, level 40\)/); assert.doesNotMatch(words(ordinary), /T1, desecrated/);
  // The owner's amulet has exactly such a modifier, and the box reads it so.
  const read = V.askRead(REAL.amulet, {...p.about, itemLvl: 81, targets: []}), line = read.parts.find(x => x.entry && /Rarity/.test(x.entry.text) && x.entry.side === 'suffix');
  assert.deepEqual(plain(line.options.map(o => [o.id, o.side, o.ti, o.des])), [[rarity.id, 'suffix', 0, true]]); assert.equal(read.parts.find(x => x.entry && /Rarity/.test(x.entry.text) && x.entry.side === 'prefix').options[0].des, undefined, 'the rarity prefix beside it is an ordinary mod');
});

test('pasted along the way: every item of such a craft gets the plan\'s own step', async () => {
  const P = pricedPage({[BONE]: 10, [NECRO]: 5, 'Orb of Annulment': 2, [LIGHT]: 3}), {C} = amuletCraft(P), plan = P.solvePlan(C, {maxMs: 0}), seen = {}; assert.equal(plan.ok, true, plan.reason);
  await pasteAlong(P, C, plan, {seed: SHIFT + 3, moves: 120, what: 'the amulet', seen});
  // (Each kind of item once: the amulet before the bone, with the hidden suffix, finished, and with one of the mods that were not asked for.)
  assert.ok(seen.items >= 10 && seen.listed === seen.items && seen.desecrate >= 1 && seen.reveal >= 1 && seen.annul >= 1 && seen.completed >= 1, JSON.stringify(seen));
});
