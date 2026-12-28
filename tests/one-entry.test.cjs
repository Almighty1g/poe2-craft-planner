'use strict';
// A modifier that rolls and that an essence or alloy gives as well is one entry. The data's source has two, one for each way, and the planner's list had
// them too: "+2 to Level of all Spell Skills" on a wand cost 310 ex when the one was ticked and 9 ex when it was the other, for the same item in the end.
// Which are the same is worked out in build_data.py (join_doubles): the side, the words, the families and the numbers of the tier. The essence is then
// noted on that tier, with the level that what it gives has by the game's table (lvl) and the entry it had (was).
const test = require('node:test'), assert = require('node:assert/strict');
const {createEngine, planItem} = require('../engine.cjs'), {setPrices} = require('./support/fixed-prices.cjs'), {MARKETS} = require('./support/markets.cjs'), {prng, pick} = require('./support/random-crafts.cjs'), bridge = require('./checker/bridge.cjs'), {madeUpBase, onFullItems, foreseen} = require('./support/solver-kit.cjs');
const SHIFT = Number(process.env.POE2_CHECK_SEED || 0) * 1000003, OMEN = 'Omen of Whittling';
const baseNamed = (E, name) => Object.values(E.BASES).find(b => b.name === name), sorted = l => [...l].sort(), families = m => sorted(m.groups).join('+'), rare = mods => ({rarity: 'rare', mods, corrupted: false, sanctified: false, mirrored: false});
const near = (a, b, why) => assert.ok(Math.abs(a - b) < 1e-9 * Math.max(1, Math.abs(b)), `${why || ''}: ${a} against ${b}`);
// Every joined tier: the entry, the essence, and the entry that this one had.
const joined = E => Object.entries(E.BASES).flatMap(([baseId, base]) => base.mods.flatMap(m => (m.ess || []).filter(e => e.was).map(e => ({baseId, base, m, e, id: m.id, ti: e.ti, was: e.was[0], wasTi: e.was[1], text: m.tiers[e.ti].val, on: `${m.tiers[e.ti].val} on ${base.name}`}))));
// The list as it was: the essence's entries by themselves again.
function apart(E) {
  for (const base of Object.values(E.BASES)) for (const m of [...base.mods]) {
    const back = {}; for (const e of (m.ess || []).filter(x => x.was)) (back[e.was[0]] = back[e.was[0]] || []).push(e); if (!Object.keys(back).length) continue;
    const own = m.ess.filter(e => !e.was); if (own.length) m.ess = own; else delete m.ess;
    for (const [id, given] of Object.entries(back)) base.mods.push({id, name: m.name, type: m.type, groups: m.groups, tags: m.tags, essOnly: true, tiers: [...given].sort((a, b) => a.was[1] - b.was[1]).map((e, i) => ({t: `T${i + 1}`, ilvl: e.lvl, weight: 0, val: m.tiers[e.ti].val})), ess: given.map(({was, ...e}) => ({...e, ti: was[1]}))});
  }
  return E;
}

