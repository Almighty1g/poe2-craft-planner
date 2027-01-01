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
     B6  does an essence give its modifier on an item whose level is below that modifier's level? Taken as yes, on a
         player's first-hand report [players: official forum, thread 4020634, 27 November 2026, patch 0.5]: a Greater
         Essence of Abrasion on a weapon from Act 2 gave it "Requires Level 48". That is 80 per cent of 60, the level
         of the modifier this essence gives; no weapon from Act 2 is of item level 60. Two guides say that the item's
         level limits essences, without a test. The essences' own texts name no level, where the tools that have such
         a limit show one ("Minimum Modifier Level", "Maximum Item Level"). Not tested in 1.0.
*/

// ---------- how many modifiers fit ----------
// [glossary: Item Rarity] "Magic items can have up to 2 Modifiers - 1 Prefix and 1 Suffix. Rare items can have up
// to 6 Modifiers - 3 Prefixes and 3 Suffixes." A Normal item has none. [players] A Rare jewel holds 2 and 2.
// [glossary: Changes to Allowed Modifier Count] "Changes to the number of Prefixes or Suffixes allowed on an item are applied
// to the base limit imposed by the item's Rarity. For example: An item with +1 Suffix Modifier allowed can have 1 Prefix and 2
// Suffixes when Magic, or 3 Prefixes and 4 Suffixes when Rare. An item with -1 Prefix Modifier allowed and -1 Suffix Modifier
// allowed can have no Prefixes or Suffixes when Magic, and 2 Prefixes and 2 Suffixes when Rare"
// [item] The bases that have such a line as a modifier of their own, with the numbers of the line: prefixes, suffixes. (A Penumbra
// Ring: "+2 Prefix Modifiers allowed", "-2 Suffix Modifiers allowed"; the owner's ring is one.) Typed in from the texts of these
// bases as Path of Building has them (v0.28.0); the planner's own list is made from the client's table.
const ALLOWED = {
  'Dusk Ring': [1, -1], 'Gloam Ring': [-1, 1], 'Penumbra Ring': [2, -2], 'Tenebrous Ring': [-2, 2],
  'Dusk Amulet': [1, -1], 'Gloam Amulet': [-1, 1], 'Penumbra Amulet': [2, -2], 'Tenebrous Amulet': [-2, 2],
  'Twisted Amulet': [-1, 0], 'Distorted Amulet': [0, -1], 'Lament Amulet': [-1, 0], 'Portent Amulet': [0, -1], 'Absent Amulet': [-1, -1],
};
// [players] A Penumbra Ring is only found as a Rare item: the planner's owner, in the game, 29 December 2026. [assumed] So are the seven other bases that the game's files put in one
// family with it: the Dusk, Gloam and Tenebrous rings, and the amulets of the four names. Nobody has a Normal one, so there is none to start over on. (This list is the checker's own.)
const ONLY_RARE = new Set(['Dusk', 'Gloam', 'Penumbra', 'Tenebrous'].flatMap(n => [n + ' Ring', n + ' Amulet']));
// item.type: the name of the item's base where that is one of these; item.plusSuffix: 1 with the rune Serle's Triumph.
function limits(item, rarity = item.rarity) {
  if (rarity === 'normal') return {prefix: 0, suffix: 0};
  const side = rarity === 'rare' ? (item.base.jewel ? 2 : 3) : 1, [prefixes, suffixes] = ALLOWED[item.type] || [0, 0];
  return {prefix: Math.max(0, side + prefixes), suffix: Math.max(0, side + suffixes + (item.plusSuffix || 0))};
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
// [client table of the bones; glossary: Maximum Item Level, Minimum Modifier Level] A bone desecrates the items of
// its kind: Jawbone weapons and quivers, Rib armour (shields, bucklers and foci among it), Collarbone amulets, rings
// and belts, Cranium jewels. Gnawed: "You cannot use this currency on items above this level" (64). Ancient:
// Minimum Modifier Level 40, so not on an item below item level 40.
const BONES = {};
for (const [bone, kind] of [['Jawbone', 'weapon'], ['Rib', 'armour'], ['Collarbone', 'jewellery']]) {
  BONES['Gnawed ' + bone] = {kind, maxItemLevel: 64, minLevel: 0};
  BONES['Preserved ' + bone] = {kind, maxItemLevel: null, minLevel: 0};
  BONES['Ancient ' + bone] = {kind, maxItemLevel: null, minLevel: 40};
}
BONES['Preserved Cranium'] = {kind: 'jewel', maxItemLevel: null, minLevel: 0};
// Which kind of item a base is, for the bones: from the base's name in the raw data. Each kind is listed; a base
// that is in none of the lists has no bone here.
function boneKind(base) {
  const n = base.name.toLowerCase();
  if (base.jewel) return 'jewel';
  if (/\b(amulet|ring|belt)\b/.test(n)) return 'jewellery';
  if (/\b(body armour|helmet|gloves|boots|shield|buckler|focus|foci|mail)\b/.test(n)) return 'armour';
  if (/\b(claw|dagger|sword|axe|mace|sceptre|wand|bow|staff|warstaff|quarterstaff|spear|flail|crossbow|quiver|talisman|trap)\b/.test(n)) return 'weapon';
  return null;
}
// Two steps that are not items. An Orb of Alchemy gives four modifiers at once, an Exalted Orb with Omen of Greater
// Exaltation two; they are checked one at a time, the first with the orb and each further one as a step of its own
// that must follow at once (NEXT_OWED; item.pending counts them, item.owed says on which side and from which
// minimum level they are drawn when that is not "anywhere, any level").
// Starting over is putting the item aside and taking a fresh Normal base of the same kind, or another item like the
// one the craft started from (a bought Magic base with a chosen modifier, a base with a fractured modifier). Both
// are the planner's own steps, not the game's: what they need is a price, which is none of the checker's business.
const NEXT_OWED = 'Next modifier the orb owes', NEW_BASE = 'New base', SAME_ITEM = 'Another item like the starting one';
// The reveal of an Unrevealed Desecrated modifier is a step too; it uses up nothing but an omen, if one is active.
// [Well of Souls] "Place an item with an Unrevealed Desecrated Modifier into the slot to reveal its options, then
// select one to be placed on the item."
const REVEAL = 'Reveal at the Well of Souls';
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
  // [item] "your next Desecration attempt adds only a prefix / only a suffix".
  'Omen of Sinistral Necromancy': {goesWith: 'desecrate', side: 'prefix'},
  'Omen of Dextral Necromancy': {goesWith: 'desecrate', side: 'suffix'},
  // [item] "your next Weapon or Jewellery Desecration attempt will guarantee a random Ulaman / Amanamu / Kurgal modifier".
  'Omen of the Sovereign': {goesWith: 'desecrate', lord: 'Ulaman'},
  'Omen of the Liege': {goesWith: 'desecrate', lord: 'Amanamu'},
  'Omen of the Blackblooded': {goesWith: 'desecrate', lord: 'Kurgal'},
  // [item] "the next time you reveal Desecrated modifiers you can reroll the options once".
  'Omen of Abyssal Echoes': {goesWith: 'reveal'},
  // [item] "your next Orb of Annulment removes only Desecrated modifiers".
  'Omen of Light': {goesWith: 'annul', onlyDesecrated: true},
};

