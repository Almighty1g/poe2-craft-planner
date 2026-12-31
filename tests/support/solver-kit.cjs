'use strict';
// What the three files of solver tests share: the engines per market, the crafts they keep coming back to, and the
// two measures of agreement. (tests/solver.test.cjs, tests/solver-random.test.cjs, tests/solver-steps.test.cjs)
const {createEngine, planItem} = require('../../engine.cjs');
const {prng, pick, randomCraft: awkwardCraft, contextOf} = require('./random-crafts.cjs');
const {market, MARKETS} = require('./markets.cjs'), vm = require('node:vm');

// POE2_CHECK_SEED=n runs the random parts on other crafts (used for the verification rounds).
const SHIFT = Number(process.env.POE2_CHECK_SEED || 0) * 1000003;
const engineFor = name => { const E = createEngine(); market(E, name); return E; };
const baseNamed = (E, name) => Object.values(E.BASES).find(b => b.name === name);
const LIFE = '+# to maximum Life', FIRE = '+#% to Fire Resistance', COLD = '+#% to Cold Resistance', MANA = '+# to maximum Mana';
const GREATER = 'Omen of Greater Exaltation';
function ringCraft(E, opts = {}) {
  const ring = baseNamed(E, 'Ring'), t = (name, tier) => E.flatten(ring.mods.find(m => m.name === name && !m.des), tier);
  return Object.assign(E.planContext(ring, [], [], [t(LIFE, 2), t(FIRE, 2)], 82, 'normal', 'custom', opts), {league: 'challenge'});
}
// Every playing-out in these tests gets a minute at most. A sound plan needs a few seconds; a broken one could run
// for hours, and then the test should fail ("not every trial finished"), not hang.
const GUARD = {maxMs: 60000};
// How many modifiers of a position are only counted, not named: other modifiers, crafted, desecrated and fractured
// ones among them. Each takes its group out of the pool for later rolls, and the search does not know which group, so
// the chances it lists are exact only for a position without any.
const onlyCounted = s => ['j', 'jc', 'jd', 'jf'].reduce((n, bag) => n + s[bag].prefix + s[bag].suffix, 0);
// The solver's number and the simulated mean agree when they are within four standard errors plus 2 per cent.
const agrees = (expected, sim) => Math.abs(sim.mean - expected) <= 4 * sim.standardError + 0.02 * expected;
// The same for crafts drawn at random. Some have a rare and very dear turn (buying the item again) that none of the tries
// may take; their own spread is then far too small. So the plan's counts too: the larger of the two. chance: how far off
// the average may be, as a part of the cost; a comparison is telling when that is small.
function agreesWithPlan(E, plan, sim) {
  const chance = 4 * Math.max(sim.standardError, E.solverSpread(plan.solution) / Math.sqrt(sim.completed)) + 0.02 * plan.expected;
  return {ok: Math.abs(sim.mean - plan.expected) <= chance, chance: chance / plan.expected};
}

function randomCraft(E, R) {
  const bases = Object.values(E.BASES).filter(b => E.weightsKnown(b)), base = pick(R, bases), ilvl = pick(R, [44, 64, 75, 82, 82]), side = base.jewel ? 2 : 3;
  const usable = base.mods.filter(m => !m.des && !m.essOnly && !m.blood && !m.tree && m.tiers.some(t => t.ilvl <= ilvl)), targets = [];
  for (let tries = 0, want = 1 + Math.floor(R() * 3); tries < 30 && targets.length < want; tries++) {
    const m = pick(R, usable);
    if (targets.some(t => t.id === m.id || (t.groups || []).some(g => (m.groups || []).includes(g))) || targets.filter(t => t.type === m.type).length >= side) continue;
    // Not the very rarest tiers, so that the plan can be played out a few hundred times in a test.
    const tiers = m.tiers.map((t, i) => i).filter(i => m.tiers[i].ilvl <= ilvl), from = Math.min(tiers.length - 1, 1 + Math.floor(R() * 3));
    targets.push(E.flatten(m, tiers[from]));
  }
  return {base, ilvl, targets};
}

const MACE = ['#% increased Physical Damage', 'Adds # to # Physical Damage', '#% increased Physical Damage, +# to Accuracy Rating',
  '#% increased Attack Speed', '#% increased Critical Hit Chance', '+# to Level of all Melee Skills'];
