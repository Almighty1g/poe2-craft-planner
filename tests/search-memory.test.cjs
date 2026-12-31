'use strict';
// What a search keeps: every item once and every step once, in flat arrays, out of one room of so many bytes. Where that is too little it leaves things out, says so, and never fails.
// (The room the page gives it is a part of the memory that is free: tests at the end.)
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const {createEngine, planItem, prng, SHIFT, flatOf, stepsAt, leadsTo} = require('./support/solver-kit.cjs'), {plain, page, priced, craft, text} = require('./support/page-kit.cjs'), {crafts, load} = require('./bench/crafts.cjs');
const ROOT = path.resolve(__dirname, '..'), MB = 2 ** 20, bench = name => load(ROOT).one(crafts.find(c => c.name === name)), near = (a, b, why, within = 1e-9) => assert.ok(Math.abs(a - b) <= within * Math.max(1, Math.abs(b)), `${why || ''}: ${a} against ${b}`);
const inside = (E, code) => vm.runInContext(code, E.context);

test('steps in flat arrays are what was put in: over the ends of the blocks, with rows of chances that many steps share, and steps that can leave everything as it is', () => {
  const E = createEngine(), R = prng(7 + SHIFT), rows = Array.from({length: 40}, (_, k) => { const n = k < 2 ? 700 : 1 + Math.floor(R() * 9), w = Array.from({length: n}, () => R()), sum = w.reduce((a, b) => a + b, 0); return w.map(x => x / sum); }), places = [];
  for (let i = 0; i < 9000; i++) places.push(Array.from({length: Math.floor(R() * 5)}, (_, m) => { const p = rows[Math.floor(R() * R() * rows.length)], again = R() < 0.2 ? 1 + Math.floor(R() * 5) : 1; return [m, p.map(x => [Math.floor(R() * 9000), x]), again]; }));
  const flat = flatOf(E, places), steps = places.flat().length; assert.ok(flat.steps > 2 ** 14 && flat.results > 2 ** 18, `${flat.steps} steps with ${flat.results} results`);
  places.forEach((list, i) => { const at = stepsAt(flat, i); assert.equal(at.length, list.length); list.forEach(([m, to, again], k) => { const got = []; flat.each(at[k], (j, p) => { got.push([j, p]); }); assert.equal(flat.entry(at[k]), m); assert.equal(flat.again(at[k]), again); assert.deepEqual(got, to); }); });
  // Every row once, also with how often it is taken in front of it: all of it is a small part of what the steps have.
  const all = places.flat().reduce((n, [, to]) => n + to.length, 0); assert.ok(flat.held < all / 20, `${flat.held} chances kept, ${all} in ${steps} steps`);
  const V = Float64Array.from({length: 9000}, () => R()), mark = Uint8Array.from({length: 9000}, () => R() < 0.7 ? 1 : 0); for (const i of [0, 17, 8000]) for (const u of stepsAt(flat, i)) { const to = leadsTo(flat, u); let sum = 0; flat.each(u, (j, p) => { sum += p * V[j]; }); near(flat.mean(u, V), sum, 'the average', 1e-14); assert.equal(flat.all(u, mark), to.every(j => mark[j])); assert.equal(flat.some(u, mark), to.some(j => mark[j])); }
});

test('an item is kept as its key only, and read from it: every item of a search is the one that it was', () => {
  for (const name of ['general-1057', 'general-1085']) { const {E, C} = bench(name), X = E.context, G = E.solverGraph(X.solverContext(C, {})), fresh = X.solverFresh(G.M); let n = 0;
    for (let i = 0; i < G.keys.length; i++) { const s = G.stateAt(i); if (s === 'dead') { assert.equal(G.keys[i], 'dead'); continue; } n++; assert.equal(E.solverKey(Object.assign({}, s, {k: undefined})), G.keys[i]); assert.deepEqual(Object.keys(plain(s)).filter(k => k !== 'k').sort(), Object.keys(plain(fresh)).filter(k => k !== 'k').sort()); assert.equal(G.index.get(G.keys[i]), i); }
    assert.ok(n > 300, `${name}: ${n}`); }
});

