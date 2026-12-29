'use strict';
// How the items and steps of a search are listed: the same lists as ever, whatever is done to make them quicker.
const test = require('node:test'), assert = require('node:assert/strict'), vm = require('node:vm');
const {createEngine} = require('../engine.cjs'), {prng} = require('./support/random-crafts.cjs'), {listed, RINGS} = require('./support/listed-rings.cjs'), {exactRing} = require('./support/exact-rings.cjs');

test('the three graphs of made-up rings have the items, the steps and the order that they have always had', t => {
  // (The hashes are those of version 1.8.0-beta.11. After a change of the rules that is meant to change them: put in what this says.)
  const {tally, ...hashes} = listed(2512, 7); t.diagnostic(JSON.stringify(tally)); assert.ok(tally.first >= 25 && tally.levels >= 20 && tally.limit >= 20, JSON.stringify(tally));
  assert.deepEqual(hashes, {first: '8c4cb8643e8f48ab', levels: '50e21a9058ba418b', limit: '68c6148c9541f73e'});
});

test('lists of numbers have the same number only where every number is the same', () => {
  const E = createEngine(), L = new (vm.runInContext('SolverLists', E.context))(), R = prng(99), by = new Map(), all = []; let again = 0;
  for (let k = 0; k < 60000; k++) {
    // (Many alike: short, of few values, some that differ in the last bit only, one the beginning of another.)
    const n = Math.floor(R() * 6), list = Array.from({length: n}, () => { const v = Math.floor(R() * 5); return R() < 0.3 ? v * 0.1 : R() < 0.2 ? v * 0.1 * (1 + 2 ** -52) : R() < 0.1 ? v * 2 ** 40 : v - 2; }).map(v => v || 0), key = list.join(), had = by.get(key), i = L.number(list.concat(7, 7), n);
    if (had === undefined) { assert.equal(i, all.length, key); by.set(key, i); all.push(list); } else { again++; assert.equal(i, had, key); }
  }
  assert.ok(all.length > 5000 && again > 5000, `${all.length}, ${again}`); all.forEach((list, i) => assert.equal(L.number(list, list.length), i));
});

test('items kept as numbers: the same number for the same key and no other, and the same item back', () => {
  const E = createEngine(), X = E.context, Items = vm.runInContext('SolverItems', X), R = prng(77), digit = () => R() < 0.6 ? 0 : Math.floor(R() * 10), low = n => R() < 0.7 ? 0 : Math.floor(R() * n), two = () => ({prefix: digit(), suffix: digit()});
  for (const [n, kinds] of [[1, 0], [3, 7], [10, 8], [11, 9], [6, 33]]) {
    const M = {n, T: new Array(n).fill(0), btypes: new Array(kinds).fill(0)}, items = new Items(M), by = new Map(), plain = s => { const {k, ...rest} = s; return JSON.stringify(rest, Object.keys(rest).sort().concat('prefix', 'suffix')); }; let again = 0, last = null; assert.equal(items.of('dead'), undefined);
    for (let x = 0; x < 9000; x++) {
      const s = X.solverFresh(M); s.r = ['normal', 'magic', 'rare'][Math.floor(R() * 3)]; if (R() < 0.3) { s.pend = 1 + Math.floor(R() * 4); s.os = ['any', 'prefix', 'suffix'][Math.floor(R() * 3)]; s.ol = Math.floor(R() * 101); }
      // (Mostly small items, so that many come again, and every now and then one with all there is; or the one before with one thing changed.)
      if (R() < 0.5) { for (let i = 0; i < n; i++) if (R() < 0.3) { s.t[i] = low(2); s.f[i] = low(2); s.c[i] = low(2); } } else {
        for (let i = 0; i < n; i++) { s.t[i] = low(2); s.f[i] = low(2); s.c[i] = low(2); } for (let k = 0; k < kinds; k++) s.b[k] = digit(); Object.assign(s, {j: two(), jc: two(), jd: two(), jf: two(), dz: low(n + 1), am: ['', 'prefix', 'suffix'][low(3)], rn: low(4), nq: low(2 ** n), w: low(2 ** 28), lk: low(256), q: low(2)}); if (R() < 0.5) s.u = low(1024); else s.hd = low(2); if (R() < 0.4) { s.mk = {prefix: [digit(), digit(), digit()], suffix: [digit(), digit(), digit()]}; s.up = low(2 ** n); s.bm = low(4); } }
      const v = last && R() < 0.3 ? (() => { const u = X.solverClone(last), k = ['b', 't', 'f', 'c'][Math.floor(R() * 4)]; if (u[k].length) { const i = Math.floor(R() * u[k].length); u[k][i] = u[k][i] ? 0 : 1; } return u; })() : s; last = v;
      const key = X.solverKey(v), had = by.get(key), i = items.add(v); if (had === undefined) { assert.equal(i, by.size, key); by.set(key, i); } else { again++; assert.equal(i, had, key); }
      assert.equal(items.of(v), i); assert.equal(items.get(key), i); const back = items.stateOf(i); assert.equal(X.solverKey(back), key); assert.equal(plain(items.stateOf(i)), plain(X.solverOfKey(M, key))); assert.equal(items.owes(i), v.pend); if (x === 4000) { assert.equal(items.add('dead'), by.size); by.set('dead', by.size); }
    }
    assert.ok(again > 50 || kinds > 8, `${again}`); assert.equal(items.size, by.size); assert.ok(by.size > 4096, `${by.size}: more than one block`); let i = 0; for (const [key, at] of by) { assert.equal(at, i); assert.equal(items.keys[i], key); assert.equal(items.get(key), i++); }
    assert.equal(items.keys.length, by.size); assert.equal(items.stateOf(by.get('dead')), 'dead'); assert.equal(items.owes(by.get('dead')), 0); assert.equal(items.get('no key'), undefined); assert.equal(items.get('r0||' + '0'.repeat(kinds) + '|00000000'), undefined);
    { const none = X.solverFresh(M); none.r = undefined; assert.throws(() => X.solverKey(none), /undefined/); assert.throws(() => items.of(none), /undefined/); assert.throws(() => items.add(none), /undefined/); assert.equal(items.size, by.size); }      // (what is no item is none, and not a Normal one)
    // An item in hand with something else owed is the item that is changed that way.
    for (let x = 0; x < 300; x++) { const at = Math.floor(R() * by.size); if (at === items.dead) continue; const s = items.stateOf(at), owes = Math.floor(R() * 3), from = ['any', 'prefix', 'suffix'][Math.floor(R() * 3)], level = Math.floor(R() * 90); items.load(at); items.owe(owes, from, level); const j = items.addHeld(), u = X.solverClone(s); u.pend = owes; u.os = owes ? from : 'any'; u.ol = owes ? level : 0; assert.equal(X.solverKey(items.stateOf(j)), X.solverKey(u)); assert.equal(items.of(u), j); if (owes) assert.deepEqual([items.owes(j), items.owesFrom(j), items.owesLevel(j)], [owes, from, level]); }
  }
});

