'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const html = fs.readFileSync(path.resolve(__dirname, '../renderer/index.html'), 'utf8');
const start = html.indexOf("// The auto-simulator's verdict");
const end = html.indexOf('/* ===================== LIVE PRICES', start);
assert.ok(start >= 0 && end > start, 'UI controller source markers must exist');
const controllerSource = html.slice(start, end);
// escapeHTML moved to the shared engine; reuse the engine's own definition.
const engineSource = fs.readFileSync(path.resolve(__dirname, '../renderer/craft-engine.js'), 'utf8');
const escapeSource = engineSource.split('\n').find(line => line.startsWith('const escapeHTML='));
assert.ok(escapeSource, 'engine escapeHTML must exist');

// This fixture runs the real asynchronous controller and result HTML formatter.
// It controls search completion and provides only the DOM operations those functions use.
// It does not claim to exercise Chromium, Electron, layout, or the real worker timing.
function fixture() {
  const listeners = {}, requests = [], builds = [], renders = [], errors = [], ticks = [];
  let ledger = {stale: 99}, resetCount = 0, markup = '', controls = {}, typing = false;
  const node = (id, classes = [], insideMods = false) => ({
    id, classes, insideMods, textContent: '', onclick: null,
    matches(selectors) {
      return selectors.split(',').some(selector => {
        selector = selector.trim();
        return selector.startsWith('#') ? this.id === selector.slice(1)
          : selector.startsWith('.') ? this.classes.includes(selector.slice(1)) : false;
      });
    }
  });
  const out = {style: {}, seen: [], scrollIntoView() { this.seen.push(markup); }};
  Object.defineProperty(out, 'innerHTML', {
    get: () => markup,
    set(value) {
      markup = value;
      controls = {};
      for (const id of ['stopsim', 'simprogress', 'simtime', 'plancost', 'plancheck', 'planmost']) if (value.includes(`id="${id}"`)) controls['#' + id] = node(id);
    }
  });
  let context;
  const sandbox = {
    AbortController, SIM_MIN_COMPLETIONS: 100, out, setTimeout,
    // (The page's own clock ticks when a test says so.)
    setInterval: fn => { ticks.push(fn); return ticks.length; }, clearInterval: id => { ticks[id - 1] = () => {}; },
    PRICES: {loaded: false}, costDisp: n => `${n} ex`,
    document: {addEventListener(event, fn) { (listeners[event] ||= []).push(fn); }},
    modcols: {contains: target => target.insideMods === true},
    $: selector => controls[selector] || (selector === '#pricebook' ? {contains: () => typing} : null),
    console: {error(...args) { errors.push(args); }},
    resetLedger() { ledger = {}; resetCount++; },
    autoSimulateAsync(C, options) {
      return new Promise((resolve, reject) => requests.push({C, options, resolve, reject}));
    },
    buildPolicyPlan(C, choice) {
      builds.push({C, choice, shared: context.UI.state()});
      ledger = {completed: 1};
      return `<div class="policy">POLICY ${C.name}</div>`;
    },
    renderPlan(policy) {
      renders.push(policy);
      out.innerHTML = context.UI.autoSimHTML(context.UI.state().AUTOSIM) + policy + '<div class="shoplist">TEST SHOPPING</div>';
    }
  };
  context = vm.createContext(sandbox);
  vm.runInContext([
    'let STRAT={stale:true}, SIMRES={stale:true};',
    escapeSource,
    controllerSource,
    'globalThis.UI={planWithSim,autoSimHTML,cancelPendingSimulation,',
    'state:()=>({STRAT,SIMRES,AUTOSIM,SOLVED,active:!!activeSimulation,planRun}),last:()=>lastPlanned};'
  ].join('\n'), context, {timeout: 3000});
  return {
    UI: context.UI, context, requests, builds, renders, errors, out, node, typing: on => { typing = on; },
    control: selector => controls[selector],
    emit(event, target) { (listeners[event] || []).forEach(fn => fn({target})); },
    ledger: () => ledger, resets: () => resetCount, tick: () => ticks.forEach(fn => fn())
  };
}
function choice(label = 'Verified policy', conditional = false) {
  return {S: {label}, qualified: true, scope: conditional ? 'ordinary' : 'full',
    n: 100, ok: conditional ? 0 : 100, conditional: conditional ? 100 : 0,
    completedTrials: 100, failed: 0, censored: 0, unresolved: 0, excludedTrials: 0,
    mean: 12, p10: 6, median: 10, p90: 21, counts: {}, excludedCost: 0};
}
function result(selected = choice(), conditional = false) {
  return {best: conditional ? null : selected, bestConditional: conditional ? selected : null,
    finals: selected ? [selected] : [], tried: 3, minTrials: 100};
}
function assertCleared(h) {
  assert.equal(h.UI.state().STRAT, null);
  assert.equal(h.UI.state().SIMRES, null);
  assert.equal(h.UI.state().active, false);
}

