'use strict';
// Bases that hold another number of modifiers than their class. A Penumbra Ring says "+2 Prefix Modifiers allowed" and "-2 Suffix
// Modifiers allowed": five prefixes and one suffix. The planner's base is the item class ("Ring"), and it took every ring for three and
// three, which made the owner's ring an item that cannot exist.
//
// The game's glossary, "Changes to Allowed Modifier Count": "Changes to the number of Prefixes or Suffixes allowed on an item are applied
// to the base limit imposed by the item's Rarity. For example: An item with +1 Suffix Modifier allowed can have 1 Prefix and 2 Suffixes
// when Magic, or 3 Prefixes and 4 Suffixes when Rare. An item with -1 Prefix Modifier allowed and -1 Suffix Modifier allowed can have
// no Prefixes or Suffixes when Magic, and 2 Prefixes and 2 Suffixes when Rare".
// Which bases have such a line is in renderer/client-facts.js (baseTypes), from the client's table of base items.
const test = require('node:test'), assert = require('node:assert/strict');
const {createEngine, planItem} = require('../engine.cjs');
const {MARKETS} = require('./support/markets.cjs'), {setPrices} = require('./support/fixed-prices.cjs'), {prng, pick} = require('./support/random-crafts.cjs');
const checker = require('./checker/rules.cjs'), bridge = require('./checker/bridge.cjs');

const SHIFT = Number(process.env.POE2_CHECK_SEED || 0) * 1000003, plain = x => JSON.parse(JSON.stringify(x));
const E = createEngine(); setPrices(E, {...MARKETS.LIVE_LIKE});
const named = (X, name) => Object.values(X.BASES).find(b => b.name === name), RING = named(E, 'Ring'), AMULET = named(E, 'Amulet');
const mod = (base, name, side) => base.mods.find(m => m.name === name && !m.des && !m.essOnly && !m.blood && !m.tree && (!side || m.type === side));
const LIFE = '+# to maximum Life', MANA = '+# to maximum Mana', FIRE = '+#% to Fire Resistance', COLD = '+#% to Cold Resistance', RARITY = '#% increased Rarity of Items found';
// What each of them holds: [prefixes, suffixes] when Rare, and when Magic. By the glossary's rule, worked out by hand.
const HOLDS = {
  'Dusk Ring': ['Ring', [4, 2], [2, 0]], 'Gloam Ring': ['Ring', [2, 4], [0, 2]], 'Penumbra Ring': ['Ring', [5, 1], [3, 0]], 'Tenebrous Ring': ['Ring', [1, 5], [0, 3]],
  'Dusk Amulet': ['Amulet', [4, 2], [2, 0]], 'Gloam Amulet': ['Amulet', [2, 4], [0, 2]], 'Penumbra Amulet': ['Amulet', [5, 1], [3, 0]], 'Tenebrous Amulet': ['Amulet', [1, 5], [0, 3]],
  'Twisted Amulet': ['Amulet', [2, 3], [0, 1]], 'Lament Amulet': ['Amulet', [2, 3], [0, 1]], 'Distorted Amulet': ['Amulet', [3, 2], [1, 0]], 'Portent Amulet': ['Amulet', [3, 2], [1, 0]], 'Absent Amulet': ['Amulet', [2, 2], [0, 0]],
};
const craft = (X, base, type, opts = {}) => Object.assign(X.planContext(base, opts.keep || [], opts.remove || [], opts.want || [], opts.level || 82, opts.rarity || 'normal', opts.rarity ? 'finish' : 'custom', {leftovers: true, ...(type ? {baseType: type} : {}), ...(opts.more || {})}), {league: 'challenge'});
const item = (rarity, mods) => ({rarity, mods, corrupted: false, sanctified: false, mirrored: false});

test('the facts: thirteen bases with other limits and four with more quality, each with its item class', () => {
  const F = E.CLIENT_FACTS.baseTypes, limits = Object.keys(F).filter(n => 'prefix' in F[n] || 'suffix' in F[n]).sort(); assert.deepEqual(limits, Object.keys(HOLDS).sort());
  // The lines on the items themselves: "+2 Prefix Modifiers allowed", "-2 Suffix Modifiers allowed".
  assert.deepEqual(plain(F['Penumbra Ring']), {class: 'Rings', prefix: 2, suffix: -2}); assert.deepEqual(plain(F['Absent Amulet']), {class: 'Amulets', prefix: -1, suffix: -1}); assert.deepEqual(plain(F['Twisted Amulet']), {class: 'Amulets', prefix: -1});
  for (const [name, [base, rare]] of Object.entries(HOLDS)) assert.deepEqual([F[name].class, 3 + (F[name].prefix || 0), 3 + (F[name].suffix || 0)], [base + 's', ...rare], name);
  assert.deepEqual(plain(Object.keys(F).filter(n => !limits.includes(n)).sort().map(n => [n, F[n]])), [['Breach Ring', {class: 'Rings', quality: 20}], ['Greatbow', {class: 'Bows', quality: 20}], ['Refined Breach Ring', {class: 'Rings', quality: 25}], ['Warbow', {class: 'Bows', quality: 20}]]);
  // Each belongs to a base of the planner's: a base of another class in a later list would be passed over in silence, so it fails here.
  for (const name of Object.keys(F)) assert.equal(Object.values(E.BASES).filter(b => E.baseTypesOf(b).includes(name)).length, 1, name);
  // The engine has them by the planner's base, and only for that base.
  assert.deepEqual(plain(E.baseTypesOf(RING)), ['Breach Ring', 'Dusk Ring', 'Gloam Ring', 'Penumbra Ring', 'Refined Breach Ring', 'Tenebrous Ring']); assert.equal(E.baseTypesOf(AMULET).length, 9); assert.deepEqual(plain(E.baseTypesOf(named(E, 'Gloves (STR)'))), []);
  assert.deepEqual(plain(E.baseType(RING, 'Penumbra Ring')), {name: 'Penumbra Ring', class: 'Rings', prefix: 2, suffix: -2}); assert.equal(E.baseType(AMULET, 'Penumbra Ring'), null); assert.equal(E.baseType(RING, 'Gold Ring'), null); assert.equal(E.baseType(RING, null), null);
});

