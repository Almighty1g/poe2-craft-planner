# The remaining crafting mechanics: what was built, why, and where to push

For the engineer who built the stack up to `f0ef7f6b` (`feat/forgemarks`, #30) and reviews what came after it. It assumes you know the engine at that commit and nothing of the work since. Each mechanic has its own draft pull request, stacked on the one before, and its section here is written in the same pull request.

| # | Mechanic | PR | Last code commit | Status | Open questions |
|---|---|---|---|---|---|
| 1 | Essences below the level of their modifier | #31 | `0a931a4` | built, planned by default, labelled "not confirmed" | does it hold in 1.0, and for Perfect Essences and alloys? |
| 2 | Emotions on jewels | #32 | `aa9f233` | built, planned by default; one part labelled "not confirmed" | on a full side, does the removal come from the emotion's side; what decides between the two modifiers of Potent Liquid Ferocity; do Crystallisation omens act on emotions |
| 3 | Forgemark upgrades (Upgrading Forgemarks) | #33 | `72108ae` | built, planned when the currency has a price; one part labelled "not confirmed" | can the better tier be above the item's level; what does the mark do on crafted and desecrated modifiers |
| 4 | Essence of the Abyss | #34 | `8b09481` | built, planned in crafts with a desecrated modifier and a typed chance; labelled "not confirmed" in part; changed by the fixes below | does the desecrated modifier come on the Mark's side; does a lich omen work on that bone (one report says no); what does "of a higher tier" do to the reveal; can an orb or an essence be used before the reveal |
| 5 | Adding a rune socket as a plan step | #35 | `34af5d3` | built; used where the goal needs it or the craft asks for it; changed by the fixes below | can both runes be in one item; should the plan use a rune unasked when that is cheaper |
| 6 | Omen of Whittling in the search | #36 | `30703d2` | built, planned when the omen has a price; one part labelled "not confirmed"; the search with levels rebuilt by the fixes below | does a crafted or desecrated modifier count with its own level; is a fractured one passed over; what does the omen do together with an Erasure omen |
| 4 to 6 | Fixes after the review of #34 to #36 (section 7) | branch `fix/review-of-runes-and-whittling`, on #36 | `078ade8` | sound plans with Forgemarks and the omen, "proven" only where it is, runes and sockets, essence data | what the page has to change (7.7, 8.8) |
| 4 to 6 | Fixes after the second review (section 8) | the same branch | `8234ebe` | the number of a plan with the omen is held against the rules before it is given out; no impossible costs; the limit of time; values of four essences and alloys | what the page has to change (8.8) |
| 1 to 6 | One entry for one modifier, what goes first when the time is short, a real item with a Forgemark (sections 9 to 12) | branch `feat/double-entries`, on the page's branch | `312e2b2` | 26 modifiers that stood twice are one; heavy crafts get better plans in the same time | what the page has to change (9.9); 10.7; 11 |
| more | An ordinary modifier through a bone, Bloodvials (sections 13 and 14) | branch `feat/bones-and-bloodvials`, on beta 3's line | `be75290` | built, planned when the player types a chance or a price; the odds are the player's or equal | the odds of a vial; more than two marks per item (14.8) |
| 1 to 6 | One finished plan, the search in flat arrays, exact costs group by group, measurements (sections 15 to 18) | branch `feat/accurate-plan`, on `feat/double-entries`, with `feat/quality-catalysts`, beta 3 and `feat/bones-and-bloodvials` merged | `44dd72a` | every search ends, with everything in it: 217 crafts in 0.5 s (half of them), 7 s (nine of ten), two and a half minutes (the longest); the mace goal costs 2,968 ex in place of 6,446 | how far a plan with the omen is from the best at most (15.4, 15.5); less room than 3 GB (18.2) |

A pull request cannot contain its own last commit hash. The table and the sections name the last commit that changes code or tests; the commit after it only touches this file.

**The numbers of the worked examples are those of the data with patch 1.0.1 in it** (23 December 2026). That patch made three kinds of modifier on rings and amulets appear more or less often, so every pool on a ring or an amulet weighs something else than when the sections were written, and the examples in 1.5, 3.5, 4.5 and 6.5 were worked out again: the steps and the reasoning are the same, the weights and so the costs differ by up to 2%. The example in 4.5 picks the first modifiers of the ring's list, which is ordered by weight, so its ring has other suffixes than before.

Catalysts and quality are part of this branch: `feat/quality-catalysts` is merged (README, "Quality"; section 19 for the rings that take more of it; section 20 for a value typed on the page).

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

1. Normal ring: Orb of Transmutation. The Life tiers that roll at level 30 weigh 4,000 of 73,000, so p = 4/73 = 0.054795 of the rings get a Life modifier that is too low.
2. Magic ring with a Life modifier (p): the essence is refused ("This item already has a mod of this type"), so the plan starts over: 5 ex and back to 1.
3. Any other Magic ring (1 - p): the essence, 9.10 ex, finished. This step carries `essence_level`.

Cost = (0.23 + p x 5) / (1 - p) + 9.10 = **9.6332 ex**. Solver: 9.6332. Played out 20,000 times: 9.632, standard error 0.009. With `essencesBelowLevel: false` there is no plan (`target_cannot_roll`).

`essence-grades` does the same for the choice of grade (0.7706 ex by hand and by the solver).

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

- **Two uses, not one.** The obvious use is to lift a tier that is one short. The other one follows from the same text and is worth more: marking a modifier that is good enough locks it for the price of one currency, without the odds of a Fracturing Orb. In the example ring of the test the locking is what brings the plan from 405 ex down to 28 ex.
- **Lock only where the highest tier cannot roll.** The game refuses the mark on a highest tier, and a position does not say which of the good tiers is on the item. On nearly every modifier the highest tier is far above level 35, so little is lost.
- **One bit per wanted modifier** instead of a count per grade: which modifier comes back is the whole point. Both uses set the same bit, because the Reforge gives the same position. The price is that the Reforge step cannot tell which use it follows; its code is given when the plan locks that modifier anywhere.
- **Included in the limit of two marks per item** from #30. Marking three wanted modifiers for one Reforge would sometimes be better still; the note says that the plan places two at most. (Since 14.8: the search has no such limit any more; it places fewer only where a craft with every mark has no room, and says so.)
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
2. Chaos Orb: Life cannot go, so it takes the other modifier. The ring then has only Life, whatever was taken, and the new modifier is drawn from the same pool every time: Cold Resistance weighs 3,000 of 69,000, p = 1/23.
3. Until Cold Resistance comes: 1/p = 23 orbs.

Cost = 5 + 23 = **28 ex**. Solver: 28. Played out 20,000 times: 28.10, standard error 0.16. With a Chaos Orb before the mark on every such ring: 49.98 ex.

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
| A lich omen works on the bone that replaces the Mark. | [assumed], with a report against it | Its text is about "your next Weapon or Jewellery Desecration attempt", which this is. **Against it:** thread 3857143 (first-hand, September 2025, patch 0.3): with the Mark on a prefix and one slot open on each side, "I also tried using the Ulaman and Suffix omens individually on their own, and neither would work". The post does not name the item. On a piece of armour the lich omen would not work anyway; on a weapon, ring, amulet or belt it would, and nearly all of those have an Ulaman prefix. So this is the weakest assumption of the section. It matters only for a wanted modifier that belongs to a lord, and the plan's note names the report. |
| Which modifier the essence removes is equally likely among those it can remove. | [assumed] | As for every other essence. |
| An Unrevealed Desecrated modifier is one like any other for a removal: an essence can take it. | [players], one report | Forum thread 3962192 (first-hand): an essence took an unrevealed desecrated modifier off a ring. The planner has always taken it so; since the review (section 7) a plan can also use an orb or an essence before the reveal, code `before_reveal`. |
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
- `tests/checker/rules.cjs`, `order.cjs`: the essence, the bone on the Mark, order entries DE8, DE9 and DE10 (section 8).
- Position field `hd` (section 8): the bone on a Mark on the other side leaves an Unrevealed Desecrated modifier that cannot become the wanted one. The plan takes it away without revealing it; such a step has the code `before_reveal`.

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

V = 158.94 + 0.7 x (50 + V), so V = 193.94 / 0.3 = **646.4667 ex**. Solver: 646.4667. Played out 20,000 times: 647.65, standard error 4.12. With the essence at once on every such ring: 912.87 ex, because half the Marks land on the open prefix slot.

### 4.6 Tests

`tests/essence-of-the-abyss.test.cjs`, nine tests; all fail on #33:

- *takes one modifier at random and puts the Mark on either side*: exact chances with room on both sides, with one side full, with each omen; every refusal; both Marks on every base that takes essences, none on jewels. Checker beside it.
- *a bone on an item with the Mark*: on full items, both sides, with and without the lich omen; what is refused; the checker's assumptions by name; the order entry.
- *on random walks that go through the Mark*: engine and checker agree on more than 5,000 steps.
- *the search's summary*: every step of the search, exact, on every ring that six named modifiers can make, with and without a Mark; and on a mace, one and two crafted modifiers allowed, the essences next to the Mark.
- *the order*: the worked example to 1e-9; the essence at once costs more; codes, note, page data; 4,000 crafts played out.
- *a similar ring where the essence is not used*: with a suffix slot open the bone goes in with its Necromancy omen; at 900 ex for that omen the plan turns to the essence; at 9,000 ex for the essence, or without a price, it does not. Crafts without a desecrated modifier never see it.
- *an Ancient bone on the Mark* (after the review): what it leaves keeps the bone's minimum modifier level, so it cannot become a modifier of a lower one.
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
  - `craftGoalError` accepts a goal that is an item with some set of runes the sockets can hold. A wanted modifier whose tier lies above the item's level counts as a crafted one there: only an essence gives it.
  - `runesIn(C, runes)`: every rune that is in an item, those that the craft takes to be in every item (`runesFixed`: they have no price) included. Each fills a socket. `runeContext` gives an item with one socket one rune: the one the craft can pay for if the goal can be met with it, else the other; `runesLeft` names what the craft asked for and does not get.
  - `simCtx` options `runeSteps` and `startRunes`.
- `craft-solver.js`: `solverContext` (which runes are usable: price and league); position field `rn`, two bits; `solverCap`, the limits by position; the step; a second search without a rune that the goal can do without, when the first grows too large; `plan.runes`, `plan.runesDropped`; `runeNote`; code `two_runes`; goal answer `needs_a_rune_without_a_price`. The plan is played out on the craft as the search took it (`R.C`).
- `engine.cjs`: `planItem({runeSteps, start: {runes}})`. The starting item is held to the limits that its own runes give. The tested strategies know no sockets: for an item with a rune they take the rune to be there.
- `tests/checker/*`: the runes, the number of sockets and the step, written from the texts; order entries AU2a to AU2c and AU5a to AU5d. The order test walks through 500 more crafts, with rune steps.

Price and tool keys: `orb:artificer` (new: "Artificer's Orb"), `rune:Serle's Triumph`, `rune:Astrid's Creativity`. For the page: action kind `socket`; `steps[].position.runes` names what is in the sockets.

**One behaviour of older plans changes.** With the box for Serle's Triumph ticked the solver used to take the rune as part of every item, a fresh base too, and left its price out. Now it is a step and is paid for, once per item. The tested strategies are as before.

### 5.3 Design choices

- **Limits in the item, not two crafts side by side.** The alternative was to solve the craft once without and once with the rune and join them at the socketing step. The joined search is the same thing with more code, because a restart leads from one half back to the other.
- **When is a rune a step?** Three answers were possible: always, on request, when needed. Always is right by the numbers the planner has, but a socket used up is worth something it cannot see, and it makes the search three to four times larger for every weapon and armour. So: when the goal is no item without it, or when the craft asks for it. `runeSteps: true` is there for "always". This is a question for the owner.
- **An Artificer's Orb with every rune.** The importer does not read sockets, so the plan cannot know about a free one. The orb costs 0.89 ex against 174 and 450 for the runes; the note says when to leave it out.
- **A rune without a price** stays free and on every item, as before, if the craft asks for it, because a plan with a gap in its price is more use than none. A goal that needs it gets an answer that names the missing price. It fills a socket all the same: on an item with one socket it leaves no room for the other rune, and with two the plan says that both in one item are not confirmed.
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
- *planItem takes an item with the limits that its own runes give*; *a rune without a price fills a socket as well*; *an item that holds a rune takes an essence, the Essence of the Abyss and a bone with the slot the rune gives*; *two wanted modifiers that both come crafted* (these four after the review, section 7).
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

Pull request #36, branch `feat/whittling-search`, on `feat/rune-sockets` (#35). The search with levels was rebuilt after a review (section 7) on `fix/review-of-runes-and-whittling`; this section describes the code after that and after the second review (section 8). Last code commit `8234ebe`.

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
| The omen can take a desecrated modifier. | [game text] | Patch notes 0.3.1, thread 3862213: "Omen of Whittling will now correctly highlight Desecrated modifiers if they can be rerolled." |
| A desecrated modifier counts with its own modifier level, once it is revealed. | [assumed] | The patch note says that it takes part, not how it is ranked. Code `whittle_level`. |
| Of several with the same level one goes at random. | [players] | The search uses it for two unwanted modifiers of one level. It never counts on it between a wanted and an unwanted one. |

Not built: Omen of Whittling together with an Erasure omen. Two unofficial sources say it takes the lowest on that side, nothing official does.

### 6.2 What changed

All in `renderer/craft-solver.js` unless named.

**One search built from the other.**

- `solverGraph(C)` is the search without levels, as before. When the omen has a price (`M.track`), every result of its steps also says which unwanted modifier has gone and which has come (`chg`).
- `solverLevelGraph(G)` makes the search with levels from that graph: every item of G once for every *note* it can have, every step of G with what it makes of the note, and the omen's steps. No crafting rule is worked out a second time, so an item, a chance or a result cannot differ between the two searches.

**What an item knows of levels.**

- `solverLines`: the *lines* are the levels of the wanted modifiers, each at its worst tier that is good enough. All of them are kept (up to seven, `SOLVER_LINES`); fewer only where room or time is short. On a base whose modifiers have 16 different levels or fewer (a low item level) each of these is a line too. A level's *class* is its place between the lines.
- `solverCut`: the lines of the wanted modifiers that are *on the item and can be removed*. The *limit* of an item is the last class below all of them. The omen takes an unwanted modifier within the limit before any wanted one.
- The *note* (`solverNotes`, position field `note`) says:
  - one unwanted modifier: its class;
  - two: the class of each;
  - three and more: the class of the lowest and which kinds have one in it, and for every line of the cut how many of each kind are below it. A *kind* is another prefix, another suffix, a modifier in the way of a wanted one, or one of the starting item's that is followed by name.
- What a step makes of a note is worked out from every way the levels can lie behind it: `drop` (one of a kind goes), `add` (one comes), `move` (the cut changes, because a wanted modifier came or went), `lowest` (what the omen takes). So whatever real item follows, its note is among the results. Where the note does not give a level, the weights of the kind do.
- `given` (in `solverLines`): the level of a new modifier depends on what the note says is on the item. If the only suffix below level 40 is there already, the next one is not below 40. And the chance that another modifier comes at all, against that of a wanted one, goes by the weight that is left of the others (`room`; `chances` in `solverLevelGraph`).
- `prior` (in `solverLines`): how the levels lie that a note does not tell. From the orbs that the plan without the omen rolls with (`solverRolls`), and for one of the starting item's modifiers mostly the level it started with.

**The omen's step.** It exists on a Rare item with at least one low unwanted modifier and with nothing on it whose level is not known or that the plan keeps apart: no Unrevealed Desecrated modifier, no Mark of the Abyssal Lord, no Forgemark, no crafted or desecrated modifier that nobody asked for. An unwanted modifier goes for certain. Which one it is can be open, when several kinds have one in the lowest class; every one of them is then a result with its chance.

**Solving.**

- `solverWhittleBound`: the lower limit. What would the craft cost if the omen always took the modifier the plan would like to lose, a wanted one included? Worked out on the items of the first search. It decides whether the second search is made (one per cent, `SOLVER_WHITTLE_WORTH`), and it is `whittling.atBest`.
  - **Put right after beta 6: items that only the omen can save.** An item from which the craft cannot be finished for certain without the omen was left out of the limit, and with it every way through such an item. But where a kept modifier cannot be put back (a crafted one that no essence gives, a desecrated one without a chance for the reveal) and there is no price for another item like the starting one, the omen can be what makes the end certain: it takes a low modifier and spares that one. On a small ring the limit was 364 ex, the plan 364 ex and "the cheapest"; the cheapest craft is 18 ex, with the omen, which was not even tried. Now which items count is worked out again with the omen's steps (`solverSafeWork`, more). All random rings of the tests had a price to start again. `tests/restart-free.test.cjs` has rings without one, every item listed: on 20 of 282 the code before was wrong, now on none of 264. On 394 random pasted items with real bases and no price for another one, 66 plans were called the cheapest; 6 of these had no right to it (5 of 14 with a crafted modifier kept, 1 of 3 with a desecrated one, none of 49 others). None of the 6 has a cheaper plan now, but it can no longer be said that there is none.
- `solverSolve` works on flat arrays for both graphs. Large sets of equations are solved by passes with an accelerator (`solverPasses`, GMRES) and fall back to elimination.
- `solverEnds`: does a craft that follows the plan end, *whatever* the things are that the plan does not know? Some of them stay as they are however often a step is taken (6.3). Whether a new modifier of a useful level is certain to come is asked of all useful levels together (`comesFor`, 8.2). `solverWithOmen` leaves out the steps that fail this and solves again, up to four times; what is left after that keeps to the plan without the omen, which ends from every item. No item loses its last step.
- `solverWeigh`: how far the plan's number is from what the plan costs on full items, by the rule functions (8.1).
- `solverWithOmen` is one function for `solvePlan`, `solverSensitivity` and `solverCompare` (`solverBest`), so other prices are planned like the craft's own.

**What a plan says.**

- `plan.converged`: the search came to its end by itself. `plan.provenCheapest`: that, nothing was left out (Forgemarks, Essence of the Abyss, runes, the omen), and the plan costs no more than `whittling.atBest`.
- `plan.expected` is the number to give to a person: the plan's own calculation (`plan.calculated`), or the higher one that `solverWeigh` found (`plan.weighed`).
- `plan.whittling`: `null` (no price, or no step of this craft: a jewel's modifiers all have one level) or `{searched, atBest, lines, linesOf?, tooLarge?, refused?}`. `atBest` is null when something was left out for size, or when the plan comes out a little lower than the limit. `linesOf` is there when fewer lines were kept than there are. `narrow` is gone, and the narrow search with it.
- `solverSensitivity(R, {maxMs})`: 20 seconds unless told otherwise; `left` names the tools there was no time for. Rows of both functions carry `whittling`.
- `engine.cjs`: `solver.searchFinished`, `solver.provenCheapest`, `solver.sensitivityMs`, `solver.sensitivityLeftOut`.
- For the page: `steps[].position.levels`, the note in words (`text`) and as data: `lowest`, what the omen takes, more than one entry where the plan cannot tell which; `range`, its level; `mods` for one or two unwanted modifiers, `counts` for more, by kind in `by`. `steps[].unlike`: at which levels the same item needs another step. `unwantedLevel` and `unwantedLevels` are still there; an entry of the second can be open at both ends.
- `solverMarkTarget`: where a Forgemark can go on one of several modifiers that are alike to the plan, it goes on the one with the highest level, and the plan says so. What stays is then of more use to the omen.

No new action kind or key: `chaos` with `removal: "whittle"` and `omen:whittle` exist since the common orbs.

### 6.3 Design choices

- **A second search, not levels in every search.** With levels a craft has seven to fourteen times the items.
- **What an item remembers of the levels** is the heart of it. A plan that can forget a level hopes again; one that remembers everything is too large. Tried and dropped:
  1. *The highest unwanted modifier of each side* (#36). When a removal may have hit it, the level of what is left was guessed, and some real items were never foreseen. Section 7.
  2. *Classes up to the limit, and "high" for the rest.* This was the first version of the rebuilt search, a tenth to a third smaller. The limit falls when a wanted modifier of a low level comes on, and then everything is "high". On a pair of boots the plan put Movement Speed (level 16) on with an essence, took it off again, and counted on the unwanted modifier to be low this time, although its level had been known before. It said 1,718 ex and cost 2,830. A campaign of random plans on real bases found it (one of 480). With the present notes the same search says 2,161 ex, and 4,000 crafts cost 2,210 on average, give or take 30.
  3. *The order inside a class* ("this one is lower than that one"). A player can see it, and a plan can wait for ever for a new modifier that is lower than one that is already as low as can be. Stated costs came out up to 7.5 per cent too low.
  4. *How many are low, without their kinds.* On a bow 4 of 300 tries went round for ever.
  5. *Counting the low ones only up to two or three.* 5 and 1.4 per cent dearer on a quiver.
  6. *How many of each kind are in every class*, for three and more. Counted for five real crafts, that would be two to four times the items of the present notes.
- **Why a plan needs `solverEnds`.** By the chances of the search every plan ends. But some things behind the chances do not change from one try to the next: how the levels lie behind a note, which of two modifiers in the lowest class is the lower one, and which modifiers cannot come because they are on the item. A plan that hangs on one of them can go round for ever on some real items. Of the plans for 192 small made-up rings the check of section 7 turned 21 down, and one of these did go round for ever, on nine real rings (there is a test of it). As it is now it turns one down in about a hundred (8.2). The check takes one to three per cent of the time.
- **All the lines.** On 12 real crafts, against five lines: one line is 10.6 per cent dearer on average, two are 1.05, three 0.81 (7.9 at worst). More lines than the wanted modifiers have levels gain 0.2 per cent on 120 small real crafts for three to four times the time, so real bases do not get them.
- **Fewer lines before none.** Without room or time for all of them the search is made with three, then with one, and the plan says so. A line that is missing makes the omen be used too rarely, never wrongly.
- **Leaving steps out by bounds** was tried to save time: 98.5 to 99.9 per cent of the steps stay.
- **The limit counts the omen on a wanted modifier, the search does not offer it.** It can be right: "three of these four", and the lowest of them is in the place of one that has to be there. The planner does not know the level of a wanted modifier exactly, only that it is good enough. So `provenCheapest` is false there and `atBest` says how much there could be to gain.

### 6.4 Order of operations

- Every add or removal before the omen can change which modifier is the lowest (SL10). So the step exists only on items where an unwanted one goes for certain.
- **Before a wanted modifier of a low level.** Once one is on the item, the limit is its level. The plan uses the omen first and adds that modifier after, or fractures it, which takes it out of the count.
- The orb adds a modifier too. If that one is past the limit and nothing low is left, the omen is no use, and the plan goes on without it: here a Greater or Perfect Chaos Orb can be the wrong choice although it rolls better.
- **A Forgemark on the highest unwanted modifier** leaves the low ones for the omen.
- Nothing is irreversible beyond the orb and the omen used. In the state: `note`, and the cut, which follows from the wanted modifiers on the item.

### 6.5 Worked example

`node docs/review/reproduce-remaining-mechanics.cjs whittling`

A full Rare ring: three prefixes and two suffixes to keep, all of modifier level 75 or higher, and a Lightning Resistance of level 13. Cold Resistance T3 or better (level 60) wanted. Omen 1,161.5 ex, Chaos Orb 2,000 ex, another such ring 5,000 ex. (The orb is that dear so that no gamble without the omen pays, which keeps the sum short.)

With the omen the orb takes the Lightning Resistance: 13 is below 75. The prefixes are full, so a suffix comes, of 82,450 weight in all.

1. Cold Resistance T3 or better, 3,000: finished. p = 0.036386.
2. A modifier of level 75 or higher, 2,000: the omen could take a kept one now. Another ring. h = 0.024257.
3. Anything else: it is the lowest again, so the same step once more.

V = w + (1 - p - h) V + h (5,000 + V), so V = (3,161.5 + 0.024257 x 5,000) / 0.036386 = **90,221.89 ex**. Solver: 90,221.89. Played out 5,000 times: 91,357, standard error 1,258. Without the omen the ring costs 573,368 ex, and the lower limit is 86,889.

### 6.6 Tests

`tests/whittling-search.test.cjs`, 38 tests (those of section 8 are named there):

- *an item says how the levels compare*; *all the levels are lines*: classes, limit and notes of real items; which line goes when fewer are kept; every level a line where there are few.
- *what a step makes of a note is what the levels behind it make of it*: 60 lists of one to four modifiers, every way their levels can lie counted out by brute force, against `drop`, `add`, `move` and `lowest`; and that nothing an item has shown is lost.
- *the omen is a step where the rules take an unwanted modifier for certain*: 6,000 rings with the wanted modifiers on, off or fractured and one to five unwanted ones, against the rule functions, with every result.
- *one unwanted modifier of a low level on a full ring*: the worked example to 1e-9; the spread of its cost; the page data; the note; 1,500 crafts played out.
- *where a note tells the modifiers apart, every step has exactly the chances of the rules*: a small ring on which each modifier has a level and a weight of its own; every item with at most two unwanted ones; orbs, omens, Forgemarks and the Fracturing Orb.
- *a new modifier is none that the ring keeps away*: one of a group that is on the ring, on either side, does not come; and which levels a plan may count on.
- *several unwanted modifiers*: the bow of the review below 15,000 ex, 2,500 crafts played out.
- *a Forgemark together with the omen*: the quiver of the review; every result of every step on 500 real items is one the plan foresees; 400 of 400 tries end; the mark goes on the highest one.
- *on random crafts with Forgemarks, runes and the omen priced*: the same on 12 plans, about 3,000 items and 280,000 results.
- *four crafts on which an earlier model went round for ever*: every try ends and the number is right.
- *what a ring has shown is not forgotten*: a small ring on which the first version of the rebuilt search said 36 ex and cost 140.
- *does a plan end whatever is hidden*: the check by itself, on a graph of three places; *a plan that would go round for ever on some real rings is found, and another one is given out*.
- *small made-up rings, every item listed*: 60 rings; the plan ends from every real item, and its cost over all of them, solved exactly, is that of the plan (0.01 per cent off on average, 0.5 at worst).
- *similar rings where the omen is not used*; *a wanted modifier of a low level*; *what nobody confirms is marked*.
- *little room or little time*: all lines, fewer, or none, as the rule says; wherever the time ends the plan says which.
- *"proven the cheapest"*: said only where nothing was left out and no use of the omen could cost less, the omen on a wanted modifier included (that limit worked out by hand).
- *other prices*: sensitivity and compare against planning afresh; the time limit and what it left out.
- *a larger craft*; *the passes*; *the spread of a plan with an orb that adds several modifiers*: visits times prices give the cost in a plan with loops of more than 400 items; passes against elimination; the spread worked out by hand.
- *on random crafts*: the plan's number against the plan played out; none is dearer than without the omen.

Verification: see 7.6.

Is the number right? Four comparisons.

- 960 random plans on real bases that can use every tool (7.6), 314 of them searched with levels, 300 tries each. In units of the plan's own spread the deviations of those 314 have a mean of 0.00 and a mean square of 1.16 (0 and 1 is what an exact number gives); the crafts cost 0.2 per cent more than the numbers, give or take 0.2.
- 120 small real crafts, 1,500 tries each: 0.3 per cent less than the numbers, give or take 0.2.
- The reviewer's small bases, where the cost of a plan over all real items is solved exactly, 240 crafts: 0.2 per cent below the number to 0.7 above it on average, by kind of base; 7.8 per cent above at worst (#36: 16.6). With everything at once, 205 crafts: 0.04 per cent at most on average, 1.7 at worst.
- On the same 240 crafts the real cost of the plans is 0.3 to 1.9 per cent above the true optimum with the omen used in any way. For #36 that was 9 to 23 per cent.

Saved prices, no limit of time:

| Craft | Without the omen | #36 | Now | Items | Time |
|---|---|---|---|---|---|
| Ring, Life, Fire, Cold and Lightning T2 from a fresh base | 34,471 ex | 26,658 ex | 26,608 ex | 1,186, then 9,959 | 0.3 s, then 0.7 s |
| Ring with Life, Mana and Fire T1 to keep, Cold T2 wanted, another one 4,000 ex | 36,802 ex | 30,262 ex | 27,778 ex | 3,100, then 38,236 | 0.8 s, then 3.6 s |
| The same ring, no other one to buy | 80,509 ex | 52,551 ex | 43,954 ex | 3,100, then 38,236 | 0.9 s, then 4.9 s |
| Two-hand mace, four at T2 to keep, +level T1 wanted | 1,249,207 ex | 772,030 ex | 531,131 ex | 4,591, then 44,290 | 1.4 s, then 6.4 s |
| Ring, five wanted, no other base | 41,012 ex | 37,140 ex | 36,637 ex | 8,906, then 97,744 | 2.2 s, then 6 to 8 s |
| Quiver of the review, a Forgemark priced as well | 7,107 ex | 5,439 ex, not sound | 3,374 ex | 9,550, then 130,725 | 1.3 s, then 10 s |

Not covered: jewels with the omen; bases without known weights, where the classes rest on equal weights.

### 6.7 Weak points

- **Crafted, desecrated and fractured modifiers.** The plan is only as good as the assumptions in 6.1. Holding the orb over the item with the omen active answers them in game: which modifier is marked on an item whose lowest modifier is fractured, and on one whose lowest is an essence's modifier of a middle level.
- **The plan is the cheapest of those that go by the notes**, not of all a player could think of. `atBest` is a lower limit for all of them, and a loose one.
- **The number is right on average, not exact.** With three and more unwanted modifiers a note does not say which of the higher ones has which level, and it does not know that the ones that stay while the omen takes the lowest again and again are the higher ones of their class. So the plan's own calculation can be off by ten per cent (8.1). What is given out is held against the rules first; an error that sits in a rare and very dear turn can still go unseen.
- **Time.** Where the omen can pay, planning takes four to ten times as long as without it (table above), within the time allowed. On the page (6 seconds) a craft whose first search takes more than about two and a half seconds gets fewer lines, and one that takes more than about three gets no omen. The limit is no hard one: 8.3 has the times.
- **Try to break:** a goal of any three out of five, where a wanted modifier's level holds the limit down although the plan could do without it; a Forgemark on one of three unwanted modifiers when two of them are of one kind; an item whose unwanted modifiers all lie in one class.

---

## 7. After the review of #34, #35 and #36

An independent review of the last three drafts, with scripts and two trial patches, found the points below. This section says what was wrong, what changed and what shows it. Sections 4 to 6 describe the code as it is now. Branch `fix/review-of-runes-and-whittling`, on `feat/whittling-search` (#36). Last code commit `078ade8`.

| # | Finding | Before | Now | Test |
|---|---|---|---|---|
| 1 | Unsound plans when a Forgemark has a price together with the omen (#36) | a quiver at 5,521 ex; 189 of 400 tries end on an item without a step; 24 of 101 random plans with both are unsound | 3,384 ex, 400 of 400 tries end; 0 unsound of 274 random plans with both | *a Forgemark together with the omen*, *on random crafts with Forgemarks, runes and the omen priced*, *small made-up rings* |
| 2 | "Proven the cheapest" on plans that are not (#36) | two lines at most: 3.0 per cent dearer on average on 50 real crafts than with three; a bow at 26,582 ex, 15,418 with three. The omen on a single unwanted modifier only: 10 to 22 per cent dearer on a ring | all lines, any number of unwanted modifiers: the bow at 14,727 ex. `provenCheapest` only at the lower limit | *"proven the cheapest"*, *several unwanted modifiers*, *little room or little time* |
| 3 | Sensitivity and compare leave the omen out where the plan did not need it; sensitivity has no time limit (#36) | 12,192.8 ex at a tenth of the omen's price, 7,429.5 planned afresh; 151 s for one craft | 7,429.5 in both; 20 s unless told otherwise, and the tools left out are named | *other prices* |
| 4 | `planItem` refuses an item for what its own rune allows (#35) | `invalid-item` for four suffixes with Serle's Triumph, or two crafted modifiers with Astrid's Creativity | both are planned | *planItem takes an item with the limits that its own runes give* |
| 5 | An item with one socket gets both runes when one has no price, without a label (#35) | gloves with four suffixes and two crafted modifiers planned | a rune without a price fills a socket too; such gloves are no possible goal; two sockets: code `two_runes` and a sentence | *a rune without a price fills a socket as well* |
| 6 | Two picks that must both be crafted get no plan by default on a low-level base (#35) | `no-certain-plan`; 594.5 ex with `runeSteps: true` | 594.5 ex by default | *two wanted modifiers that both come crafted* |
| 7 | Perfect Essence of Sorcery is a suffix in the data on 12 wand and staff bases | the client says prefix | fixed in `build_data.py`, with two more differences | *every modifier that an essence or alloy gives is on the side, of the level and of the families that the client has for it* |
| 8 | Two shortcuts around an Unrevealed Desecrated modifier cost up to 1.8 per cent (#34) | the reveal at once; Omen of Light never on the wanted modifier | both lifted; code `before_reveal` | *before the reveal every step is the rules' own* |
| 9 | Planted mistakes that no test caught | nine | all caught (one has no counterpart any more) | 7.6 |

### 7.1 Forgemarks and the omen: why the model was wrong

An item remembered, per side, the class of its highest unwanted modifier. A removal can take that one or another, and then the class of what is left has to be guessed.

- When the one that left was known to be low, the one that stayed got the highest class for certain. It can be in the middle one.
- A modifier of the starting item that is marked for removal kept its starting level for good, also after an orb had brought it back at another tier.

A real item of the class that was left out had no step. Without Forgemarks these items are rare. A mark takes a modifier away without adding one, which leads straight to them.

**The review's trial patch** gives every class that was left out a chance of one in a billion. It makes the plans sound: none of 70 random ones fails, 37 of them with a Forgemark and levels. It does not make the model right. What stays is still taken for a high one, with one chance in a billion that it is not. The quiver costs 6,711 ex with it.

**What was built instead** is the note of section 6.2. It has the class of every unwanted modifier up to two of them, and from three on what the next uses of the omen need. What a step makes of it is worked out from all the ways the levels can lie, so nothing is left out and nothing has to be added. It is also the reason why the omen can now be used with several unwanted modifiers, and with that the plans got cheaper: the quiver costs 3,384 ex; the ring of the review with two low suffixes 25,560 instead of 32,671 at an omen price of 1,161.5 and 15,159 instead of 30,377 at 300; and on the 25 real crafts of the review with three or more levels the plans of #36 cost 22.8 per cent more on average.

**The first version of the note was wrong too**, in another way. It was sound: no try ever came to an item without a step. But it called every modifier above the limit "high" and forgot its class, and a plan could use that (6.3, second point): on one real craft the number was 42 per cent too low. The random tests had not shown it. A campaign did in which every plan can use every tool: of 480 plans on real bases one differed by 13 standard errors. Hence the rule that a note must not lose what an item has shown, and a test of it on a ring where the first version said 36 ex and cost 140.

**The numbers on small bases** (the review's last point on #36: up to 11.2 per cent too low) are now worked out with what the note says is on the item (`given`). On the reviewer's own script, 240 crafts in three kinds of small base, the stated cost is between 0.2 per cent too high and 0.7 too low on average, by kind of base, and 7.8 too low at worst. #36 is 16.6 too low at worst there.

Two faults are possible in principle with any such model: a real item that the plan does not foresee, and a plan that ends by its own chances but not on some real item. Both have a check of their own. `foreseen` in `tests/support/solver-kit.cjs` walks real items and holds every result of every step against the plan. `solverEnds` looks for the second before a plan is given out.

### 7.2 What "proven" means now

`provenCheapest` is true when the search came to its end by itself, no Forgemark, Essence of the Abyss, rune or omen was left out, for size or on request, and the plan costs no more than the lower limit for any use of the omen.

- With the omen in the plan this is almost never so, because the limit is loose. Then the plan says that a cheaper one may exist, and below which cost there is none. (Not where something was left out for size, and by the planner's averages: section 8.)
- While this was tested the limit itself turned out to claim too much. It left out the use of the omen on a *wanted* modifier, which can pay when more are wanted than needed. On a small ring the planner said "proven" at 146.04 ex where that use costs 120. The limit now allows for it, and the test has the sum.
- The sentence "keeping all of them saved 0.2 per cent at most" of the first version rested on two rings and was wrong in general. The numbers that replace it are in 6.3.

### 7.3 Data

`client-facts.js` has a new table, `essences`: for every essence and alloy, by item class, the side, the modifier level and the families of what it adds. `build_data.py` holds every modifier that only an essence or alloy gives against it (`fix_essences`), so a refresh keeps the result right; `--again` applies it to the `data.js` that is there, without a download. 14 bases changed:

- **Perfect Essence of Sorcery** is a prefix on 12 wand and staff bases.
- **Swift Alloy on a ring** belongs to the family of cast speed as well. Without it a ring could be planned with both.
- **Swift Alloy on a belt** is gone from the data. The client's table has no such outcome; its modifier exists there without a user.

The other 1,943 pairs of a base and an outcome agree in side, level and families. Three gaps were only reported at the time, because the data had never had them: Essence of Hysteria on gloves, and the Lesser, normal and Greater Essence of Sorcery on wands, staves and foci. They are closed since (`build_data.py`, `add_essences`: 79 outcomes from the client's table, Grasping Mail's among them); what is left is Essence of Enhancement on Grasping Mail, for which the client's table has no modifier.

### 7.4 The shortcuts of #34

The first took the reveal as the only step on an item with an Unrevealed Desecrated modifier. The second kept Omen of Light off the wanted one. Neither is a rule of the game.

- Both are lifted. On 200 small made-up crafts the plan's number is now the true optimum, to one part in a billion.
- **Waiting with the reveal** pays where something has to go anyway: half the time the unrevealed modifier goes, and then the reveal is saved. By hand on one ring: 33.67 ex instead of 37. On real crafts it is worth little: 8 plans of 80 wait, for 0.02 per cent at most.
- That an orb or an essence works there, and can take the unrevealed modifier, is a player's report (4.1). So a plan waits only where it gains something, the step has the code `before_reveal`, and a sentence says it.
- Such crafts take 8 to 40 per cent longer to plan (120 to 130 ms, 156 to 216, 239 to 275).

### 7.5 Done differently from the review

- **Item 1:** a new model instead of tiny shares (7.1).
- **Item 2:** not "three lines where time allows" but all of them; the search is quicker than with two before, because its equations are solved in another way. The word "proven" is held to the limit as well.
- **Item 5:** where one socket is asked to hold two runes, the craft gets the one it can pay for if the goal can be met with it, and says which one it leaves out. The review only asked for the socket to be counted.
- **Item 8** was to be done only if simple. It is simple in the steps, and needed a rule for ties, so that no plan waits for nothing.

### 7.6 Verification

- **The whole suite** passes on the last code commit, with the default seed and with 7701: 434 tests, 432 pass. The other two are the known defect of the bases without weights, and a test that needs a client export; with one it passes. It also passes on each of the commits before.
- **Planted mistakes:** 120, among them all that survived the review. 117 are caught. The other three cannot change a plan: the omen on an item with a Forgemark (there is no orb's step to make it from), and two checks of the sockets that `runeContext` has made before.
- **Random plans that can use everything**, on real bases, every tool with a price: 960 plans, 360 of them with the page's own limits. 559 use a Forgemark, 480 an essence, 236 a rune, 258 a bone, 206 the Essence of the Abyss, 301 the omen, 622 several of these. None is unsound; on about 100 real items per plan every result was foreseen; every plan is sure to end; none is below its lower limit; and none differs from the plan played out by more than chance explains.
- **The review's scripts** on the present code: the quiver, 400 of 400 tries; 320 random plans with Forgemarks and the omen priced, 134 of them with a Forgemark in the plan and levels in the search, none unsound; 200 crafts of #34 at the true optimum; 205 crafts with everything at once; the labels of 60 plans, none missing; sensitivity in 23 seconds instead of 132; the runes, the two crafted picks and the essence data as in the table.
- **Every step on real items** (a script of mine): 180 random crafts, 70,858 steps, 8.9 million results, all foreseen.
- **The page:** see 7.7.

### 7.7 What the page has to change

The page is on another branch and reads these fields.

- **"Cheapest plan for this craft"** as a heading claims what `plan.provenCheapest` says. Where that is false: "best plan found".
- **The omen's card** speaks of "the one mod you don't want" and names the first one on the item. The plan now uses the omen with several of them. `steps[].position.levels.lowest` says what the omen takes (more than one entry where the plan cannot tell which); `levels.text` says in words what the plan goes by, and `range`, `mods` and `counts` are the same as data.
- `whittling.narrow` is gone. New: `lines` and `linesOf`.
- New code `before_reveal`. It gets the general line until it has one of its own.
- With these files put into a copy of the page branch, two of its tests fail and no other: the one that lists every code, and the one on the omen's card, which expects "mod level 75 or higher" where the item now says 75 to 80.
- Saved crafts with the modifier of Perfect Essence of Sorcery on a wand or staff hold it as a suffix; it is a prefix now.

---

## 8. After the second review

A second independent review went over the fixes of section 7. It found no unsound plan on real bases in about 1,100, all data right apart from four old values, and the points below; a campaign of this round found one unsound plan (point 12). Same branch. Last code commit `8234ebe`. Sections 4 to 7 are left as they were written unless a sentence was no longer true.

| # | Finding | Before | Now | Test |
|---|---|---|---|---|
| 1 | The stated cost is too low on some real crafts with the omen | a sceptre: 3,799 ex stated, 4,603 played out; a staff: 727 and 799 | 4,171 ex and 4,131 for the sceptre, whose plan is another and a cheaper one; 814 and 796 for the staff; on 209 crafts of the review's own campaign the number given out is off by 0.9 per cent (root mean square; 2.3 before) | *the sceptre and the staff of the second review*, *a plan held against the rules step by step*, *where a plan surely costs more than its number* |
| 2 | An impossible cost, "proven" | a small ring at 3.52 ex under its own lower limit of 12.87; 26 of 1,000 small rings | 13.03 ex, the plan without the omen; none of 3,000 | *no plan costs less than it can*, *small made-up rings from a fresh base* |
| 3 | The limit of time with Forgemarks, runes and a bone priced | each smaller search got the full time again; a staff at 132,138 ex after 11 s, boots at 1,085,974 after 25 | the staff at 3,229 ex after 3.2 s, the boots at 22,434 after 7.4; 8.3 has the times | *the time for one craft is shared*, *what goes first when the search grows too large*, *the rounds after the first plan are quick* |
| 4 | "None below X" is said although Forgemarks, runes or the Essence of the Abyss were left out for size | a body armour: "none below 406 ex", 304 ex with a mark | no limit is stated then | *a lower limit is stated only where nothing was left out for size* |
| 5 | `before_reveal` is missing when the hidden modifier is on the side where the wanted one cannot be | no code, `position.unrevealed` false | both; `unrevealedSide`, `unrevealedWanted` | *an Unrevealed Desecrated modifier on the side where the wanted one cannot be* |
| 6 | Four values of essences and alloys are older than the client's | 32 modifiers on 27 bases | the client's, through `build_data.py` | *every modifier that an essence or alloy gives … has its values* |
| 7 | "Proven" and "none below" hold only by the planner's averages; the omen costs jewels the word "proven" for nothing | not said; 71 of 140 jewel plans | every plan says it; the omen is no step where all levels are equal | *"proven" and "none below" hold by the averages*, *on a jewel every modifier has the same level* |
| 8 | A plan that never ends on a made-up mace, not seen by the check | six real items without an end | seen, and another plan given out | *a modifier to be removed cannot come back* |
| 9 | An entry is missing in the order table | seeds 105 and 4711 fail | DE10 | *DE10* |
| 10 | Two different items can read the same with three and more unwanted modifiers | the page worked `unlike` out by itself | `levels.counts[].by`, and `steps[].unlike` | *an item says how the levels of its unwanted modifiers compare*, *steps[].unlike* |
| 11 | Planted mistakes that no test caught | nine | caught | 8.6 |
| 12 | Found here, not by the review: a plan can come to a real item that it does not know, also without the omen | one plan of 680, a shield of item level 52 with a crafted modifier to remove | none | *a crafted modifier of the starting item that has to go is none of the others a roll gives* |

### 8.1 Is the number right? What was wrong, and what is left

With one or two unwanted modifiers a note has the level of each. From three on it does not, and the rest has to be guessed. Three things were wrong with the guess.

- **It took hidden levels to be those that a plain orb gives.** The sceptre's plan rolls with Greater orbs, whose modifiers start at level 35. So the omen was thought to find a low one far more often than it does. Now the guess goes by the orbs that the plan without the omen rolls with (`solverRolls`; a tenth is taken to be drawn without a minimum, so that no level is held to be impossible). It is still a guess: the plan with the omen can use other orbs.
- **It took the chance of a wanted modifier to be the average**, whatever the note says is on the item. On the staff that was 11.3 per cent where the rules give 7.6. Now the weight of the others that is left is worked out from the note, like their levels were already (`given`, `fresh`, `chances`; `room` is that weight against the average).
- **It does not know that the ones that stay are the higher ones**, when the omen has taken the lowest again and again, nor that a modifier which was removed and came back has another level than at the start. This is not put right. It would take more of the past in every note, two to four times the items (6.3, sixth point), and the task was not to rebuild the model again.

On the 209 crafts with the omen that the review had measured, with the review's own rules:

| | Root mean square of the error | Surely too low by over 2 per cent |
|---|---|---|
| Section 7 | 2.27 per cent | 10 |
| with the chance of a wanted modifier by the note | 2.09 | 5 |
| and the guess by the plan's orbs | 1.53 | 5 |
| the number that is given out (next point) | 0.85 per cent | 1 |

**So the number is held against the rules before it is given out** (`solverWeigh`). The plan is played out on full items. At every step, the price and what all its results cost from there on by the plan, each with its exact chance on the real item, are compared with what the plan says of that item. Along a craft these differences add up to the error of the number, on average, because everything else cancels out. They vary far less than the costs do. One second gives the error to one part in a hundred on most crafts; the costs of the same tries would tell it to five or ten, and the 300 tries of the page to 25.

- Where the plan surely costs more than its number (two standard errors, and at least one part in a hundred), the higher number is `plan.expected`. `toGo` and `expectedCounts` go with it, a note says so, and the plan is not "proven". `plan.calculated` has the plan's own number, `plan.weighed` what was found.
- It is never lowered. A number that is too high does no harm, and the lower limit stays below it.
- A plan that surely costs more than the one without the omen is not used, also where the difference is less than one part in a hundred. The ring of point 2 is such a case: 12.99 ex by the number, 13.08 really, and 13.03 without the omen.
- Only plans that go by levels are weighed. The others have the average of the pool as their only guess.
- It takes half a second to a second on the page. It takes up to two and a half for a craft of thousands of steps, which needs that long for its first 12 tries, and where the number seems too low but chance could still be why.

What it cannot do: find an error that sits in a rare and very dear turn which none of its tries took. The ten largest differences that are left are in 8.6.

### 8.2 Impossible costs, and plans that never end

`solverEnds` asks whether a plan ends whatever is hidden. For a modifier that is only counted it asked of every level by itself whether one *must* come. On the ring two prefixes are left, and one of them is on the item: neither is certain, but one of the two is. So the check complained about items with a single step, the loop took that step away, and an item without a step passed for a finished one, at no cost.

- The question is now asked of all useful levels together: are there more groups with such a modifier than can be on the item (`comesFor`)? Almost all complaints were of that kind: before, the check turned down one plan in nine on small made-up rings, now one of 138, and that one does go round for ever.
- It also knows two things it did not: a modifier followed by name cannot come back while another of its group is on the item (the mace of the review), and after a wanted modifier has come the levels behind the note are as they are.
- An item keeps its last step, whatever the check says. An item without a step has no cost, and nothing is planned from it.
- A plan that costs over a tenth less than the lower limit is not used (`whittling.refused`). A little less is possible: the limit goes by the average of the pool, the notes say more. Then the limit is none, and is not stated. That happens on small made-up bases only: on none of the 209 real crafts, on 31 of 261 small rings.

**A real item the plan did not know** (point 12). The first campaign for this section had one unsound plan in 680, and the fault is as old as the solver. A crafted modifier of the starting item that has to go was counted among the others that a roll gives, as if it had taken one of them out of the pool. On that shield only two other prefixes can roll at item level 52. With one of them and the crafted one on it, the search took the pool to be empty, and knew no item with both. The craft makes no crafted modifiers of its own that nobody asked for, so it is known which they are (`M.crafts`): they take nothing out of the pool but what shares a group with them, and that for certain. It is seldom: of 853 small crafts at item levels 12 to 60, a third of them with such a modifier, two had the fault; of 977 such crafts now none has.

### 8.3 Room and time

(Section 10 changed the order and how much time each search gets. This is how it was.)

- **Order.** Too large, a search is made again with one Forgemark per item in place of two, then without a rune that the goal can do without, then without Forgemarks, then without Essence of the Abyss. The runes went last before. They multiply the items by 3.4 to 6.1 and are seldom used. Of 24 crafts that are too large with everything, 8 are too large with one mark and the runes as well. On three of these the runes without a mark are too large too; on three the plan with a mark and no rune costs less (up to 2.2 times); and on two it costs the same.
- **Time.** All searches share the one limit. One that can still be made smaller gets 45 in 100 of what is left. In a hurry the runes go first and come back when there is time; where the time ran out on one search the next is the smallest, which gets three tenths of the whole at least.
- **The first plan is a poor one** (132,138 ex on that staff, 41 times the best), and takes nearly all of the solving time. The rounds after it are quick, so it always gets some (`grace`).
- Steps that do the same are told apart by a number first, no longer by a text of all their results. That takes a second off the largest crafts.

At the page's limit of six seconds, on a quiet machine (others used at most four of its ten cores):

| Craft | Section 7 | Now |
|---|---|---|
| Staff of the review: Forgemarks, runes, a bone, the Abyss | 132,138 ex, 11.2 s | 3,229 ex, 3.2 s (one mark, no runes) |
| Boots of the review | 1,085,974 ex, 24.6 s; or none, 16.7 s | 22,434 ex, 7.4 s (no mark, no runes, no Abyss) |
| Amulet of the review | 427,818 ex, 20.2 s | 11,268 ex, 9.0 s (no mark, no Abyss) |
| Ring, four T2 from a fresh base | 26,608 ex, 1.0 s | 26,605 ex, 1.9 s |
| Ring to finish, another one 4,000 ex | 27,778 ex, 4.4 s | 27,536 ex, 4.7 s |
| The same ring, no other one to buy | 43,954 ex, 5.7 s | 43,912 ex, 6.1 s |
| Two-hand mace, not finished | 531,131 ex, 6.7 s | 529,320 ex, 7.1 s |
| Ring, five wanted | 40,590 ex, 6.1 s | 40,595 ex, 6.1 s |
| Quiver with a Forgemark, not finished | 3,377 ex, 8.8 to 9.2 s | 3,377 ex, 9.4 s |

(The first three "before" are the review's measurements, on a busier machine.) 85 crafts with every tool priced, the review's 45 and 40 new ones: 3.4 s in the middle, nine in ten at most 6.5, the longest 9.2; before that 3.8, 16.1 and 35.2. For 26 of them the plan is cheaper now. For one it is 7 per cent dearer: the old one used a rune, and in a hurry the runes go first. For another the plan is the same and its number higher (8.1). One has no plan any more: a crossbow that took 35 s for a plan of 31 million ex. Its smallest search takes four seconds to list, and the page offers a longer one. The amulet is near that edge: at a moment when the machine was busy it got no plan either, after 6.1 s.

The second search and the weighing are what is left of the overrun. The quiver's second search has 130,725 items; it is begun when four seconds are left, and its first round of solving takes three by itself.

### 8.4 Data

`client-facts.js` has the range of every value of what an essence or alloy adds. `fix_essences` takes it from there, and the test compares every text with it (1,943 pairs of a base and an outcome, 1,817 with numbers).

| Essence | On | Was | Is |
|---|---|---|---|
| Perfect Essence of Sorcery | wands | +3 to Level of all Spell Skills | +2 |
| | staves | +5 | +3 |
| Transcendent Alloy | wands, foci | 39–47% increased Cast Speed, 11–16% of Elemental Damage as Extra Cold Damage | 26–31%, 7–11% |
| Essence of Horror | gloves, boots | 100% increased effect of Socketed Items | 60% |
| The Runebinder's Alloy | sceptres | +4–5 maximum stacks of Puppet Master | +3–4 |

### 8.5 Done differently from the review

- **Item 1:** its trial patch takes levels from Greater orbs or from plain ones, by a switch. Here the shares are those of the plan. And the number that is given out is measured.
- **Item 2:** its trial patch keeps the last step. Here the false complaint is gone as well. Asked for was to refuse any plan below its own lower limit. That would lose good plans on small bases: 31 of 261 small rings came out a little under it, and without them the ring cost up to 2.8 times as much. So up to a tenth under the limit it is the limit that goes. Beyond that the plan does, and at times it was a good one: on 4 of 2,000 made-up rings from a fresh base.
- **Item 3:** more than asked for in one point: the runes go before the last Forgemark, also without a limit of time.
- **Item 11:** a tenth mistake of the list, a mark on the highest of several blockers of one kind, cannot change a plan: there is never more than one of a kind on an item.

### 8.6 Verification

**A fresh campaign on the final code** (after it only comments and the wording of a note were changed). 336 plans on real bases from four new seeds, half of them with the omen in the plan. The generator of the crafts and the rules they are measured with are the review's, not the planner's. No plan came to an item that it does not know, none ended badly, and none costs less than its own lower limit. 334 are measured to one part in a hundred or better:

| Plans | | Real cost against the number given out, on average | Root mean square | The same for the plan's own calculation | Surely over 2 % too low | Surely over 2 % too high |
|---|---|---|---|---|---|---|
| with the omen | 166 | −0.3 % | 1.3 % | 1.4 % | 1 | 5 |
| without it | 168 | −0.2 % | 1.1 % | 1.1 % | 0 | 2 |

The ten largest differences that are left:

| Real against given | Given, ex | Really, ex | Omen | Craft |
|---|---|---|---|---|
| −13.3 ± 0.9 % | 16,837 | 14,601 | no | Chaos Wand, item level 70: 2 to keep, 3 to remove, 2 to add |
| −9.9 ± 0.9 % | 7,923 | 7,139 | yes | Helmet (DEX), item level 86: 1 to keep, 3 to remove, 2 to add |
| −5.6 ± 0.7 % | 12,908 | 12,183 | yes | Physical Wand, item level 82: 2 to keep, 3 to remove, 1 to add |
| +5.5 ± 0.7 % | 3,051 | 3,218 | yes | Boots (DEX), item level 86: 2 to keep, 4 to remove, 2 to add |
| −4.3 ± 0.7 % | 1,318 | 1,262 | yes | Bow, item level 86: 2 to keep, 3 to remove, 1 to add |
| −4.0 ± 0.7 % | 1,336 | 1,283 | yes | Staff, item level 36: 2 to keep, 3 to remove, 0 to add |
| −3.7 ± 0.9 % | 1,067 | 1,027 | yes | Fire Staff, item level 45: 1 to keep, 3 to remove, 0 to add |
| −3.5 ± 0.7 % | 1,943 | 1,876 | yes | Fire Wand, item level 82: 1 to keep, 0 to remove, 3 to add |
| −2.9 ± 0.4 % | 1,316 | 1,277 | no | Lightning Wand, item level 60: 0 to keep, 2 to remove, 2 to add |
| −2.7 ± 0.6 % | 112 | 109 | yes | Body Armour (STR/INT), item level 83: 1 to keep, 4 to remove, 0 to add |

Nine of the ten are too high. The one that is too low, the boots, shows what the weighing cannot promise: 212 tries said 0.5 ± 1.5 per cent, and it takes a few thousand to find the 5.5 (both sets of rules then agree on it). 14 numbers were raised, three of them for nothing or by too much (by 1, 1 and 14 per cent; really 0, 0 and 3). The two campaigns before this one, on versions that differ in small things, had 330 and 336 plans, and no number that was surely over 2 per cent too low. In all there were 2,012 plans for this section, and the one unsound plan of point 12 was among them.

**Small made-up bases, everything worked out exactly** (the review's script, seven kinds of base, 40 crafts each, a new seed): the real cost is at most 4.4 per cent above the number given out. For three of the kinds the same crafts were run on the code of section 7: there it was up to 33 per cent. One plan of the 280 has no end, one without the omen (8.7). 80 are called proven; for 7 of them a player who sees the very modifiers can do better by over a tenth of a per cent, once by a lot. That is what the note on the averages is about.

**Planted mistakes.** 77 were planted one by one in the changed code, the nine that survived the review among them. The tests find all of them. Eleven were found only after a test had been added or sharpened for them: *what the check counts on is so on every real item* came out of that.

**The scripts of the review**, on the final code: the sceptre is stated at 4,171 ex and costs 4,131 ± 139 (4,000 tries, two standard errors), the staff 814 and 796 ± 24. The ring of the impossible cost: 13.03 ex, not proven, limit 12.87. Of 3,000 random small rings (three seeds) none costs less than its limit or lacks a first step. The mace that never ended: all of 2,000 tries end. The gloves with the hidden prefix: code, `unrevealed` and sentence are there. A jewel is proven with the omen priced. Plans cut short at any moment: 159, all sound in 6,360 tries.

**The suite**: 457 tests on the final tree, held against the client's export too. With the default seed and with 105 none fails (one is marked as a known defect: 15 bases without real weights). With 4711 and 7701 one ran out of its minute, *on 30 random crafts in three markets*: it plays a shield that takes 28,000 steps a try 250 times, and the machine was busy. By itself it passes with both. One older test that hung on a lucky seed no longer does: *on random crafts that are after a desecrated modifier, with a chance for the reveal* goes on until it has seen enough.

**Data**: 1,943 pairs of a base and an outcome held against the client's table, 1,817 of them with numbers.

### 8.7 What is still open

- **What the omen leaves behind** (8.1, third point) is not in the model. The number is measured instead of made right.
- **A number that is too high stays so.** Without the omen a plan is not weighed at all; its number goes by the averages of the pool.
- **An error that sits in a rare and very dear turn** can go unseen, and so can one that the time does not suffice for: then the weighing says that it may be chance.
- **The limit of time is no hard one** (8.3).
- **A plan without the omen is not checked as `solverEnds` checks one with it.** On a made-up ring with three other prefixes, one of them of a suffix's group, such a plan comes to items on which its step can do nothing, because no prefix is left that could come. On the bases of the game only jewels have a group on both sides, and there the pools are large; none of about 3,000 plans on them had it.
- **A modifier of the starting item that the data does not know** is counted among the others that can roll, except by the notes of the levels.

### 8.8 What the page has to change

Nothing for the cost: `plan.expected` is the number to give to a person. The rest, by weight:

1. **The items' own numbers.** `steps[].toGo` and `expectedCounts` already go with a raised cost. Whatever the page takes from `plan.solution` by itself (`V`) does not: times `plan.expected / plan.calculated`.
2. **No "none below" for a plan that was worked out with less.** The engine sets `whittling.atBest` to null when it left something out for size. When the page itself searches without the runes and hands that plan on for want of time, the limit is one for a craft without runes: it has to go there too. The page's own exception for `marksPerItem`, `abyss` and `runesDropped` is no longer needed.
3. **The hidden modifier on the wrong side.** `position.unrevealed` is now true there as well, with `unrevealedSide`, and `unrevealedWanted: false`. "Don't reveal it yet" is not the point then: there is no need to reveal it, for it cannot become the wanted one. (`unrevealedWanted: true`: as before.)
4. **`steps[].unlike` comes from the engine**: `[{step, range, lowest, mods | counts}]`. The page's own loop over the solution can go. As long as it is there it does no harm, for it adds only what is not in the list; one test takes it for granted that the engine sets none.
5. **`levels.counts[].by`**: `[{side, what, of, count}]`, of each kind how many are below the level: another prefix or suffix, a modifier in the way, one marked for removal. With three and more unwanted modifiers two different items could read the same without it.
6. **`whittling.refused`**: the search with the omen came to no plan that is sure to end, or to one that costs less than it can. The words for "a cheaper plan may exist" fit.
7. **A note is in `caveats`** where the cost was raised. `plan.calculated` and `plan.weighed` are there to show more of it.
8. **The new values** (8.4) in pasted items: Perfect Essence of Sorcery gives a wand +2, no longer +3. One test of the page pastes the old line.
9. **Time.** At a limit of six seconds the answer can take up to 9.7 s on this machine, and playing it out comes on top.

---

## 9. One entry for one modifier

Branch `feat/double-entries`, on the page's branch (`feat/plan-page-new-steps`, `0f06ae51`). Last code commit `312e2b2`; the same for sections 10 to 12.

The page's work found modifiers that stand twice in the list of a base: once as one that rolls, once as one that an essence or alloy gives. The player means the same modifier either way. But the two had plans of their own: a wand with +2 to Level of all Spell Skills cost 310 ex by the one and 9 by the other. Now it is one entry, which can come either way.

### 9.1 The rule

| Claim | Mark | Where to check |
|---|---|---|
| An essence's modifier is a Crafted modifier, and an item holds one of them (two with Astrid's Creativity). | [game text] | Glossary, *Crafted Modifiers*; the rune's text. |
| Perfect Essence of Sorcery and Mystic Alloy give a modifier of their own with the words, numbers, side and family of one that rolls, at another level: 72 where the roll has 35 (wand) or 55 (staff), and 45 where it has 65. The three lower Essences of Seeking give staves the very modifiers that roll (levels 21, 28, 41). | [game text] | The client's tables of essences and of modifiers. |
| Two modifiers of one family are not on one item. So the essence cannot be used while the roll is there, nor can the roll come while the essence's is. | [game text] | Message "This item already has a mod of this type". |
| Omen of Whittling goes by the level of the very modifier: 72 for the essence's, 35 for the roll's. | [game text] for the level; that a crafted one counts with its own is [assumed] (6.1) | Code `whittle_level`. |

### 9.2 Which are the same

`build_data.py` decides (`join_doubles`): the side, the words, the families, and every tier's numbers have to be those of a tier that rolls. It prints what it joins and what it leaves apart.

- **Joined: 26 entries with 38 tiers on 12 bases.** Perfect Essence of Sorcery (*+# to Level of all Spell Skills*, T2) on all six wands and six staves. Mystic Alloy (*+# to maximum number of Elemental Infusions*, T2) on the wands and staves of no kind, of fire, of ice and of lightning. Lesser Essence of Seeking, Essence of Seeking and Greater Essence of Seeking (*#% increased Critical Hit Chance for Spells*, T5, T4, T3) on the six staves.
- **Apart: *#% increased Exposure Effect* on eight wands and staves.** Prismatic Alloy gives 40–50 %. The rolls are 25–40 and 41–55 %. That is no tier of the roll.
- **Apart: *+# to Shade Limit* on daggers.** The words and the number are the same, but the second one comes from the Well of Souls, not from an essence. To the game that is another kind of modifier: it is marked as Desecrated, an item takes one, it cannot be fractured, and Omen of Light takes it and nothing else. It is the 27th of the page's list.

A test walks through all bases: no two entries of one kind have the same words, side, family and numbers.

### 9.3 What changed

- `build_data.py`: `join_doubles` puts the essence on the tier with its numbers: `ess: [{n, lvl, kind, ti, was}]`. `lvl` is the level of what the essence gives, `was` the entry that it had, `[id, number of the tier]`. `part_doubles` takes them apart again before `fix_essences`, so `--again` on the finished file gives the same file.
- `renderer/data.js`: 3,477 modifiers instead of 3,503. No weight, tier or other entry changed.
- `craft-engine.js`
  - `tierLevel(raw, ti, crafted)`, used by `modLevel`: a crafted modifier has the level of what the essence gives. That is what Omen of Whittling sees.
  - `essLevel` of a flattened modifier, `essenceFits`: with essences kept within the item's level the essence's own level counts. Mystic Alloy fits an item of level 50, the roll does not.
  - `runeContext`: next to another crafted modifier the essence's way needs Astrid's Creativity. The entry for the essence was given that rune without being asked for, and so is the one entry (`joinedTargets`). With "no runes" (`runeSteps: false`) it is not.
  - `formerMod(base, id, tier)`: what an old entry is today. `currentCraft(craft, base)`: a saved craft with today's entries.
- `craft-solver.js`: a wanted modifier that can come either way has two levels for the omen (`level` and `madeLevel`, `line` and `madeLine`). 
  - `solverSmallest`: the smallest search there is, for a craft that is too large. There one such modifier counts as crafted however it came (`either`). Both ways stay open, on exactly as many items as the entry that rolls had. So there is a plan wherever one of the two entries had one, and it is no dearer than the essence's. Further ones come by rolls only (`oneWay`). The plan says so in a sentence and in two fields, and claims no lower limit then.
- `engine.cjs`: `planItem` takes an old id. On the starting item it means the essence's, so it is crafted.
- `index.html`: a saved craft goes through `currentCraft`. `plan-ask.js`: two item levels are not the same to a plan when an essence's level lies between them, and "Yours:" shows the level of what the essence gave. `plan-view.js`: the box above the cards names a modifier whose two ways were too much for the search. Without that it would have put it down to the omen.
- `tests/checker/rules.cjs`: the level of a crafted modifier, written from the client's table.

**Saved crafts.** The essence's old entry becomes the one entry at the tier with the same numbers; on an item it is marked as crafted. A craft that had both, the roll to remove and the essence's to add, becomes "there, wanted better". One saved in the tab "All T1" opens in the tab with tiers, because the essence's numbers are the second tier now. A tier that was left open stays open.

### 9.4 Design choices

- **One entry with two ways, not two linked entries.** The search already knows modifiers that roll and that an essence gives (Life, resistances). The second entry was an accident of the data's source, which lists what is under an essence's own id by itself.
- **The old id is kept in the data (`was`), not in a table of its own.** So it cannot get lost, and a refresh makes it again.
- **The rune comes without being asked for.** The strict reading of "only what the goal cannot do without" would have left it out, since the modifier can roll. Then a craft saved with the essence's entry cost up to 3.7 times as much as before.
- **In the smallest search the two ways are not told apart, and none is left out.** The first version let the modifier come by rolls only there. Two of 141 random crafts came out 2.9 and 8.5 times as dear as the essence's entry had been. To choose the essence's way in its place would need a guess, and has as many items as both. Counting a rolled one as crafted needs no guess: the plan only thinks that the item can take less than it can.
- **That is not done from the start.** Then no essence can give another modifier next to one that rolled, and the omen cannot be worked out where the two have different levels. On the 141 random crafts it would have cost 4.5 per cent more on average.
- **Not joined by hand.** A list of names would have to be looked after. The rule needs none.

### 9.5 Worked example

`node docs/review/reproduce-remaining-mechanics.cjs one-entry`

A Rare wand with one suffix that may stay, +2 to Level of all Spell Skills or better wanted. Perfect Essence of Sorcery at 60 ex takes the suffix and adds the modifier: **60 ex**. By rolls alone, which is all that the ordinary entry had, 245.09 ex.

### 9.6 How it was compared

Before: the plan for each of the two entries, on the code of `0f06ae51`. Now: the plan for the one.

- **All 38 tiers in 1,900 crafts**: ten kinds of craft (from a base with and without a price, item levels 25 to 82, one to three wanted modifiers, found items with other modifiers on them), three markets, two prices of the omen. Without the omen in the plan (1,140): **none is dearer** than the better of the two, 468 cost the same to the last digit, 672 less, by up to 9 per cent. A wand with the one modifier: 136.7 and 8.0 ex before, 7.8 now.
- **With the omen** a plan's own number rests on guesses (8.1), and 12 of 760 came out up to 1.5 per cent higher. So 152 crafts were measured by the rules instead: none really costs more (at most 0.4 per cent, within the error), and the best 15 per cent less.
- **Random crafts with a joined modifier, everything priced, six seconds:** 141 crafts on the twelve bases, against the better of the two old entries. 53 cost the same, 68 less, 7 have a plan where neither entry had one, and none lost its plan. Three came out dearer: by 0.2 and 0.7 per cent, which is the measuring of the omen (8.1), and one by 5.0 per cent, because two ways to the modifier left no time for the runes. On average a plan costs 0.63 times what it did. They take no longer: half were done after 4.4 s (before 5.0 s), nine of ten after 6.8 s (6.9 s), the longest took 8.8 s (9.7 s).
- **Random crafts on all other bases:** 304 crafts on 53 bases with no such modifier, without a limit of time and with little room. 302 cost the same to the last digit. Two cost less, by the order of section 10: a body armour 2,050 ex in place of 3,516, and gloves 21,589 in place of 22,079.

### 9.7 Tests

`tests/one-entry.test.cjs`:

| Test | Without the change |
|---|---|
| no modifier stands twice in the list of a base; two that read alike and are not the same do | 26 stand twice |
| an essence noted on what rolls adds nothing to the rolls | (guards the change: every pool is the one with two entries) |
| the level of what an essence gives is its own: the omen, the essence's step and the independent rules | the omen takes the wrong modifier on a wand |
| an essence can be within an item's level where the roll with the same numbers is not | no plan at item level 50 |
| every one of them: the plan costs no more than the better of the plans for the two entries | 29 times as much on average for the entry that rolls |
| next to another crafted modifier the essence's way needs Astrid's Creativity | dearer than the essence's entry |
| where telling two ways apart is more than the search has room for, both stay open | no plan, or up to 8.5 times as dear |
| which modifier is taken like that | |
| a plan that counts it as crafted however it came, on a small made-up base: the cost on full items is the cost it states, to the last digit | |
| the same on random crafts: every result is one that the plan foresees | |
| an old entry is found by its id: a saved craft and a request with it mean the same as before | unknown modifier |

In the page's tests: a saved craft with the old entry in every tab, with both entries, with an open tier and with an unfinished import; a pasted item; an item that rolled the modifier by itself.

### 9.8 Weak points

- **A search can be larger.** A modifier that can come two ways adds items (by a tenth to a half). In a craft that just fitted into the time, something else can go now: a rune, or a level for the omen. Section 10 makes up for most of that.
- **The smallest search can be dearer than the entry that rolls was**, where another wanted modifier comes from an essence as well: that one then has to come first. None of the random crafts showed it.
- **The tested strategies** (the older, fixed orders of steps) now have both ways as well. For a staff with *Critical Hit Chance for Spells* and nothing else they are up to a fifth dearer than for the essence's entry: when the modifier rolls by itself on the Magic item they go on by a longer way. The search's plan is not affected.
- **Found on the way, not changed:** the client lets the three lower Essences of Sorcery give *#% more Spell Damage* on wands, staves and foci, and Essence of Hysteria work on gloves. The planner's data has neither (a test names them). They would be two more ways to a modifier that rolls.

### 9.9 What the page has to change

- `readTwin` in `item-reader.js` and the `twin` parts in `plan-ask.js` had nothing left to do. They are gone (28 December).
- The list shows the level of the roll. Where the essence's is another one (`tiers[].ilvl` against `ess[].lvl`), the page could say so: "level 35, or 72 from Perfect Essence of Sorcery".
- With the box for the runes off, a plan can still use Astrid's Creativity for a joined modifier. The box says "only when your picks can't do without one". "…or the essence for one of them" would be exact.

---

## 10. What goes first when the time is short

Asked: the engine gives up levels for Omen of Whittling before the last Forgemark. A bow cost 43,056 ex that way and 23,590 without Forgemarks (in a search of a minute). Is there a better order, or a cheap way to choose, without a longer wait?

There is a better one, and most of what a heavy craft lost, it did not lose by the order. But an order alone is not the answer (10.5): the smallest search has to come first. That is section 15. (There the page has no limit of time any more, and most of this section only matters to callers who set one.)

### 10.1 What was wrong

1. **A search that could not end in its time was begun all the same**, and given up when 45 in 100 of the time were gone. Then came the next smaller one. The heaviest crafts spent four of their six seconds on lists that nobody used, and what was left went to the smallest search there is.
2. **The search with levels was judged by the time that the first one had taken.** How large it is depends on how many levels are told apart and how many modifiers an item has: five to twenty times as many items. So one that took too long was begun, and one that would have fitted was not.
3. **It took everything along that the first search had**, Forgemarks and runes too, also when the plan had no use for them.
4. **The solving stopped by the clock**, at times in the middle of rounds of a tenth of a second that each took a half off the cost. The same bow came out at 102,000 or at 600,000 ex.

And a fault: for a few crafts the search with levels came to costs below nothing, or to no plan at all (10.4).

### 10.2 What each thing is worth

73 heavy crafts of three hands (the review's and those of section 8, and the page agent's), each worked out to the end with everything and without one thing at a time.

| | Cost without it, on average | Items with it | |
|---|---|---|---|
| the runes | 1.11 times | 3 to 6 times | 40 crafts, two marks in both |
| two marks in place of one | 1.12 | 2.1 times | 68 crafts |
| one mark in place of none | 1.18 | 1.8 times | 68 crafts |
| Essence of the Abyss | 1.5 | 1.6 times | 22 crafts that are after a desecrated modifier |
| all levels for the omen in place of one | 1.15 | twice | 46 crafts; in place of two 1.04, of three 1.02 |

And the question itself, marks without the omen against the omen without marks:

| The plan with marks, no omen | Without marks, all levels |
|---|---|
| uses no mark (18 crafts) | **never dearer, a quarter cheaper on average.** With the same number of levels the cost is the same to the last digit, marks or not |
| uses a mark (52 crafts) | a seventh dearer on average, but nearly a fifth cheaper, or more, on one in ten |

So "does the plan in hand use a mark?" is the cheap way to choose.

### 10.3 The rule now

- **How large a search will be is counted first** (`solverSize`), in about a millisecond: in how many ways a Rare item can be filled with what the search tells apart. On half of these lists the count is the very number of items, on eight of ten it is 0.8 to 1.3 times that, and twice at most. With the pace of the first few hundred items it says how long the list will take, on eight of ten to a quarter.
- **A list that takes too long by that is given up** after a twelfth of its time (when it would take 1.6 times as long as it has) or after a fifth (1.25 times). The next ones are passed over without a list as long as the count says the same of them.
- **The order of the first search in a hurry**: everything; without the runes; one mark; no mark; no Essence of the Abyss. Without a limit of time one mark comes before the runes, as it was. New in both is that the runes can go and both marks stay.
- **The search with levels is counted too** (`solverLevelSize`). It is made with as many levels as can be listed in three fifths of the time that is left, by the count. First with everything, where that is quick. Else without the tools that the plan has no use for. That needs no new list: `solverWithout` takes them out of the one that is there.
- **Where the plan uses a mark and not all levels fitted, the search without marks has its turn after that**, if there is time for more levels. The cheaper plan is taken.
- **What is learned on the way is used.** A list with levels that had too many items shows how many of the counted ones come up, and the next number of levels is judged by that. And when a plan with some of the levels is there and time is left, the search is made once more with as many levels as that time is enough for, by what the last list has taken.
- **The solving goes on where it pays**: as long as every round makes the plan cheaper by over a hundredth, up to 1.3 times the whole limit of time and two seconds over it at most.
- `whittling.without` names what the search with levels did without, and the plan says it in a sentence.
- `keepRunes`: a caller that has the plan without runes already can ask for one with them or none. The page does: its second search is over at once where the runes are too much for it. Before, it worked out the first one's craft again. (Gone again since section 15: everything is in one search.)

### 10.4 Costs that cannot be told

A focus with a fractured resistance to keep: on a fresh base that one would have to be fractured again, next to four wanted ones. The first plan costs 10^18 ex from there. With prices of 1 that is more than the arithmetic can hold, and what came out was −1.3 × 10^18. Every other item was then led to that fresh base, and the search ended without a plan. The omen saves a fifth on that focus; it was never found.

Now such a cost counts as unknown (above 10^12, or below nothing), so no item is led there. And a round that comes out dearer than the one before is taken back: the search goes on from the plan before, with that one's exact costs everywhere (`held`, `strict` in `solverSolve`). That can happen where the costs it began with were not those of a plan in this very graph. On one body armour it took 72 seconds and came to nothing; now 4.5.

### 10.5 The result

219 heavy crafts, each searched for six seconds of processor time before and now, one after the other in the same process. (Before: the one entry of section 9, and the old order.)

| | The search by itself, any rune allowed | The page: without runes, then with them |
|---|---|---|
| the same cost | 146 | 174 |
| cheaper | 60, of them 43 by over 5 per cent | 27, of them 17 by over 5 per cent |
| dearer | 9, of them 3 by over 5 per cent | 15, of them 7 by over 5 per cent |
| a plan where there was none, and the other way round | 2 and 0 | 1 and 0 |
| on average | 0.905 times the cost | 0.985 times |
| time: half of them, nine of ten, the longest | 4.6, 7.0, 9.7 s (before 4.5, 7.4, 10.3) | 6.7, 12.4, 22.2 s (before 8.2, 14.1, 20.8) |

The search by itself gains most, because it used to lose the omen's levels to Forgemarks and runes. The page gains less: its first search never had runes. The dearer ones sit at the edge of the time (10.7). Run again, most of them come out the same.

The bow of the question, in a search of a minute: 28,246 ex, with two of five levels. Before 43,056. Without Forgemarks from the start it still costs less, 23,590 ex, because the search with them takes a third of the minute first. In six seconds it is a poor plan either way (122,000 to 152,000 ex). **So the order alone does not settle it.** The smallest search has to come first, as a floor. That is the next piece of work.

### 10.6 Tests

| Test | |
|---|---|
| *the count of what a search will have in it is close to what it then has* | against finished lists of random crafts |
| *a finished graph without some of its tools is the graph that is listed without them* | the same items, and the same cost from each of 46,000 |
| *the count of the notes says how large the search with levels will be* | |
| *with little time the omen's search has fewer levels, but first it does without the tools that the plan has no use for* | the choice at five amounts of time, against the rule written down again |
| *what goes first when the search grows too large*, *the time for one craft is shared* | changed: the order, the early end, what is passed over, `keepRunes` |
| *the rounds after the first plan are quick* | and go on while they pay |
| *an item from which the craft hardly ever ends has no cost that can be told* | without the change: no plan |
| *little room or little time* | changed: a clock that ticks in place of one that jumps |
| *time that is left goes to more levels, and a list that had too many items shows how many the next one will have* | against the rule, on a clock that stands still and on a quick one |
| *a rune is tried by default* | the page's second search keeps the runes to the end |

### 10.7 Weak points

- **The figures of 10.2 are averages of 73 crafts at made-up prices.** Where marks are dirt cheap or the omen is very dear, the other order can be better. That is why the rule looks at the plan in hand and takes the cheaper of two where it can.
- **"Costs nothing" is what was measured, not a proof.** Of 130 random crafts one was 4 per cent dearer without the marks that its plan without the omen had no use for.
- **At the edge chance decides.** Whether a list of 2.6 seconds fits into 2.7 depends on what else the computer does. The heaviest crafts still get one plan or another from one time to the next, up to three times as dear.
- **The limit of time is still no hard one.** The first plan of a large list is finished whatever the clock says.

---

## 11. A real item with a Forgemark

A copy of a corrupted Rare two-hand mace of item level 83 from patch 1.0 (`REAL.maul` in `tests/support/item-text.cjs`), and with it a look at the client's table of modifiers.

| The item shows | The engine | |
|---|---|---|
| "Fractured Suffix Modifier" without a name, tier 1, with the line "Greater Forgemark" | a modifier of its own with that side; now with `fractured: true` as well | was `false` |
| two more suffixes and three prefixes next to it | the mark fills a slot of its side: three and three are full | as before |
| nothing of the modifier that it replaced | gone; only an Upgrading mark keeps its modifier | as before |
| a crafted and a desecrated modifier next to it | an item can be so | as before |
| "Corrupted" and "Fractured Item" below | a corrupted item takes no step, the Reforge neither | as before |

The client's table has Forgemarks as modifiers without a name, **prefixes and suffixes** (a test reads it where there is an export). So a mark can take the place of a prefix. The checker had that as an assumption (one wiki says suffixes only); it is none any more.

**Does it change what is allowed while a mark is on the item?** For the plans, no: they do nothing but mark and reforge then.

- *Can another modifier be fractured?* By the game's texts a Fracturing Orb refuses an item with a Fractured modifier, and the mark is shown as one. [game text] for the rule, not shown for this case.
- *Do Chaos, Annulment and essences leave the mark alone?* They should: "A Fractured Modifier … cannot be removed or altered". Not shown.
- *Does it count for "four modifiers"?* That is a rule of the Fracturing Orb only, and see above.
- *Can a second mark go on?* "There is no limit to the number of Forgemarks an item can have." The planner goes by that sentence. Two things make it less than certain: the first mark is a Fractured modifier, which otherwise refuses a mark, and in the client's table the marks of a side are of one family.

**What stays "not confirmed"**, in the plans and here: that the new modifier comes on the side of the mark; that the usual weights decide which one it is; that several marks can be turned one after another; what an orb or an essence does to a marked item; a mark on a crafted or desecrated modifier; how an Upgrading mark is shown. One item proves what its text shows. The note in the plans is unchanged.

## 12. An item that is lost, and one with a modifier the plan does not know

`solverPosition(M, st)` says `"dead"` to both. With a list as third argument it tells them apart: a modifier that the plan does not know is put on the list, and the answer is for the item without it. `"dead"` is then only an item that is lost. Without the list nothing has changed, so everything that asks as before gets the same answer. The page works it out by itself today (`planStepFor`); it can use the list, and name the modifier.

Test: *an item that is lost and one with a modifier that the plan does not know are told apart*: by hand, and on 4,000 random rings against the page's own way.

---

## 13. An ordinary modifier through a bone

Branch `feat/bones-and-bloodvials`, on `c1aa0e6`. Written for whoever takes the search's state next: 13.4 says what the full version needs there.

### 13.1 What the game does, and how sure that is

| Claim | Mark | Source |
|---|---|---|
| A reveal can offer a modifier of the item's ordinary list. The item then has it as a desecrated modifier, with the name, the tier and the numbers of the ordinary one. | [game text], first-hand | Three items copied from the game in patch 1.0.1 (`tests/support/item-text.cjs`, `REAL`): `{ Desecrated Suffix Modifier "of Archaeology" (Tier: 1) }` 17(15-18)% increased Rarity of Items found, on a Gold Amulet; `{ Desecrated Prefix Modifier "Cremating" (Tier: 1) — Damage, Elemental, Fire, Attack — 40% Increased }` Adds 27(25-29) to 43(37-45) Fire damage to Attacks, on a Penumbra Ring; `{ Desecrated Suffix Modifier "of Destruction" (Tier: 1) — Damage, Critical }` 39(35-39)% increased Critical Damage Bonus, on a Solar Amulet. Each is the first tier of a modifier that the base rolls. |
| The item's quality acts on it as on any other modifier. | [game text], first-hand | The ring's line ends "— 40% Increased". |
| How often a reveal offers a given ordinary modifier. | not published | The chance is the player's own (`desChance`), as for every desecrated modifier. |
| It is the item's one desecrated modifier: no second bone, the Fracturing Orb passes over it, Omen of Light takes it off. | [game text] for desecrated modifiers (glossary, *Desecrated Modifiers*; patch notes 1.0.0), [assumed] for this kind | The game calls it a Desecrated modifier. That the rules for those hold for it is taken from that word; nobody has tested it. |
| The bone's minimum modifier level and the item's level bound the tier that can come. | [assumed] | The client's table of the bones has a minimum modifier level for Ancient bones; it is taken to hold for an ordinary modifier as well. All three real ones are of tier 1. |
| No lich omen brings it. | [game text] | The three omens guarantee a modifier of their lord. |

### 13.2 What was built

The small version: the modifier that is asked for through a bone is the craft's one desecrated modifier.

- **Engine.** `flattenBone(mod, tier)` gives the wanted modifier: the id of the ordinary one with `des: true`. `boneOrdinary(base, m)` tells such a modifier, wanted or on an item. `desWantedLevel` finds its level in the ordinary list. Nothing else changed: the reveal already made `sMod(wanted, tier, {des: true})`, and every rule for desecrated modifiers goes by that flag on the item's modifier.
- **Search.** Nothing changed. The wanted modifier is a `T[i]` with `des: true`, so `M.des` points at it and the bone, the reveal and Omen of Light work as for any desecrated modifier. Its ordinary self is in the pool as a blocker of its group, as an ordinary modifier of a desecrated one's group always was.
- **Checker.** A named modifier can carry `desecrated: true`, and the reveal can give an ordinary modifier of the base (`wanted.ordinary`): on the hidden one's side, within the levels, of a group the item does not have, and never with a lich omen.
- **Page and paste box.** A row of an ordinary modifier has a box: "Desecrated" on the Finish tab, "🦴 through a bone" on a picked modifier elsewhere. A pasted item sets it from the game's own word. `planItem` takes `{id, tier, bone: true}`.
- **The plan says it** (`caveats`, "Through a bone: ..."): the chance is the player's, and the same modifier rolled by an orb is not counted.

### 13.3 The limit, and what it costs on one amulet

The same modifier rolled by an orb is another modifier to the planner. It is of the wanted one's group, so the plan takes it off again before the bone, where a player would keep it and be done.

The amulet is the owner's (item level 81): "+20% to Maximum Quality" from Essence of the Breach, rarity and Spell Damage as prefixes at tier 1, "+3 to Level of all Spell Skills", Fire Resistance at tier 2, and the rarity suffix at tier 1, which on the real item is the desecrated one. Prices are the league's on 27 December 2026 (the feed the app uses; Omen of Light 6,732 ex, Preserved Collarbone 45 ex, Omen of Dextral Necromancy 80 ex, Orb of Annulment 142 ex). A fresh base is taken at 5 ex. None of these plans is proven the cheapest: Omen of Whittling is in them, and the lower limit is about a third below each.

| The rarity suffix | Whole amulet from a fresh base | Of that, the rarity suffix |
|---|---|---|
| left out (the five others alone) | 131,961 ex | |
| through a bone, chance 0.5 | 135,234 ex | 3,273 ex |
| through a bone, chance 0.33 | 138,952 ex | 6,991 ex |
| through a bone, chance 0.2 | 146,392 ex | 14,431 ex |
| through a bone, chance 0.1 | 165,592 ex | 33,631 ex |
| through a bone, chance 0.05 | 204,163 ex | 72,202 ex |
| as an ordinary modifier (no bone) | 457,676 ex | 325,715 ex |

So on this amulet the bone is the way, by a factor of four to a hundred, and what it costs is mostly Omen of Light after a miss.

**What the missing half is worth here.** An estimate, not a bound. The bone plan at chance 0.2 was played out 1,500 times. Each time the rarity suffix came by itself at tier 1, the plan's own numbers were compared: what that item costs to finish as it is, with the modifier in the way, and what it would cost with the desecrated one in its place.

- 19 times per craft it came on an item for which the plan has both numbers, nearly always on a base that is thrown away soon after. Counting only the first time in a craft the difference is 13 ex; counting every time it is 607 ex, or 0.4% of the plan's cost.
- 28 times per craft it came on an item at an early stage: a Magic one, or between the modifiers of one Orb of Alchemy. The plan has no number for such an item with a desecrated modifier on it, because it never uses a bone that early. Those are not counted.
- A rough ceiling for all of it: the bone costs 14,431 ex on the amulet that gets finished, and that amulet's suffix side sees a handful of rolls, each with about a 1.2% chance of this modifier (1,000 of 86,450 by weight). That is of the order of 1% of the plan's cost.

So the full version would save about 1% or less on this amulet. It matters more where the bone is dear against a roll: a low chance, a common modifier, a cheap item.

### 13.4 What the full version needs in the search's state

The wanted modifier satisfied either way: by the ordinary one, however it came, or by the desecrated one.

1. **The model.** One wanted modifier `T[i]` that has both: the weights of the ordinary one in `hit[i]` and `low[i]`, its essences where it has any, and `M.des.i === i`. Today `M.des.i` always points at a `T` with `des: true`, whose `hit` is zero everywhere, and `T[i].des` is read as "this one is desecrated when it is on".
2. **One more bit in a position**: the wanted modifier `M.des.i` is on as a desecrated one. It is only meaningful while `s.t[i]` is set. It goes into `solverClone`, `solverKey`, `solverPosition` (from the item: the flag `des` on the modifier that satisfies `T[i]`), `solverPositionData` (the cards say "desecrated") and the paste box's reading. At most it doubles the positions in which that modifier is on.
3. **Every place that reads `t.des && s.t[i]` reads the bit instead.** `solverDesecrated` (a second bone, Essence of the Abyss and the Mark are closed); the Fracturing Orb's count and choice ("desecrated modifiers do not count"); the Orb of Annulment with Omen of Light, which takes it only when it is the desecrated one; Omen of Whittling, where a desecrated modifier's level is one of the things not confirmed (`whittle_level`) and an ordinary one's is known; Forgemarks, which the checker calls unsettled on a desecrated modifier; `t.lost`, which stays false: it can be put back either way.
4. **The reveal** sets `s.t[i]` and the bit. It is blocked by a modifier of the group on the item, and that now includes a worse tier of the same modifier (`lowType`), which a desecrated-only target never had.
5. **The rule functions need one thing**: `simSatisfies` compares `des` exactly. A target that takes either needs a flag for that, and the goal's words with it.
6. **The checker needs nothing**: it knows both kinds of item already, and `tests/bone-ordinary.test.cjs` holds the engine against it on both.
7. **A test by hand**: the last open slot, an Exalted Orb with the side's omen against the bone. With `p` the modifier's share of that side and `q` the chance, each way alone is a geometric sum; the answer has to be the cheaper one, and with a removal that costs something a mix of the two.

### 13.5 Worked example

`node docs/review/reproduce-remaining-mechanics.cjs bone-ordinary`

A Rare amulet with three prefixes and two suffixes to keep and one suffix slot open. Wanted: the rarity suffix at tier 1 as a desecrated modifier, typed chance 0.25. Preserved Collarbone 10 ex, Omen of Dextral Necromancy 5 ex, Orb of Annulment 2 ex, Omen of Light 3 ex.

1. The bone with the omen (15 ex): an Unrevealed Desecrated suffix.
2. The reveal (nothing): 0.25 finished; 0.75 a desecrated modifier that was not asked for.
3. After a miss the Orb of Annulment with Omen of Light (5 ex) takes exactly that one, and the amulet is where it was.

V = 15 + 0.75 x (5 + V), so V = 18.75 / 0.25 = **75 ex**. Solver: 75. Played out 20,000 times: 75.43, standard error 0.50.


### 13.6 The full version: the bone for any wanted modifier (built)

Asked by the owner: "players don't care that that is the exact desecration. They just care that all the T1 mods show up." So 13.2 to 13.4 are history. What holds now:

- **The goal is the set of modifiers on the finished item, not how each came.** A wanted ordinary modifier is satisfied by its desecrated self as well (`simSatisfies`). `t.des` on a target only means "desecration alone gives it". A pasted desecrated line that can also roll is an ordinary wish.
- **With a typed reveal chance the one bone may give any wanted modifier that a reveal could offer** (`boneCandidates`, `boneCould`: it rolls on the base, need not be crafted or fractured, at a tier of the item's level or below, not asked for by value). The search decides which one a reveal goes for, and when. Where a modifier is wanted or kept that only desecration gives, the bone is that one's. "Keep the bone for this one" (`bone: true` on a modifier to add) is a choice, not the default after a paste.
- **A position says which wanted modifier is on as the desecrated one** (`dz`), and which candidates an unrevealed modifier could still become (`u`, a bit per candidate). An item holds one desecrated modifier; Omen of Light takes exactly it; the Fracturing Orb passes over it; no second bone goes on.
- **Without a typed chance no bone is planned.** The plan is whole, for every wanted modifier, and names what a bone could give (`plan.boneUntyped`, also where no bone has a price: `plan.boneUnpriced`). Its heading is the one for skipped tools. Only a modifier that desecration alone gives still makes a plan that stops before the bone, and every cost then says "+ the bone for NAME".
- **A plan that uses a bone is in practice never "Cheapest"**: the lower limit has the bone without a Necromancy omen and the offers of several modifiers in the best way for the player (21.8), and the plan has neither.
- Wanted modifiers that a bone might give and that the plan does not take from one are named (`plan.boneOut`: asked for by value, or the bone was kept for another), and such a plan is not called the cheapest.

### 13.7 What the typed chance means: the careful reading

**The fault it answers.** The search aims the bone at whatever is hardest to roll. With one flat chance for every wanted modifier a crossbow's "Loads 2 additional bolts" came from a bone at 20% (133,331 ex down to 4,510). Right by the rules as they stood, and a dream.

**The reading.** The typed number is the chance that one reveal offers the *easiest* candidate on its side: the one with the highest roll weight at the wanted tier or better (`boneShare`). For another candidate the plan counts the typed number times its weight over the easiest one's, so never more than was typed. With one candidate on a side, with the modifier that only desecration gives, or with "keep the bone for this one", the number is that modifier's own.

| Settled | Why |
|---|---|
| The easiest one is found per side | A reveal draws on one side, and the weights of two sides share no total: comparing across sides would be a second guess. |
| It is fixed for the craft, not found anew for each bone or each item on the way | An Ancient bone cannot offer a modifier below level 40. Were the easiest one found per bone, the rarer ones would become likelier by the planner's own choice of bone. |
| Kept modifiers that are candidates count for it | The numbers then hang on the goal alone, not on what the item has at the start. |
| Bases without real weights (`weightsKnown`) | The flat number for every candidate, and the plan says so. |
| The lower limits keep the typed number for every candidate (`solverRevealReadings`), also where only one can still come | A limit has to hold if reveals do not go by the weights at all. |
| The exact check scales for the plan's side and not for the limit's | `craftOutcomes` is the plan's rule; `exactCraft(..., {offers: 'apart'})` has the typed number for each. |

**It is an assumption.** That a reveal follows the roll weights is not confirmed in game. It was chosen because it is the careful side: every chance is at most the flat one. The plan and the page name the modifier and the chance: "The plan counts on the bone offering NAME 2% of the time: you typed 20% for your most common mod (REF), and NAME rolls 10 times less often."

**One consequence that is no fault.** A lower tier on the most common candidate, or one more common modifier on the list, raises that one's weight, and then the same typed number stands for smaller chances of the others: the cost can rise though the craft got easier. The typed number means "for my most common modifier", and that modifier changed. The page says so when it happens between two plans with the same typed number. `tests/monotone.test.cjs` compares such crafts only where no share changes.

Checked after the change, on made-up rings where the averages are exact: the search equals the cheapest craft on 800 rings (193 with a scaled candidate); neither limit is above the best case on 600. By hand: `tests/bone-any.test.cjs` (two suffixes, one four times as common: plan 315 ex, limit 55).

### 13.8 A yardstick for the typed chance

Nobody knows the chance, and 10 to 50% were figures out of the air. So the page shows what the chance *would* be if a reveal drew its three offers like ordinary rolls (`boneYardstick`, `boneYard`): three different modifiers of the side, one after the other by weight, from all that roll on the base at the item's level, each at a tier by its weights; the wanted one counts at its tier or better. With Omen of Abyssal Echoes a second look. With an Ancient bone the pool of level 40 and above, as an orb with a minimum modifier level draws.

| Not in it | So the figure is |
|---|---|
| Modifiers that only desecration gives (whether they share the pool, and with what weight, is not known) | too high, if they do |
| What is on the item (a group that is taken cannot be offered) | a little too low on a full item |
| Whether reveals go by the weights at all | a yardstick, not a rule |

It is shown and never used: the typed number rules. Where the typed number is over three times the yardstick of the modifier it is for, with the same bone and one look, the plan says so in one line. A modifier that only bones give has no yardstick, and the page says that.

**What speaks for weights.** [game text] patch notes 0.3.0: "choose to transform it by selecting one of three different options"; the lords' omens "guarantee a random ... modifier"; Abyssal Echoes: "reroll the options once". And Ancient bones carry a Minimum Modifier Level, the property that Greater and Perfect orbs carry, which cuts low tiers out of a weighted draw: a reveal that always gave the top tier would have no use for it. **What speaks against:** nothing found. No text names a guaranteed tier. Three real items with a tier 1 modifier from a bone prove little: nobody shows the misses.

On four real items the yardstick is 0.3 to 4.6% for a tier 1 modifier with a plain bone, and under 10% with an Ancient one.

**Which bone the typed number is for** (`desFor`). A plan that gives both kinds of bone the same number never pays 17 times the price for an Ancient one, though by the yardstick an Ancient bone about doubles the chance, and a miss costs far more than the bone. No guess is needed: the player says which bone the number is for.

| The number is for | A bone without a minimum modifier level | An Ancient bone |
|---|---|---|
| a Gnawed or Preserved bone (the default) | the typed chance | the same chance. The careful side: the minimum level of 40 only cuts low tiers out, and a wanted tier below it is not offered at all |
| an Ancient bone | nothing was typed for it: a reveal after it offers no wanted modifier in a plan, so the plan uses none | the typed chance |

The comparison with the yardstick ("N times what the roll weights suggest") is made with the same bone and one look.

**A guess in the plan's favour that hardly matters.** A revealed modifier that was not asked for is taken not to be in any other modifier's way. It could be: a desecrated modifier with a resistance would block one. But a plan clears a miss with Omen of Light before anything else is added on that side, in every plan looked at, so the blocked rolls never happen; where extras may stay and a miss is kept, the note stands in the plan.

## 14. Bloodvials

Branch `feat/bones-and-bloodvials`, on `8a3a94e`.

### 14.1 The rule

| Claim | Mark | Source |
|---|---|---|
| Each vial puts a Bloodmark in place of a suffix, on its kinds of item. | [game text] | The vials' descriptions (client 1.0.1.2.2): "Applies a Bloodmark in place of a suffix modifier of your choice on a Weapon" (Bloodvial of Komaki), "on an Armour Item" (Bloodvial of Eldra), "on an Amulet or Ring" (Bloodvial of Rithva), "on an Amulet or Belt" (Bloodvial of Sevira). |
| The item is Rare. | [game text] | The vials' directions for a controller: "on a rare weapon", "on a rare armour or belt", "on a rare amulet or ring", as for every Forgemark currency. |
| A Bloodmark is a Forgemark in everything else, and an item takes one. | [game text] | Glossary, *Bloodmark*: "Bloodmarks behave identically to Forgemarks, but transform into exclusive Bloodforged Modifiers when the item is Reforged. An item may only have a single Bloodmark." The client's message: "Cannot have more than 1 Bloodmark modifier." |
| Not on an item with a fractured modifier. Several Forgemarks beside it are allowed. | [game text], by "behave identically" | Glossary, *Forgemark*: "There is no limit to the number of Forgemarks an item can have, but you cannot Forgemark an item that already has a Fractured Modifier." |
| The Bloodmark on the item counts as a Fractured modifier itself, as a Forgemark does; a mark is not what keeps a further mark off. | [items] for the Forgemark, by "behave identically" for the Bloodmark; no item with a Bloodmark has been seen | A real mace shows its Greater Forgemark as "Fractured Suffix Modifier" (section 11). The glossary sets no limit on Forgemarks, so a mark, though shown as fractured, cannot be what "already has a Fractured Modifier" means. The tests of Bloodvials first had the Bloodmark as not fractured; that was before the mace. On the page, an item with a mark that the plan has no use for is one that the plan has no step for, not a lost one: a Reforge still turns the mark. |
| The Reforge makes it a fractured modifier. | [game text] | The bench: "Place a Forgemarked item into the slot and Reforge it to Fracture its Forgemarks." |
| Which modifiers a vial has, and on which kinds of item. | [game text]: the client's tables | `ConquerorsCurrencyTypes` gives each vial a tag; the modifiers of domain 30 that carry the tag are its Bloodforged modifiers, and the tags of their spawn weights are the kinds of item. 71 modifiers: Komaki 28, Eldra 21, Sevira 13, Rithva 11; two amulet modifiers are in both Rithva's and Sevira's list. All are suffixes of modifier level 65. The table also has a jewel's row, "Bloodstone of Sevira", whose tag no modifier carries: nothing to plan. |
| The item's level has to be 65 or more. | [game text] for the rule, the client's table for the number | The same column of the table holds 35 and 50 for the Greater and Perfect Forgemark currencies, whose item boxes call it "Minimum Modifier Level"; for the four vials it holds 65. Glossary, *Minimum Modifier Level*: such a currency cannot be used on an item below that level. The column has no name in the community's schema, so that it is this property is a reading. |
| What a vial's words are. | [players]: Path of Building | The client's export has the numbers of each modifier and no text. The texts are Path of Building's (v0.28.0, `ModBloodmarked`), by the modifier's id; `build_data.py` stops if a text's numbers are not the client's. |
| How often each of a vial's modifiers comes. | not published | No text, no table: the modifiers' spawn weights in the client only say on which kind of item each can be. |
| A modifier of a kind that is on the item cannot come. | [assumed] | The general rule ("This item already has a mod of this type"). On jewellery it matters for one modifier: the amulet's "+2–3 to Level of all Warcry Skill Gems" is of the family of the "+# to Level of all ... Skills" suffixes. |
| In one Reforge the Forgemarks are turned before the Bloodmark. | [assumed] | No text gives an order. It matters only where the new modifier of one mark keeps a result of another out. |
| A Bloodmark on a copied item reads "Bloodmarked by Rithva". | [game text] for the name, [assumed] for the place | The table's name for the mark is "[Bloodmark\|Bloodmarked] by Rithva"; the notes of patch 1.0.1: 'Fixed a bug where Sceptres with the "Bloodmarked by Komaki" Forgemark could not be Reforged.' No copied item with one has been seen; the line is read where a Forgemark's stands (the real maul of the tests: `{ Fractured Suffix Modifier "" (Tier: 1) }`, "Greater Forgemark — Unscalable Value"). |
| An item can have a Bloodforged modifier and a second fractured one. | [game text], first-hand | The owner's ring (`tests/support/item-text.cjs`, `REAL.ring`): `{ Fractured Suffix Modifier "of Blood" (Tier: 1) }` Enemies in your Storms have -23(-25--15)% to all Elemental Resistances, and `{ Fractured Prefix Modifier "Hoarder's" (Tier: 1) }` 18(16-19)% increased Rarity of Items found. |
| The vials have no public price. | observed | The price feed that the app uses had none of the four on 27 December 2026 (517 names), and none of the Forgemark currencies. |

### 14.2 What was built

- **Facts and data.** `build_client_facts.py` derives `bloodvials`: for each vial its item classes, the name of its mark, the minimum modifier level, and its modifiers by id with the kinds of item, the families and the ranges of the values. No table is in the repository. `build_data.py` (`add_bloodforged`) puts each modifier on the bases it can be on: a suffix of one tier, level 65, weight 0, `blood: [vials]`, id `blood_` and the client's id. 257 entries on 56 bases; the one modifier for traps has no base here.
- **Rule functions** (`craft-engine.js`, "Bloodvials"). The mark is grade `blood` of the step `mark`, with the vial as its tool; `forgeMark(chosen, "blood", vial)`. Refused on a prefix, on a second Bloodmark, on a Magic item, below level 65, on an item with a fractured modifier, on a crafted or desecrated suffix, and for a vial that has nothing for the base. The Reforge takes the Bloodmark last and gives `add.options`: every modifier of the vial that `legalAdd` lets on the item, each with its chance. `C.bloodChance` is the typed chance for the modifiers that were asked for; they share it, and the others share the rest.
- **One target for several.** `bloodTarget(base, list, others)` makes the Bloodforged modifiers that were asked for one wanted modifier with `anyOf`, and `simSatisfies` takes any of them. `simCtx` does it for every craft, so no caller has to. One of them that is of a wanted ordinary modifier's family is dropped where another is left. Two asked-for Bloodforged modifiers are no conflict in `findConflict`.
- **Search** (`craft-solver.js`). A position has `bm`: the vial whose Bloodmark is on the item. The vial is a step for every class of unwanted suffix; the Reforge of a lone Bloodmark has three results: the wanted modifier (fractured), a suffix that stays for good, or an item that cannot be finished. `M.blood` holds the pools, which wanted modifiers keep each member out (`off`), and for the modifiers that are only counted the clusters that would (`by`). `solverBloodless`: an item with a fractured modifier that has neither the needed Bloodforged modifier nor its mark is lost, in `solverPosition` and in every step's results. The Bloodmark is one of the marks the search allows per item.
- **What the plan says.** The note "Bloodvial: ..." with the odds it used; code `bloodmark` on the vial's step and on every Reforge of an item with a Bloodmark; four answers without a plan (14.3).
- **Checker** (`tests/checker/rules.cjs`). Its own table of the four vials from their texts, the same refusals from the glossary, and the Reforge with every modifier that can come and `oddsUnknown`. `problems` knows an item with two Bloodforged modifiers and one that is not fractured.
- **Reader, paste box, page.** A line "Bloodmarked by ..." is a mark with its vial. A Bloodforged row has the pill "🩸 only from Bloodvial of ..." and no bone box; several can be picked; the chance has its own field; the vials have price boxes. `planItem` takes Bloodforged targets and `bloodChance`.

### 14.3 Design choices

1. **1 in n, said aloud.** With no odds published, the modifiers that can come are taken as equally likely. The plan's note says so and says that the typed chance replaces it. The weights could go into the facts the day somebody measures them.
2. **The chance is for the set.** With several asked for, the typed chance is that the Reforge gives any of them, as the player would estimate it from a trade site. Inside the set and outside it the shares are even.
3. **A miss ends the item where the modifier is needed.** The item takes no second Bloodmark and no mark at all, so the plan starts over (or buys the found item again). Where the craft can do without it ("at least N of my picks") and other modifiers may stay, the miss is a suffix that stays for good.
4. **No built-in order.** The search places the vial where it is cheapest. On a fresh base that is the first Rare item, before anything is worked for (14.4). On a found item with the other modifiers on it, it is that item.
5. **The Bloodmark beside any number of Forgemarks.** The owner's ring needs a Forgemark and the Bloodmark. The game's limit is one Bloodmark; it takes no Forgemark's place, and the search has no limit of its own on Forgemarks: 14.8. (The paste box works the Reforge of any number of marks out on the very item: 14.8.)
6. **What the search only counts.** A suffix that it only counts may be one that keeps a member of the vial out. Its chance for the Reforge is the average over what those suffixes can be, by the same clusters and weights that it uses for a roll. With one such suffix that is exact (a test compares it with the rule functions on every suffix of amulets). A crafted or desecrated modifier that is only counted, and one that the planner does not know, is taken to be in no member's way.
7. **Answers without a plan** name the reason: `needs_a_bloodvial_without_a_price` (with the vials), `bloodvial_needs_item_level`, `bloodvial_not_on_a_fractured_item`, `one_bloodforged_modifier_per_item`.

### 14.4 Order of operations

The glossary fixes one thing: once an item has a fractured modifier it takes no mark, and a Fracturing Orb is "not for Fractured items". So everything that fractures comes in one Reforge: the Bloodmark and any Forgemark go on first, in either order, and the bench turns them together. Essences, bones and orbs work on the item afterwards as before.

When to do that is the search's choice. A ring that wants the Bloodforged suffix and a prefix that takes about a hundred Chaos Orbs (`tests/bloodvials.test.cjs`): the vial goes on the first Rare ring, one vial per ring and five rings on average, and before the Bloodforged modifier is on the ring no step is dearer than the orbs that make it Rare. The Chaos Orbs come afterwards, on the one ring in five that has it.

The owner's ring as the goal from a fresh base, with every tool priced in the test: the plan puts a Greater Forgemark on a prefix and the Bloodmark on a suffix and reforges them together, which is how the ring's two fractured modifiers came. The same test makes the ring by seven legal steps that the checker agrees with, and shows that every other order is refused.

### 14.5 Worked example

`node docs/review/reproduce-remaining-mechanics.cjs bloodvial`

A fresh ring of item level 82, a new one for 5 ex. Bloodvial of Rithva has five modifiers for rings. Wanted: "Enemies in your Storms have -(15–25)% to all Elemental Resistances"; other modifiers may stay. Orb of Alchemy 1 ex, the vial 50 ex.

1. Orb of Alchemy (1 ex): a Rare ring. Four modifiers, at most three of them prefixes, so there is a suffix.
2. The vial on a suffix (50 ex), then the Reforge (nothing): with chance p the wanted modifier, fractured, and the ring is finished.
3. Any other result stays for good and the ring takes no second Bloodmark: a fresh ring (5 ex), and again.

V = (1 + 50) / p + 5 x (1 / p - 1).

| | p | By hand | Solver | Played out 20,000 times |
|---|---|---|---|---|
| no chance typed: 1 in 5 | 0.2 | 275 ex | 275 | 276.39, standard error 1.76 |
| a typed chance of 0.25 | 0.25 | 219 ex | 219 | 220.13, standard error 1.39 |
| two of the five would do: 2 in 5 | 0.4 | 135 ex | 135 | 134.53, standard error 0.76 |

### 14.6 Tests

`tests/bloodvials.test.cjs`:

- the data: the vials of each base, their modifiers, the name of each mark, and that no table an orb draws from has one;
- the rule functions: every refusal, the Reforge with 1 in n, with a typed chance, with two asked for, with a chance of 1; the amulet's Warcry modifier beside a level of all Spell Skills; a Forgemark and a Bloodmark in either order of placing, and what is refused afterwards;
- the checker: more than 3,000 comparisons of marks and Reforges on eleven bases and levels, with and without wanted modifiers and a typed chance; what it refuses, by rule; the items it does not allow;
- the owner's ring: read from its text; made by seven legal steps; the other orders refused;
- the search: every vial step and Reforge against the rule functions on hand-made items, with four settings of the goal; the average over counted suffixes against the rule functions; the three costs of 14.5 and one without leftovers, each played out; the answers without a plan and the page's words for them; a Bloodforged modifier beside an essence's crafted one; when the vial is used; a plan with a Forgemark and the Bloodmark in one Reforge; the owner's ring from a fresh base;
- `planItem`: targets, chance, the answers.

In other files: the reader (`tests/item-reader.test.cjs`), the page (`tests/input-state.test.cjs`, `tests/plan-view.test.cjs`), the cards (`tests/plan-new-steps.test.cjs`), the price boxes (`tests/price-book.test.cjs`). The craft "a Bloodvial beside a Forgemark" is one of the page kit's crafts, so the paste box walks along its plan with every item written as the game's text (`tests/plan-ask.test.cjs`).

### 14.7 Weak points, and what only the game can settle

1. **The odds.** Everything the plan says about cost scales with 1 / p. A player who has used ten vials knows more than the planner.
2. **Item level 65.** A reading of an unnamed column (14.1). If a vial works on a lower item the planner is too strict, never wrong about what it plans.
3. **Three modifiers that go by the kind of defence** ("100% reduced Armour Break taken" on armour, "10–15% of Evasion Rating also grants Elemental Damage reduction" on evasion, "15–20% of Elemental Damage taken Recouped as Life" on energy shield; the client's ids call them "BodyArmour...") are on every armour piece of that defence by the table's tags: gloves, boots, helmets, shields and foci too. Not seen in game.
4. **One helmet modifier** has a range across zero: "Curse Skills have (-50–30)% reduced Skill Effect Duration". The reader knows the "reduced" wording; what the game writes for a roll on the other side of zero is not known.
5. **The mark's line in a copied item** (14.1). If it reads otherwise, a pasted item with a Bloodmark is not recognised and its line is taken for a modifier that the planner does not know.
6. **A kept fractured modifier and a wanted Bloodforged one.** The item takes no vial, and the search never makes a modifier again that has to be fractured, so there is no plan; the answer says so and points to the Custom tab, where the same modifiers are a goal like the owner's ring.
7. **Three marks.** Two Forgemarks beside the Bloodmark could be cheaper still (two fractured suffixes leave only prefixes for the orbs that follow). The search places them since 14.8: the second craft of its table went from 1,946 to 1,305 ex.
8. **A Bloodforged modifier of the wanted one's family** (four of the amulet's are "Grants Skill: ..."). As a miss it is taken to end the item even where the craft could do without the Bloodforged modifier; that is the cautious side.

### 14.8 No limit of marks per item

| | Limit | Source |
|---|---|---|
| The game | none for Forgemarks; one Bloodmark | Glossary: "There is no limit to the number of Forgemarks an item can have", "An item may only have a single Bloodmark." |
| The rule functions, the checker | none; one Bloodmark | A test puts four Forgemarks on one ring and reforges them; the checker agrees with every step. |
| The search | none; one Bloodmark, which takes no Forgemark's place | `M.maxMarks` is the number of modifiers the item holds (`solverSlots`). It used to be two, a Bloodmark among them (`SOLVER_MAX_MARKS`, from #30). |
| The paste box | none | `planDraw` in `plan-view.js` works the Reforge of every mark on the pasted item out, exactly; where it cannot, the card says so and gives no chance. |

**Before and after.** Rings of item level 82, other modifiers may stay, a fresh ring 5 ex; Transmutation and Augmentation 0.3, Regal, Exalted and Alchemy 1, Chaos and Greater Exalted 5, Annulment 100, a vial 50 ex; the last row at the tests' `LIVE_LIKE` prices. "Two marks" is the search as it was (two per item, the Bloodmark among them), "every mark" the search as it is. Time and memory are those of one Node process for the whole plan.

| Craft | Forgemark currencies | Two marks | Every mark | Items | Time | Memory of the process |
|---|---|---|---|---|---|---|
| Bloodforged suffix and the prefix Rarity at tier 1 | Auric Gold 0.1 ex | 685.97 ex | 558.81 ex | 366, now 810 | 38, now 62 ms | 90, now 101 MB |
| Bloodforged suffix, Life at tier 3, the suffix Rarity at tier 2 | Auric Gold 0.1 ex | 1,945.63 ex | 1,304.67 ex | 876, now 1,802 | 66, now 97 ms | 97, now 103 MB |
| Life, Fire and Cold Resistance at tier 3, no vial | Auric Gold 3 ex, Eternal Gold 4 ex | 511.48 ex | 364.13 ex | 3,746, now 8,690 | 170, now 251 ms | 106, now 111 MB |
| Life at tier 2, the prefix Rarity at tier 1, Fire Resistance at tier 2, no vial | Auric Gold 30 ex, Eternal Gold 120 ex | 2,796.13 ex | 2,722.88 ex | 3,852, now 9,699 | 313, now 393 ms | 141, now 153 MB |

The same four crafts without a price for any Forgemark currency cost what they did, to the last digit (782.76, 2,054.09, 1,307.88 and 4,058.87 ex), with the same items: no mark is a step there.

**How the new costs were checked.** [assumed: the planner's own averages, as for every plan]
- Played out on full items by the rule functions, 20,000 times each: 558.05 ± 2.85, 1,291.78 ± 7.81, 361.41 ± 2.10 and 2,706.90 ± 18.81 ex. Each is within two standard errors of the plan's number.
- The search before the one of section 15, another piece of code, gave 559, 1,305, 364 and 2,723 ex for these crafts when it was asked for six marks.
- Asked for two Forgemarks per item (`{maxMarks: 2}`), the search as it is gives the old 511.48 and 2,796.13 ex on the two crafts without a vial.
- Why they are cheaper: a fractured modifier is out of the way of whatever takes a modifier off afterwards. With every mark the plan can fracture all the modifiers of one side that it has no use for (three Forgemarks on the suffixes where a prefix is still to come), so a Chaos Orb or an Orb of Annulment can only hit the other side. No by-hand sum was made for these four.

**Where a craft with every mark has no room** the search is made again with two Forgemarks per item, then one, then none (`SOLVER_FEWER_MARKS`, among the other things that a search can do without: 10.3), and a caller can ask for fewer (`maxMarks`). A plan from such a search:

- has `marksLimited` (2 or 1), and `marksAsked` where a caller asked;
- is never `provenCheapest` and states no lower limit: its search says nothing about plans with more marks. The page heads it "Best plan found" and says "The game sets no limit on the Forgemarks an item can carry. The search had no room for more than two Forgemarks on one item, and a craft with more of them on one item could cost less.";
- says in its note which limit was in force: "This search placed two Forgemarks per item at most."

A plan from a search with every mark says "The game sets no limit on Forgemarks, and neither does the planner", can be proven the cheapest, and states its lower limit like any other. A search with Upgrading Forgemarks alone is limited only where more wanted modifiers can take one than it was allowed. It cannot make a real craft impossible: no goal needs a Forgemark, and the Bloodmark goes on where the search allows no Forgemark at all.

**Found later: a mark on a wanted modifier.** The rule functions let a mark take the place of any ordinary modifier. The search puts a plain, Greater or Perfect Forgemark and the Bloodmark only on modifiers that nobody asked for, and an Upgrading one only where it is sure to give a wanted tier. The exact check (`tests/support/exact-craft.cjs`: every item of a small made-up ring listed by the rule functions, the cheapest craft from the equations) found crafts below plans that were "proven the cheapest":

- a Forgemark on the wanted modifier, where nothing else can come on its side: the Reforge brings it back, fractured. 12 of 181 small rings, 4.68 ex against 6.53 at worst;
- an Upgrading Forgemark on a wanted modifier that is good enough and not of the highest tier: it comes back better and fractured. The search does that only where the highest tier cannot roll. 38 of 315 small rings of item level 35, 10.70 ex against 24.51 at worst;
- on 129 of the measured crafts with real bases (without Omen of Whittling, Forgemarks but no Upgrading ones): 14 cheaper, by 5.9% at most and mostly by less than 1%.

Whether a Reforge can bring back the very modifier that was marked is what the rule functions assume, not something the game's text has been checked for here. So since then a craft in which a mark can be used (`solverMarksUntried`: its currency has a price and fits the item) has `marksUntried`, is never `provenCheapest`, and states no lower limit, stopped or not. Crafts without a price for a mark are as they were. (Since section 21 the limit that is worked out after the plan counts such marks in, in every reading of the Reforge, and some of these plans are the cheapest after all.)

**What it costs in size.** On the body armour of `tests/search-limits.test.cjs`: 13,947 items with every mark and its runes, 8,549 with two marks per item, 4,573 with one, 1,657 with none.

**The paste box and any number of marks (done).** `planDraw` takes the marks one after another, as the rule functions do, each draw from what the last one left. After each draw it puts together the items whose new modifiers are the same to the goal (the position that each alone brings the item to) and keep the same modifiers out of the draws still to come (of a new modifier's groups, only those that a mark still on the item could give). Both are all that the rest of the Reforge and the result depend on, so the chances are exact; the work stays small because prefixes and suffixes share next to nothing (a belt: Thorns). A ring with three marks on each side takes about 50 ms, a Time-Lost Diamond with two on each side (76 prefixes, 82 suffixes to draw from) about 100 ms. Over `PV_DRAW_WORK` single results (600,000), or where a later mark could become nothing on some item (no text says what the game then does), it gives up: the card then reads "The planner can't work out what comes of them all together on this very item, so it gives no chances here", with no result of the plan's own. Checked in `tests/plan-ask.test.cjs`: nine items (three marks on one side; two and two; three and three; with the Bloodmark; a belt; two jewels; one where nothing else may stay) against the rules played out 30,000 times each, and seven of them against every item the rules can give, counted without that merging, to nine decimal places; and a plan made with four marks allowed is pasted along, where `tests/support/paste-along.cjs` counts each wanted modifier's chance and the chance to lose the item its own way.

What a result says is the solver's words for the position, as for two marks: an item with no room left for a wanted modifier (say three fractured prefixes that are not the wanted one) reads "3 other prefixes", not as lost; the next paste says what to do with it.

---

## 15. One finished plan

Asked: the smallest search first, so that a plan is always in hand; no early plan on the page, only how far the search is, and one plan when it is done; if nothing can prove it the cheapest, say so and say how far off it can be. Branch `feat/accurate-plan`, on `feat/double-entries`, with `feat/quality-catalysts`, beta 3 and `feat/bones-and-bloodvials` (`8d49553`) merged.

### 15.1 The rule now

- **The smallest search comes first** (`solverPlanWork`): no rune that the goal can do without, no Forgemark, no Essence of the Abyss, and one entry for a modifier with two ways (`solverSmallest`). On the heavy crafts it is a twentieth to a third of the whole. Its plan is in hand whatever becomes of the rest. A craft of no more than 2,500 items is searched with everything at once.
- **Then the search with everything.** It begins with the plan of the smallest one (`solverCarry`: the same steps on the same items), so it can only get cheaper. When it does not fit, the next one that has less in it, by what each thing is worth (10.2).
- **Then the omen**, on the largest search that was made, whenever it could save anything at all (with a limit of time: one part in a hundred).
- **Where there is no room for all of that**, every smaller search has its turn with the omen. Passed over are those that are a part of one that had everything, and those that are no cheaper without the omen than such a one. The cheapest plan counts. Of the searches that are done only the plans are kept (`lighten`), so the next one has the rest of the room. Before, the search stopped at the first one that fitted: the crossbow of six cost 41,995 ex with 1 or 2 GB, and now 30,311.
- **Nothing in the answer goes by the clock** where there is no limit of time. A slow computer takes longer and comes to the same plan.
- `least`: no plan costs less than this, by the planner's averages. Where the omen is a step it is what the craft would cost if the omen always took what the plan would like to lose. That is a true limit and often a weak one (15.4).

### 15.2 The page

- While it searches: what it works on (the items listed so far, of about how many), the round that the solving is in, the time, and Stop, with what Stop gives written beside it. No plan and no cost.
- One plan at the end. "Cheapest plan" only when that is proven. Else "Best plan found", why it is not proven, and how much could be saved at most.
- Stop shows the best plan that was in hand, labelled as that. Before there is one it says so.
- The tools that were skipped for want of a price stand right under the heading.
- After the plan is up, it is played on in the background, on full items. When that says that it costs something else (by over half a percent, and surely), the page corrects the number and says so: "⚠ Corrected from 730,360 ex. Played ... times on full items, this plan costs ...". How much could be saved at most goes by the new number.
- "Search longer", the limit of six seconds, `keepRunes`, `planBoth` and `planCheaper` are gone.

### 15.3 Design choices

- **Generators, not callbacks.** Whatever takes long is a `function*` whose name ends in `Work`; the function without `Work` runs it to its end. The page drives it in slices from a worker, which so can answer in between. To stop it, `SOLVER_STOP` is thrown in at every step until it is done. The input and the output stay plain data, with nothing of the page in them.
- **Dropped: a search led by the omen's limit** (only the items that the best plans can come to). It needed over half of the items and was slower than all of them. **Dropped: leaving out steps by such limits.** Hardly any item goes.
- **Dropped: a plan shown early.** It was there for one version (H1) and is not any more.

### 15.4 Weak points

- **The limit is weak where the omen is in the plan.** "At most 40% could be saved" is true and says little. The search with levels has come to its end then; what is left is that a player sees the very levels and the planner notes only how they compare. A better limit is possible (15.5).
- **Two searches that tell different numbers of levels apart do not measure with the same ruler** (18.3).
- Stop during the last checks can take a few seconds on the largest crafts.
- **Where the search placed fewer Forgemarks than an item can carry no limit is stated** (`marksLimited`, 14.8). `least` is null then, with the omen or without. (Until 14.8 was done that was every search with Forgemarks as steps.)

### 15.5 A better limit

Tried in a scratch copy first, with levels where the player may choose whatever a note does not say. Built since: section 21.

---

## 16. What a search keeps

Asked: flat arrays in place of objects, nothing kept that is not needed, a budget by the memory that the computer really has, and an end that says "too large" in place of a crash.

### 16.1 How it is kept

| | before | now |
|---|---|---|
| an item | an object with a dozen lists, and its key | its key only (some 30 characters); read again when it is looked at (`solverOfKey`) |
| a step | an object with two arrays and a text for every result | 12 bytes: entry of the menu, how many results, where they and their chances stand (`SolverFlat`) |
| a result | 12 bytes and its text | 4 bytes: which item |
| the chances of a step | a list of their own | a row that all steps with these chances share; the largest craft has 119 million results and keeps 0.4 million chances for them |
| what an orb adds to an item | in every step that ends with it | once per item, side and lowest level (a draw); an Exalted Orb and a Chaos Orb lead to it |
| the results in words | made for every step | made for the steps that somebody reads |

Steps and results are in blocks, so nothing is copied to make room. `states`, `acts` and `choice` look as before and make their objects when they are read.

### 16.2 The room

- `SolverRoom` counts the bytes of everything that belongs to one plan. Where there is no room for something, the search that wanted it is given up and its bytes are free again. A plan in hand is never lost: the solving stops with its last one.
- How large a search will be is counted before (`solverSize`, `solverLevelSize`); one that surely does not fit is not begun.
- **The page gives half of what is free, and at most half of all there is** (`searchRoom`, `poeapi.memory`). The process can take up to twice what the search counts (arrays that have been outgrown are only collected now and then, and the heap comes on top), so this is what is free, not half of it. Without a number (an older app, a browser): 3 GB.
- What was left out for want of room is said in the plan, with the advice to close other programs (`plan.memory.short`).
- `main.js` sets `--max-old-space-size=4096`. Checked in the packaged app on a Mac: the switch is on the process of the page, and its worker ends at that limit and not before (tried with 700 MB, where it fails, and without). The flat arrays are outside of that heap.
- When the plan is there, the worker keeps it without the steps it does not take (`solverSlim`), a third of the room or less, and works out what it says of a pasted item when it is asked. What the notes of the levels had worked out on the way goes as well, and so does the plan without the omen.

### 16.3 Limits per side, and modifiers that nobody can name

- **Rings of five and one, four and two, or the other way round.** The search takes the limits of each side from the craft (`cap`); nothing in its keys, notes, counts or arrays is made for three. Tested with made-up rings (`tests/side-limits.test.cjs`). The bases themselves, Penumbra Ring and the others, came with beta 3.
- **A modifier of the starting item that the planner does not know** is a kind of its own with the flag `x` (beta 3). It fits: no level is followed for it, the omen is closed while one that can go is on the item, a fractured one stays. Its eleven tests pass on this search.
- **A Bloodmark** (section 14) is one more digit in an item's key, `B` and the number of its vial, and one of the marks when a search is counted beforehand. A search that leaves out Forgemarks keeps the vial and the Reforge: the craft has no other way to its modifier. The Bloodforged modifier has no line among the levels, because it only comes fractured and the omen passes over it. On an item the mark counts as fractured, as a Forgemark does.

### 16.4 Weak points

- The number that Windows gives as free changes while the search runs. There is no margin for a game that is started in the middle of it.
- One worker, one core. See 18.4.

## 17. Exact costs, group by group

Asked: the same answers, sooner.

**What was slow.** After the items are listed, the plan is made better in rounds: work out what the plan in hand costs from every item, then let every item take its cheapest step by these costs. The costs were worked out exactly for the items on the plan only, because all of them took too long, and so the others went by old numbers. The largest craft took 60 rounds and more.

**What changed.**

- **Most items lead on and never come back.** So the equations fall into groups of items that lead back to each other, and each group is solved by itself after the groups that it leads to (`solverGroupsWork`, Tarjan's way of finding them). One item: a sum. A few: elimination without a single subtraction (`solverFew`, after Grassmann, Taksar and Heyman), so costs of 10^12 lose nothing. More: passes, as before. Now the costs of all items take about as long as two looks at every step.
- **Every round has the exact costs of every item.** Five to eleven rounds in place of sixty.
- The rows of the plan are kept from round to round; most items keep their step.
- **A fault found on the way:** two kinds of modifier in the way of the same wanted one, each by another of its groups, were taken for one when a plan was carried over. The larger search then began without a plan. On the mace goal it never found one that it could tell the cost of.
- **A fault of the first draft, found by comparing answers:** the search with levels begins with the costs of the plan without them. Those are none of a plan in its own graph, and the first plan made from them can go round for ever between two items that both look cheap. With exact costs for every item both then cost Infinity, and neither saw a way out: on one staff of 445 crafts the omen's savings were lost. Now such items take a step towards an end first (`mend`).
- Without words for every result, how often a craft passes through its items takes a third of the time.

The Node wrapper gives the engine a global object of its own (`DONT_CONTEXTIFY`, Node 22.8 and later), as a page has one. In the kind of context that it used before, every use of a global name goes through a slow path: the same search took two to three times as long as on the page. **All times from Node in sections 1 to 12 are too high by that.**

## 18. Measured: before and after

The 217 crafts of `tests/bench/crafts.json`: the heavy ones of the review (a crossbow of six wanted modifiers, four bows with the omen, another crossbow), a two-hand mace after a desecrated modifier, and 210 general ones, each with its prices. Every craft in a process of its own, in processor time. Now is `ed269b0`, on the same data. Before is the page as it was at `50b5934`, at six seconds and with "Search longer"; its times are on the global object that a page has (17), so they can be compared. Two crafts at a time on a Mac that was busy with other work: the times are rather too high.

### 18.1 The table

`node tests/bench/table.cjs` prints it from `tests/bench/results.json`; `run.cjs` measures, and `table.cjs <file>` holds new measurements against the best price that is known.

| | proven the cheapest | time: half of them, nine of ten, the longest | memory of the process: nine of ten, the most | at the best price that is known | over 1% dearer | on average |
|---|---|---|---|---|---|---|
| before, 6 s | 144 of 217 | 0.6, 6.9, 15.7 s | 1,152, 2,256 MB | 191 | 12 | 1.031 times |
| before, 60 s | 144 of 217 | 0.6, 17.6, 64.1 s | 1,659, 3,546 MB | 201 | 5 | 1.007 times |
| **now, to its end** | 151 of 217 | 0.6, 8.7, 251.4 s | 631, 4,367 MB | 206 | 2 | 1.000 times |
| now, limited to 6 s | 144 of 217 | 0.6, 5.8, 8.8 s | 441, 848 MB | 186 | 18 | 1.035 times |
| now, limited to 60 s | 151 of 217 | 0.5, 8.6, 65.0 s | 717, 2,811 MB | 206 | 4 | 1.003 times |

- All 217 were measured again on the last code, with beta 3's data, bones and vials in it, one craft at a time: 212 cost the same to the last digit, and the other 5 are on bases whose data beta 3 changed (three Grasping Mails, an amulet and a ring; their prices were the same before the bones and vials came in). 151 are proven. Half of them took 0.5 s, nine of ten under 6.5, 3 over a minute, the longest 150; the most memory was 4,087 MB.
- **Every craft has a plan, and every search came to its end.** None needed more than 3 GB of room.
- **151 plans are proven the cheapest.** (Measured before 14.8: where Forgemarks have a price that meant among plans with two marks per item at most.) The 66 others: 52 use the omen, 14 could at most gain by it. The search was finished there too; what cannot be told is what a player gains who sees the very levels (15.4). At most to be saved, by the limit: under 1 per cent on 11 of them, under 20 on 31, over 50 on 16, 29 in the middle.
- The heavy ones, price and time to the end:

| | before, 6 s | before, 60 s | now | none below | items, with the levels for the omen | time | arrays |
|---|---|---|---|---|---|---|---|
| crossbow, six wanted modifiers | 300,555 | 30,243 | **30,304 ex** | 10,848 | 2,858,709 | 251 s | 2,243 MB |
| two-hand mace, a desecrated one among them | 6,773 | 6,446 | **2,968 ex** | 2,612 | 3,520,741 | 105 s | 2,028 MB |
| bow 8 | 20,106 | 10,990 | **6,749 ex** | 2,665 | 1,557,527 | 148 s | 1,638 MB |
| bow 7 | 7,681 | 5,169 | **4,398 ex** | 2,879 | 785,431 | 63 s | 920 MB |
| bow 4 | 1,544 | 892 | **839 ex** | 509 | 913,815 | 52 s | 917 MB |
| bow 2 | 14,255 | 13,158 | **13,144 ex** | 4,762 | 928,049 | 36 s | 811 MB |
| crossbow 9 | 4,292 | 4,286 | **4,286 ex** | 2,982 | 774,805 | 24 s | 578 MB |

- **Where the time goes** (all 217 together): solving 44 per cent, listing the items for the omen 26 per cent, listing all others 15 per cent, checking the number on full items 8 per cent, the smallest search 4 per cent, the rest 2 per cent. On the crossbow of six it is three quarters solving.

### 18.2 With less room

The crafts that use the most, with less room than they want. (The page gives a search half of the free memory: 2 GB with 4 GB free.)

| | with 3 GB | 2 GB | 1 GB | 0.5 GB |
|---|---|---|---|---|
| crossbow-huge-6 | 30,304 ex, 2,243 MB | 30,311 (the omen without runes) | 30,311 (the omen without runes) | 30,311 (no runes) |
| mace | 2,968 ex, 2,028 MB | 2,968 (4 of 5 levels) | 3,034 (2 of 5 levels, the omen without Forgemarks) | 3,865 (no runes) |
| bow-omen-8 | 6,749 ex, 1,638 MB | the same | 6,689 (2 of 4 levels) | 7,773 (1 of 4 levels, the omen without Forgemarks) |
| bow-omen-7 | 4,398 ex, 920 MB | the same | the same | 5,036 (the omen without runes) |
| bow-omen-4 | 839 ex, 917 MB | the same | the same | 892 (the omen without runes) |
| bow-omen-2 | 13,144 ex, 811 MB | the same | the same | 13,138 (the omen without runes) |
| crossbow-9 | 4,286 ex, 578 MB | the same | the same | 4,292 (2 of 3 levels) |
| general-1033 | 335 ex, 565 MB | the same | the same | 335 (4 of 5 levels) |
| general-1020 | 6,170 ex, 484 MB | the same | the same | the same |

### 18.3 No craft is dearer than the best price that any version found, but for seven

210 cost the same as the best or less. The seven:

- **Two have the same plan and a truer number.** `general-1088` and `general-1155`: the plan's own calculation is what it was, 183.99 and 521.27 ex. The number is held against the rules on full items for longer now, and that says 2.4 and 1.4 per cent more.
- **Five are up to 0.2 per cent dearer than an answer that told fewer levels apart**, `crossbow-huge-6` the most (30,303.76 against 30,243.14). With fewer levels the planner averages over more, and its number is off a little, either way. That is no cheaper plan. On `general-1076` both plans, played step by step on full items: 814.47 ± 0.65 with three levels, 814.49 ± 0.65 with two, where the numbers are 815.22 and 815.18. On the crossbow the finished plan comes to 30,556 ± 18 on full items and the one with four of five levels to 30,652 ± 18: the finished one is the cheaper of the two, and its number the truer one.

### 18.4 Rust

The question was whether crafts still end well above the best known price for lack of time or room. They don't: the search with everything finishes, so **the answers would be the same in Rust**. What it could give is time. Half of the crafts take half a second and nine of ten under 7 s; three take over a minute, the longest two and a half (four on a computer that is busy with other work). The two parts that take most of it, listing items and solving, can be shared out over cores. My advice: not now. The search has plain data on both ends, so the way stays open.

### 18.5 With a limit of time

Only a caller of the Node API sets one now. At six seconds the new search is dearer than the old page by over 1 per cent on nine crafts (eight by 2 to 14 per cent; `general-1169` costs ten times as much, because the omen's search does not get its turn) and cheaper on four (by 24 to 49), at 60 seconds dearer on two and cheaper on four. The shares of the time in `solverOmenWork` and `solverPlanWork` are still those of the slower search; they are on the safe side.

### 18.6 Same answers

The search as it was before the flat arrays (with sections 9 to 12 and 15) against the one at `ed269b0`, on random crafts with marks, runes, the Abyss, quality and the omen: 1,096 graphs of up to 3,000 items, 603 lower limits and 565 searches with levels. The same items, the same cost from every item, the same limit, the same number of items and cost with the levels. **None differs.** (Before section 17 the same on 1,337 others.)

### 18.7 Tests

| Test | |
|---|---|
| `tests/search-stop.test.cjs` | the same answer on a slow clock and on one that jumps; driven in slices; stopped at any time, before there is a plan, and while the plan is played out |
| `tests/search-memory.test.cjs` | the flat arrays give back what was put in; every item is read from its key as it was; with less and less room a plan with less in it, or none, and never an error; what is given up is free again; where the omen's search has no room the smaller ones have their turn; a plan whose search was let go can still be asked about other prices, and says which tools it had no room for; a plan kept for single items gives the same answers and holds nothing large; what the page asks for |
| `tests/side-limits.test.cjs` | rings of five and one, four and two, and the other way round: full on both sides and never over, every step by the rules, the cost on full items, notes of the levels |
| *the costs of a plan group by group are those of all equations at once* | groups of one, a few, many and thousands, some hardly ever left, some never |
| *a larger search begins with the plan of the smaller one* | fails without the fix of 17, on the first random craft already |
| *the smallest search comes first, and no plan costs more than its plan* | whatever the time |
| `tests/plan-ui.test.cjs`, `plan-view`, `browser-smoke` | the page: progress, Stop, one plan, the check behind it, what is said of a plan that is not proven |

Not covered: a computer with 8 GB, and Windows. The app was tried on a Mac only: packaged before beta 3 came in, and started from its files after that (the memory it reports, the flag on the page's process, two crafts in the worker).

### 18.8 For the page and for others

- `solverSolve` does not read a replaced `acts` list any more: the steps are in `flat`. A test that wants fewer steps uses `onlySteps` of `tests/support/solver-kit.cjs`.
- `solverSensitivity` and `solverCompare` list a craft again when its plan was kept without its search. `solverCompare` gives `expected: null` for a table that there is no room for.
- `solverSmallest` counts one modifier as crafted however it came. A plan that is stopped early can come from it; it says so.

---

## 19. Breach Ring and Refined Breach Ring: more maximum quality

**The facts.** The client's table of base items gives a Breach Ring a modifier of its own with "+20% to Maximum Quality" and a Refined Breach Ring one with "+25% to Maximum Quality" (`CLIENT_FACTS.baseTypes`, `quality: 20` and `25`, made by `build_client_facts.py`). A Greatbow and a Warbow have "+20%" as well; no catalyst works on a bow and the planner plans no quality on weapons, so they stay plain bows. The glossary: quality goes "up to a default maximum of 20%".

**The ring's own line and Essence of the Breach add up.** [items] The ring's line and the essence's modifier are the same stat and the same modifier family in the client's tables, which left two questions: whether the essence can be used on such a ring at all, and whether the two add up. Two real Breach Rings of patch 1.0.1 settle both for that ring (trade listings, read by eye): each has its own "+20% to Maximum Quality", "Quality (Minion Modifiers): +60%", and six modifiers of which one prefix row shows no text. The essence's modifier is a prefix, and it is the only thing known that gives the last 20%. (On one listing the empty row is labelled as a suffix. The labels of that listing do not follow the modifiers: the same critical hit chance modifier is a prefix on one ring and a suffix on the other, and the client has it as a suffix. With it the three suffixes are full, so the empty row is the third prefix.)

| | Plain ring | Breach Ring | Refined Breach Ring |
|---|---|---|---|
| The most an item may have (`qualityMax`; the checker's `mostQuality`) | 20%, 40% with the essence's modifier | 40%, 60% | 45%, 65% |
| What a plan's catalysts bring it to (`craftQuality().percent`) | 20%, 40% with the modifier as a must | 40%, 60% with it as a must [items] | 45%, 65% with it as a must [assumed: inferred from the Breach Ring] |

"As a must" is also: one of the wanted modifiers where every one of them is needed (no "at least N"), and it does not say `must: false`. It is on every finished item then, so the catalysts can count on it. The page marks nothing a must when all picks are needed, and a Breach Ring with the essence's modifier picked would otherwise have been planned to 40%.

For a Refined Breach Ring no real item has been seen. Its line is the same stat with 25, so the planner counts on 65% and says that this is inferred: in the plan's note (`kindQualityNote`), and as the code `breach_on_breach` on the essence's steps. If it were wrong, such a plan's item would not reach its value; nothing else changes. The checker has its own table of the two rings (`OWN_QUALITY`, `SUM_SEEN` in `tests/checker/rules.cjs`) and names the assumption on a step that takes a Refined ring above 45%.

The minion modifiers of both rings come from the Genesis Tree. Since section 22 they are in the list, and both rings can be read and planned from.

**Where it is.** Engine: `kindQuality`, `qualityMax(mods, more)`, `craftQuality`, `kindQualityNote`, `essenceOnQualityBase`. Solver: one line in `solverCaveats` and one code in `solverUnconfirmed`; the search is untouched (the quality step's percentage comes from `craftQuality`). Page: "Which one" lists both rings with "up to 40% quality" and "up to 45% quality"; import and a saved craft keep the kind. Paste box: `about.takes` and `about.quality`; a plan with catalysts takes only a ring of its own kind.

**Checked.** `tests/quality.test.cjs`: engine against checker on the three kinds of ring, with and without the essence's modifier, for fifteen amounts around each limit; `craftQuality` by hand (Life's tiers begin at 120, 100, 80, 60; at 40% that is 168, 140, 112, 84, at 45% 174, 145, 116, 87); the plan for "150 or more Life" on a Breach Ring costs what "Life of the best tier" costs on a ring plus forty catalysts, to six decimal places, and played out 600 times; on a plain ring the same goal has no plan (`value_out_of_reach`). The two real rings: such an item is legal with 60%, engine and checker allow catalysts to 60% without naming an assumption and refuse 61%. With the essence's modifier as a must: at 60% Life's tiers begin at 192, 160, 128, 96 and at 65% at 198, 165, 132, 99; "150 or more Life" on a Breach Ring costs what the second tier of Life with the essence's modifier costs on a ring plus sixty catalysts, to six decimal places, and played out 600 times; 193 is out of reach; on a Refined ring "165 or more" is the second tier and sixty-five catalysts, with the note and the code. `tests/base-types.test.cjs`: the paste box, each way round.

**Question for the owner.** A Refined Breach Ring with Essence of the Breach on it, and the quality it shows.

## 20. A value typed on the page

**What it is.** Next to a picked modifier's tier: "or at least [96]", for a modifier whose text has one number and whose tiers all start at a whole number above 0 (`valueAskable`; the few modifiers with values like 0.57 or 13.1 keep the tier only, and so do desecrated and Bloodforged ones). The page makes the wanted modifier with `wantValue`, as `engine.cjs` does for `minValue`.

**With or without quality.** With. `minValue` is the number the finished item shows: `craftQuality` takes a tier as good enough when its lowest roll with the plan's quality is at least the value (`withQuality`, 1% per 1%, rounded down). The field says "with quality" on a ring or amulet for a modifier of a catalyst's kind, and nothing on any other base or modifier, where quality changes nothing.

**Refused before the search**, in the player's words (`valueProblem`): a value above what the search itself would accept, with that limit (`valueMost`: the largest of the tiers' lowest rolls, with and without the plan's quality, at which `craftGoalError(solverGoalContext(…))` and the search's check of the catalysts pass, and the item's level allows the tier); two values that need two kinds of catalyst. The limit is a limit, not a promise of a plan: at item level 30 without essences the tier that only an Upgrading Forgemark reaches is within it, and the search finds no certain plan from a fresh base. The search then says that.

**Never a silent plan.** Text, a negative number, a decimal, 0: the page says what to type. A value on a row whose mod is kept or removed does not count and is not saved. Where no tier has the value by itself the older fixed recipes give nothing.

**Checked** (`tests/input-state.test.cjs`, on the page's own code): "135 or more" Life on a ring costs what the best tier costs plus 20 catalysts at 0.05, to six decimal places, and played out 600 times; "160 or more" on a Breach Ring with the essence's modifier picked, nothing marked a must, costs what the second tier with the essence costs plus 60 catalysts, played out; on a found ring with the third tier, "96 or more" costs the 20 catalysts and nothing else (1 Exalted Orb); the limits by hand (144, 168, 174, 192, 198); at four item levels the limit named is accepted and one above is refused by the page and, asked directly, by the search (`impossible-goal`).

---

## 21. A lower limit that knows the levels

Asked: "At most 56% could be saved" is true and says little. A tighter limit, only if it is proven. This section is the argument; 21.5 says how it was held against exact solutions.

### 21.1 What is claimed

*By the planner's averages, no way to do this craft with the steps that the planner knows costs less than L on average, not even for a player who sees every level on the item.*

"The planner's averages" are two, and the limit rests on no other:

1. **What an add gives.** The chance that a new modifier is a wanted one, one of a kind in a wanted one's way, or another one goes by how many others are on each side (`solverAdd`), not by which ones they are. The search without levels, its costs and the old limit go by the same.
2. **What level a new modifier has.** By the weights of the tiers of its kind (`M.lv.draw`), whatever else is on the item.

They are averages, not facts: a player who sees that a heavy group is on the item knows a little more than 1 says. Every "cheapest" of the planner has rested on average 1, and the page says so. Nothing else is averaged: not the levels of modifiers that are on the item, not which of several goes where the player picks it.

Call an item with every level known a *full item*, and the craft on full items with the two averages the *open game*. A step of the open game costs its price and leads to full items by chances. The claim is about the cheapest play of the open game.

### 21.2 The graph

Its places are the items of the search, each with a note (section 6). A full item x belongs to one place, n(x). A note says something true of x and leaves things open: which level inside a class, for three and more modifiers how they lie in the parts, which of the wanted tiers it is. Wherever what happens next hangs on something open, the graph has a *choice*: a place that costs nothing, from which the player goes on in any one way out of a list.

**What has to hold (H):** for every full item x and every step a on it there is the step a at n(x) whose ways include one that is an average of n(y) over the results y of a on x, with the true chances, but for further choices on the way that contain the true one.

**Then L is a limit.** Let V(x) be the least cost of the open game from x, and W(n) that of the graph from n. Say that W(n(y)) <= V(y) holds for all items with no more than k steps to go, and x has k + 1. The best step a on x costs its price plus the average of V(y). By (H) the player of the graph can take a, and choose the true way at each choice; that costs the price plus the average of W(n(y)), which is no more. The graph's best is no more than that. So W(n(x)) <= V(x) for a craft cut off after any number of steps, and with that for every craft that ends (costs are not negative). No averaging over what is open comes in, only the least of several, and a least is never above any average of the same things.

### 21.3 (H), stage by stage

| Stage | What is open | What the graph has |
|---|---|---|
| A modifier goes, drawn by the game (Chaos, Annulment, an essence, the Fracturing Orb) | how the unwanted ones lie behind the note | one way for every manner in which they can lie; in each every modifier of the kind goes with the same chance; what is left is a choice of all notes that fit (`ways`) |
| One goes that the player picks (a mark) | which one | a choice of every one of the kind |
| The item's wanted modifiers change, and with them the parts that a note counts by | how the levels fall into the new parts | a choice of all notes that fit (`move`) |
| A modifier comes | its level | an average by 2. The new note follows from the class for certain. Only average 1 and 2 are used here |
| The omen: the lowest goes | which one is the lowest | a choice of every one that can be the lowest by all that is known (below) |
| A fresh base, the starting item again | nothing | the note of that item |
| Runes, bones, the reveal, quality, fractures | nothing of the levels | as in the search without levels |

**The omen.** A wanted modifier has a level between the lowest and the highest that a tier good enough can have on this item, rolled or from an essence (`solverLimitLevels`). An unwanted one of the note's lowest class lies between two lines. One can be the lowest unless another one that can go is lower for certain. All that can are in the choice. The omen is allowed on every item where the rules allow it, not only where a plan would use it: the first draft did not, and gave wonderful numbers that were no limit.
- *The same level.* Where the lowest ones have one and the same level for certain, the game takes any of them, each as likely, and the choice becomes that average. To see it the graph has a line right above each wanted modifier's highest level. This is an average by the rules, not a guess: it is only used where every one of them is known to have that level.
- *A modifier whose level nobody notes* (crafted, desecrated ones that nobody asked for): always in the choice, and then no average is taken.
- *A must that cannot come back.* That result may be missing from the choice. An item without it can only be given up, for a fresh base or another starting item, and the player could have done that before the step for less.

**Which levels can lie behind a note.** All that any orb can give, not only those of the plan's own orbs, and the starting item's own. A chance of nothing means a level that no tier has.

**Fewer lines** make a coarser note, and so more in the choices. The limit gets lower, never wrong. Nothing above uses which lines there are.

### 21.4 Holes that were looked for

- **Two rulers.** A plan with levels has its number from other averages: its notes say more of what a roll can give. Held against each other the limit lay above the price on 61 of 110 proven crafts. So for the share that can be saved the plan is followed on full items with just the averages of 21.1 (`solverSameWork`), and the higher of that cost and the one on the page counts. That cost is measured, not proven: it is taken three standard errors above what came out, with an error of at least one part in a thousand. L itself does not rest on it.
- **The arithmetic.** The solving comes to an end within about one part in a billion. L does not rest on that either: with the final numbers W every step of the graph is looked at once more, and W(place) <= price + average has to hold everywhere. Any W with that property is a limit. What is left of a misfit is taken off L (`solverLimitWork`). A misfit over a millionth, or one at a step without a price: no limit.
- **Items that cannot be finished for certain.** The old limit left them out by what is possible without the omen, and was wrong where only the omen can save a modifier (6, put right after beta 6). Here which items count is worked out on the limit's own graph, with all its steps and choices, so it is never fewer than for a real player.
- **An item or an add that the search never listed.** Then a choice would lack a way. No limit is given.
- **An essence that removes one modifier and adds a wanted one** changes the note twice in one step. The trial version took averages there. Found by reading, not by a test.
- **A mark on the highest of several.** The trial version only had that one, because plans do it so. The player may pick any.
- **Steps the planner does not know** are not in the claim: an essence for a modifier that nobody wants, a bone for one, a Bloodvial in a craft that is not after its modifiers, any step but marks and the Reforge on an item with marks. On small rings the essence never made a craft cheaper (21.5); the others were not tried.

### 21.5 Forgemarks: in every reading of the Reforge

The search puts no mark on a wanted modifier (14.8), and no source says whether the Reforge can bring back what was marked. The text is "transform each Forgemark into a new Fractured Modifier from the pool of Modifiers that could normally appear on the item". The readings:

1. any modifier can come, the marked one too (what the rule functions do);
2. not that modifier at that tier;
3. not that modifier at any tier;
4. none of its group.

So the graph of the limit has two things more (`solverMarkable`, `solverReforges`):
- a plain, Greater or Perfect mark on every wanted modifier that the rules allow it on;
- at each mark that turns, a choice: the draw of reading 1, or the same draw with something left out and the rest scaled up. Left out can be any of the results that share a group with each other; with or without that, of the modifiers that are only counted, as much weight as their largest cluster has.

**Reading 1**: the draw itself is in the choice. **Readings 3 and 4**: the marked modifier is of some group. Leaving out its results, alone or with the rest of the group, is in the choice; or it is one of those only counted, of a weight between nothing and that of the largest cluster. **Reading 2**: a part of one result is left out, a tier. The average is then (S - d v) / (T - d), with d the weight left out and v the cost after that result. For d from nothing to the whole result this only rises or only falls, so one of the two ends is no dearer, and both are in the choice. With several weights left out at once the same holds for one after another; the counted ones are one of them. So in each reading (H) holds in this weaker form: some way in the choice costs no more than the true one. That is all the argument needs. It holds as well if the reading differs from mark to mark.

**The level of what the Reforge brings does not come into it.** One could ask: what is left out has levels of its own, so must the new modifier's level not be drawn from what remains, class by class? For an orb it would have to be. But whatever a Reforge brings is *fractured*. The omen passes over fractured modifiers and nothing takes them off, so no step ever asks for that level again, in the rules or in the graph: a fractured modifier is in no note, and a fractured wanted one makes no line (`solverOutcomesOf`, `reforge`: the result has no change to the unwanted modifiers; `solverReforges`: a counted one goes to `jf`, one that has to go ends the craft; `cutOf` leaves out what is fractured). So all tiers of a wanted modifier that are good enough are one result, all counted modifiers are one, and only the weight that is left out matters. Average 2 is not used at a Reforge at all. What comes from an orb later is drawn as ever: the readings say nothing of it, and average 1 goes by the number of others on the item, fractured ones among them. The readings leave out something of the mark's own; one in which a mark also keeps out what *other* marks replaced is not covered.

**"Cheapest" for a craft with marks.** Where the plan uses no mark, its cost is the same in every reading. If it is no more than L, no craft is cheaper whatever the Reforge does, and the plan may be called the cheapest. A plan with a mark in it is not: in another reading it costs something else.

No limit: Upgrading Forgemarks (item level 35 and below), a craft after a Bloodforged modifier with a price for its vial, and an item with a modifier that the planner does not know.

**The tolerance** is one part in a million (`SOLVER_PROVEN`): a plan is the cheapest where it costs no more than L (1 + 0.000001). It covers what the solving leaves, nothing else.

### 21.6 How it was held against exact solutions

Small made-up rings on which the two averages are exact: all other modifiers of a side have the same tiers and weights and groups of their own (`tests/support/exact-rings.cjs`). Every item with all its levels is listed by the rule functions, with every step and result, and the least cost from each comes from the equations (`tests/support/exact-craft.cjs`; the costs are checked against the equations once more). Nothing of the search is used but what says that an item is finished.

| Check | Rings | Result |
|---|---|---|
| The search without the omen against the exact costs, ten sorts of rings | 189 | the same to 13 digits. So the averages are exact there, and the search misses no step that pays, but for marks on wanted modifiers. An essence for a modifier that nobody wants was allowed on 20 of them and made none cheaper |
| Limit against the exact costs: several allowed tiers, starting items, essences, fractures, blockers, a desecrated modifier, "at least N", all of it together; the omen wherever the rules allow it | 1,124 | never above. 95 to 99.9% of the exact cost on average by sort of ring, against 79 to 97% for the limit without levels, and never below that one |
| The same without a price to start again and with a kept modifier that cannot be put back | 616 | never above; 97% on average, against 78% |
| Any costs at all on the items: no step in the graph may be dearer than by the rules on the real item. That is (H) itself | 977, 42.7 million steps, 5.5 million with the omen | none is |
| The same where no two unwanted modifiers are alike, each with levels and weights of its own (one counted on each side, the others followed by name or in a wanted one's way) | 362, 1,186 checks | never above. The readings cost different amounts on 238 of them. Without the choices for readings 2 to 4 the limit without levels is above the exact cost in 99 of 141 checks, and the one with levels in 102 |
| Marks anywhere, in the four readings | 963, 3,612 checks | never above. The cheapest craft puts a mark on a wanted modifier in 119 of them, two or more marks on an item in 385, and uses the omen in 473 |
| The cost of a plan by the averages of the limit against the equations | 74 | within the error stated each time |
| Wanted modifiers held to a wrong level on purpose | | found at once |

A small part of each is in `tests/lower-limit.test.cjs`; `POE2_CHECK_SEED` makes other rings.

**On the measured crafts.** Without prices for marks, 98 crafts of up to 8,000 items: 60 are proven, and there the limit is the price; it is above none, and never below the old one. (6 more had over 1.5 million places and were left out of this.) All 210 general crafts as the page searches them, at their own prices:

| | Crafts | Beta 6 | Now, when the check has finished |
|---|---|---|---|
| No mark can be used, proven | 52 | "Cheapest" | as it was |
| No mark can be used, not proven | 24 | at most 30% could be saved, on average | 22% |
| Marks can be used | 134 | "Best plan found", no limit | 34 "Cheapest"; 87 with a limit; 13 of level 35 without one |

Of the 87, the limit is less than 5% below the cost shown for 22, less than 20% for 52, and more than 50% for 8.

| Craft (no marks) | Cost | Limit before | Limit now | At most to save |
|---|---|---|---|---|
| `general-1028` | 8,491.73 | 1,020.30 | 4,013.58 | 88, now 53% |
| `general-1171` | 32,777.08 | 7,668.89 | 11,570.85 | 77, now 65% |
| `general-1190` | 16,676.64 | 7,558.54 | 9,400.22 | 55, now 44% |
| `general-1048` | 999.66 | 561.95 | 759.11 | 44, now 24% |
| `general-1117` | 732.44 | 445.82 | 630.26 | 39, now 14% |
| `general-1023` | 1,629.25 | 1,085.27 | 1,388.29 | 34, now 15% |
| `general-1020` | 6,170.18 | 4,189.76 | 5,476.80 | 32, now 12% |
| `general-1015` | 759.19 | 291.33 | 297.46 | 62, now 61% |

The limit takes 2.8 seconds in the middle, 42 or more for one in ten, 101 at most. No plan's cost or steps change.

The three largest, whose plans have marks in them: `mace` 2,968.48 ex, none below 2,569.48; `bow-omen-8` 6,754.72 and 2,531.25; `crossbow-huge-6` 30,303.76 and 10,848.45. 98 to 125 seconds. The process needed 5.0, 4.3 and 5.4 GB at most, plan and limit together: the limit has the room that the search had, and begins when the plan's own graph has gone.

### 21.7 Weak points

- **It is still weak** where a wanted modifier may have several tiers, as the notes do not say which one is on the item (`general-1015`), and where many choices follow each other.
- With a mark that can go anywhere and either reading at each draw, the limit is lower than any one reading needs.
- Over 4 million places, or no room: fewer lines, then no limit. The page then stays as it was.
- What a plan with levels costs by the averages of the limit is measured, not proven (21.4). An item that hardly any craft comes to can be missing from the tries.
- The averages are not the game. On full items a plan can cost a few per cent more or less than by them, and so can the cheapest craft.


### 21.8 Bones: the reveal and the bone alone

The plan counts on the typed chance for the one modifier that a reveal goes for, with a rarer one's share of it (13.7), and names the side with a Necromancy omen every time. A limit has to hold for a player who does neither. Two things more in both limits (`solverRevealReadings`, `solverBareBones`; in `solverBoundWork` and in the graph with levels):

- **The offers.** Each wanted modifier that can still come is offered with the typed chance q, the rarer ones too. How the offers of several hang together nobody knows. The best case for the player: never two of them at once while the chances add up to no more than one, so one of the first j in the player's own order is among the three with chance min(1, jq); with Abyssal Echoes 1 - (1 - min(1, jq))^2. The graph has a step for every order.
  *Why that is the best case.* Take any way the offers hang together, each with chance q. The chance that at least one of j given modifiers is offered is at most jq and at most 1. A player's use of a reveal is an order of preference: the first of the list that is offered is taken. So for every order and every j, "one of the first j" comes with no more than min(1, jq), and offers that never meet reach that for all j at once. Whatever a player does after a reveal in the true game can be done from the same item here, and a least is never above an average: (H) holds in the weak form of 21.5.
- **The bone alone.** A bone without a Necromancy omen goes to a side that the game picks, and on a full item it takes a modifier off first (glossary: "If modifiers are full then a random modifier is also removed"). Which side and which modifier, no text says. In the graph: the bone at its own price, on the side of the player's choice, and on a full side in place of any one modifier there that can go. Any draw of the game among sides and modifiers is an average over these.

Where a Necromancy omen has no price the bone alone is not among the search's items, and no limit is given. Checked: neither limit above the exact best case on 600 rings with a bone, 80 more with Fluxes besides (240 checks in the three readings of 23.2); with either of the two left out the check finds a ring where the limit is too high (`tests/bone-any.test.cjs`).


---

## 22. Rings and belts from the Genesis Tree: read and planned from, the tree itself not planned

**The facts.** Patch notes 0.5.0: "Added a new set of Caster and Minion mods that can be crafted onto Rings and Belts using the Genesis Tree". In the client's `Mods` 68 rows (13 modifiers) have a spawn weight above zero on one tag alone, `genesis_tree_minion`, which no base item has. `PassiveSkills` has a part of the tree each for currency, rings, amulets and belts, and the passive that allows minion modifiers (`brequel_reward_enable_minion_modifiers`) is on the rings' and the belts' part. So an amulet cannot have them, although their spawn weights would not rule it out. Of the 13, five are on rings only, seven on belts only, and "Minions have #% increased maximum Life" on both.

**In the list.** `CLIENT_FACTS.treeMods` (side, level, families, values, tags, kinds of item) and `add_tree` in `build_data.py`: 14 entries with `tree: true` and weight 0. The words are Path of Building's (v0.28.0); all 68 rows were held against its text, level, side and numbers. With weight 0 they are in no pool, and every pool is what it was (tested).

**A lost one is gone for good.** `treeOnly(base, t)`: a kept one is `lost` in the solver's model, like a fractured one. An item that loses it cannot be finished: the plan buys another such item where that has a price, and says that it needs one where it has none (`needs_a_start_price`). None can be asked for: the page has them on the Finish tab only, with "keep" and "remove", and `planItem` answers `target-cannot-roll` (with `bone: true` too).

**Numbers with the quality in them.** The game's own copied text has the roll without the quality. A listing has the larger number: 70% for a roll of 44% at 60%. `readShown` settles which of the two a text without lines in braces has: a number that only one reading allows settles it for the whole item. Where none does, both stay, and the player is asked for the tier. The review box then says the roll ("without it: 44"). Before this, such a number was held against the plain tiers: 6% speed at 60% was read as the tier 5-6%, and it is a roll of 4%.

**Not in the list.** The caster modifiers of the tree (tag `genesis_tree_caster`, 83 rows; some of them also roll on rings or amulets) and its 36 crafted modifiers (`GenesisTree…Crafted`, no spawn weight above zero; the tree's passives name them). On a pasted item the game's text gives their side, so they stay as modifiers that the planner does not know.

**Not confirmed.** That a bare copy (Ctrl+C without the lines in braces) has the larger numbers: nobody has shown one with quality, so the reader goes by the numbers. That a bone cannot offer a tree modifier on an item from the tree: no source; the planner never offers it.

**Checked.** `tests/genesis-tree.test.cjs`: which are on which base; the pools; two real rings by their listings' numbers, and the same rings as the game copies them; every modifier, tier and roll at 7, 20, 40 and 60% read back; a plan for an open place, played out; a lost one. `tests/input-state.test.cjs`: both rings pasted on the page, saved and loaded, and as a wish list.

---

## 23. Fluxes: a resistance of one element becomes one of another

Asked by the owner: the four Fluxes were not in the planner, and they can make a resistance craft a lot cheaper. So "Cheapest" and "at most N% could be saved" held only for the tools that the planner knew. This section has the rules and where each is from, what the search and the lower limit do with them, how that was checked, and what is still open. It is written to be attacked.

### 23.1 The rules

| Rule | Source |
|---|---|
| Blazing Flux "Transforms a random Cold or Lightning Resistance modifier on an item to an equivalent Fire Resistance modifier"; Chilling and Crackling the same for cold and lightning; Void Flux one of the three to chaos | [game text] |
| "on a magic or rare item" | [game text] |
| One modifier per use, at random, and never a second one of a type | [game text] patch notes 1.0.0: they "now transform a single random modifier to their corresponding type, and can no longer create multiple modifiers of the same type" |
| Each that it can take is equally likely | [assumed], as for every random removal |
| What is equivalent: a table in the game's files (`Expedition2ElementalModConversions`; a row pairs a fire, a cold, a lightning and a chaos modifier). Among the elements the tier stays. To chaos: T1 to T1, T2 and T3 to T2, T4 and T5 to T3, T6 to T4, T7 to T5, T8 to T6 | The table: [game text]. **That the Fluxes go by it: [assumed].** No text says so; a wiki describes the same tiers for chaos. Every plan with a Flux says it (code `flux_table`) |
| Maximum resistances (shields) are in the table, tier for tier | as above |
| "all Elemental Resistances", implicits and what runes give are not in it: a Flux passes over them | as above |
| A fractured modifier is never changed, whatever fractured it | [game text] glossary: "locked onto the item permanently. It cannot be removed or altered" |
| A crafted modifier can be taken | [game text] glossary: they "otherwise behave identically to other Modifiers". Essences give the very modifiers of the table |
| The number is rolled again inside the tier | [players]. No plan depends on it, for a goal goes by tiers, and one by value by the lowest value of a tier |

Rules: `fluxLines`, `fluxOf`, `fluxTier`, `craftSpec` (kind `flux`). The facts come from `build_client_facts.py` (`fluxes`, `conversions`), which stops when a row of the table does not keep the tier.

### 23.2 What is open, and how a plan and the limit take it

A plan never counts on an open reading. A lower limit has to hold in every one, so there the player may take whichever is best (`solverFluxReadings`). `FLUX_OPEN` has the words, `plan.fluxOpen` the codes where an open reading is all that stands between a plan and "cheapest".

| Code | Open | The plan | The limit |
|---|---|---|---|
| `crafted` | Is a crafted modifier still crafted after a Flux? | yes: it keeps the one place for a crafted modifier taken | either |
| `type` | The type that would come is there. Refused, or another one taken (shields: a maximum resistance beside a plain one)? | no step | any one that it could change |
| `beside` | Can it take a desecrated modifier with two resistances, or an ordinary resistance from a bone? The table has a row for the first | no step while one is on the item, unless it has the Flux's element | it passes over it, or changes just that one |
| `level` | Can the result have a higher level than the item? (fire T4 is of level 48, cold T4 of 50; fire T5 of 36, the chaos resistance it becomes of 56) | no step | **none is given** |

**Is "still crafted" the unfavourable reading everywhere?** Nearly: it blocks another essence. But a goal that needs its modifier to be a crafted one (a kept one) gains from it. There the plan does not use the step at all (`solverFluxNeeds`), and the limit has both.

**Refused or not, nothing breaks.** Where the plan has no step, a player who clicks all the same comes to an item that the plan reads like any other.

`level` can only matter on items of level 55 and below.

**One average more, not a reading.** A desecrated modifier that a reveal gave and nobody asked for has no name in the planner. It is taken to be in no other modifier's way, and so to be no resistance. The plan uses no Flux beside one; the limit takes the Flux to pass over it.

**Two Fluxes in turn to roll a value again** (cold to fire and back, for about 52 ex at the prices of 27 December): players show it, inside the tier. It is not a step. A goal by value goes by the lowest value of a tier, so the planner sees no use for it; a player who wants the top of a tier may. Divine Orbs are left out for the same reason.

### 23.3 What an item is to the search

Before, an unwanted modifier was counted, not named. Now an unwanted fire resistance is worth something when cold is wanted. So where a Flux has a price **and** the craft wants an ordinary resistance, the resistances of the table are followed by name (`solverFluxFamilies`):

- **Families.** Each of the modifiers that Fluxes turn into each other is one. Chaos resistance only where Void Flux has a price: nothing else touches it.
- **Classes of tiers.** Two tiers are one class where they are the same to the goal in every element they can become, and where the results fit the item's level alike. A ring that wants fire T2 or better has two: T1 to T2, and the rest. The elements share their classes, for they turn into each other tier for tier.
- **A wanted resistance has a class as well** (position field `w`), where its good tiers are not all alike: fire T3 or better and cold T1 wanted, and the Flux may take the fire one.
- **A fractured unwanted one that stays** is noted by family (`lk`): it blocks its Flux and its group, and no Flux takes it.
- **Crafted ones** are kinds of their own, where an essence of the craft gives any of the four. **An essence for a resistance that nobody wants is a step** where a Flux turns it into a wanted one: Essence of Insulation and Void Flux can be cheaper than an essence for chaos resistance.

All other crafts build the same model as before, to the last digit: `M.flux` is null.

**All four Fluxes are steps, not only those that make a wanted resistance.** Turning a too low fire resistance into a cold one opens the place of the wanted fire one, and keeps a low modifier on the item for Omen of Whittling to take. It is rarely worth it (below), but without it the search would not be exact.

**Levels** (search with Omen of Whittling). What a Flux makes has the level of its own tier, mostly the same as before. `notes.turn`: where no level crosses a line, the note stays and only the name changes. Else the class of the new one follows from that of the old one. Drawing the level anew would have been wrong: a plan could then hope for a better level at 25 ex a try. In the limit's graph every note that can follow is a choice (21.2).

**Room.** The families multiply the items: 9 times as many in the middle of the bench, over 100 at most. The search first tries everything, then only the Fluxes that make a wanted resistance and no essence for another (`flux: "few"`; at most 0.002% dearer on the seven crafts looked at), then none. A plan with less than everything says so and is not called the cheapest. The limit gets 8 million places in place of 4 for such a craft.

### 23.4 The lower limit

The argument of section 21 holds with one step more. For (H), a Flux on a full item:

- **All settled**: the step of the search, each modifier it can take with the same chance. What it makes is certain, its level too; the note is a choice of all that can follow.
- **A crafted one can be taken**: a second step, the same draw with an ordinary result. In either reading one of the two is the true one.
- **`type`, `beside`**: a step for every single one that it could change. Whatever the game draws among some of them is an average over these, and the best is never dearer than an average.

`level` has no such choice, for the notes do not know levels above the item's: no limit there.

The plan's own limit has these choices already, so "cheapest" holds in every reading without waiting for the check in the background.

### 23.5 How it was checked

- **The checker** (`tests/checker/rules.cjs`, `flux`) has its own table, by the numbers of the tiers, and its own reading of the texts. It agrees on 6,000 uses on random items, and on the random walks of the other tests.
- **The facts** are held against the client's table by numbers and levels, not by place (`tests/flux.test.cjs`, with an export).
- **The cheapest craft there is**, on small made-up rings with four resistances where the averages are exact (`fluxRing`, 21.6): 

| Check | Rings | Result |
|---|---|---|
| The search without the omen against the exact costs: starting items, crafted ones, essences for any of the four, fractures, no price for a new base, marks, a desecrated modifier, two lines as on a shield, low item levels, tiers with other levels and weights | 1,062 | the same to 9 digits on every one |
| The limit against them with the omen, in the readings of 23.2 that apply | 776, 1,183 checks | never above; 95 to 100% of the exact cost by sort of ring, 88 to 98% without levels (with marks 84%) |
| Any costs at all on the items: no step of the limit's graph dearer than by the rules (H) | 731, 8.4 million steps | none is |

  A part of each is in `tests/flux.test.cjs`. The check also threw out a shortcut that looked safe: to count the maximum resistances of a shield as one kind where none is wanted. The limit came out above the exact cost on 4 of 60 rings.
- **Broken on purpose**: with a Flux that always takes the resistance one would like, the search is below the exact cost, and the test sees it.
- **Played out** on full items a plan costs what it says.
- **The client's list of currency items** (`tests/currency-list.test.cjs`): every one that can change a modifier is a step of the planner or stands on a list with a reason. That is the test that would have found the Fluxes.

**Before and after.** The 217 crafts of `tests/bench`, each with prices of 25, 27.1, 24.7 and 38.7 ex for the Fluxes, against beta 9.

| | Crafts | Result |
|---|---|---|
| Without a wanted ordinary resistance | 169 | cost, limit, number of items, steps, notes and heading are the same on every one, to the last digit; time 1,367 and 1,381 s in all |
| With one, measured to the end | 40 | none dearer; 34 more than 1% cheaper, 16% in the middle, 21% on average, 63% at most |
| With one, not finished | 8 | one (`general-1020`, a shield) was not done after 10 minutes: its first number was 5,081 ex against 6,170. Seven were not measured |

| Craft | Beta 9 | Now | Items | Seconds |
|---|---|---|---|---|
| `general-1035` | 1,020.1 | 379.3 | 3,294 to 52,194 | 0.4 to 3.3 |
| `general-1063` | 3,953.8 | 1,933.8 | 161,410 to 708,482 | 8 to 41 |
| `general-1003` | 877.8 | 486.4 | 118,291 to 585,916 | 6 to 38 |
| `general-1018` | 285.9 | 202.1 | 246,065 to 1,681,625 | 11 to 119 |
| `general-1169` | 57.7 | 54.2 | 358,914 to 2,977,535 | 11 to 144 |
| `general-1129` | 1,648.1 | 1,636.8 | 2,070 to 238,318 | 0.6 to 12 |

In the middle such a craft has 9 times the items and takes 7 times as long, 10 seconds. In 17 of the 40 the reading `level` is open (items of a low level): five of them were the cheapest in beta 9 and are now "best plan found", with that reason.

### 23.6 Omen of Catalysing Exaltation

"your next Exalted Orb will consume all Catalyst Quality to increase the chance of the corresponding type of Modifier" [game text]. By how much, no text and no table says. Players report about 5 times at 20% quality, and disagree at 40%. So it is no step. A plan for a ring or an amulet that wants a modifier of a catalyst's kind which rolls says that the omen is not counted and could make the craft cheaper, where the omen has a price (`plan.catalysing`), next to "Cheapest" too.

### 23.7 Weak points

- **The table.** If the Fluxes keep the tier by another rule for chaos, every plan with Void Flux has a wrong number.
- **Time and room**: 7 times as long as before in the middle, 24 at most, and one shield over ten minutes. The largest take gigabytes, as the largest crafts with Forgemarks do. Cold and lightning are often the same to a goal; counting such a pair as one kind would save much, but which of them is there matters to the pool and to the levels, and that was not worked out.
- With two resistances of one kind on a shield (plain and maximum) what a Flux may take is open more often than not, so plans use it less than they might.
- Essences for a resistance are tried in every craft with a Flux; other essences for a modifier that nobody wants are not (21.4).

### 23.8 Perfect Flux

"Upgrades the Skills on an item to Level 20" [game text]. It changes no modifier. On a base that grants a skill (`CLIENT_FACTS.skillBases`: every wand, staff and sceptre, and three amulets) the page has a remark after the goal, with its price. It is in no cost, search, limit or list. A pasted item with its skill at level 20 or more has none, and the three amulets only have it when the pasted text shows the skill. The text names no rarity and no other limit, and the client's texts have no error for one; whether a corrupted item takes it is not known.

---

## 24. What a modifier says, not only its numbers

**The fault.** Patch 1.0.0: "The Celestial Alloy now grants 5-8% increased Critical Hit Chance when used on Martial Weapons (previously 5-8% increased Attack Speed)." The client has the new modifier (`AlloyAccuracyCritChanceHybrid1`: accuracy and `local_critical_strike_chance_+%`) with the numbers, side, level and family of the old one. `fix_essences` compared those and saw nothing. So up to beta 9 the planner offered accuracy with attack speed on every weapon that takes the Alloy, 13 kinds of base.

**The repair.** `build_client_facts.py` notes the stats of what an essence or alloy adds wherever numbers alone do not tell it from another modifier (`essenceStats`, 14 outcomes), and `build_data.py` takes the words from there. The new modifier has an id of its own (`essence_CelestialAlloy`) and no tags, as in the client: its family is that of accuracy, so it can stand beside attack speed and beside critical hit chance. A saved craft or code with the old id loads, and the review box says what changed and offers the new one; nothing is taken without a click. `planItem` refuses the old id and says why.

**The check.** `check_meaning.py` holds all 11,292 tiers of the 877 modifiers against the client's modifier behind each (by side, families, level and source: the very one that the client's table names for an essence; one with a spawn weight; a desecrated or Bloodforged one) and the words that Path of Building v0.28.0 has for that id. It found two whose meaning was wrong: Celestial Alloy, and "increased Movement Speed Penalty while Readied" on swords, a desecrated modifier whose number is negative in the client, so the game says "reduced". Twelve have other words for the same thing, and two have no text in Path of Building and were read from the client's stats: each of the fourteen has its reason in `SAME`. `tests/meanings.json` keeps a fingerprint of the stats for every modifier, so that a new one, or one with other words, fails `tests/meaning.test.cjs` until the check has run again. Runes are not in the list: the two that the planner knows change what an item holds.

**Not settled by it.** Tags are compared by hand only: on rings and amulets, where catalysts go by them, none differs from the client's in a catalyst's kind. Some modifiers elsewhere lack tags that the client has (all of the Time-Lost jewels, and ten sorts elsewhere); nothing in the planner uses those. Swift Alloy on a belt was out already.


---

## 25. The solving in Rust

Asked: the numerical part of the search outside of JavaScript, with the same answers. The rules of the game stay in JavaScript.

### 25.1 What it is

`solver-core/` is a module in Rust, built as WebAssembly. It does what `solverRoundsWork` does with a finished graph (the first plan, the exact costs of every round, the passes, the end) and what `solverSafePlacesWork` does (which items can be finished for certain). The graph of the lower limit goes the same way, for it is solved by the same function. Since then it also lists the items with levels and those of the lower limit, 25.9. `renderer/solver-core.js` brings the graph over and the answer back. The page's worker loads both; `solverSolveWork` and `solverSafeWork` ask whether there is a core (`solverCore`), and that is all that `craft-solver.js` knows of it.

The JavaScript stays, for three uses: it is the reference that the module is held against, Node uses it unless `POE2_SOLVER_CORE=1` is set, and it does the work wherever the module can't: not loaded, no memory, or a fault in it (every access is checked, so a fault ends the module and not the page). The proof of a lower limit (`solverLimitWork`, after the solving) is left in JavaScript on purpose: it takes under a second on a graph of 3 million places, and so each limit is still proven by code that has nothing to do with how its costs were found.

### 25.2 How it is delivered

| | WebAssembly in the worker | Node addon (N-API) | a process of its own |
|---|---|---|---|
| files | one JavaScript file for all systems | a DLL for each system | an .exe for each system |
| not signed, on Windows | no new executable | one more file for virus scanners to look at | the same, and it is started as a program |
| with `contextIsolation` and the sandbox | works as it is | needs the sandbox off (`nodeIntegrationInWorker`), or a process of its own | works, over messages |
| the graph | in the module's memory, seen from both sides | copied, or shared inside one process | copied both ways |
| memory | 4 GB for one graph | what there is | what there is |
| threads | only with another way of serving the page, see below | yes | yes |
| building it | one command on any system with rustup | Microsoft's SDK on the Mac, or Rust in the Windows build | the same |

Tried in Electron 42.11.18 (Chromium 148) in a worker of a file:// page: a memory of 4 GB, SIMD, and 64-bit memories up to 16 GB all work. 64-bit memory is not used: Rust has no ready library for it, and every access then has to be checked by an instruction. Memory shared between workers can't be sent to them, because the page is not isolated (`crossOriginIsolated`).

**Threads.** Not built. In the passes over all items each one goes by the improvements of those before it, and the exact costs go group by group, each after those that it leads to. To share that out would be another order of the arithmetic, and other last bits.

### 25.3 The same bits

WebAssembly has the same double-precision numbers and the same rounding as JavaScript, and Rust does not put sums in another order. So the module does every sum in the order of the JavaScript, takes the same step where two cost the same, and hands over at the same places. No tolerance is needed anywhere: costs, steps, rounds, the words on the way and the room that is counted are equal to the last bit. That goes for places where the JavaScript is odd, too: in `solverExactValues` the count of entries (`filled`) falls by one too many for every row. It only decides when the full matrix begins, so no answer is wrong by it, but last bits hang on it, and the module counts the same way.

One thing changed in both at the same time, 25.7.

### 25.4 Memory

- A large graph (200,000 steps or more) is there once. Its blocks move into the module's memory one after another, and the arrays of `SolverFlat` are views on them from then on. Small ones are copied into one module that all share.
- That memory can't get smaller. It belongs to the graph and goes with it, when the collector finds that nobody has the graph any more. What the solving needed for itself stays until then, and the next solving of the same graph uses it again.
- The room (`SolverRoom`) is counted as before, by the same numbers at the same places. Where it ends, the search ends as it did.
- Where the module gets no more memory (over 4 GB), the JavaScript does that solving. Blocks that have moved stay where they are, and are whole.

### 25.5 How it was checked

`tests/solver-core.test.cjs`, all to the last bit: 1,500 made-up graphs (ties, twins, dead ends, places that only pass on, steps at no cost and without a price, chances from 1e-200 on), each at eleven settings besides the plain one; large groups solved in each of the three ways, up to 70,000 places; stopped at any look; with too little room; which items are certain; a graph that gets more steps and loses them again; modules held to a few MB; whole searches, and rings on which the averages are exact. Nine faults put into the Rust on purpose (a tolerance left out, a sum in another order, passes that end sooner, ...) were all found by it.

### 25.6 Weak points

- Two versions of the same arithmetic have to be kept alike. The test tells when they are not.
- Whether the same bytes come out on another kind of computer than a Mac is not tried. From another folder they do.
- Rust's own library is in the module (MIT or Apache 2.0). No other crate is.

### 25.7 Groups that the passes don't bring to rest

A shield with Fluxes (`general-1020`) was not done after 15 minutes: one group of 72,000 to 169,000 items that lead back to each other went to the elimination in every round. The passes had it all but solved. They ask for a move of no more than 10^-12 of every single value, but the rounds that combine passes stop at a small move on average, and with so many items at rest the few slow ones don't count. So it stayed at 1.1 * 10^-12 until it was given up.

Now, only where the passes give a group up, what is wrong with the values is worked out in twice the digits and taken off (`solverRefineWork`), and they are taken only with a proof: a list w above 0 with (I - P) w >= V, checked with the rounding on the safe side, bounds every error by the largest thing still wrong, as a part of V, times w. The bound has to be 10^-12 of the value or less; else the elimination does it, as before. The smallest of these groups took 20 s by elimination and takes 0.4 s, with a bound of 1.8 * 10^-13. The whole craft: 218 s, or 138 s with the core, and 5,107.06 ex.

The groups that the passes do bring to rest have no such proof. Where a group moves on slowly, a small move does not mean a small error: made-up ones were off by up to 3 * 10^-9 of the value. The same proof for all of them is possible, and is a next step.

### 25.8 The work of a search

No answer may depend on the clock. So the solving counts what it does (`solverSpend`): about one for every result that is looked at, in JavaScript and in the core the same number. `opts.work` is a count with an end, and at that end a solving stops at once, in the middle of a round too, with the last plan whose costs are known (`spent`). A search has 6 * 10^10 for all its solvings (`SOLVER_BUDGET`, `opts.maxWork`): about seven minutes in JavaScript on an M4, under three in the core. `general-1020` takes 2 * 10^10. Which of the largest crafts take more has not been measured. Listing the items is not counted, nor is the limit that is worked out after the plan.

### 25.9 Listing the items

After the solving, most of a large search was listing its items. Three things changed, and none of them changes a list: the same items in the same order, the same steps, chances, words on the way and count of the room, to the last bit.

**The lower limit's graph** (`solverLimitGraphWork`, JavaScript). A choice was found again by a text of all its places and chances. Now every mix and every choice has a number (`SolverLists`). What Forgemarks, Fluxes and bones could do besides does not depend on the note, so it is worked out once per item.

**The first graph** (`solverListWork`, JavaScript). An item was a text in a `Map`, and an object while it waited. Now it is about a dozen whole numbers that say the same as its key (`SolverItems`), and is an object only while a rule function looks at it. The steps of an item are gathered in flat lists.

**The items with levels** (`solverLevelWork`). The loop and the arithmetic of the notes (`solverNotes`: how the levels can lie, and what a removal, an add, a new cut or a Flux makes of them) are in the module as well, in `levels.rs` and `notes.rs`. No rule of the game is there. What the rules say is asked of the JavaScript, once for each case: how likely each level is for a kind, what can still come beside what is on the item, what a Flux makes of a level, what is left after a removal. `x ** n` is asked for too, because its last bit is the engine's own.

- The steps are written into the module's memory where the solving looks for them, so a large graph is never copied. What the module needs of the first graph is copied in, and that room is used again by the solving.
- The module hands over at the same items as the JavaScript, so Stop, the words and the limits of time and size work as before.
- The JavaScript stays: it is the reference, and it does the work where the module can't. A list with 2^20 notes or more, or 256 cuts, goes to it as well.

**The lower limit's graph in the module.** Its loop is in `limit.rs`, on the same notes. What holds for every note of an item (what is left after each removal, the steps that only the limit has, the levels that a wanted modifier can have) the JavaScript works out once and hands over. The steps of a choice stand in the order of their texts, so the module writes a chance as JavaScript does. The proof that comes after (`solverLimitWork`) stays in JavaScript, as before.

Checked by `tests/listing.test.cjs` (what the lists were in version 1.8.0-beta.11, and every step against the rule function for it) and `tests/solver-core.test.cjs` (every list with levels and every graph of the lower limit made both ways and compared entry by entry).

---

## 26. Size, what ends a search, and that no easier craft costs more

### 26.1 Size, measured

With prices for the Fluxes, as the page searches, on an M4 with 16 GB:

| Craft | Items | Time, memory |
|---|---|---|
| A Gold Ring with a Bloodforged and a desecration-only modifier, reveal chance typed | 50 thousand | 4 s, 0.4 GB |
| A Penumbra Ring, four prefixes that a bone may give | 158 thousand | 13 s, 0.9 GB |
| A Solar Amulet, five candidates | 228 thousand | 23 s, 1.6 GB |
| A Gold Amulet, five candidates and a wanted resistance | 1.02 million | 100 to 120 s, 4.9 GB |

No bench craft changed because of the bone: only two have a typed chance, and each wants a desecration-only modifier.

**Four ways to make the state smaller were looked at, and none is exact.** Junk tiers are one class already, and a junk resistance still blocks, is taken by a Flux and holds its Flux off. The three elements have equal weights on all 37 lines of resistances but other levels on 33, and other prices. Candidates of a bone differ in the rest of the model. The unrevealed sets are one bit per candidate already. So nothing was merged.

### 26.2 What ends a search

- **An amount of work, not the clock** (25.8): a search ends the same on every computer. A plan whose search used it up carries `spent`, is not called the cheapest, and the page says "gave up after a set amount of work, the same on every computer".
- **Used up with a bone: searched again without one.** At a very low reveal chance the search with a bone can end early with a plan that costs more than the one without a bone, though that is a plan for the same craft (seen on an amulet at a typed 1%: 371,435 against 359,561). So a search with a bone that ends `spent`, or has no plan by then, is followed by one without a bone, with an amount of work of its own, and the cheaper plan is the answer (`solvePlanWork`). If that is the one without: `boneDropped`, never the cheapest, no lower limit, and the page says that the bone was left out and why. It is not done where only a bone gives a wanted modifier. The other tools that can be left out (Forgemarks, runes, Essence of the Abyss, Fluxes) don't need it: the smallest search is made first, and its plan stays in hand.
- **The program's own memory** (`solverHeapShort`): where listing the items would fill the heap, the search is given up for a smaller one on the ladder (fewer Fluxes, fewer marks), and the plan says what was left out. A rung whose estimate is no smaller than one just given up for memory is not begun.

### 26.3 No easier craft costs more

A plan for a harder craft is a plan for the easier one at no more cost. So a higher number for the easier craft means that the search missed something. `tests/monotone.test.cjs` holds that for five ways to make a craft easier: a higher reveal chance, a lower price of a tool, one more tool with a price, one tier lower on a wanted modifier, one wanted modifier less where extras may stay. On made-up rings (with and without Omen of Whittling, with Fluxes and bones) and on crafts of the bench with real bases. Tolerance: 1e-9 where no search with levels is in play; one part in a thousand where it is, because that search goes by notes that hang on the plan it starts from. Measured: no rise at all in 148 such pairs.

Two traps the test knows: a tool whose price is taken away falls back on a built-in price where it has one (so only tools without one are taken away), and the careful reading of the reveal chance (13.7), where an easier goal can change what the typed number stands for.

A comparison that looked like a breach of it (the Solar Amulet dearer at 50% than at 30%) was two programs: a batch that loaded the engine from a tree that was being edited. Tables are made from a snapshot only.

### 26.4 Looked at and left out

- **Recombinators.** The client of 1.0.1 still has their texts and an "Omen of Recombination". Patch notes 0.5.0: "The Recombinator has been disabled. The Omen of Recombination has been removed." The notes and hotfix notes of 1.0.0 and 1.0.1 do not mention them again, and the price feed has no item of theirs. Confirmed by a player in the game, December 2026: the Recombinator is not in 1.0. So it is no step.
- **Hinekora's Lock.** "Allows an item to foresee the result of the next Currency item used on it. Modifying the item in any way removes the ability to foresee." A plan with it would choose by results that the search's "one step, its average" cannot express. Not a step, and on a list with that reason (`tests/currency-list.test.cjs`).
- **Omen of Catalysing Exaltation**: 23.6. It matters where the dear modifier is of a catalyst's kind, as "+3 to Level of all Spell Skills" on an amulet; the plan says that it is not counted.

---

## 27. The simplest of the plans that cost about the same

A player had a plan for a ring with six wanted modifiers of the highest tier, and it told them to throw away one base after another. Nobody crafts like that: where the price is close, the plan should take the simple way. Such a plan costs some 300,000 to 400,000 ex, and on an early item every choice is within 20 ex or so of every other. The cheapest plan takes the best of them all the same: 116 bases thrown away for one ring, and 690 where the Forgemark currencies have a price.

### 27.1 What is done

When the cheapest plan R is there, the craft is solved once more on the same graph with a price on trouble (`solverSimpleWork`, `SOLVER_SIMPLE`). The trouble T of a plan is, for one finished craft on average, its steps and 60 for every base that is bought again (a fresh one, or another item like the first): `solverTrouble`. A step takes a second or so, and buying another base about a minute. The new plan S is the best there is for cost + h T.

- **It finishes for certain.** It is a plan of the same solver on the same graph: only steps that stay among the items with a certain finish.
- **It is never more trouble.** S is the best for cost + h T, so cost(S) + h T(S) <= cost(R) + h T(R); and cost(S) >= cost(R), for R is the cheapest. So T(S) <= T(R).
- **What it costs more is bounded by what it saves.** From the same line: cost(S) - cost(R) <= h (T(R) - T(S)). h is a tenth of what R costs for each unit of its trouble. So 1% more is paid only where that saves 10% of the trouble or more.
- **It costs 5% more at most.** The bound above would let it cost up to 10% more. Where the first S is over the limit, a smaller h is tried: the one at which the best plan within the limit and the best one beyond it are equally good. The next solving gives a better plan between those two or says that there is none (each of them is a corner of the lower hull of all plans by trouble and cost). Four solvings at most.
- **Where the limit lies between two corners, a plan is put together from the two** (`solverMixWork`). At that h both are the best, so on every item that they come to the step of either is a best one, and every plan with some steps from the one and some from the other is as good as they are: it lies on the line between them. The items get the simpler plan's step, the most visited ones first, as long as the limit allows it. Eight more solvings at most, each from a plan that is nearly done. Without this a small change of the prices could turn "3.4% more, and 250 bases in place of 690" into "nothing to be had".
- **It never throws more bases away**, and it saves 5% of the bases or of the steps at least, and one of them; else R stays. (T alone does not promise the first: fewer steps could make up for a base.)
- **Its costs are true.** The trouble is only in the prices that the solving compares by (`opts.trouble`, `solverStepCosts`). Both cores have always kept two lists of prices, for a step that costs nothing counts for a billionth of an Exalted Orb while solving. So what comes out, from every item, is worked out at the real prices alone. Every list, count and check after it goes by S: steps, `toGo`, `expectedCounts`, the playing on full items, a pasted item, practice.

There is no change in the Rust sources. The JavaScript and the core come to the same plan to the last bit.

**With Omen of Whittling** it is the graph with the levels. The plan has to lead on whatever lies behind a note (`solverEnds`): steps that would not are left out and it is solved again, as for R, a few times at most. Its number is held against the rules on full items like that of R (`solverWeighWork`), and it has to keep to the limit by that number too.

**When it is not done:** the search was cut short, or its work or time is used up (what it has is not the cheapest plan then); the plan's other steps were let go to save memory (`solverSlim`); there is no room for one more solving. Then the cheapest plan is the answer, word for word as before (but for `steps[].over`, 27.2). `simple: false` gives that too. The work it takes comes out of what is left of the search's own amount (25.8), so the answer is the same on every computer.

### 27.2 What is said of it

`plan.simple` has both plans' costs, bases and steps. `provenCheapest` is false for a plan that costs more than one that was found. `least` stays: no plan costs less, so this one doesn't either. What stands between a plan and "cheapest" is still said of the cheapest one, `simple.cheapest`. A simple plan that costs the same is the cheapest as well and is called that. With Omen of Whittling both numbers are corrected where the check on full items says so, and now and then the simple plan is the cheaper one by them (bow-omen-8 of the bench: 6,511 ex in place of 6,755). Then it is the best plan found, like any other.

The page: "Simplest good plan for this craft", what the cheapest one costs less, how many bases and steps each takes, and the price of a base from which on this plan is the cheaper one. That price is exact for these two plans: each one's cost goes up with the price of a base by as many bases as it buys. (At that price another plan may be better than both.)

**Why the plan starts over** (`steps[].over`, `solverGoOnWork`). On every item that the plan gives up: the least that it would cost not to give it up but to work on it until it is an item that the plan goes on with, less what the plan says of the item. The equations are those of a plan, with other ends: the items that the plan goes on with cost what the plan says, the items that it gives up are the unknowns, starting over is no step. A place in between (an orb that still owes a modifier, a draw whose kind is open) is an unknown too. Taken at the plan's own number it would count on starting over where the draw is bad: on crafts with levels that made fixing look almost free. For the cheapest plan the difference is never below 0. For a simple one it can be: then going on costs less and is more work, and the card says so. The work for it is bounded (`SOLVER_FIX`): on crafts where junk leads to junk in large circles it can take as long as the search. Then the card says only that going on would cost more. On a card for an item with none of the wanted modifiers it says what fixing costs beside the price of a new one; for an item that has some, what going on costs more (to "fix" such an item would be read as to finish it).

### 27.3 Measured

217 crafts of the bench with the prices they were recorded with (`tests/bench`), the core, an M4 with 16 GB. On 66 of them the plan becomes another. On average it costs 1.4% more (on half of them 1.1% or less, on none more than 4.9%), throws 32% fewer bases away and takes 11% fewer steps (more steps on seven). One of the 66, bow-omen-8, came out 3.6% cheaper on full items. Half of the crafts that throw ten bases or more away are among them. On all others the plan is the cheapest one, word for word, and with `simple: false` it is that on all 217.

| Craft | Cost | Bases thrown away | Steps |
|---|---|---|---|
| The ring above, no price for the Forgemark currencies | about 380,000 ex, +3.7% | 116 -> 35 | 2,634 -> 2,751 |
| The same with prices for them | about 350,000 ex, +3.7% | 688 -> 207 | 7,635 -> 3,548 |
| general-1031, a helmet, with Omen of Whittling | 3,252 -> 3,360 ex, +3.3% | 74 -> 3.1 | 406 -> 120 |
| general-1042, a body armour | 726 -> 737 ex, +1.5% | 220 -> 54 | 647 -> 565 |
| general-1090, a helmet | 1,330 -> 1,381 ex, +3.9% | 118 -> 40 | 518 -> 285 |
| bow-omen-7, with the omen | 4,375 -> 4,423 ex, +1.1% | 193 -> 129 | 846 -> 591 |
| general-1171, gloves, with the omen | 32,777 -> 33,219 ex, +1.3% | 41 -> 15 | 1,256 -> 1,162 |
| general-1098, a Grasping Mail | 982 -> 1,030 ex, +4.9% | 35 -> 4.5 | 597 -> 736 |
| general-1175, an axe | 2,597 -> 2,624 ex, +1.0% | 18 -> 15 | 987 -> 705 |
| general-1184, a shield | 828 -> 867 ex, +4.8% | 69 -> 31 | 274 -> 145 |
| general-1030, a jewel | 243 -> 248 ex, +2.0% | 8.0 -> 2.4 | 109 -> 160 |

It takes longer. The 193 smaller crafts together take 114 s in place of 92. The large ones, nearly all of them with Omen of Whittling, take 40 to 85% more: 5 s become 9, 20 become 30, 29 become 41, and 56 become 92. The ring takes 45 s in place of 33 without prices for the Forgemarks, and 77 in place of 54 with them (in plain JavaScript about 150 in place of 100). One more solving is only a part of that, 7 and 12 s on the two rings. On crafts with Omen of Whittling the new plan is checked on full items as the first one was, which takes as long again; and what fixing an item costs takes 1 to 4 s on a large craft. The room goes up by 2% on the ring and by 20% at the most.

### 27.4 Why these sizes

The ring at other sizes. The rate says how much of the trouble 1% more has to save; a base counts for 60 steps unless it says so.

| Rate, limit | Without prices for the Forgemarks | With them |
|---|---|---|
| cheapest plan | 116 bases, 2,634 steps | 688 bases, 7,635 steps |
| 50% (2% in all, the size first thought of) | +0.03%: 112 bases, 2,610 steps | +0.02%: 680, 7,264 |
| 20% | +0.2%: 106, 2,603 | |
| 10%, a base counts for 30 | +0.4%: 100, 2,581 | +3.7%: 207, 3,500 |
| **10%, limit 5% (what is used)** | **+3.7%: 35, 2,751** | **+3.7%: 207, 3,548** |
| 10%, limit 3% (a mix) | +2.9%: 44, 3,074 | +3.0%: 294, 4,220 |
| 10%, limit 2% (a mix) | +2.0%: 63, 2,973 | |
| 5%, a base counts for 30 | +4.8%: 25, 2,492 | +5.0%: 138, 2,905 |

With 2% in all next to nothing changes: the early choices are close one by one, but there are thousands of them, and to go round them costs 3 to 4% in the end. That is still "about the same" for a price that nobody knows to 5%. So the limit is 5%, and what keeps a plan from paying that for nothing is the rate. (The mixes are given all the work that they want here. A search of the size of the second ring has less left, and comes only a part of the way.) On the crafts of the bench a base for 30, 60 or 100 steps makes next to no difference.

### 27.5 Where to push

- The weights (a step 1, a base 30, a tenth, 5%) are a judgement of what people find a nuisance, not a fact of the game. They are in one place, `SOLVER_SIMPLE`.
- Whether there is a simple plan near the cheapest one hangs on the prices. On the ring above it is there at both sets of prices. Without prices for the Forgemark currencies 113 of the 116 bases that the cheapest plan throws away could still be finished, and the simple plan saves 81 of them. With prices for them it is another craft: nearly all of the 688 are items that have the wrong modifier fractured, and nothing can mend those. There the simple plan comes to such items less often (207 times). With those two currencies at two thirds of the prices that saves little (0.2% more, 686 bases in place of 707, and the next plan costs 10% more), and at a third of them less still: there throwing bases away is really the cheaper way.
- Where a large search has let its steps go to save memory the cheapest plan stays, though a simple one would serve the player there most. To keep them would take the room that they were let go for.
- On the largest crafts one solving is half of the work that is left. Where the first plan is over the limit there, the work ends before a mix is found, and what was found by then is the answer.
- A simple plan is not monotone: that of an easier craft can cost more than that of a harder one, by up to the limit. The cheapest plans still hold to 26.3, and that is what `tests/monotone.test.cjs` compares. `sensitivity` and `compare` are about cheapest plans for the same reason.
- A price of a base that goes up as the cheap ones run out is not modelled. The line with the price from which on the plan is the cheaper one is all there is of it.

Tests: `tests/simple-plan.test.cjs` (700 random small graphs of which every plan is listed, in both cores; crafts in three markets, at limits that bind and that don't; the cheapest plan word for word where nothing changes; stopped, short of memory, of work and of time) and `tests/simple-plan-page.test.cjs` (every number and every sentence; what fixing costs is held against the equations on every item of a hundred plans).

## 28. One base only: a riskier plan, and the chance that it ruins the item

"I only have this one base" (`opts.oneBase`) gives a plan that is sure to finish on the one item there is. It has no step that could leave the item without a sure way on: no Fracturing Orb that can lock the wrong modifier, no Forgemark whose Reforge can bring one that has to go. So it pays to roll everything again and again, and that can cost ten or a hundred times as much. Players take such a risk every day, when they know it. So behind the sure plan the planner looks for the best one that can ruin the item, and asks.

### 28.1 The model

**W** is the set of items from which the sure plan is sure to finish (at a cost that the arithmetic can tell; where a goal is so hard that there is none, nothing is sure). On an item outside of W, and on none in W, the plan may give the item up. The solving takes that for buying the starting item again at a price L, what the item is worth to the player, and starts from it anew (`solverRiskWork`). So for the solving a craft is a run of tries. Each begins with the starting item and ends finished or given up.

- **The tries are copies of each other.** A plan has one step for each item, whatever happened before. After an item is given up the craft is where it began. So each try ends given up with the same chance g, whatever became of those before it, and what the tries cost are independent numbers with the same average c (without L).
- **g = N / (1 + N)**, with N the number of items that a finished craft gives up on average. The tries up to the first that finishes are throws of a coin: N = g / (1 - g).
- **c = (E - N L) / (1 + N)**, with E what the solving says that a finished craft costs. There are 1 + N tries on average, and whether there is a next one is known before it begins, so E = (1 + N) c + N L (Wald's equation).
- **What the plan goes by: E = c + g (L + E).** To be ruined costs the worth of the item and doing it all again. And of all plans this one has the least c + g F at F = L + E: a plan with c' and g' costs (c' + g' L) / (1 - g') >= E, and that is c' + g' (L + E) >= E. So it is the best plan for somebody to whom the finished item is worth F.
- **From any item on** the same: what the solving says of it is what a try still spends from there and F times the chance that it ends ruined.

The player has one item, so one try. g and c are what the page says, and L is in neither. It is never shown as money. g and c are not worked out from N and E: they come from the steps themselves (`solverOneTry`), with the two kinds of end as ends. The equations above then have to hold, and the tests hold both against them.

**What "ruined" says.** The plan gives the item up. Nothing is sure to finish it then. Where luck still could, the plan gives it up because trying on costs more, on average, than the item is worth and all of it again. So g is never less than the chance that the item is lost for good, and can be more. So it is looked at for every item that the plan gives up, also for those that it never comes to and that somebody can paste (`solverLuckWork`, `hope`): is there any way at all from there, by any step, to a finished item or to one of W? The words go by that: "this ruins your item for good", or "the plan gives your item up after this: nothing is sure to finish it then". How much of g is of items without any such way is `risk.hopeless`. On nearly all crafts measured (28.5) it is all of it: a wrong fractured modifier, which never goes. It is not where an item is worth next to nothing and no plan is sure: there the plan gives up junk, too. And among the items that the plan never comes to there can be many (54,000 of 56,000 on a wand).

**Ruining the item must never be what makes a step a good one.** An item in W can be so bad that going on with it costs more than L + E. The plan has to go on with it all the same. But then the solving would gain by any step that ruins it, and there is one: a Fracturing Orb on an item with nothing on it that is wanted. It would say "use a Fracturing Orb: 100% of the time this ruins your only base". At a low L it does. The way out is in the rule itself. The plan goes on with every item in W, whatever that costs. So to the player the item is worth at least as much as the worst of those costs more than a new one. L is raised until no item in W that the plan comes to is worse than one given up and still put at risk: first to a hundredth of E, for less than that changes next to nothing (the plan goes by L + E), and then doubled. Then every risk is one that the plan takes although the item may be ruined. (At L = 5 ex that was needed on 45 of 118 crafts, at the worth of 28.2 on 4. Another way was tried: to forbid such steps on the items where they pay. By the same count its plans are now a little cheaper and now twice as dear, what it forbids depends on the order in which it is found, and the plan is then the best one for no worth at all.) Items that the plan never comes to, but that somebody can paste, get no such step either: from there the steps of the sure plan are taken, until the item is one that the riskier plan comes to.

### 28.2 What the item is worth, and when the page asks

L says how careful the plan is: at a high one it takes only the good risks. Who ticks the box can type what the item is worth to them. Else:

- with a sure plan: a tenth of what that costs, 100 ex at least, and no less than a typed price of a new base. (That price is of a plain one. Who has it for sale has more than one base, so it is the least that this one is worth, and not what it is worth.) The sure plan's whole cost was the first thought. It is too careful: a ruined item then counts as the sure plan's cost and more, so no risk of a half or more is ever taken, and the one that players know, a Fracturing Orb that locks the right one of four modifiers, never comes up, however much it saves. Where no risk is worth a question at a tenth, a hundredth is tried (not below the 100 ex or that price): a tenth of a very dear craft can be far more than any base is worth.
- without one: the typed price of a new base, 100 ex at least. Where there is none the page asks.

The question comes where the riskier plan saves a quarter or more in the long run, with every ruined item counted at its worth, and saves as much on this one item as that is worth. Without a sure plan any risk is worth the question. The window says what both plans cost, what the riskier one costs when it works, the chance, where the risk is with the odds of one use, and **up to which worth it pays**: ((1 - g) S - c) / g, with S the sure plan's cost. At that worth a finished item costs the same either way. That number needs no guess of L, and it is what a player can judge.

### 28.3 How it is solved

On the graph of the sure plan: the risky steps were always in it, for the search has to list them to know what is not sure. Nothing is listed again. Giving up is one step more, the same for all items outside of W (`more`, as for the lower limits, section 21), and is taken away when the solving is done. The solving begins with the sure plan on W. Then three solvings with the steps given (what a try spends, how likely it ends ruined, and how likely an item outside of W is ruined before it is one of W again). In the last two the items that the steps never ruin are ends. Their chance is 0, and the passes over a large group go on until each value is exact as a part of itself, which 0 never is: on a helmet of 1.4 million items that took four minutes, for items that the plan never comes to. There is no change in the Rust sources, and both cores come to the same numbers to the last bit. All of it may take as much work as the search did, and 3 * 10^10 at least (half a minute in the core; most crafts take a fraction of a second). At a low worth a large craft needs a good part of that: the first plan ruins items on purpose, and it goes on from there.

A plan that goes by the levels of the modifiers is solved on the graph with the levels. It has to lead on whatever lies behind a note (`solverEnds`), and its cost is held against the rules on full items, as for any such plan. Where nothing is sure the largest search that has all of its steps is taken. Where a search has let its steps go to save memory there is no riskier plan.

The sure plan is on the page before any of this begins, word for word as without it. While somebody practises, the work stands still.

`plan.risk` is {chance, spend, won, safe, worth, typed, counted, all, even, hopeless, steps}. A step that can ruin the item has `risk` {now, later}. now: one use of it ruins the item so often. later: it does not, but the item is none of W any more after it, and so often it is ruined before it is again. That is a Forgemark: there is no way back from it but the Reforge, so the warning has to come before the mark.

### 28.4 On the page and in practice

Accepted or not, one plan is the plan: the cards, the shopping list, a pasted item, the copied steps, practice and a saved craft all go by it. Every card with a step that can ruin the item says so in red with its own odds. A pasted item and practice work them out for that very item, by the rules (`planRisk`). Practice asks before each such step, with the plan's steps and with the player's own, and nothing is used when the answer is no. It never buys anything: a ruined item is the end, and a new try begins with the first item.

For the riskier plan practice does not weigh a choice in money. A step can cost less and be the worse one. It says how likely the item ends ruined after it, and after the plan's own step.

### 28.5 Measured

The crafts of `tests/bench/crafts.cjs`, each without and with one base only, against `7089e32`: 210 of the 217. (The others are the largest. One of them, `general-1119`, needs more than 2 GB of memory for the sure plan for one base, and did before.)

**The sure plan is what it was.** On all 210 the plan is the same to the last number, without one base only and with it. Without it nothing is kept for a riskier plan, and the searches take as long as before (310 seconds for all of them, 309 before; with one base only 389 and 388).

**The riskier plan.** With one base only 88 are offered one. On the others no risk saves a quarter. It costs 3 to 47% of the sure plan, 15% on half of them or less. It ruins the item 10 to 90% of the time, 50% on half of them or less. The risk is a Fracturing Orb on 50, a Reforge on 24, and both on 14. On 11 the worth had to be raised so that ruining the item is no gain. Some of them:

| Craft | Begins as | Sure plan | Riskier plan | When it works | Ruined | Where | Pays below a worth of |
|---|---|---|---|---|---|---|---|
| Crossbow (`general-1190`) | a Rare item | 126,130 ex | 9,177 ex | 18,053 ex | 50% | Fracturing Orb | 107,777 ex |
| Warstaff (`general-1028`) | a Rare item | 107,807 ex | 36,123 ex | 46,050 ex | 22% | Fracturing Orb | 217,911 ex |
| One Hand Mace (`general-1183`) | a Rare item | 28,765 ex | 4,314 ex | 5,426 ex | 22% | Fracturing Orb | 83,388 ex |
| Helmet (`general-1172`) | a Rare item | 17,588 ex | 900 ex | 2,661 ex | 67% | Fracturing Orb | 7,443 ex |
| Boots (`general-1129`) | a Rare item | 11,536 ex | 5,395 ex | 6,978 ex | 24% | Fracturing Orb | 14,340 ex |
| Body Armour (`general-1016`) | a new base | 6,610 ex | 832 ex | 2,284 ex | 68% | Reforge | 1,942 ex |
| Gloves (`general-1173`) | a new base | 6,221 ex | 740 ex | 1,317 ex | 50% | Fracturing Orb | 4,772 ex |
| Boots (`general-1069`) | a Rare item | 2,849 ex | 239 ex | 270 ex | 52% | Reforge or Fracturing Orb | 2,178 ex |
| Body Armour (`general-1002`) | a Rare item | 2,516 ex | 172 ex | 324 ex | 50% | Fracturing Orb | 2,172 ex |
| Physical Staff (`general-1043`) | a Rare item | 1,721 ex | 314 ex | 411 ex | 25% | Fracturing Orb | 3,908 ex |
| Chaos Wand (`general-1004`) | a Rare item | 1,638 ex | 58.3 ex | 65.8 ex | 12% | Reforge | 11,523 ex |
| One Hand Mace (`general-1199`) | a Rare item | 237 ex | 14 ex | 17 ex | 21% | Reforge | 813 ex |

**Played out.** 34 of these plans were played out by the rules on full items, 4,000 tries each. The share of ruined items and the cost are off by what chance does: the mean square of the distance, in standard errors, is 1.11 and 1.23 (1 is what it should be), and the farthest is 2.4.

**Time.** All of it comes behind the sure plan, in the worker. Half of the crafts take 0.04 seconds or less, nine of ten 2.3 or less, and the longest 10 (`general-1073`: 2.0 million items, a search of 21 seconds). It is cut into pieces and stands still while somebody practices, so that a click need not wait for it: in the page, on a ring with four T1 modifiers (a search of 2.8 seconds), the first click on Practice was answered in 4 to 24 ms, 0 to 3 seconds after the sure plan.

### 28.6 Where to push

- A tenth, a hundredth, 100 ex and a quarter are judgements (`SOLVER_RISK`). The worth decides which risk is offered, and nobody but the player knows it. One plan is offered, the best for that worth, and not a list from careful to bold.
- "Nothing is sure" holds by the steps that the planner has. A search without Omen of Whittling can call an item ruined that the omen would save. The chance is too high then, not too low.
- That a Fracturing Orb locks each modifier that it can with the same chance, and what a Forgemark turns into, are assumptions of the planner (every plan that uses them says so). Here the chance rests on them, and not only the cost.
- The simplest of the plans that cost about the same (section 27) is not looked for. On 50 riskier plans it would have changed two, and hardly: they are short.
- A saved craft keeps the answer. Who loads somebody else's code is asked.
- Hinekora's Lock shows what the next currency will do. Before a Fracturing Orb on an item that can't be replaced it could be worth its price. The planner has no step for it (section 26).

Tests: `tests/one-base-risk.test.cjs` (2,000 random small graphs of which every plan is listed, in both cores, with the chance and the cost worked out a second time from the steps; whole crafts followed through the rules and played out) and `tests/one-base-page.test.cjs` (every sentence; the question once and never over something else; hundreds of crafts followed in practice to the end, against the chance and the cost).
