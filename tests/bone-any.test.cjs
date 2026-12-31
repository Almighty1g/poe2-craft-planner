'use strict';
// The bone for any wanted modifier. The goal is the set of modifiers on the finished item, not how each came. With a typed chance for the reveal a bone may give
// whichever wanted modifier a reveal could offer; the search decides which one a reveal goes for, and when. An item holds one desecrated modifier, and a position says
// which wanted modifier that is (dz): Omen of Light takes exactly it, the Fracturing Orb passes over it, no second bone goes on.
//
// What the typed chance means with several of them missing is not known. The plan takes it for the chance of the one that rolls most often on its side, counts on each one's
// share of it by the roll weights (boneShare), and only for the one modifier that the reveal goes for. The lower limit has
// each of them offered with that chance in the way that is best for the player, and a bone without a Necromancy omen at the bone's own price on the side of the
// player's choice. Both are held here against the cheapest craft there is, on small made-up rings where the search's averages are exact.
const test = require('node:test'), assert = require('node:assert/strict');
const {createEngine} = require('../engine.cjs'), {setPrices} = require('./support/fixed-prices.cjs'), {madeUpBase} = require('./support/solver-kit.cjs'), {prng} = require('./support/random-crafts.cjs');
const {exactCraft, solveExact} = require('./support/exact-craft.cjs'), {exactRing} = require('./support/exact-rings.cjs');
const SHIFT = Number(process.env.POE2_CHECK_SEED || 0) * 1000003, plain = x => JSON.parse(JSON.stringify(x)), near = (a, b, what) => assert.ok(Math.abs(a / b - 1) < 1e-7, `${what || ''}: ${a} against ${b}`);
const SORTS = [{bone: 1, tiny: 1}, {bone: 1, tiny: 1, start: 1}, {bone: 1, small: 1, tiers: 1}, {bone: 1, tiny: 1, essences: 1}, {bone: 1, tiny: 1, fracture: 1, start: 1}, {bone: 1, tiny: 1, block: 1, tiers: 1}, {bone: 1, desecrate: 1, tiny: 1}, {bone: 1, tiny: 1, start: 1, essences: 1, tiers: 1},
  {bone: 1, small: 1, fracture: 1}, {bone: 1, tiny: 1, start: 1, block: 1}, {bone: 1, keen: 1, tiny: 1}, {bone: 1, keen: 1, tiny: 1, tiers: 1}, {bone: 1, keen: 1, tiny: 1, start: 1}];

// A ring with two prefixes and eight suffixes like each other, two wanted suffixes that hardly ever roll (an Exalted Orb is the unit of the prices, so it cannot be dear), and a modifier that only desecration gives (so that the ring takes bones).
// (Only the wanted ones are on the base, so that all other modifiers of a side are alike and the search's averages are exact.)
function ring(wants, opts, prices = {}, {weights = {}, have = []} = {}) {
  const E = createEngine(), has = id => wants.some(w => (typeof w === 'string' ? w : w[0]) === id); setPrices(E, {'Exalted Orb': 1000, 'Chaos Orb': 1000, 'Orb of Annulment': 2, 'Preserved Collarbone': 10, 'Omen of Dextral Necromancy': 5, 'Omen of Sinistral Necromancy': 5, 'Omen of Light': 3, ...prices}, {});
  const base = madeUpBase('Ring', [['p0', 'prefix', [[10, 100]]], ['p1', 'prefix', [[10, 100]]], ...[0, 1, 2, 3, 4, 5, 6, 7].map(i => ['s' + i, 'suffix', [[10, 1000]]]), ['W0', 'suffix', [[40, weights.W0 || 1]]], ...(has('W1') ? [['W1', 'suffix', [[45, weights.W1 || 1]]]] : []), ['D', 'prefix', [[60, 1]], {des: true, faction: null}]]), flat = (id, more) => Object.assign(E.flatten(base.mods.find(m => m.id === id), 0), more || {});
  return {E, base, flat, C: Object.assign(E.planContext(base, [flat('p0'), ...have.map(id => flat(id))], [], wants.map(w => typeof w === 'string' ? flat(w) : flat(...w)), 82, 'rare', 'finish', {leftovers: false, ...opts}), {league: 'challenge'})};
}

