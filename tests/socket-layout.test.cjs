'use strict';
// #62. A socket on the starting item can be occupied, already open or still to be added.
const test = require('node:test'), assert = require('node:assert/strict');
const {page, plain, baseNamed, craft, modNamed, lowest, CRAFTS} = require('./support/page-kit.cjs');
const {REAL, itemText} = require('./support/item-text.cjs');
const {asker} = require('./support/paste-along.cjs');
const E = page(), id = name => Object.keys(E.BASES).find(k => E.BASES[k].name === name);
const tool = (C, P, name) => E.practiceActions(C, P).tools.find(t => t.kind === 'socket' && t.name.startsWith(name));

test('an unmodelled rune reserves its socket and confers no extra modifier in Practice', () => {
  const read = E.practiceRead(REAL.mace);
  assert.equal(read.ok, true);
  assert.deepEqual(plain(read.item.sockets), {present: 1, unknown: true, bound: 0});
  assert.deepEqual(plain(read.item.runes), []);
  assert.match(read.notes.join(' '), /reserved/);
  const {C, vals} = E.practiceCraft({...read, basePrice: 1, startPrice: 1});
  const P = E.practiceStart(C, {seed: 1, vals});
  const serle = tool(C, P, 'Serle');
  assert.equal(serle.can, false);
  const attempt = E.practiceDo(C, P, {tool: serle.id});
  assert.equal(attempt.refused.code, 'no_room_for_a_socket');
  assert.equal(attempt.P, P);
  assert.deepEqual(plain(P.spent), {});
  assert.equal(E.practiceView(C, P).holds.suffix, 3);
  const fresh = E.practiceDo(C, P, {tool: 'base:new'}).P;
  assert.equal(tool(C, fresh, 'Serle').can, true);
  const again = E.practiceDo(C, fresh, {tool: 'base:start'}).P;
  assert.equal(tool(C, again, 'Serle').can, false);
  const noHeader = E.practiceRead(REAL.mace.replace('Sockets: S ', ''));
  const blocked = E.practiceCraft(noHeader).C;
  assert.equal(tool(blocked, E.practiceStart(blocked), 'Serle').can, false);
});

test('empty copied and built-in sockets are used first, the other socket costs an Artificer, and undo restores them', () => {
  const source = REAL.mace.replace('+110 to Accuracy Rating (rune)', '');
  const spec = E.practiceRead(source), {C} = E.practiceCraft(spec);
  const P = E.practiceStart(C, {seed: 1});
  const serle = tool(C, P, 'Serle'), add = E.practiceDo(C, P, {tool: serle.id});
  assert.match(serle.name, /empty socket/);
  assert.deepEqual(plain(add.P.spent), {"rune:Serle's Triumph": 1});
  assert.equal(tool(C, add.P, 'Astrid').can, false);
  assert.equal(tool(C, E.practiceUndo(add.P).P, 'Serle').id, serle.id);
  for (const [spec, orbs] of [
    [{base:id('One Hand Mace'), socketBase:'Kalguuran Forgehammer'}, 0],
    [E.practiceRead(source.replace('Marauding Mace', 'Kalguuran Forgehammer')), 0],
    [{base:id('One Hand Sword'), socketBase:'Kalguuran Shortsword'}, 2],
    [{base:id('One Hand Sword'), socketBase:'Runic Shortsword'}, 2],
    [{base:id('One Hand Sword'), socketBase:'Runic Shortsword', item:{rarity:'rare',mods:[],sockets:{present:1}}}, 1]
  ]) {
    const {C} = E.practiceCraft(spec);
    let run = E.practiceStart(C, {seed: 1});
    for (const name of ['Serle', 'Astrid']) {
      const action = tool(C, run, name);
      assert.equal(action.can, true);
      const got = E.practiceDo(C, run, {tool: action.id});
      assert.equal(got.refused, undefined);
      if (name === 'Astrid') assert.ok(got.did.unsure.length, 'the two-rune assumption remains explicit');
      run = got.P;
    }
    assert.equal(run.spent['orb:artificer'] || 0, orbs);
    assert.equal(tool(C, run, 'Serle').can, false);
  }
});

test('the solver, paste advice and trial ledger distinguish an open socket, an occupied one and a fresh base', async () => {
  const {E} = CRAFTS['a rune in a new socket'](), b = baseNamed(E, 'Gloves (STR)');
  const [fire, cold, storm, strength] = ['+#% to Fire Resistance', '+#% to Cold Resistance', '+#% to Lightning Resistance', '+# to Strength'].map(n => lowest(E,modNamed(b,n)));
  const plan = (sockets, basePrice = null) => {
    const C = craft(E,b,{keep:[fire,cold,storm],want:[strength],rarity:'rare',leftovers:true,basePrice,sockets});
    return {C, plan:E.solvePlan(C,{simple:false,maxStates:10000})};
  };
  const empty = plan({present:1}), full = plan({present:1,unknown:true}), bare = plan();
  assert.equal(full.plan.ok, false);
  assert.equal(empty.plan.ok, true);
  assert.ok(bare.plan.expectedCounts["Artificer's Orb"] > 0);
  assert.equal(empty.plan.expectedCounts["Artificer's Orb"], undefined);
  assert.ok(empty.plan.expectedCounts["Serle's Triumph"] > 0);
  const socket = empty.plan.steps.find(s => s.kind === 'socket');
  assert.match(E.context.V.pvStep(socket), /in an empty socket/);
  assert.doesNotMatch(E.context.V.pvWhy(socket), /Artificer/);
  const sim = E.solverSimulate(empty.C,empty.plan.solution,5,1);
  assert.equal(sim.completed, 5);
  assert.equal(sim.counts['orb:artificer'] || 0, 0);
  const replace = plan({present:1,unknown:true},1);
  assert.equal(replace.plan.ok, true);
  assert.equal(replace.plan.steps[0].kind, 'restart');
  assert.ok(replace.plan.expectedCounts["Artificer's Orb"] > 0);
  const source = itemText(b,E.craftStart(empty.plan.solution.C),82).replace('Item Level:', 'Sockets: S\n--------\nItem Level:');
  const ask = asker(E,empty.C,empty.plan);
  assert.ok((await ask.paste(source)).answer.step);
  const other = await ask.paste(source+'\n--------\n+110 to Accuracy Rating (rune)');
  assert.equal(other.answer.outside,'sockets');
  assert.match(E.context.V.askHTML(other,ask.about,true), /Plan from this item/);
});
