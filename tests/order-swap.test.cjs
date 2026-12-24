'use strict';
// Order of steps. Random crafts are carried out; then every pair of neighbouring steps is exchanged.
// - The checker says what the exchange does: refused, the same results impossible, other chances, or nothing.
// - Every exchange that matters must be explained by an entry of the precedence table (tests/checker/order.cjs).
//   An unexplained one means an interaction between two tools that nobody has written down.
// - The engine must say the same about every exchange as the checker.
const test = require('node:test');
const assert = require('node:assert/strict');
const {createEngine} = require('../engine.cjs');
const {prng, pick} = require('./support/random-crafts.cjs');
const checker = require('./checker/rules.cjs');
const order = require('./checker/order.cjs');
const bridge = require('./checker/bridge.cjs');

const E = createEngine();
const key = m => m ? `${m.id}|${m.ti == null ? m.tier : m.ti}` : '-';
const resultKey = r => [key(r.removed), key(r.added), r.fractured ? (r.fractured.id || r.fractured) : '-'].join(' ');

// The engine's own replay of a list of steps, the counterpart of order.replay().
function engineReplay(C, start, steps) {
  let st = start; const shapes = [], league = C.league || 'challenge';
  for (let i = 0; i < steps.length; i++) {
    const a = steps[i].action;
    const reason = Object.keys(a.ledger).some(k => !E.toolAvailable(k, league)) ? 'tool_unavailable_in_league' : E.craftRefusal(C, st, a);
    if (reason) return {ok: false, at: i, why: 'refused', reason};
    const outcomes = E.craftOutcomes(C, st, a), match = outcomes.find(o => resultKey(o) === steps[i].result);
    if (!match) return {ok: false, at: i, why: 'impossible'};
    shapes.push(outcomes.map(o => `${o.rarity} ${resultKey(o)}=${o.p.toFixed(12)}`).sort().join(' ; '));
    st = E.craftResultState(st, match);
  }
  return {ok: true, st, shapes};
}
function engineSwapped(C, start, steps, i) {
  const before = engineReplay(C, start, steps.slice(0, i + 2));
  assert.ok(before.ok, 'the walk itself is legal for the engine');
  const after = engineReplay(C, start, steps.slice(0, i).concat([steps[i + 1], steps[i]]));
  if (!after.ok) return {kind: after.why === 'impossible' ? 'impossible' : 'illegal', reason: after.reason};
  if (bridge.itemKey(bridge.itemOf(E, C, before.st)) !== bridge.itemKey(bridge.itemOf(E, C, after.st))) return {kind: 'differs'};
  if (before.shapes[i] !== after.shapes[i + 1] || before.shapes[i + 1] !== after.shapes[i]) return {kind: 'differs'};
  return {kind: 'same'};
}

// Random legal walks, made of steps both the engine and the checker allow.
function walks(seed, count) {
  const R = prng(seed), bases = Object.values(E.BASES), out = [];
  for (let n = 0; n < count; n++) {
    const base = pick(R, bases), opts = {extraSuffix: R() < 0.15 && E.canSocketAugment(base)};
    const C = Object.assign(E.planContext(base, [], [], [], pick(R, [20, 35, 50, 64, 82, 82]), 'normal', 'custom', opts), {league: pick(R, ['challenge', 'standard'])});
    const start = E.craftStart(C); let st = start; const steps = [];
    for (let k = 0, len = 3 + Math.floor(R() * 10); k < len; k++) {
      const legal = E.legalCraftActions(C, st).filter(a => bridge.compareAction(E, C, st, a).agree);
      if (!legal.length) break;
      // Lean towards the rarer tools so that every kind of pair turns up.
      const rare = legal.filter(a => a.kind === 'fracture' || a.kind === 'essence_replace' || a.kind === 'essence_upgrade' || a.kind === 'annul');
      const a = rare.length && R() < 0.45 ? pick(R, rare) : pick(R, legal), r = E.craftDraw(C, st, a, R);
      steps.push({action: a, result: resultKey(r), tools: bridge.toolsOf(E, a.ledger),
        removed: r.removed ? {id: r.removed.id, tier: r.removed.ti} : null, added: r.added ? {id: r.added.id, tier: r.added.ti} : null, fractured: r.fractured ? r.fractured.id : null});
      st = E.craftResultState(st, r);
    }
    if (steps.length >= 2) out.push({C, start, steps});
  }
  return out;
}

