'use strict';
// The newest crafting steps as the player reads them: one full plan per kind of step, its cards, its notes on what is not
// confirmed in game, and a shopping list that adds up to the plan's cost.
const test = require('node:test'), assert = require('node:assert/strict');
const {text, plain, page, inPage, priced, baseNamed, modNamed, craft, answer, lowest, CRAFTS, html} = require('./support/page-kit.cjs');
const {prng, pick, randomStart} = require('./support/random-crafts.cjs');
const {setPrices} = require('./support/fixed-prices.cjs');
const {MARKETS} = require('./support/markets.cjs');
const cardReader = require('./support/card-reader.cjs');
// POE2_CHECK_SEED=n runs the random crafts on other ones (used for the verification rounds).
const SHIFT = Number(process.env.POE2_CHECK_SEED || 0) * 1000003;

const near = (a, b, what) => assert.ok(Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(b)), `${what}: ${a} against ${b}`);
// The cards of a plan as a player reads them, one text each.
// (What a step rests on that nobody has confirmed is said once, in a note at the top of the plan, and the card has a mark with the note's number.
// Here each mark is read as a player reads it: with the words of its notes.)
const noteOf = (all, n) => text((all.split(`id="unsure${n}"`)[1] || '').split('<span class="where">')[0].replace(/^[^>]*>/, ''));
const read = (V, view, options) => { const all = V.planViewHTML(view, options);
  return all.split('<div class="step">').slice(1).map(h => text(h.split('<p class="legend" style="margin-top:10px">')[0]).replace(/⚠ Not confirmed: notes? ([\d, and]+) at the top/, (mark, list) => list.match(/\d+/g).map(n => noteOf(all, n)).join(' '))); };
