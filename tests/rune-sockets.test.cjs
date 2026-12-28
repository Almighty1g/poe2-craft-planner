'use strict';
// The two augment runes that raise a limit of the item they are in, as steps of the plan: Serle's Triumph ("+1 Suffix
// Modifier allowed") and Astrid's Creativity ("Can have 1 additional Crafted Modifier"). Both are Socket-bound: they "cannot
// be removed, replaced or extracted by any means" (the game's glossary), so an item given up takes its rune with it.
//
// 1. The rule functions, with the independent checker beside them.
// 2. Which crafts have the runes as steps.
// 3. The search: its summary against the rule functions; when to socket, worked out by hand; the same item where the rune is
//    not used; items that hold one already; random crafts.
//
// Not confirmed in game: both runes in one item. The number of sockets an item can have is what guides say.
const test = require('node:test');
const assert = require('node:assert/strict');
const {createEngine, planItem} = require('../engine.cjs');
const checker = require('./checker/rules.cjs');
const bridge = require('./checker/bridge.cjs');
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
const SERLE = "Serle's Triumph", ASTRID = "Astrid's Creativity", SOCKET = "Artificer's Orb";
// A craft whose runes are steps, whatever they cost. It starts from a Normal base with nothing wanted.
const free = (E, base, opts = {}) => E.runeContext(Object.assign(E.planContext(base, [], [], [], 82, 'normal', 'custom', {runeSteps: true, ...opts}), {league: 'challenge'}), () => true);
const socket = (E, C, rune) => E.craftMenu(C).find(a => a.kind === 'socket' && a.rune === rune);
const item = (rarity, mods, runes = []) => ({rarity, mods, runes, corrupted: false, sanctified: false, mirrored: false});
// n prefixes and n suffixes of a base that share no group with each other or with the modifiers given.
function apart(base, avoid, n) {
  const taken = new Set(avoid.flatMap(m => m.groups)), some = side => base.mods.filter(m => !m.des && !m.essOnly && !m.blood && !m.tree && m.type === side).filter(m => {
    if (m.groups.some(g => taken.has(g))) return false; m.groups.forEach(g => taken.add(g)); return true; }).slice(0, n);
  return {prefixes: some('prefix'), suffixes: some('suffix')};
}

// ---------- 1. the rule functions, and the checker beside them ----------

test('which items take a rune, how many, and what it does to their limits; it is there for good', () => {
  const E = createEngine(), rooms = {};
  for (const base of Object.values(E.BASES)) { const n = E.augmentSockets(base); assert.equal(n, checker.socketRoom(base), base.name); (rooms[n] = rooms[n] || []).push(base.name); }
  assert.deepEqual(rooms[0].filter(n => !/Ruby|Emerald|Sapphire|Diamond/.test(n)), ['Ring', 'Amulet', 'Belt', 'Quiver']);
  assert.deepEqual(rooms[2].filter(n => !/^Body Armour| Staff$/.test(n)), ['Bow', 'Staff', 'Two Hand Sword', 'Two Hand Mace', 'Two Hand Axe', 'Warstaff', 'Crossbow', 'Talisman', 'Grasping Mail']);
  const gloves = baseNamed(E, 'Gloves (STR)'), armour = baseNamed(E, 'Body Armour (STR)');
  for (const base of [gloves, armour]) {
    const C = free(E, base), {prefixes: P, suffixes: S} = apart(base, [], 4), low = m => E.sMod(m, m.tiers.length - 1), serle = socket(E, C, 'serles'), astrid = socket(E, C, 'astrids');
    assert.deepEqual([{...serle.ledger}, {...astrid.ledger}], [{'orb:artificer': 1, ['rune:' + SERLE]: 1}, {'orb:artificer': 1, ['rune:' + ASTRID]: 1}]);
    const says = (st, a) => { const same = bridge.compareAction(E, C, st, a); assert.equal(same.agree, true, `${base.name}: ${same.kind} ${same.engineReason || ''} ${same.rule || ''}`); return E.craftRefusal(C, st, a); }, after = (st, a) => E.craftResultState(st, E.craftOutcomes(C, st, a)[0]);
    const exalt = E.craftMenu(C).find(a => a.kind === 'exalt' && a.side === 'suffix' && !a.minLvl && !a.two), full = item('rare', S.slice(0, 3).map(low));
    // Three suffixes are the limit until the rune is in; any rarity takes it.
    assert.equal(says(full, exalt), 'empty_eligible_pool'); for (const st of [item('normal', []), item('magic', [low(P[0])]), full]) assert.equal(says(st, serle), null);
    const out = E.craftOutcomes(C, full, serle); assert.equal(out.length, 1); assert.deepEqual([out[0].p, out[0].removed, out[0].added, out[0].rarity, out[0].socketed], [1, null, null, 'rare', 'serles']);
    const four = after(full, serle); assert.deepEqual([...four.runes], ['serles']); assert.deepEqual(four.mods, full.mods); assert.equal(says(four, exalt), null); assert.equal(says(four, serle), 'rune_already_socketed');
    // A Magic item: one prefix and two suffixes. (The glossary's own example.)
    const magic = after(item('magic', [low(S[0])]), serle), augment = E.craftMenu(C).find(a => a.kind === 'augment' && !a.minLvl);
    assert.ok(E.craftOutcomes(C, magic, augment).some(o => o.added.type === 'suffix')); assert.ok(E.craftOutcomes(C, item('magic', [low(S[0])]), augment).every(o => o.added.type === 'prefix')); assert.equal(says(magic, augment), null);
    // The second rune needs a second socket, which gloves do not have.
    assert.equal(says(four, astrid), base === armour ? null : 'no_room_for_a_socket');
    // A fresh base has neither; another item like the starting one has what that one had; other steps leave it in.
    const restart = {rarity: 'normal', removed: null, added: null, reset: true}; assert.deepEqual([...E.craftResultState(four, restart).runes], []);
    assert.deepEqual([...E.craftResultState(four, {rarity: 'rare', removed: null, added: null, again: item('rare', [], ['astrids'])}).runes], ['astrids']);
    assert.deepEqual([...after(four, exalt).runes], ['serles']);
    for (const lock of ['corrupted', 'sanctified', 'mirrored']) assert.equal(says({...full, [lock]: true}, serle), 'item_cannot_be_modified');
  }
  // The crafted slot. And on an item with a Forgemark nothing but marks and the Reforge follows.
  const mace = baseNamed(E, 'One Hand Mace'), C = free(E, mace), essences = [...E.craftMenu(C)].filter(a => a.kind === 'essence_replace' && a.random && a.side === 'any' && !a.abyss), [e1] = essences, e2 = essences.find(a => a.output.type !== e1.output.type && !a.output.groups.some(g => e1.output.groups.includes(g))), {prefixes: [q], suffixes: [r]} = apart(mace, [e1.output, e2.output], 1);
  const st = item('rare', [E.sMod(e1.output, e1.output.ti, {crafted: true}), E.sMod(q, 0), E.sMod(r, 0)]); assert.equal(E.craftRefusal(C, st, e2), 'crafted_slot_occupied');
  const two = E.craftResultState(st, E.craftOutcomes(C, st, socket(E, C, 'astrids'))[0]); assert.equal(E.craftRefusal(C, two, e2), null); assert.equal(bridge.compareAction(E, C, two, e2).agree, true);
  const mark = E.craftMarkActions(C, st).find(a => a.grade === 'greater' && a.modId === q.id), marked = E.craftResultState(st, E.craftOutcomes(C, st, mark)[0]); assert.equal(E.craftRefusal(C, marked, socket(E, C, 'serles')), 'forgemarks_first'); assert.equal(bridge.compareAction(E, C, marked, socket(E, C, 'serles')).agree, true);
});

