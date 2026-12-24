'use strict';
/* An independent statement of the crafting rules, used to check the planner's engine.

   It is written from the game's own texts and from the sources named below, not from the engine, and it loads
   no engine code. A test hands it the raw modifier data (renderer/data.js: modifier ids, sides, groups, tiers
   with level and weight, essence outcomes) and compares what it says with what the engine does. When the two
   disagree, one of them is wrong, and the test fails until someone finds out which.

   It covers the tools the engine's rule functions know: the Orbs of Transmutation, Augmentation, Alchemy and
   Annulment, Regal, Exalted and Chaos Orbs with their Greater and Perfect grades, the Fracturing Orb, essences,
   the omens that go with them, and starting over on a fresh base.

   Where a rule comes from:
     [item]      the tool's own description in the game
     [glossary]  the in-game glossary (the keyword pop-ups)
     [notes]     official patch notes
     [message]   the message the game shows when it refuses
     [players]   first-hand player reports and community guides; not official
     [assumed]   the game does not say; this is the planner's reading, and a plan that rests on it says so
     [open]      an open question; the planner must not rely on either answer

   The open questions met here, as numbered in the question list of issue #14:
     B3  (answered by the game's own text, not by a test in game) a crafted modifier counts as fracturable:
         [glossary: Crafted Modifiers] "An item can only have one Crafted Modifier, but they otherwise behave
         identically to other Modifiers"; [glossary: Fractured Modifiers] names only Desecrated Modifiers as not
         fracturable; [item: Essence of the Breach] adds "a new guaranteed Fractured Crafted modifier".
     B6  does an essence give its modifier on an item whose level is below that modifier's level?
*/

// ---------- how many modifiers fit ----------
// [glossary: Item Rarity] "Magic items can have up to 2 Modifiers - 1 Prefix and 1 Suffix. Rare items can have up
// to 6 Modifiers - 3 Prefixes and 3 Suffixes." A Normal item has none. [players] A Rare jewel holds 2 and 2.
// [glossary: Changes to Allowed Modifier Count] "+1 Suffix Modifier allowed" applies to the limit of the item's
// rarity: 1 prefix and 2 suffixes when Magic, 3 and 4 when Rare.
function limits(item, rarity = item.rarity) {
  const side = rarity === 'rare' ? (item.base.jewel ? 2 : 3) : rarity === 'magic' ? 1 : 0;
  const plus = rarity === 'normal' ? 0 : (item.plusSuffix || 0);
  return {prefix: side, suffix: side + plus};
}

const craftedLimit = item => 1 + (item.plusCrafted || 0);

