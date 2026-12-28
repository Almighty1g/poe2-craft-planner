'use strict';
// Essence of the Abyss puts "Bears the Mark of the Abyssal Lord" on a Rare item, and "desecrating an item with the Mark of
// the Abyssal Lord modifier always removes that modifier, replacing it with an Unrevealed Desecrated modifier of a higher
// tier" (the game's glossary).
//
// 1. The rule functions, with the independent checker beside them.
// 2. The search: its summary of the steps against the rule functions; a craft worked out by hand, where another step comes
//    first; the same ring where the essence is not used; rings that bear the Mark already; random crafts.
//
// Reported by players, in no text of the game: the desecrated modifier comes on the Mark's side, and with no slot left on one
// side the Mark ends on the other.
const test = require('node:test');
const assert = require('node:assert/strict');
const {createEngine, planItem} = require('../engine.cjs');
const checker = require('./checker/rules.cjs');
const bridge = require('./checker/bridge.cjs');
const order = require('./checker/order.cjs');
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
const rare = (mods, flags = {}) => ({rarity: 'rare', mods, corrupted: false, sanctified: false, mirrored: false, ...flags});
const ABYSS = 'Essence of the Abyss', BONE = 'Preserved Collarbone', DEX = 'Omen of Dextral Crystallisation', NECRO = 'Omen of Dextral Necromancy';
const markOf = (base, side) => base.mods.find(m => m.type === side && !m.des && m.groups.includes('EssenceAbyss'));
const essence = (E, C, side) => E.craftMenu(C).find(a => a.abyss && a.side === side);
const onMark = (E, C, grade = 'Preserved', lord = null) => E.craftMenu(C).find(a => a.kind === 'desecrate' && a.side === 'mark' && a.grade === grade && a.lord === lord);
const after = (E, C, st, a, n = 0) => E.craftResultState(st, E.craftOutcomes(C, st, a)[n]);
// n prefixes and n suffixes of a base that share no group with each other or with the modifiers given, at their lowest tier.
function apart(E, base, avoid, n) {
  const taken = new Set(avoid.flatMap(m => m.groups)), some = side => base.mods.filter(m => !m.des && !m.essOnly && !m.blood && !m.tree && m.type === side).filter(m => {
    if (m.groups.some(g => taken.has(g))) return false; m.groups.forEach(g => taken.add(g)); return true; }).slice(0, n);
  return {prefixes: some('prefix'), suffixes: some('suffix')};
}
// A desecrated modifier of a base on that side, without a lord unless one is asked for, whose groups no ordinary modifier has.
const desOf = (base, side, lord = null) => base.mods.find(m => m.des && m.type === side && (m.faction || null) === lord && !base.mods.some(x => !x.des && x.groups.some(g => m.groups.includes(g))));

// ---------- 1. the rule functions, and the checker beside them ----------

