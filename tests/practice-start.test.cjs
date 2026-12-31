'use strict';
// Where a practice session begins (renderer/practice.js): a bare base, an item copied in the game, or the item a planned craft starts
// from; and what the page is given to show.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const {MARKETS} = require('./support/markets.cjs');
const {prng, pick} = require('./support/random-crafts.cjs');
const {itemText, bareText, REAL} = require('./support/item-text.cjs');
const {plain, cut, page, priced, baseNamed, modNamed, craft} = require('./support/page-kit.cjs');

const SHIFT = Number(process.env.POE2_CHECK_SEED || 0) * 1000003;
const E = priced({...MARKETS.LIVE_LIKE}), idOf = name => Object.keys(E.BASES).find(k => E.BASES[k].name === name);

test('a session on a bare base: Normal, of the level asked for, with every tool of that base and both runes where it takes one', () => {
  const {C, vals} = E.practiceCraft({base: idOf('Body Armour (STR)'), itemLevel: 75, basePrice: 2}), P = E.practiceStart(C, {seed: 1, vals}), view = E.practiceView(C, P);
  assert.deepEqual(plain({base: view.base, itemLevel: view.itemLevel, rarity: view.rarity, mods: view.mods, runes: view.runes, finished: view.finished, steps: view.steps}), {base: 'Body Armour (STR)', itemLevel: 75, rarity: 'normal', mods: [], runes: [], finished: null, steps: 0});
  const {tools} = E.practiceActions(C, P), names = tools.map(t => t.name);
  for (const name of ['Orb of Transmutation', 'Orb of Alchemy', 'Fracturing Orb', 'Start over on a fresh base', 'Reveal at the Well of Souls', 'Reforge at the Reforging Bench', 'Preserved Rib', 'Scarlet Hide', "Serle's Triumph in a new socket (Artificer's Orb)", "Astrid's Creativity in a new socket (Artificer's Orb)"]) assert.ok(names.includes(name), name);
  assert.equal(new Set(tools.map(t => t.id)).size, tools.length); assert.ok(tools.every(t => typeof t.group === 'string' && t.group.length));
  assert.equal(tools.find(t => t.name === 'Start over on a fresh base').price, 2);
  // A ring takes no rune and has its catalysts; a base of a kind of its own holds what its own lines say.
  const ring = E.practiceCraft({base: idOf('Ring'), itemLevel: 82}), ringTools = E.practiceActions(ring.C, E.practiceStart(ring.C, {seed: 1})).tools.map(t => t.name);
  assert.ok(!ringTools.some(n => /socket/.test(n))); assert.equal(ringTools.filter(n => / Catalyst$/.test(n)).length, 13); assert.ok(!ringTools.includes('Start over on a fresh base'), 'no price for a base: no starting over');
  const pen = E.practiceCraft({base: idOf('Ring'), itemLevel: 82, baseType: 'Penumbra Ring'}); let P5 = E.practiceStart(pen.C, {seed: 3}); assert.equal(E.practiceView(pen.C, P5).baseType, 'Penumbra Ring');
  P5 = E.practiceDo(pen.C, P5, {tool: 'orb:alch'}).P; for (let k = 0; k < 4; k++) { const got = E.practiceDo(pen.C, P5, {tool: 'orb:exalt'}); if (!got.refused) P5 = got.P; }
  assert.ok(P5.item.mods.filter(m => m.type === 'suffix').length <= 1 && P5.item.mods.filter(m => m.type === 'prefix').length <= 5 && P5.item.mods.length === 6);
  assert.throws(() => E.practiceCraft({base: 'no such base'}), /no such base/);
});

