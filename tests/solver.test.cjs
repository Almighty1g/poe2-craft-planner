'use strict';
// The solver (renderer/craft-solver.js): it works out, for every item that can come up in a craft, the step that
// makes the expected total price lowest.
//
// 1. The acceptance example: one ring, three markets, three different plans, each confirmed by simulation.
// 2. The solver's summary of an item against the rule functions: exact when no uncounted modifier is on the item.
// 3. On random crafts the solver's number agrees with the plan played out on full items.
// 4. The solver's plan never costs more than the staged plan it replaces.
// 5. What it says when there is nothing to plan, and what it says about prices.
const test = require('node:test');
const assert = require('node:assert/strict');
const {createEngine, planItem} = require('../engine.cjs');
const {prng, pick} = require('./support/random-crafts.cjs');
const {market, MARKETS} = require('./support/markets.cjs');

// POE2_CHECK_SEED=n runs the random parts on other crafts (used for the verification rounds).
const SHIFT = Number(process.env.POE2_CHECK_SEED || 0) * 1000003;
const engineFor = name => { const E = createEngine(); market(E, name); return E; };
const baseNamed = (E, name) => Object.values(E.BASES).find(b => b.name === name);
const LIFE = '+# to maximum Life', FIRE = '+#% to Fire Resistance', COLD = '+#% to Cold Resistance', MANA = '+# to maximum Mana';
function ringCraft(E, opts = {}) {
  const ring = baseNamed(E, 'Ring'), t = (name, tier) => E.flatten(ring.mods.find(m => m.name === name && !m.des), tier);
  return Object.assign(E.planContext(ring, [], [], [t(LIFE, 2), t(FIRE, 2)], 82, 'normal', 'custom', opts), {league: 'challenge'});
}
// The solver's number and the simulated mean agree when they are within four standard errors plus 2 per cent.
const agrees = (expected, sim) => Math.abs(sim.mean - expected) <= 4 * sim.standardError + 0.02 * expected;

// ---------- 1. the acceptance example ----------

test('one ring, three markets: three different plans, each confirmed by playing it out', () => {
  const seen = {};
  for (const [name, low, high, mustUse, mustNotUse] of [
    ['BUILTIN_LIKE', 200, 270, ['Greater Chaos Orb', 'Omen of Dextral Erasure'], ['Orb of Annulment']],
    ['LIVE_LIKE', 1200, 1700, ['Orb of Annulment', 'Perfect Orb of Augmentation'], ['Omen of Dextral Annulment', 'Omen of Sinistral Annulment', 'Omen of Dextral Erasure', 'Omen of Sinistral Erasure']],
    ['CHEAP_OMENS', 1100, 1500, ['Orb of Annulment', 'Omen of Dextral Annulment'], ['Greater Chaos Orb']],
  ]) {
    const E = engineFor(name), C = ringCraft(E), plan = E.solvePlan(C);
    assert.equal(plan.ok, true, name); assert.equal(plan.reliable, true, `${name}: every price is given`);
    assert.ok(plan.expected > low && plan.expected < high, `${name}: expected ${plan.expected.toFixed(1)} ex`);
    for (const tool of mustUse) assert.ok(plan.tools.includes(tool), `${name} uses ${tool}`);
    for (const tool of mustNotUse) assert.ok(!plan.tools.includes(tool), `${name} does not use ${tool}`);
    const sim = E.solverSimulate(C, plan.solution, 2500, 11);
    assert.equal(sim.completed, sim.trials, `${name}: every trial finishes`);
    assert.ok(agrees(plan.expected, sim), `${name}: solver ${plan.expected.toFixed(1)}, simulated ${sim.mean.toFixed(1)} ± ${sim.standardError.toFixed(1)}`);
    seen[name] = plan.tools.join(' | ');
  }
  assert.equal(new Set(Object.values(seen)).size, 3, 'three markets, three sets of tools');
});

test('with a 5 ex base the same ring is made by starting over, at a small fraction of the repair-only cost', () => {
  const E = engineFor('LIVE_LIKE'), repair = E.solvePlan(ringCraft(E)), C = ringCraft(E, {basePrice: 5}), plan = E.solvePlan(C);
  assert.equal(plan.ok, true);
  assert.ok(plan.expected > 50 && plan.expected < 100, `expected ${plan.expected.toFixed(1)} ex`);
  assert.ok(plan.expected < repair.expected / 10, `${plan.expected.toFixed(1)} against ${repair.expected.toFixed(1)}`);
  assert.ok(plan.tools.includes('a fresh base'));
  assert.equal(plan.priceSources['a fresh base'], 'typed');
  const sim = E.solverSimulate(C, plan.solution, 2500, 12);
  assert.equal(sim.completed, sim.trials);
  assert.ok(agrees(plan.expected, sim), `solver ${plan.expected.toFixed(1)}, simulated ${sim.mean.toFixed(1)} ± ${sim.standardError.toFixed(1)}`);
  assert.ok(sim.counts['base:new'] > 1, 'several bases are used up on the way');
  // A dear base changes nothing: the repair-only plan stays the best.
  const dear = E.solvePlan(ringCraft(E, {basePrice: 5000}));
  assert.ok(Math.abs(dear.expected - repair.expected) < 1e-6); assert.ok(!dear.tools.includes('a fresh base'));
  // The staged plan for this craft at these prices, for comparison (the solver's is a small fraction of it).
  const ring = Object.entries(E.BASES).find(([, b]) => b.name === 'Ring'), id = n => ring[1].mods.find(m => m.name === n && !m.des).id;
  const staged = planItem(E, {baseId: ring[0], targets: [{id: id(LIFE), tier: 2}, {id: id(FIRE), tier: 2}], seed: 7, search: {screenN: 16, finalN: 80, screenMs: 0, finalMs: 0, minTrials: 10}, solver: false});
  assert.ok(staged.budgetExalted > 10 * repair.expected, `staged ${staged.budgetExalted.toFixed(0)} ex, solver ${repair.expected.toFixed(0)} ex`);
});