// general-1057: 2,000 items, and 4,000 with the levels for the omen, which takes more than half off. general-1012: 6,500 items, 800 without runes and with one Forgemark.
test('with less room the plan has less in it, says what, and is never cheaper for it; with hardly any there is none, and that is said too', () => {
  for (const [name, sizes] of [['general-1057', [null, 8, 5, 3, 0.5]], ['general-1012', [null, 40, 10, 6, 4, 0.5]]]) {
    let last = 0, less = 0; const full = (() => { const {E, C} = bench(name); return E.solvePlan(C, {simple: false}); })();
    for (const mb of sizes) {
      const {E, C} = bench(name), plan = E.solvePlan(C, {simple: false, ...(mb ? {maxBytes: mb * MB} : {})}), what = `${name} with ${mb} MB`; if (!plan.ok) { assert.equal(mb, 0.5, what); assert.deepEqual([plan.reason, plan.detail], ['search-limited', 'memory']); continue; }
      assert.ok(mb == null || plan.memory.used <= mb * MB, what); assert.ok(plan.expected >= last * (1 - 1e-9), `${what}: ${plan.expected} after ${last}`); last = plan.expected; assert.ok(plan.solution.certain);
      if (!plan.memory.short) { near(plan.expected, full.expected, what); assert.deepEqual(plain(plan.whittling), plain(full.whittling)); assert.equal(plan.least, full.least); continue; }
      less++; assert.equal(plan.provenCheapest, false, what); assert.ok(plan.marksPerItem < full.marksPerItem || plan.runesDropped || plan.whittling.tooLarge || plan.whittling.linesOf || plan.whittling.without, what); assert.ok(plan.caveats.some(c => /more items or more (time|memory) than|than the search allows/.test(c)), what);
      const V = page().context.V.planOpen({...plan, solution: undefined}); assert.match(V.why.join(' '), /It could use \d+ MB of memory on this PC\. Close other programs and try again/);
    }
    assert.ok(less >= 2, `${name}: ${less} with less in it`);
  }
  // Whatever it is that there is no room for, down to the first empty list: a plan or that reason, never an error. (At some of these the room ends in the middle of an item's steps.)
  let plans = 0; for (let b = 1e4; b < 1.5e7; b *= 1.35) { const {E, C} = bench('general-1067'), plan = E.solvePlan(C, {maxBytes: Math.round(b)}); if (plan.ok) { plans++; assert.ok(plan.solution.certain && plan.memory.used <= b); } else assert.deepEqual([plan.reason, plan.detail], ['search-limited', 'memory']); } assert.ok(plans > 2 && plans < 20, `${plans} plans`);
});

// (Without the craft's chance for the reveal: with it a bone gives any of the three, for a thirtieth of the price, and the omen is no longer what this is about.)
// A crossbow after three modifiers that takes runes and Forgemarks: 12,400 items, and a plan with the omen for a sixth of the price. All of it takes 42 MB, without the runes 12 (and costs the same).
test("where there is no room for all of the omen's search the smaller searches have their turn with it, and nothing stays in the room for those before", () => {
  const huge = crafts.find(c => c.name === 'crossbow-huge-6'), one = () => load(ROOT).one({...huge, desChance: null, want: huge.want.filter(([id]) => ['5115', '5121', '5354'].includes(id))}), full = (() => { const {E, C} = one(); return E.solvePlan(C, {simple: false}); })();
  assert.ok(!full.memory.short && full.whittling.searched && !full.whittling.linesOf && full.runes.length > 0); const plain = full.solution.plain.expected; assert.ok(plain > 5 * full.expected, `${plain} without the omen`);
  for (const part of [0.8, 0.45, 0.3]) { const {E, C} = one(), most = Math.round(part * full.memory.used), plan = E.solvePlan(C, {maxBytes: most, simple: false}); assert.ok(plan.memory.short && plan.memory.used <= most, `${part}`); assert.ok(plan.expected <= 1.001 * full.expected && plan.expected >= full.expected * (1 - 1e-6), `${part} of the room: ${plan.expected} against ${full.expected}`);
    assert.ok(!plan.whittling.linesOf && !plan.provenCheapest); assert.ok(plan.runesDropped || plan.whittling.without.includes('runes'), 'and it says what it did without'); }
});

