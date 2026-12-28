'use strict';
// The common orbs as actions of the rule functions: Annulment without an omen, Augmentation, the Greater and Perfect
// grades, Chaos Orbs with their omens, the Orb of Alchemy, Exalted Orbs with Omen of Greater Exaltation, starting
// over on a fresh base or on another bought item, and desecration (bones, the reveal, Omen of Light).
// tests/rules-checker.test.cjs puts all of them to the independent checker on random items; these are the worked cases.
const test = require('node:test');
const assert = require('node:assert/strict');
const {createEngine, planItem} = require('../engine.cjs');
const {prng, randomStart, randomDesWanted} = require('./support/random-crafts.cjs');
const checker = require('./checker/rules.cjs');
const bridge = require('./checker/bridge.cjs');

const E = createEngine();
const AMULET = E.BASES['2'];
const raw = name => AMULET.mods.find(m => m.name === name && !m.des);
const mod = (name, ti = 0, extra) => E.sMod(raw(name), ti, extra);
const LIFE = '+# to maximum Life', MANA = '+# to maximum Mana', SPIRIT = '+# to Spirit';
const FIRE = '+#% to Fire Resistance', COLD = '+#% to Cold Resistance', STR = '+# to Strength', DEX = '+# to Dexterity';
const context = (itemLvl = 82, opts) => Object.assign(E.planContext(AMULET, [], [], [], itemLvl, 'normal', 'custom', opts), {league: 'challenge'});
const item = (rarity, mods = [], flags = {}) => ({rarity, mods, corrupted: false, sanctified: false, mirrored: false, ...flags});
const action = (C, pred) => { const a = E.craftMenu(C).find(pred); assert.ok(a, 'the action is in the menu'); return a; };
const total = list => list.reduce((n, o) => n + o.p, 0);
const near = (a, b, why) => assert.ok(Math.abs(a - b) < 1e-9, `${why}: ${a} vs ${b}`);
const levelOf = m => raw(AMULET.mods.find(x => x.id === m.id).name).tiers[m.ti].ilvl;

test('the menu: 119 actions on an amulet, and starting over when there is a base price; each names what it uses up', () => {
  const C = context(82, {basePrice: 5}), menu = [...E.craftMenu(C)], count = kind => menu.filter(a => a.kind === kind).length;
  assert.equal(count('transmute'), 3); assert.equal(count('augment'), 3); assert.equal(count('regal'), 9);
  assert.equal(count('exalt'), 18); assert.equal(count('annul'), 4); assert.equal(count('chaos'), 12);
  assert.equal(count('desecrate'), 9); assert.equal(count('reveal'), 2);
  assert.equal(count('alch'), 1); assert.equal(count('roll'), 1); assert.equal(count('fracture'), 1); assert.equal(count('restart'), 1);
  // Five essences and alloys with one outcome, and Essence of the Abyss, work on a Rare amulet. Each of the five comes twice as the tested strategies use it (with either
  // Crystallisation omen, only when exactly one modifier can be hit) and three times as the game has it (a random
  // removal: with either omen, and with none). Essence of the Abyss comes only as the game has it.
  const swaps = menu.filter(a => a.kind === 'essence_replace'), random = swaps.filter(a => a.random);
  assert.deepEqual([...new Set(swaps.map(a => a.essence))].sort(), ['Essence of Hysteria', 'Essence of the Abyss', 'Essence of the Breach', 'Perfect Essence of Enhancement', 'Runic Alloy', 'Sovereign Alloy']);
  assert.equal(swaps.length, 28); assert.equal(random.length, 18);
  assert.deepEqual(random.map(a => `${a.side} ${Object.keys(a.ledger).length}`).sort(), Array(6).fill(['any 1', 'prefix 2', 'suffix 2']).flat().sort());
  assert.ok(random.every(a => a.ledger['ess:' + a.essence] === 1 && (a.side === 'any' || a.ledger[a.side === 'prefix' ? 'omen:sin_cryst' : 'omen:dex_cryst'] === 1)));
  assert.equal(count('essence_upgrade'), 21);
  // A Forgemark of each grade (which modifier it replaces is chosen per item), the two Bloodvials that have modifiers for amulets, and the Reforge.
  assert.equal(count('mark'), 6); assert.equal(count('reforge'), 1);
  assert.deepEqual(menu.filter(a => a.kind === 'mark' && a.grade === 'blood').map(a => a.tool), ['Bloodvial of Rithva', 'Bloodvial of Sevira']);
  assert.equal(menu.length, 120); assert.equal(E.craftMenu(context()).length, 119);
  // Every Exalted Orb comes alone, with a side omen, with Omen of Greater Exaltation, and with both.
  const twice = menu.filter(a => a.kind === 'exalt' && a.two);
  assert.equal(twice.length, 9); assert.ok(twice.every(a => a.ledger['omen:greater_exalt'] === 1));
  assert.ok(menu.every(a => a.two ? a.kind === 'exalt' : !('omen:greater_exalt' in a.ledger)), 'the omen goes with Exalted Orbs only');
  assert.deepEqual(twice.map(a => `${a.orb} ${a.side} ${Object.keys(a.ledger).length}`).sort(),
    ['exalt', 'gexalt', 'pexalt'].flatMap(o => [`${o} any 2`, `${o} prefix 3`, `${o} suffix 3`]).sort());
  assert.equal(E.craftMenu(context()).filter(a => a.kind === 'restart').length, 0, 'no base price, no starting over');
  // The grades' minimum levels are the client's numbers.
  const lvl = (kind, orb) => menu.find(a => a.kind === kind && a.orb === orb).minLvl;
  assert.deepEqual([lvl('transmute', 'gtransmute'), lvl('transmute', 'ptransmute'), lvl('augment', 'gaug'), lvl('augment', 'paug')], [44, 70, 44, 70]);
  assert.deepEqual([lvl('regal', 'gregal'), lvl('regal', 'pregal'), lvl('chaos', 'gchaos'), lvl('chaos', 'pchaos'), lvl('exalt', 'gexalt'), lvl('exalt', 'pexalt')], [35, 50, 35, 50, 35, 50]);
  for (const a of menu) if (a.kind !== 'roll' && a.kind !== 'reforge' && !(a.kind === 'reveal' && !a.echoes)) assert.ok(Object.keys(a.ledger).length >= 1, a.kind);
  assert.equal(E.ORBS.gtransmute.n, 'Greater Orb of Transmutation'); assert.equal(E.ORBS.gaug.n, 'Greater Orb of Augmentation');
});

test('Orb of Annulment without an omen: any modifier that is not fractured, equal chances', () => {
  const C = context(), plain = action(C, a => a.kind === 'annul' && a.side === 'any');
  assert.deepEqual({...plain.ledger}, {'orb:annul': 1});
  const st = item('rare', [mod(LIFE), mod(MANA, 0, {fractured: true}), mod(FIRE), mod(COLD)]);
  const outcomes = E.craftOutcomes(C, st, plain);
  assert.deepEqual([...outcomes].map(o => o.removed.id).sort(), [raw(LIFE).id, raw(FIRE).id, raw(COLD).id].sort());
  outcomes.forEach(o => near(o.p, 1 / 3, 'equal chances'));
  assert.equal(E.craftRefusal(C, item('rare', [mod(MANA, 0, {fractured: true})]), plain), 'no_removable_modifier');
  assert.equal(E.craftRefusal(C, item('magic', [mod(LIFE)]), plain), null);
});

