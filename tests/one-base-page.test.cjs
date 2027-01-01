'use strict';
// The riskier plan for the one item there is, on the page and in Practice (the plan itself: tests/one-base-risk.test.cjs).
// 1. What the page says of it: the question, the cost and the chance, a red warning with the step's own odds on every card that needs one, and nothing of a base that is bought again. What the item is worth is never shown as money spent.
// 2. The question comes once, for the plan that the player sees. Everything that goes by the plan then goes by the one that was chosen.
// 3. Practice asks before a step that can ruin the item, with the odds of that very item. Followed to the end many times, it ruins the item as often as the plan says, and costs what it says.
const test = require('node:test'), assert = require('node:assert/strict'), vm = require('node:vm');
const {read, text, plain, inPage, page, baseNamed, modNamed, craft, CRAFTS} = require('./support/page-kit.cjs'), {prng, SHIFT, LIFE, FIRE, COLD} = require('./support/solver-kit.cjs');
const inside = (E, code) => vm.runInContext(code, E.context), near = (a, b, within, why) => assert.ok(Math.abs(a - b) <= within, `${why || ''}: ${a} against ${b}, give or take ${within}`);
// The crafts: {E, C, view: the sure plan as the page gets it, risky: the riskier one, or what stands in its place}. Made once.
const BIG = {'Orb of Annulment': 124, 'Chaos Orb': 2, 'Fracturing Orb': 40, 'Exalted Orb': 1, 'Greater Exalted Orb': 4, 'Regal Orb': 1.5, 'Orb of Transmutation': 0.4, 'Orb of Augmentation': 0.4, 'Orb of Alchemy': 0.5};
const at = (E, base, ...list) => list.map(([n, t, more]) => Object.assign(E.flatten(modNamed(base, n), t), more));
const MADE = {
  // Nothing else may stay, so a wrong lock is the end.
  'the orb': E => craft(E, baseNamed(E, 'Ring'), {want: at(E, baseNamed(E, 'Ring'), [LIFE, 2], [FIRE, 2]), oneBase: true}),
  // A Rare ring with both of them and two more that have to go, worth 777 to the player.
  'from an item': E => { const ring = baseNamed(E, 'Ring'); return craft(E, ring, {keep: at(E, ring, [LIFE, 1], [FIRE, 1]), remove: at(E, ring, ['+# to maximum Mana', 8], ['+# to Strength', 7]), want: [], rarity: 'rare', startPrice: 777, oneBase: true}); },
  // Forgemarks: the mark is the step of which there is no way back, the Reforge the one that ruins the item.
  marks: E => { Object.assign(E.PRICES.byName, {'Greater Exalted Orb': 4, 'Auric Gold': 6, 'Chaos Orb': 30, 'Fracturing Orb': 1e6}); Object.assign(E.PRICES.meta, {'Auric Gold': {source: 'manual', ts: 0}}); return craft(E, baseNamed(E, 'Ring'), {want: at(E, baseNamed(E, 'Ring'), [LIFE, 5], [FIRE, 5], [COLD, 5]), oneBase: true}); },
  // A modifier that has to be fractured: nothing is sure.
  'nothing is sure': E => craft(E, baseNamed(E, 'Ring'), {want: at(E, baseNamed(E, 'Ring'), [LIFE, 6, {mustFracture: true}], [FIRE, 6]), oneBase: true, startPrice: 50}),
}, made = new Map();
function solved(name) {
  if (!made.has(name)) { const E = page(); Object.assign(E.PRICES, {loaded: true, byName: {...BIG}, meta: Object.fromEntries(Object.keys(BIG).map(n => [n, {source: 'manual', ts: 0}])), rates: {}, display: 'exalted'});
    const C = MADE[name](E), X = E.context, view = X.solverRun(X.planForPageWork(C, {trials: 50})), risky = X.solverRun(X.planRiskWork(view.plan, {trials: 200})); made.set(name, {E, X, C, V: X.V, view, risky, safe: view.plan.ok ? view.plan.expected : null}); }
  return made.get(name);
}
const shown = ({X, risky, safe}, more) => X.planViewHTML(risky, {oneBase: true, basePrice: null, safe, ...more}), cards = html => html.split('<div class="step">').slice(1);

