#!/usr/bin/env node
'use strict';
// Worked examples for docs/review/remaining-mechanics.md. Each prints the items, the raw numbers a reader needs to
// work the cost out by hand, that sum, the solver's number and the same plan played out.
//
//   node docs/review/reproduce-remaining-mechanics.cjs                 every example
//   node docs/review/reproduce-remaining-mechanics.cjs essence-level   one of them
//
// No dependencies, no network, no file writes. All prices are typed here (Exalted Orbs). A tool that is not named has no
// price and is left out of the plan, except ten orbs of the planner's old built-in table (the Orb of Annulment at 220,
// the Fracturing Orb at 20, the Chaos Orb at 0.6 and others); an example that they could change names their price.
const path = require('node:path');
const {createEngine} = require(path.resolve(__dirname, '../../engine.cjs'));

function engine(prices) {
  const E = createEngine(), byName = {'Exalted Orb': 1, ...prices}, meta = Object.fromEntries(Object.keys(prices).map(n => [n, {source: 'manual', ts: 0}]));
  Object.assign(E.PRICES, {loaded: true, byName, meta, rates: {}, display: 'exalted'});
  return E;
}
const baseNamed = (E, name) => Object.values(E.BASES).find(b => b.name === name);
const modNamed = (base, name) => base.mods.find(m => m.name === name && !m.des);
const context = (E, base, {keep = [], remove = [], want = [], level = 82, rarity = 'normal', ...opts}) =>
  Object.assign(E.planContext(base, keep, remove, want, level, rarity, rarity === 'normal' ? 'custom' : 'finish', opts), {league: 'challenge'});
const say = (...lines) => lines.forEach(l => console.log(l));
const ex = x => `${Number(x.toFixed(4))} ex`;
// Results that read the same (the new modifier's level makes the difference, or its group) as one, with their chances together.
function together(results) {
  const by = new Map(); for (const r of results || []) by.set(r.what, (by.get(r.what) || 0) + r.chance);
  return [...by].map(([what, chance]) => ({what, chance}));
}
// The plan, item by item, then the solver's number, the hand-worked one, and the plan played out.
function show(E, C, plan, byHand, trials = 20000) {
  for (const s of plan.steps) say(`   ${s.item}` + (s.done ? '   [finished]' : `\n      -> ${s.step}, ${ex(s.price)}${s.unconfirmed ? '   (not confirmed: ' + s.unconfirmed.join(', ') + ')' : ''}`), ...together(s.results).map(r => `         ${(100 * r.chance).toFixed(4)} %  ${r.what}`));
  const sim = E.solverSimulate(C, plan.solution, trials, 12345, {});
  say(`   by hand     ${ex(byHand)}`, `   solver      ${ex(plan.expected)}`, `   played out  ${ex(sim.mean)} on average over ${sim.completed} of ${sim.trials} crafts (standard error ${sim.standardError.toFixed(4)})`);
  if (Math.abs(plan.expected - byHand) > 1e-6) { say('   DIFFERENT'); process.exitCode = 1; }
}

