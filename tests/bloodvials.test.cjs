'use strict';
// Bloodvials. The vials' own texts: "Applies a Bloodmark in place of a suffix modifier of your choice on a Weapon" (Bloodvial of
// Komaki), "on an Armour Item" (Eldra), "on an Amulet or Ring" (Rithva), "on an Amulet or Belt" (Sevira). The glossary: "Bloodmarks
// behave identically to Forgemarks, but transform into exclusive Bloodforged Modifiers when the item is Reforged. An item may only
// have a single Bloodmark."; of Forgemarks: "There is no limit to the number of Forgemarks an item can have, but you cannot Forgemark
// an item that already has a Fractured Modifier."
//
// 1. The data: which vial has which modifiers on which base, and that none of them ever rolls.
// 2. The rule functions: where a vial goes, what its mark is refused on, what the Reforge gives, with a Forgemark in the same Reforge.
// 3. The independent checker says the same of every such step.
// 4. The owner's ring: its two fractured modifiers come from one Reforge, and no other order of steps makes such an item.
// 5. The search: its steps against the rule functions, costs worked out by hand, the plan played out, and what it says without a price.
//
// Not confirmed in game, and said by every plan that uses a vial: how often each of a vial's modifiers comes (nobody has published
// it: 1 in n, or the player's own chance), and the order in which one Reforge turns the marks.
const test = require('node:test'), assert = require('node:assert/strict');
const {createEngine, planItem} = require('../engine.cjs');
const checker = require('./checker/rules.cjs'), bridge = require('./checker/bridge.cjs');
const {setPrices} = require('./support/fixed-prices.cjs');
const {stepAgainstRules, agreesWithPlan} = require('./support/solver-kit.cjs');
const {page, priced, text} = require('./support/page-kit.cjs');
const {REAL, itemText} = require('./support/item-text.cjs');
const {prng} = require('./support/random-crafts.cjs');
const {MARKETS} = require('./support/markets.cjs');

const SHIFT = Number(process.env.POE2_CHECK_SEED || 0) * 1000003, GUARD = {maxMs: 60000};
const RITHVA = 'Bloodvial of Rithva', SEVIRA = 'Bloodvial of Sevira', ELDRA = 'Bloodvial of Eldra', KOMAKI = 'Bloodvial of Komaki';
// What the steps of these crafts cost. Only what is named has a price: a tool without one is no step of a plan.
const PRICES = {'Orb of Transmutation': 0.3, 'Orb of Augmentation': 0.3, 'Regal Orb': 1, 'Exalted Orb': 1, 'Chaos Orb': 5, 'Orb of Annulment': 100, 'Orb of Alchemy': 1, [RITHVA]: 50};
const engine = (prices = PRICES) => { const E = createEngine(); setPrices(E, prices, {}); return E; };
const E = engine();
const named = (X, name) => Object.values(X.BASES).find(b => b.name === name);
const plain = x => JSON.parse(JSON.stringify(x));
const item = (rarity, mods = [], flags = {}) => ({rarity, mods, corrupted: false, sanctified: false, mirrored: false, ...flags});
const context = (X, base, itemLvl = 82, opts = {}, targets = [], keep = [], junk = []) => Object.assign(X.planContext(base, keep, junk, targets, itemLvl, keep.length || junk.length ? 'rare' : 'normal', keep.length || junk.length ? 'finish' : 'custom', opts), {league: 'challenge'});
// The Bloodforged modifier of a base whose text has these words.
const blood = (base, words) => { const m = base.mods.find(x => x.blood && x.tiers[0].val.includes(words)); if (!m) throw Error(`no Bloodforged modifier with "${words}" on ${base.name}`); return m; };
// Modifiers of a base that roll and share no group: n prefixes and n suffixes, each at its lowest tier.
function apart(X, base, n, not = []) {
  const taken = new Set(not), pick = side => base.mods.filter(m => !m.des && !m.essOnly && !m.blood && !m.tree && m.type === side).filter(m => {
    if (m.groups.some(g => taken.has(g))) return false; m.groups.forEach(g => taken.add(g)); return true; }).slice(0, n).map(m => X.sMod(m, m.tiers.length - 1));
  return {prefixes: pick('prefix'), suffixes: pick('suffix')};
}
const vialStep = (X, C, vial, mod) => Object.assign({}, X.craftMenu(C).find(a => a.kind === 'mark' && a.grade === 'blood' && a.tool === vial) || {kind: 'mark', grade: 'blood', tool: vial, ledger: {['mark:' + vial]: 1}}, {modId: mod.id});
const markStep = (X, C, grade, mod) => Object.assign({}, X.craftMenu(C).find(a => a.kind === 'mark' && a.grade === grade), {modId: mod.id});
const reforge = (X, C) => X.craftMenu(C).find(a => a.kind === 'reforge');
const after = (X, C, st, a, which = 0) => { const outs = X.craftOutcomes(C, st, a); return X.craftResultState(st, typeof which === 'function' ? outs.find(which) : outs[which]); };
const sum = list => list.reduce((n, o) => n + o.p, 0);

// ---------- 1. the data ----------

test('each vial has its modifiers for the bases it is used on, a mark with a name, and none of its modifiers ever rolls', () => {
  const ring = named(E, 'Ring'), amulet = named(E, 'Amulet'), belt = named(E, 'Belt');
  assert.deepEqual(plain(E.bloodVials(ring)), [RITHVA]); assert.deepEqual(plain(E.bloodVials(amulet)), [RITHVA, SEVIRA]); assert.deepEqual(plain(E.bloodVials(belt)), [SEVIRA]);
  for (const none of ['Quiver', 'Ruby', 'Time-Lost Diamond']) assert.deepEqual(plain(E.bloodVials(named(E, none))), [], none);
  assert.deepEqual(plain(E.bloodPool(ring, RITHVA).map(m => m.tiers[0].val)), ['Break 10–25% of Armour on Heavy Stunning an Enemy', 'Enemies in your Storms have -(15–25)% to all Elemental Resistances', '5–10% increased Reservation Efficiency of Skills',
    '10–12% increased Skill Speed while in Storm Skills you use yourself', '+1 to Level of all Wind Skill Gems']);
  // Two modifiers of amulets are in the pools of both vials for amulets.
  assert.deepEqual(plain(amulet.mods.filter(m => (m.blood || []).length === 2).map(m => m.tiers[0].val).sort()), ['Grants Skill: Impurity', 'Grants Skill: Unleash']);
  // Every vial of the client's facts: the classes it is for, a minimum modifier level of 65, and the name its mark has on an item.
  const facts = E.CLIENT_FACTS.bloodvials;
  assert.deepEqual(Object.keys(facts).sort(), [ELDRA, KOMAKI, RITHVA, SEVIRA]);
  for (const [vial, f] of Object.entries(facts)) { assert.equal(f.mark, 'Bloodmarked by ' + vial.replace('Bloodvial of ', '')); assert.equal(f.minModLevel, 65); assert.ok(f.classes.length > 0 && Object.keys(f.mods).length > 0); }
  assert.equal(E.MARK_GRADES.blood.minLvl, 65);
  // Every base: the vials of its modifiers are vials of the facts, a vial's pool on a base is the modifiers that name it, and it is no
  // larger than the vial's list. No roll gives one: it has no weight, and it is in no table that an orb draws from.
  let pools = 0;
  for (const base of Object.values(E.BASES)) {
    const C = context(E, base);
    for (const vial of E.bloodVials(base)) { const pool = E.bloodPool(base, vial); pools++;
      assert.ok(facts[vial] && pool.length > 0 && pool.length <= Object.keys(facts[vial].mods).length, `${base.name}, ${vial}`);
      assert.ok(pool.every(m => m.type === 'suffix' && m.tiers.length === 1 && m.tiers[0].weight === 0 && m.tiers[0].ilvl === 65 && facts[vial].mods[m.id.replace(/^blood_/, '')]), `${base.name}, ${vial}`); }
    for (const side of ['prefix', 'suffix', 'any']) for (const lvl of [0, 50]) assert.ok(!C.table(side, lvl).items.some(x => x.mod.blood), `${base.name}: a Bloodforged modifier in the table for ${side}`);
  }
  assert.equal(pools, 57, 'one vial for each of 56 bases, and a second one for amulets');
});

// ---------- 2. the rule functions ----------

