'use strict';
// The solver core (solver-core/, Rust as WebAssembly; renderer/solver-core.js) does the work of solverRoundsWork and solverSafePlacesWork. The JavaScript is the reference: costs, steps, rounds and all else that comes out
// have to be the same to the last bit, on made-up graphs and in whole searches, when it is stopped, when the time or the room runs out; and where the core can't work, the JavaScript does.
process.env.POE2_SOLVER_CORE = '1';      // (for the engines that the made-up rings make themselves)
const test = require('node:test'), assert = require('node:assert/strict'), vm = require('node:vm'), fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const {createEngine} = require('../engine.cjs'), {madeUpGraph} = require('./support/made-up-graphs.cjs'), {twin, graphsApart} = require('./support/core-twin.cjs'), {pick} = require('./support/random-crafts.cjs'), {CRAFTS, page, plain} = require('./support/page-kit.cjs'), {exactRing, fluxRing} = require('./support/exact-rings.cjs'), {prng} = require('./support/random-crafts.cjs'), {madeUpBase} = require('./support/solver-kit.cjs'), {setPrices} = require('./support/fixed-prices.cjs');
const E = createEngine({core: true}), inside = (text, e = E) => vm.runInContext(text, e.context), core = inside('solverCore'), STOP = inside('SOLVER_STOP'), FULL = inside('SOLVER_FULL'), SPENT = inside('SOLVER_SPENT'), SEED = Number(process.env.POE2_CHECK_SEED || 20261228);
const JS = {rounds: inside('solverRoundsWork'), safe: inside('solverSafePlacesWork')}, shape = f => { const {most, home} = core; try { return f(); } finally { Object.assign(core, {most, home}); inside('0'); } };
// Runs work to its end: {got or thrown, words}. at: after so many looks it is told to stop.
const run = (work, at = Infinity) => { const words = []; let k = 0; try { for (let s = work.next(); ;) { if (s.done) return {got: s.value, words}; words.push(`${s.value.what} ${s.value.round || ''}`); s = ++k >= at ? work.throw(STOP) : work.next(); } } catch (e) { if (e !== STOP && e !== FULL && e !== SPENT) throw e; return {thrown: e, words}; } };
const bits = a => Buffer.from(a.buffer, a.byteOffset, a.byteLength), same = (a, b) => a.length === b.length && bits(a).equals(bits(b));
const PARTS = ['expected', 'rounds', 'converged', 'certain', 'stopped', 'full', 'spent', 'work'];
// How a and b, two answers of the solving, differ: null, or in what.
const apart = (a, b) => { if (a.thrown !== b.thrown) return `thrown: ${String(a.thrown)} against ${String(b.thrown)}`; if (a.words.join() !== b.words.join()) return `${a.words.length} words against ${b.words.length}`; if (a.thrown) return null; const x = a.got, y = b.got; return !same(x.V, y.V) ? 'costs' : !same(x.taken, y.taken) ? 'steps' : PARTS.find(k => !Object.is(x[k], y[k])) || null; };
// The same graph solved by both. opts(): fresh options for each. room: how much there is.
const solved = (work, G, opts, at) => { let used = 0, peak = 0; const {most} = G.flat.room, out = run(work(G, null, opts(), n => { if (used + n > most) throw FULL; used += n; peak = Math.max(peak, used); }), at); return {...out, peak, used}; };
const both = (G, opts, at) => { const a = solved(JS.rounds, G, opts, at), b = solved(core.rounds, G, opts, at), why = apart(a, b); return {a, b, why: why || (a.peak !== b.peak || a.used !== b.used ? `room: ${a.peak} against ${b.peak}` : null)}; };

test('the module is there, and it is the one that its file names', () => {
  assert.ok(core, 'the core is loaded'); assert.equal(inside('solverCore', createEngine({core: false})), null); const text = fs.readFileSync(path.join(__dirname, '../renderer/solver-core-wasm.js'), 'utf8'), wasm = Buffer.from(/="([^"]+)"/.exec(text)[1], 'base64'); assert.equal(/module: ([0-9a-f]{64})/.exec(text)[1], crypto.createHash('sha256').update(wasm).digest('hex')); assert.doesNotMatch(wasm.toString('latin1'), /\/Users\/|\/home\/|C:\\/);
});

