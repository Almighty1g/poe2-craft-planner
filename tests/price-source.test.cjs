'use strict';
// Synthetic responses only: these tests never touch the network.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const S = require('../price-source.js');
const LG = 'Conquerors of Wraeclast';
const page = (rows, core = {}) => ({core: {primary: 'divine', rates: {exalted: 300, chaos: 25}, ...core},
  items: rows.map(([n], i) => ({id: 'i' + i, name: n})), lines: rows.map(([, v], i) => ({id: 'i' + i, primaryValue: v}))});
function setup({answer, file, start = 1e12} = {}) {
  const cacheFile = file || path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'prices-')), 'c.json');
  const t = {now: start, calls: [], gaps: [], cacheFile};
  t.src = S.createPriceSource({cacheFile, now: () => t.now, sleep: async ms => { t.gaps.push(ms); }, userAgent: 'test-agent',
    fetch: async (url, o) => { t.calls.push({url, o}); const a = answer(url, t.calls.length);
      return {status: a.status || 200, ok: !a.status || a.status < 300, json: async () => { if (a.bad) throw SyntaxError('html'); return a.json; }}; }});
  return t;
}
const typeOf = u => new URL(u).searchParams.get('type');
const good = u => ({json: page(typeOf(u) === 'Currency' ? [['Divine Orb', 1], ['Chaos Orb', 0.04]] : [[typeOf(u) + ' thing', 0.5]])});

