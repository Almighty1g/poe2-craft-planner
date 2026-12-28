'use strict';
// The crafts that searches are measured on (crafts.json): the heavy ones of the review of #34 to #37, a mace goal, and 210 general ones, each with its
// prices. Modifiers are [id, number of the tier, 'des' for a desecrated one]. prices: what differs from the table that most share (null: no price).
// Works with the engine of any version: root is the folder that has its engine.cjs.
const path = require('node:path'), {prices, crafts} = require('./crafts.json');
function load(root) {
  const kit = require(path.join(root, 'tests/support/page-kit.cjs'));
  // one: {E, C}, the engine with the craft's prices, and its context. more: options in place of the craft's own.
  const one = (craft, more = {}) => {
    const table = {}; for (const [name, ex] of Object.entries({...prices, ...craft.prices})) if (ex != null) table[name] = ex;
    const E = kit.priced(table), base = E.BASES[craft.base]; if (!base || base.name !== craft.baseName) throw Error(`${craft.name}: another base`);
    const flat = ([id, tier, des]) => { const m = base.mods.find(m => String(m.id) === id && !!m.des === !!des); if (!m || !m.tiers[tier]) throw Error(`${craft.name}: no modifier ${id}`); return E.flatten(m, tier); };
    const {leftovers, runeSteps, startPrice, basePrice, desChance} = craft, opts = {leftovers, runeSteps, startPrice, basePrice, desChance, ...more}; for (const k in opts) if (opts[k] === undefined) delete opts[k];
    return {E, C: kit.craft(E, base, {keep: craft.keep.map(flat), remove: craft.remove.map(flat), want: craft.want.map(flat), level: craft.level, rarity: craft.rarity, ...opts})};
  };
  return {one};
}
module.exports = {crafts, load};