test('the essence takes one modifier at random and puts the Mark on either side, by the client\'s own weights, or on the omen\'s side when the other one is full', () => {
  const E = createEngine(), ring = baseNamed(E, 'Ring'), C = Object.assign(E.planContext(ring, [], [], [], 82, 'normal', 'custom', {}), {league: 'challenge'});
  const {prefixes: P, suffixes: S} = apart(E, ring, [], 3), low = m => E.sMod(m, m.tiers.length - 1), [p1, p2, p3, s1, s2, s3] = [...P, ...S].map(low);
  assert.deepEqual([...E.CLIENT_FACTS.weightedEssences[ABYSS]].map(o => ({...o})), [{side: 'prefix', families: 'EssenceAbyss', weight: 50}, {side: 'suffix', families: 'EssenceAbyss', weight: 50}]);
  assert.deepEqual(['prefix', 'suffix', 'any'].map(x => ({...essence(E, C, x).ledger})), [{['ess:' + ABYSS]: 1, 'omen:sin_cryst': 1}, {['ess:' + ABYSS]: 1, 'omen:dex_cryst': 1}, {['ess:' + ABYSS]: 1}]);
  const results = (st, side) => { const a = essence(E, C, side), same = bridge.compareAction(E, C, st, a); assert.equal(same.agree, true, `${side}: ${same.kind} ${same.engineReason || ''} ${same.rule || ''}`);
    const why = E.craftRefusal(C, st, a); if (why) return why; const out = {}; for (const o of E.craftOutcomes(C, st, a)) { assert.ok(o.added.crafted && !o.added.fractured); const k = `${[p1, p2, p3, s1, s2, s3].findIndex(m => m.id === o.removed.id)} ${o.added.type}`; out[k] = (out[k] || 0) + o.p; } return out; };
  // Room on both sides: any of the three goes, the Mark takes either side.
  const each = p => ({'0 prefix': p, '0 suffix': p, '1 prefix': p, '1 suffix': p, '3 prefix': p, '3 suffix': p}), got = results(rare([p1, p2, s1]), 'any');
  assert.deepEqual(Object.keys(got).sort(), Object.keys(each(0)).sort()); assert.ok(Object.values(got).every(p => Math.abs(p - 1 / 6) < 1e-12));
  assert.deepEqual(results(rare([p1, p2, s1]), 'suffix'), {'3 prefix': 0.5, '3 suffix': 0.5}, 'the omen names what goes, not where the Mark comes');
  // The prefix side full: with the omen for suffixes the Mark can only be a suffix; without an omen it is not planned.
  assert.deepEqual(results(rare([p1, p2, p3, s1]), 'suffix'), {'3 suffix': 1}); assert.equal(results(rare([p1, p2, p3, s1]), 'any'), 'essence_needs_room_on_its_side');
  const full = results(rare([p1, p2, p3, s1, s2, s3]), 'suffix'); assert.deepEqual(Object.keys(full).sort(), ['3 suffix', '4 suffix', '5 suffix']);
  // The omen for the full side: a prefix goes, so both sides have room.
  const freed = results(rare([p1, p2, p3, s1]), 'prefix'); assert.equal(Object.keys(freed).length, 6);
  // A fractured modifier stays. Refused: nothing to remove, another rarity, a crafted modifier or the Mark on the item, a
  // desecrated one (no bone could turn the Mark there).
  const locked = E.sMod(P[0], P[0].tiers.length - 1, {fractured: true}); assert.deepEqual(results(rare([locked, s1]), 'any'), {'3 prefix': 0.5, '3 suffix': 0.5});
  assert.equal(results(rare([locked]), 'any'), 'no_removable_modifier'); assert.equal(results(rare([p1]), 'suffix'), 'no_removable_modifier');
  assert.equal(results({...rare([p1]), rarity: 'magic'}, 'any'), 'wrong_essence_rarity');
  assert.equal(results(rare([E.sMod(P[0], 0, {crafted: true}), s1]), 'any'), 'crafted_slot_occupied');
  assert.equal(results(rare([p1, E.sMod(ring.mods.find(m => m.des && m.type === 'suffix'), 0)]), 'any'), 'abyssal_mark_on_desecrated_item');
  const armour = baseNamed(E, 'Body Armour (STR)'), two = Object.assign(E.planContext(armour, [], [], [], 82, 'normal', 'custom', {extraCrafted: true}), {league: 'challenge'}), {prefixes: [q]} = apart(E, armour, [], 1), marked = rare([E.sMod(markOf(armour, 'suffix'), 0, {crafted: true}), low(q)]);
  assert.equal(E.craftRefusal(two, marked, essence(E, two, 'any')), 'illegal_essence_output', 'one Mark, also with a second crafted slot'); assert.equal(bridge.compareAction(E, two, marked, essence(E, two, 'any')).agree, true);
  // Every base that takes essences and is no jewel has both Marks; a jewel has none. (Two bases have no essence in the data.)
  for (const base of Object.values(E.BASES)) { const D = Object.assign(E.planContext(base, [], [], [], 82, 'normal', 'custom', {}), {league: 'challenge'}), marks = ['prefix', 'suffix'].filter(x => markOf(base, x)).length;
    const none = base.jewel || !base.mods.some(m => (m.ess || []).length); assert.equal(marks, none ? 0 : 2, base.name); assert.equal(E.craftMenu(D).filter(a => a.abyss).length, none ? 0 : 3, base.name); }
});

