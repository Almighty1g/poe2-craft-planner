'use strict';
// Forgemarks: "Applies a Forgemark in place of a modifier of your choice"; the Reforge "will transform each Forgemark
// into a new Fractured Modifier from the pool of Modifiers that could normally appear on the item".
//
// 1. The rule functions: which currency for which item, what a mark may replace, what the Reforge gives.
// 2. The independent checker says the same, and names what no source settles.
//
// Not confirmed in game, and taken as the maintainers decided: the new modifier comes on the marked modifier's side,
// with the usual weights.
const test = require('node:test');
const assert = require('node:assert/strict');
const {createEngine} = require('../engine.cjs');
const bridge = require('./checker/bridge.cjs');
const checker = require('./checker/rules.cjs');

const E = createEngine();
const baseNamed = name => Object.values(E.BASES).find(b => b.name === name);
const context = (base, itemLvl = 82, opts = {}) => Object.assign(E.planContext(base, [], [], [], itemLvl, 'normal', 'custom', opts), {league: 'challenge'});
const item = (rarity, mods = [], flags = {}) => ({rarity, mods, corrupted: false, sanctified: false, mirrored: false, ...flags});
// Modifiers of a base that share no group: n prefixes and n suffixes, each at its lowest tier.
function apart(base, n) {
  const taken = new Set(), pick = side => base.mods.filter(m => !m.des && !m.essOnly && m.type === side).filter(m => {
    if (m.groups.some(g => taken.has(g))) return false; m.groups.forEach(g => taken.add(g)); return true; }).slice(0, n).map(m => E.sMod(m, m.tiers.length - 1));
  return {prefixes: pick('prefix'), suffixes: pick('suffix')};
}
const markStep = (C, grade, mod) => Object.assign({}, E.craftMenu(C).find(a => a.kind === 'mark' && a.grade === grade), {modId: mod.id});
const REFORGE = C => E.craftMenu(C).find(a => a.kind === 'reforge');
const afterStep = (C, st, a, pick = 0) => E.craftResultState(st, E.craftOutcomes(C, st, a)[pick]);
const sum = list => list.reduce((n, o) => n + o.p, 0);

// ---------- 1. the rule functions ----------

test('each kind of item has its own Forgemark currency, one per grade; a jewel has one', () => {
  const tools = name => [...E.craftMenu(context(baseNamed(name)))].filter(a => a.kind === 'mark').map(a => `${a.grade}: ${a.tool}`);
  assert.deepEqual(tools('Ring'), ['plain: Vermilion Gold', 'greater: Auric Gold', 'perfect: Eternal Gold']);
  assert.deepEqual(tools('Amulet'), tools('Ring'));
  // "on an Armour or Belt": a belt takes the Hides, like body armour and shields.
  assert.deepEqual(tools('Belt'), ['plain: Scarlet Hide', 'greater: Incurable Hide', 'perfect: Undying Hide']);
  for (const name of ['Body Armour (STR)', 'Gloves (INT)', 'Shield (STR)', 'Focus']) assert.deepEqual(tools(name), tools('Belt'), name);
  // "on a Weapon or Quiver".
  for (const name of ['One Hand Mace', 'Quiver', 'Staff', 'Wand']) assert.deepEqual(tools(name), ['plain: Crimson Iron', 'greater: Sanguine Iron', 'perfect: Sovereign Iron'], name);
  assert.deepEqual(tools('Ruby'), ['plain: Raw Bloodstone']);
  for (const base of Object.values(E.BASES)) {
    const menu = [...E.craftMenu(context(base))], marks = menu.filter(a => a.kind === 'mark');
    assert.ok(marks.length === (base.jewel ? 1 : 3) && menu.filter(a => a.kind === 'reforge').length === 1, base.name);
    for (const a of marks) assert.deepEqual(Object.keys(a.ledger), ['mark:' + a.tool], 'a mark uses up its currency');
    assert.deepEqual(Object.keys(REFORGE(context(base)).ledger), [], 'the Reforge uses up nothing');
  }
});

