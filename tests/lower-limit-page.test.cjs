'use strict';
// What comes after the plan, in the background: the check of its cost, then the better lower limit (planAfterWork, plan-view.js), and what the page says when it is there.
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const {crafts, load} = require('./bench/crafts.cjs');

const strip = s => s.replace(/<[^>]*>/g, '');
function after(name, {stopAt = Infinity, prices = {}} = {}) {
  const c = crafts.find(c => c.name === name), {E, C} = load(require('node:path').join(__dirname, '..')).one({...c, prices: {...c.prices, ...prices}}), V = E.context.V, view = V.planForPage(C, {trials: 0}), {plan} = view, told = [], had = !!plan.proof; assert.ok(!Object.keys(plan).includes('proof')); plan.solution = E.context.solverSlim(plan.solution);
  const work = E.context.planAfterWork(plan, x => told.push(x)), stop = vm.runInContext('SOLVER_STOP', E.context); let n = 0, ended = false; for (;;) { let step; try { step = n < stopAt ? work.next() : work.throw(stop); } catch (e) { assert.equal(e, stop); ended = true; break; } if (step.done) break; n++; }
  return {E, plan, view, told, had, n, ended, proved: (told.find(x => 'proved' in x) || {}).proved};
}
const claim = (E, plan) => { const {title, claim} = E.context.planClaim(plan, []); return [title, strip(claim)]; };

test('after the plan: a craft with marks that no mark can make cheaper is called the cheapest, and says that the check has finished; until then, or stopped, nothing changes', () => {
  const x = after('general-1113'), {E, plan, proved} = x; assert.ok(x.had && proved && proved.proven); assert.ok(Math.abs(proved.least / plan.expected - 1) < 1e-6); assert.equal(plan.proof, undefined);
  const before = claim(E, plan); assert.equal(before[0], 'Best plan found for this craft'); assert.match(before[1], /^⚠ Not proven to be the cheapest\. How much a better plan could save isn't known\.Why it isn't proven .*The planner doesn't yet try putting a Forgemark on a mod you want to keep\./);
  // (No reveal chance is typed in this craft, and a bone has a price: the bone is a tool that was skipped, and the heading says "with the tools that have a price".
  // Without that it is the plain heading.)
  const done = {...plan, least: proved.least, sameCost: proved.same, provenCheapest: true, proved: true}, skipped = (plan.boneUntyped || []).length > 0;
  assert.match(claim(E, done).join(' '), new RegExp(`^Cheapest plan ${skipped ? 'with the tools that have a price' : 'for this craft'} The check in the background has finished: no plan is cheaper, with a Forgemark on a mod you want or without\\. Cheapest goes by the planner's averages\\.`));
  assert.match(claim(E, {...done, boneUntyped: undefined}).join(' '), /^Cheapest plan for this craft The check in the background has finished: no plan is cheaper, with a Forgemark on a mod you want or without\. Cheapest goes by the planner's averages\./);
  const cut = after('general-1113', {stopAt: x.n - 1}); assert.equal(cut.proved, undefined); assert.deepEqual([cut.plan.provenCheapest, cut.plan.least], [false, null]);
  // The cost that the check corrects is what counts: then nothing is proven.
  const c = crafts.find(c => c.name === 'general-1113'), y = load(require('node:path').join(__dirname, '..')).one(c), fresh = y.E.context.V.planForPage(y.C, {trials: 0}).plan, dearer = y.E.context.solverRun(y.E.context.planProveWork(fresh, fresh.proof, {cost: 1.01 * fresh.expected})); assert.equal(dearer.proven, false);
  // And without an answer of the check there is no limit.
  assert.equal(y.E.context.solverRun(y.E.context.planProveWork(fresh, fresh.proof, null)), null);
});

test('after the plan: a better limit for a plan with the omen, a plan with marks in it gets no share, and one with an Upgrading Forgemark in reach gets no limit', () => {
  const NO = Object.fromEntries(['Vermilion Gold', 'Auric Gold', 'Eternal Gold', 'Sanguar Oil', 'Scarlet Hide', 'Incurable Hide', 'Undying Hide', 'Sanguar Thread', 'Crimson Iron', 'Sanguine Iron', 'Sovereign Iron', 'Sanguar Resin', 'Raw Bloodstone'].map(n => [n, null]));
  const omen = after('general-1057', {prices: NO}), {plan, proved} = omen; assert.ok(proved && !proved.proven && proved.least > 1.3 * plan.least && proved.same > proved.least, JSON.stringify([plan.least, proved])); const now = claim(omen.E, {...plan, least: proved.least, sameCost: proved.same, proved: true});
  const share = Math.ceil(100 * (1 - proved.least / Math.max(plan.expected, proved.same))); assert.equal(now[0], 'Best plan found for this craft'); assert.match(now[1], new RegExp(`At most ${share}% could be saved: no plan costs less than .*, by the planner's averages\\. The check in the background has finished\\.Why it isn't proven `));
  const marked = after('general-1057'); assert.equal(marked.plan.marksUsed, true); assert.ok(marked.proved && !marked.proved.proven); assert.match(claim(marked.E, {...marked.plan, least: marked.proved.least, sameCost: marked.proved.same, proved: true})[1], /^⚠ Not proven to be the cheapest\. No plan costs less than [^%]*, by the planner's averages\. The check in the background has finished\.Why it isn't proven .*mod you want to keep\./);
  const low = after('general-1011'); assert.deepEqual([low.had, low.proved, low.plan.least, low.plan.provenCheapest], [false, null, null, false]);
});