test('made-up graphs: the same costs, steps, rounds, words and room to the last bit', () => {
  const R = E.mulberry(SEED), tally = {graphs: 0, converged: 0, uncertain: 0, runs: 0, homes: 0, mended: 0};
  for (let k = 0; k < 1500; k++) {
    const n = pick(R, [3, 8, 20, 60, 60, 200, 200, 600]), G = madeUpGraph(E, R, {n, loops: pick(R, [0, 0.05, 0.3, 1]), hard: k % 3 === 0, leveled: k % 4 === 0, passes: pick(R, [0, 0.15, 0.4])}), what = `graph ${k} of ${SEED}`; core.home = k % 5 === 0 ? 0 : 200000;
    const plainRun = both(G, () => ({})); assert.equal(plainRun.why, null, what); tally.graphs++; if (plainRun.a.got.converged) tally.converged++; if (!plainRun.a.got.certain) tally.uncertain++; if (core.home === 0) tally.homes++;
    // From another plan, at other prices, with costs given, with steps left out, cut short by rounds and by a clock.
    const S = plainRun.a.got, steps = G.flat.steps, skip = new Set(Array.from({length: 1 + Math.floor(R() * 5)}, () => Math.floor(R() * steps))), other = G.C.p, {table} = G, bent = Object.fromEntries(Object.entries(table).map(([t, c]) => [t, c * pick(R, [0.5, 1, 3])])), step = pick(R, [1, 5, 50]), upper = S.V.map(v => { const x = pick(R, [1, 1, 1.5, Infinity]); return v === 0 ? 0 : v * x; });
    const clock = more => () => { let now = 1000; return {now: () => now += step, ...more}; };
    for (const opts of [() => ({from: S}), () => ({upper}), () => ({upper, from: S, passes: 2}), () => ({skip}), () => ({maxRounds: 1}), () => ({maxRounds: 2, passes: 3}), () => ({passes: 0}), clock({maxMs: 20}), clock({maxMs: 1, grace: 0.3}), clock({maxMs: 3, grace: 0.1, more: 500})]) { const got = both(G, opts); assert.equal(got.why, null, `${what} ${JSON.stringify(Object.keys(opts()))}`); tally.runs++; }
    G.C.p = t => bent[t]; assert.equal(both(G, () => ({from: S})).why, null, `${what} at other prices`); G.C.p = other;
  }
  core.home = 200000; assert.equal(core.failed, 0, String(core.why)); assert.ok(tally.converged > 1000 && tally.uncertain > 10 && tally.homes > 200, JSON.stringify(tally));
});

test('large groups that lead back to each other, by elimination and by passes, and long lists of places', () => {
  // (byWay: how many groups the JavaScript solved in each way, so that this test does not come to pass over one of them.)
  const R = E.mulberry(SEED + 1), byWay = {elimination: 0, passes: 0, combined: 0}, X = E.context, own = {exact: X.solverExactValuesWork, passes: X.solverPassesWork}; let most = 0;
  X.solverExactValuesWork = function* (...a) { byWay.elimination++; return yield* own.exact(...a); }; X.solverPassesWork = function* (...a) { let looks = 0; for (const work = own.passes(...a); ;) { const s = work.next(); if (s.done) { byWay[looks ? 'combined' : 'passes'] += s.value ? 1 : 0; return s.value; } looks++; yield s.value; } };
  for (const [n, loops, count] of [[90, 1, 60], [150, 1, 60], [700, 0.5, 40], [3000, 0.2, 12], [30000, 0.05, 2], [70000, 0.02, 2]]) for (let k = 0; k < count; k++) {
    const G = madeUpGraph(E, R, {n, loops, hard: k % 4 === 3, leveled: k % 2 === 0, passes: 0.05}), {why, a} = both(G, () => ({})); assert.equal(why, null, `${n} places, ${k}`); most = Math.max(most, a.words.length);
  }
  for (let k = 0; k < 40; k++) { const G = madeUpGraph(E, R, {n: pick(R, [150, 400, 1200, 3000]), loops: 0.01, passes: 0, walk: pick(R, [0.97, 1]), leveled: k % 2 === 0}); assert.equal(both(G, () => ({})).why, null, `walk ${k}`); }
  Object.assign(X, {solverExactValuesWork: own.exact, solverPassesWork: own.passes}); assert.ok(byWay.elimination > 20 && byWay.passes > 20 && byWay.combined > 5, JSON.stringify(byWay)); assert.ok(most > 20, `${most} looks`); assert.equal(core.failed, 0, String(core.why));
});

test('stopped at any look: the same plan in hand, or none', () => {
  const R = E.mulberry(SEED + 2); let none = 0, some = 0;
  for (let k = 0; k < 60; k++) { const G = madeUpGraph(E, R, {n: pick(R, [60, 400, 1500]), loops: 0.4, leveled: k % 2 === 0}), all = run(JS.rounds(G, null, {}, () => {})).words.length; for (let at = 1; at <= all; at += Math.max(1, Math.floor(all / 8))) { const {why, a} = both(G, () => ({}), at); assert.equal(why, null, `graph ${k}, look ${at} of ${all}`); if (a.thrown) none++; else if (a.got.stopped) some++; } }
  assert.ok(none > 50 && some > 50, `${none} without a plan, ${some} with one`);
});

