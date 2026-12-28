'use strict';
// Loads the planner's engine (engine.cjs) plus the UI-only autoSimHTML into a Node VM so tests can call them.
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const repo = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(repo, 'renderer/index.html'), 'utf8');
const { createEngine } = require('../engine.cjs');
function cut(start, end) {
  const a = html.indexOf(start), b = a < 0 ? -1 : html.indexOf(end, a + start.length);
  if (a < 0 || b < 0) throw new Error(`marker missing: ${start} … ${end}`);
  return html.slice(a, b);
}
function load() {
  const extra = [
    cut('// The auto-simulator\'s verdict', '/* ===================== LIVE PRICES'),
    'globalThis.P={BASES,valueAskable,wantValue,tierFloor,withQuality,finishInputError,canSocketAugment:typeof canSocketAugment==="function"?canSocketAugment:null,flatten,essFor,findConflict,methodOptions,buildPlan,buildPerfectPlan,buildFinishPlan,buildJewelPlan,desecrationSection,state:()=>({craftTally}),simCtx,sMod,runStrategy,autoSimulate,candidateStrategies,methodOptionsRaw:methodOptions,simTrial,legalAdd,mulberry,simSatisfies,planContext,policyRecipeStep,desLedger,desecrateStep,desOnlyIntro,desAttempt:typeof desAttempt==="function"?desAttempt:null,resetLedger,ledgerPrice,finalBudget,budgetNote,shoppingListHTML,PRICES,autoSimHTML,compileCraftPolicy:typeof compileCraftPolicy==="function"?compileCraftPolicy:null,nextCraftAction:typeof nextCraftAction==="function"?nextCraftAction:null,autoSimulateAsync:typeof autoSimulateAsync==="function"?autoSimulateAsync:null,buildPolicyPlan:typeof buildPolicyPlan==="function"?buildPolicyPlan:null};',
  ].join('\n');
  const ctx = createEngine({extra}).context;
  const P = ctx.P;
  P.mod = (baseId, id, tier = 0) => {
    const b = P.BASES[baseId], raw = b.mods.find(m => m.id === id);
    if (!raw) throw new Error(`no mod ${id} on ${b.name}`);
    return P.flatten(raw, tier < 0 ? raw.tiers.length + tier : tier);
  };
  P.text = s => s.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  P.headings = s => [...s.matchAll(/<h4>(.*?)<\/h4>/gs)].map(m => P.text(m[1]));
  return P;
}
module.exports = { load };
