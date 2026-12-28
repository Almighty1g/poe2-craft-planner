'use strict';
// Whether a modifier can roll on a base at all is decided by its spawn weight on that base.
// The planner must never offer a target that cannot roll there, unless a tool it models adds it another way.
const test = require('node:test');
const assert = require('node:assert/strict');
const {createEngine, planItem} = require('../engine.cjs');
const checker = require('./checker/rules.cjs');
const bridge = require('./checker/bridge.cjs');

const E = createEngine();
const baseNamed = name => Object.entries(E.BASES).find(([, b]) => b.name === name);

test('every modifier tier that can roll has a spawn weight above zero on its base; a modifier that only an essence or alloy gives has none, nor has one that only a Bloodvial or the Genesis Tree gives', () => {
  let tiers = 0, essenceOnly = 0, bloodforged = 0;
  for (const base of Object.values(E.BASES)) for (const m of base.mods) {
    assert.ok(m.tiers.length > 0, `${base.name}: ${m.name} has no tier`);
    // A Bloodforged modifier: one tier of modifier level 65, a suffix, and the vials that give it on this base.
    if (m.blood) {
      assert.ok(!m.des && !m.essOnly && !m.ess && m.type === 'suffix' && m.blood.length > 0 && m.blood.every(v => E.CLIENT_FACTS.bloodvials[v]), `${base.name}: ${m.name}`);
      assert.equal(JSON.stringify(m.tiers.map(t => [t.t, t.ilvl, t.weight])), '[["T1",65,0]]', `${base.name}: ${m.name}`); bloodforged++; continue;
    }
    // One of the Genesis Tree's minion modifiers, on rings and belts (tests/genesis-tree.test.cjs).
    if (m.tree) { assert.ok(!m.des && !m.essOnly && !m.ess && /^(Ring|Belt)$/.test(base.name) && m.tiers.every(t => t.weight === 0), `${base.name}: ${m.name}`); continue; }
    if (m.essOnly) {
      assert.ok(!m.des && (m.ess || []).length > 0, `${base.name}: ${m.name} names the essence or alloy that gives it`);
      for (const t of m.tiers) assert.equal(t.weight, 0, `${base.name}: ${m.name} ${t.t} cannot roll`);
      essenceOnly++; continue;
    }
    for (const t of m.tiers) { assert.ok(Number.isFinite(t.weight) && t.weight > 0, `${base.name}: ${m.name} ${t.t} has weight ${t.weight}`); tiers++; }
  }
  assert.equal(bloodforged, 257, '70 modifiers on 56 bases'); assert.ok(tiers > 10000, `${tiers} tiers checked`); assert.equal(essenceOnly, 625, '613 of essences and alloys (26 more roll as well and are one entry with the roll; 40 of them from the client\'s table: Essence of Hysteria on six gloves, nine on Grasping Mail, and the two essences of patch 1.0.1 on 12 wands and staves and 13 martial weapons), 12 of Liquid Emotions');
});

test('the two-hand mace offers "increased Critical Hit Chance" and no flat critical chance suffix', () => {
  // The flat "+#% to Critical Hit Chance" suffix is reported to have no ordinary weight on two-hand maces.
  const [, mace] = baseNamed('Two Hand Mace'), crit = [...mace.mods].filter(m => !m.des && !m.essOnly && /Critical Hit Chance/.test(m.name));
  assert.deepEqual([...crit].map(m => [m.type, m.name]), [['suffix', '#% increased Critical Hit Chance']]);
  assert.ok(crit[0].tiers.every(t => t.weight > 0));
});

test('a tier with no weight is never rolled: engine and checker leave it out of every result', () => {
  // As if a data refresh had kept a modifier that cannot roll on the base.
  const zero = '(function(){const b=Object.values(BASES).find(b=>b.name==="Two Hand Mace");b.mods.find(m=>m.name==="#% increased Critical Hit Chance").tiers.forEach(t=>t.weight=0);})();';
  const Z = createEngine({extra: zero}), [id, mace] = Object.entries(Z.BASES).find(([, b]) => b.name === 'Two Hand Mace');
  const gone = mace.mods.find(m => m.name === '#% increased Critical Hit Chance');
  const C = Object.assign(Z.planContext(mace, [], [], [], 79, 'normal', 'custom'), {league: 'challenge'});
  let st = Z.craftStart(C); const R = Z.mulberry(9); let seen = 0;
  for (let step = 0; step < 6; step++) {
    for (const a of Z.legalCraftActions(C, st)) {
      if (!['transmute', 'regal', 'exalt'].includes(a.kind)) continue;
      const mine = Z.craftOutcomes(C, st, a), theirs = checker.use(bridge.itemOf(Z, C, st), bridge.toolsOf(Z, a.ledger));
      assert.ok(!mine.some(o => o.added.id === gone.id), `${a.kind}: the engine can roll the zero-weight modifier`);
      assert.ok(!theirs.results.some(r => r.added.id === gone.id), `${a.kind}: the checker can roll the zero-weight modifier`);
      assert.equal(bridge.compareAction(Z, C, st, a).agree, true);
      seen++;
    }
    const adds = Z.legalCraftActions(C, st).filter(a => ['transmute', 'regal', 'exalt'].includes(a.kind));
    if (!adds.length) break;
    st = Z.craftResultState(st, Z.craftDraw(C, st, adds[0], R));
  }
  assert.ok(seen >= 10, `${seen} rolls checked`);
  assert.deepEqual([...Z.methodOptions(mace, Z.flatten(gone, 1), [], 79)], [], 'and the cost formula has no way to add it');
  void id;
});