test('a bone on an item with the Mark takes the Mark\'s place, on its side, full item or not; without the Mark it needs its omen as before', () => {
  const E = createEngine(), ring = baseNamed(E, 'Ring'), wanted = desOf(ring, 'suffix', 'Kurgal') || ring.mods.find(m => m.des && m.type === 'suffix' && m.faction === 'Kurgal');
  const C = Object.assign(E.planContext(ring, [], [], [E.flatten(wanted, 0)], 82, 'normal', 'custom', {desChance: 0.3}), {league: 'challenge'});
  const {prefixes: P, suffixes: S} = apart(E, ring, [wanted], 3), low = m => E.sMod(m, m.tiers.length - 1), mark = side => E.sMod(markOf(ring, side), 0, {crafted: true});
  const same = (st, a) => { const r = bridge.compareAction(E, C, st, a); assert.equal(r.agree, true, `${E.solverStepText(a)}: ${r.kind} ${r.engineReason || ''} ${r.rule || ''}`); return E.craftRefusal(C, st, a); };
  assert.deepEqual({...onMark(E, C).ledger}, {['bone:' + BONE]: 1}); assert.deepEqual({...onMark(E, C, 'Preserved', 'Kurgal').ledger}, {['bone:' + BONE]: 1, 'omen:om_blackblood': 1});
  assert.equal(onMark(E, C, 'Gnawed', 'Kurgal'), undefined, 'a lich omen does not go with a Gnawed bone');
  for (const side of ['prefix', 'suffix']) for (const lord of [null, 'Kurgal']) {
    // A full item: three prefixes and three suffixes, the Mark one of them.
    const st = rare([...(side === 'prefix' ? P.slice(0, 2) : P).map(low), ...(side === 'suffix' ? S.slice(0, 2) : S).map(low), mark(side)]), a = onMark(E, C, 'Preserved', lord);
    assert.equal(same(st, a), null); const out = E.craftOutcomes(C, st, a); assert.equal(out.length, 1);
    assert.deepEqual([out[0].p, out[0].removed.id, out[0].added.unrevealed, out[0].added.type, out[0].added.lord], [1, markOf(ring, side).id, true, side, lord]);
    const now = E.craftResultState(st, out[0]); assert.equal(now.mods.length, 6); assert.equal(E.simStateError(now, C.cap), null);
    // The Necromancy omens do not go with it, and the item takes no second bone.
    for (const x of E.craftMenu(C).filter(y => y.kind === 'desecrate' && y.side !== 'mark')) assert.equal(same(st, x), x.grade === 'Gnawed' ? 'item_level_above_bone' : 'abyssal_mark_takes_the_bone');
    for (const x of E.craftMenu(C).filter(y => y.kind === 'desecrate')) assert.ok(same(now, x), 'one desecrated modifier per item');
  }
  assert.equal(same(rare([low(P[0])]), onMark(E, C)), 'no_abyssal_mark');
  assert.equal(same(rare([low(P[0]), E.sMod(markOf(ring, 'suffix'), 0, {crafted: true, fractured: true})]), onMark(E, C)), 'abyssal_mark_fractured');
  // The checker names what rests on players' word or on nobody's.
  const it = bridge.itemOf(E, C, rare([low(P[0]), mark('suffix')])), said = tools => checker.use(it, tools).assumed;
  assert.deepEqual(said([BONE]), ['the desecrated modifier comes on the side of the Mark it replaces']);
  assert.deepEqual(said([BONE, 'Omen of the Blackblooded']), ['the desecrated modifier comes on the side of the Mark it replaces', 'a lich omen works on the bone that replaces the Mark']);
  assert.equal(checker.use(it, [BONE, 'Omen of Sinistral Necromancy']).rule, 'omen-points-away'); assert.equal(checker.use(it, [BONE, NECRO]).rule, 'necromancy-on-lords-mark');
  // The order of the two steps, by the checker's table: the essence first changes what the bone does; the bone first keeps the essence off.
  const plain = bridge.itemOf(E, C, rare([...P.map(low), low(S[0])])), step = (tools, removed, added) => ({tools, removed, added, fractured: null});
  const s0 = {id: S[0].id, tier: S[0].tiers.length - 1}, m0 = {id: markOf(ring, 'suffix').id, tier: 0};
  const turned = order.swapped(plain, [step([ABYSS, DEX], s0, m0), step([BONE], m0, {unrevealed: true})], 0, {}); assert.equal(turned.kind, 'illegal'); assert.equal(turned.rule, 'desecration-side');
  const first = step([ABYSS, DEX], s0, m0), then = step([BONE], m0, {unrevealed: true}), why = order.explains(order.labels(plain, first), order.labels(order.replay(plain, [first], {}).item, then), 'illegal').map(e => e.id);
  assert.ok(why.includes('DE8'), why.join(', '));
});

test('an Ancient bone on the Mark keeps its minimum modifier level: what it leaves cannot turn into a modifier of a lower one', () => {
  const E = createEngine(), ring = Object.values(E.BASES).find(b => b.name === 'Ring'), C = Object.assign(E.planContext(ring, [], [], [], 82, 'normal', 'custom', {}), {league: 'challenge'}), mark = ring.mods.find(m => m.groups.includes('EssenceAbyss') && m.type === 'suffix'), st = {rarity: 'rare', mods: [E.sMod(mark, 0, {crafted: true})], corrupted: false, sanctified: false, mirrored: false}, bones = E.craftMenu(C).filter(a => a.kind === 'desecrate' && a.side === 'mark' && !a.lord); let seen = 0;
  for (const a of bones) { if (E.craftRefusal(C, st, a)) continue; const least = E.CLIENT_FACTS.bones[a.bone].minModLevel; for (const o of E.craftOutcomes(C, st, a)) { seen++; assert.equal(o.added.unrevealed, true); assert.equal(o.added.minLvl || 0, least, a.bone); assert.equal(o.added.type, 'suffix'); } }
  assert.ok(seen >= 2 && bones.some(a => /^Ancient/.test(a.bone)), `${seen} bones`);
});