test('on random walks through crafts with rune steps the engine and the checker agree on every step', () => {
  const E = createEngine(), R = prng(3131 + SHIFT), bases = Object.values(E.BASES).filter(b => E.canSocketAugment(b)); let compared = 0, put = 0, wide = 0;
  // (One known difference: an essence without an omen when its own side is full, which the planner does not use.)
  for (let n = 0; n < 120; n++) {
    const base = pick(R, bases), C = free(E, base, {basePrice: 5, startPrice: 7}), start = randomStart(E, R, base, 82, {}); if (!start) continue;
    let st = item(start.rarity, start.mods.map(m => E.sMod(m, m.tierIdx)));
    for (let i = 0; i < 10; i++) {
      for (const a of E.craftMenu(C).filter(x => ['socket', 'exalt', 'augment', 'regal', 'chaos', 'alch', 'essence_replace', 'essence_upgrade', 'roll'].includes(x.kind) && (x.kind !== 'essence_replace' || x.random) && (R() < 0.35 || x.kind === 'socket'))) { const r = bridge.compareAction(E, C, st, a); assert.ok(r.agree || r.engineReason === 'essence_needs_room_on_its_side', `${base.name}: ${E.solverStepText(a)} on ${st.mods.map(m => m.name).join(' | ')} with ${st.runes.join(' ')}: ${r.kind} ${r.engineReason || ''} ${r.rule || ''}`); compared++; }
      const legal = [...E.legalCraftActions(C, st)].filter(a => a.kind !== 'mark' && (!['restart', 'rebuy'].includes(a.kind) || R() < 0.1)), keen = legal.filter(a => a.kind === 'socket' || a.kind === 'exalt' || /^essence/.test(a.kind)), a = pick(R, keen.length && R() < 0.6 ? keen : legal); if (!a) break;
      st = E.craftResultState(st, E.craftDraw(C, st, a, R)); if (a.kind === 'socket') put++; if (st.mods.filter(m => m.type === 'suffix').length === 4 || st.mods.filter(m => m.crafted).length === 2) wide++;
    }
  }
  assert.ok(compared > 4000 && put > 60 && wide > 40, `${compared} steps compared, ${put} runes socketed, ${wide} items past the usual limits`);
});

// ---------- 2. which crafts have the runes as steps ----------

const FIRE = '+#% to Fire Resistance', COLD = '+#% to Cold Resistance', STORM = '+#% to Lightning Resistance', CHAOS = '+#% to Chaos Resistance', LIFE = '+# to maximum Life';
const RUNES = {[SERLE]: 174, [ASTRID]: 450, [SOCKET]: 0.89};
function craft(name, wanted, opts = {}, prices = {}) {
  const E = createEngine(); setPrices(E, {...MARKETS.LIVE_LIKE, ...RUNES, ...prices}); const base = baseNamed(E, name), flat = ([n, tier]) => E.flatten(base.mods.find(m => m.name === n && !m.des), tier);
  return {E, base, C: Object.assign(E.planContext(base, [], [], wanted.map(flat), 82, 'normal', 'custom', {basePrice: 5, leftovers: true, ...opts}), {league: 'challenge'})};
}
const FOUR = [[FIRE, 7], [COLD, 7], [STORM, 7], [CHAOS, 5]];