test('no modifier stands twice in the list of a base; two that read alike and are not the same do', () => {
  const E = createEngine(), rows = joined(E), alike = {}; let compared = 0;
  for (const base of Object.values(E.BASES)) for (const [i, a] of base.mods.entries()) for (const b of base.mods.slice(i + 1)) {
    if (a.type !== b.type || a.name !== b.name || !a.groups.some(g => b.groups.includes(g))) continue; compared++; const same = a.tiers.some(t => b.tiers.some(u => u.val === t.val)), kinds = sorted([a, b].map(m => m.des ? 'Well of Souls' : m.essOnly ? 'essence' : 'roll')).join(' and ');
    (alike[`${a.name}: ${kinds}, ${same ? 'the same numbers' : 'other numbers'}`] = alike[`${a.name}: ${kinds}, ${same ? 'the same numbers' : 'other numbers'}`] || []).push(base.name);
  }
  // Prismatic Alloy gives 40-50%, which is no tier of what rolls (25-40% and 41-55%). A desecrated modifier is one of its own to the game: marked
  // as such on the item, one to an item, not to be fractured, and Omen of Light takes nothing else.
  const effect = alike['#% increased Exposure Effect: essence and roll, other numbers']; assert.equal(effect.length, 8); assert.ok(effect.every(n => /^(Fire |Ice |Lightning |)(Wand|Staff)$/.test(n)));
  assert.deepEqual(Object.entries(alike).filter(([k]) => /the same numbers/.test(k)), [['+# to Shade Limit: Well of Souls and roll, the same numbers', ['Dagger']]]); assert.ok(!Object.keys(alike).some(k => /essence and roll/.test(k) && !/Exposure Effect/.test(k)), Object.keys(alike).join('; '));
  // Which they are: 26 on 12 bases, 38 tiers.
  const list = {}; for (const r of rows) { const k = `${r.m.type} ${r.m.name}, ${r.e.n} (${r.e.lvl}): ${r.text} (T${r.ti + 1}, ${r.m.tiers[r.ti].ilvl})`; list[k] = (list[k] || 0) + 1; }
  assert.deepEqual([new Set(rows.map(r => r.baseId + r.id)).size, new Set(rows.map(r => r.baseId)).size, rows.length], [26, 12, 38]);
  assert.deepEqual(list, {
    'prefix +# to Level of all Spell Skills, Perfect Essence of Sorcery (72): +2 to Level of all Spell Skills (T2, 35)': 6, 'prefix +# to Level of all Spell Skills, Perfect Essence of Sorcery (72): +3 to Level of all Spell Skills (T2, 55)': 6,
    'suffix +# to maximum number of Elemental Infusions, Mystic Alloy (45): +1 to maximum number of Elemental Infusions (T2, 65)': 8,
    'suffix #% increased Critical Hit Chance for Spells, Lesser Essence of Seeking (21): 50–59% increased Critical Hit Chance for Spells (T5, 21)': 6, 'suffix #% increased Critical Hit Chance for Spells, Essence of Seeking (28): 60–69% increased Critical Hit Chance for Spells (T4, 28)': 6, 'suffix #% increased Critical Hit Chance for Spells, Greater Essence of Seeking (41): 70–79% increased Critical Hit Chance for Spells (T3, 41)': 6});
  // One tier is given at one level, whichever essence gives it (modLevel goes by that), and an essence that is not noted from another entry gives the level of the tier.
  for (const base of Object.values(E.BASES)) for (const m of base.mods) for (const e of m.ess || []) { assert.ok(m.ess.every(x => x.ti !== e.ti || x.lvl === e.lvl), `${m.name} on ${base.name}`); if (!e.was) assert.equal(e.lvl, m.tiers[e.ti].ilvl, `${m.name} on ${base.name}`); }
});

test('an essence noted on what rolls adds nothing to the rolls: every pool is what it was with two entries', () => {
  const E = createEngine(), F = apart(createEngine()); let pools = 0;
  for (const baseId of new Set(joined(E).map(r => r.baseId))) for (const ilvl of [1, 30, 45, 64, 72, 82]) { const table = X => { const C = X.planContext(X.BASES[baseId], [], [], [], ilvl, 'normal', 'custom', {}); return (side, min) => { const t = C.table(side, min); return sorted(t.items.map((c, i) => `${c.mod.id} T${c.ti + 1} ${c.mod.tiers[c.ti].weight}`)); }; }, [now, was] = [table(E), table(F)];
    for (const side of ['any', 'prefix', 'suffix']) for (const min of [0, 35, 50, 70]) { assert.deepEqual(now(side, min), was(side, min)); pools++; } }
  assert.equal(pools, 12 * 6 * 12); for (const r of joined(E)) assert.ok(!r.m.essOnly && r.m.tiers.every(t => t.weight > 0), r.on);
});

