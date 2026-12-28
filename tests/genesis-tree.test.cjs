'use strict';
// Rings and belts from the Genesis Tree. Patch notes 0.5.0: "Added a new set of Caster and Minion mods that can be crafted onto Rings and Belts using
// the Genesis Tree". The minion ones have, in the client's tables, a spawn weight on one tag alone, which the tree gives the item it makes. So no orb,
// essence or bone brings them. The planner does not plan the tree. It knows these modifiers so that such an item can be pasted, its modifiers
// kept and its open places planned; one that is lost is gone for good.
const test = require('node:test'), assert = require('node:assert/strict');
const {createEngine, planItem} = require('../engine.cjs'), {page} = require('./support/page-kit.cjs'), {setPrices} = require('./support/fixed-prices.cjs'), {itemText} = require('./support/item-text.cjs'), {prng} = require('./support/random-crafts.cjs'), {agreesWithPlan} = require('./support/solver-kit.cjs');
const PRICES = {'Orb of Transmutation': 0.3, 'Orb of Augmentation': 0.3, 'Regal Orb': 1, 'Exalted Orb': 1, 'Chaos Orb': 5, 'Orb of Annulment': 100, 'Orb of Alchemy': 1};
const engine = (prices = PRICES) => { const E = createEngine(); setPrices(E, prices, {}); return E; };
// (P: the page's engine, with the reader of an item's text; X: its functions.)
const E = engine(), P = page(), X = P.context, plain = x => JSON.parse(JSON.stringify(x)), named = (F, name) => Object.values(F.BASES).find(b => b.name === name), idOf = (F, name) => Object.keys(F.BASES).find(k => F.BASES[k].name === name);
const ring = named(E, 'Ring'), belt = named(E, 'Belt'), tree = (base, words) => { const m = base.mods.find(x => x.tree && x.name.includes(words)); if (!m) throw Error(`no tree modifier with "${words}"`); return m; };
const CRIT = 'Critical Hit Chance', BONUS = 'Critical Damage Bonus', SPEED = 'Attack and Cast Speed', DAMAGE = 'increased Damage', HIT = "Minions deal #% increased Damage if you've Hit Recently", BREACH = 'LocalMaximumQuality';
const item = mods => ({rarity: 'rare', mods, corrupted: false, sanctified: false, mirrored: false});

test('which modifiers, on which items: rings and belts, never an amulet; each with its side, tiers, families and the tags of the catalysts, and none of them rolls', () => {
  const on = {}; for (const b of Object.values(E.BASES)) { const l = b.mods.filter(m => m.tree); if (l.length) on[b.name] = l.map(m => `${m.type} ${m.name}, ${m.tiers.length}`); }
  assert.deepEqual(plain(on), {
    Belt: ['prefix Minions deal #% increased Damage with Command Skills, 6', 'prefix Minions have #% increased maximum Life, 6', 'prefix Minions Revive #% faster, 4', 'suffix Minions have #% increased Area of Effect, 5',
      'suffix +# to Level of all Minion Skills, 2', 'suffix Minions have #% increased Immobilisation buildup, 6', 'suffix Minions have #% increased Movement Speed, 4', 'suffix Offering Skills have #% increased Duration, 5'],
    Ring: ['prefix Minions deal #% increased Damage, 8', 'prefix Minions have #% increased maximum Life, 6', 'suffix Minions have #% increased Attack and Cast Speed, 4', 'suffix Minions have #% increased Critical Hit Chance, 6',
      'suffix Minions have #% increased Critical Damage Bonus, 6', 'suffix Minions have +#% to all Elemental Resistances, 6']});
  const crit = tree(ring, CRIT); assert.deepEqual(plain([crit.groups, crit.tags, crit.tiers.map(t => [t.t, t.ilvl, t.weight, t.val.match(/[\d–]+/)[0]])]), [['MinionCriticalStrikeChance'], ['minion', 'critical'],
    [['T1', 81, 0, '45–52'], ['T2', 70, 0, '37–44'], ['T3', 58, 0, '29–36'], ['T4', 45, 0, '21–28'], ['T5', 32, 0, '13–20'], ['T6', 18, 0, '5–12']]]);
  const pools = F => ['Ring', 'Belt'].flatMap(n => [1, 30, 60, 82].flatMap(l => { const C = F.planContext(named(F, n), [], [], [], l, 'normal', 'custom', {}); return ['any', 'prefix', 'suffix'].flatMap(s => [0, 35, 50].map(min => { const t = C.table(s, min); return [t.items.map(c => c.mod.id + ':' + c.ti), t.tot, t.cum]; })); }));
  const F = engine(); for (const b of Object.values(F.BASES)) b.mods = b.mods.filter(m => !m.tree); assert.deepEqual(plain(pools(E)), plain(pools(F)), 'every pool is what it is without them'); assert.ok(!JSON.stringify(plain(pools(E))).includes('tree_'));
  for (const b of [ring, belt]) for (const m of b.mods.filter(m => m.tree)) { assert.ok(m.tags.includes('minion')); assert.equal(X.valueAskable(m), false); const C = E.planContext(b, [], [], [E.flatten(m, 0)], 100, 'normal', 'custom', {}); assert.equal(E.targetReachable(C, C.targets[0]), false); }
});

