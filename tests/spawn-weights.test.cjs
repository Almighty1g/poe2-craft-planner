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

test('every modifier tier the planner offers has a spawn weight above zero on its base', () => {
  let tiers = 0;
  for (const base of Object.values(E.BASES)) for (const m of base.mods) {
    assert.ok(m.tiers.length > 0, `${base.name}: ${m.name} has no tier`);
    for (const t of m.tiers) { assert.ok(Number.isFinite(t.weight) && t.weight > 0, `${base.name}: ${m.name} ${t.t} has weight ${t.weight}`); tiers++; }
  }
  assert.ok(tiers > 10000, `${tiers} tiers checked`);
});

test('the two-hand mace offers "increased Critical Hit Chance" and no flat critical chance suffix', () => {
  // The flat "+#% to Critical Hit Chance" suffix is reported to have no ordinary weight on two-hand maces.
  const [, mace] = baseNamed('Two Hand Mace'), crit = [...mace.mods].filter(m => !m.des && /Critical Hit Chance/.test(m.name));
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

test('known defect: a target that cannot roll on the base, and that no modelled tool adds, is refused at once with the reason',
  {todo: 'state-rules branch: today the search runs to its limit (about 50 seconds) and returns "no-reliable-strategy"'}, () => {
    const zero = '(function(){const b=Object.values(BASES).find(b=>b.name==="Two Hand Mace");b.mods.find(m=>m.name==="#% increased Critical Hit Chance").tiers.forEach(t=>t.weight=0);})();';
    const Z = createEngine({extra: zero}), [id, mace] = Object.entries(Z.BASES).find(([, b]) => b.name === 'Two Hand Mace');
    const gone = mace.mods.find(m => m.name === '#% increased Critical Hit Chance');
    // A tiny search budget keeps this expected failure quick; the fix must not need a search at all.
    const r = planItem(Z, {baseId: id, itemLevel: 79, targets: [{id: gone.id, tier: 1}], seed: 7, search: {screenN: 2, finalN: 2, screenMs: 0, finalMs: 0, minTrials: 1, maxActions: 30}});
    assert.equal(r.ok, false);
    assert.equal(r.reason, 'target-cannot-roll');
  });

test('known defect: 15 bases carry one placeholder weight for every tier, so their odds are not real',
  {todo: 'needs spawn weights from the game client for these bases; until then a plan on them must say its odds are not known'}, () => {
    const flat = Object.values(E.BASES).filter(b => new Set(b.mods.filter(m => !m.des).flatMap(m => m.tiers.map(t => t.weight))).size === 1).map(b => b.name);
    assert.deepEqual(flat, [], 'bases whose ordinary tiers all share one weight');
  });