test('an item copied in the game is read with its tiers and its own numbers, and practice starts from exactly that item', () => {
  // The owner's ring: two fractured mods (one of a Bloodvial), a crafted one, a desecrated one, quality.
  const read = E.practiceRead(REAL.ring); assert.equal(read.ok, true); assert.equal(read.name, 'Ring'); assert.equal(read.itemLevel, 80); assert.equal(read.item.rarity, 'rare'); assert.equal(read.baseType, null);
  const ring = E.BASES[read.base], named = x => ring.mods.find(m => m.id === x.id).tiers[x.ti].val, by = text => read.item.mods.find(x => !x.unknown && named(x).includes(text));
  assert.deepEqual(plain(by('to maximum Mana').vals), [107]); assert.deepEqual(plain(by('Elemental Resistances').vals), [23]); assert.equal(by('Elemental Resistances').fractured, true); assert.equal(by('increased maximum Mana').crafted, true);
  assert.equal(read.item.mods.filter(x => x.fractured).length, 2); assert.equal(read.item.mods.filter(x => x.des || ring.mods.find(m => m.id === x.id).des).length, 1);
  assert.deepEqual(plain(read.notes), ["The item's quality is left out: nobody knows what another step does to quality."]);
  const {C, vals} = E.practiceCraft(read), P = E.practiceStart(C, {seed: 4, vals}), view = E.practiceView(C, P);
  assert.equal(view.mods.length, read.item.mods.length); assert.equal(view.quality, null); assert.equal(view.itemLevel, 80);
  // The lines read as in the game: the roll, without the range.
  for (const line of ['+107 to maximum Mana', '6% increased maximum Mana', 'Enemies in your Storms have -23% to all Elemental Resistances', '18% increased Rarity of Items found']) assert.ok(view.mods.some(m => m.text === line), line);
  assert.equal(view.mods.find(m => m.text === '+107 to maximum Mana').tier, 'T4'); assert.equal(view.mods.find(m => m.text === '6% increased maximum Mana').crafted, true);
  // What can be done to it is what the rules say of such an item: it has fractured mods, so it takes no Fracturing Orb and no Forgemark.
  const acts = E.practiceActions(C, P).tools; assert.equal(acts.find(t => t.id === 'orb:fracture').can, false); assert.equal(acts.find(t => t.id === 'mark:Auric Gold').can, false); assert.equal(acts.find(t => t.id === 'orb:annul').can, true);
  // The Penumbra Ring: its base is read from its name, with two numbers on one line.
  const pen = E.practiceRead(REAL.penumbra); assert.equal(pen.baseType, 'Penumbra Ring'); assert.ok(pen.item.mods.some(x => String(x.vals) === '4,68')); const made = E.practiceCraft(pen); assert.equal(made.C.baseType, 'Penumbra Ring');
  assert.equal(E.practiceStart(made.C, {seed: 1, vals: made.vals}).item.mods.filter(m => m.type === 'prefix').length, 5);
  // A mod that the planner does not know keeps its place, and is said.
  const odd = E.practiceRead(REAL.strange); assert.equal(odd.ok, true); assert.equal(odd.item.mods.filter(x => x.unknown).length, 1); assert.ok(odd.notes.some(n => /a mod that the planner doesn't know/.test(n)));
  const strange = E.practiceCraft(odd), S = E.practiceStart(strange.C, {seed: 1, vals: strange.vals}); assert.ok(E.practiceView(strange.C, S).mods.some(m => /Umbral Resistances/.test(m.text) && m.fractured));
  // Runes that are in the item count: a wand with Astrid's Creativity.
  const wand = E.practiceRead(REAL.wand); assert.equal(wand.ok, true); assert.deepEqual(plain(wand.item.runes), ['astrids']); assert.deepEqual(plain(E.practiceStart(E.practiceCraft(wand).C, {seed: 1}).item.runes), ['astrids']);
});

test('items written out as the game copies them come back as the same items, numbers and all', () => {
  const R = prng(2718 + SHIFT); let items = 0, numbers = 0;
  for (const name of ['Ring', 'Amulet', 'Body Armour (STR)', 'Two Hand Mace', 'Ruby', 'Gloves (DEX/INT)', 'Bow']) {
    const id = idOf(name), base = E.BASES[id], {C} = E.practiceCraft({base: id, itemLevel: 82, basePrice: 1});
    for (let walk = 0; walk < 12; walk++) {
      let P = E.practiceStart(C, {seed: Math.floor(R() * 1e9)});
      for (let step = 0; step < 6; step++) { const can = E.practiceActions(C, P).tools.filter(t => t.can && !['quality', 'restart', 'mark', 'desecrate', 'socket'].includes(t.kind)); if (!can.length) break; const got = E.practiceDo(C, P, {tool: pick(R, can).id}); if (!got.refused) P = got.P; }
      if (P.item.rarity === 'normal') continue;
      const text = itemText(base, P.item, 82, R), read = E.practiceRead(text, {base: id}); assert.equal(read.ok, true, `${name}: ${read.problem}\n${text}`); items++;
      const key = x => `${x.id}|${x.ti}|${!!x.crafted}|${!!x.fractured}`; assert.deepEqual(plain(read.item.mods.map(key).sort()), plain(P.item.mods.map(m => key({id: m.id, ti: m.ti, crafted: m.crafted, fractured: m.fractured})).sort()), name);
      assert.equal(read.item.rarity, P.item.rarity);
      // The numbers are those of the text (the text has its own rolls), within the tier's range; and a session from the item shows them.
      const again = E.practiceCraft(read), Q = E.practiceStart(again.C, {seed: 1, vals: again.vals}), lines = E.practiceView(again.C, Q).mods;
      for (const x of read.item.mods) { const {slots} = E.practiceSlots(base.mods.find(m => m.id === x.id).tiers[x.ti].val); if (!slots.length) continue; assert.equal((x.vals || []).length, slots.length, `${name}: ${base.mods.find(m => m.id === x.id).name}`); x.vals.forEach((v, k) => assert.ok(v >= slots[k].lo && v <= slots[k].hi)); numbers += slots.length;
        assert.deepEqual(plain(Q.item.mods.find(m => m.id === x.id).vals), plain(x.vals)); }
      for (const l of lines) assert.ok(!/–|\(\d/.test(l.text.replace(/\(\w+\)/g, '')) || /Small Passive|Notable/.test(l.text), l.text);
    }
  }
  assert.ok(items > 50 && numbers > 150, `${items} items, ${numbers} numbers`);
});

test('what can\'t be practised on is said in a sentence, and never guessed at', () => {
  const says = (text, re, opts) => { const r = E.practiceRead(text, opts); assert.equal(r.ok, false); assert.match(r.problem, re); assert.ok(/^[A-Z].*\.$/.test(r.problem) && r.problem.length < 200); assert.equal(r.item, undefined); return r; };
  says('hello', /doesn't look like an item copied from the game/); says('x'.repeat(30000), /too long/);
  says(REAL.staff, /That text has no tiers in it\. Point at the item in the game, press Ctrl\+C and paste again\./);
  says(bareText(REAL.ring), /no tiers in it/);
  says(REAL.ring.replace('Rarity: Rare', 'Rarity: Unique'), /This item is Unique\. Practice is for Normal, Magic and Rare items\./);
  says(REAL.ring.replace('Item Level: 80', 'Item Level: 80\n--------\nCorrupted'), /This item is corrupted\. Nothing can change it any more\./);
  says(REAL.ring.replace(/Item Level: 80\n--------\n/, ''), /no item level/);
  says(REAL.ring.replace('Item Class: Rings', 'Item Class: Tinctures'), /doesn't know this kind of item/);
  // An unrevealed mod and a mark are settled in the game first.
  const ring = baseNamed(E, 'Ring'), life = E.sMod(modNamed(ring, '+# to maximum Life'), 2), hidden = E.context.desUnrevealed('suffix', null, 0), mark = E.context.forgeMark(E.sMod(modNamed(ring, '+#% to Fire Resistance'), 2), 'greater');
  says(itemText(ring, {rarity: 'rare', mods: [life, hidden]}, 82), /Reveal the desecrated mod in the game first/); says(itemText(ring, {rarity: 'rare', mods: [life, mark]}, 82), /Reforge the item in the game first/);
  // A wand whose name does not say which kind it is: the kinds to choose from, and with one chosen it is read.
  const wand = baseNamed(E, 'Wand'), text = itemText(wand, {rarity: 'magic', mods: [E.sMod(wand.mods.find(m => !m.des && m.tiers[0].weight > 0), 0)]}, 82).replace(/Attuned Wand/g, 'Strange Wand'), open = says(text, /Which kind of item is this\?/);
  assert.ok(open.bases.length > 1 && open.bases.every(b => /Wand/.test(b.name))); assert.equal(E.practiceRead(text, {base: open.bases[0].id}).ok, true);
});

test('with a plan, practice starts from the item that the craft starts from, with the player\'s own numbers where the page has them', () => {
  // Finish My Item: the owner's ring, with its Mana wanted one tier better.
  const read = E.practiceRead(REAL.ring), ring = E.BASES[read.base], keep = read.item.mods.filter(x => !x.unknown).map(x => Object.assign(x.des ? E.flattenBone(ring.mods.find(m => m.id === x.id), x.ti) : E.flatten(ring.mods.find(m => m.id === x.id), x.ti), x.crafted ? {crafted: true} : {}, x.fractured ? {fractured: true} : {}));
  const mana = keep.find(m => /to maximum Mana/.test(m.name)), C = craft(E, ring, {keep: keep.filter(m => m !== mana), remove: [mana], want: [E.flatten(ring.mods.find(m => m.id === mana.id), 2)], level: 80, rarity: 'rare', leftovers: true, startPrice: 300});
  const plan = E.context.V.planForPage(C, {trials: 0}).plan; assert.ok(plan.ok, plan.reason); const PL = E.practicePlan(plan), vals = Object.fromEntries(read.item.mods.filter(x => x.vals).map(x => [x.id, x.vals]));
  const P = E.practiceStart(PL.C, {seed: 2, vals}), view = E.practiceView(PL.C, P, PL);
  assert.deepEqual(plain(P.item.mods.map(m => [m.id, m.ti]).sort()), plain(E.craftStart(PL.C).mods.map(m => [m.id, m.ti]).sort())); assert.ok(view.mods.some(m => m.text === '+107 to maximum Mana' && !m.wanted)); assert.ok(view.mods.filter(m => m.wanted).length >= 4);
  assert.equal(view.finished, false); assert.equal(E.practiceResult(PL.C, PL, P).average, plan.expected);
  const g = E.practiceGuide(PL.C, PL, P); assert.ok(g.step && g.toGo === plan.expected, JSON.stringify(g).slice(0, 200));
  // An item of the caller's own in place of the craft's start: as the plan's own "next step for a pasted item" takes one.
  const other = E.practiceStart(PL.C, {seed: 2, item: {rarity: 'rare', runes: [], mods: read.item.mods.filter(x => x.id !== mana.id)}}); assert.equal(other.item.mods.length, P.item.mods.length - 1);
  assert.throws(() => E.practiceStart(PL.C, {item: {rarity: 'magic', runes: [], mods: read.item.mods}}), /not an item this base can be/);
});

// docs/practice-engine.md has a worked example of a page that uses the engine. It is run here as it stands, so that it stays true.
test('the worked example of docs/practice-engine.md runs as written', async () => {
  const doc = fs.readFileSync(path.join(__dirname, '../docs/practice-engine.md'), 'utf8'), from = doc.indexOf('## A worked example'), block = /```js\n([\s\S]*?)```/.exec(doc.slice(from));
  assert.ok(from > 0 && block, 'the example is there');
  const X = page(), {setPrices} = require('./support/fixed-prices.cjs'); setPrices(X, MARKETS.LIVE_LIKE); X.PRICES.basePrice = 5;
  const code = cut('// Works the order out in a background worker', '// One search, shown when it is done.'); Object.assign(X.context, {Worker: undefined, setTimeout}); vm.runInContext(code + ';globalThis.solveCraft=solveCraft;', X.context);
  const said = []; Object.assign(X.context, {show: (...list) => said.push(plain(list))});
  await vm.runInContext(`(async()=>{${block[1]}})()`, X.context);
  assert.ok(said.length >= 8, `${said.length} things shown`); assert.ok(said.some(x => /Orb of Transmutation/.test(JSON.stringify(x)))); assert.ok(said.some(x => JSON.stringify(x).includes('Stop when every mod you want is on')));
  // Every function that the document names is one that the engine has.
  for (const [, name] of doc.matchAll(/`(practice[A-Z][A-Za-z]*)\(/g)) assert.equal(typeof vm.runInContext(`typeof ${name}==="function"?${name}:undefined`, X.context), 'function', name);
});

test('a fixed number grows with quality as it does in the game: the owner\'s amulet, +3 Spell Skills at 40% reads +4, and the maximum quality mod does not grow', () => {
  const {C, vals} = E.practiceCraft(E.practiceRead(REAL.amulet, {})), lines = P => E.practiceView(C, P).mods.map(m => m.text); let P = E.practiceStart(C, {seed: 1, vals}); const was = lines(P);
  const {P: done} = E.practiceDo(C, P, {tool: 'cat:Sibilant Catalyst'}), now = lines(done); assert.ok(now.includes('+4 to Level of all Spell Skills') && now.includes('64% increased Spell Damage') && now.includes('+20% to Maximum Quality'), now.join(' | ')); assert.deepEqual(plain(lines(E.practiceUndo(done).P)), plain(was));
});
