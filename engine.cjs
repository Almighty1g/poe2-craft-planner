'use strict';
// Node entry point for the planner's crafting engine (renderer/craft-engine.js and craft-solver.js + renderer/data.js + renderer/client-facts.js),
// with practice on it (renderer/practice.js: its part that asks a solved plan needs plan-view.js as well, which a test adds as extra).
// Runs the same browser engine code in an isolated VM context, so the app and other tools share one engine.
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), crypto = require('node:crypto');
const DIR = path.join(__dirname, 'renderer');
const EXPORTS = ['BASES','ORBS','OMENS','PRICES','flatten','essFor','findConflict','methodOptions','planContext',
  'autoSimulate','candidateStrategies','runStrategy','simCtx','sMod','simTrial','legalAdd','mulberry','simSatisfies',
  'compileCraftPolicy','nextCraftAction','buildPolicyPlan','buildPlan','buildPerfectPlan','buildFinishPlan','buildJewelPlan',
  'policyRecipeStep','desecrationSection','desLedger','desecrateStep','desOnlyIntro','desAttempt','resetLedger',
  'ledgerPrice','finalBudget','budgetNote','shoppingListHTML','escapeHTML','priceSource','priceSourceNote',
  'craftLeagueKind','toolAvailable','toolAvailability','policyToolKeys','KIND_AVAILABILITY','STANDARD_ONLY_NAMES','BONES','BONE_TIERS','canSocketAugment',
  'CLIENT_FACTS','MIN_MOD_LVL','desOmenFor','formerMod','changedMod','currentCraft','rareOnlyBase','rareOnlyNote','neededItemLevel',
  // item state and rules
  'CRAFT_KINDS','flattenBone','boneOrdinary','boneCandidates','boneCould','boneLeftOut','boneUntyped','baseTypesOf','baseType','limitsWith','craftLimits','addRefusal','simStateError','craftStart','craftSpec','craftRefusal','craftDraw','craftOutcomes',
  'craftResultState','FLUXES','fluxLines','fluxOf','craftMenu','legalCraftActions','finishInputError','craftedCap','AUGMENT_RUNES',
  'targetReachable','targetRollable','treeOnly','aboveItemLevel','weightsKnown','oddsCaveats','essenceRecipes','ORB_FAMILY','ORB_MIN_LVL',
  // the solver (renderer/craft-solver.js)
  'solveCraft','solvePlan','solverGraph','solverSolve','solverPolicy','solverModel','solverPosition','solverOutcomes','solverKey','solverDone',
  'solverNextAction','solverSimulate','solverBranches','solverDescribe','solverStepText','solverTools','solverPlanKeys',
  'solverSensitivity','solverEvaluate','solverPlanHTML','solverExactValues','keyName','solverForPage','solverPositionData','solverCompare','craftGoal','craftGoalNote','solverCheck','solverSpread',
  'solverFollow','craftDesWanted','DES_UNREVEALED','DES_OTHER','craftGoalError','craftMarkActions','MARK_TOOLS','MARK_GRADES','markToolsFor','augmentSockets','runeContext','solverContext',
  // quality (catalysts)
  'CATALYSTS','wantValue','valueAskable','tierFloor','withQuality','craftQuality','takesCatalysts','unknownMod','qualityMax','kindQuality','kindQualityNote',
  // Bloodvials
  'bloodVials','bloodPool','bloodTarget','craftBloodWanted',
  // practice (renderer/practice.js)
  'practiceStart','practiceReset','practiceUndo','practiceOmen','practiceDo','practiceActions','practiceView','practiceItem','practiceAsked','practiceCraft','practiceRead',
  'practicePlan','practiceGuide','practiceCompare','practiceOutline','practiceResult','practiceCall','practiceOdds',
  // (its parts, for the tests)
  'practiceTools','practiceWay','practiceRefusal','practiceOffers','practiceRandom','practiceSlots','practiceRoll','practiceText','practiceWhy','practiceLook','practiceFacts','practiceSpread','PRACTICE_WHY','PRACTICE_UNSURE','PRACTICE_OUTSIDE','PRACTICE_OPEN'];

function sources() {
  const data = fs.readFileSync(path.join(DIR, 'data.js'), 'utf8');
  const facts = fs.readFileSync(path.join(DIR, 'client-facts.js'), 'utf8');
  const engine = fs.readFileSync(path.join(DIR, 'craft-engine.js'), 'utf8');
  const solver = fs.readFileSync(path.join(DIR, 'craft-solver.js'), 'utf8');
  const practice = fs.readFileSync(path.join(DIR, 'practice.js'), 'utf8');
  const sha = s => crypto.createHash('sha256').update(s).digest('hex');
  return {data, facts, engine, solver, practice, dataSha256: sha(data), factsSha256: sha(facts), engineSha256: sha(engine), solverSha256: sha(solver)};
}

