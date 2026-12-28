'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const engine = require('./harness.cjs').load();
const {itemText, REAL} = require('./support/item-text.cjs'), {prng} = require('./support/random-crafts.cjs');
const repo = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(repo, 'renderer/index.html'), 'utf8');
const data = fs.readFileSync(path.join(repo, 'renderer/data.js'), 'utf8');
const facts = fs.readFileSync(path.join(repo, 'renderer/client-facts.js'), 'utf8');   // the page loads it before the engine
const engineSource = fs.readFileSync(path.join(repo, 'renderer/craft-engine.js'), 'utf8') + fs.readFileSync(path.join(repo, 'renderer/item-reader.js'), 'utf8');
function cut(start, end) {
  const a = html.indexOf(start), b = a < 0 ? -1 : html.indexOf(end, a + start.length);
  assert(a >= 0 && b > a, `Source markers changed: ${start} / ${end}`);
  return html.slice(a, b);
}

// Minimal form fixture. The importer, selection, validation, save/load, share
// encoding, and Generate handler are original renderer code, not copies.
function loadUI() {
  const handlers = {}, elements = {}, calls = [], rowHandlers = [];
  function element(name) {
    return elements[name] ||= {
      value: '', textContent: '', innerHTML: '', style: {}, dataset: {},
      addEventListener(event, fn) { handlers[`${name}:${event}`] = fn; },
      querySelector() { return element(`${name}/child`); },
      querySelectorAll() { return []; }, focus() {}, scrollIntoView() {}, click() { handlers[`${name}:click`]?.(); }
    };
  }
  element('#base').value = '2'; element('#ilvl').value = '82'; element('#rarity').value = 'rare'; element('#esslevel').checked = true;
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
      role: {value: 'none', dataset: {id: m.id}, classList: {contains: c => c === 'rolesel'}},
      tier: {value: '0', dataset: {id: m.id}, classList: {contains: c => c === 'tiersel'}},
      up: {value: '0', dataset: {id: m.id}},
      pick: {checked: false, dataset: {id: m.id}},
      crafted: {checked: false, dataset: {id: m.id, flag: 'crafted'}},
      fractured: {checked: false, dataset: {id: m.id, flag: 'fractured'}},
      // (The box of an ordinary mod that is a desecrated one, or is to come through a bone. A mod that only desecration, an essence or a Bloodvial gives has none.)
      ...(m.des || m.essOnly || m.blood ? {} : {desecrated: {checked: false, dataset: {id: m.id, flag: 'desecrated'}}})
    }]));
  }
  ctx.modcols = {
    addEventListener(event, fn) { rowHandlers.push(fn); },
    querySelector(selector) {
      const id = /data-id="([^"]+)"/.exec(selector)?.[1];
      const row = rows[id]; if (!row) return null;
      if (selector.includes('modflag')) { const flag = /data-flag="([^"]+)"/.exec(selector)[1]; return flag === 'desecrated' ? row.desecrated || null : ctx.mode === 'finish' ? row[flag] : null; }
      if (selector.includes('rolesel')) return ctx.mode === 'finish' ? row.role : null;
      if (selector.includes('tiersel')) return ctx.mode === 'perfect' ? null : row.tier;
      if (selector.includes('uptier')) return ctx.mode === 'finish' ? row.up : null;
      if (selector.includes('checkbox')) return ctx.mode === 'finish' ? row.crafted : row.pick;
      throw new Error(`Unimplemented selector: ${selector}`);
    },
    querySelectorAll(selector) {
      if (selector === 'select.rolesel') return ctx.mode === 'finish' ? Object.values(rows).map(r => r.role) : [];
      if (selector === 'select.tiersel') return ctx.mode === 'perfect' ? [] : Object.values(rows).map(r => r.tier);
      if (selector === 'input[type=checkbox]') return Object.values(rows).flatMap(r => [r.pick, r.crafted, r.fractured, ...(r.desecrated ? [r.desecrated] : [])]);
      if (selector.startsWith('input[type=checkbox]:checked')) return Object.values(rows).map(r => r.pick).filter(x => x.checked);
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
    'let lastPlanned=null;', cut('function askFinish(', '$("#getprices")'),
    'globalThis.UI={askFinish,planned:craft=>{lastPlanned={ctx:{craft}};},importItemText,selectedFinish,selected,captureCraft,applyCraft,craftCode,',
    'resolveImportIssue,bestTierFor,finishInputError,isPicked,state:()=>({importFlags,importMeta,importIssues,importOthers,importRead})};'
  ].join('\n'), ctx, {timeout: 5000});
  return {UI: ctx.UI, element, row: id => rows[id], calls, context: ctx,
    price(byName) { Object.assign(vm.runInContext('PRICES', ctx), {loaded: true, byName, meta: {}}); },
    generate() { element('#go').click(); },
    // What a player does with a row: change one of its two lists by hand.
    tag(id, role, tier) { for (const [list, value] of [['role', role], ['tier', tier]]) if (value != null) { rows[id][list].value = String(value); rowHandlers.forEach(fn => fn({target: rows[id][list]})); } return rows[id]; },
    // A whole item as the game copies it, pasted on the tab that is open (mode) with the base chosen (by its name).
    paste(text, baseName, mode) {
      if (mode) ctx.setMode(mode);
      if (baseName) { element('#base').value = Object.keys(engine.BASES).find(id => engine.BASES[id].name === baseName); rebuild(); vm.runInContext('resetImportedState()', ctx); }
      element('#pasteitem').value = text; element('#pasteimport').click();
    },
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

test('a fractured modifier that was set to "remove" stays: it is kept, the review box says so, and the plan is made', () => {
  const h = loadUI();
  h.import(['+32 to Dexterity (fractured)']); h.row('5034').role.value = 'junk'; addTarget(h);
  h.generate();
  assert.equal(h.element('#warn').textContent, ''); assert.equal(h.calls.length, 1);
  assert.equal(h.row('5034').role.value, 'keep', 'the row shows what the plan does');
  assert.match(h.element('#importreview').innerHTML, /<b>This mod is fractured, so it stays:<\/b> \+31–33 to Dexterity\. It is set to “keep”\./);
  const C = h.calls[0]; assert.equal(C.start.mods.find(m => m.id === '5034').fractured, true); assert.deepEqual(JSON.parse(JSON.stringify(C.plan.keepers.map(k => k.id))), ['5034']); assert.equal(C.plan.junk.length, 0);
  // With "I need at least 1 of my picks" the mod that stays anyway is none of the picks that are counted: one more is asked for.
  const g = loadUI(); g.import(['+32 to Dexterity (fractured)']); g.row('5034').role.value = 'junk'; addTarget(g); addTarget(g, '5038'); g.element('#atleast').value = '1'; g.generate();
  assert.equal(g.calls.length, 1); assert.equal(g.calls[0].atLeast, 2);
  // Nothing else to do: it says so instead of asking for tags.
  const k = loadUI(); k.import(['+32 to Dexterity (fractured)']); k.row('5034').role.value = 'junk'; k.generate();
  assert.match(k.element('#warn').textContent, /^Nothing is left to do: every mod on your item is set to “keep” and no other is asked for\. To go on, set a mod to “remove” or “have it, want it better”, or pick a mod to add\.$/); assert.equal(k.calls.length, 0);
  const none = loadUI(); none.generate(); assert.match(none.element('#warn').textContent, /^Tag the mods already on your item/);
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
  h.generate(); assert.match(h.element('#warn').textContent, /Say which mod each line below is before Generate/);
  assert.equal(h.UI.resolveImportIssue(0, '5058'), true);
  assert.equal(h.row('5058').role.value, 'keep'); assert.equal(h.row('5057').role.value, 'none');
  h.generate(); assert.equal(h.calls.length, 1);
});

test('a line that is in no list and has no side in the text: the player says which side it is on, or that it is no mod; it is never left out silently', () => {
  const h = loadUI();
  h.import(['42% increased Imaginary Luck']); addTarget(h);
  assert.equal(h.UI.selectedFinish().filter(m => m.role === 'keep').length, 0);
  h.shareReload();
  assert.match(h.element('#warn').textContent, /Say which mod each line below is before Generate/);
  assert.equal(h.calls.length, 0);
  assert.match(h.element('#importreview').innerHTML, /<option value="other:prefix">A prefix that the planner doesn't know<\/option><option value="other:suffix">A suffix that the planner doesn't know<\/option><option value="ignore">This line is no mod of the item<\/option>/);
  assert.equal(h.UI.resolveImportIssue(0, 'other:suffix'), true); h.generate();
  assert.equal(h.calls.length, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(h.calls[0].start.mods.filter(m => m.unknown).map(m => [m.id, m.type, m.fractured, m.name]))), [['unknown:0', 'suffix', false, '42% increased Imaginary Luck']]);
  assert.match(h.element('#importreview').innerHTML, /42% increased Imaginary Luck — kept as a suffix that the planner doesn't know/);
  // It goes through sharing with the item.
  h.shareReload(); assert.equal(h.calls.length, 2); assert.equal(h.calls[1].start.mods.filter(m => m.unknown).length, 1);
  // "No mod of the item" leaves the line out, because the player said so.
  const g = loadUI(); g.import(['42% increased Imaginary Luck']); addTarget(g); assert.equal(g.UI.resolveImportIssue(0, 'ignore'), true); g.generate();
  assert.equal(g.calls.length, 1); assert.ok(!g.calls[0].start.mods.some(m => m.unknown));
});

test('an item with an unrevealed desecrated mod or a Forgemark on it is not planned from: the page says what to do first, and nothing can be skipped', () => {
  const ring = Object.values(engine.BASES).find(b => b.name === 'Ring'), life = ring.mods.find(m => m.name === '+# to maximum Life' && !m.des), R = prng(7);
  for (const [mods, said, shown] of [[[engine.sMod(life, 3), {unrevealed: true, type: 'suffix'}], /^Your item has an unrevealed desecrated mod\. Reveal it at the Well of Souls first \(that costs nothing\), then copy the item and paste it again\.$/, /! Desecrated Suffix <span class="legend">\(suffix · Desecrated\)<\/span> — not revealed yet: reveal it at the Well of Souls first, which costs nothing/],
    [[engine.sMod(life, 3), {mark: 'greater', type: 'suffix'}], /^Your item has a Forgemark on it\. Reforge the item first, then copy it and paste it again: the planner can't plan from an item with a mark on it\.$/, /! Greater Forgemark <span class="legend">\(suffix · T1 · Fractured\)<\/span> — a Forgemark: reforge the item first/]]) {
    const h = loadUI(); h.paste(itemText(ring, {rarity: 'rare', mods}, 82, R), 'Ring'); h.tag('5037', 'add', 3);
    assert.equal(h.UI.state().importIssues.length, 0); assert.match(h.element('#importreview').innerHTML, shown); assert.doesNotMatch(h.element('#importreview').innerHTML, /importresolve/);
    h.generate(); assert.match(h.element('#warn').textContent, said); assert.equal(h.calls.length, 0);
  }
});

test('a ring like the owner\'s with a suffix that the planner does not know, pasted as it is: no question, all six places taken, both fractured mods and the quality shown, and that suffix stays', () => {
  const h = loadUI(); h.paste(REAL.strange, 'Ring', 'custom');
  // It was pasted on the Custom tab. An item that is already made is one to finish, so the Finish tab is open now, and the box says so.
  assert.equal(h.context.mode, 'finish'); const review = () => h.element('#importreview').innerHTML, st = h.UI.state();
  assert.match(review(), /Your item is already made, so this is now <b>Finish My Item<\/b>: the mods on it are set to “keep”\. <button class="btn sm ghost" id="importaswish" type="button">Plan a new item with these mods instead<\/button>/);
  assert.equal(st.importIssues.length, 0, 'nothing is asked'); assert.match(h.element('#pastemsg').textContent, /^Matched 5 modifier\(s\) as existing keepers, and 1 that the planner doesn't know stays on the item\. Review the item/);
  assert.deepEqual(JSON.parse(JSON.stringify(st.importOthers)), [{line: 'Enemies in your Mists have -23(-25--15)% to all Umbral Resistances', type: 'suffix', fractured: true, crafted: false, des: false}]);
  // Every mod as it was read: its side and tier, Fractured, Crafted, Desecrated, and what the quality acts on.
  for (const line of [/✓ 18% increased Rarity of Items found <span class="legend">\(prefix · T1 · Fractured\)<\/span><\/li>/, /✓ \+107 to maximum Mana <span class="legend">\(prefix · T4 · 20% larger by the item&#39;s quality\)<\/span>/, /✓ 6% increased maximum Mana <span class="legend">\(prefix · T1 · Crafted · 20% larger by the item&#39;s quality\)<\/span>/,
    /• Enemies in your Mists have -23% to all Umbral Resistances <span class="legend">\(suffix · T1 · Fractured\)<\/span> — the planner doesn't know this mod\. It stays on your item as it is\.<\/li>/, /✓ 18% increased Rarity of Items found <span class="legend">\(suffix · T1\)<\/span>/, /✓ 12% increased Cooldown Recovery Rate <span class="legend">\(suffix · T1 · Desecrated\)<\/span>/,
    /<p>Quality: \+20% \(Mana modifiers\)\.<\/p>/, /<p><b>This mod is fractured, so it stays:<\/b> Enemies in your Mists have -23% to all Umbral Resistances\. The plan goes around it\.<\/p>/]) assert.match(review(), line);
  assert.doesNotMatch(review(), /importresolve|need a decision|can be more than one thing/);
  assert.deepEqual(['5058', '5043', '5699', '5057', '5850'].map(id => [h.row(id).role.value, h.row(id).tier.value, h.row(id).fractured.checked, h.row(id).crafted.checked]), [['keep', '0', true, false], ['keep', '3', false, false], ['keep', '0', false, true], ['keep', '0', false, false], ['keep', '0', false, false]]);
  // Everything is kept and nothing is asked for: that is said, not "tag the mods".
  h.generate(); assert.match(h.element('#warn').textContent, /^Nothing is left to do: every mod on your item is set to “keep”/); assert.equal(h.calls.length, 0);
  // The Rarity suffix is to become a Fire Resistance: a plan is asked for, from the item with all six mods on it.
  h.tag('5057', 'junk'); h.tag('5037', 'add', 3); h.generate(); assert.equal(h.element('#warn').textContent, ''); assert.equal(h.calls.length, 1);
  const C = h.calls[0], sides = side => C.start.mods.filter(m => m.type === side).length; assert.deepEqual([sides('prefix'), sides('suffix')], [3, 3]);
  assert.deepEqual(JSON.parse(JSON.stringify(C.start.mods.filter(m => m.fractured).map(m => [m.id, m.type, !!m.unknown]))), [['5058', 'prefix', false], ['unknown:0', 'suffix', true]]);
  assert.equal(C.start.mods.find(m => m.unknown).name, 'Enemies in your Mists have -23(-25--15)% to all Umbral Resistances'); assert.deepEqual(JSON.parse(JSON.stringify([C.plan.junk.map(m => m.id), C.plan.targets.map(m => m.id)])), [['5057'], ['5037']]);
  // "Extra mods may stay" was not ticked. The fractured suffix that the planner does not know can never leave, so the plan allows for it.
  assert.equal(h.element('#leftovers').checked, undefined); assert.equal(C.leftovers, true);
  // Saved and loaded again, the item is whole.
  h.shareReload(); assert.equal(h.calls.length, 2); assert.equal(h.calls[1].start.mods.length, 6); assert.equal(h.calls[1].start.mods.filter(m => m.unknown && m.fractured).length, 1);
  assert.match(review(), /• Enemies in your Mists have -23% to all Umbral Resistances/); assert.match(review(), /<p>Quality: \+20% \(Mana modifiers\)\.<\/p>/);
  // The other way: the same text as a wish list for a new item. The planner can't ask for a mod it does not know, and says so.
  const w = loadUI(); w.context.mode = 'custom'; vm.runInContext('importAsWish=true', w.context); w.paste(REAL.strange, 'Ring');
  assert.equal(w.context.mode, 'custom'); assert.equal(w.row('5043').pick.checked, true); assert.match(w.element('#importreview').innerHTML, /• Enemies in your Mists have -23% to all Umbral Resistances/);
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

// ---------- what the plan can do with essences, runes and tiers ----------

const byName = (base, name) => engine.BASES[base].mods.find(m => m.name === name && !m.des).id, GLOVES = Object.keys(engine.BASES).find(k => engine.BASES[k].name === 'Gloves (STR)');
function pick(h, base, names, tier) { h.element('#base').value = base; h.context.setMode('custom'); for (const n of names) { const id = byName(base, n), m = engine.BASES[base].mods.find(x => x.id === id); h.row(id).pick.checked = true; h.row(id).tier.value = String(tier ?? m.tiers.length - 1); } }

test('essences above the item\'s level: a pick that only an essence can give goes through while the box is ticked', () => {
  // Ticked to begin with, like the engine's own default. The note on a card names the box as it is written here.
  assert.match(html, /<input id="esslevel" type="checkbox" checked> Allow essences above my item's level \(not confirmed in game\)/);
  assert.match(fs.readFileSync(path.join(repo, 'renderer/plan-view.js'), 'utf8'), /untick “Allow essences above my item's level”/);
  assert.equal(engine.planContext(engine.BASES['1'], [], [], [], 30, 'normal', 'custom', {}).essencesBelowLevel, true);
  const h = loadUI(); pick(h, '1', ['+# to maximum Life'], 2); h.element('#ilvl').value = '30';
  h.generate(); assert.equal(h.element('#warn').textContent, ''); assert.equal(h.calls[0].essencesBelowLevel, true);
  h.element('#esslevel').checked = false; h.generate(); assert.equal(h.calls.length, 1);
  assert.match(h.element('#warn').textContent, /needs item level 38, but you set 30\..* Or tick “Allow essences above my item's level”: Essence of the Body gives it\./);
  // The plan is told of the box too, not only the check of the picks.
  h.row(byName('1', '+# to maximum Life')).tier.value = '4'; h.generate(); assert.equal(h.calls.length, 2); assert.equal(h.calls[1].essencesBelowLevel, false);
  // A tier that no essence gives is out of reach either way.
  h.element('#esslevel').checked = true; h.row(byName('1', '+# to maximum Life')).tier.value = '0'; h.generate(); assert.equal(h.calls.length, 2); assert.match(h.element('#warn').textContent, /needs item level \d+, but you set 30\. Raise the item level or lower that tier\.$/);
  // On a found item too.
  const f = loadUI(); f.element('#ilvl').value = '30'; f.element('#base').value = '1'; f.context.setMode('finish'); f.tag(byName('1', '+# to maximum Mana'), 'keep', 8); f.tag(byName('1', '+# to maximum Life'), 'add', 2);
  f.generate(); assert.equal(f.calls.length, 1, f.element('#warn').textContent); f.element('#esslevel').checked = false; f.generate(); assert.equal(f.calls.length, 1); assert.match(f.element('#warn').textContent, /needs item level 38, but your item is 30/);
});

test('a fourth suffix goes through where a rune fits, and the options say what the plan may do with runes', () => {
  const four = ['+#% to Fire Resistance', '+#% to Cold Resistance', '+#% to Lightning Resistance', '+# to Strength'], h = loadUI(), last = () => h.calls.at(-1);
  pick(h, GLOVES, four); h.generate(); assert.equal(h.element('#warn').textContent, '');
  // (Without a price for the rune the tested strategies are not told of it, and the plan names what is missing.)
  assert.deepEqual([last().extraSuffix, last().runes, [...last().startRunes]], [false, null, []]);
  h.price({"Serle's Triumph": 170, "Artificer's Orb": 1});
  h.generate(); assert.equal(last().extraSuffix, true); h.element('#anyrune').checked = true; h.generate(); assert.equal(last().runes, true);
  h.element('#anyrune').checked = false; pick(h, GLOVES, four.slice(0, 3)); h.generate(); assert.deepEqual([last().extraSuffix, last().runes], [false, null]);
  const fifth = engine.BASES[GLOVES].mods.find(m => m.type === 'suffix' && !m.des && !m.essOnly && !m.blood && !four.includes(m.name)).name, before = h.calls.length;
  pick(h, GLOVES, [...four, fifth]); h.generate(); assert.equal(h.calls.length, before); assert.match(h.element('#warn').textContent, /at most 4 suffixes, and the 4th needs Serle's Triumph/);
  // A ring takes no rune, and is not told of one either.
  pick(h, '1', ['+#% to Fire Resistance', '+#% to Cold Resistance', '+#% to Lightning Resistance', '+#% to Chaos Resistance']); h.generate(); assert.equal(h.calls.length, before); assert.match(h.element('#warn').textContent, /at most 3 suffixes\. Or keep/);
  h.element('#base').value = '1'; h.context.setMode('finish'); for (const n of ['+#% to Fire Resistance', '+#% to Cold Resistance', '+#% to Lightning Resistance']) h.tag(byName('1', n), 'keep', 7); h.tag(byName('1', '+#% to Chaos Resistance'), 'add', 0); h.generate();
  assert.equal(h.element('#warn').textContent, 'Keepers + target suffixes exceed 3. Remove or drop a target.');
});

test('a rune that is in the item: read from its text, passed on, saved, and forgotten with the item', () => {
  const h = loadUI(), has = () => [h.element('#hasserles').checked, h.element('#hasastrids').checked]; h.element('#base').value = GLOVES; h.context.setMode('finish');
  h.import(['+1 Suffix Modifier allowed (rune)', '+12% to Fire Resistance']); assert.deepEqual(has(), [true, false]); assert.equal(h.UI.state().importIssues.length, 0);
  h.tag(byName(GLOVES, '+# to Strength'), 'add', 7); h.generate(); assert.equal(h.element('#warn').textContent, ''); assert.deepEqual([...h.calls[0].startRunes], ['serles']);
  h.shareReload(); assert.deepEqual(has(), [true, false]); assert.deepEqual([...h.calls.at(-1).startRunes], ['serles']);
  h.import(['Can have 1 additional Crafted Modifier (rune)', '+12% to Fire Resistance']); assert.deepEqual(has(), [false, true]);
  h.import(['+12% to Fire Resistance']); assert.deepEqual(has(), [false, false]);
});

test('planning from a pasted item: the Finish tab holds it, with the goal of the plan that it did not fit', () => {
  const RING = '1', id = name => byName(RING, name), [life, cold, storm, dex, mana] = ['+# to maximum Life', '+#% to Cold Resistance', '+#% to Lightning Resistance', '+# to Dexterity', '+# to maximum Mana'].map(id), h = loadUI();
  h.UI.applyCraft({version: 2, base: RING, mode: 'custom', ilvl: 82, leftovers: true, atLeast: 2, picks: [{id: life, ti: 2}, {id: cold, ti: 3}, {id: storm, ti: 1}]}); h.UI.planned(JSON.parse(JSON.stringify(h.UI.captureCraft())));
  const item = (base, level, ...mods) => itemText(engine.BASES[base], {rarity: 'rare', runes: [], mods: mods.map(([id, ti, more]) => ({id, type: engine.BASES[base].mods.find(m => m.id === id).type, ti, ...more}))}, level, prng(1));
  h.UI.askFinish(item(RING, 75, [life, 5], [cold, 1, {crafted: true}], [dex, 2, {fractured: true}], [mana, 4]));
  // Wanted and good enough: keep. Wanted at a worse tier: to get better. Wanted and not on it: add. The rest is set to go, for the player to change;
  // a fractured one can't go, so it stays.
  const role = x => [h.row(x).role.value, +h.row(x).tier.value]; assert.deepEqual([life, cold, storm, dex, mana].map(role), [['up', 5], ['keep', 1], ['add', 1], ['keep', 2], ['junk', 4]]); assert.equal(h.row(life).up.value, '2'); assert.deepEqual([h.row(cold).crafted.checked, h.row(dex).fractured.checked], [true, true]);
  assert.deepEqual([h.context.mode, h.element('#ilvl').value, h.element('#rarity').value, h.element('#leftovers').checked, h.element('#atleast').value, h.element('#startprice').value], ['finish', '75', 'rare', true, '2', ''], 'what the item is worth is not made up');
  assert.match(h.element('#importreview').innerHTML, /This is the item you pasted, with the goal of your last plan\. Mods that are not part of it are set to “remove”: set the ones you'd like to keep to “keep”, then press Generate\. \(One set to “remove” has to go, even though extra mods may stay\. That can cost more\.\)</); assert.equal(h.calls.length, 0, 'the plan is only made when the player asks for it');
  h.generate(); assert.equal(h.element('#warn').textContent, ''); assert.equal(h.calls.length, 1); assert.deepEqual([...h.calls[0].start.mods].map(m => m.id).sort(), [life, cold, dex, mana].sort());
  // Another base: what cannot be on it is said.
  const amulet = '2', g = loadUI(), own = byName(amulet, '+# to maximum Life'), only = engine.BASES[RING].mods.find(m => !m.des && !m.essOnly && !m.blood && !engine.BASES[amulet].mods.some(x => x.id === m.id)); assert.ok(only);
  g.UI.planned({version: 2, base: RING, mode: 'custom', ilvl: 82, picks: [{id: life, ti: 2}, {id: only.id, ti: 0}]}); g.UI.askFinish(item(amulet, 82, [own, 2])); assert.equal(g.element('#base').value, amulet); assert.equal(g.row(own).role.value, 'keep'); assert.match(g.element('#importreview').innerHTML, /then press Generate\. \(1 of your mods can't be on this base\.\)</);
  // A wand of an unknown name can be of six kinds: the one that is filled in is not made out to be right.
  const w = loadUI(), WAND = Object.keys(engine.BASES).find(id => engine.BASES[id].name === 'Fire Wand'); w.UI.planned({version: 2, base: WAND, mode: 'custom', ilvl: 82, picks: []}); w.UI.askFinish(item(WAND, 82, [byName(WAND, '+# to maximum Mana'), 2]).replace('Volatile Wand', 'Unheard-of Wand')); assert.match(w.element('#importreview').innerHTML, /<b>Check the base above:<\/b> the planner doesn't know the name of yours\./);
  w.UI.askFinish(item(WAND, 82, [byName(WAND, '+# to maximum Mana'), 2])); assert.doesNotMatch(w.element('#importreview').innerHTML, /Check the base above/); assert.equal(w.element('#base').value, WAND);
});

test('saved crafts keep the new settings, and older ones load: a rune is used where that is cheaper, unless the player saved that it is not', () => {
  const h = loadUI(), box = id => h.element('#' + id).checked, old = {version: 2, base: GLOVES, mode: 'custom', ilvl: 82, serles: true, astrids: false, picks: [{id: byName(GLOVES, '+# to Strength'), ti: 0}]};
  h.UI.applyCraft(old); assert.deepEqual([box('esslevel'), box('anyrune'), box('hasserles')], [true, true, false]);
  h.UI.applyCraft({...old, mode: 'finish', picks: [{...old.picks[0], role: 'keep'}]}); assert.deepEqual([box('esslevel'), box('anyrune'), box('hasserles')], [true, true, true]);
  h.UI.applyCraft({...old, serles: undefined}); assert.deepEqual([box('esslevel'), box('anyrune'), box('hasserles')], [true, true, false]);
  h.element('#esslevel').checked = false; h.element('#anyrune').checked = false; const saved = JSON.parse(JSON.stringify(h.UI.captureCraft())); assert.deepEqual([saved.essencesBelowLevel, saved.anyRune, saved.runes], [false, false, []]);
  h.UI.applyCraft(old); assert.equal(box('anyrune'), true); h.UI.applyCraft(saved); assert.deepEqual([box('esslevel'), box('anyrune')], [false, false]);
  h.UI.applyCraft({...saved, anyRune: true}); assert.equal(box('anyrune'), true);
  h.UI.applyCraft({...saved, mode: 'finish', runes: ['astrids', 'nonsense', 3], picks: []}); assert.deepEqual([box('hasserles'), box('hasastrids')], [false, true]);
});

test('a mod that rolls and that an essence gives stood twice in the list once: a craft saved with the essence\'s entry opens and means the same, and a pasted item has one mod', () => {
  // On a wand Perfect Essence of Sorcery gives the +2 to Level of all Spell Skills that also rolls, as T2.
  const WAND = '18', was = '5707', now = '7094', base = engine.BASES[WAND], own = base.mods.find(m => m.id === now), at = (type, n) => base.mods.filter(m => m.type === type && !m.des && !m.essOnly && !m.blood && !m.groups.some(g => own.groups.includes(g))).slice(0, n).map(m => m.id);
  assert.equal(base.mods.some(m => m.id === was), false); assert.deepEqual([own.type, own.tiers[1].val], ['prefix', '+2 to Level of all Spell Skills']);
  const h = loadUI(), saved = (mode, picks) => ({version: 2, base: WAND, mode, ilvl: 82, rarity: 'rare', picks: picks.map(p => typeof p === 'string' ? {id: p, ti: 0} : p)}), goal = () => { const c = h.calls.at(-1); return [...c.targets].map(t => [t.id, t.tierIdx, !!t.isKeeper]).sort(); };
  h.UI.applyCraft(saved('custom', [was, ...at('suffix', 3)])); assert.equal(h.UI.state().importIssues.length, 0); h.generate(); assert.equal(h.element('#warn').textContent, ''); assert.deepEqual(goal(), [[now, 1, false], ...at('suffix', 3).map(id => [id, 0, false])].sort());
  h.shareReload(); assert.deepEqual(goal().find(([id]) => id === now), [now, 1, false]);
  // The tab for "all T1" has no tier to choose, and T1 is now the +3 that rolls: it opens in the tab that has the tiers, with the same mods.
  h.UI.applyCraft(saved('perfect', [was, at('suffix', 1)[0]])); assert.equal(h.UI.captureCraft().mode, 'custom'); h.generate(); assert.deepEqual(goal(), [[now, 1, false], [at('suffix', 1)[0], 0, false]].sort());
  // On the item it is the essence's, so it is crafted, whether that was ticked or not.
  for (const more of [{crafted: true}, {}]) { h.UI.applyCraft(saved('finish', [{id: was, ti: 0, role: 'keep', ...more}])); h.tag(at('suffix', 1)[0], 'add', 0); h.generate(); assert.equal(h.element('#warn').textContent, ''); assert.deepEqual([...h.calls.at(-1).start.mods].map(m => [m.id, m.ti, m.type, !!m.crafted]), [[now, 1, 'prefix', true]]); }
  // With both entries in it, a low roll to go and the essence's to add: one mod that is there and is wanted better.
  h.UI.applyCraft(saved('finish', [{id: now, ti: 2, role: 'junk'}, {id: was, ti: 0, role: 'add'}])); assert.deepEqual([h.UI.state().importIssues.length, h.row(now).role.value, [...h.UI.captureCraft().picks].map(p => [p.id, p.role, p.ti, p.want])], [0, 'up', [[now, 'up', 2, 1]]]); h.generate(); assert.equal(h.element('#warn').textContent, ''); assert.deepEqual([[...h.calls.at(-1).start.mods].map(m => [m.id, m.ti]), goal()], [[[now, 2]], [[now, 1, false]]]);
  // A tier that was left open stays open, and an imported line that waited for a decision still does.
  h.UI.applyCraft(saved('finish', [{id: was, ti: -1, role: 'keep'}])); assert.equal(h.UI.captureCraft().picks[0].ti, -1); h.UI.applyCraft({...saved('finish', []), importState: {meta: {source: 'paste'}, issues: [{line: '+2 to Level of all Spell Skills', candidates: [now, was], resolution: null}, {line: 'x', candidates: [was], resolution: was}]}});
  assert.deepEqual([...h.UI.state().importIssues].map(x => [[...x.candidates], x.resolution]), [[[now], null], [[now], now]]);
  // One that no longer fits loads all the same and says what is wrong.
  const before = h.calls.length; h.UI.applyCraft(saved('custom', [was, ...at('prefix', 3)])); assert.equal(h.UI.captureCraft().picks.length, 4); h.generate(); assert.equal(h.calls.length, before); assert.match(h.element('#warn').textContent, /at most 3 prefixes/);
  // A pasted item: the same mod, crafted or not, and nothing to ask.
  const f = loadUI(); f.element('#base').value = WAND; f.context.setMode('finish');
  for (const crafted of [true, false]) { f.import([`+2 to Level of all Spell Skills${crafted ? ' (crafted)' : ''}`]); assert.deepEqual([f.row(now).role.value, f.UI.state().importIssues.length, [...f.UI.captureCraft().picks].map(p => [p.id, p.ti, !!p.crafted])], ['keep', 0, [[now, 1, crafted]]]); }
  // A mod that is gone from the data (Swift Alloy on a belt) comes up for review, and the rest of the craft loads.
  const belt = Object.keys(engine.BASES).find(id => engine.BASES[id].name === 'Belt'), g = loadUI(); g.UI.applyCraft({...saved('custom', ['7043', byName(belt, '+# to maximum Life')]), base: belt}); assert.deepEqual([...g.UI.state().importIssues].map(x => x.line), ['Saved modifier 7043 needs review.']); assert.equal(g.row(byName(belt, '+# to maximum Life')).pick.checked, true);
});

test('a mod tagged as on the item asks for its tier, which the plan goes by; one to add starts on T1', () => {
  const h = loadUI(), id = '5042', tier = () => h.row(id).tier.value; h.context.setMode('finish');
  h.tag(id, 'junk'); assert.equal(tier(), '-1'); h.generate(); assert.match(h.element('#warn').textContent, /Choose an actual tier/); assert.equal(h.calls.length, 0);
  h.tag(id, 'add'); assert.equal(tier(), '0'); h.tag(id, null, 3); h.tag(id, 'keep'); assert.equal(tier(), '3', 'a tier picked by hand stays');
  h.import(['+135 to maximum Life']); const read = tier(); assert.notEqual(read, '-1'); h.tag(id, 'junk'); assert.equal(tier(), read, 'so does one read from the item');
});

test('have it, want it better: the mod that is there goes and the better tier is wanted', () => {
  const h = loadUI(), life = byName('1', '+# to maximum Life'), mana = byName('1', '+# to maximum Mana'); h.element('#base').value = '1'; h.element('#ilvl').value = '30'; h.context.setMode('finish');
  h.tag(life, 'up', 4); assert.equal(h.row(life).up.value, '3', 'one tier better to begin with'); h.tag(mana, 'junk', 8);
  assert.deepEqual([...h.UI.selectedFinish().map(m => `${m.id} ${m.role} ${m.tierIdx}`)].sort(), [`${life} junk 4`, `${life} add 3`, `${mana} junk 8`].sort());
  h.generate(); assert.equal(h.element('#warn').textContent, ''); const C = h.calls[0]; assert.equal(C.start.mods.find(m => m.id === life).ti, 4); assert.equal(C.targets.find(t => t.id === life).tierIdx, 3); assert.equal(C.targets.length, 1);
  h.shareReload(); assert.deepEqual([h.row(life).role.value, h.row(life).tier.value, h.row(life).up.value], ['up', '4', '3']);
  h.row(life).up.value = '4'; h.generate(); assert.match(h.element('#warn').textContent, /pick a better tier than the one you have, or tag it “keep”/);
});

test('patch 1.0.1 in the review box: an item with the numbers from before the patch is read at its tier and told what a Divine Orb brings; other numbers than the planner has are named', () => {
  const lineOf = h => (h.element('#importreview').innerHTML.match(/<li>[^<]*increased Spell Damage.*?<\/li>/) || [''])[0], put = range => { const text = REAL.amulet.replace('46(42-48)% increased Spell Damage', range); const h = loadUI(); h.paste(text, 'Amulet', 'custom'); return h; };
  // As the owner's amulet is: the range of patch 1.0.1, and nothing to say.
  const now = put('46(42-48)% increased Spell Damage'); assert.match(lineOf(now), /^<li>✓ 46% increased Spell Damage <span class="legend">\(prefix · T1 · 40% larger by the item&#39;s quality\)<\/span><\/li>$/);
  // The same amulet before the patch (39 to 45), which no Divine Orb has touched since: the same tier, kept, and what the orb would bring.
  const old = put('44(39-45)% increased Spell Damage'); assert.equal(lineOf(old), '<li>✓ 44% increased Spell Damage <span class="legend">(prefix · T1 · 40% larger by the item&#39;s quality)</span> — these are the numbers from before patch 1.0.1. A Divine Orb brings the new ones: 42–48% increased Spell Damage.</li>');
  assert.deepEqual([old.row('5696').role.value, old.row('5696').tier.value], ['keep', '0']); assert.equal(old.UI.state().importIssues.length, now.UI.state().importIssues.length, 'nothing more is asked');
  // A range that the planner has neither as it is nor as it was: read by the tier that the game names, and said plainly.
  const other = put('47(44-50)% increased Spell Damage'); assert.equal(lineOf(other), '<li>✓ 47% increased Spell Damage <span class="legend">(prefix · T1 · 40% larger by the item&#39;s quality)</span> — <b>the game shows other numbers than the planner has</b> (T1: 42–48% increased Spell Damage). The planner\'s data may be older than the game.</li>');
  // Saved and loaded again, the notice is still there.
  old.shareReload(); assert.match(lineOf(old), /these are the numbers from before patch 1\.0\.1\. A Divine Orb brings the new ones: 42–48% increased Spell Damage\./);
});

test('the owner\'s Penumbra Ring, pasted: the base is told by its name, five prefixes and one suffix are an item, and the plan is for that base', () => {
  const h = loadUI(); h.paste(REAL.penumbra, 'Ring', 'custom'); const kind = h.element('#basekind'), warned = () => h.element('#warn').textContent;
  assert.equal(h.context.mode, 'finish'); assert.equal(kind.value, 'Penumbra Ring'); assert.match(h.element('#pastemsg').textContent, /^Matched 6 modifier\(s\) as existing keepers\. Review the item/); assert.equal(h.UI.state().importIssues.length, 0, 'nothing is asked');
  const review = h.element('#importreview').innerHTML;
  for (const line of [/✓ Adds 4 to 68 Lightning damage to Attacks <span class="legend">\(prefix · T1 · Fractured · 40% larger by the item&#39;s quality\)<\/span>/, /✓ \+20% to Maximum Quality <span class="legend">\(prefix · T1 · Fractured · Crafted\)<\/span>/, /✓ Adds 18 to 30 Physical Damage to Attacks <span class="legend">\(prefix · T1 · 40% larger/,
    /✓ Adds 23 to 36 Cold damage to Attacks <span class="legend">\(prefix · T1 · 40% larger/, /✓ Adds 27 to 43 Fire damage to Attacks <span class="legend">\(prefix · T1 · Desecrated · 40% larger/, /✓ 17% increased Rarity of Items found <span class="legend">\(suffix · T1\)<\/span>/, /<p>Quality: \+40% \(Attack modifiers\)\.<\/p>/]) assert.match(review, line);
  // Everything kept: nothing to do, and no word of an item that cannot be.
  h.generate(); assert.match(warned(), /^Nothing is left to do/); assert.equal(h.calls.length, 0);
  // The one suffix is to become a Fire Resistance: the plan is asked for a Penumbra Ring, from the item with all six on it.
  h.tag('5057', 'junk'); h.tag('5037', 'add', 3); h.generate(); assert.equal(warned(), ''); assert.equal(h.calls.length, 1);
  const C = h.calls[0], sides = side => C.start.mods.filter(m => m.type === side).length; assert.deepEqual([C.baseType, sides('prefix'), sides('suffix')], ['Penumbra Ring', 5, 1]);
  assert.deepEqual(JSON.parse(JSON.stringify(C.cap)), {prefix: 5, suffix: 1, magic: {prefix: 3, suffix: 0}}); assert.equal(C.recipe.rest[5].baseType, 'Penumbra Ring', 'and the background search makes the same craft');
  // A second suffix beside the one it has: this ring holds one.
  h.tag('5057', 'keep'); h.generate(); assert.equal(warned(), 'Keepers + target suffixes exceed 1. Remove or drop a target.'); assert.equal(h.calls.length, 1);
  // Taken for a plain ring it is no item: that was the fault.
  h.tag('5057', 'junk'); kind.value = ''; h.generate(); assert.equal(warned(), 'A Rare item can already have at most 3 prefixes. Check its rarity and existing mods.'); assert.equal(h.calls.length, 1);
  // Saved and loaded again it is a Penumbra Ring.
  kind.value = 'Penumbra Ring'; const saved = h.UI.captureCraft(), code = h.UI.craftCode(); assert.equal(saved.kind, 'Penumbra Ring');
  kind.value = ''; h.element('#importbox').value = code; h.element('#importbtn').click(); assert.equal(kind.value, 'Penumbra Ring'); assert.equal(h.calls.length, 2); assert.equal(h.calls[1].baseType, 'Penumbra Ring');
  // A saved craft with a kind that its base does not have, or of a plain ring, is a plain one.
  { const w = loadUI(); assert.equal(w.UI.applyCraft({...saved, kind: 'Breach Ring'}), true); assert.equal(w.element('#basekind').value, 'Breach Ring'); }      // (a ring that takes more quality is a kind of its own)
  for (const k of ['Penumbra Amulet', 'Greatbow', 7, undefined]) { const w = loadUI(); w.element('#basekind').value = 'Dusk Ring'; assert.equal(w.UI.applyCraft({...saved, kind: k}), true); assert.equal(w.element('#basekind').value, ''); }
});

test('a new Penumbra Ring on the Custom tab: five prefixes can be asked for, and the page counts by the base that is chosen', () => {
  const ring = Object.keys(engine.BASES).find(id => engine.BASES[id].name === 'Ring'), prefixes = ['+# to maximum Life', '+# to maximum Mana', '#% increased Rarity of Items found', '#% increased Fire Damage', '#% increased Cold Damage', '+# to Accuracy Rating'], suffixes = ['+#% to Fire Resistance', '+#% to Cold Resistance'];
  const ask = (kind, names) => { const h = loadUI(); h.element('#basekind').value = kind; pick(h, ring, names); h.generate(); return {h, warn: h.element('#warn').textContent, C: h.calls[0]}; };
  const five = ask('Penumbra Ring', [...prefixes.slice(0, 5), suffixes[0]]); assert.equal(five.warn, ''); assert.equal(five.C.baseType, 'Penumbra Ring'); assert.equal(five.C.targets.length, 6);
  assert.match(ask('Penumbra Ring', prefixes).warn, /^A Penumbra Ring can have at most 5 prefixes\./); assert.match(ask('Penumbra Ring', [prefixes[0], ...suffixes]).warn, /^A Penumbra Ring can have at most 1 suffix\./);
  assert.match(ask('Tenebrous Ring', prefixes.slice(0, 2)).warn, /^A Tenebrous Ring can have at most 1 prefix\./);
  // A plain ring is as it was.
  assert.match(ask('', prefixes.slice(0, 4)).warn, /^A Rare item can have at most 3 prefixes\./); const three = ask('', [...prefixes.slice(0, 3), ...suffixes]); assert.equal(three.warn, ''); assert.equal(three.C.baseType, null); assert.equal(three.C.cap, 3);
});

test('"Plan from this item" takes which base the item is from the item: a Penumbra Ring pasted into a plain ring\'s plan is planned as one', () => {
  const RING = Object.keys(engine.BASES).find(id => engine.BASES[id].name === 'Ring'), life = byName(RING, '+# to maximum Life'), fire = byName(RING, '+#% to Fire Resistance');
  // The last plan was for a plain ring: Life and Fire Resistance.
  const h = loadUI(); h.UI.planned({version: 2, base: RING, mode: 'custom', ilvl: 82, picks: [{id: life, ti: 4}, {id: fire, ti: 4}]}); h.UI.askFinish(REAL.penumbra);
  assert.equal(h.context.mode, 'finish'); assert.equal(h.element('#basekind').value, 'Penumbra Ring'); assert.equal(h.element('#ilvl').value, '79');
  // Its five prefixes are set to go but for the fractured ones, and the two wanted mods are to add: for this ring, of which the page knows that it holds five and one.
  assert.deepEqual(['5048', '5045', '5047', '5046', '5057'].map(id => h.row(id).role.value), ['keep', 'junk', 'junk', 'junk', 'junk']); assert.deepEqual([h.row(life).role.value, h.row(fire).role.value], ['add', 'add']);
  h.generate(); assert.equal(h.element('#warn').textContent, ''); assert.equal(h.calls.length, 1); assert.equal(h.calls[0].baseType, 'Penumbra Ring'); assert.equal(h.calls[0].start.mods.filter(m => m.type === 'prefix').length, 5);
  // The other way round: the last plan was for a Penumbra Ring, and a plain ring is pasted.
  const g = loadUI(); g.UI.planned({version: 2, base: RING, kind: 'Penumbra Ring', mode: 'custom', ilvl: 82, picks: [{id: life, ti: 4}]}); g.UI.askFinish(REAL.ring); assert.equal(g.element('#basekind').value, '');
});

// ---------- an ordinary mod that is a desecrated one: on the item, or to come through a bone ----------

test('the owner\'s amulet, pasted: its desecrated rarity suffix stays a desecrated mod, through Generate, save and load', () => {
  const AMULET = Object.keys(engine.BASES).find(id => engine.BASES[id].name === 'Amulet'), h = loadUI(); h.paste(REAL.amulet, 'Amulet', 'custom'); const warned = () => h.element('#warn').textContent;
  assert.equal(h.context.mode, 'finish'); assert.match(h.element('#importreview').innerHTML, /✓ 17% increased Rarity of Items found <span class="legend">\(suffix · T1 · Desecrated\)<\/span>/);
  // The row of the rarity suffix is ticked "Desecrated"; the rarity prefix beside it is not. A mod that only an essence gives has no such box.
  assert.deepEqual([h.row('5057').role.value, h.row('5057').desecrated.checked, h.row('5058').desecrated.checked, h.row('7028').desecrated], ['keep', true, false, undefined]);
  // The rarity prefix is to go: the plan is asked for the amulet with the desecrated suffix as the one desecrated mod that it keeps.
  h.tag('5058', 'junk'); h.generate(); assert.equal(warned(), ''); assert.equal(h.calls.length, 1);
  const C = h.calls[0], kept = C.start.mods.find(m => m.id === '5057'); assert.deepEqual(JSON.parse(JSON.stringify([kept.des, kept.type, kept.ti, kept.crafted, kept.fractured])), [true, 'suffix', 0, false, false]);
  assert.deepEqual(JSON.parse(JSON.stringify(C.des.map(d => [d.id, d.keeper, d.state.des]))), [['5057', true, true]]); assert.equal(C.start.mods.filter(m => m.des).length, 1); assert.ok(!C.targets.some(t => t.id === '5057'), 'it is no ordinary target');
  assert.equal(vm.runInContext('craftDesWanted', h.context)(C).id, '5057'); assert.equal(vm.runInContext('boneOrdinary', h.context)(C.base, C.start.mods.find(m => m.id === '5057')), true);
  // A second desecrated mod beside it is refused, whichever kind: one that only desecration gives, or another ordinary one through a bone.
  // (Fire Resistance goes, to make room on the suffix side.)
  h.tag('5037', 'junk'); h.tag('5075', 'add', 0); h.row('5075').desecrated.checked = true; h.generate(); assert.match(warned(), /can have only 1 desecrated modifier/); assert.equal(h.calls.length, 1);
  // With the rarity suffix set to go, the critical damage is the one: wanted through a bone, with the chance that was typed.
  h.tag('5057', 'junk'); h.element('#deschance').value = '30'; h.generate(); assert.equal(warned(), ''); assert.equal(h.calls.length, 2);
  const D = h.calls[1], wanted = vm.runInContext('craftDesWanted', h.context)(D); assert.deepEqual(JSON.parse(JSON.stringify([wanted.id, wanted.des, wanted.bone, wanted.type, wanted.tierIdx])), ['5075', true, true, 'suffix', 0]); assert.equal(D.desChance, 0.3);
  assert.ok(D.start.mods.find(m => m.id === '5057').des, 'the one on the item is still a desecrated mod, to be taken off'); assert.ok(!D.targets.some(t => t.id === '5075'));
  // Saved and loaded again: both boxes are as they were.
  const code = h.UI.craftCode(), g = loadUI(); g.element('#importbox').value = code; g.element('#importbtn').click(); assert.deepEqual([g.row('5057').desecrated.checked, g.row('5075').desecrated.checked, g.row('5058').desecrated.checked, g.row('5057').role.value, g.row('5075').role.value], [true, true, false, 'junk', 'add']);
  assert.equal(g.calls.length, 1); assert.equal(vm.runInContext('craftDesWanted', g.context)(g.calls[0]).id, '5075');
  // A saved craft cannot tick the box of a mod that has none.
  const odd = loadUI(); odd.UI.applyCraft({version: 2, base: AMULET, mode: 'finish', rarity: 'rare', ilvl: 81, picks: [{id: '7028', role: 'keep', ti: 0, crafted: true, fractured: true, desecrated: true}]}); assert.equal(JSON.stringify(odd.UI.selectedFinish().map(f => [f.id, !!f.des])), '[["7028",false]]');
});

test('a new item on the Custom tab: one ordinary mod can be asked for through a bone, with the chance for the reveal', () => {
  const AMULET = Object.keys(engine.BASES).find(id => engine.BASES[id].name === 'Amulet'), crit = byName(AMULET, '#% increased Critical Damage Bonus'), life = byName(AMULET, '+# to maximum Life'), fire = byName(AMULET, '+#% to Fire Resistance'), lich = engine.BASES[AMULET].mods.find(m => m.des && m.type === 'prefix').id;
  const ask = (bones, chance, more = []) => { const h = loadUI(); pick(h, AMULET, ['+# to maximum Life', '+#% to Fire Resistance', '#% increased Critical Damage Bonus'], 0); for (const id of bones) h.row(id).desecrated.checked = true; for (const id of more) { h.row(id).pick.checked = true; h.row(id).tier.value = '0'; }
    h.element('#deschance').value = chance; h.generate(); return {h, warn: h.element('#warn').textContent, C: h.calls[0]}; };
  const one = ask([crit], '25'); assert.equal(one.warn, ''); const wanted = vm.runInContext('craftDesWanted', one.h.context)(one.C);
  assert.deepEqual(JSON.parse(JSON.stringify([wanted.id, wanted.des, wanted.bone, wanted.essence, wanted.faction])), [crit, true, true, null, null]); assert.equal(one.C.desChance, 0.25);
  assert.deepEqual(JSON.parse(JSON.stringify(one.C.targets.map(t => t.id).sort())), [life, fire].sort(), 'the two others are ordinary targets');
  // Without a chance the plan is still asked for; it stops before the bone, as for every desecrated mod.
  const open = ask([crit], ''); assert.equal(open.warn, ''); assert.equal(open.C.desChance, null); assert.equal(vm.runInContext('craftDesWanted', open.h.context)(open.C).id, crit);
  // Two through a bone, or one beside a mod that only desecration gives: an item holds one desecrated mod.
  assert.equal(ask([crit, fire], '25').warn, 'An item can hold only 1 desecrated mod — pick just one desecrated target.'); assert.equal(ask([crit], '25', [lich]).warn, 'An item can hold only 1 desecrated mod — pick just one desecrated target.');
  // Unticked, all three are ordinary targets and nothing is desecrated.
  const none = ask([], '25'); assert.equal(none.C.targets.length, 3); assert.equal(vm.runInContext('craftDesWanted', none.h.context)(none.C), null);
  // The box is in both kinds of row, on bases that take bones, and the page's words for it.
  assert.match(html, /\$\{boneBox\(m,"Desecrated","On your item: the game calls this mod a Desecrated modifier \(it came from a bone\)\. On a mod to add: get it through a bone, as a desecrated mod, with your chance for the reveal\. An item holds one desecrated mod\."\)\}/);
  assert.match(html, /\$\{mustBox\(m\)\}\$\{boneBox\(m,"🦴 through a bone","Get this mod from a bone, as a desecrated mod, and not by rolling it\. Type your chance for the reveal below\. An item holds one desecrated mod\."\)\}/);
  assert.match(html, /const bones=b\.mods\.some\(m=>m\.des\), boneBox=\(m,words,title\)=>!bones\|\|m\.des\|\|m\.essOnly\|\|m\.blood\?"":/);
});

test('Bloodforged mods on the page: several can be picked and are one pick, the chance for the Reforge is passed on and saved, and one on a found item is fractured', () => {
  const RING = Object.keys(engine.BASES).find(id => engine.BASES[id].name === 'Ring'), AMULET = Object.keys(engine.BASES).find(id => engine.BASES[id].name === 'Amulet'), plain = x => JSON.parse(JSON.stringify(x));
  const bloody = (base, words) => engine.BASES[base].mods.find(m => m.blood && m.tiers[0].val.includes(words)).id, [storms, wind, armour] = ['Storms', 'Wind Skill Gems', 'Break'].map(w => bloody(RING, w));
  const ask = (base, ids, chance, names = ['+# to maximum Life']) => { const h = loadUI(); pick(h, base, names, 0); for (const id of ids) { h.row(id).pick.checked = true; h.row(id).tier.value = '0'; }
    h.element('#bloodchance').value = chance; h.generate(); return {h, warn: h.element('#warn').textContent, C: h.calls[0]}; };
  const wanted = x => vm.runInContext('craftBloodWanted', x.h.context)(x.C);
  // One: a wanted modifier beside the Life, with the vial that gives it. No chance typed: none passed on.
  const one = ask(RING, [storms], ''); assert.equal(one.warn, ''); assert.equal(one.C.targets.length, 2); assert.deepEqual(plain([wanted(one).id, wanted(one).anyOf, wanted(one).blood, one.C.bloodChance]), [storms, [storms], ['Bloodvial of Rithva'], null]);
  // Three that would do are one pick, in one suffix's place: with two more suffixes that is three suffixes, which a ring holds.
  const three = ask(RING, [storms, wind, armour], '40', ['+# to maximum Life', '+#% to Fire Resistance', '+#% to Cold Resistance']); assert.equal(three.warn, '');
  assert.equal(three.C.targets.length, 4); assert.deepEqual(plain(wanted(three).anyOf.slice().sort()), [storms, wind, armour].sort()); assert.equal(three.C.bloodChance, 0.4); assert.match(wanted(three).name, / or .+ or /);
  // (With "I need 3 of my picks" they count as one of them.)
  { const h = loadUI(); pick(h, RING, ['+# to maximum Life', '+#% to Fire Resistance', '+#% to Cold Resistance'], 0); for (const id of [storms, wind]) { h.row(id).pick.checked = true; h.row(id).tier.value = '0'; } h.element('#atleast').value = '3'; h.generate();
    assert.equal(h.element('#warn').textContent, ''); assert.equal(h.calls[0].atLeast, 3); assert.equal(h.calls[0].targets.length, 4); }
  // Two of one family on an amulet are no conflict: either will do.
  const pair = ask(AMULET, [bloody(AMULET, 'Impurity'), bloody(AMULET, 'Unleash')], ''); assert.equal(pair.warn, ''); assert.equal(wanted(pair).anyOf.length, 2); assert.deepEqual(plain(wanted(pair).blood), ['Bloodvial of Rithva', 'Bloodvial of Sevira']);
  // What is no chance is said, and nothing is planned.
  for (const bad of ['0', '-5', '101']) { const x = ask(RING, [storms], bad); assert.equal(x.warn, 'Enter a chance above 0 and up to 100 for the Bloodvial, or leave it empty.'); assert.equal(x.h.calls.length, 0); }
  // Below item level 65 the pick is refused with the level it needs.
  { const h = loadUI(); pick(h, RING, [], 0); h.row(storms).pick.checked = true; h.row(storms).tier.value = '0'; h.element('#ilvl').value = '60'; h.generate(); assert.match(h.element('#warn').textContent, /needs item level 65, but you set 60/); }
  // Saved with the craft, and loaded again; an older craft without it loads with the field empty.
  const saved = three.h.UI.captureCraft(); assert.equal(saved.bloodChance, 40); assert.deepEqual(plain(saved.picks.map(p => p.id).filter(id => /^blood_/.test(id)).sort()), [storms, wind, armour].sort());
  const again = loadUI(); again.element('#base').value = RING; again.context.setMode('custom'); assert.equal(again.UI.applyCraft(plain(saved)), true); assert.equal(again.element('#bloodchance').value, '40'); assert.ok([storms, wind, armour].every(id => again.row(id).pick.checked));
  const {bloodChance, ...older} = plain(saved); assert.equal(again.UI.applyCraft(older), true); assert.equal(again.element('#bloodchance').value, '');
  // On the Finish tab: one that is on the item is kept as a fractured mod whether the box is ticked or not, and another one can't be added to it.
  const h = loadUI(); h.element('#base').value = RING; h.context.setMode('finish'); h.tag(storms, 'keep', 0); h.tag(byName(RING, '+#% to Fire Resistance'), 'junk', 6); h.tag(byName(RING, '+# to maximum Life'), 'add', 3); h.element('#startprice').value = ''; h.generate();
  assert.equal(h.element('#warn').textContent, ''); assert.equal(h.calls[0].start.mods.find(m => m.id === storms).fractured, true); assert.equal(h.calls[0].targets.find(t => t.id === storms).isKeeper, true);
  // The page's own words: the pill of such a row, the field for the chance, and no bone box on it (checked with the bone's test).
  assert.match(html, /🩸 only from \$\{escapeHTML\(m\.blood\.join\(" or "\)\)\}<\/span>/); assert.match(html, /A Bloodforged mod\. It never rolls: \$\{escapeHTML\(m\.blood\.join\(" or "\)\)\} puts a Bloodmark on a suffix, and the Reforge turns that into one of the vial's mods\. Pick every one you'd be happy with: an item gets one\. No price list has the vials, so type what yours costs under My prices\./);
  assert.match(html, /<label id="bloodrow" class="ilvlrow" style="display:none" title="Nobody has published how often a Bloodvial gives each of its mods, so this is your own guess: [^"]+">Chance the Reforge gives a 🩸 mod I picked <input id="bloodchance" type="number" min="0" max="100" step="any" placeholder="1 in n"/);
  assert.match(html, /r\.kind==="mark"\?` — a \$\{\/\^Bloodmark\/i\.test\(r\.line\)\?"Bloodmark":"Forgemark"\}: reforge the item first`/);
});
