'use strict';
// A second opinion on small crafts, written from the rules as the README and the comments of the rule functions state them, and from nothing else: not the rule functions
// (craftOutcomes), not the search, not its test of "finished". Every item that a small base can come to is listed with all that is on it, every step that the rules allow on it with
// its exact chances, and the least cost follows by policy iteration. It knows the orbs that add, remove and swap one modifier, the Orb of Alchemy, the Fracturing Orb, Forgemarks with
// their Reforge, essences, a fresh base and another item like the starting one. (No bones, runes, Fluxes, catalysts, Bloodvials or Omen of Whittling.)
//
// A craft:
//   mods       [{id, side: 'prefix' | 'suffix', groups, tiers: [{ilvl, weight}, ...] (best first), ess: [{n, kind: 'u' | 'r', ti}]}]
//   level      the item's level;  jewel: two and two modifiers, and a plain mark without a highest item level
//   tools      [{kind, cost, min (minimum modifier level), side | removal ('any', 'prefix', 'suffix'), grade, id, ti, on}]: toolsOf() makes them from prices by name
//   goal       {wanted: [{id, tier (the worst that will do), must, lock (it has to be fractured), old (it is the fractured one of the starting item, and no other will do)}], atLeast, leftovers, remove: [ids]}
//   start      {rarity, mods: [{id, ti, fractured, crafted}]}, or null for a fresh Normal base;  basePrice, startPrice: null where there is no such step
//   markWanted true: a Forgemark goes on any ordinary modifier, as the rules have it. false: only where the planner's search puts one: not on a wanted modifier that is good enough, an
//              Upgrading one only on a wanted modifier one tier too low, or on a good one whose best tier cannot roll on this item.
const SIDES = ['prefix', 'suffix'];
// (min: the least modifier level of what the mark turns into; maxItem, needItem: the item levels it works on)
const GRADE = {plain: {min: 0, maxItem: 64}, greater: {min: 35, needItem: 35}, perfect: {min: 50, needItem: 50}, upgrading: {min: 0, maxItem: 35}};
// The order in which the marks of one Reforge turn: Upgrading ones first, then prefixes before suffixes, plain before Greater before Perfect.
const rank = m => (m.mark === 'upgrading' ? -10 : 0) + (m.side === 'prefix' ? 0 : 4) + ['plain', 'greater', 'perfect', 'upgrading'].indexOf(m.mark);