test('on random walks that go through the Mark the engine and the checker agree on every step', () => {
  const E = createEngine(), R = prng(4141 + SHIFT), bases = Object.values(E.BASES).filter(b => !b.jewel && b.mods.some(m => m.des)); let compared = 0, marked = 0, turned = 0;
  for (let n = 0; n < 150; n++) {
    const base = pick(R, bases), ilvl = pick(R, [50, 64, 82]), des = pick(R, base.mods.filter(m => m.des)), start = randomStart(E, R, base, ilvl, {}); if (!start) continue;
    const C = Object.assign(E.planContext(base, [], [], [E.flatten(des, 0)], ilvl, 'normal', 'custom', {desChance: 0.4, extraCrafted: R() < 0.2}), {league: 'challenge'});
    let st = {...rare(start.mods.map(m => E.sMod(m, m.tierIdx))), rarity: 'rare'};
    for (let i = 0; i < 8; i++) {
      for (const a of E.craftMenu(C).filter(x => x.abyss || x.kind === 'desecrate' || x.kind === 'annul' || x.kind === 'reveal' || x.kind === 'fracture')) { const r = bridge.compareAction(E, C, st, a); assert.equal(r.agree, true, `${base.name}: ${E.solverStepText(a)} on ${st.mods.map(m => m.name).join(' | ')}: ${r.kind} ${r.engineReason || ''} ${r.rule || ''}`); compared++; }
      const legal = [...E.legalCraftActions(C, st)].filter(a => a.kind !== 'mark'), keen = legal.filter(a => a.abyss || a.side === 'mark' || a.kind === 'reveal'), a = pick(R, keen.length && R() < 0.6 ? keen : legal); if (!a) break;
      st = E.craftResultState(st, E.craftDraw(C, st, a, R)); if (a.abyss) marked++; if (a.side === 'mark') turned++;
    }
  }
  assert.ok(compared > 5000 && marked > 100 && turned > 60, `${compared} steps compared, ${marked} Marks put on, ${turned} replaced by a bone`);
});

// ---------- 2. the search ----------

// A Rare ring with two prefixes to keep (or as many as asked for) and suffixes that may stay or go; it is after a desecrated
// suffix. Prices as typed; the ring can be bought again for 50, which is the best answer to a reveal that misses.
const PRICES = {[ABYSS]: 11.56, [DEX]: 69.25, 'Omen of Sinistral Crystallisation': 46.37, [BONE]: 77.13, [NECRO]: 46.43, 'Omen of Sinistral Necromancy': 121.51, 'Omen of Light': 4221, 'Omen of Abyssal Echoes': 711.6, 'Gnawed Collarbone': undefined, 'Ancient Collarbone': undefined, 'Fracturing Orb': 5000};
function ringCraft(prices = {}, {prefixes = 2, suffixes = 3, keep = 2, chance = 0.3, lord = null, ...opts} = {}) {
  const E = createEngine(); setPrices(E, {...MARKETS.LIVE_LIKE, ...PRICES, ...prices});
  const ring = baseNamed(E, 'Ring'), des = desOf(ring, 'suffix', lord), {prefixes: P, suffixes: S} = apart(E, ring, [des], 4), flat = (m, more) => Object.assign(E.flatten(m, m.tiers.length - 1), more || {});
  const has = [...P.slice(0, prefixes).map((m, i) => flat(m, {must: i < keep})), ...S.slice(0, suffixes).map(m => flat(m, {must: false}))];
  const C = Object.assign(E.planContext(ring, has, [], [Object.assign(E.flatten(des, 0), {must: true})], 82, 'rare', 'finish', {leftovers: true, atLeast: keep + 1, desChance: chance, startPrice: 50, ...opts}), {league: 'challenge'});
  return {E, C, ring, des, P, S, plan: more => E.solvePlan(C, more)};
}

