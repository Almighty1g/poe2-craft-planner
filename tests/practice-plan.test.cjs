'use strict';
// Practice with a solved plan (renderer/practice.js): what the plan says to the item in hand, what another choice costs, the plan's
// general approach, and how a run compares.
//
// 1. Following the plan's guidance in practice costs what the plan says, on average, and always ends on the finished item.
// 2. What practice makes of an item is what "the next step for a pasted item" makes of it (planStepFor), on thousands of items.
// 3. What a choice costs against the plan: held against every result looked up one by one; and what a run's cost is made of adds up.
// 4. The outline: every claim against the plan's graph walked at random, and against the plan played out on full items.
// 5. How a run compares, and the way from the page to the plan's worker.
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const {MARKETS} = require('./support/markets.cjs');
const {prng, pick} = require('./support/random-crafts.cjs');
const {read, html, cut, plain, page, priced, baseNamed, modNamed, craft, CRAFTS} = require('./support/page-kit.cjs');
const {randomCraft} = require('./support/solver-kit.cjs');

const SHIFT = Number(process.env.POE2_CHECK_SEED || 0) * 1000003;
// A ring that wants Life and Fire Resistance, each at its third tier, with nothing else on it: the craft the page's own tests use.
function twoMods() { const E = priced({...MARKETS.LIVE_LIKE}), ring = baseNamed(E, 'Ring');
  return {E, C: craft(E, ring, {want: [E.flatten(modNamed(ring, '+# to maximum Life'), 2), E.flatten(modNamed(ring, '+#% to Fire Resistance'), 2)], basePrice: 5})}; }
// The same with four mods, where which one comes first is open.
function fourMods() { const E = priced({...MARKETS.CHEAP_OMENS}), ring = baseNamed(E, 'Ring'), at = (name, tier) => E.flatten(modNamed(ring, name), tier);
  return {E, C: craft(E, ring, {want: [at('+# to maximum Life', 1), at('+#% to Fire Resistance', 2), at('+#% to Cold Resistance', 2), at('+# to maximum Mana', 3)], basePrice: 5})}; }
// A Rare ring that has both wanted mods and two more that have to go: nothing is to come, only to leave.
function onlyRemoving() { const E = priced({...MARKETS.CHEAP_OMENS}), ring = baseNamed(E, 'Ring'), at = (name, tier) => E.flatten(modNamed(ring, name), tier);
  return {E, C: craft(E, ring, {keep: [at('+# to maximum Life', 2), at('+#% to Fire Resistance', 2)], remove: [at('+# to maximum Mana', 8), at('+#% to Cold Resistance', 7)], want: [], rarity: 'rare', leftovers: false, startPrice: 40})}; }
const MAKERS = {'two mods on a ring': twoMods, 'four mods on a ring': fourMods, 'only mods to take off': onlyRemoving, ...CRAFTS};
// A craft with its plan, made once: {E, C (the craft as the plan's search took it), plan, PL (the plan as practice takes it)}.
const made = new Map();
function solved(name) {
  if (!made.has(name)) { const {E, C} = MAKERS[name](), plan = E.context.V.planForPage(C, {trials: 0}).plan; assert.ok(plan.ok, `${name}: ${plan.reason}`); const PL = E.practicePlan(plan); made.set(name, {E, C: PL.C, plan, PL}); }
  return made.get(name);
}
const bits = (PL, s) => s === 'dead' ? 0 : PL.M.T.reduce((n, t, k) => n | (s.t[k] || s.up >> k & 1 ? 1 << k : 0), 0);
const namesOf = (PL, mask) => PL.M.T.filter((t, k) => mask >> k & 1).map(t => t.name);

// ---------- 1. following the plan ----------
// One run that does what practiceGuide says, to the end. told(step): for those who count what happens. -> {P, faults}.
function follow({E, C, PL}, seed, told) {
  let P = E.practiceStart(C, {seed}); const faults = [];
  for (let n = 0; ; n++) {
    const g = E.practiceGuide(C, PL, P); if (g.done) break;
    if (g.outside || n > 150000) { faults.push(g.outside ? `the plan has no step: ${g.text}` : 'the run does not end'); break; }
    const before = P, got = E.practiceDo(C, P, g.step, PL); if (got.refused) { faults.push(`${g.text}: ${got.refused.why}`); break; }
    P = got.P; if (told) told(before, g, got);
  }
  return {P, faults};
}
// What the runs of one craft show, counted once: the costs, and what the outline's claims are held against.
const RUNS = {'two mods on a ring': 300, 'four mods on a ring': 60, 'an essence above the item\'s level': 300, 'a Liquid Emotion on a full side': 300, 'an Upgrading Forgemark': 300, 'Essence of the Abyss': 300, 'a bone on the Mark on the wrong side': 300,
  'a mod to remove that is in the way': 150, 'a rune in a new socket': 200, 'a step before the reveal': 120, 'a Bloodvial beside a Forgemark': 60, 'catalysts for a value': 300, 'a Flux': 200,
  // (A plan that goes by the levels of the mods, for Omen of Whittling: its items are kept another way, so it is among them.)
  'Omen of Whittling on several mods': 40};
const played = new Map();
function playOut(name) {
  if (played.has(name)) return played.get(name);
  const S = solved(name), {E, C, PL} = S, n = RUNS[name], costs = [], faults = [], runs = []; let steps = 0;
  const look = st => E.practiceLook(PL, st, true), part = vm.runInContext('practicePart', E.context);
  for (let run = 0; run < n; run++) {
    // (Each step is put to the part of the plan that the outline puts it to: by the kind of step, and by what is on the item it is taken on.)
    const start = bits(PL, look(E.practiceStart(C, {seed: 1}).item).s), stat = {spend: {}, bases: {}, bones: 0}; let last = '';
    const got = follow(S, 7000 + SHIFT + run, (before, g, did) => {
      steps++; if (before.reveal) return;                              // (the choice at a reveal: no step of its own, the reveal was counted when it began)
      const x = look(before.item), kind = did.did.kind, name = part(x.step, x.s === 'dead', bits(PL, x.s) & ~start, last === 'reforge'); last = kind;
      stat.spend[name] = (stat.spend[name] || 0) + did.did.cost;
      if (kind === 'restart' || kind === 'rebuy') stat.bases[name] = (stat.bases[name] || 0) + 1;
      if (kind === 'desecrate') stat.bones++;
    });
    faults.push(...got.faults); runs.push(stat); costs.push(E.practiceView(C, got.P, PL).spent.cost);
    const T = got.P.tally; if (!T || T.open || Math.abs(T.choice) > 1e-7 || Math.abs(costs[run] - (T.start + T.luck + T.choice + T.drift)) > 1e-6 * Math.max(1, costs[run])) faults.push(`the run's cost is not what its parts add up to: ${JSON.stringify(T)} against ${costs[run]}`);
    { const end = E.practiceView(C, got.P, PL); if (end.finished !== true && !(PL.conditional && end.stopped)) faults.push('the run did not end on a finished item'); }
  }
  const mean = costs.reduce((a, b) => a + b, 0) / n, se = Math.sqrt(costs.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1) / n);
  const out = {n, costs, mean, se, faults, runs, steps}; played.set(name, out); return out;
}

for (const name of Object.keys(RUNS)) test(`following the plan's guidance costs what the plan says, and ends on the finished item: ${name}`, () => {
  const {E, plan} = solved(name), got = playOut(name);
  assert.deepEqual(got.faults.slice(0, 5), [], `${got.faults.length} faults`);
  // (As the solver's own tests hold a plan against its playing-out: four standard errors, or the plan's own spread where a rare and dear turn was not met, and 2 per cent.)
  const room = 4 * Math.max(got.se, E.solverSpread(plan.solution) / Math.sqrt(got.n)) + 0.02 * plan.expected;
  assert.ok(Math.abs(got.mean - plan.expected) <= room, `${got.n} runs: ${got.mean.toFixed(2)} on average, the plan says ${plan.expected.toFixed(2)} (give or take ${room.toFixed(2)})`);
  assert.ok(got.steps >= got.n);
});

