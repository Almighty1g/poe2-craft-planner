'use strict';
// Practice (renderer/practice.js): its steps against the planner's own rule functions and against the independent statement of the
// rules (tests/checker).
//
// 1. Every kind of step draws its results as often as craftOutcomes says, the numbers inside a tier's range included.
// 2. Thousands of random sequences of steps over many bases: every item is one that can exist, and the checker accepts every step.
// 3. The reveal: what is on offer, and that a wanted modifier is offered exactly as often as the planner counts on.
// 4. A session is plain data: nothing is changed in place, undo and "the same luck again" repeat exactly.
// 5. Every refusal reaches the player as a sentence, and a click is answered fast enough.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const {createEngine} = require('../engine.cjs');
const {setPrices} = require('./support/fixed-prices.cjs');
const {prng, pick, randomStart, randomDesWanted} = require('./support/random-crafts.cjs');
const checker = require('./checker/rules.cjs');
const bridge = require('./checker/bridge.cjs');

// POE2_CHECK_SEED=n runs the random parts on other items (as in the other randomised tests).
const SHIFT = Number(process.env.POE2_CHECK_SEED || 0) * 1000003;
const E = createEngine(); setPrices(E, {'Exalted Orb': 1, 'Orb of Annulment': 120, 'Chaos Orb': 12, 'Fracturing Orb': 20, 'Bloodvial of Rithva': 50, 'Vermilion Gold': 3, 'Auric Gold': 4, 'Eternal Gold': 30, 'Sanguar Oil': 5, 'Flesh Catalyst': 0.05, 'Blazing Flux': 25});
const baseNamed = name => Object.values(E.BASES).find(b => b.name === name), modNamed = (base, name) => base.mods.find(m => m.name === name && !m.des);
const plain = x => JSON.parse(JSON.stringify(x));
const freeze = x => { if (x && typeof x === 'object' && !Object.isFrozen(x)) { Object.freeze(x); Object.values(x).forEach(freeze); } return x; };

// How far counted results are from what their chances say: chi-square with the rare results put together, as a z (Wilson and Hilferty).
// Below 5 is what chance alone gives in all but one run in millions.
function chiZ(counts, chances, n) {
  let x = 0, cells = 0, restSeen = 0, restDue = 0;
  for (const [key, p] of chances) { const due = n * p, seen = counts.get(key) || 0; if (due < 8) { restSeen += seen; restDue += due; } else { x += (seen - due) ** 2 / due; cells++; } }
  if (restDue >= 1) { x += (restSeen - restDue) ** 2 / restDue; cells++; }
  const df = cells - 1; return df < 1 ? 0 : ((x / df) ** (1 / 3) - (1 - 2 / (9 * df))) / Math.sqrt(2 / (9 * df));
}
// A result of the rules as one word (the bridge's), and the chances of an action's results by that word.
const partKey = p => bridge.engineResultKey({rarity: p.state.rarity, removed: p.removed, added: p.added, fractured: p.fractured, socketed: p.socketed, quality: p.kind === 'quality' ? p.state.quality : null});
function chancesOf(C, st, a) { const by = new Map(); for (const o of E.craftOutcomes(C, st, a)) { const k = bridge.engineResultKey(o); by.set(k, (by.get(k) || 0) + o.p); } return by; }

// ---------- crafts to practise on ----------
// One per kind of thing that the rules know: what the base is, and what makes each tool usable somewhere.
const flat = (base, name, tier, more) => Object.assign(E.flatten(modNamed(base, name), tier), more || {});
function crafts() {
  const ring = baseNamed('Ring'), body = baseNamed('Body Armour (STR)'), ruby = baseNamed('Ruby'), mace = baseNamed('Two Hand Mace'), amulet = baseNamed('Amulet');
  const des = b => b.mods.find(m => m.des && m.faction), blood = ring.mods.find(m => m.blood && /Storms/.test(m.tiers[0].val));
  const make = (base, want, level, opts, league) => Object.assign(E.runeContext(Object.assign(E.planContext(base, [], [], want, level, 'normal', 'custom', Object.assign({basePrice: 5, runeSteps: true}, opts || {})), {league: league || 'challenge'}), () => true));
  return {
    'a bare ring': make(ring, [], 82),
    'a ring with a goal': make(ring, [flat(ring, '+# to maximum Life', 2), flat(ring, '+#% to Fire Resistance', 2)], 82),
    'a ring in Standard': make(ring, [], 82, {}, 'standard'),
    'a ring for a lord\'s desecrated modifier': make(ring, [flat(ring, '+# to maximum Life', 2), E.flatten(des(ring), 0)], 82, {desChance: 0.3}),
    'a ring for a Bloodforged modifier': make(ring, [E.flatten(blood, 0), flat(ring, '+# to maximum Life', 3)], 82, {bloodChance: 0.4}),
    'a low ring (plain and Upgrading Forgemarks)': make(ring, [flat(ring, '+# to maximum Life', 6)], 30),
    'a ring by value (catalysts)': make(ring, [E.wantValue(modNamed(ring, '+# to maximum Life'), 96)], 82),
    'a Penumbra Ring': make(ring, [], 82, {baseType: 'Penumbra Ring'}),
    'an amulet': make(amulet, [], 82),
    'body armour (runes)': make(body, [], 82),
    'a two-hand mace': make(mace, [], 79),
    'a Ruby (emotions)': make(ruby, [], 75),
    // A Magic ring that was bought with a mod on it, and what another one like it costs: it can be bought again.
    'a ring that was bought': Object.assign(E.planContext(ring, [], [flat(ring, '+# to maximum Life', 3)], [], 82, 'magic', 'finish', {startPrice: 7, basePrice: 5}), {league: 'challenge'}),
  };
}
const CRAFTS = crafts();
// One step of a walk: now and then an omen is switched, then a tool that can be used is used. Catalysts end an item (nothing else can follow),
// so they are rare. -> {P, did, tool, ask, before}, or null where nothing can be used.
function randomStep(C, P, R, want) {
  if (P.reveal) { const ask = P.reveal.again && R() < 0.5 ? {again: true} : {pick: Math.floor(R() * P.reveal.offers.length)}, got = E.practiceDo(C, P, ask); return Object.assign(got, {ask, before: P, tool: {kind: 'reveal', id: ask.again ? 'again' : 'pick'}}); }
  let acts = E.practiceActions(C, P);
  for (let k = 0; k < 3 && R() < 0.45; k++) { const o = pick(R, acts.omens); if (o) { P = E.practiceOmen(C, P, o.key).P; acts = E.practiceActions(C, P); } }
  const can = acts.tools.filter(t => t.can && (!want || want(t)) && (t.kind !== 'quality' || R() < 0.03) && (t.kind !== 'restart' && t.kind !== 'rebuy' || R() < 0.15)); if (!can.length) return null;
  const tool = pick(R, can), ask = Object.assign({tool: tool.id}, tool.mods ? {mod: pick(R, tool.mods.filter(m => m.can)).mod} : {}), got = E.practiceDo(C, P, ask);
  return Object.assign(got, {ask, before: P, tool});
}
// The engine's action behind a step that practice took, for the first of its results.
const wayOf = (C, P, ask) => E.practiceWay(C, P.item, E.practiceTools(C).tools.get(ask.tool), P.omens, ask.mod);
const kindOf = (a, st) => a.kind + (a.kind === 'mark' ? ':' + a.grade : '') + (a.kind === 'reforge' ? ':' + [...new Set(st.mods.filter(m => m.mark).map(m => m.keeps ? 'upgrading' : m.mark))].sort().join('+') : '')
  + (a.two ? ':two' : '') + (a.side && a.side !== 'any' ? ':' + a.side : '') + (a.removal && a.removal !== 'any' ? ':' + a.removal : '') + (a.lord ? ':lich' : '') + (a.abyss ? ':abyss' : '') + (a.emotion ? ':emotion' : '') + (a.minLvl > 0 ? ':min' : '');

// ---------- 1. the chances ----------
// Items on which each kind of step can be used are found by walking; then the same step is taken on the same item with other luck, thousands of times.
const SAMPLES = (() => {
  const R = prng(5501 + SHIFT), by = new Map();
  for (const [name, C] of Object.entries(CRAFTS)) for (let walk = 0; walk < (C.league === 'standard' ? 400 : 60); walk++) {
    let P = E.practiceStart(C, {seed: Math.floor(R() * 2 ** 31)});
    for (let step = 0; step < 14; step++) {
      const got = randomStep(C, P, R); if (!got) break; if (got.refused) continue;
      if (!got.ask.tool) { P = got.P; continue; }
      const a = wayOf(C, got.before, got.ask), key = kindOf(a, got.before.item), list = by.get(key) || []; by.set(key, list);
      if (list.length < 3 && !list.some(x => x.name === name && JSON.stringify(x.P.item) === JSON.stringify(got.before.item))) list.push({name, C, P: got.before, ask: got.ask, a});
      P = got.P;
    }
  }
  return by;
})();
const KINDS = ['transmute', 'transmute:min', 'augment', 'regal', 'regal:prefix', 'regal:suffix', 'exalt', 'exalt:prefix', 'exalt:suffix', 'exalt:two', 'exalt:two:prefix', 'exalt:min', 'annul', 'annul:prefix', 'annul:suffix', 'annul:des', 'chaos', 'chaos:whittle', 'chaos:prefix', 'chaos:suffix', 'chaos:min',
  'alch', 'essence_upgrade', 'essence_replace', 'essence_replace:prefix', 'essence_replace:suffix', 'essence_replace:emotion', 'essence_replace:abyss', 'fracture', 'flux', 'desecrate:prefix', 'desecrate:suffix', 'desecrate:prefix:lich', 'desecrate:mark', 'reveal',
  'mark:plain', 'mark:greater', 'mark:perfect', 'mark:upgrading', 'mark:blood', 'reforge:plain', 'reforge:greater', 'reforge:upgrading', 'reforge:blood', 'socket', 'quality', 'restart', 'rebuy'];