test('unqualified search results render no fallback recipe or shopping list and clear stale shared state', async () => {
  const h = fixture(), pending = h.UI.planWithSim({name: 'unqualified'});
  assert.equal(Object.keys(h.ledger()).length, 0);
  assert.equal(h.UI.state().STRAT, null);
  const r = result(null);
  h.requests[0].resolve(r); await pending;
  assert.match(h.out.innerHTML, /No reliable strategy found/);
  assert.match(h.out.innerHTML, /No recipe, finished-craft price or shopping list is recommended/);
  assert.doesNotMatch(h.out.innerHTML, /class="policy"|class="shoplist"/);
  assert.equal(h.builds.length, 0); assert.equal(h.renders.length, 0);
  assert.equal(Object.keys(h.ledger()).length, 0);
  assertCleared(h);
});

test('conditional ordinary preparation is visibly distinguished from unknown full-goal success and cost', async () => {
  const h = fixture(), pending = h.UI.planWithSim({name: 'needs desecration'});
  const selected = choice('Conditional policy', true);
  h.requests[0].resolve(result(selected, true)); await pending;
  assert.match(h.out.innerHTML, /Ordinary crafting stage — desecration still unresolved/);
  assert.match(h.out.innerHTML, /ordinary preparation stage/);
  assert.match(h.out.innerHTML, /Full craft success and total cost are unknown/);
  assert.doesNotMatch(h.out.innerHTML, /Best tested crafting strategy/);
  assert.equal(h.builds.length, 1);
  assert.equal(h.builds[0].choice, selected);
  assertCleared(h);
});

// The page with a search in a worker that the test answers for: searches holds each one, with what the page told it.
function searching(more = {}, ctx = {}) {
  const h = fixture(), searches = [], solved = (plan = {}) => ({plan: {ok: true, expected: 100, calculated: 100, ...plan}, open: true, checked: new Promise(() => {}), close() { this.open = false; }});
  Object.assign(h.context, {Worker: class {}, planForPageWork: () => {}, planWord: w => `${w.what} ${w.done}`, planCheckedWord: () => 'Cost checked.', askAbout: () => null, ...more});
  h.context.solveCraft = (c, signal, told) => { const s = {signal, told, stops: 0}; searches.push(s); return {answer: new Promise((resolve, reject) => Object.assign(s, {resolve, reject})), stop: () => { s.stops++; }}; };
  return {h, searches, solved, pending: h.UI.planWithSim({name: 'craft', runes: null, recipe: {}, ...ctx}), later: () => new Promise(done => setTimeout(done, 5))};
}

