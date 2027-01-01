'use strict';
// More steps in the solver's search (see tests/solver.test.cjs for the other two files).
// 9. Omen of Greater Exaltation.  10. Starting from a bought item.  11. Desecration.
const test = require('node:test');
const assert = require('node:assert/strict');
const {leastFound, onlySteps, foreseen, createEngine, planItem, prng, pick, awkwardCraft, contextOf, market, MARKETS, SHIFT, engineFor, baseNamed, LIFE, FIRE, COLD, MANA, GREATER, ringCraft, GUARD, onlyCounted, agrees, agreesWithPlan, randomCraft, MACE, modifiersOn, AGAIN, boughtRing, BONE, NECRO, LIGHT, ECHOES, desRing, madeUpBase, onFullItems, stepAgainstRules} = require('./support/solver-kit.cjs');
const {setPrices} = require('./support/fixed-prices.cjs');
const near = (a, b, why, within = 1e-9) => assert.ok(Math.abs(a - b) < within * Math.max(1, Math.abs(b)), `${why || ''}: ${a} against ${b}`);

// ---------- 9. Omen of Greater Exaltation in the search ----------

test('Omen of Greater Exaltation in the search: its step is the plain Exalted Orb step with one more modifier owed, and the item in between has one forced step', () => {
  const E = engineFor('LIVE_LIKE'), C = ringCraft(E, {basePrice: 5, leftovers: true}), G = E.solverGraph(C), M = G.M, merge = E.context.solverMerge;
  // The step as the graph holds it (made from the plain orb's step) against the step worked out on its own.
  const same = (act, raw, what) => {
    const held = new Map(), direct = new Map();
    for (let k = 0; k < act.to.length; k++) held.set(E.solverKey(G.states[act.to[k]]), act.p[k]);
    for (const [p, u] of merge(raw)) direct.set(E.solverKey(u), p);
    assert.equal(held.size, direct.size, what);
    for (const [key, p] of direct) assert.ok(Math.abs((held.has(key) ? held.get(key) : -1) - p) < 1e-12, `${what}: ${key}`);
  };
  let twice = 0, between = 0, items = 0;
  G.states.forEach((s, i) => {
    if (s === 'dead') { items++; return; }
    const what = E.solverDescribe(M, s);
    if (s.pend > 0) {
      between++; assert.equal(G.through[i], 1, what);
      assert.equal(G.acts[i].length, 1, `${what}: one forced step`); assert.equal(G.menu[G.acts[i][0].m].kind, 'roll');
      same(G.acts[i][0], E.solverOutcomes(M, s, G.menu[G.acts[i][0].m]), what);
      for (const a of G.menu) if (a.kind !== 'roll') assert.equal(E.solverOutcomes(M, s, a), null, `${what}: nothing else, not even starting over`);
      return;
    }
    items++; assert.equal(G.through[i], 0, what);
    if (G.done[i]) return;
    G.menu.forEach((a, m) => {
      if (!a.two) return;
      const act = G.acts[i].find(x => x.m === m), raw = E.solverOutcomes(M, s, a);
      assert.equal(!!act, !!raw, `${what}: ${E.solverStepText(a)}`);
      if (!act) return;
      twice++; same(act, raw, what);
      for (let k = 0; k < act.to.length; k++) { const u = G.states[act.to[k]]; assert.equal(u.pend, 1); assert.equal(u.os, a.side); assert.equal(u.ol, a.minLvl); assert.equal(modifiersOn(u), modifiersOn(s) + 1); }
    });
  });
  assert.ok(twice > 500 && between > 500, `${twice} steps with the omen, ${between} items in between`);
  assert.equal(G.positions, items, 'the positions counted are the items between steps');
  // With two open slots in all but one on each side: allowed without a side omen, refused with either.
  const ring = baseNamed(E, 'Ring'), flat = (name, tier) => E.flatten(ring.mods.find(m => m.name === name && !m.des), tier);
  const st = {rarity: 'rare', mods: [E.sMod(ring.mods.find(m => m.name === MANA && !m.des), 0), E.sMod(ring.mods.find(m => m.name === COLD && !m.des), 0),
    ...[LIFE, FIRE].map(n => { const m = ring.mods.find(x => x.name === n && !x.des); return E.sMod(m, 2); })]};
  const s = E.solverPosition(M, st), two = side => G.menu.find(a => a.two && a.orb === 'exalt' && a.side === side);
  void flat;
  assert.equal(modifiersOn(s), 4);
  assert.ok(E.solverOutcomes(M, s, two('any'))); assert.equal(E.solverOutcomes(M, s, two('prefix')), null); assert.equal(E.solverOutcomes(M, s, two('suffix')), null);
  for (const side of ['any', 'prefix', 'suffix']) assert.equal(!!E.solverOutcomes(M, s, two(side)), !E.craftRefusal(C, st, two(side)), `the rules say the same (${side})`);
});

test('the solver uses Omen of Greater Exaltation where it pays, and the plan played out costs what it says', () => {
  const {setPrices} = require('./support/fixed-prices.cjs');
  // A ring: Mana (prefix) and two resistances (suffixes), other modifiers may stay, a 5 ex base.
  const craft = E => { const ring = baseNamed(E, 'Ring'), t = (name, tier) => E.flatten(ring.mods.find(m => m.name === name && !m.des), tier);
    return Object.assign(E.planContext(ring, [], [], [t(MANA, 7), t(FIRE, 3), t(COLD, 3)], 82, 'normal', 'custom', {basePrice: 5, leftovers: true}), {league: 'challenge'}); };
  const at = price => { const E = createEngine(); setPrices(E, {...MARKETS.LIVE_LIKE, [GREATER]: price}); const C = craft(E); return {E, C, plan: E.solvePlan(C)}; };
  const none = (() => { const E = createEngine(); setPrices(E, MARKETS.LIVE_LIKE); delete E.PRICES.byName[GREATER]; delete E.PRICES.meta[GREATER]; const C = craft(E); return {E, C, plan: E.solvePlan(C)}; })();
  const cheap = at(0.1), usual = at(2), dear = at(400);
  for (const x of [cheap, usual, dear, none]) assert.equal(x.plan.ok, true);
  assert.ok(cheap.plan.tools.includes(GREATER) && usual.plan.tools.includes(GREATER), 'used at 0.1 ex and at 2 ex');
  assert.ok(!dear.plan.tools.includes(GREATER) && !none.plan.tools.includes(GREATER), 'not at 400 ex, and not without a price');
  assert.ok(none.plan.leftOut.includes(GREATER), 'without a price it is named as left out');
  assert.ok(cheap.plan.expected < usual.plan.expected && usual.plan.expected < dear.plan.expected, `${cheap.plan.expected.toFixed(2)} < ${usual.plan.expected.toFixed(2)} < ${dear.plan.expected.toFixed(2)}`);
  assert.ok(Math.abs(dear.plan.expected - none.plan.expected) <= 1e-9 * none.plan.expected, 'a tool that is too dear changes nothing');
  assert.ok(usual.plan.caveats.some(c => /Omen of Greater Exaltation: the plan uses it only when two slots are open/.test(c)), 'the plan says what it assumes about the omen');
  assert.ok(!dear.plan.caveats.some(c => /Greater Exaltation/.test(c)));
  // Played out: the cost agrees, the omen is used, and one orb pays for both modifiers.
  const {E, C, plan} = cheap, sim = E.solverSimulate(C, plan.solution, 4000, 21, GUARD);
  assert.equal(sim.allFinished, true, JSON.stringify(sim.reasons)); assert.ok(agrees(plan.expected, sim), `solver ${plan.expected.toFixed(2)}, played out ${sim.mean.toFixed(2)} ± ${sim.standardError.toFixed(2)}`);
  assert.ok(sim.counts['omen:greater_exalt'] > 0.2, `${sim.counts['omen:greater_exalt']} omens a craft`);
  // Step by step on 300 crafts: every step is one the rules allow; with the omen the item gains exactly two modifiers
  // from one orb; every result the rules give is one the plan lists, with the same chance where the plan counts no
  // modifier without naming it and a chance close to it otherwise (the plan then uses an average of the pool).
  const S = plan.solution, M = S.M, policy = E.solverPolicy(C, S), R = prng(808 + SHIFT); let pairs = 0, exact = 0, worst = 0;
  for (let n = 0; n < 300; n++) {
    let st = E.craftStart(C);
    for (let step = 0; step < 400; step++) {
      const a = E.nextCraftAction(C, policy, st, {}); if (a.kind === 'terminal') { assert.equal(a.status, 'completed'); break; }
      assert.equal(E.craftRefusal(C, st, a), null, `${a.kind} refused`);
      const s = E.solverPosition(M, st), i = S.index.get(E.solverKey(s));
      if (a.two || a.kind === 'roll') {
        const listed = new Map(), real = new Map();
        for (let k = 0; k < S.choice[i].to.length; k++) listed.set(E.solverKey(S.states[S.choice[i].to[k]]), S.choice[i].p[k]);
        for (const o of E.craftOutcomes(C, st, a)) { const key = E.solverKey(E.solverPosition(M, E.craftResultState(st, o))); real.set(key, (real.get(key) || 0) + o.p); }
        for (const key of real.keys()) assert.ok(listed.has(key), 'the rules give a result the plan does not list');
        for (const [key, p] of listed) worst = Math.max(worst, Math.abs(p - (real.get(key) || 0)));
        if (onlyCounted(s) === 0) { exact++; for (const [key, p] of listed) assert.ok(Math.abs(p - (real.get(key) || 0)) < 1e-9, `chance ${p} against ${real.get(key) || 0}`); }
      }
      const before = st.mods.length; st = E.craftResultState(st, E.craftDraw(C, st, a, R));
      if (a.two) {
        assert.equal(st.pending, 1); const next = E.nextCraftAction(C, policy, st, {});
        assert.equal(next.kind, 'roll', 'the second modifier follows at once'); assert.deepEqual(Object.keys(next.ledger), []);
        st = E.craftResultState(st, E.craftDraw(C, st, next, R)); assert.equal(st.mods.length, before + 2); assert.equal('pending' in st, false); pairs++;
      }
    }
  }
  assert.ok(pairs > 50, `${pairs} orbs with the omen, ${exact} steps compared exactly`);
  assert.ok(worst < 0.05, `the largest difference between a listed chance and the rules' is ${worst.toFixed(4)}`);
});

test('a step that adds two or four modifiers lists the items it ends on, never the item in between', () => {
  const {setPrices} = require('./support/fixed-prices.cjs');
  const E = createEngine(); setPrices(E, {...MARKETS.LIVE_LIKE, [GREATER]: 0.1});
  const ring = baseNamed(E, 'Ring'), t = (name, tier) => E.flatten(ring.mods.find(m => m.name === name && !m.des), tier);
  const C = Object.assign(E.planContext(ring, [], [], [t(MANA, 7), t(FIRE, 3), t(COLD, 3)], 82, 'normal', 'custom', {basePrice: 5, leftovers: true}), {league: 'challenge'});
  const plan = E.solvePlan(C, {minChance: 1e-4, max: 400}), S = plan.solution, withOmen = plan.steps.filter(s => !s.done && s.tools.includes(GREATER));
  assert.ok(withOmen.length >= 1, `${withOmen.length} listed items take the omen`);
  for (const s of plan.steps) {
    assert.ok(!(s.position.pending > 0), `${s.item}: an item in the list owes nothing`);
    if (s.done) continue;
    assert.notEqual(s.kind, 'roll');
    assert.ok(Math.abs(s.results.reduce((n, r) => n + r.chance, 0) - 1) < 1e-9, `${s.item}: chances add up to 1`);
    for (const r of s.results) assert.ok(S.states[r.to] === 'dead' || S.states[r.to].pend === 0, `${s.item}: every result is an item between steps`);
    const after = s.results.reduce((n, r) => n + r.chance * (r.done ? 0 : S.V[r.to]), 0);
    assert.ok(Math.abs(s.price + after - s.toGo) < 1e-6 * Math.max(1, s.toGo), `${s.item}: ${s.price} + ${after} = ${s.toGo}`);
  }
  for (const s of withOmen) {
    assert.match(s.step, /^(Greater |Perfect )?Exalted Orb with (Omen of (Sinistral|Dextral) Exaltation and )?Omen of Greater Exaltation$/);
    for (const r of s.results) {
      assert.equal(modifiersOn(S.states[r.to]), modifiersOn(S.states[s.id]) + 2, `${s.item}: two more modifiers after "${r.what}"`);
      assert.match(r.what, /^(hits |another |2 other |a modifier that blocks |2 modifiers that block )/);
      assert.doesNotMatch(r.what, /, then /);
    }
    assert.ok(s.results.some(r => /; /.test(r.what) || /^2 /.test(r.what)), 'a result names both modifiers');
  }
  const html = E.solverPlanHTML(plan);
  assert.match(html, /Omen of Greater Exaltation/); assert.doesNotMatch(html, /still owes|to come/);
  // An Orb of Alchemy on the fresh base, folded the same way: four modifiers, a Rare item, nothing owed.
  const alch = S.acts[S.start].find(x => S.menu[x.m].kind === 'alch'), ends = E.context.solverResults(S, S.start, alch);
  assert.ok(ends.length > 20); assert.ok(Math.abs(ends.reduce((n, [p]) => n + p, 0) - 1) < 1e-9);
  for (const [, j, what] of ends) { const u = S.states[j]; assert.equal(u.pend, 0); assert.equal(u.r, 'rare'); assert.equal(modifiersOn(u), 4, what); }
  assert.ok(ends.some(([, , what]) => /^hits .*; .*other/.test(what)), 'a result reads like "hits …; 2 other prefixes; another suffix"');
});

