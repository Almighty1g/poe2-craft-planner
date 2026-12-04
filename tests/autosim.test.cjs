'use strict';
// The auto-simulator: stateful Monte-Carlo of legal 0.5 currency actions + strategy search.
const test = require('node:test'), assert = require('node:assert/strict');
const P = require('./harness.cjs').load();
const A = P.BASES['2'], B = P.BASES['39'];
const m = (base, id, tier = 0, role) => Object.assign(P.mod(base, id, tier), role ? { role } : {});
const fresh = { rarity: 'normal', mods: [] };
const FIXED = { screenMs: 0, finalMs: 0, screenN: 60, finalN: 400, seed: 7 };

test('matches the analytic answer on a small case (one target, no keepers)', () => {
  const life = m('2', '5042', 2);
  const C = P.simCtx(A, 82, fresh, [life], [], 'custom');
  const r = P.runStrategy(C, { anchor: null, repl: null, orbFor: { 5042: 'gexalt' }, order: ['5042'], fracture: false }, 6000, 11);
  const o = P.methodOptions(A, life, [], 82).find(x => x.key === 'gexalt');
  // Transmute + Regal + ~2 starter Annuls (+omens) on top of the pure slam expectation
  const starters = 0.4 + 1.5 + 2 * (220 + 2);
  assert.equal(r.rate, 1);
  assert.ok(Math.abs(r.mean - (o.cost + starters)) / (o.cost + starters) < 0.08, `${r.mean} vs ${o.cost + starters}`);
});

test('keepers on the side make the same target cost more (keeper loss is played out)', () => {
  const t = m('2', '5724', 2), k1 = m('2', '5042', 3), k2 = m('2', '5725', 3);
  const S = { anchor: null, repl: null, orbFor: { 5724: 'gexalt' }, order: ['5724'], fracture: false };
  const keepers = [k1, k2].map(k => Object.assign({}, k, { isKeeper: true }));
  const startK = { rarity: 'rare', mods: [k1, k2].map(k => P.sMod(k, k.tierIdx)) };
  const alone = P.runStrategy(P.simCtx(A, 82, { rarity: 'rare', mods: [] }, [t], [], 'finish'), S, 1500, 3);
  const risky = P.runStrategy(P.simCtx(A, 82, startK, [t, ...keepers], [], 'finish'), S, 1500, 3);
  assert.ok(risky.mean > alone.mean * 1.2, `${risky.mean} vs ${alone.mean}`);
});

test('R01 in the simulator: the essence swap never leaves the target exposed — every finished craft has it', () => {
  const ms = m('39', '5318', 1);
  const start = { rarity: 'rare', mods: [m('39', '5042', 0), m('39', '5080', 0)].map(x => P.sMod(x, 0)) };
  const C = P.simCtx(B, 82, start, [ms], [], 'finish');
  const r = P.runStrategy(C, { anchor: null, repl: '5318', orbFor: { 5318: 'exalt' }, order: ['5318'], fracture: false }, 500, 5);
  assert.equal(r.rate, 1);
  assert.ok(Math.abs(r.counts['ess:Essence of Hysteria'] - 1) < 1e-9, JSON.stringify(r.counts));
  assert.ok(!r.counts['orb:exalt'], 'the essence should make slamming unnecessary');
});

test('a fracture is used at most once per craft', () => {
  const six = ['5724', '5725', '5069', '5049', '5050', '5055'].map(id => m('2', id, 3));
  const C = P.simCtx(A, 82, fresh, six, [], 'custom');
  const r = P.runStrategy(C, { anchor: null, repl: null, orbFor: Object.fromEntries(six.map(t => [t.id, 'gexalt'])), order: six.map(t => t.id), fracture: true }, 200, 9);
  assert.ok((r.counts['orb:fracture'] || 0) <= 1 + 1e-9, JSON.stringify(r.counts));
});

test('autoSimulate picks a finishing strategy and the recipe follows it', () => {
  const T = [m('2', '5042', 3), m('2', '5724', 2), m('2', '5034', 1)];
  const res = P.autoSimulate(P.simCtx(A, 82, fresh, T, [], 'custom'), FIXED);
  assert.ok(res.tried >= 4);
  assert.ok(res.best.rate >= 0.9);
  assert.ok(isFinite(res.best.perSuccess));
  // finals are ranked by spend per finished craft
  for (let i = 1; i < res.finals.length; i++) if (res.finals[i].rate >= 0.9) assert.ok(res.best.perSuccess <= res.finals[i].perSuccess);
});
