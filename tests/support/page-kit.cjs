'use strict';
// What the tests of the page share: its files as text, the engine with the page's own display code around it, and one
// craft per kind of step (the worked examples of docs/review/remaining-mechanics.md) with prices typed here.
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const {createEngine} = require('../../engine.cjs');
const {MARKETS} = require('./markets.cjs');
const read = f => fs.readFileSync(path.join(__dirname, '../../renderer', f), 'utf8');
const html = read('index.html');
const cut = (a, b) => { const from = html.indexOf(a), to = html.indexOf(b, from); if (from < 0 || to < 0) throw Error(`marker missing: ${a} … ${b}`); return html.slice(from, to); };
const text = s => s.replace(/<[^>]*>/g, ' ').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const plain = x => JSON.parse(JSON.stringify(x));

// An engine with price-book.js, plan-view.js and the part of the page that puts an answer together. V: their functions.
const NAMES = ['mergePrices', 'pricedNames', 'pricedTools', 'planForPage', 'planForPageWork', 'planDrive', 'planWord', 'planOpen', 'planCheckWork', 'planNamed', 'planCards', 'planText', 'planStop', 'planViewHTML', 'planNoneHTML', 'planShoppingHTML', 'planAnswerHTML', 'cleanBases', 'basePriceExalted', 'baseProblem',
  'planKeep', 'planStepFor', 'readItem', 'readLine', 'readShown', 'readMatches', 'readJoins', 'readWay', 'readBases', 'readBaseType', 'askRead', 'askPlan', 'askPick', 'askQuestion', 'askHTML', 'askAbout', 'askSameLevel', 'pvExtras', 'pvLevels', 'pvShort', 'pvItem', 'pvStep', 'pvWhy', 'pvUnsure', 'pvAlsoText', 'PV_UNSURE', 'pvUnsureNotes', 'planCardHTML'];
const page = () => createEngine({extra: read('price-book.js') + read('item-reader.js') + read('plan-view.js') + read('plan-ask.js') + cut("// The auto-simulator's verdict", '// One search, shown when it is done.') +
  `\nglobalThis.V={${NAMES.join(',')},set:(s,a)=>{SOLVED=s;AUTOSIM=a;},tally:()=>craftTally};`});
// Functions of the page itself, run where the engine's are: inPage(E, 'function a', 'function c', 'a', {$: ...}).
function inPage(E, from, to, name, globals = {}) { Object.assign(E.context, globals); return vm.runInContext(`(()=>{${cut(from, to)}; return ${name};})()`, E.context); }

// The page's engine with exactly these prices; a tool that is not named has none (or an old built-in one).
function priced(prices) {
  const E = page(), names = Object.keys(prices);
  Object.assign(E.PRICES, {loaded: true, byName: {'Exalted Orb': 1, ...prices}, meta: Object.fromEntries(names.map(n => [n, {source: 'manual', ts: 0}])), rates: {}, display: 'exalted'});
  return E;
}
const baseNamed = (E, name) => Object.values(E.BASES).find(b => b.name === name);
const modNamed = (base, name) => base.mods.find(m => m.name === name && !m.des);
const craft = (E, base, {keep = [], remove = [], want = [], level = 82, rarity = 'normal', ...opts}) =>
  Object.assign(E.planContext(base, keep, remove, want, level, rarity, rarity === 'normal' ? 'custom' : 'finish', opts), {league: 'challenge'});
// The answer for a craft, as the page gives it, played out fewer times.
const answer = (E, C, trials = 40) => E.context.V.planForPage(C, {trials});
// n modifiers per side that share no group with each other or with those in taken.
const apart = (base, side, n, taken) => base.mods.filter(m => !m.des && !m.essOnly && !m.blood && !m.tree && m.type === side && !m.groups.some(g => taken.has(g)) && (m.groups.forEach(g => taken.add(g)), true)).slice(0, n);
const lowest = (E, m, more) => Object.assign(E.flatten(m, m.tiers.length - 1), more || {});

