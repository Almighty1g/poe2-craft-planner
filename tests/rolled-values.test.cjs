'use strict';
// A mod that is asked for by its number, and an item in hand that has a number of its own (issues 41 and 59). The search counts on the lowest roll of a tier, because that is all it can know of a roll that is still to come. What to do with an item in hand goes by
// what is on it: an item that has everything that was asked for is finished, whatever its tier and whichever of the picks the plan itself goes for.
const test = require('node:test'), assert = require('node:assert/strict');
const {MARKETS} = require('./support/markets.cjs'), {priced, baseNamed, modNamed, craft} = require('./support/page-kit.cjs');
const LIFE = '+# to maximum Life', MANA = '+# to maximum Mana', FIRE = '+#% to Fire Resistance', SPELL = '#% increased Spell Damage';
const E = priced({...MARKETS.LIVE_LIKE, 'Flesh Catalyst': 1, 'Neural Catalyst': 1}), V = E.context.V, ring = baseNamed(E, 'Ring'), amulet = baseNamed(E, 'Amulet');
const plan = C => { const p = V.planForPage(C, {trials: 0}).plan; assert.equal(p.ok, true, `${p.reason} ${p.detail}`); return p; }, kept = C => E.practicePlan(plan(C)).kept;
const text = (kind, name, level, lines, quality) => `Item Class: ${kind}s\nRarity: Rare\nDread Loop\n${name}\n--------\n${quality ? `Quality (${quality} Modifiers): +20% (augmented)\n--------\n` : ''}Item Level: ${level}\n--------\n${lines.join('\n')}`;
const line = (side, tier, tags, words, more) => `{ ${side} Modifier "Any" (Tier: ${tier}) — ${tags}${more || ''} }\n${words}`;
const step = (K, C, source) => { const base = Object.keys(E.BASES).find(k => E.BASES[k] === C.base), read = V.askRead(source, {base, kind: null, takes: null, quality: false, itemLvl: C.itemLvl, needs: 0, fits: [], conditional: false, bones: false, targets: []}); assert.equal(read.problem, undefined, read.problem);
  const items = E.context.askItems(read); assert.equal(items.length, 1); return V.planStepFor(K, items[0].item); };

test('a roll that has the number finishes the craft in a tier that starts below it, and one short of it does not', () => {
  const C = craft(E, ring, {want: [E.wantValue(modNamed(ring, LIFE), 96)], leftovers: true, basePrice: 5}), K = kept(C), on = (n, more) => step(K, C, text('Ring', 'Sapphire Ring', 82, [line('Prefix', 3, 'Life', `+${n}(80-99) to maximum Life`), ...(more || [])]));
  for (const n of [96, 97, 99]) assert.equal(on(n).done, true, String(n)); for (const n of [80, 95]) assert.notEqual(on(n).done, true, String(n));
});

test('with another mod still missing, the good roll is counted as yours and the plan goes on from it (98: more than the quality makes of the 80 that the tier starts at)', () => {
  const C = craft(E, ring, {want: [E.wantValue(modNamed(ring, LIFE), 98), E.flatten(modNamed(ring, FIRE), 4)], leftovers: true, basePrice: 5}), K = kept(C), at = n => step(K, C, text('Ring', 'Sapphire Ring', 82, [line('Prefix', 3, 'Life', `+${n}(80-99) to maximum Life`)]));
  const good = at(99), bad = at(81); assert.notEqual(good.done, true); assert.equal(good.outside, undefined); assert.equal(good.position.on.length, 1); assert.equal(good.position.missing.length, 1); assert.equal(bad.position.on.length, 0); assert.ok(good.toGo < bad.toGo);
});

test('a copy from before a patch that shows less than its tier has now is not taken for the number', () => {
  const C = craft(E, amulet, {want: [E.wantValue(modNamed(amulet, SPELL), 42)], leftovers: true, basePrice: 5, level: 81}), K = kept(C), at = (n, lo, hi) => step(K, C, text('Amulet', 'Gold Amulet', 81, [line('Prefix', 1, 'Damage, Caster', `${n}(${lo}-${hi})% increased Spell Damage`)]));
  assert.notEqual(at(39, 39, 45).done, true); assert.equal(at(43, 39, 45).done, true);
});

test('"at least 1": an item that has the pick the plan left out, with its own quality, is finished; not where the other one is a must or both are needed', () => {
  const L = more => E.wantValue(modNamed(ring, LIFE), 125, more), M = more => E.wantValue(modNamed(ring, MANA), 170, more), mana = q => text('Ring', 'Sapphire Ring', 82, [line('Prefix', 1, 'Mana', '+165(165-179) to maximum Mana', q ? ' — 20% Increased' : '')], q && 'Mana');
  const C = craft(E, ring, {want: [L(), M()], atLeast: 1, leftovers: true, basePrice: 5}), K = kept(C); assert.equal(K.C.valueOut.length, 1);
  const said = step(K, C, mana(true)); assert.equal(said.done, true); assert.notEqual(step(K, C, mana(false)).done, true, 'without the quality it has 165');
  assert.equal(step(K, C, text('Ring', 'Sapphire Ring', 82, [line('Prefix', 1, 'Mana', '+172(165-179) to maximum Mana')])).done, true, 'a roll that has the number by itself needs no quality');
  const D = craft(E, ring, {want: [L({must: true}), M()], atLeast: 1, leftovers: true, basePrice: 5}), p = V.planForPage(D, {trials: 0}).plan; if (p.ok) assert.notEqual(step(E.practicePlan(p).kept, D, mana(true)).done, true);
});

test('practice: a roll that has the number ends the run, and the mod is shown as one you want', () => {
  const want = [E.wantValue(modNamed(ring, LIFE), 96)], PL = E.practicePlan(plan(craft(E, ring, {want, leftovers: true}))), id = want[0].id;
  for (const [n, done] of [[99, true], [96, true], [95, false]]) { const P = E.practiceStart(PL.C, {seed: 1, item: {rarity: 'rare', runes: [], mods: [{id, side: 'prefix', ti: 2, vals: [n]}]}}), view = E.practiceView(PL.C, P, PL);
    assert.equal(view.finished, done, String(n)); assert.equal(view.mods[0].wanted, done, String(n)); assert.equal(!!E.practiceGuide(PL.C, PL, P).done, done, String(n)); }
});
