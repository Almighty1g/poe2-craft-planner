'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const engine = require('./harness.cjs').load();
const repo = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(repo, 'renderer/index.html'), 'utf8');
const data = fs.readFileSync(path.join(repo, 'renderer/data.js'), 'utf8');
const facts = fs.readFileSync(path.join(repo, 'renderer/client-facts.js'), 'utf8');   // the page loads it before the engine
const engineSource = fs.readFileSync(path.join(repo, 'renderer/craft-engine.js'), 'utf8');
function cut(start, end) {
  const a = html.indexOf(start), b = a < 0 ? -1 : html.indexOf(end, a + start.length);
  assert(a >= 0 && b > a, `Source markers changed: ${start} / ${end}`);
  return html.slice(a, b);
}

// Minimal form fixture. The importer, selection, validation, save/load, share
// encoding, and Generate handler are original renderer code, not copies.
function loadUI() {
  const handlers = {}, elements = {}, calls = [];
  function element(name) {
    return elements[name] ||= {
      value: '', textContent: '', innerHTML: '', style: {}, dataset: {},
      addEventListener(event, fn) { handlers[`${name}:${event}`] = fn; },
      querySelector() { return element(`${name}/child`); },
      querySelectorAll() { return []; }, focus() {}, click() { handlers[`${name}:click`]?.(); }
    };
  }
  element('#base').value = '2'; element('#ilvl').value = '82'; element('#rarity').value = 'rare';
  let rows = {};
  const ctx = vm.createContext({
    mode: 'finish', DEFAULT_ILVL: 82, $: element,
    baseSel: element('#base'), warn: element('#warn'), out: element('#out'),
    applyFilter() {}, updateConflicts() {}, cancelPendingSimulation() {},
    sMod: engine.sMod, desLedger: () => ({}),
    simCtx: (base, itemLvl, start, targets, des, mode) => ({base, itemLvl, start, targets, des, mode}),
    planWithSim: context => calls.push(context),
    btoa: text => Buffer.from(text, 'binary').toString('base64'),
    atob: text => Buffer.from(text, 'base64').toString('binary'),
    encodeURIComponent, decodeURIComponent, escape, unescape,
  });
  function rebuild() {
    rows = Object.fromEntries(engine.BASES[element('#base').value].mods.map(m => [m.id, {
      role: {value: 'none', dataset: {id: m.id}},
      tier: {value: '0', dataset: {id: m.id}},
      pick: {checked: false, dataset: {id: m.id}},
      crafted: {checked: false, dataset: {id: m.id, flag: 'crafted'}},
      fractured: {checked: false, dataset: {id: m.id, flag: 'fractured'}}
    }]));
  }
  ctx.modcols = {
    addEventListener() {},
    querySelector(selector) {
      const id = /data-id="([^"]+)"/.exec(selector)?.[1];
      const row = rows[id]; if (!row) return null;
      if (selector.includes('modflag')) return ctx.mode === 'finish' ? row[/data-flag="([^"]+)"/.exec(selector)[1]] : null;
      if (selector.includes('rolesel')) return ctx.mode === 'finish' ? row.role : null;
      if (selector.includes('tiersel')) return ctx.mode === 'perfect' ? null : row.tier;
      if (selector.includes('checkbox')) return ctx.mode === 'finish' ? row.crafted : row.pick;
      throw new Error(`Unimplemented selector: ${selector}`);
    },
    querySelectorAll(selector) {
      if (selector === 'select.rolesel') return ctx.mode === 'finish' ? Object.values(rows).map(r => r.role) : [];
      if (selector === 'select.tiersel') return ctx.mode === 'perfect' ? [] : Object.values(rows).map(r => r.tier);
      if (selector === 'input[type=checkbox]') return Object.values(rows).flatMap(r => [r.pick, r.crafted, r.fractured]);
      if (selector === 'input[type=checkbox]:checked') return Object.values(rows).map(r => r.pick).filter(x => x.checked);
      throw new Error(`Unimplemented selector list: ${selector}`);
    }
  };
  ctx.setMode = next => { ctx.mode = next; rebuild(); vm.runInContext('resetImportedState()', ctx); };
  ctx.renderMods = () => { rebuild(); vm.runInContext('resetImportedState()', ctx); };
  rebuild();
  vm.runInContext([
    data,
    facts,
    engineSource,
    cut('let importFlags={};', '// The base dropdown'),
    cut('function isPicked(', 'function updateConflicts('),
    cut('// Item imports preserve', '\nrenderMods();'),
    cut('function selected(', 'let lastBase='),
    cut('let lastBase=', '/* ===================== SAVE / LOAD / SHARE'),
    cut('function captureCraft(', 'function refreshSavedList('),
    cut('const craftCode=', 'refreshSavedList();'),
    'globalThis.UI={importItemText,selectedFinish,selected,captureCraft,applyCraft,craftCode,',
    'resolveImportIssue,bestTierFor,finishInputError,isPicked,state:()=>({importFlags,importMeta,importIssues})};'
  ].join('\n'), ctx, {timeout: 5000});
  return {UI: ctx.UI, element, row: id => rows[id], calls,
    generate() { element('#go').click(); },
    import(lines, rarity = 'Rare', level = 82) {
      const text = [`Rarity: ${rarity}`, 'Test Name', 'Stellar Amulet', '--------',
        `Item Level: ${level}`, '--------', ...lines].join('\n');
      element('#pasteitem').value = text; element('#pasteimport').click();
    },
    shareReload() {
      element('#importbox').value = ctx.UI.craftCode();
      element('#importbtn').click();
    }
  };
}
function addTarget(h, id = '5037') { h.row(id).role.value = 'add'; h.row(id).tier.value = '0'; }

