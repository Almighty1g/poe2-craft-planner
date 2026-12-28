'use strict';
// Liquid Emotions on jewels: "Removes a random modifer and Augments a Rare Basic Jewel with a new guaranteed Crafted
// modifier"; the Ancient ones do the same on a Rare Time-Lost Jewel.
//
// 1. The data: what each emotion adds on which jewel, against the outcomes of the client's table.
// 2. The rule functions, and the independent checker beside them.
// 3. The search: its summary of the step against the rule functions; the order of two steps, worked out by hand; a
//    modifier that only an emotion gives; random jewels.
//
// The planner has no weights for jewels (every modifier counts as equally likely), so the odds of rolls are not real
// there and every plan says so. What an emotion adds is certain.
const test = require('node:test');
const assert = require('node:assert/strict');
const {createEngine, planItem} = require('../engine.cjs');
const checker = require('./checker/rules.cjs');
const bridge = require('./checker/bridge.cjs');
const {prng, pick, randomStart} = require('./support/random-crafts.cjs');
const {setPrices} = require('./support/fixed-prices.cjs');
const {MARKETS} = require('./support/markets.cjs');
const {checkListedSteps, agreesWithPlan} = require('./support/solver-kit.cjs');

// POE2_CHECK_SEED=n runs the random parts on other crafts (used for the verification rounds).
const SHIFT = Number(process.env.POE2_CHECK_SEED || 0) * 1000003;
const GUARD = {maxMs: 60000};
const agrees = (expected, sim) => Math.abs(sim.mean - expected) <= 4 * sim.standardError + 0.02 * expected;
const baseNamed = (E, name) => Object.values(E.BASES).find(b => b.name === name);
const context = (E, base, opts = {}) => Object.assign(E.planContext(base, [], [], [], 82, 'normal', 'custom', opts), {league: 'challenge'});
const rare = (mods, flags = {}) => ({rarity: 'rare', mods, corrupted: false, sanctified: false, mirrored: false, ...flags});
const DISGUST = 'Liquid Disgust', REGEN = '#% increased Life Regeneration rate', ONKILL = 'Recover #% of maximum Life on Kill';
// Two prefixes and two suffixes of a jewel that share no group with each other or with the modifiers named.
function apart(E, base, avoid = [], n = 2) {
  const taken = new Set(base.mods.filter(m => avoid.includes(m.name)).flatMap(m => m.groups));
  const some = side => base.mods.filter(m => !m.des && !m.essOnly && !m.blood && !m.tree && m.type === side && !avoid.includes(m.name)).filter(m => {
    if (m.groups.some(g => taken.has(g))) return false; m.groups.forEach(g => taken.add(g)); return true; }).slice(0, n);
  return {prefixes: some('prefix'), suffixes: some('suffix')};
}
const emotionStep = (E, C, name) => E.craftMenu(C).find(a => a.emotion && a.essence === name);
const total = list => list.reduce((n, o) => n + o.p, 0);

// ---------- 1. the data ----------

