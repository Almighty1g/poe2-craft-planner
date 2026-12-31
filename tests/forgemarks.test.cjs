'use strict';
// Forgemarks: "Applies a Forgemark in place of a modifier of your choice"; the Reforge "will transform each Forgemark
// into a new Fractured Modifier from the pool of Modifiers that could normally appear on the item".
//
// 1. The rule functions: which currency for which item, what a mark may replace, what the Reforge gives.
// 2. The independent checker says the same, and names what no source settles.
// 3. The search: its summary of both steps against the rule functions; a plan that uses a mark; random crafts.
//
// Not confirmed in game, and taken as the maintainers decided: the new modifier comes on the marked modifier's side,
// with the usual weights.
const test = require('node:test');
const assert = require('node:assert/strict');
const {createEngine} = require('../engine.cjs');
const bridge = require('./checker/bridge.cjs');
const checker = require('./checker/rules.cjs');
const {prng, pick, randomStart} = require('./support/random-crafts.cjs');
const {MARKETS} = require('./support/markets.cjs');
const {setPrices} = require('./support/fixed-prices.cjs');
const {checkListedSteps, stepAgainstRules, agreesWithPlan} = require('./support/solver-kit.cjs');
const searchAgainstRules = (...given) => stepAgainstRules(assert, ...given);

// POE2_CHECK_SEED=n runs the random parts on other crafts (used for the verification rounds).
const SHIFT = Number(process.env.POE2_CHECK_SEED || 0) * 1000003;
const GUARD = {maxMs: 60000};
const agrees = (expected, sim) => Math.abs(sim.mean - expected) <= 4 * sim.standardError + 0.02 * expected;

const E = createEngine();
const baseNamed = name => Object.values(E.BASES).find(b => b.name === name);
const context = (base, itemLvl = 82, opts = {}) => Object.assign(E.planContext(base, [], [], [], itemLvl, 'normal', 'custom', opts), {league: 'challenge'});
const item = (rarity, mods = [], flags = {}) => ({rarity, mods, corrupted: false, sanctified: false, mirrored: false, ...flags});
// Modifiers of a base that share no group: n prefixes and n suffixes, each at its lowest tier.
function apart(base, n) {
  const taken = new Set(), pick = side => base.mods.filter(m => !m.des && !m.essOnly && !m.blood && !m.tree && m.type === side).filter(m => {
    if (m.groups.some(g => taken.has(g))) return false; m.groups.forEach(g => taken.add(g)); return true; }).slice(0, n).map(m => E.sMod(m, m.tiers.length - 1));
  return {prefixes: pick('prefix'), suffixes: pick('suffix')};
}
const markStep = (C, grade, mod) => Object.assign({}, E.craftMenu(C).find(a => a.kind === 'mark' && a.grade === grade), {modId: mod.id});
const REFORGE = C => E.craftMenu(C).find(a => a.kind === 'reforge');
const afterStep = (C, st, a, pick = 0) => E.craftResultState(st, E.craftOutcomes(C, st, a)[pick]);
const sum = list => list.reduce((n, o) => n + o.p, 0);

// ---------- 1. the rule functions ----------

