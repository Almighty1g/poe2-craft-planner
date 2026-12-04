'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const P = require('./harness.cjs').load();
const AMULET = '2', amulet = P.BASES[AMULET];
function executePolicy(C, n = 4) {
  const S = { anchor: null, repl: null, fracture: false,
    order: C.targets.map(m => m.id),
    orbFor: Object.fromEntries(C.targets.map(m => [m.id, 'exalt'])) };
  return P.runStrategy(C, S, n, 17, 0, 1);
}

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

test('S-C: one unknown-odds desecration attempt follows the ordinary policy and precedes finishing', () => {
  const life = P.mod(AMULET, '5042', 2), des = P.mod(AMULET, '5862');
  // Begin from an observed Rare whose ordinary goal is already satisfied. No search deadline,
  // stochastic strategy winner, or fabricated successful reveal is needed for this contract test.
  const C = P.planContext(amulet, [life], [], [des], 82, 'rare', 'finish');
  const result = executePolicy(C), html = P.buildPolicyPlan(C, result);
  const d = html.indexOf('data-policy-stage="desecration"');
  const fin = html.indexOf('data-policy-stage="optional_finishing"');
  assert.ok(d >= 0 && d < fin, P.text(html));
  assert.equal(result.ok, 0, 'ordinary-stage completion must not count as a successful full craft');
  assert.equal(result.conditional, 4);
  assert.equal(result.scope, 'ordinary');
  assert.equal(result.fullRate, 0);
  assert.match(P.text(html), /one desecration attempt; full craft total unknown/);
  assert.equal(result.counts['bone:Preserved Collarbone'], undefined, 'the simulation does not fake a reveal');
  assert.equal(P.state().craftTally['bone:Preserved Collarbone'], 1, 'the recipe separately allows one attempt');
  const jewelId = Object.keys(P.BASES).find(k => P.BASES[k].name === 'Ruby'), j = P.BASES[jewelId];
  const jd = P.flatten(j.mods.find(m => m.des), 0), jm = P.flatten(j.mods.find(m => !m.des && m.type !== jd.type), 0);
  const jc = P.planContext(j, [jm], [], [jd], 82, 'rare', 'jewel');
  const jr = executePolicy(jc), jhtml = P.buildPolicyPlan(jc, jr);
  assert.ok(jhtml.indexOf('data-policy-stage="desecration"') < jhtml.indexOf('data-policy-stage="optional_finishing"'));
  assert.match(P.text(jhtml.slice(jhtml.indexOf('data-policy-stage="optional_finishing"'))), /Vaal corruption is an optional final gamble/);
  assert.equal(jr.fullRate, 0);
});

test('S-B: Sanctification is described as multiplying current values (0.5)', () => {
  const life = P.mod(AMULET, '5042', 2);
  const C = P.planContext(amulet, [life], [], [], 82, 'rare', 'finish');
  const plan = P.buildPolicyPlan(C, executePolicy(C));
  assert.match(P.text(plan), /multiplies each mod's current value/);
  assert.doesNotMatch(plan, /80–120%/);
});