const EXAMPLES = {
  'essence-level'() {
    // A ring of item level 30 that wants Life at its third tier (level 38). Other modifiers may stay.
    const orb = 0.23, base = 5, essence = 9.1, E = engine({'Orb of Transmutation': orb, 'Essence of the Body': essence}), ring = baseNamed(E, 'Ring'), life = modNamed(ring, '+# to maximum Life');
    const C = context(E, ring, {want: [E.flatten(life, 2)], level: 30, basePrice: base, leftovers: true});
    const weight = m => m.tiers.filter(t => t.ilvl <= 30).reduce((n, t) => n + t.weight, 0), all = ring.mods.filter(m => !m.des).reduce((n, m) => n + weight(m), 0), p = weight(life) / all;
    say('Essence below its modifier\'s level: a ring of item level 30, Life T3 (modifier level 38) wanted, others may stay.',
      `   Weight of the Life tiers that roll at level 30: ${weight(life)} of ${all} in all, so a Transmutation gives a Life modifier with p = ${p.toFixed(6)}.`,
      '   Such a ring is started over (its Life tier is too low and keeps the essence out); any other ring takes the essence.',
      `   cost = (orb + p x fresh ring) / (1 - p) + essence = (${orb} + ${p.toFixed(6)} x ${base}) / ${(1 - p).toFixed(6)} + ${essence}`);
    show(E, C, E.solvePlan(C), (orb + p * base) / (1 - p) + essence);
    const kept = context(E, ring, {want: [E.flatten(life, 2)], level: 30, basePrice: base, leftovers: true, essencesBelowLevel: false}), none = E.solvePlan(kept);
    say(`   With essencesBelowLevel: false: ${none.ok ? 'a plan' : `no plan (${none.reason}, ${none.detail})`}.`);
  },
  'essence-grades'() {
    // An amulet that wants Life at its fifth tier: the plain essence gives T4, the Greater one T3.
    const orb = 0.23, base = 5, plain = 9.1, greater = 0.43, E = engine({'Orb of Transmutation': orb, 'Essence of the Body': plain, 'Greater Essence of the Body': greater}), amulet = baseNamed(E, 'Amulet'), life = modNamed(amulet, '+# to maximum Life');
    const C = context(E, amulet, {want: [E.flatten(life, 4)], basePrice: base, leftovers: true});
    const weight = (m, test = () => true) => m.tiers.filter((t, i) => t.ilvl <= 82 && test(i)).reduce((n, t) => n + t.weight, 0), all = amulet.mods.filter(m => !m.des).reduce((n, m) => n + weight(m), 0);
    const hit = weight(life, i => i <= 4) / all, low = weight(life, i => i > 4) / all;
    say('Which grade of an essence: an amulet of item level 82, Life T5 or better wanted, others may stay.',
      `   A Transmutation gives Life T5 or better with h = ${hit.toFixed(6)} (finished), a lower Life tier with l = ${low.toFixed(6)} (started over), else the essence.`,
      `   cost V = orb + l x (fresh amulet + V) + (1 - h - l) x essence, so V = (${orb} + l x ${base} + (1 - h - l) x ${greater}) / (1 - l)`);
    show(E, C, E.solvePlan(C), (orb + low * base + (1 - hit - low) * greater) / (1 - low));
  },
  'emotion-order'() {
    // A Rare Ruby with two prefixes to keep and one suffix that may stay or go; it wants Life Regeneration, a suffix.
    const orb = 1, price = 20.33, E = engine({'Liquid Disgust': price}), ruby = baseNamed(E, 'Ruby'), want = modNamed(ruby, '#% increased Life Regeneration rate'), taken = new Set(want.groups);
    const pick = (side, n) => ruby.mods.filter(m => !m.des && !m.essOnly && m.type === side && !m.groups.some(g => taken.has(g)) && (m.groups.forEach(g => taken.add(g)), true)).slice(0, n);
    const prefixes = pick('prefix', 2), [other] = pick('suffix', 1), flat = (m, more) => Object.assign(E.flatten(m, 0), more || {});
    const C = context(E, ruby, {keep: prefixes.map(m => flat(m)).concat([flat(other, {must: false})]), want: [flat(want, {must: true})], rarity: 'rare', leftovers: true, atLeast: 3});
    const on = new Set([...prefixes, other].flatMap(m => m.groups)), pool = ruby.mods.filter(m => !m.des && !m.essOnly && m.type === 'suffix' && !m.groups.some(g => on.has(g))), h = 1 / pool.length;
    say('A Liquid Emotion on a jewel, and why something comes before it: a Rare Ruby with two prefixes to keep, one other suffix, Life Regeneration (a suffix) wanted.',
      `   Liquid Disgust at once takes any of the three modifiers: a kept prefix two times in three.`,
      `   An Exalted Orb first can only land on the suffix side. It gives one of ${pool.length} suffixes, all of the same weight here, so the wanted one with h = 1/${pool.length} (finished).`,
      '   Otherwise the suffix side is full, the emotion can only take a suffix, and the jewel is finished for certain.',
      `   cost = orb + (1 - h) x emotion = ${orb} + ${(1 - h).toFixed(6)} x ${price}`);
    const plan = E.solvePlan(C); show(E, C, plan, orb + (1 - h) * price);
  },
  'upgrade-mark'() {
    // A Rare ring of item level 30 with Life of the fifth tier (level 24) and a Mana to remove; it wants Life of the
    // fourth tier (level 33) and any Cold Resistance, and nothing else on the finished ring.
    const oil = 5, chaos = 1, again = 20, E = engine({'Sanguar Oil': oil, 'Chaos Orb': chaos}), ring = baseNamed(E, 'Ring'), life = modNamed(ring, '+# to maximum Life'), mana = modNamed(ring, '+# to maximum Mana'), cold = modNamed(ring, '+#% to Cold Resistance');
    const C = context(E, ring, {remove: [E.flatten(life, 4), E.flatten(mana, 8)], want: [E.flatten(life, 3), E.flatten(cold, 7)], level: 30, rarity: 'rare', leftovers: false, startPrice: again});
    const weight = m => m.tiers.filter(t => t.ilvl <= 30).reduce((n, t) => n + t.weight, 0), all = ring.mods.filter(m => !m.des && m !== life).reduce((n, m) => n + weight(m), 0), p = weight(cold) / all;
    say('An Upgrading Forgemark: a Rare ring of item level 30 with Life T5 (modifier level 24) and a Mana modifier. Wanted: Life T4 (level 33, which cannot roll here), any Cold Resistance, nothing else.',
      '   Sanguar Oil on Life and the Reforge: Life T4, fractured. From then on a Chaos Orb can only take the other modifier.',
      `   After it took that one the ring has only Life on it, whatever the other one was, so each orb draws from the same pool: Cold Resistance weighs ${weight(cold)} of ${all}, p = ${p.toFixed(6)}.`,
      `   cost = oil + chaos / p = ${oil} + ${chaos} x ${1 / p}`);
    const plan = E.solvePlan(C); show(E, C, plan, oil + chaos / p);
    const at = plan.solution.start, other = E.solverFollow(plan.solution, (item, steps, id) => id === at ? steps.find(x => x.step.kind === 'chaos') : steps.find(x => x.act === plan.solution.choice[id]));
    say(`   With one Chaos Orb before the mark, and then the same plan: ${ex(other.expected)} (the orb takes Life one time in two, and the ring is bought again for ${again} ex).`);
  },
  'abyss-mark'() {
    // A Rare ring with two prefixes to keep, a prefix slot open and three suffixes that may stay or go; it is after a
    // desecrated suffix, with a typed chance of 0.3 that one reveal offers it.
    const orb = 1, essence = 11.56, omen = 69.25, bone = 77.13, again = 50, q = 0.3;
    const E = engine({'Essence of the Abyss': essence, 'Omen of Dextral Crystallisation': omen, 'Preserved Collarbone': bone, 'Omen of Dextral Necromancy': 46.43, 'Chaos Orb': 12.1, 'Orb of Annulment': 123.9, 'Fracturing Orb': 5000}), ring = baseNamed(E, 'Ring');
    const des = ring.mods.find(m => m.des && m.type === 'suffix' && !m.faction && !ring.mods.some(x => !x.des && x.groups.some(g => m.groups.includes(g)))), taken = new Set(des.groups);
    const pick = (side, n) => ring.mods.filter(m => !m.des && !m.essOnly && m.type === side && !m.groups.some(g => taken.has(g)) && (m.groups.forEach(g => taken.add(g)), true)).slice(0, n), low = (m, must) => Object.assign(E.flatten(m, m.tiers.length - 1), {must});
    const C = context(E, ring, {keep: [...pick('prefix', 2).map(m => low(m, true)), ...pick('suffix', 3).map(m => low(m, false))], want: [Object.assign(E.flatten(des, 0), {must: true})], rarity: 'rare', leftovers: true, atLeast: 3, desChance: q, startPrice: again});
    const tries = orb + essence + omen + bone;
    say('Essence of the Abyss: a Rare ring with two prefixes to keep, a prefix slot open, three suffixes that may stay or go. Wanted: a desecrated suffix; one reveal offers it with the typed chance 0.3.',
      '   The suffix side is full, so a bone with its Necromancy omen has no slot there.',
      '   The essence with Omen of Dextral Crystallisation takes a suffix. The Mark then comes on either side, 50 to 50, while a prefix slot is open.',
      '   So the Exalted Orb comes first: it can only add a prefix. With that side full the Mark is a suffix for certain, and the bone turns it into the desecrated suffix.',
      `   One round: ${orb} + ${essence} + ${omen} + ${bone} = ${ex(tries)}. A miss (0.7) buys the ring again for ${again} ex: V = round + 0.7 x (${again} + V) = (${ex(tries)} + ${0.7 * again}) / 0.3`);
    const plan = E.solvePlan(C); show(E, C, plan, (tries + (1 - q) * again) / q);
    const at = plan.solution.start, atOnce = E.solverFollow(plan.solution, (item, steps, id) => id === at ? steps.find(x => x.step.abyss && x.step.side === 'suffix') : steps.find(x => x.act === plan.solution.choice[id]));
    say(`   With the essence at once on every such ring, and then the same plan: ${ex(atOnce.expected)}.`);
  },
  'rune-last'() {
    // Rare gloves with Fire and Cold Resistance to keep, Lightning Resistance and Strength wanted at any tier: four suffixes.
    const omen = 0.01, orb = 1 + omen, rune = 174 + 0.89, again = 20, E = engine({'Omen of Dextral Exaltation': omen, "Serle's Triumph": 174, "Artificer's Orb": 0.89, 'Greater Exalted Orb': 5000, 'Perfect Exalted Orb': 5000, 'Chaos Orb': 5000, 'Orb of Annulment': 5000, 'Fracturing Orb': 5000}), gloves = baseNamed(E, 'Gloves (STR)');
    const [fire, cold, storm, might] = ['+#% to Fire Resistance', '+#% to Cold Resistance', '+#% to Lightning Resistance', '+# to Strength'].map(n => modNamed(gloves, n)), low = m => E.flatten(m, m.tiers.length - 1);
    const C = context(E, gloves, {keep: [fire, cold].map(low), want: [storm, might].map(low), rarity: 'rare', leftovers: true, startPrice: again});
    const of = m => m.tiers.filter(t => t.ilvl <= 82).reduce((n, t) => n + t.weight, 0), beside = on => { const taken = new Set(on.flatMap(m => m.groups)); return gloves.mods.filter(m => !m.des && !m.essOnly && m.type === 'suffix' && !m.groups.some(g => taken.has(g))).reduce((n, m) => n + of(m), 0); };
    const W = beside([fire, cold]), a = (of(storm) + of(might)) / W, done = of(storm) / W * of(might) / beside([fire, cold, storm]) + of(might) / W * of(storm) / beside([fire, cold, might]);
    say('A rune as a step: Rare gloves with Fire and Cold Resistance to keep, Lightning Resistance and Strength wanted at any tier. That is a fourth suffix, so the gloves need Serle\'s Triumph.',
      `   An Exalted Orb with its suffix omen (${orb} ex) fills the third suffix slot: Lightning weighs ${of(storm)}, Strength ${of(might)}, of ${W}: one of the two with a = ${a.toFixed(6)}.`,
      `   Only then the rune and its socket (${rune} ex), and a second orb for the one that is missing: Strength beside Lightning ${of(might)} of ${beside([fire, cold, storm])}, Lightning beside Strength ${of(storm)} of ${beside([fire, cold, might])}.`,
      `   Both hit with d = ${done.toFixed(6)}. Any miss buys the gloves again for ${again} ex, and a rune that is in the old ones stays there.`,
      `   V = orb + a x (rune + orb) + (1 - d) x (${again} + V), so V = (${orb} + ${a.toFixed(6)} x ${(rune + orb).toFixed(2)} + ${(1 - done).toFixed(6)} x ${again}) / ${done.toFixed(6)}`);
    const plan = E.solvePlan(C); show(E, C, plan, (orb + a * (rune + orb) + (1 - done) * again) / done, 5000);
    say(`   Runes used per finished pair of gloves: ${plan.expectedCounts["Serle's Triumph"].toFixed(3)} (a / d). With the rune before the first orb, and the gloves given up on every miss as here, it would be 1 / d = ${(1 / done).toFixed(3)}, and the cost ${ex((rune + orb + a * orb + (1 - done) * again) / done)}.`);
  },
  'whittling'() {
    // A full Rare ring: three prefixes and two suffixes of the highest modifier levels, to keep, and a Lightning Resistance
    // of level 13. Cold Resistance T3 or better wanted. (The orb is dear here so that a gamble without the omen never pays,
    // which keeps the sum short.)
    const omen = 1161.5, orb = 2000, again = 5000, E = engine({'Omen of Whittling': omen, 'Chaos Orb': orb, 'Orb of Annulment': 5000, 'Fracturing Orb': 5000, 'Greater Exalted Orb': 5000, 'Perfect Exalted Orb': 5000}), ring = baseNamed(E, 'Ring');
    const cold = modNamed(ring, '+#% to Cold Resistance'), storm = modNamed(ring, '+#% to Lightning Resistance'), taken = new Set([...cold.groups, ...storm.groups]), top = m => m.tiers[0].ilvl;
    const best = (side, n) => ring.mods.filter(m => !m.des && !m.essOnly && m.type === side && top(m) <= 82 && !m.groups.some(g => taken.has(g))).sort((a, b) => top(b) - top(a)).filter(m => !m.groups.some(g => taken.has(g)) && (m.groups.forEach(g => taken.add(g)), true)).slice(0, n), kept = [...best('prefix', 3), ...best('suffix', 2)];
    const C = context(E, ring, {keep: kept.map(m => E.flatten(m, 0)), remove: [E.flatten(storm, 6)], want: [E.flatten(cold, 2)], rarity: 'rare', leftovers: true, startPrice: again});
    const line = Math.min(...kept.map(top)), held = new Set(kept.flatMap(m => m.groups)), pool = ring.mods.filter(m => !m.des && !m.essOnly && m.type === 'suffix' && !m.groups.some(g => held.has(g))), sum = (m, ok) => m.tiers.filter((t, i) => t.ilvl <= 82 && ok(t, i)).reduce((n, t) => n + t.weight, 0);
    const W = pool.reduce((n, m) => n + sum(m, () => true), 0), hit = sum(cold, (t, i) => i <= 2), high = pool.reduce((n, m) => n + sum(m, (t, i) => t.ilvl >= line && !(m === cold && i <= 2)), 0), p = hit / W, h = high / W, w = omen + orb;
    say(`Omen of Whittling: a full Rare ring with five modifiers to keep, all of modifier level ${line} or higher, and a Lightning Resistance of level ${storm.tiers[6].ilvl}. Wanted: Cold Resistance T3 or better (level ${cold.tiers[2].ilvl}).`,
      '   A Chaos Orb alone takes a kept modifier five times in six. With the omen it takes the one with the lowest level: the Lightning Resistance.',
      `   The prefixes are full, so the new modifier is a suffix: weight ${W}. Cold Resistance T3 or better weighs ${hit}: p = ${p.toFixed(6)}.`,
      `   Modifiers of level ${line} or higher weigh ${high}: h = ${h.toFixed(6)}. The omen might take a kept one then, so the ring is bought again for ${again} ex.`,
      `   Any other has a lower level than the kept ones, and the next orb takes it. V = w + (1 - p - h) V + h (${again} + V), so V = (${omen} + ${orb} + h x ${again}) / p`);
    const plan = E.solvePlan(C); show(E, C, plan, (w + h * again) / p, 5000);
    say(`   Without the omen: ${ex(E.solvePlan(C, {levels: false}).expected)}. The lower limit worked out first: however the omen is used, no plan costs less than ${ex(plan.whittling.atBest)}.`);
  },
  'one-entry'() {
    // A Rare wand with one suffix that may stay, and +2 to Level of all Spell Skills wanted: a modifier that rolls (T2, modifier level 35) and that Perfect Essence of Sorcery gives (level 72).
    const orb = 1, essence = 60, again = 20, prices = {'Exalted Orb': orb, 'Perfect Essence of Sorcery': essence, 'Orb of Annulment': undefined}, make = more => { const E = engine({...prices, ...more}), wand = baseNamed(E, 'Wand'), spells = modNamed(wand, '+# to Level of all Spell Skills'), other = wand.mods.find(m => m.type === 'suffix' && !m.des && !m.essOnly);
      return {E, wand, spells, C: context(E, wand, {remove: [], keep: [Object.assign(E.flatten(other, other.tiers.length - 1), {must: false})], want: [Object.assign(E.flatten(spells, 1), {must: true})], rarity: 'rare', leftovers: true, startPrice: again, atLeast: 1})}; };
    const {E, wand, spells, C} = make({}), plan = E.solvePlan(C), roll = make({'Perfect Essence of Sorcery': undefined}), only = roll.E.solvePlan(roll.C);
    say('One entry for a modifier that rolls and that an essence gives: a Rare wand with one suffix, +2 to Level of all Spell Skills (T2) or better wanted, others may stay.',
      `   Entries for it in the list: ${wand.mods.filter(m => m.name === spells.name && !m.des).length}. It rolls ${spells.tiers.slice(0, 2).map(t => `${t.t} at level ${t.ilvl}, weight ${t.weight}`).join('; ')}; ${spells.ess.map(e => `${e.n} gives T${e.ti + 1}, level ${e.lvl}`).join('; ')}.`,
      `   The essence takes the one suffix away and adds the modifier for certain: ${essence} ex. An Exalted Orb first costs ${orb} ex and hits too rarely to pay.`);
    show(E, C, plan, essence, 200); say(`   By rolls alone, as the entry for the roll had it: ${ex(only.expected)}.`);
  },
  'bone-ordinary'() {
    // An ordinary modifier through a bone: a Rare amulet with three prefixes and two suffixes to keep and one suffix slot open. Wanted:
    // the rarity suffix of amulets as a desecrated modifier, with a typed chance of 0.25 that one reveal offers it.
    const bone = 10, omen = 5, orb = 2, light = 3, q = 0.25;
    const E = engine({'Preserved Collarbone': bone, 'Omen of Dextral Necromancy': omen, 'Orb of Annulment': orb, 'Omen of Light': light}), amulet = baseNamed(E, 'Amulet');
    const named = (name, side) => amulet.mods.find(m => m.name === name && !m.des && !m.essOnly && m.type === side), low = (name, side) => { const m = named(name, side); return E.flatten(m, m.tiers.length - 1); };
    const keep = [low('+# to maximum Life', 'prefix'), low('+# to maximum Mana', 'prefix'), low('#% increased Rarity of Items found', 'prefix'), low('+#% to Fire Resistance', 'suffix'), low('+#% to Cold Resistance', 'suffix')];
    const C = context(E, amulet, {keep, want: [E.flattenBone(named('#% increased Rarity of Items found', 'suffix'), 0)], rarity: 'rare', desChance: q});
    say('An ordinary modifier through a bone: a Rare amulet with three prefixes and two suffixes to keep, one suffix slot open.',
      '   Wanted: 15–18% increased Rarity of Items found (the plain rarity suffix, tier 1) as a desecrated modifier; one reveal offers it with the typed chance 0.25.',
      `   One try: Preserved Collarbone with Omen of Dextral Necromancy, ${bone} + ${omen} = ${ex(bone + omen)}; the reveal costs nothing.`,
      `   A miss (0.75) leaves a desecrated modifier that was not asked for. An Orb of Annulment with Omen of Light takes exactly that one: ${orb} + ${light} = ${ex(orb + light)}, and the amulet is where it was.`,
      `   V = ${bone + omen} + 0.75 x (${orb + light} + V) = (${bone + omen} + ${0.75 * (orb + light)}) / 0.25`);
    const plan = E.solvePlan(C); show(E, C, plan, (bone + omen + (1 - q) * (orb + light)) / q);
    say(`   The plan's note: ${[...plan.caveats].find(c => /^Through a bone:/.test(c))}`);
  },
  'bloodvial'() {
    // A Bloodforged modifier: a ring that wants one of the five that Bloodvial of Rithva has for rings, and nothing else. Other modifiers may stay.
    const alch = 1, vial = 50, base = 5;
    const E = engine({'Orb of Alchemy': alch, 'Orb of Transmutation': 0.3, 'Regal Orb': 1, 'Bloodvial of Rithva': vial}), ring = baseNamed(E, 'Ring'), pool = E.bloodPool(ring, 'Bloodvial of Rithva');
    const storms = pool.find(m => /Storms/.test(m.tiers[0].val)), wind = pool.find(m => /Wind Skill Gems/.test(m.tiers[0].val));
    say('A Bloodvial: a fresh ring of item level 82, a new one for 5 ex. Bloodvial of Rithva has five modifiers for rings:', ...pool.map(m => `      ${m.tiers[0].val}`),
      `   One try: an Orb of Alchemy (${alch}) makes the ring Rare with at least one suffix; the vial (${vial}) puts its Bloodmark in that suffix's place; the Reforge costs nothing.`,
      '   Any other result than the one asked for stays on the ring for good, and the ring takes no second Bloodmark: a fresh ring, and again.',
      `   With chance p for what was asked: V = (${alch} + ${vial}) / p + ${base} x (1 / p - 1).`);
    for (const [what, targets, opts, p] of [['one of the five, no chance typed: 1 in 5', [storms], {}, 0.2], ['the same with a typed chance of 0.25', [storms], {bloodChance: 0.25}, 0.25], ['two that would do, no chance typed: 2 in 5', [storms, wind], {}, 0.4]]) {
      const C = context(E, ring, {want: targets.map(m => E.flatten(m, 0)), basePrice: base, leftovers: true, ...opts}), plan = E.solvePlan(C);
      say(`   -- ${what}: (${alch} + ${vial}) / ${p} + ${base} x ${1 / p - 1}`); show(E, C, plan, (alch + vial) / p + base * (1 / p - 1));
      say(`   The plan's note: ${[...plan.caveats].find(c => /^Bloodvial:/.test(c))}`);
    }
  },
};

const asked = process.argv.slice(2), unknown = asked.filter(n => !EXAMPLES[n]);
if (unknown.length) { console.error(`Unknown example ${unknown.join(', ')}. There are: ${Object.keys(EXAMPLES).join(', ')}`); process.exit(2); }
for (const name of asked.length ? asked : Object.keys(EXAMPLES)) { say(`=== ${name}`); EXAMPLES[name](); say(''); }
