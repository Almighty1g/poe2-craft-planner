'use strict';
// planItem can start from a half-finished item (what the app's Finish My Item tab plans), not only from a Normal base.
const test = require('node:test');
const assert = require('node:assert/strict');
const {createEngine, planItem} = require('../engine.cjs');
const {setPrices} = require('./support/fixed-prices.cjs');

const quick = {screenN: 24, finalN: 120, screenMs: 0, finalMs: 0, minTrials: 20};
const engine = () => { const E = createEngine(); setPrices(E); return E; };
const E0 = engine(), AMULET = E0.BASES['2'], RUBY = E0.BASES['26'];
const id = (name, base = AMULET) => base.mods.find(m => m.name === name && !m.des).id;
const LIFE = '+# to maximum Life', MANA = '+# to maximum Mana', SPIRIT = '+# to Spirit', ES = '+# to maximum Energy Shield';
const FIRE = '+#% to Fire Resistance', STR = '+# to Strength';
const half = {rarity: 'rare', keep: [{id: id(FIRE), tier: 2}], remove: [{id: id(STR), tier: 3}]};
const want = [{id: id(LIFE), tier: 1}];

test('a half-finished Rare amulet is planned from the item as it is, and the answer says what it started from', () => {
  const a = planItem(engine(), {baseId: '2', targets: want, start: half, seed: 7, search: quick});
  assert.equal(a.ok, true);
  assert.deepEqual(a.start, {rarity: 'rare',
    keep: [{id: id(FIRE), name: '+31–35% to Fire Resistance', type: 'suffix', tier: 'T3'}],
    remove: [{id: id(STR), name: '+21–24 to Strength', type: 'suffix', tier: 'T4'}]});
  assert.ok(a.strategy.counts['orb:annul'] > 0, 'the unwanted modifier has to be removed');
  assert.ok(!('orb:transmute' in a.strategy.counts) && !('orb:regal' in a.strategy.counts), 'the item is already Rare');
  assert.deepEqual(planItem(engine(), {baseId: '2', targets: want, start: half, seed: 7, search: quick}), a, 'the same seed gives the same plan');
  assert.equal(planItem(engine(), {baseId: '2', targets: want, seed: 7, search: quick}).start, undefined, 'no start: nothing reported');
});

test('it is the same plan the engine makes from the Finish tab\'s own context', () => {
  const E = engine(), flat = (name, tier) => E.flatten(AMULET.mods.find(m => m.id === id(name)), tier);
  const C = E.planContext(AMULET, [flat(FIRE, 2)], [flat(STR, 3)], [flat(LIFE, 1)], 82, 'rare', 'finish', {extraSuffix: false});
  C.league = 'challenge';
  const direct = E.autoSimulate(C, {seed: 7, ...quick}), choice = direct.best || direct.bestConditional;
  const viaApi = planItem(engine(), {baseId: '2', targets: want, start: half, seed: 7, search: quick}).strategy;
  assert.equal(viaApi.label, choice.S.label);
  assert.equal(viaApi.meanCostExalted, choice.mean);
  assert.equal(viaApi.trials, choice.n);
});

test('crafted and fractured marks on the starting item reach the plan', () => {
  // A crafted suffix that stays, an unwanted prefix, and a prefix to add: no essence can be used next to the crafted modifier.
  const crafted = {rarity: 'rare', keep: [{id: id(FIRE), tier: 2, crafted: true}], remove: [{id: id(MANA), tier: 4}]};
  const a = planItem(engine(), {baseId: '2', targets: want, start: crafted, seed: 7, search: quick});
  assert.equal(a.ok, true); assert.equal(a.start.keep[0].crafted, true);
  assert.ok(!Object.keys({...a.strategy.counts, ...a.strategy.excludedCounts}).some(k => k.startsWith('ess:')), 'no essence next to an existing crafted modifier');
  // A fractured prefix that stays: it cannot be removed, and the item is not fractured a second time.
  const fractured = {rarity: 'rare', keep: [{id: id(MANA), tier: 4, fractured: true}], remove: [{id: id(STR), tier: 3}]};
  const b = planItem(engine(), {baseId: '2', targets: want, start: fractured, seed: 7, search: quick});
  assert.equal(b.ok, true); assert.equal(b.start.keep[0].fractured, true);
  assert.ok(!('orb:fracture' in {...b.strategy.counts, ...b.strategy.excludedCounts}), 'no second fracture');
  assert.equal(b.strategy.trialStatuses.completed, b.strategy.trials, 'the fractured modifier is never lost');
});