test('by hand: the typed chance is for the wanted modifier that rolls most often on its side; a rarer one has its share of it in the plan, and the typed chance in the limit', () => {
  // W0 rolls four times as often as W1 and is on the ring; W1 is to get. Typed: 25%. The plan counts on 25% / 4 for W1: V = 15 + (1 - q)(5 + V) with q = 1/16, so V = 315.
  const {E, C} = ring(['W1'], {desChance: 0.25}, {}, {weights: {W0: 4}, have: ['W0']}), plan = E.solvePlan(C); assert.equal(plan.ok, true, plan.reason); near(plan.expected, 315);
  assert.deepEqual(plain(C.targets.filter(t => /^W/.test(t.id)).map(t => [t.id, E.context.boneShare(C, t).share, E.context.boneShare(C, t).easiest])), [['W1', 0.25, 'W0 T1'], ['W0', 1, 'W0 T1']]);
  assert.deepEqual(plain(E.solverModel(C).des.cands.map(c => c.chance)).sort(), [0.0625, 0.25, 0.25]);      // (the prefix that stays is alone on its side)
  // The rules have the same number, and so the cheapest craft there is has: the search is exact here.
  const cost = more => { const T = exactCraft(E, C, {most: 4000, alike: id => /^s\d/.test(id) ? 's' : id, ...more}); assert.ok(!T.tooLarge); return solveExact(E, T).cost; }; near(cost({}), 315);
  // A lower limit keeps the typed chance for W1 as well, though it is the only one that can come: with the Necromancy omen 75, with the bone alone on the side of the player's choice 55.
  near(cost({offers: 'apart'}), 75); assert.ok(cost({offers: 'apart', bare: 'even'}) >= 55 * (1 - 1e-9)); near(plan.least, 55 * (1 - 1e-9), 'the limit'); assert.equal(plan.provenCheapest, false);
  // What the plan says: the name, the chance it counts on, whose chance was typed, and that it is an assumption. The one that is on the ring and stays is not named as what the bone can give.
  const said = / The plan counts on the bone offering “W1 T1” 6\.25% of the time: you typed 25% for your most common mod \(“W0 T1”\), and “W1 T1” rolls 4 times less often\. That a reveal follows the roll weights is the planner's assumption, not confirmed in game; it is the careful one\./;
  assert.match(plan.desecration.note, said); assert.deepEqual(plain(plan.desecration.any), ['W1 T1']); assert.deepEqual(plain(plan.desecration.counts), [{name: 'W1 T1', side: 'suffix', chance: 0.0625, times: 4, easiest: 'W0 T1'}]);
  const note = [...plan.caveats].find(c => /^A bone for any wanted mod:/.test(c)); assert.match(note, said); assert.match(note, /a reveal can give “W1 T1” here/); assert.doesNotMatch(note, /“W0 T1” or|“p0 T1”/);
  assert.match(plan.desecration.tryWith, /Sinistral Necromancy|Dextral Necromancy/); near(plan.desecration.perTry, 15);
  // The same ring with equal weights: nothing is scaled and nothing is said of it. With the bone kept for W1 the number is W1's own.
  const even = ring(['W1'], {desChance: 0.25}, {}, {have: ['W0']}), p2 = even.E.solvePlan(even.C); near(p2.expected, 75); assert.doesNotMatch(p2.desecration.note, /counts on the bone offering/);
  const kept = ring([['W1', {bone: true}]], {desChance: 0.25}, {}, {weights: {W0: 4}, have: ['W0']}), p3 = kept.E.solvePlan(kept.C); near(p3.expected, 75); assert.doesNotMatch(p3.desecration.note, /counts on the bone offering/);
});