// ---------- Liquid Emotions ----------
// [item] "Removes a random modifer and Augments a Rare Basic Jewel with a new guaranteed Crafted modifier"; the Ancient
// ones: "... a Rare Time-Lost Jewel ...". [client strings] basic ones "cannot be used on Time-Lost Jewels", Ancient ones
// "can only be used on Time-Lost Jewels". What each adds on which jewel is in the raw data, as for the essences.
const EMOTION = /^(Ancient )?(Diluted |Concentrated |Potent )?Liquid (Ire|Guilt|Greed|Paranoia|Envy|Disgust|Despair|Fear|Suffering|Isolation|Melancholy|Ferocity|Contempt)$/;

// ---------- Forgemarks ----------
// [item] the three Irons: "Applies a (Greater / Perfect) Forgemark in place of a modifier of your choice on a Weapon
// or Quiver"; the three Hides: "... on an Armour or Belt"; the three Golds: "... on an Amulet or Ring"; Raw
// Bloodstone: "... on a Jewel" ("left click a rare jewel").
// [item boxes] the plain ones of the first three kinds: "Maximum Item Level: 64"; the Greater ones "Minimum Modifier
// Level: 35", the Perfect ones 50. Raw Bloodstone shows no such line.
const MARKS = {
  'Crimson Iron': {kind: 'weapon', grade: 'plain', maxItemLevel: 64}, 'Sanguine Iron': {kind: 'weapon', grade: 'greater', minLevel: 35}, 'Sovereign Iron': {kind: 'weapon', grade: 'perfect', minLevel: 50},
  'Scarlet Hide': {kind: 'armour', grade: 'plain', maxItemLevel: 64}, 'Incurable Hide': {kind: 'armour', grade: 'greater', minLevel: 35}, 'Undying Hide': {kind: 'armour', grade: 'perfect', minLevel: 50},
  'Vermilion Gold': {kind: 'jewellery', grade: 'plain', maxItemLevel: 64}, 'Auric Gold': {kind: 'jewellery', grade: 'greater', minLevel: 35}, 'Eternal Gold': {kind: 'jewellery', grade: 'perfect', minLevel: 50},
  'Raw Bloodstone': {kind: 'jewel', grade: 'plain'},
  // [item] "Apply an Upgrading Forgemark to a modifier of your choice on a Weapon or Quiver, allowing you to upgrade the
  // tier of the modifier at the Reforging Bench"; "... on an Armour or Belt"; "... on an Amulet or Ring". [glossary:
  // Upgrading Forgemarks] "cannot be used on items higher than item level 35".
  'Sanguar Resin': {kind: 'weapon', grade: 'upgrading', maxItemLevel: 35}, 'Sanguar Thread': {kind: 'armour', grade: 'upgrading', maxItemLevel: 35}, 'Sanguar Oil': {kind: 'jewellery', grade: 'upgrading', maxItemLevel: 35},
};
// ---------- Bloodvials ----------
// [item] "Applies a Bloodmark in place of a suffix modifier of your choice on a Weapon" (Bloodvial of Komaki), "... on an Armour
// Item" (Bloodvial of Eldra), "... on an Amulet or Ring" (Bloodvial of Rithva), "... on an Amulet or Belt" (Bloodvial of Sevira).
// [item, the controller's directions] "on a rare weapon", "on a rare armour or belt", "on a rare amulet or ring".
// [glossary: Bloodmark] "Bloodmarks behave identically to Forgemarks, but transform into exclusive Bloodforged Modifiers when the
// item is Reforged. An item may only have a single Bloodmark." [message] "Cannot have more than 1 Bloodmark modifier."
// [client table] every vial has a Minimum Modifier Level of 65. The Bloodforged modifiers are the ones that carry the vial's tag; in
// the raw data such a modifier has blood, the vials that give it on that base, and it is a suffix of level 65 that never rolls.
// [client table] the classes of item a vial is for have no belt among the armour (Eldra), and no quiver among the weapons (Komaki).
const VIALS = {
  'Bloodvial of Komaki': {fits: base => boneKind(base) === 'weapon' && !/\bquiver\b/i.test(base.name), minLevel: 65},
  'Bloodvial of Eldra': {fits: base => boneKind(base) === 'armour', minLevel: 65},
  'Bloodvial of Rithva': {fits: base => /^(amulet|ring)$/i.test(base.name), minLevel: 65},
  'Bloodvial of Sevira': {fits: base => /^(amulet|belt)$/i.test(base.name), minLevel: 65},
};
// The Bloodforged modifiers of a vial on a base, from the raw data.
const bloodforged = (base, vial) => base.mods.filter(raw => (raw.blood || []).includes(vial));
// The Reforge is done at a bench and uses nothing up.
const REFORGE = 'the Reforging Bench';

// ---------- reading the raw data ----------
const INDEX = new WeakMap();        // per base: modifier id -> its raw record
const rawOf = (item, m) => {
  let byId = INDEX.get(item.base);
  if (!byId) INDEX.set(item.base, byId = new Map(item.base.mods.map(x => [x.id, x])));
  const raw = byId.get(m.id);
  if (!raw) throw new Error(`modifier ${m.id} is not in the data for ${item.base.name}`);
  return raw;
};
// Two modifiers of an item are not in the data, because nobody can say which modifier they are: an Unrevealed
// Desecrated modifier ({unrevealed: true, side, lord, minLevel}) and a revealed desecrated modifier that is not the
// one the craft wants ({unknownDesecrated: true, side}). Both hold a slot on their side and count as desecrated;
// their group and level are not known.
// A third one is a Forgemark ({mark: grade, side, fractured: true}): an unfinished modifier that holds the slot of the one it replaced. [a real
// item of patch 1.0] It is shown as a Fractured Suffix Modifier, next to two other suffixes.
// An Upgrading Forgemark is on a modifier that stays what it is ({mark: 'upgrading', side, keeps: {id, tier}}): its group
// is still on the item.
// A fourth one is a modifier of an item in the player's hand that nobody could name ({stranger: true, side, desecrated}): a line
// of its text that is in no list. It holds a slot on its side; it is crafted, fractured or desecrated as the text says.
const unnamed = m => !!(m.unrevealed || m.unknownDesecrated || m.mark || m.stranger);
const sideOf = (item, m) => unnamed(m) ? m.side : rawOf(item, m).type;
// The level of a modifier is that of its tier. [client: EssenceMods, Mods] What an essence or alloy gives is, for a few of them, a modifier of its
// own with the words and numbers of a tier that rolls and another level: Perfect Essence of Sorcery's +2 on a wand has level 72, the roll 35. On an
// item the two differ in that the essence's is crafted.
const levelOf = (item, m) => {
  if (unnamed(m)) return null; const raw = rawOf(item, m), giver = m.crafted ? (raw.ess || []).find(e => e.ti === m.tier) : undefined;
  return giver ? giver.lvl : raw.tiers[m.tier].ilvl;
};
// [items] An ordinary modifier of the base can be on an item as a desecrated one ({id, tier, desecrated: true}): it came from a reveal.
// Three of the owner's items have one ("Desecrated Suffix Modifier": the plain rarity suffix of amulets).
const isDesecrated = (item, m) => m.mark ? false : m.stranger ? !!m.desecrated : unnamed(m) || !!m.desecrated || !!rawOf(item, m).des;
const onSide = (item, side) => item.mods.filter(m => sideOf(item, m) === side);
const groupsOn = item => item.mods.flatMap(m => m.keeps ? rawOf(item, m.keeps).groups || [] : unnamed(m) ? [] : rawOf(item, m).groups || []);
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
  // [glossary: Bloodmark] "An item may only have a single Bloodmark", and no mark goes on an item with a Fractured modifier: so an
  // item has one Bloodforged modifier at most, and that one is fractured ([bench] "Reforge it to Fracture its Forgemarks").
  const bloody = item.mods.filter(m => !unnamed(m) && rawOf(item, m).blood);
  if (bloody.length + item.mods.filter(m => m.mark === 'blood').length > 1) out.push({rule: 'second-bloodforged', text: 'more than one Bloodmark or Bloodforged modifier'});
  if (bloody.some(m => !m.fractured)) out.push({rule: 'bloodforged-not-fractured', text: 'a Bloodforged modifier that is not fractured'});
  // A modifier cannot roll above the item's level. An essence's modifier is an exception [players: question B6].
  // [players: three sources] So is one that an Upgrading Forgemark lifted: fractured, on an item of level 35 at most, and
  // of a tier just above one that the item's level allows.
  const lifted = m => { const below = m.fractured && item.itemLevel <= 35 && rawOf(item, m).tiers[m.tier + 1]; return !!below && below.ilvl <= item.itemLevel; };
  for (const m of item.mods) if (!m.crafted && !unnamed(m) && levelOf(item, m) > item.itemLevel && !lifted(m))
    out.push({rule: 'above-item-level', text: `${rawOf(item, m).name} needs item level ${levelOf(item, m)}, the item is ${item.itemLevel}`});
  return out;
}