test('each kind of item has its own Forgemark currency, one per grade; a jewel has one', () => {
  // (The Bloodvials are marks of a grade of their own, "blood": tests/bloodvials.test.cjs.)
  const tools = name => [...E.craftMenu(context(baseNamed(name)))].filter(a => a.kind === 'mark' && a.grade !== 'blood').map(a => `${a.grade}: ${a.tool}`);
  assert.deepEqual(tools('Ring'), ['plain: Vermilion Gold', 'greater: Auric Gold', 'perfect: Eternal Gold', 'upgrading: Sanguar Oil']);
  assert.deepEqual(tools('Amulet'), tools('Ring'));
  // "on an Armour or Belt": a belt takes the Hides, like body armour and shields.
  assert.deepEqual(tools('Belt'), ['plain: Scarlet Hide', 'greater: Incurable Hide', 'perfect: Undying Hide', 'upgrading: Sanguar Thread']);
  for (const name of ['Body Armour (STR)', 'Gloves (INT)', 'Shield (STR)', 'Focus']) assert.deepEqual(tools(name), tools('Belt'), name);
  // "on a Weapon or Quiver".
  for (const name of ['One Hand Mace', 'Quiver', 'Staff', 'Wand']) assert.deepEqual(tools(name), ['plain: Crimson Iron', 'greater: Sanguine Iron', 'perfect: Sovereign Iron', 'upgrading: Sanguar Resin'], name);
  assert.deepEqual(tools('Ruby'), ['plain: Raw Bloodstone']);
  for (const base of Object.values(E.BASES)) {
    const menu = [...E.craftMenu(context(base))], marks = menu.filter(a => a.kind === 'mark' && a.grade !== 'blood');
    assert.ok(marks.length === (base.jewel ? 1 : 4) && menu.filter(a => a.kind === 'reforge').length === 1, base.name);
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
  // The step itself: one result, the chosen modifier gone, a mark of that grade on its side. The mark is a Fractured modifier, as a real item shows.
  for (const [chosen, grade] of [[p1, 'greater'], [s1, 'perfect']]) {
    const out = E.craftOutcomes(C, st, markStep(C, grade, chosen));
    assert.equal(out.length, 1); assert.equal(out[0].p, 1); assert.equal(out[0].removed, chosen);
    assert.deepEqual([out[0].added.mark, out[0].added.type, out[0].added.fractured, out[0].added.crafted, [...out[0].added.groups]], [grade, chosen.type, true, false, []]);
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
  // legalCraftActions lists a mark for every modifier and grade that can be used; and the ring's vial on its suffix.
  const legal = [...E.legalCraftActions(C, st)].filter(a => a.kind === 'mark');
  assert.deepEqual(legal.map(a => `${a.grade} ${a.modId}`).sort(), ['greater', 'perfect'].flatMap(g => [p1, p2, s1].map(m => `${g} ${m.id}`)).concat([`blood ${s1.id}`]).sort());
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
  // A prefix can be marked like a suffix: the client's table has marks of both kinds (tests/client-facts.test.cjs).
  assert.deepEqual(asked(ring, 'rare', [p1, s1], 'Auric Gold', 0).assumed, []);
  assert.deepEqual(asked(ring, 'rare', [p1, s1], 'Auric Gold', 1).assumed, []);
});

test('a real item of patch 1.0 with a Greater Forgemark is one of the engine\'s: the mark has a suffix slot of its own, is fractured, and sits next to a crafted and a desecrated modifier', () => {
  const P = require('./support/page-kit.cjs').page(), {REAL} = require('./support/item-text.cjs'), V = P.context.V, read = V.readItem(REAL.maul), base = Object.values(P.BASES).find(b => b.name === 'Two Hand Mace');
  const mods = read.mods.map((m, k) => { if (m.mark) return P.context.forgeMark({id: `was:${k}`, type: m.side, ti: 0, groups: []}, m.mark); const [{m: raw, tiers}] = V.readMatches(base, m, read.told); return P.sMod(raw, tiers[0], {crafted: m.crafted, fractured: m.fractured}); }), mark = mods.find(m => m.mark), st = {rarity: 'rare', mods, corrupted: false, sanctified: false, mirrored: false};
  assert.deepEqual(read.mods.map(m => [m.side, m.fractured, m.crafted, m.desecrated]), mods.map(m => [m.type, m.fractured, m.crafted, m.des]), 'the engine\'s item has the flags that the game shows'); assert.deepEqual([mark.mark, mark.type, mark.fractured], ['greater', 'suffix', true]);
  const C = Object.assign(P.planContext(base, [], [], [], read.itemLevel, 'normal', 'custom', {}), {league: 'challenge'}), item = bridge.itemOf(P, C, st); assert.equal(P.simStateError(st, C.cap), null); assert.deepEqual([...checker.problems(item)], []); assert.deepEqual(['prefix', 'suffix'].map(x => mods.filter(m => m.type === x).length), [3, 3]);
  // The three suffixes fill their side: without the mark there would be room for one more.
  assert.notEqual(P.simStateError({...st, mods: [...mods, P.sMod(base.mods.find(m => m.type === 'suffix' && !m.des && !m.essOnly && !mods.some(x => x.groups.some(g => m.groups.includes(g)))), 0)]}, C.cap), null);
  // While it is on the item the planner only marks and reforges, by its own choice. What orbs and essences do to such an item nobody has shown; a second mark is the game's
  // own words ("There is no limit"), so that the mark is itself fractured does not stand in its way.
  setPrices(P, {...MARKETS.LIVE_LIKE, 'Sanguine Iron': 5}); const says = a => P.craftRefusal(C, st, a), menu = P.craftMenu(C); for (const kind of ['chaos', 'annul', 'exalt', 'fracture']) assert.ok(menu.filter(a => a.kind === kind).length > 0 && menu.filter(a => a.kind === kind).every(a => says(a) === 'forgemarks_first'), kind);
  const more = P.craftMarkActions(C, st).filter(a => a.grade === 'greater'); assert.deepEqual([...more].map(a => String(says(a))).sort(), ['already_marked', 'mark_not_planned_on_this_modifier', 'mark_not_planned_on_this_modifier', 'null', 'null', 'null']); for (const a of more.filter(x => says(x) === null)) assert.equal(bridge.compareAction(P, C, st, a).agree, true);
  assert.equal(says({...menu.find(a => a.kind === 'reforge')}), null); assert.equal(P.craftRefusal(C, {...st, corrupted: true}, menu.find(a => a.kind === 'reforge')), 'item_cannot_be_modified');
});

// ---------- 3. the search ----------

const LIFE = '+# to maximum Life', FIRE = '+#% to Fire Resistance', COLD = '+#% to Cold Resistance';
// A ring with Life and Fire Resistance to keep and a Cold Resistance to remove; other modifiers may stay.
function markedRing(prices = {}, opts = {}, more = {}) {
  const P = createEngine(); setPrices(P, {...MARKETS.LIVE_LIKE, 'Auric Gold': 30, 'Eternal Gold': 120, ...prices});
  const ring = Object.values(P.BASES).find(b => b.name === 'Ring'), flat = (name, tier) => P.flatten(ring.mods.find(m => m.name === name && !m.des), tier);
  const keep = more.keep || [flat(LIFE, 2), flat(FIRE, 2)], junk = more.junk || [flat(COLD, 6)];
  const C = Object.assign(P.planContext(ring, keep, junk, more.targets || [], 82, 'rare', 'finish', {leftovers: true, basePrice: 5, ...opts}), {league: 'challenge'});
  return {P, C, ring, flat};
}
test('the search\'s summary of a mark and of the Reforge agrees with the rule functions, step by step, on hand-made rings', () => {
  const {P, C, ring, flat} = markedRing(), G = P.solverGraph(C), M = G.M;
  const marks = [...G.menu].filter(a => a.kind === 'mark'), reforge = [...G.menu].find(a => a.kind === 'reforge');
  // The plain grade is no step on an item of level 82; the other two come once per class of modifier.
  assert.deepEqual([...new Set(marks.map(a => a.tool))].sort(), ['Auric Gold', 'Eternal Gold']);
  assert.ok(marks.every(a => a.cls && a.what) && reforge);
  const sm = (name, tier, extra) => P.sMod(ring.mods.find(m => m.name === name && !m.des), tier, extra);
  const other = side => ring.mods.filter(m => !m.des && !m.essOnly && !m.blood && !m.tree && m.type === side && ![LIFE, FIRE, COLD].includes(m.name)).filter((m, i, list) => list.findIndex(x => x.groups.some(g => m.groups.includes(g))) === i).slice(0, 2).map(m => P.sMod(m, m.tiers.length - 1));
  const [op1] = other('prefix'), [os1] = other('suffix'), life = sm(LIFE, 2), fire = sm(FIRE, 2), cold = sm(COLD, 6), lowFire = sm(FIRE, 7);
  const rare = mods => ({rarity: 'rare', mods});
  // Every mark step on rings with and without modifiers of each class.
  let compared = 0;
  // (The last three take no mark: a wanted modifier that is fractured, an item that cannot be finished, a Magic ring.)
  let refusedAll = 0;
  for (const st of [rare([life, fire, cold]), rare([life, fire, cold, op1, os1]), rare([life, lowFire, op1]), rare([life, fire]),
    rare([sm(LIFE, 2, {fractured: true}), fire, cold, op1]), rare([life, fire, sm(COLD, 6, {fractured: true})]), {rarity: 'magic', mods: [life]}]) {
    let allowed = 0;
    for (const a of marks) if (searchAgainstRules(P, C, G, st, a)) allowed++;
    compared += allowed; if (!allowed) refusedAll++;
  }
  assert.ok(compared >= 10, `${compared} mark steps compared`); assert.equal(refusedAll, 4, 'the ring without a modifier to mark, and the three that take no mark');
  // The Reforge on rings whose modifiers are all named (so the search's chances are exact): one mark, and two.
  const place = (st, grade, mod) => P.craftResultState(st, P.craftOutcomes(C, st, Object.assign({}, marks.find(a => a.grade === grade), {modId: mod.id}))[0]);
  const one = place(rare([life, fire, cold]), 'greater', cold), low = place(rare([life, lowFire]), 'perfect', lowFire), two = place(place(rare([life, lowFire, cold]), 'greater', cold), 'perfect', lowFire);
  for (const st of [one, low, two]) assert.equal(searchAgainstRules(P, C, G, st, reforge), true);
  // ... and on to the second mark, along every result of the first that left the ring with named modifiers only
  // (after "another suffix, fractured" the search knows the new modifier by count alone, and its chances for the
  // next draw are then an average, not exact).
  let second = 0;
  for (const o of P.craftOutcomes(C, two, reforge)) {
    const next = P.craftResultState(two, o), pos = P.solverPosition(M, next);
    if (pos !== 'dead' && pos.jf.prefix + pos.jf.suffix === 0) { assert.equal(searchAgainstRules(P, C, G, next, reforge), true); second++; }
  }
  assert.ok(second >= 1, 'the first Reforge can give Fire Resistance, and the second is then compared');
  // A prefix mark and a suffix mark: the prefix one is turned first, in the search as in the rule functions.
  {
    const probe = createEngine(), ringOf = Q => Object.values(Q.BASES).find(x => x.name === 'Ring'), f = (Q, name, tier) => Q.flatten(ringOf(Q).mods.find(m => m.name === name && !m.des), tier);
    const both = markedRing({}, {}, {keep: [f(probe, LIFE, 2)], junk: [f(probe, COLD, 6), f(probe, '+# to maximum Mana', 6)], targets: [f(probe, FIRE, 2)]});
    const G2 = both.P.solverGraph(both.C), marks2 = [...G2.menu].filter(a => a.kind === 'mark'), reforge2 = [...G2.menu].find(a => a.kind === 'reforge');
    const mod = (name, tier) => both.P.sMod(ringOf(both.P).mods.find(m => m.name === name && !m.des), tier), cold2 = mod(COLD, 6), mana = mod('+# to maximum Mana', 6);
    const put = (st, grade, m) => both.P.craftResultState(st, both.P.craftOutcomes(both.C, st, Object.assign({}, marks2.find(a => a.grade === grade), {modId: m.id}))[0]);
    const mixed = put(put({rarity: 'rare', mods: [mod(LIFE, 2), cold2, mana]}, 'greater', cold2), 'perfect', mana);
    assert.deepEqual(mixed.mods.filter(m => m.mark).map(m => `${m.type} ${m.mark}`), ['suffix greater', 'prefix perfect']);
    assert.ok(both.P.craftOutcomes(both.C, mixed, reforge2).every(o => o.removed.type === 'prefix'));
    assert.equal(searchAgainstRules(both.P, both.C, G2, mixed, reforge2), true);
  }
  // On a marked ring nothing else is a step of the search, as in the rule functions. The mark holds a suffix slot.
  assert.deepEqual([P.context.solverCount(M, P.solverPosition(M, one), 'prefix'), P.context.solverCount(M, P.solverPosition(M, one), 'suffix')], [1, 2]);
  const s = P.solverPosition(M, one);
  for (const a of G.menu) if (!['mark', 'reforge', 'restart', 'rebuy'].includes(a.kind)) assert.equal(P.solverOutcomes(M, s, a), null, a.kind);
  assert.equal(P.solverDone(M, s), false, 'an item with a mark is not finished');
  // What the Reforge of the Cold Resistance mark leads to: another suffix that stays for good, or the end of this
  // item (Cold Resistance again, now for good).
  const results = P.solverOutcomes(M, s, reforge), dead = results.filter(([p, u]) => u === 'dead').reduce((n, [p]) => n + p, 0);
  assert.ok(dead > 0 && dead < 0.2, `Cold Resistance comes back with chance ${dead}`);
  assert.ok(results.filter(([p, u]) => u !== 'dead').every(([p, u]) => u.jf.suffix === 1 && P.solverDone(M, u)));
});

test('a plan that uses a Forgemark: the unwanted modifier is marked and reforged, the plan says what is not confirmed, and its number agrees with the plan played out', () => {
  const {P, C, ring} = markedRing(), plan = P.solvePlan(C);
  assert.equal(plan.ok, true, plan.reason);
  assert.ok(plan.tools.includes('Auric Gold'), plan.tools.join(', '));
  const S = plan.solution, first = S.menu[S.choice[S.start].m];
  assert.deepEqual([first.kind, first.grade, first.tool], ['mark', 'greater', 'Auric Gold']);
  assert.equal(P.solverStepText(first), 'Auric Gold on +#% to Cold Resistance');
  const afterMark = S.states[S.choice[S.start].to[0]];
  assert.equal(S.menu[S.choice[S.index.get(P.solverKey(afterMark))].m].kind, 'reforge', 'then the Reforge');
  assert.ok(plan.caveats.some(c => /Forgemarks, not confirmed in game/.test(c)), 'every plan that uses a mark says what is not confirmed');
  const html = P.solverPlanHTML(plan);
  assert.match(html, /use <b>Auric Gold on \+#% to Cold Resistance/); assert.match(html, /<br><b>reforge at the Reforging Bench/); assert.doesNotMatch(html, /use <b>reforge/);
  // The steps as data, for a page: the mark, then the Reforge on an item whose position says where the mark is.
  // The list tells how to finish, as for every plan: the currency of the mark is in a listed step, and a listed way
  // leads from every listed item to a finished one.
  assert.ok(checkListedSteps(assert, plan, 'the ring with a mark').has('Auric Gold'));
  assert.ok(Math.abs(plan.expectedCounts['Auric Gold'] - 1) < 0.2, `${plan.expectedCounts['Auric Gold'].toFixed(2)} Auric Gold per finished ring`);
  const kinds = plan.steps.map(x => x.kind);
  assert.ok(kinds.includes('mark') && kinds.includes('reforge'), kinds.join(', '));
  const reforging = plan.steps.find(x => x.kind === 'reforge');
  assert.deepEqual({...reforging.position.marks.suffix}, {plain: 0, greater: 1, perfect: 0}); assert.deepEqual({...reforging.position.marks.prefix}, {plain: 0, greater: 0, perfect: 0});
  assert.equal(plan.steps.find(x => x.kind === 'mark').position.marks, undefined);
  assert.match(reforging.item, /1 Forgemark in place of suffixes/);
  // Played out: the number holds; every finished ring has Life and Fire Resistance, no Cold Resistance, and nearly
  // all of them the Fractured modifier of the Reforge.
  const sim = P.solverSimulate(C, S, 3000, 17, GUARD);
  assert.equal(sim.completed, sim.trials, JSON.stringify(sim.reasons));
  assert.ok(agrees(plan.expected, sim), `solver ${plan.expected.toFixed(1)}, played out ${sim.mean.toFixed(1)} ± ${sim.standardError.toFixed(1)}`);
  const policy = P.solverPolicy(C, S), rng = P.mulberry(8); let locked = 0;
  const idOf = name => ring.mods.find(m => m.name === name && !m.des).id;
  for (let i = 0; i < 200; i++) {
    const done = P.simTrial(C, policy, rng, {maxActions: 20000}); assert.equal(done.status, 'completed', done.reason);
    const ids = [...done.terminalState.mods].map(m => m.id);
    assert.ok(ids.includes(idOf(LIFE)) && ids.includes(idOf(FIRE)) && !ids.includes(idOf(COLD)), 'Life and Fire Resistance, no Cold Resistance');
    assert.ok(!done.terminalState.mods.some(m => m.mark), 'no mark left');
    if (done.terminalState.mods.some(m => m.fractured)) locked++;
  }
  assert.ok(locked > 150, `${locked} of 200 finished rings carry the reforged modifier`);
  // Without a price the marks are left out and named; the plan is then dearer.
  const bare = markedRing({'Auric Gold': undefined, 'Eternal Gold': undefined}), without = bare.P.solvePlan(bare.C);
  assert.equal(without.ok, true); assert.ok(without.leftOut.includes('Auric Gold') && without.leftOut.includes('Eternal Gold') && !without.leftOut.includes('Vermilion Gold'), without.leftOut.join(', '));
  assert.ok(without.expected > plan.expected + 10, `${without.expected.toFixed(1)} ex without marks, ${plan.expected.toFixed(1)} ex with`);
  assert.ok(!without.caveats.some(c => /Forgemarks/.test(c)));
  // Where nothing else may stay, a mark only helps when the new modifier is a wanted one: this ring has none to add, so no plan with a mark.
  const strict = markedRing({}, {leftovers: false}), tight = strict.P.solvePlan(strict.C);
  assert.equal(tight.ok, true); assert.ok(!tight.tools.some(n => / Gold$/.test(n)), tight.tools.join(', '));
});

test('no limit of marks per item: the rules take any number and so does the search; a plan made with fewer costs more, says so, and is not called the cheapest', () => {
  // The game: "There is no limit to the number of Forgemarks an item can have" (glossary). The rule functions and the checker take
  // four on one ring, in one Reforge after another, and the ring then has four fractured modifiers.
  const ring = baseNamed('Ring'), C = context(ring, 82, {basePrice: 5}), {prefixes: [p1, p2], suffixes: [s1, s2]} = apart(ring, 2);
  let cur = item('rare', [p1, p2, s1, s2]);
  for (const [grade, m] of [['greater', p1], ['perfect', p2], ['greater', s1], ['perfect', s2]]) { const a = markStep(C, grade, m); assert.equal(bridge.compareAction(E, C, cur, a).agree, true); cur = afterStep(C, cur, a); }
  assert.equal(cur.mods.filter(m => m.mark).length, 4);
  for (let turn = 0; turn < 4; turn++) { assert.equal(bridge.compareAction(E, C, cur, REFORGE(C)).agree, true); cur = afterStep(C, cur, REFORGE(C)); }
  assert.equal(cur.mods.filter(m => m.fractured).length, 4); assert.equal(cur.mods.some(m => m.mark), false); assert.equal(E.simStateError(cur, C.cap), null); assert.deepEqual(checker.problems(bridge.itemOf(E, C, cur)), []);
  // The search: a ring that wants Life, Fire and Cold Resistance at their third tiers, other modifiers may stay, the Greater and the
  // Perfect Forgemark's currencies at 3 and 4 ex. As the search is, with as many marks as a ring holds modifiers (six), and with two
  // per item on request, which is what a search does that has no room for more.
  const P = createEngine(); setPrices(P, {'Orb of Transmutation': 0.3, 'Orb of Augmentation': 0.3, 'Regal Orb': 1, 'Exalted Orb': 1, 'Chaos Orb': 5, 'Orb of Annulment': 100, 'Orb of Alchemy': 1, 'Greater Exalted Orb': 5, 'Auric Gold': 3, 'Eternal Gold': 4}, {});
  const band = Object.values(P.BASES).find(b => b.name === 'Ring'), at = name => P.flatten(band.mods.find(m => m.name === name && !m.des), 2);
  const K = Object.assign(P.planContext(band, [], [], [at(LIFE), at(FIRE), at(COLD)], 82, 'normal', 'custom', {basePrice: 5, leftovers: true}), {league: 'challenge'});
  const two = P.solvePlan(K, {maxMarks: 2, simple: false}), all = P.solvePlan(K, {simple: false});
  assert.equal(two.ok && all.ok, true); assert.deepEqual([all.marksPerItem, two.marksPerItem], [6, 2]); assert.ok(all.expected < 0.8 * two.expected, `${all.expected} ex with every mark allowed, ${two.expected} ex with two`);
  // (Measured: 364 ex, and 512 ex with two. Asking for more marks than the item holds modifiers changes nothing.)
  assert.ok(Math.abs(all.expected - 364) < 1 && Math.abs(two.expected - 512) < 1, `${all.expected}, ${two.expected}`); assert.ok(Math.abs(P.solvePlan(K, {maxMarks: 9, simple: false}).expected - all.expected) < 1e-9);
  // The plan under a limit says how many marks it allowed, and is not called the cheapest: not even among such plans, which nobody worked out.
  assert.deepEqual([two.converged, two.provenCheapest, two.marksLimited, two.cheapestWithinMarks, two.marksAsked, two.least], [true, false, 2, false, true, null]);
  assert.ok(two.caveats.some(c => /The game sets no limit on Forgemarks\. This search placed two Forgemarks per item at most\. A plan with more of them on one item can be cheaper, so this one is not called the cheapest\./.test(c)));
  // With no limit in force nothing but the marks on wanted modifiers stands against the plan, which the search does not try. Its note states no limit.
  assert.deepEqual([all.converged, all.provenCheapest, all.least, all.cheapestButForMarks, all.marksLimited, all.marksAsked], [true, false, null, true, undefined, undefined]);
  assert.ok(all.caveats.some(c => /The game sets no limit on Forgemarks, and neither does the planner: a plan puts as many on one item as is cheapest\./.test(c))); assert.ok(!all.caveats.some(c => /per item at most/.test(c)));
  // The cheaper plan does put more than two marks on an item.
  assert.ok(all.steps.some(x => x.position.marks && ['prefix', 'suffix'].reduce((n, side) => n + Object.values(x.position.marks[side]).reduce((a, b) => a + b, 0), 0) > 2), 'an item with three marks or more');
  // Both numbers are what the plans cost when they are played out.
  for (const plan of [two, all]) { const sim = P.solverSimulate(K, plan.solution, 3000, SHIFT + 21, GUARD); assert.equal(agreesWithPlan(P, plan, sim).ok, true, `${sim.mean} ± ${sim.standardError} played out, ${plan.expected} expected`); }
  // A craft without a priced Forgemark currency has no such limit in force, and can be the cheapest.
  const bare = createEngine(); setPrices(bare, {'Orb of Transmutation': 0.3, 'Orb of Augmentation': 0.3, 'Regal Orb': 1, 'Exalted Orb': 1, 'Chaos Orb': 5, 'Orb of Annulment': 100, 'Orb of Alchemy': 1, 'Greater Exalted Orb': 5}, {});
  const ring2 = Object.values(bare.BASES).find(b => b.name === 'Ring'), at2 = name => bare.flatten(ring2.mods.find(m => m.name === name && !m.des), 2);
  const plain = bare.solvePlan(Object.assign(bare.planContext(ring2, [], [], [at2(LIFE), at2(FIRE), at2(COLD)], 82, 'normal', 'custom', {basePrice: 5, leftovers: true}), {league: 'challenge'}));
  assert.deepEqual([plain.marksPerItem, plain.marksLimited, plain.provenCheapest], [null, undefined, true]);
});

test('a crafted modifier in a wanted one\'s way is not a class the search marks; the rule functions refuse it too', () => {
  const probe = createEngine(), ringOf = Q => Object.values(Q.BASES).find(x => x.name === 'Ring'), f = (Q, name, tier, extra) => Object.assign(Q.flatten(ringOf(Q).mods.find(m => m.name === name && !m.des), tier), extra || {});
  const {P, C} = markedRing({}, {}, {keep: [f(probe, LIFE, 2)], junk: [f(probe, FIRE, 7, {crafted: true})], targets: [f(probe, FIRE, 2)]}), G = P.solverGraph(C), M = G.M;
  const crafted = [...M.btypes.keys()].filter(k => M.btypes[k].flag === 'c');
  assert.equal(crafted.length, 1, 'the crafted low Fire Resistance is a kind of its own');
  const marks = [...G.menu].filter(a => a.kind === 'mark');
  assert.ok(marks.length > 0 && marks.every(a => a.cls.b !== crafted[0]), 'no mark step for it');
  const start = P.craftStart(C), s = P.solverPosition(M, start), asked = Object.assign({}, marks[0], {cls: {b: crafted[0]}});
  assert.equal(s.b[crafted[0]], 1); assert.equal(P.solverOutcomes(M, s, asked), null, 'and none when asked for directly');
  assert.equal(P.craftRefusal(C, start, Object.assign({}, marks[0], {modId: start.mods.find(m => m.crafted).id})), 'mark_not_planned_on_this_modifier');
});

test('the search places every mark; where that makes it too large it tries two per item, then one, then none, and says which', () => {
  // A ring with two modifiers to remove and one to add, so that two marks have something to do.
  const more = P => { const ring = Object.values(P.BASES).find(x => x.name === 'Ring'), flat = (name, tier) => P.flatten(ring.mods.find(m => m.name === name && !m.des), tier);
    return {keep: [flat(LIFE, 2)], junk: [flat(COLD, 6), flat('+# to Strength', 6)], targets: [flat(FIRE, 2)]}; };
  const probe = createEngine(), {P, C} = markedRing({}, {}, more(probe));
  const marksOn = s => s === 'dead' ? 0 : s.mk.prefix.concat(s.mk.suffix).reduce((n, x) => n + x, 0);
  const size = n => P.solverGraph(C, n == null ? {} : {maxMarks: n}), [all, two, one, none] = [null, 2, 1, 0].map(size);
  assert.ok(all.positions > two.positions && two.positions > one.positions && one.positions > none.positions, `${all.positions}, ${two.positions}, ${one.positions}, ${none.positions} items to work out`);
  assert.ok(Math.max(...[...all.states].map(marksOn)) > 2); assert.equal(all.marksPerItem, 6, 'as many as a ring holds modifiers');
  assert.equal(Math.max(...[...two.states].map(marksOn)), 2); assert.equal(Math.max(...[...one.states].map(marksOn)), 1); assert.equal(Math.max(...[...none.states].map(marksOn)), 0);
  assert.deepEqual([two.marksPerItem, one.marksPerItem, none.marksPerItem], [2, 1, 0]);
  // With room for everything: no limit, and the plan states none.
  const full = P.solvePlan(C);
  assert.equal(full.ok, true, full.reason); assert.deepEqual([full.marksPerItem, full.marksLimited], [6, undefined]);
  assert.ok(full.caveats.some(c => /The game sets no limit on Forgemarks, and neither does the planner: a plan puts as many on one item as is cheapest\./.test(c)));
  // With room for the search with two marks per item only: the plan says which limit was in force, and that it is not the cheapest for it.
  const pair = P.solvePlan(C, {maxStates: two.positions});
  assert.equal(pair.ok, true, pair.reason); assert.deepEqual([pair.marksPerItem, pair.marksLimited, pair.provenCheapest, pair.marksAsked], [2, 2, false, undefined]); assert.ok(pair.expected >= full.expected - 1e-9);
  assert.ok(pair.caveats.some(c => /The game sets no limit on Forgemarks\. This search placed two Forgemarks per item at most\. A plan with more of them on one item can be cheaper, so this one is not called the cheapest\./.test(c)));
  // With room for the search with one mark only.
  const tight = P.solvePlan(C, {maxStates: one.positions});
  assert.equal(tight.ok, true, tight.reason); assert.deepEqual([tight.marksPerItem, tight.marksLimited, tight.provenCheapest], [1, 1, false]); assert.ok(tight.expected >= pair.expected - 1e-9);
  assert.ok(tight.caveats.some(c => /The game sets no limit on Forgemarks\. This search placed one Forgemark per item at most\. A plan with more of them on one item can be cheaper/.test(c)));
  // With room for the search without marks only: the plan is the one without marks, and says that marks were not considered.
  const without = P.solvePlan(C, {maxStates: none.positions});
  assert.equal(without.ok, true, without.reason); assert.equal(without.marksPerItem, 0); assert.ok(without.expected >= tight.expected - 1e-9);
  assert.ok(!without.tools.some(n => / Gold$/.test(n))); assert.ok(without.caveats.some(c => /Forgemarks were not considered for this craft/.test(c)));
  // Too small even for that: no plan, as before.
  const none2 = P.solvePlan(C, {maxStates: none.positions - 1});
  assert.deepEqual([none2.ok, none2.reason], [false, 'search-limited']);
  // A caller that names the number of marks gets that search and no other.
  assert.equal(P.solvePlan(C, {maxMarks: 2, maxStates: one.positions}).reason, 'search-limited');
  // A craft without a priced mark: not a step, and nothing is said about marks.
  const bare = markedRing({'Auric Gold': undefined, 'Eternal Gold': undefined}, {}, more(probe)), plain = bare.P.solvePlan(bare.C);
  assert.equal(plain.marksPerItem, null); assert.ok(!plain.caveats.some(c => /Forgemark/.test(c)));
});

test('on random crafts with the Forgemark currencies priced, the solver\'s number agrees with the plan played out; some plans use a mark', t => {
  const R = prng(5151 + SHIFT), tally = {plans: 0, withMark: 0, drawn: 0, reasons: {}};
  while ((tally.plans < 14 || tally.withMark < 3) && tally.drawn < 300) {
    tally.drawn++;
    const P = createEngine(), base = pick(R, Object.values(P.BASES).filter(b => !b.timeless && P.weightsKnown(b))), ilvl = pick(R, [45, 60, 82]);
    const tools = Object.values(P.context.markToolsFor(base)), price = Object.fromEntries(tools.map(n => [n, pick(R, [3, 15, 60])]));
    setPrices(P, {...MARKETS[pick(R, ['BUILTIN_LIKE', 'LIVE_LIKE', 'CHEAP_OMENS'])], ...price});
    const start = randomStart(P, R, base, ilvl, {}); if (!start || start.rarity !== 'rare' || start.mods.some(m => m.crafted || m.fractured)) continue;
    const usable = base.mods.filter(m => !m.des && !m.essOnly && !m.blood && !m.tree && m.tiers.some(x => x.ilvl <= ilvl) && !start.mods.some(x => x.id === m.id || (x.groups || []).some(g => m.groups.includes(g))));
    const targets = [];
    for (let k = pick(R, [0, 1, 1, 2]); k > 0 && usable.length; k--) {
      const m = pick(R, usable), tiers = m.tiers.map((x, i) => i).filter(i => m.tiers[i].ilvl <= ilvl);
      if (targets.some(x => x.id === m.id || x.groups.some(g => m.groups.includes(g)))) continue;
      targets.push(P.flatten(m, tiers[tiers.length - 1 - Math.floor(R() * Math.min(2, tiers.length))]));
    }
    // One of the item's modifiers is kept, the others are to go.
    const keepN = Math.min(start.mods.length - 1, pick(R, [0, 1, 2])), keep = start.mods.slice(0, keepN), junk = start.mods.slice(keepN);
    if (!junk.length) continue;
    const opts = {basePrice: pick(R, [1, 5]), leftovers: R() < 0.7, startPrice: R() < 0.5 ? pick(R, [3, 20]) : null};
    const C = Object.assign(P.planContext(base, keep, junk, targets, ilvl, 'rare', 'finish', opts), {league: 'challenge'});
    if (P.craftGoalError(C)) continue;
    const plan = P.solvePlan(C, {maxStates: 6000, maxMs: 20000}), what = `${base.name}, item level ${ilvl}, kept ${keep.map(x => x.name).join(' + ') || 'nothing'}, to remove ${junk.map(x => x.name).join(' + ')}, to add ${targets.map(x => x.name).join(' + ') || 'nothing'}, ${JSON.stringify(opts)}, ${JSON.stringify(price)}`;
    if (!plan.ok) { tally.reasons[plan.reason] = (tally.reasons[plan.reason] || 0) + 1; continue; }
    const sim = P.solverSimulate(C, plan.solution, plan.expected > 3000 ? 250 : 600, 500 + tally.drawn, {maxActions: 400000, ...GUARD});
    assert.equal(sim.completed, sim.trials, `${what}: ${JSON.stringify(sim.reasons)}`);
    assert.ok(agreesWithPlan(E, plan, sim).ok, `${what}: solver ${plan.expected.toFixed(1)}, played out ${sim.mean.toFixed(1)} ± ${sim.standardError.toFixed(1)}`);
    checkListedSteps(assert, plan, what);
    tally.plans++; if (plan.tools.some(n => tools.includes(n))) { tally.withMark++; assert.ok(plan.caveats.some(c => /Forgemarks, not confirmed in game/.test(c)), what); }
  }
  t.diagnostic(`${tally.drawn} crafts drawn, ${tally.plans} plans checked, ${tally.withMark} of them use a mark; without a plan: ${JSON.stringify(tally.reasons)}`);
  assert.ok(tally.plans >= 14 && tally.withMark >= 3, JSON.stringify(tally));
});