test('the walks come to every kind of step that the rules know', () => {
  const seen = [...SAMPLES.keys()], has = k => seen.some(s => s === k || s.startsWith(k + ':') || k.split(':').every(part => s.split(':').includes(part)));
  assert.deepEqual(KINDS.filter(k => !has(k)), []);
  // Every kind of action in the engine's own list is one that practice takes (but the modifier an orb still owes, which is no step of a player's):
  // a kind that the engine learns has to turn up here.
  assert.deepEqual(plain(E.CRAFT_KINDS.filter(k => k !== 'roll' && !seen.some(s => s.split(':')[0] === k))), []);
  assert.ok(seen.length >= 60, `${seen.length} kinds of step`);
});

test('a step gives each of its results as often as craftOutcomes says: every kind of step, 3,000 times on each of its items', () => {
  let worst = 0, where = '', steps = 0, compared = 0; const N = 3000;
  for (const [kind, list] of SAMPLES) for (const {C, P, ask, a, name} of list) {
    if (a.kind === 'reveal') continue;                                // (the reveal has its own test below)
    const chances = chancesOf(C, P.item, a), counts = new Map(); steps++;
    assert.ok(Math.abs([...chances.values()].reduce((x, y) => x + y, 0) - 1) < 1e-9);
    for (let n = 0; n < N; n++) { const got = E.practiceDo(C, Object.assign({}, P, {at: (9000 + SHIFT + 7919 * n) >>> 0}), ask); assert.equal(got.refused, undefined, `${kind} on ${name}`); const k = partKey(got.did.parts[0]); counts.set(k, (counts.get(k) || 0) + 1); }
    for (const k of counts.keys()) assert.ok(chances.has(k), `${kind} on ${name}: a result that the rules do not list (${k})`);
    const z = chiZ(counts, chances, N); compared += chances.size; if (z > worst) { worst = z; where = `${kind} on ${name}`; }
  }
  assert.ok(steps >= 120, `${steps} items`); assert.ok(compared > 8000, `${compared} results`);
  assert.ok(worst < 5, `the furthest from its chances: ${where}, z = ${worst.toFixed(2)}`);
});

// A step that adds several modifiers (an Orb of Alchemy, Omen of Greater Exaltation, a Reforge of several marks) is the rules' own steps one
// after the other, each from the item that the last one left. Every single one of them is held against craftOutcomes for the item it was drawn
// on: where the result lies in the row of all results, by their chances, is a number that is spread evenly from 0 to 1 when the draws are right.
test('every single result of a step that adds several modifiers follows the chances of the item it was drawn on', () => {
  const R = prng(771 + SHIFT), bins = 20, seen = {alch: new Array(bins).fill(0), 'exalt:two': new Array(bins).fill(0), reforge: new Array(bins).fill(0)}; let parts = 0, sample = 0;
  for (const [kind, list] of SAMPLES) { const group = kind.startsWith('alch') ? 'alch' : kind.includes(':two') ? 'exalt:two' : kind.startsWith('reforge') ? 'reforge' : null; if (!group) continue;
    // (Other luck for every item: an Orb of Alchemy clears the item first, so with the same luck it gives the same four modifiers on each.)
    for (const {C, P, ask, a} of list) for (let n = 0, from = 1000003 * ++sample; n < 1200; n++) {
      const got = E.practiceDo(C, Object.assign({}, P, {at: (31000 + SHIFT + from + 104729 * n) >>> 0}), ask);
      got.did.parts.forEach((p, j) => { if (!j && group !== 'reforge') return;
        const step = p.kind === 'roll' ? {kind: 'roll', ledger: {}} : a, key = partKey(p); let below = 0, mine = 0;
        for (const o of E.craftOutcomes(C, p.before, step)) { const k = bridge.engineResultKey(o); if (k === key) mine += o.p; else if (k < key) below += o.p; }
        assert.ok(mine > 0, `${kind}: a result that the rules do not list`); seen[group][Math.min(bins - 1, Math.floor((below + R() * mine) * bins))]++; parts++; });
    } }
  assert.ok(parts > 20000, `${parts} results`);
  for (const [group, counts] of Object.entries(seen)) { const n = counts.reduce((a, b) => a + b, 0); assert.ok(n > 3000, `${group}: ${n}`);
    const z = chiZ(new Map(counts.map((c, k) => [k, c])), new Map(counts.map((c, k) => [k, 1 / bins])), n); assert.ok(z < 5, `${group}: z = ${z.toFixed(2)}`); }
});

test('an Orb of Alchemy gives four modifiers in one step, Omen of Greater Exaltation two, and one Reforge turns every mark', () => {
  const sizes = {}; for (const [kind, list] of SAMPLES) for (const {C, P, ask} of list) { const got = E.practiceDo(C, P, ask), marks = P.item.mods.filter(m => m.mark).length;
    if (kind === 'alch') { assert.equal(got.did.parts.length, 4); assert.equal(got.P.item.mods.length, 4); assert.equal(got.P.item.pending, undefined); sizes.alch = 1; }
    if (kind.includes(':two')) { assert.equal(got.did.parts.length, 2); assert.equal(got.P.item.mods.length, P.item.mods.length + 2); assert.equal(got.P.item.pending, undefined); sizes.two = 1; }
    if (kind.startsWith('reforge')) { assert.equal(got.did.parts.length, marks); assert.ok(!got.P.item.mods.some(m => m.mark)); if (marks > 1) sizes.reforge = 1; }
    assert.equal(got.P.steps, P.steps + 1); }
  assert.deepEqual(Object.keys(sizes).sort(), ['alch', 'reforge', 'two']);
});

test('the numbers of a modifier: inside its tier\'s range, on its grid, each value equally often', () => {
  // Every shape of text that the list has.
  for (const [text, want] of [['45–50% increased Armour', [[45, 50, 0]]], ['Adds 12–19 to 22–32 Physical Damage to Attacks', [[12, 19, 0], [22, 32, 0]]], ['+20% to Maximum Quality', []], ['Adds 1 to 2–3 Cold damage to Attacks', [[2, 3, 0]]],
    ['Small Passive Skills in Radius also grant (1-2)% increased Accuracy Rating', [[1, 2, 0]]], ['13.1–18 Life Regeneration per second', [[13.1, 18, 1]]], ['Leech 7–7.9% of Physical Attack Damage as Life', [[7, 7.9, 1]]], ['Flasks gain 0.57–0.62 charges per Second', [[0.57, 0.62, 2]]],
    ['Curse Skills have (-50–30)% reduced Skill Effect Duration', [[-50, 30, 0]]], ['Enemies in your Storms have -(15–25)% to all Elemental Resistances', [[15, 25, 0]]], ['2 to 4 Fire Thorns damage per 100 maximum Life', []], ['Bears the Mark of the Abyssal Lord', []]])
    assert.deepEqual(plain(E.practiceSlots(text).slots.map(s => [s.lo, s.hi, s.places])), want, text);
  assert.equal(E.practiceText('Adds 12–19 to 22–32 Physical Damage to Attacks', [13, 30]), 'Adds 13 to 30 Physical Damage to Attacks');
  assert.equal(E.practiceText('Enemies in your Storms have -(15–25)% to all Elemental Resistances', [23]), 'Enemies in your Storms have -23% to all Elemental Resistances');
  assert.equal(E.practiceText('Small Passive Skills in Radius also grant (1-2)% increased Accuracy Rating', [2]), 'Small Passive Skills in Radius also grant 2% increased Accuracy Rating');
  assert.equal(E.practiceText('13.1–18 Life Regeneration per second', [15]), '15.0 Life Regeneration per second');
  assert.equal(E.practiceText('+80–99 to maximum Life', [80], 20), '+96 to maximum Life', 'with 20% quality, rounded down');
  assert.equal(E.practiceText('+80–99 to maximum Life', null), '+80–99 to maximum Life');
  // Every tier of every modifier of every base: as many numbers as the text has ranges, and none of the text is lost.
  let tiers = 0; for (const b of Object.values(E.BASES)) for (const m of b.mods) for (const t of m.tiers) { tiers++;
    const {slots, cut} = E.practiceSlots(t.val), ranges = (t.val.match(/\d+(?:\.\d+)?–\d+(?:\.\d+)?|\(-?\d+(?:\.\d+)?[-–]-?\d+(?:\.\d+)?\)/g) || []).length;
    assert.equal(slots.length, ranges, t.val); assert.ok(slots.every(s => s.lo <= s.hi)); assert.equal(cut.split('\u0000').length - 1, ranges);
    assert.ok(!/[\u0000–]/.test(E.practiceText(t.val, slots.map(s => s.lo))) || /–/.test(cut), t.val); }
  assert.ok(tiers > 11000);
  // Rolled 20,000 times: every value of the range, about equally often.
  const R = E.practiceRandom(424242 + SHIFT), n = 20000;
  for (const text of ['45–50% increased Armour', '13.1–18 Life Regeneration per second', 'Flasks gain 0.57–0.62 charges per Second', 'Curse Skills have (-50–30)% reduced Skill Effect Duration']) {
    const [s] = E.practiceSlots(text).slots, f = 10 ** s.places, values = Math.round((s.hi - s.lo) * f) + 1, counts = new Map();
    for (let k = 0; k < n; k++) { const [v] = E.practiceRoll(text, R); assert.ok(v >= s.lo && v <= s.hi && Math.abs(v * f - Math.round(v * f)) < 1e-9, `${text}: ${v}`); counts.set(v, (counts.get(v) || 0) + 1); }
    assert.equal(counts.size, values, text);
    assert.ok(chiZ(counts, new Map([...counts.keys()].map(v => [v, 1 / values])), n) < 5, text);
  }
  // A modifier that came onto an item has its numbers, within its tier; a mark and an unrevealed one have none.
  let seen = 0; for (const list of SAMPLES.values()) for (const {C, P, ask} of list) { const got = E.practiceDo(C, P, ask); for (const m of got.P.item.mods) { const {slots} = E.practiceSlots(m.name || '');
    if (m.mark || m.unrevealed) { assert.equal(m.vals, undefined); continue; } assert.equal((m.vals || []).length, slots.length, m.name); (m.vals || []).forEach((v, k) => assert.ok(v >= slots[k].lo && v <= slots[k].hi)); seen++; } }
  assert.ok(seen > 300);
});

