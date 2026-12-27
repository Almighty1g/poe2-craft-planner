'use strict';
// The base that a pasted item belongs to comes from its text, never from what is chosen on the page: read against another base, a good
// modifier looks like one that the planner does not know, and the plan would go around it.
const test = require('node:test'), assert = require('node:assert/strict');
const {page, inPage, baseNamed, plain} = require('./support/page-kit.cjs'), {REAL} = require('./support/item-text.cjs');
const setup = chosen => { const E = page(), at = {value: baseNamed(E, chosen).id || Object.keys(E.BASES).find(k => E.BASES[k].name === chosen)};
  const importBase = inPage(E, 'function importBase', '$("#pasteimport").addEventListener', 'importBase', {baseSel: at, readBases: E.context.V.readBases});
  return {E, at, of: text => { const got = plain(importBase(E.context.V.readItem(text), text)); return got.stop ? got : {base: E.BASES[got.id].name, jewel: got.jewel}; }}; };

test('an amulet is read as an amulet, whatever base is chosen', () => {
  for (const chosen of ['Ring', 'Amulet', 'Bow', 'Ruby']) {
    assert.deepEqual(setup(chosen).of(REAL.amulet), {base: 'Amulet', jewel: false}, chosen); assert.deepEqual(setup(chosen).of(REAL.ring), {base: 'Ring', jewel: false}, chosen);
  }
  assert.deepEqual(setup('Ring').of(REAL.maul), {base: 'Two Hand Mace', jewel: false}); assert.deepEqual(setup('Ring').of(REAL.vest), {base: 'Body Armour (DEX)', jewel: false});
});

test('lines without an item class go by the page', () => {
  assert.deepEqual(setup('Bow').of('+135 to maximum Life'), {base: 'Bow', jewel: false});
});

test('nothing is guessed: an unclear kind, an unknown class and a base with other limits stop', () => {
  assert.match(setup('Ring').of(REAL.wand.replace('Bone Wand', 'Unheard-of Wand')).stop, /doesn't say which kind of wands/);
  assert.match(setup('Ring').of(REAL.ring.replace('Item Class: Rings', 'Item Class: Waystones')).stop, /no mods for this kind of item/);
  const penumbra = REAL.ring.replace('Gold Ring', 'Penumbra Ring').replace(/15\(6-15\)% increased Rarity of Items found/, '+2 Prefix Modifiers allowed\n-2 Suffix Modifiers allowed');
  assert.notEqual(penumbra, REAL.ring); assert.match(setup('Ring').of(penumbra).stop, /^Penumbra Ring: this base allows another number/); assert.match(setup('Ring').of(penumbra.replace(/\n/g, '\r\n')).stop, /Penumbra/);
  // A rune's own line, "+1 Suffix Modifier allowed", is not the base's.
  assert.deepEqual(setup('Ring').of(REAL.maul + '\n+1 Suffix Modifier allowed (rune)'), {base: 'Two Hand Mace', jewel: false});
});