test('what each base holds, Rare and Magic: the change is applied to the limit of the rarity, and the glossary\'s two examples come out', () => {
  for (const [name, [base, rare, magic]] of Object.entries(HOLDS)) {
    const C = craft(E, named(E, base), name), at = rarity => { const l = E.craftLimits(C.cap, rarity); return [l.prefix, l.suffix]; };
    assert.equal(C.baseType, name); assert.deepEqual([at('rare'), at('magic'), at('normal')], [rare, magic, [0, 0]], name);
    // The checker has its own table and its own sum.
    const theirs = rarity => { const l = checker.limits(bridge.itemOf(E, C, item(rarity, []))); return [l.prefix, l.suffix]; }; assert.deepEqual([theirs('rare'), theirs('magic'), theirs('normal')], [rare, magic, [0, 0]], name + ', by the checker');
  }
  // The glossary's examples: "+1 Suffix Modifier allowed" (the rune Serle's Triumph) and "-1 Prefix Modifier allowed and -1 Suffix Modifier allowed" (an Absent Amulet).
  const gloves = named(E, 'Gloves (STR)'), rune = craft(E, gloves, null, {more: {extraSuffix: true}}); assert.deepEqual(plain([E.craftLimits(rune.cap, 'magic'), E.craftLimits(rune.cap, 'rare')].map(l => [l.prefix, l.suffix])), [[1, 2], [3, 4]]);
  const absent = craft(E, AMULET, 'Absent Amulet'); assert.deepEqual(plain([E.craftLimits(absent.cap, 'magic'), E.craftLimits(absent.cap, 'rare')].map(l => [l.prefix, l.suffix])), [[0, 0], [2, 2]]);
  // A plain ring is as it was, and so is a base with more quality only: three and three, one and one.
  for (const type of [null, 'Breach Ring']) { const C = craft(E, RING, type); assert.deepEqual(plain([E.craftLimits(C.cap, 'magic'), E.craftLimits(C.cap, 'rare')].map(l => [l.prefix, l.suffix])), [[1, 1], [3, 3]]); assert.equal(C.baseType, type); }
  // A name that is no base of this class is refused, not passed over.
  assert.throws(() => craft(E, AMULET, 'Penumbra Ring'), /Penumbra Ring.*is not a kind of Amulet that the planner knows/); assert.throws(() => craft(E, RING, 'Gold Ring'), /is not a kind of Ring/);
});

test('the rules on a Penumbra Ring: a Magic ring takes three prefixes and no suffix, a Rare one five and one', () => {
  const C = craft(E, RING, 'Penumbra Ring'), menu = E.craftMenu(C), orb = kind => menu.find(a => a.kind === kind && !a.minLvl && !a.omen && !(a.omens || []).length);
  const prefixes = [LIFE, MANA, RARITY, '#% increased Fire Damage', '#% increased Cold Damage', '+# to Accuracy Rating'].map(n => mod(RING, n, 'prefix')), suffixes = [FIRE, COLD].map(n => mod(RING, n)); assert.ok(prefixes.every(Boolean) && suffixes.every(Boolean));
  const P = n => prefixes.slice(0, n).map(m => E.sMod(m, m.tiers.length - 1)), S = n => suffixes.slice(0, n).map(m => E.sMod(m, m.tiers.length - 1)), agrees = (st, a) => { const c = bridge.compareAction(E, C, st, a); assert.ok(c.agree, JSON.stringify(c)); return c; };
  // Transmutation: a prefix, always. On a plain ring it is a suffix more often than not.
  const first = E.craftOutcomes(C, E.craftStart(C), orb('transmute')); assert.ok(first.length > 50 && first.every(o => o.added.type === 'prefix')); assert.ok(Math.abs(first.reduce((n, o) => n + o.p, 0) - 1) < 1e-12); agrees(E.craftStart(C), orb('transmute'));
  const plainRing = craft(E, RING, null); assert.ok(E.craftOutcomes(plainRing, E.craftStart(plainRing), E.craftMenu(plainRing).find(a => a.kind === 'transmute' && !a.minLvl)).some(o => o.added.type === 'suffix'));
  // Augmentation: a second and a third prefix; with three on, no room.
  for (const n of [1, 2]) { const st = item('magic', P(n)); assert.equal(E.craftRefusal(C, st, orb('augment')), null, `${n} on`); assert.ok(E.craftOutcomes(C, st, orb('augment')).every(o => o.added.type === 'prefix')); agrees(st, orb('augment')); }
  assert.ok(E.craftRefusal(C, item('magic', P(3)), orb('augment'))); agrees(item('magic', P(3)), orb('augment'));
  // Which items can exist.
  const can = st => [E.simStateError(st, C.cap) === null, checker.problems(bridge.itemOf(E, C, st)).length === 0];
  assert.deepEqual([can(item('magic', P(3))), can(item('magic', P(4))), can(item('magic', S(1))), can(item('rare', [...P(5), ...S(1)])), can(item('rare', [...P(6)])), can(item('rare', [...P(4), ...S(2)]))], [[true, true], [false, false], [false, false], [true, true], [false, false], [false, false]]);
  assert.deepEqual(can(item('rare', [...P(4), ...S(2)])).concat(E.simStateError(item('rare', [...P(3), ...S(3)]), craft(E, RING, null).cap) === null), [false, false, true], 'the plain ring is as it was');
  // A Regal Orb on three prefixes: a fourth, or the one suffix. An Exalted Orb on five prefixes: only the suffix.
  const regal = E.craftOutcomes(C, item('magic', P(3)), orb('regal')); assert.ok(regal.some(o => o.added.type === 'prefix') && regal.some(o => o.added.type === 'suffix')); agrees(item('magic', P(3)), orb('regal'));
  const last = E.craftOutcomes(C, item('rare', P(5)), orb('exalt')); assert.ok(last.length > 0 && last.every(o => o.added.type === 'suffix')); agrees(item('rare', P(5)), orb('exalt')); assert.ok(E.craftRefusal(C, item('rare', [...P(5), ...S(1)]), orb('exalt')));
});