test('Orb of Augmentation: a Magic item with an open slot gains a modifier and stays Magic', () => {
  const C = context(), aug = action(C, a => a.kind === 'augment' && a.orb === 'augment');
  const st = item('magic', [mod(LIFE)]), outcomes = E.craftOutcomes(C, st, aug);
  near(total(outcomes), 1, 'chances add up to 1');
  assert.ok(outcomes.every(o => o.rarity === 'magic' && o.added.type === 'suffix'), 'the prefix is taken, so a suffix is added');
  assert.equal(E.craftResultState(st, outcomes[0]).mods.length, 2);
  assert.equal(E.craftRefusal(C, item('magic', [mod(LIFE), mod(FIRE)]), aug), 'empty_eligible_pool', 'a full Magic item');
  assert.equal(E.craftRefusal(C, item('normal'), aug), 'wrong_rarity_for_orb');
  assert.equal(E.craftRefusal(C, item('rare', [mod(LIFE)]), aug), 'wrong_rarity_for_orb');
  assert.ok(E.craftOutcomes(C, item('magic', []), aug).length > 100, 'an empty Magic item can take either side');
  // With Serle's Triumph a Magic item holds a second suffix.
  const rune = Object.assign(E.planContext(Object.values(E.BASES).find(b => b.name === 'Helmet (STR)'), [], [], [], 82, 'normal', 'custom', {extraSuffix: true}), {league: 'challenge'});
  const helmet = rune.base, suffixes = helmet.mods.filter(m => !m.des && m.type === 'suffix'), prefix = helmet.mods.find(m => !m.des && m.type === 'prefix');
  const two = item('magic', [E.sMod(prefix, 0), E.sMod(suffixes[0], 0)]);
  const more = E.craftOutcomes(rune, two, E.craftMenu(rune).find(a => a.kind === 'augment' && a.orb === 'augment'));
  assert.ok(more.length > 0 && more.every(o => o.added.type === 'suffix'));
});

test('Greater and Perfect Transmutation, Augmentation and Regal: the minimum level, and the item level they need', () => {
  for (const [kind, orb, min, st] of [['transmute', 'gtransmute', 44, item('normal')], ['transmute', 'ptransmute', 70, item('normal')],
    ['augment', 'gaug', 44, item('magic', [mod(FIRE, 7)])], ['augment', 'paug', 70, item('magic', [mod(FIRE, 7)])],
    ['regal', 'gregal', 35, item('magic', [mod(FIRE, 7)])], ['regal', 'pregal', 50, item('magic', [mod(FIRE, 7)])]]) {
    const C = context(82), a = action(C, x => x.kind === kind && x.orb === orb && x.side === 'any');
    const outcomes = E.craftOutcomes(C, st, a);
    near(total(outcomes), 1, orb);
    for (const o of outcomes) {
      const tiers = AMULET.mods.find(m => m.id === o.added.id).tiers, level = tiers[o.added.ti].ilvl;
      assert.ok(level >= min || !tiers.some(t => t.ilvl >= min && t.ilvl <= 82), `${orb}: ${o.added.name} at level ${level}`);
    }
    assert.equal(E.craftRefusal(context(min - 1), st, a), 'ineligible_currency', `${orb} below item level ${min}`);
    assert.equal(E.craftRefusal(context(min), st, a), null, `${orb} at item level ${min}`);
  }
});

test('Chaos Orb: one modifier goes, one comes, the count stays; the removed one can come straight back', () => {
  const C = context(), chaos = action(C, a => a.kind === 'chaos' && a.orb === 'chaos' && a.removal === 'any');
  assert.deepEqual({...chaos.ledger}, {'orb:chaos': 1});
  const st = item('rare', [mod(LIFE, 3), mod(MANA, 0, {fractured: true}), mod(FIRE, 2)]);
  const outcomes = E.craftOutcomes(C, st, chaos);
  near(total(outcomes), 1, 'chances add up to 1');
  const removed = new Set(outcomes.map(o => o.removed.id));
  assert.deepEqual([...removed].sort(), [raw(LIFE).id, raw(FIRE).id].sort(), 'never the fractured modifier');
  for (const id of removed) near(total(outcomes.filter(o => o.removed.id === id)), 0.5, 'each removable modifier is equally likely to go');
  assert.ok(outcomes.every(o => o.rarity === 'rare' && E.craftResultState(st, o).mods.length === 3));
  assert.ok(outcomes.some(o => o.removed.id === raw(LIFE).id && o.added.id === raw(LIFE).id), 'the removed modifier can roll again');
  assert.ok(!outcomes.some(o => o.removed.id === raw(FIRE).id && o.added.id === raw(LIFE).id), 'a modifier still on the item cannot');
  assert.ok(outcomes.some(o => o.removed.type === 'prefix' && o.added.type === 'suffix'), 'the new modifier can land on the other side');
  assert.equal(E.craftRefusal(C, item('rare', []), chaos), 'no_removable_modifier');
  assert.equal(E.craftRefusal(C, item('rare', [mod(MANA, 0, {fractured: true})]), chaos), 'no_removable_modifier');
  assert.equal(E.craftRefusal(C, item('magic', [mod(LIFE)]), chaos), 'wrong_rarity_for_orb');
  // A full item: the Chaos Orb still works, and the new modifier takes the freed slot's side.
  const full = item('rare', [mod(LIFE), mod(MANA), mod(SPIRIT), mod(FIRE), mod(COLD), mod(STR)]);
  assert.ok(E.craftOutcomes(C, full, chaos).every(o => o.added.type === o.removed.type));
});