test('the search\'s summary of the essence, of the bone on the Mark and of every step around them agrees with the rule functions', () => {
  // Everything on these rings is known to the search by name, so its chances are exact.
  const E = createEngine(); setPrices(E, {...MARKETS.CHEAP_OMENS, ...PRICES}); const ring = baseNamed(E, 'Ring'), des = desOf(ring, 'suffix'), {prefixes: P, suffixes: S} = apart(E, ring, [des], 3), flat = m => E.flatten(m, m.tiers.length - 1);
  const C = Object.assign(E.planContext(ring, [flat(P[0])], [flat(P[1]), flat(P[2]), flat(S[0]), flat(S[1])], [E.flatten(des, 0), flat(S[2])], 82, 'rare', 'finish', {leftovers: true, desChance: 0.3}), {league: 'challenge'});
  const G = E.solverGraph(C), M = G.M, low = m => E.sMod(m, m.tiers.length - 1), mark = side => E.sMod(markOf(ring, side), 0, {crafted: true}), all = [...P, ...S].map(low); let steps = 0, withMark = 0, essences = 0;
  assert.equal(G.abyss, true); assert.equal([...G.menu].filter(a => a.abyss).length, 3);
  for (let mask = 0; mask < 64; mask++) for (const extra of [null, 'prefix', 'suffix']) {
    const st = rare([...all.filter((m, i) => mask >> i & 1), ...(extra ? [mark(extra)] : [])]); if (E.simStateError(st, C.cap)) continue;
    const s = E.solverPosition(M, st); if (s === 'dead') continue; assert.equal(s.am, extra || ''); assert.deepEqual(['prefix', 'suffix'].map(x => E.context.solverCount(M, s, x)), ['prefix', 'suffix'].map(x => st.mods.filter(m => m.type === x).length));
    for (const a of G.menu) if (!['restart', 'rebuy', 'roll'].includes(a.kind) && !a.two && stepAgainstRules(assert, E, C, G, st, a)) { steps++; if (extra) withMark++; if (a.abyss) essences++; }
  }
  assert.ok(steps > 800 && withMark > 300 && essences > 60, `${steps} steps compared, ${withMark} of them on a ring with the Mark, ${essences} uses of the essence`);
  // The Mark is a crafted modifier: it keeps another essence off the item, unless Astrid's Creativity allows two; then an
  // essence can also take the Mark itself.
  for (const extraCrafted of [false, true]) {
    const mace = baseNamed(E, 'One Hand Mace'), extra = ordinary(mace, 'Gain #% of Damage as Extra Physical Damage'), d = mace.mods.find(m => m.des && m.type === 'suffix'), {prefixes: [q], suffixes: [r]} = apart(E, mace, [extra, d], 1);
    const D = Object.assign(E.planContext(mace, [], [flat(q), flat(r)], [E.flatten(extra, 0), E.flatten(d, 0)], 82, 'rare', 'finish', {leftovers: true, desChance: 0.3, extraCrafted, runeSteps: false}), {league: 'challenge'}), H = E.solverGraph(D); let beside = 0;
    for (const side of ['prefix', 'suffix']) for (let mask = 0; mask < 8; mask++) {
      const st = rare([...[low(q), low(r), E.sMod(extra, 0, {crafted: true})].filter((m, i) => mask >> i & 1), E.sMod(markOf(mace, side), 0, {crafted: true})]); if (E.simStateError(st, D.cap)) continue;
      for (const a of H.menu) if (!['restart', 'rebuy', 'roll'].includes(a.kind) && !a.two && stepAgainstRules(assert, E, D, H, st, a) && a.kind === 'essence_replace') beside++;
    }
    assert.ok(extraCrafted ? beside >= 10 : beside === 0, `${beside} uses of an essence next to the Mark`);
  }
  // The Mark is never part of a finished item; it takes the crafted slot; and a bone on the wrong side gives a desecrated modifier that has to go.
  const kept = E.solverPosition(M, rare([low(P[0]), low(S[2]), mark('prefix')])); assert.equal(E.solverDone(M, kept), false);
  const wrong = E.solverOutcomes(M, kept, onMark(E, C)); assert.equal(wrong.length, 1); assert.deepEqual([wrong[0][1].am, wrong[0][1].u, wrong[0][1].jd.prefix], ['', 0, 1]);
});

