'use strict';
/* Order of steps: which step has to come before which, and which orders change the result.

   Part of the independent checker (see rules.cjs); it loads no engine code. It does two things:
     - replay(): carries out a list of steps, each with the result it had, and says what each step could have done;
     - swapped(): exchanges two neighbouring steps and says whether the new order is refused, cannot give the
       same results, gives them with other chances, or changes nothing.
   PRECEDENCE lists the reasons an order can matter, for the tools the rule functions know. A test requires
   that every swap that matters is explained by one of these entries, so an interaction nobody wrote down
   cannot go unnoticed. The ids are those of the precedence table in the design for the exchange-item work. */
const rules = require('./rules.cjs');

// A step: {tools: [names], removed: {id, tier} | null, added: {id, tier} | null, fractured: id | null}
// A unit is one step, or a list of steps that belong together (an Orb of Alchemy and its three further modifiers;
// an Exalted Orb with Omen of Greater Exaltation and its second modifier).
// A modifier as one word: its id and tier, or which of the two unnamed desecrated modifiers it is (rules.cjs).
const key = m => !m ? '-' : m.mark || /^forgemark:/.test(m.id || '') ? 'mark:' + (m.mark || m.id.split(':')[1]) : m.unrevealed || m.id === 'desecrated:unrevealed' ? 'unrevealed' : m.unknownDesecrated || m.id === 'desecrated:other' ? 'not-asked-for' : `${m.id}|${m.tier}`;
const itemModKey = m => (m.mark ? `mark ${m.side} ${m.mark}${m.keeps ? ` on ${m.keeps.id}|${m.keeps.tier}` : ''}${m.vial ? ` of ${m.vial}` : ''}` : m.unrevealed ? `unrevealed ${m.side} ${m.lord || ''} ${m.minLevel || 0}` : m.unknownDesecrated ? `not-asked-for ${m.side}` : `${m.id}|${m.tier}`) + `|${m.crafted ? 'c' : ''}${m.fractured ? 'f' : ''}`;
// (A step that sockets a rune has one result and leaves the rarity what it is, so its line does not name the rarity.)
// (So does a step with catalysts.)
const resultKey = r => [r.socketed ? 'rune' : r.quality ? 'quality' : r.rarity, key(r.removed), key(r.added), r.fractured ? (r.fractured.id || r.fractured) : '-'].join(' ');
const itemKey = item => item.rarity + (item.pending ? ` (+${item.pending}${item.owed ? ` ${item.owed.side || 'any side'} from level ${item.owed.minLevel}` : ''})` : '') + ' ' + item.mods.map(itemModKey).sort().join(' ') + (item.runesAreSteps ? ` runes ${item.plusSuffix}${item.plusCrafted}` : '') + (item.quality ? ` quality ${item.quality.kind} ${item.quality.percent}` : '');
// Everything a step could do at that point, with the chances, as one comparable line.
// (A reveal's results have no chance: what the Well of Souls offers is not published.)
const shapeOf = results => results.map(r => `${resultKey(r)}=${r.p == null ? 'not known' : r.p.toFixed(12)}`).sort().join(' ; ');
const stepsOf = unit => Array.isArray(unit) ? unit : [unit];
const flat = units => units.flatMap(stepsOf);

// Carry out the steps in order. Stops at the first step the rules refuse or cannot settle ("refused", "unsettled"),
// or whose recorded result is not one the rules allow there ("impossible").
function replay(start, steps, opts) {
  let item = start; const shapes = [], items = [];
  for (let i = 0; i < steps.length; i++) {
    // (A Forgemark or a Bloodmark replaces the modifier the player chose: the one the recorded step removed, if the item has it.)
    const s = steps[i], mark = s.tools.some(t => rules.MARKS[t] || rules.VIALS[t]), chosen = mark && s.removed ? item.mods.find(m => !m.mark && m.id === s.removed.id) || null : null;
    // (Catalysts: the quality that the recorded step brought the item to.)
    const verdict = rules.use(item, s.tools, mark ? Object.assign({}, opts, {chosen}) : s.quality != null ? Object.assign({}, opts, {quality: s.quality}) : opts);
    if (verdict.refused) return {ok: false, at: i, why: 'refused', rule: verdict.rule, text: verdict.refused};
    if (verdict.unsettled) return {ok: false, at: i, why: 'unsettled', rule: verdict.rule, text: verdict.unsettled};
    const want = [key(s.removed), key(s.added), s.fractured || '-'].join(' ');
    const match = verdict.results.find(r => resultKey(r).split(' ').slice(1).join(' ') === want);
    if (!match) return {ok: false, at: i, why: 'impossible', rule: 'impossible-result', text: 'the recorded result cannot happen here'};
    shapes.push(shapeOf(verdict.results));
    item = rules.after(item, match); items.push(item);
  }
  return {ok: true, item, shapes, items};
}

