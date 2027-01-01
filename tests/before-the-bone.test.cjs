'use strict';
// A plan that stops before the bone, because no reveal chance was typed (issues 60 and 61): what it leaves has to be an item that the bone can still be used on.
const test = require('node:test'), assert = require('node:assert/strict');
const {MARKETS} = require('./support/markets.cjs'), {priced, baseNamed, modNamed, craft} = require('./support/page-kit.cjs');
const E = priced({...MARKETS.LIVE_LIKE, 'Flesh Catalyst': 1, 'Preserved Collarbone': 1, 'Omen of Dextral Necromancy': 1, 'Omen of Sinistral Necromancy': 1, 'Omen of Light': 1}), V = E.context.V, ring = baseNamed(E, 'Ring'), LIFE = '+# to maximum Life';
const leech = ring.mods.find(m => m.id === '5854'), life = modNamed(ring, LIFE), bone = {tool: 'bone:Preserved Collarbone', omens: ['dex_necro']};
const made = want => { const C = craft(E, ring, {want: [want, E.flatten(leech, 0)], leftovers: true, basePrice: 5}), view = V.planForPage(C, {trials: 0}); assert.equal(view.plan.ok && view.plan.conditional, true); return {view, PL: E.practicePlan(view.plan)}; };
const play = (PL, seed) => { let P = E.practiceStart(PL.C, {seed}); for (let n = 0; n < 5000; n++) { const g = E.practiceGuide(PL.C, PL, P); if (!g.step) return {P, g}; P = E.practiceDo(PL.C, P, g.step, PL).P; } assert.fail('no end'); };
const on = (PL, mods, quality) => E.practiceStart(PL.C, {seed: 1, item: {rarity: 'rare', runes: [], mods: mods.map(([m, ti, more]) => ({id: m.id, side: m.type, ti, ...more})), ...(quality ? {quality} : {})}});

test('a value that needs quality: the catalysts are left for after the bone, the bone can still be used, and both are said', () => {
  const {view, PL} = made(E.wantValue(life, 140)), C = PL.C; let said = 0;
  assert.equal(view.plan.expectedCounts['Flesh Catalyst'] || 0, 0); assert.match(V.planViewHTML(view, {basePrice: 5}), /It may also take up to 20 × Flesh Catalyst after the bone\. They aren't in the cost either\./);
  for (let seed = 1; seed <= 20; seed++) { const {P, g} = play(PL, seed), now = E.practiceView(C, P, PL); assert.deepEqual([now.finished, now.stopped, !!P.item.quality], [false, true, false]); if (/Don't use catalysts yet\. They go on last: after the bone, use Flesh Catalyst until the item has 20% quality\./.test(g.text)) said++; assert.equal(E.practiceDo(C, P, bone, PL).refused, undefined, `seed ${seed}`); }
  assert.ok(said > 0);
  // After the bone: only the catalysts are left, then it is finished. A roll that has the number by itself needs none.
  const after = on(PL, [[life, 0, {vals: [125]}], [leech, 0, {des: true}]]), g = E.practiceGuide(C, PL, after); assert.equal(g.outside, 'catalysts'); assert.match(g.text, /^Only the catalysts are left\. Use Flesh Catalyst/); assert.equal(E.practiceView(C, after, PL).finished, false);
  const last = E.practiceDo(C, after, {tool: 'cat:Flesh Catalyst'}, PL).P; assert.equal(E.practiceView(C, last, PL).finished, true); assert.equal(E.practiceGuide(C, PL, last).done, true);
  const high = on(PL, [[life, 0, {vals: [139]}], [leech, 0, {des: true}]]); assert.equal(E.practiceView(C, high, PL).finished, false, '139 is short of 140');
});

test('a wanted mod that came from a bone takes the item\'s only desecration: the part is not done and nothing is called finished', () => {
  const {PL} = made(E.flatten(life, 4)), C = PL.C, wrong = on(PL, [[life, 2, {des: true}]]), right = on(PL, [[life, 2], [leech, 0, {des: true}]]), ready = on(PL, [[life, 2]]);
  const g = E.practiceGuide(C, PL, wrong), view = E.practiceView(C, wrong, PL); assert.notEqual(g.done, true); assert.deepEqual([view.finished, view.stopped], [false, false]); assert.equal(E.practiceDo(C, wrong, bone, PL).refused.code, 'already_desecrated');
  assert.equal(E.practiceView(C, right, PL).finished, true); assert.deepEqual([E.practiceView(C, ready, PL).finished, E.practiceView(C, ready, PL).stopped], [false, true]);
});
