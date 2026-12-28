'use strict';
// The item state and the rule functions: what fits on an item, what each crafting action needs, every result it
// can have with its exact chance, and the item afterwards. The trial loop and the staged policy ask these
// functions; tests/golden-traces.test.cjs pins that they still do what the engine did before.
const test = require('node:test');
const assert = require('node:assert/strict');
const {createEngine} = require('../engine.cjs');
const {prng, pick} = require('./support/random-crafts.cjs');

const E = createEngine();
const AMULET = E.BASES['2'], RUBY = E.BASES['26'], DAGGER = Object.values(E.BASES).find(b => b.name === 'Dagger');
const raw = (name, base = AMULET, type) => base.mods.find(m => m.name === name && !m.des && (!type || m.type === type));
const mod = (name, ti = 0, extra, base = AMULET) => E.sMod(raw(name, base), ti, extra);
const LIFE = '+# to maximum Life', MANA = '+# to maximum Mana', SPIRIT = '+# to Spirit', ES = '+# to maximum Energy Shield';
const FIRE = '+#% to Fire Resistance', COLD = '+#% to Cold Resistance', STR = '+# to Strength', DEX = '+# to Dexterity';
const MELEE = '+# to Level of all Melee Skills', SPELL = '+# to Level of all Spell Skills', REGEN = '#% increased Mana Regeneration Rate';
const context = (base = AMULET, itemLvl = 82, opts) => Object.assign(E.planContext(base, [], [], [], itemLvl, 'normal', 'custom', opts), {league: 'challenge'});
const item = (rarity, mods = [], flags = {}) => ({rarity, mods, corrupted: false, sanctified: false, mirrored: false, ...flags});
const total = list => list.reduce((n, o) => n + o.p, 0);
const near = (a, b, why) => assert.ok(Math.abs(a - b) < 1e-9, `${why}: ${a} vs ${b}`);
const refusal = (C, st, a, keep) => E.craftRefusal(C, st, a, keep);
const TRANSMUTE = {kind: 'transmute', side: 'any', minLvl: 0, ledger: {'orb:transmute': 1}};
const REGAL = {kind: 'regal', side: 'any', minLvl: 0, ledger: {'orb:regal': 1}};
const exalt = (side = 'any', orb = 'exalt') => ({kind: 'exalt', orb, side, minLvl: E.MIN_MOD_LVL[orb],
  ledger: side === 'any' ? {['orb:' + orb]: 1} : {['orb:' + orb]: 1, ['omen:' + (side === 'prefix' ? 'sin_exalt' : 'dex_exalt')]: 1}});
const annul = side => ({kind: 'annul', side, ledger: {'orb:annul': 1, ['omen:' + (side === 'prefix' ? 'sin_annul' : 'dex_annul')]: 1}});
const FRACTURE = {kind: 'fracture', ledger: {'orb:fracture': 1}};
const essence = (kind, name, ti, side, base = AMULET) => ({kind, side, output: E.sMod(raw(name, base), ti, {crafted: true, source: 'essence:test'}), ledger: {'ess:test': 1}});

// ---------- what fits on an item ----------

test('limits: a Magic item holds one prefix and one suffix, a Rare item three and three, a Rare jewel two and two', () => {
  const plain = x => JSON.parse(JSON.stringify(x));
  assert.deepEqual(plain(E.craftLimits(3, 'rare')), {prefix: 3, suffix: 3, total: 6});
  assert.deepEqual(plain(E.craftLimits(2, 'rare')), {prefix: 2, suffix: 2, total: 4});
  assert.deepEqual(plain(E.craftLimits({prefix: 3, suffix: 4}, 'rare')), {prefix: 3, suffix: 4, total: 7}, "Serle's Triumph: one more suffix");
  assert.deepEqual(plain(E.craftLimits(3, 'magic')), {prefix: 1, suffix: 1, total: 2});
  const rune = context(DAGGER, 82, {extraSuffix: true}).cap;
  assert.deepEqual(plain(E.craftLimits(rune, 'magic')), {prefix: 1, suffix: 2, total: 3}, "Serle's Triumph on a Magic item: the glossary's example");
  assert.deepEqual(plain(E.craftLimits(rune, 'rare')), {prefix: 3, suffix: 4, total: 7});
  assert.deepEqual(plain(E.craftLimits(3, 'normal')), {prefix: 0, suffix: 0, total: 0});
  assert.equal(context(AMULET).cap, 3);
  assert.equal(context(RUBY).cap, 2);
});

