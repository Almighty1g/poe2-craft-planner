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
// (The solver and the plan's view: the page judges a value that is asked for as the search does, valueProblem.)
const engineSource = ['craft-engine.js', 'craft-solver.js', 'item-reader.js', 'plan-view.js', 'price-book.js'].map(f => fs.readFileSync(path.join(repo, 'renderer', f), 'utf8')).join('\n');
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
    mode: 'finish', tabNow: 'finish', ownMode: tab => tab === 'practice' ? 'custom' : tab, DEFAULT_ILVL: 82, $: element,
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
      // (The field for a value in place of a tier, on a mod that can be asked for by value. Not on the Perfect tab.)
      ...(engine.valueAskable(m) ? {min: {value: '', dataset: {id: m.id}, classList: {contains: c => c === 'minval'}, closest: () => ({classList: {toggle(c, on) { rows[m.id].byValue = on; }}, querySelector: () => (rows[m.id].hint ||= {textContent: ''})})}} : {}),
      crafted: {checked: false, dataset: {id: m.id, flag: 'crafted'}},
      fractured: {checked: false, dataset: {id: m.id, flag: 'fractured'}},
      // (The two boxes of an ordinary mod: "Desecrated", a fact of a mod that is on the item (Finish tab), and "keep the bone for this one", a choice on a mod
      // to add (every tab). A mod that only desecration, an essence or a Bloodvial gives has neither.)
      ...(m.des || m.essOnly || m.blood ? {} : {desecrated: {checked: false, dataset: {id: m.id, flag: 'desecrated'}}, bone: {checked: false, dataset: {id: m.id, flag: 'bone'}}}),
      // ("Must be fractured", a choice for the finished item on every tab. A desecrated mod can't be, and a Bloodforged one always is.)
      ...(m.des || m.blood ? {} : {mustFracture: {checked: false, dataset: {id: m.id, flag: 'mustFracture'}}})
    }]));
  }
  ctx.modcols = {
    addEventListener(event, fn) { rowHandlers.push(fn); },
    querySelector(selector) {
      const id = /data-id="([^"]+)"/.exec(selector)?.[1];
      const row = rows[id]; if (!row) return null;
      if (selector.includes('modflag')) { const flag = /data-flag="([^"]+)"/.exec(selector)[1]; return flag === 'bone' || flag === 'mustFracture' ? row[flag] || null : flag === 'desecrated' ? ctx.mode === 'finish' && row.desecrated || null : ctx.mode === 'finish' ? row[flag] : null; }
      if (selector.includes('minval')) return ctx.mode === 'perfect' ? null : row.min || null;
      if (selector.includes('rolesel')) return ctx.mode === 'finish' ? row.role : null;
      if (selector.includes('tiersel')) return ctx.mode === 'perfect' ? null : row.tier;
      if (selector.includes('uptier')) return ctx.mode === 'finish' ? row.up : null;
      if (selector.includes('checkbox')) return ctx.mode === 'finish' ? row.crafted : row.pick;
      throw new Error(`Unimplemented selector: ${selector}`);
    },
    querySelectorAll(selector) {
      if (selector === 'select.rolesel') return ctx.mode === 'finish' ? Object.values(rows).map(r => r.role) : [];
      if (selector === 'select.tiersel') return ctx.mode === 'perfect' ? [] : Object.values(rows).map(r => r.tier);
      if (selector === 'input.minval') return ctx.mode === 'perfect' ? [] : Object.values(rows).map(r => r.min).filter(Boolean);
      if (selector === 'input[type=checkbox]') return Object.values(rows).flatMap(r => [r.pick, r.crafted, r.fractured, ...(r.desecrated ? [r.desecrated, r.bone] : [])]);
      if (selector.startsWith('input[type=checkbox]:checked')) return Object.values(rows).map(r => r.pick).filter(x => x.checked);
      throw new Error(`Unimplemented selector list: ${selector}`);
    }
  };
  ctx.setMode = (next, base) => { ctx.mode = next; if (base != null) element('#base').value = base; rebuild(); vm.runInContext('resetImportedState()', ctx); };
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
      if (mode) ctx.setMode(mode); ctx.tabNow = ctx.mode;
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