// The two real rings, by the numbers on their trade listings (read by eye): the modifiers' own words, 60% quality on minion modifiers.
const LISTED = [
  {level: 82, lines: ['Minions deal 49% increased Damage', "Minions deal 40% increased Damage if you've Hit Recently", 'Minions have 16% increased Attack and Cast Speed', 'Minions have 70% increased Critical Hit Chance', 'Minions have 51% increased Critical Damage Bonus'],
    is: [[DAMAGE, 0, 31], [HIT, 0, 25], [SPEED, 0, 10], [CRIT, 1, 44], [BONUS, 0, 32]]},
  {level: 81, lines: ['Minions have 70% increased Critical Hit Chance', 'Minions deal 35% increased Damage', 'Minions have 6% increased Attack and Cast Speed', 'Minions have 32% increased Critical Damage Bonus', "Minions deal 36% increased Damage if you've Hit Recently"],
    is: [[CRIT, 1, 44], [DAMAGE, 2, 22], [SPEED, 3, 4], [BONUS, 3, 20], [HIT, 0, 23]]}];
const wanted = words => words === HIT ? ring.mods.find(m => m.name === HIT) : tree(ring, words);
const listing = (x, pct = 60) => ['Item Class: Rings', 'Rarity: Rare', 'Some Name', 'Breach Ring', '--------', `Quality (Minion Modifiers): +${pct}%`, '--------', `Item Level: ${x.level}`, '--------', ...x.lines].join('\n');

test('both real rings are read from the numbers on their listings: every modifier, its tier and the roll without the 60% quality', () => {
  for (const x of LISTED) {
    const read = X.readItem(listing(x)), q = X.readShown(ring, read); assert.deepEqual(plain(q), {tag: 'minion', pct: 60, name: 'Minion', how: 'with'});
    const got = read.mods.map(e => X.readMatches(ring, e, read.told, q)); assert.deepEqual(plain(got.map(f => f.map(({m, tiers, rolls}) => [m.id, plain(tiers), plain(rolls)]))), x.is.map(([w, ti, roll]) => [[wanted(w).id, [ti], [roll]]]));
    for (const [w, ti, roll] of x.is) { const [lo, hi] = wanted(w).tiers[ti].val.match(/\d+/g).map(Number); assert.ok(roll >= lo && roll <= hi); }
  }
});

