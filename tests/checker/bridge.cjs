'use strict';
// Translates between the engine's objects and the checker's, and compares the two. It holds no crafting rule:
// every rule is either in renderer/craft-engine.js or in tests/checker/rules.cjs.
const checker = require('./rules.cjs');

// The engine's item, as the checker's. base is the raw record from renderer/data.js.
// (In a craft whose runes are steps each item says what is in its sockets; otherwise the craft's options say it for all.)
function itemOf(E, C, st) {
  const steps = !!C.runeSteps, fixed = steps ? C.runesFixed : [C.extraSuffix ? 'serles' : '', C.extraCrafted ? 'astrids' : ''], has = r => fixed.includes(r) || (steps && (st.runes || []).includes(r)) ? 1 : 0;
  return {base: C.base, type: C.baseType || null, itemLevel: C.itemLvl, rarity: st.rarity, plusSuffix: has('serles'), plusCrafted: has('astrids'), ...(steps ? {runesAreSteps: true, fixedSuffix: fixed.includes('serles') ? 1 : 0, fixedCrafted: fixed.includes('astrids') ? 1 : 0} : {}), pending: st.pending || 0,
    owed: st.pending > 0 && st.owed ? {side: st.owed.side === 'any' ? null : st.owed.side, minLevel: st.owed.minLvl} : null,
    corrupted: !!st.corrupted, sanctified: !!st.sanctified, mirrored: !!st.mirrored,
    // (Quality that the craft's catalysts have put on the item: the kind of modifier it enhances, and how much.)
    quality: st.quality && st.quality.pct > 0 ? {kind: st.quality.tag, percent: st.quality.pct} : null,
    mods: st.mods.map(modOf)};
}
// One modifier. The engine's stand-ins (an Unrevealed Desecrated modifier, a revealed one that was not asked for, a
// Forgemark) become the checker's.
const modOf = m => m.mark ? {mark: m.mark, side: m.type, crafted: false, fractured: !!m.fractured, ...(m.keeps ? {keeps: {id: m.keeps.id, tier: m.keeps.ti}} : {}), ...(m.vial ? {vial: m.vial} : {})} : m.unrevealed ? {unrevealed: true, side: m.type, lord: m.lord || null, minLevel: m.minLvl || 0, crafted: !!m.crafted, fractured: !!m.fractured}
  : m.unknown && /^unknown:/.test(m.id) ? {stranger: true, side: m.type, desecrated: !!m.des, crafted: !!m.crafted, fractured: !!m.fractured, n: m.id}
  // (desecrated: the engine's own flag. The checker needs it for an ordinary modifier that came from a reveal; for a modifier that only
  // desecration gives its list says the same.)
  : m.unknown ? {unknownDesecrated: true, side: m.type, crafted: !!m.crafted, fractured: !!m.fractured} : {id: m.id, tier: m.ti, crafted: !!m.crafted, fractured: !!m.fractured, ...(m.des ? {desecrated: true} : {})};
// The in-game names of what a step uses up, from the engine's ledger of that step. Four steps use up no currency:
// a further modifier that the last orb owes (kind "roll", empty ledger), a fresh base (ledger "base:new"), another
// item like the starting one (ledger "base:start") and the reveal at the Well of Souls (kind "reveal"; an omen at most).
function toolsOf(E, ledger, kind) {
  if (kind === 'roll') return [checker.NEXT_OWED];
  if (kind === 'reforge') return [checker.REFORGE];
  return (kind === 'reveal' ? [checker.REVEAL] : []).concat(Object.keys(ledger || {}).map(key => {
    const i = key.indexOf(':'), what = key.slice(0, i), name = key.slice(i + 1);
    if (what === 'orb') return E.ORBS[name] ? E.ORBS[name].n : 'unknown orb ' + name;
    if (what === 'omen') return E.OMENS[name] ? E.OMENS[name].n : 'unknown omen ' + name;
    if (what === 'base') return name === 'start' ? checker.SAME_ITEM : checker.NEW_BASE;
    return name;                                     // essences and bones are entered under their own name
  }));
}
// What the checker is told about the craft besides the item: the league, the item the craft started from (for the
// step that takes another one like it), and the desecrated modifier the craft is after (for the reveal).
// For a Forgemark also the modifier that was chosen (item: the checker's item; modId: the engine's id of the choice).
const chosenOn = (item, modId) => modId == null ? null : item.mods.find(m => m.mark ? String(modId).startsWith('forgemark:' + m.mark + ':') : m.stranger ? m.n === modId : m.id === modId) || null;
// For catalysts also the quality that the step is to bring the item to (quality).
// (want: the id of the wanted modifier that a reveal goes for, where a bone may give several: the engine's boneCandidates. With one, that one.)
const optionsOf = (E, C, item, modId, quality, want) => { const cands = E.boneCandidates(C), wanted = (want != null ? cands.find(t => t.id === want) : cands.length === 1 ? cands[0] : null) || (C.desChance == null ? E.craftDesWanted(C) : null), tier = wanted && (Number.isInteger(wanted.tierIdx) ? wanted.tierIdx : wanted.ti || 0);
  // (ordinary: the wanted desecrated modifier is an ordinary modifier of the base, asked for through a bone.)
  return {league: C.league || 'challenge', start: itemOf(E, C, E.craftStart(C)), wanted: wanted ? {id: wanted.id, tier, ...(C.base.mods.some(x => x.id === wanted.id && x.des) ? {} : {ordinary: true})} : null, chosen: item ? chosenOn(item, modId) : null, ...(quality != null ? {quality} : {})}; };