// Issue 44. "I need at least N of my picks", and a fractured mod on the item that is none of them. The first Generate set its row to "keep" and asked for one pick more; the second one
// took that row for a pick of the player's, and the fractured mod alone met "at least 1". "Plan from this item" did the same at once.
test('a fractured mod that only stays because it can\'t leave is never one of "at least N of my picks": on a second Generate, after save and load, and in "Plan from this item"', () => {
  const DEX = '5034', FIRE = '5037', COLD = '5038', plainOf = x => JSON.parse(JSON.stringify(x));
  // What the craft asks of the finished item, and whether the item as it stands is finished already, by the engine's own functions.
  const asked = (h, C) => { const goal = vm.runInContext('craftGoal', h.context)(C), done = vm.runInContext('(C=>{ const M=solverModel(C); return solverDone(M,solverPosition(M,craftStart(C))); })', h.context)(C); return [goal.wanted, goal.atLeast, plainOf(goal.must).length, done]; };
  const begin = () => { const h = loadUI(); h.import(['+32 to Dexterity (fractured)']); h.row(DEX).role.value = 'junk'; addTarget(h, FIRE); addTarget(h, COLD); h.element('#atleast').value = '1'; h.element('#leftovers').checked = true; return h; };
  // Generate, and again without touching anything: both times one resistance is needed beside the Dexterity that stays, and the item is not finished.
  const h = begin(); h.generate(); h.generate(); assert.equal(h.calls.length, 2); assert.equal(h.row(DEX).role.value, 'keep');
  for (const C of h.calls) { assert.equal(C.atLeast, 2); assert.deepEqual(asked(h, C), [3, 2, 1, false]); }
  assert.match(h.element('#importreview').innerHTML, /<b>This mod is fractured, so it stays:<\/b> \+31–33 to Dexterity\. It is set to “keep”, and it is not one of the picks that “I need” counts\./);
  // Saved and loaded, as a craft and as a craft code: still no pick.
  // (A craft code makes its plan at once when it is loaded.)
  assert.equal(h.UI.captureCraft().picks.find(p => p.id === DEX).stays, true); h.shareReload(); assert.equal(h.row(DEX).role.value, 'keep'); assert.equal(h.calls.length, 3, h.element('#warn').textContent); h.generate(); assert.equal(h.calls.length, 4); for (const C of h.calls.slice(2)) assert.deepEqual(asked(h, C), [3, 2, 1, false]);
  const saved = plainOf(h.UI.captureCraft()), g = loadUI(); g.UI.applyCraft(saved); g.generate(); assert.equal(g.calls.length, 1, g.element('#warn').textContent); assert.deepEqual(asked(g, g.calls[0]), [3, 2, 1, false]);
  // A row that the player sets by hand is the player's own: "keep" then is a pick, and "remove" stays again.
  h.tag(DEX, 'keep'); assert.equal(h.UI.captureCraft().picks.find(p => p.id === DEX).stays, undefined); h.generate(); assert.deepEqual(asked(h, h.calls[4]), [3, 1, 1, true], 'the player keeps it, and it is one of the picks');
  h.tag(DEX, 'junk'); h.generate(); assert.equal(h.row(DEX).role.value, 'keep'); assert.deepEqual(asked(h, h.calls[5]), [3, 2, 1, false]);
  // A fractured mod that the player keeps from the start, as a pasted item has it, is a pick: nothing has changed for it.
  const own = loadUI(); own.import(['+32 to Dexterity (fractured)']); addTarget(own, FIRE); addTarget(own, COLD); own.element('#atleast').value = '1'; own.element('#leftovers').checked = true; own.generate();
  assert.equal(own.row(DEX).role.value, 'keep'); assert.equal(own.calls[0].atLeast, 1); assert.deepEqual(asked(own, own.calls[0]), [3, 1, 1, true]); assert.doesNotMatch(own.element('#importreview').innerHTML, /so it stays/);
  // With every pick needed the mod that stays changes nothing: it is on every finished item anyway.
  const all = begin(); all.element('#atleast').value = ''; all.generate(); all.generate(); assert.deepEqual(all.calls.map(C => asked(all, C)), [[3, 3, 1, false], [3, 3, 1, false]]);
  // "Plan from this item": the goal of a plan for a new ring, Fire or Cold Resistance, at least one of them; the pasted ring has nothing but a fractured Life.
  const RING = '1', ring = engine.BASES[RING], id = name => ring.mods.find(m => m.name === name && !m.des).id, [life, fire, cold] = ['+# to maximum Life', '+#% to Fire Resistance', '+#% to Cold Resistance'].map(id), r = loadUI();
  r.UI.applyCraft({version: 2, base: RING, mode: 'custom', ilvl: 82, leftovers: true, atLeast: 1, picks: [{id: fire, ti: 6}, {id: cold, ti: 6}]}); r.UI.planned(plainOf(r.UI.captureCraft()));
  r.UI.askFinish(itemText(ring, {rarity: 'rare', runes: [], mods: [{id: life, type: 'prefix', ti: 2, fractured: true}]}, 70, prng(1)));
  assert.deepEqual([life, fire, cold].map(x => r.row(x).role.value), ['keep', 'add', 'add']); assert.match(r.element('#importreview').innerHTML, /<b>This mod is fractured, so it stays:<\/b> [^<]*to maximum Life\. It is set to “keep”, and it is not one of the picks/);
  r.generate(); assert.equal(r.calls.length, 1, r.element('#warn').textContent); assert.deepEqual(asked(r, r.calls[0]), [3, 2, 1, false], 'the Life that is on the ring is not the pick that was asked for');
  r.generate(); assert.deepEqual(asked(r, r.calls[1]), [3, 2, 1, false]);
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
  const h = loadUI(); h.paste(REAL.strange, 'Ring', 'finish');
  assert.equal(h.context.mode, 'finish'); const review = () => h.element('#importreview').innerHTML, st = h.UI.state();
  assert.doesNotMatch(review(), /importhave/);
  assert.equal(st.importIssues.length, 0, 'nothing is asked'); assert.match(h.element('#pastemsg').textContent, /^Read 5 mods, set to “keep”, and 1 that the planner doesn't know stays on the item\. They are first in the list/);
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
  const w = loadUI(); w.context.mode = 'custom'; w.paste(REAL.strange, 'Ring');
  assert.equal(w.context.mode, 'custom'); assert.match(w.element('#importreview').innerHTML, /These are the mods you want\. Is this an item you already have\? <button class="btn sm ghost" id="importhave" type="button">Open it in Finish My Item<\/button>/); assert.equal(w.row('5043').pick.checked, true); assert.match(w.element('#importreview').innerHTML, /• Enemies in your Mists have -23% to all Umbral Resistances/);
});

// Two real rings from the Genesis Tree, by the numbers on their trade listings (read by eye), which have the 60% quality in them.
const TREE_RINGS = [['Minions deal 49% increased Damage', 'Minions have 16% increased Attack and Cast Speed', 'Minions have 70% increased Critical Hit Chance', 'Minions have 51% increased Critical Damage Bonus', "Minions deal 40% increased Damage if you've Hit Recently"],
  ['Minions have 70% increased Critical Hit Chance (fractured)', 'Minions deal 35% increased Damage', 'Minions have 6% increased Attack and Cast Speed', 'Minions have 32% increased Critical Damage Bonus', "Minions deal 36% increased Damage if you've Hit Recently"]]
  .map((lines, k) => ['Item Class: Rings', 'Rarity: Rare', 'Dread Loop', 'Breach Ring', '--------', 'Quality (Minion Modifiers): +60%', '--------', `Item Level: ${82 - k}`, '--------', ...lines].join('\n'));
test('rings from the Genesis Tree, pasted: every mod is known and kept, with its roll without the quality; none of them can be asked for', () => {
  const tree = Object.fromEntries(engine.BASES['2'] ? Object.values(engine.BASES).find(b => b.name === 'Ring').mods.filter(m => m.tree).map(m => [m.id.slice(5), m]) : []), id = k => 'tree_Minion' + k;
  const h = loadUI(), review = () => h.element('#importreview').innerHTML, row = k => [h.row(id(k)).role.value, h.row(id(k)).tier.value, h.row(id(k)).fractured.checked];
  h.paste(TREE_RINGS[0], 'Ring', 'finish'); assert.equal(h.context.mode, 'finish'); assert.equal(h.UI.state().importIssues.length + h.UI.state().importOthers.length, 0); assert.match(h.element('#pastemsg').textContent, /^Read 5 mods, set to “keep”\. They are first in the list/);
  assert.deepEqual(['Damage', 'AttackSpeedAndCastSpeed', 'CriticalStrikeChanceRing', 'CriticalStrikeMultiplierRing'].map(row), [['keep', '0', false], ['keep', '0', false], ['keep', '1', false], ['keep', '0', false]]); assert.equal(h.row('5845').role.value, 'keep');
  for (const [line, roll] of [['Minions have 70% increased Critical Hit Chance', 44], ['Minions deal 49% increased Damage', 31], ['Minions have 51% increased Critical Damage Bonus', 32]]) assert.ok(review().includes(`✓ ${line} <span class="legend">(60% larger by the item&#39;s quality; without it: ${roll})</span>`), review());
  h.paste(TREE_RINGS[1], 'Ring', 'finish'); assert.equal(h.UI.state().importIssues.length, 0);
  assert.deepEqual(['Damage', 'AttackSpeedAndCastSpeed', 'CriticalStrikeChanceRing', 'CriticalStrikeMultiplierRing'].map(row), [['keep', '2', false], ['keep', '3', false], ['keep', '1', true], ['keep', '3', false]]);
  // The open prefix (the listing's blank row left out): Life is asked for, and the plan starts from all five mods. Saved and loaded, it is the same item.
  const life = Object.values(engine.BASES).find(b => b.name === 'Ring').mods.find(m => m.name === '+# to maximum Life').id; h.tag(life, 'add', 5); h.generate(); assert.equal(h.element('#warn').textContent, ''); assert.equal(h.calls.length, 1);
  assert.equal(h.calls[0].start.mods.length, 5); const before = review(); h.shareReload(); assert.equal(h.calls.length, 2); assert.deepEqual(JSON.parse(JSON.stringify(h.calls[1].start)), JSON.parse(JSON.stringify(h.calls[0].start))); assert.ok(review().includes('without it: 4)')); assert.equal(review(), before.replace(/<p>Your item is already made.*?<\/p>/, ""));
  // A saved craft that asks for one, made by hand: it is held back, not planned.
  const code = JSON.parse(JSON.stringify(h.UI.captureCraft())); code.picks = code.picks.map(p => p.id === id('Damage') ? {...p, role: 'add'} : p); h.UI.applyCraft(code); assert.equal(h.UI.state().importIssues.length, 1); h.generate(); assert.equal(h.calls.length, 2);
  // As a wish list for a new item: shown, and said why it can't be asked for.
  const w = loadUI(); w.context.mode = 'custom'; w.paste(TREE_RINGS[0], 'Ring'); assert.equal(w.context.mode, 'custom'); assert.ok(Object.values(tree).every(m => !w.row(m.id).pick.checked)); assert.equal(w.row('5845').pick.checked, true);
  assert.equal(w.element('#importreview').innerHTML.split("only the Genesis Tree gives this mod, so it can't be asked for on a new item").length, 5);
  // The list: they are on the Finish tab alone, without "want to add" and "want it better".
  assert.match(html, /const listed=b\.mods\.filter\(m=>!m\.tree\|\|mode==="finish"\)/); assert.match(html, /\$\{m\.tree\?"":`<option value="up">/);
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
  const fifth = engine.BASES[GLOVES].mods.find(m => m.type === 'suffix' && !m.des && !m.essOnly && !m.blood && !m.tree && !four.includes(m.name)).name, before = h.calls.length;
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
  assert.match(h.element('#importreview').innerHTML, /This is the item you pasted, with the goal of your last plan\. Mods that are not part of it are set to “remove”: to keep one, set it to “keep” and press Generate again\. \(One set to “remove” has to go, even though extra mods may stay\. That can cost more\.\)</); assert.equal(h.calls.length, 0, 'the plan is only made when the player asks for it');
  h.generate(); assert.equal(h.element('#warn').textContent, ''); assert.equal(h.calls.length, 1); assert.deepEqual([...h.calls[0].start.mods].map(m => m.id).sort(), [life, cold, dex, mana].sort());
  // Another base: what cannot be on it is said.
  const amulet = '2', g = loadUI(), own = byName(amulet, '+# to maximum Life'), only = engine.BASES[RING].mods.find(m => !m.des && !m.essOnly && !m.blood && !m.tree && !engine.BASES[amulet].mods.some(x => x.id === m.id)); assert.ok(only);
  g.UI.planned({version: 2, base: RING, mode: 'custom', ilvl: 82, picks: [{id: life, ti: 2}, {id: only.id, ti: 0}]}); g.UI.askFinish(item(amulet, 82, [own, 2])); assert.equal(g.element('#base').value, amulet); assert.equal(g.row(own).role.value, 'keep'); assert.match(g.element('#importreview').innerHTML, /press Generate again\. \(1 of your mods can't be on this base\.\)</);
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
  const WAND = '18', was = '5707', now = '7094', base = engine.BASES[WAND], own = base.mods.find(m => m.id === now), at = (type, n) => base.mods.filter(m => m.type === type && !m.des && !m.essOnly && !m.blood && !m.tree && !m.groups.some(g => own.groups.includes(g))).slice(0, n).map(m => m.id);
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
  const lineOf = h => (h.element('#importreview').innerHTML.match(/<li>[^<]*increased Spell Damage.*?<\/li>/) || [''])[0], put = range => { const text = REAL.amulet.replace('46(42-48)% increased Spell Damage', range); const h = loadUI(); h.paste(text, 'Amulet', 'finish'); return h; };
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
  const h = loadUI(); h.paste(REAL.penumbra, 'Ring', 'finish'); const kind = h.element('#basekind'), warned = () => h.element('#warn').textContent;
  assert.equal(h.context.mode, 'finish'); assert.equal(kind.value, 'Penumbra Ring'); assert.match(h.element('#pastemsg').textContent, /^Read 6 mods, set to “keep”\. They are first in the list/); assert.equal(h.UI.state().importIssues.length, 0, 'nothing is asked');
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

test('a new Penumbra Ring on the Custom tab: the page counts by the base that is chosen, and says that there is no white one', () => {
  const ring = Object.keys(engine.BASES).find(id => engine.BASES[id].name === 'Ring'), prefixes = ['+# to maximum Life', '+# to maximum Mana', '#% increased Rarity of Items found', '#% increased Fire Damage', '#% increased Cold Damage', '+# to Accuracy Rating'], suffixes = ['+#% to Fire Resistance', '+#% to Cold Resistance'];
  const ask = (kind, names) => { const h = loadUI(); h.element('#basekind').value = kind; pick(h, ring, names); h.generate(); return {h, warn: h.element('#warn').textContent, C: h.calls[0]}; };
  // These rings only come as Rare (a player's word): what fits is not planned from a white one that nobody can get.
  for (const [kind, names] of [['Penumbra Ring', [...prefixes.slice(0, 5), suffixes[0]]], ['Dusk Ring', prefixes.slice(0, 4)], ['Tenebrous Ring', suffixes]]) { const five = ask(kind, names); assert.match(five.warn, new RegExp(`^${kind}s only come as Rare, so there is no white one to start from\\. Buy a cheap Rare one`)); assert.equal(five.C, undefined); }
  assert.equal(ask('Breach Ring', prefixes.slice(0, 3)).C.baseType, 'Breach Ring');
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

// A bone for any wanted mod (craft-engine.js, boneCandidates). How a mod came is no part of the goal: "Desecrated" is a fact about a mod that is on the item, and
// "keep the bone for this one" is a choice on a mod that is still to come. A pasted "(desecrated)" line never makes the choice.
const boneIds = (h, C) => JSON.parse(JSON.stringify(vm.runInContext('boneCandidates', h.context)(C).map(t => t.id).sort()));
test('the owner\'s amulet, pasted: its desecrated rarity suffix is a fact of the item and no choice; one desecrated mod per item; through Generate, save and load', () => {
  const AMULET = Object.keys(engine.BASES).find(id => engine.BASES[id].name === 'Amulet'), h = loadUI(); h.paste(REAL.amulet, 'Amulet', 'finish'); const warned = () => h.element('#warn').textContent;
  assert.equal(h.context.mode, 'finish'); assert.match(h.element('#importreview').innerHTML, /✓ 17% increased Rarity of Items found <span class="legend">\(suffix · T1 · Desecrated\)<\/span>/);
  // The row of the rarity suffix is ticked "Desecrated", and the bone is kept for nothing; the rarity prefix beside it is not ticked. A mod that only an essence gives has no such box.
  assert.deepEqual([h.row('5057').role.value, h.row('5057').desecrated.checked, h.row('5057').bone.checked, h.row('5058').desecrated.checked, h.row('7028').desecrated, h.row('7028').bone], ['keep', true, false, false, undefined, undefined]);
  // The rarity prefix is to go: the plan is asked for the amulet as it is. The suffix is on it as its desecrated mod, and it is wanted like any mod that stays.
  h.tag('5058', 'junk'); h.generate(); assert.equal(warned(), ''); assert.equal(h.calls.length, 1);
  const C = h.calls[0], kept = C.start.mods.find(m => m.id === '5057'); assert.deepEqual(JSON.parse(JSON.stringify([kept.des, kept.type, kept.ti, kept.crafted, kept.fractured])), [true, 'suffix', 0, false, false]);
  assert.equal(C.start.mods.filter(m => m.des).length, 1); assert.equal(C.des.length, 0, 'no mod that only desecration gives is kept'); assert.equal(vm.runInContext('craftDesWanted', h.context)(C), null);
  { const t = C.targets.find(t => t.id === '5057'); assert.deepEqual(JSON.parse(JSON.stringify([t.isKeeper, !!t.des, t.type])), [true, false, 'suffix']); assert.equal(vm.runInContext('boneOrdinary', h.context)(C.base, kept), true); }
  assert.equal(C.desChance, null); assert.deepEqual(boneIds(h, C), [], 'no chance is typed: no bone');
  // A second mod marked "Desecrated" on the item is refused, with both names: an item holds one.
  h.row('5037').desecrated.checked = true; h.generate(); assert.match(warned(), /^The starting item can have only 1 desecrated modifier, and 2 are marked as on it: (?=.*Rarity of Items found)(?=.*Fire Resistance)“[^”]+” and “[^”]+”\. Untick “Desecrated” where it is wrong\.$/); assert.equal(h.calls.length, 1); h.row('5037').desecrated.checked = false;
  // A mod that only desecration gives, to add beside the desecrated one that stays: refused, and it says which to change.
  const lich = engine.BASES[AMULET].mods.find(m => m.des && m.type === 'suffix'); h.tag('5037', 'junk'); h.tag(lich.id, 'add', 0); h.generate();
  assert.match(warned(), /^The finished item can have only 1 desecrated modifier: “.*Rarity of Items found” is on your item as that one and stays, and “.+” only comes from a bone\. Set “.*” to “remove”, or drop “.+”\.$/); assert.equal(h.calls.length, 1); h.tag(lich.id, 'none');
  // Critical damage is to be added, with a reveal chance: an ordinary wish. The bone may give it, or bring back the rarity suffix should that be lost.
  h.tag('5075', 'add', 0); h.element('#deschance').value = '30'; h.generate(); assert.equal(warned(), ''); assert.equal(h.calls.length, 2);
  const D = h.calls[1], crit = D.targets.find(t => t.id === '5075'); assert.deepEqual(JSON.parse(JSON.stringify([!!crit.des, !!crit.bone, !!crit.isKeeper, crit.tierIdx])), [false, false, false, 0]); assert.equal(D.desChance, 0.3);
  assert.equal(vm.runInContext('craftDesWanted', h.context)(D), null); assert.ok(boneIds(h, D).includes('5075')); assert.ok(D.start.mods.find(m => m.id === '5057').des, 'the one on the item is still its desecrated mod');
  // The choice: the bone is kept for critical damage alone.
  h.row('5075').bone.checked = true; h.generate(); assert.equal(warned(), ''); assert.equal(h.calls.length, 3); { const K = h.calls[2]; assert.equal(K.targets.find(t => t.id === '5075').bone, true); assert.deepEqual(boneIds(h, K), ['5075']); }
  // "Desecrated" on a mod to add says nothing (its box is not shown there), and "keep the bone" on a mod that is on the item says nothing either.
  h.row('5075').desecrated.checked = true; h.row('5057').bone.checked = true; h.generate(); assert.equal(warned(), ''); { const K = h.calls[3]; assert.deepEqual(boneIds(h, K), ['5075']); assert.equal(K.start.mods.filter(m => m.des).length, 1); }
  h.row('5075').desecrated.checked = false; h.row('5057').bone.checked = false;
  // Saved and loaded again: each word is as it was, the craft says that it is a new one, and nothing is told.
  const saved = h.UI.captureCraft(), flags = id => { const p = saved.picks.find(p => p.id === id); return [p.role, p.desecrated === true, p.bone === true]; };
  assert.equal(saved.bones, 'any'); assert.equal(saved.version, 2); assert.deepEqual([flags('5057'), flags('5075'), flags('5058')], [['keep', true, false], ['add', false, true], ['junk', false, false]]);
  const code = h.UI.craftCode(), g = loadUI(); g.element('#importbox').value = code; g.element('#importbtn').click();
  assert.deepEqual([g.row('5057').desecrated.checked, g.row('5057').bone.checked, g.row('5075').desecrated.checked, g.row('5075').bone.checked, g.row('5058').desecrated.checked, g.row('5057').role.value, g.row('5075').role.value], [true, false, false, true, false, 'keep', 'add']);
  assert.equal(g.calls.length, 1); assert.deepEqual(boneIds(g, g.calls[0]), ['5075']); assert.doesNotMatch(g.element('#importreview').innerHTML, /older version/);
  // A saved craft cannot tick the box of a mod that has none.
  const odd = loadUI(); odd.UI.applyCraft({version: 2, base: AMULET, mode: 'finish', rarity: 'rare', ilvl: 81, picks: [{id: '7028', role: 'keep', ti: 0, crafted: true, fractured: true, desecrated: true, bone: true}]}); assert.equal(JSON.stringify(odd.UI.selectedFinish().map(f => [f.id, !!f.des, !!f.bone])), '[["7028",false,false]]');
});

test('the owner\'s complaint: the mods of a pasted item as a wish list for a new one. Its "(desecrated)" line is an ordinary wish; a mod that only desecration gives stays tied to the bone', () => {
  const h = loadUI(); h.paste(REAL.amulet, 'Amulet', 'custom'); assert.equal(h.context.mode, 'custom');
  // The review box still says what the game's text said of the line. The row is picked, and the bone is kept for nothing.
  assert.match(h.element('#importreview').innerHTML, /✓ 17% increased Rarity of Items found <span class="legend">\(suffix · T1 · Desecrated\)<\/span>/);
  assert.deepEqual([h.row('5057').pick.checked, h.row('5057').bone.checked], [true, false]); assert.equal(h.UI.state().importFlags['5057'].desecrated, undefined);
  const wish = h.UI.selected().find(m => m.id === '5057'); assert.deepEqual(JSON.parse(JSON.stringify([!!wish.des, !!wish.bone, wish.type, wish.tierIdx])), [false, false, 'suffix', 0]);
  const pick = h.UI.captureCraft().picks.find(p => p.id === '5057'); assert.deepEqual([pick.desecrated, pick.bone], [undefined, undefined]);
  // On a ring: a line of a mod that only desecration gives is that mod, and it is the one the bone is for.
  const RING = Object.keys(engine.BASES).find(id => engine.BASES[id].name === 'Ring'), ring = engine.BASES[RING], des = ring.mods.find(m => m.des && m.type === 'suffix' && !m.faction), life = ring.mods.find(m => m.name === '+# to maximum Life' && !m.des);
  const r = loadUI(); r.element('#base').value = RING; r.context.setMode('custom'); r.context.tabNow = 'custom';
  r.paste(itemText(ring, {rarity: 'rare', mods: [engine.sMod(engine.flatten(des, 0), 0), engine.sMod(engine.flatten(life, 0), 0), Object.assign(engine.sMod(engine.flatten(byMod(ring, '+#% to Cold Resistance'), 0), 0), {des: true})]}, 82), 'Ring');
  assert.equal(r.context.mode, 'custom'); const sel = r.UI.selected(); assert.equal(sel.length, 3, r.element('#importreview').innerHTML);
  assert.deepEqual(JSON.parse(JSON.stringify(sel.map(m => [m.id === des.id, !!m.des, !!m.bone]).sort())), [[false, false, false], [false, false, false], [true, true, false]]);
});
const byMod = (base, name) => base.mods.find(m => m.name === name && !m.des);

test('a new item on the Custom tab: a typed reveal chance goes to the plan for any wanted mod; the bone can be kept for one through its box', () => {
  const AMULET = Object.keys(engine.BASES).find(id => engine.BASES[id].name === 'Amulet'), crit = byName(AMULET, '#% increased Critical Damage Bonus'), life = byName(AMULET, '+# to maximum Life'), fire = byName(AMULET, '+#% to Fire Resistance'), lich = engine.BASES[AMULET].mods.find(m => m.des && m.type === 'prefix');
  const ask = (bones, chance, more = [], value) => { const h = loadUI(); pick(h, AMULET, ['+# to maximum Life', '+#% to Fire Resistance', '#% increased Critical Damage Bonus'], 0); for (const id of bones) h.row(id).bone.checked = true; for (const id of more) { h.row(id).pick.checked = true; h.row(id).tier.value = '0'; }
    if (value) h.row(value[0]).min.value = value[1]; h.element('#deschance').value = chance; h.generate(); return {h, warn: h.element('#warn').textContent, C: h.calls[0]}; };
  const all = [life, fire, crit].sort(), ids = C => JSON.parse(JSON.stringify(C.targets.map(t => t.id).sort())), wanted = x => vm.runInContext('craftDesWanted', x.h.context)(x.C);
  // No box ticked, a chance typed: three ordinary wishes, the chance goes along, and the bone may give any of them.
  const none = ask([], '25'); assert.equal(none.warn, ''); assert.deepEqual(ids(none.C), all); assert.equal(none.C.desChance, 0.25); assert.equal(wanted(none), null); assert.deepEqual(boneIds(none.h, none.C), all); assert.ok(!none.C.targets.some(t => t.bone || t.des));
  // No chance: the same three wishes and no bone.
  const open = ask([], ''); assert.equal(open.warn, ''); assert.equal(open.C.desChance, null); assert.deepEqual(ids(open.C), all); assert.deepEqual(boneIds(open.h, open.C), []);
  // The box on one: still three ordinary wishes; the bone is kept for that one.
  const one = ask([crit], '25'); assert.equal(one.warn, ''); assert.deepEqual(ids(one.C), all); assert.equal(wanted(one), null); assert.deepEqual(boneIds(one.h, one.C), [crit]);
  { const t = one.C.targets.find(t => t.id === crit); assert.deepEqual(JSON.parse(JSON.stringify([!!t.des, t.bone, t.essence, t.faction])), [false, true, null, null]); }
  // The box on two: the bone is kept for those two.
  const two = ask([crit, fire], '25'); assert.equal(two.warn, ''); assert.deepEqual(boneIds(two.h, two.C), [crit, fire].sort());
  // The box without a chance: a plan is still asked for, without a bone, and the choice is kept for when a chance is typed.
  const later = ask([crit], ''); assert.equal(later.warn, ''); assert.equal(later.C.desChance, null); assert.equal(later.C.targets.find(t => t.id === crit).bone, true); assert.equal(later.h.UI.captureCraft().picks.find(p => p.id === crit).bone, true);
  // Beside a mod that only desecration gives the bone is taken: a tick on another mod says nothing (its box is not shown), and the bone is that mod's. Off the list again, the tick counts as before.
  const beside = ask([crit], '25', [lich.id]); assert.equal(beside.warn, ''); assert.equal(wanted(beside).id, lich.id); assert.deepEqual(boneIds(beside.h, beside.C), [lich.id]); assert.equal(beside.h.UI.captureCraft().picks.find(p => p.id === crit).bone, undefined);
  const tied = ask([], '25', [lich.id]); assert.equal(tied.warn, ''); assert.equal(wanted(tied).id, lich.id); assert.deepEqual(boneIds(tied.h, tied.C), [lich.id]);
  // A value on the mod that the bone is kept for: which tier a reveal gives is not known, so the page asks for one or the other.
  assert.equal(ask([life], '25', [], [life, '120']).warn, '“+# to maximum Life”: the bone can\'t be kept for a mod that is asked for by value, because which tier a reveal gives is not known. Clear the value and pick a tier, or untick the 🦴 box.');
  assert.equal(ask([crit], '25', [], [life, '120']).warn, '', 'a value on another mod is no trouble');
  // The boxes in the rows, on bases that take bones, and the page's words for them.
  assert.match(html, /\$\{boneBox\(m,"desecrated","factlab","Desecrated","On your item the game calls this mod a Desecrated modifier: it came from a bone\. An item holds one desecrated mod\."\)\}\$\{keepBone\(m\)\}/);
  assert.match(html, /\$\{mustBox\(m\)\}\$\{keepBone\(m\)\}/);
  assert.match(html, /const keepBone=m=>boneBox\(m,"bone","bonelab","🦴 keep the bone for this one","Without a tick the plan may take any mod you want from the bone, whichever is cheapest\. With a tick the bone is kept for this mod\. The mod still counts however it comes\. A plan uses a bone only when a reveal chance is typed under the list\."\);/);
  assert.match(html, /const bones=b\.mods\.some\(m=>m\.des\), boneBox=\(m,flag,cls,words,title\)=>!bones\|\|m\.des\|\|m\.essOnly\|\|m\.blood\?"":/);
  // "Desecrated" shows on a mod that is on the item, the choice on one that is still to come.
  const css = fs.readFileSync(path.join(repo, 'renderer/style.css'), 'utf8');
  assert.match(css, /\.finishrow:has\(select\.rolesel option\[value=add\]:checked\) \.bonelab,\.finishrow:has\(select\.rolesel option\[value=up\]:checked\) \.bonelab\{display:inline-flex/); assert.match(css, /\.finishrow:has\(select\.rolesel option\[value=add\]:checked\) \.factlab\{display:none\}/);
});

test('"Must be fractured": on a mod to come and on one that stays and is not fractured yet; through Generate, save, craft code and "Plan from this item"', () => {
  const AMULET = Object.keys(engine.BASES).find(id => engine.BASES[id].name === 'Amulet'), life = byName(AMULET, '+# to maximum Life'), fire = byName(AMULET, '+#% to Fire Resistance'), locks = list => JSON.parse(JSON.stringify(list.filter(m => m.mustFracture).map(m => m.id))), same = x => JSON.parse(JSON.stringify(x));
  // The Custom tab.
  const h = loadUI(); pick(h, AMULET, ['+# to maximum Life', '+#% to Fire Resistance'], 0); const none = same(h.UI.captureCraft()); assert.ok(none.picks.every(p => !('mustFracture' in p)), 'without the choice a saved craft is what it was');
  h.row(life).mustFracture.checked = true; h.generate(); assert.equal(h.element('#warn').textContent, ''); assert.deepEqual(locks(h.calls[0].targets), [life]); assert.ok(!h.calls[0].targets.some(t => t.fractured));
  const saved = same(h.UI.captureCraft()); assert.deepEqual(saved.picks.map(p => [p.id, p.mustFracture === true, p.fractured]).sort(), [[life, true, false], [fire, false, false]].sort()); { const code = h.UI.craftCode(), g = loadUI(); g.element('#importbox').value = code; g.element('#importbtn').click(); assert.equal(g.row(life).mustFracture.checked, true); assert.equal(g.row(fire).mustFracture.checked, false); assert.deepEqual(locks(g.calls[0].targets), [life]); }
  // The Finish tab: to add, to make better, and to keep. On a mod that goes, or one that is fractured already, the choice says nothing.
  const f = loadUI(); f.element('#base').value = AMULET; f.context.setMode('finish'); f.element('#rarity').value = 'rare'; f.tag(life, 'add', 0); f.tag(fire, 'keep', 0); f.row(life).mustFracture.checked = true; f.generate(); assert.equal(f.element('#warn').textContent, ''); assert.deepEqual(locks(f.calls[0].targets), [life]);
  f.tag(life, 'up', 1); f.row(life).up.value = '0'; { const rows = f.UI.selectedFinish(); assert.deepEqual(same(rows.map(r => [r.id, r.role, !!r.mustFracture])).sort(), [[life, 'junk', false], [life, 'add', true], [fire, 'keep', false]].sort()); }
  f.tag(life, 'junk'); assert.deepEqual(locks(f.UI.selectedFinish()), []); f.tag(life, 'keep', 0); assert.deepEqual(locks(f.UI.selectedFinish()), [life]);
  // Everything stays and one mod is to be fractured: there is something to do.
  f.generate(); assert.equal(f.element('#warn').textContent, ''); { const C = f.calls.at(-1), t = C.targets.find(t => t.id === life); assert.equal(t.isKeeper, true); assert.equal(t.mustFracture, true); assert.equal(C.start.mods.find(m => m.id === life).fractured, false); }
  f.row(life).fractured.checked = true; assert.deepEqual(locks(f.UI.selectedFinish()), []); f.generate(); assert.match(f.element('#warn').textContent, /^Nothing is left to do/);
  // An older craft or code that says "fractured" of a mod to add: refused as it was, never taken for the new choice, and the page says which box to use.
  const old = loadUI(); old.UI.applyCraft({version: 2, bones: 'any', base: AMULET, mode: 'finish', rarity: 'rare', ilvl: 82, picks: [{id: life, role: 'add', ti: 0, crafted: false, fractured: true}, {id: fire, role: 'keep', ti: 0}]}); assert.deepEqual([old.row(life).fractured.checked, old.row(life).mustFracture.checked], [true, false]);
  old.generate(); assert.equal(old.calls.length, 0); assert.match(old.element('#warn').textContent, /^Fractured marks an existing locked modifier; it cannot be promised for a new target\. “Fractured” is ticked on “.*Life”\. Untick it\. If you want the plan to fracture that mod, tick “Must be fractured”\.$/);
  const wish = loadUI(); wish.UI.applyCraft({version: 2, bones: 'any', base: AMULET, mode: 'custom', ilvl: 82, picks: [{id: life, ti: 0, crafted: false, fractured: true}]}); wish.generate(); assert.equal(wish.element('#warn').textContent, ''); assert.deepEqual(locks(wish.calls[0].targets), []);
  // "Plan from this item": the goal goes along, on the mod that is on the pasted item as on the one that is still missing.
  const amulet = engine.BASES[AMULET], at = (id, more) => engine.sMod(engine.flatten(amulet.mods.find(m => m.id === id), 0), 0, more), from = mods => { const p = loadUI(); p.UI.planned(saved); p.UI.askFinish(itemText(amulet, {rarity: 'rare', mods}, 82)); return p; };
  { const p = from([at(life)]); assert.deepEqual([p.row(life).role.value, p.row(fire).role.value], ['keep', 'add']); assert.deepEqual(locks(p.UI.selectedFinish()), [life]); }
  { const p = from([at(fire)]); assert.equal(p.row(life).role.value, 'add'); assert.deepEqual(locks(p.UI.selectedFinish()), [life]); } { const p = from([at(life, {fractured: true})]); assert.equal(p.row(life).role.value, 'keep'); assert.equal(p.UI.selectedFinish().find(m => m.id === life).fractured, true); assert.deepEqual(locks(p.UI.selectedFinish()), []); }
});

test('the reveal chance field: on every base that takes bones, with what the number means; a base without bones never passes a chance on', () => {
  const css = fs.readFileSync(path.join(repo, 'renderer/style.css'), 'utf8');
  assert.match(html, /<label id="desrow" class="ilvlrow" style="display:none" title="[^"]*Leave it empty and the plan uses no bone\.[^"]*">🦴 Chance that one reveal offers a mod I want <input id="deschance" type="number" min="0" max="100" step="any" placeholder="your guess"> % <select id="desfor" aria-label="Which bone the chance is for"><option value="">for a Gnawed or Preserved bone<\/option><option value="ancient">for an Ancient bone<\/option><\/select> <span class="legend deshelp">How often one reveal offers the mod you want: one look, without Omen of Abyssal Echoes, with the kind of bone you pick here\. The plan counts Abyssal Echoes as a second look at the same chance\. If the number is for a Gnawed or Preserved bone, the plan uses the same number for an Ancient bone, which is the careful side\. If it is for an Ancient bone, the plan uses only Ancient bones: nothing was typed for the others\. If a bone could give several of your mods, type the chance for the one that rolls most often: for a rarer one the plan counts on less, and says so\. The plan counts on one mod per reveal, the one the card names\. If the reveal offers another mod you want, take it and paste the item\.<\/span> <span id="desyard" class="legend" role="status"><\/span><\/label>/);
  // The hint beside the field (plan-view.js, pvYardHint) is filled when a plan is shown and emptied on a new base, which also forgets what the typed chance was for in the last plan.
  assert.match(html, /function showDesYard\(\)\{ const at=\$\("#desyard"\); if\(at\) at\.innerHTML=SOLVED&&SOLVED\.plan&&SOLVED\.plan\.ok&&typeof pvYardHint==="function"\?pvYardHint\(SOLVED\.plan\):""; \}/); assert.match(html, /function forgetBones\(\)\{ BONE_LAST=null; const at=\$\("#desyard"\); if\(at\) at\.innerHTML=""; \}/);
  assert.match(html, /baseSel\.addEventListener\("change",\(\)=>\{ clearStartPrice\(\); forgetBones\(\);/); assert.match(html, /\n    showDesYard\(\);\n/); assert.match(html, /boneWas:SOLVED\.boneWas,/);
  assert.match(html, /solved\.boneWas=BONE_LAST&&BONE_LAST\.base===ctx\.base\?BONE_LAST\.memo:null; const memo=pvBoneMemo\(solved\.plan\); BONE_LAST=memo\?\{base:ctx\.base,memo\}:null;/);
  assert.match(css, /#desrow \.deshelp,#desyard\{flex-basis:100%/); assert.match(css, /#desyard:empty\{display:none\}/);
  assert.doesNotMatch(css, /#desrow[^{}]*\{[^}]*display:none/, 'the style sheet no longer hides the field until a 🦴 mod is picked'); assert.match(html, /function showDesRow\(\)\{ \$\("#desrow"\)\.style\.display=mode!=="ref"&&takesBones\(\)\?"":"none"; \}/);
  // (The plan names the field by its label: plan-view.js, PV_CHANCE_FIELD.)
  assert.ok(engineSource.includes('const PV_CHANCE_FIELD="🦴 Chance that one reveal offers a mod I want";'));
  const h = loadUI(), show = () => vm.runInContext('showDesRow(); $("#desrow").style.display', h.context), noBones = Object.keys(engine.BASES).find(id => !engine.BASES[id].mods.some(m => m.des));
  assert.equal(show(), ''); h.context.mode = 'ref'; assert.equal(show(), 'none'); h.context.mode = 'finish';
  if (noBones) { h.element('#base').value = noBones; assert.equal(show(), 'none'); h.element('#deschance').value = '40'; assert.equal(vm.runInContext('goalOptions(2,false).desChance', h.context), null); }
  h.element('#base').value = '2'; h.element('#deschance').value = '40'; assert.equal(vm.runInContext('goalOptions(2,false).desChance', h.context), 0.4); assert.equal(vm.runInContext('goalOptions(2,false).atLeast', h.context), null);
  // (A mod that only desecration gives counts as a pick once its chance is typed, as before; an ordinary one always did.)
  h.element('#atleast').value = '2'; assert.equal(vm.runInContext('goalOptions(2,false).atLeast', h.context), null); assert.equal(vm.runInContext('goalOptions(2,true).atLeast', h.context), 2); h.element('#deschance').value = ''; assert.equal(vm.runInContext('goalOptions(2,true).atLeast', h.context), null);
});

test('which bone the typed chance is for: a choice beside the field. It goes to the plan only with a chance, is saved with a craft, drops a plan that is being made, and a new base forgets it', () => {
  assert.match(html, /% <select id="desfor" aria-label="Which bone the chance is for"><option value="">for a Gnawed or Preserved bone<\/option><option value="ancient">for an Ancient bone<\/option><\/select> <span class="legend deshelp">/);
  assert.match(html, /e\.target\.matches\("[^"]*#deschance, #desfor, [^"]*"\)/); assert.match(html, /forgetBones\(\); \$\("#deschance"\)\.value=""; \$\("#desfor"\)\.value="";/);
  const h = loadUI(), opts = () => JSON.parse(JSON.stringify(vm.runInContext('goalOptions(2,false)', h.context))), saved = () => JSON.parse(JSON.stringify(h.UI.captureCraft()));
  h.element('#base').value = '2'; h.element('#deschance').value = '40'; assert.equal(opts().desChance, 0.4); assert.ok(!('desFor' in opts())); assert.ok(!('desFor' in saved()));
  h.element('#desfor').value = 'ancient'; assert.equal(opts().desFor, 'ancient'); assert.equal(saved().desFor, 'ancient'); assert.equal(saved().desChance, 40);
  // (No chance: the choice says nothing.)
  h.element('#deschance').value = ''; assert.ok(!('desFor' in opts())); assert.ok(!('desFor' in saved()));
  // (A saved craft brings it back; an older one, or one without a chance, means the default.)
  const craft = more => ({version: 2, bones: 'any', base: '2', mode: 'finish', rarity: 'rare', ilvl: 82, picks: [], ...more});
  h.UI.applyCraft(craft({desChance: 30, desFor: 'ancient'})); assert.deepEqual([h.element('#deschance').value, h.element('#desfor').value], ['30', 'ancient']);
  h.UI.applyCraft(craft({desChance: 30})); assert.deepEqual([h.element('#deschance').value, h.element('#desfor').value], ['30', '']);
  h.element('#desfor').value = 'ancient'; h.UI.applyCraft(craft({desFor: 'ancient'})); assert.deepEqual([h.element('#deschance').value, h.element('#desfor').value], ['', '']);
  h.UI.applyCraft(craft({desChance: 30, desFor: 'gnawed'})); assert.equal(h.element('#desfor').value, '');
});

test('saved crafts and craft codes from before a bone could give any wanted mod: a pick "through a bone" keeps its meaning, and the player is told once on load', () => {
  const AMULET = Object.keys(engine.BASES).find(id => engine.BASES[id].name === 'Amulet'), crit = byName(AMULET, '#% increased Critical Damage Bonus'), life = byName(AMULET, '+# to maximum Life');
  const told = /<p>This craft was saved by an older version of the planner\. There, “#% increased Critical Damage Bonus” was to come through a bone\. It still is: “🦴 keep the bone for this one” is ticked on it\. Untick it, and the plan may take any mod you want from the bone\.<\/p>/;
  // The Finish tab: "desecrated" on a mod that is on the item was a fact and is one; on a mod to add it was the choice.
  const old = {version: 2, base: AMULET, mode: 'finish', rarity: 'rare', ilvl: 81, desChance: 30, picks: [{id: '5057', role: 'keep', ti: 0, desecrated: true}, {id: '5058', role: 'junk', ti: 0}, {id: crit, role: 'add', ti: 0, desecrated: true}]};
  const h = loadUI(); assert.equal(h.UI.applyCraft(JSON.parse(JSON.stringify(old))), true);
  assert.deepEqual([h.row('5057').desecrated.checked, h.row('5057').bone.checked, h.row(crit).desecrated.checked, h.row(crit).bone.checked], [true, false, false, true]); assert.match(h.element('#importreview').innerHTML, told); assert.equal(h.element('#importreview').style.display, 'block');
  h.generate(); assert.equal(h.element('#warn').textContent, ''); assert.deepEqual(boneIds(h, h.calls[0]), [crit]); assert.equal(h.calls[0].start.mods.find(m => m.id === '5057').des, true);
  // Saved again it is a new craft: it loads the same and says nothing.
  const again = h.UI.captureCraft(); assert.equal(again.bones, 'any'); assert.deepEqual(JSON.parse(JSON.stringify(again.picks.map(p => [p.id, p.desecrated === true, p.bone === true]).sort())), [['5057', true, false], ['5058', false, false], [crit, false, true]]);
  const g = loadUI(); assert.equal(g.UI.applyCraft(JSON.parse(JSON.stringify(again))), true); assert.deepEqual([g.row('5057').desecrated.checked, g.row(crit).bone.checked], [true, true]); assert.doesNotMatch(g.element('#importreview').innerHTML, /older version/);
  // A wish list for a new item, as a craft code: the pick was "through a bone", and it still is. Two of them are both named.
  const wish = {version: 2, base: AMULET, mode: 'custom', ilvl: 82, desChance: 25, picks: [{id: crit, ti: 0, desecrated: true}, {id: life, ti: 0}]}, code = c => Buffer.from(unescape(encodeURIComponent(JSON.stringify(c))), 'binary').toString('base64');
  const w = loadUI(); w.element('#importbox').value = code(wish); w.element('#importbtn').click(); assert.equal(w.context.mode, 'custom'); assert.deepEqual([w.row(crit).bone.checked, w.row(life).bone.checked], [true, false]); assert.match(w.element('#importreview').innerHTML, told);
  assert.equal(w.calls.length, 1); assert.deepEqual(boneIds(w, w.calls[0]), [crit]); assert.equal(vm.runInContext('boneTold', w.context).includes('older version'), true);
  const both = loadUI(); both.UI.applyCraft({...wish, picks: wish.picks.map(p => ({...p, desecrated: true}))}); assert.match(both.element('#importreview').innerHTML, /There, “#% increased Critical Damage Bonus” and “\+# to maximum Life” were to come through a bone\. They still are: “🦴 keep the bone for this one” is ticked on them\./);
  // "Have it, want it better" in an older craft: the mod on the item is the desecrated one, and its better tier was to come through a bone.
  const up = loadUI(); up.UI.applyCraft({...old, picks: [{id: '5057', role: 'up', ti: 1, want: 0, desecrated: true}]}); assert.deepEqual([up.row('5057').desecrated.checked, up.row('5057').bone.checked], [true, true]);
  { const rows = up.UI.selectedFinish(); assert.deepEqual(JSON.parse(JSON.stringify(rows.map(r => [r.role, !!r.bone, r.tierIdx]))), [['junk', true, 1], ['add', true, 0]]); }
  // An older craft without such a pick says nothing, and neither does one whose only "desecrated" pick is on the item.
  const plain = loadUI(); plain.UI.applyCraft({...old, picks: old.picks.slice(0, 2)}); assert.doesNotMatch(plain.element('#importreview').innerHTML, /older version/); assert.equal(vm.runInContext('boneTold', plain.context), '');
  // The line over the page says it too, with the loaded craft; and the page keeps the marker in what it saves.
  assert.ok(html.includes('+(told?" "+told:""),back,BRING_BACK);'));
  assert.match(html, /return \{version:2,bones:"any",base:baseSel\.value,/);
});

test('"Plan from this item": what is on the old item as a desecrated mod is a fact of that item and no choice; a mod that the bone was kept for still has it', () => {
  const AMULET = Object.keys(engine.BASES).find(id => engine.BASES[id].name === 'Amulet'), crit = byName(AMULET, '#% increased Critical Damage Bonus'), amulet = engine.BASES[AMULET];
  // The last plan was for the pasted amulet: the rarity suffix stays (desecrated, a fact), critical damage is to be added, with the bone kept for it.
  const h = loadUI(); h.paste(REAL.amulet, 'Amulet', 'finish'); h.tag('5058', 'junk'); h.tag('5037', 'junk'); h.tag(crit, 'add', 0); h.row(crit).bone.checked = true; h.UI.planned(h.UI.captureCraft());
  // The item along the way has the rarity suffix from an orb (not desecrated) and no critical damage yet.
  const along = itemText(amulet, {rarity: 'rare', mods: [engine.sMod(engine.flatten(amulet.mods.find(m => m.id === '5057'), 0), 0)]}, 81); h.UI.askFinish(along);
  assert.deepEqual([h.row('5057').role.value, h.row('5057').desecrated.checked, h.row('5057').bone.checked], ['keep', false, false], 'the suffix on this item is no desecrated one, and nothing asks for it through a bone');
  assert.deepEqual([h.row(crit).role.value, h.row(crit).desecrated.checked, h.row(crit).bone.checked], ['add', false, true], 'the choice goes along');
  // Without the choice in the last plan nothing is ticked, whatever the old item's suffix was.
  const g = loadUI(); g.paste(REAL.amulet, 'Amulet', 'finish'); g.tag('5058', 'junk'); g.tag('5037', 'junk'); g.tag(crit, 'add', 0); g.UI.planned(g.UI.captureCraft()); g.UI.askFinish(along);
  assert.deepEqual([g.row('5057').role.value, g.row('5057').bone.checked, g.row(crit).role.value, g.row(crit).bone.checked], ['keep', false, 'add', false]);
  assert.match(html, /bone:p\.bone===true&&\(goal\.mode!=="finish"\|\|p\.role==="add"\|\|p\.role==="up"\),/);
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

// ---------- a value in place of a tier ("96 or more", craft-engine.js: wantValue) ----------
const {MARKETS} = require('./support/markets.cjs'), {setPrices} = require('./support/fixed-prices.cjs');
const FLESH = 'Flesh Catalyst', BREACH_ESSENCE = 'Essence of the Breach', LIFE = '+# to maximum Life', RING1 = '1';
const SHIFT = Number(process.env.POE2_CHECK_SEED || 0) * 1000003, near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps * Math.max(1, Math.abs(a), Math.abs(b));
const inPage = (h, code) => vm.runInContext(code, h.context);
// The live-like market of the solver's tests on the page, with a price for a fresh base and whatever a test names.
function market(h, extra = {}, basePrice = 1) {
  const X = inPage(h, '({ORBS,OMENS,BONES,BONE_TIERS,BASES,AUGMENT_RUNES,MARK_TOOLS,CATALYSTS,CLIENT_FACTS,PRICES})'); setPrices(X, MARKETS.LIVE_LIKE);
  for (const [n, p] of Object.entries(extra)) { X.PRICES.byName[n] = p; X.PRICES.meta[n] = {source: 'manual', ts: 0}; }
  X.PRICES.basePrice = basePrice;
}
// A new ring on the Custom tab: mods by name with [tier] or {min: what is typed}; extra mods may stay. Returns the page after Generate.
function valueRing(picks, {kind = '', prices = {[FLESH]: 0.05}, level = '82', base = RING1, before} = {}) {
  const h = loadUI(); h.element('#base').value = base; h.context.setMode('custom'); h.element('#basekind').value = kind; h.element('#ilvl').value = level; h.element('#leftovers').checked = true; market(h, prices);
  for (const [name, how] of Object.entries(picks)) { const row = h.row(typeof name === 'string' && engine.BASES[base].mods.some(m => m.id === name) ? name : byName(base, name)); row.pick.checked = true; if (how.min != null) row.min.value = how.min; else row.tier.value = String(how.tier); }
  if (before) before(h);
  h.generate(); return {h, warn: h.element('#warn').textContent, C: h.calls[0]};
}
const solved = (h, C) => { const plan = inPage(h, 'solvePlan')(C, {maxMs: 0}); assert.ok(plan.ok, JSON.stringify([plan.reason, plan.detail])); return plan; };
const playedOut = (h, C, plan, seed) => { const sim = inPage(h, 'solverSimulate')(C, plan.solution, 600, SHIFT + seed, {maxMs: 60000});
  assert.ok(sim.allFinished, JSON.stringify(sim.reasons)); assert.ok(Math.abs(sim.mean - plan.expected) <= 4 * sim.standardError + 1e-9, `played out ${sim.mean} +- ${sim.standardError}, the plan says ${plan.expected}`); return sim; };

test('a value typed next to a mod on a new ring: the plan is for that value with quality, and costs what the tier costs plus the catalysts', () => {
  // Life on a ring: T1 starts at 120, T2 at 100, T3 at 80. "135 or more" is no tier's lowest roll; 120 x 1.2 = 144 is, so the plan is T1 and twenty catalysts.
  const life = engine.BASES[RING1].mods.find(m => m.name === LIFE); assert.deepEqual([0, 1, 2].map(k => engine.tierFloor(life, k)), [120, 100, 80]);
  const high = valueRing({[LIFE]: {min: '135'}}); assert.equal(high.warn, ''); assert.equal(high.h.calls.length, 1);
  const t = high.C.targets[0]; assert.deepEqual([t.name, t.minValue, t.tierIdx, t.valueNeedsQuality], ['+135 or more to maximum Life', 135, 0, true]);
  const plan = solved(high.h, high.C); assert.deepEqual(JSON.parse(JSON.stringify(plan.quality)), {tag: 'life', tool: FLESH, percent: 20, count: 20, used: true});
  const tier1 = valueRing({[LIFE]: {tier: 0}}), byTier = solved(tier1.h, tier1.C); assert.equal(tier1.C.targets[0].minValue, undefined); assert.equal(byTier.quality, null);
  assert.ok(near(plan.expected, byTier.expected + 20 * 0.05), `${plan.expected} against ${byTier.expected} + 1`);
  assert.ok(near(playedOut(high.h, high.C, plan, 31).counts['cat:' + FLESH], 20));
  // The tested recipes know no catalysts: they would stop at T1 without the value. They give none, and say why.
  const old = inPage(high.h, 'autoSimulate')(high.C, {screenMs: 50, finalMs: 50}); assert.deepEqual([old.best, old.bestConditional, old.tried], [null, null, 0]); assert.match(old.reason, /know no catalysts/);
  // "96 or more": T2 has it by itself, T3 (80 x 1.2 = 96) with the catalysts. The plan is never dearer than T2 by tier, or than T3 by tier with
  // the catalysts on every item, and never cheaper than T3 by tier.
  const low = valueRing({[LIFE]: {min: '96'}}), p96 = solved(low.h, low.C), cost = k => { const x = valueRing({[LIFE]: {tier: k}}); return solved(x.h, x.C).expected; }, t2 = cost(1), t3 = cost(2);
  assert.deepEqual([low.C.targets[0].tierIdx, !!low.C.targets[0].valueNeedsQuality], [1, false]);
  assert.ok(p96.expected <= Math.min(t2, t3 + 1) + 1e-6 && p96.expected >= t3 - 1e-6, `${p96.expected} against T2 ${t2} and T3 ${t3}`); playedOut(low.h, low.C, p96, 32);
  assert.ok(inPage(low.h, 'autoSimulate')(low.C, {screenMs: 50, finalMs: 50}).reason === undefined, 'a value that a tier has by itself is the recipes\' to try');
  // Nothing typed: the tier decides, as before. With a tier chosen too, the value decides.
  const none = valueRing({[LIFE]: {tier: 4}}, {before: h => { h.row(life.id).min.value = '   '; }}); assert.deepEqual([none.C.targets[0].tierIdx, none.C.targets[0].minValue], [4, undefined]);
  const both = valueRing({[LIFE]: {tier: 7}}, {before: h => { h.row(life.id).min.value = '+101'; }}); assert.deepEqual([both.C.targets[0].tierIdx, both.C.targets[0].minValue], [0, 101]);
  // The Perfect tab has no such field.
  const perfect = loadUI(); perfect.element('#base').value = RING1; perfect.context.setMode('perfect'); perfect.row(life.id).pick.checked = true; perfect.row(life.id).min.value = '135'; perfect.generate(); assert.equal(perfect.calls[0].targets[0].minValue, undefined);
});

test('a value on a Breach Ring with Essence of the Breach picked: the plan counts on 60% quality, also where nothing is marked a must', () => {
  const ring = engine.BASES[RING1], max = ring.mods.find(m => (m.groups || []).includes('LocalMaximumQuality')), prices = {[FLESH]: 0.05, [BREACH_ESSENCE]: 30};
  // 100 x 1.6 = 160: the second tier with sixty catalysts. By hand: what "T2 Life and the essence's mod" costs, and 60 x 0.05.
  const got = valueRing({[LIFE]: {min: '160'}, [max.id]: {tier: 0}}, {kind: 'Breach Ring', prices}); assert.equal(got.warn, ''); assert.equal(got.C.baseType, 'Breach Ring');
  assert.ok(got.C.targets.every(t => t.must === undefined)); assert.equal(inPage(got.h, 'craftQuality')(got.C).percent, 60);
  const plan = solved(got.h, got.C), byTier = valueRing({[LIFE]: {tier: 1}, [max.id]: {tier: 0}}, {kind: 'Breach Ring', prices}), tier2 = solved(byTier.h, byTier.C).expected;
  assert.deepEqual(JSON.parse(JSON.stringify(plan.quality)), {tag: 'life', tool: FLESH, percent: 60, count: 60, used: true}); assert.ok(near(plan.expected, tier2 + 60 * 0.05), `${plan.expected} against ${tier2} + 3`);
  assert.ok(near(playedOut(got.h, got.C, plan, 33).counts['cat:' + FLESH], 60));
  // 120 x 1.6 = 192 is the most. One more, and the page says so before any search, with that number.
  const most = valueRing({[LIFE]: {min: '192'}, [max.id]: {tier: 0}}, {kind: 'Breach Ring', prices}); assert.equal(most.warn, ''); assert.equal(solved(most.h, most.C).quality.percent, 60);
  const over = valueRing({[LIFE]: {min: '193'}, [max.id]: {tier: 0}}, {kind: 'Breach Ring', prices}); assert.equal(over.h.calls.length, 0);
  assert.equal(over.warn, '“+193 or more to maximum Life” is out of reach here. No plan can promise more than “+192 to maximum Life”: that is T1 (+120–139 to maximum Life) at its lowest roll, with 60% quality from Flesh Catalysts. A roll can come out higher, but a plan can\'t count on that.');
  // Without the essence's mod a Breach Ring takes 40% (168), a plain ring 20% (144); with it a plain ring 40%. With "I need 1 of 2" the essence's mod
  // does not have to be on the item, so it is not counted on.
  const mostOf = (kind, more = {}, before) => /No plan can promise more than “\+(\d+) to maximum Life”.*with (\d+)% quality/.exec(valueRing({[LIFE]: {min: '999'}, ...more}, {kind, prices, before}).warn).slice(1).map(Number);
  assert.deepEqual([mostOf('Breach Ring'), mostOf(''), mostOf('', {[max.id]: {tier: 0}}), mostOf('Refined Breach Ring'), mostOf('Refined Breach Ring', {[max.id]: {tier: 0}})], [[168, 40], [144, 20], [168, 40], [174, 45], [198, 65]]);
  assert.deepEqual(mostOf('Breach Ring', {[max.id]: {tier: 0}}, h => { h.element('#atleast').value = '1'; }), [168, 40]);
});

test('the most a plan can promise is where the search itself draws the line: at that value there is a plan, one above there is none', () => {
  const ring = engine.BASES[RING1], life = ring.mods.find(m => m.name === LIFE);
  for (const [level, essences] of [['82', true], ['30', false], ['30', true], ['12', false]]) {
    const before = h => { h.element('#esslevel').checked = essences; }, over = valueRing({[LIFE]: {min: '5000'}}, {level, before}), said = /No plan can promise more than “\+(\d+) to maximum Life”: that is (T\d) /.exec(over.warn);
    assert.ok(said, over.warn); assert.equal(over.h.calls.length, 0); const most = +said[1];
    const at = valueRing({[LIFE]: {min: String(most)}}, {level, before}); assert.equal(at.warn, '', `${level}: ${most}`);
    // (At the limit the search does not refuse the craft. Where the tier is one that only an Upgrading Forgemark reaches, it may still find no plan from a fresh base, and says that.)
    const there = inPage(at.h, 'solvePlan')(at.C, {maxMs: 0}); assert.ok(there.ok || there.reason === 'no-certain-plan', JSON.stringify([level, there.reason, there.detail])); if (level === '82' || essences) assert.ok(there.ok);
    const above = valueRing({[LIFE]: {min: String(most + 1)}}, {level, before}); assert.match(above.warn, new RegExp(`No plan can promise more than “\\+${most} to maximum Life”`)); assert.equal(above.h.calls.length, 0);
    // The search's own answer for one above, asked without the page's check.
    const C = Object.assign({}, at.C, {targets: [inPage(at.h, 'wantValue')(life, most + 1)], qualityPlan: undefined, menu: undefined}), no = inPage(at.h, 'solvePlan')(C, {maxMs: 0});
    assert.equal(no.ok, false, `${level}: ${most + 1} has a plan`); assert.equal(no.reason, 'impossible-goal');
    if (level === '82') assert.equal(most, 144);
    // (Below the level of a better tier the answer names it.)
    if (level !== '82') assert.match(over.warn, new RegExp(` T\\d needs item level \\d+\\.`));
  }
  // No catalysts on a belt, and none for a mod of no catalyst's kind.
  const BELT = Object.keys(engine.BASES).find(k => engine.BASES[k].name === 'Belt'), beltLife = engine.BASES[BELT].mods.find(m => m.name === LIFE && !m.des), top = engine.tierFloor(beltLife, 0);
  const belt = valueRing({[LIFE]: {min: String(top + 1)}}, {base: BELT}); assert.equal(belt.h.calls.length, 0);
  assert.equal(belt.warn, `“+${top + 1} or more to maximum Life” is out of reach here. No plan can promise more than “+${top} to maximum Life”: that is T1 (${beltLife.tiers[0].val}) at its lowest roll. Catalysts only work on rings and amulets. A roll can come out higher, but a plan can't count on that.`);
  assert.equal(valueRing({[LIFE]: {min: String(top)}}, {base: BELT}).warn, '');
  const kinds = Object.keys(inPage(loadUI(), 'CATALYSTS')), plainMod = ring.mods.find(m => engine.valueAskable(m) && !m.essOnly && !m.tags.some(g => kinds.includes(g)));
  if (plainMod) { const f = engine.tierFloor(plainMod, 0), no = valueRing({[plainMod.id]: {min: String(f + 1)}}); assert.match(no.warn, / at its lowest roll\. No catalyst makes this mod larger\. /); assert.equal(valueRing({[plainMod.id]: {min: String(f)}}).warn, ''); }
});

test('a value that is typed wrongly never makes a plan: the page says what to type', () => {
  const life = byName(RING1, LIFE);
  for (const bad of ['abc', '-5', '1.5', '0', '1e3', '96 or more', '12,5', '００９６', '9999999999999'])
    { const got = valueRing({[LIFE]: {min: bad}}); assert.equal(got.h.calls.length, 0, bad); assert.equal(got.warn, '“+# to maximum Life”: type the value as a whole number above 0, like 100. Or clear it to go by the tier.', bad); }
  // Far too large: no plan, and the most that one can promise.
  const huge = valueRing({[LIFE]: {min: '999999999999'}}); assert.equal(huge.h.calls.length, 0); assert.match(huge.warn, /^“\+999999999999 or more to maximum Life” is out of reach here\. No plan can promise more than “\+144 to maximum Life”/);
  // Two values that each need another catalyst: an item takes one kind of quality, so both can't be had, and the page says that.
  const mana = engine.BASES[RING1].mods.find(m => m.name === '+# to maximum Mana' && !m.des), manaTop = engine.tierFloor(mana, 0); assert.ok(mana.tags.includes('mana') && !mana.tags.includes('life'));
  const two = valueRing({[LIFE]: {min: '135'}, '+# to maximum Mana': {min: String(manaTop + 1)}}, {prices: {[FLESH]: 0.05, 'Neural Catalyst': 0.05}}); assert.equal(two.h.calls.length, 0);
  assert.equal(two.warn, 'Your values can\'t all be had on one item: an item takes one kind of catalyst, and it makes only the mods of its own kind larger. Lower one of the values.');
  assert.equal(valueRing({[LIFE]: {min: '135'}, '+# to maximum Mana': {min: String(manaTop)}}, {prices: {[FLESH]: 0.05, 'Neural Catalyst': 0.05}}).warn, '');
  // Through a bone the planner can't ask for a value.
  const bone = valueRing({[LIFE]: {min: '96'}}, {before: h => { h.row(life).bone.checked = true; }}); assert.equal(bone.h.calls.length, 0); assert.match(bone.warn, /the bone can't be kept for a mod that is asked for by value, because which tier a reveal gives is not known\. Clear the value and pick a tier, or untick the 🦴 box\./);
  // A field that does not count says nothing: the mod is not picked.
  const off = valueRing({'+#% to Cold Resistance': {tier: 5}}, {before: h => { h.row(life).min.value = 'abc'; }}); assert.equal(off.warn, ''); assert.equal(off.C.targets.length, 1);
  // What is under the field while typing.
  const hint = (base, name, v) => inPage(off.h, 'valueHint')(engine.BASES[base], engine.BASES[base].mods.find(m => m.name === name && !m.des), v), BELT = Object.keys(engine.BASES).find(k => engine.BASES[k].name === 'Belt');
  assert.deepEqual([hint(RING1, LIFE, null), hint(RING1, LIFE, NaN), hint(RING1, LIFE, 96), hint(RING1, LIFE, 135), hint(RING1, LIFE, 5), hint(BELT, LIFE, 96), hint(BELT, LIFE, 5000)],
    ['', 'Type a whole number above 0.', 'T2 or better, or a worse tier with catalysts.', 'No tier has that alone: only catalysts can get there.', 'T8 or better.', `${engine.wantValue(engine.BASES[BELT].mods.find(m => m.name === LIFE && !m.des), 96).tierLabel} or better.`, 'No tier starts that high.']);
  // Only mods with one whole number per tier have the field.
  const all = Object.values(engine.BASES).flatMap(b => b.mods); assert.ok(all.filter(engine.valueAskable).length > 1500);
  for (const m of all) if (engine.valueAskable(m)) { const f = m.tiers.map((t, k) => engine.tierFloor(m, k)); assert.ok(!m.des && !m.blood && !m.tree && f.every((x, k) => Number.isInteger(x) && x > 0 && (!k || x <= f[k - 1])), m.name); }
  assert.equal(engine.valueAskable(all.find(m => m.name === '# Life Regeneration per second' && !m.des)), false); assert.equal(engine.valueAskable(all.find(m => m.des)), false);
});

test('Finish My Item with a value: a mod to add, and one that is there and is to get better; catalysts alone where they do', () => {
  const life = byName(RING1, LIFE), mana = byName(RING1, '+# to maximum Mana');
  const finish = (have, min, role = 'up') => { const h = loadUI(); h.element('#base').value = RING1; h.context.setMode('finish'); h.element('#leftovers').checked = true; market(h, {[FLESH]: 0.05}); h.element('#startprice').value = '50';
    if (role === 'up') h.tag(life, 'up', have); else { h.tag(life, 'add', 0); h.tag(mana, 'junk', 8); } h.row(life).min.value = min; h.generate(); return {h, warn: h.element('#warn').textContent, C: h.calls[0]}; };
  // T3 on the item (80 to 99) and "96 or more": twenty catalysts are the whole plan. 20 x 0.05 = 1.
  const three = finish(2, '96'); assert.equal(three.warn, ''); assert.equal(three.C.start.mods.find(m => m.id === life).ti, 2); assert.deepEqual([three.C.targets[0].minValue, three.C.targets[0].role], [96, 'add']);
  const p3 = solved(three.h, three.C); assert.ok(near(p3.expected, 1), String(p3.expected)); assert.ok(near(p3.expectedCounts[FLESH], 20)); playedOut(three.h, three.C, p3, 34);
  // T1 on the item and "135 or more": the same.
  const one = finish(0, '135'), p1 = solved(one.h, one.C); assert.equal(one.warn, ''); assert.ok(near(p1.expected, 1), String(p1.expected));
  // T2 on the item has 100 at its lowest roll: "96 or more" is there already, and the page says so.
  const two = finish(1, '96'); assert.equal(two.h.calls.length, 0); assert.match(two.warn, /the tier on your item already has the value you typed\. Ask for more, or tag it “keep”\./);
  // Out of reach on a found item too.
  assert.match(finish(2, '145').warn, /No plan can promise more than “\+144 to maximum Life”/);
  // The tier of the mod that is there is still asked for.
  const open = finish(-1, '135'); assert.equal(open.h.calls.length, 0); assert.match(open.warn, /Choose an actual tier/);
  // A mod to add by value, on an item with a Mana to remove.
  const add = finish(null, '135', 'add'); assert.equal(add.warn, ''); assert.deepEqual([add.C.targets[0].minValue, add.C.targets[0].valueNeedsQuality], [135, true]); assert.equal(solved(add.h, add.C).quality.used, true);
  assert.equal(finish(null, 'x', 'add').h.calls.length, 0);
  // On a mod that is kept or removed the field does not count.
  const kept = loadUI(); kept.element('#base').value = RING1; kept.context.setMode('finish'); kept.tag(life, 'keep', 3); kept.tag(mana, 'junk', 8); kept.row(life).min.value = 'abc'; kept.generate(); assert.equal(kept.element('#warn').textContent, ''); assert.equal(kept.calls[0].targets.find(t => t.id === life).minValue, undefined);
});

test('saved crafts and craft codes keep a value; older ones load as they were; a saved value that is no number is said, not planned', () => {
  const life = byName(RING1, LIFE), cold = byName(RING1, '+#% to Cold Resistance');
  const made = valueRing({[LIFE]: {min: '135'}, '+#% to Cold Resistance': {tier: 5}}), saved = made.h.UI.captureCraft();
  // (ti: the tier a planner that knows no values takes: the best one here, the worst one that has the value where a tier has it.)
  assert.deepEqual(Array.from(saved.picks, p => `${p.id} ${p.ti} ${p.min}`).sort(), [`${life} 0 135`, `${cold} 5 undefined`].sort());
  { const low = valueRing({[LIFE]: {min: '96'}}); assert.deepEqual(Array.from(low.h.UI.captureCraft().picks, p => `${p.ti} ${p.min}`), ['1 96']); }
  made.h.shareReload(); assert.equal(made.h.row(life).min.value, '135'); assert.equal(made.h.calls.length, 2);
  assert.deepEqual(made.h.calls[1].targets.map(t => [t.id, t.tierIdx, t.minValue]), made.h.calls[0].targets.map(t => [t.id, t.tierIdx, t.minValue]));
  // In another page, from the saved object.
  const again = loadUI(); market(again, {[FLESH]: 0.05}); assert.equal(again.UI.applyCraft(JSON.parse(JSON.stringify(saved))), true); assert.deepEqual([again.row(life).min.value, again.row(cold).min.value, again.row(life).byValue], ['135', '', true]);
  assert.equal(again.row(life).hint.textContent, 'No tier has that alone: only catalysts can get there.');
  // An older craft has no value: the tier it names is the wish.
  const old = loadUI(); assert.equal(old.UI.applyCraft({version: 2, base: RING1, mode: 'custom', ilvl: 82, picks: [{id: life, ti: 2}]}), true); assert.deepEqual([old.row(life).min.value, old.row(life).tier.value], ['', '2']);
  old.generate(); assert.deepEqual([old.calls[0].targets[0].tierIdx, old.calls[0].targets[0].minValue], [2, undefined]);
  // A code with something else for a value: it is shown as it is, and Generate says so.
  for (const min of ['abc', -5, 1.5, 0, '1e9']) { const w = loadUI(); assert.equal(w.UI.applyCraft({version: 2, base: RING1, mode: 'custom', ilvl: 82, picks: [{id: life, ti: 2, min}]}), true); assert.equal(w.row(life).min.value, String(min));
    w.generate(); assert.equal(w.calls.length, 0, String(min)); assert.match(w.element('#warn').textContent, /type the value as a whole number above 0/); }
  for (const min of [{}, [96], true]) { const w = loadUI(); w.UI.applyCraft({version: 2, base: RING1, mode: 'custom', ilvl: 82, picks: [{id: life, ti: 2, min}]}); w.generate(); assert.equal(w.calls.length, 0); assert.match(w.element('#warn').textContent, /Say which mod each line below is/); }
  // A value saved for a mod that has no such field: the line is there to settle, and nothing is planned from a guess.
  const BODY = Object.keys(engine.BASES).find(k => engine.BASES[k].mods.some(m => m.name === '# Life Regeneration per second' && !m.des)), regen = byName(BODY, '# Life Regeneration per second');
  const odd = loadUI(); odd.UI.applyCraft({version: 2, base: BODY, mode: 'custom', ilvl: 82, picks: [{id: regen, ti: 2, min: 9}]}); assert.match(odd.UI.state().importIssues.map(x => x.line).join(), /The saved value for # Life Regeneration per second can't be used here/); odd.generate(); assert.equal(odd.calls.length, 0);
  // Have it, want it better: the tier that is there, and the value.
  const f = loadUI(); f.element('#base').value = RING1; f.context.setMode('finish'); f.tag(life, 'up', 2); f.row(life).min.value = '135'; const pick = f.UI.captureCraft().picks[0]; assert.deepEqual([pick.role, pick.ti, pick.want, pick.min], ['up', 2, 0, 135]);
  f.shareReload(); assert.deepEqual([f.row(life).role.value, f.row(life).tier.value, f.row(life).min.value], ['up', '2', '135']); assert.equal(f.calls[0].targets[0].minValue, 135);
  // A field that does not count is not saved.
  const k = loadUI(); k.element('#base').value = RING1; k.context.setMode('finish'); k.tag(life, 'keep', 2); k.row(life).min.value = '135'; assert.equal(k.UI.captureCraft().picks[0].min, undefined);
});

test('"Plan from this item" with a value in the last plan: the value goes along, and a mod that has it at its lowest roll stays', () => {
  const life = byName(RING1, LIFE), cold = byName(RING1, '+#% to Cold Resistance'), mana = byName(RING1, '+# to maximum Mana');
  const item = (...mods) => itemText(engine.BASES[RING1], {rarity: 'rare', runes: [], mods: mods.map(([id, ti]) => ({id, type: engine.BASES[RING1].mods.find(m => m.id === id).type, ti}))}, 82, prng(1));
  const from = (min, ...mods) => { const h = loadUI(); market(h, {[FLESH]: 0.05}); h.UI.applyCraft({version: 2, base: RING1, mode: 'custom', ilvl: 82, leftovers: true, picks: [{id: life, ti: 0, min}, {id: cold, ti: 5}]}); h.UI.planned(JSON.parse(JSON.stringify(h.UI.captureCraft()))); h.UI.askFinish(item(...mods)); return h; };
  const state = h => [h.row(life).role.value, h.row(life).tier.value, h.row(life).min.value];
  // Not on the item: to add, by the value. On it at T3: to get better, by the value. At T2, which starts at 100: it stays.
  assert.deepEqual(state(from(96, [cold, 5], [mana, 4])).filter((x, i) => i !== 1), ['add', '96']);
  const worse = from(96, [life, 2], [cold, 5]); assert.deepEqual(state(worse), ['up', '2', '96']); assert.equal(worse.row(life).up.value, '1');
  assert.deepEqual(state(from(96, [life, 1], [cold, 5])), ['keep', '1', '']);
  // A value that only quality makes: even T1 is to get better, and the plan is the catalysts.
  const top = from(135, [life, 0], [cold, 5]); assert.deepEqual(state(top), ['up', '0', '135']); top.element('#startprice').value = '50'; top.generate(); assert.equal(top.element('#warn').textContent, '');
  const plan = solved(top, top.calls[0]); assert.ok(near(plan.expected, 1), String(plan.expected));
});

test('an item that the game calls Unmodifiable is not planned from, and a text far too long to be an item or a craft code is not read', () => {
  const h = loadUI(); h.import(['+135 to maximum Life', '+32 to Dexterity', '--------', 'Unmodifiable']); addTarget(h);
  assert.equal(h.UI.state().importMeta.unmodifiable, true); assert.match(h.element('#importreview').innerHTML, /Unmodifiable/);
  h.generate(); assert.equal(h.calls.length, 0); assert.equal(h.element('#warn').textContent, 'This item is unmodifiable: the game lets no currency change it, so there is nothing to plan.');
  h.shareReload(); assert.equal(h.calls.length, 0); assert.equal(h.UI.state().importMeta.unmodifiable, true); assert.match(h.element('#warn').textContent, /^This item is unmodifiable/);
  // The same item without the line is planned, and says nothing of it.
  const free = loadUI(); free.import(['+135 to maximum Life', '+32 to Dexterity']); addTarget(free); free.generate(); assert.equal(free.calls.length, 1); assert.equal('unmodifiable' in free.UI.state().importMeta, false);
  // Too long: 20,000 characters is the most that is read. Nothing of the page changes.
  const long = loadUI(), text = ['Rarity: Rare', 'Test Name', 'Stellar Amulet', '--------', 'Item Level: 82', '--------', '+135 to maximum Life'].join('\n');
  long.element('#pasteitem').value = text + '\n' + 'x'.repeat(20001 - text.length); long.element('#pasteimport').click();
  assert.equal(long.element('#pastemsg').textContent, 'That text is too long to be one item. Copy one item in the game (Ctrl+C) and paste it again.'); assert.equal(long.UI.state().importRead.length, 0); assert.equal(long.UI.state().importMeta.source, undefined);
  const read = vm.runInContext('readItem', long.context), tooLong = vm.runInContext('readTooLong', long.context);
  assert.deepEqual([tooLong('x'.repeat(20000)), tooLong('x'.repeat(20001)), tooLong(null)], [false, true, false]); const none = read(text + '\n' + 'x'.repeat(20001)); assert.deepEqual([none.tooLong, none.mods.length, none.rarity], [true, 0, null]);
  assert.equal(read(text).tooLong, undefined); assert.equal(read(text).mods.length, 1);
  long.element('#importbox').value = 'A'.repeat(200001); long.element('#importbtn').click(); assert.equal(long.element('#warn').textContent, 'That text is too long to be a craft code. Copy the code again and paste only that.'); assert.equal(long.calls.length, 0);
});

test('a saved craft with a mod that a patch has made another one: it loads, says so, and does not take the new one by itself', () => {
  const h = loadUI(), {BASES} = engine, bowId = Object.keys(BASES).find(k => BASES[k].name === 'Bow'), mods = BASES[bowId].mods, alloy = mods.find(m => (m.changed || [])[0] === '7062'), other = mods.find(m => !m.des && !m.essOnly && !m.blood && m.type === 'suffix');
  assert.equal(h.UI.applyCraft({version: 2, base: bowId, mode: 'custom', ilvl: 82, picks: [{id: '7062', ti: 0}, {id: other.id, ti: 1}]}), true); const issues = JSON.parse(JSON.stringify(h.UI.state().importIssues));
  assert.equal(issues.length, 1); assert.match(issues[0].line, /5–8% increased Attack Speed.*Celestial Alloy now gives .*Critical Hit Chance/); assert.deepEqual(issues[0].candidates, [alloy.id]); assert.equal(issues[0].resolution, null);
  assert.deepEqual(JSON.parse(JSON.stringify(h.UI.captureCraft())).picks.map(p => p.id), [other.id]);
});

// A text without the lines in braces, as a trade site or an old copy has it.
const BARE_WARNING = "⚠ This text doesn't say which mod each line is. It can't show a number that two mods make together, a mod whose lines are not next to each other, or a line that comes from the base or a rune. Check the picks, or point at the item in the game, press Ctrl+C and paste again.";
const maceText = (lines, rarity = 'Rare', level = 80) => `Item Class: One Hand Maces\nRarity: ${rarity}\nSkull Roar\nMarauding Mace\n--------\nRequires: Level 77, 212 Str\n--------\nItem Level: ${level}\n--------\n${lines.join('\n')}`;
const pickedOn = h => { const b = engine.BASES[h.element('#base').value]; return JSON.parse(JSON.stringify(h.UI.captureCraft())).picks.map(p => { const m = b.mods.find(x => x.id === p.id); return m.tiers[p.ti] ? m.tiers[p.ti].val : `${m.name}: tier open`; }).sort(); };
const EMPEROR = '65–74% increased Physical Damage, +150–174 to Accuracy Rating', CELEBRATION = '26–28% increased Attack Speed', TWO = ['71% increased Physical Damage', '+166 to Accuracy Rating'];

test('an item text without the lines in braces: two lines that can be one mod or two are asked about, and what the player says is what is on the item', () => {
  const told = loadUI(); told.paste(maceText(['{ Prefix Modifier "Emperor\'s" (Tier: 7) — Damage, Physical, Attack }', '71(65-74)% increased Physical Damage', '+166(150-174) to Accuracy Rating', '{ Suffix Modifier "of Celebration" (Tier: 8) — Attack, Speed }', '28(26-28)% increased Attack Speed']), 'One Hand Mace', 'finish');
  assert.deepEqual(pickedOn(told), [CELEBRATION, EMPEROR].sort()); assert.match(told.element('#pastemsg').textContent, /^Read 2 mods, set to “keep”\. They are first in the list\. Set the ones you don't want to “remove”, and pick what to add\.$/);
  const ask = () => { const h = loadUI(); h.paste(maceText([...TWO, '28% increased Attack Speed']), 'One Hand Mace', 'finish'); return h; };
  const h = ask(), [issue] = h.UI.state().importIssues, labels = () => [...h.element('#importreview').innerHTML.matchAll(/<option value="read:\d+">([^<]*)</g)].map(x => x[1]);
  assert.deepEqual(pickedOn(h), [CELEBRATION], 'nothing is taken before the answer'); assert.equal(h.UI.state().importIssues.length, 1); assert.deepEqual(labels(), ['Two separate mods', 'One mod with both lines']); assert.ok(h.element('#pastemsg').textContent.endsWith(BARE_WARNING));
  h.generate(); assert.match(h.element('#warn').textContent, /^Say which mod each line below is before Generate/);
  // The open question outlives a saved craft, and so does the answer.
  h.shareReload(); assert.equal(h.UI.state().importIssues.length, 1); assert.deepEqual(labels(), ['Two separate mods', 'One mod with both lines']); assert.equal(h.UI.resolveImportIssue(0, 'read:7'), false); assert.equal(h.UI.resolveImportIssue(0, 'ignore'), false);
  assert.equal(h.UI.resolveImportIssue(0, 'read:1'), true); assert.deepEqual(pickedOn(h), [CELEBRATION, EMPEROR].sort()); assert.match(h.element('#importreview').innerHTML, /read as one mod with both lines/); assert.equal(h.UI.resolveImportIssue(0, 'read:0'), false, 'answered once');
  h.shareReload(); assert.deepEqual(pickedOn(h), [CELEBRATION, EMPEROR].sort()); assert.equal(h.UI.state().importIssues[0].resolution, 'read:1');
  const two = ask(); assert.equal(two.UI.resolveImportIssue(issue.key, 'read:0'), true); assert.equal(pickedOn(two).length, 3); assert.ok(pickedOn(two).every(v => v !== EMPEROR));
});

test('an item text without the lines in braces: where only one way to read two lines fits the item it is taken, and said', () => {
  const only = (lines, rarity, level) => { const h = loadUI(); h.paste(maceText(lines, rarity, level), 'One Hand Mace', 'finish'); assert.deepEqual(JSON.parse(JSON.stringify(h.UI.state().importIssues)), []); return h; }, says = 'was read as one mod with both lines, the only way that fits this item.';
  // A Magic item has one prefix.
  const magic = only(TWO, 'Magic'); assert.deepEqual(pickedOn(magic), [EMPEROR]); assert.ok(magic.element('#pastemsg').textContent.includes(`“${TWO.join(' / ')}” ${says}`));
  // A Rare item with two other prefixes has room for one.
  const full = only([...TWO, 'Adds 30 to 50 Physical Damage', 'Adds 60 to 90 Fire Damage'].slice(0, 4)); assert.ok(pickedOn(full).includes(EMPEROR));
  // Two lines that no tier of one mod has together are two mods, and nothing is asked.
  const apart = loadUI(); apart.paste(maceText(['71% increased Physical Damage', '+20 to Accuracy Rating']), 'One Hand Mace', 'finish'); assert.equal(apart.UI.state().importIssues.length, 0); assert.equal(pickedOn(apart).length, 2);
});

test('an item text without the lines in braces: what it can\'t show is said, and is not made out to be known', () => {
  const read = lines => { const h = loadUI(); h.paste(maceText(lines), 'One Hand Mace', 'finish'); assert.ok(h.element('#pastemsg').textContent.endsWith(BARE_WARNING), h.element('#pastemsg').textContent); return h; };
  read(['71% increased Physical Damage', '28% increased Attack Speed', '+166 to Accuracy Rating']);      // the lines of one mod, not next to each other
  read(['71% increased Physical Damage', '+5 to Strength (rune)', '+166 to Accuracy Rating']);      // a rune's line between them
  const sum = read(['211% increased Physical Damage', '+232 to Accuracy Rating']); assert.equal(sum.UI.state().importIssues.length, 0);      // 140 + 71 and 66 + 166, of three mods
  // An item that has nothing but an unrevealed mod needs no such words, and Finish My Item from the box under a plan says them too.
  const hidden = loadUI(); hidden.paste(maceText(['Desecrated Prefix']), 'One Hand Mace', 'finish'); assert.doesNotMatch(hidden.element('#pastemsg').textContent, /doesn't say which mod/);
  // A plan's goal has the mod already, as one to add: with the answer it is on the item, to keep or to get better.
  const h = loadUI(), base = Object.keys(engine.BASES).find(id => engine.BASES[id].name === 'One Hand Mace'), emperor = engine.BASES[base].mods.find(m => m.tiers.some(t => t.val === EMPEROR)), at = emperor.tiers.findIndex(t => t.val === EMPEROR);
  for (const [want, role] of [[at, 'keep'], [0, 'up']]) {
    h.UI.planned({version: 2, bones: 'any', base, mode: 'custom', picks: [{id: emperor.id, ti: want}], rarity: 'rare', ilvl: 80}); h.UI.askFinish(maceText(TWO)); assert.equal(h.row(emperor.id).role.value, 'add'); assert.ok(h.UI.state().importMeta.note.includes('This text doesn&#39;t say which mod each line is'));
    const i = h.UI.state().importIssues[0].options.findIndex(o => o.length === 1); assert.equal(h.UI.resolveImportIssue(0, `read:${i}`), true); assert.deepEqual([h.row(emperor.id).role.value, +h.row(emperor.id).tier.value], [role, at]); if (role === 'up') assert.equal(+h.row(emperor.id).up.value, 0);
  }
});

test('a share code with a question that has the wrong form is not taken as one', () => {
  const h = loadUI(), base = Object.keys(engine.BASES).find(id => engine.BASES[id].name === 'One Hand Mace');
  for (const options of [[], 'x', [[]], [[[1]]], [[['a', 'b', 'c', 'd']]]]) {
    assert.equal(h.UI.applyCraft({version: 2, bones: 'any', base, mode: 'finish', picks: [], ilvl: 80, rarity: 'rare', importState: {issues: [{line: 'x', options, resolution: 'read:0'}]}}), true);
    const [issue] = h.UI.state().importIssues; assert.equal(issue.options, undefined); assert.equal(issue.resolution, null);
  }
});

test('a jewel that is already made, pasted: the box says that the plan is for a new jewel with these mods, not from the pasted one', () => {
  const base = Object.values(engine.BASES).find(b => b.name === 'Sapphire'), m = base.mods.find(x => !x.des && !x.essOnly && x.type === 'prefix' && /^\d+–\d+% increased [A-Za-z ]+$/.test(x.tiers[0].val)), line = m.tiers[0].val.replace(/(\d+)–(\d+)/, '$1($1-$2)');
  const text = `Item Class: Jewels\nRarity: Rare\nBlood Shard\nSapphire\n--------\nItem Level: 80\n--------\n{ Prefix Modifier "Any" (Tier: 1) }\n${line}`, h = loadUI(); h.paste(text, 'Sapphire', 'jewel');
  assert.equal(h.context.mode, 'jewel'); assert.deepEqual(JSON.parse(JSON.stringify(h.UI.captureCraft())).picks.map(p => p.id), [m.id]);
  assert.match(h.element('#pastemsg').textContent, /^Read 1 mod\. Look over the picks\. A jewel is planned from a new base: the mods of yours are picked as a wish list, and the plan does not start from the jewel you pasted\.$/);
  // A Normal jewel has nothing to start from, and an item that is no jewel is one to finish: neither gets these words.
  const plain = loadUI(); plain.paste('Item Class: Jewels\nRarity: Normal\nSapphire\n--------\nItem Level: 80', 'Sapphire', 'jewel'); assert.doesNotMatch(plain.element('#pastemsg').textContent, /A jewel is planned/);
  const ring = loadUI(); ring.paste(REAL.ring, 'Ring', 'custom'); assert.doesNotMatch(ring.element('#pastemsg').textContent, /A jewel is planned/);
});
