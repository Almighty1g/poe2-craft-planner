'use strict';
// A search takes as long as it takes, and there is one answer at the end of it. So it has to be the same answer on every computer, however slow or busy; it says how far it is on the way; and it
// can be ended at any time: then the best plan that it had in hand is the answer, and says that it is not the end of the search.
const test = require('node:test'), assert = require('node:assert/strict'), vm = require('node:vm');
const {createEngine} = require('../engine.cjs'), {setPrices} = require('./support/fixed-prices.cjs'), {MARKETS} = require('./support/markets.cjs'), {plain, page, priced, baseNamed, modNamed, craft, lowest, CRAFTS, text} = require('./support/page-kit.cjs');
const OMEN = 'Omen of Whittling', near = (a, b, why) => assert.ok(Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(b)), `${why || ''}: ${a} against ${b}`);
// A Rare body armour of item level 12 with two modifiers to remove and two to add. With the runes as steps it has some 9,000 items, and 350 in the smallest search. The omen pays.
// (marks: whether the Forgemark currencies have a price. With them as steps the search states no lower limit: the planner places two per item, and the game sets no such limit.)
function armour({omen = 5, runes = true, marks = true} = {}) {
  const E = page(), base = baseNamed(E, 'Body Armour (DEX)'), tools = E.markToolsFor(base), flat = (name, level) => { const m = base.mods.find(x => x.name === name && !x.des && !x.essOnly); return E.flatten(m, m.tiers.findIndex(t => t.ilvl === level)); };
  setPrices(E, {...MARKETS.CHEAP_OMENS, [OMEN]: omen, [tools.plain]: marks ? 2 : undefined, [tools.greater]: marks ? 2 : undefined, [tools.perfect]: marks ? 10 : undefined, [tools.upgrading]: marks ? 10 : undefined, "Serle's Triumph": 60, "Astrid's Creativity": 60, "Artificer's Orb": 1});
  return {E, C: Object.assign(E.planContext(base, [], [flat('+# to Evasion Rating', 8), flat('# to # Physical Thorns damage', 1)], [flat('# Life Regeneration per second', 11), flat('Gain Deflection Rating equal to #% of Evasion Rating', 1)], 12, 'rare', 'finish', {leftovers: false, startPrice: 500, runeSteps: runes}), {league: 'challenge'})};
}
// Everything of an answer that a player can see.
const seen = ({plan, sim, check}) => { const {solution, ...shown} = plan; return plain({plan: shown, sim, check}); };

test('the answer is the same on a slow computer and on a busy one: nothing in it goes by the time', () => {
  const crafts = [armour, () => armour({omen: undefined}), CRAFTS['a rune in a new socket'], CRAFTS['Essence of the Abyss']]; let omen = 0;
  for (const make of crafts) {
    const want = (() => { const {E, C} = make(); return seen(E.context.V.planForPage(C)); })(); assert.ok(want.plan.ok); if (want.plan.whittling && want.plan.whittling.searched) omen++;
    // A clock on which every look takes a minute, and one that stands still for long and then jumps.
    for (const step of [() => 60000, n => n % 50 ? 0 : 3600000]) { const {E, C} = make(); let now = 0, looks = 0; E.context.Date = {now: () => now += step(++looks)}; assert.deepEqual(seen(E.context.V.planForPage(C)), want); }
  }
  assert.ok(omen > 0, `${omen} with the omen`);
});