test('Chaos Orb with an Erasure omen removes on one side; with Omen of Whittling the lowest-level modifier goes', () => {
  const C = context(), chaos = removal => action(C, a => a.kind === 'chaos' && a.orb === 'chaos' && a.removal === removal);
  assert.deepEqual({...chaos('prefix').ledger}, {'orb:chaos': 1, 'omen:sin_erase': 1});
  assert.deepEqual({...chaos('suffix').ledger}, {'orb:chaos': 1, 'omen:dex_erase': 1});
  assert.deepEqual({...chaos('whittle').ledger}, {'orb:chaos': 1, 'omen:whittle': 1});
  const st = item('rare', [mod(LIFE, 0), mod(MANA, 12), mod(FIRE, 7), mod(COLD, 2)]);   // levels 60, 1, 1, 60
  assert.ok(E.craftOutcomes(C, st, chaos('prefix')).every(o => o.removed.type === 'prefix'));
  assert.ok(E.craftOutcomes(C, st, chaos('suffix')).every(o => o.removed.type === 'suffix'));
  assert.equal(E.craftRefusal(C, item('rare', [mod(LIFE)]), chaos('suffix')), 'no_removable_modifier');
  // Whittling: Mana T13 and Fire Resistance T8 are both level 1, so one of the two goes, at even odds.
  assert.deepEqual([levelOf(st.mods[1]), levelOf(st.mods[2])], [1, 1]);
  const whittled = E.craftOutcomes(C, st, chaos('whittle')), gone = new Set(whittled.map(o => o.removed.id));
  assert.deepEqual([...gone].sort(), [raw(MANA).id, raw(FIRE).id].sort());
  near(total(whittled.filter(o => o.removed.id === raw(MANA).id)), 0.5, 'a tie is broken at random');
  // One lowest modifier: the removal is certain.
  const one = item('rare', [mod(LIFE, 0), mod(MANA, 12), mod(COLD, 2)]);
  assert.ok(E.craftOutcomes(C, one, chaos('whittle')).every(o => o.removed.id === raw(MANA).id));
  // A fractured modifier is skipped, however low its level.
  const locked = item('rare', [mod(LIFE, 0), mod(MANA, 12, {fractured: true}), mod(COLD, 2)]);
  assert.ok(E.craftOutcomes(C, locked, chaos('whittle')).every(o => o.removed.id !== raw(MANA).id));
});

test('Greater and Perfect Chaos Orbs: the new modifier is at least level 35 or 50', () => {
  const C = context(), st = item('rare', [mod(LIFE, 8), mod(FIRE, 7)]);
  for (const [orb, min] of [['gchaos', 35], ['pchaos', 50]]) {
    const a = action(C, x => x.kind === 'chaos' && x.orb === orb && x.removal === 'any'), outcomes = E.craftOutcomes(C, st, a);
    near(total(outcomes), 1, orb);
    for (const o of outcomes) {
      const tiers = AMULET.mods.find(m => m.id === o.added.id).tiers, level = tiers[o.added.ti].ilvl;
      assert.ok(level >= min || !tiers.some(t => t.ilvl >= min && t.ilvl <= 82), `${orb}: ${o.added.name} at level ${level}`);
    }
    assert.equal(E.craftRefusal(context(min - 1), st, a), 'ineligible_currency');
  }
});

test('Orb of Alchemy: Rare with four new modifiers; what was on the item is discarded; nothing else until all four are there', () => {
  const C = context(), alch = action(C, a => a.kind === 'alch'), roll = action(C, a => a.kind === 'roll');
  assert.deepEqual({...alch.ledger}, {'orb:alch': 1}); assert.deepEqual({...roll.ledger}, {});
  const magic = item('magic', [mod(LIFE), mod(FIRE)]), first = E.craftOutcomes(C, magic, alch);
  near(total(first), 1, 'chances add up to 1');
  assert.ok(first.every(o => o.rarity === 'rare' && o.cleared === true && o.pending === 3));
  assert.ok(first.some(o => o.added.id === raw(LIFE).id), 'the discarded modifiers can roll again');
  let st = E.craftResultState(magic, first[0]);
  assert.equal(st.mods.length, 1); assert.equal(st.pending, 3);
  assert.deepEqual([...E.legalCraftActions(C, st)].map(a => a.kind), ['roll'], 'only the next modifier');
  const priced = context(82, {basePrice: 5});
  assert.deepEqual([...E.legalCraftActions(priced, st)].map(a => a.kind), ['roll'], 'not even starting over: the four come at once');
  assert.equal(E.craftRefusal(C, st, action(C, a => a.kind === 'exalt' && a.side === 'any' && a.orb === 'exalt')), 'roll_pending');
  const R = E.mulberry(4);
  for (let left = 2; left >= 0; left--) { st = E.craftResultState(st, E.craftDraw(C, st, roll, R)); assert.equal(st.pending || 0, left); }
  assert.equal(st.mods.length, 4); assert.equal(st.rarity, 'rare'); assert.equal('pending' in st, false, 'nothing is owed any more');
  assert.equal(E.simStateError(st, C.cap), null);
  assert.equal(E.craftRefusal(C, st, roll), 'unknown_policy_action', 'no further modifier without an Orb of Alchemy');
  assert.equal(E.craftRefusal(C, item('rare', [mod(LIFE)]), alch), 'wrong_rarity_for_orb');
  assert.equal(E.craftRefusal(C, item('normal'), alch), null);
});