test('the question says what both plans cost, how likely the riskier one ruins the item, which step carries the risk, and up to which worth it pays', () => {
  for (const name of Object.keys(MADE)) {
    const S = solved(name), {X, risky, safe} = S; assert.ok(risky.plan, `${name}: ${risky.none || 'asks'}`); const {risk} = risky.plan, q = X.riskQuestion(risky.plan, safe), said = text(q.html), pct = inside(S.E, 'pvChance')(risk.chance), only = name === 'from an item' ? 'item' : 'base', cost = x => S.E.context.costDisp(x);
    if (safe == null) { assert.match(q.title, /^No plan is sure to work on one base\. Take a risk\?$/); assert.equal(q.no, "Don't take it"); assert.doesNotMatch(said, /Safe plan|pays off/); }
    else { assert.equal(q.title, `A cheaper plan, but it can ruin your only ${only}`); assert.equal(q.no, 'Keep the safe plan'); assert.ok(said.includes(`Safe plan: about ${cost(safe)}. It is sure to end with your item.`), said); assert.ok(said.includes(`The risk pays off if this ${only} is worth less than about ${cost(((1 - risk.chance) * safe - risky.plan.expected) / risk.chance)} to you.`), said); }
    assert.ok(said.includes(`Riskier plan: about ${cost(risky.plan.expected)} on average, however it ends`), said); assert.ok(said.includes(`${pct} chance that it ruins your only ${only}.`), said); assert.match(said, name === 'marks' ? /Auric Gold: the Reforge after it ruins the item \d+%( to \d+%)? of the time\./ : /Fracturing Orb: it locks one mod at random, for good\. \d+%( to \d+%)? of the time that is a wrong one\./);
    assert.equal(q.yes, 'Take the risk'); for (const h of [said, q.title, text(shown(S))]) { assert.doesNotMatch(h, / [–—] |undefined|NaN|Infinity/, h); } assert.match(text(X.riskQuestion(risky.plan, safe, true).html), /^This craft was saved with the riskier plan\./);
  }
});

test('the riskier plan on the page: its cost and its chance, a red warning on every card with a step that can ruin the item and on no other, and the end of it', () => {
  for (const name of Object.keys(MADE)) {
    const S = solved(name), {X, risky, safe, E} = S, {plan} = risky, html = shown(S), head = text(html.slice(0, html.indexOf('<div class="step">'))), pct = inside(E, 'pvChance'), list = S.V.planCards(plan), all = cards(html); assert.equal(all.length, list.length);
    assert.match(html, new RegExp(`<p class="ruins" id="planrisk"><b><span id="planchance">${pct(plan.risk.chance)}</span> chance that this plan ruins your only `)); assert.ok(head.includes('average cost, however it ends'), head); assert.ok(head.includes(safe == null ? 'No plan is sure to work here.' : `The safe plan costs about ${X.costDisp(safe)} and can't ruin it.`), head); assert.match(html, /id="takesafe"/);
    assert.doesNotMatch(head, /For your one base|has no step that can ruin|Cheapest|cheapest/); assert.match(head, /Riskier plan for your one (base|item)/); assert.match(head, /Checked by playing it 200 times: .* and \d+ of the 200 were ruined\./);
    let warned = 0; list.forEach((c, k) => { const risks = c.items.map(s => s.risk ? s.risk.now || s.risk.later : 0), most = Math.max(...risks), card = all[k]; if (c.kind === 'ruined') { assert.equal(k, list.length - 1); assert.match(text(card), /A ruined item You get here when .*Stop here You have only this one, so the plan ends here\./); assert.match(card, /class="card is-dead ruined"/); return; }
      assert.equal(/class="card [^"]*risky"/.test(card), most > 0, text(card)); assert.equal(/class="ruins"/.test(card), most > 0); if (!most) return; warned++; const line = /<p class="ruins"><b>⚠ Risk:<\/b> ([^<]*)<\/p>/.exec(card)[1]; assert.ok(line.includes(pct(most)), `${line}: ${most}`);
      assert.match(line, c.kind === 'mark' ? /^There is no way back after this\. The Reforge that comes next ruins your item / : /of the time this ruins your item for good\.$/); });
    assert.ok(warned > 0, name); assert.equal(list.filter(c => c.kind === 'ruined').length, 1);
    // The copied steps say the same.
    const copied = S.V.planText(plan, 'Craft'); assert.ok(copied.startsWith(`Craft\nRiskier plan: ${pct(plan.risk.chance)} chance that it ruins your only `), copied.slice(0, 200)); assert.equal(copied.split('   RISK: ').length - 1, warned); assert.match(copied, /\d+\. A ruined item \(you get here when .*\): stop here\n/);
  }
  // The sure plan keeps its own sentence, and has one line more while a riskier one is at hand.
  const S = solved('the orb'), own = S.X.planViewHTML(S.view, {oneBase: true, basePrice: null, safe: S.safe}), with_ = S.X.planViewHTML(S.view, {oneBase: true, basePrice: null, safe: S.safe, riskier: S.risky.plan}); assert.match(own, /<b>For your one base:<\/b> this plan never starts over and has no step that can ruin the item for good\./); assert.doesNotMatch(own, /riskier|class="ruins"|seerisk/);
  const line = inside(S.E, 'riskierHTML')(S.risky.plan, S.safe); assert.equal(with_.replace(line, ''), own); assert.match(text(line), /^There is a cheaper plan that takes a risk: about .* \d+% of the time it ruins your only base\. Look at it$/);
});