test('an Absent Amulet: a Magic one holds nothing, so the planner uses no Orb of Transmutation on it and makes it Rare at once', () => {
  const C = craft(E, AMULET, 'Absent Amulet', {want: [E.flatten(mod(AMULET, LIFE), 5), E.flatten(mod(AMULET, FIRE), 5)], more: {basePrice: 1}}), menu = E.craftMenu(C), start = E.craftStart(C);
  const transmute = menu.find(a => a.kind === 'transmute' && !a.minLvl); assert.equal(E.craftRefusal(C, start, transmute), 'empty_eligible_pool'); assert.ok(bridge.compareAction(E, C, start, transmute).agree);
  const plan = E.solvePlan(C, {maxMs: 0}); assert.equal(plan.ok, true, plan.reason); assert.ok(plan.tools.includes('Orb of Alchemy') && !plan.tools.includes('Orb of Transmutation'), plan.tools.join(', '));
  // Alchemy gives four modifiers, and this amulet holds exactly two and two.
  // (The engine takes the orb's first modifier as its result and the other three as steps that follow by themselves, "roll".)
  const alch = menu.find(a => a.kind === 'alch'), roll = menu.find(a => a.kind === 'roll'), R = prng(17 + SHIFT); assert.ok(E.craftOutcomes(C, start, alch).length > 0);
  for (let i = 0; i < 40; i++) { let st = E.craftResultState(start, E.craftDraw(C, start, alch, R)); while (st.pending > 0) st = E.craftResultState(st, E.craftDraw(C, st, roll, R));
    const count = side => st.mods.filter(m => m.type === side).length; assert.deepEqual([st.rarity, count('prefix'), count('suffix')], ['rare', 2, 2]); assert.deepEqual(checker.problems(bridge.itemOf(E, C, st)), []); }
  const sim = E.solverSimulate(C, plan.solution, 1500, 5, {maxMs: 60000}); assert.equal(sim.completed, sim.trials); assert.ok(Math.abs(sim.mean - plan.expected) < 4 * sim.standardError + 1e-9, `${plan.expected} against ${sim.mean} ± ${sim.standardError}`);
});

// Engine and checker, action by action, on random walks over every such base.
test('on random walks over all thirteen bases the engine and the checker agree on every action, and on which items can exist', () => {
  const R = prng(6113 + SHIFT), CHOICES = new Set(['engine-refuses-allowed/unsafe_essence_replacement', 'engine-refuses-allowed/essence_needs_room_on_its_side', 'engine-refuses-allowed/reveal_needs_a_chance']), off = {}; let compared = 0, allowed = 0, sideFull = 0;
  for (let walk = 0; walk < 260; walk++) {
    const name = Object.keys(HOLDS)[walk % 13], base = named(E, HOLDS[name][0]), C = craft(E, base, name, {level: pick(R, [35, 64, 82]), more: R() < 0.4 ? {basePrice: 3} : {}}); let st = E.craftStart(C);
    for (let step = 0, len = 2 + Math.floor(R() * 9); step < len; step++) {
      for (const a of E.craftMenu(C)) { const r = bridge.compareAction(E, C, st, a); compared++; if (r.agree) { if (!r.engineReason) allowed++; continue; } const key = r.kind + '/' + (r.kind === 'engine-refuses-allowed' ? r.engineReason : r.rule || 'chances'); if (!CHOICES.has(key)) off[key] = `${name}, ${st.rarity} [${st.mods.map(m => m.name).join('; ')}], ${r.tools.join(' + ')}: ${r.text || ''}`; }
      const legal = E.legalCraftActions(C, st); if (!legal.length) break; st = E.craftResultState(st, E.craftDraw(C, st, pick(R, legal), R));
      const lim = E.craftLimits(C.cap, st.rarity); for (const side of ['prefix', 'suffix']) { const n = st.mods.filter(m => m.type === side).length; assert.ok(n <= lim[side], `${name}: ${n} ${side}es on a ${st.rarity} item`); if (n === lim[side] && lim[side] !== (st.rarity === 'rare' ? 3 : 1) && lim[side] > 0) sideFull++; }
      assert.equal(E.simStateError(st, C.cap), null); assert.deepEqual(checker.problems(bridge.itemOf(E, C, st)), []);
    }
  }
  assert.deepEqual(off, {}); assert.ok(compared > 30000 && allowed > 3000 && sideFull > 200, `${compared} comparisons, ${allowed} allowed by both, ${sideFull} times a side was full at another number than a plain item's`);
  // Items put together at random, legal or not.
  let agree = 0, legal = 0;
  for (let i = 0; i < 3000; i++) {
    const name = Object.keys(HOLDS)[i % 13], base = named(E, HOLDS[name][0]), C = craft(E, base, name), rarity = pick(R, ['magic', 'rare', 'rare']), usable = base.mods.filter(m => !m.des && !m.essOnly && !m.blood && !m.tree), mods = [];
    for (let k = 0, n = Math.floor(R() * (rarity === 'magic' ? 4 : 8)); k < n; k++) { const raw = pick(R, usable); mods.push(E.sMod(raw, Math.floor(R() * raw.tiers.length))); }
    const st = item(rarity, mods), mine = E.simStateError(st, C.cap), theirs = checker.problems(bridge.itemOf(E, C, st)); assert.equal(!mine, !theirs.length, `${name}, ${rarity} [${mods.map(m => m.type).join(' ')}]: engine ${mine}, checker ${JSON.stringify(theirs)}`); agree++; if (!mine) legal++;
  }
  assert.ok(legal > 300 && agree - legal > 1000, `${legal} legal, ${agree - legal} not`);
});