// A modifier as one word, the same for the engine's and the checker's: its id and tier, or which stand-in it is.
const modKey = m => !m ? '-' : m.mark || /^forgemark:/.test(m.id || '') ? 'mark:' + (m.mark || m.id.split(':')[1]) : m.unrevealed || m.id === 'desecrated:unrevealed' ? 'unrevealed' : m.stranger || /^unknown:/.test(m.id || '') ? 'nobody-named:' + (m.n || m.id)
  : m.unknownDesecrated || m.unknown || m.id === 'desecrated:other' ? 'not-asked-for' : `${m.id}|${m.tier == null ? m.ti : m.tier}${m.des || m.desecrated ? 'd' : ''}`;
const itemModKey = m => (m.mark ? `mark ${m.side} ${m.mark}${m.keeps ? ` on ${m.keeps.id}|${m.keeps.tier}` : ''}${m.vial ? ` of ${m.vial}` : ''}` : m.unrevealed ? `unrevealed ${m.side} ${m.lord || ''} ${m.minLevel || 0}` : m.stranger ? `nobody-named ${m.side} ${m.n}${m.desecrated ? ' d' : ''}` : m.unknownDesecrated ? `not-asked-for ${m.side}` : `${m.id}|${m.tier}${m.desecrated ? 'd' : ''}`) + `|${m.crafted ? 'c' : ''}${m.fractured ? 'f' : ''}`;
const itemKey = item => item.rarity + (item.pending ? ` (+${item.pending}${item.owed ? ` ${item.owed.side || 'any side'} from level ${item.owed.minLevel}` : ''})` : '') + ' ' + item.mods.map(itemModKey).sort().join(' ') + (item.runesAreSteps ? ` runes ${item.plusSuffix}${item.plusCrafted}` : '') + (item.quality ? ` quality ${item.quality.kind} ${item.quality.percent}` : '');
// One line that names a result: what was removed, what was added, what was fractured, and the rarity afterwards.
const marks = m => (m.crafted ? 'c' : '') + (m.fractured ? 'f' : '');
const SOCKETED = {serles: 'plusSuffix', astrids: 'plusCrafted'}, rune = r => (r.socketed ? ' ' + (SOCKETED[r.socketed] || r.socketed) : '') + (r.quality ? ` quality ${r.quality.kind || r.quality.tag} ${r.quality.percent || r.quality.pct}` : '');
const engineResultKey = r => [r.rarity, modKey(r.removed), r.added ? modKey(r.added) + marks(r.added) : '-', r.fractured ? (r.fractured.id || r.fractured) : '-'].join(' ') + rune(r);
const checkerResultKey = r => [r.rarity, modKey(r.removed), r.added ? modKey(r.added) + marks(r.added) : '-', r.fractured ? r.fractured.id || r.fractured.n : '-'].join(' ') + rune(r);

// What the craft is after, for the checker (rules.cjs, unfinished): only for a craft with a modifier that has to be fractured. Else null.
// (One that is asked for by value goes without a tier here: which tier has the value is the engine's arithmetic, and no rule of the game. A desecrated one still to be added counts where the
// craft has a chance for the reveal; without one the plan stops before the bone.)
const goalOf = C => { if (!C.targets.some(t => t.mustFracture)) return null; const tier = t => typeof t.minValue === 'number' ? null : Number.isInteger(t.tierIdx) ? t.tierIdx : t.ti || 0, all = C.targets.concat((C.des || []).map(d => d.state || d), C.desChance != null ? C.desTargets || [] : []), wanted = all.filter((t, i) => all.findIndex(x => x.id === t.id && x.type === t.type) === i);
  return {atLeast: C.atLeast, leftovers: !!C.leftovers, wanted: wanted.map(t => ({id: t.id, ...(t.anyOf ? {ids: t.anyOf} : {}), side: t.type, tier: tier(t), crafted: !!t.crafted, fractured: !!(t.mustFracture || t.fractured)}))}; };

