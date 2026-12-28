'use strict';
// Patch 1.0.1 (23 December 2026) in the planner. Craft of Exile's file is from before it, so build_data.py puts in what changed:
//   - 22 value ranges on rings and amulets: the game's own tables (client 1.0.1.2.2), which agree with the patch notes line by line;
//   - three changes to how often a modifier appears, which only the notes give ("25% more often"): the weights are multiplied, the
//     modifiers are marked, and a plan that rolls for one of them says what its odds rest on;
//   - two essences.
// "Existing items can be updated by using a Divine Orb", so an item can still show the old range: each tier keeps it ("was"), and the
// reader says which numbers it saw.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const {spawnSync} = require('node:child_process');
const {createEngine} = require('../engine.cjs');
const {page, plain} = require('./support/page-kit.cjs'), {REAL, itemText} = require('./support/item-text.cjs'), {asker} = require('./support/paste-along.cjs');
const {MARKETS} = require('./support/markets.cjs'), {setPrices} = require('./support/fixed-prices.cjs'), {prng} = require('./support/random-crafts.cjs');
const bridge = require('./checker/bridge.cjs');

const repo = path.resolve(__dirname, '..'), SHIFT = Number(process.env.POE2_CHECK_SEED || 0) * 1000003;
const E = createEngine(), named = (X, name) => Object.values(X.BASES).find(b => b.name === name), mod = (base, name, side) => base.mods.find(m => m.name === name && !m.des && !m.essOnly && !m.blood && (!side || m.type === side));
const DAMAGE = ['Fire', 'Cold', 'Lightning', 'Chaos'].map(x => `#% increased ${x} Damage`), SPELL = '#% increased Spell Damage', CAST = '#% increased Cast Speed', REGEN = '# Life Regeneration per second';
const short = text => text.replace(/% .*$| .*$/, '');

test('the data: 22 ranges on rings and amulets as the game has them now, each with the range from before', () => {
  const ring = named(E, 'Ring'), amulet = named(E, 'Amulet'), tiers = (base, name) => plain(mod(base, name).tiers.map(t => [t.ilvl, short(t.val), t.was ? short(t.was) : null]));
  assert.deepEqual(tiers(amulet, SPELL), [[75, '42–48', '39–45'], [60, '35–41', '33–38'], [46, '29–34', '27–32'], [33, '24–28', '21–26'], [16, '19–23', '15–20'], [1, '14–18', '9–14']]);
  // On rings the lower four of the six tiers; the notes do not name the upper two, and the tables have them unchanged.
  for (const name of DAMAGE) assert.deepEqual(tiers(ring, name), [[75, '35–40', null], [65, '29–34', null], [46, '24–28', '23–28'], [33, '19–23', '18–22'], [16, '15–18', '13–17'], [8, '12–14', '8–12']], name);
  // No other tier of any base has a range from before, and each old text is the modifier's own with the old numbers.
  const all = Object.values(E.BASES).flatMap(b => b.mods.flatMap(m => m.tiers.filter(t => t.was).map(t => [b.name, m.name, t.was, t.val])));
  assert.equal(all.length, 22); assert.ok(all.every(([base, name, was, val]) => (base === 'Ring' ? DAMAGE.includes(name) : base === 'Amulet' && name === SPELL) && was !== val && was.replace(/[\d.]+–[\d.]+/, '#') === name));
  // The amulet's own text again: what the owner's item shows is the first tier.
  assert.equal(mod(amulet, SPELL).tiers[0].val, '42–48% increased Spell Damage');
});

test('the data: three kinds of modifier appear more or less often by the notes; their weights are multiplied and they are marked', () => {
  const rows = Object.values(E.BASES).flatMap(b => b.mods.filter(m => m.w101).map(m => [b.name, m.name, m.w101, [...new Set(m.tiers.map(t => t.weight))].join()])).sort();
  assert.deepEqual(plain(rows), [['Amulet', REGEN, 0.8, '800'], ['Amulet', CAST, 1.25, '1000'], ['Ring', REGEN, 0.8, '800'], ['Ring', CAST, 1.25, '1250'], ...DAMAGE.map(name => ['Ring', name, 1.5, '750'])].sort());
  // (The file's own weights: 1000 and 800 for Cast Speed, 500 for the four kinds of damage, 1000 for Life Regeneration.)
  assert.ok(Object.values(E.BASES).every(b => b.jewel || b.name === 'Ring' || b.name === 'Amulet' || !b.mods.some(m => m.w101)));
});

