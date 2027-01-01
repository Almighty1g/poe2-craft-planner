# PoE2 Craft Planner — desktop app (Electron)

The Path of Exile 2 crafting recipe planner, packaged as a Windows desktop app and set up as a
proper project you can open in VS Code and keep adding features to.

## Run the finished Windows app
1. Download the build, unzip it anywhere.
2. Open the `win-unpacked` folder and run **`PoE2 Craft Planner.exe`**.
3. First launch: Windows SmartScreen may say "Windows protected your PC" because the app isn't
   code-signed (signing costs ~$200/yr and isn't needed for personal use). Click **More info → Run anyway**.

## Project layout
```
poe2-craft-planner-app/
├─ main.js            Electron main process — opens the window, loads the UI
├─ package.json       scripts + electron-builder config
├─ renderer/          the actual app (the web UI)
│  ├─ index.html      the UI
│  ├─ craft-engine.js crafting engine: orb/omen rules, odds, costs, strategy simulator (no DOM)
│  ├─ craft-solver.js works out the order of steps for a craft: a step for every item that can come up, at the lowest cost it finds (no DOM)
│  ├─ solver-core.js  hands the solving, and the listing of the items with levels and of the lower limit, to a module in Rust (WebAssembly), with the same results; without it craft-solver.js does that itself
│  ├─ solver-core-wasm.js  that module (generated from solver-core/)
│  ├─ item-reader.js  reads an item's text as the game copies it: its base, its modifiers and their tiers (no DOM)
│  ├─ plan-view.js    turns that order into the page's cards, notes and shopping list (no DOM)
│  ├─ plan-ask.js     "paste your item, get the next step": what the plan does with exactly that item (no DOM)
│  ├─ practice.js     practice: craft an item here by the same rules without spending anything, with the plan's step, its outline and what a choice costs (no DOM; docs/practice-engine.md)
│  ├─ practice-page.js the Practice tab: draws what practice.js answers, and passes the clicks on
│  ├─ price-book.js   the user's own prices merged with the live ones, and the list of everything that can have a price
│  ├─ solve-worker.js runs the solver beside the page, so the window keeps responding, and then answers for pasted items
│  ├─ data.js         mod database (from Craft of Exile)
│  └─ client-facts.js facts read from the game client: Standard-only items, minimum modifier levels, bones, the Bloodvials' modifiers (generated)
├─ solver-core/       the Rust sources of the module (not in the app itself)
├─ engine.cjs         runs the same engine in Node (used by tests and other tools)
├─ scripts/plan.cjs   command-line planner: JSON in, plan out
├─ build_data.py      regenerates renderer/data.js after a PoE2 patch
├─ build_client_facts.py  regenerates renderer/client-facts.js from an export of the game client's tables
└─ dist/              build output (the .exe) — git-ignored
```

## Use the engine from other tools
The app and other projects share one engine. In Node:
```js
const {createEngine, planItem} = require('./engine.cjs');
const E = createEngine();                       // E.engineSha256 / E.dataSha256 identify the exact code + data
const plan = planItem(E, {baseId: '2', targets: [{id: '5042', tier: 0}], itemLevel: 82});
// plan.ok, plan.strategy.{successRate, meanCostExalted, counts}, plan.recipeHtml
```
From a shell: `node scripts/plan.cjs --bases`, `node scripts/plan.cjs --mods 2`, or pipe a JSON request into
`node scripts/plan.cjs`. Tier 0 is the base's best tier (T1). Pass `search: {screenMs: 0, finalMs: 0}` for a
count-bounded search that repeats exactly for a fixed `seed`. Pin the engine and data hashes when another
project depends on the results.

To plan from a half-finished item instead of a Normal base (what the Finish My Item tab does), add
`start: {rarity: 'rare', keep: [{id, tier}], remove: [{id, tier}]}`; `crafted: true` and `fractured: true`
mark such modifiers. An item the planner cannot work on comes back as `{ok: false, reason: 'invalid-item', message}`.

Pass `oneBase: true` to `planItem` when the starting item cannot be replaced. This disables both fresh bases and
copies of the starting item for that call, even if `basePrice` or `startPrice` is supplied. If the solver cannot
ensure completion on that item, check `solver.reason` and `solver.detail` for `no-certain-plan` and `one_base`.
Omit the option or pass `false` to keep the usual behavior.

Other inputs and answers of `planItem`: `baseType: 'Penumbra Ring'` (a base that holds another number of prefixes and
suffixes than its class, see below), `serlesTriumph: true` (one more suffix) and `astridsCreativity: true` (a second
crafted modifier) for the two augment runes, `runeSteps` and `start.runes` for what the solver does with them (see
below); `{ok: false, reason: 'target-cannot-roll', message}` when a wanted
modifier can never come onto the item (a tier above the item's level, or no spawn weight on that base);
`oddsBasis` (`'community'` weights, or `'placeholder'` on the bases for which no weights are known) and `caveats`,
the assumptions the plan makes, as plain sentences.

A tier above the item's level can be asked for when an essence gives it: an essence is taken to give its modifier
whatever the item's level is. That is **not confirmed in patch 1.0** (one player's report from patch 0.5 fits the
game's numbers; the game's texts do not say), every plan that relies on it says so, and `essencesBelowLevel: false`
keeps essences to items of at least their modifier's level.

A wanted modifier can be asked for by value instead of by tier: `targets: [{id, minValue: 120}]` is "+120 or more to maximum
Life" (a modifier whose text has one number). The wanted tier is then the lowest one that has the value whatever it rolls. On a
ring or amulet the solver also knows the catalysts (see Quality below); `qualityTag: 'life'` names the kind to plan with (a key of
`E.CATALYSTS`), by default the one that helps most. Where no tier has the value by itself the answer is
`{ok: false, reason: 'value-needs-quality', message, solver}`: the tested strategies know no catalysts, and the plan is the solver's.

Prices for one call: `prices: {'Orb of Annulment': 124, ...}` (Exalted Orbs, by in-game name; they count as the
caller's own prices and are gone after the call) and `basePrice: 5`, what a fresh base of the same kind costs.
Without a base price the planner never starts over. The page sets the same through `PRICES.basePrice`.

A craft can also start from a bought item: a Magic base that already has the modifier that is hard to roll, or a base
with a fractured modifier. Give it as `start` and say what another one like it costs with `startPrice: 40`
(`opts.startPrice` of `simCtx`, or `PRICES.startPrice`). The solver can then give an item up for another such item,
as players do, and takes whichever way of starting over is cheaper for each item when both prices are known. The
first item is not part of the cost. The plan says how often it buys again (`solver.startOver.boughtAgain`) and that
it assumes such an item is for sale at that price whenever one is needed. In the played-out counts these items are
under `base:start`, next to `base:new` for fresh bases.

A craft that wants a desecrated modifier: what the Well of Souls offers is not published, so the planner has no
chance of its own for a reveal. `desChance: 0.2` (also an option of `simCtx`) is your estimate that one reveal offers
the desecrated modifier you asked for. With it the solver plans the bone (a grade that fits the item, always with
the Necromancy omen of that side, and with the lich omen when the modifier belongs to a lord and the item takes that
omen), the reveal with or without Omen of Abyssal Echoes, and an Orb of Annulment with Omen of Light to clear a miss;
a desecrated modifier that gets removed can then be desecrated again. Essence of the Abyss is a second way in: it swaps
one modifier for the Mark of the Abyssal Lord, and the bone then replaces the Mark, with no open slot and no Necromancy
omen. That is how a full side takes the desecrated modifier. Without a chance the solver's plan stops before the
bone, ends with a slot open on that side, and `solver.desecration` says what one try costs and what clearing a miss
costs (`perTry`, `undo`, `note`). The tested strategies price one attempt, as before.

**The bone for any wanted modifier.** A reveal can offer a modifier of the item's ordinary list, and the item then has it as a
desecrated one: the game calls it "Desecrated Suffix Modifier", with the words and tiers of the ordinary one (three real items in
the tests). The goal is the set of modifiers on the finished item, not how each came: a wanted ordinary modifier counts as well when
it is on as the desecrated one, and a pasted desecrated line that can also roll is an ordinary wish. With `desChance` typed, the one
bone may give whichever wanted modifier a reveal could offer, and the search decides which and when; `{id, tier, bone: true}` keeps
the bone for one modifier. Without a typed chance no bone is planned, the plan is whole, and `boneUntyped` names what a bone could
give. **What the typed chance means:** the chance that one reveal offers the wanted modifier that rolls most often on its side, with
a bone that has no minimum modifier level and one look. A rarer one is counted on with its share of it by the roll weights, and the
plan names the modifier and the chance (`desecration.counts`). That reveals follow the roll weights is an assumption, not confirmed
in game; it is the careful side. The lower limits keep the typed number for every candidate, and have the bone without a Necromancy
omen besides, so a plan with a bone is in practice not called the cheapest. **A yardstick, shown and never used:** `boneYard` says
what the chance would be if a reveal drew its three offers like ordinary rolls (on four real items 0.3 to 4.6% for a tier 1
modifier). The page shows it beside the field and says when the typed number is more than three times that.

### The order of steps, worked out per craft
`planItem` also answers under `solver`. Where the tested strategies above follow a fixed order of stages, the
solver finds, for every item that can come up during the craft, the step that makes the expected total cost
lowest; the order of steps is its result. Of the plans that cost about the same it then takes the simplest one
(below). Both answers are returned, and the page shows both.
```js
const r = planItem(E, {baseId, targets, itemLevel: 82, prices, basePrice: 5, solver: {trials: 400}});
r.solver.ok                      // false with a reason: 'impossible-goal', 'invalid-item', 'search-limited', 'no-certain-plan'
r.solver.expectedExalted         // the expected cost of the plan
r.solver.calculatedExalted       // the plan's own calculation; expectedExalted is higher where the plan turned out to cost more on
                                 // full items (weighed, only for a plan that goes by modifier levels, see Omen of Whittling below)
r.solver.simulated               // the same plan played out on full items: meanExalted, standardErrorExalted, agrees
r.solver.steps                   // the items the craft most often passes through: item, position, step, tools, price,
                                 // toGo, chance, and for every result its chance and which item it leads to;
                                 // unconfirmed: short codes, on a step that rests on something not confirmed in game;
                                 // over, on a step that starts over: {more, extras, simple}. more: what it would cost more to fix the item, on
                                 // average, than to start over (null: nothing is sure to fix it; absent: not known)
r.solver.expectedCounts          // how many of each tool a finished craft uses on average, restarts included
r.solver.tools, r.solver.priceSources
r.solver.leftOut                 // tools that were not considered because they have no price at all
r.solver.builtinPrices           // tools of the plan priced from the dated built-in table
r.solver.reliable                // false when the plan spends something whose price is only a guess (solver: {guessed: true})
r.solver.searchFinished          // false when the search was cut short by solver.maxMs; the plan is still valid
r.solver.provenCheapest          // true only when nothing cheaper is left: the search came to its end, nothing was left out for
                                 // its size, no limit of the planner's own was in force (marksLimited), and no use of Omen of
                                 // Whittling could cost less (see whittling below)
r.solver.marksLimited            // 2 or 1 when the search had Forgemarks as steps and placed that many per item at most, because it
                                 // had no room for more (or was asked to: solver.maxMarks, marksAsked). Absent with no limit in force.
                                 // The game sets no such limit, so a plan with more could cost less. cheapestWithinMarks: the
                                 // plan is the cheapest among those with that many. Absent when no such limit was in force.
r.solver.marksUntried            // the marks ("Forgemark", "Bloodmark") that can be used in this craft. The rules also allow them on a wanted
                                 // modifier, and the search does not try that yet: such a plan is never provenCheapest, and least is null.
                                 // cheapestButForMarks: it is the cheapest of all that the search knows. Absent when no mark has a price.
r.solver.simple                  // the plan is not the cheapest that was found: it costs a little more and is less work. {expected, more, bases,
                                 // steps, cheapest: {expected, bases, steps, provenCheapest, ...}}, see "The simplest good plan". Absent when it is that plan itself.
                                 // (more is a part of the cheapest one's cost. With Omen of Whittling it can be below 0: both are checked on full items.)
r.solver.least                   // no plan costs less than this, by the planner's averages; null where nobody knows
r.solver.memory                  // {most, used, short}: what the search could keep and did, in bytes; short: that was too little for something
```
"Proven" holds by what the planner goes by: modifiers that are neither wanted nor in a wanted one's way are counted, not
named, and what they take out of a roll is an average. Who sees the very modifiers on an item can at times do a little better.

`solver: {sensitivity: true}` adds which prices the plan hangs on: for each tool, the nearest change of its price
(half, double, a tenth, ten times) that makes another plan the best one, what the old plan would then cost and what
the new one costs. That solves the craft again for every tool, so it stops after 20 seconds (`sensitivityMs`, 0 for no
limit). The tools the plan spends most on come first, and `sensitivityLeftOut` names those there was no time for.
`solver: {compare: {name: {tool: price}}}` solves the same craft under several price tables and
says what each table's plan would cost at the others' prices. Omen of Whittling is in all of these plans wherever it pays
at the prices in question, also when the plan itself does without it. The costs in both are the plans' own calculations, like
`calculatedExalted`. Both are about the cheapest plans, also when the answer is a simple one. `solver: false` skips the solver.
By default the search stops after 20 seconds and the playing-out after 3 (`maxMs`, `simMs`); a plan from a search
that was cut short is valid and marked `searchFinished: false`. Pass `maxMs: 0, simMs: 0` for an answer that
repeats exactly for a fixed `seed` however long it takes.

How a craft is searched (`solverPlanWork`). A small one with everything in it at once. For a larger one the smallest search comes first: no rune
that the goal can do without, no Forgemark, no Essence of the Abyss, and a wanted modifier that rolls and that an essence gives as well counts as
crafted however it came (`either` in the plan). Its plan is in hand whatever becomes of the rest. Then comes the search with everything, which begins with that plan, and
then the one that follows the modifier levels for Omen of Whittling. **Without a limit of time (`maxMs: 0`, what the page does) nothing goes by the clock: the
answer is the same on every computer.** With one, and with too little memory, the search has less in it: no rune that the goal can do without, one Forgemark per
item in place of two, none, no Essence of the Abyss, fewer levels. Where only the omen's search has no room for everything, every smaller search has its turn with it and
the cheapest plan counts. The plan says what was left out, and states no lower limit then (`least: null`). How large a search
will be is counted beforehand (`solverSize`), so one that cannot fit is not begun.
- `solver: {maxBytes}`: how much a search may keep in memory, 3 GB unless given. The steps are kept in flat arrays outside of the heap; `plan.memory` says how much there
  was, how much was used, and whether that was too little for something. Without enough for even the smallest search there is no plan (`search-limited`, `memory`).
  `maxStates` limits the number of items instead.
- The search can be driven step by step: `solvePlanWork` (and `planForPageWork` on the page) are generators that say how far they are. Throw `SOLVER_STOP`
  into one, at every step until it is done, and the best plan it had in hand is the answer (`plan.stopped`).

**The simplest good plan.** On a dear craft most choices on an early item come to nearly the same in the end, and the cheapest plan throws hundreds of bases
away to save next to nothing. So the craft is solved once more on the same graph with a price on trouble: every step counts as one, and a base that is
thrown away as 60 more (`solverSimpleWork`, `SOLVER_SIMPLE`). The plan that comes of it costs at most 5% more than the cheapest one that was found, pays 1% more only
where that saves 10% of the trouble or more, never throws more bases away, and is taken only where it saves at least 5% of the bases or of the steps. Its costs are worked out at the real
prices, with nothing of the trouble in them. It is not the cheapest plan and says so: `provenCheapest` is false, `simple` has what it costs more and what that
saves, and `least` is still the limit for every plan. Where nothing is gained, where the search was cut short, and where a large search had to let its other steps go to save memory, the plan is
the cheapest one, word for word. `solver: {simple: false}` (`solvePlan(C, {simple: false})`) always gives the cheapest one. Of 217 measured crafts 66 get another plan, for 1.4% more and with 32% fewer bases on average; a search takes a quarter longer, a large one with Omen of Whittling 40 to 85%. Why it is sound, and the numbers: `docs/review/remaining-mechanics.md`, section 27.

**One base only.** `oneBase: true` (an option of `simCtx`, the page's box "I only have this one base") leaves starting over out, whatever price is typed. The plan then has to be sure to finish on
the one item, so it has no step that could leave the item without a sure way on. That can cost ten times as much, or a hundred. So there is a second answer behind it: `solvePlan(C, {gamble: true})` keeps what
`solverRiskPlan(plan.gamble)` needs, and that gives `{plan}`, the best plan that can ruin the item, `{ask: true}` where nothing says what the item is worth, or `{none: why}` where no risk is worth a question. `plan.risk.chance` is how
likely the one item ends ruined, and `expected` what is spent on it on average, however it ends (`risk.won`: when it works). The plan gives an item up only where nothing is sure to finish it any more. What the item is worth decides how careful the plan is:
`startPrice` where it is typed, else a tenth of the sure plan's cost and 100 ex at least (a hundredth where nothing comes of that). It is never part of a cost. `risk.even` is the worth up to which the risk pays. Steps that can ruin the item have `risk: {now, later}` with their own odds.
The model and why it is sound: `docs/review/remaining-mechanics.md`, section 28.

Two settings of the goal, both off by default. The solver follows them; the tested strategies do not (they always
aim for every wanted modifier and remove everything else), and the answer says so in `goalNote`.
- `leftovers: true`: modifiers that were not asked for may stay on the finished item. A modifier listed in
  `start.remove` still goes, and goes again if it is rolled back; so does anything in a wanted modifier's way or in a
  slot one needs. With this setting a locked (fractured) leftover is no longer the end of a craft.
- `atLeast: n`: at least n of the wanted modifiers (`targets` and `start.keep` together) are enough. A modifier in
  `start.keep` is a must unless it says `must: false`; a target is a must when it says `must: true`. With n below
  the number of wanted modifiers the list may hold more than fits on one item ("any three of these four suffixes"):
  some n of them that include every must have to fit together, and no two wanted modifiers may share a group. The
  tested strategies have no plan for a list that does not fit; the solver has.

A wanted modifier that has to be **fractured on the finished item**: `mustFracture: true` on a target, or on one in `start.keep` that is not
fractured yet ("🔒 Must be fractured" on the page). It is not the same as `fractured: true`, which says of a modifier in `start` that it is
fractured already.
- The modifier is then a must, whatever `atLeast` says; `must: false` with it is an error. On the item and not fractured yet it is a step on the way
  (`position.toFracture`), and the item is not finished.
- The solver uses the ways it knows: a Fracturing Orb (a Rare item with at least four modifiers that can be fractured, one at random; extra ones can
  be taken off afterwards), a Forgemark whose Reforge happens to give the modifier, an Upgrading Forgemark (item level 35 at most), and an essence that gives its
  modifier fractured. An item with a fractured modifier takes neither orb nor mark. So one that has the wrong modifier fractured cannot be finished,
  and the plan starts over. That needs a price for a fresh base (`detail: 'needs_a_base_price'`) or for another item like the starting one.
- More than one fractured modifier comes from one Reforge of several marks alone, a Bloodforged modifier beside a fractured one too (a Bloodforged modifier always
  comes fractured, so it takes no `mustFracture`). The search puts marks only on modifiers that nobody asked for, so it can miss a plan there.
- A bone never gives such a modifier: a desecrated one is never fractured.
- A Fracturing Orb can lock a crafted modifier (an essence made it): a player has seen it in the game.
- A Greater or Perfect Forgemark turns into a modifier of modifier level 35 (50) or more. A modifier whose every tier is below that comes at its best tier: the game's own entry for the
  minimum modifier level, which these currencies show too, makes that exception.
- A result that leaves a modifier without a way to be fractured names it (`…, and <name> can't be fractured any more`). In the middle of a
  Reforge that is so as soon as no mark is left that could give it: such an item is lost at once, and is no item of the plan's list.
- Refused before the search, with `solver.fracture.names`: `fracture_of_a_desecrated_modifier`, `fracture_of_a_modifier_from_a_bone` (`bone: true` on it),
  `fracture_on_a_fractured_item` (no price for a fresh base, or a fractured modifier to keep that nothing makes again),
  `several_fractured_and_no_forgemark_for_one` (one of them never rolls here), `no_way_to_fracture`, and `needs_a_forgemark_without_a_price`
  (`leftOut` names what needs a price).
- The tested strategies cannot aim for it: `planItem` answers `reason: 'needs-a-fractured-modifier'` and the plan is in `solver`.

What `steps` lists. `chance` is the chance that a craft passes through the item before it is finished, counting
every time it starts over: on a craft that uses up fifty bases, the item with the hard modifier on it is rare per
base and yet on the way of every finished craft. Items that show the same wanted modifiers and take the same step
are one kind; the list holds the likeliest item of every kind first, then the likeliest of the rest, 24 in all
(`solver: {max: n, minChance: p}` changes that; an item is listed from a chance of 1 in 100). On top of those come
what three guarantees need: every tool of which a finished craft uses half a piece or more is in a listed step; a
finished item is listed with the whole line of items that leads to it from the start; and from every listed item
a way leads to a finished item through listed items.

`goal` gives the settings as used (`wanted`, `atLeast`, `must`, `leftovers`, and `fractured` where one has to be), `solver.goalNote` the goal of the
solver's plan in a sentence. `solver.startOver` says on how many of the items the plan can reach it gives the item up
for a fresh base; such an item is counted as worth nothing. On the page both settings are options of `simCtx`
(`leftovers`, `atLeast`), and a wanted modifier carries `must` and `mustFracture`.

`solver.simulated` has the played-out average with its margin (`marginExalted`, two standard errors), `agrees`, and
when it does not agree, why: `verdict` is `cut-short` when only the limits of time or of steps cut tries off (that
says nothing against the plan), `differs` when the two numbers are further apart than chance explains, `unsound`
when a try ended without the wanted item for any other reason. `note` says it in a sentence.

What the plan promises and what it does not: it finishes for certain (a craft that could only succeed by luck is
answered with `no-certain-plan`: the search found no plan that is sure to finish. One may exist all the same, for it does not try every
step, such as Omen of Whittling on a wanted modifier to roll it again), its cost is exact for the positions it works with, and those positions count the
modifiers that are neither wanted nor in a wanted modifier's way without naming them. For the pool such a modifier
takes out of a roll the solver uses the average; that is why the plan is also played out on full items and both
numbers are given. The modifiers to remove on the starting item are the exception: they are followed by name.

Desecration is part of the search when a chance for the reveal is given. Between the bone and the reveal every other
step is open as well. It can pay to wait: an essence that has to make room may take the unrevealed modifier, and then the
reveal is saved. The game's texts neither allow nor forbid that; one player reports an essence that did it. A plan waits
only where that is cheaper, and such a step carries the code `before_reveal`. So does a step that removes an unrevealed
modifier which cannot become the wanted one, because the bone took the place of the Mark on the other side:
`position.unrevealed` is true for both, `unrevealedSide` names the side, and `unrevealedWanted` tells them apart.

A step that adds more than one modifier (an Orb of Alchemy: four; an Exalted Orb with Omen of Greater Exaltation:
two) is listed once, with the items it ends on. The omen is used only when two slots are open, on the side omen's
side when one is used with it; players report that the orb is refused otherwise, and a plan that uses the omen says
which parts of that are not confirmed in game. Omen of Catalysing Exaltation is not part of the planner yet (see Quality below).
`positions` counts the items between steps.

Perfect Essences, Corrupted Essences and Alloys are steps of the search as the game has them: on a Rare item one
modifier is removed at random and the essence's own comes as the crafted one. With a Crystallisation omen the
removal is on the omen's side; without one it is anywhere. Each modifier that can be removed is taken as equally
likely, and a plan that uses the step says so. When the side of the new modifier is full the plan names that side
with the omen; players report that the removal then comes from that side anyway, and the planner does not rely on
it. The modifiers that only an essence or alloy gives are in the data (`essOnly: true`, weight 0: they never
roll) and are asked for like any other. A modifier that rolls and that an essence gives as well, with the same words and numbers, is one
entry, and the search takes the cheaper way to it. (Five essences and alloys have an entry of their own for it in the data's source. `build_data.py` puts
them together and keeps the old id: `planItem` and saved crafts still take it. Where what the essence gives has another modifier
level than the roll, `ess[].lvl` has it.) The modifier of Essence of the Breach is crafted and fractured at once.
Where several grades of an essence give the wanted tier or a better one, their prices decide which one is used. On an
item below the level of its modifier an essence is a step like any other, and the plan says that this is not
confirmed in patch 1.0 (code `essence_level` on the step). An essence that gives one of several modifiers (those of the
Infinite) is not planned with.

Essence of the Abyss is planned with in a craft that is after a desecrated modifier and has a chance for the reveal. The
Mark comes as a prefix or a suffix with equal chances, by the client's own weights. When one side is full it can only
take the other, so a plan often fills the side it does not want first, and names the other with a Crystallisation omen.
The game's glossary says that a bone always replaces the Mark. **Not confirmed in game** (code `abyss_mark` on both
steps): that the desecrated modifier comes on the Mark's side, that the Mark ends on the side that has room (players
report that the game sometimes refuses the essence there and takes it on another try), that a lich omen works on that
bone (one player reports that it did not), and that the reveal then offers the modifier with the chance that was typed.
The essence makes for more items to work out; a search that grows too large is made again without it, and the plan says so
(`solver.caveats`).

A Liquid Emotion on a Rare jewel is the same swap without an omen (the basic ones on Rubies, Emeralds and Sapphires,
the Ancient ones on Time-Lost jewels): one modifier goes at random, the emotion's own comes as the crafted one. What
each adds on which jewel comes from the game client; an emotion can give a modifier the jewel cannot roll. With no
slot left on the new modifier's side the removal is taken to come from that side, which is **not confirmed in game**
(code `emotion_side` on the step). So the order matters: a plan often fills that side with an Exalted Orb first, and
the emotion then cannot take a modifier of the other side. Potent Liquid Ferocity and the two Contempts add one of two
modifiers and are not planned with. No weights are known for jewels, so the odds of every *roll* on a jewel are not
real, and the plan says so; what an emotion adds is certain.

Forgemarks are steps of the search too: a mark in place of a modifier the plan names (in the grade's currency for
the kind of item: the Irons, the Hides, the Golds, Raw Bloodstone), then the Reforge, which turns each mark into a
Fractured modifier. A mark is a prefix or a suffix of its own, by the client's table, and a real item shows one in a suffix slot, as a
Fractured modifier next to a crafted and a desecrated one. Two things about them are **not confirmed in game** and are taken as the natural reading: the
new modifier comes on the side of the modifier that was marked, and the usual weights decide which one it is.
Every plan that uses a mark says so (code `forgemark` on the steps). The plan marks ordinary modifiers on Rare items
only, does nothing but mark and reforge while a mark is on the item, and takes several marks to be turned one after
another (prefixes first, plain before Greater before Perfect). A new modifier that has to go ends that item, since it is there for good; so
marks are mostly of use where other modifiers may stay. Desecrating again after a mark is not part of the planner.

**The marks per item.** The game sets no limit on Forgemarks ("There is no limit to the number of Forgemarks an item can have",
glossary), and neither do the rule functions, the checker, the search or the paste box. The search places as many on an item as is
cheapest; `marksPerItem` is then the number of modifiers the item holds. A Bloodmark is not one of them: an item takes one, the
game's own limit, beside any number of Forgemarks. More marks make a larger search (about two and a half times the items on four
rings in the tests). Where a craft with every mark has no room, the search is made with two per item, then one, then none, and a
caller can ask for fewer (`solvePlan(C, {maxMarks})`). Such a limit can keep a cheaper plan out: on those four rings the plan with
two marks per item cost 3 to 49 per cent more than with every mark, most where a Forgemark currency is cheap. So a plan from a
search that placed fewer says which limit was in force (in its note and on the page), carries `marksLimited`, states no lower
limit, and is never headed "Cheapest".

