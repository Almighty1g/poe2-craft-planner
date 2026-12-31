'use strict';
// Upgrading Forgemarks: "a type of Forgemark that do not roll a new modifier when Reforging the item, but instead
// upgrades the tier of the Forgemarked modifiers by 1 level. They are only available in Acts 1 and 2, and cannot be used
// on items higher than item level 35."
//
// 1. The rule functions, with the independent checker beside them: every modifier and tier of every base.
// 2. The search: its summary of the steps against the rule functions; a craft worked out by hand, where the mark comes
//    first; the same ring where the mark is not used; a tier that nothing else gives; random crafts.
//
// Reported by players, in no text of the game: the better tier can be one that the item's level would not let roll.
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
const ordinary = (base, name) => base.mods.find(m => m.name === name && !m.des);
const context = (E, base, itemLvl = 30, opts = {}) => Object.assign(E.planContext(base, [], [], [], itemLvl, 'normal', 'custom', opts), {league: 'challenge'});
const rare = (mods, flags = {}) => ({rarity: 'rare', mods, corrupted: false, sanctified: false, mirrored: false, ...flags});
const OIL = 'Sanguar Oil', LIFE = '+# to maximum Life', FIRE = '+#% to Fire Resistance', COLD = '+#% to Cold Resistance', MANA = '+# to maximum Mana';
const upgradeOf = (E, C, m) => Object.assign({}, E.craftMenu(C).find(a => a.kind === 'mark' && a.grade === 'upgrading'), {modId: m.id});
const reforgeOf = (E, C) => E.craftMenu(C).find(a => a.kind === 'reforge');
const after = (E, C, st, a) => E.craftResultState(st, E.craftOutcomes(C, st, a)[0]);
const shown = st => st.mods.map(m => `${m.mark ? m.mark + ' mark' : m.id + ' T' + (m.ti + 1)}${m.fractured ? ' fractured' : ''}`).sort();

// ---------- 1. the rule functions, and the checker beside them ----------

test('an Upgrading Forgemark keeps the modifier; the Reforge gives it one tier better and fractured, for certain: every modifier and tier of every base', () => {
  const E = createEngine(); let tried = 0, top = 0, above = 0;
  for (const base of Object.values(E.BASES)) {
    const C = context(E, base, 35), tools = Object.keys(E.craftMenu(C).find(a => a.grade === 'upgrading') || {ledger: {}}).length;
    if (base.jewel) { assert.ok(!E.craftMenu(C).some(a => a.grade === 'upgrading'), 'no text names one for a jewel'); continue; }
    assert.ok(tools, base.name);
    for (const m of base.mods.filter(x => !x.des && !x.essOnly && !x.blood && !x.tree)) m.tiers.forEach((t, i) => {
      if (t.ilvl > 35) return;
      const st = rare([E.sMod(m, i)]), a = upgradeOf(E, C, m), same = bridge.compareAction(E, C, st, a); assert.equal(same.agree, true, `${base.name}, ${m.name} T${i + 1}: ${same.kind}`);
      if (i === 0) { assert.equal(E.craftRefusal(C, st, a), 'mark_at_highest_tier'); top++; return; }
      const marked = after(E, C, st, a), [mark] = marked.mods;
      assert.deepEqual([mark.mark, mark.type, [...mark.groups], mark.fractured, {...mark.keeps}], ['upgrading', m.type, [...m.groups], false, {id: m.id, ti: i}]);
      assert.equal(E.simStateError(marked, C.cap), null);
      const R = reforgeOf(E, C), turn = bridge.compareAction(E, C, marked, R); assert.equal(turn.agree, true, `${base.name}, ${m.name} T${i + 1}, Reforge: ${turn.kind}`);
      const out = E.craftOutcomes(C, marked, R); assert.equal(out.length, 1); assert.equal(out[0].p, 1);
      const now = E.craftResultState(marked, out[0]); assert.deepEqual(shown(now), [`${m.id} T${i} fractured`]); assert.equal(E.simStateError(now, C.cap), null);
      tried++; if (m.tiers[i - 1].ilvl > 35) above++;
    });
  }
  assert.ok(tried > 3000 && top > 30 && above > 500, `${tried} upgrades, ${above} of them past the item's level, ${top} refused at the highest tier`);
});

