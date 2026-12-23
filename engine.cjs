'use strict';
// Node entry point for the planner's crafting engine (renderer/craft-engine.js + renderer/data.js + renderer/client-facts.js).
// Runs the same browser engine code in an isolated VM context, so the app and other tools share one engine.
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), crypto = require('node:crypto');
const DIR = path.join(__dirname, 'renderer');
const EXPORTS = ['BASES','ORBS','OMENS','PRICES','flatten','essFor','findConflict','methodOptions','planContext',
  'autoSimulate','candidateStrategies','runStrategy','simCtx','sMod','simTrial','legalAdd','mulberry','simSatisfies',
  'compileCraftPolicy','nextCraftAction','buildPolicyPlan','buildPlan','buildPerfectPlan','buildFinishPlan','buildJewelPlan',
  'policyRecipeStep','desecrationSection','desLedger','desecrateStep','desOnlyIntro','desAttempt','resetLedger',
  'ledgerPrice','finalBudget','budgetNote','shoppingListHTML','escapeHTML','priceSource','priceSourceNote',
  'craftLeagueKind','toolAvailable','toolAvailability','policyToolKeys','KIND_AVAILABILITY','STANDARD_ONLY_NAMES','BONES','BONE_TIERS','canSocketAugment',
  'CLIENT_FACTS','MIN_MOD_LVL','desOmenFor',
  // item state and rules
  'CRAFT_KINDS','craftLimits','addRefusal','simStateError','craftStart','craftSpec','craftRefusal','craftDraw','craftOutcomes',
  'craftResultState','craftMenu','legalCraftActions','finishInputError'];

function sources() {
  const data = fs.readFileSync(path.join(DIR, 'data.js'), 'utf8');
  const facts = fs.readFileSync(path.join(DIR, 'client-facts.js'), 'utf8');
  const engine = fs.readFileSync(path.join(DIR, 'craft-engine.js'), 'utf8');
  const sha = s => crypto.createHash('sha256').update(s).digest('hex');
  return {data, facts, engine, dataSha256: sha(data), factsSha256: sha(facts), engineSha256: sha(engine)};
}

// extra: more source text run in the same context (the test harness adds UI-only helpers).
function createEngine({extra = ''} = {}) {
  const src = sources();
  const ctx = vm.createContext({setTimeout, clearTimeout, console});
  vm.runInContext([src.data, src.facts, src.engine, extra,
    'globalThis.__E={' + EXPORTS.map(k => `${k}:typeof ${k}==="undefined"?undefined:${k}`).join(',') + '};'].join('\n'),
    ctx, {timeout: 10000});
  return {...ctx.__E, context: ctx, dataSha256: src.dataSha256, factsSha256: src.factsSha256, engineSha256: src.engineSha256};
}

// Plan a rare from structured targets: [{id, tier}] with tier 0 = T1 (the base's best tier).
// Runs the same strategy search as the app and returns plain data plus the engine's HTML recipe.
// league: 'challenge' (default) or 'standard'. Challenge plans never use Standard-only tools.
// serlesTriumph: true models the augment rune's '+1 Suffix Modifier allowed' (3 prefixes / 4 suffixes).
function planItem(E, {baseId, targets, itemLevel = 82, mode = 'custom', seed = 12345, search = {}, league = 'challenge', serlesTriumph = false}) {
  if (league !== 'challenge' && league !== 'standard') throw Error('Bad league: ' + league);
  const base = E.BASES[baseId];
  if (!base) throw Error('Unknown base: ' + baseId);
  const mods = targets.map(({id, tier = 0}) => {
    const raw = base.mods.find(m => m.id === id);
    if (!raw) throw Error(`No modifier ${id} on ${base.name}`);
    if (!Number.isInteger(tier) || tier < 0 || tier >= raw.tiers.length) throw Error(`Bad tier ${tier} for ${id}`);
    return E.flatten(raw, tier);
  });
  const conflict = E.findConflict(mods);
  if (conflict) return {ok: false, reason: 'conflicting-modifiers', conflict: conflict.map(m => m.id)};
  E.resetLedger();
  if (typeof serlesTriumph !== 'boolean') throw Error('serlesTriumph must be a boolean');
  if (serlesTriumph && !E.canSocketAugment(base)) return {ok: false, reason: 'no-augment-socket'};
  const C = E.planContext(base, [], [], mods, itemLevel, 'normal', mode, {extraSuffix: serlesTriumph});
  C.league = league;
  const result = E.autoSimulate(C, {seed, ...search});
  const choice = result.best || result.bestConditional || null;
  const recipeHtml = E.buildPolicyPlan(C, choice);
  const summary = choice && {label: choice.S && choice.S.label, qualified: !!choice.qualified,
    conditional: !result.best, successRate: choice.rate, meanCostExalted: choice.mean,
    completedTrials: choice.completedTrials, counts: choice.counts,
    // Every trial, not just completed ones: callers that cost a recipe below 100% completion need what the
    // unfinished trials spent and why they stopped. meanCostExalted stays the completed-trial mean only.
    // statusBuckets splits trials, spend, currency counts and reasons by status (completed, conditional, failed,
    // censored, unresolved), so a failed trial that used up its base is never mixed with a censored one.
    costBasis: choice.costBasis, trials: choice.n, excludedTrials: choice.excludedTrials,
    trialStatuses: choice.statuses, reasonCounts: choice.reasonCounts, statusBuckets: choice.byStatus,
    completedCostExalted: choice.completedCost, totalSpentExalted: choice.totalSpent,
    excludedCostExalted: choice.excludedCost, excludedCounts: choice.excludedCounts,
    p10CostExalted: choice.p10, medianCostExalted: choice.median, p90CostExalted: choice.p90};
  // JSON round trip: callers get plain data, not objects tied to the engine's VM context.
  return JSON.parse(JSON.stringify({ok: !!(choice && choice.qualified), reason: choice ? undefined : 'no-reliable-strategy', base: base.name, itemLevel, league,
    targets: mods.map(m => ({id: m.id, name: m.name, type: m.type, tier: m.tierLabel})),
    strategy: summary, budgetExalted: E.finalBudget(), recipeHtml,
    engineSha256: E.engineSha256, dataSha256: E.dataSha256, factsSha256: E.factsSha256}));
}

module.exports = {createEngine, planItem, sources};
