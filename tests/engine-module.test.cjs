'use strict';
// The shared engine module: same code the app loads, callable from Node with structured targets.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const {createEngine, planItem} = require('../engine.cjs');
const html = fs.readFileSync(path.join(__dirname, '../renderer/index.html'), 'utf8');
// Zero time budgets make the search count-bounded, so a fixed seed gives identical results.
const quick = {screenN: 40, finalN: 200, screenMs: 0, finalMs: 0, minTrials: 30};

test('the page loads the engine file after the data and keeps no second copy of engine code', () => {
  const data = html.indexOf('<script src="data.js"></script>'), engine = html.indexOf('<script src="craft-engine.js"></script>');
  assert.ok(data > 0 && engine > data);
  for (const marker of ['function autoSimulate(', 'function buildPolicyPlan(', 'const ORBS =', 'function flatten(', 'const escapeHTML='])
    assert.equal(html.includes(marker), false, `index.html still defines ${marker}`);
});

test('createEngine reports the hashes of the exact engine and data files it ran', () => {
  const E = createEngine();
  const sha = f => crypto.createHash('sha256').update(fs.readFileSync(path.join(__dirname, '../renderer', f))).digest('hex');
  assert.equal(E.engineSha256, sha('craft-engine.js'));
  assert.equal(E.dataSha256, sha('data.js'));
  assert.ok(Object.keys(E.BASES).length > 40);
});

test('planItem returns a qualified, repeatable plan for a legal amulet target set', () => {
  const E = createEngine();
  const base = E.BASES['2'];
  const pick = name => base.mods.find(m => m.name === name).id;
  const targets = [{id: pick('+# to maximum Life'), tier: 1}, {id: pick('+# to Level of all Melee Skills'), tier: 1}];
  const a = planItem(E, {baseId: '2', targets, seed: 7, search: quick});
  const b = planItem(createEngine(), {baseId: '2', targets, seed: 7, search: quick});
  assert.equal(a.ok, true);
  assert.equal(a.base, 'Amulet');
  assert.deepEqual(a.targets.map(t => t.tier), ['T2', 'T2']);
  assert.ok(a.strategy.successRate >= 0.9 && a.strategy.meanCostExalted > 0);
  assert.match(a.recipeHtml, /Craft your Amulet/);
  assert.deepEqual(a.strategy, b.strategy, 'same seed and inputs must give the same strategy');
});

test('planItem rejects unknown modifiers, bad tiers and same-group targets', () => {
  const E = createEngine();
  const base = E.BASES['2'];
  assert.throws(() => planItem(E, {baseId: '2', targets: [{id: 'nope'}]}), /No modifier nope/);
  const life = base.mods.find(m => m.name === '+# to maximum Life');
  assert.throws(() => planItem(E, {baseId: '2', targets: [{id: life.id, tier: life.tiers.length}]}), /Bad tier/);
  assert.throws(() => planItem(E, {baseId: 'nope', targets: []}), /Unknown base/);
  const r = planItem(E, {baseId: '2', targets: [{id: life.id, tier: 0}, {id: life.id, tier: 1}]});
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'conflicting-modifiers');
});