**A mark on a wanted modifier** is allowed by the rule functions and not tried by the search yet. It can be cheaper: on small made-up rings of
which every item was listed, by up to a half. So as long as a Forgemark currency (or, for a Bloodforged modifier, a vial) has a price and fits
the item, a plan has `marksUntried`, is not `provenCheapest`, and states no lower limit; the page says why. The limit that is worked out after
the plan (below) counts such marks in, whether or not a Reforge can bring back the modifier that was marked, which no source says. Where a
plan without a mark costs no more than that, it is the cheapest after all.

**Fluxes** are steps of the search for a craft that wants an ordinary resistance. A Flux "Transforms a random Cold or Lightning Resistance
modifier on an item to an equivalent Fire Resistance modifier" (Blazing Flux; Chilling, Crackling and Void Flux for cold, lightning and
chaos), on a Magic or Rare item. So any of the three elements will do, and is turned into the wanted one.
- What is equivalent comes from a table in the game's files: the same tier among the elements, and for chaos a tier of its own (T3 of an
  element gives T2). Nobody has confirmed that the Fluxes go by it; a plan with one says so (code `flux_table`).
- One modifier at random, never a second one of a type (patch notes 1.0.0), never a fractured one (glossary). So a resistance is changed
  before it is fractured. "All Elemental Resistances" is not in the table.