test('the level of what an essence gives is its own: Omen of Whittling, the essence\'s own step and the independent rules go by it', () => {
  const E = createEngine(), X = E.context, R = prng(4100 + SHIFT), tally = {steps: 0, made: 0, rolled: 0, differ: 0};
  setPrices(E, {...MARKETS.CHEAP_OMENS, [OMEN]: 5}); for (const r of joined(E)) assert.deepEqual([X.tierLevel(r.m, r.ti, true), X.tierLevel(r.m, r.ti, false)], [r.e.lvl, r.m.tiers[r.ti].ilvl], r.on);
  // By hand, on a wand: the essence's +2 (level 72) stays and the modifier of level 60 beside it goes; the +2 that rolled (level 35) would go first.
  const wand = baseNamed(E, 'Wand'), C = Object.assign(E.planContext(wand, [], [], [], 82, 'normal', 'custom', {}), {league: 'challenge'}), spells = wand.mods.find(m => m.name === '+# to Level of all Spell Skills'), other = wand.mods.find(m => m.type === 'suffix' && !m.des && !m.essOnly && m.tiers.some(t => t.ilvl === 59)), at = other.tiers.findIndex(t => t.ilvl === 59), whittle = E.craftMenu(C).find(a => a.kind === 'chaos' && a.orb === 'chaos' && a.removal === 'whittle');
  for (const crafted of [true, false]) assert.deepEqual([...new Set(E.craftOutcomes(C, rare([E.sMod(spells, 1, {crafted}), E.sMod(other, at)]), whittle).map(o => o.removed.id))], [crafted ? other.id : spells.id]);
  // On random items, every step with the omen and every essence, against the rules that are written down apart from the engine (tests/checker).
  const rows = joined(E), apartInLevel = rows.filter(r => r.e.lvl !== r.m.tiers[r.ti].ilvl); assert.equal(apartInLevel.length, 20); while (tally.steps < 4000) {
    const r = pick(R, R() < 0.8 ? apartInLevel : rows), ilvl = pick(R, [50, 66, 75, 82]), D = Object.assign(E.planContext(r.base, [], [], [], ilvl, 'normal', 'custom', {}), {league: 'challenge'}), crafted = R() < 0.6, mods = [E.sMod(r.m, r.ti, {crafted})]; if (!crafted && r.m.tiers[r.ti].ilvl > ilvl) continue;
    for (let k = 0, n = 1 + Math.floor(R() * 4); k < 20 && mods.length <= n; k++) { const m = pick(R, r.base.mods), fit = m.tiers.map((t, i) => i).filter(i => m.tiers[i].ilvl <= ilvl && m.tiers[i].weight > 0); if (m.des || m.essOnly || !fit.length || mods.some(x => x.id === m.id || x.groups.some(g => m.groups.includes(g)))) continue; const next = [...mods, E.sMod(m, pick(R, fit))]; if (!E.simStateError(rare(next), D.cap)) mods.push(next.at(-1)); }
    const st = rare(R() < 0.25 ? mods.slice(1) : mods), plain = rare(st.mods.map(m => ({...m, crafted: false}))); if (!st.mods.length) continue;
    for (const a of E.craftMenu(D).filter(a => a.removal === 'whittle' || a.targetId === r.id)) { if (a.minLvl > ilvl) continue; const said = bridge.compareAction(E, D, st, a); assert.ok(said.agree || said.kind === 'engine-refuses-allowed' && ['unsafe_essence_replacement', 'essence_needs_room_on_its_side'].includes(said.engineReason), `${st.mods.map(m => `${m.name}${m.crafted ? ' crafted' : ''} ${X.modLevel(D, m)}`).join(' | ')}: ${JSON.stringify(said)}`); tally.steps++;
      if (a.removal === 'whittle' && !E.craftRefusal(D, st, a)) { const goes = s => sorted(new Set(E.craftOutcomes(D, s, a).map(o => o.removed.id))).join(); tally[st.mods.some(m => m.crafted) ? 'made' : 'rolled']++; if (goes(st) !== goes(plain)) tally.differ++; } }
  }
  assert.ok(tally.made > 150 && tally.rolled > 100 && tally.differ > 15, JSON.stringify(tally));
});

test('an essence can be within an item\'s level where the roll with the same numbers is not', () => {
  // Mystic Alloy's +1 to maximum number of Elemental Infusions has level 45, the roll 65. On an item of level 50, with essences kept within its level:
  const E = createEngine(); setPrices(E, {...MARKETS.LIVE_LIKE}, {orb: 1, omen: 40, ess: 6, bone: 3}); const wand = baseNamed(E, 'Wand'), id = Object.keys(E.BASES).find(k => E.BASES[k] === wand), flat = (name, ti) => E.flatten(wand.mods.find(m => m.name === name && !m.des && !m.essOnly), ti), one = flat('+# to maximum number of Elemental Infusions', 1), two = flat('+# to maximum number of Elemental Infusions', 0), spells = flat('+# to Level of all Spell Skills', 1), stave = baseNamed(E, 'Staff'), three = E.flatten(stave.mods.find(m => m.name === '+# to Level of all Spell Skills' && !m.des), 1);
  assert.deepEqual([[one, 50, false], [one, 44, false], [one, 44, true], [two, 50, true], [three, 54, false], [three, 54, true]].map(([m, level, below]) => E.aboveItemLevel(m, level, below)), [false, true, false, true, true, false]); assert.deepEqual([one, two, spells, three].map(m => m.essLevel), [45, null, 72, 72]);
  const plan = (level, below, m) => E.solvePlan(Object.assign(E.planContext(wand, [], [], [m], level, 'normal', 'custom', {leftovers: true, basePrice: 1, essencesBelowLevel: below}), {league: 'challenge'})), codes = p => new Set(p.steps.flatMap(s => s.unconfirmed || []));
  const kept = plan(50, false, one); assert.ok(kept.ok && kept.tools.includes('Mystic Alloy')); assert.ok(!codes(kept).has('essence_level')); const none = plan(44, false, one); assert.equal(none.ok, false); assert.equal(none.reason, 'impossible-goal');
  const low = plan(34, true, spells); assert.ok(low.ok && low.tools.includes('Perfect Essence of Sorcery') && codes(low).has('essence_level')); assert.ok(low.caveats.some(c => /Perfect Essence of Sorcery \(modifier level 72\) on this item of level 34/.test(c)));
  // On the item already: the alloy's is one that an item of level 50 can have, a roll of it is not.
  const has = (tier, crafted, below) => E.finishInputError([Object.assign({}, tier, {crafted})], [], [flat('#% increased Cast Speed', 5)], 'rare', 50, {essencesBelowLevel: below}); assert.equal(has(one, true, false), null); assert.match(has(one, false, false), /needs item level 65/); assert.equal(planItem(E, {baseId: id, itemLevel: 50, targets: [{id: flat('#% increased Cast Speed', 5).id, tier: 5}], start: {rarity: 'rare', keep: [{id: one.id, tier: 1, crafted: true}]}, essencesBelowLevel: false, solver: {trials: 0}, search: {trials: 20}}).reason !== 'invalid-item', true);
});