test('a vial puts its Bloodmark in place of a suffix on a Rare item of level 65 or more that has no fractured modifier and no Bloodmark', () => {
  const ring = named(E, 'Ring'), C = context(E, ring), {prefixes: [p1, p2], suffixes: [s1, s2]} = apart(E, ring, 2), rare = item('rare', [p1, s1, s2]);
  assert.deepEqual(plain(E.craftMenu(C).filter(a => a.kind === 'mark' && a.grade === 'blood').map(a => [a.tool, a.ledger])), [[RITHVA, {['mark:' + RITHVA]: 1}]]);
  assert.ok(E.craftMenu(C).some(a => a.kind === 'reforge'));
  // On a suffix: the suffix goes and the mark holds its place.
  const outs = E.craftOutcomes(C, rare, vialStep(E, C, RITHVA, s1)); assert.equal(outs.length, 1); assert.equal(outs[0].p, 1); assert.equal(outs[0].removed.id, s1.id);
  const marked = E.craftResultState(rare, outs[0]), mark = marked.mods.find(m => m.mark);
  // (Fractured, as a Forgemark is on a real item: "Bloodmarks behave identically to Forgemarks".)
  assert.deepEqual(plain([mark.mark, mark.vial, mark.type, mark.name, mark.fractured, mark.groups]), ['blood', RITHVA, 'suffix', 'Bloodmark', true, []]);
  assert.deepEqual(marked.mods.map(m => m.type).sort(), ['prefix', 'suffix', 'suffix']); assert.equal(E.simStateError(marked, C.cap), null);
  // What it is refused on, each with its reason.
  const refused = (X, K, st, a) => X.craftRefusal(K, st, a);
  assert.equal(refused(E, C, rare, vialStep(E, C, RITHVA, p1)), 'bloodmark_needs_a_suffix');
  assert.equal(refused(E, C, item('magic', [s1]), vialStep(E, C, RITHVA, s1)), 'mark_needs_rare_item');
  assert.equal(refused(E, C, item('rare', [p1, E.sMod(p2, p2.ti, {fractured: true}), s1]), vialStep(E, C, RITHVA, s1)), 'item_has_fractured_modifier');
  assert.equal(refused(E, C, marked, vialStep(E, C, RITHVA, s2)), 'second_bloodmark');
  assert.equal(refused(E, C, marked, vialStep(E, C, RITHVA, mark)), 'already_marked');
  assert.equal(refused(E, C, item('rare', [p1, E.sMod(s1, s1.ti, {crafted: true})]), vialStep(E, C, RITHVA, s1)), 'mark_not_planned_on_this_modifier');
  assert.equal(refused(E, C, rare, vialStep(E, C, RITHVA, {id: 'not on the item'})), 'mark_needs_a_modifier');
  assert.equal(refused(E, C, rare, vialStep(E, C, SEVIRA, s1)), 'wrong_mark_for_item', 'the vial for amulets and belts on a ring');
  assert.equal(refused(E, C, rare, vialStep(E, C, 'Bloodvial of Nobody', s1)), 'wrong_mark_for_item');
  const low = context(E, ring, 64); assert.equal(refused(E, low, rare, vialStep(E, low, RITHVA, s1)), 'ineligible_currency'); assert.equal(refused(E, context(E, ring, 65), rare, vialStep(E, C, RITHVA, s1)), null);
  // A base that no vial has a modifier for takes none: a quiver, a jewel.
  for (const name of ['Quiver', 'Ruby']) { const base = named(E, name), K = context(E, base), {suffixes: [s]} = apart(E, base, 1);
    assert.ok(!E.craftMenu(K).some(a => a.grade === 'blood')); for (const vial of [RITHVA, SEVIRA, ELDRA, KOMAKI]) assert.equal(refused(E, K, item('rare', [s]), vialStep(E, K, vial, s)), 'wrong_mark_for_item', `${name}, ${vial}`); }
  // With the Bloodmark on the item only a mark and the Reforge are steps, as with a Forgemark.
  assert.deepEqual([...new Set(E.legalCraftActions(C, marked).map(a => a.kind))].sort(), ['mark', 'reforge']);
  // (A step that is refused says why in words.)
  assert.throws(() => E.craftOutcomes(C, rare, vialStep(E, C, RITHVA, p1)), /mark: A Bloodvial applies its Bloodmark in place of a suffix\./);
  assert.throws(() => E.craftOutcomes(C, marked, vialStep(E, C, RITHVA, s2)), /mark: An item may only have a single Bloodmark\./);
});

test('the Reforge turns the Bloodmark into one of the vial\'s modifiers that can be on the item, fractured: 1 in n each, or by the chance that was typed', () => {
  const ring = named(E, 'Ring'), storms = blood(ring, 'Storms'), wind = blood(ring, 'Wind Skill Gems'), {prefixes: [p1], suffixes: [s1, s2]} = apart(E, ring, 2);
  const marked = (X, C) => after(X, C, item('rare', [p1, s1, s2]), vialStep(X, C, RITHVA, s1));
  // Nothing asked for, or one of the five, and no chance typed: each of the five with 1 in 5.
  for (const targets of [[], [E.flatten(storms, 0)]]) {
    const C = context(E, ring, 82, {}, targets), st = marked(E, C), outs = E.craftOutcomes(C, st, reforge(E, C));
    assert.deepEqual(plain(outs.map(o => o.added.id).sort()), plain(E.bloodPool(ring, RITHVA).map(m => m.id).sort()));
    assert.ok(outs.every(o => Math.abs(o.p - 0.2) < 1e-12 && o.added.fractured === true && o.added.type === 'suffix' && o.removed.mark === 'blood')); assert.ok(Math.abs(sum(outs) - 1) < 1e-12);
    const done = E.craftResultState(st, outs.find(o => o.added.id === storms.id));
    assert.deepEqual(plain(done.mods.map(m => [m.type, !!m.fractured, !!m.mark]).sort()), [['prefix', false, false], ['suffix', false, false], ['suffix', true, false]]); assert.equal(E.simStateError(done, C.cap), null);
    // The item has a fractured modifier now: no mark of any kind goes on it, and nothing is left to reforge.
    assert.equal(E.craftRefusal(C, done, vialStep(E, C, RITHVA, s2)), 'item_has_fractured_modifier'); assert.equal(E.craftRefusal(C, done, markStep(E, C, 'greater', p1)), 'item_has_fractured_modifier'); assert.equal(E.craftRefusal(C, done, reforge(E, C)), 'nothing_to_reforge');
  }
  // A typed chance is for the one that was asked for; the other four share the rest.
  { const C = context(E, ring, 82, {bloodChance: 0.4}, [E.flatten(storms, 0)]), by = new Map(E.craftOutcomes(C, marked(E, C), reforge(E, C)).map(o => [o.added.id, o.p]));
    assert.equal(C.bloodChance, 0.4); assert.ok(Math.abs(by.get(storms.id) - 0.4) < 1e-12); assert.equal(by.size, 5); for (const [id, p] of by) if (id !== storms.id) assert.ok(Math.abs(p - 0.15) < 1e-12); }
  // Two that would do are one wanted modifier (anyOf): without a chance 1 in 5 each, so 2 in 5; with one, they share it.
  { const C = context(E, ring, 82, {}, [E.flatten(storms, 0), E.flatten(wind, 0)]), want = E.craftBloodWanted(C);
    assert.equal(C.targets.filter(t => t.blood).length, 1); assert.deepEqual(plain(want.anyOf.slice().sort()), [storms.id, wind.id].sort()); assert.deepEqual(plain(want.blood), [RITHVA]); assert.match(want.name, /^.+ or .+$/);
    assert.ok(E.craftOutcomes(C, marked(E, C), reforge(E, C)).every(o => Math.abs(o.p - 0.2) < 1e-12));
    const K = context(E, ring, 82, {bloodChance: 0.5}, [E.flatten(storms, 0), E.flatten(wind, 0)]), by = new Map(E.craftOutcomes(K, marked(E, K), reforge(E, K)).map(o => [o.added.id, o.p]));
    assert.ok(Math.abs(by.get(storms.id) - 0.25) < 1e-12 && Math.abs(by.get(wind.id) - 0.25) < 1e-12); assert.ok(Math.abs([...by.values()].reduce((a, b) => a + b, 0) - 1) < 1e-12);
    // Either of them on the item is the wanted modifier.
    for (const m of [storms, wind]) assert.equal(E.context.simSatisfies(E.sMod(m, 0, {fractured: true}), want), true); assert.equal(E.context.simSatisfies(E.sMod(blood(ring, 'Reservation'), 0, {fractured: true}), want), false); }
  // A chance of 1: only what was asked for comes. A chance typed for a craft that asks for all five changes nothing.
  { const C = context(E, ring, 82, {bloodChance: 1}, [E.flatten(storms, 0)]), outs = E.craftOutcomes(C, marked(E, C), reforge(E, C)); assert.deepEqual(plain(outs.map(o => [o.added.id, o.p])), [[storms.id, 1]]);
    const all = context(E, ring, 82, {bloodChance: 0.3}, E.bloodPool(ring, RITHVA).map(m => E.flatten(m, 0))); assert.ok(E.craftOutcomes(all, marked(E, all), reforge(E, all)).every(o => Math.abs(o.p - 0.2) < 1e-12)); }
  // What is no chance is not taken for one.
  for (const bad of [0, -1, 1.5, NaN, '0.5', null]) assert.equal(context(E, ring, 82, {bloodChance: bad}, [E.flatten(storms, 0)]).bloodChance, null, String(bad));
});

test('a modifier of the vial whose kind is on the item cannot come: the amulet\'s level of all Warcry Skill Gems beside a level of all Spell Skills', () => {
  const amulet = named(E, 'Amulet'), C = context(E, amulet), warcry = blood(amulet, 'Warcry'), spells = amulet.mods.find(m => m.name === '+# to Level of all Spell Skills' && !m.des);
  assert.ok(warcry.groups.some(g => spells.groups.includes(g)), 'the two are of one family in the client');
  const {prefixes: [p1], suffixes: [s1, s2]} = apart(E, amulet, 2, spells.groups), marked = after(E, C, item('rare', [p1, s1, s2]), vialStep(E, C, RITHVA, s1));
  const usual = E.craftOutcomes(C, marked, reforge(E, C)); assert.equal(usual.length, 6); assert.ok(usual.some(o => o.added.id === warcry.id) && usual.every(o => Math.abs(o.p - 1 / 6) < 1e-12));
  const beside = after(E, C, item('rare', [p1, s1, E.sMod(spells, 0)]), vialStep(E, C, RITHVA, s1)), fewer = E.craftOutcomes(C, beside, reforge(E, C));
  assert.equal(fewer.length, 5); assert.ok(!fewer.some(o => o.added.id === warcry.id) && fewer.every(o => Math.abs(o.p - 0.2) < 1e-12));
  // On the level of Spell Skills itself the mark takes that modifier's place, and the Warcry one can come again.
  const onIt = after(E, C, item('rare', [p1, s1, E.sMod(spells, 0)]), vialStep(E, C, RITHVA, spells)); assert.equal(E.craftOutcomes(C, onIt, reforge(E, C)).length, 6);
  // The amulet's other vial has its own five; the two that both vials have come from either.
  const sevira = after(E, C, item('rare', [p1, s1, s2]), vialStep(E, C, SEVIRA, s1)), theirs = E.craftOutcomes(C, sevira, reforge(E, C)).map(o => o.added.id);
  assert.equal(theirs.length, 5); assert.deepEqual(plain(theirs.filter(id => usual.some(o => o.added.id === id)).map(id => amulet.mods.find(m => m.id === id).tiers[0].val).sort()), ['Grants Skill: Impurity', 'Grants Skill: Unleash']);
});