test('too little room: the same end at the same place', () => {
  const R = E.mulberry(SEED + 3); let none = 0, held = 0;
  for (let k = 0; k < 40; k++) { const G = madeUpGraph(E, R, {n: pick(R, [600, 3000]), loops: 0.1, passes: 0}), whole = solved(JS.rounds, G, () => ({})); for (const part of [0.3, 0.8, 0.95, 0.999, 1]) { const room = G.flat.room.most; G.flat.room.most = Math.floor(whole.peak * part); const {why, a} = both(G, () => ({})); G.flat.room.most = room; assert.equal(why, null, `graph ${k}, ${part}`); if (a.thrown) none++; else if (a.got.full) held++; } }
  assert.ok(none > 40, `${none} without a plan, ${held} with one`);
});

test('a budget of work: both end at the same place, in the middle of a round too, with the same plan in hand', () => {
  const R = E.mulberry(SEED + 8); let none = 0, held = 0, whole = 0;
  for (let k = 0; k < 120; k++) {
    const G = madeUpGraph(E, R, {n: pick(R, [60, 400, 1500]), loops: pick(R, [0.05, 1]), leveled: k % 2 === 0, walk: k % 4 === 0 ? 0.97 : 0}), {got} = solved(JS.rounds, G, () => ({})); if (!got.certain) continue;
    for (const part of [0, 0.1, 0.3, 0.5, 0.7, 0.9, 0.99, 1]) {
      const counts = [], {a, why} = both(G, () => { const work = {done: 7, most: 7 + (part === 1 ? got.work : Math.floor(got.work * part))}; counts.push(work); return {work}; }); assert.equal(why, null, `graph ${k}, ${part}`); assert.equal(counts[0].done, counts[1].done);
      if (part === 1){ assert.deepEqual([a.got.spent, a.got.work, counts[0].done], [undefined, got.work, 7 + got.work]); assert.ok(same(a.got.V, got.V)); whole++; } else if (a.thrown) none++; else if (a.got.spent) { held++; assert.ok(!a.got.converged && a.got.expected >= got.expected * (1 - 1e-9)); }
    }
  }
  assert.ok(none > 100 && held > 100 && whole > 60, `${none} without a plan, ${held} with one, ${whole} to the end`);
});