// ---------- 2. random sequences, held against the independent rules ----------
// What a reveal may give, stated from the game's texts and not from practice.js: a desecrated modifier of the base on the hidden one's side, or an ordinary
// one that rolls here; within the item's level, and from the level of an Ancient bone on (a modifier with no tier that high comes at its highest); and of
// no kind that is on the item. (A lich omen guarantees one of its lord among the three: that is held against the offers, further down.)
function revealProblem(item, hidden, added) {
  const raw = item.base.mods.find(m => m.id === added.id), tier = raw && raw.tiers[added.tier], rest = item.mods.filter(m => m !== hidden);
  if (!tier) return 'not a modifier of this base'; if (raw.type !== hidden.side) return 'on the other side';
  if (!raw.des && (raw.essOnly || raw.blood || raw.tree || !(tier.weight > 0))) return 'a modifier that never rolls';
  if (tier.ilvl > item.itemLevel) return 'above the item\'s level';
  const high = raw.tiers.filter(t => t.ilvl <= item.itemLevel && t.ilvl >= (hidden.minLevel || 0) && (raw.des || t.weight > 0));
  if (tier.ilvl < (hidden.minLevel || 0) && (raw.des || high.length || raw.tiers.some(t => t.ilvl <= item.itemLevel && t.weight > 0 && t.ilvl > tier.ilvl))) return 'below the bone\'s minimum modifier level';
  const groups = new Set(rest.flatMap(m => m.id ? (item.base.mods.find(x => x.id === m.id) || {}).groups || [] : []));
  if (rest.some(m => m.id === added.id) || (raw.groups || []).some(g => groups.has(g))) return 'of a kind that is on the item';
  return null;
}
// One single result of a practice step against the checker: what is wrong, as a list (empty: nothing).
function checkPart(C, p) {
  const found = [], item = bridge.itemOf(E, C, p.before), tools = bridge.toolsOf(E, p.ledger, p.kind), cands = E.boneCandidates(C), reveal = p.kind === 'reveal';
  const want = reveal && p.added && cands.some(t => t.id === p.added.id) ? p.added.id : p.want;
  const verdict = checker.use(item, tools, bridge.optionsOf(E, C, item, p.kind === 'mark' && p.removed ? p.removed.id : null, p.kind === 'quality' ? p.state.quality.pct : null, want));
  const after = bridge.itemOf(E, C, p.state), where = `${p.kind} [${tools.join(' + ')}]`;
  if (verdict.refused) return [`${where}: the rules refuse it (${verdict.rule})`]; if (verdict.unsettled) return [`${where}: the rules do not settle it (${verdict.rule})`];
  const did = partKey(p), match = verdict.results.find(r => bridge.checkerResultKey(r) === did);
  if (match) { if (bridge.itemKey(checker.after(item, match)) !== bridge.itemKey(after)) found.push(`${where}: the item afterwards differs`); }
  else if (reveal && verdict.results.some(r => r.added && r.added.unknownDesecrated)) {
    // A named modifier that the craft did not ask for: to the rules, "a desecrated modifier that nobody named". Held against what a reveal may give.
    const hidden = item.mods.find(m => m.unrevealed), added = bridge.modOf(p.added), why = p.added.id === E.DES_OTHER ? null : revealProblem(item, hidden, added);
    if (why) found.push(`${where}: the reveal gave a modifier that is ${why}`);
    if (!p.added.des) found.push(`${where}: the revealed modifier is not a desecrated one`);
  } else found.push(`${where}: a result that the rules do not list (${did})`);
  for (const problem of checker.problems(after)) found.push(`${where}: the item afterwards cannot exist (${problem.rule})`);
  return found;
}
// Differences between what the engine refuses and what the rules allow that are the planner's own choices (tests/rules-checker.test.cjs has the list).
const PLANNER_CHOICES = ['engine-refuses-allowed/essence_needs_room_on_its_side'];

const WALKS = (() => {
  const R = prng(90210 + SHIFT), bases = Object.values(E.BASES), faults = [], kinds = new Map(), usedBases = new Set(), compared = {}; let sequences = 0, steps = 0, parts = 0, refusedBoth = 0;
  const fault = text => { if (faults.length < 12) faults.push(text); else faults.count = (faults.count || 12) + 1; };
  for (let walk = 0; walk < 2600; walk++) {
    const base = pick(R, bases), itemLvl = pick(R, [12, 30, 35, 44, 50, 64, 65, 75, 82, 86]), opts = {runeSteps: R() < 0.5};
    const start = R() < 0.3 ? randomStart(E, R, base, itemLvl, {}) : null, targets = [];
    if (R() < 0.6) opts.basePrice = 5; if (start && R() < 0.7) opts.startPrice = 7;
    const types = E.baseTypesOf(base); if (types.length && R() < 0.2) opts.baseType = pick(R, types);
    // Some crafts are after a desecrated modifier, with a typed chance or without one; some after ordinary ones that a bone may give as well.
    const wanted = R() < 0.35 ? randomDesWanted(E, R, base, itemLvl) : null; if (wanted) targets.push(wanted);
    if (R() < 0.4) { const rolls = base.mods.filter(m => !m.des && !m.essOnly && !m.blood && !m.tree && m.tiers.some(t => t.ilvl <= itemLvl && t.weight > 0)); for (let k = 0; k < 2 && rolls.length; k++) { const m = pick(R, rolls), ti = m.tiers.findIndex(t => t.ilvl <= itemLvl && t.weight > 0);
      if (!targets.some(t => t.id === m.id || (t.groups || []).some(g => (m.groups || []).includes(g))) && !(start && start.mods.some(x => x.id === m.id || (x.groups || []).some(g => (m.groups || []).includes(g))))) targets.push(E.flatten(m, ti)); } }
    if (R() < 0.6) opts.desChance = pick(R, [0.05, 0.3, 0.9, 1]);
    let C; try { C = Object.assign(E.planContext(base, [], start ? start.mods : [], targets, itemLvl, start ? start.rarity : 'normal', 'practice', opts), {league: pick(R, ['challenge', 'challenge', 'standard'])}); if (opts.runeSteps) C = E.runeContext(C, () => true); } catch (e) { continue; }
    if (E.simStateError(E.craftStart(C), C.runeSteps ? E.context.itemCap(C, E.craftStart(C)) : C.cap)) continue;
    let P = E.practiceStart(C, {seed: Math.floor(R() * 2 ** 31)}); sequences++; usedBases.add(base.name);
    for (const problem of checker.problems(bridge.itemOf(E, C, P.item))) fault(`${base.name}: the starting item cannot exist (${problem.rule})`);
    for (let step = 0, len = 4 + Math.floor(R() * 14); step < len; step++) {
      // Now and then a tool that is not the one used is put to both, the engine's rules and the checker: allowed or refused, and every chance.
      if (!P.reveal && R() < 0.25) { const {tools} = E.practiceTools(C), t = pick(R, [...tools.values()]), omens = [...t.ways.keys()], a = E.practiceWay(C, P.item, t, pick(R, omens).split('+').filter(Boolean), t.kind === 'mark' && P.item.mods.length ? Math.floor(R() * P.item.mods.length) : undefined);
        if (a && a.kind !== 'reveal' && !(a.kind === 'mark' && a.modId == null)) { const r = bridge.compareAction(E, C, P.item, a), key = r.agree ? 'agree' : r.kind + '/' + (r.kind === 'engine-refuses-allowed' ? r.engineReason : r.rule || 'chances'); compared[key] = (compared[key] || 0) + 1; if (r.agree && r.engineReason) refusedBoth++;
          if (!r.agree && !PLANNER_CHOICES.includes(key)) fault(`${base.name} (level ${itemLvl}): ${key}: ${r.tools.join(' + ')} on [${P.item.mods.map(m => m.name).join('; ')}]`); } }
      const got = randomStep(C, P, R); if (!got) break; if (got.refused) { fault(`${base.name}: a step that the list calls usable was refused: ${got.refused.why}`); break; }
      steps++; const k = got.did.kind; kinds.set(k, (kinds.get(k) || 0) + 1);
      for (const p of got.did.parts) { parts++; for (const text of checkPart(C, p)) fault(`${base.name} (level ${itemLvl}): ${text}`); }
      if (E.simStateError(got.P.item, E.context.itemCap(C, got.P.item))) fault(`${base.name}: the engine itself calls the item one that cannot exist`);
      if (got.P.item.pending) fault(`${base.name}: an item was left with a modifier still owed`);
      P = got.P;
    }
  }
  return {faults, kinds, sequences, steps, parts, bases: usedBases.size, compared, refusedBoth};
})();

