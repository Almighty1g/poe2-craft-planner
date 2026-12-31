'use strict';
// The base that a pasted item belongs to comes from its text, never from what is chosen on the page: read against another base, a good
// modifier looks like one that the planner does not know, and the plan would go around it.
const test = require('node:test'), assert = require('node:assert/strict');
const {page, inPage, baseNamed, plain, html} = require('./support/page-kit.cjs'), {REAL} = require('./support/item-text.cjs');
const vm = require('node:vm'), BASE_ITEMS = vm.runInNewContext(require('node:fs').readFileSync(require('node:path').join(__dirname, '../renderer/base-items.js'), 'utf8') + ';BASE_ITEMS'), NAMED = "const baseItems=b=>", NAMED_END = '// How many of each side the chosen kind of base holds';
// (chosen: the base that is chosen on the page; kind: which base of that class, where the page has a choice.)
const setup = (chosen, kind = '') => { const E = page(), at = {value: baseNamed(E, chosen).id || Object.keys(E.BASES).find(k => E.BASES[k].name === chosen)};
  E.context.kindNamed = inPage(E, NAMED, NAMED_END, 'kindNamed', {BASE_ITEMS});
  const importBase = inPage(E, 'function importBase', '$("#pasteimport").addEventListener', 'importBase', {baseSel: at, kindSel: {value: kind}, readBases: E.context.V.readBases, readBaseType: E.context.V.readBaseType});
  return {E, at, of: text => { const got = plain(importBase(E.context.V.readItem(text))); return got.stop ? got : {base: E.BASES[got.id].name, jewel: got.jewel, ...(got.kind ? {kind: got.kind} : {})}; }}; };

test('an amulet is read as an amulet, whatever base is chosen', () => {
  for (const chosen of ['Ring', 'Amulet', 'Bow', 'Ruby']) {
    assert.deepEqual(setup(chosen).of(REAL.amulet), {base: 'Amulet', jewel: false, kind: 'Gold Amulet'}, chosen); assert.deepEqual(setup(chosen).of(REAL.ring), {base: 'Ring', jewel: false, kind: 'Gold Ring'}, chosen);
  }
  assert.deepEqual(setup('Ring').of(REAL.maul), {base: 'Two Hand Mace', jewel: false, kind: 'Giant Maul'}); assert.deepEqual(setup('Ring').of(REAL.vest), {base: 'Body Armour (DEX)', jewel: false, kind: 'Slipstrike Vest'});
});

test('lines without an item class go by the page', () => {
  assert.deepEqual(setup('Bow').of('+135 to maximum Life'), {base: 'Bow', jewel: false});
});

test('a base that holds another number of prefixes and suffixes is told by its name: a Penumbra Ring is one, whatever is chosen on the page', () => {
  // The owner's ring (five prefixes and one suffix), and the same lines on a ring made up from the other real one.
  for (const [chosen, kind] of [['Ring', ''], ['Ring', 'Dusk Ring'], ['Amulet', 'Penumbra Amulet'], ['Bow', '']]) assert.deepEqual(setup(chosen, kind).of(REAL.penumbra), {base: 'Ring', jewel: false, kind: 'Penumbra Ring'}, chosen + ' ' + kind);
  const penumbra = REAL.ring.replace('Gold Ring', 'Penumbra Ring').replace(/15\(6-15\)% increased Rarity of Items found/, '+2 Prefix Modifiers allowed\n-2 Suffix Modifiers allowed'); assert.notEqual(penumbra, REAL.ring);
  assert.deepEqual(setup('Ring').of(penumbra), {base: 'Ring', jewel: false, kind: 'Penumbra Ring'}); assert.deepEqual(setup('Ring').of(penumbra.replace(/\n/g, '\r\n')), {base: 'Ring', jewel: false, kind: 'Penumbra Ring'});
  // By the name alone, where a text leaves the base's own lines out; and within the name of a Magic item.
  assert.deepEqual(setup('Ring').of(REAL.ring.replace('Gold Ring', 'Tenebrous Ring')), {base: 'Ring', jewel: false, kind: 'Tenebrous Ring'});
  assert.deepEqual(setup('Bow').of(REAL.amulet.replace('Rarity: Rare\nPain Heart\nGold Amulet', 'Rarity: Magic\nSapphire Absent Amulet of the Fox')), {base: 'Amulet', jewel: false, kind: 'Absent Amulet'});
  // A plain ring is plain, also when another kind was chosen on the page before. A ring that takes more quality is a kind of its own.
  assert.deepEqual(setup('Ring', 'Penumbra Ring').of(REAL.ring), {base: 'Ring', jewel: false, kind: 'Gold Ring'}); assert.deepEqual(setup('Ring').of(REAL.ring.replace('Gold Ring', 'Breach Ring')), {base: 'Ring', jewel: false, kind: 'Breach Ring'});
  assert.deepEqual(setup('Amulet', 'Penumbra Amulet').of(REAL.ring.replace('Gold Ring', 'Refined Breach Ring')), {base: 'Ring', jewel: false, kind: 'Refined Breach Ring'});
  // Bare lines go by the page, with the kind that is chosen there.
  assert.deepEqual(setup('Ring', 'Penumbra Ring').of('+135 to maximum Life'), {base: 'Ring', jewel: false, kind: 'Penumbra Ring'});
});