// A group of n places that the passes don't bring to rest: eight pairs that lead back to each other for long, each at a pace of its own, and thousands of places that lead to them. The passes ask for a small move of every
// place, but the rounds that combine them (GMRES) stop at a small move on average: with many places at rest the few that are not are too few to count, and round after round ends where it began. So it is in
// the search for a shield with Fluxes, in a group of 72,000 places. true: the values in whole numbers of 2^-300, for the pairs by elimination, for the others from those.
function restless(R, n, stays = true) {
  const ONE = 1n << 300n, big = x => { if (!x) return 0n; const b = new DataView(new ArrayBuffer(8)); b.setFloat64(0, x); const w = b.getBigUint64(0), e = Number(w >> 52n & 2047n); return (w & (1n << 52n) - 1n | 1n << 52n) << BigInt(300 - 1075 + e); }, mul = (x, y) => x * y / ONE, number = v => Number(v / (1n << 200n)) / 2 ** 100;
  const S = 16, slow = [], from = [0], to = [], p = [], price = [], over = []; for (let i = 0; i < n; i++) { const row = [], stay = i % 3 || !stays ? 0 : 0.25; if (i < S) { const e = slow[i >> 1] || (slow[i >> 1] = 10 ** (-2 - 2 * R())); row.push([i ^ 1, 1 - e], [(i + 2) % S, e * 0.5]); if (i === 0) for (let k = S; k < n; k++) row.push([k, e * 0.3 / (n - S)]); } else row.push([Math.floor(R() * S), R() * 1e-5]); for (const [j, q] of row) { to.push(j); p.push(q * (1 - stay)); } from.push(to.length); price.push(0.5 + R()); over.push(1 / (1 - stay)); }
  // v(i) = over(i) (price(i) + sum of p v): first the others by what they lead to, then the pairs.
  const f = over.map(big), P = p.map(big), solve = c => {
    const A = Array.from({length: S}, () => new Array(S + 1).fill(0n)); for (let i = 0; i < S; i++) { A[i][i] += ONE; A[i][S] += c[i]; for (let e = from[i]; e < from[i + 1]; e++) { const q = mul(P[e], f[i]), j = to[e]; if (j < S) A[i][j] -= q; else { const k = from[j]; A[i][S] += mul(q, c[j]); A[i][to[k]] -= mul(q, mul(P[k], f[j])); } } }
    for (let k = 0; k < S; k++) for (let i = 0; i < S; i++) if (i !== k) { const q = A[i][k] * ONE / A[k][k]; for (let j = k; j <= S; j++) A[i][j] -= mul(q, A[k][j]); } const V = []; for (let i = 0; i < n; i++) V.push(i < S ? A[i][S] * ONE / A[i][i] : c[i] + mul(mul(P[from[i]], f[i]), V[to[from[i]]])); return V; };
  // They begin where every place of a pair is still to move by about 10^-12 of its value, up or down, and all others by nothing: the values for prices that are changed by as much.
  const own = price.map((x, i) => mul(big(x), f[i])), V = solve(own), part = 1.5e-12, begin = Float64Array.from(solve(own.map((x, i) => i < S ? x + mul(V[i], big(part * (0.7 + 0.3 * R()))) * (R() < 0.5 ? 1n : -1n) : x)), number);
  return {n, begin, from: Uint32Array.from(from), to: Int32Array.from(to), p: Float64Array.from(p), price: Float64Array.from(price), over: Float64Array.from(over), far: W => { let far = 0; for (let i = 0; i < n; i++) { const d = big(W[i]) - V[i]; far = Math.max(far, number((d < 0n ? -d : d) * ONE / V[i])); } return far; }};
}
test('a group that the passes do not bring to rest: its values are put right and proven, not left to the elimination, and the proof holds against the true values', () => {
  const R = E.mulberry(SEED + 9), X = E.context, own = X.solverRefineWork; let refined = 0;
  try { for (let k = 0; k < 4; k++) {
    const g = restless(R, 30000), at = {from: g.from.subarray(0, g.n), end: g.from.subarray(1)}, ids = Int32Array.from({length: g.n}, (_, i) => i), V = g.begin.slice(); let took = false; X.solverRefineWork = function* (...a) { took = true; return yield* own(...a); };
    assert.equal(X.solverPasses(V, ids, at, g.to, g.p, g.price, g.over), true); const far = g.far(V); if (!took) continue; refined++; assert.ok(far <= 1e-12 && g.far(g.begin) > 1e-11, `off by ${far}, before ${g.far(g.begin)}`);
    // Without it: not at rest, and by how much. And a value that is off beyond what is allowed is never taken for proven: what the proof lets pass is within it.
    X.solverRefineWork = function* () { return false; }; const W = g.begin.slice(); assert.equal(X.solverPasses(W, ids, at, g.to, g.p, g.price, g.over), false);
  } } finally { X.solverRefineWork = own; }
  assert.ok(refined > 0, 'none was restless');
});
test('such a group in a graph: the same in the core', () => {
  const R = E.mulberry(SEED + 10), X = E.context, own = X.solverRefineWork, Flat = inside('SolverFlat'), Graph = inside('SolverGraph'), Room = inside('SolverRoom'); let refined = 0; X.solverRefineWork = function* (...a) { refined++; return yield* own(...a); };
  try { for (let k = 0; k < 6; k++) {
    const g = restless(R, 30000, false), {n} = g, flat = new Flat(new Room(Infinity)), menu = Array.from(g.price, (x, i) => ({kind: 'currency', ledger: {['t' + i]: 1}})), done = new Uint8Array(n + 1); done[n] = 1;
    for (let i = 0; i < n; i++) { const to = Array.from(g.to.subarray(g.from[i], g.from[i + 1])), p = Array.from(g.p.subarray(g.from[i], g.from[i + 1])), out = 1 - p.reduce((a, b) => a + b, 0); if (out > 1e-15) { to.push(n); p.push(out); } flat.open(i, 1); flat.add(i, to, p, 0, to.length, 1); } flat.open(n, 0); flat.place(n + 1); flat.close();
    const G = new Graph({C: {p: t => g.price[t.slice(1)]}, M: {}, menu, keys: [], flat, done, through: new Uint8Array(n + 1), gone: null, room: flat.room, made: {read: new Map()}, start: 0}); Object.assign(G, run(JS.safe(flat, done)).got); const upper = new Float64Array(n + 1); upper.set(g.begin);
    const {why, a} = both(G, () => ({upper, passes: 0, maxRounds: 1})); assert.equal(why, null, `group ${k}`); assert.ok(a.got.certain);
  } } finally { X.solverRefineWork = own; }
  assert.ok(refined > 0, 'none was restless');
});

test('which items can be finished for certain: the same ones by the same steps', () => {
  const R = E.mulberry(SEED + 4);
  for (let k = 0; k < 400; k++) { const G = madeUpGraph(E, R, {n: pick(R, [10, 100, 1000]), loops: pick(R, [0.05, 1])}), given = k % 3 ? null : Uint8Array.from(G.done, () => R() < 0.9 ? 1 : 0); for (const down of [false, true]) { const args = () => [G.flat, G.done, given && given.slice(), G.gone, down, G.more], a = run(JS.safe(...args())), b = run(core.safe(...args())); assert.ok(same(Uint8Array.from(a.got.safe), Uint8Array.from(b.got.safe)) && same(a.got.first, b.got.first) && a.words.length === b.words.length, `graph ${k}`); } }
});

