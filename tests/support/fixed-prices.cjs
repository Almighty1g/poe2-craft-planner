'use strict';
// Fixed price tables for tests. A test that prices anything fills the engine's PRICES object from one of
// these, so its result never depends on the built-in fallback table, on a guess, or on a network.
// "builtin-like" repeats the planner's old built-in numbers; the other markets are added by the tests that need them.

const BUILTIN_LIKE = {
  'Exalted Orb': 1, 'Greater Exalted Orb': 4.5, 'Perfect Exalted Orb': 862, 'Orb of Annulment': 220,
  'Orb of Transmutation': 0.4, 'Regal Orb': 1.5, 'Divine Orb': 375, 'Vaal Orb': 3, 'Fracturing Orb': 20, 'Chaos Orb': 0.6,
};
// (The Forgemark currencies and Omen of Whittling have no price unless a test names one: a tool without a price is left
// out of the order worked out per craft, so the plans of the tests that are not about them stay as they were.)
const UNPRICED = ['Omen of Whittling'];
const BY_KIND = {orb: 1, omen: 2, ess: 6, bone: 3, rune: 7};

// Every name the engine can spend, with its ledger kind.
function toolNames(E) {
  const names = new Map();
  for (const o of Object.values(E.ORBS)) names.set(o.n, 'orb');
  for (const o of Object.values(E.OMENS)) names.set(o.n, 'omen');
  for (const b of Object.values(E.BONES)) for (const t of Object.keys(E.BONE_TIERS)) names.set(`${t} ${b.bone}`, 'bone');
  for (const b of Object.values(E.BASES)) for (const m of b.mods) for (const e of m.ess || []) names.set(e.n, 'ess');
  for (const n of Object.values(E.AUGMENT_RUNES || {serles: "Serle's Triumph"})) names.set(n, 'rune');
  for (const group of Object.values(E.MARK_TOOLS || {})) for (const n of Object.values(group)) names.set(n, 'mark');
  for (const n of Object.values(E.CATALYSTS || {})) names.set(n, 'cat');            // (no price unless a test names one, like the Forgemark currencies)
  for (const n of Object.keys((E.CLIENT_FACTS || {}).bloodvials || {})) names.set(n, 'mark');      // (the Bloodvials: the same)
  for (const n of Object.keys(E.FLUXES || {})) names.set(n, 'flux');               // (the same)
  return names;
}

// Fill PRICES completely: named prices first, then one price per kind. Returns the table it set.
function setPrices(E, named = BUILTIN_LIKE, byKind = BY_KIND) {
  const byName = {}, meta = {};
  for (const [name, kind] of toolNames(E)) {
    const price = name in named ? named[name] : UNPRICED.includes(name) ? null : byKind[kind];
    if (price == null) continue;
    byName[name] = price;
    meta[name] = {source: 'manual', ts: 0};
  }
  byName['Exalted Orb'] = 1; delete meta['Exalted Orb'];
  Object.assign(E.PRICES, {loaded: true, byName, meta, rates: {}, display: 'exalted'});
  return byName;
}

module.exports = {BUILTIN_LIKE, BY_KIND, toolNames, setPrices};
