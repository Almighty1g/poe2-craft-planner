'use strict';
// "Paste your item, get the next step", held against the solver and the rules. A plan is played out on full items; every item is written as the
// game's text and pasted. What the page has to say is worked out here from the solver's own step and from what the rules allow on the
// item as it really is, not from the page's code.
const assert = require('node:assert/strict');
const {itemText} = require('./item-text.cjs'), {prng, pick} = require('./random-crafts.cjs');

// The plan as the page asks it: from what is kept of it, without the solution.
function asker(E, C, plan) {
  const V = E.context.V, kept = V.planKeep(plan), base = Object.keys(E.BASES).find(id => E.BASES[id] === C.base), about = V.askAbout(Object.assign({}, C, {recipe: {base}}), plan), tried = [];
  const page = {V, kept, about, tried, asked: new Map(), ask: async function (items) { tried.push(items.length); return items.map(x => { const said = V.planStepFor(kept, x); page.asked.set(said, x); return said; }); }, async paste(source) { return V.askPlan(V.askRead(source, about), about, this.ask); }, async pick(read, option) { return V.askPlan(V.askPick(read, read.question, option), about, this.ask); }}; return page;
}

// What a plan has to say to an item: {done}, {action, id, real: the item it goes by} or {outside: why}.
// item: as the craft holds it. real: the same item with the desecrated modifier that is really on it, where the craft only knows that it
// is one that was not asked for. bone: what the unrevealed modifier came from, "own" for the bone and the omens of this plan.
function judge(E, plan) {
  const S = plan.solution, {C, M} = S, policy = E.solverPolicy(C, S), key = x => E.solverKey(E.solverPosition(M, x)), text = a => E.context.solverStepText(a);
  const on = (t, x) => x.mods.some(m => E.context.simSatisfies(m, t.flat)), wanted = m => M.T.some(t => on(t, {mods: [m]})), again = a => a.kind === 'restart' || a.kind === 'rebuy';
  const own = new Set(S.choice.filter(Boolean).map(c => text(S.menu[c.m])));      // the steps that the plan takes anywhere
  // The wanted mods that can't come while this one is on the item, by the rules: the ordinary ones, or all.
  const keptOff = (m, x, all) => M.T.filter(t => (all || !t.des) && !on(t, x) && E.context.addRefusal({rarity: 'rare', mods: [m]}, E.sMod(t.flat, t.tier), 3) === 'modifier_group_taken').map(t => t.name);
  // Lost for good: a mod that has to stay is gone and nothing puts it back, or one that has to go is fractured. (Where extra mods may stay that is one
  // in a wanted one's way, one that the player set to go, and to the solver a crafted or a desecrated one.)
  // (A mark is itself shown as a fractured modifier, as on a real item: it is not one that has to go, and an item with marks only is not half reforged.)
  // (And an item with a fractured mod that has neither the Bloodforged mod which the craft cannot do without nor its Bloodmark: the
  // glossary lets no mark onto an item with a fractured modifier.)
  const bloodless = x => !!M.blood && M.blood.needed && !on(M.T[M.blood.i], x) && !x.mods.some(m => m.mark === 'blood') && x.mods.some(m => m.fractured && !m.mark);
  const lost = x => M.T.some(t => t.lost && !on(t, x)) || bloodless(x) || x.mods.some(m => m.fractured && !m.mark && !wanted(m) && (!C.leftovers || m.crafted || m.des || M.mustGo.has(m.id) || keptOff(m, x, true).length > 0));
  // An item with quality on it that is not finished with it: the plan goes by the item without the quality, and says that it was not counted.
  const bare = x => { const {quality, ...rest} = x; return rest; };
  function due(item, real, bone) {
    if (item.quality) { const d = dueOf(item, real, bone), b = bare(item); return d.done ? d : dueOf(b, real === item ? b : bare(real), bone); }
    return dueOf(item, real, bone);
  }
  function dueOf(item, real, bone) {
    return plain(item, real, bone);
  }
  function plain(item, real, bone) {
    if (item.mods.some(m => m.unrevealed) && bone !== 'own') return {outside: 'reveal'};
    for (const x of real === item ? [item] : [real, item]) {
      const a = E.solverNextAction(C, policy, x), k = key(x); if (a.kind === 'terminal') { if (a.status === 'completed') return {done: true}; continue; }
      // (The solver has one word, dead, for an item that is lost and for one with a mod that it does not know in a wanted one's place.)
      if (k === 'dead' && (x !== item || !lost(item))) continue;
      const off = x === real || again(a) || 'omen:ab_light' in a.ledger ? [] : real.mods.filter(m => m.des && !item.mods.includes(m)).flatMap(m => keptOff(m, x)); if (off.length) return {outside: 'blocks', off};
      return {action: a, id: S.index.get(k), real};
    }
    return {outside: 'unknown'};
  }
  return {S, C, M, key, policy, own, text, wanted, again, lost, due};
}

