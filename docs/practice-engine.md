# The practice engine

`renderer/practice.js` lets a player craft an item in the app without spending anything in the game. It is logic only: no page, no
DOM. The page calls it and draws what comes back.

- **The rules are the planner's own.** What can be used on an item is `craftRefusal`'s answer, and what comes of it is drawn by
  `craftDraw`, with the weights the plan is worked out with (`craft-engine.js`). Nothing in `practice.js` states a crafting rule a
  second time. The one thing it models itself is what a reveal offers (see "The reveal").
- **A session is plain data.** Every function takes a session and gives a new one back. Nothing is changed in place, so a session can
  be kept, copied, sent to a worker or saved as JSON.
- **With a solved plan** it also says what the plan does with the item in hand, what another choice costs, what the plan's general
  approach is, and how a finished run compares.

It is loaded after `plan-ask.js` by the page, after `plan-view.js` by the plan's worker, and by `engine.cjs` for Node.

## Where a session begins

| Start from | How |
| --- | --- |
| a bare base | `practiceCraft({base, itemLevel, baseType, basePrice})` gives `{C, vals}`; then `practiceStart(C, {seed})` |
| an item copied in the game | `practiceRead(text)` reads it; `practiceCraft(read)` and `practiceStart(C, {seed, vals})` start from it |
| the item a planned craft starts from | `SOLVED.practice({fn: "start", args: [{seed}]})`: the plan's own craft, where the plan is |

`C` is the craft, as every function of the engine takes one (`planContext`). `practiceCraft` makes one without a goal; a craft with a
goal is the page's own (`lastPlanned.ctx`). `base` is the id of a base in `BASES`.

`practiceRead(text, {base})` answers `{ok: true, base, name, itemLevel, baseType, item, notes}` or `{ok: false, problem, bases}`.
`problem` is a sentence for the player. `bases` is there when the text fits several kinds of item (a wand, a staff): show them, and
call again with the chosen `base`. Only the game's own text is taken (Ctrl+C on the item), which says of every mod what it is. An item
with an unrevealed desecrated mod or a mark is refused with what to do first.

**With a plan, practice runs where the plan is.** The plan stays in its worker, so the page asks through one call:
`SOLVED.practice({fn, args})` gives a promise of the answer. `fn` is one of `start`, `reset`, `undo`, `omen`, `actions`, `view`, `do`,
`odds`, `guide`, `compare`, `outline`, `result`, `turn`; `args` is what the function takes after the craft and the plan. Without a plan the
page calls the same functions itself, or `practiceCall(C, null, {fn, args})`.

## The session

```js
{v: 1,
 seed, from, at,     // the luck: the seed, where the run of random numbers stood after the start, and where it stands now
 start, item,        // the item it began with, and the item now
 omens,              // the keys of the omens that are switched on: ["omen:dex_exalt"]
 reveal,             // while three mods are on offer: {offers, again, ...}; else null
 spent,              // how many of each thing were used: {"orb:chaos": 12, "omen:whittle": 1}
 steps, undone,      // how many steps were taken, and how many were taken back
 log,                // the last 200 steps, for the page: [{name, omens, cost, text}]
 past,               // what undo goes back to (the last 60 steps)
 tally}              // with a plan: what the run's cost is made of (see practiceResult)
```

The item is the engine's own (`{rarity, mods, runes, quality}`), and each mod also has `vals`, the numbers it rolled. Do not read the
item's fields on the page: ask `practiceView`.