test('a number that has the quality in it, for every modifier, tier and roll: read back as that tier and roll; and where nothing tells how it is meant, both readings stay', () => {
  let n = 0; for (const base of [ring]) for (const m of base.mods.filter(m => m.tree || m.name === HIT)) for (const [ti, t] of m.tiers.entries()) { const [lo, hi = lo] = t.val.match(/\d+/g).map(Number); for (let v = lo; v <= hi; v++) for (const pct of [7, 20, 40, 60]) {
    const e = P.context.V.readLine(m.name.replace('#', X.withQuality(v, pct))), [got] = X.readMatches(base, e, false, {tag: 'minion', pct, how: 'with'}); assert.deepEqual(plain([got.m.id, got.tiers, got.rolls]), [m.id, [ti], [v]]); n++; } }
  assert.equal(n, 4 * (25 + 24 + 8 + 48 + 30 + 11 + 19 - 1));   // (damage 7 to 31, life 7 to 30, speed 3 to 10, critical hits 5 to 52, their bonus 6 to 35, hit recently 15 to 25, resistances 7 to 25 without 13)
  // 6% speed alone at 60%: a roll of 4 (T4) with the quality in it, or a roll of 6 (T3) without. 5% can only be a roll without it.
  const one = v => { const read = X.readItem(listing({level: 82, lines: [`Minions have ${v}% increased Attack and Cast Speed`]})), q = X.readShown(ring, read); return [q.how, plain(X.readMatches(ring, read.mods[0], false, q)[0].tiers)]; };
  assert.deepEqual(one(6), ['either', [2, 3]]); assert.deepEqual(one(5), ['without', [2]]); assert.deepEqual(one(16), ['with', [0]]);
  // A modifier that the quality does not act on is read as ever, and so is everything where there is no quality.
  const life = ring.mods.find(m => m.name === '+# to maximum Life'), at = X.readMatches(ring, P.context.V.readLine('+85 to maximum Life'), false); assert.deepEqual(plain(X.readMatches(ring, P.context.V.readLine('+85 to maximum Life'), false, {tag: 'minion', pct: 60, how: 'with'})), plain(at)); assert.equal(at[0].m.id, life.id);
});

test('the same rings as the game copies them: every modifier at its tier, with what the quality adds', () => {
  const max = ring.mods.find(m => m.groups.includes(BREACH));
  for (const [k, x] of LISTED.entries()) for (let seed = 1; seed < 20; seed++) {
    const mods = [...x.is.map(([w, ti], i) => E.sMod(wanted(w), ti, k === 1 && i === 0 ? {fractured: true} : {})), E.sMod(max, 0, {crafted: true, fractured: true})], st = {...item(mods), quality: {tag: 'minion', pct: 60}};
    const C = E.planContext(ring, [], [], [], x.level, 'normal', 'custom', {baseType: 'Breach Ring'}); assert.equal(E.simStateError(st, C.cap), null);
    const read = X.readItem(itemText(ring, st, x.level, prng(seed))); assert.ok(read.told); assert.equal(X.readShown(ring, read), read.quality); assert.equal(read.mods.length, 6);
    const ids = read.mods.map(e => { const f = X.readMatches(ring, e, true, read.quality); assert.equal(f.length, 1, e.text); assert.ok(f[0].exact); assert.equal(e.increased, f[0].m.tags.includes('minion') ? 60 : 0); return `${f[0].m.id}:${f[0].tiers}:${e.fractured}`; });
    assert.deepEqual(plain(ids).sort(), mods.map(m => `${m.id}:${m.ti}:${!!m.fractured}`).sort());
  }
});

// A ring from the tree with two minion suffixes and an open place on each side.
const ctx = (F, keep, want, opts = {}, junk = []) => { const r = named(F, 'Ring'), flat = ([w, ti, more]) => Object.assign(F.flatten(typeof w === 'string' ? r.mods.find(m => m.tree && m.name.includes(w)) : r.mods.find(m => m.id === w.id), ti), more);
  return Object.assign(F.planContext(r, keep.map(flat), junk.map(flat), want.map(flat), 82, 'rare', 'finish', {startPrice: 30, ...opts}), {league: 'challenge'}); };
