'use strict';
// A craft that gets easier never costs more. A plan for the harder craft is a plan for the easier one at no more cost, so whenever the search ends with a higher number
// for the easier craft it has missed something. Five ways to make a craft easier: a higher reveal chance, a lower price for a tool, one more tool with a price, one tier
// lower on a wanted modifier ("that tier or better" then allows more), and one wanted modifier less where extra modifiers may stay on the item.
//
// What is compared is the plan's cost, with everything the page's search does. The search without levels is exact on its graph, and there the cost may not rise at all
// (EXACT: what the solving leaves). With Omen of Whittling the search goes by what it notes of the modifier levels, and what it notes hangs on the plan without the omen
// that it starts from (solverRolls): two crafts are then measured with slightly different rulers. There the cost may rise by LEVELS, one part in a thousand, and no more.
// (Measured when this was written: no rise at all in 148 such pairs, on rings and on real bases.)
//
// One case is no fault: the typed reveal chance is for the wanted modifier that rolls most often on its side (craft-engine.js, boneShare). A lower tier or one modifier
// less can change which one that is, and then the same typed number stands for other chances. So those two are only compared where no candidate's share changes.
// And a tool is only taken away where it has no built-in price to fall back on.
const test = require('node:test'), assert = require('node:assert/strict'), path = require('node:path');
const {exactRing, fluxRing} = require('./support/exact-rings.cjs'), {prng} = require('./support/random-crafts.cjs'), {setPrices} = require('./support/fixed-prices.cjs'), {crafts, load} = require('./bench/crafts.cjs');
const SHIFT = Number(process.env.POE2_CHECK_SEED || 0) * 1000003, EXACT = 1e-9, LEVELS = 0.001;
const SORTS = [{bone: 1, tiny: 1}, {bone: 1, tiny: 1, start: 1}, {bone: 1, small: 1, tiers: 1}, {bone: 1, tiny: 1, essences: 1}, {bone: 1, tiny: 1, fracture: 1, start: 1}, {bone: 1, tiny: 1, block: 1, tiers: 1}, {bone: 1, desecrate: 1, tiny: 1},
  {bone: 1, keen: 1, tiny: 1, tiers: 1}, {small: 1, tiers: 1, essences: 1}, {small: 1, tiers: 1, marks: 1}, {tiers: 1, fracture: 1}, {small: 1, start: 1, tiers: 1, essences: 1}];
const FLUX = [{tiny: 1}, {tiny: 1, bone: 1}, {tiny: 1, essences: 1}, {tiny: 1, bone: 1, start: 1}, {tiny: 1, fracture: 1, start: 1}];

// One comparison: [name, the easier craft's cost, the harder one's, was a search with levels in play]. A cost of Infinity: no plan.
function held(pairs, what, tally) {
  for (const [name, easier, harder, levels] of pairs) { tally.pairs++; if (levels) tally.levels++; if (harder === Infinity) continue; const rise = easier / harder - 1; if (rise > tally.worst) tally.worst = rise;
    assert.ok(rise <= (levels ? LEVELS : EXACT), `${name}: the easier craft costs ${easier}, the harder one ${harder}${levels ? ' (with the search with levels)' : ''}\n  ${what}`); }
}
const shares = (X, C) => JSON.stringify(X.boneCandidates(C).map(t => [t.id, t.type, X.boneShare(C, t).share]).sort());

function ringPairs(R, x) {
  const {E, C} = x, X = E.context, P0 = {...E.PRICES.byName}, pick = list => list[Math.floor(R() * list.length)], T = C.plan.targets, pairs = [];
  const opts = more => { const o = {leftovers: C.leftovers, basePrice: C.basePrice, startPrice: C.startPrice, atLeast: C.atLeast, desChance: C.desChance, ...more}; for (const k of Object.keys(o)) if (o[k] == null) delete o[k]; return o; };
  const build = (targets, more) => Object.assign(E.planContext(C.base, C.plan.keepers, C.plan.junk, targets, C.itemLvl, C.plan.rarity, C.mode, opts(more)), {league: 'challenge'});
  const solve = (targets, more, prices) => { setPrices(E, prices || P0, {}); try { if (Object.keys(P0).some(t => (prices || P0)[t] == null && E.priceSource(t) !== 'guess')) return null; const c = build(targets, more); if (E.craftGoalError(c)) return null;
    const p = E.solvePlan(c, {simple: false}); return p.ok && (p.guessedPrices || []).length ? null : {cost: p.ok ? p.expected : Infinity, levels: !!(p.ok && p.whittling && p.whittling.searched), C: c}; } finally { setPrices(E, P0, {}); } };
  const base = solve(T, {}); if (!base || base.cost === Infinity) return null; const both = (name, easier, harder) => { if (easier && harder) pairs.push([name, easier.cost, harder.cost, easier.levels || harder.levels]); };
  if (C.desChance != null) both('a higher reveal chance', solve(T, {desChance: Math.min(1, C.desChance * 1.5)}), base);
  const tools = Object.keys(P0).filter(t => t !== 'Exalted Orb'); for (let j = 0; j < 2; j++) { const t = pick(tools); both(`${t} at half the price`, solve(T, {}, {...P0, [t]: P0[t] / 2}), base); }
  for (let j = 0; j < 2; j++) { const t = pick(tools); both(`with ${t}, against without`, base, solve(T, {}, {...P0, [t]: null})); }
  const more = T.filter(t => !t.des && !t.bone && (C.base.mods.find(m => m.id === t.id && m.type === t.type && !m.des) || {tiers: []}).tiers.length > X.simTier(t) + 1);
  if (more.length) { const t = pick(more), m = C.base.mods.find(m => m.id === t.id && m.type === t.type && !m.des), lower = solve(T.map(u => u === t ? E.flatten(m, X.simTier(t) + 1) : u), {}); if (lower && shares(X, lower.C) === shares(X, base.C)) both(`${t.id} one tier lower`, lower, base); }
  if (T.length > 1 && C.atLeast == null) { const t = pick(T), full = solve(T, {leftovers: true}), less = solve(T.filter(u => u !== t), {leftovers: true}); if (full && less && JSON.stringify(JSON.parse(shares(X, full.C)).filter(s => s[0] !== t.id)) === shares(X, less.C)) both(`without ${t.id}, extras may stay`, less, full); }
  return pairs;
}

