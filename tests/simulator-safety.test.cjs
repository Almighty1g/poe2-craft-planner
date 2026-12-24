'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {load} = require('./harness.cjs');
const P = load();
const raw = (id, type = 'prefix', extra = {}) => ({id, name: id, type, groups: [id], tags: [], tiers: [{t: 'T1', ilvl: 1, weight: 1, val: id}], ...extra});
const baseOf = (...mods) => ({name: 'Test Amulet', mods});
const flat = x => P.flatten(x, 0);
const strategy = (targets, extra = {}) => ({anchor: null, repl: null, orbFor: Object.fromEntries(targets.map(t => [t.id, 'exalt'])), order: targets.map(t => t.id), fracture: false, ...extra});
const zero = () => 0;

function ctx(base, start, targets, des = []) { return P.simCtx(base, 82, start, targets, des, 'finish'); }

test('sMod preserves crafted, fractured, and source identity; a natural roll does not satisfy a crafted keeper', () => {
  const r = raw('keeper'), t = {...flat(r), crafted: true, isKeeper: true};
  const stateMod = P.sMod({...t, fractured: true, source: 'essence:Verified'}, 0);
  assert.equal(stateMod.crafted, true);
  assert.equal(stateMod.fractured, true);
  assert.equal(stateMod.source, 'essence:Verified');
  const C = ctx(baseOf(r), {rarity: 'rare', mods: [P.sMod(flat(r), 0)]}, [t]);
  const result = P.simTrial(C, strategy([t]), zero, {trace: true});
  assert.equal(result.ok, false);
  assert.equal(result.status, 'unresolved');
  assert.equal(result.reason, 'missing_crafted_keeper_provenance');
});

test('an unwanted fractured affix fails before a false terminal success or any spending', () => {
  const a = raw('wanted'), b = raw('unwanted', 'suffix'), t = flat(a);
  const C = ctx(baseOf(a, b), {rarity: 'rare', mods: [P.sMod(t, 0), P.sMod(flat(b), 0, {fractured: true})]}, [t]);
  const r = P.simTrial(C, strategy([t]), zero, {trace: true});
  assert.equal(r.status, 'failed');
  assert.equal(r.reason, 'unwanted_fractured_modifier');
  assert.equal(r.cost, 0);
  assert.equal(r.trace.length, 0);
});

test('legalAdd checks both special caps, all groups, side caps, and total capacity', () => {
  const p = P.sMod(flat(raw('p')), 0, {crafted: true});
  const s = P.sMod(flat(raw('s', 'suffix')), 0, {crafted: true});
  assert.equal(P.legalAdd({rarity: 'rare', mods: [p]}, s, 3), false);
  const d = {...p, crafted: false, des: true}, otherDes = {...s, crafted: false, des: true};
  assert.equal(P.legalAdd({rarity: 'rare', mods: [d]}, otherDes, 3), false);
  assert.equal(P.legalAdd({rarity: 'rare', mods: [{...p, groups: ['a', 'shared']}]}, {...s, crafted: false, groups: ['shared']}, 3), false);
  assert.equal(P.legalAdd({rarity: 'magic', mods: [{...p, crafted: false}]}, P.sMod(flat(raw('p2')), 0), 3), false);
  const full = ['a', 'b', 'c', 'd'].map((id, i) => P.sMod(flat(raw(id, i < 2 ? 'prefix' : 'suffix')), 0));
  assert.equal(P.legalAdd({rarity: 'rare', mods: full}, P.sMod(flat(raw('next', 'suffix')), 0), 2), false);
});

test('an illegal starting crafted state cannot reach success', () => {
  const a = raw('a'), b = raw('b', 'suffix'), targets = [flat(a), flat(b)];
  const C = ctx(baseOf(a, b), {rarity: 'rare', mods: targets.map(t => P.sMod(t, 0, {crafted: true}))}, targets);
  const r = P.simTrial(C, strategy(targets), zero);
  assert.equal(r.status, 'failed');
  assert.equal(r.reason, 'illegal_affix_state');
  assert.equal(r.cost, 0);
});

