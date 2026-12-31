'use strict';
// The solver on random crafts (see tests/solver.test.cjs for the other two files).
// 3. On random crafts the solver's number agrees with the plan played out on full items.
// 4. The solver's plan never costs more than the staged plan it replaces.
const test = require('node:test');
const assert = require('node:assert/strict');
const {leastFound, prng, pick, awkwardCraft, contextOf, SHIFT, engineFor, GUARD, onlyCounted, agreesWithPlan, randomCraft, playedThrough, checkListedSteps} = require('./support/solver-kit.cjs');

// ---------- 3. and 4. random crafts ----------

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
    assert.ok(agreesWithPlan(E, plan, sim).ok, `${what}: solver ${plan.expected.toFixed(1)}, simulated ${sim.mean.toFixed(1)} ± ${sim.standardError.toFixed(1)}`);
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
    assert.ok(leastFound(plan) <= best.mean * 1.1, `${what}: solver ${leastFound(plan).toFixed(1)} ex, staged ${best.mean.toFixed(1)} ex (${best.S.label})`);
    if (leastFound(plan) < best.mean * 0.8) cheaper++;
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
    // (On the craft as the search took it, S.C: with a rune as a step where the craft asks for one.)
    const S = plan.solution, M = S.M, X = S.C, policy = E.solverPolicy(X, S); let st = E.craftStart(X);
    for (let step = 0; step < 25; step++) {
      const a = E.nextCraftAction(X, policy, st, {}); if (a.kind === 'terminal') { assert.equal(a.status, 'completed', what); break; }
      assert.equal(E.craftRefusal(X, st, a), null, `${what}, step ${step}: ${a.kind} refused`);
      const s = E.solverPosition(M, st), i = S.index.get(E.solverKey(s)), listed = new Map(), real = new Map();
      for (let k = 0; k < S.choice[i].to.length; k++) listed.set(E.solverKey(S.states[S.choice[i].to[k]]), S.choice[i].p[k]);
      for (const o of E.craftOutcomes(X, st, a)) { const key = E.solverKey(E.solverPosition(M, E.craftResultState(st, o))); real.set(key, (real.get(key) || 0) + o.p); }
      for (const key of real.keys()) assert.ok(listed.has(key), `${what}, step ${step}: the rules give a result the plan does not list`);
      if (s === 'dead' || onlyCounted(s) === 0) {     // (an item that cannot be finished is started over)
        exact++;
        for (const [key, p] of listed) assert.ok(Math.abs(p - (real.get(key) || 0)) < 1e-9, `${what}, step ${step}: chance ${p} against ${real.get(key) || 0}`);
      }
      st = E.craftResultState(st, E.craftDraw(X, st, a, R));
    }
  }
  t.diagnostic(`${drawn} crafts drawn, ${played} plans played, ${exact} steps compared exactly; ${JSON.stringify(tally)}`);
  assert.ok(played >= 90 && exact >= 200, `${drawn} crafts drawn, ${played} plans played, ${exact} steps compared exactly; ${JSON.stringify(tally)}`);
  assert.ok(tally['no-certain-plan'] > 0, JSON.stringify(tally));
});

test('on random crafts the list of steps tells how to finish: every tool that half of the finished crafts use is in a listed step, a listed way leads from every listed item to a finished one, and the chances are those of crafts played out', t => {
  const R = prng(6161 + SHIFT), tally = {drawn: 0, checked: 0, played: 0, manyBases: 0, longLists: 0};
  while (!(tally.checked >= 40 && tally.played >= 8 && tally.manyBases >= 5) && tally.drawn < 1200) {
    tally.drawn++;
    const name = pick(R, ['BUILTIN_LIKE', 'LIVE_LIKE', 'CHEAP_OMENS']), E = engineFor(name), craft = randomCraft(E, R);
    const opts = {basePrice: R() < 0.65 ? pick(R, [1, 5, 40]) : null, leftovers: R() < 0.4};
    const C = Object.assign(E.planContext(craft.base, [], [], craft.targets, craft.ilvl, 'normal', 'custom', opts), {league: pick(R, ['challenge', 'standard'])});
    const plan = E.solvePlan(C, {maxStates: 6000});
    if (!plan.ok) continue;
    const what = `${craft.base.name}, item level ${craft.ilvl}, ${craft.targets.map(x => x.tierLabel + ' ' + x.name).join(' + ')}, ${name}, ${JSON.stringify(opts)}`;
    const named = checkListedSteps(assert, plan, what);
    if ((plan.expectedCounts['a fresh base'] || 0) > 5) tally.manyBases++;
    if (plan.steps.length >= 30) tally.longLists++;
    // One craft in three is played out as well (the dear ones would take long).
    if (tally.checked % 3 === 0 && plan.expected < 3000) {
      const played = playedThrough(E, C, plan.solution, 300, 700 + tally.drawn);
      assert.equal(played.finished, 300, what);
      for (const [tool, share] of Object.entries(played.share)) if (share >= 0.65) assert.ok(named.has(tool), `${what}: ${tool}, used by ${(100 * share).toFixed(0)} % of the finished crafts, is in a listed step`);
      for (const s of plan.steps) {
        const seen = played.passed(s.id), margin = 5 * Math.sqrt(Math.max(s.chance * (1 - s.chance), 1e-3) / played.finished) + 0.01;
        assert.ok(Math.abs(seen - s.chance) <= margin, `${what}: ${s.item}: ${(100 * s.chance).toFixed(1)} % by the plan, ${(100 * seen).toFixed(1)} % played out`);
      }
      // (A tool that hardly any of the 300 crafts used says little about its own spread, none at all if none did: there the
      // spread is that of uses that come ten at a time.)
      const spread = (tool, count) => (played.share[tool] || 0) * played.finished < 10 ? Math.max(played.error[tool] || 0, Math.sqrt(10 * count / played.finished)) : played.error[tool];
      for (const [tool, count] of Object.entries(plan.expectedCounts))
        assert.ok(Math.abs((played.mean[tool] || 0) - count) <= 5 * spread(tool, count) + 0.03 * count + 0.02, `${what}: ${tool}: ${count.toFixed(2)} by the plan, ${(played.mean[tool] || 0).toFixed(2)} ± ${(played.error[tool] || 0).toFixed(2)} played out`);
      tally.played++;
    }
    tally.checked++;
  }
  t.diagnostic(`${tally.drawn} crafts drawn, ${tally.checked} lists checked, ${tally.played} of them against crafts played out; ${tally.manyBases} use more than five bases, ${tally.longLists} list 30 items or more`);
  assert.ok(tally.checked >= 40 && tally.played >= 8 && tally.manyBases >= 5, JSON.stringify(tally));
});