// Exchange units i and i+1. kind is one of:
//   illegal     the new order is refused by the rules (or rests on an open question)
//   impossible  the new order is allowed, but one of the recorded results cannot happen in it
//   differs     the results can happen, but with other chances, among other possibilities, or ending in another item
//   same        nothing changes
function swapped(start, units, i, opts) {
  const head = flat(units.slice(0, i)), a = stepsOf(units[i]), b = stepsOf(units[i + 1]);
  const before = replay(start, head.concat(a, b), opts);
  if (!before.ok) throw new Error(`the steps as given are not legal: step ${before.at}, ${before.rule}`);
  const after = replay(start, head.concat(b, a), opts);
  if (!after.ok) return {kind: after.why === 'impossible' ? 'impossible' : 'illegal', rule: after.rule, failing: after.at < head.length + b.length ? 'the later step, used first' : 'the earlier step, used second'};
  if (itemKey(before.item) !== itemKey(after.item)) return {kind: 'differs', what: 'the item afterwards'};
  const n = head.length, shapes = (r, from, count) => r.shapes.slice(from, from + count).join(' || ');
  if (shapes(before, n, a.length) !== shapes(after, n + b.length, a.length) || shapes(before, n + a.length, b.length) !== shapes(after, n, b.length))
    return {kind: 'differs', what: 'what a step can do, or the chances'};
  return {kind: 'same'};
}

// What kind of step this is, in the words the table uses. A unit is named after its first step.
const LABELS = {
  transmute: ['transmutation', 'from-normal', 'adds'],
  augment: ['needs-magic', 'adds'],
  regal: ['needs-magic', 'to-rare', 'adds'],
  upgrade: ['needs-magic', 'to-rare', 'adds', 'crafted'],
  alchemy: ['alchemy', 'from-normal', 'to-rare', 'adds', 'discards'],
  exalt: ['needs-rare', 'adds'],
  annul: ['annulment', 'removes'],
  chaos: ['needs-rare', 'removes', 'adds'],
  swap: ['needs-rare', 'adds', 'removes', 'crafted', 'essence-swap'],
  fracture: ['needs-rare', 'fracturing-orb', 'makes-fractured'],
  restart: ['restart', 'discards'],
  rebuy: ['buys-again', 'discards'],
  desecrate: ['needs-rare', 'bone', 'adds'],
  reveal: ['reveal'],
  mark: ['needs-rare', 'mark'],
  socket: ['rune'],
  reforge: ['reforge'],
  quality: ['catalysts'],
  flux: ['flux'],
};
function labels(item, unit) {
  const step = stepsOf(unit)[0], act = rules.actOf(item, step.tools), set = new Set(LABELS[act]);
  if (act === 'chaos' && step.tools.includes('Omen of Whittling')) set.add('whittling');
  if (act === 'exalt' && step.tools.includes('Omen of Greater Exaltation')) set.add('two-at-once');
  if (act === 'annul' && step.tools.includes('Omen of Light')) set.add('light');
  if (step.tools.includes('Essence of the Abyss')) set.add('lords-mark');
  if (act === 'desecrate' && item.mods.some(m => rules.isLordsMark(item, m))) set.add('bone-on-the-mark');
  if (step.tools.includes("Serle's Triumph")) set.add('rune-for-a-suffix');
  if (step.tools.includes("Astrid's Creativity")) set.add('rune-for-a-crafted');
  set.add('any-step');                               // what every step is; for the entries about an item that is replaced
  return set;
}

