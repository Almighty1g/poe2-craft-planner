'use strict';
// Quality on rings and amulets: the catalysts as the last step of a craft, and a wanted modifier that is asked for by value
// ("+120 or more to maximum Life"). What is the game's own text and what is not confirmed is said in craft-engine.js (CATALYSTS).
const test = require('node:test'), assert = require('node:assert/strict');
const {createEngine, planItem} = require('../engine.cjs');
const checker = require('./checker/rules.cjs'), bridge = require('./checker/bridge.cjs'), order = require('./checker/order.cjs');
const {prng, pick} = require('./support/random-crafts.cjs');
const {market, MARKETS} = require('./support/markets.cjs');
const {page, priced} = require('./support/page-kit.cjs');
const {asker, pasteAlong} = require('./support/paste-along.cjs'), {itemText} = require('./support/item-text.cjs');

const SHIFT = Number(process.env.POE2_CHECK_SEED || 0) * 1000003;
// The live-like market of the solver's tests; a catalyst has a price only where a test names one.
const engine = (extra = {}) => { const E = createEngine(); market(E, 'LIVE_LIKE'); for (const [n, p] of Object.entries(extra)) { E.PRICES.byName[n] = p; E.PRICES.meta[n] = {source: 'manual', ts: 0}; } return E; };
const named = (E, name) => Object.values(E.BASES).find(b => b.name === name), mod = (base, name) => base.mods.find(m => m.name === name && !m.des && !m.essOnly && !m.blood && !m.tree);
const craft = (E, base, {keep = [], remove = [], want = [], level = 82, rarity = 'normal', ...opts}) => Object.assign(E.planContext(base, keep, remove, want, level, rarity, rarity === 'normal' ? 'custom' : 'finish', opts), {league: 'challenge'});
const item = (rarity, mods, more) => Object.assign({rarity, mods, corrupted: false, sanctified: false, mirrored: false}, more || {});
const LIFE = '+# to maximum Life', MANA = '+# to maximum Mana', COLD = '+#% to Cold Resistance', FIRE = '+#% to Fire Resistance', SPELL = '+# to Level of all Spell Skills';
const FLESH = 'Flesh Catalyst', SIBILANT = 'Sibilant Catalyst', BREACH = 'LocalMaximumQuality';
const plain = x => JSON.parse(JSON.stringify(x)), near = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps * Math.max(1, Math.abs(a), Math.abs(b));
// A ring from a fresh base that wants Life by value; other modifiers may stay.
const lifeRing = (E, min, more = {}) => { const ring = named(E, 'Ring'); return craft(E, ring, {want: [E.wantValue(mod(ring, LIFE), min)], leftovers: true, basePrice: 1, ...more}); };
// The amulet that wants "+4 to Level of all Spell Skills": no tier has it, the best one has +3, and 40% quality makes that 4.
const spellAmulet = (E, breach = true, more = {}) => { const amulet = named(E, 'Amulet'), max = amulet.mods.find(m => (m.groups || []).includes(BREACH));
  return craft(E, amulet, {want: [E.wantValue(mod(amulet, SPELL), 4)].concat(breach ? [Object.assign(E.flatten(max, 0), {must: true})] : []), leftovers: true, basePrice: 5, ...more}); };

test('the thirteen catalysts: one kind of modifier each, on rings and amulets only; the engine\'s table and the checker\'s agree', () => {
  const E = engine(), mine = Object.fromEntries(Object.entries(E.CATALYSTS).map(([tag, name]) => [name, tag]));
  assert.equal(Object.keys(mine).length, 13); assert.deepEqual(plain(mine), checker.CATALYSTS);
  for (const base of Object.values(E.BASES)) assert.equal(E.takesCatalysts(base), checker.takesCatalysts(base), base.name);
  assert.deepEqual(Object.values(E.BASES).filter(b => E.takesCatalysts(b)).map(b => b.name).sort(), ['Amulet', 'Ring']);
  // The kinds are the modifiers' own tags: Life is a life modifier, the skill levels of spells are caster ones. A modifier without such
  // a tag gets nothing from any catalyst (the levels of Projectile skills, by the client's table of tags).
  const ring = named(E, 'Ring'), amulet = named(E, 'Amulet'), kinds = Object.keys(E.CATALYSTS), kindsOf = m => m.tags.filter(t => kinds.includes(t));
  assert.deepEqual(plain([kindsOf(mod(ring, LIFE)), kindsOf(mod(amulet, SPELL)), kindsOf(mod(ring, COLD)), kindsOf(mod(amulet, '+# to Level of all Projectile Skills'))]), [['life'], ['caster'], ['cold'], []]);
  // Every kind is of use to some modifier of a ring or an amulet.
  for (const kind of kinds) assert.ok([ring, amulet].some(b => b.mods.some(m => !m.des && m.tags.includes(kind))), kind);
});

test('what quality does to a value: 1% larger for each 1%, rounded down; a value is asked for by the lowest roll of a tier', () => {
  const E = engine(), ring = named(E, 'Ring'), amulet = named(E, 'Amulet'), life = mod(ring, LIFE), spell = mod(amulet, SPELL);
  assert.deepEqual(plain(life.tiers.map((t, i) => E.tierFloor(life, i))), [120, 100, 80, 60, 40, 30, 20, 10]); assert.deepEqual(plain(spell.tiers.map((t, i) => E.tierFloor(spell, i))), [3, 2, 1]);
  assert.equal(E.tierFloor(mod(ring, 'Adds # to # Physical Damage to Attacks'), 0), null, 'two numbers: not asked for by value');
  assert.deepEqual([E.withQuality(80, 20), E.withQuality(100, 20), E.withQuality(99, 20), E.withQuality(3, 20), E.withQuality(3, 40), E.withQuality(2, 40), E.withQuality(60, 0)], [96, 120, 118, 3, 4, 2, 60]);
  // The wanted modifier: at the lowest tier that always has the value; when none has, at the best one, marked.
  const want = E.wantValue(life, 96); assert.deepEqual([want.tierIdx, want.minValue, want.name, !!want.valueNeedsQuality], [1, 96, '+96 or more to maximum Life', false]);
  assert.deepEqual([E.wantValue(life, 100).tierIdx, E.wantValue(life, 101).tierIdx, E.wantValue(life, 10).tierIdx], [1, 0, 7]);
  const high = E.wantValue(life, 135); assert.deepEqual([high.tierIdx, high.valueNeedsQuality], [0, true]);
  // What the craft makes of it: the kind of catalyst, how much quality, how many catalysts are counted, and per wanted modifier the lowest
  // tier that is good enough without the quality (strict) and with it (loose).
  const of = (C, t) => { const q = E.craftQuality(C); return q && {tag: q.tag, tool: q.tool, percent: q.percent, count: q.count, ...q.tiers.get(t.id + '|' + t.type)}; };
  assert.deepEqual(plain(of(lifeRing(E, 96), life)), {tag: 'life', tool: FLESH, percent: 20, count: 20, strict: 1, loose: 2});
  assert.deepEqual(plain(of(lifeRing(E, 100), life)), {tag: null, tool: null, percent: 20, count: 20, strict: 1, loose: 1}, '20% makes 80 no more than 96: no tier is saved');
  assert.deepEqual(plain(of(lifeRing(E, 135), life)), {tag: 'life', tool: FLESH, percent: 20, count: 20, strict: -1, loose: 0});
  assert.deepEqual(plain(of(lifeRing(E, 145), life)), {tag: null, tool: null, percent: 20, count: 20, strict: -1, loose: -1}, '120 x 1.2 = 144');
  assert.deepEqual(plain(of(Object.assign(lifeRing(E, 96), {qualityTag: 'mana'}), life)), {tag: 'mana', tool: 'Neural Catalyst', percent: 20, count: 20, strict: 1, loose: 1}, 'a catalyst of another kind does nothing for Life');
  // "+20% to Maximum Quality" (Essence of the Breach) as a must of the craft: 40%.
  assert.deepEqual(plain(of(spellAmulet(E), spell)), {tag: 'caster', tool: SIBILANT, percent: 40, count: 40, strict: -1, loose: 0});
  assert.deepEqual(plain(of(spellAmulet(E, false), spell)), {tag: null, tool: null, percent: 20, count: 20, strict: -1, loose: -1}, '3 x 1.2 = 3.6');
  // (Wanted but no must: the finished amulet may be without it, so only 20% can be counted on.)
  const maybe = craft(E, amulet, {want: [E.wantValue(spell, 4), Object.assign(E.flatten(amulet.mods.find(m => (m.groups || []).includes(BREACH)), 0), {must: false}), E.flatten(mod(amulet, LIFE), 5)], atLeast: 2, leftovers: true, basePrice: 5});
  assert.equal(E.craftQuality(maybe).percent, 20);
  // Two values asked for, one that only the quality gives and one that it merely makes easier: the catalyst is the one that is needed.
  const two = craft(E, ring, {want: [E.wantValue(mod(ring, MANA), E.withQuality(E.tierFloor(mod(ring, MANA), 3), 20)), E.wantValue(life, 135)], leftovers: true, basePrice: 1}), q2 = E.craftQuality(two);
  assert.deepEqual([q2.tag, q2.tiers.get(life.id + '|prefix').loose, q2.tiers.get(mod(ring, MANA).id + '|prefix').loose === q2.tiers.get(mod(ring, MANA).id + '|prefix').strict], ['life', 0, true]);
  assert.equal(E.craftQuality(Object.assign(craft(E, ring, {want: [E.wantValue(mod(ring, MANA), E.withQuality(E.tierFloor(mod(ring, MANA), 3), 20))], leftovers: true, basePrice: 1}), {})).tag, 'mana');
  // No craft without a value asked for has anything to do with quality, and a belt takes no catalyst.
  assert.equal(E.craftQuality(craft(E, ring, {want: [E.flatten(life, 2)], basePrice: 1})), null);
  const belt = named(E, 'Belt'); assert.equal(E.craftQuality(craft(E, belt, {want: [E.wantValue(mod(belt, LIFE), 96)], basePrice: 1})).tag, null);
});