test('what the item is worth is no money spent, and nothing is ever bought again', () => {
  const S = solved('from an item'), {X, V, risky, E} = S, html = shown(S), shop = X.planShoppingHTML(risky.plan, null, null), all = [html, shop, V.planText(risky.plan, 'x'), X.riskQuestion(risky.plan, S.safe).html].map(text);
  assert.equal(risky.plan.risk.worth, 777); assert.equal(risky.plan.risk.typed, true); assert.match(all[0], /the best risk the planner found for an item that is worth about 777 ex to you\. If yours is worth more or less, type that and generate again\./); assert.equal(all[0].split('777').length, 3, 'there, and among the notes'); assert.match(all[0], /an item that is worth 777 ex to you, as you typed\./); for (const h of all.slice(1)) assert.ok(!h.includes('777'), h);
  for (const name of Object.keys(MADE)) { const {X, V, risky} = solved(name), h = [shown(solved(name)), X.planShoppingHTML(risky.plan, null, null), V.planText(risky.plan, 'x')].map(text).join(' '); assert.doesNotMatch(h, /[Ss]tart(s|ing)? over|another (item|one) like|fresh bases|bases in all/); assert.ok(!Object.keys(risky.plan.expectedCounts).some(n => /base|another item/.test(n))); }
  const shopping = text(X.planShoppingHTML(solved('the orb').risky.plan, null, null)); assert.match(shopping, /Amounts are the average for your one base, whether it is finished or ruined, rounded up\. A craft that works needs more: about [\d,]+ ex in all\./); assert.ok(E);
});

test('no sure plan: the page says so, looks for a riskier one, and asks what the item is worth where nobody has said it', () => {
  const S = solved('nothing is sure'), {X, view, E} = S, none = more => text(X.planNoneHTML({...view, ...more}, false)); assert.equal(view.plan.ok, false);
  assert.match(none({risk: {}}), /The planner is looking for a plan that takes a risk…/); assert.match(none({risky: S.risky}), /There is a plan that takes a risk: about .* \d+% of the time it ruins your only base\. Look at it/); assert.match(none({risky: {none: 'never'}}), /It found none that can get there\./); assert.match(none({risky: {none: 'room'}}), /no memory left/); assert.doesNotMatch(none({}), /risk/);
  assert.match(none({risky: {ask: true}}), /Take a risk: type what this one is worth to you, and generate again\. .*Type what it is worth/); assert.match(X.planNoneHTML({...view, risky: {ask: true}}, false), /class="btn sm ghost typeworth"/);
  // Without a word on its worth there is nothing to go by.
  const ring = baseNamed(E, 'Ring'), C = craft(E, ring, {want: at(E, ring, [LIFE, 2, {mustFracture: true}], [FIRE, 2]), oneBase: true}), plan = X.solverRun(X.planForPageWork(C, {trials: 0})).plan; assert.deepEqual(plain(X.solverRun(X.planRiskWork(plan))), {ask: true}); assert.equal(plan.gamble, undefined, 'it goes at once');
});

test('an item that luck could still finish is not called lost for good: the plan gives it up, and the page says it that way', () => {
  // (A Bloodvial whose mark has to turn into one of the wanted mods, on a base that is worth next to nothing to the player: junk is given up too.)
  const {E, C} = CRAFTS['a Bloodvial beside a Forgemark'](), X = E.context; Object.assign(C, {oneBase: true, worth: {item: 5, base: null}, basePrice: null, startPrice: null, menu: undefined, startLegal: undefined, againItem: undefined}); const view = X.solverRun(X.planForPageWork(C, {trials: 0})), {plan} = X.solverRun(X.planRiskWork(view.plan, {trials: 50})); assert.ok(plan.risk.hopeless < 0.99, `${plan.risk.hopeless}`);
  const said = [X.planViewHTML({plan, sim: null, check: null}, {oneBase: true, safe: null}), X.riskQuestion(plan, null).html, X.planText(plan, 'x')].map(text); for (const h of said) { assert.match(h, /the plan gives/); assert.doesNotMatch(h, /nothing can finish it any more|A ruined item/); }
  // Step by step: where every item that the step ruins is past all luck, the card says so. Where one is not, it doesn't.
  const S = plan.solution, count = {lucky: 0, gone: 0}; assert.ok(S.hopes); for (const s of plan.steps.filter(s => s.risk && s.risk.now && !s.risk.later && s.kind !== 'reforge')) { const back = [...X.solverLeads(S, s.id)].filter(([j]) => S.lost[j]), lucky = back.some(([j]) => S.hope[j]); assert.ok(back.length); assert.equal(!!s.risk.luck, lucky, s.step); assert.match(X.pvRisk({kind: s.kind, items: [s]}), lucky ? /the plan gives your item up after this: nothing is sure to finish it then\.$/ : /this ruins your item for good\.$/); count.lucky += lucky; }
  for (const s of plan.steps.filter(s => s.kind === 'reforge' && s.risk)) { assert.ok(!s.risk.luck); assert.match(X.pvRisk({kind: s.kind, items: [s]}), /this ruins your item for good\.$/); count.gone++; } assert.ok(count.lucky > 0 && count.gone > 0, JSON.stringify(count)); assert.deepEqual(plan.risk.steps.map(x => !!x.luck), plan.risk.steps.map(x => x.kind !== 'reforge')); assert.match(said[0], /Ruined means that the plan gives it up: nothing is sure to finish it any more\./); assert.match(said[0], /An item that the plan gives up You get here when nothing is sure to finish the item any more, and going on costs more than it is worth to you\./); assert.match(said[0], /⚠ Risk: \d+% of the time the plan gives your item up after this: nothing is sure to finish it then\./);
  // In practice: where the item is only given up, that is what is said.
  const PL = E.practicePlan(plan); let given = 0; for (let seed = 1; seed < 60 && !given; seed++) { let P = E.practiceStart(PL.C, {seed}); for (let n = 0; n < 500; n++) { const g = E.practiceGuide(PL.C, PL, P); if (g.ruined && /^The plan gives this item up: nothing is sure to finish it any more\./.test(g.text)) given++; if (!g.step) break; P = E.practiceDo(PL.C, P, g.step, PL).P; } } assert.equal(given, 1);
});