test('which currency goes on which item, up to which item level, and on which modifiers', () => {
  const E = createEngine(), tool = name => E.craftMenu(context(E, baseNamed(E, name))).find(a => a.grade === 'upgrading').tool;
  assert.deepEqual(['Ring', 'Amulet', 'Belt', 'Body Armour (STR)', 'Shield (STR)', 'One Hand Mace', 'Quiver', 'Wand'].map(tool), [OIL, OIL, ...Array(3).fill('Sanguar Thread'), ...Array(3).fill('Sanguar Resin')]);
  const ring = baseNamed(E, 'Ring'), C = context(E, ring), life = E.sMod(ordinary(ring, LIFE), 4), mana = E.sMod(ordinary(ring, MANA), 8), fire = E.sMod(ordinary(ring, FIRE), 6), a = upgradeOf(E, C, life);
  const says = (st, level = 30) => { const D = context(E, ring, level), same = bridge.compareAction(E, D, st, a); assert.equal(same.agree, true, same.kind); return E.craftRefusal(D, st, a); };
  assert.equal(says(rare([life])), null); assert.equal(says(rare([life]), 35), null); assert.equal(says(rare([life]), 36), 'item_level_above_mark');
  assert.equal(says({...rare([life]), rarity: 'magic'}), 'mark_needs_rare_item');
  assert.equal(says(rare([life, E.sMod(ordinary(ring, FIRE), 6, {fractured: true})])), 'item_has_fractured_modifier');
  assert.equal(says(rare([life], {corrupted: true})), 'item_cannot_be_modified');
  // On crafted and desecrated modifiers a wiki says it works; no player tried it: the planner holds back, and the checker does not settle it.
  assert.equal(says(rare([E.sMod(ordinary(ring, LIFE), 4, {crafted: true}), mana])), 'mark_not_planned_on_this_modifier');
  // While the mark is on the item its modifier's group stays taken; the checker counts it the same way.
  const marked = after(E, C, rare([life, mana]), a), more = E.craftMarkActions(C, marked).filter(x => x.grade === 'upgrading');
  assert.deepEqual([...more].map(x => String(E.craftRefusal(C, marked, x))).sort(), ['already_marked', 'null']);
  // Several marks go in one Reforge, the Upgrading ones first; the item then takes no further mark.
  const plain = E.craftMenu(C).find(x => x.kind === 'mark' && x.grade === 'plain');
  let st = rare([life, mana, fire]);
  for (const [x, m] of [[plain, fire], [a, life], [a, mana]]) { const step = Object.assign({}, x, {modId: m.id}); assert.equal(bridge.compareAction(E, C, st, step).agree, true); st = after(E, C, st, step); }
  assert.deepEqual(shown(st), ['plain mark fractured', 'upgrading mark', 'upgrading mark']);
  const turned = [];
  for (let i = 0; i < 3; i++) {
    const R = reforgeOf(E, C), out = E.craftOutcomes(C, st, R); assert.equal(bridge.compareAction(E, C, st, R).agree, true);
    turned.push(`${out[0].removed.mark} ${out[0].removed.type}`); assert.equal(out.length === 1, i < 2, 'an upgrade is certain, a plain mark rolls');
    if (i === 2) assert.ok(out.every(o => o.added.type === 'suffix'), 'on its own side, beside the two that were lifted');
    st = E.craftResultState(st, out[0]);
  }
  assert.deepEqual(turned, ['upgrading prefix', 'upgrading prefix', 'plain suffix']); assert.ok(st.mods.every(m => m.fractured) && E.craftMarkActions(C, st).every(x => E.craftRefusal(C, st, x)));
  // The checker names what rests on players' word, and only there: the fifth tier (level 24) is within level 30, the fourth (33) is not.
  const asked = tier => { const it = {base: ring, itemLevel: 30, rarity: 'rare', mods: [{mark: 'upgrading', side: 'prefix', keeps: {id: life.id, tier}, crafted: false, fractured: false}], corrupted: false, sanctified: false, mirrored: false, plusSuffix: 0, plusCrafted: 0, pending: 0, owed: null};
    return checker.use(it, [checker.REFORGE], {chosen: null}).assumed; };
  assert.deepEqual([asked(5), asked(4)], [[], ['an Upgrading Forgemark can lift a modifier to a tier above the item\'s level']]);
});

