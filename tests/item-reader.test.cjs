'use strict';
// The reader of an item's text (renderer/item-reader.js): the game's own form since patch 0.5, and the bare lines from before.
const test = require('node:test'), assert = require('node:assert/strict');
const {plain, page} = require('./support/page-kit.cjs'), {prng} = require('./support/random-crafts.cjs'), {itemText, bareText, modText, lines, REAL} = require('./support/item-text.cjs');
const SHIFT = Number(process.env.POE2_CHECK_SEED || 0) * 1000003;
const E = page(), V = E.context.V, named = name => Object.values(E.BASES).find(b => b.name === name), names = ids => ids.map(id => E.BASES[id].name);

test('a paste with multiple item headers never produces a combined item, next step or Practice copy', () => {
  const a = REAL.ring, b = REAL.amulet;
  for (const source of [a + '\n' + b, a + '\r\n' + a, a + '\n  \ufeffrarity: Rare\n+100 to maximum Mana']) {
    const item = V.readItem(source);
    assert.equal(item.multiple, true);
    assert.equal(item.rarity, null);
    assert.equal(item.mods.length, 0);
    const read = V.askRead(source, {base: '1', targets: []});
    assert.equal(read.offer, false);
    assert.match(read.problem, /just one item/);
    const copy = E.practiceRead(source);
    assert.equal(copy.ok, false);
    assert.match(copy.problem, /just one item/);
  }
  assert.ok(E.practiceRead(a).ok);
  assert.ok(V.readItem('+10 to maximum Life').mods.length);
});

test('real items: what is on them, on which side, of what kind', () => {
  const wand = V.readItem(REAL.wand), of = m => [m.side, m.tier, m.crafted, m.fractured, m.desecrated, m.lines.length];
  assert.deepEqual([wand.itemClass, wand.rarity, wand.itemLevel, wand.told, wand.corrupted], ['Wands', 'rare', 84, true, false]); assert.deepEqual(plain(wand.runes), ['astrids']);
  assert.deepEqual(plain(wand.mods.map(of)), [['prefix', 3, true, true, false, 1], ['prefix', 2, false, false, false, 1], ['suffix', 1, false, false, false, 1], ['suffix', 1, false, false, true, 1], ['suffix', null, true, false, false, 2]]);
  assert.deepEqual(plain(V.readBases(wand)), {ids: [Object.keys(E.BASES).find(k => E.BASES[k].name === 'Physical Wand')], sure: true});
  // On the mace the range tells the tier, whatever number the game gave it: in patch 0.2 they were counted from the other end.
  const mace = V.readItem(REAL.mace), found = mace.mods.map(m => V.readMatches(named('One Hand Mace'), m, mace.told)); assert.ok(found.every(f => f.length === 1 && f[0].tiers.length === 1));
  assert.deepEqual(plain(found.map(([{m, tiers}]) => m.tiers[tiers[0]].val)), ['135–154% increased Physical Damage', '65–74% increased Physical Damage, +150–174 to Accuracy Rating', '+61–84 to Accuracy Rating', 'Gain 36–45 Mana per enemy killed', '26–28% increased Attack Speed', 'Leeches 7–7.9% of Physical Damage as Mana']);
  // The bare lines of an older copy: what they do not tell stays open.
  const staff = V.readItem(REAL.staff); assert.equal(staff.told, false); assert.equal(staff.mods.length, 6); assert.deepEqual([staff.mods.at(-1).unrevealed, staff.mods.at(-1).side, staff.mods[1].side], [true, 'prefix', null]); assert.equal(names(V.readBases(staff).ids).join(), 'Ice Staff');
});

test('a real 1.0 item with an unrevealed desecrated modifier', () => {
  const vest = V.readItem(REAL.vest), base = named('Body Armour (DEX)');
  assert.deepEqual([vest.itemClass, vest.rarity, vest.itemLevel, vest.told, vest.corrupted, vest.mods.length], ['Body Armours', 'rare', 86, true, false, 6]);
  assert.deepEqual(plain(V.readBases(vest)), {ids: [Object.keys(E.BASES).find(k => E.BASES[k] === base)], sure: true});
  assert.deepEqual(plain(vest.mods.slice(0, 5).map(m => V.readMatches(base, m, vest.told).map(f => f.tiers.map(ti => f.m.tiers[ti].val)))), [[['+235–261 to Evasion Rating']], [['80–91% increased Evasion Rating']],
    [['39–42% increased Evasion Rating, +71–90 to Evasion Rating']], [['+25–27 to Dexterity']], [['+41–45% to Cold Resistance']]]);
  // Its name in the game is "of the Veil", without a tier.
  assert.deepEqual([vest.mods[5].side, vest.mods[5].tier, vest.mods[5].desecrated, vest.mods[5].unrevealed], ['suffix', null, true, true]);
});