// (This test planned a Penumbra Ring, a Dusk Ring and a Tenebrous Ring from a white one, with a fresh base to start over on. Those bases only come as Rare, issue 46: no plan begins with a
// white one any more, see the next test. The sums are the same on the amulets of the same kind that do have a white one.)
test('a plan on a Distorted Amulet, worked out by hand: the Transmutation draws from the prefixes alone', () => {
  // Wanted: Life of the lowest tier or better, on a Normal amulet of level 82; other modifiers may stay. Orb 1 ex, a fresh amulet 0.5 ex, and
  // an Augmentation so dear that a miss is started over (and so is every other tool). Each try costs the orb, and a miss an amulet: V = orb + (1 - p)(amulet + V).
  const X = createEngine(); setPrices(X, {...Object.fromEntries(Object.keys(MARKETS.LIVE_LIKE).map(n => [n, 5000])), ...Object.fromEntries(['Lesser ', '', 'Greater ', 'Perfect '].map(g => [g + 'Essence of the Body', 5000])), 'Orb of Transmutation': 1}, {orb: 5000, omen: 5000, ess: 5000, bone: 5000, rune: 5000, mark: 5000});
  const amulet = named(X, 'Amulet'), life = mod(amulet, LIFE), want = [X.flatten(life, life.tiers.length - 1)], weight = m => m.tiers.filter(t => t.ilvl <= 82).reduce((n, t) => n + t.weight, 0), rolls = amulet.mods.filter(m => !m.des && !m.essOnly && !m.blood && !m.tree);
  const pool = side => rolls.filter(m => !side || m.type === side).reduce((n, m) => n + weight(m), 0), cost = p => (1 + (1 - p) * 0.5) / p; assert.equal(life.type, 'prefix');
  for (const [type, p] of [['Distorted Amulet', weight(life) / pool('prefix')], [null, weight(life) / pool()], ['Portent Amulet', weight(life) / pool('prefix')]]) {
    const C = craft(X, amulet, type, {want, more: {basePrice: 0.5}}), plan = X.solvePlan(C, {maxMs: 0}); assert.equal(plan.ok, true, plan.reason);
    assert.deepEqual([...plan.tools].sort(), ['Orb of Transmutation', 'a fresh base'], String(type)); assert.ok(Math.abs(plan.expected - cost(p)) < 1e-9, `${type}: ${plan.expected} against ${cost(p)} by hand (p = ${p})`);
    const sim = X.solverSimulate(C, plan.solution, 3000, 7, {maxMs: 60000}); assert.equal(sim.completed, sim.trials); assert.ok(Math.abs(sim.mean - plan.expected) < 4 * sim.standardError + 1e-9, `${type}: ${plan.expected} against ${sim.mean} ± ${sim.standardError}`);
  }
  // (Life weighs the same on both; the Distorted Amulet's pool is the prefixes only, so it is the cheaper one by the weight of the suffixes.)
  assert.ok(pool('prefix') < pool() && pool('suffix') > 0);
  // A Twisted Amulet is the other way round: its Magic amulet holds no prefix, so the Transmutation never gives Life, and the plan goes another way.
  const T = craft(X, amulet, 'Twisted Amulet', {want, more: {basePrice: 0.5}}), twisted = X.solvePlan(T, {maxMs: 0}); assert.equal(twisted.ok, true, twisted.reason);
  assert.ok(X.craftOutcomes(T, X.craftStart(T), X.craftMenu(T).find(a => a.kind === 'transmute' && !a.minLvl)).every(o => o.added.type === 'suffix'));
  const sim = X.solverSimulate(T, twisted.solution, 2000, 9, {maxMs: 60000}); assert.equal(sim.completed, sim.trials); assert.ok(Math.abs(sim.mean - twisted.expected) < 4 * sim.standardError + 1e-9, `${twisted.expected} against ${sim.mean} ± ${sim.standardError}`);
});