// ---------- a random roll ----------
// The modifiers a random roll can give, each with its weight. side: null, "prefix" or "suffix".
function rollPool(item, {side = null, minLevel = 0, rarity = item.rarity} = {}) {
  const lim = limits(item, rarity), taken = new Set(groupsOn(item)), ids = new Set(item.mods.filter(m => !unnamed(m)).map(m => m.id)), out = [];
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
  if (tools.some(t => RUNES[t])) return 'socket';
  if (tools.some(t => CATALYSTS[t])) return 'quality';
  if (tools.length === 1 && tools[0] === NEW_BASE) return 'restart';
  if (tools.length === 1 && tools[0] === SAME_ITEM) return 'rebuy';
  if (tools.includes(REVEAL)) return 'reveal';
  if (tools.includes(REFORGE)) return 'reforge';
  if (tools.some(t => FLUXES[t])) return 'flux';
  if (tools.some(t => MARKS[t] || VIALS[t])) return 'mark';
  if (tools.some(t => BONES[t])) return 'desecrate';
  if (tools.length === 1 && tools[0] === NEXT_OWED) return 'owed-next';
  const orb = tools.find(t => ORBS[t]);
  if (orb) return ORBS[orb].act;
  const essence = tools.find(t => !OMENS[t]), outcomes = essence ? essenceOutcomes(item.base, essence) : [];
  return outcomes.length ? (outcomes[0].kind === 'u' ? 'upgrade' : 'swap') : null;
}

// ---------- Fluxes ----------
// [item] Blazing Flux: "Transforms a random Cold or Lightning Resistance modifier on an item to an equivalent Fire Resistance modifier", "on a magic or rare item";
// Chilling and Crackling the same for cold and lightning, Void Flux any of the three to chaos.
const FLUXES = {'Blazing Flux': 'Fire', 'Chilling Flux': 'Cold', 'Crackling Flux': 'Lightning', 'Void Flux': 'Chaos'};
// [table in the game's files, by its numbers; that the Fluxes go by it is a reading] What an elemental resistance that starts at so many per cent becomes as a chaos one. The
// three elements have the same numbers in every tier, and each keeps its own.
const TO_CHAOS = {41: 24, 36: 20, 31: 20, 26: 16, 21: 16, 16: 12, 11: 8, 6: 4}, FIRST = t => Number(/\d+/.exec(t.val)[0]);
const SINGLE = /^\+#% to (Maximum )?(Fire|Cold|Lightning|Chaos) Resistance$/, DOUBLE = /^\+#% to (Fire|Cold|Lightning) and Chaos Resistances$/;
function flux(item, tools) {
  const to = FLUXES[tools.find(t => FLUXES[t])]; if (tools.length !== 1) return refuse('one-tool', 'A step uses exactly one Flux; no omen changes it.');
  if (item.rarity !== 'magic' && item.rarity !== 'rare') return refuse('wrong-rarity', 'A Flux needs a Magic or Rare item.');
  // [glossary: Fractured Modifiers] "It cannot be removed or altered."
  const can = [], free = item.mods.filter(m => !m.fractured); if (!item.base.mods.some(r => !r.des && r.name === `+#% to ${to} Resistance` && r.tiers.length > 1)) return refuse('not-for-this-item', 'No such resistance is on this kind of item.');
  // [not settled] Whether a desecrated modifier with a resistance is among those that a Flux can take, and what one is that nobody can name.
  if (free.some(m => m.stranger || m.unknownDesecrated || !unnamed(m) && isDesecrated(item, m) && (d => d && d[1] !== to || !DOUBLE.test(rawOf(item, m).name) && (s => s && s[2] !== to && s[2] !== 'Chaos')(SINGLE.exec(rawOf(item, m).name)))(DOUBLE.exec(rawOf(item, m).name))))
    return unsettled('flux-beside', 'Whether a Flux can take a desecrated modifier with a resistance is not known.');
  let taken = false; for (const m of free) {
    if (unnamed(m) || isDesecrated(item, m)) continue; const raw = rawOf(item, m), is = SINGLE.exec(raw.name); if (!is || is[2] === to || is[2] === 'Chaos') continue;
    const name = `+#% to ${is[1] || ''}${to} Resistance`, other = item.base.mods.find(r => !r.des && !r.essOnly && r.name === name), at = FIRST(raw.tiers[m.tier]), want = to === 'Chaos' && !is[1] ? TO_CHAOS[at] : at;
    // [notes 1.0.0] they "can no longer create multiple modifiers of the same type". What happens instead is not said.
    if (item.mods.some(x => !unnamed(x) && rawOf(item, x).name === name) || groupsOn(item).some(g => (other.groups || []).includes(g))) { taken = true; continue; }
    can.push({m, id: other.id, tier: other.tiers.findIndex(t => FIRST(t) === want)});
  }
  if (taken) return unsettled('flux-type-there', 'The item has a resistance of the kind that the Flux makes. What it then does is not known.');
  if (!can.length) return refuse('nothing-to-convert', 'No resistance on the item that this Flux can change.');
  if (can.some(c => levelOf(item, {id: c.id, tier: c.tier}) > item.itemLevel)) return unsettled('flux-above-level', 'Whether a Flux can make a modifier above the item\'s level is not known.');
  // [notes 1.0.0] "a single random modifier". [glossary: Crafted Modifiers] they "otherwise behave identically to other Modifiers"; [assumed] a changed one is still crafted.
  const assumed = ['a Flux goes by the table in the game\'s files that pairs the resistances']; if (can.length > 1) assumed.push('each resistance that the Flux can change is equally likely to be the one'); if (can.some(c => c.m.crafted)) assumed.push('a crafted modifier that a Flux has changed is still a crafted one');
  return {assumed, results: even(can.map(c => Object.assign(blank(item.rarity), {removed: c.m, added: {id: c.id, tier: c.tier, crafted: !!c.m.crafted}})))};
}