test('Finish import -> save/share -> load -> simulation preserves rarity, crafted and fractured provenance', () => {
  const h = loadUI();
  h.import(['+135 to maximum Life (crafted)', '+32 to Dexterity (fractured)'], 'Magic');
  addTarget(h);
  const saved = h.UI.captureCraft();
  assert.equal(saved.version, 2); assert.equal(saved.rarity, 'magic');
  assert.equal(saved.picks.find(p => p.id === '5042').crafted, true);
  assert.equal(saved.picks.find(p => p.id === '5034').fractured, true);
  h.shareReload();
  assert.equal(h.element('#warn').textContent, '');
  assert.equal(h.calls.length, 1);
  const state = h.calls[0].start;
  assert.equal(state.rarity, 'magic');
  assert.equal(state.mods.find(m => m.id === '5042').crafted, true);
  assert.equal(state.mods.find(m => m.id === '5034').fractured, true);
  assert.equal(h.calls[0].plan.targets.length, 1);
});

test('a new import clears provenance and choices from the previous item', () => {
  const h = loadUI();
  h.import(['+135 to maximum Life (crafted) (fractured)']);
  h.import(['+32 to Dexterity']);
  assert.equal(h.UI.selectedFinish().length, 1);
  assert.equal(h.UI.selectedFinish()[0].crafted, false);
  assert.equal(h.row('5042').role.value, 'none');
  assert.equal(h.row('5042').fractured.checked, false);
});

test('a crafted provenance checkbox does not turn a junk row into a final target', () => {
  const h = loadUI();
  const row = {querySelector: selector => selector === 'select.rolesel' ? {value: 'junk'} : {checked: true}};
  assert.equal(h.UI.isPicked(row), false);
});

test('Generate rejects removing an imported fractured modifier', () => {
  const h = loadUI();
  h.import(['+32 to Dexterity (fractured)']); h.row('5034').role.value = 'junk';
  h.generate();
  assert.match(h.element('#warn').textContent, /fractured modifier cannot be removed/);
  assert.equal(h.calls.length, 0);
});

test('Generate checks crafted caps on the starting and finished item separately', () => {
  const h = loadUI();
  h.import(['+135 to maximum Life (crafted)', '+32 to Dexterity (crafted)']);
  h.row('5034').role.value = 'junk'; h.generate();
  assert.match(h.element('#warn').textContent, /starting item.*1 crafted/);
  h.import(['+135 to maximum Life (crafted)']); addTarget(h);
  h.row('5037').crafted.checked = true; h.generate();
  assert.match(h.element('#warn').textContent, /finished item.*1 crafted/);
  assert.equal(h.calls.length, 0);
});

test('Generate checks desecrated caps even when one of two existing desecrated mods is junk', () => {
  const h = loadUI();
  h.row('5859').role.value = 'keep'; h.row('5862').role.value = 'junk';
  h.generate();
  assert.match(h.element('#warn').textContent, /starting item.*1 desecrated/);
  h.row('5862').role.value = 'add'; h.generate();
  assert.match(h.element('#warn').textContent, /finished item.*1 desecrated/);
  assert.equal(h.calls.length, 0);
});

test('Generate rejects invalid Magic occupancy and impossible existing tiers', () => {
  const h = loadUI();
  h.import(['+135 to maximum Life', '48% increased Armour'], 'Magic');
  h.row('5724').role.value = 'junk'; h.generate();
  assert.match(h.element('#warn').textContent, /Magic.*at most 1 prefix/);
  h.import(['+135 to maximum Life'], 'Rare', 50);
  h.row('5042').role.value = 'junk'; h.generate();
  // The tier holding +135 comes from the dataset (T1/ilvl 60 in 0.5, T2/ilvl 54 in 1.0); it must exceed item level 50.
  const lifeTier = engine.BASES['2'].mods.find(m => m.id === '5042').tiers
    .find(t => { const [lo, hi] = t.val.match(/\d+/g).map(Number); return lo <= 135 && 135 <= hi; });
  assert.ok(lifeTier.ilvl > 50);
  assert.match(h.element('#warn').textContent, new RegExp(`existing.*needs item level ${lifeTier.ilvl}`));
  assert.equal(h.calls.length, 0);
});

