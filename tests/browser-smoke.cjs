#!/usr/bin/env node
'use strict';
// Optional real-browser smoke suite; intentionally excluded from `node --test`.
// Requires Playwright plus Chromium: npm install --no-save playwright && npx playwright install chromium
// Run: node tests/browser-smoke.cjs
// Optional: POE2_SMOKE_CHROMIUM=/path/to/chromium POE2_SMOKE_OUTPUT=/tmp/poe2-smoke
// Screenshots are written outside the repository by default. No production source is modified.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {createEngine} = require('../engine.cjs');
const {itemText, REAL} = require('./support/item-text.cjs');
const ring = createEngine().BASES['1'], ringMod = name => ring.mods.find(m => m.name === name && !m.des);
// A Rare ring (without modifiers a Normal one) as the game copies it.
const copied = (level, ...mods) => itemText(ring, {rarity: mods.length ? 'rare' : 'normal', mods: mods.map(([m, ti]) => m.mark ? m : ({id: m.id, type: m.type, ti}))}, level);
let chromium;
try { ({chromium} = require('playwright')); }
catch (error) {
  console.error('Optional browser smoke requires Playwright. Install it in your test environment before running this file.');
  process.exitCode = 1;
  return;
}
const root = path.resolve(__dirname, '..');
const output = process.env.POE2_SMOKE_OUTPUT || path.join(os.tmpdir(), 'poe2-craft-planner-smoke');
const executablePath = process.env.POE2_SMOKE_CHROMIUM ||
  (fs.existsSync('/usr/lib/chromium/chromium') ? '/usr/bin/chromium' : undefined);
const role = id => `select.rolesel[data-id="${id}"]`;
const tier = id => `select.tiersel[data-id="${id}"]`;
const flag = (id, name) => `input.modflag[data-id="${id}"][data-flag="${name}"]`;
const item = (lines, rarity = 'Rare', level = 82) => [
  `Rarity: ${rarity}`, 'Smoke Test', 'Stellar Amulet', '--------',
  `Item Level: ${level}`, '--------', ...lines
].join('\n');

