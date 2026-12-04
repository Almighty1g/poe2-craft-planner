'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const P = require('./harness.cjs').load();
const AMULET = '2';

test('C09: every mod group is kept, so Dex conflicts with Str+Dex', () => {
  const dex = P.mod(AMULET, '5034'), strdex = P.mod(AMULET, '5761');
  assert.deepEqual([...strdex.groups].sort(), ['Dexterity', 'Strength']);
  assert.ok(P.findConflict([dex, strdex]), 'expected a conflict');
});

test('C04: Essence of the Body does not guarantee T1 amulet Life', () => {
  assert.equal(P.mod(AMULET, '5042', 0).essence, null);
});

test('C04: Essence of the Body DOES guarantee its real tier (T4) and lower', () => {
  const t4 = P.mod(AMULET, '5042', 3);
  assert.equal(t4.essence, 'Essence of the Body');
  assert.equal(t4.essTier, 'T4');
  const t3 = P.mod(AMULET, '5042', 2);
  assert.equal(t3.essence, 'Greater Essence of the Body');
});

test('C04: Essence of the Infinite (Str OR Dex OR Int) is never a guarantee', () => {
  const dexLow = P.mod(AMULET, '5034', -1);
  assert.ok(!(dexLow.essence || '').includes('Infinite'));
});

test('C05: Perfect Essence of the Body is not offered for amulet Life', () => {
  assert.equal(P.mod(AMULET, '5042', 0).replEssence, null);
});

test('C05: Essence of Hysteria is a Rare-item replace giving T2 (30%) boots speed, not T1', () => {
  const t1 = P.mod('39', '5318', 0), t2 = P.mod('39', '5318', 1);
  assert.equal(t1.essence, null); assert.equal(t1.replEssence, null);
  assert.equal(t2.essence, null); assert.equal(t2.replEssence, 'Essence of Hysteria');
});