test('the runes are steps where the craft asks for one or cannot do without it; every other craft is left as it was', () => {
  const steps = ({E, C}) => { const X = E.solverContext(C); return X === C ? 'as it was' : [...X.runeSteps].join(' + '); };
  assert.equal(steps(craft('Gloves (STR)', FOUR.slice(0, 3))), 'as it was'); assert.equal(steps(craft('Ring', FOUR.slice(0, 3), {runeSteps: true})), 'as it was', 'a ring has no Augment Socket');
  assert.equal(steps(craft('Gloves (STR)', FOUR)), 'serles', 'four suffixes'); assert.equal(steps(craft('Gloves (STR)', FOUR.slice(0, 3), {extraSuffix: true})), 'serles', 'asked for');
  assert.equal(steps(craft('Gloves (STR)', FOUR, {extraCrafted: true})), 'serles + astrids', 'one asked for, the other one needed');
  assert.equal(steps(craft('Gloves (STR)', FOUR, {atLeast: 3})), 'as it was', 'three of the four are enough'); assert.equal(steps(craft('Gloves (STR)', [...FOUR, ['+# to Strength', 7]], {atLeast: 4})), 'serles');
  assert.equal(steps(craft('Gloves (STR)', FOUR.slice(0, 3), {runeSteps: true})), 'serles + astrids'); assert.equal(steps(craft('Gloves (STR)', FOUR, {runeSteps: false})), 'as it was');
  // On a ring four suffixes are no goal. Without a price for the rune, or for the orb, the plan cannot socket it: the answer names it.
  const {E, C} = craft('Ring', FOUR); assert.deepEqual([E.solvePlan(C).ok, E.solvePlan(C).detail], [false, 'illegal_affix_state']);
  for (const missing of [SERLE, SOCKET]) { const x = craft('Gloves (STR)', FOUR, {}, {[missing]: undefined}), p = x.E.solvePlan(x.C); assert.deepEqual([p.ok, p.reason, p.detail, [...p.leftOut]], [false, 'impossible-goal', 'needs_a_rune_without_a_price', [missing]]); }
  // A rune that is asked for and has no price stays on every item from the start, as before, and the plan says so.
  const unpriced = craft('Gloves (STR)', FOUR, {extraSuffix: true}, {[SERLE]: undefined}), old = craft('Gloves (STR)', FOUR, {extraSuffix: true, runeSteps: false}), a = unpriced.E.solvePlan(unpriced.C, {maxMs: 60000}), b = old.E.solvePlan(old.C, {maxMs: 60000});
  assert.equal(a.ok, true, a.reason); near(a.expected, b.expected); for (const p of [a, b]) { assert.ok(p.caveats.some(c => /^The plan takes Serle's Triumph to be in every item from the start, a fresh base too, and leaves the cost out/.test(c))); assert.equal(p.runes, null); }
  // Both runes: body armour has room for two sockets, gloves have not.
  const essences = name => { const x = craft(name, []), pair = []; for (const m of x.base.mods.filter(y => y.essOnly && !y.groups.includes('EssenceAbyss') && (y.ess || []).some(e => e.kind === 'r' && !e.alt))) if (pair.length < 2 && !pair.some(y => y.groups.some(g => m.groups.includes(g)))) pair.push(m); return pair; };
  const both = name => { const x = craft(name, []), pair = essences(name), rest = apart(x.base, pair, 4).suffixes.slice(0, 4 - pair.filter(m => m.type === 'suffix').length); x.C = Object.assign(x.E.planContext(x.base, [], [], [...pair, ...rest].map(m => x.E.flatten(m, m.tiers.length - 1)), 82, 'normal', 'custom', {basePrice: 5, leftovers: true}), {league: 'challenge'}); return x; };
  assert.equal(steps(both('Body Armour (STR)')), 'serles + astrids'); const no = both('Gloves (STR)'); assert.equal(no.E.solvePlan(no.C).reason, 'impossible-goal');
});

// ---------- 3. the search ----------

test('the search\'s summary of the step, and of every step on items with a rune, agrees with the rule functions', () => {
  // Everything on these gloves is known to the search by name, so its chances are exact.
  const E = createEngine(); setPrices(E, {...MARKETS.CHEAP_OMENS, ...RUNES}); let steps = 0, withRune = 0, sockets = 0;
  for (const name of ['Gloves (STR)', 'Body Armour (STR)']) {
    const base = baseNamed(E, name), {prefixes: P, suffixes: S} = apart(base, [], 4), flat = m => E.flatten(m, m.tiers.length - 1), low = m => E.sMod(m, m.tiers.length - 1);
    const C = E.solverContext(Object.assign(E.planContext(base, [flat(P[0])], [flat(P[1]), flat(S[0]), flat(S[1])], [flat(S[2]), flat(S[3])], 82, 'rare', 'finish', {leftovers: true, runeSteps: true}), {league: 'challenge'})), G = E.solverGraph(C), M = G.M;
    for (let mask = 0; mask < 64; mask++) for (const runes of [[], ['serles'], ['astrids'], ['serles', 'astrids']]) {
      const st = item('rare', [P[0], P[1], S[0], S[1], S[2], S[3]].filter((m, i) => mask >> i & 1).map(low), runes); if (runes.length > E.augmentSockets(base) || E.simStateError(st, E.context.itemCap(C, st))) continue;
      const s = E.solverPosition(M, st); if (s === 'dead') continue; assert.equal(s.rn, (runes.includes('serles') ? 1 : 0) + (runes.includes('astrids') ? 2 : 0));
      for (const a of G.menu) if (!['restart', 'rebuy', 'roll', 'mark'].includes(a.kind) && !a.two && stepAgainstRules(assert, E, C, G, st, a)) { steps++; if (runes.length) withRune++; if (a.kind === 'socket') sockets++; }
    }
    // The average pool is worked out for as many others as a side can hold: four suffixes here.
    assert.equal(M.most, 4);
    // Omen of Greater Exaltation needs two open slots; the rune gives the second.
    const twice = [...G.menu].find(a => a.kind === 'exalt' && a.two && a.side === 'suffix' && !a.minLvl), pair = [S[0], S[1]].map(low); assert.equal(E.solverOutcomes(M, E.solverPosition(M, item('rare', pair)), twice), null); assert.ok(E.solverOutcomes(M, E.solverPosition(M, item('rare', pair, ['serles'])), twice));
    // (The graph makes that step from the plain orb's; it has to offer it on the same items as the rules do.)
    const twos = [...G.menu].map((a, m) => a.kind === 'exalt' && a.two ? m : -1).filter(m => m >= 0); let offered = 0;
    [...G.states].forEach((s, i) => { if (s === 'dead' || s.pend || G.done[i] || !s.rn) return; for (const m of twos) { const there = G.acts[i].some(x => x.m === m); assert.equal(there, !!E.solverOutcomes(M, s, G.menu[m]), `${E.solverStepText(G.menu[m])} on ${E.solverDescribe(M, s)}`); if (there) offered++; } });
    assert.ok(offered > 100, `${offered} double adds on items with a rune`);
    // An Orb of Alchemy keeps the rune: it is no modifier.
    const alch = [...G.menu].find(a => a.kind === 'alch'); assert.ok(E.solverOutcomes(M, E.solverPosition(M, item('normal', [], ['serles'])), alch).every(o => o[1].rn === 1));
  }
  assert.ok(steps > 1500 && withRune > 800 && sockets > 80, `${steps} steps compared, ${withRune} on an item with a rune, ${sockets} sockets`);
});

// Rare gloves with two suffixes to keep and two more wanted, at any tier. An Exalted Orb with its suffix omen, almost free
// here, adds one. The gloves can be bought again. Tools that are not named have no price and are left out.
const MIGHT = '+# to Strength', KEEP = [FIRE, COLD], WANT = [STORM, MIGHT], ORB = 'Exalted Orb with Omen of Dextral Exaltation';
function gloves(prices = {}, {want = WANT, again = 20, ...opts} = {}) {
  const E = createEngine(); setPrices(E, {...RUNES, 'Omen of Dextral Exaltation': 0.01, 'Orb of Annulment': 5000, 'Chaos Orb': 5000, 'Fracturing Orb': 5000, 'Greater Exalted Orb': 5000, 'Perfect Exalted Orb': 5000, ...prices}, {});
  const base = baseNamed(E, 'Gloves (STR)'), named = n => base.mods.find(m => m.name === n && !m.des), low = m => E.flatten(m, m.tiers.length - 1);
  const C = Object.assign(E.planContext(base, KEEP.map(named).map(low), [], want.map(n => low(named(n))), 82, 'rare', 'finish', {leftovers: true, startPrice: again, ...opts}), {league: 'challenge'});
  // What an Exalted Orb can add beside the modifiers named: the weight of every suffix whose group is free.
  const weight = on => { const taken = new Set(on.map(named).flatMap(m => m.groups)); return base.mods.filter(m => !m.des && !m.essOnly && !m.blood && !m.tree && m.type === 'suffix' && !m.groups.some(g => taken.has(g))).flatMap(m => m.tiers).filter(t => t.ilvl <= 82).reduce((n, t) => n + t.weight, 0); };
  const of = n => named(n).tiers.filter(t => t.ilvl <= 82).reduce((sum, t) => sum + t.weight, 0);
  return {E, C, base, weight, of, plan: more => E.solvePlan(C, more)};
}

test('when to socket: as late as the fourth suffix allows, because an item given up takes the rune with it; the cost worked out by hand', () => {
  const {E, C, weight, of, plan: solve} = gloves(), plan = solve(); assert.equal(plan.ok, true, plan.reason);
  // By hand. The first orb fills the third suffix slot: it hits one of the two wanted with a = (l + c) / W. Then the rune, and
  // a second orb for the other one, b or b' depending on which is missing. Any miss: the gloves are bought again.
  const l = of(STORM), c = of(MIGHT), W = weight(KEEP), hitL = l / W, hitC = c / W, thenC = c / weight([...KEEP, STORM]), thenL = l / weight([...KEEP, MIGHT]), rune = 174 + 0.89, again = 20, orb = 1.01;
  const done = hitL * thenC + hitC * thenL, V = (orb + (hitL + hitC) * (rune + orb) + (1 - done) * again) / done;
  near(plan.expected, V, 'V = orb + a x (rune + orb) + (1 - done) x (20 + V)');
  assert.deepEqual([...new Set([...plan.steps].filter(s => s.step).map(s => s.step))], [ORB, 'start over on another item like the starting one', `${SERLE} in a new socket (${SOCKET})`]);
  assert.deepEqual([plan.steps[0].step, plan.steps.find(s => s.kind === 'socket').position.on.length], [ORB, 3]); assert.deepEqual([...plan.runes], [SERLE]);
  // One rune for every pair of gloves that got that far, not one per finished item.
  near(plan.expectedCounts[SERLE], (hitL + hitC) / done); assert.ok(plan.expectedCounts[SERLE] > 3);
  // The rune first, and then the same plan: every one of the many misses of the first orb costs a rune as well.
  const at = plan.solution.start, first = E.solverFollow(plan.solution, (x, steps, id) => id === at ? steps.find(y => y.step.kind === 'socket') : steps.find(y => y.act === plan.solution.choice[id]) || steps.find(y => y.step.kind === 'exalt' && y.step.side === 'suffix' && !y.step.minLvl && !y.step.two) || steps[0]);
  assert.equal(first.ok, true, first.reason); assert.ok(first.expected > 1.5 * plan.expected, `${first.expected.toFixed(0)} ex with the rune first, ${plan.expected.toFixed(0)} ex with the rune third`);
  // The page's data, and the note: for good, the orb, a fresh base has none.
  const with4 = [...plan.steps].filter(s => s.position.runes); assert.ok(with4.length >= 2 && with4.every(s => s.position.runes[0] === SERLE && /Serle's Triumph in a socket/.test(s.item)));
  const note = [...plan.caveats].filter(x => /Augment Socket for good/.test(x)); assert.equal(note.length, 1); assert.match(note[0], /cannot be removed or replaced.*leave the orb out if your item has a free one.*A fresh base has neither.*can wear only one item with Serle's Triumph/); assert.ok(plan.steps.every(s => !s.unconfirmed));
  checkListedSteps(assert, plan, 'the gloves');
  const sim = E.solverSimulate(C, plan.solution, 1500, 5, GUARD); assert.equal(sim.completed, sim.trials, JSON.stringify(sim.reasons)); assert.ok(agrees(plan.expected, sim), `${plan.expected} and ${sim.mean}`); near(sim.counts['rune:' + SERLE] / sim.counts['orb:artificer'], 1);
  const policy = E.solverPolicy(C, plan.solution), rng = E.mulberry(4); for (let i = 0; i < 30; i++) { const t = E.simTrial(C, policy, rng, {}); assert.deepEqual([...t.terminalState.runes], ['serles']); assert.equal(t.terminalState.mods.filter(m => m.type === 'suffix').length, 4); }
});

test('similar gloves where the goal can do without the rune: it buys a second try when it is cheap, and is not used when it is not', () => {
  // One more suffix wanted, and room for one. On a miss the gloves are bought again, or a rune gives another slot.
  const want = [STORM], at = (price, opts) => gloves({[SERLE]: price}, {want, extraSuffix: true, ...opts}), {weight, of} = at(1), p = of(STORM) / weight(KEEP);
  const dear = at(174).plan(), cheap = at(1).plan(), plain = gloves({}, {want}).plan(), uses = x => x.tools.includes(SERLE);
  near(plain.expected, (1.01 + (1 - p) * 20) / p, 'without the rune: orb after orb, each on new gloves'); near(dear.expected, plain.expected); assert.ok(!uses(dear) && !uses(plain) && uses(cheap)); assert.ok(cheap.expected < plain.expected);
  assert.deepEqual([[...dear.runes], plain.runes], [[SERLE], null], 'considered where the craft asks for it, and only there'); assert.ok(!dear.caveats.some(x => /Augment Socket/.test(x)));
  // The first orb comes before the rune here too.
  assert.equal(cheap.steps[0].step, ORB); const x = at(1), sim = x.E.solverSimulate(x.C, cheap.solution, 4000, 6, GUARD); assert.ok(agrees(cheap.expected, sim), `${cheap.expected} and ${sim.mean}`);
  // A search that grows too large with a rune it could do without is made again without it, and says so.
  const y = at(1), size = E => E.solverGraph(y.C).positions, bare = gloves({}, {want}), small = bare.E.solverGraph(bare.C).positions; assert.ok(size(y.E) > small);
  const tight = y.E.solvePlan(y.C, {maxStates: small}); assert.equal(tight.ok, true, tight.reason); near(tight.expected, plain.expected); assert.deepEqual([tight.runes, tight.runesDropped], [null, true]); assert.ok(tight.caveats.some(c => /^Socketing a rune was not considered for this craft/.test(c))); assert.equal(cheap.runesDropped, undefined); assert.deepEqual([tight.converged, tight.provenCheapest, cheap.provenCheapest], [true, false, true]);
  const needed = gloves(); assert.equal(needed.E.solvePlan(needed.C, {maxStates: 20}).reason, 'search-limited', 'a rune the goal needs is not left out');
});

test('a desecrated modifier as the fourth suffix: the rune comes before the bone, and without a chance for the reveal the plan ends with the slot open', () => {
  const make = chance => { const E = createEngine(); setPrices(E, {...MARKETS.LIVE_LIKE, ...RUNES, 'Omen of Dextral Necromancy': 46, 'Preserved Rib': 8, 'Essence of the Abyss': undefined}); const base = baseNamed(E, 'Gloves (STR)'), des = base.mods.find(m => m.des && m.type === 'suffix'), {suffixes: S} = apart(base, [des], 3), low = m => E.flatten(m, m.tiers.length - 1);
    const C = Object.assign(E.planContext(base, S.map(low), [], [E.flatten(des, 0)], 82, 'rare', 'finish', {leftovers: true, startPrice: 30, desChance: chance}), {league: 'challenge'}); return {E, C, plan: E.solvePlan(C)}; };
  const {E, C, plan} = make(0.4); assert.equal(plan.ok, true, plan.reason); assert.deepEqual([...plan.steps].slice(0, 3).map(s => s.kind), ['socket', 'desecrate', 'reveal']); assert.ok(plan.expected < (174.89 + 8 + 46 + 0.6 * 30) / 0.4 - 1, 'the rune stays in after a miss, so the plan clears the miss instead of buying again');
  const sim = E.solverSimulate(C, plan.solution, 1500, 3, GUARD); assert.ok(agrees(plan.expected, sim), `${plan.expected} and ${sim.mean}`);
  const later = make(null); assert.equal(later.plan.ok, true, later.plan.reason); assert.equal(later.plan.conditional, true); near(later.plan.expected, 174.89); assert.deepEqual([...later.plan.steps].map(s => s.kind || 'done'), ['socket', 'done']);
});

test('an item that holds a rune already: it is not paid for again, and a fresh base has none', () => {
  // Four suffixes on the starting gloves say that the rune is in; and a caller can say so for an item that does not show it.
  const {E, C, base} = gloves(), named = n => base.mods.find(m => m.name === n && !m.des), low = n => E.flatten(named(n), named(n).tiers.length - 1), {prefixes: [q]} = apart(base, [...KEEP, ...WANT].map(named), 1);
  const has4 = Object.assign(E.planContext(base, [FIRE, COLD, STORM, CHAOS].map(low), [], [E.flatten(q, q.tiers.length - 1)], 82, 'rare', 'finish', {leftovers: true, basePrice: 5}), {league: 'challenge'}), X = E.solverContext(has4);
  assert.deepEqual([[...X.runeSteps], [...E.craftStart(X).runes]], [['serles'], ['serles']]); const plan = E.solvePlan(has4); assert.equal(plan.ok, true, plan.reason);
  assert.ok(['exalt', 'essence_replace'].includes(plan.steps[0].kind), plan.steps[0].step); assert.deepEqual([...plan.steps[0].position.runes], [SERLE]); assert.equal(E.solverPosition(plan.solution.M, item('normal', [], [])).rn, 0);
  // Such an item is one also when no other rune can be bought: the plan then works on it alone.
  const poor = createEngine(); setPrices(poor, {...MARKETS.LIVE_LIKE, [SOCKET]: 0.89, [SERLE]: undefined, [ASTRID]: 450}); const gem = baseNamed(poor, 'Gloves (STR)'), its = n => poor.flatten(gem.mods.find(m => m.name === n && !m.des), gem.mods.find(m => m.name === n && !m.des).tiers.length - 1);
  const only = Object.assign(poor.planContext(gem, [FIRE, COLD, STORM, CHAOS].map(its), [], [poor.flatten(gem.mods.find(m => m.id === q.id), q.tiers.length - 1)], 82, 'rare', 'finish', {leftovers: true, basePrice: 5}), {league: 'challenge'}), alone = poor.solvePlan(only);
  assert.equal(alone.reason === 'no-certain-plan' || alone.ok, true, `${alone.reason} ${alone.detail}`); const own = poor.solverContext(only); assert.deepEqual([[...(own.runeSteps || ['none'])], [...(poor.craftStart(own).runes || ['none'])]], [[], ['serles']], 'the other rune is of no use to it');
  // Through the Node API: with the rune named the first step is the orb for the fourth suffix; without it the rune comes first.
  const baseId = Object.keys(E.BASES).find(k => E.BASES[k] === base), {prefixes: P} = apart(base, [...KEEP, ...WANT].map(named), 3), prices = {...MARKETS.LIVE_LIKE, ...RUNES}, id = n => ({id: named(n).id, tier: named(n).tiers.length - 1});
  const ask = (runes, more = {}) => planItem(createEngine(), {baseId, targets: [id(CHAOS)], leftovers: true, start: {rarity: 'rare', keep: [...P.map(m => ({id: m.id, tier: m.tiers.length - 1})), ...[FIRE, COLD, STORM].map(id)], ...(runes ? {runes} : {})}, startPrice: 60, prices, solver: {trials: 300}, ...more});
  const withIt = ask([SERLE]), without = ask(null); for (const r of [withIt, without]) { assert.equal(r.solver.ok, true, r.solver.reason); assert.equal(r.solver.simulated.agrees, true, r.solver.simulated.note); }
  assert.ok(!withIt.solver.tools.includes(SERLE)); assert.equal(withIt.solver.steps[0].kind, 'exalt'); assert.equal(without.solver.steps[0].kind, 'socket'); assert.ok(without.solver.expectedExalted > withIt.solver.expectedExalted + 100);
  assert.throws(() => ask(['Desert Rune']), /names of augment runes/); assert.throws(() => ask(null, {runeSteps: 1}), /runeSteps must be a boolean/); const never = ask(null, {runeSteps: false}); assert.equal(never.ok, false); assert.equal(never.reason, 'invalid-item');
});

test('planItem takes an item with the limits that its own runes give: a fourth suffix, a second crafted modifier; one it cannot be is still refused', () => {
  const E = createEngine(), idOf = name => Object.keys(E.BASES).find(k => E.BASES[k].name === name), low = m => ({id: m.id, tier: m.tiers.length - 1}), prices = {...MARKETS.LIVE_LIKE, ...RUNES}, quick = {trials: 60, maxMs: 30000}, search = {screenMs: 40, finalMs: 40};
  const ask = (name, start, more = {}) => planItem(createEngine(), {baseId: idOf(name), itemLevel: 82, leftovers: true, startPrice: 500, prices, start: {rarity: 'rare', ...start}, solver: quick, search, ...more});
  const gloves = baseNamed(E, 'Gloves (STR)'), {prefixes: P, suffixes: S} = apart(gloves, [], 5), four = {keep: S.slice(0, 2).map(low), remove: S.slice(2, 4).map(low)}, wanted = [low(P[0])];
  // Four suffixes: named in start.runes, asked for, or only there to be seen, it is the same item and the same plan.
  const answers = [ask('Gloves (STR)', {...four, runes: [SERLE]}, {targets: wanted}), ask('Gloves (STR)', four, {targets: wanted}), ask('Gloves (STR)', four, {targets: wanted, serlesTriumph: true})]; for (const a of answers) { assert.equal(a.solver && a.solver.ok, true, a.message || a.reason); near(a.solver.expectedExalted, answers[0].solver.expectedExalted); assert.ok(!a.solver.tools.includes(SERLE), 'the rune is in it already'); }
  // The tested strategies take it with the same limits.
  assert.equal(answers[0].ok, answers[2].ok); assert.equal(answers[0].strategy && answers[0].strategy.label, answers[2].strategy && answers[2].strategy.label);
  // Two crafted modifiers, with Astrid's Creativity.
  const mace = baseNamed(E, 'One Hand Mace'), only = mace.mods.filter(m => m.essOnly && !m.groups.includes('EssenceAbyss')), one = only[0], two = only.find(m => m.type !== one.type && !m.groups.some(g => one.groups.includes(g))), crafted = {keep: [{...low(one), crafted: true}, {...low(two), crafted: true}], remove: []}, more = {targets: [low(apart(mace, [one, two], 1).prefixes[0])]};
  for (const start of [{...crafted, runes: [ASTRID]}, crafted]) { const a = ask('One Hand Mace', start, more); assert.equal(a.solver && a.solver.ok, true, a.message || a.reason); assert.ok(!a.solver.tools.includes(ASTRID)); }
  // What no rune allows: a fifth suffix; a fourth one on a ring, which has no socket; a third crafted modifier.
  assert.equal(ask('Gloves (STR)', {keep: S.slice(0, 5).map(low), remove: [], runes: [SERLE]}, {targets: wanted}).reason, 'invalid-item'); const ring = baseNamed(E, 'Ring'), {suffixes: T, prefixes: Q} = apart(ring, [], 4); assert.equal(ask('Ring', {keep: T.map(low), remove: []}, {targets: [low(Q[0])]}).reason, 'invalid-item');
});

test('a rune without a price fills a socket as well: an item with one socket gets one rune, whoever pays for it; with two sockets both, and the plan says that nobody has confirmed that', () => {
  // Gloves have one socket. The craft asks for both runes and one of them has no price.
  const two = name => { const x = craft(name, []), pair = []; for (const m of x.base.mods.filter(y => y.essOnly && !y.groups.includes('EssenceAbyss') && (y.ess || []).some(e => e.kind === 'r' && !e.alt))) if (pair.length < 2 && !pair.some(y => y.groups.some(g => m.groups.includes(g)))) pair.push(m); return pair; };
  const ask = (name, wanted, missing, opts = {}) => { const x = craft(name, [], {}, {[missing]: undefined}); x.C = Object.assign(x.E.planContext(x.base, [], [], wanted.map(m => x.E.flatten(m, m.tiers.length - 1)), 82, 'normal', 'custom', {basePrice: 5, leftovers: true, extraSuffix: true, extraCrafted: true, ...opts}), {league: 'challenge'}); return Object.assign(x, {plan: x.E.solvePlan(x.C, {maxMs: 60000})}); };
  const says = (plan, about) => [...plan.caveats].some(c => about.test(c)), holds = plan => { const S = plan.solution, fixed = E => 0; return S.choice.reduce((most, a, i) => a && S.states[i] !== 'dead' ? Math.max(most, (S.states[i].rn & 1) + (S.states[i].rn >> 1)) : most, fixed()); };
  const suffixes = apart(baseNamed(createEngine(), 'Gloves (STR)'), [], 4).suffixes, pair = two('Gloves (STR)');
  // Two crafted modifiers wanted: Astrid's Creativity does it and is paid for. Serle's Triumph, without a price, is left out, by name.
  const a = ask('Gloves (STR)', pair, SERLE); assert.equal(a.plan.ok, true, a.plan.reason); assert.deepEqual([...a.plan.solution.C.runesFixed], []); assert.ok(a.plan.tools.includes(ASTRID) && a.plan.leftOut.includes(SERLE)); assert.ok(says(a.plan, /^Serle's Triumph is left out of the plan: this item has a socket for one rune only, and it has no price\.$/)); assert.ok(!says(a.plan, /to be in every item from the start/)); assert.equal(holds(a.plan), 1);
  // Four suffixes wanted: only the one without a price does it. It is taken to be on every item, and then there is no room for the other.
  const b = ask('Gloves (STR)', suffixes, SERLE); assert.equal(b.plan.ok, true, b.plan.reason); assert.deepEqual([...b.plan.solution.C.runesFixed], ['serles']); assert.ok(!b.plan.tools.includes(ASTRID)); assert.ok(says(b.plan, /^The plan takes Serle's Triumph to be in every item from the start/) && says(b.plan, /^Astrid's Creativity is left out of the plan: this item has a socket for one rune only\.$/)); assert.ok(!says(b.plan, /in the same item: not confirmed/));
  // Both needed: that is no item, with a price for both, for one, and for neither.
  const rest = apart(a.base, pair, 4).suffixes.slice(0, 4 - pair.filter(m => m.type === 'suffix').length); for (const missing of [SERLE, ASTRID, 'nothing']) for (const opts of [{}, {runeSteps: true}, {extraSuffix: false, extraCrafted: false, runeSteps: true}]) assert.equal(ask('Gloves (STR)', [...pair, ...rest], missing, opts).plan.reason, 'impossible-goal', `${missing} ${JSON.stringify(opts)}`);
  // The rules: with one rune taken to be there no socket is left.
  const X = a.E.runeContext(Object.assign(a.E.planContext(a.base, [], [], [], 82, 'normal', 'custom', {extraSuffix: true, runeSteps: true}), {league: 'challenge'}), rune => rune === 'astrids'); assert.deepEqual([[...X.runeSteps], [...X.runesFixed]], [['astrids'], []]); const Y = {...X, runesFixed: ['serles']}; assert.equal(a.E.craftRefusal(Y, item('normal', []), socket(a.E, X, 'astrids')), 'no_room_for_a_socket');
  // Body armour has two sockets: both runes fit, one of them free. The step that puts the second one in is marked, and the plan says it.
  const armour = baseNamed(createEngine(), 'Body Armour (STR)'), duo = two('Body Armour (STR)'), more = apart(armour, duo, 4).suffixes.slice(0, 4 - duo.filter(m => m.type === 'suffix').length), c = ask('Body Armour (STR)', [...duo, ...more], SERLE); assert.equal(c.plan.ok, true, c.plan.reason);
  const steps = [...c.plan.steps].filter(s => s.kind === 'socket'); assert.ok(steps.length > 0 && steps.every(s => [...(s.unconfirmed || [])].includes('two_runes')), JSON.stringify(steps.map(s => s.unconfirmed))); assert.ok(says(c.plan, /^Serle's Triumph and Astrid's Creativity in the same item: not confirmed\.$/));
  // One rune only, on the same armour: nothing to mark.
  const d = ask('Body Armour (STR)', duo, 'nothing', {extraSuffix: false}); assert.ok(d.plan.ok && d.plan.tools.includes(ASTRID)); assert.ok([...d.plan.steps].every(s => ![...(s.unconfirmed || [])].includes('two_runes'))); assert.ok(!says(d.plan, /in the same item: not confirmed/));
});

test('an item that holds a rune takes an essence, the Essence of the Abyss and a bone with the slot the rune gives', () => {
  // The search: gloves with Serle's Triumph and three suffixes have room for a crafted one; without the rune one of them has to go.
  const E = createEngine(); setPrices(E, {...MARKETS.CHEAP_OMENS, ...RUNES}); const base = baseNamed(E, 'Gloves (STR)'), only = base.mods.find(m => m.essOnly && m.type === 'suffix' && !m.groups.includes('EssenceAbyss') && (m.ess || []).some(e => e.kind === 'r' && !e.alt)), {prefixes: P, suffixes: S} = apart(base, [only], 4), flat = m => E.flatten(m, m.tiers.length - 1), low = m => E.sMod(m, m.tiers.length - 1); setPrices(E, {...MARKETS.CHEAP_OMENS, ...RUNES, [only.ess.find(e => e.kind === 'r').n]: 5});
  const C = E.solverContext(Object.assign(E.planContext(base, [flat(S[0])], [flat(P[0]), flat(P[1]), flat(S[1])], [flat(S[2]), E.flatten(only, 0)], 82, 'rare', 'finish', {leftovers: true, runeSteps: true}), {league: 'challenge'})), G = E.solverGraph(C), swaps = [...G.menu].filter(a => a.kind === 'essence_replace' && a.targetId === only.id); assert.ok(swaps.length >= 1); let compared = 0, roomy = 0;
  for (let mask = 0; mask < 32; mask++) for (const runes of [[], ['serles']]) { const mods = [P[0], P[1], S[0], S[1], S[2]].filter((m, i) => mask >> i & 1).map(low), st = item('rare', mods, runes); if (E.simStateError(st, E.context.itemCap(C, st)) || E.solverPosition(G.M, st) === 'dead') continue; for (const a of swaps) if (stepAgainstRules(assert, E, C, G, st, a)) { compared++; if (runes.length && mods.filter(m => m.type === 'suffix').length === 3) roomy++; } }
  assert.ok(compared > 20 && roomy >= 2, `${compared} swaps compared, ${roomy} on three suffixes with the rune`);
  // The same for the Essence of the Abyss and the bone, in a craft that is after a desecrated suffix.
  const des = base.mods.filter(m => m.des && m.type === 'suffix' && !m.faction && ![P[0], P[1], S[0], S[1], S[2]].some(x => x.groups.some(g => m.groups.includes(g))))[0], D = E.solverContext(Object.assign(E.planContext(base, [flat(S[0])], [flat(P[0]), flat(P[1]), flat(S[1])], [flat(S[2]), E.flatten(des, 0)], 82, 'rare', 'finish', {leftovers: true, runeSteps: true, desChance: 0.3}), {league: 'challenge'})), H = E.solverGraph(D), ways = [...H.menu].filter(a => a.abyss || a.kind === 'desecrate'), open = {};
  for (let mask = 0; mask < 32; mask++) for (const runes of [[], ['serles']]) { const mods = [P[0], P[1], S[0], S[1], S[2]].filter((m, i) => mask >> i & 1).map(low), st = item('rare', mods, runes); if (E.simStateError(st, E.context.itemCap(D, st)) || E.solverPosition(H.M, st) === 'dead') continue; for (const a of ways) if (stepAgainstRules(assert, E, D, H, st, a) && runes.length && mods.filter(m => m.type === 'suffix').length === 3) { const k = a.abyss ? 'abyss ' + a.side : 'bone'; open[k] = (open[k] || 0) + 1; } }
  assert.ok(['abyss any', 'abyss prefix', 'abyss suffix', 'bone'].every(k => open[k] >= 2), JSON.stringify(open));
  // The rules: the Essence of the Abyss on such an item, where the fourth slot lets the Mark come as a suffix. The checker says the same.
  const Y = E.runeContext(Object.assign(E.planContext(base, [], [], [], 82, 'normal', 'custom', {runeSteps: true}), {league: 'challenge'}), () => true), abyss = E.craftMenu(Y).filter(a => a.kind === 'essence_replace' && a.abyss); assert.ok(abyss.length >= 3); const sides = (mods, runes, a) => { const st = item('rare', mods.map(low), runes), same = bridge.compareAction(E, Y, st, a); assert.ok(same.agree, `${E.solverStepText(a)}: ${same.kind} ${same.engineReason || ''} ${same.rule || ''}`); return E.craftRefusal(Y, st, a) || [...new Set(E.craftOutcomes(Y, st, a).map(o => o.added.type))].sort().join(' '); };
  const three = [...S.slice(0, 3), P[0]], left = abyss.find(a => a.side === 'prefix'); assert.equal(sides(three, ['serles'], left), 'prefix suffix'); assert.notEqual(sides(three, [], left), 'prefix suffix');
});

test('two wanted modifiers that both come crafted, one because its tier lies above the item\'s level: the plan sockets Astrid\'s Creativity by itself', () => {
  // Armour T5 on a shield of item level 30 has modifier level 46: no orb gives it there, an essence does, and that one is crafted.
  const E = createEngine(), shield = baseNamed(E, 'Shield (STR)'), armour = shield.mods.find(m => !m.des && !m.essOnly && !m.blood && !m.tree && (m.ess || []).some(e => e.kind === 'u' && !e.alt && m.tiers[e.ti].ilvl > 35)), up = armour.ess.find(e => e.kind === 'u' && !e.alt && armour.tiers[e.ti].ilvl > 35), only = shield.mods.find(m => m.essOnly && !m.groups.includes('EssenceAbyss') && !m.groups.some(g => armour.groups.includes(g)) && (m.ess || []).some(e => e.kind === 'r' && !e.alt));
  setPrices(E, {...MARKETS.LIVE_LIKE, ...RUNES, [up.n]: 6, [only.ess.find(e => e.kind === 'r').n]: 9}); const make = (level, tier, opts = {}) => Object.assign(E.planContext(shield, [], [], [E.flatten(armour, tier), E.flatten(only, 0)], level, 'normal', 'custom', {basePrice: 5, leftovers: true, ...opts}), {league: 'challenge'});
  const own = E.solvePlan(make(30, up.ti)), asked = E.solvePlan(make(30, up.ti, {runeSteps: true})); assert.equal(own.ok, true, own.reason); near(own.expected, asked.expected); assert.ok(own.tools.includes(ASTRID) && own.tools.includes(up.n)); assert.deepEqual([...own.runes], [ASTRID]);
  assert.equal(E.solvePlan(make(30, up.ti, {runeSteps: false})).reason, 'impossible-goal', 'without the rune the two are not on one item');
  // One that is on the item already is what it is, crafted only when it says so: next to it an essence still finds the crafted slot free.
  const ring = baseNamed(E, 'Ring'), life = ring.mods.find(m => m.name === '+# to maximum Life' && !m.des), alloy = ring.mods.find(m => m.essOnly && !m.groups.includes('EssenceAbyss') && m.ess[0].lvl <= 30), beside = more => E.craftGoalError(Object.assign(E.planContext(ring, [{...E.flatten(life, 2), ...more}], [], [E.flatten(alloy, 0)], 30, 'rare', 'finish', {leftovers: true}), {league: 'challenge'})); assert.ok(life.tiers[2].ilvl > 30);
  assert.equal(beside({}), null); assert.notEqual(beside({crafted: true}), null);
  // At item level 82 the same tier can be rolled, so it need not be crafted, and nothing is socketed.
  const high = E.solvePlan(make(82, up.ti)); assert.ok(high.ok && high.runes === null && !high.tools.includes(ASTRID));
});

test('both runes in one item: planned on body armour, and marked as not confirmed', () => {
  const E = createEngine(); setPrices(E, {...MARKETS.LIVE_LIKE, ...RUNES}); const base = baseNamed(E, 'Body Armour (STR)'), of = name => base.mods.find(m => (m.ess || []).some(e => e.n === name)), pair = ['Perfect Essence of the Body', 'Perfect Essence of Seeking'].map(of), {prefixes: P, suffixes: S} = apart(base, pair, 3), low = m => E.flatten(m, m.tiers.length - 1);
  // Three suffixes on the armour and both essences wanted: the suffix one needs a fourth slot, the second one a second crafted slot.
  const C = Object.assign(E.planContext(base, S.slice(0, 3).map(low), [low(P[0])], pair.map(m => E.flatten(m, 0)), 82, 'rare', 'finish', {leftovers: true, startPrice: 30}), {league: 'challenge'}), plan = E.solvePlan(C); assert.equal(plan.ok, true, plan.reason);
  assert.deepEqual([...plan.runes].sort(), [ASTRID, SERLE]); assert.ok([ASTRID, SERLE].every(n => plan.tools.includes(n))); assert.ok(plan.caveats.some(c => c === "Serle's Triumph and Astrid's Creativity in the same item: not confirmed."));
  const second = [...plan.steps].filter(s => s.kind === 'socket' && s.position.runes); assert.ok(second.length >= 1); for (const s of plan.steps) if (s.kind === 'socket') assert.deepEqual([...(s.unconfirmed || [])], s.position.runes ? ['two_runes'] : []);
  const sim = E.solverSimulate(C, plan.solution, 1500, 3, GUARD); assert.equal(sim.completed, sim.trials, JSON.stringify(sim.reasons)); assert.ok(agrees(plan.expected, sim), `${plan.expected} and ${sim.mean}`);
});

test('on random crafts with the runes as steps, the solver\'s number agrees with the plan played out; some plans socket one', t => {
  const R = prng(2727 + SHIFT), tally = {plans: 0, used: 0, four: 0, drawn: 0, reasons: {}};
  while ((tally.plans < 14 || tally.used < 7 || tally.four < 3) && tally.drawn < 400) {
    tally.drawn++;
    const E = createEngine(), base = pick(R, Object.values(E.BASES).filter(b => E.canSocketAugment(b) && E.weightsKnown(b))), need = R() < 0.5;
    setPrices(E, {...MARKETS[pick(R, ['BUILTIN_LIKE', 'LIVE_LIKE', 'CHEAP_OMENS'])], [SERLE]: pick(R, [1, 20, 174]), [ASTRID]: pick(R, [1, 40, 450]), [SOCKET]: 0.9});
    // Four suffixes at their lowest tiers, some of them on the item already; or a smaller goal that may do without the runes.
    const {prefixes: P, suffixes: S} = apart(base, [], 4), low = m => E.flatten(m, m.tiers.length - 1); if (S.length < 4) continue;
    const onIt = need ? pick(R, [2, 3]) : pick(R, [1, 2]), keep = [...P.slice(0, pick(R, [1, 3])), ...S.slice(0, onIt)].map(low), targets = (need ? S.slice(onIt) : S.slice(onIt, onIt + pick(R, [1, 2])).slice(0, 3 - onIt)).map(low); if (!targets.length) continue;
    const opts = {leftovers: R() < 0.8, startPrice: pick(R, [15, 60]), ...(need ? {} : {runeSteps: true})}, C = Object.assign(E.planContext(base, keep, [], targets, 82, 'rare', 'finish', opts), {league: 'challenge'});
    const plan = E.solvePlan(C, {maxStates: 9000, maxMs: 20000}), what = `${base.name}, kept ${keep.length}, ${targets.map(x => x.name).join(' + ')}, ${JSON.stringify(opts)}`;
    if (!plan.ok) { tally.reasons[plan.reason] = (tally.reasons[plan.reason] || 0) + 1; continue; }
    const sim = E.solverSimulate(C, plan.solution, plan.expected > 3000 ? 250 : 600, 800 + tally.drawn, {maxActions: 400000, ...GUARD});
    assert.equal(sim.completed, sim.trials, `${what}: ${JSON.stringify(sim.reasons)}`); assert.ok(agreesWithPlan(E, plan, sim).ok, `${what}: solver ${plan.expected.toFixed(1)}, played out ${sim.mean.toFixed(1)} ± ${sim.standardError.toFixed(1)}`);
    checkListedSteps(assert, plan, what); const uses = plan.tools.includes(SERLE) || plan.tools.includes(ASTRID); assert.equal(plan.caveats.some(c => /Augment Socket for good/.test(c)), uses, what); if (need) assert.ok(plan.tools.includes(SERLE), what);
    tally.plans++; if (uses) tally.used++; if (need) tally.four++;
  }
  t.diagnostic(`${tally.drawn} crafts drawn, ${tally.plans} plans checked, ${tally.used} socket a rune, ${tally.four} need one; without a plan: ${JSON.stringify(tally.reasons)}`);
  assert.ok(tally.plans >= 14 && tally.used >= 7 && tally.four >= 3, JSON.stringify(tally));
});