// One craft per kind of step: () => {E, C, basePrice, startPrice, finish}.
const CRAFTS = {
  // Section 1: a ring of item level 30 that wants Life at its third tier (modifier level 38).
  'an essence above the item\'s level'() {
    const E = priced({'Orb of Transmutation': 0.23, 'Essence of the Body': 9.1}), ring = baseNamed(E, 'Ring');
    return {E, C: craft(E, ring, {want: [E.flatten(modNamed(ring, '+# to maximum Life'), 2)], level: 30, basePrice: 5, leftovers: true}), basePrice: 5};
  },
  // Section 2: a Rare Ruby with two prefixes to keep and one suffix that may go; Life Regeneration (a suffix) wanted.
  'a Liquid Emotion on a full side'() {
    const E = priced({'Liquid Disgust': 20.33}), ruby = baseNamed(E, 'Ruby'), want = modNamed(ruby, '#% increased Life Regeneration rate'), taken = new Set(want.groups);
    const keep = [...apart(ruby, 'prefix', 2, taken).map(m => E.flatten(m, 0)), ...apart(ruby, 'suffix', 1, taken).map(m => Object.assign(E.flatten(m, 0), {must: false}))];
    return {E, C: craft(E, ruby, {keep, want: [Object.assign(E.flatten(want, 0), {must: true})], rarity: 'rare', leftovers: true, atLeast: 3}), finish: true};
  },
  // Section 3: a Rare ring of item level 30 with Life T5 and a Mana to remove; Life T4 and any Cold Resistance wanted.
  'an Upgrading Forgemark'() {
    const E = priced({'Sanguar Oil': 5, 'Chaos Orb': 1}), ring = baseNamed(E, 'Ring'), life = modNamed(ring, '+# to maximum Life');
    return {E, C: craft(E, ring, {remove: [E.flatten(life, 4), E.flatten(modNamed(ring, '+# to maximum Mana'), 8)], want: [E.flatten(life, 3), E.flatten(modNamed(ring, '+#% to Cold Resistance'), 7)], level: 30, rarity: 'rare', leftovers: false, startPrice: 20}), startPrice: 20, finish: true};
  },
  // Section 4: a Rare ring with two prefixes to keep and three suffixes that may go; a desecrated suffix wanted.
  'Essence of the Abyss'() {
    const E = priced({'Essence of the Abyss': 11.56, 'Omen of Dextral Crystallisation': 69.25, 'Preserved Collarbone': 77.13, 'Omen of Dextral Necromancy': 46.43, 'Chaos Orb': 12.1, 'Orb of Annulment': 123.9, 'Fracturing Orb': 5000}), ring = baseNamed(E, 'Ring');
    const des = ring.mods.find(m => m.des && m.type === 'suffix' && !m.faction && !ring.mods.some(x => !x.des && x.groups.some(g => m.groups.includes(g)))), taken = new Set(des.groups);
    const keep = [...apart(ring, 'prefix', 2, taken).map(m => lowest(E, m, {must: true})), ...apart(ring, 'suffix', 3, taken).map(m => lowest(E, m, {must: false}))];
    return {E, C: craft(E, ring, {keep, want: [Object.assign(E.flatten(des, 0), {must: true})], rarity: 'rare', leftovers: true, atLeast: 3, desChance: 0.3, startPrice: 50}), startPrice: 50, finish: true};
  },
  // The same essence where no Crystallisation omen names the side: the Mark can come on either one, and a bone on the wrong one leaves an
  // unrevealed modifier that cannot be the wanted one. Rare gloves with two prefixes to keep and two suffixes that have to go.
  'a bone on the Mark on the wrong side'() {
    const E = priced({'Essence of the Abyss': 1, 'Omen of Sinistral Crystallisation': 10, 'Omen of Dextral Crystallisation': 1, 'Preserved Rib': 6, 'Omen of Sinistral Necromancy': 25, 'Omen of Dextral Necromancy': 1, 'Omen of Light': 2, 'Orb of Annulment': 12, 'Chaos Orb': 40, 'Fracturing Orb': 60}), gloves = baseNamed(E, 'Gloves (STR)');
    const des = gloves.mods.find(m => m.des && m.type === 'suffix'), taken = new Set(des.groups), of = (side, n) => apart(gloves, side, n, taken).map(m => lowest(E, m));
    return {E, C: craft(E, gloves, {keep: of('prefix', 2), remove: of('suffix', 2), want: [E.flatten(des, 0)], rarity: 'rare', leftovers: false, desChance: 0.6, startPrice: 5}), startPrice: 5, finish: true};
  },
  // A belt on which Flask Mana Recovery has to go. It is in the way of the wanted Flask Life Recovery, and nothing else can be next to it (they share a group).
  'a mod to remove that is in the way'() {
    const E = priced({'Orb of Annulment': 12, 'Greater Exalted Orb': 4, 'Chaos Orb': 9}), belt = baseNamed(E, 'Belt'), named = n => modNamed(belt, n);
    return {E, C: craft(E, belt, {keep: [lowest(E, named('+# to maximum Life'))], remove: [lowest(E, named('#% increased Flask Mana Recovery rate'))], want: [E.flatten(named('#% increased Flask Life Recovery rate'), 1)], rarity: 'rare', leftovers: true, startPrice: 30}), startPrice: 30, finish: true};
  },
  // Section 5: Rare gloves with two resistances to keep, two more suffixes wanted: four in all.
  'a rune in a new socket'() {
    const E = priced({'Omen of Dextral Exaltation': 0.01, "Serle's Triumph": 174, "Artificer's Orb": 0.89, 'Greater Exalted Orb': 5000, 'Perfect Exalted Orb': 5000, 'Chaos Orb': 5000, 'Orb of Annulment': 5000, 'Fracturing Orb': 5000}), gloves = baseNamed(E, 'Gloves (STR)');
    const [fire, cold, storm, might] = ['+#% to Fire Resistance', '+#% to Cold Resistance', '+#% to Lightning Resistance', '+# to Strength'].map(n => lowest(E, modNamed(gloves, n)));
    return {E, C: craft(E, gloves, {keep: [fire, cold], want: [storm, might], rarity: 'rare', leftovers: true, startPrice: 20}), startPrice: 20, finish: true};
  },
  // Section 6: a full Rare ring with five modifiers of level 75 or higher to keep and a Lightning Resistance of level 13.
  'Omen of Whittling'() {
    const E = priced({'Omen of Whittling': 1161.5, 'Chaos Orb': 2000, 'Orb of Annulment': 5000, 'Fracturing Orb': 5000, 'Greater Exalted Orb': 5000, 'Perfect Exalted Orb': 5000}), ring = baseNamed(E, 'Ring');
    const cold = modNamed(ring, '+#% to Cold Resistance'), storm = modNamed(ring, '+#% to Lightning Resistance'), taken = new Set([...cold.groups, ...storm.groups]), top = m => m.tiers[0].ilvl;
    const byLevel = {mods: ring.mods.filter(m => top(m) <= 82).sort((a, b) => top(b) - top(a))}, keep = [...apart(byLevel, 'prefix', 3, taken), ...apart(byLevel, 'suffix', 2, taken)].map(m => E.flatten(m, 0));
    return {E, C: craft(E, ring, {keep, remove: [E.flatten(storm, 6)], want: [E.flatten(cold, 2)], rarity: 'rare', leftovers: true, startPrice: 5000}), startPrice: 5000, finish: true};
  },
  // Section 7: the omen on items with two and more mods nobody asked for. A Rare ring of item level 60 with Life to keep.
  'Omen of Whittling on several mods'() {
    const E = priced({...MARKETS.LIVE_LIKE, 'Omen of Whittling': 20}), ring = baseNamed(E, 'Ring'), at = (name, tier) => E.flatten(modNamed(ring, name), tier);
    return {E, C: craft(E, ring, {keep: [at('+# to maximum Life', 2)], remove: [at('+#% to Lightning Resistance', 6), at('+# to maximum Mana', 8)], want: [at('+#% to Cold Resistance', 2)], level: 60, rarity: 'rare', leftovers: true, startPrice: 400}), startPrice: 400, finish: true};
  },
  // Section 7.4: a Sapphire whose plan uses an orb and a Liquid Emotion on items with an unrevealed desecrated mod.
  'a step before the reveal'() {
    const E = priced({'Preserved Cranium': 3, 'Diluted Liquid Ire': 6, 'Omen of Abyssal Echoes': 40, 'Omen of Light': 40, 'Omen of Sinistral Necromancy': 40, 'Orb of Alchemy': 0.5, 'Orb of Annulment': 123.9, 'Orb of Augmentation': 0.3, 'Chaos Orb': 12.1, 'Fracturing Orb': 20, 'Regal Orb': 1.5, 'Orb of Transmutation': 0.4}), jewel = baseNamed(E, 'Sapphire');
    const want = ['5732', '5267', '5263', '7085'].map(id => E.flatten(jewel.mods.find(m => m.id === id), 0));      // (the first one is desecrated)
    return {E, C: craft(E, jewel, {want, level: 75, basePrice: 5, desChance: 0.05, leftovers: false}), basePrice: 5};
  },
  // Bloodvials (README, "Bloodvials"): a ring that wants a Bloodforged suffix of Bloodvial of Rithva, Life and a suffix Rarity. The vial has
  // a typed price, as no price list has it. The Greater Forgemark's currency is cheap here, so the plan puts Forgemarks on beside the
  // Bloodmark and one Reforge turns them all.
  'a Bloodvial beside a Forgemark'() {
    const E = priced({'Orb of Transmutation': 0.3, 'Orb of Augmentation': 0.3, 'Regal Orb': 1, 'Orb of Alchemy': 1, 'Chaos Orb': 5, 'Greater Exalted Orb': 5, 'Orb of Annulment': 100, 'Bloodvial of Rithva': 50, 'Auric Gold': 0.1}), ring = baseNamed(E, 'Ring');
    const storms = ring.mods.find(m => m.blood && /Storms/.test(m.tiers[0].val)), rarity = ring.mods.find(m => m.name === '#% increased Rarity of Items found' && m.type === 'suffix' && !m.des);
    return {E, C: craft(E, ring, {want: [E.flatten(storms, 0), E.flatten(modNamed(ring, '+# to maximum Life'), 2), E.flatten(rarity, 1)], basePrice: 5, leftovers: true}), basePrice: 5};
  },
  // Quality (no section of that document; README, "Quality on rings and amulets"): a ring that wants "+96 or more to maximum Life" and a
  // Cold Resistance. Life of 80 to 99 has the value with 20% quality, so the plan can end on twenty Flesh Catalysts.
  'catalysts for a value'() {
    const E = priced({...MARKETS.LIVE_LIKE, 'Flesh Catalyst': 0.05}), ring = baseNamed(E, 'Ring');
    return {E, C: craft(E, ring, {want: [E.wantValue(modNamed(ring, '+# to maximum Life'), 96), E.flatten(modNamed(ring, '+#% to Cold Resistance'), 5)], basePrice: 1, leftovers: true}), basePrice: 1};
  },
  // Fluxes (section 23): a ring that wants two resistances of the best tiers. Any two of the three elements will do, for a Flux makes one of the other.
  'a Flux'() {
    const E = priced({...MARKETS.LIVE_LIKE, 'Blazing Flux': 25, 'Chilling Flux': 27, 'Crackling Flux': 24.7, 'Void Flux': 38.7}), ring = baseNamed(E, 'Ring');
    return {E, C: craft(E, ring, {want: [E.flatten(modNamed(ring, '+#% to Fire Resistance'), 1), E.flatten(modNamed(ring, '+#% to Cold Resistance'), 1)], basePrice: 5, leftovers: true}), basePrice: 5};
  },
};
module.exports = {read, html, cut, text, plain, page, inPage, priced, baseNamed, modNamed, craft, answer, apart, lowest, CRAFTS};