for (const [name, seed, rings, make] of [['without Omen of Whittling', 811, 40, (R, k) => exactRing(R, {nowhittle: 1, ...SORTS[k % SORTS.length]})], ['with Omen of Whittling', 812, 30, (R, k) => exactRing(R, SORTS[k % SORTS.length])],
  ['with Fluxes and bones', 813, 24, (R, k) => fluxRing(R, {...(k % 2 ? {whittle: 1} : {}), ...FLUX[k % FLUX.length]})]])
  test(`made-up rings ${name}: no easier craft costs more`, t => {
    const R = prng(seed + SHIFT), tally = {rings: 0, pairs: 0, levels: 0, worst: 0}; for (let k = 0; tally.rings < rings && k < 40 * rings; k++) {
      const x = make(R, k); if (!x || x.C.start.mods.some(m => m.unrevealed)) continue; const pairs = ringPairs(R, x); if (!pairs) continue; tally.rings++; held(pairs, x.what, tally); }
    t.diagnostic(JSON.stringify(tally)); assert.ok(tally.pairs > 3 * rings, JSON.stringify(tally));
  });

// Crafts of the bench, on real bases with their own prices, each with a typed reveal chance and with prices for the Fluxes besides.
const MIDDLE = ['general-1007', 'general-1021', 'general-1035', 'general-1105'], FLUXES = {'Blazing Flux': 25, 'Chilling Flux': 27.1, 'Crackling Flux': 24.7, 'Void Flux': 38.7};
test('crafts of the bench on real bases: no easier craft costs more', t => {
  const {one} = load(path.join(__dirname, '..')), R = prng(814 + SHIFT), pick = list => list[Math.floor(R() * list.length)], tally = {crafts: 0, pairs: 0, levels: 0, worst: 0};
  for (const name of MIDDLE) {
    const c0 = crafts.find(c => c.name === name), craft = {...c0, desChance: 0.2, prices: {...c0.prices, ...FLUXES}}, seen = {};
    const solve = (change, key) => { if (key && seen[key]) return seen[key]; const {E, C} = one({...craft, ...change}); if (E.craftGoalError(C)) return null; const p = E.solvePlan(C, {maxMs: 0, simple: false}), out = {cost: p.ok ? p.expected : Infinity, levels: !!(p.ok && p.whittling && p.whittling.searched), E, C, guessed: p.ok && (p.guessedPrices || []).length > 0}; if (key) seen[key] = out; return out; };
    const base = solve({}, 'base'); if (!base || base.cost === Infinity || base.guessed) continue; tally.crafts++; const pairs = [], both = (what, easier, harder) => { if (easier && harder && !easier.guessed && !harder.guessed) pairs.push([what, easier.cost, harder.cost, easier.levels || harder.levels]); };
    both('a reveal chance of 40% against 20%', solve({desChance: 0.4}), base); both('a reveal chance of 20% against none', base, solve({desChance: undefined}));
    const tools = Object.keys(base.E.PRICES.byName).filter(n => n !== 'Exalted Orb' && base.E.PRICES.byName[n] > 0), fallen = n => { const {E} = one({...craft, prices: {...craft.prices, [n]: null}}); return E.priceSource(n) !== 'guess'; };
    { const n = pick(tools); both(`${n} at half the price`, solve({prices: {...craft.prices, [n]: base.E.PRICES.byName[n] / 2}}), base); }
    { const n = pick(tools.filter(n => /Flux|Omen|Essence|bone/i.test(n))); if (n && !fallen(n)) both(`with ${n}, against without`, base, solve({prices: {...craft.prices, [n]: null}})); }
    both('with the Fluxes, against without', base, solve({prices: {...c0.prices, ...Object.fromEntries(Object.keys(FLUXES).map(n => [n, null]))}}));
    const lowerable = craft.want.map((w, i) => i).filter(i => !craft.want[i][2] && (base.C.base.mods.find(m => String(m.id) === craft.want[i][0] && !m.des) || {tiers: []}).tiers.length > craft.want[i][1] + 1);
    if (lowerable.length) { const i = pick(lowerable), lower = solve({want: craft.want.map((w, j) => j === i ? [w[0], w[1] + 1] : w)}); if (lower && shares(lower.E.context, lower.C) === shares(base.E.context, base.C)) both(`wanted modifier ${i + 1} one tier lower`, lower, base); }
    if (craft.want.length > 1) { const i = Math.floor(R() * craft.want.length), id = craft.want[i][0], full = solve({leftovers: true}), less = solve({leftovers: true, want: craft.want.filter((w, j) => j !== i)});
      if (full && less && JSON.stringify(JSON.parse(shares(full.E.context, full.C)).filter(s => String(s[0]) !== id)) === shares(less.E.context, less.C)) both(`without wanted modifier ${i + 1}, extras may stay`, less, full); }
    held(pairs, name, tally);
  }
  t.diagnostic(JSON.stringify(tally)); assert.ok(tally.crafts >= 4 && tally.pairs >= 18, JSON.stringify(tally));
});