// ---------- 2. the question, and what follows from the answer ----------
// The page's own code for it, with a page made up of what it needs. asks: the questions that came up; answer(true, false): what the player says to the open one.
function desk(S, more = {}) {
  const {E, X} = S, asks = [], drawn = [], said = [], nodes = {}, node = id => nodes[id] ||= {id, textContent: '', innerHTML: '', style: {display: 'none'}, focus() { desk.focus = id; }}, box = Object.assign(node('#askfirst'), {open: false, showModal() { this.open = true; asks.push(text(node('#askfirsttitle').textContent)); }, close() { this.open = false; }});
  const out = {style: {display: 'block'}, getClientRects: () => [1], querySelector: () => null, innerHTML: ''}, craftNow = {base: '1', mode: 'custom', oneBase: true, ilvl: 82, picks: []}, state = {craft: craftNow};
  const env = {$: node, out, tabNow: 'custom', planTab: 'custom', activeSimulation: null, askRun: 0, asked: 'x', riskSaid: new Map(), lastPlanned: {ctx: {recipe: {}, craft: {...craftNow}}}, captureCraft: () => plain(state.craft), planAsked: c => JSON.stringify([c.base, c.mode, c.ilvl, c.picks, c.oneBase]), changeInPlace: (news, change) => change(), showLater: () => said.push('check'),
    askAbout: (ctx, plan) => ({about: plan}), sayNote: t => said.push(t), renderPlan: () => drawn.push(X.__solved().plan), window: {scrollY: 0, scrollTo() {}}, ...more};
  Object.assign(X, env); const F = inPage(E, '// A window with a question and two answers.', 'if(typeof document!=="undefined") ["input","change"]', '{askFirst,askLast,showRisky,riskAsk,seeRisk,takeRisk,riskAnswer}', {}); inside(E, 'globalThis.__solved=()=>SOLVED;globalThis.__put=s=>{SOLVED=s;}');
  const sure = {ask: () => 'sure', practice: () => 'sure'}, risk = {ask: () => 'risky', practice: () => 'risky'}, put = (got, plan = S.view.plan) => { const solvedNow = {plan, sim: 1, check: 2, ...sure, about: 'sure', oneBase: true, checked: Promise.resolve(null), risk: Promise.resolve(got), close() { said.push('closed'); }}; X.__put(solvedNow); return solvedNow; };
  return {F, X, nodes, box, asks, drawn, said, state, out, put, risky: () => ({...S.risky, ...risk}), answer: yes => node(yes ? '#askyes' : '#askno').onclick(), escape: () => box.oncancel({preventDefault() {}}), wait: () => new Promise(go => setTimeout(go, 5))};
}