(async () => {
  let browser, page;
  const pageErrors = [];
  const completed = [];
  async function check(name, fn) {
    await fn();
    assert.deepEqual(pageErrors, [], 'The renderer raised an uncaught error');
    completed.push(name);
    console.log(`PASS ${name}`);
  }
  async function finish(base = '2') {
    await page.locator('#tab-finish').click(); await page.locator('#freshtab').click();
    await page.locator('#base').selectOption(base);
    await page.locator('#modsearch').fill('');
    await page.locator('#ilvl').fill('82');
    await page.locator('#rarity').selectOption('rare');
  }
  async function paste(text) {
    await page.locator('#pasteitem').fill(text);
    await page.locator('#pasteimport').click();
  }
  async function select(id, value, ti = 0) {
    await page.locator(role(id)).selectOption(value);
    await page.locator(tier(id)).selectOption(String(ti));
  }
  async function generated() {
    await page.locator('#go').click();
    await page.waitForFunction(() => activeSimulation === null, null, {timeout: 30000});
    assert.equal((await page.locator('#warn').innerText()).trim(), '', 'Input validation unexpectedly rejected the fixture');
    // The older recipe is folded under the worked-out plan: open it, so that both are on the screen.
    await page.evaluate(() => document.querySelectorAll('#out details').forEach(d => { d.open = true; }));
    return page.locator('#out').innerText();
  }
  // The event a paste gives (the computer's own clipboard is left alone), and the answer, which replaces the last one.
  async function pasteUnderPlan(text, target = '#askitem') {
    await page.evaluate(([text, target]) => { document.querySelector('#askanswer').innerHTML = ''; const data = new DataTransfer(); data.setData('text/plain', text); document.querySelector(target).dispatchEvent(new ClipboardEvent('paste', {clipboardData: data, bubbles: true, cancelable: true})); }, [text, target]);
    await page.waitForFunction(() => document.querySelector('#askanswer').innerHTML !== '', null, {timeout: 5000});
    return (await page.locator('#askanswer').innerText()).replace(/\s+/g, ' ');
  }
  // The box shows the item that was pasted, all of it without a scroll bar up to its largest height, and the keyboard is in it.
  const boxReady = async () => assert.deepEqual(await page.evaluate(() => { const box = document.querySelector('#askitem'); return [document.activeElement.id, /^(Item Class|Rarity):/.test(box.value), box.value.split('Rarity:').length, box.scrollHeight <= box.clientHeight + 2 || box.offsetHeight >= 355]; }), ['askitem', true, 2, true]);
  async function screenshot(name, target, how) {
    if (how && how.hold) { /* as it is: a scroll would close the box */ }
    else if (target) await page.locator(target).scrollIntoViewIfNeeded();
    else await page.evaluate(() => window.scrollTo(0, 0));
    const destination = path.join(output, name);
    await page.screenshot({path: destination});
    console.log(`SCREENSHOT ${destination}`);
  }
  // Six T1 mods on an amulet, with a price for Omen of Whittling: some ten seconds of searching. (Without that price it is over before anybody can press Stop.)
  async function expensiveCraft() {
    await page.evaluate(() => { manualAll = {...manualAll, [league()]: {...manualAll[league()], 'Omen of Whittling': {amount: 5, unit: 'exalted'}}}; applyPrices(); });
    await page.locator('#tab-perfect').click();
    await page.locator('#base').selectOption('2');
    await page.locator('#modsearch').fill('');
    await page.locator('#ilvl').fill('82');
    for (const id of ['5724', '5725', '5069', '5049', '5050', '5055']) {
      await page.locator(`#cb_${id}`).check();
    }
    await page.locator('#go').click();
    await page.locator('#stopsim').waitFor({state: 'visible', timeout: 3000});
  }
  try {
    browser = await chromium.launch({headless: true, executablePath, args: ['--no-sandbox']});
    fs.mkdirSync(output, {recursive: true});
    page = await browser.newPage({viewport: {width: 1440, height: 1100}});
    page.on('pageerror', error => pageErrors.push(String(error)));
    // This suite uses only the local renderer and its checked-in data.
    await page.route(/^https?:/, route => route.abort());
    await page.goto(pathToFileURL(path.join(root, 'renderer/index.html')).href);
    await page.locator('.mod').first().waitFor();
    // Observe settlement of the real async searches so a cancellation test can
    // wait for the old work to finish, rather than guessing with a fixed delay.
    await page.evaluate(() => {
      const real = autoSimulateAsync;
      window.__smokeRuns = [];
      autoSimulateAsync = async (...args) => {
        const run = {settled: false}; window.__smokeRuns.push(run);
        try { return await real(...args); } finally { run.settled = true; }
      };
    });

    await check('import provenance, save/load, and share round trip in the real DOM', async () => {
      await finish();
      await paste(item(['+135 to maximum Life (crafted)', '+32 to Dexterity (fractured)'], 'Magic'));
      assert.equal(await page.locator('#rarity').inputValue(), 'magic');
      assert.equal(await page.locator(flag('5042', 'crafted')).isChecked(), true);
      assert.equal(await page.locator(flag('5034', 'fractured')).isChecked(), true);
      await page.locator('#saves').evaluate(d => { d.open = true; });      // (saved crafts and codes are folded)
      await page.locator('#craftname').fill('browser-provenance');
      await page.locator('#savecraft').click();
      const saved = await page.evaluate(() => JSON.parse(localStorage.getItem(LS))['browser-provenance']);
      assert.equal(saved.rarity, 'magic');
      assert.equal(saved.picks.find(p => p.id === '5042').crafted, true);
      assert.equal(saved.picks.find(p => p.id === '5034').fractured, true);
      await finish();
      await page.locator('#savedlist').selectOption('browser-provenance');
      await page.locator('#loadcraft').click();
      assert.equal(await page.locator('#rarity').inputValue(), 'magic');
      assert.equal(await page.locator(flag('5042', 'crafted')).isChecked(), true);
      const code = await page.evaluate(() => craftCode());
      await finish();
      await page.locator('#importbox').fill(code);
      await page.locator('#importbtn').click();
      assert.equal(await page.locator(flag('5034', 'fractured')).isChecked(), true);
      assert.equal(await page.locator('#rarity').inputValue(), 'magic');
      // The fixture has no new target, and nothing to remove: the page says so.
      assert.match(await page.locator('#warn').innerText(), /^Nothing is left to do/);
    });

    await check('unknown lines and unmatched tiers require visible, explicit resolution', async () => {
      await finish();
      await paste(item(['+999 to maximum Life', '18% increased Rarity of Items found', '42% increased Imaginary Luck']));
      assert.equal(await page.locator(tier('5042')).inputValue(), '-1');
      assert.equal(await page.locator(role('5057')).inputValue(), 'none');
      assert.equal(await page.locator(role('5058')).inputValue(), 'none');
      await select('5037', 'add');
      await page.locator('#go').click();
      assert.match(await page.locator('#warn').innerText(), /Say which mod each line below is before Generate/);
      await page.locator('#importreview select[data-issue="0"]').selectOption('5058');
      await page.locator('#importreview select[data-issue="1"]').selectOption('ignore');
      await page.locator('#go').click();
      assert.match(await page.locator('#warn').innerText(), /Choose an actual tier/);
      await page.locator(tier('5042')).selectOption('0');
      assert.equal(await page.locator(role('5058')).inputValue(), 'keep');
      assert.equal(await page.locator(role('5057')).inputValue(), 'none');
      assert.equal(await page.locator('#importreview select.importresolve').count(), 0);
      await page.locator('#modsearch').fill('life');
      await screenshot('import-resolution.png');
    });

    await check('Magic boots policy produces the matching essence recipe and shopping list', async () => {
      await finish('39');
      await page.locator('#rarity').selectOption('magic');
      await select('5049', 'junk');
      await select('5318', 'add', 1);
      const result = await generated();
      assert.match(result, /Starting state:\s*magic/);
      assert.match(result, /Essence of Hysteria/);
      assert.match(await page.locator('.oldplan .shoplist').innerText(), /Essence of Hysteria/);
      assert.match(result, /Omen of Sinistral Crystallisation/);
      assert.doesNotMatch(result, /No reliable strategy found/);
      await screenshot('magic-boots-policy.png', '#out');
    });

    await check('desecrated-only addition stays conditional and charges Sinistral Necromancy', async () => {
      await finish();
      await select('5042', 'keep');
      await select('5862', 'add');
      const result = await generated();
      assert.match(result, /ordinary crafting stage|Ordinary crafting stage|Ordinary-stage/);
      assert.match(result, /full craft.*unknown|Full craft.*unknown/);
      assert.match(await page.locator('.oldplan .shoplist').innerText(), /Omen of Sinistral Necromancy/);
      const verdict = await page.evaluate(() => ({full: !!AUTOSIM.best, conditional: !!AUTOSIM.bestConditional}));
      assert.deepEqual(verdict, {full: false, conditional: true});
      await screenshot('desecration-conditional.png', '#out');
    });

    await check('a fractured mod that is set to go stays, and the page says so before any simulation starts', async () => {
      await finish();
      await select('5034', 'junk');
      await page.locator(flag('5034', 'fractured')).check();
      const before = await page.evaluate(() => window.__smokeRuns.length);
      await page.locator('#go').click();
      assert.match(await page.locator('#warn').innerText(), /^Nothing is left to do/); assert.match(await page.locator('#importreview').innerText(), /This mod is fractured, so it stays/);
      assert.equal(await page.evaluate(() => window.__smokeRuns.length), before);
    });

    await check('a tier to lift: tagged in one row, its currency priced in the box the answer offers, both steps marked as not confirmed', async () => {
      const id = await page.evaluate(() => Object.fromEntries(['+# to maximum Life', '+# to maximum Mana', '+#% to Cold Resistance'].map(n => [n, BASES['1'].mods.find(m => m.name === n && !m.des).id])));
      await finish('1');
      await page.locator('#ilvl').fill('30'); await page.locator('#startprice').fill('20');
      await page.locator(role(id['+# to maximum Life'])).selectOption('up');
      assert.equal(await page.locator(tier(id['+# to maximum Life'])).inputValue(), '-1', 'a mod on the item asks for its tier');
      await page.locator(tier(id['+# to maximum Life'])).selectOption('4');
      assert.equal(await page.locator(`select.uptier[data-id="${id['+# to maximum Life']}"]`).inputValue(), '3');
      await select(id['+# to maximum Mana'], 'junk', 8); await select(id['+#% to Cold Resistance'], 'add', 7);
      assert.match(await generated(), /Skipped because there's no price: .*Sanguar Oil/);
      await page.locator('#out .typeprices').first().click();
      const oil = page.locator('#pricerows .pricerow[data-name="Sanguar Oil"]');
      assert.match(await oil.innerText(), /no live price/);
      await oil.locator('input').fill('5'); await oil.locator('input').press('Tab'); await page.locator('#closeprices').click();
      await page.waitForFunction(() => activeSimulation === null && document.querySelector('.planview .step'), null, {timeout: 30000});
      assert.equal(await page.locator('.planview .step .unsure').count(), 2);
      assert.match(await page.locator('.planview').innerText(), /Use Sanguar Oil on the tier just below/);
      assert.match(await page.locator('.planside .shoplist').last().innerText(), /Sanguar Oil/);
      await screenshot('upgrading-forgemark.png', '.planview');
      // The text of a marked item does not say which mod the Forgemark is on. The one question about it is answered with the keyboard.
      assert.match(await pasteUnderPlan(copied(30, [{mark: 'upgrading', type: 'prefix'}], [ringMod('+# to maximum Mana'), 8])), /^One question first Which prefix did you put the Upgrading Forgemark on\?/);
      assert.match(await page.evaluate(() => document.activeElement.textContent), / to maximum Life \(T5\) or a better tier$/);
      await page.keyboard.press('Enter'); await page.waitForFunction(() => /^Reforge at/.test(document.querySelector('#askanswer').innerText)); await boxReady();
    });

    await check('an item copied in the game and pasted under the plan: its next step, one that is finished, and a new plan from one that does not fit', async () => {
      const [life, cold, fire] = ['+# to maximum Life', '+#% to Cold Resistance', '+#% to Fire Resistance'].map(ringMod), pasted = async (...what) => { const said = await pasteUnderPlan(...what); await boxReady(); return said; };
      await page.locator('#tab-custom').click(); await page.locator('#freshtab').click(); await page.locator('#base').selectOption('1'); await page.locator('#modsearch').fill(''); await page.locator('#ilvl').fill('82'); await page.locator('#baseprice').fill('5'); await page.locator('#leftovers').check();
      for (const [m, ti] of [[life, 4], [cold, 3]]) { await page.locator(`#cb_${m.id}`).check(); await page.locator(tier(m.id)).selectOption(String(ti)); }
      await generated();
      const originalItem = await page.locator('#haveitem').innerText(), opening = page.locator('.planhead .lead.now');
      assert.ok(await opening.isVisible());
      // A fresh base: the same step as on the first card.
      const first = (await page.locator('.planview .step:not(.asked)').first().innerText()).replace(/\s+/g, ' '), fresh = await pasted(copied(82)); assert.ok(first.includes(/^Use (.+?) [\d.,]+ ex/.exec(fresh)[1]), `${first} | ${fresh}`);
      const next = await pasted(copied(82, [life, 2], [fire, 6])); assert.match(next, /^(Use|Start over) .* Read from your item: Rare item\. Yours: \+\d+ to maximum Life \(T3, level \d+\)\. Also on it: \+\d+% to Fire Resistance \(T7, level \d+\)\./);
      await screenshot('paste-next-step.png', '#askitem');
      // Beside the plan: the item you want, and under it the one in hand, with a tick on the mod that is wanted.
      const have = async () => (await page.locator('#haveitem').innerText()).replace(/\s+/g, ' ');
      assert.match((await page.locator('.planside').innerText()).replace(/\s+/g, ' '), /^What you want .* What you have now /); assert.match(await have(), /Item level 82 Prefix ✓ \+\d+ to maximum Life T3 Suffix \+\d+% to Fire Resistance T7$/);
      // Two of a side share a heading, prefixes come first whatever the order was, and a mod whose side is not known is not called a suffix.
      assert.equal(await page.evaluate(() => { const box = document.createElement('div'); box.innerHTML = haveHTML({rarity: 'rare', level: 80, names: [], rows: [{type: 'suffix', text: 'S1'}, {type: '', text: 'U'}, {type: 'prefix', text: 'P1'}, {type: 'suffix', text: 'S2'}]}); return [...box.querySelectorAll('.ip-side, .ip-text')].map(x => x.textContent.trim()).join('|'); }), 'Prefix|P1|Suffixes|S1|S2|Prefix or suffix not known|U');
      await screenshot('item-in-hand.png', '.planside');
      assert.match(await pasted(copied(82, [life, 1], [cold, 0], [fire, 6])), /^Finished Your item has everything you asked for\. Stop here\./);
      assert.equal(await opening.isVisible(), false);
      await page.locator('#askitem').fill('');
      assert.equal(await page.locator('#haveitem').innerText(), originalItem);
      assert.ok(await opening.isVisible());
      const complete = copied(82, [life, 1], [cold, 0], [fire, 6]);
      for (const invalid of [complete + '\n--------\nCorrupted', copied(82, [life, 1]) + '\n' + copied(82, [cold, 0])]) {
        assert.match(await pasted(complete), /^Finished/);
        assert.match(await pasteUnderPlan(invalid), /corrupted|More than one item/i);
        assert.equal(await opening.isVisible(), false);
        assert.equal(await page.locator('#haveitem').innerText(), '');
      }
      // Pasted next to the box, and of another item level: said so, and offered as a plan of its own.
      assert.match(await pasted(copied(70, [life, 2], [fire, 6]), 'body'), /^Your item is fine, but it needs its own plan This plan was made for item level 82, and yours is 70\./);
      await page.locator('.askfinish').click();
      assert.deepEqual(await page.evaluate(ids => [mode, document.querySelector('#ilvl').value, ...ids.map(id => document.querySelector(`select.rolesel[data-id="${id}"]`).value)], [life.id, cold.id, fire.id]), ['finish', '70', 'keep', 'add', 'junk']);
      assert.match(await generated(), /average cost, from the item you have/);
    });

    await check('after the plan the lower limit is worked out in the background: until it is there the heading claims nothing, then it says that the check has finished, and the page answers meanwhile', async () => {
      const [life, cold] = ['+# to maximum Life', '+#% to Cold Resistance'].map(ringMod), claim = async () => (await page.locator('#planclaim').innerText()).replace(/\s+/g, ' ');
      await page.locator('#tab-custom').click(); await page.locator('#freshtab').click(); await page.locator('#base').selectOption('1'); await page.locator('#modsearch').fill(''); await page.locator('#ilvl').fill('82'); await page.locator('#baseprice').fill('5'); await page.locator('#leftovers').check();
      for (const [m, ti] of [[life, 4], [cold, 3]]) { await page.locator(`#cb_${m.id}`).check(); await page.locator(tier(m.id)).selectOption(String(ti)); }
      await generated(); await page.evaluate(() => { window.__claims = []; const show = showProved; window.showProved = async solved => { window.__claims.push([document.querySelector('#plantitle')?.textContent, document.querySelector('#planclaim')?.textContent]); return show(solved); }; });
      await page.locator('#out .typeprices').first().click(); const gold = page.locator('#pricerows .pricerow[data-name="Auric Gold"]'); await gold.locator('input').fill('300'); await gold.locator('input').press('Tab'); await page.locator('#closeprices').click();
      await page.waitForFunction(() => activeSimulation === null && /The check in the background has finished/.test(document.querySelector('#planclaim')?.textContent || ''), null, {timeout: 120000});
      const [[before, why]] = await page.evaluate(() => window.__claims.slice(-1)); assert.equal(before, 'Best plan found for this craft'); assert.match(why, /The planner doesn't yet try putting a Forgemark on a mod you want to keep/); assert.doesNotMatch(why, /has finished/);
      assert.match(await claim(), /^(The check in the background has finished: no plan is cheaper, with a Forgemark on a mod you want or without\.|⚠ Not proven to be the cheapest\. .*(At most \d+% could be saved|It can't save much|No plan costs less than).* The check in the background has finished\.( Why it isn't proven)?$)/); await screenshot('limit.png', '.planview');
    });

    await check('practice runs where the plan is: the page starts a session on the plan\'s craft, takes the plan\'s step, gets the outline and goes a step back', async () => {
      // (The plan of the scenario before: a ring that wants Life and Cold Resistance. The page has no Practice tab yet, so its engine is asked as a tab will ask it:
      // through the plan's worker where the browser runs one for this page, else on the page itself. tests/practice-plan.test.cjs runs the worker's own script.)
      const got = await page.evaluate(async () => {
        const ask = (fn, ...args) => SOLVED.practice({fn, args}), P = await ask('start', {seed: 7}), first = await ask('turn', P), next = await ask('turn', P, first.guide.step), outline = await ask('outline');
        const cost = await ask('compare', P, {tool: 'orb:alch'}), back = await ask('undo', next.P), free = practiceCraft({base: '1', itemLevel: 82}), Q = practiceStart(free.C, {seed: 1});
        return {copied: first.view.log !== P.log, rarity: first.view.rarity, step: first.guide.text, toGo: first.guide.toGo, cost: outline.cost, expected: SOLVED.plan.expected, news: document.querySelector('#plannews')?.textContent || '', tools: first.actions.tools.length, steps: next.P.steps, did: next.did.text, lines: outline.lines.map(l => l.text),
          known: cost.known, undone: back.P.steps, free: practiceActions(free.C, Q).tools.filter(t => t.can).length, done: practiceDo(free.C, Q, {tool: 'orb:transmute'}).did.text};
      });
      console.log(got.copied ? '     (asked through the plan\'s worker)' : '     (asked on the page itself: no worker for this page)');
      assert.equal(got.rarity, 'normal'); assert.match(got.step, /^Use /); assert.ok(got.tools > 50);
      // What is still to pay on the starting item is the plan's cost: the outline's, and the page's own (but where the check in the background has corrected that one on the page).
      assert.ok(Math.abs(got.toGo - got.cost) < 1e-9 * got.cost); assert.ok(/^Changed after the check/.test(got.news) || Math.abs(got.toGo - got.expected) < 1e-9 * got.expected, `${got.toGo} to go, the page says ${got.expected}`);
      assert.equal(got.steps, 1); assert.ok(got.did.length > 10); assert.ok(got.lines.length >= 2 && /^Stop when /.test(got.lines[got.lines.length - 1])); assert.equal(typeof got.known, 'boolean'); assert.equal(got.undone, 0);
      assert.ok(got.free >= 4); assert.match(got.done, /was added\. The item is Magic now\.$/);
    });

    await check('while a big craft is searched the page says how far it is, and Stop shows the best plan so far, marked as that', async () => {
      const working = () => page.waitForFunction(() => /^(First a small search|Listing every item|Finding the cheapest step|Following the mod levels)/.test(document.querySelector('#simprogress')?.textContent || ''), null, {timeout: 20000}), said = async () => (await page.locator('#out').innerText()).replace(/\s+/g, ' ');
      await expensiveCraft(); await working(); await page.locator('#stopsim').click({timeout: 2000});
      await page.waitForFunction(() => activeSimulation === null, null, {timeout: 15000}); assert.match(await said(), /Best plan found for this craft .*You stopped the search before it was done\.|Stopped before there was a plan/); await screenshot('stopped.png', '#out');
      // Left alone it comes to its end. Until then there is no plan on the page.
      await expensiveCraft(); await working(); await page.waitForFunction(() => /^\d+:0[1-9]$/.test(document.querySelector('#simtime')?.textContent || ''), null, {timeout: 5000}); assert.equal(await page.locator('.planview').count(), 0, 'no plan is shown before the search is done'); await screenshot('searching.png', '#out');
      await page.waitForFunction(() => activeSimulation === null, null, {timeout: 120000}); assert.match(await said(), /(Cheapest plan|Best plan found|Simplest good plan) .* average cost/); assert.doesNotMatch(await said(), /You stopped the search/); await screenshot('finished.png', '#out');
    });

    await check('editing an input cancels stale work without blocking the page', async () => {
      await expensiveCraft();
      const before = Date.now();
      await page.locator('#ilvl').fill('80', {timeout: 2000});   // a real input change (the filter box is view-only)
      assert(Date.now() - before < 2000, 'Input did not respond within two seconds');
      await page.waitForFunction(() => window.__smokeRuns.every(run => run.settled), null, {timeout: 10000});
      assert.match(await page.locator('#out').innerText(), /Inputs changed/);
      assert.equal(await page.locator('#ilvl').inputValue(), '80');
      assert.equal(await page.evaluate(() => activeSimulation === null), true);
    });
    await check('Ctrl+V anywhere: without a plan the item is filled in, with one the plan answers, never in a field; what was there can be brought back', async () => {
      const [life, cold, fire] = ['+# to maximum Life', '+#% to Cold Resistance', '+#% to Fire Resistance'].map(ringMod);
      const press = (text, target) => page.evaluate(([text, target]) => { const data = new DataTransfer(); data.setData('text/plain', text); document.querySelector(target).dispatchEvent(new ClipboardEvent('paste', {clipboardData: data, bubbles: true, cancelable: true})); }, [text, target]);
      await page.locator('#tab-custom').click(); await page.locator('#freshtab').click(); await page.locator('#base').selectOption('1'); await page.locator('#modsearch').fill(''); await page.locator('#ilvl').fill('82'); await page.locator('#baseprice').fill('5'); await page.locator('#leftovers').check();
      await page.locator(`#cb_${cold.id}`).check(); await page.locator(tier(cold.id)).selectOption('3'); assert.match(await page.locator('#picks').innerText(), /0 of 3 prefixes, 1 of 3 suffixes[^]*to Cold Resistance \(T4\)/);
      await press(copied(80, [life, 2], [fire, 6]), '#modsearch'); assert.equal(await page.evaluate(() => mode), 'custom', 'a field keeps its paste');
      await press(copied(80, [life, 2], [fire, 6]), 'body'); assert.deepEqual(await page.evaluate(() => [mode, document.querySelector('#ilvl').value]), ['custom', '80'], 'what is pasted here is what is wanted'); assert.match(await page.locator('#pastemsg').innerText(), /^Read 2 mods\. Look over the picks\./); assert.equal(await page.locator('.tab.active').innerText(), 'Custom Craft');
      await page.locator('#note .linkish').first().click(); assert.deepEqual(await page.evaluate(id => [mode, document.querySelector('#ilvl').value, document.querySelector('#cb_' + id).checked], cold.id), ['custom', '82', true]);
      // With a plan on the page it is the plan that answers, and the plan stays.
      await page.locator(`#cb_${life.id}`).check(); await page.locator(tier(life.id)).selectOption('4'); await generated();
      assert.match(await pasteUnderPlan(copied(82, [life, 2], [fire, 6]), 'body'), /^(Use|Start over) /); assert.match(await page.locator('#note').innerText(), /^Your item went to the plan/); assert.equal(await page.evaluate(() => mode), 'custom');
      // An item that does not fit it: a new plan from there, and the way back to the old one as it was.
      await pasteUnderPlan(copied(70, [life, 2], [fire, 6]), 'body'); const cost = await page.locator('#plancost').innerText(); await page.locator('.askfinish').click(); await page.locator('#backplan').waitFor({timeout: 30000}); assert.equal(await page.evaluate(() => mode), 'finish'); assert.equal(await page.locator('.tab.active').innerText(), 'Custom Craft', 'a new plan, the same tab'); assert.match(await page.locator('#plancost').innerText(), / ex$/);
      await page.locator('#backplan').click(); await page.waitForFunction(() => activeSimulation === null && document.querySelector('#plancost'), null, {timeout: 30000}); assert.equal(await page.locator('#backplan').count(), 0); assert.equal(await page.evaluate(() => mode), 'custom'); assert.equal(await page.locator('#plancost').innerText(), cost); assert.equal(await page.locator('#out').isVisible(), true);
    });

    await check('a cost that is corrected after the plan is shown is marked as changed, and what the player is reading stays where it is', async () => {
      const seen = await page.evaluate(async () => {
        const wait = () => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))); document.querySelector('.planview .step .card').scrollIntoView({block: 'center', behavior: 'instant'}); await wait();
        const at = () => document.querySelector('.planview .step .card').getBoundingClientRect().top, was = at(), solved = SOLVED; solved.checked = Promise.resolve({tries: 8000, margin: 0.002, cost: 1.2 * solved.plan.expected}); await showChecked(solved); await wait();
        return {moved: Math.abs(at() - was), news: document.querySelector('#plannews').textContent, marked: document.querySelector('#plancost').classList.contains('changed'), cost: document.querySelector('#plancost').textContent, list: document.querySelector('#listsays').textContent};
      });
      assert.ok(seen.moved < 2, JSON.stringify(seen)); assert.match(seen.news, /^Changed after the check: the cost was /); assert.equal(seen.marked, true); assert.ok(seen.list.endsWith(`corrected the plan's cost to ${seen.cost}`), seen.list); assert.ok(!seen.news.includes(`was ${seen.cost}.`)); await screenshot('corrected.png', '#plancost');
    });

    await check('the look-up shows the cards of one kind of item, the keyboard reaches everything, and no width scrolls sideways', async () => {
      assert.equal(await page.locator('.planview .step > .card').first().isVisible(), false, 'one card at a time: the others are folded'); await page.locator('.everycard > summary').click();
      const cards = () => page.locator('.planview .step:not(.away) > .card').count(), every = await cards(); assert.ok(every >= 5, String(every));
      await page.locator('.lookup input[value="magic"]').check(); const magic = await page.evaluate(() => [...document.querySelectorAll('.planview .step:not(.away) > .card')].map(c => [c.dataset.rarity, c.dataset.on])); assert.ok(magic.length && magic.every(([r, on]) => r === 'dead' || r === 'magic' && on === ''), JSON.stringify(magic));
      await page.locator('#lookupall').click(); assert.equal(await cards(), every);
      await page.locator('.typeprices').first().focus(); await page.keyboard.press('Enter'); assert.equal(await page.locator('#pricebook').isVisible(), true); assert.equal(await page.evaluate(() => document.querySelector('#pricerows').contains(document.activeElement)), true);
      await page.keyboard.press('Escape'); assert.equal(await page.locator('#pricebook').isVisible(), false); assert.equal(await page.evaluate(() => document.activeElement.classList.contains('typeprices')), true);
      await page.locator('#tab-custom').focus(); await page.keyboard.press('Tab'); await page.keyboard.press('Enter'); assert.equal(await page.evaluate(() => mode), 'perfect'); await page.locator('#tab-custom').click();
      for (const width of [1920, 1440, 1180, 900, 720, 390]) { await page.setViewportSize({width, height: 900}); for (const tab of ['custom', 'perfect', 'finish', 'jewel', 'ref']) { await page.locator('#tab-' + tab).click(); assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${tab} at ${width}`); } }
      await page.setViewportSize({width: 1440, height: 1100});
    });

    await check('the bone: the reveal chance is asked for on a base that takes bones; "Desecrated" shows on a mod that is on the item and "keep the bone" on one to come; a pasted desecrated line is a fact of the item, and an ordinary wish on a wish list', async () => {
      await finish('1');
      assert.ok(await page.locator('#desrow').isVisible()); assert.match((await page.locator('#desrow').innerText()).replace(/\s+/g, ' '), /🦴 Chance that one reveal offers a mod I want % .*How often one reveal offers the mod you want: one look, without Omen of Abyssal Echoes, with the kind of bone you pick here\. .* If a bone could give several of your mods, type the chance for the one that rolls most often/);
      const life = ringMod('+# to maximum Life').id, by = {};
      for (const r of ['keep', 'junk', 'up', 'add']) { await page.locator(role(life)).selectOption(r); by[r] = [await page.locator(flag(life, 'desecrated')).isVisible(), await page.locator(flag(life, 'bone')).isVisible()]; }
      assert.deepEqual(by, {keep: [true, false], junk: [true, false], up: [true, true], add: [false, true]});
      await page.locator('#tab-ref').click(); assert.equal(await page.locator('#desrow').isVisible(), false); await page.locator('#tab-custom').click(); assert.ok(await page.locator('#desrow').isVisible());
      // A ring whose Life is its desecrated mod, pasted on the Finish tab: the row says "Desecrated".
      await finish('1');
      await paste(itemText(ring, {rarity: 'rare', mods: [{id: life, type: 'prefix', ti: 0, des: true}]}, 82));
      assert.equal(await page.evaluate(() => mode), 'finish'); assert.equal(await page.locator(role(life)).inputValue(), 'keep'); assert.equal(await page.locator(flag(life, 'desecrated')).isChecked(), true); assert.equal(await page.locator(flag(life, 'bone')).isChecked(), false);
      // Its mods as a wish list for a new item: Life is picked, an ordinary wish; the bone is kept for nothing unless the player ticks the box.
      await page.locator('#tab-custom').click(); await paste(itemText(ring, {rarity: 'rare', mods: [{id: life, type: 'prefix', ti: 0, des: true}]}, 82)); assert.equal(await page.evaluate(() => mode), 'custom');
      assert.equal(await page.locator(`#cb_${life}`).isChecked(), true); assert.ok(await page.locator(flag(life, 'bone')).isVisible()); assert.equal(await page.locator(flag(life, 'bone')).isChecked(), false); assert.equal(await page.locator(flag(life, 'desecrated')).count(), 0);
      assert.deepEqual(await page.evaluate(() => selected().map(m => [!!m.des, !!m.bone])), [[false, false]]); assert.match(await page.locator('#importreview').innerText(), /Desecrated/);
      await page.locator(flag(life, 'bone')).check(); assert.deepEqual(await page.evaluate(() => selected().map(m => [!!m.des, !!m.bone])), [[false, true]]);
      // With a mod picked that only a bone gives, the bone is that mod's: the box is on no other mod. Off again, the box is back with its tick.
      const lich = await page.evaluate(() => BASES['1'].mods.find(m => m.des).id);
      await page.locator(`#cb_${lich}`).check(); assert.equal(await page.locator('.bonelab:visible').count(), 0); assert.deepEqual(await page.evaluate(() => selected().map(m => !!m.bone && !m.des)), [false, false]);
      await page.locator(`#cb_${lich}`).uncheck(); assert.ok(await page.locator(flag(life, 'bone')).isVisible()); assert.deepEqual(await page.evaluate(() => selected().map(m => !!m.bone)), [true]);
    });

    await check('the Practice tab: free practice on a new base and on a pasted item, a planned craft followed to its end with its costs, one step back, and the plan is still there afterwards', async () => {
      const idle = () => page.waitForFunction(() => !document.querySelector('#pgarea').hasAttribute('aria-busy')), side = async () => (await page.locator('#practice .pgitemcol').innerText()).replace(/\s+/g, ' ');
      await page.locator('#tab-practice').click(); assert.equal(await page.locator('#setup').isVisible(), false); assert.match(await page.locator('#pgsaid').innerText(), /^Paste the item you want to make|^You are practicing/);
      await page.locator('#pgbase').selectOption('1'); await page.locator('#pgstart').click(); await page.locator('.pgtool[data-id="orb:alch"]').click(); await idle();
      assert.equal(await page.locator('#practice .ip-mod').count(), 4); assert.match(await side(), /Rare · Item level 82 .* Orb of Alchemy: .* The item is Rare now\./);
      // (An Orb of Alchemy can fill all three suffixes: then the omen has nothing to work on, and another try is made.)
      for (let k = 0; k < 30 && (await page.locator('#practice .ip-mod').count() !== 4 || !await page.evaluate(() => { const o = document.querySelector('.pgomenbox[data-key="omen:dex_exalt"]'); return !!o && !o.closest('.pgidle') && !/Suffixes 3 of 3/.test(document.querySelector('#practice').innerText); })); k++) { await page.locator('#pgnew').click(); await idle(); await page.locator('.pgtool[data-id="orb:alch"]').click(); await idle(); }
      await page.locator('.pgtab[data-group="Omens"]').click(); await page.locator('.pgomenbox[data-key="omen:dex_exalt"]').check(); await idle(); assert.match(await page.locator('.pgon').innerText(), /^Switched on: Omen of Dextral Exaltation\./);
      await page.locator('.pgtab[data-group="Orbs"]').click(); assert.match(await page.locator('.pgtool[data-id="orb:exalt"]').innerText(), /with Omen of Dextral Exaltation/);
      await page.locator('.pgoff').first().click(); assert.match(await page.locator('#pgwhy').innerText(), /\.$/);
      await page.locator('#pgundo').click(); await idle(); assert.equal(await page.locator('#practice .ip-mod').count(), 0);
      // A pasted item: a copy of it, wherever the keyboard is on this tab.
      await page.evaluate(text => { const data = new DataTransfer(); data.setData('text/plain', text); document.body.dispatchEvent(new ClipboardEvent('paste', {clipboardData: data, bubbles: true, cancelable: true})); }, copied(82, [ringMod('+# to maximum Life'), 2], [ringMod('+#% to Fire Resistance'), 6]));
      // (Asked first: the item to make, or one to go on with.)
      await page.waitForSelector('#pgmake'); await page.locator('#pgcopy').click(); await idle(); await page.waitForFunction(() => document.querySelectorAll('#practice .ip-mod').length === 2); assert.match(await page.locator('#pgsaid').innerText(), /^You are practicing on a copy of the item you pasted\. Your real item stays as it is\./);
      assert.match(await page.locator('#pgpaste').inputValue(), /^Item Class: Rings\nRarity: Rare/, 'the box shows the item');
      // The item to make: its mods are the picks, for a new base, and the plan leads straight into practice.
      await page.evaluate(text => { const data = new DataTransfer(); data.setData('text/plain', text); document.body.dispatchEvent(new ClipboardEvent('paste', {clipboardData: data, bubbles: true, cancelable: true})); }, copied(82, [ringMod('+# to maximum Life'), 6], [ringMod('+#% to Fire Resistance'), 6]));
      await page.locator('#pgmake').click(); assert.equal(await page.evaluate(() => mode), 'custom'); assert.equal(await page.evaluate(() => selected().length), 2); assert.equal(await page.locator('.tab.active').innerText(), 'Practice'); await page.locator('#baseprice').fill('5'); await page.locator('#leftovers').check();
      await page.locator('#go').click(); await page.waitForSelector('#pgfollow', {timeout: 60000}); assert.match(await side(), /^Your practice item Sapphire Ring Normal · Item level 82 Holds 3 prefixes and 3 suffixes as a Rare \+\(20-30\)% to Cold Resistance No mods yet/); await screenshot('practice-goal.png', '#practice');
      for (let k = 0; k < 6 && await page.locator('#pgfollow').count(); k++) { await page.locator('#pgfollow').click(); await idle(); } await screenshot('practice-bench.png', '#pgarea');
      // A base that only comes as Rare: the message has a box of its own, and what was picked stays the goal.
      await page.locator('#tab-custom').click(); await page.locator('#freshtab').click(); await page.locator('#base').selectOption('1'); await page.locator('#basekind').selectOption('Penumbra Ring'); assert.deepEqual(await page.locator('.modcol h3 span').allInnerTexts(), ['(up to 5)', '(up to 1)']); await page.evaluate(() => [...document.querySelectorAll('#modcols input[type=checkbox]:checked:not(.modflag)')].forEach(b => b.click()));
      const mana = ringMod('+# to maximum Mana'); await page.locator(`#cb_${mana.id}`).check(); await page.locator(tier(mana.id)).selectOption('0'); assert.match(await page.locator('#picklevel').innerText(), new RegExp(`^Get a base of item level ${mana.tiers[0].ilvl} or higher\\.`)); assert.equal(await page.locator('#rarebox').isVisible(), false);
      await page.locator('#go').click(); assert.match(await page.locator('#warn').innerText(), /^Penumbra Rings only come as Rare.* paste it into the box below\.$/); assert.ok(await page.locator('#rareitem').isVisible()); await screenshot('rare-box.png', '#rarebox');
      const penumbra = REAL.penumbra, own = await page.evaluate(text => { const base = BASES['1'], item = readItem(text); return item.mods.flatMap(e => readMatches(base, e, item.told).map(f => f.m.id)); }, penumbra);
      await page.evaluate(text => { const data = new DataTransfer(); data.setData('text/plain', text); document.querySelector('#rareitem').dispatchEvent(new ClipboardEvent('paste', {clipboardData: data, bubbles: true, cancelable: true})); }, penumbra);
      assert.equal(await page.locator('#warn').innerText(), ''); assert.equal(await page.evaluate(() => mode), 'finish'); assert.equal(await page.locator(role(mana.id)).inputValue(), 'add'); assert.ok(own.length > 2 && !own.includes(mana.id)); assert.deepEqual(await page.evaluate(() => [...new Set([...document.querySelectorAll('select.rolesel')].map(r => r.value))].includes('junk')), true); assert.equal(await page.locator('#basekind').inputValue(), 'Penumbra Ring');
      await page.locator('#tab-practice').click();
      // The base is chosen here, by what it holds: free practice on it, and the mods picked for it. One that is only found as Rare is made up.
      assert.ok(await page.locator('#pgkind').isVisible()); assert.ok((await page.locator('#pgkind option').allInnerTexts()).includes('Tenebrous Ring: 1 prefix, 5 suffixes')); await page.locator('#pgkind').selectOption('Tenebrous Ring'); assert.equal(await page.locator('#pgstart').innerText(), 'Start with a Rare one');
      await page.locator('#pgstart').click(); await idle(); assert.match(await side(), /^Your practice item Tenebrous Ring Rare · Item level 82 -2 Prefix Modifiers allowed \+2 Suffix Modifiers allowed Prefixes [01] of 1 .*Suffixes [345] of 5 /); assert.match(await page.locator('#pgsaid').innerText(), /^Tenebrous Rings only come as Rare/); assert.equal(await page.locator('#note').isVisible(), false); await screenshot('practice-kind.png', '#practice');
      await page.locator('#pgpick').click(); assert.equal(await page.locator('#basekind').inputValue(), 'Tenebrous Ring'); assert.deepEqual(await page.locator('.modcol h3 span').allInnerTexts(), ['(up to 1)', '(up to 5)']);
      await page.evaluate(() => [...document.querySelectorAll('#modcols input[type=checkbox]:checked:not(.modflag)')].forEach(b => b.click())); const fire = ringMod('+#% to Fire Resistance'); await page.locator(`#cb_${fire.id}`).check(); await page.locator(tier(fire.id)).selectOption('5'); await page.locator('#leftovers').check();
      await page.locator('#go').click(); await page.locator('#raremade').click(); assert.equal(await page.evaluate(() => mode), 'finish'); assert.equal(await page.locator(role(fire.id)).inputValue(), 'add'); assert.equal(await page.locator('.tab.active').innerText(), 'Practice'); assert.equal(await page.locator('#basekind').inputValue(), 'Tenebrous Ring');
      await page.locator('#startprice').fill('5'); await page.locator('#leftovers').check(); await page.locator('#go').click(); await page.waitForFunction(() => !document.querySelector('#practice').hidden && document.querySelector('#pgfollow'), null, {timeout: 60000}); assert.match(await side(), /^Your practice item Tenebrous Ring Rare /); await screenshot('practice-made-up.png', '#practice');
      // What a thing does: a line on hover, all of it with Alt held, for what can be used, for what can't, for an omen and for a mod.
      const tip = page.locator('#pgtip'), over = async (what, more) => { await page.mouse.move(2, 2); await what.hover(); assert.ok(await tip.isVisible()); const short = await tip.innerText(); await page.keyboard.down('Alt'); await page.waitForFunction(() => !/One moment|Hold Alt/.test(document.querySelector('#pgtip').innerText)); const long = await tip.innerText(); if (more) await screenshot(more, '#practice', {hold: true}); await page.keyboard.up('Alt'); assert.match(await tip.innerText(), /Hold Alt for more$/); return [short, long]; };
      { const [short, long] = await over(page.locator('.pgtool[data-id="orb:chaos"]'), 'practice-tip.png'); assert.match(short, /^Chaos Orb\s+Takes 1 random mod off a Rare item/); assert.match(long, /it takes off[^]*%[^]*It adds one of these[^]*Omens that work with it[^]*Omen of Whittling/); }
      { const [short] = await over(page.locator('.pgoff[data-id="orb:regal"]')); assert.match(short, /This needs a Magic item/); }
      { const [short] = await over(page.locator('#practice .ip-mod').first()); assert.match(short, /(Prefix|Suffix) · T\d+ of \d+/); }
      await page.locator('.pgtab[data-group="Omens"]').click(); { const [short, long] = await over(page.locator('.pgomen[data-omen="omen:whittle"]')); assert.match(short, /takes the mod with the lowest level off/); assert.match(long, /Works with\s+Chaos Orb/); }
      await page.mouse.move(2, 2); assert.equal(await tip.isVisible(), false); await page.locator('.pgtab[data-group="Orbs"]').click();
      await page.locator('#pgbase').selectOption('3'); assert.equal(await page.locator('#pgkind').inputValue(), '', 'another kind, any base of it'); assert.equal(await page.locator('#pgstart').innerText(), 'Start with a white one');
      // Picked on this tab: the page's own list, then straight into practice. The tab stays the lit one, and the way back leaves the run as it was.
      await page.locator('#pgbase').selectOption('1'); await page.locator('#pglevel').fill('80'); await page.locator('#pgpick').click(); assert.ok(await page.locator('#modsearch').isVisible()); assert.equal(await page.locator('#practice').isVisible(), false);
      assert.equal(await page.locator('.tab.active').innerText(), 'Practice'); assert.equal(await page.locator('#go').innerText(), 'Plan and practice'); assert.equal(await page.locator('#ilvl').inputValue(), '80');
      assert.equal(await page.locator('#basekind').inputValue(), '', 'a plain ring, not the kind of the last item'); assert.deepEqual(await page.locator('.modcol h3 span').allInnerTexts(), ['(up to 3)', '(up to 3)']);
      await page.locator('#pgnopick').click(); assert.ok(await page.locator('#practice').isVisible()); assert.equal(await page.locator('#go').textContent(), 'Generate plan'); await page.locator('#pgpick').click();
      const cold = ringMod('+#% to Cold Resistance'); await page.locator('#baseprice').fill('5'); await page.locator('#leftovers').check(); await page.locator(`#cb_${cold.id}`).check(); await page.locator(tier(cold.id)).selectOption('6'); await screenshot('practice-pick.png', '#pgpicking');
      await page.locator('#go').click(); await page.waitForSelector('#pgfollow', {timeout: 60000}); assert.ok(await page.locator('#practice').isVisible()); assert.match(await page.locator('#pgoutline').innerText(), /to Cold Resistance/); assert.equal(await page.locator('.tab.active').innerText(), 'Practice');
      await screenshot('practice-start.png', '#practice');
      // A planned craft, from its plan.
      await page.locator('#tab-custom').click(); await page.locator('#freshtab').click(); await page.locator('#base').selectOption('1'); await page.locator('#modsearch').fill(''); await page.locator('#ilvl').fill('82'); await page.locator('#baseprice').fill('5'); await page.locator('#leftovers').check();
      await page.evaluate(() => [...document.querySelectorAll('#modcols input[type=checkbox]:checked:not(.modflag)')].forEach(b => b.click()));
      const life = ringMod('+# to maximum Life'); await page.locator(`#cb_${life.id}`).check(); await page.locator(tier(life.id)).selectOption('6'); await generated();
      await page.locator('#practicethis').click(); await page.waitForSelector('#pgfollow'); assert.match(await page.locator('#pgoutline').innerText(), /^The approach/);
      for (let k = 0; k < 60 && await page.locator('#pgfollow').count(); k++) { await page.locator(await page.locator('#pgkeep').count() ? '#pgkeep' : '#pgfollow').click(); await idle(); }
      await page.waitForFunction(() => /How it went/.test(document.querySelector('#pgarea').innerText), null, {timeout: 20000}); assert.match(await side(), /^Your finished item .*✓/);
      await screenshot('practice.png', '#practice'); await page.locator('#pgback').click(); assert.ok(await page.locator('#practicethis').isVisible()); assert.equal(await page.locator('#practice').isVisible(), false);
      // Off to the tab it came from: nothing there has changed. Another tab begins anew.
      await page.locator('#tab-practice').click(); await page.locator('#tab-custom').click(); assert.ok(await page.locator('#practicethis').isVisible()); assert.equal(await page.locator(`#cb_${life.id}`).isChecked(), true);
      await page.locator('#tab-practice').click(); await page.locator('#tab-perfect').click(); assert.equal(await page.evaluate(() => mode), 'perfect'); assert.equal(await page.locator('#practice').isVisible(), false);
    });
    await check('every tab is its own thing: nothing but a click on a tab changes it, and each is found again as it was left', async () => {
      const lit = () => page.locator('.tab.active').allInnerTexts(), press = text => page.evaluate(text => { const data = new DataTransfer(); data.setData('text/plain', text); document.body.dispatchEvent(new ClipboardEvent('paste', {clipboardData: data, bubbles: true, cancelable: true})); }, text);
      const life = ringMod('+# to maximum Life'), fire = ringMod('+#% to Fire Resistance'), cold = ringMod('+#% to Cold Resistance'), open = async id => { await page.locator('#tab-' + id).click(); }, clear = async id => { await open(id); await page.locator('#freshtab').click(); };
      const picks = () => page.evaluate(() => captureCraft().picks.map(p => (p.role ? p.role + ' ' : '') + p.id + ':' + p.ti).sort()), now = async () => ({picks: await picks(), level: await page.locator('#ilvl').inputValue(), base: await page.locator('#base').inputValue(), kind: await page.locator('#basekind').inputValue(), text: await page.locator('#pasteitem').inputValue(), may: await page.locator('#leftovers').isChecked(), note: await page.locator('#importreview').innerText()});
      const left = {}; for (const id of ['custom', 'perfect', 'finish']) await clear(id);
      // The same item on three tabs: wanted, wanted at its best, and in hand.
      await open('custom'); await press(copied(80, [life, 2], [fire, 6])); assert.deepEqual(await lit(), ['Custom Craft']); await page.locator('#leftovers').check(); left.custom = await now(); assert.equal(left.custom.picks.length, 2); assert.match(left.custom.note, /These are the mods you want/);
      await open('perfect'); assert.deepEqual(await picks(), []); assert.equal(await page.locator('#pasteitem').inputValue(), ''); await press(copied(81, [life, 2], [cold, 3])); assert.deepEqual(await lit(), ['Perfect Craft']); left.perfect = await now(); assert.ok(left.perfect.picks.every(p => /:0$/.test(p))); assert.equal(left.perfect.may, false);
      await open('finish'); await press(REAL.penumbra); assert.deepEqual(await lit(), ['Finish My Item']); await page.locator('#startprice').fill('7'); left.finish = await now(); assert.equal(left.finish.kind, 'Penumbra Ring'); assert.ok(left.finish.picks.every(p => /^keep /.test(p)));
      // A jewel belongs on the Jewels tab: that is said, with a button, and nothing moves. On the reference tab nothing is filled in.
      const jewelId = Object.keys(createEngine().BASES).find(id => createEngine().BASES[id].jewel), jewel = createEngine().BASES[jewelId], gem = itemText(jewel, {rarity: 'rare', mods: [{id: jewel.mods.find(m => !m.des).id, type: jewel.mods.find(m => !m.des).type, ti: 0}]}, 80);
      await open('custom'); await press(gem); assert.deepEqual(await lit(), ['Custom Craft']); assert.match(await page.locator('#pastemsg').innerText(), /^This is a jewel/); assert.deepEqual(await picks(), left.custom.picks);
      await page.locator('#pasteelsewhere').click(); assert.deepEqual(await lit(), ['Jewels']); assert.equal((await picks()).length, 1); left.jewel = await now();
      await open('ref'); await press(copied(80, [life, 2])); assert.deepEqual(await lit(), ['Currency & Omens']); assert.match(await page.locator('#note').innerText(), /^Click a tab first/);
      // Practice has its own picks, and what is made there leaves the others alone.
      await open('practice'); await press(copied(75, [cold, 4])); await page.locator('#pgmake').click(); assert.deepEqual(await lit(), ['Practice']); assert.equal((await picks()).length, 1); await page.locator('#go').click(); await page.waitForSelector('#pgfollow', {timeout: 60000}); assert.deepEqual(await lit(), ['Practice']);
      await page.locator('#pgback').click(); assert.deepEqual(await lit(), ['Practice']); assert.ok(await page.locator('.planview').isVisible()); await open('practice'); assert.ok(await page.locator('#pgfollow').isVisible());
      for (const round of [1, 2]) for (const id of ['finish', 'custom', 'jewel', 'perfect']) { await open(id); const is = await now(); if (id === 'custom') is.text = left.custom.text; assert.deepEqual(is, left[id], `${id}, visit ${round}`); if (id === 'finish') assert.equal(await page.locator('#startprice').inputValue(), '7'); }
      // The plan is there again too. "I already have it" is a button.
      await open('custom'); await page.locator('#baseprice').fill('5'); await generated(); const cost = await page.locator('#plancost').innerText(); await open('perfect'); assert.equal(await page.locator('#out').isVisible(), false); await open('custom'); assert.equal(await page.locator('#plancost').innerText(), cost);
      await open('finish'); assert.equal(await page.locator('#out').isVisible(), false); await open('custom'); await page.evaluate(text => { document.querySelector('#pasteitem').value = text; }, left.custom.text); await page.locator('#importhave').click(); assert.deepEqual(await lit(), ['Finish My Item']); assert.equal(await page.locator(role(life.id)).inputValue(), 'keep');
      // Cleared: this tab only.
      await page.locator('#freshtab').click(); assert.deepEqual(await picks(), []); assert.equal(await page.locator('#importreview').isVisible(), false); await open('custom'); assert.deepEqual(await picks(), left.custom.picks);
    });
    await check('a new item takes the place of the old one: in the paste box, in the picks and on the page with the old plan; a changed pick is said', async () => {
      const life = ringMod('+# to maximum Life'), fire = ringMod('+#% to Fire Resistance'), cold = ringMod('+#% to Cold Resistance'), locked = itemText(ring, {rarity: 'rare', mods: [{id: life.id, type: 'prefix', ti: 2, fractured: true}]}, 82) + '\n', second = copied(72, [fire, 6]);
      const into = text => page.evaluate(text => { const el = document.querySelector('#pasteitem'), data = new DataTransfer(); el.focus(); el.selectionStart = el.selectionEnd = el.value.length; data.setData('text/plain', text); if (el.dispatchEvent(new ClipboardEvent('paste', {clipboardData: data, bubbles: true, cancelable: true}))) { el.setRangeText(text); el.dispatchEvent(new Event('input', {bubbles: true})); } }, text), picks = () => page.evaluate(() => captureCraft().picks.map(p => p.id));
      await finish('1'); await into(locked); assert.deepEqual(await picks(), [life.id]); await into(second); await page.waitForTimeout(50); assert.deepEqual(await picks(), [fire.id]); assert.equal(await page.locator('#ilvl').inputValue(), '72'); assert.equal((await page.locator('#pasteitem').inputValue()).split('Rarity:').length, 2);
      await page.locator('#pasteitem').fill(locked + second); await page.locator('#pasteimport').click(); assert.match(await page.locator('#pastemsg').innerText(), /^There are two items in the box/); assert.deepEqual(await picks(), [fire.id], 'nothing is lost');
      // A plan, then another pick: said. Put back: no longer. Another item: the old plan is off the page, also after a look at another tab, and it can be brought back.
      const stale = page.locator('#stale'), plan = page.locator('#out'); await page.locator('#tab-custom').click(); await page.locator('#freshtab').click(); await page.locator('#base').selectOption('1'); await page.locator('#baseprice').fill('5'); await page.locator('#leftovers').check(); await page.locator(`#cb_${life.id}`).check(); await page.locator(tier(life.id)).selectOption('4'); await generated(); assert.equal(await stale.isVisible(), false);
      await page.locator(`#cb_${fire.id}`).check(); await stale.waitFor({timeout: 2000}); assert.ok(await plan.isVisible()); await screenshot('stale.png', '#stale'); await page.locator(`#cb_${fire.id}`).uncheck(); await stale.waitFor({state: 'hidden', timeout: 2000});
      await into(copied(80, [cold, 3])); assert.deepEqual(await picks(), [cold.id]); assert.equal(await plan.isVisible(), false); await page.locator('#tab-finish').click(); await page.locator('#tab-custom').click(); assert.equal(await plan.isVisible(), false); assert.deepEqual(await picks(), [cold.id]);
      await into(copied(80, [fire, 3])); await page.locator('#note .linkish').first().click(); assert.deepEqual(await picks(), [cold.id]);
      // Practice: nothing of the last run is there while a new one is made.
      await page.locator('#tab-practice').click(); await page.locator('#pgbase').selectOption('1'); await page.locator('#pgstart').click(); await page.waitForSelector('#practice .itempreview'); const seen = await page.evaluate(() => { document.querySelector('#pgstart').click(); return [document.querySelectorAll('#pgarea .itempreview').length, document.querySelector('#pgarea').innerText]; }); assert.deepEqual(seen, [0, 'Getting your bench ready…']); await page.waitForSelector('#practice .itempreview');
    });
    await check('the bases of the game by name, on every kind: chosen, read from a pasted item, kept with the tab, shown on the item; the plan is the same for each of them', async () => {
      const opts = sel => page.locator(sel + ' option').allInnerTexts(), all = createEngine().BASES, quiver = Object.keys(all).find(id => all[id].name === 'Quiver');
      await page.locator('#tab-custom').click(); await page.locator('#freshtab').click(); const missing = await page.evaluate(() => Object.keys(BASES).filter(id => !BASES[id].jewel && !baseItems(BASES[id]).length)); assert.deepEqual(missing, []);
      await page.locator('#base').selectOption(quiver); assert.ok(await page.locator('#basekind').isVisible()); const list = await opts('#basekind'); assert.equal(list[0], 'Any quiver'); assert.ok(list.includes('Primed Quiver (level 51): (7-10)% increased Attack Speed'), list.join(' | '));
      const wanted = all[quiver].mods.find(m => !m.des && m.name === '+# to Accuracy Rating') || all[quiver].mods.find(m => !m.des && m.type === 'prefix'); await page.locator(`#cb_${wanted.id}`).check(); await page.locator(tier(wanted.id)).selectOption(String(wanted.tiers.length - 1)); await page.locator('#leftovers').check(); await page.locator('#baseprice').fill('5');
      const cost = async name => { await page.locator('#basekind').selectOption(name); await generated(); return page.locator('#plancost').innerText(); }, plain = await cost(''); assert.equal(await cost('Primed Quiver'), plain); assert.match(await page.locator('#out .itempreview').first().innerText(), /Primed Quiver\s+\(7-10\)% increased Attack Speed/);
      await page.locator('#basekind').selectOption('Toxic Quiver'); await page.waitForTimeout(50); assert.equal(await page.locator('#stale').isVisible(), false, 'another name, the same plan'); await page.locator('#tab-perfect').click(); await page.locator('#tab-custom').click(); assert.equal(await page.locator('#basekind').inputValue(), 'Toxic Quiver');
      // A copied item says its base itself, a Magic one too.
      await page.locator('#tab-finish').click(); await page.locator('#freshtab').click(); await page.evaluate(text => { document.querySelector('#pasteitem').value = text; document.querySelector('#pasteimport').click(); }, copied(82, [ringMod('+# to maximum Life'), 6])); assert.equal(await page.locator('#base').inputValue(), '1'); assert.equal(await page.locator('#basekind').inputValue(), 'Sapphire Ring');
      // Practice: chosen there, named on the item with its own line, and still there after a step.
      await page.locator('#tab-practice').click(); await page.locator('#pgbase').selectOption(quiver); await page.locator('#pgkind').selectOption('Primed Quiver'); await page.locator('#pgstart').click(); await page.waitForSelector('#practice .itempreview'); const card = async () => (await page.locator('#practice .itempreview').innerText()).replace(/\s+/g, ' ');
      assert.match(await card(), /^Your practice item Primed Quiver Normal · Item level 8[02] Holds 3 prefixes and 3 suffixes as a Rare \(7-10\)% increased Attack Speed/); await page.locator('.pgtool[data-id="orb:alch"]').click(); await page.waitForFunction(() => /Rare · Item/.test(document.querySelector('#practice .itempreview').innerText)); assert.match(await card(), /Primed Quiver Rare .*increased Attack Speed Prefixes/); await screenshot('named-base.png', '#practice');
      await page.locator('#pgpick').click(); assert.equal(await page.locator('#basekind').inputValue(), 'Primed Quiver'); await page.locator('#pgnopick').click();
      for (const width of [1440, 900, 720]) { await page.setViewportSize({width, height: 900}); assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); } await page.setViewportSize({width: 1440, height: 1100});
    });
    await check('one base only: the box is kept with the tab and the craft, the plan never starts over and says so, and practice has no way to start over', async () => {
      const life = ringMod('+# to maximum Life'), fire = ringMod('+#% to Fire Resistance'); await page.locator('#tab-custom').click(); await page.locator('#freshtab').click(); assert.equal(await page.locator('#onebase').isChecked(), false); await page.locator('#base').selectOption('1'); await page.locator('#baseprice').fill('5'); await page.locator('#leftovers').check();
      for (const [m, t] of [[life, 2], [fire, 2]]) { await page.locator(`#cb_${m.id}`).check(); await page.locator(tier(m.id)).selectOption(String(t)); } const cost = async () => Number((await page.locator('#plancost').innerText()).replace(/[^0-9.]/g, '')); await generated(); const free = await cost();
      await page.locator('#onebase').check(); await page.locator('#stale').waitFor({timeout: 2000}); await generated(); assert.ok(await cost() > free); assert.match(await page.locator('#out').innerText(), /For your one base: this plan never starts over/); assert.doesNotMatch(await page.locator('#out .planview').innerText(), /[Ss]tart over on a fresh base/); assert.deepEqual(await page.locator('.itempreview').first().locator('.ip-side, .ip-mod .ip-text').allInnerTexts().then(l => l.map(x => x.replace(/[^A-Za-z ]/g, '').trim())), ['Prefix', 'to maximum Life', 'Suffix', 'to Fire Resistance']); await screenshot('one-base.png', '#out');
      await page.locator('#tab-perfect').click(); assert.equal(await page.locator('#onebase').isChecked(), false); await page.locator('#tab-custom').click(); assert.equal(await page.locator('#onebase').isChecked(), true); assert.equal(await page.evaluate(() => captureCraft().oneBase), true);
      await page.locator('#practicethis').click(); await page.waitForSelector('#pgfollow'); assert.equal(await page.locator('.pgtab[data-group="Start over"]').count(), 0); await page.locator('#tab-custom').click(); await page.locator('#onebase').uncheck();
    });
    await check('one base only: a much cheaper plan that can ruin it is a question, once; the answer goes for the cards, practice, a pasted item, the copied steps and the saved craft, and can be changed', async () => {
      const life = ringMod('+# to maximum Life'), fire = ringMod('+#% to Fire Resistance'), open_ = () => page.locator('#askfirst[open]').waitFor({timeout: 30000}), closed = async () => { await page.waitForTimeout(150); assert.equal(await page.locator('#askfirst[open]').count(), 0); }, words = async sel => (await page.locator(sel).first().innerText()).replace(/\s+/g, ' '), cost = () => words('#plancost'), idle = () => page.waitForFunction(() => !document.querySelector('#pgarea').getAttribute('aria-busy'));
      const setup = async () => { await page.locator('#tab-custom').click(); await page.locator('#freshtab').click(); await page.locator('#base').selectOption('1'); await page.locator('#baseprice').fill(''); await page.locator('#baseprice').blur(); await page.locator('#leftovers').uncheck(); for (const m of [life, fire]) { await page.locator(`#cb_${m.id}`).check(); await page.locator(tier(m.id)).selectOption('0'); } };
      // (With the built-in prices alone: what was typed in the scenarios before makes other plans.)
      const fresh = async typed => { await page.evaluate(text => { if (text == null) localStorage.removeItem('poe2_manual_prices'); else localStorage.setItem('poe2_manual_prices', text); }, typed); await page.reload(); await page.waitForSelector('#modcols'); }, typed = await page.evaluate(() => localStorage.getItem('poe2_manual_prices')); await page.locator('#tab-custom').click(); await page.locator('#base').selectOption('1'); const plain = await page.locator('#baseprice').inputValue(); await fresh(null);
      await setup(); assert.equal(await page.locator('#startrow').isVisible(), false); await page.locator('#onebase').check(); assert.match(await words('#startrow'), /^What it is worth to me/); await generated(); const safe = await cost(); await open_();
      assert.match(await words('#askfirst'), /^A cheaper plan, but it can ruin your only base Safe plan: about .* Riskier plan: about .* \d+% chance that it ruins your only base\. .*Fracturing Orb: .* The risk pays off if this base is worth less than about .* Keep the safe plan Take the risk$/); assert.ok((await words('#askfirst')).includes(`Safe plan: about ${safe}.`)); await page.screenshot({path: path.join(output, 'one-base-question.png')});
      for (const width of [720, 390]) { await page.setViewportSize({width, height: 800}); assert.ok(await page.evaluate(() => { const r = document.querySelector('#askfirst').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight && document.documentElement.scrollWidth <= innerWidth; }), `${width}`); } await page.setViewportSize({width: 1440, height: 1100});
      // Escape and the button that has the focus keep the safe plan. It is not asked again by itself, and not over another tab.
      assert.equal(await page.evaluate(() => document.activeElement.id), 'askno'); await page.keyboard.press('Escape'); await closed(); assert.equal(await cost(), safe); assert.match(await page.locator('#out').innerText(), /For your one base: this plan never starts over/); await page.locator('#tab-perfect').click(); await closed(); await page.locator('#tab-custom').click(); await closed(); assert.match(await words('#planriskier'), /^There is a cheaper plan that takes a risk: /); await generated(); await page.locator('#planriskier').waitFor(); await closed();
      // A pasted item: the safe plan's step for it, then the riskier one's. With the keyboard: Tab, Enter.
      const four = copied(82, [life, 0], [fire, 0], [ringMod('+# to maximum Mana'), 8], [ringMod('+# to Strength'), 7]), ask = async () => { await page.locator('#askitem').fill(four); await page.locator('#askanswer .asked').waitFor(); return words('#askanswer'); }; assert.doesNotMatch(await ask(), /Fracturing Orb|Risk/);
      await page.locator('#seerisk').click(); await open_(); await page.keyboard.press('Tab'); await page.keyboard.press('Enter'); await page.locator('#planrisk').waitFor(); await closed(); assert.notEqual(await cost(), safe); assert.match(await words('#planrisk'), /^\d+% chance that this plan ruins your only base\./); assert.ok((await words('#plansafer')).includes(safe)); assert.doesNotMatch(await page.locator('#out').innerText(), /has no step that can ruin|[Ss]tart over/); assert.match(await ask(), /^Use Fracturing Orb .* ⚠ Risk: 50% of the time this ruins your item for good\./); await screenshot('one-base-risky.png', '.planhead');
      await page.evaluate(() => { const f = document.querySelector('.everycard'); if (f) f.open = true; }); await page.locator('.card.risky').first().scrollIntoViewIfNeeded(); assert.match(await words('.card.risky .ruins'), /^⚠ Risk: \d+% of the time this ruins your item for good\.$/); await screenshot('one-base-red-card.png', ':nth-match(.card.risky, 1)'); assert.ok(await page.locator('.card.ruined').isVisible()); const copiedSteps = await page.evaluate(() => planToText()); assert.match(copiedSteps, /Riskier plan: \d+% chance that it ruins your only base\./); assert.match(copiedSteps, /RISK: /); for (const width of [720, 390]) { await page.setViewportSize({width, height: 900}); assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${width}`); } await page.setViewportSize({width: 1440, height: 1100});
      // Practice: no means that nothing is used. A ruined item is the end, and there is a new try.
      const risky = await cost(), chance = await page.evaluate(() => captureCraft().risky); assert.ok(chance > 0.3); await page.evaluate(() => scrollTo(0, 0)); await page.locator('#practicethis').click(); await page.waitForSelector('#pgfollow'); assert.equal(await page.locator('.pgtab[data-group="Start over"]').count(), 0); const spent = () => words('.pgsidecol .shoptotal'), step = async () => { await page.locator(await page.locator('#pgkeep').count() ? '#pgkeep' : '#pgfollow').click(); await idle(); await page.waitForTimeout(10); return await page.locator('#askfirst[open]').count() > 0; };
      let ruined = false, no = 0; for (let n = 0; n < 900 && !ruined; n++) { if (!await step()) continue; if (!no++) { assert.match(await words('#askfirst'), /^This can ruin your only item Fracturing Orb ⚠ Risk: \d+% of the time this ruins your item for good\. On your item now, it locks one of these: .* If you don't, nothing is used\. Don't do it Do it$/); await page.screenshot({path: path.join(output, 'one-base-practice.png')}); const was = await spent(); await page.keyboard.press('Escape'); await closed(); assert.equal(await spent(), was); continue; }
        await page.locator('#askyes').click(); await closed(); await idle(); ruined = await page.locator('#pgretry').count() > 0; if (!ruined) { await page.locator('#pgnew').click(); await idle(); } }
      assert.ok(ruined); await page.waitForTimeout(100); assert.match(await words('#practice'), /Your item is ruined .* the craft ends here\. .*Ruined after \d+ steps?\./); await screenshot('one-base-ruined.png', '#practice'); await page.locator('#pgretry').click(); await idle(); assert.match(await spent(), /in 0 steps/);
      // An item that the plan never comes to gets a plan of its own, for the same one base, and the way back is to the riskier plan, without a question.
      await page.locator('#pgback').click(); await page.locator('#askitem').fill(itemText(ring, {rarity: 'rare', mods: [{id: life.id, type: 'prefix', ti: 0}, {id: fire.id, type: 'suffix', ti: 0}, {id: ringMod('+# to maximum Mana').id, type: 'prefix', ti: 8, crafted: true}]}, 82)); await page.locator('#askanswer .asked').waitFor(); await page.locator('#askanswer .askfinish').click(); await page.waitForFunction(() => lastPlanned && lastPlanned.ctx.craft.mode === 'finish' && document.querySelector('.planview, .planoutcome'), null, {timeout: 60000}); assert.equal(await page.locator('#onebase').isChecked(), true); assert.equal(await page.evaluate(() => captureCraft().risky), undefined); await page.waitForTimeout(600); if (await page.locator('#askfirst[open]').count()) await page.locator('#askno').click();
      await page.locator('#backplan').click(); await page.locator('#planrisk').waitFor({timeout: 30000}); await closed(); assert.equal(await cost(), risky); await page.locator('#practicethis').click(); await page.waitForSelector('#pgfollow');
      // The saved craft is the riskier plan again. A code asks first, and one from before all this loads as it did.
      await page.locator('#pgback').click(); assert.equal(await cost(), risky); await page.locator('#saves summary').click(); await page.locator('#craftname').fill('one base'); await page.locator('#savecraft').click(); const code = await page.evaluate(() => craftCode()); await page.locator('#freshtab').click(); await page.locator('#savedlist').selectOption('one base'); await page.locator('#loadcraft').click(); await page.locator('#planrisk').waitFor({timeout: 30000}); await closed(); assert.equal(await cost(), risky);
      await page.locator('#freshtab').click(); await page.locator('#importbox').fill(code); await page.locator('#importbtn').click(); await open_(); assert.match(await words('#askfirst'), /This craft was saved with the riskier plan\./); await page.locator('#askno').click(); await closed(); assert.equal(await cost(), safe); assert.equal(await page.evaluate(() => captureCraft().risky), undefined);
      const older = await page.evaluate(() => { const c = captureCraft(); delete c.oneBase; delete c.risky; delete c.startPrice; return btoa(unescape(encodeURIComponent(JSON.stringify(c)))); }); await page.locator('#importbox').fill(older); await page.locator('#importbtn').click(); await page.waitForFunction(() => !document.querySelector('#onebase').checked && document.querySelector('.planview')); await closed(); assert.equal(await page.locator('#startrow').isVisible(), false);
      // Nothing is sure: the page asks what the base is worth, and then whether to take the risk.
      await setup(); await page.locator('#onebase').check(); await page.locator(flag(life.id, 'mustFracture')).check(); await page.locator('#go').click(); await page.locator('#out .typeworth').waitFor({timeout: 30000}); assert.match(await page.locator('#out').innerText(), /No safe plan for one base/); await page.locator('#out .typeworth').click(); assert.equal(await page.evaluate(() => document.activeElement.id), 'startprice'); await page.keyboard.type('50'); await page.locator('#go').click(); await open_(); assert.match(await words('#askfirst'), /^No plan is sure to work on one base\. Take a risk\?/); await page.locator('#askyes').click(); await page.locator('#planrisk').waitFor(); assert.match(await words('#plansafer'), /^No plan is sure to work here\. Don't take the risk$/); await page.locator('#takesafe').click(); assert.match(await page.locator('#out').innerText(), /No safe plan for one base/); assert.ok(await page.locator('#seerisk').isVisible());
      // (What was typed before this scenario is there again for the next one: the prices, and what a plain ring costs.)
      await page.locator('#onebase').uncheck(); await page.locator('#freshtab').click(); await fresh(typed); await page.locator('#tab-custom').click(); await page.locator('#base').selectOption('1'); await page.locator('#baseprice').fill(plain); await page.locator('#baseprice').blur(); assert.equal(await page.locator('#baseprice').inputValue(), plain);
    });
    await check('"Must be fractured" shows on a picked mod and on one that stays and is not fractured, works with the keyboard, fits a narrow window, and the plan says it', async () => {
      await finish('1'); const life = ringMod('+# to maximum Life').id, seen = async name => page.locator(flag(life, name)).isVisible(), by = {};
      for (const r of ['none', 'keep', 'junk', 'up', 'add']) { await page.locator(role(life)).selectOption(r); by[r] = [await seen('fractured'), await seen('mustFracture')]; } assert.deepEqual(by, {none: [false, false], keep: [true, true], junk: [true, false], up: [true, true], add: [false, true]});
      await page.locator(role(life)).selectOption('keep'); await page.locator(flag(life, 'fractured')).check(); assert.equal(await seen('mustFracture'), false); await page.locator(role(life)).selectOption('add'); assert.equal(await seen('fractured'), true, 'a tick that has to go stays in sight'); await page.locator(flag(life, 'fractured')).uncheck(); assert.equal(await seen('fractured'), false);
      await page.locator('#tab-custom').click(); await page.locator('#freshtab').click(); await page.locator('#base').selectOption('1'); assert.equal(await seen('mustFracture'), false); await page.locator(`#cb_${life}`).check(); assert.equal(await seen('mustFracture'), true);
      await page.locator(flag(life, 'mustFracture')).focus(); await page.keyboard.press('Space'); assert.deepEqual(await page.evaluate(() => selected().map(m => !!m.mustFracture)), [true]); assert.match(await page.locator('#picks').innerText(), /🔒 fractured/);
      await page.setViewportSize({width: 390, height: 900}); assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); await page.locator(flag(life, 'mustFracture')).scrollIntoViewIfNeeded(); await page.screenshot({path: path.join(output, 'must-fracture-390.png')}); await page.setViewportSize({width: 1440, height: 1100});
      await page.locator(`${tier(life)}`).selectOption('7'); await page.locator('#go').click(); await page.locator('.planview, .planoutcome').first().waitFor({timeout: 60000}); assert.match(await page.locator('#out').innerText(), /(to be )?fractured/); await page.screenshot({path: path.join(output, 'must-fracture-plan.png')});
    });
    await check('a mod that has to be on the item says so on the card; an old guide is not left on the Practice tab; the skills a base can come with are folded', async () => {
      const fire = ringMod('+#% to Fire Resistance'), cold = ringMod('+#% to Cold Resistance'), life = ringMod('+# to maximum Life'), fresh = async mods => { await page.locator('#tab-custom').click(); await page.locator('#freshtab').click(); await page.locator('#base').selectOption('1'); await page.locator('#baseprice').fill('5'); await page.locator('#leftovers').check(); for (const m of mods) { await page.locator(`#cb_${m.id}`).check(); await page.locator(tier(m.id)).selectOption('6'); } };
      const card = async () => (await page.locator('.itempreview').first().locator('.ip-body').innerText()).replace(/\s+/g, ' ');
      await fresh([fire, cold]); await page.locator('#atleast').selectOption('1'); await generated(); assert.match(await card(), /^Any 1 of these:/); assert.doesNotMatch(await card(), /must have/);
      await page.locator(`.modflag[data-flag="must"][data-id="${fire.id}"]`).check(); await generated(); assert.match(await card(), /^The ones marked “must have”\. The others are extra:/); assert.match(await card(), /Fire Resistance must have/); assert.doesNotMatch(await card(), /Cold Resistance must have/);
      // Practice on one plan, then another plan: the first one's steps are gone, and the new one can be started.
      await page.locator('#practicethis').click(); await page.waitForSelector('#pgfollow'); await fresh([life]); await generated(); await page.locator('#tab-practice').click(); assert.equal(await page.locator('#pgfollow').count(), 0); assert.match(await page.locator('#pgsaid').innerText(), /You made a new plan/); await page.locator('#pgplan').click(); await page.waitForSelector('#pgfollow'); await page.waitForFunction(() => /maximum Life/.test(document.querySelector('#practice').innerText)); assert.doesNotMatch(await page.locator('#practice').innerText(), /This plan is gone/);
      await page.locator('#tab-custom').click(); await page.locator('#tab-practice').click(); assert.equal(await page.locator('#pgfollow').count(), 1, 'a plan that is still there stays');
      const amulet = await page.evaluate(() => Object.keys(BASES).find(k => BASES[k].name === 'Amulet')); await page.locator('#pgbase').selectOption(amulet); await page.locator('#pgkind').selectOption('Lament Amulet'); await page.locator('#pgstart').click(); await page.waitForSelector('#practice .ip-own details'); const own = await page.locator('#practice .ip-own').innerText(); assert.match(own, /-1 Prefix Modifier allowed/); assert.match(own, /Comes with one of 42 skills/); assert.doesNotMatch(await page.locator('#practice').innerHTML(), /\{variant/);
    });
    await check('restoring a non-default base across the gear and jewel lists keeps its modifiers', async () => {
      const open = id => page.locator('#tab-' + id).click();
      const fresh = async id => { await open(id); await page.locator('#freshtab').click(); };
      const state = () => page.evaluate(() => {
        const {base, kind, ilvl, picks} = captureCraft();
        return {base, kind, ilvl, picks};
      });
      await fresh('custom');
      await page.locator('#base').selectOption({label: 'Amulet'});
      await page.locator('#basekind').selectOption('Penumbra Amulet');
      await page.locator('#ilvl').fill('79');
      await page.locator('#cb_5696').check();
      const gear = await state();
      await fresh('jewel');
      await page.locator('#base').selectOption({label: 'Sapphire'});
      await page.locator('#modcols input[type=checkbox]:not(.modflag)').first().check();
      const jewel = await state();
      assert.equal(gear.picks.length, 1);
      assert.equal(jewel.picks.length, 1);
      for (const [tab, expected] of [['custom', gear], ['jewel', jewel]]) {
        await open(tab);
        assert.deepEqual(await state(), expected);
      }
      // Imported flags and exact base selection must survive the same round trip.
      await fresh('finish');
      await page.locator('#pasteitem').fill(REAL.amulet);
      await page.locator('#pasteimport').click();
      const imported = await state();
      assert.ok(imported.picks.some(p => p.fractured));
      await open('jewel');
      await open('finish');
      assert.deepEqual(await state(), imported);
    });
    console.log(`Browser smoke complete: ${completed.length} scenarios passed.`);
  } catch (error) {
    console.error(`Browser smoke failed after ${completed.length} completed scenarios:`, error);
    if (page) {
      try { await page.screenshot({path: path.join(output, 'failure.png')}); }
      catch (_) { /* Browser launch failures have no page to capture. */ }
    }
    process.exitCode = 1;
  } finally {
    if (browser) await browser.close();
  }
})();