test('a mark replaces the chosen modifier and holds its slot; what it is refused on', () => {
  const ring = baseNamed('Ring'), C = context(ring), {prefixes: [p1, p2], suffixes: [s1, s2]} = apart(ring, 2);
  const st = item('rare', [p1, p2, s1]);
  const refusal = (state, a, ctx = C) => E.craftRefusal(ctx, state, a);
  // The plain grade stops at item level 64, the others start at 35 and 50.
  assert.equal(refusal(st, markStep(C, 'plain', p1)), 'item_level_above_mark');
  assert.equal(refusal(st, markStep(C, 'plain', p1), context(ring, 64)), null);
  assert.equal(refusal(st, markStep(C, 'greater', p1), context(ring, 34)), 'ineligible_currency');
  assert.equal(refusal(st, markStep(C, 'greater', p1), context(ring, 35)), null);
  assert.equal(refusal(st, markStep(C, 'perfect', p1), context(ring, 49)), 'ineligible_currency');
  assert.equal(refusal(st, markStep(C, 'perfect', p1), context(ring, 50)), null);
  // Raw Bloodstone has no such limit.
  const ruby = baseNamed('Ruby'), R = context(ruby), gem = apart(ruby, 1);
  assert.equal(E.craftRefusal(R, item('rare', [gem.prefixes[0], gem.suffixes[0]]), markStep(R, 'plain', gem.prefixes[0])), null);
  // The step itself: one result, the chosen modifier gone, a mark of that grade on its side.
  for (const [chosen, grade] of [[p1, 'greater'], [s1, 'perfect']]) {
    const out = E.craftOutcomes(C, st, markStep(C, grade, chosen));
    assert.equal(out.length, 1); assert.equal(out[0].p, 1); assert.equal(out[0].removed, chosen);
    assert.deepEqual([out[0].added.mark, out[0].added.type, out[0].added.fractured, out[0].added.crafted, [...out[0].added.groups]], [grade, chosen.type, false, false, []]);
    const next = E.craftResultState(st, out[0]);
    assert.equal(next.mods.length, 3); assert.equal(E.simStateError(next, C.cap), null);
    assert.ok(!next.mods.some(m => m.id === chosen.id));
  }
  // A prefix slot that holds a mark is taken: with three prefixes, one of them marked, no fourth fits.
  const full = afterStep(C, item('rare', [p1, p2, apart(ring, 3).prefixes[2]]), markStep(C, 'greater', p1));
  assert.equal(full.mods.filter(m => m.type === 'prefix').length, 3);
  // Refused: no modifier chosen, or one that is not on the item; a mark; a crafted or desecrated modifier; an item
  // that is not Rare, has a Fractured modifier, or cannot be modified; another kind of item's currency.
  const greater = E.craftMenu(C).find(a => a.kind === 'mark' && a.grade === 'greater');
  assert.equal(refusal(st, greater), 'mark_needs_a_modifier'); assert.equal(refusal(st, markStep(C, 'greater', s2)), 'mark_needs_a_modifier');
  const marked = afterStep(C, st, markStep(C, 'greater', p1)), mark = marked.mods.find(m => m.mark);
  assert.equal(refusal(marked, markStep(C, 'greater', mark)), 'already_marked');
  assert.equal(refusal(marked, markStep(C, 'perfect', p2)), null, 'a second mark, of another grade, on another modifier');
  const crafted = E.sMod(s2, s2.ti, {crafted: true}), des = E.sMod(ring.mods.find(m => m.des && m.type === 'suffix'), 0);
  assert.equal(refusal(item('rare', [p1, crafted]), markStep(C, 'greater', crafted)), 'mark_not_planned_on_this_modifier');
  assert.equal(refusal(item('rare', [p1, des]), markStep(C, 'greater', des)), 'mark_not_planned_on_this_modifier');
  assert.equal(refusal(item('rare', [p1, crafted]), markStep(C, 'greater', p1)), null, 'beside a crafted modifier another one can be marked');
  assert.equal(refusal(item('magic', [p1]), markStep(C, 'greater', p1)), 'mark_needs_rare_item');
  assert.equal(refusal(item('rare', [p1, E.sMod(s1, s1.ti, {fractured: true})]), markStep(C, 'greater', p1)), 'item_has_fractured_modifier');
  assert.equal(refusal(item('rare', [p1], {corrupted: true}), markStep(C, 'greater', p1)), 'item_cannot_be_modified');
  assert.equal(refusal(st, Object.assign({}, markStep(C, 'greater', p1), {tool: 'Sanguine Iron', ledger: {'mark:Sanguine Iron': 1}})), 'wrong_mark_for_item');
  // legalCraftActions lists a mark for every modifier and grade that can be used.
  const legal = [...E.legalCraftActions(C, st)].filter(a => a.kind === 'mark');
  assert.deepEqual(legal.map(a => `${a.grade} ${a.modId}`).sort(), ['greater', 'perfect'].flatMap(g => [p1, p2, s1].map(m => `${g} ${m.id}`)).sort());
});