// ---------- 2. the search ----------

// A Rare ring of level 30 with Life of the fifth tier (level 24: the best that can roll on it) and a Mana to remove, any
// Cold Resistance to add, nothing else on the finished ring. want: the tier of Life that is asked for.
function ringCraft(want, prices = {}, {level = 30, ...opts} = {}) {
  const E = createEngine(); setPrices(E, {...MARKETS.LIVE_LIKE, 'Chaos Orb': 1, [OIL]: 5, ...prices});
  const ring = baseNamed(E, 'Ring'), flat = (name, tier) => E.flatten(ordinary(ring, name), tier), has = flat(LIFE, 4);
  const C = Object.assign(E.planContext(ring, want === 4 ? [has] : [], [...(want === 4 ? [] : [has]), flat(MANA, 8)], [...(want === 4 ? [] : [flat(LIFE, want)]), flat(COLD, 7)], level, 'rare', 'finish', {leftovers: false, startPrice: 20, ...opts}), {league: 'challenge'});
  return {E, C, ring};
}

test('the search\'s summary of the marks and of the Reforge agrees with the rule functions, step by step', () => {
  for (const want of [3, 4]) {
    const {E, C, ring} = ringCraft(want, {'Vermilion Gold': 3}), G = E.solverGraph(C), M = G.M, marks = [...G.menu].filter(a => a.kind === 'mark'), reforge = [...G.menu].find(a => a.kind === 'reforge');
    const lifts = marks.filter(a => a.grade === 'upgrading').map(a => E.solverStepText(a)).sort(), cold = '+6–10% to Cold Resistance', life = want === 3 ? '+60–79 to maximum Life' : '+40–59 to maximum Life';
    // Cold Resistance of any tier: there is no tier below it to lift from.
    assert.deepEqual(lifts, [`${OIL} on ${cold}`, `${OIL} on the tier just below ${life}`, ...(want === 4 ? [`${OIL} on ${life}`] : [])].sort(), 'the fourth tier of Life cannot roll here, so there is none that is good enough');
    const at = (name, tier, extra) => E.sMod(ordinary(ring, name), tier, extra), S = [at(LIFE, 3), at(LIFE, 4), at(LIFE, 5), at(LIFE, 6)], others = [at(MANA, 8), at(COLD, 5), at(COLD, 7), at(FIRE, 6)]; let steps = 0, turned = 0;
    // Every ring with one Life of each tier and up to three others: every mark, then every second mark, then the Reforge to the end.
    for (const first of S.slice(want === 3 ? 1 : 1)) for (let mask = 0; mask < 16; mask++) {
      const st = rare([first, ...others.filter((m, i) => mask >> i & 1)]); if (E.simStateError(st, C.cap)) continue;
      const walk = (cur, depth) => { for (const a of marks) { if (!stepAgainstRules(assert, E, C, G, cur, a)) continue; steps++;
        let next = after(E, C, cur, Object.assign({}, a, {modId: E.context.solverMarkTarget(M, cur, a.cls).id})); if (depth === 0) walk(next, 1);
        while (next.mods.some(m => m.mark === 'upgrading')) { assert.equal(stepAgainstRules(assert, E, C, G, next, reforge), true); turned++; next = after(E, C, next, reforge); } } };
      walk(st, 0);
    }
    assert.ok(steps > 40 && turned > 60, `${steps} marks and ${turned} Reforge steps compared`);
    // Two marks on a side hold two slots there. And every other step of the search on rings whose modifiers it knows by
    // name (its chances are then exact): the tier just below the wanted one is drawn as a kind of its own, once.
    const two = after(E, C, after(E, C, rare([at(LIFE, 4), at(COLD, 5), at(MANA, 8)]), upgradeOf(E, C, at(LIFE, 4))), upgradeOf(E, C, at(COLD, 5))), pos = E.solverPosition(M, two);
    assert.deepEqual(['prefix', 'suffix'].map(x => E.context.solverCount(M, pos, x)), [2, 1]);
    let rolled = 0, below = 0;
    for (const st of [{rarity: 'normal', mods: []}, {rarity: 'magic', mods: []}, {rarity: 'magic', mods: [at(COLD, 5)]}, rare([]), rare([at(MANA, 8)]), rare([at(COLD, 7)]), rare([at(LIFE, 5), at(COLD, 5)]), rare([at(LIFE, 4), at(MANA, 8)])])
      for (const a of G.menu) if (!['mark', 'reforge', 'restart', 'rebuy', 'roll'].includes(a.kind) && !a.two && stepAgainstRules(assert, E, C, G, st, a)) { rolled++; if (E.solverOutcomes(M, E.solverPosition(M, st), a).some(o => /one too low/.test(o[2]))) below++; }
    assert.ok(rolled > 40 && below > 10, `${rolled} other steps compared, ${below} of them can give the tier just below`);
    // A mark that can only end one tier short is no step, and an item that has one is one the search gives up.
    const low = after(E, C, rare([at(LIFE, 6)]), upgradeOf(E, C, at(LIFE, 6))); assert.equal(E.solverPosition(M, low), 'dead');
  }
});

