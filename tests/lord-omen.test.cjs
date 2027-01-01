'use strict';
// Omen of the Sovereign, of the Liege and of the Blackblooded guarantee a modifier of their lord among the three offers (issue 58). Where the only one of that lord that can come is the one you want, it comes.
const test = require('node:test'), assert = require('node:assert/strict');
const {priced, craft} = require('./support/page-kit.cjs'), E = priced({}), V = E.context.V;

require('./support/markets.cjs').market(E, 'LIVE_LIKE');

test('every reveal after a lich omen offers a mod of its lord, on every base and side, with a typed chance and without', () => {
  let sole = 0, several = 0; for (const base of Object.values(E.BASES)) for (const side of ['prefix', 'suffix']) for (const lord of ['Ulaman', 'Amanamu', 'Kurgal']) {
    const own = base.mods.filter(m => m.des && m.type === side && m.faction === lord && m.tiers.some(t => t.ilvl <= 82)); if (!own.length) continue;
    for (const desChance of [0.3, null]) { const C = craft(E, base, {want: [E.flatten(own[0], 0)], leftovers: true, desChance}), hidden = E.context.desUnrevealed(side, lord, 0), st = {rarity: 'rare', mods: [hidden], runes: []};
      const q = desChance == null ? null : E.context.revealChances(C, st).get(own[0].id); if (q != null) { if (own.length === 1) assert.ok(Math.abs(q - 1) < 1e-12, `${base.name} ${side} ${lord}: ${q}`); else assert.ok(q <= 0.3 + 1e-12); }
      let n = 1; const R = () => (n = n * 48271 % 2147483647) / 2147483647; for (let k = 0; k < 40; k++) { const {offers} = E.context.practiceOffers(C, st, R); assert.ok(offers.some(m => m.faction === lord), `${base.name} ${side} ${lord} ${desChance}: ${offers.map(m => m.faction)}`); } }
    own.length === 1 ? sole++ : several++;
  }
  assert.ok(sole > 5 && several > 5, `${sole} alone, ${several} with others`);
});

test('the plan counts on it: the wanted mod that is the lord\'s only one is revealed for certain, and practice shows the same', () => {
  const ring = E.BASES['1'], m = id => E.flatten(ring.mods.find(x => x.id === id), 0), view = V.planForPage(craft(E, ring, {want: [m('5852')], keep: [m('5037')], rarity: 'rare', leftovers: true, desChance: 0.3}), {trials: 0}), _ = assert.equal(view.plan.ok, true, view.plan.reason), PL = E.practicePlan(view.plan), C = PL.C;
  let looks = 0; for (let seed = 1; seed <= 30; seed++) { let P = E.practiceStart(C, {seed}), g; for (let n = 0; n < 500; n++) { g = E.practiceGuide(C, PL, P); if (!g.step) break; const lordly = P.item.mods.find(x => x.unrevealed && x.lord); P = E.practiceDo(C, P, g.step, PL).P; if (lordly && P.reveal) { looks++; assert.ok(P.reveal.offers.some(x => x.id === '5852')); } } assert.equal(g.done, true); }
  assert.ok(looks > 0);
});

test('a bone that was used without that omen: the guide still says to reveal, with the chance that was typed and not as certain', () => {
  const ring = E.BASES['1'], m = id => E.flatten(ring.mods.find(x => x.id === id), 0), view = V.planForPage(craft(E, ring, {want: [m('5852')], keep: [m('5037')], rarity: 'rare', leftovers: true, desChance: 0.3}), {trials: 0}), PL = E.practicePlan(view.plan), C = PL.C;
  const P = E.practiceDo(C, E.practiceStart(C, {seed: 1}), {tool: 'bone:Preserved Collarbone', omens: ['sin_necro']}, PL).P; assert.ok(P.item.mods.some(x => x.unrevealed && !x.lord)); const g = E.practiceGuide(C, PL, P); assert.equal(g.step.tool, 'reveal'); assert.deepEqual([...g.chances].map(c => [+c.chance.toFixed(6), /Shock/.test(c.what)]), [[0.7, false], [0.3, true]]);
});
