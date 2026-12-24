'use strict';
// "Other modifiers may stay on the finished item": a setting, off by default.
//
// Off: every modifier that was not asked for is removed, as before. On: such a modifier may stay; a modifier that
// was marked for removal on the starting item still goes (and goes again if it comes back), and so does anything
// in a wanted modifier's way or in a slot one needs. The order worked out per craft (the solver) follows the
// setting. The tested strategies always remove; every plan says which setting it was made with.
const test = require('node:test');
const assert = require('node:assert/strict');
const {createEngine, planItem} = require('../engine.cjs');
const {prng, pick, randomCraft, contextOf} = require('./support/random-crafts.cjs');
const {market, MARKETS} = require('./support/markets.cjs');
const {setPrices} = require('./support/fixed-prices.cjs');

const SHIFT = Number(process.env.POE2_CHECK_SEED || 0) * 1000003;
const GUARD = {maxMs: 60000};
const engineFor = name => { const E = createEngine(); market(E, name); return E; };
const baseNamed = (E, name) => Object.values(E.BASES).find(b => b.name === name);
const LIFE = '+# to maximum Life', FIRE = '+#% to Fire Resistance', COLD = '+#% to Cold Resistance', MANA = '+# to maximum Mana';
const agrees = (expected, sim) => Math.abs(sim.mean - expected) <= 4 * sim.standardError + 0.02 * expected;
const flatOf = (E, base) => (name, tier) => E.flatten(base.mods.find(m => m.name === name && !m.des), tier);
function ringCraft(E, opts = {}) {
  const ring = baseNamed(E, 'Ring'), flat = flatOf(E, ring);
  return Object.assign(E.planContext(ring, [], [], [flat(LIFE, 2), flat(FIRE, 2)], 82, 'normal', 'custom', opts), {league: 'challenge'});
}
// Every step the plan can take from the items it can reach.
function reached(plan) {
  const R = plan.solution, seen = new Set([R.start]), queue = [R.start], out = [];
  while (queue.length) {
    const i = queue.pop(), a = R.choice[i]; if (!a) continue;
    out.push({s: R.states[i], a, step: R.menu[a.m]});
    for (let k = 0; k < a.to.length; k++) if (!seen.has(a.to[k])) { seen.add(a.to[k]); queue.push(a.to[k]); }
  }
  return out;
}
// The items a plan ends on, played out on full items.
function finishedItems(E, C, plan, trials, seed) {
  const policy = E.solverPolicy(C, plan.solution), rng = E.mulberry(seed), items = [];
  for (let i = 0; i < trials; i++) { const t = E.simTrial(C, policy, rng, {}); assert.equal(t.status, 'completed', t.reason); items.push([...t.terminalState.mods]); }
  return items;
}

test('pair 2 of the design: with other modifiers allowed to stay the plan uses no Orb of Annulment, augments Magic items, and is much cheaper', () => {
  const E = engineFor('BUILTIN_LIKE'), off = E.solvePlan(ringCraft(E)), C = ringCraft(E, {leftovers: true}), on = E.solvePlan(C);
  assert.equal(off.ok && on.ok, true);
  assert.equal(off.leftovers, false); assert.equal(on.leftovers, true);
  assert.ok(!on.tools.includes('Orb of Annulment'), on.tools.join(', '));
  assert.ok(reached(on).some(x => x.s.r === 'magic' && x.step.kind === 'augment'), 'a Magic item with one modifier is augmented');
  assert.ok(!off.tools.some(t => /Augmentation/.test(t)), 'with every other modifier to be removed the plan does not augment: ' + off.tools.join(', '));
  assert.ok(on.expected < off.expected / 3, `${on.expected.toFixed(1)} ex against ${off.expected.toFixed(1)} ex`);
  const sim = E.solverSimulate(C, on.solution, 2500, 5, GUARD);
  assert.equal(sim.allFinished, true); assert.ok(agrees(on.expected, sim), `solver ${on.expected.toFixed(1)}, played out ${sim.mean.toFixed(1)} ± ${sim.standardError.toFixed(1)}`);
});

