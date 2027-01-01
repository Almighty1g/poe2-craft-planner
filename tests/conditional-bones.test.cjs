'use strict';

const test = require('node:test'), assert = require('node:assert/strict');
const {priced, craft, text} = require('./support/page-kit.cjs');
const {MARKETS} = require('./support/markets.cjs');
const E = priced({...MARKETS.LIVE_LIKE, 'Flesh Catalyst': 1, 'Preserved Collarbone': 1,
  'Omen of Dextral Necromancy': 1, 'Omen of Light': 1, 'Omen of Sinistral Necromancy': 1, 'Omen of the Sovereign': 1});
const ring = E.BASES['1'], raw = id => ring.mods.find(m => m.id === id), mod = (id, k = 0) => E.flatten(raw(id), k);
const page = args => E.context.V.planForPage(craft(E, ring, {level: 82, leftovers: true, ...args}), {trials: 0});
const start = (id, chance) => craft(E, ring, {want: [mod(id)], keep: [mod('5037')], level: 82, rarity: 'rare', leftovers: true, desChance: chance});
const prefix = {tool: 'bone:Preserved Collarbone', omens: ['sin_necro', 'om_sovereign']};
const suffix = {tool: 'bone:Preserved Collarbone', omens: ['dex_necro']};
const echoes = {tool: 'reveal', omens: ['ab_echoes']};
function step(C, p, ask, plan) {
  const result = E.practiceDo(C, p, ask, plan);
  assert.equal(result.refused, undefined, result.refused?.why);
  return result.P;
}

test('#58 a sole eligible Ulaman prefix cannot miss a promised offer on either look', () => {
  const bad = start('5852', 0.30), view = E.context.V.planForPage(bad, {trials: 0});
  assert.equal(view.plan.ok, true);
  assert.equal(view.plan.desecration.chance, 0.30);
  assert.match(view.plan.desecration.note, /without the lich omen/);
  assert.match(text(E.context.V.planViewHTML(view, {})), /without the lich omen/);
  assert.ok(!view.plan.tools.includes('Omen of the Sovereign'));
  const pl = E.practicePlan(view.plan), first = E.practiceGuide(pl.C, pl, E.practiceStart(pl.C, {seed: 2}));
  assert.equal(first.step.tool, prefix.tool);
  assert.deepEqual(Array.from(first.step.omens), ['omen:sin_necro']);
  const original = E.practiceStart(bad, {seed: 2}), refused = E.practiceDo(bad, original, prefix);
  assert.equal(refused.refused.code, 'reveal_omen_chance');
  assert.equal(refused.P, original);
  assert.deepEqual(Object.keys(original.spent), []);
  const limited = Object.assign(start('5852', 1), {desFor: 'ancient'});
  assert.equal(E.practiceDo(limited, E.practiceStart(limited), prefix).refused.code, 'reveal_omen_grade');
  for (const chance of [1, null]) {
    const C = start('5852', chance), plan = E.context.V.planForPage(C, {trials: 0}).plan;
    assert.equal(plan.ok, true);
    assert.equal(plan.conditional, chance === null);
    const boned = step(C, E.practiceStart(C, {seed: 2}), prefix);
    assert.equal(E.practiceOdds(C, boned, echoes).adds[0].chance, 1);
    for (let seed = 1; seed <= 16; seed++) {
      const look = step(C, {...boned, at: seed}, echoes), again = step(C, look, {again: true});
      for (const p of [look, again]) {
        assert.ok(p.reveal.offers.some(m => m.faction === 'Ulaman' && m.id === '5852'));
        assert.equal(new Set(p.reveal.offers.map(m => m.id)).size, 3);
      }
    }
  }
});

