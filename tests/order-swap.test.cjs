'use strict';
// Order of steps. Random crafts are carried out; then every pair of neighbouring steps is exchanged.
// - The checker says what the exchange does: refused, the same results impossible, other chances, or nothing.
// - Every exchange that matters must be explained by an entry of the precedence table (tests/checker/order.cjs).
//   An unexplained one means an interaction between two tools that nobody has written down.
// - The engine must say the same about every exchange as the checker.
const test = require('node:test');
const assert = require('node:assert/strict');
const {createEngine} = require('../engine.cjs');
const {prng, pick, randomStart, randomDesWanted} = require('./support/random-crafts.cjs');
const checker = require('./checker/rules.cjs');
const order = require('./checker/order.cjs');
const bridge = require('./checker/bridge.cjs');

const E = createEngine();
// (A Forgemark is named by its grade: which of two marks of one grade a Reforge turns first makes no difference.)
const key = m => !m ? '-' : /^forgemark:/.test(m.id) ? 'mark:' + m.id.split(':')[1] : `${m.id}|${m.ti == null ? m.tier : m.ti}`;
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
    shapes.push(outcomes.map(o => `${o.socketed ? 'rune' : o.rarity} ${resultKey(o)}=${o.p.toFixed(12)}`).sort().join(' ; '));
    st = E.craftResultState(st, match);
  }
  return {ok: true, st, shapes};
}
function engineSwapped(C, start, units, i) {
  const head = units.slice(0, i).flat(), a = units[i], b = units[i + 1];
  const before = engineReplay(C, start, head.concat(a, b));
  assert.ok(before.ok, 'the walk itself is legal for the engine');
  const after = engineReplay(C, start, head.concat(b, a));
  if (!after.ok) return {kind: after.why === 'impossible' ? 'impossible' : 'illegal', reason: after.reason};
  if (bridge.itemKey(bridge.itemOf(E, C, before.st)) !== bridge.itemKey(bridge.itemOf(E, C, after.st))) return {kind: 'differs'};
  const n = head.length, shapes = (r, from, count) => r.shapes.slice(from, from + count).join(' || ');
  if (shapes(before, n, a.length) !== shapes(after, n + b.length, a.length) || shapes(before, n + a.length, b.length) !== shapes(after, n, b.length)) return {kind: 'differs'};
  return {kind: 'same'};
}

// Random legal walks, made of steps both the engine and the checker allow. A walk is a list of units: one step
// each, except that an Orb of Alchemy and the three modifiers that follow it at once are one unit.
// With runes: crafts on bases that can hold an Augment Socket, whose two runes are steps of the craft.
function walks(seed, count, runes) {
  const R = prng(seed), bases = Object.values(E.BASES).filter(b => !runes || E.canSocketAugment(b)), out = [];
  const RARE_TOOLS = ['fracture', 'essence_replace', 'essence_upgrade', 'annul', 'chaos', 'alch', 'augment', 'restart', 'rebuy', 'desecrate', 'reveal', 'mark', 'reforge', 'socket'];
  for (let n = 0; n < count; n++) {
    const base = pick(R, bases), opts = {extraSuffix: !runes && R() < 0.15 && E.canSocketAugment(base), basePrice: R() < 0.5 ? 5 : null}, itemLvl = pick(R, [20, 35, 50, 64, 82, 82]);
    // One craft in four starts from a bought item (Magic or Rare, sometimes with a fractured or crafted modifier)
    // that can be bought again.
    const bought = R() < 0.25 ? randomStart(E, R, base, itemLvl, opts) : null;
    if (bought) opts.startPrice = 7;
    // Four crafts in ten are after a desecrated modifier and give a chance for the reveal.
    const wanted = R() < 0.4 ? randomDesWanted(E, R, base, itemLvl) : null;
    if (wanted) opts.desChance = pick(R, [0.2, 0.6]);
    const plain = Object.assign(E.planContext(base, bought ? bought.mods : [], [], wanted ? [wanted] : [], itemLvl, bought ? bought.rarity : 'normal', bought ? 'finish' : 'custom', opts), {league: pick(R, ['challenge', 'standard'])});
    const C = runes ? E.context.runeContext(Object.assign(plain, {runes: true}), () => true) : plain;
    const start = E.craftStart(C); let st = start; const units = [];
    for (let k = 0, len = 3 + Math.floor(R() * 10); k < len || st.pending > 0; k++) {
      // Starting over is always possible once a base price is known; keep it occasional, or it crowds out the rest.
      const legal = E.legalCraftActions(C, st).filter(x => (x.kind !== 'restart' && x.kind !== 'rebuy') || R() < 0.12);
      if (!legal.length) break;
      // Lean towards the rarer tools so that every kind of pair turns up; take only a step the checker allows too.
      let a = null;
      for (let tries = 0; tries < 6 && !a; tries++) {
        const rare = legal.filter(x => RARE_TOOLS.includes(x.kind));
        const candidate = rare.length && R() < 0.5 ? pick(R, rare) : pick(R, legal);
        if (bridge.compareAction(E, C, st, candidate).agree) a = candidate;
      }
      if (!a) break;
      const r = E.craftDraw(C, st, a, R);
      const step = {action: a, result: resultKey(r), tools: bridge.toolsOf(E, a.ledger, a.kind),
        removed: r.removed ? {id: r.removed.id, tier: r.removed.ti} : null, added: r.added ? {id: r.added.id, tier: r.added.ti} : null, fractured: r.fractured ? r.fractured.id : null};
      if (a.kind === 'roll') units[units.length - 1].push(step); else units.push([step]);
      st = E.craftResultState(st, r);
    }
    if (units.length >= 2) out.push({C, start, units});
  }
  return out;
}