test('the question comes once, when the plan is before the player and the craft is unchanged; Escape keeps the safe plan; the player can change their mind either way', async () => {
  const S = solved('the orb'); let D = desk(S), now = D.put(D.risky()); await D.F.showRisky(now); await D.wait(); assert.deepEqual(D.asks, ['A cheaper plan, but it can ruin your only base']); assert.equal(D.box.open, true); assert.equal(desk.focus, '#askno', 'the answer that changes nothing has the focus');
  D.escape(); await D.wait(); assert.equal(D.box.open, false); assert.ok(!now.taken); assert.equal(now.plan, S.view.plan); assert.equal(D.drawn.length, 0); D.F.riskAsk(); D.F.riskAsk(); await D.wait(); assert.equal(D.asks.length, 1, 'not again by itself');
  // From the line under the cost: yes. Now everything is the riskier plan's.
  D.F.seeRisk(); await D.wait(); assert.equal(D.asks.length, 2); D.answer(true); await D.wait(); assert.equal(now.taken, true); assert.equal(now.plan, S.risky.plan); assert.deepEqual([now.ask(), now.practice(), now.about.about], ['risky', 'risky', S.risky.plan]); assert.equal(D.drawn.at(-1), S.risky.plan); assert.equal(D.X.asked, null, 'the answer for the last pasted item was the other plan\'s'); assert.equal(D.X.lastPlanned.ctx.craft.risky, S.risky.plan.risk.chance);
  // And back.
  D.F.takeRisk(false); assert.equal(now.plan, S.view.plan); assert.deepEqual([now.ask(), now.practice(), now.about], ['sure', 'sure', 'sure']); assert.equal(D.drawn.at(-1), S.view.plan); assert.equal(D.X.lastPlanned.ctx.craft.risky, undefined); assert.ok(D.said.includes('check'), 'what the check says of it is shown again');
  // Worked out again for the same craft it is the same plan: it stays as it was chosen, without a question.
  let again = D.put(D.risky()); await D.F.showRisky(again); await D.wait(); assert.equal(D.asks.length, 2); assert.ok(!again.taken); D.F.takeRisk(true); again = D.put(D.risky()); await D.F.showRisky(again); await D.wait(); assert.equal(D.asks.length, 2); assert.equal(again.taken, true); assert.ok(D.said.includes('This is the riskier plan that you took before.'));
  // A greater risk than the one that was taken is another question.
  const worse = D.risky(); worse.plan = {...worse.plan, risk: {...worse.plan.risk, chance: Math.min(0.99, worse.plan.risk.chance + 0.1)}}; again = D.put(worse); await D.F.showRisky(again); await D.wait(); assert.equal(D.asks.length, 3); D.answer(false);
  // In another window of the page, under the prices, or after the craft was changed: no question. On another tab it waits for the player to come back.
  D = desk(S); D.X.tabNow = 'finish'; now = D.put(D.risky()); await D.F.showRisky(now); await D.wait(); assert.deepEqual(D.asks, []); D.X.tabNow = 'custom'; D.F.riskAsk(); await D.wait(); assert.equal(D.asks.length, 1); D.answer(false);
  D = desk(S); D.out.getClientRects = () => []; now = D.put(D.risky()); await D.F.showRisky(now); await D.wait(); assert.deepEqual(D.asks, []); D = desk(S); D.nodes['#pricebook'] = {style: {display: ''}}; now = D.put(D.risky()); await D.F.showRisky(now); await D.wait(); assert.deepEqual(D.asks, []);
  D = desk(S); D.state.craft = {...D.state.craft, ilvl: 80}; now = D.put(D.risky()); await D.F.showRisky(now); await D.wait(); assert.deepEqual(D.asks, []); D.state.craft.ilvl = 82; D.F.riskAsk(); await D.wait(); assert.deepEqual(D.asks, [], 'a craft that was changed is not asked about any more, the line stays');
  // A plan that has gone meanwhile: its question goes too, and an answer that comes late changes nothing.
  D = desk(S); now = D.put(D.risky()); const wait = D.F.showRisky(now); D.put(D.risky()); await wait; await D.wait(); assert.deepEqual(D.asks, []); now = D.put(D.risky()); await D.F.showRisky(now); await D.wait(); assert.equal(D.box.open, true); D.F.askLast(); await D.wait(); assert.equal(D.box.open, false); assert.ok(!now.taken); assert.equal(D.drawn.length, 0);
});

test('a craft that was saved with the riskier plan: one\'s own is that plan again, somebody else\'s code asks first', async () => {
  const S = solved('the orb'), g = S.risky.plan.risk.chance; for (const [said, asks, taken] of [[{yes: true, chance: g, saved: true}, 0, true], [{yes: true, chance: g, saved: true, other: true}, 1, false], [{yes: true, chance: g - 0.05, saved: true}, 1, false], [{yes: false, chance: g}, 0, false], [{yes: false, chance: g + 0.2}, 1, false]]) {
    const D = desk(S); D.X.riskSaid.set(D.X.planAsked(D.state.craft), said); const now = D.put(D.risky()); await D.F.showRisky(now); await D.wait(); assert.equal(D.asks.length, asks, JSON.stringify(said)); assert.equal(!!now.taken, taken); if (asks && said.yes) assert.match(text(D.nodes['#askfirsttext'].innerHTML), /^This craft was saved with the riskier plan\./); if (asks) D.answer(false); }
  // Where nothing is sure and there is no risk to take either, nothing is kept running for it.
  for (const got of [{ask: true}, {none: 'never'}]) { const N = solved('nothing is sure'), D = desk(N, {planAnswerHTML: () => 'none'}), now = D.put(got, N.view.plan); await D.F.showRisky(now); await D.wait(); assert.deepEqual(D.said, ['closed']); assert.equal(D.out.innerHTML, 'none'); assert.deepEqual(now.risky, got); assert.deepEqual(D.asks, []); }
  const N = solved('nothing is sure'), D = desk(N, {planAnswerHTML: () => 'none'}), now = D.put(D.risky(), N.view.plan); await D.F.showRisky(now); await D.wait(); assert.deepEqual(D.asks, ['No plan is sure to work on one base. Take a risk?']); D.answer(true); await D.wait(); assert.equal(now.plan, N.risky.plan); D.F.takeRisk(false); assert.equal(now.plan, N.view.plan);
});