test('the catalysts as a step of the rules: a ring or amulet, up to the most quality the item takes, and nothing after them', () => {
  const E = engine({[FLESH]: 0.05, [SIBILANT]: 1}), ring = named(E, 'Ring'), C = lifeRing(E, 96, {startPrice: 9}), menu = E.craftMenu(C), steps = menu.filter(a => a.kind === 'quality');
  assert.deepEqual(plain(steps), [{kind: 'quality', tag: 'life', to: 20, tool: FLESH, ledger: {['cat:' + FLESH]: 20}}]); const [a] = steps;
  const on = [E.sMod(mod(ring, LIFE), 2), E.sMod(mod(ring, COLD), 3)], st = item('rare', on);
  assert.equal(E.craftRefusal(C, st, a), null); const outs = E.craftOutcomes(C, st, a);
  assert.deepEqual(plain(outs), [{p: 1, rarity: 'rare', removed: null, added: null, fractured: null, quality: {tag: 'life', pct: 20}}]);
  const after = E.craftResultState(st, outs[0]); assert.deepEqual([plain(after.quality), after.mods.length, after.rarity], [{tag: 'life', pct: 20}, 2, 'rare']); assert.equal(st.quality, undefined, 'the item passed in is not changed');
  // Any rarity takes them; a corrupted item does not.
  for (const rarity of ['normal', 'magic']) assert.equal(E.craftRefusal(C, item(rarity, rarity === 'magic' ? [on[0]] : []), a), null, rarity);
  assert.equal(E.craftRefusal(C, item('rare', on, {corrupted: true}), a), 'item_cannot_be_modified');
  // After them: the same catalysts again are refused, and so is every other step but giving the item up.
  assert.equal(E.craftRefusal(C, after, a), 'quality_already_there');
  const others = menu.filter(x => x.kind !== 'quality' && x.kind !== 'roll'), refusals = new Set(others.map(x => x.kind === 'restart' || x.kind === 'rebuy' ? `${x.kind}: ${E.craftRefusal(C, after, x)}` : E.craftRefusal(C, after, x)));
  assert.deepEqual([...refusals].sort(), ['quality_is_last', 'rebuy: null', 'restart: null']); assert.ok(others.length > 40);
  assert.deepEqual(plain(E.legalCraftActions(C, after).map(x => x.kind).sort()), ['rebuy', 'restart']);
  assert.throws(() => E.craftOutcomes(C, after, menu.find(x => x.kind === 'exalt' && x.side === 'any' && x.minLvl === 0 && !x.two)), /whether another step leaves it on the item is not documented/);
  // Starting over leaves the quality behind.
  for (const kind of ['restart', 'rebuy']) { const x = menu.find(y => y.kind === kind), next = E.craftResultState(after, E.craftOutcomes(C, after, x)[0]); assert.equal(next.quality, undefined, kind); }
  // A catalyst that is not the craft's, or not this kind's.
  assert.equal(E.craftRefusal(C, st, {...a, tool: 'Neural Catalyst'}), 'catalyst_not_for_item'); assert.equal(E.craftRefusal(C, st, {...a, tag: 'nothing'}), 'catalyst_not_for_item');
  // 40% needs "+20% to Maximum Quality" on the item.
  const amulet = named(E, 'Amulet'), A = spellAmulet(E), [b] = E.craftMenu(A).filter(x => x.kind === 'quality'), max = amulet.mods.find(m => (m.groups || []).includes(BREACH)), three = E.sMod(mod(amulet, SPELL), 0);
  assert.deepEqual(plain(b), {kind: 'quality', tag: 'caster', to: 40, tool: SIBILANT, ledger: {['cat:' + SIBILANT]: 40}});
  assert.equal(E.craftRefusal(A, item('rare', [three]), b), 'quality_above_maximum');
  const both = item('rare', [three, E.sMod(max, 0, {crafted: true, fractured: true})]); assert.equal(E.craftRefusal(A, both, b), null); assert.deepEqual(plain(E.craftOutcomes(A, both, b)[0].quality), {tag: 'caster', pct: 40});
  // A belt has no such step, and the ring's is refused on it.
  const belt = named(E, 'Belt'); assert.equal(E.craftRefusal(craft(E, belt, {want: [E.wantValue(mod(belt, LIFE), 96)], basePrice: 1}), item('rare', [E.sMod(mod(belt, LIFE), 2)]), a), 'catalyst_not_for_item'); assert.equal(E.craftMenu(craft(E, belt, {want: [E.wantValue(mod(belt, LIFE), 96)], basePrice: 1})).filter(x => x.kind === 'quality').length, 0);
});

test('engine and checker say the same about the catalysts on random rings and amulets, and about every step on an item with quality', () => {
  const E = engine({[FLESH]: 0.05, [SIBILANT]: 1}), R = prng(SHIFT + 31), seen = {}; let compared = 0;
  for (let n = 0; n < 240; n++) {
    const amulet = R() < 0.4, base = named(E, amulet ? 'Amulet' : 'Ring'), C = amulet ? spellAmulet(E, R() < 0.7, {startPrice: 4}) : lifeRing(E, pick(R, [96, 135]), {startPrice: 4, basePrice: R() < 0.5 ? 1 : null});
    // A random legal item of the base, sometimes with the modifier that raises the most quality, sometimes with quality on it already.
    const mods = [], groups = new Set(), room = {prefix: 3, suffix: 3}, pool = base.mods.filter(m => !m.des && (!m.essOnly && !m.blood && !m.tree || (m.groups || []).includes(BREACH)));
    for (let k = 0, want = Math.floor(R() * 7); k < 40 && mods.length < want; k++) { const m = pick(R, pool); if (room[m.type] <= 0 || m.groups.some(g => groups.has(g)) || (m.essOnly && mods.some(x => x.crafted))) continue;
      m.groups.forEach(g => groups.add(g)); room[m.type]--; mods.push(E.sMod(m, Math.floor(R() * m.tiers.length), m.essOnly ? {crafted: true, fractured: true} : undefined)); }
    const rarity = mods.length ? 'rare' : pick(R, ['normal', 'rare']), kind = amulet ? 'caster' : 'life', quality = R() < 0.4 ? {tag: R() < 0.8 ? kind : 'mana', pct: pick(R, [5, 20, 40])} : null;
    const st = item(rarity, mods, {...(quality ? {quality} : {}), corrupted: R() < 0.05}); if (E.simStateError(st, 3)) continue;
    for (const a of E.craftMenu(C)) {
      if (a.kind === 'roll' || a.kind !== 'quality' && !quality) continue;      // (the other steps on items without quality have their own test)
      const c = bridge.compareAction(E, C, st, a); compared++;
      assert.ok(c.agree, `${base.name} ${rarity} [${mods.map(m => m.name).join(' | ')}] quality ${JSON.stringify(quality)}: ${a.kind} ${JSON.stringify(a.ledger)}: ${JSON.stringify(c)}`);
      if (c.engineReason === 'tool_unavailable_in_league') continue;      // (an omen that only Standard has)
      const key = a.kind === 'quality' ? `catalysts: ${c.engineReason || 'allowed'}` : a.kind === 'restart' || a.kind === 'rebuy' ? `${a.kind}: ${c.engineReason || 'allowed'}` : `another step: ${c.engineReason}`; seen[key] = (seen[key] || 0) + 1;
    }
  }
  // Every case came up: allowed, more than the item takes, there already, a corrupted item; and after the catalysts only giving the item up.
  for (const k of ['catalysts: allowed', 'catalysts: quality_above_maximum', 'catalysts: quality_already_there', 'catalysts: item_cannot_be_modified', 'another step: quality_is_last', 'restart: allowed', 'rebuy: allowed']) assert.ok(seen[k] > 0, `${k}: ${JSON.stringify(seen)}`);
  assert.deepEqual(Object.keys(seen).filter(k => /^another step/.test(k)).sort(), ['another step: item_cannot_be_modified', 'another step: quality_is_last']); assert.ok(compared > 2000);
  // The checker's own words for the two things nobody has documented.
  const ring = named(E, 'Ring'), C = lifeRing(E, 96), has = bridge.itemOf(E, C, item('rare', [E.sMod(mod(ring, LIFE), 2)], {quality: {tag: 'life', pct: 20}}));
  assert.equal(checker.use(has, ['Exalted Orb']).rule, 'step-on-item-with-quality'); assert.ok(checker.use(has, ['Exalted Orb']).unsettled);
  assert.deepEqual(checker.use(bridge.itemOf(E, C, item('rare', [E.sMod(mod(ring, LIFE), 2)])), [FLESH]).assumed, ['how many catalysts it takes is not known']);
});

test('QU1 of the order table: catalysts and then another step is not settled; the other way round both are allowed', () => {
  const E = engine({[FLESH]: 0.05}), ring = named(E, 'Ring'), C = lifeRing(E, 96), start = bridge.itemOf(E, C, item('rare', [E.sMod(mod(ring, LIFE), 2)]));
  const mana = mod(ring, MANA), exalt = {tools: ['Exalted Orb'], removed: null, added: {id: mana.id, tier: 3}, fractured: null}, catalysts = {tools: [FLESH], removed: null, added: null, fractured: null, quality: 20};
  assert.equal(order.replay(start, [exalt, catalysts]).ok, true);
  const swapped = order.swapped(start, [exalt, catalysts], 0); assert.deepEqual([swapped.kind, swapped.rule], ['illegal', 'step-on-item-with-quality']);
  const explained = order.explains(order.labels(start, exalt), order.labels(start, catalysts), 'illegal').map(e => e.id); assert.deepEqual(explained, ['QU1']);
  // The engine says the same: after the catalysts the orb is refused.
  const a = E.craftMenu(C).find(x => x.kind === 'quality'), orb = E.craftMenu(C).find(x => x.kind === 'exalt' && x.side === 'any' && x.minLvl === 0 && !x.two), st = item('rare', [E.sMod(mod(ring, LIFE), 2)]);
  assert.equal(E.craftRefusal(C, st, orb), null); assert.equal(E.craftRefusal(C, E.craftResultState(st, E.craftOutcomes(C, st, a)[0]), orb), 'quality_is_last');
});

test('a ring that wants Life by value: with cheap catalysts a worse tier and the catalysts at the end; with dear ones the tier that has the value', () => {
  const plan = (price, min = 96, more) => { const E = engine(price == null ? {} : {[FLESH]: price}), C = lifeRing(E, min, more); return {E, C, plan: E.solvePlan(C, {maxMs: 0})}; };
  const none = plan(null), cheap = plan(0.05), dear = plan(2), life = mod(named(none.E, 'Ring'), LIFE);
  // The same craft by tiers: "T2 or better" is what the value means without quality, "T3 or better" what it means with free catalysts.
  const byTier = ti => { const E = engine(), ring = named(E, 'Ring'); return E.solvePlan(craft(E, ring, {want: [E.flatten(mod(ring, LIFE), ti)], leftovers: true, basePrice: 1}), {maxMs: 0}).expected; };
  const strict = byTier(1), loose = byTier(2);
  assert.ok(loose < strict * 0.8, `${loose} against ${strict}`);
  // Without a price for the catalyst: the plan of the tier, and the catalyst is named as left out.
  assert.ok(near(none.plan.expected, strict)); assert.equal(none.plan.quality, null); assert.ok(none.plan.leftOut.includes(FLESH));
  // Dear catalysts (40 ex for the twenty): never used, the same cost, and the plan says that they were in the search.
  assert.ok(near(dear.plan.expected, strict)); assert.deepEqual(plain(dear.plan.quality), {tag: 'life', tool: FLESH, percent: 20, count: 20, used: false}); assert.ok(!dear.plan.tools.includes(FLESH));
  // Cheap ones (1 ex for the twenty): used, and the cost lies between the two.
  assert.deepEqual(plain(cheap.plan.quality), {tag: 'life', tool: FLESH, percent: 20, count: 20, used: true}); assert.ok(cheap.plan.tools.includes(FLESH));
  assert.ok(cheap.plan.expected > loose && cheap.plan.expected < loose + 1 + 1e-9 && cheap.plan.expected < strict, `${loose} < ${cheap.plan.expected} < ${strict}`);
  assert.ok(cheap.plan.provenCheapest && none.plan.provenCheapest);
  // Free catalysts: exactly the craft "T3 or better". (A step that costs nothing does not break the search.)
  const free = plan(0); assert.ok(near(free.plan.expected, loose, 1e-6), `${free.plan.expected} against ${loose}`);
  // How often the catalysts are needed, and what that costs: the plan's own count times their price is part of its cost.
  const count = cheap.plan.expectedCounts[FLESH]; assert.ok(count > 0 && count <= 20 && count % 1 !== 0, `${count} catalysts on average: twenty, in the crafts that end on the worse tier`);
  // Played out on full items with the rule functions.
  const sim = cheap.E.solverSimulate(cheap.C, cheap.plan.solution, 3000, SHIFT + 5, {maxMs: 60000}); assert.ok(sim.allFinished, JSON.stringify(sim.reasons));
  assert.ok(Math.abs(sim.mean - cheap.plan.expected) <= 4 * sim.standardError + 0.02 * cheap.plan.expected, `${sim.mean} +- ${sim.standardError} against ${cheap.plan.expected}`);
  assert.ok(Math.abs(sim.counts['cat:' + FLESH] - count) < 1.5, `${sim.counts['cat:' + FLESH]} catalysts on average, ${count} by the plan`);
  // A value that only the quality gives: no plan without a price for the catalysts, and the answer names them; with one, a plan that always uses them.
  const high = plan(null, 135).plan; assert.deepEqual([high.ok, high.reason, high.detail, plain(high.leftOut)], [false, 'impossible-goal', 'needs_quality_without_a_price', [FLESH]]);
  const made = plan(0.05, 135); assert.ok(made.plan.ok && near(made.plan.expectedCounts[FLESH], 20), `${made.plan.expectedCounts[FLESH]}`); assert.ok(near(made.plan.expected, byTier(0) + 1, 1e-6), 'the craft "T1" and twenty catalysts');
  // Out of reach with any quality the item takes.
  const never = plan(0.05, 145).plan; assert.deepEqual([never.ok, never.reason, never.detail], [false, 'impossible-goal', 'value_out_of_reach']);
  void life;
});

