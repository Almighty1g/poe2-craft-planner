'use strict';
// The goal of a craft has two settings, both off by default and both followed by the order worked out per craft
// (the solver). The tested strategies follow neither: they aim for every wanted modifier and remove everything else,
// and every plan says which settings it was made with.
//
// 1. "Other modifiers may stay on the finished item". Off: every modifier that was not asked for is removed, as
//    before. On: such a modifier may stay; a modifier that was marked for removal on the starting item still goes
//    (and goes again if it comes back), and so does anything in a wanted modifier's way or in a slot one needs.
// 2. "At least N of the wanted modifiers". The finished item needs every modifier that is a must (by default the
//    ones kept from the starting item) and at least N wanted modifiers in all.
const test = require('node:test');
const assert = require('node:assert/strict');
const {createEngine, planItem} = require('../engine.cjs');
const {prng, pick, randomCraft, contextOf} = require('./support/random-crafts.cjs');
const {market, MARKETS} = require('./support/markets.cjs'), {leastFound} = require('./support/solver-kit.cjs');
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
  assert.equal(off.goal.leftovers, false); assert.equal(on.goal.leftovers, true);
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

test('a crafted modifier that was marked for removal: once it is gone, the same modifier rolled again has to go too', () => {
  // Found by a random craft (a One Hand Axe with a crafted modifier to remove): the crafted one was removed, the
  // same modifier came back from an ordinary roll, and the plan let it stay as "another modifier".
  const E = engineFor('BUILTIN_LIKE'), ring = baseNamed(E, 'Ring'), flat = flatOf(E, ring), cold = ring.mods.find(m => m.name === COLD && !m.des).id;
  const C = Object.assign(E.planContext(ring, [flat(LIFE, 2)], [Object.assign(flat(COLD, 5), {crafted: true})], [flat(FIRE, 2)], 82, 'rare', 'finish', {leftovers: true}), {league: 'challenge'});
  const plan = E.solvePlan(C), M = plan.solution.M; assert.equal(plan.ok, true);
  const life = E.sMod(flat(LIFE, 2), 2), fire = E.sMod(flat(FIRE, 2), 2), again = E.sMod(flat(COLD, 3), 3), mana = E.sMod(flat(MANA, 5), 5);
  const back = E.solverPosition(M, {rarity: 'rare', mods: [life, fire, again]});
  assert.deepEqual([...E.solverPositionData(M, back).toRemove], [COLD]);
  assert.equal(E.solverDone(M, back), false, 'the marked modifier, rolled again as an ordinary one, has to go');
  assert.equal(E.solverDone(M, E.solverPosition(M, {rarity: 'rare', mods: [life, fire, mana]})), true, 'another modifier may stay');
  assert.equal(finishedItems(E, C, plan, 400, 18).filter(mods => mods.some(m => m.id === cold)).length, 0, 'no finished item carries it, crafted or not');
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
      if (a.kind === 'essence_upgrade' || a.kind === 'essence_replace') {      // only the essences that give a target at its tier or better
        const t = M.T.find(x => x.id === a.targetId);
        if (!t || !(a.kind === 'essence_upgrade' ? t.essU : t.essR).some(r => r.name === a.essence)) continue;
      }
      if (a.kind === 'desecrate' || a.kind === 'reveal' || (a.kind === 'annul' && a.side === 'des')) continue;   // only for a craft that is after a desecrated modifier (solver.test)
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

test('every plan says which settings it was made with: the solver\'s block, the Node answer, and what the tested strategy does', () => {
  const E = createEngine(), ring = Object.entries(E.BASES).find(([, b]) => b.name === 'Ring'), id = n => ring[1].mods.find(m => m.name === n && !m.des).id;
  const prices = {...market(createEngine(), 'BUILTIN_LIKE')}, quick = {screenN: 10, finalN: 40, screenMs: 0, finalMs: 0, minTrials: 10};
  const ask = {baseId: ring[0], targets: [{id: id(LIFE), tier: 2}, {id: id(FIRE), tier: 2}], seed: 7, search: quick, prices, solver: {trials: 0}};
  const off = planItem(E, ask), on = planItem(E, {...ask, leftovers: true});
  assert.deepEqual({...off.goal, must: [...off.goal.must]}, {wanted: 2, atLeast: 2, must: [], leftovers: false});
  assert.equal(on.goal.leftovers, true);
  assert.equal(off.goalNote, 'The tested strategy has the same goal.');
  assert.equal(on.goalNote, 'The tested strategy does not follow this setting: it aims for all 2 wanted modifiers and removes every other modifier.');
  assert.equal(off.solver.goalNote, 'The finished item has all 2 wanted modifiers and nothing else.');
  assert.equal(on.solver.goalNote, 'The finished item has all 2 wanted modifiers; other modifiers may stay on it, except any that was marked for removal.');
  assert.ok(on.solver.expectedExalted < off.solver.expectedExalted / 3);
  // The tested strategy itself is the same in both: it does not follow the setting.
  assert.equal(on.budgetExalted, off.budgetExalted); assert.equal(on.recipeHtml, off.recipeHtml);
  assert.throws(() => planItem(E, {...ask, leftovers: 'yes'}), /leftovers must be a boolean/);
  // The block on the page carries both sentences, also when there is no plan.
  const priced = engineFor('BUILTIN_LIKE'), C = ringCraft(priced, {leftovers: true}), html = priced.solverPlanHTML(priced.solvePlan(C));
  assert.match(html, /<b>Goal:<\/b> The finished item has all 2 wanted modifiers; other modifiers may stay on it, except any that was marked for removal\. The tested strategy does not follow this setting: it aims for all 2 wanted modifiers and removes every other modifier\./);
  assert.match(priced.solverPlanHTML(priced.solvePlan(ringCraft(priced))), /<b>Goal:<\/b> The finished item has all 2 wanted modifiers and nothing else\. The tested strategy has the same goal\./);
  const high = Object.assign(priced.planContext(baseNamed(priced, 'Ring'), [], [], [flatOf(priced, baseNamed(priced, 'Ring'))(FIRE, 0)], 60, 'normal', 'custom', {leftovers: true}), {league: 'challenge'});
  assert.match(priced.solverPlanHTML(priced.solvePlan(high)), /No plan: .*<b>Goal:<\/b> The finished item has the wanted modifier; other modifiers may stay/);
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

test('on random crafts with awkward starting items (100 or more, until 60 of them have a plan), other modifiers allowed to stay and in half of them an "at least" goal, every plan plays out cleanly and ends on an item that meets the goal', t => {
  // How many of the crafts drawn fit the small limit used here depends on the seed, so crafts are drawn until 60 have a plan.
  const E = engineFor('BUILTIN_LIKE'), tally = {}; let played = 0, withOthers = 0, cheaper = 0, compared = 0, fewer = 0, drawn = 0;
  for (let n = 0; n < 500 && (n < 100 || !(tally.plan >= 60)); n++) {
    drawn++;
    const seed = 5000 + n + SHIFT, craft = randomCraft(E, seed), R = prng(seed * 11 + 3);
    const wantedCount = craft.targets.filter(t => !t.des).length + craft.keepers.length, atLeast = R() < 0.5 && wantedCount > 1 ? 1 + Math.floor(R() * (wantedCount - 1)) : null;
    const context = leftovers => { const C = contextOf(E, craft); C.leftovers = leftovers; C.atLeast = atLeast; return C; };
    const C = context(true); if (R() < 0.4) C.basePrice = pick(R, [1, 5, 40]);
    const what = `seed ${seed}: ${craft.base}, ${craft.rarity}, kept ${JSON.stringify(craft.keepers)}, to remove ${JSON.stringify(craft.junk)}, ${craft.targets.length} to add, at least ${atLeast}, base price ${C.basePrice}`;
    const plan = E.solvePlan(C, {maxStates: 2500});
    tally[plan.ok ? 'plan' : plan.reason] = (tally[plan.ok ? 'plan' : plan.reason] || 0) + 1;
    if (!plan.ok) continue;
    // Never dearer than the plan that removes everything (when that one exists within the same limit).
    const strictContext = context(false); strictContext.basePrice = C.basePrice;
    const strict = E.solvePlan(strictContext, {maxStates: 2500});
    if (strict.ok) { compared++; assert.ok(leastFound(plan) <= leastFound(strict) * (1 + 1e-9) + 1e-9, `${what}: ${leastFound(plan)} with others allowed to stay, ${leastFound(strict)} without`); if (plan.expected < strict.expected * 0.99) cheaper++; }
    // Played out.
    const policy = E.solverPolicy(C, plan.solution), rng = E.mulberry(seed), M = plan.solution.M, removeIds = new Set(craft.junk.map(j => j.id));
    for (let i = 0; i < 6; i++) {
      const t = E.simTrial(C, policy, rng, {maxActions: 3000});
      assert.ok(t.status === 'completed' || t.reason === 'action_cap', `${what}: ${t.status} ${t.reason}`);
      if (t.status !== 'completed') continue;
      const mods = [...t.terminalState.mods]; played++;
      const on = M.T.filter(target => mods.some(m => E.simSatisfies(m, target.flat)));
      assert.ok(on.length >= plan.goal.atLeast, `${what}: ${on.length} wanted modifiers on the finished item, ${plan.goal.atLeast} needed`);
      for (const target of M.T) if (target.must) assert.ok(on.includes(target), `${what}: ${target.name} is a must and is missing on the finished item`);
      if (on.length < M.T.length) fewer++;
      const others = mods.filter(m => !M.T.some(target => E.simSatisfies(m, target.flat)));
      if (others.length) withOthers++;
      for (const m of others) {
        assert.ok(!m.crafted && !m.des, `${what}: a crafted or desecrated modifier that was not asked for stayed`);
        assert.ok(!removeIds.has(m.id), `${what}: a modifier marked for removal stayed`);
      }
    }
  }
  t.diagnostic(`${drawn} crafts drawn; ${played} finished items, ${withOthers} with other modifiers, ${fewer} with fewer than all wanted modifiers; ${JSON.stringify(tally)}`);
  assert.ok(played >= 300 && withOthers >= 50 && fewer >= 20, `${drawn} crafts drawn; ${played} finished items, ${withOthers} with other modifiers, ${fewer} with fewer than all wanted modifiers; ${JSON.stringify(tally)}`);
  assert.ok(compared >= 50 && cheaper >= 20, `${cheaper} of ${compared} crafts are cheaper with others allowed to stay`);
});

// ---------- at least N of the wanted modifiers ----------

const MACE = ['#% increased Physical Damage', 'Adds # to # Physical Damage', '#% increased Physical Damage, +# to Accuracy Rating',
  '#% increased Attack Speed', '#% increased Critical Hit Chance', '+# to Level of all Melee Skills'];

test('at least two of three wanted modifiers on a ring: much cheaper than all three, and every finished item has at least two', () => {
  const E = engineFor('LIVE_LIKE'), ring = baseNamed(E, 'Ring'), flat = flatOf(E, ring), wanted = [LIFE, FIRE, COLD].map(n => ring.mods.find(m => m.name === n && !m.des).id);
  const craft = opts => Object.assign(E.planContext(ring, [], [], [flat(LIFE, 2), flat(FIRE, 2), flat(COLD, 2)], 82, 'normal', 'custom', {basePrice: 5, ...opts}), {league: 'challenge'});
  const all = E.solvePlan(craft({})), C = craft({atLeast: 2}), two = E.solvePlan(C), one = E.solvePlan(craft({atLeast: 1}));
  assert.equal(all.ok && two.ok && one.ok, true);
  assert.deepEqual({...two.goal, must: [...two.goal.must]}, {wanted: 3, atLeast: 2, must: [], leftovers: false});
  assert.equal(two.goalNote, 'The finished item has at least 2 of the 3 wanted modifiers and nothing else.');
  assert.equal(all.goalNote, 'The finished item has all 3 wanted modifiers and nothing else.');
  assert.match(E.solverPlanHTML(two), /<b>Goal:<\/b> The finished item has at least 2 of the 3 wanted modifiers and nothing else\. The tested strategy does not follow this setting: it aims for all 3 wanted modifiers and removes every other modifier\./);
  assert.ok(two.expected < all.expected / 3 && one.expected < two.expected, `${one.expected.toFixed(1)}, ${two.expected.toFixed(1)}, ${all.expected.toFixed(1)} ex for at least one, two and all three`);
  const sim = E.solverSimulate(C, two.solution, 2000, 6, GUARD);
  assert.equal(sim.allFinished, true); assert.ok(agrees(two.expected, sim), `solver ${two.expected.toFixed(1)}, played out ${sim.mean.toFixed(1)} ± ${sim.standardError.toFixed(1)}`);
  const items = finishedItems(E, C, two, 300, 12); let exactlyTwo = 0;
  for (const mods of items) {
    const on = wanted.filter(id => mods.some(m => m.id === id)).length;
    assert.ok(on >= 2, `${on} wanted modifiers on a finished item`); assert.equal(mods.length, on, 'and nothing else: other modifiers may not stay here');
    if (on === 2) exactlyTwo++;
  }
  assert.ok(exactlyTwo > 150, `${exactlyTwo} of 300 finished items have two of the three`);
  // With other modifiers allowed to stay as well it gets cheaper again.
  const both = E.solvePlan(craft({atLeast: 2, leftovers: true}));
  assert.ok(both.expected < two.expected, `${both.expected.toFixed(1)} against ${two.expected.toFixed(1)}`);
  assert.equal(both.goalNote, 'The finished item has at least 2 of the 3 wanted modifiers; other modifiers may stay on it, except any that was marked for removal.');
  // Asking for more than there are is refused, not searched.
  const tooMany = E.solvePlan(Object.assign(craft({}), {atLeast: 4}));
  assert.deepEqual([tooMany.ok, tooMany.reason, tooMany.detail], [false, 'impossible-goal', 'at_least_more_than_wanted']);
});

test('a must is on every finished item; a modifier kept from the starting item is a must unless it is released', () => {
  const E = engineFor('LIVE_LIKE'), ring = baseNamed(E, 'Ring'), flat = flatOf(E, ring), id = n => ring.mods.find(m => m.name === n && !m.des).id;
  // From a Normal base: at least two of three, where the third (Cold Resistance at its best tier) is much the hardest.
  // Without a must almost no finished item has it; made a must, it is on every finished item, at a higher cost.
  const want = pinned => Object.assign(E.planContext(ring, [], [], [flat(LIFE, 2), flat(FIRE, 2), Object.assign(flat(COLD, 0), pinned ? {must: true} : {})], 82, 'normal', 'custom', {basePrice: 5, atLeast: 2}), {league: 'challenge'});
  const free = E.solvePlan(want(false)), lacking = finishedItems(E, want(false), free, 300, 13).filter(mods => !mods.some(m => m.id === id(COLD))).length;
  assert.ok(lacking > 200, `without a must, ${lacking} of 300 finished items lack the hard modifier`);
  const C = want(true), pinned = E.solvePlan(C);
  assert.deepEqual([...pinned.goal.must], [flat(COLD, 0).name]);
  assert.equal(pinned.goalNote, `The finished item has at least 2 of the 3 wanted modifiers (always among them: ${flat(COLD, 0).name}) and nothing else.`);
  assert.ok(pinned.expected > 2 * free.expected, `a must on the hard modifier makes the craft dearer: ${pinned.expected.toFixed(1)} against ${free.expected.toFixed(1)}`);
  for (const mods of finishedItems(E, C, pinned, 300, 13)) assert.ok(mods.some(m => m.id === id(COLD) && m.ti === 0), 'the hard modifier is on every finished item');
  // From a Rare item with Life on it and kept: Life is a must by default, so no step may lose it for good.
  const kept = must => Object.assign(E.planContext(ring, [Object.assign(flat(LIFE, 2), must === false ? {must: false} : {})], [flat(MANA, 5)], [flat(FIRE, 2), flat(COLD, 2)], 82, 'rare', 'finish', {atLeast: 2}), {league: 'challenge'});
  const held = E.solvePlan(kept()), released = E.solvePlan(kept(false));
  assert.deepEqual([...held.goal.must], [flat(LIFE, 2).name]); assert.deepEqual([...released.goal.must], []);
  assert.ok(released.expected <= held.expected + 1e-9, `${released.expected.toFixed(1)} released, ${held.expected.toFixed(1)} held`);
  for (const mods of finishedItems(E, kept(), held, 200, 14)) assert.ok(mods.some(m => m.id === id(LIFE)));
  // The number needed is never below the number of musts: one kept and one marked make two, whatever was asked.
  const twoMusts = E.planContext(ring, [flat(LIFE, 2)], [], [Object.assign(flat(FIRE, 2), {must: true}), flat(COLD, 2)], 82, 'rare', 'finish', {atLeast: 1});
  assert.equal(E.craftGoal(twoMusts).atLeast, 2);
  assert.equal(E.craftGoalNote(twoMusts, 'solver'), 'The finished item has at least 2 of the 3 wanted modifiers (always among them: +31–35% to Fire Resistance, +80–99 to maximum Life) and nothing else.');
  // A kept modifier that could not be put back (it is crafted and no essence gives it): losing it ends the craft when
  // it is a must, and does not when it was released, because two of the other wanted modifiers can still be had.
  const rarity = ring.mods.find(m => m.name === '#% increased Rarity of Items found' && !m.des && m.type === 'prefix');
  const fragile = must => Object.assign(E.planContext(ring, [Object.assign(E.flatten(rarity, 2), {crafted: true}, must === false ? {must: false} : {})], [flat(MANA, 5)],
    [flat(FIRE, 2), flat(COLD, 2)], 82, 'rare', 'finish', {atLeast: 2}), {league: 'challenge'});
  for (const [must, ends] of [[undefined, true], [false, false]]) {
    const craft = fragile(must), M = E.solverModel(craft), start = E.solverPosition(M, E.craftStart(craft));
    const annul = E.craftMenu(craft).find(a => a.kind === 'annul' && a.side === 'any'), lost = E.solverOutcomes(M, start, annul).find(([, , why]) => /^loses /.test(why));
    assert.ok(lost, 'a plain Orb of Annulment can take the kept modifier');
    assert.equal(lost[1] === 'dead', ends, must === false ? 'released: the item goes on without it' : 'a must: losing it ends the craft');
  }
});

test('the six-modifier mace: all six is out of reach, five of six is dear, four of six with other modifiers allowed to stay is a craft', () => {
  const E = engineFor('LIVE_LIKE'), mace = baseNamed(E, 'Two Hand Mace'), tiers = [5, 5, 5, 5, 4, 2];
  const craft = opts => Object.assign(E.planContext(mace, [], [], MACE.map((n, i) => E.flatten(mace.mods.find(m => m.name === n && !m.des), tiers[i] - 1)), 79, 'normal', 'custom', {basePrice: 5, ...opts}), {league: 'challenge'});
  const all = E.solvePlan(craft({leftovers: true})), five = E.solvePlan(craft({leftovers: true, atLeast: 5})), C = craft({leftovers: true, atLeast: 4}), four = E.solvePlan(C);
  assert.equal(all.ok && five.ok && four.ok, true);
  assert.ok(five.expected < all.expected / 10 && four.expected < five.expected / 10, `${all.expected.toFixed(0)}, ${five.expected.toFixed(0)}, ${four.expected.toFixed(0)} ex for six, five and four of six`);
  assert.ok(four.expected < 1000, `${four.expected.toFixed(0)} ex`);
  const sim = E.solverSimulate(C, four.solution, 500, 15, {maxActions: 400000, ...GUARD});
  assert.equal(sim.allFinished, true, JSON.stringify(sim.reasons));
  assert.ok(agrees(four.expected, sim), `solver ${four.expected.toFixed(0)}, played out ${sim.mean.toFixed(0)} ± ${sim.standardError.toFixed(0)}`);
});

test('a modifier marked for removal that is in a wanted modifier\'s way still goes, even when that wanted modifier is not needed', () => {
  // Ring, Rare: Life kept; a Fire Resistance of too low a tier on it, marked for removal; wanted: Fire Resistance T3
  // and Cold Resistance T3, at least two of the three in all, other modifiers may stay. Life and Cold would do, but
  // the low Fire Resistance was marked for removal, so no finished item carries it.
  const E = engineFor('CHEAP_OMENS'), ring = baseNamed(E, 'Ring'), flat = flatOf(E, ring), fire = ring.mods.find(m => m.name === FIRE && !m.des);
  const low = E.flatten(fire, fire.tiers.length - 1);
  const C = Object.assign(E.planContext(ring, [flat(LIFE, 2)], [low], [flat(FIRE, 2), flat(COLD, 2)], 82, 'rare', 'finish', {leftovers: true, atLeast: 2}), {league: 'challenge'});
  const plan = E.solvePlan(C); assert.equal(plan.ok, true);
  assert.equal(plan.steps[0].position.blockers.length, 1); assert.equal(plan.steps[0].position.blockers[0].hasToGo, true);
  const items = finishedItems(E, C, plan, 300, 16), lowTier = fire.tiers.length - 1;
  assert.equal(items.filter(mods => mods.some(m => m.id === fire.id && m.ti === lowTier)).length, 0, 'the low tier that was marked for removal is on no finished item');
  // The same low tier rolled on the way, on an item where it was never marked, may stay.
  const fresh = Object.assign(E.planContext(ring, [flat(LIFE, 2)], [], [flat(FIRE, 2), flat(COLD, 2)], 82, 'rare', 'finish', {leftovers: true, atLeast: 2}), {league: 'challenge'});
  const M = E.solvePlan(fresh).solution.M, at = mods => E.solverPosition(M, {rarity: 'rare', mods});
  const life = E.sMod(flat(LIFE, 2), 2), cold = E.sMod(flat(COLD, 2), 2), lowMod = E.sMod(low, lowTier);
  assert.equal(E.solverDone(M, at([life, cold, lowMod])), true, 'not marked: a too-low tier of a wanted modifier that is not needed is just another modifier');
  assert.equal(E.solverDone(plan.solution.M, E.solverPosition(plan.solution.M, {rarity: 'rare', mods: [life, cold, lowMod]})), false, 'marked: it has to go');
});

test('a marked modifier of another kind that is in a wanted modifier\'s way goes too (two skill-level suffixes of one group on an amulet)', () => {
  // Amulet, Rare: Life kept; "+# to Level of all Minion Skills" on it, marked for removal. Wanted besides Life: the
  // Melee skills suffix (same group as the Minion one, so it cannot come while that is on) and Fire Resistance.
  // At least two of the three, other modifiers may stay: Life and Fire Resistance would do with the Minion suffix
  // still on the item, but it was marked for removal.
  const E = engineFor('CHEAP_OMENS'), amulet = baseNamed(E, 'Amulet'), flat = flatOf(E, amulet);
  const minion = amulet.mods.find(m => m.name === '+# to Level of all Minion Skills' && !m.des), melee = amulet.mods.find(m => m.name === '+# to Level of all Melee Skills' && !m.des);
  assert.ok(minion.groups.some(g => melee.groups.includes(g)), 'the two share a group');
  const craft = marked => Object.assign(E.planContext(amulet, [flat(LIFE, 4)], marked ? [E.flatten(minion, 2)] : [], [E.flatten(melee, 2), flat(FIRE, 4)], 82, 'rare', 'finish', {leftovers: true, atLeast: 2}), {league: 'challenge'});
  const C = craft(true), plan = E.solvePlan(C); assert.equal(plan.ok, true);
  assert.deepEqual([...plan.steps[0].position.toRemove], ['+# to Level of all Minion Skills']);
  assert.match(plan.steps[0].item, /\+# to Level of all Minion Skills still to remove/);
  const items = finishedItems(E, C, plan, 300, 17);
  assert.equal(items.filter(mods => mods.some(m => m.id === minion.id)).length, 0, 'no finished item carries the marked suffix');
  // Unmarked (rolled on the way on an item that never had it), the same suffix may stay.
  const M = E.solvePlan(craft(false)).solution.M, life = E.sMod(flat(LIFE, 4), 4), fire = E.sMod(flat(FIRE, 4), 4), minionMod = E.sMod(E.flatten(minion, 2), 2);
  assert.equal(E.solverDone(M, E.solverPosition(M, {rarity: 'rare', mods: [life, fire, minionMod]})), true);
  assert.equal(E.solverDone(plan.solution.M, E.solverPosition(plan.solution.M, {rarity: 'rare', mods: [life, fire, minionMod]})), false);
});

test('planItem takes the goal settings and reports them', () => {
  const E = createEngine(), ring = Object.entries(E.BASES).find(([, b]) => b.name === 'Ring'), id = n => ring[1].mods.find(m => m.name === n && !m.des).id;
  const prices = {...market(createEngine(), 'LIVE_LIKE')}, quick = {screenN: 8, finalN: 30, screenMs: 0, finalMs: 0, minTrials: 10};
  const ask = {baseId: ring[0], targets: [{id: id(LIFE), tier: 2, must: true}, {id: id(FIRE), tier: 2}, {id: id(COLD), tier: 2}], seed: 7, search: quick, prices, basePrice: 5, solver: {trials: 0}};
  const all = planItem(E, ask), two = planItem(E, {...ask, atLeast: 2, leftovers: true});
  assert.deepEqual({...two.goal, must: [...two.goal.must]}, {wanted: 3, atLeast: 2, must: ['+80–99 to maximum Life'], leftovers: true});
  assert.equal(two.goalNote, 'The tested strategy does not follow these settings: it aims for all 3 wanted modifiers and removes every other modifier.');
  assert.match(two.solver.goalNote, /^The finished item has at least 2 of the 3 wanted modifiers \(always among them: \+80–99 to maximum Life\); other modifiers may stay on it/);
  assert.ok(two.solver.expectedExalted < all.solver.expectedExalted / 2);
  assert.equal(two.budgetExalted, all.budgetExalted, 'the tested strategy is the same: it does not follow the settings');
  for (const bad of [0, 4, 1.5, '2']) assert.throws(() => planItem(E, {...ask, atLeast: bad}), /atLeast must be a whole number from 1 to the number of wanted modifiers/);
  assert.throws(() => planItem(E, {...ask, targets: [{id: id(LIFE), tier: 2, must: 'yes'}]}), /must must be a boolean/);
});

test('what the played-out number says about the expected cost: the margin, and why when it does not confirm it', () => {
  const E = createEngine(), sim = (over) => ({asked: 400, trials: 400, completed: 400, cut: 0, allFinished: true, mean: 100, standardError: 2, reasons: {targets_satisfied: 400}, ...over});
  const verdict = (expected, s) => { const c = E.solverCheck(expected, s); return [c.verdict, c.agrees]; };
  assert.deepEqual(verdict(103, sim({})), ['agrees', true]);                      // within two standard errors
  assert.equal(E.solverCheck(103, sim({})).margin, 4); assert.equal(E.solverCheck(103, sim({})).difference, -3);
  assert.deepEqual(verdict(108, sim({})), ['within-chance', true]);               // beyond the margin, within four standard errors plus 2 per cent
  assert.deepEqual(verdict(125, sim({})), ['differs', false]);
  assert.match(E.solverCheck(125, sim({})).note, /by more than chance explains/);
  // Cut short by time: fewer tries were run than asked for, or a try hit the clock.
  const byTime = E.solverCheck(100, sim({trials: 37, completed: 30, cut: 7, allFinished: false, reasons: {targets_satisfied: 30, deadline: 7}}));
  assert.deepEqual([byTime.verdict, byTime.agrees, byTime.cutByTime, byTime.cutBySteps], ['cut-short', false, 370, 0]);
  assert.equal(byTime.note, 'Only 30 of 400 tries finished within the limit of time. Their average leaves out the longest tries and is too low, so it can neither confirm nor contradict the expected cost.');
  const bySteps = E.solverCheck(100, sim({completed: 390, cut: 10, allFinished: false, reasons: {targets_satisfied: 390, action_cap: 10}}));
  assert.deepEqual([bySteps.verdict, bySteps.cutByTime, bySteps.cutBySteps], ['cut-short', 0, 10]); assert.match(bySteps.note, /within the limit of steps for one try/);
  // A try that ends without the wanted item for any other reason is a fault, and is called one.
  const broken = E.solverCheck(100, sim({completed: 399, allFinished: false, reasons: {targets_satisfied: 399, position_not_in_plan: 1}}));
  assert.deepEqual([broken.verdict, broken.agrees], ['unsound', false]); assert.match(broken.note, /1 of 400 tries ended without the wanted item \(position_not_in_plan\)/);
  assert.deepEqual(verdict(100, null), ['not-played', false]);
  // Through planItem: a playing-out with no time says "cut-short", not just "does not agree".
  const ring = Object.entries(E.BASES).find(([, b]) => b.name === 'Ring'), id = n => ring[1].mods.find(m => m.name === n && !m.des).id;
  const r = planItem(E, {baseId: ring[0], targets: [{id: id(LIFE), tier: 2}, {id: id(FIRE), tier: 2}], seed: 7, prices: {...market(createEngine(), 'LIVE_LIKE')}, basePrice: 5,
    search: {screenN: 8, finalN: 30, screenMs: 0, finalMs: 0, minTrials: 10}, solver: {trials: 100000, simMs: 30}});
  assert.equal(r.solver.simulated.agrees, false); assert.equal(r.solver.simulated.verdict, 'cut-short');
  assert.match(r.solver.simulated.note, /^Only \d+ of 100000 tries finished within the limit of time\./);
  assert.ok(r.solver.simulated.marginExalted > 0);
});

// ---------- a list that does not fit on one item ----------
// "Any three of these four suffixes." With "at least N" the wanted modifiers may be more than one item can hold.

const LIGHTNING = '+#% to Lightning Resistance', CHAOS = '+#% to Chaos Resistance';

test('any three of these four suffixes: the list does not fit on one item, the plan takes whichever three come, and costs less than any three named in advance', () => {
  const E = engineFor('LIVE_LIKE'), ring = baseNamed(E, 'Ring'), flat = flatOf(E, ring), four = [FIRE, COLD, LIGHTNING, CHAOS];
  const craft = (names, opts) => Object.assign(E.planContext(ring, [], [], names.map(n => flat(n, 3)), 82, 'normal', 'custom', {basePrice: 5, ...opts}), {league: 'challenge'});
  // All four at once cannot be: a ring holds three suffixes.
  const all = E.solvePlan(craft(four, {}));
  assert.deepEqual([all.ok, all.reason, all.detail], [false, 'impossible-goal', 'illegal_affix_state']);
  const C = craft(four, {atLeast: 3}), any = E.solvePlan(C);
  assert.equal(any.ok, true, any.detail); assert.equal(E.craftGoalError(C), null);
  assert.deepEqual({...any.goal, must: [...any.goal.must]}, {wanted: 4, atLeast: 3, must: [], leftovers: false});
  assert.equal(any.goalNote, 'The finished item has at least 3 of the 4 wanted modifiers and nothing else.');
  assert.equal(any.goalNotes[1], 'The tested strategies aim for every wanted modifier at once; this list does not fit on one item, so they have no plan for it.');
  // Cheaper than each of the four ways to name three in advance.
  const named = four.map(leftOut => E.solvePlan(craft(four.filter(n => n !== leftOut), {})).expected);
  for (const cost of named) assert.ok(any.expected < cost * 0.8, `${any.expected.toFixed(1)} ex for any three, ${cost.toFixed(1)} ex for three named ones`);
  // Played out: every finished ring has exactly three suffixes, all from the list, and nothing else.
  const policy = E.solverPolicy(C, any.solution), rng = E.mulberry(11), seen = new Set(); let finished = 0;
  for (let i = 0; i < 400; i++) {
    const trial = E.simTrial(C, policy, rng, {maxActions: 20000});
    assert.equal(trial.status, 'completed', trial.reason); finished++;
    const names = [...trial.terminalState.mods].map(m => ring.mods.find(x => x.id === m.id).name).sort();
    assert.equal(names.length, 3); assert.ok(names.every(n => four.includes(n)), names.join(', ')); seen.add(names.join(' + '));
  }
  assert.equal(finished, 400); assert.ok(seen.size >= 2, `the finished rings differ in which three they have: ${[...seen].join(' | ')}`);
  const sim = E.solverSimulate(C, any.solution, 3000, 5, GUARD);
  assert.ok(agrees(any.expected, sim), `solver ${any.expected.toFixed(1)}, played out ${sim.mean.toFixed(1)} ± ${sim.standardError.toFixed(1)}`);
  // Fewer are cheaper still; with a must among them the must is on every finished item.
  const two = E.solvePlan(craft(four, {atLeast: 2}));
  assert.ok(two.expected < any.expected / 3, `${two.expected.toFixed(1)} ex for any two`);
  const pinned = Object.assign(E.planContext(ring, [], [], [Object.assign(flat(FIRE, 3), {must: true})].concat([COLD, LIGHTNING, CHAOS].map(n => flat(n, 3))), 82, 'normal', 'custom', {basePrice: 5, atLeast: 3}), {league: 'challenge'});
  const withMust = E.solvePlan(pinned), mustPolicy = E.solverPolicy(pinned, withMust.solution);
  assert.ok(withMust.expected > any.expected && withMust.expected <= Math.min(...named.slice(1)) * (1 + 1e-9), `${withMust.expected.toFixed(1)} ex with Fire Resistance as a must`);
  for (let i = 0; i < 100; i++) { const trial = E.simTrial(pinned, mustPolicy, rng, {maxActions: 20000}); assert.ok([...trial.terminalState.mods].some(m => ring.mods.find(x => x.id === m.id).name === FIRE)); }
});

test('what a list that does not fit may and may not ask for', () => {
  const E = engineFor('LIVE_LIKE'), ring = baseNamed(E, 'Ring'), flat = flatOf(E, ring), four = [FIRE, COLD, LIGHTNING, CHAOS];
  const error = (targets, opts, keepers = [], rarity = 'normal') => E.craftGoalError(Object.assign(E.planContext(ring, keepers, [], targets, 82, rarity, keepers.length ? 'finish' : 'custom', opts), {league: 'challenge'}));
  const suffixes = four.map(n => flat(n, 3)), fifth = flat('+# to Strength', 3);
  assert.equal(error(suffixes, {atLeast: 3}), null);
  assert.equal(error(suffixes, {}), 'illegal_affix_state', 'without "at least" the whole list is the goal');
  assert.equal(error(suffixes, {atLeast: 4}), 'illegal_affix_state', '"at least all of them" is the same');
  assert.equal(error(suffixes.concat([fifth]), {atLeast: 4}), 'at_least_more_than_fit_on_one_item', 'four suffixes of five do not fit either');
  assert.equal(error(suffixes.concat([fifth]), {atLeast: 3}), null);
  assert.equal(error(suffixes.concat([flat(LIFE, 2), flat(MANA, 2)]), {atLeast: 5}), null, 'three suffixes and two prefixes');
  assert.equal(error(suffixes.concat([flat(LIFE, 2), flat(MANA, 2)]), {atLeast: 6}), 'illegal_affix_state');
  // Every must has to fit together.
  assert.equal(error(suffixes.map(m => Object.assign({}, m, {must: true})).concat([fifth]), {atLeast: 4}), 'musts_do_not_fit_on_one_item');
  assert.equal(error(suffixes.slice(0, 3).map(m => Object.assign({}, m, {must: true})).concat([suffixes[3], fifth]), {atLeast: 3}), null, 'three musts and two that will never be needed');
  // Kept modifiers are musts: three kept suffixes leave no room for a fourth, but the goal is met as it stands.
  assert.equal(error([suffixes[3]], {atLeast: 3}, suffixes.slice(0, 3), 'rare'), null);
  assert.equal(error([suffixes[3], fifth], {atLeast: 4}, suffixes.slice(0, 3), 'rare'), 'at_least_more_than_fit_on_one_item');
  // Two wanted modifiers of one group stand in each other's way: the search does not follow that, and says so.
  const lowLife = flat(LIFE, 5), highLife = Object.assign(flat(LIFE, 1), {id: flat(LIFE, 1).id});
  assert.equal(error(suffixes.concat([lowLife, highLife]), {atLeast: 3}), 'wanted_modifiers_share_a_group');
  // A desecrated modifier that is wanted without a chance for its reveal is not one of the N, but its slot is kept:
  // three suffixes and that slot do not fit. With a chance it is a wanted modifier (and a must): two suffixes and it.
  const desSuffix = E.flatten(ring.mods.find(m => m.des && m.type === 'suffix'), 0);
  assert.equal(error(suffixes.concat([desSuffix]), {atLeast: 3}), 'at_least_more_than_fit_on_one_item');
  assert.equal(error(suffixes.concat([desSuffix]), {atLeast: 2}), null);
  assert.equal(error(suffixes.concat([desSuffix]), {atLeast: 3, desChance: 0.5}), null);
  assert.equal(error(suffixes.concat([desSuffix]), {atLeast: 4, desChance: 0.5}), 'at_least_more_than_fit_on_one_item');
  // A modifier that cannot roll on the item is refused as before.
  const tooHigh = ring.mods.find(m => !m.des && m.tiers[0].ilvl > 20 && m.type === 'prefix');
  assert.equal(E.craftGoalError(Object.assign(E.planContext(ring, [], [], suffixes.concat([E.flatten(tooHigh, 0)]), 20, 'normal', 'custom', {atLeast: 3}), {league: 'challenge'})), 'target_cannot_roll');
  // The sentence about the tested strategies says "does not fit" only when that is what is the matter.
  const note = (targets, opts) => E.craftGoalNote(Object.assign(E.planContext(ring, [], [], targets, 82, 'normal', 'custom', opts), {league: 'challenge'}), 'staged');
  assert.match(note(suffixes, {atLeast: 3}), /this list does not fit on one item, so they have no plan for it/);
  assert.doesNotMatch(note(suffixes.slice(0, 3), {atLeast: 2}), /does not fit/); assert.match(note(suffixes.slice(0, 3), {atLeast: 2}), /does not follow this setting/);
  assert.doesNotMatch(note(suffixes.concat([fifth]), {atLeast: 4}), /so they have no plan for it/, 'a list of which not even N fit is refused outright');
  // The check a page or planItem makes on a half-finished item lets such a list through when "at least" is set.
  const kept = [flat(LIFE, 2)], more = suffixes;
  assert.match(E.finishInputError(kept, [], more, 'rare', 82, {}), /Keepers \+ target suffixes exceed 3/);
  assert.equal(E.finishInputError(kept, [], more, 'rare', 82, {atLeast: 4}), null);
  assert.match(E.finishInputError(kept, [], more, 'rare', 82, {atLeast: 5}), /Keepers \+ target suffixes exceed 3/, '"at least all five" is not a list to choose from');
  // planItem: the tested strategies have no plan for it, the solver has, and the answer says which is which.
  const id = n => ring.mods.find(m => m.name === n && !m.des).id, ringId = Object.keys(E.BASES).find(k => E.BASES[k] === ring);
  const ask = {baseId: ringId, targets: four.map(n => ({id: id(n), tier: 3})), basePrice: 5, seed: 7, prices: {...market(createEngine(), 'LIVE_LIKE')},
    search: {screenN: 8, finalN: 30, screenMs: 0, finalMs: 0, minTrials: 10}, solver: {trials: 200, simMs: 0, maxMs: 0}};
  const r = planItem(E, {...ask, atLeast: 3});
  assert.deepEqual([r.ok, r.reason], [false, 'no-reliable-strategy']); assert.equal(r.solver.ok, true); assert.equal(r.solver.simulated.agrees, true, r.solver.simulated.note);
  assert.match(r.goalNote, /this list does not fit on one item, so they have no plan for it/);
  const none = planItem(E, ask);
  assert.deepEqual([none.solver.ok, none.solver.reason, none.solver.detail], [false, 'impossible-goal', 'illegal_affix_state']);
});
