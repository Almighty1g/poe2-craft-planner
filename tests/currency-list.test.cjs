'use strict';
// Does the planner know every item of the currency exchange that can change the modifiers of a normal, magic or rare item? The list is the client's (CLIENT_FACTS.itemCurrency, made by
// build_client_facts.py). An item is known when some craft has a step for it. Every other one stands here with its reason. So a new item of a patch, or one that was overlooked, fails
// this test until somebody has looked at it: four Fluxes were missing for months, and plans were called the cheapest that they made cheaper.
const test = require('node:test');
const assert = require('node:assert/strict');
const {createEngine} = require('../engine.cjs');

const NOT_MODS = 'It changes no modifier of a normal, magic or rare item.', STANDARD = 'It can change what an orb does, but no challenge league has it any more (standardOnly), and the planner does not model it in Standard.', CORRUPTS = 'It corrupts the item or works on corrupted ones: a gamble at the end, not a way to a goal.', ENDS = 'It makes a unique item, or works on one.', RANDOM = 'It gives one of several modifiers, and nobody has published how often each.';
const EXCEPTIONS = [
  ['Quality of weapons, armour, flasks and gems', NOT_MODS, ["Arcanist's Etcher", "Armourer's Scrap", "Blacksmith's Whetstone", "Glassblower's Bauble", "Gemcutter's Prism"]],
  ['Catalysts for jewels', 'Quality makes the values of a jewel larger, and no modifier comes or goes. The planner has quality for rings and amulets only.', /^Refined .+ Catalyst$/],
  ['Skill gems', NOT_MODS, ["Lesser Jeweller's Orb", "Greater Jeweller's Orb", "Perfect Jeweller's Orb", 'Crystallised Corruption']],
  ['Thaumaturgic Fluxes', 'They only raise the level of a Kalguuran skill gem.', /^Thaumaturgic Flux \(Level \d+\)$/],
  ['Perfect Flux', 'It raises the skills that an item grants to level 20 and changes no modifier.', ['Perfect Flux']],
  ['Maps, monsters, logbooks, vendors, tablets, runes', NOT_MODS, ['Ancient Infuser', 'Core Destabiliser', 'Cryptic Key', 'Liquid Verisium', 'Mark of Silas', 'Sacred Bloom', 'Simulacrum', 'Preserved Vertebrae', "Aldur's Saga", "Medved's Saga", "Olroth's Saga", "Uhtred's Saga", "Vorana's Saga",
    'Omen of Amelioration', 'Omen of Answered Prayers', 'Omen of Bartering', 'Omen of Gambling', 'Omen of Refreshment', 'Omen of Reinforcements', 'Omen of Resurgence', 'Omen of Secret Compartments', 'Omen of the Hunt', /^Omen of Chaotic /]],
  ['Identifying, copying, taking runes out', NOT_MODS, ['Scroll of Wisdom', 'Mirror of Kalandra', 'Orb of Extraction']],
  ['Values only', 'It rolls the numbers of the modifiers again and changes none of them. Plans go by tiers, and by the lowest value of a tier.', ['Divine Orb', 'Omen of the Blessed', 'Omen of Sanctification']],
  ['Unique items', ENDS, ['Orb of Chance', 'Omen of Chance', 'Omen of the Ancients', 'Vaal Cultivation Orb']],
  ['Corruption', CORRUPTS, ['Vaal Orb', "Architect's Orb", 'Omen of Putrefaction', 'Vaal Siphoner', /^Vaal .+ Infuser$/, /Orb of Sacrifice$/]],
  ['Omens of Standard', STANDARD, ['Omen of Corruption', 'Omen of Sinistral Alchemy', 'Omen of Dextral Alchemy', 'Omen of Greater Annulment', 'Omen of Homogenising Coronation', 'Omen of Homogenising Exaltation']],
  ['Omen of Catalysing Exaltation', 'Nothing says how much it does. A plan that it could make cheaper says that it is not counted (plan.catalysing).', ['Omen of Catalysing Exaltation']],
  ["Hinekora's Lock", 'It shows what the next currency would do. A plan with it would have to choose by results that it cannot know beforehand; not worked out, and it could make a craft cheaper at a low price.', ["Hinekora's Lock"]],
  ['Altered Collarbone', '"a chance for otherworldly modifiers": which, and how often, is not published.', ['Altered Collarbone']],
  ['Essences and emotions with several results', RANDOM, ['Perfect Essence of the Infinite', 'Potent Liquid Contempt', 'Ancient Potent Liquid Contempt', 'Potent Liquid Ferocity']],
];
const fits = (name, list) => (Array.isArray(list) ? list : [list]).some(x => x instanceof RegExp ? x.test(name) : x === name);
// Every tool that a craft on some base can use, whatever it is after.
function known(E) {
  const names = new Set(), X = E.context;
  for (const base of Object.values(E.BASES)) for (const lord of [null, ...new Set(base.mods.filter(m => m.des).map(m => m.faction))]) {
    const des = base.mods.find(m => m.des && m.faction === lord), C = E.planContext(base, [], [], des ? [E.flatten(des, 0)] : [], 82, 'normal', 'custom', {basePrice: 1, desChance: 0.5}); C.runeSteps = ['serles', 'astrids'];
    for (const a of E.craftMenu(C)) for (const k of Object.keys(a.ledger)) names.add(X.keyName(k).name);
  }
  for (const n of Object.values(E.CATALYSTS)) names.add(n);      // (a step of a craft that asks for a value)
  return names;
}
// The items that nobody has looked at.
const missing = (list, names) => Array.from(list).filter(n => !names.has(n) && !EXCEPTIONS.some(([, , of]) => fits(n, of)));

test('every currency item that can change an item\'s modifiers is a step of the planner, or stands on the list of exceptions with a reason', () => {
  const E = createEngine(), list = E.CLIENT_FACTS.itemCurrency, names = known(E); assert.ok(list.length > 250, `${list.length} items`);
  assert.deepEqual(missing(list, names), [], 'nobody has said why the planner does not know these');
  for (const [what, reason, of] of EXCEPTIONS) { assert.ok(reason.length > 30, what); for (const x of Array.isArray(of) ? of : [of]) { const own = list.filter(n => fits(n, x)); assert.ok(own.length, `${what}: ${x} is no item of the list`); for (const n of own) assert.ok(!names.has(n), `${n} is a step of the planner, so it is no exception`); } }
  for (const n of Object.keys(E.FLUXES)) assert.ok(names.has(n), n);
});

test('the reasons hold that the data can tell: the omens of Standard are for Standard only, and the essences with several results have no single one', () => {
  const E = createEngine(), of = what => EXCEPTIONS.find(x => x[0] === what)[2];
  for (const n of of('Omens of Standard')) assert.ok(E.CLIENT_FACTS.standardOnly.includes(n), n);
  for (const n of of('Essences and emotions with several results')) for (const base of Object.values(E.BASES)) for (const m of base.mods) for (const e of m.ess || []) if (e.n === n) assert.ok(e.alt || !Number.isInteger(e.ti) || !m.tiers[e.ti], `${n} gives ${m.name} on ${base.name}`);
});

test('the check finds an item that is missing', () => {
  const E = createEngine(), names = known(E); names.delete('Void Flux'); assert.deepEqual(missing(E.CLIENT_FACTS.itemCurrency, names), ['Void Flux']);
  assert.deepEqual(missing([...E.CLIENT_FACTS.itemCurrency, 'Orb of Tomorrow'], known(E)), ['Orb of Tomorrow']);
});
