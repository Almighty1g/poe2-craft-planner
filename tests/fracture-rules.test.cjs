'use strict';
// Mods that have to be fractured, held against a second opinion: tests/support/own-rules.cjs lists every item of a small craft and every step on it by the rules alone (the README's and
// the comments' words, none of the planner's functions), and works out the least cost. The plan has to cost just that, its steps have to cost what it says when they are taken by those
// rules, and the two have to read every item alike: finished or not, lost or not.
const test = require('node:test'), assert = require('node:assert/strict');
const {priced} = require('./support/page-kit.cjs'), {SHIFT, createEngine} = require('./support/solver-kit.cjs'), {prng, pick} = require('./support/random-crafts.cjs');
const {rulesCraft, bothAnswers, realMods} = require('./support/own-rules.cjs');

const mod = (id, tiers = [[1, 100]], more) => ({id, side: id[0] === 'p' ? 'prefix' : 'suffix', tiers, ...more}), FOUR = ['p0', 'p1', 's0', 's1'].map(id => mod(id));
const near = (a, b, within = 1e-7) => a === b || Math.abs(a / b - 1) < within;

test('the second opinion alone: three crafts whose cost follows by hand', () => {
  // All four mods wanted, one of them fractured: the Orb of Alchemy brings all four, the Fracturing Orb locks the right one in one try of four. 4 (1 + 10) + 3 x 7.
  assert.ok(near(rulesCraft({mods: FOUR, level: 80, wants: [{id: 'p0', tier: 0, lock: true}, {id: 'p1', tier: 0}, {id: 's0', tier: 0}, {id: 's1', tier: 0}], prices: {'Orb of Alchemy': 1, 'Fracturing Orb': 10}, basePrice: 7}).cost, 65, 1e-12));
  // Only that one wanted and nothing else: three Annulments at 2 after the lock, which cannot take the fractured mod.
  assert.ok(near(rulesCraft({mods: FOUR, level: 80, wants: [{id: 'p0', tier: 0, lock: true}], prices: {'Orb of Alchemy': 1, 'Fracturing Orb': 10, 'Orb of Annulment': 2}, basePrice: 7}).cost, 71, 1e-12));
  // On the item already, with the three others: four orbs on average, and three more items like it at 20.
  const kept = {mods: FOUR, level: 80, keep: [{id: 'p0', ti: 0, lock: true}, {id: 'p1', ti: 0}, {id: 's0', ti: 0}, {id: 's1', ti: 0}], prices: {'Fracturing Orb': 10}};
  assert.ok(near(rulesCraft({...kept, startPrice: 20}).cost, 100, 1e-12)); assert.equal(rulesCraft(kept).cost, Infinity, 'without a price for another item no way is sure to end');
});

