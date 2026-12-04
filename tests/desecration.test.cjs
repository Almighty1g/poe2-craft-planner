'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const P = require('./harness.cjs').load();
const AMULET = '2', amulet = P.BASES[AMULET];

test('C10: an Amanamu target on an amulet uses Liege everywhere, never Sovereign', () => {
  const t = P.mod(AMULET, '5862');
  const html = P.desecrationSection(amulet, [t]);
  const steps = /<ol class="dessteps">([\s\S]*?)<\/ol>/.exec(html)[1];
  assert.match(steps, /Omen of the Liege/);
  assert.doesNotMatch(steps, /Omen of the Sovereign/);
  assert.match(html, /only <b>1<\/b> desecrated mod/);
});

test('C10: faction omens are not offered on armour (weapons & jewellery only)', () => {
  const armourId = Object.keys(P.BASES).find(k => /Body Armour/.test(P.BASES[k].name));
  const steps = /<ol class="dessteps">([\s\S]*?)<\/ol>/.exec(P.desecrationSection(P.BASES[armourId], []))[1];
  assert.doesNotMatch(steps, /Omen of the (Liege|Sovereign|Blackblooded)/);
  assert.match(steps, /only work on weapons and jewellery/);
});

test('S-A: Omen of Light is paired with an Orb of Annulment', () => {
  assert.match(P.desecrationSection(amulet, []), /Omen of Light[\s\S]{0,200}Orb of Annulment/);
});

test('S-C: the desecrated target is added before the Divine/Vaal finishing steps', () => {
  const life = P.mod(AMULET, '5042', 2), des = P.mod(AMULET, '5862');
  const h = P.headings(P.buildPlan(amulet, [life, des], []));
  const d = h.findIndex(x => x.startsWith('Add your desecrated mod')), fin = h.findIndex(x => x.startsWith('Perfect the numeric'));
  assert.ok(d >= 0 && d < fin, h.join(' | '));
  const jewelId = Object.keys(P.BASES).find(k => P.BASES[k].name === 'Ruby'), j = P.BASES[jewelId];
  const jd = P.flatten(j.mods.find(m => m.des), 0), jm = P.flatten(j.mods.find(m => !m.des && m.type !== jd.type), 0);
  const jh = P.headings(P.buildJewelPlan(j, [jd, jm].filter(m => m.type === 'prefix'), [jd, jm].filter(m => m.type === 'suffix')));
  assert.ok(jh.findIndex(x => x.startsWith('Add your desecrated')) < jh.findIndex(x => x.includes('Vaal')), jh.join(' | '));
});

test('S-B: Sanctification is described as multiplying current values (0.5)', () => {
  const plan = P.buildPlan(amulet, [P.mod(AMULET, '5042', 2)], []);
  assert.match(P.text(plan), /multiplies each mod's current value/);
  assert.doesNotMatch(plan, /80–120%/);
});
