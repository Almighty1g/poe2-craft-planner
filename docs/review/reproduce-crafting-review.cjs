#!/usr/bin/env node
'use strict';

// Read-only diagnostics for review of e60783805669023a5667919323e8e6a5527c863d.
// Run from any directory: node /path/to/repo/docs/review/reproduce-crafting-review.cjs
// No dependencies, network, app startup, random simulations, or file writes.
// These print observed behavior, not production test assertions or game validation.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');

const repo = path.resolve(__dirname, '../..');
const html = fs.readFileSync(path.join(repo, 'renderer/index.html'), 'utf8');
const data = fs.readFileSync(path.join(repo, 'renderer/data.js'), 'utf8');
function cut(start, end) {
  const first = html.indexOf(start);
  const last = first < 0 ? -1 : html.indexOf(end, first + start.length);
  assert(first >= 0 && last > first, `Source markers changed: ${start} ... ${end}`);
  return html.slice(first, last);
}
const context = vm.createContext({});
vm.runInContext([
  data,
  cut('const ORBS =', '/* MOD DATA'),
  'const PRICES={loaded:false,byName:{},rates:{},display:"exalted"};',
  cut('function flatten(', 'function selected('),
  cut('function findConflict(', 'let lastBase='),
  cut('function exPrice(', '</script>'),
  'globalThis.audit={BASES,flatten,findConflict,methodOptions,buildPlan,',
  'buildPerfectPlan,desecrationSection,readState:()=>({craftTally,simModel})};'
].join('\n'), context, {timeout: 5000});
const a = context.audit;
assert(a && typeof a.buildPlan === 'function', 'Crafting functions were not loaded');
const base = a.BASES['2']; // Amulet
assert.equal(base.name, 'Amulet');
function mod(id, from = base, tier = 0) {
  const raw = from.mods.find(m => m.id === id);
  assert(raw && raw.tiers[tier], `Missing fixture mod/tier: ${from.name}/${id}/${tier}`);
  return a.flatten(raw, tier);
}
const plain = s => s.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
const headings = s => [...s.matchAll(/<h4>(.*?)<\/h4>/gs)].map(m => plain(m[1]));
const emit = (name, result) => console.log(`${name} ${JSON.stringify(result)}`);

// A target without an essence is assigned as an anchor but never obtained.
const minion = mod('5071');
let plan = a.buildPlan(base, [], [minion]);
emit('SINGLE_NON_ESSENCE_TARGET', {
  target: minion.name,
  additionSteps: headings(plan).filter(h => h.startsWith('Add ')),
  startsWithTransmutationAndRegal: plan.includes('Create a Rare base to build on'),
  simulatedTargetRolls: a.readState().simModel.mods.length
});

// Six requested mods are added after the Transmutation/Regal random affixes.
const six = ['5724', '5725', '5069', '5049', '5050', '5055'].map(id => mod(id));
plan = a.buildPerfectPlan(base, six.filter(m => m.type === 'prefix'), six.filter(m => m.type === 'suffix'));
emit('SIX_TARGET_PERFECT_PLAN', {
  targets: six.map(m => m.name),
  startsWithTransmutationAndRegal: plan.includes('No Essence anchor for these mods'),
  earnSteps: headings(plan).filter(h => h.startsWith('Earn T1:')).length,
  conditionalBankInstructions: (plan.match(/3 · Bank it:/g) || []).length,
  note: 'Bank instructions are conditional recommendations, not executed fractures.'
});

// Compare the displayed budget to the same plan's geometric-cost model.
plan = a.buildPerfectPlan(base, [], [minion]);
const budget = /<b>~([\d,]+) ex<\/b><span>rough currency budget/.exec(plan);
assert(budget, 'Budget output markup changed');
const model = a.readState().simModel;
const analyticMean = model.fixed + model.mods.reduce((sum, m) =>
  sum + m.tryCost / m.p + m.missCost * (1 - m.p) / m.p, 0);
emit('PERFECT_BUDGET_VS_MODEL', {
  target: minion.name,
  pricesLoaded: false,
  displayedEx: Number(budget[1].replace(/,/g, '')),
  modelAnalyticMeanEx: Math.round(analyticMean),
  model: JSON.parse(JSON.stringify(model)),
  note: 'The analytic mean describes this code model; it is not a corrected game-cost estimate.'
});

const life = mod('5042');
plan = a.buildPlan(base, [life], []);
emit('ESSENCE_GUARANTEE', {
  target: life.name,
  mappedEssence: life.essence,
  planPromisesSelectedTier: plan.includes(`guarantees ${life.name}`),
  note: 'The checked-in mapping stores an essence name without its output tier or alternatives.'
});