test('adding a modifier: every reason the rules refuse it, in the order they are checked', () => {
  const rare = mods => item('rare', mods);
  assert.equal(E.addRefusal(rare([]), null, 3), 'not_a_modifier');
  assert.equal(E.addRefusal(rare([]), {id: 'x', type: 'implicit'}, 3), 'not_a_modifier');
  assert.equal(E.addRefusal(item('normal'), mod(LIFE), 3), 'no_open_slot', 'a Normal item holds no modifier');
  assert.equal(E.addRefusal(item('magic', [mod(LIFE)]), mod(MANA), 3), 'no_open_slot', 'a Magic item holds one prefix');
  assert.equal(E.addRefusal(item('magic', [mod(LIFE)]), mod(FIRE), 3), null, 'and one suffix');
  assert.equal(E.addRefusal(rare([mod(LIFE), mod(MANA), mod(SPIRIT)]), mod(ES), 3), 'no_open_slot', 'three prefixes on a Rare item');
  assert.equal(E.addRefusal(rare([mod(LIFE), mod(MANA)]), mod(ES), 2), 'no_open_slot', 'two prefixes on a Rare jewel');
  assert.equal(E.addRefusal(rare([mod(LIFE, 0, {crafted: true})]), mod(MANA, 0, {crafted: true}), 3), 'second_crafted_modifier');
  assert.equal(E.addRefusal(rare([mod(LIFE, 0, {fractured: true})]), mod(MANA, 0, {fractured: true}), 3), null, 'several fractured modifiers are fine: a Reforged item has them');
  assert.equal(E.addRefusal(rare([mod(LIFE, 0, {crafted: true})]), mod(MANA, 0, {crafted: true}), {prefix: 3, suffix: 3, crafted: 2}), null, "Astrid's Creativity: a second crafted modifier");
  assert.equal(E.addRefusal(rare([mod(LIFE, 0, {crafted: true}), mod(FIRE, 0, {crafted: true})]), mod(MANA, 0, {crafted: true}), {prefix: 3, suffix: 3, crafted: 2}), 'second_crafted_modifier', 'but not a third');
  const des = AMULET.mods.filter(m => m.des);
  assert.equal(E.addRefusal(rare([E.sMod(des[0], 0)]), E.sMod(des[1], 0), 3), 'second_desecrated_modifier');
  assert.equal(E.addRefusal(rare([mod(LIFE, 3)]), mod(LIFE, 0), 3), 'modifier_group_taken', 'the same modifier at another tier');
  assert.equal(E.addRefusal(rare([mod(MELEE)]), mod(SPELL), 3), 'modifier_group_taken', 'two modifiers of one group');
  assert.equal(E.addRefusal(rare([mod(LIFE), mod(FIRE)]), mod(MANA), 3), null);
});

test('legalAdd is addRefusal without the reason, on 4,000 random items and modifiers', () => {
  const R = prng(4401), bases = Object.values(E.BASES);
  let refused = 0;
  for (let i = 0; i < 4000; i++) {
    const base = pick(R, bases), cap = pick(R, [2, 3, {prefix: 3, suffix: 4}]);
    const any = () => { const m = pick(R, base.mods); return E.sMod(m, Math.floor(R() * m.tiers.length), {crafted: R() < 0.15, fractured: R() < 0.15}); };
    const st = item(pick(R, ['normal', 'magic', 'rare', 'rare']), Array.from({length: Math.floor(R() * 7)}, any)), m = any();
    const why = E.addRefusal(st, m, cap);
    assert.equal(E.legalAdd(st, m, cap), why === null);
    if (why) refused++;
  }
  assert.ok(refused > 1000 && refused < 3900, `both answers occur (${refused} refused)`);
});

// ---------- each action: what it needs, and every result with its chance ----------

test('Orb of Transmutation: a Normal item becomes Magic with one modifier, chosen by weight among everything the item level allows', () => {
  const C = context(AMULET, 44), outcomes = E.craftOutcomes(C, item('normal'), TRANSMUTE);
  // Worked out here from the raw data: every ordinary modifier's tiers the item level allows, by weight.
  const want = new Map(); let weight = 0;
  for (const m of AMULET.mods) if (!m.des && !m.crafted) m.tiers.forEach((t, ti) => { if (t.ilvl <= 44 && t.weight > 0) { want.set(m.id + '|' + ti, t.weight); weight += t.weight; } });
  assert.equal(outcomes.length, want.size);
  near(total(outcomes), 1, 'chances add up to 1');
  for (const o of outcomes) {
    assert.equal(o.rarity, 'magic'); assert.equal(o.removed, null); assert.equal(o.fractured, null);
    near(o.p, want.get(o.added.id + '|' + o.added.ti) / weight, o.added.name);
  }
  assert.equal(refusal(C, item('magic', [mod(LIFE)]), TRANSMUTE), 'wrong_rarity_for_orb');
  assert.equal(refusal(C, item('rare', []), TRANSMUTE), 'wrong_rarity_for_orb');
});

test('Regal Orb: a Magic item becomes Rare, keeps its modifier and gains one that does not share its group', () => {
  const C = context(), st = item('magic', [mod(MELEE)]), outcomes = E.craftOutcomes(C, st, REGAL);
  near(total(outcomes), 1, 'chances add up to 1');
  assert.ok(outcomes.every(o => o.rarity === 'rare' && o.added && !o.removed));
  assert.ok(outcomes.some(o => o.added.type === 'prefix') && outcomes.some(o => o.added.type === 'suffix'), 'either side can be hit');
  assert.ok(!outcomes.some(o => o.added.groups.includes('IncreaseSocketedGemLevel')), 'no second +Level of Skills modifier');
  const next = E.craftResultState(st, outcomes[0]);
  assert.equal(next.rarity, 'rare'); assert.equal(next.mods.length, 2); assert.equal(next.mods[0].id, st.mods[0].id);
  assert.equal(refusal(C, item('normal'), REGAL), 'wrong_rarity_for_orb');
  assert.equal(refusal(C, item('rare', [mod(LIFE)]), REGAL), 'wrong_rarity_for_orb');
  // A Coronation omen forces the side.
  const sided = E.craftOutcomes(C, st, {...REGAL, side: 'prefix', ledger: {'orb:regal': 1, 'omen:sin_coronation': 1}});
  assert.ok(sided.length && sided.every(o => o.added.type === 'prefix'));
});