// ---------- Forgemarks ----------
// A mark on the modifier the player chose (chosen: one of item.mods), or the Reforge.
function forgemark(item, tools, chosen) {
  const reforge = tools.includes(REFORGE);
  if (tools.length !== 1) return refuse('one-tool', 'A step uses exactly one Forgemark currency, or is the Reforge; no omen changes either.');
  const marks = item.mods.filter(m => m.mark);
  if (reforge) {
    // [glossary: Forgemarks] "Reforging the item ... will transform each Forgemark into a new Fractured Modifier from
    // the pool of Modifiers that could normally appear on the item." Greater: "with a Minimum Modifier Level of 35",
    // Perfect: 50. All marks go in one Reforge; here they are taken one at a time: the Upgrading ones first (by side,
    // then by modifier), then prefixes before suffixes, and on a side plain before Greater before Perfect.
    const rank = m => (m.side === 'prefix' ? 0 : 3) + ['plain', 'greater', 'perfect'].indexOf(m.mark);
    const raising = marks.filter(m => m.keeps).sort((a, b) => (a.side === b.side ? (a.keeps.id < b.keeps.id ? -1 : 1) : a.side === 'prefix' ? -1 : 1))[0];
    // [glossary: Upgrading Forgemarks] they "do not roll a new modifier when Reforging the item, but instead upgrades the
    // tier of the Forgemarked modifiers by 1 level"; [bench] "Reforge it to Fracture its Forgemarks".
    if (raising) { const {id, tier} = raising.keeps, above = rawOf(item, raising.keeps).tiers[tier - 1].ilvl > item.itemLevel;
      return {assumed: above ? ['an Upgrading Forgemark can lift a modifier to a tier above the item\'s level'] : [], results: [Object.assign(blank(item.rarity), {p: 1, removed: raising, added: {id, tier: tier - 1, crafted: false, fractured: true}})]}; }
    const next = marks.filter(m => m.mark !== 'blood').sort((a, b) => rank(a) - rank(b))[0] || marks.find(m => m.mark === 'blood');
    if (!next) return refuse('nothing-to-reforge', 'The item has no Forgemark.');
    const rest = Object.assign({}, item, {mods: item.mods.filter(m => m !== next)});
    // [glossary: Bloodmark] a Bloodmark turns "into exclusive Bloodforged Modifiers": one of its vial's, fractured like any reforged
    // modifier. It is taken last here. Which one comes, no text says: every modifier of the vial that can be on the item is a result,
    // and its chance is not known (oddsUnknown; p is an even share, as a stand-in). [message] one whose kind is on the item cannot come.
    if (next.mark === 'blood') {
      const taken = new Set(groupsOn(rest)), can = bloodforged(item.base, next.vial).filter(raw => !(raw.groups || []).some(g => taken.has(g)));
      if (!can.length) return refuse('nothing-can-come', 'Every Bloodforged modifier of this vial is of a kind that is on the item.');
      return {assumed: ['a Bloodmark is turned after the Forgemarks', 'a Bloodforged modifier of a kind that is on the item cannot come', 'which of the vial\'s modifiers comes: the chances are not published'], oddsUnknown: true,
        results: can.map(raw => Object.assign(blank(item.rarity), {p: 1 / can.length, removed: next, added: {id: raw.id, tier: 0, crafted: false, fractured: true}}))};
    }
    const pool = rollPool(rest, {side: next.side, minLevel: next.mark === 'greater' ? 35 : next.mark === 'perfect' ? 50 : 0, rarity: 'rare'}), total = pool.reduce((n, c) => n + c.weight, 0);
    if (!(total > 0)) return refuse('nothing-can-roll', 'No modifier is left that can roll in the place of the Forgemark.');
    // Not said by any text: on which side the new modifier comes, and with which chances.
    return {assumed: ['the new modifier comes on the side of the modifier that was marked', 'the usual weights decide which modifier it is', 'several Forgemarks are turned one after another'],
      results: pool.map(c => Object.assign(blank(item.rarity), {p: c.weight / total, removed: next, added: {id: c.id, tier: c.tier, crafted: false, fractured: true}}))};
  }
  // A Bloodvial. What the glossary says of Forgemarks holds for its mark as well ("behave identically"): a Rare item, none with a
  // Fractured modifier, never on another mark.
  const vial = VIALS[tools[0]];
  if (vial) {
    if (item.rarity !== 'rare') return refuse('mark-on-other-rarity', `${tools[0]} is applied to a rare item.`);
    if (!vial.fits(item.base) || !bloodforged(item.base, tools[0]).length) return refuse('wrong-mark', `${tools[0]} is not for a ${item.base.name}.`);
    // [glossary: Minimum Modifier Level] "Currency with a Minimum Modifier Level cannot be used on items with an item level below" it.
    if (item.itemLevel < vial.minLevel) return refuse('item-level-below-minimum', `${tools[0]} needs item level ${vial.minLevel}.`);
    if (item.mods.some(m => m.fractured && !m.mark)) return refuse('fractured-item', 'An item that already has a Fractured modifier cannot be Forgemarked, and a Bloodmark behaves like a Forgemark.');
    if (!chosen || !item.mods.includes(chosen)) return refuse('no-modifier-chosen', 'A Bloodmark replaces a suffix of your choice: none of this item\'s was chosen.');
    if (chosen.mark) return refuse('mark-on-mark', 'A Bloodmark cannot be applied to a mark.');
    if (chosen.crafted) return unsettled('mark-on-crafted', 'Whether a Bloodmark can replace a crafted modifier is not known.');
    if (isDesecrated(item, chosen)) return unsettled('mark-on-desecrated', 'Whether a Bloodmark can replace a desecrated modifier is not known.');
    // [item] "in place of a suffix modifier of your choice".
    if (sideOf(item, chosen) !== 'suffix') return refuse('bloodmark-on-prefix', 'A Bloodmark is applied in place of a suffix.');
    // [glossary: Bloodmark] "An item may only have a single Bloodmark."
    if (item.mods.some(m => m.mark === 'blood')) return refuse('second-bloodmark', 'Cannot have more than 1 Bloodmark modifier.');
    return {assumed: [], results: [Object.assign(blank(item.rarity), {p: 1, removed: chosen, added: {mark: 'blood', side: 'suffix', fractured: true, vial: tools[0]}})]};
  }
  const mark = MARKS[tools[0]];
  // [item, the controller's directions] "on a rare weapon", "on a rare armour or belt", "on a rare amulet or ring", "on a
  // rare jewel" to apply it: every Forgemark currency says so there.
  if (item.rarity !== 'rare') return refuse('mark-on-other-rarity', `${tools[0]} is applied to a rare item.`);
  const kind = boneKind(item.base), belt = /\bbelt\b/i.test(item.base.name);
  if (!kind) return unsettled('item-kind', `Which Forgemark currency a ${item.base.name} takes is not known here.`);
  // [item] a belt takes the armour's currency. [client table] belts are listed with amulets and rings as well.
  if (belt && mark.kind === 'jewellery') return unsettled('gold-on-belt', 'The Golds say "on an Amulet or Ring"; the client lists belts for them too.');
  if (mark.kind !== (belt ? 'armour' : kind)) return refuse('wrong-mark', `${tools[0]} is not for a ${item.base.name}.`);
  if (mark.maxItemLevel != null && item.itemLevel > mark.maxItemLevel) return refuse('item-level-above-maximum', `${tools[0]} cannot be used on an item above item level ${mark.maxItemLevel}.`);
  // [glossary: Minimum Modifier Level] "Currency with a Minimum Modifier Level cannot be used on items with an item level below" it.
  if (item.itemLevel < (mark.minLevel || 0)) return refuse('item-level-below-minimum', `${tools[0]} needs item level ${mark.minLevel}.`);
  // [glossary: Forgemarks] "you cannot Forgemark an item that already has a Fractured Modifier." (Another mark is shown as one too, but "there
  // is no limit to the number of Forgemarks an item can have".)
  if (item.mods.some(m => m.fractured && !m.mark)) return refuse('fractured-item', 'An item that already has a Fractured modifier cannot be Forgemarked.');
  if (!chosen || !item.mods.includes(chosen)) return refuse('no-modifier-chosen', 'A Forgemark replaces a modifier of your choice: none of this item\'s was chosen.');
  // [message] "Cannot be applied to Forgemark modifiers."
  if (chosen.mark) return refuse('mark-on-mark', 'A Forgemark cannot be applied to a Forgemark.');
  // Not found for the replacing marks: a crafted modifier. Reported by players, in no game text: a desecrated one.
  if (chosen.crafted) return unsettled('mark-on-crafted', 'Whether a Forgemark can replace a crafted modifier is not known.');
  if (isDesecrated(item, chosen)) return unsettled('mark-on-desecrated', 'A Forgemark on a desecrated modifier is reported by players and is in no game text.');
  if (mark.grade === 'upgrading') {
    // [client string] "Selected modifier is already at the highest possible tier." [guide, tried in game] The window lists
    // prefixes and suffixes.
    if (chosen.tier === 0) return refuse('highest-tier', 'Selected modifier is already at the highest possible tier.');
    return {assumed: [], results: [Object.assign(blank(item.rarity), {p: 1, removed: chosen, added: {mark: 'upgrading', side: sideOf(item, chosen), keeps: {id: chosen.id, tier: chosen.tier}}})]};
  }
  // [client: Mods] a prefix can be chosen: the marks themselves are in the table of modifiers, as prefixes and as suffixes. (One wiki says
  // suffixes only.)
  return {assumed: [], results: [Object.assign(blank(item.rarity), {p: 1, removed: chosen, added: {mark: mark.grade, side: sideOf(item, chosen), fractured: true}})]};
}