test('Omen of Greater Exaltation: one Exalted Orb adds two modifiers; it needs two open slots, on the side omen\'s side when one is used', () => {
  const C = context(), roll = action(C, a => a.kind === 'roll');
  const two = (orb, side) => action(C, a => a.kind === 'exalt' && a.two && a.orb === orb && a.side === side);
  const one = (orb, side) => action(C, a => a.kind === 'exalt' && !a.two && a.orb === orb && a.side === side);
  const byId = m => AMULET.mods.find(x => x.id === m.id), sideOf = m => byId(m).type, count = (st, side) => st.mods.filter(m => m.type === side).length;
  assert.equal(E.OMENS.greater_exalt.n, 'Omen of Greater Exaltation');
  assert.deepEqual({...two('exalt', 'any').ledger}, {'orb:exalt': 1, 'omen:greater_exalt': 1});
  assert.deepEqual({...two('pexalt', 'suffix').ledger}, {'orb:pexalt': 1, 'omen:dex_exalt': 1, 'omen:greater_exalt': 1});
  // Two open slots: a Rare amulet with four modifiers takes it, one with five does not (the plain orb still fits).
  const four = item('rare', [mod(LIFE), mod(MANA), mod(FIRE), mod(COLD)]), five = item('rare', [mod(LIFE), mod(MANA), mod(SPIRIT), mod(FIRE), mod(COLD)]);
  assert.equal(E.craftRefusal(C, four, two('exalt', 'any')), null);
  assert.equal(E.craftRefusal(C, five, two('exalt', 'any')), 'needs_two_open_slots');
  assert.equal(E.craftRefusal(C, five, one('exalt', 'any')), null);
  assert.throws(() => E.craftOutcomes(C, five, two('exalt', 'any')), /needs two open modifier slots/);
  // With a side omen both slots have to be open on that side.
  const lopsided = item('rare', [mod(LIFE), mod(MANA), mod(FIRE)]);            // one open prefix, two open suffixes
  assert.equal(E.craftRefusal(C, lopsided, two('exalt', 'prefix')), 'needs_two_open_slots');
  assert.equal(E.craftRefusal(C, lopsided, two('exalt', 'suffix')), null);
  assert.equal(E.craftRefusal(C, lopsided, two('exalt', 'any')), null, 'without a side omen any two open slots will do');
  assert.equal(E.craftRefusal(C, item('magic', [mod(LIFE)]), two('exalt', 'any')), 'wrong_rarity_for_orb');
  assert.equal(E.craftRefusal(context(34), item('rare', [mod(STR, 8)]), two('gexalt', 'any')), 'ineligible_currency', 'the grade still needs the item level');
  // The first modifier is drawn exactly as without the omen; one more is owed, on the same side and from the same level.
  for (const [orb, side, level] of [['exalt', 'any', 0], ['gexalt', 'suffix', 35], ['pexalt', 'suffix', 50]]) {
    const first = E.craftOutcomes(C, lopsided, two(orb, side)), plain = E.craftOutcomes(C, lopsided, one(orb, side));
    near(total(first), 1, 'chances add up to 1'); assert.equal(first.length, plain.length);
    first.forEach((o, i) => {
      assert.equal(o.added.id, plain[i].added.id); assert.equal(o.added.ti, plain[i].added.ti); near(o.p, plain[i].p, 'the same chance as without the omen');
      assert.equal(o.pending, 1); assert.deepEqual({...o.owed}, {side, minLvl: level});
    });
    // Until the second modifier is there nothing else can be done, not even starting over.
    const half = E.craftResultState(lopsided, first[0]);
    assert.equal(half.pending, 1); assert.equal(half.mods.length, 4);
    assert.deepEqual([...E.legalCraftActions(context(82, {basePrice: 5}), half)].map(a => a.kind), ['roll']);
    assert.equal(E.craftRefusal(C, half, one('exalt', 'any')), 'roll_pending');
    // It is drawn like a plain orb of the same grade and side on the item as it now is, and costs nothing more.
    const second = E.craftOutcomes(C, half, roll), alone = E.craftOutcomes(C, item('rare', half.mods), one(orb, side));
    near(total(second), 1, 'chances add up to 1'); assert.equal(second.length, alone.length);
    second.forEach((o, i) => { assert.equal(o.added.id, alone[i].added.id); assert.equal(o.added.ti, alone[i].added.ti); near(o.p, alone[i].p, 'the second is drawn like the first'); });
    assert.ok(second.every(o => !(o.pending > 0) && !o.owed));
    assert.ok(second.every(o => o.added.id !== first[0].added.id), 'the first modifier cannot come twice');
    if (side !== 'any') assert.ok(first.concat(second).every(o => sideOf(o.added) === side), 'both on the side omen\'s side');
    if (level) for (const o of first.concat(second)) {
      const tiers = byId(o.added).tiers;
      assert.ok(tiers[o.added.ti].ilvl >= level || !tiers.some(t => t.ilvl >= level && t.ilvl <= 82), 'both at the orb\'s minimum level, or the modifier\'s highest tier when it has none that high');
    }
    const done = E.craftResultState(half, second[0]);
    assert.equal('pending' in done, false); assert.equal('owed' in done, false, 'nothing is owed any more');
    assert.equal(done.mods.length, 5); assert.equal(E.simStateError(done, C.cap), null);
    if (side === 'suffix') assert.equal(count(done, 'suffix'), 3);
    assert.deepEqual({...roll.ledger}, {});
  }
  // Without a side omen the second modifier goes wherever a slot is still open: here the prefix side fills first.
  const prefixFirst = E.craftOutcomes(C, lopsided, two('exalt', 'any')).find(o => sideOf(o.added) === 'prefix');
  assert.ok(E.craftOutcomes(C, E.craftResultState(lopsided, prefixFirst), roll).every(o => sideOf(o.added) === 'suffix'));
  // The independent checker says the same about every one of these steps.
  for (const [st, a] of [[four, two('exalt', 'any')], [five, two('exalt', 'any')], [lopsided, two('exalt', 'prefix')], [lopsided, two('gexalt', 'suffix')], [lopsided, two('pexalt', 'any')],
    [E.craftResultState(lopsided, E.craftOutcomes(C, lopsided, two('pexalt', 'suffix'))[3]), roll]])
    assert.equal(bridge.compareAction(E, C, st, a).agree, true, `${a.kind} ${a.orb || ''} ${a.side || ''}`);
});

test('starting over: needs a base price, replaces any item by a fresh Normal base, and costs that price', () => {
  const C = context(82, {basePrice: 5}), restart = action(C, a => a.kind === 'restart');
  assert.deepEqual({...restart.ledger}, {'base:new': 1}); assert.equal(C.p('base:new'), 5);
  const ruined = item('rare', [mod(LIFE), mod(FIRE)], {corrupted: true});
  const outcomes = E.craftOutcomes(C, ruined, restart);
  assert.equal(outcomes.length, 1); assert.equal(outcomes[0].p, 1);
  const fresh = E.craftResultState(ruined, outcomes[0]);
  assert.deepEqual([fresh.rarity, fresh.mods.length, fresh.corrupted], ['normal', 0, false]);
  assert.equal(E.craftRefusal(context(), ruined, {kind: 'restart', ledger: {'base:new': 1}}), 'no_base_price');
  assert.equal(E.toolAvailable('base:new', 'challenge'), true);
  // In the trial loop too: a corrupted item is put aside, and the fresh base can be crafted on.
  const extra = 'globalThis.__script=null;nextCraftAction=function(C,P,st,rt){return __script.shift()(st);};';
  const S = createEngine({extra}), amulet = S.BASES['2'], life = S.sMod(amulet.mods.find(m => m.name === LIFE && !m.des), 0);
  const SC = Object.assign(S.planContext(amulet, [], [], [], 82, 'normal', 'custom', {basePrice: 5}), {league: 'challenge'});
  SC.start = {rarity: 'rare', mods: [life], corrupted: true};
  S.context.__script = [() => ({kind: 'restart', ledger: {'base:new': 1}}), () => ({kind: 'transmute', orb: 'transmute', side: 'any', minLvl: 0, ledger: {'orb:transmute': 1}}),
    () => ({kind: 'terminal', status: 'completed', reason: 'targets_satisfied'})];
  const trial = S.simTrial(SC, {version: 1, stages: {}, scope: 'full', S: {label: 'scripted'}, all: [], desTargets: []}, S.mulberry(1), {trace: true});
  assert.equal(trial.status, 'completed'); assert.equal(trial.operations, 2);
  assert.deepEqual([trial.terminalState.rarity, trial.terminalState.mods.length, trial.terminalState.corrupted], ['magic', 1, false]);
  assert.equal(trial.trace[0].reset, true); assert.equal(trial.counts['base:new'], 1);
  // A base price of 0 is a price ("bases are free").
  assert.equal(E.craftMenu(context(82, {basePrice: 0})).filter(a => a.kind === 'restart').length, 1);
  assert.equal(context(82, {basePrice: -1}).basePrice, null); assert.equal(context(82, {basePrice: 'cheap'}).basePrice, null);
});

