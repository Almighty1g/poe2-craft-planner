# Independent verification of PR #1 crafting fixes

**Verdict: PARTIAL — do not release v1.6.0 yet.**

Review date: 2026-12-03 (America/New_York).  
Reviewed combined implementation: [`57b349d87ebbb937b42e06ea0a49383d5d2188e1`](https://github.com/Almighty1g/poe2-craft-planner/commit/57b349d87ebbb937b42e06ea0a49383d5d2188e1).  
Original audit: [PR #1](https://github.com/Almighty1g/poe2-craft-planner/pull/1), v1.5.1 at `e60783805669023a5667919323e8e6a5527c863d`.  
Audit merged on main at `7bf850fc0ab5e7da4818f114aad669702bbcd2c5`; the follow-up report deliberately targets main independently of the implementation stack.

## Executive assessment

The changes are substantial and several original defects have been corrected. In particular, the new currency minimum levels, non-essence anchor handling, concrete essence mapping examples, ordinary desecrated target cap, Light instructions and Sanctification descriptions are improved. However, the combined planner continues to generate actions from assumed item states instead of modeling their actual transitions. It can destroy a just-acquired modifier, misclassify a desecrated keeper as safe, recommend repeated fractures, ignore a random Regal outcome, and provide a shopping list representing roughly half the cost shown in its own budget for a reproduced craft.

All 27 existing test bodies passed during independent replay. That result is evidence of regression coverage, not proof of end-to-end crafting legality. Seven prioritized remaining issue groups (R01–R07) and six additional observations are documented below.

## Reviewed stack

| PR | Scope | Pinned head |
| --- | --- | --- |
| [#2](https://github.com/Almighty1g/poe2-craft-planner/pull/2) | Essence data and all conflict groups | `c275d49bcfe1f5e41ebb99b2212c88ac17a1c7dc` |
| [#3](https://github.com/Almighty1g/poe2-craft-planner/pull/3) | Currency eligibility, anchors, cleanup and keeper loss | `83785e91839891d27844ab9fc1c9910dcf7d847f` |
| [#4](https://github.com/Almighty1g/poe2-craft-planner/pull/4) | Desecration and import | `3e8b43c8ae300ebf09da601da0563226def1f5ec` |
| [#5](https://github.com/Almighty1g/poe2-craft-planner/pull/5) | Costs, simulation and v1.6.0 | `57b349d87ebbb937b42e06ea0a49383d5d2188e1` |

All four were open and stacked when checked. The top commit is four commits ahead of the audit merge. This review concerns their **combined** behavior, not an assumption that any one intermediate branch is ready to ship.

## 1. Verification matrix against the original audit

| ID | Original issue | Status | Evidence / qualification |
| --- | --- | --- | --- |
| C01 | Perfect Exalted T1 guarantee and level eligibility | Fixed (core calculation) | Greater 35, Perfect 50, actual item-level filtering and excluded-type exception; remaining glossary wording should not promise deterministic tiers. |
| C02 | Directed Annulment keeper loss | Partial | Warnings and mean loss formula added; no stateful recovery, and desecrated keepers excluded. R01/R03/R04. |
| C03 | Non-essence anchor omitted | Fixed | Custom and Jewel lone-target tests now acquire the requested mod. |
| C04 | Incorrect essence output data | Fixed for original reproductions | T1 amulet life, Hysteria and Infinite examples pass. Not a certification of the entire upstream dataset. |
| C05 | Essence rarity and replacement | Partial | Upgrade vs replace and Crystallisation improved, but subsequent cleanup can destroy guaranteed output and crafted occupancy is absent. R01/A01. |
| C06 | Untracked starter modifiers and occupied slots | Partial | Initial cleanup introduced in new-item modes; Finish's Regal and conditional retention of successful starter rolls remain untracked. R06. |
| C07 | Invalid fracture prerequisites and repeat use | Partial | Custom/Perfect corrected; Finish can recommend and charge repeated fractures. R05. |
| C08 | Multiple desecrated targets | Fixed for ordinary non-corrupting crafting | UI blocks multiple final desecrated targets in Custom/Perfect/Jewel and keepers + targets in Finish. This is not a claim that special corrupting Putrefaction outcomes cannot have multiple desecrated affixes. |
| C09 | Dropped conflict groups | Partial | Data schema preserves all groups and original Dex/Str+Dex pair now conflicts; replacement validation and target exemption in roll helper remain wrong. A02/A03. |
| C10 | Incorrect faction and omen applicability | Partial | Original faction and weapon/jewellery applicability fixed; directional Necromancy, tier/side eligibility and retry strategy absent. R07. |
| C11 | Item import roles and duplicate matches | Partial | Keep roles, cleared selections and ambiguity warning improved; item level and unresolved tiers remain inaccurate. A04. |
| C12 | Inconsistent budgets and simulation | Partial | Budget/model analytical mean now agrees; ledger omits keeper-recovery currencies and several actions. R02/R03/R07. |
| S-A | Omen of Light needs Annulment | Fixed (instruction) | Correct action pair described; actual retry cost still absent. R07. |
| S-B | Sanctification multiplies current values | Fixed (instruction) | New wording matches patch 0.5. |
| S-C | Required desecration after finishing | Partial | Ordered step now precedes finishing, but depends on a separate reference block omitted by Copy steps and lacks a real outcome model. R07. |

**Count:** six fixed within the audited scope, nine partial. Fixed is scoped to the original reported behavior, not blanket game-mechanics certification.

## 2. Release-blocking findings

### R01 — Newly acquired essence modifiers can be destroyed by subsequent cleanup (P0)

**Affected:** PR #3, Finish My Item. **Code:** [renderer/index.html L1249–1286](https://github.com/Almighty1g/poe2-craft-planner/blob/57b349d87ebbb937b42e06ea0a49383d5d2188e1/renderer/index.html#L1249-L1286).

Reproduced on base `39` (STR Boots), item level 82, no existing keepers:

| Mod ID | Tier index (zero based) | Role |
| --- | ---: | --- |
| 5042 (maximum Life) | 0 | junk |
| 5080 (flat Armour) | 0 | junk |
| 5318 (30% Movement Speed) | 1 | add |

The planner uses Sinistral Crystallisation and Essence of Hysteria to replace one random junk prefix with the guaranteed movement speed prefix. It then generates a step called **Remove junk: +160–190 to Armour** and describes a clean removal with no keeper on that side.

In reality the essence can replace either junk modifier. The remaining two prefixes are movement speed and whichever junk survived. With equal eligible random removal, the next Sinistral Annul has a 50% chance of removing the movement speed target. Even the remaining junk's identity is assumed incorrectly in one outcome. No branch reacquires the lost target.

Root cause: `swapped=junk.find(...)` chooses a particular junk record despite random replacement, and the cleanup loop consults the original `keepers` rather than the state after the essence. The cost model reports a fixed spend of 1,355 ex and no stochastic targets for this reproduction.

**Required correction:** Enumerate replacement outcomes and update the actual item immediately. Re-evaluate subsequent cleanup using that state, distinguish removed/replaced/kept affixes, and do not describe removal as safe when the new target is eligible. Either order safe cleanup before the essence or give explicit loss/recovery branches. The target must be present in every success state.

### R02 — Shopping quantities still disagree with the model by nearly half its budget (P0)

**Affected:** PR #5. **Code:** [renderer/index.html L303–342](https://github.com/Almighty1g/poe2-craft-planner/blob/57b349d87ebbb937b42e06ea0a49383d5d2188e1/renderer/index.html#L303-L342), [renderer/index.html L376–402](https://github.com/Almighty1g/poe2-craft-planner/blob/57b349d87ebbb937b42e06ea0a49383d5d2188e1/renderer/index.html#L376-L402), [renderer/index.html L962–984](https://github.com/Almighty1g/poe2-craft-planner/blob/57b349d87ebbb937b42e06ea0a49383d5d2188e1/renderer/index.html#L962-L984).

This is the same essence-anchored Custom Amulet used in Claude's PR #5: base `2`, level 82, prefixes Life `5042` tier index 3 and Armour `5724` tier index 2; suffix Dexterity `5034` tier index 1. No live prices loaded.

| Metric | Observed (ex) |
| --- | ---: |
| Rendered plan budget | 20,872 |
| Analytical mean of simulator inputs | 20,871.730625 |
| Shopping quantities independently priced at the same fallback prices | 10,700.40 |
| Difference | 10,171.330625 |
| Difference as proportion of analytical mean | 48.73% |

The actual shopping tally was:

```json
{
  "orb:transmute": 1, "orb:annul": 42,
  "ess:Essence of the Body": 1, "orb:gexalt": 38,
  "omen:sin_exalt": 11, "omen:sin_annul": 15,
  "omen:dex_exalt": 27, "omen:dex_annul": 26,
  "orb:divine": 3
}
```

Simulator fixed cost: 1,351.4 ex. Its gamble inputs were:

| p | tryCost | missCost |
| ---: | ---: | ---: |
| 0.08849557522123894 | 6.5 | 1304.51875 |
| 0.03666361136571952 | 6.5 | 222 |

Mean = fixed + sum(tryCost/p + missCost*(1/p - 1)). Shopping cost = sum(ceil(quantity) * the corresponding unit price). These are internal fallback-price calculations, not market prices or an estimate of a real successful craft. The discrepancy is too large to attribute to rounding.

`methodOptions` adds a monetary expectation for lost keepers. `tallyAdd` does not add the currency consumed in reacquiring those keepers; it only tallies the primary Exalt, addition omen, Annul and removal omen. The shopping renderer also uses live prices only, drops missing prices from its total, and rounds each quantity, whereas the budget uses fallback prices and unrounded expected costs. The statement that all three views use the same quantities is therefore false.

**Required correction:** Every outcome and recovery action must emit its currency consumption by identity. Derive expected counts and cost from the same ledger, separately display rounded quantities to stock, and report unavailable prices consistently. Test independently pricing the expected ledger under identical price snapshots, both fallback and live/mock-live. No scalar "recovery fee" with missing currency quantities.

### R03 — Keeper-loss simulator is still not a complete craft simulator (P0)

**Affected:** PR #3 and #5. **Code:** [renderer/index.html L930–975](https://github.com/Almighty1g/poe2-craft-planner/blob/57b349d87ebbb937b42e06ea0a49383d5d2188e1/renderer/index.html#L930-L975), [renderer/index.html L340–374](https://github.com/Almighty1g/poe2-craft-planner/blob/57b349d87ebbb937b42e06ea0a49383d5d2188e1/renderer/index.html#L340-L374).

For k unfractured eligible keepers and one unwanted mod, the formulas E[annuls]=(k+2)/2 and E[keepers lost]=k/2 are reasonable for sequential uniform removal until the unwanted mod is gone. The first-removal probability warning is a real improvement.

However, after clearing that unwanted mod, recovery is itself stochastic. Re-adding one keeper may miss, removal of that miss may take another keeper, and the eligible roll pool changes as each affix is lost or reacquired. The prior average re-add charge is not a model of these paths. Even an exact expected recovery charge would not reproduce the distribution of recovery cost.

`planAdds` stores a static current list and appends the desired mod, with no transitions for the failure states; `runSim` samples independent geometric attempt counts and applies constant missCost. The resulting median, p90 and p99 cannot be certified as full-craft percentiles. The original test only checks that cost increases and the simple expected removal count formula is used.

**Required correction:** Simulate legal currency outcomes against the current item, recompute pools after every change, include recovery/restarts (and explicit abort/limit policies), and count a trial as completed only when the actual item meets the goal. Report completion probability and failed/censored trials separately. Validate small state spaces against exact analytical results and test seeded repeated keeper-loss paths, not just monotonic mean cost.

### R04 — Desecrated keepers are incorrectly excluded from removal risk (P0)

**Affected:** PR #3. **Code:** [renderer/index.html L962–1003](https://github.com/Almighty1g/poe2-craft-planner/blob/57b349d87ebbb937b42e06ea0a49383d5d2188e1/renderer/index.html#L962-L1003).

Reproduction: Finish Amulet (`2`), level 82; keep desecrated Armour-from-equipped-body-armour prefix `5862` T1, add ordinary Armour prefix `5724` T1.

Actual output: **No keeper on the prefix side yet, so the Annulment can only remove the wrong mod.** The resulting gamble uses p=0.026385224274406333, tryCost=6.5 and missCost=222 as if there were no keeper.

`planAdds` filters same-side keepers with `!p.des && !p.fractured`. Being desecrated does not itself confer fracture protection. Directional Annulment targets a side, not the newest normal modifier. Losing a desecrated keeper also cannot be repaired by ordinary Exalted Orbs; it needs the appropriate desecration sequence.

**Required correction:** Derive removal eligibility from actual protection and currency rules; count eligible desecrated keepers, never promise safety incorrectly, and model their distinct recovery route. If a rule is unverified, fail closed rather than assume protection.

### R05 — Finish still suggests and charges repeated Fracturing Orbs (P0)

**Affected:** PR #3. **Code:** [renderer/index.html L1268–1283](https://github.com/Almighty1g/poe2-craft-planner/blob/57b349d87ebbb937b42e06ea0a49383d5d2188e1/renderer/index.html#L1268-L1283).

Reproduction: Finish Amulet (`2`), level 82; keep life `5042` T1, remove Armour `5724` T1 and Evasion `5725` T1; no new targets.

Both junk-removal steps suggest adding enough affixes to fracture a keeper first, or using Whittling if the junk is lower. Shopping tally:

```json
{"orb:annul":2,"omen:sin_annul":2,"orb:fracture":2,"orb:divine":3}
```

This is not two necessarily executed fractures; it is two recommended/charged fracture alternatives without tracking the first outcome or legality. A Rare must have at least four eligible modifiers, the orb picks randomly, and it cannot be repeatedly applied to an already-fractured item. The suggested fourth affix and its cost/cleanup are absent. Whittling depends on actual lowest modifier level, not a comparison of tier labels, and Chaos replaces the removed modifier rather than simply clearing a slot.

The Custom/Perfect test checks for one optional fracture but never tests Finish. The budget note says optional fractures are excluded while this branch charges two.

**Required correction:** Track the fractured affix and the item's fracture status across all modes, validate prerequisites, enumerate the randomly selected fracture outcome, and account for any setup and replacement action. Do not label an unprotected keeper as protected. If no safe cleanup strategy exists, present risk or stop.

### R06 — Finish's random Regal affix is not represented (P0)

**Affected:** PR #3. **Code:** [renderer/index.html L1216–1247](https://github.com/Almighty1g/poe2-craft-planner/blob/57b349d87ebbb937b42e06ea0a49383d5d2188e1/renderer/index.html#L1216-L1247), [renderer/index.html L1285–1293](https://github.com/Almighty1g/poe2-craft-planner/blob/57b349d87ebbb937b42e06ea0a49383d5d2188e1/renderer/index.html#L1285-L1293); related starter handling [renderer/index.html L1012–1019](https://github.com/Almighty1g/poe2-craft-planner/blob/57b349d87ebbb937b42e06ea0a49383d5d2188e1/renderer/index.html#L1012-L1019), [renderer/index.html L1057–1078](https://github.com/Almighty1g/poe2-craft-planner/blob/57b349d87ebbb937b42e06ea0a49383d5d2188e1/renderer/index.html#L1057-L1078).

Reproduction: Magic Amulet with one life prefix `5042` T1; request Armour `5724` T1 and Evasion `5725` T1. Level 82.

Generated sequence: make Rare if still Magic, add Armour, add Evasion. If the Regal adds an unwanted prefix, the last addition would require four prefixes. The new random affix is absent from `present` and no cleanup/replan occurs. The conditional Regal is not charged in the tally. If the item was already Rare, the Regal is unnecessary; the planner cannot distinguish these initial states.

The new-item builders clear random starters but also tell the user to retain a starter that already meets a desired target and skip a later step. In that branch the computed probability/cost/pool for the other steps is not recalculated; same-side cleanup can also endanger a retained starter.

**Required correction:** Track actual rarity, slots and random outcomes; after Regal/Transmutation/Essence, identify the actual affixes and replan or branch. Do not charge an action that is not taken, omit one that is taken, or add a target twice.

### R07 — Desecration is still a fixed-price instruction stub, not an acquisition strategy (P0)

**Affected:** PRs #4 and #5. **Code:** [renderer/index.html L647–686](https://github.com/Almighty1g/poe2-craft-planner/blob/57b349d87ebbb937b42e06ea0a49383d5d2188e1/renderer/index.html#L647-L686), [renderer/index.html L768–783](https://github.com/Almighty1g/poe2-craft-planner/blob/57b349d87ebbb937b42e06ea0a49383d5d2188e1/renderer/index.html#L768-L783), [renderer/index.html L1111–1136](https://github.com/Almighty1g/poe2-craft-planner/blob/57b349d87ebbb937b42e06ea0a49383d5d2188e1/renderer/index.html#L1111-L1136), [renderer/index.html L1383–1423](https://github.com/Almighty1g/poe2-craft-planner/blob/57b349d87ebbb937b42e06ea0a49383d5d2188e1/renderer/index.html#L1383-L1423).

The selected target's faction and weapon/jewellery applicability now agree. Required desecration also occurs before finalizing operations in generated step order. Credit these improvements.

Remaining defects:

- Side selection: if both affix sides have free slots, no targeted Necromancy omen is offered. The Sinistral/Dextral Necromancy tooltips specify prefix-only/suffix-only desecration. The model needs to ensure the correct side or represent wrong-side results and recovery; do not assume incompatible omens can be combined without verifying applicability.
- Eligibility: `tooHigh` explicitly excludes desecrated targets. At selected level 50, Amulet target `5862` (bundled tier ilvl 65) is not rejected by the target-level filter. The generated desecrated-only recipe itself requires ilvl 65+, contradicting the selected input. The test calls the builder directly and the UI bypass is visible in code. Validate actual bone and target eligibility, rather than treating 65 as a universal rule for every bone.
- Cost: `spendDesecration` charges one Preserved bone, two Abyssal Echoes and optionally one faction omen, regardless of target/reveal probability. For the above des-only fixture its fallback budget is 6 ex and its simulator has zero stochastic steps. No expected wrong reveals, retry bones, Light or Annulments are included. This is not expected spend to obtain the exact target.
- Timing: Abyssal Echoes must be active for reveal to make a single reroll available. The prose suggests it after all three options appear; the shopping model charges two without explaining the sequence.
- Completion: the numbered plan refers the player to an appended reference for essential actions; `planToText` copies only step headings/paragraphs, stats and shopping items, not the desecration reference. Exporting the plan loses essential instructions.
- A displayed ordinary target count can omit the desecrated affix, and the planner should verify that every required modifier is present before finishing or corrupting.

**Required correction:** Make bone application, side/faction eligibility, reveal choices, Echoes, acceptance, Light+Annul removal and retry first-class actions. Account for all currency and resulting state. Do not claim an exact probability or completion price if reveal weights or the sampling rules are unknown; expose a bounded/explicitly unpriced or conditional strategy instead. Include all required steps in copy/export.

## 3. Additional findings

### A01 — No crafted-modifier occupancy (high)

[renderer/index.html L596–613](https://github.com/Almighty1g/poe2-craft-planner/blob/57b349d87ebbb937b42e06ea0a49383d5d2188e1/renderer/index.html#L596-L613), [renderer/index.html L654–670](https://github.com/Almighty1g/poe2-craft-planner/blob/57b349d87ebbb937b42e06ea0a49383d5d2188e1/renderer/index.html#L654-L670), [renderer/index.html L1249–1265](https://github.com/Almighty1g/poe2-craft-planner/blob/57b349d87ebbb937b42e06ea0a49383d5d2188e1/renderer/index.html#L1249-L1265). GGG's 0.5 Item Changes specify one crafted modifier at a time, separate from the desecrated limit. The flattened affix model has no crafted marker, import cannot capture it, and Finish's Rare-essence eligibility never checks an existing crafted mod. Skipping Alloys in the data importer is not sufficient: players can start with one already on the item. Identify crafted source and occupancy, and block/branch when a replacement would violate the cap or destroy a keeper.

### A02 — Conflict validation conflates starting and desired states (medium)

[renderer/index.html L505–524](https://github.com/Almighty1g/poe2-craft-planner/blob/57b349d87ebbb937b42e06ea0a49383d5d2188e1/renderer/index.html#L505-L524), [renderer/index.html L654–665](https://github.com/Almighty1g/poe2-craft-planner/blob/57b349d87ebbb937b42e06ea0a49383d5d2188e1/renderer/index.html#L654-L665). The UI disables rows against every selected role and checks `findConflict([...keepers,...junk,...targets])` as one state. A junk modifier and a conflicting future target may be perfectly valid if the junk is removed before the addition. Validate the starting item (keepers+junk) and goal (keepers+targets) separately and enforce legality at each transition. This is why C09 is partial even though group arrays were repaired.

### A03 — Roll helper exempts target from duplicate and group eligibility (medium)

[renderer/index.html L917–928](https://github.com/Almighty1g/poe2-craft-planner/blob/57b349d87ebbb937b42e06ea0a49383d5d2188e1/renderer/index.html#L917-L928). Present mods with the target ID are ignored in the skip set, and the target is exempt from the group intersection check. Independent direct execution of `addOdds(amulet, lifeT1, [lifeT1], "exalt", 82)` returned **0.013850415512465374**, even though the same modifier is already present. Existing UI checks mask some cases, but the probability helper is not safe to use as a state transition. Return zero for an illegal addition; evaluating a hypothetical re-add must explicitly remove that modifier from the hypothetical state first.

### A04 — Item import ignores actual item level and retains stale tiers (medium)

[renderer/index.html L527–572](https://github.com/Almighty1g/poe2-craft-planner/blob/57b349d87ebbb937b42e06ea0a49383d5d2188e1/renderer/index.html#L527-L572). Executed the original import function with a minimal DOM fixture. A paste containing `Item Level: 50`, life +135, Dexterity +32, fire resistance +42%, and ambiguous 18% increased Rarity returned three keepers and one ambiguity warning as intended, but the item-level field remained at its starting value 82. The test fixture used illustrative stat lines to exercise parsing, not a claim that all can naturally occur on a level-50 item. A second paste `+999 to maximum Life` (deliberately invalid to test resolution) with a previous tier index 3 returned one keeper and silently retained tier index 3. The parser clears picks/roles, not tier values, and only assigns a tier if bestTierFor finds one.

Import the actual item level and rarity, preserve known fractured/crafted/desecrated state where the text supports it, resolve ambiguous lines and tiers or require confirmation. Do not silently plan around incomplete occupancy or an assumed tier. Test repeated imports, hybrid/multiline modifiers, implicit vs explicit lines, and unmatched values.

### A05 — Legacy Homogenising Exaltation recommendation (medium)

[renderer/index.html L992–1003](https://github.com/Almighty1g/poe2-craft-planner/blob/57b349d87ebbb937b42e06ea0a49383d5d2188e1/renderer/index.html#L992-L1003), [renderer/index.html L1097–1101](https://github.com/Almighty1g/poe2-craft-planner/blob/57b349d87ebbb937b42e06ea0a49383d5d2188e1/renderer/index.html#L1097-L1101). The add instructions and legend advertise a same-tag omen without marking it legacy or including its effect/price in the reported odds and ledger. The 0.4 patch history states this omen stopped dropping while existing copies remain functional. This is particularly relevant for league versus Standard. Gate legacy currency on actual availability and model the corresponding conditional pool and price, or remove the recommendation from costed strategies. The reference heading at line 484 also still suggests minimum-level currency gives deterministic tiers; align it with the corrected calculations.

### A06 — Jewel fifth-mod completion cost remains unmodeled (medium)

[renderer/index.html L1346–1369](https://github.com/Almighty1g/poe2-craft-planner/blob/57b349d87ebbb937b42e06ea0a49383d5d2188e1/renderer/index.html#L1346-L1369). The displayed budget now explicitly describes one Vaal attempt (an improvement), but the strategy suggests making a stack of 4-mod jewels and corrupting them until a clean fifth modifier appears. The simulator counts only one Vaal and treats the base craft as complete regardless of corruption result; it does not model the cost of replacement jewels, success probability, or destructive outcomes. Separate the uncorrupted goal from a five-mod corruption goal. If probabilities are unknown, label the one-attempt figure, do not represent it as cost to obtain the five-mod result, and make Vaal explicitly optional.

## 4. Reproduction and validation evidence

Independent review executed the original renderer function bodies with the checked-in data at the pinned commit, using an isolated JavaScript evaluator with equivalent synchronous assertions for the existing test bodies. The four test files contained **27 tests; 27 passed, 0 failed**. This was not a native invocation of npm test, Electron UI execution, or a live in-game test. Claude separately reports npm test 27/27 and browser checks in PR #5; those are author-reported, not independently rerun in their environment.

The exact data blob was `97296629666a29eae7b83445187dc9ba84c4af33`; the renderer blob was `c192a34ddd6b03a6d4c3f1cac8a8af7553ceb78d`. Source links in this report are pinned to the combined head. The original audit's diagnostic is tied to the old renderer and should not be treated as the regression suite for the rewritten engine.

To independently run the existing suite and inspect the most important reproduced scenarios in a separate checkout/worktree of the reviewed commit:

```bash
git worktree add --detach ../poe2-v160-review 57b349d87ebbb937b42e06ea0a49383d5d2188e1
cd ../poe2-v160-review
npm test
```

The following is a compact reproduction recipe using the committed test harness; it is supplied for repeatability, not a claim that this exact Node snippet was run during the review. The underlying calls and outputs were independently executed as described above.

```js
const P = require('./tests/harness.cjs').load();
const A = P.BASES['2'], B = P.BASES['39'];
const m = (base, id, tier = 0, role) =>
  ({...P.mod(base, id, tier), ...(role ? {role} : {})});
const inspect = (name, html) =>
  console.log(name, P.text(html), JSON.stringify(P.state()));

inspect('R01', P.buildFinishPlan(B, [],
  [m('39','5042',0,'junk'),m('39','5080',0,'junk')],
  [m('39','5318',1)], 82));

inspect('R02', P.buildPlan(A,
  [m('2','5042',3),m('2','5724',2)],
  [m('2','5034',1)], 82));
const {craftTally,simModel} = P.state();
const mean = simModel.fixed + simModel.mods.reduce((sum,x) =>
  sum + x.tryCost/x.p + x.missCost*(1/x.p - 1),0);
const fallback = {
  'orb:transmute':0.4,'orb:annul':220,'ess:Essence of the Body':6,
  'orb:gexalt':4.5,'omen:sin_exalt':2,'omen:sin_annul':2,
  'omen:dex_exalt':2,'omen:dex_annul':2,'orb:divine':375
};
const shopping = Object.entries(craftTally).reduce((sum,[k,q]) =>
  sum + Math.ceil(q)*fallback[k],0);
console.log({mean, shopping, difference:mean-shopping});

inspect('R04', P.buildFinishPlan(A,[m('2','5862',0,'keep')],[],
  [m('2','5724')],82));

inspect('R05', P.buildFinishPlan(A,[m('2','5042',0,'keep')],
  [m('2','5724',0,'junk'),m('2','5725',0,'junk')],[],82));

inspect('R06', P.buildFinishPlan(A,[m('2','5042',0,'keep')],[],
  [m('2','5724'),m('2','5725')],82));

inspect('R07', P.buildPlan(A,[m('2','5862')],[],50));
```

R03, A01/A02 and parts of R07 are source-level findings. A03 and A04 were additionally executed via direct function exposure / minimal DOM fixture. Do not confuse generated-instruction reproductions with real currency spending or live verification of every game rule.

## 5. Regression coverage gaps and release acceptance criteria

| Current test | Missing outcome-based requirement |
| --- | --- |
| One fracture recommendation in Custom/Perfect | Enforce legal fracture use and track random outcome in **all** modes, including Finish and already-fractured input. |
| More expensive misses with keepers | Lose multiple keepers, recover recursively, handle an additional loss during recovery, and verify completion/failure. |
| Budget equals simulator mean | Independently price the exact per-currency ledger and verify shopping counts, round-up policy and omitted optional actions. |
| Essence swap mentions Crystallisation | Exercise both random junk removal outcomes and verify a subsequent cleanup cannot silently destroy the acquired target. |
| Desecrated heading precedes Vaal | Exercise both-side-open, wrong-side and wrong-faction outcomes, low-ilvl rejection, failed reveal, reroll/Light retry and exported steps. |
| Correct essence tier for original examples | Reject or safely handle an already occupied crafted slot, plus validate exact output versus target and rarity. |
| Original two conflict groups conflict | Reject illegal simultaneous adds but allow a valid removal-then-add replacement. |
| Paste assigns keep role and reports ambiguity | Actual ilvl/rarity, stale tier and unresolved occupancy, existing fracture/crafted/desecrated status. |

### Proposed implementation order (not a request for a cosmetic wording patch)

1. **P0 — Explicit item state:** base/class, actual item level and rarity, each present affix with tier/value/group and provenance, prefix/suffix occupancy, crafted/desecrated counts, fracture protection, unrevealed modifiers, corruption/sanctification status. Represent unknown state and require clarification before giving guarantees.
2. **P0 — Legal currency transitions:** model each currency and omen prerequisite, outcome, probability where known, currency use and the resulting state. Every action must either be legal or rejected before generation.
3. **P0 — Stateful stochastic execution:** resolve random starter rolls, removal, exact essence results, recursive recovery and failure/restart policies. Count success only when all required modifiers are simultaneously present at the requested tiers; preserve any required existing keeper or explicitly report its loss/recovery. No successful terminal state with capacity or conflict violations.
4. **P1 — Single currency ledger:** use the same per-action quantities and price snapshot for analytic budget, expected shopping quantities, simulation distribution and displayed assumptions. Separate optional and unknown/unpriced steps.
5. **P1 — Complete desecration and import:** side/class/level eligibility, exact reveal/redo actions, existing state parsing and unresolved input. Ensure Copy steps exports everything necessary.
6. **P1 — Outcome-based regression and CI:** retain the 27 existing regressions, add the fixtures above as state invariants and seeded transition tests, include known analytic small examples and end-to-end representative crafts, and run on the actual build before release.

**Release gate:** review each previously failing scenario at the final implementation SHA. A recipe cannot claim guaranteed success or a full-craft percentile if legal transitions, necessary inputs, probabilities or recovery are missing. An explicitly unsupported strategy is preferable to a confidently invalid recipe.

## 6. Source references

- [Original audit report](https://github.com/Almighty1g/poe2-craft-planner/blob/7bf850fc0ab5e7da4818f114aad669702bbcd2c5/docs/crafting-logic-review-2026-12-03.md) and [PR #1](https://github.com/Almighty1g/poe2-craft-planner/pull/1).
- [GGG 0.5 patch notes — Item Changes](https://www.pathofexile.com/forum/view-thread/3932540): ordinary crafted/desecrated limits, value multiplication during Sanctification and changes to corruption.
- [PoE2DB currency descriptions](https://poe2db.tw/us/Currency): Regal adds an affix, Exalt minimum modifier levels and fracture constraints.
- [PoE2DB crafting overview](https://poe2db.tw/us/Crafting) and [omen descriptions](https://poe2db.tw/us/Omen): essence rarity/replacement, directional Annulment, Crystallisation, Necromancy, Echoes, Light and faction applicability.
- [PoE2DB desecrated modifiers](https://poe2db.tw/us/Desecrated_Modifiers): bone and omen rules. Special corrupting Putrefaction is outside the ordinary one-desecrated-target strategies reviewed.
- [PoE2DB 0.4 patch history](https://poe2db.tw/us/Version_0.4.0): Homogenising Exaltation/Coronation stopped dropping; existing copies remain functional.

Mechanics are cited for the targeted patch, not inferred from the current UI wording. Check actual item tooltips before spending currency; mutable community databases are not a complete independent game implementation.

## Final recommendation

The data improvements in PR #2 are a useful foundation; the original anchor and minimum-level issues are materially improved. Withhold release approval for the combined PR #2–#5 stack until the release-blocking state and accounting defects are corrected. This documentation PR does not merge any of the implementation PRs, change production code, or certify a live Windows build.