- What nobody knows is never counted on, and a lower limit allows for it: whether a changed essence modifier is still crafted, what happens
  when the type is there already, whether a desecrated modifier can be taken, and a result above the item's level. `plan.fluxOpen` names
  what alone keeps a plan from being called the cheapest.
- Such a craft has about nine times as many items (over a hundred at most) and takes about seven times as long. Where they have no room the search is made with fewer uses of the Fluxes, or none
  (`plan.fluxes`: `true`, `"few"`, `false`; `null`: no step of this craft), and the plan says so.
- The rules are `E.fluxLines(base)`, `E.fluxOf(base, mod)` and the action `{kind: 'flux'}`; the argument and the checks are in
  `docs/review/remaining-mechanics.md`, section 23.

The words of every modifier are held against the client's stats by `check_meaning.py` (section 24 there); `tests/meaning.test.cjs` fails for one
that was not.

**Perfect Flux** changes no modifier: on a base that grants a skill the page names it after the goal, with its price, outside the cost.

**Bloodvials** are steps of the search for a craft that asks for a Bloodforged modifier. The vials' own texts: "Applies a
Bloodmark in place of a suffix modifier of your choice on a Weapon" (Bloodvial of Komaki), "on an Armour Item" (Eldra), "on an
Amulet or Ring" (Rithva), "on an Amulet or Belt" (Sevira). The glossary: "Bloodmarks behave identically to Forgemarks, but
transform into exclusive Bloodforged Modifiers when the item is Reforged. An item may only have a single Bloodmark."
- **The modifiers.** The client has 71 of them; 70 are on bases that the planner has, 257 entries on 56 bases, each with `blood`:
  the vials that give it there (`E.bloodVials(base)`, `E.bloodPool(base, vial)`). Which vial gives which modifier on which kind of
  item is read from the client's tables (`build_client_facts.py`, `bloodvials`); the words are Path of Building's, checked against
  the client's numbers. Each is a suffix of one tier and modifier level 65 that never rolls. On the page such a row says "🩸 only
  from Bloodvial of …". A pasted item that has one keeps it as what it is: a fractured suffix.