test('each jewel modifier that a Liquid Emotion adds names it, with the side and the family of the client\'s table; an emotion with two outcomes is left out', () => {
  const E = createEngine(), facts = E.CLIENT_FACTS.emotions, names = Object.keys(facts); let outcomes = 0, both = 0;
  assert.equal(names.length, 26); assert.equal(names.filter(n => n.startsWith('Ancient ')).length, 13);
  assert.ok(names.every(n => (facts[n].on === 'Time-Lost') === n.startsWith('Ancient ')), 'the Ancient ones are for Time-Lost jewels');
  for (const base of Object.values(E.BASES).filter(b => b.jewel)) for (const name of names) {
    const colour = base.name.replace('Time-Lost ', ''), sides = facts[name][colour] || {}, listed = [...base.mods].filter(m => (m.ess || []).some(e => e.n === name));
    const mine = (facts[name].on === 'Time-Lost') === !!base.timeless && Object.keys(sides).length === 1;
    if ((facts[name].on === 'Time-Lost') === !!base.timeless && Object.keys(sides).length === 2) both++;
    assert.equal(listed.length, mine ? 1 : 0, `${name} on ${base.name}`);
    if (!mine) continue;
    const [side, family] = Object.entries(sides)[0], m = listed[0], e = [...m.ess].find(x => x.n === name);
    assert.deepEqual([m.type, [...m.groups].sort()], [side, family.split(' + ').sort()], `${name} on ${base.name}: ${m.name}`);
    assert.deepEqual([e.kind, e.ti, e.lvl, e.alt, e.emotion, !!m.des], ['r', 0, 1, false, true, false]); outcomes++;
  }
  assert.deepEqual([outcomes, both], [71, 10], 'and ten where Ferocity or Contempt adds one of two modifiers (these are not modelled)');
  // Some of them by hand, from the 1.0.0 patch notes: "Concentrated Liquid Fear now grants Critical Hit Damage on all
  // Jewels"; "Ancient Liquid Despair now grants increased Ailment Magnitude on Emeralds", "Increased Skill Effect
  // Duration when applied to Sapphires"; "Ancient Potent Liquid Melancholy ... now grants the Upgrades Radius to Large".
  const given = (base, name) => baseNamed(E, base).mods.find(m => (m.ess || []).some(e => e.n === name)).tiers[0].val;
  for (const c of ['Ruby', 'Emerald', 'Sapphire']) assert.match(given(c, 'Concentrated Liquid Fear'), /increased Critical Damage Bonus/);
  assert.match(given('Time-Lost Emerald', 'Ancient Liquid Despair'), /Magnitude of Ailments/); assert.match(given('Time-Lost Sapphire', 'Ancient Liquid Despair'), /Skill Effect Duration/);
  assert.match(given('Time-Lost Diamond', 'Ancient Potent Liquid Melancholy'), /^Upgrades Radius to Large/);
  // Modifiers a jewel cannot roll are there for the emotion alone.
  const only = baseNamed(E, 'Emerald').mods.find(m => m.name === ONKILL); assert.equal(only.essOnly, true); assert.equal(only.tiers[0].weight, 0);
  assert.ok(E.toolAvailable('ess:' + DISGUST, 'challenge') && E.toolAvailable('ess:' + DISGUST, 'standard'));
});

// ---------- 2. the rule functions, and the checker ----------

test('an emotion on a Rare jewel: one modifier goes at equal chances, from the new modifier\'s side when that side is full; the emotion\'s comes as the crafted one; what it is refused on', () => {
  const E = createEngine(), ruby = baseNamed(E, 'Ruby'), C = context(E, ruby), a = emotionStep(E, C, DISGUST), {prefixes, suffixes} = apart(E, ruby, [REGEN]);
  const [p1, p2] = prefixes.map(m => E.sMod(m, 0)), [s1, s2] = suffixes.map(m => E.sMod(m, 0)), regen = ruby.mods.find(m => m.name === REGEN), ids = l => l.map(m => m.id).sort();
  assert.equal(regen.type, 'suffix'); assert.deepEqual(Object.keys(a.ledger), ['ess:' + DISGUST]); assert.equal(a.side, 'any');
  const gone = st => { const out = [...E.craftOutcomes(C, st, a)]; assert.ok(Math.abs(total(out) - 1) < 1e-12 && out.every(o => Math.abs(o.p - out[0].p) < 1e-12));
    for (const o of out) { assert.deepEqual([o.added.id, o.added.crafted, o.added.fractured], [regen.id, true, false]); assert.equal(E.simStateError(E.craftResultState(st, o), C.cap), null); } return [...out].map(o => o.removed.id).sort(); };
  assert.deepEqual(gone(rare([p1, s1])), ids([p1, s1]), 'a modifier goes even with slots open');
  assert.deepEqual(gone(rare([p1, p2, s1])), ids([p1, p2, s1]), 'one suffix slot open: any of the three');
  assert.deepEqual(gone(rare([p1, p2, s1, s2])), ids([s1, s2]), 'no suffix slot open: a suffix');
  assert.deepEqual(gone(rare([p1, p2, s1, E.sMod(suffixes[1], 0, {fractured: true})])), [s1.id], 'never a fractured one');
  const refusal = (st, ctx = C) => E.craftRefusal(ctx, st, a);
  assert.equal(refusal({...rare([p1]), rarity: 'magic'}), 'wrong_essence_rarity'); assert.equal(refusal(rare([p1, s1], {corrupted: true})), 'item_cannot_be_modified');
  assert.equal(refusal(rare([p1, E.sMod(suffixes[0], 0, {crafted: true})])), 'crafted_slot_occupied', 'a second emotion is refused');
  assert.equal(refusal(rare([p1, E.sMod(regen, 0)])), 'illegal_essence_output'); assert.equal(refusal(rare([])), 'no_removable_modifier');
  assert.equal(refusal(rare([p1, ...suffixes.map(m => E.sMod(m, 0, {fractured: true}))])), 'no_removable_modifier', 'both suffixes locked');
  // One step per emotion and no omen in any of them; the emotions of the other kind of jewel are not on the menu.
  for (const base of Object.values(E.BASES)) { const menu = [...E.craftMenu(context(E, base))].filter(x => x.emotion);
    assert.equal(menu.length, base.jewel ? base.name === 'Time-Lost Diamond' ? 2 : base.timeless ? 12 : 11 : 0, base.name);
    assert.ok(menu.every(x => x.random && x.side === 'any' && Object.keys(x.ledger).length === 1 && x.essence.startsWith('Ancient ') === !!base.timeless), base.name);
    if (base.jewel) assert.ok(E.craftMenu(context(E, base)).every(x => !/^essence_/.test(x.kind) || x.emotion), 'no essence goes on a jewel'); }
  // The checker, by the game's names: the same; and what it does not settle or refuses.
  const says = (base, mods, tools, rarity = 'rare') => checker.use({base, itemLevel: 82, rarity, mods: mods.map(m => ({id: m.id, tier: 0, crafted: !!m.crafted, fractured: !!m.fractured})), corrupted: false, sanctified: false, mirrored: false, plusSuffix: 0, plusCrafted: 0, pending: 0, owed: null}, tools);
  const full = says(ruby, [p1, p2, s1, s2], [DISGUST]); assert.deepEqual(full.results.map(r => r.removed.id).sort(), ids([s1, s2]));
  assert.ok(full.assumed.some(x => /the removal comes from that side/.test(x))); assert.ok(!says(ruby, [p1, s1], [DISGUST]).assumed.some(x => /from that side/.test(x)));
  assert.equal(says(ruby, [p1, s1], [DISGUST, 'Omen of Dextral Crystallisation']).rule, 'omen-with-emotion');
  assert.equal(says(baseNamed(E, 'Time-Lost Ruby'), [], [DISGUST]).rule, 'wrong-jewel'); assert.equal(says(ruby, [p1], ['Ancient ' + DISGUST]).rule, 'wrong-jewel'); assert.equal(says(baseNamed(E, 'Ring'), [], [DISGUST]).rule, 'wrong-jewel'); assert.equal(says(ruby, [p1], [DISGUST], 'magic').rule, 'wrong-rarity');
});