test('the plan as data: it starts at the starting item, chances add up, and every result leads somewhere', () => {
  const E = engineFor('BUILTIN_LIKE'), plan = E.solvePlan(ringCraft(E)), steps = plan.steps;
  assert.match(steps[0].item, /^Normal: /); assert.equal(steps[0].chance, 1);
  assert.equal(steps[0].toGo, plan.expected);
  const ids = new Set(steps.map(s => s.id));
  for (const s of steps) {
    if (s.done) continue;
    assert.ok(s.step && s.tools.length >= 0 && s.price >= 0, s.item);
    assert.ok(Math.abs(s.results.reduce((n, r) => n + r.chance, 0) - 1) < 1e-9, `${s.item}: chances add up to 1`);
    // What the step costs plus what is still to go afterwards, on average, is what was to go before it.
    const after = s.results.reduce((n, r) => n + r.chance * (r.done ? 0 : plan.solution.V[r.to]), 0);
    assert.ok(Math.abs(s.price + after - s.toGo) < 1e-6 * Math.max(1, s.toGo), `${s.item}: ${s.price} + ${after} = ${s.toGo}`);
    for (const r of s.results) if (r.chance >= 0.2) assert.ok(ids.has(r.to), `${s.item}: a likely result is in the list`);
  }
  assert.ok(steps.some(s => s.done), 'the finished item is in the list');
  assert.equal(JSON.stringify(E.solvePlan(ringCraft(E)).steps), JSON.stringify(steps), 'the same craft gives the same plan');
});

// ---------- 2. the summary against the rule functions ----------

test('the solver\'s summary of an item agrees with the rule functions: same steps allowed, and exactly the same chances when no uncounted modifier is on the item', () => {
  const E = createEngine(), R = prng(771 + SHIFT), bases = Object.values(E.BASES).filter(b => E.weightsKnown(b));
  let compared = 0, exact = 0, withOthers = 0, sumDiff = 0;
  for (let n = 0; n < 160; n++) {
    const base = pick(R, bases), ilvl = pick(R, [35, 50, 64, 82, 82]), side = base.jewel ? 2 : 3;
    const usable = base.mods.filter(m => !m.des && m.tiers.some(t => t.ilvl <= ilvl)), targets = [];
    for (let tries = 0, want = 1 + Math.floor(R() * 4); tries < 30 && targets.length < want; tries++) {
      const m = pick(R, usable);
      if (targets.some(t => t.id === m.id || (t.groups || []).some(g => (m.groups || []).includes(g))) || targets.filter(t => t.type === m.type).length >= side) continue;
      targets.push(E.flatten(m, pick(R, m.tiers.map((t, i) => i).filter(i => m.tiers[i].ilvl <= ilvl))));
    }
    const C = Object.assign(E.planContext(base, [], [], targets, ilvl, 'normal', 'custom', {basePrice: R() < 0.5 ? 5 : null, extraSuffix: R() < 0.15 && E.canSocketAugment(base)}), {league: pick(R, ['challenge', 'standard'])});
    const M = E.solverModel(C), menu = E.craftMenu(C).filter(a => Object.keys(a.ledger).every(k => E.toolAvailable(k, C.league)));
    const fresh = E.solverKey(E.solverPosition(M, {rarity: 'normal', mods: []}));
    let st = E.craftStart(C);
    for (let step = 0; step < 9; step++) {
      const s = E.solverPosition(M, st); if (s === 'dead') break;
      const others = s.j.prefix + s.j.suffix + s.jc.prefix + s.jc.suffix;
      for (const a of menu) {
        if (a.kind === 'chaos' && a.removal === 'whittle') continue;                       // not in the solver: see the limits
        if (a.kind === 'restart' && E.solverKey(s) === fresh) continue;                    // pointless, so not offered
        if (a.kind === 'essence_upgrade' || a.kind === 'essence_replace') {                // only the essence the planner would use for a target
          const t = M.T.find(x => x.id === a.targetId), recipe = t && (a.kind === 'essence_upgrade' ? t.essU : t.essR);
          if (!recipe || recipe.name !== a.essence) continue;
        }
        const refused = E.craftRefusal(C, st, a), model = E.solverOutcomes(M, s, a);
        compared++;
        assert.equal(!!model, !refused, `${base.name}, ${a.kind}${a.orb ? ' ' + a.orb : ''}: rules ${refused || 'allow'}, solver ${model ? 'allows' : 'refuses'} on ${E.solverDescribe(M, s)}`);
        if (refused) continue;
        const real = new Map(), mine = new Map();
        for (const o of E.craftOutcomes(C, st, a)) { const k = E.solverKey(E.solverPosition(M, E.craftResultState(st, o))); real.set(k, (real.get(k) || 0) + o.p); }
        for (const [p, u] of model) { const k = E.solverKey(u); mine.set(k, (mine.get(k) || 0) + p); }
        let diff = 0; for (const k of new Set([...real.keys(), ...mine.keys()])) diff = Math.max(diff, Math.abs((real.get(k) || 0) - (mine.get(k) || 0)));
        if (others) { withOthers++; sumDiff += diff; }
        else { exact++; assert.ok(diff < 1e-9, `${base.name}, ${a.kind}${a.orb ? ' ' + a.orb : ''} on ${E.solverDescribe(M, s)}: chances differ by ${diff}`); }
      }
      const legal = E.legalCraftActions(C, st).filter(a => a.kind !== 'restart' || R() < 0.1); if (!legal.length) break;
      st = E.craftResultState(st, E.craftDraw(C, st, pick(R, legal), R));
    }
  }
  assert.ok(compared > 40000 && exact > 800 && withOthers > 10000, `${compared} compared, ${exact} without and ${withOthers} with uncounted modifiers`);
  // With uncounted modifiers on the item the solver uses an average, so a single item differs; on average by little.
  assert.ok(sumDiff / withOthers < 0.015, `mean difference ${(sumDiff / withOthers).toFixed(4)}`);
});