// What holds for every plan, whatever is in it. Returns its cards.
function checkAnswer({E, C, basePrice, startPrice, finish}, view, what) {
  const V = E.context.V, {plan} = view, options = {basePrice, startPrice, finish}, cards = V.planCards(plan), shown = read(V, view, options), list = V.planShoppingHTML(plan, basePrice, startPrice);
  assert.equal(shown.length, cards.length); assert.doesNotMatch(V.planViewHTML(view, options) + list, /NaN|undefined|Infinity|\[object/, what);
  // The list adds up to the plan's cost: the plan's own count of every tool at the prices of this test, and as printed.
  const cost = name => name === 'a fresh base' ? basePrice : name === 'another item like the starting one' ? startPrice : name === 'Exalted Orb' ? 1 : E.ledgerPrice({[V.pricedTools().get(name)]: 1});
  near(Object.entries(plan.expectedCounts).reduce((sum, [name, n]) => sum + n * cost(name), 0), plan.expected, `${what}: the list and the plan`);
  const total = text(list).match(/(?:Together with the bases|In all): ≈ ([\d,.]+ ex(?: \+ the bone for “[^”]*”)?) on average, the same as the plan's cost/), top = text(V.planViewHTML(view, options)), head = top.match(/^(Cheapest plan for this craft|Cheapest plan with the tools that have a price|Best plan found for this craft|Simplest good plan for this craft) ([\d,.]+ ex(?: \+ the bone for “[^”]*”)?) average cost/);
  // (A plan that stops before the bone says so wherever its cost stands.)
  assert.equal(/ \+ the bone for /.test(head ? head[2] : ''), !!plan.conditional, what);
  assert.ok(total && head, `${what}: ${text(list).slice(-400)}`); assert.equal(total[1], head[2], what);
  // Only a plan that is proven to be the cheapest is called that, and any other says why there may be a cheaper one. (Proven with odds
  // or a price that are only guessed is not proven.)
  const guessed = plan.oddsBasis === 'placeholder' || !plan.reliable, lines = top.split('After every step')[0]; assert.equal(guessed, /⚠ The odds for this base aren't known|⚠ Rests on a guess/.test(lines), what);
  assert.equal(/^Cheapest/.test(head[1]), plan.provenCheapest && !guessed, what); const dearer = !!plan.simple && plan.simple.more > 1e-6; assert.equal(/⚠ Not proven to be the cheapest\. (.* )?(At most \d+% could be saved: |It can't save much: |How much a better plan could save isn't known)/.test(lines), !plan.provenCheapest && !dearer, what);
  // One that costs more than the cheapest that was found, for less work, is called the simplest good plan and says so. How much could be saved at most is said as long as the cheapest one is not proven to be that.
  assert.equal(/^Simplest/.test(head[1]), dearer, what); assert.equal(/ This is the simplest good plan, not the cheapest\. The cheapest (plan|one we found) costs (under )?[\d.]+% less by the planner's averages, but it (throws away|takes) about /.test(lines), dearer, what); if (dearer) assert.equal(/(At most \d+% could be saved: |It can't save much: |How much a better plan could save isn't known)/.test(lines), !plan.simple.cheapest.provenCheapest, what);
  // Tools without a price are named right under the cost, and then it is the cheapest plan with the others only.
  if (/^Cheapest/.test(head[1])) assert.equal(/with the tools/.test(head[1]), plan.leftOut.length > 0 || (plan.boneUntyped || []).length > 0, what); assert.equal(/ Skipped: bones, because no reveal chance is typed( and no bone for this item has a price)?\. /.test(lines), (plan.boneUntyped || []).length > 0, what); assert.equal(/no reveal chance is typed and no bone for this item has a price\. /.test(lines), !!plan.boneUnpriced, what); assert.equal(/average cost, [^.]*? Skipped because there's no price: /.test(lines), plan.leftOut.length > 0, what);
  for (const [name, n] of Object.entries(plan.expectedCounts)) if (!/^a(nother)? /.test(name)) assert.ok(text(list).includes(name), `${what}: ${name} (${n}) is in the list`);
  // Every step that rests on something has a mark that leads to its reasons, on its card and in the copied text; no other card does.
  cards.forEach((c, i) => {
    const codes = [...new Set(c.items.flatMap(s => s.unconfirmed || []))];
    assert.equal((shown[i].match(/⚠ Not confirmed in game: /g) || []).length, codes.length, `${what}: card ${i + 1} (${codes})`);
  });
  // Each reason is said once, at the top of the plan and at the top of the copied steps; a card has one short mark and never the reason itself.
  const reasons = [...new Set(cards.flatMap(c => plain(V.pvUnsure(c))))], marked = cards.filter(c => c.unsure.length).length, all = V.planViewHTML(view, options), copied = V.planText(plan, 'x');
  assert.equal((all.match(/<b>⚠ Not confirmed in game:<\/b>/g) || []).length, reasons.length, what); assert.equal((all.match(/<b>⚠ Not confirmed:<\/b> <button type="button" class="tonote linkish"/g) || []).length, marked, what);
  reasons.forEach((reason, k) => { assert.equal(noteOf(all, k + 1), `⚠ Not confirmed in game: ${reason}`, what); assert.equal(copied.split(`Not confirmed in game (note ${k + 1}): ${reason}`).length, 2, `${what}: the copied steps say it once`); });
  assert.equal((copied.match(/^Not confirmed in game \(note \d+\): /gm) || []).length, reasons.length, what); assert.equal((copied.match(/^ {3}Not confirmed: notes? [\d, and]+ above$/gm) || []).length, marked, `${what}: the copied steps mark the same cards`);
  assert.equal(all.split('<div class="step">').slice(1).map(h => h.split('<p class="legend" style="margin-top:10px">')[0]).join('').includes('Not confirmed in game'), false, `${what}: no card repeats a reason`);
  // Every note of the plan stands under the cards, each on a line of its own.
  assert.equal((V.planViewHTML(view, options).split('<ul class="legend notes">')[1].match(/<li>/g) || []).length, plan.caveats.length, what);
  // Two cards with different steps never read the same.
  const said = new Map();
  for (const c of cards) for (const more of c.any ? ['anything else'] : c.extras) { const reads = `${V.pvItem(c)} | ${more}`; assert.ok(!said.has(reads) || said.get(reads) === c.step, `${what}: "${reads}" calls for "${c.step}" and for "${said.get(reads)}"`); said.set(reads, c.step); }
  return shown;
}
// The plan is played out on full items, and on each of them a reader who knows nothing but the cards looks for the ones that fit. On an
// item that the plan lists they all call for the plan's step. On one that is like a listed one but for the levels of its mods they never
// call for another. And Omen of Whittling takes the mod that its card names, never one of the player's. Returns what was seen.
function readAlong({E}, plan, seed, moves, what) {
  const reader = cardReader(E, plan), S = plan.solution, policy = E.solverPolicy(S.C, S), rng = E.mulberry(seed), listed = new Map(plan.steps.map(s => [s.id, s])), like = new Set(S.base ? plan.steps.filter(s => s.position.levels).map(s => S.base[s.id]) : []), seen = {listed: 0, levels: 0, omen: 0, several: 0, either: 0, notFirst: 0};
  for (let n = 0, item = E.craftStart(S.C); n < moves; n++) {
    const a = E.solverNextAction(S.C, policy, item); if (a.kind === 'terminal') { assert.equal(a.status, 'completed', what); item = E.craftStart(S.C); continue; }
    const id = S.index.get(E.solverKey(E.solverPosition(S.M, item))), s = listed.get(id), out = E.craftDraw(S.C, item, a, rng), mods = reader.unasked(item), on = `${what}: ${item.mods.map(m => `${m.name} (${m.type[0]}${E.context.modLevel(S.C, m)}${m.fractured ? ' fractured' : ''})`).join(', ')}`;
    if (a.kind !== 'roll' && a.kind !== 'reforge' && (s || like.has(S.base && S.base[id]))) {      // (half an Orb of Alchemy or half a Reforge is never in a player's hand)
      const found = reader.find(item, id), step = E.context.solverStepText(S.menu[S.choice[id].m]); if (s) { seen.listed++; assert.ok(found.length, `${on} has no card, and the plan lists it`); } else seen.levels++;
      for (const c of found) assert.equal(c.step, step, `${on} fits the card of "${c.step}"`); if (found.some(c => c.extras.some(x => /; below \d+: /.test(x)))) seen.which = (seen.which || 0) + 1;
    }
    if (a.kind === 'mark' && a.cls.up == null && a.cls.lock == null && s && s.position.levels) {
      const marked = item.mods.find(m => m.id === a.modId), own = mods.find(u => u.mod === marked), alike = mods.filter(u => own && u.kind === own.kind); if (alike.length > 1) { seen.marked = (seen.marked || 0) + 1; assert.ok(alike.every(u => u.level <= own.level), on); assert.match(E.context.V.pvWhy(reader.find(item, id)[0]), /mark the one with the highest mod level/, on); }
    }
    if (a.removal === 'whittle') {
      const card = s ? reader.find(item, id)[0] : E.context.V.planCards({...plan, steps: [{id, position: E.context.solverPositionData(S.M, S.states[id]), step: 'x', kind: a.kind, ledger: a.ledger, results: []}]})[0], says = reader.takes(card), gone = mods.find(u => u.mod.id === out.removed.id);
      const first = E.context.solverPositionData(S.M, S.states[id]).toRemove[0], named = S.M.btypes[S.M.mustGo.get(out.removed.id)]; seen.omen++; if (mods.length > 1) seen.several++; if (says.either) seen.either++; if (first && !(named && named.name === first)) seen.notFirst++;
      assert.ok(gone && gone.names.some(name => says.names.includes(name)), `${on}: the card says ${says.names}, and ${out.removed.name} goes`);
      const yours = item.mods.filter(m => !m.fractured && !mods.some(u => u.mod === m)).map(m => E.context.modLevel(S.C, m)); assert.equal(says.below == null, !yours.length, on); if (yours.length) assert.ok(gone.level < says.below && yours.every(level => level >= says.others), on);
    }
    item = E.craftResultState(item, out);
  }
  return seen;
}
const made = {};      // each full plan is worked out once
const solved = name => made[name] || (made[name] = (() => { const x = CRAFTS[name](), view = answer(x.E, x.C); assert.equal(view.plan.ok, true, name); return {...x, view, V: x.E.context.V, cards: checkAnswer(x, view, name), list: text(x.E.context.V.planShoppingHTML(view.plan, x.basePrice, x.startPrice))}; })());

test('an essence above the item\'s level: planned, marked on its card, and gone when the box is not ticked', () => {
  const {E, C, view, cards} = solved('an essence above the item\'s level');
  const card = cards.find(c => /Use Essence of the Body 9\.1 ex/.test(c));
  assert.match(card, /⚠ Not confirmed in game: that Essence of the Body works on an item whose level is too low for its mod\. One player saw a Greater Essence do that in patch 0\.5\. To plan without it, untick “Allow essences above my item's level”\./);
  assert.equal(cards.filter(c => /Not confirmed/.test(c)).length, 1, 'the Orb of Transmutation and the fresh base rest on nothing');
  near(view.plan.expected, 9.633188405797101, 'the review document\'s worked example');
  const none = E.solverForPage(Object.assign(C, {essencesBelowLevel: false}), {trials: 0}); assert.equal(none.plan.ok, false);
});

test('a rune is a card of its own: the orb, the rune, what it is for; it is on the item afterwards and in the list', () => {
  const {view, cards, list} = solved('a rune in a new socket');
  const socket = cards.filter(c => /Use Artificer's Orb to add a socket, then put Serle's Triumph in it 175 ex/.test(c));
  assert.equal(socket.length, 2, 'with either of the two suffixes that can come first');
  for (const c of socket) { assert.match(c, /The item can then hold one more suffix\. The rune is permanent: you can't take it out or replace it, and nothing else fits in that socket\. Players report that you can wear only one item with Serle's Triumph\. If your item has a free socket, leave out the Artificer's Orb\./); assert.doesNotMatch(c, /socketed/); }
  assert.ok(cards.some(c => /; Serle's Triumph socketed Also on it: nothing else\. Use Exalted Orb with Omen of Dextral Exaltation/.test(c)), 'the same item with the rune in it reads differently');
  assert.match(list, /×8 Artificer's Orb ≈ 7\.1 ex/); assert.match(list, /×8 Serle's Triumph ≈ 1,392 ex/);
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
  const {E, cards, view, V} = solved('Omen of Whittling'), {plan} = view;
  const omen = cards.filter(c => /Use Chaos Orb with Omen of Whittling 3,162 ex/.test(c)), again = cards.find(c => /Start over/.test(c)); assert.ok(omen.length >= 2);
  // The first step of the craft: the mod to remove, by its name.
  const first = omen.find(c => /marked to remove/.test(c));
  assert.match(first, /\+#% to Lightning Resistance \(marked to remove; mod level below \d+\)/);
  assert.match(first, /The omen makes the orb take the mod with the lowest level\. Here that is “\+#% to Lightning Resistance”\. Its level is below (\d+), and your mods that could go are all level \1 or higher\./);
  assert.match(first, /hold the orb over the item and the game marks the mod that will go\. If it marks one of yours, stop\./);
  // A mod that came in its place, at a level that is low enough, and at one that is not.
  assert.ok(omen.some(c => /1 other suffix \(mod level [^)]*\)\. .* Here that is the other suffix\./.test(c))); assert.match(again, /1 other suffix \(mod level \d+ (or higher|to \d+)/);
  assert.match(text(V.planViewHTML(view, {startPrice: 5000, finish: true})), /Mod levels: some cards go by the level of a mod\. The tier lists above show it as “ilvl”\./); assert.match(html, /\$\{t\.val\} · ilvl \$\{t\.ilvl\}/);
  const seen = readAlong({E}, plan, 5, 1500, 'the ring'); assert.ok(seen.omen > 100 && seen.listed > 500, JSON.stringify(seen));
  // With every mod of yours fractured none of them can go.
  const step = plan.steps[0], alone = V.planCards({...plan, steps: [{...step, position: {...step.position, fractured: step.position.on}}]})[0]; assert.match(V.pvWhy(alone), /None of your mods can go\./);
});

test('Omen of Whittling with several mods nobody asked for: the card names the lowest, or each that can be it, and the levels decide between cards', () => {
  const {E, cards, view, V} = solved('Omen of Whittling on several mods'), {plan} = view, omen = cards.filter(c => /with Omen of Whittling/.test(c));
  for (const [form, about] of [['one of them by name', /Here that is “\+#(?:%? to [^”]+)”\. Its level is below/], ['two that can be the lowest', /Here that is .+ or .+, whichever is lower\. Its level is below/]]) assert.ok(omen.some(c => about.test(c)), `${form}: ${omen.join('\n')}`);
  assert.ok(omen.every(c => /mod level/.test(c.split('Use ')[0])), 'every such card says at which levels it holds');
  // The results say which one goes only where that is open.
  const results = omen.filter(c => /Then: /.test(c)), open = results.filter(c => /whichever is lower/.test(c)); assert.ok(open.length > 0 && open.length < results.length); for (const c of results) assert.equal(/Then: .*the lowest in level/.test(c), open.includes(c), c);
  // Played out: nearly every use of the omen is on an item with several such mods.
  const seen = readAlong({E}, plan, 7, 2500, 'the ring'); assert.ok(seen.omen > 60 && seen.several > 50 && seen.either > 20 && seen.levels > 100, JSON.stringify(seen));
  assert.ok(seen.notFirst > 5, `the first unwanted mod of the item, which the card once named, is often not the one that goes: ${seen.notFirst} of ${seen.omen}`);
});

test('levels are told where another one needs another step, also when the plan does not list that item', () => {
  // (The engine says where that is: steps[].unlike. Without it the cards would not know.)
  const {E, view, V} = solved('Omen of Whittling on several mods'), cards = V.planCards(view.plan), without = V.planCards({...view.plan, steps: view.plan.steps.map(({unlike, ...s}) => s)});
  assert.ok(view.plan.steps.some(s => s.unlike)); assert.equal(cards.length, without.length);
  const levels = list => list.map(c => /mod level/.test((c.extras || []).join())), told = levels(cards), before = levels(without); assert.ok(before.every((x, i) => !x || told[i])); assert.ok(told.filter(Boolean).length > before.filter(Boolean).length);
  // Where every level takes the same step, none is told.
  const S = view.plan.solution, stepOf = i => E.context.solverStepText(S.menu[S.choice[i].m]);
  for (const s of view.plan.steps) if (s.step && s.position.levels) { const other = [...S.base.keys()].some(i => S.base[i] === S.base[s.id] && S.choice[i] && !S.done[i] && stepOf(i) !== s.step); assert.equal(!!s.unlike, other, s.item); }
  assert.ok(cards.some((c, i) => !told[i] && c.items.some(s => s.position.levels)));
  // More than three ways to read an item are put shorter, but not where that would lose what the level belongs to.
  const none = {plain: 0, crafted: 0, desecrated: 0, fractured: 0}, low = {from: null, below: 60}, high = {from: 60, below: null}, way = (name, id, range, unlike) => ({id, step: 'Chaos Orb', kind: 'chaos', ledger: {'orb:chaos': 1}, chance: 0.1, toGo: 1, results: [], ...(unlike ? {unlike: [{range: unlike, lowest: [{what: `a modifier that blocks ${name}`}]}]} : {}),
    position: {rarity: 'rare', on: [], fractured: [], crafted: [], toRemove: [], blockers: [{side: 'prefix', blocks: [name], count: 1}], others: {prefix: none, suffix: none}, levels: {of: 1, lowest: [{what: `a modifier that blocks ${name}`}], range}}});
  const ways = more => plain(V.planCards({steps: [way('A', 1, low, more), way('B', 2, high), way('C', 3, low), way('D', 4, high)]})[0].extras);
  assert.deepEqual(ways(high), ['a mod in the way of A (mod level below 60)', 'a mod in the way of B', 'a mod in the way of C', 'a mod in the way of D']); assert.deepEqual(ways(), ['1 mod in the way of one you want']);
  // Two cards that read the same are told apart by the levels also where the table was not looked through.
  const near = plain(V.planCards({steps: [way('A', 1, low), {...way('A', 2, high), step: 'Orb of Annulment'}]}).map(c => c.extras)); assert.deepEqual(near, [['a mod in the way of A (mod level below 60)'], ['a mod in the way of A (mod level 60 or higher)']]);
  // A card with the omen never takes "anything else": it holds for these levels only.
  const four = ledger => V.planCards({steps: ['A', 'B', 'C', 'D'].map((name, i) => ({...way(name, i, low), ledger, position: {...way(name, i, low).position, blockers: [{side: 'prefix', blocks: ['A'], count: 1}], others: {prefix: none, suffix: {...none, fractured: i}}, levels: {of: 1, lowest: [{what: 'a modifier that blocks A'}], range: low}}}))})[0];
  assert.equal(four({'orb:chaos': 1}).any, true); assert.equal(four({'orb:chaos': 1, 'omen:whittle': 1}).any, false); assert.ok(four({'orb:chaos': 1, 'omen:whittle': 1}).extras.every(x => /mod level below 60/.test(x)));
});

test('the heading claims the cheapest plan only where that is proven; else the answer says why not, and how much could still be saved', () => {
  const {V, view} = solved('Omen of Whittling'), say = plan => text(V.planViewHTML({...view, plan: {...view.plan, leftOut: [], ...plan}}, {startPrice: 5000, finish: true})), omen = more => ({searched: true, atBest: 86889, lines: 4, ...more}), OPEN = '⚠ Not proven to be the cheapest\\.', ex = view.plan.expected, starts = (said, words) => {
    // (The stopped search and what could be saved come first; the reasons are folded behind them.)
    const [, stop, why, limit] = /^(You stopped the search .*? it had found\\\. ?)?(.*?)((?:At most|How much|It can't save|No plan).*)?$/.exec(words); assert.match(said, new RegExp(`^Best plan found for this craft .*${OPEN} ${stop || ''}${limit || '.*?'}${why.trim() ? `.* Why it isn't proven .*${why.trim()}` : ''}`)); };
  const share = Math.ceil(100 * (1 - view.plan.least / ex)), most = `At most ${share}% could be saved: no plan costs less than 86,889 ex, by the planner's averages\\.`;
  // The search was done, and a player still sees more than the planner notes.
  starts(say({}), `You can see more of the mod levels on your item than this plan goes by\\. ${most}`);
  // (This craft types no reveal chance and has no price for a bone, and a bone could give its resistance: that is said, and the heading is the one for skipped tools.)
  assert.deepEqual([view.plan.boneUntyped.length, view.plan.boneUnpriced], [1, true]); assert.match(say({provenCheapest: true}), /^Cheapest plan with the tools that have a price .* Skipped: bones, because no reveal chance is typed and no bone for this item has a price\. /);
  assert.match(say({provenCheapest: true, boneUntyped: undefined, boneUnpriced: undefined}), /^Cheapest plan for this craft .* Cheapest goes by the planner's averages\. You see the very mods on your item, so at times you can do a little better\./); assert.doesNotMatch(say({provenCheapest: true}).split('After every step')[0], /Not proven|could be saved/);
  for (const more of [{oddsBasis: 'placeholder'}, {guessedPrices: ['Chaos Orb'], reliable: false}]) assert.match(say({provenCheapest: true, ...more}), /^Best plan found for this craft /, 'proven with odds or prices that nobody knows');
  // Tools without a price: it is the cheapest with the others, and the line that names them stands right under the cost.
  assert.match(say({provenCheapest: true, leftOut: ['Omen of Light', 'Fracturing Orb']}), /^Cheapest plan with the tools that have a price [\d,]+ ex average cost, from the item you have Skipped because there's no price: Fracturing Orb and Omen of Light\. Type prices/);
  // Ended by the player: the best that was in hand, and it says so first of all.
  starts(say({stopped: true, converged: false, whittling: {searched: false, atBest: 86889, tooLarge: true}}), `You stopped the search before it was done\\. This is the best plan it had found\\. Omen of Whittling wasn't tried: the search had no time for it\\. ${most}`);
  starts(say({stopped: true, converged: false, marksPerItem: 0, runesDropped: true, least: null, whittling: null}), "You stopped the search before it was done\\. This is the best plan it had found\\. The search had no time for Forgemarks and runes\\. How much a better plan could save isn't known\\.");
  // No room for everything: what it did without.
  starts(say({whittling: {searched: false, atBest: 86889, tooLarge: true}}), `Omen of Whittling wasn't tried: the search had no room for it\\. ${most}`);
  starts(say({whittling: omen({lines: 3, linesOf: 5})}), `For Omen of Whittling the plan only tells 3 of the 5 levels of your mods apart, so it uses the omen less than it could\\. ${most}`);
  starts(say({whittling: omen({without: ['Forgemarks', 'runes']})}), `With Omen of Whittling the search had no room for Forgemarks and runes\\. ${most}`);
  for (const [plan, name] of [[{marksPerItem: 0}, 'Forgemarks'], [{abyss: false}, 'Essence of the Abyss'], [{runesDropped: true}, 'runes']]) starts(say({...plan, least: null}), `The search had no room for ${name}\\. How much a better plan could save isn't known\\.`);
  // No room for every Forgemark: which limit was in force, and that more could cost less. (Asked for by a caller: said so.)
  const LIMIT = n => `The game sets no limit on the Forgemarks an item can carry\\. The search had no room for more than ${n} on one item, and a craft with more of them on one item could cost less\\. How much a better plan could save isn't known\\.`;
  starts(say({marksPerItem: 2, marksLimited: 2, cheapestWithinMarks: true, least: null}), LIMIT('two Forgemarks')); starts(say({marksPerItem: 1, marksLimited: 1, cheapestWithinMarks: true, least: null}), LIMIT('one Forgemark'));
  starts(say({marksPerItem: 2, marksLimited: 2, cheapestWithinMarks: true, marksAsked: true, least: null}), 'The game sets no limit on the Forgemarks an item can carry\\. This search was asked to put two Forgemarks on an item at most, and a craft with more of them on one item could cost less\\.');
  starts(say({stopped: true, converged: false, marksPerItem: 2, marksLimited: 2, least: null, whittling: null}), 'You stopped the search before it was done\\. This is the best plan it had found\\. The game sets no limit on the Forgemarks an item can carry\\. The search had no time for more than two Forgemarks on one item');
  // (A mod that can come two ways, where the search was too large for both: solverSmallest.)
  for (const [ways, names] of [[{either: ['+2 to Level of all Spell Skills']}, '\\+2 to Level of all Spell Skills'], [{either: ['A <b>'], oneWay: ['B']}, 'A <b> and B'], [{oneWay: ['B']}, 'B']]) starts(say({whittling: null, least: null, ...ways}), `${names} can roll or come from an essence\\. The search had no room to look at both in full\\. How much`);
  // The search with the omen came to no plan that can be used; so little to gain that it is not worth a number; and a limit of time, which only other callers give.
  starts(say({whittling: omen({refused: true})}), `Omen of Whittling could help, but the search found no plan with it that is sure to finish\\. ${most}`); starts(say({least: ex * 0.9999}), "You can see more of the mod levels on your item than this plan goes by\\. It can't save much: under 1%\\."); starts(say({converged: false}), 'The search ended before it was sure of the cheapest plan\\. At most');
  // A real search with little room.
  const x = solved('Omen of Whittling on several mods'), small = x.E.solvePlan(x.C, {maxStates: 1500}); assert.ok(small.ok && small.whittling.linesOf > small.whittling.lines, JSON.stringify(small.whittling)); assert.match(text(x.V.planViewHTML({plan: small, sim: null, check: null}, {startPrice: 400, finish: true})), /^Best plan found for .* Not proven to be the cheapest\. .*the plan only tells \d of the \d levels of your mods apart/);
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

test('a bone on the Mark on the wrong side: the card says that the hidden mod need not be revealed, and what to do if the game wants it', () => {
  const {cards, view, V} = solved('a bone on the Mark on the wrong side'), wrong = cards.filter(c => /an unrevealed desecrated prefix that can't be the one you want/.test(c)), right = cards.filter(c => /an unrevealed desecrated mod/.test(c)); assert.ok(wrong.length > 0 && right.length > 0, cards.join('\n'));
  for (const c of wrong) { assert.match(c, /Use Orb of Annulment with Omen of Light 14 ex You don't need to reveal the desecrated mod: it can't be the one you want\. .*⚠ Not confirmed in game: that this works before the desecrated mod is revealed, and that it can take that mod too\. One player saw an essence do that\. If the game doesn't allow it, reveal the mod first: that costs nothing\./); assert.doesNotMatch(c, /Don't reveal|would have been wasted/); }
  for (const c of right) { assert.match(c, /Reveal at the Well of Souls/); assert.doesNotMatch(c, /can't be the one|You don't need to reveal/); }
  // The two are never one card, also where the step is the same.
  const step = plain(view.plan.steps.find(s => s.position.unrevealedWanted === false)), twin = {...step, id: -1, position: {...step.position, unrevealedSide: 'suffix', unrevealedWanted: true}}, two = V.planCards({steps: [step, twin]}); assert.equal(two.length, 2); assert.match(V.pvWhy(two[1]), /^Don't reveal the desecrated mod yet\./); assert.doesNotMatch(plain(V.pvUnsure(two[1])).join(), /costs nothing/);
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
  assert.match(cards[2], /^3 Rare item with \+60–79 to maximum Life \(fractured\) .*Use Chaos Orb/); assert.match(list, /×1 Sanguar Oil ≈ 5 ex ✏️/);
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
  // (All three suffixes are marked: fractured, they are out of the way of whatever takes a modifier off afterwards. With two marks per item it was two.)
  assert.match(reforge, /3 Greater Forgemarks in place of suffixes/); assert.match(reforge, /Each Forgemark turns into a new random mod that is fractured: it stays for good\./);
  assert.match(reforge, /⚠ Not confirmed in game: that the new mod comes on the side of the mod you marked, and with the usual odds\./);
  // The game sets no limit on Forgemarks and neither does the search. What stands against the plan is that it puts none on a wanted mod, and the page says that alone.
  const top = text(E.context.V.planViewHTML(view, {basePrice: 5})).split('After every step')[0];
  assert.deepEqual([view.plan.converged, view.plan.marksPerItem, view.plan.marksLimited, view.plan.cheapestWithinMarks], [true, 6, undefined, undefined]);
  assert.doesNotMatch(top, /The game sets no limit on the Forgemarks|marks? on an item at most|You can see more of the mod levels|Cheapest/); assert.match(top, /^Best plan found for this craft .*⚠ Not proven to be the cheapest\. How much a better plan could save isn't known\. Why it isn't proven The planner doesn't yet try putting a Forgemark on a mod you want to keep\. The rules allow it, and it could make the craft cheaper\./);
  // A plan from a search that had to place fewer is not headed "Cheapest", and a line says why. No other reason is given for it where
  // the search came to its end and nothing was left out. The check in the background changes the cost and nothing else.
  const under = {...view.plan, marksUntried: undefined, cheapestButForMarks: undefined, provenCheapest: false, least: null, marksPerItem: 2, marksLimited: 2, cheapestWithinMarks: true}, low = text(E.context.V.planViewHTML({...view, plan: under}, {basePrice: 5})).split('After every step')[0];
  assert.match(low, /^Best plan found for this craft /); assert.match(low, /⚠ Not proven to be the cheapest\. How much a better plan could save isn't known\. Why it isn't proven The game sets no limit on the Forgemarks an item can carry\. The search had no room for more than two Forgemarks on one item, and a craft with more of them on one item could cost less\./);
  assert.doesNotMatch(low, /could save a little more|Cheapest goes by|Left out|You can see more of the mod levels|Some tools were left out/);
  for (const cost of [0.9, 1, 1.1]) { const plan = {...under, expected: cost * under.expected}, open = E.context.V.planOpen(plan); assert.match(open.why.join(' '), /^The game sets no limit on the Forgemarks/); assert.equal(open.most, "How much a better plan could save isn't known."); assert.match(E.context.V.planViewHTML({...view, plan}, {basePrice: 5}), /Best plan found for this craft/); }
  // With another reason beside it both are given.
  assert.match(E.context.V.planOpen({...under, cheapestWithinMarks: false, whittling: {searched: true, atBest: null}}).why.join(' '), /^You can see more of the mod levels on your item than this plan goes by\. The game sets no limit on the Forgemarks/);
  // Which of several: only a plan that goes by mod levels cares, and it counts on the highest.
  const V = E.context.V, step = plain(view.plan.steps.find(s => s.kind === 'mark')), side = /another (prefix|suffix)/.exec(step.step)[1], none = {plain: 0, crafted: 0, desecrated: 0, fractured: 0}, levels = {of: 1, lowest: [{what: `another ${side}`}], range: {from: null, below: 40}};
  const why = (n, more) => V.pvWhy(V.planCards({...view.plan, steps: [{...step, position: {...step.position, others: {prefix: none, suffix: none, [side]: {...none, plain: n}}, ...more}}]})[0]); assert.equal(why(2, {levels}), 'If there is more than one, mark the one with the highest mod level.'); assert.equal(why(1, {levels}), ''); assert.equal(why(2), '');
});

test('a Bloodvial: the card for the vial, the Reforge with a Forgemark beside the Bloodmark, the lost item, and the vial in the list', () => {
  const {cards, list, view} = solved('a Bloodvial beside a Forgemark'), vial = cards.filter(c => /Use Bloodvial of Rithva on another suffix 50 ex/.test(c)), bench = cards.filter(c => /Reforge at the Reforging Bench 0 ex/.test(c) && /a Bloodmark in place of a suffix/.test(c));
  assert.ok(vial.length >= 1 && bench.length >= 1);
  for (const c of vial) assert.match(c, /Use Bloodvial of Rithva on another suffix 50 ex The Bloodmark takes that suffix's place\. At the Reforge it turns into one of the vial's Bloodforged mods, fractured\. An item gets one try: it takes one Bloodmark, and no mark at all once it has a fractured mod\. ⚠ Not confirmed in game: what the Reforge then gives\. Nobody has published the odds of a Bloodvial; the notes under the plan say what it counts on\.$/);
  // One Reforge turns both marks: the card says what each becomes and what each rests on, and tells no single result as all.
  const two = bench.filter(c => /Greater Forgemark in place of a (prefix|suffix)/.test(c)); assert.ok(two.length >= 1, 'a card with a Forgemark and the Bloodmark');
  for (const c of two) { assert.match(c, /Each Forgemark turns into a new random mod that is fractured: it stays for good\. The Bloodmark turns into one of the Bloodforged mods of Bloodvial of Rithva, fractured\. If that isn't one you asked for, this item can't get one any more\./); assert.doesNotMatch(c, /Then:/);
    assert.match(c, /⚠ Not confirmed in game: that the new mod comes on the side of the mod you marked, and with the usual odds\. ⚠ Not confirmed in game: how often the Bloodmark turns into each of the vial's mods\. Nobody has published those odds; the notes under the plan say what it counts on\.$/); }
  // The Bloodmark alone (a ring that wants nothing else, and no Forgemark currency with a price): what it turns into, and the two results with their chances.
  const E = priced({'Orb of Alchemy': 1, 'Orb of Transmutation': 0.3, 'Regal Orb': 1, 'Bloodvial of Rithva': 50}), ring = baseNamed(E, 'Ring'), x = {E, C: craft(E, ring, {want: [E.flatten(ring.mods.find(m => m.blood && /Storms/.test(m.tiers[0].val)), 0)], basePrice: 5, leftovers: true}), basePrice: 5};
  const lone = answer(E, x.C), alone = checkAnswer(x, lone, 'a Bloodvial alone').filter(c => /Reforge at the Reforging Bench 0 ex/.test(c)); assert.ok(alone.length >= 1);
  for (const c of alone) assert.match(c, /The Bloodmark turns into one of the Bloodforged mods of Bloodvial of Rithva, fractured: it stays for good\. If that isn't one you asked for, this item can't get one any more\. ⚠ Not confirmed in game: how often the Bloodmark turns into each of the vial's mods\./);
  // (A card for several items that differ in what else is on them tells no chances. The card of one item does.)
  const turn = plain(lone.plan.steps.find(s => s.kind === 'reforge')), [single] = read(E.context.V, {...lone, plan: {...lone.plan, steps: [turn]}}, {basePrice: 5});
  assert.match(single, /Then: 80% a Bloodforged modifier that was not asked for, fractured: the item cannot be finished · 20% hits Enemies in your Storms have -\(15–25\)% to all Elemental Resistances, fractured ⚠ Not confirmed in game/);
  // A miss ends the item, and its card says how it came to that.
  assert.ok(cards.some(c => /An item that can't be finished any more You get here when the Bloodmark turns into a Bloodforged mod you didn't ask for, which stays for good/.test(c)));
  // The vial is in the list with the price that was typed, and the note is under the cards.
  assert.match(list, /Bloodvial of Rithva ≈ [\d,.]+ ex ✏️/); assert.ok(view.plan.caveats.some(n => /^Bloodvial: Bloodvial of Rithva puts a Bloodmark in place of a suffix/.test(n)));
  // What else is on an item: the Bloodmark beside the Forgemarks.
  const V = page().context.V, none = {plain: 0, crafted: 0, desecrated: 0, fractured: 0}, at = marks => V.pvExtras({rarity: 'rare', on: [], fractured: [], crafted: [], toRemove: [], blockers: [], others: {prefix: none, suffix: none}, marks}, true);
  assert.equal(at({prefix: {plain: 0, greater: 0, perfect: 0}, suffix: {plain: 0, greater: 0, perfect: 0}, blood: 'Bloodvial of Rithva'}), 'a Bloodmark in place of a suffix');
  assert.equal(at({prefix: {plain: 0, greater: 1, perfect: 0}, suffix: {plain: 0, greater: 0, perfect: 0}, blood: 'Bloodvial of Rithva'}), 'a Greater Forgemark in place of a prefix and a Bloodmark in place of a suffix');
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
  const codes = [...new Set([...source.matchAll(/"([a-z]+(?:_[a-z]+)*)"/g)].map(m => m[1]))].filter(c => /_/.test(c) || c === 'forgemark' || c === 'bloodmark').filter(c => !/^essence_replace|^essence_upgrade/.test(c));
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

test('a mod marked to remove that is in the way of a wanted one is one mod on the card, not two', () => {
  const {E, C, V, view} = solved('a mod to remove that is in the way'), belt = C.base, [life, mana] = ['Life', 'Mana'].map(x => modNamed(belt, `#% increased Flask ${x} Recovery rate`)), marked = '#% increased Flask Mana Recovery rate (marked to remove)', extras = plan => plain(V.planCards(plan).flatMap(c => c.extras)), told = extras(view.plan);
  assert.ok(life.groups.some(g => mana.groups.includes(g)) && view.plan.steps.some(s => s.position.toRemove.length && s.position.blockers.length)); assert.ok(told.includes(marked), told.join('\n')); assert.ok(!told.some(x => x.includes(marked) && x.includes('in the way of')), told.join('\n'));
  // The same on the card for a pasted item (where a mod in the way that has no mark is told as before), and in a plan that has not been through the page.
  const kept = V.planKeep(E.solvePlan(C)), pasted = m => V.pvExtras(V.planStepFor(kept, {rarity: 'rare', mods: [modNamed(belt, '+# to maximum Life'), m].map(x => ({id: x.id, side: x.type, ti: x.tiers.length - 1}))}).position, true);
  assert.equal(pasted(mana), marked); assert.equal(pasted(life), `a mod in the way of ${C.targets[0].name}`); assert.deepEqual(extras(E.solvePlan(C)), told);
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

test('mod levels in words: the lowest mod, which one it is, or all there is to know, whatever it takes to keep other items out', () => {
  const {pvLevels} = page().context.V, none = {plain: 0, crafted: 0, desecrated: 0, fractured: 0}, low = {from: null, below: 60}, mid = {from: 60, below: 75}, top = {from: 75, below: null}, P = 'another prefix', S = 'another suffix', short = new Map([[2, new Set(['Cold'])]]);
  const item = (of, lowest, range, {prefix, suffix, id = 1, ...more} = {}, rest = {}) => ({id, position: {others: {prefix: {...none, ...prefix}, suffix: {...none, ...suffix}}, blockers: [], toRemove: [], levels: {of, lowest: lowest.map(what => ({what})), range, ...rest}, ...more}});
  const say = (items, others = [], omen = false) => pvLevels(items, others, omen, short);
  // One mod: its level says it all. Nothing is said where nothing else reads the same.
  const one = (range, more) => item(1, [S], range, {suffix: {plain: 1}, ...more}), other = [one(top)];
  assert.equal(say([one(low)]), ''); assert.equal(say([one(low)], [], true), 'mod level below 60'); assert.equal(say([one(low)], other), 'mod level below 60'); assert.equal(say([one(mid)], other), 'mod level 60 to 74'); assert.equal(say([one(top)], [one(low)]), 'mod level 75 or higher');
  assert.equal(say([one(mid), one(low)], other), 'mod level below 75'); assert.equal(say([one(low), one(top)], [one(mid)]), 'mod level below 60 or 75 or higher'); assert.equal(say([one(low), one(mid), one(top)], other), '', 'every level: nothing to say');
  assert.equal(say([one(low, {suffix: {plain: 1, fractured: 1}})], other), "the one that isn't fractured: mod level below 60"); assert.equal(say([one(low, {prefix: {crafted: 1}})], other), 'the other suffix: mod level below 60'); assert.equal(say([one(low, {unrevealed: true})], other), 'the other suffix: mod level below 60');
  // Several: the level of the lowest is enough where the other items have it elsewhere; else which one that is.
  const pair = (who, range, a, b) => item(2, who, range, {prefix: {plain: 1}, suffix: {plain: 1}}, {mods: [{what: P, ...a}, {what: S, ...b}]}), pLow = pair([P], low, low, mid), sLow = pair([S], low, mid, low), both = pair([P, S], low, low, low), high = pair([P, S], top, top, top);
  assert.equal(say([pLow], [high]), 'the lowest: mod level below 60'); assert.equal(say([pLow], [high], true), 'the lowest: the other prefix, mod level below 60', 'a card with the omen always says which'); assert.equal(say([pLow], [sLow]), 'the lowest: the other prefix, mod level below 60');
  assert.equal(say([both], [], true), 'the lowest: either one, mod level below 60'); assert.equal(say([pLow, pair([P], mid, mid, top)], [sLow]), 'the lowest: the other prefix, mod level below 75'); assert.equal(say([pLow, high], [sLow]), 'the lowest: the other prefix, mod level below 60; or either one, mod level 75 or higher');
  // An item with both below 60 fits "the lowest: the other prefix" too. Then every level is told.
  assert.equal(say([pLow], [both]), 'the other prefix: mod level below 60, the other suffix: 60 to 74'); assert.equal(say([both], [pLow]), 'both mod level below 60');
  assert.equal(say([item(2, [S], low, {suffix: {plain: 2}}, {mods: [{what: S, ...low}, {what: S, ...top}]})], [item(2, [S], low, {suffix: {plain: 2}}, {mods: [{what: S, ...low}, {what: S, ...low}]})]), 'one mod level below 60, the other 75 or higher');
  // Three and more: the lowest range that has one, what is in there, and how many are below the levels further up.
  const three = (who, range, counts, more) => item(3, who, range, {prefix: {plain: 1}, suffix: {plain: 2}, ...more}, {counts}), all = (it, near = three([P, S], it.position.levels.range, [])) => say([it], [near]);
  assert.equal(all(three([P], low, [{below: 60, count: 1}, {below: 75, count: 3}, {below: 80, count: 3}])), 'mod level below 60: only the other prefix; all below 75'); assert.equal(all(three([S], low, [{below: 60, count: 1}, {below: 75, count: 2}])), 'mod level below 60: only 1 of the other suffixes; 2 of the 3 below 75');
  assert.equal(all(three([P, S], low, [{below: 60, count: 2}])), 'mod level below 60: only the other prefix and 1 of the other suffixes'); assert.equal(all(three([P, S], mid, [{below: 60, count: 0}, {below: 75, count: 3}])), 'all mod level 60 to 74'); assert.equal(all(three([P, S], top, [])), 'all mod level 75 or higher');
  assert.equal(all(three([S], mid, [{below: 80, count: 2}])), 'mod level 60 to 74: only other suffixes, none lower; 2 of the 3 below 80'); assert.equal(all(three([P, S], low, [])), 'mod level below 60: the other prefix and at least one of the other suffixes');
  const four = item(4, [P, S], low, {prefix: {plain: 2}, suffix: {plain: 2}}, {counts: [{below: 60, count: 3}]}); assert.equal(say([four], [four]), 'mod level below 60: only other prefixes and other suffixes, 3 in all'); assert.equal(say([four], [], true), 'the lowest: any of them, mod level below 60');
  // One that is not counted is left out by name, or "both" and "all" would take it in.
  const lock = {prefix: {plain: 1}, suffix: {plain: 1, fractured: 1}}, two = (a, b, more) => item(2, a.below === b.below ? [P, S] : [P], low, lock, {mods: [{what: P, ...a}, {what: S, ...b}], ...more});
  assert.equal(say([two(low, low)], [two(low, mid)]), 'leaving out the fractured one, both mod level below 60'); assert.equal(say([two(low, mid), two(low, low)], [two(low, low)]), 'leaving out the fractured one, the other prefix: mod level below 60, the other suffix: 60 to 74; or both mod level below 60');
  assert.equal(say([two(low, low)], [], true), "the lowest that isn't fractured: either one, mod level below 60");
  assert.equal(say([item(3, [P, S], low, {prefix: {plain: 1, crafted: 1}, suffix: {plain: 2, fractured: 1}}, {counts: [{below: 60, count: 3}]})], [three([P, S], low, [])]), 'leaving out the crafted and fractured ones, all mod level below 60');
  // What the lowest one is called: a mod in the way of one you want, one that is a tier short of it, one of several, and one marked to remove.
  const cold = 'a modifier that blocks Cold', way = (count, id) => item(2, [cold], low, {id, suffix: {plain: 1}, blockers: [{side: 'suffix', blocks: ['Cold'], count}]}, {mods: [{what: cold, ...low}, {what: S, ...top}]});
  assert.equal(say([way(1)], [], true), 'the lowest: the mod in the way of Cold, mod level below 60'); assert.equal(say([way(1, 2)], [], true), 'the lowest: the mod one tier short of Cold, mod level below 60'); assert.equal(say([way(2)], [], true), 'the lowest: one of the mods in the way of Cold, mod level below 60');
  assert.equal(say([item(2, ['+# to Mana'], low, {suffix: {plain: 1, fractured: 1}, toRemove: ['+# to Mana']}, {mods: []})], [], true), "the lowest that isn't fractured: “+# to Mana”, mod level below 60");
});

test('results that read the same are told once, and one that changes nothing leads back to the card', () => {
  const {V, view} = solved('an essence above the item\'s level'), step = {...plain(view.plan.steps[0]), id: 7, results: [{chance: 0.3, what: 'another suffix', to: 1}, {chance: 0.2, what: 'another suffix', to: 2}, {chance: 0.4, what: 'loses A, then hits A / loses B, then hits B', to: 7}, {chance: 0.1, what: 'hits A / hits B', to: 3}]};
  assert.match(read(V, {...view, plan: {...view.plan, steps: [step]}}, {})[0], /Then: 50% another suffix · 40% back to this card · 10% hits A, or hits B$/);
});

test('the shopping list: rare tools are only named but paid for, and the first base is not', () => {
  const {V, view} = solved('an essence above the item\'s level'), list = (expectedCounts, expected) => text(V.planShoppingHTML({...view.plan, expectedCounts, expected}, 5));
  assert.match(list({'Orb of Transmutation': 10, 'Essence of the Body': 0.01, 'a fresh base': 2}, 12.391), /About 3 bases in all, counting the first\. After the first: ≈ 10 ex at your price of 5 ex each\..*×10 Orb of Transmutation.*Rarely needed \(fewer than 1 craft in 20\): Essence of the Body\. Together with the bases: ≈ 12 ex on average, the same as the plan's cost/);
});

test('no plan for want of a price: the answer names it and offers the price boxes', () => {
  const E = priced({'Omen of Dextral Exaltation': 1}), V = E.context.V, gloves = baseNamed(E, 'Gloves (STR)'), four = ['+#% to Fire Resistance', '+#% to Cold Resistance', '+#% to Lightning Resistance', '+# to Strength'].map(n => lowest(E, modNamed(gloves, n)));
  const view = E.solverForPage(craft(E, gloves, {want: four, leftovers: true, basePrice: 5}), {trials: 0}), said = V.planNoneHTML(view);
  assert.match(text(said), /^Your picks need a rune They only fit on one item with a rune in it, and there's no price for Artificer's Orb and Serle's Triumph\. Type what they cost under My prices/); assert.match(said, /class="btn sm ghost typeprices"/);
  // Any other answer without a plan keeps the engine's words and names what had no price.
  const ring = baseNamed(E, 'Ring'), life = modNamed(ring, '+# to maximum Life'), none = E.solverForPage(craft(E, ring, {remove: [E.flatten(life, 4)], want: [E.flatten(life, 3)], level: 30, rarity: 'rare'}), {trials: 0});
  assert.equal(none.plan.ok, false); assert.match(text(V.planNoneHTML(none)), /One price is missing: another item like yours .*Type what another item like yours costs.* Or a tool that was left out for want of a price would do it without: see below\. .*Skipped because there's no price: .*Sanguar Oil.*Type prices/);
  // On the page it stands alone: the tested strategies had no rune to work with. Without any other plan their table stays.
  const tested = {best: null, finals: [], tried: 1, minTrials: 100}; V.set(view, tested); assert.doesNotMatch(V.planAnswerHTML('', '', ''), /No reliable strategy found/); assert.match(V.planAnswerHTML('', '', ''), /Your picks need a rune/);
  V.set(none, tested); assert.match(text(V.planAnswerHTML('', '', '')), /One price is missing: another item like yours .*No reliable strategy found/);
  // Too much for the search: said plainly, with what can be done.
  const big = (left, recipe) => V.planNoneHTML({plan: {ok: false, reason: 'search-limited', detail: 'positions', leftOut: left}, html: 'ENGINE'}, recipe), rest = "No plan: this craft is too big It can lead to more different items than the planner can keep track of\\. That doesn't mean your item can't be made\\. You can: Pick fewer mods, or lower tiers\\. Get the rest later: put the half-finished item under Finish My Item\\. Tick “Extra mods may stay on the item”, or set “I need” to fewer than all of your picks\\.";
  assert.match(text(big()), new RegExp(`^${rest}$`)); assert.match(text(big([], true)), new RegExp(`^${rest} Or use the recipe below\\. It was tested for this craft, but it can cost more than a plan would\\.$`)); assert.match(text(big(['Sanguar Oil'])), /Skipped because there's no price: Sanguar Oil\./); assert.doesNotMatch(big(), /ENGINE|longer|minute/);
  const tooBig = {plan: {ok: false, reason: 'search-limited', detail: 'positions'}}; V.set(tooBig, {best: {S: {label: 'Chaos spam'}, n: 100, ok: 100, mean: 50}, finals: []}); assert.match(text(V.planAnswerHTML('RECIPE', '', '')), /Or use the recipe below\..* RECIPE$/); V.set(tooBig, null); assert.doesNotMatch(V.planAnswerHTML('', '', ''), /recipe below/); V.set(null, null);
  for (const label of ['Extra mods may stay on the item', 'I need <select id="atleast">', 'Finish My Item']) assert.ok(html.includes(label), label);
});

test('the price boxes open on what the plan had to skip, say "no live price", and never make one up', () => {
  const E = priced({'Chaos Orb': 12}), panel = {style: {display: ''}}, box = {}, live = {'Chaos Orb': 12, 'Divine Orb': 300};
  E.context.V.set({plan: {leftOut: ['Sanguar Oil', 'Vermilion Gold'], tools: ['Chaos Orb', 'a fresh base']}, runes: ["Serle's Triumph"]}, null);
  inPage(E, 'function renderPriceRows', 'function setManual', 'renderPriceRows', {$: sel => sel === '#pricebook' ? panel : sel === '#pricerows' ? box : {value: ''},
    manualAll: {L: {'Regal Orb': {amount: 2, unit: 'exalted'}}}, league: () => 'L', liveSaved: () => ({byName: live}), priceNames: null})();
  const shown = [...box.innerHTML.matchAll(/data-name="([^"]*)".*?<span class="pl">([^<]*)<\/span>\s*<input[^>]*value="([^"]*)"/gs)].map(m => [m[1].replace(/&#39;/g, "'"), m[2], m[3]]);
  assert.deepEqual(shown, [['Sanguar Oil', 'no live price', ''], ["Serle's Triumph", 'no live price', ''], ['Vermilion Gold', 'no live price', ''], ['Regal Orb', 'no live price', '2'], ['Chaos Orb', 'live ≈ 12 ex', ''], ['Divine Orb', 'live ≈ 300 ex', ''], ['Orb of Annulment', 'no live price', '']]);
});

test('on random crafts with everything priced: every answer can be drawn, its list adds up, and the cards alone lead to the plan\'s step', t => {
  // (Item level 44 or more. Below 36 an Upgrading Forgemark makes "one tier too low" a kind of its own, and an Orb of
  // Alchemy can lead to such an item without the engine saying so: see pvShort.)
  const E = page(), kinds = new Set(), notes = new Set(); setPrices(E, {...MARKETS.LIVE_LIKE, 'Omen of Whittling': 60}, {orb: 1, omen: 40, ess: 6, bone: 3, rune: 170, mark: 15});
  let plans = 0, drawn = 0, lost = 0; const seen = {};
  for (; drawn < 60 && plans < 24; drawn++) {
    const R = prng(SHIFT + 7000 + drawn), base = pick(R, Object.values(E.BASES)), level = pick(R, [44, 64, 75, 82]), start = R() < 0.6 ? randomStart(E, R, base, level, {}) : null;
    const usable = base.mods.filter(m => !m.des && (m.essOnly ? m.ess.some(e => !e.alt) : m.tiers.some(x => x.ilvl <= level))), taken = new Set((start ? start.mods : []).flatMap(m => m.groups)), want = [];
    for (let i = 0; i < 20 && want.length < 2; i++) { const m = pick(R, usable); if (m.groups.some(g => taken.has(g)) || want.some(w => w.type === m.type)) continue; m.groups.forEach(g => taken.add(g)); want.push(lowest(E, m)); }
    const keep = start ? start.mods.filter((m, i) => m.fractured || i === 0) : [], remove = start ? start.mods.filter(m => !keep.includes(m)) : [], basePrice = R() < 0.7 ? 5 : null, startPrice = start ? 20 : null;
    const C = craft(E, base, {keep, remove, want, level, rarity: start ? start.rarity : 'normal', leftovers: R() < 0.6, basePrice, startPrice}), view = answer(E, C, 5);
    if (!view.plan.ok) continue;
    plans++; checkAnswer({E, C, basePrice, startPrice, finish: !!start}, view, `craft ${drawn} (${base.name})`);
    for (const [what, n] of Object.entries(readAlong({E}, view.plan, SHIFT + drawn, 150, `craft ${drawn} (${base.name})`))) seen[what] = (seen[what] || 0) + n;
    for (const s of view.plan.steps) { if (s.kind) kinds.add(s.kind); if (s.position.dead) lost++; (s.unconfirmed || []).forEach(c => notes.add(c)); }
  }
  t.diagnostic(`${drawn} crafts drawn, ${plans} answers; steps: ${[...kinds].sort().join(', ')}; notes: ${[...notes].sort().join(', ')}; ${lost} list an item that cannot be finished; read along: ${JSON.stringify(seen)}`);
  assert.ok(plans >= 15 && kinds.has('mark') && lost > 0 && seen.listed > 500, `${plans} answers, ${lost} with a lost item, ${seen.listed} items read`);
});
