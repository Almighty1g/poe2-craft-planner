'use strict';
// League mode: the 1.0 client marks some crafting items Standard-only. Challenge-league plans must never use them.
const test = require('node:test');
const assert = require('node:assert/strict');
const {createEngine, planItem} = require('../engine.cjs');
const quick = {screenN: 40, finalN: 200, screenMs: 0, finalMs: 0, minTrials: 30};

// One scripted action that uses a Standard-only omen, then stop. Replaces the policy's next-action rule.
const scripted = `nextCraftAction=function(C,P,st){
  if(st.mods.length===1) return {stageId:"script",kind:"annul",side:st.mods[0].type,
    ledger:{"orb:annul":1,"omen:greater_annul":1}};
  return {stageId:"script",kind:"terminal",status:"completed",reason:"targets_satisfied"};
};`;

function magicWithOneMod(E, league) {
  const base = E.BASES['2'], raw = base.mods.find(m => m.name === '+# to maximum Life');
  const C = E.simCtx(base, 82, {rarity: 'magic', mods: [E.sMod(raw, 0)]}, [], [], 'finish');
  if (league) C.league = league;
  return C;
}

test('league kind: permanent leagues are standard, everything else is challenge', () => {
  const E = createEngine();
  for (const n of ['Standard', 'Hardcore', 'SSF Standard', 'Hardcore SSF', 'HC Standard', 'standard'])
    assert.equal(E.craftLeagueKind(n), 'standard', n);
  for (const n of ['Conquerors of Wraeclast', 'HC Conquerors of Wraeclast', 'SSF Conquerors of Wraeclast', 'Runes of Aldur', '', undefined, 'Standardised'])
    assert.equal(E.craftLeagueKind(n), 'challenge', String(n));
});

test('the Standard-only items of the client list are unavailable in challenge leagues and available in Standard', () => {
  const E = createEngine();
  // 14 exchange rows in client 1.0.1.2.2, as in 1.0.0.5.3 (9 in 1.0.0.3.3); tests/client-facts.test.cjs pins the names.
  assert.equal(E.STANDARD_ONLY_NAMES.size, E.CLIENT_FACTS.standardOnly.length);
  assert.equal(E.STANDARD_ONLY_NAMES.size, 14);
  // Modelled omens that the client flags Standard-only must keep matching names, or the gate silently lapses.
  for (const k of ['greater_annul', 'homog_exalt']) {
    assert.ok(E.STANDARD_ONLY_NAMES.has(E.OMENS[k].n), k);
    assert.equal(E.toolAvailable('omen:' + k, 'challenge'), false, k);
    assert.equal(E.toolAvailable('omen:' + k, 'standard'), true, k);
  }
  for (const k of ['orb:exalt', 'orb:annul', 'omen:sin_exalt', 'omen:dex_annul', 'omen:sin_cryst', 'ess:Essence of the Body'])
    assert.equal(E.toolAvailable(k, 'challenge'), true, k);
});

test('a trial never commits a Standard-only tool in a challenge league, and does in Standard', () => {
  const E = createEngine({extra: scripted});
  const ch = E.simTrial(magicWithOneMod(E, 'challenge'), {}, E.mulberry(1));
  assert.equal(ch.status, 'failed');
  assert.equal(ch.reason, 'tool_unavailable_in_league');
  assert.equal(ch.operations, 0);
  assert.equal(ch.baseConsumed, false);
  assert.equal(Object.keys(ch.counts).length, 0);
  assert.equal(ch.terminalState.mods.length, 1, 'the item is untouched');
  const std = E.simTrial(magicWithOneMod(E, 'standard'), {}, E.mulberry(1));
  assert.equal(std.status, 'completed');
  assert.equal(std.operations, 1);
  assert.equal(std.counts['omen:greater_annul'], 1);
  assert.equal(std.terminalState.mods.length, 0);
});

test('the context follows the selected price league, and defaults to challenge', () => {
  const E = createEngine();
  assert.equal(magicWithOneMod(E).league, 'challenge');
  E.PRICES.league = 'Standard';
  assert.equal(magicWithOneMod(E).league, 'standard');
  E.PRICES.league = 'HC Conquerors of Wraeclast';
  assert.equal(magicWithOneMod(E).league, 'challenge');
});

test('planItem takes a league, reports it, and rejects unknown leagues', () => {
  const E = createEngine();
  const base = E.BASES['2'];
  const targets = [{id: base.mods.find(m => m.name === '+# to maximum Life').id, tier: 1}];
  assert.equal(planItem(E, {baseId: '2', targets, seed: 7, search: quick}).league, 'challenge');
  assert.equal(planItem(E, {baseId: '2', targets, seed: 7, search: quick, league: 'standard'}).league, 'standard');
  assert.throws(() => planItem(E, {baseId: '2', targets, league: 'Conquerors of Wraeclast'}), /Bad league/);
});

test('the recipe states which league mode it was planned for', () => {
  const E = createEngine();
  const base = E.BASES['2'];
  const targets = [{id: base.mods.find(m => m.name === '+# to maximum Life').id, tier: 1}];
  assert.match(planItem(E, {baseId: '2', targets, seed: 7, search: quick}).recipeHtml, /League mode:<\/b> challenge league/);
  assert.match(planItem(E, {baseId: '2', targets, seed: 7, search: quick, league: 'standard'}).recipeHtml, /League mode:<\/b> Standard/);
});