// ---------- the tools ----------
// [item] each orb's text. Minimum modifier levels are the number in each Greater and Perfect orb's own text:
// 44 and 70 for Transmutation and Augmentation, 35 and 50 for Regal, Exalted and Chaos.
const ORBS = {
  'Orb of Transmutation': {act: 'transmute', minLevel: 0},
  'Greater Orb of Transmutation': {act: 'transmute', minLevel: 44},
  'Perfect Orb of Transmutation': {act: 'transmute', minLevel: 70},
  'Orb of Augmentation': {act: 'augment', minLevel: 0},
  'Greater Orb of Augmentation': {act: 'augment', minLevel: 44},
  'Perfect Orb of Augmentation': {act: 'augment', minLevel: 70},
  'Regal Orb': {act: 'regal', minLevel: 0},
  'Greater Regal Orb': {act: 'regal', minLevel: 35},
  'Perfect Regal Orb': {act: 'regal', minLevel: 50},
  'Exalted Orb': {act: 'exalt', minLevel: 0},
  'Greater Exalted Orb': {act: 'exalt', minLevel: 35},
  'Perfect Exalted Orb': {act: 'exalt', minLevel: 50},
  'Chaos Orb': {act: 'chaos', minLevel: 0},
  'Greater Chaos Orb': {act: 'chaos', minLevel: 35},
  'Perfect Chaos Orb': {act: 'chaos', minLevel: 50},
  'Orb of Alchemy': {act: 'alchemy'},
  'Orb of Annulment': {act: 'annul'},
  'Fracturing Orb': {act: 'fracture'},
};
// Two steps that are not items. An Orb of Alchemy gives four modifiers at once, an Exalted Orb with Omen of Greater
// Exaltation two; they are checked one at a time, the first with the orb and each further one as a step of its own
// that must follow at once (NEXT_OWED; item.pending counts them, item.owed says on which side and from which
// minimum level they are drawn when that is not "anywhere, any level").
// Starting over is putting the item aside and taking a fresh Normal base of the same kind, or another item like the
// one the craft started from (a bought Magic base with a chosen modifier, a base with a fractured modifier). Both
// are the planner's own steps, not the game's: what they need is a price, which is none of the checker's business.
const NEXT_OWED = 'Next modifier the orb owes', NEW_BASE = 'New base', SAME_ITEM = 'Another item like the starting one';
// [item] Sinistral omens act on prefixes, Dextral omens on suffixes. The Coronation omens can no longer be
// obtained in a challenge league (client exchange data, patch 1.0.0.5.3); old copies exist in Standard.
const OMENS = {
  'Omen of Sinistral Exaltation': {goesWith: 'exalt', side: 'prefix'},
  'Omen of Dextral Exaltation': {goesWith: 'exalt', side: 'suffix'},
  // [item] "your next Exalted Orb will add two random modifiers". It is used together with a side omen.
  'Omen of Greater Exaltation': {goesWith: 'exalt', two: true},
  'Omen of Sinistral Annulment': {goesWith: 'annul', side: 'prefix'},
  'Omen of Dextral Annulment': {goesWith: 'annul', side: 'suffix'},
  'Omen of Sinistral Coronation': {goesWith: 'regal', side: 'prefix', standardOnly: true},
  'Omen of Dextral Coronation': {goesWith: 'regal', side: 'suffix', standardOnly: true},
  'Omen of Sinistral Crystallisation': {goesWith: 'swap', side: 'prefix'},
  'Omen of Dextral Crystallisation': {goesWith: 'swap', side: 'suffix'},
  // [item] "your next Chaos Orb removes only Prefix / Suffix modifiers"; Whittling: "removes the lowest level modifier".
  'Omen of Sinistral Erasure': {goesWith: 'chaos', side: 'prefix'},
  'Omen of Dextral Erasure': {goesWith: 'chaos', side: 'suffix'},
  'Omen of Whittling': {goesWith: 'chaos', whittling: true},
};

// ---------- reading the raw data ----------
const INDEX = new WeakMap();        // per base: modifier id -> its raw record
const rawOf = (item, m) => {
  let byId = INDEX.get(item.base);
  if (!byId) INDEX.set(item.base, byId = new Map(item.base.mods.map(x => [x.id, x])));
  const raw = byId.get(m.id);
  if (!raw) throw new Error(`modifier ${m.id} is not in the data for ${item.base.name}`);
  return raw;
};
const sideOf = (item, m) => rawOf(item, m).type;
const levelOf = (item, m) => rawOf(item, m).tiers[m.tier].ilvl;
const isDesecrated = (item, m) => !!rawOf(item, m).des;
const onSide = (item, side) => item.mods.filter(m => sideOf(item, m) === side);
const groupsOn = item => item.mods.flatMap(m => rawOf(item, m).groups || []);
// What an essence does on this base: the raw data lists, per modifier, the essences that give it and at which tier.
// kind "u": used on a Magic item, which becomes Rare. kind "r": used on a Rare item, where it replaces a modifier.
function essenceOutcomes(base, name) {
  const out = [];
  for (const raw of base.mods) for (const e of raw.ess || []) if (e.n === name) out.push({id: raw.id, tier: e.ti, kind: e.kind, oneOfSeveral: !!e.alt});
  return out;
}

