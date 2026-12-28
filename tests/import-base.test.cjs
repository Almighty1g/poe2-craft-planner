'use strict';
// The base that a pasted item belongs to comes from its text, never from what is chosen on the page: read against another base, a good
// modifier looks like one that the planner does not know, and the plan would go around it.
const test = require('node:test'), assert = require('node:assert/strict');
const {page, inPage, baseNamed, plain, html} = require('./support/page-kit.cjs'), {REAL} = require('./support/item-text.cjs');
// (chosen: the base that is chosen on the page; kind: which base of that class, where the page has a choice.)
const setup = (chosen, kind = '') => { const E = page(), at = {value: baseNamed(E, chosen).id || Object.keys(E.BASES).find(k => E.BASES[k].name === chosen)};
  const importBase = inPage(E, 'function importBase', '$("#pasteimport").addEventListener', 'importBase', {baseSel: at, kindSel: {value: kind}, readBases: E.context.V.readBases, readBaseType: E.context.V.readBaseType});
  return {E, at, of: text => { const got = plain(importBase(E.context.V.readItem(text))); return got.stop ? got : {base: E.BASES[got.id].name, jewel: got.jewel, ...(got.kind ? {kind: got.kind} : {})}; }}; };

test('an amulet is read as an amulet, whatever base is chosen', () => {
  for (const chosen of ['Ring', 'Amulet', 'Bow', 'Ruby']) {
    assert.deepEqual(setup(chosen).of(REAL.amulet), {base: 'Amulet', jewel: false}, chosen); assert.deepEqual(setup(chosen).of(REAL.ring), {base: 'Ring', jewel: false}, chosen);
  }
  assert.deepEqual(setup('Ring').of(REAL.maul), {base: 'Two Hand Mace', jewel: false}); assert.deepEqual(setup('Ring').of(REAL.vest), {base: 'Body Armour (DEX)', jewel: false});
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
  assert.deepEqual(setup('Ring', 'Penumbra Ring').of(REAL.ring), {base: 'Ring', jewel: false}); assert.deepEqual(setup('Ring').of(REAL.ring.replace('Gold Ring', 'Breach Ring')), {base: 'Ring', jewel: false, kind: 'Breach Ring'});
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
  assert.deepEqual(setup('Ring').of(REAL.maul + '\n+1 Suffix Modifier allowed (rune)'), {base: 'Two Hand Mace', jewel: false});
});

test('"Which one": the list under the base has the bases of that class that hold another number, with what each holds; other classes have no such list', () => {
  const E = page(), made = [], row = {style: {}}, kindSel = {value: '', innerHTML: '', options: [], appendChild(o) { this.options.push(o); }, addEventListener() {}};
  Object.defineProperty(kindSel, 'innerHTML', {set() { this.options = []; }, get() { return ''; }});
  const at = {value: Object.keys(E.BASES).find(k => E.BASES[k].name === 'Ring')}, env = {baseSel: at, mode: 'custom', warn: {}, $: sel => sel === '#basekind' ? kindSel : sel === '#kindrow' ? row : {}, document: {createElement: () => { const o = {}; made.push(o); return o; }}};
  const showKinds = inPage(E, "const kindSel=$(\"#basekind\");", '// The base dropdown shows jewels', 'showKinds', env), list = () => plain(kindSel.options.map(o => [o.value, o.textContent]));
  showKinds(); assert.deepEqual(list(), [['', 'Any other ring: 3 prefixes, 3 suffixes'], ['Breach Ring', 'Breach Ring: 3 prefixes, 3 suffixes, up to 40% quality'], ['Dusk Ring', 'Dusk Ring: 4 prefixes, 2 suffixes'], ['Gloam Ring', 'Gloam Ring: 2 prefixes, 4 suffixes'], ['Penumbra Ring', 'Penumbra Ring: 5 prefixes, 1 suffix'], ['Refined Breach Ring', 'Refined Breach Ring: 3 prefixes, 3 suffixes, up to 45% quality'], ['Tenebrous Ring', 'Tenebrous Ring: 1 prefix, 5 suffixes']]);
  assert.equal(row.style.display, ''); assert.equal(kindSel.value, '');
  // The choice stays while the base does; another base has other names, so it is a plain one again.
  kindSel.value = 'Penumbra Ring'; showKinds(); assert.equal(kindSel.value, 'Penumbra Ring');
  at.value = Object.keys(E.BASES).find(k => E.BASES[k].name === 'Amulet'); showKinds(); assert.equal(kindSel.value, ''); assert.equal(list().length, 10); assert.deepEqual(list().find(x => x[0] === 'Absent Amulet'), ['Absent Amulet', 'Absent Amulet: 2 prefixes, 2 suffixes']);
  // A bow has two bases with more quality, where no catalyst works, and none with other limits; gloves and jewels have none at all: no list.
  for (const name of ['Bow', 'Gloves (STR)', 'Ruby']) { at.value = Object.keys(E.BASES).find(k => E.BASES[k].name === name); kindSel.value = 'Penumbra Ring'; showKinds(); assert.deepEqual([list().length, row.style.display, kindSel.value], [0, 'none', ''], name); }
  // The row is in the page, next to the base.
  assert.match(html, /<select id="base"><\/select>\s*<\/div>\s*<label id="kindrow" class="ilvlrow" style="display:none"[^>]*>Which one <select id="basekind"/);
});
