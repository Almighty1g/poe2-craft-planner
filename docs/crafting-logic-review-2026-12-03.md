# Crafting logic review

Review date: **2026-12-03 (America/New_York)**  
Reviewed version: **1.5.1**, targeting PoE 2 patch **0.5.x**  
Reviewed commit: [`e60783805669023a5667919323e8e6a5527c863d`](https://github.com/Almighty1g/poe2-craft-planner/commit/e60783805669023a5667919323e8e6a5527c863d)

> **Follow-up status:** PRs #2–#5 implemented the first fixes, but verification in PR #6 and review of PR #7 found remaining state, recipe and estimate defects. The [shared-policy follow-up](crafting-policy-fixes.md) in PR #7 records their implementation, regression coverage and remaining modelling limits. This report and its diagnostic script describe the original pinned commit; they are not a release certification.

## Assessment and scope

The current planner can produce recipes that omit a requested modifier, violate currency prerequisites or item capacity, and lose a keeper without representing that outcome. Its Perfect Craft guarantees and completion budgets should not be treated as reliable until the currency rules and item-state model are corrected.

This review covers the Custom Craft, Perfect Craft, Finish My Item, and Jewel generators; modifier and essence data conversion; item-text import; probability calculation; shopping quantities; and cost simulation. All code links below are pinned to the reviewed commit. `main` still pointed to that commit when this report was prepared.

The actual renderer functions were executed against the checked-in `renderer/data.js`. Generated instructions, selected roles, currency tallies, and simulation inputs were inspected. Relevant mechanics were compared with GGG's 0.5.0 patch notes and reproduced game item descriptions. This was not a live in-game craft or a full Windows/Electron UI test.

This PR adds review documentation and a read-only diagnostic script. It does not implement the proposed fixes or certify a replacement crafting strategy.

### Findings

| ID | Priority | Finding |
| --- | --- | --- |
| C01 | P1 | Perfect currencies are modeled as universal T1 guarantees; level eligibility is incomplete |
| C02 | P1 | Directed Annulment retries omit the possibility of destroying existing keepers |
| C03 | P1 | A non-essence anchor is assumed present and skipped during acquisition |
| C04 | P1 | Essence mappings lose actual output tiers and alternative outcomes |
| C05 | P1 | Perfect/corrupted essence actions use incorrect rarity and replacement semantics |
| C06 | P1 | Starter affixes are ignored, allowing additions beyond available slots |
| C07 | P1 | Optional fracture instructions violate minimum-count and repeat-use constraints |
| C08 | P1 | Multiple desecrated targets are accepted as one achievable final item |
| C09 | P1 | Truncating conflict-group arrays permits incompatible target combinations |
| C10 | P2 | Desecration instructions can choose the wrong faction or unsupported omen |
| C11 | P2 | Item import misclassifies existing affixes and duplicates ambiguous matches |
| C12 | P2 | Summary, shopping, and simulation costs use inconsistent models |

P1 denotes a defect that can invalidate a recipe or leave valuable modifiers exposed without the required outcome handling. P2 denotes an additional targeting, input, or accounting defect. The supplemental observations below are not included in this count.

## C01 — Perfect currencies are not universal T1 guarantees

**Code:** [method options and pools, lines 831–851][c01-pool]; [Perfect Craft odds and instructions, lines 1003–1049][c01-perfect].

`methodOptions()` computes Perfect Exalted probability using only `tiers[0]` from each modifier family. `buildPerfectPlan()` repeats that model and explicitly promises a top-tier modifier on every addition. Greater Exalted uses `poolW(45)`.

The reproduced game currency descriptions specify the following minimum modifier levels [S2]:

| Currency | Current planner assumption | Currency rule |
| --- | --- | --- |
| Greater Exalted Orb | Minimum level 45 | Minimum level 35 |
| Perfect Exalted Orb | Highest tier only | Minimum level 50 |

A minimum level can leave several tiers eligible. The incorrect pool changes the claimed odds, orb ranking, expected spend, and instructions to accept a roll as T1.

The function also lacks an actual item-level argument. It cannot filter out tiers above the current item's level or reject currency whose minimum level exceeds that item's level. A generated Custom ring recipe for low-tier life plus T2 prefix rarity advertises **item level >=29** while recommending Greater Exalted Orbs.

**Required correction:** Centralize currency eligibility and construct a pool using the currency's minimum level, the actual item level, existing modifiers, and all conflict groups. Preserve the minimum-level rule's exception for a modifier type that would otherwise be excluded entirely. Currency with a minimum modifier level cannot be used on an item below that level [S3]. A simple hard filter of all tiers below 35/50 is not a complete fix. This review deliberately does not publish a supposedly corrected numerical probability from such a filter.

## C02 — Directed Annulment does not isolate the newest bad modifier

**Code:** [Custom retries, lines 918–938][c02-custom]; [Perfect retries, lines 1038–1051][c02-perfect]; [retry accounting, lines 840–846][c02-cost].

The common instruction is directed Exalt, inspect, directed Annul if wrong, and retry. Directional Annulment restricts removal to an affix side, not to the most recently added modifier [S4].

For an item with two desired, unfractured prefixes and one unwanted prefix, all three are eligible for a Sinistral Annul. Under equal random selection, the chance of losing a keeper is **2/3**. An existing keeper is not always lost; the defect is that the loss branch is absent.

The planner continues to treat previously acquired targets as present and blocked from subsequent pools. `methodOptions()` charges a miss as one removal, and `runSim()` treats each target as an independent geometric acquisition with no loss of earlier progress. Neither includes the cost or changed state of reacquiring a keeper.

**Required correction:** Enumerate eligible removal outcomes and update the complete item after each one. Represent keeper-loss probability, recovery, and restart paths in both instructions and costs. Fracturing mentioned later in a recipe cannot protect earlier attempts.

## C03 — Non-essence anchors are skipped without being acquired

**Code:** [anchor selection and preparation, lines 875–903][c03-anchor]; [remaining targets and assumed state, lines 918–921][c03-remaining]; [Jewel equivalent, lines 1187–1207][c03-jewel].

When no selected target has an essence mapping, Custom Craft still chooses the rarest target as `anchor`. Preparation only applies Transmutation and Regal, which add random modifiers. The code then excludes the anchor from `remaining` and seeds `present` with that target.

**Reproduction:** Custom Craft, Amulet, only **+3 to Level of all Minion Skills**, bundled modifier ID `5071` at tier index `0`.

Observed output:

- White-base preparation and Transmutation → Regal.
- Generic cleanup and Divine finishing.
- **Zero acquisition steps** for the requested Minion Skills modifier.
- Tally: one Transmutation, one Regal, three Divines.
- `simModel.mods` is empty.

The Jewel generator has the same anchor omission. A single non-essence Ruby target can proceed from random preparation to finishing and Vaal without a step that obtains it.

**Required correction:** Only remove an anchor from the acquisition list after an action guarantees an output satisfying the selected target. If no such action exists, acquire every target. Do not infer a desired roll from a random preparation step.

## C04 — Essence mapping discards the actual output

**Code:** [essence mapping, `build_data.py` lines 51–64][c04-data]; [Custom guarantee, lines 893–897][c04-custom]; [Perfect guarantee, lines 1020–1025][c04-perfect].

The source essence recipes contain specific outcome entries, including modifier identifiers, levels, and alternative outcomes. The generator stores only an essence-name string for each `(base_id, mod_id)` pair. The planners interpret any mapping as a guarantee of the user's chosen tier and exact modifier.

**Reproduction:** Amulet, **T1 +120–149 maximum Life**, modifier `5042`.

The bundled mapping is `Essence of the Body`. Custom Craft promises the selected T1 output. The recorded Craft of Exile source entry instead identifies `IncreasedLife6` at level 38, and the game's essence description gives **+70–84 life** on an amulet [S5, S9].

Perfect Craft then recommends a Perfect Essence from the same family. Perfect Essence of the Body has a distinct output: **8–10% increased maximum Life on Body Armour**, not flat life on an amulet [S6]. Changing the rarity step alone does not repair this wrong-output promise.

The data loss also turns Essence of the Infinite's alternative attribute outcomes into individual guarantees for Strength, Dexterity, or Intelligence [S5]. This is not a claim that no essence can ever satisfy a T1 target; some exact outcomes may do so.

**Required correction:** Model essence recipes separately from natural modifier families. Preserve exact currency identity, input rarity, allowed classes, outcome modifier and tier/value range, possible alternatives, replacement behavior, and crafted status. Test whether that real outcome satisfies the selected target before using it as an anchor.

## C05 — Perfect/corrupted essence actions have the wrong prerequisites and state changes

**Code:** [Perfect Craft preparation, lines 1020–1025][c04-perfect]; [Custom generic essence action, lines 893–897][c04-custom]; [Finish My Item additions, lines 1133–1151][c05-finish].

Perfect Craft instructs Transmutation → Perfect Essence and claims that the latter turns the Magic item Rare. Perfect and corrupted essences operate on a Rare item and remove a modifier before adding their guaranteed output [S5, S7].

**Additional concrete reproduction:** Boots (STR), T1 **35% movement speed**, bundled base `39`, modifier `5318`.

The mapping selects Essence of Hysteria. Custom Craft recommends it immediately after Transmutation and promises the selected 35% result. Hysteria requires a Rare item, replaces a random modifier, and its boots outcome is **30% movement speed** [S7]. The input rarity and output are both wrong.

Finish My Item likewise treats a Perfect Essence as filling an open slot while preserving every keeper. Its generated step pairs the essence with an Exaltation omen, even though Crystallisation omens are the relevant controls for Perfect/corrupted essence removal [S4]. The current item model also does not represent whether its single crafted-modifier slot is already occupied [S1].

**Required correction:** Distinguish Magic-to-Rare upgrades from Rare-item replacements. Validate input rarity and crafted-slot eligibility, use applicable omens, and model the replacement's removal outcomes. C04 and C05 share a deficient recipe schema, but require both output and action-semantics fixes.

## C06 — Random starter affixes are absent from capacity accounting

**Code:** [Perfect preparation and additions, lines 1027–1051][c06-perfect]; [Custom additions before cleanup, lines 920–951][c06-custom].

Transmutation and Regal create existing modifiers, but those actual results are missing from the planner's state. The generated acquisition sequence only counts requested targets.

**Reproduction:** Perfect Craft on Amulet with these compatible, ordinary, non-essence targets:

- Prefix IDs `5724`, `5725`, `5069`: increased Armour, Evasion Rating, and maximum Energy Shield.
- Suffix IDs `5049`, `5050`, `5055`: life regeneration, mana regeneration, and cast speed.

The output instructs Transmutation → Regal, followed by **six `Earn T1` additions** and no initial removal of unwanted starter affixes. If both startup rolls are unwanted and retained, this sequence requires eight modifiers. A side or total capacity limit is reached before completion.

An incidental startup hit can change the real state; the planner also fails to inspect that outcome. Custom Craft's generic cleanup is positioned after its target additions, so it does not resolve the earlier capacity problem.

**Required correction:** Track rarity, affixes, conflict groups, and occupied prefix/suffix slots after preparation and every later action. Branch on startup results and clear or replace unwanted modifiers before an addition becomes illegal.

## C07 — Fracturing advice violates prerequisites and repeat-use restrictions

**Code:** [optional Custom fracture step, lines 940–946][c07-custom]; [conditional Perfect fracture steps and ending, lines 1045–1074][c07-perfect].

The optional Custom step tells the user to strip the item down to just the desired modifier before fracturing. The currency requires a Rare item with at least four modifiers [S2]. Following that preparation makes the recommended action unavailable.

Perfect Craft conditionally offers to bank progress through another fracture as the target count reaches four or more, then describes locking each modifier as it lands. The six-target example in C06 produces **three conditional `Bank it` instructions**. A Fracturing Orb cannot be applied to an already fractured item; this restriction appears in the reproduced currency tooltip [S8].

These are invalid optional/conditional instructions, not a claim that every generated plan executes three fractures. A fracture also selects randomly among eligible modifiers, so it does not guarantee the preferred keeper.

**Required correction:** Track fractured status and the protected modifier. Validate count and eligibility before the action, prohibit another fracture when unavailable, and represent success/failure outcomes. Do not describe fracture as a repeatable save operation for each target.

## C08 — Multiple desecrated targets are accepted as a simultaneous end state

**Code:** [selection validation, lines 595–621][c08-validation]; [desecrated-target instructions, lines 1263–1276][c08-des].

Patch 0.5 limits an item to one desecrated modifier [S1]. The app validates prefix/suffix counts and its reduced conflict groups, but not that cap.

**Reproduction:** Select these two Amulet prefixes:

- ID `5859`: Glory-retention modifier, Ulaman.
- ID `5862`: **35–50% increased Armour from Equipped Body Armour**, Amanamu.

They fit the prefix cap and `findConflict()` returns `null`. The intended finished-item preview retains both. The recipe says to chase each at the Well, using Omen of Light to clear one and continue to the next.

Removing the first desecrated modifier replaces it; it does not accumulate both selected targets.

**Required correction:** Validate the combined intended final state, including existing keepers, against the desecrated cap. Replacing an existing desecrated modifier must remove it from the final target state.

## C09 — Only the first conflict group is preserved

**Code:** [`build_data.py` lines 93–96][c09-data]; [selection conflicts, lines 584–587][c09-conflict]; [pool exclusions, lines 831–835][c09-pool].

The source supplies `modgroups` as an array, but the generator keeps `[0]`. Modifiers belonging to several groups therefore lose incompatibility information.

The following exact source-array observation was recorded from the Craft of Exile JSON used by the repository's importer [S9]. Both modifier IDs are present in the reviewed bundled Amulet data:

| ID | Modifier | Source groups | Stored group |
| --- | --- | --- | --- |
| `5034` | Dexterity | `["Dexterity"]` | `Dexterity` |
| `5761` | Desecrated Strength and Dexterity | `["Strength", "Dexterity"]` | `Strength` |

Executing `findConflict()` with those bundled records returns `null`, even though the recorded source arrays share `Dexterity`. The same truncation means the probability code cannot exclude every blocked family.

The diagnostic includes this small, labeled recorded source fixture; it does not fetch the live upstream data. The source is mutable, so this report does not extrapolate a repository-wide count of invalid combinations from it.

**Required correction:** Preserve every conflict group and check intersections throughout target validation, current-state validation, UI disabling, and candidate-pool construction.

## C10 — Desecration can target the wrong faction or unsupported item class

**Code:** [faction selection and instructions, lines 1253–1296][c10-des].

The selected-target list chooses an omen using the modifier's faction. The numbered instructions instead choose a default from the item's slot: armour gets Amanamu, and the other classes get Ulaman.

**Reproduction:** Amulet, modifier `5862`, **35–50% increased Armour from Equipped Body Armour**, an Amanamu target.

The generated target list says Omen of the Liege. The numbered instructions then say Omen of the Sovereign, sending the attempt toward Ulaman. The two instructions contradict each other; the latter does not target the selected modifier's faction [S4].

The same generic instructions recommend faction targeting on armour and jewels. The Liege, Sovereign, and Blackblooded tooltips specify Weapon or Jewellery desecration [S4].

**Required correction:** Use the actual target's faction and explicit currency applicability. Offer a generic faction suggestion only when no specific modifier is selected, and suppress unsupported omens for the base class.

## C11 — Import turns existing modifiers into missing targets

**Code:** [item importer, lines 503–519][c11-import].

In Finish My Item, line 513 assigns every matched existing modifier the role `add`. That role means the modifier is absent and should be acquired.

**Reproduction:** Paste a Rare Amulet containing:

```text
+135 to maximum Life
+32 to Dexterity
+42% to Fire Resistance
```

The original paste-import click handler reports three matches, but `selectedFinish()` returns three additions and zero keepers. The finishing planner consequently fails to count or protect the actual starting affixes.

A separate ambiguity appears when pasting just `18% increased Rarity of Items found`: the importer selects both the Amulet's prefix and suffix forms. One text line can fabricate two assumed affixes. The normalized-text loop has no one-to-one resolution or uncertainty state.

**Required correction:** Import current affixes as `keep` in Finish mode, then allow the player to mark junk. Keep desired-target import semantics separate. Resolve duplicate text using richer descriptions where possible, otherwise flag the match for user selection. Explicitly clear or merge previous import state.

## C12 — The displayed budget and simulation price different crafts

**Code:** [Perfect pricing, lines 1038–1042][c12-price]; [fixed costs and simulation, lines 301–320][c12-sim]; [Jewel Divine accounting, lines 1220–1224][c12-jewel].

**Reproduction:** Perfect Craft, Amulet, only **+3 Minion Skills** (`5071`, top tier), with no live prices loaded.

| Measure | Observed value |
| --- | ---: |
| Displayed recipe budget | approximately **772 ex** |
| Simulation success probability | `1 / 133` |
| Simulation attempt cost | **864 ex** |
| Simulation miss cost | **220 ex** |
| Simulation fixed cost | **0 ex** |
| Analytical mean of those simulation inputs | **143,952 ex** |

The analytical mean is `133 * 864 + 132 * 220`. It is not a stochastic sample or a claim about the real market/craft. The contradiction holds even before repairing the invalid probability and recovery assumptions.

The Perfect budget uses `COST.exalt * 2.2` per Perfect Exalted, while its simulator uses the `862` fallback plus `2` for the addition omen. Other inconsistencies include:

- Most preparation, removal, and finishing fixed costs are absent from `simModel.fixed`.
- Addition omen price is hardcoded in the optimizer; miss cost omits the directional Annulment omen.
- Custom/Finish budgets charge two fallback Divines while their tallies list three.
- Jewel budget charges half a Divine while its tally lists two.
- Hinekora's Lock and optional recovery advice are not fully represented as priced strategies.

**Required correction:** Generate the budget, shopping quantities, and simulation from one action/cost model with the same selected price snapshot. Distinguish optional branches, unknown prices, rounded shopping quantities, and expected spend. Correct C02's loss/recovery model before describing simulated results as full-craft completion costs.

## Supplemental observations

### S-A — Omen of Light requires an Annulment action

The desecration instructions and tally describe Light as clearing a desecrated modifier, without the corresponding Orb of Annulment. Light changes the next Annulment's removal eligibility [S4]. Encode and charge both parts of the action. See [lines 1266–1296][supp-des].

### S-B — Sanctification describes pre-0.5 value behavior

The glossary and finishing text say Sanctification rerolls values relative to their ranges. GGG's 0.5 notes changed it to multiply the current modifier values [S1]. This matters when preparing numeric rolls before finalizing the item. See [lines 954–958][supp-sanct].

### S-C — Required desecration is appended after finishing steps

`renderPlan()` appends the desecration section after the main generated plan [lines 741–747][supp-render]. A Jewel plan containing ordinary and desecrated targets therefore prints its Vaal step before the requested desecration [lines 1220–1228][supp-jewel]. Custom plans similarly put optional Sanctification advice before the appended section. Required target acquisition should be part of the ordered action plan and precede applicable finalizing operations.

## Reproduction and evidence

Run the dependency-free, read-only diagnostic from the repository root:

```bash
node docs/review/reproduce-crafting-review.cjs
```

The script reads the checked-out renderer and data, evaluates selected original functions in a Node VM, and prints observations. It does not launch Electron, call a remote service, spend currency, or modify application files. It is a diagnostic for this review, not a test suite that treats the current incorrect behavior as desirable. Run it against the reviewed source version to reproduce the observations above; later fixes may intentionally change the output.

The recorded conflict-group fixture comes from a separate upstream JSON inspection. It is labeled as recorded evidence rather than masquerading as a fresh live fetch. The report's exact cost example uses default values and analytical expectation, not current league market prices.

## Recommended implementation order

1. **Represent actual item state.** Include item level, rarity, current affixes and tiers, all conflict groups, occupied slots, crafted/desecrated occupancy, fracture state, and applicable finalization states.
2. **Define legal currency actions.** Each action checks prerequisites and produces possible resulting states, including keeper loss and restart conditions.
3. **Repair currency and essence data.** Use the correct minimum-level rules and complete essence recipes. Preserve all conflict groups.
4. **Plan over those actions.** Inspect random preparation results, acquire every target, schedule cleanup before capacity is exhausted, and finish required desecration before finalizing the item.
5. **Unify costs and simulation.** Use the same action sequence, price snapshot, and recovery outcomes for every displayed total.
6. **Turn the concrete examples into regression cases.** Add tests for missing anchors, destructive same-side misses, full starter slots, exact essence outcomes, desecrated caps, omitted conflict groups, imported occupancy, and cost consistency.

Acceptance should require that every recommended operation is legal in its preceding state, every claimed guaranteed output satisfies the target, and every stochastic branch either preserves the goal or explicitly accounts for recovery/failure. This provides a stable basis for later strategy optimization.

## Mechanics and upstream sources

Sources were inspected during this review; mutable database pages should be rechecked when implementing a rules update. For database/wiki pages, the mechanic evidence used here is the reproduced game item/keyword description or source records, not general strategy advice.

- **S1:** [GGG, Content Update 0.5.0 — Return of the Ancients](https://www.pathofexile.com/forum/view-thread/3932540), Item Changes: crafted/desecrated limits and Sanctification behavior.
- **S2:** [PoE2DB, currency item descriptions](https://poe2db.tw/us/Currency), minimum modifier levels, random currency actions, and minimum fracture modifier count.
- **S3:** [PoE2DB, Minimum Modifier Level keyword](https://poe2db.tw/us/Minimum_Modifier_Level), level eligibility and modifier-type exception.
- **S4:** [PoE2DB, omen item descriptions](https://poe2db.tw/us/Omen), directional removal, Crystallisation, faction applicability, and Light activation.
- **S5:** [PoE2DB, essence item descriptions](https://poe2db.tw/us/Essence), exact outcomes and rarity/replacement semantics.
- **S6:** [PoE2DB, Perfect Essence of the Body](https://poe2db.tw/us/Perfect_Essence_of_the_Body), class and outcome.
- **S7:** [PoE2DB, Essence of Hysteria](https://poe2db.tw/us/Essence_of_Hysteria), Rare-item replacement and specific class outputs.
- **S8:** [PoE2 Wiki, reproduced Fracturing Orb tooltip](https://www.poe2wiki.net/wiki/Fracturing_Orb), restriction on already fractured items. The tooltip was available in search retrieval; direct page opening failed during the review.
- **S9:** [Craft of Exile PoE 2 source JSON](https://www.craftofexile.com/json/poe2/main/poec_data.json), the same endpoint used by `build_data.py`; inspected as a downloaded source snapshot during the review. Recorded groups for `5034`/`5761` and the Body essence outcome support C04/C09. The snapshot was retrieved on 2026-12-04 UTC, corresponding to the review's local date.

[c01-pool]: https://github.com/Almighty1g/poe2-craft-planner/blob/e60783805669023a5667919323e8e6a5527c863d/renderer/index.html#L831-L851
[c01-perfect]: https://github.com/Almighty1g/poe2-craft-planner/blob/e60783805669023a5667919323e8e6a5527c863d/renderer/index.html#L1003-L1049
[c02-custom]: https://github.com/Almighty1g/poe2-craft-planner/blob/e60783805669023a5667919323e8e6a5527c863d/renderer/index.html#L918-L938
[c02-perfect]: https://github.com/Almighty1g/poe2-craft-planner/blob/e60783805669023a5667919323e8e6a5527c863d/renderer/index.html#L1038-L1051
[c02-cost]: https://github.com/Almighty1g/poe2-craft-planner/blob/e60783805669023a5667919323e8e6a5527c863d/renderer/index.html#L840-L846
[c03-anchor]: https://github.com/Almighty1g/poe2-craft-planner/blob/e60783805669023a5667919323e8e6a5527c863d/renderer/index.html#L875-L903
[c03-remaining]: https://github.com/Almighty1g/poe2-craft-planner/blob/e60783805669023a5667919323e8e6a5527c863d/renderer/index.html#L918-L921
[c03-jewel]: https://github.com/Almighty1g/poe2-craft-planner/blob/e60783805669023a5667919323e8e6a5527c863d/renderer/index.html#L1187-L1207
[c04-data]: https://github.com/Almighty1g/poe2-craft-planner/blob/e60783805669023a5667919323e8e6a5527c863d/build_data.py#L51-L64
[c04-custom]: https://github.com/Almighty1g/poe2-craft-planner/blob/e60783805669023a5667919323e8e6a5527c863d/renderer/index.html#L893-L897
[c04-perfect]: https://github.com/Almighty1g/poe2-craft-planner/blob/e60783805669023a5667919323e8e6a5527c863d/renderer/index.html#L1020-L1025
[c05-finish]: https://github.com/Almighty1g/poe2-craft-planner/blob/e60783805669023a5667919323e8e6a5527c863d/renderer/index.html#L1133-L1151
[c06-perfect]: https://github.com/Almighty1g/poe2-craft-planner/blob/e60783805669023a5667919323e8e6a5527c863d/renderer/index.html#L1027-L1051
[c06-custom]: https://github.com/Almighty1g/poe2-craft-planner/blob/e60783805669023a5667919323e8e6a5527c863d/renderer/index.html#L920-L951
[c07-custom]: https://github.com/Almighty1g/poe2-craft-planner/blob/e60783805669023a5667919323e8e6a5527c863d/renderer/index.html#L940-L946
[c07-perfect]: https://github.com/Almighty1g/poe2-craft-planner/blob/e60783805669023a5667919323e8e6a5527c863d/renderer/index.html#L1045-L1074
[c08-validation]: https://github.com/Almighty1g/poe2-craft-planner/blob/e60783805669023a5667919323e8e6a5527c863d/renderer/index.html#L595-L621
[c08-des]: https://github.com/Almighty1g/poe2-craft-planner/blob/e60783805669023a5667919323e8e6a5527c863d/renderer/index.html#L1263-L1276
[c09-data]: https://github.com/Almighty1g/poe2-craft-planner/blob/e60783805669023a5667919323e8e6a5527c863d/build_data.py#L93-L96
[c09-conflict]: https://github.com/Almighty1g/poe2-craft-planner/blob/e60783805669023a5667919323e8e6a5527c863d/renderer/index.html#L584-L587
[c09-pool]: https://github.com/Almighty1g/poe2-craft-planner/blob/e60783805669023a5667919323e8e6a5527c863d/renderer/index.html#L831-L835
[c10-des]: https://github.com/Almighty1g/poe2-craft-planner/blob/e60783805669023a5667919323e8e6a5527c863d/renderer/index.html#L1253-L1296
[c11-import]: https://github.com/Almighty1g/poe2-craft-planner/blob/e60783805669023a5667919323e8e6a5527c863d/renderer/index.html#L503-L519
[c12-price]: https://github.com/Almighty1g/poe2-craft-planner/blob/e60783805669023a5667919323e8e6a5527c863d/renderer/index.html#L1038-L1042
[c12-sim]: https://github.com/Almighty1g/poe2-craft-planner/blob/e60783805669023a5667919323e8e6a5527c863d/renderer/index.html#L301-L320
[c12-jewel]: https://github.com/Almighty1g/poe2-craft-planner/blob/e60783805669023a5667919323e8e6a5527c863d/renderer/index.html#L1220-L1224
[supp-des]: https://github.com/Almighty1g/poe2-craft-planner/blob/e60783805669023a5667919323e8e6a5527c863d/renderer/index.html#L1266-L1296
[supp-sanct]: https://github.com/Almighty1g/poe2-craft-planner/blob/e60783805669023a5667919323e8e6a5527c863d/renderer/index.html#L954-L958
[supp-render]: https://github.com/Almighty1g/poe2-craft-planner/blob/e60783805669023a5667919323e8e6a5527c863d/renderer/index.html#L741-L747
[supp-jewel]: https://github.com/Almighty1g/poe2-craft-planner/blob/e60783805669023a5667919323e8e6a5527c863d/renderer/index.html#L1220-L1228