test('with a mark on the item only marks and the Reforge are steps; the Reforge needs a mark', () => {
  const ring = baseNamed('Ring'), C = context(ring, 82, {basePrice: 5}), {prefixes: [p1], suffixes: [s1]} = apart(ring, 1), st = item('rare', [p1, s1]);
  assert.equal(E.craftRefusal(C, st, REFORGE(C)), 'nothing_to_reforge');
  assert.ok(E.legalCraftActions(C, st).every(a => a.kind !== 'reforge'));
  const marked = afterStep(C, st, markStep(C, 'greater', s1));
  assert.deepEqual([...new Set(E.legalCraftActions(C, marked).map(a => a.kind))].sort(), ['mark', 'reforge', 'restart']);
  for (const a of E.craftMenu(C)) if (!['mark', 'reforge', 'restart', 'rebuy', 'roll'].includes(a.kind)) assert.equal(E.craftRefusal(C, marked, a), 'forgemarks_first', a.kind);
});

test('the Reforge turns a mark into a Fractured modifier on its side, drawn like an Exalted Orb with that side\'s omen would draw it', () => {
  const ring = baseNamed('Ring'), C = context(ring), {prefixes: [p1, p2], suffixes: [s1, s2]} = apart(ring, 2), st = item('rare', [p1, p2, s1]);
  const levelOf = m => ring.mods.find(x => x.id === m.id).tiers[m.ti].ilvl, topOf = m => Math.max(...ring.mods.find(x => x.id === m.id).tiers.map(t => t.ilvl));
  for (const [chosen, grade, orb, floor] of [[p1, 'greater', 'gexalt', 35], [s1, 'perfect', 'pexalt', 50], [p2, 'greater', 'gexalt', 35]]) {
    const marked = afterStep(C, st, markStep(C, grade, chosen)), out = E.craftOutcomes(C, marked, REFORGE(C));
    assert.ok(Math.abs(sum(out) - 1) < 1e-12);
    for (const o of out) {
      assert.ok(o.removed.mark === grade && o.added.fractured === true && !o.added.crafted && o.added.type === chosen.type);
      // At least the grade's minimum modifier level, except for a modifier that has no tier that high.
      assert.ok(levelOf(o.added) >= floor || topOf(o.added) < floor, `${o.added.name} is level ${levelOf(o.added)}`);
      assert.equal(E.simStateError(E.craftResultState(marked, o), C.cap), null);
    }
    // The same modifiers at the same chances as the Exalted Orb of that grade, forced to that side, on the item
    // without the marked modifier. The marked modifier's own kind can come back.
    const without = item('rare', st.mods.filter(m => m !== chosen));
    const exalt = E.craftMenu(C).find(a => a.kind === 'exalt' && a.orb === orb && a.side === chosen.type && !a.two);
    const byKey = list => new Map(list.map(o => [`${o.added.id}|${o.added.ti}`, o.p])), mine = byKey(out), theirs = byKey(E.craftOutcomes(C, without, exalt));
    assert.equal(mine.size, theirs.size);
    for (const [k, p] of theirs) assert.ok(Math.abs(mine.get(k) - p) < 1e-12, k);
    assert.ok(out.some(o => o.added.id === chosen.id), 'the marked modifier can come back');
  }
  // The draw gives one of the listed results.
  const marked = afterStep(C, st, markStep(C, 'greater', s1)), keys = new Set(E.craftOutcomes(C, marked, REFORGE(C)).map(o => `${o.added.id}|${o.added.ti}`)), R = E.mulberry(3);
  for (let i = 0; i < 40; i++) { const r = E.craftDraw(C, marked, REFORGE(C), R); assert.ok(keys.has(`${r.added.id}|${r.added.ti}`) && r.added.fractured && r.removed.mark === 'greater'); }
  void s2;
});