test('a graph that has its home in the module is the same graph afterwards, and can get more steps', () => {
  const R = E.mulberry(SEED + 5), read = f => JSON.stringify(Array.from({length: f.places}, (_, i) => Array.from({length: f.count[i]}, (_, k) => { const u = f.from[i] + k, out = [f.entry(u), f.again(u)]; f.each(u, (j, p) => out.push(j, p)); return out; })));
  shape(() => { core.home = 0; const moved = core.moved; for (let k = 0; k < 40; k++) {
    const G = madeUpGraph(E, R, {n: 300}), {flat} = G, before = read(flat); assert.equal(both(G, () => ({})).why, null); assert.equal(read(flat), before); assert.notEqual(flat.blocks[0].at.buffer.byteLength, flat.blocks[0].at.byteLength);
    // More steps behind the others, taken away again, and others in their place (as solverBoundWork does it).
    const {steps, results, held} = flat, blocks = flat.blocks.length, lists = flat.to.length; for (const count of [3, 20000]) { const i = Array.from(G.done).findIndex((d, j) => !d && !G.through[j] && flat.count[j]), was = [flat.from[i], flat.count[i]], more = {from: new Uint32Array(300), count: new Uint16Array(300)}; for (let left = count; left > 0; left -= 16000) { flat.open(i, Math.min(left, 16000)); more.from[i] = flat.from[i]; more.count[i] = Math.min(left, 16000); for (let q = 0; q < more.count[i]; q++) flat.add(0, [0, (i + 1 + q % 7) % 300 || 5], [0.5, 0.5], 0, 2, 1); } [flat.from[i], flat.count[i]] = was;
      const wide = Object.assign(Object.create(Object.getPrototypeOf(G)), G, {more}); assert.equal(both(wide, () => ({})).why, null, `graph ${k} with ${count} more`); Object.assign(flat, {steps, results, held}); flat.blocks.length = blocks; flat.to.length = lists; flat.close(); assert.equal(read(flat), before); }
  } assert.ok(core.moved >= moved + 40); assert.equal(core.failed, 0, String(core.why)); });
});

test('where the module has no room or fails, the JavaScript does the work, with the same answer and all arrays whole', () => {
  const R = E.mulberry(SEED + 6); let failed = 0;
  shape(() => { for (let k = 0; k < 60; k++) {
    const G = madeUpGraph(E, R, {n: pick(R, [2000, 20000]), loops: 0.05}), had = core.failed, want = solved(JS.rounds, G, () => ({})); core.home = 0; core.most = pick(R, [33, 40, 60, 90, 120]); const got = solved(core.rounds, G, () => ({})); assert.ok(same(want.got.V, got.got.V) && same(want.got.taken, got.got.taken) && want.used === got.used, `graph ${k}`); if (core.failed > had) failed++;
    core.most = 65536; const again = solved(core.rounds, G, () => ({})); assert.ok(same(want.got.V, again.got.V)); } });
  assert.ok(failed > 10, `${failed} times`);
});

test('whole searches: every graph of them, that of the omen and that of the limit too, comes out the same', () => {
  let limits = 0, solvings = 0; for (const [name, make] of Object.entries(CRAFTS)) { const own = process.env.POE2_SOLVER_CORE; process.env.POE2_SOLVER_CORE = '1'; let x; try { x = make(); } finally { if (own == null) delete process.env.POE2_SOLVER_CORE; else process.env.POE2_SOLVER_CORE = own; }
    const T = twin(x.E), {plan} = x.E.context.V.planForPage(x.C, {trials: 0}); assert.deepEqual(T.wrong, [], name); assert.ok(plan.ok, name); solvings += T.tally.solved; if (plan.least != null) limits++; }
  const R = E.mulberry(SEED + 7); let rings = 0; for (let k = 0; rings < 40; k++) { const x = exactRing(R, [{}, {tiers: 1}, {marks: 1, tiny: 1}, {fracture: 1}, {desecrate: 1}, {start: 1}][k % 6]); if (!x) continue; rings++; const e = createEngine({core: true}); Object.assign(e.PRICES, x.E.PRICES); const T = twin(e), S = e.solvePlan(x.C); assert.deepEqual(T.wrong, [], x.what); solvings += T.tally.solved;
    if (S.ok && S.solution.G !== undefined) limits++; }
  assert.ok(solvings > 60, `${solvings} solvings, ${limits} limits`);
});

test('the comparison is sharp: a price that is off by a millionth is seen, and so is a last bit', () => {
  const wrong = change => { const e = createEngine({core: true}), R = e.mulberry(SEED), own = {rounds: inside('solverRoundsWork', e)}, c = inside('solverCore', e); let found = 0; for (let k = 0; k < 40; k++) { const G = madeUpGraph(e, R, {n: 60}), a = run(own.rounds(G, null, {}, () => {})), b = run(c.rounds(change(G), null, {}, () => {})); if (apart(a, b)) found++; } return found; };
  assert.equal(same(Float64Array.of(1), Float64Array.of(1 + 2 ** -52)), false); assert.equal(wrong(G => G), 0); assert.ok(wrong(G => { const H = Object.assign(Object.create(Object.getPrototypeOf(G)), G, {C: {p: k => G.table[k] * (k === 't1' ? 1 + 1e-6 : 1)}}); return H; }) > 10);
});