- **The mark** goes on a Rare item of level 65 or more that has no fractured modifier, in place of a suffix that is not crafted or
  desecrated, and an item takes one. With it on the item only marks and the Reforge are steps. One Reforge turns every mark, the
  Forgemarks first and the Bloodmark last; the item then has a fractured modifier and takes no further mark and no Fracturing Orb.
  So a Forgemark and a Bloodmark go on together or never. The glossary allows that ("no limit to the number of Forgemarks", "a
  single Bloodmark"), and one real ring in the tests has a Bloodforged modifier and a second fractured one that no other order of
  steps makes.
- **The odds are not published.** The Reforge gives one of the vial's modifiers for the base that can be on the item: none of a
  kind that is already on it. Without anything better the planner takes them as equally likely, 1 in 5 on a ring. `bloodChance`
  (above 0, up to 1; "Chance the Reforge gives a 🩸 mod I picked" on the page) is your own chance in its place. Several Bloodforged
  modifiers can be asked for at once: an item gets one, so they are one target (`anyOf`, by `E.bloodTarget`) and the chance is
  for any of them. Every plan with a vial says which odds it used (the note that starts "Bloodvial:", code `bloodmark` on the
  steps).
- **A miss is for good.** Any other result is a fractured suffix. Where the craft cannot do without the Bloodforged modifier
  that item cannot be finished, and the plan starts over. So the search uses the vial on a cheap item where it can, before
  anything is worked for. That is its own choice, not a rule: on a found item it uses it there.
- **The price is typed.** No price list has the vials. Without a price for a vial that gives the wanted modifier there is no
  plan, and the answer names the vial (`detail: 'needs_a_bloodvial_without_a_price'`, `leftOut`; on the page with the button
  that opens the price boxes). The other answers of that kind: `bloodvial_needs_item_level`, `bloodvial_not_on_a_fractured_item`,
  `one_bloodforged_modifier_per_item`.
- The tested strategies know no vials: for a wanted Bloodforged modifier `planItem` answers `reason: 'needs-a-bloodvial'`
  and the plan is in `solver`.
- The Bloodmark takes no Forgemark's place: the search places it beside any number of them, see "The marks per item" above. Where the item has modifiers that the search only
  counts, its chance for the Reforge is the average over what they can be (on an amulet a suffix that adds to the level of a
  kind of skill keeps the vial's "Level of all Warcry Skill Gems" out).

**Not confirmed in game** for the vials: the odds; the order in which one Reforge turns the marks; that the item has to be of
level 65 (the client's table gives each vial a minimum modifier level of 65, read as for a Greater Forgemark's 35); that a
modifier of a kind which is on the item cannot come; what a Bloodmark is called in a copied item ("Bloodmarked by Rithva" is the
name in the client's table and in the notes of patch 1.0.1; no copied item with one has been seen); and on which pieces of armour
three modifiers can be that go by the kind of defence (by the table's tags: every piece of that defence, shields and foci too).

**Rings and belts from the Genesis Tree** can have minion modifiers that nothing else gives ("Minions have #% increased Critical Hit
Chance"). The planner does not plan the tree. It knows these modifiers (`tree: true`, weight 0; `E.treeOnly(base, target)`), so an item
that has them can be pasted, or given as `start.keep`, and its open places planned. One that the item loses is gone for good: the plan
then buys another such item (`startPrice`), and without that price there is no plan that could lose one. None can be asked for
(`target-cannot-roll`).

Upgrading Forgemarks (Sanguar Resin on weapons and quivers, Sanguar Thread on armour and belts, Sanguar Oil on amulets
and rings; from Acts 1 and 2, up to item level 35) are steps of the search as well. The Reforge gives the modifier they
are on one tier better and fractured, for certain. The plan puts one on a wanted modifier that is one tier too low, or on
one that is good enough, to lock it: after the Reforge no Chaos Orb or Orb of Annulment can take it, so the mark often
comes first. Players report that the better tier can be one the item's level would not let roll; no text of the game
says so, and a step that relies on it carries the code `upgrade_level`. No saved price list has these currencies: type
a price to have them in the plan.

Omen of Whittling makes a Chaos Orb remove the modifier with the lowest modifier level (the level, not the tier: players'
reports). The search uses it where the lowest of the modifiers that can be removed is one nobody asked for, for certain,
however many of those are on the item. For that it has to know levels: a second search notes on every item how the levels of
its unwanted modifiers compare with those of the wanted ones (`steps[].position.levels`: in words under `text`, and what the
omen would take under `lowest`; with three and more of them `counts` says how many of each kind lie below each wanted one).
`steps[].unlike` has the levels at which the same item needs another step, for a listed step where there are any. The second
search works out five to twenty times as many items, so a lower limit comes first: what the
craft would cost if the omen always took the modifier the plan would like to lose. Only where that saves one per cent or more
is the second search made.
`solver.whittling` says what happened: `searched`; `atBest`, that lower limit (however the omen is used, no plan costs less by
the planner's averages; null when it is not known, or when Forgemarks, a rune or Essence of the Abyss were left out for size and
a plan with them could cost less); `lines`, how many levels of the wanted modifiers were told apart, with `linesOf`, of how
many, when there was no room or no time for all of them; `without`, the tools that this second search did without for the same reason
(Forgemarks, runes, Essence of the Abyss: first those that the plan had no use for, which costs nothing; Forgemarks that it uses only
where the plan without them turns out cheaper); `tooLarge` when there was no room or no time for the second search at all; and
`refused` when it came to no plan that is sure to end. The plan
ends for certain, whatever the levels are that it does not know. It is the cheapest of the plans that go by these notes. A
player sees more on the item than the notes say, so a cheaper plan may exist: `provenCheapest` is true only when the plan
costs no more than `atBest`. On an item whose modifiers all have the same level, a jewel, the omen does nothing and is no step.

With three and more unwanted modifiers a note does not tell every level, and the planner guesses the rest: from the orbs the
plan rolls with, whatever has happened to the item since. Mostly the number is right to one or two parts in a hundred, now and
then it is too low by ten. So a plan that uses the omen is held against the rules before its number is given out: it is played
out on full items for a second, and at every step what the step really gives, on average, is compared with what the plan
expects of it (`solver.weighed`: `off`, the error of the number as a part of it, `margin`, its standard error, and `tries`).
That finds the error far sooner than the costs of the tries would. Where the plan surely costs over one part in a hundred more,
`expectedExalted` is the higher number, `toGo` and `expectedCounts` go with it, and a note says so. A plan that surely costs more
than the one without the omen is not used.
Not confirmed in game, and marked on the steps that rest on it (code `whittle_level`): that a
crafted or desecrated modifier counts with its own modifier level, and that the omen passes over a fractured one.

**Bases that hold another number of modifiers.** Some rings and amulets say so in a line of their own: a Penumbra Ring has
"+2 Prefix Modifiers allowed" and "-2 Suffix Modifiers allowed", so it holds five prefixes and one suffix. The planner's base
is the item class ("Ring"); which base of that class the item is comes with the craft: `baseType: 'Penumbra Ring'` for
`planItem` (the names for a base: `E.baseTypesOf(base)`), "Which one" under the base on the page. A pasted item sets it by
itself, by the base's name in its text. Without it the item is a plain one, three and three. There are thirteen such bases
(Dusk, Gloam, Penumbra and Tenebrous rings and amulets; Twisted, Distorted, Lament, Portent and Absent amulets), in
`renderer/client-facts.js` (`baseTypes`), which is made from the client's table of base items. The rule is the game's own, in
its glossary ("Changes to Allowed Modifier Count"): the change is "applied to the base limit imposed by the item's Rarity",
and its two examples are an item with "+1 Suffix Modifier allowed" (one prefix and two suffixes when Magic, three and four
when Rare) and one with "-1 Prefix Modifier allowed and -1 Suffix Modifier allowed" (none when Magic, two and two when
Rare). So a Magic Penumbra Ring holds three prefixes and no suffix, and an Orb of Transmutation gives it a prefix every
time. A Magic Absent Amulet holds nothing: the planner uses no Orb of Transmutation on it (what the orb would do is not
known) and makes it Rare at once. A plan for such a base says what the base holds in its first note. A text with such
lines on a base that the planner does not know, or with other numbers than it has for that base, is not planned: it says
so and guesses nothing. The four bases that take more quality are in the same list. A Breach Ring ("+20% to Maximum Quality")
and a Refined Breach Ring ("+25% to Maximum Quality") are kinds of ring of their own, chosen and pasted like the others: they
hold what a plain ring holds and take 40% and 45% quality, see Quality below. A Greatbow and a Warbow have such a line too; the
planner plans no quality on weapons and takes them for plain bows.

Serle's Triumph (one more suffix) and Astrid's Creativity (a second crafted modifier) are steps of the search in a craft
that asks for one, or whose goal is no item without one (four suffixes; two modifiers that only essences give, on this base
or at this item level). A rune is there for good, and an item that is given up takes its rune along, so the plan sockets it as late as it can. It
pays for every rune, and for an Artificer's Orb with each: whether an item has a free socket it cannot see. A fresh
base has no rune. `start.runes: ["Serle's Triumph"]` says that the starting item holds one; the item is then held to the
limits that its own runes give (four suffixes, two crafted modifiers). `runeSteps: true` lets the plan socket either rune
wherever that is cheaper; it is not the default, because the socket is worth something the planner does not know.
`runeSteps: false` keeps to the old reading, a rune that is on every item from the start and costs nothing; so does a rune
without a price, and the plan says so. It fills a socket like any other. Rings, amulets, belts, quivers and jewels take no
rune. Body armour and two-handed weapons have room for two sockets, other weapons and armour for one (four guides; no
text of the game says). Where a craft asks for both runes and the item has one socket, the plan takes the one it can pay for
if the goal can be met with it, else the other, and names the one it leaves out. Both runes in one item are **not confirmed in
game**, whether the plan sockets them or takes them to be there: a sentence says so, and the step carries the code `two_runes`.

A modifier that the planner does not know (a line of a pasted item that is in no list of its base) stays on the item as an
unnamed modifier: it holds its place on its side and is fractured, crafted or desecrated as the item's text says. Nothing is asked
of the player. Its level, its group and its tags are not known, so:
- a fractured one never leaves. It is an extra modifier that stays for good, and the page plans with extra modifiers allowed
  for it and says so ("This mod is fractured, so it stays: …"). The engine itself calls such an item unfinishable where nothing
  else may stay;
- one that is not fractured can be removed like any other. Omen of Whittling is not a step while it is on the item: the omen
  takes the modifier with the lowest level;
- it is taken to be in no other modifier's way, and it is left out of the odds. That can only make a wanted modifier a little
  likelier than stated. But if it is of the same kind as a wanted modifier, the game never adds that one while it is there, and the
  plan would spend without end: the plan's note says so (it starts "Unknown mod:"), and what to make of many tries without a hit.
In the item it is `E.unknownMod(side, {fractured, crafted, des, name}, n)`; a craft takes them as `opts.others` of
`E.planContext`, `planItem` as `start.unknown: [{side, fractured, crafted, desecrated, text}]`, and a position counts one that
can go under `others[side].unknown`. An item with an unrevealed desecrated modifier, a Forgemark or a Bloodmark is not planned
from: the page says to reveal it or to reforge it first.

Quality on rings and amulets is part of the search in a craft that asks for a modifier by value. Thirteen catalysts each add
quality that makes one kind of modifier larger (Life, Mana, Defence, Physical, Fire, Cold, Lightning, Chaos, Attack, Caster, Speed,
Attribute, Minion: the game's own table), up to 20%, or 40% with "+20% to Maximum Quality" (Essence of the Breach) on the item. So a
worse tier can be good enough: Life of 80 to 99 is "96 or more" with 20% quality, and "+3 to Level of all Spell Skills" is +4 with
40%. The search takes the tier that needs the quality as a result of its own (`steps[].position.needsQuality` names such
modifiers), and the catalysts are the last step of such an item (`steps[].kind: "quality"`, "Flesh Catalyst until the item has 20%
quality"): on an item that has everything else, and nothing follows them. Their price decides whether a plan aims for them.
`solver.quality` is `{tag, tool, percent, count, used}`, or null where no value is asked for or no catalyst helps.

**Rings that take more quality.** A Breach Ring has "+20% to Maximum Quality" as a line of its own and a Refined Breach Ring
"+25% to Maximum Quality" (the client's table of base items, `CLIENT_FACTS.baseTypes`), so they take 40% and 45%
(`baseType: 'Breach Ring'`, "Which one" on the page; `E.kindQuality(base, kind)`). On such a ring a plan's catalysts bring the
item to that much, and its first note says so: Life of 120 is "168 or more" on a Breach Ring and "174 or more" on a Refined one.
A plan that counts on catalysts is for a ring that takes that much quality: the paste box says so of a ring that takes more or
less. **With Essence of the Breach** ("+20% to Maximum Quality", a prefix) on it as well, the ring's own line and the essence's add
up: a Breach Ring takes 60%. Two real Breach Rings of patch 1.0.1 show "Quality: +60%" (`tests/quality.test.cjs`). A plan that
has the essence's modifier as a must counts on 60%: Life of 120 is then "192 or more". (As a must, or as one of the wanted
modifiers where all of them are needed: either way it is on every finished item. One that says `must: false` is never counted on.) For a Refined Breach Ring the planner
counts on 65% as well, **inferred, not seen in game**: its line is the same stat, but no such ring with the essence has been
seen. The plan's note says so, and the essence's steps on a Refined ring carry the code `breach_on_breach`.
Each 1% of quality makes a value 1% larger, rounded down: an item's own text says how much the quality acts on a modifier ("— 20%
Increased" at the end of its line in braces), and the game shows the larger numbers (four real items of patch 1.0.1 are in the
tests; +107 shows as +128 at 20%, 46% as 64% and +3 as +4 at 40%). It acts on fractured, crafted and desecrated modifiers too.
**Not confirmed in game**, and said by every plan that uses catalysts (code `catalyst_quality` on the step): how much one catalyst
adds (guides say 1 to 2%, more on a low item level; the plan counts 1%, so it never buys too few). What another step leaves of an item's
quality is not documented either: that is why the catalysts come last, and why quality that a starting item already has is not
counted. The plan goes by the lowest value a tier can roll, so what it calls good enough is so whatever the modifier rolled; a
lucky roll of a worse tier is not planned with. A value that only the quality gives needs a price for the catalysts
(`impossible-goal`, `needs_quality_without_a_price`, with their names); one that no tier reaches with it is `value_out_of_reach`.
Belts take no catalyst, the Refined catalysts for jewels are not modelled, and Omen of Catalysing Exaltation is no step: the
game does not say how much it does. Where it has a price and could serve a craft on a ring or an amulet, the plan says that it is not
counted and could make the craft cheaper (`plan.catalysing`).

A pasted ring or amulet is read with its quality line ("Quality (Life Modifiers): +20%", the game's own words for the thirteen
kinds). Where a modifier that was asked for by value has the value with the quality that is on the item, it counts, so the ring
with its catalysts is "Finished". Any other item the plan takes without its quality and says so: the next step is that of the same
item without quality, and the cost is with all the catalysts. The numbers in a copied text are the roll without the quality, in the
tier's own range; which modifiers the quality acts on is read from the text itself.

In Node the same pieces are `E.solvePlan(C)`, `E.solverSimulate(C, plan.solution, trials, seed)`,
`E.solverSensitivity(plan.solution)`, `E.solverCompare(E.solverGraph(C), tables)` and, for the page,
`E.solverForPage(C)`, which never throws and returns `{plan, sim, html}`.

`E.wantValue(modifier, value)` makes the wanted modifier for a value, and `E.craftQuality(C)` says what the craft's catalysts do
for it (the kind, the percentage, and per wanted modifier the lowest tier that is good enough without the quality and with it).

**A value on the page.** Next to the tier of a picked modifier there is a field "or at least", for a modifier whose text has one
number and whose tiers all start at a whole number (`E.valueAskable`): 96 is "+96 or more to maximum Life". It is on the Custom
and Jewel tabs, and under Finish My Item on a modifier to add or to make better, so also on a pasted item. The number is the one
the finished item shows. On a ring or amulet, for a modifier that a catalyst makes larger, that is **with the quality**, as
`minValue` is for the engine: the field says "with quality", and the plan adds the catalysts where a tier needs them. A plan
counts on the lowest roll of a tier, so "135 or more" Life on a ring is the best tier (from 120) with 20% quality, never a lucky
roll. With a value typed, the tier chosen beside it does not count.

- A value that is out of reach is refused before any search, with the limit: "No plan can promise more than +144 to maximum
  Life: that is T1 (+120–139 to maximum Life) at its lowest roll, with 20% quality from Flesh Catalysts", and what is in the way
  (a better tier's item level, no catalysts on this base, no catalyst for this modifier). The limit is where the search itself
  refuses the craft (`valueMost` and `valueProblem` in `plan-view.js` make the checks of `solverPlanWork`); whether there is a
  plan at the limit is the search's to say.
- Anything that is no whole number above 0 (text, a negative number, a decimal, nothing but spaces counts as empty) makes no
  plan: the page says what to type. A value with "through a bone" ticked is refused as well.
- Where no tier has the value by itself, the older fixed recipes give nothing (`autoSimulate` returns no strategy and the
  reason): they know no catalysts and would stop at an item without the value. That is the page's `value-needs-quality`.
- A saved craft and a craft code keep the value (`picks[].min`, with `ti` set to the tier a planner without values would take).
  Older ones have none and load as before. A saved value that is no number is put in the field as it is, and Generate says so.
- "Plan from this item" carries the value along: a modifier on the item at a tier that has the value at its lowest roll stays,
  a worse one is set to "want it better" with the value.

A method of your own can be priced against the plan: `E.solverFollow(plan.solution, rule)` asks
`rule(item, steps, id)` for a step on every item the method can come to and returns its expected cost, or says that
the rule has no step for some item (`no-step`) or can go on for ever (`not-certain`). `item` is the position as data,
`steps` the steps the search knows for it. The plan never costs more than a method that can be written this way;
`tests/solver.test.cjs`, `tests/solver-steps.test.cjs` and `tests/essences.test.cjs` hold methods players describe as such rules.

The crafting rules themselves can be asked directly. With `C = E.planContext(...)` and an item
`{rarity, mods}`: `E.legalCraftActions(C, item)` lists what can be used on it now, `E.craftRefusal(C, item, action)`
says why an action cannot be used, `E.craftOutcomes(C, item, action)` gives every result with its exact chance,
and `E.craftResultState(item, result)` gives the item afterwards.

### The next step for a pasted item
The plan has a step for every item it can come to, thousands of them; the page lists the likeliest. For the others there is the
box above the cards: copy the item in the game, paste it, and the page shows the step for exactly that item. How it goes:
1. `readItem` (`renderer/item-reader.js`) reads the text. Since patch 0.5.0 the game always copies the advanced form, with the side, the
   tier and the range of every modifier, so the text settles nearly everything. `readMatches` finds the modifier and its tiers
   in the data by its words and its range. Import on the Finish My Item tab uses the same reader.
   A text without those lines in braces (a trade site, an old copy) does not tell a modifier with two lines from two modifiers. Import
   tries both for lines that follow each other (`readJoins`): it takes the only way that can be on the item and says so, or asks. What such a text
   can't show (a number that two modifiers make together, lines of one modifier that stand apart) the page says every time. The box under a plan refuses it.
   A text of more than 20,000 characters is no item and is not read at all (`readTooLong`; a craft code stops at 200,000). An item
   whose text says "Unmodifiable" takes no currency (the game's error is "Target is unmodifiable."): the paste box and Finish My
   Item stop there and say so.
2. `askRead` (`renderer/plan-ask.js`) holds it against the plan's base and item level, and lists every reading of what is open.
3. `planStepFor(kept, item)` (`renderer/plan-view.js`) says what the solved plan does with an item. It never searches: it looks the item
   up, as it is and then as the plan sees it (a reveal that missed is any "desecrated modifier that was not asked for" to the plan).
   Where the real item differs from what the plan reckons with, it says that the plan has no step. The plan's chances are an average over
   items that are alike to it; those on this card are worked out by the rules for the item itself (`planDraw`). `planKeep(plan)` is the
   part of the solution that all this takes: the plan without the steps that it does not take (`solverSlim`). The worker that solved the craft holds it until the plan is dropped.
   A Reforge turns every mark on the item, however many, so its card gives the chances of all of them together: draw after draw,
   each from what the last one left. Items are counted as one where their new modifiers are the same to the goal and keep the same
   modifiers out of the draws still to come; nothing is rounded or sampled. Where that cannot be done (more single results than
   `PV_DRAW_WORK`, or a later mark that nothing could come of), the card says that the planner can't work it out and gives no
   chance at all, never the plan's own, which are those of the first mark alone.
4. `askPlan` asks for all readings at once. Only if the player would be told different things does it put a question, one at a time.
   An unrevealed modifier can be from any of the plan's own bones: an Ancient one counts as that (`planKeep().bones`, so the plan has its step right after it), and
   where the plan uses several bones for that side and does not say the same to them, the question is which one it was (`askBones`).

A made jewel that is pasted under Import is a wish list: jewels are planned from a new base, and the page says so. Stop during the second search of a
craft, the one without a bone, ends that search too, and the answer says that it was stopped.

An item outside the plan is said to be outside, with a button that fills it in under Finish My Item with the same goal: a
new plan, never made without being asked for. `tests/plan-ask.test.cjs` plays plans out on full items, writes each one as the game's text and
pastes it. What the page has to say is worked out in `tests/support/paste-along.cjs`, from the solver's own step and from what the rules allow
on the item as it really is, not from the page's code. For a Reforge of two to six marks (rings, a belt, jewels, with a Bloodmark
among them) the card's chances are also held against every item that the rules can give, counted one by one, and against the
rules played out 30,000 times. Do not steer a test around an awkward item: that is where the mistakes were.

### When the engine learns a new step
The page draws `solver.steps`, so a new step shows up by itself, but some of it needs words:
- a new code in `steps[].unconfirmed` needs a sentence in `PV_UNSURE` (`renderer/plan-view.js`). Until it has one the card
  still says that part of the step is not confirmed, with the code; a test compares the two lists.
- a new field of `steps[].position` needs words in `pvItem` or `pvExtras`. Without them two items that call for different
  steps can read the same on the page; a test draws random crafts and looks for that.
- the levels of the mods nobody asked for (`position.levels`) are told on a card only where they decide: where two cards read
  the same otherwise, or the same item needs another step at other levels (`steps[].unlike`). Then all of it has to be there, also
  which kinds of mod are below a level (`counts[].by`), not only how many. `tests/support/card-reader.cjs` plays a plan out as a
  player who knows nothing but the cards, and it must come to the plan's step and see Omen of Whittling take the mod its card
  names. It counts the mods a card speaks of, too. Words that it does not know make it stop, so new ones are written there a second time.
- one mod can be in two lists of a position: marked to remove, and in the way of a wanted one. `planSolved` notes that
  (`blockers[].named`), so that a card names it once. The worker sends the plan off without its tables, so what the cards need
  of those has to be put into the steps before that.
- a new currency gets its price box from the engine's own tables (`pricedTools` in `renderer/price-book.js`); a test walks
  through every step of every base. A tool without a price is never given one: the plan names it as skipped.
- a new kind of modifier or mark on an item needs its line in `readItem`, its reading in `askRead` and its state in `planStepFor`. Only
  `planSolved`, `planForPage`, `planKeep`, `planStepFor` and `planDraw` know the solver's insides.
- practice (`renderer/practice.js`, `docs/practice-engine.md`) lists the engine's own steps, so a new step is there by itself. A new refusal
  code of the rule functions needs its sentence in `PRACTICE_WHY`, and a new kind of step (`CRAFT_KINDS`) a craft in
  `tests/practice-rules.test.cjs` on which it can be used: the tests fail until both are there.

What the page asks of the solver: `essencesBelowLevel` as the box says (ticked by default, like the engine);
`startRunes` for the runes ticked as being in a found item; `runeSteps: true` only when the box "whenever that's cheaper"
is ticked, which it is by default; a saved craft keeps what its player chose. A goal that needs a rune gets one without any
box. Everything is in one search.

**One plan, when it is done.** While the search runs the page shows what it works on, for how long, and a Stop button, and no plan or cost (`planDrive`, `planWord`). There is no
limit of time. Stopping shows the best plan that the search had in hand, labelled as that. The worker runs beside the test of the older strategies, and stays: it answers for
pasted items, and goes on playing the plan. When that says that the plan costs something else than it claims (by over half a percent, and surely), the page corrects the number,
and says from what to what (`planCheckWork`, `showChecked`). That never changes the heading. Do not give a search a second worker: all workers of a page share one heap of about 4 GB.

**Memory.** The page asks the app how much memory the computer has (`poeapi.memory`), and a search may keep half of what is free, at most half of all there is (`searchRoom`). `main.js`
gives the heap its full 4 GB with `--max-old-space-size`; that reaches the worker, in the packaged app too. The large tables are not in that heap.

The heading says "Simplest good plan" where the plan costs a little more than the cheapest one that was found and is less work (`plan.simple`). The line under it says so with both numbers: what the
cheapest one costs less, how many bases and steps each of them takes, and from which price of a base on this plan is the cheaper one (`pvSimple`). It says "Cheapest plan" only with `provenCheapest`, and not where the odds or a price are only guessed (nor where a mark can be used, `marksUntried`; nor, with `marksLimited`, where the search had no room for every Forgemark and placed two or one per item: the game sets no limit); else it is "Best plan found", and the answer says
why it is not proven and how much could still be saved at most (`planOpen`, from `least`; for a simple plan as long as the cheapest one is not proven). The tools that were skipped for want of a price stand right under the
heading. All of it holds by the planner's averages, and the page says that too.

A card that starts over says why: what is wrong with this item, and what fixing it would cost against a new one (`pvOver`, from `steps[].over`): "Your item has 3 mods you don't want and none that you do. Fixing
it would cost about 120 ex on average, and a fresh base costs 94 ex." Of an item that has some of the wanted mods it says how much more going on with it would cost. The answer for a pasted item and practice say
the same of the item in hand.

**After the plan** two things go on in the background, one after the other (`planAfterWork`). First the plan is played on, to check its cost (`planCheckWork`). Then a better lower limit is worked
out (`solverProveWork`): the search with levels once more, where the player may choose whatever the planner does not note of the levels. No craft costs less than the best way through that, by the
planner's averages; the argument is in `docs/review/remaining-mechanics.md`, section 21. It begins when the plan's own graph has gone, in the room that this had, takes from a moment to a minute or
two, and ends with the plan (a new Generate). Nothing in it goes by the clock. When it is there the page says how much can still be saved at most by it, or that the plan is the cheapest (only where
the check has found the cost to hold), and that the check has finished. Where it does not come to its end nothing changes. For Upgrading Forgemarks and for Bloodforged goals there is none.

**One base only: two plans.** With the box ticked the sure plan shows first. Behind it the worker looks for a riskier one (`planRiskWork`, before everything else that goes on there, and standing still while somebody
practises). When there is one that is worth it, a window asks (`showRisky`, `riskAsk`, `riskQuestion`): once, only over the plan that it is about, and not after the craft was changed. Escape and the button with the focus keep
the safe plan. A line under the cost lets the player change their mind, both ways (`takeRisk`). The answer swaps what the page calls the plan (`SOLVED.plan`, `ask`, `practice`, `about`; the sure one waits in `SOLVED.sure`), so the
cards, the shopping list, a pasted item, the copied steps and practice go by the plan that was chosen. It is remembered by craft (`riskSaid`) and saved with it (`risky`): the same craft gets the same plan again without a
question, as long as the risk is no greater, and somebody else's code asks. Where nothing is sure the page says so, and the riskier plan or the question for the item's worth comes with it. Every card with a step that can ruin the
item has a red warning with that step's odds (`pvRisk`). The worth is the field that else has the price of another item like the first (`showOneBase`).

A craft that is too much even for the smallest search ends without
a plan (`search-limited`); `planNoneHTML` says so and what the player can do.

`node tests/browser-smoke.cjs` drives the real page in Chromium (it needs Playwright; see the top of the file).

### Changing the engine without changing what it does
- `npm test` includes `tests/golden-traces.test.cjs`: 20 crafts, 4,000 simulated trials, every step pinned.
  Re-record with `node tests/tools/record-golden-traces.cjs --keep` only when a change is meant to alter a trial.
- `node tests/tools/engine-diff.cjs --old <older craft-engine.js>` compares two engine builds on seeded random
  crafts; add `--scripted` to compare them on random items and random action lists, which reaches the
  failure paths no real plan takes.
- A search that is changed has to be held against `tests/bench/results.json`: 217 crafts with their price, time, memory and proof. `node tests/bench/run.cjs . out.jsonl 'page:{"simple":false}' 0 4096 . 2`
  measures them (two at a time, some 20 minutes; `simple: false`, for the prices in that file are those of the cheapest plans), and `node tests/bench/table.cjs out.jsonl` says how often a craft is dearer than the best price that is known.

### Changing a crafting rule
`tests/checker/rules.cjs` states the rules a second time, from the game's own texts, without loading the engine.
`npm test` replays simulated crafts through it and puts every action the engine knows to both on random items;
`tests/checker/order.cjs` holds the reasons the order of two steps can matter. A rule change goes into the engine
and into the checker, each written from the source, not copied from the other. A known defect is a test marked
`todo` that states what the rules say; fixing the defect makes it pass, and the mark is then removed.
`POE2_CHECK_SEED=7 npm test` runs the random parts on other items.
`tests/support/own-rules.cjs` goes one step further for small crafts with a modifier that has to be fractured: it lists every item and every
step from the rules alone, with none of the planner's functions, and works out the least cost. `tests/fracture-rules.test.cjs` holds the
search against it: the cost, what the plan's steps cost by those rules, and how each item is read (finished, lost).

## Develop it (in VS Code)
1. **Open the folder:** VS Code → File → Open Folder → `poe2-craft-planner-app`.
2. **Install dependencies once:** open the built-in Terminal (Ctrl+`) and run `npm install`.
3. **Run it live as a desktop app:** `npm start` — opens the app in a window. Edit `renderer/index.html`
   or `renderer/data.js`, close and `npm start` again to see changes. (All the app logic lives in
   `renderer/` — it's plain HTML/CSS/JS, no framework.)
4. **Refresh the mod data after a patch:** `npm run refresh-data` (re-downloads Craft of Exile's dataset). From a
   copy of that file saved earlier, without the network: `python3 build_data.py --source poec_data.json --as-of
   2026-12-23` (the Time-Lost jewels are then carried over from the `data.js` already there). The first line of
   `data.js` names the day the file was downloaded.
5. **Refresh the client facts after a patch:** export the client's tables with the public `pathofexile-dat`
   tool (the table list is at the top of `build_client_facts.py`), then run
   `python3 build_client_facts.py --export <folder>`. The tables themselves are never committed; only the
   small derived file `renderer/client-facts.js` is, and its header names the patch it came from.
   With `POE2_CLIENT_EXPORT=<folder>` set, `npm test` also checks that the committed file matches the export.
   After a patch do this before step 4: `build_data.py` reads from this file which Liquid Emotion adds what to a jewel, and it
   holds every modifier that only an essence or alloy gives against it: the side, the groups and the values are the client's.
   `python3 build_data.py --again` does the same for the `data.js` already there, without a download.
6. **When a patch is newer than Craft of Exile's file:** `build_data.py` puts in what the patch changed, each time it runs
   (`patch_1_0_1`). For patch 1.0.1 (23 December 2026) those are 22 value ranges on rings and amulets, which are the client's own
   and agree with the patch notes line by line, and three changes to how often a modifier appears ("25% more often"), which only
   the notes give: the game publishes no weights, so the weights of the file are multiplied by that much, the modifiers are
   marked (`w101`), and a plan that rolls for one of them says what its odds rest on (code `patch_weight` on those steps). Each
   changed tier keeps its range from before (`was`): "Existing items can be updated by using a Divine Orb", so an item can still
   show it. The reader takes both ranges and says which one it saw; a range that is neither is said to be another ("the game
   shows other numbers than the planner has"). That needs the ranges in the text, as the game copies them. Lines
   without them (typed by hand, or from an old copy) are read by their number alone, so a roll from before the patch that is
   below the range of now reads as the tier below. The script stops when the file has neither the old nor the new value, so a later
   file of Craft of Exile's that has the patch in it is noticed. The page's header names the patch that the data is for.
7. **After a change in `solver-core/` (Rust):** `node tools/build-solver-core.cjs` builds the module and writes `renderer/solver-core-wasm.js`; with
   `--check` it only says whether that file is what the sources give. It needs [rustup](https://rustup.rs); the version of Rust is in
   `solver-core/rust-toolchain.toml`, and there are no other crates. Nobody else needs Rust: the generated file is committed, and the app is built from it.
   The JavaScript in `craft-solver.js` is the reference: a change of `solverRoundsWork`, `solverFirstWork`, `solverGroupsWork`, `solverPassesWork`, `solverExactValues`, `solverSorted` or
   `solverSafePlacesWork`, in the loops of `solverLevelWork` and `solverLimitGraphWork` or in the arithmetic of `solverNotes` has to be made in both, and `tests/solver-core.test.cjs` fails until they agree to the last bit. `POE2_SOLVER_CORE=1` in front of any test
   makes the engine use the module (without it Node uses the JavaScript).

## Build the Windows app and release an update
- `npm run dist` builds `dist/PoE2-Craft-Planner-Setup-<version>.exe`, an installer for one user without admin rights. It works on
  Windows and on an Apple Silicon Mac (`toolsets.nsis` in `package.json` brings a native installer tool).
- `npm run dist:dir` builds only the unpacked app, in `dist/win-unpacked/`.

**A release that the app can update to** needs these three files under the tag `v<version>`:
1. the installer,
2. `latest.yml`, which the build writes next to it,
3. the signature: `npm run sign-update -- dist/PoE2-Craft-Planner-Setup-<version>.exe <version> <private key.pem>` writes the `.sig`.

The app downloads a newer release in the background, checks the signature with the public key in `updater.js`, and offers a restart. It
never installs by itself, and never without a good signature. A beta (`1.8.0-beta.2`) is offered betas and releases, a release only
releases. The private key stays off GitHub. If it is lost, users have to download one version by hand that carries a new public key.
The zip and the portable `.exe` up to 1.8.0-beta.1 can't update themselves.

## Adding features
Everything the user sees and every bit of crafting logic is in `renderer/index.html` (and the mod data in
`renderer/data.js`). Add UI or engine features there exactly like the web version — `main.js` just hosts it
in a window. Build again as above for a fresh `.exe`.

## Notes
- **Size:** Electron apps bundle a browser engine, so the app is ~350 MB unpacked (~145 MB zipped). That's the
  cost of the easy cross-platform path. If size ever matters, the tiny alternative is Tauri (~10 MB), which
  needs a Windows or cloud build.
- Mod data © Craft of Exile (community tooling), with the changes of patch 1.0.1 from the game client and its patch notes. Crafting logic and data target **patch 1.0.1** (Bloodmarks not modelled yet).