test('nothing is guessed: an unclear kind, an unknown class and a base with limits that the planner does not know stop', () => {
  assert.match(setup('Ring').of(REAL.wand.replace('Bone Wand', 'Unheard-of Wand')).stop, /doesn't say which kind of wands/);
  assert.match(setup('Ring').of(REAL.ring.replace('Item Class: Rings', 'Item Class: Waystones')).stop, /no mods for this kind of item/);
  // The base's own lines on a base that the planner does not know, or with other numbers than it has for that base.
  const lines = (name, said) => REAL.ring.replace('Gold Ring', name).replace(/15\(6-15\)% increased Rarity of Items found/, said);
  assert.equal(setup('Ring').of(lines('Umbral Ring', '+1 Prefix Modifier allowed\n-1 Suffix Modifier allowed')).stop, "Umbral Ring: this base allows another number of prefixes or suffixes than usual, and the planner doesn't know it. It can't plan this item, so it doesn't guess.");
  assert.match(setup('Ring').of(lines('Penumbra Ring', '+3 Prefix Modifiers allowed\n-2 Suffix Modifiers allowed')).stop, /^Penumbra Ring: this base allows another number of prefixes or suffixes than usual, and other numbers than the planner has for it\./);
  assert.match(setup('Ring').of(lines('Penumbra Ring', '+2 Prefix Modifiers allowed')).stop, /other numbers than the planner has for it/);
  // A rune's own line, "+1 Suffix Modifier allowed", is not the base's.
  assert.deepEqual(setup('Ring').of(REAL.maul + '\n+1 Suffix Modifier allowed (rune)'), {base: 'Two Hand Mace', jewel: false, kind: 'Giant Maul'});
});

test('"Which one": the list under the base has first the bases of that class that hold another number, with what each holds, then all the others of the game, the highest level first, with their own line; a jewel has no such list', () => {
  const E = page(), made = [], row = {style: {}}, kindSel = {value: '', innerHTML: '', options: [], appendChild(o) { this.options.push(o); }, addEventListener() {}};
  Object.defineProperty(kindSel, 'innerHTML', {set() { this.options = []; }, get() { return ''; }});
  const at = {value: Object.keys(E.BASES).find(k => E.BASES[k].name === 'Ring')}, env = {baseSel: at, mode: 'custom', warn: {}, $: sel => sel === '#basekind' ? kindSel : sel === '#kindrow' ? row : {}, document: {createElement: () => { const o = {}; made.push(o); return o; }}};
  const showKinds = inPage(E, "const kindSel=$(\"#basekind\");", '// The base dropdown shows jewels', 'showKinds', Object.assign(env, {BASE_ITEMS})), list = () => plain(kindSel.options.map(o => [o.value, o.textContent]));
  const special = n => list().slice(0, n + 1); showKinds(); assert.deepEqual(special(6), [['', 'Any other ring: 3 prefixes, 3 suffixes'], ['Breach Ring', 'Breach Ring: 3 prefixes, 3 suffixes, up to 40% quality'], ['Dusk Ring', 'Dusk Ring: 4 prefixes, 2 suffixes'], ['Gloam Ring', 'Gloam Ring: 2 prefixes, 4 suffixes'], ['Penumbra Ring', 'Penumbra Ring: 5 prefixes, 1 suffix'], ['Refined Breach Ring', 'Refined Breach Ring: 3 prefixes, 3 suffixes, up to 45% quality'], ['Tenebrous Ring', 'Tenebrous Ring: 1 prefix, 5 suffixes']]);
  assert.equal(row.style.display, ''); assert.equal(kindSel.value, '');
  assert.deepEqual(list()[7], ['Biostatic Ring', 'Biostatic Ring (level 52): +1% to all maximum Resistances']); assert.deepEqual(list().find(x => x[0] === 'Iron Ring'), ['Iron Ring', BASE_ITEMS.Ring.find(x => x[0] === 'Iron Ring').slice(2).reduce((t, l) => t + ': ' + l, 'Iron Ring')]); assert.equal(new Set(list().map(x => x[0])).size, list().length, 'each once');
  // The choice stays while the base does; another base has other names, so it is a plain one again.
  kindSel.value = 'Penumbra Ring'; showKinds(); assert.equal(kindSel.value, 'Penumbra Ring');
  at.value = Object.keys(E.BASES).find(k => E.BASES[k].name === 'Amulet'); showKinds(); assert.equal(kindSel.value, ''); assert.ok(list().slice(1, 10).every(x => /\d prefix/.test(x[1])) && !/\d prefix(es)?, /.test(list()[10][1])); assert.deepEqual(list().find(x => x[0] === 'Absent Amulet'), ['Absent Amulet', 'Absent Amulet: 2 prefixes, 2 suffixes']);
  // Every kind of base but a jewel has its list, and the choice of another kind of base does not stay.
  for (const id of Object.keys(E.BASES)) { const b = E.BASES[id]; at.value = id; kindSel.value = 'Penumbra Ring'; showKinds(); if (b.name === 'Ring') continue; assert.deepEqual([list().length > 1, row.style.display, kindSel.value], b.jewel ? [false, 'none', ''] : [true, '', ''], b.name); if (!b.jewel) assert.equal(list()[0][1].startsWith('Any '), true); }
  at.value = Object.keys(E.BASES).find(k => E.BASES[k].name === 'Bow'); showKinds(); assert.equal(list()[0][1], 'Any bow');
  // The row is in the page, next to the base.
  assert.match(html, /<select id="base"><\/select>\s*<\/div>\s*<label id="kindrow" class="ilvlrow" style="display:none"[^>]*>Which one <select id="basekind"/);
});

test('the list of the game\'s bases: every kind of the planner has some, no name twice, and none that a player can\'t craft on', () => {
  const E = page(), kinds = Object.values(E.BASES).filter(b => !b.jewel).map(b => b.name).sort(); assert.deepEqual(Object.keys(BASE_ITEMS).sort(), kinds);
  for (const [kind, list] of Object.entries(BASE_ITEMS)) { assert.ok(list.length); assert.equal(new Set(list.map(x => x[0])).size, list.length, kind); for (const [name, level, line] of list) { assert.match(name, /^[A-Z][A-Za-z' -]+$/); assert.ok(Number.isInteger(level) && level >= 0 && level <= 82, name); assert.ok(line === undefined || line.length > 3); assert.doesNotMatch(name, /^Rune(mastered|forged) /); } }
  // Those that hold another number are all in it, and their own line says the number.
  for (const [name, t] of Object.entries(E.CLIENT_FACTS.baseTypes)) { const x = Object.values(BASE_ITEMS).flat().find(x => x[0] === name); assert.ok(x, name); for (const side of ['prefix', 'suffix']) if (t[side]) assert.ok(new RegExp(`\\${t[side] > 0 ? '+' : ''}${t[side]} ${side} modifiers? allowed`, 'i').test(x[2]), `${name}: ${x[2]}`); }
});