test('a Forgemark and a Bloodmark on one item: one Reforge turns both, the Forgemark first, and the item then has two fractured modifiers and takes no further mark', () => {
  const X = engine({...PRICES, 'Auric Gold': 30, 'Eternal Gold': 120, 'Fracturing Orb': 20}), ring = named(X, 'Ring'), C = context(X, ring), {prefixes: [p1, p2], suffixes: [s1, s2]} = apart(X, ring, 2), start = item('rare', [p1, p2, s1, s2]);
  const bloodforged = m => !!ring.mods.find(x => x.id === m.id).blood;
  // In either order of placing them.
  const ways = [after(X, C, after(X, C, start, markStep(X, C, 'greater', p1)), vialStep(X, C, RITHVA, s1)), after(X, C, after(X, C, start, vialStep(X, C, RITHVA, s1)), markStep(X, C, 'greater', p1))];
  for (const both of ways) {
    assert.deepEqual(plain(both.mods.filter(m => m.mark).map(m => `${m.type} ${m.mark}`).sort()), ['prefix greater', 'suffix blood']);
    const first = X.craftOutcomes(C, both, reforge(X, C)); assert.ok(first.length > 5 && first.every(o => o.removed.mark === 'greater' && o.added.type === 'prefix' && o.added.fractured && !bloodforged(o.added)), 'the Forgemark is turned first, into a prefix that rolls');
    const half = X.craftResultState(both, first[0]); assert.deepEqual([...new Set(X.legalCraftActions(C, half).map(a => a.kind))], ['reforge'], 'between the two only the Reforge goes on');
    const second = X.craftOutcomes(C, half, reforge(X, C)); assert.equal(second.length, 5); assert.ok(second.every(o => o.removed.mark === 'blood' && bloodforged(o.added) && o.added.fractured && Math.abs(o.p - 0.2) < 1e-12));
    const done = X.craftResultState(half, second[0]); assert.equal(done.mods.filter(m => m.fractured).length, 2); assert.equal(done.mods.some(m => m.mark), false); assert.equal(X.simStateError(done, C.cap), null);
    assert.equal(X.craftRefusal(C, done, markStep(X, C, 'greater', p2)), 'item_has_fractured_modifier'); assert.equal(X.craftRefusal(C, done, vialStep(X, C, RITHVA, s2)), 'item_has_fractured_modifier');
    assert.ok(X.craftRefusal(C, done, X.craftMenu(C).find(a => a.kind === 'fracture')), 'a Fracturing Orb is not for a fractured item');
  }
  // The other orders that could give two fractured modifiers are all refused: a vial after a Fracturing Orb or after a Reforge, a
  // Forgemark or a Fracturing Orb after the Bloodmark was reforged.
  const fractured = item('rare', [X.sMod(p1, p1.ti, {fractured: true}), p2, s1, s2]); assert.equal(X.craftRefusal(C, fractured, vialStep(X, C, RITHVA, s1)), 'item_has_fractured_modifier');
  const bled = after(X, C, after(X, C, start, vialStep(X, C, RITHVA, s1)), reforge(X, C)); assert.equal(X.craftRefusal(C, bled, markStep(X, C, 'perfect', p1)), 'item_has_fractured_modifier'); assert.ok(X.craftRefusal(C, bled, X.craftMenu(C).find(a => a.kind === 'fracture')));
});

// ---------- 3. the independent checker ----------

test('the checker says the same of every vial, every mark and every Reforge on a set of items, and of what a Bloodmark becomes', () => {
  const X = engine({...PRICES, 'Auric Gold': 30, 'Eternal Gold': 120, 'Vermilion Gold': 5, 'Incurable Hide': 30, 'Sanguine Iron': 30, [SEVIRA]: 50, [ELDRA]: 50, [KOMAKI]: 50});
  let agreed = 0, turned = 0;
  for (const [name, level] of [['Ring', 82], ['Ring', 65], ['Ring', 64], ['Amulet', 82], ['Belt', 82], ['Body Armour (STR)', 82], ['Shield (STR)', 70], ['One Hand Mace', 70], ['Wand', 82], ['Quiver', 82], ['Ruby', 82]]) {
    const base = named(X, name), {prefixes, suffixes} = apart(X, base, 2), wanted = base.mods.filter(m => m.blood).slice(0, 2).map(m => X.flatten(m, 0));
    // Without a wanted modifier, with one and with two; and with a typed chance, which the checker has no part in.
    for (const [targets, opts] of [[[], {}], [wanted.slice(0, 1), {}], [wanted, {bloodChance: 0.35}]]) {
      const C = context(X, base, level, {basePrice: 5, ...opts}, targets);
      const items = [item('rare', [prefixes[0], suffixes[0]]), item('rare', [...prefixes, ...suffixes]), item('magic', [suffixes[0]]), item('rare', [prefixes[0], X.sMod(suffixes[0], suffixes[0].ti, {fractured: true}), suffixes[1]]),
        item('rare', [prefixes[0], X.sMod(suffixes[0], suffixes[0].ti, {crafted: true}), suffixes[1]]), item('rare', [suffixes[0]], {corrupted: true})];
      // (Every vial there is, on every modifier: a wrong one is refused by both.)
      const vials = st => [RITHVA, SEVIRA, ELDRA, KOMAKI].flatMap(vial => st.mods.map(m => vialStep(X, C, vial, m)));
      for (const st of items) {
        let cur = st;
        for (let round = 0; round < 5; round++) {
          const all = [...X.craftMenu(C)].filter(a => a.kind === 'mark' || a.kind === 'reforge' || cur.mods.some(m => m.mark)).concat([...X.craftMarkActions(C, cur)], vials(cur));
          for (const a of all) {
            const r = bridge.compareAction(X, C, cur, a); agreed++;
            assert.equal(r.agree, true, `${name} ${level}, ${cur.rarity} [${cur.mods.map(m => m.name).join('; ')}], ${a.kind} ${a.grade || ''} ${a.tool || ''} ${a.modId || ''}: ${r.kind} ${r.engineReason || ''} ${r.rule || ''} ${r.result || ''}`);
            // What a Bloodmark becomes: the checker gives every modifier that can come, with no chance of its own. The engine's results are
            // those same modifiers, all of them; without a typed chance each with an even share.
            if (a.kind === 'reforge' && r.oddsUnknown) { turned++;
              const mine = X.craftOutcomes(C, cur, a), theirs = checker.use(bridge.itemOf(X, C, cur), bridge.toolsOf(X, a.ledger, a.kind), bridge.optionsOf(X, C, bridge.itemOf(X, C, cur), null, null)).results;
              assert.deepEqual(plain(mine.map(o => o.added.id).sort()), plain(theirs.map(o => o.added.id).sort()), `${name} ${level}`);
              if (opts.bloodChance == null) assert.ok(mine.every(o => Math.abs(o.p - 1 / theirs.length) < 1e-12), `${name} ${level}: even shares`);
              else assert.ok(Math.abs(sum(mine.filter(o => wanted.some(t => t.id === o.added.id))) - 0.35) < 1e-12 || !mine.some(o => wanted.some(t => t.id === o.added.id)), `${name} ${level}: the typed chance`); }
          }
          const next = X.legalCraftActions(C, cur).filter(a => a.kind === 'mark' || a.kind === 'reforge').concat(vials(cur).filter(a => !X.craftRefusal(C, cur, a))); if (!next.length) break;
          // A vial first where one goes, then a Forgemark, then the Reforge to the end.
          const a = (round === 0 && next.find(x => x.grade === 'blood')) || (round === 1 && next.find(x => x.kind === 'mark' && x.grade !== 'blood')) || next.find(x => x.kind === 'reforge') || next[0];
          cur = X.craftResultState(cur, X.craftOutcomes(C, cur, a)[0]);
        }
      }
    }
  }
  assert.ok(agreed > 3000 && turned >= 20, `${agreed} comparisons, ${turned} of them of a Bloodmark being turned`);
  // What the checker refuses, by rule, from the game's own texts.
  const ring = named(X, 'Ring'), belt = named(X, 'Belt'), quiver = named(X, 'Quiver'), {prefixes: [p1], suffixes: [s1, s2]} = apart(X, ring, 2), b = apart(X, belt, 1), q = apart(X, quiver, 1);
  const made = (base, rarity, mods, level = 82) => ({base, itemLevel: level, rarity, mods: mods.map(m => m.mark ? m : ({id: m.id, tier: m.ti, crafted: !!m.crafted, fractured: !!m.fractured})), corrupted: false, sanctified: false, mirrored: false, plusSuffix: 0, plusCrafted: 0, pending: 0, owed: null});
  const asked = (base, rarity, mods, tool, chosen, level) => { const it = made(base, rarity, mods, level); return checker.use(it, [tool], {chosen: chosen == null ? null : it.mods[chosen]}); };
  assert.equal(asked(ring, 'rare', [p1, s1], RITHVA, 1).results.length, 1); assert.deepEqual(plain(asked(ring, 'rare', [p1, s1], RITHVA, 1).results[0].added), {mark: 'blood', side: 'suffix', fractured: true, vial: RITHVA});
  assert.equal(asked(ring, 'rare', [p1, s1], RITHVA, 0).rule, 'bloodmark-on-prefix');
  assert.equal(asked(ring, 'magic', [s1], RITHVA, 0).rule, 'mark-on-other-rarity');
  assert.equal(asked(ring, 'rare', [p1, s1], RITHVA, 1, 64).rule, 'item-level-below-minimum');
  assert.equal(asked(ring, 'rare', [X.sMod(p1, p1.ti, {fractured: true}), s1], RITHVA, 1).rule, 'fractured-item');
  assert.equal(asked(ring, 'rare', [p1, s1, {mark: 'blood', side: 'suffix', vial: RITHVA}], RITHVA, 1).rule, 'second-bloodmark');
  assert.equal(asked(ring, 'rare', [p1, {mark: 'blood', side: 'suffix', vial: RITHVA}], RITHVA, 1).rule, 'mark-on-mark');
  assert.equal(asked(ring, 'rare', [p1, s1], RITHVA, null).rule, 'no-modifier-chosen');
  assert.equal(asked(ring, 'rare', [p1, X.sMod(s1, s1.ti, {crafted: true})], RITHVA, 1).rule, 'mark-on-crafted');
  // Each vial where its text puts it: the ring's vial is not for a belt, the belt's not for a ring, the armour's not for a belt, the weapons' not for a quiver.
  assert.equal(asked(ring, 'rare', [p1, s1], SEVIRA, 1).rule, 'wrong-mark'); assert.equal(asked(belt, 'rare', [b.suffixes[0]], RITHVA, 0).rule, 'wrong-mark'); assert.equal(asked(belt, 'rare', [b.suffixes[0]], SEVIRA, 0).results.length, 1);
  assert.equal(asked(belt, 'rare', [b.suffixes[0]], ELDRA, 0).rule, 'wrong-mark'); assert.equal(asked(quiver, 'rare', [q.suffixes[0]], KOMAKI, 0).rule, 'wrong-mark');
  // An item that the rules do not allow to exist: two Bloodforged modifiers, a Bloodmark beside one, one that is not fractured.
  const [storms, wind] = [blood(ring, 'Storms'), blood(ring, 'Wind Skill Gems')].map(m => X.sMod(m, 0, {fractured: true}));
  assert.deepEqual(checker.problems(made(ring, 'rare', [p1, storms])), []);
  assert.deepEqual(checker.problems(made(ring, 'rare', [p1, storms, wind])).map(x => x.rule), ['second-bloodforged']);
  assert.deepEqual(checker.problems(made(ring, 'rare', [p1, storms, {mark: 'blood', side: 'suffix', vial: RITHVA}])).map(x => x.rule), ['second-bloodforged']);
  assert.deepEqual(checker.problems(made(ring, 'rare', [p1, X.sMod(blood(ring, 'Storms'), 0)])).map(x => x.rule), ['bloodforged-not-fractured']);
  assert.deepEqual(checker.problems(made(ring, 'rare', [p1, storms], 64)).map(x => x.rule), ['above-item-level']);
});