test('a real 1.0 item with a Greater Forgemark, a crafted and a desecrated modifier, corrupted', () => {
  const maul = V.readItem(REAL.maul), base = named('Two Hand Mace'), of = m => [m.side, m.tier, m.crafted, m.fractured, m.desecrated, m.mark || null];
  assert.deepEqual([maul.itemClass, maul.rarity, maul.itemLevel, maul.told, maul.corrupted], ['Two Hand Maces', 'rare', 83, true, true]);
  // The game shows the mark as a fractured suffix of its own, without a name.
  assert.deepEqual(plain(maul.mods.map(of)), [['prefix', 1, false, false, false, null], ['prefix', 1, false, false, true, null], ['prefix', 3, false, false, false, null],
    ['suffix', 1, false, true, false, 'greater'], ['suffix', 2, false, false, false, null], ['suffix', 1, true, false, false, null]]);
  const found = maul.mods.filter(m => !m.mark).map(m => V.readMatches(base, m, maul.told)); assert.ok(found.every(f => f.length === 1 && f[0].tiers.length === 1));
  assert.deepEqual(plain(found.map(([{m, tiers}]) => m.tiers[tiers[0]].val)), ['Adds 34–51 to 58–86 Physical Damage', '110–154% increased Physical Damage, 15% reduced Attack Speed',
    '55–64% increased Physical Damage, +124–149 to Accuracy Rating', '+28–30 to Strength', '+3 to Level of all Attack Skills']);
});

test('every modifier and tier of every base is read back as itself from the game\'s text', () => {
  const R = prng(SHIFT + 11); let read = 0; const open = [];
  for (const base of Object.values(E.BASES)) for (const m of base.mods) m.tiers.forEach((t, ti) => {
    const crafted = !!m.essOnly, text = itemText(base, {rarity: 'rare', mods: [{id: m.id, type: m.type, ti, crafted}]}, 82, R), item = V.readItem(text), found = V.readMatches(base, item.mods[0], item.told); read++;
    assert.equal(item.mods.length, 1, text); assert.ok(found.some(f => f.m === m && f.tiers.includes(ti)), `${base.name}: ${t.val}\n${text}`);
    if (found.length !== 1 || found[0].tiers.length !== 1) open.push(`${base.name}: ${t.val}`);
  });
  assert.ok(read > 5000); assert.deepEqual([...new Set(open)], [], 'the text leaves nothing open');
});

test('a range that is not in the planner\'s list: the tier the game names where the roll fits it, else every tier it fits', () => {
  const ring = named('Ring'), life = ring.mods.find(m => m.name === '+# to maximum Life'), tiers = (line, tier) => plain(V.readMatches(ring, {lines: [line], side: 'prefix', tier, crafted: false, desecrated: false}, true)[0].tiers), t = life.tiers[2], v = +/\d+/.exec(t.val)[0] + 1;
  assert.deepEqual(tiers(`+${v}(1-2) to maximum Life`, 3), [2]); assert.deepEqual(tiers(`+${v}(1-2) to maximum Life`, null), [2]); assert.deepEqual(tiers('+9999(1-2) to maximum Life', 3), [], 'no roll of any tier: open');
  // The range says more than the tier's number, and more than the roll where two tiers overlap.
  const luck = {mods: [{id: 'x', type: 'prefix', name: '+# to Luck', groups: [], tiers: [{val: '+8–12 to Luck'}, {val: '+5–9 to Luck'}]}]}, lucky = (line, tier) => plain(V.readMatches(luck, {lines: [line], side: 'prefix', tier, crafted: false, desecrated: false}, true)[0].tiers); assert.deepEqual([lucky('+8(5-9) to Luck', null), lucky('+8(8-12) to Luck', null), lucky('+8(5-9) to Luck', 1), lucky('+8(1-2) to Luck', null), lucky('+8(1-2) to Luck', 2)], [[1], [0], [1], [0, 1], [1]]);
  // With a single tier there is nothing to ask.
  const mace = named('One Hand Mace'), only = mace.mods.find(m => m.tiers.length === 1 && /^\d+–\d+% /.test(m.name === m.tiers[0].val ? '' : m.tiers[0].val) && !m.des && !m.essOnly && !m.blood && !m.tree) || mace.mods.find(m => m.tiers.length === 1 && /\d–\d/.test(m.tiers[0].val)); assert.equal(V.readMatches(mace, {lines: [only.tiers[0].val.replace(/\d+–\d+/, '7777(1-2)')], side: only.type, tier: null, crafted: !!only.essOnly, desecrated: !!only.des}, true)[0].tiers.length, 1);
});

