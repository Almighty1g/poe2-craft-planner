'use strict';
// A wanted modifier that has to be fractured on the finished item (mustFracture; README, "fractured on the finished item"). Small made-up rings whose cost can be worked out by hand,
// every item of them listed by the rule functions (tests/support/exact-craft.cjs), random crafts played out against the checker, and what the page says.
const test = require('node:test'), assert = require('node:assert/strict'), vm = require('node:vm');
const {planItem, createEngine} = require('../engine.cjs');
const {page, priced, text, plain, baseNamed, modNamed} = require('./support/page-kit.cjs'), {madeUpBase, randomCraft, agreesWithPlan, SHIFT} = require('./support/solver-kit.cjs');
const {exactCraft, solveExact} = require('./support/exact-craft.cjs'), {setPrices} = require('./support/fixed-prices.cjs'), {MARKETS} = require('./support/markets.cjs'), {prng, pick, randomStart} = require('./support/random-crafts.cjs');
const {twin} = require('./support/core-twin.cjs'), {itemText} = require('./support/item-text.cjs'), bridge = require('./checker/bridge.cjs'), checker = require('./checker/rules.cjs');

// Each modifier has a group of its own, one tier of level 1 and the same weight.
const mod = (id, more) => [id, id[0] === 'p' ? 'prefix' : 'suffix', [[1, 100]], ...(more ? [more] : [])], FOUR = ['p0', 'p1', 's0', 's1'].map(id => mod(id)), FIVE = FOUR.concat([mod('s2')]);
function ring(mods, wants, prices, {level = 80, have = [], keep = [], remove = [], ...opts} = {}) {
  const E = priced(prices), base = madeUpBase('Ring', mods), at = w => { const [id, more] = Array.isArray(w) ? w : [w, {}]; return Object.assign(E.flatten(base.mods.find(m => m.id === id), more.tier || 0), more); }, start = keep.length + remove.length > 0;
  return {E, V: E.context.V, base, C: Object.assign(E.planContext(base, keep.map(at), remove.map(at), wants.map(at), level, start ? 'rare' : 'normal', start ? 'finish' : 'custom', opts), {league: 'challenge'})};
}
const LOCK = {mustFracture: true}, near = (a, b, what) => assert.ok(Math.abs(a / b - 1) < 1e-9, `${what || ''} ${a} against ${b}`), ALCH = {'Orb of Alchemy': 1, 'Fracturing Orb': 10};
const exact = ({E, C}) => { const T = exactCraft(E, C); assert.ok(!T.tooLarge); return solveExact(E, T).cost; };

test('four mods, all wanted, one to be fractured: one chance in four per base, and the cost by hand', () => {
  // An Orb of Alchemy brings all four for certain. The orb locks each with 1/4: four tries on average, so three more bases. 4 (1 + 10) + 3 x 7 = 65.
  const r = ring(FOUR, [['p0', LOCK], 'p1', 's0', 's1'], ALCH, {basePrice: 7}), plan = r.E.solvePlan(r.C); near(plan.expected, 65); near(exact(r), 65); assert.equal(plan.provenCheapest, true); near(plan.least, 65);
  const orb = plan.steps.find(s => s.kind === 'fracture'); near(orb.results.find(x => x.what === 'locks p0 T1').chance, 1 / 4);
  assert.deepEqual([[...orb.position.on].length, [...orb.position.toFracture], [...orb.position.fractured]], [4, ['p0 T1'], []]);
  near(plan.expectedCounts['a fresh base'], 3); near(plan.expectedCounts['Fracturing Orb'], 4);
  const end = plan.steps.find(s => s.done); assert.deepEqual([...end.position.fractured], ['p0 T1']); assert.equal(end.position.toFracture, undefined);
  // The same craft without the choice: the orb of Alchemy alone.
  const bare = ring(FOUR, ['p0', 'p1', 's0', 's1'], ALCH, {basePrice: 7}); near(bare.E.solvePlan(bare.C).expected, 1); assert.equal(bare.E.solvePlan(bare.C).goal.fractured, undefined);
});

test('five mods on the item where others may stay: one chance in five; and one mod alone: the others go after the orb', () => {
  // A Rare ring with all five on it. Each lock is 1/5, and another ring like it costs 20: 5 x 10 + 4 x 20 = 130.
  const r = ring(FIVE, [], {'Fracturing Orb': 10}, {keep: [['p0', LOCK], 'p1', 's0', 's1', 's2'], startPrice: 20, leftovers: true}), plan = r.E.solvePlan(r.C); near(plan.expected, 130); near(plan.steps[0].results.find(x => x.what === 'locks p0 T1').chance, 1 / 5);
  // Only p0 is wanted and nothing else may stay: 65 as above, and three Annulments at 2 that can't hit the fractured one.
  const one = ring(FOUR, [['p0', LOCK]], {...ALCH, 'Orb of Annulment': 2}, {basePrice: 7}), p = one.E.solvePlan(one.C); near(p.expected, 71); near(exact(one), 71);
});