test('Exalted Orb: needs a Rare item with an open slot; an Exaltation omen limits it to one side and is refused when that side is full', () => {
  const C = context(), st = item('rare', [mod(LIFE), mod(MANA), mod(SPIRIT), mod(FIRE)]);
  const plain = E.craftOutcomes(C, st, exalt('any'));
  near(total(plain), 1, 'chances add up to 1');
  assert.ok(plain.every(o => o.added.type === 'suffix' && o.rarity === 'rare'), 'three prefixes are full, so only suffixes can roll');
  assert.ok(!plain.some(o => o.added.id === raw(FIRE).id), 'not the modifier already on the item');
  assert.equal(refusal(C, st, exalt('prefix')), 'empty_eligible_pool', 'the prefix side is full, even though a suffix slot is open');
  assert.deepEqual([...E.craftOutcomes(C, st, exalt('suffix'))].map(o => o.p), [...plain].map(o => o.p), 'a suffix omen changes nothing here');
  assert.equal(refusal(C, item('magic', [mod(LIFE)]), exalt('suffix')), 'wrong_rarity_for_orb');
  const full = item('rare', [mod(LIFE), mod(MANA), mod(SPIRIT), mod(FIRE), mod(COLD), mod(STR)]);
  assert.equal(refusal(C, full, exalt('any')), 'empty_eligible_pool');
  assert.throws(() => E.craftOutcomes(C, full, exalt('any')), e => e.code === 'empty_eligible_pool' && /No modifier can be added/.test(e.message));
});

test('Greater and Perfect Exalted Orbs: modifier level at least 35 and 50, a modifier with no tier that high keeps its best one, and the item level must reach the minimum', () => {
  const C = context(AMULET, 82), st = item('rare', [mod(FIRE)]);
  for (const [orb, min] of [['gexalt', 35], ['pexalt', 50]]) {
    assert.equal(E.MIN_MOD_LVL[orb], min);
    const outcomes = E.craftOutcomes(C, st, exalt('prefix', orb));
    near(total(outcomes), 1, 'chances add up to 1');
    let kept = 0;
    for (const o of outcomes) {
      const tiers = AMULET.mods.find(m => m.id === o.added.id), level = tiers.tiers[o.added.ti].ilvl;
      if (level >= min) continue;
      // Below the minimum: only allowed when the modifier has no tier at or above it, and then only its highest.
      assert.ok(!tiers.tiers.some(t => t.ilvl >= min && t.ilvl <= 82), `${o.added.name} has a tier at or above ${min}`);
      assert.equal(level, Math.max(...tiers.tiers.filter(t => t.ilvl <= 82).map(t => t.ilvl)));
      kept++;
    }
    assert.ok(outcomes.length > 5);
    if (orb === 'pexalt') assert.ok(kept > 0, 'the amulet has prefixes whose best tier is below level 50');
  }
  assert.equal(refusal(context(AMULET, 49), st, exalt('prefix', 'pexalt')), 'ineligible_currency');
  assert.equal(refusal(context(AMULET, 50), st, exalt('prefix', 'pexalt')), null);
  assert.equal(refusal(context(AMULET, 34), st, exalt('prefix', 'gexalt')), 'ineligible_currency');
});

test('Orb of Annulment with a side omen: one of that side\'s modifiers, equal chances, never a fractured one', () => {
  const C = context(), locked = mod(MANA, 0, {fractured: true});
  const st = item('rare', [mod(LIFE), locked, mod(SPIRIT), mod(FIRE)]);
  const outcomes = E.craftOutcomes(C, st, annul('prefix'));
  assert.deepEqual([...outcomes].map(o => o.removed.id).sort(), [raw(LIFE).id, raw(SPIRIT).id].sort());
  outcomes.forEach(o => { near(o.p, 0.5, 'equal chances'); assert.equal(o.added, null); assert.equal(o.rarity, 'rare'); });
  const after = E.craftResultState(st, outcomes[0]);
  assert.equal(after.mods.length, 3); assert.equal(after.rarity, 'rare');
  assert.equal(refusal(C, item('rare', [locked]), annul('prefix')), 'no_removable_modifier');
  assert.equal(refusal(C, item('rare', [mod(LIFE)]), annul('suffix')), 'no_removable_modifier');
  assert.equal(refusal(C, item('magic', [mod(LIFE)]), annul('prefix')), null, 'works on a Magic item too');
  assert.equal(refusal(C, item('normal'), annul('prefix')), 'no_removable_modifier', 'a Normal item has nothing to remove');
});

