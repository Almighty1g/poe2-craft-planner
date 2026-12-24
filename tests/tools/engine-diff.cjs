#!/usr/bin/env node
'use strict';
// Compare two builds of the engine on seeded random crafts: same policies, same trial traces, same search result.
// Use it when a change must not alter what the planner does.
//
//   git show <older commit>:renderer/craft-engine.js > /tmp/old-engine.js
//   node tests/tools/engine-diff.cjs --old /tmp/old-engine.js [--old-facts <client-facts.js> | --old-facts none]
//        [--seed 1] [--count 300] [--trials 8] [--search-every 10] [--keep-tips]
//   node tests/tools/engine-diff.cjs --old /tmp/old-engine.js --scripted [--seed 1] [--count 2000]
//
// --scripted leaves the policy out: each seed makes a random item (legal or not) and a random list of actions,
// and both engines must do exactly the same with it, step by step, down to the next random number drawn.
// It reaches the trial loop's failure paths that no real policy asks for.
// --sided-annul with --scripted: every scripted Annulment carries a side omen. Use it when the older engine does
// not know the Annulment without an omen (before the common-orbs branch it answered "nothing to remove").
// --new-options '{"essencesBelowLevel":false}': options that every craft of the new engine gets (as simCtx takes them).
// Use it to show that a new rule is the only difference: with the rule turned off the two engines have to agree.
// --allow-refusals a,b with --scripted: when the new engine is meant to refuse more than the old one, a script
// counts as "stricter as intended" if the new engine did exactly what the old one did up to a step that it
// refuses with one of these reasons. Anything else is still a difference.
//
// The older engine runs on today's renderer/data.js. Texts shown as tooltips (data-tip) are ignored unless
// --keep-tips is given, so a wording fix does not count as a behaviour change. Exit code 1 on any difference.
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const {createEngine} = require('../../engine.cjs');
const {randomCraft, contextOf, strategyOf, prng, pick} = require('../support/random-crafts.cjs');

const args = process.argv.slice(2), opt = (name, dflt) => { const i = args.indexOf('--' + name); return i < 0 ? dflt : args[i + 1]; };
const oldPath = opt('old'), seed0 = Number(opt('seed', 1)), count = Number(opt('count', 300)), trials = Number(opt('trials', 8));
const searchEvery = Number(opt('search-every', 10)), keepTips = args.includes('--keep-tips'), scripted = args.includes('--scripted');
const sidedAnnul = args.includes('--sided-annul');
const allowRefusals = new Set(String(opt('allow-refusals', '')).split(',').filter(Boolean));
// Do two results differ only in the texts of the policy's stages and of the recipe?
function wordingOnly(a, b) {
  if (a.policy == null || b.policy == null) return false;
  const bare = p => JSON.stringify(JSON.parse(p), (k, v) => k === 'condition' ? undefined : v);
  return bare(a.policy) === bare(b.policy);
}
// Did the new engine only stop earlier, at a step it now refuses for an allowed reason?
function stricterAsIntended(a, b) {
  if (!allowRefusals.size || !a.result || !b.result) return false;
  const o = JSON.parse(a.result), n = JSON.parse(b.result);
  if (n.status !== 'failed' || !allowRefusals.has(n.reason) || n.trace.length > o.trace.length) return false;
  return n.trace.every((step, i) => JSON.stringify(step) === JSON.stringify(o.trace[i]));
}
if (!oldPath) { console.error('Usage: engine-diff.cjs --old <older craft-engine.js> [--old-facts <file>|none] [--seed n] [--count n]'); process.exit(2); }

const NAMES = ['BASES', 'PRICES', 'flatten', 'findConflict', 'planContext', 'candidateStrategies', 'compileCraftPolicy', 'runStrategy',
  'autoSimulate', 'buildPolicyPlan', 'resetLedger', 'finalBudget', 'canSocketAugment', 'sMod', 'simTrial', 'mulberry'];
