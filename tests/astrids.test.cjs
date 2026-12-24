'use strict';
// Astrid's Creativity (augment rune): "Can have 1 additional Crafted Modifier".
const test = require('node:test');
const assert = require('node:assert/strict');
const {createEngine, planItem} = require('../engine.cjs');
const {setPrices} = require('./support/fixed-prices.cjs');

const quick = {screenN: 24, finalN: 120, screenMs: 0, finalMs: 0, minTrials: 20};
const E = createEngine(); setPrices(E);
const HELMET = Object.entries(E.BASES).find(([, b]) => b.name === 'Helmet (STR)'), RING = Object.entries(E.BASES).find(([, b]) => b.name === 'Ring');
const withEssence = HELMET[1].mods.filter(m => !m.des && (m.ess || []).some(e => e.kind === 'u' && !e.alt && Number.isInteger(e.ti)));

test('the option allows a second crafted modifier, only on a base that can take a rune', () => {
  const C = E.simCtx(HELMET[1], 82, {rarity: 'normal', mods: []}, [], [], 'custom', {extraCrafted: true});
  assert.equal(C.extraCrafted, true); assert.equal(E.craftedCap(C.cap), 2);
  assert.equal(JSON.stringify(C.cap), JSON.stringify({prefix: 3, suffix: 3, magic: {prefix: 1, suffix: 1}, crafted: 2}));
  assert.equal(E.craftedCap(E.simCtx(HELMET[1], 82, {rarity: 'normal', mods: []}, [], [], 'custom').cap), 1);
  const ring = E.simCtx(RING[1], 82, {rarity: 'normal', mods: []}, [], [], 'custom', {extraCrafted: true});
  assert.equal(ring.extraCrafted, false); assert.equal(ring.cap, 3);
  const both = E.simCtx(HELMET[1], 82, {rarity: 'normal', mods: []}, [], [], 'custom', {extraCrafted: true, extraSuffix: true});
  assert.equal(JSON.stringify(both.cap), JSON.stringify({prefix: 3, suffix: 4, magic: {prefix: 1, suffix: 2}, crafted: 2}));
});

test('with the rune a second essence can be used on an item that already has a crafted modifier', () => {
  assert.ok(withEssence.length >= 2, 'the helmet has at least two essence modifiers');
  const [a, b] = [withEssence.find(m => m.type === 'prefix'), withEssence.find(m => m.type === 'suffix')];
  const use = (opts) => {
    const C = Object.assign(E.planContext(HELMET[1], [], [], [], 82, 'normal', 'custom', opts), {league: 'challenge'});
    const first = E.craftMenu(C).find(x => x.kind === 'essence_upgrade' && x.targetId === a.id), second = E.craftMenu(C).find(x => x.kind === 'essence_upgrade' && x.targetId === b.id);
    // A Magic item that already carries a crafted modifier (as a found item might).
    const st = {rarity: 'magic', mods: [E.sMod(a, first.output.ti, {crafted: true})]};
    return E.craftRefusal(C, st, second);
  };
  assert.equal(use({}), 'crafted_slot_occupied');
  assert.equal(use({extraCrafted: true}), null);
});

test('planItem: the plan lists the rune once and says what it is for; a ring cannot take it', () => {
  const targets = [{id: withEssence[0].id, tier: withEssence[0].tiers.length - 1}];
  const r = planItem(E, {baseId: HELMET[0], targets, astridsCreativity: true, seed: 7, search: quick});
  assert.equal(r.ok, true);
  assert.match(r.recipeHtml, /Socket Astrid's Creativity/);
  assert.match(r.recipeHtml, /Can have 1 additional Crafted Modifier/);
  const plain = planItem(E, {baseId: HELMET[0], targets, seed: 7, search: quick});
  assert.ok(!/Astrid/.test(plain.recipeHtml));
  assert.ok(Math.abs(r.budgetExalted - plain.budgetExalted - 7) < 1e-9, 'the rune is in the budget at its price (7 ex in the test table)');
  assert.deepEqual(planItem(E, {baseId: RING[0], targets: [{id: RING[1].mods[0].id, tier: 0}], astridsCreativity: true}), {ok: false, reason: 'no-augment-socket'});
  assert.throws(() => planItem(E, {baseId: HELMET[0], targets, astridsCreativity: 'yes'}), /astridsCreativity must be a boolean/);
  const both = planItem(E, {baseId: HELMET[0], targets, astridsCreativity: true, serlesTriumph: true, seed: 7, search: quick});
  assert.match(both.recipeHtml, /Whether this rune and Serle's Triumph can both be in one item is not confirmed/);
});

test('both runes can be given a price in the price table', () => {
  const fs = require('node:fs'), path = require('node:path');
  const book = fs.readFileSync(path.join(__dirname, '../renderer/price-book.js'), 'utf8');
  const B = createEngine({extra: book + '\nglobalThis.__names=pricedNames();'});
  const names = new Set(B.context.__names);
  assert.ok(names.has("Serle's Triumph")); assert.ok(names.has("Astrid's Creativity"));
});
