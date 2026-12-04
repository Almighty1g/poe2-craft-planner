'use strict';
// Loads the planner's renderer functions into a Node VM (no Electron/DOM) so tests can call them.
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const repo = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(repo, 'renderer/index.html'), 'utf8');
const data = fs.readFileSync(path.join(repo, 'renderer/data.js'), 'utf8');
function cut(start, end) {
  const a = html.indexOf(start), b = a < 0 ? -1 : html.indexOf(end, a + start.length);
  if (a < 0 || b < 0) throw new Error(`marker missing: ${start} … ${end}`);
  return html.slice(a, b);
}
function load() {
  const ctx = vm.createContext({});
  vm.runInContext([
    data,
    cut('const ORBS =', '/* MOD DATA'),
    'const PRICES={loaded:false,byName:{},rates:{},display:"exalted"};',
    cut('// Essences that GUARANTEE', 'function selected('),
    cut('// Two mods sharing ANY', 'let lastBase='),
    cut('function exPrice(', '</script>'),
    'globalThis.P={BASES,flatten,essFor,findConflict,methodOptions,buildPlan,buildPerfectPlan,buildFinishPlan,buildJewelPlan,desecrationSection,state:()=>({craftTally,simModel}),simCtx,sMod,runStrategy,autoSimulate,candidateStrategies,methodOptionsRaw:methodOptions};',
  ].join('\n'), ctx, { timeout: 10000 });
  const P = ctx.P;
  P.mod = (baseId, id, tier = 0) => {
    const b = P.BASES[baseId], raw = b.mods.find(m => m.id === id);
    if (!raw) throw new Error(`no mod ${id} on ${b.name}`);
    return P.flatten(raw, tier < 0 ? raw.tiers.length + tier : tier);
  };
  P.text = s => s.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  P.headings = s => [...s.matchAll(/<h4>(.*?)<\/h4>/gs)].map(m => P.text(m[1]));
  return P;
}
module.exports = { load };