// The items of a search are also kept by name, in the memory that the program has for its own objects. That is measured where it can be (solverHeapUse), and a search that would fill it is
// given up like one without room, in place of an end of the whole page.
test("the program's own memory: with it nearly full a large search is given up and the answer says so; with enough of it the plan is the same as without the measuring", () => {
  const huge = crafts.find(c => c.name === 'crossbow-huge-6'), one = () => load(ROOT).one({...huge, desChance: null, want: huge.want.filter(([id]) => ['5115', '5121', '5354'].includes(id))}), full = (() => { const {E, C} = one(); return E.solvePlan(C, {levels: false, simple: false}); })();
  { const {E, C} = one(); let asked = 0; E.context.solverHeapUse = () => { asked++; return 0.95; }; const none = E.solvePlan(C, {levels: false, simple: false}); assert.ok(asked > 0, 'it is looked at while the items are listed');
    // (Only a search of some thousand items is ever given up for it: what is left here is the smallest one, without runes and marks, or none.)
    if (none.ok) { assert.equal(none.memory.short, true); assert.ok(!none.provenCheapest && none.least == null && none.positions < full.positions && none.expected >= full.expected * (1 - 1e-9), `${none.expected} against ${full.expected}`); } else assert.deepEqual([none.reason, none.detail], ['search-limited', 'memory']); }
  { const {E, C} = one(); E.context.solverHeapUse = () => 0.5; const same = E.solvePlan(C, {levels: false, simple: false}); assert.equal(same.expected, full.expected); assert.equal(same.memory.short, false); }
  // Full for a while, then not: the first search is given up, a smaller one is made, and the plan says that it had too little room and is not called the cheapest.
  { const {E, C} = one(); let asked = 0; E.context.solverHeapUse = () => ++asked <= 1 ? 0.95 : 0.5; const part = E.solvePlan(C, {levels: false, simple: false}); if (part.ok) { assert.equal(part.memory.short, true); assert.ok(part.expected >= full.expected * (1 - 1e-9)); } else assert.deepEqual([part.reason, part.detail], ['search-limited', 'memory']); }
});
test('a plan whose search was let go for want of room can still be asked what other prices would do: the craft is listed again; and where there is no room for that, it is said which tools were not looked at', () => {
  const asked = {maxMs: 0, levels: false}, rows = l => [...l].map(x => [x.tool, x.factor, Math.round(x.expectedBestThen * 1e6), plain(x.toolsThen).join()]), kit = bench('general-1215'), tight = (() => { const {E, C} = bench('general-1215'); return E.solvePlan(C, {maxBytes: 13 * MB}); })(), few = tight.marksLimited ? {maxMarks: tight.marksPerItem} : {},
    // (With so little room the search places fewer Forgemarks per item: the search to hold it against is the one with as many.)
    other = kit.E.solvePlan(kit.C, {levels: false, ...few}), whole = rows(kit.E.solverSensitivity(other.solution, asked)); assert.ok(!other.solution.slim && whole.length > 3, `${whole.length} rows`);
  const {E, C} = bench('general-1215'), plan = E.solvePlan(C, {maxBytes: 13 * MB}), S = plan.solution; assert.ok(plan.whittling.tooLarge && S.slim && S.flat.steps <= S.flat.places, 'only the steps of the plan are left'); near(S.expected, other.expected, 'the same plan', 1e-6); near(E.context.solverEvaluate(S, C.p), S.expected, 'its cost', 1e-6);
  const list = E.solverSensitivity(S, asked), had = rows(list); assert.ok(had.length > 0); for (const row of had) assert.ok(whole.some(x => x.join() === row.join()), row.join()); assert.equal(had.length + [...list.left].reduce((n, t) => n + whole.filter(x => x[0] === t).length, 0), whole.length, 'every other one is named');
  const tables = E.solverCompare(S, {now: {}, dear: {'Chaos Orb': 40}}, {levels: false}); for (const row of tables) if (row.expected != null) near(row.expected, kit.E.solverCompare(other.solution, {[row.market]: row.market === 'dear' ? {'Chaos Orb': 40} : {}}, {levels: false})[0].expected, row.market, 1e-6); assert.ok(tables[0].expected > 0);
});

