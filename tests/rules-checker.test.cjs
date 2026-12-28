'use strict';
// The engine against an independent statement of the rules (tests/checker/rules.cjs).
//
// 1. The checker's own rules, on the game's own examples.
// 2. Every step of traced simulator trials is replayed through the checker.
// 3. On random items, every action the engine knows is put to both: allowed or refused, and every result's chance.
// 4. Random items, legal or not: both must agree on whether such an item can exist.
// 5. Known defects, each as an expected failure ("todo"): the test states what the rules say and fails today.
//    When a defect is fixed its test passes; the todo mark is then removed, and it stays as a normal test.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const {createEngine} = require('../engine.cjs');
const {randomCraft, randomStart, randomDesWanted, contextOf, strategyOf, prng, pick} = require('./support/random-crafts.cjs');
const checker = require('./checker/rules.cjs');
const bridge = require('./checker/bridge.cjs');

// POE2_CHECK_SEED=n runs the random parts on other items than the default ones (used for the verification rounds).
const SHIFT = Number(process.env.POE2_CHECK_SEED || 0) * 1000003;
const E = createEngine();
const AMULET = E.BASES['2'], RUBY = E.BASES['26'], HELMET = Object.values(E.BASES).find(b => b.name === 'Helmet (STR)');
const idOf = (name, base = AMULET) => base.mods.find(m => m.name === name && !m.des).id;
const LIFE = '+# to maximum Life', MANA = '+# to maximum Mana', SPIRIT = '+# to Spirit', ES = '+# to maximum Energy Shield';
const FIRE = '+#% to Fire Resistance', COLD = '+#% to Cold Resistance', STR = '+# to Strength', DEX = '+# to Dexterity', REGEN = '#% increased Mana Regeneration Rate';
const MELEE = '+# to Level of all Melee Skills', SPELL = '+# to Level of all Spell Skills', RECOUP = '#% of Damage taken Recouped as Life';
const item = (rarity, mods = [], extra = {}) => ({base: AMULET, itemLevel: 82, rarity, mods: mods.map(([name, tier = 0, flags = {}]) => ({id: idOf(name, extra.base || AMULET), tier, crafted: false, fractured: false, ...flags})), ...extra});
const names = (it, list) => list.map(r => r.added ? it.base.mods.find(m => m.id === r.added.id).name : null);

// Differences between engine and checker that are not defects. Anything not listed here fails a test.
const PLANNER_CHOICES = {
  // The game allows the swap with several modifiers that could be hit; the planner only swaps when the removal is certain.
  'engine-refuses-allowed/unsafe_essence_replacement': 'the tested strategies swap a modifier for an essence only when exactly one modifier can be hit',
  'engine-refuses-allowed/essence_needs_room_on_its_side': 'when the side of the essence\'s modifier is full the planner names that side with the omen, rather than rely on the removal coming from it',
  // The game reveals whatever the item holds; the planner only for a craft that names the desecrated modifier it is after and the chance of it.
  'engine-refuses-allowed/reveal_needs_a_chance': 'the planner reveals only for a named desecrated modifier and a typed chance',
};
// Known defects of the engine would be listed here, each with a "todo" test below. There are none in these comparisons.
const KNOWN_DEFECTS = {};

// ---------- 1. the checker itself ----------

test('the checker and its bridge load no engine code', () => {
  const read = f => fs.readFileSync(path.join(__dirname, 'checker', f), 'utf8');
  assert.deepEqual(read('rules.cjs').match(/require\([^)]*\)/g), null, 'rules.cjs requires nothing');
  assert.deepEqual(read('bridge.cjs').match(/require\([^)]*\)/g), ["require('./rules.cjs')"]);
  assert.deepEqual(read('order.cjs').match(/require\([^)]*\)/g), ["require('./rules.cjs')"]);
});

test('checker: limits follow the glossary, including its own examples for "+1 Suffix Modifier allowed"', () => {
  const lim = (rarity, extra) => checker.limits({base: AMULET, rarity, ...extra});
  assert.deepEqual(lim('magic'), {prefix: 1, suffix: 1});
  assert.deepEqual(lim('rare'), {prefix: 3, suffix: 3});
  assert.deepEqual(lim('normal'), {prefix: 0, suffix: 0});
  assert.deepEqual(lim('magic', {plusSuffix: 1}), {prefix: 1, suffix: 2}, 'glossary: 1 Prefix and 2 Suffixes when Magic');
  assert.deepEqual(lim('rare', {plusSuffix: 1}), {prefix: 3, suffix: 4}, 'glossary: 3 Prefixes and 4 Suffixes when Rare');
  assert.deepEqual(checker.limits({base: RUBY, rarity: 'rare'}), {prefix: 2, suffix: 2});
  assert.deepEqual(checker.limits({base: RUBY, rarity: 'magic'}), {prefix: 1, suffix: 1});
});

test('checker: what is wrong with an item as it stands', () => {
  const rules = it => checker.problems(it).map(p => p.rule);
  assert.deepEqual(rules(item('rare', [[LIFE], [MANA], [FIRE]])), []);
  assert.deepEqual(rules(item('magic', [[LIFE], [MANA]])), ['too-many-modifiers']);
  assert.deepEqual(rules(item('rare', [[MELEE], [SPELL]])), ['same-group']);
  assert.deepEqual(rules(item('rare', [[LIFE, 0, {crafted: true}], [FIRE, 0, {crafted: true}]])), ['second-crafted']);
  assert.deepEqual(rules(item('rare', [[LIFE, 0, {fractured: true}], [FIRE, 0, {fractured: true}]])), [], 'a Reforged item has several fractured modifiers');
  assert.deepEqual(rules(item('rare', [[FIRE, 0]], {itemLevel: 60})), ['above-item-level'], 'Fire Resistance T1 needs item level 82');
  const des = AMULET.mods.filter(m => m.des);
  const two = {base: AMULET, itemLevel: 82, rarity: 'rare', mods: [{id: des[0].id, tier: 0}, {id: des.find(d => d.groups[0] !== des[0].groups[0]).id, tier: 0}]};
  assert.ok(rules(two).includes('second-desecrated'));
});