test('the order: an Exalted Orb fills the prefix side first, because the Mark can then only be a suffix; the cost worked out by hand', () => {
  // Two prefixes to keep, one prefix slot open, the suffix side full of modifiers nobody needs; a desecrated suffix wanted.
  const {E, C, plan: solve} = ringCraft(), plan = solve(); assert.equal(plan.ok, true, plan.reason);
  assert.deepEqual([...new Set([...plan.steps].filter(s => s.step).map(s => s.step))], ['Exalted Orb', `${ABYSS} with ${DEX}`, `${BONE} on the Mark of the Abyssal Lord`, 'reveal at the Well of Souls', 'start over on another item like the starting one']);
  // By hand: orb, essence with omen, bone; three times in ten the reveal has it, else the ring is bought again.
  const tries = 1 + 11.56 + 69.25 + 77.13; near(plan.expected, (tries + 0.7 * 50) / 0.3, 'V = tries + 0.7 x (50 + V)');
  assert.ok(Math.abs(plan.expected - 646.4667) < 1e-4); near(plan.expectedCounts[ABYSS], 1 / 0.3);
  // The essence at once: with a prefix slot open the Mark is a prefix half the time, and the bone then gives the wrong side.
  const at = plan.solution.start, atOnce = E.solverFollow(plan.solution, (item, steps, id) => id === at ? steps.find(x => x.step.abyss && x.step.side === 'suffix') : steps.find(x => x.act === plan.solution.choice[id]));
  assert.equal(atOnce.ok, true, atOnce.reason); assert.ok(atOnce.expected > 1.3 * plan.expected, `${atOnce.expected.toFixed(1)} ex with the essence at once`);
  // The two steps that rest on players' reports are marked, no other; the note says what is the game's word and what is not.
  for (const s of [...plan.steps].filter(x => x.step)) assert.deepEqual([...(s.unconfirmed || [])], /Abyss/.test(s.step) ? ['abyss_mark'] : [], s.step);
  const notes = [...plan.caveats].filter(c => /^Essence of the Abyss puts the Mark/.test(c)); assert.equal(notes.length, 1); assert.match(notes[0], /the weights in the game's own table.*always replaces the Mark \(the game's glossary\).*Not confirmed in game: that the desecrated modifier comes on the Mark's side/);
  assert.doesNotMatch(notes[0], /lich omen/); assert.ok(!plan.caveats.some(c => /with a Necromancy omen every time/.test(c)), 'the plan uses no such omen'); assert.ok(plan.caveats.some(c => /^A Perfect Essence, a Corrupted Essence or an Alloy removes one/.test(c)));
  // The page's data: where the Mark is.
  for (const s of plan.steps) { assert.equal(s.position.abyssalMark, s.kind === 'desecrate' ? 'suffix' : undefined); assert.equal(/the Mark of the Abyssal Lord \(a suffix\)/.test(s.item), s.kind === 'desecrate'); }
  assert.equal(plan.abyss, true); checkListedSteps(assert, plan, 'the ring');
  const sim = E.solverSimulate(C, plan.solution, 4000, 5, GUARD); assert.equal(sim.completed, sim.trials, JSON.stringify(sim.reasons)); assert.ok(agrees(plan.expected, sim), `${plan.expected} and ${sim.mean}`);
  // With the prefix side full from the start the essence is the first step, and the orb is not needed.
  const full = ringCraft({}, {prefixes: 3}).plan(); near(full.expected, (tries - 1 + 0.7 * 50) / 0.3); assert.equal(full.steps[0].step, `${ABYSS} with ${DEX}`);
});

test('a similar ring where the essence is not used: a suffix slot open, so the bone goes in with its Necromancy omen; and when prices turn that round', () => {
  const uses = p => p.tools.includes(ABYSS), open = ringCraft({}, {suffixes: 2}).plan(), dear = ringCraft({[NECRO]: 900}, {suffixes: 2}).plan(), full = ringCraft().plan();
  assert.ok(!uses(open) && uses(dear) && uses(full)); near(open.expected, (77.13 + 46.43 + 0.7 * 50) / 0.3); assert.equal(open.steps[0].step, `${BONE} with ${NECRO}`); assert.ok(open.steps.every(s => !s.unconfirmed)); assert.ok(!open.caveats.some(c => /Mark of the Abyssal Lord/.test(c)));
  // On the full ring, when the essence costs too much; and without a price, when it is left out and named.
  const costly = ringCraft({[ABYSS]: 9000}).plan(), none = ringCraft({[ABYSS]: undefined}).plan(); assert.ok(!uses(costly) && !uses(none)); near(costly.expected, none.expected); assert.ok(costly.expected > full.expected); assert.ok(none.leftOut.includes(ABYSS) && !costly.leftOut.includes(ABYSS)); assert.equal(none.abyss, null);
  // A craft without a desecrated modifier, or without a chance for the reveal, has no use for it and does not name it.
  const E = createEngine(); setPrices(E, {...MARKETS.LIVE_LIKE, ...PRICES}); const ring = baseNamed(E, 'Ring'), life = E.flatten(ordinary(ring, '+# to maximum Life'), 2), des = E.flatten(desOf(ring, 'suffix'), 0), of = (t, o) => E.solverGraph(Object.assign(E.planContext(ring, [], [], t, 82, 'normal', 'custom', {basePrice: 5, ...o}), {league: 'challenge'}));
  for (const G of [of([life], {}), of([life, des], {})]) { assert.ok(![...G.menu].some(a => a.abyss)); assert.equal(G.abyss, null); assert.ok(!G.leftOut.includes(ABYSS)); }
  // A lord's modifier: the bone on the Mark with the lich omen, which nobody has confirmed; the note says so.
  const lord = ringCraft({}, {lord: 'Kurgal'}).plan(); assert.ok(uses(lord) && lord.tools.includes('Omen of the Blackblooded')); assert.ok(lord.caveats.some(c => /that a lich omen works on that bone \(one player reports that it did not\)/.test(c)));
});

