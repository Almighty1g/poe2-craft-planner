# Crafting policy follow-up fixes

This change extends PR #7 on top of the existing implementation stack, PRs #2–#5. It addresses the remaining state, recipe, import and estimation defects found when reviewing `823e3a445627a3437f924fb562b9060d8d5dadde`. The historical reviews remain pinned to their original commits; they are not claims about the current implementation.

## What changed

The simulator and the displayed recipe now share an ordered policy compiled by `compileCraftPolicy`. `nextCraftAction` executes those descriptors against the current item. The recipe renders the same stage identifiers, target order, selected orbs, essence outcomes and conditional fracture. After each random action, both return to the first applicable rule.

The four independent analytic recipe builders were removed. Their compatibility entry points now construct a simulation context and use the shared policy. The old geometric simulator and additive recipe cost machinery were removed. `methodOptions` remains a heuristic for proposing orb choices; it no longer supplies a separate displayed full-craft price.

### Findings and resolutions

| Finding | Behavior after this change | Regression coverage |
| --- | --- | --- |
| Unwanted fractured affix was ignored by success checks | Input validation rejects a removal goal for a fractured modifier. The simulator independently rejects it before spending, even when every wanted modifier is present. | Input, simulator safety |
| Magic-item simulation chose Hysteria but recipe displayed Exalt/Annul instead | The selected policy includes the actual Regal transition, cleanup, Crystallisation swap and any conditional fallback. Instructions and shopping counts come from that policy. | Verification R06, simulator safety |
| Lost desecrated keeper was restored by one guaranteed bone | A lost keeper stops the trial as unresolved. No modifier or successful reveal is manufactured, and unknown-recovery evidence in screening or final trials disqualifies a recommendation. | Verification R04, simulator safety |
| Crafted provenance and single-slot occupancy were lost | State preserves crafted, fractured and known source identity. Essence results occupy the crafted slot. A retained crafted keeper excludes another essence; every transition validates the complete resulting state. | Input, rules, simulator safety |
| Failed or undersampled candidates could still become the winner | A recommendation needs at least 100 completed trials, at least 90% observed completion, and no unresolved keeper recovery. Otherwise the UI gives no recipe or shopping recommendation. | Simulator safety, UI controller |
| Desecration-only Finish bypassed state and side targeting | The same state-aware helper checks rarity, level, side capacity, groups, existing desecration and locked status. When both sides have room, it prices and displays the correct Necromancy omen. | Desecration state, verification R07 |
| Fracture appeared as an unpriced optional step or vanished from Finish | A selected fracture is a required conditional policy branch when eligible. The random protected modifier persists through later actions; simulated fracture quantities are in the ledger. | Rules C07, simulator safety |
| Save/share/import discarded rarity or modifier flags | Versioned craft codes retain rarity, tiers, crafted/fractured flags and import uncertainty. Older Finish saves with no rarity require a choice instead of silently becoming Rare. | Input state |
| Unknown import values silently became T1 or disappeared | Unmatched/overlapping tiers remain unresolved. Unknown or ambiguous lines must be mapped or explicitly skipped. Generate blocks unresolved inputs. | Input state |
| Corrupted, Sanctified or Mirrored items could reach unsupported crafting actions | Recognized status survives import, save/share/load and simulation. Both the UI and executor reject unsupported modifications. | Input, simulator safety, desecration state |
| Means and percentiles described different populations; failed starts were implicitly free | Means, percentiles and shopping quantities all describe completed trials. Failed/censored/unresolved counts and their total spent currency are separate. No repeated-start cost is inferred. | Costs, simulator safety |
| One long trial exceeded the UI search deadline | Deadlines and cancellation are checked within trials; asynchronous action batches yield to the browser. Changed item inputs invalidate stale searches. | Simulator safety, UI controller |

The review also corrected the bone classification of Foci to armour, and distinguished Ancient bone modifier level 40 from the currency's drop level. These changes do not expand the searched currency set.

## Outcome and cost semantics

A trial ends in one of five states:

- **Completed:** every required known modifier has the right identity, tier, affix side and required provenance; no unwanted modifier remains; the item state is legal.
- **Conditional:** the ordinary crafting stage is complete, but a new desecrated target still requires an unknown-odds reveal. This is not a completed full craft.
- **Failed:** the represented goal or action cannot be completed legally from that state.
- **Censored:** the action budget, runtime deadline or cancellation stopped the trial. This does not prove that the craft is impossible.
- **Unresolved:** recovery requires a probability or provenance-preserving action that the model does not know.