// The page's solver core (solver-core/, Rust): it solves the same graphs with the same results, sooner.
const coreSource = () => ['solver-core-wasm.js', 'solver-core.js'].map(f => fs.readFileSync(path.join(DIR, f), 'utf8')).join('\n');

// extra: more source text run in the same context (the test harness adds UI-only helpers). core: with the solver core, as the page's worker has it. Without it (the
// default, unless POE2_SOLVER_CORE=1 is set) the JavaScript solves, which is the reference.
function createEngine({extra = '', core = process.env.POE2_SOLVER_CORE === '1'} = {}) {
  const src = sources();
  // (With a global object of its own, as a page has one, where Node offers that. In a context made around an object of ours every look-up of a
  // global name goes through that object, and a search takes three times as long as on the page.)
  const own = vm.constants && vm.constants.DONT_CONTEXTIFY, ctx = Object.assign(vm.createContext(own || {}), {setTimeout, clearTimeout, console, atob});
  vm.runInContext([src.data, src.facts, src.engine, src.solver, core ? coreSource() : '', src.practice, extra,
    'globalThis.__E={' + EXPORTS.map(k => `${k}:typeof ${k}==="undefined"?undefined:${k}`).join(',') + '};'].join('\n'),
    ctx, {timeout: 10000});
  return {...ctx.__E, context: ctx, dataSha256: src.dataSha256, factsSha256: src.factsSha256, engineSha256: src.engineSha256, solverSha256: src.solverSha256};
}

// An id that no modifier of the base has: what to say of it. (One that a patch has made another modifier is named: changedMod.)
const noSuchMod = (E, base, id) => { const other = E.changedMod(base, id); return other ? `Modifier ${id} is another one now (${other.id}). ${other.text}` : `No modifier ${id} on ${base.name}`; };