test('what the guide says is the plan\'s own step, with what it is for and the chances of this very item', () => {
  const {E, C, PL} = solved('two mods on a ring'), V = E.context.V; let P = E.practiceStart(C, {seed: 3}); const kinds = new Set();
  for (let n = 0; n < 400; n++) {
    const g = E.practiceGuide(C, PL, P), asked = V.planStepFor(PL.kept, E.practiceAsked(P.item)); if (g.done) { assert.equal(asked.done, true); assert.match(g.text, /^Finished\./); break; }
    assert.equal(g.toGo, asked.toGo); assert.equal(g.price, asked.price); assert.deepEqual(plain(E.practiceTools(C).tools.get(g.step.tool).keys.concat(g.step.omens).sort()), Object.keys(asked.ledger).sort());
    assert.ok(g.text.length > 5 && g.why.length > 10, g.text); kinds.add(asked.kind);
    // The chances are those of planStepFor, and they are whole.
    if (g.then.length) for (const line of g.then) assert.match(line, /^(\d+%|under 1%) /);
    assert.deepEqual(plain(g.chances.map(c => c.chance)), plain(asked.results.map(r => r.chance))); assert.ok(Math.abs(g.chances.reduce((n, c) => n + c.chance, 0) - 1) < 1e-9); assert.ok(g.chances.every(c => c.what.length > 3));
    if (!asked.position.dead) assert.deepEqual(plain(g.have.concat(g.need).sort()), plain(PL.M.T.map(t => t.name).sort()));
    const a = E.practiceActions(C, P).tools.find(t => t.id === g.step.tool); assert.equal(a.can, true, `${g.text}: ${a.why}`);
    // (The list has the price with the omens that are switched on; the step names its own.)
    P = E.practiceDo(C, P, g.step, PL).P;
  }
  assert.ok(kinds.size >= 5, [...kinds].join());
});

// Crafts drawn at random, in three markets (as the solver's own tests draw them): whatever shape a plan has, the guidance leads to the finished item at the plan's
// cost, and the outline's claims hold on the plan's graph.
test('on 16 random crafts: following the guidance ends on the finished item at the plan\'s cost, and the outline holds on the plan\'s graph', () => {
  const R = prng(6161 + SHIFT), part = (E, ...x) => vm.runInContext('practicePart', E.context)(...x); let checked = 0, lines = 0, named = 0;
  for (let n = 0; n < 16; n++) {
    const market = pick(R, ['BUILTIN_LIKE', 'LIVE_LIKE', 'CHEAP_OMENS']), E = priced(MARKETS[market]), made = randomCraft(E, R), basePrice = pick(R, [1, 5, 40]);
    const C0 = Object.assign(E.planContext(made.base, [], [], made.targets, made.ilvl, 'normal', 'custom', {basePrice}), {league: pick(R, ['challenge', 'standard'])}), plan = E.solvePlan(C0);
    const what = `${made.base.name}, item level ${made.ilvl}, ${made.targets.map(t => t.tierLabel + ' ' + t.name).join(' + ')}, ${market}, base price ${basePrice}`; assert.equal(plan.ok, true, `${what}: ${plan.reason}`);
    const PL = E.practicePlan(plan), C = PL.C, runs = plan.length > 400 ? 12 : 40, costs = [];
    for (let run = 0; run < runs; run++) { const got = follow({E, C, PL}, 100 * n + run + SHIFT); assert.deepEqual(got.faults, [], what); assert.equal(E.practiceView(C, got.P, PL).finished, true, what); costs.push(E.practiceView(C, got.P, PL).spent.cost);
      const T = got.P.tally; assert.ok(T && !T.open && !T.own && Math.abs(costs[run] - (T.start + T.luck + T.drift)) < 1e-6 * Math.max(1, costs[run]), `${what}: ${JSON.stringify(T)}`); }
    const mean = costs.reduce((a, b) => a + b, 0) / runs, se = Math.sqrt(costs.reduce((a, b) => a + (b - mean) ** 2, 0) / (runs - 1) / runs), room = 4 * Math.max(se, E.solverSpread(plan.solution) / Math.sqrt(runs)) + 0.02 * plan.expected;
    assert.ok(Math.abs(mean - plan.expected) <= room, `${what}: ${mean.toFixed(1)} over ${runs} runs, the plan says ${plan.expected.toFixed(1)} (give or take ${room.toFixed(1)})`); checked++;
    // The outline: short, its parts share out the cost, and its claims hold on the graph walked at random.
    const O = E.practiceOutline(PL), F = E.practiceFacts(PL), K = F.K, start = K.on[0], crafts = 1500, sum = {spend: {}, total: 0, first: new Map()}, W = prng(77 + n);
    assert.ok(O.lines.length >= 2 && O.lines.length <= 7, what); assert.ok(Math.abs(Object.values(F.parts).reduce((x, p) => x + p.spend, 0) / F.total - 1) < 1e-9, what);
    for (let c = 0; c < crafts; c++) { let v = 0, first = null, before = '';
      for (let guard = 0; !K.done[v]; guard++) { assert.ok(guard < 5e6 && K.step[v], what); const a = K.step[v], name = part(E, a, K.dead[v], K.on[v] & ~start, before === 'reforge'); sum.spend[name] = (sum.spend[name] || 0) + K.price[v]; sum.total += K.price[v]; before = a.kind;
        let r = W(), w = K.succ[v][K.succ[v].length - 1][0]; for (const [to, p] of K.succ[v]) { r -= p; if (r < 0) { w = to; break; } }
        if (a.kind === 'restart' || a.kind === 'rebuy' || w === 0 && v !== 0) { first = null; v = w; continue; }
        if (first == null && K.on[w] & ~start) first = (K.on[w] & ~start) + (a.kind === 'reveal' ? '|bone' : ''); v = w; }
      if (first != null) sum.first.set(first, (sum.first.get(first) || 0) + 1); }
    for (const l of O.lines.slice(0, -1)) { const spent = (sum.spend[l.part] || 0) / sum.total; assert.ok(Math.abs(spent - l.share) < 0.04 + 0.12 * l.share, `${what}, ${l.part}: ${(100 * spent).toFixed(1)}% against ${(100 * l.share).toFixed(1)}%`); lines++;
      assert.ok(/^[A-Z].*\.$/.test(l.text) && l.text.length <= 430 && !/\b(modifier|position|undefined|NaN|null)\b|[a-z]_[a-z]/i.test(l.text.replace(/“[^”]*”/g, 'X')), l.text);
      if (/^(First|Then) get “/.test(l.text)) { const {mods, share} = l.claim.first, among = [...sum.first].filter(([key]) => !key.endsWith('|bone') && namesOf(PL, parseInt(key, 10)).every(x => mods.includes(x))).reduce((x, e) => x + e[1], 0);
        within(among, crafts, share, `${what}: the first to come`, 0.01); assert.ok(share >= (mods.length === 1 ? 0.6 : 0.8)); named++; } }
  }
  assert.equal(checked, 16); assert.ok(lines >= 40 && named >= 8, `${lines} lines, ${named} of them name what comes first`);
});