function ownCraft(craft) {
  const {mods, level, goal} = craft, caps = craft.jewel ? {prefix: 2, suffix: 2} : {prefix: 3, suffix: 3}, byId = new Map(mods.map(m => [m.id, m]));
  const wanted = goal.wanted, need = goal.atLeast == null ? wanted.length : Math.max(goal.atLeast, wanted.filter(w => w.must || w.lock).length), hasToGo = new Set(goal.remove || []);
  // An item: {r: 'normal' | 'magic' | 'rare', m: [{id, ti, f (fractured), c (crafted), o (the fractured one of the starting item)} or {mark: grade, side, keeps: {id, ti} of an Upgrading one}]}
  const keyOf = it => it.r[0] + '|' + it.m.map(x => x.mark ? (x.mark === 'upgrading' ? `U${x.keeps.id}.${x.keeps.ti}` : `M${x.side[0]}${x.mark[0]}${x.mark[1]}`) : `${x.id}.${x.ti}${x.f ? 'F' : ''}${x.c ? 'C' : ''}${x.o ? 'O' : ''}`).sort().join(' ');
  const sideOf = x => x.mark ? x.side : byId.get(x.id).side, groupsOf = x => x.mark ? (x.mark === 'upgrading' ? byId.get(x.keeps.id).groups : []) : byId.get(x.id).groups;
  const limit = (r, side) => r === 'rare' ? caps[side] : r === 'magic' ? 1 : 0, count = (list, side) => list.reduce((n, x) => n + (sideOf(x) === side ? 1 : 0), 0);
  // The tiers that a roll with a minimum modifier level can give: those within the item's level that are at least that level; of a modifier that has none of those, its best one within
  // the item's level ("except if a specific modifier type would be excluded entirely").
  const tiersFor = (m, min) => { const ok = m.tiers.map((t, i) => [t, i]).filter(([t]) => t.ilvl <= level); if (!ok.length) return []; const hi = ok.filter(([t]) => t.ilvl >= min);
    return (hi.length ? hi : [ok.reduce((a, b) => b[0].ilvl > a[0].ilvl ? b : a)]).filter(([t]) => t.weight > 0); };
  // What one roll can add to these modifiers at a rarity, on these sides: [[chance, {id, ti}], ...]. A side that is full, a modifier that is there and one of a group that is there cannot come.
  const rolls = (list, r, sides, min) => {
    const taken = new Set(list.flatMap(groupsOf)), has = new Set(list.filter(x => !x.mark).map(x => x.id)), out = []; let total = 0;
    for (const m of mods) { if (!sides.includes(m.side) || count(list, m.side) >= limit(r, m.side) || has.has(m.id) || m.groups.some(g => taken.has(g))) continue; for (const [t, i] of tiersFor(m, min)) { out.push([t.weight, {id: m.id, ti: i}]); total += t.weight; } }
    return out.map(([w, x]) => [w / total, x]);
  };
  // A wanted modifier is met by one of its id at its tier or better. One that has to be fractured only by a fractured one; an "old" one only by the very one of the starting item.
  const meets = (x, w) => !x.mark && w.id === x.id && x.ti <= w.tier && (w.old ? !!x.o : !w.lock || !!x.f), good = x => !x.mark && wanted.some(w => w.id === x.id && x.ti <= w.tier && (!w.old || !!x.o));
  // Finished: no mark; every must and every one that has to be fractured is met, and enough of the wanted ones; nothing that has to go, no crafted modifier that nobody asked for, and nothing else unless others may stay.
  const done = it => { if (it.m.some(x => x.mark)) return false; let on = 0; for (const w of wanted) { if (it.m.some(x => meets(x, w))) on++; else if (w.must || w.lock) return false; }
    return on >= need && it.m.every(x => wanted.some(w => meets(x, w)) || goal.leftovers && !hasToGo.has(x.id) && !x.c); };
  const sidesOf = s => !s || s === 'any' ? SIDES : [s], fractured = it => it.m.some(x => !x.mark && x.f), add = (it, r, x, more) => ({r, m: it.m.concat([Object.assign({id: x.id, ti: x.ti, f: 0}, more || {})])});
  const merge = list => { const by = new Map(); for (const [p, u] of list) { const k = keyOf(u), e = by.get(k); if (e) e[0] += p; else by.set(k, [p, u]); } return [...by.values()]; };
  const startItem = () => craft.start ? {r: craft.start.rarity, m: craft.start.mods.map(x => ({id: x.id, ti: x.ti, f: x.fractured ? 1 : 0, ...(x.crafted ? {c: 1} : {}), ...(x.fractured && wanted.some(w => w.old && w.id === x.id) ? {o: 1} : {})}))} : {r: 'normal', m: []};
  const lifts = x => wanted.some(w => { if (w.id !== x.id) return false; const best = byId.get(w.id).tiers.findIndex(t => t.ilvl <= level && t.weight > 0); return x.ti === w.tier + 1 || x.ti <= w.tier && best > 0 && best <= w.tier; });
  // Every result of a step on an item, [[chance, item], ...], or null where the rules refuse it.
  function results(it, a) {
    if (a.kind === 'restart') return [[1, {r: 'normal', m: []}]];
    if (a.kind === 'rebuy') return [[1, startItem()]];
    if (it.m.some(x => x.mark) && a.kind !== 'mark' && a.kind !== 'reforge') return null;      // with a mark on the item: only marks and the Reforge
    if (a.min > level) return null;                                                           // an orb with a minimum modifier level needs an item of that level
    const one = (r, sides) => { const got = rolls(it.m, r, sides, a.min); return got.length ? got.map(([p, x]) => [p, add(it, r, x)]) : null; };
    switch (a.kind) {
      case 'transmute': return it.r === 'normal' ? one('magic', SIDES) : null;
      case 'augment': return it.r === 'magic' ? one('magic', SIDES) : null;
      case 'regal': return it.r === 'magic' ? one('rare', sidesOf(a.side)) : null;
      case 'exalt': return it.r === 'rare' ? one('rare', sidesOf(a.side)) : null;
      case 'alch': {      // "Upgrades a Normal or Magic item to a Rare item with 4 random modifiers. Current modifiers are not retained." One after another.
        if (it.r !== 'normal' && it.r !== 'magic' || fractured(it)) return null; let four = [[1, {r: 'rare', m: []}]];
        for (let n = 0; n < 4; n++) { const next = []; for (const [p, u] of four) { const got = rolls(u.m, 'rare', SIDES, 0); if (!got.length) return null; for (const [q, x] of got) next.push([p * q, add(u, 'rare', x)]); } four = merge(next); }
        return four; }
      case 'annul': { const pool = it.m.filter(x => !x.f && sidesOf(a.side).includes(sideOf(x))); return pool.length ? pool.map(x => [1 / pool.length, {r: it.r, m: it.m.filter(y => y !== x)}]) : null; }
      case 'chaos': {     // one modifier that is not fractured goes, then one comes; refused where nothing could come after one of the removals
        if (it.r !== 'rare') return null; const pool = it.m.filter(x => !x.f && sidesOf(a.removal).includes(sideOf(x))), out = []; if (!pool.length) return null;
        for (const x of pool) { const rest = {r: 'rare', m: it.m.filter(y => y !== x)}, got = rolls(rest.m, 'rare', SIDES, a.min); if (!got.length) return null; for (const [q, y] of got) out.push([q / pool.length, add(rest, 'rare', y)]); }
        return out; }
      case 'fracture': {  // a Rare item with four or more modifiers that can be fractured and none that is: one of them, each as likely, for good
        if (it.r !== 'rare' || fractured(it) || it.m.length < 4) return null; return it.m.map(x => [1 / it.m.length, {r: it.r, m: it.m.map(y => y === x ? Object.assign({}, y, {f: 1}) : y)}]); }
      case 'essence': {   // its modifier as a crafted one (an item holds one): on a Magic item, which becomes Rare ("u"); or on a Rare one, where a modifier that is not fractured goes first
        const m = byId.get(a.id), put = list => count(list, m.side) < caps[m.side] ? {r: 'rare', m: list.concat([{id: a.id, ti: a.ti, f: 0, c: 1}])} : null;
        if (it.m.some(x => x.c) || it.m.some(x => groupsOf(x).some(g => m.groups.includes(g)))) return null;
        if (a.on === 'magic') { const u = it.r === 'magic' ? put(it.m) : null; return u ? [[1, u]] : null; }
        if (it.r !== 'rare' || count(it.m, m.side) >= caps[m.side]) return null; const pool = it.m.filter(x => !x.f); return pool.length ? pool.map(x => [1 / pool.length, put(it.m.filter(y => y !== x))]) : null; }
      case 'mark': {      // in place of an ordinary modifier of a Rare item that has no fractured one
        const g = GRADE[a.grade], x = a.at; if (it.r !== 'rare' || fractured(it) || x.mark || x.c) return null;
        if (g.maxItem != null && level > g.maxItem && !(craft.jewel && a.grade === 'plain') || g.needItem != null && level < g.needItem) return null;
        if (a.grade === 'upgrading' ? x.ti === 0 || !craft.markWanted && !lifts(x) : !craft.markWanted && good(x)) return null;
        return [[1, {r: it.r, m: it.m.map(y => y === x ? {mark: a.grade, side: sideOf(x), keeps: a.grade === 'upgrading' ? {id: x.id, ti: x.ti} : null} : y)}]]; }
      case 'reforge': {   // the next mark turns: an Upgrading one into its own modifier one tier better, any other into one that rolls on its side, fractured
        const next = it.m.filter(x => x.mark).reduce((p, q) => !p || rank(q) < rank(p) || q.mark === 'upgrading' && rank(q) === rank(p) && q.keeps.id < p.keeps.id ? q : p, null); if (!next) return null; const rest = it.m.filter(y => y !== next);
        if (next.mark === 'upgrading') return [[1, {r: it.r, m: rest.concat([{id: next.keeps.id, ti: next.keeps.ti - 1, f: 1}])}]];
        const got = rolls(rest, 'rare', [next.side], GRADE[next.mark].min); return got.length ? got.map(([p, x]) => [p, {r: it.r, m: rest.concat([{id: x.id, ti: x.ti, f: 1}])}]) : null; }
    }
    throw new Error('no such step: ' + a.kind);
  }
  // The steps of an item: a tool as it is, a mark once for every modifier it can go on, and the two ways to begin again.
  const again = [...(craft.basePrice != null ? [{kind: 'restart', cost: craft.basePrice}] : []), ...(craft.startPrice != null && craft.start ? [{kind: 'rebuy', cost: craft.startPrice}] : [])];
  const stepsOn = it => craft.tools.flatMap(a => a.kind === 'mark' ? it.m.filter(x => !x.mark).map(x => Object.assign({}, a, {at: x})) : [a]).concat(again);
  // Every item that can come up, each with its steps: {a, cost, to, p}. (A result that leaves the item as it was is taken out: the step is then taken until something changes.)
  const index = new Map(), items = [], isDone = [], steps = [], place = it => { const k = keyOf(it); let i = index.get(k); if (i == null) { i = items.length; index.set(k, i); items.push(it); isDone.push(done(it) ? 1 : 0); } return i; }, start = place(startItem());
  for (let i = 0; i < items.length; i++) {
    if (items.length > (craft.most || 60000)) return {tooLarge: true}; const own = []; steps.push(own); if (isDone[i]) continue;
    for (const a of stepsOn(items[i])) { const got = results(items[i], a); if (!got) continue; const to = new Map(); for (const [p, u] of got) { const j = place(u); to.set(j, (to.get(j) || 0) + p); }
      const stay = to.get(i) || 0; if (stay > 1 - 1e-13) continue; to.delete(i); own.push({a, cost: a.cost / (1 - stay), to: [...to.keys()], p: [...to.values()].map(p => p / (1 - stay)), k: again.findIndex(g => g.kind === a.kind)}); }
  }
  const N = items.length, each = function* () { for (let i = N - 1; i >= 0; i--) yield i; };
  // From which items the craft ends for certain: the largest set in which every item is finished, or has a step that stays in the set, and from which such steps lead to a finished one.
  const safe = new Uint8Array(N).fill(1); for (let changed = true; changed;) { const near = Uint8Array.from(isDone, (d, i) => d && safe[i] ? 1 : 0);
    for (let grew = true; grew;) { grew = false; for (const i of each()) if (!near[i] && safe[i] && steps[i].some(s => s.to.every(j => safe[j]) && s.to.some(j => near[j]))) { near[i] = 1; grew = true; } }
    changed = false; for (let i = 0; i < N; i++) if (safe[i] && !near[i]) { safe[i] = 0; changed = true; } }
  // Can this very item still become a finished one, by any steps but beginning again? (One of which that is not so is lost.)
  const canFinish = Uint8Array.from(isDone); for (let grew = true; grew;) { grew = false; for (const i of each()) if (!canFinish[i] && steps[i].some(s => s.k < 0 && s.to.some(j => canFinish[j]))) { canFinish[i] = 1; grew = true; } }
  const out = {items, N, start, isDone, steps, safe, canFinish, keyOf, index, cost: Infinity}; if (!safe[start]) return out;
  // What a way of crafting costs (stepAt: the step it takes on each item of list). The long loop through a fresh base or another item is cut: from an item it costs a + B r, with a
  // what is paid before the first such step, B the chance to come to each, and r what each of them costs in all; r follows from the two items that they lead to.
  const K = again.length, at = again.map(g => g.kind === 'restart' ? index.get(keyOf({r: 'normal', m: []})) : start);
  const costs = (list, stepAt) => {
    const A = new Float64Array(N), B = again.map(() => new Float64Array(N)), b = new Float64Array(K);
    for (let n = 0; ; n++) { let far = 0;
      for (const i of list) { const s = stepAt(i); if (s.k >= 0) { A[i] = 0; B.forEach((x, q) => { x[i] = q === s.k ? 1 : 0; }); continue; }
        let a = s.cost; b.fill(0); s.to.forEach((j, e) => { a += s.p[e] * A[j]; for (let q = 0; q < K; q++) b[q] += s.p[e] * B[q][j]; });
        far = Math.max(far, Math.abs(a - A[i]) / Math.max(1e-300, Math.abs(a))); for (let q = 0; q < K; q++) { far = Math.max(far, Math.abs(b[q] - B[q][i])); B[q][i] = b[q]; } A[i] = a; }
      if (far < 1e-14) break; if (n > 3e6) return null; }
    const own = again.map((g, k) => g.cost + A[at[k]]); let r = [];
    if (K === 1) { if (B[0][at[0]] > 1 - 1e-13) return null; r = [own[0] / (1 - B[0][at[0]])]; }
    if (K === 2) { const m = [[1 - B[0][at[0]], -B[1][at[0]]], [-B[0][at[1]], 1 - B[1][at[1]]]], det = m[0][0] * m[1][1] - m[0][1] * m[1][0]; if (!(Math.abs(det) > 1e-13)) return null; r = [(own[0] * m[1][1] - m[0][1] * own[1]) / det, (m[0][0] * own[1] - own[0] * m[1][0]) / det]; }
    if (r.some(x => !(x >= 0 && x < Infinity))) return null; const V = new Float64Array(N); for (let i = 0; i < N; i++) { V[i] = A[i]; for (let q = 0; q < K; q++) V[i] += B[q][i] * r[q]; } return {V, r};
  };
  // The least cost: begin with a way that ends for certain, work out what it costs, let every item take its cheapest step by those costs, and so on until none changes.
  const own = steps.map((list, i) => safe[i] ? list.filter(s => s.to.every(j => safe[j])) : []), order = [...each()].filter(i => safe[i] && !isDone[i]), pick = new Int32Array(N).fill(-1);
  { const near = Uint8Array.from(isDone); for (let grew = true; grew;) { grew = false; for (const i of order) { if (near[i]) continue; const n = own[i].findIndex(s => s.to.some(j => near[j])); if (n >= 0) { pick[i] = n; near[i] = 1; grew = true; } } } }
  let got = null; for (let round = 0; round < 10000; round++) {
    got = costs(order, i => own[i][pick[i]]); if (!got) throw new Error('a way of crafting that does not end'); let changed = 0;
    for (const i of order) { let best = got.V[i], n = -1; own[i].forEach((s, k) => { let v = s.cost; if (s.k >= 0) v = got.r[s.k]; else s.to.forEach((j, e) => { v += s.p[e] * got.V[j]; }); if (v < best * (1 - 1e-12)) { best = v; n = k; } }); if (n >= 0) { pick[i] = n; changed++; } }
    if (!changed) break; }
  // What another way of crafting costs on these items: act(item, its steps) says which of its steps it takes there (-1: none). {cost} or {stuck: why}.
  const costOf = act => {
    const taken = new Int32Array(N).fill(-1), seen = new Uint8Array(N), queue = [start]; seen[start] = 1;
    while (queue.length) { const i = queue.pop(); if (isDone[i]) continue; const n = act(items[i], steps[i]); if (!(n >= 0)) return {stuck: `no step on ${keyOf(items[i])}`}; taken[i] = n; for (const j of steps[i][n].to) if (!seen[j]) { seen[j] = 1; queue.push(j); } }
    const list = [...each()].filter(i => seen[i] && !isDone[i]), ends = Uint8Array.from(isDone, (d, i) => d && seen[i] ? 1 : 0); for (let grew = true; grew;) { grew = false; for (const i of list) if (!ends[i] && steps[i][taken[i]].to.some(j => ends[j])) { ends[i] = 1; grew = true; } }
    const lost = list.find(i => !ends[i]); if (lost != null) return {stuck: `it never finishes from ${keyOf(items[lost])}`}; const mine = costs(list, i => steps[i][taken[i]]); return mine ? {cost: mine.V[start]} : {stuck: 'it never finishes'};
  };
  return Object.assign(out, {cost: got.V[start], V: got.V, costOf});
}