test('on 420 random walks over the seven jewels the engine and the checker agree on every step, emotions among them', () => {
  const E = createEngine(), R = prng(2626 + SHIFT), jewels = Object.values(E.BASES).filter(b => b.jewel); let compared = 0, emotions = 0, full = 0;
  assert.equal(jewels.length, 7);
  for (let i = 0; i < 420; i++) {
    const base = jewels[i % 7], C = context(E, base, R() < 0.3 ? {basePrice: 5} : {}); let st = E.craftStart(C);
    for (let step = 0, len = 3 + Math.floor(R() * 9); step < len; step++) {
      for (const a of E.craftMenu(C)) {
        if (a.kind === 'reveal') continue;                    // (the planner reveals only for a named modifier and a typed chance)
        const r = bridge.compareAction(E, C, st, a); compared++;
        assert.equal(r.agree, true, `${base.name}, ${st.rarity} [${st.mods.map(m => m.name).join('; ')}], ${r.tools.join(' + ')}: ${r.kind} ${r.engineReason || ''} ${r.rule || ''}`);
        if (a.emotion && !r.engineReason) { emotions++; if (st.mods.filter(m => m.type === a.output.type).length === 2) full++; }
      }
      const legal = E.legalCraftActions(C, st), favourite = legal.filter(a => a.emotion || a.kind === 'exalt'); if (!legal.length) break;
      st = E.craftResultState(st, E.craftDraw(C, st, favourite.length && R() < 0.5 ? pick(R, favourite) : pick(R, legal), R));
      if (R() < 0.08 && st.mods.length && !st.mods.some(m => m.fractured)) { const m = pick(R, st.mods); st = {...st, mods: st.mods.map(x => x === m ? {...x, fractured: true} : x)}; }
    }
  }
  assert.ok(compared > 50000 && emotions > 2000 && full > 300, `${compared} compared, ${emotions} emotions allowed by both, ${full} of them on a full side`);
});

// ---------- 3. the search ----------