test('a plan that stops before the bone says so: when its part is finished, and for an item with a desecrated mod', () => {
  // A ring that wants Life and a desecrated suffix, with no chance typed for the reveal.
  const E = priced({...MARKETS.LIVE_LIKE, 'Preserved Collarbone': 30, 'Omen of Dextral Necromancy': 10}), ring = baseNamed(E, 'Ring'), des = ring.mods.find(m => m.des && m.type === 'suffix' && !m.faction);
  const C0 = craft(E, ring, {want: [E.flatten(modNamed(ring, '+# to maximum Life'), 4), E.flatten(des, 0)], basePrice: 5}), plan = E.context.V.planForPage(C0, {trials: 0}).plan; assert.equal(plan.ok && plan.conditional, true);
  const PL = E.practicePlan(plan), C = PL.C; let {P, faults} = follow({E, C, PL}, 12 + SHIFT); assert.deepEqual(faults, []);
  assert.match(E.practiceGuide(C, PL, P).text, /^The part this plan covers is finished: every ordinary mod you want is on\. What is left is your desecrated mod\./);
  // That is not a finished item, and the cost of this part is not the whole craft's.
  const at = X => { const v = E.practiceView(C, X, PL), r = E.practiceResult(C, PL, X, {place: false}); return [v.finished, v.stopped, r.finished, r.stopped, r.against != null]; };
  assert.deepEqual(plain(at(P)), [false, true, false, true, true]); assert.match(E.practiceResult(C, PL, P, {place: false}).text.join(' '), /^This plan's part is done, in \d+ steps\. Your desecrated mod is still to come\. You spent .* This part costs .* on average\./);
  assert.match(E.practiceOutline(PL).lines.at(-1).text, /it doesn't count the bone, because no reveal chance was typed\. On average this part costs /);
  // The player goes on with a bone all the same: practice lets them, the plan has no step for it, and says why. The reveal goes by the roll weights, and says so.
  const boned = E.practiceDo(C, P, {tool: 'bone:Preserved Collarbone', omens: ['dex_necro']}, PL); assert.equal(boned.refused, undefined, boned.refused && boned.refused.why);
  const g = E.practiceGuide(C, PL, boned.P); assert.equal(g.outside, 'bone'); assert.match(g.text, /^This plan stops before the bone, because no reveal chance was typed\./);
  const open = E.practiceDo(C, boned.P, {tool: 'reveal'}, PL); assert.equal(open.did.assumed.typed, false); assert.equal(open.P.reveal.offers.length, 3);
  assert.equal(E.practiceGuide(C, PL, open.P).outside, 'bone', 'at the open reveal as well');
  // With a mod that was not asked for the plan still has no step. With the one that was, the item is finished: practice says so, though the plan stopped before it.
  let miss = null, hit = null; for (let k = 0; k < 400 && !(miss && hit); k++) { const look = E.practiceDo(C, Object.assign({}, boned.P, {at: (k * 2654435761 + SHIFT) >>> 0}), {tool: 'reveal'}, PL), at = look.P.reveal.offers.findIndex(m => m.id === des.id);
    if (at >= 0 && !hit) hit = E.practiceDo(C, look.P, {pick: at}, PL).P; if (at < 0 && !miss) miss = E.practiceDo(C, look.P, {pick: 0}, PL).P; }
  assert.equal(E.practiceGuide(C, PL, miss).outside, 'bone'); assert.equal(E.practiceView(C, miss, PL).finished, false);
  assert.equal(E.practiceView(C, hit, PL).finished, true); assert.match(E.practiceGuide(C, PL, hit).text, /^Finished\. Your item has everything you asked for\./);
  assert.deepEqual(plain(at(boned.P)), [false, false, false, false, false]); assert.deepEqual(plain(at(open.P)), [false, false, false, false, false]); assert.deepEqual(plain(at(miss)), [false, false, false, false, false]); assert.deepEqual(plain(at(hit)), [true, false, true, false, false]);
  assert.match(E.practiceResult(C, PL, hit, {place: false}).text.join(' '), /^Finished in \d+ steps\. .*The plan stops before the bone, and its average of .* is for the part before it\./);
  // With a chance typed the plan has the bone in it: the whole craft, as ever.
  { const full = E.practicePlan(E.context.V.planForPage(craft(E, ring, {want: [E.flatten(modNamed(ring, '+# to maximum Life'), 4), E.flatten(des, 0)], basePrice: 5, desChance: 0.5}), {trials: 0}).plan); assert.equal(!!full.conditional, false); assert.match(E.practiceOutline(full).lines.at(-1).text, /On average the whole craft costs /); const end = follow({E, C: full.C, PL: full}, 3 + SHIFT).P; assert.deepEqual([E.practiceView(full.C, end, full).finished, E.practiceView(full.C, end, full).stopped], [true, false]); }
  const took = {P: miss};
  // A step that the plan can't weigh says so, and has no number.
  assert.deepEqual(plain(boned.did.weighed), {known: false, text: 'The plan can\'t weigh this step: the item is one it has no step for, or part of the step has no price.'});
  const r = E.practiceResult(C, PL, took.P, {place: false}); assert.equal(r.parts, null, 'steps that the plan could not weigh'); assert.match(r.text.join(' '), /luck and your own choices can't be told apart|Not finished yet/);
});

// ---------- 2. the same answer as for a pasted item ----------
// Walks that do not follow the plan: now and then its step, mostly something else. Every item on the way is put to both.
function strayWalk({E, C, PL}, seed, steps, each, own = 0.55) {
  const R = prng(seed); let P = E.practiceStart(C, {seed});
  for (let n = 0; n < steps; n++) {
    each(P);
    if (P.reveal) { P = E.practiceDo(C, P, P.reveal.again && R() < 0.4 ? {again: true} : {pick: Math.floor(R() * P.reveal.offers.length)}, PL).P; continue; }
    const g = E.practiceGuide(C, PL, P); let ask = null;
    if (g.step && R() < own) ask = g.step;
    else { let acts = E.practiceActions(C, P); if (R() < 0.4 && acts.omens.length) { P = E.practiceOmen(C, P, pick(R, acts.omens).key).P; acts = E.practiceActions(C, P); }
      const can = acts.tools.filter(t => t.can && t.kind !== 'quality' && (t.kind !== 'restart' && t.kind !== 'rebuy' || R() < 0.2)); if (!can.length) { const over = acts.tools.find(t => (t.kind === 'restart' || t.kind === 'rebuy') && t.can); if (g.done || !over) break; ask = {tool: over.id}; }
      else { const t = pick(R, can); ask = Object.assign({tool: t.id}, t.mods ? {mod: pick(R, t.mods.filter(m => m.can)).mod} : {}); } }
    const got = E.practiceDo(C, P, ask, PL); if (!got.refused) P = got.P;
  }
  return P;
}
// Issue 43, in practice. A plan that stops before the bone knows a desecrated mod only as one that nobody asked for. Where the craft began with such a mod to remove, the plan has steps for
// items with one, and they take it off: with the WANTED desecrated mod on the item the guide said "Use Orb of Annulment", a third of the time on that very mod.
test('a plan that stops before the bone never tells a step for an item that has the wanted desecrated mod on it', () => {
  const E = priced({...MARKETS.LIVE_LIKE, 'Omen of Light': 20}), ring = baseNamed(E, 'Ring'), life = modNamed(ring, '+# to maximum Life'), mana = modNamed(ring, '+# to maximum Mana');
  const plainDes = ring.mods.filter(m => m.des && m.type === 'suffix' && !m.faction), want = plainDes[0], junk = plainDes.find(m => m !== want && !m.groups.some(g => want.groups.includes(g)));
  const C0 = craft(E, ring, {keep: [E.flatten(life, 3)], remove: [E.flatten(junk, 0), E.flatten(mana, 5)], want: [E.flatten(want, 0)], rarity: 'rare', startPrice: 30}), plan = E.context.V.planForPage(C0, {trials: 0}).plan; assert.equal(plan.ok && plan.conditional, true);
  const PL = E.practicePlan(plan), C = PL.C, on = (...mods) => E.practiceStart(C, {seed: 1, item: {rarity: 'rare', mods: mods.map(([m, ti]) => ({id: m.id, side: m.type, ti}))}});
  // The item the craft begins with has the other desecrated mod, which has to go: the plan has its step for that, and for an item with neither.
  assert.ok(E.practiceGuide(C, PL, on([life, 3], [mana, 5], [junk, 0])).step, 'the starting item'); assert.ok(E.practiceGuide(C, PL, on([life, 3], [mana, 5])).step, 'without a desecrated mod');
  // With the wanted one on it and Mana still to go: no step. With Mana gone: finished.
  const early = E.practiceGuide(C, PL, on([life, 3], [mana, 5], [want, 0])); assert.equal(early.outside, 'bone'); assert.equal(early.step, undefined); assert.match(early.text, /^This plan stops before the bone/);
  assert.equal(E.practiceGuide(C, PL, on([life, 3], [want, 0])).done, true);
});

test('what practice makes of an item is what the plan says to the same item when it is pasted: finished, no step, or what is still to pay', () => {
  const seen = {done: 0, outside: 0, step: 0, stand: 0, dead: 0};
  for (const name of ['two mods on a ring', 'Essence of the Abyss', 'a bone on the Mark on the wrong side', 'a step before the reveal', 'a Bloodvial beside a Forgemark', 'catalysts for a value', 'a Flux', 'a rune in a new socket', 'an Upgrading Forgemark', 'a mod to remove that is in the way']) {
    const S = solved(name), {E, PL} = S, V = E.context.V;
    for (let walk = 0; walk < 25; walk++) strayWalk(S, 300 + SHIFT + walk, 30, P => {
      if (P.item.quality) return;                                    // (an item with quality on it is the pasted item's own case: planStepFor says more of it than a number)
      const mine = E.practiceLook(PL, P.item), theirs = V.planStepFor(PL.kept, E.practiceAsked(P.item)), where = `${name}: ${P.item.rarity} [${P.item.mods.map(m => m.name).join('; ')}]`;
      if (theirs.done) { assert.equal(mine.done, true, where); assert.equal(mine.toGo, 0); seen.done++; return; }
      if (theirs.outside) { assert.equal(mine.toGo, undefined, where); assert.equal(mine.outside, theirs.outside === 'stranger' ? 'unknown' : theirs.outside, where); seen.outside++; return; }
      assert.equal(mine.outside, undefined, where); assert.equal(mine.toGo, theirs.toGo, where); assert.equal(mine.i, theirs.id, where); assert.deepEqual(plain(mine.step.ledger), plain(theirs.ledger), where);
      seen.step++; if (theirs.position.dead) seen.dead++; if (P.item.mods.some(m => m.des && !m.unrevealed && !PL.M.T.some(t => E.simSatisfies(m, t.flat)))) seen.stand++;
    });
  }
  assert.ok(seen.step > 2500 && seen.done > 10 && seen.outside > 150 && seen.dead > 30 && seen.stand > 30, JSON.stringify(seen));
});

// ---------- 3. what a choice costs ----------
test('what a choice costs against the plan is the price and every result looked up, less the same for the plan\'s own step; never a number where it can\'t be told', () => {
  let known = 0, unknown = 0, better = 0, own = 0, coarse = 0;
  for (const name of ['two mods on a ring', 'a mod to remove that is in the way', 'Essence of the Abyss', 'a Flux']) {
    const S = solved(name), {E, C, PL} = S, V = E.context.V, R = prng(4242 + SHIFT);
    // What is still to pay on an item, as the page's own answer for a pasted item has it; null where the plan has no step.
    const toGo = st => { const a = V.planStepFor(PL.kept, E.practiceAsked(st)); return a.done ? 0 : a.outside ? null : a.toGo; };
    const after = (st, a) => { let sum = 0; for (const o of E.craftOutcomes(C, st, a)) { const v = toGo(E.craftResultState(st, o)); if (v == null) return null; sum += o.p * v; } return sum; };
    const price = a => Object.keys(a.ledger).reduce((n, k) => n + a.ledger[k] * C.p(k), 0);
    for (let walk = 0; walk < 12; walk++) strayWalk(S, 900 + SHIFT + walk, 14, P => {
      if (P.reveal || P.item.quality) return; const g = E.practiceGuide(C, PL, P), acts = E.practiceActions(C, P).tools.filter(t => t.can);
      if (g.step) { const c = E.practiceCompare(C, PL, P, g.step); if (c.known) { assert.equal(c.cost, 0, 'the plan\'s own step costs nothing against itself'); assert.equal(c.same, true); own++; } }
      for (const t of acts.filter(() => R() < 0.25)) {
        const ask = Object.assign({tool: t.id}, t.mods ? {mod: t.mods.find(m => m.can).mod} : {}), c = E.practiceCompare(C, PL, P, ask), a = E.practiceWay(C, P.item, E.practiceTools(C).tools.get(t.id), P.omens, ask.mod);
        if (!c.known) { assert.equal(typeof c.why, 'string'); assert.ok(c.why.length > 10 && !/[a-z]_[a-z]/.test(c.why), c.why); assert.equal(c.cost, undefined); assert.equal(c.after, undefined); unknown++; continue; }
        assert.ok(Number.isFinite(c.cost) && Number.isFinite(c.after) && Number.isFinite(c.plan)); assert.ok(Math.abs(c.cost - (c.after - c.plan)) < 1e-9); if (c.cost < -1e-9) better++;
        // (A step that adds several modifiers is taken by the plan's own averages, and says so; every other one is looked up result by result.)
        if (c.basis !== 'item') { assert.equal(c.basis, 'plan'); coarse++; continue; }
        const step = PL.R.menu[PL.R.choice[E.practiceLook(PL, P.item).i].m], theirs = step.kind === 'mark' ? null : after(P.item, step), mine = after(P.item, a);
        assert.ok(mine != null, `${name}: ${t.name}: a number, where a result leads to an item that the plan has no step for`); if (theirs == null || c.same) continue;
        assert.ok(Math.abs(c.after - (price(a) + mine)) < 1e-9 * Math.max(1, c.after), `${name}: ${t.name}`); assert.ok(Math.abs(c.plan - (price(step) + theirs)) < 1e-9 * Math.max(1, c.plan), name); known++;
      }
    });
  }
  assert.ok(known > 300 && unknown > 100 && own > 100 && coarse > 5, JSON.stringify({known, unknown, own, better, coarse}));
});

test('a run that strays: what it spent is the plan\'s average, its choices, its luck and the plan\'s rounding, to the last digit; and luck is nothing on average', () => {
  let whole = 0, open = 0, luck = [], steps = 0;
  for (const name of ['two mods on a ring', 'a mod to remove that is in the way', 'a Flux', 'a bone on the Mark on the wrong side']) {
    const S = solved(name), {E, C, PL} = S;
    for (let walk = 0; walk < 60; walk++) { let last = null; const P = strayWalk(S, 5100 + SHIFT + walk, 80, P => {
      // (At every item of the way, as long as every step could be weighed: what was spent and what is still to pay is where the run began, and the parts.)
      const T = P.tally, now = P.reveal ? P.reveal.worth : E.practiceLook(PL, P.item).toGo; if (!T) return; steps++;
      if (!T.open && now != null) { const spent = E.practiceView(C, P, PL).spent.cost; assert.ok(Math.abs(spent + now - (T.start + T.luck + T.choice + T.drift)) < 1e-7 * Math.max(1, spent + now), `${name}: ${spent} + ${now} against ${JSON.stringify(T)}`); whole++; }
      if (T.last && T !== last && !T.open) luck.push(T.last.luck / T.start); last = T; }, 0.93);
      if (P.tally && P.tally.open) { open++; const r = E.practiceResult(C, PL, P, {place: false}); assert.equal(r.parts, null); } }
  }
  assert.ok(whole > 4000 && open > 20 && luck.length > 4000, JSON.stringify({whole, open, luck: luck.length}));
  // Luck: the result of a step against that step's own average. Over many steps of any kind of play it comes to nothing.
  const mean = luck.reduce((a, b) => a + b, 0) / luck.length, se = Math.sqrt(luck.reduce((a, b) => a + (b - mean) ** 2, 0) / (luck.length - 1) / luck.length);
  assert.ok(Math.abs(mean) < 4.5 * se, `luck of ${luck.length} steps: ${mean.toExponential(2)} on average, give or take ${se.toExponential(2)}`);
});

// ---------- 4. the outline ----------
const OUTLINED = ['two mods on a ring', 'four mods on a ring', 'only mods to take off', 'an essence above the item\'s level', 'a Liquid Emotion on a full side', 'an Upgrading Forgemark', 'Essence of the Abyss', 'a bone on the Mark on the wrong side', 'a mod to remove that is in the way',
  'a rune in a new socket', 'a step before the reveal', 'a Bloodvial beside a Forgemark', 'catalysts for a value', 'a Flux', 'Omen of Whittling on several mods'];
// The plan's graph walked at random, as often as asked: each walk is one finished craft, with the starts over in it. It counts what the outline claims,
// by nothing but the chances of the steps: so the claims, which are worked out by solving equations, are held against plain counting.
function walked(name, crafts) {
  const {E, PL} = solved(name), F = E.practiceFacts(PL), K = F.K, R = prng(31 + SHIFT), part = vm.runInContext('practicePart', E.context), start = K.on[0];
  const sum = {spend: {}, bases: {}, first: new Map(), last: new Map(), lock: [0, 0, 0], looks: [0, 0], bones: 0, total: 0, none: 0, bare: {}, lostBy: {}, lost: 0};
  for (let c = 0; c < crafts; c++) {
    let v = 0, first = null, last = null, before = '';
    for (let guard = 0; !K.done[v]; guard++) {
      assert.ok(guard < 5e6 && K.step[v], `${name}: a walk that does not end`);
      const a = K.step[v], name_ = part(a, K.dead[v], K.on[v] & ~start, before === 'reforge'); sum.spend[name_] = (sum.spend[name_] || 0) + K.price[v]; sum.total += K.price[v]; before = a.kind;
      let r = R(), w = K.succ[v][K.succ[v].length - 1][0]; for (const [to, p] of K.succ[v]) { r -= p; if (r < 0) { w = to; break; } }
      if (a.kind === 'restart' || a.kind === 'rebuy') { sum.bases[name_] = (sum.bases[name_] || 0) + 1; if (!K.on[v]) sum.bare[name_] = (sum.bare[name_] || 0) + 1; first = last = null; v = w; continue; }
      if (w === 0 && v !== 0) { first = last = null; v = 0; continue; }
      if (a.kind === 'desecrate') sum.bones++; if (a.kind === 'reveal') { sum.looks[0]++; if (K.on[w] & ~K.on[v]) sum.looks[1]++; }
      if (K.dead[w] && !K.dead[v] && a.kind !== 'reforge') { sum.lost++; sum.lostBy[a.kind] = (sum.lostBy[a.kind] || 0) + 1; }
      if (a.kind === 'fracture') { sum.lock[0]++; if (K.dead[w]) sum.lock[2]++; else if (K.locked[w] & ~K.locked[v]) sum.lock[1]++; }
      const came = K.on[w] & ~K.on[v], bone = a.kind === 'reveal' ? '|bone' : ''; if (came) last = came + bone; if (first == null && K.on[w] & ~start) first = (K.on[w] & ~start) + bone;
      v = w;
    }
    if (first == null) sum.none++; else sum.first.set(first, (sum.first.get(first) || 0) + 1); if (last != null) sum.last.set(last, (sum.last.get(last) || 0) + 1);
  }
  return {sum, F, crafts};
}
const within = (seen, n, p, what, slack = 0.004) => assert.ok(Math.abs(seen / n - p) <= 4.5 * Math.sqrt(Math.max(p * (1 - p), 1e-4) / n) + slack, `${what}: ${(seen / n).toFixed(4)} of ${n}, the outline says ${p.toFixed(4)}`);

for (const name of OUTLINED) test(`the outline of a plan is short, and every claim of it holds on the plan's graph walked 4,000 times: ${name}`, () => {
  const {E, PL, plan} = solved(name), O = E.practiceOutline(PL), {sum, F, crafts} = walked(name, 4000);
  assert.equal(E.practiceOutline(PL), O, 'worked out once'); assert.deepEqual(plain(O), plain(structuredClone(O)));
  assert.ok(O.lines.length >= 2 && O.lines.length <= 7, `${O.lines.length} lines`); assert.equal(O.lines[O.lines.length - 1].part, 'end'); assert.equal(O.cost, plan.expected);
  // The parts share out the whole cost, and the lines are in the order a craft meets their steps.
  assert.ok(Math.abs(Object.values(F.parts).reduce((n, p) => n + p.spend, 0) / F.total - 1) < 1e-9); assert.ok(Math.abs(F.total / PL.R.expected - 1) < 1e-6, `${F.total} against ${PL.R.expected}`);
  const body = O.lines.slice(0, -1), late = l => l.part === 'lost' ? 2 : l.part === 'quality' ? 1 : 0; for (let k = 1; k < body.length; k++) assert.ok(late(body[k]) > late(body[k - 1]) || late(body[k]) === late(body[k - 1]) && body[k].at <= body[k - 1].at + 1e-9, 'the order');
  assert.equal(new Set(body.map(l => l.part)).size, body.length, 'one line for each part');
  for (const l of O.lines) {
    // Plain and short: sentences, no words of the engine's own, no line that goes on and on.
    const bare = l.text.replace(/“[^”]*”/g, 'X'); assert.ok(/^[A-Z].*\.$/.test(l.text), l.text); assert.ok(l.text.length <= 430, `${l.text.length} letters: ${l.text}`);
    assert.ok(!/\b(modifier|affix|position|undefined|NaN|null)\b|[a-z]_[a-z]|\u0001|\u0002/i.test(bare), l.text);
    if (l.part === 'end') continue;
    // What it costs: the line's part of the plan's cost, against the walks.
    const spent = (sum.spend[l.part] || 0) / sum.total; assert.ok(Math.abs(spent - l.share) < 0.03 + 0.1 * l.share, `${l.part}: ${(100 * spent).toFixed(1)}% of the walks' cost, the outline says ${(100 * l.share).toFixed(1)}%`);
    assert.equal(l.claim.share, l.share); assert.ok(l.share >= 0 && l.share <= 1 && l.uses > 0);
    if (l.claim.bases != null) { const seen = (sum.bases[l.part] || 0) / crafts; assert.ok(Math.abs(seen - l.claim.bases) < 0.05 + 0.1 * l.claim.bases, `${l.part}: ${seen} starts over per craft, the outline says ${l.claim.bases}`);
      if (/Start over when none of your mods is on the item/.test(l.text)) assert.ok((sum.bare[l.part] || 0) >= 0.85 * (sum.bases[l.part] || 0), 'starting over with none of the mods on'); }
    if (/^(First|Then) get “/.test(l.text)) {
      // "First get X (or Y)": in the try that finishes, the first wanted mods to come are among those named. Held to the share it claims, and to the least it may claim.
      const {mods, share} = l.claim.first, among = [...sum.first].filter(([key]) => !key.endsWith('|bone') && namesOf(PL, +key).every(n => mods.includes(n))).reduce((n, e) => n + e[1], 0);
      within(among, crafts, share, 'the first to come'); assert.ok(share >= (mods.length === 1 ? 0.6 : 0.8), `said of ${mods.length}, at ${share}`); for (const m of mods) assert.ok(l.text.includes(`“${m}”`));
    }
    if (l.part === 'lock' && l.claim.which !== undefined) { within(sum.lock[1], sum.lock[0], l.claim.hit, 'the lock'); within(sum.lock[2], sum.lock[0], l.claim.lost, 'the lock that loses the item');
      // (What a lock on another mod leaves: said of all of them only where it holds for nine in ten.)
      const kept = sum.lock[0] - sum.lock[1] - sum.lock[2], missed = sum.lock[2] + kept;
      if (/When it locks another one, the item can't be finished any more: start over\./.test(l.text)) assert.ok(kept <= 0.15 * missed, 'nearly always lost'); if (/When it locks another one, that mod stays on the item\./.test(l.text)) assert.ok(sum.lock[2] <= 0.15 * missed, 'nearly always kept'); }
    if (l.part === 'bone') { assert.ok(Math.abs(sum.bones / crafts - l.claim.bones) < 0.05 + 0.08 * l.claim.bones, 'bones for each craft'); if (l.claim.hit != null) within(sum.looks[1], sum.looks[0], l.claim.hit, 'a reveal that brings a wanted mod');
      const by = map => [...map].filter(([key]) => key.endsWith('|bone')).reduce((n, e) => n + e[1], 0);
      within(by(sum.last), crafts, l.claim.last, 'the bone\'s mod comes last'); within(by(sum.first), crafts, l.claim.first, 'the bone\'s mod comes first');
      if (/^Use the bone last/.test(l.text)) assert.ok(l.claim.last >= 0.7 && l.claim.first < 0.7); if (/^Use the bone first/.test(l.text)) assert.ok(l.claim.first >= 0.7 && l.claim.last < 0.7); }
    if (l.part === 'fill') for (const x of l.claim.missing) assert.ok(x.share >= 0.25 && x.share <= 1 + 1e-9);
    // What loses an item: a kind of step is named only where it is behind more than half of the lost items.
    if (l.part === 'lost' && /mostly when a Fracturing Orb/.test(l.text)) { assert.equal(l.claim.cause, 'fracture'); within(sum.lostBy.fracture || 0, sum.lost, l.claim.causeShare, 'lost by the Fracturing Orb', 0.01); assert.ok(l.claim.causeShare > 0.5); }
    // "You have every mod you need": the try that finishes brings no wanted mod at all, in at least half of all crafts.
    if (/^You have every mod you need\./.test(l.text)) { assert.ok(O.none >= 0.5); within(sum.none, crafts, O.none, 'no mod to come'); }
  }
  // Which mods come first and which last, each way with its share: against the walks, and whole.
  if (O.first) { assert.ok(Math.abs(O.first.reduce((n, s) => n + s.share, 0) + O.none - 1) < 1e-9, 'the ways to begin add up to one');
    for (const s of O.first.filter(s => s.share > 0.02)) { const key = [...sum.first.keys()].find(k => k.endsWith('|bone') === s.bone && String(namesOf(PL, parseInt(k, 10))) === String(s.mods)); within(sum.first.get(key) || 0, crafts, s.share, `first: ${s.mods}`); }
    for (const s of O.last.filter(s => s.share > 0.02)) { const key = [...sum.last.keys()].find(k => k.endsWith('|bone') === s.bone && String(namesOf(PL, parseInt(k, 10))) === String(s.mods)); within(sum.last.get(key) || 0, crafts, s.share, `last: ${s.mods}`); } }
  else assert.fail('no first and last');
});

test('the outline\'s claims hold when the plan is played out on full items, by the rules', () => {
  let lines = 0, firsts = 0;
  for (const name of ['two mods on a ring', 'Essence of the Abyss', 'a step before the reveal', 'catalysts for a value', 'a Flux', 'a rune in a new socket', 'a Bloodvial beside a Forgemark']) {
    const {E, PL} = solved(name), O = E.practiceOutline(PL), got = playOut(name), n = got.n, total = got.costs.reduce((a, b) => a + b, 0);
    for (const l of O.lines.slice(0, -1)) {
      // The share of the cost, with the room that so many runs leave: of the sum over the runs, as the average of ratios would lean on the cheap ones.
      const mine = got.runs.map(r => r.spend[l.part] || 0), share = mine.reduce((a, b) => a + b, 0) / total, se = Math.sqrt(mine.reduce((a, x, k) => a + (x - share * got.costs[k]) ** 2, 0) / n) / (total / n) / Math.sqrt(n);
      assert.ok(Math.abs(share - l.share) <= 4.5 * se + 0.02, `${name}, ${l.part}: ${(100 * share).toFixed(1)}% of what ${n} runs cost, the outline says ${(100 * l.share).toFixed(1)}% (give or take ${(100 * se).toFixed(1)})`); lines++;
      if (l.claim.bases != null && l.claim.bases > 0) { const b = got.runs.map(r => r.bases[l.part] || 0), mean = b.reduce((a, x) => a + x, 0) / n, sd = Math.sqrt(b.reduce((a, x) => a + (x - mean) ** 2, 0) / (n - 1) / n);
        assert.ok(Math.abs(mean - l.claim.bases) <= 4.5 * sd + 0.03 * l.claim.bases + 0.02, `${name}, ${l.part}: ${mean.toFixed(2)} starts over a run, the outline says ${l.claim.bases.toFixed(2)}`); }
      if (l.part === 'bone') { const bones = got.runs.reduce((a, r) => a + r.bones, 0) / n; assert.ok(Math.abs(bones - l.claim.bones) < 0.25 * l.claim.bones + 0.2, `${name}: ${bones} bones a run, the outline says ${l.claim.bones}`); firsts++; }
    }
  }
  assert.ok(lines >= 20 && firsts >= 2);
});

test('the outline says what the plan does, in the words of its own steps', () => {
  const lines = name => plain(solved(name).E.practiceOutline(solved(name).PL).lines), text = name => lines(name).map(l => l.text).join(' | ');
  // Two mods: either may come first; the lock; then the other one, where most of the cost goes; and what can go wrong.
  const two = lines('two mods on a ring'); assert.deepEqual(two.map(l => l.part), ['start', 'lock', 'fill', 'lost', 'end']);
  assert.match(two[0].text, /^First get “\+80–99 to maximum Life” or “\+31–35% to Fire Resistance” onto the item, whichever comes\. Use .*Start over when none of your mods is on the item: a fresh base costs 5 ex, and by the plan's count that is less than going on\. That happens about 13 times for each finished item\.$/);
  assert.match(two[1].text, /^Lock one of your mods with a Fracturing Orb, so that nothing can take it off again\. The orb picks at random: it locks a mod you want 2\d% of the time\. When it locks another one, the item can't be finished any more: start over\.$/);
  assert.match(two[2].text, /^Then go for what is still missing, mostly “.*” or “.*”, with Chaos Orb and Orb of Annulment\.$/); assert.ok(two[2].share > 0.7);
  assert.match(two[3].text, /mostly when a Fracturing Orb locks a mod you don't want/); assert.match(two[4].text, /^Stop when every mod you want is on and nothing else is\. On average the whole craft costs 986 ex\.$/);
  // A bone: said to come last only where it does, with the chance that was typed.
  assert.match(text('a step before the reveal'), /Use the bone last: Preserved Cranium, then reveal with Omen of Abyssal Echoes, which gives a second look\. A reveal brings a mod you want 10% of the time, by the chance you typed\. It takes about 11 bones for each finished item\. A miss is taken off with Orb of Annulment and Omen of Light\./);
  assert.match(text('Essence of the Abyss'), /\| Use the bone: Preserved Collarbone, then reveal\. A reveal brings a mod you want 30% of the time.*Essence of the Abyss puts its Mark on the item first/);
  assert.match(text('a rune in a new socket'), /Put Serle's Triumph in a new socket: the item then holds one more suffix\. The rune stays in for good\./);
  assert.match(text('an Upgrading Forgemark'), /^Put Sanguar Oil on a mod you want, then reforge: it comes back one tier better and locked\. \| Then go for “\+6–10% to Cold Resistance” with Chaos Orb\./);
  assert.match(text('a Bloodvial beside a Forgemark'), /Put Bloodvial of Rithva on a suffix you don't need, then reforge: the Bloodmark turns into one of the vial's mods, locked\. An item gets one try\./);
  assert.match(text('catalysts for a value'), /\| Last, use Flesh Catalyst until the item has all the quality it takes/);
  assert.match(text('only mods to take off'), /\| You have every mod you need\. What is left is to take off the rest\. Use Orb of Annulment\./);
  // Four mods, where none leads: no mod is named as the first.
  assert.match(text('four mods on a ring'), /^First get one of your mods onto the item\./);
});

// ---------- 5. how a run compares, and the way to the plan ----------
test('how a run compares: finished or not, against the plan\'s average, what of it is luck, and where it lies among crafts that follow the plan', () => {
  const S = solved('two mods on a ring'), {E, C, PL, plan} = S, P0 = E.practiceStart(C, {seed: 1});
  const begun = E.practiceResult(C, PL, P0); assert.equal(begun.finished, false); assert.equal(begun.spent, 0); assert.equal(begun.average, plan.expected); assert.equal(begun.against, null); assert.equal(begun.place, null); assert.match(begun.text.join(' '), /^Not finished yet\. You spent 0 ex\. A craft that follows the plan costs 986 ex on average\.$/);
  // A run that follows the plan: no choice of its own, and what it cost against the average is luck.
  const {P} = follow(S, 77 + SHIFT), r = E.practiceResult(C, PL, P, {trials: 300}), spent = E.practiceView(C, P, PL).spent.cost;
  assert.equal(r.finished, true); assert.equal(r.spent, spent); assert.ok(Math.abs(r.against - (spent - plan.expected)) < 1e-9); assert.ok(Math.abs(r.parts.choice) < 1e-7); assert.ok(Math.abs(r.parts.luck - r.against) < 1e-6);
  assert.match(r.text.join(' '), /^Finished in \d+ steps\. You spent [\d,.]+ ex\. A craft that follows the plan costs 986 ex on average\. Yours cost [\d,.]+ ex (less|more)\. You followed the plan\. Your rolls came out [\d,.]+ ex (cheaper|dearer) than average: that part is luck\. Of 300 crafts that followed the plan, \d+ in 100 cost more than yours\.$/);
  // Where it lies: the plan played out 300 times, counted, the same every time; and those costs are the plan's own.
  assert.equal(r.place.trials, 300); assert.ok(r.place.low < r.place.median && r.place.median < r.place.high); assert.deepEqual(plain(E.practiceResult(C, PL, P, {trials: 300}).place), plain(r.place));
  const spread = E.practiceSpread(C, PL, P.start, {trials: 300}); assert.equal(Math.round(100 * r.place.cheaper), Math.round(100 * spread.costs.filter(c => c > spent).length / 300));
  assert.ok(Math.abs(spread.mean - plan.expected) < 4 * E.solverSpread(plan.solution) / Math.sqrt(300) + 0.02 * plan.expected, `${spread.mean} against ${plan.expected}`);
  // Too little work allowed for enough tries: no place is given.
  assert.equal(E.practiceResult(C, PL, P, {trials: 50, seed: 2}).place, null); assert.equal(E.practiceResult(C, PL, P, {place: false}).place, null);
  // A run with a choice of its own: an Orb of Alchemy where the plan has another step. The choice has its cost, and the parts still add up.
  let Q = E.practiceStart(C, {seed: 5}); const guide = E.practiceGuide(C, PL, Q); assert.notEqual(guide.step.tool, 'orb:alch'); const cost = E.practiceCompare(C, PL, Q, {tool: 'orb:alch'});
  assert.equal(cost.known, true); assert.ok(cost.cost > 0, 'the plan\'s step is the cheaper one'); { const own = E.practiceDo(C, Q, guide.step, PL).did.weighed; assert.equal(own.choice, 0, 'the plan\'s own step'); assert.ok(Number.isFinite(own.luck)); assert.equal(own.own, true); assert.equal(own.text, 'That was the plan\'s own step.'); assert.equal(E.practiceDo(C, Q, guide.step).did.weighed, null, 'without a plan'); }
  const strayStep = E.practiceDo(C, Q, {tool: 'orb:alch'}, PL); Q = strayStep.P; assert.ok(Math.abs(strayStep.did.weighed.choice - cost.cost) < 1e-9); assert.equal(strayStep.did.weighed.own, false); assert.match(strayStep.did.weighed.text, /^That costs (about as much as|[\d,.]+ ex more than) the plan's own step, on average\.$/); assert.ok(Math.abs(Q.tally.choice - cost.cost) < 1e-9); assert.ok(Math.abs(Q.tally.last.choice - cost.cost) < 1e-9);
  for (let n = 0; n < 100000; n++) { const g = E.practiceGuide(C, PL, Q); if (g.done) break; Q = E.practiceDo(C, Q, g.step, PL).P; }
  const strayed = E.practiceResult(C, PL, Q, {place: false}); assert.ok(Math.abs(strayed.parts.choice - cost.cost) < 1e-7); assert.ok(Math.abs(strayed.against - strayed.parts.choice - strayed.parts.luck) < 1e-6); assert.equal(strayed.parts.own, 1); assert.equal(r.parts.own, 0);
  assert.match(strayed.text.join(' '), cost.cost < 0.005 * plan.expected ? /Your own choices cost about as much as the plan's steps would have\./ : /Your own choices cost [\d,.]+ ex more than the plan's steps would have, on average\./); assert.doesNotMatch(strayed.text.join(' '), /You followed the plan/);
  // A step back is counted, and said.
  const back = E.practiceUndo(E.practiceDo(C, P0, {tool: 'orb:alch'}, PL).P).P; assert.match(E.practiceResult(C, PL, back).text.join(' '), /You took 1 step back\.$/); assert.equal(back.tally, null);
});

test('the page asks the plan through one call, on the page itself and in the plan\'s worker, and gets plain data back', async () => {
  const E = page(), b = E.BASES['1'], want = id => E.flatten(b.mods.find(m => m.id === id), 2), {setPrices} = require('./support/fixed-prices.cjs'); setPrices(E, MARKETS.LIVE_LIKE); E.PRICES.basePrice = 5;
  const C = Object.assign(E.planContext(b, [], [], [want('5042'), want('5037')], 82, 'normal', 'custom', {basePrice: 5}), {league: 'challenge'});
  // On the page, where no worker can run: solveCraft's answer has practice(ask).
  const code = cut('// Works the order out in a background worker', '// One search, shown when it is done.'); Object.assign(E.context, {Worker: undefined, setTimeout}); vm.runInContext(code + ';globalThis.solveCraft=solveCraft;', E.context);
  const own = await E.context.solveCraft(C).answer; assert.equal(own.plan.solution, undefined); assert.equal(typeof own.practice, 'function');
  let P = await own.practice({fn: 'start', args: [{seed: 9}]}); assert.equal(P.item.rarity, 'normal');
  const turn = await own.practice({fn: 'turn', args: [P]}); assert.deepEqual(Object.keys(turn).sort(), ['P', 'actions', 'guide', 'view']); assert.match(turn.guide.text, /Orb of Transmutation/); assert.equal(turn.guide.toGo, own.plan.expected);
  const next = await own.practice({fn: 'turn', args: [P, turn.guide.step]}); assert.equal(next.P.steps, 1); assert.equal(next.view.rarity, 'magic'); assert.ok(next.did.text.length > 5); assert.ok(next.actions.tools.length > 50);
  const outline = await own.practice({fn: 'outline'}); assert.ok(outline.lines.length >= 3);
  assert.equal((await own.practice({fn: 'compare', args: [P, {tool: 'orb:alch'}]})).known, true); assert.equal((await own.practice({fn: 'result', args: [next.P, {place: false}]})).finished, false);
  assert.equal((await own.practice({fn: 'undo', args: [next.P]})).P.steps, 0); assert.deepEqual(plain((await own.practice({fn: 'omen', args: [P, 'sin_exalt']})).P.omens), ['omen:sin_exalt']);
  await assert.rejects(own.practice({fn: 'nothing'}), /no such call/); own.close();
  // A craft without a plan: there is nothing to practise on, and the call says so (on the page as in the worker).
  { const life = b.mods.find(m => m.name === '+# to maximum Life' && !m.des), none = await E.context.solveCraft(Object.assign(E.planContext(b, [], [], [E.flatten(life, 0)], 5, 'normal', 'custom', {basePrice: 5}), {league: 'challenge'})).answer;
    assert.equal(none.plan.ok, false); await assert.rejects(none.practice({fn: 'start', args: [{seed: 1}]}), /no craft to practise on yet/); }
  // With a worker: the call goes to it under a number of its own, and its answer comes back to the one who asked.
  const sent = []; class Mock { postMessage(m) { sent.push(m); setTimeout(() => this.onmessage({data: m.practice ? (m.practice.fn === 'bad' ? {id: m.id, error: 'x'} : {id: m.id, answers: {echo: m.practice}}) : {id: 1, solved: {plan: {ok: true, expected: 1}}}}), 1); } terminate() {} }
  Object.assign(E.context, {Worker: Mock}); vm.runInContext(code + ';globalThis.solveCraft=solveCraft;', E.context);
  const far = await E.context.solveCraft(Object.assign(C, {recipe: {base: '1', rest: [82, C.start, C.targets, [], 'custom', {basePrice: 5}]}})).answer;
  assert.deepEqual(plain(await Promise.all([far.practice({fn: 'view', args: [1]}), far.practice({fn: 'guide', args: [2]})])), [{echo: {fn: 'view', args: [1]}}, {echo: {fn: 'guide', args: [2]}}]); await assert.rejects(far.practice({fn: 'bad'}));
  assert.ok(sent.filter(m => m.practice).every(m => m.id > 1)); far.close();
  // The worker itself: it loads practice.js after the files it rests on, keeps the plan, and answers with what the same call gives on the page.
  const out = [], files = [], box = vm.createContext({setTimeout, clearTimeout, console, postMessage: m => out.push(m), atob});
  box.importScripts = (...names) => { files.push(...names); vm.runInContext(names.map(read).join('\n') + '\nglobalThis.PRICES=PRICES;', box); }; vm.runInContext(read('solve-worker.js'), box);
  const order = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map(m => m[1]); assert.ok(files.includes('practice.js') && order.includes('practice.js')); assert.ok(order.indexOf('practice.js') > order.indexOf('plan-view.js') && order.indexOf('practice.js') > order.indexOf('item-reader.js'));
  assert.ok(files.indexOf('practice.js') > files.indexOf('plan-view.js'));
  const {loaded, byName, meta, rates, display, league, ts, basePrice} = E.PRICES; box.onmessage({data: {id: 7, args: {base: '1', rest: [82, C.start, C.targets, [], 'custom', {}]}, league: 'challenge', prices: plain({loaded, byName, meta, rates, display, league, ts, basePrice}), options: {trials: 0}}});
  for (let k = 0; k < 6000 && !out.some(m => m.solved || m.error); k++) await new Promise(done => setTimeout(done, 5));
  const said = fn => { box.onmessage({data: {id: 20, practice: fn}}); const m = out.filter(x => x.id === 20).pop(); assert.equal(m.error, undefined, m.error); structuredClone(m.answers); return plain(m.answers); };
  const here = E.practicePlan(E.context.V.planForPage(C, {trials: 0}).plan), there = said({fn: 'start', args: [{seed: 9}]});
  assert.deepEqual(there, plain(E.practiceStart(here.C, {seed: 9}))); assert.deepEqual(said({fn: 'turn', args: [there, {tool: 'orb:gtransmute'}]}), plain(E.practiceCall(here.C, here, {fn: 'turn', args: [there, {tool: 'orb:gtransmute'}]})));
  // (The outline is worked out in parts behind the plan. Whoever asks for it gets it when it is there, and other calls are answered meanwhile. A word that the player is about to practise has no answer.)
  box.onmessage({data: {id: 30, practice: {fn: 'outline'}}}); const count = out.length; box.onmessage({data: {practice: {soon: true}}}); assert.equal(out.length, count); assert.deepEqual(said({fn: 'start', args: [{seed: 9}]}), there);
  for (let k = 0; k < 2000 && !out.some(m => m.id === 30); k++) await new Promise(done => setTimeout(done, 5)); assert.deepEqual(plain(out.find(m => m.id === 30).answers), plain(E.practiceOutline(here)));
  box.onmessage({data: {id: 21, practice: {fn: 'nothing'}}}); assert.match(out.filter(x => x.id === 21).pop().error, /no such call/);
  // Asked before there is a plan, the worker says so and does not break.
  const early = [], young = vm.createContext({setTimeout, clearTimeout, console, postMessage: m => early.push(m), atob}); young.importScripts = (...names) => vm.runInContext(names.map(read).join('\n'), young); vm.runInContext(read('solve-worker.js'), young);
  young.onmessage({data: {id: 3, practice: {fn: 'start', args: [{}]}}}); assert.match(early.pop().error, /no craft to practise on yet/);
});

test('100% is said only of what is certain, wherever a chance is shown', () => {
  const {E, C: old} = CRAFTS['a step before the reveal'](), b = old.base, des = E.flatten(b.mods.find(m => m.id === '5732'), 0), chance = v => vm.runInContext(`pvChance(${v})`, E.context);
  assert.deepEqual([0, 0.004, 0.005, 0.994, 0.995, 0.996, 0.9975, 0.9999999, 1 - 1e-12, 1].map(chance), ['0%', 'under 1%', '1%', '99%', 'over 99%', 'over 99%', 'over 99%', 'over 99%', '100%', '100%']);
  for (const [typed, said] of [[0.996, 'over 99%'], [1, '100%']]) {
    const PL = E.practicePlan(E.context.V.planForPage(craft(E, b, {level: 75, want: [des], leftovers: true, desChance: typed}), {trials: 0}).plan), C = PL.C; let P = E.practiceStart(C, {seed: 1}), seen = false;
    for (let i = 0; i < 40 && !seen; i++) { const g = E.practiceGuide(C, PL, P); if (!g.step) break; if (g.step.tool === 'reveal') { seen = true; assert.ok(g.then[0].startsWith(said + ' '), g.then[0]); assert.equal(g.then.length, typed === 1 ? 1 : 2); } P = E.practiceDo(C, P, g.step, PL).P; }
    assert.ok(seen); assert.ok(E.practiceOutline(PL).lines.find(l => l.part === 'bone').text.includes(`${said} of the time`));
  }
});