test('checker: each tool on the game\'s own terms', () => {
  const use = (it, tools, opts) => checker.use(it, tools, opts), rule = (it, tools, opts) => use(it, tools, opts).rule;
  // Transmutation: Normal only.
  assert.equal(rule(item('magic', [[LIFE]]), ['Orb of Transmutation']), 'wrong-rarity');
  const t = use(item('normal'), ['Orb of Transmutation']);
  assert.ok(t.results.length > 100 && t.results.every(r => r.rarity === 'magic' && r.added && !r.removed));
  assert.ok(Math.abs(t.results.reduce((n, r) => n + r.p, 0) - 1) < 1e-9);
  // Regal: Magic only; a Coronation omen is not obtainable in a challenge league.
  assert.equal(rule(item('rare', [[LIFE]]), ['Regal Orb']), 'wrong-rarity');
  assert.equal(rule(item('magic', [[LIFE]]), ['Regal Orb', 'Omen of Sinistral Coronation']), 'not-in-this-league');
  assert.ok(use(item('magic', [[LIFE]]), ['Regal Orb', 'Omen of Sinistral Coronation'], {league: 'standard'}).results.every(r => r.rarity === 'rare'));
  // Exalted: Rare; a side omen is refused when that side is full; tiered orbs need the item level.
  const fullPrefix = item('rare', [[LIFE], [MANA], [SPIRIT], [FIRE]]);
  assert.equal(rule(item('magic', [[LIFE]]), ['Exalted Orb']), 'wrong-rarity');
  assert.equal(rule(fullPrefix, ['Exalted Orb', 'Omen of Sinistral Exaltation']), 'no-open-slot');
  assert.ok(use(fullPrefix, ['Exalted Orb']).results.every(r => AMULET.mods.find(m => m.id === r.added.id).type === 'suffix'));
  assert.equal(rule(item('rare', [[LIFE, 8]], {itemLevel: 49}), ['Perfect Exalted Orb']), 'item-level-below-minimum');
  assert.equal(rule(item('rare', [[LIFE, 8]], {itemLevel: 34}), ['Greater Exalted Orb']), 'item-level-below-minimum');
  const perfect = use(item('rare', [[FIRE]]), ['Perfect Exalted Orb', 'Omen of Sinistral Exaltation']);
  for (const r of perfect.results) {
    const raw = AMULET.mods.find(m => m.id === r.added.id), level = raw.tiers[r.added.tier].ilvl;
    assert.ok(level >= 50 || !raw.tiers.some(x => x.ilvl >= 50 && x.ilvl <= 82), `${raw.name} at level ${level}`);
  }
  assert.equal(rule(item('rare', [[LIFE]]), ['Exalted Orb', 'Omen of Dextral Annulment']), 'omen-does-not-apply');
  // Omen of Greater Exaltation: two modifiers from one Exalted Orb. It needs two open slots, on the side omen's side
  // when one is used with it; the second modifier is owed and follows at once, drawn like the first.
  const sideOf = r => AMULET.mods.find(m => m.id === r.added.id).type, GREATER = 'Omen of Greater Exaltation';
  const oneOpen = item('rare', [[LIFE], [MANA], [SPIRIT], [FIRE], [COLD]]), lopsided = item('rare', [[LIFE], [MANA], [FIRE]]);   // lopsided: one open prefix, two open suffixes
  assert.equal(rule(oneOpen, ['Exalted Orb', GREATER]), 'needs-two-open-slots');
  assert.ok(use(oneOpen, ['Exalted Orb']).results.length > 0, 'the orb alone still fits');
  assert.equal(rule(lopsided, ['Exalted Orb', GREATER, 'Omen of Sinistral Exaltation']), 'needs-two-open-slots');
  assert.equal(rule(item('rare', [[LIFE], [MANA], [SPIRIT]]), ['Exalted Orb', GREATER, 'Omen of Sinistral Exaltation']), 'no-open-slot');
  assert.equal(rule(item('magic', [[LIFE]]), ['Regal Orb', GREATER]), 'omen-does-not-apply');
  assert.equal(rule(lopsided, ['Exalted Orb', GREATER, GREATER]), 'two-omens');
  assert.equal(rule(lopsided, ['Exalted Orb', 'Omen of Sinistral Exaltation', 'Omen of Dextral Exaltation']), 'two-omens');
  const plainFirst = use(lopsided, ['Greater Exalted Orb', 'Omen of Dextral Exaltation']), first = use(lopsided, ['Greater Exalted Orb', GREATER, 'Omen of Dextral Exaltation']);
  assert.equal(first.results.length, plainFirst.results.length);
  first.results.forEach((r, i) => { assert.equal(r.added.id, plainFirst.results[i].added.id); assert.ok(Math.abs(r.p - plainFirst.results[i].p) < 1e-12); });
  assert.ok(first.results.every(r => r.pending === 1 && r.owed.side === 'suffix' && r.owed.minLevel === 35 && sideOf(r) === 'suffix'));
  assert.ok(first.assumed.some(a => /drawn one after the other/.test(a)), 'what is assumed is said');
  const half = checker.after(lopsided, first.results[0]);
  assert.equal(half.pending, 1); assert.deepEqual(half.owed, {side: 'suffix', minLevel: 35});
  assert.equal(rule(half, ['Exalted Orb']), 'modifiers-owed'); assert.equal(rule(half, ['New base']), 'modifiers-owed'); assert.equal(rule(lopsided, [checker.NEXT_OWED]), 'nothing-owed');
  const second = use(half, [checker.NEXT_OWED]), alone = use(checker.after(lopsided, plainFirst.results[0]), ['Greater Exalted Orb', 'Omen of Dextral Exaltation']);
  assert.equal(second.results.length, alone.results.length);
  second.results.forEach((r, i) => { assert.equal(r.added.id, alone.results[i].added.id); assert.equal(r.added.tier, alone.results[i].added.tier); assert.ok(Math.abs(r.p - alone.results[i].p) < 1e-12); });
  assert.ok(second.results.every(r => sideOf(r) === 'suffix' && r.pending === 0 && !r.owed && r.added.id !== first.results[0].added.id));
  const filled = checker.after(half, second.results[0]);
  assert.equal(filled.pending, 0); assert.equal(filled.owed, null); assert.equal(filled.mods.length, 5); assert.deepEqual(checker.problems(filled), []);
  // Without a side omen any two open slots will do, and the second modifier goes wherever a slot is still open.
  const anywhere = use(lopsided, ['Exalted Orb', GREATER]), onPrefix = anywhere.results.find(r => sideOf(r) === 'prefix');
  assert.ok(anywhere.results.every(r => r.pending === 1 && r.owed.side === null && r.owed.minLevel === 0));
  assert.ok(use(checker.after(lopsided, onPrefix), [checker.NEXT_OWED]).results.every(r => sideOf(r) === 'suffix'), 'the prefix side is full after the first');
  // Annulment: Magic or Rare; never a fractured modifier.
  assert.equal(rule(item('normal'), ['Orb of Annulment']), 'wrong-rarity');
  const locked = item('rare', [[LIFE, 0, {fractured: true}], [MANA], [FIRE]]);
  assert.deepEqual(names(locked, use(locked, ['Orb of Annulment']).results.map(r => ({added: r.removed}))), ['+# to maximum Mana', '+#% to Fire Resistance']);
  assert.equal(rule(item('rare', [[LIFE, 0, {fractured: true}]]), ['Orb of Annulment', 'Omen of Sinistral Annulment']), 'nothing-to-remove');
  // Fracturing Orb.
  const four = [[LIFE], [MANA], [FIRE], [COLD]];
  assert.equal(use(item('rare', four), ['Fracturing Orb']).results.length, 4);
  assert.equal(rule(item('rare', four.slice(0, 3)), ['Fracturing Orb']), 'needs-4-fracturable');
  assert.equal(rule(item('rare', [[LIFE, 0, {fractured: true}], [MANA], [SPIRIT], [FIRE], [COLD]]), ['Fracturing Orb']), 'already-fractured');
  // A crafted modifier counts and can be the one fractured (the glossary's "otherwise behave identically"); the result says it is an assumption.
  const beside = use(item('rare', [[LIFE, 0, {crafted: true}], [MANA], [SPIRIT], [FIRE], [COLD]]), ['Fracturing Orb']);
  assert.equal(beside.results.length, 5); assert.ok(beside.results.every(r => Math.abs(r.p - 0.2) < 1e-12));
  assert.ok(beside.results.some(r => r.fractured.crafted)); assert.ok(beside.assumed.some(a => /a crafted modifier is fracturable like any other/.test(a)));
  assert.equal(rule(item('rare', [[LIFE, 0, {crafted: true}], [MANA], [SPIRIT]]), ['Fracturing Orb']), 'needs-4-fracturable');
  // Desecration. A bone: the right kind for the item, the grade's limits, a Rare item with no desecrated modifier;
  // with a Necromancy omen and a slot open on its side the result is one Unrevealed Desecrated modifier there.
  const NECRO = 'Omen of Dextral Necromancy', three = item('rare', [[LIFE], [MANA], [FIRE]]);
  assert.equal(rule(three, ['Preserved Jawbone', NECRO]), 'wrong-bone'); assert.equal(rule(three, ['Preserved Rib', NECRO]), 'wrong-bone');
  assert.equal(rule(item('magic', [[LIFE]]), ['Preserved Collarbone', NECRO]), 'wrong-rarity');
  assert.equal(rule(three, ['Gnawed Collarbone', NECRO]), 'item-level-above-maximum');
  assert.equal(rule(item('rare', [[STR, 8]], {itemLevel: 39}), ['Ancient Collarbone', NECRO]), 'item-level-below-minimum');
  assert.ok(use(item('rare', [[STR, 8]], {itemLevel: 39}), ['Gnawed Collarbone', NECRO]).results);
  assert.equal(rule(three, ['Preserved Collarbone']), 'desecration-side', 'without the omen the side is not documented');
  assert.equal(use(three, ['Preserved Collarbone']).unsettled !== undefined, true);
  assert.equal(rule(item('rare', [[LIFE], [FIRE], [COLD], [STR]]), ['Preserved Collarbone', NECRO]), 'bone-on-full-side', 'what a bone removes from a full side is not documented');
  assert.equal(rule(three, ['Preserved Collarbone', NECRO, 'Omen of Sinistral Necromancy']), 'two-omens');
  assert.equal(rule(three, ['Preserved Collarbone', NECRO, 'Omen of Abyssal Echoes']), 'omen-does-not-apply');
  assert.equal(rule(three, ['Preserved Collarbone', 'Exalted Orb']), 'one-tool');
  const boned = use(three, ['Ancient Collarbone', NECRO, 'Omen of the Liege']);
  assert.equal(boned.results.length, 1); assert.equal(boned.results[0].p, 1);
  assert.deepEqual(boned.results[0].added, {unrevealed: true, side: 'suffix', lord: 'Amanamu', minLevel: 40});
  const hidden = checker.after(three, boned.results[0]);
  assert.equal(hidden.mods.length, 4); assert.deepEqual(checker.problems(hidden), []);
  assert.equal(rule(hidden, ['Preserved Collarbone', NECRO]), 'already-desecrated');
  // The lich omens: weapons and jewellery. A helmet does not take one; a quiver and a Gnawed bone are not settled.
  const helmet = item('rare', [], {base: HELMET}), quiver = item('rare', [], {base: Object.values(E.BASES).find(b => b.name === 'Quiver')});
  assert.equal(rule(helmet, ['Preserved Rib', NECRO, 'Omen of the Sovereign']), 'omen-does-not-apply');
  assert.equal(rule(quiver, ['Preserved Jawbone', NECRO, 'Omen of the Sovereign']), 'lich-omen-on-quiver');
  assert.equal(rule(item('rare', [[STR, 8]], {itemLevel: 50}), ['Gnawed Collarbone', NECRO, 'Omen of the Sovereign']), 'lich-omen-with-gnawed-bone');
  const belt = item('rare', [], {base: Object.values(E.BASES).find(b => b.name === 'Belt')});
  assert.ok(use(belt, ['Preserved Collarbone', NECRO, 'Omen of the Liege']).assumed.some(a => /a belt takes the lich omens/.test(a)));
  // The reveal: what can come, not how likely. The wanted modifier is possible on its own side, for its own lord,
  // at a level the bone and the item allow, when no modifier of its group is on the item.
  const liege = AMULET.mods.find(m => m.des && m.type === 'suffix' && m.faction === 'Amanamu'), sovereign = AMULET.mods.find(m => m.des && m.type === 'suffix' && m.faction === 'Ulaman');
  const REVEAL = checker.REVEAL, seen = use(hidden, [REVEAL], {wanted: {id: liege.id, tier: 0}});
  assert.equal(seen.oddsUnknown, true); assert.ok(seen.results.every(r => r.p === null && r.removed === hidden.mods[3]));
  assert.deepEqual(seen.results.map(r => r.added.id || 'not asked for'), [liege.id, 'not asked for']);
  assert.deepEqual(use(hidden, [REVEAL], {wanted: {id: sovereign.id, tier: 0}}).results.map(r => r.added.id || 'not asked for'), ['not asked for'], 'another lord\'s modifier cannot come after Omen of the Liege');
  assert.deepEqual(use(hidden, [REVEAL]).results.map(r => r.added.id || 'not asked for'), ['not asked for']);
  const prefixWanted = AMULET.mods.find(m => m.des && m.type === 'prefix');
  assert.deepEqual(use(hidden, [REVEAL], {wanted: {id: prefixWanted.id, tier: 0}}).results.map(r => r.added.id || 'not asked for'), ['not asked for'], 'a prefix cannot come from a suffix');
  assert.ok(use(hidden, [REVEAL, 'Omen of Abyssal Echoes'], {wanted: {id: liege.id, tier: 0}}).assumed.some(a => /second set of three/.test(a)));
  assert.equal(rule(three, [REVEAL]), 'nothing-to-reveal'); assert.equal(rule(hidden, [REVEAL, NECRO]), 'omen-does-not-apply');
  // A modifier of the wanted one's group on the item keeps it out of the reveal ("This item already has a mod of this type").
  const dexInt = AMULET.mods.find(m => m.des && (m.groups || []).includes('Dexterity') && (m.groups || []).includes('Intelligence'));
  const plainHidden = checker.after(item('rare', [[LIFE]]), use(item('rare', [[LIFE]]), ['Preserved Collarbone', NECRO]).results[0]);
  const withDex = checker.after(item('rare', [[LIFE], [DEX]]), use(item('rare', [[LIFE], [DEX]]), ['Preserved Collarbone', NECRO]).results[0]);
  assert.deepEqual(use(plainHidden, [REVEAL], {wanted: {id: dexInt.id, tier: 0}}).results.map(r => r.added.id || 'not asked for'), [dexInt.id, 'not asked for']);
  assert.deepEqual(use(withDex, [REVEAL], {wanted: {id: dexInt.id, tier: 0}}).results.map(r => r.added.id || 'not asked for'), ['not asked for']);
  const revealed = checker.after(hidden, seen.results[0]), unasked = checker.after(hidden, seen.results[1]);
  assert.equal(revealed.mods[3].id, liege.id); assert.deepEqual(unasked.mods[3], {crafted: false, fractured: false, unknownDesecrated: true, side: 'suffix'});
  assert.deepEqual(checker.problems(unasked), []); assert.equal(rule(unasked, ['Preserved Collarbone', NECRO]), 'already-desecrated');
  // Omen of Light: the Annulment removes the desecrated modifier and nothing else, revealed or not.
  for (const it of [hidden, revealed, unasked]) {
    const gone = use(it, ['Orb of Annulment', 'Omen of Light']);
    assert.equal(gone.results.length, 1); assert.equal(gone.results[0].p, 1); assert.equal(gone.results[0].removed, it.mods[3]);
    assert.ok(use(checker.after(it, gone.results[0]), ['Preserved Collarbone', NECRO]).results, 'and a bone can be used again');
  }
  assert.equal(rule(three, ['Orb of Annulment', 'Omen of Light']), 'nothing-to-remove');
  assert.equal(use(unasked, ['Orb of Annulment']).results.length, 4, 'without the omen it is one of four');
  // Neither unnamed modifier can be fractured, and Omen of Whittling cannot be judged while one is on the item.
  const five = Object.assign({}, unasked, {mods: unasked.mods.concat([{id: idOf(COLD), tier: 0, crafted: false, fractured: false}])});
  assert.equal(use(five, ['Fracturing Orb']).results.length, 4); assert.equal(rule(unasked, ['Chaos Orb', 'Omen of Whittling']), 'whittling-level-unknown');
  // Two steps of the planner's own: a fresh Normal base, and another item like the one the craft started from.
  const bought = item('magic', [[LIFE, 2]]), worked = item('rare', [[LIFE, 2], [MANA], [FIRE]], {corrupted: true});
  const fresh = use(worked, [checker.NEW_BASE]).results;
  assert.equal(fresh.length, 1); assert.deepEqual([checker.after(worked, fresh[0]).rarity, checker.after(worked, fresh[0]).mods.length, checker.after(worked, fresh[0]).corrupted], ['normal', 0, false]);
  assert.equal(rule(worked, [checker.SAME_ITEM]), 'no-starting-item');
  const again = use(worked, [checker.SAME_ITEM], {start: bought});
  assert.equal(again.results.length, 1); assert.equal(again.results[0].p, 1); assert.ok(again.assumed.some(a => /can be bought/.test(a)));
  const back = checker.after(worked, again.results[0]);
  assert.deepEqual([back.rarity, back.corrupted, back.mods.length, back.mods[0].id, back.mods[0].tier], ['magic', false, 1, idOf(LIFE), 2]);
  assert.notEqual(back.mods[0], bought.mods[0], 'a copy, not the same object');
  assert.equal(rule(Object.assign({}, worked, {corrupted: false, pending: 1}), [checker.SAME_ITEM], {start: bought}), 'modifiers-owed');
  assert.equal(rule(worked, [checker.SAME_ITEM], {start: item('magic', [[LIFE], [MANA]])}), 'starting-item-cannot-exist');
  assert.equal(rule(worked, [checker.SAME_ITEM, 'Exalted Orb'], {start: bought}), 'locked-item', 'only on its own');
  // Everything is refused on a corrupted, sanctified or mirrored item.
  for (const flag of ['corrupted', 'sanctified', 'mirrored']) assert.equal(rule(item('rare', four, {[flag]: true}), ['Exalted Orb']), 'locked-item');
  assert.equal(rule(item('rare', four), ['Exalted Orb', 'Orb of Annulment']), 'one-tool');
  assert.equal(rule(item('rare', four), ['Mirror of Kalandra']), 'unknown-tool');
});

