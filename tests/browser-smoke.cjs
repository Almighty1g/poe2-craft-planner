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
    await page.locator('#tab-finish').click();
    await page.locator('#base').selectOption(base);
    await page.locator('#modsearch').fill('');
    await page.locator('#ilvl').fill('82');
    await page.locator('#rarity').selectOption('rare');
  }
  async function paste(text) {
    if (!(await page.locator('#pasteitem').isVisible())) await page.locator('#pasteitembtn').click();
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
  async function screenshot(name, target) {
    if (target) await page.locator(target).scrollIntoViewIfNeeded();
    else await page.evaluate(() => window.scrollTo(0, 0));
    const destination = path.join(output, name);
    await page.screenshot({path: destination});
    console.log(`SCREENSHOT ${destination}`);
  }
  async function expensiveCraft() {
    await page.locator('#tab-perfect').click();
    await page.locator('#base').selectOption('2');
    await page.locator('#modsearch').fill('');
    await page.locator('#ilvl').fill('82');
    for (const id of ['5724', '5725', '5069', '5049', '5050', '5055']) {
      await page.locator(`#cb_${id}`).check();
    }
    await page.locator('#go').click();
    await page.locator('#cancelsim').waitFor({state: 'visible', timeout: 3000});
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
      // The fixture has no new target; its expected validation message is not a simulation failure.
      assert.match(await page.locator('#warn').innerText(), /Tag the mods already on your item/);
    });

    await check('unknown lines and unmatched tiers require visible, explicit resolution', async () => {
      await finish();
      await paste(item(['+999 to maximum Life', '18% increased Rarity of Items found', '42% increased Imaginary Luck']));
      assert.equal(await page.locator(tier('5042')).inputValue(), '-1');
      assert.equal(await page.locator(role('5057')).inputValue(), 'none');
      assert.equal(await page.locator(role('5058')).inputValue(), 'none');
      await select('5037', 'add');
      await page.locator('#go').click();
      assert.match(await page.locator('#warn').innerText(), /Resolve every imported line/);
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

    await check('fractured removal is rejected before any simulation starts', async () => {
      await finish();
      await select('5034', 'junk');
      await page.locator(flag('5034', 'fractured')).check();
      const before = await page.evaluate(() => window.__smokeRuns.length);
      await page.locator('#go').click();
      assert.match(await page.locator('#warn').innerText(), /fractured modifier cannot be removed/);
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
      await oil.locator('input').fill('5'); await oil.locator('input').press('Tab');
      await page.waitForFunction(() => activeSimulation === null && document.querySelector('.planview .step'), null, {timeout: 30000});
      assert.equal(await page.locator('.planview .step .unsure').count(), 2);
      assert.match(await page.locator('.planview').innerText(), /Use Sanguar Oil on the tier just below/);
      assert.match(await page.locator('#out > .shoplist').last().innerText(), /Sanguar Oil/);
      await screenshot('upgrading-forgemark.png', '.planview');
    });

    await check('Cancel stays responsive and the settled old run cannot overwrite the cancellation', async () => {
      await expensiveCraft();
      const before = Date.now();
      await page.locator('#cancelsim').click({timeout: 2000});
      assert(Date.now() - before < 2000, 'Cancel did not respond within two seconds');
      await page.waitForFunction(() => window.__smokeRuns.every(run => run.settled), null, {timeout: 10000});
      assert.match(await page.locator('#out').innerText(), /Simulation cancelled/);
      assert.equal(await page.evaluate(() => activeSimulation === null), true);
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
