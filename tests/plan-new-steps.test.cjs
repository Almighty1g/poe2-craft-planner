'use strict';
// The newest crafting steps as the player reads them: one full plan per kind of step, its cards, its notes on what is not
// confirmed in game, and a shopping list that adds up to the plan's cost.
const test = require('node:test'), assert = require('node:assert/strict');
const {text, plain, page, inPage, priced, baseNamed, modNamed, craft, answer, lowest, CRAFTS, html} = require('./support/page-kit.cjs');
const {prng, pick, randomStart} = require('./support/random-crafts.cjs');
const {setPrices} = require('./support/fixed-prices.cjs');
const {MARKETS} = require('./support/markets.cjs');
// POE2_CHECK_SEED=n runs the random crafts on other ones (used for the verification rounds).
const SHIFT = Number(process.env.POE2_CHECK_SEED || 0) * 1000003;

const near = (a, b, what) => assert.ok(Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(b)), `${what}: ${a} against ${b}`);
// The cards of a plan as a player reads them, one text each.
const read = (V, view, options) => V.planViewHTML(view, options).split('<div class="step">').slice(1).map(h => text(h.split('<p class="legend" style="margin-top:10px">')[0]));
// What holds for every plan, whatever is in it. Returns its cards.
function checkAnswer({E, C, basePrice, startPrice, finish}, view, what) {
  const V = E.context.V, {plan} = view, options = {basePrice, startPrice, finish}, cards = V.planCards(plan), shown = read(V, view, options), list = V.planShoppingHTML(plan, basePrice, startPrice);
  assert.equal(shown.length, cards.length); assert.doesNotMatch(V.planViewHTML(view, options) + list, /NaN|undefined|Infinity|\[object/, what);
  // The list adds up to the plan's cost: the plan's own count of every tool at the prices of this test, and as printed.
  const cost = name => name === 'a fresh base' ? basePrice : name === 'another item like the starting one' ? startPrice : name === 'Exalted Orb' ? 1 : E.ledgerPrice({[V.pricedTools().get(name)]: 1});
  near(Object.entries(plan.expectedCounts).reduce((sum, [name, n]) => sum + n * cost(name), 0), plan.expected, `${what}: the list and the plan`);
  const total = text(list).match(/(?:Together with the bases|In all): ≈ ([\d,.]+ ex) on average, the same as the plan's cost/), head = text(V.planViewHTML(view, options)).match(/^Cheapest plan for this craft ([\d,.]+ ex) average cost/);
  assert.ok(total && head, `${what}: ${text(list).slice(-400)}`); assert.equal(total[1], head[1], what);
  for (const [name, n] of Object.entries(plan.expectedCounts)) if (!/^a(nother)? /.test(name)) assert.ok(text(list).includes(name), `${what}: ${name} (${n}) is in the list`);
  // Every step that rests on something says so on its card and in the copied text; no other card does.
  const steps = [...plan.steps].filter(s => !s.done && s.step && !s.position.dead);
  cards.forEach((c, i) => {
    const codes = [...new Set(c.items.flatMap(s => s.unconfirmed || []))];
    assert.equal((shown[i].match(/⚠ Not confirmed in game: /g) || []).length, codes.length, `${what}: card ${i + 1} (${codes})`);
  });
  const notes = cards.reduce((n, c) => n + c.unsure.length, 0);
  assert.equal((V.planText(plan, 'x').match(/^ {3}Not confirmed in game: /gm) || []).length, notes, `${what}: the copied steps say it too`);
  assert.equal(notes > 0, /⚠ Not confirmed in game: \d+ of the \d+ cards below/.test(text(V.planViewHTML(view, options))), what);
  // Every note of the plan stands under the cards, each on a line of its own.
  assert.equal((V.planViewHTML(view, options).split('<ul class="legend notes">')[1].match(/<li>/g) || []).length, plan.caveats.length, what);
  // Two listed items that need different steps never read the same.
  const short = V.pvShort(plan), said = new Map();
  for (const s of steps) {
    const reads = `${V.pvItem({position: s.position})} | ${V.pvExtras(s.position, true, short.get(s.id))} | ${V.pvLevels([s.position])}`;
    assert.ok(!said.has(reads) || said.get(reads) === s.step, `${what}: "${reads}" calls for "${s.step}" and for "${said.get(reads)}"`); said.set(reads, s.step);
  }
  return shown;
}
const made = {};      // each full plan is worked out once
const solved = name => made[name] || (made[name] = (() => { const x = CRAFTS[name](), view = answer(x.E, x.C); assert.equal(view.plan.ok, true, name); return {...x, view, V: x.E.context.V, cards: checkAnswer(x, view, name), list: text(x.E.context.V.planShoppingHTML(view.plan, x.basePrice, x.startPrice))}; })());

test('an essence above the item\'s level: planned, marked on its card, and gone when the box is not ticked', () => {
  const {E, C, view, cards} = solved('an essence above the item\'s level');
  const card = cards.find(c => /Use Essence of the Body 9\.1 ex/.test(c));
  assert.match(card, /⚠ Not confirmed in game: that Essence of the Body works on an item whose level is too low for its mod\. One player saw a Greater Essence do that in patch 0\.5\. To plan without it, untick “Allow essences above my item's level”\./);
  assert.equal(cards.filter(c => /Not confirmed/.test(c)).length, 1, 'the Orb of Transmutation and the fresh base rest on nothing');
  near(view.plan.expected, 9.639925925925926, 'the review document\'s worked example');
  const none = E.solverForPage(Object.assign(C, {essencesBelowLevel: false}), {trials: 0}); assert.equal(none.plan.ok, false);
});

test('a rune is a card of its own: the orb, the rune, what it is for; it is on the item afterwards and in the list', () => {
  const {view, cards, list} = solved('a rune in a new socket');
  const socket = cards.filter(c => /Use Artificer's Orb to add a socket, then put Serle's Triumph in it 175 ex/.test(c));
  assert.equal(socket.length, 2, 'with either of the two suffixes that can come first');
  for (const c of socket) { assert.match(c, /The item can then hold one more suffix\. The rune stays in for good\. Players say you can wear only one item with it\. If your item has a free socket, leave out the Artificer's Orb\./); assert.doesNotMatch(c, /socketed/); }
  assert.ok(cards.some(c => /; Serle's Triumph socketed Also on it: nothing else\. Use Exalted Orb with Omen of Dextral Exaltation/.test(c)), 'the same item with the rune in it reads differently');
  assert.match(list, /×8 🔩 Artificer's Orb ≈ 7\.1 ex/); assert.match(list, /×8 🔷 Serle's Triumph ≈ 1,392 ex/);
  near(view.plan.expectedCounts["Serle's Triumph"], 7.5625, 'runes per finished pair of gloves');
});

test('both runes in one item: the second one says that nobody has confirmed it', () => {
  const E = priced({'Orb of Transmutation': 0.3, 'Orb of Alchemy': 1, 'Exalted Orb': 1, 'Omen of Dextral Exaltation': 1, "Serle's Triumph": 20, "Astrid's Creativity": 30, "Artificer's Orb": 1, 'Perfect Essence of the Body': 2, 'Perfect Essence of Seeking': 2, 'Omen of Sinistral Crystallisation': 1, 'Omen of Dextral Crystallisation': 1}), body = baseNamed(E, 'Body Armour (STR)');
  const low = n => lowest(E, modNamed(body, n)), keep = ['+#% to Fire Resistance', '+#% to Cold Resistance', '+# to Strength'].map(low), want = ['#% increased maximum Life', 'Hits against you have #% reduced Critical Damage Bonus'].map(low);
  const x = {E, C: craft(E, body, {keep, want, rarity: 'rare', leftovers: true, startPrice: 10}), startPrice: 10, finish: true}, view = answer(E, x.C), cards = checkAnswer(x, view, 'both runes');
  const second = cards.find(c => /; (Serle's Triumph|Astrid's Creativity) socketed/.test(c) && /to add a socket/.test(c));
  assert.match(second, /⚠ Not confirmed in game: that one item can hold both Serle's Triumph and Astrid's Creativity\./);
  assert.ok(cards.some(c => /then put Astrid's Creativity in it .* The item can then hold a second crafted mod, the kind essences give\./.test(c)));
  assert.ok(cards.some(c => /Serle's Triumph and Astrid's Creativity socketed/.test(c)));
});

test('Omen of Whittling: the card says which mod goes and why, and a card with another step is told apart by the level', () => {
  const {cards, view, V} = solved('Omen of Whittling');
  const omen = cards.find(c => /Use Chaos Orb with Omen of Whittling 3,162 ex/.test(c)), again = cards.find(c => /Start over/.test(c));
  assert.match(omen, /The omen makes the orb take the mod with the lowest level\. Here that is the one mod you don't want: its level is below 75, and your mods that could go are all level 75 or higher\./);
  assert.match(omen, /hold the orb over the item and the game marks the mod that will go\. If it marks one of yours, stop\./);
  assert.match(omen, /\(marked to remove, mod level below 75\), or 1 other suffix \(mod level below 75\)/); assert.match(again, /1 other suffix \(mod level 75 or higher\)/);
  assert.match(text(V.planViewHTML(view, {startPrice: 5000, finish: true})), /Mod levels: some cards go by the level of a mod\. The tier lists above show it as “ilvl”\./); assert.match(html, /\$\{t\.val\} · ilvl \$\{t\.ilvl\}/);
  // One kind of item on the card: the mod is named. (The first step of the same craft.)
  const first = V.planCards({...view.plan, steps: [view.plan.steps[0]]})[0];
  assert.match(V.pvWhy(first), /Here that is “\+#% to Lightning Resistance”: its level is below 60, and your mods that could go are all level 60 or higher\./);
  // With every mod of yours fractured there is nothing else the orb could take.
  const p = view.plan.steps[0].position, alone = {...first, position: {...p, fractured: p.on}}; assert.match(V.pvWhy(alone), /it is the only one that can go\./);
});

test('Omen of Whittling that was not worked out: the answer says so at the top, with the lowest it could cost and a longer search', () => {
  const {V, view} = solved('Omen of Whittling'), say = (plan, longer) => text(V.planViewHTML({...view, plan: {...view.plan, ...plan}}, {startPrice: 5000, finish: true, longer}));
  const cut = say({whittling: {searched: false, atBest: 87047, tooLarge: true}}, true);
  assert.match(cut, /⚠ Omen of Whittling wasn't tried: this craft needs more time for that\. The omen could make it cheaper, but not below 87,047 ex\./); assert.match(cut, /Search longer/);
  assert.match(say({converged: false, whittling: {searched: true, narrow: true, atBest: 87047}}, true), /⚠ Stopped early: this plan works, but a cheaper one may exist, though not below 87,047 ex\./);
  assert.match(say({converged: false}), /a much cheaper one may exist/); assert.doesNotMatch(say({converged: false}), /Search longer/, 'only where the page can');
  assert.doesNotMatch(say({}, true), /wasn't tried|Stopped early|Search longer/);
  for (const [plan, name] of [[{marksPerItem: 0}, 'Forgemarks'], [{abyss: false}, 'Essence of the Abyss'], [{runesDropped: true}, 'runes']]) assert.match(say(plan), new RegExp(`⚠ Left out: ${name}\\. With that this craft is too big`));
});

test('a step before the reveal: the card says to leave the desecrated mod alone, what it could cost, and that nobody has confirmed it', () => {
  const {cards, view, V} = solved('a step before the reveal'), early = cards.filter(c => /Don't reveal the desecrated mod yet\./.test(c)), at = about => early.filter(c => about.test(c)); assert.equal(early.length, 4);
  for (const c of at(/Use Diluted Liquid Ire/)) assert.match(c, /Don't reveal the desecrated mod yet\. This can take it away, and then the reveal would have been wasted\. .*⚠ Not confirmed in game: that this works before the desecrated mod is revealed, and that it can take that mod too\. One player saw an essence do that\./);
  for (const c of at(/Use Exalted Orb/)) assert.match(c, /Don't reveal the desecrated mod yet\. If this goes wrong, the reveal would have been wasted\. .*⚠ Not confirmed in game: that this works before the desecrated mod is revealed\. So far there is only one player's report, of an essence\./);
  assert.equal(at(/Use Diluted Liquid Ire/).length, 2); assert.equal(at(/Use Exalted Orb/).length, 2); assert.ok(early.every(c => /an unrevealed desecrated mod/.test(c)));
  for (const c of cards) if (/Reveal at the Well of Souls/.test(c)) assert.doesNotMatch(c, /Don't reveal/);
  // Next to it the reason that the step has of its own stays.
  const s = plain(view.plan.steps.find(s => (s.unconfirmed || []).includes('before_reveal'))), socket = V.planCards({...view.plan, steps: [{...s, kind: 'socket', step: 'x', ledger: {"rune:Serle's Triumph": 1}}]})[0]; assert.match(V.pvWhy(socket), /^Don't reveal .* The item can then hold one more suffix\./);
});

test('Essence of the Abyss: a card that puts the Mark on, one for the bone that takes its place, and the reveal', () => {
  const {cards, list} = solved('Essence of the Abyss');
  const mark = cards.find(c => /Use Essence of the Abyss with Omen of Dextral Crystallisation 81 ex/.test(c)), bone = cards.filter(c => /Use Preserved Collarbone on the Mark of the Abyssal Lord/.test(c));
  assert.match(mark, /One suffix goes at random\. In its place the item gets “Bears the Mark of the Abyssal Lord”, as a suffix\. The next bone turns that Mark into a desecrated mod\./);
  assert.match(mark, /⚠ Not confirmed in game: that the Mark goes to the side with room when the other side is full, and that the bone's mod then comes on that side\./);
  assert.equal(bone.length, 3, 'one for each suffix that can be gone');
  for (const c of bone) {
    assert.match(c, /Also on it: the Mark of the Abyssal Lord \(a suffix\) and 1 other prefix\./);
    assert.match(c, /puts an unrevealed desecrated suffix in its place\. It needs no free slot and no Necromancy omen\./);
    assert.match(c, /⚠ Not confirmed in game: that the desecrated mod comes on the Mark's side, and that the reveal then offers yours as often as you typed\./);
  }
  assert.ok(cards.some(c => /an unrevealed desecrated mod and 1 other prefix\. Reveal at the Well of Souls/.test(c)));
  assert.ok(cards.some(c => /1 other suffix \(desecrated\)\. Start over/.test(c)), 'a reveal that missed');
  assert.match(list, /Essence of the Abyss/);
  // The plan has no Necromancy omen, so the note on desecration does not price one.
  const {V, view} = solved('Essence of the Abyss'), top = text(V.planViewHTML(view, {startPrice: 50, finish: true}));
  assert.match(top, /Desecration: your desecrated mod is in this plan, at the chance you typed: 30% that one reveal offers it\./); assert.doesNotMatch(top, /Each try costs/);
});

test('the Mark on either side, and on the wrong one', () => {
  const V = page().context.V, position = more => ({rarity: 'rare', on: [], fractured: [], crafted: [], toRemove: [], blockers: [], others: {prefix: {plain: 0, crafted: 0, desecrated: 0, fractured: 0}, suffix: {plain: 0, crafted: 0, desecrated: 0, fractured: 0}}, ...more});
  const card = (kind, ledger, whats, more) => ({kind, ledger, position: position(more), items: [{results: whats.map(what => ({what, chance: 1 / whats.length}))}], unsure: ['abyss_mark']});
  const either = card('essence_replace', {'ess:Essence of the Abyss': 1}, ['loses X, then the Mark of the Abyssal Lord as a prefix', 'loses X, then the Mark of the Abyssal Lord as a suffix']);
  assert.match(V.pvWhy(either), /^One mod goes at random\. .*, as a prefix or a suffix, half and half\./); assert.equal(plain(V.pvUnsure(either))[0], 'that the bone\'s mod comes on the side the Mark is on.');
  const wrong = card('desecrate', {'bone:Preserved Collarbone': 1}, ['a desecrated prefix that was not asked for in place of the Mark'], {abyssalMark: 'prefix'});
  assert.match(V.pvWhy(wrong), /The Mark is on the wrong side for your mod\. The bone turns it into a desecrated prefix you didn't ask for\./);
});

test('an Upgrading Forgemark: the mark, the Reforge, the locked mod; both steps marked, the currency in the list', () => {
  const {cards, list} = solved('an Upgrading Forgemark');
  assert.match(cards[0], /a mod one tier short of \+60–79 to maximum Life\. Use Sanguar Oil on the tier just below \+60–79 to maximum Life 5 ex At the Reforge this mod comes back one tier better and fractured/);
  assert.match(cards[1], /Also on it: an Upgrading Forgemark on \+60–79 to maximum Life and .* Reforge at the Reforging Bench 0 ex \+60–79 to maximum Life comes back fractured, so nothing can remove it any more\./);
  for (const c of cards.slice(0, 2)) assert.match(c, /⚠ Not confirmed in game: that the better tier can be one your item's level is too low for\. Players say it can\./);
  assert.match(cards[2], /^3 Rare item with \+60–79 to maximum Life \(fractured\) .*Use Chaos Orb/); assert.match(list, /×1 🔨 Sanguar Oil ≈ 5 ex ✏️/);
});

test('one Reforge turns every Forgemark: an item halfway through it is no card, and one result of several is not told as all', () => {
  const E = priced({'Sanguar Oil': 5, 'Chaos Orb': 1}), ring = baseNamed(E, 'Ring'), at = (n, t) => E.flatten(modNamed(ring, n), t);
  const x = {E, C: craft(E, ring, {remove: [at('+# to maximum Life', 4), at('+# to maximum Mana', 8)], want: [at('+# to maximum Life', 3), at('+# to maximum Mana', 7)], level: 30, rarity: 'rare', leftovers: true, startPrice: 20}), startPrice: 20, finish: true}, view = answer(E, x.C);
  const between = view.plan.steps.filter(s => s.kind === 'reforge' && s.position.fractured.length); assert.equal(between.length, 1, 'the engine lists the item in between');
  const cards = checkAnswer(x, view, 'two marks'), reforge = cards.filter(c => /Reforge at the Reforging Bench/.test(c));
  assert.equal(reforge.length, 1); assert.match(reforge[0], /an Upgrading Forgemark on \+\d+–\d+ to maximum Life, an Upgrading Forgemark on \+\d+–\d+ to maximum Mana|an Upgrading Forgemark on .* and an Upgrading Forgemark on/);
  assert.match(reforge[0], /come back fractured, so nothing can remove them any more\./); assert.doesNotMatch(reforge[0], /Then:/);
});

test('a plain, Greater or Perfect Forgemark is named by its grade, and its Reforge says what comes', () => {
  const E = priced({'Vermilion Gold': 2, 'Auric Gold': 3, 'Eternal Gold': 4, 'Orb of Transmutation': 0.3, 'Regal Orb': 1}), ring = baseNamed(E, 'Ring');
  const x = {E, C: craft(E, ring, {want: [E.flatten(modNamed(ring, '+# to maximum Life'), 2)], basePrice: 5, leftovers: true}), basePrice: 5}, view = answer(E, x.C), cards = checkAnswer(x, view, 'Forgemarks');
  const reforge = cards.find(c => /Reforge at the Reforging Bench/.test(c));
  assert.match(reforge, /2 Greater Forgemarks in place of suffixes/); assert.match(reforge, /Each Forgemark turns into a new random mod that is fractured: it stays for good\./);
  assert.match(reforge, /⚠ Not confirmed in game: that the new mod comes on the side of the mod you marked, and with the usual odds\./);
});

test('a Liquid Emotion on a full side: the step, its results and what it rests on', () => {
  const {cards} = solved('a Liquid Emotion on a full side'), card = cards.find(c => /Use Liquid Disgust 20 ex/.test(c));
  assert.match(card, /Then: 50% loses .*, then adds .*Life Regeneration rate · 50% removes another suffix, then adds .*Life Regeneration rate/);
  assert.match(card, /⚠ Not confirmed in game: which mod goes when the new mod's side is full\./);
});

test('essences by grade: the card names the grade that the prices picked', () => {
  const grade = greater => { const E = priced({'Orb of Transmutation': 0.23, 'Essence of the Body': 9.1, 'Greater Essence of the Body': greater}), amulet = baseNamed(E, 'Amulet');
    const x = {E, C: craft(E, amulet, {want: [E.flatten(modNamed(amulet, '+# to maximum Life'), 4)], basePrice: 5, leftovers: true}), basePrice: 5}; return checkAnswer(x, answer(E, x.C), 'grades').join(' '); };
  assert.match(grade(0.43), /Use Greater Essence of the Body 0\.4 ex/); assert.match(grade(50), /Use Essence of the Body 9\.1 ex/);
});

test('every code of the engine has its own sentence, and a new one is never swallowed', () => {
  const E = page(), V = E.context.V, source = E.context.solverUnconfirmed.toString();
  const codes = [...new Set([...source.matchAll(/"([a-z]+(?:_[a-z]+)*)"/g)].map(m => m[1]))].filter(c => /_/.test(c) || c === 'forgemark').filter(c => !/^essence_replace|^essence_upgrade/.test(c));
  assert.deepEqual(codes.sort(), Object.keys(V.PV_UNSURE).sort());
  const {view, basePrice} = solved('an essence above the item\'s level'), steps = plain(view.plan.steps); steps[0].unconfirmed = ['something_new'];
  const own = solved('an essence above the item\'s level').V, shown = read(own, {...view, plan: {...view.plan, steps}}, {basePrice});
  assert.match(shown[0], /⚠ Not confirmed in game: part of this step \(something_new\)\. The notes under the plan say more\./);
  // Items that become one card keep the notes of each of them.
  const two = steps.filter(s => /Essence of the Body/.test(s.step)); assert.equal(two.length, 2); delete two[0].unconfirmed; two[1].unconfirmed = ['essence_level', 'two_runes'];
  assert.deepEqual(plain(own.planCards({...view.plan, steps: two})[0].unsure), ['essence_level', 'two_runes']);
});

test('an item that can no longer be finished has a card that says how it came to that', () => {
  // Marks may be used up on a modifier that then has to go: the engine keeps nothing of such an item but that it is lost.
  const {view, V, startPrice} = solved('a rune in a new socket'), steps = plain(view.plan.steps), lost = {id: 9999, item: 'an item that cannot be finished', position: {dead: true}, chance: 0.2, step: 'start over on another item like the starting one', kind: 'rebuy', tools: [], ledger: {'base:start': 1}, price: 20, toGo: 1, results: [{chance: 1, what: 'the starting item again', to: steps[0].id}]};
  steps[0].results.push({chance: 0.1, what: 'a fractured modifier that has to go', to: 9999}, {chance: 0.1, what: 'loses +5 to Strength / loses +6 to Dexterity', to: 9999});
  const plan = {...view.plan, steps: [...steps, lost]}, card = read(V, {...view, plan}, {startPrice, finish: true}).at(-1);
  assert.match(card, /An item that can't be finished any more You get here when a mod you can't keep is fractured, so it stays for good, or when \+5 to Strength is gone and can't be put back, or when \+6 to Dexterity is gone and can't be put back\. Start over: buy another one/);
  assert.match(V.planText(plan, 'x'), /An item that can't be finished any more \(you get here when .*\): start over: buy another one like the item you started with/);
});

test('what else is on an item: the Mark, marks by grade, runes, and what kind the other mods are', () => {
  const V = page().context.V, none = {plain: 0, crafted: 0, desecrated: 0, fractured: 0}, at = more => V.pvExtras({rarity: 'rare', on: [], fractured: [], crafted: [], toRemove: [], blockers: [], others: {prefix: none, suffix: none}, ...more}, true);
  assert.equal(at({}), 'nothing else'); assert.equal(at({abyssalMark: 'prefix', unrevealed: false}), 'the Mark of the Abyssal Lord (a prefix)');
  assert.equal(at({marks: {prefix: {plain: 1, greater: 0, perfect: 2}, suffix: {plain: 0, greater: 1, perfect: 0}}}), 'a Forgemark in place of a prefix, 2 Perfect Forgemarks in place of prefixes and a Greater Forgemark in place of a suffix');
  assert.equal(at({others: {prefix: {...none, crafted: 1}, suffix: {plain: 1, crafted: 0, desecrated: 1, fractured: 1}}}), '1 other prefix (crafted) and 3 other suffixes (1 desecrated and 1 fractured)');
  assert.equal(at({blockers: [{side: 'prefix', blocks: ['Life'], count: 1}, {side: 'suffix', blocks: ['Fire', 'Cold'], count: 2}]}), 'a mod in the way of Life and 2 mods in the way of Fire and Cold');
  assert.equal(V.pvItem({position: {rarity: 'rare', on: ['Life'], fractured: [], crafted: [], runes: ["Serle's Triumph", "Astrid's Creativity"]}}).replace(/&#39;/g, "'"), "Rare item with Life; Serle's Triumph and Astrid's Creativity socketed");
});

test('items that differ in what a player can see on them are never one card, though the step is the same', () => {
  const {V, view} = solved('a rune in a new socket'), first = plain(view.plan.steps[0]), cards = more => V.planCards({...view.plan, steps: [first, {...first, id: 99, position: {...first.position, ...more}}]}).length;
  assert.equal(cards({}), 1); assert.equal(cards({others: {...first.position.others, prefix: {plain: 1, crafted: 0, desecrated: 0, fractured: 0}}}), 1, 'other mods are told on the card');
  const marks = {prefix: {plain: 1, greater: 0, perfect: 0}, suffix: {plain: 0, greater: 0, perfect: 0}};
  for (const more of [{runes: ["Serle's Triumph"]}, {abyssalMark: 'suffix'}, {unrevealed: true}, {marks}, {marks: {...marks, upgrading: ['Life']}}, {fractured: [first.position.on[0]]}, {crafted: [first.position.on[0]]}, {rarity: 'magic'}]) assert.equal(cards(more), 2, JSON.stringify(more));
});

test('exactly one tier too low: read from the words of a step or of the results that lead to the item, and carried along', () => {
  const V = page().context.V, none = {plain: 0, crafted: 0, desecrated: 0, fractured: 0}, at = (...blocks) => ({rarity: 'rare', on: [], fractured: [], crafted: [], toRemove: [], blockers: blocks.map(n => ({side: 'prefix', blocks: [n], count: 1})), others: {prefix: none, suffix: none}});
  const step = (id, position, results, more) => ({id, position, kind: 'exalt', step: 'Exalted Orb', chance: 1, results: results.map(([what, to]) => ({what, to, chance: 1 / results.length})), ...more});
  const steps = [step(1, at(), [['a tier of Life that is one too low', 2], ['a tier of Life that is too low', 3]]), step(2, at('Life'), [['another suffix', 4], ['a tier of Mana that is one too low', 5]]), step(3, at('Life'), [['another suffix', 6]]), step(4, at('Life'), []),
    step(5, at('Life', 'Mana'), [['the starting item again', 7]], {kind: 'rebuy', step: 'start over on another item like the starting one'}), step(6, at('Life'), []), step(7, at('Life'), []), step(8, at('Life'), [], {kind: 'mark', step: 'Sanguar Oil on the tier just below Life'})];
  const short = V.pvShort({steps}), reads = id => V.pvExtras(steps[id - 1].position, true, short.get(id));
  assert.deepEqual([2, 3, 4, 5, 6, 7, 8].map(reads), ['a mod one tier short of Life', 'a mod in the way of Life', 'a mod one tier short of Life', 'a mod one tier short of Life and a mod one tier short of Mana', 'a mod in the way of Life', 'a mod in the way of Life', 'a mod one tier short of Life']);
});

test('mod levels: what the items of one card cover together, for a single mod and for several on one side or both', () => {
  const {pvLevels} = page().context.V, one = (from, below) => ({unwantedLevel: {from, below}}), low = {from: null, below: 60}, high = {from: 60, below: null};
  assert.equal(pvLevels([one(null, 60)]), 'mod level below 60'); assert.equal(pvLevels([one(60, 75), one(null, 60)]), 'mod level below 75'); assert.equal(pvLevels([one(60, 75)]), 'mod level 60 to 74');
  assert.equal(pvLevels([one(75, null)]), 'mod level 75 or higher'); assert.equal(pvLevels([one(null, 60), one(60, 75), one(75, null)]), '', 'every level: nothing to say');
  assert.equal(pvLevels([one(null, 60), one(75, null)]), 'mod level below 60 or 75 or higher'); assert.equal(pvLevels([{}]), '');
  const both = (p, s, [np, ns] = [2, 2], more = {}) => ({unwantedLevels: {...(p ? {prefix: p} : {}), ...(s ? {suffix: s} : {})}, others: {prefix: {plain: np}, suffix: {plain: ns}}, blockers: [], ...more});
  assert.equal(pvLevels([both(low, low)]), 'mod levels: all below 60'); assert.equal(pvLevels([both(low, high)]), 'mod levels: prefixes all below 60, suffixes one at 60 or higher'); assert.equal(pvLevels([both(null, high)]), 'mod levels: one at 60 or higher');
  assert.equal(pvLevels([both(low, high, [1, 1])]), 'mod levels: prefix below 60, suffix 60 or higher'); assert.equal(pvLevels([both(low, high, [0, 2], {blockers: [{side: 'prefix', count: 1}]})]), 'mod levels: prefix below 60, suffixes one at 60 or higher');
  assert.equal(pvLevels([both(low, low), both(low, high)]), 'mod levels: prefixes all below 60', 'the suffixes can have any'); assert.equal(pvLevels([both(low, low), both(low, high), both(high, low), both(high, high)]), '');
  assert.equal(pvLevels([both(low, high), both(high, low)]), 'mod levels: prefixes all below 60, suffixes one at 60 or higher; or prefixes one at 60 or higher, suffixes all below 60', 'not every mix: the ones there are');
});

test('results that read the same are told once, and one that changes nothing leads back to the card', () => {
  const {V, view} = solved('an essence above the item\'s level'), step = {...plain(view.plan.steps[0]), id: 7, results: [{chance: 0.3, what: 'another suffix', to: 1}, {chance: 0.2, what: 'another suffix', to: 2}, {chance: 0.4, what: 'loses A, then hits A / loses B, then hits B', to: 7}, {chance: 0.1, what: 'hits A / hits B', to: 3}]};
  assert.match(read(V, {...view, plan: {...view.plan, steps: [step]}}, {})[0], /Then: 50% another suffix · 40% back to this card · 10% hits A, or hits B$/);
});

test('the shopping list: rare tools are only named but paid for, and the first base is not', () => {
  const {V, view} = solved('an essence above the item\'s level'), list = (expectedCounts, expected) => text(V.planShoppingHTML({...view.plan, expectedCounts, expected}, 5));
  assert.match(list({'Orb of Transmutation': 10, 'Essence of the Body': 0.01, 'a fresh base': 2}, 12.391), /About 3 bases in all, counting the first\. After the first: ≈ 10 ex at your price of 5 ex each\..*×10 🔵 Orb of Transmutation.*Rarely needed \(fewer than 1 craft in 20\): Essence of the Body\. Together with the bases: ≈ 12 ex on average, the same as the plan's cost/);
});

test('no plan for want of a price: the answer names it and offers the price boxes', () => {
  const E = priced({'Omen of Dextral Exaltation': 1}), V = E.context.V, gloves = baseNamed(E, 'Gloves (STR)'), four = ['+#% to Fire Resistance', '+#% to Cold Resistance', '+#% to Lightning Resistance', '+# to Strength'].map(n => lowest(E, modNamed(gloves, n)));
  const view = E.solverForPage(craft(E, gloves, {want: four, leftovers: true, basePrice: 5}), {trials: 0}), said = V.planNoneHTML(view);
  assert.match(text(said), /^Your picks need a rune They only fit on one item with a rune in it, and there's no price for Artificer's Orb and Serle's Triumph\. Type what they cost under My prices/); assert.match(said, /class="btn sm ghost typeprices"/);
  // Any other answer without a plan keeps the engine's words and names what had no price.
  const ring = baseNamed(E, 'Ring'), life = modNamed(ring, '+# to maximum Life'), none = E.solverForPage(craft(E, ring, {remove: [E.flatten(life, 4)], want: [E.flatten(life, 3)], level: 30, rarity: 'rare'}), {trials: 0});
  assert.equal(none.plan.ok, false); assert.match(text(V.planNoneHTML(none)), /No plan: .*Skipped because there's no price: .*Sanguar Oil.*Type prices/);
  // On the page it stands alone: the tested strategies had no rune to work with. Without any other plan their table stays.
  const tested = {best: null, finals: [], tried: 1, minTrials: 100}; V.set(view, tested); assert.doesNotMatch(V.planAnswerHTML('', '', ''), /No reliable strategy found/); assert.match(V.planAnswerHTML('', '', ''), /Your picks need a rune/);
  V.set(none, tested); assert.match(text(V.planAnswerHTML('', '', '')), /No plan: .*No reliable strategy found/);
  // Out of time: more of it may help, where the page can give it. Out of room: not.
  const late = (detail, longer) => V.planNoneHTML({plan: {ok: false, reason: 'search-limited', detail}, html: 'ENGINE', longer});
  assert.match(late('time', true), /^ENGINE.*id="searchlonger"/s); assert.equal(late('time', false), 'ENGINE'); assert.equal(late('positions', true), 'ENGINE');
});

test('the price boxes open on what the plan had to skip, say "no live price", and never make one up', () => {
  const E = priced({'Chaos Orb': 12}), panel = {style: {display: ''}}, box = {}, live = {'Chaos Orb': 12, 'Divine Orb': 300};
  E.context.V.set({plan: {leftOut: ['Sanguar Oil', 'Vermilion Gold'], tools: ['Chaos Orb', 'a fresh base']}, runes: ["Serle's Triumph"]}, null);
  inPage(E, 'function renderPriceRows', 'function setManual', 'renderPriceRows', {$: sel => sel === '#pricebook' ? panel : sel === '#pricerows' ? box : {value: ''},
    manualAll: {L: {'Regal Orb': {amount: 2, unit: 'exalted'}}}, league: () => 'L', liveSaved: () => ({byName: live}), priceNames: null})();
  const shown = [...box.innerHTML.matchAll(/data-name="([^"]*)".*?<span class="pl">([^<]*)<\/span>\s*<input[^>]*value="([^"]*)"/gs)].map(m => [m[1].replace(/&#39;/g, "'"), m[2], m[3]]);
  assert.deepEqual(shown, [['Sanguar Oil', 'no live price', ''], ["Serle's Triumph", 'no live price', ''], ['Vermilion Gold', 'no live price', ''], ['Regal Orb', 'no live price', '2'], ['Chaos Orb', 'live ≈ 12 ex', ''], ['Divine Orb', 'live ≈ 300 ex', ''], ['Orb of Annulment', 'no live price', '']]);
});

test('on random crafts with everything priced: every answer can be drawn, its list adds up, and no two items with different steps read the same', t => {
  // (Item level 44 or more. Below 36 an Upgrading Forgemark makes "one tier too low" a kind of its own, and an Orb of
  // Alchemy can lead to such an item without the engine saying so: see pvShort.)
  const E = page(), kinds = new Set(), notes = new Set(); setPrices(E, {...MARKETS.LIVE_LIKE, 'Omen of Whittling': 60}, {orb: 1, omen: 40, ess: 6, bone: 3, rune: 170, mark: 15});
  let plans = 0, drawn = 0, lost = 0;
  for (; drawn < 60 && plans < 24; drawn++) {
    const R = prng(SHIFT + 7000 + drawn), base = pick(R, Object.values(E.BASES)), level = pick(R, [44, 64, 75, 82]), start = R() < 0.6 ? randomStart(E, R, base, level, {}) : null;
    const usable = base.mods.filter(m => !m.des && (m.essOnly ? m.ess.some(e => !e.alt) : m.tiers.some(x => x.ilvl <= level))), taken = new Set((start ? start.mods : []).flatMap(m => m.groups)), want = [];
    for (let i = 0; i < 20 && want.length < 2; i++) { const m = pick(R, usable); if (m.groups.some(g => taken.has(g)) || want.some(w => w.type === m.type)) continue; m.groups.forEach(g => taken.add(g)); want.push(lowest(E, m)); }
    const keep = start ? start.mods.filter((m, i) => m.fractured || i === 0) : [], remove = start ? start.mods.filter(m => !keep.includes(m)) : [], basePrice = R() < 0.7 ? 5 : null, startPrice = start ? 20 : null;
    const C = craft(E, base, {keep, remove, want, level, rarity: start ? start.rarity : 'normal', leftovers: R() < 0.6, basePrice, startPrice}), view = answer(E, C, 5);
    if (!view.plan.ok) continue;
    plans++; checkAnswer({E, C, basePrice, startPrice, finish: !!start}, view, `craft ${drawn} (${base.name})`);
    for (const s of view.plan.steps) { if (s.kind) kinds.add(s.kind); if (s.position.dead) lost++; (s.unconfirmed || []).forEach(c => notes.add(c)); }
  }
  t.diagnostic(`${drawn} crafts drawn, ${plans} answers; steps: ${[...kinds].sort().join(', ')}; notes: ${[...notes].sort().join(', ')}; ${lost} list an item that cannot be finished`);
  assert.ok(plans >= 15 && kinds.has('mark') && lost > 0, `${plans} answers, ${lost} with a lost item`);
});
