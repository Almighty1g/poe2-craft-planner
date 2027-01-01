'use strict';
// #41 and #59. The roll in hand can be better (or worse on an old item) than the tier floor used in a forecast.
const test = require('node:test'), assert = require('node:assert/strict');
const {priced, craft, text, inPage} = require('./support/page-kit.cjs'), {MARKETS} = require('./support/markets.cjs');
const {asker} = require('./support/paste-along.cjs');

function setup(extra = {}) {
  const E = priced({...MARKETS.LIVE_LIKE, ...extra}), ring = E.BASES['1'];
  const mod = id => ring.mods.find(m => m.id === id), life = mod('5042'), mana = mod('5043');
  const solve = (want, options = {}, base = ring) => {
    const C = craft(E, base, {want, level: 82, leftovers: true, ...options});
    if (options.qualityTag) C.qualityTag = options.qualityTag;
    const {plan} = E.context.V.planForPage(C, {trials: 0});
    assert.equal(plan.ok, true, plan.reason);
    const page = asker(E, C, plan);
    return {page, plan, PL: E.practicePlan(plan), words: r => text(E.context.V.askHTML(r, page.about, true))};
  };
  return {E, ring, mod, life, mana, solve};
}
const copy = (lines, quality = '') => [
  'Item Class: Rings', 'Rarity: Rare', 'Dread Loop', 'Sapphire Ring', '--------',
  ...(quality ? ['Quality (' + quality + ' Modifiers): +20% (augmented)', '--------'] : []),
  'Item Level: 82', '--------', ...lines
].join('\n');
const rolled = n => '{ Prefix Modifier "Any" (Tier: 3) — Life }\n+' + n + '(80-99) to maximum Life';
const cold = '{ Suffix Modifier "Any" (Tier: 7) — Cold }\n+14(11-15)% to Cold Resistance';

test('#41: next step and the item card agree on real T3 rolls without changing the tier forecast', async () => {
  const {E, ring, life, solve} = setup(), target = E.wantValue(life, 96);
  const {page, words} = solve([target]);
  const card = inPage(E, 'const haveMine=', '// (The start of a craft', 'haveFromText', {lastItemMods: [target]});
  for (const n of [95, 96, 99, 95]) {
    const r = await page.paste(copy([rolled(n)]));
    assert.equal(!!r.answer.done, n >= 96, words(r));
    assert.equal(card(r.text, ring).rows[0].mine, n >= 96);
    if (n >= 96) { assert.match(words(r), /Finished.*Yours:/); assert.doesNotMatch(words(r), /Chaos Orb/); }
    else assert.ok(r.answer.step);
  }
  assert.equal(page.kept.M.T[0].strict, 1);
  assert.equal(E.context.V.planStepFor(page.kept, {rarity: 'rare', mods: [{id: life.id, side: 'prefix', ti: 2}]}).done, undefined);
  for (const n of [85, 86]) {
    const r = await page.paste(copy([rolled(n)], 'Life').replaceAll('20%', '12%'));
    assert.equal(!!r.answer.done, n === 86, words(r));
    assert.equal(r.answer.quality.counted, n === 86);
  }
});

test('#41: a legacy T1 that rolled below the current minimum counts only for a tier request', async () => {
  const {E, solve} = setup(), base = E.BASES['2'], spell = base.mods.find(m => m.id === '5696');
  const old = 'Item Class: Amulets\nRarity: Rare\nDread Loop\nGold Amulet\n--------\nItem Level: 81\n--------\n{ Prefix Modifier "Any" (Tier: 1) — Caster }\n39(39-45)% increased Spell Damage';
  const {page, words} = solve([E.wantValue(spell, 42)], {level: 81}, base), short = await page.paste(old);
  assert.equal(short.answer.outside, 'short', words(short));
  assert.match(words(short), /actual roll falls short/);
  assert.equal((await page.paste(old.replace('39(', '42('))).answer.done, true);
  assert.equal((await solve([E.flatten(spell, 0)], {level: 81}, base).page.paste(old)).answer.done, true);
});

test('#41: a good roll cannot waive a required pick, disallowed extra or required fracture', async () => {
  const {E, life, mod, solve} = setup(), value = E.wantValue(life, 96);
  const need = solve([value, {...E.flatten(mod('5038'), 6), must: true}], {atLeast: 1});
  const open = await need.page.paste(copy([rolled(96)]));
  assert.equal(open.answer.outside, 'observed', need.words(open));
  assert.match(need.words(open), /could remove that roll/);
  assert.equal((await need.page.paste(copy([rolled(96), cold]))).answer.done, true);
  const exact = solve([value], {leftovers: false});
  assert.equal((await exact.page.paste(copy([rolled(96), cold]))).answer.outside, 'observed');
  const lock = solve([{...value, mustFracture: true, must: true}], {basePrice: 5});
  assert.ok(!(await lock.page.paste(copy([rolled(99)]))).answer.done);
  assert.equal((await lock.page.paste(copy([rolled(99).replace('Prefix', 'Fractured Prefix')]))).answer.done, true);
});

test('#41: practiced Alchemy seed 540 rolls +99, highlights it and ends with no further step', () => {
  const {E, life, solve} = setup(), {PL} = solve([E.wantValue(life, 96)]), C = PL.C;
  const P = E.practiceDo(C, E.practiceStart(C, {seed: 540}), {tool: 'orb:alch'}, PL).P;
  const view = E.practiceView(C, P, PL), guide = E.practiceGuide(C, PL, P);
  assert.ok(view.mods.some(m => m.text === '+99 to maximum Life' && m.wanted));
  assert.equal(view.finished, true);
  assert.equal(guide.done, true);
  assert.equal(guide.step, undefined);
  assert.equal(E.practiceLook(PL, P.item).toGo, 0);
});

test('#59: stop on either alternative, including the one omitted by the chosen route', async () => {
  const {E, life, mana, solve} = setup({'Flesh Catalyst': 1, 'Neural Catalyst': 1});
  const L = E.wantValue(life, 125), N = E.wantValue(mana, 170), options = {oneBase: true, atLeast: 1};
  for (const [tag, other, raw, n, max] of [['life', 'Mana', mana, 165, 179], ['mana', 'Life', life, 120, 139]]) {
    const {page, plan, PL, words} = solve([L, N], {...options, qualityTag: tag});
    assert.equal(plan.quality.tag, tag);
    assert.match(plan.valueOut[0].name, new RegExp(other));
    const line = '{ Prefix Modifier "Any" (Tier: 1) — ' + other + ' — 20% Increased }\n+' + n + '(' + n + '-' + max + ') to maximum ' + other;
    const r = await page.paste(copy([line], other));
    assert.equal(r.answer.done, true, words(r));
    assert.equal(r.answer.quality.counted, true);
    assert.match(words(r), /Finished.*Yours:/);
    const P = E.practiceStart(PL.C, {item: {rarity: 'rare', quality: {tag: other.toLowerCase(), pct: 20},
      mods: [{id: raw.id, ti: 0, side: 'prefix', vals: [n]}]}});
    assert.equal(E.practiceGuide(PL.C, PL, P).done, true);
    const v = E.practiceView(PL.C, P, PL);
    assert.ok(v.finished && v.mods[0].wanted);
    const mandatory = solve([{...L, must: tag === 'life'}, {...N, must: tag === 'mana'}], options);
    assert.ok(!(await mandatory.page.paste(copy([line], other))).answer.done);
    assert.ok(!(await page.paste(copy([line.replace(' — 20% Increased', '')]))).answer.done);
  }
});
