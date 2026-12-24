'use strict';
// Three fixed markets for the solver's tests: what every tool costs, in Exalted Orbs. All numbers are typed here;
// none is a download. A test fills the engine's PRICES from one of them, so its result depends on nothing else.
//
// BUILTIN_LIKE  the planner's old built-in estimates, with a plausible price for the orbs that had none.
// LIVE_LIKE     the same, with the seven prices seen on 23 December 2026 for the Chaos Orbs, the Orb of Annulment and
//               the four side omens for Annulment and Chaos Orbs. Those omens cost over a thousand Exalted Orbs each.
// CHEAP_OMENS   the live-like market with those four omens back at 2.
const {setPrices} = require('./fixed-prices.cjs');

const OLD_ESTIMATES = {'Exalted Orb': 1, 'Greater Exalted Orb': 4.5, 'Perfect Exalted Orb': 862, 'Orb of Annulment': 220, 'Orb of Transmutation': 0.4,
  'Regal Orb': 1.5, 'Divine Orb': 375, 'Vaal Orb': 3, 'Fracturing Orb': 20, 'Chaos Orb': 0.6};
const PLAUSIBLE = {'Orb of Augmentation': 0.3, 'Greater Orb of Augmentation': 2, 'Perfect Orb of Augmentation': 40, 'Greater Orb of Transmutation': 1,
  'Perfect Orb of Transmutation': 20, 'Orb of Alchemy': 0.5, 'Greater Regal Orb': 6, 'Perfect Regal Orb': 150, 'Greater Chaos Orb': 3, 'Perfect Chaos Orb': 120};
const SEEN_23_DEC = {'Chaos Orb': 12.1, 'Greater Chaos Orb': 35.1, 'Orb of Annulment': 123.9,
  'Omen of Dextral Annulment': 1388, 'Omen of Sinistral Annulment': 1682, 'Omen of Dextral Erasure': 1369, 'Omen of Sinistral Erasure': 1758};
const FOUR_OMENS = {'Omen of Dextral Annulment': 2, 'Omen of Sinistral Annulment': 2, 'Omen of Dextral Erasure': 2, 'Omen of Sinistral Erasure': 2};

const MARKETS = {
  BUILTIN_LIKE: {...OLD_ESTIMATES, ...PLAUSIBLE},
  LIVE_LIKE: {...OLD_ESTIMATES, ...PLAUSIBLE, ...SEEN_23_DEC},
  CHEAP_OMENS: {...OLD_ESTIMATES, ...PLAUSIBLE, ...SEEN_23_DEC, ...FOUR_OMENS},
};
// Everything not named: any other orb 1, any other omen 2, any essence 6, any bone 3, any rune 7.
const market = (E, name) => setPrices(E, MARKETS[name]);

module.exports = {MARKETS, market};