// Issue 46. Penumbra Rings only come as Rare (the owner, in the game), and the seven other bases of that family are taken to be the same. The page said so for a new craft, and still a
// plan from a Rare one gave it up for a fresh Normal one, practice handed out a Normal one, and the search planned from one.
const RARE_ONLY = ['Dusk', 'Gloam', 'Penumbra', 'Tenebrous'].flatMap(n => [[n + ' Ring', 'Ring'], [n + ' Amulet', 'Amulet']]);
test('a base that only comes as Rare is never started over as a Normal one: not in a plan, not by the rules, not in practice; another Rare one like it can still be bought', () => {
  const P = page(); setPrices(P, {...MARKETS.LIVE_LIKE}); const reach = plan => { const R = plan.solution, seen = new Set([R.start]), queue = [R.start], out = []; while (queue.length) { const i = queue.pop(), a = R.choice[i], s = R.states[i]; out.push([s === 'dead' ? 'dead' : s.r, a ? R.menu[a.m].kind : null]); if (a) for (const j of a.to) if (!seen.has(j)) { seen.add(j); queue.push(j); } } return out; };
  assert.deepEqual(RARE_ONLY.map(([name]) => name).filter(n => !E.rareOnlyBase(n)), []); assert.equal(Object.keys(HOLDS).filter(n => E.rareOnlyBase(n)).length, 8); assert.deepEqual([...checker.ONLY_RARE].sort(), RARE_ONLY.map(([name]) => name).sort(), 'the checker has the same bases, in a list of its own');
  for (const [type, of] of [...RARE_ONLY, [null, 'Ring'], ['Distorted Amulet', 'Amulet']]) {
    const base = named(P, of), only = type != null && P.rareOnlyBase(type), side = type && HOLDS[type][1][0] ? 'prefix' : 'suffix', junk = base.mods.filter(m => !m.des && !m.essOnly && !m.blood && !m.tree && m.type === side && m.name !== LIFE).slice(0, 1).map(m => P.flatten(m, m.tiers.length - 1));
    const want = [P.flatten(mod(base, type && !HOLDS[type][1][0] ? FIRE : LIFE), 7)];
    for (const more of [{basePrice: 1}, {basePrice: 1, startPrice: 3}, {startPrice: 3}]) {
      // A Rare one with a mod to remove, and a fresh base at 1 ex: on a plain ring the plan starts over on it. On these it never does, and no item of the plan is Normal or Magic.
      const C = craft(P, base, type, {remove: junk, want, rarity: 'rare', more}), plan = P.solvePlan(C, {maxMs: 0}), what = `${type || 'a plain ring'}, ${JSON.stringify(more)}`; assert.equal(plan.ok, true, `${what}: ${plan.reason} ${plan.detail}`);
      const items = reach(plan), fresh = items.some(([r, kind]) => kind === 'restart' || r === 'normal' || r === 'magic');
      assert.equal(fresh, !only && more.basePrice != null, `${what}: ${JSON.stringify(items.slice(0, 6))}`); assert.equal(plan.tools.includes('a fresh base'), !only && more.basePrice != null, what); assert.equal(plan.startOver.positions > 0, !only && more.basePrice != null, what);
      // The rule functions: no such step in the list, and the reason where it is asked for. The checker says the same. Buying another one like the starting item stays a step.
      const st = P.craftStart(C), restart = {kind: 'restart', ledger: {'base:new': 1}}, rebuy = {kind: 'rebuy', ledger: {'base:start': 1}};
      assert.equal(P.craftMenu(C).some(a => a.kind === 'restart'), !only && more.basePrice != null, what); assert.equal(P.craftRefusal(C, st, restart), more.basePrice == null ? 'no_base_price' : only ? 'base_only_comes_as_rare' : null, what);
      if (more.basePrice != null) { const c = bridge.compareAction(P, C, st, restart); assert.ok(c.agree, JSON.stringify(c)); assert.equal(c.rule, only ? 'no-normal-base' : null, what); }
      assert.equal(P.craftRefusal(C, st, rebuy), more.startPrice == null ? 'no_start_price' : null, what); if (more.startPrice != null) assert.ok(P.legalCraftActions(C, st).some(a => a.kind === 'rebuy'), what);
      if (only) { assert.match(plan.caveats[1], new RegExp(`^${type}s ${type === 'Penumbra Ring' ? 'only come as Rare' : 'are taken to come only as Rare, like Penumbra Rings \\(not confirmed in game\\)'}, so this plan never starts over on a white one`)); assert.equal(plan.tools.includes('another item like the starting one'), items.some(([, kind]) => kind === 'rebuy')); }
      // Played out by the rules: every try ends, without a fresh base.
      if (only) { const sim = P.solverSimulate(C, plan.solution, 60, 5, {maxMs: 60000}); assert.equal(sim.completed, sim.trials, what); assert.ok(!('base:new' in sim.counts) && !('a fresh base' in sim.counts), what); }
    }
    // The search itself, asked directly for a plan from a white one or a Magic one: there is no such item. On a base that has a white one there is a plan.
    for (const rarity of [undefined, 'magic']) { const got = P.solvePlan(craft(P, base, type, {want, rarity, more: {basePrice: 1}}), {maxMs: 0}); assert.deepEqual(only ? [got.ok, got.reason, got.detail] : [got.ok], only ? [false, 'invalid-item', 'base_only_comes_as_rare'] : [true], `${type}, from ${rarity || 'a white one'}`); }
  }
  // planItem, with no item to start from: refused, with the reason. With a Rare one it plans.
  const id = Object.keys(E.BASES).find(k => E.BASES[k] === RING), none = planItem(createEngine(), {baseId: id, baseType: 'Penumbra Ring', itemLevel: 82, prices: {...MARKETS.LIVE_LIKE}, basePrice: 1, targets: [{id: mod(RING, LIFE).id, tier: 7}], leftovers: true, solver: {trials: 0, maxMs: 0}});
  assert.deepEqual([none.ok, none.reason, none.detail], [false, 'invalid-item', 'base_only_comes_as_rare']); assert.match(none.message, /^Penumbra Rings only come as Rare\. /);
  // The Finish tab's check: a Magic one is no item.
  const kind = n => E.baseType(named(E, n.endsWith('Ring') ? 'Ring' : 'Amulet'), n); assert.equal(E.finishInputError([], [], [], 'magic', 82, {kind: kind('Penumbra Ring')}), 'Penumbra Rings only come as Rare. Set the rarity of your item to Rare.');
  assert.equal(E.finishInputError([], [], [], 'magic', 82, {kind: kind('Gloam Amulet')}), 'Gloam Amulets are taken to come only as Rare, like Penumbra Rings (not confirmed in game). Set the rarity of your item to Rare.'); assert.equal(E.finishInputError([], [], [], 'rare', 82, {kind: kind('Penumbra Ring')}), null); assert.equal(E.finishInputError([], [], [], 'magic', 82, {kind: kind('Distorted Amulet')}), null);
});

test('practice on a base that only comes as Rare: starting over on a fresh base is refused with the reason and spends nothing, and the made-up Rare one still comes from an Orb of Alchemy', () => {
  const P = page(); setPrices(P, {...MARKETS.LIVE_LIKE}); const id = Object.keys(P.BASES).find(k => P.BASES[k].name === 'Ring');
  // A copy of the owner's ring, with a price typed for a fresh base, as the Practice tab has it.
  const read = P.practiceRead(REAL.penumbra); assert.equal(read.ok, true, read.problem); const {C, vals} = P.practiceCraft(Object.assign({basePrice: 1}, read)), S = P.practiceStart(C, {seed: 3, vals});
  const tool = P.practiceActions(C, S).tools.find(t => t.id === 'base:new'); assert.equal(tool.can, false); assert.equal(tool.why, 'Penumbra Rings only come as Rare, so there is no white one to start over on.');
  const tried = P.practiceDo(C, S, {tool: 'base:new'}); assert.equal(tried.refused.code, 'base_only_comes_as_rare'); assert.equal(tried.refused.why, tool.why); assert.equal(tried.P, S, 'the session is as it was'); assert.deepEqual(plain(P.practiceView(C, tried.P).spent.counts), []); assert.equal(P.practiceView(C, tried.P).rarity, 'rare');
  // A plain ring has that step, and gets a Normal one.
  const usual = P.practiceCraft({base: id, itemLevel: 82, basePrice: 1, item: {rarity: 'rare', runes: [], mods: [{id: mod(RING, LIFE).id, side: 'prefix', ti: 3}]}}), U = P.practiceDo(usual.C, P.practiceStart(usual.C, {seed: 3}), {tool: 'base:new'}); assert.equal(U.refused, undefined); assert.equal(P.practiceView(usual.C, U.P).rarity, 'normal');
  // What the page does for "Start with a Rare one" (practice-page.js, madeUpRare): an Orb of Alchemy on a made-up Normal one. That way stays, for every one of the eight.
  for (const [type, of] of RARE_ONLY) {
    const base = Object.keys(P.BASES).find(k => P.BASES[k].name === of), made = P.practiceCraft({base, itemLevel: 82, baseType: type}), got = P.practiceDo(made.C, P.practiceStart(made.C, {seed: 9, vals: made.vals}), {tool: 'orb:alch'});
    assert.equal(got.refused, undefined, type); assert.equal(got.P.item.rarity, 'rare'); assert.equal(got.P.item.mods.length, 4, type);
    // Practice on that item: no way to a fresh base, with a price for one or without.
    const item = {rarity: 'rare', runes: [], mods: got.P.item.mods.map(m => ({id: m.id, side: m.type, ti: m.ti}))}, on = P.practiceCraft({base, itemLevel: 82, baseType: type, basePrice: 2, item}), Q = P.practiceStart(on.C, {seed: 1});
    assert.ok(!P.practiceActions(on.C, Q).tools.some(t => t.kind === 'restart' && t.can), type); assert.ok(P.practiceDo(on.C, Q, {tool: 'base:new'}).refused, type);
  }
  // A copied text that says Normal or Magic of such a base is no item of the game's.
  const white = P.practiceRead(REAL.penumbra.replace('Rarity: Rare', 'Rarity: Magic')); assert.equal(white.ok, false); assert.equal(white.problem, 'Penumbra Rings only come as Rare. This text says Magic.');
});