// ---------- what the plans cost ----------

// A craft with one of them wanted: from a base, or on a found item with two modifiers to go.
function crafted(E, r, id, ti, kind, extra = {}) {
  const base = E.BASES[r.baseId], raw = base.mods.find(m => m.id === id), taken = new Set(raw.groups), next = side => { const m = base.mods.find(x => !x.des && !x.essOnly && x.type === side && !x.groups.some(g => taken.has(g))); m.groups.forEach(g => taken.add(g)); return E.flatten(m, m.tiers.length - 1); };
  const found = kind === 'found', junk = found ? [next(raw.type), next(raw.type === 'prefix' ? 'suffix' : 'prefix')] : [];
  return Object.assign(E.planContext(base, [], junk, [E.flatten(raw, ti)], 82, found ? 'rare' : 'normal', found ? 'finish' : 'custom', {leftovers: true, ...(found ? {startPrice: 100} : {basePrice: 1}), ...extra}), {league: 'challenge'});
}

test('every one of them: the plan costs no more than the better of the plans for the two entries, to the last digit; from a base always less', t => {
  const priced = E => { setPrices(E, MARKETS.LIVE_LIKE, {orb: 1, omen: 40, ess: 6, bone: 3}); return E; }, E = priced(createEngine()), F = priced(apart(createEngine())), cost = (X, C) => { const p = X.solvePlan(C); assert.ok(p.ok ? p.converged : p.reason === 'no-certain-plan', p.reason); return p.ok ? p.expected : Infinity; }; let least = 1, saved = 0, crafts = 0;
  for (const r of joined(E)) for (const kind of ['base', 'found']) {
    const now = cost(E, crafted(E, r, r.id, r.ti, kind)), roll = cost(F, crafted(F, r, r.id, r.ti, kind)), given = cost(F, crafted(F, r, r.was, r.wasTi, kind)), best = Math.min(roll, given);
    assert.ok(now <= best * (1 + 1e-9), `${r.on}, ${kind}: ${now} ex, before ${roll} for the entry that rolls and ${given} for the essence's`); if (kind === 'base') assert.ok(now < best * (1 - 1e-6), `${r.on}: ${now}, ${best}`); assert.ok(Number.isFinite(now), `${r.on}, ${kind}`); least = Math.min(least, now / best); if (Number.isFinite(roll)) { saved += roll / now; crafts++; }
  }
  t.diagnostic(`${crafts} crafts; at best ${(100 * (1 - least)).toFixed(1)} % less than the better entry; the entry that rolls cost ${(saved / crafts).toFixed(1)} times as much on average`); assert.ok(saved / crafts > 2);
});