test('the worker: the sure plan first, practice is answered while the riskier one is worked out, and ask and practice go to the plan that is meant', async () => {
  const {E, C} = solved('the orb'), out = [], box = vm.createContext({setTimeout, clearTimeout, console, postMessage: m => out.push(m), atob}); box.importScripts = (...names) => vm.runInContext(names.map(read).join('\n') + '\nglobalThis.PRICES=PRICES;', box); vm.runInContext(read('solve-worker.js'), box);
  const {loaded, byName, meta, rates, display, league, ts} = E.PRICES, until = async test => { for (let k = 0; k < 6000; k++) { const m = out.find(test); if (m) return m; await new Promise(go => setTimeout(go, 5)); } assert.fail('no answer'); };
  box.onmessage({data: {id: 1, args: {base: '1', rest: [82, C.start, C.targets, [], 'custom', {oneBase: true}]}, league: 'challenge', prices: plain({loaded, byName, meta, rates, display, league, ts}), options: {trials: 0}}}); const first = await until(m => m.solved || m.error); assert.equal(first.error, undefined); assert.equal(first.solved.risky, true); assert.equal(first.solved.plan.ok, true); assert.equal(first.solved.plan.gamble, undefined); structuredClone(first);
  let id = 10; const call = data => { box.onmessage({data: {id: ++id, ...data}}); const m = out.find(m => m.id === id); return m; }, start = call({practice: {fn: 'start', args: [{seed: 4}]}}); assert.ok(start.answers, 'at once'); assert.ok(!out.some(m => m.risky)); const P = start.answers;
  const got = await until(m => m.risky); structuredClone(got); assert.ok(got.risky.plan.risk.chance > 0.1); assert.equal(got.risky.plan.solution, undefined); near(got.risky.plan.expected, solved('the orb').risky.plan.expected, 1e-6 * got.risky.plan.expected);
  // (A Rare ring with a wanted mod and three others: the sure plan never uses the orb on it, the riskier one may.)
  const guide = risky => call({practice: {fn: 'turn', args: [P]}, risky}).answers.guide, item = plain(E.practiceAsked(P.item)), asked = risky => call({ask: [item], risky}).answers[0]; near(guide(false).toGo, first.solved.plan.expected, 1e-6 * first.solved.plan.expected); near(guide(true).toGo, got.risky.plan.expected, 1e-6 * got.risky.plan.expected); assert.equal(asked(false).toGo, guide(false).toGo); assert.equal(asked(true).toGo, guide(true).toGo);
  for (const risky of [false, true]) { call({practice: {fn: 'outline'}, risky}); const mine = id, o = await until(m => m.id === mine); assert.equal(o.error, undefined); assert.match(o.answers.lines.at(-1).text, risky ? /however it ends\. \d+% of the items end up ruined\.$/ : /On average the whole craft costs/); }
});

// ---------- 3. practice ----------
// How likely a step ruins this very item, by the rules alone: what the step can make of it, and whether the plan gives that up. (One Reforge turns every mark.)
function ruinedBy(E, PL, st, a) {
  let sum = 0; const go = (x, p) => { for (const o of E.craftOutcomes(PL.C, x, a)) { const y = E.craftResultState(x, o); if (a.kind === 'reforge' && y.mods.some(m => m.mark)) { go(y, p * o.p); continue; } const s = E.solverPosition(PL.M, y); if (s !== 'dead' && E.solverDone(PL.M, s)) continue; const i = PL.R.index.of(s); if (i == null && y.mods.length || i != null && PL.R.lost[i]) sum += p * o.p; } }; go(st, 1); return sum;
}
test('practice with the riskier plan: it asks before each step that can ruin the item, says its odds for that very item, uses nothing when the answer is no, and ends as often ruined and as dear as the plan says', () => {
  for (const [name, runs] of [['the orb', 160], ['from an item', 200], ['marks', 120], ['nothing is sure', 240]]) {
    const {E, risky} = solved(name), PL = E.practicePlan(risky.plan), C = PL.C, {chance, won} = risky.plan.risk; let ruined = 0, sum = 0, squares = 0, good = 0, checked = 0, asked = 0;
    for (let run = 0; run < runs; run++) {
      let P = E.practiceStart(C, {seed: 100 + run + SHIFT}), end = null;
      for (let n = 0; !end; n++) {
        assert.ok(n < 200000, 'the run does not end'); const g = E.practiceGuide(C, PL, P); if (g.done) { end = 'finished'; break; } if (g.ruined) { end = 'ruined'; break; } assert.ok(g.step, `${name}: ${g.text}`);
        const r = g.risk || n % 8 === 0 ? E.practiceCall(C, PL, {fn: 'risk', args: [P, g.step]}) : null; assert.equal(!!r, !!g.risk, `${g.text}: ${g.risk}`);      // (a step without a word of risk: looked at now and then)
        if (r) { asked++; const a = E.solverNextAction(C, E.solverPolicy(C, PL.R), P.item);
          // (The whole answer of a click: it comes back undone, and is done when the player says so.)
          if (checked < 25) { checked++; const first = E.practiceCall(C, PL, {fn: 'turn', args: [P, g.step]}); assert.equal(first.P, P, 'nothing was done'); assert.deepEqual(Object.keys(first).sort(), ['P', 'risky']); assert.deepEqual(plain(first.risky), plain(r)); assert.equal(E.practiceCall(C, PL, {fn: 'turn', args: [P, {...g.step, sure: true}]}).P.steps, P.steps + 1); near(r.now, ruinedBy(E, PL, P.item, a), 1e-9, `${name}: ${g.text}`); assert.ok(r.text.includes(inside(E, 'pvChance')(r.now || r.later)), r.text); if (a.kind === 'fracture') near(r.locks.reduce((n, x) => n + x.chance, 0), 1, 1e-9); }
        }
        P = E.practiceDo(C, P, g.step, PL).P;
      }
      const view = E.practiceView(C, P, PL), cost = view.spent.cost; assert.equal(!!view.ruined, end === 'ruined'); assert.equal(view.finished, end === 'finished'); assert.ok(!Object.keys(P.spent).some(k => k.startsWith('base:'))); sum += cost; squares += cost * cost; if (end === 'ruined') ruined++; else good += cost;
      const said = E.practiceResult(C, PL, P).text.join(' '); assert.ok(said.startsWith(end === 'ruined' ? 'Ruined after ' : 'Finished in '), said); assert.match(said, /You followed the plan\./); assert.match(said, /of the items end up ruined/);
    }
    const mean = sum / runs, error = Math.sqrt(Math.max(0, squares / runs - mean * mean) / runs); near(ruined / runs, chance, 4 * Math.sqrt(chance * (1 - chance) / runs) + 0.01, `${name}: ruined`); near(mean, risky.plan.expected, 4 * error + 0.03 * risky.plan.expected, `${name}: spent`); near(good / (runs - ruined), won, 6 * error + 0.05 * won, `${name}: spent where it worked`); assert.ok(asked > 0 && checked > 0, name);
  }
});