test('on 40 random crafts or more a price for Omen of Greater Exaltation never makes the plan dearer; where the plan uses it, the plan played out agrees', t => {
  const {setPrices} = require('./support/fixed-prices.cjs');
  const E = createEngine(), R = prng(6161 + SHIFT); let used = 0, cheaper = 0, both = 0;
  const priced = () => setPrices(E, {...MARKETS.LIVE_LIKE, [GREATER]: 0.5});
  const unpriced = () => { setPrices(E, MARKETS.LIVE_LIKE); delete E.PRICES.byName[GREATER]; delete E.PRICES.meta[GREATER]; };
  for (let n = 0; n < 40 || (n < 400 && !(both >= 25 && used >= 8 && cheaper >= 8)); n++) {      // (until the omen has been used often enough)
    priced();
    const craft = randomCraft(E, R), options = {basePrice: R() < 0.6 ? pick(R, [1, 5, 40]) : null, leftovers: R() < 0.6}, league = pick(R, ['challenge', 'standard']);
    const context = () => Object.assign(E.planContext(craft.base, [], [], craft.targets, craft.ilvl, 'normal', 'custom', options), {league});
    const what = `${craft.base.name}, item level ${craft.ilvl}, ${craft.targets.map(x => x.tierLabel + ' ' + x.name).join(' + ')}, ${JSON.stringify(options)}`;
    const C = context(), withOmen = E.solvePlan(C, {maxStates: 6000, simple: false});
    if (!withOmen.ok) { assert.equal(withOmen.reason, 'search-limited', `${what}: ${withOmen.reason}`); continue; }
    const usesIt = withOmen.tools.includes(GREATER), sim = usesIt ? E.solverSimulate(C, withOmen.solution, withOmen.expected > 3000 ? 250 : 700, 300 + n, {maxActions: 400000, ...GUARD}) : null;
    if (usesIt) {
      used++; assert.equal(sim.allFinished, true, `${what}: ${JSON.stringify(sim.reasons)}`);
      assert.ok(agreesWithPlan(E, withOmen, sim).ok, `${what}: solver ${withOmen.expected.toFixed(1)}, played out ${sim.mean.toFixed(1)} ± ${sim.standardError.toFixed(1)}`);
    }
    unpriced();
    const without = E.solvePlan(context(), {maxStates: 6000, simple: false});
    assert.equal(without.ok, true, what); both++;
    assert.ok(!without.tools.includes(GREATER) && without.leftOut.includes(GREATER), what);
    assert.ok(withOmen.expected <= without.expected * (1 + 1e-9), `${what}: ${withOmen.expected} with the omen, ${without.expected} without`);
    // A cheaper plan is cheaper because of the omen, and a plan that does not use it costs what the plan without it
    // costs. (A plan can use the omen on an item it hardly ever comes to; the saving is then too small to see.)
    const saves = withOmen.expected < without.expected * (1 - 1e-9);
    if (saves) assert.ok(usesIt, `${what}: cheaper by ${without.expected - withOmen.expected} ex without using the omen`);
    if (!usesIt) assert.ok(Math.abs(withOmen.expected - without.expected) <= 1e-9 * without.expected, `${what}: ${withOmen.expected} without using the omen, ${without.expected} without a price for it`);
    if (saves) cheaper++;
  }
  t.diagnostic(`${both} crafts solved both ways; the omen is used in ${used}, and the plan is cheaper for it in ${cheaper}`);
  assert.ok(both >= 25 && used >= 8 && cheaper >= 8, `${both} crafts solved both ways, the omen used in ${used}, cheaper in ${cheaper}`);
});

test('a method given as a rule: filling two open slots with one orb is within the search, pays at a low omen price, and the plan costs no more than it', () => {
  const {setPrices} = require('./support/fixed-prices.cjs');
  // What players commonly do once the item is Rare with its hard modifier and an essence modifier on it: fill the
  // open slots of one side with Exalted Orbs and that side's omen, two at once with Omen of Greater Exaltation.
  // Here as a rule for every item of one craft. A ring that wants Mana (a prefix) and Fire and Cold Resistance
  // (suffixes), other modifiers may stay, a fresh ring costs 5 ex:
  //   a fresh ring: Orb of Transmutation. A Magic ring with the Mana roll: the Fire essence; any other: start over.
  //   A Rare ring with both: an Exalted Orb with Omen of Dextral Exaltation while a suffix slot is open, and with
  //   Omen of Greater Exaltation as well while two are; suffixes full and no Cold Resistance: start over.
  const solve = omen => {
    const E = createEngine(); setPrices(E, {...MARKETS.LIVE_LIKE, [GREATER]: omen});
    const ring = baseNamed(E, 'Ring'), targets = [[MANA, 7], [FIRE, 3], [COLD, 3]].map(([name, tier]) => E.flatten(ring.mods.find(m => m.name === name && !m.des), tier));
    const C = Object.assign(E.planContext(ring, [], [], targets, 82, 'normal', 'custom', {basePrice: 5, leftovers: true}), {league: 'challenge'});
    return {E, C, plan: E.solvePlan(C), names: targets.map(x => x.name)};
  };
  const method = (names, twoAtOnce) => (item, steps) => {
    const [mana, fire] = names, take = wanted => steps.find(x => wanted(x.step)), startOver = () => take(a => a.kind === 'restart');
    if (item.dead) return startOver();
    if (item.rarity === 'normal') return take(a => a.kind === 'transmute' && a.orb === 'transmute');
    if (item.rarity === 'magic') return item.on.includes(mana) && !item.on.includes(fire) ? take(a => a.kind === 'essence_upgrade' && /Insulation/.test(a.essence)) || startOver() : startOver();
    if (!item.on.includes(mana) || !item.on.includes(fire)) return startOver();
    const suffixes = item.on.filter(name => name !== mana).length + item.blockers.filter(b => b.side === 'suffix').reduce((n, b) => n + b.count, 0) + Object.values(item.others.suffix).reduce((n, x) => n + x, 0);
    if (twoAtOnce && suffixes <= 1) return take(a => a.kind === 'exalt' && a.orb === 'exalt' && a.side === 'suffix' && a.two);
    if (suffixes <= 2) return take(a => a.kind === 'exalt' && a.orb === 'exalt' && a.side === 'suffix' && !a.two);
    return startOver();
  };
  const seen = {};
  for (const omen of [2, 50]) {
    const {E, plan, names} = solve(omen), both = E.solverFollow(plan.solution, method(names, true)), single = E.solverFollow(plan.solution, method(names, false));
    assert.equal(both.ok, true, `the method can be written with the steps the search knows: ${both.reason} ${both.item}`); assert.equal(single.ok, true);
    assert.ok(both.tools.includes(GREATER) && both.tools.includes('Omen of Dextral Exaltation') && !single.tools.includes(GREATER));
    // The plan costs no more than the method, either way.
    assert.ok(plan.expected <= both.expected * (1 + 1e-9) && plan.expected <= single.expected * (1 + 1e-9), `plan ${plan.expected.toFixed(1)}, method ${both.expected.toFixed(1)} and ${single.expected.toFixed(1)}`);
    seen[omen] = {plan: plan.expected, both: both.expected, single: single.expected};
    // The plan itself, given as a rule, costs what the solver says; a rule with no answer, or one that never finishes, is told so.
    const S = plan.solution, own = E.solverFollow(S, (item, steps, id) => steps.find(x => x.act === S.choice[id]));
    assert.equal(own.ok, true); assert.ok(Math.abs(own.expected - plan.expected) <= 1e-9 * plan.expected, `${own.expected} against ${plan.expected}`);
    assert.deepEqual([...own.tools].sort(), [...plan.tools].sort());
    assert.equal(E.solverFollow(S, () => null).reason, 'no-step');
    const circle = E.solverFollow(S, (item, steps) => steps.find(x => item.rarity === 'normal' ? x.step.kind === 'transmute' : x.step.kind === 'restart'));
    assert.equal(circle.ok, false); assert.equal(circle.reason, 'not-certain');
  }
  // The claim itself: at 2 ex for the omen two at once is the cheaper way to follow the method, at 50 ex it is not.
  assert.ok(seen[2].both < seen[2].single, `at 2 ex: ${seen[2].both.toFixed(1)} two at once, ${seen[2].single.toFixed(1)} one at a time`);
  assert.ok(seen[50].both > seen[50].single, `at 50 ex: ${seen[50].both.toFixed(1)} two at once, ${seen[50].single.toFixed(1)} one at a time`);
  assert.ok(Math.abs(seen[2].single - seen[50].single) < 1e-9 * seen[2].single, 'the omen\'s price does not touch the method without it');
  // (The plan is some fifteen times cheaper than this method: it takes either resistance from an essence and does
  // not wait for a rolled Mana. The method is a claim about one step, and that step is in the plan too.)
  assert.ok(seen[2].plan < seen[2].both / 5);
});

// ---------- 10. starting from a bought item ----------