test('an essence on a Magic item: makes it Rare and adds its one modifier as a crafted modifier', () => {
  const C = context(), body = essence('essence_upgrade', LIFE, 3), st = item('magic', [mod(FIRE)]);
  const outcomes = E.craftOutcomes(C, st, body);
  assert.equal(outcomes.length, 1); assert.equal(outcomes[0].p, 1); assert.equal(outcomes[0].rarity, 'rare');
  assert.equal(outcomes[0].added.id, raw(LIFE).id); assert.equal(outcomes[0].added.crafted, true);
  assert.equal(refusal(C, item('rare', [mod(FIRE)]), body), 'wrong_essence_rarity');
  assert.equal(refusal(C, item('normal'), body), 'wrong_essence_rarity');
  assert.equal(refusal(C, item('magic', [mod(FIRE, 0, {crafted: true})]), body), 'crafted_slot_occupied');
  assert.equal(refusal(C, item('magic', [mod(LIFE, 5)]), body), 'illegal_essence_output', 'the item already has that modifier');
});

test('an essence that replaces a modifier: only when exactly one modifier on the chosen side can be hit, and never a kept one', () => {
  const C = context(), swap = essence('essence_replace', REGEN, 1, 'suffix');
  const junk = mod(STR), st = item('rare', [mod(LIFE), junk]);
  const outcomes = E.craftOutcomes(C, st, swap);
  assert.equal(outcomes.length, 1); assert.equal(outcomes[0].p, 1);
  assert.equal(outcomes[0].removed, junk); assert.equal(outcomes[0].added.id, raw(REGEN).id); assert.equal(outcomes[0].added.crafted, true);
  const after = E.craftResultState(st, outcomes[0]);
  assert.deepEqual([...after.mods].map(m => m.id), [raw(LIFE).id, raw(REGEN).id]);
  assert.equal(refusal(C, st, swap, m => m === junk), 'unsafe_essence_replacement', 'the caller wants that modifier kept');
  assert.equal(refusal(C, item('rare', [mod(LIFE), mod(STR), mod(DEX)]), swap), 'unsafe_essence_replacement', 'two suffixes could be hit');
  assert.equal(refusal(C, item('rare', [mod(LIFE)]), swap), 'unsafe_essence_replacement', 'no suffix to replace');
  assert.equal(refusal(C, item('rare', [mod(LIFE), mod(STR, 0, {fractured: true})]), swap), 'unsafe_essence_replacement', 'a fractured modifier cannot be replaced');
  assert.equal(refusal(C, item('magic', [mod(STR)]), swap), 'wrong_essence_rarity');
  assert.equal(refusal(C, item('rare', [mod(LIFE, 0, {crafted: true}), mod(STR)]), swap), 'crafted_slot_occupied');
  const full = item('rare', [mod(LIFE), mod(FIRE), mod(COLD), mod(STR)]);
  assert.equal(refusal(C, full, essence('essence_replace', MANA, 1, 'prefix')), null, 'a prefix swap on a full suffix side');
  // A modifier of the essence's own type on the item makes the game refuse ("This item already has a mod of this
  // type"), even when that modifier is the one the omen would remove: two first-hand player reports, patches 0.4 and 0.5.
  assert.equal(refusal(C, item('rare', [mod(LIFE, 6), mod(FIRE)]), essence('essence_replace', LIFE, 1, 'prefix')), 'illegal_essence_output', 'a low tier cannot be swapped for a better tier of itself');
  assert.equal(refusal(C, item('rare', [mod(MELEE), mod(STR), mod(LIFE)]), essence('essence_replace', SPELL, 0, 'prefix')), 'illegal_essence_output', 'nor while another modifier of that group sits on the other side');
  // An essence whose modifier is above the item's level: used (a player's report, see the checker's question B6), and
  // refused in a craft that is set to keep essences within the item's level.
  const low = context(AMULET, 30), kept = context(AMULET, 30, {essencesBelowLevel: false});
  assert.equal(refusal(low, item('magic', [mod(FIRE, 7)]), essence('essence_upgrade', LIFE, 3)), null, 'Life T4 is level 38');
  assert.equal(refusal(low, item('rare', [mod(LIFE, 8), mod(STR, 7)]), essence('essence_replace', REGEN, 1, 'suffix')), null);
  assert.equal(refusal(kept, item('magic', [mod(FIRE, 7)]), essence('essence_upgrade', LIFE, 3)), 'essence_above_item_level');
  assert.equal(refusal(kept, item('magic', [mod(FIRE, 7)]), essence('essence_upgrade', LIFE, 5)), null, 'Life T6 is level 24');
  assert.equal(refusal(kept, item('rare', [mod(LIFE, 8), mod(STR, 7)]), essence('essence_replace', REGEN, 1, 'suffix')), 'essence_above_item_level');
  assert.equal(refusal(C, item('rare', [mod(LIFE), mod(MELEE)]), essence('essence_replace', SPELL, 0, 'prefix')), 'illegal_essence_output', 'its group is still on the item');
});