test('the average the solver uses for uncounted modifiers matches real items on average', () => {
  const E = createEngine(), ring = baseNamed(E, 'Ring');
  const C = Object.assign(E.planContext(ring, [], [], [E.flatten(ring.mods.find(m => m.name === LIFE), 2), E.flatten(ring.mods.find(m => m.name === FIRE), 2)], 82, 'normal', 'custom'), {league: 'challenge'});
  const M = E.solverModel(C), menu = E.craftMenu(C), plain = side => menu.find(a => a.kind === 'exalt' && a.orb === 'exalt' && a.side === side);
  for (const [sides, pred, seed] of [
    [['suffix', 'suffix'], a => a.kind === 'exalt' && a.orb === 'exalt' && a.side === 'suffix', 3],
    [['prefix', 'suffix', 'suffix'], a => a.kind === 'exalt' && a.orb === 'gexalt' && a.side === 'any', 4],
    [['prefix', 'prefix', 'suffix', 'suffix'], a => a.kind === 'chaos' && a.orb === 'chaos' && a.removal === 'any', 5],
  ]) {
    // Many real items with the same summary: their other modifiers are rolled at random.
    const a = menu.find(pred), R = prng(seed), mean = new Map(); let got = 0, key = null, model = null;
    for (let n = 0; n < 6000 && got < 300; n++) {
      let st = {rarity: 'rare', mods: []};
      for (const side of sides) st = E.craftResultState(st, E.craftDraw(C, st, plain(side), R));
      const s = E.solverPosition(M, st);
      if (s === 'dead' || s.t.some(x => x) || s.b.some(x => x) || E.craftRefusal(C, st, a)) continue;
      key = key || E.solverKey(s); if (E.solverKey(s) !== key) continue;
      model = model || E.solverOutcomes(M, s, a);
      for (const o of E.craftOutcomes(C, st, a)) { const k = E.solverKey(E.solverPosition(M, E.craftResultState(st, o))); mean.set(k, (mean.get(k) || 0) + o.p); }
      got++;
    }
    assert.equal(got, 300);
    const mine = new Map(); for (const [p, u] of model) { const k = E.solverKey(u); mine.set(k, (mine.get(k) || 0) + p); }
    for (const [k, p] of mine) {
      const real = (mean.get(k) || 0) / got;
      if (p > 0.01) assert.ok(Math.abs(real - p) / p < 0.04, `${a.kind} on ${sides.join(',')}: model ${p.toFixed(4)}, real items ${real.toFixed(4)}`);
    }
  }
});

// ---------- 3. and 4. random crafts ----------

function randomCraft(E, R) {
  const bases = Object.values(E.BASES).filter(b => E.weightsKnown(b)), base = pick(R, bases), ilvl = pick(R, [44, 64, 75, 82, 82]), side = base.jewel ? 2 : 3;
  const usable = base.mods.filter(m => !m.des && m.tiers.some(t => t.ilvl <= ilvl)), targets = [];
  for (let tries = 0, want = 1 + Math.floor(R() * 3); tries < 30 && targets.length < want; tries++) {
    const m = pick(R, usable);
    if (targets.some(t => t.id === m.id || (t.groups || []).some(g => (m.groups || []).includes(g))) || targets.filter(t => t.type === m.type).length >= side) continue;
    // Not the very rarest tiers, so that the plan can be played out a few hundred times in a test.
    const tiers = m.tiers.map((t, i) => i).filter(i => m.tiers[i].ilvl <= ilvl), from = Math.min(tiers.length - 1, 1 + Math.floor(R() * 3));
    targets.push(E.flatten(m, tiers[from]));
  }
  return {base, ilvl, targets};
}

test('on 30 random crafts in three markets the solver\'s number agrees with the plan played out on full items', () => {
  const R = prng(4242 + SHIFT); let checked = 0, withBase = 0;
  for (let n = 0; n < 30; n++) {
    const name = pick(R, ['BUILTIN_LIKE', 'LIVE_LIKE', 'CHEAP_OMENS']), E = engineFor(name), craft = randomCraft(E, R), basePrice = R() < 0.4 ? pick(R, [1, 5, 40]) : null;
    const C = Object.assign(E.planContext(craft.base, [], [], craft.targets, craft.ilvl, 'normal', 'custom', {basePrice}), {league: pick(R, ['challenge', 'standard'])});
    const plan = E.solvePlan(C), what = `${craft.base.name}, item level ${craft.ilvl}, ${craft.targets.map(t => t.tierLabel + ' ' + t.name).join(' + ')}, ${name}, base price ${basePrice}`;
    assert.equal(plan.ok, true, `${what}: ${plan.reason}`);
    // Dear plans take long to play out: fewer trials for them (the test of agreement allows for the standard error).
    const trials = plan.expected > 3000 ? 250 : 700, sim = E.solverSimulate(C, plan.solution, trials, 100 + n, {maxActions: 400000});
    assert.equal(sim.completed, sim.trials, `${what}: ${JSON.stringify(sim.reasons)}`);
    assert.ok(agrees(plan.expected, sim), `${what}: solver ${plan.expected.toFixed(1)}, simulated ${sim.mean.toFixed(1)} ± ${sim.standardError.toFixed(1)}`);
    checked++; if (basePrice != null) withBase++;
  }
  assert.equal(checked, 30); assert.ok(withBase >= 5);
});