test('checker: essences, with the cases players reported', () => {
  const rule = (it, tools) => checker.use(it, tools).rule, use = (it, tools) => checker.use(it, tools);
  // On a Magic item: becomes Rare, the modifier is crafted.
  const up = use(item('magic', [[FIRE, 2]]), ['Essence of the Body']);
  assert.equal(up.results.length, 1); assert.equal(up.results[0].rarity, 'rare'); assert.equal(up.results[0].added.crafted, true);
  assert.equal(up.results[0].added.id, idOf(LIFE));
  assert.equal(rule(item('rare', [[FIRE, 2]]), ['Essence of the Body']), 'wrong-rarity');
  assert.equal(rule(item('magic', [[FIRE, 2, {crafted: true}]]), ['Essence of the Body']), 'second-crafted', 'refused, not replaced');
  assert.equal(rule(item('magic', [[LIFE, 8]]), ['Essence of the Body']), 'same-group');
  // Modifier level 38 on an item of level 30: allowed, on a player's report, and named as an assumption. Within the item's level nothing is assumed.
  const above = use(item('magic', [[FIRE, 7]], {itemLevel: 30}), ['Essence of the Body']);
  assert.equal(above.results.length, 1); assert.deepEqual(above.assumed, ['an essence gives its modifier on an item below that modifier\'s level']);
  assert.deepEqual(use(item('magic', [[FIRE, 7]], {itemLevel: 38}), ['Essence of the Body']).assumed, []);
  assert.equal(rule(item('magic', [[FIRE, 2]]), ['Essence of the Body', 'Omen of Dextral Crystallisation']), 'omen-does-not-apply');
  // On a Rare item: one modifier is replaced. On an amulet Essence of Hysteria gives "Damage taken Recouped as Life" (a suffix).
  const swap = ['Essence of Hysteria'], sin = swap.concat(['Omen of Sinistral Crystallisation']), dex = swap.concat(['Omen of Dextral Crystallisation']);
  assert.equal(rule(item('magic', [[STR]]), swap), 'wrong-rarity');
  const two = item('rare', [[LIFE], [STR]]);
  assert.equal(use(two, swap).results.length, 2, 'without an omen either modifier can be the one replaced');
  assert.deepEqual(use(two, dex).results.map(r => r.removed.id), [idOf(STR)]);
  assert.deepEqual(use(two, sin).results.map(r => r.removed.id), [idOf(LIFE)], 'a suffix essence can replace a prefix when a suffix slot is open');
  // Players: it removes one even when slots are open; with its own side full the removal comes from that side,
  // and an omen pointing at the other side makes the game refuse.
  const fullSuffix = item('rare', [[LIFE], [STR], [DEX], [FIRE]]);
  assert.deepEqual(use(fullSuffix, swap).results.map(r => r.removed.id).sort(), [idOf(STR), idOf(DEX), idOf(FIRE)].sort());
  assert.equal(rule(fullSuffix, sin), 'omen-points-away');
  // Players: refused when a modifier of the same group is on the item, even if it is the one that would be removed.
  assert.equal(rule(item('rare', [[LIFE], [RECOUP, 4]]), dex), 'same-group');
  assert.equal(rule(item('rare', [[LIFE], [RECOUP, 4], [STR]]), sin), 'same-group', 'also when another modifier would be the one removed');
  assert.equal(rule(item('rare', [[LIFE, 0, {crafted: true}], [STR]]), dex), 'second-crafted');
  assert.equal(rule(item('rare', [[LIFE], [STR, 0, {fractured: true}]]), dex), 'nothing-to-remove');
});