test('the catalysts come last: on an item that has everything but the quality, and no step of a plan follows them', () => {
  const E = engine({[FLESH]: 0.05}), ring = named(E, 'Ring'), life = mod(ring, LIFE), cold = mod(ring, COLD);
  // Life by value and a Cold Resistance, nothing else may stay.
  const C = craft(E, ring, {want: [E.wantValue(life, 96), E.flatten(cold, 5)], leftovers: false, basePrice: 1}), plan = E.solvePlan(C, {maxMs: 0}), S = plan.solution, M = S.M;
  assert.ok(plan.ok && plan.quality.used);
  let steps = 0, done = 0;
  S.states.forEach((s, i) => { const a = S.choice[i]; if (s === 'dead') return;
    if (s.q) { done++; assert.ok(S.done[i] && !a, 'an item with the quality on it is finished'); assert.ok(s.nq, 'and it needed the quality'); }
    if (!a || S.menu[a.m].kind !== 'quality') return; steps++;
    // The item is finished but for the quality: every wanted modifier on it, nothing else, and the Life at the tier that needs it.
    assert.ok(s.t.every(x => x === 1) && s.nq === 1 && !s.q && s.r !== 'normal' && s.j.prefix + s.j.suffix === 0 && s.b.every(x => x === 0), E.solverDescribe(M, s));
    assert.equal(a.to.length, 1); assert.ok(S.done[a.to[0]] && S.states[a.to[0]].q === 1);
  });
  assert.ok(steps > 0 && done > 0);
  // The search offers the step nowhere else: not on an item that has the value without quality, not on one that still lacks something.
  const quality = S.menu.find(a => a.kind === 'quality'), at = (lifeTier, withCold, extra) => E.solverPosition(M, item('rare', [E.sMod(life, lifeTier)].concat(withCold ? [E.sMod(cold, 5)] : [], extra ? [E.sMod(mod(ring, MANA), 3)] : [])));
  assert.equal(E.solverOutcomes(M, at(1, true), quality), null, 'T2 has the value'); assert.ok(E.solverDone(M, at(1, true)));
  assert.equal(E.solverOutcomes(M, at(2, false), quality), null, 'the Cold Resistance is missing'); assert.equal(E.solverOutcomes(M, at(2, true, true), quality), null, 'another modifier is still on it');
  assert.ok(!E.solverDone(M, at(2, true)), 'T3 is not finished without the quality'); assert.equal(E.solverOutcomes(M, at(2, true), quality).length, 1);
  assert.equal(E.solverOutcomes(M, at(3, true), quality), null, 'T4 does not have the value with the quality either');
  // A removal that takes the Life takes its note along: what is left is the ring with the Cold Resistance alone. (From a planted mistake.)
  const annul = S.menu.find(x => x.kind === 'annul' && x.side === 'any'), left = E.solverOutcomes(M, at(2, true), annul).map(([, u]) => E.solverKey(u)).sort();
  assert.deepEqual(plain(left), [E.solverKey(E.solverPosition(M, item('rare', [E.sMod(cold, 5)]))), E.solverKey(E.solverPosition(M, item('rare', [E.sMod(life, 2)])))].sort());
  // With the quality on it the item is finished, and the search has no other step for it (only giving it up, where that has a price).
  const withQuality = E.solverPosition(M, item('rare', [E.sMod(life, 2), E.sMod(cold, 5)], {quality: {tag: 'life', pct: 20}})); assert.ok(withQuality.q === 1 && withQuality.nq === 1 && E.solverDone(M, withQuality));
  const stray = E.solverPosition(M, item('rare', [E.sMod(life, 2), E.sMod(cold, 5), E.sMod(mod(ring, MANA), 3)], {quality: {tag: 'life', pct: 20}})); assert.ok(!E.solverDone(M, stray));
  assert.deepEqual(plain(S.menu.filter(x => E.solverOutcomes(M, stray, x)).map(x => x.kind)), ['restart']);
  // Played out with a trace: the catalysts are the last step of every craft that uses them, and each trial passes the checker.
  const policy = E.solverPolicy(S.C, S), rng = E.mulberry(SHIFT + 77); let used = 0, without = 0;
  for (let t = 0; t < 60; t++) {
    const trial = E.simTrial(S.C, policy, rng, {trace: true, maxActions: 400000}); assert.equal(trial.status, 'completed');
    const kinds = trial.trace.map(x => x.kind), at = kinds.indexOf('quality'); if (at < 0) { without++; continue; } used++;
    assert.equal(at, kinds.length - 1, kinds.slice(-4).join(', ')); assert.deepEqual(plain(trial.trace[at].state.quality), {tag: 'life', pct: 20});
    assert.deepEqual(bridge.replayTrial(E, S.C, trial), []);
  }
  assert.ok(used > 5 && without > 5, `${used} with the catalysts, ${without} without`);
});

