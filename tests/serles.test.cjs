'use strict';
// Serle's Triumph (augment rune, any equipment): "+1 Suffix Modifier allowed" -> 3 prefixes / 4 suffixes when Rare,
// 1 prefix / 2 suffixes when Magic (the in-game glossary's own example under "Changes to Allowed Modifier Count").
const test = require('node:test'), assert = require('node:assert/strict');
const P = require('./harness.cjs').load();
const DAGGER = P.BASES['12'];
const SUFFIXES = ['5125', '5126', '5092', '5034'];   // crit chance, crit damage, attack speed, dexterity
const low = id => P.mod('12', id, DAGGER.mods.find(m => m.id === id).tiers.length - 1);
const sm = m => P.sMod(m, m.tierIdx);
const strategy = targets => ({anchor: null, repl: null, orbFor: Object.fromEntries(targets.map(t => [t.id, 'exalt'])),
  order: targets.map(t => t.id), fracture: false, label: 'Directed test policy'});

test('legalAdd: a 4th suffix needs the rune; prefixes stay at 3 and a 5th suffix never fits', () => {
  const three = {rarity: 'rare', mods: SUFFIXES.slice(0, 3).map(id => sm(low(id)))};
  const fourth = sm(low(SUFFIXES[3]));
  const rune = {prefix: 3, suffix: 4};
  assert.equal(P.legalAdd(three, fourth, 3), false, 'plain Rare: 3 suffixes max');
  assert.equal(P.legalAdd(three, fourth, rune), true, 'Serle\'s Triumph allows a 4th suffix');
  const four = {rarity: 'rare', mods: three.mods.concat(fourth)};
  const fifth = sm(P.mod('12', '5035', 0));   // intelligence
  assert.equal(P.legalAdd(four, fifth, rune), false, 'no 5th suffix');
  const pre = ['5120', '5118', '5056'].map(id => sm(P.mod('12', id, 0)));
  const fullPre = {rarity: 'rare', mods: pre.concat(four.mods)};
  assert.equal(P.legalAdd({rarity: 'rare', mods: pre}, sm(P.mod('12', '5115', 0)), rune), false, 'prefixes are still capped at 3');
  assert.equal(fullPre.mods.length, 7, 'a rune item can hold 7 explicit modifiers');
  // A bare cap that says nothing about Magic items means one and one. The cap of a craft with the rune says more:
  assert.equal(P.legalAdd({rarity: 'magic', mods: [fourth]}, sm(low(SUFFIXES[0])), rune), false, 'a cap without Magic limits: 1/1');
  const withRune = P.simCtx(DAGGER, 82, {rarity: 'normal', mods: []}, [], [], 'custom', {extraSuffix: true}).cap;
  const magic = {rarity: 'magic', mods: [fourth]};
  assert.equal(P.legalAdd(magic, sm(low(SUFFIXES[0])), withRune), true, 'with the rune a Magic item holds a second suffix');
  assert.equal(P.legalAdd({rarity: 'magic', mods: [fourth, sm(low(SUFFIXES[0]))]}, sm(low(SUFFIXES[1])), withRune), false, 'but not a third');
  assert.equal(P.legalAdd({rarity: 'magic', mods: [pre[0]]}, pre[1], withRune), false, 'and still one prefix');
  assert.equal(P.legalAdd(magic, sm(low(SUFFIXES[0])), 3), false, 'without the rune: one suffix');
});

test('simCtx: the option widens only the suffix side and never applies to jewels', () => {
  const C = P.simCtx(DAGGER, 82, {rarity: 'normal', mods: []}, [], [], 'custom', {extraSuffix: true});
  // The cap now also states the Magic limits (changed with the rule above; it was {prefix: 3, suffix: 4}).
  assert.equal(JSON.stringify(C.cap), JSON.stringify({prefix: 3, suffix: 4, magic: {prefix: 1, suffix: 2}})); assert.equal(C.extraSuffix, true);
  assert.equal(P.simCtx(DAGGER, 82, {rarity: 'normal', mods: []}, [], [], 'custom').cap, 3);
  const jewel = Object.values(P.BASES).find(b => b.jewel);
  const J = P.simCtx(jewel, 82, {rarity: 'normal', mods: []}, [], [], 'jewel', {extraSuffix: true});
  assert.equal(J.cap, 2); assert.equal(J.extraSuffix, false);
});

