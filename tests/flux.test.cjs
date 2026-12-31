'use strict';
// The four Fluxes (docs/review/remaining-mechanics.md, section 23): the rules, the separate checker, the search and its lower limit against the cheapest craft there is, and what a plan says.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const {createEngine} = require('../engine.cjs');
const {prng} = require('./support/random-crafts.cjs');
const {priced, baseNamed, modNamed, craft, plain, CRAFTS} = require('./support/page-kit.cjs');
const {MARKETS} = require('./support/markets.cjs');
const {exactCraft, solveExact} = require('./support/exact-craft.cjs');
const {fluxRing} = require('./support/exact-rings.cjs');
const bridge = require('./checker/bridge.cjs');

const SHIFT = Number(process.env.POE2_CHECK_SEED || 0) * 1000003, FLUXES = {'Blazing Flux': 25, 'Chilling Flux': 27, 'Crackling Flux': 24.7, 'Void Flux': 38.7};
const FIRE = '+#% to Fire Resistance', COLD = '+#% to Cold Resistance', STORM = '+#% to Lightning Resistance', CHAOS = '+#% to Chaos Resistance', LIFE = '+# to maximum Life';
const item = (mods, rarity = 'rare') => ({rarity, mods, corrupted: false, sanctified: false, mirrored: false});
const flux = (E, C, tool) => E.craftMenu(C).find(a => a.tool === tool);

test('what a Flux makes: the same tier among the elements, for chaos the tier of the table, and the modifier stays crafted', () => {
  const E = priced({}), ring = baseNamed(E, 'Ring'), C = craft(E, ring, {want: [E.flatten(modNamed(ring, FIRE), 0)]}), mod = (n, ti, more) => E.sMod(modNamed(ring, n), ti, more), made = (tool, m) => { const o = E.craftOutcomes(C, item([m]), flux(E, C, tool)); assert.equal(o.length, 1); assert.equal(o[0].p, 1); assert.equal(o[0].removed, m); return o[0].added; };
  for (let ti = 0; ti < 8; ti++) {
    for (const [from, tool, to] of [[COLD, 'Blazing Flux', FIRE], [STORM, 'Blazing Flux', FIRE], [FIRE, 'Chilling Flux', COLD], [FIRE, 'Crackling Flux', STORM], [COLD, 'Crackling Flux', STORM]]) { const got = made(tool, mod(from, ti)); assert.equal(got.id, modNamed(ring, to).id); assert.equal(got.ti, ti); }
    for (const from of [FIRE, COLD, STORM]) { const got = made('Void Flux', mod(from, ti)); assert.equal(got.id, modNamed(ring, CHAOS).id); assert.equal(got.ti, [0, 1, 1, 2, 2, 3, 4, 5][ti]); }
  }
  assert.equal(made('Blazing Flux', mod(COLD, 2, {crafted: true})).crafted, true); assert.equal(made('Blazing Flux', mod(COLD, 2)).crafted, false);
  // Two that it can take: each half the time. On a Magic item as well.
  const two = E.craftOutcomes(C, item([mod(COLD, 1), mod(STORM, 3), mod(LIFE, 0)]), flux(E, C, 'Blazing Flux')); assert.deepEqual(plain(two.map(o => [o.p, o.added.ti])), [[0.5, 1], [0.5, 3]]); assert.equal(E.craftRefusal(C, item([mod(COLD, 1)], 'magic'), flux(E, C, 'Blazing Flux')), null);
  const {shield} = {shield: baseNamed(E, 'Shield (STR)')}, D = craft(E, shield, {want: [E.flatten(modNamed(shield, FIRE), 0)]}), most = E.craftOutcomes(D, item([E.sMod(modNamed(shield, '+#% to Maximum Cold Resistance'), 1)]), flux(E, D, 'Void Flux')); assert.equal(most[0].added.id, modNamed(shield, '+#% to Maximum Chaos Resistance').id); assert.equal(most[0].added.ti, 1);
});