// ---- the same craft for the planner and for these rules ----
// What a tool does, by the game's name of it. (An omen goes with its orb and names a side.)
const TOOLS = {
  'Orb of Transmutation': {kind: 'transmute', min: 0}, 'Greater Orb of Transmutation': {kind: 'transmute', min: 44}, 'Perfect Orb of Transmutation': {kind: 'transmute', min: 70},
  'Orb of Augmentation': {kind: 'augment', min: 0}, 'Greater Orb of Augmentation': {kind: 'augment', min: 44}, 'Perfect Orb of Augmentation': {kind: 'augment', min: 70},
  'Regal Orb': {kind: 'regal', min: 0, side: 'any'}, 'Greater Regal Orb': {kind: 'regal', min: 35, side: 'any'}, 'Perfect Regal Orb': {kind: 'regal', min: 50, side: 'any'},
  'Exalted Orb': {kind: 'exalt', min: 0, side: 'any'}, 'Greater Exalted Orb': {kind: 'exalt', min: 35, side: 'any'}, 'Perfect Exalted Orb': {kind: 'exalt', min: 50, side: 'any'},
  'Orb of Alchemy': {kind: 'alch'}, 'Orb of Annulment': {kind: 'annul', side: 'any'}, 'Fracturing Orb': {kind: 'fracture'},
  'Chaos Orb': {kind: 'chaos', min: 0, removal: 'any'}, 'Greater Chaos Orb': {kind: 'chaos', min: 35, removal: 'any'}, 'Perfect Chaos Orb': {kind: 'chaos', min: 50, removal: 'any'},
  'Raw Bloodstone': {kind: 'mark', grade: 'plain'}, 'Vermilion Gold': {kind: 'mark', grade: 'plain'}, 'Auric Gold': {kind: 'mark', grade: 'greater'}, 'Eternal Gold': {kind: 'mark', grade: 'perfect'}, 'Sanguar Oil': {kind: 'mark', grade: 'upgrading'},
  'Crimson Iron': {kind: 'mark', grade: 'plain'}, 'Sanguine Iron': {kind: 'mark', grade: 'greater'}, 'Sovereign Iron': {kind: 'mark', grade: 'perfect'}, 'Sanguar Resin': {kind: 'mark', grade: 'upgrading'},
  'Scarlet Hide': {kind: 'mark', grade: 'plain'}, 'Incurable Hide': {kind: 'mark', grade: 'greater'}, 'Undying Hide': {kind: 'mark', grade: 'perfect'}, 'Sanguar Thread': {kind: 'mark', grade: 'upgrading'},
};
const OMENS = {'Omen of Sinistral Exaltation': ['exalt', 'side', 'prefix'], 'Omen of Dextral Exaltation': ['exalt', 'side', 'suffix'], 'Omen of Sinistral Annulment': ['annul', 'side', 'prefix'], 'Omen of Dextral Annulment': ['annul', 'side', 'suffix'],
  'Omen of Sinistral Erasure': ['chaos', 'removal', 'prefix'], 'Omen of Dextral Erasure': ['chaos', 'removal', 'suffix']};