// ---------- the item ----------
// item: {base, itemLevel, rarity, mods: [{id, tier, crafted, fractured}], corrupted, sanctified, mirrored, plusSuffix, plusCrafted, pending, owed}
// pending: how many modifiers the last orb still owes the item (0 otherwise): three after an Orb of Alchemy's first,
// one after the first of a Greater Exaltation. owed: {side, minLevel} for the latter, null for "anywhere, any level".
// plusSuffix: 1 with the rune Serle's Triumph ("+1 Suffix Modifier allowed"); plusCrafted: 1 with Astrid's Creativity.
// Everything that is wrong with an item as it stands. An empty list means the rules allow such an item to exist.
function problems(item) {
  const out = [], lim = limits(item);
  if (!['normal', 'magic', 'rare'].includes(item.rarity)) out.push({rule: 'rarity', text: `unknown rarity ${item.rarity}`});
  for (const side of ['prefix', 'suffix'])
    if (onSide(item, side).length > lim[side]) out.push({rule: 'too-many-modifiers', text: `${onSide(item, side).length} ${side} modifiers on an item that holds ${lim[side]}`});
  // [message] "This item already has a mod of this type": two modifiers of one group cannot be on one item.
  const seen = new Set();
  for (const g of groupsOn(item)) { if (seen.has(g)) out.push({rule: 'same-group', text: `two modifiers of the group ${g}`}); seen.add(g); }
  // [glossary: Crafted Modifiers] "An item can only have one Crafted Modifier".
  // [item: Astrid's Creativity] "Can have 1 additional Crafted Modifier".
  if (item.mods.filter(m => m.crafted).length > craftedLimit(item)) out.push({rule: 'second-crafted', text: `more than ${craftedLimit(item)} crafted modifier(s)`});
  // [glossary: Desecrated Modifiers] "Items with Desecrated Modifiers cannot be Desecrated again", so one at most.
  if (item.mods.filter(m => isDesecrated(item, m)).length > 1) out.push({rule: 'second-desecrated', text: 'more than one desecrated modifier'});
  // [glossary: Fractured Modifiers] "Desecrated Modifiers cannot be Fractured."
  if (item.mods.some(m => m.fractured && isDesecrated(item, m))) out.push({rule: 'fractured-desecrated', text: 'a desecrated modifier is marked fractured'});
  // No limit on the number of fractured modifiers: a Reforged item has one for every Forgemark [glossary: Forgemarks].
  // A modifier cannot roll above the item's level. An essence's modifier may be an exception [open: question B6].
  for (const m of item.mods) if (!m.crafted && levelOf(item, m) > item.itemLevel)
    out.push({rule: 'above-item-level', text: `${rawOf(item, m).name} needs item level ${levelOf(item, m)}, the item is ${item.itemLevel}`});
  return out;
}

// ---------- a random roll ----------
// The modifiers a random roll can give, each with its weight. side: null, "prefix" or "suffix".
function rollPool(item, {side = null, minLevel = 0, rarity = item.rarity} = {}) {
  const lim = limits(item, rarity), taken = new Set(groupsOn(item)), ids = new Set(item.mods.map(m => m.id)), out = [];
  const used = {prefix: onSide(item, 'prefix').length, suffix: onSide(item, 'suffix').length};
  for (const raw of item.base.mods) {
    if (raw.des) continue;                                   // [glossary: Desecrated Modifiers] only desecration adds these
    if (side && raw.type !== side) continue;
    if (used[raw.type] >= lim[raw.type]) continue;                                       // no open slot on that side
    if (ids.has(raw.id) || (raw.groups || []).some(g => taken.has(g))) continue;         // [message] "already has a mod of this type"
    const can = raw.tiers.map((t, tier) => ({tier, level: t.ilvl, weight: t.weight})).filter(t => t.level <= item.itemLevel && t.weight > 0);
    if (!can.length) continue;
    // [glossary: Minimum Modifier Level] "Added random Modifiers are at least this level or higher, except if a
    // specific Modifier type would be excluded entirely from being able to roll."
    let tiers = can.filter(t => t.level >= minLevel);
    // [assumed] the glossary does not say at which tier such a modifier rolls. Reading used: its highest tier.
    if (!tiers.length) { const top = Math.max(...can.map(t => t.level)); tiers = [can.find(t => t.level === top)]; }
    for (const t of tiers) out.push({id: raw.id, tier: t.tier, weight: t.weight});
  }
  return out;
}