// Pastes one item and compares. on: what to say when it is wrong. Returns the kind of the answer, for the count.
// (Every mod at the lowest roll of its tier, which is what the search takes a tier for. What a better roll does is in tests/rolled-values.test.cjs.)
const lowest = text => text.replace(/\d+(?:\.\d+)?\((\d+(?:\.\d+)?)-/g, '$1($1-');
async function pasteOne(E, page, J, {item, real: pasted, bone, R, on, count = () => {}}) {
  const {V, about} = page, {C, S} = J, source = lowest(itemText(C.base, pasted, C.itemLvl, R)), say = `${on}: ${source}\n`; let read = await page.paste(source);
  // (Which of the plan's own bones an unrevealed modifier is from: the item of the craft has it, the text has not.)
  const veiled = item.mods.find(m => m.unrevealed), ownBone = b => !!veiled && b.lord === (veiled.lord || null) && b.minLvl === (veiled.minLvl || 0);
  while (read.question != null) {      // the player knows what the text does not tell
    const {ask, options} = read.parts[read.question], took = read.parts.filter(p => p.ask === 'under' && p.options.length === 1).map(p => (p.options[0].keeps || {}).id); count(`asked: ${ask}`); assert.ok(['under', 'bone', 'mod'].includes(ask), say + ask);
    const marked = ask === 'under' && item.mods.find(m => m.keeps && options.some(o => o.side === m.type) && !took.includes(m.keeps.id)), right = options.findIndex(o => ask === 'mod' ? pasted.mods.some(m => m.id === o.id && m.type === o.side && m.ti === o.ti) : ask === 'bone' ? !o.outside === (bone === 'own') && (!o.from || [o.from, ...(o.from.like || [])].some(ownBone)) : o.keeps && o.keeps.id === marked.keeps.id && marked.keeps.ti <= o.keeps.ti); read = await page.pick(read, right < 0 ? options.length - 1 : right);      // ("Another one, or a lower tier" is the last)
  }
  assert.equal(read.problem, undefined, say + read.problem); let said = read.answer; const mods = read.parts.map((p, k) => p.options[read.pick[k]]), due = J.due(item, pasted, bone), {action: a, real} = due, html = V.askHTML(read, about, true); assert.doesNotMatch(html, /undefined|NaN|\[object/, say);
  // Not asked, and the plan has a step with each of several bones of its own: the page may only pass over that where it says the same with the bone that it really was.
  if (said.bones && a) { const from = said.bones.find(ownBone), x = page.asked.get(said); assert.ok(from, say); said = V.planStepFor(page.kept, {...x, mods: x.mods.map(m => m.unrevealed ? {...m, from} : m)}); assert.equal(V.askHTML({...read, answer: said}, about, true), html, say); count('bone: no question, the same answer'); }
  if (!a) { assert.deepEqual([!!said.done, said.outside], [!!due.done, due.outside], say + JSON.stringify(said)); if (due.off) assert.equal([...said.blocks].sort().join(), [...due.off].sort().join(), say); return due.done ? 'completed' : `outside: ${due.outside}`; }
  assert.equal(said.step, J.text(a), say + JSON.stringify(said).slice(0, 300)); assert.equal(said.id, due.id, say); assert.equal(said.price, S.cost[S.choice[due.id].m], say);
  // (said.marks: a Reforge of more marks than the page works out for the very item. It then gives no results at all, and says so.)
  if (said.marks) { assert.equal(a.kind, 'reforge', say); assert.equal(said.marks, real.mods.filter(m => m.mark).length, say); assert.ok(said.marks > 1 && said.results.length === 0, say); assert.match(html, /One Reforge turns all \d marks on your item\. The planner can&#39;t work out what comes of them all together on this very item, so it gives no chances here\./, say); count('reforge: not worked out'); return a.kind; }
  assert.ok(Math.abs(said.results.reduce((sum, r) => sum + r.chance, 0) - 1) < 1e-9, say);
  // "Still to get" names the wanted mods that are not on this very item.
  if (!said.position.dead) assert.equal([...said.position.missing, ...said.position.blocked].sort().join(), J.M.T.filter(t => !real.mods.some(m => E.context.simSatisfies(m, t.flat))).map(t => t.name).sort().join(), say);
  // (Where a bone may give several wanted modifiers the menu has a reveal for each of them: any of those counts.)
  // An unrevealed modifier: whether a reveal could ever make it the wanted one, by the rules (so without what is on the item beside it, which may go
  // first). Where it can't, the card says that there is no need to reveal it.
  const hidden = real.mods.filter(m => m.unrevealed), reveals = hidden.length ? S.menu.filter(x => x.kind === 'reveal') : [], reveal = reveals[0]; if (reveal && !J.again(a)) { const alone = {...real, mods: hidden}, could = reveals.some(reveal => E.craftOutcomes(C, alone, reveal).some(o => o.p > 0 && E.craftResultState(alone, o).mods.some(m => J.M.T.some((t, i) => (t.des || J.M.des && J.M.des.at[i] >= 0) && E.context.simSatisfies(m, t.flat))))), words = html.replace(/<[^>]*>/g, ' ').replace(/&#39;/g, "'");
    count(could ? 'hidden: maybe yours' : 'hidden: not yours'); assert.ok(words.includes(`an unrevealed desecrated ${hidden[0].type}`), say + words); assert.equal(/You don't need to reveal the desecrated mod: it can't be the one you want\./.test(words), !could && a.kind !== 'reveal' && a.kind !== 'reforge', say + words); if (!could) assert.doesNotMatch(words, /Don't reveal the desecrated mod yet|would have been wasted/, say); }
  if (J.again(a)) return a.kind;
  // The rules let the player do it on this very item. What the card says can be hit is what can come, as often as the rules make it. (A result
  // that loses the item is told as that and nothing else.)
  assert.equal(E.craftRefusal(C, real, a), null, say); const draw = (x, act, p) => E.craftOutcomes(C, x, act).map(o => [p * o.p, E.craftResultState(x, o)]);
  // (A Reforge turns every mark, one after another. Items that got the same modifiers are one item here, whatever the tier of a modifier
  // whose tier is nothing to the goal: so three and more marks can be worked out. That is this file's own way to count, not the page's.)
  const tiered = m => J.M.T.some(t => t.id === m.id && t.side === m.type), same = x => x.mods.map(m => m.mark ? `mark ${m.type} ${m.mark} ${m.vial || ''}` : `${m.id}${tiered(m) ? '.' + m.ti : ''}${m.fractured ? 'f' : ''}`).sort().join(' ');
  const merged = list => { const by = new Map(); for (const [p, x] of list) { const k = same(x), e = by.get(k); if (e) e[0] += p; else by.set(k, [p, x]); } return [...by.values()]; };
  let outs = a.kind === 'mark' || a.kind === 'alch' ? [] : draw(real, a, 1); if (a.two) outs = outs.flatMap(([p, x]) => draw(x, {kind: 'roll', ledger: {}}, p)); else if (a.kind === 'reforge') while (outs[0][1].mods.some(m => m.mark)) outs = merged(merged(outs).flatMap(([p, x]) => draw(x, a, p)));
  if (outs.length) for (const t of J.M.T) if (!t.des && !real.mods.some(m => E.context.simSatisfies(m, t.flat))) {
    const can = outs.filter(([, x]) => x.mods.some(m => E.context.simSatisfies(m, t.flat)) && !J.lost(x)).reduce((n, [p]) => n + p, 0), told = said.results.filter(r => r.what.split(/ \/ |; /).some(w => ['hits ', 'adds ', 'to ', 'reveals '].some(x => w.replace(/, fractured$/, '').endsWith(x + t.name)))).reduce((n, r) => n + r.chance, 0);
    assert.ok(told > 0 === can > 0 && Math.abs(told - can) < 1e-9, `${say}${t.name}: told ${told}, by the rules ${can}`);
  }
  // A Reforge of several marks: how often the item is lost for good, too. (Of one mark the card has the solver's own words for that.)
  if (a.kind === 'reforge' && real.mods.filter(m => m.mark).length > 1) { const lost = outs.filter(([, x]) => J.lost(x)).reduce((n, [p]) => n + p, 0), told = said.results.filter(r => r.what === 'a fractured mod that has to go').reduce((n, r) => n + r.chance, 0); assert.ok(Math.abs(told - lost) < 1e-9, `${say}lost: told ${told}, by the rules ${lost}`); }
  const level = m => E.context.modLevel(C, m), free = real.mods.filter(m => !m.fractured);
  if (a.removal === 'whittle') { const low = Math.min(...free.map(level)); assert.equal(said.goes.map(k => mods[k].id).sort().join(), free.filter(m => level(m) === low).map(m => m.id).sort().join(), say); return 'omen'; }
  if (a.kind === 'mark') { const own = real.mods.find(m => m.id === a.modId), m = mods[said.on]; assert.ok(m.id === own.id || m.side === own.type && level({id: m.id, ti: m.ti}) === level(own), say); }      // (of two alike either will do)
  return a.kind;
}

// Plays a plan out and pastes every item. wrong: how often the player does something else that the rules allow. page: where the items are pasted.
// Returns what was seen.
async function pasteAlong(E, C, plan, {seed = 1, moves = 300, wrong = 0, what = '', seen = {}, page = asker(E, C, plan)} = {}) {
  const J = judge(E, plan), {S} = J, X = S.C, R = prng(seed), listed = new Set(plan.steps.map(s => s.id)), once = new Set(), count = k => { seen[k] = (seen[k] || 0) + 1; }, desecrated = C.base.mods.filter(m => m.des && !J.M.T.some(t => t.des && t.id === m.id));
  let item = E.craftStart(X), shown = null, bone = null, strayed = false; const fresh = () => { item = E.craftStart(X); shown = bone = null; strayed = false; };
  for (let n = 0; n < moves; n++) {
    // A reveal that missed: any desecrated modifier that the rules let on this item. It stays the same one until it is gone.
    // (Not a modifier that the planner does not know, unknownMod: that one is on the item as the line it was read from.)
    const hole = item.mods.find(m => m.unknown && m.des && !/^unknown:/.test(m.id)), as = m => ({...item, mods: item.mods.map(x => x === hole ? E.sMod(m, 0) : x)}), fits = m => m.type === hole.type && !E.simStateError(as(m), E.context.itemCap(X, item));
    if (!hole) shown = null; else if (!shown || !fits(shown)) shown = pick(R, desecrated.filter(fits)) || null;
    const real = hole && shown ? as(shown) : item, a = E.solverNextAction(X, J.policy, item);
    // Never in a player's hand: half an Orb of Alchemy, or the inside of a Reforge (the rules take no Forgemark beside a fractured mod).
    const half = a.kind === 'roll' || item.pending > 0 || item.mods.some(m => m.mark) && item.mods.some(m => m.fractured && !m.mark) || hole && !shown, id = `${J.key(item)} ${real.mods.map(m => `${m.id}.${m.ti}`).sort()} ${bone}`; if (hole && !shown) count('no such mod');
    if (!half && !once.has(id)) {
      once.add(id); count('items'); count(listed.has(S.index.get(J.key(item))) ? 'listed' : 'unlisted'); for (const m of item.mods) for (const k of ['mark', 'unrevealed', 'unknown', 'crafted', 'fractured']) if (m[k]) count(k); if (item.mods.filter(m => m.mark).length > 2) count('three or more marks'); if ((item.runes || []).length) count('rune'); if (item.quality) count('quality on it');
      const kind = await pasteOne(E, page, J, {item, real, bone, R, on: what, count}); count(kind); assert.ok(strayed || kind !== 'outside: unknown' && kind !== 'outside: reveal', `${what}: the plan has a step for every item that it comes to`);
    }
    if (a.kind === 'terminal') { fresh(); continue; }
    const others = wrong && R() < wrong && !(item.pending > 0) ? E.legalCraftActions(X, item).filter(x => x.kind !== 'mark' || x.modId != null) : [], act = others.length ? pick(R, others) : a, out = E.craftDraw(X, item, act, R); if (others.length) { count('wrong steps'); strayed = true; }
    if (out.refusal) { fresh(); continue; } item = E.craftResultState(item, out); if (J.again(act)) { shown = null; strayed = !J.own.has(J.text(act)); }      // (a fresh base can be off the path, too: where the plan only buys the found item again)
    if (act.kind === 'desecrate') bone = J.own.has(J.text(act)) ? 'own' : 'another'; if (!item.mods.some(m => m.unrevealed)) bone = null;
  }
  return seen;
}
module.exports = {asker, judge, pasteOne, pasteAlong};