test('Fracturing Orb: a Rare item with four fracturable modifiers; equal chances; desecrated modifiers do not count and cannot be hit', () => {
  const C = context(), des = E.sMod(AMULET.mods.find(m => m.des && m.type === 'suffix'), 0);
  const four = [mod(LIFE), mod(MANA), mod(FIRE), mod(COLD)], st = item('rare', four.concat([des]));
  const outcomes = E.craftOutcomes(C, st, FRACTURE);
  assert.deepEqual([...outcomes].map(o => o.fractured.id), four.map(m => m.id));
  outcomes.forEach(o => { near(o.p, 0.25, 'equal chances'); assert.equal(o.removed, null); assert.equal(o.added, null); });
  const after = E.craftResultState(st, outcomes[2]);
  assert.deepEqual([...after.mods].map(m => m.fractured), [false, false, true, false, false]);
  assert.equal(st.mods[2].fractured, false, 'the item passed in is not changed');
  assert.equal(refusal(C, item('rare', four.slice(0, 3).concat([des])), FRACTURE), 'ineligible_fracture', 'three fracturable and one desecrated is not four');
  assert.equal(refusal(C, item('rare', [mod(LIFE, 0, {fractured: true}), mod(MANA), mod(SPIRIT), mod(FIRE), mod(COLD)]), FRACTURE), 'ineligible_fracture', 'already fractured');
  assert.equal(refusal(C, item('magic', four.slice(0, 2)), FRACTURE), 'ineligible_fracture');
  // A crafted modifier counts as fracturable and can be the one locked (the glossary: crafted modifiers "otherwise
  // behave identically to other Modifiers"; Essence of the Breach adds a "Fractured Crafted modifier").
  const withCrafted = item('rare', [mod(LIFE, 0, {crafted: true}), mod(MANA), mod(SPIRIT), mod(FIRE)]);
  assert.equal(refusal(C, withCrafted, FRACTURE), null, 'three ordinary modifiers and a crafted one are four');
  const locks = [...E.craftOutcomes(C, withCrafted, FRACTURE)];
  assert.deepEqual(locks.map(o => o.p), [0.25, 0.25, 0.25, 0.25]);
  assert.ok(locks.some(o => o.fractured.crafted), 'the crafted modifier can be the one locked');
  assert.equal(refusal(C, item('rare', [mod(LIFE, 0, {crafted: true}), mod(MANA), mod(SPIRIT)]), FRACTURE), 'ineligible_fracture', 'two ordinary and a crafted one are three');
});

test('nothing can be used on a corrupted, sanctified or mirrored item, and an unknown action is refused', () => {
  const C = context(), mods = [mod(LIFE), mod(MANA), mod(FIRE), mod(COLD)];
  const actions = [exalt('any'), exalt('suffix', 'gexalt'), annul('prefix'), FRACTURE, essence('essence_replace', REGEN, 1, 'prefix')];
  for (const flag of ['corrupted', 'sanctified', 'mirrored'])
    for (const a of actions) assert.equal(refusal(C, item('rare', mods, {[flag]: true}), a), 'item_cannot_be_modified', `${a.kind} on a ${flag} item`);
  assert.equal(refusal(C, item('normal', [], {corrupted: true}), TRANSMUTE), 'item_cannot_be_modified');
  assert.equal(refusal(C, item('rare', mods), {kind: 'vaal', ledger: {'orb:vaal': 1}}), 'unknown_policy_action');
  assert.equal(refusal(C, item('rare', mods), {kind: 'exalt', side: 'left', minLvl: 0, ledger: {}}), 'unknown_policy_action');
  assert.equal(refusal(C, item('magic', []), {kind: 'essence_upgrade', ledger: {}}), 'unknown_policy_action', 'an essence without its modifier');
});

test('the chances of every action add up to 1 and every result is a legal item, on 1,500 random items', () => {
  const R = prng(9902), bases = Object.values(E.BASES); let checked = 0, results = 0;
  for (let i = 0; i < 1500; i++) {
    const base = pick(R, bases), C = context(base, pick(R, [20, 35, 50, 64, 82]), {extraSuffix: R() < 0.2 && E.canSocketAugment(base)});
    C.league = pick(R, ['challenge', 'standard']);
    let st = E.craftStart(C); const walk = Math.floor(R() * 9);
    for (let step = 0; step <= walk; step++) {
      const legal = E.legalCraftActions(C, st);
      if (!legal.length) break;
      const a = pick(R, legal), outcomes = E.craftOutcomes(C, st, a);
      near(total(outcomes), 1, `${base.name} ${a.kind}`);
      assert.ok(outcomes.every(o => o.p > 0));
      for (const o of [outcomes[0], pick(R, outcomes), outcomes[outcomes.length - 1]]) {
        assert.equal(E.simStateError(E.craftResultState(st, o), C.cap), null, `${base.name} ${a.kind} gives a legal item`); results++;
      }
      checked++;
      st = E.craftResultState(st, pick(R, outcomes));
    }
  }
  assert.ok(checked > 3000, `${checked} actions checked`); assert.ok(results > 9000);
});

