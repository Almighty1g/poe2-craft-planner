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
  assert.match(text(boxed), /After every step: copy your item in the game \(Ctrl\+C\) and paste it here\. You get the next step for exactly that item\. Or go by the cards: after every step, look at your item/); assert.match(text(boxed), /situations you'll meet most often\. If no card fits your item, paste it into the box above\. Stop when/);
  assert.match(shown, /After every step, look at your item, find the card that matches/); assert.match(shown, /situations you'll meet most often\. Stop when/); assert.doesNotMatch(shown, /paste/);
  const none = E.solverForPage(ring(E, null));
  assert.match(text(V.planViewHTML(none, {basePrice: null})), /first base not counted.*Tip: type what a new base costs/);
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
  assert.match(text(V.planViewHTML(none, {basePrice: 5, startPrice: null, finish: true})), /Tip: if you can buy another item like this one, type what it costs/);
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
  assert.match(html, /clearStartPrice\(\); \$\("#deschance"\)\.value=""; \$\("#bloodchance"\)\.value=""; showDesRow\(\); showBloodRow\(\); applyBasePrice\(\);/);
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