test('practice with the sure plan asks, too, before the player\'s own step that can lose the item; a ruined item is said to be that, and a new try begins with the first item', () => {
  const {E, C: own, view} = solved('from an item'), PL = E.practicePlan(E.context.solverRun(E.context.planForPageWork(own, {trials: 0})).plan), C = PL.C, turn = (P, ask) => E.practiceCall(C, PL, {fn: 'turn', args: [P, ask]}); assert.ok(view.plan.ok); let P = E.practiceStart(C, {seed: 3});
  assert.ok(!E.practiceActions(C, P).tools.some(t => /Start over/.test(t.group) || t.kind === 'restart' || t.kind === 'rebuy'), 'there is no other item to start over on');
  const ask = turn(P, {tool: 'orb:fracture'}); assert.ok(ask.risky); near(ask.risky.now, 0.5, 1e-9); assert.match(ask.risky.text, /^50% of the time this ruins your item for good\./); assert.equal(ask.risky.locks.length, 4); assert.ok(!turn(P, {tool: 'orb:chaos'}).risky, 'a step that can be put right is no question');
  let lost = null; for (let seed = 1; seed < 40 && !lost; seed++) { const Q = E.practiceStart(C, {seed}), got = turn(Q, {tool: 'orb:fracture', sure: true}); assert.ok(got.did); if (got.view.ruined) lost = got; } assert.match(lost.guide.text, /Nothing can finish this item any more\. You have only this one, so in the game the craft ends here\./); assert.equal(lost.guide.step, undefined);
  const H = E.context, html = H.practicePageHTML ? '' : inside(E, `${read('practice-page.js')};practicePageHTML`)({planned: true, turn: lost}); assert.match(html, /Your ruined item/); assert.match(html, /<h4>Your item is ruined<\/h4>/); assert.match(html, /id="pgretry">Try again from the start</); const fresh = E.practiceReset(C, lost.P, {seed: 99}); assert.deepEqual(plain(fresh.item), plain(lost.P.start)); assert.deepEqual(plain(fresh.spent), {});
  // A pasted item is told the same.
  const a = E.context.V.planStepFor(PL.kept, E.practiceAsked(lost.P.item)); assert.equal(a.ruined, true); assert.equal(a.dead, true); const said = text(E.context.askSays({text: {}, parts: [], had: [], pick: [], answer: a}, {base: '1', targets: [], conditional: false})); assert.match(said, /^Your item is ruined .*Nothing can finish this item any more\. You have only this one, so the plan ends here\.$/);
});

test('a pick at the reveal that ruins the item is asked about where another one on offer does not, and it says which kind of ruined that is', () => {
  // (No craft was found where the plan gives an item up for the mod that is revealed: a desecrated mod can be taken off again. So the plan is told to give up what the offers that were not asked for lead to.)
  const {E, C} = CRAFTS['a step before the reveal'](), X = E.context; Object.assign(C, {oneBase: true, worth: {item: 300, base: null}, basePrice: null, startPrice: null, menu: undefined, startLegal: undefined, againItem: undefined});
  const PL = E.practicePlan(X.solverRun(X.planRiskWork(X.solverRun(X.planForPageWork(C, {trials: 0})).plan, {trials: 0})).plan), {R} = PL; let P = null, to = null;
  for (let seed = 1; seed < 400 && !to; seed++) { P = E.practiceStart(PL.C, {seed}); for (let n = 0; n < 800; n++) { if (P.reveal) { const hidden = P.item.mods.find(m => m.unrevealed), at = P.reveal.offers.map(m => X.practiceLook(PL, X.craftResultState(P.item, {rarity: P.item.rarity, removed: hidden, added: m, fractured: null}), true)); if (at.some(x => x.done) && at.some(x => x.i != null)) { to = at; break; } } const g = E.practiceGuide(PL.C, PL, P); if (!g.step) break; P = E.practiceDo(PL.C, P, g.step, PL).P; } }
  const bad = to.findIndex(x => x.i != null), fine = to.findIndex(x => x.done), ask = k => X.practiceRisk(PL.C, PL, P, {pick: k}); assert.equal(ask(bad), null); R.lost[to[bad].i] = 1; R.taken[to[bad].i] = 0xffffffff;
  for (const hope of [0, 1]) { R.hope[to[bad].i] = hope; const risk = ask(bad); assert.equal(risk.now, 1); assert.equal(ask(fine), null); assert.match(risk.text, hope ? /^With this mod the plan gives your item up: nothing is sure to finish it then\. Another one on offer leaves a way on\.$/ : /^With this mod your item is ruined for good\. Another one on offer leaves a way on\.$/);
    const back = E.practiceCall(PL.C, PL, {fn: 'turn', args: [P, {pick: bad}]}); assert.equal(back.risky.text, risk.text); assert.equal(back.P, P, 'nothing is done'); }
});