// ---------- 2. replaying the simulator's traces ----------

const GOLDEN = JSON.parse(fs.readFileSync(path.join(__dirname, 'golden/traces.json'), 'utf8')).crafts.map(c => c.seed);
function replayCrafts(seeds, trials, maxActions) {
  const byRule = {}, examples = {}; let steps = 0, count = 0;
  for (const seed of seeds) {
    const craft = randomCraft(E, seed), C = contextOf(E, craft), S = strategyOf(E, C, craft);
    const run = E.runStrategy(C, S, trials, craft.trialSeed, 0, 1, {trace: true, maxActions});
    for (const trial of run.trials) {
      count++; steps += trial.trace.length;
      const started = checker.problems(bridge.itemOf(E, C, E.craftStart(C))).length > 0;
      // An item the rules do not allow to exist must not be crafted on.
      if (started) assert.equal(trial.operations, 0, `seed ${seed}: the engine crafted on an item the checker calls impossible`);
      for (const f of bridge.replayTrial(E, C, trial)) {
        if (f.step < 0) continue;
        byRule[f.rule] = (byRule[f.rule] || 0) + 1;
        examples[f.rule] = examples[f.rule] || `seed ${seed}, ${craft.base}, item level ${craft.itemLvl}, step ${f.step} (${f.tools.join(' + ')}): ${f.text}`;
      }
    }
  }
  return {byRule, examples, steps, trials: count};
}
// Known defects the replay meets in real plans would be listed here. There are none.
const REPLAY_DEFECTS = {};
const REPLAY = replayCrafts(GOLDEN.concat(Array.from({length: 500}, (_, i) => 50001 + SHIFT + i)), 4, 150);