test('a search that grows too large with the essence is made again without it, and says so', () => {
  const {E, C} = ringCraft(), size = o => E.solverGraph(C, o).positions, more = size({}), less = size({abyss: false}); assert.ok(more > less, `${more} items with the essence, ${less} without`);
  const tight = E.solvePlan(C, {maxStates: more - 1}), without = E.solvePlan(C, {abyss: false}); assert.equal(tight.ok, true, tight.reason); near(tight.expected, without.expected); assert.deepEqual([tight.abyss, tight.tools.includes(ABYSS)], [false, false]);
  // Such a plan is not said to be the cheapest there is, although its search came to its end; nor is one that leaves the essence out on request.
  // (Nor is the plan with everything: a bone without a Necromancy omen costs less than with one, and the plan never counts on what that does. It says so.)
  const whole = E.solvePlan(C); assert.deepEqual([whole, tight, without].map(p => [p.converged, p.provenCheapest]), [[true, false], [true, false], [true, false]]); assert.equal(whole.boneOpen, true); assert.ok(whole.least > 0 && whole.least < whole.expected);
  assert.ok(tight.caveats.some(c => /^Essence of the Abyss was not considered for this craft: with it it has more items to work out/.test(c))); assert.ok(!tight.leftOut.includes(ABYSS), 'it has a price');
  assert.deepEqual([E.solvePlan(C, {maxStates: less - 1}).reason, E.solvePlan(C, {maxStates: more - 1, abyss: true}).reason], ['search-limited', 'search-limited']);
});

test('a ring that bears the Mark already: the bone goes on it at once; the Mark cannot be kept next to a desecrated modifier', () => {
  const E = createEngine(); setPrices(E, {...MARKETS.LIVE_LIKE, ...PRICES}); const ring = baseNamed(E, 'Ring'), des = desOf(ring, 'suffix'), {prefixes: P} = apart(E, ring, [des], 3), flat = (m, x) => Object.assign(E.flatten(m, m.tiers.length - 1), x || {}), mark = side => flat(markOf(ring, side), {crafted: true});
  const of = (keep, junk, targets, opts) => Object.assign(E.planContext(ring, keep, junk, targets, 82, 'rare', 'finish', {leftovers: true, desChance: 0.3, startPrice: 50, ...opts}), {league: 'challenge'});
  assert.equal(E.finishInputError([flat(P[0])], [mark('suffix')], [E.flatten(des, 0)], 'rare', 82, {}), null);
  const plan = E.solvePlan(of([flat(P[0])], [mark('suffix')], [E.flatten(des, 0)])); near(plan.expected, (77.13 + 0.7 * 50) / 0.3); assert.equal(plan.steps[0].step, `${BONE} on the Mark of the Abyssal Lord`);
  // Without a wanted desecrated modifier the Mark is a crafted modifier that has to go.
  const plain = E.solvePlan(of([flat(P[0])], [mark('suffix')], [], {desChance: null, startPrice: null})); assert.equal(plain.ok, true); assert.ok(plain.expected > 0); assert.ok([...plain.solution.states].some(s => s !== 'dead' && s.am === 'suffix'));
  // Wanted, or kept, next to a desecrated modifier: the bone would take it.
  const both = E.solvePlan(of([flat(P[0]), mark('suffix')], [], [E.flatten(des, 0)])); assert.deepEqual([both.ok, both.reason, both.detail], [false, 'impossible-goal', 'abyssal_mark_next_to_a_desecrated_modifier']);
  // Through the Node API, from a fresh base.
  const life = ordinary(ring, '+# to maximum Life'), r = planItem(E, {baseId: Object.keys(E.BASES).find(k => E.BASES[k] === ring), targets: [{id: life.id, tier: 2}, {id: des.id, tier: 0}], leftovers: true, desChance: 0.3, basePrice: 5, prices: {[NECRO]: 900}, solver: {trials: 300}});
  assert.equal(r.solver.ok, true, r.solver.reason); assert.ok(r.solver.tools.includes(ABYSS)); assert.equal(r.solver.simulated.agrees, true, r.solver.simulated.note);
});

