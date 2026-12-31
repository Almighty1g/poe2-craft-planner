'use strict';
// What the page says of a plan that is not the cheapest but the simplest good one (plan.simple), and why a plan starts over: on the cards, for a pasted item and in practice.
// Every number in these words is held against the plan's own graph. (The plans themselves: tests/simple-plan.test.cjs.)
const test = require('node:test'), assert = require('node:assert/strict'), path = require('node:path'), vm = require('node:vm');
const {prng, pick, SHIFT, randomCraft, awkwardCraft, contextOf} = require('./support/solver-kit.cjs'), {crafts, load} = require('./bench/crafts.cjs'), {MARKETS} = require('./support/markets.cjs'), {text, page, priced, html, plain, inPage} = require('./support/page-kit.cjs');
const bench = name => load(path.resolve(__dirname, '..')).one(crafts.find(c => c.name === name)), made = new Map();
// A measured craft with its plan as the page has it, made once.
const solved = name => { if (!made.has(name)) { const {E, C} = bench(name), view = E.context.V.planForPage(C, {trials: 0}); made.set(name, {E, C, V: E.context.V, view, plan: view.plan}); } return made.get(name); };
const inside = (E, code) => vm.runInContext(code, E.context), claimOf = (E, plan) => { const {title, claim} = E.context.planClaim(plan, []); return [title, text(claim)]; };

// ---------- the simplest good plan ----------
test('the heading and the line under the cost: not the cheapest plan, what the cheapest one costs less, and what that would take', () => {
  // general-1026: the cheapest plan is proven to be that. It costs 3.2% less, takes as many steps, and throws twice as many bases away.
  const a = solved('general-1026'), x = a.plan.simple; assert.ok(x.cheapest.provenCheapest && !a.plan.provenCheapest); const [title, claim] = claimOf(a.E, a.plan); assert.equal(title, 'Simplest good plan for this craft');
  assert.equal(claim, `This is the simplest good plan, not the cheapest. The cheapest plan costs ${(100 * (1 - x.cheapest.expected / a.plan.expected)).toFixed(1)}% less by the planner's averages, but it throws away about ${x.cheapest.bases.toFixed(1)} bases. This one throws away about ${x.bases.toFixed(1)}. If a base costs more than 13 ex, this plan is the cheaper one.`);
  assert.doesNotMatch(claim, /found|could be saved|proven/); assert.ok(!('proof' in a.plan) && a.plan.proof === undefined, 'nothing is left to prove');
  // general-1042: fewer bases and fewer steps. general-1012: the cheapest one is only the cheapest that was found, and the page says why that is not proven.
  const b = solved('general-1042'), y = b.plan.simple; assert.match(claimOf(b.E, b.plan)[1], new RegExp(`The cheapest plan costs 1\\.5% less by the planner's averages, but it throws away about ${Math.round(y.cheapest.bases)} bases and takes about ${Math.round(y.cheapest.steps)} steps\\. This one throws away about ${Math.round(y.bases)} bases and takes about ${Math.round(y.steps)} steps\\. If a base costs more than 1\\.1 ex, this plan is the cheaper one\\.$`));
  const c = solved('general-1012'); assert.match(claimOf(c.E, c.plan)[1], /^This is the simplest good plan, not the cheapest\. The cheapest one we found costs 0\.2% less .* this plan is the cheaper one\. How much a better plan could save isn't known\. Why the cheapest isn't proven .*putting a Forgemark on a mod you want to keep/);
  // general-1030: fewer bases for more steps. That is said, too.
  const d = solved('general-1030'), z = d.plan.simple; assert.ok(z.steps > z.cheapest.steps); assert.match(claimOf(d.E, d.plan)[1], new RegExp(`but it throws away about 8 bases\\. This one throws away about 2\\.4 bases, but it takes more steps: about ${Math.round(z.steps)}, not ${Math.round(z.cheapest.steps)}\\.`));
  // The whole page, the copied steps, the notes and the plain block say the same, and nowhere is it called the cheapest.
  for (const {E, V, view, plan, C} of [a, b, c, d]) {
    const shown = text(V.planViewHTML(view, {basePrice: C.basePrice, startPrice: C.startPrice, finish: C.start.rarity !== 'normal'})), said = claimOf(E, plan)[1]; assert.match(shown, /^Simplest good plan for this craft /); assert.ok(shown.includes(said.slice(0, 200)), said); assert.doesNotMatch(shown, /Cheapest plan|Best plan found|Not proven to be the cheapest/);
    const copied = V.planText(plan, 'x'); assert.ok(copied.includes(`This is the simplest good plan, not the cheapest. ${E.context.pvSimple(plan)}`)); assert.ok(plan.caveats.some(t => t.startsWith(`Simplest good plan: the planner found a cheaper plan (${E.context.costDisp(plan.simple.cheapest.expected)})`)));
    assert.match(text(E.solverPlanHTML(plan)), /This is not the cheapest plan that was found \([\d.,]+ ex\), but one that is less work: on average it throws [\d.]+ bases away, not [\d.]+, and takes \d+ steps, not \d+\./);
    // (The bases that the shopping list has are these, and the first one.)
    const list = text(V.planShoppingHTML(plan, C.basePrice, C.startPrice)), bases = plan.expectedCounts['a fresh base'] || 0; if (bases > 1) assert.match(list, new RegExp(`About ${(Math.ceil(bases - 1e-9) + (plan.steps[0].position.rarity === 'normal' ? 1 : 0)).toLocaleString()} `));
  }
});