// A small ring, drawn. The mods that nobody asks for are alike in everything, so that counting them (which is all the search does) loses nothing.
function drawn(seed) {
  const R = prng(seed * 7919 + 13 + SHIFT), level = pick(R, [80, 80, 80, 60, 30, 30]), jewel = R() < 0.15, wantIds = ['p0', ...(R() < 0.6 ? ['s0'] : []), ...(R() < 0.3 ? [pick(R, ['p1', 's1'])] : [])];
  const mods = [...Array(2 + Math.floor(R() * 2))].map((_, i) => mod('p' + i)).concat([...Array(2 + Math.floor(R() * 2))].map((_, i) => mod('s' + i)));
  for (const m of mods) if (wantIds.includes(m.id)) m.tiers = pick(R, [[[1, 100]], [[1, 100]], [[20, 40], [1, 100]], [[45, 30], [1, 100]], [[70, 25], [10, 100]]]);
  // (a wanted mod that an essence gives as well, or that only an essence gives)
  const blocker = R() < 0.25;
  const prices = {'Fracturing Orb': pick(R, [2, 10, 40]), 'Orb of Annulment': pick(R, [1, 6, 220]), 'Chaos Orb': pick(R, [0.6, 2, 9]), ...(R() < 0.7 ? {'Orb of Alchemy': 1} : {}), ...(R() < 0.3 ? {'Orb of Augmentation': 0.3} : {}),
    ...(R() < 0.25 ? {'Omen of Dextral Annulment': 2, 'Omen of Sinistral Annulment': 2} : {}), ...(R() < 0.15 ? {'Omen of Sinistral Exaltation': 1, 'Omen of Dextral Exaltation': 1} : {})};
  if (R() < 0.3) { const which = pick(R, wantIds), m = mods.find(x => x.id === which); m.ess = [{n: 'Essence of the Body', kind: pick(R, ['u', 'r']), ti: 0}]; prices['Essence of the Body'] = pick(R, [1, 4, 12]); if (R() < 0.4) { m.essOnly = true; m.tiers = m.tiers.map(t => [t[0], 0]); } }
  const wants = wantIds.map(id => { const m = mods.find(x => x.id === id), ok = m.tiers.map((t, i) => i).filter(i => m.tiers[i][0] <= level); return {id, tier: m.essOnly ? 0 : pick(R, ok)}; });
  const marks = R() < 0.45, two = marks && wants.length > 1 && R() < 0.6; wants[0].lock = true; if (two) wants[1].lock = true; else if (wants.length > 1 && R() < 0.15) { wants[0].lock = false; wants[1].lock = true; }
  // (A mod of the group of one that has to be fractured, which is in its way. Not of a pick that the goal can do without: see the last test.)
  if (blocker) { const of = pick(R, wants.filter(w => w.lock)).id; mods.push(mod(of[0] + 'b', [[1, pick(R, [50, 100])]], {groups: ['g' + of]})); }
  if (marks) Object.assign(prices, jewel ? {'Raw Bloodstone': pick(R, [1, 3])} : level <= 35 ? (R() < 0.5 ? {'Sanguar Oil': pick(R, [2, 5]), 'Vermilion Gold': 3} : R() < 0.5 ? {'Sanguar Oil': 2} : {'Vermilion Gold': pick(R, [1, 3])}) : level <= 64 ? {'Vermilion Gold': pick(R, [1, 3])} : R() < 0.7 ? {'Auric Gold': pick(R, [1, 3, 8])} : {'Eternal Gold': 4});
  const leftovers = R() < 0.5, atLeast = wants.length > 2 && R() < 0.5 ? 2 : null; if (atLeast != null && R() < 0.5) wants.find(w => !w.lock).must = true;
  const spec = {mods, level, wants, prices, leftovers, ...(atLeast != null ? {atLeast} : {}), ...(jewel ? {jewel: true} : {})};
  if (R() < 0.55) return Object.assign(spec, {basePrice: pick(R, [1, 7, 30])});
  // An item to begin with: some wanted mods on it (the one to be fractured not fractured yet, or fractured already, or another one fractured), a worse tier of one, and others to remove.
  const magic = R() < 0.25, keep = [], remove = [], on = new Set(), room = magic ? {prefix: 1, suffix: 1} : {prefix: jewel ? 2 : 3, suffix: jewel ? 2 : 3};
  const put = (list, x) => { const m = mods.find(y => y.id === x.id), g = (m.groups || ['g' + m.id])[0]; if (on.has(g) || room[m.side] < 1 || m.tiers[x.ti][0] > level) return false; on.add(g); room[m.side]--; list.push(m.essOnly ? {...x, crafted: true} : x); return true; };
  for (const w of wants.slice()) if (R() < 0.6) { if (R() < 0.2 && mods.find(m => m.id === w.id).tiers.length > w.tier + 1) put(remove, {id: w.id, ti: w.tier + 1});
    else if (put(keep, {id: w.id, ti: w.tier, lock: !!w.lock, fractured: !magic && R() < (w.lock ? 0.2 : 0.15), ...(atLeast != null && !w.lock && R() < 0.4 ? {must: false} : {})})) wants.splice(wants.indexOf(w), 1); }
  for (const m of mods) if (!wantIds.includes(m.id) && R() < 0.45) put(remove, {id: m.id, ti: 0}); if (!keep.length && !remove.length) put(remove, {id: mods.find(m => !wantIds.includes(m.id)).id, ti: 0});
  if (!wants.length && !remove.length && !keep.some(k => k.lock && !k.fractured)) return null;
  return Object.assign(spec, {keep, remove, ...(magic ? {rarity: 'magic'} : {}), ...(R() < 0.5 ? {startPrice: pick(R, [5, 20, 60])} : {}), ...(R() < 0.5 ? {basePrice: pick(R, [1, 7, 30])} : {})});
}