test('2,500 random sequences of steps over every base: every item can exist, and the independent rules accept every step', t => {
  t.diagnostic(`${WALKS.sequences} sequences, ${WALKS.steps} steps, ${WALKS.parts} single results, ${WALKS.bases} bases, ${WALKS.kinds.size} kinds of step, ${WALKS.faults.count || WALKS.faults.length} faults`);
  assert.ok(WALKS.sequences > 2400 && WALKS.steps > 18000 && WALKS.parts > 20000, `${WALKS.sequences} sequences, ${WALKS.steps} steps, ${WALKS.parts} single results`);
  assert.ok(WALKS.bases >= 60, `${WALKS.bases} bases`);
  for (const kind of ['transmute', 'augment', 'regal', 'alch', 'exalt', 'annul', 'chaos', 'essence_upgrade', 'essence_replace', 'fracture', 'flux', 'desecrate', 'reveal', 'mark', 'reforge', 'socket', 'quality', 'restart', 'rebuy'])
    assert.ok(WALKS.kinds.get(kind) > (kind === 'flux' || kind === 'quality' ? 3 : 20), `${kind}: ${WALKS.kinds.get(kind) || 0} steps`);
  assert.deepEqual(WALKS.faults, [], `${WALKS.faults.count || WALKS.faults.length} faults`);
});

test('for the tools of practice, the engine\'s rules and the independent ones agree on what can be used and on every chance', t => {
  const n = Object.values(WALKS.compared).reduce((a, b) => a + b, 0); t.diagnostic(`${JSON.stringify(WALKS.compared)}, both refuse: ${WALKS.refusedBoth}`); assert.ok(n > 4000 && WALKS.compared.agree > 0.97 * n && WALKS.refusedBoth > 1500, JSON.stringify(WALKS.compared));
  assert.deepEqual(Object.keys(WALKS.compared).filter(k => k !== 'agree' && !PLANNER_CHOICES.includes(k)), []);
});

// ---------- 3. the reveal ----------
const withBone = (C, omens, tool, seed) => { let P = E.practiceStart(C, {seed}); for (const [id, on] of [['orb:alch', []], [tool, omens]]) { const got = E.practiceDo(C, P, {tool: id, omens: on}); if (got.refused) return null; P = got.P; } return P; };
function boned(C, omens, tool = 'bone:Preserved Collarbone') { for (let seed = 1; seed < 400; seed++) { const P = withBone(C, omens, tool, seed + SHIFT); if (P && P.item.mods.some(m => m.unrevealed)) return P; } throw Error('no item with an unrevealed modifier'); }
const looks = (C, P, n, each) => { for (let k = 0; k < n; k++) each(E.practiceDo(C, Object.assign({}, P, {at: (5 + SHIFT + 15485863 * k) >>> 0}), {tool: 'reveal'})); };
const near = (seen, n, p, what) => assert.ok(Math.abs(seen - n * p) <= 4.5 * Math.sqrt(n * p * (1 - p)) + 1, `${what}: ${seen} of ${n}, expected ${(n * p).toFixed(1)}`);

test('a reveal shows three different modifiers that the bone could give, and the wanted one as often as was typed', () => {
  const ring = baseNamed('Ring'), want = ring.mods.find(m => m.des && m.type === 'suffix' && !m.faction), n = 6000;
  for (const chance of [0.05, 0.3, 1]) {
    const C = Object.assign(E.planContext(ring, [], [], [E.flatten(want, 0)], 82, 'normal', 'custom', {desChance: chance}), {league: 'challenge'}), P = boned(C, ['dex_necro']); let hits = 0;
    assert.ok(Math.abs(E.craftOutcomes(C, P.item, {kind: 'reveal', echoes: false, ledger: {}}).find(o => !o.added.unknown).p - chance) < 1e-12);
    looks(C, P, n, got => { const {offers} = got.P.reveal; assert.equal(offers.length, 3); assert.equal(new Set(offers.map(m => m.id)).size, 3);
      for (const m of offers) { assert.equal(m.type, 'suffix'); assert.ok(m.des); assert.equal(E.legalAdd({rarity: 'rare', mods: P.item.mods.filter(x => !x.unrevealed)}, m, C.cap), true); }
      if (offers.some(m => m.id === want.id)) hits++; assert.equal(got.P.reveal.basis, 'typed'); assert.equal(got.P.item, P.item, 'the item changes when one is picked');
      assert.deepEqual(plain(got.did.assumed), {typed: true, text: 'This reveal went by the chance you typed.'}); });
    near(hits, n, chance, `typed ${chance}`);
  }
});

test('with Omen of Abyssal Echoes there is a second look, and the wanted modifier is in one of the two as often as the planner counts on', () => {
  const ring = baseNamed('Ring'), want = ring.mods.find(m => m.des && m.type === 'suffix' && !m.faction), q = 0.3, n = 6000;
  const C = Object.assign(E.planContext(ring, [], [], [E.flatten(want, 0)], 82, 'normal', 'custom', {desChance: q}), {league: 'challenge'}), P = boned(C, ['dex_necro']); let hits = 0;
  const planned = E.craftOutcomes(C, P.item, {kind: 'reveal', echoes: true, ledger: {'omen:ab_echoes': 1}}).find(o => !o.added.unknown).p; assert.ok(Math.abs(planned - (1 - (1 - q) ** 2)) < 1e-12);
  for (let k = 0; k < n; k++) {
    let got = E.practiceDo(C, Object.assign({}, P, {at: (77 + SHIFT + 32452843 * k) >>> 0}), {tool: 'reveal', omens: ['ab_echoes']}); assert.equal(got.P.reveal.again, true); assert.deepEqual(plain(got.did.ledger), {'omen:ab_echoes': 1});
    // The player looks again only when the wanted one is not there, as the planner takes it.
    if (!got.P.reveal.offers.some(m => m.id === want.id)) { got = E.practiceDo(C, got.P, {again: true}); assert.equal(got.P.reveal.again, false); assert.equal(E.practiceDo(C, got.P, {again: true}).refused.code, 'no_second_look'); }
    const at = got.P.reveal.offers.findIndex(m => m.id === want.id); if (at >= 0) { hits++; const took = E.practiceDo(C, got.P, {pick: at}); assert.equal(took.P.reveal, null); assert.ok(took.P.item.mods.some(m => m.id === want.id && m.des)); assert.ok(!took.P.item.mods.some(m => m.unrevealed)); }
  }
  near(hits, n, planned, 'two looks');
  // Without the omen there is one look.
  const one = E.practiceDo(C, P, {tool: 'reveal'}); assert.equal(one.P.reveal.again, false); assert.deepEqual(plain(one.did.ledger), {});
});

test('several wanted modifiers that a bone may give: each is offered as often as the planner counts on for it', () => {
  const ring = baseNamed('Ring'), pre = ring.mods.filter(m => m.type === 'prefix' && !m.des && !m.essOnly && !m.blood && !m.tree && m.tiers[0].weight > 0 && m.tiers[0].ilvl <= 82), n = 8000;
  const [a, b] = [pre[0], pre.find(m => !m.groups.some(g => pre[0].groups.includes(g)))];
  const C = Object.assign(E.planContext(ring, [], [], [E.flatten(a, 0), E.flatten(b, 0)], 82, 'normal', 'custom', {desChance: 0.5}), {league: 'challenge'}); assert.equal(E.boneCandidates(C).length, 2);
  // An item with neither of them on it, and a hidden prefix.
  let P = null; for (let seed = 1; seed < 500 && !P; seed++) { const x = withBone(C, ['sin_necro'], 'bone:Preserved Collarbone', seed + SHIFT); if (x && x.item.mods.some(m => m.unrevealed) && !x.item.mods.some(m => [a, b].some(w => w.id === m.id || m.groups.some(g => w.groups.includes(g))))) P = x; }
  const planned = id => E.craftOutcomes(C, P.item, {kind: 'reveal', echoes: false, ledger: {}, want: id}).find(o => !o.added.unknown).p, hits = {[a.id]: 0, [b.id]: 0};
  assert.ok(planned(a.id) > 0 && planned(b.id) > 0 && Math.max(planned(a.id), planned(b.id)) === 0.5);
  looks(C, P, n, got => { for (const m of got.P.reveal.offers) if (m.id in hits) { hits[m.id]++; assert.equal(m.ti, 0); assert.ok(m.des); } });
  near(hits[a.id], n, planned(a.id), 'the first'); near(hits[b.id], n, planned(b.id), 'the second');
});

