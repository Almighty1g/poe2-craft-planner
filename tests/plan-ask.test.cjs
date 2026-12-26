'use strict';
// "Paste your item, get the next step" (renderer/plan-ask.js, planStepFor): the item is read from the game's text, and the solved plan says what
// it does with exactly that item. What it says is held against the solver itself, on items a craft really comes to.
const test = require('node:test'), assert = require('node:assert/strict');
const vm = require('node:vm');
const {cut, text, plain, page, priced, baseNamed, modNamed, craft, answer, lowest, CRAFTS} = require('./support/page-kit.cjs');
const {prng, pick, randomStart} = require('./support/random-crafts.cjs'), {setPrices} = require('./support/fixed-prices.cjs'), {MARKETS} = require('./support/markets.cjs'), {itemText} = require('./support/item-text.cjs');
const SHIFT = Number(process.env.POE2_CHECK_SEED || 0) * 1000003;

// The plan as the page asks it: from what is kept of it, without the solution.
function asker(E, C, plan) {
  const V = E.context.V, kept = V.planKeep(plan), base = Object.keys(E.BASES).find(id => E.BASES[id] === C.base), about = V.askAbout(Object.assign({}, C, {recipe: {base}}), plan), tried = [];
  return {V, about, tried, ask: async items => { tried.push(items.length); return items.map(x => V.planStepFor(kept, x)); }, async paste(source) { return V.askPlan(V.askRead(source, about), about, this.ask); }, async pick(read, option) { return V.askPlan(V.askPick(read, read.question, option), about, this.ask); }};
}
// A desecrated modifier to show for one that the plan did not ask for, and that keeps no wanted one off (that has a test of its own).
const otherDes = (C, want) => { const all = want.map(t => C.base.mods.find(m => m.id === t.id && m.type === t.type)); return side => C.base.mods.find(m => m.des && m.type === side && !all.some(w => w === m || !w.des && w.groups.some(g => m.groups.includes(g)))); };