test('what it refuses: nothing to change, a fractured modifier, a type that is there, a level above the item\'s, and a desecrated modifier it could take', () => {
  const E = priced({}), ring = baseNamed(E, 'Ring'), at = level => craft(E, ring, {want: [E.flatten(modNamed(ring, LIFE), 5)], level}), C = at(82), mod = (n, ti, more) => E.sMod(modNamed(ring, n), ti, more), says = (tool, mods, X = C, rarity) => E.craftRefusal(X, item(mods, rarity), flux(E, X, tool));
  assert.equal(says('Blazing Flux', [mod(LIFE, 0)]), 'nothing_to_convert'); assert.equal(says('Blazing Flux', [mod(CHAOS, 0)]), 'nothing_to_convert'); assert.equal(says('Blazing Flux', [mod('+#% to all Elemental Resistances', 0)]), 'nothing_to_convert'); assert.equal(says('Blazing Flux', [], C, 'normal'), 'wrong_rarity_for_orb');
  assert.equal(says('Blazing Flux', [mod(COLD, 0, {fractured: true})]), 'nothing_to_convert'); assert.equal(says('Blazing Flux', [mod(FIRE, 5), mod(COLD, 0)]), 'flux_type_already_there'); assert.equal(says('Blazing Flux', [mod(FIRE, 5, {fractured: true}), mod(COLD, 0)]), 'flux_type_already_there');
  // With a fractured one beside it the other is the only one that it can take.
  assert.equal(E.craftOutcomes(C, item([mod(COLD, 0, {fractured: true}), mod(STORM, 0)]), flux(E, C, 'Blazing Flux')).length, 1);
  assert.equal(says('Chilling Flux', [mod(FIRE, 3)], at(48)), 'flux_above_item_level'); assert.equal(says('Chilling Flux', [mod(FIRE, 3)], at(50)), null); assert.equal(says('Void Flux', [mod(FIRE, 4)], at(40)), 'flux_above_item_level');
  const both = E.sMod(ring.mods.find(m => m.des && m.name === '+#% to Cold and Chaos Resistances'), 0); assert.equal(says('Blazing Flux', [both, mod(STORM, 0)]), 'flux_beside_unknown'); assert.equal(says('Chilling Flux', [both, mod(STORM, 0)]), null);
  assert.deepEqual(plain(E.craftMenu(craft(E, baseNamed(E, 'Ruby'), {want: []})).filter(a => a.kind === 'flux')), [], 'a jewel has no two of them'); for (const code of ['nothing_to_convert', 'flux_type_already_there', 'flux_above_item_level', 'flux_beside_unknown', 'flux_not_for_item']) assert.ok(E.context.CRAFT_REFUSAL_TEXT === undefined || E.context.CRAFT_REFUSAL_TEXT[code]);
});

test('the separate checker, with its own table, agrees on every Flux on random items', t => {
  const E = priced({}), R = prng(4711 + SHIFT), names = ['Ring', 'Amulet', 'Belt', 'Shield (STR)', 'Gloves (STR)'], tally = {allowed: 0, refused: 0, unsettled: 0};
  for (let k = 0; k < 1500; k++) {
    const base = baseNamed(E, names[k % names.length]), level = [82, 82, 60, 48, 25][Math.floor(R() * 5)], C = craft(E, base, {want: [], level}), pool = base.mods.filter(m => /Resistance/.test(m.name) && !m.essOnly && !m.blood && !m.tree).concat(base.mods.filter(m => !m.des && !m.essOnly && !m.blood && !m.tree).slice(0, 5)), mods = [];
    for (let n = 0; n < 5; n++) { const raw = pool[Math.floor(R() * pool.length)], m = E.sMod(raw, Math.floor(R() * raw.tiers.length), {crafted: !raw.des && R() < 0.15 && !mods.some(x => x.crafted), fractured: !raw.des && R() < 0.15 && !mods.some(x => x.fractured)}); if (raw.tiers[m.ti].ilvl <= level && !(m.des && mods.some(x => x.des)) && mods.filter(x => x.type === m.type).length < 3 && !mods.some(x => x.id === m.id || x.groups.some(g => m.groups.includes(g)))) mods.push(m); }
    for (const tool in FLUXES) { const same = bridge.compareAction(E, C, item(mods), flux(E, C, tool)); assert.ok(same.agree, `${tool} on ${mods.map(m => m.name).join(', ')} (${level}): ${JSON.stringify(same)}`); tally[!same.engineReason ? 'allowed' : /^flux-/.test(same.rule || '') ? 'unsettled' : 'refused']++; }
  }
  t.diagnostic(JSON.stringify(tally)); assert.ok(tally.allowed > 800 && tally.unsettled > 200 && tally.refused > 800, JSON.stringify(tally));
});