const LIFE = ring.mods.find(m => m.name === '+# to maximum Life'), FIRE = ring.mods.find(m => m.name === '+#% to Fire Resistance');

test('the open places of such a ring are planned around its modifiers: they stay, no step brings one, and the number agrees with the plan played out', () => {
  const C = ctx(E, [[CRIT, 1], [SPEED, 0]], [[LIFE, 5]], {leftovers: true}), p = E.solvePlan(C); assert.ok(p.ok && p.converged, p.reason);
  assert.ok(!p.steps.some(s => (s.tools || []).some(t => !PRICES[t] && !/another item like/.test(t))));
  // By hand it is one Exalted Orb where the roll hits at once: never less than that.
  assert.ok(p.expected > 1); const sim = E.solverSimulate(C, p.solution, 4000, 77, {maxMs: 60000}); assert.equal(sim.completed, 4000); assert.ok(agreesWithPlan(E, p, sim).ok, `${sim.mean} played out, ${p.expected} expected`);
});

test('one that is lost is gone for good: without another such ring to buy there is no plan from an item without it, and no step risks it unless the ring can be bought again', () => {
  // Three suffixes, one of them to go: only an Annulment or a Chaos Orb takes it off, and it can take the kept ones.
  const full = {leftovers: true}, keep = [[CRIT, 1], [SPEED, 0]], junk = [[ring.mods.find(m => m.name === '+#% to Cold Resistance'), 7]], want = [[FIRE, 6]];
  const again = E.solvePlan(ctx(E, keep, want, full, junk)); assert.ok(again.ok && again.converged); assert.ok(again.expected > 30, 'the ring is bought again when it loses one');
  const dead = again.steps.filter(s => s.position.dead); assert.equal(dead.length, 1); assert.equal(dead[0].kind, 'rebuy'); assert.match(dead[0].step, /start over on another item like the starting one/);
  assert.ok(again.steps.every(s => s.position.dead || [CRIT, SPEED].every(w => s.position.on.some(x => x === tree(ring, w).tiers[w === CRIT ? 1 : 0].val))), 'every other position has both of them');
  const once = E.solvePlan(ctx(E, keep, want, {...full, startPrice: null}, junk)); assert.deepEqual([once.ok, once.reason, once.detail], [false, 'no-certain-plan', 'needs_a_start_price']);
  const M = E.context.solverModel(ctx(E, keep, want, full, junk), {}); assert.deepEqual(plain(M.T.filter(t => t.flat.isKeeper).map(t => t.lost)), [true, true]);
  // The same with an ordinary suffix kept: that one could be rolled again, so it is no such modifier.
  const other = E.context.solverModel(ctx(E, [[FIRE, 6]], [[LIFE, 5]], full), {}); assert.deepEqual(plain(other.T.filter(t => t.flat.isKeeper).map(t => t.lost)), [false]);
});

test('planItem: one can be kept, and none can be asked for, by an orb, by value or through a bone', () => {
  const id = tree(ring, CRIT).id, baseId = idOf(E, 'Ring'), ask = more => planItem(E, {baseId, targets: [{id: LIFE.id, tier: 5}], itemLevel: 82, startPrice: 30, prices: PRICES, leftovers: true, ...more});
  const kept = ask({start: {rarity: 'rare', keep: [{id, tier: 1}]}}); assert.ok(kept.solver && kept.solver.ok, JSON.stringify(kept.solver || kept).slice(0, 300));
  for (const more of [{}, {bone: true}]) { const no = ask({targets: [{id, tier: 1, ...more}], startPrice: null}); assert.equal(no.ok, false); assert.equal(no.reason, 'target-cannot-roll'); assert.match(no.message, /only comes from the Genesis Tree/); }
});