// A two-hand mace of item level 79; tiers[i] is the wanted tier of MACE[i] (1 is the best), 0 leaves it out.
function maceCraft(E, tiers, basePrice) {
  const mace = baseNamed(E, 'Two Hand Mace');
  const targets = MACE.map((name, i) => tiers[i] ? E.flatten(mace.mods.find(m => m.name === name && !m.des), tiers[i] - 1) : null).filter(Boolean);
  return Object.assign(E.planContext(mace, [], [], targets, 79, 'normal', 'custom', {basePrice}), {league: 'challenge'});
}

// Every step the plan can take from the items it can reach: [{rarity, kind, tools}].
function stepsOf(E, plan) {
  const R = plan.solution, seen = new Set([R.start]), queue = [R.start], out = [];
  while (queue.length) {
    const i = queue.pop(), a = R.choice[i]; if (!a) continue;
    out.push({rarity: R.states[i].r, kind: R.menu[a.m].kind, tools: E.solverTools(R.menu[a.m])});
    for (let k = 0; k < a.to.length; k++) if (!seen.has(a.to[k])) { seen.add(a.to[k]); queue.push(a.to[k]); }
  }
  return out;
}

// A method is a claim to check, never a rule. The solver is not told about it: the test states a craft and prices
// under which the method should pay, and asserts that the plan the solver finds contains it and costs less with it.

// One Exalted Orb adds two modifiers. The solver keeps the item in between (it owes one more modifier and has a
// single, forced step) as a position of its own, builds the step from the plain orb's and lists only where it ends.

const modifiersOn = s => s.t.reduce((n, x) => n + x, 0) + s.b.reduce((n, x) => n + x, 0) + ['j', 'jc', 'jd', 'jf'].reduce((n, f) => n + s[f].prefix + s[f].suffix, 0);

// Players rarely roll the hard modifier themselves: they buy a Magic base that has it, or a base with a fractured
// modifier, and when the craft goes wrong they buy another. With a typed price for "another item like the starting
// one" the search can do the same.

const AGAIN = 'another item like the starting one';
function boughtRing(E, opts, lifeExtra) {
  const ring = baseNamed(E, 'Ring'), t = (name, tier, extra) => Object.assign(E.flatten(ring.mods.find(m => m.name === name && !m.des), tier), extra || {});
  return Object.assign(E.planContext(ring, [t(LIFE, 1, lifeExtra)], [], [t(FIRE, 3), t(COLD, 3)], 82, lifeExtra && lifeExtra.rare ? 'rare' : 'magic', 'finish', opts), {league: 'challenge'});
}

// What the Well of Souls offers is not published, so the planner has no chance of its own for a reveal. With a
// chance typed by the user (desChance: that one reveal offers the desecrated modifier asked for) the bone, the
// reveal and Omen of Light are steps of the search like any other. Without one the plan stops before the bone,
// leaves the slot open that the bone needs, and says what a try costs.

const BONE = 'Preserved Collarbone', NECRO = 'Omen of Dextral Necromancy', LIGHT = 'Omen of Light', ECHOES = 'Omen of Abyssal Echoes';
// A ring that is after Life, Fire Resistance and a desecrated suffix of the lord Kurgal.
function desRing(E, opts, more) {
  const ring = baseNamed(E, 'Ring'), t = (name, tier) => E.flatten(ring.mods.find(m => m.name === name && !m.des), tier);
  const wanted = E.flatten(ring.mods.find(m => m.des && m.type === 'suffix' && m.faction === 'Kurgal'), 0);
  const C = Object.assign(E.planContext(ring, (more && more.keep) || [], [], ((more && more.targets) || [t(LIFE, 2), t(FIRE, 2)]).concat([wanted]), 82, (more && more.rarity) || 'normal', more && more.keep ? 'finish' : 'custom', opts), {league: 'challenge'});
  return {C, wanted};
}