// Issue 45. A reveal has three offers. Four wanted prefixes at a typed chance of 100% were each "certain" to the plan and to the odds that practice shows before the reveal, and the
// draw offered each of them in three reveals of four: the plan had no step for the reveal that came up without its mod. Now there is one set of chances (craft-engine.js, revealChances):
// those of the mods that can come on the item add up to three at most, and the rules, the search, the odds and the draw all go by it.
test('more wanted modifiers than a reveal has offers: the rules, the search, the odds that practice shows and what it draws go by the same chances, and they fit into three offers', () => {
  const ring = baseNamed('Ring'), four = ['5058', '5727', '5042', '5043'].map(id => ring.mods.find(m => m.id === id)), n = 4000, X = E.context; assert.ok(four.every(m => m && m.type === 'prefix' && !m.des));
  // [how many of them are wanted, the typed chance, which of them is on the item already]
  for (const [count, typed, have] of [[4, 1, []], [4, 0.9, []], [4, 0.75, []], [4, 0.5, []], [3, 1, []], [4, 1, ['5043']], [4, 1, ['5043', '5727']]]) {
    const wanted = four.slice(0, count).map(m => E.flatten(m, 0)), C = Object.assign(E.planContext(ring, [], [], wanted, 82, 'normal', 'custom', {desChance: typed, atLeast: 1, leftovers: true}), {league: 'challenge'}), what = `${count} wanted, typed ${typed}, ${have.length} of them on the item`;
    const P = E.practiceStart(C, {seed: 3 + SHIFT, item: {rarity: 'rare', mods: [...have.map(id => ({id, side: 'prefix', ti: 0})), {unrevealed: true, side: 'prefix'}]}}), open = wanted.filter(t => !have.includes(t.id));
    // What three offers can hold: each one's share of the typed chance, all cut by the same factor where they add up to more than three.
    const raw = open.map(t => typed * X.boneShare(C, t).share), sum = raw.reduce((a, b) => a + b, 0), due = new Map(open.map((t, k) => [t.id, raw[k] * Math.min(1, 3 / sum)])); assert.ok([...due.values()].reduce((a, b) => a + b, 0) <= 3 + 1e-12, what);
    if (typed === 1 && open.length === 4) assert.deepEqual([...due.values()], [0.75, 0.75, 0.75, 0.75]); if (open.length <= 3) assert.deepEqual([...due.values()], raw, `${what}: nothing is cut where three offers hold them all`);
    const M = E.solverModel(C), s = E.solverPosition(M, P.item), odds = E.practiceOdds(C, P, {tool: 'reveal'}).adds, twice = E.practiceOdds(C, P, {tool: 'reveal', omens: ['ab_echoes']}).adds;
    for (const t of open) {
      const p = due.get(t.id), rules = echoes => E.craftOutcomes(C, P.item, {kind: 'reveal', echoes, ledger: echoes ? {'omen:ab_echoes': 1} : {}, want: t.id}), search = echoes => E.solverOutcomes(M, s, {kind: 'reveal', echoes, ledger: {}, want: t.id});
      for (const echoes of [false, true]) {
        const q = echoes ? 1 - (1 - p) * (1 - p) : p, hit = rules(echoes).find(o => !o.added.unknown), miss = rules(echoes).find(o => o.added.unknown), found = search(echoes), got = found.find(o => /^reveals (?!a desecrated modifier that was not asked for)/.test(o[2])), lost = found.find(o => /not asked for/.test(o[2]));
        assert.ok(Math.abs(hit.p - q) < 1e-12, `${what}, ${t.name}: the rules have ${hit.p}, due ${q}`); assert.ok(Math.abs(got[0] - hit.p) < 1e-12, `${what}: the search has ${got[0]}, the rules ${hit.p}`);
        // Where it can fail to come, both have the result that it did not, with the rest of the chance. Where it is certain, neither has.
        assert.equal(!!miss, q < 1, what); assert.equal(!!lost, q < 1, what); if (miss) assert.ok(Math.abs(miss.p - (1 - q)) < 1e-12 && Math.abs(lost[0] - (1 - q)) < 1e-12, what);
        const shown = (echoes ? twice : odds).find(x => x.name === t.name); assert.ok(shown && Math.abs(shown.chance - q) < 1e-12, `${what}: practice shows ${shown && shown.chance} for ${t.name}, due ${q}`);
      }
    }
    assert.equal(odds.length, open.length, what);
    // The draw: three different mods each time, each wanted one as often as was said, and one that is said to be certain every single time.
    const seen = new Map(open.map(t => [t.id, 0])); let most = 0;
    for (let k = 0; k < n; k++) { const {offers} = E.practiceDo(C, Object.assign({}, P, {at: (11 + SHIFT + 15485863 * k) >>> 0}), {tool: 'reveal'}).P.reveal, ids = offers.map(m => m.id); assert.equal(new Set(ids).size, 3, what);
      let mine = 0; for (const id of ids) if (seen.has(id)) { seen.set(id, seen.get(id) + 1); mine++; } most = Math.max(most, mine); assert.ok(!ids.some(id => have.includes(id)), `${what}: one that is on the item was offered`); }
    for (const t of open) { const p = due.get(t.id); if (p === 1) assert.equal(seen.get(t.id), n, `${what}: ${t.name} is said to be certain`); else near(seen.get(t.id), n, p, `${what}, ${t.name}`); }
    assert.ok(most <= 3);
  }
});

test('without a typed chance: a wanted ordinary modifier is offered as often as the planner\'s yardstick says, and the rest is drawn by weight', () => {
  const ring = baseNamed('Ring'), life = modNamed(ring, '+# to maximum Life'), n = 12000;
  const C = Object.assign(E.planContext(ring, [], [], [E.flatten(life, 2)], 82, 'normal', 'custom', {}), {league: 'challenge'}); let P = null;
  for (let seed = 1; seed < 500 && !P; seed++) { const x = withBone(C, ['sin_necro'], 'bone:Preserved Collarbone', seed + SHIFT); if (x && x.item.mods.some(m => m.unrevealed) && !x.item.mods.some(m => m.id === life.id || m.groups.some(g => life.groups.includes(g)))) P = x; }
  const yard = E.context.boneYardstick(C, C.targets[0], 0).chance, counts = new Map(); let hits = 0; assert.ok(yard > 0.01 && yard < 0.5);
  looks(C, P, n, got => { assert.equal(got.P.reveal.basis, 'weights'); assert.equal(got.did.assumed.typed, false); assert.match(got.did.assumed.text, /^Nobody knows what a reveal offers\./); for (const m of got.P.reveal.offers) { counts.set(m.id, (counts.get(m.id) || 0) + 1); if (m.id === life.id) { hits++; assert.ok(m.ti <= 2 && m.des); } } });
  near(hits, n, yard, 'the yardstick');
  // The others: every modifier of the side that can come is offered, and one that only bones give about as often as an average ordinary one.
  const rest = {rarity: 'rare', mods: P.item.mods.filter(m => !m.unrevealed)}, could = ring.mods.filter(m => m.type === 'prefix' && m.id !== life.id && !m.essOnly && !m.blood && !m.tree && m.tiers.some(t => t.ilvl <= 82 && (m.des || t.weight > 0)) && E.legalAdd(rest, E.sMod(m, 0, m.des ? undefined : {des: true}), C.cap));
  assert.deepEqual(plain(could.filter(m => !counts.has(m.id)).map(m => m.name)), []); assert.deepEqual([...counts.keys()].filter(id => id !== life.id && !could.some(m => m.id === id)), []);
  const share = list => list.reduce((s, m) => s + counts.get(m.id), 0) / list.length, only = could.filter(m => m.des), ordinary = could.filter(m => !m.des);
  assert.ok(only.length > 3 && ordinary.length > 5); assert.ok(Math.abs(share(only) / share(ordinary) - 1) < 0.2, `${share(only).toFixed(1)} against ${share(ordinary).toFixed(1)}`);
  // Among the ordinary ones, by weight: the heaviest is offered more often than the lightest.
  const weight = m => m.tiers.reduce((s, t) => s + (t.ilvl <= 82 ? t.weight : 0), 0), sorted = ordinary.slice().sort((x, y) => weight(y) - weight(x)); assert.ok(weight(sorted[0]) > 2 * weight(sorted[sorted.length - 1]));
  assert.ok(counts.get(sorted[0].id) > 1.5 * counts.get(sorted[sorted.length - 1].id));
});

test('a lich omen: one of the three is of its lord; an Ancient bone: nothing below its level', () => {
  const ring = baseNamed('Ring'), C = CRAFTS['a bare ring'];
  for (const [omen, lord] of [['om_liege', 'Amanamu'], ['om_sovereign', 'Ulaman'], ['om_blackblood', 'Kurgal']]) {
    const P = boned(C, ['dex_necro', omen]); assert.equal(P.item.mods.find(m => m.unrevealed).lord, lord); let all = 0;
    looks(C, P, 300, got => { const {offers} = got.P.reveal; assert.ok(offers.length >= 1); assert.ok(offers.some(m => m.faction === lord), lord); all++; });
    assert.equal(all, 300);
  }
  const P = boned(C, ['sin_necro'], 'bone:Ancient Collarbone'); assert.equal(P.item.mods.find(m => m.unrevealed).minLvl, 40);
  looks(C, P, 500, got => { for (const m of got.P.reveal.offers) { const raw = ring.mods.find(x => x.id === m.id), level = raw.tiers[m.ti].ilvl; assert.ok(level >= 40 || !raw.des && !raw.tiers.some(t => t.ilvl >= 40 && t.ilvl <= 82 && t.weight > 0), `${m.name}: level ${level}`); } });
  // While three are on offer nothing else can be done, and the list says why.
  const open = E.practiceDo(C, P, {tool: 'reveal'}).P, acts = E.practiceActions(C, open); assert.equal(acts.reveal.offers.length, 3); assert.ok(acts.tools.every(t => !t.can && t.why === E.PRACTICE_WHY.reveal_open));
  assert.equal(E.practiceDo(C, open, {tool: 'orb:exalt'}).refused.code, 'reveal_open'); assert.equal(E.practiceDo(C, open, {pick: 7}).refused.code, 'no_such_offer'); assert.equal(E.practiceOmen(C, open, 'sin_exalt').refused.code, 'reveal_open');
});

