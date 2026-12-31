'use strict';
// A modifier of an item in the player's hand that the planner does not know: a line of the item's text that is in no list of its
// base. It stays on the item as an unnamed modifier with its side and with what the text says of it (fractured, crafted,
// desecrated). Its level, its group and its tags are not known. The plan goes around it: a fractured one never leaves, any other
// can; Omen of Whittling is not used while one that can go is on the item; it is taken to be in no other modifier's way.
// (The page's part, reading such a line and showing it, is in tests/input-state.test.cjs and tests/plan-ask.test.cjs.)
const test = require('node:test'), assert = require('node:assert/strict');
const {createEngine} = require('../engine.cjs');
const checker = require('./checker/rules.cjs'), bridge = require('./checker/bridge.cjs');
const {prng, pick} = require('./support/random-crafts.cjs');
const {MARKETS} = require('./support/markets.cjs'), {setPrices} = require('./support/fixed-prices.cjs');
const {stepAgainstRules, foreseen, agreesWithPlan} = require('./support/solver-kit.cjs');

const SHIFT = Number(process.env.POE2_CHECK_SEED || 0) * 1000003, GUARD = {maxMs: 60000};
const engine = (more = {}) => { const E = createEngine(); setPrices(E, {...MARKETS.LIVE_LIKE, 'Omen of Whittling': 30, ...more}, {orb: 1, omen: 40, ess: 6, bone: 3, rune: 60, mark: 20}); return E; };
const named = (E, name) => Object.values(E.BASES).find(b => b.name === name), mod = (base, name, side, des) => base.mods.find(m => m.name === name && (!side || m.type === side) && !!m.des === !!des);
const item = (rarity, mods, more) => Object.assign({rarity, mods, corrupted: false, sanctified: false, mirrored: false}, more || {});
const plain = x => JSON.parse(JSON.stringify(x));
const RARITY = '#% increased Rarity of Items found', MANA = '+# to maximum Mana', MANA_PCT = '#% increased maximum Mana', COOLDOWN = '#% increased Cooldown Recovery Rate', FIRE = '+#% to Fire Resistance', COLD = '+#% to Cold Resistance', LIFE = '+# to maximum Life';
const STORMS = 'Enemies in your Mists have -23(-25--15)% to all Umbral Resistances', WHITTLE = 'Omen of Whittling';

// A ring like the owner's (tests/support/item-text.cjs, REAL.strange: its Bloodforged suffix swapped for a line that no list has), as the planner holds it: five modifiers that it knows and one that it
// does not, a fractured suffix. All six places are taken.
function theRing(E, {change = false, others = [{type: 'suffix', fractured: true, name: STORMS}], ...opts} = {}) {
  const ring = named(E, 'Ring'), F = (m, ti, more) => Object.assign(E.flatten(m, ti), more || {});
  const rarity = mod(ring, RARITY, 'prefix'), mana = mod(ring, MANA, 'prefix'), percent = mod(ring, MANA_PCT, 'prefix'), found = mod(ring, RARITY, 'suffix'), cooldown = mod(ring, COOLDOWN, 'suffix', true), fire = mod(ring, FIRE, 'suffix');
  const keep = [F(rarity, 0, {fractured: true}), F(mana, 3), F(percent, 0, {crafted: true}), F(cooldown, 0)].concat(change ? [] : [F(found, 0)]);
  const C = Object.assign(E.planContext(ring, keep, change ? [F(found, 0)] : [], change ? [F(fire, 3)] : [], 80, 'rare', 'finish', {others, ...opts}), {league: 'challenge'});
  return {E, C, ring, rarity, mana, percent, found, cooldown, fire};
}