test('buying the starting item again: needs its price, replaces any item by the item the craft started from, and costs that price', () => {
  // A craft that starts from a bought item: a Magic amulet with Life, the modifier that is hard to roll.
  const bought = (opts, extra) => Object.assign(E.planContext(AMULET, [Object.assign(E.flatten(raw(LIFE), 1), extra || {})], [], [], 82, 'magic', 'finish', opts), {league: 'challenge'});
  const C = bought({startPrice: 12}), rebuy = action(C, a => a.kind === 'rebuy');
  assert.deepEqual({...rebuy.ledger}, {'base:start': 1}); assert.equal(C.p('base:start'), 12); assert.equal(E.toolAvailable('base:start', 'challenge'), true);
  assert.equal(E.craftMenu(C).filter(a => a.kind === 'restart').length, 0, 'a fresh base is another matter: it needs its own price');
  // Without a price the step does not exist.
  assert.equal(E.craftMenu(bought()).filter(a => a.kind === 'rebuy').length, 0);
  assert.equal(E.craftRefusal(bought(), item('rare', [mod(FIRE)]), {kind: 'rebuy', ledger: {'base:start': 1}}), 'no_start_price');
  assert.equal(bought({startPrice: -1}).startPrice, null); assert.equal(bought({startPrice: 'a lot'}).startPrice, null);
  assert.equal(E.craftMenu(bought({startPrice: 0})).filter(a => a.kind === 'rebuy').length, 1, 'a price of 0 is a price');
  // Any item is replaced, whatever became of it: one result, the starting item as it was.
  const ruined = item('rare', [mod(MANA), mod(FIRE), mod(COLD)], {corrupted: true});
  const outcomes = E.craftOutcomes(C, ruined, rebuy);
  assert.equal(outcomes.length, 1); assert.equal(outcomes[0].p, 1); assert.equal(outcomes[0].rarity, 'magic');
  const again = E.craftResultState(ruined, outcomes[0]), start = E.craftStart(C);
  assert.deepEqual([again.rarity, again.corrupted, again.mods.length, again.mods[0].id, again.mods[0].ti], ['magic', false, 1, raw(LIFE).id, 1]);
  assert.deepEqual(JSON.parse(JSON.stringify(again)), JSON.parse(JSON.stringify(start)), 'exactly the item the craft starts from');
  assert.notEqual(again.mods[0], E.craftResultState(ruined, outcomes[0]).mods[0], 'each time as an item of its own');
  assert.equal(E.simStateError(again, C.cap), null);
  // It is a step like any other for the item in hand: not while an orb still owes a modifier.
  const owing = E.craftResultState(item('normal'), E.craftOutcomes(C, item('normal'), action(C, a => a.kind === 'alch'))[0]);
  assert.equal(E.craftRefusal(C, owing, rebuy), 'roll_pending');
  // A fractured modifier on the bought item comes with every copy.
  const locked = bought({startPrice: 30}, {fractured: true}), back = E.craftResultState(ruined, E.craftOutcomes(locked, ruined, action(locked, a => a.kind === 'rebuy'))[0]);
  assert.equal(back.mods.length, 1); assert.equal(back.mods[0].fractured, true);
  // An item that cannot exist cannot be bought: two modifiers of one group.
  const twice = Object.assign(E.planContext(AMULET, [E.flatten(raw(LIFE), 1), E.flatten(raw(LIFE), 3)], [], [], 82, 'rare', 'finish', {startPrice: 5}), {league: 'challenge'});
  assert.equal(E.craftRefusal(twice, item('rare', [mod(FIRE)]), action(twice, a => a.kind === 'rebuy')), 'illegal_start_item');
  // The independent checker says the same: allowed with the same single result, refused while a modifier is owed, refused for an item that cannot exist.
  for (const [X, st] of [[C, ruined], [C, start], [C, owing], [locked, ruined], [twice, item('rare', [mod(FIRE)])]]) assert.equal(bridge.compareAction(E, X, st, action(X, a => a.kind === 'rebuy')).agree, true);
  assert.equal(checker.use(bridge.itemOf(E, C, ruined), [checker.SAME_ITEM], {league: 'challenge'}).rule, 'no-starting-item');
  // In the trial loop: the price is charged, the trace says what happened, and the new item can be crafted on.
  const extra = 'globalThis.__script=null;nextCraftAction=function(C,P,st,rt){return __script.shift()(st);};';
  const S = createEngine({extra}), amulet = S.BASES['2'], flat = name => S.flatten(amulet.mods.find(m => m.name === name && !m.des), 1);
  const SC = Object.assign(S.planContext(amulet, [flat(LIFE)], [], [], 82, 'magic', 'finish', {startPrice: 12}), {league: 'challenge'});
  S.context.__script = [() => ({kind: 'augment', orb: 'augment', side: 'any', minLvl: 0, ledger: {'orb:augment': 1}}), () => ({kind: 'rebuy', ledger: {'base:start': 1}}),
    () => ({kind: 'regal', orb: 'regal', side: 'any', minLvl: 0, ledger: {'orb:regal': 1}}), () => ({kind: 'rebuy', ledger: {'base:start': 1}}),
    () => ({kind: 'terminal', status: 'completed', reason: 'targets_satisfied'})];
  const trial = S.simTrial(SC, {version: 1, stages: {}, scope: 'full', S: {label: 'scripted'}, all: [], desTargets: []}, S.mulberry(3), {trace: true});
  assert.equal(trial.status, 'completed'); assert.equal(trial.operations, 4); assert.equal(trial.counts['base:start'], 2);
  assert.deepEqual([...trial.trace].map(s => [s.kind, s.state.rarity, s.state.mods.length, !!s.again]), [['augment', 'magic', 2, false], ['rebuy', 'magic', 1, true], ['regal', 'rare', 2, false], ['rebuy', 'magic', 1, true]]);
  assert.ok(Math.abs(trial.cost - (2 * 12 + SC.p('orb:augment') + SC.p('orb:regal'))) < 1e-9, 'two items bought and two orbs');
  assert.deepEqual(bridge.replayTrial(S, SC, trial), [], 'and the checker allows every step of it');
});