test('two modifiers that read alike are told apart by what the game says of them', () => {
  const wand = named('Wand'), read = kind => V.readMatches(wand, {lines: ['+2 to Level of all Spell Skills'], side: 'prefix', tier: null, crafted: false, desecrated: false, ...kind}, true).map(f => f.m.id).join(); assert.equal(read({crafted: true}), '7094'); assert.equal(read({}), '7094');      // (what an essence gives and what rolls, with the same words and numbers: one entry)
  // Crafted, but with the numbers of the ordinary one: the numbers count first.
  const odd = V.readMatches(wand, {lines: ['+3 to Level of all Spell Skills'], side: 'prefix', tier: 1, crafted: true, desecrated: false}, true); assert.deepEqual(plain(odd.map(f => [f.m.id, f.tiers, f.fits])).sort(), [['7094', [0], true]]);
  // The range is that of the ordinary one, the kind that of the alloy's, and the roll is in both: neither is right for certain. With any other roll, or the
  // alloy's own range, or without the word, there is no doubt.
  const staff = named('Staff'), effect = (line, crafted, tier) => V.readMatches(staff, {lines: [`${line}% increased Exposure Effect`], side: 'suffix', tier, crafted, desecrated: false}, true).map(f => `${f.m.id} T${f.tiers.map(t => t + 1)}`).sort().join();
  assert.deepEqual([effect('40(25-40)', true, 2), effect('39(25-40)', true, 2), effect('40(25-40)', false, 2), effect('40(40-50)', true, 1), effect('45(41-55)', false, 1)], ['7051 T1,7118 T2', '7118 T2', '7118 T2', '7051 T1', '7118 T1']);
  const mace = named('One Hand Mace'), pair = mace.mods.filter(m => /^Skills which create Fissures have a #% chance to create an additional Fissure$/.test(m.name)); assert.equal(pair.length, 2);
  for (const m of pair) assert.deepEqual(plain(V.readMatches(mace, {lines: modText(mace, {id: m.id, type: m.type, ti: 0}, () => 0.3).slice(1), side: m.type, tier: 1, crafted: false, desecrated: !!m.des}, true).map(f => f.m.id)), [m.id]);
});

test('words that the game and the planner\'s list put differently', () => {
  const body = named('Body Armour (STR)'), text = (line, more) => V.readMatches(body, {lines: [line], side: 'suffix', tier: 1, crafted: false, desecrated: true, ...more}, true);
  assert.equal(text('8(6-12)% increased Spirit Reservation Efficiency').length, 1); assert.equal(text('8(6-12)% increased Spirit Reservation Efficiency of Skills').length, 1);
  assert.equal(V.readMatches(body, {lines: ['Allocates Sturdy Skin'], side: 'prefix', tier: null, crafted: true, desecrated: false}, true)[0].m.name, 'Allocates a random Notable Passive Skill');
  assert.equal(V.readMatches(body, {lines: ['+5 to Imaginary Luck'], side: 'prefix', tier: 1}, true).length, 0);
});

test('lines that are no modifier, and the two that are something else: not revealed, and a Forgemark', () => {
  const item = lines => V.readItem(['Item Class: Rings', 'Rarity: Rare', 'Dread Loop', 'Sapphire Ring', '--------', 'Quality (Life Modifiers): +20% (augmented)', '--------', 'Item Level: 70', '--------', '{ Implicit Modifier — Mana }', '+25(20-30) to maximum Mana', '--------', ...lines, '--------', 'Fractured Item', '--------', 'Note: ~price 5 divine'].join('\n'));
  const life = ['{ Prefix Modifier "Hale" (Tier: 7, Lvl: 6) — Life }', '+22(20-29) to maximum Life — Unscalable Value', '(A line that explains)'], odd = m => [m.side, m.unrevealed || false, m.mark || null, m.lines.length];
  assert.deepEqual(plain(item(life).mods.map(odd)), [['prefix', false, null, 1]]); assert.equal(item(life).itemLevel, 70);
  // With or without a line in braces of their own.
  assert.deepEqual(plain(item([...life, 'Desecrated Suffix']).mods.map(odd)), [['prefix', false, null, 1], ['suffix', true, null, 1]]); assert.deepEqual(plain(item(['{ Desecrated Suffix Modifier "" }', 'Desecrated Suffix', ...life]).mods.map(odd)), [['suffix', true, null, 1], ['prefix', false, null, 1]]); assert.deepEqual(plain(item(['{ Desecrated Prefix Modifier "" }']).mods.map(odd)), [['prefix', true, null, 0]]);
  assert.deepEqual(plain(item(['{ Suffix Modifier "" }', 'Greater Forgemark', '{ Prefix Modifier "" }', 'Upgrading Forgemark', ...life, 'Forgemark']).mods.map(odd)), [['suffix', false, 'greater', 1], ['prefix', false, 'upgrading', 1], ['prefix', false, null, 1], [null, false, 'plain', 1]]);
  for (const [line, key] of [['Corrupted', 'corrupted'], ['Twice Corrupted', 'corrupted'], ['Sanctified', 'sanctified'], ['Mirrored', 'mirrored'], ['Unidentified', 'unidentified']]) assert.equal(item([...life, '--------', line])[key], true, line);
  assert.equal(V.readItem('hello').rarity, null); assert.equal(V.readItem('').mods.length, 0);
  // A Bloodmark: the name that the client's table gives the mark of each vial (the notes of patch 1.0.1 call it 'the "Bloodmarked by Komaki" Forgemark').
  // It is a mark with its vial, in a suffix's place, where a Forgemark's line can stand: under a line in braces as on the real maul, or bare.
  const blood = m => [m.side, m.mark || null, m.vial || null, m.lines.length];
  assert.deepEqual(plain(item(['{ Fractured Suffix Modifier "" (Tier: 1) }', 'Bloodmarked by Rithva — Unscalable Value', ...life]).mods.map(blood)), [['suffix', 'blood', 'Bloodvial of Rithva', 1], ['prefix', null, null, 1]]);
  assert.deepEqual(plain(item([...life, 'Bloodmarked by Sevira']).mods.map(blood)), [['prefix', null, null, 1], ['suffix', 'blood', 'Bloodvial of Sevira', 1]]);
  assert.deepEqual(plain(item(['{ Suffix Modifier "" }', '[Bloodmark|Bloodmarked] by Komaki', '{ Suffix Modifier "" }', 'Greater Forgemark']).mods.map(blood)), [['suffix', 'blood', 'Bloodvial of Komaki', 1], ['suffix', 'greater', null, 1]]);
  for (const [vial, facts] of Object.entries(E.CLIENT_FACTS.bloodvials)) assert.equal(V.readItem(`Rarity: Rare\nName\nBase\n--------\nItem Level: 80\n--------\n${facts.mark}`).mods[0].vial, vial);
  // (A name that is no vial's is no mark: with the game's own word for its side it is a mod that the planner does not know.)
  assert.deepEqual(plain(item(['{ Suffix Modifier "" }', 'Bloodmarked by Nobody']).mods.map(blood)), [['suffix', null, null, 1]]);
  // The item's text as the tests write it for a Bloodmark is read back as that mark.
  const ring = named('Ring'), mark = E.context.forgeMark({id: 'gone', type: 'suffix', ti: 0, groups: []}, 'blood', 'Bloodvial of Rithva'), back = V.readItem(itemText(ring, {rarity: 'rare', mods: [mark]}, 80, prng(3)));
  assert.deepEqual(plain(back.mods.map(blood)), [['suffix', 'blood', 'Bloodvial of Rithva', 1]]);
});

test('the base: by class, by the kinds of defence, and for wands and staves by name', () => {
  for (const [id, base] of Object.entries(E.BASES)) for (const rarity of ['normal', 'magic', 'rare']) assert.deepEqual(plain(V.readBases(V.readItem(itemText(base, {rarity, mods: []}, 82)))), {ids: [id], sure: true}, `${rarity} ${base.name}`);
  // A wand whose name is not known can be any kind of wand: that is said, not guessed.
  const odd = V.readBases(V.readItem(REAL.wand.replace('Bone Wand', 'Unheard-of Wand'))); assert.equal(odd.sure, false); assert.equal(odd.ids.length, 6);
  assert.equal(names(V.readBases(V.readItem('Item Class: Helmets\nRarity: Rare\nA\nB\n--------\nArmour: 10\nEvasion Rating: 5\nEnergy Shield: 5\n--------\nItem Level: 80')).ids).length, 0, 'the planner has no helmet with all three');
});

test('two real items of patch 1.0.1 with quality: its kind and percentage, the modifiers it acts on by the text\'s own word, and what is no modifier of the item', () => {
  const ring = V.readItem(REAL.ring), amulet = V.readItem(REAL.amulet), of = m => [m.side, m.tier, m.increased, m.fractured, m.crafted, m.desecrated];
  assert.deepEqual(plain([ring.itemClass, ring.rarity, ring.itemLevel, ring.quality, amulet.itemClass, amulet.itemLevel, amulet.quality]), ['Rings', 'rare', 80, {tag: 'mana', pct: 20, name: 'Mana'}, 'Amulets', 81, {tag: 'caster', pct: 40, name: 'Caster'}]);
  // The ring: quality acts on the two Mana modifiers, one of them crafted. Two fractured modifiers, a crafted and a desecrated one.
  assert.deepEqual(plain(ring.mods.map(of)), [['prefix', 1, 0, true, false, false], ['prefix', 4, 20, false, false, false], ['prefix', 1, 20, false, true, false], ['suffix', 1, 0, true, false, false], ['suffix', 1, 0, false, false, false], ['suffix', 1, 0, false, false, true]]);
  // The amulet: on the Spell Damage and on the fractured Spell Skills, not on "+20% to Maximum Quality" (fractured and crafted, "Unscalable Value").
  assert.deepEqual(plain(amulet.mods.map(of)), [['prefix', 1, 0, true, true, false], ['prefix', 1, 0, false, false, false], ['prefix', 1, 40, false, false, false], ['suffix', 1, 40, true, false, false], ['suffix', 1, 0, false, false, true], ['suffix', 2, 0, false, false, false]]);
  assert.deepEqual(plain(amulet.mods.map(m => m.text)), ['+20% to Maximum Quality', '19(16-19)% increased Rarity of Items found', '46(42-48)% increased Spell Damage', '+3 to Level of all Spell Skills', '17(15-18)% increased Rarity of Items found', '+40(36-40)% to Fire Resistance']);
  // "{ Enhancement }" (an allocated notable) and the implicit are no modifiers of the item; neither item has a rune.
  for (const item of [ring, amulet]) { assert.ok(!item.mods.some(m => /Allocates|increased Rarity of Items found$/.test(m.text) && m.side == null)); assert.equal(item.mods.length, 6); assert.deepEqual(plain(item.runes), []); assert.equal(item.told, true); }
  assert.deepEqual(plain(names(V.readBases(ring).ids).concat(names(V.readBases(amulet).ids))), ['Ring', 'Amulet']);
  // The numbers under quality are the roll without it, in the tier's own range: the ring's Mana is read as the tier that the game names.
  const mana = V.readMatches(named('Ring'), ring.mods[1], true); assert.equal(mana.length, 1); assert.deepEqual(plain([mana[0].m.name, mana[0].tiers, mana[0].exact]), ['+# to maximum Mana', [3], true]);
});

// ---------- a text without the lines in braces ----------
// A random item that can exist, with many modifiers of more than one line, and its bare text. truth: the lines of each modifier, in the order of the text.
function bareItem(R) {
  const pick = list => list[Math.floor(R() * list.length)], base = pick(Object.values(E.BASES)), level = pick([20, 45, 65, 75, 82]), rarity = R() < 0.25 ? 'magic' : 'rare', cap = E.context.limitsWith(base, false, false, null);
  const can = base.mods.filter(m => (m.essOnly ? R() < 0.3 : m.tree || m.blood ? R() < 0.05 : true) && m.tiers.some(t => m.essOnly || t.ilvl <= level)), wide = can.filter(m => m.tiers[0].val.includes(', ')), mods = [], n = rarity === 'magic' ? 2 : 1 + Math.floor(R() * 6);
  const put = (m, ti) => { const x = {...E.sMod(m, ti, {}), crafted: !!m.essOnly}; if (E.context.legalAdd({rarity, mods}, x, cap)) mods.push(x); };
  // (Two modifiers that look like one with two lines: each has a tier that holds the number the one could show.)
  if (wide.length && R() < 0.4) { const m = pick(wide), rolled = lines(pick(m.tiers).val, R).map(l => l.replace(/(\d)\([^)]*\)/g, '$1')); for (const l of rolled) { const got = V.readMatches(base, V.readLine(l), false).filter(x => x.fits && x.tiers.some(ti => x.m.tiers[ti].ilvl <= level)); if (got.length) { const x = pick(got); put(x.m, x.tiers.find(ti => x.m.tiers[ti].ilvl <= level)); } } }
  for (let i = 0; i < 30 && mods.length < n; i++) { const m = pick(wide.length && R() < 0.4 ? wide : can), ti = pick(m.tiers.map((t, i) => i).filter(i => m.essOnly || m.tiers[i].ilvl <= level)); put(m, ti); }
  const quality = E.context.takesCatalysts(base) && R() < 0.4 ? {tag: pick(['life', 'mana', 'attack', 'caster', 'defences', 'cold']), pct: pick([5, 20])} : null, told = itemText(base, {rarity, mods, ...(quality ? {quality} : {})}, level, R);
  return {base, level, rarity, cap, mods, told, text: bareText(told, R() < 0.5, R() < 0.5)};
}
// Reads the bare text and holds it against the told one: every modifier has to be in the reading, or among those that are asked for. Returns what became of it.
function bareCheck(x) {
  const told = V.readItem(x.told), item = V.readItem(x.text), say = `${x.base.name}\n${x.text}`; assert.equal(item.told, false); assert.equal(item.mods.length, told.mods.reduce((n, m) => n + m.lines.length, 0), say);
  const own = []; let at = 0; for (const m of told.mods) { own.push({list: m.lines.map(() => at++), m}); }
  const {groups, quality, ways, none} = V.readJoins(x.base, item, x.cap), seen = {asked: 0, joined: 0, apart: 0, options: 0}; assert.ok(!none, say); const right = [];
  for (const g of groups) {
    const want = JSON.stringify(own.filter(o => o.list.some(i => g.at.includes(i))).map(o => o.list)), k = g.options.findIndex(o => JSON.stringify(o) === want); assert.ok(k >= 0, `${say}\nread as ${JSON.stringify(g)}, not ${want}`); right.push(k);
    if (g.options.length > 1) { seen.asked++; seen.options = Math.max(seen.options, g.options.length); } else if (g.options[0].length < g.at.length) seen.joined++; else seen.apart++;
  }
  if (groups.length && ways) assert.ok(ways.some(w => w.join() === right.join()), say);
  // A modifier with several lines hangs together in the reading, and is the modifier that it is, at its tier or one of the open ones.
  for (const {list, m} of own) {
    if (list.length > 1) assert.ok(groups.some(g => list.every(i => g.at.includes(i))), `${say}\nnot seen: ${m.text}`);
    const [is] = V.readMatches(x.base, m, true), found = V.readMatches(x.base, {...item.mods[list[0]], lines: list.map(i => item.mods[i].lines[0])}, false, quality); assert.ok(found.some(f => f.m === is.m && f.tiers.includes(is.tiers[0])), `${say}\n${m.text}: ${JSON.stringify(found.map(f => [f.m.name, f.tiers]))}`);
  }
  return seen;
}

test('a text without the lines in braces: a modifier with several lines is read as that or asked about, on random items of every kind of base', t => {
  const R = prng(SHIFT + 77), sum = {items: 0, asked: 0, joined: 0, apart: 0, options: 0};
  for (let i = 0; i < (Number(process.env.POE2_BARE_ITEMS) || 1500); i++) { const x = bareItem(R), s = bareCheck(x); sum.items++; for (const k of ['asked', 'joined', 'apart']) sum[k] += s[k]; sum.options = Math.max(sum.options, s.options); }
  t.diagnostic(JSON.stringify(sum)); assert.ok(sum.asked > 100 && sum.joined > 50 && sum.apart > 0, JSON.stringify(sum));
});