test('pair 3 of the design: with a base at 1 ex the plan starts over somewhere, with a base at 2,000 ex nowhere; the plan says when it starts over', () => {
  const E = engineFor('BUILTIN_LIKE'), cheap = E.solvePlan(ringCraft(E, {basePrice: 1})), dear = E.solvePlan(ringCraft(E, {basePrice: 2000})), none = E.solvePlan(ringCraft(E));
  assert.ok(cheap.tools.includes('a fresh base') && cheap.startOver.positions > 0);
  assert.ok(!dear.tools.includes('a fresh base')); assert.equal(dear.startOver.positions, 0);
  assert.equal(cheap.startOver.positions, reached(cheap).filter(x => x.step.kind === 'restart').length);
  assert.match(cheap.startOver.note, /^The plan gives the item up for a fresh base \(.+\) on \d+ of the items it can reach.*An item that is given up is counted as worth nothing\.$/);
  assert.equal(dear.startOver.note, 'The plan never starts over.'); assert.equal(none.startOver.note, 'The plan never starts over.');
  assert.match(E.solverPlanHTML(cheap), /<b>Starting over:<\/b> The plan gives the item up for a fresh base/);
  assert.doesNotMatch(E.solverPlanHTML(dear), /Starting over:/);
  assert.ok(Math.abs(dear.expected - none.expected) < 1e-6, 'a base nobody would buy changes nothing');
});

test('what the finished item looks like: off, the wanted modifiers and nothing else; on, the wanted modifiers and whatever else stayed', () => {
  const E = engineFor('BUILTIN_LIKE'), ring = baseNamed(E, 'Ring'), wanted = [LIFE, FIRE].map(n => ring.mods.find(m => m.name === n && !m.des).id).sort();
  for (const leftovers of [false, true]) {
    const C = ringCraft(E, {leftovers}), plan = E.solvePlan(C), items = finishedItems(E, C, plan, 300, 8);
    for (const mods of items) for (const id of wanted) assert.ok(mods.some(m => m.id === id), 'every finished item has both wanted modifiers');
    const withOthers = items.filter(mods => mods.length > 2).length;
    if (leftovers) assert.ok(withOthers > 100, `${withOthers} of 300 finished items carry another modifier`);
    else assert.equal(withOthers, 0);
  }
});