test('mirrored status survives snapshots and blocks any required modification before spending', () => {
  const rawTarget = raw('target'), target = flat(rawTarget);
  const C = ctx(baseOf(rawTarget), {rarity: 'rare', mirrored: true, mods: []}, [target]);
  const r = P.simTrial(C, strategy([target]), zero, {trace: true});
  assert.equal(r.status, 'failed');
  assert.equal(r.reason, 'item_cannot_be_modified');
  assert.equal(r.terminalState.mirrored, true);
  assert.equal(r.cost, 0);
  assert.equal(r.trace.length, 0);
});

test('existing crafted keeper blocks a replacement essence before paying; ordinary fallback preserves it', () => {
  const targetRaw = raw('target', 'prefix', {ess: [{n: 'Verified Replacement', kind: 'r', alt: false, lvl: 1, ti: 0}]}),
    keeperRaw = raw('crafted', 'suffix'), junkRaw = raw('junk');
  const t = flat(targetRaw), k = {...flat(keeperRaw), crafted: true, isKeeper: true};
  const C = ctx(baseOf(targetRaw, keeperRaw, junkRaw), {rarity: 'rare', mods: [P.sMod(k, 0), P.sMod(flat(junkRaw), 0)]}, [t, k]);
  assert.ok(P.candidateStrategies(C).every(s => !s.anchor && !s.repl));
  const r = P.simTrial(C, strategy([t, k], {repl: t.id}), zero, {trace: true});
  assert.equal(r.status, 'completed');
  assert.equal(r.counts['ess:Verified Replacement'], undefined);
  assert.equal(r.terminalState.mods.filter(m => m.crafted).length, 1);
  assert.equal(r.terminalState.mods.find(m => m.id === k.id).crafted, true);
});

test('replacement policy clears other-side junk first and its actual output occupies the crafted slot', () => {
  const targetRaw = raw('target', 'prefix', {ess: [{n: 'Verified Replacement', kind: 'r', alt: false, lvl: 1, ti: 0}]}),
    junkP = raw('junkP'), junkS = raw('junkS', 'suffix');
  const t = flat(targetRaw), C = ctx(baseOf(targetRaw, junkP, junkS), {rarity: 'rare', mods: [P.sMod(flat(junkP), 0), P.sMod(flat(junkS), 0)]}, [t]);
  const S = strategy([t], {repl: t.id}), policy = P.compileCraftPolicy(C, S);
  const r = P.simTrial(C, policy, zero, {trace: true});
  assert.equal(r.status, 'completed');
  assert.equal(r.trace[0].stageId, 'cleanup_before_swap');
  assert.equal(r.trace[0].side, 'suffix');
  assert.equal(r.trace[1].stageId, 'essence_swap');
  assert.equal(r.trace.length, 2);
  assert.equal(r.terminalState.mods[0].crafted, true);
  assert.equal(r.terminalState.mods[0].source, 'essence:Verified Replacement');
  assert.equal(r.counts['ess:Verified Replacement'], 1);
  for (const event of r.trace) assert.ok(policy.stages.some(stage => stage.id === event.stageId));
});

test('Magic-to-Rare essence uses the verified output and skips its payment when the target is already present', () => {
  const targetRaw = raw('target', 'prefix', {ess: [{n: 'Verified Upgrade', kind: 'u', alt: false, lvl: 1, ti: 0}]}), junk = raw('junk', 'suffix');
  const t = flat(targetRaw), b = baseOf(targetRaw, junk);
  let C = ctx(b, {rarity: 'magic', mods: [P.sMod(flat(junk), 0)]}, [t]);
  let r = P.simTrial(C, strategy([t], {anchor: t.id}), zero, {trace: true});
  assert.equal(r.status, 'completed');
  assert.equal(r.trace[0].stageId, 'anchor_cleanup');
  assert.equal(r.trace[1].stageId, 'essence_anchor');
  assert.equal(r.terminalState.mods[0].crafted, true);
  C = ctx(b, {rarity: 'magic', mods: [P.sMod(t, 0)]}, [t]);
  r = P.simTrial(C, strategy([t], {anchor: t.id}), zero, {trace: true});
  assert.equal(r.status, 'completed');
  assert.equal(r.counts['ess:Verified Upgrade'], undefined);
  assert.equal(r.counts['orb:regal'], 1);
});