test('an item in hand: five prefixes and one suffix are a Penumbra Ring, and no plain ring; the messages name the numbers of that base', () => {
  const flat = (name, side) => E.flatten(mod(RING, name, side), 0), five = [LIFE, MANA, RARITY, '#% increased Fire Damage', '#% increased Cold Damage'].map(n => flat(n, 'prefix')), one = [flat(FIRE)], two = [flat(FIRE), flat(COLD)];
  const check = (keep, type, rarity = 'rare', want = []) => E.finishInputError(keep, [], want, rarity, 82, type ? {kind: E.baseType(RING, type)} : {});
  assert.equal(check([...five, ...one], 'Penumbra Ring'), null); assert.match(check([...five, ...one], null), /A Rare item can already have at most 3 prefixes/);
  assert.match(check([...five, ...two], 'Penumbra Ring'), /A Rare item can already have at most 1 suffix\b/);
  // (A Magic Penumbra Ring was held against "at most 3 prefixes" here. There is no Magic one, issue 46: that is said first. The numbers of a Magic item are held on an amulet that has one.)
  assert.equal(check(five.slice(0, 4), 'Penumbra Ring', 'magic'), 'Penumbra Rings only come as Rare. Set the rarity of your item to Rare.');
  { const lifeA = E.flatten(mod(AMULET, LIFE, 'prefix'), 0), manaA = E.flatten(mod(AMULET, MANA, 'prefix'), 0), fireA = E.flatten(mod(AMULET, FIRE), 0), onAmulet = (keep, type) => E.finishInputError(keep, [], [], 'magic', 82, {kind: E.baseType(AMULET, type)});
    assert.equal(onAmulet([lifeA], 'Distorted Amulet'), null); assert.match(onAmulet([lifeA, manaA], 'Distorted Amulet'), /A Magic item can already have at most 1 prefix\b/); assert.match(onAmulet([fireA], 'Distorted Amulet'), /A Magic item can already have at most 0 suffixes/); }
  assert.match(check([...five.slice(0, 4), ...one], 'Penumbra Ring', 'rare', [flat(COLD)]), /Keepers \+ target suffixes exceed 1\. Remove or drop a target\.$/, 'and no rune is offered for a ring');
  // The craft itself: the ring as a starting item, and a plan that changes its suffix.
  const C = craft(E, RING, 'Penumbra Ring', {keep: five, remove: one, want: [flat(COLD)], rarity: 'rare', more: {startPrice: 4000}}); assert.equal(E.simStateError(E.craftStart(C), C.cap), null); assert.equal(E.craftGoalError(C), null);
  const plan = E.solvePlan(C, {maxMs: 0}); assert.equal(plan.ok, true, plan.reason);
  // The same ring taken for a plain one is no item, and the search says so.
  const wrong = E.solvePlan(craft(E, RING, null, {keep: five, remove: one, want: [flat(COLD)], rarity: 'rare', more: {startPrice: 4000}}), {maxMs: 0}); assert.deepEqual([wrong.ok, wrong.reason, wrong.detail], [false, 'invalid-item', 'illegal_affix_state']);
});

test('planItem: baseType names the base, and an item that only such a base can be is planned', () => {
  const id = Object.keys(E.BASES).find(k => E.BASES[k] === RING), m = (name, side) => mod(RING, name, side).id, prices = {...MARKETS.LIVE_LIKE};
  const five = [LIFE, MANA, RARITY, '#% increased Fire Damage', '#% increased Cold Damage'].map(n => ({id: m(n, 'prefix'), tier: 0})), ask = more => planItem(createEngine(), {baseId: id, itemLevel: 82, prices, targets: [{id: m(COLD), tier: 4}], start: {rarity: 'rare', keep: five, remove: [{id: m(FIRE), tier: 0}]}, startPrice: 4000, leftovers: false, solver: {trials: 0, maxMs: 0}, search: {screenMs: 0, finalMs: 0, screenN: 4, finalN: 8, minTrials: 4}, ...more});
  const without = ask({}); assert.equal(without.ok, false); assert.equal(without.reason, 'invalid-item');
  const withIt = ask({baseType: 'Penumbra Ring'}); assert.notEqual(withIt.reason, 'invalid-item', withIt.message); assert.equal(withIt.baseType, 'Penumbra Ring'); assert.equal(withIt.solver.ok, true, withIt.solver.reason);
  assert.throws(() => ask({baseType: 'Penumbra Amulet'}), /baseType must be one of: Breach Ring, Dusk Ring, Gloam Ring, Penumbra Ring, Refined Breach Ring, Tenebrous Ring/);
});