test('the facts are those of the client\'s table', {skip: !process.env.POE2_CLIENT_EXPORT && 'POE2_CLIENT_EXPORT is not set'}, () => {
  const E = createEngine(), load = n => JSON.parse(fs.readFileSync(path.join(process.env.POE2_CLIENT_EXPORT, n + '.json'), 'utf8')), mods = load('Mods'), rows = load('Expedition2ElementalModConversions'), ring = baseNamed(E, 'Ring'), columns = {FireMod: FIRE, ColdMod: COLD, LightningMod: STORM, ChaosMod: CHAOS};
  // Every tier of the planner's data by its numbers, not by its place.
  const at = (name, m) => modNamed(ring, name).tiers.findIndex(t => t.val.startsWith(`+${m.Stat1Value[0]}–${m.Stat1Value[1]}%`) && t.ilvl === m.Level), line = E.fluxLines(ring)[0]; let seen = 0;
  for (const r of rows.filter(r => /^Resist\d+$/.test(r.Id))) { const [fire, cold, storm, chaos] = Object.entries(columns).map(([c, n]) => at(n, mods[r[c]])); assert.ok(fire >= 0 && fire === cold && cold === storm, r.Id); assert.equal(line.chaosTier[fire], chaos, r.Id); seen++; } assert.equal(seen, 8);
});

// ---------- against the cheapest craft there is ----------
const SORTS = [{}, {start: 1}, {start: 1, crafted: 1}, {essences: 1}, {fracture: 1, start: 1}, {start: 1, nobase: 1}, {marks: 1}, {desecrate: 1}, {apart: 1}, {two: 1}, {low: 1}];
test('the search costs what the cheapest craft costs, on made-up rings with resistances of four kinds', t => {
  const R = prng(5150 + SHIFT), tally = {rings: 0, uses: 0, none: 0}; for (let k = 0; tally.rings < 60; k++) {
    const x = fluxRing(R, {tiny: 1, ...SORTS[k % SORTS.length]}); if (!x) continue; const {E, C, alike, what} = x, T = exactCraft(E, C, {alike, most: 2500}); if (T.tooLarge) continue; solveExact(E, T);
    const S = E.solverSolve(E.context.solverGraph(C, {levels: false}), null, {}), cost = S.certain ? S.expected : Infinity; if (cost === Infinity && T.cost === Infinity) { tally.none++; continue; } tally.rings++; assert.ok(Math.abs(cost / T.cost - 1) < 1e-9, `${what}: ${cost}, the cheapest craft ${T.cost}`); if (E.context.solverPlanMenu(S).some(a => a.kind === 'flux')) tally.uses++;
  }
  t.diagnostic(JSON.stringify(tally)); assert.ok(tally.uses > 25, JSON.stringify(tally));
});

test('with Omen of Whittling the lower limit is never above it, in every reading of what is open of the Fluxes', t => {
  const R = prng(6021 + SHIFT), tally = {rings: 0, checks: 0, open: 0, limit: 0}; for (let k = 0; tally.rings < 24; k++) {
    const x = fluxRing(R, {tiny: 1, whittle: 1, ...SORTS[k % 10]}); if (!x) continue; const {E, C, alike, what} = x, X = E.context, G = X.solverGraph(X.solverContext(C, {}), {}), S = E.solverSolve(G, null, {}); if (!S.certain || !G.whittles.length) continue;
    const open = G.M.flux.open, more = {flux: open.length > 0, marks: G.menu.some(a => a.kind === 'mark')}, bound = X.solverWhittleBound(G, S, more), L = X.solverLimit(G, S, more); if (!bound || L.least == null) continue; let some = false;
    for (const flux of open.length ? [null, 'plain', 'skip'] : [null]) { const T = exactCraft(E, C, {alike, most: 1500, flux, markAny: more.marks}); if (T.tooLarge) break; solveExact(E, T); some = true; tally.checks++; if (!flux) tally.limit += L.least / T.cost; for (const v of [bound.least, L.least]) assert.ok(v <= T.cost * (1 + 1e-8), `${what}: limit ${v}, ${flux || 'the rules'} ${T.cost}`); }
    if (some) { tally.rings++; if (open.length) tally.open++; }
  }
  t.diagnostic(`${JSON.stringify(tally)}; the limit is ${(100 * tally.limit / tally.rings).toFixed(1)} % of the cheapest craft`); assert.ok(tally.open > 5, JSON.stringify(tally));
});