test('desecration: a bone adds an Unrevealed Desecrated modifier on the side its omen names; the reveal gives the wanted modifier with the chance the user typed, or another; Omen of Light removes it', () => {
  // An amulet that is after a desecrated suffix of the lord Kurgal, with a typed chance of one in five for a reveal.
  const des = AMULET.mods.find(m => m.des && m.type === 'suffix' && m.faction === 'Kurgal'), wanted = E.flatten(des, 0);
  const after = (chance, extra) => Object.assign(E.planContext(AMULET, [], [], [E.flatten(raw(LIFE), 2), wanted], 82, 'normal', 'custom', Object.assign({desChance: chance}, extra)), {league: 'challenge'});
  const C = after(0.2), menu = [...E.craftMenu(C)], bone = (grade, side, lord = null) => action(C, a => a.kind === 'desecrate' && a.grade === grade && a.side === side && a.lord === lord);
  assert.equal(E.craftDesWanted(C).id, des.id); assert.equal(C.desChance, 0.2);
  // What each step uses up.
  assert.deepEqual({...bone('Preserved', 'suffix').ledger}, {'bone:Preserved Collarbone': 1, 'omen:dex_necro': 1});
  assert.deepEqual({...bone('Ancient', 'suffix', 'Kurgal').ledger}, {'bone:Ancient Collarbone': 1, 'omen:dex_necro': 1, 'omen:om_blackblood': 1});
  assert.deepEqual({...bone('Gnawed', 'prefix').ledger}, {'bone:Gnawed Collarbone': 1, 'omen:sin_necro': 1});
  assert.deepEqual(menu.filter(a => a.kind === 'desecrate' && a.lord).map(a => `${a.grade} ${a.side}`), ['Preserved suffix', 'Preserved mark', 'Ancient suffix', 'Ancient mark'], 'the lich omen only on the wanted modifier\'s side or on the Mark of the Abyssal Lord, and not with a Gnawed bone');
  const reveal = action(C, a => a.kind === 'reveal' && !a.echoes), echoes = action(C, a => a.kind === 'reveal' && a.echoes), light = action(C, a => a.kind === 'annul' && a.side === 'des');
  assert.deepEqual({...reveal.ledger}, {}); assert.deepEqual({...echoes.ledger}, {'omen:ab_echoes': 1}); assert.deepEqual({...light.ledger}, {'orb:annul': 1, 'omen:ab_light': 1});
  // The bone: a Rare item, no desecrated modifier yet, a slot open on the omen's side, the grade's limits.
  const two = item('rare', [mod(LIFE), mod(FIRE)]);
  assert.equal(E.craftRefusal(C, item('magic', [mod(LIFE)]), bone('Preserved', 'suffix')), 'wrong_rarity_for_orb');
  assert.equal(E.craftRefusal(C, two, bone('Gnawed', 'suffix')), 'item_level_above_bone', 'a Gnawed bone stops at item level 64');
  assert.equal(E.craftRefusal(after(0.2, {}), two, bone('Ancient', 'suffix')), null);
  const low = Object.assign(E.planContext(AMULET, [], [], [], 39, 'normal', 'custom'), {league: 'challenge'}), early = item('rare', [mod(STR, 8)]);
  assert.equal(E.craftRefusal(low, early, action(low, a => a.kind === 'desecrate' && a.grade === 'Ancient' && a.side === 'suffix')), 'ineligible_currency', 'an Ancient bone needs item level 40');
  assert.equal(E.craftRefusal(low, early, action(low, a => a.kind === 'desecrate' && a.grade === 'Gnawed' && a.side === 'suffix')), null);
  const fullSuffix = item('rare', [mod(LIFE), mod(FIRE), mod(COLD), mod(STR)]);
  assert.equal(E.craftRefusal(C, fullSuffix, bone('Preserved', 'suffix')), 'bone_needs_open_slot', 'not on a full side: what a bone removes there is not documented');
  assert.equal(E.craftRefusal(C, fullSuffix, bone('Preserved', 'prefix')), null);
  assert.equal(E.craftRefusal(C, item('rare', [mod(LIFE)], {corrupted: true}), bone('Preserved', 'suffix')), 'item_cannot_be_modified');
  // A bone for another kind of item is refused, whoever asks for it (the menu never does); the checker says the same.
  for (const other of ['Preserved Jawbone', 'Preserved Rib', 'Preserved Cranium']) {
    const wrong = {kind: 'desecrate', bone: other, grade: 'Preserved', side: 'suffix', lord: null, ledger: {['bone:' + other]: 1, 'omen:dex_necro': 1}};
    assert.equal(E.craftRefusal(C, two, wrong), 'wrong_bone_for_item', other); assert.equal(bridge.compareAction(E, C, two, wrong).agree, true, other);
  }
  assert.equal(E.craftRefusal(C, two, {kind: 'desecrate', bone: 'Polished Collarbone', grade: 'Polished', side: 'suffix', lord: null, ledger: {}}), 'wrong_bone_for_item', 'a bone the client does not know');
  // A lich omen with a Gnawed bone is not planned (nothing says that it works): refused when asked for, and the
  // checker calls it not settled. The menu never asks.
  const lowC = Object.assign(E.planContext(AMULET, [], [], [E.flatten(raw(STR), 8), wanted], 60, 'normal', 'custom', {desChance: 0.2}), {league: 'challenge'});
  const gnawedLich = {kind: 'desecrate', bone: 'Gnawed Collarbone', grade: 'Gnawed', side: 'suffix', lord: 'Kurgal', ledger: {'bone:Gnawed Collarbone': 1, 'omen:dex_necro': 1, 'omen:om_blackblood': 1}};
  assert.equal(E.craftRefusal(lowC, item('rare', [mod(STR, 8)]), gnawedLich), 'omen_not_for_this_bone');
  assert.equal(E.craftRefusal(lowC, item('rare', [mod(STR, 8)]), Object.assign({}, gnawedLich, {lord: null, ledger: {'bone:Gnawed Collarbone': 1, 'omen:dex_necro': 1}})), null);
  const gnawedVerdict = bridge.compareAction(E, lowC, item('rare', [mod(STR, 8)]), gnawedLich);
  assert.equal(gnawedVerdict.agree, true); assert.equal(gnawedVerdict.rule, 'lich-omen-with-gnawed-bone');
  const made = E.craftOutcomes(C, two, bone('Preserved', 'suffix', 'Kurgal'));
  assert.equal(made.length, 1); assert.equal(made[0].p, 1);
  const hidden = E.craftResultState(two, made[0]), standIn = hidden.mods[2];
  assert.deepEqual([standIn.id, standIn.type, standIn.des, standIn.unrevealed, standIn.lord, standIn.name], [E.DES_UNREVEALED, 'suffix', true, true, 'Kurgal', 'Unrevealed Desecrated modifier']);
  assert.equal(E.simStateError(hidden, C.cap), null, 'it holds a suffix slot like any modifier');
  assert.equal(E.craftRefusal(C, hidden, bone('Preserved', 'prefix')), 'already_desecrated', 'one desecrated modifier at a time');
  // Crafting can go on around it, but not everything: it is not fracturable, and its level is not known.
  assert.ok([...E.legalCraftActions(C, hidden)].some(a => a.kind === 'exalt'));
  assert.equal(E.craftRefusal(C, hidden, action(C, a => a.kind === 'chaos' && a.removal === 'whittle' && a.orb === 'chaos')), 'unknown_modifier_level');
  const four = E.craftResultState(E.craftResultState(hidden, {rarity: 'rare', removed: null, added: mod(MANA), fractured: null}), {rarity: 'rare', removed: null, added: mod(COLD), fractured: null});
  assert.equal(four.mods.length, 5); assert.deepEqual([...E.craftOutcomes(C, four, action(C, a => a.kind === 'fracture'))].map(o => o.fractured.des), [false, false, false, false]);
  // The reveal: the wanted modifier with the typed chance, else one that was not asked for. With Omen of Abyssal
  // Echoes two sets of three are seen: 1 - 0.8 x 0.8.
  const plain = E.craftOutcomes(C, hidden, reveal), twice = E.craftOutcomes(C, hidden, echoes);
  assert.deepEqual([...plain].map(o => [o.p, o.added.id, o.removed.id]), [[0.2, des.id, E.DES_UNREVEALED], [0.8, E.DES_OTHER, E.DES_UNREVEALED]]);
  near(twice[0].p, 0.36, 'with one reroll'); near(twice[1].p, 0.64, 'with one reroll'); assert.equal(twice[0].added.id, des.id);
  const hit = E.craftResultState(hidden, plain[0]), miss = E.craftResultState(hidden, plain[1]);
  assert.equal(hit.mods.length, 3); assert.ok(E.simSatisfies(hit.mods[2], wanted), 'the wanted desecrated modifier is on the item');
  assert.deepEqual([miss.mods[2].id, miss.mods[2].des, miss.mods[2].unknown, miss.mods[2].type], [E.DES_OTHER, true, true, 'suffix']);
  assert.equal(E.craftRefusal(C, hit, reveal), 'nothing_to_reveal'); assert.equal(E.craftRefusal(C, two, reveal), 'nothing_to_reveal');
  // No reveal without a named modifier and a typed chance: the planner has no chance of its own.
  const noChance = after(undefined); assert.equal(noChance.desChance, null);
  assert.equal(E.craftRefusal(noChance, hidden, action(noChance, a => a.kind === 'reveal' && !a.echoes)), 'reveal_needs_a_chance');
  for (const bad of [0, -0.2, 1.5, 'often']) assert.equal(after(bad).desChance, null, `${bad} is not a chance`);
  assert.equal(after(1).desChance, 1); assert.deepEqual([...E.craftOutcomes(after(1), hidden, reveal)].map(o => [o.p, o.added.id]), [[1, des.id]]);
  // The wanted modifier cannot be offered when the hidden one is on the other side, belongs to another lord, or a
  // modifier of its group is on the item: the reveal then gives one that was not asked for, for certain.
  const onPrefix = E.craftResultState(two, E.craftOutcomes(C, two, bone('Preserved', 'prefix'))[0]);
  assert.deepEqual([...E.craftOutcomes(C, onPrefix, reveal)].map(o => [o.p, o.added.id]), [[1, E.DES_OTHER]]);
  const otherLord = E.craftResultState(two, {rarity: 'rare', removed: null, added: E.context.desUnrevealed('suffix', 'Ulaman', 0), fractured: null});
  assert.deepEqual([...E.craftOutcomes(C, otherLord, reveal)].map(o => [o.p, o.added.id]), [[1, E.DES_OTHER]]);
  // An Ancient bone only offers modifiers of level 40 and above. No desecrated modifier in today's data is below
  // that, so this amulet is made up: the same one with the wanted modifier at level 30. After an Ancient bone the
  // reveal cannot give it; after a Preserved bone it can. The checker says the same from the made-up data.
  const young = Object.assign({}, AMULET, {mods: AMULET.mods.map(m => m === des ? Object.assign({}, m, {tiers: [Object.assign({}, m.tiers[0], {ilvl: 30})]}) : m)});
  const Y = Object.assign(E.planContext(young, [], [], [E.flatten(young.mods.find(m => m.id === des.id), 0)], 82, 'normal', 'custom', {desChance: 0.2}), {league: 'challenge'});
  const youngBone = grade => E.craftMenu(Y).find(a => a.kind === 'desecrate' && a.grade === grade && a.side === 'suffix' && a.lord === null), youngReveal = E.craftMenu(Y).find(a => a.kind === 'reveal' && !a.echoes);
  const afterAncient = E.craftResultState(two, E.craftOutcomes(Y, two, youngBone('Ancient'))[0]), afterPreserved = E.craftResultState(two, E.craftOutcomes(Y, two, youngBone('Preserved'))[0]);
  assert.equal(afterAncient.mods[2].minLvl, 40); assert.equal(afterPreserved.mods[2].minLvl, 0);
  assert.deepEqual([...E.craftOutcomes(Y, afterAncient, youngReveal)].map(o => [o.p, o.added.id]), [[1, E.DES_OTHER]]);
  assert.deepEqual([...E.craftOutcomes(Y, afterPreserved, youngReveal)].map(o => [o.p, o.added.id]), [[0.2, des.id], [0.8, E.DES_OTHER]]);
  for (const st of [afterAncient, afterPreserved]) assert.equal(bridge.compareAction(E, Y, st, youngReveal).agree, true);
  assert.deepEqual(checker.use(bridge.itemOf(E, Y, afterAncient), [checker.REVEAL], bridge.optionsOf(E, Y)).results.map(r => r.added.id || 'not asked for'), ['not asked for']);
  // Omen of Light: the Annulment takes the desecrated modifier and nothing else, revealed or not; then a bone can be used again.
  for (const st of [hidden, miss, hit]) {
    const gone = E.craftOutcomes(C, st, light);
    assert.equal(gone.length, 1); assert.equal(gone[0].p, 1); assert.equal(gone[0].removed.des, true);
    const cleared = E.craftResultState(st, gone[0]);
    assert.equal(cleared.mods.length, 2); assert.equal(E.craftRefusal(C, cleared, bone('Preserved', 'suffix')), null);
  }
  assert.equal(E.craftRefusal(C, two, light), 'no_removable_modifier');
  // A plain Annulment can take it too, like any modifier that is not fractured.
  assert.equal([...E.craftOutcomes(C, miss, action(C, a => a.kind === 'annul' && a.side === 'any'))].filter(o => o.removed.des).length, 1);
  // The independent checker says the same about every one of these steps.
  for (const [X, st, a] of [[C, two, bone('Preserved', 'suffix', 'Kurgal')], [C, two, bone('Gnawed', 'suffix')], [C, fullSuffix, bone('Preserved', 'suffix')], [C, hidden, bone('Ancient', 'prefix')],
    [C, hidden, reveal], [C, hidden, echoes], [C, onPrefix, reveal], [C, otherLord, reveal], [C, hit, reveal], [C, miss, light], [C, hidden, light], [C, two, light],
    [low, early, action(low, x => x.kind === 'desecrate' && x.grade === 'Ancient' && x.side === 'suffix')], [C, hidden, action(C, x => x.kind === 'chaos' && x.removal === 'whittle' && x.orb === 'chaos')]])
    assert.equal(bridge.compareAction(E, X, st, a).agree, true, `${a.kind} ${a.bone || ''} ${a.side || ''}`);
  // Other kinds of item take other bones, and the lich omens are for weapons and jewellery only.
  const bones = name => { const base = Object.values(E.BASES).find(b => b.name === name), X = Object.assign(E.planContext(base, [], [], [], 82, 'normal', 'custom'), {league: 'challenge'});
    return [...new Set(E.craftMenu(X).filter(a => a.kind === 'desecrate').map(a => a.bone))].sort().join(', '); };
  assert.equal(bones('Two Hand Mace'), 'Ancient Jawbone, Gnawed Jawbone, Preserved Jawbone'); assert.equal(bones('Helmet (STR)'), 'Ancient Rib, Gnawed Rib, Preserved Rib');
  assert.equal(bones('Quiver'), 'Ancient Jawbone, Gnawed Jawbone, Preserved Jawbone'); assert.equal(bones('Ruby'), 'Preserved Cranium'); assert.equal(bones('Focus'), 'Ancient Rib, Gnawed Rib, Preserved Rib');
  const helmet = Object.values(E.BASES).find(b => b.name === 'Helmet (STR)'), lordly = helmet.mods.find(m => m.des && m.faction);
  const H = Object.assign(E.planContext(helmet, [], [], [E.flatten(lordly, 0)], 82, 'normal', 'custom', {desChance: 0.5}), {league: 'challenge'});
  assert.equal(E.craftMenu(H).filter(a => a.kind === 'desecrate' && a.lord).length, 0, 'no lich omen on armour');
});

