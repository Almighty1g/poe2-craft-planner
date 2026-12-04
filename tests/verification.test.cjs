'use strict';
// Regression tests for the PR #6 verification findings (docs/crafting-fix-verification-2026-12-03.md).
const test = require('node:test'), assert = require('node:assert/strict');
const P = require('./harness.cjs').load();
const A = P.BASES['2'], B = P.BASES['39'];
const m = (base, id, tier = 0, role) => Object.assign(P.mod(base, id, tier), role ? { role } : {});

test('R01: no Annulment runs on the essence side after the Rare-essence swap', () => {
  const html = P.buildFinishPlan(B, [], [m('39', '5042', 0, 'junk'), m('39', '5080', 0, 'junk')], [m('39', '5318', 1)], 82);
  const h = P.headings(html);
  const swap = h.findIndex(x => x.startsWith('Swap the last junk prefix'));
  assert.ok(swap >= 0, h.join(' | '));
  assert.ok(!h.slice(swap + 1).some(x => x.startsWith('Remove junk')), h.join(' | '));
  assert.ok(h.slice(0, swap).some(x => /Remove junk prefix: all but one/.test(x)), h.join(' | '));
});

test('R04: a desecrated keeper counts as Annulment risk', () => {
  const html = P.buildFinishPlan(A, [m('2', '5862', 0, 'keep')], [], [m('2', '5724')], 82);
  assert.doesNotMatch(html, /No keeper on the prefix side/);
  assert.match(P.text(html), /1 keeper already on the prefix side/);
  assert.ok(P.state().craftTally['bone:Preserved Collarbone'] > 0, 'desecrated keeper re-add should need a bone');
});

test('R05: Finish never charges a fracture, and charges the expected keeper re-adds instead', () => {
  P.buildFinishPlan(A, [m('2', '5042', 0, 'keep')], [m('2', '5724', 0, 'junk'), m('2', '5725', 0, 'junk')], [], 82);
  const t = P.state().craftTally;
  assert.equal(t['orb:fracture'], undefined);
  // 2 junk + 1 keeper on one side: pulls = j(k+j+1)/(j+1) = 2*4/3, keepers lost = jk/(j+1) = 2/3
  assert.ok(t['orb:annul'] > 8 / 3 - 1e-9, JSON.stringify(t));
});

test('R06: a Magic item pays for the Regal and clears its random mod before the adds', () => {
  const html = P.buildFinishPlan(A, [m('2', '5042', 0, 'keep')], [], [m('2', '5724'), m('2', '5725')], 82, 'magic');
  const h = P.headings(html);
  assert.ok(h[1].startsWith('Make it Rare (Regal), then deal with its random mod'), h.join(' | '));
  assert.equal(P.state().craftTally['orb:regal'], 1);
  const rare = P.headings(P.buildFinishPlan(A, [m('2', '5042', 0, 'keep')], [], [m('2', '5724'), m('2', '5725')], 82, 'rare'));
  assert.ok(!rare.some(x => x.includes('Regal')));
});

test('A03: the add helper returns zero for a mod (or group) already on the item', () => {
  const life = m('2', '5042');
  assert.equal(P.methodOptions(A, life, [life], 82).length, 0);
});

test('R07: Necromancy aims the bone when the other side has room; one Echoes, activated before the reveal', () => {
  const html = P.buildPlan(A, [m('2', '5862')], [m('2', '5034', 1)], 82);
  const t = P.text(html);
  assert.match(t, /Omen of Sinistral Necromancy/);
  assert.match(t, /Omen of Abyssal Echoes before you reveal/);
  assert.equal(P.state().craftTally['omen:ab_echoes'], 1);
  assert.equal(P.state().craftTally['omen:sin_necro'], 1);
  assert.match(t, /desecration is priced as one attempt/);
});

test('R07: no Necromancy when the other side is already full', () => {
  P.buildPlan(A, [m('2', '5862')], ['5049', '5050', '5055'].map(id => m('2', id, 2)), 82);
  assert.equal(P.state().craftTally['omen:sin_necro'], undefined);
});

test('A05: Homogenising Exaltation is marked legacy and never costed', () => {
  const html = P.buildPlan(A, [m('2', '5724', 2), m('2', '5725', 2)], [], 82);
  assert.match(P.text(html), /stopped dropping in 0\.4/);
  assert.equal(P.state().craftTally['omen:homog_exalt'], undefined);
});
