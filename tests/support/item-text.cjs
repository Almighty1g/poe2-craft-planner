'use strict';
// An item as the game copies it (Ctrl+C), written from the engine's own item. The form is that of real copies (REAL below): since patch
// 0.5.0 every modifier has a line in braces with its side, its tier and what kind it is, and the range of the roll behind each number.
const {prng} = require('./random-crafts.cjs'), cap = s => s[0].toUpperCase() + s.slice(1);
// One modifier's text as lines, rolled: "+80–99 to maximum Life" -> "+87(80-99) to maximum Life". A modifier with two stats has two lines; in
// the planner's list they are one text with a comma, so what can start a line is given here.
function lines(val, R) {
  const parts = val.replace(/\[(?:[^\]|]*\|)?([^\]]*)\]/g, '$1').replace(/Large(?=\d)/, 'Large, ').split(/, (?=\+?\(?\d|(?:Gain|Minions|Companions|You|Leech|Aura|Allies|Enemies) )/);
  return parts.map(p => p.replace(/\((\d+(?:\.\d+)?)-(\d+(?:\.\d+)?)\)/g, '$1–$2').replace(/(\d+(?:\.\d+)?)–(\d+(?:\.\d+)?)/g, (all, a, b) => { const digits = Math.max(...[a, b].map(x => (x.split('.')[1] || '').length)); return `${+(+a + R() * (b - a)).toFixed(digits)}(${a}-${b})`; }));
}
function modText(base, m, R) {
  const Side = cap(m.type), brace = (kind, name, rest = '') => `{ ${kind}${Side} Modifier "${name}"${rest} }`;
  if (m.unrevealed) return R() < 0.5 ? [brace('Desecrated ', ''), `Desecrated ${Side}`] : [`Desecrated ${Side}`];
  if (m.mark) return [brace('', ''), `${m.mark === 'plain' ? '' : cap(m.mark) + ' '}Forgemark`];
  const {ti} = m, raw = base.mods.find(x => x.id === m.id && x.type === m.type), own = lines(raw.tiers[ti].val, R); if (R() < 0.5) own.reverse();
  return [brace((m.fractured ? 'Fractured ' : '') + (m.crafted ? 'Crafted ' : '') + (raw.des ? 'Desecrated ' : ''), 'Any', `${raw.essOnly ? '' : ` (Tier: ${ti + 1})`}${R() < 0.7 ? ' — Life, Attack' : ''}`), ...own];
}
const CLASS = {Warstaff: 'Quarterstaves', Focus: 'Foci', Staff: 'Staves'}, WAND = {'': 'Attuned Wand', Chaos: 'Withered Wand', Physical: 'Bone Wand', Fire: 'Volatile Wand', Ice: 'Frigid Wand', Lightning: 'Galvanic Wand'}, STAFF = {'': 'Chiming Staff', Chaos: 'Rending Staff', Physical: 'Reaping Staff', Fire: 'Ashen Staff', Ice: 'Gelid Staff', Lightning: 'Voltaic Staff'};
// The class, the name of the base and the lines that tell which kind of armour it is.
function baseText(base) {
  const armour = /^(.+) \((.+)\)$/.exec(base.name), magic = /^(?:(\w+) )?(Wand|Staff)$/.exec(base.name), defence = {STR: 'Armour: 310 (augmented)', DEX: 'Evasion Rating: 240', INT: 'Energy Shield: 88'};
  if (base.jewel) return ['Jewels', base.name, []];
  if (base.name === 'Grasping Mail') return ['Body Armours', 'Grasping Mail', Object.values(defence)];
  if (armour) return [armour[1] === 'Shield' ? (armour[2] === 'DEX' ? 'Bucklers' : 'Shields') : armour[1].replace(/([^s])$/, '$1s'), `Plated ${armour[1]}`, armour[2].split('/').map(a => defence[a])];
  return magic ? [magic[2] === 'Wand' ? 'Wands' : 'Staves', (magic[2] === 'Wand' ? WAND : STAFF)[magic[1] || ''], []] : [CLASS[base.name] || base.name + 's', base.name === 'Ring' ? 'Sapphire Ring' : base.name, []];
}
// (Drawn one by one: a sort with a random comparison takes as many numbers from R as the version of Node likes, and the same seed then
// gives other items.)
function shuffled(list, R) { const from = [...list], out = []; while (from.length) out.push(from.splice(Math.min(from.length - 1, Math.floor(R() * from.length)), 1)[0]); return out; }
function itemText(base, item, level, R = prng(1)) {
  const [cls, type, defence] = baseText(base), rare = item.rarity === 'rare', runes = (item.runes || []).map(r => ({serles: '+1 Suffix Modifier allowed (rune)', astrids: 'Can have 1 additional Crafted Modifier (rune)'})[r]), mods = shuffled(item.mods.map(m => modText(base, m, R)), R).flat();
  const parts = [[`Item Class: ${cls}`, `Rarity: ${cap(item.rarity)}`, ...(rare ? ['Dread Loop'] : []), item.rarity === 'magic' ? `Hale ${type} of the Fox` : type], defence, ['Requires: Level 65, 108 Int'], runes.length ? ['Sockets: S S '] : [], [`Item Level: ${level}`], runes, /Wand|Staff/.test(type) ? ['Grants Skill: Level 19 Mana Drain'] : [], base.name === 'Ring' ? ['{ Implicit Modifier — Elemental, Cold, Resistance }', '+25(20-30)% to Cold Resistance'] : [], mods, item.mods.some(m => m.fractured) ? ['Fractured Item'] : []];
  return parts.filter(p => p.length).map(p => p.join('\r\n')).join('\r\n--------\r\n');
}
// Three items that players posted in the official forum: patch 0.5.2 (with braces), 0.2 (with braces) and 0.3 (bare lines, one modifier not revealed).
const REAL = {
  wand: 'Item Class: Wands\nRarity: Rare\nTempest Gnarl\nBone Wand\n--------\nQuality: +14% (augmented)\n--------\nRequires: Level 84, 147 Int\n--------\nSockets: S S \n--------\nItem Level: 84\n--------\nCan have 1 additional Crafted Modifier (rune)\nGain 10% of Damage as Extra Fire Damage (rune)\n--------\nGrants Skill: Level 19 Bone Blast\n--------\n{ Fractured Crafted Prefix Modifier "Incanter\'s" (Tier: 3) — Damage, Caster }\n88(75-89)% increased Spell Damage\n{ Prefix Modifier "Electrifying" (Tier: 2) — Damage, Elemental, Lightning }\nGain 27(25-27)% of Damage as Extra Lightning Damage\n{ Suffix Modifier "of Grief" (Tier: 1) — Physical, Caster, Gem }\n+5 to Level of all Physical Spell Skills\n{ Desecrated Suffix Modifier "of Amanamu" (Tier: 1) — Caster }\nSpell Skills have 11(8-16)% increased Area of Effect\n{ Crafted Suffix Modifier "of the Stars" }\n26(26-31)% increased Cast Speed\nGain 8(7-11)% of Elemental Damage as Extra Cold Damage\n--------\nFractured Item',
  mace: 'Item Class: One Hand Maces\nRarity: Rare\nSkull Roar\nMarauding Mace\n--------\nQuality: +20% (augmented)\nPhysical Damage: 190-313 (augmented)\nCritical Hit Chance: 5.00%\nAttacks per Second: 1.86 (augmented)\n--------\nRequires: Level 77, 212 Str\n--------\nSockets: S \n--------\nItem Level: 80\n--------\n+110 to Accuracy Rating (rune)\n--------\n{ Prefix Modifier "Cruel" (Tier: 6) — Damage, Physical, Attack }\n140(135-154)% increased Physical Damage\n{ Prefix Modifier "Emperor\'s" (Tier: 7) — Damage, Physical, Attack }\n71(65-74)% increased Physical Damage\n+166(150-174) to Accuracy Rating\n{ Prefix Modifier "Focused" (Tier: 3) — Attack }\n+66(61-84) to Accuracy Rating\n{ Suffix Modifier "of Assimilation" (Tier: 8) — Mana }\nGain 43(36-45) Mana per Enemy Killed\n{ Suffix Modifier "of Celebration" (Tier: 8) — Attack, Speed }\n28(26-28)% increased Attack Speed\n{ Suffix Modifier "of the Drought" (Tier: 4) — Mana, Physical, Attack }\nLeeches 7.18(7-7.9)% of Physical Damage as Mana',
  staff: 'Item Class: Staves\nRarity: Rare\nBlight Spire\nGelid Staff\n--------\nRequires: Level 3, 9 Int\n--------\nItem Level: 4\n--------\nGrants Skill: Level 2 Freezing Shards\n--------\n27% increased Spell Damage\n+45 to maximum Mana\n+2 to Level of all Cold Spell Skills\n+8 to Intelligence\nGain 2 Mana per Enemy Killed\nDesecrated Prefix',
  vest: 'Item Class: Body Armours\nRarity: Rare\nVengeance Mantle\nSlipstrike Vest\n--------\nQuality: +20% (augmented)\nEvasion Rating: 2697 (augmented)\n--------\nRequires: Level 70, 121 (unmet) Dex\n--------\nSockets: S S \n--------\nItem Level: 86\n--------\n36% increased Armour, Evasion and Energy Shield (rune)\n--------\n{ Prefix Modifier "Lissome" (Tier: 2) — Evasion }\n+253(235-261) to Evasion Rating\n{ Prefix Modifier "Nightmare\'s" (Tier: 3) — Evasion }\n89(80-91)% increased Evasion Rating\n{ Prefix Modifier "Antelope\'s" (Tier: 1) — Evasion }\n+73(71-90) to Evasion Rating\n41(39-42)% increased Evasion Rating\n{ Suffix Modifier "of the Leopard" (Tier: 3) — Attribute }\n+25(25-27) to Dexterity\n{ Suffix Modifier "of Haast" (Tier: 1) — Elemental, Cold, Resistance }\n+45(41-45)% to Cold Resistance\n{ Suffix Modifier "of the Veil" }\nDesecrated Suffix'
};
module.exports = {itemText, modText, baseText, REAL};
