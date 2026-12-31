'use strict';
// The Practice tab's drawing (renderer/practice-page.js): plain data in, HTML out. What it says is practice.js's; here it is only that
// all of it is shown, that nothing can break out of the text, and that a player sees what can't be used and why.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const {MARKETS} = require('./support/markets.cjs');
const {priced, baseNamed, modNamed} = require('./support/page-kit.cjs');

const E = priced({...MARKETS.LIVE_LIKE}), X = E.context;
vm.runInContext(fs.readFileSync(path.join(__dirname, '../renderer/practice-page.js'), 'utf8') + '\nglobalThis.PG={practicePageHTML,pgTipHTML,pgLineTip,pgTrayHTML,pgRevealHTML,pgDidHTML,pgItemHTML,pgOutlineHTML,pgGuideHTML};', X);
const {PG} = X, text = html => html.replace(/<[^>]+>/g, ' ').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const ring = baseNamed(E, 'Ring'), id = Object.keys(E.BASES).find(k => E.BASES[k] === ring);

test('a planned craft: the approach, the next step, the item, the cost and every tool are on the page, before and after a step', () => {
  const want = name => E.flatten(modNamed(ring, name), 2), C0 = Object.assign(E.planContext(ring, [], [], [want('+# to maximum Life'), want('+#% to Fire Resistance')], 82, 'normal', 'custom', {basePrice: 5}), {league: 'challenge'});
  const plan = E.practicePlan(X.V.planForPage(C0, {trials: 0}).plan), ask = (fn, ...args) => E.practiceCall(plan.C, plan, {fn, args});
  const S = {planned: true, outline: ask('outline')}; let P = ask('start', {seed: 42}); S.turn = ask('turn', P);
  let said = text(PG.practicePageHTML(S)); for (const line of S.outline.lines) assert.ok(said.includes(line.text), line.text);
  assert.match(said, /^Orbs 4 .* The approach /); assert.match(said, /Next step of the plan Use Greater Orb of Transmutation /); assert.match(said, /Do this step From here the plan needs about /); assert.match(said, /Your practice item Ring Normal · Item level 82 Holds 3 prefixes and 3 suffixes as a Rare No mods yet/);
  assert.match(PG.practicePageHTML(S), /id="pgundo" disabled/);
  S.turn = ask('turn', P, S.turn.guide.step); P = S.turn.P; said = text(PG.practicePageHTML(S));
  assert.ok(said.includes(S.turn.did.text) && said.includes("That was the plan's own step.")); assert.match(said, /in 1 step\. Nothing real was spent\./); assert.doesNotMatch(PG.practicePageHTML(S), /id="pgundo" disabled/);
  for (let i = 0; i < 2000 && S.turn.view.finished !== true; i++) { S.turn = ask('turn', P, S.turn.guide.step); P = S.turn.P; }
  S.result = ask('result', P, {place: false}).text; said = text(PG.practicePageHTML(S)); assert.match(said, /Finished Your item has everything you asked for\. Stop here\. How it went Finished in /); assert.match(said, /Your finished item/); assert.doesNotMatch(said, /Next step of the plan/);
  // The two mods that were asked for have their tick.
  assert.equal(PG.pgItemHTML(S.turn.view).split('ip-tick').length - 1, 2);
});

