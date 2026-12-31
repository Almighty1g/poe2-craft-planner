'use strict';
// Which item level a craft needs (issue 48). Three places say it: the hint under the picks (index.html, picksLevel), the plan ("get a base of item level N or higher",
// neededItemLevel), and the paste box ("this item's level is too low", plan-ask.js with solverLevelNeeds). All three have to agree with the search itself: a player buys a base by
// the first two, and keeps or drops an item by the third.
//   A. A desecrated mod that is still to be added was left out: a plan for a level 65 mod said "item level 54 or higher", and the paste box took a level 54 base.
//   B. A value that a worse tier has with the quality of the plan's catalysts was held to the tier that has it by itself: a level 38 ring that the search finishes was called too low.
const test = require('node:test'), assert = require('node:assert/strict');
const {text, page, inPage, priced, baseNamed, modNamed, craft} = require('./support/page-kit.cjs');
const {MARKETS} = require('./support/markets.cjs'), {prng, pick, randomCraft} = require('./support/random-crafts.cjs'), {itemText} = require('./support/item-text.cjs'), {asker} = require('./support/paste-along.cjs');

const SHIFT = Number(process.env.POE2_CHECK_SEED || 0) * 1000003, LIFE = '+# to maximum Life';
// The hint under the picks, by the page's own function: what is ticked (picks), on which base, with which settings.
function hint(E, base, picks, {level = 82, kind = null, atLeast = null, essences = true} = {}) {
  const X = E.context, id = Object.keys(E.BASES).find(k => E.BASES[k] === base);
  const picksLevel = inPage(E, 'function picksLevel(', 'const levelWords=', 'picksLevel', {mode: 'custom', baseSel: {value: id}, selected: () => picks, kindNow: () => kind ? X.baseType(base, kind) : null, $: sel => ({'#ilvl': {value: String(level)}})[sel],
    wantsDesecrated: list => list.some(m => m.des), goalOptions: (count, des) => ({leftovers: true, atLeast: atLeast != null && atLeast < count + (des ? 1 : 0) ? atLeast : null, desChance: null, essencesBelowLevel: essences})});
  return picksLevel();
}
// A pasted item of some level, into the box under a plan: what the box says first.
const pasted = async (p, base, level, mods = [], more = {}) => { const read = await p.paste(itemText(base, {rarity: mods.length ? 'rare' : 'normal', mods, ...more}, level, prng(3))); return read.problem ? read.title : read.answer.done ? 'Finished' : read.answer.outside ? 'no step' : 'a step'; };

test('A. a desecrated mod that is still to be added needs the level of its tier: the hint, the plan and the paste box say 65, and the search takes 65 and refuses 64', async () => {
  const E = priced({...MARKETS.LIVE_LIKE, 'Preserved Collarbone': 30, 'Omen of Sinistral Necromancy': 10, 'Omen of Light': 20}), ring = baseNamed(E, 'Ring'), life = E.flatten(modNamed(ring, LIFE), 0), des = E.flatten(ring.mods.find(m => m.id === '5841'), 0), V = E.context.V; assert.equal(des.des, true); assert.equal(des.ilvl, 65); assert.equal(life.ilvl, 54);
  const at = (level, more) => craft(E, ring, {want: [life, des], level, leftovers: true, basePrice: 5, desChance: 0.3, ...more});
  for (const level of [54, 64, 65, 82]) {
    const plan = E.solvePlan(at(level), {maxMs: 0}); assert.equal(plan.ok, level >= 65, `item level ${level}: ${plan.reason} ${plan.detail}`);
    if (plan.ok) assert.deepEqual([plan.neededLevel.level, [...plan.neededLevel.names], plan.neededLevel.plannedFor], [65, [des.name], level]); else assert.deepEqual([plan.reason, plan.detail], ['impossible-goal', 'desecrated_target_above_item_level']);
    // The hint under the picks, whatever level is typed: 65, for the desecrated mod.
    const need = hint(E, ring, [life, des], {level}); assert.deepEqual([need.level, [...need.names]], [65, [des.name]], `the hint at item level ${level}`);
  }
  // The plan for level 82, and items of other levels pasted under it: a base of 54 or 64 can never get that mod.
  const C = at(82), view = V.planForPage(C, {trials: 0}), p = asker(E, C, view.plan); assert.equal(p.about.needs, 65);
  assert.match(text(V.planViewHTML(view, {basePrice: 5})), /Item level: get a base of item level 65 or higher\. “[^”]*Attack Damage while on Low Life” needs it\. This plan is for item level 82\./);
  for (const [level, said] of [[54, "This item's level is too low"], [64, "This item's level is too low"], [65, 'Your item is fine, but it needs its own plan'], [82, 'a step'], [86, 'a step']]) assert.equal(await pasted(p, ring, level), said, `a white ring of item level ${level}`);
  const low = await p.paste(itemText(ring, {rarity: 'normal', mods: []}, 54)); assert.equal(low.problem, "At least one mod you want needs item level 65. This item has 54, so it can't get there. Use one of item level 65 or higher."); assert.equal(low.offer, false);
  // Without a typed chance the plan stops before the bone. The mod still has to be able to come: the level is the same, and a base below it gets no plan.
  const none = at(82, {desChance: undefined}), open = E.solvePlan(none, {maxMs: 0}); assert.equal(open.ok && open.conditional, true); assert.equal(open.neededLevel.level, 65); assert.equal(asker(E, none, open).about.needs, 65);
  const short = E.solvePlan(at(54, {desChance: undefined}), {maxMs: 0}); assert.deepEqual([short.ok, short.reason, short.detail], [false, 'impossible-goal', 'desecrated_target_above_item_level']);
  // One that is on the item already and stays needs no level: it is there.
  const kept = craft(E, ring, {keep: [des], want: [E.flatten(modNamed(ring, LIFE), 7)], level: 30, rarity: 'rare', leftovers: true, startPrice: 5}); assert.equal(E.context.neededItemLevel(kept), null);
});