// ---------- runes that raise a limit ----------
// [item] Serle's Triumph: "+1 Suffix Modifier allowed"; Astrid's Creativity: "Can have 1 additional Crafted Modifier";
// both "Place into an empty Augment Socket in any Equipment". [glossary: Socket-bound Augments] "Once Socketed, they
// cannot be removed, replaced or extracted by any means." [notes 1.0.0] Astrid's Creativity is Socket-bound too.
// [client table] Limited to 1. [notes 0.5.4] Neither can be socketed into a Corrupted or Sanctified item.
const RUNES = {"Serle's Triumph": 'plusSuffix', "Astrid's Creativity": 'plusCrafted'};
// [item] Artificer's Orb: "Adds an Augment Socket to a Martial Weapon, wand, staff or Armour".
const ARTIFICER = "Artificer's Orb";
// [guides, four that agree] At most two sockets on body armour and two-handed weapons, one on other weapons and armour.
// [glossary: Martial Weapons] axes, bows, claws, crossbows, daggers, flails, maces, quarterstaves, spears, swords, talismans, traps.
function socketRoom(base) {
  const n = base.name.toLowerCase(), kind = boneKind(base);
  if (base.jewel || kind === 'jewellery' || /quiver/.test(n) || !kind) return 0;
  return /body armour|grasping mail|two hand|\bbow\b|crossbow|staff|talisman/.test(n) ? 2 : 1;
}
// An Artificer's Orb and one of the runes, as one step: the socket and what fills it.
function socketRune(item, tools) {
  const runes = tools.filter(t => RUNES[t]);
  if (runes.length !== 1 || tools.length !== 2 || !tools.includes(ARTIFICER)) return refuse('one-tool', 'The step is one Artificer\'s Orb and one rune.');
  const field = RUNES[runes[0]], filled = (item.plusSuffix || 0) + (item.plusCrafted || 0);
  if (!socketRoom(item.base)) return refuse('no-augment-socket', `A ${item.base.name} cannot have an Augment Socket.`);
  if (item[field]) return refuse('rune-limited-to-one', `${runes[0]} is in the item already.`);
  if (filled >= socketRoom(item.base)) return refuse('no-room-for-a-socket', 'The item has as many Augment Sockets as Artificer\'s Orbs can give it.');
  return {assumed: filled ? ['both runes can be in one item'] : [], results: [Object.assign(blank(item.rarity), {p: 1, socketed: field})]};
}

// ---------- quality on rings and amulets ----------
// [glossary: Quality] "up to a default maximum of 20%"; "Rings and Amulets have a number of possible quality types that provide
// bonuses to specific modifiers on the item." [item, each of the thirteen catalysts] "Adds quality that enhances Life modifiers on
// a ring or amulet / Replaces other quality types" (Life, Mana, Defence, Physical, Fire, Cold, Lightning, Chaos, Attack, Caster,
// Speed, Attribute, Minion). [item: Essence of the Breach] its modifier is "+20% to Maximum Quality".
// [open] How much quality one catalyst adds (guides: 1 to 2 per cent), and what any other step leaves of an item's quality. So a
// step here is "catalysts of one kind, as many as it takes", and after it only starting over is settled.
// (What quality does to a value is no rule about steps. [players] three guides: 1% larger for each 1%; the planner's own, in craft-engine.js.)
const CATALYSTS = {'Flesh Catalyst': 'life', 'Neural Catalyst': 'mana', 'Carapace Catalyst': 'defences', "Uul-Netol's Catalyst": 'physical', "Xoph's Catalyst": 'fire',
  "Tul's Catalyst": 'cold', "Esh's Catalyst": 'lightning', "Chayula's Catalyst": 'chaos', 'Reaver Catalyst': 'attack', 'Sibilant Catalyst': 'caster',
  'Skittering Catalyst': 'speed', 'Adaptive Catalyst': 'attribute', 'Necrotic Catalyst': 'minion'};
const MORE_QUALITY = 'LocalMaximumQuality';            // the family of "+20% to Maximum Quality"
// Grasping Mail has an explicit base implicit allowing catalysts, independently of its armour quality.
const takesCatalysts = base => !base.jewel && /^(ring|amulet|grasping mail)$/i.test(base.name);
// [item] Two rings have a line of their own, "+20% to Maximum Quality" (Breach Ring) and "+25% to Maximum Quality" (Refined Breach
// Ring). item.type: the name of the item's base where that is one of these. This table is the checker's own.
// [items] That line and the essence's modifier add up on a Breach Ring: two real ones have "Quality: +60%" with both on them.
// [open] The same for a Refined Breach Ring (65%): the same stat, no real item seen. They are added here: the checker says what an
// item may have, and must not refuse a real one. A step that needs the sum on a Refined one says that it assumes it.
const OWN_QUALITY = {'Breach Ring': 20, 'Refined Breach Ring': 25}, SUM_SEEN = new Set(['Breach Ring']);
const ownQuality = item => takesCatalysts(item.base) && Object.prototype.hasOwnProperty.call(OWN_QUALITY, item.type || '') ? OWN_QUALITY[item.type] : 0;
const breachQuality = item => item.mods.some(m => !unnamed(m) && !m.mark && (rawOf(item, m).groups || []).includes(MORE_QUALITY)) ? 20 : 0;
const mostQuality = item => 20 + ownQuality(item) + breachQuality(item);
// The most that is certain: the sum where real items show it, else the larger of the two, where an item has both.
const sureQuality = item => SUM_SEEN.has(item.type || '') ? mostQuality(item) : 20 + Math.max(ownQuality(item), breachQuality(item));
// asked: the quality the step is to bring the item to (the planner's 20 or 40; 40 or 60, 45 or 65 on the two rings); without it, the most the item takes.
function catalyse(item, tools, asked) {
  if (tools.length !== 1) return refuse('one-tool', 'A step uses catalysts of one kind.');
  if (!takesCatalysts(item.base)) return refuse('not-a-ring-or-amulet', `A ${item.base.name} cannot take catalyst quality.`);
  const kind = CATALYSTS[tools[0]], has = item.quality && item.quality.kind === kind ? item.quality.percent : 0, most = mostQuality(item), to = asked == null ? most : asked;
  if (to > most) return refuse('more-quality-than-the-item-takes', `This item takes ${most}% quality at most.`);
  if (!(to > has)) return refuse('quality-already-there', 'The item has that much quality of this kind already.');
  return {assumed: ['how many catalysts it takes is not known'].concat(to > sureQuality(item) ? ["the base's own maximum quality and the essence's add up"] : []), results: [Object.assign(blank(item.rarity), {p: 1, quality: {kind, percent: to}})]};
}