// relation: "first" = A must come first (B is refused without it); "closes" = A closes B off (B is refused after it);
// "changes" = A changes what B can do or its chances; "undo" = B can undo or use up A; "protects" = A protects against B.
const PRECEDENCE = [
  {id: 'RA1', first: 'transmutation', later: 'needs-magic', relation: 'first', text: 'Augmentation, a Regal Orb and a Magic-item essence need a Magic item, so on a Normal base Transmutation comes first.', source: 'item texts'},
  {id: 'RA2', first: 'from-normal', later: 'annulment', relation: 'first', text: 'Annulment needs a Magic or Rare item, so on a Normal base Transmutation or Alchemy comes first.', source: 'item texts'},
  {id: 'RA3', first: 'to-rare', later: 'needs-rare', relation: 'first', text: 'Exalted and Chaos Orbs, the Fracturing Orb and replacing essences need a Rare item.', source: 'item texts'},
  {id: 'RA4', first: 'to-rare', later: 'needs-magic', relation: 'closes', text: 'Once the item is Rare, Augmentation, a Regal Orb and a Magic-item essence are refused: only one step takes the item to Rare.', source: 'item texts'},
  {id: 'RA5', first: 'to-rare', later: 'transmutation', relation: 'closes', text: 'Transmutation needs a Normal item.', source: 'item text'},
  {id: 'RA6', first: 'transmutation', later: 'transmutation', relation: 'closes', text: 'Transmutation needs a Normal item.', source: 'item text'},
  {id: 'RA7', first: 'adds', later: 'discards', relation: 'undo', text: 'An Orb of Alchemy on a Magic item throws away the modifiers already rolled, and so does starting over.', source: 'item text "Current modifiers are not retained"'},
  {id: 'RA8', first: 'to-rare', later: 'alchemy', relation: 'closes', text: 'An Orb of Alchemy needs a Normal or Magic item.', source: 'item text'},
  {id: 'SL1', first: 'removes', later: 'adds', relation: 'first', text: 'A full side has to lose a modifier before another can be added there, and a modifier cannot be added while one of its group is on the item.', source: 'glossary: Item Rarity; game message "This item already has a mod of this type"'},
  {id: 'SL2', first: 'adds', later: 'adds', relation: 'undo', text: 'Each added modifier uses up a slot and takes its group out of the pool for the next add.', source: 'glossary: Item Rarity; game message'},
  {id: 'SL3', first: 'adds', later: 'adds', relation: 'changes', text: 'When one side is full an add without a side omen can only land on the other side.', source: 'glossary: Item Rarity'},
  {id: 'SL4', first: 'adds', later: 'removes', relation: 'undo', text: 'A random removal after an add can take the modifier that was just added.', source: 'item texts'},
  {id: 'SL5', first: 'removes', later: 'removes', relation: 'changes', text: 'Each removal changes which modifiers the next random removal can hit.', source: 'item texts'},
  {id: 'SL6', first: 'removes', later: 'two-at-once', relation: 'first', text: 'Omen of Greater Exaltation needs two open slots, on the side omen\'s side when one is used with it; a removal that opens the second slot comes first.', source: 'item text; player reports and guides'},
  {id: 'SL7', first: 'adds', later: 'essence-swap', relation: 'changes', text: 'A replacing essence removes at random unless its own side is full; filling that side first narrows what it can remove.', source: 'player reports and guides'},
  {id: 'SL10', first: 'adds', later: 'whittling', relation: 'changes', text: 'Omen of Whittling removes the lowest-level modifier, so every add or removal before it can change which one that is.', source: 'item text; player reports'},
  {id: 'SL12', first: 'adds', later: 'removes', relation: 'first', text: 'A removal needs a modifier it is able to remove: not fractured, and on the omen\'s side.', source: 'item texts; glossary: Fractured Modifiers'},
  {id: 'CR1', first: 'crafted', later: 'crafted', relation: 'closes', text: 'An item has one crafted modifier at most; a second essence is refused, it does not replace the first.', source: 'glossary: Crafted Modifiers; game message "This item already has a crafted Mod"'},
  {id: 'CR3', first: 'removes', later: 'crafted', relation: 'first', text: 'Removing the crafted modifier frees the crafted slot for another essence.', source: 'glossary: Crafted Modifiers'},
  {id: 'FR1', first: 'adds', later: 'fracturing-orb', relation: 'first', text: 'The Fracturing Orb needs at least four fracturable modifiers on the item at that moment.', source: 'item text; patch notes 1.0.0'},
  {id: 'FR2', first: 'removes', later: 'fracturing-orb', relation: 'closes', text: 'A removal that leaves fewer than four fracturable modifiers blocks the Fracturing Orb.', source: 'item text'},
  {id: 'FR3', first: 'adds', later: 'fracturing-orb', relation: 'changes', text: 'The Fracturing Orb picks among the fracturable modifiers on the item, so every add before it changes its chances.', source: 'item text; equal chances are an assumption'},
  {id: 'FR4', first: 'removes', later: 'fracturing-orb', relation: 'changes', text: 'Every removal before the Fracturing Orb changes what it can pick.', source: 'item text'},
  {id: 'FR5', first: 'makes-fractured', later: 'removes', relation: 'protects', text: 'A fractured modifier cannot be removed, so later removals pick among the others.', source: 'glossary: Fractured Modifiers'},
  {id: 'FR6', first: 'makes-fractured', later: 'fracturing-orb', relation: 'closes', text: 'The Fracturing Orb cannot be used on an item that already has a fractured modifier.', source: 'item text "Cannot be used on Fractured items"'},
  {id: 'RS1', first: 'restart', later: 'needs-magic', relation: 'closes', text: 'After starting over the item is a Normal base again: what needs a Magic item comes after it has been made Magic again.', source: 'what starting over is'},
  {id: 'RS2', first: 'restart', later: 'needs-rare', relation: 'closes', text: 'After starting over the item is a Normal base again: what needs a Rare item comes after it has been made Rare again.', source: 'what starting over is'},
  {id: 'RS3', first: 'restart', later: 'annulment', relation: 'closes', text: 'After starting over there is nothing on the item to remove.', source: 'what starting over is'},
  {id: 'RS4', first: 'restart', later: 'reveal', relation: 'closes', text: 'After starting over there is no Unrevealed Desecrated modifier on the item to reveal.', source: 'what starting over is'},
  {id: 'RS4', first: 'restart', later: 'from-normal', relation: 'first', text: 'Transmutation needs a Normal item and Alchemy a Normal or Magic one; starting over provides it.', source: 'item texts'},
  // Desecration: a bone, the reveal at the Well of Souls, and an Orb of Annulment with Omen of Light.
  {id: 'DE1', first: 'bone', later: 'reveal', relation: 'first', text: 'The reveal needs an Unrevealed Desecrated modifier on the item; a bone puts it there.', source: 'glossary: Desecrated Modifiers; the Well of Souls\' own text'},
  {id: 'DE2', first: 'bone', later: 'bone', relation: 'closes', text: 'Items with Desecrated Modifiers cannot be Desecrated again.', source: 'glossary: Desecrated Modifiers'},
  {id: 'DE3', first: 'light', later: 'bone', relation: 'first', text: 'An Orb of Annulment with Omen of Light removes the desecrated modifier, so that the item can be desecrated again.', source: 'item text; glossary: Desecrated Modifiers'},
  {id: 'DE7', first: 'reveal', later: 'removes', relation: 'undo', text: 'A random removal can take the desecrated modifier, revealed or not; which of the two it takes depends on whether the reveal came first.', source: 'item texts; player reports'},
  {id: 'DE8', first: 'lords-mark', later: 'bone', relation: 'first', text: 'A bone takes the place of the Mark of the Abyssal Lord, whatever else is on the item; without the Mark it needs an open slot and a Necromancy omen. So the essence that gives the Mark comes before the bone.', source: 'glossary: Mark of the Abyssal Lord'},
  {id: 'DE9', first: 'bone', later: 'lords-mark', relation: 'closes', text: 'On an item with a desecrated modifier no bone can turn the Mark any more, so the essence is of no use after the bone.', source: 'glossary: Desecrated Modifiers; a wiki; one player report'},
  {id: 'DE10', first: 'bone-on-the-mark', later: 'fracturing-orb', relation: 'closes', text: 'The bone takes the Mark off the item, which counts for the four fracturable modifiers that a Fracturing Orb needs, and the desecrated modifier it leaves does not count. With only four the Fracturing Orb comes before the bone.', source: 'item text; glossary: Desecrated Modifiers; that the Mark counts like any crafted modifier is an assumption'},
  {id: 'DE14', first: 'adds', later: 'reveal', relation: 'changes', text: 'A modifier of the wanted desecrated modifier\'s group on the item keeps that modifier out of the reveal.', source: 'game message "This item already has a mod of this type"'},
  {id: 'DE15', first: 'removes', later: 'reveal', relation: 'changes', text: 'Removing a modifier of the wanted desecrated modifier\'s group lets the reveal offer it.', source: 'game message "This item already has a mod of this type"'},
  {id: 'DE16', first: 'reveal', later: 'adds', relation: 'changes', text: 'A revealed modifier takes its group out of the pool for later adds; an unrevealed one takes none.', source: 'game message "This item already has a mod of this type"'},
  {id: 'DE18', first: 'removes', later: 'reveal', relation: 'closes', text: 'A removal that takes the Unrevealed Desecrated modifier leaves nothing to reveal.', source: 'the Well of Souls\' own text'},
  // Fluxes: one resistance becomes another.
  {id: 'FX1', first: 'adds', later: 'flux', relation: 'first', text: 'A Flux needs a resistance of another element on the item.', source: 'item texts'},
  {id: 'FX2', first: 'adds', later: 'flux', relation: 'changes', text: 'A Flux takes one resistance at random, so a second one added before it can be the one that is taken.', source: 'patch notes 1.0.0'},
  {id: 'FX3', first: 'removes', later: 'flux', relation: 'first', text: 'A Flux makes no second modifier of a type the item has: the one that is there goes first.', source: 'patch notes 1.0.0'},
  {id: 'FX4', first: 'removes', later: 'flux', relation: 'changes', text: 'A removal changes which resistances a Flux can take.', source: 'item texts'},
  {id: 'FX5', first: 'flux', later: 'adds', relation: 'changes', text: 'A Flux takes one type out of the pool of what can roll and puts another back.', source: 'game message "This item already has a mod of this type"'},
  {id: 'FX6', first: 'flux', later: 'removes', relation: 'undo', text: 'What a Flux has made can be removed like any modifier.', source: 'item texts'},
  {id: 'FX9', first: 'flux', later: 'flux', relation: 'first', text: 'What one Flux makes can be what the next one takes, and it frees the type that it changed.', source: 'item texts'},
  {id: 'FX10', first: 'flux', later: 'adds', relation: 'first', text: 'A resistance that is added before a Flux can keep it from being used: the type is there, or what the new one would become has a higher level than the item.', source: 'patch notes 1.0.0; the level is not settled'},
  {id: 'FX8', first: 'makes-fractured', later: 'flux', relation: 'closes', text: 'A fractured modifier is never changed: a Flux comes before the fracture.', source: 'glossary: Fractured Modifiers'},
  // Forgemarks. With a mark on the item the planner takes only further marks and the Reforge.
  {id: 'FM1', first: 'mark', later: 'reforge', relation: 'first', text: 'The Reforge needs a Forgemark on the item; and a mark cannot be placed once the Reforge has made a Fractured modifier.', source: 'glossary: Forgemarks'},
  {id: 'FM2', first: 'any-step', later: 'mark', relation: 'first', text: 'A Forgemark replaces a modifier that is on the item at that moment, and with a mark on the item nothing but marks and the Reforge follows: every other step comes before the first mark.', source: 'item texts; what an item with a Forgemark takes is not documented'},
  {id: 'FM3', first: 'reforge', later: 'any-step', relation: 'first', text: 'After the last mark the Reforge comes before anything else.', source: 'what an item with a Forgemark takes is not documented'},
  {id: 'FM4', first: 'reforge', later: 'reforge', relation: 'changes', text: 'Forgemarks are turned into modifiers one after another; each new modifier takes its group out of the pool for the next.', source: 'glossary: Forgemarks; the order is an assumption'},
  // Runes that raise a limit of the item they are socketed into, for as long as that item lasts.
  {id: 'AU2a', first: 'rune-for-a-suffix', later: 'adds', relation: 'first', text: 'A fourth suffix needs the slot that Serle\'s Triumph gives, so the rune is socketed before the step that adds it.', source: 'glossary: Changes to Allowed Modifier Count; a guide'},
  {id: 'AU2b', first: 'rune-for-a-suffix', later: 'adds', relation: 'changes', text: 'With one more suffix slot an add without a side omen can land on a side that was full before, and an essence whose own side was full has room there.', source: 'glossary: Changes to Allowed Modifier Count'},
  {id: 'AU2c', first: 'rune-for-a-crafted', later: 'crafted', relation: 'first', text: 'A second crafted modifier needs Astrid\'s Creativity in the item first.', source: 'item text; game message "This item already has a crafted Mod"'},
  {id: 'AU5a', first: 'rune', later: 'restart', relation: 'undo', text: 'Starting over leaves the rune in the item given up: the fresh base needs another one.', source: 'glossary: Socket-bound Augments'},
  {id: 'AU5b', first: 'restart', later: 'rune', relation: 'first', text: 'An item takes each of these runes once; a fresh base has none and takes it again.', source: 'client table: limited to one'},
  {id: 'AU5c', first: 'rune-for-a-suffix', later: 'rune-for-a-suffix', relation: 'closes', text: 'An item takes one Serle\'s Triumph.', source: 'client table: limited to one'},
  {id: 'AU5d', first: 'rune-for-a-crafted', later: 'rune-for-a-crafted', relation: 'closes', text: 'An item takes one Astrid\'s Creativity.', source: 'client table: limited to one'},
  // Quality. What the game's texts leave open decides the order here.
  {id: 'QU1', first: 'any-step', later: 'catalysts', relation: 'first', text: 'What another step leaves of an item\'s quality is not documented, so the catalysts come after every other step; and with "+20% to Maximum Quality" wanted, after the step that adds it.', source: 'item texts of the catalysts and of Essence of the Breach; no text says what crafting does to quality'},
  // Buying another item like the starting one. What that item is differs from craft to craft, so these entries are
  // about every step: after the purchase the steps act on that item, not on the one worked on before.
  {id: 'RB1', first: 'buys-again', later: 'any-step', relation: 'first', text: 'After buying the starting item again a step can be one that the item worked on before would have refused; such a step comes after the purchase.', source: 'what buying the item again is'},
  {id: 'RB2', first: 'buys-again', later: 'any-step', relation: 'closes', text: 'A step that needs what the old item had (its rarity, a modifier to remove, an open slot) is refused on the item bought in its place.', source: 'what buying the item again is'},
  {id: 'RB3', first: 'any-step', later: 'buys-again', relation: 'undo', text: 'Buying the starting item again throws away whatever was done to the old one.', source: 'what buying the item again is'},
];

// Is the effect of exchanging A (first) and B (later) covered by an entry?
//   illegal: "A must come first before B", or "B closes A off" (B was used first and A is then refused);
//   impossible or differs: any entry between the two, in either direction.
function explains(labelsA, labelsB, kind) {
  return PRECEDENCE.filter(e => {
    const forward = labelsA.has(e.first) && labelsB.has(e.later), backward = labelsB.has(e.first) && labelsA.has(e.later);
    if (kind === 'illegal') return (forward && e.relation === 'first') || (backward && e.relation === 'closes');
    return forward || backward;
  });
}

module.exports = {replay, swapped, labels, explains, PRECEDENCE, itemKey, resultKey, shapeOf, stepsOf};
