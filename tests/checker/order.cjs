'use strict';
/* Order of steps: which step has to come before which, and which orders change the result.

   Part of the independent checker (see rules.cjs); it loads no engine code. It does two things:
     - replay(): carries out a list of steps, each with the result it had, and says what each step could have done;
     - swapped(): exchanges two neighbouring steps and says whether the new order is refused, cannot give the
       same results, gives them with other chances, or changes nothing.
   PRECEDENCE lists the reasons an order can matter, for the tools the simulator uses today. A test requires
   that every swap that matters is explained by one of these entries, so an interaction nobody wrote down
   cannot go unnoticed. The ids are those of the precedence table in the design for the exchange-item work. */
const rules = require('./rules.cjs');

// A step: {tools: [names], removed: {id, tier} | null, added: {id, tier} | null, fractured: id | null}
const key = m => m ? `${m.id}|${m.tier}` : '-';
const resultKey = r => [r.rarity, key(r.removed), key(r.added), r.fractured ? (r.fractured.id || r.fractured) : '-'].join(' ');
const itemKey = item => item.rarity + ' ' + item.mods.map(m => `${m.id}|${m.tier}|${m.crafted ? 'c' : ''}${m.fractured ? 'f' : ''}`).sort().join(' ');
// Everything a step could do at that point, with the chances, as one comparable line.
const shapeOf = results => results.map(r => `${resultKey(r)}=${r.p.toFixed(12)}`).sort().join(' ; ');

// Carry out the steps in order. Stops at the first step the rules refuse or cannot settle ("refused", "unsettled"),
// or whose recorded result is not one the rules allow there ("impossible").
function replay(start, steps, opts) {
  let item = start; const shapes = [], items = [];
  for (let i = 0; i < steps.length; i++) {
    const s = steps[i], verdict = rules.use(item, s.tools, opts);
    if (verdict.refused) return {ok: false, at: i, why: 'refused', rule: verdict.rule, text: verdict.refused};
    if (verdict.unsettled) return {ok: false, at: i, why: 'unsettled', rule: verdict.rule, text: verdict.unsettled};
    const want = [null, key(s.removed), key(s.added), s.fractured || '-'].slice(1).join(' ');
    const match = verdict.results.find(r => resultKey(r).split(' ').slice(1).join(' ') === want);
    if (!match) return {ok: false, at: i, why: 'impossible', rule: 'impossible-result', text: `the recorded result cannot happen here`};
    shapes.push(shapeOf(verdict.results));
    item = rules.after(item, match); items.push(item);
  }
  return {ok: true, item, shapes, items};
}

// Exchange steps i and i+1. kind is one of:
//   illegal     the new order is refused by the rules (or rests on an open question)
//   impossible  the new order is allowed, but one of the two recorded results cannot happen in it
//   differs     both results can happen, but with other chances, among other possibilities, or ending in another item
//   same        nothing changes
function swapped(start, steps, i, opts) {
  const before = replay(start, steps.slice(0, i + 2), opts);
  if (!before.ok) throw new Error(`the steps as given are not legal: step ${before.at}, ${before.rule}`);
  const order = steps.slice(0, i).concat([steps[i + 1], steps[i]]), after = replay(start, order, opts);
  if (!after.ok) return {kind: after.why === 'impossible' ? 'impossible' : 'illegal', rule: after.rule, failing: after.at === i ? 'the later step, used first' : 'the earlier step, used second'};
  if (itemKey(before.item) !== itemKey(after.item)) return {kind: 'differs', what: 'the item afterwards'};
  if (before.shapes[i] !== after.shapes[i + 1] || before.shapes[i + 1] !== after.shapes[i]) return {kind: 'differs', what: 'what a step can do, or the chances'};
  return {kind: 'same'};
}

// What kind of step this is, in the words the table uses.
function labels(item, step) {
  const essence = step.tools.find(t => !rules.ORBS[t] && !rules.OMENS[t]);
  const orb = step.tools.find(t => rules.ORBS[t]);
  const act = essence ? (rules.essenceOutcomes(item.base, essence)[0].kind === 'u' ? 'upgrade' : 'swap') : rules.ORBS[orb].act;
  return new Set({
    transmute: ['transmutation', 'adds'],
    regal: ['to-rare', 'adds'],
    upgrade: ['to-rare', 'adds', 'crafted'],
    exalt: ['needs-rare', 'adds'],
    annul: ['annulment', 'removes'],
    swap: ['needs-rare', 'adds', 'removes', 'crafted', 'essence-swap'],
    fracture: ['needs-rare', 'fracturing-orb', 'makes-fractured'],
  }[act]);
}

