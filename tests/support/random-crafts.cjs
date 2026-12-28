'use strict';
// Seeded random crafting problems: a base, an item level, a starting item, targets, a league and a strategy.
// Used by the engine comparison tool and by the randomised tests. The same seed always gives the same problem.
// It deliberately also makes awkward inputs (fractured junk, crafted keepers, desecrated keepers, low item
// levels, full items), because those are where the engine's failure paths are.

function prng(seed) {             // mulberry32: small, fast, and good enough for test input
  let a = seed >>> 0;
  return () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
const pick = (R, arr) => arr[Math.min(arr.length - 1, Math.floor(R() * arr.length))];
const ITEM_LEVELS = [12, 30, 35, 44, 50, 64, 65, 70, 75, 82, 82, 82, 86];

// The problem is plain data (ids, tiers, flags), so it can be given to any engine build.
function randomCraft(E, seed) {
  const R = prng(seed), ids = Object.keys(E.BASES);
  const baseId = pick(R, ids), base = E.BASES[baseId], itemLvl = pick(R, ITEM_LEVELS);
  const extraSuffix = E.canSocketAugment(base) && R() < 0.2;
  const cap = {prefix: base.jewel ? 2 : 3, suffix: (base.jewel ? 2 : 3) + (extraSuffix ? 1 : 0)};
  const tiersOk = m => m.tiers.map((t, i) => i).filter(i => m.tiers[i].ilvl <= itemLvl);
  // (Drawn from the modifiers that roll or come from the Well of Souls, so a seed gives the same craft as before the
  // data held the modifiers that only an essence or alloy gives.)
  const usable = base.mods.filter(m => !m.essOnly && !m.blood && !m.tree && tiersOk(m).length);      // (blood: one that only a Bloodvial gives; it never rolls)
  const ordinary = usable.filter(m => !m.des), des = usable.filter(m => m.des);
  const groupsOf = list => new Set(list.flatMap(x => x.raw.groups || []));
  const clash = (raw, list) => list.some(x => x.raw.id === raw.id) || (raw.groups || []).some(g => groupsOf(list).has(g));
  const entry = (raw, extra) => Object.assign({raw, id: raw.id, tier: pick(R, tiersOk(raw))}, extra || {});

  // The goal: up to the cap on each side, no two modifiers sharing a group.
  const goal = [], want = {prefix: Math.floor(R() * (cap.prefix + 1)), suffix: Math.floor(R() * (cap.suffix + 1))};
  if (want.prefix + want.suffix === 0) want[R() < 0.5 ? 'prefix' : 'suffix'] = 1;
  for (const side of ['prefix', 'suffix']) {
    const pool = ordinary.filter(m => m.type === side);
    for (let tries = 0; tries < 40 && goal.filter(x => x.raw.type === side).length < want[side] && pool.length; tries++) {
      const raw = pick(R, pool);
      if (!clash(raw, goal)) goal.push(entry(raw));
    }
  }
  if (!goal.length && ordinary.length) goal.push(entry(pick(R, ordinary)));

  const rarity = R() < 0.6 ? 'normal' : R() < 0.4 ? 'magic' : 'rare';
  const keepers = [], junk = [], targets = [];
  if (rarity === 'normal') targets.push(...goal);
  else {
    const room = {prefix: rarity === 'magic' ? 1 : cap.prefix, suffix: rarity === 'magic' ? 1 : cap.suffix};
    const present = [];
    for (const g of goal) {
      const side = g.raw.type, here = present.filter(x => x.raw.type === side).length;
      if (R() < 0.5 && here < room[side]) { keepers.push(g); present.push(g); } else targets.push(g);
    }
    for (const side of ['prefix', 'suffix']) {
      const pool = ordinary.filter(m => m.type === side);
      while (pool.length && present.filter(x => x.raw.type === side).length < room[side] && R() < 0.45) {
        const raw = pick(R, pool);
        if (clash(raw, present)) break;
        const j = entry(raw); junk.push(j); present.push(j);
      }
    }
    // Provenance flags the importer can set. Some combinations are illegal on purpose.
    if (keepers.length && R() < 0.15) pick(R, keepers).fractured = true;
    if (keepers.length && R() < 0.12) pick(R, keepers).crafted = true;
    if (junk.length && R() < 0.05) pick(R, junk).fractured = true;
    if (junk.length && R() < 0.08) pick(R, junk).crafted = true;
    if (rarity === 'rare' && des.length && R() < 0.15) {
      const raw = pick(R, des), side = raw.type;
      if (!clash(raw, present) && present.filter(x => x.raw.type === side).length < room[side]) keepers.push(entry(raw, {des: true}));
    }
  }
  // A new desecrated target makes the plan conditional (the reveal is not simulated).
  if (des.length && !keepers.some(k => k.des) && R() < 0.1) {
    const raw = pick(R, des);
    if (!clash(raw, goal)) targets.push(entry(raw, {des: true}));
  }
  const strip = list => list.map(({id, tier, fractured, crafted, des}) => ({id, tier, ...(fractured ? {fractured} : {}), ...(crafted ? {crafted} : {}), ...(des ? {des} : {})}));
  return {seed, baseId, base: base.name, itemLvl, rarity, extraSuffix, league: R() < 0.7 ? 'challenge' : 'standard',
    mode: rarity === 'normal' ? (base.jewel ? 'jewel' : 'custom') : 'finish',
    keepers: strip(keepers), junk: strip(junk), targets: strip(targets), strategyPick: R(), strategyTwist: R(), trialSeed: Math.floor(R() * 1e9)};
}

// A legal item to start a craft from, as someone might buy it: Magic or Rare, one to four modifiers, now and then
// one of them fractured or crafted. Returns {rarity, mods} with the engine's flattened modifiers, or null when the
// base has nothing for this item level. opts are the context's options (extraSuffix, extraCrafted).
function randomStart(E, R, base, itemLvl, opts) {
  const usable = base.mods.filter(m => !m.des && !m.essOnly && !m.blood && !m.tree && m.tiers.some(t => t.ilvl <= itemLvl));
  if (!usable.length) return null;
  const probe = E.planContext(base, [], [], [], itemLvl, 'normal', 'custom', opts || {});
  for (let attempt = 0; attempt < 8; attempt++) {
    const rarity = R() < 0.45 ? 'magic' : 'rare', want = rarity === 'magic' ? 1 + Math.floor(R() * 2) : 1 + Math.floor(R() * 4), mods = [];
    for (let tries = 0; tries < 30 && mods.length < want; tries++) {
      const raw = pick(R, usable), tiers = raw.tiers.map((t, i) => i).filter(i => raw.tiers[i].ilvl <= itemLvl);
      if (mods.some(m => m.id === raw.id || (m.groups || []).some(g => (raw.groups || []).includes(g)))) continue;
      const next = mods.concat([E.flatten(raw, pick(R, tiers))]);
      if (!E.simStateError({rarity, mods: next.map(m => E.sMod(m, m.tierIdx))}, probe.cap)) mods.push(next[next.length - 1]);
    }
    if (!mods.length) continue;
    if (R() < 0.25) pick(R, mods).fractured = true;
    if (R() < 0.15 && !mods.some(m => m.crafted)) { const m = pick(R, mods); if (!m.fractured) m.crafted = true; }
    if (!E.simStateError({rarity, mods: mods.map(m => E.sMod(m, m.tierIdx))}, probe.cap)) return {rarity, mods};
  }
  return null;
}

// A desecrated modifier a craft might be after, as the engine's flattened target, or null when the base has none
// for this item level. With it a craft can reveal (the engine reveals only for a named modifier and a typed chance).
function randomDesWanted(E, R, base, itemLvl) {
  const pool = base.mods.filter(m => m.des && m.tiers.some(t => t.ilvl <= itemLvl));
  if (!pool.length) return null;
  const raw = pick(R, pool), tiers = raw.tiers.map((t, i) => i).filter(i => raw.tiers[i].ilvl <= itemLvl);
  return E.flatten(raw, pick(R, tiers));
}

// Turn the plain problem into the engine's own objects.
function contextOf(E, craft) {
  const base = E.BASES[craft.baseId];
  const flat = ({id, tier, fractured, crafted}) => Object.assign(E.flatten(base.mods.find(m => m.id === id), tier), fractured ? {fractured: true} : {}, crafted ? {crafted: true} : {});
  const C = E.planContext(base, craft.keepers.map(flat), craft.junk.map(flat), craft.targets.map(flat), craft.itemLvl, craft.rarity, craft.mode, {extraSuffix: craft.extraSuffix});
  C.league = craft.league;
  return C;
}

// One of the engine's own candidate strategies, sometimes changed in a way the search would not choose.
function strategyOf(E, C, craft) {
  const list = E.candidateStrategies(C);
  const ordinary = C.targets.filter(t => !t.des);
  let S = list.length ? JSON.parse(JSON.stringify(list[Math.min(list.length - 1, Math.floor(craft.strategyPick * list.length))]))
    : {anchor: null, repl: null, orbFor: Object.fromEntries(ordinary.map(t => [t.id, 'exalt'])), order: ordinary.map(t => t.id), fracture: false, label: 'fallback'};
  const t = craft.strategyTwist;
  if (t < 0.12) S.fracture = true;
  else if (t < 0.2) S.regalSide = t < 0.16 ? 'prefix' : 'suffix';
  else if (t < 0.3) S.orbFor = Object.fromEntries(Object.keys(S.orbFor || {}).map((id, i) => [id, ['exalt', 'gexalt', 'pexalt'][(i + Math.floor(t * 1000)) % 3]]));
  else if (t < 0.36) S.order = [...(S.order || [])].reverse();
  return S;
}

module.exports = {prng, pick, randomCraft, randomStart, randomDesWanted, contextOf, strategyOf};