test('the default league is the current 1.0 challenge league, and the picker offers it plus Standard and Hardcore', () => {
  const E = createEngine();
  assert.equal(E.PRICES.league, 'Conquerors of Wraeclast');
  const html = require('node:fs').readFileSync(require('node:path').join(__dirname, '../renderer/index.html'), 'utf8');
  const picker = html.slice(html.indexOf('<select id="leaguesel"'), html.indexOf('</select>', html.indexOf('<select id="leaguesel"')));
  const values = [...picker.matchAll(/<option value="([^"]+)"/g)].map(m => m[1]);
  assert.deepEqual(values, ['Conquerors of Wraeclast', 'HC Conquerors of Wraeclast', 'Standard', 'Hardcore']);
  assert.deepEqual(values.map(E.craftLeagueKind), ['challenge', 'challenge', 'standard', 'standard']);
});

test('every modelled tool has an explicit availability, matching the client Standard-only list', () => {
  const E = createEngine();
  for (const [kind, table] of [['orb', E.ORBS], ['omen', E.OMENS]])
    for (const [k, v] of Object.entries(table)) {
      assert.ok(v.av === 'both' || v.av === 'standard', `${kind}:${k} has no availability`);
      assert.equal(v.av === 'standard', E.STANDARD_ONLY_NAMES.has(v.n), `${kind}:${k} disagrees with the client list`);
    }
  // Essences and bones are classified by kind; none of their names may be on the client's Standard-only list.
  const essences = new Set();
  for (const b of Object.values(E.BASES)) for (const m of b.mods) for (const e of (m.ess || [])) essences.add(e.n);
  assert.ok(essences.size > 20);
  for (const n of essences) {
    assert.equal(E.STANDARD_ONLY_NAMES.has(n), false, n);
    assert.equal(E.toolAvailability('ess:' + n), 'both', n);
  }
  for (const t of Object.keys(E.BONE_TIERS)) for (const {bone} of Object.values(E.BONES)) {
    const n = `${t} ${bone}`;
    assert.equal(E.STANDARD_ONLY_NAMES.has(n), false, n);
    assert.equal(E.toolAvailability('bone:' + n), 'both', n);
  }
});

test('an unclassified tool is unavailable in every league (fail closed)', () => {
  const E = createEngine({extra: 'OMENS.test_new={n:"Omen of Something New",d:"added without availability"};'});
  assert.equal(E.toolAvailability('omen:test_new'), undefined);
  assert.equal(E.toolAvailable('omen:test_new', 'challenge'), false);
  assert.equal(E.toolAvailable('omen:test_new', 'standard'), false);
  assert.equal(E.toolAvailable('omen:not_in_table', 'standard'), false);
  assert.equal(E.toolAvailable('frag:Anything', 'standard'), false);
});

// Pretend Perfect Exalted Orbs are Standard-only, so a real strategy needs an unavailable tool.
const pexaltStandardOnly = 'ORBS.pexalt.av="standard";';
function amuletCtx(E, league) {
  const base = E.BASES['2'], raw = base.mods.find(m => m.name === '+# to maximum Life');
  const C = E.planContext(base, [], [], [E.flatten(raw, 0)], 82, 'normal', 'custom');
  C.league = league;
  return C;
}

test('candidate strategies needing an unavailable tool are never offered', () => {
  const E = createEngine({extra: pexaltStandardOnly});
  const uses = s => Object.values(s.orbFor).includes('pexalt');
  const ch = E.candidateStrategies(amuletCtx(E, 'challenge'));
  const std = E.candidateStrategies(amuletCtx(E, 'standard'));
  assert.ok(ch.length > 0, 'challenge still has strategies');
  assert.equal(ch.filter(uses).length, 0, 'no challenge strategy uses the Standard-only orb');
  assert.ok(std.filter(uses).length > 0, 'Standard keeps the strategy that uses it');
  for (const s of ch) assert.equal(E.compileCraftPolicy(amuletCtx(E, 'challenge'), s).unavailableTools.length, 0);
});

test('nextCraftAction never emits an action that needs an unavailable tool', () => {
  const E = createEngine({extra: pexaltStandardOnly});
  const base = E.BASES['2'], raw = base.mods.find(m => m.name === '+# to maximum Life');
  const S = {anchor: null, repl: null, orbFor: {[raw.id]: 'pexalt'}, order: [raw.id], fracture: false, label: 'forced pexalt'};
  const rare = {rarity: 'rare', mods: []};
  const C = amuletCtx(E, 'challenge'), policy = E.compileCraftPolicy(C, S);
  assert.deepEqual([...policy.unavailableTools], ['orb:pexalt']);
  const a = E.nextCraftAction(C, policy, rare, {});
  assert.equal(a.kind, 'terminal');
  assert.equal(a.reason, 'tool_unavailable_in_league');
  const Cs = amuletCtx(E, 'standard'), b = E.nextCraftAction(Cs, E.compileCraftPolicy(Cs, S), rare, {});
  assert.equal(b.kind, 'exalt');
  assert.equal(b.orb, 'pexalt');
});