test('next to another crafted modifier the essence\'s way needs Astrid\'s Creativity: the rune is a step there without being asked for, as it was with the essence\'s entry', () => {
  const priced = E => { setPrices(E, {...MARKETS.LIVE_LIKE, 'Mystic Alloy': 2, "Astrid's Creativity": 60, "Artificer's Orb": 2, "Serle's Triumph": 60}); return E; }, E = priced(createEngine()), F = priced(apart(createEngine())), row = joined(E).find(r => r.base.name === 'Fire Wand' && r.e.n === 'Mystic Alloy');
  const craft = (X, id, ti, more = {}, crafted = true) => { const base = X.BASES[row.baseId], flat = (name, i, x) => Object.assign(X.flatten(base.mods.find(m => m.name === name && !m.des && !m.essOnly), i), x); return Object.assign(X.planContext(base, [flat('+# to maximum Mana', 2, {crafted})], [], [X.flatten(base.mods.find(m => m.id === id), ti)], 82, 'rare', 'finish', {leftovers: true, startPrice: 5000, ...more}), {league: 'challenge'}); };
  const steps = (X, C) => [...(X.context.runeContext(C, () => true).runeSteps || [])];
  assert.deepEqual([steps(F, craft(F, row.id, row.ti)), steps(F, craft(F, row.was, row.wasTi)), steps(E, craft(E, row.id, row.ti))], [[], ['astrids'], ['astrids']]);
  // Not where the modifier on the item is no crafted one, where no rune is allowed, or where the wanted tier is better than the essence's.
  assert.deepEqual([steps(E, craft(E, row.id, row.ti, {}, false)), steps(E, craft(E, row.id, row.ti, {runeSteps: false})), steps(E, craft(E, row.id, 0))], [[], [], []]);
  // Two of them wanted at once: one can roll and the other come from its essence, or both from essences with the rune. Without the rune's price it stays with what is left.
  const two = X => { const base = X.BASES[row.baseId], spells = joined(E).find(r => r.baseId === row.baseId && r.e.n === 'Perfect Essence of Sorcery'); return Object.assign(X.planContext(base, [], [], [row, spells].map(r => X.flatten(base.mods.find(m => m.id === r.id), r.ti)), 82, 'normal', 'custom', {leftovers: true, basePrice: 1}), {league: 'challenge'}); }; assert.deepEqual(steps(E, two(E)), ['astrids']); assert.deepEqual([...(E.context.runeContext(two(E), () => false).runeSteps || [])], []);
  const cost = (X, id, ti) => { const p = X.solvePlan(craft(X, id, ti)); assert.ok(p.ok && p.converged, p.reason); return p; }, now = cost(E, row.id, row.ti), roll = cost(F, row.id, row.ti), given = cost(F, row.was, row.wasTi); assert.ok(given.expected < roll.expected / 2 && now.expected <= given.expected * (1 + 1e-9), `${now.expected}; before ${roll.expected} and ${given.expected}`); assert.ok(now.tools.includes("Astrid's Creativity"));
});

// The smallest search (solverSmallest): however it came, such a modifier counts as crafted. Then both ways are open, on as many items as with rolls only.
test('where telling two ways apart is more than the search has room for, both stay open on the items of the entry that rolls, and the plan is no dearer than for either entry', () => {
  const priced = E => { setPrices(E, MARKETS.LIVE_LIKE, {orb: 1, omen: 40, ess: 6, bone: 3}); return E; }, E = priced(createEngine()), F = priced(apart(createEngine())), only = {maxMarks: 0, levels: false}; let gain = 0;
  for (const r of joined(E).filter(r => r.e.kind === 'r').filter((r, i) => i % 3 === 0)) {
    const C = crafted(E, r, r.id, r.ti, 'found'), slim = E.context.solverSmallest(C, {}), size = (X, C) => X.solverGraph(C, {maxMarks: 0}).positions, [both, one, roll] = [size(E, C), size(E, slim), size(F, crafted(F, r, r.id, r.ti, 'found'))]; assert.deepEqual([[...slim.either], [...slim.oneWay]], [[r.id], []]); assert.equal(one, roll, r.on); assert.ok(one < both, `${r.on}: ${one} and ${both}`);
    const plan = (X, C, opts) => { const p = X.solvePlan(C, {...only, ...opts}); assert.ok(p.ok && p.converged, `${r.on}: ${p.reason}`); return p; }, before = [r.id, r.was].map((id, k) => plan(F, crafted(F, r, id, [r.ti, r.wasTi][k], 'found')).expected), full = plan(E, C), small = plan(E, C, {maxStates: both - 1}); near(plan(E, C, {maxStates: one}).expected, small.expected, r.on);
    assert.ok(full.expected <= small.expected * (1 + 1e-9) && small.expected <= Math.min(...before) * (1 + 1e-9), `${r.on}: ${full.expected}, ${small.expected}; before ${before}`); gain = Math.max(gain, before[0] / small.expected);
    // The plan says so, and claims no more than it can.
    assert.deepEqual([full.either, full.oneWay, small.either, small.oneWay], [undefined, undefined, [r.text], undefined]); assert.equal(small.provenCheapest, false); assert.ok(small.caveats.some(c => c.includes(`counts ${r.text} as a crafted modifier, whether an essence gives it or it rolls`)) && !full.caveats.some(c => /as a crafted modifier, whether/.test(c))); for (const step of small.steps) assert.ok(!/\(crafted\)/.test(step.item) && !(step.position.crafted || []).length);
    assert.equal(E.solvePlan(C, {...only, maxStates: one - 1}).reason, 'search-limited');
  }
  assert.ok(gain > 2, 'the entry that rolls cost much more');
});