test('an item the planner cannot work on is refused with the app\'s own message', () => {
  const E = engine(), plan = start => planItem(E, {baseId: '2', targets: want, start, seed: 7, search: quick});
  const refused = (start, pattern) => { const r = plan(start); assert.equal(r.ok, false); assert.equal(r.reason, 'invalid-item'); assert.match(r.message, pattern); };
  refused({rarity: 'normal', keep: []}, /Magic or Rare/);
  refused({...half, corrupted: true}, /corrupted/);
  refused({...half, sanctified: true}, /sanctified/);
  refused({...half, mirrored: true}, /mirrored/);
  refused({rarity: 'rare', keep: [], remove: [{id: id(STR), tier: 3, fractured: true}]}, /fractured modifier cannot be removed/);
  refused({rarity: 'magic', keep: [{id: id(MANA), tier: 4}], remove: [{id: id(SPIRIT), tier: 2}]}, /at most 1 prefix/);
  refused({rarity: 'rare', keep: [{id: id(MANA), tier: 4}, {id: id(SPIRIT), tier: 2}, {id: id(ES), tier: 2}], remove: []}, /exceed 3/);
  refused({rarity: 'rare', keep: [{id: id(FIRE), tier: 2, crafted: true}, {id: id(MANA), tier: 4, crafted: true}], remove: []}, /only 1 crafted/);
  const low = planItem(E, {baseId: '2', itemLevel: 60, targets: want, start: {rarity: 'rare', keep: [{id: id(FIRE), tier: 0}], remove: []}, seed: 7, search: quick});
  assert.equal(low.reason, 'invalid-item'); assert.match(low.message, /needs item level 82/);
});

test('a jewel is held to its own limit of two modifiers a side, which the app\'s check does not know', () => {
  const pre = RUBY.mods.filter(m => m.type === 'prefix' && !m.des), groups = new Set(), three = [];
  for (const m of pre) { if (m.groups.some(g => groups.has(g))) continue; m.groups.forEach(g => groups.add(g)); three.push(m); if (three.length === 3) break; }
  assert.equal(three.length, 3);
  const suffix = RUBY.mods.find(m => m.type === 'suffix' && !m.des);
  const targets = [{id: suffix.id, tier: suffix.tiers.length - 1}];
  const r = planItem(engine(), {baseId: '26', itemLevel: 82, targets, seed: 7, search: quick,
    start: {rarity: 'rare', keep: three.slice(0, 2).map(m => ({id: m.id, tier: m.tiers.length - 1})), remove: [{id: three[2].id, tier: three[2].tiers.length - 1}]}});
  assert.equal(r.ok, false); assert.equal(r.reason, 'invalid-item'); assert.match(r.message, /not an item a Ruby can be/);
  const ok = planItem(engine(), {baseId: '26', itemLevel: 82, targets, seed: 7, search: quick,
    start: {rarity: 'rare', keep: [{id: three[0].id, tier: three[0].tiers.length - 1}], remove: [{id: three[1].id, tier: three[1].tiers.length - 1}]}});
  assert.notEqual(ok.reason, 'invalid-item');
});

test('bad input is an error, as it is for targets', () => {
  const E = engine();
  assert.throws(() => planItem(E, {baseId: '2', targets: want, start: 'rare'}), /start must be an object/);
  assert.throws(() => planItem(E, {baseId: '2', targets: want, start: {rarity: 'rare', keep: [{id: 'nope'}]}}), /No modifier nope/);
  assert.throws(() => planItem(E, {baseId: '2', targets: want, start: {rarity: 'rare', remove: [{id: id(STR), tier: 99}]}}), /Bad tier/);
});
