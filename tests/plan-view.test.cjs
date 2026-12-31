'use strict';
// What the player sees: the worked-out plan as cards, its shopping list, the base price, and the older recipe under it.
const test = require('node:test'), assert = require('node:assert/strict');
const {setPrices} = require('./support/fixed-prices.cjs');
const {MARKETS} = require('./support/markets.cjs');
const {read, html, cut, text, plain, page, inPage, answer, CRAFTS, priced, baseNamed, modNamed, craft, lowest} = require('./support/page-kit.cjs');
function ring(E, basePrice) {
  const b = E.BASES['1'], pick = id => E.flatten(b.mods.find(m => m.id === id), 2);
  setPrices(E, MARKETS.LIVE_LIKE); E.PRICES.basePrice = basePrice;
  return Object.assign(E.planContext(b, [], [], [pick('5042'), pick('5037')], 82, 'normal', 'custom', basePrice == null ? {} : {basePrice}), {league: 'challenge'});
}

test('misses that call for the same step become one card, and nothing reachable is lost', () => {
  const E = page(), V = E.context.V, view = E.solverForPage(ring(E, 5)), cards = V.planCards(view.plan);
  const open = view.plan.steps.filter(s => !s.done);
  assert.equal(cards.reduce((n, c) => n + c.merged, 0), open.length);
  assert.ok(cards.length < open.length);
  assert.equal(cards.filter(c => c.kind === 'restart' && c.position.rarity === 'magic' && !c.position.on.length).length, 1);
  for (const s of open) assert.ok(cards.some(c => c.step === s.step && c.position.rarity === s.position.rarity && String(c.position.on) === String(s.position.on)));
  // A card made from several positions must not show the odds of only one of them.
  const merged = text(V.planViewHTML(view, {basePrice: 5})).split('Magic item with none of your mods')[1].split(' Magic item with ')[0];
  assert.match(merged, /Start over on a fresh base/); assert.doesNotMatch(merged, /Then:/);
});
test('the plan leads with its cost and its check, and asks for a base price only when there is none', () => {
  const E = page(), V = E.context.V, view = E.solverForPage(ring(E, 5)), shown = text(V.planViewHTML(view, {basePrice: 5}));
  // (Some tools have no price in this market: they are named at once, and the plan is the cheapest with the others.)
  assert.ok(view.plan.provenCheapest && view.plan.leftOut.length); assert.match(shown, /^Cheapest plan with the tools that have a price 8\d ex average cost, start to finish \(first base not counted\) Skipped because there's no price: /);
  assert.match(shown, /Checked by playing it 300 times: \d+ ex on average, give or take \d/);
  assert.doesNotMatch(shown, /Tip:/);
  // Where the plan can be asked, the box for the item comes first, and it is for what no card fits, too.
  const boxed = V.planViewHTML(view, {basePrice: 5, ask: true}); assert.ok(boxed.indexOf('<textarea id="askitem"') > boxed.indexOf('<b>Goal:</b>') && boxed.indexOf('<textarea id="askitem"') < boxed.indexOf('<div class="step">'));
  assert.match(text(boxed), /After every step: copy your item in the game \(Ctrl\+C\) and paste it here\. You get the one next step for exactly that item\. .*Show every situation/); assert.match(text(boxed), /situations you'll meet most often\. If no card fits your item, paste it into the box above\. Stop when/);
  assert.match(shown, /After every step, look at your item, find the card that matches/); assert.match(shown, /situations you'll meet most often\. Stop when/); assert.doesNotMatch(shown, /paste/);
  const none = E.solverForPage(ring(E, null));
  const cheap = {...none, plan: Object.assign(Object.create(none.plan), none.plan, {expected: 500})}; assert.match(text(V.planViewHTML(cheap, {basePrice: null})), /first base not counted.*Tip: type what a new base costs/);
  // On a dear craft it is a warning right under the cost, once, and no tip.
  const dear = {...none, plan: Object.assign(Object.create(none.plan), none.plan, {expected: 2e6})}, loud = V.planViewHTML(dear, {basePrice: null});
  assert.match(text(loud), /first base not counted\).*This cost may be far too high: no price is typed for a new base\..*Do this first/); assert.doesNotMatch(text(loud), /Tip: type what a new base costs/);
  assert.equal(loud.split('typebase').length, 2);
  assert.doesNotMatch(text(V.planViewHTML(dear, {basePrice: 5})), /may be far too high/); assert.doesNotMatch(text(V.planViewHTML(dear, {basePrice: null, startPrice: 5, finish: true})), /may be far too high/);
});
test('a new item says which item level its base needs, and for which mods', () => {
  const E = page(), V = E.context.V, C = ring(E, 5), view = E.solverForPage(C), levels = C.targets.map(t => t.ilvl), most = Math.max(...levels);
  assert.equal(view.plan.neededLevel.level, most); assert.deepEqual([...view.plan.neededLevel.names], C.targets.filter(t => t.ilvl === most).map(t => t.name));
  assert.match(text(V.planViewHTML(view, {basePrice: 5})), new RegExp(`Item level: get a base of item level ${most} or higher\\. .* This plan is for item level 82\\.`));
  assert.doesNotMatch(text(V.planViewHTML(view, {basePrice: 5, finish: true})), /Item level:/);
  // What an essence gives needs no level, unless the craft keeps essences within the item's.
  const need = (t, below) => E.context.neededItemLevel({targets: [t], itemLvl: 82, essencesBelowLevel: below});
  const given = {name: 'x', ilvl: 60, essence: 'Essence', essLevel: 45}, strict = below => E.context.neededItemLevel({targets: [given], itemLvl: 82, essencesBelowLevel: below}, true);
  assert.equal(need(given, true).level, 60, 'as a roll'); assert.equal(strict(true), null); assert.equal(strict(false).level, 45); assert.equal(need({...given, crafted: true}, true), null); assert.equal(need({name: 'x', ilvl: 60}, true).level, 60);
  assert.equal(need({name: 'x', ilvl: 60, isKeeper: true}, true), null);
});
test('one card at a time: with the box for the item there, the other cards are folded, and each step says what it is for', () => {
  const E = page(), V = E.context.V, view = E.solverForPage(ring(E, 5)), asks = V.planViewHTML(view, {basePrice: 5, ask: true}), plain = V.planViewHTML(view, {basePrice: 5});
  const fold = asks.indexOf('<details class="everycard">'); assert.ok(fold > asks.indexOf('id="askitem"') && fold < asks.indexOf('<div class="step">')); assert.ok(asks.indexOf('</details>', asks.lastIndexOf('<div class="step">')) > 0);
  assert.match(text(asks), /Show every situation \(\d+ cards\) You don't need these if you paste your item\. Your item decides the card/);
  assert.equal(plain.includes('everycard'), false, 'with no box for the item the cards are the way, and are open');
  // What the first step is for is said where it stands. (A step with a reason of its own, and a way out, need no other.)
  const first = V.planCards(view.plan)[0]; assert.equal(first.kind, 'transmute'); assert.match(text(asks), /Do this first Use .*? ex This makes the item Magic with a random mod, to try to hit a mod you want\./);
  // A long list of what else is on an item is folded, a short one is not.
  const long = {...first, position: {...first.position, rarity: 'rare', on: []}, kind: 'chaos', step: 'Chaos Orb', results: [], extras: Array.from({length: 9}, (_, i) => `${i + 1} other prefixes and a mod in the way`)};
  assert.match(V.planCardHTML(long, 1), /<details class="alsoon"><summary>What else can be on it<\/summary>/); assert.doesNotMatch(V.planCardHTML({...long, extras: ['1 other prefix']}, 1), /alsoon/); assert.match(text(V.planCardHTML(long, 1)), /This swaps one random mod for a new one, to try to hit a mod you want\./);
});
test('the shopping list comes from the new plan, counts bases apart, and leaves the old plan\'s list alone', () => {
  const E = page(), V = E.context.V, view = E.solverForPage(ring(E, 5)), before = JSON.stringify(V.tally());
  const shown = text(V.planShoppingHTML(view.plan, 5));
  assert.match(shown, /About \d+ bases in all, counting the first/); assert.match(shown, /Greater Orb of Transmutation/);
  assert.doesNotMatch(shown, /×\d+ 🦴 new/);
  assert.equal(JSON.stringify(V.tally()), before);
});
test('the older recipe is folded under a plan, and is the answer when there is no plan', () => {
  const E = page(), V = E.context.V, view = E.solverForPage(ring(E, 5));
  V.set(view, null);
  const led = V.planAnswerHTML('<i>OLD STEPS</i>', '', '<i>OLD LIST</i>');
  assert.ok(led.includes('Cheapest plan') && led.indexOf('Cheapest plan') < led.indexOf('<details class="oldplan">') && led.indexOf('<details') < led.indexOf('OLD STEPS'));
  V.set({plan: {ok: false}, html: '<i>NO PLAN</i>'}, null);
  const old = V.planAnswerHTML('<i>OLD STEPS</i>', '', '<i>OLD LIST</i>');
  assert.match(old, /NO PLAN.*OLD STEPS.*OLD LIST/); assert.doesNotMatch(old, /<details/);
});
test('base prices: zero is a price, nonsense is not, other currencies need a rate', () => {
  const V = page().context.V;
  assert.equal(V.basePriceExalted({amount: 0, unit: 'exalted'}, {}), 0); assert.equal(V.basePriceExalted({amount: 2, unit: 'divine'}, {divine: 300}), 600);
  assert.equal(V.basePriceExalted({amount: 2, unit: 'divine'}, {}), null); assert.equal(V.basePriceExalted(undefined, {}), null);
  for (const [a, u] of [[-1, 'exalted'], [NaN, 'exalted'], ['5', 'exalted'], [1, 'gold'], [Infinity, 'chaos']]) assert.ok(V.baseProblem(a, u));
  assert.deepEqual(plain(V.cleanBases({L: {1: {amount: 5, unit: 'exalted'}, nope: {amount: 1, unit: 'exalted'}, 2: {amount: -1, unit: 'exalted'}}, M: 3})), {L: {1: {amount: 5, unit: 'exalted'}}});
  assert.deepEqual(plain(V.cleanBases(null)), {});
});
test('the plan sockets a rune by itself: the old boxes are gone, and what is left says what is in the item and what the plan may do', () => {
  assert.doesNotMatch(html, /id="(serles|astrids)(row)?"|5th mod comes from/);
  assert.match(html, /<input id="anyrune" type="checkbox" checked>/); assert.match(html, /<input id="hasserles" type="checkbox">/); assert.match(html, /<input id="hasastrids" type="checkbox">/);
  // Both ways to Generate go through the same options (tests/input-state.test.cjs looks at what they give).
  assert.equal(html.match(/\{\.\.\.runeOptions\([^\n]*\),\.\.\.goal[,}]/g).length, 2);
  assert.match(html, /canSocket:canSocketAugment\(b\),essencesBelowLevel:essences,jewel:!!b\.jewel,/);
});
test('a rune is tried by default, in one search with everything else, and trying it never makes the plan dearer', () => {
  // Body armour has two sockets. With the runes allowed there are several times as many items: the smallest search comes first, and what it found stands whatever becomes of the other.
  const make = (more, limit) => { const x = priced({'Exalted Orb': 1, 'Chaos Orb': 5, "Serle's Triumph": 60, "Astrid's Creativity": 60, "Artificer's Orb": 1, 'Scarlet Hide': 2, 'Incurable Hide': 5}), vest = baseNamed(x, 'Body Armour (DEX)'), C = craft(x, vest, {want: [lowest(x, modNamed(vest, '+# to maximum Life'))], basePrice: 5, leftovers: true, ...more}), calls = [], solve = x.context.solvePlanWork; x.context.solvePlanWork = function* (c, o) { calls.push(!!c.runes); return yield* solve(c, o); }; return {...x.context.V.planForPage(C, {trials: 0, ...limit}), calls}; };
  const without = make({}), all = make({runeSteps: true}); assert.deepEqual([without.calls, all.calls], [[false], [true]]); assert.ok(all.plan.ok && all.plan.expected <= without.plan.expected * (1 + 1e-9)); assert.equal(all.plan.runesDropped, undefined);
  // No room for them: the plan without, and it says what is missing.
  const little = make({runeSteps: true}, {maxStates: without.plan.positions}); assert.equal(little.plan.runesDropped, true); assert.ok(Math.abs(little.plan.expected - without.plan.expected) < 1e-9 * without.plan.expected); assert.match(text(page().context.V.planViewHTML(little, {basePrice: 5})), /^Best plan found for this craft .*The search had no room for runes\./);
});
test('copied steps are the cards of the plan, as plain text', () => {
  const E = page(), V = E.context.V, {plan} = E.solverForPage(ring(E, 5)), copied = V.planText(plan, 'Craft: Ring');
  assert.equal(copied.split('\n').filter(l => /^\d+\. /.test(l)).length, V.planCards(plan).length);
  assert.match(copied, /1\. A fresh Normal base: use Greater Orb of Transmutation/); assert.match(copied, /start over on a fresh base/);
  assert.doesNotMatch(copied, /<|&[a-z]+;/);
  assert.match(html, /function planToText\(\)\{\n  if\(SOLVED&&SOLVED\.plan&&SOLVED\.plan\.ok\) return planText\(/);
});
test('the plan says when to stop, for every kind of goal', () => {
  const V = page().context.V, stop = goal => V.planStop({goal});
  assert.equal(stop({wanted: 2, atLeast: 2, must: [], leftovers: false}), 'Stop when every mod you want is on and nothing else is.');
  assert.equal(stop({wanted: 2, atLeast: 2, must: [], leftovers: true}), 'Stop when every mod you want is on. Extra mods can stay.');
  assert.equal(stop({wanted: 4, atLeast: 3, must: ['A', 'B'], leftovers: true}), 'Stop when at least 3 of your 4 mods are on, including A and B. Extra mods can stay.');
  const E = page(), C = ring(E, 5), strict = E.solverForPage(C).plan.expected, loose = E.solverForPage(Object.assign(ring(E, 5), {leftovers: true}));
  assert.ok(loose.plan.expected < strict); assert.match(text(E.context.V.planViewHTML(loose, {basePrice: 5})), /Goal: Every mod you want is on\. Extra mods can stay\./);
});
test('both goal settings and the must-have marks are saved and loaded, and older crafts load as before', () => {
  assert.match(html, /leftovers:\$\("#leftovers"\)\.checked, atLeast:/); assert.match(html, /checked=c\.leftovers===true/); assert.match(html, /mustEl\.checked=p\.must===true/);
  // A must-have box is a flag, never a picked modifier.
  assert.equal(html.match(/input\[type=checkbox\]:checked"\)/g), null);
});
test('the craft is worked out in a worker, which stays to be asked, and on the page itself when a worker cannot run', async () => {
  const E = page(), C = ring(E, 5), code = cut('// Works the order out in a background worker', '// One search, shown when it is done.');
  const vm = require('node:vm'), run = (Worker, ctx, signal, told) => { Object.assign(E.context, {Worker, setTimeout}); vm.runInContext(code + ';globalThis.solveCraft=solveCraft;', E.context); return E.context.solveCraft(ctx, signal, told); };
  const recipe = {base: '1', rest: [82, C.start, C.targets, [], 'custom', {basePrice: 5}]};
  let sent, ended = 0, found = true, stops = 0;
  class Good { postMessage(m) { if (m.stop) { stops++; return; } if (!m.ask) { sent = m; setTimeout(() => this.onmessage({data: {id: 1, word: {what: 'list', done: 7}}}), 0); } setTimeout(() => this.onmessage({data: !m.ask ? {id: 1, solved: {plan: {ok: found, expected: 1}}} : m.ask[0] === 'bad' ? {id: m.id, error: 'x'} : {id: m.id, answers: m.ask.map(x => `for ${x}`)}}), m.ask && m.ask.length > 1 ? 5 : 1); } terminate() { ended++; } }
  const words = [], first = await run(Good, Object.assign(C, {recipe}), undefined, w => words.push(w.done)).answer; assert.equal(first.plan.expected, 1); assert.equal(ended, 0, 'it stays'); assert.deepEqual(words, [7], 'how far it is goes to the page');
  // Each question gets its own answer, whichever comes first.
  assert.deepEqual(plain(await Promise.all([first.ask(['a', 'b']), first.ask(['c'])])), [['for a', 'for b'], ['for c']]); await assert.rejects(first.ask(['bad'])); first.close(); assert.equal(ended, 1);
  found = false; assert.equal((await run(Good, C).answer).plan.ok, false); assert.equal(ended, 2, 'without a plan there is nothing to ask'); found = true; ended = 1;
  assert.equal(sent.args.base, '1'); assert.equal(sent.league, 'challenge'); assert.equal(sent.prices.basePrice, 5); assert.ok(sent.prices.byName['Regal Orb'] > 0); assert.equal(sent.options, undefined, 'no limit of time goes along');
  // Told to stop, the worker is, and its answer is waited for.
  { const s = run(Good, C); s.stop(); assert.equal(stops, 1); assert.equal((await s.answer).plan.expected, 1); }
  // What the plan costs when it is played on comes later, once.
  { let worker; class Checks extends Good { constructor() { super(); worker = this; } } const got = await run(Checks, C).answer; worker.onmessage({data: {id: 1, checked: {tries: 5, cost: 2}}}); assert.deepEqual(plain(await got.checked), {tries: 5, cost: 2}); }
  // Failing to start, failing to load and answering with an error all give the page's own answer, a slice at a time.
  class NoStart { constructor() { throw Error('blocked'); } }
  class NoLoad { postMessage() { setTimeout(() => this.onerror({}), 0); } terminate() {} }
  class Broken { postMessage() { setTimeout(() => this.onmessage({data: {id: 1, error: 'x'}}), 0); } terminate() {} }
  for (const W of [undefined, NoStart, NoLoad, Broken]) { const own = await run(W, C).answer; assert.ok(own.plan.expected > 50); assert.equal(own.plan.solution, undefined); assert.match((await own.ask([{rarity: 'normal', runes: [], mods: []}]))[0].step, /^\S.*Orb of Transmutation/); own.close(); }
  // The page's own answer has what only the full table of positions shows, too (steps[].unlike). And it can be stopped as well.
  const x = CRAFTS['Omen of Whittling on several mods'](); Object.assign(x.E.context, {Worker: undefined, setTimeout}); vm.runInContext(code + ';globalThis.solveCraft=solveCraft;', x.E.context);
  const whole = await x.E.context.solveCraft(x.C).answer; whole.close(); assert.ok(whole.plan.steps.some(s => s.unlike)); { const s = x.E.context.solveCraft(x.C); s.stop(); const {plan} = await s.answer; assert.ok(plan.stopped || plan.reason === 'stopped'); }
  const stop = new AbortController(); class Slow { postMessage() {} terminate() { ended++; } }
  ended = 0; const waiting = run(Slow, C, stop.signal).answer; stop.abort(); assert.equal(await waiting, null); assert.equal(ended, 1);
  // A worker that breaks later on: what was asked is told so.
  let live; class Later extends Good { constructor() { super(); live = this; } postMessage(m) { if (m.ask) setTimeout(() => this.onerror({}), 0); else super.postMessage(m); } } await assert.rejects((await run(Later, C).answer).ask(['a']), /the plan is gone/); assert.ok(live);
});
// core: how the solver core is: there, not to be loaded, or not to be started (as where WebAssembly is turned off).
for (const core of ['there', 'missing', 'broken']) test(`the worker loads the engine files in page order, gives the same answer, checks it on and can be stopped (the solver core: ${core})`, async () => {
  const vm = require('node:vm'), files = [], out = []; const box = vm.createContext({setTimeout, clearTimeout, console, postMessage: m => out.push(m), ...(core === 'there' ? {atob} : {})});
  box.importScripts = (...names) => { if (names.some(f => /^solver-core/.test(f))) { assert.deepEqual(names, ['solver-core-wasm.js', 'solver-core.js']); if (core === 'missing') throw Error('NetworkError'); vm.runInContext(names.map(read).join('\n'), box); return; } files.push(...names); vm.runInContext(names.map(read).join('\n') + '\nglobalThis.PRICES=PRICES;', box); };
  vm.runInContext(read('solve-worker.js'), box); const until = async test => { for (let k = 0; k < 6000; k++) { const m = out.find(test); if (m) return m; await new Promise(done => setTimeout(done, 5)); } throw Error('the worker says nothing'); }, sent = async data => { out.length = 0; box.onmessage({data}); return until(m => m.id === data.id && (m.solved || m.error)); };
  const order = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map(m => m[1]);
  assert.deepEqual(files, order.filter(f => files.includes(f))); assert.equal(vm.runInContext('!!solverCore', box), core === 'there');
  const E = page(), C = ring(E, 5), {loaded, byName, meta, rates, display, league, ts, basePrice} = E.PRICES, same = E.solverForPage(C);
  const first = {args: {base: '1', rest: [82, C.start, C.targets, [], 'custom', {}]}, league: 'challenge', prices: plain({loaded, byName, meta, rates, display, league, ts, basePrice})}, got = await sent({id: 7, ...first});
  assert.equal(vm.runInContext('solverCore?solverCore.used>0 && !solverCore.failed:null', box), core === 'there' ? true : null);
  assert.equal(got.error, undefined); assert.equal(got.solved.plan.expected, same.plan.expected); assert.equal(got.solved.sim.mean, same.sim.mean); assert.equal(got.solved.plan.solution, undefined); structuredClone(got.solved);
  // Then it plays the plan on, to check its cost: that comes once, and holds here to a part in 500.
  const {checked} = await until(m => m.checked); assert.ok(checked.cost === null && checked.margin < 0.002 && checked.tries >= 150, JSON.stringify(checked));
  // It keeps the plan, and says what that does with single items: the same as on the page.
  const V = E.context.V, kept = V.planKeep(same.plan), items = [{rarity: 'normal', runes: [], mods: []}, {rarity: 'magic', runes: [], mods: [{id: C.targets[0].id, side: C.targets[0].type, ti: 0}]}, {rarity: 'magic', runes: [], mods: [{id: C.targets[0].id, side: C.targets[0].type, ti: 0}, {id: C.targets[0].id, side: C.targets[0].type, ti: 0}]}];
  box.onmessage({data: {id: 11, ask: items}}); const said = out.pop(); assert.equal(said.id, 11); structuredClone(said.answers); assert.deepEqual(plain(said.answers), plain(items.map(x => V.planStepFor(kept, x)))); assert.match(said.answers[0].step, /Orb of Transmutation/); assert.equal(said.answers[2].outside, 'illegal');
  // A desecrated target is not in the number, and the worker has to say so like the page does.
  const des = E.flatten(E.BASES['1'].mods.find(m => m.des), 0);
  assert.equal((await sent({id: 9, args: {base: '1', rest: [82, C.start, C.targets, [], 'custom', {}], desTargets: [des], plan: {targets: [...C.targets, des]}}, league: 'challenge', prices: {}})).solved.plan.conditional, true);
  assert.ok((await sent({id: 8, args: {base: 'nope', rest: []}, prices: {}})).error);
  // Its plan makes the same cards as one that was worked out on the page. What they need of the plan's own tables comes along: at which mod
  // levels an item takes another step (steps[].unlike), and which mod in the way is one that has its name on the card already (blockers[].named).
  for (const [name, has] of [['Omen of Whittling on several mods', s => s.unlike], ['a mod to remove that is in the way', s => s.position.blockers.some(b => b.named)]]) {
    const {E: F, C: D, startPrice} = CRAFTS[name](), base = Object.keys(F.BASES).find(k => F.BASES[k] === D.base), W = F.context.V, own = answer(F, D, 0).plan, cards = plan => plain(W.planCards(plan).map(c => [W.pvItem(c), c.extras, c.step, c.toGo]));
    const data = {id: 10, args: {base, rest: [D.itemLvl, D.start, D.targets, [], 'finish', {leftovers: true, startPrice}], plan: D.plan}, league: 'challenge', prices: {...plain({...F.PRICES}), basePrice: null}, options: {trials: 0}};
    const aside = structuredClone((await sent(data)).solved.plan); assert.equal(aside.expected, own.expected); assert.ok(aside.steps.some(s => !s.position.dead && has(s)), name); assert.deepEqual(plain(aside.steps.map(s => s.unlike || null)), plain(own.steps.map(s => s.unlike || null))); assert.deepEqual(cards(aside), cards(own), name);
    // While it searches it says how far it is, and it hears when it is told to stop.
    if (has({unlike: true, position: {blockers: []}})) { out.length = 0; box.onmessage({data: {...data, id: 12}}); const word = await until(m => m.word); assert.equal(word.id, 12); assert.doesNotMatch(V.planWord(word.word), /undefined/); box.onmessage({data: {stop: true}}); const {solved} = await until(m => m.solved && m.id === 12); assert.ok(solved.plan.stopped || solved.plan.reason === 'stopped' || solved.plan.expected === own.expected); }
  }
});

test('another item like the starting one: its own card, its own shopping row, and a tip only where it helps', () => {
  const E = page(), V = E.context.V, b = E.BASES['1'], pick = (id, tier) => E.flatten(b.mods.find(m => m.id === id), tier);
  setPrices(E, MARKETS.LIVE_LIKE);
  const solve = startPrice => Object.assign(E.solverForPage(Object.assign(E.planContext(b, [pick('5042', 2)], [], [pick('5037', 2), pick(b.mods.find(m => !m.des && /to Cold Resistance/.test(m.name)).id, 2)], 82, 'magic', 'finish', {startPrice, leftovers: true}), {league: 'challenge'})), {startPrice, finish: true});
  const view = solve(5), shown = text(V.planViewHTML(view, {basePrice: null, startPrice: 5, finish: true}));
  assert.ok(view.sim.counts['base:start'] > 0, 'the plan buys again');
  assert.match(shown, /average cost, from the item you have/);
  assert.match(shown, /Start over: buy another one like the item you started with/);
  assert.doesNotMatch(shown, /Tip:|Use start over|first base not counted/);
  const list = text(V.planShoppingHTML(view.plan, null, 5));
  assert.match(list, /About \d+ items like the one you start with, counting the first\. After the first: ≈ \d+ ex at your price of 5 ex each/);
  assert.doesNotMatch(list, /base:start|fresh base|No price|NaN/);
  assert.match(V.planText(view.plan, 'Ring'), /start over: buy another one like the item you started with/);
  const none = solve(null);
  assert.match(text(V.planViewHTML(none, {basePrice: 5, startPrice: null, finish: true})), /This cost may be far too high: no price is typed for another item like this one\. .*Type that price/);
  assert.ok(none.plan.expected > view.plan.expected, 'buying again made this craft cheaper');
});
test('the page sends the price of another item to the engine, saves it with the craft, and forgets it for another item', () => {
  assert.match(html, /"finish",\{\.\.\.runeOptions\([^{}]*\),\.\.\.goal,startPrice:again\.ex,\.\.\.kindOption\(\)\}/);      // (and which base of its class the item is)
  assert.match(html, /startPrice:mode==="finish"\?startEntry\(\):null/);
  assert.match(html, /baseSel\.addEventListener\("change",\(\)=>\{ clearStartPrice\(\); .*applyBasePrice\(\); \}\)/);
  assert.match(cut('function setMode', '\n}\n'), /clearStartPrice\(\)/);
  assert.match(cut('function resetImportedState', '\n}\n'), /clearStartPrice\(\)/);
});

test('desecration: with a chance the bone and the reveal are on the cards; without one the plan says what a try costs', () => {
  const E = page(), V = E.context.V, b = E.BASES['1'], pick = (id, tier) => E.flatten(b.mods.find(m => m.id === id), tier);
  setPrices(E, MARKETS.LIVE_LIKE); E.PRICES.basePrice = 5;
  const des = E.flatten(b.mods.find(m => m.des && m.type === 'suffix' && m.faction), 0);
  const solve = desChance => { const C = Object.assign(E.planContext(b, [], [], [pick('5042', 2)], 82, 'normal', 'custom', {leftovers: true, desChance, basePrice: 5}), {league: 'challenge'}); C.desTargets = [des]; return E.solverForPage(C); };
  const view = solve(0.5), html1 = V.planViewHTML(view, {basePrice: 5}), shown = text(html1);
  assert.match(shown, /Use \w+ Collarbone with Omen of Dextral Necromancy/);
  assert.match(shown, /an unrevealed desecrated mod/);
  assert.match(shown, /Reveal at the Well of Souls/); assert.doesNotMatch(shown, /Use reveal|isn't in this cost/);
  assert.match(shown, /Desecration:.*at the chance you typed/);
  assert.match(text(V.planShoppingHTML(view.plan, 5)), /\w+ Collarbone/);
  assert.match(V.planText(view.plan, 'Ring'), /: reveal at the Well of Souls/);
  // Once the bone is on the cards, the older one-try section moves under the older recipe.
  V.set(Object.assign(view, {finish: false}), null);
  const answer = V.planAnswerHTML('RECIPE', 'ONE-TRY-SECTION', 'LIST');
  assert.ok(answer.indexOf('ONE-TRY-SECTION') > answer.indexOf('<details class="oldplan">'));
  const none = solve(null); V.set(Object.assign(none, {finish: false}), null);
  assert.match(text(V.planViewHTML(none, {basePrice: 5})), /isn't in this cost.*Each try costs/);
  const open = V.planAnswerHTML('RECIPE', 'ONE-TRY-SECTION', 'LIST');
  assert.ok(open.indexOf('ONE-TRY-SECTION') < open.indexOf('<details class="oldplan">'));
});
test('the reveal chance is a percentage the user types: checked, sent, saved, and forgotten for another base', () => {
  const field = {value: '', validity: {badInput: false}}, code = cut('function readDesChance', 'function showDesRow');
  const read = v => { field.value = v; return plain(new Function('$', code + '; return readDesChance();')(() => field)); };
  assert.deepEqual(read(''), {chance: null}); assert.deepEqual(read('25'), {chance: 0.25}); assert.deepEqual(read('100'), {chance: 1});
  for (const bad of ['0', '-5', '101', 'abc']) assert.match(read(bad).why, /above 0 and up to 100/, bad);
  field.validity.badInput = true; assert.match(read('').why, /above 0/);
  assert.match(html, /desChance:\$\("#deschance"\)\.value\.trim\(\)===""\?null/);
  assert.match(html, /clearStartPrice\(\); forgetBones\(\); \$\("#deschance"\)\.value=""; \$\("#desfor"\)\.value=""; \$\("#bloodchance"\)\.value=""; showDesRow\(\); showBloodRow\(\); applyBasePrice\(\);/);
  // The chance for a Bloodvial's Reforge is typed, checked and forgotten in the same way; it is shown on a base that has Bloodforged mods.
  field.validity.badInput = false; const vial = v => { field.value = v; return plain(new Function('$', cut('function readBloodChance', '// Bloodforged mods that are picked to add') + '; return readBloodChance();')(() => field)); };
  assert.deepEqual(vial(''), {chance: null}); assert.deepEqual(vial('20'), {chance: 0.2}); assert.deepEqual(vial('100'), {chance: 1});
  for (const bad of ['0', '-5', '101', 'abc']) assert.match(vial(bad).why, /above 0 and up to 100 for the Bloodvial/, bad);
  const row = {style: {}}, shown = (mods, base = '7') => { new Function('$', 'BASES', 'baseSel', cut('function showBloodRow', '// The player\'s guess that the Reforge gives') + '; showBloodRow();')(() => row, {[base]: {mods}}, {value: '7'}); return row.style.display; };
  assert.equal(shown([{blood: ['Bloodvial of Rithva']}]), ''); assert.equal(shown([{}]), 'none'); assert.equal(shown([], '8'), 'none');
});

test('a price that rests on few trades is named only when it matters to the cost and is not the user\'s own', () => {
  const E = page(), V = E.context.V, view = E.solverForPage(ring(E, 5)), names = Object.keys(view.sim.counts).filter(k => !k.startsWith('base:'));
  const cost = k => view.sim.counts[k] * E.PRICES.byName[E.keyName(k).name], top = names.filter(k => E.PRICES.byName[E.keyName(k).name] != null && !/exalt$/.test(k)).sort((x, y) => cost(y) - cost(x))[0], name = E.keyName(top).name;
  const shown = meta => { E.PRICES.meta = {...E.PRICES.meta, [name]: meta}; return text(V.planViewHTML(view, {basePrice: 5})); };
  assert.match(shown({source: 'live', ts: Date.now(), traded: 12.4}), new RegExp('Few trades: .*' + name + ' \\(about 12 sold\\)'));
  assert.doesNotMatch(shown({source: 'live', ts: Date.now(), traded: 420}), /Few trades/);
  assert.doesNotMatch(shown({source: 'live', ts: Date.now()}), /Few trades/);
  assert.doesNotMatch(shown({source: 'manual', ts: Date.now(), traded: 3}), /Few trades/);
});
test('the price book keeps the number traded with live prices only', () => {
  const E = page(), m = E.context.V.mergePrices({byName: {'Omen A': 5, 'Omen B': 6}, traded: {'Omen A': 9, 'Omen B': 8}, rates: {divine: 300, chaos: 12}, ts: 1}, {'Omen B': {amount: 7, unit: 'exalted', ts: 2}});
  assert.equal(m.meta['Omen A'].traded, 9); assert.equal(m.meta['Omen B'].source, 'manual'); assert.equal(m.meta['Omen B'].traded, undefined);
});

test('any three of these four: the page lets a longer list through when some are enough, and says in plain words when it cannot work', () => {
  const E = page(), b = E.BASES['1'], ctx = (names, atLeast, must) => {
    const T = names.map(n => Object.assign(E.flatten(b.mods.find(m => !m.des && m.name === n), 3), {must: !!must}));
    return Object.assign(E.planContext(b, [], [], T, 82, 'normal', 'custom', {leftovers: true, atLeast}), {league: 'challenge'});
  };
  const four = ['Fire', 'Cold', 'Lightning', 'Chaos'].map(x => `+#% to ${x} Resistance`);
  const goalProblem = inPage(E, 'function goalProblem', 'function showDesRow', 'goalProblem');
  assert.equal(goalProblem(ctx(four, 3)), null);
  assert.match(goalProblem(ctx([...four, '+# to Dexterity'], 4)), /can't be on one item together/);
  assert.match(goalProblem(ctx([...four, '+# to Dexterity'], 4, true)), /must-haves/);
  assert.equal(goalProblem(ctx(four, null)), null, 'without a number the old checks speak');
  assert.match(html, /!fewer&&pre\.length>cap/); assert.match(html, /!fewer&&suf\.length>sufCap/);
  assert.match(html, /jewel:!!b\.jewel,atLeast:goal\.atLeast/);
});

test('a mod that only an essence or alloy gives says so in the picker, and two of them on one item are explained', () => {
  const E = page(), b = Object.values(E.BASES).find(x => x.name === 'One Hand Mace'), only = b.mods.filter(m => m.essOnly);
  const essenceSources = new Function(cut('function essenceSources', 'function showDesRow') + '; return essenceSources;')();
  assert.ok(only.length > 5); for (const m of only) assert.ok(essenceSources(m).length > 5, m.name);
  assert.match(essenceSources(only.find(m => /Damage as Extra Physical/.test(m.name))), /Perfect Essence of Abrasion/);
  assert.match(html, /only from \$\{escapeHTML\(essenceSources\(m\)\)\}/);
  const goalProblem = inPage(E, 'function goalProblem', '// What gives a modifier that never rolls', 'goalProblem');
  const ctx = (base, picks, extra) => Object.assign(E.planContext(base, [], [], picks.map(m => E.flatten(m, m.tiers.length - 1)), 82, 'normal', 'custom', {leftovers: true, ...extra}), {league: 'challenge'});
  const known = b => b.mods.filter(m => m.essOnly && m.ess.some(e => !e.alt)), apart = (b, n) => { const taken = new Set(); return known(b).filter(m => !m.groups.some(g => taken.has(g)) && (m.groups.forEach(g => taken.add(g)), true)).slice(0, n); };
  // Two of them need Astrid's Creativity, which the plan sockets by itself; where no rune goes, or with three, they are explained.
  assert.equal(goalProblem(ctx(b, apart(b, 2))), null);
  assert.match(goalProblem(ctx(b, apart(b, 3))), /An item holds one of those, or two with Astrid's Creativity\. Drop one\./);
  const ring = E.BASES['1'], two = apart(ring, 2); assert.equal(two.length, 2);
  assert.match(goalProblem(ctx(ring, two)), /An item holds one of those\. Drop one\.$/); assert.equal(goalProblem(ctx(ring, two, {atLeast: 1})), null);
  // An ordinary mod counts too when its tier is above the item's level: then only an essence gives it.
  const low = E.planContext(ring, [], [], [['+# to maximum Life', 2], ['+# to maximum Mana', 5]].map(([name, tier]) => E.flatten(ring.mods.find(m => m.name === name && !m.des), tier)), 30, 'normal', 'custom', {leftovers: true});
  assert.match(goalProblem(low), /^Too many of your picks only come from essences or alloys at this item level\. An item holds one of those\. Drop one, or pick a lower tier\.$/);
  // A fourth suffix as well: the mace has room for one rune, body armour for both.
  const both = base => { const taken = new Set(), free = (type, n, list) => list.filter(m => m.type === type && !m.groups.some(g => taken.has(g)) && (m.groups.forEach(g => taken.add(g)), true)).slice(0, n); return [...free('prefix', 1, known(base)), ...free('suffix', 1, known(base)), ...free('suffix', 3, base.mods.filter(m => !m.des && !m.essOnly && !m.blood && !m.tree))]; };
  assert.match(goalProblem(ctx(b, both(b))), /need both Serle's Triumph and Astrid's Creativity, and this item only has room for one rune/);
  const body = Object.values(E.BASES).find(x => x.name === 'Body Armour (STR)'); assert.equal(goalProblem(ctx(body, both(body))), null);
  // What an essence gives only as one of several: the Mark of the Abyssal Lord, and the attributes of Perfect Essence of the Infinite.
  const mark = ring.mods.find(m => /Mark of the Abyssal Lord/.test(m.name)), amulet = E.BASES['2'];
  assert.match(goalProblem(ctx(ring, [mark])), /only a step on the way to a desecrated mod\. Pick the 🦴 mod you want instead/);
  assert.match(goalProblem(ctx(amulet, [amulet.mods.find(m => m.essOnly && /increased Strength/.test(m.name))])), /The only essence that gives “.*increased Strength” adds one of several mods at random/);
  // The Mark on a found item cannot stay next to the desecrated modifier it turns into.
  const des = E.flatten(ring.mods.find(m => m.des && m.type === 'suffix'), 0), kept = E.planContext(ring, [E.flatten(mark, 0)], [], [des], 82, 'rare', 'finish', {leftovers: true, desChance: 0.3});
  assert.match(goalProblem(kept), /you can't keep both\. Set the Mark to “remove”/);
});

test('the cards tell how to finish: the owner\'s mace names its essence, and a Forgemark plan names the mark and the bench', () => {
  const E = page(), V = E.context.V, b = Object.values(E.BASES).find(x => x.name === 'One Hand Mace');
  setPrices(E, {...MARKETS.LIVE_LIKE, 'Perfect Essence of Abrasion': 3, 'Omen of Sinistral Crystallisation': 60}); E.PRICES.basePrice = 4;
  const T = [E.flatten(b.mods.find(m => m.id === '5072'), 0), E.flatten(b.mods.find(m => m.essOnly && /Damage as Extra Physical/.test(m.name)), 0)];
  const view = E.solverForPage(Object.assign(E.planContext(b, [], [], T, 81, 'normal', 'custom', {leftovers: true, basePrice: 4}), {league: 'challenge'}));
  const shown = text(V.planViewHTML(view, {basePrice: 4}));
  assert.match(shown, /Level of all Melee Skills.*Use Perfect Essence of Abrasion with Omen of Sinistral Crystallisation/);
  const step = {kind: 'reforge', step: 'reforge at the Reforging Bench', price: 0, toGo: 1, chance: 1, results: [], item: 'x',
    position: {rarity: 'rare', on: [], fractured: [], crafted: [], toRemove: [], blockers: [], others: {prefix: {plain: 0, crafted: 0, desecrated: 0}, suffix: {plain: 0, crafted: 0, desecrated: 0}}, marks: {prefix: {plain: 0, greater: 1, perfect: 0}, suffix: {plain: 0, greater: 0, perfect: 0}}}};
  const words = V.planText({...view.plan, steps: [step]}, 'X');
  assert.match(words, /a Greater Forgemark in place of a prefix.*: reforge at the Reforging Bench/);
});

// ---------- a bone for any wanted modifier, as the player reads it (craft-engine.js, boneCandidates) ----------
// The made-up ring of tests/bone-any.test.cjs: two prefixes and eight suffixes like each other, wanted suffixes W0 and W1 that hardly ever roll, and D, which only
// desecration gives. The prefix p0 is on the item and stays. Its plans are worked out by hand there; here it is what the page says of them.
const {madeUpBase} = require('./support/solver-kit.cjs');
function boneRing(wants, opts, prices = {}) {
  const E = page(), V = E.context.V, has = id => wants.some(w => (typeof w === 'string' ? w : w[0]) === id); setPrices(E, {'Exalted Orb': 1000, 'Chaos Orb': 1000, 'Orb of Annulment': 2, 'Preserved Collarbone': 10, 'Omen of Dextral Necromancy': 5, 'Omen of Sinistral Necromancy': 5, 'Omen of Light': 3, ...prices}, {});
  const base = madeUpBase('Ring', [['p0', 'prefix', [[10, 100]]], ['p1', 'prefix', [[10, 100]]], ...[0, 1, 2, 3, 4, 5, 6, 7].map(i => ['s' + i, 'suffix', [[10, 1000]]]), ['W0', 'suffix', [[40, 1]]], ...(has('W1') ? [['W1', 'suffix', [[45, 1]]]] : []), ['D', 'prefix', [[60, 1]], {des: true, faction: null}]]), flat = (id, more) => Object.assign(E.flatten(base.mods.find(m => m.id === id), 0), more || {});
  const C = Object.assign(E.planContext(base, [flat('p0')], [], wants.map(w => typeof w === 'string' ? flat(w) : flat(...w)), 82, 'rare', 'finish', {leftovers: false, ...opts}), {league: 'challenge'}), view = V.planForPage(C, {trials: 0}); assert.equal(view.plan.ok, true, view.plan.reason);
  const all = (more = {}) => V.planViewHTML({...view, plan: {...view.plan, ...more}}, {finish: true}), top = more => text(all(more).split('<div class="step">')[0]), cards = () => all().split('<div class="step">').slice(1).map(h => text(h.split('<p class="legend" style="margin-top:10px">')[0]));
  return {E, V, C, view, plan: view.plan, all, top, cards};
}
const FIELD = '“🦴 Chance that one reveal offers a mod I want”';

test('no reveal chance typed: the bone is a tool that was skipped, like one without a price. The heading says so, the Skipped line names it and where to type the chance', () => {
  const x = boneRing(['W0'], {}, {'Chaos Orb': 1}), {plan} = x; assert.deepEqual(plain(plan.boneUntyped), ['W0 T1']); assert.ok(!plan.conditional);
  // No new heading: the one for skipped tools, also where every tool has a price. Without the skipped bone it is the plain one.
  const proven = {provenCheapest: true, leftOut: [], guessedPrices: []};
  assert.match(x.top(proven), /^Cheapest plan with the tools that have a price [\d,.]+ ex average cost, from the item you have Skipped: bones, because no reveal chance is typed\. A bone could give “W0 T1”, and that could make this craft cheaper\. If reveals follow the roll weights, “W0 T1” would come up in about 0\.043% of them with a Gnawed or Preserved bone, about 0\.087% with Omen of Abyssal Echoes too, about 0\.043% with an Ancient bone\. Nobody has confirmed that\. To plan with bones, type your chance under the list of mods, at “🦴 Chance that one reveal offers a mod I want”\. Type the chance /);
  assert.match(x.top({...proven, boneUntyped: undefined}), /^Cheapest plan for this craft [\d,.]+ ex average cost, /); assert.doesNotMatch(x.top({...proven, boneUntyped: undefined}), /Skipped/);
  assert.match(x.top({...proven, boneUntyped: ['A', 'B']}), /A bone could give “A” or “B”, and that could make this craft cheaper\./);
  // Beside tools without a price both lines stand under the cost, and the cost is a whole one: nothing wanted is left out of it.
  assert.match(x.top(), /^Cheapest plan with the tools that have a price [\d,.]+ ex average cost, from the item you have Skipped because there's no price: .*\. Type prices Skipped: bones, because no reveal chance is typed\./); assert.doesNotMatch(x.top(), /\+ the bone/);
  assert.match(x.all(), /<button class="btn sm ghost typechance" type="button">Type the chance<\/button>/); assert.ok(html.includes('[".typechance","#deschance"]'), 'the button goes to the field');
  // The copied steps say it too.
  assert.match(x.V.planText(plan, 'T'), /^Average cost: about [\d,.]+ ex\. After every step, find the line that matches your item\.\nSkipped: bones, because no reveal chance is typed\. A bone could give “W0 T1”\.\n/m);
  // With the chance typed nothing was skipped for want of it.
  // No bone has a price either: the line still comes, and asks for the price as well.
  { const bare = boneRing(['W0'], {}, {'Chaos Orb': 1, 'Preserved Collarbone': null}); assert.deepEqual(plain([bare.plan.boneUntyped, bare.plan.boneUnpriced]), [['W0 T1'], true]); assert.equal(x.plan.boneUnpriced, undefined);
    assert.match(bare.top(), /Skipped: bones, because no reveal chance is typed and no bone for this item has a price\. A bone could give “W0 T1”, and that could make this craft cheaper\. If reveals follow the roll weights, “W0 T1” would come up in [^”]* Nobody has confirmed that\. To plan with bones, type your chance under the list of mods, at “[^”]*”, and what a bone costs under My prices\. Type the chance Type prices/); assert.match(bare.V.planText(bare.plan, 'T'), /no reveal chance is typed and no bone for this item has a price\./); }
  const typed = boneRing(['W0'], {desChance: 0.25}); assert.equal(typed.plan.boneUntyped, undefined); assert.doesNotMatch(typed.top() + typed.V.planText(typed.plan, 'T'), /no reveal chance is typed/);
});

test('a mod that only desecration gives and no chance typed: every cost says "+ the bone for" it: the headline, the shopping total, the copied steps and the older recipe', () => {
  const x = boneRing(['W0', 'D'], {}, {'Chaos Orb': 1}), {plan, V} = x; assert.equal(plan.conditional, true);
  assert.match(x.top(), /^Cheapest plan with the tools that have a price [\d,.]+ ex \+ the bone for “D T1” average cost, from the item you have /);
  assert.match(x.all(), /<b id="plancost">[\d,.]+ ex<\/b><b id="planplus"> \+ the bone for “D T1”<\/b>/, 'beside the number, in an element of its own: the check that corrects the number leaves it');
  assert.match(x.top(), /⚠ The bone for “D T1” isn't in this cost\. The planner has no chance for the reveal\. Only bones give “D T1”, so there are no roll weights to go by\. Type yours under the list of mods, at “🦴 Chance that one reveal offers a mod I want”, and the plan includes the bone\. Type the chance/);
  assert.match(text(V.planShoppingHTML(plan, null, null)), /In all: ≈ [\d,.]+ ex \+ the bone for “D T1” on average, the same as the plan's cost/);
  assert.match(V.planText(plan, 'T'), /^Average cost: about [\d,.]+ ex \+ the bone for “D T1”\. After every step, find the line that matches your item\.\nThe bone is not in this cost: no reveal chance was typed, so the plan stops before it\.\n/m);
  assert.ok(html.includes('` (about ${costDisp(choice.mean)}${AUTOSIM.best?"":escapeHTML(pvPlus(SOLVED.plan)||" + the bone")})`'), 'the older recipe that stops before the bone says so next to its cost');
  // With the chance the bone is in the plan and in its cost.
  const typed = boneRing(['W0', 'D'], {desChance: 0.25}); assert.ok(!typed.plan.conditional); assert.doesNotMatch(typed.top() + typed.V.planText(typed.plan, 'T') + text(typed.V.planShoppingHTML(typed.plan, null, null)), /\+ the bone|isn't in this cost/); assert.doesNotMatch(typed.all(), /id="planplus"/);
});

test('"Not taken from a bone" names only mods that are still to get, in the folded reasons; a plan with a bone says why it is not called the cheapest', () => {
  // The bone is kept for W0. W1 is wanted too and could come from a bone; the prefix p0 is on the item and stays.
  const x = boneRing([['W0', {bone: true}], 'W1'], {desChance: 0.25, atLeast: 2}), {plan, V} = x; assert.deepEqual(plain(plan.boneOut), [{name: 'W1 T1', why: 'kept'}, {name: 'p0 T1', why: 'kept'}]); assert.equal(plan.provenCheapest, false);
  const why = plain(V.planOpen(plan).why);
  assert.deepEqual(why, ['The plan counts on one mod per reveal and never uses a bone without a Necromancy omen; a craft that gains from either could cost less.', 'Not taken from a bone in this plan: “W1 T1” (you kept the bone for another mod). A craft that takes it from a bone could cost less.']);
  // One folded line, under "Why it isn't proven"; the kept prefix is named nowhere as "not taken".
  assert.match(x.all(), /<details><summary>Why it isn't proven<\/summary> The plan counts on one mod per reveal[^<]* Not taken from a bone in this plan: “W1 T1” \(you kept the bone for another mod\)\. A craft that takes it from a bone could cost less\.<\/details>/);
  for (const said of [x.all(), ...plan.caveats]) assert.doesNotMatch(String(said), /Not taken from a bone[^.]*p0 T1/);
  assert.ok([...plan.caveats].some(c => /^Not taken from a bone in this plan: “W1 T1” \(you kept the bone for another mod\)\. A craft that takes it from a bone could cost less, so this plan is not called the cheapest\.$/.test(c)));
  // By value: the other reason, in the player's words.
  assert.match(V.planOpen({...plan, boneOpen: false, boneOut: [{name: 'A', why: 'value'}, {name: 'B', why: 'kept'}]}).why.join(' '), /^Not taken from a bone in this plan: “A” \(you asked for it by value, and which tier a reveal gives is not known\) and “B” \(you kept the bone for another mod\)\. A craft that takes one of them from a bone could cost less\.$/);
  // Only the kept prefix is left out: it is not named, the plan still says why it is not called the cheapest, and no note names it.
  const alone = boneRing([['W0', {bone: true}]], {desChance: 0.25}); assert.deepEqual(plain(alone.plan.boneOut), [{name: 'p0 T1', why: 'kept'}]);
  assert.deepEqual(plain(alone.V.planOpen(alone.plan).why), ['The plan counts on one mod per reveal and never uses a bone without a Necromancy omen; a craft that gains from either could cost less.', 'You kept the bone for one mod, so this plan never uses it to bring back a mod that is on your item. A craft that does could cost less.']);
  assert.ok(![...alone.plan.caveats].some(c => /Not taken from a bone/.test(c))); assert.doesNotMatch(alone.top(), /Some tools were left out of the search/);
  // (boneOpen alone: the hand example of 75 ex against a limit of 55.)
  const one = boneRing(['W0'], {desChance: 0.25}); assert.deepEqual([one.plan.boneOpen, one.plan.boneOut], [true, undefined]); assert.match(one.top(), /^Best plan found for this craft 75 ex average cost, .*⚠ Not proven to be the cheapest\. At most 27% could be saved: no plan costs less than 55 ex, by the planner's averages\. Why it isn't proven The plan counts on one mod per reveal and never uses a bone without a Necromancy omen; a craft that gains from either could cost less\. Not played out/);
});

test('a plan with a bone for ordinary mods: the note at the top says what the chance means and names the mods still to get; a card says "(desecrated)" of a wanted mod that is on as that', () => {
  // Both suffixes are needed. The bone gives one of them; the other has to roll.
  const x = boneRing(['W0', 'W1'], {desChance: 0.25}), {plan, V} = x, cards = V.planCards(plan), shown = x.cards();
  assert.match(x.top(), /🦴 Bones: a bone is in this plan, at the chance you typed: 25% that one reveal offers the mod you want that rolls most often\. That number is yours, not the game's\. The bone can give “W0 T1” or “W1 T1”\. With two or more of them missing the plan counts on one mod per reveal, the one the card names\. If the reveal offers another mod you want, take it and paste the item\. Clearing a miss costs 5 ex \(Orb of Annulment with Omen of Light\)\./);
  assert.doesNotMatch(x.top(), /The bone can give[^.]*p0 T1|your desecrated mod is in this plan/, 'the prefix that is on the item and stays is not named, and no mod is called "your desecrated mod"');
  // Items that have a wanted suffix as the desecrated one and are not finished: the bone kept for W0, and W1 has to roll afterwards. The engine's position says so,
  // its text says so, and the card says so. An item that has the suffix from an orb is another card.
  const k = boneRing([['W0', {bone: true}], 'W1'], {desChance: 0.25}), on = k.plan.steps.filter(s => !s.done && s.position.desecrated), kc = k.V.planCards(k.plan), ks = k.cards(); assert.ok(on.length > 0, 'the plan has such items');
  for (const s of k.plan.steps.filter(s => !s.position.dead)) { const [name] = plain(s.position.desecrated || []); assert.equal(/W0 T1 on \(desecrated\)/.test(s.item), name === 'W0 T1', s.item); assert.doesNotMatch(s.item, /(W1|p0) T1 on \(desecrated\)/); if (name) assert.ok(s.position.on.includes(name)); }
  kc.forEach((c, i) => { const [name] = c.position.desecrated || []; assert.equal(/^\d+ Rare item with [^.]*W0 T1 \(desecrated\)/.test(ks[i]), !!name, ks[i]); assert.equal(k.V.pvItem(c).includes('W0 T1 (desecrated)'), !!name); });
  assert.ok(kc.some(c => c.position.desecrated)); assert.match(k.V.planText(k.plan, 'T'), /^\d+\. Rare item with W0 T1 \(desecrated\) and p0 T1 /m);
  { const step = plain(on[0]), twin = {...step, id: -1, position: {...step.position, desecrated: undefined}}; assert.equal(k.V.planCards({steps: [step, twin]}).length, 2, 'the same item with the suffix from an orb is a card of its own'); }
  // One mod for the bone: what a try costs is said, and nothing of "two or more". A mod that only desecration gives is called that, and has no such word on its card.
  const one = boneRing(['W0'], {desChance: 0.25}); assert.match(one.top(), /🦴 Bones: a bone is in this plan, at the chance you typed: 25% that one reveal offers the mod you want\. That number is yours, not the game's\. The bone can give “W0 T1”\. Each try costs 15 ex \(Preserved Collarbone with Omen of Dextral Necromancy\)\. Clearing a miss costs 5 ex/, 'the try is one on the side of the mod still to get, not on the side of the prefix that stays'); assert.doesNotMatch(one.top(), /two or more/);
  const only = boneRing(['W0', 'D'], {desChance: 0.25}); assert.match(only.top(), /🦴 Desecration: your desecrated mod is in this plan, at the chance you typed: 25% that one reveal offers it\./); assert.ok(!only.plan.steps.some(s => s.position.desecrated)); assert.doesNotMatch(only.cards().join(' '), /D T1 \(desecrated\)/);
  // The notes under the plan speak of the same chance in the same words.
  assert.ok([...plan.caveats].some(c => /^What the Well of Souls offers is not published\. The plan uses the chance you typed: 25% that one reveal offers the mod you want that rolls most often on its side\. Every cost that follows a bone rests on that number\.$/.test(c)));
  assert.ok([...only.plan.caveats].some(c => /The plan uses the chance you typed: 25% that one reveal offers the desecrated modifier you asked for\./.test(c)));
});

test('"Not confirmed in game" is said once at the top of the plan, each reason once; a card has a short mark with the number of its note, and so have the copied steps', () => {
  const x = CRAFTS['an essence above the item\'s level'](), V = x.E.context.V, view = answer(x.E, x.C, 0), {plan} = view, cards = V.planCards(plan), all = V.planViewHTML(view, {basePrice: 5}), reason = 'that Essence of the Body works on an item whose level is too low for its mod. One player saw a Greater Essence do that in patch 0.5. To plan without it, untick “Allow essences above my item\'s level”.';
  const marked = cards.map((c, i) => c.unsure.length ? i + 1 : 0).filter(Boolean); assert.equal(marked.length, 1);
  // Once, with its number and its card (a button that goes to the card), above the cards.
  assert.equal(all.split('⚠ Not confirmed in game:').length, 2); assert.ok(all.includes(`<span class="unsurenote" id="unsure1" tabindex="-1"><b>⚠ Not confirmed in game:</b> ${reason.replace(/'/g, '&#39;')} <span class="where">This is note 1, for card <button type="button" class="tocard linkish" data-n="${marked[0]}">${marked[0]}</button>.</span></span>`));
  assert.ok(all.indexOf('id="unsure1"') < all.indexOf('<div class="step">'), 'above the cards');
  // The mark on exactly that card, and no reason on any card.
  const parts = h => h.split('<div class="step">').slice(1).map(c => c.split('<p class="legend" style="margin-top:10px">')[0]), html1 = parts(all);
  html1.forEach((h, i) => assert.equal(h.includes('<p class="unsure"><b>⚠ Not confirmed:</b> <button type="button" class="tonote linkish" data-n="1">note 1 at the top</button></p>'), marked.includes(i + 1), `card ${i + 1}`));
  assert.ok(!html1.join('').includes('Essence of the Body works on an item whose level'));
  // The first step: the top names the note when that step rests on it.
  assert.equal(cards[cards.findIndex(c => c.items.includes(plan.steps[0]))].unsure.length > 0, all.includes('This step is not confirmed in game: <button type="button" class="tonote linkish" data-n="1">note 1 below</button> says why.'));
  // Copied steps: the reason once at the top, a short mark under the same step.
  const copied = V.planText(plan, 'T'); assert.equal(copied.split(reason).length, 2); assert.ok(copied.includes(`\nNot confirmed in game (note 1): ${reason}\n`)); assert.equal((copied.match(/^ {3}Not confirmed: note 1 above$/gm) || []).length, 1);
  // Several cards on two reasons (the ring with a bone, steps before the reveal): each reason once with its cards, each card with the number of its own note.
  const r = boneRing(['W0', 'W1'], {desChance: 0.25}), rc = r.V.planCards(r.plan), notes = r.V.pvUnsureNotes(rc), page2 = r.all(), cards2 = parts(page2);
  assert.equal(notes.texts.length, 2); assert.ok(notes.cards.every(list => list.length >= 2)); assert.equal(page2.split('⚠ Not confirmed in game:').length, 3);
  plain(notes.texts).forEach((words, k) => { assert.equal(page2.split(words.replace(/'/g, '&#39;')).length, 2, 'each reason once'); assert.deepEqual((page2.split(`id="unsure${k + 1}"`)[1].split('<span class="where">')[1].split('</span>')[0].match(/data-n="\d+"/g) || []).map(m => +m.match(/\d+/)[0]), plain(notes.cards[k])); });
  cards2.forEach((h, i) => { const at = plain(notes.at[i]); assert.equal(h.includes(`<b>⚠ Not confirmed:</b> <button type="button" class="tonote linkish" data-n="${at[0]}">note ${at[0]} at the top</button>`), at.length === 1, `card ${i + 1}`); assert.equal(h.includes('⚠ Not confirmed'), at.length > 0); });
  assert.equal((r.V.planText(r.plan, 'T').match(/^Not confirmed in game \(note [12]\): /gm) || []).length, 2); assert.equal((r.V.planText(r.plan, 'T').match(/^ {3}Not confirmed: note [12] above$/gm) || []).length, notes.at.filter(a => a.length).length);
  // Two reasons on one card: both numbers on its mark. Many cards for one reason: how many, not a long list.
  assert.match(V.planCardHTML(cards[marked[0] - 1], 1, [], [1, 2]), /<b>⚠ Not confirmed:<\/b> <button type="button" class="tonote linkish" data-n="1">notes 1 and 2 at the top<\/button>/);
  const many = V.planViewHTML({...view, plan: {...plan, steps: plan.steps.map(s => s.done || !s.step ? s : {...s, unconfirmed: ['two_runes']})}}, {basePrice: 5}), count = V.planCards(plan).length;
  if (count > 6) assert.ok(many.includes(`This is note 1, for ${count} of the ${count} cards below.`)); else assert.equal((many.split('<span class="where">')[1].split('</span>')[0].match(/data-n=/g) || []).length, count);
  // The page: a mark goes to its note, and the note can take the focus.
  assert.ok(html.includes('const mark=e.target.closest(".tonote"), note=mark&&out.querySelector("#unsure"+mark.dataset.n); if(note){ const fold=note.closest("details"); if(fold) fold.open=true; note.scrollIntoView({behavior:glide(),block:"center"}); note.focus({preventScroll:true}); }'));
});

// ---------- the yardstick: what the chance of a reveal would be if reveals went by the roll weights (craft-engine.js, boneYard). A hint, never part of a cost ----------
const YARD1 = 'If reveals follow the roll weights, “W0 T1” would come up in about 0.043% of them with a Gnawed or Preserved bone, about 0.087% with Omen of Abyssal Echoes too, about 0.043% with an Ancient bone. Nobody has confirmed that.';
test('the yardstick in words: one mod is a sentence, several are one frame and a list of at most three; two significant digits; no Ancient part where there is none', () => {
  const P = boneRing(['W0'], {desChance: 0.25}).E.context, y = (name, chance, ancient) => ({name, side: 'suffix', chance, echoes: 1 - (1 - chance) ** 2, ancient});
  assert.deepEqual([0.03, 0.0333, 0.00333, 0.126, 0.5, 0.999, 1, 0.0000001].map(P.pvAbout), ['3%', '3.3%', '0.33%', '13%', '50%', 'over 99%', '100%', 'less than 0.001%']);
  assert.deepEqual([3.04, 9.94, 9.96, 575.6].map(P.pvTimes), ['3', '9.9', '10', '576']);
  assert.equal(P.pvYardText({}), ''); assert.equal(P.pvYardText({boneYard: []}), ''); assert.equal(P.pvYardHint(null), ''); assert.equal(P.pvYardHint({ok: false, boneYard: [y('A', 0.03, null)]}), '');
  assert.equal(P.pvYardText({boneYard: [y('A', 0.03, 0.09)]}), 'If reveals follow the roll weights, “A” would come up in about 3% of them with a Gnawed or Preserved bone, about 5.9% with Omen of Abyssal Echoes too, about 9% with an Ancient bone. Nobody has confirmed that.');
  assert.equal(P.pvYardText({boneYard: [y('A', 0.03, null)]}), 'If reveals follow the roll weights, “A” would come up in about 3% of them with a Gnawed or Preserved bone, about 5.9% with Omen of Abyssal Echoes too. Nobody has confirmed that.');
  assert.equal(P.pvYardText({boneYard: [y('A', 0.03, 0.09), y('B', 0.02, null), y('C', 0.01, 0.02), y('D', 0.005, null), y('E', 0.001, null)]}),
    'If reveals follow the roll weights, this is how often each mod would come up with a Gnawed or Preserved bone (in brackets: with Omen of Abyssal Echoes too, then with an Ancient bone): “A” about 3% (5.9%, 9%); “B” about 2% (4%, not with an Ancient bone); “C” about 1% (2%, 2%); and 2 more, lower. Nobody has confirmed that.');
  assert.equal(P.pvYardText({boneYard: [y('A', 0.03, null), y('B', 0.02, null)]}), 'If reveals follow the roll weights, this is how often each mod would come up with a Gnawed or Preserved bone (in brackets: with Omen of Abyssal Echoes too): “A” about 3% (5.9%); “B” about 2% (4%). Nobody has confirmed that.');
  assert.equal(P.pvYardHint({ok: true, boneYard: [y('<A>', 0.03, null)]}), 'If reveals follow the roll weights, “&lt;A&gt;” would come up in about 3% of them with a Gnawed or Preserved bone, about 5.9% with Omen of Abyssal Echoes too. Nobody has confirmed that.');
});

test('the yardstick stands in the Bones note of a plan with a typed chance, in the Skipped line of one without, and beside the field; a typed chance over three times it gets one plain line', () => {
  const typed = boneRing(['W0'], {desChance: 0.25}), bare = boneRing(['W0'], {}, {'Chaos Orb': 1}); assert.equal(typed.plan.boneYard.length, 1);
  assert.ok(typed.top().includes(`Clearing a miss costs 5 ex (Orb of Annulment with Omen of Light). You typed 25% for “W0 T1”. That is 576 times what the roll weights suggest. ${YARD1} After every step`));
  assert.ok(bare.top().includes(`and that could make this craft cheaper. ${YARD1} To plan with bones, type your chance`)); assert.doesNotMatch(bare.top(), /You typed/);
  assert.equal(typed.E.context.pvYardHint(typed.plan), YARD1); assert.equal(bare.E.context.pvYardHint(bare.plan), YARD1);
  // (Not over three times: no line. One line per side at most, only the sides over three.)
  const des = typed.plan.desecration, withSuggest = suggest => text(typed.all({desecration: {...des, suggest}}));
  assert.doesNotMatch(withSuggest([{side: 'suffix', name: 'W0 T1', yardstick: 0.1, times: 2.5}]), /You typed/); assert.doesNotMatch(withSuggest([{side: 'suffix', name: 'W0 T1', yardstick: 0.25 / 3, times: 3}]), /You typed/);
  assert.match(withSuggest([{side: 'prefix', name: 'P', yardstick: 0.2, times: 1.25}, {side: 'suffix', name: 'W0 T1', yardstick: 0.03, times: 8.33}]), /Omen of Light\)\. You typed 25% for “W0 T1”\. That is 8\.3 times what the roll weights suggest\. If reveals follow/);
  assert.match(withSuggest([{side: 'prefix', name: 'P', yardstick: 0.05, times: 5}, {side: 'suffix', name: 'W0 T1', yardstick: 0.02, times: 12.5}]), /You typed 25% for “P”\. That is 5 times what the roll weights suggest\. You typed 25% for “W0 T1”\. That is 13 times what the roll weights suggest\. If reveals follow/);
  // (A plan with a typed chance that uses no bone says the same.)
  const none = text(typed.all({steps: typed.plan.steps.map(s => s.kind === 'desecrate' ? {...s, kind: 'reveal'} : s)}));
  assert.ok(none.includes(`🦴 Bones: this plan uses no bone. At your chance of 25% for a reveal, the other ways cost less by the planner's averages. You typed 25% for “W0 T1”. That is 576 times what the roll weights suggest. ${YARD1}`));
  // (A base without real weights has no yardstick: nothing is said.)
  assert.doesNotMatch(text(typed.all({boneYard: undefined, desecration: {...des, suggest: []}})), /roll weights/); assert.doesNotMatch(bare.top({boneYard: undefined}), /roll weights/);
});

test('a mod that only desecration gives has no yardstick: the note, the line under the cost and the hint say that only bones give it', () => {
  const only = boneRing(['W0', 'D'], {desChance: 0.25}), cond = boneRing(['W0', 'D'], {}, {'Chaos Orb': 1}), ONLY = 'Only bones give “D T1”, so there are no roll weights to go by.';
  assert.ok(only.top().includes(`🦴 Desecration: your desecrated mod is in this plan, at the chance you typed: 25% that one reveal offers it. That number is yours, not the game's. ${ONLY} Each try costs`)); assert.doesNotMatch(only.top(), /You typed|If reveals follow/);
  assert.ok(cond.top().includes(`⚠ The bone for “D T1” isn't in this cost. The planner has no chance for the reveal. ${ONLY} Type yours under the list of mods`)); assert.equal(cond.top().split(ONLY).length, 2, 'said once');
  assert.equal(only.plan.boneYard, undefined, 'the bone is for the mod that only desecration gives'); assert.equal(only.E.context.pvYardHint(only.plan), ONLY);
  const typed = boneRing(['W0'], {desChance: 0.25}); assert.doesNotMatch(typed.top(), /Only bones give/);
});

test('the typed chance is for another mod than in the last plan: the Bones note says so. The page hands over what it remembers (pvBoneMemo) as options.boneWas', () => {
  const x = boneRing(['W0', 'W1'], {desChance: 0.25}), {V, view, plan} = x, P = x.E.context, now = plan.desecration.easiest.suffix, top = boneWas => text(V.planViewHTML(view, {finish: true, boneWas}).split('<div class="step">')[0]);
  assert.deepEqual(plain(P.pvBoneMemo(plan)), {chance: 0.25, chanceFor: null, easiest: plain(plan.desecration.easiest)}); assert.notEqual(P.pvBoneMemo(plan).easiest, plan.desecration.easiest);
  assert.equal(P.pvBoneMemo(boneRing(['W0'], {}, {'Chaos Orb': 1}).plan), null); assert.equal(P.pvBoneMemo(boneRing(['W0', 'D'], {desChance: 0.25}).plan), null); assert.equal(P.pvBoneMemo(null), null);
  assert.ok(top({chance: 0.25, easiest: {suffix: 'Old Mod T2'}}).includes(`Your typed 25% was for “Old Mod T2” in the last plan. Now it is for “${now}”, because your list of mods changed. Check that the number still fits. If reveals follow`));
  for (const was of [undefined, null, P.pvBoneMemo(plan), {chance: 0.3, easiest: {suffix: 'Old Mod T2'}}, {chance: 0.25, easiest: {prefix: 'Old Mod T2'}}, {chance: 0.25, easiest: {}}]) assert.doesNotMatch(top(was), /in the last plan/);
  // (One line per side that changed.)
  const both = text(V.planViewHTML({...view, plan: {...plan, desecration: {...plan.desecration, easiest: {prefix: 'P1', suffix: 'S1'}}}}, {finish: true, boneWas: {chance: 0.25, easiest: {prefix: 'P0', suffix: 'S1'}}}));
  assert.equal(both.split('in the last plan').length, 2); assert.match(both, /Your typed 25% was for “P0” in the last plan\. Now it is for “P1”/);
});

test('a search that used up its set amount of work says so, in those words, and never speaks of time', () => {
  const x = boneRing(['W0'], {desChance: 0.25}), {E, C, V, plan} = x; assert.equal(plan.spent, undefined);
  // (An amount of work so small that the first solving uses it up.)
  const cut = E.solvePlan(C, {maxWork: 1}); if (cut.ok) assert.deepEqual([cut.spent, cut.provenCheapest], [true, false]); else { assert.equal(cut.reason, 'search-limited'); assert.match(text(V.planNoneHTML({plan: {...cut, detail: 'time'}}, false)), /The planner gave up after a set amount of work, the same on every computer, before it had a plan\./); }
  const why = plain(V.planOpen({...plan, provenCheapest: false, converged: false, spent: true}).why).join(' '); assert.match(why, /The search gave up after a set amount of work, the same on every computer, before it was done\./); assert.doesNotMatch(why, /out of time/);
  // A craft on which a plan is proven the cheapest with all the work it wants (a suffix that only rolls, no bone): with an amount of work that ends the search early it is not called that.
  { const y = boneRing(['W0'], {}, {'Chaos Orb': 1, 'Preserved Collarbone': null}), whole = y.E.solvePlan(y.C, {maxWork: false}); for (const most of [1, 1e3, 1e5, 1e7]) { const p = y.E.solvePlan(y.C, {maxWork: most}); if (p.ok && p.spent) { assert.equal(p.provenCheapest, false, `work ${most}`); assert.match(text(y.V.planViewHTML({...y.view, plan: p}, {finish: true})), /^Best plan found for this craft /); } else if (p.ok) assert.equal(p.provenCheapest, whole.provenCheapest); } }
  assert.match(plain(V.planOpen({...plan, provenCheapest: false, spent: true}).why).join(' '), /The search used up its set amount of work, the same on every computer, so it may have left something out\./);
});

test('a search with a bone that used up its work never costs more than the same craft without a bone, and says that the bone was left out', () => {
  // A reveal chance of 1 in 2,000: the bone is no help, and without it the craft costs 20,145 ex. With an amount of work that ends the search early the plan with a bone alone came to 23,567 up to 65,798 ex.
  const x = boneRing(['W0', 'W1'], {desChance: 0.0005, basePrice: 3}, {'Chaos Orb': 1, 'Exalted Orb': 1, 'Omen of Whittling': 3}), {E, C, V} = x, X = E.context, alone = most => X.solverRun(X.solverApartWork(X.solverPlanWork(C, {maxWork: most})));
  const bare = E.solvePlan(Object.assign({}, C, {desChance: null}), {maxWork: false}), near = (a, b) => assert.ok(Math.abs(a / b - 1) < 1e-6, `${a} ${b}`); let dearer = 0;
  for (const most of [1e5, 2e5, 4e5, 7e5]) {
    const had = alone(most), plan = E.solvePlan(C, {maxWork: most, proof: true}); assert.ok(plan.ok); near(plan.expected, bare.expected); if (had.ok && had.expected > 1.01 * plan.expected) dearer++;
    // Nothing is known of what a bone could save: no "cheapest", no lower limit, no better one later, and not the words for a chance that was not typed.
    assert.deepEqual([plan.boneDropped, plan.provenCheapest, plan.least, plan.proof, plan.boneUntyped], [true, false, null, undefined, undefined]);
    const shown = text(V.planViewHTML({...x.view, plan}, {finish: true})); assert.match(shown, /^Best plan found for this craft /); assert.match(shown, /The bone was left out: with it the search gave up after a set amount of work, the same on every computer, and had no cheaper plan\./);
    assert.doesNotMatch(shown, /no reveal chance is typed|but none below|No plan costs less than|ran out of time/); assert.ok(!plan.steps.some(s => s.kind === 'desecrate' || s.kind === 'reveal'));
  }
  assert.ok(dearer >= 2, `${dearer} of the plans with a bone were dearer`);
  // Where the bone's plan is the cheaper one it stays, used up or not; and a search that was done is not touched.
  const y = boneRing(['W0', 'W1'], {desChance: 0.001}, {'Chaos Orb': 1}), cut = y.E.solvePlan(y.C, {maxWork: 3e5}); assert.deepEqual([cut.spent, cut.boneDropped], [true, undefined]); assert.ok(cut.steps.some(s => s.kind === 'desecrate')); assert.ok(y.E.solverCheck == null || cut.solution);
  assert.deepEqual([x.plan.spent, x.plan.boneDropped], [undefined, undefined]);
});

test('an item with the unrevealed mod of the plan\'s own Ancient bone, pasted: the plan has its step for it, also where the typed chance is for an Ancient bone', () => {
  // The item's text does not say which bone the unrevealed mod is from, and a reveal after an Ancient bone offers other mods than one after a Preserved bone. Where the chance was typed for an
  // Ancient bone, an unrevealed mod of no known bone can be none of the wanted ones: the plan then said that it never comes to such an item, right after its own bone.
  for (const opts of [{desChance: 0.25}, {desChance: 0.25, desFor: 'ancient'}]) {
    const {V, plan} = boneRing(['W0'], opts, {'Chaos Orb': 1, 'Ancient Collarbone': 4}), kept = V.planKeep(plan), say = JSON.stringify(opts); assert.ok(plan.tools.includes('Ancient Collarbone') && !plan.tools.includes('Preserved Collarbone'), say);
    const after = V.planStepFor(kept, {rarity: 'rare', mods: [{id: 'p0', side: 'prefix', ti: 0}, {side: 'suffix', unrevealed: true}]}); assert.equal(after.outside, undefined, say); assert.equal(after.step, 'reveal at the Well of Souls, for W0 T1', say);
    assert.deepEqual([after.position.unrevealed, after.position.unrevealedWanted], [true, true], say);
    assert.deepEqual(plain(kept.bones), [['suffix', null, 40]], say);
    // With another suffix beside it the plan has a step as well.
    assert.ok(V.planStepFor(kept, {rarity: 'rare', mods: [{id: 'p0', side: 'prefix', ti: 0}, {id: 's1', side: 'suffix', ti: 0}, {side: 'suffix', unrevealed: true}]}).step, say);
  }
});

test('Stop while the craft is searched again without a bone: the answer says that the search was stopped, with the plan in hand or without one', () => {
  // Driven as the page drives it (planDrive): from the look at which Stop is pressed, every further look ends the work. looks: how many the search with a bone takes by itself.
  const vm = require('node:vm'), make = () => boneRing(['W0', 'W1'], {desChance: 0.0005, basePrice: 3}, {'Chaos Orb': 1, 'Exalted Orb': 1, 'Omen of Whittling': 3});
  const {E, C, V, view} = make(), X = E.context, STOP = vm.runInContext('SOLVER_STOP', X);
  const looks = most => { const work = X.solverApartWork(X.solverPlanWork(C, {maxWork: most})); let n = 0; while (!work.next().done) n++; return n; };
  const stopAt = (most, k) => { const work = X.solvePlanWork(C, {maxWork: most, proof: true}); let s; for (let i = 0; i < k && !(s = work.next()).done; i++); assert.ok(!s.done, `look ${k} is past the end`); while (!s.done) s = work.throw(STOP); return s.value; };
  // 100,000: the search with a bone has no plan when its work is used up. 400,000: it has one, dearer than the craft without a bone (the test above).
  let none = 0, kept = 0;
  for (const most of [1e5, 4e5]) for (let n = looks(most), k = 1; k <= n + 8; k++) {
    const plan = stopAt(most, k), say = `work ${most}, stopped at look ${k} of ${n}: ${JSON.stringify([plan.ok, plan.reason, plan.detail, plan.stopped, plan.spent])}`;
    if (!plan.ok) { assert.deepEqual([plan.reason, plan.detail], ['stopped', undefined], say); if (k > n) none++; continue; }
    assert.equal(plan.stopped, true, say); if (k <= n || plan.boneDropped) continue; kept++;
    // The plan with a bone that was in hand: its work was used up, but what ended the search was Stop, and the page says that.
    assert.ok(plan.spent && plan.steps.some(s => s.kind === 'desecrate'), say); const shown = text(V.planViewHTML({...view, plan}, {finish: true}));
    assert.match(shown, /You stopped the search before it was done\. This is the best plan it had found\./, say); assert.doesNotMatch(shown, /gave up after a set amount of work, the same on every computer, before it was done/, say);
  }
  assert.ok(none >= 3 && kept >= 3, `${none} without a plan and ${kept} with the bone's plan, stopped in the search without a bone`);
});

test('the typed chance is for an Ancient bone (the choice beside the field, desFor): the notes say which bone, and the line of the yardstick says "with an Ancient bone"', () => {
  const x = boneRing(['W0'], {desChance: 0.25, desFor: 'ancient'}, {'Ancient Collarbone': 30}), {plan, V, view} = x, P = x.E.context, des = plan.desecration;
  assert.equal(des.chanceFor, 'ancient'); assert.equal(Math.round(plan.expected), 155); assert.ok(plan.steps.some(s => s.kind === 'desecrate'));
  assert.match(x.top(), /🦴 Bones: a bone is in this plan, at the chance you typed for an Ancient bone: 25% that one reveal offers the mod you want\. That number is yours, not the game's\. The bone can give “W0 T1”\./);
  assert.match(x.top(), /You typed 25% for “W0 T1”\. That is \d+ times what the roll weights suggest with an Ancient bone\. If reveals follow the roll weights, “W0 T1” would come up in/);
  const none = text(x.all({steps: plan.steps.map(s => s.kind === 'desecrate' ? {...s, kind: 'reveal'} : s)})); assert.match(none, /🦴 Bones: this plan uses no bone\. At your chance of 25% for a reveal with an Ancient bone, the other ways cost less/);
  // (The default says nothing of the bone, as before.)
  const usual = boneRing(['W0'], {desChance: 0.25}); assert.equal(usual.plan.desecration.chanceFor, undefined); assert.doesNotMatch(usual.top(), /for an Ancient bone:|suggest with an Ancient bone|reveal with an Ancient bone/);
  // (A mod that only desecration gives.)
  const only = boneRing(['W0', 'D'], {desChance: 0.25}); assert.match(text(only.all({desecration: {...only.plan.desecration, chanceFor: 'ancient'}})), /🦴 Desecration: your desecrated mod is in this plan, at the chance you typed for an Ancient bone: 25% that one reveal offers it\./);
  // (What the page remembers has the bone too. Another bone with the same number is another number: no word of a mod that changed.)
  assert.deepEqual(plain(P.pvBoneMemo(plan)), {chance: 0.25, chanceFor: 'ancient', easiest: plain(des.easiest)});
  const top = boneWas => text(V.planViewHTML(view, {finish: true, boneWas}).split('<div class="step">')[0]);
  assert.match(top({chance: 0.25, chanceFor: 'ancient', easiest: {suffix: 'Old Mod T2'}}), /Your typed 25% was for “Old Mod T2” in the last plan\. Now it is for “W0 T1”/);
  for (const was of [{chance: 0.25, chanceFor: null, easiest: {suffix: 'Old Mod T2'}}, {chance: 0.25, easiest: {suffix: 'Old Mod T2'}}]) assert.doesNotMatch(top(was), /in the last plan/);
  assert.doesNotMatch(text(usual.V.planViewHTML(usual.view, {finish: true, boneWas: {chance: 0.25, chanceFor: 'ancient', easiest: {suffix: 'Old Mod T2'}}})), /in the last plan/);
});

test('the Fracturing Orb\'s card says on the card itself that locking a wrong mod ends the item', () => {
  const E = page(), V = E.context, src = require('node:fs').readFileSync(require('node:path').join(__dirname, '../renderer/plan-view.js'), 'utf8');
  assert.equal(V.pvFatal({results: [{what: 'locks a modifier that has to go'}]}), true); assert.equal(V.pvFatal({items: [{results: [{what: 'locks a modifier that has to go'}]}]}), true); assert.equal(V.pvFatal({results: [{what: 'locks W0 T1'}]}), false);
  assert.match(src, /if\(c\.kind==="fracture"\) return "The orb locks one mod at random, for good\. "\+\(pvFatal\(c\)\?"If it locks a mod you don't want, this item can't be finished any more, and the plan starts over\."/);
});