test('prices are converted from Divine to Exalted, with exchange rates', () => {
  const r = S.parseOverview(page([['Orb of Annulment', 0.4], ['Chaos Orb', 0.04]]));
  assert.deepEqual(r.prices, {'Orb of Annulment': 120, 'Chaos Orb': 12});
  assert.deepEqual(r.rates, {divine: 300, chaos: 12});
});
test('Standard is quoted in Exalted: the prices are taken as they are, and the rates are turned round', () => {
  // The shape of the feed for Standard: one Exalted buys 0.04 Divine and 1.6 Chaos.
  const standard = rows => page(rows, {primary: 'exalted', rates: {divine: 0.04, chaos: 1.6}}), r = S.parseOverview(standard([['Orb of Annulment', 120], ['Divine Orb', 25], ['Chaos Orb', 0.625]]));
  assert.deepEqual(r.prices, {'Orb of Annulment': 120, 'Divine Orb': 25, 'Chaos Orb': 0.625});
  assert.deepEqual(r.rates, {divine: 25, chaos: 0.625});
  // The same market quoted in Divine gives the same prices and rates.
  const league = S.parseOverview(page([['Orb of Annulment', 4.8], ['Divine Orb', 1], ['Chaos Orb', 0.025]], {rates: {exalted: 25, chaos: 40}}));
  assert.deepEqual(league.rates, r.rates); for (const [name, ex] of Object.entries(r.prices)) assert.ok(Math.abs(league.prices[name] - ex) < 1e-9, name);
  // How many were traded does not depend on the unit: the value traded over the price.
  const traded = standard([['Flesh Catalyst', 20]]); traded.lines[0].volumePrimaryValue = 300; assert.deepEqual(S.parseOverview(traded).traded, {'Flesh Catalyst': 15});
  // Without the rates that this unit needs it is an unknown format, as before.
  for (const rates of [{}, {divine: 0.04}, {chaos: 1.6}, {divine: 0, chaos: 1.6}, {exalted: 25, chaos: 40}]) assert.throws(() => S.parseOverview(page([['A', 1]], {primary: 'exalted', rates})), /unknown price format/);
});
test('a whole pass for Standard: every category in Exalted, and the rates come from the Currency list', async () => {
  const standard = u => ({json: page(typeOf(u) === 'Currency' ? [['Divine Orb', 25], ['Chaos Orb', 0.625]] : typeOf(u) === 'Expedition' ? [] : [[typeOf(u) + ' thing', 7]], {primary: 'exalted', rates: {divine: 0.04, chaos: 1.6}})});
  const t = setup({answer: standard}), r = await t.src.prices('Standard');
  assert.equal(r.error, undefined); assert.deepEqual(r.missed, []); assert.deepEqual(r.rates, {divine: 25, chaos: 0.625});
  assert.equal(r.byName['Divine Orb'], 25); assert.equal(r.byName['Breach thing'], 7); assert.equal(Object.keys(r.byName).length, S.CATEGORIES.length);      // (the empty category adds nothing)
});
test('unknown formats are refused and bad lines are dropped, never used', () => {
  for (const bad of [null, {}, {core: {}, lines: []}, page([['A', 1]], {primary: 'chaos'}), page([['A', 1]], {rates: {exalted: 0, chaos: 1}}),
    page([['A', 1]], {rates: {exalted: 1}}), page([['A', 0], ['B', -1], ['C', '5'], ['D', NaN], ['E', Infinity], ['F', 1e300]])]) assert.throws(() => S.parseOverview(bad));
  assert.deepEqual(Object.keys(S.parseOverview(page([['<img src=x>', 1], ['__proto__', 1], ['x'.repeat(99), 1], ['Good Orb', 1]])).prices), ['Good Orb']);
  assert.deepEqual(S.parseOverview(page([])), {prices: {}, traded: {}, rates: null, pictures: {}});
});
test('one pass asks once per category, spaced out, with an honest agent; then the cache answers for an hour, even after a restart', async () => {
  const t = setup({answer: good}), r = await t.src.prices(LG);
  assert.equal(r.error, undefined); assert.equal(r.byName['Chaos Orb'], 12); assert.equal(r.ts, t.now);
  assert.deepEqual(t.calls.map(c => typeOf(c.url)), S.CATEGORIES);
  assert.equal(t.gaps.length, S.CATEGORIES.length - 1); assert.ok(t.gaps.every(g => g >= 500));
  assert.equal(t.calls[0].o.headers['User-Agent'], 'test-agent');
  t.now += S.FRESH_MS - 1; assert.equal((await t.src.prices(LG)).cached, true);
  const again = setup({answer: good, file: t.cacheFile, start: t.now});
  assert.equal((await again.src.prices(LG)).cached, true); assert.equal(again.calls.length, 0);
  t.now += 1; await t.src.prices(LG); assert.equal(t.calls.length, 2 * S.CATEGORIES.length);
});
test('the button may refresh early, but not in a burst', async () => {
  const t = setup({answer: good}); await t.src.prices(LG); const n = t.calls.length;
  await t.src.prices(LG, {force: true}); assert.equal(t.calls.length, n);
  t.now += S.BUTTON_MS; await t.src.prices(LG, {force: true}); assert.equal(t.calls.length, 2 * n);
});
for (const status of [403, 429]) test(`${status} stops at once, stays stopped across a restart and the button, and keeps old prices`, async () => {
  let deny = false; const t = setup({answer: u => deny ? {status} : good(u)});
  await t.src.prices(LG); const first = t.now, n = t.calls.length; deny = true; t.now += S.FRESH_MS;
  const r = await t.src.prices(LG);
  assert.equal(t.calls.length, n + 1); assert.equal(r.error, 'refused'); assert.equal(r.byName['Chaos Orb'], 12); assert.equal(r.ts, first);
  const u = setup({answer: good, file: t.cacheFile, start: t.now + S.REFUSED_MS - 1});
  assert.equal((await u.src.prices(LG, {force: true})).error, 'refused'); await u.src.prices('Standard'); await u.src.leagues(); assert.equal(u.calls.length, 0);
  u.now += 1; assert.equal((await u.src.prices(LG)).error, undefined);
});
test('a refusal part way through keeps what arrived and stops', async () => {
  const t = setup({answer: (u, i) => i === 3 ? {status: 429} : good(u)}), r = await t.src.prices(LG);
  assert.equal(t.calls.length, 3); assert.equal(r.error, 'refused'); assert.equal(r.byName['Ritual thing'], 150); assert.equal(r.byName['Essences thing'], undefined);
});
test('one failed category keeps its old prices with their old time', async () => {
  let bad = false; const t = setup({answer: u => bad && typeOf(u) === 'Ritual' ? {status: 500} : good(u)});
  await t.src.prices(LG); const old = t.now; bad = true; t.now += S.FRESH_MS; const r = await t.src.prices(LG);
  assert.deepEqual(r.missed, ['Ritual']); assert.equal(r.times['Ritual thing'], old); assert.equal(r.times['Chaos Orb'], t.now);
});
test('a web page instead of data fails cleanly and waits before trying again', async () => {
  const t = setup({answer: () => ({bad: true})}), r = await t.src.prices(LG);
  assert.equal(r.error, 'failed'); assert.deepEqual(r.byName, {}); assert.equal(t.calls.length, 1);
  await t.src.prices(LG, {force: true}); assert.equal(t.calls.length, 1);
  t.now += S.RETRY_MS; await t.src.prices(LG); assert.equal(t.calls.length, 2);
});
test('two calls at once share one download', async () => {
  const t = setup({answer: good}); await Promise.all([t.src.prices(LG), t.src.prices(LG, {force: true}), t.src.prices(LG)]);
  assert.equal(t.calls.length, S.CATEGORIES.length);
});
test('leagues: public ones only, current first, built-in list when the site is unavailable', async () => {
  const t = setup({answer: () => ({json: {economyLeagues: [{name: 'New League', isPrivate: false}, {name: 'Secret', isPrivate: true}, {name: 'Standard'}]}})});
  assert.deepEqual(await t.src.leagues(), [{Value: 'New League', IsCurrent: true}, {Value: 'Standard', IsCurrent: false}]);
  await t.src.leagues(); assert.equal(t.calls.length, 1);
  assert.deepEqual((await setup({answer: () => ({bad: true})}).src.leagues()).map(l => l.Value), S.DEFAULT_LEAGUES);
});
test('the packaged app includes the price source', () => {
  assert.ok(require('../package.json').build.files.includes('price-source.js'));
});