const doubleDes = ['5859', '5862'].map(id => mod(id));
const bothDes = a.desecrationSection(base, doubleDes);
const oneDes = a.desecrationSection(base, [doubleDes[1]]);
const targetsBlock = /<ul class="destargets">([\s\S]*?)<\/ul>/.exec(oneDes);
const numberedBlock = /<ol class="dessteps">([\s\S]*?)<\/ol>/.exec(oneDes);
assert(targetsBlock && numberedBlock, 'Desecration output markup changed');
emit('DESECRATION_COUNT_AND_FACTION', {
  targets: doubleDes.map(m => ({name: m.name, faction: m.faction})),
  conflictResult: a.findConflict(doubleDes),
  generatesTwoTargets: /your\s+2\s+desecrated targets/i.test(plain(bothDes)),
  singleAmanamuTargetOmen: plain(targetsBlock[1]),
  numberedStepsRecommendSovereign: numberedBlock[1].includes('Omen of the Sovereign'),
  numberedStepsRecommendLiege: numberedBlock[1].includes('Omen of the Liege')
});

// Recorded source fixture, not fetched at runtime or inferred from the app.
// Retrieved during this review from the same upstream URL as build_data.py.
const recordedUpstream = {
  url: 'https://www.craftofexile.com/json/poe2/main/poec_data.json',
  reviewedOn: '2026-12-03 (America/New_York)',
  modgroups: {'5034': ['Dexterity'], '5761': ['Strength', 'Dexterity']}
};
const pair = ['5034', '5761'].map(id => mod(id));
emit('MULTI_GROUP_CONFLICT', {
  recordedSource: recordedUpstream,
  mods: pair.map(m => ({id: m.id, name: m.name, storedGroup: m.group})),
  conflictResult: a.findConflict(pair)
});

// Minimal DOM fixture: execute the original import click handler and selection
// functions, without loading Electron or running the rest of the UI.
const roleElements = Object.fromEntries(base.mods.map(m => [m.id, {value: 'none', dataset: {id: m.id}}]));
const tierElements = Object.fromEntries(base.mods.map(m => [m.id, {value: '0', dataset: {id: m.id}}]));
const handlers = {};
const elements = Object.fromEntries(['#pasteitembtn', '#pastebox', '#pasteitem', '#pasteimport', '#pastemsg']
  .map(key => [key, {
    value: '', style: {}, textContent: '', focus() {},
    addEventListener(event, fn) { handlers[`${key}:${event}`] = fn; }
  }]));
Object.assign(context, {
  mode: 'finish', baseSel: {value: '2'},
  modcols: {
    querySelector(selector) {
      const id = /data-id="([^"]+)"/.exec(selector);
      assert(id, `Unexpected selector: ${selector}`);
      return selector.includes('rolesel') ? roleElements[id[1]] : tierElements[id[1]];
    },
    querySelectorAll(selector) {
      assert.equal(selector, 'select.rolesel');
      return Object.values(roleElements);
    }
  },
  updateConflicts() {}, // Visual DOM conflict updates are outside this fixture.
  $: selector => elements[selector]
});
vm.runInContext([
  cut('function normMod(', '\nrenderMods();'),
  cut('function selectedFinish(', '// Two mods sharing a group'),
  'globalThis.importedRows=()=>selectedFinish();'
].join('\n'), context, {timeout: 5000});
assert.equal(typeof handlers['#pasteimport:click'], 'function');
function importText(text) {
  Object.values(roleElements).forEach(el => { el.value = 'none'; });
  Object.values(tierElements).forEach(el => { el.value = '0'; });
  elements['#pasteitem'].value = text;
  handlers['#pasteimport:click']();
  return {
    message: elements['#pastemsg'].textContent,
    selected: context.importedRows().map(m => ({id: m.id, name: m.name, role: m.role, type: m.type}))
  };
}
emit('FINISH_IMPORT', importText([
  'Item Class: Amulets', 'Rarity: Rare', 'Doom Locket', 'Stellar Amulet',
  '--------', 'Item Level: 82', '--------',
  '+135 to maximum Life', '+32 to Dexterity', '+42% to Fire Resistance'
].join('\n')));
emit('AMBIGUOUS_IMPORT', importText('18% increased Rarity of Items found'));

const ring = a.BASES['1'];
assert.equal(ring.name, 'Ring');
const ringLifeRaw = ring.mods.find(m => m.id === '5042');
assert(ringLifeRaw, 'Missing Ring life fixture');
const ringTargets = [mod('5042', ring, ringLifeRaw.tiers.length - 1), mod('5058', ring, 1)];
const ringPlan = a.buildPlan(ring, ringTargets, []);
const ringRequired = /item level ≥ (\d+)/.exec(plain(ringPlan));
assert(ringRequired, 'Item-level output markup changed');
emit('LOW_LEVEL_ORB_ELIGIBILITY', {
  base: ring.name,
  targets: ringTargets.map(m => ({name: m.name, tier: m.tierLabel})),
  minimumRecommendedItemLevel: Number(ringRequired[1]),
  greaterExaltsInShoppingTally: a.readState().craftTally['orb:gexalt'] || 0,
  note: 'A minimum-level base can differ from the higher-level base assumed by the orb pool.'
});