test('a mark is asked about before it goes on, with the odds of the Reforge that has to come next: there is no way back from it', () => {
  // (The sure plan: it uses no mark that can go wrong, but the player can.)
  const {E, X, C: own} = solved('marks'), PL = E.practicePlan(X.solverRun(X.planForPageWork(own, {trials: 0})).plan), C = PL.C, call = (P, fn, ask) => E.practiceCall(C, PL, {fn, args: [P, ask]}), dead = s => s === 'dead'; let asked = 0, none = 0;
  // What one Reforge makes of the item, by the rules alone: how often an item comes of it that nothing can finish.
  const lost = st => { let sum = 0; const go = (x, p) => { for (const o of E.craftOutcomes(C, x, {kind: 'reforge', ledger: {}})) { const y = E.craftResultState(x, o); if (y.mods.some(m => m.mark)) go(y, p * o.p); else if (dead(E.solverPosition(PL.M, y))) sum += p * o.p; } }; go(st, 1); return sum; };
  for (let seed = 1; seed <= 12; seed++) {
    const P = E.practiceDo(C, E.practiceStart(C, {seed: seed + SHIFT}), {tool: 'orb:alch'}, PL).P, tool = E.practiceActions(C, P).tools.find(t => t.id === 'mark:Auric Gold'); assert.ok(tool.can, tool.why);
    for (const {mod, can} of tool.mods) { if (!can) continue; const ask = {tool: tool.id, mod}, risk = call(P, 'risk', ask), after = E.practiceDo(C, P, ask, PL).P, chance = lost(after.item); near(risk ? risk.later : 0, chance, 1e-9, 'before the mark'); if (!risk) { none++; continue; } asked++; assert.equal(risk.now, 0); assert.match(risk.text, /^There is no way back after this\. The Reforge that comes next ruins your item (over )?\d+% of the time\.$/); const next = call(after, 'risk', {tool: 'reforge'}); near(next.now, chance, 1e-9, 'before the Reforge'); assert.match(next.text, /of the time this ruins your item for good\.$/); }
  }
  assert.ok(asked > 20, `${asked} asked, ${none} without a risk`);
});

test('where playing it out does not fit the chance, the page says so', () => {
  const {E, X, C} = solved('the orb'), {plan} = X.solverRun(X.planForPageWork(C, {trials: 0})), real = X.solverSimulateWork; let got; try { X.solverSimulateWork = function* (...a) { const sim = yield* real(...a); return {...sim, ruined: Math.round(0.97 * sim.trials)}; }; got = X.solverRun(X.planRiskWork(plan, {trials: 200})); } finally { X.solverSimulateWork = real; }
  assert.equal(got.check.verdict, 'differs'); assert.match(text(X.planViewHTML(got, {oneBase: true, basePrice: null, safe: 1000})), /The check doesn't fit: Played out, 194 of 200 items were ruined\. That is more off the chance of \d+% than luck explains\./); assert.ok(E); assert.ok(['agrees', 'within-chance'].includes(solved('the orb').risky.check.verdict));
});

test('a pasted item gets the step of the plan that was chosen, with the odds of that very item in red', () => {
  const {E, X, V, risky} = solved('from an item'), PL = E.practicePlan(risky.plan), R = prng(12 + SHIFT); let warned = 0, P = E.practiceStart(PL.C, {seed: 8});
  for (let n = 0; n < 1500; n++) {
    const a = V.planStepFor(PL.kept, E.practiceAsked(P.item)); if (a.done || a.ruined) { P = E.practiceStart(PL.C, {seed: 900 + n}); continue; } assert.ok(a.step, a.outside); const read_ = {text: {}, parts: P.item.mods.map(m => ({entry: {text: m.name}, options: [{side: m.type, id: m.id, ti: m.ti}]})), had: [], pick: P.item.mods.map(() => 0), answer: a}, html = X.askSays(read_, {base: '1', targets: [], conditional: false}), g = E.practiceGuide(PL.C, PL, P);
    assert.equal(/class="ruins"/.test(html), !!a.risk); if (a.risk) { warned++; assert.ok(text(html).includes(g.risk), text(html)); } P = E.practiceDo(PL.C, P, g.step, PL).P; if (R() < 0.02) P = E.practiceStart(PL.C, {seed: 5000 + n});
  }
  assert.ok(warned >= 20, `${warned}`);
});