// ---------- the reader, the paste box and the page's answer ----------
const {page} = require('./support/page-kit.cjs'), {REAL, itemText} = require('./support/item-text.cjs'), {asker} = require('./support/paste-along.cjs'), {foreseen} = require('./support/solver-kit.cjs');
// An item as the game copies it, on a base of its own kind: the name, and the base's own lines in place of the implicit.
// (The game's text has Windows line ends, and so has the one the tests write.)
const asKind = (text, name, lines) => { const made = text.replace('Sapphire Ring', name).replace(/\{ Implicit Modifier[^}]*\}\r\n[^\r\n]*\r\n/, lines.length ? `{ Implicit Modifier }\r\n${lines.join('\r\n')}\r\n` : ''); if (made === text.replace('Sapphire Ring', name)) throw Error('the text has no implicit to replace'); return made; };
const PENUMBRA = ['+2 Prefix Modifiers allowed', '-2 Suffix Modifiers allowed'];

test('the reader: the base\'s own lines and its name, on the owner\'s ring and on others; a rune\'s line is not the base\'s', () => {
  const V = page().context.V, read = t => { const item = V.readItem(t); return [plain(item.allowed), V.readBaseType(item)]; };
  assert.deepEqual(read(REAL.penumbra), [{prefix: 2, suffix: -2}, 'Penumbra Ring']); assert.deepEqual(read(REAL.ring), [null, null]); assert.deepEqual(read(REAL.solar), [null, null]);
  assert.deepEqual(read(REAL.ring.replace('Gold Ring', 'Refined Breach Ring')), [null, 'Refined Breach Ring']); assert.deepEqual(read(REAL.ring.replace('Gold Ring', 'Breach Ring')), [null, 'Breach Ring']);
  assert.deepEqual(read(REAL.amulet.replace('Gold Amulet', 'Penumbra Ring')), [null, null], 'a name of another class is none');
  assert.deepEqual(read(REAL.maul + '\n+1 Suffix Modifier allowed (rune)'), [null, null]); assert.deepEqual(read(REAL.ring + '\n-1 Prefix Modifier allowed (implicit)'), [{prefix: -1}, null]);
  // All six modifiers of the owner's ring, each on its side: five prefixes and one suffix.
  const item = V.readItem(REAL.penumbra); assert.deepEqual(plain(item.mods.map(m => m.side)), ['prefix', 'prefix', 'prefix', 'prefix', 'prefix', 'suffix']); assert.ok(item.mods.every(m => V.readMatches(RING, m, true).length >= 1));
});