test('when several reasons apply, the same one is always reported: crafted slot, then rarity, then an unsafe swap, then an illegal modifier', () => {
  const C = context(), up = essence('essence_upgrade', LIFE, 3), swap = essence('essence_replace', SPELL, 0, 'suffix');
  const crafted = mod(FIRE, 0, {crafted: true});
  assert.equal(refusal(C, item('rare', [crafted]), up), 'crafted_slot_occupied', 'crafted slot before wrong rarity');
  assert.equal(E.craftDraw(C, item('rare', [crafted]), up, E.mulberry(1)).refusal, 'crafted_slot_occupied');
  assert.equal(refusal(C, item('magic', [crafted]), swap), 'crafted_slot_occupied');
  assert.equal(refusal(C, item('magic', [mod(STR), mod(MELEE)]), swap), 'wrong_essence_rarity', 'rarity before the swap checks');
  assert.equal(refusal(C, item('rare', [mod(STR), mod(DEX), mod(MELEE)]), swap), 'unsafe_essence_replacement', 'an unsafe swap before the illegal modifier');
  assert.equal(E.craftDraw(C, item('rare', [mod(STR), mod(DEX), mod(MELEE)]), swap, E.mulberry(1)).refusal, 'unsafe_essence_replacement');
  assert.equal(refusal(C, item('rare', [mod(STR), mod(MELEE)]), essence('essence_replace', SPELL, 0, 'prefix')), 'unsafe_essence_replacement', 'no prefix to swap, though the modifier would also be illegal');
  // The checks made only outside the trial loop come first of all.
  assert.equal(refusal(C, item('rare', [crafted], {corrupted: true}), up), 'item_cannot_be_modified');
});

test('the staged policy fractures only while a target is still missing, and never spends on a step that would leave an illegal item', () => {
  // Four wanted modifiers already on the item, nothing to add: a strategy with "fracture" must finish without touching it.
  const flat = (name, ti) => E.flatten(raw(name), ti);
  const keepers = [flat(LIFE, 2), flat(MANA, 4), flat(FIRE, 2), flat(COLD, 2)];
  const C = Object.assign(E.planContext(AMULET, keepers, [], [], 82, 'rare', 'finish'), {league: 'challenge'});
  const done = E.simTrial(C, {fracture: true, label: 'fracture'}, E.mulberry(5), {trace: true});
  assert.equal(done.status, 'completed'); assert.equal(done.operations, 0); assert.deepEqual(Object.keys(done.counts), []);
  // With a fifth target missing the same strategy does fracture first.
  const C2 = Object.assign(E.planContext(AMULET, keepers, [], [flat(SPIRIT, 3)], 82, 'rare', 'finish'), {league: 'challenge'});
  const first = E.simTrial(C2, {fracture: true, label: 'fracture'}, E.mulberry(5), {trace: true, maxActions: 3});
  assert.equal(first.trace[0].kind, 'fracture');

  // A scripted Annulment on an item that is illegal before and after: refused as an illegal result, nothing spent.
  const extra = 'globalThis.__script=null;nextCraftAction=function(C,P,st,rt){return __script.shift()(st);};';
  const S = createEngine({extra}), SC = Object.assign(S.planContext(S.BASES['2'], [], [], [], 82, 'normal', 'custom'), {league: 'challenge'});
  const sraw = name => S.BASES['2'].mods.find(m => m.name === name && !m.des);
  SC.start = {rarity: 'rare', mods: [S.sMod(sraw(MELEE), 0), S.sMod(sraw(SPELL), 0), S.sMod(sraw(STR), 0), S.sMod(sraw(LIFE), 0)]};   // two +Level of Skills modifiers
  S.context.__script = [() => annul('prefix')];
  const policy = {version: 1, stages: {}, scope: 'full', S: {label: 'scripted'}, all: [], desTargets: []};
  const bad = S.simTrial(SC, policy, S.mulberry(2), {trace: true});
  assert.equal(bad.status, 'failed'); assert.equal(bad.reason, 'illegal_result_state');
  assert.equal(bad.operations, 0); assert.equal(bad.cost, 0); assert.equal(bad.terminalState.mods.length, 4);
});

// ---------- sampling: the simulator draws from exactly these chances ----------

test('craftDraw samples with the chances craftOutcomes states (60,000 seeded draws on three actions)', () => {
  const C = context(), st = item('rare', [mod(LIFE), mod(FIRE), mod(COLD), mod(MANA)]);
  const key = r => [r.removed && r.removed.id, r.added && r.added.id + '|' + r.added.ti, r.fractured && r.fractured.id].join('/');
  for (const [a, seed] of [[exalt('suffix', 'gexalt'), 11], [annul('suffix'), 12], [FRACTURE, 13]]) {
    const exact = new Map(E.craftOutcomes(C, st, a).map(o => [key(o), o.p])), seen = new Map(), R = E.mulberry(seed), n = 20000;
    for (let i = 0; i < n; i++) { const k = key(E.craftDraw(C, st, a, R)); seen.set(k, (seen.get(k) || 0) + 1); }
    for (const k of seen.keys()) assert.ok(exact.has(k), `${a.kind}: a sampled result is not in the list of results`);
    for (const [k, p] of exact) {
      const f = (seen.get(k) || 0) / n, sd = Math.sqrt(p * (1 - p) / n);
      assert.ok(Math.abs(f - p) < 5 * sd + 1e-9, `${a.kind} ${k}: sampled ${f}, exact ${p}`);
    }
  }
});