test('every step of 2,080 traced trials is one the checker allows, with a result it lists and the same item afterwards', () => {
  assert.ok(REPLAY.steps > 100000, `${REPLAY.steps} steps replayed`);
  const unexpected = Object.keys(REPLAY.byRule).filter(rule => !(rule in REPLAY_DEFECTS));
  assert.deepEqual(unexpected.map(rule => `${rule} x${REPLAY.byRule[rule]}: ${REPLAY.examples[rule]}`), []);
});

test('the replay notices a wrong trace: seven ways of falsifying a true one are each caught', () => {
  // A true trace, made step by step with the engine's own rule functions on an amulet.
  const C = Object.assign(E.planContext(AMULET, [], [], [], 82, 'normal', 'custom'), {league: 'challenge'});
  const menu = E.craftMenu(C), find = (kind, side, orb) => menu.find(a => a.kind === kind && (side == null || a.side === side) && (orb == null || a.orb === orb));
  const plainOrb = {transmute: 'transmute', regal: 'regal'};
  const R = E.mulberry(21), trace = []; let st = E.craftStart(C);
  const step = a => {
    const r = E.craftDraw(C, st, a, R); assert.ok(!r.refusal, `${a.kind}: ${r.refusal}`);
    st = E.craftResultState(st, r);
    trace.push({kind: a.kind, side: a.side || null, ledger: {...a.ledger}, removed: r.removed, added: r.added, fractured: r.fractured ? r.fractured.id : null, state: st});
  };
  [find('transmute', 'any', plainOrb.transmute), find('regal', 'any', plainOrb.regal), find('exalt', 'prefix', 'exalt'), find('exalt', 'suffix', 'exalt'), find('fracture')].forEach(step);
  step(E.legalCraftActions(C, st).find(a => a.kind === 'annul' && a.side !== 'any'));
  const truth = JSON.parse(JSON.stringify({trace}));
  assert.deepEqual(bridge.replayTrial(E, C, truth), [], 'the true trace is clean');

  const at = kind => truth.trace.findIndex(s => s.kind === kind), other = side => side === 'prefix' ? 'suffix' : 'prefix';
  const omenOf = {exalt: {prefix: 'omen:sin_exalt', suffix: 'omen:dex_exalt'}, annul: {prefix: 'omen:sin_annul', suffix: 'omen:dex_annul'}};
  const falsified = {
    'the added modifier is missing from the item afterwards': t => { t.trace[2].state.mods.pop(); },
    'an extra modifier is slipped into the item': t => { t.trace[1].state.mods.push({...t.trace[3].added}); },
    'a different orb is charged than the one that did the work': t => { t.trace[2].ledger = {'orb:transmute': 1}; },
    'the item is still Magic after a Regal Orb': t => { t.trace[at('regal')].state.rarity = 'magic'; },
    'a prefix is added under the omen that allows only suffixes': t => { t.trace[2].ledger = {'orb:exalt': 1, [omenOf.exalt.suffix]: 1}; },
    'an Annulment removes a modifier from the side its omen does not allow': t => { const s = t.trace[at('annul')]; s.ledger = {'orb:annul': 1, [omenOf.annul[other(s.side)]]: 1}; },
    'the Fracturing Orb fractures a modifier that is not on the item': t => { t.trace[at('fracture')].fractured = 'not-on-the-item'; },
  };
  for (const [what, falsify] of Object.entries(falsified)) {
    const t = JSON.parse(JSON.stringify(truth)); falsify(t);
    assert.ok(bridge.replayTrial(E, C, t).length > 0, `not caught: ${what}`);
  }
});