// A plan played out on full items, trial by trial: for every item of the plan the share of finished crafts that
// passed through it, for every tool the share that used it and how many they used on average (with its standard
// error). Independent of the solver's own figures for the same things.
function playedThrough(E, C, S, trials, seed) {
  const policy = E.solverPolicy(C, S), rng = E.mulberry(seed), passed = new Map(), tools = new Map(); let finished = 0;
  for (let t = 0; t < trials; t++) {
    const trial = E.simTrial(C, policy, rng, {trace: true, maxActions: 400000});
    if (trial.status !== 'completed') continue;
    finished++;
    const ids = new Set([S.start]);
    for (const step of trial.trace) { const i = S.index.get(E.solverKey(E.solverPosition(S.M, step.state))); if (i != null) ids.add(i); }
    for (const i of ids) passed.set(i, (passed.get(i) || 0) + 1);
    for (const [key, count] of Object.entries(trial.counts)) {
      const name = E.context.solverToolName(key), x = tools.get(name) || {crafts: 0, sum: 0, squares: 0};
      if (count > 0) x.crafts++; x.sum += count; x.squares += count * count; tools.set(name, x);
    }
  }
  const share = {}, mean = {}, error = {};
  for (const [name, x] of tools) { share[name] = x.crafts / finished; mean[name] = x.sum / finished; error[name] = Math.sqrt(Math.max(0, x.squares / finished - mean[name] * mean[name]) / finished); }
  return {finished, passed: i => (passed.get(i) || 0) / finished, share, mean, error};
}
// What the list of a plan's steps has to be, whatever the craft (returns the tools named in listed steps):
// the start comes first; a finished item is listed, and every listed finished item can be come to from the start
// through listed items; from every listed item a listed way leads to a finished one; a tool of which a finished
// craft uses half a piece or more on average is in a listed step.
function checkListedSteps(assert, plan, what) {
  const steps = [...plan.steps], byId = new Map(steps.map(s => [s.id, s]));
  assert.equal(steps[0].id, plan.solution.start, `${what}: the start comes first`);
  assert.equal(byId.size, steps.length, `${what}: no item is listed twice`);
  for (const s of steps) assert.ok(s.chance > 0 && s.chance <= 1 + 1e-12, `${what}: ${s.item}: chance ${s.chance}`);
  assert.ok(Math.abs(steps[0].chance - 1) < 1e-12);
  // From the start through listed items.
  const fromStart = new Set([steps[0].id]), queue = [steps[0]];
  while (queue.length) for (const r of queue.pop().results || []) if (byId.has(r.to) && !fromStart.has(r.to)) { fromStart.add(r.to); queue.push(byId.get(r.to)); }
  assert.deepEqual(steps.filter(s => s.done && !fromStart.has(s.id)).map(s => s.item), [], `${what}: every listed finished item can be come to from the start through listed items`);
  // To a finished item through listed items.
  const finishes = new Set(steps.filter(s => s.done).map(s => s.id));
  assert.ok(finishes.size > 0, `${what}: a finished item is listed`);
  for (let grew = true; grew;) { grew = false; for (const s of steps) if (!finishes.has(s.id) && (s.results || []).some(r => finishes.has(r.to))) { finishes.add(s.id); grew = true; } }
  assert.deepEqual(steps.filter(s => !finishes.has(s.id)).map(s => s.item), [], `${what}: from every listed item a listed way leads to a finished one`);
  // The tools.
  const named = new Set(steps.flatMap(s => s.tools || []));
  for (const [tool, count] of Object.entries(plan.expectedCounts)) if (count >= 0.5) assert.ok(named.has(tool), `${what}: ${tool} (${count.toFixed(2)} per finished craft) is in a listed step`);
  return named;
}

// The search's results for one of its steps on a real item against the rule functions'. A mark step of the search
// names a class of modifier; on the item it is the first modifier of that class. (False: no step there, by both.)
function stepAgainstRules(assert, P, C, G, st, a) {
  const M = G.M, s = P.solverPosition(M, st), mine = P.solverOutcomes(M, s, a), why = `${st.mods.map(m => m.name).join(' | ')}; ${P.solverStepText(a)}`;
  let real = a;
  if (a.kind === 'mark') { const m = P.context.solverMarkTarget(M, st, a.cls); if (!m) { assert.equal(mine, null, `no modifier of that class, so no step: ${why}`); return false; } real = Object.assign({}, a, {modId: m.id}); }
  if (P.craftRefusal(C, st, real)) { assert.equal(mine, null, `refused by the rules, so no step: ${why}`); return false; }
  // One step the search can leave out: a lich omen with a bone on the Mark's place, on a side where no wanted modifier of that lord can come, and where every modifier of that lord is of a kind
  // that an ordinary modifier can be of. The rules look at what is on the item; the search knows only how many others there are. It could bring nothing but a modifier nobody asked for.
  if (!mine && a.kind === 'desecrate' && a.side === 'mark' && a.lord) {
    const least = P.CLIENT_FACTS.bones[a.bone].minModLevel, mods = C.base.mods.filter(m => m.des && m.faction === a.lord && m.type === s.am && m.tiers.some(t => t.ilvl >= least && t.ilvl <= C.itemLvl)), kinds = new Set(C.base.mods.filter(m => !m.des).flatMap(m => m.groups));
    assert.ok(mods.length && mods.every(m => m.groups.some(g => kinds.has(g))), `left out only where the search can't tell: ${why}`); assert.ok(P.craftOutcomes(C, st, a).every(o => !P.solverDone(M, P.solverPosition(M, P.craftResultState(st, o))))); return false;
  }
  assert.ok(mine, `allowed by the rules: ${why}`);
  const want = new Map(), got = new Map();
  for (const o of P.craftOutcomes(C, st, real)) { const k = P.solverKey(P.solverPosition(M, P.craftResultState(st, o))); want.set(k, (want.get(k) || 0) + o.p); }
  for (const [p, u] of mine) { const k = P.solverKey(u); got.set(k, (got.get(k) || 0) + p); }
  assert.deepEqual([...got.keys()].sort(), [...want.keys()].sort(), why);
  for (const [k, p] of want) assert.ok(Math.abs(p - got.get(k)) < 1e-9, `${why}: ${got.get(k)} listed, ${p} by the rules`);
  return true;
}

