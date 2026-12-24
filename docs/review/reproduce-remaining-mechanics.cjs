#!/usr/bin/env node
'use strict';
// Worked examples for docs/review/remaining-mechanics.md. Each prints the items, the raw numbers a reader needs to
// work the cost out by hand, that sum, the solver's number and the same plan played out.
//
//   node docs/review/reproduce-remaining-mechanics.cjs                 every example
//   node docs/review/reproduce-remaining-mechanics.cjs essence-level   one of them
//
// No dependencies, no network, no file writes. All prices are typed here (Exalted Orbs); a tool that is not named has
// no price and is left out of the plan.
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
// The plan, item by item, then the solver's number, the hand-worked one, and the plan played out.
function show(E, C, plan, byHand, trials = 20000) {
  for (const s of plan.steps) say(`   ${s.item}` + (s.done ? '   [finished]' : `\n      -> ${s.step}, ${ex(s.price)}${s.unconfirmed ? '   (not confirmed: ' + s.unconfirmed.join(', ') + ')' : ''}`), ...(s.results || []).map(r => `         ${(100 * r.chance).toFixed(4)} %  ${r.what}`));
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
};

const asked = process.argv.slice(2), unknown = asked.filter(n => !EXAMPLES[n]);
if (unknown.length) { console.error(`Unknown example ${unknown.join(', ')}. There are: ${Object.keys(EXAMPLES).join(', ')}`); process.exit(2); }
for (const name of asked.length ? asked : Object.keys(EXAMPLES)) { say(`=== ${name}`); EXAMPLES[name](); say(''); }