test('how many were traded comes from the value traded, survives a restart, and is dropped when the feed drops it', async () => {
  const {parseOverview} = require('../price-source.js');
  const feed = v => ({core: {primary: 'divine', rates: {exalted: 300, chaos: 25}}, items: [{id: 'a', name: 'Omen A'}, {id: 'b', name: 'Omen B'}],
    lines: [{id: 'a', primaryValue: 0.01, volumePrimaryValue: v}, {id: 'b', primaryValue: 2}]});
  const got = parseOverview(feed(4.2));
  assert.ok(Math.abs(got.traded['Omen A'] - 420) < 1e-9); assert.ok(!('Omen B' in got.traded)); assert.equal(got.prices['Omen B'], 600);
  for (const bad of [0, -1, NaN, '7', null]) assert.ok(!('Omen A' in parseOverview(feed(bad)).traded), String(bad));
});
test('pictures: only the addresses the feed gives on its own picture host, each fetched once, kept on disk, and none after a refusal', async () => {
  const at = n => `https://assets.poe.ninja/poe2/items/stackablecurrency/${n}.webp`, webp = Buffer.concat([Buffer.from('RIFF\0\0\0\0WEBP'), Buffer.alloc(20)]);
  const items = [['Chaos Orb', at('chaos')], ['Orb of Annulment', at('annul')], ['Regal Orb', 'https://example.com/a.webp'], ['Exalted Orb', at('page')], ['Orb of Alchemy', at('huge')], ['Vaal Orb', 'javascript:alert(1)']];
  const feed = page(items.map(([n]) => [n, 1])); feed.items.forEach((it, i) => { it.image = items[i][1]; });
  assert.deepEqual(Object.keys(S.parseOverview(feed).pictures), ['Chaos Orb', 'Orb of Annulment', 'Exalted Orb', 'Orb of Alchemy']);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pictures-')), calls = []; let refuse = false;
  const make = () => S.createPriceSource({cacheFile: path.join(dir, 'c.json'), pictureFile: path.join(dir, 'p.json'), now: () => 1e12, sleep: async () => {}, userAgent: 'test-agent', fetch: async url => { calls.push(url); if (refuse) return {status: 429, ok: false};
    if (!url.startsWith('https://assets.')) return {status: 200, ok: true, json: async () => /type=Currency/.test(url) ? feed : page([['Other thing', 1]])};
    const body = /page/.test(url) ? Buffer.from('<html>not a picture</html>') : /huge/.test(url) ? Buffer.concat([webp, Buffer.alloc(200 * 1024)]) : webp; return {status: 200, ok: true, arrayBuffer: async () => body.buffer.slice(body.byteOffset, body.byteOffset + body.length)}; }});
  const src = make(); assert.deepEqual(await src.pictures(['Chaos Orb']), {}, 'nothing is known before the prices'); await src.prices(LG); calls.length = 0;
  const got = await src.pictures(['Chaos Orb', 'Orb of Annulment', 'Regal Orb', 'Exalted Orb', 'Orb of Alchemy', 'No such orb', 7, '<b>']); assert.deepEqual(Object.keys(got), ['Chaos Orb', 'Orb of Annulment']); assert.match(got['Chaos Orb'], /^data:image\/webp;base64,/);
  assert.deepEqual(calls, [at('chaos'), at('annul'), at('page'), at('huge')]); calls.length = 0; assert.deepEqual(Object.keys(await src.pictures(['Chaos Orb'])), ['Chaos Orb']); assert.deepEqual(Object.keys(await make().pictures(['Orb of Annulment'])), ['Orb of Annulment']); assert.deepEqual(calls, []);
  refuse = true; assert.deepEqual(await src.pictures(['Exalted Orb', 'Orb of Alchemy']), {}); assert.equal(calls.length, 1); await src.pictures(['Exalted Orb']); assert.equal(calls.length, 1, 'no more requests after a refusal');
});