test('the goal: on the item is not enough, another fractured mod is the end of it, and the item is held against the craft\'s goal by the checker', () => {
  const {E, C, base} = ring(FIVE, [['p0', LOCK], 's0'], {...ALCH, 'Orb of Annulment': 2, 'Exalted Orb': 1}, {basePrice: 7, leftovers: true}), M = E.solvePlan(C).solution.M, at = (list, more = {}) => ({rarity: 'rare', mods: list.map(id => { const f = id.endsWith('!'), d = id.endsWith('?'); return E.sMod(base.mods.find(m => m.id === id.slice(0, 2)), 0, {fractured: f, ...(d ? {des: true} : {})}); }), ...more});
  const pos = list => E.solverPosition(M, at(list)), says = list => { const s = pos(list); return s === 'dead' ? 'dead' : E.solverDone(M, s) ? 'done' : 'open'; }, held = list => checker.unfinished(bridge.itemOf(E, C, at(list)), bridge.goalOf(C)).map(x => x.rule);
  for (const [list, want] of [[['p0', 's0'], 'open'], [['p0', 's0', 'p1', 's1'], 'open'], [['p0!', 's0'], 'done'], [['p0!', 's0', 'p1'], 'done'], [['p0!'], 'open'], [['p0', 's0!'], 'dead'], [['p0', 's0', 'p1!'], 'dead'], [['s0!'], 'dead'], [['p0!', 's0!'], 'done'], [['p0?', 's0'], 'open']]) {
    assert.equal(says(list), want, list.join()); assert.equal(held(list).length === 0, want === 'done', `the checker on ${list.join()}: ${held(list)}`); }
  assert.deepEqual(held(['p0', 's0']), ['goal-not-fractured']); assert.ok(held(['s0']).includes('goal-missing'));
  // Each step on the item with four mods: the results are those of the rules, and every wrong lock is the same lost item.
  const four = at(['p0', 's0', 'p1', 's1']), out = E.solverOutcomes(M, E.solverPosition(M, four), C.menu.find(a => a.kind === 'fracture')), lost = out.filter(o => o[1] === 'dead'); near(lost.reduce((n, o) => n + o[0], 0), 3 / 4); assert.ok(lost.every(o => /, and p0 T1 can't be fractured any more$/.test(o[2])));
  // The tested recipes do not begin with such a craft.
  const policy = E.compileCraftPolicy(C, {}); assert.deepEqual(plain(E.nextCraftAction(C, policy, at(['p0', 's0']), {})), {stageId: 'validate', kind: 'terminal', status: 'failed', reason: 'missing_required_fracture'});
});

test('a mod that is on the item already: kept and to be fractured; fractured already; and an item with another fractured mod', () => {
  const have = {keep: [['p0', LOCK], 'p1', 's0', 's1']}, r = ring(FOUR, [], {'Fracturing Orb': 10}, {...have, startPrice: 20}); near(r.E.solvePlan(r.C).expected, 100, '4 x 10 + 3 x 20');
  { const n = ring(FOUR, [], {'Fracturing Orb': 10}, have), p = n.E.solvePlan(n.C); assert.deepEqual([p.ok, p.reason, p.detail], [false, 'no-certain-plan', 'needs_a_start_price']); assert.match(text(n.V.planNoneHTML({plan: p})), /One price is missing: another item like yours/); }
  // Fractured on the item, and asked to be: finished. The older word alone keeps its meaning.
  for (const flags of [{fractured: true, ...LOCK}, {fractured: true}]) { const d = ring(FOUR, ['s0'], {'Exalted Orb': 1}, {keep: [['p0', flags], 'p1', 's1']}); near(d.E.solvePlan(d.C).expected, 1); }
  // Another mod is fractured: neither orb nor mark works on the item. With a price for a new base the planner starts on one, unless the fractured mod has to stay.
  const other = more => ring(FOUR, [['p0', LOCK]], {...ALCH, 'Orb of Annulment': 2}, {remove: [['s0', {}]], ...more}), blocked = ring(FOUR, [['p0', LOCK]], ALCH, {keep: [['s0', {fractured: true}]]}), p = blocked.E.solvePlan(blocked.C);
  // (The fractured mod is kept, so a new base is no way out, with a price for one or without: the answer does not send the player to type a price that changes nothing.)
  assert.deepEqual([p.reason, p.detail, p.fracture.tried, [...p.fracture.names]], ['impossible-goal', 'fracture_on_a_fractured_item', true, ['p0 T1']]); assert.match(text(blocked.V.planNoneHTML({plan: p})), /Your item has a fractured mod already.*A new base doesn't help either/); assert.doesNotMatch(blocked.V.planNoneHTML({plan: p}), /typebase/);
  // (Where the fractured mod need not stay, a new base is the way, and its price is what is missing.)
  { const loose = ring(FOUR, [['p0', LOCK]], {...ALCH, 'Orb of Annulment': 2}, {keep: [['s0', {fractured: true, must: false}]], atLeast: 1}), l = loose.E.solvePlan(loose.C); assert.deepEqual([l.detail, l.fracture.tried], ['fracture_on_a_fractured_item', false]); assert.match(text(loose.V.planNoneHTML({plan: l})), /Type what a new base costs/); assert.match(loose.V.planNoneHTML({plan: l}), /typebase/); }
  const tried = ring(FOUR, [['p0', LOCK]], ALCH, {keep: [['s0', {fractured: true}]], basePrice: 7}), q = tried.E.solvePlan(tried.C); assert.equal(q.fracture.tried, true); assert.match(text(tried.V.planNoneHTML({plan: q})), /A new base doesn't help either/);
  const free = ring(FOUR, [['p0', LOCK]], {...ALCH, 'Orb of Annulment': 2}, {keep: [['s0', {fractured: true, must: false}]], basePrice: 7, atLeast: 1}), f = free.E.solvePlan(free.C); near(f.expected, 7 + 65 + 6, 'the item is given up for a new base, and the three others are taken off: s0 is wanted only as the fractured one it was'); assert.equal(f.steps[0].kind, 'restart');
  assert.ok(other({basePrice: 7}).E.solvePlan(other({basePrice: 7}).C).ok);
});

test('what cannot be fractured is refused in one plain sentence, and what only lacks a price is said to lack one', () => {
  const says = (r, detail, words) => { const p = r.E.solvePlan(r.C); assert.deepEqual([p.ok, p.reason, p.detail], [false, 'impossible-goal', detail]); assert.match(text(r.V.planNoneHTML({plan: p})), words); return p; };
  const two = [['p0', LOCK], ['s1', LOCK], 'p1'];
  { const p = says(ring(FOUR, two, ALCH, {basePrice: 7}), 'needs_a_forgemark_without_a_price', /One price is missing.*there's no price for Auric Gold or Eternal Gold/); assert.deepEqual([...p.leftOut], ['Auric Gold', 'Eternal Gold']); }
  // One of the two only comes from an essence: no Forgemark gives it, and the orb locks one mod per item.
  const ess = mod('p2', {essOnly: true, tiers: [{t: 'T1', ilvl: 1, weight: 0, val: 'p2 T1'}], ess: [{n: 'Essence of the Body', kind: 'r', ti: 0, lvl: 1}]});
  { const p = says(ring(FOUR.concat([ess]), [['p2', LOCK], ['s1', LOCK]], {...ALCH, 'Essence of the Body': 1, 'Auric Gold': 1}, {basePrice: 7}), 'several_fractured_and_no_forgemark_for_one', /A Fracturing Orb locks one mod per item.*no Forgemark can give “p2 T1”/); assert.deepEqual([...p.fracture.names], ['p2 T1']); }
  // Alone it is locked by the orb as the crafted mod it is.
  { const r = ring(FOUR.concat([ess]), [['p2', LOCK]], {...ALCH, 'Essence of the Body': 1, 'Orb of Annulment': 1}, {basePrice: 7, leftovers: true}), p = r.E.solvePlan(r.C); assert.equal(p.ok, true); assert.ok(p.caveats.some(c => /crafted modifier is taken to count as fracturable/.test(c))); near(p.expected, exact(r)); }
  const des = mod('s9', {des: true});
  says(ring(FOUR.concat([des]), [['s9', LOCK], 'p0'], ALCH, {basePrice: 7, desChance: 0.5}), 'fracture_of_a_desecrated_modifier', /the game never fractures a desecrated mod/);
  says(ring(FOUR.concat([des]), [['s0', {...LOCK, bone: true}], 'p0'], ALCH, {basePrice: 7, desChance: 0.5}), 'fracture_of_a_modifier_from_a_bone', /The bone is kept for “s0 T1”/);
  { const r = ring(FOUR.concat([des]), [['s0', LOCK], 'p0'], ALCH, {basePrice: 7, desChance: 0.5}); assert.deepEqual(plain(r.E.boneCandidates(r.C).map(t => t.id)), ['p0'], 'a bone never gives the one to be fractured'); }
  { const r = ring(FOUR, [['p0', LOCK]], ALCH, {}), p = r.E.solvePlan(r.C); assert.deepEqual([p.reason, p.detail], ['no-certain-plan', 'needs_a_base_price']); assert.match(text(r.V.planNoneHTML({plan: p})), /One price is missing: a new base/); }
});

test('several fractured mods come from one Reforge, a Bloodforged one beside another too; the cost is the least there is', () => {
  const mods = [mod('p0'), mod('p1'), mod('p2'), mod('s0'), mod('s1'), mod('s2')], prices = {'Orb of Alchemy': 1, 'Auric Gold': 3, 'Orb of Annulment': 2, 'Exalted Orb': 1, 'Fracturing Orb': 10};
  const r = ring(mods, [['p0', LOCK], ['s0', LOCK]], prices, {basePrice: 7, leftovers: true}), p = r.E.solvePlan(r.C); assert.equal(p.ok, true); near(p.expected, exact(r)); assert.ok(p.steps.some(s => s.kind === 'reforge') && !p.steps.some(s => s.kind === 'fracture'));
  const end = p.steps.filter(s => s.done); assert.ok(end.length && end.every(s => ['p0 T1', 's0 T1'].every(n => [...s.position.fractured].includes(n))));
  // The orb alone, a Forgemark alone, and both: never worse with more.
  const cost = (more, less = []) => { const own = {...prices, ...more}; for (const n of less) delete own[n]; const x = ring(mods, [['p0', LOCK], 's0'], own, {basePrice: 7, leftovers: true}), q = x.E.solvePlan(x.C); near(q.expected, exact(x)); return q.expected; }, both = cost({}); assert.ok(both <= cost({}, ['Fracturing Orb']) + 1e-9 && both <= cost({}, ['Auric Gold']) + 1e-9);
  // On a real ring: a Bloodforged mod is always fractured, so beside it the orb is of no use.
  const E = priced({...MARKETS.LIVE_LIKE, 'Orb of Alchemy': 1, 'Bloodvial of Rithva': 50}), base = baseNamed(E, 'Ring'), storms = E.flatten(base.mods.find(m => m.blood && /Storms/.test(m.tiers[0].val)), 0), life = Object.assign(E.flatten(modNamed(base, '+# to maximum Life'), 4), LOCK), ask = (level, more = {}) => { Object.assign(E.PRICES.byName, more); return E.solvePlan(Object.assign(E.planContext(base, [], [], [storms, life], level, 'normal', 'custom', {basePrice: 5, leftovers: true}), {league: 'challenge'})); };
  { const no = ask(82); assert.equal(no.detail, 'needs_a_forgemark_without_a_price'); } Object.assign(E.PRICES.meta, {'Auric Gold': {source: 'manual', ts: 0}}); const yes = ask(82, {'Auric Gold': 0.5}); assert.equal(yes.ok, true, yes.detail); assert.ok(yes.steps.some(s => s.kind === 'reforge')); assert.ok(yes.steps.filter(s => s.done).every(s => s.position.fractured.length >= 2));
});

test('small rings drawn at random, with Forgemarks and without: the plan costs the least there is, by every item and every step that the rules allow', t => {
  const R = prng(515 + SHIFT); let same = 0, marks = 0, low = 0;
  // (The modifiers that nobody asked for are alike in everything here: the search only counts them, and on a pool this small its averages over ones that differ are off by some per cent, with this goal or without.)
  let far = 0; for (let n = 0; n < 40; n++) {
    const upper = R() < 0.3, tiers = () => R() < 0.5 ? [[1, 100]] : [[20, 40], [1, 100]], mods = ['p0', 'p1', 's0', 's1', ...(R() < 0.6 ? ['s2'] : []), ...(R() < 0.4 ? ['p2'] : [])].map(id => [id, id[0] === 'p' ? 'prefix' : 'suffix', id === 'p0' ? tiers() : [[1, 100]]]), forge = R() < 0.5, wants = [['p0', LOCK], ...(R() < 0.6 ? ['s0'] : []), ...(R() < 0.3 ? ['s1'] : [])];
    const r = ring(mods, wants, {'Orb of Alchemy': 1, 'Fracturing Orb': pick(R, [2, 10]), 'Orb of Annulment': pick(R, [1, 6]), 'Exalted Orb': 1, 'Chaos Orb': 2, ...(forge ? upper ? {'Sanguar Oil': 2} : {'Auric Gold': 3} : {})}, {basePrice: pick(R, [1, 9]), leftovers: R() < 0.5, level: upper ? 30 : 80, ...(wants.length > 2 && R() < 0.5 ? {atLeast: 2} : {})});
    const plan = r.E.solvePlan(r.C, {}), T = exactCraft(r.E, r.C, {most: 6000}); assert.equal(plan.ok, true, `craft ${n}: ${plan.detail}`); if (T.tooLarge) continue; const least = solveExact(r.E, T).cost; far = Math.max(far, Math.abs(plan.expected / least - 1)); assert.ok(Math.abs(plan.expected / least - 1) < 1e-7, `craft ${n}: ${plan.expected}, and ${least} is the least`); assert.ok(plan.steps.filter(s => s.done).every(s => [...s.position.fractured].includes(r.C.targets[0].name)), `craft ${n}`); same++; if (plan.steps.some(s => s.kind === 'reforge')) marks++; if (upper) low++;
  }
  t.diagnostic(`${same} compared, ${marks} with marks, ${low} of a low level; ${far.toExponential(1)} off at most`); assert.ok(same >= 30 && low >= 4, `${same} compared, ${marks} with marks, ${low} of a low level`);
});

test('random crafts with mods to be fractured, played out by the rules: the cost holds, and the checker has nothing against any step or any finished item', t => {
  const markets = Object.values(MARKETS).map((m, k) => { const E = createEngine(); setPrices(E, {...m, ...(k ? {'Auric Gold': 4, 'Incurable Hide': 4, 'Sanguine Iron': 4, 'Raw Bloodstone': 4} : {})}); return E; }), tally = {}; let played = 0;
  for (let n = 0; n < 200 && played < 30; n++) {
    const R = prng(8800 + n + SHIFT), E = pick(R, markets), craft = randomCraft(E, R), lock = Math.floor(R() * craft.targets.length), wants = craft.targets.map((x, i) => i === lock ? Object.assign({}, x, LOCK) : x), start = R() < 0.3 ? randomStart(E, R, craft.base, craft.ilvl, {}) : null, junk = start ? start.mods.filter(m => !wants.some(x => x.id === m.id || x.groups.some(g => m.groups.includes(g)))) : [];
    const C = Object.assign(E.planContext(craft.base, [], junk, wants, craft.ilvl, junk.length ? start.rarity : 'normal', junk.length ? 'finish' : 'custom', {basePrice: pick(R, [1, 5, 40]), leftovers: R() < 0.6, ...(wants.length > 2 ? {atLeast: 2} : {})}), {league: 'challenge'}), what = `craft ${n}: ${craft.base.name}, ${wants.map(x => x.tierLabel + ' ' + x.name + (x.mustFracture ? ' (to be fractured)' : '')).join(' + ')}`;
    const plan = E.solvePlan(C, {maxStates: 4000}); tally[plan.ok ? 'plan' : plan.detail || plan.reason] = (tally[plan.ok ? 'plan' : plan.detail || plan.reason] || 0) + 1; if (!plan.ok) { assert.equal(plan.reason, 'search-limited', `${what}: ${plan.reason} ${plan.detail}`); continue; }
    if (plan.length > 600) continue; const S = plan.solution, policy = E.solverPolicy(S.C, S), rng = E.mulberry(n);
    for (let k = 0; k < 6; k++) { const trial = E.simTrial(S.C, policy, rng, {trace: true, maxActions: 200000}); assert.equal(trial.status, 'completed', `${what}: ${trial.reason}`); assert.deepEqual(bridge.replayTrial(E, S.C, trial), [], what); const {id, tierIdx} = wants[lock]; assert.ok(trial.terminalState.mods.some(m => m.id === id && m.ti <= tierIdx && m.fractured && !m.des), what); }
    const sim = E.solverSimulate(C, S, 300, n, {maxActions: 400000, maxMs: 60000}); assert.equal(sim.completed, sim.trials, what); assert.ok(agreesWithPlan(E, plan, sim).ok, `${what}: ${plan.expected} against ${sim.mean} ± ${sim.standardError}`); played++;
  }
  t.diagnostic(`${played} played; ${JSON.stringify(tally)}`); assert.ok(played >= 30);
});

test('the solver core gives the same answers to the last bit, with the levels of Omen of Whittling and the lower limit too', t => {
  const E = createEngine({core: true}), pair = twin(E); setPrices(E, {...MARKETS.CHEAP_OMENS, 'Omen of Whittling': 20, 'Auric Gold': 4, 'Incurable Hide': 4, 'Sanguine Iron': 4}); let plans = 0, levels = 0;
  for (let n = 0; n < 60 && plans < 14; n++) {
    const R = prng(6400 + n + SHIFT), craft = randomCraft(E, R), lock = Math.floor(R() * craft.targets.length), wants = craft.targets.map((x, i) => i === lock ? Object.assign({}, x, LOCK) : x), C = Object.assign(E.planContext(craft.base, [], [], wants, craft.ilvl, 'normal', 'custom', {basePrice: 40, leftovers: R() < 0.7}), {league: 'challenge'});
    const plan = E.solvePlan(C, {maxStates: 2500, proof: true}); if (!plan.ok) continue; plans++; if (plan.solution.base) levels++; if (plan.proof) { const {least} = E.context.solverProve(plan, plan.proof) || {}; if (least != null) assert.ok(least <= plan.expected * (1 + 1e-9), `craft ${n}: ${least} against ${plan.expected}`); }
  }
  t.diagnostic(`${plans} plans, ${levels} with levels; ${JSON.stringify(pair.tally)}`); assert.deepEqual(pair.wrong, []); assert.ok(plans >= 14 && pair.tally.solved >= 14);
});

test('in the middle of a Reforge: an item whose last chance for a mod that has to be fractured is gone is lost at once, and no card shows an item between two marks', () => {
  const mods = [mod('p0'), mod('p1'), mod('p2'), mod('s0'), mod('s1'), mod('s2')], prices = {'Orb of Alchemy': 1, 'Auric Gold': 3, 'Orb of Annulment': 2, 'Exalted Orb': 1, 'Fracturing Orb': 10};
  const {E, V, C, base} = ring(mods, [['p0', LOCK], ['s0', LOCK]], prices, {basePrice: 7, leftovers: true}), plan = E.solvePlan(C), M = plan.solution.M, X = E.context;
  const at = list => ({rarity: 'rare', mods: list.map(id => /^mark/.test(id) ? X.forgeMark({id: 'gone' + id, type: id.endsWith('p') ? 'prefix' : 'suffix', ti: 0, groups: []}, 'greater', null) : E.sMod(base.mods.find(m => m.id === id.slice(0, 2)), 0, {fractured: id.endsWith('!')}))}), lost = list => E.solverPosition(M, at(list)) === 'dead';
  // Before the Reforge nothing is lost. In the middle of it: the prefix mark has become another prefix, so p0 can't come fractured any more; or p0 is on the item, where no mark can draw it.
  for (const [list, want] of [[['p1', 'markp', 'marks'], false], [['markp', 's0!'], false], [['p0!', 'marks'], false], [['p1!', 'marks'], true], [['p0', 'markp', 's0!'], true], [['p1!', 'p2', 'marks', 's1'], true], [['p0!', 's1!'], true], [['p0!', 's0!', 's1!'], false]]) assert.equal(lost(list), want, list.join());
  // The result that leaves it so says which mod is left out, and never of one that has to be fractured that it is none.
  const marks = E.solverPosition(M, at(['p1!', 'p2', 'marks'])), out = E.solverOutcomes(M, E.solverPosition(M, at(['p2', 'markp', 'marks'])), C.menu.find(a => a.kind === 'reforge')).map(o => [o[1] === 'dead', o[2]]);
  assert.equal(marks, 'dead'); assert.ok(out.some(([dead, why]) => dead && /, and p0 T1 can't be fractured any more$/.test(why)), JSON.stringify(out)); assert.ok(out.some(([dead, why]) => !dead && /^hits p0 T1, fractured$/.test(why)));
  const last = E.solverOutcomes(M, E.solverPosition(M, at(['p1', 'p2', 'marks'])), C.menu.find(a => a.kind === 'reforge')); assert.ok(last.every(o => o[1] === 'dead')); assert.ok(last.some(o => /^hits s0 T1, fractured, and p0 T1 can't be fractured any more$/.test(o[2])), last.map(o => o[2]).join(' | '));
  assert.ok(!last.some(o => /not one that has to be fractured/.test(o[2])));
  // The plan costs what it did, and lists no item with a mark next to a fractured mod but for the Reforge itself, which no card shows.
  near(plan.expected, exact({E, C})); const between = s => s.position.marks && (s.position.fractured.length || s.position.others.prefix.fractured || s.position.others.suffix.fractured);
  assert.deepEqual([...plan.steps].filter(s => !s.done && !s.position.dead && between(s) && s.kind !== 'reforge').map(s => s.item), []); assert.ok(plan.steps.some(s => !s.done && !s.position.dead && between(s)), 'the Reforge goes on through such items');
  const cards = [...V.planCards(plan)]; assert.deepEqual(cards.filter(c => !c.position.dead && between(c)).map(c => V.pvItem(c)), []);
});

test('an item pasted in the middle of a Reforge (no player holds one): the paste box answers, and gives no chances', () => {
  const mods = [mod('p0'), mod('p1'), mod('p2'), mod('s0'), mod('s1'), mod('s2')], {E, V, C, base} = ring(mods, [['p0', LOCK], ['s0', LOCK]], {'Orb of Alchemy': 1, 'Auric Gold': 3, 'Orb of Annulment': 2, 'Exalted Orb': 1, 'Fracturing Orb': 10}, {basePrice: 7, leftovers: true});
  const plan = E.solvePlan(C), S = plan.solution, policy = E.solverPolicy(S.C, S), rng = E.mulberry(3), seen = new Map();
  // Items of played-out crafts with two or more marks left and a mod that an earlier mark of the same Reforge has fractured.
  for (let t = 0; t < 40; t++) { const trial = E.simTrial(S.C, policy, rng, {trace: true}); for (const {state: st} of trial.trace) if (st.mods.filter(m => m.mark).length > 1 && st.mods.some(m => m.fractured && !m.mark)) seen.set(st.mods.map(m => m.id + (m.fractured ? '!' : '')).sort().join(), st); }
  assert.ok(seen.size >= 3, `${seen.size} such items`); const kept = V.planKeep(plan); let told = 0;
  for (const st of seen.values()) { const item = {rarity: st.rarity, mods: st.mods.map(m => m.mark ? {side: m.type, mark: m.mark} : {id: m.id, side: m.type, ti: m.ti, crafted: false, fractured: !!m.fractured})}, said = V.planStepFor(kept, item);
    if (said.kind === 'reforge') { told++; assert.ok(said.marks > 1 && said.results.length === 0, JSON.stringify(plain(said))); } else assert.equal(said.kind, 'restart', JSON.stringify(plain(said))); }
  assert.ok(told >= 1);
});

test('a crafted mod that has to be fractured: the Fracturing Orb\'s card says that nobody has seen the orb lock a crafted mod', () => {
  const ess = mod('p2', {essOnly: true, tiers: [{t: 'T1', ilvl: 1, weight: 0, val: 'p2 T1'}], ess: [{n: 'Essence of the Body', kind: 'r', ti: 0, lvl: 1}]});
  const r = ring(FOUR.concat([ess]), [['p2', LOCK]], {...ALCH, 'Essence of the Body': 1, 'Orb of Annulment': 1}, {basePrice: 7, leftovers: true}), plan = r.E.solvePlan(r.C), orbs = plan.steps.filter(s => s.kind === 'fracture');
  assert.ok(orbs.length && orbs.every(s => [...(s.unconfirmed || [])].includes('fracture_crafted')), JSON.stringify(orbs.map(s => s.unconfirmed)));
  const html = text(r.V.planViewHTML({plan}, {})); assert.match(html, /Not confirmed in game: that a Fracturing Orb can lock a crafted mod \(one from an essence\)\. The plan needs the orb to lock yours\. If the orb can't do that, this plan won't work\./);
  // One that rolls: the plan counts on nothing of the kind.
  const plain = ring(FOUR, [['p0', LOCK]], {...ALCH, 'Orb of Annulment': 2}, {basePrice: 7}), p = plain.E.solvePlan(plain.C); assert.ok(p.steps.some(s => s.kind === 'fracture')); assert.ok(!p.steps.some(s => (s.unconfirmed || []).includes('fracture_crafted'))); assert.doesNotMatch(text(plain.V.planViewHTML({plan: p}, {})), /can lock a crafted mod/);
  // A crafted mod of the starting item that is kept and has to be fractured: the same.
  const kept = ring(FOUR.concat([ess]), [], {'Fracturing Orb': 10}, {keep: [['p2', {crafted: true, ...LOCK}], 'p1', 's0', 's1'], startPrice: 20}), k = kept.E.solvePlan(kept.C); near(k.expected, 100); assert.ok(k.steps.filter(s => s.kind === 'fracture').every(s => (s.unconfirmed || []).includes('fracture_crafted')));
});

test('a mod that has to be fractured and whose tiers are all below a Greater or Perfect Forgemark\'s level: the mark and its Reforge say what they rest on', () => {
  // p0: level 45 at best. s0: 60. A Perfect mark (level 50 and up) gives p0 only if a mod that would be left out comes at its best tier, as the game says of the orbs; a Greater one (35) gives both anyway.
  const mods = [['p0', 'prefix', [[45, 30], [1, 100]]], mod('p1'), mod('p2'), ['s0', 'suffix', [[60, 50], [1, 100]]], mod('s1'), mod('s2')], prices = {'Orb of Alchemy': 1, 'Orb of Annulment': 2, 'Exalted Orb': 1, 'Fracturing Orb': 10};
  const codes = gold => { const r = ring(mods, [['p0', LOCK], ['s0', LOCK]], {...prices, ...gold}, {basePrice: 7, leftovers: true}), plan = r.E.solvePlan(r.C); assert.equal(plan.ok, true, plan.detail); near(plan.expected, exact(r));
    return {plan, V: r.V, on: kind => [...plan.steps].filter(s => s.kind === kind && !s.position.dead).map(s => [...(s.unconfirmed || [])].includes('mark_level'))}; };
  const perfect = codes({'Eternal Gold': 3}), greater = codes({'Auric Gold': 3});
  assert.ok(perfect.on('reforge').some(Boolean) && perfect.on('mark').some(Boolean)); assert.ok(!greater.on('reforge').some(Boolean) && !greater.on('mark').some(Boolean) && greater.on('reforge').length > 0);
  // (Only the marks on p0's side: a Perfect mark gives s0 by the plain text.)
  const sides = [...perfect.plan.steps].filter(s => s.kind === 'mark').map(s => [/prefix|p0 T1/.test(s.step), [...(s.unconfirmed || [])].includes('mark_level')]); assert.ok(sides.some(x => x[0]) && sides.some(x => !x[0]) && sides.every(([prefix, said]) => prefix === said), JSON.stringify(sides));
  assert.match(text(perfect.V.planViewHTML({plan: perfect.plan}, {})), /Not confirmed in game: that a Greater or Perfect Forgemark can turn into a mod whose tiers are all below the mark's level \(35 or 50\)\. The plan takes such a mod to come at its best tier, as the game says of Exalted Orbs\. If the game leaves it out, this mark can't give you the mod you want fractured\. To plan without that mark, type a very high price for its item under My prices\./);
  assert.doesNotMatch(text(greater.V.planViewHTML({plan: greater.plan}, {})), /whose tiers are all below the mark's level/);
  // On a real ring of level 83: the best tier of the Rarity prefix has level 47. Beside a Bloodforged mod only a Forgemark fractures it, and a Perfect one by that reading alone.
  const real = gold => { const E = priced({...MARKETS.CHEAP_OMENS, 'Bloodvial of Rithva': 50, ...gold}), base = baseNamed(E, 'Ring'), rarity = base.mods.find(m => m.name === '#% increased Rarity of Items found' && m.type === 'prefix'), storms = E.flatten(base.mods.find(m => m.blood && /Storms/.test(m.tiers[0].val)), 0);
    assert.deepEqual([...rarity.tiers].map(x => x.ilvl), [47, 29, 10]); const plan = E.solvePlan(Object.assign(E.planContext(base, [], [], [Object.assign(E.flatten(rarity, 0), LOCK), storms], 83, 'normal', 'custom', {basePrice: 5, leftovers: true}), {league: 'challenge'}), {maxStates: 4000});
    assert.equal(plan.ok, true, plan.detail); return [...plan.steps].filter(s => s.kind === 'reforge').some(s => (s.unconfirmed || []).includes('mark_level')); };
  assert.equal(real({'Eternal Gold': 8}), true); assert.equal(real({'Auric Gold': 8}), false);
  // (What the note tells the player to do works: with a very high price for the Perfect mark's currency the plan takes the Greater one, and rests on that reading no more.)
  assert.equal(real({'Eternal Gold': 1e6, 'Auric Gold': 8}), false);
});

test('the sentence that says when to stop reads as one', () => {
  const V = page().context.V, stop = goal => V.planStop({goal}), F = ['Life'];
  assert.equal(stop({wanted: 2, atLeast: 2, must: [], leftovers: false, fractured: F}), 'Stop when every mod you want is on, Life is fractured, and nothing else is on it.');
  assert.equal(stop({wanted: 2, atLeast: 2, must: [], leftovers: true, fractured: F}), 'Stop when every mod you want is on and Life is fractured. Extra mods can stay.');
  assert.equal(stop({wanted: 3, atLeast: 2, must: ['Life'], leftovers: true, fractured: F}), 'Stop when at least 2 of your 3 mods are on, including Life, and Life is fractured. Extra mods can stay.');
  assert.equal(stop({wanted: 3, atLeast: 2, must: ['Life', 'Mana'], leftovers: false, fractured: ['Life', 'Mana']}), 'Stop when at least 2 of your 3 mods are on, including Life and Mana, Life and Mana are fractured, and nothing else is on it.');
});

test('the checker finds an engine that calls an item finished too early', () => {
  const {E, C} = ring(FOUR, [['p0', LOCK], 'p1', 's0', 's1'], ALCH, {basePrice: 7}), S = E.solvePlan(C).solution, trial = E.simTrial(S.C, E.solverPolicy(S.C, S), E.mulberry(3), {trace: true}); assert.deepEqual(bridge.replayTrial(E, S.C, trial), []);
  const cut = {...trial, trace: trial.trace.slice(0, -1)}; assert.deepEqual(bridge.replayTrial(E, S.C, cut).map(f => f.rule).filter(r => !/^goal-/.test(r)), []); assert.ok(bridge.replayTrial(E, S.C, cut).some(f => f.rule === 'goal-not-fractured' || f.rule === 'goal-missing'));
});

test('the cards, the goal line, the copied text and the pasted item say which mod is still to be fractured', async () => {
  const E = priced({'Orb of Alchemy': 1, 'Orb of Annulment': 5, 'Exalted Orb': 1, 'Chaos Orb': 3, 'Fracturing Orb': 10}), V = E.context.V, base = baseNamed(E, 'Ring'), life = modNamed(base, '+# to maximum Life'), mana = modNamed(base, '+# to maximum Mana'), fire = modNamed(base, '+#% to Fire Resistance'), cold = modNamed(base, '+#% to Cold Resistance');
  const C = Object.assign(E.planContext(base, [], [], [Object.assign(E.flatten(life, 7), LOCK), E.flatten(fire, 6)], 82, 'normal', 'custom', {basePrice: 5, leftovers: true}), {league: 'challenge'}); C.recipe = {base: Object.keys(E.BASES).find(id => E.BASES[id] === base)};
  const {plan} = V.planForPage(C, {trials: 5}), lifeName = E.flatten(life, 7).name; assert.equal(plan.ok, true, plan.detail); assert.match(V.planStop(plan), new RegExp(`^Stop when every mod you want is on and .*Life is fractured\\. Extra mods can stay\\.$`)); assert.deepEqual([...plan.goal.fractured], [lifeName]);
  const html = text(V.planViewHTML({plan}, {})); assert.match(html, /to maximum Life \(still to be fractured\)/); assert.match(html, /You need it to lock .*Life\. If it locks another mod, this item can't be finished any more/); assert.match(html, /the wrong mod is fractured/); assert.match(V.planText(plan, 'x'), /still to be fractured/);
  const kept = V.planKeep(plan), about = V.askAbout(C, plan), at = (m, ti, more) => E.sMod(m, ti, more), told = async mods => { const read = V.askRead(itemText(base, {rarity: 'rare', mods}, 82), about); return text(V.askHTML(await V.askPlan(read, about, items => items.map(i => V.planStepFor(kept, i))), about, true)); };
  const four = [at(life, 2), at(fire, 2), at(mana, 5), at(cold, 5)];
  { const said = await told(four); assert.match(said, /Fracturing Orb/); assert.match(said, /Still to be fractured: .*Life\./); assert.match(said, /Yours: .*Life \(T3, still to be fractured/); assert.doesNotMatch(said, /Still to get/); }
  { const said = await told(four.map((m, k) => k ? m : {...m, fractured: true})); assert.match(said, /Finished/); assert.match(said, /Life \(T3, fractured/); }
  { const said = await told(four.map((m, k) => k === 1 ? {...m, fractured: true} : m)); assert.match(said, /Start over/); assert.match(said, /the wrong mod is fractured/); }
});

test('planItem: mustFracture on a target; the recipes have no plan for it, the solver has', () => {
  const E = createEngine(), base = baseNamed(E, 'Ring'), id = Object.keys(E.BASES).find(k => E.BASES[k] === base), life = modNamed(base, '+# to maximum Life'), storms = base.mods.find(m => m.blood), ask = (t, more) => planItem(createEngine(), {baseId: id, targets: [t], basePrice: 5, leftovers: true, prices: {'Orb of Alchemy': 1, 'Fracturing Orb': 10}, solver: {trials: 20, maxMs: 0, simMs: 0}, ...more});
  const got = ask({id: life.id, tier: 7, mustFracture: true}); assert.deepEqual([got.ok, got.reason, got.solver.ok, got.targets[0].mustFracture], [false, 'needs-a-fractured-modifier', true, true]); assert.equal(got.goal.fractured.length, 1); assert.match(got.solver.goalNote, /Fractured on it: /);
  assert.throws(() => ask({id: life.id, tier: 7, mustFracture: 'yes'}), /mustFracture must be a boolean/); assert.throws(() => ask({id: life.id, tier: 7, mustFracture: true, must: false}), /has to be on the item/); assert.throws(() => ask({id: storms.id, mustFracture: true}), /always comes fractured/);
  const C = E.planContext(base, [], [], [Object.assign(E.flatten(life, 7), LOCK)], 82, 'normal', 'custom', {}), res = E.autoSimulate(C, {screenN: 5, finalN: 5}); assert.equal(res.best, null); assert.match(res.reason, /can't aim for a fractured mod/);
  // By value, with the catalysts as the last step: the fractured mod takes the quality like any other.
  const byValue = ask({id: life.id, minValue: 60, mustFracture: true}); assert.equal(byValue.solver.ok, true);
});