// ---------- 3. every action on random items ----------

function compareOnWalks(seed, walks) {
  const R = prng(seed), bases = Object.values(E.BASES), kinds = {}, examples = {}; let compared = 0, agreedAllowed = 0, agreedRefused = 0, boughtAgain = 0, startedOver = 0;
  for (let i = 0; i < walks; i++) {
    const base = pick(R, bases), opts = {extraSuffix: R() < 0.2 && E.canSocketAugment(base), extraCrafted: R() < 0.15 && E.canSocketAugment(base)};
    const itemLvl = pick(R, [12, 20, 34, 35, 44, 49, 50, 64, 82, 86]);
    // One walk in four starts from a bought item that can be bought again; three in ten can start over on a fresh base.
    const start = R() < 0.25 ? randomStart(E, R, base, itemLvl, opts) : null;
    if (R() < 0.3) opts.basePrice = 5;
    if (start) opts.startPrice = 7;
    // Three walks in ten are after a desecrated modifier and give a chance for the reveal, so the reveal is a step
    // the engine takes; in the others an unrevealed modifier stays unrevealed.
    const wanted = R() < 0.3 ? randomDesWanted(E, R, base, itemLvl) : null;
    if (wanted) opts.desChance = pick(R, [0.05, 0.3, 1]);
    const C = Object.assign(E.planContext(base, start ? start.mods : [], [], wanted ? [wanted] : [], itemLvl, start ? start.rarity : 'normal', start ? 'finish' : 'custom', opts), {league: pick(R, ['challenge', 'standard'])});
    let st = E.craftStart(C);
    // Some walks start from an item nobody crafted here: corrupted, or with a fractured or crafted modifier.
    for (let step = 0, len = Math.floor(R() * 11); step <= len; step++) {
      const probe = R() < 0.03 ? Object.assign({}, st, {[pick(R, ['corrupted', 'sanctified', 'mirrored'])]: true}) : st;
      for (const a of E.craftMenu(C)) {
        const r = bridge.compareAction(E, C, probe, a); compared++;
        if (a.kind === 'rebuy') boughtAgain++; if (a.kind === 'restart') startedOver++;
        if (r.agree) { if (r.engineReason) agreedRefused++; else agreedAllowed++; continue; }
        const key = r.kind + '/' + (r.kind === 'engine-refuses-allowed' ? r.engineReason : r.rule || 'chances');
        kinds[key] = (kinds[key] || 0) + 1;
        examples[key] = examples[key] || `${base.name}, item level ${C.itemLvl}, ${probe.rarity} [${probe.mods.map(m => m.name).join('; ')}], ${r.tools.join(' + ')}: ${r.text || JSON.stringify({result: r.result, engine: r.engine, checker: r.checker})}`;
      }
      const legal = E.legalCraftActions(C, st); if (!legal.length) break;
      st = E.craftResultState(st, E.craftDraw(C, st, pick(R, legal), R));
      if (R() < 0.08 && st.mods.length) { const m = pick(R, st.mods), flag = pick(R, ['fractured', 'crafted']); if (!st.mods.some(x => x[flag])) st = Object.assign({}, st, {mods: st.mods.map(x => x === m ? Object.assign({}, x, {[flag]: true}) : x)}); }
      // Now and then a desecrated modifier is on the item, as after a bone: the rules treat it differently (it cannot be fractured).
      if (R() < 0.08 && st.rarity === 'rare' && !st.mods.some(x => x.des)) {
        const des = base.mods.filter(m => m.des && m.tiers.some(t => t.ilvl <= C.itemLvl));
        const raw = des.length ? pick(R, des) : null, added = raw && E.sMod(raw, raw.tiers.findIndex(t => t.ilvl <= C.itemLvl));
        if (added && E.legalAdd(st, added, C.cap)) st = Object.assign({}, st, {mods: st.mods.concat([added])});
      }
    }
  }
  return {kinds, examples, compared, agreedAllowed, agreedRefused, boughtAgain, startedOver};
}
const COMPARE = compareOnWalks(8801 + SHIFT, 1500);

test('on 1,500 random walks the engine and the checker agree on every action: allowed or refused, and every result\'s chance', () => {
  assert.ok(COMPARE.compared > 250000, `${COMPARE.compared} comparisons`);
  assert.ok(COMPARE.agreedAllowed > 20000 && COMPARE.agreedRefused > 100000, `${COMPARE.agreedAllowed} allowed by both, ${COMPARE.agreedRefused} refused by both`);
  const unexpected = Object.keys(COMPARE.kinds).filter(k => !(k in PLANNER_CHOICES) && !(k in KNOWN_DEFECTS));
  assert.deepEqual(unexpected.map(k => `${k} x${COMPARE.kinds[k]}: ${COMPARE.examples[k]}`), []);
  // The planner's own restriction is met, so the comparison is not blind to that kind of difference.
  assert.ok(COMPARE.kinds['engine-refuses-allowed/unsafe_essence_replacement'] > 0);
  assert.ok(COMPARE.boughtAgain > 300 && COMPARE.startedOver > 300, `${COMPARE.boughtAgain} comparisons of buying again, ${COMPARE.startedOver} of starting over`);
});