test('the stand-in: a place on its side, what the text says of it, and nothing else', () => {
  const E = engine(), u = E.unknownMod('suffix', {fractured: true, name: STORMS}, 2);
  assert.deepEqual(plain(u), {id: 'unknown:2', type: 'suffix', ti: 0, tierIdx: 0, groups: [], tags: [], des: false, crafted: false, fractured: true, faction: null, source: null, unknown: true, name: STORMS});
  assert.deepEqual(plain([E.unknownMod('prefix').id, E.unknownMod('prefix').name, E.unknownMod('prefix', {crafted: true}).crafted, E.unknownMod('prefix', {desecrated: true}).des, E.unknownMod('prefix', {des: true}).des]), ['unknown:0', 'a modifier that the planner does not know', true, true, true]);
  // The ring: six modifiers, three on each side, and the rules have it as a legal item on which nothing more fits.
  const {C, ring} = theRing(E), st = E.craftStart(C), sides = x => [x.mods.filter(m => m.type === 'prefix').length, x.mods.filter(m => m.type === 'suffix').length];
  assert.deepEqual(sides(st), [3, 3]); assert.equal(E.simStateError(st, C.cap), null); assert.deepEqual(plain(st.mods.filter(m => m.unknown).map(m => [m.id, m.type, m.fractured, m.name])), [['unknown:0', 'suffix', true, STORMS]]);
  for (const m of [E.unknownMod('suffix', {}, 7), E.sMod(mod(ring, COLD, 'suffix'), 5)]) assert.equal(E.simStateError({...st, mods: [...st.mods, m]}, C.cap), 'illegal_affix_state');
  const menu = E.craftMenu(theRing(E, {change: true, startPrice: 5000}).C), exalt = menu.find(a => a.kind === 'exalt' && a.side === 'any' && !a.two), annul = menu.find(a => a.kind === 'annul' && a.side === 'any');
  assert.ok(E.craftRefusal(C, st, exalt), 'no place is open'); assert.equal(E.craftRefusal(C, st, annul), null);
  // An Orb of Annulment takes one of the four that can go: neither fractured one.
  const gone = E.craftOutcomes(C, st, annul); assert.equal(gone.length, 4); assert.ok(gone.every(o => Math.abs(o.p - 0.25) < 1e-12 && !o.removed.fractured && !o.removed.unknown));
  // One that is not fractured can go like any other, and what is left is the item without it.
  const loose = {...st, mods: st.mods.map(m => m.unknown ? E.unknownMod('suffix', {name: STORMS}, 0) : m)}, takes = E.craftOutcomes(C, loose, annul);
  assert.equal(takes.length, 5); const out = takes.find(o => o.removed.unknown); assert.ok(out && Math.abs(out.p - 0.2) < 1e-12); assert.ok(!E.craftResultState(loose, out).mods.some(m => m.unknown));
  // Two of them on one item are two modifiers.
  const two = Object.assign(E.planContext(ring, [], [], [], 80, 'rare', 'finish', {leftovers: true, others: [{type: 'prefix'}, {type: 'prefix', crafted: true}]}), {league: 'challenge'});
  assert.deepEqual(plain(E.craftStart(two).mods.map(m => [m.id, m.crafted])), [['unknown:0', false], ['unknown:1', true]]); assert.equal(E.simStateError(E.craftStart(two), two.cap), null);
  // The check of what was typed for a found item counts them: a fourth suffix does not fit, and a fractured one is on the finished item too.
  const {C: ringC, fire, found, rarity, mana} = theRing(E), F = (m, ti, more) => Object.assign(E.flatten(m, ti), more || {}), others = [{type: 'suffix', fractured: true}];
  assert.equal(E.finishInputError([F(rarity, 0), F(mana, 3)], [], [F(fire, 3)], 'rare', 80, {others}), null);
  assert.match(E.finishInputError([F(found, 0), F(mod(ring, COLD, 'suffix'), 3)], [], [F(fire, 3)], 'rare', 80, {others}), /Keepers \+ target suffixes exceed 3/);
  assert.match(E.finishInputError([F(found, 0), F(mod(ring, COLD, 'suffix'), 3), F(fire, 3)], [], [], 'rare', 80, {others}), /can already have at most 3 suffixes/);
  assert.equal(E.finishInputError([F(found, 0), F(mod(ring, COLD, 'suffix'), 3)], [], [F(fire, 3)], 'rare', 80, {others: [{type: 'suffix'}]}), null, 'one that can go makes room');
  assert.match(E.finishInputError([F(mod(ring, COOLDOWN, 'suffix', true), 0)], [], [], 'rare', 80, {others: [{type: 'suffix', des: true}]}), /only 1 desecrated modifier/);
  assert.ok(ringC);
});

test('Omen of Whittling: refused while a modifier that can go has no known level; a fractured one is not in the draw', () => {
  const E = engine(), {C, ring, found} = theRing(E, {change: true, startPrice: 5000}), st = E.craftStart(C), omen = E.craftMenu(C).find(a => a.kind === 'chaos' && a.removal === 'whittle');
  // The ring: the unknown suffix is fractured, so the omen takes the lowest of the others, the Rarity suffix (modifier level 40).
  assert.equal(E.craftRefusal(C, st, omen), null); const outs = E.craftOutcomes(C, st, omen); assert.ok(outs.length > 0 && outs.every(o => o.removed.id === found.id && o.removed.type === 'suffix'));
  // The same ring with that suffix not fractured: nobody can say which one goes.
  const loose = {...st, mods: st.mods.map(m => m.unknown ? E.unknownMod('suffix', {name: STORMS}, 0) : m)};
  assert.equal(E.craftRefusal(C, loose, omen), 'unknown_modifier_level'); assert.throws(() => E.craftOutcomes(C, loose, omen), /the level of one modifier on this item is not known: a desecrated one that is not revealed or was not asked for, or one that the planner does not know/);
  // The independent checker says "not settled" of the same step, and reads the rest of the item alike.
  const theirs = checker.use(bridge.itemOf(E, C, loose), [E.ORBS[Object.keys(omen.ledger).find(k => /^orb:/.test(k)).slice(4)].n, WHITTLE]); assert.equal(theirs.rule, 'whittling-level-unknown'); assert.ok(theirs.unsettled);
  assert.deepEqual(checker.problems(bridge.itemOf(E, C, loose)), []); assert.deepEqual(checker.problems(bridge.itemOf(E, C, st)), []);
  assert.deepEqual(plain(bridge.itemOf(E, C, st).mods.filter(m => m.stranger)), [{stranger: true, side: 'suffix', desecrated: false, crafted: false, fractured: true, n: 'unknown:0'}]);
});

