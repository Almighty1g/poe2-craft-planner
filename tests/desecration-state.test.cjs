'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./harness.cjs');

function fixture() {
  const P = load(), base = P.BASES['2'], target = P.mod('2', '5862');
  const state = { rarity: 'rare', itemLvl: 74, mods: [] };
  return { P, base, target, state };
}
const plain = value => JSON.parse(JSON.stringify(value));
function sideMods(P, base, side, count) {
  const groups = new Set(), result = [];
  for (const m of base.mods) {
    if (m.des || m.type !== side || (m.groups || []).some(g => groups.has(g))) continue;
    result.push(P.flatten(m, 0));
    (m.groups || []).forEach(g => groups.add(g));
    if (result.length === count) return result;
  }
  throw new Error(`Not enough ${side} fixtures on ${base.name}`);
}

test('a ready attempt prices the same bone, Echoes, faction, and side omen as the displayed step', () => {
  const { P, base, target, state } = fixture();
  const expected = {
    'bone:Preserved Collarbone': 1,
    'omen:ab_echoes': 1,
    'omen:om_liege': 1,
    'omen:sin_necro': 1,
  };
  const prices = {
    'Preserved Collarbone': 100,
    'Omen of Abyssal Echoes': 20,
    'Omen of the Liege': 30,
    'Omen of Sinistral Necromancy': 40,
  };
  Object.assign(P.PRICES, { loaded: true, byName: prices });
  P.resetLedger();
  assert.deepEqual(plain(P.desLedger(base, target, state)), expected);
  const step = P.desecrateStep(base, [target], state);
  assert.equal(step.status, 'ready');
  assert.equal(step.cost, 190);
  assert.deepEqual(plain(step.ledger), expected);
  assert.deepEqual(plain(P.state().craftTally), expected);
  assert.match(P.text(step.p), /item level 74/);
  assert.match(P.text(step.p), /Omen of Sinistral Necromancy/);
  assert.match(P.text(step.p), /Omen of the Liege/);
  assert.doesNotMatch(P.text(step.p), /Omen of the Sovereign/);
  assert.equal(step.successProbability, null);
});

test('a full opposite side removes only the unnecessary Necromancy cost', () => {
  const { P, base, target, state } = fixture();
  state.mods = sideMods(P, base, 'suffix', 3);
  const before = plain(state), attempt = P.desAttempt(base, [target], state);
  assert.equal(attempt.status, 'ready');
  assert.equal(attempt.needSide, false);
  assert.equal(attempt.ledger['omen:sin_necro'], undefined);
  assert.equal(attempt.ledger['omen:om_liege'], 1);
  P.resetLedger();
  const step = P.desecrateStep(base, [target], state);
  assert.match(P.text(step.p), /no Necromancy omen is needed/);
  assert.deepEqual(plain(state), before, 'attempt planning must not change the supplied item');
  assert.deepEqual(plain(P.state().craftTally), plain(attempt.ledger));
});

test('a full target side blocks the action and charges nothing, even with room on the other side', () => {
  const { P, base, target, state } = fixture();
  state.mods = sideMods(P, base, 'prefix', 3);
  P.resetLedger();
  const step = P.desecrateStep(base, [target], state);
  assert.equal(step.status, 'blocked');
  assert.equal(step.code, 'target_side_full');
  assert.equal(step.cost, 0);
  assert.deepEqual(plain(P.state().craftTally), {});
  assert.deepEqual(plain(P.desLedger(base, target, state)), {});
  assert.match(P.text(step.p), /free prefix slot is required/);
});

test('a desecrated keeper is preserved and a different target cannot silently replace it', () => {
  const { P, base, target, state } = fixture();
  state.mods = [target];
  P.resetLedger();
  assert.equal(P.desecrateStep(base, [target], state).status, 'already_present');
  const replacement = P.desecrateStep(base, [P.mod('2', '5859')], state);
  assert.equal(replacement.code, 'existing_desecrated');
  assert.deepEqual(plain(P.state().craftTally), {});
  assert.equal(state.mods[0], target);
  const unknown = P.desecrateStep(base, [target], { ...state, mods: [], unrevealedDesecrated: true });
  assert.equal(unknown.code, 'existing_desecrated');
});

test('the target cannot coexist with an ordinary modifier in the same group', () => {
  const { P, base, target, state } = fixture();
  state.mods = [{ id: 'existing-group', name: 'Existing group', type: 'prefix', groups: target.groups }];
  P.resetLedger();
  const step = P.desecrateStep(base, [target], state);
  assert.equal(step.code, 'mod_conflict');
  assert.deepEqual(plain(P.state().craftTally), {});
});

test('corrupted, sanctified, and mirrored items never schedule a new bone', () => {
  const { P, base, target, state } = fixture();
  for (const flag of ['corrupted', 'sanctified', 'mirrored']) {
    P.resetLedger();
    const step = P.desecrateStep(base, [target], { ...state, [flag]: true });
    assert.equal(step.code, 'locked_item', flag);
    assert.equal(step.cost, 0, flag);
    assert.deepEqual(plain(P.state().craftTally), {}, flag);
  }
});