test('B. a value that a worse tier has with the quality of the catalysts: the level is that tier\'s where the catalysts are a step, and the tier\'s that has it by itself where they are not', async () => {
  const ringOf = E => baseNamed(E, 'Ring'), tiers = ringOf(page()).mods.find(m => m.name === LIFE && !m.des).tiers, levelOf = from => tiers.find(t => new RegExp(`^\\+${from}–`).test(t.val)).ilvl;
  // Life of 80 to 99 has "96 or more" with 20% quality, and Life of 100 to 119 has it by itself. Life of 100 to 119 has "120 or more" with the quality, 120 to 139 by itself.
  for (const [value, loose, strict] of [[96, levelOf(80), levelOf(100)], [120, levelOf(100), levelOf(120)]]) {
    assert.ok(loose < strict, `${value}: ${loose} and ${strict}`);
    for (const catalysts of [true, false]) {
      const E = priced({...MARKETS.LIVE_LIKE, ...(catalysts ? {'Flesh Catalyst': 1} : {})}), ring = ringOf(E), life = modNamed(ring, LIFE), V = E.context.V, need = catalysts ? loose : strict;
      const at = (level, more) => craft(E, ring, {want: [E.wantValue(life, value)], level, leftovers: true, basePrice: 5, essencesBelowLevel: false, ...more});
      for (const level of [loose - 1, loose, strict - 1, strict, 82]) {
        const plan = E.solvePlan(at(level), {maxMs: 0}), what = `+${value}, item level ${level}, ${catalysts ? 'with' : 'without'} a price for the catalysts`; assert.equal(plan.ok, level >= need, `${what}: ${plan.reason} ${plan.detail}`);
        // No plan names a level above its own, and every plan names the same one.
        if (plan.ok) assert.deepEqual([plan.neededLevel.level, plan.neededLevel.plannedFor], [need, level], what);
        assert.equal(hint(E, ring, [E.wantValue(life, value)], {level, essences: false}).level, need, `the hint: ${what}`);
      }
      // The plan for level 82, and a Rare ring of the worse tier's level with that tier and the quality on it.
      const C = at(82), view = V.planForPage(C, {trials: 0}), p = asker(E, C, view.plan), worse = tiers.findIndex(t => t.ilvl === loose), ringWith = level => pasted(p, ring, level, [{id: life.id, type: 'prefix', ti: worse}], {quality: {tag: 'life', pct: 20}});
      assert.equal(p.about.needs, need, `the paste box: +${value}`); assert.equal(await ringWith(loose), catalysts ? 'Your item is fine, but it needs its own plan' : "This item's level is too low"); assert.equal(await ringWith(loose - 1), "This item's level is too low");
      if (catalysts) { const own = at(loose), mine = asker(E, own, E.solvePlan(own, {maxMs: 0})); assert.equal(await pasted(mine, ring, loose, [{id: life.id, type: 'prefix', ti: worse}], {quality: {tag: 'life', pct: 20}}), 'Finished', 'the plan for that level takes the ring as finished'); }
    }
  }
  // With essences allowed above the item's level an essence gives Life on any item: no level is too low then, and the box says so of none.
  const E = priced({...MARKETS.LIVE_LIKE, 'Flesh Catalyst': 1}), ring = ringOf(E), C = craft(E, ring, {want: [E.wantValue(modNamed(ring, LIFE), 96)], leftovers: true, basePrice: 5}), plan = E.solvePlan(C, {maxMs: 0}), p = asker(E, C, plan);
  assert.equal(plan.neededLevel.level, levelOf(80), 'to roll it, the worse tier\'s level'); assert.equal(p.about.needs, 0); assert.equal(await pasted(p, ring, 12), 'Your item is fine, but it needs its own plan');
});