// Issue 47. A lich omen "guarantees" a mod of its lord. Practice took the omen where no mod of that lord can come at all (Kurgal has no prefix on a wand; a ring below level 65 takes none of
// the three lords' mods; a wand's one prefix of Amanamu is kept off by the Spell Damage that is on nearly every wand), used it up, and showed three other mods. What the game does there
// nobody knows: the bone is refused with the reason, and nothing is spent.
test('a lich omen where none of its lord\'s mods can come on that side: the bone is refused with the reason, nothing is used up, and the rules and the checker agree', () => {
  const made = (name, level, mods, opts) => { const base = baseNamed(name), id = Object.keys(E.BASES).find(k => E.BASES[k] === base), {C, vals} = E.practiceCraft(Object.assign({base: id, itemLevel: level, item: {rarity: 'rare', runes: [], mods}}, opts || {})); return {base, C, P: E.practiceStart(C, {seed: 1 + SHIFT, vals})}; };
  const use = (x, omens, bone) => E.practiceDo(x.C, x.P, {tool: 'bone:' + bone, omens}), lordOf = {om_liege: 'Amanamu', om_sovereign: 'Ulaman', om_blackblood: 'Kurgal'};
  const refused = (x, omens, bone, what) => { const got = use(x, omens, bone), lord = lordOf[omens.find(o => lordOf[o])]; assert.ok(got.refused, `${what}: it was taken`); assert.equal(got.refused.code, 'no_modifier_of_that_lord', what);
    assert.equal(got.refused.why, `The omen promises a mod of ${lord}, and no mod of ${lord} can come on that side of this item. Nobody knows what the game does then, so practice leaves that out. Switch the omen off, or use the other side.`);
    assert.equal(got.P, x.P, 'the session is as it was'); assert.deepEqual(plain(E.practiceView(x.C, got.P).spent.counts), []);
    // The list says so before the click, with the omens switched on; and the omens stay on.
    let P = x.P; for (const o of omens) P = E.practiceOmen(x.C, P, o, true).P; const tool = E.practiceActions(x.C, P).tools.find(t => t.id === 'bone:' + bone); assert.equal(tool.can, false, what); assert.equal(tool.why, got.refused.why);
    const again = E.practiceDo(x.C, P, {tool: 'bone:' + bone}); assert.ok(again.refused); assert.deepEqual(plain(again.P.omens), plain(P.omens)); };
  const taken = (x, omens, bone, lord, what) => { const got = use(x, omens, bone); assert.equal(got.refused, undefined, `${what}: ${got.refused && got.refused.why}`); assert.equal(got.P.item.mods.find(m => m.unrevealed).lord, lord);
    // Then one of the three is of that lord, every time.
    looks(x.C, got.P, 100, look => assert.ok(look.P.reveal.offers.some(m => m.faction === lord), `${what}: a reveal without a mod of ${lord}`)); };
  // A wand: Kurgal has no prefix on it. Amanamu has one.
  const wand = baseNamed('Wand'), suffix = wand.mods.find(m => !m.des && !m.essOnly && m.type === 'suffix' && m.tiers[0].ilvl <= 82), bare = made('Wand', 82, [{id: suffix.id, side: 'suffix', ti: 0}]);
  assert.equal(wand.mods.filter(m => m.des && m.faction === 'Kurgal' && m.type === 'prefix').length, 0); refused(bare, ['sin_necro', 'om_blackblood'], 'Preserved Jawbone', 'a wand, Kurgal, prefix');
  taken(bare, ['sin_necro', 'om_liege'], 'Preserved Jawbone', 'Amanamu', 'a wand, Amanamu, prefix'); taken(bare, ['dex_necro', 'om_blackblood'], 'Preserved Jawbone', 'Kurgal', 'a wand, Kurgal, suffix');
  // A ring: every mod of the three lords is of level 65. An item of level 64 takes none of them, one of level 65 does.
  const ring = baseNamed('Ring'), life = modNamed(ring, '+# to maximum Life'); assert.ok(ring.mods.filter(m => m.des && m.faction).every(m => m.tiers.every(t => t.ilvl === 65)));
  for (const [omen, lord] of Object.entries(lordOf)) { refused(made('Ring', 64, [{id: life.id, side: 'prefix', ti: 5}]), ['sin_necro', omen], 'Preserved Collarbone', `a ring of level 64, ${lord}`); taken(made('Ring', 65, [{id: life.id, side: 'prefix', ti: 5}]), ['sin_necro', omen], 'Preserved Collarbone', lord, `a ring of level 65, ${lord}`); }
  // A mod on the item that keeps the last one out: Amanamu's one prefix on a wand is of the kind of "more Spell Damage".
  const own = wand.mods.filter(m => m.des && m.faction === 'Amanamu' && m.type === 'prefix'), block = wand.mods.find(m => !m.des && !m.essOnly && m.type === 'prefix' && m.groups.some(g => own[0].groups.includes(g)) && m.tiers.some(t => t.weight > 0)); assert.equal(own.length, 1); assert.ok(block, 'a prefix of its kind');
  const blocked = made('Wand', 82, [{id: block.id, side: 'prefix', ti: block.tiers.length - 1}]); refused(blocked, ['sin_necro', 'om_liege'], 'Preserved Jawbone', 'a wand with a prefix of the kind of Amanamu\'s only one');
  // The same omen on the bone that takes the place of the Mark of the Abyssal Lord, where the Mark is a prefix.
  const markOf = side => wand.mods.find(m => m.type === side && !m.des && (m.ess || []).some(e => e.n === 'Essence of the Abyss')), marked = made('Wand', 82, [{id: markOf('prefix').id, side: 'prefix', ti: 0, crafted: true}]); refused(marked, ['om_blackblood'], 'Preserved Jawbone', 'the Mark as a prefix, Kurgal');
  // A craft that is after that prefix of Amanamu, with the Spell Damage on the wand to remove: the bone is taken, for a plan may take the Spell Damage off before the reveal.
  const C = Object.assign(E.planContext(wand, [], [E.flatten(block, block.tiers.length - 1)], [E.flatten(own[0], 0)], 82, 'rare', 'finish', {desChance: 0.3, startPrice: 5}), {league: 'challenge'}), st = E.craftStart(C);
  const bone = E.craftMenu(C).find(a => a.kind === 'desecrate' && a.side === 'prefix' && a.lord === 'Amanamu' && a.grade === 'Preserved'); assert.equal(E.craftRefusal(C, st, bone), null);
  // The rules and the independent statement of them say the same of each of these.
  for (const [x, a] of [[bare, {side: 'prefix', lord: 'Kurgal'}], [bare, {side: 'prefix', lord: 'Amanamu'}], [blocked, {side: 'prefix', lord: 'Amanamu'}], [marked, {side: 'mark', lord: 'Kurgal'}], [{C, P: {item: st}}, {side: 'prefix', lord: 'Amanamu'}]]) {
    const omen = Object.keys(lordOf).find(o => lordOf[o] === a.lord), action = {kind: 'desecrate', bone: 'Preserved Jawbone', grade: 'Preserved', side: a.side, lord: a.lord, ledger: Object.assign({'bone:Preserved Jawbone': 1, ['omen:' + omen]: 1}, a.side === 'mark' ? {} : {'omen:sin_necro': 1})};
    const c = bridge.compareAction(E, x.C, x.P.item, action); assert.ok(c.agree, JSON.stringify(c)); }
});

test('what a Bloodmark turns into goes by the chance that was typed, or by equal chances, and the result says which', () => {
  const blood = baseNamed('Ring').mods.filter(m => m.blood), n = 4000;
  for (const [name, typed] of [['a ring for a Bloodforged modifier', true], ['a bare ring', false]]) {
    const C = CRAFTS[name]; let P = null;
    // A Rare ring with a Bloodmark of Rithva in place of a suffix, and nothing fractured.
    for (let seed = 1; seed < 300 && !P; seed++) { let X = E.practiceDo(C, E.practiceStart(C, {seed: seed + SHIFT}), {tool: 'orb:alch'}).P; const at = X.item.mods.findIndex(m => m.type === 'suffix'), got = at < 0 ? null : E.practiceDo(C, X, {tool: 'mark:Bloodvial of Rithva', mod: at}); if (got && !got.refused) P = got.P; }
    assert.ok(P.item.mods.some(m => m.mark === 'blood')); const a = {kind: 'reforge', ledger: {}}, chances = new Map(E.craftOutcomes(C, P.item, a).map(o => [o.added.id, o.p])), counts = new Map();
    for (let k = 0; k < n; k++) { const got = E.practiceDo(C, Object.assign({}, P, {at: (3 + SHIFT + 49979687 * k) >>> 0}), {tool: 'reforge'}), came = got.P.item.mods.find(m => blood.some(b => b.id === m.id));
      assert.ok(came && came.fractured); counts.set(came.id, (counts.get(came.id) || 0) + 1); assert.equal(got.did.assumed.typed, typed); assert.match(got.did.assumed.text, typed ? /went by the chance you typed/ : /^Nobody knows the odds of a Bloodvial\./); }
    assert.ok(chiZ(counts, chances, n) < 5); assert.equal(counts.size, chances.size);
    // With a typed chance the wanted one comes that often; without one every mod of the vial that can come is as likely as the next.
    if (typed) { const want = C.targets.find(t => t.blood); near(counts.get(want.id) || 0, n, 0.4, 'the typed chance'); } else for (const p of chances.values()) assert.ok(Math.abs(p - 1 / chances.size) < 1e-12);
  }
  // Any other step rests on no such odds.
  const C = CRAFTS['a bare ring']; assert.equal(E.practiceDo(C, E.practiceStart(C, {seed: 1}), {tool: 'orb:alch'}).did.assumed, null);
});