test('#58 multiple eligible Kurgal prefixes preserve the typed chance and the omen on a miss', () => {
  const C = start('5855', 0.30), ask = {...prefix, omens: ['sin_necro', 'om_blackblood']};
  const boned = step(C, E.practiceStart(C, {seed: 2}), ask);
  assert.equal(E.practiceOdds(C, boned, {tool: 'reveal'}).adds[0].chance, 0.3);
  assert.ok(Math.abs(E.practiceOdds(C, boned, echoes).adds[0].chance - 0.51) < 1e-12);
  const seen = new Set();
  for (let k = 1; k <= 40; k++) {
    const open = step(C, {...boned, at: k * 15485863}, echoes);
    for (const p of [open, step(C, open, {again: true})]) {
      assert.ok(p.reveal.offers.some(m => m.faction === 'Kurgal'));
      seen.add(p.reveal.offers.some(m => m.id === '5855'));
    }
  }
  assert.equal(seen.size, 2);
});

test('#60 quality can never end the ordinary phase before a required bone', () => {
  const want = minimum => [E.wantValue(raw('5042'), minimum), mod('5854')];
  const blocked = page({want: want(140), basePrice: 5});
  assert.equal(blocked.plan.ok, false);
  assert.equal(blocked.plan.detail, 'quality_after_bone');
  assert.match(text(E.context.V.planNoneHTML(blocked, false)), /Save the catalysts until after the bone/);
  // The strict tier does work without catalysts. Keep this plan and its open suffix.
  const held = {rarity: 'rare', remove: [mod('5042')]};
  const natural = page({...held, want: want(120)}).plan;
  assert.ok(natural.ok && natural.conditional && !natural.quality.used);
  const before = E.practicePlan(natural), fresh = E.practiceStart(before.C, {seed: 2});
  assert.equal(E.practiceView(before.C, fresh, before).stopped, true);
  assert.equal(E.practiceDo(before.C, fresh, {tool: 'cat:Flesh Catalyst'}, before).refused.code, 'quality_after_bone');
  assert.ok(step(before.C, fresh, suffix, before).item.mods.some(m => m.unrevealed));
  // Once the bone has odds, the solver can clear a miss and save the catalyst for an actual hit.
  const full = E.practicePlan(page({...held, want: want(140), desChance: 0.30}).plan), C = full.C;
  let p = E.practiceStart(C, {seed: 2}), missed = false, applied = false;
  for (let k = 0; k < 60; k++) {
    const guide = E.practiceGuide(C, full, p);
    if (guide.done) break;
    if (p.item.mods.some(m => m.des && !m.unrevealed && m.id !== '5854')) missed = true;
    if (guide.step.tool === 'cat:Flesh Catalyst') {
      assert.ok(p.item.mods.some(m => m.id === '5854' && m.des));
      applied = true;
    }
    p = step(C, p, guide.step, full);
  }
  assert.ok(missed && applied);
  assert.equal(E.practiceView(C, p, full).finished, true);
});

test('#61 taking a desecrated Life prefix cannot finish a plan reserving the bone for Life Leeched', () => {
  const pl = E.practicePlan(page({want: [mod('5042', 4), mod('5854')]}).plan), C = pl.C;
  let p = E.practiceStart(C, {seed: 8});
  for (const ask of [{tool: 'orb:alch'}, {...prefix, omens: ['sin_necro']}, {tool: 'reveal'}]) p = step(C, p, ask, pl);
  assert.equal(p.reveal.offers[2].id, '5042');
  const open = E.practiceGuide(C, pl, p);
  assert.equal(open.outside, 'bone');
  assert.equal(open.step, undefined);
  assert.ok(open.each.every(x => x == null));
  const picked = step(C, p, {pick: 2}, pl);
  assert.equal(E.practiceGuide(C, pl, picked).outside, 'bone');
  assert.equal(E.practiceView(C, picked, pl).finished, false);
  assert.equal(E.practiceView(C, picked, pl).stopped, false);
  assert.equal(E.practiceResult(C, pl, picked, {place: false}).finished, false);
  assert.equal(E.practiceDo(C, picked, suffix, pl).refused.code, 'already_desecrated');
  const complete = E.practiceStart(C, {seed: 8, item: {rarity: 'rare', mods: [
    {id: '5042', side: 'prefix', ti: 4}, {id: '5854', side: 'suffix', ti: 0, des: true}]}});
  assert.equal(E.practiceView(C, complete, pl).finished, true);
  assert.equal(E.practiceGuide(C, pl, complete).done, true);
});