test('planItem reports every trial\'s spend and status, not only completed trials', () => {
  const E = createEngine();
  const base = E.BASES['2'];
  const pick = name => base.mods.find(m => m.name === name).id;
  const targets = [{id: pick('+# to maximum Life'), tier: 1}, {id: pick('+# to Level of all Melee Skills'), tier: 1}];
  const s = planItem(E, {baseId: '2', targets, seed: 7, search: quick}).strategy;
  assert.equal(s.costBasis, 'completed_trials');
  assert.equal(s.trials, s.completedTrials + s.excludedTrials);
  assert.equal(Object.values(s.trialStatuses).reduce((a, b) => a + b, 0), s.trials);
  assert.equal(Object.values(s.reasonCounts).reduce((a, b) => a + b, 0), s.trials);
  assert.ok(Math.abs(s.totalSpentExalted - s.completedCostExalted - s.excludedCostExalted) < 1e-6);
  assert.ok(Math.abs(s.completedCostExalted / s.completedTrials - s.meanCostExalted) < 1e-6);
  assert.ok(s.p10CostExalted <= s.medianCostExalted && s.medianCostExalted <= s.p90CostExalted);

  // A recipe with failed and censored trials passes their spend and reasons through unchanged.
  const choice = {S: {label: 'stub'}, qualified: true, rate: 0.8, mean: 10, n: 10, completedTrials: 8, excludedTrials: 2,
    counts: {'orb:exalt': 1}, costBasis: 'completed_trials', completedCost: 80, totalSpent: 95, excludedCost: 15,
    excludedCounts: {'orb:exalt': 3}, reasonCounts: {targets_satisfied: 8, bricked: 1, deadline: 1},
    statuses: {completed: 8, conditional: 0, failed: 1, censored: 1, unresolved: 0}, p10: 6, median: 9, p90: 14};
  const stub = Object.assign(Object.create(E), {autoSimulate: () => ({best: choice}), buildPolicyPlan: () => '<p>stub</p>', finalBudget: () => 10});
  const x = planItem(stub, {baseId: '2', targets, seed: 7}).strategy;
  assert.deepEqual({trials: x.trials, excludedTrials: x.excludedTrials, totalSpentExalted: x.totalSpentExalted,
    excludedCostExalted: x.excludedCostExalted, completedCostExalted: x.completedCostExalted, trialStatuses: x.trialStatuses,
    reasonCounts: x.reasonCounts, excludedCounts: x.excludedCounts},
  {trials: 10, excludedTrials: 2, totalSpentExalted: 95, excludedCostExalted: 15, completedCostExalted: 80,
    trialStatuses: choice.statuses, reasonCounts: choice.reasonCounts, excludedCounts: choice.excludedCounts});
});

test('the engine keeps failed, censored and unresolved spend apart, and planItem passes the split through', () => {
  // Swap in a fixed trial sequence so the engine's real accounting runs over known failed and censored trials.
  const trials = [
    {status: 'completed', reason: 'targets_satisfied', cost: 10, counts: {'orb:exalt': 1}, baseConsumed: true},
    {status: 'failed', reason: 'unwanted_fractured_modifier', cost: 7, counts: {'orb:exalt': 2, 'orb:annul': 1}, baseConsumed: true},
    {status: 'completed', reason: 'targets_satisfied', cost: 14, counts: {'orb:exalt': 2}, baseConsumed: true},
    {status: 'censored', reason: 'action_cap', cost: 3, counts: {'orb:exalt': 1}, baseConsumed: true},
    {status: 'failed', reason: 'no_legal_policy_action', cost: 5, counts: {'orb:annul': 2}, baseConsumed: true},
    {status: 'unresolved', reason: 'lost_desecrated_keeper', cost: 2, counts: {'orb:chaos': 1}, baseConsumed: true},
    {status: 'failed', reason: 'ineligible_currency', cost: 0, counts: {}, baseConsumed: false},
  ];
  const extra = 'globalThis.__trials=' + JSON.stringify(trials) + ';globalThis.__i=0;' +
    'simTrialSteps=function*(){const t=__trials[__i++%__trials.length];' +
    'return Object.assign({completedOrdinary:t.status==="completed"||t.status==="conditional"},t);};';
  const E = createEngine({extra});
  const policy = {version: 1, stages: {}, scope: 'full', S: {label: 'fixed trials'}};
  const choice = E.runStrategy(null, policy, trials.length, 1, null, 1);
  assert.equal(choice.n, 7);
  assert.equal(choice.excludedCost, 17);
  const want = {
    completed: {trials: 2, cost: 24, counts: {'orb:exalt': 3}, reasons: {targets_satisfied: 2},
      baseConsumedTrials: 2, baseConsumedReasons: {targets_satisfied: 2}},
    failed: {trials: 3, cost: 12, counts: {'orb:exalt': 2, 'orb:annul': 3},
      reasons: {unwanted_fractured_modifier: 1, no_legal_policy_action: 1, ineligible_currency: 1},
      baseConsumedTrials: 2, baseConsumedReasons: {unwanted_fractured_modifier: 1, no_legal_policy_action: 1}},
    censored: {trials: 1, cost: 3, counts: {'orb:exalt': 1}, reasons: {action_cap: 1},
      baseConsumedTrials: 1, baseConsumedReasons: {action_cap: 1}},
    unresolved: {trials: 1, cost: 2, counts: {'orb:chaos': 1}, reasons: {lost_desecrated_keeper: 1},
      baseConsumedTrials: 1, baseConsumedReasons: {lost_desecrated_keeper: 1}},
  };
  assert.deepEqual(JSON.parse(JSON.stringify(choice.byStatus)), want);

  const base = E.BASES['2'];
  const targets = [{id: base.mods.find(m => m.name === '+# to maximum Life').id, tier: 1}];
  const stub = Object.assign(Object.create(E), {autoSimulate: () => ({best: choice}), buildPolicyPlan: () => '<p>stub</p>', finalBudget: () => 0});
  assert.deepEqual(planItem(stub, {baseId: '2', targets}).strategy.statusBuckets, want);
});