test('small rings and jewels drawn at random: the plan is the cheapest way by the rules alone, costs what it says, and no item is read otherwise', t => {
  const tally = {plans: 0, marks: 0, orb: 0, essence: 0, items: 0, kept: 0, two: 0, proven: 0, limits: 0, refused: 0, unsure: 0}; let far = 0, most = 0;
  for (let n = 1; n <= 150 && tally.plans < 100; n++) {
    const spec = drawn(n); if (!spec) continue; const E = priced(spec.prices), r = bothAnswers(E, spec, {solver: {simple: false}}), what = `craft ${n}: ${JSON.stringify(spec)}`; if (r.tooLarge) continue; const p = r.plan;
    assert.deepEqual(r.unlike, [], what);
    if (!p.ok) {
      // No plan: then no way is sure to end by the rules either, with the marks where the search puts them. What is refused for good is not something that the rules can do, wherever a mark goes.
      assert.ok(['impossible-goal', 'no-certain-plan'].includes(p.reason), `${what}: ${p.reason} ${p.detail}`); if (p.reason === 'no-certain-plan') { tally.unsure++; assert.equal(r.least, Infinity, what); }
      else { tally.refused++; if (!/price/.test(p.detail)) assert.equal(r.full, Infinity, `${what}: refused (${p.detail}), and the rules finish it`); } continue; }
    tally.plans++; tally.items += r.O.N; most = Math.max(most, r.O.N); const kinds = new Set(p.steps.map(s => s.kind)); if (kinds.has('mark')) tally.marks++; if (kinds.has('fracture')) tally.orb++; if (kinds.has('essence_upgrade') || kinds.has('essence_replace')) tally.essence++; if (spec.keep) tally.kept++; if ((spec.wants.concat(spec.keep || [])).filter(w => w.lock).length > 1) tally.two++;
    assert.ok(near(p.expected, r.least), `${what}: the plan costs ${p.expected}, and the least by the rules is ${r.least}`); far = Math.max(far, Math.abs(p.expected / r.least - 1));
    assert.ok(r.real.cost != null && near(r.real.cost, p.expected), `${what}: the plan says ${p.expected}, and its steps cost ${r.real.cost} by the rules (${r.real.stuck || ''})`);
    // "No plan is cheaper", and a lower limit, hold with a Forgemark on any mod as well (which the search does not try).
    if (p.provenCheapest) { tally.proven++; assert.ok(p.expected <= r.full * (1 + 1e-6), `${what}: called the cheapest at ${p.expected}, and the rules have ${r.full}`); }
    for (const least of [p.least, r.proved && r.proved.least]) if (least != null) { tally.limits++; assert.ok(least <= r.full * (1 + 1e-6), `${what}: a lower limit of ${least}, and the rules have ${r.full}`); }
  }
  t.diagnostic(`${JSON.stringify(tally)}; ${far.toExponential(1)} off at most; ${most} items at most`);
  assert.ok(tally.plans >= 90 && tally.marks >= 20 && tally.orb >= 40 && tally.essence >= 8 && tally.kept >= 25 && tally.two >= 5 && tally.proven >= 40 && tally.limits >= 40 && tally.unsure >= 5, JSON.stringify(tally));
});

