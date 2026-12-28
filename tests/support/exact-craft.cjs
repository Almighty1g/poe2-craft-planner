'use strict';
// The cheapest craft for a player who sees everything: every item of a small made-up base with all that is on it, the levels too, every step that the rule
// functions allow on it with every result, and the least cost from each item. Nothing of the search is used here but what says that an item is finished.
// It is what a lower limit has to stay below (tests/exact-craft.test.cjs).
const vm = require('node:vm');

// Which tools the search may use: those with a price. (Another essence than one for a wanted modifier, or for a resistance where Fluxes are steps, is no step of the search, nor a bone for another one than the wanted desecrated modifier; unwanted: true keeps them in. Nor is a Forgemark on a modifier that is wanted, but for an Upgrading one; markAny: true keeps that in.)
// gone: what a Reforge cannot give in place of a mark: 'mod' the very modifier that was marked, 'tier' that tier of it, 'group' any of its group (null: all can come, as the rules have it).
function exactMenu(E, C, {unwanted = false} = {}) {
  const X = E.context, league = C.league || 'challenge', priced1 = n => E.priceSource(n) !== 'guess', priced = k => /^(a fresh|another)/.test(X.solverToolName(k)) || E.priceSource(X.keyName(k).name) !== 'guess', targets = new Set((C.targets || []).map(t => t.id)), fluxed = [...targets].some(id => X.fluxOf(C.base, {id})) && Object.keys(E.FLUXES).some(priced1);
  return E.craftMenu(C).filter(a => Object.keys(a.ledger).every(k => E.toolAvailable(k, league) && priced(k)) && (unwanted || a.kind !== 'desecrate' || X.solverBoneFits(X.solverModel(C, {}), a)) && (unwanted || a.abyss || !/^essence/.test(a.kind) || targets.has(a.targetId) || fluxed && a.targetId && (X.fluxOf(C.base, {id: a.targetId}) || {element: 'chaos'}).element !== 'chaos'));
}
// flux: another reading of what a Flux does: 'plain', a converted crafted modifier is an ordinary one; 'skip', the Flux passes over a desecrated modifier and one that nobody can name, where the rules refuse
// it  (null: as the rules have it).
// C: the craft as the search takes it. alike(id): a name that modifiers have in common which differ in nothing (the same tiers and weights, none in another's way):
// items that differ only in which of them they have are one item. Returns {items, V, from (the item's number by its key), steps, start, cost} or {tooLarge}.
// offers: 'apart', another reading of the typed chance where a bone may give several wanted modifiers: each of them is offered with that chance, never two of them at once while the chances add
// up to no more than one, and with Omen of Abyssal Echoes the player has the better of both sets. That is the best that any way of hanging together can give a player (remaining-mechanics.md,
// 21). Here: a step for every order in which the player would take them. (null: as the rules have it, the chance counts for the one that the reveal goes for.)
// bare: 'even', a bone without a Necromancy omen is a step as well, at the bone's own price: it goes to either side, each as likely, and on a full side it takes the place of one of the modifiers
// there that can go, each as likely. (One reading of what no text says; the rules have no such step.)
function exactCraft(E, asked, {most = 20000, alike = id => id, unwanted = false, markAny = false, gone = null, flux = null, offers = null, bare = null} = {}) {
  const X = E.context, C = X.solverContext(asked, {}), M = X.solverModel(C, {}), menu = exactMenu(E, C, {unwanted}), at = new Map(), items = [], steps = [], done = [];
  const key = st => JSON.stringify([st.rarity, st.pending || 0, st.owed || 0, st.runes || 0, st.quality || 0, st.mods.map(m => [m.crafted || m.des || m.mark || m.unrevealed ? m.id : alike(m.id), m.type, m.ti, m.fractured ? 1 : 0, m.crafted ? 1 : 0, m.des ? 1 : 0, m.unrevealed ? 1 : 0, m.mark || 0, m.keeps ? m.keeps.ti : 0, m.minLvl || 0, m.was ? m.was.id + '.' + m.was.ti : 0]).map(x => x.join()).sort()]);
  const turned = (st, a) => { const beside = m => !m.fractured && (m.unknown || X.fluxDesecrated(C.base, m, a.to)), odd = flux === 'skip' ? st.mods.filter(beside) : [], left = {...st, mods: st.mods.filter(m => !odd.includes(m))}; if (E.craftRefusal(C, left, a)) return null; return E.craftOutcomes(C, left, a).filter(o => o.p > 0).map(o => flux === 'plain' && o.added.crafted ? {...o, added: {...o.added, crafted: false}} : o); };
  const results = (st, a) => { if (a.kind === 'flux') return turned(st, a) || []; const all = E.craftOutcomes(C, st, a).filter(o => o.p > 0), was = gone && a.kind === 'reforge' && all[0].removed && all[0].removed.was; if (!was) return all; const left = all.filter(o => !(gone === 'group' ? o.added.groups.some(g => was.groups.includes(g)) : o.added.id === was.id && (gone === 'mod' || o.added.ti === was.ti))), sum = left.reduce((n, o) => n + o.p, 0); return left.map(o => ({...o, p: o.p / sum})); };
  const next = (st, a, o) => E.craftResultState(st, gone && a.kind === 'mark' && a.grade !== 'upgrading' ? {...o, added: {...o.added, was: {id: o.removed.id, ti: o.removed.ti, groups: o.removed.groups}}} : o);
  const place = st => { const k = key(st); let i = at.get(k); if (i == null) { i = items.length; at.set(k, i); items.push(st); const s = E.solverPosition(M, st); done.push(E.solverDone(M, s) ? 1 : 0); } return i; };
  const orders = list => list.length < 2 ? [list] : list.flatMap((x, i) => orders(list.filter((_, j) => j !== i)).map(rest => [x, ...rest]));
  const apart = (st, i, own) => { for (const echoes of [false, true]) {
    const can = []; let miss = null, at = -1; menu.forEach((a, m) => { if (a.kind !== 'reveal' || a.want == null || !!a.echoes !== echoes || E.craftRefusal(C, st, a)) return; if (at < 0) at = m; for (const o of E.craftOutcomes(C, st, a)) if (o.added.id === a.want && o.p > 0) can.push(place(E.craftResultState(st, o))); else if (o.p > 0) miss = place(E.craftResultState(st, o)); });
    if (!can.length) continue;      // (one alone as well: the rules count on less than the typed chance for a modifier that rolls less often than the easiest one, boneShare)
    const q = C.desChance, within = j => 1 - Math.max(0, 1 - j * q) ** (echoes ? 2 : 1);
    for (const order of orders(can)) { const to = order.slice(), p = order.map((_, j) => within(j + 1) - within(j)); if (within(order.length) < 1 - 1e-12) { to.push(miss); p.push(1 - within(order.length)); } own.push({m: at, a: {...menu[at], order: true}, cost: price[at], to, p, stay: 0}); } } };
  const bones = []; if (bare) for (const a of menu.slice()) if (a.kind === 'desecrate' && a.side === 'prefix') { bones.push([menu.length, a]); menu.push({...a, side: 'any', bare: true, ledger: Object.fromEntries(Object.entries(a.ledger).filter(([k]) => !/^omen:(sin|dex)_necro$/.test(k)))}); }
  const boneAlone = (st, i, own) => { if (st.rarity !== 'rare' || st.pending || st.mods.some(m => m.des || m.unrevealed || m.mark)) return;
    for (const [m, a] of bones) { if (E.craftRefusal(C, st, {...a, side: 'mark'}) !== 'no_abyssal_mark') continue;      // (on the Mark of the Abyssal Lord the bone needs no omen: the rules have that step)
      const to = new Map(); let stay = 0; for (const x of ['prefix', 'suffix']) { const b = {...a, side: x}, there = st.mods.filter(y => y.type === x), rest = {...st, mods: st.mods.filter(y => y.type !== x)}; if (E.craftRefusal(C, rest, b)) { stay += 0.5; continue; } const hidden = E.craftOutcomes(C, rest, b)[0].added;
        const outs = there.length < X.craftLimits(X.itemCap(C, st), 'rare')[x] ? [st.mods] : there.filter(y => !y.fractured).map(y => st.mods.filter(z => z !== y)); if (!outs.length) { stay += 0.5; continue; } for (const mods of outs) { const j = place({...st, mods: mods.concat([hidden])}); to.set(j, (to.get(j) || 0) + 0.5 / outs.length); } }
      if (stay > 1 - 1e-12) continue; own.push({m, a: menu[m], cost: price[m] / (1 - stay), to: [...to.keys()], p: [...to.values()].map(p => p / (1 - stay)), stay}); } };
  const start = place(E.craftStart(C)), price = menu.map(a => Object.entries(a.ledger).reduce((n, [k, q]) => n + q * C.p(k), 0));
  for (let i = 0; i < items.length; i++) {
    if (items.length > most) return {tooLarge: true};
    const own = []; steps.push(own); if (done[i]) continue; const st = items[i]; if (offers === 'apart') apart(st, i, own); if (bare) boneAlone(st, i, own);
    menu.forEach((a, m) => { if (a.bare) return; for (const b of a.kind === 'mark' ? st.mods.filter(x => markAny || a.grade === 'upgrading' || !M.T.some(t => E.simSatisfies(x, t.flat))).map(x => ({...a, modId: x.id})) : [a]) {
      if (a.kind !== 'flux' && E.craftRefusal(C, st, b)) continue; const to = new Map(); const outs = results(st, b); if (!outs.length) continue; for (const o of outs) { const j = place(next(st, b, o)); to.set(j, (to.get(j) || 0) + o.p); }
      const stay = to.get(i) || 0; if (stay > 1 - 1e-12) continue; to.delete(i); own.push({m, a: b, cost: price[m] / (1 - stay), to: [...to.keys()], p: [...to.values()].map(p => p / (1 - stay)), stay});
    } });
  }
  return {C, M, menu, price, items, done, steps, start, key, at, find: st => at.get(key(st))};
}
// The least cost from every item, by the solver's own way of solving a graph, and then held against the equations by themselves: no step is cheaper than an
// item's cost, and one costs just that. (So it does not rest on how it was found.)
function solveExact(E, T) {
  const X = E.context, make = n => vm.runInContext(n, X), flat = make('new SolverFlat()'), N = T.items.length; T.steps.forEach((own, i) => { flat.open(i, own.length); for (const s of own) flat.add(s.m, s.to, s.p, 0, s.to.length, s.stay ? 1 / (1 - s.stay) : 1); }); flat.place(N); flat.close();
  const done = Uint8Array.from(T.done), G = Object.assign(Object.create(make('SolverGraph').prototype), {C: T.C, M: {des: null}, menu: T.menu, flat, done, through: new Uint8Array(N), start: T.start, room: flat.room, made: {read: new Map()}, keys: T.items}, X.solverRun(X.solverSafeWork(flat, done, null, null, false)));
  if (!G.safe[T.start]) return Object.assign(T, {V: null, cost: Infinity}); const R = E.solverSolve(G, null, {}), V = R.V; let above = 0, below = 0;
  for (let i = 0; i < N; i++) { if (T.done[i] || !(V[i] < Infinity)) continue; let least = Infinity; for (const s of T.steps[i]) { let v = s.cost; s.to.forEach((j, k) => { v += s.p[k] * V[j]; }); least = Math.min(least, v); } above = Math.max(above, V[i] / least - 1); below = Math.max(below, least / V[i] - 1); }
  if (above > 1e-7 || below > 1e-7) throw new Error(`the exact costs do not fit: ${above}, ${below}`);
  return Object.assign(T, {V, cost: V[T.start], taken: i => T.steps[i][R.taken[i] - flat.from[i]]});
}
// What a craft costs that follows a plan (policy) on these items: from the equations.
function costOfPlan(E, T, plan) {
  const S = plan.solution, policy = E.solverPolicy(S.C, S), seen = new Map(), rows = [], order = [], place = i => { let x = seen.get(i); if (x == null) { x = order.length; seen.set(i, x); order.push(i); } return x; }; place(T.start);
  for (let x = 0; x < order.length; x++) {
    const i = order[x]; if (T.done[i]) { rows.push(null); continue; } const a = E.solverNextAction(S.C, policy, T.items[i]); if (a.kind === 'terminal') return {stuck: a.reason};
    const to = new Map(); for (const o of E.craftOutcomes(S.C, T.items[i], a)) if (o.p > 0) { const j = T.find(E.craftResultState(T.items[i], o)); if (j == null) return {stuck: 'an item that the rules do not come to'}; const y = place(j); to.set(y, (to.get(y) || 0) + o.p); }
    rows.push({m: x, to: Int32Array.from(to.keys()), p: Float64Array.from(to.values()), cost: Object.entries(a.ledger).reduce((n, [k, q]) => n + q * S.C.p(k), 0)});
  }
  const own = Float64Array.from(rows, r => r ? r.cost : 0), V = E.context.solverExactValues(rows.length, i => rows[i], own); return {cost: V[0], items: rows.length};
}
module.exports = {exactMenu, exactCraft, solveExact, costOfPlan};
