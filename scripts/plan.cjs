#!/usr/bin/env node
'use strict';
// Plan an item from JSON on stdin and print the result as JSON (recipe HTML included).
// Input: {"baseId":"2","targets":[{"id":"5042","tier":0}],"itemLevel":82,"seed":12345}
// Lists bases with --bases, or one base's modifiers with --mods <baseId>.
const {createEngine, planItem} = require('../engine.cjs');
const E = createEngine();
const [flag, arg] = process.argv.slice(2);
if (flag === '--bases') {
  console.log(JSON.stringify(Object.entries(E.BASES).map(([id, b]) => ({id, name: b.name})), null, 1));
} else if (flag === '--mods') {
  const b = E.BASES[arg]; if (!b) { console.error('Unknown base ' + arg); process.exit(2); }
  // (bloodvials: a Bloodforged modifier, with the vials that give it on this base. It never rolls: its weight is 0.)
  console.log(JSON.stringify(b.mods.map(m => ({id: m.id, name: m.name, type: m.type, tiers: m.tiers.map(t => [t.t, t.ilvl, t.weight, t.val]), ...(m.blood ? {bloodvials: m.blood} : {})})), null, 1));
} else {
  let input = ''; process.stdin.on('data', d => input += d).on('end', () => {
    const r = planItem(E, JSON.parse(input));
    console.log(JSON.stringify(r, null, 1));
    process.exitCode = r.ok ? 0 : 1;
  });
}
