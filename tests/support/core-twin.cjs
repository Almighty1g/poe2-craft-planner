'use strict';
// Every graph that an engine solves is solved twice: in JavaScript (the reference) and in the solver core. twin(E) puts that in the place of the core of an engine made with {core: true}. The search goes on with
// what the core said, and every difference in it, to the last bit, is in the list `wrong` that comes back. tally: how many graphs, places and rounds, and the time that each took.
const vm = require('node:vm');
const bits = a => Buffer.from(a.buffer, a.byteOffset, a.byteLength), same = (a, b) => !a || !b ? a === b || a == null && b == null : a.length === b.length && bits(a).equals(bits(b));
// How two graphs with levels, or two of the lower limit, differ, entry by entry and to the last bit: null, or in what. (Every step of every place, its results, chances and how often it is taken, the notes, and what is known besides. How much of
// the blocks is empty is part of it: a step has the same number in both.)
function graphsApart(A, B) {
  for (const k of ['limited', 'positions', 'came', 'start', 'marksPerItem', 'abyss']) if (!Object.is(A[k], B[k])) return `${k}: ${A[k]} against ${B[k]}`; if (A.limited) return null;
  const f = A.flat, g = B.flat, N = f.places; for (const k of ['places', 'steps', 'results', 'held']) if (f[k] !== g[k]) return `${k}: ${f[k]} against ${g[k]}`; for (const k of ['base', 'note', 'done', 'through', 'first']) if (!same(A[k], B[k])) return k; if (!same(Uint8Array.from(A.safe), Uint8Array.from(B.safe))) return 'safe';
  for (const k of ['from', 'count', 'p']) { if (f[k].length !== g[k].length) return `room for ${k}: ${f[k].length} against ${g[k].length}`; const n = k === 'p' ? f.held : N; if (!same(f[k].subarray(0, n), g[k].subarray(0, n))) return k; } if (f.blocks.length !== g.blocks.length || f.to.length !== g.to.length) return 'blocks';
  for (let i = 0; i < N; i++) for (let u = f.from[i], end = u + f.count[i]; u < end; u++) { const P = f.blocks[u >>> 14], Q = g.blocks[u >>> 14], x = u & 16383; for (const k of ['at', 'row', 'n', 'm']) if (P[k][x] !== Q[k][x]) return `step ${u} of place ${i}, ${k}: ${P[k][x]} against ${Q[k][x]}`; const s = P.at[x], T = f.to[s >>> 18], U = g.to[s >>> 18]; for (let k = 0, q = s & 262143; k < P.n[x]; k++, q++) if (T[q] !== U[q]) return `step ${u} of place ${i}, result ${k}: ${T[q]} against ${U[q]}`; }
  const told = G => new Map(G.M.notes.lists.filter(l => l.notes.length).map(l => [l.kinds.join(), l])), a = told(A), b = told(B); for (const [key, l] of a) { const m = b.get(key); if (!m || m.notes.length !== l.notes.length) return `notes of ${key}: ${l.notes.length} against ${m && m.notes.length}`; const text = n => `${n.q.lo}/${n.q.hi}|${n.at.join(';')}|${n.c}|${n.mask}`; for (let k = 0; k < l.notes.length; k++) if (text(l.notes[k]) !== text(m.notes[k])) return `note ${k} of ${key}`; if ([...l.code].join('\n').length !== [...m.code].join('\n').length) return `the look-up of ${key}`; } if (b.size !== a.size) return 'lists';
  // (What the plan asks of the graph afterwards: a few steps in words, and what is hidden in them.)
  if (A.hidden) for (let i = 0; i < N; i += 1 + (N >> 5)) for (let u = f.from[i], end = u + f.count[i]; u < end; u++) { const m = f.entry(u), plain = G => JSON.stringify([G.base[i] < 0 ? 0 : [...G.step(i, u).why], G.hidden(i, m)], (k, v) => typeof v === 'function' ? [v(x => x === B.start), v(() => true)] : v); if (plain(A) !== plain(B)) return `step ${u} in words`; }
  return null;
}
function twin(E, {now = () => performance.now(), log = null} = {}) {
  const inside = text => vm.runInContext(text, E.context), core = inside('solverCore'); if (!core) throw Error('the engine has no solver core');
  const js = {rounds: inside('solverRoundsWork'), safe: inside('solverSafePlacesWork')}, wrong = [], tally = {solved: 0, safe: 0, places: 0, most: 0, rounds: 0, converged: 0, js: 0, core: 0, safeJs: 0, safeCore: 0, first: 0, levels: 0, listed: 0, cut: 0, levelsJs: 0, levelsCore: 0, limit: 0, bounded: 0, limitJs: 0, limitCore: 0};
  const run = work => { for (;;) { const s = work.next(); if (s.done) return s.value; } };
  const apart = (what, a, b) => { if (a.length !== b.length) { wrong.push(`${what}: ${a.length} against ${b.length}`); return; } if (bits(a).equals(bits(b))) return; let n = 0, at = -1; for (let i = 0; i < a.length; i++) if (!Object.is(a[i], b[i])) { if (!n++) at = i; } wrong.push(`${what}: ${n} of ${a.length} differ, the first at ${at}: ${a[at]} against ${b[at]}`); };
  const both = (kind, one, two, note) => { const t0 = now(), a = one(), t1 = now(), b = two(), t2 = now(); tally[kind === 'rounds' ? 'js' : 'safeJs'] += t1 - t0; tally[kind === 'rounds' ? 'core' : 'safeCore'] += t2 - t1; if (log) log({kind, js: t1 - t0, core: t2 - t1, ...note(a)}); return [a, b]; };
  const put = inside('(x=>{ solverCore=x; })'), words = work => { const out = []; for (;;) { const s = work.next(); if (s.done) return [s.value, out.join('\n')]; out.push(JSON.stringify(s.value)); } };
  // (The list with levels, and that of the lower limit: made in JavaScript, its room given back, and made again with the core.)
  for (const [name, kind] of [['solverLevelWork', 'levels'], ['solverLimitGraphWork', 'limit']]) {
    const listing = E.context[name]; E.context[name] = function* (G, opts) {
      const place = `${kind} ${tally[kind]++}`, room = opts && opts.room || G.room, {used, peak} = room, both = inside('solverCore'); put({...both, [kind]: null}); const t0 = now(), [a, one] = words(listing(G, opts)), t1 = now(), after = [room.used, room.peak, room.short]; room.back(used); room.peak = peak; put(both); const {listed, failed} = core, t2 = now(), [b, two] = words(listing(G, opts)), t3 = now();
      tally[`${kind}Js`] += t1 - t0; tally[`${kind}Core`] += t3 - t2; if (core.failed !== failed) wrong.push(`${place}: the core failed: ${core.why}`); else if (G.whittles.length && core.listed === listed && b.limited !== 'memory' && b.limited !== 'step') wrong.push(`${place}: the core did not do it`); if (one !== two) wrong.push(`${place}: other words`); if ([room.used, room.peak, room.short].join() !== after.join()) wrong.push(`${place}: room ${after} against ${[room.used, room.peak, room.short]}`);
      const why = graphsApart(a, b); if (why) wrong.push(`${place}: ${why}`); if (b.flat) tally[kind === 'limit' ? 'bounded' : 'listed'] += b.flat.places; else tally.cut++; return b;
    };
  }
  put({
    levels: core.levels, limit: core.limit,
    * rounds(G, priceOf, opts, take) {
      const place = `solving ${tally.solved++} (${G.flat.places} places)`, [a, b] = both('rounds', () => { let mine = 0; const R = run(js.rounds(G, priceOf, opts, n => { take(n); mine += n; })); take(-mine); return R; }, () => run(core.rounds(G, priceOf, opts, take)), R => ({places: G.flat.places, steps: G.flat.steps, results: G.flat.results, rounds: R.rounds}));
      apart(`${place}, costs`, a.V, b.V); apart(`${place}, steps`, a.taken, b.taken); for (const k of ['expected', 'rounds', 'converged', 'certain', 'stopped', 'full']) if (!Object.is(a[k], b[k])) wrong.push(`${place}, ${k}: ${a[k]} against ${b[k]}`);
      tally.places += G.flat.places; tally.most = Math.max(tally.most, G.flat.places); tally.rounds += a.rounds; if (a.converged) tally.converged++; return b;
    },
    * safe(...given) {
      const place = `certain ${tally.safe++} (${given[0].places} places)`, copy = given.slice(); if (copy[2]) copy[2] = copy[2].slice(); const [a, b] = both('safe', () => run(js.safe(...copy)), () => run(core.safe(...given)), () => ({places: given[0].places}));
      apart(`${place}, places`, Uint8Array.from(a.safe, x => x ? 1 : 0), Uint8Array.from(b.safe, x => x ? 1 : 0)); apart(`${place}, steps`, a.first, b.first); return b;
    },
  });
  return {wrong, tally, core};
}
module.exports = {twin, graphsApart};