// Replay one traced trial through the checker. Returns every step the checker would not have allowed,
// every result it says cannot happen, and every item that differs from the one it works out itself.
function replayTrial(E, C, trial) {
  const found = [];
  let item = itemOf(E, C, E.craftStart(C));
  const start = checker.problems(item);
  start.forEach(p => found.push({step: -1, rule: 'start:' + p.rule, text: p.text}));
  trial.trace.forEach((step, i) => {
    // (For a mark the checker is told which modifier was chosen: the one the engine's step replaced.)
    const tools = toolsOf(E, step.ledger, step.kind), verdict = checker.use(item, tools, optionsOf(E, C, item, step.kind === 'mark' && step.removed ? step.removed.id : null, step.kind === 'quality' ? step.state.quality.pct : null, step.want));
    const where = {step: i, kind: step.kind, tools};
    if (verdict.refused) found.push({...where, rule: verdict.rule, text: verdict.refused});
    else if (verdict.unsettled) found.push({...where, rule: 'unsettled:' + verdict.rule, text: verdict.unsettled});
    else {
      const did = engineResultKey({rarity: step.state.rarity, removed: step.removed, added: step.added, fractured: step.fractured, socketed: step.socketed, quality: step.kind === 'quality' ? step.state.quality : null});
      const match = verdict.results.find(r => checkerResultKey(r) === did);
      if (!match) found.push({...where, rule: 'impossible-result', text: `the engine's result (${did}) is not one of the ${verdict.results.length} results the rules allow`});
      else if (itemKey(checker.after(item, match)) !== itemKey(itemOf(E, C, step.state)))
        found.push({...where, rule: 'item-differs', text: `after the step the engine has ${itemKey(itemOf(E, C, step.state))}, the checker ${itemKey(checker.after(item, match))}`});
    }
    item = itemOf(E, C, step.state);                 // carry on from the engine's item, so one difference is reported once
  });
  // (And is the item that the craft ended with the one that was asked for?)
  const goal = trial.status === 'completed' ? goalOf(C) : null; if (goal) checker.unfinished(item, goal).forEach(p => found.push({step: trial.trace.length, rule: p.rule, text: p.text}));
  return found;
}

// Compare what the engine and the checker say about one action on one item.
// Returns {agree: true}, or {agree: false, kind, ...} where kind is one of:
//   engine-allows-refused     the engine would do it, the rules refuse it
//   engine-allows-unsettled   the engine would do it, the sources do not settle what happens
//   engine-refuses-allowed    the engine will not do it, the rules allow it
//   chances-differ            both allow it and disagree on the results or their chances
function compareAction(E, C, st, action) {
  const item = itemOf(E, C, st), tools = toolsOf(E, action.ledger, action.kind);
  const verdict = checker.use(item, tools, optionsOf(E, C, item, action.kind === 'mark' ? action.modId : null, action.kind === 'quality' ? action.to : null, action.want));
  const league = C.league || 'challenge';
  const engineReason = Object.keys(action.ledger || {}).some(k => !E.toolAvailable(k, league)) ? 'tool_unavailable_in_league' : E.craftRefusal(C, st, action);
  const base = {tools, engineReason, rule: verdict.rule || null, text: verdict.refused || verdict.unsettled || null};
  if (engineReason) return verdict.results ? {agree: false, kind: 'engine-refuses-allowed', results: verdict.results.length, ...base} : {agree: true, ...base};
  if (verdict.refused) return {agree: false, kind: 'engine-allows-refused', ...base};
  if (verdict.unsettled) return {agree: false, kind: 'engine-allows-unsettled', ...base};
  const mine = new Map(E.craftOutcomes(C, st, action).map(o => [engineResultKey(o), o.p]));
  const theirs = new Map(verdict.results.map(r => [checkerResultKey(r), r.p]));
  // The reveal: the rules say what can come, not how likely it is. The engine's chances are the user's own (a
  // typed chance of 1 leaves one result); they have to be chances, and for results the rules allow.
  if (verdict.oddsUnknown) {
    for (const k of mine.keys()) if (!theirs.has(k)) return {agree: false, kind: 'chances-differ', result: k, engine: mine.get(k), checker: 0, ...base};
    const total = [...mine.values()].reduce((n, p) => n + p, 0);
    return Math.abs(total - 1) < 1e-9 ? {agree: true, results: theirs.size, oddsUnknown: true, ...base} : {agree: false, kind: 'chances-differ', result: 'all', engine: total, checker: 1, ...base};
  }
  for (const [k, p] of theirs) if (!(Math.abs((mine.get(k) || 0) - p) < 1e-9)) return {agree: false, kind: 'chances-differ', result: k, engine: mine.get(k) || 0, checker: p, ...base};
  for (const k of mine.keys()) if (!theirs.has(k)) return {agree: false, kind: 'chances-differ', result: k, engine: mine.get(k), checker: 0, ...base};
  return {agree: true, results: theirs.size, ...base};
}

module.exports = {goalOf, itemOf, modOf, toolsOf, optionsOf, chosenOn, itemKey, modKey, replayTrial, compareAction, engineResultKey, checkerResultKey};