// Rings for the list with levels: with all that the notes tell apart. each(E, G, twin's list) for so many of them.
const LEVELED = [{tiers: 1}, {start: 1, tiers: 1}, {essences: 1, tiers: 1}, {fracture: 1, start: 1, small: 1}, {block: 1, tiers: 1}, {desecrate: 1, small: 1}, {bone: 1, tiny: 1, omens: 1, start: 1}, {marks: 1, tiny: 1}, {marks: 1, tiny: 1, tiers: 1, start: 1}, {unwanted: 1, desecrate: 1, tiers: 1}, {flux: 1, tiny: 1, whittle: 1}, {flux: 1, tiny: 1, whittle: 1, start: 1}, {marks: 1, small: 1}, {marks: 1, small: 1, start: 1}, {flux: 1, whittle: 1, start: 1, crafted: 1}, {flux: 1, whittle: 1}];
const leveled = (seed, n, each) => { const all = {}; for (let k = 0; k < n; k++) { const {flux, ...has} = LEVELED[k % LEVELED.length], R = prng(seed + k), x = flux ? fluxRing(R, has) : exactRing(R, has); if (!x) continue; const {E, C} = x, X = E.context, G = E.solverGraph(X.solverContext(C, {}), {maxStates: 4000}); if (G.limited || !G.parts) continue; const T = twin(E); if (k % 2) T.core.home = 1;      // (every second graph lives in the module that has listed it)
    each(X, G, k); assert.deepEqual(T.wrong, [], `ring ${seed + k}: ${x.what}`); for (const key in T.tally) all[key] = (all[key] || 0) + T.tally[key]; } return all; };

test('the list with levels is the same to the last bit: places, steps, chances, notes, words, room; with fewer lines, with too many items, with shares of what the plan draws', t => {
  const all = leveled(SEED, 96, (X, G, k) => { const go = opts => X.solverRun(X.solverLevelWork(G, opts)); const H = go({maxStates: 40000}); if (!H.limited) X.solverSolve(H, null, {}); go({lines: 1 + k % 3, maxStates: 40000}); go({maxStates: 50 + 40 * (k % 9)}); go({maxStates: 40000, rolls: G.M.levels.map((l, i) => i === k % G.M.levels.length ? 0.7 : 0.3 / Math.max(1, G.M.levels.length - 1))}); });
  t.diagnostic(JSON.stringify({graphs: all.levels, places: all.listed, cut: all.cut, js: Math.round(all.levelsJs), core: Math.round(all.levelsCore)})); assert.ok(all.levels > 200 && all.listed > 300000 && all.cut > 15, JSON.stringify(all));
});

test('the list with levels ends at the same item, with the same count of the room, where the room or the time runs out', t => {
  const ends = {}, Room = E => vm.runInContext('SolverRoom', E); const all = leveled(SEED + 500, 36, (X, G, k) => {
    const full = X.solverRun(X.solverLevelWork(G, {maxStates: 20000, room: new (Room(X))()})); if (full.limited) return; const need = full.room.peak, note = H => { ends[H.limited || 'whole'] = (ends[H.limited || 'whole'] || 0) + 1; };
    for (const part of [0.3, 0.55, 0.75, 0.9, 0.99, 1]) note(X.solverRun(X.solverLevelWork(G, {room: new (Room(X))(Math.max(300000, Math.floor(part * need)))})));
    // (A clock that goes on by one at each look: each of the two lists gets one of its own.)
    for (const most of [2, 5, 11, 40]) { let n = 0; const G2 = Object.create(G), now = () => { const s = n++; return s; }, real = X.solverLevelWork; const fresh = {maxMs: most, get now() { n = 0; return now; }}; note(X.solverRun(real(G2, fresh))); }
  });
  t.diagnostic(JSON.stringify(ends)); assert.ok(ends.memory > 20 && (ends.time || 0) + (ends.size || 0) > 10 && ends.whole > 20, JSON.stringify(ends));
});

