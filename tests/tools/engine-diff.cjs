#!/usr/bin/env node
'use strict';
// Compare two builds of the engine on seeded random crafts: same policies, same trial traces, same search result.
// Use it when a change must not alter what the planner does.
//
//   git show <older commit>:renderer/craft-engine.js > /tmp/old-engine.js
//   node tests/tools/engine-diff.cjs --old /tmp/old-engine.js [--old-facts <client-facts.js> | --old-facts none]
//        [--seed 1] [--count 300] [--trials 8] [--search-every 10] [--keep-tips]
//
// The older engine runs on today's renderer/data.js. Texts shown as tooltips (data-tip) are ignored unless
// --keep-tips is given, so a wording fix does not count as a behaviour change. Exit code 1 on any difference.
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const {createEngine} = require('../../engine.cjs');
const {randomCraft, contextOf, strategyOf} = require('../support/random-crafts.cjs');

const args = process.argv.slice(2), opt = (name, dflt) => { const i = args.indexOf('--' + name); return i < 0 ? dflt : args[i + 1]; };
const oldPath = opt('old'), seed0 = Number(opt('seed', 1)), count = Number(opt('count', 300)), trials = Number(opt('trials', 8));
const searchEvery = Number(opt('search-every', 10)), keepTips = args.includes('--keep-tips');
if (!oldPath) { console.error('Usage: engine-diff.cjs --old <older craft-engine.js> [--old-facts <file>|none] [--seed n] [--count n]'); process.exit(2); }

const NAMES = ['BASES', 'PRICES', 'flatten', 'findConflict', 'planContext', 'candidateStrategies', 'compileCraftPolicy', 'runStrategy',
  'autoSimulate', 'buildPolicyPlan', 'resetLedger', 'finalBudget', 'canSocketAugment'];
function loadOld() {
  const dir = path.join(__dirname, '../../renderer');
  const factsOpt = opt('old-facts', path.join(dir, 'client-facts.js'));
  const parts = [fs.readFileSync(path.join(dir, 'data.js'), 'utf8')];
  if (factsOpt !== 'none') parts.push(fs.readFileSync(factsOpt, 'utf8'));
  parts.push(fs.readFileSync(oldPath, 'utf8'), 'globalThis.__E={' + NAMES.map(k => `${k}:typeof ${k}==="undefined"?undefined:${k}`).join(',') + '};');
  const ctx = vm.createContext({setTimeout, clearTimeout, console});
  vm.runInContext(parts.join('\n'), ctx, {timeout: 20000});
  return ctx.__E;
}
const tips = s => keepTips ? s : String(s).replace(/ data-tip="[^"]*"/g, '');
const plain = x => JSON.stringify(x, (k, v) => typeof v === 'number' && !Number.isFinite(v) ? String(v) : v);

function runOne(E, craft, withSearch) {
  const out = {};
  const C = contextOf(E, craft), S = strategyOf(E, C, craft);
  out.strategy = plain(S);
  const policy = E.compileCraftPolicy(C, S);
  out.policy = plain({stages: policy.stages, tools: policy.tools, unavailable: policy.unavailableTools, scope: policy.scope, goalError: policy.goalError, orbFor: policy.orbFor, order: policy.targetOrder});
  const r = E.runStrategy(C, S, trials, craft.trialSeed, 0, 1, {trace: true});
  out.trials = plain({n: r.n, statuses: r.statuses, reasons: r.reasonCounts, counts: r.counts, mean: r.mean, total: r.totalSpent, byStatus: r.byStatus,
    trials: r.trials.map(t => ({status: t.status, reason: t.reason, cost: t.cost, counts: t.counts, actions: t.actions, operations: t.operations, end: t.terminalState, trace: t.trace}))});
  if (withSearch) {
    E.resetLedger();
    const C2 = contextOf(E, craft), res = E.autoSimulate(C2, {screenN: 24, finalN: 90, screenMs: 0, finalMs: 0, minTrials: 20, seed: craft.trialSeed});
    const choice = res.best || res.bestConditional;
    out.search = plain({candidates: res.candidates, tried: res.tried, best: choice && {label: choice.S.label, rate: choice.rate, mean: choice.mean, counts: choice.counts, statuses: choice.statuses, scope: choice.scope},
      finals: res.finals.map(f => [f.S.label, f.rate, f.mean, f.qualified])});
    out.recipe = tips(E.buildPolicyPlan(C2, choice));
    out.budget = plain(E.finalBudget());
  }
  return out;
}

const OLD = loadOld(), NEW = createEngine();
let same = 0, differ = 0, errors = 0; const shown = [];
for (let seed = seed0; seed < seed0 + count; seed++) {
  const craft = randomCraft(NEW, seed), withSearch = searchEvery > 0 && seed % searchEvery === 0;
  let a, b;
  try { a = runOne(OLD, craft, withSearch); } catch (e) { a = {error: String(e && e.message || e)}; }
  try { b = runOne(NEW, craft, withSearch); } catch (e) { b = {error: String(e && e.message || e)}; }
  if (a.error || b.error) errors++;
  const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(k => a[k] !== b[k]);
  if (!keys.length) { same++; continue; }
  differ++;
  if (shown.length < 5) {
    const k = keys[0], x = String(a[k]), y = String(b[k]); let i = 0; while (i < x.length && x[i] === y[i]) i++;
    shown.push(`seed ${seed} (${craft.base}, ilvl ${craft.itemLvl}, ${craft.rarity}, ${craft.league}): differs in ${keys.join(', ')}\n   old: …${x.slice(Math.max(0, i - 60), i + 120)}\n   new: …${y.slice(Math.max(0, i - 60), i + 120)}`);
  }
}
console.log(`seeds ${seed0} to ${seed0 + count - 1}: ${same} identical, ${differ} different, ${errors} with an error in either engine (errors are compared as results too)`);
shown.forEach(s => console.log(s));
process.exit(differ ? 1 : 0);
