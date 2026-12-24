#!/usr/bin/env node
'use strict';
// Record what the simulator does on a fixed set of crafts, as one hash per craft.
// tests/golden-traces.test.cjs recomputes the hashes and fails if a trace changed.
//
//   node tests/tools/record-golden-traces.cjs            # choose the crafts and write tests/golden/traces.json
//   node tests/tools/record-golden-traces.cjs --keep     # keep the crafts already in the file, re-record their hashes
//   node tests/tools/record-golden-traces.cjs --keep --replace 424   # the same, but drop craft 424 and put in its place
//                                                         # the first craft that shows an action kind the others lack
//
// Re-record only when a change is meant to alter what the simulator does, and say so in the commit message.
const fs = require('node:fs'), path = require('node:path');
const {goldenRun, TRIALS, MAX_ACTIONS} = require('../support/golden.cjs');
const {createEngine} = require('../../engine.cjs');
const {randomCraft} = require('../support/random-crafts.cjs');

const FILE = path.join(__dirname, '../golden/traces.json'), CRAFTS = 20, POOL = 600;
const keep = process.argv.includes('--keep');

const KINDS = ['transmute', 'regal', 'exalt', 'annul', 'essence_upgrade', 'essence_replace', 'fracture'];
let seeds;
if (keep) {
  seeds = JSON.parse(fs.readFileSync(FILE, 'utf8')).crafts.map(c => c.seed);
  const i = process.argv.indexOf('--replace');
  if (i > 0) {
    const drop = Number(process.argv[i + 1]);
    seeds = seeds.filter(s => s !== drop);
    const have = new Set(seeds.flatMap(s => Object.keys(goldenRun(s, {trials: 12}).kinds))), missing = KINDS.filter(k => !have.has(k));
    let found = null;
    for (let seed = 1; seed <= 6000 && found == null; seed++) {
      if (seeds.includes(seed) || seed === drop) continue;
      const kinds = goldenRun(seed, {trials: 12}).kinds;
      if (missing.length ? missing.every(k => kinds[k] > 0) : Object.keys(kinds).length > 3) found = seed;
    }
    if (found == null) throw new Error('no craft found that shows: ' + missing.join(', '));
    console.log(`craft ${drop} replaced by craft ${found}` + (missing.length ? ` (it shows: ${missing.join(', ')})` : ''));
    seeds.push(found); seeds.sort((a, b) => a - b);
  }
}
else {
  // Greedy cover: take the craft that adds the most features nobody has shown yet (action kinds, how trials end,
  // league, starting rarity, jewels, Serle's Triumph), until 20 are chosen.
  const E = createEngine(), pool = [];
  for (let seed = 1; seed <= POOL; seed++) {
    const r = goldenRun(seed, {trials: 12});
    const craft = randomCraft(E, seed);
    const feats = new Set([...Object.keys(r.kinds).map(k => 'kind:' + k), ...Object.keys(r.ends).map(k => 'end:' + k),
      'league:' + craft.league, 'rarity:' + craft.rarity, 'jewel:' + !!E.BASES[craft.baseId].jewel, 'serles:' + craft.extraSuffix,
      ...craft.keepers.concat(craft.junk, craft.targets).flatMap(m => [m.crafted && 'flag:crafted', m.fractured && 'flag:fractured', m.des && 'flag:des'].filter(Boolean))]);
    pool.push({seed, feats, steps: r.steps});
  }
  const seen = new Set(); seeds = [];
  while (seeds.length < CRAFTS) {
    const left = pool.filter(p => !seeds.includes(p.seed));
    left.sort((a, b) => [...b.feats].filter(f => !seen.has(f)).length - [...a.feats].filter(f => !seen.has(f)).length || b.steps - a.steps || a.seed - b.seed);
    const best = left[0]; seeds.push(best.seed); best.feats.forEach(f => seen.add(f));
  }
  seeds.sort((a, b) => a - b);
}
const crafts = seeds.map(seed => { const r = goldenRun(seed); return {seed, craft: r.label, steps: r.steps, kinds: r.kinds, ends: r.ends, sha256: r.sha256}; });
const kinds = {}, ends = {};
for (const c of crafts) { for (const k in c.kinds) kinds[k] = (kinds[k] || 0) + c.kinds[k]; for (const k in c.ends) ends[k] = (ends[k] || 0) + c.ends[k]; }
fs.mkdirSync(path.dirname(FILE), {recursive: true});
fs.writeFileSync(FILE, JSON.stringify({note: 'Recorded by tests/tools/record-golden-traces.cjs. One hash per craft over every trial: status, reason, cost, counts, each step and the item after it.',
  trialsPerCraft: TRIALS, maxActions: MAX_ACTIONS, prices: 'tests/support/fixed-prices.cjs (builtin-like)', totals: {kinds, ends}, crafts}, null, 1) + '\n');
console.log(`wrote ${path.relative(process.cwd(), FILE)}: ${crafts.length} crafts, ${TRIALS} trials each`);
console.log('steps by kind:', JSON.stringify(kinds)); console.log('trial endings:', JSON.stringify(ends));