test('random numbers used per action: one for an Annulment even with a single candidate, one for a fracture, none for an essence', () => {
  const C = context(); let draws = 0; const base = E.mulberry(7), R = () => { draws++; return base(); };
  const count = (st, a, keep) => { draws = 0; const r = E.craftDraw(C, st, a, R, keep); assert.ok(!r.refusal, r.refusal); return draws; };
  assert.equal(count(item('rare', [mod(LIFE), mod(FIRE)]), annul('prefix')), 1);
  assert.equal(count(item('rare', [mod(LIFE), mod(MANA), mod(FIRE), mod(COLD)]), FRACTURE), 1);
  assert.equal(count(item('magic', [mod(FIRE)]), essence('essence_upgrade', LIFE, 3)), 0);
  assert.equal(count(item('rare', [mod(LIFE), mod(STR)]), essence('essence_replace', REGEN, 1, 'suffix')), 0);
  assert.ok(count(item('rare', [mod(LIFE)]), exalt('suffix')) >= 1);
  draws = 0; assert.equal(E.craftDraw(C, item('rare', [mod(LIFE)]), annul('suffix'), R).refusal, 'no_removable_modifier'); assert.equal(draws, 0, 'a refused action draws nothing');
});

test('craftResultState returns a new item and leaves the one passed in untouched', () => {
  const C = context(), st = item('rare', [mod(LIFE), mod(MANA), mod(FIRE), mod(COLD)]), before = JSON.stringify(st);
  for (const a of [exalt('suffix'), annul('prefix'), FRACTURE]) {
    const result = E.craftDraw(C, st, a, E.mulberry(3)), next = E.craftResultState(st, result);
    assert.equal(JSON.stringify(st), before, a.kind);
    assert.notEqual(next, st); assert.notEqual(next.mods, st.mods);
    assert.equal(next.corrupted, false);
  }
});

// ---------- the list of legal actions ----------

test('legal actions by stage: what can be used on a Normal, a Magic and a Rare item', () => {
  const C = context(), kinds = st => [...new Set(E.legalCraftActions(C, st).map(a => a.kind))].sort();
  assert.deepEqual(kinds(item('normal')), ['alch', 'transmute']);
  assert.deepEqual(kinds(item('magic', [mod(FIRE)])), ['alch', 'annul', 'augment', 'essence_upgrade', 'flux', 'regal']);
  assert.deepEqual(kinds(item('magic', [])), ['alch', 'augment', 'essence_upgrade', 'regal'], 'nothing to remove');
  assert.deepEqual(kinds(item('magic', [mod(FIRE), mod(LIFE)])), ['alch', 'annul', 'essence_upgrade', 'flux', 'regal'], 'a full Magic item takes no Augmentation');
  // (A bone is legal on a Rare item while a slot is open on the side its omen names.)
  // (A Forgemark can replace any ordinary modifier of a Rare item that has no Fractured modifier.)
  assert.deepEqual(kinds(item('rare', [mod(LIFE), mod(STR)])), ['annul', 'chaos', 'desecrate', 'essence_replace', 'exalt', 'mark']);
  // (A replacing essence or alloy is legal on any Rare item it can take a modifier from: its removal is random.)
  assert.deepEqual(kinds(item('rare', [mod(LIFE), mod(MANA), mod(FIRE), mod(COLD)])), ['annul', 'chaos', 'desecrate', 'essence_replace', 'exalt', 'flux', 'fracture', 'mark']);
  assert.deepEqual(kinds(item('rare', [mod(LIFE), mod(MANA), mod(SPIRIT), mod(FIRE), mod(COLD), mod(STR)])), ['annul', 'chaos', 'essence_replace', 'flux', 'fracture', 'mark'], 'a full item takes no more modifiers, but a Chaos Orb or an essence swaps one');
  assert.deepEqual(kinds(item('rare', [])), ['desecrate', 'exalt'], 'nothing to remove or swap');
  assert.deepEqual(kinds(item('rare', [mod(LIFE)], {corrupted: true})), []);
  // Every listed action names what it uses up, and the grades follow the item level.
  const orbs = (lvl, st, kind) => [...new Set(E.legalCraftActions(context(AMULET, lvl), st).filter(a => a.kind === kind).map(a => a.orb))];
  const rare = item('rare', [mod(LIFE, 8)]), magic = item('magic', [mod(LIFE, 8)]);
  assert.deepEqual(orbs(34, rare, 'exalt'), ['exalt']); assert.deepEqual(orbs(35, rare, 'exalt'), ['exalt', 'gexalt']); assert.deepEqual(orbs(50, rare, 'exalt'), ['exalt', 'gexalt', 'pexalt']);
  assert.deepEqual(orbs(49, rare, 'chaos'), ['chaos', 'gchaos']); assert.deepEqual(orbs(50, rare, 'chaos'), ['chaos', 'gchaos', 'pchaos']);
  assert.deepEqual(orbs(43, item('normal'), 'transmute'), ['transmute']); assert.deepEqual(orbs(44, item('normal'), 'transmute'), ['transmute', 'gtransmute']);
  assert.deepEqual(orbs(70, item('normal'), 'transmute'), ['transmute', 'gtransmute', 'ptransmute']);
  assert.deepEqual(orbs(69, magic, 'augment'), ['augment', 'gaug']); assert.deepEqual(orbs(70, magic, 'augment'), ['augment', 'gaug', 'paug']);
  assert.deepEqual(orbs(34, magic, 'regal'), ['regal']); assert.deepEqual(orbs(50, magic, 'regal'), ['regal', 'gregal', 'pregal']);
  assert.ok(E.legalCraftActions(C, item('rare', [mod(LIFE)])).every(a => Object.keys(a.ledger).length >= 1));
});