// relation: "first" = A must come first (B is refused without it); "closes" = A closes B off (B is refused after it);
// "changes" = A changes what B can do or its chances; "undo" = B can undo or use up A; "protects" = A protects against B.
const PRECEDENCE = [
  {id: 'RA1', first: 'transmutation', later: 'to-rare', relation: 'first', text: 'A Regal Orb and a Magic-item essence need a Magic item, so on a Normal base Transmutation comes first.', source: 'item texts'},
  {id: 'RA2', first: 'transmutation', later: 'annulment', relation: 'first', text: 'Annulment needs a Magic or Rare item.', source: 'item text'},
  {id: 'RA3', first: 'to-rare', later: 'needs-rare', relation: 'first', text: 'Exalted Orbs, the Fracturing Orb and replacing essences need a Rare item.', source: 'item texts'},
  {id: 'RA4', first: 'to-rare', later: 'to-rare', relation: 'closes', text: 'Once the item is Rare, a Regal Orb and a Magic-item essence are refused: only one step takes the item to Rare.', source: 'item texts'},
  {id: 'RA5', first: 'to-rare', later: 'transmutation', relation: 'closes', text: 'Transmutation needs a Normal item.', source: 'item text'},
  {id: 'RA6', first: 'transmutation', later: 'transmutation', relation: 'closes', text: 'Transmutation needs a Normal item.', source: 'item text'},
  {id: 'SL1', first: 'removes', later: 'adds', relation: 'first', text: 'A full side has to lose a modifier before another can be added there, and a modifier cannot be added while one of its group is on the item.', source: 'glossary: Item Rarity; game message "This item already has a mod of this type"'},
  {id: 'SL2', first: 'adds', later: 'adds', relation: 'undo', text: 'Each added modifier uses up a slot and takes its group out of the pool for the next add.', source: 'glossary: Item Rarity; game message'},
  {id: 'SL3', first: 'adds', later: 'adds', relation: 'changes', text: 'When one side is full an add without a side omen can only land on the other side.', source: 'glossary: Item Rarity'},
  {id: 'SL4', first: 'adds', later: 'removes', relation: 'undo', text: 'A random removal after an add can take the modifier that was just added.', source: 'item texts'},
  {id: 'SL5', first: 'removes', later: 'removes', relation: 'changes', text: 'Each removal changes which modifiers the next random removal can hit.', source: 'item texts'},
  {id: 'SL7', first: 'adds', later: 'essence-swap', relation: 'changes', text: 'A replacing essence removes at random unless its own side is full; filling that side first narrows what it can remove.', source: 'player reports and guides'},
  {id: 'SL12', first: 'adds', later: 'removes', relation: 'first', text: 'A removal needs a modifier it is able to remove: not fractured, and on the omen\'s side.', source: 'item texts; glossary: Fractured Modifiers'},
  {id: 'CR1', first: 'crafted', later: 'crafted', relation: 'closes', text: 'An item has one crafted modifier at most; a second essence is refused, it does not replace the first.', source: 'glossary: Crafted Modifiers; game message "This item already has a crafted Mod"'},
  {id: 'CR3', first: 'removes', later: 'crafted', relation: 'first', text: 'Removing the crafted modifier frees the crafted slot for another essence.', source: 'glossary: Crafted Modifiers'},
  {id: 'FR1', first: 'adds', later: 'fracturing-orb', relation: 'first', text: 'The Fracturing Orb needs at least four fracturable modifiers on the item at that moment.', source: 'item text; patch notes 1.0.0'},
  {id: 'FR2', first: 'removes', later: 'fracturing-orb', relation: 'closes', text: 'A removal that leaves fewer than four fracturable modifiers blocks the Fracturing Orb.', source: 'item text'},
  {id: 'FR3', first: 'adds', later: 'fracturing-orb', relation: 'changes', text: 'The Fracturing Orb picks among the fracturable modifiers on the item, so every add before it changes its chances.', source: 'item text; equal chances are an assumption'},
  {id: 'FR4', first: 'removes', later: 'fracturing-orb', relation: 'changes', text: 'Every removal before the Fracturing Orb changes what it can pick.', source: 'item text'},
  {id: 'FR5', first: 'makes-fractured', later: 'removes', relation: 'protects', text: 'A fractured modifier cannot be removed, so later removals pick among the others.', source: 'glossary: Fractured Modifiers'},
  {id: 'FR6', first: 'makes-fractured', later: 'fracturing-orb', relation: 'closes', text: 'The Fracturing Orb cannot be used on an item that already has a fractured modifier.', source: 'item text "Cannot be used on Fractured items"'},
  {id: 'FR22', first: 'crafted', later: 'fracturing-orb', relation: 'closes', text: 'Whether a crafted modifier is fracturable in patch 1.0 is an open question, so the planner does not use a Fracturing Orb while a crafted modifier is on the item.', source: 'open question B3'},
  {id: 'FR23', first: 'removes', later: 'fracturing-orb', relation: 'first', text: 'Removing the crafted modifier takes that open question out of the way, so the Fracturing Orb can be planned again.', source: 'open question B3'},
];

// Is the effect of exchanging A (first) and B (later) covered by an entry?
//   illegal: "A must come first before B", or "B closes A off" (B was used first and A is then refused);
//   impossible or differs: any entry between the two, in either direction.
function explains(labelsA, labelsB, kind) {
  const has = (set, label) => set.has(label);
  return PRECEDENCE.filter(e => {
    const forward = has(labelsA, e.first) && has(labelsB, e.later), backward = has(labelsB, e.first) && has(labelsA, e.later);
    if (kind === 'illegal') return (forward && e.relation === 'first') || (backward && e.relation === 'closes');
    return forward || backward;
  });
}

module.exports = {replay, swapped, labels, explains, PRECEDENCE, itemKey, resultKey, shapeOf};