test('an unmatched imported tier stays unresolved through sharing and blocks Generate until selected', () => {
  const h = loadUI();
  h.import(['+999 to maximum Life']); addTarget(h);
  assert.equal(h.row('5042').tier.value, '-1');
  assert.equal(h.UI.selectedFinish().find(m => m.id === '5042').unresolved, true);
  h.shareReload();
  assert.equal(h.row('5042').tier.value, '-1');
  assert.match(h.element('#warn').textContent, /Choose an actual tier/);
  assert.equal(h.calls.length, 0);
  h.row('5042').tier.value = '0'; h.generate();
  assert.equal(h.calls.length, 1);
});

test('ambiguous rarity import remains blocked until one specific modifier is chosen', () => {
  const h = loadUI();
  h.import(['18% increased Rarity of Items found']); addTarget(h);
  assert.equal(h.row('5057').role.value, 'none'); assert.equal(h.row('5058').role.value, 'none');
  h.generate(); assert.match(h.element('#warn').textContent, /Resolve every imported line/);
  assert.equal(h.UI.resolveImportIssue(0, '5058'), true);
  assert.equal(h.row('5058').role.value, 'keep'); assert.equal(h.row('5057').role.value, 'none');
  h.generate(); assert.equal(h.calls.length, 1);
});

test('unknown imported lines are not fabricated or silently discarded', () => {
  const h = loadUI();
  h.import(['42% increased Imaginary Luck']); addTarget(h);
  assert.equal(h.UI.selectedFinish().filter(m => m.role === 'keep').length, 0);
  h.shareReload();
  assert.match(h.element('#warn').textContent, /Resolve every imported line/);
  assert.equal(h.calls.length, 0);
  h.UI.resolveImportIssue(0, 'ignore'); h.generate();
  assert.equal(h.calls.length, 1);
});

for (const status of ['Corrupted', 'Sanctified', 'Mirrored']) {
  test(`${status} status survives sharing and blocks finishing`, () => {
    const h = loadUI();
    h.import(['+135 to maximum Life', status]); addTarget(h); h.shareReload();
    assert.equal(h.UI.state().importMeta[status.toLowerCase()], true);
    assert.equal(h.UI.captureCraft().importState.meta[status.toLowerCase()], true);
    assert.equal(h.UI.state().importIssues.length, 0, 'item state is metadata, not an unresolved affix');
    assert.match(h.element('#importreview').innerHTML, new RegExp(status));
    assert.match(h.element('#warn').textContent, new RegExp(status.toLowerCase()));
    assert.equal(h.calls.length, 0);
  });
}

test('a new editable import clears the previous item\'s mirrored state', () => {
  const h = loadUI();
  h.import(['+135 to maximum Life', 'Mirrored']); addTarget(h); h.generate();
  assert.match(h.element('#warn').textContent, /mirrored/);
  h.import(['+135 to maximum Life']); addTarget(h); h.generate();
  assert.equal(h.UI.state().importMeta.mirrored, false);
  assert.equal(h.calls.length, 1);
  assert.equal(h.calls[0].start.mirrored, false);
});

test('missing item level and rarity in a Finish fragment require explicit values', () => {
  const h = loadUI();
  h.UI.importItemText('+135 to maximum Life'); addTarget(h);
  assert.equal(h.element('#ilvl').value, ''); assert.equal(h.element('#rarity').value, 'unknown');
  h.generate(); assert.match(h.element('#warn').textContent, /Enter an item level/);
  h.element('#ilvl').value = '82'; h.generate();
  assert.match(h.element('#warn').textContent, /actual rarity/);
  h.element('#rarity').value = 'rare'; h.generate(); assert.equal(h.calls.length, 1);
});

test('invalid saved tier indices are unresolved and never reset to T1', () => {
  const h = loadUI();
  h.UI.applyCraft({version: 2, base: '2', mode: 'finish', rarity: 'rare', ilvl: 82,
    picks: [{id: '5042', role: 'keep', ti: 999}, {id: '5037', role: 'add', ti: 0}]});
  assert.equal(h.row('5042').tier.value, '-1'); h.generate();
  assert.match(h.element('#warn').textContent, /Choose an actual tier/);
  assert.equal(h.calls.length, 0);
});

test('tier inference checks all numbers and leaves overlapping tiers unresolved', () => {
  const h = loadUI();
  const damage = {tiers: [{val: 'Adds 10–15 to 30–40 Physical Damage'}, {val: 'Adds 8–12 to 20–29 Physical Damage'}]};
  assert.equal(h.UI.bestTierFor(damage, 'Adds 11 to 25 Physical Damage'), 1);
  assert.equal(h.UI.bestTierFor(damage, 'Adds 11 to 99 Physical Damage'), -1);
  assert.equal(h.UI.bestTierFor({tiers: [{val: '10–20% increased Armour'}, {val: '15–25% increased Armour'}]}, '18% increased Armour'), -1);
});