// ---------- the Mark of the Abyssal Lord ----------
// The modifier "Bears the Mark of the Abyssal Lord", a prefix or a suffix, which only Essence of the Abyss gives.
const MARK_FAMILY = 'EssenceAbyss';
const isLordsMark = (item, m) => !unnamed(m) && !isDesecrated(item, m) && (rawOf(item, m).groups || []).includes(MARK_FAMILY);
// Essence of the Abyss on an item. side: the side a Crystallisation omen names, or null.
function abyssEssence(item, outcomes, side) {
  // [item] "Removes a random modifier and augments a Rare item with a new guaranteed modifier".
  if (item.rarity !== 'rare') return refuse('wrong-rarity', 'Essence of the Abyss needs a rare item.');
  // [message] "This item already has a crafted Mod". [players] The Mark is a crafted modifier like other essences'.
  if (item.mods.filter(m => m.crafted).length >= craftedLimit(item)) return refuse('second-crafted', 'This item already has a crafted modifier.');
  if (item.mods.some(m => isLordsMark(item, m))) return refuse('same-group', 'This item already has a modifier of this type.');
  // [a wiki] refused on an item with a desecrated modifier; [players] one got it on and was stuck with both.
  if (item.mods.some(m => isDesecrated(item, m))) return unsettled('lords-mark-with-desecrated', 'Whether the Mark can come onto an item with a desecrated modifier is not settled.');
  // [client table of the outcomes] the prefix and the suffix form have the same weight. [players] The side is random
  // whichever side the removed modifier was on.
  const lim = limits(item), room = (s, gone) => onSide(item, s).length - (gone && sideOf(item, gone) === s ? 1 : 0) < lim[s];
  const can = item.mods.filter(m => !m.fractured && (!side || sideOf(item, m) === side)), assumed = [];
  if (!side && !(room('prefix') && room('suffix'))) return unsettled('lords-mark-on-full-side', 'With a side full and no omen it is not known where the removed modifier comes from.');
  if (!can.length) return refuse('nothing-to-remove', 'No modifier the essence can remove' + (side ? ` on the ${side} side.` : '.'));
  if (can.length > 1) assumed.push('each removable modifier is equally likely to be the one replaced');
  const results = [];
  for (const gone of can) {
    const open = outcomes.filter(o => room(sideOf(item, o), gone));
    // [players] The game sometimes refuses the essence there and takes it on another try: it drew the side without room.
    if (open.length < outcomes.length && !assumed.includes('with no slot left on one side the Mark ends on the other')) assumed.push('with no slot left on one side the Mark ends on the other');
    for (const o of open) results.push(Object.assign(blank('rare'), {p: 1 / can.length / open.length, removed: gone, added: {id: o.id, tier: o.tier, crafted: true}}));
  }
  return {assumed, results};
}

// ---------- desecration ----------
// A bone, or the reveal. wanted: {id, tier} of the desecrated modifier the craft is after, or null.
function desecration(item, tools, wanted) {
  const bones = tools.filter(t => BONES[t]), omens = tools.filter(t => OMENS[t]), reveal = tools.includes(REVEAL);
  if (bones.length + (reveal ? 1 : 0) !== 1 || tools.length !== 1 + omens.length) return refuse('one-tool', 'A step uses exactly one bone, or is the reveal.');
  const act = reveal ? 'reveal' : 'desecrate';
  for (const o of omens) if (OMENS[o].goesWith !== act) return refuse('omen-does-not-apply', `${o} does not change this step.`);
  if (reveal) {
    if (omens.length > 1) return refuse('two-omens', 'Two omens of one kind on one step.');
    const hidden = item.mods.find(m => m.unrevealed);
    if (!hidden) return refuse('nothing-to-reveal', 'The item has no Unrevealed Desecrated modifier.');
    // Three modifiers are offered and one has to be taken. Which are offered, and how likely each is, is not
    // published; so the results carry no chance. What can be said: whether the modifier the craft wants can be
    // among them at all. It has to be a desecrated modifier of this base on the hidden one's side, of the lord
    // that a lich omen named, at a level the item and the bone allow, and of a group the item does not have yet.
    // [items] Or an ordinary modifier of this base (wanted.ordinary): a reveal can offer one, and it is then a desecrated modifier of
    // the item. [item texts of the three lich omens] They guarantee a modifier of their lord, which an ordinary one is not.
    const raw = wanted ? item.base.mods.find(x => x.id === wanted.id && (wanted.ordinary ? !x.des && !x.essOnly : x.des)) : null, tier = raw && raw.tiers[wanted.tier];
    const rest = Object.assign({}, item, {mods: item.mods.filter(m => m !== hidden)});
    const can = !!tier && raw.type === hidden.side && (!hidden.lord || (!wanted.ordinary && raw.faction === hidden.lord)) && tier.ilvl <= item.itemLevel && tier.ilvl >= (hidden.minLevel || 0)
      && !(raw.groups || []).some(g => groupsOn(rest).includes(g));
    const results = [Object.assign(blank(item.rarity), {p: null, removed: hidden, added: {unknownDesecrated: true, side: hidden.side}})];
    if (can) results.unshift(Object.assign(blank(item.rarity), {p: null, removed: hidden, added: {id: raw.id, tier: wanted.tier, crafted: false, desecrated: true}}));
    const assumed = ['one of the offered modifiers has to be taken'];
    if (omens.length) assumed.push('a second set of three is as likely to hold a given modifier as the first');
    return {oddsUnknown: true, assumed, results};
  }
  const bone = BONES[bones[0]];
  // [glossary: Corrupted, Sanctified, Mirrored Items] refused before this function is reached.
  if (item.rarity !== 'rare') return refuse('wrong-rarity', `${bones[0]} needs a Rare item.`);
  if (!boneKind(item.base)) return unsettled('item-kind', `Which bone a ${item.base.name} takes is not known here.`);
  if (bone.kind !== boneKind(item.base)) return refuse('wrong-bone', `${bones[0]} is not for a ${item.base.name}.`);
  if (bone.maxItemLevel != null && item.itemLevel > bone.maxItemLevel) return refuse('item-level-above-maximum', `${bones[0]} cannot be used on an item above item level ${bone.maxItemLevel}.`);
  if (item.itemLevel < bone.minLevel) return refuse('item-level-below-minimum', `${bones[0]} needs item level ${bone.minLevel}.`);
  // [glossary: Desecrated Modifiers] "Items with Desecrated Modifiers cannot be Desecrated again."
  if (item.mods.some(m => isDesecrated(item, m))) return refuse('already-desecrated', 'The item already has a desecrated modifier.');
  const sideOmens = omens.filter(o => OMENS[o].side), lichOmens = omens.filter(o => OMENS[o].lord);
  if (sideOmens.length > 1 || lichOmens.length > 1) return refuse('two-omens', 'Two omens of one kind on one step.');
  const mark = item.mods.find(m => isLordsMark(item, m));
  const lord = lichOmens.length ? OMENS[lichOmens[0]].lord : null, assumed = [];
  // [item texts of the three lich omens] "…will guarantee a random [Amanamu, Ulaman, Kurgal] Modifier". [open] Where none of that lord's modifiers can come onto the item on the side the
  // bone goes to, no text says what the bone or the omen does, and nobody has reported it. One can come that is of that side, at a level the bone and the item allow, and of no group that
  // the item has. (The modifier the craft is after is no such case where only a modifier of its group is in its way: that can be gone by the time of the reveal, which is when the offers are made.)
  const noneOfLord = side => !item.base.mods.some(x => x.des && x.faction === lord && x.type === side && x.tiers.some(t => t.ilvl >= bone.minLevel && t.ilvl <= item.itemLevel)
    && (wanted && !wanted.ordinary && wanted.id === x.id || !(x.groups || []).some(g => groupsOn(Object.assign({}, item, {mods: item.mods.filter(m => m !== mark)})).includes(g))));
  if (lord) {
    // [item] "Weapon or Jewellery Desecration". [glossary] "Amulets and Rings are considered Jewellery".
    if (bone.kind === 'armour' || bone.kind === 'jewel') return refuse('omen-does-not-apply', `${lichOmens[0]} is for the desecration of weapons and jewellery.`);
    if (/quiver/i.test(item.base.name)) return unsettled('lich-omen-on-quiver', 'A quiver takes a weapon\'s bone; whether it counts as a weapon for this omen is not settled.');
    if (/belt/i.test(item.base.name)) assumed.push('a belt takes the lich omens (the maintainer\'s word; the glossary names amulets and rings as Jewellery)');
    // (A reading of the client's table suggests the omens go with Preserved and Ancient bones only; no text says so.)
    if (/^Gnawed /.test(bones[0])) return unsettled('lich-omen-with-gnawed-bone', 'Whether a lich omen works with a Gnawed bone is not settled.');
  }
  // [glossary: Mark of the Abyssal Lord] "Desecrating an item with the Mark of the Abyssal Lord modifier always removes
  // that modifier, replacing it with an Unrevealed Desecrated modifier of a higher tier."
  if (mark) {
    // [glossary: Fractured Modifiers] "It cannot be removed or altered." [a wiki] another modifier goes instead.
    if (mark.fractured) return unsettled('fractured-lords-mark', 'What a bone does on an item whose Mark is fractured is not settled.');
    // [players] an omen for the other side is "not valid" there. One for the Mark's own side: nobody says.
    if (sideOmens.length) return OMENS[sideOmens[0]].side !== sideOf(item, mark) ? refuse('omen-points-away', 'The bone takes the place of the Mark, and the omen names the other side.')
      : unsettled('necromancy-on-lords-mark', 'What a Necromancy omen does on an item with the Mark is not settled.');
    if (lord && noneOfLord(sideOf(item, mark))) return unsettled('no-modifier-of-the-lord', `None of ${lord}'s modifiers can come on that side of this item; what a lich omen does then is not settled.`);
    assumed.push('the desecrated modifier comes on the side of the Mark it replaces');
    if (lord) assumed.push('a lich omen works on the bone that replaces the Mark');
    return {assumed, results: [Object.assign(blank('rare'), {p: 1, removed: mark, added: {unrevealed: true, side: sideOf(item, mark), lord, minLevel: bone.minLevel}})]};
  }
  // [glossary] "Desecrating an item adds an Unrevealed Desecrated modifier. If modifiers are full then a random
  // modifier is also removed." Which modifier, and what a Necromancy omen does when its side is full, is not
  // documented; nor is the side the modifier takes without that omen.
  if (!sideOmens.length) return unsettled('desecration-side', 'Without a Necromancy omen the side of the new modifier is not documented.');
  const side = OMENS[sideOmens[0]].side, lim = limits(item);
  if (onSide(item, side).length >= lim[side]) return unsettled('bone-on-full-side', 'What a bone removes when its side is full is not documented.');
  if (lord && noneOfLord(side)) return unsettled('no-modifier-of-the-lord', `None of ${lord}'s modifiers can come on that side of this item; what a lich omen does then is not settled.`);
  return {assumed, results: [Object.assign(blank('rare'), {p: 1, added: {unrevealed: true, side, lord, minLevel: bone.minLevel}})]};
}

