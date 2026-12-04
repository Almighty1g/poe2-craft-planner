'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const P = require('./harness.cjs').load();
const AMULET = '2', amulet = P.BASES[AMULET];

const shown = html => {
  const m = /<b>~([\d,.]+) ex<\/b>/.exec(html);
  assert.ok(m, 'budget missing'); return Number(m[1].replace(/,/g, ''));
};
const analytic = () => {
  const { fixed, mods } = P.state().simModel;
  return fixed + mods.reduce((s, m) => s + m.tryCost / m.p + m.missCost * (1 / m.p - 1), 0);
};
const close = (a, b) => Math.abs(a - b) <= Math.max(1, b * 0.005);

test('C12: Perfect-craft budget equals the simulator model mean (audit example)', () => {
  const minion = P.mod(AMULET, '5071');
  const html = P.buildPerfectPlan(amulet, [], [minion]);
  assert.ok(close(shown(html), analytic()), `${shown(html)} vs ${analytic()}`);
});

for (const [name, build, args] of [
  ['custom', P.buildPlan, () => [[P.mod(AMULET, '5042', 3), P.mod(AMULET, '5724', 2)], [P.mod(AMULET, '5034', 1)]]],
  ['perfect', P.buildPerfectPlan, () => [[P.mod(AMULET, '5724'), P.mod(AMULET, '5725')], [P.mod(AMULET, '5049')]]],
  ['custom + desecrated', P.buildPlan, () => [[P.mod(AMULET, '5042', 2), P.mod(AMULET, '5862')], []]],
]) {
  test(`C12: ${name} budget = fixed actions + expected gambles = simulator mean`, () => {
    const html = build(amulet, ...args());
    assert.ok(close(shown(html), analytic()), `${shown(html)} vs ${analytic()}`);
  });
}

test('C12: Divine count in the shopping list is what the budget charges', () => {
  P.buildPlan(amulet, [P.mod(AMULET, '5042', 3)], []);
  assert.equal(P.state().craftTally['orb:divine'], 3);
  const jewelId = Object.keys(P.BASES).find(k => P.BASES[k].name === 'Ruby'), j = P.BASES[jewelId];
  const m = P.flatten(j.mods.find(x => !x.des), 0);
  P.buildJewelPlan(j, m.type === 'prefix' ? [m] : [], m.type === 'suffix' ? [m] : []);
  assert.equal(P.state().craftTally['orb:divine'], 2);
});

test('C12: the directional Annulment omen is part of every miss cost', () => {
  const life = P.mod(AMULET, '5042', 2);
  const o = P.methodOptions(amulet, life, [], 82)[0];
  assert.ok(o.missCost > 220, `missCost ${o.missCost} should include the Annul + its omen`);
});
