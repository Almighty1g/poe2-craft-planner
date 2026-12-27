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
  const listeners = {}, requests = [], builds = [], renders = [], errors = [];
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
      if (value.includes('id="cancelsim"')) controls['#cancelsim'] = node('cancelsim');
      if (value.includes('id="simprogress"')) controls['#simprogress'] = node('simprogress');
    }
  });
  let context;
  const sandbox = {
    AbortController, SIM_MIN_COMPLETIONS: 100, out,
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
    ledger: () => ledger, resets: () => resetCount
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

test('cancel button aborts the search and ignores later results and progress', async () => {
  const h = fixture(), pending = h.UI.planWithSim({name: 'cancelled'});
  h.control('#cancelsim').onclick();
  assert.equal(h.requests[0].options.signal.aborted, true);
  const cancelledMarkup = h.out.innerHTML;
  h.requests[0].options.onProgress('STALE PROGRESS');
  h.requests[0].resolve(result()); await pending;
  assert.equal(h.out.innerHTML, cancelledMarkup);
  assert.match(h.out.innerHTML, /Simulation cancelled/);
  assert.equal(h.builds.length, 0); assert.equal(h.renders.length, 0);
  assert.equal(h.UI.state().AUTOSIM, null);
  assertCleared(h);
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
  const none = {plan: {ok: false, reason: 'search-limited', detail: 'time'}, html: '', aside: true}, run = async (solved, fail, typing) => { const h = fixture(); Object.assign(h.context, {setTimeout, solverForPage: () => none, planNoneHTML: () => 'NO PLAN'}); h.context.solveCraft = async () => solved; h.typing(!!typing); const pending = h.UI.planWithSim({name: 'craft', runes: null}); if (fail) h.requests[0].reject(new Error('x')); else h.requests[0].resolve(result(null)); await pending; return h; };
  const h = await run(none); assert.equal(h.out.seen.length, 1); assert.match(h.out.seen[0], /^NO PLAN/); assert.equal((await run(none, false, true)).out.seen.length, 0);
  const failed = await run(none, true); assert.equal(failed.out.seen.length, 1); assert.match(failed.out.seen[0], /Could not complete the simulation/);
  // Under a craft that was too big the table of the tested strategies is folded. (A plan is drawn by renderPlan, which goes there too.)
  assert.match(h.out.innerHTML, /^NO PLAN<details class="oldplan"><summary>[^<]+<\/summary><div class="simbox"><h4>No reliable strategy found/); assert.match(html, /function renderPlan\(html\)\{[^]*?seeAnswer\(\);[^]*?\n\}/);
});

test('the search in the worker runs beside the test of the strategies, and is ended with it', async () => {
  const solved = () => ({plan: {ok: true}, aside: true, open: true, close() { this.open = false; }}), begin = (more, ctx) => { const h = fixture(), asked = []; Object.assign(h.context, {setTimeout, Worker: class {}, solverForPage: () => solved(), askAbout: () => null, ...more}); h.context.solveCraft = (c, signal, options) => new Promise((resolve, reject) => asked.push({signal, options, resolve, reject})); return {h, asked, pending: h.UI.planWithSim({name: 'craft', runes: null, recipe: {}, ...ctx})}; };
  // It has begun before the strategies are through, once, and its answer is the page's, whichever comes first.
  for (const early of [true, false]) { const {h, asked, pending} = begin(), answer = solved(); assert.equal(asked.length, 1); assert.equal(h.requests.length, 1); if (early) asked[0].resolve(answer); h.requests[0].resolve(result()); await new Promise(done => setTimeout(done, 5)); assert.equal(h.renders.length, early ? 1 : 0); if (!early) { assert.match(h.out.innerHTML, /cancelsim/); asked[0].resolve(answer); } await pending; assert.equal(asked.length, 1); assert.equal(h.UI.state().SOLVED, answer); assert.equal(answer.open, true); }
  // Cancelled while the strategies are tested: the search is told, and an answer that is there already is not left behind in its worker.
  for (const early of [true, false]) { const {h, asked, pending} = begin(), answer = solved(); if (early) asked[0].resolve(answer); h.UI.cancelPendingSimulation(); assert.equal(asked[0].signal.aborted, true); if (!early) asked[0].resolve(answer); h.requests[0].resolve(result()); await pending; await new Promise(done => setTimeout(done, 5)); assert.equal(answer.open, false); assert.equal(h.UI.state().SOLVED, null); }
  // The strategies fail, or the search does: an error that is told, and nothing goes on behind it.
  const a = begin(), late = solved(); a.asked[0].resolve(late); a.h.requests[0].reject(new Error('strategies')); await a.pending; await new Promise(done => setTimeout(done, 5)); assert.match(a.h.out.innerHTML, /Could not complete the simulation.*strategies/); assert.deepEqual([a.asked[0].signal.aborted, late.open], [true, false]);
  const b = begin(); b.asked[0].reject(new Error('search')); b.h.requests[0].resolve(result()); await b.pending; assert.match(b.h.out.innerHTML, /Could not complete the simulation.*search/);
  // Without a worker, or for a craft that a worker cannot be told, it would hold the page up: it comes after the strategies.
  for (const [more, ctx] of [[{Worker: undefined}, {}], [{}, {recipe: undefined}]]) { const {h, asked, pending} = begin(more, ctx); assert.equal(asked.length, 0); h.requests[0].resolve(result()); await new Promise(done => setTimeout(done, 5)); assert.equal(asked.length, 1); asked[0].resolve(solved()); await pending; assert.equal(h.renders.length, 1); }
});

test('a longer search keeps the tested strategies and gives the order of steps a minute', async () => {
  const h = fixture(), asked = [], solved = aside => ({plan: {ok: true}, aside});
  Object.assign(h.context, {setTimeout, solverForPage: () => solved(false)}); h.context.solveCraft = async (ctx, signal, options) => { asked.push(options && {...options}); return solved(true); };
  const pending = h.UI.planWithSim({name: 'craft', runes: null}); h.requests[0].resolve(result()); await pending;
  assert.equal(h.UI.state().SOLVED.longer, true); assert.deepEqual(asked, [undefined]);
  const last = h.UI.last(), again = h.UI.planWithSim(last.ctx, last); assert.match(h.out.innerHTML, /Searching longer/); await again;
  assert.equal(h.requests.length, 1, 'the strategies are not tested again'); assert.deepEqual(asked, [undefined, {maxMs: 60000}]);
  assert.equal(h.UI.state().SOLVED.longer, false, 'once is enough'); assert.equal(h.renders.length, 2);
  // The worker of a plan that is no longer shown is ended.
  let closed = 0; h.UI.state().SOLVED.close = () => { closed++; }; const next = h.UI.planWithSim(last.ctx, last); assert.equal(closed, 1); await next; assert.equal(closed, 1);
  assert.match(html, /closest\("#searchlonger"\) && lastPlanned\) planWithSim\(lastPlanned\.ctx,lastPlanned\)/);
});