test('real bases where they have the fewest mods (item level 1, with Forgemarks): the plan\'s number is what its steps cost to within a few percent, and no way is much cheaper', t => {
  // On a real base the mods that nobody asks for are not alike, and the search only counts them. With two prefixes and five suffixes, or three and six, that is where it shows most.
  const E0 = createEngine(), tools = {Wand: 'Crimson Iron', Staff: 'Crimson Iron', Focus: 'Scarlet Hide'}; let n = 0, low = 1, high = 1, dear = 1;
  for (let seed = 1; seed <= 12; seed++) {
    const R = prng(seed * 6007 + 3 + SHIFT), real = pick(R, Object.keys(tools)), mods = realMods(E0, real, 1), wants = [];
    for (let tries = 0, want = 1 + Math.floor(R() * 2); tries < 20 && wants.length < want; tries++) { const m = pick(R, mods); if (!wants.some(w => w.id === m.id || mods.find(x => x.id === w.id).groups.some(g => m.groups.includes(g)))) wants.push({id: m.id, tier: m.tiers.findIndex(x => x[0] <= 1 && x[1] > 0)}); }
    wants[0].lock = true; const spec = {real, mods, level: 1, wants, prices: {'Fracturing Orb': pick(R, [5, 20]), 'Orb of Annulment': pick(R, [2, 20]), 'Chaos Orb': pick(R, [0.6, 3]), 'Orb of Alchemy': 0.5, 'Orb of Augmentation': 0.3, [tools[real]]: pick(R, [2, 4])}, basePrice: pick(R, [1, 5]), leftovers: R() < 0.6};
    const r = bothAnswers(priced(spec.prices), spec, {most: 40000}), what = `${real}, ${wants.map(w => mods.find(m => m.id === w.id).name).join(' + ')}`; if (r.tooLarge) continue; assert.equal(r.plan.ok, true, what); assert.deepEqual(r.unlike, [], what); n++;
    const number = r.plan.expected / r.real.cost, more = r.real.cost / r.least; low = Math.min(low, number); high = Math.max(high, number); dear = Math.max(dear, more);
    assert.ok(number > 0.94 && number < 1.03, `${what}: the plan says ${r.plan.expected}, and its steps cost ${r.real.cost}`); assert.ok(more < 1.1, `${what}: the plan costs ${r.real.cost}, and the least is ${r.least}`);
  }
  t.diagnostic(`${n} crafts; the plan's number is ${low.toFixed(4)} to ${high.toFixed(4)} times what its steps cost; the plan costs up to ${dear.toFixed(4)} times the least`); assert.ok(n >= 10);
});

// Open, and older than the mods that have to be fractured: a fractured mod that is in the way of a pick which the goal can do without. The search calls such an item lost (solverPosition: any
// fractured mod in a wanted one's way ends the craft), though "at least N of these" is still in reach, or met. It errs on the dear side: the plan starts over where it could go on.
test('a fractured mod in the way of a pick that is not needed does not end the craft', {todo: 'the search gives such an item up: it has no place for "this pick can never come"'}, () => {
  const mods = ['p0', 'p1', 'p2', 's0', 's1', 's2'].map(id => mod(id)).concat([mod('pb', [[1, 100]], {groups: ['gp1']})]);
  const spec = {mods, level: 80, wants: [{id: 'p0', tier: 0, lock: true}, {id: 's0', tier: 0, lock: true}, {id: 'p1', tier: 0}], prices: {'Fracturing Orb': 2, 'Orb of Annulment': 220, 'Chaos Orb': 2, 'Orb of Alchemy': 1, 'Auric Gold': 3}, leftovers: true, atLeast: 2, basePrice: 7};
  const r = bothAnswers(priced(spec.prices), spec); assert.deepEqual(r.unlike, []);
});