test('a real plan\'s status buckets add up to its totals', () => {
  const E = createEngine();
  const base = E.BASES['2'];
  const pick = name => base.mods.find(m => m.name === name).id;
  const targets = [{id: pick('+# to maximum Life'), tier: 1}, {id: pick('+# to Level of all Melee Skills'), tier: 1}];
  const s = planItem(E, {baseId: '2', targets, seed: 7, search: quick}).strategy;
  const b = Object.values(s.statusBuckets);
  assert.equal(b.reduce((a, x) => a + x.trials, 0), s.trials);
  assert.ok(Math.abs(b.reduce((a, x) => a + x.cost, 0) - s.totalSpentExalted) < 1e-6);
  for (const [k, x] of Object.entries(s.statusBuckets)) {
    assert.equal(x.trials, s.trialStatuses[k]);
    assert.ok(x.baseConsumedTrials <= x.trials);
    assert.equal(Object.values(x.baseConsumedReasons).reduce((a, n) => a + n, 0), x.baseConsumedTrials);
  }
});

test('a base counts as used up only once an operation has committed to it, whatever ended the trial', () => {
  // The real trial loop runs; only the policy's next-action choice is scripted per case.
  const extra = 'globalThis.__script=null;nextCraftAction=function(C,P,st,rt){return __script.shift()(st);};';
  const E = createEngine({extra});
  const base = E.BASES['2'];
  const C = E.planContext(base, [], [], [E.flatten(base.mods.find(m => m.name === '+# to maximum Life'), 1)], 82, 'normal', 'custom');
  const policy = {version: 1, stages: {}, scope: 'full', S: {label: 'scripted'}};
  const transmute = () => ({kind: 'transmute', side: 'any', minLvl: 0, ledger: {'orb:transmute': 1}});
  const fracture = () => ({kind: 'fracture', ledger: {'orb:fracture': 1}});
  const annul = () => ({kind: 'annul', side: 'prefix', ledger: {'orb:annul': 1}});
  const end = (status, reason) => () => ({kind: 'terminal', status, reason});
  const run = (steps, opts = {}) => {
    E.context.__script = steps.slice();
    const r = E.simTrial(C, policy, E.mulberry(3), opts);
    return [r.status, r.reason, r.operations, r.baseConsumed];
  };
  const signal = {aborted: false};
  // The step being cancelled has to be one the rules allow on the Magic item, or it would be refused before the
  // cancellation is looked at (a second Transmutation was used here until the trial loop learned to refuse it).
  const regal = () => ({kind: 'regal', side: 'any', minLvl: 0, ledger: {'orb:regal': 1}});
  const cancelAfterFirst = st => { signal.aborted = true; return regal(st); };
  const cases = [
    ['invalid state at the start', [end('failed', 'item_cannot_be_modified')], {}, ['failed', 'item_cannot_be_modified', 0, false]],
    ['ineligible currency at the start', [end('failed', 'ineligible_currency')], {}, ['failed', 'ineligible_currency', 0, false]],
    ['deadline before any operation', [transmute], {deadline: 1, now: () => 2}, ['censored', 'deadline', 0, false]],
    ['pre-commit failure at the start', [annul], {}, ['failed', 'no_removable_modifier', 0, false]],
    ['fracture refused at the start', [fracture], {}, ['failed', 'ineligible_fracture', 0, false]],
    ['terminal after one operation', [transmute, end('failed', 'no_legal_policy_action')], {}, ['failed', 'no_legal_policy_action', 1, true]],
    ['same terminal reason after one operation', [transmute, end('failed', 'ineligible_currency')], {}, ['failed', 'ineligible_currency', 1, true]],
    ['cancelled after one operation', [transmute, cancelAfterFirst], {signal}, ['censored', 'cancelled', 1, true]],
    ['action cap after one operation', [transmute, transmute], {maxActions: 1}, ['censored', 'action_cap', 1, true]],
    ['same pre-commit failure after one operation', [transmute, fracture], {}, ['failed', 'ineligible_fracture', 1, true]],
  ];
  for (const [name, steps, opts, want] of cases) assert.deepEqual(run(steps, opts), want, name);
});