// Every step of a plan on real items against the rule functions: walks along the plan and takes, on every new item, all results
// the rules know for the plan's step there. Each has to be one of the results that the plan gives for it. steps: how many items,
// no more than a third of them with a step of one kind, so that the rare kinds come up too.
// Returns {items, results, kinds: how often a step of each kind was looked at}.
function foreseen(assert, E, C, plan, {steps = 300, seed = 1, what = ''} = {}) {
  const S = plan.solution, policy = E.solverPolicy(C, S), rng = E.mulberry(seed), seen = new Set(), kinds = {}; let st = E.craftStart(S.C), results = 0;
  for (let walk = 0; walk < 40 * steps && seen.size < steps; walk++) {
    const key = E.solverKey(E.solverPosition(S.M, st)), a = E.solverNextAction(S.C, policy, st);
    if (a.kind === 'terminal') { assert.ok(a.status === 'completed' || S.lost && a.status === 'ruined', `${what}: ${a.reason} on ${key}`); st = E.craftStart(S.C); continue; }      // (S.lost: a riskier plan for one item, which can end with the item ruined)
    const outs = E.craftOutcomes(S.C, st, a).filter(o => o.p > 0), full = key + '|' + st.mods.map(m => `${m.id}.${m.ti}${m.mark || ''}`).sort().join(' '), kind = a.kind === 'chaos' && a.removal === 'whittle' ? 'whittle' : a.kind;
    if (!seen.has(full) && (kinds[kind] || 0) < steps / 3) {
      seen.add(full); const i = S.index.get(key), to = new Set(S.choice[i].to); kinds[kind] = (kinds[kind] || 0) + 1;
      for (const o of outs) { results++; const u = E.solverPosition(S.M, E.craftResultState(st, o)); if (E.solverDone(S.M, u)) continue; const j = S.index.get(E.solverKey(u)); assert.ok(j != null && to.has(j), `${what}: ${E.solverStepText(a)} on ${key} gives ${E.solverKey(u)}, which the plan does not foresee`); }
    }
    let r = rng(), next = outs[outs.length - 1]; for (const o of outs) { r -= o.p; if (r < 0) { next = o; break; } } st = E.craftResultState(st, next);
  }
  return {items: seen.size, results, kinds};
}
// A small base made up for a test: every modifier has groups of its own. mods: [id, side, [[level, weight], ...], more], more: other
// fields of the modifier (a desecrated one, one that only an essence gives).
function madeUpBase(name, mods) {
  return {name, mods: mods.map(([id, type, tiers, more = {}]) => ({id, name: 'mod ' + id, type, groups: ['g' + id], tags: [], tiers: tiers.map(([ilvl, weight], i) => ({t: 'T' + (i + 1), ilvl, weight, val: `${id} T${i + 1}`})), ...more}))};
}
// A plan on such a base worked out on full items: every item it can come to, by the rule functions, and the cost of each from
// the equations. endless: the items from which no line of results ends.
function onFullItems(E, C, plan, most = 20000) {
  const S = plan.solution, policy = E.solverPolicy(C, S), at = new Map(), items = [], rows = [], key = st => JSON.stringify([st.rarity, st.pending || 0, st.owed || 0, st.runes || 0, st.mods.map(m => [m.id, m.type, m.ti, !!m.fractured, !!m.crafted, m.mark || 0]).sort()]);
  const place = st => { const k = key(st); let i = at.get(k); if (i == null) { i = items.length; at.set(k, i); items.push(st); } return i; }; place(E.craftStart(S.C));
  for (let i = 0; i < items.length; i++) {
    if (items.length > most) return {tooLarge: true};
    const a = E.solverNextAction(S.C, policy, items[i]); if (a.kind === 'terminal') { if (a.status !== 'completed') return {stuck: a.reason}; rows.push(null); continue; }
    const to = new Map(); for (const o of E.craftOutcomes(S.C, items[i], a)) if (o.p > 0) { const j = place(E.craftResultState(items[i], o)); to.set(j, (to.get(j) || 0) + o.p); }
    const stay = to.get(i) || 0; to.delete(i); rows.push({price: Object.entries(a.ledger).reduce((n, [k, q]) => n + q * S.C.p(k), 0) / (1 - stay), to: [...to].map(([j, p]) => [j, p / (1 - stay)])});
  }
  const ends = new Uint8Array(items.length); rows.forEach((r, i) => { if (!r) ends[i] = 1; }); for (let grew = true; grew;) { grew = false; for (let i = items.length - 1; i >= 0; i--) if (!ends[i] && rows[i].to.some(([j]) => ends[j])) { ends[i] = 1; grew = true; } }
  const endless = items.filter((_, i) => !ends[i]).map(st => st.mods.map(m => m.name).join(' | ')); if (endless.length) return {items: items.length, endless};
  const V = new Float64Array(items.length); for (let pass = 0; pass < 200000; pass++) { let far = 0; for (let i = items.length - 1; i >= 0; i--) { if (!rows[i]) continue; let v = rows[i].price; for (const [j, p] of rows[i].to) v += p * V[j]; far = Math.max(far, Math.abs(v - V[i]) / Math.max(1, v)); V[i] = v; } if (far < 1e-12) break; }
  return {items: items.length, endless, cost: V[0]};
}