// ---------- 4. the owner's ring ----------

// The ring of tests/support/item-text.cjs (REAL.ring), copied in the game: a Bloodforged suffix of Bloodvial of Rithva and a second
// fractured modifier, a prefix that rolls, beside a crafted one from an essence and a desecrated one.
test('the owner\'s ring is read as it is, and legal steps make it: one Reforge gives its two fractured modifiers, and no other order could', () => {
  const P = priced({'Exalted Orb': 1}), V = P.context.V, ring = named(P, 'Ring'), read = V.readItem(REAL.ring);
  const lines = Array.from(read.mods, entry => { const found = V.readMatches(ring, entry, read.told); assert.equal(found.length, 1, entry.text); assert.equal(found[0].tiers.length, 1, entry.text); return {m: found[0].m, ti: found[0].tiers[0], entry}; });
  const word = l => [l.m.name, l.m.type, l.ti, !!l.entry.fractured, !!l.entry.crafted, !!l.m.des].join(' | ');
  assert.deepEqual(lines.map(word), ['#% increased Rarity of Items found | prefix | 0 | true | false | false', '+# to maximum Mana | prefix | 3 | false | false | false', '#% increased maximum Mana | prefix | 0 | false | true | false',
    'Enemies in your Storms have -#% to all Elemental Resistances | suffix | 0 | true | false | false', '#% increased Rarity of Items found | suffix | 0 | false | false | false', '#% increased Cooldown Recovery Rate | suffix | 0 | false | false | true']);
  const [rarity, mana, percent, storms, found, cooldown] = lines.map(l => l.m);
  assert.deepEqual(plain(storms.blood), [RITHVA]); assert.equal(read.itemLevel, 80);
  // The craft that wants these six, on a ring of the item's level, with a chance for the reveal.
  const want = lines.map(l => Object.assign(P.flatten(l.m, l.ti), l.entry.crafted ? {crafted: true} : {})), C = Object.assign(P.planContext(ring, [], [], want, 80, 'normal', 'custom', {basePrice: 5, desChance: 0.3}), {league: 'challenge'});
  // A Rare ring with the Mana and the suffix Rarity on it and three other modifiers, one of them a suffix.
  const {prefixes: [j1, j2], suffixes: [j3]} = apart(P, ring, 2, [rarity, mana, percent, storms, found, cooldown].flatMap(m => m.groups));
  let st = item('rare', [j1, P.sMod(mana, 3), j2, j3, P.sMod(found, 0)]), steps = 0;
  // Every step is one that the rule functions allow and the checker agrees with; the result taken is one of its results.
  const take = (pick, result) => { const a = typeof pick === 'function' ? P.legalCraftActions(C, st).concat(P.craftMarkActions(C, st)).find(pick) : pick; assert.ok(a && !P.craftRefusal(C, st, a), 'a legal step');
    const same = bridge.compareAction(P, C, st, a); assert.equal(same.agree, true, `${a.kind}: ${same.kind} ${same.rule || ''} ${same.result || ''}`);
    const o = P.craftOutcomes(C, st, a).find(result); assert.ok(o && o.p > 0, `${a.kind}: that result can come`); st = P.craftResultState(st, o); steps++; return o.p; };
  take(a => a.kind === 'mark' && a.grade === 'greater' && a.modId === j1.id, () => true);           // a Greater Forgemark in place of a prefix
  take(a => a.kind === 'mark' && a.grade === 'blood' && a.modId === j3.id, () => true);             // the vial's Bloodmark in place of a suffix
  assert.deepEqual(plain(st.mods.filter(m => m.mark).map(m => m.name)), ['Greater Forgemark', 'Bloodmark']);
  const lucky = take(a => a.kind === 'reforge', o => o.added.id === rarity.id && o.added.ti === 0);   // the Reforge: the prefix Rarity at its best tier...
  const hit = take(a => a.kind === 'reforge', o => o.added.id === storms.id);                          // ...and the Bloodforged suffix
  assert.ok(lucky > 0 && lucky < 0.2); assert.ok(Math.abs(hit - 0.2) < 1e-12, 'one of the vial\'s five for rings');
  assert.deepEqual(plain(st.mods.filter(m => m.fractured).map(m => m.id).sort()), [rarity.id, storms.id].sort());
  // (The essence's crafted prefix, in place of the last other modifier: with three prefixes on the ring it takes the omen that names the side.)
  take(a => a.kind === 'essence_replace' && a.targetId === percent.id && a.side === 'prefix' && a.random, o => o.removed.id === j2.id);
  take(a => a.kind === 'desecrate' && a.side === 'suffix' && a.grade === 'Preserved', () => true);    // a bone: a third suffix, not revealed
  take(a => a.kind === 'reveal' && !a.echoes, o => o.added.id === cooldown.id);                      // and the reveal
  // The item is the owner's ring, modifier for modifier.
  const key = m => [m.id, m.type, m.ti, !!m.fractured, !!m.crafted].join(' ');
  assert.deepEqual(st.mods.map(key).sort(), lines.map(l => [l.m.id, l.m.type, l.ti, !!l.entry.fractured, !!l.entry.crafted].join(' ')).sort()); assert.equal(steps, 7);
  assert.equal(P.simStateError(st, C.cap), null); assert.deepEqual(checker.problems(bridge.itemOf(P, C, st)), []);
  // No other order: once either fractured modifier is on the item alone, the step for the other is refused, by the rule functions and by the checker.
  const fracture = P.craftMenu(C).find(a => a.kind === 'fracture'), other = (st0, a) => { assert.ok(P.craftRefusal(C, st0, a), a.kind); assert.equal(bridge.compareAction(P, C, st0, a).agree, true); };
  const onlyBlood = item('rare', [j1, P.sMod(mana, 3), P.sMod(storms, 0, {fractured: true}), P.sMod(found, 0)]), onlyRarity = item('rare', [P.sMod(rarity, 0, {fractured: true}), P.sMod(mana, 3), j3, P.sMod(found, 0)]);
  for (const grade of ['greater', 'perfect']) other(onlyBlood, markStep(P, C, grade, j1));
  other(onlyBlood, fracture); other(onlyRarity, vialStep(P, C, RITHVA, j3)); other(onlyRarity, fracture);
});

// ---------- 5. the search ----------

const LIFE = '+# to maximum Life', COLD = '+#% to Cold Resistance', RARITY = '#% increased Rarity of Items found';
const searchAgainstRules = (...given) => stepAgainstRules(assert, ...given);
const rare = mods => item('rare', mods);
// The mark that a vial leaves, as the rule functions make it.
const bloodmark = (X, vial) => X.context.forgeMark({id: 'gone', type: 'suffix', ti: 0, groups: []}, 'blood', vial);