// (The planner has a dated price of its own for these, so they are tools of every craft: craft-engine.js, FALLBACK_EX.)
const BUILTIN = {'Exalted Orb': 1, 'Greater Exalted Orb': 4.5, 'Perfect Exalted Orb': 862, 'Orb of Annulment': 220, 'Orb of Transmutation': 0.4, 'Regal Orb': 1.5, 'Fracturing Orb': 20, 'Chaos Orb': 0.6};
function toolsOf(spec) {
  const all = {...BUILTIN, ...spec.prices}, out = [];
  for (const [name, cost] of Object.entries(all)) if (TOOLS[name]) out.push({...TOOLS[name], cost, name});
  for (const [name, cost] of Object.entries(all)) { const o = OMENS[name]; if (o) for (const t of out.slice()) if (t.kind === o[0] && t[o[1]] === 'any') out.push({...t, [o[1]]: o[2], cost: t.cost + cost, name: `${t.name} + ${name}`}); }
  for (const m of spec.mods) for (const e of m.ess || []) if (all[e.n] != null) out.push({kind: 'essence', id: m.id, ti: e.ti, on: e.kind === 'u' ? 'magic' : 'rare', cost: all[e.n], name: e.n});
  if (out.some(t => t.kind === 'mark')) out.push({kind: 'reforge', cost: 0, name: 'Reforge'});
  return out;
}
// spec: {mods: [{id, side, groups, tiers: [[level, weight], ...], ess, essOnly}], level, jewel, real (the name of one of the planner's own bases, whose modifiers are then taken as data),
//        wants: [{id, tier, must, lock}], keep: [{id, ti, fractured, crafted, lock, must}], remove: [{id, ti}], rarity, prices, basePrice, startPrice, leftovers, atLeast}
function realMods(E, name, level) {
  return Object.values(E.BASES).find(b => b.name === name).mods.filter(m => !m.des && !m.blood && !m.tree && !m.essOnly && m.tiers.some(t => t.ilvl <= level && t.weight > 0)).map(m => ({id: m.id, side: m.type, groups: [...m.groups], tiers: m.tiers.map(t => [t.ilvl, t.weight]), name: m.name}));
}
function rulesCraft(spec, more) {
  const keep = spec.keep || [], remove = spec.remove || [], has = keep.length + remove.length > 0;
  // (A pick is a must where it says so, a kept one unless it says otherwise, and one that has to be fractured always.)
  const wanted = (spec.wants || []).map(w => ({id: w.id, tier: w.tier, must: w.must === true, lock: !!w.lock})).concat(keep.map(w => ({id: w.id, tier: w.ti, must: w.must !== false, lock: !!w.lock, old: !!w.fractured && !w.lock})));
  return ownCraft({mods: spec.mods.map(m => ({id: m.id, side: m.side, groups: m.groups || ['g' + m.id], tiers: m.tiers.map(([ilvl, weight]) => ({ilvl, weight}))})), level: spec.level, jewel: !!spec.jewel, tools: toolsOf(spec),
    goal: {wanted, atLeast: spec.atLeast == null ? null : spec.atLeast, leftovers: !!spec.leftovers, remove: remove.map(w => w.id)}, start: has ? {rarity: spec.rarity || 'rare', mods: keep.concat(remove).map(w => ({id: w.id, ti: w.ti, fractured: !!w.fractured, crafted: !!w.crafted}))} : null,
    basePrice: spec.basePrice == null ? null : spec.basePrice, startPrice: spec.startPrice == null ? null : spec.startPrice, ...more});
}
function plannerCraft(E, spec) {
  const base = spec.real ? Object.values(E.BASES).find(b => b.name === spec.real) : {name: spec.jewel ? 'Ruby' : 'Ring', ...(spec.jewel ? {jewel: true} : {}), mods: spec.mods.map(m => ({id: m.id, name: 'mod ' + m.id, type: m.side, groups: m.groups || ['g' + m.id], tags: [],
    tiers: m.tiers.map(([ilvl, weight], i) => ({t: 'T' + (i + 1), ilvl, weight, val: `${m.id} T${i + 1}`})), ...(m.ess ? {ess: m.ess.map(e => ({n: e.n, kind: e.kind, ti: e.ti, lvl: m.tiers[e.ti][0]}))} : {}), ...(m.essOnly ? {essOnly: true} : {})}))};
  const raw = id => base.mods.find(m => m.id === id), flags = w => ({...(w.lock ? {mustFracture: true} : {}), ...(w.must != null ? {must: w.must} : {}), ...(w.fractured ? {fractured: true} : {}), ...(w.crafted ? {crafted: true} : {})});
  const flat = list => (list || []).map(w => Object.assign(E.flatten(raw(w.id), w.tier != null ? w.tier : w.ti), flags(w))), keep = flat(spec.keep), remove = flat((spec.remove || []).map(({lock, must, ...w}) => w)), has = keep.length + remove.length > 0;
  const opts = {...(spec.basePrice != null ? {basePrice: spec.basePrice} : {}), ...(spec.startPrice != null ? {startPrice: spec.startPrice} : {}), leftovers: !!spec.leftovers, ...(spec.atLeast != null ? {atLeast: spec.atLeast} : {}), ...(spec.real ? {runeSteps: false} : {})};
  return {base, C: Object.assign(E.planContext(base, keep, remove, flat(spec.wants), spec.level, has ? spec.rarity || 'rare' : 'normal', has ? 'finish' : 'custom', opts), {league: 'challenge'})};
}
// An item of these rules as the planner's rule functions have it.
function stateOf(E, base, it) {
  const raw = id => base.mods.find(m => m.id === id), made = x => ((raw(x.id).ess || []).find(e => e.ti === x.ti) || (raw(x.id).ess || [{}])[0]).n; let n = 0;
  return {rarity: it.r, mods: it.m.map(x => x.mark ? E.context.forgeMark(x.mark === 'upgrading' ? E.sMod(raw(x.keeps.id), x.keeps.ti) : {id: 'gone' + n++, type: x.side, ti: 0, groups: []}, x.mark, null) : E.sMod(raw(x.id), x.ti, {fractured: !!x.f, ...(x.c ? {crafted: true, source: 'essence:' + made(x)} : {})}))};
}
// The step that a plan takes on an item, as its number among these rules' steps there (-1: none, or the plan calls an item finished that is not).
function planStep(E, base, S, policy, it, steps) {
  const a = E.solverNextAction(S.C, policy, stateOf(E, base, it)), side = a.side || 'any';
  return steps.findIndex(({a: b}) => a.kind === 'essence_upgrade' || a.kind === 'essence_replace' ? b.kind === 'essence' && b.id === a.targetId && b.name === a.essence && (a.kind === 'essence_upgrade') === (b.on === 'magic')
    : b.kind === a.kind && (a.kind === 'transmute' || a.kind === 'augment' ? b.min === a.minLvl : a.kind === 'regal' || a.kind === 'exalt' ? b.min === a.minLvl && b.side === side && !a.two : a.kind === 'annul' ? b.side === side
      : a.kind === 'chaos' ? b.min === a.minLvl && b.removal === a.removal : a.kind !== 'mark' || b.grade === a.grade && b.at.id === a.modId));
}
// Both answers for one craft: {plan, least (by these rules, with marks where the search puts them), full (with a mark on any modifier), real (what the plan costs by these rules, or {stuck}),
// unlike: the items that the two read otherwise, proved: the lower limit that the page works out after the plan}.
function bothAnswers(E, spec, {most = 60000, solver = {}} = {}) {
  const {base, C} = plannerCraft(E, spec), plan = E.solvePlan(C, {proof: true, ...solver}), O = rulesCraft(spec, {markWanted: false, most}); if (O.tooLarge) return {tooLarge: true};
  const F = toolsOf(spec).some(t => t.kind === 'mark') ? rulesCraft(spec, {markWanted: true, most}) : O, out = {plan, O, F, least: O.cost, full: F.tooLarge ? null : F.cost, unlike: []};
  if (!plan.ok) return out; const S = plan.solution, M = S.M, policy = E.solverPolicy(S.C, S), again = new Set((spec.keep || []).filter(w => w.fractured && !w.lock).map(w => w.id));
  out.real = O.costOf((it, steps) => planStep(E, base, S, policy, it, steps));
  // Every item: finished by both or by neither, and none that the planner calls lost can still be finished by the rules, with a mark on any modifier. (Not the items with a fractured
  // modifier of the starting item made a second time: the search never comes to one.)
  for (let i = 0; i < O.N; i++) { const it = O.items[i]; if (it.m.some(x => !x.mark && x.f && !x.o && again.has(x.id))) continue; const s = E.solverPosition(M, stateOf(E, base, it)), lost = s === 'dead', fin = !lost && E.solverDone(M, s), j = F.tooLarge ? null : F.index.get(O.keyOf(it));
    if (fin !== !!O.isDone[i]) out.unlike.push(`${O.keyOf(it)}: finished by ${fin ? 'the planner' : 'the rules'} alone`); else if (lost && j != null && F.canFinish[j]) out.unlike.push(`${O.keyOf(it)}: called lost, and the rules can still finish it`); }
  if (plan.proof) out.proved = E.context.solverProve(plan, plan.proof);      // (it takes the plan's own lists, so it comes last)
  return out;
}
module.exports = {ownCraft, toolsOf, realMods, rulesCraft, plannerCraft, stateOf, planStep, bothAnswers};