// Steps written into flat arrays as the solver keeps them: for every place a list of [entry of the menu, [[place, chance], ...], how often (1)].
function flatOf(E, places) {
  const flat = vm.runInContext('new SolverFlat()', E.context); places.forEach((steps, i) => { flat.open(i, steps.length); for (const [m, to, again = 1] of steps) flat.add(m, to.map(x => x[0]), to.map(x => x[1]), 0, to.length, again); }); flat.close(); return flat;
}
// The numbers of the steps of place i.
const stepsAt = (flat, i) => Array.from({length: flat.count[i]}, (_, k) => flat.from[i] + k);
// Where step u leads: the places.
const leadsTo = (flat, u) => { const to = []; flat.each(u, j => { to.push(j); }); return to; };
// The graph G with only the steps that allowed(item, step, step's number) lets pass: the same items, their steps written into flat arrays of their own.
function onlySteps(E, G, allowed) {
  const X = E.context, from = G.flat, flat = new from.constructor(new G.room.constructor());
  for (let i = 0; i < G.keys.length; i++) {
    const keep = []; for (let u = from.from[i], end = u + from.count[i]; u < end; u++) if (allowed(G.stateAt(i), G.menu[from.entry(u)], i)) keep.push(u); flat.open(i, keep.length);
    for (const u of keep) { const to = [], p = []; from.each(u, (j, q) => { to.push(j); p.push(q); }); flat.add(from.entry(u), to, p, 0, to.length, from.again(u)); }
  }
  flat.place(G.keys.length); flat.close(); return Object.assign(Object.create(Object.getPrototypeOf(G)), G, {flat, made: {read: new Map()}}, X.solverRun(X.solverSafeWork(flat, G.done, null, null, false)));
}

// What the cheapest plan costs that the search has found: this one, or the one that it gave up for a simple plan (plan.simple). What is said of "never dearer" is said of that one.
const leastFound = plan => plan.simple ? plan.simple.cheapest.expected : plan.expected;

module.exports = {leastFound, flatOf, stepsAt, leadsTo, onlySteps, foreseen, madeUpBase, onFullItems, playedThrough, checkListedSteps, stepAgainstRules, createEngine, planItem, prng, pick, awkwardCraft, contextOf, market, MARKETS, SHIFT, engineFor, baseNamed, LIFE, FIRE, COLD, MANA, GREATER, ringCraft, GUARD, onlyCounted, agrees, agreesWithPlan, randomCraft, MACE, maceCraft, stepsOf, modifiersOn, AGAIN, boughtRing, BONE, NECRO, LIGHT, ECHOES, desRing};