test('through the Node API: the room is an option, and the answer says how much of it was used', () => {
  const E = createEngine(), ring = Object.keys(E.BASES).find(k => E.BASES[k].name === 'Ring'), life = E.BASES[ring].mods.find(m => m.name === '+# to maximum Life' && !m.des), ask = solver => planItem(createEngine(), {baseId: ring, targets: [{id: life.id, tier: 2}], basePrice: 5, solver: {trials: 0, ...solver}, search: {screenN: 8, finalN: 20, screenMs: 0, finalMs: 0, minTrials: 5}}).solver;
  const full = ask({}); assert.equal(full.ok, true); assert.ok(full.memory.used > 0 && full.memory.most === 3 * 2 ** 30 && full.memory.short === false); near(full.least, full.expectedExalted, 'proven'); assert.equal(full.provenCheapest, true); assert.equal(ask({maxBytes: 64 * MB}).memory.most, 64 * MB); const none = ask({maxBytes: 1000}); assert.deepEqual([none.ok, none.reason, none.detail], [false, 'search-limited', 'memory']);
});

test('the room is counted: what a search gives up is free again, the solving gives back all but its answer, and a plan that was in hand is kept when the room ends in the middle', () => {
  const {E, C} = bench('general-1057'), X = E.context, K = X.solverContext(C, {}), Room = inside(E, 'SolverRoom'), FULL = inside(E, 'SOLVER_FULL'), room = new Room(200 * MB), G = E.solverGraph(K, {room}), listed = room.used; assert.ok(listed > 1e6 && room.peak === listed);
  const R = E.solverSolve(G, null, {}); assert.ok(room.peak > listed); assert.equal(room.used, listed + 12 * G.keys.length, 'a cost and a step for every item'); const before = room.used; X.solverWhittleBound(G, R, {}); assert.ok(room.used <= before + 12 * G.keys.length, 'the limit takes its steps away again');
  const H = X.solverLevelGraph(G, {rolls: X.solverRolls(R)}), had = room.used, S = E.solverSolve(H, null, {upper: H.costsOf(R)}); assert.ok(S.converged && room.used === had + 12 * H.base.length);
  // No room for it at all: that is told, and nothing stays taken. Room for a first plan, but not for all that comes after it: that plan is the answer.
  const tight = new Room(room.used + 1000), Q = Object.assign(Object.create(Object.getPrototypeOf(G)), G, {room: tight}); tight.used = room.used; assert.throws(() => E.solverSolve(Q, null, {}), e => e === FULL); assert.equal(tight.used, room.used); assert.equal(tight.short, true);
  // (tried: the room ends when something is asked of it for the nth time.)
  const tried = n => { const some = new Room(1e12), take = some.take; let asked = 0; some.take = function (bytes) { if (++asked >= n) this.most = this.used; return take.call(this, bytes); }; try { return E.solverSolve(Object.assign(Object.create(Object.getPrototypeOf(H)), H, {room: some}), null, {upper: H.costsOf(R)}); } catch (e) { assert.equal(e, FULL); assert.equal(some.used, 0); return null; } };
  let none = 0, cut = 0, all = 0; for (let n = 1; n < 40 && !all; n++) { const T = tried(n); if (!T) { none++; assert.equal(cut, 0); continue; } if (!T.full) { all++; near(T.expected, S.expected); continue; } cut++; assert.ok(T.certain && !T.converged && T.expected >= S.expected * (1 - 1e-9)); near(T.expected, X.solverEvaluate(T, C.p), 'its own cost'); }
  assert.ok(none > 0 && cut > 0 && all === 1, `${none} without a plan, ${cut} with the one in hand, ${all} finished`);
});