test('the search\'s summary of a vial\'s mark and of its Reforge agrees with the rule functions, step by step, on hand-made items', () => {
  const X = engine({...PRICES, 'Auric Gold': 30, 'Eternal Gold': 120, [SEVIRA]: 70}), ring = named(X, 'Ring'), storms = blood(ring, 'Storms'), sm = (base, name, tier, extra) => X.sMod(base.mods.find(m => m.name === name && !m.des), tier, extra);
  const {prefixes: [p1], suffixes: [s1, s2]} = apart(X, ring, 2, ring.mods.filter(m => [LIFE, COLD].includes(m.name)).flatMap(m => m.groups));
  let compared = 0;
  for (const opts of [{basePrice: 5, leftovers: true}, {basePrice: 5}, {basePrice: 5, leftovers: true, atLeast: 1}, {basePrice: 5, leftovers: true, bloodChance: 0.35}]) {
    const C = context(X, ring, 82, opts, [X.flatten(storms, 0), X.flatten(ring.mods.find(m => m.name === LIFE && !m.des), 2)]), G = X.solverGraph(C), M = G.M;
    const vials = [...G.menu].filter(a => a.kind === 'mark' && a.grade === 'blood'), forge = [...G.menu].filter(a => a.kind === 'mark' && a.grade !== 'blood'), again = [...G.menu].find(a => a.kind === 'reforge');
    // The vial is a step for every class of modifier that is a suffix, and for none that is a prefix.
    assert.ok(vials.length >= 1 && vials.every(a => a.tool === RITHVA && a.cls && (a.cls.j === 'suffix' || M.btypes[a.cls.b].side === 'suffix')), JSON.stringify(vials.map(a => a.what)));
    assert.ok(vials.some(a => a.cls.j === 'suffix') && again); assert.equal(M.blood.needed, opts.atLeast == null); assert.equal(M.blood.vials.length, 1);
    const life = sm(ring, LIFE, 2), low = sm(ring, LIFE, 6), mark = bloodmark(X, RITHVA);
    // The mark: on rings with and without a suffix that can go, with a fractured modifier, with a Bloodmark, and on a Magic one.
    let allowed = 0, none = 0;
    for (const st of [rare([p1, s1]), rare([life, s1, s2]), rare([low, p1, s1]), rare([life, p1]), rare([X.sMod(p1, p1.ti, {fractured: true}), s1]), rare([p1, s1, mark]), item('magic', [s1]), rare([p1, X.sMod(s1, s1.ti, {crafted: true})])]) {
      let here = 0; for (const a of vials) if (searchAgainstRules(X, C, G, st, a)) here++; allowed += here; if (!here) none++; }
    assert.ok(allowed >= 3 && none === 5, `${allowed} marks compared, ${none} items that take none`); compared += allowed;
    // The Reforge of the Bloodmark alone, on rings whose other modifiers are all named: what was asked for with its chance, any other
    // result an item that cannot be finished, or (where the craft can do without it and others may stay) a suffix that stays for good.
    for (const st of [rare([mark]), rare([life, mark]), rare([low, mark]), rare([life, sm(ring, COLD, 6), mark])]) { assert.equal(searchAgainstRules(X, C, G, st, again), true); compared++; }
    const results = X.solverOutcomes(M, X.solverPosition(M, rare([life, mark])), again), hit = results.filter(([, u]) => u !== 'dead' && u.t[M.blood.i]).reduce((n, [p]) => n + p, 0), dead = results.filter(([, u]) => u === 'dead').reduce((n, [p]) => n + p, 0);
    assert.ok(Math.abs(hit - (opts.bloodChance || 0.2)) < 1e-12, `the wanted one: ${hit}`);
    assert.ok(Math.abs(dead - (opts.atLeast == null ? 1 - hit : 0)) < 1e-12, `an item that cannot be finished: ${dead}`);
    if (opts.atLeast != null) assert.ok(results.some(([, u]) => u !== 'dead' && !u.t[M.blood.i] && u.jf.suffix === 1 && X.solverDone(M, u)), 'with Life on it and no need of the Bloodforged one, a miss is a finished item');
    // With a Forgemark beside it: the Forgemark first, then the Bloodmark, along every result that leaves the ring with named modifiers only.
    const greater = forge.find(a => a.grade === 'greater' && a.cls.j === 'prefix'), both = rare([X.context.forgeMark(p1, 'greater'), s2, mark]);
    assert.ok(greater); assert.equal(searchAgainstRules(X, C, G, both, again), true); compared++;
    let second = 0; for (const o of X.craftOutcomes(C, both, again)) { const next = X.craftResultState(both, o), pos = X.solverPosition(M, next); if (pos !== 'dead' && pos.jf.prefix + pos.jf.suffix === 0) { assert.equal(searchAgainstRules(X, C, G, next, again), true); second++; } }
    assert.ok(second >= 1, 'the Forgemark can become Life, and the Bloodmark is then compared'); compared += second;
    // On a marked ring nothing else is a step, and it is not finished; the mark holds a suffix's place.
    const s = X.solverPosition(M, rare([life, p1, mark])); assert.equal(X.context.solverCount(M, s, 'suffix'), 1); assert.equal(X.solverDone(M, s), false);
    for (const a of G.menu) if (!['mark', 'reforge', 'restart', 'rebuy'].includes(a.kind)) assert.equal(X.solverOutcomes(M, s, a), null, a.kind);
    // A second vial on it is no step, and none on a ring that has the Bloodforged modifier.
    for (const st of [rare([life, s1, mark]), rare([life, s1, X.sMod(storms, 0, {fractured: true})])]) for (const a of vials) assert.equal(X.solverOutcomes(M, X.solverPosition(M, st), a), null);
  }
  // The amulet: a vial's modifier of the kind of a wanted modifier that is on the item cannot come, nor beside a worse tier of that one.
  const amulet = named(X, 'Amulet'), spells = amulet.mods.find(m => m.name === '+# to Level of all Spell Skills' && !m.des), unleash = blood(amulet, 'Unleash');
  const C = context(X, amulet, 82, {basePrice: 5, leftovers: true}, [X.flatten(unleash, 0), X.flatten(spells, 1)]), G = X.solverGraph(C), M = G.M, again = [...G.menu].find(a => a.kind === 'reforge');
  assert.deepEqual(plain(M.blood.vials.map(v => [v.tool, v.pool.length])), [[RITHVA, 6], [SEVIRA, 5]], 'either vial of amulets brings it');
  for (const vial of [RITHVA, SEVIRA]) for (const on of [[], [X.sMod(spells, 1)], [X.sMod(spells, 0)], [X.sMod(spells, 2)]]) {
    const st = rare([...on, bloodmark(X, vial)]); assert.equal(searchAgainstRules(X, C, G, st, again), true); compared++;
    const n = X.craftOutcomes(C, st, again).length; assert.equal(n, vial === SEVIRA ? 5 : on.length ? 5 : 6, `${vial}: ${n} can come`);
  }
  assert.ok(compared >= 40, `${compared} steps compared`);
});

test('with suffixes on the item that the search only counts, its chance for the Reforge is the average over what they can be', () => {
  // An amulet, Unleash from Bloodvial of Rithva. The vial has six modifiers for amulets; the one for Warcry Skill Gems cannot come
  // beside a "+# to Level of all ... Skills" suffix. The search does not know which suffix the other one on the item is.
  const X = engine(), amulet = named(X, 'Amulet'), unleash = blood(amulet, 'Unleash'), C = context(X, amulet, 82, {basePrice: 5, leftovers: true}, [X.flatten(unleash, 0)]), G = X.solverGraph(C), M = G.M, again = [...G.menu].find(a => a.kind === 'reforge');
  const position = n => { const s = X.context.solverFresh(M); s.r = 'rare'; s.j.suffix = n; s.bm = 1; return s; }, won = s => X.solverOutcomes(M, s, again).filter(([, u]) => u !== 'dead').reduce((n, [p]) => n + p, 0);
  assert.ok(Math.abs(won(position(0)) - 1 / 6) < 1e-12, 'no other suffix: 1 in 6');
  // One other suffix: each suffix that rolls, by its weight, and for each the rule functions' own chance on that item.
  const weight = m => X.context.eligibleTiers(m, 0, 82).reduce((n, x) => n + (x.t.weight > 0 ? x.t.weight : 0), 0), others = M.pool.others.filter(m => m.type === 'suffix'), total = others.reduce((n, m) => n + weight(m), 0);
  let exact = 0, blocking = 0;
  for (const m of others) { const st = rare([X.sMod(m, m.tiers.length - 1), bloodmark(X, RITHVA)]), outs = X.craftOutcomes(C, st, {kind: 'reforge', ledger: {}}); if (outs.length === 5) blocking++;
    exact += weight(m) / total * sum(outs.filter(o => o.added.id === unleash.id)); }
  assert.equal(blocking, 5, 'the five suffixes that add to the level of a kind of skill');
  assert.ok(Math.abs(won(position(1)) - exact) < 1e-12, `${won(position(1))} by the search, ${exact} by the rules`); assert.ok(exact > 1 / 6 && exact < 1 / 5);
  // More of them: more often one of the five is among them, never past 1 in 5.
  assert.ok(won(position(2)) > won(position(1)) && won(position(2)) < 1 / 5);
  // A typed chance is the chance, whatever else is on the item.
  const K = context(X, amulet, 82, {basePrice: 5, leftovers: true, bloodChance: 0.3}, [X.flatten(unleash, 0)]), H = X.solverGraph(K), s = X.context.solverFresh(H.M); s.r = 'rare'; s.j.suffix = 2; s.bm = 1;
  assert.ok(Math.abs(X.solverOutcomes(H.M, s, [...H.menu].find(a => a.kind === 'reforge')).filter(([, u]) => u !== 'dead').reduce((n, [p]) => n + p, 0) - 0.3) < 1e-12);
});

// What a plan gives out about its vial steps: the two steps marked as not confirmed, and the note.
const vialSteps = plan => plan.steps.filter(x => x.kind === 'mark' && (x.tools || []).some(t => /^Bloodvial of /.test(t)));
const noteOf = plan => plan.caveats.find(n => /^Bloodvial: /.test(n)) || '';