// POE2_CHECK_SEED=n runs on other crafts than the default ones (used for the verification rounds).
const WALKS = walks(6021 + Number(process.env.POE2_CHECK_SEED || 0) * 1000003, 900);
const SWAPS = (() => {
  const kinds = {same: 0, differs: 0, impossible: 0, illegal: 0}, unexplained = [], disagreements = [], used = {}, pairs = {};
  let total = 0;
  for (const w of WALKS) {
    const item0 = bridge.itemOf(E, w.C, w.start), opts = {league: w.C.league};
    const replayed = order.replay(item0, w.steps, opts);
    assert.ok(replayed.ok, 'the walk itself is legal for the checker');
    for (let i = 0; i + 1 < w.steps.length; i++) {
      total++;
      const before = i ? replayed.items[i - 1] : item0;
      const theirs = order.swapped(item0, w.steps, i, opts), mine = engineSwapped(w.C, w.start, w.steps, i);
      kinds[theirs.kind]++;
      const la = order.labels(before, w.steps[i]), lb = order.labels(before, w.steps[i + 1]);
      const what = `${w.C.base.name}, item level ${w.C.itemLvl}: [${w.steps[i].tools.join(' + ')}] then [${w.steps[i + 1].tools.join(' + ')}]`;
      const pairName = `${w.steps[i].action.kind} then ${w.steps[i + 1].action.kind}`;
      (pairs[pairName] = pairs[pairName] || {same: 0, differs: 0, impossible: 0, illegal: 0})[theirs.kind]++;
      if (theirs.kind !== 'same') {
        const entries = order.explains(la, lb, theirs.kind);
        if (!entries.length) unexplained.push(`${theirs.kind} (${theirs.rule || theirs.what}): ${what}`);
        entries.forEach(e => { used[e.id] = (used[e.id] || 0) + 1; });
      }
      if (mine.kind !== theirs.kind) disagreements.push({what, engine: mine, checker: theirs});
    }
  }
  return {total, kinds, unexplained, disagreements, used, pairs};
})();

test('900 random crafts: every exchange of two neighbouring steps that matters is explained by the precedence table', () => {
  assert.ok(SWAPS.total > 5000, `${SWAPS.total} exchanges`);
  assert.ok(SWAPS.kinds.illegal > 500 && SWAPS.kinds.differs > 500 && SWAPS.kinds.same > 100 && SWAPS.kinds.impossible > 50, JSON.stringify(SWAPS.kinds));
  assert.deepEqual(SWAPS.unexplained.slice(0, 8), [], `${SWAPS.unexplained.length} unexplained`);
});

test('the engine says the same as the checker about every exchange, apart from the known differences', () => {
  // Known: an essence the engine still allows where the rules refuse or cannot settle it (two known defects),
  // and an essence swap the engine refuses because more than one modifier could be hit (the planner's own choice).
  const known = d => (d.checker.kind === 'illegal' && ['B6', 'same-group'].includes(d.checker.rule)) || (d.engine.kind === 'illegal' && d.engine.reason === 'unsafe_essence_replacement');
  const unexpected = SWAPS.disagreements.filter(d => !known(d));
  assert.deepEqual(unexpected.slice(0, 5).map(d => `${d.what}: engine ${JSON.stringify(d.engine)}, checker ${JSON.stringify(d.checker)}`), [], `${unexpected.length} unexpected`);
});

test('every entry of the precedence table is seen at work', () => {
  // Entries about two steps that cannot both be in one legal craft are checked directly, below.
  const direct = new Set(['RA4', 'RA5', 'RA6', 'CR1', 'FR6', 'FR22']);
  const idle = order.PRECEDENCE.filter(e => !direct.has(e.id) && !SWAPS.used[e.id]).map(e => e.id);
  assert.deepEqual(idle, []);
});

test('steps that close a later step off: after the first, the second is refused on every item reached', () => {
  const closes = order.PRECEDENCE.filter(e => e.relation === 'closes' && ['RA4', 'RA5', 'RA6', 'CR1', 'FR6', 'FR22'].includes(e.id)), seen = {};
  for (const w of WALKS.slice(0, 400)) {
    const item0 = bridge.itemOf(E, w.C, w.start), replayed = order.replay(item0, w.steps, {league: w.C.league});
    let st = w.start;
    w.steps.forEach((s, i) => {
      const before = i ? replayed.items[i - 1] : item0, la = order.labels(before, s);
      st = E.craftResultState(st, E.craftOutcomes(w.C, st, s.action).find(o => resultKey(o) === s.result));
      const item = replayed.items[i];
      for (const e of closes) {
        if (!la.has(e.first)) continue;
        // A crafted or fractured modifier closes the later step only while it is still on the item.
        for (const a of E.craftMenu(w.C)) {
          const tools = bridge.toolsOf(E, a.ledger);
          if (!Object.keys(a.ledger).every(k => E.toolAvailable(k, w.C.league))) continue;
          if (!order.labels(item, {tools}).has(e.later)) continue;
          const verdict = checker.use(item, tools, {league: w.C.league});
          assert.ok(!verdict.results, `${e.id}: the checker allows [${tools.join(' + ')}] right after [${s.tools.join(' + ')}]`);
          assert.notEqual(E.craftRefusal(w.C, st, a), null, `${e.id}: the engine allows [${tools.join(' + ')}] right after [${s.tools.join(' + ')}]`);
          seen[e.id] = (seen[e.id] || 0) + 1;
        }
      }
    });
  }
  assert.deepEqual(closes.map(e => e.id).filter(id => !seen[id]), [], 'each of these entries was met');
});