test('every step of the first graph leads where the rule function for it says, with its chances', t => {
  const tally = {rings: 0, items: 0, steps: 0};
  for (let k = 0; k < 5 * RINGS.length; k++) {
    const x = exactRing(prng(2512 + k), RINGS[k % RINGS.length]); if (!x) continue; const {E, C} = x, X = E.context, G = E.solverGraph(X.solverContext(C, {}), {maxStates: 3000}); if (G.limited) continue; const f = G.flat; tally.rings++;
    for (let i = 0; i < f.places; i += 1 + (f.places >> 9)) {
      const s = G.stateAt(i), by = new Map(); tally.items++; for (let u = f.from[i], end = u + f.count[i]; u < end; u++) by.set(f.entry(u), u);
      if (G.done[i]) { assert.equal(by.size, 0); continue; }
      G.menu.forEach((a, m) => {
        const raw = X.solverOutcomes(G.M, s, a), u = by.get(m); if (!raw) { assert.equal(u, undefined, `${x.what}: ${G.keys[i]} ${a.kind}`); return; } assert.notEqual(u, undefined, `${x.what}: ${G.keys[i]} ${a.kind}`); tally.steps++;
        const want = new Map(X.solverMerge(raw).map(([p, v]) => [G.index.of(v), p])), got = new Map(), again = f.again(u); f.each(u, (j, p) => got.set(j, p / again)); if (again > 1) got.set(i, 1 - 1 / again);
        assert.deepEqual([...got.keys()].sort((a, b) => a - b), [...want.keys()].sort((a, b) => a - b), `${x.what}: ${G.keys[i]} ${a.kind}`); for (const [j, p] of want) assert.ok(Math.abs(got.get(j) - p) < 1e-12, `${x.what}: ${G.keys[i]} ${a.kind} to ${G.keys[j]}: ${got.get(j)}, by the rule ${p}`);
      });
    }
  }
  t.diagnostic(JSON.stringify(tally)); assert.ok(tally.rings > 20 && tally.steps > 10000, JSON.stringify(tally));
});

test('an item is found by itself as by its key, with and without a note', () => {
  let notes = 0, all = 0;
  for (let k = 0; k < 2 * RINGS.length; k++) {
    const x = exactRing(prng(2512 + k), RINGS[k % RINGS.length]); if (!x) continue; const {E, C} = x, X = E.context, G = E.solverGraph(X.solverContext(C, {}), {maxStates: 3000}); if (G.limited || !G.parts) continue; const H = X.solverLevelGraph(G, {maxStates: 20000}); if (H.limited) continue;
    for (let i = 0; i < G.keys.length; i++) { const s = G.stateAt(i); assert.equal(G.index.of(s), i); assert.equal(G.index.get(G.keys[i]), i); }
    for (let i = 0; i < H.base.length; i++) { if (H.base[i] < 0) continue; const s = H.stateAt(i); all++; if (s.note) notes++; assert.equal(H.index.of(s), i); assert.equal(H.index.get(X.solverKey(s)), i); if (s !== 'dead') { const other = Object.create(s); other.note = 987654; assert.equal(H.index.of(other), H.index.get(X.solverKey(G.stateAt(H.base[i])) + '~987654')); } }
  }
  assert.ok(notes > 5000 && all > 5000, `${notes} of ${all}`);
});