test('the list with levels: stopped at any look, and by the JavaScript where the module has no room', () => {
  let stops = 0, back = 0; for (let k = 0; k < 24; k++) {
    const x = exactRing(prng(SEED + 900 + k), LEVELED[k % 9]); if (!x) continue; const X = x.E.context, set = vm.runInContext('(x=>{ const had=solverCore; solverCore=x; return had; })', X), put = vm.runInContext('(m=>{ const had=solverCore.most; solverCore.most=m; return had; })', X), own = vm.runInContext('solverCore', X), halt = vm.runInContext('SOLVER_STOP', X);
    const G = x.E.solverGraph(X.solverContext(x.C, {}), {maxStates: 4000}); if (G.limited || !G.parts || !G.whittles.length) continue; const list = () => X.solverRun(X.solverLevelWork(G, {maxStates: 20000})); set(null); const want = list(); set(own); if (want.limited) continue;
    for (const at of [1, 2, 5]) { const work = X.solverLevelWork(G, {maxStates: 20000}); let s = work.next(), n = 1; while (!s.done && n < at) { s = work.next(); n++; } if (s.done) break; assert.throws(() => work.throw(halt), e => e === halt); stops++; assert.equal(graphsApart(want, list()), null); }
    // (A memory of 64 KB pages that the lists don't fit into. The module that was at hand is used up first.)
    const failed = own.failed, had = put(34); list(); own.levels.forget(); const got = list(); put(had); assert.equal(graphsApart(want, got), null); if (own.failed > failed) back++;
  }
  assert.ok(stops > 20 && back > 5, `${stops} ${back}`);
});

test('the omen where nothing can come after the lowest one has gone: no step, in both', () => {
  // (A starting ring with three prefixes and the lowest one a suffix that no orb gives any more, on a base without any other suffix: once it has gone only a suffix has room, and none can come.)
  const E = createEngine({core: true}), X = E.context; setPrices(E, {'Exalted Orb': 1, 'Orb of Annulment': 4, 'Chaos Orb': 1, 'Greater Chaos Orb': 1, 'Perfect Chaos Orb': 1, 'Omen of Whittling': 1, 'Orb of Transmutation': 0.1, 'Orb of Augmentation': 0.1, 'Regal Orb': 0.4, 'Orb of Alchemy': 0.6}, {});
  const base = madeUpBase('Ring', [['p0', 'prefix', [[75, 100], [20, 100]]], ['p1', 'prefix', [[75, 100], [20, 100]]], ['p2', 'prefix', [[75, 100], [20, 100]]], ['s0', 'suffix', [[10, 0]]], ['W', 'prefix', [[70, 100]]]]), flat = id => E.flatten(base.mods.find(m => m.id === id), 0), C = Object.assign(E.planContext(base, [flat('W')], ['p1', 'p2', 's0'].map(flat), [flat('p0')], 82, 'rare', 'finish', {leftovers: true, startPrice: 5, basePrice: 1}), {league: 'challenge'});
  const G = E.solverGraph(X.solverContext(C, {}), {}); assert.ok(G.parts && G.whittles.length === 3); let none = 0; const T = twin(E), H = X.solverRun(X.solverLevelWork(G, {})), L = X.solverRun(X.solverLimitGraphWork(G, {})); assert.deepEqual(T.wrong, []); assert.ok(!H.limited && !L.limited);
  // The case is there: the start is an item whose lowest one goes for certain, and what is left takes nothing.
  const s = H.stateAt(H.start), [out] = [H.M.notes.lowest(H.M.notes.listOf(X.solverKinds(H.M, s)), s.note || 0, X.solverCut(H.M, s))], kind = out[0][1], w = G.parts.spots.of(X.solverRemove(G.M, G.stateAt(G.start), G.M.sides).find(r => r[3] && r[3].o === kind)[1]); assert.equal(out.length, 1); assert.equal(kind < 2 ? G.M.sides[kind] : G.M.btypes[kind - 2].side, 'suffix'); assert.ok(w == null || G.parts.spotDraw[w * G.parts.per] < 0, 'nothing can come'); let own = 0; for (let u = H.flat.from[H.start], end = u + H.flat.count[H.start]; u < end; u++) if (H.flat.entry(u) >= G.menu.length) own++; assert.equal(own, 0);
});

test('the omen where one of four that are the lowest leaves an item that takes nothing: the limit lets the player choose between the others', () => {
  // (As before, but all three prefixes have the level of the suffix, for certain: every level of this base is a line. Without the suffix's way three are left, and they are a choice and no draw.)
  const E = createEngine({core: true}), X = E.context; setPrices(E, {'Exalted Orb': 1, 'Orb of Annulment': 4, 'Chaos Orb': 1, 'Greater Chaos Orb': 1, 'Perfect Chaos Orb': 1, 'Omen of Whittling': 1, 'Orb of Transmutation': 0.1, 'Orb of Augmentation': 0.1, 'Regal Orb': 0.4, 'Orb of Alchemy': 0.6}, {});
  const base = madeUpBase('Ring', [['p0', 'prefix', [[75, 100], [11, 100], [10, 100]]], ['p1', 'prefix', [[75, 100], [11, 100], [10, 100]]], ['p2', 'prefix', [[75, 100], [11, 100], [10, 100]]], ['s0', 'suffix', [[10, 0]]], ['W', 'prefix', [[10, 100]]]]), flat = (id, t = 0) => E.flatten(base.mods.find(m => m.id === id), t), C = Object.assign(E.planContext(base, [flat('W')], [flat('p1', 2), flat('p2', 2), flat('s0')], [flat('p0')], 82, 'rare', 'finish', {leftovers: true, startPrice: 5, basePrice: 1}), {league: 'challenge'});
  const G = E.solverGraph(X.solverContext(C, {}), {}); assert.ok(G.parts && G.whittles.length === 3); let none = 0; const T = twin(E), H = X.solverRun(X.solverLevelWork(G, {})), L = X.solverRun(X.solverLimitGraphWork(G, {})); assert.deepEqual(T.wrong, []); assert.ok(!H.limited && !L.limited);
  let ways = 0; for (let u = L.flat.from[L.start], end = u + L.flat.count[L.start]; u < end; u++) if (L.flat.entry(u) === G.menu.length) L.flat.each(u, j => { assert.equal(L.base[j], -1 - G.parts.drawSpot.length, 'a choice'); ways = L.flat.count[j]; }); assert.equal(ways, 3);
});