test('which modifier is taken like that: one, the one that rolls most rarely of those that the goal has room for as a crafted one; the others come by rolls only', () => {
  const E = createEngine(); setPrices(E, {...MARKETS.LIVE_LIKE, 'Mystic Alloy': 2, "Astrid's Creativity": 60, "Artificer's Orb": 2}); const base = baseNamed(E, 'Staff'), {solverSmallest} = E.context, raw = name => base.mods.find(m => m.name === name && !m.des && !m.essOnly), flat = (name, ti, x = {}) => Object.assign(E.flatten(raw(name), ti), x), LEVEL = '+# to Level of all Spell Skills', ORBS = '+# to maximum number of Elemental Infusions', CRIT = '#% increased Critical Hit Chance for Spells';
  const craft = (keep, add, more = {}) => Object.assign(E.planContext(base, keep, [], add, 82, keep.length ? 'rare' : 'normal', keep.length ? 'finish' : 'custom', {leftovers: true, basePrice: 1, ...more}), {league: 'challenge'}), told = C => { const D = solverSmallest(C, {}); return D === C ? null : [D.either, D.oneWay].map(l => [...l].map(id => base.mods.find(m => m.id === id).name)); };
  const share = (name, ti) => { const own = base.mods.filter(m => !m.des && m.type === raw(name).type), sum = (m, to) => m.tiers.slice(0, to).filter(t => t.ilvl <= 82).reduce((n, t) => n + t.weight, 0); return sum(raw(name), ti + 1) / own.reduce((n, m) => n + sum(m, 99), 0); }, three = [[LEVEL, 1], [ORBS, 1], [CRIT, 4]], rarest = [...three].sort((a, b) => share(...a) - share(...b))[0][0];
  assert.deepEqual(told(craft([], three.map(x => flat(...x)))), [[rarest], three.map(x => x[0]).filter(n => n !== rarest)]); assert.deepEqual(told(craft([], [flat(CRIT, 4)])), [[CRIT], []]);
  // None where the modifier does not come from an essence at that tier; none next to a crafted one that has to stay, where one is all that an item holds; and it is no business of one that is itself a crafted one.
  assert.equal(told(craft([], [flat(LEVEL, 0), flat('+# to maximum Mana', 3)])), null); assert.deepEqual(told(craft([flat('+# to maximum Mana', 2, {crafted: true})], [flat(LEVEL, 1)])), [[], [LEVEL]]); assert.equal(told(craft([flat(LEVEL, 1, {crafted: true})], [flat('+# to maximum Mana', 3)])), null);
  // An essence without a price is no way.
  const D = createEngine(); setPrices(D, {...MARKETS.LIVE_LIKE, 'Mystic Alloy': null}); const other = D.BASES[Object.keys(E.BASES).find(k => E.BASES[k] === base)], C = Object.assign(D.planContext(other, [], [], [D.flatten(other.mods.find(m => m.id === raw(ORBS).id), 1)], 82, 'normal', 'custom', {leftovers: true, basePrice: 1}), {league: 'challenge'}); if (D.context.priceSource('Mystic Alloy') === 'guess') assert.deepEqual([[...D.context.solverSmallest(C, {}).either], [...D.context.solverSmallest(C, {}).oneWay]], [[], [raw(ORBS).id]]);
});