test('a modifier marked for removal still goes when others may stay, and goes again if it comes back', () => {
  const E = engineFor('BUILTIN_LIKE'), ring = baseNamed(E, 'Ring'), flat = flatOf(E, ring), cold = ring.mods.find(m => m.name === COLD && !m.des).id;
  const craft = leftovers => Object.assign(E.planContext(ring, [flat(LIFE, 2)], [flat(COLD, 5)], [flat(FIRE, 2)], 82, 'rare', 'finish', {leftovers}), {league: 'challenge'});
  const off = E.solvePlan(craft(false)), C = craft(true), on = E.solvePlan(C);
  assert.equal(off.ok && on.ok, true);
  assert.ok(on.expected < off.expected, `${on.expected.toFixed(1)} against ${off.expected.toFixed(1)}`);
  // The starting item names the modifier to remove, in both settings.
  for (const plan of [off, on]) {
    assert.match(plan.steps[0].item, /\+#% to Cold Resistance still to remove$/);
    assert.deepEqual([...plan.steps[0].position.toRemove], [COLD]);
  }
  // No finished item carries it, although other modifiers may stay and it can be rolled again on the way.
  const items = finishedItems(E, C, on, 400, 9);
  assert.equal(items.filter(mods => mods.some(m => m.id === cold)).length, 0);
  assert.ok(items.some(mods => mods.length > 2), 'other modifiers did stay');
  assert.ok(reached(on).some(x => x.a.why.some(w => /brings back \+#% to Cold Resistance, which was marked for removal/.test(w))), 'the plan knows the modifier can come back');
  // A position with it on the item is not finished; without it, with another modifier on, it is.
  const M = on.solution.M, at = mods => E.solverPosition(M, {rarity: 'rare', mods});
  const life = E.sMod(flat(LIFE, 2), 2), fire = E.sMod(flat(FIRE, 2), 2), coldMod = E.sMod(flat(COLD, 5), 5), mana = E.sMod(flat(MANA, 5), 5);
  assert.equal(E.solverDone(M, at([life, fire])), true);
  assert.equal(E.solverDone(M, at([life, fire, mana])), true, 'another modifier may stay');
  assert.equal(E.solverDone(M, at([life, fire, coldMod])), false, 'the one marked for removal may not');
  assert.equal(E.solverDone(M, at([life, fire, Object.assign({}, mana, {crafted: true})])), false, 'a crafted modifier that was not asked for always goes');
  const strict = off.solution.M;
  assert.equal(E.solverDone(strict, E.solverPosition(strict, {rarity: 'rare', mods: [life, fire, mana]})), false, 'with the setting off nothing else may stay');
});

test('the starting item\'s modifiers to remove are followed by name, so the first steps use the real pool, not an average', () => {
  // Rare ring with Life to keep and two suffixes to remove; Fire Resistance wanted. Every step the plan lists for
  // the starting item and for the items one step on is compared with the rule functions: exactly equal.
  const E = engineFor('CHEAP_OMENS'), ring = baseNamed(E, 'Ring'), flat = flatOf(E, ring), other = ring.mods.find(m => !m.des && m.type === 'suffix' && ![FIRE, COLD].includes(m.name) && m.groups.every(g => !ring.mods.find(x => x.name === FIRE).groups.includes(g)));
  for (const leftovers of [false, true]) {
    const C = Object.assign(E.planContext(ring, [flat(LIFE, 2)], [flat(COLD, 5), E.flatten(other, other.tiers.length - 1)], [flat(FIRE, 2)], 82, 'rare', 'finish', {leftovers}), {league: 'challenge'});
    const plan = E.solvePlan(C), S = plan.solution, M = S.M, menu = S.menu; let compared = 0;
    assert.equal(plan.ok, true); assert.equal(plan.steps[0].position.toRemove.length, 2);
    const start = E.craftStart(C), s = E.solverPosition(M, start);
    assert.equal(s.j.prefix + s.j.suffix, 0, 'nothing on the starting item is only counted');
    for (const a of menu) {
      if (a.kind === 'essence_upgrade' || a.kind === 'essence_replace') {      // only the essence the planner would use for a target
        const t = M.T.find(x => x.id === a.targetId), recipe = t && (a.kind === 'essence_upgrade' ? t.essU : t.essR);
        if (!recipe || recipe.name !== a.essence) continue;
      }
      const model = E.solverOutcomes(M, s, a), refused = E.craftRefusal(C, start, a);
      assert.equal(!!model, !refused, `${a.kind}: rules ${refused || 'allow'}`);
      if (!model) continue;
      const real = new Map(), mine = new Map();
      for (const o of E.craftOutcomes(C, start, a)) { const k = E.solverKey(E.solverPosition(M, E.craftResultState(start, o))); real.set(k, (real.get(k) || 0) + o.p); }
      for (const [p, u] of model) { const k = E.solverKey(u); mine.set(k, (mine.get(k) || 0) + p); }
      for (const k of new Set([...real.keys(), ...mine.keys()])) assert.ok(Math.abs((real.get(k) || 0) - (mine.get(k) || 0)) < 1e-9, `${a.kind} ${a.orb || ''}: ${real.get(k) || 0} against ${mine.get(k) || 0}`);
      compared++;
    }
    assert.ok(compared >= 8, `${compared} steps compared on the starting item`);
  }
});

test('every plan says which setting it was made with: the solver\'s block, the Node answer, and what the tested strategy does', () => {
  const E = createEngine(), ring = Object.entries(E.BASES).find(([, b]) => b.name === 'Ring'), id = n => ring[1].mods.find(m => m.name === n && !m.des).id;
  const prices = {...market(createEngine(), 'BUILTIN_LIKE')}, quick = {screenN: 10, finalN: 40, screenMs: 0, finalMs: 0, minTrials: 10};
  const ask = {baseId: ring[0], targets: [{id: id(LIFE), tier: 2}, {id: id(FIRE), tier: 2}], seed: 7, search: quick, prices, solver: {trials: 0}};
  const off = planItem(E, ask), on = planItem(E, {...ask, leftovers: true});
  assert.equal(off.leftovers, false); assert.equal(on.leftovers, true);
  assert.equal(off.leftoversNote, 'The tested strategy removes every modifier that was not asked for.');
  assert.match(on.leftoversNote, /^The tested strategy does not follow the setting .other modifiers may stay.: it removes every modifier that was not asked for\.$/);
  assert.equal(off.solver.leftoversNote, 'Every modifier that was not asked for is removed.');
  assert.match(on.solver.leftoversNote, /^Other modifiers may stay on the finished item\. A modifier that was marked for removal is still removed/);
  assert.ok(on.solver.expectedExalted < off.solver.expectedExalted / 3);
  // The tested strategy itself is the same in both: it does not follow the setting.
  assert.equal(on.budgetExalted, off.budgetExalted); assert.equal(on.recipeHtml, off.recipeHtml);
  assert.throws(() => planItem(E, {...ask, leftovers: 'yes'}), /leftovers must be a boolean/);
  // The block on the page carries both sentences, also when there is no plan.
  const priced = engineFor('BUILTIN_LIKE'), C = ringCraft(priced, {leftovers: true}), html = priced.solverPlanHTML(priced.solvePlan(C));
  assert.match(html, /<b>Other modifiers:<\/b> Other modifiers may stay on the finished item\..* The tested strategy does not follow the setting/);
  assert.match(priced.solverPlanHTML(priced.solvePlan(ringCraft(priced))), /<b>Other modifiers:<\/b> Every modifier that was not asked for is removed\. The tested strategy removes every modifier that was not asked for\./);
  const high = Object.assign(priced.planContext(baseNamed(priced, 'Ring'), [], [], [flatOf(priced, baseNamed(priced, 'Ring'))(FIRE, 0)], 60, 'normal', 'custom', {leftovers: true}), {league: 'challenge'});
  assert.match(priced.solverPlanHTML(priced.solvePlan(high)), /No plan: .*<b>Other modifiers:<\/b> Other modifiers may stay/);
});

test('with other modifiers allowed to stay, a locked leftover is not the end: the Fracturing Orb is used without a base price, on an item arranged so that a bad lock cannot hurt', () => {
  // The isolation trick again (two rare prefixes on a two-hand mace, the side omens at 2 ex), now without a base price.
  const solve = (over, opts) => { const E = createEngine(); setPrices(E, {...MARKETS.CHEAP_OMENS, ...over}); const mace = baseNamed(E, 'Two Hand Mace'), flat = flatOf(E, mace);
    const C = Object.assign(E.planContext(mace, [], [], [flat('#% increased Physical Damage', 1), flat('Adds # to # Physical Damage', 0)], 79, 'normal', 'custom', opts), {league: 'challenge'});
    return {E, C, plan: E.solvePlan(C)}; };
  const strict = solve({}, {}).plan, {E, C, plan} = solve({}, {leftovers: true}), M = plan.solution.M;
  assert.equal(reached(strict).filter(x => x.step.kind === 'fracture').length, 0, 'with every other modifier to be removed and no base price: no Fracturing Orb');
  const locks = reached(plan).filter(x => x.s !== 'dead' && x.step.kind === 'fracture');
  assert.ok(locks.length > 0, 'with others allowed to stay: the Fracturing Orb is used');
  for (const {s, a} of locks) {
    // No result ends the craft: the orb can only lock a wanted prefix or a suffix that may stay, and both wanted modifiers are prefixes.
    assert.ok(a.why.every(w => /^locks /.test(w) && !/has to go/.test(w)), a.why.join(' ; '));
    assert.equal(s.j.prefix + s.b.reduce((n, x) => n + x, 0), 0, `no unwanted prefix when the orb is used: ${E.solverDescribe(M, s)}`);
    assert.ok(s.j.suffix >= 1 && a.why.some(w => /^locks another suffix, which now stays for good$/.test(w)));
    [...a.to].forEach((j, k) => { const u = plan.solution.states[j]; assert.notEqual(u, 'dead'); assert.equal(u.f.reduce((n, x) => n + x, 0) + u.jf.suffix, 1); assert.ok(Math.abs(a.p.reduce((n, x) => n + x, 0) - 1) < 1e-12); });
  }
  // A position with a locked leftover says so, and no second Fracturing Orb is offered on it.
  const withLeftover = plan.solution.states.find(u => u !== 'dead' && u.jf.suffix === 1);
  assert.match(E.solverDescribe(M, withLeftover), /1 fractured other suffix that stays/);
  assert.equal(E.solverPositionData(M, withLeftover).others.suffix.fractured, 1);
  assert.equal(E.solverOutcomes(M, withLeftover, plan.solution.menu.find(a => a.kind === 'fracture')), null);
  // It pays, and the number holds when the plan is played out.
  const without = solve({'Fracturing Orb': 1e6}, {leftovers: true}).plan;
  assert.ok(plan.expected < without.expected * 0.9, `${plan.expected.toFixed(0)} ex with the orb, ${without.expected.toFixed(0)} ex without`);
  assert.ok(plan.expected < strict.expected / 2, `${plan.expected.toFixed(0)} ex against ${strict.expected.toFixed(0)} ex when every other modifier has to go`);
  // A real item: a locked suffix that was not asked for. Off: it can never be finished. On: it stays, and takes its slot.
  const mace = baseNamed(E, 'Two Hand Mace'), suffix = mace.mods.find(m => !m.des && m.type === 'suffix'), locked = E.sMod(E.flatten(suffix, 0), 0, {fractured: true});
  assert.equal(E.solverPosition(solve({}, {}).plan.solution.M, {rarity: 'rare', mods: [locked]}), 'dead');
  const stays = E.solverPosition(M, {rarity: 'rare', mods: [locked]});
  assert.equal(stays.jf.suffix, 1); assert.equal(stays.j.suffix, 0);
});

test('on 100 random crafts with awkward starting items and other modifiers allowed to stay, every plan plays out cleanly and ends on an item that meets the goal', () => {
  const E = engineFor('BUILTIN_LIKE'), tally = {}; let played = 0, withOthers = 0, cheaper = 0, compared = 0;
  for (let n = 0; n < 100; n++) {
    const seed = 5000 + n + SHIFT, craft = randomCraft(E, seed), R = prng(seed * 11 + 3);
    const context = leftovers => { const C = contextOf(E, craft); C.leftovers = leftovers; return C; };
    const C = context(true); if (R() < 0.4) C.basePrice = pick(R, [1, 5, 40]);
    const what = `seed ${seed}: ${craft.base}, ${craft.rarity}, kept ${JSON.stringify(craft.keepers)}, to remove ${JSON.stringify(craft.junk)}, ${craft.targets.length} to add, base price ${C.basePrice}`;
    const plan = E.solvePlan(C, {maxStates: 2500});
    tally[plan.ok ? 'plan' : plan.reason] = (tally[plan.ok ? 'plan' : plan.reason] || 0) + 1;
    if (!plan.ok) continue;
    // Never dearer than the plan that removes everything (when that one exists within the same limit).
    const strictContext = context(false); strictContext.basePrice = C.basePrice;
    const strict = E.solvePlan(strictContext, {maxStates: 2500});
    if (strict.ok) { compared++; assert.ok(plan.expected <= strict.expected * (1 + 1e-9) + 1e-9, `${what}: ${plan.expected} with others allowed to stay, ${strict.expected} without`); if (plan.expected < strict.expected * 0.99) cheaper++; }
    // Played out.
    const policy = E.solverPolicy(C, plan.solution), rng = E.mulberry(seed), M = plan.solution.M, removeIds = new Set(craft.junk.map(j => j.id));
    for (let i = 0; i < 6; i++) {
      const t = E.simTrial(C, policy, rng, {maxActions: 3000});
      assert.ok(t.status === 'completed' || t.reason === 'action_cap', `${what}: ${t.status} ${t.reason}`);
      if (t.status !== 'completed') continue;
      const mods = [...t.terminalState.mods]; played++;
      for (const target of M.T) assert.ok(mods.some(m => E.simSatisfies(m, target.flat)), `${what}: ${target.name} is missing on the finished item`);
      const others = mods.filter(m => !M.T.some(target => E.simSatisfies(m, target.flat)));
      if (others.length) withOthers++;
      for (const m of others) {
        assert.ok(!m.crafted && !m.des, `${what}: a crafted or desecrated modifier that was not asked for stayed`);
        assert.ok(!removeIds.has(m.id), `${what}: a modifier marked for removal stayed`);
      }
    }
  }
  assert.ok(played >= 300 && withOthers >= 50, `${played} finished items, ${withOthers} with other modifiers; ${JSON.stringify(tally)}`);
  assert.ok(compared >= 50 && cheaper >= 20, `${cheaper} of ${compared} crafts are cheaper with others allowed to stay`);
});