test('the solver\'s plan never costs more than the staged plan for the same craft (16 random crafts, built-in-like prices)', () => {
  const R = prng(9090 + SHIFT), E = engineFor('BUILTIN_LIKE'); let compared = 0, cheaper = 0;
  for (let n = 0; n < 16; n++) {
    const craft = randomCraft(E, R);
    const C = Object.assign(E.planContext(craft.base, [], [], craft.targets, craft.ilvl, 'normal', 'custom'), {league: 'challenge'});
    const what = `${craft.base.name}, item level ${craft.ilvl}, ${craft.targets.map(t => t.tierLabel + ' ' + t.name).join(' + ')}`;
    const plan = E.solvePlan(C); assert.equal(plan.ok, true, what);
    E.resetLedger();
    const staged = E.autoSimulate(C, {screenN: 20, finalN: 120, screenMs: 0, finalMs: 0, minTrials: 20, seed: 50 + n}), best = staged.best;
    if (!best || best.rate < 1) continue;                    // no staged plan that always finishes: nothing to compare with
    compared++;
    // The staged mean is itself an average of 120 trials; its spread is allowed for with a margin of a tenth.
    assert.ok(plan.expected <= best.mean * 1.1, `${what}: solver ${plan.expected.toFixed(1)} ex, staged ${best.mean.toFixed(1)} ex (${best.S.label})`);
    if (plan.expected < best.mean * 0.8) cheaper++;
  }
  assert.ok(compared >= 10, `${compared} crafts compared`);
  assert.ok(cheaper >= compared / 2, `${cheaper} of ${compared} are at least a fifth cheaper`);
});

// ---------- 5. nothing to plan; prices ----------

test('what the solver says when there is nothing to plan', () => {
  const E = engineFor('BUILTIN_LIKE'), ring = baseNamed(E, 'Ring'), flat = (name, tier) => E.flatten(ring.mods.find(m => m.name === name && !m.des), tier);
  const context = (keepers, junk, targets, rarity, opts) => Object.assign(E.planContext(ring, keepers, junk, targets, 82, rarity, 'finish', opts), {league: 'challenge'});
  // Four suffixes on a ring: cannot exist. Said at once, not searched for.
  const suffixes = ring.mods.filter(m => !m.des && m.type === 'suffix').filter((m, i, list) => list.findIndex(x => x.groups.some(g => m.groups.includes(g))) === i).slice(0, 4);
  const four = E.solvePlan(Object.assign(E.planContext(ring, [], [], suffixes.map(m => E.flatten(m, m.tiers.length - 1)), 82, 'normal', 'custom'), {league: 'challenge'}));
  assert.deepEqual([four.ok, four.reason], [false, 'impossible-goal']);
  // A tier above the item's level.
  const high = E.solvePlan(Object.assign(E.planContext(ring, [], [], [flat(FIRE, 0)], 60, 'normal', 'custom'), {league: 'challenge'}));
  assert.deepEqual([high.ok, high.reason, high.detail], [false, 'impossible-goal', 'target_cannot_roll']);
  // An unwanted modifier that is fractured can never be removed: no plan that is certain. With a base price there is one.
  const stuck = [Object.assign(flat(COLD, 3), {fractured: true})];
  const none = E.solvePlan(context([], stuck, [flat(LIFE, 4)], 'rare'));
  assert.deepEqual([none.ok, none.reason], [false, 'no-certain-plan']);
  const again = E.solvePlan(context([], stuck, [flat(LIFE, 4)], 'rare', {basePrice: 5}));
  assert.equal(again.ok, true); assert.match(again.steps[0].step, /start over/);
  // More positions than the limit: nothing is claimed.
  const limited = E.solvePlan(ringCraft(E), {maxStates: 50});
  assert.deepEqual([limited.ok, limited.reason], [false, 'search-limited']);
  // A starting item that is not a legal item.
  const twice = E.solvePlan(context([flat(FIRE, 3), Object.assign(flat(FIRE, 5), {id: flat(FIRE, 5).id})], [], [flat(LIFE, 4)], 'rare'));
  assert.deepEqual([twice.ok, twice.reason], [false, 'invalid-item']);
});

test('a half-finished item: the plan starts from it; an unwanted modifier makes it dearer, and a base price caps the cost', () => {
  const E = engineFor('BUILTIN_LIKE'), ring = baseNamed(E, 'Ring'), flat = (name, tier) => E.flatten(ring.mods.find(m => m.name === name && !m.des), tier);
  const context = (junk, opts) => Object.assign(E.planContext(ring, [flat(LIFE, 2)], junk, [flat(FIRE, 2)], 82, 'rare', 'finish', opts), {league: 'challenge'});
  const scratch = E.solvePlan(ringCraft(E));
  // Rare with the Life modifier on and nothing else: one target is done, so it costs less than a Normal base.
  const clean = E.solvePlan(context([]));
  assert.equal(clean.ok, true); assert.match(clean.steps[0].item, /^Rare: .*Fire Resistance missing; .*maximum Life on$/);
  assert.ok(clean.expected < scratch.expected, `${clean.expected.toFixed(1)} against ${scratch.expected.toFixed(1)} from a Normal base`);
  // The same item with one unwanted suffix: dearer than the clean one. (At these prices it is even dearer than a
  // Normal base, because a Rare item cannot use the cheap steps of a Magic one. The solver says so; it does not assume.)
  const C = context([flat(COLD, 5)]), plan = E.solvePlan(C);
  assert.equal(plan.ok, true); assert.match(plan.steps[0].item, /^Rare: .*Fire Resistance missing; .*maximum Life on; 1 other suffix$/);
  assert.ok(plan.expected > clean.expected, `${plan.expected.toFixed(1)} against ${clean.expected.toFixed(1)} without the unwanted suffix`);
  const sim = E.solverSimulate(C, plan.solution, 1500, 3);
  assert.equal(sim.completed, sim.trials); assert.ok(agrees(plan.expected, sim), `solver ${plan.expected.toFixed(1)}, simulated ${sim.mean.toFixed(1)} ± ${sim.standardError.toFixed(1)}`);
  // With a base price the item is never dearer than a fresh base plus the craft from nothing.
  for (const basePrice of [1, 5, 40]) {
    const priced = E.solvePlan(context([flat(COLD, 5)], {basePrice})), fresh = E.solvePlan(ringCraft(E, {basePrice}));
    assert.ok(priced.expected <= basePrice + fresh.expected + 1e-6, `base ${basePrice}: ${priced.expected.toFixed(1)} against ${basePrice} + ${fresh.expected.toFixed(1)}`);
    assert.ok(priced.expected <= plan.expected + 1e-6 && fresh.expected <= scratch.expected + 1e-6, 'being allowed to start over never makes a craft dearer');
  }
});

