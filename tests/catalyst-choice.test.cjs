'use strict';
// "At least 1 of my picks" where the picks need different catalysts and one of them can't come at the item's level (issue 64): the plan takes the kind that makes the other one.
const test = require('node:test'), assert = require('node:assert/strict');
const {MARKETS} = require('./support/markets.cjs'), {priced, baseNamed, modNamed, craft} = require('./support/page-kit.cjs');
const E = priced({...MARKETS.LIVE_LIKE, 'Flesh Catalyst': 1, 'Adaptive Catalyst': 1}), V = E.context.V, ring = baseNamed(E, 'Ring'), life = more => E.wantValue(modNamed(ring, '+# to maximum Life'), 125, more), all = more => E.wantValue(modNamed(ring, '+# to all Attributes'), 12, more);
const ask = (want, level, more) => V.planForPage(craft(E, ring, {want, level, leftovers: true, oneBase: true, ...more}), {trials: 0}).plan;

test('level 42, where Life of 125 can\'t come: in either order the plan is the one for the attributes alone, and says what it leaves out', () => {
  const alone = ask([all()], 42); assert.equal(alone.ok, true);
  for (const want of [[life(), all()], [all(), life()]]) { const p = ask(want, 42, {atLeast: 1}); assert.equal(p.ok, true, `${p.reason} ${p.detail}`); assert.equal(p.quality.tool, 'Adaptive Catalyst'); assert.equal(p.expected, alone.expected); assert.equal(p.valueOut.length, 1); assert.match(p.valueOut[0].name, /Life/); assert.equal(p.provenCheapest, false); }
});

test('it is still refused where Life has to be on the item, and at level 82 the choice is as it was', () => {
  assert.equal(ask([life(), all()], 42).ok, false); assert.equal(ask([life({must: true}), all()], 42, {atLeast: 1}).ok, false); assert.equal(ask([life()], 42).ok, false);
  const high = ask([life(), all()], 82, {atLeast: 1}); assert.equal(high.ok, true); assert.equal(high.quality.tool, 'Flesh Catalyst');
});
