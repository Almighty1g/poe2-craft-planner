'use strict';
// Every graph that an engine solves is solved twice: in JavaScript (the reference) and in the solver core. twin(E) puts that in the place of the core of an engine made with {core: true}. The search goes on with
// what the core said, and every difference in it, to the last bit, is in the list `wrong` that comes back. tally: how many graphs, places and rounds, and the time that each took.
const vm = require('node:vm');
function twin(E, {now = () => performance.now(), log = null} = {}) {
  const inside = text => vm.runInContext(text, E.context), core = inside('solverCore'); if (!core) throw Error('the engine has no solver core');
  const js = {rounds: inside('solverRoundsWork'), safe: inside('solverSafePlacesWork')}, wrong = [], tally = {solved: 0, safe: 0, places: 0, most: 0, rounds: 0, converged: 0, js: 0, core: 0, safeJs: 0, safeCore: 0, first: 0};
  const bits = a => Buffer.from(a.buffer, a.byteOffset, a.byteLength), run = work => { for (;;) { const s = work.next(); if (s.done) return s.value; } };
  const apart = (what, a, b) => { if (a.length !== b.length) { wrong.push(`${what}: ${a.length} against ${b.length}`); return; } if (bits(a).equals(bits(b))) return; let n = 0, at = -1; for (let i = 0; i < a.length; i++) if (!Object.is(a[i], b[i])) { if (!n++) at = i; } wrong.push(`${what}: ${n} of ${a.length} differ, the first at ${at}: ${a[at]} against ${b[at]}`); };
  const both = (kind, one, two, note) => { const t0 = now(), a = one(), t1 = now(), b = two(), t2 = now(); tally[kind === 'rounds' ? 'js' : 'safeJs'] += t1 - t0; tally[kind === 'rounds' ? 'core' : 'safeCore'] += t2 - t1; if (log) log({kind, js: t1 - t0, core: t2 - t1, ...note(a)}); return [a, b]; };
  inside('(x=>{ solverCore=x; })')({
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
module.exports = {twin};
