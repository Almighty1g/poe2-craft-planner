'use strict';
// Does every modifier of the planner's list say what the game says? check_meaning.py holds each text against the client's modifier behind it and Path of Building's words for that; it needs
// both, and they are not in this repository. What it has seen is in meanings.json: a fingerprint of the client's stats for every modifier by its source, side, families and words. So a
// modifier that is new, or has other words or families than the ones that were checked, fails here until the check has been run again.
const test = require('node:test');
const assert = require('node:assert/strict');
const {spawnSync} = require('node:child_process'), path = require('node:path');
const {createEngine} = require('../engine.cjs');
const {plain} = require('./support/page-kit.cjs');
const {mods: MEANINGS} = require('./meanings.json');

const keyOf = m => [m.des ? 'desecrated' : m.blood ? 'vial' : m.tree ? 'tree' : m.essOnly ? 'essence' : 'rolls', m.type, [...m.groups].sort().join('+'), m.name].join('|');
const allOf = E => Object.values(E.BASES).flatMap(b => Array.from(b.mods, m => [b, m]));

test('every modifier has been held against the client by its words, and nothing else is on the list', () => {
  const E = createEngine(), keys = new Set(allOf(E).map(([, m]) => keyOf(m))); assert.ok(keys.size > 700, `${keys.size}`);
  assert.deepEqual([...keys].filter(k => !(k in MEANINGS)), [], 'run check_meaning.py'); assert.deepEqual(Object.keys(MEANINGS).filter(k => !keys.has(k)), []);
  for (const [k, v] of Object.entries(MEANINGS)) assert.match(v, /^[0-9a-f]{8}$/, k);
  // Every tier has the words of its modifier, with numbers in place of the marks.
  const bare = t => t.replace(/[-+]?\d+(\.\d+)?([-–]\d+(\.\d+)?)?/g, '#').replace(/[-+()\s]/g, ''); for (const [b, m] of allOf(E)) for (const t of m.tiers) if (m.name.includes('#')) assert.equal(bare(t.val), bare(m.name), `${m.name} on ${b.name}`);
  // The old words of Celestial Alloy on a weapon would not pass.
  const alloy = allOf(E).find(([, m]) => m.id === 'essence_CelestialAlloy')[1]; assert.ok(!(keyOf({...alloy, name: '+# to Accuracy Rating, #% increased Attack Speed'}) in MEANINGS));
});

test('the check itself, with the client and the texts at hand', {skip: !(process.env.POE2_CLIENT_EXPORT && process.env.POE2_POB_TEXTS) && 'POE2_CLIENT_EXPORT or POE2_POB_TEXTS is not set'}, () => {
  const got = spawnSync('python3', ['check_meaning.py', '--check'], {cwd: path.join(__dirname, '..'), encoding: 'utf8', env: {...process.env, PYTHONDONTWRITEBYTECODE: '1'}}); assert.equal(got.status, 0, got.stdout + got.stderr);
});

test('Celestial Alloy gives a weapon accuracy and critical hit chance (patch 1.0.0), and Swift Alloy gives a belt nothing', () => {
  const E = createEngine(), weapons = allOf(E).filter(([, m]) => (m.ess || []).some(e => e.n === 'Celestial Alloy') && m.groups.includes('IncreasedAccuracy')); assert.equal(weapons.length, 13);
  for (const [b, m] of weapons) { assert.equal(m.id, 'essence_CelestialAlloy', b.name); assert.equal(m.tiers[0].val, '+327–427 to Accuracy Rating, 5–8% increased Critical Hit Chance'); assert.deepEqual(plain([m.type, m.groups, m.tags, m.tiers[0].ilvl]), ['prefix', ['IncreasedAccuracy'], [], 65]); }
  for (const [b, m] of allOf(E)) { assert.ok(!/Attack Speed/.test(m.name) || !/Accuracy/.test(m.name), `${m.name} on ${b.name}`); if (b.name === 'Belt') { assert.ok(!(m.ess || []).some(e => e.n === 'Swift Alloy'), m.name); assert.ok(!/Charges per Second/.test(m.name) || !/Flasks/.test(m.name), m.name); } }
  assert.ok(allOf(E).some(([, m]) => m.name === '#% reduced Movement Speed Penalty while Readied'), 'the client has a negative number');
});

test('a craft that names the old modifier says that it is another one now, and never takes the new one by itself', () => {
  const E = createEngine(), X = E.context, bowId = Object.keys(E.BASES).find(k => E.BASES[k].name === 'Bow'), bow = E.BASES[bowId], other = X.changedMod(bow, '7062');
  assert.equal(other.id, 'essence_CelestialAlloy'); assert.match(other.text, /5–8% increased Attack Speed.*Celestial Alloy now gives “\+327–427 to Accuracy Rating, 5–8% increased Critical Hit Chance”/); assert.equal(X.changedMod(bow, 'nonsense'), null); assert.equal(X.formerMod(bow, '7062', 0), null);
  const old = {version: 2, base: bowId, mode: 'custom', picks: [{id: '7062', ti: 0}]}; assert.equal(X.currentCraft(old, bow), old, 'the pick stays what it was; the page asks (applyCraft)');
  const {planItem} = require('../engine.cjs'); assert.throws(() => planItem(E, {baseId: bowId, targets: [{id: '7062', tier: 0}]}), /is another one now \(essence_CelestialAlloy\)/);
});