// In scripted mode the policy's choice is replaced by the next action of a list the test supplies.
const SCRIPTED = scripted ? `globalThis.__script=[];nextCraftAction=function(C,P,st,rt){
  const a=globalThis.__script.shift(); if(!a) return {kind:"terminal",status:"failed",reason:"script_end"};
  if(a.out){ const raw=C.base.mods.find(m=>m.id===a.out.id); a.output=sMod(raw,a.out.ti,{crafted:true,source:"essence:"+a.out.name}); delete a.out; }
  return a;};` : '';
function loadOld() {
  const dir = path.join(__dirname, '../../renderer');
  const factsOpt = opt('old-facts', path.join(dir, 'client-facts.js'));
  const parts = [fs.readFileSync(path.join(dir, 'data.js'), 'utf8')];
  if (factsOpt !== 'none') parts.push(fs.readFileSync(factsOpt, 'utf8'));
  parts.push(fs.readFileSync(oldPath, 'utf8'), SCRIPTED, 'globalThis.__E={' + NAMES.map(k => `${k}:typeof ${k}==="undefined"?undefined:${k}`).join(',') + '};');
  const ctx = vm.createContext({setTimeout, clearTimeout, console});
  vm.runInContext(parts.join('\n'), ctx, {timeout: 20000});
  return Object.assign(ctx.__E, {context: ctx});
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

// A random item and a random list of actions, as plain data. Half the scripts are "tame": a legal item and
// actions that suit its rarity, so that many steps are carried out. The other half are wild: illegal items
// and actions on the wrong item, to reach every failure path.
function randomScript(E, craft, seed) {
  const R = prng(seed ^ 0x5bd1e995), base = E.BASES[craft.baseId], chance = p => R() < p, tame = chance(0.5);
  const usable = base.mods.filter(m => m.tiers.length && !m.essOnly), des = usable.filter(m => m.des), plainMods = usable.filter(m => !m.des);
  const anyMod = () => pick(R, chance(0.1) && des.length ? des : plainMods.length ? plainMods : usable);
  const cap = base.jewel ? 2 : 3, mods = [];
  let rarity = pick(R, ['normal', 'magic', 'rare', 'rare', 'rare']);
  if (tame) {
    const room = rarity === 'rare' ? cap : rarity === 'magic' ? 1 : 0, want = Math.floor(R() * (2 * room + 1));
    for (let tries = 0; tries < 30 && mods.length < want; tries++) {
      const raw = pick(R, plainMods.length ? plainMods : usable), taken = mods.map(m => base.mods.find(x => x.id === m.id));
      if (taken.filter(x => x.type === raw.type).length >= room) continue;
      if (taken.some(x => x.id === raw.id || (x.groups || []).some(g => (raw.groups || []).includes(g)))) continue;
      mods.push({id: raw.id, ti: Math.floor(R() * raw.tiers.length), crafted: false, fractured: false});
    }
    if (mods.length && chance(0.1)) pick(R, mods).fractured = true;
    if (mods.length && chance(0.1)) pick(R, mods).crafted = true;
  } else {
    const n = chance(0.15) ? 0 : Math.floor(R() * (chance(0.1) ? 9 : 6));
    for (let i = 0; i < n; i++) {
      const raw = anyMod();
      if (mods.some(m => m.id === raw.id) && !chance(0.1)) continue;      // a duplicate is rare, not impossible
      mods.push({id: raw.id, ti: Math.floor(R() * raw.tiers.length), crafted: chance(0.1), fractured: chance(0.1)});
    }
    if (!mods.length && chance(0.5)) rarity = 'normal';
  }
  const start = {rarity, mods, corrupted: !tame && chance(0.04), sanctified: !tame && chance(0.03), mirrored: !tame && chance(0.03)};
  const sides = ['prefix', 'suffix'], essences = [...new Set(base.mods.filter(m => !m.essOnly).flatMap(m => (m.ess || []).map(e => e.n)))];
  const output = () => { const raw = anyMod(); return {id: raw.id, ti: Math.floor(R() * raw.tiers.length), name: essences.length ? pick(R, essences) : 'Essence'}; };
  const makers = {
    transmute: () => ({kind: 'transmute', side: 'any', minLvl: 0, ledger: {'orb:transmute': 1}}),
    regal: () => { const side = pick(R, ['any', 'any', 'prefix', 'suffix']); return {kind: 'regal', side, minLvl: 0, ledger: side === 'any' ? {'orb:regal': 1} : {'orb:regal': 1, ['omen:' + (side === 'prefix' ? 'sin_coronation' : 'dex_coronation')]: 1}}; },
    exalt: () => { const orb = pick(R, ['exalt', 'exalt', 'gexalt', 'pexalt']), side = pick(R, ['any', 'prefix', 'suffix', 'prefix', 'suffix']);
      return {kind: 'exalt', orb, side, minLvl: {exalt: 0, gexalt: 35, pexalt: 50}[orb], targetId: chance(0.5) ? anyMod().id : undefined,
        ledger: side === 'any' ? {['orb:' + orb]: 1} : {['orb:' + orb]: 1, ['omen:' + (side === 'prefix' ? 'sin_exalt' : 'dex_exalt')]: 1}}; },
    annul: () => { const side = pick(R, tame || sidedAnnul ? sides : ['prefix', 'suffix', 'prefix', 'suffix', 'any']); return {kind: 'annul', side, ledger: side === 'any' ? {'orb:annul': 1} : {'orb:annul': 1, ['omen:' + (side === 'prefix' ? 'sin_annul' : 'dex_annul')]: 1}}; },
    essence_upgrade: () => { const out = output(); return {kind: 'essence_upgrade', targetId: out.id, out, ledger: {['ess:' + out.name]: 1}}; },
    essence_replace: () => { const out = output(), side = pick(R, sides); return {kind: 'essence_replace', targetId: out.id, side, out, ledger: {['ess:' + out.name]: 1, ['omen:' + (side === 'prefix' ? 'sin_cryst' : 'dex_cryst')]: 1}}; },
    fracture: () => ({kind: 'fracture', ledger: {'orb:fracture': 1}}),
    terminal: () => ({kind: 'terminal', status: pick(R, ['completed', 'failed', 'unresolved', 'conditional']), reason: pick(R, ['targets_satisfied', 'no_legal_policy_action', 'item_cannot_be_modified'])}),
    unknown: () => ({kind: 'vaal', ledger: {'orb:vaal': 1}}),
  };
  const WILD = {transmute: 3, regal: 4, exalt: 12, annul: 9, essence_upgrade: 3, essence_replace: 3, fracture: 3, terminal: 0.4, unknown: 0.3};
  // Tame scripts follow the rarity the item should have by then, assuming each step worked.
  const TAME = {normal: {transmute: 1}, magic: {regal: 6, essence_upgrade: 2, annul: 1.5, exalt: 0.2},
    rare: {exalt: 10, annul: 6, fracture: 2, essence_replace: 1.5, regal: 0.2, transmute: 0.1}};
  const actions = [], len = 1 + Math.floor(R() * (tame ? 30 : 14));
  for (let i = 0; i < len; i++) {
    const table = tame ? TAME[rarity] : WILD, total = Object.values(table).reduce((x, y) => x + y, 0);
    let r = R() * total, kind = Object.keys(table)[0];
    for (const [k, w] of Object.entries(table)) { kind = k; if (r <= w) break; r -= w; }
    actions.push({stageId: 'script' + i, ...makers[kind]()});
    if (tame && kind === 'transmute' && rarity === 'normal') rarity = 'magic';
    else if (tame && (kind === 'regal' || kind === 'essence_upgrade') && rarity === 'magic') rarity = 'rare';
  }
  return {start, actions, maxActions: chance(0.1) ? Math.floor(R() * 6) : 400, league: chance(0.5) ? 'standard' : craft.league, trialSeed: Math.floor(R() * 1e9)};
}
function runScript(E, craft, script) {
  const C = contextOf(E, craft), base = E.BASES[craft.baseId];
  C.league = script.league;
  C.start = {rarity: script.start.rarity, corrupted: script.start.corrupted, sanctified: script.start.sanctified, mirrored: script.start.mirrored,
    mods: script.start.mods.map(m => E.sMod(base.mods.find(x => x.id === m.id), m.ti, {crafted: m.crafted, fractured: m.fractured}))};
  const policy = E.compileCraftPolicy(C, strategyOf(E, C, craft));
  E.context.__script = JSON.parse(JSON.stringify(script.actions));
  const R = E.mulberry(script.trialSeed), t = E.simTrial(C, policy, R, {trace: true, maxActions: script.maxActions});
  return {result: plain({status: t.status, reason: t.reason, cost: t.cost, counts: t.counts, actions: t.actions, operations: t.operations,
    baseConsumed: t.baseConsumed, end: t.terminalState, trace: t.trace, unread: E.context.__script.length, nextRandom: [R(), R(), R()]})};
}

const newOptions = opt('new-options', '');
const WITH_OPTIONS = newOptions ? `{const make=simCtx; simCtx=function(b,l,s,t,d,m,o){ return make(b,l,s,t,d,m,Object.assign({},o,${JSON.stringify(JSON.parse(newOptions))})); };}` : '';
const OLD = loadOld(), NEW = createEngine({extra: [scripted ? SCRIPTED : '', WITH_OPTIONS].join('\n')});
let same = 0, differ = 0, errors = 0, stricter = 0, wording = 0; const differing = []; const shown = [], seen = {kinds: {}, ends: {}}, stricterBy = {};
for (let seed = seed0; seed < seed0 + count; seed++) {
  const craft = randomCraft(NEW, seed), withSearch = searchEvery > 0 && seed % searchEvery === 0;
  const script = scripted ? randomScript(NEW, craft, seed) : null;
  let a, b;
  try { a = scripted ? runScript(OLD, craft, script) : runOne(OLD, craft, withSearch); } catch (e) { a = {error: String(e && e.message || e)}; }
  try { b = scripted ? runScript(NEW, craft, script) : runOne(NEW, craft, withSearch); } catch (e) { b = {error: String(e && e.message || e)}; }
  if (scripted && b.result) { const r = JSON.parse(b.result); seen.ends[r.status + ':' + r.reason] = (seen.ends[r.status + ':' + r.reason] || 0) + 1; r.trace.forEach(s => seen.kinds[s.kind] = (seen.kinds[s.kind] || 0) + 1); }
  if (a.error || b.error) errors++;
  const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(k => a[k] !== b[k]);
  if (!keys.length) { same++; continue; }
  // A change of wording only: the plan's texts differ, what the planner does is the same.
  if (!scripted && keys.every(k => k === 'policy' || k === 'recipe') && wordingOnly(a, b)) { wording++; continue; }
  if (scripted && stricterAsIntended(a, b)) { stricter++; const r = JSON.parse(b.result).reason; stricterBy[r] = (stricterBy[r] || 0) + 1; continue; }
  differ++; differing.push(seed);
  if (shown.length < 5) {
    const k = keys[0], x = String(a[k]), y = String(b[k]); let i = 0; while (i < x.length && x[i] === y[i]) i++;
    shown.push(`seed ${seed} (${craft.base}, ilvl ${craft.itemLvl}, ${craft.rarity}, ${craft.league}): differs in ${keys.join(', ')}\n   old: …${x.slice(Math.max(0, i - 60), i + 120)}\n   new: …${y.slice(Math.max(0, i - 60), i + 120)}`);
  }
}
console.log(`${scripted ? 'scripted, ' : ''}seeds ${seed0} to ${seed0 + count - 1}: ${same} identical, ${differ} different, ${errors} with an error in either engine (errors are compared as results too)`);
if (wording) console.log(`same behaviour, different wording of the plan's texts: ${wording}`);
if (differing.length) console.log('different seeds:', differing.join(' '));
if (stricter) console.log(`stricter as intended (same up to a step the new engine refuses): ${stricter}`, JSON.stringify(stricterBy));
if (scripted) { console.log('steps carried out, by kind:', JSON.stringify(seen.kinds)); console.log('how the scripts ended:', JSON.stringify(seen.ends)); }
shown.forEach(s => console.log(s));
process.exit(differ ? 1 : 0);