test('the data: Essence of the Sanguar on wands and staves, Bloodbound Essence on martial weapons; each a suffix of level 63 that swaps in on a Rare item', () => {
  const have = name => Object.values(E.BASES).filter(b => b.mods.some(m => (m.ess || []).some(e => e.n === name))).map(b => b.name).sort();
  assert.deepEqual(plain(have('Essence of the Sanguar')), Object.values(E.BASES).map(b => b.name).filter(n => /(Wand|Staff)$/.test(n) && n !== 'Warstaff').sort()); assert.equal(have('Essence of the Sanguar').length, 12);
  assert.deepEqual(plain(have('Bloodbound Essence')), ['Bow', 'Crossbow', 'Dagger', 'Flail', 'One Hand Axe', 'One Hand Mace', 'One Hand Sword', 'Spear', 'Talisman', 'Two Hand Axe', 'Two Hand Mace', 'Two Hand Sword', 'Warstaff']);
  for (const [essence, base, text] of [['Essence of the Sanguar', 'Wand', '20–30% of Damage Dealt'], ['Bloodbound Essence', 'Bow', '21–27% of Damage Dealt']]) {
    const m = named(E, base).mods.find(x => (x.ess || []).some(e => e.n === essence));
    assert.deepEqual(plain([m.type, m.essOnly, m.groups, m.tiers.length, m.tiers[0].ilvl, m.tiers[0].weight, m.ess]), ['suffix', true, ['CorruptedBloodFromAmbush'], 1, 63, 0, [{n: essence, lvl: 63, kind: 'r', alt: false, ti: 0}]]); assert.ok(m.tiers[0].val.endsWith(text), m.tiers[0].val);
  }
  // A plan for it: the essence on a Rare wand, as its own text says ("Removes a random modifier and augments a Rare Caster Weapon").
  const P = createEngine(); setPrices(P, {...MARKETS.LIVE_LIKE, 'Essence of the Sanguar': 30}); const wand = named(P, 'Wand'), blood = wand.mods.find(x => (x.ess || []).some(e => e.n === 'Essence of the Sanguar'));
  const C = Object.assign(P.planContext(wand, [], [], [P.flatten(blood, 0)], 82, 'normal', 'custom', {leftovers: true, basePrice: 1}), {league: 'challenge'}), plan = P.solvePlan(C, {maxMs: 0});
  assert.equal(plan.ok, true, plan.reason); assert.ok(plan.tools.includes('Essence of the Sanguar')); const step = P.craftMenu(C).find(a => a.kind === 'essence_replace' && a.random && a.essence === 'Essence of the Sanguar' && a.side === 'any');
  const st = {rarity: 'rare', mods: [P.sMod(mod(wand, '#% more Spell Damage'), 3), P.sMod(mod(wand, '+# to Intelligence'), 3)], corrupted: false, sanctified: false, mirrored: false}; assert.ok(bridge.compareAction(P, C, st, step).agree);
  assert.equal(P.craftRefusal(C, {...st, rarity: 'magic', mods: st.mods.slice(0, 1)}, step) != null, true, 'not on a Magic item');
});