test('the trial loop carries out the new actions: a random policy, 300 trials or more, every step replayed through the checker', () => {
  // The policy is replaced by "any legal action, at random"; the loop itself (pending modifiers, starting over,
  // the ledger and its cost) is the engine's.
  const extra = `globalThis.__pick=null;nextCraftAction=function(C,P,st,rt){
    if(st.__steps==null) Object.defineProperty(st,'__steps',{value:0,writable:true,enumerable:false});
    const legal=legalCraftActions(C,st).filter(a=>(a.kind!=='restart'&&a.kind!=='rebuy')||__pick()<0.15);
    if(!legal.length || (st.__steps++>=14 && !(st.pending>0))) return {kind:'terminal',status:'completed',reason:'targets_satisfied'};
    return Object.assign({stageId:'random'},legal[Math.floor(__pick()*legal.length)]);};`;
  // POE2_CHECK_SEED=n runs it on other items and choices (used for the verification rounds).
  const S = createEngine({extra}), bases = Object.values(S.BASES), R = prng(31337 + Number(process.env.POE2_CHECK_SEED || 0) * 1000003);
  S.context.__pick = R;
  const policy = {version: 1, stages: {}, scope: 'full', S: {label: 'random'}, all: [], desTargets: []};
  const kinds = {}; let steps = 0, restarts = 0, twice = 0, boughtAgain = 0, trials = 0;
  // 300 trials, and more (up to 1,500) until every kind of step has come up often enough: the more steps the rules
  // allow on an item, the more rarely a random choice takes any one of them.
  const KINDS = ['transmute', 'augment', 'regal', 'exalt', 'annul', 'chaos', 'alch', 'roll', 'essence_upgrade', 'essence_replace', 'restart', 'desecrate', 'reveal', 'mark', 'reforge'];
  const enough = () => KINDS.every(k => kinds[k] > 0) && kinds.desecrate > 40 && kinds.reveal > 3 && twice > 50 && boughtAgain > 5;
  for (let n = 0; n < 1500 && (n < 300 || !enough()); n++) {
    trials++;
    const base = bases[Math.floor(R() * bases.length)], itemLvl = [20, 44, 70, 82][Math.floor(R() * 4)];
    // A third of the crafts start from a bought item (Magic or Rare, sometimes with a fractured or crafted modifier)
    // that can be bought again; the others from a Normal base.
    const start = n % 3 === 2 ? randomStart(S, R, base, itemLvl) : null;
    // Four in ten are after a desecrated modifier and give a chance for the reveal.
    const wanted = R() < 0.4 ? randomDesWanted(S, R, base, itemLvl) : null, opts = Object.assign(start ? {basePrice: 3, startPrice: 4} : {basePrice: 3}, wanted ? {desChance: 0.4} : {});
    const C = Object.assign(S.planContext(base, start ? start.mods : [], [], wanted ? [wanted] : [], itemLvl, start ? start.rarity : 'normal', start ? 'finish' : 'custom', opts),
      {league: R() < 0.5 ? 'standard' : 'challenge'});
    const trial = S.simTrial(C, policy, S.mulberry(1000 + n), {trace: true});
    assert.equal(trial.status, 'completed');
    assert.deepEqual(bridge.replayTrial(S, C, trial), [], `trial ${n} on ${base.name}`);
    // The cost is the ledger at the context's prices, a fresh base at the base price.
    const priced = Object.entries(trial.counts).reduce((sum, [k, q]) => sum + q * C.p(k), 0);
    near(trial.cost, priced, 'cost equals the ledger');
    restarts += trial.counts['base:new'] || 0; boughtAgain += trial.counts['base:start'] || 0;
    trial.trace.forEach(s => { kinds[s.kind] = (kinds[s.kind] || 0) + 1; steps++; if (s.ledger['omen:greater_exalt']) twice++; });
    assert.equal(trial.counts['omen:greater_exalt'] || 0, trial.trace.filter(s => s.ledger['omen:greater_exalt']).length, 'the omen is paid for once per orb, the second modifier is free');
    assert.ok(!trial.terminalState.pending, 'no trial ends with modifiers still owed');
  }
  assert.ok(steps > 3000, `${steps} steps`);
  for (const kind of KINDS) assert.ok(kinds[kind] > 0, `${kind} in ${trials} trials`);
  assert.ok(kinds.desecrate > 40 && kinds.reveal > 3, `${kinds.desecrate} bones, ${kinds.reveal} reveals`);
  assert.ok(twice > 50, `${twice} Exalted Orbs with Omen of Greater Exaltation`);
  assert.equal(kinds.roll, 3 * kinds.alch + twice, 'three further modifiers for every Orb of Alchemy, one for every Greater Exaltation');
  assert.equal(kinds.restart, restarts); assert.equal(kinds.rebuy, boughtAgain); assert.ok(boughtAgain > 5, `${boughtAgain} items bought again in ${trials} trials`);
  void checker;
});