test('a lost desecrated keeper is unresolved, never purchased as a deterministic restoration', () => {
  const des = raw('des', 'prefix', {des: true}), junk = raw('junk'), d = flat(des), j = flat(junk);
  const C = ctx(baseOf(des, junk), {rarity: 'rare', mods: [P.sMod(d, 0), P.sMod(j, 0)]}, [], [{id: d.id, keeper: true, state: P.sMod(d, 0), attempt: {'bone:Preserved Collarbone': 1}}]);
  const r = P.simTrial(C, strategy([]), zero, {trace: true});
  assert.equal(r.status, 'unresolved');
  assert.equal(r.reason, 'lost_desecrated_keeper');
  assert.equal(r.terminalState.mods.some(m => m.id === d.id), false);
  assert.ok(!Object.keys(r.counts).some(k => k.startsWith('bone:')));
  const summary = P.runStrategy(C, strategy([]), 100, 17, 0, 20);
  assert.ok(summary.unresolved > 0);
  assert.equal(summary.qualified, false);
});

test('new desecration produces a qualified conditional preparation only, never a full-goal winner', () => {
  const ordinary = raw('ordinary'), des = raw('des', 'suffix', {des: true}), t = flat(ordinary);
  const C = ctx(baseOf(ordinary, des), {rarity: 'rare', mods: [P.sMod(t, 0)]}, [t]);
  C.desTargets = [flat(des)];
  const result = P.autoSimulate(C, {screenMs: 0, finalMs: 0, screenN: 12, finalN: 100, seed: 1});
  assert.equal(result.best, null);
  assert.ok(result.bestConditional);
  assert.equal(result.bestConditional.scope, 'ordinary');
  assert.equal(result.bestConditional.ok, 0);
  assert.equal(result.bestConditional.conditional, 100);
  assert.ok(!Object.keys(result.bestConditional.counts).some(k => k.startsWith('bone:')));
});

test('inadequate sample size does not produce a winner despite a 100% observed rate', () => {
  const r = raw('already'), t = flat(r), C = ctx(baseOf(r), {rarity: 'rare', mods: [P.sMod(t, 0)]}, [t]);
  const result = P.autoSimulate(C, {screenMs: 0, finalMs: 0, screenN: 2, finalN: 3});
  assert.ok(result.finals.every(r => r.rate === 1));
  assert.equal(result.best, null);
  assert.equal(result.bestConditional, null);
});

test('a sufficient sample of failed trials still produces no winner', () => {
  const wanted = raw('wanted'), junk = raw('junk', 'suffix'), t = flat(wanted);
  const C = ctx(baseOf(wanted, junk), {rarity: 'rare', mods: [P.sMod(t, 0), P.sMod(flat(junk), 0, {fractured: true})]}, [t]);
  const result = P.autoSimulate(C, {screenMs: 0, finalMs: 0, screenN: 10, finalN: 100});
  assert.ok(result.finals.every(r => r.n === 100 && r.failed === 100 && r.rate === 0));
  assert.equal(result.best, null);
  assert.equal(result.bestConditional, null);
});