test('a plan is kept for single items without the steps that it does not take: a small part of the search, and the same answers', () => {
  const {E, C} = bench('general-1076'), plan = E.solvePlan(C), S = plan.solution, slim = E.context.solverSlim(S); assert.ok(S.base && S.flat.steps > 1e6, `${S.flat.steps} steps`); assert.ok(slim.flat.steps <= S.flat.places && slim.flat.results < S.flat.results / 2, `${slim.flat.results} of ${S.flat.results} results`);
  // Nor does it hold on to anything else that is large: the plan without the omen, and what the notes of the levels have worked out on the way.
  assert.ok(S.plain && !slim.plain); assert.equal([...S.M.notes.lists].reduce((n, l) => n + l.memo.reduce((m, x) => m + x.size, 0), 0), 0);
  let looked = 0; for (let i = 0; i < S.flat.places; i += 97) { const a = S.choice[i], b = slim.choice[i]; assert.equal(!a, !b); if (!a) continue; looked++; assert.deepEqual([b.m, [...b.to], [...b.p], [...b.why]], [a.m, [...a.to], [...a.p], [...a.why]]); } assert.ok(looked > 1000, `${looked}`);
});

test('on the page: a search may use half of the memory that is free, and at most half of all there is; the app has 4 GB for its heap', async () => {
  const html = fs.readFileSync(path.join(ROOT, 'renderer/index.html'), 'utf8'), a = html.indexOf('async function searchRoom()'), b = html.indexOf('// One search, shown when it is done.', a); assert.ok(a > 0 && b > a); const GB = 2 ** 30, room = async had => { const c = vm.createContext({window: had.api ? {poeapi: {memory: had.api}} : {}, navigator: had.navigator || {}}); return plain(await vm.runInContext(`(${html.slice(a, b)})()`, c)); };
  assert.deepEqual(await room({api: async () => ({total: 16 * GB, free: 9 * GB})}), {maxBytes: 4.5 * GB}); assert.deepEqual(await room({api: async () => ({total: 8 * GB, free: 1 * GB})}), {maxBytes: 0.5 * GB}); assert.deepEqual(await room({api: async () => ({total: 8 * GB, free: 0.1 * GB})}), {maxBytes: GB / 4}, 'never less than small crafts need');
  assert.deepEqual(await room({api: async () => { throw Error('an older app'); }}), {}); assert.deepEqual(await room({}), {}); assert.deepEqual(await room({navigator: {deviceMemory: 8}}), {maxBytes: 2 * GB});
  // The number goes with the craft to the worker, and from there into the search.
  assert.match(html, /search=solveCraft\(ctx,controller\.signal,word=>\{ if\(!stopped\) say\("#simprogress",planWord\(word\)\); \},searchRoom\(\)\)/); assert.match(html, /planForPageWork\(ctx,await room\)/); assert.match(html, /basePrice\},options\}\);/); const E = page(), {E: F, C} = bench('general-1057'); assert.equal(F.context.V.planForPage(C, {maxBytes: 5 * MB, trials: 0}).plan.memory.most, 5 * MB); assert.ok(E);
  const main = fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8'); assert.match(main, /appendSwitch\("js-flags", "--max-old-space-size=4096"\)/); assert.ok(main.indexOf('appendSwitch') < main.indexOf('app.whenReady()')); assert.match(main, /handle\("memory", [\s\S]*?return \{ total: os\.totalmem\(\), free: os\.freemem\(\)/); assert.match(fs.readFileSync(path.join(ROOT, 'preload.js'), 'utf8'), /memory: \(\) => ipcRenderer\.invoke\("memory"\)/);
});