test('the paste box: a plan is for one kind of base, and an item of another kind is told so in plain words', async () => {
  const P = page(); setPrices(P, {...MARKETS.LIVE_LIKE}); const V = P.context.V, ring = named(P, 'Ring'), life = mod(ring, LIFE), mana = mod(ring, MANA), fire = mod(ring, FIRE), want = [P.flatten(life, 5), P.flatten(mana, 5), P.flatten(fire, 5)];
  const words = (p, r) => V.askHTML(r, p.about, true).replace(/<[^>]*>/g, ' ').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim(), R = prng(5);
  const made = (kind, lines) => asKind(itemText(ring, {rarity: 'rare', mods: [P.sMod(life, 5), P.sMod(mana, 5), P.sMod(fire, 5)]}, 82, R), kind, lines);
  const forKind = (type, from) => { const C = craft(P, ring, type, {want, more: {basePrice: 2}, ...from}), {plan} = V.planForPage(C, {maxMs: 0, simMs: 0, trials: 0}); assert.equal(plan.ok, true, plan.reason); return asker(P, C, plan); };
  // (A Penumbra Ring only comes as Rare, issue 46: its plan is made from a Rare one, with another one like it to buy. It was made from a white one here.)
  const penumbra = forKind('Penumbra Ring', {rarity: 'rare', remove: [P.flatten(mod(ring, COLD), 7)], more: {startPrice: 2}}), ordinary = forKind(null); assert.equal(penumbra.about.kind, 'Penumbra Ring'); assert.equal(ordinary.about.kind, null);
  // (A base that only takes more quality holds what a plain ring holds: its plan takes a plain ring, and a ring of that base.)
  const breach = forKind('Breach Ring'); assert.equal(breach.about.kind, null); for (const name of ['Breach Ring', 'Sapphire Ring']) { const r = await breach.paste(made(name, [])); assert.ok(r.answer && r.answer.done, name); }
  // The right kind: the finished ring is finished.
  const own = await penumbra.paste(made('Penumbra Ring', PENUMBRA)); assert.ok(own.answer && own.answer.done, words(penumbra, own)); const plainOne = await ordinary.paste(made('Sapphire Ring', [])); assert.ok(plainOne.answer && plainOne.answer.done);
  // Another kind, either way round; a kind by its name alone; and a base with such lines that the planner does not know.
  const other = await penumbra.paste(made('Sapphire Ring', [])); assert.match(words(penumbra, other), /This item doesn't fit the plan The plan is for a Penumbra Ring\. Your item is a plain one, which holds another number of prefixes and suffixes\./);
  const back = await ordinary.paste(made('Penumbra Ring', PENUMBRA)); assert.match(words(ordinary, back), /The plan is for a plain ring\. Your item is a Penumbra Ring, which holds another number of prefixes and suffixes\./);
  const dusk = await penumbra.paste(made('Dusk Ring', [])); assert.match(words(penumbra, dusk), /The plan is for a Penumbra Ring\. Your item is a Dusk Ring, which holds another number/);
  const strange = await ordinary.paste(made('Umbral Ring', ['+1 Prefix Modifier allowed'])); assert.match(words(ordinary, strange), /“Umbral Ring” allows another number of prefixes or suffixes than usual, and the planner doesn't know this base\./);
});

// A Breach Ring takes 40% quality and a Refined Breach Ring 45% (tests/quality.test.cjs). That is nothing to a plan without catalysts,
// and everything to one that counts on them: its last step brings the item to the most quality that the plan's base takes.
test('the paste box and a plan with catalysts: it is for a ring that takes that much quality, and a ring that takes more or less is told so', async () => {
  const FLESH = 'Flesh Catalyst', P = page(); setPrices(P, {...MARKETS.LIVE_LIKE, [FLESH]: 0.05}); const V = P.context.V, ring = named(P, 'Ring'), life = mod(ring, LIFE), R = prng(6);
  const words = (p, r) => V.askHTML(r, p.about, true).replace(/<[^>]*>/g, ' ').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim();
  const forKind = (type, min) => { const C = craft(P, ring, type, {want: [P.wantValue(life, min)], more: {basePrice: 1}}), {plan} = V.planForPage(C, {maxMs: 0, simMs: 0, trials: 0}); assert.equal(plan.ok, true, plan.reason); assert.ok(plan.quality.used); return asker(P, C, plan); };
  // The ring with Life at its best tier (120 to 139) and nothing else: what is left is the catalysts.
  const made = name => itemText(ring, {rarity: 'rare', mods: [P.sMod(life, 0)]}, 82, R).replace('Sapphire Ring', name).replace(/\+\d+\(120-139\)/, '+120(120-139)');      // (at its lowest roll: a better one may need no quality)
  const breach = forKind('Breach Ring', 150), refined = forKind('Refined Breach Ring', 150), ordinary = forKind(null, 135);
  assert.deepEqual(plain([breach, refined, ordinary].map(p => [p.about.kind, p.about.takes, p.about.quality])), [[null, 'Breach Ring', true], [null, 'Refined Breach Ring', true], [null, null, true]]);
  // Its own kind: the catalysts, as many as bring it to what the base takes.
  for (const [p, name, pct] of [[breach, 'Breach Ring', 40], [refined, 'Refined Breach Ring', 45], [ordinary, 'Sapphire Ring', 20]]) { const r = await p.paste(made(name)); assert.equal(r.problem, undefined, r.problem); assert.equal(r.answer.kind, 'quality'); assert.equal(r.answer.step, `Flesh Catalyst until the item has ${pct}% quality`); }
  // Another kind, each way round.
  const less = await breach.paste(made('Sapphire Ring')); assert.equal(less.title, "This item doesn't fit the plan"); assert.equal(less.offer, true);
  assert.equal(less.problem, 'The plan counts on catalysts, and it is for a Breach Ring, which takes up to 40% quality. Your item is a ring of the usual kind, which takes up to 20%.');
  assert.equal((await ordinary.paste(made('Breach Ring'))).problem, 'The plan counts on catalysts, and it is for a ring of the usual kind, which takes up to 20% quality. Your item is a Breach Ring, which takes up to 40%.');
  assert.equal((await breach.paste(made('Refined Breach Ring'))).problem, 'The plan counts on catalysts, and it is for a Breach Ring, which takes up to 40% quality. Your item is a Refined Breach Ring, which takes up to 45%.');
  assert.equal((await refined.paste(made('Breach Ring'))).problem, 'The plan counts on catalysts, and it is for a Refined Breach Ring, which takes up to 45% quality. Your item is a Breach Ring, which takes up to 40%.');
  assert.doesNotMatch(words(breach, less), /undefined|NaN|\[object/);
});

test('the page\'s answer for a Penumbra Ring: the plan says which base it is for and what that base holds, and its steps are steps that the rules allow', () => {
  const P = page(); setPrices(P, {...MARKETS.LIVE_LIKE}); const V = P.context.V, ring = named(P, 'Ring'), want = [LIFE, MANA, RARITY].map(n => P.flatten(mod(ring, n, 'prefix'), mod(ring, n, 'prefix').tiers.length - 1)).concat([P.flatten(mod(ring, FIRE), 5)]);
  // (From a Rare one with a suffix to remove, and another one like it at 2 ex: a Penumbra Ring only comes as Rare, issue 46. This plan was made from a white one, with a fresh base at 2 ex.)
  const C = craft(P, ring, 'Penumbra Ring', {want, rarity: 'rare', remove: [P.flatten(mod(ring, COLD), 7)], more: {startPrice: 2}}), view = V.planForPage(C, {maxMs: 0, simMs: 0, trials: 60}); assert.equal(view.plan.ok, true, view.plan.reason);
  assert.equal(view.plan.caveats[1], 'Penumbra Rings only come as Rare, so this plan never starts over on a white one. Where it gives an item up, it buys another Rare one.');
  assert.equal(view.plan.caveats[0], 'Penumbra Ring: this base holds 5 prefixes and 1 suffix when Rare, and 3 prefixes and no suffix when Magic. Its own “+2 Prefix Modifiers allowed” and “-2 Suffix Modifiers allowed” are applied to what an item of that rarity holds, as the game\'s glossary says.');
  const html = V.planViewHTML(view, {startPrice: 2, finish: true}); assert.doesNotMatch(html, /undefined|NaN|\[object/); assert.match(html.replace(/<[^>]*>/g, ' '), /Penumbra Ring: this base holds 5 prefixes and 1 suffix when Rare/);
  // Each step of the plan against the rules, on real items along the way: every result that the rules know is one the plan foresees. And the plan played out.
  const walk = foreseen(assert, P, C, view.plan, {steps: 200, seed: 7 + SHIFT, what: 'the Penumbra Ring'}); assert.ok(walk.items > 40 && walk.results > 1000, JSON.stringify(walk));
  const sim = P.solverSimulate(C, view.plan.solution, 1500, 3, {maxMs: 60000}); assert.equal(sim.completed, sim.trials); assert.ok(Math.abs(sim.mean - view.plan.expected) < 4 * sim.standardError + 1e-9, `${view.plan.expected} against ${sim.mean} ± ${sim.standardError}`);
  // A plain ring's plan says nothing of the kind, and the same four mods cost another sum on it.
  const usual = V.planForPage(craft(P, ring, null, {want, rarity: 'rare', remove: [P.flatten(mod(ring, COLD), 7)], more: {startPrice: 2}}), {maxMs: 0, simMs: 0, trials: 0}); assert.ok(!usual.plan.caveats.some(c => /this base holds/.test(c))); assert.notEqual(usual.plan.expected, view.plan.expected);
});