test('from the price of a base that is named on, the simple plan is the cheaper one; and the price is never named too low', () => {
  let named = 0; for (const name of ['general-1012', 'general-1015', 'general-1026', 'general-1030', 'general-1042', 'general-1046', 'general-1052']) {
    const {E, C, plan} = solved(name), X = E.context, S = plan.solution, R = S.cheapest, said = /If a base costs more than ([\d.]+) ex, this plan is the cheaper one/.exec(claimOf(E, plan)[1]); if (!said) continue; named++;
    const at = price => [S, R].map(x => X.solverEvaluate(x, k => k === 'base:new' ? price : C.p(k))), [mine, other] = at(Number(said[1])); assert.ok(mine <= other * (1 + 1e-9), `${name}: at ${said[1]} ex ${mine} against ${other}`);
    const [low, least] = at(C.basePrice); assert.ok(low > least, name); const step = Number(said[1]) < 10 ? 0.1 : 1, [before, that] = at(Number(said[1]) - step); assert.ok(before > that * (1 - 1e-9), `${name}: not already at ${Number(said[1]) - step}`);
  }
  assert.ok(named >= 5, `${named}`);
});

test('a simple plan made up: one base, no bases, a hair cheaper, another item like the first, other currencies; and one that costs the same is the cheapest like any other', () => {
  const E = page(), X = E.context, plan = (x, more = {}) => ({ok: true, expected: 102, calculated: 102, converged: true, provenCheapest: false, least: null, leftOut: [], guessedPrices: [], startOver: {positions: 3, basePrice: 5, boughtAgain: 0}, whittling: null, ...more, simple: {expected: 102, more: 0.02, bases: 0, steps: 20, ...x, cheapest: {expected: 100, bases: 0, steps: 40, provenCheapest: true, ...x.cheapest}}}), said = (...a) => X.pvSimple(plan(...a));
  assert.equal(said({}), "The cheapest plan costs 2% less by the planner's averages, but it takes about 40 steps. This one takes about 20.");
  assert.equal(said({cheapest: {bases: 1, steps: 20}}), "The cheapest plan costs 2% less by the planner's averages, but it throws away about 1 base. This one throws away none. If a base costs more than 7 ex, this plan is the cheaper one.");
  assert.equal(said({more: 0.0004, bases: 1234, steps: 9999, cheapest: {bases: 2345, steps: 12345, provenCheapest: false, expected: 101.96}}), "The cheapest one we found costs under 0.1% less by the planner's averages, but it throws away about 2,300 bases and takes about 12,300 steps. This one throws away about 1,200 bases and takes about 10,000 steps. If a base costs more than 5.1 ex, this plan is the cheaper one.");
  assert.match(said({cheapest: {bases: 4, steps: 20}}, {startOver: {positions: 0, startPrice: 40, boughtAgain: 2}}), /If another item like your first costs more than 41 ex, this plan is the cheaper one\.$/);
  // (Both kinds of base in one plan, a price that would have to double, or a free base: nothing is said of the price.)
  for (const startOver of [{positions: 2, basePrice: 5, startPrice: 9, boughtAgain: 1}, {positions: 2, basePrice: 0.1, boughtAgain: 0}, {positions: 2, basePrice: 0, boughtAgain: 0}]) assert.doesNotMatch(said({cheapest: {bases: 4, steps: 20}}, {startOver}), /cheaper one/);
  Object.assign(E.PRICES, {display: 'divine', rates: {divine: 200}}); assert.match(said({cheapest: {bases: 4, steps: 20}}, {startOver: {positions: 1, basePrice: 900, boughtAgain: 0}}), /more than 4\.6 div, this/); assert.deepEqual([905, 900, 1980, 1981, 2010].map(inside(E, 'pvNoLess')), ['4.6 div', '4.5 div', '9.9 div', '10 div', '11 div']); Object.assign(E.PRICES, {display: 'exalted', rates: {}});
  // What is known of the cheapest one is said of that one: how much could be saved at most is about this plan.
  assert.match(claimOf(E, plan({cheapest: {provenCheapest: false}}, {least: 80}))[1], /^This is the simplest good plan, not the cheapest\. The cheapest one we found .* At most 22% could be saved: no plan costs less than 80 ex, by the planner's averages\./);
  // Later the better limit can prove it (plan.proved): then it is "the cheapest plan", unless its number does not go by the averages alone.
  const later = {least: 100, proved: true}; assert.match(claimOf(E, plan({cheapest: {provenCheapest: false, plain: true}}, later))[1], /The cheapest plan costs 2% less .* The check in the background has finished\.$/); assert.match(claimOf(E, plan({cheapest: {provenCheapest: false, plain: false}}, later))[1], /The cheapest one we found costs 2% less .* At most 2% could be saved.* The check in the background has finished\./);
  assert.match(claimOf(E, plan({cheapest: {provenCheapest: false, plain: true}}, {...later, stopped: true}))[1], /one we found .* You stopped the search before it was done/);
  assert.deepEqual([plan({}), plan({cheapest: {provenCheapest: false}}), {provenCheapest: false}, {provenCheapest: true}].map(inside(E, 'planCheckedWord')), ['Cost checked.', 'Cost checked. Still working out how much could be saved at most.', 'Cost checked. Still looking for proof that it is the cheapest.', 'Cost checked.']); assert.match(html, /:planCheckedWord\(solved\.plan\),/);
  // The same cost: no word of it, and the claims of any plan.
  const same = plan({more: 1e-9, expected: 100, cheapest: {steps: 40}}, {expected: 100, provenCheapest: true}); assert.deepEqual(claimOf(E, same)[0], 'Cheapest plan for this craft'); assert.doesNotMatch(claimOf(E, same)[1], /simplest/);
  // Checked on full items the simple one can turn out to be the cheaper one as well (only with Omen of Whittling). Then it is the best plan found, with the reasons of any plan, and nothing is said of the other.
  const better = plan({more: -0.03, expected: 97, cheapest: {provenCheapest: false}}, {expected: 97, least: 80, whittling: {searched: true}}); assert.equal(claimOf(E, better)[0], 'Best plan found for this craft'); assert.match(claimOf(E, better)[1], /^⚠ Not proven to be the cheapest\. At most 18% could be saved/); assert.doesNotMatch(claimOf(E, better)[1], /simplest|we found/i); assert.equal(inside(E, 'planCheckedWord')(better), 'Cost checked. Still looking for proof that it is the cheapest.');
  assert.equal(X.planWord({what: 'simple'}), 'Looking for a simpler plan that costs about the same.'); assert.equal(X.planWord({what: 'simple', round: 3}), 'Looking for a simpler plan that costs about the same.'); assert.equal(X.planWord({what: 'over', round: 2}), "Working out when it's better to start over.");
});

// ---------- why a plan starts over ----------
// How many mods are on an item of the plan that nobody asked for, and how many that somebody did, by the solver's own counting.
const onItem = (E, M, s) => { const on = s.t.reduce((n, x) => n + x, 0); return {on, junk: E.context.solverCount(M, s, 'prefix') + E.context.solverCount(M, s, 'suffix') - on}; };
// Is that what it costs to go on with every item that the plan gives up, until it is one that the plan goes on with (S.goOn: that less what the plan says of the item)? By a way of its own. First, from which of them that is sure to come about without starting
// over: only of the others nothing is known (Infinity). Then the equations: each costs what the best of its steps does, with what comes of it at its own cost. Every step costs something, so there is only one list of numbers that fits.
// (A place in between, where an orb still owes a modifier or where it is open which of several alike has come, is worth what it leads to: there nothing is started over either.) Returns how many items it looked at.
function checkFixing(S, what) {
  const {flat, V, menu, goOn} = S, N = flat.places, NONE = 0xffffffff, again = u => ['restart', 'rebuy'].includes(menu[flat.entry(u)].kind), up = i => S.taken[i] !== NONE && again(S.taken[i]), pass = i => S.through[i] && S.safe[i] && !S.done[i], list = [], can = Uint8Array.from(S.safe, x => x ? 1 : 0);
  for (let i = 0; i < N; i++) if (up(i) || pass(i)) { const l = []; for (let u = flat.from[i]; u < flat.from[i] + flat.count[i]; u++) if (!again(u) && !(S.gone && S.gone[flat.entry(u)]) && !(S.skip && S.skip.has(u))) l.push(u); list.push([i, l]); }
  for (let shrunk = true; shrunk;) { shrunk = false; const out = Uint8Array.from({length: N}, (_, i) => can[i] && !up(i) && !pass(i) ? 1 : 0); for (let grew = true; grew;) { grew = false; for (const [i, steps] of list) if (can[i] && !out[i] && steps.some(u => flat.all(u, can) && flat.some(u, out))) { out[i] = 1; grew = true; } list.reverse(); } for (const [i] of list) if (can[i] && !out[i]) { can[i] = 0; shrunk = true; } }
  const W = Float64Array.from(V), far = new Float64Array(N), known = new Uint8Array(N), at = i => { if (known[i]) return W[i]; known[i] = 1; if (up(i)) { far[i] = Math.abs(goOn[i]); return W[i] = V[i] + goOn[i]; } if (!pass(i)) return W[i]; let sum = 0; flat.each(flat.from[i], (j, p) => { sum += p * at(j); far[i] = Math.max(far[i], far[j]); }); return W[i] = sum; };
  let looked = 0; for (const [i, steps] of list) { if (!up(i)) { assert.ok(goOn[i] !== goOn[i], what); continue; } looked++; if (!can[i]) { assert.equal(goOn[i], Infinity, `${what}: item ${i}`); continue; } assert.ok(goOn[i] < Infinity, `${what}: item ${i} can be fixed`);
    let least = Infinity, size = Math.abs(goOn[i]); for (const u of steps) { if (!flat.all(u, can)) continue; let sum = S.cost[flat.entry(u)] * flat.again(u); flat.each(u, (j, p) => { sum += p * at(j); if (far[j] < Infinity) size = Math.max(size, far[j]); }); least = Math.min(least, sum); }
    assert.ok(Math.abs(least - at(i)) <= 3e-7 * size + 1e-9 * V[i] + 1e-9 || !S.simple && goOn[i] === 0 && least < at(i) + 1e-9 * V[i], `${what}: item ${i} costs ${goOn[i]} more, and by its steps ${least - V[i]}`); }
  return looked;
}
const STARTS = /^Your item has (?:(no mods on it)|(?:only )?(all|\d+) (?:of the )?(\d+)? ?mods you want|(\d+(?: (?:or|to) \d+)?) (extra )?mods?(?: you don't want)? and none that you (?:do|want))(?:, and (\d+(?: (?:or|to) \d+)?) (extra )?mods?(?: you don't want)?)?\. /;
test('every step that starts over says what is wrong with the item, and what fixing it would cost against a new one: the numbers are those of the plan\'s own graph', t => {
  const R = prng(818 + SHIFT), tally = {plans: 0, fits: 0, cards: 0, items: 0, close: 0, dead: 0, none: 0, simple: 0, extras: 0, under: 0, some: 0, levels: 0, on: 0, none0: 0, rebuy: 0, pasted: 0};
  while ((tally.cards < 150 || tally.extras < 5 || tally.rebuy < 3 || tally.simple < 8 || tally.close < 5 || tally.on < 40 || tally.none0 < 40 || tally.levels < 8) && tally.plans < 400) {
    const E = priced({...MARKETS[pick(R, ['LIVE_LIKE', 'CHEAP_OMENS', 'BUILTIN_LIKE'])], ...(R() < 0.25 ? {'Omen of Whittling': pick(R, [1, 10]), 'Omen of Greater Exaltation': pick(R, [0.2, 3])} : {})}), X = E.context, V = X.V, odd = R() < 0.5; // (Now and then a plan that goes much further for less work, and for which a base is a step like any other.)
    if (R() < 0.35) Object.assign(inside(E, 'SOLVER_SIMPLE'), {base: 0, rate: 0.6, share: 0.4}); const craft = odd ? awkwardCraft(E, 40000 + tally.plans + SHIFT) : randomCraft(E, R), C = odd ? contextOf(E, craft) : Object.assign(E.planContext(craft.base, [], [], craft.targets, craft.ilvl, 'normal', 'custom', {basePrice: pick(R, [1, 5, 40]), leftovers: R() < 0.4}), {league: 'challenge'});
    if (odd) { C.basePrice = pick(R, [null, 5, 40]); if (craft.rarity !== 'normal') C.startPrice = pick(R, [2, 20]); } tally.plans++; const plan = E.solvePlan(C, {maxStates: 2500, simple: R() < 0.7}); if (!plan.ok || !(plan.startOver.positions + plan.startOver.boughtAgain)) continue; const S = plan.solution, M = S.M, up = plan.expected / plan.calculated; if (plan.simple) tally.simple++; if (S.base) tally.levels++;
    tally.fits += checkFixing(S, `craft ${tally.plans}`);
    for (const s of plan.steps) { const again = ['restart', 'rebuy'].includes(s.kind); assert.equal(!!s.over, again, s.item); if (!again) continue; const own = S.goOn[s.id]; if (own === Infinity) assert.equal(s.over.more, null); else assert.ok(Math.abs(s.over.more - up * own) <= 1e-12 * Math.abs(own), `${s.item}: ${s.over.more} against ${own}`); if (!plan.simple) assert.ok(own >= 0, `${s.item}: fixing it is cheaper by ${-own}`); assert.equal(!!s.over.extras, !!C.leftovers); }
    for (const c of V.planCards(plan)) {
      if (!['restart', 'rebuy'].includes(c.kind)) { assert.doesNotMatch(V.pvWhy(c), /Fixing it|starting over|Going on with/); continue; } if (c.position.dead) { tally.dead++; assert.equal(V.pvWhy(c), ''); continue; }
      const why = V.pvWhy(c), has = STARTS.exec(why); assert.ok(has, why); tally.cards++; tally.items += c.items.length; if (c.kind === 'rebuy') tally.rebuy++;
      // What is on it: over all items of the card.
      const all = c.items.map(s => onItem(E, M, S.stateAt(s.id))), range = l => { const a = Math.min(...l), b = Math.max(...l); return a === b ? String(a) : `${a} ${b === a + 1 ? 'or' : 'to'} ${b}`; }, junk = range(all.map(x => x.junk)), on = all[0].on; assert.ok(all.every(x => x.on === on), why);
      if (!on) assert.equal(junk === '0' ? has[1] : has[4], junk === '0' ? 'no mods on it' : junk, why); else { assert.equal(has[2] === 'all' ? M.n : Number(has[2]), on, why); if (has[3]) assert.equal(Number(has[3]), M.n, why); assert.equal(has[6] || '0', junk, why); } if (has[5] || has[7]) { assert.ok(C.leftovers, why); tally.extras++; } else if (junk !== '0') assert.ok(!C.leftovers, why);
      // And what it says of the cost.
      const known = c.items.map(s => s.over.more).filter(x => x != null), fix = known.map(x => x + c.price), lo = X.costDisp(Math.min(...fix)), hi = X.costDisp(Math.max(...fix)), price = X.costDisp(c.price), near = fix.filter(x => x - c.price <= 0.25 * c.price).length, under = known.filter(x => x < 0).length, fresh = c.kind === 'rebuy' ? 'another one like your first' : 'a fresh base', rest = why.slice(has[0].length);
      assert.ok(c.items.every(s => 'more' in s.over && !!s.over.simple === !!plan.simple), why); if (under) { assert.ok(plan.simple, why); tally.under++; } if (!known.length) { assert.equal(rest, 'Nothing is sure to fix it.'); tally.none++; continue; }
      const some = known.length < c.items.length, close = !near ? '' : near === fix.length ? ", so it's close" : ", so at times it's close", even = under ? "but it's more work" : "or a little more, so it's close"; if (some) tally.some++; if (near && !under) tally.close++;
      // An item with wanted mods on it, or one that is worth more than a new one even so: what going on costs more. (To fix such an item is not to finish it.)
      if (on || known.some(x => x < 0 && x + c.price <= 0)) { tally.on++; const far = known.map(Math.abs), a = X.costDisp(Math.min(...far)), b = X.costDisp(Math.max(...far)), go = some ? 'At times nothing is sure to fix it. Where it can be fixed, going on with it would cost' : 'Going on with it would cost', start = `starting over ${c.kind === 'rebuy' ? 'with' : 'on'} ${fresh} (${price})`;
        assert.equal(rest, under && under < known.length ? `${go} more or be more work, on average, than ${start}.` : b === '0 ex' ? `${go} about as much as ${start}, ${even}.` : `${go} ${a === '0 ex' ? `up to about ${b}` : `about ${a === b ? a : `${a.replace(/ ex$/, '')} to ${b}`}`} ${under ? 'less' : 'more'}, on average, than ${start}${under ? ", but it's more work" : close}.`); continue; }
      const start = some ? 'At times nothing is sure to fix it. Where it can be fixed, that would cost' : 'Fixing it would cost'; tally.none0++;
      if (lo === price && hi === price) assert.equal(rest, `${start} about as much as ${fresh} (${price}), ${even}.`);
      else assert.equal(rest, `${start} about ${lo === hi ? lo : `${lo.replace(/ ex$/, '')} to ${hi}`} on average, and ${fresh} costs ${price}${under === known.length ? ', but fixing it is more work' : under ? ". Where fixing it is cheaper, it's more work" : close}.`);
    }
    // For one item, as a pasted one is asked about: the same as the plan's step for it.
    const kept = V.planKeep(plan); for (const s of plan.steps) if (s.over && !s.position.dead) { const got = kept.steps.get(E.solverKey(S.stateAt(s.id))); assert.ok(got && Math.abs((got.over.more == null ? -1 : got.over.more) - (s.over.more == null ? -1 : s.over.more)) < 1e-9 * Math.max(1, S.V[s.id])); tally.pasted++; }
  }
  t.diagnostic(JSON.stringify(tally)); assert.ok(tally.cards >= 150 && tally.close >= 5 && tally.simple >= 8 && tally.dead > 3 && tally.extras > 4 && tally.rebuy > 2 && tally.pasted > 150 && tally.on >= 40 && tally.none0 >= 40 && tally.levels >= 8, JSON.stringify(tally));
});

test('the sentence for items made up by hand: no mods, all of yours, extras, a wide range, no other way, not known, and a simple plan that saves work', () => {
  const E = page(), X = E.context, side = (n, more) => ({plain: n, crafted: 0, desecrated: 0, fractured: 0, ...more}), pos = (on, missing, pre, suf, more = {}) => ({rarity: 'rare', on, missing, blocked: [], fractured: [], crafted: [], blockers: [], toRemove: [], others: {prefix: side(pre), suffix: side(suf)}, pending: 0, unrevealed: false, ...more});
  const card = (items, kind = 'restart', price = 94) => X.pvOver({kind, price, position: items[0][0], ledger: {}, items: items.map(([position, over]) => ({position, over}))}), W = ['a', 'b', 'c'], over = (more, extras, simple) => ({...(more === undefined ? {} : {more}), ...(extras ? {extras: true} : {}), ...(simple ? {simple: true} : {})}), three = "Your item has 3 mods you don't want and none that you do. ", bad = pos([], W, 2, 1);
  assert.equal(card([[pos([], W, 2, 1), over(26)]]), "Your item has 3 mods you don't want and none that you do. Fixing it would cost about 120 ex on average, and a fresh base costs 94 ex.");
  assert.equal(card([[pos([], W, 2, 1), over(19)]]), "Your item has 3 mods you don't want and none that you do. Fixing it would cost about 113 ex on average, and a fresh base costs 94 ex, so it's close.");
  assert.equal(card([[pos([], W, 0, 1), over(0.2)]]), "Your item has 1 mod you don't want and none that you do. Fixing it would cost about as much as a fresh base (94 ex), or a little more, so it's close.");
  assert.equal(card([[pos(['a'], ['b', 'c'], 2, 1), over(3)], [pos(['a'], ['b', 'c'], 2, 3), over(200)]]), "Your item has 1 of the 3 mods you want, and 3 to 5 mods you don't want. Going on with it would cost about 3 to 200 ex more, on average, than starting over on a fresh base (94 ex), so at times it's close.");
  assert.equal(card([[pos(W, [], 0, 1), over(500)]], 'rebuy', 40), "Your item has all 3 mods you want, and 1 mod you don't want. Going on with it would cost about 500 ex more, on average, than starting over with another one like your first (40 ex).");
  assert.equal(card([[bad, over(500)]], 'rebuy', 40), `${three}Fixing it would cost about 540 ex on average, and another one like your first costs 40 ex.`);
  assert.equal(card([[pos(['a'], ['b', 'c'], 0, 0), over(500)]]), 'Your item has only 1 of the 3 mods you want. Going on with it would cost about 500 ex more, on average, than starting over on a fresh base (94 ex).');
  // One that has some of yours on it is not finished when it is fixed. So the difference is said, however small it is.
  const one = pos(['a'], ['b', 'c'], 2, 1), mine = "Your item has 1 of the 3 mods you want, and 3 mods you don't want. ";
  assert.equal(card([[one, over(20)]]), `${mine}Going on with it would cost about 20 ex more, on average, than starting over on a fresh base (94 ex), so it's close.`); assert.equal(card([[one, over(0.01)]]), `${mine}Going on with it would cost about as much as starting over on a fresh base (94 ex), or a little more, so it's close.`);
  assert.equal(card([[one, over(0.01)], [one, over(50)]]), `${mine}Going on with it would cost up to about 50 ex more, on average, than starting over on a fresh base (94 ex), so at times it's close.`); assert.equal(card([[one, over(null)], [one, over(50)]]), `${mine}At times nothing is sure to fix it. Where it can be fixed, going on with it would cost about 50 ex more, on average, than starting over on a fresh base (94 ex).`);
  assert.equal(card([[one, over(-0.01, false, true)]]), `${mine}Going on with it would cost about as much as starting over on a fresh base (94 ex), but it's more work.`); assert.equal(card([[one, over(-5, false, true)], [one, over(-30, false, true)]]), `${mine}Going on with it would cost about 5 to 30 ex less, on average, than starting over on a fresh base (94 ex), but it's more work.`);
  assert.equal(card([[one, over(-5, false, true)], [one, over(30, false, true)]]), `${mine}Going on with it would cost more or be more work, on average, than starting over on a fresh base (94 ex).`);
  assert.equal(card([[pos([], W, 3, 2), over(100, true)]]), 'Your item has 5 extra mods and none that you want. Fixing it would cost about 194 ex on average, and a fresh base costs 94 ex.'); assert.match(card([[pos(['a', 'b'], ['c'], 0, 1), over(100, true)]]), /^Your item has 2 of the 3 mods you want, and 1 extra mod\. /);
  assert.equal(card([[pos([], W, 0, 0), over(50)]]), 'Your item has no mods on it. Fixing it would cost about 144 ex on average, and a fresh base costs 94 ex.');
  assert.equal(card([[pos([], W, 1, 0), over(null)]]), "Your item has 1 mod you don't want and none that you do. Nothing is sure to fix it."); assert.equal(card([[pos([], W, 1, 0)]]), "Your item has 1 mod you don't want and none that you do. Going on with it would cost more, on average, than starting over.");
  // A plan that goes for less work gives an item up that could be fixed for less: then that is said, with its number.
  assert.equal(card([[bad, over(-0.2, false, true)]]), `${three}Fixing it would cost about as much as a fresh base (94 ex), but it's more work.`); assert.equal(card([[bad, over(-50, false, true)]]), `${three}Fixing it would cost about 44 ex on average, and a fresh base costs 94 ex, but fixing it is more work.`);
  assert.equal(card([[bad, over(-50, false, true)], [bad, over(26, false, true)]]), `${three}Fixing it would cost about 44 to 120 ex on average, and a fresh base costs 94 ex. Where fixing it is cheaper, it's more work.`);
  // An item that is worth more than a new one, though the plan gives it up: there is no price for fixing it.
  assert.equal(card([[bad, over(-100, false, true)], [bad, over(-3, false, true)]]), `${three}Going on with it would cost about 3 to 100 ex less, on average, than starting over on a fresh base (94 ex), but it's more work.`); assert.equal(card([[bad, over(-100, false, true)], [bad, over(5, false, true)]]), `${three}Going on with it would cost more or be more work, on average, than starting over on a fresh base (94 ex).`);
  // Not known what fixing it costs (no room or no time): of the cheapest plan it is still sure that it costs more, of a simple one that it costs more or is more work.
  assert.equal(card([[bad, over()]]), `${three}Going on with it would cost more, on average, than starting over.`); assert.equal(card([[bad, over(undefined, false, true)]]), `${three}Going on with it would cost more or be more work, on average, than starting over.`);
  // Some items of the card can't be fixed for sure, others can.
  assert.equal(card([[bad, over(null)], [bad, over(26)]]), `${three}At times nothing is sure to fix it. Where it can be fixed, that would cost about 120 ex on average, and a fresh base costs 94 ex.`); assert.equal(card([[bad, over(null)], [bad, over(null)]]), `${three}Nothing is sure to fix it.`);
  // Whatever kind a mod that nobody asked for is of, it counts once: also one that is in two lists of the engine.
  const junk = inside(E, 'pvJunk')(pos([], W, 1, 0, {others: {prefix: side(1, {crafted: 1, fractured: 1}), suffix: side(0, {desecrated: 1, unknown: 2})}, blockers: [{count: 2, blocks: ['a']}, {count: 1, blocks: ['b'], named: 'x'}], toRemove: ['x', 'y'], resistances: ['r'], unrevealed: true, abyssalMark: 'prefix'})); assert.equal(junk, 3 + 3 + 2 + 2 + 1 + 1 + 1);
});

test('no work left for what fixing would cost: the cards say what is wrong all the same, and only what is sure of the plan', () => {
  for (const [simple, sure] of [[false, 'cost more, on average'], [true, 'cost more or be more work, on average']]) {
    const {E, C} = bench('general-1042'), V = E.context.V; Object.assign(inside(E, 'SOLVER_FIX'), {part: 0, least: 10}); const plan = E.solvePlan(C, {simple}), full = (() => { const {E, C} = bench('general-1042'); return E.solvePlan(C, {simple}); })(); assert.equal(!!plan.simple, simple); assert.equal(plan.expected, full.expected); assert.deepEqual([plan.stopped, plan.spent, plan.converged], [undefined, undefined, true]);
    const cards = V.planCards(plan).filter(c => ['restart', 'rebuy'].includes(c.kind) && !c.position.dead); assert.ok(cards.length >= 2); for (const c of cards) { const why = V.pvWhy(c); assert.match(why, STARTS); assert.ok(why.endsWith(`Going on with it would ${sure}, than starting over.`), why); }
    assert.ok(full.steps.some(s => s.over && s.over.more > 0)); assert.ok(plan.steps.every(s => !s.over || !('more' in s.over)));
  }
});

test('a pasted item and practice say the same of it: what is wrong with this very item', async () => {
  const {E, C, V, plan} = solved('general-1012'), X = E.context, PL = E.practicePlan(plan), kept = PL.kept, ring = PL.C; let looked = 0, P = E.practiceStart(ring, {seed: 11 + SHIFT});
  for (let n = 0; n < 4000 && looked < 12; n++) {
    const g = E.practiceGuide(ring, PL, P); if (g.done) { P = E.practiceStart(ring, {seed: 500 + n + SHIFT}); continue; } assert.ok(g.step, g.text);
    if (/^Start over/.test(g.text)) { const a = V.planStepFor(kept, E.practiceAsked(P.item)), mods = P.item.mods.length; if (a.position.dead) assert.match(g.why, /^The plan gives this item up: a mod you need is gone for good, or a fractured one is in the way\./); else { looked++; assert.ok(a.over, g.text); const said = STARTS.exec(g.why); assert.ok(said, g.why); assert.ok(g.why.startsWith(V.pvWhy(V.planCards({steps: [{chance: 1, results: [], ...a}]})[0])), g.why); const bad = Number(said[4] || said[6] || 0), good = said[2] ? said[2] === 'all' ? PL.M.n : Number(said[2]) : 0; assert.equal(bad + good, mods, `${mods} mods: ${g.why}`);
      const card = text(X.askHTML ? X.askSays({text: {}, parts: P.item.mods.map(m => ({entry: {text: m.name}, options: [{side: m.type, id: m.id, ti: m.ti}]})), had: [], pick: P.item.mods.map(() => 0), answer: a}, {base: '1', targets: [], conditional: false}) : ''); assert.ok(card.includes(V.pvWhy(V.planCards({steps: [{chance: 1, results: [], ...a}]})[0])), card); } }
    const got = E.practiceDo(ring, P, g.step, PL); assert.ok(!got.refused, g.text); P = got.P;
  }
  assert.ok(looked >= 8, `${looked} items given up that could still be finished`); assert.ok(C);
});

test('practice with a simple plan: the plan\'s own steps weigh nothing, what other steps cost adds up, and the approach does not claim that going on always costs more', () => {
  let below = 0, asked = 0; for (const name of ['general-1012', 'general-1042', 'general-1052']) {
    const {E, plan} = solved(name), PL = E.practicePlan(plan), D = PL.C; assert.equal(PL.simple, true); const out = E.practiceOutline(PL), over = out.lines.filter(l => /At times the plan starts over here|Start over when none/.test(l.text)); assert.ok(over.length > 0, out.lines.map(l => l.text).join('\n')); for (const l of over) { assert.match(l.text, /by the plan's count going on costs more or is more work\./); assert.doesNotMatch(l.text, /less than going on/); }
    // The bases that the lines name are those of the plan.
    const F = E.practiceFacts(PL); assert.ok(Math.abs(Object.values(F.parts).reduce((n, p) => n + p.bases, 0) - plan.simple.bases) < 1e-6 * plan.simple.bases + 1e-9); assert.ok(Math.abs(F.total - plan.calculated) < 1e-6 * plan.calculated);
    const R = prng(5 + SHIFT); for (let run = 0; run < 3; run++) { let P = E.practiceStart(D, {seed: 70 + run + SHIFT}); for (let n = 0; n < 60; n++) { const g = E.practiceGuide(D, PL, P); if (!g.step) break; const own = E.practiceCompare(D, PL, P, g.step); assert.ok(own.known && own.cost === 0 && own.same, JSON.stringify(own));
      if (R() < 0.3) { const tools = E.practiceActions(D, P).tools.filter(t => t.can && !t.mods && !t.unpriced.length), t = pick(R, tools), c = E.practiceCompare(D, PL, P, {tool: t.id}); if (c.known) { asked++; if (c.cost < -1e-9) below++; } }
      const got = E.practiceDo(D, P, g.step, PL); assert.ok(!got.refused); P = got.P; assert.ok(got.did.weighed.known && got.did.weighed.own && got.did.weighed.choice === 0); } const T = P.tally; assert.ok(Math.abs(E.practiceView(D, P, PL).spent.cost + E.practiceLook(PL, P.item).toGo - (T.start + T.luck + T.drift)) < 1e-6 * T.start, 'luck and drift are all there is to it'); }
  }
  assert.ok(asked > 20, `${asked} other steps, ${below} of them cheaper than the plan's own`);
});

test('through the page: a simple plan keeps its heading when the check and the better limit are there, and the line says what was still looked for', async () => {
  const {E, plan} = solved('general-1026'), page = {}, node = () => ({innerHTML: '', textContent: '', classList: {add() {}, toggle() {}}, querySelector: () => null}); for (const id of ['#plantitle', '#planclaim', '#plannews', '#plancheck', '#plancost', '#planmost', '#listsays']) page[id] = node(); const {title, claim} = E.context.planClaim(plan, []); page['#plantitle'].textContent = title; page['#planclaim'].innerHTML = claim;
  const F = solved('general-1026').E, solvedPlan = {plan: {...plan, solution: undefined}, checked: Promise.resolve({tries: 1234, margin: 0.001, cost: null}), proved: Promise.resolve(null)};
  const [checked, proved] = inPage(F, 'function changeInPlace(', "if(typeof document!==\"undefined\") [\"input\",\"change\"]", '[showChecked,showProved]', {$: id => page[id], out: {}, SOLVED: solvedPlan, window: {scrollBy() {}}});
  vm.runInContext('SOLVED=__s', Object.assign(F.context, {__s: solvedPlan})); await checked(solvedPlan); assert.equal(page['#plannews'].textContent, 'Cost checked.'); assert.match(page['#plancheck'].textContent, /^Checked by playing it 1,234 times on full items: the cost holds/); await proved(solvedPlan); assert.equal(page['#plantitle'].textContent, 'Simplest good plan for this craft'); assert.equal(page['#planclaim'].innerHTML, claim);
});