Every text that comes back (`text`, `why`, `unsure`, a mod's line) is plain text for the player, not HTML: escape it like any other
text (`escapeHTML`). Costs are numbers in Exalted Orbs: show them with `costDisp`.

## The functions

| Function | Gives |
| --- | --- |
| `practiceStart(C, {seed, vals, item})` | a new session. Without `seed` the luck is new each time. `vals`: the player's own numbers, by mod id. `item`: another item to begin with, in the form that `planStepFor` takes |
| `practiceView(C, P, plan)` | what to draw: `{base, baseType, itemLevel, rarity, mods, runes, quality, omens, reveal, spent, steps, undone, canUndo, finished, seed, log}` |
| `practiceActions(C, P)` | everything that can be done now: `{omens, tools, reveal}` |
| `practiceOmen(C, P, key, on)` | `{P, off}`: an omen switched on or off. `off` names the omens that went off because the rules never use them together with it |
| `practiceDo(C, P, ask, plan)` | `{P, did}` or `{P, refused: {code, why}}`. A step that is refused uses nothing up |
| `practiceOdds(C, P, ask)` | what a step can do to this very item, before it is taken: `{adds: [{name, chance}], removes: [{mod, chance}], locks: [{mod, chance}]}`. `adds` is for the mods the craft wants. null for a step that adds several mods at once |
| `practiceRisk(C, plan, P, ask)` | with one item only: what a step can do to it for good, for this very item, before it is taken. null where it can't ruin it, else `{now, later, open, name, text, locks, removes}`. `text` says it in a sentence |
| `practiceUndo(P)` | `{P}`: one step back. The item, the omens, what was spent and the luck: the same step again gives the same result |
| `practiceReset(C, P, {seed})` | the session from its start again. Without `seed`: the same luck again. With one: other luck |
| `practicePlan(plan, kept)` | a solved plan as practice takes it. The worker and the page make it; a page never needs to |
| `practiceGuide(C, plan, P)` | the plan's step for the item in hand |
| `practiceCompare(C, plan, P, ask)` | what another choice costs against the plan |
| `practiceOutline(plan)` | the plan's general approach, in a few lines |
| `practiceResult(C, plan, P, opts)` | how the run stands |
| `practiceCall(C, plan, {fn, args})` | any of the above by name; `turn` is `do` (or nothing), then `view`, `actions` and `guide` in one answer. With one item only a step that can ruin it comes back undone, `{P, risky}` (what `practiceRisk` says), and nothing is used: ask the player, and send the same step with `sure: true` |

**`view.mods[]`**: `{side, text, tier, level, fractured, crafted, desecrated, mark, unrevealed, wanted}`. `text` has the rolled
numbers in it ("+87 to maximum Life"); `wanted` is true for a mod the craft asks for. `view.spent` is `{cost, unpriced, counts}`:
`counts[]` is `{name, count, price, cost}`, the dearest first. A tool without a price is named in `unpriced` and is not in `cost`.
`view.finished` is true, false, or null for a craft without a goal. `view.ruined` is there, and true, when the craft has one item only (`oneBase`)
and nothing can finish it any more, or the riskier plan gives it up. No other item is ever bought for it: offer a new try (`reset`).

**`actions.tools[]`**: `{id, name, group, kind, omens, takes, price, unpriced, can, why, unsure, count, mods}`.
- `can` says whether it can be used now. When it can't, `why` is the reason as a short sentence. No code ever reaches the player.
- `omens` names the switched-on omens that this tool would use up; `price` is the tool with those omens. `takes` names every omen
  that goes with the tool.
- `unsure` lists what the step rests on that nobody has confirmed in the game, as sentences. Start them with "Not confirmed:".
- `mods` is there for a mark, which goes on a mod of the player's choice: for each mod of the item `{mod, can, why}`.
- `count` is there for catalysts: how many it takes.
- `group` is a heading to sort the tools under ("Orbs", "Essences", "Bones", "Marks", "Catalysts", "Fluxes", "Runes", "At a bench",
  "Start over").

**`actions.omens[]`**: `{key, name, on, price, off}`. Omens work as in the game: switch one on, and the next step it acts on uses it
up. An omen for another orb stays on. `off` names the omens that would go off if this one came on.

**`ask`**, for `practiceDo` and `practiceCompare`: `{tool: id}`, with `mod: place` for a mark. `omens: [keys]` names the omens to use
with this step, in place of the ones that are switched on for that tool (the plan's step comes this way). At an open reveal:
`{pick: place}` or `{again: true}`.

**`did`**: `{name, omens, ledger, cost, unpriced, kind, text, unsure, assumed, weighed, removed, added, fractured, parts}`. `text` says
what happened in a sentence. `removed` and `fractured` are places in the item before the step, `added` places in the item after it.
- `assumed` is there for the two results that come from odds nobody knows, a reveal and what a Bloodmark turns into: `{typed, text}`.
  `typed` is true when the player's own chance was used; `text` says in a sentence what the result went by. Show it with the result.
- `weighed` is there with a plan: `{known: true, choice, luck, own, text}`, what this step cost against the plan's own step and how
  its result turned out against the step's average; `own` says that it was the plan's own step, and `text` says it in a sentence.
  Where that can't be told it is `{known: false, text}`, never with a number. Without a plan it is null.
- `parts` has every single result the rules gave, as a trial's trace has them (an Orb of Alchemy has four); the tests replay them
  through the rules checker.

## The reveal

A bone leaves an unrevealed mod. The tool `reveal` then shows three mods, and the item changes when one is picked:

```js
let got = practiceDo(C, P, {tool: "reveal", omens: ["ab_echoes"]});   // got.did.offers: three lines, like view.mods
got = practiceDo(C, got.P, {again: true});                             // the second look that Omen of Abyssal Echoes gives, once
got = practiceDo(C, got.P, {pick: 1});                                 // take the second one
```

While three are on offer nothing else can be done; `actions.reveal` and `view.reveal` have `{offers, again}`.

Nobody knows what the game offers. This is what practice takes, and `did.unsure` says so on every reveal:
1. A mod the craft wants is among the three **exactly as often as the planner counts on**: the chance that was typed, or its share
   for a mod that rolls less often (`craftOutcomes` for the reveal). With several such mods, each has its own chance.
2. Without a typed chance it takes what the page already shows beside the field: the chance if a reveal drew its three offers like
   ordinary rolls (`boneYardstick`).
3. The other places are filled by weight from everything else the bone could give on that side: the mods that only bones give and
   the ordinary ones that roll there. A mod that only bones give has no known weight; it counts like an average ordinary one. After a
   lich omen one of the three is of that lord. None is of a kind that is already on the item.

## With a plan

**`practiceGuide`** answers one of:
- `{done: true, text}`: the item is finished.
- `{ruined: true, text}`: with one item only, when it is ruined. The plan ends here.
- `{outside, text}`: the plan has no step for this item. `text` says so in a sentence.
- `{step, text, price, toGo, why, then, chances, unsure, have, need, goes}`: `step` is an `ask` for `practiceDo`; `text` the step
  ("Use Chaos Orb with Omen of Whittling"); `toGo` what is still to pay from here, on average; `why` what the step is for (where the plan
  starts over: what is wrong with this very item, and what fixing it would cost against a new one); `then` what
  can come of it, with the chances of this very item, as lines to show (`chances` has the same as numbers); `unsure` what it rests
  on; `have` and `need` the wanted mods that are on the item and those still to get; `goes`, with Omen of Whittling, the places of
  the mods that the orb can take.
- at an open reveal `{pick, step, text, why, each}` or `{again: true, step, ...}`: which offer to take. `each` is what is still to pay
  with each offer (null where the plan has no step for that item).

With a riskier plan for one item only (`plan.risk`, README "One base only") a step that can ruin the item has `risk`, a sentence with its odds for this very item, and `toGo` is what is still spent on it, whether it ends finished or ruined.

It is the same answer as "the next step for a pasted item" (`planStepFor`); a test holds the two against each other.

**`practiceCompare`** answers `{known: true, cost, after, plan, basis}` or `{known: false, why}`.
- `cost` is what is still to pay after this choice, on average, less after the plan's own step. It is 0 for the plan's own step. It can be
  below 0: a simple plan (`plan.simple`, README "The simplest good plan") costs a little more than the cheapest one and is less work, so
  another step can cost less than the plan's. Then `did.weighed.choice` is below 0 as well, and the sentences say "less".
- `basis: "item"`: every result of the choice was looked up in the plan, with the chances of this very item. `basis: "plan"`: a step
  that adds several mods at once (Orb of Alchemy, Omen of Greater Exaltation, a Reforge of several marks) or a reveal is taken with the
  plan's own averages. Say "about" for those.
- `known: false`: it can't be worked out from the plan, and `why` says so (the item can leave what the plan covers, a tool has no
  price). There is never a number then. Of a riskier plan for one item only nothing is said in money: a step can cost less and be the worse one. `did.weighed` then says how likely the item ends
  ruined after the player's step, and after the plan's own (`ruin`, `was`).

**`practiceOutline`** answers `{cost, lines, first, last, none}`. `lines[]` is `{part, text, share, uses, at, claim}`, three to seven of
them, in the order a craft meets them, and the last one says when to stop.
- `share` is the part of the plan's average cost that goes into the line's steps; `uses` how often a finished craft takes one of them.
- `claim` has what the text says as numbers. Every claim is worked out from the plan's graph, and the tests hold each one against the
  graph walked at random and against the plan played out on full items. A line says "First get X" only where X is the first wanted mod
  to come in at least three of five finished crafts (four of five when it names two).
- `first` and `last`: which wanted mods come first and last in the try that finishes, each way with its share.
- Of starting over a line says that it costs less than going on, by the plan's count. With a simple plan it says that going on costs more or is
  more work, for that is all that is sure then.

**`practiceResult`** answers `{finished, spent, unpriced, steps, undone, average, against, parts, place, text}`.
- `average` is what a craft that follows the plan costs from the item this run began with; `against` is `spent - average`.
- `parts` is `{choice, luck, rounding, own}`: what the player's own choices cost against the plan's steps, and what is luck. They add
  up to `against` exactly. It is null when a step could not be weighed; `text` then says that luck and choices can't be told apart.
- `place` is `{cheaper, trials, low, median, high}`: the plan was played out `trials` times, and `cheaper` is the share of those crafts
  that cost more than this run. It is null for a run that is not finished, and with `{place: false}`. It can take a moment for a long
  craft, so ask for it once, at the end.
- `text` is the same in sentences, ready to show.
- With a riskier plan for one item only there is `ruined` besides, `parts`, `place` and `against` are null, and `text` says how many items end up ruined with that plan.

## A worked example

A page that practises a planned craft: start, list, do, guidance, outline, undo. `show` stands for whatever the page draws.
(`tests/practice-start.test.cjs` runs this block as it stands.)

```js
// The craft, as Generate makes it: a ring that wants Life and Fire Resistance, each at its third tier. A fresh base costs 5 ex.
const ring = Object.values(BASES).find(b => b.name === "Ring"), want = name => flatten(ring.mods.find(m => m.name === name && !m.des), 2);
const ctx = Object.assign(planContext(ring, [], [], [want("+# to maximum Life"), want("+#% to Fire Resistance")], 82, "normal", "custom", {basePrice: 5}), {league: "challenge"});
// Solved as the page solves it. SOLVED.practice(ask) runs a call where the plan is, on the plan's own craft.
const SOLVED = await solveCraft(ctx).answer, ask = (fn, ...args) => SOLVED.practice({fn, args});

// 1. The plan's approach, before the first click.
const outline = await ask("outline");
show(outline.lines.map(l => (l.share == null ? "" : Math.round(100 * l.share) + "% of the cost: ") + l.text));

// 2. Start from the craft's starting item. With a seed, "the same luck again" is a reset.
let P = await ask("start", {seed: 42});

// 3. Everything the page draws for a session, in one call: the item, every tool, and the plan's step.
let turn = await ask("turn", P);
show(turn.view.rarity, turn.view.mods.map(m => m.text), turn.view.spent.cost);
show(turn.actions.tools.filter(t => t.can).map(t => `${t.name} (${t.unpriced.length ? "no price" : t.price + " ex"})`));
show(turn.actions.tools.filter(t => !t.can).slice(0, 3).map(t => `${t.name}: ${t.why}`));
show(turn.guide.text, turn.guide.why, turn.guide.toGo, turn.guide.then);

// 4. Do the plan's step.
turn = await ask("turn", P, turn.guide.step); P = turn.P;
show(turn.did.text, turn.view.mods.map(m => m.text));

// 5. Or do something else. Ask first what it costs against the plan.
const other = {tool: "orb:alch"}, cost = await ask("compare", P, other);
show(cost.known ? `About ${cost.cost.toFixed(1)} ex more than the plan's step, on average.` : cost.why);
turn = await ask("turn", P, other); P = turn.P;
// Omens are switched on as in the game: the next Exalted Orb adds a suffix, and uses the omen up.
P = (await ask("omen", P, "dex_exalt")).P;
turn = await ask("turn", P, {tool: "orb:exalt"}); P = turn.P;
show(turn.refused ? turn.refused.why : turn.did.text);

// 6. One step back, and how the run stands.
P = (await ask("undo", P)).P;
show((await ask("result", P, {place: false})).text);
SOLVED.close();
```

Without a plan the calls are the same functions, called on the page:

```js
const {C, vals} = practiceCraft({base: "1", itemLevel: 82, basePrice: 5});     // or practiceCraft(practiceRead(pastedText))
let P = practiceStart(C, {seed: 42, vals});
const {tools, omens} = practiceActions(C, P);
const got = practiceDo(C, P, {tool: "orb:transmute"});                          // got.P, got.did, or got.refused.why
P = practiceUndo(got.P).P;
```

## What rests on an assumption

The game publishes no odds. So practice rests on what the planner rests on, and says so with each step (`unsure`, `assumed`):
- **Roll weights** are the community's (Craft of Exile's), as in every plan. On bases without known weights every mod is as likely
  as the next.
- **The numbers of a mod** roll evenly inside the tier's range: whole numbers, or steps of the last digit shown.
- **A reveal**: see "The reveal". The chance for a wanted mod is the player's typed one, or the planner's yardstick; what else is
  offered is practice's own model.
- **A Bloodvial**: the player's typed chance for the wanted mod, else every mod of the vial is as likely as the next.
- **Which mod an essence takes off a Rare item, and which one a Fracturing Orb locks**: each one that can be hit is as likely as the next.
- Everything a plan's cards mark as "Not confirmed" (Forgemarks, essences above the item's level, Fluxes, a step before the reveal,
  Omen of Whittling and crafted mods, two runes, catalysts) is marked on the same steps here.

## What it does not do

- It has no step for what the rule functions do not know: Divine Orb, Vaal Orb, Hinekora's Lock, Omen of Catalysing Exaltation,
  Omen of Greater Annulment, the Omens of the Blessed, of Sanctification and of Homogenising Exaltation.
- Quality comes last, as in a plan: once catalysts are on the item, nothing else can be used on it.
- A step that the rules refuse because nobody knows what the game does is refused here too, with the reason.
- An item with an unrevealed desecrated mod or a mark is not read from a pasted text.
- Where a plan's Reforge turns several marks, practice turns them all in one step, as the game does. The plan's search takes them one
  by one and can give the item up in between; that costs the same, and the outline counts those starts with the marks.