// ---------- using a tool ----------
// tools: the names of everything used in one step, for example ["Greater Exalted Orb", "Omen of Dextral Exaltation"].
// Returns {refused, rule} when the game refuses the step, {unsettled, rule} when the sources do not settle what
// happens (the planner must not build on it), or {results: [{p, rarity, removed, added, fractured}], assumed: [...]}.
// removed and fractured are modifiers of the item passed in; added is {id, tier, crafted}.
// start (optional): the item the craft started from, for the step that takes another one like it.
// wanted (optional): {id, tier} of the desecrated modifier the craft is after, for the reveal.
function use(item, tools, {league = 'challenge', start = null, wanted = null, chosen = null, quality = null} = {}) {
  // The modifiers an orb still owes come first, and only then: an Orb of Alchemy gives all four at once, an Exalted
  // Orb with Omen of Greater Exaltation both.
  const next = tools.length === 1 && tools[0] === NEXT_OWED;
  if (next !== (item.pending > 0)) return next ? refuse('nothing-owed', 'No orb owes this item a modifier.') : refuse('modifiers-owed', 'The modifiers the last orb still owes come first.');
  // Starting over: any item can be put aside for a fresh Normal base of the same kind and level. Nothing carries over.
  // (Not of a kind that is only found as a Rare item: there is no Normal one of it. ONLY_RARE)
  if (tools.length === 1 && tools[0] === NEW_BASE) return ONLY_RARE.has(item.type || '') ? refuse('no-normal-base', `A ${item.type} is only found as a Rare item, so there is no fresh Normal one to start over on.`)
    : {assumed: [], results: [Object.assign(blank('normal'), {p: 1, reset: true})]};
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
  // Catalysts; and with quality on the item no other step is settled: nothing says what it leaves of the quality.
  if (tools.some(t => CATALYSTS[t])) return item.mods.some(m => m.mark) ? unsettled('step-on-marked-item', 'What an item with a Forgemark takes is not documented.') : catalyse(item, tools, quality);
  if (item.quality && item.quality.percent > 0) return unsettled('step-on-item-with-quality', 'What another step leaves of an item\'s quality is not documented.');
  if (tools.some(t => RUNES[t]) || tools.includes(ARTIFICER)) return item.mods.some(m => m.mark) ? unsettled('step-on-marked-item', 'What an item with a Forgemark takes is not documented.') : socketRune(item, tools);
  if (tools.includes(REFORGE) || tools.some(t => MARKS[t] || VIALS[t])) return forgemark(item, tools, chosen);
  // Whether a Forgemark can be removed, and what else an item with one takes before the Reforge, is not documented.
  if (item.mods.some(m => m.mark)) return unsettled('step-on-marked-item', 'What an item with a Forgemark takes, apart from more marks and the Reforge, is not documented.');
  if (tools.some(t => FLUXES[t])) return flux(item, tools);
  if (tools.includes(REVEAL) || tools.some(t => BONES[t])) return desecration(item, tools, wanted);
  const orbs = tools.filter(t => ORBS[t]), omens = tools.filter(t => OMENS[t]), others = tools.filter(t => !ORBS[t] && !OMENS[t]);
  if (orbs.length + others.length !== 1) return refuse('one-tool', 'A step uses exactly one orb or one essence.');
  const emotion = EMOTION.exec(others[0] || '');
  if (emotion) {
    if (!item.base.jewel || !!item.base.timeless !== !!emotion[1]) return refuse('wrong-jewel', `${others[0]} is for a Rare ${emotion[1] ? 'Time-Lost' : 'Basic'} Jewel.`);
    // [item: the two Crystallisation omens] "your next Alloy, Perfect or Corrupted Essence": no word on emotions.
    if (omens.length) return unsettled('omen-with-emotion', 'Whether a Crystallisation omen acts on a Liquid Emotion is not known: its text names Alloys, Perfect and Corrupted Essences.');
  }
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
    if (omen && omen.whittling && can.some(unnamed)) return unsettled('whittling-level-unknown', 'The level of an unrevealed desecrated modifier, or of one nobody named, is not known.');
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
    // [item: Omen of Light] with it the orb "removes only Desecrated modifiers": revealed or not.
    const can = item.mods.filter(m => !m.fractured && (!side || sideOf(item, m) === side) && (!(omen && omen.onlyDesecrated) || isDesecrated(item, m)));
    if (!can.length) return refuse('nothing-to-remove', 'No modifier the Orb of Annulment can remove' + (side ? ` on the ${side} side.` : omen && omen.onlyDesecrated ? ': the item has no desecrated modifier.' : '.'));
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
  if (others[0] === 'Essence of the Abyss' && essence.length === 2) return abyssEssence(item, essence, side);
  if (essence.length > 1 || essence[0].oneOfSeveral) return unsettled('several-outcomes', `${others[0]} gives one of several modifiers on this base; the chances are not published.`);
  // [item: Essence of the Breach] "a new guaranteed Fractured Crafted modifier": crafted and fractured at once.
  const out = essence[0], add = Object.assign({id: out.id, tier: out.tier, crafted: true}, others[0] === 'Essence of the Breach' ? {fractured: true} : {}), addSide = sideOf(item, add);
  const needs = act === 'upgrade' ? 'magic' : 'rare';                                    // [notes 0.3.0] which essences work on which rarity
  if (item.rarity !== needs) return refuse('wrong-rarity', `${others[0]} needs a ${needs} item.`);
  if (item.mods.filter(m => m.crafted).length >= craftedLimit(item)) return refuse('second-crafted', 'This item already has a crafted modifier.');
  // [message] "This item already has a mod of this type". [players] For a swap this holds even when the modifier of
  // that group is the one the essence would remove (two first-hand reports, patches 0.4 and 0.5).
  const groups = new Set(rawOf(item, add).groups || []);
  if (item.mods.some(m => m.id === add.id) || groupsOn(item).some(g => groups.has(g))) return refuse('same-group', 'This item already has a modifier of this type.');
  // [players: question B6] An essence gives its modifier whatever the item's level is.
  if (levelOf(item, add) > item.itemLevel) assumed.push('an essence gives its modifier on an item below that modifier\'s level');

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
  // [players: a guide for patch 1.0] The same for a Liquid Emotion on a jewel with two prefixes and two suffixes.
  if (onSide(item, addSide).length >= lim[addSide]) {
    if (side && side !== addSide) return refuse('omen-points-away', 'The essence cannot be applied: its own side is full and the omen removes from the other side.');
    can = can.filter(m => sideOf(item, m) === addSide);
    if (!side) assumed.push('with no slot left on the side of the new modifier the removal comes from that side');
  }
  if (!can.length) return refuse('nothing-to-remove', 'No modifier the essence can remove' + (side ? ` on the ${side} side.` : '.'));
  if (can.length > 1) assumed.push('each removable modifier is equally likely to be the one replaced');
  return {assumed, results: even(can.map(m => Object.assign(blank('rare'), {removed: m, added: add})))};
}

