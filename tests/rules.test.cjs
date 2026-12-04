'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const P = require('./harness.cjs').load();
const AMULET = '2', amulet = P.BASES[AMULET];

test('C03: a single non-essence target gets an add step', () => {
  const minion = P.mod(AMULET, '5071');
  const plan = P.buildPlan(amulet, [], [minion]);
  assert.ok(P.headings(plan).some(h => h.startsWith('Add ') && h.includes('Minion')), P.headings(plan).join(' | '));
  assert.equal(P.state().simModel.mods.length, 1);
});

test('C03: the jewel planner also acquires a lone non-essence target', () => {
  const jewelId = Object.keys(P.BASES).find(k => P.BASES[k].name === 'Ruby');
  const j = P.BASES[jewelId], m = j.mods.find(x => !x.des && !(x.ess || []).length);
  const plan = P.buildJewelPlan(j, m.type === 'prefix' ? [P.flatten(m, 0)] : [], m.type === 'suffix' ? [P.flatten(m, 0)] : []);
  assert.ok(P.headings(plan).some(h => h.startsWith('Add ')));
});

test('C01: Greater uses min mod level 35, Perfect 50; both unusable below that item level', () => {
  const life = P.mod(AMULET, '5042', 0);
  const at82 = Object.fromEntries(P.methodOptions(amulet, life, [], 82).map(o => [o.key, o]));
  assert.equal(at82.gexalt.minLvl, 35); assert.equal(at82.pexalt.minLvl, 50);
  assert.ok(at82.pexalt.p < 1, 'Perfect Exalt must not be a T1 guarantee');
  const low = P.mod(AMULET, '5042', 8);   // T9, ilvl 1
  const at30 = P.methodOptions(amulet, low, [], 30).map(o => o.key);
  assert.equal(JSON.stringify(at30), '["exalt"]');
});

test('C01: Perfect Exalt T1 odds count every level-50+ tier in the pool, not just T1s', () => {
  const life = P.mod(AMULET, '5042', 0);
  const pex = P.methodOptions(amulet, life, [], 82).find(o => o.key === 'pexalt');
  const topOnly = life.tiers[0].weight / amulet.mods.filter(m => m.type === 'prefix' && !m.des).reduce((s, m) => s + m.tiers[0].weight, 0);
  assert.ok(pex.p < topOnly, `${pex.p} should be below the old top-tier-only ${topOnly}`);
});

test('C02: misses with keepers on the side cost more Annulments + keeper re-adds', () => {
  const life = P.mod(AMULET, '5042', 2);
  const none = P.methodOptions(amulet, life, [], 82, { k: 0, cost: 0 })[0];
  const two = P.methodOptions(amulet, life, [], 82, { k: 2, cost: 50 }).find(o => o.key === none.key);
  assert.equal(two.missCost > none.missCost, true);
  assert.ok(Math.abs(two.annuls - (1 / two.p - 1) * 2) < 1e-9);   // k=2 → (k+2)/2 = 2 Annulments per miss
  const six = ['5724', '5725', '5069'].map(id => P.mod(AMULET, id));
  const plan = P.buildPlan(amulet, six, []);
  assert.match(P.text(plan), /removes a random prefix, not the newest one/);
});

test('C06: starter mods are cleared before any target is added', () => {
  const six = ['5724', '5725', '5069', '5049', '5050', '5055'].map(id => P.mod(AMULET, id));
  const plan = P.buildPerfectPlan(amulet, six.filter(m => m.type === 'prefix'), six.filter(m => m.type === 'suffix'));
  const h = P.headings(plan);
  const clear = h.findIndex(x => x.startsWith('Clear the random starter'));
  const firstAdd = h.findIndex(x => x.startsWith('Add '));
  assert.ok(clear >= 0 && clear < firstAdd, h.join(' | '));
  assert.equal(h.filter(x => x.startsWith('Add ')).length, 6);
});

test('C07: at most one optional fracture, never "strip down", needs 4+ mods', () => {
  const six = ['5724', '5725', '5069', '5049', '5050', '5055'].map(id => P.mod(AMULET, id));
  for (const build of [P.buildPlan, P.buildPerfectPlan]) {
    const plan = build(amulet, six.slice(0, 3), six.slice(3));
    assert.equal((plan.match(/Fracturing Orb, once/g) || []).length, 1);
    assert.doesNotMatch(plan, /Strip down|Bank it/);
    assert.match(plan, /at least 4 mods/);
  }
});

test('C04/C05: Perfect plan never promises a Perfect Essence that does not roll T1', () => {
  const life = P.mod(AMULET, '5042', 0);
  const plan = P.buildPerfectPlan(amulet, [life], []);
  assert.doesNotMatch(plan, /Perfect Essence/);
  assert.match(P.text(plan), /0 of 1/);
});

test('C05: Rare-item essence in Finish is aimed at an all-junk side with Crystallisation', () => {
  const boots = P.BASES['39'];
  const ms = P.mod('39', '5318', 1);                  // 30% MS — Essence of Hysteria (replace)
  const junkSuffix = Object.assign(P.flatten(boots.mods.find(m => m.type === 'suffix' && !m.des && m.id !== '5318'), 0), { role: 'junk' });
  const plan = P.buildFinishPlan(boots, [], [junkSuffix], [ms]);
  assert.match(P.text(plan), /Dextral Crystallisation/);
  assert.match(P.text(plan), /Essence of Hysteria/);
});

test('C05: Finish never uses a Magic-only essence on a Rare', () => {
  const t4 = P.mod(AMULET, '5042', 3);                 // Essence of the Body (upgrade only)
  const keep = Object.assign(P.mod(AMULET, '5034'), { role: 'keep' });
  const plan = P.buildFinishPlan(amulet, [keep], [], [t4]);
  assert.doesNotMatch(plan, /Essence of the Body/);
});