// Plan a rare from structured targets: [{id, tier}] with tier 0 = T1 (the base's best tier).
// Runs the same strategy search as the app and returns plain data plus the engine's HTML recipe.
// league: 'challenge' (default) or 'standard'. Challenge plans never use Standard-only tools.
// essencesBelowLevel: false keeps essences to items of at least their modifier's level. Without it the planner uses
//   them on any item and says that this is not confirmed in patch 1.0.
// serlesTriumph: true models the augment rune's '+1 Suffix Modifier allowed' (3 prefixes / 4 suffixes; 1 / 2 on a Magic item).
// astridsCreativity: true models the augment rune's 'Can have 1 additional Crafted Modifier'.
// start: a half-finished item to plan from instead of a Normal base (what the app's Finish My Item tab does):
//   {rarity: 'magic' | 'rare', keep: [{id, tier, crafted, fractured}], remove: [{id, tier, crafted, fractured}],
//    corrupted, sanctified, mirrored, unmodifiable}. keep = modifiers on the item that stay; remove = modifiers on it that must go.
//   An item the planner cannot work on comes back as {ok: false, reason: 'invalid-item', message}.
// prices: {name: Exalted Orbs} for this call only, by in-game name ("Orb of Annulment": 124). They count as the
//   caller's own prices; a name that is not given falls back as usual (built-in estimate, then a guess).
// oneBase: true keeps this item for the whole craft. The solver cannot restart or buy a replacement.
// basePrice: what a fresh base of the same kind costs, in Exalted Orbs. Without it the planner never starts over.
// startPrice: what another item like the starting one (start) costs, in Exalted Orbs: a bought Magic base with a
//   chosen modifier, a base with a fractured modifier. With it the solver can give an item up for another such
//   item; the first one is not part of the cost. It needs a start.
// desChance: for a craft that wants a desecrated modifier, the chance that one reveal at the Well of Souls offers it
//   (above 0, up to 1). It is the caller's own estimate: the game does not publish what a reveal offers. With it
//   the solver plans the bone, the reveal and the clearing of a miss; without it the solver's plan stops before the
//   bone, keeps the slot open and says what a try costs (solver.desecration).
// Two settings of the goal. The solver follows them; the staged strategies always aim for every wanted modifier and
// remove everything else, and the result says so (goalNote).
//   leftovers: true   modifiers that were not asked for may stay on the finished item. Those in start.remove still go.
//   atLeast: n        at least n of the wanted modifiers (targets and start.keep together) are enough. A modifier in
//                     start.keep is a must unless it says must: false; a target is a must when it says must: true.
// mustFracture: true on a target or a kept modifier: it has to be fractured on the finished item (and is a must). The solver plans
//   for it; the staged strategies have no plan for such a craft (reason 'needs-a-fractured-modifier').
// solver: {trials, maxStates, maxBytes, maxMs, simMs, sensitivity, compare, guessed, simple} or false. The solver works out the order of steps for this craft
//   (result.solver); the staged plan stays in the other fields. trials: how often the plan is played out as a
//   check (default 400; 0 for none); simMs stops the playing-out after that many milliseconds (default 3000).
//   maxMs stops the search after that many milliseconds (default 20000): the plan in hand is then valid, only not
//   proven cheapest (provenCheapest false). Pass simMs: 0 and maxMs: 0 for an answer that repeats exactly for a
//   fixed seed however long it takes. maxBytes: what the search may keep in memory (default 3 GB); with too little it leaves
//   things out and says so (memory.short, caveats). sensitivity: true adds which prices the plan hangs on (slower). compare: {name: {tool: price}} adds
//   the best plan under each of those price tables and what each plan would cost under the others. A tool with no
//   price at all is left out of the plan and named in solver.leftOut; guessed: true keeps such tools in at the
//   engine's rough guess, and the plan is then marked as not reliable. simple: false gives the cheapest plan that was found. Without it the plan
//   can be one that costs up to a twentieth more, where that throws clearly fewer bases away or takes clearly fewer steps (result.solver.simple says so).
function planItem(E, args) {
  const {prices = null, basePrice = null, startPrice = null} = args;
  if (prices != null && (typeof prices !== 'object' || Array.isArray(prices))) throw Error('prices must be an object of name: Exalted Orbs');
  if (basePrice != null && !(typeof basePrice === 'number' && Number.isFinite(basePrice) && basePrice >= 0)) throw Error('basePrice must be a number of Exalted Orbs, 0 or more');
  if (startPrice != null && !(typeof startPrice === 'number' && Number.isFinite(startPrice) && startPrice >= 0)) throw Error('startPrice must be a number of Exalted Orbs, 0 or more');
  if (startPrice != null && !args.start) throw Error('startPrice needs a start: the item that is bought again');
  if (prices == null && basePrice == null) return planWith(E, args);
  // The engine reads prices through its PRICES object: put the caller's in for this call and take them out again.
  const P = E.PRICES, saved = {loaded: P.loaded, byName: P.byName, meta: P.meta, basePrice: P.basePrice};
  try {
    if (prices) {
      const byName = {...P.byName}, meta = {...(P.meta || {})};
      for (const [name, ex] of Object.entries(prices)) {
        if (!(typeof ex === 'number' && Number.isFinite(ex) && ex >= 0)) throw Error(`Bad price for ${name}: ${ex}`);
        byName[name] = ex; meta[name] = {source: 'manual', ts: 0};
      }
      byName['Exalted Orb'] = 1; delete meta['Exalted Orb'];
      Object.assign(P, {loaded: true, byName, meta});
    }
    if (basePrice != null) P.basePrice = basePrice;
    return planWith(E, args);
  } finally { Object.assign(P, saved); if (saved.basePrice === undefined) delete P.basePrice; }
}
function planWith(E, {baseId, baseType = null, targets, runeSteps = null, itemLevel = 82, mode, seed = 12345, search = {}, league = 'challenge', serlesTriumph = false, astridsCreativity = false, start = null, basePrice = null, startPrice = null, oneBase = false, desChance = null, bloodChance = null, leftovers = false, atLeast = null, essencesBelowLevel = true, qualityTag = null, solver = {}}) {
  if (league !== 'challenge' && league !== 'standard') throw Error('Bad league: ' + league);
  const base = E.BASES[baseId];
  if (!base) throw Error('Unknown base: ' + baseId);
  // baseType: the name of a base that holds another number of modifiers than its class, or more quality: "Penumbra Ring" (five prefixes
  // and one suffix). The names for a base: E.baseTypesOf(base). Without it the item is a plain one.
  const kind = baseType == null ? null : E.baseType(base, baseType);
  if (baseType != null && !kind) throw Error(E.baseTypesOf(base).length ? 'baseType must be one of: ' + E.baseTypesOf(base).join(', ') : `baseType: the planner knows no ${base.name} of another kind`);
  // bone: true on a wanted or kept modifier: an ordinary modifier as a desecrated one, from a bone (see README, "An ordinary modifier
  // through a bone"). It is then the craft's one desecrated modifier, and desChance is the chance that a reveal offers it.
  // mustFracture: true on a wanted modifier (a target, or one in start.keep that is not fractured yet): it has to be fractured on the finished item. It is a must then.
  const locked = ({id, must, mustFracture}) => {
    if (mustFracture != null && typeof mustFracture !== 'boolean') throw Error('mustFracture must be a boolean');
    if (mustFracture && must === false) throw Error(`${id}: a modifier that has to be fractured has to be on the item, so must: false does not go with mustFracture: true`);
    if (mustFracture && (base.mods.find(m => m.id === id) || {}).blood) throw Error(`mustFracture: a Bloodforged modifier (${id}) always comes fractured`);
    return mustFracture ? {mustFracture: true} : {};
  };
  const flat = ({id, tier = 0, crafted = false, fractured = false, must, bone, mustFracture}) => {
    // (The id of an entry that is gone, because an essence gives what another entry rolls: that one, at the tier with the same numbers.)
    const was = base.mods.some(m => m.id === id) ? null : E.formerMod(base, id, tier), raw = was ? was.mod : base.mods.find(m => m.id === id);
    if (!raw) throw Error(noSuchMod(E, base, id));
    if (was) tier = was.ti;
    if (!Number.isInteger(tier) || tier < 0 || tier >= raw.tiers.length) throw Error(`Bad tier ${tier} for ${id}`);
    if (must != null && typeof must !== 'boolean') throw Error('must must be a boolean');
    if (bone != null && typeof bone !== 'boolean') throw Error('bone must be a boolean');
    if (bone && (raw.des || raw.essOnly || raw.blood)) throw Error(`bone: true is for an ordinary modifier of the base; ${raw.name} is ${raw.des ? 'one that only desecration gives' : raw.blood ? 'one that only a Bloodvial gives' : 'one that only an essence gives'}`);
    return Object.assign(bone ? E.flattenBone(raw, tier) : E.flatten(raw, tier), crafted ? {crafted: true} : {}, fractured ? {fractured: true} : {}, must != null ? {must} : {}, locked({id, must, mustFracture}));
  };
  // A wanted modifier can be asked for by value instead of by tier: {id, minValue: 120} is "+120 or more to maximum Life" (a modifier
  // whose text has one number). The lowest tier that always has the value is then the wanted tier; on a ring or amulet the solver
  // may take a worse tier and the catalysts that make it good enough (see README, Quality). qualityTag names the kind of catalyst
  // to plan with (a key of E.CATALYSTS); by default the one that helps most.
  const byValue = ({id, minValue, must, mustFracture}) => {
    const raw = base.mods.find(m => m.id === id && !m.des);
    if (!raw) throw Error(noSuchMod(E, base, id));
    if (!(typeof minValue === 'number' && Number.isFinite(minValue) && minValue > 0)) throw Error(`minValue of ${id} must be a number above 0`);
    if (E.tierFloor(raw, 0) == null) throw Error(`${raw.name} cannot be asked for by value: its text has more than one number, or none`);
    if (must != null && typeof must !== 'boolean') throw Error('must must be a boolean');
    return E.wantValue(raw, minValue, {...(must != null ? {must} : {}), ...locked({id, must, mustFracture})});
  };
  if (qualityTag != null && !E.CATALYSTS[qualityTag]) throw Error('qualityTag must be one of: ' + Object.keys(E.CATALYSTS).join(', '));
  const asked = targets.map(t => t.minValue != null ? byValue(t) : flat({id: t.id, tier: t.tier, must: t.must, bone: t.bone, mustFracture: t.mustFracture}));
  // (One that only the Genesis Tree gives can be on the starting item. No step of a plan adds it, a bone neither.)
  const fromTree = asked.filter(m => m.tree);
  if (fromTree.length) return {ok: false, reason: 'target-cannot-roll', targets: fromTree.map(t => ({id: t.id, name: t.name, tier: t.tierLabel, needsItemLevel: t.ilvl})),
    message: fromTree.map(t => `${t.name} (${t.tierLabel}) only comes from the Genesis Tree: no currency adds it. It can be kept on a starting item that has it.`).join(' ')};
  // Bloodforged modifiers that are asked for are one target: an item gets one of them, and any will do (E.bloodTarget).
  const vialOnes = asked.filter(m => m.blood), others_ = asked.filter(m => !m.blood), mods = vialOnes.length ? others_.concat([E.bloodTarget(base, vialOnes, others_)]) : asked;
  if (start != null && (typeof start !== 'object' || Array.isArray(start))) throw Error('start must be an object');
  // (Such an entry on the starting item: the essence put it there, so it is crafted.)
  const there = m => flat(!base.mods.some(x => x.id === m.id) && E.formerMod(base, m.id, 0) ? {...m, crafted: true} : m);
  const keepers = start ? (start.keep || []).map(there) : [], junk = start ? (start.remove || []).map(there) : [];
  // start.unknown: modifiers of the starting item that are in no list of this base, [{side, fractured, crafted, desecrated, text}].
  // Each stays on the item as an unnamed modifier that holds its place (see README, "A modifier that the planner does not know").
  const others = start && start.unknown != null ? start.unknown : [];
  if (!Array.isArray(others) || others.some(o => !o || (o.side !== 'prefix' && o.side !== 'suffix') || ['fractured', 'crafted', 'desecrated'].some(k => o[k] != null && typeof o[k] !== 'boolean')))
    throw Error('start.unknown holds {side: "prefix" or "suffix", fractured, crafted, desecrated, text}');
  const unknown = others.map(o => ({type: o.side, fractured: o.fractured === true, crafted: o.crafted === true, des: o.desecrated === true, name: typeof o.text === 'string' ? o.text.slice(0, 300) : undefined}));
  const rarity = start ? start.rarity : 'normal';
  if (mode == null) mode = start ? 'finish' : 'custom';
  // A base that only comes as Rare (E.rareOnlyBase): nobody holds a Normal or a Magic one, so a craft on it needs a start that is Rare.
  if (kind && E.rareOnlyBase(kind.name) && rarity !== 'rare') return {ok: false, reason: 'invalid-item', detail: 'base_only_comes_as_rare', message: `${E.rareOnlyNote(kind.name)}. Give the Rare item to start from as start: {rarity: 'rare', keep, remove}.`};
  const conflict = E.findConflict(mods);
  if (conflict) return {ok: false, reason: 'conflicting-modifiers', conflict: conflict.map(m => m.id)};
  E.resetLedger();
  if (typeof serlesTriumph !== 'boolean') throw Error('serlesTriumph must be a boolean');
  if (typeof astridsCreativity !== 'boolean') throw Error('astridsCreativity must be a boolean');
  if ((serlesTriumph || astridsCreativity) && !E.canSocketAugment(base)) return {ok: false, reason: 'no-augment-socket'};
  if (typeof oneBase !== 'boolean') throw Error('oneBase must be a boolean');
  if (typeof leftovers !== 'boolean') throw Error('leftovers must be a boolean');
  if (typeof essencesBelowLevel !== 'boolean') throw Error('essencesBelowLevel must be a boolean');
  // The two augment runes as steps of the solver's plan: true (either, wherever that is cheaper), false (never), or by
  // default for the ones asked for and the ones the goal cannot do without.
  if (runeSteps != null && typeof runeSteps !== 'boolean') throw Error('runeSteps must be a boolean');
  const startRunes = start && start.runes ? start.runes.map(name => Object.keys(E.AUGMENT_RUNES).find(k => E.AUGMENT_RUNES[k] === name)) : [];
  if (startRunes.includes(undefined)) throw Error('start.runes holds names of augment runes: ' + Object.values(E.AUGMENT_RUNES).join(', '));
  if (startRunes.length && !E.canSocketAugment(base)) return {ok: false, reason: 'no-augment-socket'};
  if (atLeast != null && (!Number.isInteger(atLeast) || atLeast < 1 || atLeast > mods.length + keepers.length))
    throw Error('atLeast must be a whole number from 1 to the number of wanted modifiers');
  if (desChance != null && !(typeof desChance === 'number' && desChance > 0 && desChance <= 1)) throw Error('desChance must be a number above 0 and up to 1');
  // A wanted Bloodforged modifier (one that only a Bloodvial gives; several of them: any one will do, as an item gets one). bloodChance
  // is the caller's own chance that the Reforge gives one of those asked for (above 0, up to 1). Without it every modifier of the
  // vial is taken as equally likely. The vial needs a price: no price list has one (see README, Bloodvials).
  if (bloodChance != null && !(typeof bloodChance === 'number' && bloodChance > 0 && bloodChance <= 1)) throw Error('bloodChance must be a number above 0 and up to 1');
  const runes = {extraSuffix: serlesTriumph, extraCrafted: astridsCreativity, basePrice, startPrice, oneBase, desChance, ...(bloodChance != null ? {bloodChance} : {}), leftovers, atLeast, essencesBelowLevel, runeSteps, startRunes, ...(unknown.length ? {others: unknown} : {}), ...(kind ? {baseType: kind.name} : {})};
  if (start) {
    // The same checks the app makes before it plans a half-finished item.
    const flags = {corrupted: !!start.corrupted, sanctified: !!start.sanctified, mirrored: !!start.mirrored, unmodifiable: !!start.unmodifiable};
    // (A wanted modifier that is asked for by value is checked at the worst tier that has the value with quality: the item's level may
    // allow that one and not the tier that has the value by itself.)
    const q = E.craftQuality({base, kind, targets: mods, qualityTag}), loose = m => { const x = q && q.tag && m.minValue != null ? q.tiers.get(m.id + '|' + m.type) : null; return x && x.loose > x.strict ? E.flatten(base.mods.find(r => r.id === m.id && !r.des), x.loose) : m; };
    const invalid = E.finishInputError(keepers, junk, mods.map(loose), rarity, itemLevel, {...flags, ...runes, kind, jewel: !!base.jewel, canSocket: runeSteps !== false && E.canSocketAugment(base)});
    if (invalid) return {ok: false, reason: 'invalid-item', message: invalid};
  }
  const C = E.planContext(base, keepers, junk, mods, itemLevel, rarity, mode, runes);
  C.league = league; if (qualityTag) C.qualityTag = qualityTag;
  // A target that can never come onto this item is refused here, with the reason, instead of being searched for.
  // (One that is asked for by value is the solver's to judge: with the quality a worse tier may do, see solverPlanOf.)
  const stuck = C.targets.filter(t => !t.isKeeper && t.minValue == null && !E.targetReachable(C, t));
  if (stuck.length) return {ok: false, reason: 'target-cannot-roll',
    targets: stuck.map(t => ({id: t.id, name: t.name, tier: t.tierLabel, needsItemLevel: t.ilvl})),
    message: stuck.map(t => t.ilvl > itemLevel
      ? `${t.name} (${t.tierLabel}) needs item level ${t.ilvl}; this item is level ${itemLevel}, and no essence${essencesBelowLevel ? '' : ' within its level'}${E.markToolsFor(base).upgrading && itemLevel <= E.MARK_GRADES.upgrading.maxItemLvl ? ' or Upgrading Forgemark' : ''} gives it.`
      : `${t.name} (${t.tierLabel}) cannot roll on a ${base.name}, and no modelled tool adds it.`).join(' ')};
  // A last check of the starting item against the rule functions themselves, with the limits that its own runes give: those named
  // in start.runes, and any it must have to hold what it holds.
  const own = E.context.startRunesOf(C), has = r => own.includes(r);
  if (start && E.simStateError(C.start, E.context.limitsWith(base, has('serles') || serlesTriumph, has('astrids') || astridsCreativity, kind)))
    return {ok: false, reason: 'invalid-item', message: `That is not an item a ${base.name} can be: too many modifiers on one side, or two that cannot be on one item.`};
  const solved = solver === false ? undefined : solverAnswer(E, C, seed, solver || {});
  // A Bloodforged modifier: the tested strategies know no Bloodvials, so they have no plan for it. The solver's answer stands alone.
  const bled = E.craftBloodWanted(C);
  if (bled) return JSON.parse(JSON.stringify({ok: false, reason: 'needs-a-bloodvial', base: base.name, ...(kind ? {baseType: kind.name} : {}), itemLevel, league,
    message: `${bled.name}: a Bloodforged modifier comes from the Reforge of a Bloodmark alone, and only the order worked out per craft plans with a Bloodvial: see solver.`,
    targets: C.targets.filter(t => !t.isKeeper).map(m => ({id: m.id, name: m.name, type: m.type, tier: m.tierLabel, ...(m.anyOf ? {anyOf: m.anyOf} : {}), ...(m.blood ? {bloodvials: m.blood} : {})})),
    solver: solved, solverSha256: E.solverSha256, goal: E.craftGoal(C), engineSha256: E.engineSha256, dataSha256: E.dataSha256, factsSha256: E.factsSha256}));
  // A value that no tier has without quality: the tested strategies know no catalysts, so they have no plan for it. The solver's answer stands alone.
  const needs = C.targets.filter(t => t.valueNeedsQuality);
  if (needs.length) return JSON.parse(JSON.stringify({ok: false, reason: 'value-needs-quality', base: base.name, ...(kind ? {baseType: kind.name} : {}), itemLevel, league,
    message: `${needs.map(t => t.name).join(' and ')}: no tier has that value by itself. Only quality (catalysts on a ring or amulet) can make it, and only the order worked out per craft plans with it: see solver.`,
    targets: mods.map(m => ({id: m.id, name: m.name, type: m.type, tier: m.tierLabel, ...(m.minValue != null ? {minValue: m.minValue} : {}), ...(m.bone ? {bone: true} : {})})),
    solver: solved, solverSha256: E.solverSha256, goal: E.craftGoal(C), engineSha256: E.engineSha256, dataSha256: E.dataSha256, factsSha256: E.factsSha256}));
  // One that has to be fractured: the tested strategies cannot aim for that. The solver's answer stands alone.
  const toLock = C.targets.filter(t => t.mustFracture);
  if (toLock.length) return JSON.parse(JSON.stringify({ok: false, reason: 'needs-a-fractured-modifier', base: base.name, ...(kind ? {baseType: kind.name} : {}), itemLevel, league,
    message: `${toLock.map(t => t.name).join(' and ')}: to be fractured on the finished item. Only the order worked out per craft can aim for that: see solver.`,
    targets: mods.map(m => ({id: m.id, name: m.name, type: m.type, tier: m.tierLabel, ...(m.minValue != null ? {minValue: m.minValue} : {}), ...(m.mustFracture ? {mustFracture: true} : {})})),
    solver: solved, solverSha256: E.solverSha256, goal: E.craftGoal(C), engineSha256: E.engineSha256, dataSha256: E.dataSha256, factsSha256: E.factsSha256}));
  // The tested strategies know no sockets: they take a rune to be on every item or on none. For an item that has one they take it
  // to be there. (They work on that one item and never start over, so a fresh base, which has none, does not come up.)
  const more = (has('serles') && !serlesTriumph) || (has('astrids') && !astridsCreativity);
  const CS = !more ? C : Object.assign(E.planContext(base, keepers, junk, mods, itemLevel, rarity, mode, {...runes, extraSuffix: serlesTriumph || has('serles'), extraCrafted: astridsCreativity || has('astrids')}), {league});
  const result = E.autoSimulate(CS, {seed, ...search});
  const choice = result.best || result.bestConditional || null;
  const recipeHtml = E.buildPolicyPlan(CS, choice);
  const summary = choice && {label: choice.S && choice.S.label, qualified: !!choice.qualified,
    conditional: !result.best, successRate: choice.rate, meanCostExalted: choice.mean,
    completedTrials: choice.completedTrials, counts: choice.counts,
    // Every trial, not just completed ones: callers that cost a recipe below 100% completion need what the
    // unfinished trials spent and why they stopped. meanCostExalted stays the completed-trial mean only.
    // statusBuckets splits trials, spend, currency counts and reasons by status (completed, conditional, failed,
    // censored, unresolved), so a failed trial that used up its base is never mixed with a censored one.
    costBasis: choice.costBasis, trials: choice.n, excludedTrials: choice.excludedTrials,
    trialStatuses: choice.statuses, reasonCounts: choice.reasonCounts, statusBuckets: choice.byStatus,
    completedCostExalted: choice.completedCost, totalSpentExalted: choice.totalSpent,
    excludedCostExalted: choice.excludedCost, excludedCounts: choice.excludedCounts,
    p10CostExalted: choice.p10, medianCostExalted: choice.median, p90CostExalted: choice.p90};
  // JSON round trip: callers get plain data, not objects tied to the engine's VM context.
  const shown = m => ({id: m.id, name: m.name, type: m.type, tier: m.tierLabel, ...(m.crafted ? {crafted: true} : {}), ...(m.fractured ? {fractured: true} : {}), ...(m.bone ? {bone: true} : {})});
  return JSON.parse(JSON.stringify({ok: !!(choice && choice.qualified), reason: choice ? undefined : 'no-reliable-strategy', base: base.name, ...(kind ? {baseType: kind.name} : {}), itemLevel, league,
    targets: mods.map(m => ({id: m.id, name: m.name, type: m.type, tier: m.tierLabel, ...(m.minValue != null ? {minValue: m.minValue} : {}), ...(m.bone ? {bone: true} : {})})),
    start: start ? {rarity, keep: keepers.map(shown), remove: junk.map(shown)} : undefined,
    strategy: summary, budgetExalted: E.finalBudget(), recipeHtml,
    // What the numbers rest on: 'community' weights (Craft of Exile's) or 'placeholder' (none known for this base),
    // and every assumption the plan makes, as plain sentences.
    oddsBasis: E.weightsKnown(base) ? 'community' : 'placeholder', caveats: choice ? E.oddsCaveats(C, choice.policy) : E.oddsCaveats(C, null),
    basePriceExalted: C.basePrice == null ? undefined : C.basePrice,
    startPriceExalted: C.startPrice == null ? undefined : C.startPrice,
    solver: solved, solverSha256: E.solverSha256,
    // The goal as set (how many of the wanted modifiers, which are a must, whether others may stay), and what the
    // staged strategy does about it: it always aims for every wanted modifier and removes everything else.
    goal: E.craftGoal(C), goalNote: E.craftGoalNote(C, 'staged'),
    engineSha256: E.engineSha256, dataSha256: E.dataSha256, factsSha256: E.factsSha256}));
}