test('the mark first: it lifts Life past the ring\'s level and locks it, and every Chaos Orb after that can only take the other modifier; the cost worked out by hand', () => {
  for (const want of [3, 4]) {
    const {E, C, ring} = ringCraft(want), plan = E.solvePlan(C); assert.equal(plan.ok, true, plan.reason);
    // By hand. After the Reforge the ring has a fractured Life and one other modifier. A Chaos Orb takes that one (it is the
    // only one it can take) and adds one from everything that rolls beside Life: always the same pool, whatever it took.
    const pool = ring.mods.filter(m => !m.des && !m.essOnly && !m.blood && !m.tree && m.name !== LIFE), weight = list => list.flatMap(m => m.tiers).filter(t => t.ilvl <= 30).reduce((n, t) => n + t.weight, 0), hit = weight([ordinary(ring, COLD)]);
    // (69,000 since patch 1.0.1; it was 67,500 before the four kinds of damage and Cast Speed came to weigh more and Life Regeneration less.)
    assert.deepEqual([weight(pool), hit], [69000, 3000]); near(plan.expected, 5 + 1 * 69000 / 3000, 'the oil, and 23 Chaos Orbs');
    assert.deepEqual([...plan.tools].sort(), ['Chaos Orb', OIL]); near(plan.expectedCounts['Chaos Orb'], 23); near(plan.expectedCounts[OIL], 1);
    assert.deepEqual([...plan.steps].slice(0, 3).map(s => s.kind), ['mark', 'reforge', 'chaos']);
    assert.equal(plan.steps[0].step, want === 3 ? `${OIL} on the tier just below +60–79 to maximum Life` : `${OIL} on +40–59 to maximum Life`);
    // The Chaos Orb first, and the plan's own steps from there on: it can take Life, and a ring without it is bought again.
    const at = plan.solution.start, atOnce = E.solverFollow(plan.solution, (item, steps, id) => id === at ? steps.find(x => x.step.kind === 'chaos' && x.step.removal === 'any' && !x.step.minLvl) : steps.find(x => x.act === plan.solution.choice[id]));
    assert.equal(atOnce.ok, true, atOnce.reason); assert.ok(atOnce.expected > plan.expected + 5, `${atOnce.expected.toFixed(1)} ex with a Chaos Orb first, ${plan.expected} ex with the mark first`);
    // What is not the game's own text is marked on both steps and said in the notes: the fourth tier needs level 33, and a
    // Life of the fifth tier becomes one of the fourth. The page's data: Life is neither on nor missing while it is marked.
    assert.deepEqual([...plan.steps].slice(0, 3).map(s => [...(s.unconfirmed || [])]), [['upgrade_level'], ['upgrade_level'], []]);
    const note = [...plan.caveats].filter(c => /Forgemark/.test(c) && !/go on a modifier you want as well/.test(c)); assert.equal(note.length, 1); assert.match(note[0], /only from Acts 1 and 2 and works up to item level 35.*Not confirmed in game: that the better tier can be above the item's level/);
    assert.match(note[0], want === 3 ? /relies on it to reach \+60–79 to maximum Life \(modifier level 33\)\./ : /relies on it where it marks \+40–59 to maximum Life to lock a modifier that is already good enough\./);
    const wanted = want === 3 ? '+60–79 to maximum Life' : '+40–59 to maximum Life', marked = plan.steps[1].position; assert.ok(marked.blocked.includes(wanted) && !marked.on.includes(wanted) && !marked.missing.includes(wanted)); assert.deepEqual([...marked.marks.upgrading], [wanted]);
    assert.match(plan.steps[1].item, /maximum Life under an Upgrading Forgemark/); assert.equal(plan.steps[2].position.marks, undefined); assert.ok(plan.steps[2].position.fractured.includes(wanted));
    checkListedSteps(assert, plan, 'the ring');
    const sim = E.solverSimulate(C, plan.solution, 4000, 5, GUARD); assert.equal(sim.completed, sim.trials, JSON.stringify(sim.reasons)); assert.ok(agrees(plan.expected, sim), `${plan.expected} and ${sim.mean}`);
    const policy = E.solverPolicy(C, plan.solution), rng = E.mulberry(3); for (let i = 0; i < 50; i++) { const done = E.simTrial(C, policy, rng, {}); assert.ok(done.terminalState.mods.some(m => m.name === LIFE && m.ti === 3 && m.fractured) || shown(done.terminalState).includes(`${ordinary(ring, LIFE).id} T4 fractured`)); }
  }
});

test('the same ring where the mark is not used: when it costs too much, when the ring is above level 35, and when the highest tier can roll', () => {
  const uses = p => p.tools.includes(OIL), cheap = ringCraft(4), dear = ringCraft(4, {[OIL]: 500}), low = cheap.E.solvePlan(cheap.C), high = dear.E.solvePlan(dear.C);
  assert.ok(uses(low) && !uses(high), high.tools.join(', ')); assert.ok(high.expected > 10 * low.expected && high.expected < 500); assert.ok(!high.caveats.some(c => /Upgrading Forgemark/.test(c)));
  const sim = dear.E.solverSimulate(dear.C, high.solution, 1500, 5, GUARD); assert.ok(agrees(high.expected, sim), `${high.expected} and ${sim.mean}`);
  // Without a price it is left out and named; above item level 35 it is no step and not named.
  const none = ringCraft(4, {[OIL]: undefined}), plain = none.E.solvePlan(none.C); assert.ok(plain.leftOut.includes(OIL)); near(plain.expected, high.expected);
  const older = ringCraft(4, {[OIL]: 0.01}, {level: 36}), at36 = older.E.solvePlan(older.C); assert.equal(at36.ok, true); assert.ok(!uses(at36) && !at36.leftOut.includes(OIL)); assert.ok(![...at36.solution.menu].some(a => a.grade === 'upgrading'));
  // Light Radius: its highest tier (level 30) rolls on this ring, and the game refuses the mark on it. The search does not
  // record which of the good tiers is there, so it offers the mark only on the tier below the wanted one.
  const E = createEngine(); setPrices(E, {...MARKETS.LIVE_LIKE, [OIL]: 1}); const ring = baseNamed(E, 'Ring'), menu = tier => [...E.solverGraph(Object.assign(E.planContext(ring, [], [], [E.flatten(ring.mods.find(m => !m.des && m.name.startsWith('#% increased Light Radius')), tier)], 30, 'normal', 'custom', {basePrice: 1}), {league: 'challenge'})).menu].filter(a => a.kind === 'mark').map(a => ({...a.cls}));
  assert.deepEqual([menu(0), menu(1), menu(2)], [[{up: 0}], [{up: 0}], []]);
  // Where it could be put on nothing that is wanted, it is not named as left out either.
  setPrices(E, MARKETS.LIVE_LIKE); const names = tier => E.solverGraph(Object.assign(E.planContext(ring, [], [], [E.flatten(ring.mods.find(m => !m.des && m.name.startsWith('#% increased Light Radius')), tier)], 30, 'normal', 'custom', {basePrice: 1}), {league: 'challenge'})).leftOut.includes(OIL);
  assert.deepEqual([names(1), names(2)], [true, false]);
});

test('telling the tier just below from the other low tiers changes no plan that does without the mark, and is not done where the mark has no price; a low tier that is to be removed has to go in every tier', () => {
  // The same crafts in an engine whose mark goes on no item: there every tier that is too low is one kind, as before. In
  // the other one the mark costs so much that no plan takes it, or has no price.
  const R = prng(8484), off = createEngine(); off.MARK_GRADES.upgrading.maxItemLvl = 0; let compared = 0;
  for (let i = 0; i < 40; i++) {
    const dear = createEngine(), none = createEngine(), base = pick(R, Object.values(dear.BASES).filter(b => !b.jewel && dear.weightsKnown(b))), ilvl = pick(R, [20, 28, 35]), market = MARKETS[pick(R, ['BUILTIN_LIKE', 'LIVE_LIKE'])];
    const usable = base.mods.filter(m => !m.des && !m.essOnly && !m.blood && !m.tree && m.tiers.some(x => x.ilvl <= ilvl && x.weight > 0)), a = pick(R, usable), b = pick(R, usable.filter(m => m.type !== a.type)), best = m => m.tiers.findIndex(x => x.ilvl <= ilvl && x.weight > 0);
    if (a.groups.some(g => b.groups.includes(g)) || best(a) + 1 >= a.tiers.length) continue;
    const opts = {basePrice: 2, leftovers: R() < 0.7, atLeast: 1}, bought = R() < 0.5, answers = [dear, none, off].map(E => { setPrices(E, {...market, ...(E === dear ? {[E.markToolsFor(base).upgrading]: 1e9} : {})}); const x = Object.values(E.BASES).find(y => y.name === base.name), f = (m, t) => E.flatten(x.mods.find(y => y.id === m.id), t);
      const C = Object.assign(bought ? E.planContext(x, [], [f(a, best(a) + 1)], [f(a, best(a)), f(b, best(b))], ilvl, 'rare', 'finish', opts) : E.planContext(x, [], [], [f(a, best(a)), f(b, best(b))], ilvl, 'normal', 'custom', opts), {league: 'challenge'}); return E.solvePlan(C, {simple: false}); });
    const kinds = p => p.solution.M.btypes.filter(k => k.flag === 'n').length; assert.ok(answers.every(p => p.ok), answers[0].reason); assert.deepEqual([kinds(answers[0]) > 0, kinds(answers[1]), answers[1].positions], [true, 0, answers[2].positions]);
    near(answers[0].expected, answers[2].expected, `${base.name}, item level ${ilvl}, ${a.name} + ${b.name}, ${JSON.stringify(opts)}, ${bought ? 'bought' : 'fresh'}`); near(answers[1].expected, answers[2].expected); compared++;
  }
  assert.ok(compared >= 25, `${compared} crafts compared`);
});

test('two wanted modifiers marked before the one Reforge; a tier that nothing else gives; two tiers above the item\'s level stay out of reach', () => {
  // Both Life and Fire Resistance one tier too low, nothing else on the ring: two oils and one Reforge, at exactly their price.
  const E = createEngine(); setPrices(E, {...MARKETS.LIVE_LIKE, [OIL]: 5}); const ring = baseNamed(E, 'Ring'), flat = (name, tier) => E.flatten(ordinary(ring, name), tier);
  const both = Object.assign(E.planContext(ring, [], [flat(LIFE, 5), flat(FIRE, 6)], [flat(LIFE, 4), flat(FIRE, 5)], 30, 'rare', 'finish', {leftovers: false, startPrice: 20}), {league: 'challenge'}), plan = E.solvePlan(both);
  near(plan.expected, 10); assert.deepEqual([...plan.steps].map(s => s.kind || 'done'), ['mark', 'mark', 'reforge', 'reforge', 'done']); assert.deepEqual([plan.marksPerItem, plan.marksLimited], [6, undefined]);      // (as many as a ring holds modifiers: no limit)
  // Within the item's level (24 and 24): no step is marked as unconfirmed, and the note says only what the texts say.
  assert.ok(plan.steps.every(s => !s.unconfirmed)); assert.ok(plan.caveats.some(c => /^An Upgrading Forgemark comes only/.test(c) && !/Not confirmed/.test(c)));
  // With one mark per item the second modifier has to be found some other way.
  const one = E.solvePlan(both, {maxMarks: 1}); assert.ok(!one.ok || one.expected > 10 + 1e-6);
  // Life Regeneration of the second tier needs level 35, and no essence gives it: on a ring of level 30 only the mark does.
  const REGEN = ordinary(ring, '# Life Regeneration per second'), baseId = Object.keys(E.BASES).find(k => E.BASES[k] === ring), ask = (tier, itemLevel, prices) => planItem(createEngine(), {baseId, itemLevel, targets: [{id: REGEN.id, tier}], leftovers: true, basePrice: 1, prices: {...MARKETS.LIVE_LIKE, ...prices}, solver: {trials: 300}});
  const found = ask(1, 30, {[OIL]: 5}); assert.equal(found.solver.ok, true, found.solver.reason); assert.ok(found.solver.tools.includes(OIL)); assert.equal(found.solver.simulated.agrees, true); assert.equal(found.reason, 'no-reliable-strategy', 'the tested strategies never mark');
  const unpriced = ask(1, 30, {}); assert.deepEqual([unpriced.solver.ok, unpriced.solver.reason, unpriced.solver.leftOut.includes(OIL)], [false, 'no-certain-plan', true]);
  const far = ask(0, 30, {[OIL]: 5}); assert.equal(far.reason, 'target-cannot-roll'); assert.match(far.message, /needs item level 47; this item is level 30, and no essence or Upgrading Forgemark gives it/);
  // A finished item bought with such a modifier is a legal start; the same modifier unfractured is not.
  const start = fractured => E.finishInputError([Object.assign(flat(LIFE, 3), {fractured})], [], [flat(FIRE, 6)], 'rare', 30, {}); assert.equal(start(true), null); assert.match(start(false), /needs item level 33/);
});

test('on random low-level crafts with the mark priced, the solver\'s number agrees with the plan played out; some plans use it', t => {
  const R = prng(7373 + SHIFT), tally = {plans: 0, used: 0, past: 0, both: 0, drawn: 0, reasons: {}};
  while ((tally.plans < 16 || tally.used < 6 || tally.past < 2) && tally.drawn < 500) {
    tally.drawn++;
    const E = createEngine(), base = pick(R, Object.values(E.BASES).filter(b => !b.jewel && E.weightsKnown(b))), ilvl = pick(R, [12, 20, 28, 35]), tools = E.markToolsFor(base), oil = tools.upgrading;
    setPrices(E, {...MARKETS[pick(R, ['BUILTIN_LIKE', 'LIVE_LIKE', 'CHEAP_OMENS'])], [oil]: pick(R, [0.5, 5, 50]), ...(R() < 0.3 ? {[tools.plain]: pick(R, [2, 20])} : {})});
    const start = R() < 0.6 ? randomStart(E, R, base, ilvl, {}) : null; if (start && start.mods.some(m => m.crafted || m.fractured)) continue;
    // Wanted: a modifier, mostly at the best tier that rolls on this item or the one above it; now and then a second one.
    const usable = base.mods.filter(m => !m.des && !m.essOnly && !m.blood && !m.tree && m.tiers.some(x => x.ilvl <= ilvl && x.weight > 0)), targets = [];
    for (let k = pick(R, [1, 1, 2]); k > 0; k--) { const m = pick(R, usable); if (targets.some(x => x.id === m.id || x.groups.some(g => m.groups.includes(g)))) continue;
      const best = m.tiers.findIndex(x => x.ilvl <= ilvl && x.weight > 0), tier = Math.min(m.tiers.length - 1, Math.max(0, best + pick(R, [-1, 0, 0, 1]))); targets.push(E.flatten(m, tier)); }
    const has = start ? start.mods : [], keep = has.filter(m => targets.every(x => x.id !== m.id && !x.groups.some(g => m.groups.includes(g)))).slice(0, pick(R, [0, 1])), junk = has.filter(m => !keep.includes(m));
    const opts = {basePrice: pick(R, [1, 5]), leftovers: R() < 0.6};
    const C = Object.assign(start ? E.planContext(base, keep, junk, targets, ilvl, start.rarity, 'finish', opts) : E.planContext(base, [], [], targets, ilvl, 'normal', 'custom', opts), {league: 'challenge'});
    if (E.craftGoalError(C)) continue;
    const plan = E.solvePlan(C, {maxStates: 6000, maxMs: 20000}), what = `${base.name}, item level ${ilvl}, ${targets.map(x => `${x.name} ${x.tierLabel}`).join(' + ')}, ${start ? 'from a ' + start.rarity + ' item' : 'from a fresh one'}, ${JSON.stringify(opts)}`;
    if (!plan.ok) { tally.reasons[plan.reason] = (tally.reasons[plan.reason] || 0) + 1; continue; }
    const sim = E.solverSimulate(C, plan.solution, plan.expected > 3000 ? 250 : 600, 700 + tally.drawn, {maxActions: 400000, ...GUARD});
    assert.equal(sim.completed, sim.trials, `${what}: ${JSON.stringify(sim.reasons)}`);
    assert.ok(agreesWithPlan(E, plan, sim).ok, `${what}: solver ${plan.expected.toFixed(1)}, played out ${sim.mean.toFixed(1)} ± ${sim.standardError.toFixed(1)}`);
    checkListedSteps(assert, plan, what);
    const uses = plan.tools.includes(oil); assert.equal(plan.caveats.some(c => /^An Upgrading Forgemark comes only/.test(c)), uses, what);
    tally.plans++; if (uses) { tally.used++; if (plan.steps.some(s => (s.unconfirmed || []).includes('upgrade_level'))) tally.past++; if (plan.tools.includes(tools.plain)) tally.both++; }
  }
  t.diagnostic(`${tally.drawn} crafts drawn, ${tally.plans} plans checked, ${tally.used} use the mark, ${tally.past} of them list a step that goes past the item's level, ${tally.both} a plain mark as well; without a plan: ${JSON.stringify(tally.reasons)}`);
  assert.ok(tally.plans >= 16 && tally.used >= 6 && tally.past >= 2, JSON.stringify(tally));
});
