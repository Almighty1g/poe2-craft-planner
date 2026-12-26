# The remaining crafting mechanics: what was built, why, and where to push

For the engineer who built the stack up to `f0ef7f6b` (`feat/forgemarks`, #30) and reviews what came after it. It assumes you know the engine at that commit and nothing of the work since. Each mechanic has its own draft pull request, stacked on the one before, and its section here is written in the same pull request.

| # | Mechanic | PR | Last code commit | Status | Open questions |
|---|---|---|---|---|---|
| 1 | Essences below the level of their modifier | #31 | `0a931a4` | built, planned by default, labelled "not confirmed" | does it hold in 1.0, and for Perfect Essences and alloys? |
| 2 | Emotions on jewels | #32 | `aa9f233` | built, planned by default; one part labelled "not confirmed" | on a full side, does the removal come from the emotion's side; what decides between the two modifiers of Potent Liquid Ferocity; do Crystallisation omens act on emotions |
| 3 | Forgemark upgrades (Upgrading Forgemarks) | #33 | `72108ae` | built, planned when the currency has a price; one part labelled "not confirmed" | can the better tier be above the item's level; what does the mark do on crafted and desecrated modifiers |
| 4 | Essence of the Abyss | #34 | `8b09481` | built, planned in crafts with a desecrated modifier and a typed chance; labelled "not confirmed" in part | does the desecrated modifier come on the Mark's side; does a lich omen work on that bone; what does "of a higher tier" do to the reveal |
| 5 | Adding a rune socket as a plan step | #35 | `34af5d3` | built; used where the goal needs it or the craft asks for it | can both runes be in one item; should the plan use a rune unasked when that is cheaper |
| 6 | Omen of Whittling in the search | #36 | `30703d2` | built, planned when the omen has a price; one part labelled "not confirmed" | does a crafted or desecrated modifier count with its own level; is a fractured one passed over; what does the omen do together with an Erasure omen |

A pull request cannot contain its own last commit hash. The table and the sections name the last commit that changes code or tests; the commit after it only touches this file.

Catalysts and quality are not part of this work; they stay with their branch.

## The ranking, and why

Easiest and best evidenced first, decided after reading the client data and checking the weak spots again:

1. **Essences below their modifier's level.** The smallest change. A first-hand report fits the client's own numbers exactly, and if it were wrong the game would refuse the essence.
2. **Emotions on jewels.** The item text and the client's table of outcomes state the rule; it is the essence swap again, with its own data.
3. **Forgemark upgrades.** The glossary states the rule and nothing in it is random; it only matters up to item level 35.
4. **Essence of the Abyss.** Was thought to rest on one wiki. The 1.0 client's glossary has an entry for the Mark that settles what the next bone does with it, and the client's table gives the odds of the side.
5. **Adding a rune socket as a step.** The texts are clear, but the item's limits have to move from the craft into the item's state.
6. **Omen of Whittling in the search.** The best documented rule of all six and already in the rule functions; the work is in the search, which has to learn modifier levels without getting slower. (It was the hardest, as expected.)

Skipped as blocked: nothing. Two parts were left out because nobody can confirm them: Omen of Whittling together with an Erasure omen (section 6), and the grades of Essence of the Infinite below Perfect, whose odds are not in the client's table (below).

## How claims are marked

- **[game text]**: an item's own description, the in-game glossary (the pop-ups on underlined words), the client's tables, or official patch notes.
- **[players]**: first-hand reports or guides; not official.
- **[assumed]**: nobody says; the reading the planner uses. Every plan that depends on one says so.

Every step of a plan that rests on something unconfirmed carries a short code in `steps[].unconfirmed`, and the plan's `caveats` say it in a sentence.

Worked examples: `node docs/review/reproduce-remaining-mechanics.cjs` prints them all; with a name, one of them. Prices are typed in the script.

## Found on the way, outside the six

- **The search knew only one grade of an essence** (fixed in section 1's pull request, first commit). In 1,552 of the 2,808 cases in the data, two or three grades give the wanted tier or a better one. The search took the one with the lowest modifier level, whatever it cost. With the Greater essence cheaper than the plain one, which is common, an amulet with Life T5 was planned at 9.05 ex instead of 0.77 ex.
- **Patch 1.0.1 (23 December 2026)** came out after the modifier data was saved. By a news site's summary (the official post was not readable from here) it makes some modifiers on rings and amulets more or less frequent and changes their values. None of the six rules is affected; the weights in `data.js` are, and need a refresh by whoever owns that.
- **Perfect Essence of the Infinite** adds one of three modifiers, and the client's table has a weight for each (50, 50, 50). It is not planned with, because the data marks it "one of several". The weights are now in `client-facts.js` (`weightedEssences`), so it could be a step with known chances. The lower grades of that essence have no weights in the table.

---

## 1. Essences on items below the level of their modifier

Pull request #31, branch `feat/essences-below-level`, on `feat/forgemarks` (#30). Last code commit `0a931a4`.

### 1.1 The rule

| Claim | Mark | Where to check |
|---|---|---|
| An essence gives its modifier even when that modifier's level is above the item's level. | [players] | Official forum, thread 4020634 (27 November 2026, patch 0.5): a Greater Essence of Abrasion on a weapon from Act 2 gave it "a level 48 requirement". The client lists level 60 for the modifier this essence gives on weapons, and an item asks for 80 per cent of its highest modifier's level: 0.8 x 60 = 48. No weapon from Act 2 is of item level 60, so the whole modifier went on. |
| An item asks for 80 per cent of the level of its modifier. | [players] | The report above, and a guide's hands-on example: a wand with a level 5 modifier asks for level 4. |
| The essences' texts name no level. Tools that have such a limit show it: "Minimum Modifier Level" on the Greater and Perfect orbs, "Maximum Item Level" on Gnawed bones and plain Forgemarks. | [game text] | The item boxes; glossary entries *Minimum Modifier Level* and *Maximum Item Level*. |
| Against it: two guides write that the item's level caps an essence's tier or that most Perfect Essences need item level 72. | [players], no test described | Community guides, August and December 2026. |
| The same holds for Perfect and Corrupted Essences and for alloys. | [assumed] | The one report is about a Greater Essence. |
| It still holds in 1.0. | [assumed] | The 1.0.0 notes do not mention it. |

A tier that no essence gives stays out of reach above the item's level, as before.

### 1.2 What changed

- `renderer/craft-engine.js`
  - `simCtx`: new option `essencesBelowLevel`, default on; `false` keeps essences within the item's level, as before.
  - `craftSpec`, both essence kinds: the refusal `essence_above_item_level` only applies when that option is off.
  - `essenceRecipes(C, target, kind)`: every essence that gives a target at its tier or better. `simEssenceRecipe` is its first entry with the name on the target, for the tested strategies.
  - `targetRollable(C, target)`: can an orb give it. `targetReachable` is that, or an essence.
  - `aboveItemLevel(modifier, itemLevel, essencesBelowLevel)`: is a flattened modifier out of reach at this level. `finishInputError` uses it, and accepts a *crafted* modifier above the level on a starting item when an essence gives that tier.
  - `essenceLevelNote`, `essenceAboveLevel`: the sentence and the test behind it.
  - Tested strategies: `policy.unrollable` lists targets no orb can give. Losing one ends the trial with `target_cannot_roll` instead of rolling to the action limit, and `candidateStrategies` offers only strategies whose essence gives such a target.
- `renderer/craft-solver.js`: `essU` and `essR` of a target are lists now (all grades); `solverRecipe`; the note in `solverCaveats`; `solverUnconfirmed` and the `unconfirmed` codes on listed steps (`essence_level`, and `forgemark` for the steps of #30).
- `engine.cjs`: option `essencesBelowLevel` of `planItem`; three more exports.
- `tests/checker/rules.cjs`: question B6 answered from the report; the checker allows the step and names the assumption.
- `tests/tools/engine-diff.cjs`: `--new-options <json>` gives every craft of the new engine an option, to show that a rule is the only difference.

No new action kind, state field, tool key or price key.

### 1.3 Design choices

- **On by default and labelled, or off until confirmed?** On. The evidence is first-hand and fits the client's numbers; the loss if it is wrong is small, because the game refuses such uses instead of eating the item; and without it a low-level item has no plan at all for these tiers. The option turns it off.
- **Which essence?** All grades go into the search and the price decides. The old choice (lowest modifier level) made sense when the item's level could rule a grade out, and was wrong on price even then.
- **The tested strategies follow the rule too.** Leaving them out would have meant two answers to "can this be made". The price was that they could roll for a tier that never comes, hence `unrollable`. A side effect: one existing test went from 15 seconds to under one, because the same endless rolling happened with the essence-only modifiers of #29.
- **Dropped:** warning about the level needed to equip the item with a number in it. The 80 per cent rests on two player reports, so the note only says that the level goes up.

### 1.4 Order of operations

Nothing new in the order: these are the essence steps of #29 on more items. What they need and close off is unchanged and in the state already: a Magic item (Lesser, plain, Greater) or a Rare one (Perfect, Corrupted, alloys); no modifier of the essence's group on the item (`solverBlocked`); the crafted slot free (`solverCrafted` against `craftedCap`); afterwards the crafted slot is taken. One effect on order is worth knowing: on a low-level item a rolled *low* tier of the wanted modifier now blocks the only way to the wanted tier, so the plan gives such an item up or removes the modifier first.

### 1.5 Worked example

`node docs/review/reproduce-remaining-mechanics.cjs essence-level`

A ring of item level 30 wants Life T3 (modifier level 38), others may stay. Transmutation 0.23 ex, Essence of the Body 9.10 ex, fresh rings 5 ex.

1. Normal ring: Orb of Transmutation. The Life tiers that roll at level 30 weigh 4,000 of 71,500, so p = 8/143 = 0.055944 of the rings get a Life modifier that is too low.
2. Magic ring with a Life modifier (p): the essence is refused ("This item already has a mod of this type"), so the plan starts over: 5 ex and back to 1.
3. Any other Magic ring (1 - p): the essence, 9.10 ex, finished. This step carries `essence_level`.

Cost = (0.23 + p x 5) / (1 - p) + 9.10 = **9.6399 ex**. Solver: 9.6399. Played out 20,000 times: 9.635, standard error 0.009. With `essencesBelowLevel: false` there is no plan (`target_cannot_roll`).

`essence-grades` does the same for the choice of grade (0.7701 ex by hand and by the solver).

### 1.6 Tests

In `tests/essences.test.cjs`, sections 6 and 7:

- *every grade ... competes on its price*: the cheapest good-enough grade is used, both ways round and at equal prices; fails on `f0ef7f6b`.
- *a wanted tier above the item's level is within reach when an essence gives it, and only then*: reachable, rollable, the option, `planItem`'s answers and messages, and the check of a starting item.
- *its cost in closed form*: the worked example at the test market's prices, to 1e-9; the note, the code, and 3,000 crafts played out.
- *two crafts that look alike*: used at 9.1 ex, not at 300 ex where the tier also rolls; at item level 38 the same step without note or code; with the option off, rolled or no plan.
- *a Perfect Essence below its modifier's level*: the swap on a Rare mace costs exactly essence plus omen at item level 60 and at 82, labelled only at 60.
- *the tested strategies know the rule too*: every strategy offered can reach the goal; a trial without the essence stops with a reason.
- *on random crafts on items of low level*: 14 plans agree with the plan played out, and none of these crafts has a plan with the option off.

In `tests/rules-checker.test.cjs`: engine and checker agree on every essence of an amulet at six item levels, and with the option off the engine refuses exactly those above the level.

Verification: the whole suite with seeds 201, 202 and 203 on the last code commit (364 of 365 pass, the other is the known defect of the bases without weights). 18 planted mistakes: 16 caught, one was a redundant check and is gone, one cannot act (no essence is for Magic and for Rare items both). Solve times are unchanged within a few per cent.

Changed: three random tests draw until they have seen enough (one failed with seed 201, on `f0ef7f6b` too). One golden trace re-recorded (seed 159, a staff of item level 35 whose wanted modifier has an essence above 35; its strategy now uses it). With the option off, 200 random crafts and 6,000 scripts are identical to `f0ef7f6b`.

Not covered: whether the game really does this in 1.0.

### 1.7 Weak points

- **The evidence is one report.** It is from 0.5, for one Greater Essence, and does not state the item's level (only "Act 2"). Two minutes in game settle it: a Greater Essence on any low-level Magic item.
- **Perfect Essences and alloys** are carried along by analogy. A guide that says "item level 72" may have read a data column; it may also be right.
- **Try to break:** a crafted modifier above the item's level on a starting item that is then lost (it should be put back by the essence); a target that both rolls at a low tier and needs the essence for the wanted one, on a full item; two targets that each need an essence on a low-level item (one crafted slot, so there must be no plan without Astrid's Creativity).

---

## 2. Liquid Emotions on jewels

Pull request #32, branch `feat/jewel-emotions`, on `feat/essences-below-level` (#31). Last code commit `aa9f233`.

### 2.1 The rule

| Claim | Mark | Where to check |
|---|---|---|
| "Removes a random modifer and Augments a Rare Basic Jewel with a new guaranteed Crafted modifier"; the Ancient ones the same on "a Rare Time-Lost Jewel". | [game text] | Item text of any Liquid Emotion (the typo is the game's). |
| Each emotion adds one fixed modifier per jewel colour, a prefix or a suffix. Potent Liquid Ferocity and the two Contempts have one of each. | [game text] | The client's table of emotion outcomes; its sides and families are in `renderer/client-facts.js`. |
| One crafted modifier per item, so a second emotion is refused. | [game text] | Glossary, *Crafted Modifiers*; message "This item already has a crafted Mod". |
| A modifier goes even when a slot is open. | [game text] by its wording, [players] for one worked example | Item text; a guide from patch 0.5. |
| With two prefixes and two suffixes on the jewel, a suffix emotion removes a suffix. | [players] | A guide for patch 1.0 says so for Liquid Disgust on a Sapphire. The same is reported for essences. Code `emotion_side`. |
| Which modifier goes is equally likely among those it can remove. | [assumed] | As for essences and Chaos Orbs. |
| A modifier of the same family on the jewel makes the game refuse the emotion. | [assumed] from the essences | Message "This item already has a mod of this type". |
| The Crystallisation omens do not act on emotions. | not known, so not used | Their text names "Alloy, Perfect or Corrupted Essence". |

### 2.2 What changed

- **Data.** `build_client_facts.py` derives `CLIENT_FACTS.emotions` from the client's table: for every emotion the kind of jewel, and per colour the side and the modifier families. `build_data.py` (`add_emotions`) finds the jewel's own modifier with that side and family and notes the emotion on it, as an entry of `ess` with `kind: "r"` and `emotion: true`. Where that does not settle it, `EMOTION_TEXT` has the text the game shows: 12 modifiers the jewel cannot roll (new entries, `essOnly`, weight 0, ids `emotion_...`) and the larger radius of the four Time-Lost jewels. 71 outcomes in all. The rest of `data.js` is byte for byte what it was.
- `craft-engine.js`: in the menu an emotion is one `essence_replace` step with `emotion: true`, `side: "any"`, and no omen. In `craftSpec` a full side takes the removal from that side for an emotion (an essence is still refused there without its omen). `simEssenceRecipe` skips emotions, so the tested strategies never use one; `targetReachable` counts them. `EMOTION_NOTE`.
- `craft-solver.js`: the same rule in `solverOutcomes`; the code `emotion_side`, given only where the side is full, so `solverUnconfirmed` now takes the position; its note.
- `tests/checker/rules.cjs`: which jewel an emotion is for, by name; an omen with an emotion is "not settled"; the removal from a full side is named as an assumption.

Price keys: the 23 emotions that are planned, under the kind `ess` ("ess:Liquid Disgust"). They come with the price book's names because it reads them from the data; the live price source already asks for that category. No new action kind and no new state field.

### 2.3 Design choices

- **The essence step again, or a kind of its own?** The essence step. The rule differs in two points (no omen, the full side), and both fit in one flag. A page that shows Perfect Essences shows emotions without a change.
- **The full side: refuse, as for essences without an omen, or rely on the report?** Rely on it, labelled. For essences the planner can name the side with an omen, so refusing costs nothing. For emotions there is no omen, and a full jewel with good modifiers on one side is what emotions are used for.
- **Typed text or the client's families?** Families, wherever they point to one modifier, because a typed list goes stale unseen. A test holds the data against the client facts for all 26 emotions and 7 jewels.
- **Ferocity and Contempt are left out.** Both add one of two modifiers. For Ferocity players report (three times, patch 0.5) that the new modifier takes the side of the removed one, which would decide the odds; nobody confirms it for 1.0. Contempt also changes how many modifiers fit.
- **Dropped:** a separate caveat about jewel weights for emotions. Every plan on a jewel already says that its odds are not real; what an emotion *adds* is certain, and the note keeps the two apart.

### 2.4 Order of operations

- Needs: a Rare jewel, the crafted slot free, no modifier of the same family, something that can be removed.
- **Before it: whatever fills its side.** With an open slot on its side the emotion can take a modifier of the other side; with the side full it cannot. So an Exalted Orb, which can only land on the open side, often comes first. This is entry SL7 of the order table.
- After it: the crafted slot is taken for good unless that modifier is removed. A Fracturing Orb can still lock it.
- In the state: nothing new. The position's counts per side decide what the step can remove, `solverCrafted` holds the crafted slot, blockers of the family close the step.

### 2.5 Worked example

`node docs/review/reproduce-remaining-mechanics.cjs emotion-order`

A Rare Ruby: two prefixes to keep, one suffix that may stay or go, Life Regeneration (a suffix) wanted. Liquid Disgust 20.33 ex, Exalted Orb 1 ex, others may stay.

- The emotion at once removes any of three modifiers: a kept prefix two times in three.
- The Exalted Orb first: the prefix side is full, so it adds one of 23 suffixes (equal weights on jewels). With h = 1/23 that is Life Regeneration itself: finished.
- Otherwise the suffix side is full, the emotion removes a suffix (50/50 which) and the Ruby is finished. This step carries `emotion_side`.

Cost = 1 + (22/23) x 20.33 = **20.4461 ex**. Solver: 20.4461. Played out 20,000 times: 20.440, standard error 0.029.

### 2.6 Tests

`tests/jewel-emotions.test.cjs`, eight tests; all fail on #31:

- *each jewel modifier ... names it*: all 26 emotions on all 7 jewels against the client facts, four outcomes named in the 1.0.0 patch notes checked by hand, the two-outcome ones left out.
- *an emotion on a Rare jewel*: what goes and with which chances (slots open, side full, a fractured modifier), every refusal, no omen in any step, no essence on any jewel; and the checker's own answers.
- *on 420 random walks over the seven jewels*: engine and checker agree on every step.
- *the search's summary*: against the rule functions on eleven hand-made jewels.
- *the order matters*: the worked example to 1e-9; using the emotion at once costs more than three times as much; the marks and notes; 3,000 crafts played out.
- *a similar jewel where the emotion is not used*: at 2,000 ex the plan rolls instead; without a price the emotion is named as left out.
- *a modifier that only an emotion gives*: planned, also through `planItem`; the tested strategies say they have no plan; two of them on one jewel are impossible.
- *on random jewels*: 16 plans or more agree with the plan played out, basic and Time-Lost.

Not covered: Diamonds (the planner has no such base), the five emotion outcomes that exist only for them, instilling amulets.

Verification: whole suite with seeds 211, 212 and 213, the last on `5819296` (373 tests, 372 pass, the other is the known defect of the bases without weights). The commit after that only corrects a check in the last test, which took the note on emotions for a fault when the plan used a second emotion (seen with seed 313); that file passes with seeds 300 to 330. Against the engine of #31, 199 of 200 random crafts and all 6,000 scripts are identical; the one that differs is a Time-Lost Ruby, where the older engine takes the emotions in today's data for essences and offers them with an omen. 15 planted mistakes, all caught (two after a test or a check was improved).

### 2.7 Weak points

- **`emotion_side` decides the best orders.** If the game instead refuses a full jewel until the random pick lands on the right side, the outcome is the same; if it can remove from the other side and then fail, the "fill first" order is worth less. One try on a jewel with 2 + 2 settles it.
- **Jewel weights are unknown**, so every number that contains a roll is only as good as "all equally likely". The order "fill, then emotion" does not depend on them; its price does a little.
- **Time-Lost jewels** come from a different data source than the others and are assumed to hold two and two.
- **Try to break:** `add_emotions` on a refreshed data file (it stops with a message when a family no longer points to one modifier); an emotion whose family is on the jewel as a *desecrated* modifier; a kept crafted modifier together with a wanted emotion modifier.

---

## 3. Upgrading Forgemarks

Pull request #33, branch `feat/forgemark-upgrades`, on `feat/jewel-emotions` (#32). Last code commit `72108ae`.

### 3.1 The rule

| Claim | Mark | Where to check |
|---|---|---|
| Upgrading Forgemarks "do not roll a new modifier when Reforging the item, but instead upgrades the tier of the Forgemarked modifiers by 1 level". | [game text] | Glossary, *Upgrading Forgemarks*. |
| "They are only available in Acts 1 and 2, and cannot be used on items higher than item level 35." | [game text] | The same entry; the client's table has 35 as the maximum item level. |
| Sanguar Resin is for "a Weapon or Quiver", Sanguar Thread for "an Armour or Belt", Sanguar Oil for "an Amulet or Ring", each on "a modifier of your choice". There is none for jewels. | [game text] | Item texts. |
| The item has to be Rare. | [game text] | The controller texts of all these currencies ("on a rare weapon", ...). This also settles it for the marks of #30, where the checker had it as open. |
| Refused on a modifier of the highest tier, and on one that already has a mark. | [game text] | Messages "Selected modifier is already at the highest possible tier" and "Cannot be applied to Forgemark modifiers". |
| The better modifier comes out Fractured. | [game text] by the bench's words "Reforge it to Fracture its Forgemarks", and [players] | Three guides, two of them with their own items. |
| Exactly one tier, for certain. | [game text] ("by 1 level") and [players] | |
| The better tier can be one the item's level would not let roll. | [players], three sources, hands-on | Code `upgrade_level`. "Highest possible tier" in the message could also be read as "highest for this item level". |
| It works on essence and desecrated modifiers. | one wiki only | Not planned; the checker calls it not settled. |
| How the numbers are rolled inside the new tier. | not known | The planner works with tiers, not numbers. |

### 3.2 What changed

- `craft-engine.js`
  - `MARK_TOOLS` and `MARK_GRADES`: a fourth grade, `upgrading`, with maximum item level 35.
  - `forgeMark(modifier, grade)`: an Upgrading mark carries `keeps: {id, ti}` and the modifier's groups, so its group stays taken while the mark is on.
  - `craftSpec`, `mark`: refusal `mark_at_highest_tier`. `craftSpec`, `reforge`: a mark with `keeps` gives that modifier one tier better with `fractured: true`, one outcome. `markRank`, `markBefore`: the order inside one Reforge, the Upgrading ones first.
  - `targetUpgradable`: the tier just below the wanted one can roll here, so a mark can finish it. `targetLockable`: any modifier of this kind that rolled here can be marked. `targetReachable` counts the first.
  - `upgradeLifts`, used by `aboveItemLevel`: a wanted tier one above what rolls is not out of reach at item level 35 or below. A fractured modifier of such a tier is accepted on a starting item.
- `craft-solver.js`
  - `t.nextType`: "the tier just below the wanted one" is a kind of blocker of its own (flag `n`), split off from "a tier too low"; only where the mark is a step of the search (`solverModel(C, {lifts})`). `solverBlockerKind` finds the kind of a real modifier.
  - Position field `up`: one bit per wanted modifier with an Upgrading mark on it.
  - Two classes of mark step: `cls.up` (the tier just below) and `cls.lock` (good enough already).
  - `upgradeNote`, code `upgrade_level`.
- `engine.cjs`: the message for a tier out of reach names the mark at item level 35 or below; `markToolsFor` exported.
- `tests/checker/*`: the three currencies, the kept modifier, and the lifted tier, written from the texts.

Action kind: `mark` with `grade: "upgrading"` (no new kind). Price and tool keys: `mark:Sanguar Resin`, `mark:Sanguar Thread`, `mark:Sanguar Oil`. For the page: `steps[].position.marks.upgrading` lists the wanted modifiers under such a mark; while it is on they are in `position.blocked`.

### 3.3 Design choices

- **Two uses, not one.** The obvious use is to lift a tier that is one short. The other one follows from the same text and is worth more: marking a modifier that is good enough locks it for the price of one currency, without the odds of a Fracturing Orb. In the example ring of the test the locking is what brings the plan from 404 ex down to 27.5 ex.
- **Lock only where the highest tier cannot roll.** The game refuses the mark on a highest tier, and a position does not say which of the good tiers is on the item. On nearly every modifier the highest tier is far above level 35, so little is lost.
- **One bit per wanted modifier** instead of a count per grade: which modifier comes back is the whole point. Both uses set the same bit, because the Reforge gives the same position. The price is that the Reforge step cannot tell which use it follows; its code is given when the plan locks that modifier anywhere.
- **Included in the limit of two marks per item** from #30. Marking three wanted modifiers for one Reforge would sometimes be better still; the note says that the plan places two at most.
- **No option to turn it off.** The currencies are in no saved price list, so they are only used when someone types a price.
- **The split of the low tiers costs positions**, so it is only made where the mark has a price. Without that a ring of item level 30 with three wanted modifiers went from 1,615 to 2,900 positions for nothing.
- **Dropped:** marks on modifiers that are not wanted (nothing is gained by keeping one for good), and a mark that ends one tier short of the wanted one (it would be fractured there).

### 3.4 Order of operations

- Needs: a Rare item of level 35 or below without a fractured modifier (so before any Fracturing Orb, and before any other Reforge).
- **All marks of an item come before its one Reforge**, because the Reforge fractures and a fractured item takes no further mark. With a mark on the item nothing else is a step, as in #30.
- **The mark often comes first of all.** Everything that removes at random (Chaos, Annulment, a Perfect Essence) is worth more once the wanted modifier cannot be hit.
- It cannot be undone: the modifier is there for good, and so is its slot. The state holds that in `f[i]` as after a Fracturing Orb.

### 3.5 Worked example

`node docs/review/reproduce-remaining-mechanics.cjs upgrade-mark`

A Rare ring of item level 30 with Life T5 (modifier level 24) and a Mana modifier. Wanted: Life T4 (level 33, cannot roll here), any Cold Resistance, nothing else. Sanguar Oil 5 ex (typed), Chaos Orb 1 ex, the same ring again 20 ex.

1. Sanguar Oil on Life, then the Reforge: Life T4, fractured. Both steps carry `upgrade_level`.
2. Chaos Orb: Life cannot go, so it takes the other modifier. The ring then has only Life, whatever was taken, and the new modifier is drawn from the same pool every time: Cold Resistance weighs 3,000 of 67,500, p = 2/45.
3. Until Cold Resistance comes: 1/p = 22.5 orbs.

Cost = 5 + 22.5 = **27.5 ex**. Solver: 27.5. Played out 20,000 times: 27.63, standard error 0.16. With a Chaos Orb before the mark on every such ring: 49.51 ex.

### 3.6 Tests

`tests/forgemark-upgrades.test.cjs`, eight tests; all fail on #32:

- *keeps the modifier ... one tier better and fractured*: every ordinary modifier and tier of every base at item level 35, engine and checker side by side: 3,919 upgrades, 1,234 of them past the item's level, 37 refusals at the highest tier.
- *which currency goes on which item*: tools, item level 35 and 36, Magic, fractured, corrupted and crafted items; three marks of two grades in one Reforge; the checker's assumption, and only where it applies.
- *the search's summary*: both classes and the Reforge against the rule functions on hand-made rings, up to two marks deep; and every ordinary step on rings whose modifiers the search knows by name, so the split of the low tiers is held against the real pool.
- *the mark first*: the worked example to 1e-9, for both uses; a Chaos Orb first costs more; codes, note and page data; 4,000 crafts played out.
- *the same ring where the mark is not used*: at 500 ex, at item level 36, without a price; and Light Radius, whose highest tier rolls at level 30.
- *telling the tier just below from the other low tiers changes no plan*: 25 or more crafts, fresh and bought, cost the same as in an engine that does not split the low tiers; and without a price for the mark they are not split.
- *two wanted modifiers marked before the one Reforge*: exactly two oils; a tier nothing else gives, through `planItem`; two tiers above the item's level refused.
- *on random low-level crafts*: 16 plans or more agree with the plan played out, at least six of them with the mark.

In the tests of #30 the menu has one grade more, and the helper that compares a search step with the rule functions moved to `tests/support/solver-kit.cjs`.

Verification: whole suite with seeds 311 and 312 (381 tests, 380 pass, the other is the known defect of the bases without weights) and with 313 on the last code commit's engine; that one found the fault in a test of #32 that is corrected there. With seed 314, under load, one of 220 tries in one random test ran into its time limit; that test passes alone, four times out of four. Against #32 the staged engine is identical on 200 random crafts and 6,000 scripts, and the solver gives the same cost on 200 random crafts in markets that have no price for the mark (28 of them have no plan in either). 30 planted mistakes, all caught, four of them only after a test was added. One of those showed a slip, fixed since: after the split only one of the two kinds of low tier was marked as having to go. A 31st sat in a check that could never act; the check is gone. Solve times are unchanged (nine crafts, 230 to 21,126 items). The ring of item level 30 with three wanted modifiers: 129 ms before, 123 ms now without a price for the oil, 296 ms with one (3,708 items; its plan goes from 925.62 ex to 276.40 ex).

Not covered: Bloodmarks; the mark on crafted and desecrated modifiers.

### 3.7 Weak points

- **`upgrade_level`.** Locking a modifier that is already the best this item level allows always relies on it. If the game refuses there, those plans fall back to the odds of a Fracturing Orb. One try with any Sanguar currency on a level 30 item settles it.
- **The price is a guess by whoever types it.** These drop in the first two acts only; a plan that needs several of them may be out of reach for a character that is past them.
- **Try to break:** a wanted modifier with two groups under the mark together with a plain mark on the other side; an item that starts with a modifier exactly one tier short *and* marked for removal; the split of "too low" into two kinds on bases where the wanted tier is the lowest but one.

---

## 4. Essence of the Abyss

Pull request #34, branch `feat/essence-of-the-abyss`, on `feat/forgemark-upgrades` (#33). Last code commit `8b09481`.

### 4.1 The rule

| Claim | Mark | Where to check |
|---|---|---|
| The essence "removes a random modifier and augments a Rare item with a new guaranteed modifier"; that modifier is "Bears the Mark of the Abyssal Lord". | [game text] | Item text. |
| The Mark is a prefix or a suffix, with the same weight for both. | [game text] | The client's table of outcomes; in `client-facts.js` as `weightedEssences`. |
| "Desecrating an item with the Mark of the Abyssal Lord modifier always removes that modifier, replacing it with an Unrevealed Desecrated modifier of a higher tier." | [game text] | Glossary, *Mark of the Abyssal Lord* (new in the 1.0 client; the earlier notes had only a wiki for this). |
| The Mark's side is random, whichever side the removed modifier was on. | [players], first-hand, and it fits the table | Official forum, thread 3857143: the omen worked, the Mark "randomly assigned itself to a prefix slot after removing the suffix". |
| The Mark is a crafted modifier. | [players] | Forum thread 3960848. |
| With a Crystallisation omen and no slot left on the other side, the game sometimes refuses the essence and takes it on another try. So the Mark ends on the side with room. | [players] | Forum threads 3858079 and 3864217; a wiki has the error message. |
| The desecrated modifier comes on the Mark's side. | [players] | Thread 3857143: with the Mark on a prefix a Necromancy omen for suffixes is "not valid". "Replacing it" says nothing about the side in so many words. |
| "Of a higher tier" has nothing to do with the modifier the essence removed. | [players] | Threads 3837122 and 3863423. What it does to the choice at the Well of Souls is not published. |
| A lich omen works on the bone that replaces the Mark. | [assumed] | Its text is about "your next Weapon or Jewellery Desecration attempt", which this is. |
| Which modifier the essence removes is equally likely among those it can remove. | [assumed] | As for every other essence. |
| On an item with a desecrated modifier the essence is of no use. | [game text] for the bone ("cannot be Desecrated again") | A wiki says the essence is refused there; one player got it on and was stuck with both (thread 3867914). Not planned. |

The chance of the reveal is the one the user types (`desChance`), after the Mark as after any other bone.

### 4.2 What changed

- `build_client_facts.py`, `client-facts.js`: `weightedEssences`, from two more tables.
- `craft-engine.js`
  - `abyssMarks(C)`: the two Marks of a base with their chances. `isAbyssMark(m)`.
  - Menu: `essence_replace` with `abyss: true` and no `output`, with either Crystallisation omen or none; `desecrate` with `side: "mark"`, the bone alone or with the lich omen.
  - `craftSpec`: both steps. Refusals `abyssal_mark_on_desecrated_item`, `abyssal_mark_takes_the_bone`, `no_abyssal_mark`, `abyssal_mark_fractured`.
  - `craftGoalError`: `abyssal_mark_next_to_a_desecrated_modifier` when the Mark itself is on the wanted list next to a desecrated modifier to add.
- `craft-solver.js`
  - Position field `am`: the side of the Mark, or empty. It counts as a crafted modifier that has to go: in the slots, the crafted slot, the removals, the Fracturing Orb's draw and the finished item.
  - The two steps in `solverOutcomes`; `solverDesecrated`.
  - `opts.abyss: false` leaves the essence out. `solverPlanOf` does that by itself when the search grows past its limit, after it has tried fewer Forgemarks. `plan.abyss` says which it was.
  - `abyssNote`, code `abyss_mark`. The sentence about Necromancy omens is only said when the plan uses one.
- `tests/checker/rules.cjs`, `order.cjs`: the essence, the bone on the Mark, order entries DE8 and DE9.

Tool keys: `ess:Essence of the Abyss`, the bones, the Crystallisation and lich omens; all of them had a price field already. For the page: `steps[].position.abyssalMark` is the Mark's side while it is on the item.

### 4.3 Design choices

- **A field of its own in the position, not "a crafted modifier".** The next bone depends on it, and with Astrid's Creativity another crafted modifier can sit next to it.
- **Without an omen only where both sides have room.** With one side full nobody says where the removal then comes from. With the omen it is settled, so the plan names the side.
- **The Mark on the wrong side is kept in the search.** A bone turns it into a desecrated modifier nobody asked for, which Omen of Light can take off. That is rarely the best way out, but it is a legal one.
- **All steps stay open while the Mark is on the item.** Allowing only the bone and removals saved 6 per cent of the time and made one of seven plans dearer, so it was dropped.
- **The cost of completeness:** crafts with a typed chance have a third more items to work out and take 30 to 55 per cent longer. Other crafts are not touched. Because of the growth there is a second search without the essence when the first one is too large.
- **The tested strategies do not use it.** They price one ordinary attempt, as before.

### 4.4 Order of operations

- The essence comes before the bone: after it the bone needs neither an open slot nor a Necromancy omen (DE8). The bone first closes the essence off (DE9).
- **Before the essence: fill the side the desecrated modifier should not go on.** Then the Mark has only one side left. An Exalted Orb does it for the price of the orb.
- The essence also needs the crafted slot, so it comes before any other essence or after that one's modifier is gone. The bone frees the slot again: a desecrated modifier is not a crafted one. So an essence can still follow the bone.
- Irreversible: the modifier the essence takes. In the state: `am`, the counts per side, the crafted slot; `solverDesecrated` closes the essence.

### 4.5 Worked example

`node docs/review/reproduce-remaining-mechanics.cjs abyss-mark`

A Rare ring with two prefixes to keep, one prefix slot open, and three suffixes that may stay or go. Wanted: a desecrated suffix, typed chance 0.3. The suffix side is full, so a bone with its Necromancy omen has no slot.

1. Exalted Orb (1 ex): the only open slot is a prefix.
2. Essence of the Abyss with Omen of Dextral Crystallisation (11.56 + 69.25 ex): one of the three suffixes goes, one third each. The prefix side is full, so the Mark is a suffix.
3. Preserved Collarbone (77.13 ex): the Mark becomes the Unrevealed Desecrated modifier.
4. Reveal: 0.3 finished; 0.7 a miss, and the ring is bought again for 50 ex.

V = 158.94 + 0.7 x (50 + V), so V = 193.94 / 0.3 = **646.4667 ex**. Solver: 646.4667. Played out 20,000 times: 650.55, standard error 4.15. With the essence at once on every such ring: 913.75 ex, because half the Marks land on the open prefix slot.

### 4.6 Tests

`tests/essence-of-the-abyss.test.cjs`, nine tests; all fail on #33:

- *takes one modifier at random and puts the Mark on either side*: exact chances with room on both sides, with one side full, with each omen; every refusal; both Marks on every base that takes essences, none on jewels. Checker beside it.
- *a bone on an item with the Mark*: on full items, both sides, with and without the lich omen; what is refused; the checker's assumptions by name; the order entry.
- *on random walks that go through the Mark*: engine and checker agree on more than 5,000 steps.
- *the search's summary*: every step of the search, exact, on every ring that six named modifiers can make, with and without a Mark; and on a mace, one and two crafted modifiers allowed, the essences next to the Mark.
- *the order*: the worked example to 1e-9; the essence at once costs more; codes, note, page data; 4,000 crafts played out.
- *a similar ring where the essence is not used*: with a suffix slot open the bone goes in with its Necromancy omen; at 900 ex for that omen the plan turns to the essence; at 9,000 ex for the essence, or without a price, it does not. Crafts without a desecrated modifier never see it.
- *a search that grows too large*: made again without the essence, with the sentence that says so.
- *a ring that bears the Mark already*: the bone first; the goal that cannot be; `planItem`.
- *on random crafts*: 14 plans or more agree with the plan played out, at least six of them with the essence.

Four older tests that list the menu or the client facts know the new entries.

Verification: whole suite with seeds 401 and 402, the second on the last code commit (391 tests, 390 pass, the other is the known defect of the bases without weights). Against #33 the staged engine is identical on 200 random crafts and 6,000 scripts, and the solver gives the same cost on 200 random crafts without a desecration. 36 planted mistakes, all caught, two of them only after a test was added (the Mark and the crafted slot).

Not covered: the essence on an item with a desecrated modifier; a bone on a fractured Mark; whether a try that the game refuses costs anything (players say no).

### 4.7 Weak points

- **The Mark's side decides the plan.** If the desecrated modifier could come on the other side, filling a side first would be worth nothing. One bone on a marked item with a slot open on the other side settles it.
- **The typed chance is used unchanged after the Mark.** If "of a higher tier" thins out the choice at the Well of Souls, the real chance is better or, for a wanted modifier of low level, zero.
- **Try to break:** Astrid's Creativity with an essence modifier and the Mark on one item; a wanted desecrated modifier whose group blocks a wanted ordinary one; an item that starts with the Mark on the wrong side and has nothing else that can go.

---

## 5. Rune sockets as steps: Serle's Triumph and Astrid's Creativity

Pull request #35, branch `feat/rune-sockets`, on `feat/essence-of-the-abyss` (#34). Last code commit `34af5d3`.

### 5.1 The rule

| Claim | Mark | Where to check |
|---|---|---|
| Serle's Triumph: "+1 Suffix Modifier allowed". On a Rare item 3 prefixes and 4 suffixes, on a Magic one 1 and 2. | [game text] | Item text; glossary, *Changes to Allowed Modifier Count* (its own example). |
| Astrid's Creativity: "Can have 1 additional Crafted Modifier". | [game text] | Item text. |
| Both go "into an empty Augment Socket in any Equipment". | [game text] | Item texts. |
| Both are Socket-bound: they "permanently fill any Augment Socket they are placed into" and "cannot be removed, replaced or extracted by any means". | [game text] | Glossary, *Socket-bound Augments*; patch notes 1.0.0 for Astrid's Creativity (its description still says "can be replaced"; the notes and the client's flag win). |
| An item takes one of each. | [game text] | The client's limit for these runes. Players report that the limit counts for the whole character: only one worn item can hold Serle's Triumph (forum threads 3986354 and 3977492). |
| Neither goes into a Corrupted or Sanctified item. | [game text] | Patch notes 0.5.4. |
| An Artificer's Orb "adds an Augment Socket to a Martial Weapon, wand, staff or Armour". | [game text] | Item text. It does not name sceptres; a wiki does. |
| At most two sockets on body armour and two-handed weapons, one on other weapons and armour. | [players], four guides that agree | No text of the game has the number. |
| The rarity of the item does not matter. | [assumed] | No text names one; the glossary's example has a Magic and a Rare item. |
| Both runes in one item. | [assumed] | Two sockets and two separate limits. Nobody reports it. Code `two_runes`. |

### 5.2 What changed

- `craft-engine.js`
  - `limitsWith(base, extraSuffix, extraCrafted)`: the limits, taken out of `simCtx`. `augmentSockets(base)`: 0, 1 or 2.
  - `runeContext(C, usable)`: the craft with the runes as steps, or the craft itself when none is one. In such a craft `C.runeSteps` lists the runes and every item carries `runes`, what is in its sockets.
  - `itemCap(C, item)`: the limits of that item. It replaces `C.cap` wherever the rules look at an item.
  - Action kind `socket` with `rune: "serles"` or `"astrids"`; refusals `rune_already_socketed` and `no_room_for_a_socket`. `craftResultRunes`: a fresh base has none, the item bought again has what the starting one had.
  - `craftGoalError` accepts a goal that is an item with some set of runes the sockets can hold.
  - `simCtx` options `runeSteps` and `startRunes`.
- `craft-solver.js`: `solverContext` (which runes are usable: price and league); position field `rn`, two bits; `solverCap`, the limits by position; the step; a second search without a rune that the goal can do without, when the first grows too large; `plan.runes`, `plan.runesDropped`; `runeNote`; code `two_runes`; goal answer `needs_a_rune_without_a_price`. The plan is played out on the craft as the search took it (`R.C`).
- `engine.cjs`: `planItem({runeSteps, start: {runes}})`.
- `tests/checker/*`: the runes, the number of sockets and the step, written from the texts; order entries AU2a to AU2c and AU5a to AU5d. The order test walks through 500 more crafts, with rune steps.

Price and tool keys: `orb:artificer` (new: "Artificer's Orb"), `rune:Serle's Triumph`, `rune:Astrid's Creativity`. For the page: action kind `socket`; `steps[].position.runes` names what is in the sockets.

**One behaviour of older plans changes.** With the box for Serle's Triumph ticked the solver used to take the rune as part of every item, a fresh base too, and left its price out. Now it is a step and is paid for, once per item. The tested strategies are as before.

### 5.3 Design choices

- **Limits in the item, not two crafts side by side.** The alternative was to solve the craft once without and once with the rune and join them at the socketing step. The joined search is the same thing with more code, because a restart leads from one half back to the other.
- **When is a rune a step?** Three answers were possible: always, on request, when needed. Always is right by the numbers the planner has, but a socket used up is worth something it cannot see, and it makes the search three to four times larger for every weapon and armour. So: when the goal is no item without it, or when the craft asks for it. `runeSteps: true` is there for "always". This is a question for the owner.
- **An Artificer's Orb with every rune.** The importer does not read sockets, so the plan cannot know about a free one. The orb costs 0.89 ex against 174 and 450 for the runes; the note says when to leave it out.
- **A rune without a price** stays free and on every item, as before, if the craft asks for it, because a plan with a gap in its price is more use than none. A goal that needs it gets an answer that names the missing price.
- **Dropped:** counting other augments in the item. A socket that holds one is not free, and the note about the orb covers it.

### 5.4 Order of operations

- The rune comes before the fourth suffix, or before the second crafted modifier (AU2a, AU2c).
- **It comes as late as that allows.** Starting over leaves the rune in the old item, so every random step that can still end the item belongs before it.
- With a slot more an add without a side omen can land on a side that was full (AU2b), so on some items the rune has to wait for that reason too.
- It cannot be undone. In the state: `rn` stays through every step but starting over.

### 5.5 Worked example

`node docs/review/reproduce-remaining-mechanics.cjs rune-last`

Rare gloves with Fire and Cold Resistance to keep; Lightning Resistance and Strength wanted, any tier; others may stay. An Exalted Orb with its suffix omen 1.01 ex, the rune with its orb 174.89 ex, the same gloves again 20 ex.

1. Exalted Orb into the third suffix slot: Lightning and Strength weigh 8,000 each of 68,500, so a = 0.233577 for one of them. A miss buys new gloves.
2. Serle's Triumph in a new socket.
3. Exalted Orb into the fourth slot: the missing one weighs 8,000 of 60,500. A miss buys new gloves, without a rune.

Both hit with d = 0.233577 x 8,000 / 60,500 = 0.030886.
V = (1.01 + 0.233577 x 175.90 + 0.969114 x 20) / 0.030886 = **1,990.48 ex**. Solver: 1,990.48. Played out 5,000 times: 1,979.3, standard error 26.6. A finished pair of gloves has used 7.56 runes. With the rune first it would be 32.4 runes and 6,330 ex.

### 5.6 Tests

`tests/rune-sockets.test.cjs`, ten tests; all fail on #34:

- *which items take a rune*: the number of sockets of every base against the checker's own list; the limits on Normal, Magic and Rare items; every refusal; what stays and what goes on starting over; the crafted slot; a Forgemark on the item.
- *on random walks*: engine and checker agree on more than 4,000 steps, on items with up to four suffixes and two crafted modifiers.
- *the runes are steps where the craft asks for one or cannot do without it*: every other craft is the very same object; missing prices; both runes on body armour, not on gloves.
- *the search's summary*: every step, exact, on every item six named modifiers can make, with every set of runes; and the double add of Omen of Greater Exaltation on every item with a rune that the search comes to.
- *when to socket*: the worked example to 1e-9; the rune first costs more than 1.5 times as much; the number of runes; note, page data; 1,500 crafts played out.
- *similar gloves where the goal can do without the rune*: at 1 ex the plan buys a second try with it, at 174 ex it does not; the second search without it.
- *a desecrated modifier as the fourth suffix*: the rune before the bone; without a typed chance the plan ends with the slot open.
- *an item that holds a rune already*: seen by its four suffixes, or named; `planItem`; also when no other rune can be bought.
- *both runes in one item*: planned, marked and noted.
- *on random crafts*: 14 plans or more agree with the plan played out, seven of them with a rune.

Changed: the test of two essence-only modifiers in `essences.test.cjs` (the plan now sockets Astrid's Creativity and pays for it); the order test; three older tests that step through a plan by hand do so on `solution.C`; and one random test took a tool that none of 300 crafts happened to use for a fault (seed 502).

Verification: whole suite with seeds 501 to 504. The first showed the three tests above, the second the fault in the random test, 503 and 504 are clean (401 tests, 400 pass, the other is the known defect of the bases without weights); 504 is the last commit but one, after which one line without effect was taken out. Against #34 the staged engine is identical on 200 random crafts and 6,000 scripts. With `runeSteps: false` the solver gives the same answer on 199 of 200 random crafts; the other starts from a staff with four suffixes, which #34 calls no legal item and this one an item with the rune in it. 36 planted mistakes: 33 caught at once, two after a test was added, and one sat in that line without effect.

Solve times are unchanged on nine crafts without a rune (230 to 21,126 items). With the runes competing, gloves with three wanted modifiers go from 1,615 to 5,586 items and from 0.23 to 0.9 seconds.

Not covered: bases with other limits or built-in sockets (29 base types, among them three jewellery bases with a socket); the data has none of them as a base of its own.

### 5.7 Weak points

- **The number of sockets** decides whether both runes fit. It comes from guides.
- **`C` and `R.C` are two contexts now** when runes are steps. Code that takes a solution and the craft it was asked for must use the solution's. `solverSimulate` and the trial loop do that themselves; a new caller has to know.
- **Try to break:** `atLeast` over more wanted modifiers than fit, with a rune as a step; a rune together with Forgemarks and Essence of the Abyss on one item (three things that each multiply the items); a starting item with a rune that the caller does not name and the item does not show.

---

## 6. Omen of Whittling in the search

Pull request #36, branch `feat/whittling-search`, on `feat/rune-sockets` (#35). Last code commit `30703d2`.

The rule functions, the checker and the tested strategies had the omen before. The search did not: its positions count the unwanted modifiers and do not say of which level they are.

### 6.1 The rule

| Claim | Mark | Where to check |
|---|---|---|
| "your next Chaos Orb will remove the lowest level modifier". | [game text] | Item text. |
| That is the modifier's own level, not its tier. | [players], many | Official forum, threads 3870171, 4005385, 3774807 and 3852848; a 1.0 guide. |
| With the omen active the game shows which modifier will go. | [game text] | Patch notes 0.1.1, thread 3696353. |
| The omen works on an item with a Fractured modifier. | [game text] | Patch notes 0.2.0g, thread 3774660: on such an item the game "could highlight the wrong modifiers", a "visual bug", fixed there. |
| It passes over a Fractured modifier, whatever its level. | [assumed] | The glossary: a Fractured modifier "cannot be removed or altered". Nobody says that the omen then takes the next one. Code `whittle_level`. |
| A modifier an essence made counts with its own modifier level. | [players], one report | Thread 3852848 (patch 0.3): the omen took the modifier of Essence of Horror, "1 lvl", and left a Life modifier, "38 lvl". The client's table has exactly these two levels. It would look the same if every crafted modifier counted as level 1, so the code `whittle_level` is on these steps. |
| A desecrated modifier does too, once it is revealed. | [assumed] | No report found. Same code. |
| Of several with the same level one goes at random. | [players] | Not needed by the search: it only counts on a level that is strictly the lowest. |

Not built: Omen of Whittling together with an Erasure omen. Two unofficial sources say it takes the lowest on that side, nothing official does.

### 6.2 What changed

All in `renderer/craft-solver.js` unless named:

- `solverGraph(C, {levels: true})`: a search whose items know levels.
  - `solverLines` works out the *lines*: the levels of the wanted modifiers, each at its worst tier that is good enough; at most two of them (`SOLVER_LINES`). A level's *class* is its place between the lines (`solverClass`). The *limit* of an item is the last class below all its wanted modifiers that can be removed (`solverLimit`).
  - Two position fields, 0 in every other search: `hp` for the prefixes, `hs` for the suffixes. One unwanted modifier on the side: its class. Two or more: 1 when all of them are below the lowest line, else the last class.
  - `solverAdd` spreads the weight of an unwanted modifier over the classes. `solverSettle` and `solverHighestLeft` say what is left after a removal.
  - `solverLowest`: the omen's removal. The only unwanted modifier (`solverWithoutUnwanted`), for certain, when its class is within the limit; otherwise the step is not offered.
- `solverPlanOf`: the search without levels as before, then `solverWhittleBound`, then the search with levels where it can pay. The constants stand together (`SOLVER_WHITTLE_WORTH` and the five after it). `solverCarryOver` starts the second search from the first plan with the omen put in.
- `solverWhittleRests` and the code `whittle_level`; the omen's note in `solverCaveats`.
- `plan.whittling`: `null` (no price, or no step of this craft) or `{searched, atBest, narrow?, tooLarge?}`. `plan.notModelled` is always empty now. Option `levels: false` leaves the omen out.
- `engine.cjs`: `solver.whittling`; `solverSpread` exported.
- Three changes that serve every craft:
  - The graph works out what an orb adds to an item once per item, side and minimum level, and puts a Chaos Orb's step together from that (`adds`, `stepOf`). The graph is the same to the last item, chance and word on 107 random crafts; building it takes 40 per cent less time. The words of a step (`why`) are made when somebody asks (`SolverStep`).
  - `solverPassing` worked out loops of more than 400 items with passes over nested lists, 22 seconds for a ring with five modifiers. `solverGroupPasses` does the same on flat arrays in the order the craft goes, in 1 second, with the same results to 1e-12.
  - `solverCheck` took a plan for wrong when it has a rare and very dear turn that none of a few hundred tries took. With the omen that is common: cheap, nearly certain, and now and then the item is bought again. `solverSpread` works out the spread of the cost from the plan itself, and the check looks at it before it says "differs".
- `tests/support/fixed-prices.cjs`: the omen has no price unless a test names one, so the older tests keep their plans.

No new action kind or key: `chaos` with `removal: "whittle"` and `omen:whittle` exist since the common orbs. For the page: `steps[].position.unwantedLevel` `{from, below}` for a single unwanted modifier (null: no such end), and `steps[].position.unwantedLevels` `{prefix, suffix}` with the same for the highest one on each side when there are several.

### 6.3 Design choices

- **A second search, not levels in every search.** With levels a craft has three to four times the items.
- **The bound** gives the omen more than it can do: a single unwanted modifier goes whatever its level. It is solved on the items of the first search. Every plan with levels is a plan there too, at the same price or less, so its cost is a true lower limit for the omen as the search uses it. It settles most crafts, and it is a check: a number of the second search below it is a fault.
- **Whole or narrow.** The whole second search has every step on every item. Where there is no room or no time for it, the narrow one takes only the steps that are close to the best on their item in the first search or in the bound. Its cost is exact for its plan, but the plan need not be the cheapest: on 240 random crafts it was 1.8 per cent dearer on average, and once 59. So `converged` is false for it and a note says so. The alternative was no omen at all for large crafts.
- **Two lines.** On two rings with three and four lines, keeping all of them saved 0.2 per cent at most and brought a third more items. Of two neighbours with the least weight between them the higher one goes, and its modifier is held to the lower one: the omen is then used too rarely, never wrongly. A modifier that is fractured on the starting item needs no line.
- **Only on a single unwanted modifier.** With several the orb takes the lowest, and the item's description does not say which one that is.
- **What an item remembers of the levels** was the hard part. A model that forgets lets the plan hope again at every turn, and the plan then costs more than its number or never ends. Dropped, in this order:
  1. The number of unwanted modifiers per class and side. Exact, but six to seven times the items; 57 seconds for a ring.
  2. Nothing once there are several. A plan put a modifier on, took one off, and counted the one that stayed as low again.
  3. One bit for "one of them is past the limit", then one per side. The limit moves when a wanted modifier comes or goes, and with every move the plan hoped again. On boots 30 of 74 tries never ended; a shield was planned at 294 ex that costs 414.
  4. The omen with several unwanted modifiers, all within the limit. A crossbow had one of level 72 that never was the lowest.
  5. Per side a class for one modifier and nothing for more. Every try ended, but two of 360 random plans cost 31 and 42 per cent more than their number. The plan put a second modifier next to a high one to forget it.
  6. One bit for three or more modifiers without the side: 17 and 10 per cent off on those two. As built it is 1 per cent.
- **As built:** a modifier alone on its side keeps its class whatever happens elsewhere. Among several on a side one is taken to be the high one, and it is only gone when a removal has hit it, with one chance in as many as there are. For the unwanted modifiers of the starting item the level is known and used.
- The average that is left: which class a modifier has that was one of several is drawn from the weights of its kind, not from the orbs that made it.

### 6.4 Order of operations

- Every add or removal before the omen can change which modifier is the lowest (SL10). So the step exists only on items where the answer is certain.
- **Before a wanted modifier of a low level.** Once one is on the item, the limit is its level. The plan uses the omen first and adds that modifier after, or fractures it, which takes it out of the count.
- The orb adds a modifier too. If that one is past the limit the omen is no use, and the plan goes on without it: here a Greater or Perfect Chaos Orb can be the wrong choice although it rolls better.
- Nothing is irreversible beyond the orb and the omen used. In the state: `hp` and `hs` against the limit, which follows from the wanted modifiers on the item.

### 6.5 Worked example

`node docs/review/reproduce-remaining-mechanics.cjs whittling`

A full Rare ring: three prefixes and two suffixes to keep, all of modifier level 75 or higher, and a Lightning Resistance of level 13. Cold Resistance T3 or better (level 60) wanted. Omen 1,161.5 ex, Chaos Orb 2,000 ex, another such ring 5,000 ex. (The orb is that dear so that no gamble without the omen pays, which keeps the sum short.)

With the omen the orb takes the Lightning Resistance: 13 is below 75. The prefixes are full, so a suffix comes, of 82,600 weight in all.

1. Cold Resistance T3 or better, 3,000: finished. p = 0.036320.
2. A modifier of level 75 or higher, 2,000: the omen could take a kept one now. Another ring. h = 0.024213.
3. Anything else: it is the lowest again, so the same step once more.

V = w + (1 - p - h) V + h (5,000 + V), so V = (3,161.5 + 0.024213 x 5,000) / 0.036320 = **90,379.97 ex**. Solver: 90,379.97. Played out 5,000 times: 89,896, standard error 1,244. Without the omen the ring costs 567,699 ex, and the bound says 87,047.

### 6.6 Tests

`tests/whittling-search.test.cjs`, twelve tests; all fail on #35:

- *a position says how the levels compare*: the lines; the class of every modifier a ring can have; one on each side, several on a side; the limit with and without a fractured modifier.
- *at most two lines*: the weights between the four lines of a ring, added up again.
- *the step is offered where the rules take the unwanted modifier for certain, and nowhere else*: every ring with the wanted modifiers on or off and up to two unwanted ones of every level, against the rule functions; every step's results.
- *one unwanted modifier of a low level on a full ring*: the worked example to 1e-9; the spread of its cost, by hand too, and what the check says of a lucky run; the page data; the note; 1,500 crafts played out.
- *several unwanted modifiers*: the omen waits; in every item of the search a step for one side leaves the class of the other side alone; what is left after a removal, by hand.
- *three crafts on which a plan that lost sight of a level went round for ever*: every try ends, the number is right and not below the bound.
- *similar rings where the omen is not used*: too dear; no price; the unwanted modifier has the higher level.
- *a wanted modifier of a low level*: the omen before it is on the item, never after.
- *what nobody confirms is marked*: the code on exactly the steps that rest on it, and the sentence.
- *little room or little time*: whole, narrow or none, as the rule says; wherever the time ends the plan says which, a lower limit is only stated when it is one, and a plan that is not known to be the cheapest never passes for it; the narrow plan played out.
- *a larger craft*: visits times prices give the expected cost to 1e-9 in a plan with loops of more than 400 items; the narrow search after the whole one hit its limit.
- *on random crafts*: 12 or more telling comparisons and seven plans with the omen agree with the plan played out, and none is dearer than without it. Telling: chance can move the average by no more than a quarter of the cost.

Changed: the random tests of the solver and of sections 1 to 5 (and of #30) take the plan's own spread into account (`agreesWithPlan` in `solver-kit.cjs`). They compared with the spread of the tries alone, which says too little for a plan with a rare and dear turn; seed 1 showed it. `solver.test.cjs`: the omen is a tool without a price there, no longer one without a model.

Verification: whole suite with seed 612 on the last code commit (413 tests, 412 pass, the other is the known defect of the bases without weights), and with seed 611 and this file with seeds 1 to 5 just before a last tidying (comments, and how the second search finds its start). With the omen unpriced the solver gives the same answer as #35 on 200 random crafts, in half the time (128 seconds, now 63). `craft-engine.js` is untouched, so the rule functions and the tested strategies are too. 50 planted mistakes, 47 caught. The other three cannot change a plan: the bound taking the omen for free where it looks for items worth the step (its cost uses the real price), a dearer second plan taken (it starts from the first plan and is never dearer), and a bound started from a first plan that was cut short (it is then cut short itself).

Is the number right with what an item remembers of the levels? 360 more random crafts whose plan uses the omen, played out 300 times each: every try ends, no average is further off than chance allows, and in units of the plan's own spread the deviations have a mean square of 0.97 (1 is what an exact number gives). Over the 297 telling ones the plans cost 0.03 per cent more than their numbers.

Saved prices, no limit of time unless it says so:

| Craft | Without the omen | With it | Items | Time |
|---|---|---|---|---|
| Ring, Life, Fire, Cold and Lightning T2 from a fresh base | 34,471 ex | 26,658 ex | 1,186, then 4,936 | 0.3 s, then 1.5 s |
| Ring with Life, Mana and Fire T1 to keep, Cold T2 wanted, another one 4,000 ex | 36,802 ex | 30,262 ex | 3,100, then 13,735 | 0.8 s, then 4.9 s |
| The same ring, no other one to buy | 80,509 ex | 52,551 ex | 3,100, then 13,735 | 1.1 s, then 6.7 s |
| Two-hand mace, four at T2 to keep, +level T1 wanted | 1,249,207 ex | 772,030 ex | 4,591, then 17,905 | 1.5 s, then 16.3 s; narrow, with six seconds allowed: 2.8 s, the same plan |
| Ring, five wanted, no other base | 41,012 ex | 37,140 ex | 8,906, then 38,883 | 2.5 s, then 20.7 s; with six seconds allowed: not worked out |

Crafts on which the omen cannot save one per cent got quicker, the bound included, because the graph takes less time to build: rings with two to four wanted modifiers 60, 190, 282 and 888 ms on #35, now 51, 155, 228 and 692 ms; a mace 44 and 42, a helmet 273 and 260.

Not covered: jewels with the omen; bases without known weights, where the classes rest on equal weights.

### 6.7 Weak points

- **Crafted, desecrated and fractured modifiers.** The plan is only as good as the assumptions in 6.1. Holding the orb over the item with the omen active answers them in game: which modifier is marked on an item whose lowest modifier is fractured, and on one whose lowest is an essence's modifier of a middle level.
- **What an item remembers of the levels** (6.3). The number is right on average, not exact. If you try to break one thing here, make it this: a craft on which a plan's number is below what it costs. `solverHighestLeft` and the two notes per side are the place, and a side with three or more unwanted modifiers is where they know least.
- **It leaves something on the table.** With two unwanted modifiers that are both below every wanted one the orb would surely take one of them. The search does not offer that.
- **Time.** Where the omen can pay, planning takes four to eleven times as long, within the time allowed. On the page (6 seconds) a craft that takes more than about two seconds without the omen gets the narrow search, and one that takes more than three gets none.
- **Try to break:** a wanted modifier that is fractured in the middle of the plan while two unwanted ones are there; a Forgemark in place of an unwanted modifier in a search with levels; a goal of any three out of five, where a wanted modifier's level holds the limit down although the plan could do without it.
