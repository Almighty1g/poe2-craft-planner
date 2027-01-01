'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const {priced, craft, baseNamed, modNamed, inPage} = require('./support/page-kit.cjs');
const {MARKETS} = require('./support/markets.cjs');
const E = priced({...MARKETS.LIVE_LIKE, 'Flesh Catalyst': 1, 'Adaptive Catalyst': 1});
const ring = baseNamed(E, 'Ring'), life = base => modNamed(base, '+# to maximum Life');
const levelFits = (X) => {
  const itemLvl = X.itemLvl, essences = X.essencesBelowLevel;
  return inPage(E, 'const levelFits=', 'const lowTier=', 'levelFits', {itemLvl, essences})(X);
};
const problem = inPage(E, 'function goalProblem', '// What gives a modifier that never rolls', 'goalProblem');

test('#64 an optional numeric target must not force an unavailable catalyst route', () => {
  const L = E.wantValue(life(ring), 125), A = E.wantValue(modNamed(ring, '+# to all Attributes'), 12);
  const make = (want, opts) => craft(E, ring, {want, oneBase: true, leftovers: true, atLeast: 1, level: 42, essencesBelowLevel: true, ...opts});
  for (const want of [[L, A], [A, L]]) {
    const C = make(want);
    assert.equal(problem(C, levelFits), null);
    const p = E.context.V.planForPage(C, {trials: 0}).plan;
    assert.equal(p.ok, true, p.detail);
    assert.equal(p.quality.tool, 'Adaptive Catalyst');
    assert.equal(p.valueOut[0].name, L.name);
    assert.ok(p.neededLevel.level <= C.itemLvl);
    assert.ok(E.context.neededItemLevel(C).level <= C.itemLvl);
  }
  assert.equal(E.craftQuality(make([L, A], {level: 82})).tag, 'life');
  for (const C of [make([{...L, must: true}, A]), make([L, A], {atLeast: 2}), make([L, A], {level: 1})]) {
    assert.ok(problem(C, levelFits), 'no valid subset on this item');
    assert.equal(E.solvePlan(C).ok, false);
  }
});

test('#67 Grasping Mail accepts catalysts without granting them to ordinary body armour', () => {
  const base = baseNamed(E, 'Grasping Mail'), normal = baseNamed(E, 'Body Armour (STR)');
  assert.equal(E.takesCatalysts(normal), false);
  assert.equal(E.takesCatalysts(ring), true);
  const C = craft(E, base, {want: [E.wantValue(life(base), 260)], level: 82, leftovers: true, oneBase: true});
  assert.equal(problem(C, levelFits), null);
  const p = E.context.V.planForPage(C, {trials: 0}).plan;
  assert.equal(p.ok, true, p.detail);
  assert.equal(p.quality.tool, 'Flesh Catalyst');
  assert.equal(p.quality.percent, 20);
  assert.ok(p.caveats.some(s => s.includes('Grasping Mail')));
  const free = E.practiceCraft({base: '246', itemLevel: 82}), P = E.practiceStart(free.C, {seed: 1});
  const turn = E.practiceCall(free.C, null, {fn: 'turn', args: [P]});
  assert.equal(turn.actions.tools.filter(t => t.id.startsWith('cat:')).length, 13);
  const catalyst = turn.actions.tools.find(t => t.id === 'cat:Flesh Catalyst');
  assert.ok(catalyst.can && catalyst.unsure.some(s => s.includes('Grasping Mail')));
  const result = E.practiceDo(free.C, P, {tool: catalyst.id});
  assert.equal(result.P.item.quality.tag, 'life');
  assert.equal(result.P.item.quality.pct, 20);
});