test('planItem takes a price table and a base price for one call, and leaves the engine\'s prices as they were', () => {
  const P = createEngine(), life = P.BASES['2'].mods.find(m => m.name === LIFE);
  const quick = {screenN: 12, finalN: 60, screenMs: 0, finalMs: 0, minTrials: 10}, ask = {baseId: '2', targets: [{id: life.id, tier: 4}], seed: 7, search: quick};
  const builtin = planItem(P, ask);
  const cheap = planItem(P, {...ask, basePrice: 5, prices: {'Orb of Annulment': 5, 'Omen of Sinistral Annulment': 1, 'Omen of Dextral Annulment': 1, 'Omen of Sinistral Exaltation': 1}});
  assert.ok(cheap.budgetExalted < builtin.budgetExalted / 5, `${cheap.budgetExalted} against ${builtin.budgetExalted}`);
  assert.equal(cheap.basePriceExalted, 5); assert.equal(builtin.basePriceExalted, undefined);
  assert.equal(P.PRICES.loaded, false); assert.deepEqual(Object.keys(P.PRICES.byName), []); assert.equal('basePrice' in P.PRICES, false);
  assert.deepEqual(planItem(P, ask), builtin, 'the next call is not affected');
  assert.throws(() => planItem(P, {...ask, prices: {'Orb of Annulment': -1}}), /Bad price for Orb of Annulment/);
  assert.throws(() => planItem(P, {...ask, prices: [1, 2]}), /prices must be an object/);
  assert.throws(() => planItem(P, {...ask, basePrice: -5}), /basePrice must be a number/);
  assert.equal(P.PRICES.loaded, false, 'also after a refused call');
});