test('driven in slices it says how far it is, and comes to the same plan', async () => {
  const one = armour(), want = seen(one.E.context.V.planForPage(one.C)), {E, C} = armour(), V = E.context.V, words = []; let turns = 0; Object.assign(E.context, {setTimeout: (f, ms) => { turns++; return setTimeout(f, ms); }});
  let now = 0; E.context.Date = {now: () => now += 7}; const got = await V.planDrive(V.planForPageWork(C), w => words.push(w)).done; assert.deepEqual(seen(got), want); assert.ok(turns > 50 && words.length > 20, `${turns} turns, ${words.length} words`);
  // First the smallest search, then everything: listing with a number that grows, solving, the levels for the omen.
  const kinds = words.map(w => `${w.first ? 'first ' : ''}${w.what}`).filter((x, i, l) => x !== l[i - 1]); assert.ok(kinds.indexOf('first solve') >= 0 && kinds.indexOf('list') > kinds.indexOf('first solve') && kinds.includes('levels'), kinds.join()); const list = words.filter(w => w.what === 'list' && !w.first); assert.ok(list.every((w, i) => !i || w.done >= list[i - 1].done) && list.at(-1).done > 2000 && list.at(-1).of > 2000, JSON.stringify(list.at(-1)));
  for (const w of words) assert.doesNotMatch(V.planWord(w), /undefined|NaN|\[object/);
  assert.equal(V.planWord({what: 'list', done: 123456, of: 350012}), 'Listing every item this craft can come to: 123,500 of about 350,000 so far.'); assert.equal(V.planWord({what: 'list', done: 40, of: 900, first: true}), 'First a small search, without the extras. Listing every item this craft can come to: 40 of about 900 so far.');
  assert.equal(V.planWord({what: 'levels', done: 5000, of: 4000}), 'Following the mod levels, for Omen of Whittling: 5,000 items so far.'); assert.equal(V.planWord({what: 'solve'}), 'Finding the cheapest step for every one of those items.'); assert.equal(V.planWord({what: 'solve', round: 1}), 'Finding the cheapest step for every one of those items.'); assert.equal(V.planWord({what: 'solve', round: 4}), 'Finding the cheapest step for every one of those items, round 4.'); assert.equal(V.planWord({what: 'check'}), 'Playing the plan to check what it costs.');
});

test('stopped at any time it gives the best plan that it had in hand, and says so; stopped before there was one it says that', () => {
  const whole = armour(), best = whole.E.solvePlan(whole.C), stopAt = (make, n) => { const {E, C} = make(), work = E.context.V.planForPageWork(C, {trials: 0}), stop = vm.runInContext('SOLVER_STOP', E.context); let step = work.next(), k = 0, after = 0; for (; !step.done && k < n; k++) step = work.next(); if (step.done) return null; for (; !step.done; after++) step = work.throw(stop); return {...step.value, after, E}; };
  // (How many looks there are in all, and where the smallest search ends.)
  let all = 0, first = 0; { const {E, C} = armour(); for (const w of E.context.V.planForPageWork(C, {trials: 0})) { all++; if (w.first) first = all; } } assert.ok(first > 3 && all > 5 * first, `${first} of ${all}`);
  const none = stopAt(armour, 1); assert.deepEqual([none.plan.ok, none.plan.reason], [false, 'stopped']); assert.match(text(none.E.context.V.planNoneHTML(none)), /^Stopped before there was a plan The search hadn't found one yet\. Press Generate to start it again\.$/); assert.match(text(none.E.context.V.planNoneHTML(none, true)), /Or use the recipe below/);
  let cost = Infinity, plans = 0, better = 0; for (let n = 1; n < all; n += Math.max(1, Math.floor(all / 12))) {
    const got = stopAt(armour, n), {plan} = got; assert.ok(got.after <= 6, `${got.after} looks after the stop at ${n}`); if (!plan.ok) { assert.equal(plan.reason, 'stopped'); assert.ok(n <= first, `${n} of ${all}: no plan`); continue; } plans++;
    assert.ok(plan.solution.certain && plan.expected >= best.expected * (1 - 0.02), `${n}`); assert.deepEqual([plan.stopped, plan.converged, plan.provenCheapest], [true, false, false]); if (n > first) { assert.ok(plan.expected <= cost * 1.02, `${n}: ${plan.expected} after ${cost}`); if (plan.expected < cost * 0.99) better++; cost = Math.min(cost, plan.expected); }
    assert.match(text(got.E.context.V.planViewHTML(got, {startPrice: 500, finish: true})), /^Best plan found for this craft .*⚠ Not proven to be the cheapest\. You stopped the search before it was done\. This is the best plan it had found\. .*(At most \d+% could be saved|How much a better plan could save isn't known|It can't save much)/); }
  assert.ok(plans > 8 && better > 1, `${plans} plans, ${better} times a better one`);
  // What is there of the limit by then is told: after the search with everything, before the omen is worked out.
  const bare = () => armour({marks: false}), lowest = (() => { const {E, C} = bare(); return E.solvePlan(C).expected; })(); let looks = 0; { const {E, C} = bare(), work = E.context.V.planForPageWork(C, {trials: 0}); while (!work.next().done) looks++; }
  const known = [0.35, 0.6, 0.8, 0.95].map(x => stopAt(bare, Math.floor(looks * x))).filter(x => x && x.plan.ok && x.plan.least != null); assert.ok(known.length > 0); for (const {plan} of known) assert.ok(plan.least <= lowest * (1 + 1e-9));
  // With Forgemarks as steps too, now that the search places every mark: a limit that is told is one for every plan. (None where the search placed fewer per item.)
  const marked = [0.6, 0.95].map(x => stopAt(armour, Math.floor(all * x)).plan); assert.ok(marked.some(plan => plan.least != null)); for (const plan of marked) { assert.ok(plan.least == null || plan.least <= best.expected * (1 + 1e-9), `${plan.least} against ${best.expected}`); if (plan.marksLimited) assert.equal(plan.least, null); }
});

test('stopped while the finished plan is played out: the plan is the finished one, checked by the tries that there were', () => {
  const whole = armour(), full = whole.E.context.V.planForPage(whole.C, {trials: 40}), words = []; { const {E, C} = armour(); for (const w of E.context.V.planForPageWork(C, {trials: 40})) words.push(w.what); } let last = words.length; while (words[last - 1] === 'check') last--; assert.ok(words.length - last > 40);
  for (const n of [last + 1, last + 20, words.length - 5, words.length - 1]) {
    const {E, C} = armour(), work = E.context.V.planForPageWork(C, {trials: 40}), stop = vm.runInContext('SOLVER_STOP', E.context); let step = work.next(); for (let k = 1; k < n; k++) step = work.next(); while (!step.done) step = work.throw(stop); const {plan, sim} = step.value;
    assert.equal(plan.ok, true, plan.detail); near(plan.solution.expected, full.plan.solution.expected); assert.ok(!sim || sim.trials < 40 && sim.asked === sim.trials && sim.completed === sim.trials, `${n}`); assert.match(text(E.context.V.planViewHTML(step.value, {startPrice: 500, finish: true})), /average cost/);
  }
});

test('ended from outside while it is driven: the promise gives that plan, also when the end comes before the beginning', async () => {
  const run = async when => { const {E, C} = armour(), V = E.context.V; let words = 0, go; Object.assign(E.context, {setTimeout}); let now = 0; E.context.Date = {now: () => now += 9}; go = V.planDrive(V.planForPageWork(C, {trials: 0}), w => { if (++words === when) go.stop(); }); if (!when) go.stop(); return go.done; };
  assert.deepEqual(plain((({ok, reason}) => ({ok, reason}))((await run(0)).plan)), {ok: false, reason: 'stopped'}); const {plan} = await run(12); assert.ok(plan.ok && plan.stopped);
  // Work that fails is told, not swallowed.
  const E = page(); Object.assign(E.context, {setTimeout}); await assert.rejects(E.context.V.planDrive((function* () { yield {}; throw Error('x'); })()).done, /x/);
});