test('the check finds a rule that is wrong: a Flux that always takes the resistance one would like it to take', () => {
  const R = prng(99), X = E => E.context; let found = 0; for (let k = 0; k < 40 && !found; k++) {
    const x = fluxRing(R, {tiny: 1, start: 1}); if (!x) continue; const {E, C, alike} = x, T = exactCraft(E, C, {alike, most: 2500}); if (T.tooLarge) continue; solveExact(E, T);
    const real = X(E).solverFluxOutcomes; X(E).solverFluxOutcomes = (M, s, to) => { const out = real(M, s, to); return out && out.length > 1 ? [[1, ...(out.find(o => o[2].includes('hits')) || out[0]).slice(1)]] : out; };
    const S = E.solverSolve(X(E).solverGraph(C, {levels: false}), null, {}); if (S.certain && S.expected < T.cost * (1 - 1e-6)) found++;
  }
  assert.ok(found);
});

// ---------- plans ----------
test('two resistances on a ring: the plan uses Fluxes, costs less, and says what it rests on', () => {
  const {E, C} = CRAFTS['a Flux'](), plan = E.solvePlan(C, {}); assert.ok(plan.ok); assert.equal(plan.fluxes, true); assert.ok(plan.tools.some(n => n in FLUXES), plan.tools.join()); const step = plan.steps.find(s => s.kind === 'flux'); assert.ok(step); assert.ok(step.unconfirmed.includes('flux_table')); assert.match(step.step, /Flux$/); assert.ok(plan.caveats.some(c => /table in the game's files/.test(c)));
  const {E: F, C: D} = CRAFTS['a Flux'](); for (const n in FLUXES) delete F.PRICES.byName[n]; const without = F.solvePlan(D, {}); assert.equal(without.fluxes, null); assert.ok(without.expected > plan.expected * 1.02, `${without.expected} against ${plan.expected}`); assert.deepEqual(plain(without.leftOut.filter(n => /Flux/.test(n))), ['Blazing Flux', 'Chilling Flux'], 'the two that make a wanted one are named');
  // Left out for room: the plan says so and is not the cheapest.
  const less = E.solvePlan(C, {flux: false}); assert.equal(less.fluxes, false); assert.equal(less.provenCheapest, false); assert.equal(less.least, null); assert.ok(Math.abs(less.expected / without.expected - 1) < 1e-9); assert.ok(less.caveats.some(c => /Fluxes were not considered/.test(c)));
});

test('played out on full items a plan with Fluxes costs what it says', () => {
  const {E, C} = CRAFTS['a Flux'](), plan = E.solvePlan(C, {}), sim = E.solverSimulate(C, plan.solution, 4000, 5, {}); assert.ok(Math.abs(sim.mean - plan.expected) < 4 * sim.standardError + 0.01 * plan.expected, `${sim.mean} (${sim.standardError}) against ${plan.expected}`);
});

test('a craft without a wanted resistance does not change: the same items, cost and steps with a price for Fluxes and without', () => {
  const both = prices => { const E = priced({...MARKETS.LIVE_LIKE, ...prices}), ring = baseNamed(E, 'Ring'); return E.solvePlan(craft(E, ring, {want: [E.flatten(modNamed(ring, LIFE), 2), E.flatten(modNamed(ring, '+# to Strength'), 3)], basePrice: 5, leftovers: true}), {}); }, a = both({}), b = both(FLUXES);
  assert.equal(a.expected, b.expected); assert.equal(a.positions, b.positions); assert.deepEqual(plain(a.steps), plain(b.steps)); assert.deepEqual(plain([a.leftOut, a.least, a.provenCheapest, a.fluxes, a.fluxOpen]), plain([b.leftOut, b.least, b.provenCheapest, b.fluxes, b.fluxOpen]));
});

test('what is open of the Fluxes: the lower limit allows for all of it, so a plan is the cheapest in every reading; where it cannot, the reason names what is open', () => {
  const cheap = {'Orb of Transmutation': 0.3, 'Orb of Augmentation': 0.3, 'Regal Orb': 1, 'Exalted Orb': 1, 'Orb of Annulment': 5, 'Essence of Insulation': 1, ...FLUXES}, of = (level, tier) => { const E = priced(cheap), ring = baseNamed(E, 'Ring'); return {E, plan: E.context.V.planForPage(craft(E, ring, {want: [E.flatten(modNamed(ring, COLD), tier)], basePrice: 5, leftovers: true, level}), {simple: false}).plan}; };
  const {E, plan} = of(82, 3); assert.ok(plan.ok); assert.ok(plan.caveats.some(c => /still a crafted mod after a Flux has changed it/.test(c))); assert.equal(plan.provenCheapest, true); assert.equal(plan.fluxOpen, undefined); assert.match(E.context.planClaim(plan, []).title, /^Cheapest/);
  // Item level 49: a fire resistance of level 48 would become a cold one of level 50.
  const {E: F, plan: low} = of(49, 4); assert.ok(low.ok); assert.ok(low.fluxOpen.includes('level')); assert.equal(low.provenCheapest, false); assert.equal(low.least, null); const {title, claim} = F.context.planClaim(low, []); assert.match(title, /^Best plan found/); assert.match(claim, /a resistance of a higher level than the item/); assert.equal(low.proof, undefined);
});

test('Omen of Catalysing Exaltation with a price: the plan for a ring says that it is not counted, and one for a belt does not', () => {
  const of = (name, prices) => { const E = priced({...MARKETS.LIVE_LIKE, ...prices}), base = baseNamed(E, name), C = craft(E, base, {want: [E.flatten(modNamed(base, LIFE), 2)], basePrice: 5, leftovers: true}), {plan} = E.context.V.planForPage(C, {}); return [!!plan.catalysing, /Omen of Catalysing Exaltation isn't counted/.test(E.context.planClaim(plan, []).claim), plan.expected]; }, omen = {'Omen of Catalysing Exaltation': 30};
  const [on, said, cost] = of('Ring', omen), [off, silent, before] = of('Ring', {}); assert.deepEqual([on, said, off, silent], [true, true, false, false]); assert.equal(cost, before); assert.deepEqual(of('Belt', omen).slice(0, 2), [false, false]);
});

// ---------- Fluxes and a bone for any wanted modifier together ----------
// With a typed reveal chance a bone may give a wanted resistance as a desecrated one (craft-engine.js, boneCandidates). A Flux beside it is one of the open readings (beside).
test('a bone that may give a wanted resistance, and Fluxes: the search costs what the cheapest craft costs, and neither limit is above the best case in any reading', t => {
  const BONE = [{bone: 1}, {bone: 1, start: 1}, {bone: 1, essences: 1}, {bone: 1, fracture: 1, start: 1}, {bone: 1, start: 1, crafted: 1}, {bone: 1, apart: 1}], R = prng(7100 + SHIFT), tally = {rings: 0, bone: 0, both: 0, limits: 0, checks: 0};
  for (let k = 0; tally.rings < 30 && k < 600; k++) {
    const x = fluxRing(R, {tiny: 1, ...BONE[k % BONE.length]}); if (!x) continue; const {E, C, alike, what} = x, X = E.context, T = exactCraft(E, C, {alike, most: 2500}); if (T.tooLarge) continue; solveExact(E, T);
    const G = X.solverGraph(C, {levels: false}), S = E.solverSolve(G, null, {}), cost = S.certain ? S.expected : Infinity; if (cost === Infinity && T.cost === Infinity) continue; tally.rings++;
    assert.ok(G.M.des && G.M.des.cands.some(c => !G.M.T[c.i].des), what); assert.ok(Math.abs(cost / T.cost - 1) < 1e-9, `${what}: search ${cost}, exact ${T.cost}`);
    const menu = X.solverPlanMenu(S), bone = menu.some(a => a.kind === 'desecrate'); if (bone) tally.bone++; if (bone && menu.some(a => a.kind === 'flux')) tally.both++;
  }
  for (let k = 0; tally.limits < 8 && k < 400; k++) {
    const x = fluxRing(R, {tiny: 1, whittle: 1, ...BONE[k % BONE.length]}); if (!x) continue; const {E, C, alike, what} = x, X = E.context, G = X.solverGraph(X.solverContext(C, {}), {}), S = E.solverSolve(G, null, {}); if (!S.certain || !G.M.des || !G.M.flux) continue;
    const open = G.M.flux.open, more = {flux: open.length > 0}, bound = X.solverWhittleBound(G, S, more), L = G.whittles.length ? X.solverLimit(G, S, more) : {least: null}; if (!bound) continue; let some = false;
    for (const flux of open.length ? [null, 'plain', 'skip'] : [null]) { const B = exactCraft(E, C, {alike, most: 1500, flux, offers: 'apart', bare: 'even'}); if (B.tooLarge) break; solveExact(E, B); some = true; tally.checks++; for (const v of [bound.least, L.least]) if (v != null) assert.ok(v <= B.cost * (1 + 1e-8), `${what}: limit ${v}, ${flux || 'the rules'} ${B.cost}`); }
    if (some) tally.limits++;
  }
  t.diagnostic(JSON.stringify(tally)); assert.ok(tally.bone > 2 && tally.limits >= 8, JSON.stringify(tally));
});