test('while the search runs the page says what it works on and for how long, and shows no plan; then it shows one', async () => {
  let now = 0; const {h, searches, solved, pending, later} = searching({Date: {now: () => now}}), said = () => h.control('#simprogress').textContent;
  assert.match(h.out.innerHTML, /Working out the cheapest plan….*<b id="simtime">0:00<\/b> so far\. A big craft can take minutes\. You get one plan, when it's done\. Stop shows the best one found so far\..*id="stopsim"/s); assert.doesNotMatch(h.out.innerHTML, /longer/i);
  searches[0].told({what: 'list', done: 1200}); assert.equal(said(), 'list 1200'); now = 83400; h.tick(); assert.equal(h.control('#simtime').textContent, '1:23'); now = 3605000; h.tick(); assert.equal(h.control('#simtime').textContent, '60:05');
  // The older recipes are ready long before. They are no answer either.
  h.requests[0].resolve(result()); await later(); assert.equal(h.renders.length, 0); assert.match(h.out.innerHTML, /id="stopsim"/); searches[0].told({what: 'solve', done: 7}); assert.equal(said(), 'solve 7');
  const answer = solved(); searches[0].resolve(answer); await pending; assert.equal(h.renders.length, 1); assert.equal(h.UI.state().SOLVED, answer); assert.equal(searches.length, 1); assert.equal(searches[0].stops, 0);
  // A word that comes late finds nobody.
  searches[0].told({what: 'late', done: 1}); h.tick(); assert.doesNotMatch(h.out.innerHTML, /late/);
});

test('Stop ends the search and shows what it had in hand, once, whether or not the older recipes were ready', async () => {
  for (const ready of [true, false]) {
    const {h, searches, solved, pending, later} = searching(), stop = h.control('#stopsim'); if (ready) { h.requests[0].resolve(result(choice('Older'))); await later(); }
    stop.onclick(); assert.equal(searches[0].stops, 1); assert.equal(stop.disabled, true); assert.match(h.control('#simprogress').textContent, /Stopping/); assert.equal(searches[0].signal.aborted, false, 'the search is asked for its answer, not called off');
    if (!ready) { assert.equal(h.requests[0].options.signal.aborted, true); h.requests[0].resolve(result(choice('Half tested'))); } searches[0].told({what: 'list', done: 5}); assert.match(h.control('#simprogress').textContent, /Stopping/);
    const answer = solved({stopped: true}); searches[0].resolve(answer); await pending; assert.equal(h.UI.state().SOLVED, answer); assert.equal(h.renders.length, 1); assert.equal(h.UI.state().AUTOSIM === null, !ready, 'recipes that were not tested to the end are left out');
  }
  // Nothing in hand yet: it says so.
  const none = searching({planNoneHTML: v => `NONE ${v.plan.reason}`}); none.h.control('#stopsim').onclick(); none.h.requests[0].resolve(result()); none.searches[0].resolve({plan: {ok: false, reason: 'stopped'}, html: ''}); await none.pending; assert.match(none.h.out.innerHTML, /^NONE stopped/);
  // Without a worker the search comes after the recipes. Stopped before that, it is begun and ended at once.
  const page = searching({Worker: undefined}); assert.equal(page.searches.length, 0); page.h.control('#stopsim').onclick(); page.h.requests[0].resolve(result()); await page.later(); assert.deepEqual([page.searches.length, page.searches[0].stops], [1, 1]); page.searches[0].resolve(page.solved({stopped: true})); await page.pending; assert.equal(page.h.renders.length, 1);
});

test('the plan is played on behind the answer, and the page shows what it really costs when that is something else', async () => {
  const run = async got => { const {h, searches, solved, pending, later} = searching({renderPlan: () => { h.out.innerHTML = '<b id="plancost">100 ex</b><span id="plancheck">Checked by playing it 300 times</span><b id="planmost">At most 20% could be saved</b>'; }, planOpen: p => ({most: `At most ${Math.ceil(100 * (1 - 80 / p.expected))}%`})}), answer = solved(); let give; answer.checked = new Promise(done => { give = done; }); h.requests[0].resolve(result()); searches[0].resolve(answer); await pending; assert.equal(h.control('#plancost').textContent, ''); if (got === 'gone') h.UI.planWithSim({name: 'next', runes: null, recipe: {}}); give(got === 'gone' ? {tries: 9, margin: 0.1, cost: 5} : got); await later(); return {h, answer}; };
  const right = await run({tries: 12000, margin: 0.002, cost: null}); assert.equal(right.h.control('#plancost').textContent, ''); assert.equal(right.h.control('#plancheck').textContent, 'Checked by playing it 12,000 times on full items: the cost holds, give or take 0.4 ex.'); assert.equal(right.answer.plan.expected, 100);
  const off = await run({tries: 8000, margin: 0.002, cost: 104}); assert.equal(off.h.control('#plancost').textContent, '104 ex'); assert.equal(off.h.control('#plancheck').innerHTML, "<b>⚠ Corrected from 100 ex.</b> Played 8,000 times on full items, this plan costs 104 ex on average, give or take 0.4 ex. The steps stay the same; the costs on the cards are still the planner's own."); assert.equal(off.answer.plan.expected, 104);
  // What a better plan could save goes by the new cost. Where the cost holds, that stays as it was.
  assert.equal(off.h.control('#planmost').textContent, 'At most 24%'); assert.equal(right.h.control('#planmost').textContent, '');
  // Nothing to tell, or a plan that is no longer shown.
  assert.equal((await run(null)).h.control('#plancheck').textContent, ''); const gone = await run('gone'); assert.equal(gone.answer.plan.expected, 100); assert.equal(gone.answer.open, false);
});

test('changed item input cancels and suppresses its stale result', async () => {
  const h = fixture(), pending = h.UI.planWithSim({name: 'old item'});
  h.emit('change', h.node('ilvl'));
  assert.equal(h.requests[0].options.signal.aborted, true);
  h.requests[0].resolve(result()); await pending;
  assert.match(h.out.innerHTML, /Inputs changed\. Generate again/);
  assert.equal(h.renders.length, 0);
  assert.equal(h.UI.state().AUTOSIM, null);
  assertCleared(h);
});

test('only item controls trigger the cancellation listener; unrelated form interactions leave search active', async () => {
  for (const unrelated of ['craftname', 'modsearch', 'leaguesel', 'curdisplay', 'importbox']) {
    const h = fixture(), pending = h.UI.planWithSim({name: unrelated});
    h.emit('input', h.node(unrelated)); h.emit('change', h.node(unrelated));
    assert.equal(h.requests[0].options.signal.aborted, false, unrelated);
    assert.equal(h.UI.state().active, true, unrelated);
    h.requests[0].resolve(result(null)); await pending;
  }
  for (const target of [
    {id: 'base'}, {id: 'ilvl'}, {id: 'rarity'},
    {id: 'resolve', classes: ['importresolve']}, {id: 'mod-row', insideMods: true}
  ]) {
    const h = fixture(), pending = h.UI.planWithSim({name: target.id});
    h.emit('input', h.node(target.id, target.classes || [], !!target.insideMods));
    assert.equal(h.requests[0].options.signal.aborted, true, target.id);
    h.requests[0].resolve(result()); await pending;
    assert.equal(h.renders.length, 0);
    assertCleared(h);
  }
});

test('starting a second request aborts the first and an old resolved promise cannot clear or publish over it', async () => {
  const h = fixture(), first = h.UI.planWithSim({name: 'OLD'}), second = h.UI.planWithSim({name: 'NEW'});
  assert.equal(h.requests[0].options.signal.aborted, true);
  assert.equal(h.requests[1].options.signal.aborted, false);
  h.requests[0].resolve(result(choice('Old strategy'))); await first;
  assert.equal(h.renders.length, 0);
  assert.equal(h.UI.state().active, true);
  const progress = h.control('#simprogress');
  h.requests[0].options.onProgress('OLD');
  assert.notEqual(progress.textContent, 'OLD');
  h.requests[1].options.onProgress('NEW PROGRESS');
  assert.equal(progress.textContent, 'NEW PROGRESS');
  h.requests[1].resolve(result(choice('New strategy'))); await second;
  assert.equal(h.renders.length, 1);
  assert.match(h.out.innerHTML, /POLICY NEW/);
  assert.doesNotMatch(h.out.innerHTML, /POLICY OLD|Old strategy/);
  assertCleared(h);
});

test('a stale rejected search cannot replace a later successful recommendation', async () => {
  const h = fixture(), first = h.UI.planWithSim({name: 'OLD'}), second = h.UI.planWithSim({name: 'NEW'});
  h.requests[1].resolve(result(choice('Newest'))); await second;
  const newestMarkup = h.out.innerHTML;
  h.requests[0].reject(new Error('STALE ERROR')); await first;
  assert.equal(h.out.innerHTML, newestMarkup);
  assert.equal(h.renders.length, 1);
  assert.equal(h.errors.length, 0);
  assertCleared(h);
});

test('successful rendering sees selected shared state only during the render and then clears it', async () => {
  const h = fixture(), pending = h.UI.planWithSim({name: 'SUCCESS'}), selected = choice('Selected');
  h.requests[0].resolve(result(selected)); await pending;
  assert.equal(h.builds[0].shared.STRAT, selected.S);
  assert.equal(h.builds[0].shared.SIMRES, selected);
  assert.match(h.out.innerHTML, /Best tested crafting strategy/);
  assert.match(h.out.innerHTML, /class="shoplist"/);
  assertCleared(h);
});

test('current search failure renders an escaped error and no recommendation or shopping data', async () => {
  const h = fixture(), pending = h.UI.planWithSim({name: 'failure'});
  h.requests[0].reject(new Error('<script>bad</script>')); await pending;
  assert.match(h.out.innerHTML, /Could not complete the simulation/);
  assert.match(h.out.innerHTML, /&lt;script&gt;bad&lt;\/script&gt;/);
  assert.doesNotMatch(h.out.innerHTML, /<script>|class="policy"|class="shoplist"/);
  assert.equal(h.builds.length, 0); assert.equal(h.renders.length, 0);
  assert.equal(Object.keys(h.ledger()).length, 0);
  assert.equal(h.errors.length, 1);
  assertCleared(h);
});

test('the page goes to its answer, also when that is no plan or an error, but stays with someone who is typing prices', async () => {
  const none = {plan: {ok: false, reason: 'search-limited', detail: 'positions'}, html: ''}, run = async (solved, fail, typing) => { const h = fixture(); Object.assign(h.context, {planForPageWork: () => {}, planNoneHTML: () => 'NO PLAN'}); h.context.solveCraft = () => ({answer: Promise.resolve(solved), stop() {}}); h.typing(!!typing); const pending = h.UI.planWithSim({name: 'craft', runes: null}); if (fail) h.requests[0].reject(new Error('x')); else h.requests[0].resolve(result(null)); await pending; return h; };
  const h = await run(none); assert.equal(h.out.seen.length, 2); assert.match(h.out.seen[0], /id="stopsim"/, 'the search shows, with its Stop button'); assert.match(h.out.seen[1], /^NO PLAN/); assert.equal((await run(none, false, true)).out.seen.length, 0);
  const failed = await run(none, true); assert.equal(failed.out.seen.length, 2); assert.match(failed.out.seen[1], /Could not complete the simulation/);
  // Under the reason why there is no plan the table of the tested strategies is folded. (A plan is drawn by renderPlan, which goes there too.)
  assert.match(h.out.innerHTML, /^NO PLAN<details class="oldplan"><summary>[^<]+<\/summary><div class="simbox"><h4>No reliable strategy found/); assert.match(html, /function renderPlan\(html\)\{[^]*?seeAnswer\(\);[^]*?\n\}/);
});

test('the search in the worker runs beside the test of the strategies, and is called off with it', async () => {
  // It has begun before the strategies are through, once, and its answer is the page's, whichever comes first.
  for (const early of [true, false]) { const {h, searches, solved, pending, later} = searching(), answer = solved(); assert.equal(searches.length, 1); assert.equal(h.requests.length, 1); if (early) searches[0].resolve(answer); h.requests[0].resolve(result()); await later(); assert.equal(h.renders.length, early ? 1 : 0); if (!early) { assert.match(h.out.innerHTML, /stopsim/); searches[0].resolve(answer); } await pending; assert.equal(searches.length, 1); assert.equal(h.UI.state().SOLVED, answer); assert.equal(answer.open, true); }
  // Another input while the strategies are tested: the search is told, and an answer that is there already is not left behind in its worker.
  for (const early of [true, false]) { const {h, searches, solved, pending, later} = searching(), answer = solved(); if (early) searches[0].resolve(answer); h.UI.cancelPendingSimulation(); assert.equal(searches[0].signal.aborted, true); assert.equal(h.requests[0].options.signal.aborted, true); if (!early) searches[0].resolve(answer); h.requests[0].resolve(result()); await pending; await later(); assert.equal(answer.open, false); assert.equal(h.UI.state().SOLVED, null); }
  // The strategies fail, or the search does: an error that is told, and nothing goes on behind it.
  const a = searching(), late = a.solved(); a.searches[0].resolve(late); a.h.requests[0].reject(new Error('strategies')); await a.pending; await a.later(); assert.match(a.h.out.innerHTML, /Could not complete the simulation.*strategies/); assert.deepEqual([a.searches[0].signal.aborted, late.open], [true, false]);
  const b = searching(); b.searches[0].reject(new Error('search')); b.h.requests[0].resolve(result()); await b.pending; assert.match(b.h.out.innerHTML, /Could not complete the simulation.*search/);
  // Without a worker, or for a craft that a worker cannot be told, it comes after the strategies.
  for (const [more, ctx] of [[{Worker: undefined}, {}], [{}, {recipe: undefined}]]) { const {h, searches, solved, pending, later} = searching(more, ctx); assert.equal(searches.length, 0); h.requests[0].resolve(result()); await later(); assert.equal(searches.length, 1); searches[0].resolve(solved()); await pending; assert.equal(h.renders.length, 1); }
  // The worker of a plan that is no longer shown is ended; and nothing on the page offers a longer search any more.
  const c = searching(), first = c.solved(); c.h.requests[0].resolve(result()); c.searches[0].resolve(first); await c.pending; const next = c.h.UI.planWithSim({name: 'next', runes: null, recipe: {}}); assert.equal(first.open, false); c.h.requests[1].resolve(result()); c.searches[1].resolve(c.solved()); await next; assert.doesNotMatch(html, /searchlonger|Search longer|maxMs/);
});

test('Perfect Flux is a remark on a base that grants a skill: with its price or without, never part of the cost, and not where the item\'s skill is at level 20 already', () => {
  const {priced, baseNamed, craft} = require('./support/page-kit.cjs'), {createEngine} = require('../engine.cjs'), facts = createEngine().CLIENT_FACTS.skillBases;
  assert.deepEqual([facts.Sceptres, facts.Staves, facts.Wands, [...facts.Amulets].length], ['all', 'all', 'all', 3]);
  const of = (name, prices, options = {}) => { const E = priced({'Orb of Transmutation': 0.3, 'Orb of Augmentation': 0.3, ...prices}), base = baseNamed(E, name), mod = base.mods.find(m => !m.des && !m.essOnly && !m.blood && !m.tree && m.tiers[0].weight > 0), C = craft(E, base, {want: [E.flatten(mod, mod.tiers.length - 1)], basePrice: 5, leftovers: true}), view = E.context.V.planForPage(C, {trials: 0}); assert.ok(view.plan.ok); return {cost: view.plan.expected, html: E.context.planViewHTML(view, {basePrice: 5, ...options})}; };
  const flux = {'Perfect Flux': 10159.5}, none = of('Sceptre', {}), dear = of('Sceptre', flux); assert.match(none.html, /Optional: Perfect Flux raises the skill on this item to level 20\. It has no price here/); assert.match(dear.html, /It costs [^<]*\. That comes on top of the cost above\./); assert.equal(dear.cost, none.cost);
  for (const name of ['Wand', 'Staff', 'Fire Staff']) assert.match(of(name, flux).html, /Perfect Flux/, name); for (const name of ['Ring', 'Amulet', 'Warstaff']) assert.doesNotMatch(of(name, flux).html, /Perfect Flux/, name);
  assert.doesNotMatch(of('Sceptre', flux, {finish: true, skillLevel: 20}).html, /Perfect Flux/); assert.match(of('Sceptre', flux, {finish: true, skillLevel: 18}).html, /Perfect Flux/); assert.match(of('Amulet', flux, {finish: true, skillLevel: 11}).html, /Perfect Flux/);
  const read = createEngine().context.readItem || priced({}).context.readItem; if (read) assert.equal(read('Item Class: Staves\nRarity: Rare\nBlight Spire\nGelid Staff\n--------\nItem Level: 80\n--------\nGrants Skill: Level 19 Freezing Shards\n--------\n').skillLevel, 19);
});