test('the graph of the lower limit is the same to the last bit, with marks, Fluxes and bones, with fewer lines, and where the room, the places or the lists end', t => {
  const ends = {}, note = H => { ends[H.limited || 'whole'] = (ends[H.limited || 'whole'] || 0) + 1; }, all = leveled(SEED + 1500, 96, (X, G, k) => {
    const go = opts => { const H = X.solverRun(X.solverLimitGraphWork(G, opts)); note(H); return H; }, Room = vm.runInContext('SolverRoom', X), room = new Room(), most = 40000, H = go({marks: true, flux: true, maxStates: most, room}); go({maxStates: most, lines: 1 + k % 3, bone: k % 2 === 0}); if (H.limited) return; go({marks: true, flux: true, maxStates: H.flat.places >> 1});
    if (k % 3 === 0) for (const part of [0.4, 0.7, 0.93, 1]) go({marks: true, flux: true, room: new Room(Math.max(300000, Math.floor(part * room.peak)))});
    const R = X.solverSolve(G, null, {}), L = X.solverLimit(G, R, {marks: true, flux: true, maxStates: most}); if (R.certain) note({limited: L.least > 0 ? 'proven' : L.why}); });
  t.diagnostic(JSON.stringify({graphs: all.limit, places: all.bounded, js: Math.round(all.limitJs), core: Math.round(all.limitCore), ...ends})); assert.ok(all.limit > 250 && all.bounded > 500000 && ends.memory > 20 && ends.step > 3 && ends.positions > 40 && ends.proven > 40, JSON.stringify([all, ends]));
});

test('numbers as JavaScript writes them', () => {
  const R = prng(SEED), {x, memory} = (() => { const bytes = Buffer.from(inside('SOLVER_CORE_WASM'), 'base64'), memory = new WebAssembly.Memory({initial: 40}); return {memory, x: new WebAssembly.Instance(new WebAssembly.Module(bytes), {env: {memory}, page: {now: () => 0, take: () => 1, ask: () => 0, pow: (a, b) => a ** b}}).exports}; })();
  const some = [0, 1, 0.1, 0.5, 1 / 3, 2 / 3, 1e-6, 1e-7, 1.5e-7, 123456789, 1e21, 1.7976931348623157e308, 5e-324, 0.000001234, 1 - 2 ** -53, 2 ** 53, 1e20, 123456789012345680000]; for (let k = 0; k < 40000; k++) some.push(R() * 10 ** Math.floor(R() * 30 - 20), R() * R(), Math.floor(R() * 1e6) / 1000);
  for (const v of some) { const n = x.number_text(v), text = Buffer.from(memory.buffer, x.number_at() >>> 0, n).toString(); assert.equal(text, String(v)); }
});

test('a start that nothing can be done with: a list of one item, in both', () => {
  const E = createEngine({core: true}), X = E.context; setPrices(E, {'Exalted Orb': 1, 'Orb of Annulment': 4, 'Chaos Orb': 1, 'Omen of Whittling': 1}, {});
  const base = madeUpBase('Ring', [['p0', 'prefix', [[20, 100]]], ['p1', 'prefix', [[20, 100]]], ['s0', 'suffix', [[10, 100]]], ['W', 'prefix', [[70, 100]]]]), flat = (id, more) => Object.assign(E.flatten(base.mods.find(m => m.id === id), 0), more), C = Object.assign(E.planContext(base, [], [flat('s0', {fractured: true}), flat('p1')], [flat('W')], 82, 'rare', 'finish', {leftovers: false}), {league: 'challenge'});
  const G = E.solverGraph(X.solverContext(C, {}), {}); assert.equal(G.stateAt(G.start), 'dead'); assert.equal(G.keys.length, 1); const T = twin(E), H = X.solverRun(X.solverLevelWork(G, {})), L = X.solverRun(X.solverLimitGraphWork(G, {})); assert.deepEqual(T.wrong, []); assert.equal(H.flat.places, 1); assert.equal(H.flat.steps, 0); assert.equal(L.flat.places, 1);
});