const refuse = (rule, text) => ({refused: text, rule});
const unsettled = (rule, text) => ({unsettled: text, rule});
const even = list => list.map(x => Object.assign({p: 1 / list.length}, x));
const blank = rarity => ({rarity, removed: null, added: null, fractured: null});
// What kind of step these tools make on this item: one of transmute, augment, regal, exalt, chaos, alchemy,
// owed-next, annul, fracture, upgrade (an essence on a Magic item), swap (an essence on a Rare item), restart.
function actOf(item, tools) {
  if (tools.length === 1 && tools[0] === NEW_BASE) return 'restart';
  if (tools.length === 1 && tools[0] === SAME_ITEM) return 'rebuy';
  if (tools.length === 1 && tools[0] === NEXT_OWED) return 'owed-next';
  const orb = tools.find(t => ORBS[t]);
  if (orb) return ORBS[orb].act;
  const essence = tools.find(t => !OMENS[t]), outcomes = essence ? essenceOutcomes(item.base, essence) : [];
  return outcomes.length ? (outcomes[0].kind === 'u' ? 'upgrade' : 'swap') : null;
}

// ---------- using a tool ----------
// tools: the names of everything used in one step, for example ["Greater Exalted Orb", "Omen of Dextral Exaltation"].
// Returns {refused, rule} when the game refuses the step, {unsettled, rule} when the sources do not settle what
// happens (the planner must not build on it), or {results: [{p, rarity, removed, added, fractured}], assumed: [...]}.
// removed and fractured are modifiers of the item passed in; added is {id, tier, crafted}.
// start (optional): the item the craft started from, for the step that takes another one like it.
function use(item, tools, {league = 'challenge', start = null} = {}) {
  // The modifiers an orb still owes come first, and only then: an Orb of Alchemy gives all four at once, an Exalted
  // Orb with Omen of Greater Exaltation both.
  const next = tools.length === 1 && tools[0] === NEXT_OWED;
  if (next !== (item.pending > 0)) return next ? refuse('nothing-owed', 'No orb owes this item a modifier.') : refuse('modifiers-owed', 'The modifiers the last orb still owes come first.');
  // Starting over: any item can be put aside for a fresh Normal base of the same kind and level. Nothing carries over.
  if (tools.length === 1 && tools[0] === NEW_BASE) return {assumed: [], results: [Object.assign(blank('normal'), {p: 1, reset: true})]};
  // Buying again: any item can be put aside for another one like the starting item, as that one was. Nothing carries over.
  if (tools.length === 1 && tools[0] === SAME_ITEM) {
    if (!start) return refuse('no-starting-item', 'Nothing says what the craft started from.');
    if (problems(start).length) return refuse('starting-item-cannot-exist', 'The starting item is not one that can exist.');
    return {assumed: ['another item like the starting one can be bought'], results: [Object.assign(blank(start.rarity), {p: 1, again: start})]};
  }
  // [glossary: Corrupted Items, Sanctified Items, Mirrored Items] "Most methods of item crafting and modification
  // cannot be used on" such items. None of the tools here is an exception.
  if (item.corrupted || item.sanctified || item.mirrored) return refuse('locked-item', 'A corrupted, sanctified or mirrored item cannot be crafted on.');
  if (next) {
    // An Orb of Alchemy's further modifiers go anywhere, at any level. The second modifier of a Greater Exaltation is
    // drawn like the first: [players] on the side omen's side, and with the orb's minimum modifier level.
    const owed = item.owed || {}, pool = rollPool(item, {side: owed.side || null, minLevel: owed.minLevel || 0}), total = pool.reduce((n, c) => n + c.weight, 0);
    if (!(total > 0)) return refuse('nothing-can-roll', 'No modifier is left that can roll.');
    return {assumed: [item.owed ? 'the two modifiers of a Greater Exaltation are drawn one after the other' : 'the four modifiers of an Orb of Alchemy are drawn one after another from the ordinary pool'],
      results: pool.map(c => Object.assign(blank('rare'), {p: c.weight / total, added: {id: c.id, tier: c.tier, crafted: false}, pending: item.pending - 1, owed: item.pending > 1 ? item.owed || null : null}))};
  }
  const orbs = tools.filter(t => ORBS[t]), omens = tools.filter(t => OMENS[t]), others = tools.filter(t => !ORBS[t] && !OMENS[t]);
  if (orbs.length + others.length !== 1) return refuse('one-tool', 'A step uses exactly one orb or one essence.');
  const essence = others.length ? essenceOutcomes(item.base, others[0]) : null;
  if (others.length && !essence.length) return refuse('unknown-tool', `${others[0]} does nothing on a ${item.base.name}, or is not a tool this checker knows.`);
  const act = essence ? (essence[0].kind === 'u' ? 'upgrade' : 'swap') : ORBS[orbs[0]].act;
  // An omen is used up by the next matching action; one that does not match would be wasted or do nothing.
  for (const o of omens) if (OMENS[o].goesWith !== act) return refuse('omen-does-not-apply', `${o} does not change this step.`);
  // [players] Omen of Greater Exaltation works together with a side omen; no other two omens act on one step here.
  const twice = omens.filter(o => OMENS[o].two), plain = omens.filter(o => !OMENS[o].two);
  if (plain.length > 1 || twice.length > 1) return refuse('two-omens', 'Two omens of one kind on one step.');
  const omen = plain.length ? OMENS[plain[0]] : null, side = omen ? omen.side : null, assumed = [];
  if (omen && omen.standardOnly && league !== 'standard') return refuse('not-in-this-league', `${plain[0]} cannot be obtained in a challenge league.`);
  const lim = limits(item);

  if (act === 'alchemy') {
    // [item] "Upgrades a Normal or Magic item to a Rare item with 4 random modifiers. Current modifiers are not retained."
    if (item.rarity !== 'normal' && item.rarity !== 'magic') return refuse('wrong-rarity', 'Orb of Alchemy needs a Normal or Magic item.');
    const empty = Object.assign({}, item, {mods: []}), pool = rollPool(empty, {rarity: 'rare'}), total = pool.reduce((n, c) => n + c.weight, 0);
    if (!(total > 0)) return refuse('nothing-can-roll', 'No modifier can roll on this item.');
    return {assumed: ['the four modifiers of an Orb of Alchemy are drawn one after another from the ordinary pool'],
      results: pool.map(c => Object.assign(blank('rare'), {p: c.weight / total, added: {id: c.id, tier: c.tier, crafted: false}, cleared: true, pending: 3}))};
  }

  if (act === 'chaos') {
    // [item] "Removes a random modifier and augments a Rare item with a new random modifier."
    if (item.rarity !== 'rare') return refuse('wrong-rarity', `${orbs[0]} needs a Rare item.`);
    const minLevel = ORBS[orbs[0]].minLevel;
    if (item.itemLevel < minLevel) return refuse('item-level-below-minimum', `${orbs[0]} needs item level ${minLevel}.`);
    // [glossary: Fractured Modifiers] a fractured modifier cannot be removed. An Erasure omen limits the removal to one side.
    let can = item.mods.filter(m => !m.fractured && (!side || sideOf(item, m) === side));
    // [item: Omen of Whittling] the lowest-level modifier is the one removed. [players] the level is the modifier's
    // own level, and a tie is broken at random.
    if (omen && omen.whittling && can.length) { const low = Math.min(...can.map(m => levelOf(item, m))); can = can.filter(m => levelOf(item, m) === low); }
    if (!can.length) return refuse('nothing-to-remove', 'No modifier the Chaos Orb can remove' + (side ? ` on the ${side} side.` : '.'));
    if (can.length > 1) assumed.push('each removable modifier is equally likely to be the one removed');
    if (minLevel) assumed.push('a modifier with no tier at or above the minimum level rolls at its highest tier');
    // [players] the new modifier goes wherever there is room once the old one is gone, on either side.
    const results = [];
    for (const gone of can) {
      const rest = Object.assign({}, item, {mods: item.mods.filter(m => m !== gone)});
      const pool = rollPool(rest, {minLevel}), total = pool.reduce((n, c) => n + c.weight, 0);
      if (!(total > 0)) return refuse('nothing-can-roll', 'After the removal no modifier is left that can roll.');
      for (const c of pool) results.push(Object.assign(blank('rare'), {p: c.weight / total / can.length, removed: gone, added: {id: c.id, tier: c.tier, crafted: false}}));
    }
    return {assumed, results};
  }

  if (act === 'transmute' || act === 'augment' || act === 'regal' || act === 'exalt') {
    const needs = {transmute: 'normal', augment: 'magic', regal: 'magic', exalt: 'rare'}[act];   // [item] each orb names the rarity it works on
    if (item.rarity !== needs) return refuse('wrong-rarity', `${orbs[0]} needs a ${needs} item.`);
    const minLevel = ORBS[orbs[0]].minLevel;
    // [glossary: Minimum Modifier Level] "cannot be used on items with an item level below the Minimum Modifier Level".
    if (item.itemLevel < minLevel) return refuse('item-level-below-minimum', `${orbs[0]} needs item level ${minLevel}.`);
    // [item] Transmutation makes the item Magic, Augmentation leaves it Magic, a Regal Orb makes it Rare.
    const rarity = act === 'transmute' || act === 'augment' ? 'magic' : 'rare', after = limits(item, rarity);
    const open = s => onSide(item, s).length < after[s];
    // [players] with a side omen the orb is refused when that side has no open slot, even if the other side has one.
    if (!(side ? open(side) : open('prefix') || open('suffix'))) return refuse('no-open-slot', 'No open modifier slot' + (side ? ` on the ${side} side.` : '.'));
    // [item: Omen of Greater Exaltation] two modifiers. [players] it needs two open slots, on the side omen's side
    // when there is one; with only one the orb is refused and nothing is used up.
    const free = s => after[s] - onSide(item, s).length;
    if (twice.length && (side ? free(side) : free('prefix') + free('suffix')) < 2) return refuse('needs-two-open-slots', 'Omen of Greater Exaltation needs two open modifier slots' + (side ? ` on the ${side} side.` : '.'));
    const pool = rollPool(item, {side, minLevel, rarity}), total = pool.reduce((n, c) => n + c.weight, 0);
    // [assumed] an open slot with nothing left that can roll: the game's behaviour is not documented; not planned.
    if (!(total > 0)) return refuse('nothing-can-roll', 'There is an open slot, but no modifier is left that can roll there.');
    if (minLevel) assumed.push('a modifier with no tier at or above the minimum level rolls at its highest tier');
    // The second modifier is owed: it follows as a step of its own, drawn like the first.
    const second = twice.length ? {pending: 1, owed: {side: side || null, minLevel}} : {};
    if (twice.length) assumed.push('the two modifiers of a Greater Exaltation are drawn one after the other');
    return {assumed, results: pool.map(c => Object.assign(blank(rarity), {p: c.weight / total, added: {id: c.id, tier: c.tier, crafted: false}}, second))};
  }

  if (act === 'annul') {
    // [item] "Removes a random modifier from an item"; used on a Magic or Rare item.
    if (item.rarity !== 'magic' && item.rarity !== 'rare') return refuse('wrong-rarity', 'Orb of Annulment needs a Magic or Rare item.');
    // [glossary: Fractured Modifiers] "It cannot be removed or altered."
    const can = item.mods.filter(m => !m.fractured && (!side || sideOf(item, m) === side));
    if (!can.length) return refuse('nothing-to-remove', 'No modifier the Orb of Annulment can remove' + (side ? ` on the ${side} side.` : '.'));
    if (can.length > 1) assumed.push('each removable modifier is equally likely to be the one removed');
    return {assumed, results: even(can.map(m => Object.assign(blank(item.rarity), {removed: m})))};
  }

  if (act === 'fracture') {
    // [item] a Rare item with "at least 4 Fracturable modifiers"; "Cannot be used on Fractured items".
    if (item.rarity !== 'rare') return refuse('wrong-rarity', 'Fracturing Orb needs a Rare item.');
    if (item.mods.some(m => m.fractured)) return refuse('already-fractured', 'Cannot be used on Fractured items.');
    // [glossary: Desecrated Modifiers; notes 1.0.0] desecrated modifiers cannot be fractured and do not count.
    const can = item.mods.filter(m => !isDesecrated(item, m));
    // [glossary: Crafted Modifiers] crafted modifiers "otherwise behave identically to other Modifiers", so one counts
    // toward the four and can be the one fractured (question B3; the text, not a test in game).
    if (item.mods.some(m => m.crafted)) assumed.push('a crafted modifier is fracturable like any other (the glossary; not tested in game for this orb)');
    if (can.length < 4) return refuse('needs-4-fracturable', 'Fracturing Orb needs at least 4 fracturable modifiers.');
    assumed.push('each fracturable modifier is equally likely to be the one fractured');     // guides; the game does not say
    return {assumed, results: even(can.map(m => Object.assign(blank('rare'), {fractured: m})))};
  }

  // ---- essences ----
  // [glossary: Crafted Modifiers] the modifier an essence guarantees is a Crafted modifier, and an item has one at most.
  // [message] "This item already has a crafted Mod": the essence is refused, it does not replace the old one.
  if (essence.length > 1 || essence[0].oneOfSeveral) return unsettled('several-outcomes', `${others[0]} gives one of several modifiers on this base; the chances are not published.`);
  const out = essence[0], add = {id: out.id, tier: out.tier, crafted: true}, addSide = sideOf(item, add);
  const needs = act === 'upgrade' ? 'magic' : 'rare';                                    // [notes 0.3.0] which essences work on which rarity
  if (item.rarity !== needs) return refuse('wrong-rarity', `${others[0]} needs a ${needs} item.`);
  if (item.mods.filter(m => m.crafted).length >= craftedLimit(item)) return refuse('second-crafted', 'This item already has a crafted modifier.');
  // [message] "This item already has a mod of this type". [players] For a swap this holds even when the modifier of
  // that group is the one the essence would remove (two first-hand reports, patches 0.4 and 0.5).
  const groups = new Set(rawOf(item, add).groups || []);
  if (item.mods.some(m => m.id === add.id) || groupsOn(item).some(g => groups.has(g))) return refuse('same-group', 'This item already has a modifier of this type.');
  // [open: question B6] whether an essence works when its modifier's level is above the item's level.
  if (levelOf(item, add) > item.itemLevel) return unsettled('B6', `${others[0]} gives a modifier of level ${levelOf(item, add)} on an item of level ${item.itemLevel}; not confirmed that this works.`);

  if (act === 'upgrade') {
    // [notes 0.3.0] "Lesser, Normal, and Greater Essences can upgrade a Magic item to Rare, adding a guaranteed modifier."
    if (onSide(item, addSide).length >= limits(item, 'rare')[addSide]) return refuse('no-open-slot', `No open ${addSide} slot for the essence's modifier.`);
    return {assumed, results: [Object.assign(blank('rare'), {p: 1, added: add})]};
  }
  // [notes 0.3.0] Perfect and corrupted essences "remove a random modifier and augments a Rare item with a new guaranteed
  // modifier". [players] One is always removed, even with open slots. [glossary] Not a fractured one.
  let can = item.mods.filter(m => !m.fractured && (!side || sideOf(item, m) === side));
  // [players] The new modifier still needs a slot on its own side. If that side is full the removed modifier comes
  // from it, and a Crystallisation omen that points at the other side makes the game refuse.
  if (onSide(item, addSide).length >= lim[addSide]) {
    if (side && side !== addSide) return refuse('omen-points-away', 'The essence cannot be applied: its own side is full and the omen removes from the other side.');
    can = can.filter(m => sideOf(item, m) === addSide);
  }
  if (!can.length) return refuse('nothing-to-remove', 'No modifier the essence can remove' + (side ? ` on the ${side} side.` : '.'));
  if (can.length > 1) assumed.push('each removable modifier is equally likely to be the one replaced');
  return {assumed, results: even(can.map(m => Object.assign(blank('rare'), {removed: m, added: add})))};
}

// The item after one result. The item passed in is not changed.
function after(item, result) {
  if (result.reset) return Object.assign({}, item, {rarity: 'normal', mods: [], corrupted: false, sanctified: false, mirrored: false, pending: 0, owed: null});
  if (result.again) return Object.assign({}, item, {rarity: result.again.rarity, mods: result.again.mods.map(m => Object.assign({}, m)),
    corrupted: !!result.again.corrupted, sanctified: !!result.again.sanctified, mirrored: !!result.again.mirrored, pending: 0, owed: null});
  const kept = result.cleared ? [] : item.mods.filter(m => m !== result.removed);
  const mods = kept.map(m => m === result.fractured ? Object.assign({}, m, {fractured: true}) : Object.assign({}, m));
  if (result.added) mods.push({id: result.added.id, tier: result.added.tier, crafted: !!result.added.crafted, fractured: false});
  return Object.assign({}, item, {rarity: result.rarity, mods, pending: result.pending || 0, owed: result.pending > 0 ? result.owed || null : null});
}

module.exports = {limits, problems, rollPool, use, after, actOf, essenceOutcomes, ORBS, OMENS, NEXT_OWED, NEW_BASE, SAME_ITEM};