test('build_data.py: the patch is put in once, a second run changes nothing, and a file that has moved on stops the script', {skip: spawnSync('python3', ['--version'], {timeout: 60000}).status !== 0 && 'no Python here'}, () => {
  const code = ['import sys, json, io, contextlib, build_data as B', 'text = sys.stdin.read(); data = B.bases_of(text); how = sys.argv[1]', 'ring = next(b for b in data.values() if b["name"] == "Ring"); fire = next(m for m in ring["mods"] if m["name"] == "#% increased Fire Damage"); cast = next(m for m in ring["mods"] if m["name"] == "#% increased Cast Speed")',
    'if how == "before":\n    for t in fire["tiers"]:\n        if "was" in t: t["val"] = t.pop("was")\n    for t in cast["tiers"]: t["weight"] = 1000\n    cast.pop("w101")',
    'if how == "other value": fire["tiers"][-1]["val"] = "9–11% increased Fire Damage"', 'if how == "other weight":\n    cast.pop("w101")\n    for t in cast["tiers"]: t["weight"] = 1100',
    'B.patch_1_0_1(data)', 'print("=====" + json.dumps([[t["val"], t.get("was"), t["weight"]] for t in fire["tiers"]] + [[cast.get("w101"), cast["tiers"][0]["weight"]]], ensure_ascii=False))'].join('\n');
  const data = fs.readFileSync(path.join(repo, 'renderer/data.js'), 'utf8'), run = how => { const r = spawnSync('python3', ['-B', '-c', code, how], {cwd: repo, encoding: 'utf8', input: data, maxBuffer: 1 << 26, timeout: 60000}); assert.ok(!r.error, `python3 (${how}) did not come to its end within a minute: ${r.error && r.error.message}`); return r; };
  const again = run('again'); assert.equal(again.status, 0, again.stderr); assert.doesNotMatch(again.stdout.split('=====')[0], /patch 1\.0\.1/, 'nothing left to do on the data that is there');
  const before = run('before'); assert.equal(before.status, 0, before.stderr); assert.equal(before.stdout.split('=====')[1], again.stdout.split('=====')[1], 'from the file as it was to the data that is there');
  assert.match(before.stdout, /patch 1\.0\.1: #% increased Fire Damage on Ring, level 8: '12–14% increased Fire Damage', was '8–12% increased Fire Damage'/); assert.match(before.stdout, /patch 1\.0\.1: #% increased Cast Speed on Ring rolls 1\.25 times as often: weight 1250, was 1000/);
  const value = run('other value'); assert.notEqual(value.status, 0); assert.match(value.stderr, /#% increased Fire Damage on Ring, level 8: the file has '9–11% increased Fire Damage', neither the value before patch 1\.0\.1 nor the one after/);
  const weight = run('other weight'); assert.notEqual(weight.status, 0); assert.match(weight.stderr, /#% increased Cast Speed on Ring: the file has other weights than 1000/);
});

test('the reader: the range of now and the range from before both name the tier; any other range is said to be another', () => {
  const P = page(), V = P.context.V, amulet = named(P, 'Amulet'), ring = named(P, 'Ring');
  const entry = (line, tier, more) => ({lines: [line], text: line, side: 'prefix', tier, crafted: false, fractured: false, desecrated: false, ...more}), read = (base, line, tier) => plain(V.readMatches(base, entry(line, tier), true).map(x => [x.m.name, x.tiers, x.exact, !!x.old]));
  assert.deepEqual(read(amulet, '46(42-48)% increased Spell Damage', 1), [[SPELL, [0], true, false]]);
  assert.deepEqual(read(amulet, '44(39-45)% increased Spell Damage', 1), [[SPELL, [0], true, true]], 'an amulet that no Divine Orb has touched since the patch');
  assert.deepEqual(read(ring, '10(8-12)% increased Fire Damage', 6), [[DAMAGE[0], [5], true, true]]); assert.deepEqual(read(ring, '13(12-14)% increased Fire Damage', 6), [[DAMAGE[0], [5], true, false]]);
  // A range that the planner has neither as it is nor as it was: the tier the game names where the roll fits it, and not "exact".
  assert.deepEqual(read(amulet, '47(44-50)% increased Spell Damage', 1), [[SPELL, [0], false, false]]); assert.deepEqual(read(amulet, '60(55-65)% increased Spell Damage', 1), [[SPELL, [], false, false]]);
  // The owner's amulet is read whole now: six modifiers, each at one tier, by its own range.
  const real = V.readItem(REAL.amulet), found = real.mods.map(m => V.readMatches(amulet, m, true)); assert.ok(found.every(f => f.length === 1 && f[0].tiers.length === 1 && f[0].exact && !f[0].old), JSON.stringify(found.map(f => f.map(x => [x.m.name, x.tiers, x.exact]))));
});

test('the paste box and the review box say which numbers they saw: those from before the patch with what a Divine Orb brings, or others than the planner has', async () => {
  const P = page(); setPrices(P, {...MARKETS.LIVE_LIKE}); const V = P.context.V, amulet = named(P, 'Amulet'), spell = mod(amulet, SPELL), life = mod(amulet, '+# to maximum Life');
  const C = Object.assign(P.planContext(amulet, [], [], [P.flatten(spell, 0), P.flatten(life, 5)], 81, 'normal', 'custom', {leftovers: true, basePrice: 10}), {league: 'challenge'}), {plan} = V.planForPage(C, {maxMs: 0, simMs: 0, trials: 0}); assert.equal(plan.ok, true, plan.reason);
  const p = asker(P, C, plan), text = itemText(amulet, {rarity: 'rare', mods: [P.sMod(spell, 0), P.sMod(life, 5)]}, 81, prng(3)), words = r => V.askHTML(r, p.about, true).replace(/<[^>]*>/g, ' ').replace(/&#39;/g, "'").replace(/\s+/g, ' ');
  const now = await p.paste(text); assert.ok(now.answer.done, words(now)); assert.doesNotMatch(words(now), /before patch|other numbers/);
  const old = await p.paste(text.replace(/\d+\(42-48\)% increased Spell Damage/, '44(39-45)% increased Spell Damage')); assert.ok(old.answer.done, 'the tier is the same, so the amulet is finished');
  assert.match(words(old), /44% increased Spell Damage \(T1, level 75, the numbers from before patch 1\.0\.1; a Divine Orb brings 42–48\)/);
  const other = await p.paste(text.replace(/\d+\(42-48\)% increased Spell Damage/, '47(44-50)% increased Spell Damage')); assert.match(words(other), /47% increased Spell Damage \(T1, level 75, the game shows other numbers than the planner has\)/);
});

test('a plan that rolls for one of the three says what its odds rest on, on the steps that roll for it; a plan that does not want one says nothing', () => {
  const P = createEngine(); setPrices(P, {...MARKETS.LIVE_LIKE}); const ring = named(P, 'Ring'), craft = want => Object.assign(P.planContext(ring, [], [], want, 82, 'normal', 'custom', {leftovers: true, basePrice: 1}), {league: 'challenge'});
  const cast = P.solvePlan(craft([P.flatten(mod(ring, CAST), 3)]), {maxMs: 0}); assert.equal(cast.ok, true, cast.reason);
  const note = cast.caveats.find(c => /^Patch 1\.0\.1 weights:/.test(c)); assert.match(note, /^Patch 1\.0\.1 weights: “[^”]*increased Cast Speed” appears 25% more often since patch 1\.0\.1, by its notes \(23 December 2026\)\. The game has no weights to read, so the planner multiplied the weight it had by that much\./);
  const marked = cast.steps.filter(s => (s.unconfirmed || []).includes('patch_weight')); assert.ok(marked.length > 0 && marked.every(s => ['transmute', 'augment', 'regal', 'exalt', 'alch', 'roll', 'chaos', 'reforge'].includes(s.kind)), JSON.stringify(cast.steps.map(s => [s.kind, s.unconfirmed])));
  assert.ok(cast.steps.filter(s => s.position.on && s.position.on.length && !s.done).every(s => !(s.unconfirmed || []).includes('patch_weight')), 'not once the mod is on the item');
  const fire = P.solvePlan(craft([P.flatten(mod(ring, DAMAGE[0]), 3), P.flatten(mod(ring, REGEN), 4)]), {maxMs: 0}), told = fire.caveats.find(c => /^Patch 1\.0\.1 weights:/.test(c)); assert.match(told, /Fire Damage” can roll roughly 50% more often; “[^”]*Life Regeneration per second” appears 20% less often since patch 1\.0\.1/);
  // The four kinds of damage grew together: with a weight of one and a half times each comes about 40% more often. The note says so, and only where one of them is wanted.
  assert.match(told, /The four kinds of damage on a ring grew together, and the pool with them, so with that weight each comes about 40% more often, not 50%; if the notes mean 50% for each, this one comes a little more often still than the planner says\. How often a modifier appears is not quite its weight, and the notes give no more than these words: the odds of these mods are that uncertain\.$/); assert.doesNotMatch(note, /four kinds of damage/);
  { const share = (X, level) => { const r = named(X, 'Ring'), w = m => m.tiers.filter(t => t.ilvl <= level).reduce((n, t) => n + t.weight, 0), all = r.mods.filter(m => !m.des && !m.essOnly && !m.blood && m.type === 'prefix'); return w(mod(r, DAMAGE[0])) / all.reduce((n, m) => n + w(m), 0); };
    // By hand, from the weights: before the patch each damage weighed 500 a tier, now 750; the other prefixes are as they were.
    const before = level => { const r = named(P, 'Ring'), w = m => m.tiers.filter(t => t.ilvl <= level).reduce((n, t) => n + t.weight / (m.w101 || 1), 0), all = r.mods.filter(m => !m.des && !m.essOnly && !m.blood && m.type === 'prefix'); return w(mod(r, DAMAGE[0])) / all.reduce((n, m) => n + w(m), 0); };
    for (const level of [30, 60, 82]) { const times = share(P, level) / before(level); assert.ok(times > 1.37 && times < 1.41, `level ${level}: ${times}`); } }
  // Life on a ring: none of the three is wanted. They are in the pool like every other modifier, and the plan does not make a note of that.
  const life = P.solvePlan(craft([P.flatten(mod(ring, '+# to maximum Life'), 4)]), {maxMs: 0}); assert.equal(life.ok, true); assert.ok(!life.caveats.some(c => /Patch 1\.0\.1/.test(c))); assert.ok(life.steps.every(s => !(s.unconfirmed || []).includes('patch_weight')));
  // The page has a sentence for the code.
  const V = page().context.V; assert.match(V.PV_UNSURE.patch_weight(), /^how often a mod you want comes now: patch 1\.0\.1 changed that, its notes give only a percentage, and the planner changed the weight by that much\.$/);
});

test('the page says which patch its mod data is for, and that is the patch of the facts file', () => {
  const html = fs.readFileSync(path.join(repo, 'renderer/index.html'), 'utf8'); assert.equal(E.CLIENT_FACTS.patch, '1.0.1.2.2');
  assert.match(html, /game data of patch <span id="datapatch"[^>]*>1\.0\.1<\/span>/); assert.match(html, /const DATA_PATCH=CLIENT_FACTS\.patch\.split\("\."\)\.slice\(0,3\)\.join\("\."\);/); assert.match(html, /with what patch <b id="datapatch2">1\.0\.1<\/b> changed since/);
  assert.match(fs.readFileSync(path.join(repo, 'renderer/data.js'), 'utf8').split('\n')[0], /downloaded on 2026-12-23/);
});