test('legal actions respect the league: a forced-side Regal needs a Coronation omen, which only Standard has', () => {
  const st = item('magic', [mod(FIRE)]), sides = league => [...new Set([...E.legalCraftActions(Object.assign(context(), {league}), st)].filter(a => a.kind === 'regal').map(a => a.side))];
  assert.deepEqual(sides('challenge'), ['any']);
  assert.deepEqual(sides('standard'), ['any', 'prefix', 'suffix']);
});

test('every step the staged policy takes is one of the legal actions for the item it was taken on (40 random crafts)', () => {
  const {randomCraft, contextOf, strategyOf} = require('./support/random-crafts.cjs');
  const same = (a, b) => a.kind === b.kind && (a.side || null) === (b.side || null) && JSON.stringify(a.ledger) === JSON.stringify(b.ledger);
  let steps = 0;
  for (let seed = 7001; seed <= 7040; seed++) {
    const craft = randomCraft(E, seed), C = contextOf(E, craft), S = strategyOf(E, C, craft);
    const run = E.runStrategy(C, S, 3, craft.trialSeed, 0, 1, {trace: true, maxActions: 60});
    for (const trial of run.trials) {
      let st = E.craftStart(C);
      for (const step of trial.trace) {
        const legal = E.legalCraftActions(C, st);
        assert.ok(legal.some(a => same(a, step)), `seed ${seed}: ${step.kind}/${step.side} ${JSON.stringify(step.ledger)} is not in the legal list`);
        st = step.state; steps++;
      }
    }
  }
  assert.ok(steps > 1500, `${steps} steps checked`);
});

// ---------- the trial loop makes the same checks, whatever policy asks ----------

test('the trial loop refuses a step the rules refuse: wrong rarity, an orb above the item\'s level, a corrupted item', () => {
  const extra = 'globalThis.__script=null;nextCraftAction=function(C,P,st,rt){return __script.shift()(st);};';
  const S = createEngine({extra}), policy = {version: 1, stages: {}, scope: 'full', S: {label: 'scripted'}, all: [], desTargets: []};
  const context = (itemLvl, start) => Object.assign(S.planContext(S.BASES['2'], [], [], [], itemLvl, 'normal', 'custom'), {league: 'challenge'}, start ? {start} : {});
  const run = (C, steps) => { S.context.__script = steps.map(a => () => a).concat([() => ({kind: 'terminal', status: 'failed', reason: 'script_end'})]); return S.simTrial(C, policy, S.mulberry(2), {trace: true}); };
  const life = S.sMod(S.BASES['2'].mods.find(m => m.name === LIFE && !m.des), 8);
  const cases = [
    ['a second Transmutation, on the Magic item', context(82), [TRANSMUTE, TRANSMUTE], 'wrong_rarity_for_orb', 1],
    ['a Regal Orb on a Normal item', context(82), [REGAL], 'wrong_rarity_for_orb', 0],
    ['an Exalted Orb on a Magic item', context(82), [TRANSMUTE, exalt('prefix')], 'wrong_rarity_for_orb', 1],
    ['a Perfect Exalted Orb on an item of level 30', context(30, {rarity: 'rare', mods: [life]}), [exalt('suffix', 'pexalt')], 'ineligible_currency', 0],
    ['an Exalted Orb on a corrupted item', context(82, {rarity: 'rare', mods: [life], corrupted: true}), [exalt('suffix')], 'item_cannot_be_modified', 0],
    ['an Annulment on a Normal item', context(82), [annul('prefix')], 'no_removable_modifier', 0],
  ];
  for (const [what, C, steps, reason, operations] of cases) {
    const trial = run(C, steps);
    assert.equal(trial.status, 'failed', what); assert.equal(trial.reason, reason, what);
    assert.equal(trial.operations, operations, what);
    assert.equal(trial.cost, operations ? trial.cost : 0, what);
  }
  // A refused step costs nothing: the currency of the refused action is not in the ledger.
  const refused = run(context(82), [TRANSMUTE, exalt('prefix')]);
  assert.deepEqual(Object.keys(refused.counts), ['orb:transmute']);
});