test('engine and checker say the same of every step on random items with modifiers that nobody could name', () => {
  const E = engine(), R = prng(SHIFT + 41), seen = {}; let compared = 0, items = 0;
  for (let n = 0; n < 160; n++) {
    const base = named(E, pick(R, ['Ring', 'Amulet', 'Gloves (STR)', 'Wand', 'Body Armour (DEX)'])), pool = base.mods.filter(m => !m.des && !m.essOnly && !m.blood && !m.tree), room = {prefix: 3, suffix: 3}, groups = new Set(), mods = [], others = [];
    for (let k = 0, want = 1 + Math.floor(R() * 2); k < want; k++) { const side = pick(R, ['prefix', 'suffix']); if (room[side] <= 0) continue; room[side]--; const kind = R();
      others.push({type: side, fractured: kind < 0.35, crafted: kind >= 0.35 && kind < 0.5 && !others.some(o => o.crafted), des: kind >= 0.5 && kind < 0.6 && !others.some(o => o.des), name: 'a line ' + k}); }
    for (let k = 0, want = Math.floor(R() * 5); k < 40 && mods.length < want; k++) { const m = pick(R, pool); if (room[m.type] <= 0 || m.groups.some(g => groups.has(g))) continue; m.groups.forEach(g => groups.add(g)); room[m.type]--; mods.push(E.flatten(m, Math.floor(R() * m.tiers.length))); }
    const wanted = pool.filter(m => !m.groups.some(g => groups.has(g))), target = pick(R, wanted), des = base.mods.find(m => m.des && !others.some(o => o.des));
    const C = Object.assign(E.planContext(base, [], mods, [E.flatten(target, target.tiers.length - 1)].concat(des && R() < 0.3 ? [E.flatten(des, 0)] : []), 82, 'rare', 'finish', {others, leftovers: R() < 0.6, startPrice: 50, desChance: 0.4}), {league: 'challenge'});
    const st = E.craftStart(C); if (E.simStateError(st, C.cap)) continue; items++;
    for (const a of [...E.craftMenu(C), ...E.craftMarkActions(C, st)]) {
      if (a.kind === 'roll' || a.kind === 'essence_replace' && !a.random) continue;      // (the planner's own "only when it is certain" is no rule of the game)
      const c = bridge.compareAction(E, C, st, a); compared++;
      // (The planner's own restrictions, as in tests/rules-checker.test.cjs: it names the side with the omen when the essence's side is full, and reveals only with a chance.)
      if (!c.agree && c.kind === 'engine-refuses-allowed' && ['essence_needs_room_on_its_side', 'reveal_needs_a_chance'].includes(c.engineReason)) { seen[`stricter: ${c.engineReason}`] = (seen[`stricter: ${c.engineReason}`] || 0) + 1; continue; }
      assert.ok(c.agree, `${base.name} [${st.mods.map(m => m.name + (m.fractured ? ' (f)' : '') + (m.crafted ? ' (c)' : '') + (m.des ? ' (d)' : '')).join(' | ')}]: ${a.kind} ${JSON.stringify(a.ledger)}: ${JSON.stringify(c)}`);
      const key = a.kind === 'chaos' && a.removal === 'whittle' ? `whittle: ${c.engineReason || 'allowed'}` : a.kind === 'mark' ? `mark: ${c.engineReason || 'allowed'}` : `${a.kind}: ${c.engineReason ? 'refused' : 'allowed'}`; seen[key] = (seen[key] || 0) + 1;
    }
  }
  assert.ok(items > 120 && compared > 5000, `${items} items, ${compared} steps`);
  for (const k of ['whittle: allowed', 'whittle: unknown_modifier_level', 'annul: allowed', 'chaos: allowed', 'exalt: allowed', 'exalt: refused', 'fracture: allowed', 'desecrate: allowed', 'desecrate: refused', 'essence_replace: allowed', 'essence_replace: refused', 'rebuy: allowed']) assert.ok(seen[k] > 0, `${k}: ${JSON.stringify(seen)}`);
});

test('the search counts it by what the text says of it: fractured it stays for good, crafted and desecrated it holds that place, plain it is a kind of its own', () => {
  const E = engine(), ring = named(E, 'Ring'), fire = mod(ring, FIRE, 'suffix'), life = mod(ring, LIFE, 'prefix');
  const model = (others, leftovers = true) => { const C = Object.assign(E.planContext(ring, [E.flatten(life, 4)], [], [E.flatten(fire, 3)], 80, 'rare', 'finish', {others, leftovers, startPrice: 50}), {league: 'challenge'}), M = E.solverModel(C); return {C, M, s: E.solverPosition(M, E.craftStart(C))}; };
  const data = (others, leftovers) => { const {M, s} = model(others, leftovers); return s === 'dead' ? 'dead' : plain(E.context.solverPositionData(M, s).others); }, none = {plain: 0, crafted: 0, desecrated: 0, fractured: 0};
  assert.deepEqual(data([{type: 'suffix', fractured: true}]), {prefix: none, suffix: {...none, fractured: 1}});
  assert.equal(data([{type: 'suffix', fractured: true}], false), 'dead', 'where nothing else may stay, a fractured one that was not asked for ends the craft: the page plans with extras allowed and says so');
  assert.deepEqual(data([{type: 'prefix', crafted: true}]), {prefix: {...none, crafted: 1}, suffix: none});
  assert.deepEqual(data([{type: 'suffix', des: true}]), {prefix: none, suffix: {...none, desecrated: 1}});
  assert.deepEqual(data([{type: 'suffix'}, {type: 'prefix'}]), {prefix: {...none, unknown: 1}, suffix: {...none, unknown: 1}});
  assert.deepEqual(data([{type: 'suffix'}, {type: 'suffix'}], false), {prefix: none, suffix: {...none, unknown: 2}});
  // The kind: on its side, in no wanted modifier's way, with no weight at any level; and it may stay where others may.
  const {M, s, C} = model([{type: 'suffix'}]), k = M.btypes.findIndex(b => b.flag === 'x'), kind = M.btypes[k];
  assert.deepEqual(plain([kind.side, kind.mask, kind.group, kind.name, !!kind.go, Object.values(M.bw[k])]), ['suffix', [], '', '', false, plain(M.levels.map(() => 0))]); assert.equal(s.b[k], 1);
  assert.match(E.context.solverDescribe(M, s), /1 suffix that the planner does not know/); assert.equal(E.context.solverKinds(M, s).includes(k + 2), false, 'not one of the modifiers whose levels the search follows');
  const done = E.solverPosition(M, {...E.craftStart(C), mods: [...E.craftStart(C).mods, E.sMod(fire, 3)]}); assert.equal(E.solverDone(M, done), true); assert.equal(E.solverDone(model([{type: 'suffix'}], false).M, E.solverPosition(model([{type: 'suffix'}], false).M, {...E.craftStart(C), mods: [...E.craftStart(C).mods, E.sMod(fire, 3)]})), false, 'it has to go where nothing else may stay');
  // A craft that did not start with one has no step for an item that has one.
  const without = model([]); assert.equal(E.solverPosition(without.M, E.craftStart(C)), 'dead');
  // No Forgemark goes on it.
  assert.ok(!E.context.solverMarkClasses(M).some(c => c.cls.b === k));
});