// The solver's answer, or what went wrong: a fault in the solver must never take the staged plan down with it.
function solverAnswer(E, C, seed, options) {
  try { return solverSummary(E, C, seed, options); }
  catch (error) { return {ok: false, reason: 'error', detail: String(error && error.message || error)}; }
}
// The solver's answer for one craft, as plain data.
function solverSummary(E, C, seed, {trials = 400, maxStates, maxBytes, maxMs = 20000, simMs = 3000, sensitivity = false, sensitivityMs = 20000, guessed = false, compare = null, simple = true} = {}) {
  const plan = E.solvePlan(C, {...(maxStates ? {maxStates} : {}), ...(maxBytes > 0 ? {maxBytes} : {}), ...(maxMs > 0 ? {maxMs} : {}), guessed, simple});
  if (!plan.ok) return {ok: false, reason: plan.reason, detail: plan.detail, ...(plan.fracture ? {fracture: plan.fracture} : {}), positions: plan.positions, leftOut: plan.leftOut, goal: plan.goal, goalNote: plan.goalNote};
  const sim = trials > 0 ? E.solverSimulate(C, plan.solution, trials, seed, simMs > 0 ? {maxMs: simMs} : {}) : null;
  // What the played-out average says about the solver's number: the margin (two standard errors), whether the two
  // agree, and when they do not, why (verdict and note; "cut-short" means only that the limits of time or of steps
  // cut tries off, which says nothing against the plan).
  const check = sim ? E.solverCheck(plan.expected, sim, () => E.solverSpread(plan.solution)) : null;
  // Which prices decide the plan. That solves the craft again for every tool, so it has a time limit of its own (sensitivityMs, 0 for
  // none); sensitivityLeftOut names the tools there was no time for.
  const moved = sensitivity ? E.solverSensitivity(plan.solution, {maxMs: sensitivityMs, ...(maxStates ? {maxStates} : {})}) : null;
  return {ok: true, expectedExalted: plan.expected, calculatedExalted: plan.calculated, weighed: plan.weighed, positions: plan.positions, conditional: plan.conditional,
    simulated: sim && {asked: sim.asked, trials: sim.trials, completed: sim.completed, cut: sim.cut, allFinished: sim.allFinished,
      meanExalted: sim.mean, standardErrorExalted: sim.standardError, marginExalted: check.margin, reasons: sim.reasons, counts: sim.counts,
      agrees: check.agrees, verdict: check.verdict, note: check.note},
    tools: plan.tools, priceSources: plan.priceSources, guessedPrices: plan.guessedPrices, reliable: plan.reliable,
    leftOut: plan.leftOut, builtinPrices: plan.builtinPrices, notModelled: plan.notModelled, whittling: plan.whittling, quality: plan.quality, searchFinished: plan.converged, provenCheapest: plan.provenCheapest,
    // (least: no plan costs less than this, by the planner's averages; null where nobody knows. memory: what the search could keep, what it did, and whether that was too little for something.)
    least: plan.least, memory: plan.memory,
    // (simple: the plan is not the cheapest that was found: it costs a little more and asks less of the player. Absent where it is the cheapest.)
    simple: plan.simple,
    // (marksLimited: the marks per item that the search allowed, where the game sets no limit and more could make a cheaper plan.)
    marksLimited: plan.marksLimited, cheapestWithinMarks: plan.cheapestWithinMarks, marksAsked: plan.marksAsked, marksPerItem: plan.marksPerItem,
    // (marksUntried: marks that the rules also allow on a wanted modifier, which the search does not try. Then nothing is proven and least is null.)
    marksUntried: plan.marksUntried, cheapestButForMarks: plan.cheapestButForMarks,
    oddsBasis: plan.oddsBasis, caveats: plan.caveats, goal: plan.goal, goalNote: plan.goalNote, startOver: plan.startOver, desecration: plan.desecration,
    // (How many of each tool a finished craft uses on average, restarts included: the README has named it since the list of steps was rebuilt.)
    steps: plan.steps, expectedCounts: plan.expectedCounts, sensitivity: moved ? [...moved] : undefined, sensitivityLeftOut: moved ? [...moved.left] : undefined,
    compare: compare ? E.solverCompare(plan.solution, compare, {...(maxMs > 0 ? {maxMs} : {}), ...(maxStates ? {maxStates} : {})}).map(({solution, ...rest}) => rest) : undefined};
}

module.exports = {createEngine, planItem, sources};