test('free practice: every tool that can be used is a button, every other one is named with its reason, and each omen is in one place', () => {
  const {C, vals} = E.practiceCraft({base: id, itemLevel: 82, basePrice: 5}); let P = E.practiceStart(C, {seed: 7, vals});
  for (const tool of [null, 'orb:alch', 'orb:chaos']) {
    if (tool) P = E.practiceDo(C, P, {tool}).P;
    const turn = E.practiceCall(C, null, {fn: 'turn', args: [P]}), html = PG.practicePageHTML({planned: false, turn}), {tools, omens} = turn.actions, buttons = [...html.matchAll(/class="pgtile pgtool" data-id="([^"]*)"/g)].map(m => m[1].replace(/&#39;/g, "'").replace(/&amp;/g, '&'));
    assert.deepEqual(buttons.slice().sort(), Array.from(tools.filter(t => t.can), t => t.id).sort());
    const off = [...html.matchAll(/class="pgtile pgoff" data-id="[^"]*" data-why="([^"]*)">.*?<span class="pgname">([^<]*)/g)].map(m => [text(m[2]), text(m[1])]); assert.deepEqual(off.map(String).sort(), Array.from(tools.filter(t => !t.can), t => String([t.name, t.why])).sort());
    // Every orb has one place, whatever can be used.
    const orbs = [...html.slice(html.indexOf('class="pgtiles" data-group="Orbs"'), html.indexOf('class="pgtiles" data-group="Omens"')).matchAll(/<span class="pgname">([^<]*)/g)].map(m => text(m[1])); assert.deepEqual(orbs, Array.from(tools.filter(t => t.group === 'Orbs'), t => t.name));
    // One tab is open, and each says how much of it can be used now.
    assert.equal(html.split('class="pgtab active"').length - 1, 1); assert.match(html, new RegExp(`data-group="Orbs" aria-pressed="true">Orbs <small>${tools.filter(t => t.group === 'Orbs' && t.can).length}</small>`));
    for (const o of omens) assert.equal(html.split(`<span class="pgname">${o.name}</span>`).length === 2, true, o.name);
    assert.match(text(html), /Free practice Try anything from the tray\./); assert.doesNotMatch(text(html), /undefined|null|NaN|\[object/);
  }
  // A mark goes on a mod of the player's choice.
  const turn = E.practiceCall(C, null, {fn: 'turn', args: [P]}), mark = turn.actions.tools.find(t => t.can && t.mods); assert.ok(mark);
  const box = PG.practicePageHTML({planned: false, turn, marking: mark.id}); assert.equal(box.split('pgmod"').length - 1, mark.mods.filter(m => m.can).length); assert.ok(text(box).includes(`Which mod does ${mark.name} go on?`));
});

test('at a reveal the three offers are the only thing to click, and the one that the plan takes is marked', () => {
  const reveal = {offers: [{text: 'A', tier: 'T1', wanted: true}, {text: 'B'}, {text: 'C'}], again: true};
  const html = PG.pgRevealHTML(reveal, {pick: 0}); assert.equal(html.split('pgpick').length - 1, 3); assert.match(text(html), /✓ A \(T1\) — the plan takes this one/); assert.match(text(html), /Look again \(Omen of Abyssal Echoes\)$/); assert.match(text(PG.pgRevealHTML(reveal, {again: true})), /Look again \(Omen of Abyssal Echoes\) — the plan does this$/);
  const view = {base: 'Ring', rarity: 'rare', itemLevel: 82, mods: [], spent: {cost: 0, unpriced: [], counts: []}, steps: 1, reveal};
  assert.doesNotMatch(PG.practicePageHTML({planned: false, turn: {view, actions: {tools: [], omens: []}}}), /pgtray/);
});

test('a mod that has to be fractured: practice says so in its approach, and no run is finished before that mod is fractured', () => {
  const want = (name, lock) => Object.assign(E.flatten(modNamed(ring, name), 4), lock ? {mustFracture: true} : {}), C0 = Object.assign(E.planContext(ring, [], [], [want('+# to maximum Life', true), want('+#% to Fire Resistance')], 82, 'normal', 'custom', {basePrice: 5, leftovers: true}), {league: 'challenge'});
  const plan = E.practicePlan(X.V.planForPage(C0, {trials: 0}).plan), ask = (fn, ...args) => E.practiceCall(plan.C, plan, {fn, args}), said = ask('outline').lines.map(l => l.text).join(' ');
  assert.match(said, /Lock “[^”]*to maximum Life” with a Fracturing Orb/); assert.match(said, /to maximum Life is fractured/);
  const costs = [];
  for (let seed = 1; seed <= 80; seed++) {
    let P = ask('start', {seed}), turn = ask('turn', P);
    for (let n = 0; n < 5000 && turn.view.finished !== true; n++) { turn = ask('turn', P, turn.guide.step); assert.ok(!turn.refused); P = turn.P; }
    assert.equal(turn.view.finished, true); assert.ok(turn.view.mods.some(m => /to maximum Life$/.test(m.text) && m.fractured)); assert.match(PG.pgItemHTML(turn.view), /fractured<\/span>/); costs.push(turn.view.spent.cost);
  }
  const mean = costs.reduce((a, b) => a + b) / costs.length, se = Math.sqrt(costs.reduce((a, b) => a + (b - mean) ** 2, 0) / costs.length / (costs.length - 1)); assert.ok(Math.abs(mean - ask('outline').cost) < 4 * se, `${mean} +- ${se}`);
});

test('names and texts are text, never markup', () => {
  const bad = '<img src=x onerror=alert(1)>"\'', view = {base: bad, rarity: 'rare', itemLevel: 1, mods: [{side: 'prefix', text: bad, tier: bad}], runes: [bad], spent: {cost: 1, unpriced: [bad], counts: [{name: bad, count: 1, price: 1, cost: 1}]}, steps: 1, log: [{name: bad, text: bad, omens: [bad]}]};
  const turn = {view, did: {name: bad, omens: [bad], text: bad, weighed: {text: bad}, assumed: {text: bad}}, guide: {step: {}, text: bad, why: bad, then: [bad], unsure: [bad], price: 1, toGo: 1}, actions: {tools: [{id: bad, name: bad, group: bad, can: true, omens: [bad], unpriced: [], price: 1}, {id: 'x', name: bad, group: bad, can: false, why: bad}], omens: [{key: bad, name: bad, on: true, price: 1}]}};
  const html = PG.practicePageHTML({planned: true, turn, outline: {lines: [{text: bad, share: 0.5}]}, result: [bad], problem: bad}) + PG.pgRevealHTML({offers: [{text: bad, tier: bad}]}, null);
  assert.ok(!html.includes('<img') && !/data-(id|key)="[^"]*"'/.test(html)); assert.ok(html.split('&lt;img').length > 15);
});

test('the item says how many mods of each side its base holds, and its quality in numbers', () => {
  const at = (kind, ...tools) => { const {C, vals} = E.practiceCraft({base: id, itemLevel: 82, ...(kind ? {baseType: kind} : {})}); let P = E.practiceStart(C, {seed: 11, vals}); for (const tool of tools) { const done = E.practiceDo(C, P, {tool}); assert.ok(done.P, tool); P = done.P; } return {html: PG.pgItemHTML(E.practiceView(C, P)), P, C}; };
  for (const [kind, pre, suf] of [[null, 3, 3], ['Penumbra Ring', 5, 1], ['Tenebrous Ring', 1, 5], ['Dusk Ring', 4, 2], ['Gloam Ring', 2, 4]]) {
    assert.ok(text(at(kind).html).includes(`${kind || 'Ring'} Normal · Item level 82 Holds ${pre} prefix${pre > 1 ? 'es' : ''} and ${suf} suffix${suf > 1 ? 'es' : ''} as a Rare`), kind);
    const {html, P} = at(kind, 'orb:alch'), n = side => P.item.mods.filter(m => m.type === side).length, said = text(html);
    assert.ok(said.includes(`Prefixes ${n('prefix')} of ${pre}`) && said.includes(`Suffixes ${n('suffix')} of ${suf}`), said); assert.ok(n('prefix') <= pre && n('suffix') <= suf);
  }
  const {C, P} = at('Breach Ring', 'orb:alch'), cat = E.practiceActions(C, P).tools.find(t => t.can && /Catalyst$/.test(t.name)), done = E.practiceDo(C, P, {tool: cat.id});
  assert.match(text(PG.pgItemHTML(E.practiceView(C, done.P))), /\d+% quality \([a-z ]+ mods\)$/);
});

test('what each thing does: a line for every tool and omen on every base, and the chances of this very item in the long answer', () => {
  const clean = html => { const said = text(html); assert.doesNotMatch(said, /undefined|null|NaN|\[object|  /); return said; }, near = (a, b, what) => assert.ok(Math.abs(a - b) < 1e-9, `${what}: ${a}`); let asked = 0, listed = 0;
  for (const baseId of Object.keys(E.BASES)) {
    const {C, vals} = E.practiceCraft({base: baseId, itemLevel: 82, basePrice: 5}); let P = E.practiceStart(C, {seed: 5, vals});
    for (const go of [null, 'orb:transmute', 'orb:regal', 'orb:exalt']) {
      if (go) P = E.practiceDo(C, P, {tool: go}).P; const {tools, omens} = E.practiceActions(C, P);
      for (const o of omens) { assert.ok(o.does, o.name); const about = E.practiceCall(C, null, {fn: 'about', args: [P, {omen: o.key}]}); assert.ok(about.tools.length); clean(PG.pgTipHTML(o, about, true)); }
      for (const t of tools) {
        assert.ok(t.does, `${baseId} ${t.id}`); const short = clean(PG.pgTipHTML(t, null, false)); assert.ok(short.includes(t.does.replace(/\s+/g, ' ')) && /Hold Alt for more$/.test(short)); if (!t.can) assert.ok(short.includes(t.why));
        const about = E.practiceCall(C, null, {fn: 'about', args: [P, {tool: t.id}]}), sum = list => list.reduce((n, x) => n + x.chance, 0); asked++; clean(PG.pgTipHTML(t, about, true)); assert.equal(!!about.why, !t.can && t.kind !== 'mark', t.id);
        if (!about.adds) continue; listed++; const got = Array.from(E.craftOutcomes(C, P.item, X.practiceWay(C, P.item, X.practiceTools(C).tools.get(t.id), P.omens)));
        const part = f => got.filter(f).reduce((n, o) => n + o.p, 0); near(sum(about.removes), part(o => o.removed), 'removes'); near(sum(about.locks), part(o => o.fractured), 'locks'); near(about.sides.prefix, part(o => o.added && o.added.type === 'prefix'), 'prefix'); near(about.sides.suffix, part(o => o.added && o.added.type === 'suffix'), 'suffix');
        if (about.count <= 6) near(sum(about.adds), about.sides.prefix + about.sides.suffix, 'adds'); assert.ok(about.adds.every((x, k, all) => !k || x.chance <= all[k - 1].chance));
      }
      for (const m of E.practiceView(C, P).mods) { const tip = PG.pgLineTip(m); assert.match(clean(PG.pgTipHTML(tip, {}, true)), /(Prefix|Suffix)( · T\d+ of \d+)?\./); }
    }
  }
  assert.ok(asked > 10000 && listed > 1000, `${asked} ${listed}`);
});

test('the long answer keeps to what a step really does: the level a Perfect orb asks for, one mark, two mods with the same words, and an omen that opens a tool', () => {
  const about = (C, P, ask) => E.practiceCall(C, null, {fn: 'about', args: [P, ask]}), start = (level, seed) => { const {C, vals} = E.practiceCraft({base: id, itemLevel: level}); return [C, E.practiceStart(C, {seed, vals})]; };
  // A mod without a tier of level 70 still comes, at its best one: +15% to all Elemental Resistances is of level 68.
  { const [C, P] = start(82, 4), did = E.practiceDo(C, P, {tool: 'orb:ptransmute'}).P; assert.equal(E.practiceView(C, did).mods[0].level, 68); assert.match(about(C, P, {tool: 'orb:ptransmute'}).does, /Mods that have no tier that high can still come, at the best tier your item level allows\.$/); }
  // One mark: its one new mod, with the chances. Two: no list.
  { let [C, P] = start(30, 1); P = E.practiceDo(C, P, {tool: 'orb:alch'}).P; P = E.practiceDo(C, P, {tool: 'mark:Sanguar Oil', mod: 0}).P; const one = about(C, P, {tool: 'reforge'}); assert.equal(one.many, undefined); assert.ok(one.adds.length >= 1 && Math.abs(one.adds.reduce((n, x) => n + x.chance, 0) - (one.count <= 6 ? 1 : 0)) < 1.0001);
    const two = about(C, E.practiceDo(C, P, {tool: 'mark:Sanguar Oil', mod: 1}).P, {tool: 'reforge'}); assert.equal(two.many, true); }
  // The same words on both sides are two mods: a chance each, and the side.
  { const mods = [['prefix', '#% increased Rarity of Items found'], ['suffix', '#% increased Rarity of Items found'], ['prefix', '+# to maximum Mana'], ['prefix', '+# to maximum Life']].map(([side, name]) => ({id: ring.mods.find(m => m.name === name && m.type === side && !m.des).id, side, ti: 0, vals: side && /Rarity/.test(name) ? [18] : undefined}));
    const {C, vals} = E.practiceCraft({base: id, itemLevel: 82, item: {rarity: 'rare', mods, runes: []}}), P = E.practiceStart(C, {seed: 1, vals});
    for (const [tool, list] of [['orb:annul', 'removes'], ['orb:fracture', 'locks']]) { const rows = about(C, P, {tool})[list]; assert.equal(rows.length, 4); assert.ok(rows.every(r => Math.abs(r.chance - 0.25) < 1e-9)); assert.equal(rows.filter(r => /Rarity/.test(r.text)).map(r => /\((prefix|suffix)\)$/.exec(r.text)[1]).sort().join(), 'prefix,suffix'); } }
  // An omen is dim when switching it on opens nothing, and only then; a look changes nothing.
  let opened = 0, shut = 0; for (let seed = 1; seed <= 40; seed++) { let [C, P] = start(82, seed); P = E.practiceDo(C, P, {tool: 'orb:alch'}).P; const was = JSON.stringify(P), {omens} = E.practiceActions(C, P); assert.equal(JSON.stringify(P), was);
    for (const o of omens) { const on = E.practiceActions(C, E.practiceOmen(C, P, o.key, true).P).tools.some(t => t.can && t.omens.includes(o.name)); assert.equal(o.works, on, `${seed} ${o.name}`); on ? opened++ : shut++; }
    const n = side => P.item.mods.filter(m => m.type === side).length, works = key => omens.find(o => o.key === 'omen:' + key).works; assert.equal(works('sin_necro'), n('prefix') < 3); assert.equal(works('dex_exalt'), n('suffix') < 3); }
  assert.ok(opened > 100 && shut > 100);
});