test('by hand: the yardstick. What the chance would be if a reveal drew its three offers like ordinary rolls; it is shown and changes no cost', () => {
  // Nine suffixes that roll alike, the wanted one among them: three different ones of nine, so it is among them one time in three; with a second look 1 - (2/3)^2 = 5/9.
  // (An Ancient bone asks for level 40 and above. No other suffix has such a tier, so each comes at its highest one, as for an orb with a minimum level: the same figure.)
  const {E, C} = ring(['W0'], {desChance: 0.25}, {}, {weights: {W0: 1000}}), X = E.context, W0 = C.targets.find(t => t.id === 'W0'), y = X.boneYardstick(C, W0, 0); near(y.chance, 1 / 3); near(y.echoes, 5 / 9);
  const plan = E.solvePlan(C), [yard] = plain(plan.boneYard); assert.deepEqual([plan.boneYard.length, yard.name, yard.side], [1, 'W0 T1', 'suffix']); near(yard.chance, 1 / 3); near(yard.echoes, 5 / 9); near(yard.ancient, 1 / 3);
  // The typed chance against it: 25% is three quarters of what the roll weights suggest. The plan's cost is by the typed chance all the same: 75 ex, as on the ring where the suffix hardly ever rolls.
  const [s] = plain(plan.desecration.suggest); assert.deepEqual([plan.desecration.suggest.length, s.side, s.name], [1, 'suffix', 'W0 T1']); near(s.yardstick, 1 / 3); near(s.times, 0.75); near(plan.expected, 75);
  // By weight, one after the other: the wanted suffix weighs 1 against eight of 1000. First draw 1/8001; second (8000/8001)(1/7001); third (8000/8001)(7000/7001)(1/6001).
  const rare = ring(['W0'], {desChance: 0.25}), by = 1 / 8001 + 8000 / 8001 / 7001 + 8000 / 8001 * 7000 / 7001 / 6001; near(rare.E.context.boneYardstick(rare.C, rare.C.targets.find(t => t.id === 'W0'), 0).chance, by);
  // Without a typed chance the yardstick is there as well, for the line that says what a bone could give. A modifier that only desecration gives has none, and then nothing has.
  const none = ring(['W0'], {}, {'Chaos Orb': 1}, {weights: {W0: 1000}}), p0 = none.E.solvePlan(none.C); near(p0.boneYard[0].chance, 1 / 3); assert.equal(p0.desecration, null);
  const only = ring(['W0', 'D'], {desChance: 0.25}), p1 = only.E.solvePlan(only.C); assert.equal(p1.ok, true, p1.reason); assert.equal(p1.boneYard, undefined); assert.equal(only.E.context.boneYardstick(only.C, only.C.desTargets[0], 0), null);
});

test('by hand: the typed chance can be for an Ancient bone. Then the plan uses that bone, and a bone that nothing was typed for offers nothing', () => {
  // Preserved Collarbone 10 ex, Ancient Collarbone 30 ex, the omen 5, a miss 5. The wanted suffix has level 40, so an Ancient bone can offer it.
  const PRICES = {'Ancient Collarbone': 30}, usual = ring(['W0'], {desChance: 0.25}, PRICES), p0 = usual.E.solvePlan(usual.C); near(p0.expected, 75); assert.ok(p0.tools.includes('Preserved Collarbone') && !p0.tools.includes('Ancient Collarbone'));
  // For an Ancient bone: V = 35 + 0.75 (5 + V) = 155. The plan says which bone the number is for, and the try that is priced is the Ancient one.
  const {E, C} = ring(['W0'], {desChance: 0.25, desFor: 'ancient'}, PRICES), plan = E.solvePlan(C); assert.equal(C.desFor, 'ancient'); near(plan.expected, 155); assert.ok(plan.tools.includes('Ancient Collarbone') && !plan.tools.includes('Preserved Collarbone'));
  assert.equal(plan.desecration.chanceFor, 'ancient'); near(plan.desecration.perTry, 35); assert.ok([...plan.caveats].some(c => /^The chance you typed is for an Ancient bone, which only offers modifiers of level 40 and above\. Nothing was typed for another bone, so the plan uses none\./.test(c)));
  // The rules: after a Preserved bone the reveal offers nothing that is wanted; after an Ancient one it does, with the typed chance. The cheapest craft there is costs the same.
  const X = E.context, step = (kind, ok) => E.craftMenu(C).find(a => a.kind === kind && ok(a)), hidden = bone => E.craftResultState(E.craftStart(C), E.craftOutcomes(C, E.craftStart(C), step('desecrate', a => a.bone === bone && a.side === 'suffix' && !a.lord))[0]), reveal = step('reveal', a => !a.echoes);
  assert.deepEqual(plain(E.craftOutcomes(C, hidden('Preserved Collarbone'), reveal).map(o => [o.p, o.added.id])), [[1, 'desecrated:other']]); assert.deepEqual(plain(E.craftOutcomes(C, hidden('Ancient Collarbone'), reveal).map(o => o.p).sort()), [0.25, 0.75]);
  const T = exactCraft(E, C, {most: 4000, alike: id => /^s\d/.test(id) ? 's' : id}); near(solveExact(E, T).cost, 155);
  // Without a price for the Ancient bone there is no bone to plan with, and the plan has none.
  const none = ring(['W0'], {desChance: 0.25, desFor: 'ancient'}, {'Chaos Orb': 1}), p2 = none.E.solvePlan(none.C); assert.equal(p2.ok, true, p2.reason); assert.ok(!p2.tools.some(n => /Collarbone/.test(n)));
  // No typed chance: the choice means nothing.
  assert.equal(ring(['W0'], {desFor: 'ancient'}).C.desFor, null);
});