test('a desecration-only Finish preserves a Rare item and counts every existing modifier', () => {
  const { P, base, target, state } = fixture();
  state.mods = sideMods(P, base, 'suffix', 3);
  const html = P.desOnlyIntro(base, [target], state), text = P.text(html);
  assert.match(text, /existing Rare Amulet, item level 74/);
  assert.match(text, /0\/3 prefixes, 3\/3 suffixes/);
  assert.doesNotMatch(text, /Transmutation|Normal \(white\)|item level 65\+/);
  assert.match(text, /one desecration attempt only/);
  assert.doesNotMatch(text, /expected spend for the desecration/);
  assert.equal(P.state().craftTally['omen:sin_necro'], undefined);
});

test('Normal and Magic inputs stop at a rarity checkpoint without inventing random upgrade results', () => {
  const { P, base, target } = fixture();
  const normal = P.text(P.desOnlyIntro(base, [target], { rarity: 'normal', itemLvl: 51, mods: [] }));
  assert.match(normal, /normal, item level 51/);
  assert.match(normal, /Transmutation followed by a Regal/);
  assert.deepEqual(plain(P.state().craftTally), {});
  const magicState = { rarity: 'magic', itemLvl: 62, mods: sideMods(P, base, 'suffix', 1) };
  const before = plain(magicState), magic = P.text(P.desOnlyIntro(base, [target], magicState));
  assert.match(magic, /magic, item level 62/);
  assert.match(magic, /A Regal upgrades it to Rare and adds random modifiers/);
  assert.doesNotMatch(magic, /Transmutation/);
  assert.deepEqual(plain(magicState), before);
  assert.deepEqual(plain(P.state().craftTally), {});
});

test('jewel capacity is two per side and a low-level Preserved attempt has no invented level-65 gate', () => {
  const { P } = fixture();
  const base = Object.values(P.BASES).find(b => b.name === 'Ruby');
  const target = P.flatten(base.mods.find(m => m.des), 0);
  const other = target.type === 'prefix' ? 'suffix' : 'prefix';
  const state = { rarity: 'rare', itemLvl: 10, mods: sideMods(P, base, other, 2) };
  const attempt = P.desAttempt(base, [target], state);
  assert.equal(attempt.status, 'ready');
  assert.equal(attempt.cap, 2);
  assert.equal(attempt.needSide, false);
  assert.equal(attempt.ledger['bone:Preserved Cranium'], 1);
  assert.equal(attempt.factionOmen, null);
  state.mods = sideMods(P, base, target.type, 2);
  assert.equal(P.desAttempt(base, [target], state).code, 'target_side_full');
});

test('invalid recorded state and multiple desecrated targets cannot become payable recipes', () => {
  const { P, base, target, state } = fixture();
  assert.equal(P.desAttempt(base, [target], { ...state, itemLvl: 0 }).code, 'item_level');
  const underLevel = P.desAttempt(base, [target], { ...state, itemLvl: target.ilvl - 1 });
  assert.equal(underLevel.code, 'target_level');
  assert.match(underLevel.reason, /reveal eligibility here has not been verified/);
  assert.deepEqual(plain(underLevel.ledger), {});
  assert.equal(P.desAttempt(base, [target], { ...state, mods: [{ name: 'Unknown affix' }] }).code, 'unknown_modifier');
  assert.equal(P.desAttempt(base, [target], { ...state, rarity: 'normal', mods: sideMods(P, base, 'prefix', 1) }).code, 'invalid_normal');
  assert.equal(P.desAttempt(base, [target], { ...state, rarity: 'magic', mods: sideMods(P, base, 'prefix', 2) }).code, 'invalid_magic');
  assert.equal(P.desAttempt(base, [target, P.mod('2', '5859')], state).code, 'multiple_targets');
});

test('the reference reuses state checks and never tallies a second attempt', () => {
  const { P, base, target, state } = fixture();
  P.resetLedger();
  P.desecrateStep(base, [target], state);
  const before = plain(P.state().craftTally);
  const reference = P.desecrationSection(base, [target], state);
  assert.match(reference, /Omen of Sinistral Necromancy/);
  assert.match(reference, /Omen of Light[\s\S]{0,200}Orb of Annulment/);
  assert.deepEqual(plain(P.state().craftTally), before);
  const blocked = P.text(P.desecrationSection(base, [target], { ...state, mods: sideMods(P, base, 'prefix', 3) }));
  assert.match(blocked, /All 3 prefix slots are occupied/);
  assert.doesNotMatch(blocked, /Apply the bone, then/);
});

test('Focus uses an armour bone and no weapon-only faction omen', () => {
  const { P } = fixture(), base = P.BASES['229'];
  const target = P.flatten(base.mods.find(m => m.des), 0);
  const attempt = P.desAttempt(base, [target], { rarity: 'rare', itemLvl: 82, mods: [] });
  assert.equal(attempt.status, 'ready');
  assert.equal(attempt.ledger['bone:Preserved Rib'], 1);
  assert.equal(attempt.ledger['bone:Preserved Jawbone'], undefined);
  assert.equal(attempt.factionOmen, null);
});