test('a plan that counts it as crafted however it came: worked out on full items it costs what it says, and every result is one that it foresees', () => {
  // A base made up for it, small enough for every item. W rolls (level 30), and an essence gives it at level 60. L comes by both ways too, as Life does, and is always told apart.
  // (The others of a side are alike, so the planner's average over them is exact.)
  const essence = 'Perfect Essence of Sorcery', E = createEngine(), whole = madeUpBase('Wand', [['p0', 'prefix', [[10, 100]]], ['p1', 'prefix', [[10, 100]]], ['p2', 'prefix', [[10, 100]]], ['s0', 'suffix', [[10, 100]]], ['s1', 'suffix', [[10, 100]]], ['s2', 'suffix', [[10, 100]]], ['W', 'prefix', [[30, 10]], {ess: [{n: essence, lvl: 60, kind: 'r', alt: false, ti: 0, was: ['old', 0]}]}], ['L', 'suffix', [[10, 5]], {ess: [{n: 'Perfect Essence of Haste', lvl: 10, kind: 'r', alt: false, ti: 0}]}]]), flat = id => E.flatten(whole.mods.find(m => m.id === id), 0); setPrices(E, {'Exalted Orb': 1, 'Chaos Orb': 1, 'Orb of Annulment': 3, 'Orb of Alchemy': 1, [essence]: 5, 'Perfect Essence of Haste': 5}, {});
  for (const [add, leftovers] of [[['W'], true], [['W'], false], [['W', 'L'], true]]) {
    const base = {...whole, mods: whole.mods.filter(m => m.id !== 'L' || add.includes('L'))}, craft = more => Object.assign(E.planContext(base, [], [], add.map(flat), 70, 'normal', 'custom', {leftovers, basePrice: 1}), {league: 'challenge'}, more), solve = C => { const p = E.solvePlan(C, {maxMarks: 0, abyss: false, levels: false}); assert.ok(p.ok && p.converged, p.reason); const real = onFullItems(E, C, p); assert.ok(!real.tooLarge && !real.stuck && !(real.endless || []).length, JSON.stringify(real)); near(p.expected, real.cost, `${add}`); foreseen(assert, E, C, p, {steps: 60, seed: 3 + SHIFT, what: `${add}`}); return p.expected; };
    const given = {targets: craft().targets.map(t => t.id === 'W' ? Object.assign({}, t, {crafted: true}) : t)}, [both, one, rolls, essenceOnly] = [solve(craft()), solve(craft({either: ['W']})), solve(craft({oneWay: ['W']})), solve(craft(given))];
    assert.ok(both <= one * (1 + 1e-9) && one <= essenceOnly * (1 + 1e-9), `${add}: ${both}, ${one}, ${rolls}, ${essenceOnly}`); if (add.length === 1) assert.ok(one <= rolls * (1 + 1e-9) && one < 0.9 * rolls, `${one}, ${rolls}`);
  }
});

test('on random crafts: a search that does not tell the two ways apart foresees every result, and its count of what it will have in it holds', () => {
  const E = createEngine(), R = prng(4300 + SHIFT), rows = joined(E); setPrices(E, {...MARKETS.CHEAP_OMENS, [OMEN]: 5, 'Crimson Iron': 10}); let plans = 0, rolled = 0, sure = 0; for (let k = 0; k < 400 && plans < 14; k++) {
    const r = pick(R, rows), other = r.base.mods.filter(m => !m.des && !m.essOnly && !m.blood && !m.tree && !m.groups.some(g => r.m.groups.includes(g))), own = pick(R, other), junk = pick(R, other.filter(m => m !== own && !m.groups.some(g => own.groups.includes(g)))), low = m => E.flatten(m, m.tiers.length - 1);
    const C = Object.assign(E.planContext(r.base, [low(own)], [low(junk)], [E.flatten(r.m, r.ti)], 82, 'rare', 'finish', {leftovers: R() < 0.5, basePrice: 1, startPrice: 60}), {league: 'challenge'}), D = E.context.solverSmallest(C, {}); if (!(D.either || []).length) continue;
    const p = E.solvePlan(D, {maxStates: 12000, levels: false}); if (!p.ok) { assert.ok(['no-certain-plan', 'search-limited'].includes(p.reason), p.reason); continue; } plans++; const seen = foreseen(assert, E, D, p, {steps: 80, seed: k + SHIFT, what: r.on}); assert.ok(seen.items > 0);
    // (The item with one that rolled is an item of the plan: it is on it, and not in the way.)
    const st = rare([E.sMod(r.m, r.ti)]), s = E.solverPosition(p.solution.M, st), i = p.solution.M.T.findIndex(t => t.id === r.id); assert.deepEqual([s.t[i], s.c[i]], [1, 1]); if (r.m.tiers[r.ti].ilvl !== r.e.lvl) rolled++;
    const {size} = E.solverGraph(D, {maxStates: 12000, maxMarks: 0, count: true}), G = E.solverGraph(D, {maxStates: 40000, maxMarks: 0}); if (!G.limited) { assert.ok(size.items > 0.5 * G.positions && size.items < 2.5 * G.positions, `${r.on}: ${size.items} counted, ${G.positions} there`); sure++; }
    // Omen of Whittling goes by the level, and here nobody knows which of the two it is. Where the levels are the same it is worked out as ever.
    const w = E.solvePlan(D, {maxStates: 12000, maxMarks: 0}); if (w.ok && w.whittling && w.whittling.atBest != null || w.whittling && w.whittling.tooLarge) assert.equal(!!w.whittling.searched && !w.whittling.tooLarge, r.m.tiers[r.ti].ilvl === r.e.lvl && !w.whittling.tooLarge, r.on); if (r.m.tiers[r.ti].ilvl !== r.e.lvl) assert.ok(!w.ok || !w.tools.includes(OMEN), r.on);
  }
  assert.ok(plans === 14 && rolled > 2 && sure > 7, `${plans}, ${rolled}, ${sure}`);
});

