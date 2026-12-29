'use strict';
// How the page is laid out: what stands at the top of a plan and where that comes from, the look-up over the cards, what is folded and what
// is not, and that the page needs nothing from outside and can be read.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const {html, text, page, answer, CRAFTS, read} = require('./support/page-kit.cjs');
const css = read('style.css'), shown = h => h.replace(/<details[^>]*>\s*(<summary>.*?<\/summary>)[^]*?<\/details>/g, '$1');      // (what a player sees before opening anything)
const options = x => ({basePrice: x.basePrice, startPrice: x.startPrice, finish: x.finish, ask: true});

test('the top of a plan: its cost, the plan\'s own first step, the goal, and the cards that say to start over, for every kind of craft', () => {
  const again = new Set();
  for (const [name, make] of Object.entries(CRAFTS)) {
    const x = make(), V = x.E.context.V, view = answer(x.E, x.C, 0), {plan} = view; assert.ok(plan.ok, name);
    const cards = [...V.planCards(plan)], all = V.planViewHTML(view, options(x)), top = text(shown(all).split('<div class="askbox">')[0]), start = plan.steps[0];
    // The list of a plan begins with the item that the craft begins with; the step at the top is that of the card it is on.
    const n = cards.findIndex(c => c.items.includes(start)); assert.ok(n >= 0, name); assert.ok(top.includes(`Do this first ${text(V.pvStep(cards[n]))} `), `${name}: ${top}`); assert.equal(cards[n].step, start.step);
    // (What the first step rests on is said once, in a note under the top: the top names the note.)
    assert.equal(cards[n].unsure.length > 0, /This step is not confirmed in game: notes? [\d, and]+ below says? why\./.test(top), name);
    assert.ok(top.includes('Goal: '), name); assert.ok(top.indexOf(' average cost') < top.indexOf('Do this first'), name);
    // Start over: exactly the cards that do, or how many there are. No rule is made up.
    const over = cards.map((c, k) => c.kind === 'restart' || c.kind === 'rebuy' ? k + 1 : 0).filter(Boolean).map(Number), said = /Start over (?:when your item is .*?cards? ([\d, and]+) ?\.|on (\d+) of the)|(None of the cards below says to start over)/.exec(text(all)); assert.ok(said, `${name}: ${top}`); assert.doesNotMatch(top, /cards? \d/, 'the cards are folded: the top names none');
    if (said[1]) assert.deepEqual(said[1].match(/\d+/g).map(Number), [...over], name); else assert.equal(said[2] ? +said[2] : 0, over.length, name); again.add(over.length > 5 ? 'many' : Math.min(over.length, 2));
    assert.equal((all.match(/<div/g) || []).length, (all.match(/<\/div>/g) || []).length, name); assert.doesNotMatch(all, /undefined|NaN|\[object/, name);
  }
  assert.ok(again.size > 1, 'crafts with and without starting over');
});

test('every card carries its rarity and which wanted mods are on it, as the look-up asks for them', () => {
  const unescape = s => s.replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&');
  for (const [name, make] of Object.entries(CRAFTS)) {
    const x = make(), V = x.E.context.V, view = answer(x.E, x.C, 0), cards = V.planCards(view.plan), all = V.planViewHTML(view, options(x));
    const marks = [...all.matchAll(/data-rarity="([^"]*)" data-on="([^"]*)"/g)], names = [...all.matchAll(/name="lookon" value="(\d+)">([^<]*)</g)].map(m => unescape(m[2])); assert.equal(marks.length, cards.length, name);
    if (cards.length < 5) { assert.equal(names.length, 0, name); continue; }
    cards.forEach((c, k) => { const [, rarity, on] = marks[k]; assert.equal(rarity, c.position.dead ? 'dead' : c.position.rarity, name); if (!c.position.dead) assert.deepEqual(on.split(' ').filter(Boolean).map(i => names[i]).sort(), [...new Set(c.position.on)].sort(), name); });
  }
});

test('what changes the meaning of the cost is not folded: a stopped search, how much could be saved, skipped tools and guessed prices; the reasons are', () => {
  const x = CRAFTS['an essence above the item\'s level'](), V = x.E.context.V, view = answer(x.E, x.C, 0), top = plan => text(shown(V.planViewHTML({...view, plan: {...view.plan, ...plan}}, options(x))).split('Do this first')[0]);
  const open = {provenCheapest: false, least: view.plan.expected / 2, marksUntried: null, whittling: null, marksUsed: false};
  const stopped = top({...open, stopped: true}); assert.match(stopped, /⚠ Not proven to be the cheapest\. You stopped the search before it was done\. This is the best plan it had found\. At most 50% could be saved: no plan costs less than /);
  const short = top({...open, runesDropped: true}); assert.match(short, /At most 50% could be saved: .* Why it isn't proven/); assert.doesNotMatch(short, /The search had no room for runes/); assert.match(text(V.planViewHTML({...view, plan: {...view.plan, ...open, runesDropped: true}}, options(x))), /The search had no room for runes/);
  assert.match(top({leftOut: ['Auric Gold']}), /Skipped because there's no price: Auric Gold\. Type prices/); assert.match(top({guessedPrices: ['Auric Gold']}), /⚠ Rests on a guess: no price for Auric Gold\./);
  assert.match(top({oddsBasis: 'placeholder'}), /⚠ The odds for this base aren't known\./); assert.match(top({conditional: true}), /^Cheapest plan with the tools that have a price [\d,.]+ ex \+ the bone for your desecrated mod average cost, .*⚠ The bone for your desecrated mod isn't in this cost\. The planner has no chance for the reveal\. Type yours under the list of mods, at “🦴 Chance that one reveal offers a mod I want”, and the plan includes the bone\. Type the chance/);
  // What is not confirmed is said at the step it is about (planFirst, askHTML). The list of it all is folded, and says how much there is, and open where there is no box for the item.
  const whole = V.planViewHTML(view, options(x)); assert.match(text(shown(whole)), /⚠ Good to know about this plan \(\d+, 1 not confirmed in game\)/); assert.match(text(shown(V.planViewHTML(view, {...options(x), ask: false}))), /⚠ Not confirmed in game: that/);
  assert.match(text(whole), /⚠ Not confirmed in game: that Essence of the Body works on an item whose level is too low for its mod\. .* This is note 1, for cards? [\d, and]+\./);
});

test('the page takes nothing from outside, and its text can be read: no small type, contrast of 4.5 to 1 or more', () => {
  assert.doesNotMatch(css, /@import|url\(|@font-face/); assert.deepEqual([...html.matchAll(/<(?:script|link|img)[^>]*(?:src|href)="([^"]+)"/g)].map(m => m[1]).filter(f => !fs.existsSync(path.join(__dirname, '../renderer', f))), []);
  const sizes = [...css.matchAll(/font(?:-size)?:[^;}]*?(\d+(?:\.\d+)?)px/g)].map(m => +m[1]); assert.ok(sizes.length > 20 && Math.min(...sizes) >= 13, String(Math.min(...sizes)));
  const color = n => { const v = new RegExp(`--${n}:(#[0-9a-f]{6})`).exec(css)[1]; return [1, 3, 5].map(i => parseInt(v.slice(i, i + 2), 16) / 255).map(c => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4).reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0); };
  for (const back of ['ground', 'panel', 'raised', 'field']) for (const front of ['txt', 'muted', 'ember', 'go', 'good', 'care', 'bone', 'red', 'normal', 'magic', 'rare']) { const [a, b] = [color(front), color(back)].sort((x, y) => y - x); assert.ok((a + 0.05) / (b + 0.05) >= 4.5, `${front} on ${back}: ${((a + 0.05) / (b + 0.05)).toFixed(2)}`); }
  for (const [front, back] of [['txt', 'go-deep'], ['muted', 'go-deep'], ['go', 'go-deep'], ['txt', 'care-deep'], ['care', 'care-deep']]) { const [a, b] = [color(front), color(back)].sort((x, y) => y - x); assert.ok((a + 0.05) / (b + 0.05) >= 4.5, `${front} on ${back}`); }
  assert.match(css, /:focus-visible\{outline:3px/); assert.match(css, /prefers-reduced-motion:no-preference/);
  // Every tab is a button, and every field has a name.
  assert.equal((html.match(/<button type="button" class="tab/g) || []).length, 5); for (const id of ['modsearch', 'pricesearch', 'craftname', 'importbox', 'savedlist']) assert.match(html, new RegExp(`id="${id}"[^>]*aria-label=`));
});