// Issue 55. A fractured suffix that nobody could name stays for good where extra mods may stay. With the word "crafted" on it as well the search called the item lost, and there
// was no plan: yet a plain Annulment could only take the Mana that was to go. Such a mod holds its slot and the place of a crafted mod, and nothing else.
test('a fractured crafted modifier that nobody could name stays like any fractured one and keeps the place of a crafted modifier: the item is not lost, and no essence fits beside it', () => {
  const E = engine({'Fracturing Orb': 20}), ring = named(E, 'Ring'), life = mod(ring, LIFE, 'prefix'), mana = mod(ring, MANA, 'prefix'), percent = mod(ring, MANA_PCT, 'prefix'), cold = mod(ring, COLD, 'suffix'), X = E.context;
  const craft = (crafted, {want = [], leftovers = true, keep = [{...E.flatten(life, 0), fractured: true}], ...opts} = {}) => Object.assign(E.planContext(ring, keep, [E.flatten(mana, 0)], want, 82, 'rare', 'finish', {leftovers, others: [{type: 'suffix', crafted, fractured: true, name: 'An unlisted mod'}], ...opts}), {league: 'challenge'});
  const plans = [false, true].map(crafted => { const C = craft(crafted), st = E.craftStart(C), annul = E.craftMenu(C).find(a => a.kind === 'annul' && a.side === 'any'), M = E.solverModel(C), s = E.solverPosition(M, st);
    assert.equal(E.simStateError(st, C.cap), null); assert.deepEqual(plain(E.craftOutcomes(C, st, annul).map(o => [o.removed.id, o.p])), [[mana.id, 1]], 'one plain Annulment, and it can only take the Mana');
    assert.notEqual(s, 'dead', crafted ? 'with the word "crafted" on it' : 'without'); assert.deepEqual(plain(X.solverPositionData(M, s).others.suffix), {plain: 0, crafted: 0, desecrated: 0, fractured: 1}); assert.equal(s.fc, crafted ? 1 : 0); assert.equal(require('node:vm').runInContext('solverCrafted', X)(M, s), crafted ? 1 : 0);
    const plan = E.solvePlan(C, {maxMs: 0}); assert.equal(plan.ok, true, `crafted ${crafted}: ${plan.reason} ${plan.detail}`); assert.ok(plan.steps.length > 0 && !plan.steps[0].done); return plan; });
  // Nothing of the craft hangs on that word: the same steps at the same cost.
  assert.equal(plans[1].expected, plans[0].expected); assert.deepEqual(plain(plans[1].steps.map(x => [x.step, x.price, x.toGo])), plain(plans[0].steps.map(x => [x.step, x.price, x.toGo])));
  assert.match([...plans[1].caveats].find(c => /^Unknown mod:/.test(c)), /being fractured never leaves\. It is crafted as well, so it holds the place of the item's crafted mod: no essence adds another\./); assert.doesNotMatch([...plans[0].caveats].find(c => /^Unknown mod:/.test(c)), /crafted as well/);
  // Where nothing else may stay it ends the craft, as any fractured mod that was not asked for does.
  for (const crafted of [false, true]) { const C = craft(crafted, {leftovers: false}); assert.equal(E.solverPosition(E.solverModel(C), E.craftStart(C)), 'dead'); assert.equal(E.solvePlan(C, {maxMs: 0}).ok, false); }
  // The position keeps it through the search's own ways of writing an item down: its key, the key read back, and the packed numbers.
  { const C = craft(true, {want: [E.flatten(cold, 5)], startPrice: 50}), G = E.solverGraph(C), s = G.stateAt(G.start), key = E.solverKey(s); assert.equal(s.fc, 1); assert.match(key, /x1$/); assert.equal(X.solverOfKey(G.M, key).fc, 1); assert.equal(G.index.of(X.solverOfKey(G.M, key)), G.start); assert.equal(G.index.get(key), G.start);
    for (let i = 0; i < G.keys.length; i++) { const u = G.stateAt(i); if (u !== 'dead') assert.equal(G.index.of(X.solverOfKey(G.M, E.solverKey(u))), i); } }
  // A goal that only an essence makes (Perfect Essence of the Mind: a swap on a Rare ring). An item holds one crafted mod, and that place is taken for good: the rules refuse the essence, and
  // so does the search, on every item with that mod on it. Without the word "crafted" the essence is the plan.
  const free = craft(false, {want: [E.flatten(percent, 0)], startPrice: 50}), taken = craft(true, {want: [E.flatten(percent, 0)], startPrice: 50}), essence = C => E.craftMenu(C).filter(a => a.kind === 'essence_replace' && a.targetId === percent.id && a.random);
  assert.ok(essence(free).some(a => !E.craftRefusal(free, E.craftStart(free), a))); assert.ok(essence(taken).length > 0 && essence(taken).every(a => E.craftRefusal(taken, E.craftStart(taken), a) === 'crafted_slot_occupied'));
  const open = E.solvePlan(free, {maxMs: 0}); assert.equal(open.ok, true, open.reason); assert.ok(open.tools.some(t => /Essence of the Mind/.test(t)));
  const shut = E.solvePlan(taken, {maxMs: 0}); assert.equal(shut.ok, false, 'buying another one like it, with the same mod on it, does not help'); assert.equal(shut.reason, 'no-certain-plan');
  // With a fresh base to start over on there is a way (where nothing fractured has to be kept: no fresh base has that), and the essence is used only on an item without that mod.
  const fresh = craft(true, {want: [E.flatten(percent, 0)], keep: [], basePrice: 5}), plan = E.solvePlan(fresh, {maxMs: 0}); assert.equal(plan.ok, true, plan.reason); assert.equal(plan.steps[0].kind, 'restart');
  { const R = plan.solution; let withIt = 0; for (let i = 0; i < R.keys.length; i++) { const u = R.states[i], a = R.choice[i]; if (u === 'dead' || !a) continue; if (u.fc) { withIt++; assert.ok(!/^essence/.test(R.menu[a.m].kind), `an essence on an item whose crafted place is taken: ${E.solverKey(u)}`); } } assert.ok(withIt > 0); }
  // Every step of the search on such items against the rules: removals, the Fracturing Orb, the essence.
  let compared = 0; for (const C of [craft(true, {want: [E.flatten(cold, 5)], startPrice: 50}), taken, fresh]) { const G = E.solverGraph(C), start = E.craftStart(C);
    for (const st of [start, {...start, mods: start.mods.filter(m => m.id !== mana.id)}, {...start, mods: [...start.mods, E.sMod(cold, 6)]}, {...start, mods: [...start.mods, E.sMod(cold, 6), E.sMod(mod(ring, FIRE, 'suffix'), 3)]}].filter(x => !E.simStateError(x, C.cap)))
      for (const a of G.menu) if (['annul', 'fracture', 'essence_replace'].includes(a.kind) && stepAgainstRules(assert, E, C, G, st, a)) compared++; }
  assert.ok(compared > 20, `${compared} steps compared`);
});

test('every step of the search on such items is what the rule functions say: removals, the Fracturing Orb, essences, the omen', () => {
  const E = engine({'Fracturing Orb': 20}), ring = named(E, 'Ring'), fire = mod(ring, FIRE, 'suffix'), life = mod(ring, LIFE, 'prefix'), cold = mod(ring, COLD, 'suffix'), mana = mod(ring, MANA, 'prefix'), rarity = mod(ring, RARITY, 'prefix');
  const seen = {}, percent = mod(ring, MANA_PCT, 'prefix'); let compared = 0;
  // Two goals: a Fire Resistance, and the prefix that only Perfect Essence of the Mind gives (a swap on a Rare item).
  for (const want of [fire, percent]) for (const leftovers of [true, false]) for (const others of [[{type: 'suffix'}], [{type: 'prefix'}, {type: 'suffix'}], [{type: 'suffix', fractured: true}], [{type: 'suffix'}, {type: 'prefix', fractured: true}], [{type: 'prefix', crafted: true}], [{type: 'suffix', des: true}]]) {
    if (!leftovers && others.some(o => o.fractured)) continue;
    const C = Object.assign(E.planContext(ring, [E.flatten(life, 4)], [E.flatten(cold, 6)], [E.flatten(want, want === fire ? 3 : 0)], 80, 'rare', 'finish', {others, leftovers, startPrice: 50}), {league: 'challenge'}), G = E.solverGraph(C), start = E.craftStart(C);
    // The starting item, and that item with one or two more modifiers on it, or with one of its own gone.
    const more = [E.sMod(mana, 5), E.sMod(rarity, 1)], items = [start, {...start, mods: [...start.mods, more[0]]}, {...start, mods: [...start.mods, more[0], more[1]].slice(0, 6)}, {...start, mods: start.mods.filter(m => m.id !== cold.id)}, {...start, mods: start.mods.filter(m => !m.unknown || m.fractured || m.crafted || m.des)}]
      .filter(x => !E.simStateError(x, C.cap));
    for (const st of items) for (const a of G.menu.concat(G.whittles || [])) {
      // (An orb that adds a modifier goes by averages over the other modifiers, which the search does not name: not compared here.)
      if (!['annul', 'fracture', 'essence_replace', 'reveal'].includes(a.kind) && !(a.kind === 'chaos' && a.removal === 'whittle')) continue;
      if (a.kind === 'chaos') { const refusal = E.craftRefusal(C, st, a), s = E.solverPosition(G.M, st), loose = st.mods.some(m => m.unknown && !m.fractured); assert.equal(refusal === 'unknown_modifier_level', loose && !refusal ? false : loose, `${JSON.stringify(others)}: ${refusal}`);
        if (loose) { assert.equal(E.solverOutcomes(G.M, s, a), null, 'no omen while one that can go has no known level'); seen['omen closed'] = (seen['omen closed'] || 0) + 1; } else seen['omen open'] = (seen['omen open'] || 0) + 1; continue; }
      if (stepAgainstRules(assert, E, C, G, st, a)) { compared++; seen[a.kind] = (seen[a.kind] || 0) + 1; } else seen.refusedBoth = (seen.refusedBoth || 0) + 1;
    }
  }
  assert.ok(compared > 150, `${compared} steps compared: ${JSON.stringify(seen)}`); for (const k of ['annul', 'fracture', 'essence_replace', 'omen closed', 'omen open']) assert.ok(seen[k] > 0, `${k}: ${JSON.stringify(seen)}`);
  assert.ok(seen.refusedBoth > 0, 'steps that the rules refuse and the search does not have: the essence beside a crafted modifier, among others');
});

test('the owner\'s ring with one suffix to change: a plan around the fractured suffix that nobody could name, which uses the omen and plays out as it says', () => {
  const E = engine(), {C, found} = theRing(E, {change: true, leftovers: true, startPrice: 5000}), plan = E.solvePlan(C, {maxMs: 0});
  assert.equal(plan.ok, true, plan.reason); assert.ok(plan.tools.includes(WHITTLE), plan.tools.join());
  // The first step takes the Rarity suffix with the omen: the two fractured modifiers are not in its draw, and the others are of a higher level.
  const first = plan.steps[0]; assert.match(first.step, /with Omen of Whittling/); assert.equal(first.position.others.suffix.fractured, 1); assert.deepEqual(plain(first.position.toRemove), [RARITY]);
  const st = E.craftStart(C), a = E.solverNextAction(C, E.solverPolicy(C, plan.solution), st); assert.ok(E.craftOutcomes(C, st, a).every(o => o.removed.id === found.id && o.removed.type === 'suffix'));
  const walk = foreseen(assert, E, C, plan, {steps: 120, seed: 3 + SHIFT, what: 'the ring'}); assert.ok(walk.items > 20, JSON.stringify(walk));
  const sim = E.solverSimulate(C, plan.solution, 1500, 7 + SHIFT, GUARD); assert.equal(sim.completed, sim.trials, JSON.stringify(sim.reasons)); assert.ok(agreesWithPlan(E, plan, sim).ok, `solver ${plan.expected.toFixed(1)}, played out ${sim.mean.toFixed(1)} ± ${sim.standardError.toFixed(1)}`);
  // The plan says what it rests on: the mod is out of the odds, and it could be in a wanted one's way without the planner knowing.
  const note = plan.caveats.find(c => /^Unknown mod:/.test(c)); assert.match(note, /^Unknown mod: your item has a mod that the planner does not know: “Enemies in your Mists have -23% to all Umbral Resistances”\. It keeps its place on the item, and being fractured never leaves\. The plan takes it to be in no other mod's way and leaves it out of the odds, which can only make a mod you want a little likelier than said\. But if it is of the same kind as a mod you want, the game never adds that mod while it is on the item: if a mod you want does not come after many more tries than the plan counts, that is the likely reason, and no more tries will help\.$/);
  // Every finished ring still has the suffix that the planner does not know, and both fractured modifiers.
  const policy = E.solverPolicy(C, plan.solution), rng = E.mulberry(11);
  for (let i = 0; i < 40; i++) { const done = E.simTrial(C, policy, rng, {maxActions: 100000}); assert.equal(done.status, 'completed'); assert.equal(done.terminalState.mods.filter(m => m.unknown && m.fractured).length, 1); assert.equal(done.terminalState.mods.filter(m => m.fractured).length, 2); }
  // Without a price for another such ring no plan is sure to finish; where nothing else may stay the ring cannot be finished at all.
  assert.equal(E.solvePlan(theRing(E, {change: true, leftovers: true}).C, {maxMs: 0}).reason, 'no-certain-plan'); assert.equal(E.solvePlan(theRing(E, {change: true, leftovers: false, startPrice: 5000}).C, {maxMs: 0}).ok, false);
});

test('a craft without such a modifier says nothing of one', () => {
  const E = engine(), plan = E.solvePlan(theRing(E, {change: true, leftovers: true, startPrice: 5000, others: []}).C, {maxMs: 0}); assert.equal(plan.ok, true, plan.reason); assert.ok(!plan.caveats.some(c => /Unknown mod/.test(c)));
});

test('one that can go: the plan never uses the omen while it is on the item, removes it where nothing else may stay, and its number agrees with the plan played out', () => {
  const E = engine(), ring = named(E, 'Ring'), fire = mod(ring, FIRE, 'suffix'), life = mod(ring, LIFE, 'prefix'), cold = mod(ring, COLD, 'suffix');
  for (const leftovers of [true, false]) {
    const C = Object.assign(E.planContext(ring, [E.flatten(life, 4)], [E.flatten(cold, 6)], [E.flatten(fire, 3)], 80, 'rare', 'finish', {others: [{type: 'suffix', name: 'a line'}], leftovers, startPrice: 30}), {league: 'challenge'});
    const plan = E.solvePlan(C, {maxMs: 0}), S = plan.solution, what = `extras ${leftovers ? 'may' : 'may not'} stay`; assert.equal(plan.ok, true, `${what}: ${plan.reason}`);
    assert.match(plan.caveats.find(c => /^Unknown mod:/.test(c)), /your item has a mod that the planner does not know: “a line”\. It keeps its place on the item\. .* Omen of Whittling is not used while the one that can go is on the item: the omen takes the mod with the lowest level, and that level is not known\.$/);
    const k = S.M.btypes.findIndex(b => b.flag === 'x'), menu = E.context.solverPlanMenu(S); let withIt = 0, omens = 0;
    S.states.forEach((s, i) => { if (s === 'dead' || !S.choice[i]) return; const a = S.menu[S.choice[i].m], whittle = a.kind === 'chaos' && a.removal === 'whittle'; if (s.b[k]) { withIt++; assert.ok(!whittle, `${what}: ${E.context.solverDescribe(S.M, s)}`); } else if (whittle) omens++; });
    assert.ok(withIt > 0, what); assert.ok(menu.length > 0);
    const walk = foreseen(assert, E, C, plan, {steps: 150, seed: 5 + SHIFT, what}); assert.ok(walk.items > 20, JSON.stringify(walk));
    const sim = E.solverSimulate(C, S, 1500, 9 + SHIFT, GUARD); assert.equal(sim.completed, sim.trials, `${what}: ${JSON.stringify(sim.reasons)}`); assert.ok(agreesWithPlan(E, plan, sim).ok, `${what}: solver ${plan.expected.toFixed(1)}, played out ${sim.mean.toFixed(1)} ± ${sim.standardError.toFixed(1)}`);
    const policy = E.solverPolicy(C, S), rng = E.mulberry(13); let stayed = 0;
    for (let i = 0; i < 60; i++) { const done = E.simTrial(C, policy, rng, {maxActions: 100000}); assert.equal(done.status, 'completed'); if (done.terminalState.mods.some(m => m.unknown)) stayed++; }
    if (leftovers) assert.ok(stayed > 0, 'it may stay'); else assert.equal(stayed, 0, 'it has to go');
    if (!leftovers) assert.ok(omens >= 0);
  }
});

// ---------- the page's side: "paste your item, get the next step" on a plan that was made from such an item ----------
const {page} = require('./support/page-kit.cjs'), {asker, pasteAlong} = require('./support/paste-along.cjs'), {itemText, REAL} = require('./support/item-text.cjs');
const pageEngine = () => { const E = page(); setPrices(E, {...MARKETS.LIVE_LIKE, 'Omen of Whittling': 30}, {orb: 1, omen: 40, ess: 6, bone: 3, rune: 60, mark: 20}); return E; };
const words = (V, r, about) => V.askHTML(r, about, true).replace(/<[^>]*>/g, ' ').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim();

test('paste the owner\'s ring into the plan that was made from it: the step for that very ring, with the unknown suffix named as what it is; and along the whole plan', async () => {
  const E = pageEngine(), V = E.context.V, {C} = theRing(E, {change: true, leftovers: true, startPrice: 5000}), {plan} = V.planForPage(C, {maxMs: 0, simMs: 0, trials: 0}); assert.equal(plan.ok, true, plan.reason);
  const p = asker(E, C, plan), read = await p.paste(REAL.strange); assert.equal(read.problem, undefined, read.problem); assert.equal(read.question, undefined, 'nothing is asked');
  assert.equal(read.answer.step, plan.steps[0].step); assert.equal(read.answer.id, plan.steps[0].id); const said = words(V, read, p.about);
  assert.match(said, /^Use Greater Chaos Orb with Omen of Whittling/); assert.match(said, /The omen makes the orb take the mod with the lowest level\. On your item that is “18% increased Rarity of Items found” \(level 40\)\./);
  assert.match(said, /Read from your item: Rare item\. Yours: .*Also on it: .*Enemies in your Mists have -23% to all Umbral Resistances \(suffix, fractured, not known to the planner\)/);
  // The plan's own card for the starting item counts it among the others, as a fractured suffix.
  assert.match(V.planViewHTML({plan, sim: null, check: null}, {startPrice: 5000, finish: true}).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' '), /Also on it: #% increased Rarity of Items found \(marked to remove\) and 1 other suffix \(fractured/);
  // Played along: every ring that the plan comes to is written as the game writes it, pasted, and gets the plan's own step.
  const seen = await pasteAlong(E, C, plan, {seed: SHIFT + 5, moves: 300, what: 'the owner\'s ring'}); assert.ok(seen.items > 30 && seen.completed > 0 && seen.omen > 0, JSON.stringify(seen));
  // The ring as it is when everything on it is wanted: finished.
  const kept = theRing(E, {leftovers: true}).C, done = V.planForPage(kept, {maxMs: 0, simMs: 0, trials: 0}).plan;
  if (done.ok) { const r = await asker(E, kept, done).paste(REAL.strange); assert.equal(r.answer.done, true); }
  // Without a price for another such ring no plan is sure to finish: the page says which price is missing, and where to type it.
  const stuck = V.planForPage(theRing(E, {change: true, leftovers: true}).C, {maxMs: 0, simMs: 0, trials: 0}); assert.deepEqual([stuck.plan.ok, stuck.plan.reason, stuck.plan.detail], [false, 'no-certain-plan', 'needs_a_start_price']);
  const none = V.planNoneHTML(stuck); assert.equal((none.match(/<div/g) || []).length, (none.match(/<\/div>/g) || []).length); assert.doesNotMatch(none, /undefined|NaN|\[object/);
  assert.match(none.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim(), /^One price is missing: another item like yours Every way the planner tried can go wrong for good, and then you need another item\. The planner needs to know what that costs\. Type what another item like yours costs, under “Another one like it costs” above your mods, and generate again\. Or a tool that was left out for want of a price would do it without: see below\. Type that price Skipped because there's no price: Blazing Flux\./);
  assert.match(none, /<button class="btn sm ghost typestart" type="button">/);
  // A craft from a fresh base that can go wrong for good says the same of the base's price; with a price given, or for another reason, the box is not this one.
  const fresh0 = V.planNoneHTML({plan: {ok: false, reason: 'no-certain-plan', detail: 'needs_a_base_price', leftOut: []}});
  assert.match(fresh0.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' '), /One price is missing: a new base Every way the planner tried can go wrong for good, and then you start again on a new base\. .*Type what a plain one costs, under “A new base costs” in Prices, and generate again\./); assert.match(fresh0, /class="btn sm ghost typebase"/);
  assert.doesNotMatch(V.planNoneHTML({plan: {ok: false, reason: 'no-certain-plan', leftOut: []}, html: 'x'}), /One price is missing/);
  assert.equal(E.solvePlan(theRing(E, {change: true, leftovers: true, startPrice: 5000}).C, {maxMs: 0}).detail, undefined);
  // A plan that was not made for an item with such a mod has no step for it, says why, and offers a plan from the item.
  const fresh = Object.assign(E.planContext(named(E, 'Ring'), [], [], [E.flatten(mod(named(E, 'Ring'), FIRE, 'suffix'), 3)], 80, 'normal', 'custom', {leftovers: true, basePrice: 1}), {league: 'challenge'}), q = asker(E, fresh, V.planForPage(fresh, {maxMs: 0, simMs: 0, trials: 0}).plan);
  const loose = await q.paste(itemText(named(E, 'Ring'), {rarity: 'rare', mods: [E.unknownMod('suffix', {name: 'a line of 5(1-9) things'}, 0)]}, 80, prng(3)));
  assert.equal(loose.answer.outside, 'stranger'); assert.match(words(V, loose, q.about), /^This plan has no step for your item It has a mod that the planner doesn't know, “a line of 5 things”, and this plan was not made for an item with it\. A new plan from this item keeps that mod as it is\. Plan from this item/);
});

test('a plan from an item with a mod that can go, pasted along with a player who strays: the card names it, and no step is the omen while it is on', async () => {
  const E = pageEngine(), V = E.context.V, ring = named(E, 'Ring'), fire = mod(ring, FIRE, 'suffix'), life = mod(ring, LIFE, 'prefix'), cold = mod(ring, COLD, 'suffix');
  for (const leftovers of [true, false]) {
    const C = Object.assign(E.planContext(ring, [E.flatten(life, 4)], [E.flatten(cold, 6)], [E.flatten(fire, 3)], 80, 'rare', 'finish', {others: [{type: 'suffix', name: 'a line of 5(1-9) things'}], leftovers, startPrice: 30}), {league: 'challenge'});
    const {plan} = V.planForPage(C, {maxMs: 0, simMs: 0, trials: 0}); assert.equal(plan.ok, true, plan.reason);
    const cards = V.planViewHTML({plan, sim: null, check: null}, {startPrice: 30, finish: true}).replace(/<[^>]*>/g, ' ').replace(/&#39;/g, "'").replace(/\s+/g, ' ');
    assert.match(cards, /1 suffix that the planner doesn't know/); assert.match(cards, /Unknown mod: your item has a mod that the planner does not know: “a line of 5 things”/); assert.doesNotMatch(cards, /undefined|NaN|\[object/);
    const seen = await pasteAlong(E, C, plan, {seed: SHIFT + 7, moves: 300, wrong: 0.15, what: `extras ${leftovers ? 'may' : 'may not'} stay`}); assert.ok(seen.items > 30 && seen.completed > 0, JSON.stringify(seen));
    const p = asker(E, C, plan), first = await p.paste(itemText(ring, E.craftStart(C), 80, prng(4))); assert.equal(first.answer.id, plan.steps[0].id); assert.doesNotMatch(first.answer.step, /Whittling/);
    assert.match(words(V, first, p.about), /Also on it: .*a line of 5 things \(suffix, not known to the planner\)/);
  }
});

test('through the Node entry point: start.unknown, with the plan worked out per craft as the answer', () => {
  const {planItem} = require('../engine.cjs'), E = engine(), ring = named(E, 'Ring'), baseId = Object.keys(E.BASES).find(k => E.BASES[k] === ring), id = (name, side, des) => mod(ring, name, side, des).id;
  const start = {rarity: 'rare', keep: [{id: id(RARITY, 'prefix'), tier: 0, fractured: true}, {id: id(MANA, 'prefix'), tier: 3}, {id: id(MANA_PCT, 'prefix'), tier: 0, crafted: true}, {id: id(COOLDOWN, 'suffix', true), tier: 0}], remove: [{id: id(RARITY, 'suffix'), tier: 0}],
    unknown: [{side: 'suffix', fractured: true, text: STORMS}]};
  const ask = more => planItem(E, {baseId, itemLevel: 80, targets: [{id: id(FIRE, 'suffix'), tier: 3}], start, leftovers: true, startPrice: 5000, solver: {trials: 0}, search: {screenN: 4, finalN: 8, screenMs: 0, finalMs: 0, minTrials: 2}, ...more});
  const r = ask({}); assert.equal(r.solver.ok, true, JSON.stringify(r.solver).slice(0, 300)); assert.ok(r.solver.expectedExalted > 0); assert.ok(r.solver.tools.includes(WHITTLE), r.solver.tools.join());
  // Where nothing else may stay, the fractured one that was not asked for ends the craft: no plan, and no exception.
  assert.equal(ask({leftovers: false}).solver.ok, false);
  // A fourth suffix does not fit beside it.
  const full = ask({start: {...start, keep: [...start.keep, {id: id(COLD, 'suffix'), tier: 5}]}}); assert.equal(full.reason, 'invalid-item'); assert.match(full.message, /at most 3 suffixes/);
  assert.throws(() => ask({start: {...start, unknown: [{side: 'middle'}]}}), /start\.unknown holds/); assert.throws(() => ask({start: {...start, unknown: [{side: 'suffix', fractured: 'yes'}]}}), /start\.unknown holds/);
});