`best` is reserved for a qualifying complete-goal policy. A qualifying ordinary preparation stage can instead be returned as `bestConditional`. The UI names that scope, never labels its rate as full-craft success, and adds only one explicit desecration-attempt allowance. `desAttempt` supplies both the displayed prerequisites and the exact attempt ledger. A blocked attempt has no currency charge and is displayed as a checkpoint.

For completed trials, the action ledger, arithmetic mean and quantiles use the same population. The shopping list rounds those quantities up for stocking and separately labels the rounded stock price. Excluded trials have their own counts and spending; replacement items are not assumed to be free. Base prices are not supplied, so the app does not claim a total repeat-until-success purchase budget.

Divines, Sanctification, Vaal corruption and Hinekora's Lock are optional finishing decisions outside this simulation. There is no invented fixed Divine count that guarantees perfect rolls. They are excluded from the listed currency estimate. Fractures selected by the policy are included when used.

## Scope and deliberate limits

- The search compares a finite set of essence, orb, ordering and fracture policies. The UI says **best tested strategy**, not a proven global optimum.
- Desecration reveal probabilities are unknown. The app does not estimate full-craft success, retries or guaranteed keeper restoration from a single paid attempt.
- The model does not recover a lost crafted keeper through a natural roll with the same modifier ID. When exact required crafted provenance cannot be restored by a supported action, the outcome is unresolved.
- Fracture candidates are deliberately conservative: Rare item, at least four wanted natural modifiers, another ordinary target missing, no existing fracture and no crafted/desecrated modifier. Extending this set requires verified mechanics and tests.
- Recorded tier levels are used conservatively for new desecrated-target eligibility. This is separate from the Preserved bone's own lack of a level-65 minimum.
- Imported lines can be explicitly skipped by the user. A correct found-item simulation still requires an accurate complete description of its explicit modifiers and status.
- Fallback currency prices remain estimates; missing prices are identified. Loading live prices can change the selected policy.

## Validation

Run the dependency-free Node regression suite:

```sh
npm test
```

Validation in the review environment: **96/96 Node tests passed** under Node 24.22.3; `git diff --check`, inline renderer parsing and `node --check tests/browser-smoke.cjs` also passed.

The test command now names `tests/*.test.cjs`, avoiding the directory argument that failed under Node 24. Tests load the actual bundled renderer and modifier data. The regression suite includes deterministic transition traces, terminal-state assertions, independent ledger pricing, an analytic cross-check on a small stochastic case, import/save/share flows, and async cancellation/deadline checks.

The original assertions tied to the removed analytic recipes were replaced with checks of actual transitions and the rendered shared policy. Their original defect cases remain covered; the new tests do not preserve incorrect fixed-step or fixed-Divine assumptions.

An optional real-browser smoke script exercises import resolution, provenance save/share, Magic boots, conditional desecration, fractured removal, cancellation and stale-result suppression:

```sh
node tests/browser-smoke.cjs
```

It requires Playwright and an installed Chromium; `POE2_SMOKE_CHROMIUM` can point to an existing executable. Screenshots go to a temporary directory by default.

**Browser validation was blocked in the review environment.** The advertised Chromium wrapper had no executable, no bundled browser was installed, and the standard Playwright browser download returned HTTP 403. The smoke script was syntax-checked but completed zero browser scenarios. No native Electron/Windows build, live market fetch, or in-game craft was validated. The Node and UI-controller tests must not be described as an in-game or full-browser certification.

## Mechanics references

These are the game publisher's patch notes or reproduced game descriptions/data, rather than inferred crafting-guide guarantees:

- [GGG 0.5.0 item changes](https://www.pathofexile.com/forum/view-thread/3932540): one crafted modifier and one separate desecrated modifier; Sanctification changes.
- [Crafted modifiers glossary](https://poe2db.tw/us/Crafted_Modifiers): crafted modifier identity and occupancy.
- [Currency descriptions](https://poe2db.tw/us/Stackable_Currency): Transmutation, Regal and Exalted behavior; minimum modifier levels; bone item classes.
- [Essence of Hysteria](https://poe2db.tw/us/Essence_of_Hysteria): Rare replacement and the actual boots movement-speed outcome.
- [Omen descriptions](https://poe2db.tw/us/Omen): directed Annulment, Crystallisation, Necromancy, Echoes, Light and faction omens.
- [Twig Focus game metadata](https://poe2db.tw/us/Twig_Focus): armour/focus classification.
- [Mirrored items glossary](https://poe2db.tw/us/Mirrored_Items): restrictions on modifying mirrored copies.

The checked-in modifier dataset remains the simulation's source of pools, tiers, weights and essence mappings. This change does not claim that an unpublished probability has been independently verified.