// POE2_CHECK_SEED=n runs on other crafts than the default ones (used for the verification rounds).
const WALKS = walks(6021 + Number(process.env.POE2_CHECK_SEED || 0) * 1000003, 1400).concat(walks(8086 + Number(process.env.POE2_CHECK_SEED || 0) * 1000003, 500, true));
const SWAPS = (() => {
  const kinds = {same: 0, differs: 0, impossible: 0, illegal: 0}, unexplained = [], disagreements = [], used = {}, pairs = {};
  let total = 0;
  for (const w of WALKS) {
    const item0 = bridge.itemOf(E, w.C, w.start), opts = bridge.optionsOf(E, w.C);
    const replayed = order.replay(item0, w.units.flat(), opts);
    assert.ok(replayed.ok, 'the walk itself is legal for the checker');
    let done = 0;
    for (let i = 0; i + 1 < w.units.length; i++) {
      total++;
      const before = done ? replayed.items[done - 1] : item0; done += w.units[i].length;
      const theirs = order.swapped(item0, w.units, i, opts), mine = engineSwapped(w.C, w.start, w.units, i);
      kinds[theirs.kind]++;
      const la = order.labels(before, w.units[i]), lb = order.labels(before, w.units[i + 1]);
      const name = u => u[0].tools.join(' + ');
      const what = `${w.C.base.name}, item level ${w.C.itemLvl}: [${name(w.units[i])}] then [${name(w.units[i + 1])}]`;
      const pairName = `${w.units[i][0].action.kind} then ${w.units[i + 1][0].action.kind}`;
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

test('1,900 random crafts: every exchange of two neighbouring steps that matters is explained by the precedence table', () => {
  assert.ok(SWAPS.total > 5000, `${SWAPS.total} exchanges`);
  assert.ok(SWAPS.kinds.illegal > 500 && SWAPS.kinds.differs > 500 && SWAPS.kinds.same > 100 && SWAPS.kinds.impossible > 50, JSON.stringify(SWAPS.kinds));
  assert.deepEqual(SWAPS.unexplained.slice(0, 8), [], `${SWAPS.unexplained.length} unexplained`);
});

test('the engine says the same as the checker about every exchange, apart from the known differences', () => {
  // Known, both the planner's own choice: an essence swap of the tested strategies that the engine refuses because
  // more than one modifier could be hit, and one it refuses because the side of the essence's modifier is full and
  // the omen does not name that side (the checker lets the removal come from that side, as players report).
  const known = d => d.engine.kind === 'illegal' && (d.engine.reason === 'unsafe_essence_replacement' || d.engine.reason === 'essence_needs_room_on_its_side');
  const unexpected = SWAPS.disagreements.filter(d => !known(d));
  assert.deepEqual(unexpected.slice(0, 5).map(d => `${d.what}: engine ${JSON.stringify(d.engine)}, checker ${JSON.stringify(d.checker)}`), [], `${unexpected.length} unexpected`);
});

test('every entry of the precedence table is seen at work', () => {
  // Entries about two steps that cannot both be in one legal craft are checked directly, below.
  // (DE10: a bone on the Mark beside a Fracturing Orb with four modifiers in all is too rare to count on, and has a test of its own.
  // QU1: catalysts are a step only of a craft that asks for a modifier by value, which these walks do not; its test is in quality.test.cjs.)
  const direct = new Set(['RA4', 'RA5', 'RA6', 'RA8', 'CR1', 'FR6', 'RS1', 'RS2', 'RS3', 'RS4', 'DE2', 'DE10', 'AU5c', 'AU5d', 'QU1']);
  const idle = order.PRECEDENCE.filter(e => !direct.has(e.id) && !SWAPS.used[e.id]).map(e => e.id);
  assert.deepEqual(idle, []);
});

test('steps that close a later step off: after the first, the second is refused on every item reached', () => {
  const ids = ['RA4', 'RA5', 'RA6', 'RA8', 'CR1', 'FR6', 'RS1', 'RS2', 'RS3', 'RS4', 'DE2', 'AU5c', 'AU5d'];
  const closes = order.PRECEDENCE.filter(e => e.relation === 'closes' && ids.includes(e.id)), seen = {};
  for (const w of WALKS.slice(0, 400).concat(WALKS.slice(-150))) {
    const item0 = bridge.itemOf(E, w.C, w.start), steps = w.units.flat(), replayed = order.replay(item0, steps, bridge.optionsOf(E, w.C));
    let st = w.start;
    steps.forEach((s, i) => {
      const before = i ? replayed.items[i - 1] : item0, la = order.labels(before, s);
      st = E.craftResultState(st, E.craftOutcomes(w.C, st, s.action).find(o => resultKey(o) === s.result));
      const item = replayed.items[i];
      for (const e of closes) {
        // (With Astrid's Creativity in the item a crafted modifier closes nothing off; those walks are for the runes' own entries.)
        if (!la.has(e.first) || e.id.startsWith('AU') !== !!w.C.runeSteps) continue;
        // A crafted or fractured modifier closes the later step only while it is still on the item, so look right after.
        for (const a of E.craftMenu(w.C)) {
          const tools = bridge.toolsOf(E, a.ledger, a.kind);
          if (a.kind === 'roll' || !Object.keys(a.ledger).every(k => E.toolAvailable(k, w.C.league))) continue;
          if (!order.labels(item, {tools}).has(e.later)) continue;
          const verdict = checker.use(item, tools, bridge.optionsOf(E, w.C));
          assert.ok(!verdict.results, `${e.id}: the checker allows [${tools.join(' + ')}] right after [${s.tools.join(' + ')}]`);
          assert.notEqual(E.craftRefusal(w.C, st, a), null, `${e.id}: the engine allows [${tools.join(' + ')}] right after [${s.tools.join(' + ')}]`);
          seen[e.id] = (seen[e.id] || 0) + 1;
        }
      }
    });
  }
  assert.deepEqual(closes.map(e => e.id).filter(id => !seen[id]), [], 'each of these entries was met');
});

test('DE10: a bone on the Mark takes away one of the four modifiers that a Fracturing Orb needs, so with only four the orb comes first; used the other way round it is refused', () => {
  // Three ordinary modifiers and the Mark: four that can be fractured. The bone puts a desecrated one in place of the Mark, and those cannot.
  const base = Object.values(E.BASES).find(b => b.name === 'Ring'), C = Object.assign(E.planContext(base, [], [], [], 82, 'normal', 'custom', {}), {league: 'challenge'}), raw = name => base.mods.find(m => m.name === name && !m.des && !m.essOnly && !m.blood && !m.tree), marks = base.mods.filter(m => m.groups.includes('EssenceAbyss')), rare = mods => ({rarity: 'rare', mods, corrupted: false, sanctified: false, mirrored: false});
  const three = ['+# to maximum Life', '+#% to Fire Resistance', '+#% to Cold Resistance'].map(n => E.sMod(raw(n), 3)), orb = E.craftMenu(C).find(a => a.kind === 'fracture'), bone = E.craftMenu(C).find(a => a.kind === 'desecrate' && a.side === 'mark' && !a.lord && /^Preserved/.test(a.bone)), take = (st, a) => { const [o] = E.craftOutcomes(C, st, a), named = m => m && (m.unrevealed ? {unrevealed: true} : {id: m.id, tier: m.ti}); return {step: {tools: bridge.toolsOf(E, a.ledger, a.kind), removed: named(o.removed), added: named(o.added), fractured: o.fractured ? o.fractured.id : null}, next: E.craftResultState(st, o)}; };
  for (const mark of marks) for (const more of [[], [E.sMod(raw('+# to maximum Mana'), 3)]]) {
    const st = rare([...three, ...more, E.sMod(mark, 0, {crafted: true})]), first = take(st, orb), then = take(first.next, bone), item = bridge.itemOf(E, C, st), turned = order.swapped(item, [first.step, then.step], 0, bridge.optionsOf(E, C)), what = `${mark.type}, ${st.mods.length} modifiers`;
    const why = order.explains(order.labels(item, first.step), order.labels(order.replay(item, [first.step], bridge.optionsOf(E, C)).item, then.step), turned.kind).map(e => e.id); if (turned.kind !== 'same') assert.ok(why.includes('DE10'), `${what}: ${why}`);
    // With five it is allowed either way, and the orb has other chances.
    assert.deepEqual([turned.kind, turned.rule], more.length ? ['differs', undefined] : ['illegal', 'needs-4-fracturable'], what); const after = E.craftResultState(st, E.craftOutcomes(C, st, bone)[0]); assert.equal(E.craftRefusal(C, after, orb), more.length ? null : 'ineligible_fracture', what);
  }
});

test('SL6: Omen of Greater Exaltation needs two open slots, so the removal that opens the second one comes first; used the other way round the orb is refused', () => {
  // A Rare amulet with five modifiers and one open slot: an Annulment, then an Exalted Orb with the omen and its
  // second modifier. With a side omen the open slot is on that side, and the Annulment takes a modifier there.
  const base = E.BASES['2'], C = Object.assign(E.planContext(base, [], [], [], 82, 'normal', 'custom'), {league: 'challenge'});
  const raw = name => base.mods.find(m => m.name === name && !m.des), rare = names => ({rarity: 'rare', mods: names.map(n => E.sMod(raw(n), 0))});
  const openSuffix = rare(['+# to maximum Life', '+# to maximum Mana', '+# to Spirit', '+#% to Fire Resistance', '+#% to Cold Resistance']);
  const openPrefix = rare(['+# to maximum Life', '+# to maximum Mana', '+#% to Fire Resistance', '+#% to Cold Resistance', '+# to Strength']);
  const menu = E.craftMenu(C), annul = menu.find(a => a.kind === 'annul' && a.side === 'any'), roll = menu.find(a => a.kind === 'roll');
  const stepOf = (a, r) => ({action: a, result: resultKey(r), tools: bridge.toolsOf(E, a.ledger, a.kind),
    removed: r.removed ? {id: r.removed.id, tier: r.removed.ti} : null, added: r.added ? {id: r.added.id, tier: r.added.ti} : null, fractured: r.fractured ? r.fractured.id : null});
  for (const side of ['any', 'prefix', 'suffix']) {
    const start = side === 'prefix' ? openPrefix : openSuffix;
    const two = menu.find(a => a.kind === 'exalt' && a.two && a.orb === 'exalt' && a.side === side);
    assert.equal(E.craftRefusal(C, start, two), 'needs_two_open_slots', 'one open slot is not enough');
    // The Annulment takes a modifier of the side the omens will fill (any side without a side omen).
    const gone = E.craftOutcomes(C, start, annul).find(o => side === 'any' || o.removed.type === side);
    let st = E.craftResultState(start, gone); const units = [[stepOf(annul, gone)], []];
    const first = E.craftOutcomes(C, st, two)[0]; units[1].push(stepOf(two, first)); st = E.craftResultState(st, first);
    const second = E.craftOutcomes(C, st, roll)[0]; units[1].push(stepOf(roll, second)); st = E.craftResultState(st, second);
    assert.equal(st.mods.length, 6);
    const item0 = bridge.itemOf(E, C, start), theirs = order.swapped(item0, units, 0, {league: 'challenge'}), mine = engineSwapped(C, start, units, 0);
    assert.equal(theirs.kind, 'illegal'); assert.equal(theirs.rule, 'needs-two-open-slots'); assert.equal(theirs.failing, 'the later step, used first');
    assert.equal(mine.kind, 'illegal'); assert.equal(mine.reason, 'needs_two_open_slots');
    const explained = order.explains(order.labels(item0, units[0]), order.labels(order.replay(item0, units[0], {league: 'challenge'}).item, units[1]), 'illegal').map(e => e.id);
    assert.ok(explained.includes('SL6'), `explained by ${explained.join(', ')}`);
    assert.ok(order.labels(item0, units[1]).has('two-at-once') && !order.labels(item0, [{tools: ['Exalted Orb']}]).has('two-at-once'));
  }
});

test('RS4: a reveal and then a fresh base cannot be exchanged: on the fresh base there is nothing to reveal (found by a verification round)', () => {
  // The pair is rare in random crafts: a bone, the reveal, and starting over right after it.
  const amulet = E.BASES['2'], wanted = E.flatten(amulet.mods.find(m => m.des && m.type === 'suffix'), 0);
  const C = Object.assign(E.planContext(amulet, [], [], [wanted], 82, 'normal', 'custom', {basePrice: 5, desChance: 0.5}), {league: 'challenge'});
  const menu = E.craftMenu(C), step = (st, a, pick) => { const r = pick(E.craftOutcomes(C, st, a));
    return {action: a, result: resultKey(r), tools: bridge.toolsOf(E, a.ledger, a.kind), removed: r.removed ? {id: r.removed.id, tier: r.removed.ti} : null, added: r.added ? {id: r.added.id, tier: r.added.ti} : null, fractured: null, state: E.craftResultState(st, r)}; };
  const first = list => list[0], units = []; let st = E.craftStart(C);
  for (const a of [menu.find(x => x.kind === 'alch'), menu.find(x => x.kind === 'roll'), menu.find(x => x.kind === 'roll'), menu.find(x => x.kind === 'roll')]) {
    // An Orb of Alchemy with three prefixes and one suffix, so that a suffix slot is open for the bone.
    const s = step(st, a, list => list.find(o => o.added.type === (units.flat().filter(u => u.added && amulet.mods.find(m => m.id === u.added.id).type === 'suffix').length ? 'prefix' : 'suffix')) || first(list));
    if (a.kind === 'roll') units[units.length - 1].push(s); else units.push([s]); st = s.state;
  }
  const bone = menu.find(x => x.kind === 'desecrate' && x.side === 'suffix' && !x.lord && E.craftRefusal(C, st, x) === null);
  for (const a of [bone, menu.find(x => x.kind === 'reveal' && !x.echoes), menu.find(x => x.kind === 'restart')]) { const s = step(st, a, first); units.push([s]); st = s.state; }
  const item0 = bridge.itemOf(E, C, E.craftStart(C)), opts = bridge.optionsOf(E, C), at = units.length - 2;
  assert.deepEqual(units.slice(at).map(u => u[0].action.kind), ['reveal', 'restart']);
  const theirs = order.swapped(item0, units, at, opts), mine = engineSwapped(C, E.craftStart(C), units, at);
  assert.deepEqual([theirs.kind, theirs.rule], ['illegal', 'nothing-to-reveal']); assert.equal(mine.kind, 'illegal');
  const before = order.replay(item0, units.slice(0, at).flat(), opts).item;
  const entries = order.explains(order.labels(before, units[at]), order.labels(before, units[at + 1]), 'illegal').map(e => e.id);
  assert.ok(entries.includes('RS4'), entries.join(', '));
});
