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