// ---------- 4. a session ----------
test('a session is plain data: nothing is changed in place, it survives a round trip, and the same luck gives the same craft', () => {
  const R = prng(1234 + SHIFT); let compared = 0;
  for (const [name, C] of Object.entries(CRAFTS)) {
    let P = freeze(E.practiceStart(C, {seed: 99})), trail = [P]; const asks = [];
    for (let step = 0; step < 40; step++) {
      const was = JSON.stringify(P), got = randomStep(C, P, R); if (!got) break; assert.equal(JSON.stringify(P), was, `${name}: the session that went in was changed`); if (got.refused) continue;
      // (Switching an omen is a step of its own in the walk: what was asked is what the step itself took.)
      asks.push([got.before.omens.map(o => o.slice(5)), got.ask]); P = freeze(got.P); trail.push(P);
      assert.deepEqual(plain(P), plain(structuredClone(P)), name); compared++;
    }
    // The same seed and the same steps: the same items, numbers and all. Another seed: another craft.
    const replay = seed => { let Q = E.practiceStart(C, {seed}); const items = [Q.item]; for (const [omens, ask] of asks) { for (const o of Q.omens) Q = E.practiceOmen(C, Q, o, false).P; for (const o of omens) Q = E.practiceOmen(C, Q, o, true).P; const got = E.practiceDo(C, Q, ask); if (got.refused) break; Q = got.P; items.push(Q.item); } return items; };
    assert.deepEqual(plain(replay(99)), plain(trail.map(x => x.item)), `${name}: the same luck again`);
    if (asks.length > 5 && name !== 'a ring by value (catalysts)') assert.notDeepEqual(plain(replay(100)), plain(trail.map(x => x.item)), `${name}: other luck`);
    // Reset: back at the start, with the same luck to come; with a seed, other luck.
    const again = E.practiceReset(C, P); assert.deepEqual(plain(again.item), plain(trail[0].item)); assert.equal(again.at, trail[0].at); assert.equal(again.steps, 0); assert.deepEqual(plain(again.spent), {}); assert.deepEqual(plain(again.omens), []);
    assert.notEqual(E.practiceReset(C, P, {seed: 12345}).at, again.at); assert.deepEqual(plain(E.practiceReset(C, P, {seed: 12345}).item), plain(trail[0].item));
  }
  assert.ok(compared > 300);
});

test('undo goes back one step at a time: the item, the omens, what was spent and the luck, so the same step again gives the same result', () => {
  const R = prng(4321 + SHIFT), C = CRAFTS['a ring for a lord\'s desecrated modifier']; let P = E.practiceStart(C, {seed: 5}); const trail = [P];
  assert.equal(E.practiceUndo(P).refused.code, 'nothing_to_undo');
  for (let step = 0; step < 30; step++) { const got = randomStep(C, P, R); if (!got || got.refused) continue; if (got.before !== P) trail[trail.length - 1] = got.before; P = got.P; trail.push(P); }
  assert.ok(trail.length > 20);
  // Back to the start, one step at a time.
  let Q = P; for (let k = trail.length - 2; k >= 0; k--) { Q = E.practiceUndo(Q).P; for (const f of ['item', 'reveal', 'spent', 'steps', 'at']) assert.deepEqual(plain(Q[f]), plain(trail[k][f]), `${f} after undo`); }
  assert.equal(Q.undone, trail.length - 1); assert.equal(E.practiceView(C, Q).canUndo, false);
  // The same step again after an undo: the same result.
  let X = E.practiceStart(C, {seed: 11}); const first = E.practiceDo(C, X, {tool: 'orb:alch'}), back = E.practiceUndo(first.P).P, second = E.practiceDo(C, back, {tool: 'orb:alch'});
  assert.deepEqual(plain(second.P.item), plain(first.P.item)); assert.deepEqual(plain(back.item), plain(X.item)); assert.deepEqual(plain(back.spent), {});
});

test('omens are switched on as in the game, are used up by the step they act on, and only go together as the rules know them', () => {
  const C = CRAFTS['a bare ring']; let P = E.practiceStart(C, {seed: 3}); P = E.practiceDo(C, P, {tool: 'orb:alch'}).P; P = E.practiceDo(C, P, {tool: 'orb:annul'}).P;
  const names = P => plain(E.practiceActions(C, P).omens.filter(o => o.on).map(o => o.name));
  // Two for one orb that the rules never use together: the second switches the first off.
  let got = E.practiceOmen(C, P, 'sin_exalt'); assert.deepEqual(names(got.P), ['Omen of Sinistral Exaltation']);
  got = E.practiceOmen(C, got.P, 'dex_exalt'); assert.deepEqual(names(got.P), ['Omen of Dextral Exaltation']); assert.deepEqual(plain(got.off), ['Omen of Sinistral Exaltation']);
  // Two that go together stay together, and one for another orb is not touched by the step.
  got = E.practiceOmen(C, got.P, 'greater_exalt'); got = E.practiceOmen(C, got.P, 'whittle'); assert.deepEqual(names(got.P).sort(), ['Omen of Dextral Exaltation', 'Omen of Greater Exaltation', 'Omen of Whittling']);
  const row = E.practiceActions(C, got.P).tools.find(t => t.id === 'orb:exalt'); assert.deepEqual(plain(row.omens).sort(), ['Omen of Dextral Exaltation', 'Omen of Greater Exaltation']);
  assert.equal(row.price, 1 + 2 + 2, 'the orb and both omens');
  const done = E.practiceDo(C, got.P, {tool: 'orb:exalt'});
  if (done.refused) assert.match(done.refused.why, /two free suffix slots/); else { assert.deepEqual(names(done.P), ['Omen of Whittling']); assert.deepEqual(plain(done.did.ledger), {'orb:exalt': 1, 'omen:dex_exalt': 1, 'omen:greater_exalt': 1}); assert.equal(done.did.cost, 5); assert.ok(done.did.parts.every(p => p.added.type === 'suffix')); }
  // A step that is refused uses nothing up.
  const full = E.practiceOmen(C, E.practiceOmen(C, P, 'greater_exalt').P, 'sin_exalt').P; let Q = full; for (let k = 0; k < 6; k++) { const r = E.practiceDo(C, Q, {tool: 'orb:exalt', omens: ['sin_exalt']}); if (r.refused) break; Q = r.P; }
  const no = E.practiceDo(C, Q, {tool: 'orb:exalt', omens: ['sin_exalt']}); assert.ok(no.refused); assert.equal(no.P, Q);
  // Every pair of omens of every craft: on together only where some tool has an action with both.
  let pairs = 0; for (const X of Object.values(CRAFTS)) { const {tools, omens, apart} = E.practiceTools(X); for (const a of omens) for (const b of omens) { if (a >= b) continue; pairs++;
    const together = [...tools.values()].some(t => [...t.ways.keys()].some(k => k.split('+').includes(a) && k.split('+').includes(b))), share = [...tools.values()].some(t => t.omens.includes(a) && t.omens.includes(b));
    assert.equal(apart.get(a).has(b), share && !together, `${a} and ${b}`); let S = E.practiceOmen(X, E.practiceOmen(X, E.practiceStart(X, {seed: 1}), a).P, b).P; assert.equal(S.omens.includes(a), !(share && !together)); } }
  assert.ok(pairs > 500);
  // Whatever is switched on, no tool is ever left without an action for it.
  const R = prng(88 + SHIFT); for (const X of Object.values(CRAFTS)) { let S = E.practiceStart(X, {seed: 2}); for (let k = 0; k < 60; k++) { S = E.practiceOmen(X, S, pick(R, E.practiceActions(X, S).omens).key).P; assert.ok(!E.practiceActions(X, S).tools.some(t => t.why === E.PRACTICE_WHY.omens_apart)); } }
});