test('by hand: one wanted suffix from the bone; what the plan costs, and the limit with the bone alone', () => {
  // The bone with the Necromancy omen 15 ex, the reveal offers the suffix one time in four, and a miss costs an Annulment with Omen of Light, 5 ex: V = 15 + 0.75 (5 + V) = 75.
  const {E, C} = ring(['W0'], {desChance: 0.25}), plan = E.solvePlan(C); assert.equal(plan.ok, true, plan.reason); near(plan.expected, 75); assert.deepEqual([...plan.steps].slice(0, 2).map(s => s.kind), ['desecrate', 'reveal']);
  // A bone without the omen costs 10 ex. No text says which side it takes, so the plan never uses it; the limit has it on the side of the player's choice: (10 + 0.75 x 5) / 0.25 = 55.
  assert.deepEqual([plan.provenCheapest, plan.boneOpen], [false, true]); near(plan.least, 55 * (1 - 1e-9), 'the limit');
  // The item that has the suffix from an orb is finished as well: it is the same wish.
  const M = E.solverModel(C), done = st => E.solverDone(M, E.solverPosition(M, st)), start = E.craftStart(C), W = C.base.mods.find(m => m.id === 'W0');
  assert.deepEqual([done(start), done({...start, mods: start.mods.concat(E.sMod(W, 0))}), done({...start, mods: start.mods.concat(E.sMod(W, 0, {des: true}))})], [false, true, true]);
});

test('by hand: two wanted suffixes missing, one of them is enough. The plan counts on the typed chance once, the limit on each of them', () => {
  // (The kept prefix is one of the wanted modifiers, so two of the three are enough.) The plan: the reveal goes for one of the two, 25%: 75 ex as before. The step names which.
  const {E, C} = ring(['W0', 'W1'], {desChance: 0.25, atLeast: 2}), plan = E.solvePlan(C); assert.equal(plan.ok, true, plan.reason); near(plan.expected, 75);
  const reveal = [...plan.steps].find(s => s.kind === 'reveal'); assert.match(reveal.step, /^reveal at the Well of Souls, for (W0|W1)/); assert.equal(E.solverModel(C).des.cands.length, 3);      // (the kept prefix as well: were it lost, a bone could bring it back)
  // The limit: each is offered with 25%, never both at once, so one of them with 50%; and the bone alone at 10 ex: (10 + 0.5 x 5) / 0.5 = 25.
  assert.equal(plan.provenCheapest, false); near(plan.least, 25 * (1 - 1e-9), 'the limit');
  // The cheapest craft by the rules is the plan; with the offers apart it is (15 + 0.5 x 5) / 0.5 = 35; the bone alone on a side that the game picks is no better here (half of them go to the prefixes and have to come off again), so the limit's 25 is the best case and no more.
  const cost = more => { const T = exactCraft(E, C, {most: 4000, alike: id => /^s\d/.test(id) ? 's' : id, ...more}); assert.ok(!T.tooLarge); return solveExact(E, T).cost; };
  near(cost({}), 75); near(cost({offers: 'apart'}), 35); near(cost({offers: 'apart', bare: 'even'}), 35);
  // What the plan says of it.
  const note = [...plan.caveats].find(c => /^A bone for any wanted mod:/.test(c)); assert.match(note, /a reveal can give “.*” or “.*” here, as a desecrated mod\. .* the number you typed is for the one of them that rolls most often on its side\. The plan counts on one mod per reveal, the one that the step names\. If the reveal offers another mod you want, take it and paste your item: the plan goes on from there\./);
  // The bone kept for one of them: only that one is a step of the reveal, the other counts when it comes by itself, and the plan is not called the cheapest for that reason too.
  const kept = ring([['W0', {bone: true}], 'W1'], {desChance: 0.25, atLeast: 2}), p2 = kept.E.solvePlan(kept.C); near(p2.expected, 75); assert.deepEqual(plain(kept.E.boneCandidates(kept.C).map(t => t.id)), ['W0']);
  // The bone kept for one that no reveal can offer on this item (its tier is above the item's level): then the bone is for nothing. It is not quietly used for the other one.
  { const low = ring([['W1', {bone: true}], 'W0'], {desChance: 0.25, atLeast: 2}), C42 = Object.assign({}, low.C, {itemLvl: 42}); assert.deepEqual(plain(low.E.boneCandidates(low.C).map(t => t.id)), ['W1']); assert.deepEqual(plain(low.E.boneCandidates(C42).map(t => t.id)), []); assert.deepEqual(plain(low.E.boneLeftOut(C42).map(x => x.why)), ['kept', 'kept']); }
  assert.deepEqual(plain(p2.boneOut), ['W1', 'p0'].map(id => ({name: kept.C.targets.find(t => t.id === id).name, why: 'kept'})));      // (the kept prefix too: were it lost, a bone could have brought it back) assert.deepEqual([p2.provenCheapest, p2.least], [false, null]); assert.ok([...p2.caveats].some(c => /^Not taken from a bone in this plan: .*you kept the bone for another mod/.test(c)));
});