test('a tool with no price is left out of the plan and named; asked to guess, the plan says that it is not reliable', () => {
  const E = createEngine();                                        // no price table: ten orbs have a built-in estimate, nothing else has a price
  const plan = E.solvePlan(ringCraft(E));
  assert.equal(plan.ok, true); assert.equal(plan.reliable, true, 'it spends nothing that is only guessed');
  assert.ok(plan.tools.every(n => plan.priceSources[n] === 'builtin'), JSON.stringify(plan.priceSources));
  assert.deepEqual(plan.builtinPrices, plan.tools);
  for (const name of ['Omen of Dextral Annulment', 'Omen of Sinistral Erasure', 'Greater Chaos Orb', 'Perfect Orb of Transmutation', 'Essence of the Body'])
    assert.ok(plan.leftOut.includes(name), `${name} is named as left out`);
  assert.ok(!plan.leftOut.some(n => /Essence of (Ice|Hysteria)/.test(n)), 'an essence that could not give a target is not mentioned');
  assert.ok(!plan.leftOut.includes('Omen of Whittling')); assert.deepEqual([...plan.notModelled], ['Omen of Whittling']);
  const html = E.solverPlanHTML(plan);
  assert.match(html, /Not considered, for lack of a price:<\/b>/); assert.match(html, /Dated prices:<\/b>/); assert.doesNotMatch(html, /Not reliable/);
  // Asked to use guesses, the solver does, and says what that makes of the plan. (An unpriced orb counts as 0 in the
  // engine's ledger, so such a plan can look almost free.)
  const guessing = E.solvePlan(ringCraft(E), {guessed: true});
  assert.equal(guessing.reliable, false); assert.ok(guessing.expected < plan.expected);
  assert.ok(guessing.guessedPrices.length > 0 && guessing.guessedPrices.every(n => guessing.priceSources[n] === 'guess'));
  assert.match(E.solverPlanHTML(guessing), /Not reliable:<\/b> no price is known for/);
  // With a price for everything nothing is left out and nothing is flagged.
  const priced = engineFor('BUILTIN_LIKE'), full = priced.solvePlan(ringCraft(priced));
  assert.equal(full.reliable, true); assert.deepEqual([full.guessedPrices, full.leftOut, full.builtinPrices].map(list => [...list]), [[], [], []]);
  assert.doesNotMatch(priced.solverPlanHTML(full), /Not reliable|Not considered, for lack of a price|Dated prices/);
  assert.match(priced.solverPlanHTML(full), /<b>Not considered:<\/b> Omen of Whittling \(the order search has no model for it yet/);
});

test('which prices decide the plan: the Orb of Annulment at four prices, and the sensitivity list', () => {
  // The same ring with the Orb of Annulment at 220, 100, 30 and 5 ex (everything else built-in-like).
  const at = price => { const E = createEngine(); const table = {...MARKETS.BUILTIN_LIKE, 'Orb of Annulment': price}; require('./support/fixed-prices.cjs').setPrices(E, table); return E.solvePlan(ringCraft(E)); };
  const [dear, hundred, thirty, five] = [220, 100, 30, 5].map(at);
  assert.ok(dear.tools.includes('Greater Chaos Orb') && !dear.tools.includes('Orb of Annulment'), 'at 220 ex: Chaos Orbs, no Annulment');
  assert.ok(five.tools.includes('Orb of Annulment'), 'at 5 ex: Annulments');
  assert.ok(five.expected < thirty.expected && thirty.expected <= hundred.expected && hundred.expected <= dear.expected, 'a cheaper Annulment never makes the craft dearer');
  // The sensitivity list names the Orb of Annulment as a price that changes the plan, and says what the old plan would cost.
  const E = engineFor('BUILTIN_LIKE'), plan = E.solvePlan(ringCraft(E)), list = E.solverSensitivity(plan.solution);
  const annul = list.find(x => x.tool === 'Orb of Annulment');
  assert.ok(annul && annul.factor < 1, 'a cheaper Orb of Annulment changes the plan');
  assert.ok(annul.expectedBestThen < annul.expectedIfPlanKept + 1e-9 && annul.toolsThen.includes('Orb of Annulment'));
  for (const x of list) {
    assert.ok(x.expectedBestThen <= x.expectedIfPlanKept + 1e-6, `${x.tool} x${x.factor}: the new best plan is not dearer than keeping the old one`);
    assert.ok(Math.abs(x.priceThen - x.price * x.factor) < 1e-9);
  }
  // A tool the plan does not use, made ten times dearer, changes nothing, so it is not listed in that direction.
  assert.ok(!list.some(x => x.tool === 'Perfect Exalted Orb' && x.factor > 1));
});

test('planItem carries the solver\'s answer next to the staged plan', () => {
  const E = createEngine(), ring = Object.entries(E.BASES).find(([, b]) => b.name === 'Ring'), id = n => ring[1].mods.find(m => m.name === n && !m.des).id;
  const quick = {screenN: 12, finalN: 60, screenMs: 0, finalMs: 0, minTrials: 10};
  const everything = {...market(createEngine(), 'LIVE_LIKE')};          // a price for every tool, as a plain table
  const ask = {baseId: ring[0], targets: [{id: id(LIFE), tier: 2}, {id: id(FIRE), tier: 2}], seed: 7, search: quick, prices: everything};
  const r = planItem(E, {...ask, basePrice: 5, solver: {trials: 600}});
  assert.equal(r.solver.ok, true); assert.ok(r.solver.expectedExalted > 50 && r.solver.expectedExalted < 100, `${r.solver.expectedExalted}`);
  assert.equal(r.solver.simulated.trials, 600); assert.equal(r.solver.simulated.completed, 600); assert.equal(r.solver.simulated.agrees, true);
  assert.ok(r.solver.tools.includes('a fresh base')); assert.ok(r.solver.steps.length > 3);
  assert.equal(r.solver.reliable, true); assert.deepEqual([...r.solver.leftOut], []);
  assert.equal(r.solverSha256, E.solverSha256);
  assert.ok(r.budgetExalted > 100 * r.solver.expectedExalted, 'the staged plan at these prices costs over a hundred times as much');
  assert.equal(planItem(E, {...ask, solver: false}).solver, undefined);
  assert.deepEqual(planItem(E, {...ask, basePrice: 5, solver: {trials: 600}}).solver, r.solver, 'the same call gives the same answer');
  assert.equal(E.PRICES.loaded, false, 'the price table of the call is gone afterwards');
  // A table without essences: they are left out of the plan and named, and the plan is dearer for it.
  const few = planItem(E, {...ask, prices: MARKETS.LIVE_LIKE, basePrice: 5, solver: {trials: 0}});
  assert.equal(few.solver.reliable, true); assert.equal(few.solver.simulated, null);
  for (const name of ['Essence of the Body', 'Greater Essence of Insulation', 'Omen of Dextral Exaltation']) assert.ok(few.solver.leftOut.includes(name), `${name} is named as left out`);
  assert.ok(!few.solver.leftOut.includes('Omen of Whittling'), 'a tool the solver cannot use anyway is not asked for');
  assert.deepEqual([...few.solver.notModelled], ['Omen of Whittling']);
  assert.ok(!few.solver.tools.some(n => /Essence/.test(n))); assert.ok(few.solver.expectedExalted > 5 * r.solver.expectedExalted);
  const none = planItem(E, {...ask, targets: [{id: id(FIRE), tier: 0}], itemLevel: 60});
  assert.equal(none.reason, 'target-cannot-roll');
});

test('a time limit leaves a plan that finishes for certain, marked as not proven cheapest', () => {
  const E = engineFor('BUILTIN_LIKE'), C = ringCraft(E), G = E.solverGraph(C);
  const full = E.solverSolve(G), cut = E.solverSolve(G, null, {maxRounds: 2});
  assert.equal(full.converged, true); assert.equal(cut.converged, false); assert.equal(cut.certain, true);
  assert.ok(cut.expected >= full.expected - 1e-9 && Number.isFinite(cut.expected), `${cut.expected} against ${full.expected}`);
  const sim = E.solverSimulate(C, cut, 1500, 9);
  assert.equal(sim.completed, sim.trials, 'the unfinished plan still finishes every time');
  assert.ok(agrees(cut.expected, sim), `its cost is known: ${cut.expected.toFixed(1)}, simulated ${sim.mean.toFixed(1)} ± ${sim.standardError.toFixed(1)}`);
});

// ---------- 6. a large craft, limits of time, and the page ----------

const MACE = ['#% increased Physical Damage', 'Adds # to # Physical Damage', '#% increased Physical Damage, +# to Accuracy Rating',
  '#% increased Attack Speed', '#% increased Critical Hit Chance', '+# to Level of all Melee Skills'];
// A two-hand mace of item level 79; tiers[i] is the wanted tier of MACE[i] (1 is the best), 0 leaves it out.
function maceCraft(E, tiers, basePrice) {
  const mace = baseNamed(E, 'Two Hand Mace');
  const targets = MACE.map((name, i) => tiers[i] ? E.flatten(mace.mods.find(m => m.name === name && !m.des), tiers[i] - 1) : null).filter(Boolean);
  return Object.assign(E.planContext(mace, [], [], targets, 79, 'normal', 'custom', {basePrice}), {league: 'challenge'});
}

test('a two-hand mace with six wanted modifiers (three physical prefixes, attack speed, critical chance, +4 melee) is worked out in seconds', () => {
  const E = engineFor('LIVE_LIKE'), C = maceCraft(E, [5, 5, 5, 5, 4, 2], 5), began = Date.now(), plan = E.solvePlan(C), ms = Date.now() - began;
  assert.equal(plan.ok, true); assert.equal(plan.converged, true, 'the plan is proven cheapest');
  assert.ok(plan.positions > 3000 && plan.positions < 40000, `${plan.positions} positions`);
  assert.ok(ms < 45000, `${ms} ms`);                                   // about 3 s on the machine it was written on; a minute would be a defect
  assert.ok(Number.isFinite(plan.expected) && plan.expected > 1000, `${plan.expected} ex`);
  assert.ok(plan.tools.includes('a fresh base'), 'six targets are not repaired on one base when a base costs 5 ex');
  assert.match(plan.steps[0].item, /^Normal: /); assert.equal(plan.steps[0].position.rarity, 'normal');
  assert.deepEqual([...plan.steps[0].position.missing], C.targets.map(t => t.name));
  // The +4 is the second-best tier: the best needs item level 81 and cannot roll on this item at all.
  const melee = baseNamed(E, 'Two Hand Mace').mods.find(m => m.name === MACE[5]);
  assert.ok(melee.tiers[0].ilvl > 79 && melee.tiers[1].ilvl <= 79);
  const best = E.solvePlan(maceCraft(E, [0, 0, 0, 0, 0, 1], 5));
  assert.deepEqual([best.ok, best.reason, best.detail], [false, 'impossible-goal', 'target_cannot_roll']);
  // With the item it is about to be played on: every step of the plan is one the rules allow there.
  const R = prng(17), policy = E.solverPolicy(C, plan.solution); let st = E.craftStart(C), steps = 0;
  for (; steps < 400; steps++) {
    const a = E.nextCraftAction(C, policy, st, {});
    if (a.kind === 'terminal') { assert.equal(a.status, 'completed'); break; }
    assert.equal(E.craftRefusal(C, st, a), null, `step ${steps}: ${a.kind}`);
    st = E.craftResultState(st, E.craftDraw(C, st, a, R));
  }
  assert.ok(steps > 20, `${steps} steps played`);
});

test('three of the mace\'s modifiers: the solver\'s number agrees with the plan played out', () => {
  const E = engineFor('LIVE_LIKE'), C = maceCraft(E, [0, 5, 0, 5, 0, 2], 5), plan = E.solvePlan(C);
  assert.equal(plan.ok, true);
  const sim = E.solverSimulate(C, plan.solution, 2500, 21);
  assert.equal(sim.allFinished, true);
  assert.ok(agrees(plan.expected, sim), `solver ${plan.expected.toFixed(1)}, simulated ${sim.mean.toFixed(1)} ± ${sim.standardError.toFixed(1)}`);
});

test('limits of time: a search or a playing-out that is cut short says so and claims nothing more', () => {
  const E = engineFor('BUILTIN_LIKE'), C = ringCraft(E), plan = E.solvePlan(C);
  // Playing out: with a time limit not every trial is run; with a limit on steps a trial is cut and left out of the mean.
  let tick = 0; const clock = () => (tick += 1);
  const short = E.solverSimulate(C, plan.solution, 5000, 1, {maxMs: 4000, now: clock});
  assert.ok(short.trials > 0 && short.trials < 5000, `${short.trials} trials`); assert.equal(short.asked, 5000); assert.equal(short.allFinished, false);
  const capped = E.solverSimulate(C, plan.solution, 300, 1, {maxActions: 6});
  assert.ok(capped.cut > 0 && capped.completed + capped.cut === 300 && capped.allFinished === false, JSON.stringify(capped.reasons));
  assert.ok(capped.mean < plan.expected, 'the mean of the trials that finished within six steps is too low, and is not offered as a check');
  // The search: no time for the positions means no plan and no claim.
  tick = 0;
  const none = E.solvePlan(C, {maxMs: 1, now: clock});
  assert.deepEqual([none.ok, none.reason, none.detail], [false, 'search-limited', 'time']);
  // Time that runs out between two rounds leaves the plan of the last round: valid, exact, not proven cheapest.
  const G = E.solverGraph(C), full = E.solverSolve(G); tick = 0;
  const cut = E.solverSolve(G, null, {maxMs: 5, now: () => (tick += 2)});
  assert.ok(full.rounds > 3, `${full.rounds} rounds when left alone`);
  assert.deepEqual([cut.rounds, cut.converged, cut.certain], [3, false, true]);
  assert.ok(cut.expected >= full.expected - 1e-9 && Number.isFinite(cut.expected));
  assert.ok(Math.abs(E.solverEvaluate(cut, C.p) - cut.expected) < 1e-9 * cut.expected, 'the cost given for the plan in hand is its exact cost');
  const early = E.solvePlan(C, {maxRounds: 1});
  assert.equal(early.ok, true); assert.equal(early.converged, false);
  assert.match(E.solverPlanHTML(early), /Search cut short:<\/b> this plan finishes for certain and its cost is exact, but a cheaper plan may exist/);
  assert.doesNotMatch(E.solverPlanHTML(plan), /Search cut short/);
});

test('the solver leaves no trace in the staged plan: its price notes and its ledger are untouched', () => {
  const vm = require('node:vm'), E = createEngine(), C = ringCraft(E);          // no price table: most tools are unpriced
  E.resetLedger();
  const before = vm.runInContext('budgetNote()', E.context);
  const plan = E.solvePlan(C, {guessed: true}); E.solverSimulate(C, plan.solution, 50, 1); E.solverSensitivity(plan.solution);
  assert.equal(vm.runInContext('budgetNote()', E.context), before);
  assert.doesNotMatch(before, /No price for/);
});

test('one call for the page: the plan, the plan played out and a block of HTML; it never throws', () => {
  const E = engineFor('BUILTIN_LIKE'), C = ringCraft(E, {basePrice: 5}), page = E.solverForPage(C, {trials: 200});
  assert.equal(page.plan.ok, true); assert.equal(page.sim.allFinished, true);
  assert.match(page.html, /<h4>Order worked out for this craft<\/h4>/);
  assert.match(page.html, /Expected cost about <b>[^<]+<\/b>\. Played out 200 times on full items: about <b>[^<]+<\/b> on average\./);
  assert.match(page.html, /start over on a fresh base/);
  // A craft that cannot be planned gives a block that says why; a broken call gives a block that says so.
  const ring = baseNamed(E, 'Ring'), high = Object.assign(E.planContext(ring, [], [], [E.flatten(ring.mods.find(m => m.name === FIRE), 0)], 60, 'normal', 'custom'), {league: 'challenge'});
  assert.match(E.solverForPage(high).html, /No plan: the wanted item cannot be made as entered\./);
  const broken = E.solverForPage({});
  assert.deepEqual([broken.plan.ok, broken.plan.reason, broken.sim], [false, 'error', null]);
  assert.match(broken.html, /The order could not be worked out \(.+\)\. The plan below is not affected\./);
});

test('the page works the order out after the tested strategies and shows its block with them', async () => {
  const fs = require('node:fs'), path = require('node:path');
  const html = fs.readFileSync(path.resolve(__dirname, '../renderer/index.html'), 'utf8');
  const a = html.indexOf("// The auto-simulator's verdict"), b = html.indexOf('/* ===================== LIVE PRICES', a);
  assert.ok(a >= 0 && b > a);
  assert.match(html, /autoSimHTML\(AUTOSIM\)\+\(SOLVED\?SOLVED\.html:""\)\+html\+/, 'the block is drawn between the tested strategy and its steps');
  assert.ok(html.indexOf('<script src="craft-engine.js"></script>') < html.indexOf('<script src="craft-solver.js"></script>'), 'the solver is loaded after the engine');
  const E = createEngine({extra: html.slice(a, b) + '\nglobalThis.PAGE={planWithSim,state:()=>({AUTOSIM,SOLVED})};'});
  market(E, 'BUILTIN_LIKE');
  const shown = [], out = {style: {}, innerHTML: ''};
  Object.assign(E.context, {out, $: () => null, setTimeout, AbortController,
    renderPlan: steps => { const s = E.context.PAGE.state(); shown.push({strategy: !!s.AUTOSIM, solved: s.SOLVED, steps}); }});
  await E.context.PAGE.planWithSim(ringCraft(E, {basePrice: 5}));
  assert.equal(shown.length, 1); assert.equal(shown[0].strategy, true);
  assert.equal(shown[0].solved.plan.ok, true);
  assert.match(shown[0].solved.html, /Order worked out for this craft/);
  assert.ok(shown[0].solved.plan.expected > 20 && shown[0].solved.plan.expected < 120, `${shown[0].solved.plan.expected}`);
});

test('the same craft under three price tables: each table\'s plan is the cheapest at its own prices', () => {
  const E = engineFor('BUILTIN_LIKE'), C = ringCraft(E), G = E.solverGraph(C), rows = E.solverCompare(G, MARKETS);
  assert.deepEqual([...rows].map(r => r.market), ['BUILTIN_LIKE', 'LIVE_LIKE', 'CHEAP_OMENS']);
  // The same numbers as when each market is loaded into an engine of its own.
  for (const r of rows) {
    const alone = engineFor(r.market), plan = alone.solvePlan(ringCraft(alone));
    assert.ok(Math.abs(plan.expected - r.expected) < 1e-6 * plan.expected, `${r.market}: ${r.expected} against ${plan.expected}`);
    assert.deepEqual([...r.tools].sort(), [...plan.tools].sort());
  }
  assert.equal(new Set(rows.map(r => r.tools.join('|'))).size, 3);
  for (const r of rows) for (const other of rows) {
    assert.ok(other.costOfThisPlanAt[r.market] >= r.expected - 1e-6 * r.expected,
      `at ${r.market} prices the ${other.market} plan costs ${other.costOfThisPlanAt[r.market].toFixed(1)}, the ${r.market} plan ${r.expected.toFixed(1)}`);
  }
  // Keeping to yesterday's plan can be very dear: the built-in-like plan uses the omens that cost over a thousand at live-like prices.
  assert.ok(rows[0].costOfThisPlanAt.LIVE_LIKE > 5 * rows[1].expected, `${rows[0].costOfThisPlanAt.LIVE_LIKE.toFixed(0)} against ${rows[1].expected.toFixed(0)}`);
  // A base price can be one of the things compared.
  const based = E.solverCompare(E.solverGraph(ringCraft(E, {basePrice: 5})), {cheapBase: {'a fresh base': 1}, dearBase: {'a fresh base': 500}});
  assert.ok(based[0].tools.includes('a fresh base') && !based[1].tools.includes('a fresh base'));
  assert.ok(based[0].expected < based[1].expected);
  // Through planItem.
  const ring = Object.entries(E.BASES).find(([, b]) => b.name === 'Ring'), id = n => ring[1].mods.find(m => m.name === n && !m.des).id;
  const r = planItem(E, {baseId: ring[0], targets: [{id: id(LIFE), tier: 2}, {id: id(FIRE), tier: 2}], seed: 7, prices: {...market(createEngine(), 'BUILTIN_LIKE')},
    search: {screenN: 8, finalN: 40, screenMs: 0, finalMs: 0, minTrials: 10}, solver: {trials: 0, compare: MARKETS}});
  assert.deepEqual([...r.solver.compare].map(x => [x.market, Math.round(x.expected)]), [...rows].map(x => [x.market, Math.round(x.expected)]));
  assert.equal(r.solver.compare[0].solution, undefined);
});

test('tools that cost nothing do not break the search: the plan still finishes and its cost is what is really paid', () => {
  const {setPrices} = require('./support/fixed-prices.cjs'), E = createEngine();
  setPrices(E, {...MARKETS.BUILTIN_LIKE, 'Chaos Orb': 0, 'Greater Chaos Orb': 0, 'Perfect Chaos Orb': 0, 'Omen of Dextral Erasure': 0, 'Omen of Sinistral Erasure': 0, 'Orb of Annulment': 0});
  const C = ringCraft(E), plan = E.solvePlan(C);
  assert.equal(plan.ok, true); assert.equal(plan.converged, true);
  assert.ok(plan.expected > 0 && plan.expected < 5, `${plan.expected} ex: only the first step is paid for`);
  const sim = E.solverSimulate(C, plan.solution, 300, 3, {maxActions: 2000000});
  assert.equal(sim.allFinished, true, JSON.stringify(sim.reasons));
  assert.ok(Math.abs(sim.mean - plan.expected) <= 4 * sim.standardError + 0.02 * plan.expected + 1e-9);
});