// ---------- 4. can such an item exist? ----------

function compareItems(seed, count) {
  const R = prng(seed), bases = Object.values(E.BASES), kinds = {}, examples = {}; let agree = 0, legal = 0;
  for (let i = 0; i < count; i++) {
    const base = pick(R, bases), plus = R() < 0.2 && E.canSocketAugment(base), astrid = R() < 0.15 && E.canSocketAugment(base), itemLvl = pick(R, [35, 64, 82, 86]);
    const C = Object.assign(E.planContext(base, [], [], [], itemLvl, 'normal', 'custom', {extraSuffix: plus, extraCrafted: astrid}), {league: 'challenge'});
    const rarity = pick(R, ['normal', 'magic', 'rare', 'rare', 'rare']), n = rarity === 'normal' ? (R() < 0.1 ? 1 : 0) : Math.floor(R() * (rarity === 'magic' ? 4 : 8));
    const usable = base.mods.filter(m => !m.essOnly && !m.blood && !m.tree && m.tiers.some(t => t.ilvl <= itemLvl)), mods = [];
    for (let k = 0; k < n && usable.length; k++) {
      const raw = pick(R, usable), tiers = raw.tiers.map((t, ti) => ti).filter(ti => raw.tiers[ti].ilvl <= itemLvl);
      mods.push(E.sMod(raw, pick(R, tiers), {crafted: !raw.des && R() < 0.12, fractured: !raw.des && R() < 0.15}));
    }
    const st = {rarity, mods}, mine = E.simStateError(st, C.cap), theirs = checker.problems(bridge.itemOf(E, C, st));
    if (!mine && !theirs.length) { agree++; legal++; continue; }
    if (mine && theirs.length) { agree++; continue; }
    const key = mine ? `engine-refuses-item/${mine}/${rarity}${plus ? '+suffix' : ''}/${mods.filter(m => m.fractured).length > 1 ? 'several-fractured' : 'other'}` : `engine-allows-item/${theirs.map(p => p.rule).join('+')}`;
    kinds[key] = (kinds[key] || 0) + 1;
    examples[key] = examples[key] || `${base.name}, ${rarity} [${mods.map(m => m.name + (m.fractured ? ' (fractured)' : '') + (m.crafted ? ' (crafted)' : '')).join('; ')}]`;
  }
  return {kinds, examples, agree, legal};
}
const ITEMS = compareItems(4407 + SHIFT, 6000);

test('6,000 random items, legal or not: the engine and the checker agree on which can exist', () => {
  assert.ok(ITEMS.legal > 800 && ITEMS.agree - ITEMS.legal > 1500, `${ITEMS.legal} legal and ${ITEMS.agree - ITEMS.legal} illegal by both`);
  assert.deepEqual(Object.keys(ITEMS.kinds).map(k => `${k} x${ITEMS.kinds[k]}: ${ITEMS.examples[k]}`), []);
});

// ---------- 5. known defects, as expected failures ----------

const todo = (issue, name, fn) => test(`known defect (${issue}): ${name}`, {todo: 'fixed in the state-rules branch'}, fn);

test('an item with two fractured modifiers can exist (a Reforged item has one for every Forgemark)', () => {
  const C = E.planContext(AMULET, [], [], [], 82, 'normal', 'custom');
  const two = {rarity: 'rare', mods: [E.sMod(AMULET.mods.find(m => m.id === idOf(LIFE)), 0, {fractured: true}), E.sMod(AMULET.mods.find(m => m.id === idOf(FIRE)), 0, {fractured: true})]};
  assert.deepEqual(checker.problems(bridge.itemOf(E, C, two)), []);
  assert.equal(E.simStateError(two, C.cap), null);
});

test('an item with the rune Astrid\'s Creativity ("Can have 1 additional Crafted Modifier") holds two crafted modifiers', () => {
  const C = E.planContext(HELMET, [], [], [], 82, 'normal', 'custom', {extraCrafted: true});
  const pick2 = HELMET.mods.filter(m => !m.des).slice(0, 12), a = pick2.find(m => m.type === 'prefix'), b = pick2.find(m => m.type === 'suffix');
  const two = {rarity: 'rare', mods: [E.sMod(a, 0, {crafted: true}), E.sMod(b, 0, {crafted: true})]};
  assert.equal(C.extraCrafted, true, 'the engine has an input for the rune');
  assert.equal(E.simStateError(two, C.cap), null);
  assert.deepEqual(checker.problems(bridge.itemOf(E, C, two)), []);
  const plain = E.planContext(HELMET, [], [], [], 82, 'normal', 'custom');
  assert.equal(E.simStateError(two, plain.cap), 'illegal_affix_state', 'without the rune: one crafted modifier');
  assert.deepEqual(checker.problems(bridge.itemOf(E, plain, two)).map(p => p.rule), ['second-crafted']);
});

test('a Magic item with "+1 Suffix Modifier allowed" holds one prefix and two suffixes (the glossary\'s own example)', () => {
  const C = E.planContext(HELMET, [], [], [], 82, 'normal', 'custom', {extraSuffix: true});
  const suffixes = HELMET.mods.filter(m => !m.des && m.type === 'suffix'), other = suffixes.find(m => !m.groups.some(g => suffixes[0].groups.includes(g)) && m !== suffixes[0]);
  const st = {rarity: 'magic', mods: [E.sMod(suffixes[0], 0), E.sMod(other, 0)]};
  assert.deepEqual(checker.problems(bridge.itemOf(E, C, st)), []);
  assert.equal(E.simStateError(st, C.cap), null);
});