// Issue 45. A reveal has three offers. With four wanted suffixes that a bone may give, each at a typed chance of 100%, the plan took its reveal to be certain: bone and omen, 15 ex, and done.
// No three offers hold four mods every time. The chances of those that can come are cut to what three offers hold (craft-engine.js, revealChances): three in four each.
test('by hand: four wanted suffixes at a typed chance of 100% are three in four each, for a reveal has three offers; the search and the rules agree, with Omen of Abyssal Echoes too', () => {
  const made = (wants, opts, prices = {}, have = []) => { const E = createEngine(); setPrices(E, {'Exalted Orb': 1000, 'Chaos Orb': 1000, 'Orb of Annulment': 2, 'Preserved Collarbone': 10, 'Omen of Dextral Necromancy': 5, 'Omen of Sinistral Necromancy': 5, 'Omen of Light': 3, ...prices}, {});
    const base = madeUpBase('Ring', [['p0', 'prefix', [[10, 100]]], ['p1', 'prefix', [[10, 100]]], ...[0, 1, 2, 3, 4, 5, 6, 7].map(i => ['s' + i, 'suffix', [[10, 1000]]]), ...[0, 1, 2, 3].map(i => ['W' + i, 'suffix', [[40, 1]]]), ['D', 'prefix', [[60, 1]], {des: true, faction: null}]]), flat = id => E.flatten(base.mods.find(m => m.id === id), 0);
    return {E, base, C: Object.assign(E.planContext(base, [flat('p0'), ...have.map(flat)], [], wants.map(flat), 82, 'rare', 'finish', {leftovers: false, ...opts}), {league: 'challenge'})}; };
  const cost = (E, C) => { const T = exactCraft(E, C, {most: 6000, alike: id => /^s\d/.test(id) ? 's' : id}); assert.ok(!T.tooLarge); return solveExact(E, T).cost; }, ALL = ['W0', 'W1', 'W2', 'W3'];
  // The kept prefix and any one of the four: the bone and its omen, 15 ex, then the reveal for one of them. It comes three times in four; a miss costs 5 ex to clear. V = 15 + (5 + V) / 4: 65/3.
  const {E, C} = made(ALL, {desChance: 1, atLeast: 2}), plan = E.solvePlan(C); assert.equal(plan.ok, true, plan.reason); near(plan.expected, 65 / 3); near(cost(E, C), 65 / 3, 'by the rules');
  const reveal = [...plan.steps].find(s => s.kind === 'reveal'); assert.deepEqual(plain(reveal.results.map(r => [Math.round(r.chance * 1e9) / 1e9, /not asked for/.test(r.what)])).sort(), [[0.25, true], [0.75, false]]);
  // The plan says what it counted on, and why.
  assert.match(plan.desecration.note, / A reveal offers three mods, so it can't offer all 4 of your suffixes that often\. On an item that can still get every one of them, the plan counts on 75% for the most common one, and less for the others in step\./);
  assert.deepEqual(plain(plan.desecration.crowded), [{side: 'suffix', names: ALL.map(id => C.targets.find(t => t.id === id).name), chance: 0.75}]);
  // With the omen for a second look at 1 ex: 15 in 16. V = 16 + (5 + V) / 16.
  const two = made(ALL, {desChance: 1, atLeast: 2}, {'Omen of Abyssal Echoes': 1}), p2 = two.E.solvePlan(two.C); near(p2.expected, (16 + 5 / 16) / (15 / 16)); near(cost(two.E, two.C), (16 + 5 / 16) / (15 / 16), 'by the rules, with the omen');
  // Three of them, or the fourth on the ring already: three offers hold three mods, and each is certain. With three nothing is said of it. With the fourth on the ring it is, for
  // that one could come from a bone too if it were lost: on such an item four can come.
  for (const [wants, have, need] of [[['W0', 'W1', 'W2'], [], 2], [['W0', 'W1', 'W2'], ['W3'], 3]]) { const x = made(wants, {desChance: 1, atLeast: need}, {}, have), p = x.E.solvePlan(x.C); near(p.expected, 15, wants.join()); near(cost(x.E, x.C), 15);
    assert.equal(/three mods/.test(p.desecration.note), have.length > 0); assert.equal(!!p.desecration.crowded, have.length > 0); }
  // A typed 90% is more than three offers hold as well (3.6): three in four. A typed 50% is not (2), and is left as it is: V = 15 + (5 + V) / 2.
  { const x = made(ALL, {desChance: 0.9, atLeast: 2}), p = x.E.solvePlan(x.C); near(p.expected, 65 / 3); near(cost(x.E, x.C), 65 / 3); }
  { const x = made(ALL, {desChance: 0.5, atLeast: 2}), p = x.E.solvePlan(x.C); near(p.expected, 35); near(cost(x.E, x.C), 35); assert.equal(p.desecration.crowded, undefined); }
  // No lower limit is above the plan: a limit keeps the typed chance for each of them, never two at once.
  assert.ok(plan.least <= plan.expected * (1 + 1e-9), `${plan.least} against ${plan.expected}`);
  // Played out by the rules, the plan costs what it says.
  const sim = E.solverSimulate(C, plan.solution, 4000, 7, {maxMs: 60000}); assert.equal(sim.completed, sim.trials); assert.ok(Math.abs(sim.mean - plan.expected) < 4 * sim.standardError + 1e-9, `${plan.expected} against ${sim.mean} ± ${sim.standardError}`);
});

test('without a typed chance: no bone, a whole plan and a whole cost for every wanted modifier, and the plan names what a bone could give', () => {
  const {E, C} = ring(['W0'], {}, {'Chaos Orb': 1}), plan = E.solvePlan(C); assert.equal(plan.ok, true, plan.reason); assert.ok(!plan.conditional); assert.equal(plan.desecration, null); assert.ok(!plan.tools.includes('Preserved Collarbone'));
  assert.deepEqual(plain(plan.boneUntyped), [C.targets.find(t => t.id === 'W0').name]); const T = exactCraft(E, C, {most: 4000, alike: id => /^s\d/.test(id) ? 's' : id}); near(plan.expected, solveExact(E, T).cost);
  // With the chance typed the same craft is cheaper, and never dearer: every step without the bone is still there.
  const typed = ring(['W0'], {desChance: 0.25}, {'Chaos Orb': 1}), p = typed.E.solvePlan(typed.C); assert.ok(p.expected <= plan.expected * (1 + 1e-9)); assert.equal(p.boneUntyped, undefined);
  // A modifier that only desecration gives is tied to the bone: with it wanted no other modifier comes from one, and without a chance the plan leaves it out and says so.
  const tied = ring(['W0', 'D'], {desChance: 0.25}); assert.deepEqual(plain(tied.E.boneCandidates(tied.C).map(t => t.id)), ['D']); const open = ring(['W0', 'D'], {}, {'Chaos Orb': 1}), p3 = open.E.solvePlan(open.C); assert.equal(p3.conditional, true); assert.equal(p3.desecration.inPlan, false);
});

test('the search costs what the cheapest craft costs, on made-up rings where a bone may give any wanted modifier', t => {
  const R = prng(8128 + SHIFT), tally = {rings: 0, bone: 0, several: 0, started: 0}; for (let k = 0; tally.rings < 70; k++) {
    const x = exactRing(R, {nowhittle: 1, ...SORTS[k % SORTS.length]}); if (!x) continue; const {E, C, alike, what} = x, T = exactCraft(E, C, {alike, most: 2500}); if (T.tooLarge) continue; solveExact(E, T);
    const G = E.context.solverGraph(C, {levels: false}), S = E.solverSolve(G, null, {}), cost = S.certain ? S.expected : Infinity; if (cost === Infinity && T.cost === Infinity) continue; tally.rings++; assert.ok(Math.abs(cost / T.cost - 1) < 1e-9, `${what}: ${cost}, the cheapest craft ${T.cost}`);
    if (E.context.solverPlanMenu(S).some(a => a.kind === 'desecrate')) tally.bone++; if (G.M.des && G.M.des.cands.length > 1) tally.several++; if (C.start.mods.some(m => m.des)) tally.started++;
  }
  t.diagnostic(JSON.stringify(tally)); assert.ok(tally.bone >= 15 && tally.several >= 15 && tally.started >= 3, JSON.stringify(tally));
});

// The cheapest craft in the best case for the player: each wanted modifier offered with the typed chance and never two at once, and the bone alone as a step.
const best = (E, C, alike) => { const T = exactCraft(E, C, {alike, most: 2500, offers: 'apart', bare: 'even'}); return T.tooLarge ? null : solveExact(E, T).cost; };
test('neither limit is above the cheapest craft in the best case for the player, with Omen of Whittling and without', t => {
  const R = prng(496 + SHIFT), tally = {rings: 0, omen: 0, several: 0, tight: 0, share: 0}; for (let k = 0; tally.rings < 40; k++) {
    const x = exactRing(R, {...(k % 2 ? {nowhittle: 1} : {}), ...SORTS[k % SORTS.length]}); if (!x) continue; const {E, C, alike, what} = x, X = E.context, G = E.solverGraph(X.solverContext(C, {}), {}), P = E.solverSolve(G, null, {}); if (!P.certain || !G.M.des) continue;
    const cost = best(E, C, alike); if (cost == null) continue; const B = X.solverWhittleBound(G, P, {}), L = G.whittles.length ? X.solverLimit(G, P, {}) : {least: null}; assert.ok(B, what); tally.rings++; if (G.whittles.length) tally.omen++; if (G.M.des.cands.length > 1) tally.several++;
    for (const [name, v] of [['without levels', B.least], ['with levels', L.least]]) if (v != null) assert.ok(v <= cost * (1 + 1e-8), `${what}: the limit ${name} ${v}, the cheapest craft ${cost}`);
    const most = Math.max(B.least, L.least || 0); tally.share += most / cost; if (most >= cost * (1 - 1e-6)) tally.tight++;
  }
  tally.share = Math.round(1000 * tally.share / tally.rings) / 10; t.diagnostic(JSON.stringify(tally)); assert.ok(tally.omen >= 10 && tally.several >= 8 && tally.tight >= 10, JSON.stringify(tally));
});

test('the check finds a limit that leaves either out: one without the offers apart, and one without the bone alone, is above the cheapest craft on some ring', () => {
  const R = prng(28 + SHIFT), found = {apart: 0, bare: 0}; for (let k = 0; k < 400 && !(found.apart && found.bare); k++) {
    const x = exactRing(R, {nowhittle: 1, bone: 1, tiny: 1, ...(k % 2 ? {keen: 1} : {omens: 1}), start: k % 4 > 1}); if (!x) continue; const {E, C, alike} = x, X = E.context, G = E.solverGraph(X.solverContext(C, {}), {}), P = E.solverSolve(G, null, {}); if (!P.certain || !G.M.des) continue; const cost = best(E, C, alike); if (cost == null) continue;
    const real = {apart: X.solverRevealReadings, bare: X.solverBareBone}; assert.ok(X.solverWhittleBound(G, P, {}).least <= cost * (1 + 1e-8));
    for (const [name, fn] of [['apart', 'solverRevealReadings'], ['bare', 'solverBareBone']]) { X[fn] = () => []; const B = X.solverWhittleBound(G, P, {}); X[fn] = real[name]; if (B && B.least > cost * (1 + 1e-6)) found[name]++; }
  }
  assert.ok(found.apart > 0 && found.bare > 0, JSON.stringify(found));
});