test('a bought Magic ring with the hard modifier: with a price for another one the plan gives a bad item up for it, and costs a fraction of repairing', () => {
  const E = engineFor('LIVE_LIKE');
  const repair = E.solvePlan(boughtRing(E, {})), forty = E.solvePlan(boughtRing(E, {startPrice: 40}));
  assert.equal(repair.ok, true); assert.equal(forty.ok, true);
  assert.ok(!repair.tools.includes(AGAIN) && repair.startOver.boughtAgain === 0 && repair.startOver.note === 'The plan never starts over.');
  assert.ok(forty.tools.includes(AGAIN) && forty.startOver.boughtAgain > 0 && forty.startOver.positions === 0);
  assert.equal(forty.priceSources[AGAIN], 'typed'); assert.equal(forty.reliable, true);
  assert.ok(forty.expected < repair.expected / 10, `${forty.expected.toFixed(1)} ex with another ring at 40 ex, ${repair.expected.toFixed(1)} ex repairing the one ring`);
  assert.match(forty.startOver.note, /another one like the starting item \(40 ex\).*for sale at that price whenever one is needed; the first one is not part of the cost/);
  assert.equal(forty.startOver.startPrice, 40);
  // The step is listed like any other, and leads back to the starting item.
  const again = forty.steps.find(s => s.kind === 'rebuy');
  assert.ok(again, 'an item on which the plan buys again is in the list');
  assert.equal(again.step, 'start over on another item like the starting one'); assert.equal(again.price, 40); assert.deepEqual([...again.tools], [AGAIN]);
  assert.equal(again.results.length, 1); assert.equal(again.results[0].to, forty.solution.start); assert.equal(again.results[0].what, 'the starting item again');
  assert.match(E.solverPlanHTML(forty), /<b>Starting over:<\/b> The plan gives the item up for another one like the starting item/);
  assert.match(E.solverPlanHTML(forty), /<br><b>start over on another item like the starting one<\/b> \(/); assert.doesNotMatch(E.solverPlanHTML(forty), /use <b>start over/);
  // Played out: the cost agrees and items are bought.
  const C = boughtRing(E, {startPrice: 40}), sim = E.solverSimulate(C, forty.solution, 4000, 17, GUARD);
  assert.equal(sim.allFinished, true, JSON.stringify(sim.reasons)); assert.ok(agrees(forty.expected, sim), `solver ${forty.expected.toFixed(1)}, played out ${sim.mean.toFixed(1)} ± ${sim.standardError.toFixed(1)}`);
  assert.ok(sim.counts['base:start'] > 1, `${sim.counts['base:start']} rings bought per craft`);
  // The dearer the ring, the dearer the craft, and never dearer than repairing.
  const costs = [1, 10, 40, 150, 600, 100000].map(price => E.solvePlan(boughtRing(E, {startPrice: price})).expected);
  for (let i = 1; i < costs.length; i++) assert.ok(costs[i - 1] < costs[i] * (1 + 1e-12), `${costs[i - 1]} then ${costs[i]}`);
  assert.ok(costs[0] < 25 && costs[costs.length - 1] <= repair.expected * (1 + 1e-9), costs.map(c => c.toFixed(1)).join(', '));
  assert.ok(Math.abs(costs[costs.length - 1] - repair.expected) < 1e-6 * repair.expected, 'at 100,000 ex the plan repairs');
});

test('two ways to start over: the plan takes the cheaper one for each item, a fresh base or another bought item', () => {
  const E = engineFor('LIVE_LIKE');
  const both = price => E.solvePlan(boughtRing(E, {startPrice: price, basePrice: 5}));
  const cheap = both(1), dear = both(600), onlyFresh = E.solvePlan(boughtRing(E, {basePrice: 5})), onlyBought = E.solvePlan(boughtRing(E, {startPrice: 600}));
  assert.ok(cheap.tools.includes(AGAIN) && !cheap.tools.includes('a fresh base'), 'at 1 ex: always another bought ring');
  assert.ok(!dear.tools.includes(AGAIN) && dear.tools.includes('a fresh base'), 'at 600 ex: a fresh base, and the Life is rolled again');
  assert.ok(dear.expected <= onlyFresh.expected * (1 + 1e-9) && dear.expected <= onlyBought.expected * (1 + 1e-9), 'never dearer than with one way alone');
  assert.ok(Math.abs(dear.expected - onlyFresh.expected) < 1e-9 * dear.expected);
  assert.ok(cheap.startOver.boughtAgain > 0 && cheap.startOver.positions === 0 && dear.startOver.positions > 0 && dear.startOver.boughtAgain === 0);
  // Which price the plan hangs on.
  const mid = both(40), list = E.solverSensitivity(mid.solution);
  assert.ok(list.some(x => x.tool === AGAIN && x.factor > 1), 'a dearer ring changes the plan, and the list says so');
});

test('a base with a fractured modifier, bought again when the craft goes wrong; and what the planner says without a starting item', () => {
  const E = engineFor('LIVE_LIKE');
  // A Rare ring whose only modifier is a fractured Life: the locked modifier comes with every copy.
  const C = boughtRing(E, {startPrice: 60, leftovers: true}, {fractured: true, rare: true}), plan = E.solvePlan(C);
  assert.equal(plan.ok, true); assert.ok(plan.tools.includes(AGAIN));
  const S = plan.solution, start = S.states[S.start];
  assert.equal(start.r, 'rare'); assert.equal(start.f.reduce((n, x) => n + x, 0), 1, 'the starting item has the locked modifier');
  assert.ok(!plan.tools.includes('Fracturing Orb'), 'an item with a fractured modifier takes no Fracturing Orb');
  const sim = E.solverSimulate(C, S, 1500, 23, GUARD);
  assert.equal(sim.allFinished, true, JSON.stringify(sim.reasons)); assert.ok(agrees(plan.expected, sim), `solver ${plan.expected.toFixed(1)}, played out ${sim.mean.toFixed(1)} ± ${sim.standardError.toFixed(1)}`);
  // The step is never offered on the starting item itself, and never when that item cannot be finished.
  const rebuy = S.menu.find(a => a.kind === 'rebuy');
  assert.equal(E.solverOutcomes(S.M, start, rebuy), null);
  const hopeless = boughtRing(E, {startPrice: 60}, {fractured: true, rare: true}); hopeless.start.mods.push(E.sMod(Object.assign(E.flatten(baseNamed(E, 'Ring').mods.find(m => m.name === MANA && !m.des), 0), {fractured: true}), 0));
  const none = E.solvePlan(hopeless);
  assert.equal(none.ok, false, 'another copy of an item with an unwanted locked modifier is no help');
  // planItem: the price needs a starting item, is checked like the base price, and is reported.
  const ring = Object.entries(E.BASES).find(([, b]) => b.name === 'Ring'), id = n => ring[1].mods.find(m => m.name === n && !m.des).id;
  const quick = {screenN: 12, finalN: 60, screenMs: 0, finalMs: 0, minTrials: 10}, everything = {...market(createEngine(), 'LIVE_LIKE')};
  const ask = {baseId: ring[0], targets: [{id: id(FIRE), tier: 3}, {id: id(COLD), tier: 3}], start: {rarity: 'magic', keep: [{id: id(LIFE), tier: 1}]}, seed: 7, search: quick, prices: everything, solver: {trials: 300, simMs: 0, maxMs: 0}};
  const r = planItem(E, {...ask, startPrice: 40});
  assert.equal(r.startPriceExalted, 40); assert.equal(r.solver.ok, true); assert.ok(r.solver.tools.includes(AGAIN)); assert.equal(r.solver.startOver.boughtAgain > 0, true);
  assert.ok(r.solver.expectedExalted > 100 && r.solver.expectedExalted < 250, `${r.solver.expectedExalted}`); assert.equal(r.solver.simulated.agrees, true);
  assert.equal(planItem(E, ask).startPriceExalted, undefined);
  assert.throws(() => planItem(E, {...ask, startPrice: -3}), /startPrice must be a number/);
  assert.throws(() => planItem(E, {...ask, start: null, startPrice: 40}), /startPrice needs a start/);
  assert.equal('startPrice' in E.PRICES, false, 'the engine\'s prices are as they were');
});

test('on random crafts that start from a bought item (until 40 have a plan and 15 of those buy again) the plan plays out cleanly, lists what the rules give, and buys again where that is cheaper', t => {
  const E = engineFor('BUILTIN_LIKE'), tally = {}; let plans = 0, withPurchase = 0, exact = 0, purchases = 0, drawn = 0;
  // (Drawn until there is enough of everything the test is about, so that no choice of crafts makes it fail or pass by luck.)
  for (let n = 0; n < 1500 && !(plans >= 40 && withPurchase >= 15 && purchases >= 5 && exact >= 60); n++) {
    const seed = 8000 + n + SHIFT, craft = awkwardCraft(E, seed), R = prng(seed * 13 + 5);
    if (craft.rarity === 'normal') continue;
    drawn++;
    const C = contextOf(E, craft); C.startPrice = pick(R, [1, 8, 60]); if (R() < 0.3) C.basePrice = pick(R, [1, 5, 40]); if (R() < 0.5) C.leftovers = true;
    const what = `seed ${seed}: ${craft.base}, ${craft.rarity}, kept ${JSON.stringify(craft.keepers)}, unwanted ${JSON.stringify(craft.junk)}, ${craft.targets.length} to add, another costs ${C.startPrice}, base price ${C.basePrice}`;
    const plan = E.solvePlan(C, {maxStates: 2500});
    tally[plan.ok ? 'plan' : plan.reason] = (tally[plan.ok ? 'plan' : plan.reason] || 0) + 1;
    if (!plan.ok) { assert.ok(['impossible-goal', 'invalid-item', 'search-limited', 'no-certain-plan'].includes(plan.reason), `${what}: ${plan.reason}`); continue; }
    plans++; if (plan.tools.includes(AGAIN)) withPurchase++;
    // Never dearer than the same craft without the price.
    const without = contextOf(E, craft); without.basePrice = C.basePrice; without.leftovers = C.leftovers;
    const alone = E.solvePlan(without, {maxStates: 2500});
    if (alone.ok) assert.ok(leastFound(plan) <= leastFound(alone) * (1 + 1e-9) + 1e-9, `${what}: ${leastFound(plan)} with the price, ${leastFound(alone)} without`);
    const sim = E.solverSimulate(C, plan.solution, 8, seed, {maxActions: 3000, ...GUARD});
    assert.deepEqual(Object.keys(sim.reasons).filter(r => r !== 'targets_satisfied' && r !== 'action_cap'), [], `${what}: ${JSON.stringify(sim.reasons)}`);
    // One craft step by step: the results the plan lists are those the rules give; buying again gives the starting item.
    // (On the craft as the search took it, S.C: with a rune as a step where the craft asks for one.)
    const S = plan.solution, M = S.M, X = S.C, policy = E.solverPolicy(X, S); let st = E.craftStart(X);
    for (let step = 0; step < 40; step++) {
      const a = E.nextCraftAction(X, policy, st, {}); if (a.kind === 'terminal') { assert.equal(a.status, 'completed', what); break; }
      assert.equal(E.craftRefusal(X, st, a), null, `${what}, step ${step}: ${a.kind} refused`);
      const s = E.solverPosition(M, st), i = S.index.get(E.solverKey(s)), listed = new Map(), real = new Map();
      for (let k = 0; k < S.choice[i].to.length; k++) listed.set(E.solverKey(S.states[S.choice[i].to[k]]), S.choice[i].p[k]);
      for (const o of E.craftOutcomes(X, st, a)) { const key = E.solverKey(E.solverPosition(M, E.craftResultState(st, o))); real.set(key, (real.get(key) || 0) + o.p); }
      for (const key of real.keys()) assert.ok(listed.has(key), `${what}, step ${step}: the rules give a result the plan does not list`);
      if (a.kind === 'rebuy') { purchases++; assert.deepEqual([...listed.keys()], [E.solverKey(S.states[S.start])], what); assert.equal(listed.get(E.solverKey(S.states[S.start])), 1); }
      if (s === 'dead' || onlyCounted(s) === 0) { exact++; for (const [key, p] of listed) assert.ok(Math.abs(p - (real.get(key) || 0)) < 1e-9, `${what}, step ${step}: chance ${p} against ${real.get(key) || 0}`); }
      st = E.craftResultState(st, E.craftDraw(X, st, a, R));
    }
  }
  t.diagnostic(`${drawn} crafts drawn, ${plans} plans, ${withPurchase} of them buy again; ${purchases} purchases and ${exact} exact steps in the step-by-step crafts; ${JSON.stringify(tally)}`);
  assert.ok(plans >= 40 && withPurchase >= 15 && purchases >= 5 && exact >= 60, `${drawn} crafts drawn, ${plans} plans, ${withPurchase} buy again, ${purchases} purchases, ${exact} exact steps; ${JSON.stringify(tally)}`);
});

test('an item that has lost a must which cannot be put back is one that cannot be finished, for the plan and for the item in hand alike', () => {
  // Found by the random crafts above (seed 8050): a kept modifier that is crafted and that no essence gives. A
  // removal that takes it ends the craft; the plan said so for the step, but an item in that state was looked up as
  // one the craft could go on with, and the plan had no step for it. That could not happen before there was a way
  // to recover from such an item, because no plan took the risk.
  const E = engineFor('BUILTIN_LIKE'), ring = baseNamed(E, 'Ring'), flat = (m, tier, extra) => Object.assign(E.flatten(m, tier), extra || {});
  const noEssence = ring.mods.find(m => !m.des && m.type === 'suffix' && !(m.ess || []).length && !(m.groups || []).some(g => /Resist/i.test(g)));
  const other = ring.mods.find(m => !m.des && m.type === 'prefix' && m.name === MANA), fire = ring.mods.find(m => m.name === FIRE && !m.des);
  assert.ok(noEssence, 'a ring suffix that no essence gives');
  const craft = opts => Object.assign(E.planContext(ring, [flat(noEssence, 0, {crafted: true})], [flat(other, 4)], [flat(fire, 3)], 82, 'rare', 'finish', opts), {league: 'challenge'});
  const C = craft({startPrice: 20}), plan = E.solvePlan(C), S = plan.solution, M = S.M;
  assert.equal(plan.ok, true);
  assert.equal(M.T.find(t => t.id === noEssence.id).lost, true, 'the model knows the modifier cannot come back');
  // Every removal that can take the kept modifier: the plan's result and the item's own position are the same.
  const start = E.craftStart(C); let taken = 0;
  for (const a of S.menu.filter(x => x.kind === 'annul' || (x.kind === 'chaos' && x.removal !== 'whittle'))) {
    if (E.craftRefusal(C, start, a)) continue;
    const listed = new Map(), real = new Map();
    for (const [p, u] of E.solverOutcomes(M, E.solverPosition(M, start), a)) listed.set(E.solverKey(u), (listed.get(E.solverKey(u)) || 0) + p);
    for (const o of E.craftOutcomes(C, start, a)) {
      const after = E.craftResultState(start, o), key = E.solverKey(E.solverPosition(M, after)); real.set(key, (real.get(key) || 0) + o.p);
      if (o.removed && o.removed.id === noEssence.id) { taken++; assert.equal(E.solverPosition(M, after), 'dead', 'the item without the kept modifier'); }
    }
    assert.deepEqual([...real.keys()].sort(), [...listed.keys()].sort(), E.solverStepText(a));
    for (const [key, p] of real) assert.ok(Math.abs(p - listed.get(key)) < 1e-9, `${E.solverStepText(a)}: ${key}`);
  }
  assert.ok(taken >= 2, `${taken} removals that take the kept modifier`);
  // And the craft plays out: an item that lost the modifier is given up for another one.
  const sim = E.solverSimulate(C, S, 600, 3, GUARD);
  assert.equal(sim.allFinished, true, JSON.stringify(sim.reasons)); assert.ok(agrees(plan.expected, sim), `solver ${plan.expected.toFixed(1)}, played out ${sim.mean.toFixed(1)} ± ${sim.standardError.toFixed(1)}`);
  // Without a price for another item the plan takes no such risk, as before.
  const careful = E.solvePlan(craft({}));
  if (careful.ok) { const again = E.solverSimulate(craft({}), careful.solution, 200, 4, GUARD); assert.equal(again.allFinished, true, JSON.stringify(again.reasons)); }
  // A kept crafted modifier that an essence does give is another matter: it can be put back, so losing it is not the end.
  const life = ring.mods.find(m => m.name === LIFE && !m.des);
  const back = Object.assign(E.planContext(ring, [flat(life, 2, {crafted: true})], [flat(other, 4)], [flat(fire, 3)], 82, 'rare', 'finish', {}), {league: 'challenge'});
  const M2 = E.solverModel(back), kept = M2.T.find(t => t.id === life.id), from = E.craftStart(back), annul = E.craftMenu(back).find(a => a.kind === 'annul' && a.side === 'any');
  assert.ok(kept.essU.length || kept.essR.length, 'an essence gives it'); assert.equal(kept.lost, false);
  const without = E.craftResultState(from, E.craftOutcomes(back, from, annul).find(o => o.removed.id === life.id));
  assert.notEqual(E.solverPosition(M2, without), 'dead', 'the item without it can still be finished');
  assert.ok(E.solverOutcomes(M2, E.solverPosition(M2, from), annul).every(([, u]) => u !== 'dead'), 'and no removal of the plan ends the craft');
});

test('a method given as a rule: a bought Magic weapon with the hard modifier, an essence for the second, Exalted Orbs with a side omen, and another weapon on a miss', () => {
  // The start that many players describe for a physical weapon, as a rule for every item: buy a Magic two-hand mace
  // that already has the high "increased Physical Damage" roll; a Greater Essence adds flat physical damage; fill
  // the suffixes one at a time with Exalted Orbs and the suffix omen, hoping for Attack Speed; with the suffixes
  // full and no Attack Speed, or anything else gone wrong, buy another such mace. Other modifiers may stay.
  // (What players do after that, desecrating the last slot, is not in the search yet.)
  for (const price of [5, 30, 200]) {
    const E = engineFor('LIVE_LIKE'), mace = baseNamed(E, 'Two Hand Mace'), t = (name, tier) => E.flatten(mace.mods.find(m => m.name === name && !m.des), tier);
    const phys = t(MACE[0], 1), flat = t(MACE[1], 2), speed = t(MACE[3], 3);
    const C = Object.assign(E.planContext(mace, [phys], [], [flat, speed], 79, 'magic', 'finish', {startPrice: price, leftovers: true}), {league: 'challenge'});
    const plan = E.solvePlan(C); assert.equal(plan.ok, true);
    const method = (item, steps) => {
      const take = wanted => steps.find(x => wanted(x.step)), again = () => take(a => a.kind === 'rebuy');
      if (item.dead || !item.on.includes(phys.name)) return again();
      if (item.rarity === 'magic') return take(a => a.kind === 'essence_upgrade' && /Abrasion/.test(a.essence)) || again();
      if (!item.on.includes(flat.name)) return again();
      const suffixes = item.on.filter(n => n === speed.name).length + item.blockers.filter(b => b.side === 'suffix').reduce((n, b) => n + b.count, 0) + Object.values(item.others.suffix).reduce((n, x) => n + x, 0);
      return suffixes < 3 ? take(a => a.kind === 'exalt' && a.orb === 'exalt' && a.side === 'suffix' && !a.two) : again();
    };
    const followed = E.solverFollow(plan.solution, method);
    assert.equal(followed.ok, true, `the method can be written with the steps the search knows: ${followed.reason} ${followed.item}`);
    assert.deepEqual([...followed.tools], ['Exalted Orb', 'Greater Essence of Abrasion', 'Omen of Dextral Exaltation', AGAIN]);
    assert.ok(plan.expected <= followed.expected * (1 + 1e-9), `another mace at ${price} ex: plan ${plan.expected.toFixed(1)}, method ${followed.expected.toFixed(1)}`);
    assert.ok(plan.expected < followed.expected * 0.7, 'and the plan is a good deal cheaper: it is pickier about when to buy again');
    assert.ok(plan.tools.includes(AGAIN) && plan.tools.includes('Greater Essence of Abrasion'), 'the plan uses the same start');
  }
});

// ---------- 11. desecration in the search ----------

test('desecration with a typed chance: the bone, the reveal and Omen of Light are steps of the plan, and the cost is what the chance makes of it', () => {
  const {setPrices} = require('./support/fixed-prices.cjs');
  // A Rare ring that has its Life and nothing else to add but the desecrated suffix. Clearing a miss with Omen of
  // Light and an Orb of Annulment costs 4 ex here; a bone with its two omens 7 ex; Omen of Abyssal Echoes 2 ex.
  for (const chance of [1, 0.5, 0.2, 0.05]) {
    const E = createEngine(); setPrices(E, {...MARKETS.CHEAP_OMENS, 'Orb of Annulment': 3, [LIGHT]: 1});
    const ring = baseNamed(E, 'Ring'), life = E.flatten(ring.mods.find(m => m.name === LIFE && !m.des), 2);
    const {C, wanted} = desRing(E, {desChance: chance}, {keep: [life], targets: [], rarity: 'rare'}), plan = E.solvePlan(C);
    assert.equal(plan.ok, true); assert.equal(plan.conditional, false, 'the desecrated modifier is part of the plan');
    assert.deepEqual([plan.goal.wanted, plan.goal.atLeast], [2, 2]); assert.ok(plan.goal.must.includes(wanted.name), 'it is a must');
    // The method "bone, reveal, clear a miss, again" as a rule, without and with the reroll: its cost in closed form.
    const method = echoes => (item, steps) => item.unrevealed ? steps.find(x => x.step.kind === 'reveal' && x.step.echoes === echoes)
      : item.others.suffix.desecrated ? steps.find(x => x.step.kind === 'annul' && x.step.side === 'des') : steps.find(x => x.step.kind === 'desecrate' && x.step.grade === 'Preserved');
    const plainRule = E.solverFollow(plan.solution, method(false)), echoRule = E.solverFollow(plan.solution, method(true));
    const hit = 1 - (1 - chance) * (1 - chance), closed = (7 + (1 - chance) * 4) / chance, closedEcho = (9 + (1 - hit) * 4) / hit;
    assert.ok(Math.abs(plainRule.expected - closed) < 1e-9 * closed, `chance ${chance}: ${plainRule.expected} against ${closed}`);
    assert.ok(Math.abs(echoRule.expected - closedEcho) < 1e-9 * closedEcho, `chance ${chance}, with the reroll: ${echoRule.expected} against ${closedEcho}`);
    // The plan is the cheaper of the two, or cheaper still.
    assert.ok(plan.expected <= Math.min(closed, closedEcho) * (1 + 1e-9), `chance ${chance}: plan ${plan.expected}, by the book ${Math.min(closed, closedEcho)}`);
    assert.ok(plan.tools.includes(BONE) && plan.tools.includes(NECRO) && plan.tools.includes('Omen of the Blackblooded'), plan.tools.join(', '));
    assert.equal(plan.tools.includes(ECHOES), chance < 1 && closedEcho < closed, 'the reroll is bought exactly when it pays');
    assert.equal(plan.desecration.inPlan, true); assert.equal(plan.desecration.chance, chance); assert.equal(plan.desecration.perTry, 7); assert.equal(plan.desecration.undo, 4);
    assert.match(plan.desecration.note, /at the chance you typed: .*% that one reveal offers it\. That number is yours, not the game's\./);
    assert.ok(plan.caveats.some(c => /What the Well of Souls offers is not published\. The plan uses the chance you typed/.test(c)));
    if (chance === 0.2) {
      // Played out on full items: the engine reveals with the same typed chance.
      const sim = E.solverSimulate(C, plan.solution, 4000, 9, GUARD);
      assert.equal(sim.allFinished, true, JSON.stringify(sim.reasons)); assert.ok(agrees(plan.expected, sim), `solver ${plan.expected.toFixed(2)}, played out ${sim.mean.toFixed(2)} ± ${sim.standardError.toFixed(2)}`);
      assert.ok(sim.counts['bone:' + BONE] > 2 && sim.counts['omen:ab_light'] > 1, JSON.stringify(sim.counts));
      // The steps as listed: the bone, then the reveal on the item that carries the unrevealed modifier.
      const bone = plan.steps.find(s => s.kind === 'desecrate'), reveal = plan.steps.find(s => s.kind === 'reveal');
      assert.match(bone.step, /^Preserved Collarbone with Omen of Dextral Necromancy and Omen of the Blackblooded$/); assert.equal(bone.results[0].what, 'an Unrevealed Desecrated modifier');
      assert.equal(reveal.position.unrevealed, true); assert.match(reveal.item, /an Unrevealed Desecrated modifier/); assert.match(reveal.step, /^reveal at the Well of Souls/);
      assert.deepEqual([...reveal.results].map(r => r.what).sort(), ['reveals ' + wanted.name, 'reveals a desecrated modifier that was not asked for'].sort());
      assert.match(E.solverPlanHTML(plan), /<b>Desecration:<\/b> The desecrated modifier is part of this plan/);
      assert.match(E.solverPlanHTML(plan), /<br><b>reveal at the Well of Souls/); assert.doesNotMatch(E.solverPlanHTML(plan), /use <b>reveal/);
    }
  }
});

test('desecration without a chance: the bone is not planned, the plan ends with the slot open that the bone needs, and says what a try costs', () => {
  const E = engineFor('LIVE_LIKE'), {C, wanted} = desRing(E, {basePrice: 5}), plan = E.solvePlan(C);
  assert.equal(plan.ok, true); assert.equal(plan.conditional, true); assert.equal(C.desChance, null);
  assert.ok(!plan.tools.includes(BONE) && !plan.steps.some(s => s.kind === 'desecrate' || s.kind === 'reveal'));
  assert.deepEqual([plan.goal.wanted, plan.goal.must.includes(wanted.name)], [2, false], 'the goal of this plan is the two ordinary modifiers');
  const d = plan.desecration;
  assert.deepEqual([d.inPlan, d.chance, d.target, d.side, d.perTry, d.tryWith], [false, null, wanted.name, 'suffix', 7, 'Preserved Collarbone with Omen of Dextral Necromancy and Omen of the Blackblooded']);
  assert.ok(Math.abs(d.undo - 125.9) < 1e-9); assert.equal(d.undoWith, 'Orb of Annulment with Omen of Light');
  assert.match(d.note, /is not part of the cost above: what the Well of Souls offers is not published, so the planner has no chance for it\. The plan ends with a suffix slot left open for it\. Each try costs 7 ex/);
  assert.match(d.note, /If one try in N succeeds, that is about N × 7 ex \+ \(N − 1\) × 126 ex\. Type the chance you expect/);
  assert.match(E.solverPlanHTML(plan), /The desecrated modifier is not part of this number\./);
  // With other modifiers allowed to stay the slot matters: every finished item has a suffix slot open and no desecrated modifier.
  const loose = desRing(E, {basePrice: 5, leftovers: true}), free = E.solvePlan(loose.C), policy = E.solverPolicy(loose.C, free.solution), rng = E.mulberry(5);
  assert.equal(free.ok, true); let finished = 0, withOthers = 0;
  for (let i = 0; i < 300; i++) {
    const trial = E.simTrial(loose.C, policy, rng, {maxActions: 5000}); if (trial.status !== 'completed') continue;
    finished++; const mods = [...trial.terminalState.mods];
    assert.equal(trial.terminalState.rarity, 'rare'); assert.ok(mods.filter(m => m.type === 'suffix').length <= 2, 'a suffix slot is open'); assert.ok(!mods.some(m => m.des));
    if (mods.length > 2) withOthers++;
  }
  assert.ok(finished === 300 && withOthers > 30, `${finished} finished, ${withOthers} with other modifiers`);
  // The same craft without the desecrated modifier may fill that slot, and is no dearer for it.
  const ring = baseNamed(E, 'Ring'), t = (name, tier) => E.flatten(ring.mods.find(m => m.name === name && !m.des), tier);
  const without = E.solvePlan(Object.assign(E.planContext(ring, [], [], [t(LIFE, 2), t(FIRE, 2)], 82, 'normal', 'custom', {basePrice: 5, leftovers: true}), {league: 'challenge'}));
  assert.ok(without.expected <= free.expected * (1 + 1e-9), `${without.expected.toFixed(2)} without the desecrated modifier, ${free.expected.toFixed(2)} with its slot kept open`);
  assert.equal(without.desecration, null);
});

test('the better the chance of a reveal, the cheaper the craft; and a desecrated modifier that is lost can be desecrated again', () => {
  const E = engineFor('LIVE_LIKE');
  const costs = [1, 0.5, 0.2, 0.05].map(chance => E.solvePlan(desRing(E, {basePrice: 5, desChance: chance}).C).expected);
  for (let i = 1; i < costs.length; i++) assert.ok(costs[i - 1] < costs[i], costs.map(c => c.toFixed(1)).join(' < '));
  const ordinary = E.solvePlan(desRing(E, {basePrice: 5}).C).expected;
  assert.ok(Math.abs(costs[0] - (ordinary + 7)) < 1e-6 * costs[0], `a certain reveal adds one bone with its omens: ${costs[0].toFixed(2)} against ${ordinary.toFixed(2)} + 7`);
  // A Rare ring that already carries the desecrated suffix, with an unwanted prefix and an unwanted suffix to remove.
  // Any removal on the suffix side can take the desecrated modifier. Without a chance it cannot come back, so there
  // is no plan that finishes for certain; with one it can be desecrated again, and there is.
  const ring = baseNamed(E, 'Ring'), flat = (name, tier) => E.flatten(ring.mods.find(m => m.name === name && !m.des), tier);
  const kept = E.flatten(ring.mods.find(m => m.des && m.type === 'suffix' && m.faction === 'Kurgal'), 0);
  const craft = opts => Object.assign(E.planContext(ring, [kept], [flat(MANA, 4), flat(COLD, 4)], [flat(LIFE, 2)], 82, 'rare', 'finish', opts), {league: 'challenge'});
  const careful = E.solvePlan(craft({})), bold = E.solvePlan(craft({desChance: 0.5}));
  assert.equal(careful.ok, false); assert.equal(careful.reason, 'no-certain-plan');
  assert.equal(E.solverModel(craft({})).T.find(t => t.des).lost, true);
  assert.equal(bold.ok, true); assert.equal(bold.solution.M.T.find(t => t.des).lost, false);
  assert.equal(bold.desecration.inPlan, true); assert.ok(bold.tools.includes(BONE), 'the plan desecrates again when the modifier was taken');
  const sim = E.solverSimulate(craft({desChance: 0.5}), bold.solution, 800, 31, GUARD);
  assert.equal(sim.allFinished, true, JSON.stringify(sim.reasons)); assert.ok(agrees(bold.expected, sim), `solver ${bold.expected.toFixed(1)}, played out ${sim.mean.toFixed(1)} ± ${sim.standardError.toFixed(1)}`);
});

test('the solver offers a bone exactly when the rules allow it and it can give the wanted modifier; its results for bone, reveal and Omen of Light are the rules\'', () => {
  const E = engineFor('BUILTIN_LIKE'), R = prng(5150 + SHIFT), bases = Object.values(E.BASES).filter(b => E.weightsKnown(b) && b.mods.some(m => m.des));
  let bonesOffered = 0, bonesRefused = 0, reveals = 0, lights = 0;
  for (let n = 0; n < 120; n++) {
    const base = pick(R, bases), ilvl = pick(R, [35, 50, 64, 82, 82]), pool = base.mods.filter(m => m.des && m.tiers.some(t => t.ilvl <= ilvl));
    if (!pool.length) continue;
    const raw = pick(R, pool), wanted = E.flatten(raw, pick(R, raw.tiers.map((t, i) => i).filter(i => raw.tiers[i].ilvl <= ilvl)));
    const ordinary = base.mods.filter(m => !m.des && !m.essOnly && !m.blood && !m.tree && m.tiers.some(t => t.ilvl <= ilvl) && !(m.groups || []).some(g => (raw.groups || []).includes(g)));
    const target = E.flatten(pick(R, ordinary), 0), chance = pick(R, [0.1, 0.5, 1]);
    const C = Object.assign(E.planContext(base, [], [], [target, wanted], ilvl, 'normal', 'custom', {desChance: chance, basePrice: R() < 0.5 ? 5 : null}), {league: 'challenge'});
    const M = E.solverModel(C), menu = E.craftMenu(C), D = M.des, level = raw.tiers[wanted.tierIdx].ilvl;
    assert.ok(D, 'the wanted desecrated modifier is in the model'); assert.equal(D.chance, chance);
    let st = E.craftStart(C);
    for (let step = 0; step < 14; step++) {
      const s = E.solverPosition(M, st); if (s === 'dead') break;
      for (const a of menu.filter(x => x.kind === 'desecrate' || x.kind === 'reveal' || (x.kind === 'annul' && x.side === 'des'))) {
        const refused = E.craftRefusal(C, st, a), model = E.solverOutcomes(M, s, a), what = `${base.name}, item level ${ilvl}, ${E.solverStepText(a)} on ${E.solverDescribe(M, s)}`;
        if (a.kind === 'desecrate') {
          const bone = E.CLIENT_FACTS.bones[a.bone], fits = (a.side === wanted.type || a.side === 'mark') && (a.lord || null) === D.lord && bone.minModLevel <= level;
          assert.equal(!!model, !refused && fits, `${what}: rules ${refused || 'allow'}, the bone ${fits ? 'fits' : 'does not fit'} the wanted modifier`);
          if (model) bonesOffered++; else bonesRefused++;
        } else if (a.kind === 'reveal') { assert.equal(!!model, !refused && s.u === 1, what); if (model) reveals++; }
        // Omen of Light: on whatever desecrated modifier there is, revealed or not.
        else { assert.equal(!!model, !refused, what); if (model) lights++; }
        if (!model) continue;
        // (A plan uses the omen of the wanted modifier's lord. Without it, by a player's own step, the lord's only modifier is not sure to be offered. The search does not tell the two apart, and the page gives the odds of the item in hand: tests/lord-omen.test.cjs.)
        if (a.kind === 'reveal' && D.cands[0].alone && st.mods.some(m => m.unrevealed && !m.lord)) continue;
        const real = new Map(), mine = new Map();
        for (const o of E.craftOutcomes(C, st, a)) { const k = E.solverKey(E.solverPosition(M, E.craftResultState(st, o))); real.set(k, (real.get(k) || 0) + o.p); }
        for (const [p, u] of model) { const k = E.solverKey(u); mine.set(k, (mine.get(k) || 0) + p); }
        assert.deepEqual([...mine.keys()].sort(), [...real.keys()].sort(), what);
        for (const [k, p] of real) assert.ok(Math.abs(p - mine.get(k)) < 1e-12, `${what}: ${p} against ${mine.get(k)}`);
      }
      // Walk on: towards desecration more often than chance would.
      const legal = E.legalCraftActions(C, st).filter(a => a.kind !== 'restart' || R() < 0.1); if (!legal.length) break;
      const keen = legal.filter(a => a.kind === 'desecrate' || a.kind === 'reveal' || (a.kind === 'annul' && a.side === 'des') || a.kind === 'regal' || a.kind === 'transmute');
      st = E.craftResultState(st, E.craftDraw(C, st, pick(R, keen.length && R() < 0.7 ? keen : legal), R));
    }
  }
  assert.ok(bonesOffered > 60 && bonesRefused > 200 && reveals > 60 && lights > 20, `${bonesOffered} bones offered, ${bonesRefused} not, ${reveals} reveals, ${lights} uses of Omen of Light`);
});

// A small made-up base with a desecrated suffix D, a suffix X that only an essence gives, and the Mark of the Abyssal Lord on both sides.
function desBase(name) {
  const mark = side => ['mark' + side, side, [[1, 0]], {groups: ['EssenceAbyss'], essOnly: true, ess: [{n: 'Essence of the Abyss', lvl: 1, kind: 'r', alt: true, ti: 0}]}];
  return madeUpBase(name, [...['p0', 'p1', 'p2'].map(id => [id, 'prefix', [[1, 100]]]), ...['s0', 's1'].map(id => [id, 'suffix', [[1, 100]]]), ['D', 'suffix', [[65, 1]], {des: true, faction: null}], ['X', 'suffix', [[1, 0]], {essOnly: true, ess: [{n: 'Perfect Essence of Haste', lvl: 1, kind: 'r', alt: false, ti: 0}]}], mark('prefix'), mark('suffix')]);
}
// Two prefixes to keep, two suffixes to remove; D wanted, and what else is named.
function desCraft(name, prices, wanted, opts) {
  const E = createEngine(), base = desBase(name), flat = id => E.flatten(base.mods.find(m => m.id === id), 0); setPrices(E, {'Exalted Orb': 1, 'Fracturing Orb': 60, ...prices}, {}); const C = Object.assign(E.planContext(base, ['p0', 'p1'].map(flat), ['s0', 's1'].map(flat), wanted.map(flat), 82, 'rare', 'finish', opts), {league: 'challenge'}), G = E.solverGraph(C), D = G.M.des.i;
  // What the craft costs when some steps are not to be used: allowed(item, step).
  const without = allowed => E.solverSolve(onlySteps(E, G, (s, a) => s === 'dead' || allowed(s, a)), null, {}).expected;
  return {E, C, G, base, plan: E.solvePlan(C, {simple: false}), atOnce: () => without((s, a) => !s.u || a.kind === 'reveal'), sparing: () => without((s, a) => (!s.u || a.kind === 'reveal') && !(s.t[D] && a.kind === 'annul' && a.side === 'des'))};
}

test('before the reveal every step is the rules\' own; the reveal waits where that is cheaper, worked out by hand, and the plan says so', () => {
  const x = desCraft('Ring', {'Essence of the Abyss': 1, 'Omen of Dextral Crystallisation': 1, 'Preserved Collarbone': 1, 'Omen of Dextral Necromancy': 10, 'Omen of Abyssal Echoes': 5, 'Omen of Light': 2, 'Orb of Annulment': 12, 'Omen of Dextral Annulment': 4, 'Chaos Orb': 4, 'Perfect Essence of Haste': 2}, ['D', 'X'], {desChance: 0.5, leftovers: true, startPrice: 5}), {E, C, G, base, plan} = x;
  // Items with an unrevealed modifier, made by the rules: every step of the search there against them.
  const bone = E.craftMenu(C).find(a => a.kind === 'desecrate' && a.bone === 'Preserved Collarbone' && a.side === 'suffix'), low = id => E.sMod(base.mods.find(m => m.id === id), 0), kinds = {};
  for (let mask = 0; mask < 8; mask++) {
    const st = {rarity: 'rare', mods: ['p0', 'p1', 's0'].filter((m, i) => mask >> i & 1).map(low), corrupted: false, sanctified: false, mirrored: false}, out = E.craftOutcomes(C, st, bone), hidden = E.craftResultState(st, out[0]); assert.equal(E.solverPosition(G.M, hidden).u, 1);
    for (const a of G.menu) if (!['restart', 'rebuy', 'roll', 'mark', 'reforge'].includes(a.kind) && !a.two && stepAgainstRules(assert, E, C, G, hidden, a)) kinds[a.kind] = (kinds[a.kind] || 0) + 1;
  }
  assert.ok(['reveal', 'exalt', 'chaos', 'annul', 'essence_replace'].every(k => kinds[k] >= 4), JSON.stringify(kinds));
  // By hand. An Exalted Orb fills the prefixes, so that the Mark can only be a suffix (1); the Abyss takes one of the two suffixes (2), the
  // bone turns the Mark (1). Then the other suffix has to make room for X: the essence takes it or the unrevealed modifier (3). It comes
  // before the reveal, because half the time there is nothing left to reveal, and the reveal with its omen (5) brings D three times in four.
  near(plan.expected, (1 + 2 + 1 + 3 + 0.5 * 5 + 0.5 * (5 + 0.25 * 5)) / (1 - 0.5 - 0.5 * 0.25), 'V = 7 + (5 + V) / 2 + (5 + (5 + V) / 4) / 2');
  // At once: a reveal without the omen (half the time D), and then the essence takes D half the time.
  near(x.atOnce(), (4 + 0.5 * 5 + 0.5 * (3 + 0.5 * 5)) / (1 - 0.5 - 0.25), 'V = 4 + (5 + V) / 2 + (3 + (5 + V) / 2) / 2');
  const real = onFullItems(E, C, plan); assert.deepEqual(real.endless, []); near(real.cost, plan.expected, 'on full items', 1e-6);
  const waits = [...plan.steps].filter(s => s.position.unrevealed && s.step && s.kind !== 'reveal'); assert.ok(waits.length > 0 && waits.every(s => /^Perfect Essence of Haste/.test(s.step) && [...(s.unconfirmed || [])].includes('before_reveal'))); assert.ok(plan.steps.every(s => s.position.unrevealed || !(s.unconfirmed || []).includes('before_reveal'))); assert.equal([...plan.caveats].filter(c => /before it reveals the desecrated modifier/.test(c)).length, 1);
  // Omen of Light also takes a wanted desecrated modifier, where that is the way to go on: D has come while another suffix still has to
  // go, and an Annulment could take either of the two prefixes, D or that suffix.
  const y = desCraft('Gloves (STR)', {'Essence of the Abyss': 1, 'Omen of Sinistral Crystallisation': 10, 'Omen of Dextral Crystallisation': 1, 'Preserved Rib': 6, 'Omen of Sinistral Necromancy': 25, 'Omen of Dextral Necromancy': 1, 'Omen of Light': 2, 'Orb of Annulment': 12, 'Chaos Orb': 40}, ['D'], {desChance: 0.6, leftovers: false, startPrice: 5});
  // By hand: z, both prefixes and nothing else: the bone (7), and for every miss Omen of Light (14). y, with one suffix to remove: the Abyss
  // takes that (2), its Mark is on either side: on the wrong one the bone's modifier has to go again (6 + 14), on the right one it can be D.
  // And with two of them, whatever the bone gives has to go again: 2 + 6 + 14 + y.
  const z = (7 + 0.4 * 14) / 0.6, one = 2 + 0.5 * (6 + 14 + z) + 0.5 * (6 + 0.4 * (14 + z)); near(y.plan.expected, 2 + 6 + 14 + one); const full = onFullItems(y.E, y.C, y.plan); assert.deepEqual(full.endless, []); near(full.cost, y.plan.expected, 'on full items', 1e-6); assert.ok(y.sparing() > 1.01 * y.plan.expected, `${y.sparing()} ex when the reveal comes at once and the wanted modifier is spared`);
  // Where nothing is gained by waiting the plan reveals at once and says nothing of the kind: a ring, and a quiver on which another order
  // costs exactly the same. (On the quiver the bone can also give a prefix, which cannot be the wanted one and is not revealed.)
  const F = engineFor('LIVE_LIKE'), quiver = Object.values(F.BASES).find(b => b.name === 'Quiver'), pick = (text, tier) => quiver.mods.filter(m => !m.essOnly && !m.blood && !m.tree && m.tiers[tier]).map(m => F.flatten(m, tier)).find(m => m.name === text);
  const wanted = [pick('Bow Attacks have +25–40% Surpassing chance to fire an additional Projectile', 1), pick('Adds 1–2 to 41–47 Lightning damage to Attacks', 1), F.flatten(quiver.mods.find(m => m.des && m.name === '#% increased Mana Cost Efficiency'), 0)]; assert.ok(wanted.every(Boolean));
  for (const usual of [desRing(F, {desChance: 0.4, basePrice: 5}).C, Object.assign(F.planContext(quiver, [], [], wanted, 82, 'normal', 'custom', {desChance: 0.6, basePrice: 1, leftovers: false}), {league: 'challenge'})]) { const p = F.solvePlan(usual); assert.equal(p.ok, true, p.reason); const early = [...p.steps].filter(s => (s.unconfirmed || []).includes('before_reveal')); assert.ok(early.every(s => s.position.unrevealedSide === 'prefix' && !s.position.unrevealedWanted)); assert.equal(p.caveats.some(c => /before it reveals/.test(c)), early.length > 0); assert.equal(early.length > 0, usual.base === quiver); assert.ok([...p.steps].some(s => s.kind === 'reveal')); }
});

test('an Unrevealed Desecrated modifier on the side where the wanted one cannot be: the item says so, and the step that takes it away is marked like any other before the reveal', () => {
  // Gloves after a desecrated suffix. The Mark comes on either side; as a prefix the bone makes it a modifier that is of no use, and the plan
  // takes it away with Omen of Light, without revealing it.
  const {E, C, G, plan} = desCraft('Gloves (STR)', {'Essence of the Abyss': 1, 'Omen of Sinistral Crystallisation': 10, 'Omen of Dextral Crystallisation': 1, 'Preserved Rib': 6, 'Omen of Sinistral Necromancy': 25, 'Omen of Dextral Necromancy': 1, 'Omen of Light': 2, 'Orb of Annulment': 12, 'Chaos Orb': 40}, ['D'], {desChance: 0.6, leftovers: false, startPrice: 5});
  const steps = [...plan.steps].filter(s => s.step), hidden = steps.filter(s => s.position.unrevealed), wrong = hidden.filter(s => !s.position.unrevealedWanted), light = steps.filter(s => /Omen of Light/.test(s.step)); assert.ok(wrong.length > 0 && hidden.length > wrong.length && light.length > wrong.length);
  for (const s of wrong) { assert.deepEqual([s.position.unrevealedSide, s.position.others.prefix.desecrated, s.step, [...s.unconfirmed]], ['prefix', 0, 'Orb of Annulment with Omen of Light', ['before_reveal']]); assert.match(s.item, /an Unrevealed Desecrated prefix that cannot be the wanted modifier/); assert.doesNotMatch(s.item, /one desecrated/); }
  for (const s of hidden) if (s.position.unrevealedWanted) { assert.equal(s.position.unrevealedSide, 'suffix'); assert.equal(s.kind, 'reveal'); }
  for (const s of steps) if (!s.position.unrevealed) { assert.ok(!(s.unconfirmed || []).includes('before_reveal'), s.item); assert.deepEqual([s.position.unrevealedSide, s.position.unrevealedWanted], [undefined, undefined]); }
  assert.equal([...plan.caveats].filter(c => /before it reveals the desecrated modifier, or takes one away without revealing it/.test(c)).length, 1); foreseen(assert, E, C, plan, {steps: 60, what: 'the gloves'});
  // The step that puts it there says what it is; revealed, or taken away, it is an item like any other again.
  const M = G.M, mark = G.states.find(s => s !== 'dead' && s.am === 'prefix'), bone = [...G.menu].find(a => a.kind === 'desecrate' && a.side === 'mark'), [[, there, why]] = E.solverOutcomes(M, mark, bone); assert.deepEqual([there.u, there.hd, there.jd.prefix, there.am], [0, 1, 1, '']); assert.match(why, /an Unrevealed Desecrated prefix that was not asked for in place of the Mark/);
  for (const a of G.menu) for (const [p, u] of E.solverOutcomes(M, there, a) || []) if (u !== 'dead' && !['restart', 'rebuy'].includes(a.kind)) { assert.ok(p > 0); assert.equal(u.hd, u.jd.prefix + u.jd.suffix, `${E.solverStepText(a)}: gone with it`); }
  // A revealed desecrated prefix in its place makes another item, and the search keeps them apart.
  const shown = E.context.solverClone(there); shown.hd = 0; assert.notEqual(E.solverKey(shown), E.solverKey(there));
});

test('every step that changes an item before the reveal is marked as not confirmed, and no other', () => {
  const {E, G} = desCraft('Gloves (STR)', {'Essence of the Abyss': 1, 'Omen of Light': 2, 'Orb of Annulment': 2, 'Chaos Orb': 1, 'Fracturing Orb': 3, 'Preserved Rib': 6, 'Omen of Sinistral Necromancy': 25, 'Omen of Abyssal Echoes': 5, 'Perfect Essence of Haste': 2}, ['D'], {desChance: 0.6, leftovers: true, startPrice: 5, basePrice: 1}), M = G.M, X = E.context, codes = (s, a) => [...X.solverUnconfirmed(M, s, a, new Set())].includes('before_reveal'), kinds = {};
  // (What the kind of a step does to the hidden modifier, by hand: true where the step changes the item it is on.)
  const CHANGES = {exalt: true, chaos: true, annul: true, fracture: true, essence_replace: true, desecrate: true, transmute: true, augment: true, regal: true, alch: true, essence_upgrade: true, socket: true, mark: true, reveal: false, reforge: false, restart: false, rebuy: false, roll: false};
  const plain = X.solverFresh(M); plain.r = 'rare'; plain.j.prefix = 1; const change = f => { const s = X.solverClone(plain); f(s); return s; }, hidden = [change(s => { s.u = 1; }), change(s => { s.hd = 1; s.jd.suffix = 1; })], shown = [plain, change(s => { s.jd.suffix = 1; }), change(s => { s.t[0] = 1; })];
  for (const a of G.menu) { assert.ok(a.kind in CHANGES, a.kind); kinds[a.kind] = 1; for (const s of hidden) assert.equal(codes(s, a), CHANGES[a.kind], `${E.solverStepText(a)} beside a hidden modifier`); for (const s of shown) assert.equal(codes(s, a), false, `${E.solverStepText(a)} without one`); }
  assert.ok(['exalt', 'chaos', 'annul', 'fracture', 'reveal', 'restart', 'rebuy'].every(k => kinds[k]), Object.keys(kinds).join(', '));
});

test('on random crafts that are after a desecrated modifier, with a chance for the reveal (until 30 have a plan and 20 steps with a bone, a reveal or Omen of Light were compared), the plan plays out cleanly and lists what the rules give', t => {
  // (About one random craft in sixteen has a desecrated modifier among its wanted ones; the others are passed over.)
  const E = engineFor('BUILTIN_LIKE'), tally = {}; let plans = 0, withBone = 0, exact = 0, desSteps = 0, drawn = 0;
  for (let n = 0; n < 9000 && (plans < 30 || withBone < 15 || desSteps < 20); n++) {
    const seed = 9000 + n + SHIFT, craft = awkwardCraft(E, seed), R = prng(seed * 17 + 3);
    if (!craft.targets.some(x => x.des) && !craft.keepers.some(x => x.des)) continue;
    drawn++;
    const make = chance => { const C = contextOf(E, craft); C.desChance = chance; if (basePrice != null) C.basePrice = basePrice; C.leftovers = leftovers; return C; };
    const basePrice = R() < 0.4 ? pick(R, [1, 5, 40]) : null, leftovers = R() < 0.5, chance = pick(R, [0.1, 0.3, 0.6, 1]), C = make(chance);
    const what = `seed ${seed}: ${craft.base}, item level ${craft.itemLvl}, ${craft.rarity}, kept ${JSON.stringify(craft.keepers)}, unwanted ${JSON.stringify(craft.junk)}, to add ${JSON.stringify(craft.targets)}, chance ${chance}, base price ${basePrice}`;
    const plan = E.solvePlan(C, {maxStates: 2500});
    tally[plan.ok ? 'plan' : plan.reason] = (tally[plan.ok ? 'plan' : plan.reason] || 0) + 1;
    if (!plan.ok) { assert.ok(['impossible-goal', 'invalid-item', 'search-limited', 'no-certain-plan'].includes(plan.reason), `${what}: ${plan.reason}`); continue; }
    plans++; assert.equal(plan.conditional, false, what); if (plan.tools.some(x => / (Jawbone|Rib|Collarbone|Cranium)$/.test(x))) withBone++;
    const sim = E.solverSimulate(C, plan.solution, 8, seed, {maxActions: 3000, ...GUARD});
    assert.deepEqual(Object.keys(sim.reasons).filter(r => r !== 'targets_satisfied' && r !== 'action_cap'), [], `${what}: ${JSON.stringify(sim.reasons)}`);
    // (On the craft as the search took it, S.C: with a rune as a step where the craft asks for one.)
    const S = plan.solution, M = S.M, X = S.C, policy = E.solverPolicy(X, S); let st = E.craftStart(X);
    for (let step = 0; step < 40; step++) {
      const a = E.nextCraftAction(X, policy, st, {}); if (a.kind === 'terminal') { assert.equal(a.status, 'completed', what); break; }
      assert.equal(E.craftRefusal(X, st, a), null, `${what}, step ${step}: ${a.kind} refused`);
      const s = E.solverPosition(M, st), i = S.index.get(E.solverKey(s)), listed = new Map(), real = new Map();
      for (let k = 0; k < S.choice[i].to.length; k++) listed.set(E.solverKey(S.states[S.choice[i].to[k]]), S.choice[i].p[k]);
      for (const o of E.craftOutcomes(X, st, a)) { const key = E.solverKey(E.solverPosition(M, E.craftResultState(st, o))); real.set(key, (real.get(key) || 0) + o.p); }
      for (const key of real.keys()) assert.ok(listed.has(key), `${what}, step ${step}: the rules give a result the plan does not list`);
      if (a.kind === 'desecrate' || a.kind === 'reveal' || (a.kind === 'annul' && a.side === 'des')) desSteps++;
      if (s === 'dead' || onlyCounted(s) === 0) { exact++; for (const [key, p] of listed) assert.ok(Math.abs(p - (real.get(key) || 0)) < 1e-9, `${what}, step ${step}: chance ${p} against ${real.get(key) || 0}`); }
      st = E.craftResultState(st, E.craftDraw(X, st, a, R));
    }
    // A better chance never makes the craft dearer.
    if (chance < 1) { const sure = E.solvePlan(make(1), {maxStates: 2500}); if (sure.ok) assert.ok(leastFound(sure) <= leastFound(plan) * (1 + 1e-9) + 1e-9, `${what}: ${leastFound(sure)} with a certain reveal, ${leastFound(plan)} at ${chance}`); }
  }
  t.diagnostic(`${drawn} crafts drawn, ${plans} plans, ${withBone} with a bone; ${desSteps} desecration steps and ${exact} exact steps in the step-by-step crafts; ${JSON.stringify(tally)}`);
  assert.ok(plans >= 30 && withBone >= 15 && desSteps >= 20, `${drawn} crafts drawn, ${plans} plans, ${withBone} with a bone, ${desSteps} desecration steps; ${JSON.stringify(tally)}`);
});

test('planItem takes the chance of a reveal: with it the solver\'s plan has the bone, without it the plan says what a try costs', () => {
  const E = createEngine(), ring = Object.entries(E.BASES).find(([, b]) => b.name === 'Ring'), id = n => ring[1].mods.find(m => m.name === n && !m.des).id;
  const des = ring[1].mods.find(m => m.des && m.type === 'suffix' && m.faction === 'Kurgal');
  const quick = {screenN: 12, finalN: 60, screenMs: 0, finalMs: 0, minTrials: 10}, everything = {...market(createEngine(), 'LIVE_LIKE')};
  const ask = {baseId: ring[0], targets: [{id: id(LIFE), tier: 2}, {id: id(FIRE), tier: 2}, {id: des.id, tier: 0}], basePrice: 5, seed: 7, search: quick, prices: everything, solver: {trials: 400, simMs: 0, maxMs: 0}};
  const without = planItem(E, ask), withChance = planItem(E, {...ask, desChance: 0.2});
  assert.equal(without.solver.ok, true); assert.equal(without.solver.conditional, true);
  assert.deepEqual([without.solver.desecration.inPlan, without.solver.desecration.perTry], [false, 7]); assert.ok(!without.solver.tools.includes(BONE));
  assert.equal(withChance.solver.ok, true); assert.equal(withChance.solver.conditional, false);
  assert.deepEqual([withChance.solver.desecration.inPlan, withChance.solver.desecration.chance], [true, 0.2]); assert.ok(withChance.solver.tools.includes(BONE));
  assert.ok(withChance.solver.expectedExalted > without.solver.expectedExalted + 7, `${withChance.solver.expectedExalted} with the bone planned, ${without.solver.expectedExalted} up to the bone`);
  assert.equal(withChance.solver.simulated.agrees, true, withChance.solver.simulated.note);
  assert.deepEqual([withChance.goal.wanted, without.goal.wanted], [3, 2], 'with a chance the desecrated modifier is part of the goal');
  for (const bad of [0, 1.2, -1, '20%']) assert.throws(() => planItem(E, {...ask, desChance: bad}), /desChance must be a number above 0 and up to 1/);
  // The staged plan is as it was: its desecration is one priced attempt outside the simulation.
  assert.equal(withChance.strategy && withChance.strategy.label, without.strategy && without.strategy.label);
});

test('a method given as a rule: a resistance ring with an essence, a desecrated suffix by bone, side omen and lich omen, and Exalted Orbs for the prefix', () => {
  // What players describe for a resistance ring, as a rule for every item. The ring wants Fire Resistance, Life and
  // a desecrated suffix of a lord; other modifiers may stay; a fresh ring costs 5 ex; the chance that a reveal
  // offers the desecrated modifier is typed as one in four.
  //   A fresh ring: Orb of Transmutation. A Magic ring: the Fire essence (start over if it does not fit).
  //   A Rare ring without the desecrated suffix: a Preserved Collarbone with the suffix Necromancy omen and the lich
  //   omen, then the reveal; a reveal that did not offer it: Orb of Annulment with Omen of Light, and again.
  //   Then Exalted Orbs with the prefix omen until Life is there; prefixes full without it, or the suffix slot
  //   taken before the bone: start over.
  for (const chance of [0.25, 0.6]) {
    const E = engineFor('CHEAP_OMENS'), {C, wanted} = desRing(E, {basePrice: 5, leftovers: true, desChance: chance});
    const names = [...C.targets].filter(t => !t.des).map(t => t.name), [life, fire] = names, plan = E.solvePlan(C);
    assert.equal(plan.ok, true);
    const method = (item, steps) => {
      const take = wanted => steps.find(x => wanted(x.step)), startOver = () => take(a => a.kind === 'restart');
      if (item.dead) return startOver();
      if (item.rarity === 'normal') return take(a => a.kind === 'transmute' && a.orb === 'transmute');
      if (item.rarity === 'magic') return take(a => a.kind === 'essence_upgrade' && /Insulation/.test(a.essence)) || startOver();
      if (!item.on.includes(fire)) return startOver();
      if (item.unrevealed) return take(a => a.kind === 'reveal' && !a.echoes);
      if (item.others.suffix.desecrated || item.others.prefix.desecrated) return take(a => a.kind === 'annul' && a.side === 'des') || startOver();
      if (!item.on.includes(wanted.name)) return take(a => a.kind === 'desecrate' && a.grade === 'Preserved') || startOver();
      return take(a => a.kind === 'exalt' && a.orb === 'exalt' && a.side === 'prefix' && !a.two) || startOver();
    };
    const followed = E.solverFollow(plan.solution, method);
    assert.equal(followed.ok, true, `the method can be written with the steps the search knows: ${followed.reason} ${followed.item}`);
    for (const tool of [BONE, NECRO, 'Omen of the Blackblooded', LIGHT, 'Orb of Annulment', 'Omen of Sinistral Exaltation']) assert.ok(followed.tools.includes(tool), `${tool} is part of the method`);
    assert.ok(plan.expected <= followed.expected * (1 + 1e-9), `chance ${chance}: plan ${plan.expected.toFixed(1)}, method ${followed.expected.toFixed(1)}`);
    assert.ok(plan.tools.includes(BONE), 'the plan desecrates too');
    void life;
  }
});

test('bones and their omens are named as left out for lack of a price only for a craft that is after a desecrated modifier, and only those that could give it', () => {
  const E = createEngine();                                        // no price table: no bone and no omen has a price
  const desecrationTools = /Jawbone|Rib$|Collarbone|Cranium|Necromancy|Abyssal Echoes|Omen of Light|Omen of the (Liege|Sovereign|Blackblooded)/;
  const plain = E.solvePlan(ringCraft(E));
  assert.equal(plain.ok, true); assert.deepEqual([...plain.leftOut].filter(n => desecrationTools.test(n)), [], 'a craft without a desecrated modifier is not told about bones');
  const {C} = desRing(E, {desChance: 0.5}), after = E.solvePlan(C);
  assert.equal(after.ok, false); assert.equal(after.reason, 'no-certain-plan', 'without a priced bone the desecrated modifier cannot be had');
  const named = [...after.leftOut].filter(n => desecrationTools.test(n)).sort();
  assert.deepEqual(named, ['Ancient Collarbone', 'Omen of Abyssal Echoes', 'Omen of Dextral Necromancy', 'Omen of Light', 'Omen of the Blackblooded', 'Preserved Collarbone'],
    'the bones that fit an item of level 82 and a suffix of the lord Kurgal, with their omens; not the Gnawed bone, not the prefix omen');
});

test('two kinds of blocker of one group cannot be on the item together: a group that sits on both sides of a jewel', () => {
  // On an Emerald one group has a prefix and a suffix. The prefix is wanted; with the suffix on the item (in the
  // wanted one's way) neither the wanted prefix nor anything else of that group can be rolled, on either side.
  const E = engineFor('BUILTIN_LIKE'), emerald = baseNamed(E, 'Emerald');
  const group = (() => { const sides = {}; for (const m of emerald.mods) if (!m.des) for (const g of m.groups || []) (sides[g] = sides[g] || new Set()).add(m.type); return Object.keys(sides).find(g => sides[g].size > 1); })();
  assert.ok(group, 'a group with a prefix and a suffix');
  const prefix = emerald.mods.find(m => !m.des && m.type === 'prefix' && m.groups.includes(group)), suffix = emerald.mods.find(m => !m.des && m.type === 'suffix' && m.groups.includes(group));
  const C = Object.assign(E.planContext(emerald, [], [], [E.flatten(prefix, 0)], 82, 'normal', 'custom', {leftovers: true}), {league: 'challenge'}), M = E.solverModel(C), menu = E.craftMenu(C);
  const kinds = [...M.btypes.keys()].filter(k => M.btypes[k].groups.includes(group));
  assert.ok(kinds.length >= 2, 'a kind on each side'); for (const k of kinds) for (const q of kinds) assert.ok(M.clash[k].includes(q), 'each excludes the other');
  const blocked = {rarity: 'rare', mods: [E.sMod(suffix, 0)]}, s = E.solverPosition(M, blocked);
  for (const a of menu.filter(x => x.kind === 'exalt' && x.orb === 'exalt' && !x.two)) {
    const real = new Map(), mine = new Map();
    for (const o of E.craftOutcomes(C, blocked, a)) { assert.ok(!(o.added.groups || []).includes(group)); const k = E.solverKey(E.solverPosition(M, E.craftResultState(blocked, o))); real.set(k, (real.get(k) || 0) + o.p); }
    for (const [p, u] of E.solverOutcomes(M, s, a)) { const k = E.solverKey(u); mine.set(k, (mine.get(k) || 0) + p); }
    assert.deepEqual([...mine.keys()].sort(), [...real.keys()].sort(), E.solverStepText(a));
    for (const [k, p] of real) assert.ok(Math.abs(p - mine.get(k)) < 1e-12, `${E.solverStepText(a)}: ${p} against ${mine.get(k)}`);
  }
});

test('an item with an Unrevealed Desecrated modifier is never the finished item, and the modifier holds its slot', () => {
  // A ring that needs Life and may or may not get the desecrated suffix ("at least one of the two", Life a must).
  const E = engineFor('LIVE_LIKE'), ring = baseNamed(E, 'Ring'), life = E.flatten(ring.mods.find(m => m.name === LIFE && !m.des), 2);
  const optional = Object.assign(E.flatten(ring.mods.find(m => m.des && m.type === 'suffix' && m.faction === 'Kurgal'), 0), {must: false});
  const C = Object.assign(E.planContext(ring, [life], [], [optional], 82, 'rare', 'finish', {desChance: 0.5, atLeast: 1}), {league: 'challenge'}), M = E.solverModel(C);
  const start = E.craftStart(C), bone = E.craftMenu(C).find(a => a.kind === 'desecrate' && a.grade === 'Preserved' && a.side === 'suffix' && a.lord === 'Kurgal');
  assert.equal(E.solverDone(M, E.solverPosition(M, start)), true, 'the ring as it stands meets the goal');
  const hidden = E.craftResultState(start, E.craftOutcomes(C, start, bone)[0]), s = E.solverPosition(M, hidden);
  assert.equal(s.u, 1); assert.equal(E.solverDone(M, s), false, 'not with a modifier still to be revealed');
  assert.equal(E.context.solverCount(M, s, 'suffix'), 1); assert.equal(E.context.solverCount(M, s, 'prefix'), 1);
  // Revealed either way it is finished or not by what is on it: the wanted modifier may stay, the other has to go.
  const reveal = E.craftMenu(C).find(a => a.kind === 'reveal' && !a.echoes), [hit, miss] = E.craftOutcomes(C, hidden, reveal).map(o => E.solverPosition(M, E.craftResultState(hidden, o)));
  assert.equal(E.solverDone(M, hit), true); assert.equal(E.solverDone(M, miss), false);
  assert.equal(E.context.solverCount(M, miss, 'suffix'), 1);
});

test('the search uses only bones that can give the wanted modifier: not an Ancient bone for a modifier below level 40, however cheap', () => {
  const {setPrices} = require('./support/fixed-prices.cjs');
  // No desecrated modifier in today's data is below level 40, so the ring is made up: the same ring with the wanted
  // desecrated suffix at level 30. Ancient bones at a tenth of an Exalted Orb, Preserved ones at 3.
  const E = createEngine(); setPrices(E, {...MARKETS.CHEAP_OMENS, 'Ancient Collarbone': 0.1, 'Preserved Collarbone': 3, 'Gnawed Collarbone': 3});
  const ring = baseNamed(E, 'Ring'), des = ring.mods.find(m => m.des && m.type === 'suffix' && m.faction === 'Kurgal');
  const plan = base => { const flat = E.flatten(base.mods.find(m => m.id === des.id), 0), life = E.flatten(base.mods.find(m => m.name === LIFE && !m.des), 2);
    const C = Object.assign(E.planContext(base, [life], [], [flat], 82, 'rare', 'finish', {desChance: 0.5}), {league: 'challenge'}); return E.solvePlan(C); };
  const real = plan(ring), young = plan(Object.assign({}, ring, {mods: ring.mods.map(m => m === des ? Object.assign({}, m, {tiers: [Object.assign({}, m.tiers[0], {ilvl: 30})]}) : m)}));
  assert.ok(real.tools.includes('Ancient Collarbone') && !real.tools.includes('Preserved Collarbone'), 'at level 65 the cheap Ancient bone is the one to use');
  assert.equal(real.desecration.tryWith, 'Ancient Collarbone with Omen of Dextral Necromancy and Omen of the Blackblooded', 'and the try that is priced is the cheapest bone that fits');
  assert.ok(Math.abs(real.desecration.perTry - 4.1) < 1e-9, `${real.desecration.perTry}`);
  assert.ok(young.tools.includes('Preserved Collarbone') && !young.tools.includes('Ancient Collarbone'), 'at level 30 it cannot give the modifier');
  assert.ok(young.solution.menu.filter(a => a.kind === 'desecrate').every(a => a.grade !== 'Ancient'));
  assert.equal(young.desecration.tryWith, 'Preserved Collarbone with Omen of Dextral Necromancy and Omen of the Blackblooded');
  assert.ok(young.expected > real.expected);
});

test('a desecrated modifier on the starting item that has to go: the plan can take it off with Omen of Light, and nothing else is at risk', () => {
  const {setPrices} = require('./support/fixed-prices.cjs');
  // A Rare ring with Life and Fire Resistance to keep and a desecrated suffix nobody asked for.
  const solve = light => {
    const E = createEngine(); setPrices(E, {...MARKETS.LIVE_LIKE, 'Orb of Annulment': 10, [LIGHT]: light});
    const ring = baseNamed(E, 'Ring'), flat = (name, tier) => E.flatten(ring.mods.find(m => m.name === name && !m.des), tier);
    const unwanted = E.flatten(ring.mods.find(m => m.des && m.type === 'suffix' && m.faction === 'Kurgal'), 0);
    const C = Object.assign(E.planContext(ring, [flat(LIFE, 2), flat(FIRE, 2)], [unwanted], [], 82, 'rare', 'finish', {}), {league: 'challenge'});
    return {E, C, plan: E.solvePlan(C)};
  };
  const cheap = solve(2), dear = solve(100000);
  assert.equal(cheap.plan.ok, true);
  assert.ok(Math.abs(cheap.plan.expected - 12) < 1e-9, `one Orb of Annulment and one Omen of Light: ${cheap.plan.expected}`);
  assert.deepEqual([...cheap.plan.tools].sort(), ['Omen of Light', 'Orb of Annulment']);
  const step = cheap.plan.steps[0];
  assert.equal(step.step, 'Orb of Annulment with Omen of Light'); assert.deepEqual([...step.results].map(r => [r.chance, r.what, r.done]), [[1, 'removes the desecrated modifier', true]]);
  assert.equal(cheap.plan.desecration, null, 'no bone is in question');
  // With the omen out of reach the plan has to risk the two kept modifiers, and costs far more (or has no certain plan).
  assert.ok(!dear.plan.ok || (dear.plan.expected > 50 && !dear.plan.tools.includes('Omen of Light')), dear.plan.ok ? `${dear.plan.expected}` : dear.plan.reason);
  const sim = cheap.E.solverSimulate(cheap.C, cheap.plan.solution, 200, 3, GUARD);
  assert.equal(sim.allFinished, true); assert.ok(Math.abs(sim.mean - 12) < 1e-9);
});

test('a method given as a rule: the physical weapon, carried on to the desecrated suffix', () => {
  // The bought Magic mace of section 10 again, now with what players do next: once flat physical damage and Attack
  // Speed are there, desecrate a suffix with a Preserved Jawbone and the suffix Necromancy omen (and the lich omen,
  // which the item takes), reveal, and clear a miss with Omen of Light. Another mace on any other mishap. The chance
  // of a good reveal is typed as three in ten; other modifiers may stay.
  for (const price of [5, 60]) {
    const E = engineFor('CHEAP_OMENS'), mace = baseNamed(E, 'Two Hand Mace'), t = (name, tier) => E.flatten(mace.mods.find(m => m.name === name && !m.des), tier);
    const phys = t(MACE[0], 1), flat = t(MACE[1], 2), speed = t(MACE[3], 3), wanted = E.flatten(mace.mods.find(m => m.des && m.type === 'suffix' && m.faction), 0);
    const C = Object.assign(E.planContext(mace, [phys], [], [flat, speed, wanted], 79, 'magic', 'finish', {startPrice: price, leftovers: true, desChance: 0.3}), {league: 'challenge'});
    const plan = E.solvePlan(C); assert.equal(plan.ok, true, plan.reason);
    const method = (item, steps) => {
      const take = w => steps.find(x => w(x.step)), again = () => take(a => a.kind === 'rebuy');
      if (item.dead || !item.on.includes(phys.name)) return again();
      if (item.rarity === 'magic') return take(a => a.kind === 'essence_upgrade' && /Abrasion/.test(a.essence)) || again();
      if (!item.on.includes(flat.name)) return again();
      if (item.unrevealed) return take(a => a.kind === 'reveal' && !a.echoes);
      if (item.others.suffix.desecrated) return take(a => a.kind === 'annul' && a.side === 'des') || again();
      const suffixes = item.on.filter(n => n === speed.name || n === wanted.name).length + item.blockers.filter(b => b.side === 'suffix').reduce((n, b) => n + b.count, 0) + Object.values(item.others.suffix).reduce((n, x) => n + x, 0);
      if (!item.on.includes(speed.name)) return suffixes < 2 ? take(a => a.kind === 'exalt' && a.orb === 'exalt' && a.side === 'suffix' && !a.two) : again();   // keep a suffix slot for the bone
      return take(a => a.kind === 'desecrate' && a.grade === 'Preserved') || again();
    };
    const followed = E.solverFollow(plan.solution, method);
    assert.equal(followed.ok, true, `the method can be written with the steps the search knows: ${followed.reason} ${followed.item}`);
    for (const tool of ['Preserved Jawbone', NECRO, LIGHT, 'Greater Essence of Abrasion', AGAIN]) assert.ok(followed.tools.includes(tool), `${tool} is part of the method`);
    assert.ok(plan.expected <= followed.expected * (1 + 1e-9), `another mace at ${price} ex: plan ${plan.expected.toFixed(1)}, method ${followed.expected.toFixed(1)}`);
    assert.ok(plan.tools.includes('Preserved Jawbone') || plan.tools.includes('Ancient Jawbone') || plan.tools.includes('Gnawed Jawbone'), 'the plan desecrates too');
  }
});

test('a wanted modifier with two groups can have two blockers on the item at once, one of each group', () => {
  // Found by the random crafts above (seed 9473). Some desecrated modifiers belong to two groups ("Dexterity and
  // Intelligence"); no ordinary modifier does. An item can then carry a Dexterity modifier and an Intelligence
  // modifier, both in the wanted one's way. The solver knew one kind of blocker per wanted modifier and side, so
  // such an item was not in the plan ("position_not_in_plan"). A kind of blocker is now one group on one side.
  const E = engineFor('BUILTIN_LIKE'), ring = baseNamed(E, 'Ring'), raw = name => ring.mods.find(m => m.name === name && !m.des);
  const both = ring.mods.find(m => m.des && (m.groups || []).length === 2 && m.groups.includes('Dexterity') && m.groups.includes('Intelligence'));
  assert.ok(both, 'a desecrated ring modifier of the groups Dexterity and Intelligence'); assert.equal(both.type, 'suffix');
  const C = Object.assign(E.planContext(ring, [], [], [E.flatten(raw(LIFE), 3), E.flatten(both, 0)], 82, 'normal', 'custom', {desChance: 0.5, leftovers: true, basePrice: 5}), {league: 'challenge'});
  const M = E.solverModel(C), at = M.T.findIndex(t => t.des), kinds = [...M.btypes.keys()].filter(k => M.btypes[k].side === 'suffix' && !M.btypes[k].flag && M.btypes[k].mask.includes(at));
  assert.deepEqual(kinds.map(k => M.btypes[k].group).sort(), ['Dexterity', 'Intelligence'], 'two kinds of blocker on its side');
  assert.ok(kinds.every(k => M.clash[k].includes(k)) && !M.clash[kinds[0]].includes(kinds[1]), 'one of a kind at most, and the two kinds do not exclude each other');
  // An item with one of each: a position of its own, in the graph, with a step.
  const dex = E.sMod(raw('+# to Dexterity'), 3), int = E.sMod(raw('+# to Intelligence'), 3), life = E.sMod(raw(LIFE), 3);
  const two = E.solverPosition(M, {rarity: 'rare', mods: [life, dex, int]});
  assert.notEqual(two, 'dead'); assert.deepEqual(kinds.map(k => two.b[k]), [1, 1]);
  const plan = E.solvePlan(C), S = plan.solution; assert.equal(plan.ok, true);
  assert.ok(S.index.has(E.solverKey(two)), 'the plan knows the item');
  // With a Dexterity modifier on the item an Intelligence one can still be rolled, and the chances are the rules'.
  const one = {rarity: 'rare', mods: [life, dex]}, exalt = S.menu.find(a => a.kind === 'exalt' && a.orb === 'exalt' && a.side === 'suffix' && !a.two), real = new Map(), mine = new Map();
  for (const o of E.craftOutcomes(C, one, exalt)) { const k = E.solverKey(E.solverPosition(M, E.craftResultState(one, o))); real.set(k, (real.get(k) || 0) + o.p); }
  for (const [p, u] of E.solverOutcomes(M, E.solverPosition(M, one), exalt)) { const k = E.solverKey(u); mine.set(k, (mine.get(k) || 0) + p); }
  assert.ok(real.has(E.solverKey(two)) && real.get(E.solverKey(two)) > 0.01, 'the rules give the item with both');
  assert.deepEqual([...mine.keys()].sort(), [...real.keys()].sort());
  for (const [k, p] of real) assert.ok(Math.abs(p - mine.get(k)) < 1e-12, `${k}: ${p} against ${mine.get(k)}`);
  // And the craft plays out.
  const sim = E.solverSimulate(C, S, 400, 13, GUARD);
  assert.equal(sim.allFinished, true, JSON.stringify(sim.reasons)); assert.ok(agrees(plan.expected, sim), `solver ${plan.expected.toFixed(1)}, played out ${sim.mean.toFixed(1)} ± ${sim.standardError.toFixed(1)}`);
});

test('a crafted modifier of the starting item that has to go is none of the others a roll gives: with it on the item the last of them still comes, and what is of its group does not', () => {
  // It was counted among the others, as if it had taken one of them out of the pool. With two others left and one of them on the item the
  // search then knew no item with both, and a plan had no step for a real one: a shield of item level 52, one plan of 680.
  const craft = more => { const E = createEngine(), base = madeUpBase('Ring', [['p0', 'prefix', [[20, 100]]], ['p1', 'prefix', [[30, 100]]], ['p2', 'prefix', [[40, 100]]], ...more, ['s0', 'suffix', [[14, 100]]], ['s1', 'suffix', [[25, 100]]], ['W', 'prefix', [[60, 80]]], ['V', 'suffix', [[50, 60]]]]), flat = (id, x) => Object.assign(E.flatten(base.mods.find(m => m.id === id), 0), x || {});
    setPrices(E, {'Exalted Orb': 1, 'Chaos Orb': 2, 'Orb of Annulment': 5, 'Omen of Sinistral Annulment': 3, 'Omen of Whittling': 2, 'Fracturing Orb': 60}, {}); const C = Object.assign(E.planContext(base, [flat('V')], [flat('p0', {crafted: true}), flat('s0')], [flat('W')], 82, 'rare', 'finish', {leftovers: true, startPrice: 40}), {league: 'challenge'}); return {E, base, C, G: E.solverGraph(C)}; };
  const {E, base, C, G} = craft([]), at = (id, x) => E.sMod(base.mods.find(m => m.id === id), 0, x), rare = mods => ({rarity: 'rare', mods, corrupted: false, sanctified: false, mirrored: false}), made = at('p0', {crafted: true}), all = ['p1', 'p2', 's0', 's1', 'V', 'W'].map(id => at(id)); let steps = 0, last = 0;
  for (let mask = 0; mask < 64; mask++) for (const crafted of [true, false]) { const mods = [...(crafted ? [made] : []), ...all.filter((m, i) => mask >> i & 1)], st = rare(mods); if (E.simStateError(st, C.cap) || E.solverPosition(G.M, st) === 'dead') continue;
    for (const a of G.menu) if (['exalt', 'chaos', 'annul'].includes(a.kind) && a.removal !== 'whittle' && !a.two && stepAgainstRules(assert, E, C, G, st, a)) { steps++; if (crafted && a.kind === 'exalt' && mask % 4 === 1) last++; } }
  assert.ok(steps > 250 && last > 5, `${steps} steps, ${last} of them with the crafted one and one of the two others on the ring`);
  // An ordinary modifier of the crafted one's group (p3), and the same modifier as an ordinary one: neither comes while it is there.
  const x = craft([['p3', 'prefix', [[45, 100]], {groups: ['gp0']}]]), can = mods => { const s = x.E.solverPosition(x.G.M, rare(mods.map(([id, y]) => x.E.sMod(x.base.mods.find(m => m.id === id), 0, y)))), a = [...x.G.menu].find(y => y.kind === 'exalt' && y.side === 'any' && !y.minLvl && !y.two); return Object.fromEntries(x.E.solverOutcomes(x.G.M, s, a).map(([p, , why]) => [why, p])); };
  const beside = can([['p0', {crafted: true}], ['V']]), free = can([['V']]), key = Object.keys(free).find(k => /brings back mod p0/.test(k)); assert.ok(key && !(key in beside), JSON.stringify(beside)); assert.ok(Math.abs(beside['another prefix'] / beside['hits W T1'] - 200 / 80) < 1e-9, 'p1 and p2, not p3'); assert.ok(Math.abs(free['another prefix'] / free['hits W T1'] - 300 / 80) < 1e-9);
  // The shield itself: every result on real items is one that the plan foresees.
  const F = engineFor('LIVE_LIKE'), shield = Object.values(F.BASES).find(b => b.name === 'Shield (STR)'), of = (name, level, y) => { const m = shield.mods.find(z => z.name === name && !z.des && !z.essOnly && z.tiers.some(t => t.ilvl === level)); return Object.assign(F.flatten(m, m.tiers.findIndex(t => t.ilvl === level)), y || {}); };
  const D = Object.assign(F.planContext(shield, [of('+#% to Lightning Resistance', 37), of('+#% to Chaos Resistance', 30)], [of('#% increased Armour', 35, {crafted: true}), of('#% additional Physical Damage Reduction', 32)], [of('+# to Armour', 46), of('+# to maximum Life', 16)], 52, 'rare', 'finish', {leftovers: true, startPrice: 100}), {league: 'challenge'}), plan = F.solvePlan(D, {levels: false}); assert.equal(plan.ok, true, plan.reason);
  const seen = foreseen(assert, F, D, plan, {steps: 400, what: 'the shield'}); assert.ok(seen.items > 100, JSON.stringify(seen));
});