test('a bone can be used on an item with no open slot: the glossary says a random modifier is then removed', () => {
  const des = AMULET.mods.find(m => m.des && m.type === 'prefix'), target = E.flatten(des, 0);
  const mods = [LIFE, MANA, SPIRIT, FIRE, COLD, STR].map(n => E.sMod(AMULET.mods.find(m => m.id === idOf(n)), 0));
  const attempt = E.desAttempt(AMULET, [target], {rarity: 'rare', itemLvl: 82, mods});
  assert.equal(attempt.status, 'ready'); assert.equal(attempt.removesRandom, true);
  assert.match(attempt.risk, /removes one random modifier/);
  E.resetLedger();
  assert.match(E.desecrateStep(AMULET, [target], {rarity: 'rare', itemLvl: 82, mods}).p, /<b>Risky:<\/b>/);
  // Only the target's side full, the other side open: not documented, so still not scheduled.
  const sideFull = E.desAttempt(AMULET, [target], {rarity: 'rare', itemLvl: 82, mods: mods.slice(0, 4)});
  assert.equal(sideFull.status, 'blocked'); assert.equal(sideFull.code, 'target_side_full');
  assert.match(sideFull.reason, /not documented/);
  // With room on the target's side nothing is removed.
  const open = E.desAttempt(AMULET, [target], {rarity: 'rare', itemLvl: 82, mods: mods.slice(1)});
  assert.equal(open.status, 'ready'); assert.equal(open.removesRandom, false); assert.equal(open.risk, null);
});

test('faction omens: offered on weapons, rings, amulets and (on the maintainer\'s word) belts; not on quivers', () => {
  const byName = name => Object.values(E.BASES).find(b => b.name === name);
  const withFaction = () => ({faction: 'Amanamu'});      // any target of one of the three lords
  for (const name of ['Ring', 'Amulet', 'Two Hand Mace', 'Wand']) {
    const base = byName(name), r = E.desOmenFor(base, withFaction(base));
    assert.ok(r.omen, name); assert.equal(r.omenNote, null, name);
  }
  const belt = byName('Belt'), b = E.desOmenFor(belt, withFaction(belt));
  assert.ok(b.omen); assert.match(b.omenNote, /reported to work by the planner's maintainer/);
  const quiver = byName('Quiver'), q = E.desOmenFor(quiver, withFaction(quiver));
  assert.equal(q.omen, null); assert.equal(q.omenOK, false); assert.equal(q.sk, 'weapon', 'a quiver still takes a Jawbone');
  for (const name of ['Helmet (STR)', 'Body Armour (INT)', 'Focus', 'Ruby']) assert.equal(E.desOmenFor(byName(name), withFaction(byName(name)) ).omen, null, name);
});

test('the trial loop carries out no step the checker refuses, whatever policy asks for it', () => {
  const extra = 'globalThis.__script=null;nextCraftAction=function(C,P,st,rt){return __script.shift()(st);};';
  const S = createEngine({extra}), C = Object.assign(S.planContext(S.BASES['2'], [], [], [], 30, 'normal', 'custom'), {league: 'challenge'});
  const policy = {version: 1, stages: {}, scope: 'full', S: {label: 'scripted'}, all: [], desTargets: []};
  const transmute = () => ({kind: 'transmute', side: 'any', minLvl: 0, ledger: {'orb:transmute': 1}});
  const regal = () => ({kind: 'regal', side: 'any', minLvl: 0, ledger: {'orb:regal': 1}});
  const perfect = () => ({kind: 'exalt', orb: 'pexalt', side: 'prefix', minLvl: 50, ledger: {'orb:pexalt': 1, 'omen:sin_exalt': 1}});
  const end = () => ({kind: 'terminal', status: 'failed', reason: 'script_end'});
  for (const script of [[transmute, transmute, end], [regal, end], [transmute, regal, perfect, end], [transmute, perfect, end]]) {
    S.context.__script = script.slice();
    const trial = S.simTrial(C, policy, S.mulberry(4), {trace: true});
    assert.deepEqual(bridge.replayTrial(S, C, trial).map(f => f.rule), []);
    assert.equal(trial.status, 'failed'); assert.notEqual(trial.reason, 'script_end', 'the misused step was refused, not carried out');
  }
});

test('an essence on an item below its modifier\'s level: the engine and the checker allow it with the same result; set to keep within the level, the engine refuses it', () => {
  // (That the two agree on random items, essences above the item's level among them, is what the 1,500 walks above check.)
  const raw = n => AMULET.mods.find(m => m.id === idOf(n)), at = (level, opts) => Object.assign(E.planContext(AMULET, [], [], [], level, 'normal', 'custom', opts || {}), {league: 'challenge'});
  const magic = {rarity: 'magic', mods: [E.sMod(raw(FIRE), 7)]}, rare = {rarity: 'rare', mods: [E.sMod(raw(FIRE), 7), E.sMod(raw(LIFE), 8)]};
  let above = 0, within = 0;
  for (const level of [12, 30, 37, 38, 60, 82]) for (const [st, kind] of [[magic, 'essence_upgrade'], [rare, 'essence_replace']]) {
    const free = at(level), kept = at(level, {essencesBelowLevel: false});
    for (const a of E.craftMenu(free).filter(x => x.kind === kind && (kind === 'essence_upgrade' || x.random) && !x.abyss)) {
      const r = bridge.compareAction(E, free, st, a), needs = raw2(a).tiers[a.output.ti].ilvl;
      assert.equal(r.agree, true, `${a.essence} at item level ${level}: ${r.kind} ${r.engineReason || ''} ${r.rule || ''}`);
      if (r.engineReason) continue;
      const strict = E.craftRefusal(kept, st, E.craftMenu(kept).find(x => x.kind === a.kind && x.essence === a.essence && x.targetId === a.targetId && x.side === a.side && !!x.random === !!a.random));
      assert.equal(strict, needs > level ? 'essence_above_item_level' : null, `${a.essence} (modifier level ${needs}) at item level ${level}`);
      if (needs > level) above++; else within++;
    }
  }
  assert.ok(above > 40 && within > 40, `${above} essence steps above the item's level, ${within} within it`);
  function raw2(a) { return AMULET.mods.find(m => m.id === a.targetId); }
});

test('an essence swap is refused when the item already has a modifier of the essence\'s group, even the one it would remove', () => {
  assert.equal(REPLAY.byRule['same-group'] || 0, 0, REPLAY.examples['same-group']);
  assert.equal(COMPARE.kinds['engine-allows-refused/same-group'] || 0, 0, COMPARE.examples['engine-allows-refused/same-group']);
  const C = Object.assign(E.planContext(AMULET, [], [], [], 82, 'normal', 'custom'), {league: 'challenge'});
  const raw = n => AMULET.mods.find(m => m.id === idOf(n));
  const st = {rarity: 'rare', mods: [E.sMod(raw(LIFE), 0), E.sMod(raw(RECOUP), 4)]};
  const hysteria = E.craftMenu(C).find(a => a.kind === 'essence_replace' && a.essence === 'Essence of Hysteria' && a.side === 'suffix');
  assert.equal(E.craftRefusal(C, st, hysteria) !== null, true);
});
