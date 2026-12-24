# The remaining crafting mechanics: what was built, why, and where to push

For the engineer who built the stack up to `f0ef7f6b` (`feat/forgemarks`, #30) and reviews what came after it. It assumes you know the engine at that commit and nothing of the work since. Each mechanic has its own draft pull request, stacked on the one before, and its section here is written in the same pull request.

| # | Mechanic | PR | Last code commit | Status | Open questions |
|---|---|---|---|---|---|
| 1 | Essences below the level of their modifier | #31 | `0a931a4` | built, planned by default, labelled "not confirmed" | does it hold in 1.0, and for Perfect Essences and alloys? |
| 2 | Emotions on jewels | #32 | `aa9f233` | built, planned by default; one part labelled "not confirmed" | on a full side, does the removal come from the emotion's side; what decides between the two modifiers of Potent Liquid Ferocity; do Crystallisation omens act on emotions |
| 3 | Forgemark upgrades (Upgrading Forgemarks) | | | to do | |
| 4 | Essence of the Abyss | | | to do | |
| 5 | Adding a rune socket as a plan step | | | to do | |
| 6 | Omen of Whittling in the search | | | to do | |

A pull request cannot contain its own last commit hash. The table and the sections name the last commit that changes code or tests; the commit after it only touches this file.

Catalysts and quality are not part of this work; they stay with their branch.

## The ranking, and why

Easiest and best evidenced first, decided after reading the client data and checking the weak spots again:

1. **Essences below their modifier's level.** The smallest change. A first-hand report fits the client's own numbers exactly, and if it were wrong the game would refuse the essence.
2. **Emotions on jewels.** The item text and the client's table of outcomes state the rule; it is the essence swap again, with its own data.
3. **Forgemark upgrades.** The glossary states the rule and nothing in it is random; it only matters up to item level 35.
4. **Essence of the Abyss.** Was thought to rest on one wiki. The 1.0 client's glossary has an entry for the Mark that settles what the next bone does with it, and the client's table gives the odds of the side.
5. **Adding a rune socket as a step.** The texts are clear, but the item's limits have to move from the craft into the item's state.
6. **Omen of Whittling in the search.** The best documented rule of all six and already in the rule functions; the work is in the search, which has to learn modifier levels without getting slower.

Skipped as blocked: nothing so far.

## How claims are marked

- **[game text]**: an item's own description, the in-game glossary (the pop-ups on underlined words), the client's tables, or official patch notes.
- **[players]**: first-hand reports or guides; not official.
- **[assumed]**: nobody says; the reading the planner uses. Every plan that depends on one says so.

Every step of a plan that rests on something unconfirmed carries a short code in `steps[].unconfirmed`, and the plan's `caveats` say it in a sentence.

Worked examples: `node docs/review/reproduce-remaining-mechanics.cjs` prints them all; with a name, one of them. Prices are typed in the script.

## Found on the way, outside the six

- **The search knew only one grade of an essence** (fixed in section 1's pull request, first commit). In 1,552 of the 2,808 cases in the data, two or three grades give the wanted tier or a better one. The search took the one with the lowest modifier level, whatever it cost. With the Greater essence cheaper than the plain one, which is common, an amulet with Life T5 was planned at 9.05 ex instead of 0.77 ex.
- **Patch 1.0.1 (23 December 2026)** came out after the modifier data was saved. By a news site's summary (the official post was not readable from here) it makes some modifiers on rings and amulets more or less frequent and changes their values. None of the six rules is affected; the weights in `data.js` are, and need a refresh by whoever owns that.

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