// The item after one result. The item passed in is not changed.
function after(item, result) {
  // (A fresh base has no rune in it; the item bought again has what the starting one had.) runesAreSteps: false for a craft
  // that counts its runes as part of every item.
  const bare = item.runesAreSteps ? {plusSuffix: item.fixedSuffix || 0, plusCrafted: item.fixedCrafted || 0} : {};
  if (result.reset) return Object.assign({}, item, bare, {rarity: 'normal', mods: [], corrupted: false, sanctified: false, mirrored: false, pending: 0, owed: null, quality: null});
  if (result.again) return Object.assign({}, item, item.runesAreSteps ? {plusSuffix: result.again.plusSuffix, plusCrafted: result.again.plusCrafted} : {}, {rarity: result.again.rarity, mods: result.again.mods.map(m => Object.assign({}, m)),
    corrupted: !!result.again.corrupted, sanctified: !!result.again.sanctified, mirrored: !!result.again.mirrored, pending: 0, owed: null, quality: result.again.quality || null});
  const kept = result.cleared ? [] : item.mods.filter(m => m !== result.removed);
  const mods = kept.map(m => m === result.fractured ? Object.assign({}, m, {fractured: true}) : Object.assign({}, m));
  if (result.added) mods.push(unnamed(result.added) ? Object.assign({crafted: false, fractured: false}, result.added) : {id: result.added.id, tier: result.added.tier, crafted: !!result.added.crafted, fractured: !!result.added.fractured, ...(result.added.desecrated ? {desecrated: true} : {})});
  return Object.assign({}, item, result.socketed ? {[result.socketed]: 1} : {}, result.quality ? {quality: result.quality} : {}, {rarity: result.rarity, mods, pending: result.pending || 0, owed: result.pending > 0 ? result.owed || null : null});
}

// Is this item what the player asked for? goal: {wanted: [{id (or ids: any of these), side, tier (the worst that will do, null: any), crafted, fractured}], atLeast (how many of them), leftovers (others may stay)}.
// A wanted one that has to be fractured is needed whatever atLeast says, and the item has to have it fractured: [glossary: Fractured Modifiers] only that keeps a modifier for good, and a
// desecrated one is never it. Everything that is still wrong, in the form of problems(); an empty list: the item is finished.
function unfinished(item, goal) {
  const out = [], is = (m, w) => !unnamed(m) && (w.ids || [w.id]).includes(m.id) && sideOf(item, m) === w.side && (w.tier == null || m.tier <= w.tier) && (!w.crafted || !!m.crafted), found = new Set(); let on = 0;
  if (item.pending) out.push({rule: 'goal-modifier-owed', text: 'the last orb still owes a modifier'});
  if (item.mods.some(m => m.mark || m.unrevealed)) out.push({rule: 'goal-unfinished-modifier', text: 'a Forgemark or an unrevealed modifier is on the item'});
  for (const w of goal.wanted) {
    const has = item.mods.find(m => !found.has(m) && is(m, w)); if (has) { found.add(has); on++; }
    if (w.fractured && !has) out.push({rule: 'goal-missing', text: `${w.id} has to be fractured and is not on the item`});
    else if (w.fractured && (!has.fractured || isDesecrated(item, has))) out.push({rule: 'goal-not-fractured', text: `${w.id} is on the item and not fractured`});
  }
  if (on < (goal.atLeast == null ? goal.wanted.length : goal.atLeast)) out.push({rule: 'goal-missing', text: `${on} of the ${goal.wanted.length} wanted modifiers are on the item`});
  if (!goal.leftovers && item.mods.some(m => !found.has(m))) out.push({rule: 'goal-leftover', text: 'a modifier that nobody asked for is on the item'});
  return out;
}

module.exports = {ONLY_RARE, unfinished, CATALYSTS, takesCatalysts, mostQuality, sureQuality, OWN_QUALITY, RUNES, ARTIFICER, socketRoom, limits, problems, rollPool, use, after, actOf, essenceOutcomes, boneKind, unnamed, isLordsMark, ORBS, OMENS, BONES, MARKS, VIALS, bloodforged, NEXT_OWED, NEW_BASE, SAME_ITEM, REVEAL, REFORGE};