test('on random crafts that are after a desecrated modifier, the solver\'s number agrees with the plan played out; some plans use the essence', t => {
  const R = prng(9191 + SHIFT), tally = {plans: 0, used: 0, bought: 0, drawn: 0, reasons: {}};
  while ((tally.plans < 14 || tally.used < 6 || tally.bought < 4) && tally.drawn < 400) {
    tally.drawn++;
    const E = createEngine(), base = pick(R, Object.values(E.BASES).filter(b => !b.jewel && E.weightsKnown(b) && b.mods.some(m => m.des))), des = pick(R, base.mods.filter(m => m.des)), bone = E.context.desOmenFor(base, null).sk;
    setPrices(E, {...MARKETS[pick(R, ['BUILTIN_LIKE', 'LIVE_LIKE', 'CHEAP_OMENS'])], [ABYSS]: pick(R, [1, 12, 80]), 'Omen of Sinistral Necromancy': pick(R, [2, 150]), [NECRO]: pick(R, [2, 150])});
    const start = R() < 0.7 ? randomStart(E, R, base, 82, {}) : null, usable = !!start && start.rarity === 'rare' && !start.mods.some(m => m.crafted || m.fractured || m.groups.some(g => des.groups.includes(g)));
    const targets = [E.flatten(des, 0)], others = base.mods.filter(m => !m.des && !m.essOnly && !m.blood && !m.tree && !m.groups.some(g => des.groups.includes(g)) && !(usable && start.mods.some(x => x.id === m.id || x.groups.some(g => m.groups.includes(g))))), more = pick(R, others); if (R() < 0.5) targets.push(E.flatten(more, Math.floor(R() * more.tiers.length)));
    const keep = usable ? start.mods.slice(0, pick(R, [1, 2])) : [], junk = usable ? start.mods.slice(keep.length) : [], opts = {desChance: pick(R, [0.2, 0.5]), leftovers: R() < 0.7, basePrice: usable ? pick(R, [null, 5]) : 5, startPrice: usable ? pick(R, [null, 30]) : null};
    const C = Object.assign(usable ? E.planContext(base, keep, junk, targets, 82, 'rare', 'finish', opts) : E.planContext(base, [], [], targets, 82, 'normal', 'custom', opts), {league: 'challenge'}); if (E.craftGoalError(C) || !bone) continue;
    const plan = E.solvePlan(C, {maxStates: 8000, maxMs: 20000}), what = `${base.name}, ${targets.map(x => x.name).join(' + ')}, ${usable ? 'from a Rare item, kept ' + keep.map(x => x.name).join(' + ') + ', to remove ' + junk.map(x => x.name).join(' + ') : 'from a fresh one'}, ${JSON.stringify(opts)}`;
    if (!plan.ok) { tally.reasons[plan.reason] = (tally.reasons[plan.reason] || 0) + 1; continue; }
    const sim = E.solverSimulate(C, plan.solution, plan.expected > 3000 ? 250 : 600, 300 + tally.drawn, {maxActions: 400000, ...GUARD});
    assert.equal(sim.completed, sim.trials, `${what}: ${JSON.stringify(sim.reasons)}`);
    assert.ok(agreesWithPlan(E, plan, sim).ok, `${what}: solver ${plan.expected.toFixed(1)}, played out ${sim.mean.toFixed(1)} ± ${sim.standardError.toFixed(1)}`);
    checkListedSteps(assert, plan, what);
    const uses = plan.tools.includes(ABYSS); assert.equal(plan.caveats.some(c => /^Essence of the Abyss puts the Mark/.test(c)), uses, what);
    tally.plans++; if (uses) tally.used++; if (usable) tally.bought++;
  }
  t.diagnostic(`${tally.drawn} crafts drawn, ${tally.plans} plans checked, ${tally.used} use the essence, ${tally.bought} start from a Rare item; without a plan: ${JSON.stringify(tally.reasons)}`);
  assert.ok(tally.plans >= 14 && tally.used >= 6 && tally.bought >= 4, JSON.stringify(tally));
});
