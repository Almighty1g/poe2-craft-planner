'use strict';
// The simulator's behaviour, pinned: 20 crafts, 200 traced trials each, one hash per craft.
// A change that is not meant to alter any trial must leave every hash as it is. A change that is meant to
// must re-record the file (tests/tools/record-golden-traces.cjs) and say why in its commit message.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const {goldenRun, TRIALS, MAX_ACTIONS} = require('./support/golden.cjs');
const golden = JSON.parse(fs.readFileSync(path.join(__dirname, 'golden/traces.json'), 'utf8'));

test('the golden file covers every action kind the simulator has and every way a trial can end', () => {
  assert.equal(golden.crafts.length, 20);
  assert.equal(golden.trialsPerCraft, TRIALS);
  assert.equal(golden.maxActions, MAX_ACTIONS);
  for (const kind of ['transmute', 'regal', 'exalt', 'annul', 'essence_upgrade', 'essence_replace', 'fracture'])
    assert.ok(golden.totals.kinds[kind] > 0, kind);
  const statuses = new Set(Object.keys(golden.totals.ends).map(k => k.split(':')[0]));
  for (const status of ['completed', 'conditional', 'failed', 'censored', 'unresolved']) assert.ok(statuses.has(status), status);
});

for (const want of golden.crafts) {
  test(`golden trace, seed ${want.seed}: ${want.craft}`, () => {
    const got = goldenRun(want.seed);
    assert.equal(got.steps, want.steps, 'number of steps over all trials');
    assert.deepEqual(got.kinds, want.kinds, 'steps by kind');
    assert.deepEqual(got.ends, want.ends, 'how the trials ended');
    assert.equal(got.sha256, want.sha256, 'every trial, step by step');
  });
}