// Plays the plan out on full items; now and then the player does something else. Every item goes through the game's text. Returns what was seen.
async function pasteAlong(E, C, plan, {seed = 1, moves = 300, wrong = 0, what = '', seen = {}} = {}) {
  const page = asker(E, C, plan), {V, about} = page, S = plan.solution, policy = E.solverPolicy(S.C, S), R = prng(seed), listed = new Set(plan.steps.map(s => s.id)), once = new Set(), count = k => { seen[k] = (seen[k] || 0) + 1; }, other = otherDes(C, about.targets); let item = E.craftStart(S.C);
  for (let n = 0; n < moves; n++) {
    const a = E.solverNextAction(S.C, policy, item), key = E.solverKey(E.solverPosition(S.M, item)), own = `${key} ${item.mods.map(m => `${m.id}.${m.ti}`).sort()}`, half = a.kind === 'roll' || item.pending > 0 || a.kind === 'reforge' && item.mods.some(m => m.fractured) || item.mods.some(m => m.unknown && !other(m.type));
    if (!half && !once.has(own)) {      // (half an Orb of Alchemy or half a Reforge is never in a player's hand)
      once.add(own); count('items'); count(listed.has(S.index.get(key)) ? 'listed' : 'unlisted'); for (const m of item.mods) for (const k of ['mark', 'unrevealed', 'unknown', 'crafted', 'fractured']) if (m[k]) count(k); if ((item.runes || []).length) count('rune');
      const source = itemText(C.base, item, C.itemLvl, R, {other}); let read = await page.paste(source); const on = `${what}: ${source}\n`;
      while (read.question != null) {      // the player knows what the text does not tell
        const {ask, options} = read.parts[read.question], took = read.parts.filter(p => p.ask === 'under' && p.options.length === 1).map(p => p.options[0].keeps.id), real = item.mods.find(m => ask === 'under' ? m.keeps && options.some(o => o.side === m.type) && !took.includes(m.keeps.id) : m.unrevealed); count(`asked: ${ask}`); assert.ok(['under', 'bone'].includes(ask), on + ask);
        const right = options.findIndex(o => ask === 'under' ? o.keeps && o.keeps.id === real.keeps.id : !o.lord); read = await page.pick(read, right < 0 ? options.length - 1 : right);      // ("Another one" is the last)
      }
      assert.equal(read.problem, undefined, on + read.problem); const said = read.answer, mods = read.parts.map((p, k) => p.options[read.pick[k]]), kind = a.kind === 'terminal' ? a.status : a.removal === 'whittle' ? 'omen' : a.kind; count(kind);
      if (a.kind === 'terminal') assert.equal(a.status === 'completed' ? said.done : !!said.outside, true, on + JSON.stringify(said));
      else {
        assert.equal(said.step, E.context.solverStepText(a), on); assert.equal(said.id, S.index.get(key), on); assert.equal(said.price, S.cost[S.menu.findIndex(m => m === S.menu[S.choice[said.id].m])], on);
        assert.ok(Math.abs(said.results.reduce((sum, r) => sum + r.chance, 0) - 1) < 1e-9, on);
        const level = m => E.context.modLevel(S.C, m), free = item.mods.filter(m => !m.fractured), low = Math.min(...free.filter(m => !m.unrevealed && !m.unknown && !m.mark).map(level));
        if (kind === 'omen') assert.deepEqual(said.goes.map(k => mods[k].id).sort().join(), free.filter(m => level(m) === low).map(m => m.id).sort().join(), on);
        if (kind === 'mark') { const real = item.mods.find(m => m.id === a.modId), m = mods[said.on]; assert.ok(m.id === real.id || m.side === real.type && level({id: m.id, ti: m.ti}) === level(real), on); }      // (of two alike either will do)
      }
      assert.doesNotMatch(V.askHTML(read, about, true), /undefined|NaN|\[object/, on);
    }
    if (a.kind === 'terminal') { item = E.craftStart(S.C); continue; }
    const others = wrong && R() < wrong && !(item.pending > 0) ? E.legalCraftActions(S.C, item).filter(x => x.kind !== 'mark' || x.modId != null) : [], out = E.craftDraw(S.C, item, others.length ? pick(R, others) : a, R); if (others.length) count('wrong steps'); if (out.refusal) { item = E.craftStart(S.C); continue; }
    item = E.craftResultState(item, out);
  }
  return seen;
}

test('on random crafts with everything priced: the pasted item gets the solver\'s own step, listed or not, also after steps the plan would not take', async t => {
  const seen = {}; let plans = 0;
  for (let k = 0; k < 30 && plans < 10; k++) {
    const R = prng(SHIFT + 31000 + k), low = k % 4 === 3, E = page(); setPrices(E, {...MARKETS.LIVE_LIKE, 'Omen of Whittling': 30}, {orb: 1, omen: 40, ess: 6, bone: 3, rune: 60, mark: low ? 3 : 20});
    const base = pick(R, Object.values(E.BASES)), level = low ? pick(R, [25, 34]) : pick(R, [64, 75, 82]), can = m => m.tiers.some(x => x.ilvl <= level), start = R() < 0.4 ? randomStart(E, R, base, level, {}) : null, taken = new Set((start ? start.mods : []).flatMap(m => m.groups)), want = [];
    const des = pick(R, base.mods.filter(m => m.des && can(m)).concat(null)); if (des && R() < 0.6 && !des.groups.some(g => taken.has(g))) { want.push(E.flatten(des, des.tiers.findIndex(x => x.ilvl <= level))); des.groups.forEach(g => taken.add(g)); }
    const usable = base.mods.filter(m => !m.des && !/Mark of the Abyssal Lord/.test(m.name) && (m.essOnly ? m.ess.some(e => !e.alt) && R() < 0.3 : can(m))); for (let i = 0; i < 20 && want.length < 2; i++) { const m = pick(R, usable), fit = m.tiers.map((x, i) => i).filter(i => m.essOnly || m.tiers[i].ilvl <= level); if (m.groups.some(g => taken.has(g))) continue; m.groups.forEach(g => taken.add(g)); want.push(E.flatten(m, fit[Math.min(fit.length - 1, Math.floor(R() * 4))])); }
    const keep = start ? start.mods.filter((m, i) => m.fractured || i === 0) : [], C = craft(E, base, {keep, remove: start ? start.mods.filter(m => !keep.includes(m)) : [], want, level, rarity: start ? start.rarity : 'normal', leftovers: R() < 0.7, basePrice: 5, startPrice: start ? 20 : null, runeSteps: true, ...(want.some(m => m.des) ? {desChance: 0.3} : {})});
    const plan = E.solvePlan(C, {maxStates: 6000}); if (!plan.ok) continue; plans++; await pasteAlong(E, C, plan, {seed: SHIFT + k, moves: 220, wrong: k % 3 ? 0 : 0.1, what: `craft ${k} (${base.name})`, seen});
  }
  t.diagnostic(`${plans} plans: ${JSON.stringify(seen)}`); assert.ok(plans >= 8 && seen.items > 400 && seen.unlisted > 80, JSON.stringify(seen));
});

test('one plan per kind of step: the Abyss and its Mark, a bone, a reveal, a rune, marks and the omen all go through the text', async () => {
  const seen = {}; for (const [name, make] of Object.entries(CRAFTS)) { const x = make(), {plan} = answer(x.E, x.C, 0); await pasteAlong(x.E, x.C, plan, {seed: SHIFT + 5, moves: 400, what: name, seen}); }
  for (const kind of ['omen', 'mark', 'reforge', 'socket', 'desecrate', 'reveal', 'essence_replace', 'essence_upgrade', 'rebuy', 'completed', 'mark', 'unrevealed', 'unknown', 'fractured', 'crafted', 'rune']) assert.ok(seen[kind] > 0, `${kind}: ${JSON.stringify(seen)}`);
});

const ringOf = more => { const x = CRAFTS['Omen of Whittling on several mods'](), {plan} = answer(x.E, x.C, 0); return {...x, plan, ...asker(x.E, x.C, plan), ...more}; };
const ringItem = (E, mods, more = {}) => { const ring = baseNamed(E, 'Ring'); return itemText(ring, {rarity: 'rare', mods: mods.map(([name, ti, extra]) => { const m = modNamed(ring, name); return {id: m.id, type: m.type, ti, ...extra}; })}, more.level || 60, prng(3)); };
const LIFE = '+# to maximum Life', MANA = '+# to maximum Mana', STORM = '+#% to Lightning Resistance', COLD = '+#% to Cold Resistance', FIRE = '+#% to Fire Resistance';

test('the omen: the card goes by the levels of the pasted mods themselves', async () => {
  const x = ringOf(), read = await x.paste(ringItem(x.E, [[LIFE, 2], [MANA, 8], [STORM, 6], ['+# to Dexterity', 2]])), shown = text(x.V.askHTML(read, x.about, true)), level = (name, ti) => modNamed(baseNamed(x.E, 'Ring'), name).tiers[ti].ilvl;
  assert.match(read.answer.step, /with Omen of Whittling$/); const [low, name] = [[level(MANA, 8), 'maximum Mana'], [level(STORM, 6), 'Lightning Resistance']].sort((a, b) => a[0] - b[0])[0];
  assert.match(shown, new RegExp(`On your item that is “\\+\\d+%? to ${name}” \\(level ${low}\\)\\. Your own mods that could go are all level ${level(LIFE, 2)} or higher\\.`)); assert.match(shown, /hold the orb over the item and the game marks the mod that will go\. If it marks one of yours, stop\./);
  assert.match(shown, /Still to get: \+31–35% to Cold Resistance\. Still to go: /); assert.match(shown, /Then: \d+% removes \+#%? to (maximum Mana|Lightning Resistance), the lowest in level, then /); assert.match(shown, /Read from your item: Rare item\. Yours: \+\d+ to maximum Life \(T3, level \d+\)\. Also on it: /);
  // A fractured one is out of its reach, however low it is.
  const ring = baseNamed(x.E, 'Ring'), f = (name, ti, more) => Object.assign(x.E.flatten(modNamed(ring, name), ti), more), C = craft(x.E, ring, {keep: [f(LIFE, 4, {fractured: true})], remove: [f(MANA, 4), f(STORM, 3)], want: [f(COLD, 2), f(FIRE, 2)], level: 75, rarity: 'rare', leftovers: true, startPrice: 400}), locked = asker(x.E, C, answer(x.E, C, 0).plan);
  const got = await locked.paste(ringItem(x.E, [[LIFE, 4, {fractured: true}], [COLD, 4], ['+# to Strength', 3], [FIRE, 2]], {level: 75})), words = text(locked.V.askHTML(got, locked.about, true)); assert.match(got.answer.step, /with Omen of Whittling$/); assert.ok(level(LIFE, 4) < level(COLD, 4)); assert.match(words, new RegExp(`On your item that is “\\+\\d+% to Cold Resistance” \\(level ${level(COLD, 4)}\\)\\. Your own mods that could go are all level ${level(FIRE, 2)} or higher\\.`));
  assert.match(words, /Then: .*an item like this one again/); assert.doesNotMatch(words, /back to this card/);
  // Two that are equally low are both named, and so is the risk when one of them is wanted.
  const twin = V => V.askHTML({text: {rarity: 'rare', runes: [], mods: []}, had: [], parts: ['a', 'b'].map(t => ({ask: 'mod', entry: {text: t}, options: [{id: modNamed(baseNamed(x.E, 'Ring'), MANA).id, side: 'prefix', ti: 8}]})), pick: [0, 0], answer: {...read.answer, goes: [0, 1], levels: [1, 1]}}, x.about, true); assert.match(text(twin(x.V)), /On your item that is “a” or “b” \(both level 1\)\. With the omen on/);
  const near = {text: {rarity: 'rare', runes: [], mods: []}, had: [], parts: [[LIFE, 2], [STORM, 4]].map(([n, ti]) => ({ask: 'mod', entry: {text: n}, options: [{id: modNamed(ring, n).id, side: modNamed(ring, n).type, ti}]})), pick: [0, 0], answer: {...read.answer, goes: [0, 1], levels: [38, 38]}}; assert.match(text(x.V.askHTML(near, x.about, true)), /\(both level 38\)\. You want “\+# to maximum Life”, so this can go wrong\. With the omen on/);
});

test('finished, lost, outside the plan, and an item that does not fit it: each is said, and a new plan is only offered', async () => {
  const x = ringOf(), show = async source => text(x.V.askHTML(await x.paste(source), x.about, true)), offer = /Plan from this item That is a new plan, under Finish My Item, with your item filled in\./;
  const done = await show(ringItem(x.E, [[LIFE, 1], [COLD, 2], [FIRE, 5]])); assert.match(done, /^Finished Your item has everything you asked for\. Stop here\. Read from your item: /); assert.doesNotMatch(done, offer);
  assert.match(await show(ringItem(x.E, [[LIFE, 2], [COLD, 7, {fractured: true}]])), /^Start over: buy another one like the item you started with 400 ex This item can't be finished any more: a mod you need is gone for good, or one you can't keep is fractured\./);
  const level = await show(ringItem(x.E, [[LIFE, 2]], {level: 75})); assert.match(level, /^This item doesn't fit the plan The plan is for item level 60, and your item has item level 75\. The level decides which mods can come/); assert.match(level, offer);
  const amulet = baseNamed(x.E, 'Amulet'), base = await show(itemText(amulet, {rarity: 'rare', mods: []}, 60)); assert.match(base, /The plan is for the base “Ring”\. Your item is of the base “Amulet”\./); assert.match(base, offer);
  // Magic, where the plan buys a Rare ring and never comes to a Magic one.
  const magic = await show(itemText(baseNamed(x.E, 'Ring'), {rarity: 'magic', mods: []}, 60)); assert.match(magic, /^This plan has no step for your item It never comes to an item like this one/); assert.match(magic, offer);
  for (const [source, said] of [['hello', /^That isn't an item It doesn't look like text copied from the game \(in English\)\. Point at the item in the game, press Ctrl\+C and paste again\./], [ringItem(x.E, [[LIFE, 2]]).replace(/Item Level: 60/, ''), /^That isn't the whole item There is no item level/], [ringItem(x.E, [[LIFE, 2]]).replace('Rarity: Rare', 'Rarity: Unique'), /It is Unique\. A plan is for Normal, Magic and Rare items\./],
    [ringItem(x.E, [[LIFE, 2]]) + '\n--------\nCorrupted', /^This item is corrupted Nothing in this plan works on it any more\./], [ringItem(x.E, [[LIFE, 2]]) + '\n--------\nUnidentified', /^Not identified yet/], [ringItem(x.E, [[LIFE, 2]]).replace(/\d+\(\d+-\d+\) to maximum Life/, '5 to Imaginary Luck'), /^One mod is new to the planner It doesn't know “\+5 to Imaginary Luck” on this base/],
    [ringItem(x.E, [[LIFE, 2]]).replace(/\{ Prefix.*\}\r\n/, '').replace(/\([^)]*\)/g, ''), /^That text has no tiers in it The game's own text says of every mod which one it is\./], [ringItem(x.E, [[LIFE, 2], [LIFE, 3]]), /^This item can't be read It has more mods than such an item can hold/]]) { const shown = await show(source); assert.match(shown, said); assert.doesNotMatch(shown, offer); }
  // What a text brings along is shown as text, never as part of the page.
  const evil = '<img src=x onerror=alert(1)>'; for (const source of [ringItem(x.E, [[LIFE, 2]]).replace('Sapphire Ring', evil).replace('Item Class: Rings', 'Item Class: Wands'), ringItem(x.E, [[LIFE, 2]]).replace(/to maximum Life/, evil), ringItem(x.E, [[LIFE, 2]]).replace('Rarity: Rare', `Rarity: ${evil}`)]) { const html = x.V.askHTML(await x.paste(source), x.about, true); assert.doesNotMatch(html, /<img/); assert.match(html, /&lt;img/i); }
  // A jewel cannot be planned from, and neither can an item with a mark or a modifier that is not revealed.
  assert.doesNotMatch(text(x.V.askHTML(await x.paste(ringItem(x.E, [[LIFE, 2]], {level: 75})), x.about, false)), offer); assert.match(await show(ringItem(x.E, [[LIFE, 2]], {level: 75}) + '\r\nDesecrated Suffix'), /To plan from this item, reveal its desecrated mod or do the Reforge first\./);
});

test('another item level fits where nothing starts or stops in between, and the solver makes the same plan for both', async t => {
  const E = page(), V = E.context.V, ring = baseNamed(E, 'Ring'), jewel = baseNamed(E, 'Ruby'), R = prng(SHIFT + 77); setPrices(E, MARKETS.LIVE_LIKE, {orb: 1, omen: 40, ess: 6, bone: 3, rune: 60, mark: 20});
  for (const base of Object.values(E.BASES)) { assert.equal(V.askSameLevel(base, 82, 82), true); assert.equal(V.askSameLevel(base, 82, 100), true, base.name); assert.equal(V.askSameLevel(base, 64, 65), false, 'the last level for a Gnawed bone and a plain Forgemark'); }
  assert.deepEqual([V.askSameLevel(ring, 81, 82), V.askSameLevel(ring, 82, 81), V.askSameLevel(jewel, 70, 100), V.askSameLevel(jewel, 69, 70)], [false, false, true, false], 'a jewel has only mods of level 1, but Perfect Orbs of Transmutation start at 70');
  let pairs = 0; for (let k = 0; k < 60 && pairs < 8; k++) {
    const base = pick(R, Object.values(E.BASES)), a = 1 + Math.floor(R() * 82), same = Array.from({length: 100}, (_, i) => i + 1).filter(b => b !== a && V.askSameLevel(base, a, b)); if (!same.length) continue;
    const taken = new Set(), want = []; for (let i = 0; i < 30 && want.length < 2; i++) { const m = pick(R, base.mods.filter(m => !m.essOnly && !/Mark of the Abyssal Lord/.test(m.name) && m.tiers.some(x => x.ilvl <= a))), ti = m.tiers.findIndex(x => x.ilvl <= a); if (m.groups.some(g => taken.has(g)) || m.des && want.some(w => w.des)) continue; m.groups.forEach(g => taken.add(g)); want.push(E.flatten(m, Math.min(m.tiers.length - 1, ti + Math.floor(R() * 2)))); }
    const solve = level => E.solvePlan(craft(E, base, {want, level, leftovers: true, basePrice: 5, runeSteps: true, ...(want.some(m => m.des) ? {desChance: 0.3} : {})}), {maxStates: 4000}), x = solve(a), y = solve(pick(R, same)); pairs++;
    assert.equal(y.ok, x.ok, `${base.name} ${a}`); if (x.ok) { assert.equal(y.expected, x.expected, `${base.name} ${a}`); assert.deepEqual(plain(y.steps), plain(x.steps), `${base.name} ${a}`); }
  }
  assert.equal(pairs, 8); const x = ringOf(), item = level => ringItem(x.E, [[LIFE, 2], [MANA, 8], [STORM, 6]], {level}), near = Array.from({length: 40}, (_, i) => 41 + i).filter(l => l !== 60 && V.askSameLevel(ring, 60, l)); t.diagnostic(`a ring of level 60 is like one of ${near}`);
  for (const level of near) assert.equal((await x.paste(item(level))).answer.step, (await x.paste(item(60))).answer.step);
});

test('an item with a rune in it: the plan answers where it may use that rune, and else says that it is not made for it', async () => {
  const E = page(); setPrices(E, MARKETS.LIVE_LIKE, {orb: 1, omen: 40, ess: 6, bone: 3, rune: 60, mark: 20}); const gloves = baseNamed(E, 'Gloves (STR)'), [fire, cold, storm, might] = ['+#% to Fire Resistance', '+#% to Cold Resistance', '+#% to Lightning Resistance', '+# to Strength'].map(n => modNamed(gloves, n));
  const plans = [false, true].map(runeSteps => { const C = craft(E, gloves, {want: [fire, cold].map(m => lowest(E, m)), basePrice: 5, leftovers: true, ...(runeSteps ? {runeSteps} : {})}); return asker(E, C, answer(E, C, 0).plan); });
  const show = async (p, runes, mods) => text(p.V.askHTML(await p.paste(itemText(gloves, {rarity: 'rare', runes, mods: mods.map(m => ({id: m.id, type: m.type, ti: 3}))}, 82, prng(6))), p.about, true)), [without, allowed] = plans, stranger = /^This plan has no step for your item It isn't made for an item with (.+?) in it, so it can't say what is best here\. Plan from this item/;
  for (const mods of [[fire], [fire, storm, might, cold]]) assert.equal(stranger.exec(await show(without, ['serles'], mods))[1], "Serle's Triumph");
  // The fourth suffix fits with the rune only.
  assert.match(await show(allowed, ['serles'], [fire, storm, might]), /^Use .* Read from your item: Rare item with Serle's Triumph\. Yours: /); assert.match(await show(allowed, ['serles'], [fire, storm, might, cold]), /^Finished /); assert.match(await show(allowed, [], [fire, storm, might, cold]), /^This item can't be read /);
  assert.equal(stranger.exec(await show(allowed, ['serles', 'astrids'], [fire]))[1], "Serle's Triumph and Astrid's Creativity", 'gloves have one socket');
});

test('a revealed desecrated mod that keeps a wanted one off: said so, unless the step takes it away or starts over', async () => {
  const E = page(); setPrices(E, MARKETS.LIVE_LIKE, {orb: 1, omen: 40, ess: 6, bone: 3, rune: 60, mark: 20}); const ring = baseNamed(E, 'Ring'), might = modNamed(ring, '+# to Strength'), des = ring.mods.filter(m => m.des), both = des.find(m => m.name === '+# to Strength and Dexterity'), clear = m => !m.groups.some(g => might.groups.includes(g) || both.groups.includes(g)), [leech, free] = des.filter(m => m.type === both.type && clear(m) && !/Attributes/.test(m.name));
  const life = modNamed(ring, LIFE), C = craft(E, ring, {want: [E.flatten(might, 3), E.flatten(leech, 0)], basePrice: 50, leftovers: true, desChance: 0.3}), p = asker(E, C, answer(E, C, 0).plan), ask = (...mods) => p.paste(itemText(ring, {rarity: 'rare', mods: mods.map(([m, ti]) => ({id: m.id, type: m.type, ti}))}, 82, prng(3)));
  assert.match((await ask([free, 0], [life, 5])).answer.step, /^Chaos Orb/); const no = await ask([both, 0], [life, 5]); assert.equal(no.answer.outside, 'blocks');
  assert.match(text(p.V.askHTML(no, p.about, true)), /^This plan has no step for your item “\+\d+ to Strength and Dexterity” keeps \+21–24 to Strength off your item, because an item can't have both\. The plan doesn't go into that, so it can't say what is best here\. Plan from this item/);
  // The wanted one is on the item already: nothing is kept off. (No such item exists; it shows that only what is missing counts.)
  assert.match((await ask([both, 0], [life, 5], [might, 2])).answer.step, /^Chaos Orb/);
  // Where the step is to take that mod away, or to start over, it is right whatever the mod keeps off.
  const mod = (m, ti) => ({id: m.id, side: m.type, ti}), extra = [LIFE, MANA, '+# to Intelligence', FIRE, '+# to Accuracy Rating'].map(n => modNamed(ring, n)).filter(Boolean), said = new Set();
  for (const [prices, basePrice] of [[{'Omen of Light': 0.1, 'Orb of Annulment': 50, 'Chaos Orb': 5000, 'Greater Chaos Orb': 5000, 'Perfect Chaos Orb': 5000}, 5000], [{}, 0.01]]) {
    const F = page(); setPrices(F, {...MARKETS.LIVE_LIKE, ...prices}, {orb: 1, omen: 40, ess: 6, bone: 3, rune: 60, mark: 20}); const kept = F.context.V.planKeep(answer(F, craft(F, baseNamed(F, 'Ring'), {want: [E.flatten(might, 3), E.flatten(leech, 0)], basePrice, leftovers: true, desChance: 0.3}), 0).plan);
    for (let n = 0; n < 2 ** extra.length; n++) {
      const more = extra.filter((_, i) => n >> i & 1); if (more.filter(m => m.type === 'prefix').length > 3 || more.filter(m => m.type === 'suffix').length > 2) continue;
      const [x, y] = [free, both].map(d => F.context.V.planStepFor(kept, {rarity: 'rare', runes: [], mods: [mod(d, 0), ...more.map(m => mod(m, 4))]})), kind = /Omen of Light$/.test(x.step) ? 'light' : /^start over/.test(x.step) ? 'again' : x.step ? 'other' : null; if (!kind) continue; said.add(kind);
      assert.equal(kind === 'other' ? y.outside : y.step, kind === 'other' ? 'blocks' : x.step);
    }
  }
  assert.deepEqual([...said].sort(), ['again', 'light', 'other']);
});

test('a reveal that missed on a jewel, where all desecrated mods are of one kind: the plan goes on', async () => {
  const E = page(); setPrices(E, {...MARKETS.LIVE_LIKE, 'Omen of Whittling': 30}, {orb: 1, omen: 40, ess: 6, bone: 3, rune: 60, mark: 20}); const ruby = baseNamed(E, 'Ruby'), named = re => ruby.mods.find(m => re.test(m.tiers[0].val)), [shield, warcry, plant] = [/^5–10% increased maximum Energy Shield, 4–8% increased Thorns/, /Warcry Cooldown Recovery Rate/, /Damage with Plant Skills/].map(named);
  const C = craft(E, ruby, {want: [E.flatten(shield, 0), E.flatten(warcry, 0)], basePrice: 5, leftovers: true, desChance: 0.3}), {plan} = answer(E, C, 0), p = asker(E, C, plan), misses = ruby.mods.filter(m => m.des && m.type === shield.type && m !== shield); assert.ok(misses.length > 10);
  for (const m of misses) { const read = await p.paste(itemText(ruby, {rarity: 'rare', mods: [warcry, plant, m].map(x => ({id: x.id, type: x.type, ti: 0}))}, 82, prng(2))); assert.equal(read.answer.step, 'Chaos Orb', `${m.name}: ${read.answer.outside}`); }
});

test('only what the text leaves open is asked, only where it matters, and one answer settles it', async () => {
  const x = CRAFTS['a step before the reveal'](), {plan} = answer(x.E, x.C, 0), p = asker(x.E, x.C, plan), jewel = baseNamed(x.E, 'Sapphire'), [shield, speed, shade] = ['5267', '5263', '7085'].map(id => jewel.mods.find(m => m.id === id)), mod = (m, more) => ({id: m.id, type: m.type, ti: 0, ...more});
  const item = (...more) => itemText(jewel, {rarity: 'rare', mods: [mod(speed, {fractured: true}), mod(shade), {unrevealed: true, type: 'prefix'}, ...more]}, 75, prng(1)), source = item(mod(shield, {crafted: true})), read = await p.paste(source); assert.equal(read.parts[read.question].ask, 'bone'); assert.equal(p.tried.at(-1), 2);
  const q = p.V.askQuestion(read, p.about); assert.equal(q.text, 'Did the unrevealed mod come from the bone and the omens that this plan uses?'); assert.deepEqual(plain(q.labels), ['Yes', 'No, from another one']);
  assert.match(p.V.askHTML(read, p.about, false), /<h4>One question first<\/h4>.*<button class="btn sm ghost askoption" type="button" data-n="0">Yes<\/button> <button class="btn sm ghost askoption" type="button" data-n="1">No, from another one<\/button>/);
  const yes = await p.pick(read, 0), no = await p.pick(read, 1); assert.equal(yes.question, undefined); assert.match(yes.answer.step, /^reveal/); assert.match(no.answer.step, /^Orb of Annulment with Omen of Light/); assert.match(text(p.V.askHTML(yes, p.about, false)), /an unrevealed desecrated prefix, from this plan's bone/);
  // Once the player has said so, it is not asked again for this plan.
  const again = await p.V.askPlan(p.V.askRead(source, {...p.about, bone: true}), p.about, p.ask); assert.equal(again.question, undefined); assert.equal(again.answer.step, yes.answer.step);
  // It is asked for what the card says, not only for the step: with this plan's bone there is a warning, with another one there is none.
  const early = await p.paste(item()), cards = [text(p.V.askHTML(await p.pick(early, 0), p.about, false)), text(p.V.askHTML(await p.pick(early, 1), p.about, false))]; for (const c of cards) assert.match(c, /^Use Exalted Orb /);
  assert.match(cards[0], /Don't reveal the desecrated mod yet\. .*⚠ Not confirmed in game: that this works before the desecrated mod is revealed/); assert.doesNotMatch(cards[1], /Don't reveal|Not confirmed/);
  // A tier the text does not settle: asked where the tiers call for different steps, else not.
  const r = ringOf(), open = (mods, name) => r.paste(ringItem(r.E, mods).replace(new RegExp(`\\(Tier: \\d+\\)([^\\n]*\\n\\+)\\d+\\(\\d+-\\d+\\)(% to ${name} Resistance)`), '$19999(1-2)$2'));
  const cold = await open([[LIFE, 2], [COLD, 2]], 'Cold'); assert.equal(cold.parts[cold.question].ask, 'mod'); assert.match(r.V.askQuestion(cold, r.about).text, /^Which tier is “\+9999\(1-2\)% to Cold Resistance”\? Hold Alt over the item in the game to see it\.$/); assert.match(r.V.askQuestion(cold, r.about).labels[2], /^T3: \+31–35% to Cold Resistance$/);
  assert.equal((await r.pick(cold, 2)).answer.done, true); assert.ok(!(await r.pick(cold, 5)).answer.done);
  const lost = await open([[LIFE, 2], [COLD, 7, {fractured: true}], [FIRE, 5]], 'Fire'); assert.ok(r.tried.at(-1) > 3); assert.equal(lost.question, undefined); assert.match(text(r.V.askHTML(lost, r.about, true)), /^Start over: .*Also on it: .*\+9999% to Fire Resistance \(tier not clear\)/, 'not asked, and not made out to be known');
});

test('a mark whose side or whose mod is not told, and a wand of a kind that is not known', async () => {
  const x = CRAFTS['an Upgrading Forgemark'](), {plan} = answer(x.E, x.C, 0), p = asker(x.E, x.C, plan), ring = baseNamed(x.E, 'Ring'), mana = modNamed(ring, MANA), item = itemText(ring, {rarity: 'rare', mods: [{mark: 'upgrading', type: 'prefix'}, {id: mana.id, type: 'prefix', ti: 8}]}, 30, prng(2)), read = await p.paste(item);
  assert.equal(read.parts[read.question].ask, 'under'); assert.deepEqual(plain(p.V.askQuestion(read, p.about)), {text: 'Which prefix did you put the Upgrading Forgemark on?', labels: ['The one for +60–79 to maximum Life', 'Another one']});
  assert.match((await p.pick(read, 0)).answer.step, /^reforge/);
  // On a mod that nobody asked for: it will be fractured, so the solver gives the item up.
  const lost = await p.pick(read, 1); assert.match(text(p.V.askHTML(lost, p.about, true)), /^Start over: buy another one .* This item can't be finished any more: .*Upgrading Forgemark on another mod/);
  // A wand: "Is your ... a Fire Wand?"
  const E = priced({'Orb of Transmutation': 0.3, 'Orb of Augmentation': 0.3, 'Regal Orb': 1}), wand = baseNamed(E, 'Fire Wand'), C = craft(E, wand, {want: [lowest(E, modNamed(wand, MANA))], basePrice: 5, leftovers: true}), w = asker(E, C, answer(E, C, 0).plan), odd = await w.paste(itemText(wand, {rarity: 'normal', mods: []}, 82).replace('Volatile Wand', 'Unheard-of Wand'));
  assert.deepEqual(plain(w.V.askQuestion(odd, w.about)), {text: 'Is your “Unheard-of Wand” a “Fire Wand”?', labels: ['Yes', 'No']}); assert.match((await w.pick(odd, 0)).answer.step, /^Orb of Transmutation/); assert.equal((await w.pick(odd, 1)).answer.outside, 'unknown');
});

test('a plan that stops before the desecration says so, and knows the wanted modifier once it is there', async () => {
  const E = priced({'Orb of Transmutation': 0.3, 'Orb of Augmentation': 0.3, 'Regal Orb': 1, 'Exalted Orb': 1, 'Chaos Orb': 5}), ring = baseNamed(E, 'Ring'), life = modNamed(ring, LIFE), des = ring.mods.find(m => m.des && m.type === 'suffix'), other = ring.mods.find(m => m.des && m.type === 'suffix' && m !== des), C = craft(E, ring, {want: [E.flatten(life, 5), E.flatten(des, 0)], basePrice: 5, leftovers: true}), {plan} = answer(E, C, 0), p = asker(E, C, plan); assert.equal(plan.conditional, true);
  const on = (...mods) => itemText(ring, {rarity: 'rare', mods: mods.map(m => ({id: m.id, type: m.type, ti: m === life ? 3 : 0}))}, 82, prng(4)), show = async s => text(p.V.askHTML(await p.paste(s), p.about, true));
  assert.match(await show(on(life)), /^The part this plan covers is finished Every ordinary mod you want is on it\. What is left is your desecrated mod: this plan stops before it/); assert.match(await show(on(life, des)), /^Finished Your item has everything you asked for\./);
  assert.match(await show(on(life, other)), /^This plan stops before the desecration No reveal chance was typed for it, so it has no step for an item with a desecrated mod\./);
});

test('on the page: a paste into the box, or next to it, is answered; the box is then ready for the next one, and no answer comes late', async () => {
  const x = CRAFTS['an Upgrading Forgemark'](), {plan} = answer(x.E, x.C, 0), {V, about, ask, tried} = asker(x.E, x.C, plan), ring = baseNamed(x.E, 'Ring'), mana = modNamed(ring, MANA), life = modNamed(ring, LIFE), heard = {}, focus = [];
  const item = (level, ...mods) => itemText(ring, {rarity: 'rare', mods}, level, prng(8)), start = item(30, {id: life.id, type: 'prefix', ti: 4}, {id: mana.id, type: 'prefix', ti: 8}), marked = item(30, {mark: 'upgrading', type: 'prefix'}, {id: mana.id, type: 'prefix', ti: 8});
  // The parts of the page that this code touches. An option is found by its button in the answer, like in a browser.
  const node = id => ({id, value: '', innerHTML: '', focus() { focus.push(id); }, scrollIntoView() {}, querySelector(sel) { return sel === '.askoption' && this.innerHTML.includes('askoption') ? {focus() { focus.push('first option'); }} : null; }, closest: sel => sel.split(',').includes(id === 'askitem' ? 'textarea' : id) ? {} : null});
  const nodes = {'#askitem': node('askitem'), '#askanswer': node('askanswer')}, listen = name => ({addEventListener(type, fn) { heard[`${name} ${type}`] = fn; }}), out = Object.assign(listen('out'), {style: {display: 'block'}});
  Object.assign(x.E.context, {$: sel => nodes[sel] || null, document: listen('page'), out, askFinish: source => focus.push(source)}); vm.runInContext(cut('let asked=null, askRun=0;', '// Plans from the pasted item'), x.E.context);
  const shown = more => { const view = {plan, about: {...about}, ask, ...more}; V.set(view, null); return view; }, settle = () => new Promise(done => setTimeout(done, 5)), says = () => text(nodes['#askanswer'].innerHTML);
  const paste = (text, target = nodes['#askitem']) => { let taken = false; heard['page paste']({target, clipboardData: {getData: () => text}, preventDefault() { taken = true; }}); return taken; };
  const click = async (cls, n) => { heard['out click']({target: {closest: sel => sel === cls ? {dataset: {n: String(n)}} : null}}); await settle(); };
  shown(); assert.equal(paste(start), true); await settle(); assert.match(says(), /^Use Sanguar Oil /); assert.equal(focus.pop(), 'askitem'); assert.equal(nodes['#askitem'].value, '');
  // Next to the box only an item is taken, and nothing that another field takes.
  assert.equal(paste(marked, node('body')), true); await settle(); assert.match(says(), /^One question first Which prefix /); assert.equal(focus.pop(), 'first option');
  await click('.askoption', 0); assert.match(says(), /^Reforge at the Reforging Bench/); assert.equal(focus.pop(), 'askitem');
  assert.equal(paste('hello', node('body')), false); assert.equal(paste(start, node('input')), false); assert.equal(paste('  '), false); assert.match(says(), /^Reforge/); assert.equal(paste('hello'), true); await settle(); assert.match(says(), /^That isn't an item/);
  // Dropped into the box, or typed there line by line: read once it is more than a line.
  nodes['#askitem'].value = 'Item Class: Rings'; heard['out input']({target: nodes['#askitem']}); await settle(); assert.match(says(), /^That isn't an item/); nodes['#askitem'].value = start; heard['out input']({target: nodes['#askitem']}); await settle(); assert.match(says(), /^Use Sanguar Oil /); assert.equal(nodes['#askitem'].value, '');
  // The button for a new plan hands on the text as it was pasted. No plan is made by a paste.
  paste(item(82, {id: life.id, type: 'prefix', ti: 4})); await settle(); assert.match(says(), /^This item doesn't fit the plan/); focus.length = 0; await click('.askfinish'); assert.match(focus[0], /Item Level: 82/);
  // Two at once: the last one counts, even when the first is answered later. And nothing is shown of a plan that is gone.
  let slow; const view = shown({ask: items => items[0].mods.length === 2 && items[0].mods.some(m => m.mark) ? ask(items) : new Promise(done => { slow = async () => done(await ask(items)); })}); paste(start); paste(marked); await settle(); assert.match(says(), /^One question first/); await slow(); await settle(); assert.match(says(), /^One question first/);
  paste(start); await settle(); shown(); await slow(); await settle(); assert.match(says(), /^One question first/); assert.ok(view);
  shown({ask: async () => { throw Error('the plan is gone'); }}); paste(start); await settle(); assert.match(says(), /^This plan is gone It can't be asked any more\. Generate it again\./);
  // Without a plan on the page a paste is left alone.
  V.set(null, null); assert.equal(paste(start), false); shown({about: null}); assert.equal(paste(start), false); shown(); out.style.display = 'none'; assert.equal(paste(start), false); assert.ok(tried.length > 0);
  // One "yes" about the bone holds for the plan.
  const y = CRAFTS['a step before the reveal'](), own = answer(y.E, y.C, 0).plan, p = asker(y.E, y.C, own), jewel = baseNamed(y.E, 'Sapphire'), mod = (id, more) => ({id, type: jewel.mods.find(m => m.id === id).type, ti: 0, ...more}), hidden = itemText(jewel, {rarity: 'rare', mods: [mod('5263', {fractured: true}), mod('7085'), {unrevealed: true, type: 'prefix'}]}, 75, prng(1));
  Object.assign(y.E.context, {$: sel => nodes[sel] || null, document: listen('page'), out}); out.style.display = 'block'; vm.runInContext(cut('let asked=null, askRun=0;', '// Plans from the pasted item'), y.E.context); p.V.set({plan: own, about: p.about, ask: p.ask}, null);
  paste(hidden); await settle(); assert.match(says(), /^One question first Did the unrevealed mod/); await click('.askoption', 0); assert.match(says(), /^Use Exalted Orb/); paste(hidden); await settle(); assert.match(says(), /^Use Exalted Orb/);
});
