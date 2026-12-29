'use strict';
// How the items and steps of a search are listed: the same lists as ever, whatever is done to make them quicker.
const test = require('node:test'), assert = require('node:assert/strict'), vm = require('node:vm');
const {createEngine} = require('../engine.cjs'), {prng} = require('./support/random-crafts.cjs'), {listed} = require('./support/listed-rings.cjs');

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