// The search's results for one step on one item against the rule functions': the same positions with the same
// chances, or no step where the rules refuse. Returns whether the step was allowed.
function sameAsRules(E, C, M, st, a) {
  const s = E.solverPosition(M, st), mine = E.solverOutcomes(M, s, a), why = `${st.mods.map(m => m.name).join(' | ')}; ${a.essence}`;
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
// A Rare Ruby with two prefixes to keep and one or two suffixes that may stay or go; it wants Life Regeneration (a
// suffix). "May stay or go" is a kept modifier that is no must, with "at least" as many modifiers as there are musts.
function ruby(prices, {suffixes = 1, opts = {}, name = 'Ruby', want = REGEN} = {}) {
  const E = createEngine(); setPrices(E, {...MARKETS.LIVE_LIKE, ...prices});
  const base = baseNamed(E, name), {prefixes, suffixes: S} = apart(E, base, [want]), flat = m => E.flatten(m, 0), target = base.mods.find(m => m.name === want);
  const C = Object.assign(E.planContext(base, prefixes.map(flat).concat(S.slice(0, suffixes).map(m => Object.assign(flat(m), {must: false}))), [], [Object.assign(flat(target), {must: true})], 82, 'rare', 'finish', {leftovers: true, atLeast: 3, ...opts}), {league: 'challenge'});
  return {E, C, base, prefixes, S, target};
}

test('the search\'s summary of an emotion agrees with the rule functions on every jewel of a hand-made set', () => {
  const {E, C, base, prefixes: [P1, P2], S: [S1, S2], target} = ruby({}), M = E.solverModel(C), a = emotionStep(E, C, DISGUST), mod = (m, extra) => E.sMod(m, 0, extra);
  let allowed = 0, refused = 0;
  for (const mods of [[mod(P1), mod(S1)], [mod(P1), mod(P2), mod(S1)], [mod(P1), mod(P2), mod(S1), mod(S2)], [mod(P1), mod(S1), mod(S2)], [mod(S1), mod(S2)], [mod(P1), mod(P2)], [mod(P1, {fractured: true}), mod(S1), mod(S2)],
    [mod(P1, {fractured: true}), mod(P2), mod(S1)], [mod(P1), mod(P2), mod(S1), mod(target)], [mod(P1), mod(P2, {crafted: true}), mod(S1)], []])
    if (sameAsRules(E, C, M, rare(mods), a)) allowed++; else refused++;
  assert.deepEqual([allowed, refused], [8, 3]); void base;
});

test('the order matters: with a suffix slot open the plan fills it first, because the emotion could then only take a suffix; the cost worked out by hand', () => {
  // Two prefixes to keep, one other suffix, Life Regeneration wanted. The emotion at once takes any of the three, a kept
  // prefix two times in three. An Exalted Orb first (it can only land on the suffix side) fills the jewel: the emotion
  // then takes one of the two suffixes, and both prefixes stay for certain.
  const price = 20, {E, C, base, prefixes, S, target} = ruby({[DISGUST]: price}), plan = E.solvePlan(C);
  assert.equal(plan.ok, true, plan.reason);
  const first = plan.steps[0], next = plan.steps.find(s => s.kind === 'essence_replace');
  assert.equal(first.step, 'Exalted Orb'); assert.equal(next.step, DISGUST);
  // By hand: the orb gives the wanted modifier itself with chance h (every suffix weighs the same on a jewel).
  const groups = new Set([...prefixes, S[0]].flatMap(m => m.groups)), pool = base.mods.filter(m => !m.des && !m.essOnly && !m.blood && !m.tree && m.type === 'suffix' && !m.groups.some(g => groups.has(g)));
  const blocks = pool.filter(m => m !== target && m.groups.some(g => target.groups.includes(g))).length, h = 1 / pool.length;
  assert.equal(blocks, 0, 'no other suffix of its group'); assert.ok(Math.abs(plan.expected - (1 + (1 - h) * price)) < 1e-9, `${plan.expected} against ${1 + (1 - h) * price}, ${pool.length} suffixes`);
  // The emotion used at once, and everything else as the plan does it, costs more: a kept prefix has to be rolled again.
  const at = plan.solution.start, rule = (item, steps, id) => id === at ? steps.find(x => x.step.emotion) : steps.find(x => x.act === plan.solution.choice[id]);
  const atOnce = E.solverFollow(plan.solution, rule); assert.equal(atOnce.ok, true, atOnce.reason); assert.ok(atOnce.expected > plan.expected * 3, `${atOnce.expected.toFixed(1)} ex at once, ${plan.expected.toFixed(1)} ex after the orb`);
  // The emotion on the full side is the step nobody has confirmed: marked, and said in the notes. So are the odds of jewels.
  assert.deepEqual([...next.unconfirmed], ['emotion_side']); assert.equal('unconfirmed' in first, false);
  assert.ok(plan.caveats.some(c => /^A Liquid Emotion removes one modifier of the jewel/.test(c) && /Not confirmed in game/.test(c)));
  assert.ok(!plan.caveats.some(c => /^A Perfect Essence, a Corrupted Essence or an Alloy/.test(c))); assert.ok(plan.caveats.some(c => /No weights are known for Ruby/.test(c)));
  checkListedSteps(assert, plan, 'the Ruby');
  const sim = E.solverSimulate(C, plan.solution, 3000, 8, GUARD); assert.equal(sim.completed, sim.trials, JSON.stringify(sim.reasons)); assert.ok(agrees(plan.expected, sim), `${plan.expected} and ${sim.mean}`);
  // A jewel with one modifier, a prefix that may go: the emotion at once, with room on both sides. That is by the item's
  // own text, so the step carries no mark (the note on emotions is there all the same).
  const lone = ruby({[DISGUST]: price}, {suffixes: 0}), D = Object.assign(lone.E.planContext(lone.base, [Object.assign(lone.E.flatten(lone.prefixes[0], 0), {must: false})], [], [Object.assign(lone.E.flatten(lone.target, 0), {must: true})], 82, 'rare', 'finish', {leftovers: true, atLeast: 1}), {league: 'challenge'}), one = lone.E.solvePlan(D);
  assert.equal(one.steps[0].step, DISGUST); assert.ok(Math.abs(one.expected - price) < 1e-9); assert.ok(!('unconfirmed' in one.steps[0])); assert.ok(one.caveats.some(c => /^A Liquid Emotion removes/.test(c)));
  // The same jewel with both suffixes there already: the emotion at once, at exactly its price.
  const full = ruby({[DISGUST]: price}, {suffixes: 2}), now = full.E.solvePlan(full.C); assert.equal(now.steps[0].step, DISGUST); assert.ok(Math.abs(now.expected - price) < 1e-9, `${now.expected}`);
});

test('a similar jewel where the emotion is not used: when rolling for the same modifier is cheaper', () => {
  const cheap = {'Orb of Annulment': 1, 'Omen of Dextral Annulment': 1, 'Omen of Dextral Exaltation': 1};
  const uses = p => p.tools.includes(DISGUST), at = price => { const x = ruby({...cheap, [DISGUST]: price}); return x.E.solvePlan(x.C); };
  const low = at(20), high = at(2000);
  assert.ok(uses(low) && !uses(high), `${low.tools.join(', ')} | ${high.tools.join(', ')}`); assert.ok(low.expected < high.expected);
  assert.ok(!high.caveats.some(c => /^A Liquid Emotion/.test(c)) && high.steps.every(s => !(s.unconfirmed || []).includes('emotion_side')));
  // Without a price the emotion is left out and named.
  const none = ruby({...cheap, [DISGUST]: undefined}), plan = none.E.solvePlan(none.C); assert.ok(plan.leftOut.includes(DISGUST) && !uses(plan)); assert.ok(Math.abs(plan.expected - high.expected) < 1e-6 * high.expected);
});

test('a modifier that only an emotion gives on that jewel: planned like any other wanted modifier; the tested strategies have no plan for it', () => {
  // "Recover 1-2% of maximum Life on Kill" is not in an Emerald's pool; Liquid Disgust adds it there.
  const {E, C, target, base, prefixes, S} = ruby({[DISGUST]: 20}, {name: 'Emerald', want: ONKILL}), plan = E.solvePlan(C);
  assert.equal(target.essOnly, true); assert.equal(plan.ok, true, plan.reason); assert.ok(Math.abs(plan.expected - 21) < 1e-9, `an Exalted Orb and the emotion: ${plan.expected}`);
  assert.deepEqual([E.targetRollable(C, C.targets.find(t => t.id === target.id)), E.targetReachable(C, C.targets.find(t => t.id === target.id))], [false, true]);
  assert.equal(E.candidateStrategies(C).length, 0, 'the tested strategies have no step for an emotion');
  const id = Object.keys(E.BASES).find(k => E.BASES[k] === base), r = planItem(E, {baseId: id, targets: [{id: target.id, tier: 0}], leftovers: true, start: {rarity: 'rare', keep: prefixes.map(m => ({id: m.id, tier: 0})), remove: [{id: S[0].id, tier: 0}]}, basePrice: 5, solver: {trials: 200}});
  assert.equal(r.reason, 'no-reliable-strategy'); assert.equal(r.solver.ok, true); assert.equal(r.solver.simulated.agrees, true); assert.ok(r.solver.tools.includes(DISGUST));
  // Two of them on one jewel: one crafted modifier is the limit.
  const melancholy = base.mods.find(m => (m.ess || []).some(e => e.n === 'Potent Liquid Melancholy')), two = Object.assign(E.planContext(base, [], [], [target, melancholy].map(m => E.flatten(m, 0)), 82, 'normal', 'jewel', {basePrice: 5}), {league: 'challenge'});
  assert.deepEqual([E.solvePlan(two).reason, E.solvePlan(two).detail], ['impossible-goal', 'more_crafted_only_modifiers_than_one_item_holds']);
});

test('on random jewels that are after what an emotion adds, the solver\'s number agrees with the plan played out', t => {
  const R = prng(6262 + SHIFT), tally = {plans: 0, used: 0, only: 0, timeLost: 0, drawn: 0, reasons: {}};
  while ((tally.plans < 16 || tally.used < 10 || tally.only < 3) && tally.drawn < 400) {
    tally.drawn++;
    const E = createEngine(), base = pick(R, Object.values(E.BASES).filter(b => b.jewel)), given = base.mods.filter(m => (m.ess || []).length), raw = R() < 0.35 && given.some(m => m.essOnly) ? pick(R, given.filter(m => m.essOnly)) : pick(R, given), emotion = raw.ess[0].n;
    setPrices(E, {...MARKETS[pick(R, ['BUILTIN_LIKE', 'CHEAP_OMENS'])], [emotion]: pick(R, [1, 20, 200])});
    const targets = [E.flatten(raw, 0)], others = base.mods.filter(m => !m.des && !m.essOnly && !m.blood && !m.tree && !m.groups.some(g => raw.groups.includes(g)));
    if (R() < 0.6) targets.push(E.flatten(pick(R, others), 0));
    const start = R() < 0.6 ? randomStart(E, R, base, 82, {}) : null, usable = start && !start.mods.some(m => m.crafted || targets.some(x => x.id === m.id || x.groups.some(g => (m.groups || []).includes(g))));
    const opts = {basePrice: pick(R, [null, 1, 5, 40]), leftovers: R() < 0.6};
    const C = Object.assign(usable ? E.planContext(base, [], start.mods, targets, 82, start.rarity, 'finish', opts) : E.planContext(base, [], [], targets, 82, 'normal', 'jewel', opts), {league: 'challenge'});
    if (E.craftGoalError(C)) continue;
    const plan = E.solvePlan(C, {maxMs: 20000}), what = `${base.name}, ${targets.map(x => x.name).join(' + ')}, ${emotion}, ${usable ? 'from a ' + start.rarity + ' jewel' : 'from a fresh one'}, ${JSON.stringify(opts)}`;
    if (!plan.ok) { tally.reasons[plan.reason] = (tally.reasons[plan.reason] || 0) + 1; continue; }
    const sim = E.solverSimulate(C, plan.solution, plan.expected > 3000 ? 250 : 600, 900 + tally.drawn, {maxActions: 400000, ...GUARD});
    assert.equal(sim.completed, sim.trials, `${what}: ${JSON.stringify(sim.reasons)}`);
    assert.ok(agreesWithPlan(E, plan, sim).ok, `${what}: solver ${plan.expected.toFixed(1)}, played out ${sim.mean.toFixed(1)} ± ${sim.standardError.toFixed(1)}`);
    const uses = plan.tools.includes(emotion); if (raw.essOnly) { assert.ok(uses, what); tally.only++; }
    // (The second wanted modifier can be one that another emotion gives.)
    assert.equal(plan.caveats.some(c => /^A Liquid Emotion removes/.test(c)), plan.tools.some(n => E.CLIENT_FACTS.emotions[n]), what);
    tally.plans++; if (uses) tally.used++; if (base.timeless) tally.timeLost++;
  }
  t.diagnostic(`${tally.drawn} crafts drawn, ${tally.plans} plans checked, ${tally.used} use the emotion, ${tally.only} are after a modifier only it gives, ${tally.timeLost} on Time-Lost jewels; without a plan: ${JSON.stringify(tally.reasons)}`);
  assert.ok(tally.plans >= 16 && tally.used >= 10 && tally.only >= 3, JSON.stringify(tally));
});
