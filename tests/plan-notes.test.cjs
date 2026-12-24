'use strict';
// What a plan says about its own limits: unpriced tools, assumptions, and rules that are not confirmed.
const test = require('node:test');
const assert = require('node:assert/strict');
const {createEngine, planItem} = require('../engine.cjs');
const {setPrices, BUILTIN_LIKE} = require('./support/fixed-prices.cjs');

const quick = {screenN: 12, finalN: 60, screenMs: 0, finalMs: 0, minTrials: 10};
const helmet = E => Object.entries(E.BASES).find(([, b]) => b.name === 'Helmet (STR)');

test('an unpriced tool is never silently free: a rune or bone with no price is named as counted at 0', () => {
  const E = createEngine();                    // no price table loaded: orbs use the built-in table, a rune has no price at all
  const [id, base] = helmet(E), target = base.mods.find(m => !m.des);
  const r = planItem(E, {baseId: id, targets: [{id: target.id, tier: target.tiers.length - 1}], serlesTriumph: true, seed: 7, search: quick});
  assert.equal(r.ok, true);
  assert.match(E.budgetNote(), /No price and no guess for: Serle's Triumph — counted as 0, so the real cost is higher\./);
  assert.match(r.recipeHtml, /counted as 0, so the real cost is higher/);
  // With a price for the rune the sentence is gone and the rune is in the budget.
  const P = createEngine(); setPrices(P);
  const priced = planItem(P, {baseId: id, targets: [{id: target.id, tier: target.tiers.length - 1}], serlesTriumph: true, seed: 7, search: quick});
  assert.doesNotMatch(P.budgetNote(), /counted as 0/);
  const plain = planItem(P, {baseId: id, targets: [{id: target.id, tier: target.tiers.length - 1}], seed: 7, search: quick});
  assert.ok(priced.budgetExalted > plain.budgetExalted);
  void BUILTIN_LIKE;
});

test('an omen or essence with no price is still named as a rough guess', () => {
  const E = createEngine(), [id, base] = helmet(E), target = base.mods.find(m => !m.des);
  planItem(E, {baseId: id, targets: [{id: target.id, tier: target.tiers.length - 1}], seed: 7, search: quick});
  assert.match(E.budgetNote(), /No price for: .*Omen of .* — those use a rough guess\./);
});

test('the plan names its assumptions: fracture odds, the tier rule of Greater and Perfect orbs', () => {
  const E = createEngine(); setPrices(E);
  const base = E.BASES['2'], life = base.mods.find(m => m.name === '+# to maximum Life');
  const C = Object.assign(E.planContext(base, [], [], [E.flatten(life, 1)], 82, 'normal', 'custom'), {league: 'challenge'});
  const plain = E.compileCraftPolicy(C, {orbFor: {[life.id]: 'exalt'}});
  assert.deepEqual([...E.oddsCaveats(C, plain)], ["The odds use community weights for each modifier tier (Craft of Exile's); the game does not publish weights."]);
  const greater = E.compileCraftPolicy(C, {orbFor: {[life.id]: 'gexalt'}, fracture: true});
  const notes = [...E.oddsCaveats(C, greater)];
  assert.ok(notes.some(n => /Fracturing Orb locks is assumed to be equally likely/.test(n)));
  assert.ok(notes.some(n => /no tier at or above a Greater or Perfect orb's minimum level is assumed to roll at its highest tier/.test(n)));
  const fracture = greater.stages.find(s => s.kind === 'fracture');
  assert.match(fracture.condition, /A crafted modifier counts as fracturable and can be the one locked \(the game's glossary says crafted modifiers behave like other modifiers; not tested in game for this orb\)/);
  assert.ok(notes.some(n => /A crafted modifier is taken to count as fracturable .* Not tested in game for the Fracturing Orb\./.test(n)));
});

test("Hinekora's Lock is described as the game has it: a preview, with nothing to discard", () => {
  const E = createEngine();
  assert.match(E.ORBS.hinekora.d, /Looking is free/);
  assert.doesNotMatch(E.ORBS.hinekora.d, /keep or discard/);
});