test('a target that cannot come onto the item is refused at once, with the reason', () => {
  const zero = '(function(){const b=Object.values(BASES).find(b=>b.name==="Two Hand Mace");b.mods.find(m=>m.name==="#% increased Critical Hit Chance").tiers.forEach(t=>t.weight=0);})();';
  const Z = createEngine({extra: zero}), [id, mace] = Object.entries(Z.BASES).find(([, b]) => b.name === 'Two Hand Mace');
  const gone = mace.mods.find(m => m.name === '#% increased Critical Hit Chance');
  // No spawn weight on the base (possible only after a faulty data refresh): answered without any search.
  const started = Date.now();
  const r = planItem(Z, {baseId: id, itemLevel: 79, targets: [{id: gone.id, tier: 1}], seed: 7});
  assert.equal(r.ok, false); assert.equal(r.reason, 'target-cannot-roll');
  assert.match(r.message, /cannot roll on a Two Hand Mace/);
  assert.ok(Date.now() - started < 2000, 'no search was run');
  // A tier above the item's level: +5 to Level of all Melee Skills needs item level 81.
  const [maceId, real] = baseNamed('Two Hand Mace'), melee = real.mods.find(m => m.name === '+# to Level of all Melee Skills');
  const low = planItem(E, {baseId: maceId, itemLevel: 79, targets: [{id: melee.id, tier: 0}], seed: 7});
  assert.equal(low.reason, 'target-cannot-roll'); assert.match(low.message, /needs item level 81; this item is level 79/);
  assert.deepEqual(low.targets.map(t => t.needsItemLevel), [81]);
  // The next tier (+4, level 55) is fine on the same item.
  assert.notEqual(planItem(E, {baseId: maceId, itemLevel: 79, targets: [{id: melee.id, tier: 1}], seed: 7, search: {screenN: 8, finalN: 20, screenMs: 0, finalMs: 0, minTrials: 5}}).reason, 'target-cannot-roll');
  // The simulator itself refuses such a goal too, so no caller can loop on it.
  const C = Object.assign(E.planContext(real, [], [], [E.flatten(melee, 0)], 79, 'normal', 'custom'), {league: 'challenge'});
  const trial = E.simTrial(C, E.candidateStrategies(C)[0] || {}, E.mulberry(1));
  assert.equal(trial.status, 'failed'); assert.equal(trial.reason, 'target_cannot_roll'); assert.equal(trial.operations, 0);
});

test('a plan says what its odds rest on, and on a base without weights that they are not known', () => {
  const quick = {screenN: 12, finalN: 40, screenMs: 0, finalMs: 0, minTrials: 10};
  const [ringId, ring] = baseNamed('Ring'), life = ring.mods.find(m => m.name === '+# to maximum Life');
  const known = planItem(E, {baseId: ringId, targets: [{id: life.id, tier: 4}], seed: 7, search: quick});
  assert.equal(known.oddsBasis, 'community');
  assert.match(known.caveats[0], /community weights/); assert.match(known.recipeHtml, /What the odds rest on/);
  const [daggerId, dagger] = baseNamed('Dagger'), any = dagger.mods.find(m => !m.des);
  const unknown = planItem(E, {baseId: daggerId, targets: [{id: any.id, tier: any.tiers.length - 1}], seed: 7, search: quick});
  assert.equal(unknown.oddsBasis, 'placeholder');
  assert.match(unknown.caveats[0], /No weights are known for Dagger/); assert.match(unknown.recipeHtml, /Odds not known for this base/);
  assert.equal(E.weightsKnown(ring), true); assert.equal(E.weightsKnown(dagger), false);
});

test('known defect: 15 bases carry one placeholder weight for every tier, so their odds are not real',
  {todo: 'no source of real weights is known (the game client only says whether a modifier can roll); until one is, a plan on these bases says that its odds are not known'}, () => {
    const flat = Object.values(E.BASES).filter(b => new Set(b.mods.filter(m => !m.des && !m.essOnly && !m.blood && !m.tree).flatMap(m => m.tiers.map(t => t.weight))).size === 1).map(b => b.name);
    assert.deepEqual(flat, [], 'bases whose ordinary tiers all share one weight');
  });