test('what the page gets: the step, the item that needs the quality, the code, the note and the plan\'s own summary', () => {
  const E = engine({[FLESH]: 0.05}), plan = E.solvePlan(lifeRing(E, 96), {maxMs: 0}), step = plan.steps.find(s => s.kind === 'quality'), end = plan.steps.find(s => s.done && s.position.quality);
  assert.ok(step && end, 'the step and the finished item with the quality are listed');
  assert.equal(step.step, 'Flesh Catalyst until the item has 20% quality'); assert.deepEqual(plain(step.tools), [FLESH]); assert.deepEqual(plain(step.ledger), {['cat:' + FLESH]: 20}); assert.ok(near(step.price, 1));
  assert.deepEqual(plain(step.unconfirmed), ['catalyst_quality']); assert.deepEqual(plain(step.position.needsQuality), ['+96 or more to maximum Life']); assert.equal(step.position.quality, undefined);
  assert.match(step.item, /\+96 or more to maximum Life on (\(crafted\) )?\(needs the quality\)/); assert.match(end.item, /\+96 or more to maximum Life on (\(crafted\) )?\(with the quality\)/); assert.deepEqual(plain(end.position.needsQuality), ['+96 or more to maximum Life']);
  assert.deepEqual(plain(step.results.map(r => [r.chance, r.done])), [[1, true]]);
  // A result that brings the modifier at the worse tier says so, and still ends on its name.
  const words = plan.steps.flatMap(s => (s.results || []).map(r => r.what)); assert.ok(words.some(w => /at a tier that needs the quality: hits \+96 or more to maximum Life$/.test(w)) && words.some(w => /(^|; |, then )hits \+96 or more to maximum Life$/.test(w)));
  // The note: what is the game's text and what is not confirmed.
  const note = plan.caveats.find(c => /^Quality:/.test(c)); assert.ok(note); for (const part of [/Flesh Catalysts add quality/, /20% at most on this item/, /Not confirmed in game/, /1% larger/, /rounded down/, /20 are counted/, /uses them last/]) assert.match(note, part);
  // (What quality does to a value is the game's own, seen on real items: it stands before what is not confirmed, which is how many catalysts it takes.)
  assert.ok(note.indexOf('1% larger, rounded down') < note.indexOf('Not confirmed in game') && note.indexOf('Not confirmed in game') < note.indexOf('one catalyst adds 1%'), note);
  // Nothing of it in a craft that asks for no value.
  const ring = named(E, 'Ring'), other = E.solvePlan(craft(E, ring, {want: [E.flatten(mod(ring, LIFE), 2)], leftovers: true, basePrice: 1}), {maxMs: 0});
  assert.equal(other.quality, null); assert.ok(!other.caveats.some(c => /^Quality:/.test(c)) && !other.steps.some(s => s.kind === 'quality' || s.position.needsQuality));
  assert.ok(!E.craftMenu(craft(E, ring, {want: [E.flatten(mod(ring, LIFE), 2)], basePrice: 1})).some(a => Object.keys(a.ledger).some(k => /^cat:/.test(k))));
  // The page's own pieces for a new step: a price box for every catalyst, the sentence for the code, and the words on the card.
  const V = page().context.V, boxes = V.pricedTools(); for (const name of Object.values(E.CATALYSTS)) assert.equal(boxes.get(name), 'cat:' + name);
  const P = priced({...MARKETS.LIVE_LIKE, [FLESH]: 0.05}), ringP = named(P, 'Ring'), view = P.context.V.planForPage(craft(P, ringP, {want: [P.wantValue(mod(ringP, LIFE), 96)], leftovers: true, basePrice: 1}), {maxMs: 0, simMs: 0, trials: 0});
  const html = P.context.V.planViewHTML(view, {basePrice: 1}), text = html.replace(/<[^>]*>/g, ' ').replace(/&#39;/g, "'").replace(/\s+/g, ' ');
  assert.match(text, /\+96 or more to maximum Life (\(crafted\) )?\(only with the quality still to add\)/); assert.match(text, /Use Flesh Catalyst until the item has 20% quality/);
  assert.match(text, /Not confirmed in game: how many catalysts the 20% take\. The plan counts one for each 1%; guides say a catalyst adds 1 to 2%, so you may need fewer\./); assert.doesNotMatch(html, /undefined|NaN|\[object/);
});

test('the amulet with "+4 to Level of all Spell Skills": only with "+20% to Maximum Quality" and forty catalysts', () => {
  const E = engine({[SIBILANT]: 1, 'Essence of the Breach': 300}), C = spellAmulet(E), plan = E.solvePlan(C, {maxMs: 0});
  assert.ok(plan.ok, JSON.stringify([plan.reason, plan.detail])); assert.deepEqual(plain(plan.quality), {tag: 'caster', tool: SIBILANT, percent: 40, count: 40, used: true});
  assert.ok(near(plan.expectedCounts[SIBILANT], 40), 'every finished amulet needs them'); assert.ok(plan.tools.includes('Essence of the Breach'));
  const step = plan.steps.find(s => s.kind === 'quality'); assert.equal(step.step, 'Sibilant Catalyst until the item has 40% quality'); assert.ok(near(step.price, 40));
  assert.match(plan.caveats.find(c => /^Quality:/.test(c)), /40% at most on this item/);
  // The catalysts never come before the modifier that raises the limit: on every item where they are the step, it is there.
  const S = plan.solution, max = S.M.T.findIndex(t => (t.groups || []).includes(BREACH)); assert.ok(max >= 0);
  S.states.forEach((s, i) => { const a = S.choice[i]; if (a && S.menu[a.m].kind === 'quality') assert.equal(s.t[max], 1, E.solverDescribe(S.M, s)); });
  const sim = E.solverSimulate(C, S, 400, SHIFT + 9, {maxMs: 60000}); assert.ok(sim.allFinished, JSON.stringify(sim.reasons)); assert.ok(near(sim.counts['cat:' + SIBILANT], 40));
  assert.ok(Math.abs(sim.mean - plan.expected) <= 4 * sim.standardError + 0.02 * plan.expected, `${sim.mean} +- ${sim.standardError} against ${plan.expected}`);
  // Without that modifier 20% is all the amulet takes, and 3 stays 3.
  const bare = E.solvePlan(spellAmulet(E, false), {maxMs: 0}); assert.deepEqual([bare.ok, bare.reason, bare.detail], [false, 'impossible-goal', 'value_out_of_reach']);
  // Without a price for the catalysts the answer names them.
  const E2 = engine({'Essence of the Breach': 300}), unpriced = E2.solvePlan(spellAmulet(E2), {maxMs: 0}); assert.deepEqual([unpriced.ok, unpriced.detail, plain(unpriced.leftOut)], [false, 'needs_quality_without_a_price', [SIBILANT]]);
});

test('a half-finished ring: the modifier is on it at the worse tier, and the catalysts are all that is left; "at least" counts it only with them', () => {
  const E = engine({[FLESH]: 0.5}), ring = named(E, 'Ring'), life = mod(ring, LIFE), cold = mod(ring, COLD), fire = mod(ring, FIRE);
  // Life T3 (80 to 99) on the ring, 96 or more wanted: twenty catalysts and nothing else.
  const C = craft(E, ring, {remove: [E.flatten(life, 2)], want: [E.wantValue(life, 96)], rarity: 'rare', leftovers: true, startPrice: 50}), plan = E.solvePlan(C, {maxMs: 0});
  assert.ok(near(plan.expected, 10)); assert.deepEqual(plain(plan.steps.filter(s => !s.done).map(s => s.kind)), ['quality']); assert.ok(near(plan.expectedCounts[FLESH], 20));
  // With T2 on it the ring is finished as it is.
  const has = E.solvePlan(craft(E, ring, {remove: [E.flatten(life, 1)], want: [E.wantValue(life, 96)], rarity: 'rare', leftovers: true, startPrice: 50}), {maxMs: 0}); assert.equal(has.expected, 0);
  // "Two of these three": Life at the worse tier and two resistances on it. Two are there without the quality, so the ring is finished and no
  // catalyst is used. With one resistance the Life has to count, and it counts only with the catalysts.
  const three = n => craft(E, ring, {remove: [E.flatten(life, 2)], keep: [cold, fire].slice(0, n).map(m => Object.assign(E.flatten(m, 5), {must: false})), want: [E.wantValue(life, 96)], rarity: 'rare', leftovers: true, atLeast: 2, startPrice: 50});
  assert.equal(E.solvePlan(three(2), {maxMs: 0}).expected, 0);
  const one = E.solvePlan(three(1), {maxMs: 0}); assert.ok(near(one.expected, 10), `${one.expected}`); assert.deepEqual(plain(one.steps.filter(s => !s.done).map(s => s.kind)), ['quality']);
});

test('a value whose own tier is above the item\'s level: the tier within it does with the quality, and the catalysts are then part of every craft', () => {
  // A ring of item level 40: Life of 100 to 119 needs level 46, Life of 80 to 99 level 38.
  const E = engine({[FLESH]: 0.05}), ring = named(E, 'Ring'), life = mod(ring, LIFE); assert.deepEqual(plain([life.tiers[1].ilvl, life.tiers[2].ilvl]), [46, 38]);
  const C = lifeRing(E, 96, {level: 40}), plan = E.solvePlan(C, {maxMs: 0}); assert.ok(plan.ok, JSON.stringify([plan.reason, plan.detail]));
  assert.ok(near(plan.expectedCounts[FLESH], 20)); const T = plan.solution.M.T[0]; assert.deepEqual([T.tier, T.strict, T.flat.ilvl, T.flat.tierLabel], [2, 1, 38, 'T3']);
  // The same craft as "T3 or better" and twenty catalysts.
  const byTier = E.solvePlan(craft(E, ring, {want: [E.flatten(life, 2)], level: 40, leftovers: true, basePrice: 1}), {maxMs: 0}); assert.ok(near(plan.expected, byTier.expected + 1, 1e-6), `${plan.expected} against ${byTier.expected} + 1`);
  const sim = E.solverSimulate(C, plan.solution, 500, SHIFT + 2, {maxMs: 60000}); assert.ok(sim.allFinished && near(sim.counts['cat:' + FLESH], 20), JSON.stringify(sim.reasons));
  // Without a price for the catalysts there is no plan, and the answer names them instead of the item's level.
  const E2 = engine(), none = E2.solvePlan(lifeRing(E2, 96, {level: 40}), {maxMs: 0}); assert.deepEqual([none.ok, none.reason, none.detail, plain(none.leftOut)], [false, 'impossible-goal', 'needs_quality_without_a_price', [FLESH]]);
  // A value that the level puts out of reach with the quality too stays what it was.
  const far = E.solvePlan(lifeRing(E, 120, {level: 40}), {maxMs: 0}); assert.deepEqual([far.ok, far.reason, far.detail], [false, 'impossible-goal', 'target_cannot_roll']);
  // planItem: from a fresh base, and from a ring that has the modifier at a tier too low even with the quality.
  const baseId = Object.keys(E.BASES).find(k => E.BASES[k] === ring), prices = {...MARKETS.LIVE_LIKE, [FLESH]: 0.05}, more = {itemLevel: 40, prices, leftovers: true, solver: {trials: 50, maxMs: 0, simMs: 0}, search: {screenMs: 0, finalMs: 0}};
  const fresh = planItem(createEngine(), {baseId, targets: [{id: life.id, minValue: 96}], basePrice: 1, ...more}); assert.ok(fresh.solver.ok && fresh.solver.quality.used && near(fresh.solver.expectedCounts[FLESH], 20), JSON.stringify([fresh.solver.reason, fresh.solver.detail]));
  const found = planItem(createEngine(), {baseId, targets: [{id: life.id, minValue: 96}], start: {rarity: 'rare', keep: [], remove: [{id: life.id, tier: 4}]}, startPrice: 50, ...more});
  assert.notEqual(found.reason, 'invalid-item', found.message); assert.ok(found.solver.ok && found.solver.quality.used);
});

test('random rings and amulets with a value asked for: the plan played out agrees with its number, and it never costs more than without the catalysts', () => {
  const R = prng(SHIFT + 53); let plans = 0, used = 0, cheaper = 0, telling = 0;
  for (let n = 0; n < 60 && plans < 14; n++) {
    const amulet = R() < 0.4, name = amulet ? 'Amulet' : 'Ring', price = pick(R, [0.02, 0.2, 1]);
    const make = withPrice => { const E = engine(withPrice ? Object.fromEntries(Object.values(createEngine().CATALYSTS).map(c => [c, price])) : {}), base = named(E, name);
      const pool = base.mods.filter(m => !m.des && !m.essOnly && !m.blood && !m.tree && E.tierFloor(m, 0) != null && m.tiers.length > 2 && m.tags.some(t => t in E.CATALYSTS)), R2 = prng(SHIFT + 1000 + n), m = pick(R2, pool), ti = 1 + Math.floor(R2() * Math.min(3, m.tiers.length - 2));
      // A value between the lowest rolls of two neighbouring tiers that the better one has and the worse one reaches with 20%: the worse tier's lowest roll and a fifth.
      const value = E.withQuality(E.tierFloor(m, ti), 20), others = base.mods.filter(x => !x.des && !x.essOnly && !x.blood && !x.tree && x.type !== m.type && !x.groups.some(g => m.groups.includes(g))), second = pick(R2, others);
      return {E, C: craft(E, base, {want: [E.wantValue(m, value), E.flatten(second, second.tiers.length - 1 - Math.floor(R2() * 2))], leftovers: R2() < 0.7, basePrice: pick(R2, [1, 5])}), m, value, ti}; };
    const a = make(true), b = make(false), q = a.E.craftQuality(a.C); if (!q.tag) continue;                   // (rounding: the worse tier does not reach the value)
    const plan = a.E.solvePlan(a.C, {maxMs: 0, simple: false}), bare = b.E.solvePlan(b.C, {maxMs: 0, simple: false}); if (!plan.ok || !bare.ok || plan.expected > 4000) continue; plans++;
    const what = `${name}: ${a.m.name} ${a.value} or more`;
    assert.ok(plan.expected <= bare.expected * (1 + 1e-9), `${what}: ${plan.expected} with the catalysts, ${bare.expected} without`); if (plan.expected < bare.expected * (1 - 1e-9)) cheaper++;
    if (plan.quality.used) used++; assert.equal(plan.quality.used, plan.tools.includes(q.tool), what);
    const sim = a.E.solverSimulate(a.C, plan.solution, 400, SHIFT + n, {maxMs: 60000}); assert.ok(sim.allFinished, `${what}: ${JSON.stringify(sim.reasons)}`);
    const chance = 4 * Math.max(sim.standardError, a.E.solverSpread(plan.solution) / Math.sqrt(sim.completed)) + 0.02 * plan.expected; if (chance < 0.3 * plan.expected) telling++;
    assert.ok(Math.abs(sim.mean - plan.expected) <= chance, `${what}: played out ${sim.mean} +- ${sim.standardError}, the plan says ${plan.expected}`);
  }
  assert.ok(plans >= 10 && used >= 5 && cheaper >= 5 && telling >= 8, `${plans} plans, ${used} use the catalysts, ${cheaper} are cheaper for them, ${telling} telling`);
});

// Issue 54. "Life of 125 or more" needs Flesh Catalysts and "Mana of 170 or more" Neural ones, and an item takes one kind. With "at least 1 of my picks" either one alone is a craft
// the planner can do; asked for together they were refused, as if both had to be on one item ("Your values can't all be had on one item").
test('"at least 1" of two values that need different catalysts: the plan goes for the one its catalysts make, says what it leaves out, and no item ever carries two kinds', () => {
  const NEURAL = 'Neural Catalyst', E = priced({...MARKETS.LIVE_LIKE, [FLESH]: 1, [NEURAL]: 1}), X = E.context, ring = named(E, 'Ring'), life = mod(ring, LIFE), mana = mod(ring, MANA);
  const L = more => E.wantValue(life, 125, more), N = more => E.wantValue(mana, 170, more), ask = (want, more) => craft(E, ring, {want, leftovers: true, basePrice: 5, ...more});
  // Each alone: a plan, with its own kind of catalyst.
  const alone = {life: E.solvePlan(ask([L()]), {maxMs: 0}), mana: E.solvePlan(ask([N()]), {maxMs: 0})}; assert.deepEqual([alone.life.ok, alone.mana.ok, alone.life.quality.tool, alone.mana.quality.tool], [true, true, FLESH, NEURAL]);
  // One of the two is enough: a plan for one of them, with one kind of catalyst, at the cost of that one alone. The other is named as left out, and the plan is not called the cheapest.
  const C = ask([L(), N()], {atLeast: 1}); assert.equal(X.valueProblem(C), null, 'the page lets it through');
  const plan = E.solvePlan(C, {maxMs: 0}); assert.equal(plan.ok, true, `${plan.reason} ${plan.detail}`); assert.equal(plan.quality.tool, FLESH); assert.equal(plan.expected, alone.life.expected);
  assert.deepEqual(plain(plan.valueOut), [{name: '+170 or more to maximum Mana', tool: NEURAL}]); assert.deepEqual([plan.provenCheapest, plan.least], [false, null]);
  assert.ok([...plan.caveats].some(c => c === 'Left out: “+170 or more to maximum Mana”. It needs Neural Catalysts to be that large, and an item takes one kind of catalyst: this plan\'s is Flesh Catalyst. The plan goes for your other picks, which are enough for what you asked. A craft that goes for this one instead could cost less.'));
  assert.ok(!(NEURAL in plan.expectedCounts) && plan.expectedCounts[FLESH] > 0, JSON.stringify(plan.expectedCounts)); assert.ok(!plan.tools.includes(NEURAL));
  // On the page: under the cost, and among the reasons why it is not proven the cheapest.
  const view = X.V.planForPage(C, {trials: 0}), html = X.V.planViewHTML(view, {basePrice: 5}).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
  assert.match(html, /Left out: “\+170 or more to maximum Mana”\. Only Neural Catalysts make it that large, and an item takes one kind of catalyst\. This plan uses Flesh Catalysts\. Your other picks are enough for what you asked\./);
  assert.match(html, /Best plan found for this craft/); assert.match(html, /This plan leaves “\+170 or more to maximum Mana” out, because an item takes one kind of catalyst\. A craft that goes for it instead could cost less\./);
  // Played out by the rules, every try ends on an item with the Life, and none uses a Neural Catalyst.
  const sim = E.solverSimulate(C, plan.solution, 300, 5, {maxMs: 60000}); assert.equal(sim.completed, sim.trials); assert.ok(!Object.keys(sim.counts).some(k => /Neural/.test(k)), JSON.stringify(sim.counts));
  // One of them a must: that one decides the kind of catalyst, whichever it is.
  for (const [want, tool, same, out] of [[[L({must: true}), N()], FLESH, alone.life, 'Mana'], [[L(), N({must: true})], NEURAL, alone.mana, 'Life']]) {
    const p = E.solvePlan(ask(want, {atLeast: 1}), {maxMs: 0}); assert.equal(p.ok, true, `${tool}: ${p.reason} ${p.detail}`); assert.equal(p.quality.tool, tool); assert.equal(p.expected, same.expected); assert.match(p.valueOut[0].name, new RegExp(out)); assert.equal(p.valueOut.length, 1); }
  // Both needed: no item has both, and it is said as before. With both a must as well.
  for (const more of [{}, {atLeast: 2}]) { const both = ask([L(), N()], more), no = E.solvePlan(both, {maxMs: 0}); assert.deepEqual([no.ok, no.reason, no.detail], [false, 'impossible-goal', 'value_out_of_reach']);
    assert.equal(X.valueProblem(both), "Your values can't all be had on one item: an item takes one kind of catalyst, and it makes only the mods of its own kind larger. Lower one of the values."); }
  { const both = ask([L({must: true}), N({must: true})], {atLeast: 1}); assert.equal(E.solvePlan(both, {maxMs: 0}).detail, 'value_out_of_reach'); }
  // A value that nothing makes is still refused, with the most that a plan can promise, though the craft could do without that pick.
  const far = ask([L(), E.wantValue(mana, 500)], {atLeast: 1}); assert.equal(E.solvePlan(far, {maxMs: 0}).detail, 'value_out_of_reach'); assert.match(X.valueProblem(far), /^“\+500 or more to maximum Mana” is out of reach here\. No plan can promise more than “\+198 to maximum Mana”/);
  // A third pick that needs no catalyst, two of three: the Mana is left out, the other two are the plan's, and both are needed.
  const three = ask([L(), N(), E.flatten(mod(ring, COLD), 5)], {atLeast: 2}), p3 = E.solvePlan(three, {maxMs: 0}); assert.equal(p3.ok, true, p3.reason); assert.deepEqual(plain([p3.goal.wanted, p3.goal.atLeast, p3.valueOut.map(x => x.name)]), [2, 2, ['+170 or more to maximum Mana']]);
  // Nothing is left out where one kind of catalyst does for both, or where a tier has the value by itself.
  const easy = E.solvePlan(ask([L(), E.wantValue(mana, 165)], {atLeast: 1}), {maxMs: 0}); assert.equal(easy.ok, true); assert.equal(easy.valueOut, undefined);
});

test('planItem: a wanted modifier by value, the kind of catalyst, and what cannot be asked', () => {
  const E = createEngine(), ring = named(E, 'Ring'), life = mod(ring, LIFE), baseId = Object.keys(E.BASES).find(k => E.BASES[k] === ring);
  const prices = {...MARKETS.LIVE_LIKE, [FLESH]: 0.05, 'Neural Catalyst': 0.05}, ask = (targets, more = {}) => planItem(E, {baseId, targets, itemLevel: 82, prices, basePrice: 1, leftovers: true, solver: {trials: 200, maxMs: 0, simMs: 0}, search: {screenMs: 0, finalMs: 0}, ...more});
  const r = ask([{id: life.id, minValue: 96}]);
  assert.deepEqual(r.targets, [{id: life.id, name: '+96 or more to maximum Life', type: 'prefix', tier: 'T2', minValue: 96}]);
  assert.ok(r.solver.ok); assert.deepEqual(r.solver.quality, {tag: 'life', tool: FLESH, percent: 20, count: 20, used: true}); assert.ok(r.solver.simulated.agrees, r.solver.simulated.note);
  assert.ok(r.solver.steps.some(s => s.kind === 'quality' && s.unconfirmed.includes('catalyst_quality')));
  // The catalyst of another kind: named, and of no use here.
  const mana = ask([{id: life.id, minValue: 96}], {qualityTag: 'mana'}); assert.deepEqual(mana.solver.quality, {tag: 'mana', tool: 'Neural Catalyst', percent: 20, count: 20, used: false});
  // A value that no tier has: the tested strategies have no plan, and say why; the solver's answer stands.
  const high = ask([{id: life.id, minValue: 135}]); assert.deepEqual([high.ok, high.reason], [false, 'value-needs-quality']); assert.match(high.message, /\+135 or more to maximum Life: no tier has that value by itself/); assert.ok(high.solver.ok && high.solver.quality.used);
  // A half-finished ring with the modifier at the worse tier.
  const half = planItem(E, {baseId, targets: [{id: life.id, minValue: 96}], start: {rarity: 'rare', keep: [], remove: [{id: life.id, tier: 2}]}, itemLevel: 82, prices, startPrice: 50, leftovers: true, solver: {trials: 50, maxMs: 0, simMs: 0}, search: {screenMs: 0, finalMs: 0}});
  assert.ok(half.solver.ok && near(half.solver.expectedExalted, 1)); assert.deepEqual(half.solver.steps.filter(s => !s.done).map(s => s.step), ['Flesh Catalyst until the item has 20% quality']);
  // What cannot be asked.
  const two = ring.mods.find(m => m.name === 'Adds # to # Physical Damage to Attacks');
  assert.throws(() => ask([{id: two.id, minValue: 5}]), /cannot be asked for by value/); assert.throws(() => ask([{id: life.id, minValue: 0}]), /minValue of .* must be a number above 0/);
  assert.throws(() => ask([{id: life.id, minValue: 96}], {qualityTag: 'luck'}), /qualityTag must be one of/); assert.throws(() => ask([{id: 'nothing', minValue: 9}]), /No modifier nothing/);
});

test('the quality line of a ring or amulet is read: the thirteen kinds by the game\'s own words, and nothing else', () => {
  const E = page(), V = E.context.V, ring = named(E, 'Ring'), life = mod(ring, LIFE), R = prng(SHIFT + 21), of = (quality, base = ring) => V.readItem(itemText(base, {rarity: 'rare', mods: [E.sMod(life, 2)], ...(quality ? {quality} : {})}, 82, R));
  for (const tag of Object.keys(E.CATALYSTS)) { const read = of({tag, pct: 20}); assert.deepEqual([read.quality.tag, read.quality.pct, read.mods.length, read.itemLevel], [tag, 20, 1, 82], tag); assert.match(read.quality.name, /^[A-Z][a-z]+$/); }
  assert.equal(of(null).quality, null); assert.equal(of({tag: 'life', pct: 7}).quality.pct, 7);
  // The quality of armour and weapons has no kind, and a kind that the game's table does not have is none.
  const text = itemText(ring, {rarity: 'rare', mods: [E.sMod(life, 2)], quality: {tag: 'life', pct: 20}}, 82, R);
  for (const line of ['Quality: +20% (augmented)', 'Quality (Luck Modifiers): +20% (augmented)', 'Quality (Life Modifiers): +0%', 'Quality (Life Modifiers): lots']) assert.equal(V.readItem(text.replace(/Quality \(Life Modifiers\): \+20% \(augmented\)/, line)).quality, null, line);
});

test('paste your item along a plan with catalysts: every item gets the plan\'s own step, and the ring with its quality is finished', async () => {
  const E = priced({...MARKETS.LIVE_LIKE, [FLESH]: 0.05}), V = E.context.V, ring = named(E, 'Ring'), life = mod(ring, LIFE), cold = mod(ring, COLD);
  const C = craft(E, ring, {want: [E.wantValue(life, 96), E.flatten(cold, 5)], leftovers: true, basePrice: 1}), {plan} = V.planForPage(C, {maxMs: 0, simMs: 0, trials: 0}); assert.ok(plan.ok && plan.quality.used);
  // Played as the plan says, and with a player who now and then does something else that the rules allow (catalysts too early among it).
  // The random walks compare each answer with a graph which knows the tier floor only. Feed it that roll.
  // Observed rolls above it can finish earlier and have their own boundary and quality tests in observed-goals.
  const floorRoll = s => s.replace(/\+\d+\(80-99\) to maximum Life/g, '+80(80-99) to maximum Life');
  const floorPage = () => { const page = asker(E, C, plan), paste = page.paste.bind(page); return {...page, paste: s => paste(floorRoll(s))}; };
  const seen = await pasteAlong(E, C, plan, {page: floorPage(), seed: SHIFT + 5, moves: 500, what: 'a ring that wants Life by value'}); assert.ok(seen.quality > 0 && seen['quality on it'] > 0 && seen.completed > 1, JSON.stringify(seen));
  const astray = await pasteAlong(E, C, plan, {page: floorPage(), seed: SHIFT + 6, moves: 700, wrong: 0.2, what: 'the same ring, with wrong steps'}); assert.ok(astray['wrong steps'] > 20 && astray['quality on it'] > 0, JSON.stringify(astray));

  // By hand. The finished ring: Life at T3 (80 to 99), the Cold Resistance, and 20% quality of the Life kind.
  const p = asker(E, C, plan), R = prng(SHIFT + 22), words = r => V.askHTML(r, p.about, true).replace(/<[^>]*>/g, ' ').replace(/&#39;/g, "'").replace(/\s+/g, ' ');
  const text = (mods, quality) => floorRoll(itemText(ring, {rarity: 'rare', mods: mods.map(([m, ti]) => E.sMod(m, ti)), ...(quality ? {quality} : {})}, 82, R)), shown = (t, line) => t.split('\r\n').map(l => / to maximum Life$/.test(l) ? line : l).join('\r\n');
  const says = async t => { const r = await p.paste(t); assert.equal(r.problem, undefined, r.problem); assert.equal(r.question, undefined); return {answer: r.answer, words: words(r)}; };
  const done = text([[life, 2], [cold, 5]], {tag: 'life', pct: 20});
  // The text is as the game writes it (two real copies are in the tests): the Life is the roll without the quality, in its tier's own range,
  // and its line in braces says that the quality acts on it.
  assert.match(done, /\{ Prefix Modifier "Any" \(Tier: 3\) — Life — 20% Increased \}\r\n\+\d+\(80-99\) to maximum Life/); assert.doesNotMatch(done, /\{ Suffix Modifier "Any" \(Tier: 6\)[^}]*Increased/);
  const finished = await says(done); assert.ok(finished.answer.done, finished.words); assert.equal(finished.answer.quality.counted, true, 'the tier that needs the quality, with the quality');
  assert.match(finished.words, /Finished Your item has everything you asked for\. Stop here\. This counts the 20% quality \(Life Modifiers\) on your item\./); assert.doesNotMatch(finished.words, /Not confirmed/);
  // What the quality acts on is the text's own word. A copy where the Life's line does not say so, and another line does, is not finished.
  const elsewhere = await says(done.replace(' — Life — 20% Increased', '').replace(/(\{ Suffix Modifier "Any" \(Tier: 6\))[^}]*\}/, '$1 — Cold — 20% Increased }'));
  assert.ok(!elsewhere.answer.done && elsewhere.answer.step === 'Flesh Catalyst until the item has 20% quality', elsewhere.words);
  // Without the quality, with too little of it, or with that of another kind: the catalysts are the step.
  for (const [quality, note] of [[null, false], [{tag: 'life', pct: 12}, true], [{tag: 'mana', pct: 20}, true]]) { const x = await says(text([[life, 2], [cold, 5]], quality));
    assert.equal(x.answer.step, 'Flesh Catalyst until the item has 20% quality', JSON.stringify(quality)); assert.equal(!!x.answer.quality, note); if (note) assert.equal(x.answer.quality.counted, false);
    assert.equal(x.words.includes(quality && quality.tag === 'life' ? 'Your item has 12% quality (Life Modifiers) on it already, so it takes fewer catalysts than the price here counts.' : 'Your item has 20% quality (Mana Modifiers) on it. These catalysts put their own kind in its place.'), note, x.words);
    assert.doesNotMatch(x.words, /The plan doesn't count it/); }
  // Life at T2 has the value of itself: finished, and the quality on it is not what makes it so.
  for (const quality of [null, {tag: 'life', pct: 20}]) { const x = await says(text([[life, 1], [cold, 5]], quality)); assert.ok(x.answer.done && !x.answer.quality, x.words); }
  // Life at T4 does not have it with 20% either (60 x 1.2 = 72): the plan's step for the ring without the quality, and the note.
  const low = await says(text([[life, 3], [cold, 5]], {tag: 'life', pct: 20})), bare = await says(text([[life, 3], [cold, 5]], null));
  assert.ok(!low.answer.done && low.answer.step === bare.answer.step && low.answer.quality.counted === false && !bare.answer.quality, low.words);
  // A ring that still lacks the Cold Resistance: the same step as without the quality, and the note.
  const half = await says(text([[life, 2]], {tag: 'life', pct: 20})), plainHalf = await says(text([[life, 2]], null));
  assert.equal(half.answer.step, plainHalf.answer.step); assert.equal(half.answer.id, plainHalf.answer.id); assert.match(half.words, /Your item has 20% quality \(Life Modifiers\) on it already\. The plan doesn't count it/); assert.doesNotMatch(plainHalf.words, /quality \(/);
  // "Yours" names the Life at T3 where the plan counts on the catalysts.
  assert.match(half.words, /Yours: \+\d+ to maximum Life \(T3, level 38\)/);

  // A plan without catalysts (they have no price): the value at its own tier only. A ring that has the value through quality that is on
  // it is finished all the same; without it the T3 Life is not what was asked for.
  const U = priced({...MARKETS.LIVE_LIKE}), ringU = named(U, 'Ring'), CU = craft(U, ringU, {want: [U.wantValue(mod(ringU, LIFE), 96), U.flatten(mod(ringU, COLD), 5)], leftovers: true, basePrice: 1});
  const planU = U.context.V.planForPage(CU, {maxMs: 0, simMs: 0, trials: 0}).plan; assert.ok(planU.ok && planU.quality === null);
  const pu = asker(U, CU, planU), ask = async t => { const r = await pu.paste(t); assert.equal(r.problem, undefined, r.problem); return r.answer; };
  const mine = await ask(done), without = await ask(text([[life, 2], [cold, 5]], null)), little = await ask(text([[life, 2], [cold, 5]], {tag: 'life', pct: 12}));
  assert.ok(mine.done && mine.quality.counted); assert.ok(!without.done && !without.quality); assert.ok(!little.done && little.step === without.step && little.quality.counted === false);

  // A plan by tiers takes no notice of quality: the same answer with the line and without.
  const CT = craft(E, ring, {want: [E.flatten(life, 1), E.flatten(cold, 5)], leftovers: true, basePrice: 1}), pt = asker(E, CT, V.planForPage(CT, {maxMs: 0, simMs: 0, trials: 0}).plan);
  for (const mods of [[[life, 2], [cold, 5]], [[life, 1], [cold, 5]], [[life, 2]]]) { const [a, b] = [await pt.paste(text(mods, {tag: 'life', pct: 20})), await pt.paste(text(mods, null))].map(r => [r.answer.done, r.answer.step, r.answer.id, !!r.answer.quality]); assert.deepEqual(a, b); assert.equal(a[3], false); }
});

test('the search counts quality on an item only as that of the craft\'s own catalysts', () => {
  const E = engine({[FLESH]: 0.05}), ring = named(E, 'Ring'), life = mod(ring, LIFE), S = E.solverGraph(lifeRing(E, 96)), M = S.M, at = quality => E.solverPosition(M, item('rare', [E.sMod(life, 2)], quality ? {quality} : {}));
  assert.deepEqual([at(null), at({tag: 'life', pct: 20}), at({tag: 'life', pct: 12}), at({tag: 'mana', pct: 20}), at({tag: 'life', pct: 40})].map(s => [s.q, s.nq, E.solverDone(M, s)]), [[0, 1, false], [1, 1, true], [0, 1, false], [0, 1, false], [1, 1, true]]);
  // Without catalysts in the search (no price) there is none to count.
  const bare = createEngine(); market(bare, 'LIVE_LIKE'); const N = bare.solverGraph(lifeRing(bare, 96)).M; assert.equal(N.quality, null);
  assert.equal(bare.solverPosition(N, item('rare', [bare.sMod(mod(named(bare, 'Ring'), LIFE), 2)], {quality: {tag: 'life', pct: 20}})).q, 0);
});

test('the page says why there is no plan: catalysts without a price, and a value out of reach', () => {
  const E = priced({...MARKETS.LIVE_LIKE}), V = E.context.V, ring = named(E, 'Ring'), belt = named(E, 'Belt'), says = C => { const view = V.planForPage(C, {maxMs: 0, simMs: 0, trials: 0}); assert.equal(view.plan.ok, false); const html = V.planNoneHTML(view);
    assert.doesNotMatch(html, /undefined|NaN|\[object/); assert.equal((html.match(/<div/g) || []).length, (html.match(/<\/div>/g) || []).length); return html.replace(/<[^>]*>/g, ' ').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim(); };
  assert.equal(says(lifeRing(E, 135)), "Your value needs catalysts Only quality makes that mod as large as you asked for on this item, and there's no price for Flesh Catalyst. Type what it costs under My prices and the plan will include it. Type prices");
  for (const C of [lifeRing(E, 145), craft(E, belt, {want: [E.wantValue(mod(belt, LIFE), 500)], leftovers: true, basePrice: 1})]) assert.match(says(C), /^That value is out of reach No tier of the mod is as large as you asked for, and quality doesn't get it there: catalysts work on rings and amulets, on mods of their own kind, up to 20% \(40% with “\+20% to Maximum Quality” on the item or on a Breach Ring, 45% on a Refined Breach Ring, 60% and 65% on those rings with that mod as well\)\.$/);
});

test('an Upgrading Forgemark is no step on a modifier that is asked for by value', () => {
  // A ring of item level 30 takes Upgrading Forgemarks. The mark lifts a tier; which tier has the value is another question, so the search leaves the two apart.
  const E = engine({[FLESH]: 0.05, 'Sanguar Oil': 5}), ring = named(E, 'Ring'), life = mod(ring, LIFE), lifts = a => a.kind === 'mark' && a.cls && (a.cls.up != null || a.cls.lock != null);
  const byTier = E.solverGraph(craft(E, ring, {want: [E.flatten(life, 5)], level: 30, leftovers: true, basePrice: 1})); assert.ok(byTier.menu.some(lifts), 'by tier the mark is a step');
  const value = E.withQuality(E.tierFloor(life, 5), 20), byValue = E.solverGraph(craft(E, ring, {want: [E.wantValue(life, value)], level: 30, leftovers: true, basePrice: 1}));
  assert.ok(byValue.M.quality && byValue.M.T[0].tier === 5 && byValue.M.T[0].strict === 4); assert.ok(!byValue.menu.some(lifts)); assert.ok(byValue.menu.some(a => a.kind === 'quality'));
});

test('Omen of Whittling beside a value: the wanted modifier counts with the level of the worse tier, and the plan is sound', () => {
  const E = engine({[FLESH]: 0.05, 'Omen of Whittling': 8}), ring = named(E, 'Ring'), life = mod(ring, LIFE), cold = mod(ring, COLD);
  const C = craft(E, ring, {keep: [E.flatten(cold, 2)], remove: [E.flatten(mod(ring, MANA), 8), E.flatten(mod(ring, '+#% to Lightning Resistance'), 6)], want: [E.wantValue(life, 96)], level: 60, rarity: 'rare', leftovers: true, startPrice: 400});
  const plan = E.solvePlan(C, {maxMs: 0}); assert.ok(plan.ok && plan.whittling && plan.whittling.searched, JSON.stringify(plan.whittling));
  // The line of the wanted Life is the level of T3, the worst tier that is good enough with the quality (38), not that of T2 (46).
  const T = plan.solution.M.T.find(t => t.id === life.id); assert.deepEqual([T.tier, T.strict, T.level], [2, 1, life.tiers[2].ilvl]);
  // The plan's number held against the rules step by step (solverWeigh) tells the two tiers of the Life apart: it is not off.
  assert.ok(plan.weighed && Math.abs(plan.weighed.off) <= 3 * plan.weighed.margin + 0.01, JSON.stringify(plan.weighed));
  const sim = E.solverSimulate(C, plan.solution, 600, SHIFT + 3, {maxMs: 60000}); assert.ok(sim.allFinished, JSON.stringify(sim.reasons));
  assert.ok(Math.abs(sim.mean - plan.expected) <= 4 * Math.max(sim.standardError, E.solverSpread(plan.solution) / Math.sqrt(sim.completed)) + 0.03 * plan.expected, `${sim.mean} +- ${sim.standardError} against ${plan.expected}`);
  // With dear catalysts the two tiers of the Life are a hundred Exalted apart, and the weighing must tell them apart: taken for one
  // result it reads 9% under the plan's number here, and would hide a number that is too low. (From a planted mistake.)
  const D = engine({[FLESH]: 5, 'Omen of Whittling': 8}), ringD = named(D, 'Ring');
  const dear = D.solvePlan(craft(D, ringD, {keep: [D.flatten(mod(ringD, COLD), 2)], remove: [D.flatten(mod(ringD, MANA), 8)], want: [D.wantValue(mod(ringD, LIFE), 96)], level: 60, rarity: 'rare', leftovers: true, startPrice: 400}), {maxMs: 0});
  assert.ok(dear.ok && dear.whittling.searched && dear.quality.used && dear.weighed && Math.abs(dear.weighed.off) <= 3 * dear.weighed.margin + 0.01, JSON.stringify(dear.weighed));
});

// ---------- bases that take more quality by themselves ----------
// The client's table of base items: a Breach Ring has "+20% to Maximum Quality" as a modifier of its own, a Refined Breach Ring
// "+25% to Maximum Quality" (CLIENT_FACTS.baseTypes; a Greatbow and a Warbow have such a line too, and no catalyst works on a bow).
// So they take 40% and 45%. With Essence of the Breach's "+20% to Maximum Quality" on it as well a Breach Ring takes 60%: two real
// rings show that (the test below). A Refined Breach Ring then takes 65%: inferred from the same stat, no real item seen, and said so.
const BREACH_RING = 'Breach Ring', REFINED = 'Refined Breach Ring', ESSENCE = 'Essence of the Breach';
test('a Breach Ring takes 40% quality and a Refined Breach Ring 45%: the rules and the checker\'s own table, on every item and for every amount', () => {
  const E = engine({[FLESH]: 0.05}), ring = named(E, 'Ring'), bow = named(E, 'Bow'), amulet = named(E, 'Amulet'), life = mod(ring, LIFE), max = ring.mods.find(m => (m.groups || []).includes(BREACH)); assert.ok(max);
  assert.deepEqual([BREACH_RING, REFINED, null].map(n => E.kindQuality(ring, n && E.baseType(ring, n))), [20, 25, 0]);
  assert.deepEqual(['Greatbow', 'Warbow'].map(n => [E.baseType(bow, n).quality, E.kindQuality(bow, E.baseType(bow, n))]), [[20, 0], [20, 0]], 'no catalyst works on a bow');
  assert.deepEqual(plain(checker.OWN_QUALITY), {[BREACH_RING]: 20, [REFINED]: 25}); for (const [n, q] of Object.entries(checker.OWN_QUALITY)) assert.equal(E.CLIENT_FACTS.baseTypes[n].quality, q, n);
  // The most an item may have: 20, what the base adds, and 20 with the essence's modifier on it. By hand: 20, 40, 45; with the modifier 40, 60, 65.
  const on = [E.sMod(life, 2)], withMax = on.concat([E.sMod(max, 0, {crafted: true})]), seen = {};
  for (const [type, bare, both, sure] of [[null, 20, 40, 40], [BREACH_RING, 40, 60, 60], [REFINED, 45, 65, 45]]) {
    const C = lifeRing(E, 96, {baseType: type, startPrice: 9}), more = E.kindQuality(ring, C.kind);
    assert.deepEqual([E.qualityMax(on, more), E.qualityMax(withMax, more)], [bare, both], String(type));
    for (const [mods, most, least] of [[on, bare, bare], [withMax, both, sure]]) {
      const it = bridge.itemOf(E, C, item('rare', mods)); assert.equal(checker.mostQuality(it), most, String(type)); assert.equal(checker.sureQuality(it), least, String(type));
      // Every amount around each limit: the engine and the checker allow the same, and both refuse one per cent more than the item takes.
      for (const to of [20, 21, 25, 39, 40, 41, 44, 45, 46, 59, 60, 61, 64, 65, 66]) {
        const a = {kind: 'quality', tag: 'life', to, tool: FLESH, ledger: {['cat:' + FLESH]: to}}, c = bridge.compareAction(E, C, item('rare', mods), a), refused = E.craftRefusal(C, item('rare', mods), a);
        assert.ok(c.agree, `${type} ${mods.length} mods, to ${to}%: ${JSON.stringify(c)}`); assert.equal(refused, to > most ? 'quality_above_maximum' : null, `${type}, to ${to}%`);
        const said = checker.use(it, [FLESH], {quality: to}); if (to <= most) { assert.equal(said.results[0].quality.percent, to);
          // More than is certain: the checker says what that rests on.
          assert.equal(said.assumed.includes("the base's own maximum quality and the essence's add up"), to > least, `${type}, to ${to}%`); if (to > least) seen.sum = (seen.sum || 0) + 1; }
      }
    }
  }
  // (Only the Refined ring with the modifier: 46, 59, 60, 61, 64 and 65 per cent.)
  assert.equal(seen.sum, 6, JSON.stringify(seen));
  // An amulet has no such base, and a base of another class is none for a ring.
  assert.equal(E.baseTypesOf(amulet).some(n => E.CLIENT_FACTS.baseTypes[n].quality), false); assert.equal(E.baseType(ring, 'Greatbow'), null);
});

// Two real Breach Rings of patch 1.0.1 (trade listings, read by eye; no copied text). Both: the base's own "+20% to Maximum Quality",
// "Quality (Minion Modifiers): +60%", item levels 82 and 81, six modifiers: three prefixes, one of them a row without text, and three
// suffixes; one ring has a fractured modifier, both have a desecrated one. The only thing known that gives 60% is Essence of the Breach's
// prefix "+20% to Maximum Quality" in the empty row. Their other modifiers (of minions) are not in the planner's lists, so ordinary
// ones of a ring stand in for them here: what is tested is the quality.
test('two real Breach Rings have 60% quality: the rules and the checker take such an item, a plan may count on 60%, and 61% is refused', () => {
  const E = engine({'Necrotic Catalyst': 0.05}), ring = named(E, 'Ring'), max = ring.mods.find(m => (m.groups || []).includes(BREACH)), taken = new Set(max.groups), apart = (side, n) => ring.mods.filter(m => !m.des && !m.essOnly && !m.blood && !m.tree && m.type === side && !m.groups.some(g => taken.has(g)) && (m.groups.forEach(g => taken.add(g)), true)).slice(0, n), [p1, p2] = apart('prefix', 2), [s1, s2, s3] = apart('suffix', 3);
  for (const [level, fractured] of [[82, false], [81, true]]) {
    const C = craft(E, ring, {want: [E.flatten(p1, 0)], leftovers: true, basePrice: 1, baseType: BREACH_RING, level}), more = E.kindQuality(ring, C.kind); assert.equal(more, 20);
    const mods = [E.sMod(max, 0, {crafted: true}), E.sMod(p1, 0), E.sMod(p2, 0), E.sMod(s1, 0, {fractured}), E.sMod(s2, 0), E.sMod(s3, 0)];
    const real = item('rare', mods, {quality: {tag: 'minion', pct: 60}}), bare = item('rare', mods); assert.equal(E.simStateError(real, C.cap), null); assert.equal(E.qualityMax(mods, more), 60);
    const it = bridge.itemOf(E, C, bare); assert.equal(it.type, BREACH_RING); assert.deepEqual([checker.mostQuality(it), checker.sureQuality(it)], [60, 60]);
    // Catalysts to 60% on it: allowed by both, and the checker names no assumption about the sum. To 61%: refused by both.
    const to = pct => ({kind: 'quality', tag: 'minion', to: pct, tool: 'Necrotic Catalyst', ledger: {'cat:Necrotic Catalyst': pct}});
    assert.equal(E.craftRefusal(C, bare, to(60)), null); assert.ok(bridge.compareAction(E, C, bare, to(60)).agree);
    const said = checker.use(it, ['Necrotic Catalyst'], {quality: 60}); assert.equal(said.results[0].quality.percent, 60); assert.deepEqual(plain(said.assumed), ['how many catalysts it takes is not known']);
    assert.equal(E.craftRefusal(C, bare, to(61)), 'quality_above_maximum'); assert.equal(checker.use(it, ['Necrotic Catalyst'], {quality: 61}).rule, 'more-quality-than-the-item-takes');
    // Without the essence's modifier the same ring stops at 40%.
    const plainMods = mods.slice(1); assert.equal(E.qualityMax(plainMods, more), 40); assert.equal(E.craftRefusal(C, item('rare', plainMods), to(41)), 'quality_above_maximum');
  }
});

test('a value on a Breach Ring: what the catalysts are counted on for, by hand; with Essence of the Breach wanted too, the sum', () => {
  const E = engine({[FLESH]: 0.05, [ESSENCE]: 300}), ring = named(E, 'Ring'), life = mod(ring, LIFE), max = ring.mods.find(m => (m.groups || []).includes(BREACH));
  const of = C => { const q = E.craftQuality(C); return q && {tag: q.tag, percent: q.percent, count: q.count, ...q.tiers.get(life.id + '|prefix')}; }, on = (type, min, more) => lifeRing(E, min, {baseType: type, ...more});
  // Life's tiers begin at 120, 100, 80, 60. At 40%: 168, 140, 112, 84. At 45%: 174, 145, 116, 87. (Each rounded down.)
  assert.deepEqual([0, 1, 2, 3].map(ti => E.tierFloor(life, ti)), [120, 100, 80, 60]);
  assert.deepEqual(plain(of(on(BREACH_RING, 150))), {tag: 'life', percent: 40, count: 40, strict: -1, loose: 0});
  assert.deepEqual(plain(of(on(BREACH_RING, 140))), {tag: 'life', percent: 40, count: 40, strict: -1, loose: 1});
  assert.deepEqual(plain(of(on(BREACH_RING, 168))), {tag: 'life', percent: 40, count: 40, strict: -1, loose: 0});
  assert.deepEqual(plain(of(on(BREACH_RING, 169))), {tag: null, percent: 40, count: 40, strict: -1, loose: -1}, '120 x 1.4 = 168');
  assert.deepEqual(plain(of(on(BREACH_RING, 112))), {tag: 'life', percent: 40, count: 40, strict: 0, loose: 2}, 'without quality only the best tier has 112; with 40% the third has it (80 x 1.4)');
  assert.deepEqual(plain(of(on(REFINED, 145))), {tag: 'life', percent: 45, count: 45, strict: -1, loose: 1});
  assert.deepEqual(plain(of(on(REFINED, 174))), {tag: 'life', percent: 45, count: 45, strict: -1, loose: 0});
  assert.deepEqual(plain(of(on(REFINED, 175))), {tag: null, percent: 45, count: 45, strict: -1, loose: -1}, '120 x 1.45 = 174');
  assert.deepEqual(plain(of(on(null, 145))), {tag: null, percent: 20, count: 20, strict: -1, loose: -1}, 'a plain ring: 120 x 1.2 = 144');
  // "+20% to Maximum Quality" as a must on such a ring: the two add up, to 60% and 65%. At 60%: 192, 160, 128, 96. At 65%: 198, 165, 132, 99.
  const both = (type, min, must = true) => craft(E, ring, {want: [E.wantValue(life, min), Object.assign(E.flatten(max, 0), {must})], leftovers: true, basePrice: 1, baseType: type});
  assert.deepEqual([BREACH_RING, REFINED, null].map(type => E.craftQuality(both(type, 150)).percent), [60, 65, 40]);
  assert.deepEqual(plain(of(both(BREACH_RING, 169))), {tag: 'life', percent: 60, count: 60, strict: -1, loose: 0});
  assert.deepEqual(plain(of(both(BREACH_RING, 160))), {tag: 'life', percent: 60, count: 60, strict: -1, loose: 1});
  assert.deepEqual(plain(of(both(BREACH_RING, 192))), {tag: 'life', percent: 60, count: 60, strict: -1, loose: 0});
  assert.deepEqual(plain(of(both(BREACH_RING, 193))), {tag: null, percent: 60, count: 60, strict: -1, loose: -1}, '120 x 1.6 = 192');
  assert.deepEqual(plain(of(both(REFINED, 198))), {tag: 'life', percent: 65, count: 65, strict: -1, loose: 0});
  assert.deepEqual(plain(of(both(REFINED, 199))), {tag: null, percent: 65, count: 65, strict: -1, loose: -1}, '120 x 1.65 = 198');
  // (Not counted on where the essence's modifier does not have to be on the finished item.)
  assert.deepEqual([BREACH_RING, REFINED].map(type => E.craftQuality(both(type, 150, false)).percent), [40, 45]);
  // The step of the menu, and the note.
  const C = on(BREACH_RING, 150), step = E.craftMenu(C).find(a => a.kind === 'quality'); assert.deepEqual(plain(step), {kind: 'quality', tag: 'life', to: 40, tool: FLESH, ledger: {['cat:' + FLESH]: 40}});
  assert.equal(E.kindQualityNote(C), 'Breach Ring: this base has “+20% to Maximum Quality” of its own, so it takes 40% quality where another ring takes 20%. The plan\'s catalysts bring it to 40%.');
  assert.equal(E.kindQualityNote(both(BREACH_RING, 150)), 'Breach Ring: this base has “+20% to Maximum Quality” of its own, so it takes 40% quality where another ring takes 20%. The plan\'s catalysts bring it to 60%. That is with Essence of the Breach\'s “+20% to Maximum Quality” on it as well: the two add up, as two real Breach Rings with 60% quality show.');
  assert.equal(E.kindQualityNote(both(REFINED, 150)), 'Refined Breach Ring: this base has “+25% to Maximum Quality” of its own, so it takes 45% quality where another ring takes 20%. The plan\'s catalysts bring it to 65%. That is with Essence of the Breach\'s “+20% to Maximum Quality” on it as well. Inferred, not seen in game: on a Breach Ring the essence\'s 20% and the ring\'s own add up (two real ones have 60% quality), and a Refined Breach Ring\'s line is the same stat, but no Refined Breach Ring with the essence has been seen. If the two did not add up here, this plan\'s item would not reach its value.');
  assert.equal(E.kindQualityNote(both(BREACH_RING, 150, false)), E.kindQualityNote(C));
  // No note where the plan has nothing to do with quality, or on a plain ring.
  assert.equal(E.kindQualityNote(craft(E, ring, {want: [E.flatten(life, 2)], basePrice: 1, baseType: BREACH_RING})), null); assert.equal(E.kindQualityNote(on(null, 96)), null);
});

test('the plan for a Breach Ring: the best tier and forty catalysts where a plain ring has no plan; its cost is that of the tier and the catalysts', () => {
  const E = engine({[FLESH]: 0.05}), ring = named(E, 'Ring'), life = mod(ring, LIFE), solve = C => E.solvePlan(C, {maxMs: 0});
  const byTier = (ti, type) => solve(craft(E, ring, {want: [E.flatten(life, ti)], leftovers: true, basePrice: 1, ...(type ? {baseType: type} : {})})).expected;
  // 150 Life: no tier has it, and 20% makes 144 of the best one. On a plain ring that is out of reach.
  const none = solve(lifeRing(E, 150)); assert.equal(none.ok, false); assert.equal(none.detail, 'value_out_of_reach');
  // On a Breach Ring the best tier has it with 40% (168). Every finished ring took that tier and forty catalysts, and nothing else is different:
  // the cost is that of "T1 Life" on a ring, and forty catalysts at 0.05.
  const C = lifeRing(E, 150, {baseType: BREACH_RING}), plan = solve(C); assert.ok(plan.ok, JSON.stringify([plan.reason, plan.detail]));
  assert.deepEqual(plain(plan.quality), {tag: 'life', tool: FLESH, percent: 40, count: 40, used: true}); assert.ok(near(plan.expectedCounts[FLESH], 40));
  const step = plan.steps.find(s => s.kind === 'quality'); assert.equal(step.step, 'Flesh Catalyst until the item has 40% quality'); assert.ok(near(step.price, 2)); assert.deepEqual(plain(step.unconfirmed), ['catalyst_quality']);
  assert.ok(near(plan.expected, byTier(0) + 2, 1e-6), `${plan.expected} against ${byTier(0)} + 2`);
  assert.ok(plan.caveats.includes('Breach Ring: this base has “+20% to Maximum Quality” of its own, so it takes 40% quality where another ring takes 20%. The plan\'s catalysts bring it to 40%.'));
  // 140 Life: the second tier (100) with 40%. A Refined Breach Ring: 145 with the second tier and forty-five catalysts.
  const second = solve(lifeRing(E, 140, {baseType: BREACH_RING})); assert.ok(near(second.expected, byTier(1) + 2, 1e-6), `${second.expected} against ${byTier(1)} + 2`);
  const refined = solve(lifeRing(E, 145, {baseType: REFINED})); assert.deepEqual([refined.quality.percent, refined.quality.count], [45, 45]); assert.ok(near(refined.expected, byTier(1) + 45 * 0.05, 1e-6), `${refined.expected} against ${byTier(1)} + 2.25`);
  assert.equal(refined.steps.find(s => s.kind === 'quality').step, 'Flesh Catalyst until the item has 45% quality');
  // Played out: the plan's number is what it costs.
  const sim = E.solverSimulate(C, plan.solution, 600, SHIFT + 21, {maxMs: 60000}); assert.ok(sim.allFinished && near(sim.counts['cat:' + FLESH], 40), JSON.stringify(sim.reasons));
  assert.ok(Math.abs(sim.mean - plan.expected) <= 4 * sim.standardError + 1e-9, `played out ${sim.mean} +- ${sim.standardError}, the plan says ${plan.expected}`);
  // With "+20% to Maximum Quality" wanted as well the plan counts on 60%: 150 Life is then the second tier (100 x 1.6 = 160) with sixty
  // catalysts. Its cost by hand: what "the second tier of Life and the essence's modifier" costs on a ring, and sixty catalysts at 0.05.
  const X2 = engine({[FLESH]: 0.05, [ESSENCE]: 30}), ring2 = named(X2, 'Ring'), max = ring2.mods.find(m => (m.groups || []).includes(BREACH)), must = () => Object.assign(X2.flatten(max, 0), {must: true});
  const withEssence = (first, type) => craft(X2, ring2, {want: [first, must()], leftovers: true, basePrice: 1, ...(type ? {baseType: type} : {})}), cost = C => { const p = X2.solvePlan(C, {maxMs: 0}); assert.ok(p.ok, JSON.stringify([p.reason, p.detail])); return p; };
  const C2 = withEssence(X2.wantValue(mod(ring2, LIFE), 150), BREACH_RING), two = cost(C2), tier2 = cost(withEssence(X2.flatten(mod(ring2, LIFE), 1))).expected;
  assert.deepEqual(plain(two.quality), {tag: 'life', tool: FLESH, percent: 60, count: 60, used: true}); assert.ok(two.tools.includes(ESSENCE)); assert.ok(near(two.expectedCounts[FLESH], 60));
  assert.equal(two.steps.find(s => s.kind === 'quality').step, 'Flesh Catalyst until the item has 60% quality'); assert.ok(near(two.expected, tier2 + 60 * 0.05, 1e-6), `${two.expected} against ${tier2} + 3`);
  // Two real rings show the sum, so no step of this plan rests on it, and the note says where it is from.
  assert.ok(two.steps.every(s => !(s.unconfirmed || []).includes('breach_on_breach')));
  assert.ok(two.caveats.includes('Breach Ring: this base has “+20% to Maximum Quality” of its own, so it takes 40% quality where another ring takes 20%. The plan\'s catalysts bring it to 60%. That is with Essence of the Breach\'s “+20% to Maximum Quality” on it as well: the two add up, as two real Breach Rings with 60% quality show.'));
  { const sim2 = X2.solverSimulate(C2, two.solution, 600, SHIFT + 22, {maxMs: 60000}); assert.ok(sim2.allFinished && near(sim2.counts['cat:' + FLESH], 60), JSON.stringify(sim2.reasons));
    assert.ok(Math.abs(sim2.mean - two.expected) <= 4 * sim2.standardError + 1e-9, `played out ${sim2.mean} +- ${sim2.standardError}, the plan says ${two.expected}`); }
  // 193 Life is out of reach on it (120 x 1.6 = 192).
  { const far = X2.solvePlan(withEssence(X2.wantValue(mod(ring2, LIFE), 193), BREACH_RING), {maxMs: 0}); assert.deepEqual([far.ok, far.detail], [false, 'value_out_of_reach']); }
  // A Refined Breach Ring: 65%, counted on and said to be inferred, in the note and on the essence's steps and on no other. 165 Life is the second tier.
  const four = cost(withEssence(X2.wantValue(mod(ring2, LIFE), 165), REFINED)); assert.deepEqual([four.quality.percent, four.quality.count], [65, 65]); assert.ok(near(four.expected, tier2 + 65 * 0.05, 1e-6), `${four.expected} against ${tier2} + 3.25`);
  const ess = four.steps.filter(s => /^essence/.test(s.kind) && s.tools.includes(ESSENCE)); assert.ok(ess.length > 0 && ess.every(s => s.unconfirmed.includes('breach_on_breach')), JSON.stringify(ess.map(s => s.unconfirmed)));
  assert.ok(four.steps.filter(s => !s.tools || !s.tools.includes(ESSENCE)).every(s => !(s.unconfirmed || []).includes('breach_on_breach')));
  assert.ok(four.caveats.some(c => /^Refined Breach Ring: .* The plan's catalysts bring it to 65%\. .* Inferred, not seen in game: .* no Refined Breach Ring with the essence has been seen\./.test(c)));
  // (On a plain ring the same essence step rests on nothing of the kind, and 150 Life needs the best tier: 100 x 1.4 = 140.)
  const three = cost(withEssence(X2.wantValue(mod(ring2, LIFE), 150))); assert.equal(three.quality.percent, 40);
  assert.ok(three.steps.every(s => !(s.unconfirmed || []).includes('breach_on_breach'))); assert.ok(near(three.expected, cost(withEssence(X2.flatten(mod(ring2, LIFE), 0))).expected + 40 * 0.05, 1e-6));
  // A craft without a value is the same on a Breach Ring as on a plain one.
  assert.ok(near(byTier(2, BREACH_RING), byTier(2)));
  // Through the Node entry point.
  const X = createEngine(), ask = (baseType, minValue) => planItem(X, {baseId: Object.keys(X.BASES).find(k => X.BASES[k].name === 'Ring'), ...(baseType ? {baseType} : {}), targets: [{id: life.id, minValue}], itemLevel: 82, prices: {...MARKETS.LIVE_LIKE, [FLESH]: 0.05}, basePrice: 1, leftovers: true, solver: {trials: 200, maxMs: 0, simMs: 0}, search: {screenMs: 0, finalMs: 0}});
  const asked = ask(BREACH_RING, 150); assert.equal(asked.reason, 'value-needs-quality'); assert.equal(asked.baseType, BREACH_RING); assert.ok(asked.solver.ok); assert.deepEqual(asked.solver.quality, {tag: 'life', tool: FLESH, percent: 40, count: 40, used: true});
  assert.equal(ask(null, 150).solver.ok, false);
});