test('the exact fracture policy executes once, preserves its random result, and counts a crafted modifier as fracturable', () => {
  const rawMods = ['a', 'b', 'c', 'd', 'e', 'f'].map((id, i) => raw(id, [0, 1, 4].includes(i) ? 'prefix' : 'suffix'));
  const targets = rawMods.map(flat), base = baseOf(...rawMods), S = strategy(targets, {fracture: true});
  let C = ctx(base, {rarity: 'rare', mods: targets.slice(0, 4).map(t => P.sMod(t, 0))}, targets);
  let r = P.simTrial(C, S, zero, {trace: true});
  assert.equal(r.status, 'completed');
  assert.equal(r.trace[0].stageId, 'fracture');
  assert.equal(r.trace.filter(a => a.kind === 'fracture').length, 1);
  assert.equal(r.terminalState.mods.filter(m => m.fractured).length, 1);
  assert.equal(r.terminalState.mods.find(m => m.id === 'a').fractured, true);
  // With a crafted modifier among the four the orb is used as well (it was skipped while that was an open question),
  // and with this draw it locks the crafted one.
  C = ctx(base, {rarity: 'rare', mods: targets.slice(0, 4).map((t, i) => P.sMod(t, 0, {crafted: i === 0}))}, targets.map((t, i) => i === 0 ? Object.assign({}, t, {crafted: true}) : t));
  r = P.simTrial(C, S, zero, {trace: true});
  assert.equal(r.status, 'completed');
  assert.equal(r.counts['orb:fracture'], 1);
  const locked = r.terminalState.mods.find(m => m.fractured);
  assert.equal(locked.id, 'a'); assert.equal(locked.crafted, true);
});

test('censored spending is explicitly excluded from completion counts, means, and percentiles', () => {
  const r = raw('target'), t = flat(r), C = ctx(baseOf(r), {rarity: 'normal', mods: []}, [t]);
  const result = P.runStrategy(C, strategy([t]), 3, 1, 0, 1, {maxActions: 1, trace: true});
  assert.equal(result.completedTrials, 0);
  assert.equal(result.censored, 3);
  assert.equal(result.excludedTrials, 3);
  assert.equal(result.median, null);
  assert.equal(result.mean, Infinity);
  assert.equal(Object.keys(result.counts).length, 0);
  assert.equal(result.excludedCounts['orb:transmute'], 3);
  assert.ok(result.excludedCost > 0);
  assert.equal(result.perSuccess, result.mean);
});

test('deadline is enforced within a trial and never overridden by minimum sample count', () => {
  // A target that can roll but practically never does (1 against a million million), so the trial is as long as it is
  // allowed to be. It used to be a target with no weight at all, which the engine now refuses before any trial.
  const target = raw('target'), junk = raw('junk', 'prefix', {tiers: [{t: 'T1', ilvl: 1, weight: 1e12, val: 'junk'}]}), t = flat(target);
  const C = ctx(baseOf(junk, target), {rarity: 'rare', mods: []}, [t]);
  let tick = 0;
  const result = P.simTrial(C, strategy([t]), zero, {deadline: 20, now: () => ++tick, maxActions: 60000});
  assert.equal(result.status, 'censored');
  assert.equal(result.reason, 'deadline');
  assert.ok(result.actions < 30);
  const expired = P.runStrategy(C, strategy([t]), 1000, 1, 10, 100, {now: () => 10});
  assert.equal(expired.n, 0);
  assert.equal(expired.qualified, false);
});

test('async search yields within long trials and honours cancellation without electing a winner', async () => {
  // A target that can roll but practically never does (1 against a million million), so the trial is as long as it is
  // allowed to be. It used to be a target with no weight at all, which the engine now refuses before any trial.
  const target = raw('target'), junk = raw('junk', 'prefix', {tiers: [{t: 'T1', ilvl: 1, weight: 1e12, val: 'junk'}]}), t = flat(target);
  const C = ctx(baseOf(junk, target), {rarity: 'rare', mods: []}, [t]);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10), started = Date.now();
  try {
    const result = await P.autoSimulateAsync(C, {screenMs: 0, finalMs: 0, screenN: 100, finalN: 400, signal: controller.signal});
    assert.equal(result.cancelled, true);
    assert.equal(result.best, null);
    assert.equal(result.bestConditional, null);
    assert.ok(Date.now() - started < 1500, 'cancellation must be checked inside a long trial');
  } finally { clearTimeout(timer); }
});
