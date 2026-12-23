'use strict';
// One golden run: a seeded craft, a seeded strategy, 200 traced trials at fixed prices, reduced to a hash.
const crypto = require('node:crypto');
const {createEngine} = require('../../engine.cjs');
const {randomCraft, contextOf, strategyOf} = require('./random-crafts.cjs');
const {setPrices} = require('./fixed-prices.cjs');

const TRIALS = 200, MAX_ACTIONS = 400;

function goldenRun(seed, {trials = TRIALS, engine} = {}) {
  const E = engine || createEngine();
  setPrices(E);
  const craft = randomCraft(E, seed), C = contextOf(E, craft), S = strategyOf(E, C, craft);
  const r = E.runStrategy(C, S, trials, craft.trialSeed, 0, 1, {trace: true, maxActions: MAX_ACTIONS});
  const kinds = {}, ends = {}; let steps = 0;
  const rows = r.trials.map(t => {
    ends[t.status + ':' + t.reason] = (ends[t.status + ':' + t.reason] || 0) + 1;
    for (const a of t.trace) { kinds[a.kind] = (kinds[a.kind] || 0) + 1; steps++; }
    return {status: t.status, reason: t.reason, cost: t.cost, counts: t.counts, actions: t.actions, operations: t.operations, end: t.terminalState, trace: t.trace};
  });
  const text = JSON.stringify({strategy: S, rows});
  return {seed, label: `${craft.base}, item level ${craft.itemLvl}, ${craft.rarity}, ${craft.league}${craft.extraSuffix ? ", Serle's Triumph" : ''}; ${craft.keepers.length} kept, ${craft.junk.length} junk, ${craft.targets.length} wanted`,
    steps, kinds, ends, sha256: crypto.createHash('sha256').update(text).digest('hex'), rows};
}

module.exports = {goldenRun, TRIALS, MAX_ACTIONS};
