'use strict';
// The solver (renderer/craft-solver.js): it works out, for every item that can come up in a craft, the step that
// makes the expected total price lowest.
//
// 1. The acceptance example: one ring, three markets, three different plans, each confirmed by simulation.
// 2. The solver's summary of an item against the rule functions: exact when no uncounted modifier is on the item.
// 3. On random crafts the solver's number agrees with the plan played out on full items.
// 4. The solver's plan never costs more than the staged plan it replaces.
// 5. What it says when there is nothing to plan, and what it says about prices.
// 6. A large craft, limits of time, and the page.  7. Methods players use, as benchmarks.
// 8. A base where one group holds most of the weight.  9. Omen of Greater Exaltation in the search.
const test = require('node:test');
const assert = require('node:assert/strict');
const {createEngine, planItem} = require('../engine.cjs');
const {prng, pick, randomCraft: awkwardCraft, contextOf} = require('./support/random-crafts.cjs');
const {market, MARKETS} = require('./support/markets.cjs');

// POE2_CHECK_SEED=n runs the random parts on other crafts (used for the verification rounds).
const SHIFT = Number(process.env.POE2_CHECK_SEED || 0) * 1000003;
const engineFor = name => { const E = createEngine(); market(E, name); return E; };
const baseNamed = (E, name) => Object.values(E.BASES).find(b => b.name === name);
const LIFE = '+# to maximum Life', FIRE = '+#% to Fire Resistance', COLD = '+#% to Cold Resistance', MANA = '+# to maximum Mana';
const GREATER = 'Omen of Greater Exaltation';
function ringCraft(E, opts = {}) {
  const ring = baseNamed(E, 'Ring'), t = (name, tier) => E.flatten(ring.mods.find(m => m.name === name && !m.des), tier);
  return Object.assign(E.planContext(ring, [], [], [t(LIFE, 2), t(FIRE, 2)], 82, 'normal', 'custom', opts), {league: 'challenge'});
}
// Every playing-out in these tests gets a minute at most. A sound plan needs a few seconds; a broken one could run
// for hours, and then the test should fail ("not every trial finished"), not hang.
const GUARD = {maxMs: 60000};
// How many modifiers of a position are only counted, not named: other modifiers, crafted, desecrated and fractured
// ones among them. Each takes its group out of the pool for later rolls, and the search does not know which group, so
// the chances it lists are exact only for a position without any.
const onlyCounted = s => ['j', 'jc', 'jd', 'jf'].reduce((n, bag) => n + s[bag].prefix + s[bag].suffix, 0);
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
    const sim = E.solverSimulate(C, plan.solution, 2500, 11, GUARD);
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
  const sim = E.solverSimulate(C, plan.solution, 2500, 12, GUARD);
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
  // The position as data says the same as the sentence: every wanted modifier is on, missing or blocked.
  const wanted = [...plan.solution.M.T].map(t => t.name);
  for (const s of steps) {
    const {on, missing, blocked} = s.position;
    assert.deepEqual([...on, ...missing, ...blocked].sort(), [...wanted].sort(), s.item);
    for (const [list, word] of [[on, 'on'], [missing, 'missing'], [blocked, 'blocked']]) for (const name of list) assert.ok(s.item.includes(`${name} ${word}`), `${s.item}: ${name} ${word}`);
    assert.equal(s.item.startsWith(s.position.rarity[0].toUpperCase() + s.position.rarity.slice(1) + ':'), true);
  }
  assert.ok(steps.some(s => s.position.blocked.length > 0), 'a tier that is too low blocks its modifier somewhere in the list');
  assert.equal(JSON.stringify(E.solvePlan(ringCraft(E)).steps), JSON.stringify(steps), 'the same craft gives the same plan');
});

// ---------- 2. the summary against the rule functions ----------