test('two marks: the Reforge takes them one after another, prefixes first; afterwards the item has two Fractured modifiers and takes no further mark', () => {
  const ring = baseNamed('Ring'), C = context(ring), {prefixes: [p1, p2], suffixes: [s1]} = apart(ring, 2), st = item('rare', [p1, p2, s1]);
  let cur = afterStep(C, afterStep(C, st, markStep(C, 'perfect', s1)), markStep(C, 'greater', p1));
  assert.equal(cur.mods.filter(m => m.mark).length, 2);
  const first = E.craftOutcomes(C, cur, REFORGE(C));
  assert.ok(first.every(o => o.removed.mark === 'greater' && o.added.type === 'prefix'), 'the prefix mark first, though it was placed second');
  // On one side: the Greater mark before the Perfect one, whichever was placed first.
  const sameSide = afterStep(C, afterStep(C, st, markStep(C, 'perfect', p1)), markStep(C, 'greater', p2));
  assert.ok(E.craftOutcomes(C, sameSide, REFORGE(C)).every(o => o.removed.mark === 'greater'));
  cur = E.craftResultState(cur, first[0]);
  // In between: one Fractured modifier, one mark. No further mark; the Reforge goes on.
  assert.equal(E.craftRefusal(C, cur, markStep(C, 'greater', p2)), 'item_has_fractured_modifier');
  assert.deepEqual([...new Set(E.legalCraftActions(C, cur).map(a => a.kind))], ['reforge']);
  const second = E.craftOutcomes(C, cur, REFORGE(C));
  assert.ok(second.every(o => o.removed.mark === 'perfect' && o.added.type === 'suffix'));
  // The first new modifier's group is out of the pool for the second.
  const firstGroups = cur.mods.find(m => m.fractured).groups;
  assert.ok(second.every(o => !o.added.groups.some(g => firstGroups.includes(g))));
  cur = E.craftResultState(cur, second[0]);
  assert.equal(cur.mods.filter(m => m.fractured).length, 2); assert.equal(cur.mods.filter(m => m.mark).length, 0); assert.equal(E.simStateError(cur, C.cap), null);
  // Afterwards: no mark, no Fracturing Orb; a removal never takes a Fractured modifier; adding still works.
  const kinds = [...new Set(E.legalCraftActions(C, cur).map(a => a.kind))];
  assert.ok(!kinds.includes('mark') && !kinds.includes('fracture') && !kinds.includes('reforge') && kinds.includes('exalt') && kinds.includes('annul'), kinds.join(', '));
  for (const a of E.legalCraftActions(C, cur).filter(x => x.kind === 'annul' || x.kind === 'chaos')) for (const o of E.craftOutcomes(C, cur, a)) assert.ok(!o.removed.fractured);
});

// ---------- 2. the independent checker ----------

