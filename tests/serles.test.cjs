'use strict';
// Serle's Triumph (augment rune, any equipment): "+1 Suffix Modifier allowed" -> 3 prefixes / 4 suffixes.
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
  assert.equal(P.legalAdd({rarity: 'magic', mods: [fourth]}, sm(low(SUFFIXES[0])), rune), false, 'Magic stays 1/1');
});

test('simCtx: the option widens only the suffix side and never applies to jewels', () => {
  const C = P.simCtx(DAGGER, 82, {rarity: 'normal', mods: []}, [], [], 'custom', {extraSuffix: true});
  assert.equal(JSON.stringify(C.cap), JSON.stringify({prefix: 3, suffix: 4})); assert.equal(C.extraSuffix, true);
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
