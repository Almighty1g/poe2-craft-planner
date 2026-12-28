'use strict';
// Made-up graphs for the solver, with what real ones have and with what hurts: steps that cost the same or do the same, dead ends, places that only pass on, steps that cost nothing or have no
// price, chances near 0 and near 1, places that lead back to each other in small groups and in large ones.
const {pick} = require('./random-crafts.cjs');
// E: an engine. R: random numbers. n: how many places; loops: how far back a step can lead, as a part of all places; hard: with very small chances. walk: the part of the steps that lead to a neighbour (on a sheet of places), so that the way to the end is long. Returns a graph as solverSolve takes it (without what only the words need).
function madeUpGraph(E, R, {n = 40, loops = 0.3, hard = false, leveled = false, passes = 0.15, walk = 0, most = Infinity} = {}) {
  const X = E.context, inside = text => require('node:vm').runInContext(text, X), Flat = inside('SolverFlat'), Graph = inside('SolverGraph'), Room = inside('SolverRoom'), whole = k => Math.floor(R() * k), some = p => R() < p;
  const costs = [0, 1e-12, 0.1, 1, 1, 1, 2, 2, 10, 1e4, ...(hard ? [1e-300, 1e9, Infinity, NaN] : [])], kinds = ['currency', 'currency', 'currency', 'roll', 'reforge', 'reveal'];
  const menu = Array.from({length: 4 + whole(12)}, (_, m) => ({kind: pick(R, kinds), ledger: {['t' + m]: 1 + whole(3), ...(some(0.2) ? {t0: 1} : {})}})), table = {}; menu.forEach((a, m) => { table['t' + m] = pick(R, costs); }); menu.push({kind: 'roll', ledger: {}});
  const flat = new Flat(new Room(most)), done = new Uint8Array(n), through = new Uint8Array(n), back = Math.max(1, Math.floor(n * loops)); done[0] = 1; for (let i = 1; i < n; i++) if (some(walk ? 0.002 : 0.03)) done[i] = 1; else if (some(passes)) through[i] = 1;
  const weight = () => hard ? pick(R, [1, 1, R(), 1e-3, 1e-9, 1e-15, 1e-200]) : 0.05 + R(), rows = [];
  // A step of place i: mostly to places before it, and at times to one a little behind.
  const add = (i, m) => {
    if (rows.length && some(0.1)) { const r = rows[whole(rows.length)]; if (!r.to.includes(i) && r.i === i) { flat.add(m, r.to, r.p, 0, r.to.length, r.again); return; } }
    if (i && i < n - 1 && !through[i] && !through[i + 1] && some(walk)) { const w = Math.floor(Math.sqrt(n)), to = [i - 1, i + 1, ...(i >= w && i + w < n ? [i - w, i + w] : [])].filter(j => !through[j]), p = to.map(() => 0.05 + R()), all = p.reduce((a, b) => a + b, 0); flat.add(m, to, p.map(x => x / all), 0, to.length, 1); return; }
    const to = new Set(), k = 1 + whole(pick(R, [1, 3, 6])); for (let t = 0; t < 4 * k && to.size < k; t++) { const j = through[i] ? whole(i) : some(0.6) ? whole(Math.min(n, i + 1)) : Math.min(n - 1, Math.max(0, i - back + whole(2 * back))); if (j !== i && (!through[i] || !through[j] || j < i)) to.add(j); }
    if (!to.size) to.add(i ? i - 1 : 1); const list = [...to], w = list.map(weight), all = w.reduce((a, b) => a + b, 0), again = !through[i] && some(0.4) ? pick(R, [1.5, 3, 1 + R(), ...(hard ? [1e6, 1e13] : [])]) : 1, p = w.map(x => x / all); flat.add(m, list, p, 0, list.length, again); if (rows.length > 200) rows.shift(); rows.push({i, to: list, p, again});
  };
  for (let i = 0; i < n; i++) { const count = done[i] || some(walk ? 0 : 0.04) ? 0 : through[i] ? 1 : 1 + whole(6); flat.open(i, count); for (let k = 0; k < count; k++) add(i, through[i] ? menu.length - 1 : whole(menu.length - 1)); if (!count) through[i] = 0; }
  // Further steps, behind all others.
  let more = null; if (some(0.3)) { more = {from: new Uint32Array(n), count: new Uint16Array(n)}; for (let i = 1; i < n; i++) if (!done[i] && !through[i] && flat.count[i] && some(0.3)) { const was = [flat.from[i], flat.count[i]], k = 1 + whole(2), {places} = flat; flat.open(i, k); more.from[i] = flat.from[i]; more.count[i] = k; [flat.from[i], flat.count[i]] = was; flat.places = places; for (let q = 0; q < k; q++) add(i, whole(menu.length - 1)); } }
  flat.place(n); flat.close(); const gone = some(0.2) ? Uint8Array.from(menu, (a, m) => m < menu.length - 1 && some(0.2) ? 1 : 0) : null, marks = Uint8Array.from({length: n}, () => some(0.5) ? 1 : 0);
  const G = new Graph({C: {p: k => table[k]}, M: {des: some(0.5) ? {} : null}, menu, keys: [], flat, done, through, gone, more, room: flat.room, made: {read: new Map()}, start: 0, base: leveled ? new Int32Array(n).fill(-1) : undefined, G: {keys: []}});
  Object.defineProperty(G, 'stateAt', {enumerable: true, value: i => ({u: marks[i]})}); const {safe, first} = inside('(f,d,g,m)=>solverRun(solverSafePlacesWork(f,d,null,g,false,m))')(flat, done, gone, more); Object.assign(G, {safe, first: some(0.7) ? first : null});
  const can = []; for (let i = 0; i < n; i++) if (safe[i] && !done[i]) can.push(i); G.start = can.length ? can[whole(can.length)] : n - 1; return Object.assign(G, {table});
}
module.exports = {madeUpGraph};