test('four suffix targets: fail closed without the rune, plan + price the rune with it', () => {
  const targets = SUFFIXES.map(low);
  const without = P.planContext(DAGGER, [], [], targets, 82, 'normal', 'custom');
  const r0 = P.runStrategy(without, strategy(targets), 60, 5, 0, 10);
  assert.equal(r0.qualified, false, 'a plain Rare cannot finish 4 suffixes');
  const C = P.planContext(DAGGER, [], [], targets, 82, 'normal', 'custom', {extraSuffix: true});
  const r = P.runStrategy(C, strategy(targets), 200, 5, 0, 10);
  assert.ok(r.qualified, 'with Serle\'s Triumph the 4-suffix goal is reachable');
  const html = P.buildPolicyPlan(C, r), ledger = P.state().craftTally;
  assert.match(P.text(html), /Socket Serle's Triumph \(\+1 suffix allowed\)/);
  assert.ok(P.text(html).indexOf("Socket Serle's Triumph") < P.text(html).indexOf('Optional numeric rolls'), 'rune step comes first');
  assert.equal(ledger["rune:Serle's Triumph"], 1, 'one rune is listed');
  assert.match(P.text(P.shoppingListHTML()), /Serle's Triumph/);
});

test('desecration on a rune item: a 4th suffix slot counts as open, the numeric cap is unchanged', () => {
  const des = DAGGER.mods.find(m => m.des && m.type === 'suffix');
  const target = P.flatten(des, 0);
  const three = SUFFIXES.slice(0, 3).map(low);
  const plain = P.desAttempt(DAGGER, [target], {rarity: 'rare', itemLvl: 82, mods: three});
  assert.equal(plain.code, 'target_side_full');
  const rune = P.desAttempt(DAGGER, [target], {rarity: 'rare', itemLvl: 82, mods: three, extraSuffix: true});
  assert.notEqual(rune.code, 'target_side_full');
  assert.equal(rune.cap, 3); assert.equal(rune.caps.suffix, 4);
});

test('rings, amulets, belts, quivers and jewels have no augment socket, so they never get the 4th suffix', () => {
  const {createEngine, planItem} = require('../engine.cjs'), E = createEngine();
  const none = Object.values(P.BASES).filter(b => !P.canSocketAugment(b)).map(b => b.name);
  assert.deepEqual(none.filter(n => !/Ruby|Emerald|Sapphire|Diamond/.test(n)).sort(), ['Amulet', 'Belt', 'Quiver', 'Ring']);
  for (const id of ['1', '2', '3', '4']) {
    const C = P.simCtx(P.BASES[id], 82, {rarity: 'normal', mods: []}, [], [], 'custom', {extraSuffix: true});
    assert.equal(C.cap, 3); assert.equal(C.extraSuffix, false);
    const m = P.BASES[id].mods.find(x => !x.des);
    assert.equal(planItem(E, {baseId: id, targets: [{id: m.id, tier: 0}], serlesTriumph: true}).reason, 'no-augment-socket');
  }
  for (const id of ['12', '18', '21', '17', '229', '5', '33', '39', '45', '52', '244']) assert.equal(P.canSocketAugment(P.BASES[id]), true, P.BASES[id].name);
});

test('a found item that already has 4 suffixes is not charged for a second rune', () => {
  const plan = keep => {
    const keepers = SUFFIXES.slice(0, keep).map(low), target = P.mod('12', '5120', -1);
    const C = P.planContext(DAGGER, keepers, [], [target], 82, 'rare', 'finish', {extraSuffix: true});
    const r = P.runStrategy(C, strategy([target]), 100, 5, 0, 10);
    P.resetLedger();
    return {text: P.text(P.buildPolicyPlan(C, r)), rune: P.state().craftTally["rune:Serle's Triumph"]};
  };
  const already = plan(4), notYet = plan(3);
  assert.equal(already.rune, undefined); assert.doesNotMatch(already.text, /Socket Serle's Triumph \(/);
  assert.equal(notYet.rune, 1); assert.match(notYet.text, /already has it socketed, skip this step/);
});

test('finish mode and the desecration reference use the per-side limits', () => {
  const four = SUFFIXES.map(low);
  assert.match(P.finishInputError(four.slice(0, 3), [], [four[3]], 'rare', 82, {}), /exceed 3/);
  const ok = P.finishInputError(four.slice(0, 3), [], [four[3]], 'rare', 82, {extraSuffix: true});
  assert.ok(!ok, String(ok));
  const des = P.flatten(DAGGER.mods.find(m => m.des && m.type === 'suffix'), 0);
  const html = P.text(P.desecrationSection(DAGGER, [des], {rarity: 'rare', itemLvl: 82, mods: four.slice(0, 3), extraSuffix: true}));
  assert.match(html, /0\/3 prefixes and 3\/4 suffixes/);
});