test('a ring that wants one Bloodforged modifier: the cost by hand, with 1 in 5 or the typed chance, and for two that would do; the plan says what it rests on', () => {
  const X = engine(), ring = named(X, 'Ring'), storms = blood(ring, 'Storms'), wind = blood(ring, 'Wind Skill Gems');
  // An Orb of Alchemy (1) always leaves a suffix; the vial (50) on it; the Reforge is free. A miss ends the ring: a fresh one costs 5.
  // With chance p for what was asked: 51 / p, and 5 for each ring after the first, (1 / p - 1) of them.
  const byHand = p => 51 / p + 5 * (1 / p - 1);
  for (const [targets, chance, p, said] of [[[storms], null, 0.2, /Nobody has published the real odds\. The planner takes the 5 as equally likely: 1 in 5 that it is the one you asked for\. Type your own chance to change that\./],
    [[storms], 0.25, 0.25, /The plan uses the chance you typed: 25% that it is the one you asked for\./], [[storms, wind], null, 0.4, /The planner takes the 5 as equally likely: 2 in 5 that it is one of the 2 you asked for\./],
    [[storms, wind], 0.5, 0.5, /The plan uses the chance you typed: 50% that it is one of the 2 you asked for\./]]) {
    const C = context(X, ring, 82, {basePrice: 5, leftovers: true, ...(chance ? {bloodChance: chance} : {})}, targets.map(m => X.flatten(m, 0))), plan = X.solvePlan(C, {}), what = `${targets.length} asked for, chance ${chance}`;
    assert.equal(plan.ok, true, what); assert.ok(Math.abs(plan.expected - byHand(p)) < 1e-6, `${what}: ${plan.expected}, by hand ${byHand(p)}`); assert.deepEqual([plan.provenCheapest, plan.cheapestButForMarks, plan.least, [...plan.marksUntried]], [false, true, null, ['Bloodmark']]);      // (the vial could go on a wanted suffix: not tried)
    // One vial per try, so 1 / p of them per finished ring; and as many rings.
    assert.ok(Math.abs(plan.expectedCounts[RITHVA] - 1 / p) < 1e-6 && Math.abs(plan.expectedCounts['Orb of Alchemy'] - 1 / p) < 1e-6 && Math.abs(plan.expectedCounts['a fresh base'] - (1 / p - 1)) < 1e-6, JSON.stringify(plan.expectedCounts));
    assert.ok(plan.tools.includes(RITHVA)); assert.deepEqual(plan.priceSources[RITHVA] || 'manual', 'manual');
    // Played out on full items, with the rule functions drawing every result.
    const sim = X.solverSimulate(C, plan.solution, 4000, SHIFT + 11, GUARD); assert.equal(sim.completed, 4000); assert.equal(agreesWithPlan(X, plan, sim).ok, true, `${what}: ${sim.mean} ± ${sim.standardError} played out, ${plan.expected} expected`);
    // What it says: the note with the odds it used, and both steps marked.
    assert.match(noteOf(plan), /^Bloodvial: Bloodvial of Rithva puts a Bloodmark in place of a suffix, and the Reforge turns it into one of the vial's 5 Bloodforged mods for this item, fractured\. /); assert.match(noteOf(plan), said);
    assert.match(noteOf(plan), /Any other result stays on the item for good\. An item takes one Bloodmark, and no mark at all once it has a fractured mod, so the Bloodmark and any Forgemarks go on first and are reforged together\. The game's glossary allows that, and a real ring with a Bloodforged mod and a second fractured mod fits it\. Not confirmed in game: the order in which one Reforge turns the marks\. The plan takes the Bloodmark last\.$/);
    assert.ok(vialSteps(plan).length >= 1 && vialSteps(plan).every(x => plain(x.unconfirmed).join() === 'bloodmark' && /^Bloodvial of Rithva on another suffix$/.test(x.step)), what);
    const turns = plan.steps.filter(x => x.kind === 'reforge'); assert.ok(turns.length >= 1 && turns.every(x => plain(x.unconfirmed).join() === 'bloodmark'), what);
    const [yes, no] = [turns[0].results.find(r => /^hits /.test(r.what)), turns[0].results.find(r => /not asked for/.test(r.what))];
    assert.ok(Math.abs(yes.chance - p) < 1e-12 && Math.abs(no.chance - (1 - p)) < 1e-12); assert.equal(yes.what, `hits ${targets.map(m => m.tiers[0].val).join(' or ')}, fractured`); assert.equal(no.what, 'a Bloodforged modifier that was not asked for, fractured: the item cannot be finished');
  }
  // Without leftovers the same vial, and what else is on the ring has to go afterwards: dearer, and the played-out plan agrees.
  const bare = context(X, ring, 82, {basePrice: 5}, [X.flatten(storms, 0)]), plan = X.solvePlan(bare, {}); assert.equal(plan.ok, true); assert.ok(plan.expected > byHand(0.2) + 50, `${plan.expected}`);
  const sim = X.solverSimulate(bare, plan.solution, 3000, SHIFT + 12, GUARD); assert.equal(agreesWithPlan(X, plan, sim).ok, true, `${sim.mean} ± ${sim.standardError} played out, ${plan.expected} expected`);
});

test('a goal with a Bloodforged modifier that has no plan says why: no price for the vial, an item below level 65, a fractured item, a second Bloodforged one', () => {
  const ringOf = X => named(X, 'Ring'), craftOf = (X, opts = {}, more = {}) => { const ring = ringOf(X); return context(X, ring, more.level || 82, {basePrice: 5, leftovers: true, ...opts}, [X.flatten(blood(ring, 'Storms'), 0), ...(more.targets || [])], more.keep || [], more.junk || []); };
  // No price list has the vials. Without one the answer names the vial, and the page offers the price boxes.
  const none = engine(Object.fromEntries(Object.entries(PRICES).filter(([name]) => name !== RITHVA))), unpriced = none.solvePlan(craftOf(none), {});
  assert.deepEqual(plain([unpriced.ok, unpriced.reason, unpriced.detail, unpriced.leftOut]), [false, 'impossible-goal', 'needs_a_bloodvial_without_a_price', [RITHVA]]);
  // (An amulet's Unleash comes from either vial: with a price for one the plan uses that one, and names the other as left out.)
  const one = engine({...PRICES, [SEVIRA]: 40}), amulet = named(one, 'Amulet'), either = one.solvePlan(context(one, amulet, 82, {basePrice: 5, leftovers: true}, [one.flatten(blood(amulet, 'Unleash'), 0)]), {});
  assert.equal(either.ok, true); assert.ok(!either.leftOut.includes(RITHVA) && !either.leftOut.includes(SEVIRA), 'both have a price here');
  const only = engine(Object.fromEntries(Object.entries(PRICES).filter(([name]) => name !== RITHVA).concat([[SEVIRA, 40]]))), sevira = only.solvePlan(context(only, named(only, 'Amulet'), 82, {basePrice: 5, leftovers: true}, [only.flatten(blood(named(only, 'Amulet'), 'Unleash'), 0)]), {});
  assert.equal(sevira.ok, true); assert.ok(sevira.tools.includes(SEVIRA) && !sevira.tools.includes(RITHVA)); assert.ok(sevira.leftOut.includes(RITHVA)); assert.ok(Math.abs(sevira.expected - (41 / 0.2 + 5 * 4)) < 1e-6, 'Sevira has five for amulets');
  // With both priced the search takes the cheaper way per finished item: Rithva 50 at 1 in 6 is 331, Sevira 40 at 1 in 5 is 225.
  assert.ok(Math.abs(either.expected - (41 / 0.2 + 5 * 4)) < 1e-6, `${either.expected}`); assert.ok(either.tools.includes(SEVIRA) && !either.tools.includes(RITHVA)); assert.ok(!vialSteps(either).some(x => x.tools.includes(RITHVA)));
  // The other three.
  const X = engine(), ring = ringOf(X), {prefixes: [p1], suffixes: [s1]} = apart(X, ring, 1), F = (m, more) => Object.assign(X.flatten(ring.mods.find(x => x.id === m.id), m.ti), more || {});
  assert.deepEqual(plain([X.solvePlan(craftOf(X, {}, {level: 64}), {}).reason, X.solvePlan(craftOf(X, {}, {level: 64}), {}).detail]), ['impossible-goal', 'bloodvial_needs_item_level']);
  const held = craftOf(X, {basePrice: null}, {keep: [F(p1, {fractured: true})], junk: [F(s1)]}); assert.equal(held.basePrice, null);
  assert.deepEqual(plain([X.solvePlan(held, {}).reason, X.solvePlan(held, {}).detail]), ['impossible-goal', 'bloodvial_not_on_a_fractured_item']);
  // (With a price for a fresh ring there is still no plan: the search never makes a modifier again that has to be fractured, so a ring
  // without the kept one cannot be finished. The answer says that it is the vial that the item cannot take, not that a price is missing.)
  const tried = X.solvePlan(craftOf(X, {}, {keep: [F(p1, {fractured: true})], junk: [F(s1)]}), {});
  assert.deepEqual(plain([tried.ok, tried.reason, tried.detail]), [false, 'no-certain-plan', 'bloodvial_not_on_a_fractured_item']);
  const second = craftOf(X, {}, {keep: [X.flatten(blood(ring, 'Wind Skill Gems'), 0)], junk: [F(s1)]});
  assert.equal(X.craftStart(second).mods.find(m => /^blood_/.test(m.id)).fractured, true, 'a Bloodforged modifier on the item is fractured, whatever was typed');
  assert.deepEqual(plain([X.solvePlan(second, {}).reason, X.solvePlan(second, {}).detail]), ['impossible-goal', 'one_bloodforged_modifier_per_item']);
  // Where the craft can do without the Bloodforged one ("at least 1 of 2"), none of this stops it: the plan is for the other modifier.
  const life = X.flatten(ring.mods.find(m => m.name === LIFE && !m.des), 4), loose = X.solvePlan(craftOf(X, {atLeast: 1}, {level: 64, targets: [life]}), {}); assert.equal(loose.ok, true); assert.equal(vialSteps(loose).length, 0);
  // The page's words for each, with the button that opens the price boxes or the box for a fresh base's price.
  const P = page(), V = P.context.V, box = detail => text(V.planNoneHTML({plan: {ok: false, reason: 'impossible-goal', detail, leftOut: detail === 'needs_a_bloodvial_without_a_price' ? [RITHVA] : []}}, false)), raw = (detail, leftOut = []) => V.planNoneHTML({plan: {ok: false, reason: 'impossible-goal', detail, leftOut}}, false);
  assert.equal(box('needs_a_bloodvial_without_a_price'), 'Your pick needs a Bloodvial Only Bloodvial of Rithva gives that Bloodforged mod, and there\'s no price for it: no price list has the Bloodvials. Type what it costs under My prices and the plan will include it. Type prices');
  assert.match(raw('needs_a_bloodvial_without_a_price', [RITHVA]), /class="btn sm ghost typeprices"/);
  assert.match(text(raw('needs_a_bloodvial_without_a_price', [RITHVA, SEVIRA])), /^Your pick needs a Bloodvial Only Bloodvial of Rithva or Bloodvial of Sevira gives that Bloodforged mod, and there's no price for either: no price list has the Bloodvials\. Type what one of them costs under My prices/);
  assert.equal(box('bloodvial_needs_item_level'), 'A Bloodvial needs item level 65 A Bloodforged mod has modifier level 65, so the planner uses a Bloodvial only on an item of level 65 or higher.');
  assert.match(box('bloodvial_not_on_a_fractured_item'), /^This item can't take a Bloodvial It has a fractured mod, and an item with a fractured mod takes no mark \(the game's glossary says so of Forgemarks, and that Bloodmarks behave the same\)\. Type what a fresh base costs/); assert.match(raw('bloodvial_not_on_a_fractured_item'), /class="btn sm ghost typebase"/);
  const noWay = V.planNoneHTML({plan: {ok: false, reason: 'no-certain-plan', detail: 'bloodvial_not_on_a_fractured_item', leftOut: ['Auric Gold']}}, false);
  assert.match(text(noWay), /A fresh base doesn't help either: the planner can't make the fractured mod you keep a second time\. To plan a new item with both, pick the mods under Custom Craft\. There a mod only has to be fractured if you tick “Must be fractured” on it\.$/); assert.doesNotMatch(noWay, /typebase|typeprices/);
  assert.match(box('one_bloodforged_modifier_per_item'), /^One Bloodforged mod per item Your item has a Bloodforged mod already\./);
});

test('a Bloodforged modifier is no crafted one: beside an essence\'s modifier it is a goal, and the plan gets both', () => {
  const X = engine({...PRICES, 'Perfect Essence of the Mind': 4, 'Omen of Sinistral Crystallisation': 30}), ring = named(X, 'Ring'), percent = ring.mods.find(m => m.name === '#% increased maximum Mana' && m.essOnly);
  const C = context(X, ring, 82, {basePrice: 5, leftovers: true}, [X.flatten(blood(ring, 'Storms'), 0), X.flatten(percent, 0)]);
  assert.equal(X.craftGoalError(C), null); const plan = X.solvePlan(C, {}); assert.equal(plan.ok, true); assert.ok(plan.tools.includes(RITHVA) && plan.tools.includes('Perfect Essence of the Mind'));
  const sim = X.solverSimulate(C, plan.solution, 2000, SHIFT + 13, GUARD); assert.equal(agreesWithPlan(X, plan, sim).ok, true, `${sim.mean} ± ${sim.standardError} played out, ${plan.expected} expected`);
});

test('when the vial is used is the search\'s to decide: on a fresh base before anything else is worked for, on a found item as it is', () => {
  const X = engine({...PRICES, 'Greater Exalted Orb': 5}), ring = named(X, 'Ring'), storms = blood(ring, 'Storms'), rarity = ring.mods.find(m => m.name === RARITY && m.type === 'prefix' && !m.des), life = ring.mods.find(m => m.name === LIFE && !m.des);
  // From a fresh base, with a prefix that takes many Chaos Orbs: the vial goes on the first Rare ring, and a miss costs no more than that
  // ring. Before the Bloodforged modifier is on the ring nothing dearer than the orbs that make a ring Rare is used.
  const C = context(X, ring, 82, {basePrice: 5, leftovers: true}, [X.flatten(storms, 0), X.flatten(rarity, 0)]), plan = X.solvePlan(C, {}); assert.equal(plan.ok, true);
  const name = storms.tiers[0].val, before = plan.steps.filter(x => x.step && !x.position.dead && !x.position.on.includes(name)), kinds = [...new Set(before.map(x => x.kind))].sort();
  assert.ok(vialSteps(plan).length >= 1); assert.ok(kinds.every(k => ['transmute', 'augment', 'regal', 'alch', 'roll', 'mark', 'reforge', 'restart'].includes(k)), `before the Bloodforged modifier: ${kinds}`);
  assert.ok(plan.steps.some(x => x.kind === 'chaos' && x.position.on.includes(name)), 'the Chaos Orbs for the prefix come afterwards');
  assert.ok(Math.abs(plan.expectedCounts[RITHVA] - 5) < 1e-6, 'one vial per ring, five rings on average');
  const sim = X.solverSimulate(C, plan.solution, 3000, SHIFT + 14, GUARD); assert.equal(agreesWithPlan(X, plan, sim).ok, true, `${sim.mean} ± ${sim.standardError} played out, ${plan.expected} expected`);
  // A found ring with the dear prefix and Life on it and a suffix that may go, with a price for another one like it: the vial goes on
  // that ring, as it is. No order is built in.
  const F = (m, ti) => X.flatten(m, ti), {suffixes: [s1]} = apart(X, ring, 1, [...rarity.groups, ...life.groups]);
  const found = context(X, ring, 82, {leftovers: true, startPrice: 400}, [F(storms, 0)], [F(rarity, 0), F(life, 2)], [X.flatten(ring.mods.find(m => m.id === s1.id), s1.ti)]), late = X.solvePlan(found, {});
  assert.equal(late.ok, true); assert.equal(late.steps[0].kind, 'mark'); assert.deepEqual(plain(late.steps[0].tools), [RITHVA]); assert.equal(late.steps[0].position.on.length, 2);
  assert.ok(Math.abs(late.expected - (50 / 0.2 + 400 * 4)) < 1e-6, `a vial per try and another ring after each miss: ${late.expected}`);
});

test('a plan with a Forgemark and the Bloodmark in one Reforge: both marks on, then the bench, and its number agrees with the plan played out', () => {
  // A ring that wants the Bloodforged suffix, Life and a suffix Rarity; the Greater Forgemark's currency is cheap.
  const X = engine({...PRICES, 'Greater Exalted Orb': 5, 'Auric Gold': 0.1}), ring = named(X, 'Ring'), storms = blood(ring, 'Storms'), at = (name, tier, side) => X.flatten(ring.mods.find(m => m.name === name && !m.des && (!side || m.type === side)), tier);
  const C = context(X, ring, 82, {basePrice: 5, leftovers: true}, [X.flatten(storms, 0), at(LIFE, 2), at(RARITY, 1, 'suffix')]), plan = X.solvePlan(C, {}); assert.equal(plan.ok, true);
  const both = plan.steps.filter(x => x.kind === 'reforge' && x.position.marks && x.position.marks.blood === RITHVA && x.position.marks.prefix.greater + x.position.marks.suffix.greater > 0);
  assert.ok(both.length >= 1, 'a Reforge of an item with a Forgemark and the Bloodmark');
  // The Forgemark is turned first: that step's results are the Forgemark's, and it is marked as that. The Bloodmark's turn follows on an item
  // that is never in a player's hand.
  assert.ok(both.every(x => plain(x.unconfirmed).join() === 'forgemark,bloodmark' && x.results.every(r => /fractured/.test(r.what) && !/Bloodforged/.test(r.what))));
  // (No limit of marks: the Bloodmark takes no Forgemark's place, and this plan has items with two Forgemarks and more beside it. With
  // two marks per item, the Bloodmark among them, this craft cost 1,946 ex; it costs 1,305 ex.)
  const forged = x => x.position.marks ? x.position.marks.prefix.greater + x.position.marks.suffix.greater : 0;
  assert.ok(plan.steps.some(x => forged(x) >= 2 && x.position.marks.blood === RITHVA), 'two Forgemarks beside the Bloodmark'); assert.ok(Math.abs(plan.expected - 1305) < 1, `${plan.expected}`);
  assert.ok(plan.caveats.some(n => /The game sets no limit on Forgemarks, and neither does the planner: a plan puts as many on one item as is cheapest\./.test(n)));
  assert.deepEqual([plan.cheapestButForMarks, [...plan.marksUntried], plan.marksLimited, plan.cheapestWithinMarks, plan.marksPerItem], [true, ['Forgemark', 'Bloodmark'], undefined, undefined, 6]);
  // (Fewer on request: the limit counts Forgemarks only. With none allowed the Bloodmark still goes on, alone.)
  { const one = X.solvePlan(C, {maxMarks: 1}); assert.ok(one.ok && one.expected > plan.expected + 1); assert.deepEqual([one.provenCheapest, one.marksLimited, one.marksAsked], [false, 1, true]);
    assert.ok(one.steps.some(x => forged(x) === 1 && x.position.marks.blood === RITHVA) && one.steps.every(x => forged(x) <= 1)); assert.ok(one.caveats.some(n => /This search placed one Forgemark per item at most \(the Bloodmark is not counted\)\./.test(n)));
    const none = X.solvePlan(C, {maxMarks: 0}); assert.ok(none.ok && none.expected >= one.expected - 1e-9 && none.tools.includes(RITHVA) && !none.tools.includes('Auric Gold')); }
  assert.ok(plan.steps.some(x => x.kind === 'reforge' && plain(x.unconfirmed).join() === 'bloodmark' && x.position.marks.prefix.greater + x.position.marks.suffix.greater === 0));
  assert.ok(plan.tools.includes('Auric Gold') && plan.tools.includes(RITHVA)); assert.match(noteOf(plan), /the Bloodmark and any Forgemarks go on first and are reforged together/); assert.ok(plan.caveats.some(n => /^Forgemarks, not confirmed in game/.test(n)));
  const sim = X.solverSimulate(C, plan.solution, 3000, SHIFT + 15, GUARD); assert.equal(sim.completed, 3000); assert.equal(agreesWithPlan(X, plan, sim).ok, true, `${sim.mean} ± ${sim.standardError} played out, ${plan.expected} expected`);
  // Without a price for the Forgemark's currency the plan is the vial alone, and dearer.
  const bare = engine({...PRICES, 'Greater Exalted Orb': 5}), ring2 = named(bare, 'Ring'), at2 = (name, tier, side) => bare.flatten(ring2.mods.find(m => m.name === name && !m.des && (!side || m.type === side)), tier);
  const alone = bare.solvePlan(context(bare, ring2, 82, {basePrice: 5, leftovers: true}, [bare.flatten(blood(ring2, 'Storms'), 0), at2(LIFE, 2), at2(RARITY, 1, 'suffix')]), {});
  assert.equal(alone.ok, true); assert.ok(alone.expected > plan.expected, `${alone.expected} without, ${plan.expected} with`); assert.ok(alone.leftOut.includes('Auric Gold'));
});

test('the owner\'s ring as the goal from a fresh base: the plan puts a Forgemark and the Bloodmark on for one Reforge, says so, and agrees with itself played out', t => {
  // Every tool has a price here (typed in this file, none downloaded): the vial 100, the Greater Forgemark's currency 30.
  const P = page(); setPrices(P, {...MARKETS.LIVE_LIKE, [RITHVA]: 100, 'Auric Gold': 30, 'Eternal Gold': 120}, {orb: 1, omen: 40, ess: 6, bone: 3, rune: 60});
  const V = P.context.V, ring = named(P, 'Ring'), read = V.readItem(REAL.ring), lines = Array.from(read.mods, entry => { const [found] = V.readMatches(ring, entry, read.told); return {m: found.m, ti: found.tiers[0], entry}; });
  const want = lines.map(l => Object.assign(P.flatten(l.m, l.ti), l.entry.crafted ? {crafted: true} : {})), C = Object.assign(P.planContext(ring, [], [], want, read.itemLevel, 'normal', 'custom', {basePrice: 5, desChance: 0.3}), {league: 'challenge'});
  const began = Date.now(), plan = P.solvePlan(C, {maxMs: 240000}); t.diagnostic(`${plan.positions} positions in ${Date.now() - began} ms: ${plan.ok ? plan.expected.toFixed(1) + ' ex' : plan.reason}`);
  assert.equal(plan.ok, true); assert.equal(plan.goal.wanted, 6); assert.equal(plan.goal.atLeast, 6); assert.equal(plan.goal.leftovers, false);
  // The vial is in it, and so is a Reforge of an item that has a Forgemark and the Bloodmark on it: the way the ring's two fractured modifiers came.
  assert.ok(plan.tools.includes(RITHVA) && plan.tools.includes('Auric Gold'), JSON.stringify(plan.tools));
  const both = plan.steps.filter(x => x.kind === 'reforge' && x.position.marks && x.position.marks.blood === RITHVA && x.position.marks.prefix.greater + x.position.marks.prefix.perfect + x.position.marks.suffix.greater + x.position.marks.suffix.perfect > 0);
  assert.ok(both.length >= 1, 'a Forgemark and the Bloodmark in one Reforge');
  assert.match(noteOf(plan), /a real ring with a Bloodforged mod and a second fractured mod fits it/);
  // The finished item of the plan is the ring: all six are on it, the Bloodforged one fractured, the essence's crafted.
  const done = plan.steps.filter(x => x.done); assert.ok(done.length >= 1 && done.every(x => x.position.on.length === 6 && x.position.fractured.includes(want[3].name) && x.position.crafted.includes(want[2].name)), JSON.stringify(done.map(x => x.position)).slice(0, 400));
  // Played out on full items by the rule functions.
  const sim = P.solverSimulate(C, plan.solution, 400, SHIFT + 16, {maxMs: 120000}); t.diagnostic(`${sim.completed} of ${sim.trials} tries finished: ${sim.mean.toFixed(1)} ± ${sim.standardError.toFixed(1)} ex`);
  assert.ok(sim.completed >= 300); assert.equal(agreesWithPlan(P, plan, sim).ok, true, `${sim.mean} ± ${sim.standardError} played out, ${plan.expected} expected`);
});

// ---------- 6. the Node entry point ----------

test('planItem: Bloodforged targets are one target, the chance and the vial\'s price are the caller\'s, and the answer is the order worked out per craft', () => {
  const X = createEngine(), [ringId, ring] = Object.entries(X.BASES).find(([, b]) => b.name === 'Ring'), storms = blood(ring, 'Storms'), wind = blood(ring, 'Wind Skill Gems'), life = ring.mods.find(m => m.name === LIFE && !m.des);
  const ask = (more = {}) => planItem(X, {baseId: ringId, targets: [{id: storms.id}, {id: wind.id}], prices: PRICES, basePrice: 5, leftovers: true, solver: {trials: 2000, simMs: 0, maxMs: 0}, ...more});
  // Two that would do: one target that names both and the vial. The tested strategies know no vial, so there is no staged plan; the
  // solver's stands alone, with the by-hand cost for 2 in 5, and the plan played out agrees.
  const two = ask(); assert.deepEqual([two.ok, two.reason], [false, 'needs-a-bloodvial']); assert.match(two.message, /a Bloodforged modifier comes from the Reforge of a Bloodmark alone, and only the order worked out per craft plans with a Bloodvial: see solver\.$/);
  assert.deepEqual(two.targets, [{id: storms.id, name: `${storms.tiers[0].val} or ${wind.tiers[0].val}`, type: 'suffix', tier: 'T1', anyOf: [storms.id, wind.id], bloodvials: [RITHVA]}]);
  assert.equal(two.solver.ok, true); assert.ok(Math.abs(two.solver.expectedExalted - (51 / 0.4 + 5 * 1.5)) < 1e-6); assert.equal(two.solver.simulated.agrees, true); assert.equal(two.goal.wanted, 1);
  assert.ok(two.solver.caveats.some(n => /2 in 5 that it is one of the 2 you asked for/.test(n)));
  // (No limit of marks per item is in force, with a Forgemark currency priced or without.)
  assert.deepEqual([two.solver.provenCheapest, two.solver.cheapestButForMarks, two.solver.marksLimited, two.solver.marksPerItem], [false, true, undefined, null]);
  const marked = ask({targets: [{id: storms.id}, {id: life.id, tier: 2}], prices: {...PRICES, 'Auric Gold': 0.1, 'Greater Exalted Orb': 5}, solver: {trials: 0, maxMs: 0, simple: false}});
  assert.deepEqual([marked.solver.cheapestButForMarks, marked.solver.marksLimited, marked.solver.cheapestWithinMarks, marked.solver.marksPerItem], [true, undefined, undefined, 6]);
  // The caller's own chance, for the two together.
  const typed = ask({bloodChance: 0.5}); assert.ok(Math.abs(typed.solver.expectedExalted - (51 / 0.5 + 5)) < 1e-6); assert.ok(typed.solver.caveats.some(n => /The plan uses the chance you typed: 50% that it is one of the 2 you asked for/.test(n)));
  for (const bad of [0, 1.2, '0.5', -1]) assert.throws(() => ask({bloodChance: bad}), /bloodChance must be a number above 0 and up to 1/);
  // Without a price for the vial the answer names it; on an item below level 65 it says that.
  const none = ask({prices: Object.fromEntries(Object.entries(PRICES).filter(([name]) => name !== RITHVA))}); assert.deepEqual([none.solver.ok, none.solver.reason, none.solver.detail, none.solver.leftOut], [false, 'impossible-goal', 'needs_a_bloodvial_without_a_price', [RITHVA]]);
  assert.deepEqual([ask({itemLevel: 60}).solver.reason, ask({itemLevel: 60}).solver.detail], ['impossible-goal', 'bloodvial_needs_item_level']);
  // Beside an ordinary target; and a Bloodforged modifier is never asked for through a bone.
  const both = ask({targets: [{id: storms.id}, {id: life.id, tier: 4}]}); assert.equal(both.solver.ok, true); assert.equal(both.goal.wanted, 2); assert.equal(both.solver.simulated.agrees, true);
  assert.throws(() => ask({targets: [{id: storms.id, bone: true}]}), /bone: true is for an ordinary modifier of the base; .* is one that only a Bloodvial gives/);
  // A found item that has one: it is kept as the fractured modifier it is, and the rest is planned around it.
  const found = planItem(X, {baseId: ringId, targets: [{id: life.id, tier: 4}], start: {rarity: 'rare', keep: [{id: storms.id}], remove: []}, prices: PRICES, startPrice: 300, leftovers: true, solver: {trials: 300, simMs: 0, maxMs: 0}});
  assert.equal(found.solver.ok, true); assert.ok(found.solver.steps.every(x => x.position.dead || x.position.fractured.includes(storms.tiers[0].val)));
});
