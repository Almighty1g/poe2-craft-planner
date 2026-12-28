'use strict';
// One craft of crafts.json in a process of its own: node [--max-old-space-size=MB] one.cjs <root> <craft> <flow> <ms>, one line of JSON.
// flow: page (what the page does with so many milliseconds; 0: until it is done), engine (the search by itself), or either with options after a colon:
// engine:{"maxMarks":0,"noRunes":true}
// The milliseconds are of processor time (of the thread that searches), so that what else the computer does changes little: the engine's clock is that. (On a processor
// with slow and fast cores it still depends on which one it runs.) phases: how many of them went where: first (the smallest search), list (all items and steps), solve, levels (the
// items for the omen) and rest. room: how many megabytes the search kept in its arrays at most.
const v8 = require('node:v8'), {crafts, load} = require('./crafts.cjs'), [root, name, how, ms] = process.argv.slice(2), craft = crafts.find(c => c.name === name), at = how.indexOf(':'), flow = at < 0 ? how : how.slice(0, at), {noRunes, ...more} = at < 0 ? {} : JSON.parse(how.slice(at + 1));
const {E, C} = load(root).one(craft, noRunes ? {runeSteps: false} : {}), thread = () => { const u = process.threadCpuUsage(); return (u.user + u.system) / 1000; }, c0 = process.cpuUsage(), t0 = performance.now(), options = {maxMs: Number(ms), ...more};
E.context.Date = {now: thread}; const began = thread();
// (The program's own memory is looked at as in a browser: a search that would fill it is given up, and a smaller one is made.)
if (E.context.solverHeapShort) E.context.solverHeapUse = () => process.memoryUsage().heapUsed / v8.getHeapStatistics().heap_size_limit;
const phases = {}, spent = (what, ms) => { phases[what] = (phases[what] || 0) + ms; }, driven = work => { let last = began; for (;;) { const step = work.next(), now = thread(); if (step.done) { spent('rest', now - last); return step.value; } spent(step.value.first ? 'first' : step.value.what, now - last); last = now; } };
const {V} = E.context, full = {simMs: 0, trials: 0, ...options}, plan = flow === 'page' ? (V.planForPageWork ? driven(V.planForPageWork(C, full)) : V.planForPage(C, full)).plan : E.context.solvePlanWork ? driven(E.context.solvePlanWork(C, options)) : E.solvePlan(C, options), cpu = process.cpuUsage(c0), w = plan.whittling;
console.log(JSON.stringify({name, how, limit: Number(ms), ok: plan.ok, ...(plan.ok ? {ex: plan.expected, own: plan.calculated, converged: plan.converged, proven: plan.provenCheapest || !!plan.cheapestWithinMarks || !!plan.cheapestButForMarks, least: plan.least === undefined ? w ? w.atBest : undefined : plan.least,
  items: plan.positions, marks: plan.marksPerItem, abyss: plan.abyss, runes: plan.runes ? 'yes' : plan.runesDropped ? 'dropped' : plan.runesLate ? 'late' : null, omen: w && {...w, atBest: undefined}, uses: plan.tools.includes('Omen of Whittling'), ...(plan.memory ? {room: Math.round(plan.memory.used / 1048576), short: plan.memory.short} : {})} : {why: `${plan.reason} ${plan.detail || ''}`.trim()}),
  ms: Math.round(thread() - began), wall: Math.round(performance.now() - t0), cpu: Math.round((cpu.user + cpu.system) / 1000), rss: Math.round(process.resourceUsage().maxRSS / 1024), heap: Math.round(v8.getHeapStatistics().total_heap_size / 1048576), phases: Object.fromEntries(Object.entries(phases).map(([k, v]) => [k, Math.round(v)]))}));