test('on random crafts: an item is called too low exactly where the search refuses the craft at that level, and no plan names a level below it', () => {
  const E = priced({...MARKETS.LIVE_LIKE, 'Flesh Catalyst': 0.05, 'Neural Catalyst': 0.05, 'Sanguar Oil': 2, 'Sanguar Resin': 2, 'Sanguar Thread': 2}), X = E.context, takes = C => !X.solverApart(() => X.solverRefused(C, {})).no;
  let crafts = 0, asked = 0, needy = 0, lifted = 0, valued = 0, boned = 0;
  for (let seed = 1; seed <= 300; seed++) {
    const made = randomCraft(E, seed * 7919 + 13 + SHIFT), base = E.BASES[made.baseId], R = prng(seed * 31 + 7 + SHIFT), flat = ({id, tier, fractured, crafted}) => Object.assign(E.flatten(base.mods.find(m => m.id === id), tier), fractured ? {fractured: true} : {}, crafted ? {crafted: true} : {});
    const opts = {extraSuffix: made.extraSuffix, ...(R() < 0.5 ? {leftovers: true} : {}), ...(R() < 0.3 ? {atLeast: 1 + Math.floor(R() * 2)} : {}), ...(R() < 0.35 ? {desChance: 0.2} : {}), ...(R() < 0.3 ? {essencesBelowLevel: false} : {})};
    let targets = made.targets.map(flat); if (R() < 0.3) targets = targets.map(t => { const raw = base.mods.find(m => m.id === t.id && !m.des); if (!raw || !E.valueAskable(raw) || t.des) return t; const f = E.tierFloor(raw, t.tierIdx); return E.wantValue(raw, R() < 0.5 ? f : Math.floor(f * 1.15)); });
    const at = level => { try { return Object.assign(E.planContext(base, made.keepers.map(flat), made.junk.map(flat), targets, level, made.rarity, made.mode, opts), {league: made.league}); } catch (e) { return null; } };
    const C = at(82); if (!C) continue; crafts++;
    const need = X.solverLevelNeeds(C, {}), soft = X.neededItemLevel(C), said = level => need ? level >= need.level || need.below.some(([from, to]) => level >= from && level <= to) : takes(at(100));
    if (need) { needy++; if (need.below.length) lifted++; if (targets.some(t => t.minValue != null)) valued++; if (targets.some(t => t.des)) boned++; }
    // The level that a plan names is never below the one from which the search takes the craft.
    if (need) assert.ok(soft && soft.level >= need.level, `seed ${seed}, ${base.name}: the plan would say ${soft && soft.level}, the search needs ${need.level}`);
    // The craft made anew for each level, and asked as the search asks: the same answer as the page gives for an item of that level.
    for (const level of [1, 12, 30, 35, 36, 44, 50, 54, 64, 65, 70, 75, 82, 86, 100]) { const real = at(level); if (!real) continue; asked++; assert.equal(said(level), takes(real), `seed ${seed}, ${base.name}, item level ${level}: ${JSON.stringify(need)}`); }
  }
  assert.ok(crafts > 200 && asked > 3000 && needy > 100 && lifted > 5 && valued > 10 && boned > 5, JSON.stringify({crafts, asked, needy, lifted, valued, boned}));
});

test('no plan names an item level above the one it was made for, unless only an essence gets it there, and then it says so', () => {
  const E = priced({...MARKETS.LIVE_LIKE, 'Flesh Catalyst': 0.05, 'Neural Catalyst': 0.05}), X = E.context; let plans = 0, above = 0;
  for (let seed = 1; seed <= 90 && plans < 40; seed++) {
    const made = randomCraft(E, seed * 104729 + 5 + SHIFT), base = E.BASES[made.baseId]; if (made.rarity !== 'normal' || base.jewel) continue;
    const targets = made.targets.filter(t => !t.des).slice(0, 2).map(({id, tier}) => E.flatten(base.mods.find(m => m.id === id), tier)); if (!targets.length) continue;
    const C = craft(E, base, {want: targets, level: made.itemLvl, leftovers: true, basePrice: 5}), plan = E.solvePlan(C, {maxMs: 0, maxStates: 4000, levels: false}); if (!plan.ok) continue; plans++;
    const need = X.solverLevelNeeds(C, {}); assert.ok(!need || made.itemLvl >= need.level || need.below.some(([from, to]) => made.itemLvl >= from && made.itemLvl <= to), `seed ${seed}: a plan for item level ${made.itemLvl}, and the search needs ${JSON.stringify(need)}`);
    if (plan.neededLevel && plan.neededLevel.level > made.itemLvl) { above++; assert.ok(plan.steps.some(s => (s.unconfirmed || []).includes('essence_level') || (s.unconfirmed || []).includes('upgrade_level')) || plan.caveats.some(c => /an essence gives its modifier on an item whose level is below/.test(c) || /Upgrading Forgemark/.test(c)), `seed ${seed}: the plan names item level ${plan.neededLevel.level} for a craft at ${made.itemLvl}, and no step says why it works below that`); }
  }
  assert.ok(plans >= 20, `${plans} plans, ${above} of them name a higher level`);
});