test('the solver\'s summary of an item agrees with the rule functions: same steps allowed, and exactly the same chances when no uncounted modifier is on the item', () => {
  const E = createEngine(), R = prng(771 + SHIFT), bases = Object.values(E.BASES).filter(b => E.weightsKnown(b));
  let compared = 0, exact = 0, withOthers = 0, sumDiff = 0;
  for (let n = 0; n < 160; n++) {
    const base = pick(R, bases), ilvl = pick(R, [35, 50, 64, 82, 82]), side = base.jewel ? 2 : 3;
    const usable = base.mods.filter(m => !m.des && !m.essOnly && m.tiers.some(t => t.ilvl <= ilvl)), targets = [];
    for (let tries = 0, want = 1 + Math.floor(R() * 4); tries < 30 && targets.length < want; tries++) {
      const m = pick(R, usable);
      if (targets.some(t => t.id === m.id || (t.groups || []).some(g => (m.groups || []).includes(g))) || targets.filter(t => t.type === m.type).length >= side) continue;
      targets.push(E.flatten(m, pick(R, m.tiers.map((t, i) => i).filter(i => m.tiers[i].ilvl <= ilvl))));
    }
    const C = Object.assign(E.planContext(base, [], [], targets, ilvl, 'normal', 'custom', {basePrice: R() < 0.5 ? 5 : null, extraSuffix: R() < 0.15 && E.canSocketAugment(base), leftovers: R() < 0.3}),
      {league: pick(R, ['challenge', 'standard'])});
    const M = E.solverModel(C), menu = E.craftMenu(C).filter(a => Object.keys(a.ledger).every(k => E.toolAvailable(k, C.league)));
    const fresh = E.solverKey(E.solverPosition(M, {rarity: 'normal', mods: []}));
    let st = E.craftStart(C);
    for (let step = 0; step < 9; step++) {
      const s = E.solverPosition(M, st); if (s === 'dead') break;
      const others = s.j.prefix + s.j.suffix + s.jc.prefix + s.jc.suffix + s.jf.prefix + s.jf.suffix;
      for (const a of menu) {
        if (a.kind === 'chaos' && a.removal === 'whittle') continue;                       // not in the solver: see the limits
        if (a.kind === 'restart' && E.solverKey(s) === fresh) continue;                    // pointless, so not offered
        // Desecration is offered to a craft that is after a desecrated modifier and has a chance for the reveal; its own test is in section 11.
        if (a.kind === 'desecrate' || a.kind === 'reveal' || (a.kind === 'annul' && a.side === 'des')) continue;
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
  assert.ok(compared > 40000 && exact > 500 && withOthers > 10000, `${compared} compared, ${exact} without and ${withOthers} with uncounted modifiers`);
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
  const usable = base.mods.filter(m => !m.des && !m.essOnly && m.tiers.some(t => t.ilvl <= ilvl)), targets = [];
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
    const trials = plan.expected > 3000 ? 250 : 700, sim = E.solverSimulate(C, plan.solution, trials, 100 + n, {maxActions: 400000, ...GUARD});
    assert.equal(sim.completed, sim.trials, `${what}: ${JSON.stringify(sim.reasons)}`);
    assert.ok(agrees(plan.expected, sim), `${what}: solver ${plan.expected.toFixed(1)}, simulated ${sim.mean.toFixed(1)} ± ${sim.standardError.toFixed(1)}`);
    checked++; if (basePrice != null) withBase++;
  }
  assert.equal(checked, 30); assert.ok(withBase >= 5);
});

test('the solver\'s plan never costs more than the staged plan for the same craft (30 random crafts, built-in-like prices)', () => {
  const R = prng(9090 + SHIFT), E = engineFor('BUILTIN_LIKE'); let compared = 0, cheaper = 0;
  for (let n = 0; n < 30; n++) {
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
  assert.ok(compared >= 18, `${compared} crafts compared`);
  assert.ok(cheaper >= compared / 2, `${cheaper} of ${compared} are at least a fifth cheaper`);
});

test('on random crafts with awkward starting items (120 or more, until 90 of them have a plan and 200 steps were compared exactly) the plan never leaves its own positions and never asks for a step the rules refuse', t => {
  // The starting items come from the generator of the engine comparison: Magic and Rare items with kept, unwanted,
  // fractured, crafted and desecrated modifiers, low item levels, full items, some of them not legal at all.
  // How many of the crafts drawn are too large for the small limit used here, or have no plan, depends on the seed;
  // so crafts are drawn until 90 plans have been played, 200 steps compared exactly, and a craft without a certain
  // plan has been seen.
  const E = engineFor('BUILTIN_LIKE'), tally = {}; let played = 0, exact = 0, drawn = 0;
  for (let n = 0; n < 600 && (n < 120 || played < 90 || exact < 200 || !tally['no-certain-plan']); n++) {
    drawn++;
    const seed = 3000 + n + SHIFT, craft = awkwardCraft(E, seed), R = prng(seed * 7 + 1), C = contextOf(E, craft);
    if (R() < 0.4) C.basePrice = pick(R, [1, 5, 40]);
    const what = `seed ${seed}: ${craft.base}, ${craft.rarity}, kept ${JSON.stringify(craft.keepers)}, unwanted ${JSON.stringify(craft.junk)}, ${craft.targets.length} to add, base price ${C.basePrice}`;
    const plan = E.solvePlan(C, {maxStates: 2500});
    const said = plan.ok ? 'plan' : plan.reason; tally[said] = (tally[said] || 0) + 1;
    if (!plan.ok) { assert.ok(['impossible-goal', 'invalid-item', 'search-limited', 'no-certain-plan'].includes(plan.reason), `${what}: ${plan.reason}`); continue; }
    assert.ok(plan.expected >= 0 && Number.isFinite(plan.expected), what);
    // Played out: every trial ends on the wanted item, or runs into the limit on steps; nothing else.
    const sim = E.solverSimulate(C, plan.solution, 8, seed, {maxActions: 3000, ...GUARD}); played++;
    assert.deepEqual(Object.keys(sim.reasons).filter(r => r !== 'targets_satisfied' && r !== 'action_cap'), [], `${what}: ${JSON.stringify(sim.reasons)}`);
    // One trial step by step: the results the plan lists for the item are the results the rules give
    // (exactly, when the item carries no modifier that the plan only counts).
    const S = plan.solution, M = S.M, policy = E.solverPolicy(C, S); let st = E.craftStart(C);
    for (let step = 0; step < 25; step++) {
      const a = E.nextCraftAction(C, policy, st, {}); if (a.kind === 'terminal') { assert.equal(a.status, 'completed', what); break; }
      assert.equal(E.craftRefusal(C, st, a), null, `${what}, step ${step}: ${a.kind} refused`);
      const s = E.solverPosition(M, st), i = S.index.get(E.solverKey(s)), listed = new Map(), real = new Map();
      for (let k = 0; k < S.choice[i].to.length; k++) listed.set(E.solverKey(S.states[S.choice[i].to[k]]), S.choice[i].p[k]);
      for (const o of E.craftOutcomes(C, st, a)) { const key = E.solverKey(E.solverPosition(M, E.craftResultState(st, o))); real.set(key, (real.get(key) || 0) + o.p); }
      for (const key of real.keys()) assert.ok(listed.has(key), `${what}, step ${step}: the rules give a result the plan does not list`);
      if (s === 'dead' || onlyCounted(s) === 0) {     // (an item that cannot be finished is started over)
        exact++;
        for (const [key, p] of listed) assert.ok(Math.abs(p - (real.get(key) || 0)) < 1e-9, `${what}, step ${step}: chance ${p} against ${real.get(key) || 0}`);
      }
      st = E.craftResultState(st, E.craftDraw(C, st, a, R));
    }
  }
  t.diagnostic(`${drawn} crafts drawn, ${played} plans played, ${exact} steps compared exactly; ${JSON.stringify(tally)}`);
  assert.ok(played >= 90 && exact >= 200, `${drawn} crafts drawn, ${played} plans played, ${exact} steps compared exactly; ${JSON.stringify(tally)}`);
  assert.ok(tally['no-certain-plan'] > 0, JSON.stringify(tally));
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
  // A craft that could only succeed by luck is not offered as a plan. The item holds a desecrated prefix that must
  // stay and an unwanted prefix beside it: every tool that can take the unwanted one can take the other instead,
  // and a desecrated modifier cannot be put back. (With the unwanted modifier on the other side an omen makes the
  // removal safe, and there is a plan.)
  const veiled = E.flatten(ring.mods.find(m => m.des && m.type === 'prefix'), 0);
  const luck = E.solvePlan(context([veiled], [flat(MANA, 5)], [flat(FIRE, 2)], 'rare'));
  assert.deepEqual([luck.ok, luck.reason], [false, 'no-certain-plan']);
  const luckGraph = E.solverGraph(context([veiled], [flat(MANA, 5)], [flat(FIRE, 2)], 'rare'));
  assert.ok(luckGraph.acts[luckGraph.start].length > 0, 'steps exist from the starting item; none of them is safe');
  const sided = context([veiled], [flat(COLD, 5)], [flat(FIRE, 2)], 'rare'), safePlan = E.solvePlan(sided);
  assert.equal(safePlan.ok, true); assert.match(safePlan.steps[0].step, /^Orb of Annulment with Omen of Dextral Annulment$/);
  assert.equal(safePlan.conditional, false, 'the desecrated modifier is already on the item: nothing about it is left open');
  const kept = E.solverSimulate(sided, safePlan.solution, 300, 4, GUARD);
  assert.equal(kept.allFinished, true, JSON.stringify(kept.reasons));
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
  assert.equal(plan.ok, true); assert.match(plan.steps[0].item, /^Rare: .*Fire Resistance missing; .*maximum Life on; \+#% to Cold Resistance still to remove$/);
  assert.ok(plan.expected > clean.expected, `${plan.expected.toFixed(1)} against ${clean.expected.toFixed(1)} without the unwanted suffix`);
  const sim = E.solverSimulate(C, plan.solution, 1500, 3, GUARD);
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
  // (At 30, 100 and 220 ex the plan is the same one, reached by different rounds: equal up to rounding.)
  const notDearer = (a, b) => a.expected <= b.expected * (1 + 1e-12);
  assert.ok(five.expected < thirty.expected && notDearer(thirty, hundred) && notDearer(hundred, dear), 'a cheaper Annulment never makes the craft dearer');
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
  const exactly = {trials: 600, simMs: 0, maxMs: 0};                    // no limits of time: the answer repeats exactly
  const r = planItem(E, {...ask, basePrice: 5, solver: exactly});
  assert.equal(r.solver.ok, true); assert.ok(r.solver.expectedExalted > 50 && r.solver.expectedExalted < 100, `${r.solver.expectedExalted}`);
  assert.equal(r.solver.simulated.trials, 600); assert.equal(r.solver.simulated.completed, 600); assert.equal(r.solver.simulated.agrees, true);
  assert.ok(r.solver.tools.includes('a fresh base')); assert.ok(r.solver.steps.length > 3);
  assert.equal(r.solver.reliable, true); assert.deepEqual([...r.solver.leftOut], []);
  assert.equal(r.solverSha256, E.solverSha256);
  assert.ok(r.budgetExalted > 100 * r.solver.expectedExalted, 'the staged plan at these prices costs over a hundred times as much');
  assert.equal(planItem(E, {...ask, solver: false}).solver, undefined);
  assert.deepEqual(planItem(E, {...ask, basePrice: 5, solver: exactly}).solver, r.solver, 'the same call gives the same answer');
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
  // A fault inside the solver is reported in its own field; the staged plan is returned as before.
  const sound = planItem(E, {...ask, solver: false}), faulty = createEngine();
  faulty.solvePlan = () => { throw new Error('planted fault'); };
  const survived = planItem(faulty, ask);
  assert.deepEqual([survived.solver.ok, survived.solver.reason, survived.solver.detail], [false, 'error', 'planted fault']);
  assert.equal(survived.budgetExalted, sound.budgetExalted); assert.equal(survived.ok, sound.ok);
});

test('a time limit leaves a plan that finishes for certain, marked as not proven cheapest', () => {
  const E = engineFor('BUILTIN_LIKE'), C = ringCraft(E), G = E.solverGraph(C);
  const full = E.solverSolve(G), cut = E.solverSolve(G, null, {maxRounds: 2});
  assert.equal(full.converged, true); assert.equal(cut.converged, false); assert.equal(cut.certain, true);
  assert.ok(cut.expected >= full.expected - 1e-9 && Number.isFinite(cut.expected), `${cut.expected} against ${full.expected}`);
  const sim = E.solverSimulate(C, cut, 1500, 9, GUARD);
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
  const sim = E.solverSimulate(C, plan.solution, 2500, 21, GUARD);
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

test('a plan says what its numbers rest on, and on a base without weights that they are not real', () => {
  const E = engineFor('LIVE_LIKE'), plan = E.solvePlan(ringCraft(E));
  assert.equal(plan.oddsBasis, 'community');
  assert.match(plan.caveats[0], /community weights/);
  assert.ok(plan.tools.includes('Orb of Annulment') && plan.caveats.some(c => /Orb of Annulment removes is assumed to be equally likely/.test(c)));
  assert.ok(plan.tools.some(t => /^(Greater|Perfect) /.test(t)) && plan.caveats.some(c => /Greater or Perfect orb's minimum level/.test(c)));
  assert.ok(!plan.caveats.some(c => /Fracturing Orb|Orb of Alchemy/.test(c)), 'nothing is said about tools the plan does not use');
  assert.match(plan.caveats[plan.caveats.length - 1], /counted, not named/);
  assert.match(E.solverPlanHTML(plan), /The odds use community weights for each modifier tier/);
  // A base whose tiers all carry one placeholder weight.
  const claw = baseNamed(E, 'Claw'); assert.equal(E.weightsKnown(claw), false);
  const prefix = claw.mods.find(m => !m.des && m.type === 'prefix'), C = Object.assign(E.planContext(claw, [], [], [E.flatten(prefix, prefix.tiers.length - 1)], 82, 'normal', 'custom'), {league: 'challenge'});
  const unreal = E.solvePlan(C);
  assert.equal(unreal.ok, true); assert.equal(unreal.oddsBasis, 'placeholder');
  assert.match(unreal.caveats[0], /^No weights are known for Claw: .* Use the steps, not the numbers\.$/);
  assert.match(E.solverPlanHTML(unreal), /<b>⚠ <\/b>No weights are known for Claw/);
});

test('one call for the page: the plan, the plan played out and a block of HTML; it never throws', () => {
  const E = engineFor('BUILTIN_LIKE'), C = ringCraft(E, {basePrice: 5}), page = E.solverForPage(C, {trials: 200});
  assert.equal(page.plan.ok, true); assert.equal(page.sim.allFinished, true);
  assert.match(page.html, /<h4>Order worked out for this craft<\/h4>/);
  // The played-out number comes with its margin and with what the two numbers say about each other.
  assert.match(page.html, /Expected cost about <b>[^<]+<\/b>\. Played out 200 times on full items: <b>[^<]+<\/b> on average, give or take [^<]+ ex\. The expected cost lies (within that margin|(below|above) that margin, but no further than a run of 200 tries can be off by chance)\./);
  assert.equal(page.check.agrees, true); assert.ok(['agrees', 'within-chance'].includes(page.check.verdict));
  assert.ok(Math.abs(page.check.margin - 2 * page.sim.standardError) < 1e-12 && Math.abs(page.check.difference - (page.sim.mean - page.plan.expected)) < 1e-12);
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

// Every step the plan can take from the items it can reach: [{rarity, kind, tools}].
function stepsOf(E, plan) {
  const R = plan.solution, seen = new Set([R.start]), queue = [R.start], out = [];
  while (queue.length) {
    const i = queue.pop(), a = R.choice[i]; if (!a) continue;
    out.push({rarity: R.states[i].r, kind: R.menu[a.m].kind, tools: E.solverTools(R.menu[a.m])});
    for (let k = 0; k < a.to.length; k++) if (!seen.has(a.to[k])) { seen.add(a.to[k]); queue.push(a.to[k]); }
  }
  return out;
}

test('pair 7 of the design: with the Orb of Annulment at 1 ex the plan uses it on Magic items and is cheaper; at 220 ex it uses none there', () => {
  const {setPrices} = require('./support/fixed-prices.cjs');
  const at = price => { const E = createEngine(); setPrices(E, {...MARKETS.BUILTIN_LIKE, 'Orb of Annulment': price}); const plan = E.solvePlan(ringCraft(E)); return {plan, steps: stepsOf(E, plan)}; };
  const cheap = at(1), dear = at(220);
  const onMagic = x => x.steps.filter(s => s.rarity === 'magic' && s.tools.includes('Orb of Annulment')).length;
  assert.ok(onMagic(cheap) > 0, 'at 1 ex a Magic item with the wrong modifier is annulled');
  assert.equal(onMagic(dear), 0, 'at 220 ex no Magic item is annulled');
  assert.ok(cheap.plan.expected < dear.plan.expected / 2, `${cheap.plan.expected.toFixed(1)} against ${dear.plan.expected.toFixed(1)}`);
});

test('pair 4 of the design: an unwanted modifier on the other side than the one to keep is removed without risk; on the same side the first step can cost the keeper, and the craft is dearer', () => {
  const E = engineFor('BUILTIN_LIKE'), ring = baseNamed(E, 'Ring'), flat = (name, tier) => E.flatten(ring.mods.find(m => m.name === name && !m.des), tier);
  const craft = junk => Object.assign(E.planContext(ring, [flat(LIFE, 2)], [junk], [flat(FIRE, 2)], 82, 'rare', 'finish'), {league: 'challenge'});
  const other = E.solvePlan(craft(flat(COLD, 5))), same = E.solvePlan(craft(flat(MANA, 5)));
  assert.equal(other.ok && same.ok, true);
  const loses = plan => plan.steps[0].results.some(r => /loses \+80–99 to maximum Life/.test(r.what));
  assert.equal(loses(other), false, `first step with the unwanted modifier on the other side: ${other.steps[0].step}`);
  assert.equal(loses(same), true, `first step with it on the same side: ${same.steps[0].step}`);
  assert.notEqual(other.steps[0].step, same.steps[0].step);
  assert.ok(same.expected > other.expected, `${same.expected.toFixed(1)} against ${other.expected.toFixed(1)}`);
});

test('the ring near 30 ex for the Orb of Annulment hangs on that price, and at 5 ex the plan costs no more than the tested strategy', () => {
  const {setPrices} = require('./support/fixed-prices.cjs');
  const ringOf = E => Object.entries(E.BASES).find(([, b]) => b.name === 'Ring'), id = (E, n) => ringOf(E)[1].mods.find(m => m.name === n && !m.des).id;
  const table = price => ({...market(createEngine(), 'BUILTIN_LIKE'), 'Orb of Annulment': price});
  const solve = price => { const E = createEngine(); setPrices(E, table(price)); return {E, plan: E.solvePlan(ringCraft(E))}; };
  const thirty = solve(30), list = thirty.E.solverSensitivity(thirty.plan.solution);
  assert.ok(list.some(x => x.tool === 'Orb of Annulment'), 'near 30 ex a change of the Annulment price changes the plan: ' + list.map(x => `${x.tool} x${x.factor}`).join(', '));
  const five = solve(5), E = createEngine();
  const staged = planItem(E, {baseId: ringOf(E)[0], targets: [{id: id(E, LIFE), tier: 2}, {id: id(E, FIRE), tier: 2}], seed: 7, prices: table(5),
    search: {screenN: 40, finalN: 300, screenMs: 0, finalMs: 0, minTrials: 20}, solver: false});
  assert.equal(staged.ok, true);
  assert.ok(five.plan.tools.includes('Orb of Annulment'));
  assert.ok(five.plan.expected <= staged.strategy.meanCostExalted * 1.05, `solver ${five.plan.expected.toFixed(1)} ex, tested strategy ${staged.strategy.meanCostExalted.toFixed(1)} ex`);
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
  const sim = E.solverSimulate(C, plan.solution, 300, 3, {maxActions: 2000000, ...GUARD});
  assert.equal(sim.allFinished, true, JSON.stringify(sim.reasons));
  assert.ok(Math.abs(sim.mean - plan.expected) <= 4 * sim.standardError + 0.02 * plan.expected + 1e-9);
});

test('the exact cost of a plan satisfies its own equations, whichever way the rows are stored', () => {
  // V(position) = price of its step + sum of chance x V(result), with V = 0 on the finished item. Checked directly
  // on the plan in hand after one, three and all rounds, for the full matrix and for sorted rows down to 40 unknowns.
  const E = engineFor('LIVE_LIKE'), ring = baseNamed(E, 'Ring'), names = [LIFE, MANA, FIRE, COLD];
  const C = Object.assign(E.planContext(ring, [], [], names.map(n => E.flatten(ring.mods.find(m => m.name === n && !m.des), 2)), 82, 'normal', 'custom', {basePrice: 5}), {league: 'challenge'});
  // A third way leaves out the items that only owe a modifier (the ones between the two modifiers of a Greater
  // Exaltation, or the four of an Orb of Alchemy) and puts their results in their place; the solver uses that one.
  const G = E.solverGraph(C), N = G.states.length; assert.ok(G.positions > 800 && N > G.positions, `${G.positions} positions, ${N} with the items in between`);
  for (const rounds of [1, 3, 200]) {
    const S = E.solverSolve(G, null, {maxRounds: rounds}), act = i => S.choice[i];
    const full = E.solverExactValues(N, act, S.cost), rows = E.solverExactValues(N, act, S.cost, 40), folded = E.solverExactValues(N, act, S.cost, 0, G.through);
    let worst = 0, apart = 0, live = 0, between = 0;
    for (let i = 0; i < N; i++) {
      const a = S.choice[i]; if (!a) continue; live++; if (G.through[i]) between++;
      for (const V of [full, rows, folded]) {
        let sum = S.cost[a.m]; for (let k = 0; k < a.to.length; k++) sum += a.p[k] * V[a.to[k]];
        worst = Math.max(worst, Math.abs(sum - V[i]) / Math.max(1, Math.abs(V[i])));
      }
      apart = Math.max(apart, Math.abs(full[i] - rows[i]) / Math.max(1, Math.abs(full[i])), Math.abs(full[i] - folded[i]) / Math.max(1, Math.abs(full[i])));
      assert.ok(full[i] > 0 && Number.isFinite(full[i]));
    }
    assert.ok(live > 800 && between > 100, `${live} items with a step, ${between} of them in between`); assert.ok(worst < 1e-8, `after ${rounds} rounds the equations are off by ${worst}`);
    assert.ok(apart < 1e-8, `the three stores differ by ${apart}`);
    assert.ok(Math.abs(full[G.start] - S.expected) <= 1e-9 * S.expected);
  }
});

test('positions that only pass on can be left out of the equations: on random chains, each step with a price, the costs are the same either way', () => {
  // Made-up chains, not crafts: 40 positions, the last three finished. Every other position has one step with a
  // price and two to four results. Some positions are declared to "only pass on" (in a craft: an item that owes a
  // modifier); their results all lie further on, so that passing on always comes to an end.
  const E = createEngine(), R = prng(31 + SHIFT); let folded = 0;
  for (let n = 0; n < 60; n++) {
    const N = 40, acts = [], cost = [], through = new Uint8Array(N);
    for (let i = 0; i < N - 3; i++) {
      if (i > 0 && R() < 0.35) through[i] = 1;
      const k = 2 + Math.floor(R() * 3), to = [], p = [];
      for (let x = 0; x < k; x++) { const j = through[i] ? i + 1 + Math.floor(R() * (N - i - 1)) : Math.floor(R() * N); if (!to.includes(j) && j !== i) { to.push(j); p.push(0.2 + R()); } }
      if (!to.some(j => j > i)) { to.push(i + 1); p.push(1); }                  // every position can get further
      const total = p.reduce((a, b) => a + b, 0);
      acts.push({m: i, to: Int32Array.from(to), p: Float64Array.from(p.map(x => x / total))}); cost.push(through[i] && R() < 0.5 ? 0 : 0.5 + 9 * R());
    }
    const act = i => i < N - 3 ? acts[i] : null;
    const plain = E.solverExactValues(N, act, cost), without = E.solverExactValues(N, act, cost, 0, through), rows = E.solverExactValues(N, act, cost, 5, through);
    for (let i = 0; i < N; i++) {
      assert.ok(Number.isFinite(plain[i]) && plain[i] >= 0, `chain ${n}, position ${i}: ${plain[i]}`);
      assert.ok(Math.abs(plain[i] - without[i]) <= 1e-9 * Math.max(1, plain[i]), `chain ${n}, position ${i}: ${plain[i]} as an unknown, ${without[i]} folded away`);
      assert.ok(Math.abs(plain[i] - rows[i]) <= 1e-9 * Math.max(1, plain[i]), `chain ${n}, position ${i}: ${plain[i]} against ${rows[i]} with sorted rows`);
      if (through[i]) folded++;
    }
  }
  assert.ok(folded > 500, `${folded} positions folded away`);
  // The smallest case, by hand: a step of 1 ex leads to a position that passes on at 5 ex to the finished item.
  const tiny = [{m: 0, to: Int32Array.of(1), p: Float64Array.of(1)}, {m: 1, to: Int32Array.of(2), p: Float64Array.of(1)}];
  assert.deepEqual([...E.solverExactValues(3, i => tiny[i] || null, [1, 5], 0, Uint8Array.of(0, 1, 0))], [6, 5, 0]);
});

// ---------- 7. methods players use, as benchmarks ----------
// A method is a claim to check, never a rule. The solver is not told about it: the test states a craft and prices
// under which the method should pay, and asserts that the plan the solver finds contains it and costs less with it.

test('the isolation trick is found by the solver itself: a Fracturing Orb with unwanted modifiers still on the item, then removals that cannot take the fractured modifier', () => {
  const {setPrices} = require('./support/fixed-prices.cjs'), checker = require('./checker/rules.cjs'), {itemOf, toolsOf, compareAction} = require('./checker/bridge.cjs');
  // Two rare prefixes on a two-hand mace (physical damage T2 and added physical damage T1), the side omens at 2 ex.
  const solve = (over, basePrice) => { const E = createEngine(); setPrices(E, {...MARKETS.CHEAP_OMENS, ...over}); const C = maceCraft(E, [2, 1, 0, 0, 0, 0], basePrice); return {E, C, plan: E.solvePlan(C)}; };
  // Every step the plan can take from the items it can reach.
  const reached = plan => { const R = plan.solution, seen = new Set([R.start]), queue = [R.start], out = [];
    while (queue.length) { const i = queue.pop(), a = R.choice[i]; if (!a) continue; out.push({s: R.states[i], a, step: R.menu[a.m]});
      for (let k = 0; k < a.to.length; k++) if (!seen.has(a.to[k])) { seen.add(a.to[k]); queue.push(a.to[k]); } }
    return out; };
  const unwantedOn = s => s.j.prefix + s.j.suffix + s.jc.prefix + s.jc.suffix + s.jd.prefix + s.jd.suffix + s.b.reduce((a, b) => a + b, 0);

  // With a 5 ex base.
  const {E, C, plan} = solve({}, 5), R = plan.solution, M = R.M, steps = reached(plan);
  assert.equal(plan.ok, true); assert.equal(plan.converged, true);
  // 1. The gamble. The orb locks one modifier at random; on an unwanted one the item can never be finished, and the plan starts over.
  const gambles = steps.filter(x => x.s !== 'dead' && x.step.kind === 'fracture' && unwantedOn(x.s) > 0);
  assert.ok(gambles.length > 0, 'the plan uses a Fracturing Orb while unwanted modifiers are on the item');
  for (const {s, a} of gambles) {
    const wanted = s.t.reduce((n, x) => n + x, 0), all = wanted + unwantedOn(s);
    assert.ok(all >= 4, E.solverDescribe(M, s));
    const bad = [...a.to].findIndex((j, k) => /locks a modifier that has to go/.test(a.why[k]));
    assert.ok(bad >= 0 && Math.abs(a.p[bad] - unwantedOn(s) / all) < 1e-12, `${E.solverDescribe(M, s)}: chance of locking an unwanted modifier ${a.p[bad]}`);
    assert.equal(R.states[a.to[bad]], 'dead'); assert.equal(R.menu[R.choice[a.to[bad]].m].kind, 'restart');
    [...a.to].forEach((j, k) => { if (k !== bad) { assert.match(a.why[k], /^locks /); assert.ok(Math.abs(a.p[k] - 1 / all) < 1e-12); assert.equal(R.states[j].f.reduce((n, x) => n + x, 0), 1); } });
  }
  // 2. After a lucky fracture: a removal that can only reach fractured wanted modifiers never loses one, whatever it removes.
  const isolated = steps.filter(x => { if (x.s === 'dead' || !x.s.f.some(f => f)) return false;
    const side = x.step.kind === 'annul' ? x.step.side : x.step.kind === 'chaos' ? x.step.removal : null; if (!side) return false;
    const reach = side === 'any' ? ['prefix', 'suffix'] : [side];
    return M.T.some((t, k) => x.s.f[k] && reach.includes(t.side)) && !M.T.some((t, k) => x.s.t[k] && !x.s.f[k] && reach.includes(t.side)); });
  assert.ok(isolated.length >= 3, `${isolated.length} such removals in the plan`);
  for (const {a} of isolated) assert.ok(a.why.every(w => /^removes /.test(w)), a.why.join(' ; '));
  // 3. The trick pays: without the Fracturing Orb (priced out of reach) the same craft costs several times as much.
  const without = solve({'Fracturing Orb': 1e6}, 5).plan;
  assert.ok(!without.tools.includes('Fracturing Orb') && without.expected > 3 * plan.expected, `${without.expected.toFixed(0)} ex without the orb, ${plan.expected.toFixed(0)} ex with it`);
  // 4. Without a base price a bad lock cannot be answered by starting over, so no plan that is certain can take the gamble.
  const repair = solve({}, null).plan;
  assert.equal(repair.ok, true);
  assert.equal(reached(repair).filter(x => x.s !== 'dead' && x.step.kind === 'fracture' && unwantedOn(x.s) > 0).length, 0);
  // 5. The plan played out: the solver's number holds on full items.
  const sim = E.solverSimulate(C, R, 400, 31, {maxActions: 2000000, ...GUARD});
  assert.equal(sim.allFinished, true, JSON.stringify(sim.reasons));
  assert.ok(agrees(plan.expected, sim), `solver ${plan.expected.toFixed(0)}, played out ${sim.mean.toFixed(0)} ± ${sim.standardError.toFixed(0)}`);
  assert.ok(sim.counts['orb:fracture'] > 0.5, `${sim.counts['orb:fracture']} Fracturing Orbs per finished item`);

  // The rule the trick rests on, on a real item, by the rule functions and by the independent checker: a fractured
  // prefix and one other prefix; an Orb of Annulment with the prefix omen has one result, and it is the other prefix.
  const mace = baseNamed(E, 'Two Hand Mace'), keep = E.flatten(mace.mods.find(m => m.name === MACE[0] && !m.des), 1), want = E.flatten(mace.mods.find(m => m.name === MACE[1] && !m.des), 0);
  const groups = new Set([...keep.groups, ...want.groups]);
  const other = E.flatten(mace.mods.find(m => !m.des && m.type === 'prefix' && !MACE.includes(m.name) && !m.groups.some(g => groups.has(g))), 0);
  const suffix = E.flatten(mace.mods.find(m => !m.des && m.type === 'suffix' && !MACE.includes(m.name)), 0);
  const item = fractured => Object.assign(E.planContext(mace, [Object.assign({}, keep, fractured ? {fractured: true} : {})], [other, suffix], [want], 79, 'rare', 'finish'), {league: 'challenge'});
  const locked = item(true), loose = item(false), annul = c => E.craftMenu(c).find(a => a.kind === 'annul' && a.side === 'prefix');
  assert.deepEqual([...E.solverTools(annul(locked))].sort(), ['Omen of Sinistral Annulment', 'Orb of Annulment']);
  const certain = E.craftOutcomes(locked, E.craftStart(locked), annul(locked)), risky = E.craftOutcomes(loose, E.craftStart(loose), annul(loose));
  assert.deepEqual([...certain].map(o => [o.p, o.removed.id]), [[1, other.id]], 'with the fracture the omen\'s Annulment can only take the other prefix');
  assert.deepEqual([...risky].map(o => o.p), [0.5, 0.5]); assert.ok(risky.some(o => o.removed.id === keep.id), 'without it the same step takes the wanted prefix half the time');
  for (const c of [locked, loose]) assert.equal(compareAction(E, c, E.craftStart(c), annul(c)).agree, true, 'the independent checker gives the same results');
  const verdict = checker.use(itemOf(E, locked, E.craftStart(locked)), toolsOf(E, annul(locked).ledger, 'annul'), {league: 'challenge'});
  assert.equal(verdict.results.length, 1); assert.equal(verdict.results[0].p, 1); assert.equal(verdict.results[0].removed.id, other.id);
  // And the solver's own summary of that item says the same.
  const model = E.solverModel(locked), listed = E.solverOutcomes(model, E.solverPosition(model, E.craftStart(locked)), annul(locked));
  assert.equal(listed.length, 1); assert.equal(listed[0][0], 1); assert.match(listed[0][2], /^removes /);
});

// ---------- 8. a base where one group holds most of the weight ----------

test('other modifiers on the item never take more out of the pool than is in it (Grasping Mail: one group holds most of the prefix weight)', () => {
  // Found by a random craft: a Rare Grasping Mail with two other prefixes and one prefix slot open. Most of the
  // weight of its prefixes is in one group (the local defences). "The average times the count" took the whole pool
  // away, so the plan said no further prefix could come, and when one did it had no step for the item.
  const E = engineFor('BUILTIN_LIKE'), mail = baseNamed(E, 'Grasping Mail'), prefixes = mail.mods.filter(m => !m.des && m.type === 'prefix');
  const life = mail.mods.find(m => m.name === LIFE && !m.des), suffix = mail.mods.find(m => !m.des && m.type === 'suffix');
  const C = Object.assign(E.planContext(mail, [], [], [E.flatten(life, 4), E.flatten(suffix, suffix.tiers.length - 1)], 70, 'normal', 'custom'), {league: 'challenge'});
  const M = E.solverModel(C), others = prefixes.filter(m => m.id !== life.id && !m.groups.some(g => life.groups.includes(g)));
  const byGroup = {}; for (const m of others) byGroup[m.groups.join('+')] = (byGroup[m.groups.join('+')] || 0) + m.tiers.reduce((n, t) => n + (t.ilvl <= 70 && t.weight > 0 ? t.weight : 0), 0);   // the tiers an item of level 70 can roll
  const weights = Object.values(byGroup), total = weights.reduce((n, w) => n + w, 0);
  assert.ok(Math.max(...weights) > total / 2, `one group holds ${Math.max(...weights)} of ${total}`);
  // The pool that is left: all of it with no other modifier on the item; the plain average with one; and with two
  // or three still something, as long as more groups exist than modifiers on the item.
  const free = k => M.free.prefix[0][k][0];
  assert.ok(Math.abs(free(0) - total) < 1e-9);
  assert.ok(Math.abs(free(1) - weights.reduce((n, w) => n + w * (1 - w / total), 0)) < 1e-9, 'one other modifier: the plain average');
  assert.ok(free(2) > 0 && free(2) < free(1) && free(3) > 0 && free(3) < free(2), `${free(1)}, ${free(2)}, ${free(3)}`);
  assert.ok(total - 2 * (total - free(1)) < 0, 'taking the average away twice would have left less than nothing');
  // On a real item with two other prefixes of different groups the rules let another prefix come, and so does the plan.
  const pickOf = group => others.find(m => m.groups.join('+') === group), names = Object.keys(byGroup).sort((a, b) => byGroup[b] - byGroup[a]);
  const state = {rarity: 'rare', mods: [names[0], names[1]].map(g => { const m = pickOf(g); return E.sMod(E.flatten(m, m.tiers.length - 1), m.tiers.length - 1); })};
  const exalt = E.craftMenu(C).find(a => a.kind === 'exalt' && a.orb === 'exalt' && a.side === 'prefix');
  const real = [...E.craftOutcomes(C, state, exalt)].filter(o => o.added.id !== life.id).reduce((n, o) => n + o.p, 0);
  const listed = E.solverOutcomes(M, E.solverPosition(M, state), exalt).filter(([, , why]) => why === 'another prefix').reduce((n, [p]) => n + p, 0);
  assert.ok(real > 0.3 && listed > 0.3 && Math.abs(real - listed) < 0.15, `the rules: ${real.toFixed(3)}, the plan: ${listed.toFixed(3)}`);
  // And the craft plays out.
  const plan = E.solvePlan(C), sim = E.solverSimulate(C, plan.solution, 400, 7, GUARD);
  assert.equal(plan.ok, true); assert.equal(sim.allFinished, true, JSON.stringify(sim.reasons));
});

test('a Fracturing Orb next to crafted modifiers: four modifiers, two of them crafted, a suffix is locked half the time; and the solver uses the orb with an essence modifier on the item', () => {
  // A step players write down: with Astrid's Creativity an item holds two crafted modifiers; at exactly four
  // modifiers, two prefixes and two suffixes, the orb is said to lock a suffix half the time. That needs crafted
  // modifiers to count as fracturable and all four to be equally likely. The first is the game's own text (the
  // glossary: crafted modifiers "otherwise behave identically to other Modifiers"); the second is an assumption.
  const checker = require('./checker/rules.cjs'), {itemOf, toolsOf, compareAction} = require('./checker/bridge.cjs');
  const E = engineFor('CHEAP_OMENS'), mace = baseNamed(E, 'Two Hand Mace'), flat = (name, tier) => E.flatten(mace.mods.find(m => m.name === name && !m.des), tier);
  const four = [Object.assign(flat(MACE[1], 2), {crafted: true}), flat(MACE[0], 3), Object.assign(flat(MACE[3], 2), {crafted: true}), flat(MACE[4], 3)];
  const C = Object.assign(E.planContext(mace, four, [], [flat(MACE[5], 1)], 79, 'rare', 'finish', {extraCrafted: true}), {league: 'challenge'});
  const start = E.craftStart(C), orb = E.craftMenu(C).find(a => a.kind === 'fracture');
  assert.equal(E.craftRefusal(C, start, orb), null);
  const locks = [...E.craftOutcomes(C, start, orb)];
  assert.deepEqual(locks.map(o => o.p), [0.25, 0.25, 0.25, 0.25]);
  assert.equal(locks.filter(o => o.fractured.type === 'suffix').reduce((n, o) => n + o.p, 0), 0.5);
  assert.equal(locks.filter(o => o.fractured.crafted).length, 2, 'either crafted modifier can be the one locked');
  assert.equal(compareAction(E, C, start, orb).agree, true, 'the independent checker gives the same four results');
  const verdict = checker.use(itemOf(E, C, start), toolsOf(E, orb.ledger, 'fracture'), {league: 'challenge'});
  assert.ok(verdict.assumed.some(a => /a crafted modifier is fracturable like any other/.test(a)) && verdict.assumed.some(a => /equally likely/.test(a)), 'and says what it assumes');
  // The solver: three wanted modifiers of which one comes from an essence, the side omens at 2 ex, a 5 ex base.
  const {setPrices} = require('./support/fixed-prices.cjs');
  const solve = over => { const X = createEngine(); setPrices(X, {...MARKETS.CHEAP_OMENS, ...over}); return {X, craft: maceCraft(X, [2, 3, 0, 3, 0, 0], 5)}; };
  const {X, craft} = solve({}), plan = X.solvePlan(craft), R = plan.solution, M = R.M, seen = new Set([R.start]), queue = [R.start], beside = [];
  while (queue.length) { const i = queue.pop(), a = R.choice[i]; if (!a) continue;
    if (R.states[i] !== 'dead' && R.menu[a.m].kind === 'fracture' && R.states[i].c.some(x => x)) beside.push({s: R.states[i], a});
    for (let k = 0; k < a.to.length; k++) if (!seen.has(a.to[k])) { seen.add(a.to[k]); queue.push(a.to[k]); } }
  assert.ok(beside.length > 0, 'the plan uses the orb on an item that carries an essence modifier');
  for (const {s, a} of beside) {
    const crafted = M.T.findIndex((t, i) => s.c[i]), lock = [...a.to].findIndex(j => R.states[j] !== 'dead' && R.states[j].f[crafted]);
    assert.ok(lock >= 0, 'the essence modifier is one of those the orb can lock');
    const all = s.t.reduce((n, x) => n + x, 0) + s.j.prefix + s.j.suffix + s.b.reduce((n, x) => n + x, 0);
    assert.ok(Math.abs(a.p[lock] - 1 / all) < 1e-12, `one chance in ${all}`);
  }
  assert.ok(plan.caveats.some(c => /A crafted modifier is taken to count as fracturable/.test(c)), 'and the plan says that this is not tested in game');
  const without = (() => { const y = solve({'Fracturing Orb': 1e6}); return y.X.solvePlan(y.craft); })();
  assert.ok(plan.expected <= without.expected + 1e-9, `${plan.expected.toFixed(0)} ex with the orb, ${without.expected.toFixed(0)} ex without`);
});

// ---------- 9. Omen of Greater Exaltation in the search ----------
// One Exalted Orb adds two modifiers. The solver keeps the item in between (it owes one more modifier and has a
// single, forced step) as a position of its own, builds the step from the plain orb's and lists only where it ends.

const modifiersOn = s => s.t.reduce((n, x) => n + x, 0) + s.b.reduce((n, x) => n + x, 0) + ['j', 'jc', 'jd', 'jf'].reduce((n, f) => n + s[f].prefix + s[f].suffix, 0);

test('Omen of Greater Exaltation in the search: its step is the plain Exalted Orb step with one more modifier owed, and the item in between has one forced step', () => {
  const E = engineFor('LIVE_LIKE'), C = ringCraft(E, {basePrice: 5, leftovers: true}), G = E.solverGraph(C), M = G.M, merge = E.context.solverMerge;
  // The step as the graph holds it (made from the plain orb's step) against the step worked out on its own.
  const same = (act, raw, what) => {
    const held = new Map(), direct = new Map();
    for (let k = 0; k < act.to.length; k++) held.set(E.solverKey(G.states[act.to[k]]), act.p[k]);
    for (const [p, u] of merge(raw)) direct.set(E.solverKey(u), p);
    assert.equal(held.size, direct.size, what);
    for (const [key, p] of direct) assert.ok(Math.abs((held.has(key) ? held.get(key) : -1) - p) < 1e-12, `${what}: ${key}`);
  };
  let twice = 0, between = 0, items = 0;
  G.states.forEach((s, i) => {
    if (s === 'dead') { items++; return; }
    const what = E.solverDescribe(M, s);
    if (s.pend > 0) {
      between++; assert.equal(G.through[i], 1, what);
      assert.equal(G.acts[i].length, 1, `${what}: one forced step`); assert.equal(G.menu[G.acts[i][0].m].kind, 'roll');
      same(G.acts[i][0], E.solverOutcomes(M, s, G.menu[G.acts[i][0].m]), what);
      for (const a of G.menu) if (a.kind !== 'roll') assert.equal(E.solverOutcomes(M, s, a), null, `${what}: nothing else, not even starting over`);
      return;
    }
    items++; assert.equal(G.through[i], 0, what);
    if (G.done[i]) return;
    G.menu.forEach((a, m) => {
      if (!a.two) return;
      const act = G.acts[i].find(x => x.m === m), raw = E.solverOutcomes(M, s, a);
      assert.equal(!!act, !!raw, `${what}: ${E.solverStepText(a)}`);
      if (!act) return;
      twice++; same(act, raw, what);
      for (let k = 0; k < act.to.length; k++) { const u = G.states[act.to[k]]; assert.equal(u.pend, 1); assert.equal(u.os, a.side); assert.equal(u.ol, a.minLvl); assert.equal(modifiersOn(u), modifiersOn(s) + 1); }
    });
  });
  assert.ok(twice > 500 && between > 500, `${twice} steps with the omen, ${between} items in between`);
  assert.equal(G.positions, items, 'the positions counted are the items between steps');
  // With two open slots in all but one on each side: allowed without a side omen, refused with either.
  const ring = baseNamed(E, 'Ring'), flat = (name, tier) => E.flatten(ring.mods.find(m => m.name === name && !m.des), tier);
  const st = {rarity: 'rare', mods: [E.sMod(ring.mods.find(m => m.name === MANA && !m.des), 0), E.sMod(ring.mods.find(m => m.name === COLD && !m.des), 0),
    ...[LIFE, FIRE].map(n => { const m = ring.mods.find(x => x.name === n && !x.des); return E.sMod(m, 2); })]};
  const s = E.solverPosition(M, st), two = side => G.menu.find(a => a.two && a.orb === 'exalt' && a.side === side);
  void flat;
  assert.equal(modifiersOn(s), 4);
  assert.ok(E.solverOutcomes(M, s, two('any'))); assert.equal(E.solverOutcomes(M, s, two('prefix')), null); assert.equal(E.solverOutcomes(M, s, two('suffix')), null);
  for (const side of ['any', 'prefix', 'suffix']) assert.equal(!!E.solverOutcomes(M, s, two(side)), !E.craftRefusal(C, st, two(side)), `the rules say the same (${side})`);
});

test('the solver uses Omen of Greater Exaltation where it pays, and the plan played out costs what it says', () => {
  const {setPrices} = require('./support/fixed-prices.cjs');
  // A ring: Mana (prefix) and two resistances (suffixes), other modifiers may stay, a 5 ex base.
  const craft = E => { const ring = baseNamed(E, 'Ring'), t = (name, tier) => E.flatten(ring.mods.find(m => m.name === name && !m.des), tier);
    return Object.assign(E.planContext(ring, [], [], [t(MANA, 7), t(FIRE, 3), t(COLD, 3)], 82, 'normal', 'custom', {basePrice: 5, leftovers: true}), {league: 'challenge'}); };
  const at = price => { const E = createEngine(); setPrices(E, {...MARKETS.LIVE_LIKE, [GREATER]: price}); const C = craft(E); return {E, C, plan: E.solvePlan(C)}; };
  const none = (() => { const E = createEngine(); setPrices(E, MARKETS.LIVE_LIKE); delete E.PRICES.byName[GREATER]; delete E.PRICES.meta[GREATER]; const C = craft(E); return {E, C, plan: E.solvePlan(C)}; })();
  const cheap = at(0.1), usual = at(2), dear = at(400);
  for (const x of [cheap, usual, dear, none]) assert.equal(x.plan.ok, true);
  assert.ok(cheap.plan.tools.includes(GREATER) && usual.plan.tools.includes(GREATER), 'used at 0.1 ex and at 2 ex');
  assert.ok(!dear.plan.tools.includes(GREATER) && !none.plan.tools.includes(GREATER), 'not at 400 ex, and not without a price');
  assert.ok(none.plan.leftOut.includes(GREATER), 'without a price it is named as left out');
  assert.ok(cheap.plan.expected < usual.plan.expected && usual.plan.expected < dear.plan.expected, `${cheap.plan.expected.toFixed(2)} < ${usual.plan.expected.toFixed(2)} < ${dear.plan.expected.toFixed(2)}`);
  assert.ok(Math.abs(dear.plan.expected - none.plan.expected) <= 1e-9 * none.plan.expected, 'a tool that is too dear changes nothing');
  assert.ok(usual.plan.caveats.some(c => /Omen of Greater Exaltation: the plan uses it only when two slots are open/.test(c)), 'the plan says what it assumes about the omen');
  assert.ok(!dear.plan.caveats.some(c => /Greater Exaltation/.test(c)));
  // Played out: the cost agrees, the omen is used, and one orb pays for both modifiers.
  const {E, C, plan} = cheap, sim = E.solverSimulate(C, plan.solution, 4000, 21, GUARD);
  assert.equal(sim.allFinished, true, JSON.stringify(sim.reasons)); assert.ok(agrees(plan.expected, sim), `solver ${plan.expected.toFixed(2)}, played out ${sim.mean.toFixed(2)} ± ${sim.standardError.toFixed(2)}`);
  assert.ok(sim.counts['omen:greater_exalt'] > 0.2, `${sim.counts['omen:greater_exalt']} omens a craft`);
  // Step by step on 300 crafts: every step is one the rules allow; with the omen the item gains exactly two modifiers
  // from one orb; every result the rules give is one the plan lists, with the same chance where the plan counts no
  // modifier without naming it and a chance close to it otherwise (the plan then uses an average of the pool).
  const S = plan.solution, M = S.M, policy = E.solverPolicy(C, S), R = prng(808 + SHIFT); let pairs = 0, exact = 0, worst = 0;
  for (let n = 0; n < 300; n++) {
    let st = E.craftStart(C);
    for (let step = 0; step < 400; step++) {
      const a = E.nextCraftAction(C, policy, st, {}); if (a.kind === 'terminal') { assert.equal(a.status, 'completed'); break; }
      assert.equal(E.craftRefusal(C, st, a), null, `${a.kind} refused`);
      const s = E.solverPosition(M, st), i = S.index.get(E.solverKey(s));
      if (a.two || a.kind === 'roll') {
        const listed = new Map(), real = new Map();
        for (let k = 0; k < S.choice[i].to.length; k++) listed.set(E.solverKey(S.states[S.choice[i].to[k]]), S.choice[i].p[k]);
        for (const o of E.craftOutcomes(C, st, a)) { const key = E.solverKey(E.solverPosition(M, E.craftResultState(st, o))); real.set(key, (real.get(key) || 0) + o.p); }
        for (const key of real.keys()) assert.ok(listed.has(key), 'the rules give a result the plan does not list');
        for (const [key, p] of listed) worst = Math.max(worst, Math.abs(p - (real.get(key) || 0)));
        if (onlyCounted(s) === 0) { exact++; for (const [key, p] of listed) assert.ok(Math.abs(p - (real.get(key) || 0)) < 1e-9, `chance ${p} against ${real.get(key) || 0}`); }
      }
      const before = st.mods.length; st = E.craftResultState(st, E.craftDraw(C, st, a, R));
      if (a.two) {
        assert.equal(st.pending, 1); const next = E.nextCraftAction(C, policy, st, {});
        assert.equal(next.kind, 'roll', 'the second modifier follows at once'); assert.deepEqual(Object.keys(next.ledger), []);
        st = E.craftResultState(st, E.craftDraw(C, st, next, R)); assert.equal(st.mods.length, before + 2); assert.equal('pending' in st, false); pairs++;
      }
    }
  }
  assert.ok(pairs > 50, `${pairs} orbs with the omen, ${exact} steps compared exactly`);
  assert.ok(worst < 0.05, `the largest difference between a listed chance and the rules' is ${worst.toFixed(4)}`);
});

test('a step that adds two or four modifiers lists the items it ends on, never the item in between', () => {
  const {setPrices} = require('./support/fixed-prices.cjs');
  const E = createEngine(); setPrices(E, {...MARKETS.LIVE_LIKE, [GREATER]: 0.1});
  const ring = baseNamed(E, 'Ring'), t = (name, tier) => E.flatten(ring.mods.find(m => m.name === name && !m.des), tier);
  const C = Object.assign(E.planContext(ring, [], [], [t(MANA, 7), t(FIRE, 3), t(COLD, 3)], 82, 'normal', 'custom', {basePrice: 5, leftovers: true}), {league: 'challenge'});
  const plan = E.solvePlan(C, {minChance: 1e-4, max: 400}), S = plan.solution, withOmen = plan.steps.filter(s => !s.done && s.tools.includes(GREATER));
  assert.ok(withOmen.length >= 1, `${withOmen.length} listed items take the omen`);
  for (const s of plan.steps) {
    assert.ok(!(s.position.pending > 0), `${s.item}: an item in the list owes nothing`);
    if (s.done) continue;
    assert.notEqual(s.kind, 'roll');
    assert.ok(Math.abs(s.results.reduce((n, r) => n + r.chance, 0) - 1) < 1e-9, `${s.item}: chances add up to 1`);
    for (const r of s.results) assert.ok(S.states[r.to] === 'dead' || S.states[r.to].pend === 0, `${s.item}: every result is an item between steps`);
    const after = s.results.reduce((n, r) => n + r.chance * (r.done ? 0 : S.V[r.to]), 0);
    assert.ok(Math.abs(s.price + after - s.toGo) < 1e-6 * Math.max(1, s.toGo), `${s.item}: ${s.price} + ${after} = ${s.toGo}`);
  }
  for (const s of withOmen) {
    assert.match(s.step, /^(Greater |Perfect )?Exalted Orb with (Omen of (Sinistral|Dextral) Exaltation and )?Omen of Greater Exaltation$/);
    for (const r of s.results) {
      assert.equal(modifiersOn(S.states[r.to]), modifiersOn(S.states[s.id]) + 2, `${s.item}: two more modifiers after "${r.what}"`);
      assert.match(r.what, /^(hits |another |2 other |a modifier that blocks |2 modifiers that block )/);
      assert.doesNotMatch(r.what, /, then /);
    }
    assert.ok(s.results.some(r => /; /.test(r.what) || /^2 /.test(r.what)), 'a result names both modifiers');
  }
  const html = E.solverPlanHTML(plan);
  assert.match(html, /Omen of Greater Exaltation/); assert.doesNotMatch(html, /still owes|to come/);
  // An Orb of Alchemy on the fresh base, folded the same way: four modifiers, a Rare item, nothing owed.
  const alch = S.acts[S.start].find(x => S.menu[x.m].kind === 'alch'), ends = E.context.solverResults(S, S.start, alch);
  assert.ok(ends.length > 20); assert.ok(Math.abs(ends.reduce((n, [p]) => n + p, 0) - 1) < 1e-9);
  for (const [, j, what] of ends) { const u = S.states[j]; assert.equal(u.pend, 0); assert.equal(u.r, 'rare'); assert.equal(modifiersOn(u), 4, what); }
  assert.ok(ends.some(([, , what]) => /^hits .*; .*other/.test(what)), 'a result reads like "hits …; 2 other prefixes; another suffix"');
});

test('on 40 random crafts a price for Omen of Greater Exaltation never makes the plan dearer; where the plan uses it, the plan played out agrees', t => {
  const {setPrices} = require('./support/fixed-prices.cjs');
  const E = createEngine(), R = prng(6161 + SHIFT); let used = 0, cheaper = 0, both = 0;
  const priced = () => setPrices(E, {...MARKETS.LIVE_LIKE, [GREATER]: 0.5});
  const unpriced = () => { setPrices(E, MARKETS.LIVE_LIKE); delete E.PRICES.byName[GREATER]; delete E.PRICES.meta[GREATER]; };
  for (let n = 0; n < 40; n++) {
    priced();
    const craft = randomCraft(E, R), options = {basePrice: R() < 0.6 ? pick(R, [1, 5, 40]) : null, leftovers: R() < 0.6}, league = pick(R, ['challenge', 'standard']);
    const context = () => Object.assign(E.planContext(craft.base, [], [], craft.targets, craft.ilvl, 'normal', 'custom', options), {league});
    const what = `${craft.base.name}, item level ${craft.ilvl}, ${craft.targets.map(x => x.tierLabel + ' ' + x.name).join(' + ')}, ${JSON.stringify(options)}`;
    const C = context(), withOmen = E.solvePlan(C, {maxStates: 6000});
    if (!withOmen.ok) { assert.equal(withOmen.reason, 'search-limited', `${what}: ${withOmen.reason}`); continue; }
    const usesIt = withOmen.tools.includes(GREATER), sim = usesIt ? E.solverSimulate(C, withOmen.solution, withOmen.expected > 3000 ? 250 : 700, 300 + n, {maxActions: 400000, ...GUARD}) : null;
    if (usesIt) {
      used++; assert.equal(sim.allFinished, true, `${what}: ${JSON.stringify(sim.reasons)}`);
      assert.ok(agrees(withOmen.expected, sim), `${what}: solver ${withOmen.expected.toFixed(1)}, played out ${sim.mean.toFixed(1)} ± ${sim.standardError.toFixed(1)}`);
    }
    unpriced();
    const without = E.solvePlan(context(), {maxStates: 6000});
    assert.equal(without.ok, true, what); both++;
    assert.ok(!without.tools.includes(GREATER) && without.leftOut.includes(GREATER), what);
    assert.ok(withOmen.expected <= without.expected * (1 + 1e-9), `${what}: ${withOmen.expected} with the omen, ${without.expected} without`);
    // A cheaper plan is cheaper because of the omen, and a plan that does not use it costs what the plan without it
    // costs. (A plan can use the omen on an item it hardly ever comes to; the saving is then too small to see.)
    const saves = withOmen.expected < without.expected * (1 - 1e-9);
    if (saves) assert.ok(usesIt, `${what}: cheaper by ${without.expected - withOmen.expected} ex without using the omen`);
    if (!usesIt) assert.ok(Math.abs(withOmen.expected - without.expected) <= 1e-9 * without.expected, `${what}: ${withOmen.expected} without using the omen, ${without.expected} without a price for it`);
    if (saves) cheaper++;
  }
  t.diagnostic(`${both} crafts solved both ways; the omen is used in ${used}, and the plan is cheaper for it in ${cheaper}`);
  assert.ok(both >= 25 && used >= 8 && cheaper >= 8, `${both} crafts solved both ways, the omen used in ${used}, cheaper in ${cheaper}`);
});

test('a method given as a rule: filling two open slots with one orb is within the search, pays at a low omen price, and the plan costs no more than it', () => {
  const {setPrices} = require('./support/fixed-prices.cjs');
  // What players commonly do once the item is Rare with its hard modifier and an essence modifier on it: fill the
  // open slots of one side with Exalted Orbs and that side's omen, two at once with Omen of Greater Exaltation.
  // Here as a rule for every item of one craft. A ring that wants Mana (a prefix) and Fire and Cold Resistance
  // (suffixes), other modifiers may stay, a fresh ring costs 5 ex:
  //   a fresh ring: Orb of Transmutation. A Magic ring with the Mana roll: the Fire essence; any other: start over.
  //   A Rare ring with both: an Exalted Orb with Omen of Dextral Exaltation while a suffix slot is open, and with
  //   Omen of Greater Exaltation as well while two are; suffixes full and no Cold Resistance: start over.
  const solve = omen => {
    const E = createEngine(); setPrices(E, {...MARKETS.LIVE_LIKE, [GREATER]: omen});
    const ring = baseNamed(E, 'Ring'), targets = [[MANA, 7], [FIRE, 3], [COLD, 3]].map(([name, tier]) => E.flatten(ring.mods.find(m => m.name === name && !m.des), tier));
    const C = Object.assign(E.planContext(ring, [], [], targets, 82, 'normal', 'custom', {basePrice: 5, leftovers: true}), {league: 'challenge'});
    return {E, C, plan: E.solvePlan(C), names: targets.map(x => x.name)};
  };
  const method = (names, twoAtOnce) => (item, steps) => {
    const [mana, fire] = names, take = wanted => steps.find(x => wanted(x.step)), startOver = () => take(a => a.kind === 'restart');
    if (item.dead) return startOver();
    if (item.rarity === 'normal') return take(a => a.kind === 'transmute' && a.orb === 'transmute');
    if (item.rarity === 'magic') return item.on.includes(mana) && !item.on.includes(fire) ? take(a => a.kind === 'essence_upgrade' && /Insulation/.test(a.essence)) || startOver() : startOver();
    if (!item.on.includes(mana) || !item.on.includes(fire)) return startOver();
    const suffixes = item.on.filter(name => name !== mana).length + item.blockers.filter(b => b.side === 'suffix').reduce((n, b) => n + b.count, 0) + Object.values(item.others.suffix).reduce((n, x) => n + x, 0);
    if (twoAtOnce && suffixes <= 1) return take(a => a.kind === 'exalt' && a.orb === 'exalt' && a.side === 'suffix' && a.two);
    if (suffixes <= 2) return take(a => a.kind === 'exalt' && a.orb === 'exalt' && a.side === 'suffix' && !a.two);
    return startOver();
  };
  const seen = {};
  for (const omen of [2, 50]) {
    const {E, plan, names} = solve(omen), both = E.solverFollow(plan.solution, method(names, true)), single = E.solverFollow(plan.solution, method(names, false));
    assert.equal(both.ok, true, `the method can be written with the steps the search knows: ${both.reason} ${both.item}`); assert.equal(single.ok, true);
    assert.ok(both.tools.includes(GREATER) && both.tools.includes('Omen of Dextral Exaltation') && !single.tools.includes(GREATER));
    // The plan costs no more than the method, either way.
    assert.ok(plan.expected <= both.expected * (1 + 1e-9) && plan.expected <= single.expected * (1 + 1e-9), `plan ${plan.expected.toFixed(1)}, method ${both.expected.toFixed(1)} and ${single.expected.toFixed(1)}`);
    seen[omen] = {plan: plan.expected, both: both.expected, single: single.expected};
    // The plan itself, given as a rule, costs what the solver says; a rule with no answer, or one that never finishes, is told so.
    const S = plan.solution, own = E.solverFollow(S, (item, steps, id) => steps.find(x => x.act === S.choice[id]));
    assert.equal(own.ok, true); assert.ok(Math.abs(own.expected - plan.expected) <= 1e-9 * plan.expected, `${own.expected} against ${plan.expected}`);
    assert.deepEqual([...own.tools].sort(), [...plan.tools].sort());
    assert.equal(E.solverFollow(S, () => null).reason, 'no-step');
    const circle = E.solverFollow(S, (item, steps) => steps.find(x => item.rarity === 'normal' ? x.step.kind === 'transmute' : x.step.kind === 'restart'));
    assert.equal(circle.ok, false); assert.equal(circle.reason, 'not-certain');
  }
  // The claim itself: at 2 ex for the omen two at once is the cheaper way to follow the method, at 50 ex it is not.
  assert.ok(seen[2].both < seen[2].single, `at 2 ex: ${seen[2].both.toFixed(1)} two at once, ${seen[2].single.toFixed(1)} one at a time`);
  assert.ok(seen[50].both > seen[50].single, `at 50 ex: ${seen[50].both.toFixed(1)} two at once, ${seen[50].single.toFixed(1)} one at a time`);
  assert.ok(Math.abs(seen[2].single - seen[50].single) < 1e-9 * seen[2].single, 'the omen\'s price does not touch the method without it');
  // (The plan is some fifteen times cheaper than this method: it takes either resistance from an essence and does
  // not wait for a rolled Mana. The method is a claim about one step, and that step is in the plan too.)
  assert.ok(seen[2].plan < seen[2].both / 5);
});

// ---------- 10. starting from a bought item ----------
// Players rarely roll the hard modifier themselves: they buy a Magic base that has it, or a base with a fractured
// modifier, and when the craft goes wrong they buy another. With a typed price for "another item like the starting
// one" the search can do the same.

const AGAIN = 'another item like the starting one';
function boughtRing(E, opts, lifeExtra) {
  const ring = baseNamed(E, 'Ring'), t = (name, tier, extra) => Object.assign(E.flatten(ring.mods.find(m => m.name === name && !m.des), tier), extra || {});
  return Object.assign(E.planContext(ring, [t(LIFE, 1, lifeExtra)], [], [t(FIRE, 3), t(COLD, 3)], 82, lifeExtra && lifeExtra.rare ? 'rare' : 'magic', 'finish', opts), {league: 'challenge'});
}

test('a bought Magic ring with the hard modifier: with a price for another one the plan gives a bad item up for it, and costs a fraction of repairing', () => {
  const E = engineFor('LIVE_LIKE');
  const repair = E.solvePlan(boughtRing(E, {})), forty = E.solvePlan(boughtRing(E, {startPrice: 40}));
  assert.equal(repair.ok, true); assert.equal(forty.ok, true);
  assert.ok(!repair.tools.includes(AGAIN) && repair.startOver.boughtAgain === 0 && repair.startOver.note === 'The plan never starts over.');
  assert.ok(forty.tools.includes(AGAIN) && forty.startOver.boughtAgain > 0 && forty.startOver.positions === 0);
  assert.equal(forty.priceSources[AGAIN], 'typed'); assert.equal(forty.reliable, true);
  assert.ok(forty.expected < repair.expected / 10, `${forty.expected.toFixed(1)} ex with another ring at 40 ex, ${repair.expected.toFixed(1)} ex repairing the one ring`);
  assert.match(forty.startOver.note, /another one like the starting item \(40 ex\).*for sale at that price whenever one is needed; the first one is not part of the cost/);
  assert.equal(forty.startOver.startPrice, 40);
  // The step is listed like any other, and leads back to the starting item.
  const again = forty.steps.find(s => s.kind === 'rebuy');
  assert.ok(again, 'an item on which the plan buys again is in the list');
  assert.equal(again.step, 'start over on another item like the starting one'); assert.equal(again.price, 40); assert.deepEqual([...again.tools], [AGAIN]);
  assert.equal(again.results.length, 1); assert.equal(again.results[0].to, forty.solution.start); assert.equal(again.results[0].what, 'the starting item again');
  assert.match(E.solverPlanHTML(forty), /<b>Starting over:<\/b> The plan gives the item up for another one like the starting item/);
  assert.match(E.solverPlanHTML(forty), /<br><b>start over on another item like the starting one<\/b> \(/); assert.doesNotMatch(E.solverPlanHTML(forty), /use <b>start over/);
  // Played out: the cost agrees and items are bought.
  const C = boughtRing(E, {startPrice: 40}), sim = E.solverSimulate(C, forty.solution, 4000, 17, GUARD);
  assert.equal(sim.allFinished, true, JSON.stringify(sim.reasons)); assert.ok(agrees(forty.expected, sim), `solver ${forty.expected.toFixed(1)}, played out ${sim.mean.toFixed(1)} ± ${sim.standardError.toFixed(1)}`);
  assert.ok(sim.counts['base:start'] > 1, `${sim.counts['base:start']} rings bought per craft`);
  // The dearer the ring, the dearer the craft, and never dearer than repairing.
  const costs = [1, 10, 40, 150, 600, 100000].map(price => E.solvePlan(boughtRing(E, {startPrice: price})).expected);
  for (let i = 1; i < costs.length; i++) assert.ok(costs[i - 1] < costs[i] * (1 + 1e-12), `${costs[i - 1]} then ${costs[i]}`);
  assert.ok(costs[0] < 25 && costs[costs.length - 1] <= repair.expected * (1 + 1e-9), costs.map(c => c.toFixed(1)).join(', '));
  assert.ok(Math.abs(costs[costs.length - 1] - repair.expected) < 1e-6 * repair.expected, 'at 100,000 ex the plan repairs');
});

test('two ways to start over: the plan takes the cheaper one for each item, a fresh base or another bought item', () => {
  const E = engineFor('LIVE_LIKE');
  const both = price => E.solvePlan(boughtRing(E, {startPrice: price, basePrice: 5}));
  const cheap = both(1), dear = both(600), onlyFresh = E.solvePlan(boughtRing(E, {basePrice: 5})), onlyBought = E.solvePlan(boughtRing(E, {startPrice: 600}));
  assert.ok(cheap.tools.includes(AGAIN) && !cheap.tools.includes('a fresh base'), 'at 1 ex: always another bought ring');
  assert.ok(!dear.tools.includes(AGAIN) && dear.tools.includes('a fresh base'), 'at 600 ex: a fresh base, and the Life is rolled again');
  assert.ok(dear.expected <= onlyFresh.expected * (1 + 1e-9) && dear.expected <= onlyBought.expected * (1 + 1e-9), 'never dearer than with one way alone');
  assert.ok(Math.abs(dear.expected - onlyFresh.expected) < 1e-9 * dear.expected);
  assert.ok(cheap.startOver.boughtAgain > 0 && cheap.startOver.positions === 0 && dear.startOver.positions > 0 && dear.startOver.boughtAgain === 0);
  // Which price the plan hangs on.
  const mid = both(40), list = E.solverSensitivity(mid.solution);
  assert.ok(list.some(x => x.tool === AGAIN && x.factor > 1), 'a dearer ring changes the plan, and the list says so');
});

test('a base with a fractured modifier, bought again when the craft goes wrong; and what the planner says without a starting item', () => {
  const E = engineFor('LIVE_LIKE');
  // A Rare ring whose only modifier is a fractured Life: the locked modifier comes with every copy.
  const C = boughtRing(E, {startPrice: 60, leftovers: true}, {fractured: true, rare: true}), plan = E.solvePlan(C);
  assert.equal(plan.ok, true); assert.ok(plan.tools.includes(AGAIN));
  const S = plan.solution, start = S.states[S.start];
  assert.equal(start.r, 'rare'); assert.equal(start.f.reduce((n, x) => n + x, 0), 1, 'the starting item has the locked modifier');
  assert.ok(!plan.tools.includes('Fracturing Orb'), 'an item with a fractured modifier takes no Fracturing Orb');
  const sim = E.solverSimulate(C, S, 1500, 23, GUARD);
  assert.equal(sim.allFinished, true, JSON.stringify(sim.reasons)); assert.ok(agrees(plan.expected, sim), `solver ${plan.expected.toFixed(1)}, played out ${sim.mean.toFixed(1)} ± ${sim.standardError.toFixed(1)}`);
  // The step is never offered on the starting item itself, and never when that item cannot be finished.
  const rebuy = S.menu.find(a => a.kind === 'rebuy');
  assert.equal(E.solverOutcomes(S.M, start, rebuy), null);
  const hopeless = boughtRing(E, {startPrice: 60}, {fractured: true, rare: true}); hopeless.start.mods.push(E.sMod(Object.assign(E.flatten(baseNamed(E, 'Ring').mods.find(m => m.name === MANA && !m.des), 0), {fractured: true}), 0));
  const none = E.solvePlan(hopeless);
  assert.equal(none.ok, false, 'another copy of an item with an unwanted locked modifier is no help');
  // planItem: the price needs a starting item, is checked like the base price, and is reported.
  const ring = Object.entries(E.BASES).find(([, b]) => b.name === 'Ring'), id = n => ring[1].mods.find(m => m.name === n && !m.des).id;
  const quick = {screenN: 12, finalN: 60, screenMs: 0, finalMs: 0, minTrials: 10}, everything = {...market(createEngine(), 'LIVE_LIKE')};
  const ask = {baseId: ring[0], targets: [{id: id(FIRE), tier: 3}, {id: id(COLD), tier: 3}], start: {rarity: 'magic', keep: [{id: id(LIFE), tier: 1}]}, seed: 7, search: quick, prices: everything, solver: {trials: 300, simMs: 0, maxMs: 0}};
  const r = planItem(E, {...ask, startPrice: 40});
  assert.equal(r.startPriceExalted, 40); assert.equal(r.solver.ok, true); assert.ok(r.solver.tools.includes(AGAIN)); assert.equal(r.solver.startOver.boughtAgain > 0, true);
  assert.ok(r.solver.expectedExalted > 100 && r.solver.expectedExalted < 250, `${r.solver.expectedExalted}`); assert.equal(r.solver.simulated.agrees, true);
  assert.equal(planItem(E, ask).startPriceExalted, undefined);
  assert.throws(() => planItem(E, {...ask, startPrice: -3}), /startPrice must be a number/);
  assert.throws(() => planItem(E, {...ask, start: null, startPrice: 40}), /startPrice needs a start/);
  assert.equal('startPrice' in E.PRICES, false, 'the engine\'s prices are as they were');
});

test('on random crafts that start from a bought item (until 40 have a plan) the plan plays out cleanly, lists what the rules give, and buys again where that is cheaper', t => {
  const E = engineFor('BUILTIN_LIKE'), tally = {}; let plans = 0, withPurchase = 0, exact = 0, purchases = 0, drawn = 0;
  for (let n = 0; n < 500 && plans < 40; n++) {
    const seed = 8000 + n + SHIFT, craft = awkwardCraft(E, seed), R = prng(seed * 13 + 5);
    if (craft.rarity === 'normal') continue;
    drawn++;
    const C = contextOf(E, craft); C.startPrice = pick(R, [1, 8, 60]); if (R() < 0.3) C.basePrice = pick(R, [1, 5, 40]); if (R() < 0.5) C.leftovers = true;
    const what = `seed ${seed}: ${craft.base}, ${craft.rarity}, kept ${JSON.stringify(craft.keepers)}, unwanted ${JSON.stringify(craft.junk)}, ${craft.targets.length} to add, another costs ${C.startPrice}, base price ${C.basePrice}`;
    const plan = E.solvePlan(C, {maxStates: 2500});
    tally[plan.ok ? 'plan' : plan.reason] = (tally[plan.ok ? 'plan' : plan.reason] || 0) + 1;
    if (!plan.ok) { assert.ok(['impossible-goal', 'invalid-item', 'search-limited', 'no-certain-plan'].includes(plan.reason), `${what}: ${plan.reason}`); continue; }
    plans++; if (plan.tools.includes(AGAIN)) withPurchase++;
    // Never dearer than the same craft without the price.
    const without = contextOf(E, craft); without.basePrice = C.basePrice; without.leftovers = C.leftovers;
    const alone = E.solvePlan(without, {maxStates: 2500});
    if (alone.ok) assert.ok(plan.expected <= alone.expected * (1 + 1e-9) + 1e-9, `${what}: ${plan.expected} with the price, ${alone.expected} without`);
    const sim = E.solverSimulate(C, plan.solution, 8, seed, {maxActions: 3000, ...GUARD});
    assert.deepEqual(Object.keys(sim.reasons).filter(r => r !== 'targets_satisfied' && r !== 'action_cap'), [], `${what}: ${JSON.stringify(sim.reasons)}`);
    // One craft step by step: the results the plan lists are those the rules give; buying again gives the starting item.
    const S = plan.solution, M = S.M, policy = E.solverPolicy(C, S); let st = E.craftStart(C);
    for (let step = 0; step < 40; step++) {
      const a = E.nextCraftAction(C, policy, st, {}); if (a.kind === 'terminal') { assert.equal(a.status, 'completed', what); break; }
      assert.equal(E.craftRefusal(C, st, a), null, `${what}, step ${step}: ${a.kind} refused`);
      const s = E.solverPosition(M, st), i = S.index.get(E.solverKey(s)), listed = new Map(), real = new Map();
      for (let k = 0; k < S.choice[i].to.length; k++) listed.set(E.solverKey(S.states[S.choice[i].to[k]]), S.choice[i].p[k]);
      for (const o of E.craftOutcomes(C, st, a)) { const key = E.solverKey(E.solverPosition(M, E.craftResultState(st, o))); real.set(key, (real.get(key) || 0) + o.p); }
      for (const key of real.keys()) assert.ok(listed.has(key), `${what}, step ${step}: the rules give a result the plan does not list`);
      if (a.kind === 'rebuy') { purchases++; assert.deepEqual([...listed.keys()], [E.solverKey(S.states[S.start])], what); assert.equal(listed.get(E.solverKey(S.states[S.start])), 1); }
      if (s === 'dead' || onlyCounted(s) === 0) { exact++; for (const [key, p] of listed) assert.ok(Math.abs(p - (real.get(key) || 0)) < 1e-9, `${what}, step ${step}: chance ${p} against ${real.get(key) || 0}`); }
      st = E.craftResultState(st, E.craftDraw(C, st, a, R));
    }
  }
  t.diagnostic(`${drawn} crafts drawn, ${plans} plans, ${withPurchase} of them buy again; ${purchases} purchases and ${exact} exact steps in the step-by-step crafts; ${JSON.stringify(tally)}`);
  assert.ok(plans >= 40 && withPurchase >= 15 && purchases >= 5 && exact >= 60, `${drawn} crafts drawn, ${plans} plans, ${withPurchase} buy again, ${purchases} purchases, ${exact} exact steps; ${JSON.stringify(tally)}`);
});

test('an item that has lost a must which cannot be put back is one that cannot be finished, for the plan and for the item in hand alike', () => {
  // Found by the random crafts above (seed 8050): a kept modifier that is crafted and that no essence gives. A
  // removal that takes it ends the craft; the plan said so for the step, but an item in that state was looked up as
  // one the craft could go on with, and the plan had no step for it. That could not happen before there was a way
  // to recover from such an item, because no plan took the risk.
  const E = engineFor('BUILTIN_LIKE'), ring = baseNamed(E, 'Ring'), flat = (m, tier, extra) => Object.assign(E.flatten(m, tier), extra || {});
  const noEssence = ring.mods.find(m => !m.des && m.type === 'suffix' && !(m.ess || []).length && !(m.groups || []).some(g => /Resist/i.test(g)));
  const other = ring.mods.find(m => !m.des && m.type === 'prefix' && m.name === MANA), fire = ring.mods.find(m => m.name === FIRE && !m.des);
  assert.ok(noEssence, 'a ring suffix that no essence gives');
  const craft = opts => Object.assign(E.planContext(ring, [flat(noEssence, 0, {crafted: true})], [flat(other, 4)], [flat(fire, 3)], 82, 'rare', 'finish', opts), {league: 'challenge'});
  const C = craft({startPrice: 20}), plan = E.solvePlan(C), S = plan.solution, M = S.M;
  assert.equal(plan.ok, true);
  assert.equal(M.T.find(t => t.id === noEssence.id).lost, true, 'the model knows the modifier cannot come back');
  // Every removal that can take the kept modifier: the plan's result and the item's own position are the same.
  const start = E.craftStart(C); let taken = 0;
  for (const a of S.menu.filter(x => x.kind === 'annul' || (x.kind === 'chaos' && x.removal !== 'whittle'))) {
    if (E.craftRefusal(C, start, a)) continue;
    const listed = new Map(), real = new Map();
    for (const [p, u] of E.solverOutcomes(M, E.solverPosition(M, start), a)) listed.set(E.solverKey(u), (listed.get(E.solverKey(u)) || 0) + p);
    for (const o of E.craftOutcomes(C, start, a)) {
      const after = E.craftResultState(start, o), key = E.solverKey(E.solverPosition(M, after)); real.set(key, (real.get(key) || 0) + o.p);
      if (o.removed && o.removed.id === noEssence.id) { taken++; assert.equal(E.solverPosition(M, after), 'dead', 'the item without the kept modifier'); }
    }
    assert.deepEqual([...real.keys()].sort(), [...listed.keys()].sort(), E.solverStepText(a));
    for (const [key, p] of real) assert.ok(Math.abs(p - listed.get(key)) < 1e-9, `${E.solverStepText(a)}: ${key}`);
  }
  assert.ok(taken >= 2, `${taken} removals that take the kept modifier`);
  // And the craft plays out: an item that lost the modifier is given up for another one.
  const sim = E.solverSimulate(C, S, 600, 3, GUARD);
  assert.equal(sim.allFinished, true, JSON.stringify(sim.reasons)); assert.ok(agrees(plan.expected, sim), `solver ${plan.expected.toFixed(1)}, played out ${sim.mean.toFixed(1)} ± ${sim.standardError.toFixed(1)}`);
  // Without a price for another item the plan takes no such risk, as before.
  const careful = E.solvePlan(craft({}));
  if (careful.ok) { const again = E.solverSimulate(craft({}), careful.solution, 200, 4, GUARD); assert.equal(again.allFinished, true, JSON.stringify(again.reasons)); }
  // A kept crafted modifier that an essence does give is another matter: it can be put back, so losing it is not the end.
  const life = ring.mods.find(m => m.name === LIFE && !m.des);
  const back = Object.assign(E.planContext(ring, [flat(life, 2, {crafted: true})], [flat(other, 4)], [flat(fire, 3)], 82, 'rare', 'finish', {}), {league: 'challenge'});
  const M2 = E.solverModel(back), kept = M2.T.find(t => t.id === life.id), from = E.craftStart(back), annul = E.craftMenu(back).find(a => a.kind === 'annul' && a.side === 'any');
  assert.ok(kept.essU || kept.essR, 'an essence gives it'); assert.equal(kept.lost, false);
  const without = E.craftResultState(from, E.craftOutcomes(back, from, annul).find(o => o.removed.id === life.id));
  assert.notEqual(E.solverPosition(M2, without), 'dead', 'the item without it can still be finished');
  assert.ok(E.solverOutcomes(M2, E.solverPosition(M2, from), annul).every(([, u]) => u !== 'dead'), 'and no removal of the plan ends the craft');
});

test('a method given as a rule: a bought Magic weapon with the hard modifier, an essence for the second, Exalted Orbs with a side omen, and another weapon on a miss', () => {
  // The start that many players describe for a physical weapon, as a rule for every item: buy a Magic two-hand mace
  // that already has the high "increased Physical Damage" roll; a Greater Essence adds flat physical damage; fill
  // the suffixes one at a time with Exalted Orbs and the suffix omen, hoping for Attack Speed; with the suffixes
  // full and no Attack Speed, or anything else gone wrong, buy another such mace. Other modifiers may stay.
  // (What players do after that, desecrating the last slot, is not in the search yet.)
  for (const price of [5, 30, 200]) {
    const E = engineFor('LIVE_LIKE'), mace = baseNamed(E, 'Two Hand Mace'), t = (name, tier) => E.flatten(mace.mods.find(m => m.name === name && !m.des), tier);
    const phys = t(MACE[0], 1), flat = t(MACE[1], 2), speed = t(MACE[3], 3);
    const C = Object.assign(E.planContext(mace, [phys], [], [flat, speed], 79, 'magic', 'finish', {startPrice: price, leftovers: true}), {league: 'challenge'});
    const plan = E.solvePlan(C); assert.equal(plan.ok, true);
    const method = (item, steps) => {
      const take = wanted => steps.find(x => wanted(x.step)), again = () => take(a => a.kind === 'rebuy');
      if (item.dead || !item.on.includes(phys.name)) return again();
      if (item.rarity === 'magic') return take(a => a.kind === 'essence_upgrade' && /Abrasion/.test(a.essence)) || again();
      if (!item.on.includes(flat.name)) return again();
      const suffixes = item.on.filter(n => n === speed.name).length + item.blockers.filter(b => b.side === 'suffix').reduce((n, b) => n + b.count, 0) + Object.values(item.others.suffix).reduce((n, x) => n + x, 0);
      return suffixes < 3 ? take(a => a.kind === 'exalt' && a.orb === 'exalt' && a.side === 'suffix' && !a.two) : again();
    };
    const followed = E.solverFollow(plan.solution, method);
    assert.equal(followed.ok, true, `the method can be written with the steps the search knows: ${followed.reason} ${followed.item}`);
    assert.deepEqual([...followed.tools], ['Exalted Orb', 'Greater Essence of Abrasion', 'Omen of Dextral Exaltation', AGAIN]);
    assert.ok(plan.expected <= followed.expected * (1 + 1e-9), `another mace at ${price} ex: plan ${plan.expected.toFixed(1)}, method ${followed.expected.toFixed(1)}`);
    assert.ok(plan.expected < followed.expected * 0.7, 'and the plan is a good deal cheaper: it is pickier about when to buy again');
    assert.ok(plan.tools.includes(AGAIN) && plan.tools.includes('Greater Essence of Abrasion'), 'the plan uses the same start');
  }
});

// ---------- 11. desecration in the search ----------
// What the Well of Souls offers is not published, so the planner has no chance of its own for a reveal. With a
// chance typed by the user (desChance: that one reveal offers the desecrated modifier asked for) the bone, the
// reveal and Omen of Light are steps of the search like any other. Without one the plan stops before the bone,
// leaves the slot open that the bone needs, and says what a try costs.

const BONE = 'Preserved Collarbone', NECRO = 'Omen of Dextral Necromancy', LIGHT = 'Omen of Light', ECHOES = 'Omen of Abyssal Echoes';
// A ring that is after Life, Fire Resistance and a desecrated suffix of the lord Kurgal.
function desRing(E, opts, more) {
  const ring = baseNamed(E, 'Ring'), t = (name, tier) => E.flatten(ring.mods.find(m => m.name === name && !m.des), tier);
  const wanted = E.flatten(ring.mods.find(m => m.des && m.type === 'suffix' && m.faction === 'Kurgal'), 0);
  const C = Object.assign(E.planContext(ring, (more && more.keep) || [], [], ((more && more.targets) || [t(LIFE, 2), t(FIRE, 2)]).concat([wanted]), 82, (more && more.rarity) || 'normal', more && more.keep ? 'finish' : 'custom', opts), {league: 'challenge'});
  return {C, wanted};
}

test('desecration with a typed chance: the bone, the reveal and Omen of Light are steps of the plan, and the cost is what the chance makes of it', () => {
  const {setPrices} = require('./support/fixed-prices.cjs');
  // A Rare ring that has its Life and nothing else to add but the desecrated suffix. Clearing a miss with Omen of
  // Light and an Orb of Annulment costs 4 ex here; a bone with its two omens 7 ex; Omen of Abyssal Echoes 2 ex.
  for (const chance of [1, 0.5, 0.2, 0.05]) {
    const E = createEngine(); setPrices(E, {...MARKETS.CHEAP_OMENS, 'Orb of Annulment': 3, [LIGHT]: 1});
    const ring = baseNamed(E, 'Ring'), life = E.flatten(ring.mods.find(m => m.name === LIFE && !m.des), 2);
    const {C, wanted} = desRing(E, {desChance: chance}, {keep: [life], targets: [], rarity: 'rare'}), plan = E.solvePlan(C);
    assert.equal(plan.ok, true); assert.equal(plan.conditional, false, 'the desecrated modifier is part of the plan');
    assert.deepEqual([plan.goal.wanted, plan.goal.atLeast], [2, 2]); assert.ok(plan.goal.must.includes(wanted.name), 'it is a must');
    // The method "bone, reveal, clear a miss, again" as a rule, without and with the reroll: its cost in closed form.
    const method = echoes => (item, steps) => item.unrevealed ? steps.find(x => x.step.kind === 'reveal' && x.step.echoes === echoes)
      : item.others.suffix.desecrated ? steps.find(x => x.step.kind === 'annul' && x.step.side === 'des') : steps.find(x => x.step.kind === 'desecrate' && x.step.grade === 'Preserved');
    const plainRule = E.solverFollow(plan.solution, method(false)), echoRule = E.solverFollow(plan.solution, method(true));
    const hit = 1 - (1 - chance) * (1 - chance), closed = (7 + (1 - chance) * 4) / chance, closedEcho = (9 + (1 - hit) * 4) / hit;
    assert.ok(Math.abs(plainRule.expected - closed) < 1e-9 * closed, `chance ${chance}: ${plainRule.expected} against ${closed}`);
    assert.ok(Math.abs(echoRule.expected - closedEcho) < 1e-9 * closedEcho, `chance ${chance}, with the reroll: ${echoRule.expected} against ${closedEcho}`);
    // The plan is the cheaper of the two, or cheaper still.
    assert.ok(plan.expected <= Math.min(closed, closedEcho) * (1 + 1e-9), `chance ${chance}: plan ${plan.expected}, by the book ${Math.min(closed, closedEcho)}`);
    assert.ok(plan.tools.includes(BONE) && plan.tools.includes(NECRO) && plan.tools.includes('Omen of the Blackblooded'), plan.tools.join(', '));
    assert.equal(plan.tools.includes(ECHOES), chance < 1 && closedEcho < closed, 'the reroll is bought exactly when it pays');
    assert.equal(plan.desecration.inPlan, true); assert.equal(plan.desecration.chance, chance); assert.equal(plan.desecration.perTry, 7); assert.equal(plan.desecration.undo, 4);
    assert.match(plan.desecration.note, /at the chance you typed: .*% that one reveal offers it\. That number is yours, not the game's\./);
    assert.ok(plan.caveats.some(c => /What the Well of Souls offers is not published\. The plan uses the chance you typed/.test(c)));
    if (chance === 0.2) {
      // Played out on full items: the engine reveals with the same typed chance.
      const sim = E.solverSimulate(C, plan.solution, 4000, 9, GUARD);
      assert.equal(sim.allFinished, true, JSON.stringify(sim.reasons)); assert.ok(agrees(plan.expected, sim), `solver ${plan.expected.toFixed(2)}, played out ${sim.mean.toFixed(2)} ± ${sim.standardError.toFixed(2)}`);
      assert.ok(sim.counts['bone:' + BONE] > 2 && sim.counts['omen:ab_light'] > 1, JSON.stringify(sim.counts));
      // The steps as listed: the bone, then the reveal on the item that carries the unrevealed modifier.
      const bone = plan.steps.find(s => s.kind === 'desecrate'), reveal = plan.steps.find(s => s.kind === 'reveal');
      assert.match(bone.step, /^Preserved Collarbone with Omen of Dextral Necromancy and Omen of the Blackblooded$/); assert.equal(bone.results[0].what, 'an Unrevealed Desecrated modifier');
      assert.equal(reveal.position.unrevealed, true); assert.match(reveal.item, /an Unrevealed Desecrated modifier/); assert.match(reveal.step, /^reveal at the Well of Souls/);
      assert.deepEqual([...reveal.results].map(r => r.what).sort(), ['reveals ' + wanted.name, 'reveals a desecrated modifier that was not asked for'].sort());
      assert.match(E.solverPlanHTML(plan), /<b>Desecration:<\/b> The desecrated modifier is part of this plan/);
      assert.match(E.solverPlanHTML(plan), /<br><b>reveal at the Well of Souls/); assert.doesNotMatch(E.solverPlanHTML(plan), /use <b>reveal/);
    }
  }
});

test('desecration without a chance: the bone is not planned, the plan ends with the slot open that the bone needs, and says what a try costs', () => {
  const E = engineFor('LIVE_LIKE'), {C, wanted} = desRing(E, {basePrice: 5}), plan = E.solvePlan(C);
  assert.equal(plan.ok, true); assert.equal(plan.conditional, true); assert.equal(C.desChance, null);
  assert.ok(!plan.tools.includes(BONE) && !plan.steps.some(s => s.kind === 'desecrate' || s.kind === 'reveal'));
  assert.deepEqual([plan.goal.wanted, plan.goal.must.includes(wanted.name)], [2, false], 'the goal of this plan is the two ordinary modifiers');
  const d = plan.desecration;
  assert.deepEqual([d.inPlan, d.chance, d.target, d.side, d.perTry, d.tryWith], [false, null, wanted.name, 'suffix', 7, 'Preserved Collarbone with Omen of Dextral Necromancy and Omen of the Blackblooded']);
  assert.ok(Math.abs(d.undo - 125.9) < 1e-9); assert.equal(d.undoWith, 'Orb of Annulment with Omen of Light');
  assert.match(d.note, /is not part of the cost above: what the Well of Souls offers is not published, so the planner has no chance for it\. The plan ends with a suffix slot left open for it\. Each try costs 7 ex/);
  assert.match(d.note, /If one try in N succeeds, that is about N × 7 ex \+ \(N − 1\) × 126 ex\. Type the chance you expect/);
  assert.match(E.solverPlanHTML(plan), /The desecrated modifier is not part of this number\./);
  // With other modifiers allowed to stay the slot matters: every finished item has a suffix slot open and no desecrated modifier.
  const loose = desRing(E, {basePrice: 5, leftovers: true}), free = E.solvePlan(loose.C), policy = E.solverPolicy(loose.C, free.solution), rng = E.mulberry(5);
  assert.equal(free.ok, true); let finished = 0, withOthers = 0;
  for (let i = 0; i < 300; i++) {
    const trial = E.simTrial(loose.C, policy, rng, {maxActions: 5000}); if (trial.status !== 'completed') continue;
    finished++; const mods = [...trial.terminalState.mods];
    assert.equal(trial.terminalState.rarity, 'rare'); assert.ok(mods.filter(m => m.type === 'suffix').length <= 2, 'a suffix slot is open'); assert.ok(!mods.some(m => m.des));
    if (mods.length > 2) withOthers++;
  }
  assert.ok(finished === 300 && withOthers > 30, `${finished} finished, ${withOthers} with other modifiers`);
  // The same craft without the desecrated modifier may fill that slot, and is no dearer for it.
  const ring = baseNamed(E, 'Ring'), t = (name, tier) => E.flatten(ring.mods.find(m => m.name === name && !m.des), tier);
  const without = E.solvePlan(Object.assign(E.planContext(ring, [], [], [t(LIFE, 2), t(FIRE, 2)], 82, 'normal', 'custom', {basePrice: 5, leftovers: true}), {league: 'challenge'}));
  assert.ok(without.expected <= free.expected * (1 + 1e-9), `${without.expected.toFixed(2)} without the desecrated modifier, ${free.expected.toFixed(2)} with its slot kept open`);
  assert.equal(without.desecration, null);
});

test('the better the chance of a reveal, the cheaper the craft; and a desecrated modifier that is lost can be desecrated again', () => {
  const E = engineFor('LIVE_LIKE');
  const costs = [1, 0.5, 0.2, 0.05].map(chance => E.solvePlan(desRing(E, {basePrice: 5, desChance: chance}).C).expected);
  for (let i = 1; i < costs.length; i++) assert.ok(costs[i - 1] < costs[i], costs.map(c => c.toFixed(1)).join(' < '));
  const ordinary = E.solvePlan(desRing(E, {basePrice: 5}).C).expected;
  assert.ok(Math.abs(costs[0] - (ordinary + 7)) < 1e-6 * costs[0], `a certain reveal adds one bone with its omens: ${costs[0].toFixed(2)} against ${ordinary.toFixed(2)} + 7`);
  // A Rare ring that already carries the desecrated suffix, with an unwanted prefix and an unwanted suffix to remove.
  // Any removal on the suffix side can take the desecrated modifier. Without a chance it cannot come back, so there
  // is no plan that finishes for certain; with one it can be desecrated again, and there is.
  const ring = baseNamed(E, 'Ring'), flat = (name, tier) => E.flatten(ring.mods.find(m => m.name === name && !m.des), tier);
  const kept = E.flatten(ring.mods.find(m => m.des && m.type === 'suffix' && m.faction === 'Kurgal'), 0);
  const craft = opts => Object.assign(E.planContext(ring, [kept], [flat(MANA, 4), flat(COLD, 4)], [flat(LIFE, 2)], 82, 'rare', 'finish', opts), {league: 'challenge'});
  const careful = E.solvePlan(craft({})), bold = E.solvePlan(craft({desChance: 0.5}));
  assert.equal(careful.ok, false); assert.equal(careful.reason, 'no-certain-plan');
  assert.equal(E.solverModel(craft({})).T.find(t => t.des).lost, true);
  assert.equal(bold.ok, true); assert.equal(bold.solution.M.T.find(t => t.des).lost, false);
  assert.equal(bold.desecration.inPlan, true); assert.ok(bold.tools.includes(BONE), 'the plan desecrates again when the modifier was taken');
  const sim = E.solverSimulate(craft({desChance: 0.5}), bold.solution, 800, 31, GUARD);
  assert.equal(sim.allFinished, true, JSON.stringify(sim.reasons)); assert.ok(agrees(bold.expected, sim), `solver ${bold.expected.toFixed(1)}, played out ${sim.mean.toFixed(1)} ± ${sim.standardError.toFixed(1)}`);
});

test('the solver offers a bone exactly when the rules allow it and it can give the wanted modifier; its results for bone, reveal and Omen of Light are the rules\'', () => {
  const E = engineFor('BUILTIN_LIKE'), R = prng(5150 + SHIFT), bases = Object.values(E.BASES).filter(b => E.weightsKnown(b) && b.mods.some(m => m.des));
  let bonesOffered = 0, bonesRefused = 0, reveals = 0, lights = 0;
  for (let n = 0; n < 120; n++) {
    const base = pick(R, bases), ilvl = pick(R, [35, 50, 64, 82, 82]), pool = base.mods.filter(m => m.des && m.tiers.some(t => t.ilvl <= ilvl));
    if (!pool.length) continue;
    const raw = pick(R, pool), wanted = E.flatten(raw, pick(R, raw.tiers.map((t, i) => i).filter(i => raw.tiers[i].ilvl <= ilvl)));
    const ordinary = base.mods.filter(m => !m.des && !m.essOnly && m.tiers.some(t => t.ilvl <= ilvl) && !(m.groups || []).some(g => (raw.groups || []).includes(g)));
    const target = E.flatten(pick(R, ordinary), 0), chance = pick(R, [0.1, 0.5, 1]);
    const C = Object.assign(E.planContext(base, [], [], [target, wanted], ilvl, 'normal', 'custom', {desChance: chance, basePrice: R() < 0.5 ? 5 : null}), {league: 'challenge'});
    const M = E.solverModel(C), menu = E.craftMenu(C), D = M.des, level = raw.tiers[wanted.tierIdx].ilvl;
    assert.ok(D, 'the wanted desecrated modifier is in the model'); assert.equal(D.chance, chance);
    let st = E.craftStart(C);
    for (let step = 0; step < 14; step++) {
      const s = E.solverPosition(M, st); if (s === 'dead') break;
      for (const a of menu.filter(x => x.kind === 'desecrate' || x.kind === 'reveal' || (x.kind === 'annul' && x.side === 'des'))) {
        const refused = E.craftRefusal(C, st, a), model = E.solverOutcomes(M, s, a), what = `${base.name}, item level ${ilvl}, ${E.solverStepText(a)} on ${E.solverDescribe(M, s)}`;
        if (a.kind === 'desecrate') {
          const bone = E.CLIENT_FACTS.bones[a.bone], fits = a.side === wanted.type && (a.lord || null) === D.lord && bone.minModLevel <= level;
          assert.equal(!!model, !refused && fits, `${what}: rules ${refused || 'allow'}, the bone ${fits ? 'fits' : 'does not fit'} the wanted modifier`);
          if (model) bonesOffered++; else bonesRefused++;
        } else if (a.kind === 'reveal') { assert.equal(!!model, !refused && s.u === 1, what); if (model) reveals++; }
        // Omen of Light: on a desecrated modifier that has to go, never on the wanted one or on one that can still become it.
        else { assert.equal(!!model, !refused && !st.mods.some(m => E.simSatisfies(m, wanted)) && s.u === 0, what); if (model) lights++; }
        if (!model) continue;
        const real = new Map(), mine = new Map();
        for (const o of E.craftOutcomes(C, st, a)) { const k = E.solverKey(E.solverPosition(M, E.craftResultState(st, o))); real.set(k, (real.get(k) || 0) + o.p); }
        for (const [p, u] of model) { const k = E.solverKey(u); mine.set(k, (mine.get(k) || 0) + p); }
        assert.deepEqual([...mine.keys()].sort(), [...real.keys()].sort(), what);
        for (const [k, p] of real) assert.ok(Math.abs(p - mine.get(k)) < 1e-12, `${what}: ${p} against ${mine.get(k)}`);
      }
      // Walk on: towards desecration more often than chance would.
      const legal = E.legalCraftActions(C, st).filter(a => a.kind !== 'restart' || R() < 0.1); if (!legal.length) break;
      const keen = legal.filter(a => a.kind === 'desecrate' || a.kind === 'reveal' || (a.kind === 'annul' && a.side === 'des') || a.kind === 'regal' || a.kind === 'transmute');
      st = E.craftResultState(st, E.craftDraw(C, st, pick(R, keen.length && R() < 0.7 ? keen : legal), R));
    }
  }
  assert.ok(bonesOffered > 60 && bonesRefused > 200 && reveals > 60 && lights > 20, `${bonesOffered} bones offered, ${bonesRefused} not, ${reveals} reveals, ${lights} uses of Omen of Light`);
});

test('on random crafts that are after a desecrated modifier, with a chance for the reveal (until 30 have a plan), the plan plays out cleanly and lists what the rules give', t => {
  // (About one random craft in sixteen has a desecrated modifier among its wanted ones; the others are passed over.)
  const E = engineFor('BUILTIN_LIKE'), tally = {}; let plans = 0, withBone = 0, exact = 0, desSteps = 0, drawn = 0;
  for (let n = 0; n < 6000 && plans < 30; n++) {
    const seed = 9000 + n + SHIFT, craft = awkwardCraft(E, seed), R = prng(seed * 17 + 3);
    if (!craft.targets.some(x => x.des) && !craft.keepers.some(x => x.des)) continue;
    drawn++;
    const make = chance => { const C = contextOf(E, craft); C.desChance = chance; if (basePrice != null) C.basePrice = basePrice; C.leftovers = leftovers; return C; };
    const basePrice = R() < 0.4 ? pick(R, [1, 5, 40]) : null, leftovers = R() < 0.5, chance = pick(R, [0.1, 0.3, 0.6, 1]), C = make(chance);
    const what = `seed ${seed}: ${craft.base}, item level ${craft.itemLvl}, ${craft.rarity}, kept ${JSON.stringify(craft.keepers)}, unwanted ${JSON.stringify(craft.junk)}, to add ${JSON.stringify(craft.targets)}, chance ${chance}, base price ${basePrice}`;
    const plan = E.solvePlan(C, {maxStates: 2500});
    tally[plan.ok ? 'plan' : plan.reason] = (tally[plan.ok ? 'plan' : plan.reason] || 0) + 1;
    if (!plan.ok) { assert.ok(['impossible-goal', 'invalid-item', 'search-limited', 'no-certain-plan'].includes(plan.reason), `${what}: ${plan.reason}`); continue; }
    plans++; assert.equal(plan.conditional, false, what); if (plan.tools.some(x => / (Jawbone|Rib|Collarbone|Cranium)$/.test(x))) withBone++;
    const sim = E.solverSimulate(C, plan.solution, 8, seed, {maxActions: 3000, ...GUARD});
    assert.deepEqual(Object.keys(sim.reasons).filter(r => r !== 'targets_satisfied' && r !== 'action_cap'), [], `${what}: ${JSON.stringify(sim.reasons)}`);
    const S = plan.solution, M = S.M, policy = E.solverPolicy(C, S); let st = E.craftStart(C);
    for (let step = 0; step < 40; step++) {
      const a = E.nextCraftAction(C, policy, st, {}); if (a.kind === 'terminal') { assert.equal(a.status, 'completed', what); break; }
      assert.equal(E.craftRefusal(C, st, a), null, `${what}, step ${step}: ${a.kind} refused`);
      const s = E.solverPosition(M, st), i = S.index.get(E.solverKey(s)), listed = new Map(), real = new Map();
      for (let k = 0; k < S.choice[i].to.length; k++) listed.set(E.solverKey(S.states[S.choice[i].to[k]]), S.choice[i].p[k]);
      for (const o of E.craftOutcomes(C, st, a)) { const key = E.solverKey(E.solverPosition(M, E.craftResultState(st, o))); real.set(key, (real.get(key) || 0) + o.p); }
      for (const key of real.keys()) assert.ok(listed.has(key), `${what}, step ${step}: the rules give a result the plan does not list`);
      if (a.kind === 'desecrate' || a.kind === 'reveal' || (a.kind === 'annul' && a.side === 'des')) desSteps++;
      if (s === 'dead' || onlyCounted(s) === 0) { exact++; for (const [key, p] of listed) assert.ok(Math.abs(p - (real.get(key) || 0)) < 1e-9, `${what}, step ${step}: chance ${p} against ${real.get(key) || 0}`); }
      st = E.craftResultState(st, E.craftDraw(C, st, a, R));
    }
    // A better chance never makes the craft dearer.
    if (chance < 1) { const sure = E.solvePlan(make(1), {maxStates: 2500}); if (sure.ok) assert.ok(sure.expected <= plan.expected * (1 + 1e-9) + 1e-9, `${what}: ${sure.expected} with a certain reveal, ${plan.expected} at ${chance}`); }
  }
  t.diagnostic(`${drawn} crafts drawn, ${plans} plans, ${withBone} with a bone; ${desSteps} desecration steps and ${exact} exact steps in the step-by-step crafts; ${JSON.stringify(tally)}`);
  assert.ok(plans >= 30 && withBone >= 15 && desSteps >= 20, `${drawn} crafts drawn, ${plans} plans, ${withBone} with a bone, ${desSteps} desecration steps; ${JSON.stringify(tally)}`);
});

test('planItem takes the chance of a reveal: with it the solver\'s plan has the bone, without it the plan says what a try costs', () => {
  const E = createEngine(), ring = Object.entries(E.BASES).find(([, b]) => b.name === 'Ring'), id = n => ring[1].mods.find(m => m.name === n && !m.des).id;
  const des = ring[1].mods.find(m => m.des && m.type === 'suffix' && m.faction === 'Kurgal');
  const quick = {screenN: 12, finalN: 60, screenMs: 0, finalMs: 0, minTrials: 10}, everything = {...market(createEngine(), 'LIVE_LIKE')};
  const ask = {baseId: ring[0], targets: [{id: id(LIFE), tier: 2}, {id: id(FIRE), tier: 2}, {id: des.id, tier: 0}], basePrice: 5, seed: 7, search: quick, prices: everything, solver: {trials: 400, simMs: 0, maxMs: 0}};
  const without = planItem(E, ask), withChance = planItem(E, {...ask, desChance: 0.2});
  assert.equal(without.solver.ok, true); assert.equal(without.solver.conditional, true);
  assert.deepEqual([without.solver.desecration.inPlan, without.solver.desecration.perTry], [false, 7]); assert.ok(!without.solver.tools.includes(BONE));
  assert.equal(withChance.solver.ok, true); assert.equal(withChance.solver.conditional, false);
  assert.deepEqual([withChance.solver.desecration.inPlan, withChance.solver.desecration.chance], [true, 0.2]); assert.ok(withChance.solver.tools.includes(BONE));
  assert.ok(withChance.solver.expectedExalted > without.solver.expectedExalted + 7, `${withChance.solver.expectedExalted} with the bone planned, ${without.solver.expectedExalted} up to the bone`);
  assert.equal(withChance.solver.simulated.agrees, true, withChance.solver.simulated.note);
  assert.deepEqual([withChance.goal.wanted, without.goal.wanted], [3, 2], 'with a chance the desecrated modifier is part of the goal');
  for (const bad of [0, 1.2, -1, '20%']) assert.throws(() => planItem(E, {...ask, desChance: bad}), /desChance must be a number above 0 and up to 1/);
  // The staged plan is as it was: its desecration is one priced attempt outside the simulation.
  assert.equal(withChance.strategy && withChance.strategy.label, without.strategy && without.strategy.label);
});

test('a method given as a rule: a resistance ring with an essence, a desecrated suffix by bone, side omen and lich omen, and Exalted Orbs for the prefix', () => {
  // What players describe for a resistance ring, as a rule for every item. The ring wants Fire Resistance, Life and
  // a desecrated suffix of a lord; other modifiers may stay; a fresh ring costs 5 ex; the chance that a reveal
  // offers the desecrated modifier is typed as one in four.
  //   A fresh ring: Orb of Transmutation. A Magic ring: the Fire essence (start over if it does not fit).
  //   A Rare ring without the desecrated suffix: a Preserved Collarbone with the suffix Necromancy omen and the lich
  //   omen, then the reveal; a reveal that did not offer it: Orb of Annulment with Omen of Light, and again.
  //   Then Exalted Orbs with the prefix omen until Life is there; prefixes full without it, or the suffix slot
  //   taken before the bone: start over.
  for (const chance of [0.25, 0.6]) {
    const E = engineFor('CHEAP_OMENS'), {C, wanted} = desRing(E, {basePrice: 5, leftovers: true, desChance: chance});
    const names = [...C.targets].filter(t => !t.des).map(t => t.name), [life, fire] = names, plan = E.solvePlan(C);
    assert.equal(plan.ok, true);
    const method = (item, steps) => {
      const take = wanted => steps.find(x => wanted(x.step)), startOver = () => take(a => a.kind === 'restart');
      if (item.dead) return startOver();
      if (item.rarity === 'normal') return take(a => a.kind === 'transmute' && a.orb === 'transmute');
      if (item.rarity === 'magic') return take(a => a.kind === 'essence_upgrade' && /Insulation/.test(a.essence)) || startOver();
      if (!item.on.includes(fire)) return startOver();
      if (item.unrevealed) return take(a => a.kind === 'reveal' && !a.echoes);
      if (item.others.suffix.desecrated || item.others.prefix.desecrated) return take(a => a.kind === 'annul' && a.side === 'des') || startOver();
      if (!item.on.includes(wanted.name)) return take(a => a.kind === 'desecrate' && a.grade === 'Preserved') || startOver();
      return take(a => a.kind === 'exalt' && a.orb === 'exalt' && a.side === 'prefix' && !a.two) || startOver();
    };
    const followed = E.solverFollow(plan.solution, method);
    assert.equal(followed.ok, true, `the method can be written with the steps the search knows: ${followed.reason} ${followed.item}`);
    for (const tool of [BONE, NECRO, 'Omen of the Blackblooded', LIGHT, 'Orb of Annulment', 'Omen of Sinistral Exaltation']) assert.ok(followed.tools.includes(tool), `${tool} is part of the method`);
    assert.ok(plan.expected <= followed.expected * (1 + 1e-9), `chance ${chance}: plan ${plan.expected.toFixed(1)}, method ${followed.expected.toFixed(1)}`);
    assert.ok(plan.tools.includes(BONE), 'the plan desecrates too');
    void life;
  }
});

test('bones and their omens are named as left out for lack of a price only for a craft that is after a desecrated modifier, and only those that could give it', () => {
  const E = createEngine();                                        // no price table: no bone and no omen has a price
  const desecrationTools = /Jawbone|Rib$|Collarbone|Cranium|Necromancy|Abyssal Echoes|Omen of Light|Omen of the (Liege|Sovereign|Blackblooded)/;
  const plain = E.solvePlan(ringCraft(E));
  assert.equal(plain.ok, true); assert.deepEqual([...plain.leftOut].filter(n => desecrationTools.test(n)), [], 'a craft without a desecrated modifier is not told about bones');
  const {C} = desRing(E, {desChance: 0.5}), after = E.solvePlan(C);
  assert.equal(after.ok, false); assert.equal(after.reason, 'no-certain-plan', 'without a priced bone the desecrated modifier cannot be had');
  const named = [...after.leftOut].filter(n => desecrationTools.test(n)).sort();
  assert.deepEqual(named, ['Ancient Collarbone', 'Omen of Abyssal Echoes', 'Omen of Dextral Necromancy', 'Omen of Light', 'Omen of the Blackblooded', 'Preserved Collarbone'],
    'the bones that fit an item of level 82 and a suffix of the lord Kurgal, with their omens; not the Gnawed bone, not the prefix omen');
});

test('two kinds of blocker of one group cannot be on the item together: a group that sits on both sides of a jewel', () => {
  // On an Emerald one group has a prefix and a suffix. The prefix is wanted; with the suffix on the item (in the
  // wanted one's way) neither the wanted prefix nor anything else of that group can be rolled, on either side.
  const E = engineFor('BUILTIN_LIKE'), emerald = baseNamed(E, 'Emerald');
  const group = (() => { const sides = {}; for (const m of emerald.mods) if (!m.des) for (const g of m.groups || []) (sides[g] = sides[g] || new Set()).add(m.type); return Object.keys(sides).find(g => sides[g].size > 1); })();
  assert.ok(group, 'a group with a prefix and a suffix');
  const prefix = emerald.mods.find(m => !m.des && m.type === 'prefix' && m.groups.includes(group)), suffix = emerald.mods.find(m => !m.des && m.type === 'suffix' && m.groups.includes(group));
  const C = Object.assign(E.planContext(emerald, [], [], [E.flatten(prefix, 0)], 82, 'normal', 'custom', {leftovers: true}), {league: 'challenge'}), M = E.solverModel(C), menu = E.craftMenu(C);
  const kinds = [...M.btypes.keys()].filter(k => M.btypes[k].groups.includes(group));
  assert.ok(kinds.length >= 2, 'a kind on each side'); for (const k of kinds) for (const q of kinds) assert.ok(M.clash[k].includes(q), 'each excludes the other');
  const blocked = {rarity: 'rare', mods: [E.sMod(suffix, 0)]}, s = E.solverPosition(M, blocked);
  for (const a of menu.filter(x => x.kind === 'exalt' && x.orb === 'exalt' && !x.two)) {
    const real = new Map(), mine = new Map();
    for (const o of E.craftOutcomes(C, blocked, a)) { assert.ok(!(o.added.groups || []).includes(group)); const k = E.solverKey(E.solverPosition(M, E.craftResultState(blocked, o))); real.set(k, (real.get(k) || 0) + o.p); }
    for (const [p, u] of E.solverOutcomes(M, s, a)) { const k = E.solverKey(u); mine.set(k, (mine.get(k) || 0) + p); }
    assert.deepEqual([...mine.keys()].sort(), [...real.keys()].sort(), E.solverStepText(a));
    for (const [k, p] of real) assert.ok(Math.abs(p - mine.get(k)) < 1e-12, `${E.solverStepText(a)}: ${p} against ${mine.get(k)}`);
  }
});

test('an item with an Unrevealed Desecrated modifier is never the finished item, and the modifier holds its slot', () => {
  // A ring that needs Life and may or may not get the desecrated suffix ("at least one of the two", Life a must).
  const E = engineFor('LIVE_LIKE'), ring = baseNamed(E, 'Ring'), life = E.flatten(ring.mods.find(m => m.name === LIFE && !m.des), 2);
  const optional = Object.assign(E.flatten(ring.mods.find(m => m.des && m.type === 'suffix' && m.faction === 'Kurgal'), 0), {must: false});
  const C = Object.assign(E.planContext(ring, [life], [], [optional], 82, 'rare', 'finish', {desChance: 0.5, atLeast: 1}), {league: 'challenge'}), M = E.solverModel(C);
  const start = E.craftStart(C), bone = E.craftMenu(C).find(a => a.kind === 'desecrate' && a.grade === 'Preserved' && a.side === 'suffix' && a.lord === 'Kurgal');
  assert.equal(E.solverDone(M, E.solverPosition(M, start)), true, 'the ring as it stands meets the goal');
  const hidden = E.craftResultState(start, E.craftOutcomes(C, start, bone)[0]), s = E.solverPosition(M, hidden);
  assert.equal(s.u, 1); assert.equal(E.solverDone(M, s), false, 'not with a modifier still to be revealed');
  assert.equal(E.context.solverCount(M, s, 'suffix'), 1); assert.equal(E.context.solverCount(M, s, 'prefix'), 1);
  // Revealed either way it is finished or not by what is on it: the wanted modifier may stay, the other has to go.
  const reveal = E.craftMenu(C).find(a => a.kind === 'reveal' && !a.echoes), [hit, miss] = E.craftOutcomes(C, hidden, reveal).map(o => E.solverPosition(M, E.craftResultState(hidden, o)));
  assert.equal(E.solverDone(M, hit), true); assert.equal(E.solverDone(M, miss), false);
  assert.equal(E.context.solverCount(M, miss, 'suffix'), 1);
});

test('the search uses only bones that can give the wanted modifier: not an Ancient bone for a modifier below level 40, however cheap', () => {
  const {setPrices} = require('./support/fixed-prices.cjs');
  // No desecrated modifier in today's data is below level 40, so the ring is made up: the same ring with the wanted
  // desecrated suffix at level 30. Ancient bones at a tenth of an Exalted Orb, Preserved ones at 3.
  const E = createEngine(); setPrices(E, {...MARKETS.CHEAP_OMENS, 'Ancient Collarbone': 0.1, 'Preserved Collarbone': 3, 'Gnawed Collarbone': 3});
  const ring = baseNamed(E, 'Ring'), des = ring.mods.find(m => m.des && m.type === 'suffix' && m.faction === 'Kurgal');
  const plan = base => { const flat = E.flatten(base.mods.find(m => m.id === des.id), 0), life = E.flatten(base.mods.find(m => m.name === LIFE && !m.des), 2);
    const C = Object.assign(E.planContext(base, [life], [], [flat], 82, 'rare', 'finish', {desChance: 0.5}), {league: 'challenge'}); return E.solvePlan(C); };
  const real = plan(ring), young = plan(Object.assign({}, ring, {mods: ring.mods.map(m => m === des ? Object.assign({}, m, {tiers: [Object.assign({}, m.tiers[0], {ilvl: 30})]}) : m)}));
  assert.ok(real.tools.includes('Ancient Collarbone') && !real.tools.includes('Preserved Collarbone'), 'at level 65 the cheap Ancient bone is the one to use');
  assert.equal(real.desecration.tryWith, 'Ancient Collarbone with Omen of Dextral Necromancy and Omen of the Blackblooded', 'and the try that is priced is the cheapest bone that fits');
  assert.ok(Math.abs(real.desecration.perTry - 4.1) < 1e-9, `${real.desecration.perTry}`);
  assert.ok(young.tools.includes('Preserved Collarbone') && !young.tools.includes('Ancient Collarbone'), 'at level 30 it cannot give the modifier');
  assert.ok(young.solution.menu.filter(a => a.kind === 'desecrate').every(a => a.grade !== 'Ancient'));
  assert.equal(young.desecration.tryWith, 'Preserved Collarbone with Omen of Dextral Necromancy and Omen of the Blackblooded');
  assert.ok(young.expected > real.expected);
});

test('a desecrated modifier on the starting item that has to go: the plan can take it off with Omen of Light, and nothing else is at risk', () => {
  const {setPrices} = require('./support/fixed-prices.cjs');
  // A Rare ring with Life and Fire Resistance to keep and a desecrated suffix nobody asked for.
  const solve = light => {
    const E = createEngine(); setPrices(E, {...MARKETS.LIVE_LIKE, 'Orb of Annulment': 10, [LIGHT]: light});
    const ring = baseNamed(E, 'Ring'), flat = (name, tier) => E.flatten(ring.mods.find(m => m.name === name && !m.des), tier);
    const unwanted = E.flatten(ring.mods.find(m => m.des && m.type === 'suffix' && m.faction === 'Kurgal'), 0);
    const C = Object.assign(E.planContext(ring, [flat(LIFE, 2), flat(FIRE, 2)], [unwanted], [], 82, 'rare', 'finish', {}), {league: 'challenge'});
    return {E, C, plan: E.solvePlan(C)};
  };
  const cheap = solve(2), dear = solve(100000);
  assert.equal(cheap.plan.ok, true);
  assert.ok(Math.abs(cheap.plan.expected - 12) < 1e-9, `one Orb of Annulment and one Omen of Light: ${cheap.plan.expected}`);
  assert.deepEqual([...cheap.plan.tools].sort(), ['Omen of Light', 'Orb of Annulment']);
  const step = cheap.plan.steps[0];
  assert.equal(step.step, 'Orb of Annulment with Omen of Light'); assert.deepEqual([...step.results].map(r => [r.chance, r.what, r.done]), [[1, 'removes the desecrated modifier', true]]);
  assert.equal(cheap.plan.desecration, null, 'no bone is in question');
  // With the omen out of reach the plan has to risk the two kept modifiers, and costs far more (or has no certain plan).
  assert.ok(!dear.plan.ok || (dear.plan.expected > 50 && !dear.plan.tools.includes('Omen of Light')), dear.plan.ok ? `${dear.plan.expected}` : dear.plan.reason);
  const sim = cheap.E.solverSimulate(cheap.C, cheap.plan.solution, 200, 3, GUARD);
  assert.equal(sim.allFinished, true); assert.ok(Math.abs(sim.mean - 12) < 1e-9);
});

test('a method given as a rule: the physical weapon, carried on to the desecrated suffix', () => {
  // The bought Magic mace of section 10 again, now with what players do next: once flat physical damage and Attack
  // Speed are there, desecrate a suffix with a Preserved Jawbone and the suffix Necromancy omen (and the lich omen,
  // which the item takes), reveal, and clear a miss with Omen of Light. Another mace on any other mishap. The chance
  // of a good reveal is typed as three in ten; other modifiers may stay.
  for (const price of [5, 60]) {
    const E = engineFor('CHEAP_OMENS'), mace = baseNamed(E, 'Two Hand Mace'), t = (name, tier) => E.flatten(mace.mods.find(m => m.name === name && !m.des), tier);
    const phys = t(MACE[0], 1), flat = t(MACE[1], 2), speed = t(MACE[3], 3), wanted = E.flatten(mace.mods.find(m => m.des && m.type === 'suffix' && m.faction), 0);
    const C = Object.assign(E.planContext(mace, [phys], [], [flat, speed, wanted], 79, 'magic', 'finish', {startPrice: price, leftovers: true, desChance: 0.3}), {league: 'challenge'});
    const plan = E.solvePlan(C); assert.equal(plan.ok, true, plan.reason);
    const method = (item, steps) => {
      const take = w => steps.find(x => w(x.step)), again = () => take(a => a.kind === 'rebuy');
      if (item.dead || !item.on.includes(phys.name)) return again();
      if (item.rarity === 'magic') return take(a => a.kind === 'essence_upgrade' && /Abrasion/.test(a.essence)) || again();
      if (!item.on.includes(flat.name)) return again();
      if (item.unrevealed) return take(a => a.kind === 'reveal' && !a.echoes);
      if (item.others.suffix.desecrated) return take(a => a.kind === 'annul' && a.side === 'des') || again();
      const suffixes = item.on.filter(n => n === speed.name || n === wanted.name).length + item.blockers.filter(b => b.side === 'suffix').reduce((n, b) => n + b.count, 0) + Object.values(item.others.suffix).reduce((n, x) => n + x, 0);
      if (!item.on.includes(speed.name)) return suffixes < 2 ? take(a => a.kind === 'exalt' && a.orb === 'exalt' && a.side === 'suffix' && !a.two) : again();   // keep a suffix slot for the bone
      return take(a => a.kind === 'desecrate' && a.grade === 'Preserved') || again();
    };
    const followed = E.solverFollow(plan.solution, method);
    assert.equal(followed.ok, true, `the method can be written with the steps the search knows: ${followed.reason} ${followed.item}`);
    for (const tool of ['Preserved Jawbone', NECRO, LIGHT, 'Greater Essence of Abrasion', AGAIN]) assert.ok(followed.tools.includes(tool), `${tool} is part of the method`);
    assert.ok(plan.expected <= followed.expected * (1 + 1e-9), `another mace at ${price} ex: plan ${plan.expected.toFixed(1)}, method ${followed.expected.toFixed(1)}`);
    assert.ok(plan.tools.includes('Preserved Jawbone') || plan.tools.includes('Ancient Jawbone') || plan.tools.includes('Gnawed Jawbone'), 'the plan desecrates too');
  }
});

test('a wanted modifier with two groups can have two blockers on the item at once, one of each group', () => {
  // Found by the random crafts above (seed 9473). Some desecrated modifiers belong to two groups ("Dexterity and
  // Intelligence"); no ordinary modifier does. An item can then carry a Dexterity modifier and an Intelligence
  // modifier, both in the wanted one's way. The solver knew one kind of blocker per wanted modifier and side, so
  // such an item was not in the plan ("position_not_in_plan"). A kind of blocker is now one group on one side.
  const E = engineFor('BUILTIN_LIKE'), ring = baseNamed(E, 'Ring'), raw = name => ring.mods.find(m => m.name === name && !m.des);
  const both = ring.mods.find(m => m.des && (m.groups || []).length === 2 && m.groups.includes('Dexterity') && m.groups.includes('Intelligence'));
  assert.ok(both, 'a desecrated ring modifier of the groups Dexterity and Intelligence'); assert.equal(both.type, 'suffix');
  const C = Object.assign(E.planContext(ring, [], [], [E.flatten(raw(LIFE), 3), E.flatten(both, 0)], 82, 'normal', 'custom', {desChance: 0.5, leftovers: true, basePrice: 5}), {league: 'challenge'});
  const M = E.solverModel(C), at = M.T.findIndex(t => t.des), kinds = [...M.btypes.keys()].filter(k => M.btypes[k].side === 'suffix' && !M.btypes[k].flag && M.btypes[k].mask.includes(at));
  assert.deepEqual(kinds.map(k => M.btypes[k].group).sort(), ['Dexterity', 'Intelligence'], 'two kinds of blocker on its side');
  assert.ok(kinds.every(k => M.clash[k].includes(k)) && !M.clash[kinds[0]].includes(kinds[1]), 'one of a kind at most, and the two kinds do not exclude each other');
  // An item with one of each: a position of its own, in the graph, with a step.
  const dex = E.sMod(raw('+# to Dexterity'), 3), int = E.sMod(raw('+# to Intelligence'), 3), life = E.sMod(raw(LIFE), 3);
  const two = E.solverPosition(M, {rarity: 'rare', mods: [life, dex, int]});
  assert.notEqual(two, 'dead'); assert.deepEqual(kinds.map(k => two.b[k]), [1, 1]);
  const plan = E.solvePlan(C), S = plan.solution; assert.equal(plan.ok, true);
  assert.ok(S.index.has(E.solverKey(two)), 'the plan knows the item');
  // With a Dexterity modifier on the item an Intelligence one can still be rolled, and the chances are the rules'.
  const one = {rarity: 'rare', mods: [life, dex]}, exalt = S.menu.find(a => a.kind === 'exalt' && a.orb === 'exalt' && a.side === 'suffix' && !a.two), real = new Map(), mine = new Map();
  for (const o of E.craftOutcomes(C, one, exalt)) { const k = E.solverKey(E.solverPosition(M, E.craftResultState(one, o))); real.set(k, (real.get(k) || 0) + o.p); }
  for (const [p, u] of E.solverOutcomes(M, E.solverPosition(M, one), exalt)) { const k = E.solverKey(u); mine.set(k, (mine.get(k) || 0) + p); }
  assert.ok(real.has(E.solverKey(two)) && real.get(E.solverKey(two)) > 0.01, 'the rules give the item with both');
  assert.deepEqual([...mine.keys()].sort(), [...real.keys()].sort());
  for (const [k, p] of real) assert.ok(Math.abs(p - mine.get(k)) < 1e-12, `${k}: ${p} against ${mine.get(k)}`);
  // And the craft plays out.
  const sim = E.solverSimulate(C, S, 400, 13, GUARD);
  assert.equal(sim.allFinished, true, JSON.stringify(sim.reasons)); assert.ok(agrees(plan.expected, sim), `solver ${plan.expected.toFixed(1)}, played out ${sim.mean.toFixed(1)} ± ${sim.standardError.toFixed(1)}`);
});