test('what was spent is counted by the craft\'s prices, and a tool without a price is named and not counted', () => {
  const C = CRAFTS['a bare ring']; let P = E.practiceStart(C, {seed: 8}); const seen = {};
  for (const ask of [{tool: 'orb:alch'}, {tool: 'orb:annul', omens: ['sin_annul']}, {tool: 'orb:chaos'}, {tool: 'orb:chaos'}, {tool: 'cat:Neural Catalyst'}]) { const got = E.practiceDo(C, P, ask); if (!got.refused) { P = got.P; for (const k in got.did.ledger) seen[k] = (seen[k] || 0) + got.did.ledger[k]; } }
  const spent = E.practiceView(C, P).spent; assert.deepEqual(plain(P.spent), seen);
  assert.equal(spent.cost, spent.counts.reduce((n, c) => n + (c.cost || 0), 0)); assert.ok(spent.counts.find(c => c.name === 'Chaos Orb').count === 2 && spent.counts.find(c => c.name === 'Chaos Orb').cost === 24);
  // (No price list has Neural Catalyst here: it is in the counts with no price, named, and not in the cost.)
  assert.equal(E.priceSource('Neural Catalyst'), 'guess'); const row = E.practiceActions(C, E.practiceStart(C, {seed: 8})).tools.find(t => t.id === 'cat:Neural Catalyst'); assert.deepEqual(plain(row.unpriced), ['Neural Catalyst']); assert.equal(row.price, 0); assert.equal(row.count, 20);
  assert.equal(seen['cat:Neural Catalyst'], 20); assert.deepEqual(plain(spent.unpriced), ['Neural Catalyst']); assert.equal(spent.counts.find(c => c.name === 'Neural Catalyst').cost, null);
  // (With quality on the item nothing else can be used, so the fresh base is taken a step earlier.)
  P = E.practiceUndo(P).P;
  // Starting over is a step with the price of a fresh base; without that price the list says what to do.
  const over = E.practiceDo(C, P, {tool: 'base:new'}); assert.equal(over.did.cost, 5); assert.equal(over.P.item.rarity, 'normal'); assert.deepEqual(plain(over.P.item.mods), []);
  const bare = Object.assign(E.planContext(baseNamed('Ring'), [], [], [], 82, 'normal', 'custom', {}), {league: 'challenge'}); assert.equal(E.practiceActions(bare, E.practiceStart(bare, {seed: 1})).tools.find(t => t.id === 'base:new'), undefined);
});

test('the odds of a step, for those who want to see them before they click, are those of craftOutcomes for this very item', () => {
  const C = CRAFTS['a ring with a goal'], [life, fire] = C.targets; let P = E.practiceDo(C, E.practiceStart(C, {seed: 21}), {tool: 'orb:alch'}).P; P = E.practiceDo(C, P, {tool: 'orb:annul'}).P; P = E.practiceDo(C, P, {tool: 'orb:annul'}).P;
  for (const k of [0, 1]) if (P.item.mods.some(m => E.simSatisfies(m, C.targets[k]))) P = E.practiceDo(C, P, {tool: 'base:new'}).P;
  if (P.item.rarity === 'normal') { P = E.practiceDo(C, P, {tool: 'orb:alch'}).P; P = E.practiceDo(C, P, {tool: 'orb:annul'}).P; }
  // An Exalted Orb with the suffix omen: the chance to bring Fire Resistance at the wanted tier or a better one, summed over the results that do.
  const ask = {tool: 'orb:exalt', omens: ['dex_exalt']}, odds = E.practiceOdds(C, P, ask), a = E.practiceWay(C, P.item, E.practiceTools(C).tools.get('orb:exalt'), ['omen:dex_exalt']);
  const sum = t => E.craftOutcomes(C, P.item, a).reduce((n, o) => n + (E.simSatisfies(o.added, t) ? o.p : 0), 0);
  if (odds.refused) assert.match(odds.refused.why, /free slot|nothing is left/); else { assert.deepEqual(plain(odds.adds), sum(fire) > 0 ? [{name: fire.name, chance: sum(fire)}] : []); assert.ok(!odds.adds.some(x => x.name === life.name), 'Life is a prefix'); assert.deepEqual(plain(odds.removes), []); }
  // A Chaos Orb takes one of the mods that can go, each as likely as the next; a Fracturing Orb locks one of four.
  const chaos = E.practiceOdds(C, P, {tool: 'orb:chaos'}); assert.equal(chaos.removes.length, P.item.mods.length); assert.ok(chaos.removes.every(r => Math.abs(r.chance - 1 / P.item.mods.length) < 1e-12)); assert.ok(chaos.adds.length >= 1);
  let Q = P; while (Q.item.mods.length < 4) { const got = E.practiceDo(C, Q, {tool: 'orb:exalt'}); if (got.refused) break; Q = got.P; }
  const lock = E.practiceOdds(C, Q, {tool: 'orb:fracture'}); assert.equal(lock.locks.length, Q.item.mods.length); assert.ok(Math.abs(lock.locks.reduce((n, x) => n + x.chance, 0) - 1) < 1e-12);
  // A step that adds several mods at once has too many results to list; one that can't be used says why.
  assert.equal(E.practiceOdds(C, E.practiceStart(C, {seed: 1}), {tool: 'orb:alch'}), null); assert.match(E.practiceOdds(C, E.practiceStart(C, {seed: 1}), {tool: 'orb:exalt'}).refused.why, /^This needs a Rare item/);
  // A reveal: the chance that one look offers the wanted mod; with the omen, that one of two looks does.
  const D = CRAFTS['a ring for a lord\'s desecrated modifier'], want = D.desTargets[0], B = boned(D, [want.type === 'prefix' ? 'sin_necro' : 'dex_necro']);
  assert.deepEqual(plain(E.practiceOdds(D, B, {tool: 'reveal'}).adds), [{name: want.name, chance: 0.3}]); assert.ok(Math.abs(E.practiceOdds(D, B, {tool: 'reveal', omens: ['ab_echoes']}).adds[0].chance - 0.51) < 1e-12);
  // The list says which omens go with a tool.
  assert.deepEqual(plain(E.practiceActions(C, P).tools.find(t => t.id === 'orb:exalt').takes).sort(), ['Omen of Dextral Exaltation', 'Omen of Greater Exaltation', 'Omen of Sinistral Exaltation']);
});

// ---------- 5. words and speed ----------
test('every refusal of the rules has a sentence of its own, and no code reaches the player', () => {
  const src = fs.readFileSync(path.join(__dirname, '../renderer/craft-engine.js'), 'utf8'), rules = src.slice(src.indexOf('function craftSpec('), src.indexOf('function craftRollPool('));
  const codes = new Set(Object.keys(vm.runInContext('CRAFT_REFUSAL_TEXT', E.context))); for (const m of rules.matchAll(/"([a-z]+(?:_[a-z]+)+)"/g)) if (!/^(essence_upgrade|essence_replace)$/.test(m[1])) codes.add(m[1]);
  assert.ok(codes.size >= 55, `${codes.size} codes`);
  for (const code of codes) { assert.equal(typeof E.PRACTICE_WHY[code], 'string', `no sentence for ${code}`); assert.notEqual(E.PRACTICE_WHY[code], E.PRACTICE_WHY.no_way, code); }
  const fine = (text, what) => { assert.ok(/^[A-Z“].*[.!]$/.test(text), `${what}: ${text}`); assert.ok(text.length <= 190, `${what}: too long`); assert.ok(!/[a-z]_[a-z]/.test(text), `${what}: a code in “${text}”`); assert.ok(!/\b(modifier|affix|undefined|null|NaN)\b/i.test(text), `${what}: “${text}”`); };
  for (const [code, text] of Object.entries(E.PRACTICE_WHY)) fine(text, code);
  assert.equal(E.practiceWhy('a_code_nobody_knows'), E.PRACTICE_WHY.no_way);
  for (const [code, text] of Object.entries(E.PRACTICE_UNSURE)) { assert.ok(/^[a-z].*\.$/.test(text) && text.length <= 200 && !/\bmodifier\b/.test(text), `${code}: ${text}`); }
  for (const text of [...Object.values(E.PRACTICE_OUTSIDE), ...Object.values(E.PRACTICE_OPEN)]) fine(text, 'plan');
  // On the walks: every tool that can't be used says why, in a sentence; and the sentences with numbers in them read right.
  const R = prng(606 + SHIFT), said = new Set(); for (const C of Object.values(CRAFTS)) { let P = E.practiceStart(C, {seed: 4}); for (let k = 0; k < 40; k++) {
    for (const t of E.practiceActions(C, P).tools) { if (t.can) { assert.equal(t.why, undefined); for (const u of t.unsure) assert.ok(Object.values(E.PRACTICE_UNSURE).includes(u)); } else { fine(t.why, t.name); said.add(t.why); } for (const m of t.mods || []) if (!m.can) fine(m.why, t.name); }
    const got = randomStep(C, P, R); if (!got) break; if (!got.refused) { P = got.P; assert.ok(/^[A-Z“].*\.$/.test(got.did.text), got.did.text); } } }
  assert.ok(said.size >= 25, `${said.size} different sentences`);
  assert.ok([...said].some(s => /^This needs a Magic item\. Yours is (Normal|Rare)\.$/.test(s))); assert.ok([...said].some(s => /^This needs item level \d+ or higher\. Yours is \d+\.$/.test(s)));
});

test('listing what can be done and doing one of it takes a few milliseconds', () => {
  const R = prng(31337 + SHIFT), times = [];
  for (const C of Object.values(CRAFTS)) { let P = E.practiceStart(C, {seed: 6}); E.practiceActions(C, P);
    for (let k = 0; k < 150; k++) { const from = process.hrtime.bigint(), acts = E.practiceActions(C, P), can = acts.tools.filter(t => t.can && t.kind !== 'quality' && t.kind !== 'restart');
      const ask = P.reveal ? {pick: 0} : can.length ? (t => Object.assign({tool: t.id}, t.mods ? {mod: t.mods.find(m => m.can).mod} : {}))(pick(R, can)) : {tool: 'base:new'}, got = E.practiceDo(C, P, ask); E.practiceView(C, got.P);
      times.push(Number(process.hrtime.bigint() - from) / 1e6); P = got.P; } }
  times.sort((a, b) => a - b); const at = f => times[Math.floor(times.length * f)];
  assert.ok(times.length > 1500); assert.ok(at(0.5) < 10 && at(0.99) < 50, `median ${at(0.5).toFixed(2)} ms, 99 in 100 below ${at(0.99).toFixed(2)} ms, slowest ${times[times.length - 1].toFixed(2)} ms`);
});
