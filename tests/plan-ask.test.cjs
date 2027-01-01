'use strict';
// "Paste your item, get the next step" (renderer/plan-ask.js, planStepFor): the item is read from the game's text, and the solved plan says what
// it does with exactly that item. What it says is held against the solver itself, on items a craft really comes to.
const test = require('node:test'), assert = require('node:assert/strict');
const vm = require('node:vm');
const {cut, text, plain, page, priced, baseNamed, modNamed, craft, answer, lowest, CRAFTS} = require('./support/page-kit.cjs');
const {prng, pick, randomStart} = require('./support/random-crafts.cjs'), {setPrices} = require('./support/fixed-prices.cjs'), {MARKETS} = require('./support/markets.cjs'), {itemText} = require('./support/item-text.cjs'), {asker, judge, pasteOne, pasteAlong} = require('./support/paste-along.cjs');
const SHIFT = Number(process.env.POE2_CHECK_SEED || 0) * 1000003;

// A random craft with everything priced: also goals that need only some of the picks, and found items with a desecrated modifier on them.
function randomGoal(E, R, low) {
  const base = pick(R, Object.values(E.BASES)), level = low ? pick(R, [25, 34]) : pick(R, [64, 75, 82]), can = m => m.tiers.some(x => x.ilvl <= level), at = m => E.flatten(m, m.tiers.findIndex(x => x.ilvl <= level)), clash = (a, b) => a.id === b.id || a.groups.some(g => b.groups.includes(g));
  const start = R() < 0.45 ? randomStart(E, R, base, level, {}) : null, des = base.mods.filter(m => m.des && can(m)), want = [];
  if (start && start.rarity === 'rare' && des.length && R() < 0.4) { const mods = [...start.mods, at(pick(R, des))]; if (!E.simStateError({rarity: 'rare', mods: mods.map(m => E.sMod(m, m.tierIdx))}, craft(E, base, {level}).cap)) start.mods = mods; }
  const keep = start ? start.mods.filter((m, i) => m.fractured || i === 0 || R() < 0.2) : [], remove = start ? start.mods.filter(m => !keep.includes(m)) : [], free = m => ![...keep, ...want].some(x => clash(x, m));
  const added = des.length && !keep.some(m => m.des) && R() < 0.5 ? pick(R, des) : null; if (added && free(added)) want.push(at(added));
  const usable = base.mods.filter(m => !m.des && !/Mark of the Abyssal Lord/.test(m.name) && (m.essOnly ? m.ess.some(e => !e.alt) && R() < 0.3 : can(m))), most = want.length + 1 + Math.floor(R() * 2);
  for (let i = 0; i < 20 && want.length < most; i++) { const m = pick(R, usable), fit = m.tiers.map((x, i) => i).filter(i => m.essOnly || m.tiers[i].ilvl <= level); if (free(m)) want.push(E.flatten(m, fit[Math.min(fit.length - 1, Math.floor(R() * 4))])); }
  const wanted = keep.length + want.length, atLeast = wanted > 1 && R() < 0.3 ? 1 + Math.floor(R() * (wanted - 1)) : undefined;
  return craft(E, base, {keep, remove, want, level, rarity: start ? start.rarity : 'normal', leftovers: R() < 0.7, atLeast, basePrice: 5, startPrice: start ? 20 : null, runeSteps: true, ...(want.some(m => m.des) ? {desChance: 0.3} : {})});
}
const market = (low, by) => { const E = page(); setPrices(E, {...MARKETS.LIVE_LIKE, 'Omen of Whittling': 30}, {orb: 1, omen: 40, ess: 6, bone: 3, rune: 60, mark: low ? 3 : 20, ...by}); return E; };

test('on random crafts with everything priced: the pasted item gets the solver\'s own step, listed or not, also after steps the plan would not take', async t => {
  const seen = {}; let plans = 0;
  for (let k = 0; k < 40 && plans < 12; k++) {
    const low = k % 4 === 3, E = market(low), C = randomGoal(E, prng(SHIFT + 31000 + k), low), plan = E.solvePlan(C, {maxStates: 6000}); if (!plan.ok) continue; plans++; await pasteAlong(E, C, plan, {seed: SHIFT + k, moves: 220, wrong: k % 3 ? 0 : 0.1, what: `craft ${k} (${C.base.name})`, seen});
  }
  t.diagnostic(`${plans} plans: ${JSON.stringify(seen)}`); assert.ok(plans >= 8 && seen.items > 400 && seen.unlisted > 80, JSON.stringify(seen));
});

test('one plan per kind of step: the Abyss and its Mark, a bone, a reveal, a rune, marks and the omen all go through the text', async () => {
  const seen = {}; for (const [name, make] of Object.entries(CRAFTS)) { const x = make(), {plan} = answer(x.E, x.C, 0); await pasteAlong(x.E, x.C, plan, {seed: SHIFT + 5, moves: 400, what: name, seen}); }
  for (const kind of ['omen', 'mark', 'reforge', 'socket', 'desecrate', 'reveal', 'essence_replace', 'essence_upgrade', 'rebuy', 'completed', 'mark', 'unrevealed', 'hidden: maybe yours', 'hidden: not yours', 'unknown', 'fractured', 'crafted', 'rune']) assert.ok(seen[kind] > 0, `${kind}: ${JSON.stringify(seen)}`);
});

const clash = (a, b) => a.id === b.id || a.groups.some(g => b.groups.includes(g)), usual = base => base.mods.filter(m => !m.des && !m.essOnly && !m.blood && !m.tree && m.tiers.some(t => t.weight > 0)), worst = m => m.tiers.length - 1;
const FEW = {'Orb of Transmutation': 0.3, 'Orb of Augmentation': 0.3, 'Regal Orb': 1, 'Orb of Alchemy': 0.5, 'Exalted Orb': 1, 'Chaos Orb': 12, 'Orb of Annulment': 20, 'Omen of Light': 15, 'Omen of Sinistral Necromancy': 9, 'Omen of Dextral Necromancy': 9, 'Omen of the Sovereign': 20, 'Omen of the Liege': 20, 'Omen of the Blackblooded': 20};

test('a reveal that missed: with any desecrated mod of any base on the item the page goes on as the solver does, unless that mod keeps a wanted one off', async t => {
  const E = page(), R = prng(SHIFT + 5), seen = {}, covered = new Set(); setPrices(E, FEW, {bone: 3});
  for (const [id, base] of Object.entries(E.BASES)) {
    const des = base.mods.filter(m => m.des); if (des.length < 2) continue;
    // (And one that shares its group with another desecrated mod and with ordinary ones: what is left on the item then changes the odds, too.)
    const third = des.find(w => des.some(d => d !== w && d.type === w.type && clash(w, d) && usual(base).some(m => clash(m, d)))); for (const want of new Set([des[0], des.at(-1), third].filter(Boolean))) {
      const o = usual(base).find(m => !clash(m, want) && des.some(d => d !== want && clash(m, d))) || usual(base).find(m => !clash(m, want)), C = craft(E, base, {want: [E.flatten(want, 0), E.flatten(o, worst(o))], basePrice: 50, leftovers: true, desChance: 0.3}), plan = E.solvePlan(C, {maxStates: 4000}); assert.ok(plan.ok, base.name);
      const p = asker(E, C, plan), J = judge(E, plan);
      for (const d of des) if (d !== want) {
        covered.add(`${id} ${d.id}`); const filler = usual(base).find(m => m.type !== d.type && ![d, o, want].some(x => clash(x, m)));
        for (const more of [[], [filler], [o, filler]]) {
          const mods = more.filter(Boolean).map(m => E.sMod(m, worst(m))), as = x => ({rarity: 'rare', mods: [x, ...mods], corrupted: false, sanctified: false, mirrored: false}), real = as(E.sMod(d, 0)); if (E.simStateError(real, C.cap)) continue;
          const kind = await pasteOne(E, p, J, {item: as(E.context.desOther(d.type)), real, R, on: `${base.name}, wanted ${want.name} and ${o.name}`}); seen[kind] = (seen[kind] || 0) + 1;
        }
      }
    }
  }
  t.diagnostic(`${covered.size} desecrated mods: ${JSON.stringify(seen)}`); assert.equal(covered.size, Object.values(E.BASES).reduce((n, b) => n + b.mods.filter(m => m.des).length, 0)); assert.ok(seen.chaos > 500 && seen.annul > 500 && seen['outside: blocks'] > 100, JSON.stringify(seen));
});

