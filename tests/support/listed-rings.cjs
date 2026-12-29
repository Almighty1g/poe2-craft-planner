'use strict';
// What a search lists, as one hash: the three graphs (items; items with levels; the lower limit's) of made-up rings, every one with its items and steps in their order. No prices or bases of the game are in it, and no chances
// (their last bits depend on Math.exp, and so on the version of Node). No rings with Fluxes: which ones fluxRing makes depends on that version too. A change of the rules changes it, a change of how the lists are made must not.
const crypto = require('node:crypto'), {prng} = require('./random-crafts.cjs'), {exactRing} = require('./exact-rings.cjs');
const RINGS = [{tiers: 1}, {start: 1, tiers: 1}, {essences: 1, tiers: 1}, {fracture: 1, start: 1, small: 1}, {block: 1, tiers: 1}, {desecrate: 1, small: 1}, {bone: 1, tiny: 1, omens: 1, start: 1}, {marks: 1, tiny: 1}, {marks: 1, tiny: 1, tiers: 1, start: 1}];
const bytes = a => Buffer.from(a.buffer, a.byteOffset, a.byteLength);
// (to and m of every step, one after another: where the steps stand in the blocks is no part of it.)
function put(x, G) {
  const f = G.flat, to = []; x.update(JSON.stringify([f.places, G.start, Array.from(f.count.subarray(0, f.places))])); for (let i = 0; i < f.places; i++) for (let u = f.from[i], end = u + f.count[i]; u < end; u++) { to.push(-1 - f.entry(u)); f.each(u, j => to.push(j)); if (to.length > 60000) { x.update(bytes(Int32Array.from(to))); to.length = 0; } } x.update(bytes(Int32Array.from(to)));
  for (const list of [G.done, G.through, G.base, G.note]) if (list) x.update(bytes(list)); if (G.keys) x.update(Array.from(G.keys).join('\n'));
}
function listed(seed, rounds) {
  const hash = {first: crypto.createHash('sha256'), levels: crypto.createHash('sha256'), limit: crypto.createHash('sha256')}, tally = {first: 0, levels: 0, limit: 0, places: 0};
  for (let k = 0; k < rounds * RINGS.length; k++) {
    const x = exactRing(prng(seed + k), RINGS[k % RINGS.length]); if (!x) continue; const {E, C} = x, X = E.context, G = E.solverGraph(X.solverContext(C, {}), {maxStates: 3000}); if (G.limited) continue; put(hash.first, G); tally.first++; tally.places += G.flat.places;
    if (!G.parts) continue; const P = E.solverSolve(G, null, {}); if (!P.certain) continue; const H = X.solverLevelGraph(G, {maxStates: 20000}); if (!H.limited) { put(hash.levels, H); tally.levels++; tally.places += H.flat.places; }
    const L = X.solverRun(X.solverLimitGraphWork(G, {marks: true, flux: true, maxStates: 60000})); if (!L.limited) { put(hash.limit, L); tally.limit++; tally.places += L.flat.places; }
  }
  return {tally, first: hash.first.digest('hex').slice(0, 16), levels: hash.levels.digest('hex').slice(0, 16), limit: hash.limit.digest('hex').slice(0, 16)};
}
module.exports = {listed, put, RINGS};