// ---------- what was saved under the entry that is gone ----------

test('an old entry is found by its id: a saved craft and a request with it mean the same as before', () => {
  const E = createEngine(), {currentCraft, formerMod} = E.context, wandId = Object.keys(E.BASES).find(k => E.BASES[k].name === 'Wand'), wand = E.BASES[wandId], row = joined(E).find(r => r.baseId === wandId && r.e.n === 'Perfect Essence of Sorcery'), {id, was} = row, other = wand.mods.find(m => m.type === 'suffix' && !m.des && !m.essOnly).id;
  // Every one of them: words, numbers, side and families are those of the entry that is gone (put back here from what the essence notes).
  for (const r of joined(E)) { const f = formerMod(r.base, r.was, r.wasTi); assert.equal(f.mod, r.m); assert.equal(f.ti, r.ti); assert.equal(formerMod(r.base, r.was, -1).ti, -1); assert.ok(!r.base.mods.some(m => m.id === r.was)); }
  assert.equal(formerMod(wand, 'nonsense', 0), null); assert.equal(formerMod(wand, id, 0), null);
  const craft = (mode, picks, more = {}) => ({version: 2, base: wandId, mode, picks, ...more}), picks = c => JSON.parse(JSON.stringify(currentCraft(c, wand).picks)), today = craft('finish', [{id, ti: 1, role: 'keep'}, {id: other, ti: 0, role: 'add'}]);
  assert.equal(currentCraft(today, wand), today, 'nothing to change: the very craft'); for (const odd of [null, {}, {picks: 'x'}, craft('custom', [null, {id: 'gone', ti: 0}])]) assert.equal(currentCraft(odd, wand), odd); assert.equal(currentCraft(today, undefined), today);
  assert.deepEqual(picks(craft('custom', [{id: was, ti: 0}, {id: other, ti: 2}])), [{id, ti: 1}, {id: other, ti: 2}]);
  // (On an item it was the essence's, so it is crafted. The rest of the entry stays as it is.)
  assert.deepEqual(picks(craft('finish', [{id: was, ti: 0, role: 'keep', must: true}])), [{id, ti: 1, role: 'keep', must: true, crafted: true}]); assert.deepEqual(picks(craft('finish', [{id: was, ti: 0, role: 'add', must: false}])), [{id, ti: 1, role: 'add', must: false}]);
  assert.deepEqual(picks(craft('finish', [{id: was, ti: -1, role: 'keep'}])), [{id, ti: -1, role: 'keep', crafted: true}]);
  // Both entries in one craft: the low roll that has to go and the essence's to add are one modifier now, which is wanted better.
  for (const order of [0, 1]) { const both = [{id, ti: 3, role: 'junk', fractured: false}, {id: was, ti: 0, role: 'add', must: true}]; if (order) both.reverse(); assert.deepEqual(picks(craft('finish', both)), [{id, ti: 3, role: 'up', want: 1, fractured: false, must: true}]); }
  // And the other way round, the essence's on the item and the +3 that rolls to add.
  assert.deepEqual(picks(craft('finish', [{id: was, ti: 0, role: 'junk', crafted: true}, {id, ti: 0, role: 'add'}])), [{id, ti: 1, role: 'up', want: 0, crafted: true}]);
  // "All T1" has no tiers to choose.
  assert.deepEqual([currentCraft(craft('perfect', [{id: was, ti: 0}]), wand).mode, currentCraft(craft('perfect', [{id, ti: 0}]), wand).mode], ['custom', 'perfect']);
  // A request to the engine (a script, a saved request) with the old id: the same answer as with today's.
  setPrices(E, MARKETS.LIVE_LIKE, {orb: 1, omen: 40, ess: 6, bone: 3}); const ask = (targets, start) => planItem(E, {baseId: wandId, itemLevel: 82, basePrice: 1, targets, ...(start ? {start} : {}), solver: {trials: 0}, search: {trials: 20}}), answer = r => { assert.ok(r.solver && r.solver.ok, JSON.stringify(r).slice(0, 300)); return JSON.stringify([r.targets, r.start, r.solver]); };
  assert.equal(answer(ask([{id: was, tier: 0}])), answer(ask([{id, tier: 1}])));
  const cast = wand.mods.find(m => m.name === '#% increased Cast Speed' && !m.des && !m.essOnly), goal = [{id: cast.id, tier: 4}]; assert.equal(answer(ask(goal, {rarity: 'rare', keep: [{id: was, tier: 0}]})), answer(ask(goal, {rarity: 'rare', keep: [{id, tier: 1, crafted: true}]})));
});