test('an item that has strayed: with another crafted mod than the craft began with, the odds are still those of this item', async t => {
  // The solver knows which crafted mod the item began with, and that nothing of its group can roll beside it. On an item with another one that can roll.
  const E = market(false), base = baseNamed(E, 'Body Armour (STR/INT)'), named = n => modNamed(base, n), began = named('#% reduced Attribute Requirements'), life = named('+# to maximum Life'), both = base.mods.find(m => /^#% increased Armour and Energy Shield, /.test(m.name) && !m.des), seen = {};
  for (const [lifeTier, tier, prices] of [[4, 4, {basePrice: 5, startPrice: 20}], [worst(life), worst(both), {startPrice: 20}]]) { const C = craft(E, base, {keep: [E.flatten(life, lifeTier)], remove: [lowest(E, began, {crafted: true})], want: [E.flatten(both, tier)], level: 64, rarity: 'rare', leftovers: false, ...prices}), plan = E.solvePlan(C, {maxStates: 6000}); assert.ok(plan.ok, plan.reason); const p = asker(E, C, plan), J = judge(E, plan), R = prng(3);
  for (const other of usual(base).filter(m => m.type === 'suffix')) for (const more of [[], [life], [both]]) {
    const item = {rarity: 'rare', mods: [E.sMod(other, worst(other), {crafted: true}), ...more.map(m => E.sMod(m, m === life ? lifeTier : tier))], corrupted: false, sanctified: false, mirrored: false}, kind = await pasteOne(E, p, J, {item, real: item, bone: null, R, on: `crafted: ${other.name}`}); seen[kind] = (seen[kind] || 0) + 1;
  } }
  t.diagnostic(JSON.stringify(seen)); assert.ok(seen.exalt > 10 && seen.chaos > 10, JSON.stringify(seen));
});

test('an orb that adds two mods: the odds of both together, on this very item', async () => {
  const E = priced({'Exalted Orb': 1, 'Greater Exalted Orb': 4, 'Omen of Greater Exaltation': 0.5, 'Orb of Annulment': 200}), ring = baseNamed(E, 'Ring'), at = (name, ti) => E.sMod(modNamed(ring, name), ti), C = craft(E, ring, {want: [LIFE, COLD, FIRE].map(n => E.flatten(modNamed(ring, n), 4)), rarity: 'rare', keep: [E.flatten(modNamed(ring, '+# to Dexterity'), 3)], leftovers: true, startPrice: 30}), {plan} = answer(E, C, 0), p = asker(E, C, plan), J = judge(E, plan); let seen = 0;
  for (const more of [[], [at(LIFE, 2)], [at(MANA, 3)], [at(LIFE, 2), at(MANA, 3)], [at(COLD, 1)], [at('+# to Accuracy Rating', 2), at(LIFE, 4)]]) {
    const item = {rarity: 'rare', mods: [at('+# to Dexterity', 3), ...more], corrupted: false, sanctified: false, mirrored: false}, said = p.V.planStepFor(p.kept, {rarity: 'rare', runes: [], mods: item.mods.map(m => ({id: m.id, side: m.type, ti: m.ti}))}); if (!/Omen of Greater Exaltation/.test(said.step)) continue; seen++;
    assert.equal(await pasteOne(E, p, J, {item, real: item, R: prng(1), on: 'two at once'}), 'exalt'); assert.ok(said.results.some(r => /; another|^2 other/.test(r.what)), JSON.stringify(said.results));
  }
  assert.ok(seen >= 2, `${seen}`);
});

test('two Forgemarks on one item: the Reforge turns both, and the card tells of both', async () => {
  const E = priced({'Exalted Orb': 1, 'Chaos Orb': 400, 'Orb of Annulment': 900, 'Auric Gold': 0.5, 'Omen of Greater Exaltation': 900}), ring = baseNamed(E, 'Ring'), f = (name, ti) => E.flatten(modNamed(ring, name), ti), C = craft(E, ring, {keep: [f(COLD, 3), f(FIRE, 3)], remove: [f(MANA, 5), f('+# to Accuracy Rating', 4)], want: [f(LIFE, 3)], rarity: 'rare', leftovers: true, startPrice: 40}), {plan} = answer(E, C, 0), p = asker(E, C, plan), J = judge(E, plan), R = prng(3), two = x => !x.mods.some(m => m.fractured && !m.mark) && x.mods.filter(m => m.mark).length === 2;
  let item = E.craftStart(J.S.C); for (let n = 0; n < 4000 && !two(item); n++) { const a = E.solverNextAction(J.S.C, J.policy, item); item = a.kind === 'terminal' ? E.craftStart(J.S.C) : E.craftResultState(item, E.craftDraw(J.S.C, item, a, R)); }
  assert.ok(two(item)); assert.equal(await pasteOne(E, p, J, {item, real: item, R, on: 'two marks'}), 'reforge'); const read = await p.paste(itemText(ring, item, 82, R)), one = plan.steps.find(s => s.id === read.answer.id), hits = list => list.filter(r => r.what.includes(`hits ${f(LIFE, 3).name}`)).reduce((n, r) => n + r.chance, 0);
  assert.match(text(p.V.askHTML(read, p.about, true)), /Then: \d+% a fractured mod that has to go · \d+% 2 other prefixes · \d+% hits \+60–79 to maximum Life; another prefix/);
  assert.ok(hits(read.answer.results) > 1.2 * hits(one.results), 'the plan takes one mark after the other, so its own result is that of the first');
});

// The game sets no limit on the Forgemarks of an item, so a Reforge can turn any number of marks. (The planner's own search places two
// per item, craft-solver.js SOLVER_MAX_MARKS; these plans are made with more allowed.)
test('a Reforge of three and more marks is worked out for all of them on the very item; where that is too much the page says so and gives no number', async t => {
  const RITHVA = 'Bloodvial of Rithva', E = priced({'Orb of Transmutation': 0.3, 'Orb of Augmentation': 0.3, 'Regal Orb': 1, 'Orb of Alchemy': 1, 'Exalted Orb': 1, 'Greater Exalted Orb': 5, 'Chaos Orb': 5, 'Orb of Annulment': 100, 'Auric Gold': 0.1, [RITHVA]: 50});
  const ring = baseNamed(E, 'Ring'), f = (name, ti) => E.flatten(modNamed(ring, name), ti), storms = ring.mods.find(m => m.blood && /Storms/.test(m.tiers[0].val));
  const C = craft(E, ring, {want: [E.flatten(storms, 0), f(LIFE, 2), f(FIRE, 2)], basePrice: 5, leftovers: true}), plan = E.solvePlan(C, {maxMarks: 4, maxMs: 0}); assert.equal(plan.ok, true); assert.equal(plan.marksPerItem, 4);
  // Along the whole plan: every item is pasted, those with three and four marks too, and what the page says can be hit is what the
  // rules give for all the marks together (tests/support/paste-along.cjs counts that its own way).
  const seen = {}; await pasteAlong(E, C, plan, {seed: SHIFT + 61, moves: 500, what: 'four marks allowed', seen});
  t.diagnostic(JSON.stringify(seen)); assert.ok(seen['three or more marks'] >= 2 && seen.reforge >= 3 && !seen['reforge: not worked out'], JSON.stringify(seen));
  // One such item: three Forgemarks and the Bloodmark, or three marks in all.
  const p = asker(E, C, plan), J = judge(E, plan), R = prng(7), many = x => !x.mods.some(m => m.fractured && !m.mark) && x.mods.filter(m => m.mark).length >= 3;
  let item = E.craftStart(J.S.C); for (let n = 0; n < 20000 && !(many(item) && E.solverNextAction(J.S.C, J.policy, item).kind === 'reforge'); n++) { const a = E.solverNextAction(J.S.C, J.policy, item); item = a.kind === 'terminal' ? E.craftStart(J.S.C) : E.craftResultState(item, E.craftDraw(J.S.C, item, a, R)); }
  assert.ok(many(item), 'the plan comes to an item with three marks'); const marks = item.mods.filter(m => m.mark).length, read = await p.paste(itemText(ring, item, 82, R)), own = plan.steps.find(x => x.id === read.answer.id);
  assert.equal(read.answer.kind, 'reforge'); assert.equal(read.answer.marks, undefined); assert.ok(Math.abs(read.answer.results.reduce((n, r) => n + r.chance, 0) - 1) < 1e-9);
  const html = text(p.V.askHTML(read, p.about, true)); assert.match(html, /Then: \d+% /); assert.doesNotMatch(html, /can't work out/);
  // (The plan's own results are those of the first mark alone: it takes one mark after the other. The page's are of all of them.)
  if (own) assert.notDeepEqual(plain(read.answer.results.map(r => r.what).sort()), plain(own.results.map(r => r.what).sort()));
  // Too much to work out (here: a limit that is set low for the test): the page gives no results and says why; nothing of the plan's own is shown as if it were the whole Reforge.
  vm.runInContext('PV_DRAW_WORK=40', E.context);
  try { const none = await p.paste(itemText(ring, item, 82, R)); assert.deepEqual(plain([none.answer.kind, none.answer.marks, none.answer.results]), ['reforge', marks, []]);
    const said = text(p.V.askHTML(none, p.about, true)); assert.match(said, new RegExp(`Reforge at the Reforging Bench .*One Reforge turns all ${marks} marks on your item\\. The planner can't work out what comes of them all together on this very item, so it gives no chances here\\. Reforge it, then copy the item and paste it again\\.`)); assert.doesNotMatch(said, /Then: /);
    assert.equal(await pasteOne(E, p, J, {item, real: item, R, on: 'too many'}), 'reforge'); }
  finally { vm.runInContext('PV_DRAW_WORK=600000', E.context); }
});

// What the Reforge of every mark on an item gives, by the page (planDraw) and by the rules played out many times: how often the item is
// lost, and how often each wanted modifier is on an item that is not.
test('any number of marks, on one side and on both, with a Bloodmark among them: the page\'s chances for the whole Reforge are those of the rules, counted and played out', t => {
  const RITHVA = 'Bloodvial of Rithva', E = priced({'Exalted Orb': 1, 'Chaos Orb': 5, 'Auric Gold': 0.1, 'Eternal Gold': 0.2, 'Incurable Hide': 0.1, 'Raw Bloodstone': 0.1, [RITHVA]: 50}), R = prng(SHIFT + 62);
  const check = (name, baseName, wanted, placing, opts = {}) => {
    const base = baseNamed(E, baseName), flat = (n, ti) => E.flatten(modNamed(base, n), ti), blood = base.mods.find(m => m.blood && /Storms/.test(m.tiers[0].val)), rolls = x => !x.des && !x.essOnly && !x.blood && !x.tree && x.tiers.some(t => t.weight > 0 && t.ilvl <= 82);
    // (wanted: names and tiers; or, with none, the base's first prefix and first suffix that roll, at their lowest tier.)
    const want = wanted ? wanted.map(([n, ti]) => n === 'blood' ? E.flatten(blood, 0) : flat(n, ti)) : ['prefix', 'suffix'].map(side => { const m = base.mods.find(x => x.type === side && rolls(x)); return E.flatten(m, m.tiers.length - 1); });
    const C = craft(E, base, {want, basePrice: 5, leftovers: true, ...opts}), G = E.solverGraph(C, {maxMarks: 7}), M = G.M, reforge = [...G.menu].find(a => a.kind === 'reforge'), taken = new Set(want.flatMap(t => t.groups));
    // An item with other modifiers on it, each marked as told: [side, grade], or ['suffix', 'blood'].
    const mods = placing.map(([side]) => { const m = base.mods.find(x => x.type === side && rolls(x) && !x.groups.some(g => taken.has(g))); m.groups.forEach(g => taken.add(g)); return E.sMod(m, m.tiers.length - 1); });
    let st = {rarity: 'rare', mods, corrupted: false, sanctified: false, mirrored: false};
    placing.forEach(([side, grade], k) => { const a = grade === 'blood' ? {kind: 'mark', grade, tool: RITHVA, ledger: {['mark:' + RITHVA]: 1}, modId: mods[k].id} : Object.assign({}, E.craftMenu(C).find(x => x.kind === 'mark' && x.grade === grade), {modId: mods[k].id}); assert.equal(E.craftRefusal(C, st, a), null, `${name}: ${grade} on a ${side}`); st = E.craftResultState(st, E.craftOutcomes(C, st, a)[0]); });
    const began = Date.now(), drawn = E.context.planDraw(M, null, reforge, st, st.mods, null, -1), took = Date.now() - began; assert.ok(Array.isArray(drawn), `${name}: ${drawn}`); assert.ok(Math.abs(drawn.reduce((n, r) => n + r.chance, 0) - 1) < 1e-9, name);
    // By the page: the item is lost; each wanted modifier is on an item that is not (the words of a result name what was hit).
    const lostSaid = drawn.filter(r => r.what === 'a fractured mod that has to go').reduce((n, r) => n + r.chance, 0), saidOf = t => drawn.filter(r => r.what.split(/ \/ |; /).some(w => w.replace(/, fractured$/, '').endsWith('hits ' + t.name))).reduce((n, r) => n + r.chance, 0);
    // By the rules, every item that can come and its chance, counted this test's own way: items are one where they got the same modifiers
    // (and of a wanted modifier the same tier). No merging by what a modifier is to the goal, as the page does. The two agree to the last digit.
    if (opts.exact !== false) { const tiered = m => want.some(t => t.id === m.id || (t.anyOf || []).includes(m.id)), same = x => x.mods.map(m => `${m.id}${m.mark || !tiered(m) ? '' : '.' + m.ti}`).sort().join(' '), sum = list => list.reduce((n, [p]) => n + p, 0);
      let outs = [[1, st]]; while (outs[0][1].mods.some(m => m.mark)) { const by = new Map(); for (const [p, x] of outs) for (const o of E.craftOutcomes(C, x, reforge)) { const y = E.craftResultState(x, o), k = same(y), e = by.get(k); if (e) e[0] += p * o.p; else by.set(k, [p * o.p, y]); } outs = [...by.values()]; }
      const alive = outs.filter(([, x]) => E.solverPosition(M, x) !== 'dead'), all = x => want.every(t => x.mods.some(m => E.context.simSatisfies(m, t))), exactly = (said, p, what) => assert.ok(Math.abs(said - p) < 1e-9, `${name}, ${what}: ${said} by the page, ${p} by the rules`);
      assert.ok(Math.abs(sum(outs) - 1) < 1e-9, name); exactly(lostSaid, 1 - sum(alive), 'lost'); want.forEach(t => exactly(saidOf(t), sum(alive.filter(([, x]) => x.mods.some(m => E.context.simSatisfies(m, t)))), t.name));
      exactly(drawn.filter(r => want.every(t => r.what.split(/ \/ |; /).some(w => w.replace(/, fractured$/, '').endsWith('hits ' + t.name)))).reduce((n, r) => n + r.chance, 0), sum(alive.filter(([, x]) => all(x))), 'all of them at once'); }
    // By the rules, played out: every mark turned, one draw each.
    const tries = 30000, got = want.map(() => 0); let lost = 0;
    for (let n = 0; n < tries; n++) { let x = st; while (x.mods.some(m => m.mark)) x = E.craftResultState(x, E.craftDraw(C, x, reforge, R)); if (E.solverPosition(M, x) === 'dead') { lost++; continue; } want.forEach((t, k) => { if (x.mods.some(m => E.context.simSatisfies(m, t))) got[k]++; }); }
    const near = (said, n, what) => { const p = n / tries, margin = 4 * Math.sqrt(Math.max(said, p, 1e-4) * (1 - Math.min(said, p)) / tries) + 1e-3; assert.ok(Math.abs(said - p) <= margin, `${name}, ${what}: ${said.toFixed(4)} by the page, ${p.toFixed(4)} played out (± ${margin.toFixed(4)})`); };
    near(lostSaid, lost, 'lost'); want.forEach((t, k) => near(saidOf(t), got[k], t.name));
    return {took, results: drawn.length, lost: lostSaid};
  };
  const LIFE2 = [LIFE, 2], FIRE2 = [FIRE, 2], seen = {};
  seen.three = check('three marks on prefixes', 'Ring', [LIFE2, FIRE2], [['prefix', 'greater'], ['prefix', 'greater'], ['prefix', 'perfect']]);
  seen.both = check('two and two', 'Ring', [LIFE2, FIRE2], [['prefix', 'greater'], ['prefix', 'perfect'], ['suffix', 'greater'], ['suffix', 'greater']]);
  seen.six = check('three and three', 'Ring', [LIFE2, FIRE2], [['prefix', 'greater'], ['prefix', 'greater'], ['prefix', 'perfect'], ['suffix', 'greater'], ['suffix', 'greater'], ['suffix', 'perfect']], {exact: false});      // (too many items to count them all here: played out only)
  seen.blood = check('two Forgemarks, one on each side, and the Bloodmark', 'Ring', [LIFE2, ['blood'], FIRE2], [['prefix', 'greater'], ['suffix', 'greater'], ['suffix', 'blood']]);
  seen.bloodAll = check('three on prefixes, two on suffixes and the Bloodmark', 'Ring', [LIFE2, ['blood']], [['prefix', 'greater'], ['prefix', 'greater'], ['prefix', 'greater'], ['suffix', 'greater'], ['suffix', 'perfect'], ['suffix', 'blood']], {exact: false});
  // A belt has a group on both sides (Thorns): what comes on one side can keep a modifier of the other out, so the sides are worked out together.
  seen.belt = check('a belt, two and two', 'Belt', [LIFE2, [FIRE, 2]], [['prefix', 'greater'], ['prefix', 'greater'], ['suffix', 'greater'], ['suffix', 'greater']]);
  // Jewels have the most modifiers to draw from, and a full one has two marks on each side.
  seen.jewel = check('a jewel, two and two', 'Emerald', null, [['prefix', 'plain'], ['prefix', 'plain'], ['suffix', 'plain'], ['suffix', 'plain']]);
  seen.diamond = check('a Time-Lost Diamond, two and two', 'Time-Lost Diamond', null, [['prefix', 'plain'], ['prefix', 'plain'], ['suffix', 'plain'], ['suffix', 'plain']], {exact: false});
  // Where no other modifier may stay, every miss loses the item.
  seen.bare = check('three marks where nothing else may stay', 'Ring', [LIFE2, FIRE2], [['prefix', 'greater'], ['prefix', 'greater'], ['suffix', 'greater']], {leftovers: false});
  // By hand. Three prefixes, two suffixes and the Bloodmark, where Life and the Bloodforged modifier are wanted and others may stay: the
  // vial has five modifiers for a ring, none of a group on the item, each as likely as the others (no chance was typed), so the wanted one
  // comes once in five. Without it the item is lost (a fractured item takes no new mark); nothing else loses it, because a Greater
  // Forgemark gives no Life below the wanted tier (modifier level 35 and up) and any other new modifier may stay. So: lost 4 in 5.
  assert.equal(E.context.bloodPool(baseNamed(E, 'Ring'), RITHVA).length, 5); assert.ok(Math.abs(seen.bloodAll.lost - 4 / 5) < 1e-9, JSON.stringify(seen.bloodAll));
  // Two marks on prefixes and one on a suffix, where only Life and Fire Resistance may be on the item: two new prefixes cannot both be
  // Life, so one of them has to go and never can. Lost for certain. And three prefixes where others may stay: never lost.
  assert.ok(Math.abs(seen.bare.lost - 1) < 1e-9 && seen.bare.results === 1 && seen.three.lost === 0, JSON.stringify(seen)); assert.ok(Object.values(seen).every(x => x.took < 5000), JSON.stringify(seen)); t.diagnostic(JSON.stringify(seen));
});

test('a found item with a desecrated mod that has to go: the plan made for it knows its first step', async t => {
  const E = page(), R = prng(SHIFT + 6), seen = {}; let inTheWay = 0; setPrices(E, FEW, {bone: 3});
  for (const base of Object.values(E.BASES)) for (const bone of [true, false]) {
    const des = base.mods.filter(m => m.des), pairs = des.flatMap(d => usual(base).filter(o => clash(d, o)).map(o => [d, o])).slice(0, 1).concat(des.length ? [[des[0], usual(base).find(o => !clash(o, des[0]))]] : []);
    for (const [d, o] of pairs) {
      const want = bone && des.find(x => x !== d && !clash(x, o)); if (bone && !want) continue; const C = craft(E, base, {remove: [E.flatten(d, 0)], want: [E.flatten(o, worst(o)), ...(want ? [E.flatten(want, 0)] : [])], rarity: 'rare', leftovers: true, startPrice: 50, ...(want ? {desChance: 0.3} : {})}), plan = E.solvePlan(C, {maxStates: 4000}); if (!plan.ok) continue;
      const item = E.craftStart(plan.solution.C), kind = await pasteOne(E, asker(E, C, plan), judge(E, plan), {item, real: item, R, on: `${base.name}, starts with ${d.name}, wanted ${o.name}`}); assert.doesNotMatch(kind, /outside/); seen[kind] = (seen[kind] || 0) + 1; if (clash(d, o)) inTheWay++;
    }
  }
  t.diagnostic(`${inTheWay} in the way: ${JSON.stringify(seen)}`); assert.ok(inTheWay > 60, JSON.stringify(seen));
});

test('an item is only said to be lost when it is: one with a mod that an orb can take off never is, whatever mod it is', () => {
  const E = page(), V = E.context.V; let items = 0, steps = 0; setPrices(E, FEW, {});
  for (const base of Object.values(E.BASES)) for (const leftovers of [true, false]) {
    const o = usual(base).find(m => base.mods.some(x => x !== m && clash(x, m))) || usual(base)[0], other = usual(base).find(m => !clash(m, o)), C = craft(E, base, {want: [o, other].map(m => E.flatten(m, worst(m))), basePrice: 50, leftovers}), plan = E.solvePlan(C, {maxStates: 3000}); assert.ok(plan.ok, base.name); const kept = V.planKeep(plan);
    for (const m of base.mods) for (const more of [[], [other]]) {
      if (m === o || m === other || m.blood || more.some(x => clash(x, m))) continue; items++; const said = V.planStepFor(kept, {rarity: 'rare', runes: [], mods: [m, ...more].map(x => ({id: x.id, side: x.type, ti: worst(x), crafted: !!x.essOnly}))});
      if (said.step) steps++; assert.ok(!said.step || !said.position.dead, `${base.name}: ${m.name}`); assert.ok(said.step || said.outside === 'unknown', `${base.name}: ${m.name}`);
    }
  }
  assert.ok(items > 10000 && steps > 5000, `${items} items, ${steps} with a step`);
});

test('a plan that ran out of time, as on a slow computer, still has a step for every item that it comes to', async t => {
  const seen = {}, crafts = {...CRAFTS, 'a random jewel': () => { const E = market(false), ruby = baseNamed(E, 'Ruby'), [des] = ruby.mods.filter(m => m.des); return {E, C: craft(E, ruby, {want: [E.flatten(des, 0), E.flatten(usual(ruby)[3], 0)], basePrice: 5, leftovers: true, desChance: 0.3, runeSteps: true})}; }}; let cut = 0;
  // The clock is made up: every look at it is a millisecond. So a search is cut short at the same place on every computer.
  for (const [name, make] of Object.entries(crafts)) for (const maxMs of [4, 6, 9, 13, 18, 24, 31]) {
    const {E, C} = make(); let looks = 0; const plan = E.solvePlan(C, {maxStates: 6000, maxMs, now: () => ++looks}); if (!plan.ok || plan.converged) continue; cut++; await pasteAlong(E, C, plan, {seed: SHIFT + maxMs, moves: 120, what: `${name}, cut short after ${maxMs}`, seen});
  }
  t.diagnostic(`${cut} plans cut short: ${JSON.stringify(seen)}`); assert.ok(cut >= 5 && seen.items > 100, `${cut} ${JSON.stringify(seen)}`);
});

const ringOf = more => { const x = CRAFTS['Omen of Whittling on several mods'](), {plan} = answer(x.E, x.C, 0); return {...x, plan, ...asker(x.E, x.C, plan), ...more}; };
const ringItem = (E, mods, more = {}) => { const ring = baseNamed(E, 'Ring'); return itemText(ring, {rarity: 'rare', mods: mods.map(([name, ti, extra]) => { const m = modNamed(ring, name); return {id: m.id, type: m.type, ti, ...extra}; })}, more.level || 60, prng(3)); };
const LIFE = '+# to maximum Life', MANA = '+# to maximum Mana', STORM = '+#% to Lightning Resistance', COLD = '+#% to Cold Resistance', FIRE = '+#% to Fire Resistance';

test('the omen: the card goes by the levels of the pasted mods themselves', async () => {
  const x = ringOf(), read = await x.paste(ringItem(x.E, [[LIFE, 2], [MANA, 8], [STORM, 6], ['+# to Dexterity', 2]])), shown = text(x.V.askHTML(read, x.about, true)), level = (name, ti) => modNamed(baseNamed(x.E, 'Ring'), name).tiers[ti].ilvl;
  assert.match(read.answer.step, /with Omen of Whittling$/); const [low, name] = [[level(MANA, 8), 'maximum Mana'], [level(STORM, 6), 'Lightning Resistance']].sort((a, b) => a[0] - b[0])[0];
  assert.match(shown, new RegExp(`On your item that is “\\+\\d+%? to ${name}” \\(level ${low}\\)\\. Your own mods that could go are all level ${level(LIFE, 2)} or higher\\.`)); assert.match(shown, /hold the orb over the item and the game marks the mod that will go\. If it marks one of yours, stop\./);
  assert.match(shown, /Still to get: \+31–35% to Cold Resistance\. Still to go: /); assert.match(shown, /Still to go: [^.]+\. Then: \d+% another (prefix|suffix) · /); assert.match(shown, /Read from your item: Rare item\. Yours: \+\d+ to maximum Life \(T3, level \d+\)\. Also on it: /);
  // A fractured one is out of its reach, however low it is.
  const ring = baseNamed(x.E, 'Ring'), f = (name, ti, more) => Object.assign(x.E.flatten(modNamed(ring, name), ti), more), C = craft(x.E, ring, {keep: [f(LIFE, 4, {fractured: true})], remove: [f(MANA, 4), f(STORM, 3)], want: [f(COLD, 2), f(FIRE, 2)], level: 75, rarity: 'rare', leftovers: true, startPrice: 400}), locked = asker(x.E, C, answer(x.E, C, 0).plan);
  const got = await locked.paste(ringItem(x.E, [[LIFE, 4, {fractured: true}], [COLD, 4], ['+# to Strength', 3], [FIRE, 2]], {level: 75})), words = text(locked.V.askHTML(got, locked.about, true)); assert.match(got.answer.step, /with Omen of Whittling$/); assert.ok(level(LIFE, 4) < level(COLD, 4)); assert.match(words, new RegExp(`On your item that is “\\+\\d+% to Cold Resistance” \\(level ${level(COLD, 4)}\\)\\. Your own mods that could go are all level ${level(FIRE, 2)} or higher\\.`));
  // What comes of it goes by the mod that this item loses: here all suffixes are taken and the lowest is a prefix, so no suffix can come.
  const full = await x.paste(ringItem(x.E, [[LIFE, 0], ['Adds # to # Physical Damage to Attacks', 4], ['+# to Accuracy Rating', 3], [STORM, 4], ['#% increased Cast Speed', 0], [FIRE, 3, {fractured: true}]])); assert.match(full.answer.step, /with Omen of Whittling$/); assert.match(text(x.V.askHTML(full, x.about, true)), /On your item that is “\+\d+ to Accuracy Rating” \(level 36\)/);
  assert.ok(full.answer.results.length > 1 && full.answer.results.every(r => !/Cold|Lightning|suffix/.test(r.what)), JSON.stringify(full.answer.results)); assert.ok(Math.abs(full.answer.results.reduce((sum, r) => sum + r.chance, 0) - 1) < 1e-9);
  // As often as the rules have it, with the orb's own lowest level (35).
  const J = judge(x.E, x.plan), item = {rarity: 'rare', mods: [[LIFE, 0], ['Adds # to # Physical Damage to Attacks', 4], ['+# to Accuracy Rating', 3], [STORM, 4], ['#% increased Cast Speed', 0], [FIRE, 3, {fractured: true}]].map(([n, ti, more]) => x.E.sMod(modNamed(ring, n), ti, more)), corrupted: false, sanctified: false, mirrored: false};
  const back = x.E.craftOutcomes(J.S.C, item, x.E.solverNextAction(J.S.C, J.policy, item)).filter(o => o.added.id === modNamed(ring, MANA).id).reduce((n, o) => n + o.p, 0), told = full.answer.results.find(r => /brings back \+# to maximum Mana/.test(r.what)).chance; assert.ok(Math.abs(told - back) < 0.02, `${told} ${back}`);
  // Two that are equally low are both named, and so is the risk when one of them is wanted.
  const twin = V => V.askHTML({text: {rarity: 'rare', runes: [], mods: []}, had: [], parts: ['a', 'b'].map(t => ({ask: 'mod', entry: {text: t}, options: [{id: modNamed(baseNamed(x.E, 'Ring'), MANA).id, side: 'prefix', ti: 8}]})), pick: [0, 0], answer: {...read.answer, goes: [0, 1], levels: [1, 1]}}, x.about, true); assert.match(text(twin(x.V)), /On your item that is “a” or “b” \(both level 1\)\. With the omen on/);
  const near = {text: {rarity: 'rare', runes: [], mods: []}, had: [], parts: [[LIFE, 2], [STORM, 4]].map(([n, ti]) => ({ask: 'mod', entry: {text: n}, options: [{id: modNamed(ring, n).id, side: modNamed(ring, n).type, ti}]})), pick: [0, 0], answer: {...read.answer, goes: [0, 1], levels: [38, 38]}}; assert.match(text(x.V.askHTML(near, x.about, true)), /\(both level 38\)\. You want “\+# to maximum Life”, so this can go wrong\. With the omen on/);
});

test('finished, lost, outside the plan, and an item that does not fit it: each is said, and a new plan is only offered', async () => {
  const x = ringOf(), show = async source => text(x.V.askHTML(await x.paste(source), x.about, true)), offer = /Plan from this item You get a new plan for this item, for the same mods\. You can go back to this one\./;
  const done = await show(ringItem(x.E, [[LIFE, 1], [COLD, 2], [FIRE, 5]])); assert.match(done, /^Finished Your item has everything you asked for\. Stop here\. Read from your item: /); assert.doesNotMatch(done, offer);
  assert.match(await show(ringItem(x.E, [[LIFE, 2], [COLD, 7, {fractured: true}]])), /^Start over: buy another one like the item you started with 400 ex The plan gives this item up: a mod you need is gone for good, or a fractured one is in the way\./);
  const level = await show(ringItem(x.E, [[LIFE, 2]], {level: 75})); assert.match(level, /^Your item is fine, but it needs its own plan This plan was made for item level 60, and yours is 75\. .*Other mods can come at that level/); assert.match(level, offer);
  // With the level that the wanted mods need known: high enough is said, too low is no item for them at all.
  const needs = async (level, lvl) => text(x.V.askHTML(x.V.askRead(ringItem(x.E, [[LIFE, 2]], {level: lvl}), {...x.about, needs: level}), x.about, true));
  assert.match(await needs(55, 75), /^Your item is fine, .* Your mods need 55 or higher, so that is high enough\./); const low = await needs(80, 75); assert.match(low, /^This item's level is too low At least one mod you want needs item level 80\. This item has 75/); assert.doesNotMatch(low, /Plan from this item/);
  const amulet = baseNamed(x.E, 'Amulet'), base = await show(itemText(amulet, {rarity: 'rare', mods: []}, 60)); assert.match(base, /The plan is for the base “Ring”\. Your item is of the base “Amulet”\./); assert.match(base, offer);
  // Magic, where the plan buys a Rare ring and never comes to a Magic one.
  const magic = await show(itemText(baseNamed(x.E, 'Ring'), {rarity: 'magic', mods: []}, 60)); assert.match(magic, /^This plan has no step for your item It never comes to an item like this one/); assert.match(magic, offer);
  for (const [source, said] of [['hello', /^That isn't an item It doesn't look like text copied from the game \(in English\)\. Point at the item in the game, press Ctrl\+C and paste again\./], [ringItem(x.E, [[LIFE, 2]]).replace(/Item Level: 60/, ''), /^That isn't the whole item There is no item level/], [ringItem(x.E, [[LIFE, 2]]).replace('Rarity: Rare', 'Rarity: Unique'), /It is Unique\. A plan is for Normal, Magic and Rare items\./],
    [ringItem(x.E, [[LIFE, 2]]) + '\n--------\nCorrupted', /^This item is corrupted Nothing in this plan works on it any more\./], [ringItem(x.E, [[LIFE, 2]]) + '\n--------\nUnidentified', /^Not identified yet/], 
    // (An item that the game calls Unmodifiable takes no currency. A text far too long to be an item is not read at all.)
    [ringItem(x.E, [[LIFE, 2]]) + '\n--------\nUnmodifiable', /^This item is unmodifiable The game lets no currency change it, so nothing in this plan works on it\./], [ringItem(x.E, [[LIFE, 2]]) + '\n' + 'x'.repeat(20001), /^That text is too long It is too long to be one item\. Point at the item in the game, press Ctrl\+C and paste again\./],
    [ringItem(x.E, [[LIFE, 2]]).replace(/\{ Prefix.*\}\r\n/, '').replace(/\([^)]*\)/g, ''), /^That text has no tiers in it The game's own text says of every mod which one it is\./], [ringItem(x.E, [[LIFE, 2], [LIFE, 3]]), /^This item can't be read It has more mods than such an item can hold/]]) { const shown = await show(source); assert.match(shown, said); assert.doesNotMatch(shown, offer); }
  // A mod that the planner doesn't know stays on the item, with the side that the game's text names. This plan was not made for an item
  // with such a mod, so it has no step, and a new plan from the item is offered.
  const strange = await show(ringItem(x.E, [[LIFE, 2]]).replace(/\d+\(\d+-\d+\) to maximum Life/, '5 to Imaginary Luck'));
  assert.match(strange, /^This plan has no step for your item It has a mod that the planner doesn't know, “\+5 to Imaginary Luck”, and this plan was not made for an item with it\. A new plan from this item keeps that mod as it is\./); assert.match(strange, offer); assert.match(strange, /Also on it: \+5 to Imaginary Luck \(prefix, not known to the planner\)\./);
  // What a text brings along is shown as text, never as part of the page.
  const evil = '<img src=x onerror=alert(1)>'; for (const source of [ringItem(x.E, [[LIFE, 2]]).replace('Sapphire Ring', evil).replace('Item Class: Rings', 'Item Class: Wands'), ringItem(x.E, [[LIFE, 2]]).replace(/to maximum Life/, evil), ringItem(x.E, [[LIFE, 2]]).replace('Rarity: Rare', `Rarity: ${evil}`)]) { const html = x.V.askHTML(await x.paste(source), x.about, true); assert.doesNotMatch(html, /<img/); assert.match(html, /&lt;img/i); }
  // A jewel cannot be planned from, and neither can an item with a mark or a modifier that is not revealed.
  assert.doesNotMatch(text(x.V.askHTML(await x.paste(ringItem(x.E, [[LIFE, 2]], {level: 75})), x.about, false)), offer); assert.match(await show(ringItem(x.E, [[LIFE, 2]], {level: 75}) + '\r\nDesecrated Suffix'), /To plan from this item, reveal its desecrated mod first\./);
});

test('another item level fits where nothing starts or stops in between, and the solver makes the same plan for both', async t => {
  const E = page(), V = E.context.V, ring = baseNamed(E, 'Ring'), jewel = baseNamed(E, 'Ruby'), R = prng(SHIFT + 77); setPrices(E, MARKETS.LIVE_LIKE, {orb: 1, omen: 40, ess: 6, bone: 3, rune: 60, mark: 20});
  for (const base of Object.values(E.BASES)) { assert.equal(V.askSameLevel(base, 82, 82), true); assert.equal(V.askSameLevel(base, 82, 100), true, base.name); assert.equal(V.askSameLevel(base, 64, 65), false, 'the last level for a Gnawed bone and a plain Forgemark'); }
  assert.deepEqual([V.askSameLevel(ring, 81, 82), V.askSameLevel(ring, 82, 81), V.askSameLevel(jewel, 70, 100), V.askSameLevel(jewel, 69, 70)], [false, false, true, false], 'a jewel has only mods of level 1, but Perfect Orbs of Transmutation start at 70');
  let pairs = 0; for (let k = 0; k < 60 && pairs < 8; k++) {
    const base = pick(R, Object.values(E.BASES)), a = 1 + Math.floor(R() * 82), same = Array.from({length: 100}, (_, i) => i + 1).filter(b => b !== a && V.askSameLevel(base, a, b)); if (!same.length) continue;
    const taken = new Set(), want = []; for (let i = 0; i < 30 && want.length < 2; i++) { const m = pick(R, base.mods.filter(m => !m.essOnly && !m.blood && !m.tree && !/Mark of the Abyssal Lord/.test(m.name) && m.tiers.some(x => x.ilvl <= a))), ti = m.tiers.findIndex(x => x.ilvl <= a); if (m.groups.some(g => taken.has(g)) || m.des && want.some(w => w.des)) continue; m.groups.forEach(g => taken.add(g)); want.push(E.flatten(m, Math.min(m.tiers.length - 1, ti + Math.floor(R() * 2)))); }
    const solve = level => E.solvePlan(craft(E, base, {want, level, leftovers: true, basePrice: 5, runeSteps: true, ...(want.some(m => m.des) ? {desChance: 0.3} : {})}), {maxStates: 4000}), x = solve(a), y = solve(pick(R, same)); pairs++;
    assert.equal(y.ok, x.ok, `${base.name} ${a}`); if (x.ok) { assert.equal(y.expected, x.expected, `${base.name} ${a}`); assert.deepEqual(plain(y.steps), plain(x.steps), `${base.name} ${a}`); }
  }
  assert.equal(pairs, 8); const x = ringOf(), item = level => ringItem(x.E, [[LIFE, 2], [MANA, 8], [STORM, 6]], {level}), near = Array.from({length: 40}, (_, i) => 41 + i).filter(l => l !== 60 && V.askSameLevel(ring, 60, l)); t.diagnostic(`a ring of level 60 is like one of ${near}`);
  for (const level of near) assert.equal((await x.paste(item(level))).answer.step, (await x.paste(item(60))).answer.step);
});

test('an item with a rune in it: the plan answers where it may use that rune, and else says that it is not made for it', async () => {
  const E = page(); setPrices(E, MARKETS.LIVE_LIKE, {orb: 1, omen: 40, ess: 6, bone: 3, rune: 60, mark: 20}); const gloves = baseNamed(E, 'Gloves (STR)'), [fire, cold, storm, might] = ['+#% to Fire Resistance', '+#% to Cold Resistance', '+#% to Lightning Resistance', '+# to Strength'].map(n => modNamed(gloves, n));
  const plans = [false, true].map(runeSteps => { const C = craft(E, gloves, {want: [fire, cold].map(m => lowest(E, m)), basePrice: 5, leftovers: true, ...(runeSteps ? {runeSteps} : {})}); return asker(E, C, answer(E, C, 0).plan); });
  const show = async (p, runes, mods) => text(p.V.askHTML(await p.paste(itemText(gloves, {rarity: 'rare', runes, mods: mods.map(m => ({id: m.id, type: m.type, ti: 3}))}, 82, prng(6))), p.about, true)), [without, allowed] = plans, stranger = /^This plan has no step for your item It isn't made for an item with (.+?) in it, so it can't say what is best here\. Plan from this item/;
  for (const mods of [[fire], [fire, storm, might, cold]]) assert.equal(stranger.exec(await show(without, ['serles'], mods))[1], "Serle's Triumph");
  // The fourth suffix fits with the rune only.
  assert.match(await show(allowed, ['serles'], [fire, storm, might]), /^Use .* Read from your item: Rare item with Serle's Triumph\. Yours: /); assert.match(await show(allowed, ['serles'], [fire, storm, might, cold]), /^Finished /); assert.match(await show(allowed, [], [fire, storm, might, cold]), /^This item can't be read /);
  assert.equal(stranger.exec(await show(allowed, ['serles', 'astrids'], [fire]))[1], "Serle's Triumph and Astrid's Creativity", 'gloves have one socket');
});

test('a revealed desecrated mod that keeps a wanted one off: said so, unless the step takes it away or starts over', async () => {
  const E = page(); setPrices(E, MARKETS.LIVE_LIKE, {orb: 1, omen: 40, ess: 6, bone: 3, rune: 60, mark: 20}); const ring = baseNamed(E, 'Ring'), might = modNamed(ring, '+# to Strength'), des = ring.mods.filter(m => m.des), both = des.find(m => m.name === '+# to Strength and Dexterity'), clear = m => !m.groups.some(g => might.groups.includes(g) || both.groups.includes(g)), [leech, free] = des.filter(m => m.type === both.type && clear(m) && !/Attributes/.test(m.name));
  const life = modNamed(ring, LIFE), C = craft(E, ring, {want: [E.flatten(might, 3), E.flatten(leech, 0)], basePrice: 50, leftovers: true, desChance: 0.3}), p = asker(E, C, answer(E, C, 0).plan), ask = (...mods) => p.paste(itemText(ring, {rarity: 'rare', mods: mods.map(([m, ti]) => ({id: m.id, type: m.type, ti}))}, 82, prng(3)));
  assert.match((await ask([free, 0], [life, 5])).answer.step, /^Chaos Orb/); const no = await ask([both, 0], [life, 5]); assert.equal(no.answer.outside, 'blocks');
  assert.match(text(p.V.askHTML(no, p.about, true)), /^This plan has no step for your item “\+\d+ to Strength and Dexterity” keeps \+21–24 to Strength off your item, because an item can't have both\. The plan doesn't go into that, so it can't say what is best here\. Plan from this item/);
  // The wanted one is on the item already: nothing is kept off. (No such item exists; it shows that only what is missing counts.)
  assert.match((await ask([both, 0], [life, 5], [might, 2])).answer.step, /^Chaos Orb/);
  // Where the step is to take that mod away, or to start over, it is right whatever the mod keeps off.
  const mod = (m, ti) => ({id: m.id, side: m.type, ti}), extra = [LIFE, MANA, '+# to Intelligence', FIRE, '+# to Accuracy Rating'].map(n => modNamed(ring, n)).filter(Boolean), said = new Set();
  for (const [prices, basePrice] of [[{'Omen of Light': 0.1, 'Orb of Annulment': 50, 'Chaos Orb': 5000, 'Greater Chaos Orb': 5000, 'Perfect Chaos Orb': 5000}, 5000], [{}, 0.01]]) {
    const F = page(); setPrices(F, {...MARKETS.LIVE_LIKE, ...prices}, {orb: 1, omen: 40, ess: 6, bone: 3, rune: 60, mark: 20}); const kept = F.context.V.planKeep(answer(F, craft(F, baseNamed(F, 'Ring'), {want: [E.flatten(might, 3), E.flatten(leech, 0)], basePrice, leftovers: true, desChance: 0.3}), 0).plan);
    for (let n = 0; n < 2 ** extra.length; n++) {
      const more = extra.filter((_, i) => n >> i & 1); if (more.filter(m => m.type === 'prefix').length > 3 || more.filter(m => m.type === 'suffix').length > 2) continue;
      const [x, y] = [free, both].map(d => F.context.V.planStepFor(kept, {rarity: 'rare', runes: [], mods: [mod(d, 0), ...more.map(m => mod(m, 4))]})), kind = /Omen of Light$/.test(x.step) ? 'light' : /^start over/.test(x.step) ? 'again' : x.step ? 'other' : null; if (!kind) continue; said.add(kind);
      assert.equal(kind === 'other' ? y.outside : y.step, kind === 'other' ? 'blocks' : x.step);
    }
  }
  assert.deepEqual([...said].sort(), ['again', 'light', 'other']);
});

test('only what the text leaves open is asked, only where it matters, and one answer settles it', async () => {
  const x = CRAFTS['a step before the reveal'](), {plan} = answer(x.E, x.C, 0), p = asker(x.E, x.C, plan), jewel = baseNamed(x.E, 'Sapphire'), [shield, speed, shade] = ['5267', '5263', '7085'].map(id => jewel.mods.find(m => m.id === id)), mod = (m, more) => ({id: m.id, type: m.type, ti: 0, ...more});
  const item = (...more) => itemText(jewel, {rarity: 'rare', mods: [mod(speed, {fractured: true}), mod(shade), {unrevealed: true, type: 'prefix'}, ...more]}, 75, prng(1)), source = item(mod(shield, {crafted: true})), read = await p.paste(source); assert.equal(read.parts[read.question].ask, 'bone'); assert.equal(p.tried.at(-1), 1, 'what another bone left there no plan can say');
  const q = p.V.askQuestion(read, p.about); assert.equal(q.text, 'Did the unrevealed mod come from the bone and the omens that this plan uses?'); assert.deepEqual(plain(q.labels), ['Yes', 'No, from another one']);
  assert.match(p.V.askHTML(read, p.about, false), /<h4>One question first<\/h4>.*<button class="btn sm ghost askoption" type="button" data-n="0">Yes<\/button> <button class="btn sm ghost askoption" type="button" data-n="1">No, from another one<\/button>/);
  const yes = await p.pick(read, 0), no = await p.pick(read, 1); assert.equal(yes.question, undefined); assert.match(yes.answer.step, /^reveal/); assert.match(text(p.V.askHTML(no, p.about, true)), /^Reveal the desecrated mod first That costs nothing at the Well of Souls, and before it nobody can say what the mod is\. Then copy the item again and paste it here\. Read from your item: /); assert.match(text(p.V.askHTML(yes, p.about, false)), /an unrevealed desecrated prefix, from this plan's bone/);
  // Once the player has said so, it is not asked again for this plan.
  const again = await p.V.askPlan(p.V.askRead(source, {...p.about, bone: true}), p.about, p.ask); assert.equal(again.question, undefined); assert.equal(again.answer.step, yes.answer.step);
  assert.match(text(p.V.askHTML(await p.pick(await p.paste(item()), 0), p.about, false)), /^Use Exalted Orb .*Don't reveal the desecrated mod yet\. .*⚠ Not confirmed in game: that this works before the desecrated mod is revealed/);
  // A plan without a bone in it has nothing to ask about one.
  const r0 = ringOf(), hidden = await r0.paste(ringItem(r0.E, [[LIFE, 2]]) + '\r\nDesecrated Suffix'); assert.equal(hidden.question, undefined); assert.equal(hidden.answer.outside, 'reveal'); assert.equal(r0.tried.length, 0);
  // A tier the text does not settle: asked where the tiers call for different steps, else not.
  const r = ringOf(), open = (mods, name) => r.paste(ringItem(r.E, mods).replace(new RegExp(`\\(Tier: \\d+\\)([^\\n]*\\n\\+)\\d+\\(\\d+-\\d+\\)(% to ${name} Resistance)`), '$19999(1-2)$2'));
  const cold = await open([[LIFE, 2], [COLD, 2]], 'Cold'); assert.equal(cold.parts[cold.question].ask, 'mod'); assert.match(r.V.askQuestion(cold, r.about).text, /^Which tier is “\+9999\(1-2\)% to Cold Resistance”\? Hold Alt over the item in the game to see it\.$/); assert.match(r.V.askQuestion(cold, r.about).labels[2], /^T3: \+31–35% to Cold Resistance$/);
  assert.equal((await r.pick(cold, 2)).answer.done, true); assert.ok(!(await r.pick(cold, 5)).answer.done);
  const lost = await open([[LIFE, 2], [COLD, 7, {fractured: true}], [FIRE, 5]], 'Fire'); assert.ok(r.tried.at(-1) > 3); assert.equal(lost.question, undefined); assert.match(text(r.V.askHTML(lost, r.about, true)), /^Start over: .*Also on it: .*\+9999% to Fire Resistance \(tier not clear, the game shows other numbers than the planner has\)/, 'not asked, and not made out to be known');
});

test('a mark whose side or whose mod is not told, and a wand of a kind that is not known', async () => {
  const x = CRAFTS['an Upgrading Forgemark'](), {plan} = answer(x.E, x.C, 0), p = asker(x.E, x.C, plan), ring = baseNamed(x.E, 'Ring'), mana = modNamed(ring, MANA), item = itemText(ring, {rarity: 'rare', mods: [{mark: 'upgrading', type: 'prefix'}, {id: mana.id, type: 'prefix', ti: 8}]}, 30, prng(2)), read = await p.paste(item);
  assert.equal(read.parts[read.question].ask, 'under'); assert.deepEqual(plain(p.V.askQuestion(read, p.about)), {text: 'Which prefix did you put the Upgrading Forgemark on?', labels: ['+40–59 to maximum Life (T5) or a better tier', 'Another one, or a lower tier']});
  assert.match((await p.pick(read, 0)).answer.step, /^reforge/);
  // After it: a result that leads to the same kind of item is told as that, as there is no card to go back to.
  const again = text(p.V.askHTML(await p.paste(itemText(ring, {rarity: 'rare', mods: [{id: modNamed(ring, LIFE).id, type: 'prefix', ti: 3, fractured: true}, {id: mana.id, type: 'prefix', ti: 8}]}, 30, prng(3))), p.about, true)); assert.match(again, /^Use Chaos Orb .* · \d+% an item like this one again/); assert.doesNotMatch(again, /back to this card/);
  // On a mod that nobody asked for: the plan doesn't go there. (The item is not lost: an orb can still take that mod off.)
  const other = await p.pick(read, 1); assert.equal(other.answer.outside, 'unknown'); assert.match(text(p.V.askHTML(other, p.about, true)), /^This plan has no step for your item .* The planner can't plan from an item with a Forgemark on it\. .*Upgrading Forgemark on another mod/);
  // A mod that rolls and that an essence gives is one mod, with one entry: the plan knows it either way, and what is told of it is its own (the
  // level is that of what the essence gives: the same as the roll's on the staff, another one on the wand).
  const S = priced({'Exalted Orb': 1, 'Chaos Orb': 5, 'Orb of Annulment': 20});
  for (const [name, words, line, crafted, level] of [['Chaos Staff', '#% increased Critical Hit Chance for Spells', /^50–59%/, true, 21], ['Chaos Staff', '#% increased Critical Hit Chance for Spells', /^50–59%/, false, 21], ['Chaos Wand', '+# to Level of all Spell Skills', /^\+2 /, true, 72], ['Chaos Wand', '+# to Level of all Spell Skills', /^\+2 /, false, 35]]) {
    const base = baseNamed(S, name), all = base.mods.filter(m => m.name === words && !m.des), [kept] = all, ti = kept.tiers.findIndex(t => line.test(t.val)); assert.equal(all.length, 1); assert.ok(ti >= 0);
    const K = craft(S, base, {keep: [Object.assign(S.flatten(kept, ti), {crafted})], want: [lowest(S, modNamed(base, MANA))], rarity: 'rare', leftovers: true, startPrice: 20}), k = asker(S, K, answer(S, K, 0).plan), own = await k.paste(itemText(base, {rarity: 'rare', mods: [{id: kept.id, type: kept.type, ti, crafted}]}, 82, prng(4)));
    assert.equal(own.question, undefined); assert.match(own.answer.step, /^Exalted Orb/); assert.match(text(k.V.askHTML(own, k.about, true)), new RegExp(`Yours: [^;]*\\(T\\d${crafted ? ', crafted' : ''}, level ${level}\\)`));
  }
  // One that rolled by itself is as good as the essence's: finished, or the plan goes on from it.
  const F = priced({'Orb of Transmutation': 0.3, 'Orb of Augmentation': 0.3, 'Regal Orb': 1, 'Exalted Orb': 1, 'Chaos Orb': 5, 'Lesser Essence of Seeking': 2}), rod = baseNamed(F, 'Chaos Staff'), rolls = modNamed(rod, '#% increased Critical Hit Chance for Spells'), low = rolls.tiers.findIndex(t => /^50–59%/.test(t.val)), rolled = {rarity: 'magic', mods: [F.sMod(rolls, low)], corrupted: false, sanctified: false, mirrored: false};
  for (const [more, kind] of [[[], 'completed'], [[lowest(F, modNamed(rod, MANA))], 'augment']]) { const G = craft(F, rod, {want: [F.flatten(rolls, low), ...more], basePrice: 5, leftovers: true}), {plan: g} = answer(F, G, 0); assert.ok(g.tools.includes('Lesser Essence of Seeking')); assert.equal(await pasteOne(F, asker(F, G, g), judge(F, g), {item: rolled, real: rolled, R: prng(9), on: 'rolled by itself'}), kind); }
  // Two levels of an item are not the same to a plan when what an essence gives starts between them, though no tier that rolls does.
  assert.deepEqual([[70, 71], [71, 72], [72, 73]].map(([a, b]) => page().context.askSameLevel({mods: [{tiers: [{ilvl: 5}], ess: [{lvl: 72}]}]}, a, b)), [true, false, true]);
  // A wand: "Is your ... a Fire Wand?"
  const E = priced({'Orb of Transmutation': 0.3, 'Orb of Augmentation': 0.3, 'Regal Orb': 1}), wand = baseNamed(E, 'Fire Wand'), C = craft(E, wand, {want: [lowest(E, modNamed(wand, MANA))], basePrice: 5, leftovers: true}), w = asker(E, C, answer(E, C, 0).plan), odd = await w.paste(itemText(wand, {rarity: 'normal', mods: []}, 82).replace('Volatile Wand', 'Unheard-of Wand'));
  assert.deepEqual(plain(w.V.askQuestion(odd, w.about)), {text: 'Is your “Unheard-of Wand” a “Fire Wand”?', labels: ['Yes', 'No']}); assert.match((await w.pick(odd, 0)).answer.step, /^Orb of Transmutation/); assert.equal((await w.pick(odd, 1)).answer.outside, 'unknown');
});

test('a plan that stops before the desecration says so, and knows the wanted modifier once it is there', async () => {
  const E = priced({'Orb of Transmutation': 0.3, 'Orb of Augmentation': 0.3, 'Regal Orb': 1, 'Exalted Orb': 1, 'Chaos Orb': 5}), ring = baseNamed(E, 'Ring'), life = modNamed(ring, LIFE), des = ring.mods.find(m => m.des && m.type === 'suffix'), other = ring.mods.find(m => m.des && m.type === 'suffix' && m !== des), C = craft(E, ring, {want: [E.flatten(life, 5), E.flatten(des, 0)], basePrice: 5, leftovers: true}), {plan} = answer(E, C, 0), p = asker(E, C, plan); assert.equal(plan.conditional, true);
  const on = (...mods) => itemText(ring, {rarity: 'rare', mods: mods.map(m => ({id: m.id, type: m.type, ti: m === life ? 3 : 0}))}, 82, prng(4)), show = async s => text(p.V.askHTML(await p.paste(s), p.about, true));
  assert.match(await show(on(life)), /^The part this plan covers is finished Every ordinary mod you want is on it\. What is left is your desecrated mod: this plan stops before it/); assert.match(await show(on(life, des)), /^Finished Your item has everything you asked for\./);
  assert.match(await show(on(life, other)), /^This plan stops before the desecration No reveal chance was typed for it, so it has no step for an item with a desecrated mod\./);
});

// Issue 43. A plan that stops before the bone was asked about the item without the wanted desecrated mod, and its step for that other item was shown: "Use Orb of Annulment, 100% removes
// Mana", where the orb takes the desecrated suffix half of the time. Now the plan says "finished" of such an item or nothing, and offers a new plan from the item as it is.
test('a plan that stops before the bone, and the wanted desecrated mod is on the item early: no step is told for an item without it, and nothing is called safe that is not', async () => {
  const E = priced({...MARKETS.LIVE_LIKE}), ring = baseNamed(E, 'Ring'), life = modNamed(ring, LIFE), mana = modNamed(ring, MANA), des = ring.mods.find(m => m.des && m.type === 'suffix' && /Cooldown Recovery Rate/.test(m.name)), V = E.context.V;
  const C = craft(E, ring, {keep: [{...E.flatten(life, 0), fractured: true}], remove: [E.flatten(mana, 0)], want: [E.flatten(des, 0)], rarity: 'rare'}), {plan} = answer(E, C, 0), p = asker(E, C, plan); assert.equal(plan.ok && plan.conditional, true);
  const mods = {life: {id: life.id, type: 'prefix', ti: 0, fractured: true}, mana: {id: mana.id, type: 'prefix', ti: 0}, des: {id: des.id, type: 'suffix', ti: 0, des: true}}, item = (...names) => ({rarity: 'rare', mods: names.map(n => E.sMod(ring.mods.find(m => m.id === mods[n].id), 0, mods[n]))});
  const on = (...names) => itemText(ring, {rarity: 'rare', mods: names.map(n => mods[n])}, 82, prng(4)), show = async s => text(V.askHTML(await p.paste(s), p.about, true)), annul = E.craftMenu(C).find(a => a.kind === 'annul' && a.side === 'any');
  // The item the plan was made for: one plain Annulment, and it can only take Mana.
  const start = await show(on('life', 'mana')); assert.match(start, /^Use Orb of Annulment /); assert.match(start, /Then: 100% removes \+# to maximum Mana/); assert.deepEqual(plain(E.craftOutcomes(C, item('life', 'mana'), annul).map(o => [o.removed.id, o.p])), [[mana.id, 1]]);
  // The same item with the wanted suffix on it already. By the rules that Annulment takes the suffix half of the time: the plan has no step for it.
  assert.deepEqual(plain(E.craftOutcomes(C, item('life', 'mana', 'des'), annul).map(o => [o.removed.id, o.p])).sort(), [[des.id, 0.5], [mana.id, 0.5]].sort());
  const early = await p.paste(on('life', 'mana', 'des')), said = text(V.askHTML(early, p.about, true)); assert.equal(early.answer.outside, 'had'); assert.equal(early.had.length, 1);
  assert.match(said, /^This plan has no step for your item Your item already has the desecrated mod you want, and something else is still to do\. This plan was made for an item without that mod, so its steps could take it off\./);
  assert.doesNotMatch(said, /Orb of Annulment|100%|removes/); assert.match(said, /Plan from this item You get a new plan for this item, for the same mods\./);
  // What was read is shown whole: the suffix is one of the player's own mods, and Mana is still on the item.
  assert.match(said, /Read from your item: Rare item\. Yours: [^.]*maximum Life[^.]*; [^.]*Cooldown Recovery Rate[^.]*\. Also on it: [^.]*maximum Mana/);
  // With Mana gone it is finished, and says so. The whole item is held against what an item can be: a fourth suffix is none.
  assert.match(await show(on('life', 'des')), /^Finished Your item has everything you asked for\. Stop here\./);
  const full = V.planStepFor(p.kept, {rarity: 'rare', mods: [{id: life.id, side: 'prefix', ti: 0, fractured: true}, ...ring.mods.filter(m => !m.des && !m.essOnly && !m.blood && !m.tree && m.type === 'suffix' && !m.groups.some(g => des.groups.includes(g))).filter((m, k, all) => all.findIndex(x => x.groups.some(g => m.groups.includes(g))) === k).slice(0, 3).map(m => ({id: m.id, side: 'suffix', ti: m.tiers.length - 1}))], had: [{id: des.id, side: 'suffix', ti: 0}]});
  assert.equal(full.outside, 'illegal');
  // No step of any plan that stops before the bone is ever told for an item that has the wanted desecrated mod on it: on random crafts, whatever else is on the item.
  const R = prng(43 + SHIFT); let asked = 0, done = 0;
  for (let n = 0; n < 60; n++) {
    const base = pick(R, Object.values(E.BASES).filter(b => !b.jewel && b.mods.some(m => m.des))), wanted = pick(R, base.mods.filter(m => m.des)), usable = base.mods.filter(m => !m.des && !m.essOnly && !m.blood && !m.tree && m.tiers.some(t => t.ilvl <= 82) && !m.groups.some(g => wanted.groups.includes(g)));
    const want = []; for (let k = 0; k < 20 && want.length < 2; k++) { const m = pick(R, usable); if (!want.some(x => x.id === m.id || x.groups.some(g => m.groups.includes(g)))) want.push(E.flatten(m, m.tiers.length - 1)); }
    const X = craft(E, base, {want: [...want, E.flatten(wanted, 0)], leftovers: R() < 0.5, basePrice: 5}), got = E.solvePlan(X, {maxMs: 0, levels: false}); if (!got.ok || !got.conditional) continue;
    const kept = V.planKeep(got), some = want.filter(() => R() < 0.6).map(t => ({id: t.id, side: t.type, ti: t.tierIdx})), had = [{id: wanted.id, side: wanted.type, ti: 0}];
    const answer = V.planStepFor(kept, {rarity: 'rare', mods: some, had}); asked++; if (answer.done) done++;
    assert.ok(answer.done || answer.outside, `${base.name}: a step was told for an item with the wanted desecrated mod on it: ${answer.step}`); assert.equal(!!answer.done, some.length === want.length || !!answer.done && E.solverDone(got.solution.M, E.solverPosition(got.solution.M, {rarity: 'rare', mods: some.map(x => E.sMod(base.mods.find(m => m.id === x.id), x.ti))})));
  }
  assert.ok(asked >= 30 && done >= 3, `${asked} items asked, ${done} finished`);
});

test('on the page: a paste into the box, or next to it, is answered; the item stays in the box, the next one takes its place, and no answer comes late', async () => {
  const x = CRAFTS['an Upgrading Forgemark'](), {plan} = answer(x.E, x.C, 0), {V, about, ask, tried} = asker(x.E, x.C, plan), ring = baseNamed(x.E, 'Ring'), mana = modNamed(ring, MANA), life = modNamed(ring, LIFE), heard = {}, focus = [];
  const item = (level, ...mods) => itemText(ring, {rarity: 'rare', mods}, level, prng(8)), start = item(30, {id: life.id, type: 'prefix', ti: 4}, {id: mana.id, type: 'prefix', ti: 8}), marked = item(30, {mark: 'upgrading', type: 'prefix'}, {id: mana.id, type: 'prefix', ti: 8});
  // The parts of the page that this code touches. An option is found by its button in the answer, like in a browser.
  const node = id => ({id, value: '', innerHTML: '', focus() { focus.push(id); }, scrollIntoView() {}, querySelector(sel) { return sel === '.askoption' && this.innerHTML.includes('askoption') ? {focus() { focus.push('first option'); }} : null; }, closest: sel => sel.split(',').includes(id === 'askitem' ? 'textarea' : id) ? {} : null});
  const nodes = {'#askitem': node('askitem'), '#askanswer': node('askanswer')}, listen = name => ({addEventListener(type, fn) { heard[`${name} ${type}`] = fn; }}), out = Object.assign(listen('out'), {style: {display: 'block'}});
  Object.assign(x.E.context, {$: sel => nodes[sel] || null, document: listen('page'), out, askFinish: source => focus.push(source)}); vm.runInContext(cut('let asked=null, askRun=0;', '// Plans from the pasted item'), x.E.context);
  const shown = more => { const view = {plan, about: {...about}, ask, ...more}; V.set(view, null); return view; }, settle = () => new Promise(done => setTimeout(done, 5)), says = () => text(nodes['#askanswer'].innerHTML);
  const paste = (text, target = nodes['#askitem']) => { let taken = false; heard['page paste']({target, clipboardData: {getData: () => text}, preventDefault() { taken = true; }}); return taken; };
  const click = async (cls, n) => { heard['out click']({target: {closest: sel => sel === cls ? {dataset: {n: String(n)}} : null}}); await settle(); };
  shown(); assert.equal(paste(start), true); await settle(); assert.match(says(), /^Use Sanguar Oil /); assert.equal(focus.pop(), 'askitem'); assert.equal(nodes['#askitem'].value, start.replace(/\r/g, '').trim());
  // Next to the box only an item is taken, and nothing that another field takes.
  assert.equal(paste(marked, node('body')), true); assert.equal(nodes['#askitem'].value, marked.replace(/\r/g, '').trim()); await settle(); assert.match(says(), /^One question first Which prefix /); assert.equal(focus.pop(), 'first option');
  await click('.askoption', 0); assert.match(says(), /^Reforge at the Reforging Bench/); assert.equal(focus.pop(), 'askitem');
  assert.equal(paste('hello', node('body')), false); assert.equal(paste(start, node('input')), false); assert.equal(paste('  '), false); assert.match(says(), /^Reforge/); assert.equal(paste('hello'), true); await settle(); assert.match(says(), /^That isn't an item/);
  // Dropped into the box, or typed there line by line: read once it is more than a line.
  nodes['#askitem'].value = 'Item Class: Rings'; heard['out input']({target: nodes['#askitem']}); await settle(); assert.match(says(), /^That isn't an item/); nodes['#askitem'].value = start; heard['out input']({target: nodes['#askitem']}); await settle(); assert.match(says(), /^Use Sanguar Oil /); assert.equal(nodes['#askitem'].value, start);
  // Dropped on the last item: it takes its place. Emptied by hand: no answer is left under it.
  heard['out drop']({target: nodes['#askitem'], dataTransfer: {getData: () => marked}, preventDefault() {}}); await settle(); assert.match(says(), /^One question first/); assert.equal(nodes['#askitem'].value, marked.replace(/\r/g, '').trim());
  nodes['#askitem'].value = ''; heard['out input']({target: nodes['#askitem']}); await settle(); assert.equal(says(), '');
  // The button for a new plan hands on the text as it was pasted. No plan is made by a paste.
  paste(item(82, {id: life.id, type: 'prefix', ti: 4})); await settle(); assert.match(says(), /^Your item is fine, but it needs its own plan/); focus.length = 0; await click('.askfinish'); assert.match(focus[0], /Item Level: 82/);
  // Two at once: the last one counts, even when the first is answered later. And nothing is shown of a plan that is gone.
  let slow; const view = shown({ask: items => items[0].mods.length === 2 && items[0].mods.some(m => m.mark) ? ask(items) : new Promise(done => { slow = async () => done(await ask(items)); })}); paste(start); paste(marked); await settle(); assert.match(says(), /^One question first/); await slow(); await settle(); assert.match(says(), /^One question first/);
  // A new item retires the previous answer immediately. Its late reply cannot repopulate a replacement plan.
  paste(start); await settle(); assert.equal(says(), ''); shown(); await slow(); await settle(); assert.equal(says(), ''); assert.ok(view);
  shown({ask: async () => { throw Error('the plan is gone'); }}); paste(start); await settle(); assert.match(says(), /^This plan is gone It can't be asked any more\. Generate it again\./);
  // Without a plan on the page a paste is left alone.
  V.set(null, null); assert.equal(paste(start), false); shown({about: null}); assert.equal(paste(start), false); shown(); out.style.display = 'none'; assert.equal(paste(start), false); assert.ok(tried.length > 0);
  // One "yes" about the bone holds for the plan.
  const y = CRAFTS['a step before the reveal'](), own = answer(y.E, y.C, 0).plan, p = asker(y.E, y.C, own), jewel = baseNamed(y.E, 'Sapphire'), mod = (id, more) => ({id, type: jewel.mods.find(m => m.id === id).type, ti: 0, ...more}), hidden = itemText(jewel, {rarity: 'rare', mods: [mod('5263', {fractured: true}), mod('7085'), {unrevealed: true, type: 'prefix'}]}, 75, prng(1));
  Object.assign(y.E.context, {$: sel => nodes[sel] || null, document: listen('page'), out}); out.style.display = 'block'; vm.runInContext(cut('let asked=null, askRun=0;', '// Plans from the pasted item'), y.E.context); p.V.set({plan: own, about: p.about, ask: p.ask}, null);
  paste(hidden); await settle(); assert.match(says(), /^One question first Did the unrevealed mod/); await click('.askoption', 1); assert.match(says(), /^Reveal the desecrated mod first/);      // ("No" is for that item only)
  paste(hidden); await settle(); assert.match(says(), /^One question first Did the unrevealed mod/); await click('.askoption', 0); assert.match(says(), /^Use Exalted Orb/); paste(hidden); await settle(); assert.match(says(), /^Use Exalted Orb/);
});

test('a plan with two kinds of bone for one side: the box asks which one the unrevealed mod is from where the plan does not say the same to both, and only there', async () => {
  // Deflection and Rarity can come from a Gnawed Rib; an Ancient Rib gives nothing below modifier level 40, and the plan takes it for Deflection alone on some items.
  const E = page(), boots = baseNamed(E, 'Boots (STR/DEX)'), mod = (start, ti) => E.flatten(boots.mods.find(m => !m.des && !m.essOnly && m.name.startsWith(start) && m.type === 'suffix'), ti), armour = E.flatten(boots.mods.find(m => /to Armour, \+.* to Evasion Rating/.test(m.tiers[0].val)), 1);
  setPrices(E, {...MARKETS.CHEAP_OMENS, 'Chaos Orb': 3, 'Orb of Annulment': 10, 'Omen of Light': 10, 'Omen of Abyssal Echoes': 1, 'Gnawed Rib': 4, 'Preserved Rib': 4, 'Ancient Rib': 2});
  const wants = [mod('Gain Deflection Rating', 1), mod('#% increased Rarity', 1), armour], C = craft(E, boots, {want: wants, level: 60, basePrice: 5, desChance: 0.3, leftovers: true}), {plan} = answer(E, C, 0), p = asker(E, C, plan); assert.equal(plan.ok, true);
  assert.deepEqual(plain(p.kept.boneNames).flat().sort().filter((n, i, all) => all.indexOf(n) === i), ['Ancient Rib', 'Gnawed Rib']);
  const paste = (...mods) => p.paste(itemText(boots, {rarity: 'rare', runes: [], mods: [...mods.map(m => ({id: m.id, type: m.type, ti: m.tierIdx})), {unrevealed: true, type: 'suffix'}]}, 60, prng(3)));
  const read = await paste(wants[0], armour), q = p.V.askQuestion(read, p.about); assert.equal(q.text, 'This plan uses more than one bone. Which one did the unrevealed mod come from?'); assert.deepEqual(plain(q.labels), ['Gnawed Rib', 'Ancient Rib', 'Another one']);
  const said = []; for (const i of [0, 1, 2]) said.push(await p.pick(read, i)); assert.ok(said.every(r => r.question === undefined)); assert.equal(said[2].answer.outside, 'reveal');
  const show = r => text(p.V.askHTML(r, p.about, true)).split('Read from your item')[0]; assert.notEqual(show(said[0]), show(said[1])); assert.match(text(p.V.askHTML(said[1], p.about, true)), /an unrevealed desecrated suffix, from this plan's bone \(Ancient Rib\)/);
  // The same to both: the old question, with one "yes".
  let same = 0; for (const mods of [[], [wants[0]], [wants[1]], [armour], [wants[1], armour]]) { const r = await paste(...mods); if (r.question == null) continue; const {labels} = p.V.askQuestion(r, p.about); if (labels.length > 2) continue; assert.deepEqual(plain(labels), ['Yes', 'No, from another one']); same++; } assert.ok(same > 0);
});