test('the checker says the same about every mark and every Reforge on a set of items, and names what no source settles', () => {
  let agreed = 0;
  for (const [name, level] of [['Ring', 82], ['Ring', 60], ['Belt', 82], ['One Hand Mace', 45], ['Body Armour (STR)', 82], ['Quiver', 30], ['Ruby', 82]]) {
    const base = baseNamed(name), C = context(base, level, {basePrice: 5}), {prefixes, suffixes} = apart(base, 2);
    const items = [item('rare', [prefixes[0], suffixes[0]]), item('rare', [...prefixes, ...suffixes]), item('magic', [prefixes[0]]), item('rare', [prefixes[0], E.sMod(suffixes[0], suffixes[0].ti, {fractured: true})]),
      item('rare', [prefixes[0], E.sMod(suffixes[0], suffixes[0].ti, {crafted: true})]), item('rare', [prefixes[0]], {corrupted: true})];
    for (const st of items) {
      let cur = st;
      for (let round = 0; round < 4; round++) {
        // Every mark and the Reforge; and, on an item with a mark, every other step too (both refuse them all).
        const all = [...E.craftMenu(C)].filter(a => a.kind === 'mark' || a.kind === 'reforge' || cur.mods.some(m => m.mark)).concat([...E.craftMarkActions(C, cur)]);
        for (const a of all) { const r = bridge.compareAction(E, C, cur, a); assert.equal(r.agree, true, `${name} ${level}, ${cur.rarity} [${cur.mods.map(m => m.name).join('; ')}], ${a.kind} ${a.grade || ''} ${a.modId || ''}: ${r.kind} ${r.engineReason || ''} ${r.rule || ''}`); agreed++; }
        const next = E.legalCraftActions(C, cur).filter(a => a.kind === 'mark' || a.kind === 'reforge'); if (!next.length) break;
        // Mark twice, then reforge to the end.
        const a = (round < 2 && next.find(x => x.kind === 'mark')) || next.find(x => x.kind === 'reforge') || next[0];
        cur = E.craftResultState(cur, E.craftOutcomes(C, cur, a)[0]);
      }
    }
  }
  assert.ok(agreed > 1000, `${agreed} comparisons`);
  // What the checker will not settle, said by rule: the planner holds back from each of them.
  const ring = baseNamed('Ring'), belt = baseNamed('Belt'), {prefixes: [p1], suffixes: [s1]} = apart(ring, 1), b = apart(belt, 1);
  const asked = (base, rarity, mods, tool, chosen, level = 82) => {
    const it = {base, itemLevel: level, rarity, mods: mods.map(m => ({id: m.id, tier: m.ti, crafted: !!m.crafted, fractured: !!m.fractured})), corrupted: false, sanctified: false, mirrored: false, plusSuffix: 0, plusCrafted: 0, pending: 0, owed: null};
    return checker.use(it, [tool], {chosen: chosen == null ? null : it.mods[chosen]});
  };
  assert.equal(asked(ring, 'magic', [p1], 'Auric Gold', 0).rule, 'mark-on-other-rarity');
  assert.equal(asked(belt, 'rare', [b.prefixes[0]], 'Auric Gold', 0).rule, 'gold-on-belt');
  assert.equal(asked(belt, 'rare', [b.prefixes[0]], 'Incurable Hide', 0).results.length, 1);
  assert.equal(asked(ring, 'rare', [p1, E.sMod(s1, s1.ti, {crafted: true})], 'Auric Gold', 1).rule, 'mark-on-crafted');
  assert.equal(asked(ring, 'rare', [p1, E.sMod(ring.mods.find(m => m.des && m.type === 'suffix'), 0)], 'Auric Gold', 1).rule, 'mark-on-desecrated');
  // What it refuses outright, from the game's own texts.
  assert.equal(asked(ring, 'rare', [p1, E.sMod(s1, s1.ti, {fractured: true})], 'Auric Gold', 0).rule, 'fractured-item');
  assert.equal(asked(ring, 'rare', [p1], 'Sanguine Iron', 0).rule, 'wrong-mark');
  assert.equal(asked(ring, 'rare', [p1], 'Vermilion Gold', 0).rule, 'item-level-above-maximum');
  assert.equal(asked(ring, 'rare', [p1], 'Eternal Gold', 0, 49).rule, 'item-level-below-minimum');
  assert.equal(asked(ring, 'rare', [p1], 'Auric Gold', null).rule, 'no-modifier-chosen');
  assert.equal(asked(ring, 'rare', [p1], checker.REFORGE, null).rule, 'nothing-to-reforge');
  // A prefix can be marked: the checker says on whose word.
  assert.deepEqual(asked(ring, 'rare', [p1, s1], 'Auric Gold', 0).assumed, ['a Forgemark can replace a prefix']);
  assert.deepEqual(asked(ring, 'rare', [p1, s1], 'Auric Gold', 1).assumed, []);
});
