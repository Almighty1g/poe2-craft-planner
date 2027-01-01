/* PoE2 Craft Planner engine: crafting rules, odds, costs and the strategy simulator.
 * No DOM access. Loaded by renderer/index.html (after data.js and client-facts.js) and by engine.cjs in Node.
 * The UI may update PRICES in place (live or typed-in prices). */
// CLIENT_FACTS (client-facts.js) holds what is read straight from the game client: the Standard-only
// list and the minimum modifier levels. Fail loudly rather than run on missing or stale constants.
if(typeof CLIENT_FACTS==="undefined") throw new Error("client-facts.js must be loaded before craft-engine.js");
/* ===================== ORB & OMEN MECHANICS (patch 1.0) ===================== */
/* Reference: each entry is what the currency/omen does to an item. Used to build steps. */
const ORBS = {
  transmute:{av:"both",n:"Orb of Transmutation",e:"🔵",d:"Normal → Magic, adds 1 random affix"},
  augment:{av:"both",n:"Orb of Augmentation",e:"🔷",d:"Adds 1 affix to a Magic item"},
  regal:{av:"both",n:"Regal Orb",e:"🟡",d:"Magic → Rare, adds 1 random affix"},
  alch:{av:"both",n:"Orb of Alchemy",e:"🟠",d:"Normal or Magic → Rare with 4 random affixes (a Magic item's current affixes are not kept)"},
  exalt:{av:"both",n:"Exalted Orb",e:"⭐",d:"Adds 1 random affix to a Rare item"},
  chaos:{av:"both",n:"Chaos Orb",e:"🌀",d:"Removes 1 random affix and adds 1 random affix"},
  annul:{av:"both",n:"Orb of Annulment",e:"🟣",d:"Removes 1 random affix"},
  divine:{av:"both",n:"Divine Orb",e:"💠",d:"Re-rolls the numeric values of existing affixes"},
  essence:{av:"both",n:"Essence",e:"🟢",d:"Magic → Rare, guaranteeing one specific modifier"},
  fracture:{av:"both",n:"Fracturing Orb",e:"🔒",d:"Permanently locks one random fracturable affix (Rare with ≥4 fracturable affixes; desecrated affixes can't be fractured)"},
  artificer:{av:"both",n:"Artificer's Orb",e:"🔩",d:"Adds an Augment Socket to a Martial Weapon, wand, staff or Armour"},
  vaal:{av:"both",n:"Vaal Orb",e:"🔴",d:"Corrupts the item (random, irreversible outcome)"},
  // Greater / Perfect variants — same action, but enforce a MINIMUM modifier level (= higher tiers)
  gexalt:{av:"both",n:"Greater Exalted Orb",e:"🌟",d:"Adds 1 random affix with modifier level 35+ (cuts low tiers; no tier guarantee). Needs item level 35+"},
  pexalt:{av:"both",n:"Perfect Exalted Orb",e:"✨",d:"Adds 1 random affix with modifier level 50+ (cuts low tiers; NOT a top-tier guarantee). Needs item level 50+"},
  gregal:{av:"both",n:"Greater Regal Orb",e:"🌟",d:"Magic → Rare, adds 1 affix with modifier level 35+"},
  pregal:{av:"both",n:"Perfect Regal Orb",e:"✨",d:"Magic → Rare, adds 1 affix with modifier level 50+"},
  gchaos:{av:"both",n:"Greater Chaos Orb",e:"🌟",d:"Removes 1 random affix and adds 1 with modifier level 35+"},
  pchaos:{av:"both",n:"Perfect Chaos Orb",e:"✨",d:"Removes 1 random affix and adds 1 with modifier level 50+"},
  gaug:{av:"both",n:"Greater Orb of Augmentation",e:"🌟",d:"Adds 1 affix to a Magic item with modifier level 44+"},
  paug:{av:"both",n:"Perfect Orb of Augmentation",e:"✨",d:"Adds 1 affix to a Magic item with modifier level 70+"},
  gtransmute:{av:"both",n:"Greater Orb of Transmutation",e:"🌟",d:"Normal → Magic, adds 1 affix with modifier level 44+"},
  ptransmute:{av:"both",n:"Perfect Orb of Transmutation",e:"✨",d:"Normal → Magic, adds 1 affix with modifier level 70+"},
  hinekora:{av:"both",n:"Hinekora's Lock",e:"🔮",d:"Foresight — shows the result of the NEXT currency used on the item before you commit. Looking is free. The Lock is used up as soon as the item is changed in any way, so a shown result can only be avoided by changing the item with something else"}
};
const OMENS = {
  sin_exalt:{av:"both",n:"Omen of Sinistral Exaltation",d:"next Exalted Orb adds only a PREFIX"},
  dex_exalt:{av:"both",n:"Omen of Dextral Exaltation",d:"next Exalted Orb adds only a SUFFIX"},
  sin_coronation:{av:"standard",n:"Omen of Sinistral Coronation",d:"while active in your inventory, your next Regal Orb adds only prefix modifiers"},
  dex_coronation:{av:"standard",n:"Omen of Dextral Coronation",d:"while active in your inventory, your next Regal Orb adds only suffix modifiers"},
  greater_exalt:{av:"both",n:"Omen of Greater Exaltation",d:"next Exalted Orb adds TWO affixes"},
  homog_exalt:{av:"standard",n:"Omen of Homogenising Exaltation",d:"LEGACY — disabled from dropping since 0.4 (old copies still work): next Exalted Orb adds a mod of the same type as an existing one"},
  sin_annul:{av:"both",n:"Omen of Sinistral Annulment",d:"next Annulment removes only a PREFIX"},
  dex_annul:{av:"both",n:"Omen of Dextral Annulment",d:"next Annulment removes only a SUFFIX"},
  greater_annul:{av:"standard",n:"Omen of Greater Annulment",d:"next Annulment removes TWO affixes"},
  whittle:{av:"both",n:"Omen of Whittling",d:"next Chaos Orb removes the LOWEST-level affix"},
  sin_erase:{av:"both",n:"Omen of Sinistral Erasure",d:"next Chaos Orb removes a PREFIX (then adds a random one)"},
  dex_erase:{av:"both",n:"Omen of Dextral Erasure",d:"next Chaos Orb removes a SUFFIX (then adds a random one)"},
  sin_cryst:{av:"both",n:"Omen of Sinistral Crystallisation",d:"next Alloy, Perfect or Corrupted Essence removes only a PREFIX"},
  dex_cryst:{av:"both",n:"Omen of Dextral Crystallisation",d:"next Alloy, Perfect or Corrupted Essence removes only a SUFFIX"},
  blessed:{av:"both",n:"Omen of the Blessed",d:"next Divine Orb re-rolls only the IMPLICIT modifiers"},
  sanctify:{av:"both",n:"Omen of Sanctification",d:"next Divine Orb on a Rare SANCTIFIES it: each mod's CURRENT value is multiplied by 78–122% (1.0 range; not a fresh roll), then the item is LOCKED from further crafting"},
  // Abyss / desecration omens (used at the Well of Souls)
  ab_echoes:{av:"both",n:"Omen of Abyssal Echoes",d:"activate BEFORE revealing: the next reveal lets you reroll the three desecrated options once"},
  ab_light:{av:"both",n:"Omen of Light",d:"next Orb of Annulment removes ONLY a Desecrated modifier (use it together with an Annulment) — then you can desecrate again"},
  sin_necro:{av:"both",n:"Omen of Sinistral Necromancy",d:"next Desecration adds only PREFIX modifiers"},
  dex_necro:{av:"both",n:"Omen of Dextral Necromancy",d:"next Desecration adds only SUFFIX modifiers"},
  om_liege:{av:"both",n:"Omen of the Liege",d:"next WEAPON or JEWELLERY desecration guarantees a random Amanamu modifier"},
  om_sovereign:{av:"both",n:"Omen of the Sovereign",d:"next WEAPON or JEWELLERY desecration guarantees a random Ulaman modifier"},
  om_blackblood:{av:"both",n:"Omen of the Blackblooded",d:"next WEAPON or JEWELLERY desecration guarantees a random Kurgal modifier"}
};
/* Abyssal bones — desecrate a Rare item by slot; tiers gate item/mod level. Names match the price feed. */
const BONES = {
  weapon:{slot:"Weapon / Quiver", bone:"Jawbone"},
  armour:{slot:"Armour", bone:"Rib"},
  jewellery:{slot:"Amulet / Ring / Belt", bone:"Collarbone"},
  jewel:{slot:"Jewel", bone:"Cranium"}
};
const BONE_TIERS = {
  Gnawed:"works on ilvl ≤64 items (campaign / early maps)",
  Preserved:"works on any item — the endgame workhorse",
  Ancient:"minimum modifier level 40; the currency's drop level is not the target item's requirement"
};
const FACTIONS = {
  any:{name:"Any (no targeting)", omen:null, desc:"reveal pulls from all three pools"},
  amanamu:{name:"Amanamu · defensive", omen:"om_liege", desc:"life & defences"},
  ulaman:{name:"Ulaman · offensive", omen:"om_sovereign", desc:"crit chance & added elemental damage"},
  kurgal:{name:"Kurgal · ailments", omen:"om_blackblood", desc:"poison / bleed / ignite scaling — the niche damage-over-time pool"}
};
function slotKeyOf(name){
  const n=name.toLowerCase();
  if(/jewel/.test(n)) return "jewel";
  if(/ring|amulet|belt/.test(n)) return "jewellery";
  if(/quiver|bow|crossbow|wand|sceptre|staff|stave|sword|axe|mace|spear|dagger|claw|flail|focus/.test(n)) return "weapon";
  return "armour";
}
/* ONE cost model. The simulator records a per-currency ledger; the recipe and shopping list read those
   quantities at the same prices. A separate desecration allowance prices one explicit attempt.
   The user's own prices win, then live ones; without either, these fallbacks (in Exalted) are used. Items with neither
   (most omens, essences, bones) get a nominal guess and are listed under the budget as unpriced. */
const FALLBACK_EX={"Exalted Orb":1,"Greater Exalted Orb":4.5,"Perfect Exalted Orb":862,"Orb of Annulment":220,
  "Orb of Transmutation":0.4,"Regal Orb":1.5,"Divine Orb":375,"Vaal Orb":3,"Fracturing Orb":20,"Chaos Orb":0.6};
const FALLBACK_DATE="3 December 2026";   // when FALLBACK_EX was last set; shown with every plan that uses it
const GUESS_EX={omen:2, ess:6, bone:0};
let priceGaps=new Set(), priceZero=new Set();   // no price anywhere; and, of those, the ones with no guess either (counted as 0)
function keyName(k){
  const i=k.indexOf(":"), kind=k.slice(0,i), key=k.slice(i+1);
  return {kind, key, name: kind==="orb"?ORBS[key].n : kind==="omen"?OMENS[key].n : key};
}
// Where a price comes from: "manual", "live", "builtin" (dated fallback), "guess" (no price at all), or "unit".
function priceSource(name){
  if(name==="Exalted Orb") return "unit";
  if(typeof PRICES!=="undefined" && PRICES.loaded && PRICES.byName[name]!=null) return ((PRICES.meta||{})[name]||{}).source||"unknown";
  return name in FALLBACK_EX?"builtin":"guess";
}
function ageText(ms){
  if(!(ms>=0)) return "unknown age";
  const m=Math.floor(ms/60000);
  if(m<1) return "just now";
  if(m<60) return `${m} min old`;
  const h=Math.floor(m/60);
  if(h<48) return `${h} hour${h===1?"":"s"} old`;
  return `${Math.floor(h/24)} days old`;
}
// One plain line saying where the prices behind these items came from. The oldest live price sets the age shown.
function priceSourceNote(names,now){
  now=now==null?Date.now():now;
  const by={}; for(const n of new Set(names)) (by[priceSource(n)]=by[priceSource(n)]||[]).push(n);
  const list=a=>a.map(escapeHTML).join(", "), out=[];
  if(by.manual) out.push(`your own price: ${list(by.manual)}`);
  if(by.live){
    const ts=by.live.map(n=>PRICES.meta[n].ts), oldest=ts.every(t=>t>0)?Math.min(...ts):NaN, age=now-oldest;
    out.push(`live from poe.ninja (${ageText(age)}): ${list(by.live)}${age>864e5?" <b>⚠ over a day old</b>":""}`);
  }
  if(by.unknown) out.push(`unknown source: ${list(by.unknown)}`);
  if(by.builtin) out.push(`<b>⚠ built-in estimate from ${FALLBACK_DATE}, may be far off</b>: ${list(by.builtin)}`);
  if(by.guess) out.push(`<b>⚠ no price, rough guess</b>: ${list(by.guess)}`);
  return out.length?`Prices (${escapeHTML(PRICES.league)}) — ${out.join(" · ")}.`:"";
}
function unitPrice(name, kind){
  if(typeof PRICES!=="undefined" && PRICES.loaded && PRICES.byName[name]!=null) return PRICES.byName[name];
  if(name in FALLBACK_EX) return FALLBACK_EX[name];
  priceGaps.add(name);
  if(!(GUESS_EX[kind]>0)) priceZero.add(name);
  return GUESS_EX[kind]||0;
}
let extraTally={};     // finishing + desecration spend that the auto-simulator doesn't play out
let STRAT=null, SIMRES=null;   // the auto-simulator's winning strategy + its results (null → analytic plan only)
function resetLedger(){ craftTally={}; extraTally={}; priceGaps=new Set(); priceZero=new Set(); }
function spendExtra(k,q){ ledgerAdd(extraTally,k,q); return spend(k,q); }
// Simulation counts and percentiles describe the same completed-trial population. Aborted trials are
// reported separately; dividing all trial spend by successes would assume free replacement items.
function finalBudget(){
  if(SIMRES && (SIMRES.ok || SIMRES.completedTrials || SIMRES.conditional)){
    craftTally=ledgerMerge(ledgerMerge({},SIMRES.counts),extraTally);
  }
  return ledgerCost();
}
// Price a separate deterministic allowance, currently one desecration attempt.
function spend(k, qty){
  if(!(qty>0)) return 0;
  T(k,qty);
  const {kind,name}=keyName(k), c=qty*unitPrice(name,kind);
  return c;
}
// A ledger = expected currency counts by key ("orb:annul", "omen:sin_exalt", "ess:<name>", "bone:<name>").
// craftTally IS the plan's ledger: the budget, the shopping list and the simulator mean are all priced from it.
function ledgerAdd(L,k,q){ if(q>0) L[k]=(L[k]||0)+q; return L; }
function ledgerMerge(L,M,f){ f=f==null?1:f; for(const k in M) ledgerAdd(L,k,M[k]*f); return L; }
function ledgerPrice(L){ let c=0; for(const k in L){ const {kind,name}=keyName(k); c+=L[k]*unitPrice(name,kind); } return c; }
function ledgerCost(){ return ledgerPrice(craftTally); }
function budgetNote(){
  const optional="The selected policy's fracture actions are included when used. Optional Divines, Sanctification, corruption and Hinekora's Lock are excluded. A desecration is priced as one attempt; its success chance and retry cost are unknown. Base items and replacement items are not priced.";
  // An unpriced tool is not free: one with no guess either (bones, runes) is counted as 0 and the note says so.
  const guessed=[...priceGaps].filter(n=>!priceZero.has(n)), zero=[...priceZero];
  return (guessed.length?`No price for: ${guessed.join(", ")} — those use a rough guess. `:"")
    + (zero.length?`No price and no guess for: ${zero.join(", ")} — counted as 0, so the real cost is higher. `:"") + optional;
}

/* shopping-list tally — build functions add to this; renderPlan shows it. Keys like "orb:exalt" / "omen:sin_exalt". */
let craftTally={};
const T=(k,q)=>{ if(q>0) craftTally[k]=(craftTally[k]||0)+q; };

function shoppingListHTML(){
  const entries=Object.entries(craftTally).filter(([,v])=>v>0).sort((a,b)=>b[1]-a[1]);
  if(!entries.length) return "";
  // Priced exactly like the budget: same ledger (craftTally), same unitPrice() (yours, else live, else fallback).
  const tag={manual:["","your price"," ✏️"],live:["","live price",""],unit:["","the unit prices are measured in",""],unknown:[" na","unknown source"," est."],
    builtin:[" na",`built-in estimate from ${FALLBACK_DATE}`," est."],guess:[" na","no price available — rough guess"," ?"]};
  let stockEx=0;
  const rows=entries.map(([k,v])=>{
    const {kind,key,name}=keyName(k); const qty=Math.ceil(v-1e-9);
    const label = kind==="orb" ? `${ORBS[key].e} ${ORBS[key].n}` : kind==="omen" ? `🃏 ${OMENS[key].n}` : kind==="ess" ? `🟢 ${key}` : kind==="rune" ? `🔷 ${key}` : kind==="flux" ? `💧 ${key}` : `🦴 ${key}`;
    const unit=unitPrice(name,kind), [cls,why,mark]=tag[priceSource(name)]||tag.unknown;
    stockEx+=unit*qty;
    const priceHtml=`<span class="price${cls}" title="${why}">≈ ${costDisp(unit*qty)}${mark}</span>`;
    return `<label class="shopitem"><input type="checkbox"><span class="qty">×${qty}</span><span>${label}</span>${priceHtml}</label>`;
  }).join("");
  const total=`<div class="shoptotal">Listed currency estimate: ≈ <b>${costDisp(ledgerCost())}</b> <span style="color:var(--muted);font-size:12.5px">(= the plan's currency estimate) · stocking the rounded-up amounts ≈ ${costDisp(stockEx)}</span></div>`;
  const foot = priceSourceNote(entries.map(([k])=>keyName(k).name));
  return `<div class="shoplist"><h4>🛒 Shopping list <span style="color:var(--muted);font-weight:400">— rough amounts to stock before you start</span></h4>${rows}${total}
    <p class="legend" style="margin-top:8px">Quantities are averages over completed simulated trials, rounded up; any separate desecration allowance covers one attempt. Unfinished trials and replacement items are excluded. These quantities are not a success guarantee. ${foot}</p></div>`;
}


const PRICES={loaded:false, byName:{}, meta:{}, rates:{}, display:"exalted", league:"Conquerors of Wraeclast", ts:0};
const escapeHTML=x=>String(x==null?"":x).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));

// Essences that GUARANTEE this target: a single fixed outcome (not one of several random
// alternatives) whose rolled tier is at least as good as the tier the player asked for.
// kind "u" = Magic→Rare upgrade (normal/Lesser/Greater), "r" = Rare-item replace (Perfect/corrupted:
// removes a random mod first). Picks the cheapest qualifying one (lowest mod level that still satisfies).
function essFor(mod,ti,kind){
  const ok=(mod.ess||[]).filter(e=>e.kind===kind && !e.alt && e.ti!=null && e.ti<=ti);
  return ok.length ? ok.reduce((a,e)=>e.lvl<a.lvl?e:a) : null;
}
function flatten(mod,ti){
  if(!Number.isInteger(ti) || !mod.tiers[ti]) return {id:mod.id,type:mod.type,name:mod.name,
    tierIdx:-1,tierLabel:"Unresolved",unresolved:true,tiers:mod.tiers,des:!!mod.des,groups:mod.groups||[]};
  const tier=mod.tiers[ti];
  const up=essFor(mod,ti,"u"), rp=essFor(mod,ti,"r");
  return {id:mod.id, type:mod.type, tags:mod.tags,
          essence:up?up.n:null, essTi:up?up.ti:null, essTier:up?mod.tiers[up.ti].t:null,              // Magic→Rare guarantee
          replEssence:rp?rp.n:null, replEssTi:rp?rp.ti:null, replEssTier:rp?mod.tiers[rp.ti].t:null, // Rare-item replace guarantee
          essLevel:up||rp?Math.min(up?up.lvl:Infinity,rp?rp.lvl:Infinity):null,                       // the lower modifier level of the two
          name:tier.val, weight:tier.weight, ilvl:tier.ilvl,
          tierLabel:tier.t, tierIdx:ti, tiers:mod.tiers,
          des:!!mod.des, faction:mod.faction||null, groups:mod.groups||[], ...(mod.blood?{blood:mod.blood}:{}),...(mod.tree?{tree:true}:{})};      // (blood: a Bloodforged modifier, with the vials that give it. tree: treeOnly)
}

// ---------- entries that are gone ----------
// A modifier that rolls and that an essence gives too used to stand twice in the list, once for each. It is one entry now (join_doubles
// in build_data.py), and the essence notes the entry it had: was, [id, number of the tier]. This is what such an entry, at that tier,
// is today: {mod, ti}, or null for an id that never was one. (ti: -1 when the tier was left open.)
function formerMod(base,id,ti){
  const mod=base.mods.find(m=>(m.ess||[]).some(e=>e.was && e.was[0]===id)); if(!mod) return null;
  const e=mod.ess.find(e=>e.was && e.was[0]===id && e.was[1]===ti); return {mod,ti:e?e.ti:-1};
}
// A modifier that a patch has made another one, under an id of its own (changed in data.js: the id it had, its text then, what gives it): the sentence for a saved craft that still names
// the old one, and the new one's id; null for any other id. It is never taken for the new one without a word: the player did not ask for that.
function changedMod(base,id){
  const mod=base.mods.find(m=>m.changed && m.changed[0]===id); if(!mod) return null; const [,was,by]=mod.changed;
  return {id:mod.id,text:`This craft asks for “${was}” from ${by}. A patch has changed that: ${by} now gives “${mod.tiers[0].val}”. Pick the new one if you want it, or ignore the line.`};
}
// A saved craft (captureCraft in index.html) with today's entries: the same goal from the same item. The craft itself when it has none
// that is gone. What was on the item under the essence's entry is crafted. With both entries in it, one on the item to go and the
// other to add, it is one modifier that is there and is wanted better ("up"). The tab "all T1" has no tiers to choose, and the essence's
// numbers are not the T1 of the one entry: such a craft opens in the tab that has them.
function currentCraft(c,base){
  if(!c || !base || !Array.isArray(c.picks)) return c;
  const known=id=>base.mods.some(m=>m.id===id), now=(id,ti)=>known(id)?null:formerMod(base,id,ti), today=id=>{ const f=now(id,-1); return f?f.mod.id:id; };
  const issues=c.importState && Array.isArray(c.importState.issues)?c.importState.issues:[];
  if(![...c.picks.map(p=>p&&p.id),...issues.flatMap(x=>[x.resolution,...(Array.isArray(x.candidates)?x.candidates:[])])].some(id=>now(id,-1))) return c;
  const picks=c.picks.map(p=>{ const f=p&&now(p.id,p.ti); if(!f) return p; const on=["keep","junk","up"].includes(p.role); return Object.assign({},p,{id:f.mod.id,ti:f.ti},on?{crafted:true}:{},p.role==="up"?{want:now(p.id,p.want).ti}:{}); });
  const one=picks.filter((p,i)=>!(p && p.role==="add" && picks.some((q,k)=>k!==i && q && q.id===p.id && q.role==="junk")))
    .map(p=>{ const add=p && p.role==="junk"?picks.find(q=>q && q!==p && q.id===p.id && q.role==="add"):null; return add?Object.assign({},p,{role:"up",want:add.ti},add.must!=null?{must:add.must}:{}):p; });
  return Object.assign({},c,{picks:one,mode:c.mode==="perfect"?"custom":c.mode},
    c.importState?{importState:Object.assign({},c.importState,{issues:issues.map(x=>Object.assign({},x,{resolution:today(x.resolution)},Array.isArray(x.candidates)?{candidates:[...new Set(x.candidates.map(today))]}:{}))})}:{});
}
// ---------- an ordinary modifier through a bone ----------
// A reveal at the Well of Souls can offer a modifier of the item's ordinary list, and the item then has it as a desecrated one. Three
// of the owner's items have one: "{ Desecrated Suffix Modifier "of Archaeology" (Tier: 1) } 17(15-18)% increased Rarity of Items
// found" on an amulet, the plain rarity suffix of amulets; flat fire damage on a ring; critical damage on another amulet.
// So a bone can give any wanted modifier that the base rolls, and the goal is the set of modifiers on the finished item, not how each came:
// an ordinary wanted modifier is satisfied by itself and by its desecrated self (simSatisfies). Which wanted modifiers a bone may give is
// worked out per craft (boneCandidates), and the search decides for which one a reveal goes, and when (craft-solver.js).
// On an item the desecrated one is the id of the ordinary one with des: true. As a desecrated modifier it is not crafted, cannot be
// fractured, no essence gives it, and no lich omen names it (those guarantee a lord's modifier). How often a reveal offers it is not
// published: the chance is the player's own, as for every desecrated modifier (C.desChance).
// bone: true on a wanted modifier is the player's choice "keep the bone for this one": no other wanted modifier is then taken from a
// bone. It still counts however it comes. On a modifier of the starting item it says that the item has it as a desecrated one (sMod).
function flattenBone(mod,ti){ return Object.assign(flatten(mod,ti),{bone:true}); }
// Is this desecrated modifier (a wanted one, or one on an item) an ordinary modifier of the base that came through a bone?
function boneOrdinary(base,m){ return !!m && !!m.des && !m.unrevealed && !m.unknown && !base.mods.some(x=>x.id===m.id && x.des) && base.mods.some(x=>x.id===m.id && !x.des && x.type===m.type); }

// Two mods sharing ANY mod group can't be on one item — return the offending pair (or null).
// Groups are checked across both affix sides and every group a mod belongs to.
// (Two Bloodforged modifiers that are asked for are no conflict: an item gets one of them, and either will do. See bloodTarget.)
function findConflict(mods){
  const seen={}, either=(a,b)=>!!a.blood && !!b.blood && !a.isKeeper && !b.isKeeper;
  for(const m of mods){
    for(const g of (m.groups||[])){ if(seen[g] && seen[g]!==m && !either(seen[g],m)) return [seen[g],m]; }
    for(const g of (m.groups||[])) seen[g]=m;
  }
  return null;
}
// Is this modifier, at the tier it is asked for, out of reach on an item of this level? A roll never gives a tier above
// the item's level. An essence gives its modifier whatever the item's level is (essenceLevelNote says what that rests
// on), unless the craft is set to keep essences within it (essencesBelowLevel: false). An Upgrading Forgemark lifts a
// modifier by one tier on items up to item level 35 (upgradeLifts). m is a flattened modifier.
// (What an essence gives can be of a lower level than the tier that rolls with the same numbers: Mystic Alloy's +1 to maximum number of
// Elemental Infusions is of level 45, the roll of level 65. Then the essence can be within an item's level where the roll is not.)
function aboveItemLevel(m,itemLvl,essencesBelowLevel){ return m.ilvl>itemLvl && !essenceFits(m,itemLvl,essencesBelowLevel) && !upgradeLifts(m,itemLvl); }
function essenceFits(m,itemLvl,essencesBelowLevel){ return !!(m.essence||m.replEssence) && (essencesBelowLevel!==false || m.essLevel<=itemLvl); }
function upgradeLifts(m,itemLvl){ const below=(m.tiers||[])[m.tierIdx+1]; return itemLvl<=MARK_GRADES.upgrading.maxItemLvl && !!below && below.ilvl<=itemLvl && below.weight>0; }
// Kinds of base that nobody finds as a white item, so no craft can start from one. A player confirmed the Penumbra Ring (29 December 2026). The other seven are
// of the same family in the game's files (Lake1 to Lake4, for rings and for amulets), and are taken to be the same.
function rareOnlyBase(name){ return /^(Dusk|Gloam|Penumbra|Tenebrous) (Ring|Amulet)$/.test(name||""); }
// So a craft on such a base never has a fresh Normal one to start over on, whatever a fresh base costs: "restart" is no step of it (craftPrecheck, craftMenu, and the search), and no plan
// begins with a Normal or Magic one (finishInputError, solverPlanWork). Another Rare one like the starting item is what it can buy ("rebuy", with that item's price).
// (The rule functions still take a Normal or Magic item of such a base as the glossary has it: practice makes its random Rare one with an Orb of Alchemy on a Normal one, practiceCraft.)
const RARE_ONLY_SEEN={"Penumbra Ring":true};      // (confirmed in game; of the others it is inferred)
const startsOver=C=>C.basePrice!=null && !rareOnlyBase(C.baseType);
// The sentence for the player: what is known of such a base. (Only the Penumbra Ring is confirmed.)
function rareOnlyNote(name){ return RARE_ONLY_SEEN[name]?`${name}s only come as Rare`:`${name}s are taken to come only as Rare, like Penumbra Rings (not confirmed in game)`; }
// The item level that the wanted modifiers of a craft need: {level, names, plannedFor}, or null when any level will do. As a roll: what only an essence gives needs none,
// unless the craft keeps essences within the item's level. strict: an essence that can give a modifier above the item's level counts for the others too, so below this
// level the craft can't be done at all.
// It goes by what the search goes by (craft-solver.js, solverRefused), so a plan never names a level below the one that it needs itself, nor one above the level it was made for:
//   A desecrated modifier that is still to be added comes from a reveal alone, and a reveal offers nothing above the item's level: it needs the level of its tier. (Before, it was
//   left out, and a plan for a level 65 modifier said "get a base of item level 54 or higher".) strict: not one that the craft can do without (must: false).
//   One that is asked for by value needs the worst tier that has the value with the quality of the craft's catalysts, where those are a step of the plan (qualityInReach); else the
//   tier that has it by itself. (Before, always that tier: a ring of level 38 that the search finishes was told to be of level 46.)
// (The page's hint for the picks, the plan's own line and the paste box all ask here; the paste box asks the search itself as well, solverLevelNeeds.)
function neededItemLevel(C,strict){
  const rawOf=t=>(C.base&&C.base.mods||[]).find(m=>m.id===t.id && m.type===t.type && !m.des===!t.des), only=t=>{ const raw=rawOf(t); return !!(t.crafted || raw&&raw.essOnly); };
  const kept=(C.des||[]).filter(d=>d.keeper).map(d=>(d.state||d).id), all=(C.targets||[]).concat((C.desTargets||[]).filter(t=>!(C.targets||[]).includes(t)));
  const want=all.filter((t,i)=>!t.isKeeper && !(t.des && (kept.includes(t.id) || strict && t.must===false || all.findIndex(x=>x.des && x.id===t.id)!==i)));
  const q=C.base && want.some(t=>!t.des && typeof t.minValue==="number")?qualityInReach(C):null;
  const loose=t=>{ const x=q&&!t.des?q.tiers.get(t.id+"|"+t.type):null, raw=x && x.loose>x.strict?rawOf(t):null; return raw&&raw.tiers[x.loose]?Object.assign({},t,flatten(raw,x.loose),{name:t.name}):t; };
  const level=t=>{ if(t.des) return t.ilvl; const m=loose(t); return (strict||only(m)) && essenceFits(m,100,C.essencesBelowLevel)?(C.essencesBelowLevel===false?m.essLevel:1):m.ilvl; };
  const most=Math.max(1,...want.map(level).filter(Number.isFinite));
  return most>1?{level:most,names:want.filter(t=>level(t)===most).map(t=>t.name),plannedFor:C.itemLvl}:null;
}
// The craft's catalysts where they can be a step of a plan: they have a price (guessed: or count as if they had) and the craft's league has them. Else null. (craftQuality)
function qualityInReach(C,guessed){ const q=craftQuality(C); return q && q.tag && toolAvailable("cat:"+q.tool,C.league||"challenge") && (guessed || priceSource(q.tool)!=="guess")?q:null; }
// The item levels at which something starts or stops for a base, from 1 up: a tier of a modifier, what an essence gives, an orb's, a mark's or a bone's limit. Between two of them an item of
// one level is to a plan what an item of another is.
function craftLevelSteps(base){
  const marks=Object.values(MARK_GRADES), bones=Object.values(CLIENT_FACTS.bones), from=[...base.mods.flatMap(m=>[...m.tiers.map(t=>t.ilvl),...(m.ess||[]).map(e=>e.lvl)]),...Object.values(ORB_MIN_LVL),...marks.map(g=>g.minLvl),...bones.map(b=>b.minModLevel)];
  const after=[...marks.map(g=>g.maxItemLvl),...bones.map(b=>b.maxItemLevel)].filter(l=>l!=null).map(l=>l+1);
  return [...new Set([1,...from,...after].filter(l=>Number.isInteger(l) && l>=1 && l<=100))].sort((a,b)=>a-b);
}
// The same craft for an item of another level, for the checks before a search (solverRefused): the goal, the tiers, the essences. Not to be searched or played: its tables are the old level's.
function craftAtLevel(C,itemLvl){ return Object.assign({},C,{itemLvl,menu:null,qualityPlan:undefined,startLegal:null,againItem:null,runeCaps:null,table:()=>{ throw new Error("craftAtLevel: for the checks before a search only"); }}); }
function finishInputError(keepers,junk,targets,rarity,itemLvl,meta={}){
  if(!Number.isInteger(itemLvl)||itemLvl<1||itemLvl>100) return "Enter the item's actual item level (1–100).";
  if(!["magic","rare"].includes(rarity)) return "Choose the item's actual rarity: Magic or Rare.";
  if(meta.rarity && !["magic","rare"].includes(meta.rarity)) return `The imported ${meta.rarity} item is not a Magic or Rare item supported by these finishing steps.`;
  // (meta.kind: the base's own kind, baseType. One that only comes as Rare is no Magic item.)
  if(meta.kind && rareOnlyBase(meta.kind.name) && rarity!=="rare") return `${rareOnlyNote(meta.kind.name)}. Set the rarity of your item to Rare.`;
  if(meta.corrupted||meta.sanctified||meta.mirrored) return `This imported item is ${meta.corrupted?"corrupted":meta.sanctified?"sanctified":"mirrored"} and cannot use these crafting steps.`;
  // (meta.unmodifiable: the item's text says "Unmodifiable". The game refuses every currency on such an item: "Target is unmodifiable.")
  if(meta.unmodifiable) return "This item is unmodifiable: the game lets no currency change it, so there is nothing to plan.";
  if(meta.unidentified) return "Identify the item before importing its modifiers.";
  // (meta.unrevealed, meta.marks: how many Unrevealed Desecrated modifiers and Forgemarks the pasted item has. Nobody can say what
  // either will be, so the item is planned from once it is revealed or reforged.)
  if(meta.unrevealed) return "Your item has an unrevealed desecrated mod. Reveal it at the Well of Souls first (that costs nothing), then copy the item and paste it again.";
  if(meta.marks) return "Your item has a Forgemark on it. Reforge the item first, then copy it and paste it again: the planner can't plan from an item with a mark on it.";
  // meta.others: the modifiers of the item that the planner does not know, [{type, fractured, crafted, des}]. Each holds a place on
  // its side; a fractured one is on the finished item too.
  const others=(meta.others||[]).map((o,n)=>unknownMod(o.type||o.side,o,n));
  const start=[...keepers,...junk,...others], goal=[...keepers,...targets,...others.filter(o=>o.fractured)];
  if(start.concat(targets).some(m=>m.unresolved)) return "Choose an actual tier for every selected modifier before Generate.";
  if(junk.some(m=>m.fractured)) return "A fractured modifier cannot be removed. Keep it or use a different item.";
  if(targets.some(m=>m.fractured)) return "Fractured marks an existing locked modifier; it cannot be promised for a new target.";
  // meta.jewel: the base is a jewel (two and two when Rare). meta.extraSuffix / meta.extraCrafted: the runes.
  // meta.canSocket: the plan may socket a rune itself, and an item that holds more than the usual has one in it already.
  if(meta.canSocket) meta=Object.assign({},meta,{extraSuffix:true,extraCrafted:true});
  // meta.kind: the base holds another number of modifiers than its class (baseType: "+2 Prefix Modifiers allowed"). The change
  // is applied to the limit of the rarity, and no side holds fewer than none (limitsWith).
  const rareSide=meta.jewel?2:3, craftedMax=meta.extraCrafted?2:1;
  for(const side of ["prefix","suffix"]){
    const extra=(side==="suffix"&&meta.extraSuffix?1:0)+(meta.kind&&meta.kind[side]||0), cap=Math.max(0,(rarity==="magic"?1:rareSide)+extra), goalCap=Math.max(0,rareSide+extra);
    if(start.filter(m=>m.type===side).length>cap) return `A ${rarity==="magic"?"Magic":"Rare"} ${meta.jewel?"jewel":"item"} can already have at most ${cap} ${side}${cap===1?"":"es"}. Check its rarity and existing mods.`;
    // meta.atLeast: "at least N of the wanted modifiers" with N below their number. The list may then hold more than
    // fits on one item; whether N of them fit is checked when the craft is planned (craftGoalError).
    const wishList=Number.isInteger(meta.atLeast) && meta.atLeast>=1 && meta.atLeast<goal.length;
    if(!wishList && goal.filter(m=>m.type===side).length>goalCap) return `Keepers + target ${side}es exceed ${goalCap}. Remove or drop a target${side==="suffix"&&!meta.extraSuffix&&!meta.jewel&&!meta.kind?", or socket Serle's Triumph for a 4th suffix":""}.`;
  }
  for(const [label,mods] of [["starting item",start],["finished item",goal]]){
    if(mods.filter(m=>m.des).length>1) return `The ${label} can have only 1 desecrated modifier.`;
    if(mods.filter(m=>m.crafted).length>craftedMax) return `The ${label} can have only ${craftedMax} crafted modifier${craftedMax>1?"s":""}${craftedMax>1?"":" (two with Astrid's Creativity)"}.`;
    // Several fractured modifiers are fine: a Reforged item has one for every Forgemark it carried.
    const conflict=findConflict(mods);
    if(conflict) return `“${conflict[0].name}” and “${conflict[1].name}” conflict on the ${label}.`;
  }
  // (A crafted modifier above the item's level can be on the item: an essence that gives that tier put it there. So can
  // a fractured one that an Upgrading Forgemark lifted by a tier.)
  const byEssence=m=>m.crafted && essenceFits(m,itemLvl,meta.essencesBelowLevel);
  const highStart=start.find(m=>m.ilvl>itemLvl && !byEssence(m) && !(m.fractured && upgradeLifts(m,itemLvl)));
  if(highStart) return `The existing “${highStart.name}” (${highStart.tierLabel}) needs item level ${highStart.ilvl}; check the imported tier or item level ${itemLvl}.`;
  const highTarget=targets.find(m=>aboveItemLevel(m,itemLvl,meta.essencesBelowLevel));
  if(highTarget) return `“${highTarget.name}” (${highTarget.tierLabel}) needs item level ${highTarget.ilvl}, but your item is ${itemLvl}. Lower that target's tier.`;
  return null;
}
/* ===================== EXPECTED-COST OPTIMIZER ===================== */
// Picks the cheapest orb to add a target mod, by (avg attempts × orb price) + (misses × annulment).
// Uses your own or live prices when loaded, else known-estimate fallbacks (all in Exalted).
function exPrice(name, def){
  return (typeof PRICES!=="undefined" && PRICES.loaded && PRICES.byName[name]!=null) ? PRICES.byName[name] : def;
}
function fmtEx(x){ return x<10 ? (Math.round(x*10)/10) : Math.round(x).toLocaleString(); }
function costDisp(ex){
  const cur=(typeof PRICES!=="undefined" && PRICES.display) || "exalted";
  const rate=cur==="exalted"?1:(typeof PRICES!=="undefined" && PRICES.rates && PRICES.rates[cur]);
  if(!rate) return fmtEx(ex)+" ex";
  const a=ex/rate, u=cur==="divine"?"div":cur==="exalted"?"ex":"c";
  return (a<10?(Math.round(a*10)/10):Math.round(a).toLocaleString())+" "+u;
}
// Returns orb method options sorted cheapest-first for adding mod m at its chosen tier (or better).
/* ---------- currency rules (patch 1.0; unchanged from 0.5 except Fracturing, per the 1.0.0 notes) ----------
   Greater Exalted = minimum modifier level 35, Perfect Exalted = 50. "Added random modifiers are at
   least this level, except if a specific modifier type would be excluded entirely" — so a mod whose
   every tier is below the minimum keeps its best tier the item can roll. A currency with a minimum
   modifier level can't be used on an item whose ITEM level is below that minimum. */
const MIN_MOD_LVL={exalt:0, gexalt:CLIENT_FACTS.minModLevel["Greater Exalted Orb"], pexalt:CLIENT_FACTS.minModLevel["Perfect Exalted Orb"]};   // 35 and 50 in 1.0
// Every orb that rolls a modifier, by family, with its minimum modifier level (0 for the plain orb). The numbers
// are read from the client facts by the orb's in-game name, so a patch that changes them needs no edit here.
const ORB_FAMILY={transmute:["transmute","gtransmute","ptransmute"],augment:["augment","gaug","paug"],regal:["regal","gregal","pregal"],
  exalt:["exalt","gexalt","pexalt"],chaos:["chaos","gchaos","pchaos"]};
const ORB_MIN_LVL={};
Object.values(ORB_FAMILY).forEach(keys=>keys.forEach((k,i)=>{
  ORB_MIN_LVL[k]=i===0?0:CLIENT_FACTS.minModLevel[ORBS[k].n];
  if(!(ORB_MIN_LVL[k]>=0)) throw new Error("no minimum modifier level in the client facts for "+ORBS[k].n);
}));
const DEFAULT_ILVL=82;
const ADD_OMEN={prefix:"sin_exalt",suffix:"dex_exalt"}, REGAL_OMEN={prefix:"sin_coronation",suffix:"dex_coronation"},
  ANNUL_OMEN={prefix:"sin_annul",suffix:"dex_annul"}, ERASE_OMEN={prefix:"sin_erase",suffix:"dex_erase"};
/* ===================== LEAGUE AVAILABILITY (patch 1.0) =====================
   The client's CurrencyExchange table flags some items EnabledInStandardLeague but not
   EnabledInChallengeLeague: no longer obtainable in the challenge league, old copies still exist in Standard.
   No item is challenge-only. The list is generated from the client tables (client-facts.js names the patch),
   never typed in here. Keyed by in-game name so tools modelled later are gated automatically. */
const STANDARD_ONLY_NAMES=new Set(CLIENT_FACTS.standardOnly);
// Permanent leagues (Standard, Hardcore and their SSF forms) are "standard"; every other league is "challenge".
function craftLeagueKind(name){
  return /^(ssf |solo self-found )?(hc |hardcore )?(ssf |solo self-found )?(standard|hardcore)( ssf| solo self-found)?$/i.test(String(name||"").trim())?"standard":"challenge";
}
// Essences and bones: the 1.0 client flags no essence or abyssal bone as Standard-only, so the whole kind is
// available in both. A test checks every modelled essence and bone name against STANDARD_ONLY_NAMES.
const KIND_AVAILABILITY={ess:"both",bone:"both",rune:"both",base:"both",mark:"both",cat:"both",flux:"both"};   // "base:new" = a fresh base item, when starting over; "base:start" = the starting item, bought again
// Every modelled tool has an explicit disposition: ORBS/OMENS entries carry av, essences and bones use their kind.
// Anything unclassified returns undefined and is treated as unavailable in every league (fail closed).
function toolAvailability(ledgerKey){
  const i=String(ledgerKey).indexOf(":"), kind=String(ledgerKey).slice(0,i), key=String(ledgerKey).slice(i+1);
  const table=kind==="orb"?ORBS:kind==="omen"?OMENS:null;
  const av=table?(Object.prototype.hasOwnProperty.call(table,key)?table[key].av:undefined):KIND_AVAILABILITY[kind];
  return av==="both"||av==="standard"?av:undefined;
}
function toolAvailable(ledgerKey,league){
  const av=toolAvailability(ledgerKey);
  return av==="both" || (av==="standard" && league==="standard");
}
// Every currency key a compiled policy can spend, so candidates are filtered before they are offered.
function policyToolKeys(policy){
  const keys=new Set();
  (policy.stages||[]).forEach(st=>{
    Object.keys(st.ledger||{}).forEach(k=>keys.add(k));
    if(st.kind==="essence_upgrade"||st.kind==="essence_replace"||st.kind==="prepare_essence_swap") keys.add("ess:"+st.essence);
    if(st.kind==="essence_replace"){ keys.add("omen:sin_cryst"); keys.add("omen:dex_cryst"); }
    if(st.kind==="cleanup"||st.kind==="anchor_cleanup"||st.kind==="prepare_essence_swap"){ keys.add("orb:annul"); keys.add("omen:"+ANNUL_OMEN.prefix); keys.add("omen:"+ANNUL_OMEN.suffix); }
    if(st.kind==="add_target"||st.kind==="recover_keeper") (policy.targets||[]).forEach(t=>{ keys.add("orb:"+policy.orbFor[t.id]); keys.add("omen:"+ADD_OMEN[t.type]); });
  });
  return [...keys].sort();
}
const ORB_CHIP=k=>`<span class="chip" data-tip="${ORBS[k].d}">${ORBS[k].e} ${ORBS[k].n}</span>`;
const OMEN_CHIP=k=>`<span class="chip" data-tip="${OMENS[k].d}">🃏 ${OMENS[k].n}</span>`;
const nice=x=>Math.round(x*10)/10;

function eligibleTiers(mod, minLvl, itemLvl){
  const ok=mod.tiers.map((t,i)=>({t,i})).filter(x=>x.t.ilvl<=itemLvl);
  if(!ok.length) return [];
  const hi=ok.filter(x=>x.t.ilvl>=minLvl);
  return hi.length ? hi : [ok.reduce((a,x)=>x.t.ilvl>a.t.ilvl?x:a)];
}
// Chance that ONE directed add (side forced by a Sinistral/Dextral Exaltation omen) lands `m` at its
// chosen tier or better. Mods already on the item, and anything sharing a mod group with them, can't roll.
function addOdds(base, m, present, key, itemLvl){
  const minLvl=MIN_MOD_LVL[key]||0;
  if(itemLvl<minLvl) return 0;
  if((present||[]).some(p=>p && p.id===m.id)) return 0;   // already on the item: an add can't roll it again
  const skipIds=new Set(), skipGroups=new Set();
  (present||[]).filter(Boolean).forEach(p=>{ if(p.type===m.type) skipIds.add(p.id); (p.groups||[]).forEach(g=>skipGroups.add(g)); });
  if((m.groups||[]).some(g=>skipGroups.has(g))) return 0;   // a present mod shares a group with the target
  let pool=0, hit=0;
  base.mods.forEach(x=>{
    if(x.type!==m.type || x.des || skipIds.has(x.id)) return;
    if((x.groups||[]).some(g=>skipGroups.has(g))) return;
    eligibleTiers(x,minLvl,itemLvl).forEach(({t,i})=>{ pool+=t.weight; if(x.id===m.id && i<=m.tierIdx) hit+=t.weight; });
  });
  return pool>0 ? hit/pool : 0;
}
// A miss leaves one unwanted mod on the forced side. A directional Annulment removes a RANDOM mod of
// that side, so with k unfractured keepers there you keep annulling until the wrong mod is gone:
// on average (k+2)/2 Annulments, and k/2 keepers lost that must be added again.
function missModel(k){ return {annuls:(k+2)/2, lost:k/2}; }

// Expected cost of each add currency for target `m`. keeper = {k, cost}: unfractured keepers already on
// m's side and the average cost to re-add one if an Annulment takes it.
function methodOptions(base, m, present, itemLvl, keeper){
  itemLvl=itemLvl||DEFAULT_ILVL; keeper=keeper||{k:0,ledger:{}};
  const addOm="omen:"+ADD_OMEN[m.type], annOm="omen:"+ANNUL_OMEN[m.type];
  const miss=missModel(keeper.k);
  // One miss = clear the wrong mod (miss.annuls directional Annulments) + re-add miss.lost keepers.
  const missLedger=ledgerMerge(ledgerAdd(ledgerAdd({},"orb:annul",miss.annuls),annOm,miss.annuls),keeper.ledger,miss.lost);
  const missCost=ledgerPrice(missLedger);
  const make=key=>{
    const p=addOdds(base,m,present,key,itemLvl);
    if(!(p>0)) return null;
    const n=1/p, tryLedger=ledgerAdd(ledgerAdd({},"orb:"+key,1),addOm,1), tryCost=ledgerPrice(tryLedger);
    // Expected currency for the whole acquisition: n tries, n-1 misses. Cost is priced from this ledger, so the
    // budget, the shopping list and the simulator (tryCost/missCost) all agree.
    const ledger=ledgerMerge(ledgerMerge({},tryLedger,n),missLedger,n-1);
    return {key, p, pct:p*100, n:Math.max(1,Math.round(n)), cost:ledgerPrice(ledger), ledger,
            tryCost, missCost, minLvl:MIN_MOD_LVL[key], k:keeper.k,
            annuls:(n-1)*miss.annuls, lost:(n-1)*miss.lost};
  };
  const opts=["exalt","gexalt","pexalt"].map(make).filter(Boolean);
  opts.sort((a,b)=>a.cost-b.cost);
  return opts;
}
// Exact currencies for ONE legal desecration attempt from the supplied state. This is never a
// recovery price or an expected price for obtaining the target: reveal probabilities are unknown.
function desLedger(base, m, presentOrState, itemLvl, rarity){
  return desAttempt(base,m,presentOrState,itemLvl,rarity).ledger;
}
// Standalone desecration checkpoints use the same basic step markup.
function stepsHtmlOf(steps){
  return steps.map((s,i)=>`<div class="step"><div class="num">${i+1}</div><div>
    <h4>${s.h}</h4><p>${s.p}</p><div class="why">${s.why}</div>
    ${s.chips.length?`<div class="tagline">${s.chips.join("")}</div>`:""}</div></div>`).join("");
}
function tierVal(m,ti){ return (m.tiers[ti]||{}).val||m.name; }
/* ===================== AUTO-SIMULATOR (strategy search) =====================
   Plays the craft out on a real item state, action by action, with the patch-1.0 currency rules:
   random rolls come from the actual weighted pool (side caps, mod groups, item level, minimum modifier
   level), directional Annulments remove a random unfractured mod of that side (desecrated ones too),
   Fracturing needs a Rare with 4+ fracturable (non-desecrated) mods and only works once, essences give their real outcome tier.
   Candidate policies are sampled within a time/action budget. Only a policy meeting the observed
   completion and sample thresholds can be recommended. The ledger and quantiles use completed
   trials; stopped trials are reported separately. A new desecrated target ends the simulation at an
   explicitly conditional preparation state. Its separate one-attempt allowance never creates a mod. */
const SIM_CAP_ACTIONS=60000;
const SIM_MIN_COMPLETIONS=100;
function mulberry(seed){ let a=seed>>>0; return ()=>{ a=a+0x6D2B79F5|0; let t=Math.imul(a^a>>>15,1|a); t=t+Math.imul(t^t>>>7,61|t)^t; return ((t^t>>>14)>>>0)/4294967296; }; }

// Rings, Amulets, Belts and Quivers (Craft of Exile base ids 1-4) and jewels cannot have an Augment Socket,
// so no rune, including Serle's Triumph, can be placed in them.
// The augment runes the planner knows as options of a craft. The names are the in-game ones, as in the price feed.
const AUGMENT_RUNES={serles:"Serle's Triumph",astrids:"Astrid's Creativity"};
const NEW_BASE="base:new";   // ledger key of one fresh base item (starting over)
const SAME_ITEM="base:start"; // ledger key of one more item like the one the craft starts from (bought again)
const NO_AUGMENT_SOCKET=new Set(["Ring","Amulet","Belt","Quiver"]);
function canSocketAugment(base){ return !!base&&!base.jewel&&!NO_AUGMENT_SOCKET.has(base.name); }
// How many Augment Sockets Artificer's Orbs can give an item: two on body armour and two-handed weapons, one on every
// other weapon or armour (four guides agree; the game's texts give no number).
const TWO_SOCKETS=/^(Body Armour|Grasping Mail|Two Hand|Bow|Crossbow|Warstaff|Talisman)\b|\bStaff\b/;
// The socket exceptions in base-items.js. Pass the name through the worker recipe, not an arbitrary capacity.
const SOCKET_BASES={
  "Kalguuran Forgehammer":{type:"One Hand Mace",max:3,builtIn:3},
  "Kalguuran Shortsword":{type:"One Hand Sword",max:2,builtIn:0},
  "Runic Shortsword":{type:"One Hand Sword",max:2,builtIn:0}
};
function socketBase(base,name){ const x=typeof name==="string" && SOCKET_BASES[name]; return x && base && x.type===base.name?name:null; }
function augmentSockets(base,name){ return !canSocketAugment(base)?0:socketBase(base,name)?SOCKET_BASES[name].max:TWO_SOCKETS.test(base.name)?2:1; }
// Only the known, bound runes grant extra modifiers. Other augments are never silently replaced.
// Several identical augments can share a single line, so reserve all existing slots when a line is unknown.
function socketLayout(base,name,seen){
  const max=augmentSockets(base,name), builtIn=socketBase(base,name)?SOCKET_BASES[name].builtIn:0;
  const present=Math.max(builtIn,seen&&Number.isInteger(seen.present)?Math.min(max,seen.present):0);
  const other=seen&&seen.unknown?Math.max(0,(present||max)-(seen.bound||0)):0;
  return {max,present,other};
}
const socketRoom=(C,copied)=>copied&&C.startSockets||C.freshSockets;
const socketOpen=(room,bound)=>bound+room.other<room.present;
// The craft can add a socket on the starting item or, if a restart is available, on a fresh one.
function canAddSocket(C){
  const room=socketRoom(C,!startsOver(C));
  return room.present<room.max;
}
function runeRoom(C){
  // A fresh base has its own built-in sockets. Buying the starting item again keeps its other augments.
  return C.startSockets && !startsOver(C)?C.startSockets.max-C.startSockets.other:C.freshSockets.max;
}
const socketWarning="The copy includes another augment. Its socket is reserved. Where several augments may share one line, the planner treats the existing sockets as occupied.";
// ---------- bases that hold another number of modifiers ----------
// Some bases say so in a modifier of their own: a Penumbra Ring has "+2 Prefix Modifiers allowed" and "-2 Suffix Modifiers
// allowed", a Breach Ring "+20% to Maximum Quality". CLIENT_FACTS.baseTypes has them by the name of the base, from the client's
// table of base items: {class, prefix, suffix, quality}. The planner's base is the item class ("Ring"). Which of these bases the
// item is comes with the craft (opts.baseType of simCtx, C.kind); without it the item is a plain one.
const BASE_TYPES=CLIENT_FACTS.baseTypes||{};
const baseClass=base=>base.name+"s";      // the client's name for the class of the planner's base: "Rings", "Amulets", "Bows"
// The names of such bases for this base of the planner's, and one of them: {name, class, prefix, suffix, quality}, or null.
function baseTypesOf(base){ return base.jewel?[]:Object.keys(BASE_TYPES).filter(n=>BASE_TYPES[n].class===baseClass(base)).sort(); }
function baseType(base,name){ const t=typeof name==="string"&&Object.prototype.hasOwnProperty.call(BASE_TYPES,name)?BASE_TYPES[name]:null; return t&&!base.jewel&&t.class===baseClass(base)?Object.assign({name},t):null; }
// What an item of this base can hold. A number: that many prefixes and suffixes on a Rare item, one and one on a Magic
// item, one crafted modifier. Or, with a rune or on a base of its own kind (kind: baseType), the limits written out.
// The game's glossary, "Changes to Allowed Modifier Count": "Changes to the number of Prefixes or Suffixes allowed on an item are
// applied to the base limit imposed by the item's Rarity. For example: An item with +1 Suffix Modifier allowed can have 1 Prefix
// and 2 Suffixes when Magic, or 3 Prefixes and 4 Suffixes when Rare. An item with -1 Prefix Modifier allowed and -1 Suffix
// Modifier allowed can have no Prefixes or Suffixes when Magic, and 2 Prefixes and 2 Suffixes when Rare".
// So a Penumbra Ring (+2 and -2) holds 5 and 1 when Rare, and 3 and none when Magic.
function limitsWith(base,extraSuffix,extraCrafted,kind){
  const side=base.jewel?2:3, dp=kind&&kind.prefix||0, ds=(kind&&kind.suffix||0)+(extraSuffix?1:0), most=(n,d)=>Math.max(0,n+d);
  return !(dp||ds||extraCrafted)?side:Object.assign({prefix:most(side,dp),suffix:most(side,ds),
    magic:{prefix:most(MAGIC_SIDE,dp),suffix:most(MAGIC_SIDE,ds)}},extraCrafted?{crafted:2}:{});
}
function simCtx(base,itemLvl,start,targets,des,mode,opts){
  // Serle's Triumph (augment rune, any equipment): "+1 Suffix Modifier allowed". Socketed before or
  // during crafting, it is permanent. Bases without an augment socket never get the extra slot.
  const extraSuffix=!!(opts&&opts.extraSuffix)&&canSocketAugment(base);
  // Astrid's Creativity (augment rune): "Can have 1 additional Crafted Modifier". Same socket rule.
  const extraCrafted=!!(opts&&opts.extraCrafted)&&canSocketAugment(base);
  // (With either option every item of the craft counts as having that rune from the start, a fresh base too. The tested
  // strategies work that way. The order worked out per craft sockets the rune as a step of its own: runeContext.)
  // opts.baseType: the name of a base that holds another number of modifiers than its class, or more quality ("Penumbra Ring";
  // see baseType). Every item of the craft is of that base, a fresh one too.
  const kind=opts&&opts.baseType!=null&&opts.baseType!==""?baseType(base,opts.baseType):null;
  if(opts&&opts.baseType!=null&&opts.baseType!==""&&!kind) throw new Error(`"${opts.baseType}" is not a kind of ${base.name} that the planner knows.`);
  const tabs={}, price={}, cap=limitsWith(base,extraSuffix,extraCrafted,kind);
  // opts.runeSteps: true: the order worked out per craft may socket either rune wherever that is cheaper. false: it never
  // does. Absent: it does for a rune the craft asks for (extraSuffix, extraCrafted), or cannot do without.
  // opts.startRunes: the runes that are in the starting item already (keys of AUGMENT_RUNES).
  const runes=opts&&typeof opts.runeSteps==="boolean"?opts.runeSteps:null, startRunes=(opts&&opts.startRunes||[]).filter(r=>r in AUGMENT_RUNES);
  const table=(side,minLvl)=>{
    const k=side+"|"+minLvl; if(tabs[k]) return tabs[k];
    const items=[],cum=[]; let tot=0;
    base.mods.forEach(x=>{
      if(x.des || x.crafted || (side!=="any" && x.type!==side)) return;
      eligibleTiers(x,minLvl,itemLvl).forEach(({t,i})=>{ if(!(t.weight>0)) return; tot+=t.weight; items.push({mod:x,ti:i}); cum.push(tot); });
    });
    return tabs[k]={items,cum,tot};
  };
  // Starting over needs the price of a fresh base of the same kind, in Exalted Orbs: opts.basePrice, or the one in
  // PRICES. Without a price the planner never starts over.
  const typed=opts&&opts.basePrice!=null?opts.basePrice:(typeof PRICES!=="undefined"?PRICES.basePrice:null);
  const basePrice=typeof typed==="number"&&Number.isFinite(typed)&&typed>=0?typed:null;
  // Buying the starting item again (a Magic base with a chosen modifier, a base with a fractured modifier) needs
  // its price in Exalted Orbs: opts.startPrice, or the one in PRICES. Without a price the planner never does it.
  const typedStart=opts&&opts.startPrice!=null?opts.startPrice:(typeof PRICES!=="undefined"?PRICES.startPrice:null);
  const startPrice=typeof typedStart==="number"&&Number.isFinite(typedStart)&&typedStart>=0?typedStart:null;
  // opts.oneBase: the player has this one item and no other (an exceptional base, say), so neither of the two is a step, whatever is typed. The plan then has to be sure to finish on it:
  // it has no step that can leave the item without a way on.
  const oneBase=!!(opts&&opts.oneBase===true);
  // (The two typed prices are read from the context when they are asked for, so a caller that sets C.basePrice or
  // C.startPrice afterwards pays what it set.)
  const typedPrice=x=>typeof x==="number"&&Number.isFinite(x)&&x>=0?x:0;
  const p=k=>{ if(k===NEW_BASE) return typedPrice(C.basePrice); if(k===SAME_ITEM) return typedPrice(C.startPrice); if(!(k in price)){ const {kind,name}=keyName(k); price[k]=unitPrice(name,kind); } return price[k]; };
  // League mode follows the selected price league unless a caller sets C.league explicitly.
  const league=craftLeagueKind(typeof PRICES!=="undefined"?PRICES.league:"");
  // Two settings of the goal, both followed by the order worked out per craft (craft-solver.js) and by nothing else:
  // the staged strategies always aim for every wanted modifier and remove everything else.
  //   opts.leftovers  other modifiers may stay on the finished item. Off: every modifier that was not asked for goes.
  //   opts.atLeast    at least that many of the wanted modifiers are enough. Absent: all of them are needed.
  const leftovers=!!(opts&&opts.leftovers), atLeast=opts&&Number.isInteger(opts.atLeast)&&opts.atLeast>=1?opts.atLeast:null;
  // Desecration. What the Well of Souls offers is not published, so the planner has no chance of its own for a
  // reveal. opts.desChance is the user's: the chance that one reveal (three modifiers to choose from) offers the
  // desecrated modifier asked for, a number above 0 and up to 1. Without it no reveal is planned.
  // opts.desFor: which bone the typed chance is for. "ancient": a bone with a minimum modifier level (an Ancient one); then nothing was typed for a bone without one, and a reveal
  // after such a bone offers no wanted modifier in a plan. Else (the default) it is for a bone without a minimum modifier level, Gnawed or Preserved; an Ancient bone then has the
  // same number, which is the careful side: its minimum level only cuts low tiers out, and a wanted tier below it is not offered at all.
  const typedChance=opts&&opts.desChance, desChance=typeof typedChance==="number"&&typedChance>0&&typedChance<=1?typedChance:null;
  // Essences on an item whose level is below that of their modifier (essenceLevelNote): used unless this is set to false.
  const essencesBelowLevel=!(opts&&opts.essencesBelowLevel===false);
  // Bloodforged modifiers that were asked for are one target: an item holds one Bloodmark, so any one of them is what the craft is
  // after (bloodTarget). opts.bloodChance: the player's own chance that the Reforge gives one of them, above 0 and up to 1. Without
  // it every modifier of the vial that can come is taken as equally likely.
  const asked=(targets||[]).filter(t=>t.blood && !t.isKeeper), plain=(targets||[]).filter(t=>!(t.blood && !t.isKeeper)), one=asked.length?bloodTarget(base,asked,plain.concat((des||[]).map(d=>d.state||d))):null;
  targets=one?plain.concat([one]):plain;
  // A wanted modifier that has to be fractured on the finished item (mustFracture: the player's choice). It is a must then. (fractured says another thing: that a modifier of the
  // starting item is fractured already, and has to stay. Where a caller says both, the choice counts: the item itself says what is fractured on it, start.mods.)
  if(targets.some(t=>t.mustFracture)) targets=targets.map(t=>!t.mustFracture?t:Object.assign({},t,{must:true},t.fractured?{fractured:false}:{}));
  const typedBlood=opts&&opts.bloodChance, bloodChance=typeof typedBlood==="number"&&typedBlood>0&&typedBlood<=1?typedBlood:null;
  const C={base,baseType:kind?kind.name:null,kind,itemLvl,cap,extraSuffix,extraCrafted,basePrice:oneBase?null:basePrice,startPrice:oneBase?null:startPrice,...(oneBase?{oneBase}:{}),leftovers,atLeast,desChance,desFor:desChance!=null && opts && opts.desFor==="ancient"?"ancient":null,bloodChance,essencesBelowLevel,start,targets:targets||[],des:des||[],mode,league,table,p,runes,startRunes};
  C.socketBase=socketBase(base,opts&&opts.socketBase);
  C.freshSockets=socketLayout(base,C.socketBase);
  if(opts && opts.sockets){
    const seen=socketLayout(base,C.socketBase,opts.sockets);
    if(seen.other || seen.present>Math.max(C.freshSockets.present,startRunes.length)) C.startSockets=seen;
  }
  return C;
}
// ---------- the runes as steps ----------
// Serle's Triumph: "+1 Suffix Modifier allowed". Astrid's Creativity: "Can have 1 additional Crafted Modifier". Both go
// "into an empty Augment Socket in any Equipment" and are Socket-bound: they "permanently fill any Augment Socket they
// are placed into" and "cannot be removed, replaced or extracted by any means" (glossary). Not into a Corrupted or
// Sanctified item (patch notes 0.5.4). An Artificer's Orb adds the socket.
//
// A craft whose runes are steps (C.runeSteps: which of them it may socket) keeps on each item what is in its sockets
// (st.runes), and the item's limits follow from that. A fresh base has neither rune. The planner counts an Artificer's
// Orb only when there is no empty socket already. copiedSockets follows the starting item and any copy of it.
const runeKeysOf=list=>["serles","astrids"].filter(r=>(list||[]).includes(r));
function runeLimits(C,runes){
  const key=runeKeysOf(runes).join("+"), all=C.runeCaps||(C.runeCaps={});
  return key in all?all[key]:all[key]=limitsWith(C.base,(C.runesFixed||[]).includes("serles")||key.includes("serles"),(C.runesFixed||[]).includes("astrids")||key.includes("astrids"),C.kind);
}
// The limits of this item: those of the craft, or, when runes are steps, those its own sockets give.
function itemCap(C,st){ return C.runeSteps?runeLimits(C,st&&st.runes):C.cap; }
// The runes in an item of such a craft: those it keeps, and those that the craft takes to be in every item (runesFixed).
// Each fills a socket, whether the plan pays for it or not.
const runesIn=(C,runes)=>runeKeysOf([...(runes||[]),...(C.runesFixed||[])]);
// Every set of runes an item of this craft can end up with, smallest first.
function runeSets(C){
  const own=startRunesOf(C), every=runeKeysOf(C.runeSteps.concat(own)), room=Math.max(runesIn(C,own).length,runeRoom(C));
  return [[],...every.map(r=>[r]),every].filter((x,i,list)=>runesIn(C,x).length<=room && list.findIndex(y=>y.join()===x.join())===i);
}
// The same craft with the runes as steps, or the craft itself when no rune is one. Which runes: those the craft asks for
// (its options), those it cannot do without, or both (C.runes: true). usable(rune): has a price and is in the league. A
// rune the craft asks for that is not usable stays what it was: on every item from the start, and not paid for (runesFixed).
// It fills a socket all the same. Where that leaves no room for another rune, on an item with one socket, the craft gets one of
// them: the ones it can pay for if they do, else the first of the others that makes the goal an item. What it asked for and
// does not get is named (runesLeft).
function runeContext(C,usable){
  if(C.runeSteps || !canSocketAugment(C.base)) return C;
  const asked=[C.extraSuffix?"serles":null,C.extraCrafted?"astrids":null].filter(Boolean), can=C.runes===false?[]:runeKeysOf(Object.keys(AUGMENT_RUNES).filter(usable)), sockets=runeRoom(C), own=startRunesOf(C);
  let steps=C.runes===true?can:asked.filter(r=>can.includes(r)), fixed=asked.filter(r=>!can.includes(r));
  // Can the goal be an item that holds some of these runes next to the fixed ones, as many as fit into its sockets? (Whatever is
  // in the starting item: a fresh base has none.)
  const goalFits=(runes,fixed,made)=>[[],...runes.map(r=>[r]),runes].some(set=>{ const has=runeKeysOf(set.concat(fixed));
    return has.length<=sockets && !craftGoalError(Object.assign({},C,{made,runeSteps:null,cap:limitsWith(C.base,has.includes("serles"),has.includes("astrids"),C.kind)})); });
  if(runeKeysOf(steps.concat(fixed)).length>sockets && fixed.length){
    const ways=[...(steps.length?[[steps,[]]]:[]),...fixed.map(r=>[[],[r]])]; [steps,fixed]=ways.find(([s,f])=>goalFits(s,f))||ways[ways.length-1];
  }
  // It cannot: with a rune that was not asked for? The fewest that make it an item. A wanted modifier that rolls and that an essence gives as
  // well (joinedTargets) can come either way, and each way has the rune that it cannot do without: Astrid's Creativity where the
  // essence's would be a second crafted modifier. The search then takes the cheaper way. (C.runesForEssences: false: only what the
  // goal itself cannot do without.)
  if(C.runes==null){
    const needs=made=>goalFits(steps,fixed,made)?steps:[["serles"],["astrids"],["serles","astrids"]].map(x=>runeKeysOf(x.concat(steps))).find(x=>x.length>steps.length && x.every(r=>can.includes(r)) && goalFits(x,fixed,made))||steps;
    steps=runeKeysOf((C.runesForEssences===false?[]:joinedTargets(C)).reduce((sets,t)=>sets.concat(sets.map(x=>x.concat(t.id))),[[]]).flatMap(needs));
  }
  const left=asked.filter(r=>!steps.includes(r) && !fixed.includes(r) && !own.includes(r));
  return !steps.length && !own.length && !left.length?C:Object.assign({},C,{runeSteps:runeKeysOf(steps),runesFixed:fixed,runesLeft:left,runeCaps:null,menu:null,startLegal:null,againItem:null,cap:limitsWith(C.base,fixed.includes("serles"),fixed.includes("astrids"),C.kind)});
}
function sMod(mod,ti,extra){
  ti=Number.isInteger(ti)?ti:Number.isInteger(mod.ti)?mod.ti:Number.isInteger(mod.tierIdx)?mod.tierIdx:0;
  return Object.assign({id:mod.id,type:mod.type,ti,tierIdx:ti,groups:[...(mod.groups||[])],tags:[...(mod.tags||[])],
    des:!!mod.des||!!mod.bone,crafted:!!mod.crafted,fractured:!!mod.fractured,faction:mod.faction||null,
    name:mod.tiers&&mod.tiers[ti]?mod.tiers[ti].val:mod.name,
    source:mod.source||null},mod.unknown?{unknown:true}:{},extra||{});      // (unknown: one that the planner does not know stays that, unknownMod)
}
function simTier(t){ return Number.isInteger(t.tierIdx)?t.tierIdx:Number.isInteger(t.ti)?t.ti:0; }
// (t.anyOf: a wanted Bloodforged modifier where any of several would do, bloodTarget.)
function simSatisfies(x,t){
  return (x.id===t.id || !!t.anyOf && t.anyOf.includes(x.id)) && x.type===t.type && (!t.des || !!x.des) && x.ti<=simTier(t)
    && (!t.crafted || !!x.crafted) && (!t.fractured || !!x.fractured)
    && (!t.source || x.source===t.source);
}
/* ===================== ITEM STATE AND RULES =====================
   What an item is, and what each crafting action needs and does. The trial loop, the staged policy and
   callers outside the engine all ask these functions, so a rule is written once. (Two older checks still carry
   their own copy of the limits: finishInputError for a pasted item and desAttempt for a desecration.)

   Item state   {rarity:"normal"|"magic"|"rare", mods:[sMod(...)], corrupted, sanctified, mirrored, runes}
   Limits       how many prefixes and suffixes fit: itemCap(C, st). They come from the craft (C.cap), or, in a craft
                whose runes are steps (runeContext), from the runes in the item's own sockets (runes).
   Action       {kind, side, minLvl, output, ledger} as the policy produces it. kind is one of CRAFT_KINDS.
   Result       {rarity, removed, added, fractured}: the item's rarity afterwards and the modifiers involved. */
// cap is a number (same prefix/suffix limit) or {prefix,suffix}; Serle's Triumph adds one suffix slot.
function sideCap(cap,side){ return cap&&typeof cap==="object"?cap[side]:cap; }
const MAGIC_SIDE=1;   // a Magic item holds one prefix and one suffix, unless the cap says otherwise (cap.magic)
function magicCap(cap,side){ return cap&&typeof cap==="object"&&cap.magic?cap.magic[side]:MAGIC_SIDE; }
// How many crafted modifiers an item may hold: one, or two with Astrid's Creativity (cap.crafted).
function craftedCap(cap){ return cap&&typeof cap==="object"&&cap.crafted?cap.crafted:1; }
// How many modifiers fit on each side at this rarity: the cap on a Rare item, one on a Magic item, none on a Normal one.
function craftLimits(cap,rarity){
  const rare=rarity==="rare", magic=rarity==="magic";
  const prefix=magic?magicCap(cap,"prefix"):rare?sideCap(cap,"prefix"):0, suffix=magic?magicCap(cap,"suffix"):rare?sideCap(cap,"suffix"):0;
  return {prefix,suffix,total:prefix+suffix};
}
// Why this modifier cannot be added to this item, or null when it can. (The limits are worked out in place
// rather than through craftLimits: this runs for every candidate of every roll.)
function addRefusal(st,mod,cap){
  if(!mod || !mod.id || (mod.type!=="prefix" && mod.type!=="suffix")) return "not_a_modifier";
  const rare=st.rarity==="rare", magic=st.rarity==="magic", c=magic?magicCap(cap,mod.type):rare?sideCap(cap,mod.type):0;
  const total=magic?magicCap(cap,"prefix")+magicCap(cap,"suffix"):rare?sideCap(cap,"prefix")+sideCap(cap,"suffix"):0;
  if(st.mods.length>=total || st.mods.filter(x=>x.type===mod.type).length>=c) return "no_open_slot";
  if(mod.crafted && st.mods.filter(x=>x.crafted).length>=craftedCap(cap)) return "second_crafted_modifier";
  if(mod.des && st.mods.some(x=>x.des)) return "second_desecrated_modifier";
  // No limit on fractured modifiers: a Reforged item has one for every Forgemark it carried.
  const g=mod.groups||[];
  return st.mods.some(x=>x.id===mod.id || (x.groups||[]).some(gg=>g.includes(gg)))?"modifier_group_taken":null;
}
function legalAdd(st,mod,cap){ return addRefusal(st,mod,cap)===null; }
function simStateError(st,cap){
  if(!st || !["normal","magic","rare"].includes(st.rarity) || !Array.isArray(st.mods)) return "invalid_item_state";
  const built={rarity:st.rarity,mods:[]};
  for(const m of st.mods){
    if(!Number.isInteger(m.ti) || m.ti<0 || !legalAdd(built,m,cap)) return "illegal_affix_state";
    built.mods.push(m);
  }
  return null;
}
function rollFrom(tab,st,cap,R){
  if(!tab.tot) return null;
  for(let tries=0;tries<48;tries++){
    const r=R()*tab.tot; let lo=0,hi=tab.cum.length-1;
    while(lo<hi){ const mid=(lo+hi)>>1; if(tab.cum[mid]<r) lo=mid+1; else hi=mid; }
    const c=tab.items[lo]; if(legalAdd(st,c.mod,cap)) return c;
  }
  const legal=tab.items.filter(c=>legalAdd(st,c.mod,cap)); if(!legal.length) return null;
  let tot=0; legal.forEach(c=>tot+=c.mod.tiers[c.ti].weight); let r=R()*tot;
  for(const c of legal){ r-=c.mod.tiers[c.ti].weight; if(r<=0) return c; }
  return legal[legal.length-1];
}
// transmute, augment, regal, exalt: add one random modifier.  annul: remove one.  chaos: remove one, then add one.
// alch: the item becomes Rare with four new modifiers; the first comes with the orb and the other three as "roll"
// steps that cost nothing and must follow at once (item.pending counts them).  exalt with two: true (Omen of Greater
// Exaltation): two modifiers, the second as one such "roll" step, drawn on the side and from the minimum level that
// item.owed notes.  essence_upgrade, essence_replace, fracture: as named.  restart: put the item aside and take a
// fresh Normal base (needs a base price).  rebuy: put the item aside and take another item like the one the craft
// started from (needs that item's price).  desecrate: a bone adds an Unrevealed Desecrated modifier.  reveal: the
// Well of Souls turns it into the desecrated modifier asked for, or into another one (see craftSpec).
const CRAFT_KINDS=["transmute","augment","regal","exalt","annul","chaos","alch","roll","essence_upgrade","essence_replace","fracture","restart","rebuy","desecrate","reveal","mark","reforge","socket","quality","flux"];
// ---------- Fluxes: a resistance modifier of one element becomes one of another ----------
// Blazing Flux: "Transforms a random Cold or Lightning Resistance modifier on an item to an equivalent Fire Resistance modifier"; Chilling and
// Crackling Flux the same for cold and lightning; Void Flux one of the three to chaos. "on a magic or rare item". Patch 1.0.0: they "now transform a
// single random modifier to their corresponding type, and can no longer create multiple modifiers of the same type".
// What is equivalent comes from a table of the game's own files (CLIENT_FACTS.conversions). That the Fluxes go by that table is a reading: no text says so.
//   fire, cold and lightning  the same tier
//   chaos                     its own tier for each (T3 of an element gives T2 of chaos)
//   maximum resistances       the same, apart from the others (shields)
//   two elements (desecrated) of another element, or with Void Flux the best chaos resistance
//   anything else             not in the table: "all Elemental Resistances", implicits, runes
// The number is rolled again inside the tier (players), so a craft that goes by tiers does not depend on it. A fractured modifier is never changed
// (glossary: "It cannot be removed or altered"). A crafted one is: "they otherwise behave identically to other Modifiers"; it stays crafted here.
// What nobody has settled is refused, so that no plan rests on it (docs/review/remaining-mechanics.md, section 23):
//   flux_type_already_there   the type that would come is on the item already (and with it any other choice the Flux may have)
//   flux_above_item_level     the equivalent modifier has a higher level than the item
//   flux_beside_unknown       a desecrated modifier that could be converted as well, or a modifier the planner does not know
const FLUXES=CLIENT_FACTS.fluxes, FLUX_ELEMENTS=["fire","cold","lightning","chaos"], FLUX_KEPT=new WeakMap();
// The modifiers of a base that Fluxes turn into each other: a list of {name, mods: {fire, cold, lightning, chaos}, chaosTier}; chaosTier[i]: the place of the
// chaos modifier's tier for tier number i of the others. Only where the base has all four (a jewel has one of them at most). (base.chaosTier: for made-up bases.)
function fluxLines(base){
  let lines=FLUX_KEPT.get(base); if(lines) return lines; const own=g=>base.mods.find(m=>!m.des && !m.blood && !m.tree && !m.essOnly && (m.groups||[]).length===1 && m.groups[0]===g);
  lines=CLIENT_FACTS.conversions.lines.map(l=>({name:l.name,mods:Object.fromEntries(FLUX_ELEMENTS.map(e=>[e,own(l.families[e])])),chaosTier:(base.chaosTier||l.chaosTier).map(t=>t-1)}))
    .filter(l=>FLUX_ELEMENTS.every(e=>l.mods[e]) && ["fire","cold","lightning"].every(e=>l.mods[e].tiers.length===l.chaosTier.length) && l.mods.chaos.tiers.length===Math.max(...l.chaosTier)+1);
  FLUX_KEPT.set(base,lines); return lines;
}
// Which of them a modifier is: {line, element}, or null.
function fluxOf(base,m){ for(const line of fluxLines(base)) for(const e of FLUX_ELEMENTS) if(line.mods[e].id===m.id) return {line,element:e}; return null; }
// The tier (its place in the list) of the equivalent modifier of another element.
const fluxTier=(line,ti,to)=>to==="chaos"?line.chaosTier[ti]:ti;
// A desecrated modifier that a Flux to this element could take: one with two resistances (not of that element already), an ordinary resistance from a bone, or
// one that nobody can name (a reveal that did not offer the wanted one).
function fluxDesecrated(base,m,to){
  if(!m.des || m.unrevealed) return false; if(m.id===DES_OTHER) return true; const both=CLIENT_FACTS.conversions.hybrid, e=["fire","cold","lightning"].find(x=>(m.groups||[]).includes(both[x])); if(e) return e!==to;
  const f=fluxOf(base,m); return !!f && f.element!==to && f.element!=="chaos";
}
// ---------- Quality on rings and amulets (catalysts) ----------
// Glossary, Quality: "up to a default maximum of 20%. ... Rings and Amulets have a number of possible quality types
// that provide bonuses to specific modifiers on the item." A catalyst: "Adds quality that enhances Life modifiers on
// a ring or amulet / Replaces other quality types" (thirteen of them; the game's own table gives each one tag, and
// says that the quality works on explicit and implicit modifiers that carry it). Essence of the Breach: "+20% to
// Maximum Quality".
//
// Each 1% of quality makes the values of those modifiers 1% larger, and each number is rounded down. The item's own text
// says how much ("— 20% Increased" at the end of the line in braces of a modifier that the quality acts on), and the game's
// window shows the larger numbers: on four items of patch 1.0.1, +107 shows as +128 and 6% as 7% at 20%; 46% as 64%, +3 as
// +4, "4 to 68" as "5 to 95" and "18 to 30" as "25 to 42" at 40%. It acts on fractured, crafted and desecrated modifiers
// like on any other. (The copied text itself has the roll without the quality, in the tier's own range.)
// Not confirmed, and how the planner takes it: how much quality one catalyst adds (guides say 1 to 2%, more on
// low-level items; counted as 1%, the least, so the plan never buys too few); whether crafting leaves quality on the
// item (the plan applies it last, so nothing rests on that).
const CATALYSTS={life:"Flesh Catalyst",mana:"Neural Catalyst",defences:"Carapace Catalyst",physical:"Uul-Netol's Catalyst",
  fire:"Xoph's Catalyst",cold:"Tul's Catalyst",lightning:"Esh's Catalyst",chaos:"Chayula's Catalyst",attack:"Reaver Catalyst",
  caster:"Sibilant Catalyst",speed:"Skittering Catalyst",attribute:"Adaptive Catalyst",minion:"Necrotic Catalyst"};
const QUALITY_MAX=20, QUALITY_PER_CATALYST=1, MAX_QUALITY_GROUP="LocalMaximumQuality";
function takesCatalysts(base){ return !!base && !base.jewel && /\b(ring|amulet)\b/i.test(base.name); }
// A base that takes more quality by a line of its own: a Breach Ring has "+20% to Maximum Quality", a Refined Breach Ring "+25% to
// Maximum Quality" (CLIENT_FACTS.baseTypes, quality; kind: baseType). How much more, where catalysts work. (A Greatbow and a Warbow
// have such a line too; the planner plans no quality on weapons.)
function kindQuality(base,kind){ return kind&&kind.quality>0&&takesCatalysts(base)?kind.quality:0; }
// A base of a kind of its own, to the page and to a pasted item: one that holds another number of prefixes and suffixes (a Penumbra
// Ring), or takes more quality where catalysts work (a Breach Ring). (kind: baseType, or the entry of CLIENT_FACTS.baseTypes.)
function ownKind(base,kind){ return !!base && !!kind && !!(kind.prefix||kind.suffix||kindQuality(base,kind)); }
// The most quality an item can have by the rules: 20%, 20% more with "+20% to Maximum Quality" on it (Essence of the Breach), and
// what its base adds (more: kindQuality). The base's line and the essence's modifier are one stat in the client's tables, and they
// add up: two real Breach Rings with the essence's modifier have 60% quality. A plan counts on the sum (craftQuality). For a Refined
// Breach Ring, 65%, that is inferred from the same stat; no such ring has been seen (QUALITY_SUM_SEEN, and the plan's note).
const QUALITY_SUM_SEEN={"Breach Ring":true};
function qualityMax(mods,more){ return QUALITY_MAX+(more||0)+(mods.some(m=>(m.groups||[]).includes(MAX_QUALITY_GROUP))?20:0); }
// Said by a plan with catalysts for such a base: what it counts on, and what is not confirmed.
function kindQualityNote(C){
  const more=kindQuality(C.base,C.kind), q=more?craftQuality(C):null; if(!q || !q.tag) return null;
  const both=q.percent>QUALITY_MAX+more;
  return `${C.kind.name}: this base has “+${more}% to Maximum Quality” of its own, so it takes ${QUALITY_MAX+more}% quality where another ${C.base.name.toLowerCase()} takes ${QUALITY_MAX}%. The plan's catalysts bring it to ${q.percent}%.`
    +(!both?"":QUALITY_SUM_SEEN[C.kind.name]?` That is with Essence of the Breach's “+20% to Maximum Quality” on it as well: the two add up, as two real ${C.kind.name}s with ${q.percent}% quality show.`
      :` That is with Essence of the Breach's “+20% to Maximum Quality” on it as well. Inferred, not seen in game: on a Breach Ring the essence's 20% and the ring's own add up (two real ones have 60% quality), and a ${C.kind.name}'s line is the same stat, but no ${C.kind.name} with the essence has been seen. If the two did not add up here, this plan's item would not reach its value.`);
}
// A step that puts "+20% to Maximum Quality" on a base that has such a line of its own, where no real item of that kind has shown
// the two together (code breach_on_breach of a step's unconfirmed): a Refined Breach Ring, not a Breach Ring.
const essenceOnQualityBase=(C,a)=>(a.kind==="essence_upgrade"||a.kind==="essence_replace") && !!a.output && (a.output.groups||[]).includes(MAX_QUALITY_GROUP) && kindQuality(C.base,C.kind)>0 && !QUALITY_SUM_SEEN[C.kind.name];
// The lowest value a tier of a modifier can roll, for a modifier whose text has one number ("+# to maximum Life",
// "+# to Level of all Spell Skills"); null for any other.
function tierFloor(raw,ti){
  if(!raw || !raw.tiers[ti] || (raw.name.match(/#/g)||[]).length!==1) return null;
  const pattern=raw.name.replace(/[.*+?^${}()|[\]\\]/g,"\\$&").replace("#","(-?[\\d.]+)(?:–-?[\\d.]+)?");
  const found=new RegExp("^"+pattern+"$").exec(raw.tiers[ti].val);
  return found?parseFloat(found[1]):null;
}
// Can this modifier be asked for by value on the page? Its text has one number, every tier's lowest roll is a whole number above 0,
// and no tier starts higher than a better one. (A few modifiers have values like 0.57 or 13.1: quality is counted in whole numbers
// here, so those are asked for by tier.) Not one that only desecration, a Bloodvial or the Genesis Tree gives.
function valueAskable(raw){
  if(!raw || raw.des || raw.blood || raw.tree || !raw.tiers.length) return false;
  const f=raw.tiers.map((t,k)=>tierFloor(raw,k));
  return f.every((x,k)=>x!=null && Number.isInteger(x) && x>0 && (!k || x<=f[k-1]));
}
// A value as it is with quality: 1% larger per 1% of quality, rounded down.
function withQuality(value,percent){ return Math.floor(value*(100+percent)/100+1e-9); }
// A wanted modifier that is asked for by value ("+4 or more to Level of all Spell Skills"): the wanted modifier for
// planContext. Its tier is the lowest tier that has the value without quality; when no tier has it, quality has to
// make up the difference (valueNeedsQuality), and the tier named is the best one.
function wantValue(raw,minValue,extra){
  let strict=-1; raw.tiers.forEach((t,k)=>{ const f=tierFloor(raw,k); if(f!=null && f>=minValue) strict=k; });
  return Object.assign(flatten(raw,strict<0?0:strict),{minValue,name:raw.name.replace("#",minValue+" or more")},strict<0?{valueNeedsQuality:true}:{},extra||{});
}
// What quality can do for this craft, or null when no wanted modifier is asked for by value.
//   tag, tool    the catalyst the plan uses (null: none helps), percent: the quality it brings the item to (its
//                maximum: 20%, or 40% when "+20% to Maximum Quality" is a must of the craft, or every wanted modifier is needed; on a base that takes more quality
//                by itself, 20% and what the base adds, or 40% if that is more: see qualityMax), count: how many
//                catalysts that is counted as
//   tiers        per wanted modifier asked for by value (key: id and side): strict, the lowest tier that has the
//                value without quality (-1: none), and loose, the lowest tier that has it with the quality (-1: none)
// One kind of quality is on an item at a time. The plan uses the catalyst the caller names (C.qualityTag), else the
// one that helps the most wanted modifiers.
//   spare        present only where there are any: the wanted modifiers asked for by value that this plan does without. No tier of such a one has the value, by itself or with the
//                quality of this plan's catalysts, though another kind of catalyst would make it; and the goal can be met without it (it is no must, and enough others are left for
//                "at least N"). The search then leaves it out (craft-solver.js, solverValues) and says so. Before, "Life of 125 or more, or Mana of 170 or more: one of them is
//                enough" was refused, because one item cannot carry Flesh and Neural Catalysts, although either mod alone is a craft the planner can do. Where the kind that helps
//                most leaves the goal out of reach and another kind does not, that other kind is the plan's.
function craftQuality(C){
  if(C.qualityPlan!==undefined) return C.qualityPlan;
  const asked=(C.targets||[]).filter(t=>!t.des && typeof t.minValue==="number").map(t=>({t,raw:C.base.mods.find(m=>!m.des && m.id===t.id && m.type===t.type)}))
    .filter(x=>x.raw && tierFloor(x.raw,0)!=null);
  if(!asked.length) return C.qualityPlan=null;
  // (Where every wanted modifier is needed, one that says nothing of it is on every finished item, as a must is.)
  const goal=craftGoal(C), isMust=t=>t.must!=null?!!t.must:!!t.isKeeper || goal.atLeast>=goal.wanted;
  const percent=QUALITY_MAX+kindQuality(C.base,C.kind)+((C.targets||[]).some(t=>(t.groups||[]).includes(MAX_QUALITY_GROUP) && isMust(t))?20:0);      // (the base's own and the essence's add up: qualityMax)
  const lowest=(raw,ok)=>{ let k=-1; raw.tiers.forEach((t,i)=>{ if(ok(tierFloor(raw,i))) k=i; }); return k; };
  const strictOf=x=>lowest(x.raw,f=>f>=x.t.minValue);
  const looseOf=(x,tag)=>(x.raw.tags||[]).includes(tag)?lowest(x.raw,f=>withQuality(f,percent)>=x.t.minValue):-1;
  let tag=null, spare=[];
  if(takesCatalysts(C.base)){
    const helps=g=>asked.filter(x=>looseOf(x,g)>strictOf(x)).length, needs=g=>asked.filter(x=>strictOf(x)<0 && looseOf(x,g)>=0).length;
    const kinds=Object.keys(CATALYSTS), ranked=kinds.filter(g=>helps(g)>0).sort((a,b)=>needs(b)-needs(a) || helps(b)-helps(a) || kinds.indexOf(a)-kinds.indexOf(b));
    // (lost: what a plan with catalysts of kind g can never count. fits: the goal can do without all of that, and each of them is one that another kind would make.)
    const lost=g=>asked.filter(x=>strictOf(x)<0 && looseOf(x,g)<0), fits=g=>{ const out=lost(g); return out.every(x=>kinds.some(h=>looseOf(x,h)>=0)) && !out.some(x=>isMust(x.t)) && goal.wanted-out.length>=goal.atLeast; };
    tag=C.qualityTag&&CATALYSTS[C.qualityTag]?C.qualityTag:ranked.find(fits)||ranked[0]||null;
    if(tag && fits(tag)) spare=lost(tag).map(x=>({t:x.t,tool:CATALYSTS[kinds.find(h=>looseOf(x,h)>=0)]}));
  }
  const tiers=new Map(asked.map(x=>[x.t.id+"|"+x.t.type,{strict:strictOf(x),loose:tag?Math.max(strictOf(x),looseOf(x,tag)):strictOf(x)}]));
  return C.qualityPlan=Object.assign({tag,tool:tag?CATALYSTS[tag]:null,percent,count:Math.ceil(percent/QUALITY_PER_CATALYST),tiers},spare.length?{spare}:{});
}
// ---------- Forgemarks ----------
// Glossary, Forgemarks: "Forgemarks are unfinished Modifiers ... Reforging the item ... will transform each Forgemark
// into a new Fractured Modifier from the pool of Modifiers that could normally appear on the item", "Greater
// Forgemarks transform into Fractured Modifiers with a Minimum Modifier Level of 35" (Perfect: 50), "There is no
// limit to the number of Forgemarks an item can have, but you cannot Forgemark an item that already has a Fractured
// Modifier." The currencies: "Applies a Forgemark in place of a modifier of your choice on a Weapon or Quiver"
// (the three Irons), "on an Armour or Belt" (the Hides), "on an Amulet or Ring" (the Golds), "on a Jewel" (Raw
// Bloodstone). The plain ones show "Maximum Item Level: 64"; Raw Bloodstone shows no such line.
//
// The minimum modifier level of a Greater or Perfect mark is the same one as an orb's: the currency shows the glossary's own entry, "Added random Modifiers are at least this level or higher,
// except if a specific Modifier type would be excluded entirely from being able to roll" (seen on Eternal Gold in the game). So eligibleTiers holds for both.
//
// What a mark looks like: a modifier of its own, a prefix or a suffix without a name. The client's table of modifiers has both, and a real
// item of patch 1.0 (a mace, in tests/support/item-text.cjs) shows "Fractured Suffix Modifier" with the line "Greater Forgemark", in the
// third suffix slot, next to a crafted and a desecrated modifier. The modifier it took the place of is not shown.
//
// Not confirmed, and how the planner takes it (decided by the maintainers): the new modifier comes on the side of
// the mark, with the usual weights. Every plan that uses a mark says so. The planner marks
// ordinary modifiers on Rare items only (the controller texts of these currencies name "a rare weapon", "a rare armour
// or belt", "a rare amulet or ring"; a mark on a crafted or desecrated modifier is not planned), and with a mark on
// the item it does nothing but mark and reforge. (A mark is shown as a Fractured modifier, and such a one "cannot be removed or
// altered". So a Chaos Orb, an Annulment or an essence should leave it alone, and a Fracturing Orb should refuse the item. Nobody
// has shown that, and no plan needs it.) That an item takes a second mark rests on "no limit" in the glossary: the
// first one is a Fractured modifier as well, and in the client's table the marks of a side are of one family. Bloodmarks are a grade of their own: see Bloodvials, below.
//
// Upgrading Forgemarks (grade "upgrading"). Glossary: they "are type of Forgemark that do not roll a new modifier when
// Reforging the item, but instead upgrades the tier of the Forgemarked modifiers by 1 level. They are only available
// in Acts 1 and 2, and cannot be used on items higher than item level 35." The bench's text: "Reforge it to Fracture
// its Forgemarks", so the better modifier is a Fractured one (players say the same). It is refused on a modifier of the
// highest tier ("Selected modifier is already at the highest possible tier"). Players report that the better tier can
// be one that the item's level would not let roll; no text says so, and a plan that relies on it says that.
const MARK_TOOLS={weapon:{plain:"Crimson Iron",greater:"Sanguine Iron",perfect:"Sovereign Iron",upgrading:"Sanguar Resin"},
  armour:{plain:"Scarlet Hide",greater:"Incurable Hide",perfect:"Undying Hide",upgrading:"Sanguar Thread"},
  jewellery:{plain:"Vermilion Gold",greater:"Auric Gold",perfect:"Eternal Gold",upgrading:"Sanguar Oil"},
  jewel:{plain:"Raw Bloodstone"}};
const MARK_GRADES={plain:{minLvl:0,maxItemLvl:64},greater:{minLvl:35},perfect:{minLvl:50},upgrading:{minLvl:0,maxItemLvl:35},blood:{minLvl:65}};
// ---------- Bloodvials ----------
// The vials' own texts: "Applies a Bloodmark in place of a suffix modifier of your choice on a Weapon" (Bloodvial of Komaki), "on an
// Armour Item" (Eldra), "on an Amulet or Ring" (Rithva), "on an Amulet or Belt" (Sevira); for a controller "on a rare weapon", "a rare
// armour or belt", "a rare amulet or ring". The glossary: "Bloodmarks behave identically to Forgemarks, but transform into exclusive
// Bloodforged Modifiers when the item is Reforged. An item may only have a single Bloodmark." (The game's message: "Cannot have more
// than 1 Bloodmark modifier.") And of Forgemarks: "There is no limit to the number of Forgemarks an item can have, but you cannot
// Forgemark an item that already has a Fractured Modifier." So a Bloodmark and Forgemarks go on one item and one Reforge turns them
// all. No other order leaves an item with a Bloodforged modifier and a second fractured one that no essence put there, and one real
// ring in the tests is such an item.
// The client's table has, for each vial, its item classes, a minimum modifier level of 65 (taken as for a Greater or Perfect
// Forgemark: not on an item below that level), and its Bloodforged modifiers by the kind of item (CLIENT_FACTS.bloodvials). The
// data has them on each base: a suffix of one tier that never rolls, with blood: the vials that give it there.
// What the Reforge gives: one of the vial's modifiers for the base that can be on the item, fractured. Nobody has published the
// odds. Each one that can come is taken as equally likely; or, with the player's own chance for the ones that were asked for
// (C.bloodChance), those share that chance and the others share the rest. Every plan with a vial says which.
const BLOOD="blood";
function bloodVials(base){ return [...new Set(base.mods.flatMap(m=>m.blood||[]))].sort(); }
function bloodPool(base,vial){ return base.mods.filter(m=>(m.blood||[]).includes(vial)); }
// The wanted Bloodforged modifier of a craft: one target, however many were asked for. An item holds one Bloodmark, so of several
// that would do it gets one: anyOf has their ids, in the base's order, and any of them on the item is the target (simSatisfies).
// One of them that is of a wanted ordinary modifier's group could never be on the finished item and is left out, where another is left.
// (groups: of one modifier its own. Of several, only what they all share: which of them the item has is not part of the target, so a
// modifier in the way of one of them is not taken to be in the target's way.)
function bloodTarget(base,list,others){
  const taken=new Set((others||[]).flatMap(t=>t.groups||[])), ids=new Set(list.flatMap(t=>t.anyOf||[t.id])), all=base.mods.filter(m=>m.blood && ids.has(m.id)), free=all.filter(m=>!(m.groups||[]).some(g=>taken.has(g))), of=free.length?free:all;
  if(!of.length) return null;
  const must=list.some(t=>t.must===true)?{must:true}:list.every(t=>t.must===false)?{must:false}:{};
  return Object.assign(flatten(of[0],0),{anyOf:of.map(m=>m.id),blood:[...new Set(of.flatMap(m=>m.blood))].sort(),groups:(of[0].groups||[]).filter(g=>of.every(m=>(m.groups||[]).includes(g))),
    name:of.map(m=>m.tiers[0].val).join(" or ")},must);
}
function craftBloodWanted(C){ return (C.targets||[]).find(t=>t.blood && !t.isKeeper)||null; }
const bloodAsked=(t,id)=>!!t && (t.anyOf?t.anyOf.includes(id):t.id===id);
// The currency of each grade for this base. A belt takes the armour's, by the currencies' own texts. (The client's
// table lists belts with amulets and rings as well; the planner keeps to the text.)
function markToolsFor(base){ return MARK_TOOLS[/\bbelt\b/i.test(base.name)?"armour":desOmenFor(base,null).sk]||{}; }
// A Forgemark on the item, in place of the modifier it was put on: it holds that modifier's slot, is a Fractured modifier and belongs to no
// modifier group. (Its id names the modifier, which tells the marks of one item apart: an item can hold several of one
// grade.) An Upgrading one keeps the modifier (keeps: its id and tier), and so its group stays taken.
// (A Bloodmark, grade "blood", is such a mark too. It remembers its vial: that decides what it can become.)
function forgeMark(chosen,grade,vial){
  const keeps=grade==="upgrading";
  return Object.assign({id:"forgemark:"+grade+":"+chosen.id,type:chosen.type,ti:0,tierIdx:0,groups:keeps?[...(chosen.groups||[])]:[],tags:[],des:false,crafted:false,fractured:!keeps,faction:null,source:null,
    mark:grade,name:grade===BLOOD?"Bloodmark":(grade==="plain"?"":grade[0].toUpperCase()+grade.slice(1)+" ")+"Forgemark"},keeps?{keeps:{id:chosen.id,ti:chosen.ti}}:{},grade===BLOOD?{vial}:{});
}
// The order in which the planner takes the marks of one Reforge. Upgrading ones first: their results are certain. Then
// prefixes before suffixes, and on a side plain before Greater before Perfect.
// (The Bloodmark last. No text gives an order; it matters only where one new modifier keeps another out.)
const markRank=m=>m.mark===BLOOD?20:(m.mark==="upgrading"?-10:0)+(m.type==="prefix"?0:4)+["plain","greater","perfect","upgrading"].indexOf(m.mark);
const markBefore=(a,b)=>markRank(a)<markRank(b) || (a.mark==="upgrading" && markRank(a)===markRank(b) && a.id<b.id);
// A mark step for every modifier on this item, one per grade the base has a currency for. Whether each can be used
// is for craftRefusal to say. (The menu holds the grades only: which modifier is marked depends on the item.)
function craftMarkActions(C,st){
  return craftMenu(C).filter(a=>a.kind==="mark"&&a.modId==null).flatMap(a=>st.mods.map(m=>Object.assign({},a,{modId:m.id})));
}
// Two modifiers that stand for what cannot be known in advance: the Unrevealed Desecrated modifier a bone adds, and
// a revealed one that is not the modifier asked for. Both hold a slot on their side and count as the item's one
// desecrated modifier; neither belongs to a modifier group as far as the planner can tell.
const DES_UNREVEALED="desecrated:unrevealed", DES_OTHER="desecrated:other";
const desStandIn=(id,side,extra)=>Object.assign({id,type:side,ti:0,tierIdx:0,groups:[],tags:[],des:true,crafted:false,fractured:false,faction:null,source:null},extra);
function desUnrevealed(side,lord,minLvl){ return desStandIn(DES_UNREVEALED,side,{unrevealed:true,lord:lord||null,minLvl:minLvl||0,name:"Unrevealed Desecrated modifier"}); }
function desOther(side){ return desStandIn(DES_OTHER,side,{unknown:true,name:"a desecrated modifier that was not asked for"}); }
// A third one: a modifier of an item in the player's hand that the planner does not know, a line of the item's text that is in
// no list of this base. It holds a slot on its side and is fractured, crafted or desecrated as the text says. Its level, its group
// and its tags are not known: Omen of Whittling is refused while one that can go is on the item (craftSpec, as for the two above),
// and it is taken to be in no other modifier's way. (flags: {fractured, crafted, des, name: the line}; n keeps two of them apart.)
const UNKNOWN_MOD="unknown:";
function unknownMod(side,flags,n){
  const f=flags||{};
  return {id:UNKNOWN_MOD+(n||0),type:side,ti:0,tierIdx:0,groups:[],tags:[],des:!!(f.des||f.desecrated),crafted:!!f.crafted,fractured:!!f.fractured,faction:null,source:null,
    unknown:true,name:f.name||"a modifier that the planner does not know"};
}
// ---------- the Mark of the Abyssal Lord ----------
// Essence of the Abyss puts "Bears the Mark of the Abyssal Lord" on a Rare item, as a prefix or a suffix (the client's
// table of outcomes has the same weight for both: CLIENT_FACTS.weightedEssences). Glossary: "Desecrating an item with the Mark of the Abyssal Lord modifier always
// removes that modifier, replacing it with an Unrevealed Desecrated modifier of a higher tier." So the bone needs no
// open slot and takes nothing else. Players report: the Mark counts as a crafted modifier; its side is random whichever
// side the removed one was on; with no slot left on one side the game sometimes refuses the essence and takes it on
// another try, so there it ends on the side that has room; the desecrated modifier comes on the Mark's side.
const ABYSS_ESSENCE="Essence of the Abyss", ABYSS_GROUP="EssenceAbyss";
const isAbyssMark=m=>!m.des && (m.groups||[]).includes(ABYSS_GROUP);
// The two Marks of this base with their chances, {prefix, suffix, p: {prefix, suffix}}, or null (a jewel has none).
function abyssMarks(C){
  if(C.abyssMarks!==undefined) return C.abyssMarks;
  const of=side=>C.base.mods.find(m=>m.type===side && !m.des && (m.ess||[]).some(e=>e.n===ABYSS_ESSENCE)), prefix=of("prefix"), suffix=of("suffix");
  const weight=side=>(CLIENT_FACTS.weightedEssences[ABYSS_ESSENCE].find(o=>o.side===side)||{}).weight||0, total=weight("prefix")+weight("suffix");
  return C.abyssMarks=prefix&&suffix?{prefix:sMod(prefix,0,{crafted:true}),suffix:sMod(suffix,0,{crafted:true}),p:{prefix:weight("prefix")/total,suffix:weight("suffix")/total}}:null;
}
// The one desecrated modifier this craft wants on the finished item: one kept from the starting item, or one to add.
// (An item holds one desecrated modifier, so with more than one asked for there is no such modifier.)
function craftDesWanted(C){
  if(C.desWanted!==undefined) return C.desWanted;
  const kept=(C.des||[]).filter(d=>d.keeper).map(d=>d.state||d);
  const list=kept.concat(C.desTargets||[],(C.targets||[]).filter(t=>t.des)).filter((t,i,arr)=>arr.findIndex(x=>x.id===t.id)===i);
  return C.desWanted=list.length===1?list[0]:null;
}
// The wanted modifiers that a bone may give in this craft: none without a typed chance; the one that only desecration gives, where one is
// wanted or kept (an item holds one desecrated modifier, so the bone is that one's); else every ordinary wanted modifier that a bone could
// offer (boneCould), or only those that the player kept the bone for (bone: true on a modifier to add).
function boneCandidates(C){
  if(C.desChance==null) return [];
  const kept=(C.des||[]).filter(d=>d.keeper).map(d=>d.state||d), only=kept.concat(C.desTargets||[],(C.targets||[]).filter(t=>t.des)); if(only.length){ const one=craftDesWanted(C); return one?[one]:[]; }
  // (A modifier that the bone was kept for and that no reveal can offer here, a tier above the item's level: the bone is then for nothing, not for the others behind the player's back.)
  const could=(C.targets||[]).filter(t=>boneCould(C,t)), asked=(C.targets||[]).some(t=>t.bone && !t.isKeeper && !t.des); return asked?could.filter(t=>t.bone && !t.isKeeper):could;
}
// What the typed chance means where a bone may give several wanted modifiers. It is the chance that one reveal offers the EASIEST of them on its side: the one with the highest roll weight
// at the wanted tier or better, among all that a bone may give in this craft on that side (boneCandidates: whether on the item or not, whatever the bone). Another one is counted on with the
// typed chance times its weight over the easiest one's, so never with more than was typed. One candidate on a side, the one that only desecration gives, or the one the bone is kept for: the
// number is that modifier's own. That reveals follow the roll weights is an ASSUMPTION, not confirmed in game: it is the careful reading, for a search aims the bone at whatever is hardest
// to roll. The easiest one is fixed for the craft, not found anew for each bone or each item on the way: an Ancient bone that cannot offer the easiest one would else make the others likelier
// by the planner's choice alone. Sides are apart, for a reveal draws on one side and the weights of two sides share no total. Bases without real weights (weightsKnown): the flat number.
// boneShare(C,t): {share (0..1], times (how many times less often than the easiest), easiest (the name of the side's easiest one, the first of several alike), flat (no real weights)}. A lower limit does not use it (solverRevealReadings).
const BONE_SHARES=new WeakMap();
function boneShares(C){
  const had=BONE_SHARES.get(C); if(had && had.chance===C.desChance && had.targets===C.targets) return had.of;
  const of=new Map(), cands=boneCandidates(C), known=weightsKnown(C.base);
  const weight=t=>{ const raw=t.des?null:C.base.mods.find(x=>x.id===t.id && !x.des && x.type===t.type); return !raw?0:raw.tiers.reduce((n,tier,i)=>n+(i<=simTier(t) && tier.weight>0 && tier.ilvl<=C.itemLvl?tier.weight:0),0); };
  for(const side of ["prefix","suffix"]){ const on=cands.filter(t=>t.type===side), w=on.map(weight), top=Math.max(0,...w), easiest=on[w.indexOf(top)];
    on.forEach((t,k)=>{ const share=known && on.length>1 && top>0 && w[k]>0?Math.min(1,w[k]/top):1; of.set(t.id+"|"+t.type,{share,times:1/share,easiest:known && top>0?easiest.name:t.name,flat:!known && on.length>1}); }); }
  BONE_SHARES.set(C,{chance:C.desChance,targets:C.targets,of}); return of;
}
function boneShare(C,t){ return boneShares(C).get(t.id+"|"+t.type)||{share:1,times:1,easiest:t.name,flat:false}; }
// ---------- one look at the Well of Souls, as the planner counts it ----------
// For each wanted modifier that a bone may give (boneCandidates) and that can be among the offers on this item, the chance that one look offers it: a Map by id. One that cannot come has
// no entry: by its side, the lord that a lich omen named, the minimum modifier level of an Ancient bone, the item's level, or a modifier of its group on the item. (And, in a search that
// counts a modifier as crafted however it came, C.either, that one: such a search takes it from no bone.)
// The chance is the typed one, or its share for a modifier that rolls less often than the easiest one of its side (boneShare). THREE modifiers are offered, so the chances of those that
// can come add up to three at most. Where they would add up to more (four wanted modifiers of one side that can all come, at a typed chance of 100%), no three offers can hold them: each is
// then cut by the same factor, so that they add up to three. That keeps the proportions between them, and never counts on more than was typed. It is no fact about the game, whose odds
// nobody has published: it is the most that three offers can hold of what was typed.
// The search (craft-solver.js, the reveal in solverOutcomesOf), the played-out plan (craftDraw), practice and its odds (practice.js, practiceOffers) all go by this one function. Before,
// each of four modifiers at a typed 100% was "certain" to the plan, and practice offered each in three reveals of four.
const REVEAL_OFFERS=3;
function revealChances(C,st){
  const out=new Map(), hidden=st.mods.find(m=>m.unrevealed); if(!hidden || C.desChance==null) return out;
  const rest={rarity:st.rarity,mods:st.mods.filter(m=>m!==hidden)}, cap=itemCap(C,st); let total=0;
  for(const t of boneCandidates(C)){ const level=desWantedLevel(C,t);
    if(t.type!==hidden.type || hidden.lord && (t.faction||null)!==hidden.lord || level<hidden.minLvl || C.desFor==="ancient" && !(hidden.minLvl>0) || level>C.itemLvl || (C.either||[]).includes(t.id)
      || !legalAdd(rest,sMod(t,simTier(t),{des:true}),cap)) continue;
    const q=C.desChance*boneShare(C,t).share; out.set(t.id,q); total+=q; }
  if(total>REVEAL_OFFERS) for(const [id,q] of out) out.set(id,q*REVEAL_OFFERS/total);
  return out;
}
// Where three offers cannot hold every wanted modifier of a side at the chance the plan would count on: [{side, names, chance: of the easiest one, when every one of them can come}], for the
// plan's note. Empty for nearly every craft: it takes four wanted modifiers on one side and a typed chance above three in four.
function revealCrowded(C){
  const out=[]; if(C.desChance==null) return out;
  for(const side of ["prefix","suffix"]){ const on=boneCandidates(C).filter(t=>t.type===side && !(C.either||[]).includes(t.id)), total=on.reduce((n,t)=>n+C.desChance*boneShare(C,t).share,0);
    if(total>REVEAL_OFFERS) out.push({side,names:on.map(t=>t.name),chance:C.desChance*REVEAL_OFFERS/total}); }
  return out;
}
// A yardstick for the typed chance, not a rule: what the chance would be IF a reveal drew its three offers like ordinary rolls. Three different modifiers of the side, one after
// the other by weight from all that roll on this base at the item's level (minLvl: an Ancient bone's minimum modifier level, as for an orb with one), each at a tier by its weights;
// the wanted one counts at its tier or better. On a side with nothing else on it, so no group is shut out. Modifiers that only desecration gives are NOT in the pool: whether they
// share it, and with what weight, is not known, and with them the figure would be lower. Nobody has confirmed that reveals go by the roll weights at all. null: no real weights,
// or the modifier does not roll here. {chance, echoes (with a second look, Omen of Abyssal Echoes)}.
function boneYardstick(C,t,minLvl){
  if(!weightsKnown(C.base) || t.des) return null;
  const of=x=>eligibleTiers(x,minLvl||0,C.itemLvl).filter(({t})=>t.weight>0), pool=C.base.mods.filter(x=>x.type===t.type && !x.des).map(x=>({x,w:of(x).reduce((n,{t})=>n+t.weight,0)})).filter(e=>e.w>0);
  const mine=pool.find(e=>e.x.id===t.id), W=pool.reduce((n,e)=>n+e.w,0); if(!mine) return null;
  const good=of(mine.x).reduce((n,{t:tier,i})=>n+(i<=simTier(t)?tier.weight:0),0); if(!(good>0)) return null;
  const rest=pool.filter(e=>e!==mine), w=mine.w; let among=w/W;
  for(const a of rest){ const p1=a.w/W, W1=W-a.w; among+=p1*w/W1; for(const b of rest) if(b!==a) among+=p1*(b.w/W1)*w/(W1-b.w); }
  const chance=Math.min(1,among)*good/w; return {chance,echoes:1-(1-chance)*(1-chance)};
}
// Could a reveal offer this ordinary wanted modifier at its tier? Seen on real items: the first tier of a modifier that the base rolls. So: one that rolls here (not one
// that only an essence, a vial or the Genesis Tree gives), that need not be crafted or fractured (no orb locks a desecrated modifier), at a tier of the item's level or below. Not one asked for by value:
// which tier a reveal gives is not known, and the planner takes the wanted one.
function boneCould(C,t,byValue){
  const raw=C.base.mods.find(x=>x.id===t.id && !x.des && x.type===t.type), tier=raw&&raw.tiers[simTier(t)];
  return !!tier && !t.des && !t.blood && !raw.blood && !raw.essOnly && !t.crafted && !t.fractured && !t.mustFracture && !t.source && !treeOnly(C.base,t) && (byValue || typeof t.minValue!=="number") && tier.weight>0 && tier.ilvl<=C.itemLvl && C.base.mods.some(m=>m.des);
}
// The wanted modifiers that a bone might give as well, and that this craft does not take from one: [{name, why}]. why: "value", it is asked for by value; "kept", the player kept the bone
// for another one. A plan says so, and is not called the cheapest: a craft that takes one of them from a bone could cost less.
function boneLeftOut(C){
  if(C.desChance==null || craftDesWanted(C) || (C.desTargets||[]).length || (C.targets||[]).some(t=>t.des)) return [];
  const on=boneCandidates(C); return (C.targets||[]).filter(t=>!on.includes(t) && boneCould(C,t,true)).map(t=>({name:t.name,why:typeof t.minValue==="number"?"value":"kept"}));
}
// Without a typed chance no bone is planned. The wanted modifiers that a bone could give then, whether a bone has a price or not: the plan says that a typed chance could make it cheaper.
function boneUntyped(C){
  if(C.desChance!=null || craftDesWanted(C)) return [];
  return (C.targets||[]).filter(t=>!t.isKeeper && boneCould(C,t,true)).map(t=>t.name);
}
// The yardstick (boneYardstick) for every wanted modifier still to get that a bone could give, typed chance or not: [{name, side, chance, echoes, ancient (with an Ancient bone, or null)}],
// the likeliest first. Empty on a base without real weights. It is shown, never used: the typed number rules.
function boneYard(C){
  if(craftDesWanted(C) || (C.desTargets||[]).length) return [];      // (the bone is for the modifier that only desecration gives: no roll weights to go by)
  const ancient=boneAncientLevel();
  return (C.targets||[]).filter(t=>!t.isKeeper && boneCould(C,t,true)).map(t=>{ const y=boneYardstick(C,t,0), a=y && ancient>0 && ancient<=C.itemLvl && desWantedLevel(C,t)>=ancient?boneYardstick(C,t,ancient):null;
    return y?{name:t.name,side:t.type,chance:y.chance,echoes:y.echoes,ancient:a?a.chance:null}:null; }).filter(Boolean).sort((a,b)=>b.chance-a.chance);
}
// The minimum modifier level of an Ancient bone (40), or 0 where the facts have none.
function boneAncientLevel(){ return Object.values(CLIENT_FACTS.bones||{}).reduce((n,b)=>Math.max(n,b.minModLevel||0),0); }
// Has a bone that this item takes a price in the craft's league? (Without one a typed chance alone brings no bone into a plan: the answer then asks for the price as well.)
function bonePriced(C){
  const league=C.league||"challenge"; return craftMenu(C).some(a=>a.kind==="desecrate" && Object.keys(a.ledger).every(k=>/^omen:/.test(k) || toolAvailable(k,league) && priceSource(keyName(k).name)!=="guess"));
}
// (A wanted modifier that the bone is kept for is no desecrated one where a goal is only tried for what fits on one item: it counts however it comes.)
const boneFree=t=>t.bone && !t.isKeeper && !t.des?Object.assign({},t,{bone:false}):t;
// The same, when it is still to be added (not on the starting item as a keeper); else null.
function craftDesToAdd(C){ const w=craftDesWanted(C); return w && !(C.des||[]).some(d=>d.keeper && (d.state||d).id===w.id)?w:null; }
// The level of the wanted desecrated modifier at its tier (Infinity when the data has none).
// (An ordinary modifier that is wanted through a bone, flattenBone, has the level of the ordinary one's tier.)
function desWantedLevel(C,t){ const raw=C.base.mods.find(x=>x.id===t.id && x.des)||C.base.mods.find(x=>x.id===t.id && !x.des && x.type===t.type), tier=raw&&raw.tiers[simTier(t)]; return tier&&Number.isFinite(tier.ilvl)?tier.ilvl:Infinity; }
// Is this modifier, or one of its group, among these modifiers?
function sharesGroup(mods,mod){ const g=mod.groups||[]; return mods.some(x=>x.id===mod.id || (x.groups||[]).some(gg=>g.includes(gg))); }
// The level of a modifier of the data at one of its tiers. A crafted modifier is one that an essence or alloy gave, and has the level of what
// that one gives. Mostly that is the level of the tier. A few give the same words and numbers as a roll at another level: Perfect Essence of
// Sorcery a wand's +2 to Level of all Spell Skills at 72, where the roll is of 35.
function tierLevel(raw,ti,crafted){ const given=crafted&&raw.ess?raw.ess.find(e=>e.ti===ti):null; return given?given.lvl:raw.tiers[ti].ilvl; }
// The level of a modifier on an item, from the base's data (Infinity when the base does not have it).
function modLevel(C,m){
  if(!C.rawById){ C.rawById=new Map(); C.base.mods.forEach(x=>C.rawById.set(x.id,x)); }
  const raw=C.rawById.get(m.id), ti=Number.isInteger(m.ti)?m.ti:simTier(m); return raw&&raw.tiers[ti]?tierLevel(raw,ti,m.crafted):Infinity;
}
const pickUniform=(pool,R)=>pool[Math.min(pool.length-1,Math.floor(R()*pool.length))];
// One action on one item: either why it cannot be used ({refusal}), or how its result is chosen:
//   rarity    the item's rarity afterwards
//   clear     true: every modifier on the item is discarded first (Orb of Alchemy)
//   remove    {pool} one of these is removed, equal chances   |  {fixed} this one is removed
//   add       {table} a weighted roll from this pool          |  {fixed} this modifier is added
//   fracture  {pool} one of these is fractured, equal chances
//   pending   how many "roll" steps must follow at once;  owed: {side, minLvl} for those steps (absent: anywhere, any level)
//   reset     true: the item is replaced by a fresh Normal base
//   again     the item is replaced by this one: the starting item, as it was (rebuy)
// keep (optional) says which modifiers the caller will not give up to a removal that is certain.
function craftSpec(C,st,a,keep){
  switch(a.kind){
    case "transmute": case "augment":
      return {rarity:"magic",add:{table:C.table(a.side,a.minLvl)}};
    case "regal": case "exalt": {
      const spec={rarity:a.kind==="regal"?"rare":st.rarity,add:{table:C.table(a.side,a.minLvl)}};
      if(a.kind==="exalt" && a.two){
        // Omen of Greater Exaltation: "your next Exalted Orb will add two random modifiers". It needs two open slots,
        // on the side omen's side when one is used; with fewer the orb is refused and nothing is used up (players'
        // reports). The second modifier follows at once as a step of its own, like the modifiers an Orb of Alchemy
        // owes: on the same side and with the same minimum modifier level as the first.
        const lim=craftLimits(itemCap(C,st),st.rarity), open=x=>lim[x]-st.mods.filter(m=>m.type===x).length;
        if((a.side==="any"?open("prefix")+open("suffix"):open(a.side))<2) return {refusal:"needs_two_open_slots"};
        spec.pending=1; spec.owed={side:a.side,minLvl:a.minLvl};
      }
      return spec;
    }
    case "alch":      // "Upgrades a Normal or Magic item to a Rare item with 4 random modifiers. Current modifiers are not retained."
      return {rarity:"rare",clear:true,add:{table:C.table("any",0)},pending:3};
    case "roll": {    // a modifier the last orb still owes: any side and level for an Orb of Alchemy, else as noted in st.owed
      const owed=st.owed||{side:"any",minLvl:0};
      return {rarity:st.rarity,add:{table:C.table(owed.side,owed.minLvl)},pending:st.pending-1,owed:st.pending>1?st.owed||null:null};
    }
    case "restart":
      return {rarity:"normal",reset:true};
    case "rebuy":     // the planner's own step, like starting over: nothing of the old item carries over
      return {rarity:C.start.rarity,again:C.againItem||(C.againItem=craftStart(C))};
    case "annul": {   // side "any": no omen, any modifier that is not fractured. side "des": Omen of Light, "removes only Desecrated modifiers"
      const pool=st.mods.filter(m=>(a.side==="des"?m.des:a.side==="any"||m.type===a.side) && !m.fractured);
      return pool.length?{rarity:st.rarity,remove:{pool}}:{refusal:"no_removable_modifier"};
    }
    case "desecrate": {
      // Glossary, Desecrated Modifiers: "Desecrating an item adds an Unrevealed Desecrated modifier. If modifiers are
      // full then a random modifier is also removed." and "Items with Desecrated Modifiers cannot be Desecrated
      // again." The bone has to be the one for the item's class; a Gnawed bone has a maximum item level and an
      // Ancient bone a minimum modifier level (client table of the bones).
      const bone=CLIENT_FACTS.bones[a.bone];
      if(!bone || a.bone!==a.grade+" "+(BONES[desOmenFor(C.base,null).sk]||{}).bone) return {refusal:"wrong_bone_for_item"};
      if(bone.maxItemLevel!=null && C.itemLvl>bone.maxItemLevel) return {refusal:"item_level_above_bone"};
      if(bone.minModLevel>C.itemLvl) return {refusal:"ineligible_currency"};
      if(st.mods.some(m=>m.des)) return {refusal:"already_desecrated"};
      // On an item with the Mark of the Abyssal Lord the bone takes the Mark's place (side "mark"): no Necromancy omen,
      // no open slot. (A Mark that is fractured cannot be taken; what the bone does then is one wiki's word.)
      const mark=st.mods.find(isAbyssMark), lichFits=()=>!a.lord || !!desOmenFor(C.base,{faction:a.lord}).omen && a.grade!=="Gnawed";
      // A lich omen "will guarantee a random … modifier" of its lord. Where none of that lord's modifiers can come on that side of this item, no text says what the game does, and nobody has
      // reported it: the bone is refused, so nothing is used up for a promise that the planner cannot keep. One can come that is of that side, has a tier from the bone's minimum modifier level
      // up to the item's level, and is of no kind that is on the item. (The craft's own wanted one counts where only a modifier of its kind is in its way: a plan may take that off before the
      // reveal.) Before, a wand took Omen of the Blackblooded for a prefix, of which Kurgal has none on a wand, and the reveal showed three other modifiers.
      const lordless=side=>!!a.lord && !C.base.mods.some(m=>m.des && m.faction===a.lord && m.type===side && m.tiers.some(t=>t.ilvl>=bone.minModLevel && t.ilvl<=C.itemLvl) && ((craftDesWanted(C)||{}).id===m.id || !sharesGroup(st.mods.filter(x=>x!==mark),m)));
      if((a.side==="mark")!==!!mark) return {refusal:mark?"abyssal_mark_takes_the_bone":"no_abyssal_mark"};
      if(mark) return mark.fractured?{refusal:"abyssal_mark_fractured"}:!lichFits()?{refusal:"omen_not_for_this_bone"}:lordless(mark.type)?{refusal:"no_modifier_of_that_lord"}
        :{rarity:st.rarity,remove:{fixed:mark},add:{fixed:desUnrevealed(mark.type,a.lord,bone.minModLevel)}};
      // The planner always names the side with a Necromancy omen, and only desecrates with a slot open on that
      // side: which modifier a bone removes from a full item, and what the omen does when its side is full, is
      // not documented.
      if(st.mods.filter(m=>m.type===a.side).length>=craftLimits(itemCap(C,st),st.rarity)[a.side]) return {refusal:"bone_needs_open_slot"};
      // "your next Weapon or Jewellery Desecration attempt will guarantee a random … modifier" (the three lich omens).
      if(!lichFits()) return {refusal:"omen_not_for_this_bone"};
      if(lordless(a.side)) return {refusal:"no_modifier_of_that_lord"};
      return {rarity:st.rarity,add:{fixed:desUnrevealed(a.side,a.lord,bone.minModLevel)}};
    }
    case "reveal": {
      // "Place an item with an Unrevealed Desecrated Modifier into the slot to reveal its options, then select one
      // to be placed on the item." Three options; with Omen of Abyssal Echoes they can be rerolled once. What is
      // offered is not published. The planner reveals only for a craft that names the desecrated modifier it wants
      // and gives the chance that one reveal offers it (C.desChance, the user's own estimate). The result is that
      // modifier, or "a desecrated modifier that was not asked for": one of the three has to be taken.
      // a.want: the id of the wanted modifier that this reveal goes for, where a bone may give more than one (boneCandidates). The typed chance is for that one
      // alone: another wanted modifier among the three is not counted on. Where it rolls less often than the easiest of them, the plan counts on less than was typed: boneShare.
      const hidden=st.mods.find(m=>m.unrevealed), cands=boneCandidates(C), wanted=a.want!=null?cands.find(t=>t.id===a.want):cands.length===1?cands[0]:null;
      if(!hidden) return {refusal:"nothing_to_reveal"};
      if(C.desChance==null) return {refusal:"reveal_needs_a_chance"};
      if(!wanted) return {refusal:a.want!=null?"reveal_for_another_modifier":"reveal_needs_a_chance"};
      const asked=sMod(wanted,simTier(wanted),{des:true});
      // Can the wanted modifier be among the options at all, and how often is it (revealChances)? With the omen a second set of three is taken to be as likely to hold the modifier as the first.
      const q=revealChances(C,st).get(wanted.id)||0, hit=a.echoes?1-(1-q)*(1-q):q;
      return {rarity:st.rarity,remove:{fixed:hidden},add:{options:[[hit,asked],[1-hit,desOther(hidden.type)]].filter(o=>o[0]>0)}};
    }
    case "quality": {
      // Catalysts, as many as bring the item's quality of that kind to the percentage named.
      if(!takesCatalysts(C.base) || !CATALYSTS[a.tag] || CATALYSTS[a.tag]!==a.tool) return {refusal:"catalyst_not_for_item"};
      const have=st.quality&&st.quality.tag===a.tag?st.quality.pct:0;
      if(!(a.to>have)) return {refusal:"quality_already_there"};
      if(a.to>qualityMax(st.mods,kindQuality(C.base,C.kind))) return {refusal:"quality_above_maximum"};
      return {rarity:st.rarity,quality:{tag:a.tag,pct:a.to}};
    }
    case "mark": {
      const tools=markToolsFor(C.base), grade=MARK_GRADES[a.grade], blood=a.grade===BLOOD;
      if(!grade || (blood?!bloodPool(C.base,a.tool).length:!tools[a.grade] || a.tool!==tools[a.grade])) return {refusal:"wrong_mark_for_item"};
      if(st.rarity!=="rare") return {refusal:"mark_needs_rare_item"};
      if(grade.maxItemLvl!=null && a.tool!==MARK_TOOLS.jewel.plain && C.itemLvl>grade.maxItemLvl) return {refusal:"item_level_above_mark"};
      if(C.itemLvl<grade.minLvl) return {refusal:"ineligible_currency"};
      if(st.mods.some(m=>m.fractured && !m.mark)) return {refusal:"item_has_fractured_modifier"};
      const chosen=st.mods.find(m=>m.id===a.modId);
      if(!chosen) return {refusal:"mark_needs_a_modifier"};
      if(chosen.mark) return {refusal:"already_marked"};                        // "Cannot be applied to Forgemark modifiers."
      if(chosen.crafted||chosen.des) return {refusal:"mark_not_planned_on_this_modifier"};
      if(a.grade==="upgrading" && chosen.ti===0) return {refusal:"mark_at_highest_tier"};
      // A Bloodmark: "in place of a suffix modifier of your choice", and "An item may only have a single Bloodmark".
      if(blood && chosen.type!=="suffix") return {refusal:"bloodmark_needs_a_suffix"};
      if(blood && st.mods.some(m=>m.mark===BLOOD)) return {refusal:"second_bloodmark"};
      return {rarity:st.rarity,remove:{fixed:chosen},add:{fixed:forgeMark(chosen,a.grade,blood?a.tool:null)}};
    }
    case "reforge": {
      // One Reforge turns every mark into a Fractured modifier. The planner takes them one after another (markRank),
      // each from the pool as the item then stands: one step each.
      const next=st.mods.filter(m=>m.mark).reduce((a,b)=>!a||markBefore(b,a)?b:a,null);
      if(!next) return {refusal:"nothing_to_reforge"};
      // An Upgrading Forgemark gives the modifier it is on, one tier better. Nothing is rolled but its numbers.
      if(next.keeps) return {rarity:st.rarity,remove:{fixed:next},add:{fixed:sMod(C.base.mods.find(x=>x.id===next.keeps.id),next.keeps.ti-1,{fractured:true})}};
      // A Bloodmark becomes one of its vial's Bloodforged modifiers for this base: those that can be on the item as it then stands.
      if(next.mark===BLOOD){
        const rest={rarity:st.rarity,mods:st.mods.filter(m=>m!==next)}, can=bloodPool(C.base,next.vial).map(m=>sMod(m,0,{fractured:true})).filter(m=>legalAdd(rest,m,itemCap(C,st)));
        if(!can.length) return {refusal:"bloodmark_has_no_modifier"};
        const want=craftBloodWanted(C), hit=m=>bloodAsked(want,m.id), hits=can.filter(hit).length, q=C.bloodChance;
        const p=m=>q!=null && hits>0 && hits<can.length?(hit(m)?q/hits:(1-q)/(can.length-hits)):1/can.length;
        return {rarity:st.rarity,remove:{fixed:next},add:{options:can.map(m=>[p(m),m]).filter(o=>o[0]>0)}};
      }
      return {rarity:st.rarity,remove:{fixed:next},add:{table:C.table(next.type,MARK_GRADES[next.mark].minLvl)},locked:true};
    }
    case "chaos": {   // removes one modifier, then adds one where there is room, on either side
      let pool=st.mods.filter(m=>!m.fractured && (a.removal!=="prefix"&&a.removal!=="suffix" || m.type===a.removal));
      // Omen of Whittling: the modifier with the lowest modifier level goes; a tie is broken at random.
      // (The level of an unrevealed desecrated modifier, or of one that was not asked for, is not known.)
      if(a.removal==="whittle" && pool.some(m=>m.unrevealed||m.unknown)) return {refusal:"unknown_modifier_level"};
      if(a.removal==="whittle" && pool.length){ const low=Math.min(...pool.map(m=>modLevel(C,m))); pool=pool.filter(m=>modLevel(C,m)===low); }
      return pool.length?{rarity:st.rarity,remove:{pool},add:{table:C.table("any",a.minLvl)}}:{refusal:"no_removable_modifier"};
    }
    case "essence_upgrade": case "essence_replace": {
      const cap=itemCap(C,st);
      if(st.mods.filter(m=>m.crafted).length>=craftedCap(cap)) return {refusal:"crafted_slot_occupied"};
      let rarity=st.rarity,removed=null;
      if(a.kind==="essence_upgrade"){
        if(st.rarity!=="magic") return {refusal:"wrong_essence_rarity"}; rarity="rare";
      } else if(st.rarity!=="rare") return {refusal:"wrong_essence_rarity"};
      if(a.abyss){
        // The Mark of the Abyssal Lord. Never on an item with a desecrated modifier: no bone could turn it any more (a
        // wiki says the game refuses, a player reports being stuck with both). One modifier goes at random, as for the
        // other essences; the Mark then takes either side, or the only one with room. Without an omen and with a side
        // full it is not known where the removal would come from: the planner names the side with the omen.
        const marks=abyssMarks(C), lim=craftLimits(cap,"rare"), full=x=>st.mods.filter(m=>m.type===x).length>=lim[x];
        if(!marks) return {refusal:"unknown_policy_action"};
        if(st.mods.some(m=>m.des)) return {refusal:"abyssal_mark_on_desecrated_item"};
        if(st.mods.some(isAbyssMark)) return {refusal:"illegal_essence_output"};
        if(a.side==="any" && (full("prefix")||full("suffix"))) return {refusal:"essence_needs_room_on_its_side"};
        const pool=st.mods.filter(m=>(a.side==="any"||m.type===a.side) && !m.fractured);
        if(!pool.length) return {refusal:"no_removable_modifier"};
        return {rarity,remove:{pool},add:a.side!=="any" && full(a.side==="prefix"?"suffix":"prefix")?{fixed:marks[a.side]}:{options:[[marks.p.prefix,marks.prefix],[marks.p.suffix,marks.suffix]]}};
      }
      // An essence gives its modifier on an item of any level: a player's report that fits the game's numbers, not
      // confirmed in 1.0 (essenceLevelNote). A craft can be set to keep essences within the item's level.
      if(!C.essencesBelowLevel && modLevel(C,a.output)>C.itemLvl) return {refusal:"essence_above_item_level"};
      const added=sMod(a.output,a.output.ti,{crafted:true});
      if(a.kind==="essence_replace" && a.random){
        // As the game has it: "Removes a random modifier and augments a Rare item with a new guaranteed modifier".
        // Not a fractured one; with a Crystallisation omen, one on the omen's side. One is always removed, even
        // with slots open (players' reports). The game refuses when a modifier of the essence's group is on the
        // item, even if that one could be the one removed.
        if(sharesGroup(st.mods,added)) return {refusal:"illegal_essence_output"};
        // The new modifier needs a slot on its own side afterwards. When that side is full, an omen for the other
        // side makes the game refuse; without an omen, players report that the removal then comes from the full
        // side. The planner does not rely on that: it names the side with the omen. A Liquid Emotion has no omen to
        // name it with, and a full jewel is where emotions are used most: there the report is followed, and the plan
        // says so (EMOTION_NOTE).
        const full=st.mods.filter(m=>m.type===added.type).length>=craftLimits(cap,"rare")[added.type];
        if(full && a.side!==added.type && !a.emotion) return {refusal:"essence_needs_room_on_its_side"};
        const from=full && a.emotion?added.type:a.side, pool=st.mods.filter(m=>(from==="any"||m.type===from) && !m.fractured);
        if(!pool.length) return {refusal:"no_removable_modifier"};
        if(!pool.every(m=>legalAdd({rarity,mods:st.mods.filter(x=>x!==m)},added,cap))) return {refusal:"illegal_essence_output"};
        return {rarity,remove:{pool},add:{fixed:added}};
      }
      if(a.kind==="essence_replace"){
        // The tested strategies only swap when exactly one modifier can be hit, so the removal is certain.
        const pool=st.mods.filter(m=>m.type===a.side && !m.fractured);
        if(pool.length!==1 || (keep && keep(pool[0]))) return {refusal:"unsafe_essence_replacement"};
        removed=pool[0];
      }
      // The game refuses an essence when a modifier of its group is on the item, even the one it would replace
      // ("This item already has a mod of this type"). Otherwise the new modifier must fit once the old one is gone.
      if(sharesGroup(st.mods,added) || !legalAdd({rarity,mods:st.mods.filter(m=>m!==removed)},added,cap)) return {refusal:"illegal_essence_output"};
      return {rarity,remove:removed?{fixed:removed}:null,add:{fixed:added}};
    }
    case "flux": {
      const lines=fluxLines(C.base), pool=[]; let held=false; if(!lines.length) return {refusal:"flux_not_for_item"};
      if(st.mods.some(m=>!m.fractured && (m.unknown || fluxDesecrated(C.base,m,a.to)))) return {refusal:"flux_beside_unknown"};
      for(const m of st.mods){
        const f=m.des||m.unrevealed||m.mark?null:fluxOf(C.base,m); if(!f || m.fractured || f.element===a.to || f.element==="chaos") continue; const raw=f.line.mods[a.to], ti=fluxTier(f.line,m.ti,a.to);
        if(st.mods.some(x=>(x.groups||[]).some(g=>raw.groups.includes(g)))){ held=true; continue; }
        if(raw.tiers[ti].ilvl>C.itemLvl) return {refusal:"flux_above_item_level"}; pool.push([m,sMod(raw,ti,m.crafted?{crafted:true}:{})]);
      }
      return held?{refusal:"flux_type_already_there"}:pool.length?{rarity:st.rarity,convert:pool}:{refusal:"nothing_to_convert"};
    }
    case "socket": {
      // A rune, with an Artificer's Orb only if needed. The rune's limit is the item's from now on, and the socket is taken for good. No
      // text names a rarity; the glossary's example for the suffix has a Magic and a Rare item.
      if(!C.runeSteps || !C.runeSteps.includes(a.rune)) return {refusal:"unknown_policy_action"};
      if(st.runes.includes(a.rune)) return {refusal:"rune_already_socketed"};            // "Limited to 1"
      const room=socketRoom(C,st.copiedSockets), held=runesIn(C,st.runes).length;
      if(held+room.other>=room.max) return {refusal:"no_room_for_a_socket"};
      if(!!a.existing!==socketOpen(room,held)) return {refusal:"wrong_socket_step"};
      return {rarity:st.rarity,socket:a.rune};
    }
    case "fracture": {
      // Patch 1.0: a Rare item with at least four fracturable modifiers and no fractured one. A desecrated modifier
      // is never fractured and does not count (glossary, Fractured Modifiers). A crafted modifier counts and can be
      // the one locked: the glossary says crafted modifiers "otherwise behave identically to other Modifiers", and
      // Essence of the Breach adds a "Fractured Crafted modifier". A player has locked a modifier of an essence with
      // this orb in the game (patch 1.0.1).
      const pool=st.mods.filter(m=>!m.fractured&&!m.des);
      if(st.rarity!=="rare" || pool.length<4 || st.mods.some(m=>m.fractured)) return {refusal:"ineligible_fracture"};
      return {rarity:st.rarity,fracture:{pool}};
    }
  }
  return {refusal:"unknown_policy_action"};
}
// One sampled result, or {refusal}. The random draws are made in a fixed order (removal, addition, fracture)
// and a removal from a pool always draws, even from a pool of one, so a seed always replays the same craft.
function craftDraw(C,st,a,R,keep){
  const early=craftPrecheck(C,st,a); if(early) return {refusal:early};
  const spec=craftSpec(C,st,a,keep); if(spec.refusal) return spec;
  if(spec.convert){ const [m,x]=pickUniform(spec.convert,R); return {rarity:spec.rarity,removed:m,added:x,fractured:null}; }
  const removed=spec.remove?(spec.remove.fixed||pickUniform(spec.remove.pool,R)):null;
  let added=null;
  if(spec.add){
    if(spec.add.fixed) added=spec.add.fixed;
    else if(spec.add.options){ let r=R(); added=spec.add.options[spec.add.options.length-1][1]; for(const [p,m] of spec.add.options){ r-=p; if(r<0){ added=m; break; } } }
    else {
      // The new modifier is rolled onto the item as it is after the removal (or empty, for an Orb of Alchemy).
      const rolled=rollFrom(spec.add.table,{rarity:spec.rarity,mods:spec.clear?[]:removed?st.mods.filter(m=>m!==removed):st.mods},itemCap(C,st),R);
      if(!rolled) return {refusal:"empty_eligible_pool"};
      added=sMod(rolled.mod,rolled.ti,spec.locked?{fractured:true}:undefined);
    }
  }
  const result={rarity:spec.rarity,removed,added,fractured:spec.fracture?pickUniform(spec.fracture.pool,R):null};
  return spec.clear||spec.reset||spec.again||spec.socket||spec.quality||spec.pending!=null?craftExtras(result,spec):result;
}
// The parts of a result that only the newer actions have.
function craftExtras(result,spec){
  if(spec.quality) result.quality=spec.quality;
  if(spec.clear) result.cleared=true;
  if(spec.reset) result.reset=true;
  if(spec.again) result.again=spec.again;
  if(spec.socket) result.socketed=spec.socket;
  if(spec.pending!=null){ result.pending=spec.pending; if(spec.owed) result.owed=spec.owed; }
  return result;
}
// What holds for every action before its own rule is looked at: the action is one the engine knows, the item
// can still be changed, an orb is used on the rarity it works on, and a Greater or Perfect orb on an item of
// at least its minimum modifier level. (An Annulment on a Normal item is refused further down: nothing to remove.)
const ORB_RARITY={transmute:["normal"],augment:["magic"],regal:["magic"],exalt:["rare"],chaos:["rare"],alch:["normal","magic"],roll:["rare"],desecrate:["rare"],flux:["magic","rare"]};
const ADD_SIDES=["any","prefix","suffix"], CHAOS_REMOVALS=["any","prefix","suffix","whittle"];
function craftPrecheck(C,st,a){
  if(!CRAFT_KINDS.includes(a.kind)) return "unknown_policy_action";
  // The three modifiers still owed by an Orb of Alchemy come before anything else, and only then: the orb gives
  // all four at once, so nothing can happen in between.
  if(st.pending>0 ? a.kind!=="roll" : a.kind==="roll") return st.pending>0?"roll_pending":"unknown_policy_action";
  // A fresh base can replace any item, whatever state it is in; it only needs a price. So can another item like the
  // one the craft started from.
  if(a.kind==="restart") return C.basePrice==null?"no_base_price":rareOnlyBase(C.baseType)?"base_only_comes_as_rare":null;
  if(a.kind==="rebuy"){
    if(C.startPrice==null) return "no_start_price";
    if(C.startLegal==null) C.startLegal=!simStateError(craftStart(C),itemCap(C,craftStart(C)));      // an item that cannot exist cannot be bought
    return C.startLegal?null:"illegal_start_item";
  }
  if(st.corrupted||st.sanctified||st.mirrored) return "item_cannot_be_modified";
  if(a.kind!=="mark" && a.kind!=="reforge" && st.mods.some(m=>m.mark)) return "forgemarks_first";
  // Quality is the last thing done to an item: whether any other step leaves it on the item is not documented.
  if(a.kind!=="quality" && st.quality && st.quality.pct>0) return "quality_is_last";
  const needs=ORB_RARITY[a.kind];
  if(needs){
    if(!needs.includes(st.rarity)) return "wrong_rarity_for_orb";
    if(a.kind==="alch"||a.kind==="roll") return null;
    if(a.kind==="flux") return FLUXES[a.tool] && FLUXES[a.tool]===a.to?null:"unknown_policy_action";
    if(a.kind==="desecrate") return a.side==="prefix"||a.side==="suffix"||a.side==="mark"?null:"unknown_policy_action";
    if(!ADD_SIDES.includes(a.side) || !(a.minLvl>=0)) return "unknown_policy_action";
    if(a.kind==="chaos" && (a.side!=="any" || !CHAOS_REMOVALS.includes(a.removal))) return "unknown_policy_action";
    if(C.itemLvl<a.minLvl) return "ineligible_currency";
  }
  if((a.kind==="essence_upgrade"||a.kind==="essence_replace") && !(a.output&&a.output.id) && !a.abyss) return "unknown_policy_action";
  if(a.kind==="essence_replace" && a.random && !ADD_SIDES.includes(a.side)) return "unknown_policy_action";
  return null;
}
// The modifiers a weighted roll can give on this item, with the total of their weights.
// (cap: the limits of the item that is rolled on.)
function craftRollPool(C,mods,spec,cap){
  const probe={rarity:spec.rarity,mods},items=spec.add.table.items.filter(c=>legalAdd(probe,c.mod,cap));
  return {items,tot:items.reduce((n,c)=>n+c.mod.tiers[c.ti].weight,0)};
}
// The modifier that a result's removal takes away, one entry per possibility (null: nothing is removed).
function craftRemovals(spec){ return spec.remove?(spec.remove.fixed?[spec.remove.fixed]:spec.remove.pool):[null]; }
// The modifiers the new one is rolled onto: none after an Orb of Alchemy, else the item without the removed one.
function craftRollBase(st,spec,removed){ return spec.clear?[]:removed?st.mods.filter(m=>m!==removed):st.mods; }
// Why this action cannot be used on this item, or null when the rules allow it. No randomness.
function craftRefusal(C,st,a,keep){
  const early=craftPrecheck(C,st,a); if(early) return early;
  const spec=craftSpec(C,st,a,keep); if(spec.refusal) return spec.refusal;
  // A roll must be able to give something, whichever modifier was removed before it.
  if(spec.add&&spec.add.table&&craftRemovals(spec).some(m=>!(craftRollPool(C,craftRollBase(st,spec,m),spec,itemCap(C,st)).tot>0))) return "empty_eligible_pool";
  return null;
}
// What the planner assumes about Omen of Greater Exaltation, said wherever a plan uses it. The item's own text is
// only "your next Exalted Orb will add two random modifiers"; the rest is what players and guides report.
const GREATER_EXALTATION_NOTE="Omen of Greater Exaltation: the plan uses it only when two slots are open, on the side omen's side when one is used with it (players report that the orb is refused otherwise; with a side omen that is not confirmed in game). Both modifiers are taken to follow the side omen and the orb's minimum modifier level, and to be drawn one after the other.";
const CRAFT_REFUSAL_TEXT={
  unknown_policy_action:"This is not an action the planner knows.",
  item_cannot_be_modified:"A corrupted, sanctified or mirrored item cannot be crafted on.",
  wrong_rarity_for_orb:"This orb cannot be used on an item of this rarity.",
  ineligible_currency:"The item's level is below this orb's minimum modifier level.",
  empty_eligible_pool:"No modifier can be added: there is no open slot on that side, or nothing left that can roll.",
  no_removable_modifier:"There is no modifier on that side that can be removed.",
  crafted_slot_occupied:"The item already has a crafted modifier.",
  abyssal_mark_on_desecrated_item:"With a desecrated modifier on the item no bone could turn the Mark of the Abyssal Lord any more.",
  abyssal_mark_takes_the_bone:"The item bears the Mark of the Abyssal Lord: the bone takes its place, and no Necromancy omen goes with it.",
  no_abyssal_mark:"Without a Necromancy omen the planner uses a bone only on an item that bears the Mark of the Abyssal Lord.",
  abyssal_mark_fractured:"The Mark of the Abyssal Lord on this item is fractured, so a bone cannot replace it.",
  wrong_essence_rarity:"This essence cannot be used on an item of this rarity.",
  unsafe_essence_replacement:"The essence would not be certain to remove the one unwanted modifier.",
  wrong_mark_for_item:"This Forgemark currency is not the one for this kind of item.",
  mark_needs_rare_item:"The planner places Forgemarks on Rare items only.",
  item_level_above_mark:"The item's level is too high for this Forgemark: a plain one goes up to item level 64, an Upgrading one up to 35.",
  mark_at_highest_tier:"The chosen modifier is already at the highest tier, so an Upgrading Forgemark cannot be put on it.",
  item_has_fractured_modifier:"An item that already has a Fractured modifier cannot be Forgemarked.",
  mark_needs_a_modifier:"A Forgemark replaces a modifier that is on the item: none was chosen, or the chosen one is not there.",
  already_marked:"A Forgemark cannot be applied to a Forgemark.",
  mark_not_planned_on_this_modifier:"The planner does not place a Forgemark on a crafted or desecrated modifier.",
  nothing_to_reforge:"There is no Forgemark on the item to reforge.",
  bloodmark_needs_a_suffix:"A Bloodvial applies its Bloodmark in place of a suffix.",
  second_bloodmark:"An item may only have a single Bloodmark.",
  bloodmark_has_no_modifier:"None of the vial's Bloodforged modifiers can be on this item: each is of the kind of a modifier that is on it.",
  catalyst_not_for_item:"Catalysts add quality to rings and amulets, each kind with its own catalyst.",
  quality_already_there:"The item already has that much quality of this kind.",
  quality_above_maximum:"The item does not take that much quality: 20% at most, 40% with \"+20% to Maximum Quality\" on it, and what a Breach Ring's own line adds.",
  quality_is_last:"The planner applies quality last: whether another step leaves it on the item is not documented.",
  forgemarks_first:"With a Forgemark on the item the planner only marks and reforges: what else such an item takes is not documented.",
  essence_needs_room_on_its_side:"The essence's modifier needs a slot on its own side: that side is full, and the removal is not named to come from it.",
  essence_above_item_level:"The essence's modifier is above the item's level, and this craft is set to keep essences within it.",
  illegal_essence_output:"The essence's modifier cannot go on this item, or a modifier of its type is already on it.",
  ineligible_fracture:"A Fracturing Orb needs a Rare item with at least four fracturable modifiers and no fractured one; desecrated modifiers do not count.",
  flux_not_for_item:"A Flux needs an item that can have resistances of all four kinds.",
  nothing_to_convert:"There is no resistance on the item that this Flux could change: it takes one of another element that is not fractured.",
  flux_type_already_there:"The item already has a resistance of the kind this Flux makes. What the game does then is not known.",
  flux_above_item_level:"The resistance this Flux would make has a higher level than the item. Whether the game allows that is not known.",
  flux_beside_unknown:"There is a modifier on the item that this Flux could take as well, or that the planner does not know.",
  roll_pending:"The modifiers the last orb still owes come first.",
  needs_two_open_slots:"With Omen of Greater Exaltation an Exalted Orb needs two open modifier slots, on the side omen's side when one is used.",
  no_base_price:"Starting over needs the price of a fresh base.",
  base_only_comes_as_rare:"A base of this kind only comes as Rare, so there is no fresh Normal one to start over on.",
  wrong_bone_for_item:"This bone is for another kind of item.",
  item_level_above_bone:"A Gnawed bone cannot be used on an item above item level 64.",
  already_desecrated:"The item already has a desecrated modifier; it cannot be desecrated again until that one is removed.",
  bone_needs_open_slot:"The planner only desecrates with a slot open on the side its omen names: what a bone removes from a full item is not documented.",
  omen_not_for_this_bone:"The lich omens are for the desecration of weapons and jewellery, and are not planned with a Gnawed bone.",
  no_modifier_of_that_lord:"The lich omen guarantees a modifier of its lord, and none of that lord's modifiers can come on that side of this item. What the game does then is not known.",
  nothing_to_reveal:"There is no Unrevealed Desecrated modifier on the item.",
  reveal_needs_a_chance:"The planner reveals only when the craft names the desecrated modifier it wants and the chance that a reveal offers it.",
  unknown_modifier_level:"Omen of Whittling removes the modifier with the lowest level, and the level of one modifier on this item is not known: a desecrated one that is not revealed or was not asked for, or one that the planner does not know.",
  rune_already_socketed:"This rune is in the item already, and an item takes one of it.",
  no_room_for_a_socket:"The item has no room for another socket.",
  wrong_socket_step:"Use an empty socket before adding another one.",
  no_start_price:"Buying the starting item again needs its price.",
  illegal_start_item:"The starting item is not one that can exist, so there is no other one like it to buy."};
// Every result the action can have on this item, each with its exact chance. The chances add up to 1.
// Throws when the rules refuse the action, so a wrong plan cannot run silently; ask craftRefusal first.
function craftOutcomes(C,st,a,keep){
  const refusal=craftRefusal(C,st,a,keep);
  if(refusal) throw Object.assign(new Error(`${a.kind}: ${CRAFT_REFUSAL_TEXT[refusal]||refusal}`),{code:refusal});
  const spec=craftSpec(C,st,a,keep), extra=spec.clear||spec.reset||spec.again||spec.socket||spec.quality||spec.pending!=null;
  const make=(p,removed,added,fractured)=>{ const r={p,rarity:spec.rarity,removed,added,fractured}; return extra?craftExtras(r,spec):r; };
  if(spec.convert) return spec.convert.map(([m,x])=>make(1/spec.convert.length,m,x,null));
  if(spec.fracture) return spec.fracture.pool.map(m=>make(1/spec.fracture.pool.length,null,null,m));
  const removals=craftRemovals(spec), out=[];
  for(const m of removals){
    if(!spec.add || spec.add.fixed){ out.push(make(1/removals.length,m,spec.add?spec.add.fixed:null,null)); continue; }
    if(spec.add.options){ spec.add.options.forEach(([p,x])=>out.push(make(p/removals.length,m,x,null))); continue; }
    const pool=craftRollPool(C,craftRollBase(st,spec,m),spec,itemCap(C,st));
    pool.items.forEach(c=>out.push(make(c.mod.tiers[c.ti].weight/pool.tot/removals.length,m,sMod(c.mod,c.ti,spec.locked?{fractured:true}:undefined),null)));
  }
  return out;
}
// The item's modifiers after a result, as a new list.
function craftResultMods(st,result){
  if(result.reset) return [];
  if(result.again) return result.again.mods.map(m=>Object.assign({},m,{groups:[...(m.groups||[])]}));
  let mods=result.cleared?[]:result.removed?st.mods.filter(m=>m!==result.removed):st.mods.slice();
  if(result.fractured) mods=mods.map(m=>m===result.fractured?Object.assign({},m,{fractured:true}):m);
  if(result.added) mods.push(result.added);
  return mods;
}
// The runes in the item's sockets after a result, as a new list; null in a craft whose runes are no steps. A fresh base
// has none, another item like the starting one has what that one had, and a step that sockets one adds it.
function craftResultRunes(st,result){
  if(!st.runes) return null;
  return result.reset?[]:result.again?[...(result.again.runes||[])]:result.socketed?st.runes.concat([result.socketed]):st.runes.slice();
}
function restoreSockets(item,result){
  if(result.again && result.again.copiedSockets) item.copiedSockets=true;
  else delete item.copiedSockets;
}
// The item after a result. The item passed in is not changed.
function craftResultState(st,result){
  const next=Object.assign({},st,{rarity:result.rarity,mods:craftResultMods(st,result)});
  if(st.runes) next.runes=craftResultRunes(st,result);
  if(result.reset || result.again) restoreSockets(next,result);
  if(result.quality) next.quality={tag:result.quality.tag,pct:result.quality.pct};
  if(result.reset||result.again) delete next.quality;
  if(result.reset) next.corrupted=next.sanctified=next.mirrored=false;
  if(result.again){ next.corrupted=!!result.again.corrupted; next.sanctified=!!result.again.sanctified; next.mirrored=!!result.again.mirrored; }
  if(result.pending>0){ next.pending=result.pending; if(result.owed) next.owed=result.owed; else delete next.owed; }
  else { delete next.pending; delete next.owed; }
  return next;
}
// Every action the engine knows for this base, each with the currency it uses up. Built once per context.
function craftMenu(C){
  if(C.menu) return C.menu;
  const sides=["prefix","suffix"],menu=[],orb=k=>({orb:k,minLvl:ORB_MIN_LVL[k]});
  ORB_FAMILY.transmute.forEach(k=>menu.push({kind:"transmute",...orb(k),side:"any",ledger:{["orb:"+k]:1}}));
  ORB_FAMILY.augment.forEach(k=>menu.push({kind:"augment",...orb(k),side:"any",ledger:{["orb:"+k]:1}}));
  ORB_FAMILY.regal.forEach(k=>{
    menu.push({kind:"regal",...orb(k),side:"any",ledger:{["orb:"+k]:1}});
    sides.forEach(side=>menu.push({kind:"regal",...orb(k),side,ledger:{["orb:"+k]:1,["omen:"+REGAL_OMEN[side]]:1}}));
  });
  menu.push({kind:"alch",ledger:{"orb:alch":1}},{kind:"roll",ledger:{}});
  ORB_FAMILY.exalt.forEach(k=>{
    menu.push({kind:"exalt",...orb(k),side:"any",ledger:{["orb:"+k]:1}});
    sides.forEach(side=>menu.push({kind:"exalt",...orb(k),side,ledger:{["orb:"+k]:1,["omen:"+ADD_OMEN[side]]:1}}));
    // With Omen of Greater Exaltation: two modifiers, alone or with a side omen.
    menu.push({kind:"exalt",...orb(k),side:"any",two:true,ledger:{["orb:"+k]:1,"omen:greater_exalt":1}});
    sides.forEach(side=>menu.push({kind:"exalt",...orb(k),side,two:true,ledger:{["orb:"+k]:1,["omen:"+ADD_OMEN[side]]:1,"omen:greater_exalt":1}}));
  });
  menu.push({kind:"annul",side:"any",ledger:{"orb:annul":1}});
  sides.forEach(side=>menu.push({kind:"annul",side,ledger:{"orb:annul":1,["omen:"+ANNUL_OMEN[side]]:1}}));
  ORB_FAMILY.chaos.forEach(k=>{
    menu.push({kind:"chaos",...orb(k),side:"any",removal:"any",ledger:{["orb:"+k]:1}});
    menu.push({kind:"chaos",...orb(k),side:"any",removal:"whittle",ledger:{["orb:"+k]:1,"omen:whittle":1}});
    sides.forEach(side=>menu.push({kind:"chaos",...orb(k),side:"any",removal:side,ledger:{["orb:"+k]:1,["omen:"+ERASE_OMEN[side]]:1}}));
  });
  // Essences with one fixed outcome on this base (the same ones essenceRecipes offers).
  // (Of several that give one modifier, the lowest modifier level first: at equal prices the search takes the first.)
  C.base.mods.forEach(raw=>[...(raw.ess||[])].sort((a,b)=>a.lvl-b.lvl).forEach(e=>{
    if(raw.des || e.alt || !Number.isInteger(e.ti) || !raw.tiers[e.ti]) return;
    const output=essenceOutput(raw,e);
    if(e.kind==="u") menu.push({kind:"essence_upgrade",targetId:raw.id,essence:e.n,output,ledger:{["ess:"+e.n]:1}});
    // A Liquid Emotion on a jewel is the same swap, always without an omen: the Crystallisation omens name Alloys and
    // Perfect and Corrupted Essences, and nobody reports what they do with an emotion.
    else if(e.emotion) menu.push({kind:"essence_replace",targetId:raw.id,essence:e.n,emotion:true,side:"any",random:true,output,ledger:{["ess:"+e.n]:1}});
    else if(e.kind==="r"){
      const withOmen=side=>({["ess:"+e.n]:1,["omen:"+(side==="prefix"?"sin_cryst":"dex_cryst")]:1});
      // With a Crystallisation omen, only when exactly one modifier can be hit (what the tested strategies use) ...
      sides.forEach(side=>menu.push({kind:"essence_replace",targetId:raw.id,essence:e.n,side,output,ledger:withOmen(side)}));
      // ... and as the game has it: one of the modifiers it can remove, at random. With an omen, or without one.
      sides.forEach(side=>menu.push({kind:"essence_replace",targetId:raw.id,essence:e.n,side,random:true,output,ledger:withOmen(side)}));
      menu.push({kind:"essence_replace",targetId:raw.id,essence:e.n,side:"any",random:true,output,ledger:{["ess:"+e.n]:1}});
    }
  }));
  menu.push({kind:"fracture",ledger:{"orb:fracture":1}});
  if(fluxLines(C.base).length) for(const tool in FLUXES) menu.push({kind:"flux",tool,to:FLUXES[tool],ledger:{["flux:"+tool]:1}});
  // Essence of the Abyss, on a base that has the Mark: with either Crystallisation omen, or without one.
  if(abyssMarks(C)) sides.concat("any").forEach(side=>menu.push({kind:"essence_replace",essence:ABYSS_ESSENCE,abyss:true,side,random:true,
    ledger:Object.assign({["ess:"+ABYSS_ESSENCE]:1},side==="any"?{}:{["omen:"+(side==="prefix"?"sin_cryst":"dex_cryst")]:1})}));
  // Desecration, on a base that has desecrated modifiers: the bone of the item's class in each grade with the
  // Necromancy omen of either side, and with the lich omen as well when the wanted desecrated modifier belongs to a
  // lord and the item takes that omen; the reveal with and without Omen of Abyssal Echoes; an Orb of Annulment with
  // Omen of Light.
  const boneOf=BONES[desOmenFor(C.base,null).sk], wanted=craftDesWanted(C), lich=wanted&&wanted.faction?desOmenFor(C.base,wanted).omen:null;
  if(boneOf && C.base.mods.some(m=>m.des)){
    Object.keys(BONE_TIERS).forEach(grade=>{
      const bone=grade+" "+boneOf.bone; if(!CLIENT_FACTS.bones[bone]) return;
      sides.forEach(side=>{
        const necro=side==="prefix"?"sin_necro":"dex_necro";
        menu.push({kind:"desecrate",bone,grade,side,lord:null,ledger:{["bone:"+bone]:1,["omen:"+necro]:1}});
        if(lich && wanted.type===side && grade!=="Gnawed") menu.push({kind:"desecrate",bone,grade,side,lord:wanted.faction,ledger:{["bone:"+bone]:1,["omen:"+necro]:1,["omen:"+lich]:1}});
      });
      // On an item with the Mark of the Abyssal Lord: the bone alone, or with the lich omen.
      if(abyssMarks(C)){
        menu.push({kind:"desecrate",bone,grade,side:"mark",lord:null,ledger:{["bone:"+bone]:1}});
        if(lich && grade!=="Gnawed") menu.push({kind:"desecrate",bone,grade,side:"mark",lord:wanted.faction,ledger:{["bone:"+bone]:1,["omen:"+lich]:1}});
      }
    });
    // (The reveal: one step for each wanted modifier that a bone may give here, where there are several.)
    const cands=boneCandidates(C); for(const want of cands.length>1?cands.map(t=>t.id):[null]) menu.push(Object.assign({kind:"reveal",echoes:false,ledger:{}},want==null?{}:{want,wantName:cands.find(t=>t.id===want).name}),Object.assign({kind:"reveal",echoes:true,ledger:{"omen:ab_echoes":1}},want==null?{}:{want,wantName:cands.find(t=>t.id===want).name}));
    menu.push({kind:"annul",side:"des",ledger:{"orb:annul":1,"omen:ab_light":1}});
  }
  // Quality: the catalysts of the kind this craft uses (craftQuality), as many as bring the item to the quality it
  // plans with. Only a craft that asks for a modifier by value has the step.
  const quality=craftQuality(C);
  if(quality && quality.tag) menu.push({kind:"quality",tag:quality.tag,to:quality.percent,tool:quality.tool,ledger:{["cat:"+quality.tool]:quality.count}});
  // Forgemarks: one mark step per grade this base has a currency for (the modifier to mark is chosen per item, see
  // craftMarkActions), and the Reforge, which costs nothing.
  const marks=markToolsFor(C.base);
  Object.keys(MARK_GRADES).forEach(grade=>{ if(marks[grade]) menu.push({kind:"mark",grade,tool:marks[grade],ledger:{["mark:"+marks[grade]]:1}}); });
  // The Bloodvials that have a Bloodforged modifier for this base (bloodVials): each puts a Bloodmark on a suffix.
  bloodVials(C.base).forEach(vial=>menu.push({kind:"mark",grade:BLOOD,tool:vial,ledger:{["mark:"+vial]:1}}));
  if(Object.keys(marks).length || bloodVials(C.base).length) menu.push({kind:"reforge",ledger:{}});
  // The ledger belongs to the action. Exactly one of the two socket actions can apply on any given item.
  for(const rune of C.runeSteps||[]){
    const ledger={["rune:"+AUGMENT_RUNES[rune]]:1}, room=C.freshSockets;
    if(socketOpen(room,0) || C.startSockets && socketOpen(C.startSockets,0)) menu.push({kind:"socket",rune,existing:true,ledger});
    if(room.max>room.present) menu.push({kind:"socket",rune,ledger:{"orb:artificer":1,...ledger}});
  }
  if(startsOver(C)) menu.push({kind:"restart",ledger:{[NEW_BASE]:1}});      // (not on a base that only comes as Rare: rareOnlyBase)
  if(C.startPrice!=null) menu.push({kind:"rebuy",ledger:{[SAME_ITEM]:1}});
  return C.menu=menu;
}
// The actions the rules allow on this item now. Tools the craft's league cannot obtain are left out.
function legalCraftActions(C,st,keep){
  const league=C.league||"challenge";
  return craftMenu(C).filter(a=>!(a.kind==="mark"&&a.modId==null)).concat(craftMarkActions(C,st))
    .filter(a=>Object.keys(a.ledger).every(k=>toolAvailable(k,league)) && !craftRefusal(C,st,a,keep));
}
// The runes in the starting item: those the caller names, and any it must have to hold what it holds (four suffixes, or
// two crafted modifiers).
function startRunesOf(C){
  const plain=limitsWith(C.base,false,false,C.kind), room=craftLimits(plain,C.start.rarity), has=C.start.mods;
  return runeKeysOf([...(C.startRunes||[]),has.filter(m=>m.type==="suffix").length>room.suffix?"serles":"",has.filter(m=>m.crafted).length>1?"astrids":""]);
}
// The item a craft starts from, as its own copy.
function craftStart(C){
  return simSnapshot({...(C.runeSteps?{runes:startRunesOf(C),...(C.runeSteps.length && C.startSockets?{copiedSockets:true}:{})}:{}),rarity:C.start.rarity,mods:C.start.mods.map(m=>sMod(m,simTier(m))),corrupted:C.start.corrupted,sanctified:C.start.sanctified,mirrored:C.start.mirrored});
}
// Can this target be rolled: a tier at least as good as the wanted one, within the item's level, with a spawn weight?
function targetRollable(C,t){
  const raw=C.base.mods.find(x=>x.id===t.id && x.type===t.type && !x.des);
  return !!raw && raw.tiers.some((x,i)=>i<=simTier(t) && x.ilvl<=C.itemLvl && x.weight>0);
}
// Can an Upgrading Forgemark lift a rolled modifier to the wanted tier: the tier just below it has to roll on this item.
function targetUpgradable(C,t){
  const raw=C.base.mods.find(x=>x.id===t.id && x.type===t.type && !x.des), below=raw&&raw.tiers[simTier(t)+1];
  return !!below && !!markToolsFor(C.base).upgrading && C.itemLvl<=MARK_GRADES.upgrading.maxItemLvl && below.ilvl<=C.itemLvl && below.weight>0;
}
// Can an Upgrading Forgemark be put on any modifier of this kind that has rolled on this item: it is refused on one of
// the highest tier, so that tier must not be able to roll here.
function targetLockable(C,t){
  const raw=C.base.mods.find(x=>x.id===t.id && x.type===t.type && !x.des), best=raw?raw.tiers.findIndex(x=>x.ilvl<=C.itemLvl && x.weight>0):-1;
  return best>0 && best<=simTier(t) && !!markToolsFor(C.base).upgrading && C.itemLvl<=MARK_GRADES.upgrading.maxItemLvl;
}
// A modifier that only the Genesis Tree puts on an item (build_data.py, add_tree). It is in the list so that a ring or belt from the tree
// can be planned from. No currency brings it: it never rolls, and one that has left the item is gone for good.
function treeOnly(base,t){ return !!t && !t.des && base.mods.some(m=>m.tree && m.id===t.id && m.type===t.type); }
// Can this target come onto the item at all: by a roll, by an essence, alloy or Liquid Emotion, or by an Upgrading
// Forgemark? Desecrated targets come from bones.
function targetReachable(C,t){
  if(!t || t.des || t.blood) return true;      // (a Bloodforged modifier: its vial gives it, where the vial has a price)
  return targetRollable(C,t) || essenceRecipes(C,t,"u").length>0 || essenceRecipes(C,t,"r").length>0 || targetUpgradable(C,t);
}
// (b) Where the odds come from. The game publishes no spawn weights (its data only says whether a modifier can roll on
// a base); the numbers are Craft of Exile's. For some bases there are none: every tier carries one placeholder weight.
// (A modifier that only an essence or alloy gives has weight 0 and says nothing about that.)
function weightsKnown(base){ const seen=new Set(); base.mods.forEach(m=>{ if(!m.des) m.tiers.forEach(t=>{ if(t.weight>0) seen.add(t.weight); }); }); return seen.size>1; }
// What the finished item has to be: how many of the wanted modifiers it needs, which of them are a must, and whether
// other modifiers may stay. A wanted modifier is a must when it is marked so (must: true); one kept from the
// starting item is a must unless it is released (must: false); a desecrated modifier to keep always is.
function craftGoal(C){
  const ordinary=(C.targets||[]).filter(t=>!t.des), kept=(C.des||[]).filter(d=>d.keeper).map(d=>d.state||d);
  // A desecrated modifier still to be added is part of the goal when the user gave a chance for the reveal (the
  // order worked out per craft then desecrates); it is a must unless it says must: false. Without a chance it is
  // not part of any plan's goal: the plan stops before the bone.
  const added=C.desChance!=null?craftDesToAdd(C):null;
  const must=ordinary.filter(t=>t.must!=null?!!t.must:!!t.isKeeper).map(t=>t.name).concat(kept.map(m=>m.name),added&&added.must!==false?[added.name]:[]);
  const wanted=ordinary.length+kept.length+(added?1:0), atLeast=C.atLeast==null?wanted:Math.max(must.length,Math.min(wanted,C.atLeast));
  // (fractured: the ones that have to be fractured on the finished item, by name. Present only where there is one.)
  const locked=ordinary.filter(t=>t.mustFracture).map(t=>t.name);
  return {wanted,atLeast,must,leftovers:!!C.leftovers,...(locked.length?{fractured:locked}:{})};
}
// Can the goal be an item at all? For the order worked out per craft. When every wanted modifier is asked for they
// have to make one legal item (the check the tested strategies use). With "at least N of the wanted modifiers" the
// list may hold more than fits on one item ("any three of these four suffixes"): then some N of them that include
// every must have to make one legal item, and no two wanted modifiers may share a group (the search does not
// follow wanted modifiers that stand in each other's way). Returns null, or a code.
// (C.made, set where a goal is only tried out: the ids of wanted modifiers to be held for crafted ones, which come from an essence.)
function craftGoalError(C){
  // In a craft whose runes are steps the goal has to be an item with some set of runes that its sockets can hold.
  if(C.runeSteps){ let first=null; for(const set of runeSets(C)){ const e=craftGoalError(Object.assign({},C,{runeSteps:null,cap:runeLimits(C,set)})); if(!e) return null; first=first||e; } return first; }
  const policy=compileCraftPolicy(C,{}), g=craftGoal(C);
  // A wanted modifier that only an essence or alloy gives comes as the crafted modifier, and an item holds one (two
  // with Astrid's Creativity). That is also so for one whose wanted tier lies above this item's level: no orb gives it there.
  // The check of the tested strategies does not know that; this one does.
  const wanted=policy.all.concat(policy.desTargets), must=m=>m.des?m.must!==false:(m.must!=null?!!m.must:!!m.isKeeper);
  // (A Bloodforged modifier never rolls either, but its vial brings it and it is no crafted one: it is fractured.)
  const byEssence=t=>(C.made||[]).includes(t.id) || (C.base.mods.find(x=>x.id===t.id && !x.des)||{}).essOnly || (!t.isKeeper && !t.blood && !targetRollable(C,t) && !targetUpgradable(C,t) && targetReachable(C,t));
  const onItem=t=>sMod(boneFree(t),simTier(t),!t.des && !t.crafted && byEssence(t)?{crafted:true}:undefined);
  const together=!simStateError({rarity:"rare",mods:wanted.map(onItem)},C.cap);
  // The bone that brings the desecrated modifier always takes the Mark of the Abyssal Lord away.
  if(craftDesToAdd(C) && wanted.some(isAbyssMark)) return "abyssal_mark_next_to_a_desecrated_modifier";
  if(g.atLeast>=g.wanted) return policy.goalError || (together?null:"more_crafted_only_modifiers_than_one_item_holds");
  if(!policy.goalError && together) return null;
  if(findConflict(wanted)) return "wanted_modifiers_share_a_group";
  if(policy.targets.some(t=>!t.isKeeper && !targetReachable(C,t))) return "target_cannot_roll";
  // Without a chance for the reveal a desecrated modifier still to be added is not one of the N, but its slot is kept.
  const later=C.desChance==null?policy.desTargets:[], counted=wanted.filter(m=>!later.includes(m)), n=counted.length;
  if(n>16) return "too_many_wanted_modifiers";
  const legal=list=>!simStateError({rarity:"rare",mods:list.concat(later).map(onItem)},C.cap);
  if(!legal(counted.filter(must))) return "musts_do_not_fit_on_one_item";
  for(let bits=0;bits<(1<<n);bits++){
    const pick=counted.filter((m,i)=>bits>>i&1);
    if(pick.length===g.atLeast && counted.every((m,i)=>!must(m) || (bits>>i&1)) && legal(pick)) return null;
  }
  return "at_least_more_than_fit_on_one_item";
}
// The goal in a sentence. Every plan says which settings it was made with: plan is "solver" for the order worked
// out per craft, which follows them, and "staged" for the tested strategies, which do not.
function craftGoalNote(C,plan){
  const g=craftGoal(C), all=g.atLeast>=g.wanted, mods=n=>n===1?"the wanted modifier":`all ${n} wanted modifiers`;
  // (A list that does not fit on one item is something only the order worked out per craft can aim for.)
  if(plan==="staged" && !all && compileCraftPolicy(C,{}).goalError==="illegal_affix_state" && !craftGoalError(C))
    return "The tested strategies aim for every wanted modifier at once; this list does not fit on one item, so they have no plan for it.";
  if(plan==="staged" && g.fractured) return "The tested strategies can't aim for a fractured modifier, so they have no plan for this craft.";
  // (With a chance for the reveal the desecrated modifier is part of the goal; the tested strategies stop before the bone.)
  const bone=C.desChance!=null&&craftDesToAdd(C)?" It does not plan the desecration: it prices one attempt and stops before the bone.":"";
  if(plan==="staged") return (all && !g.leftovers?(bone?"The tested strategy aims for the same ordinary modifiers.":"The tested strategy has the same goal.")
    :`The tested strategy does not follow ${all||!g.leftovers?"this setting":"these settings"}: it aims for ${mods(g.wanted)} and removes every other modifier.`)+bone;
  const some=g.must.length?` (always among them: ${g.must.join(", ")})`:"";
  return `The finished item has ${all?mods(g.wanted):`at least ${g.atLeast} of the ${g.wanted} wanted modifiers${some}`}`
    +(g.leftovers?"; other modifiers may stay on it, except any that was marked for removal.":" and nothing else.")
    +(g.fractured?` Fractured on it: ${g.fractured.join(", ")}.`:"");
}
// Said by every plan that uses a Fracturing Orb.
const FRACTURE_CRAFTED_NOTE="A crafted modifier counts as fracturable and can be the one that is locked, like any other (a player has seen it in the game).";
function oddsCaveats(C,policy){
  const out=[];
  if(!weightsKnown(C.base)) out.push(`No weights are known for ${C.base.name}: every tier of every modifier is treated as equally likely, so the odds and costs of this plan are not real. Use the steps, not the numbers.`);
  else out.push("The odds use community weights for each modifier tier (Craft of Exile's); the game does not publish weights.");
  const stages=Array.isArray(policy&&policy.stages)?policy.stages:[];
  if(stages.some(s=>s.kind==="fracture")) out.push("Which modifier a Fracturing Orb locks is assumed to be equally likely among the fracturable ones.",FRACTURE_CRAFTED_NOTE);
  if(Object.values((policy&&policy.orbFor)||{}).some(k=>MIN_MOD_LVL[k]>0)) out.push("A modifier with no tier at or above a Greater or Perfect orb's minimum level is assumed to roll at its highest tier.");
  const above=stages.filter(s=>essenceAboveLevel(C,s)); if(above.length) out.push(essenceLevelNote(C,above));
  if(C.extraSuffix&&C.extraCrafted) out.push("Serle's Triumph and Astrid's Creativity in the same item: not confirmed.");
  return out;
}
// Said by every plan that uses a Liquid Emotion on a jewel. Item text: "Removes a random modifer and Augments a Rare
// Basic Jewel with a new guaranteed Crafted modifier" (the Ancient ones: a Rare Time-Lost Jewel). What each adds on
// which jewel is in the client's table of outcomes (CLIENT_FACTS.emotions, noted on the modifiers in data.js). Potent
// Liquid Ferocity and the two Contempts add one of two modifiers and are not modelled.
const EMOTION_NOTE="A Liquid Emotion removes one modifier of the jewel, even with a slot open, and then adds its own. Which one goes is assumed to be equally likely among those it can remove. Not confirmed in game: with every slot on the new modifier's side taken, the one that goes is taken to come from that side (a guide for patch 1.0 says so). No omen is planned with an emotion: the Crystallisation omens' text names only essences and alloys.";
// Said by every plan that uses an essence on an item below the level of the essence's modifier. recipes: the essence
// steps in question ({essence, output}).
function essenceLevelNote(C,recipes){
  const names=[...new Map(recipes.map(r=>[r.essence,`${r.essence} (modifier level ${modLevel(C,r.output)})`])).values()];
  return `Not confirmed in patch 1.0: that an essence gives its modifier on an item whose level is below that modifier's. The plan relies on it for ${names.join(", ")} on this item of level ${C.itemLvl}. One player's report from patch 0.5 shows an essence doing so and fits the game's numbers; two guides say otherwise, without a test; the game's own texts do not say. The modifier also raises the character level needed to equip the item.`;
}
const essenceAboveLevel=(C,a)=>(a.kind==="essence_upgrade"||a.kind==="essence_replace") && !!a.output && modLevel(C,a.output)>C.itemLvl;
// The modifier an essence or alloy gives, as it comes onto the item: a Crafted modifier. Essence of the Breach adds
// "a new guaranteed Fractured Crafted modifier" (its own text): crafted and fractured at once.
const ESSENCE_FRACTURES=new Set(["Essence of the Breach"]);
function essenceOutput(raw,e){ return sMod(raw,e.ti,ESSENCE_FRACTURES.has(e.n)?{crafted:true,fractured:true,source:"essence:"+e.n}:{crafted:true,source:"essence:"+e.n}); }
// Every essence of one kind that gives this target at the wanted tier or a better one, the lowest modifier level first.
// kind "u": used on a Magic item, "r": on a Rare one. Which of them a plan uses is a matter of their prices (a Greater
// essence can cost less than the plain one), so the search is given all of them.
function essenceRecipes(C,t,kind){
  if(!t || t.des) return [];
  const raw=C.base.mods.find(x=>x.id===t.id && x.type===t.type && !x.des);
  if(!raw) return [];
  // (C.oneWay: the ids of modifiers that an essence gives as well and that come by rolls only in this search, see solverSmallest.)
  return (raw.ess||[]).filter(e=>e.kind===kind && !e.alt && Number.isInteger(e.ti) && raw.tiers[e.ti] && (C.essencesBelowLevel || e.lvl<=C.itemLvl) && !(C.oneWay && C.oneWay.includes(t.id) && e.was && targetRollable(C,t)))
    .sort((a,b)=>a.lvl-b.lvl).map(e=>Object.assign({name:e.n,kind,ti:e.ti,output:essenceOutput(raw,e)},e.emotion?{emotion:true}:{})).filter(r=>simSatisfies(r.output,t));
}
// The wanted modifiers of a craft that roll and that an essence gives as well, each one entry for what were two (formerMod), as far as
// the essence's is good enough and is within reach here. (kept: those among the modifiers to keep as well.)
function joinedTargets(C,kept){
  return (C.targets||[]).filter(t=>{ if(t.isKeeper && !kept || t.des) return false; const raw=C.base.mods.find(x=>x.id===t.id && x.type===t.type && !x.des);
    return !!raw && (raw.ess||[]).some(e=>e.was && simSatisfies(essenceOutput(raw,e),t) && (C.essencesBelowLevel || e.lvl<=C.itemLvl)); });
}
// The one the tested strategies use: the essence named on the target (the lowest modifier level that is good enough).
// They have no step for a Liquid Emotion: theirs is the swap that a Crystallisation omen makes certain.
function simEssenceRecipe(C,t,kind){
  const name=t && (kind==="u"?t.essence:t.replEssence);
  return essenceRecipes(C,t,kind).find(r=>!r.emotion && (!name || r.name===name))||null;
}

// The renderer and the simulator share this priority policy. After EVERY action, resume at
// the first applicable stage. Stage descriptors are data; nextCraftAction executes them.
function compileCraftPolicy(C,S){
  S=S||{};
  const targets=(C.targets||[]).filter(t=>!t.des).map(t=>Object.assign({},t,{tierIdx:simTier(t)}));
  const desKeepers=(C.des||[]).filter(d=>d.keeper).map(d=>Object.assign({},d.state||d,{des:true,isKeeper:true,tierIdx:simTier(d.state||d)}));
  const finalDes=(C.desTargets||[]).concat((C.targets||[]).filter(t=>t.des));
  const desTargets=finalDes.filter((t,i,arr)=>!desKeepers.some(k=>k.id===t.id) && arr.findIndex(x=>x.id===t.id)===i)
    .map(t=>Object.assign({},t,{des:true,tierIdx:simTier(t)}));
  const all=targets.concat(desKeepers), requestedOrder=Array.isArray(S.order)?S.order:[];
  const targetOrder=[...new Set(requestedOrder.concat(targets.map(t=>t.id)))].filter(id=>targets.some(t=>t.id===id));
  const orbFor={};
  targets.forEach(t=>{
    const configured=S.orbFor&&S.orbFor[t.id];
    const choices=methodOptions(C.base,t,C.start.mods.filter(m=>m.id!==t.id),C.itemLvl);
    orbFor[t.id]=configured && MIN_MOD_LVL[configured]!=null && C.itemLvl>=MIN_MOD_LVL[configured]
      ? configured : choices[0]?choices[0].key:"exalt";
  });
  const regalSide=["prefix","suffix"].includes(S.regalSide)?S.regalSide:null;
  const anchorTarget=targets.find(t=>t.id===S.anchor), swapTarget=targets.find(t=>t.id===S.repl);
  const anchor=simEssenceRecipe(C,anchorTarget,"u"), swap=simEssenceRecipe(C,swapTarget,"r");
  const stages=[{id:"validate",kind:"validate",condition:"Validate the entire current item and goal before any action or success decision."}];
  stages.push({id:"transmute",kind:"transmute",ledger:{"orb:transmute":1},condition:"Only while the item is Normal; inspect the random modifier afterwards."});
  if(anchor){
    stages.push({id:"anchor_cleanup",kind:"anchor_cleanup",targetKind:"ordinary",targetId:anchorTarget.id,target:anchorTarget,
      condition:"While Magic and the essence target is missing, remove unwanted starter modifiers before the upgrade; retain already satisfied targets."});
    stages.push({id:"essence_anchor",kind:"essence_upgrade",targetKind:"ordinary",targetId:anchorTarget.id,target:anchorTarget,
      essence:anchor.name,outcomeTier:anchor.ti,output:anchor.output,ledger:{["ess:"+anchor.name]:1},
      condition:"Only on Magic with no crafted modifier, a missing target, and a legal exact essence output. Otherwise use Regal and ordinary acquisition."});
  }
  const regalLedger={"orb:regal":1}; if(regalSide) regalLedger["omen:"+REGAL_OMEN[regalSide]]=1;
  stages.push({id:"regal",kind:"regal",side:regalSide,ledger:regalLedger,
    condition:`While Magic after the eligible essence branch is unavailable or its target already exists; ${regalSide?`force a ${regalSide} and `:""}inspect the added random modifier.`});
  if(swap){
    stages.push({id:"cleanup_before_swap",kind:"prepare_essence_swap",targetKind:"ordinary",targetId:swapTarget.id,target:swapTarget,
      essence:swap.name,outcomeTier:swap.ti,output:swap.output,
      condition:"Reserve an all-junk side for the replacement. Clear every other-side junk modifier first, then trim the reserved side to one junk modifier. Never replace while a crafted modifier exists."});
    stages.push({id:"essence_swap",kind:"essence_replace",targetKind:"ordinary",targetId:swapTarget.id,target:swapTarget,
      essence:swap.name,outcomeTier:swap.ti,output:swap.output,
      condition:"Once only one junk modifier remains on a side without keepers, use the corresponding Crystallisation omen and essence; validate the post-removal addition before spending. Not while a modifier of the essence's own type is on the item: the game refuses it, even if that modifier is the one that would be replaced. If unavailable, use ordinary acquisition."});
  }
  stages.push({id:"cleanup",kind:"cleanup",condition:"Remove unwanted modifiers before adding any target. Prefer sides without desecrated/crafted keepers, then the side with fewer ordinary keepers. Inspect every removal and recover losses."});
  if(S.fracture) stages.push({id:"fracture",kind:"fracture",ledger:{"orb:fracture":1},
    condition:"Once only: Rare, at least four satisfied fracturable keepers, another ordinary target missing and no existing fracture. A crafted modifier counts as fracturable and can be the one locked (the game's glossary says crafted modifiers behave like other modifiers; not tested in game for this orb). Desecrated modifiers cannot be fractured and do not count toward the four (patch 1.0). The protected modifier is random among the fracturable ones; equal chances are assumed, the game does not say."});
  stages.push({id:"recover_keeper",kind:"recover_keeper",targetKind:"keeper",order:targetOrder,orbFor,
    condition:"Recover missing original ordinary keepers before new additions, using their selected orb and checking the resulting tier. Missing desecrated or unknown crafted provenance stops as unresolved."});
  stages.push({id:"add_target",kind:"add_target",targetKind:"ordinary",order:targetOrder,orbFor,
    condition:"Add the first missing target in this order, with its selected side omen and orb. After any miss return to cleanup; do not assume existing targets survived."});
  if(desTargets.length) stages.push({id:"desecration",kind:"desecration",targetKind:"new_desecrated",targets:desTargets,
    unknownOdds:true,condition:"After ordinary targets and keepers are satisfied, stop the known-odds simulation. Obtain the new desecrated modifier separately; reveal odds and full-craft cost are unresolved."});
  stages.push({id:"complete",kind:"complete",condition:"Complete only when every required known modifier is satisfied, no unwanted modifier remains, and the complete item state is legal."});
  const canonicalS=Object.assign({},S,{orbFor,order:targetOrder,regalSide});
  const goalError=simStateError({rarity:"rare",mods:all.concat(desTargets).map(t=>sMod(boneFree(t),simTier(t)))},C.cap)
    || (targets.some(t=>!t.isKeeper && !targetReachable(C,t))?"target_cannot_roll":null);
  // unrollable: the targets that no orb can give on this item (only an essence does); once one is lost there is no
  // way back for this policy, which uses its essence once.
  const policy={version:1,label:S.label||"Directed crafting policy",S:canonicalS,targets,desKeepers,desTargets,all,
    targetOrder,orbFor,unrollable:targets.filter(t=>!targetRollable(C,t)).map(t=>t.id),stages,scope:desTargets.length?"ordinary":"full",goalError,warnings:[]};
  policy.tools=policyToolKeys(policy);
  policy.unavailableTools=policy.tools.filter(k=>!toolAvailable(k,C.league||"challenge"));
  return policy;
}
function simKeeper(policy,m){ return policy.all.some(t=>simSatisfies(m,t)) || policy.desTargets.some(t=>simSatisfies(m,t)); }
function simMissing(policy,st){ return policy.targets.filter(t=>!st.mods.some(m=>simSatisfies(m,t))); }
function simCleanupAction(policy,st,stageId,forcedSide){
  const junk=st.mods.filter(m=>!simKeeper(policy,m) && !m.fractured);
  const sides=["prefix","suffix"].filter(s=>(!forcedSide||s===forcedSide) && junk.some(m=>m.type===s));
  const risk=s=>st.mods.filter(m=>m.type===s && !m.fractured && simKeeper(policy,m))
    .reduce((v,m)=>v+(m.des?1000000:m.crafted?10000:1),0);
  sides.sort((a,b)=>risk(a)-risk(b)); if(!sides.length) return null;
  const side=sides[0];
  return {stageId,kind:"annul",side,ledger:{"orb:annul":1,["omen:"+ANNUL_OMEN[side]]:1}};
}
function simSwapSide(C,policy,st,stage,rt){
  if(rt.replUsed || st.rarity!=="rare" || st.mods.filter(m=>m.crafted).length>=craftedCap(C.cap) || st.mods.some(m=>simSatisfies(m,stage.target))) return null;
  if(sharesGroup(st.mods,stage.output)) return null;   // the game refuses the essence until that modifier is gone
  const order=[stage.output.type,stage.output.type==="prefix"?"suffix":"prefix"];
  return order.find(side=>{
    const mods=st.mods.filter(m=>m.type===side);
    if(!mods.length || mods.some(m=>m.fractured || simKeeper(policy,m))) return false;
    // All junk is removed before this output, except the one reserved sacrifice.
    const remaining=st.mods.filter(m=>simKeeper(policy,m));
    return legalAdd({rarity:"rare",mods:remaining},stage.output,C.cap);
  })||null;
}
function nextCraftAction(C,policy,st,rt){
  // A policy made by the solver (craft-solver.js) answers from its table of positions; the staged policy from its stages.
  const a=policy.solver?solverNextAction(C,policy,st):policyAction(C,policy,st,rt);
  // Never emit an action whose ledger needs a tool this league can't obtain.
  if(a.kind!=="terminal" && Object.keys(a.ledger||{}).some(k=>!toolAvailable(k,C.league||"challenge")))
    return {stageId:a.stageId,kind:"terminal",status:"failed",reason:"tool_unavailable_in_league"};
  return a;
}
function policyAction(C,policy,st,rt){
  rt=rt||{};
  const missing=()=>simMissing(policy,st);
  for(const stage of policy.stages){
    const action=(kind,extra)=>Object.assign({stageId:stage.id,kind},extra||{});
    switch(stage.kind){
      case "validate": {
        const err=(!Number.isInteger(C.itemLvl)||C.itemLvl<1||C.itemLvl>100)?"invalid_item_level":simStateError(st,itemCap(C,st))||policy.goalError;
        if(err) return action("terminal",{status:"failed",reason:err});
        if(st.mods.some(m=>m.fractured && !simKeeper(policy,m))) return action("terminal",{status:"failed",reason:"unwanted_fractured_modifier"});
        if(policy.desKeepers.some(t=>!st.mods.some(m=>simSatisfies(m,t)))) return action("terminal",{status:"unresolved",reason:"lost_desecrated_keeper"});
        const needs=missing().length || st.mods.some(m=>!simKeeper(policy,m)) || policy.desTargets.some(t=>!st.mods.some(m=>simSatisfies(m,t)));
        if(needs && (st.corrupted||st.sanctified||st.mirrored)) return action("terminal",{status:"failed",reason:"item_cannot_be_modified"});
        if(policy.targets.some(t=>t.fractured && !st.mods.some(m=>simSatisfies(m,t)))) return action("terminal",{status:"failed",reason:"missing_required_fracture"});
        // (One that is still to be fractured: these recipes have no step that aims for it, so they do not begin.)
        if(policy.targets.some(t=>t.mustFracture && !st.mods.some(m=>simSatisfies(m,t) && m.fractured))) return action("terminal",{status:"failed",reason:"missing_required_fracture"});
        break;
      }
      case "transmute":
        if(st.rarity==="normal") return action("transmute",{ledger:stage.ledger,side:"any",minLvl:0});
        break;
      case "anchor_cleanup":
        if(st.rarity==="magic" && !st.mods.some(m=>simSatisfies(m,stage.target))){
          const cleanup=simCleanupAction(policy,st,stage.id); if(cleanup) return cleanup;
        }
        break;
      case "essence_upgrade": {
        // The stage is for a Magic item that still lacks its target; the rules decide whether the essence can be used.
        if(st.rarity!=="magic" || st.mods.some(m=>simSatisfies(m,stage.target))) break;
        const a=action("essence_upgrade",{targetId:stage.targetId,output:stage.output,ledger:stage.ledger});
        if(!craftSpec(C,st,a).refusal) return a;
        break;
      }
      case "regal":
        if(st.rarity==="magic") return action("regal",{ledger:stage.ledger,side:stage.side||"any",minLvl:0});
        break;
      case "prepare_essence_swap": {
        const side=simSwapSide(C,policy,st,stage,rt); if(!side) break;
        const other=side==="prefix"?"suffix":"prefix";
        const clearOther=simCleanupAction(policy,st,stage.id,other); if(clearOther) return clearOther;
        if(st.mods.filter(m=>m.type===side).length>1) return simCleanupAction(policy,st,stage.id,side);
        break;
      }
      case "essence_replace": {
        const side=simSwapSide(C,policy,st,stage,rt); if(!side) break;
        const a=action("essence_replace",{targetId:stage.targetId,side,output:stage.output,
          ledger:{["ess:"+stage.essence]:1,["omen:"+(side==="prefix"?"sin_cryst":"dex_cryst")]:1}});
        // Only when the sacrifice is the last unwanted modifier and the rules make its removal certain.
        if(st.mods.filter(m=>!simKeeper(policy,m)).length===1 && !craftSpec(C,st,a,m=>simKeeper(policy,m)).refusal) return a;
        break;
      }
      case "cleanup": {
        const cleanup=simCleanupAction(policy,st,stage.id); if(cleanup) return cleanup; break;
      }
      case "fracture": {
        // Once every modifier on the item is wanted and something is still missing; the rules decide whether it can be used.
        if(st.rarity!=="rare") break;
        const a=action("fracture",{ledger:stage.ledger});
        if(!craftSpec(C,st,a).refusal && missing().length && st.mods.every(m=>simKeeper(policy,m))) return a;
        break;
      }
      case "recover_keeper":
      case "add_target": {
        const miss=missing(), recovery=stage.kind==="recover_keeper";
        const t=policy.targetOrder.map(id=>miss.find(m=>m.id===id)).find(m=>m && (recovery?m.isKeeper:!m.isKeeper));
        if(!t) break;
        if(t.crafted || t.source) return action("terminal",{status:"unresolved",reason:"missing_crafted_keeper_provenance",targetId:t.id});
        // No orb can give it: rolling for it would never end.
        if(policy.unrollable.includes(t.id)) return action("terminal",{status:"failed",reason:"target_cannot_roll",targetId:t.id});
        const key=policy.orbFor[t.id];
        if(MIN_MOD_LVL[key]==null || C.itemLvl<MIN_MOD_LVL[key]) return action("terminal",{status:"failed",reason:"ineligible_currency",targetId:t.id});
        return action("exalt",{targetId:t.id,side:t.type,minLvl:MIN_MOD_LVL[key],orb:key,
          ledger:{["orb:"+key]:1,["omen:"+ADD_OMEN[t.type]]:1}});
      }
      case "desecration":
        if(stage.targets.some(t=>!st.mods.some(m=>simSatisfies(m,t)))) return action("terminal",{status:"conditional",reason:"new_desecration_unknown_odds"});
        break;
      case "complete":
        if(!missing().length && st.mods.every(m=>simKeeper(policy,m))) return action("terminal",{status:"completed",reason:"targets_satisfied"});
        return action("terminal",{status:"failed",reason:"no_legal_policy_action"});
    }
  }
  return {stageId:"validate",kind:"terminal",status:"failed",reason:"incomplete_policy"};
}

function simSnapshot(st){ return Object.assign(st.copiedSockets?{copiedSockets:true}:{},st.runes?{runes:st.runes.slice()}:{},{rarity:st.rarity,corrupted:!!st.corrupted,sanctified:!!st.sanctified,mirrored:!!st.mirrored,mods:st.mods.map(m=>Object.assign({},m,{groups:[...(m.groups||[])]}))},st.pending>0?Object.assign({pending:st.pending},st.owed?{owed:Object.assign({},st.owed)}:{}):{},
  st.quality&&st.quality.pct>0?{quality:{tag:st.quality.tag,pct:st.quality.pct}}:{}); }
function simStopReason(opts){
  if(opts.signal && opts.signal.aborted) return "cancelled";
  if(opts.deadline && (opts.now||Date.now)()>=opts.deadline) return "deadline";
  return null;
}
// Yields between small action batches so the browser can remain responsive inside a long trial.
// (A plan of the solver is played out on the craft as its search took it: with the runes as steps where they are.)
function* simTrialSteps(C,S,R,opts){
  if(S && S.solver) C=S.solver.C;
  opts=opts||{}; const policy=S&&S.version===1&&S.stages?S:compileCraftPolicy(C,S);
  const st=craftStart(C),keep=m=>simKeeper(policy,m);
  const counts={},rt={replUsed:false},trace=[]; let cost=0,actions=0,operations=0;
  const cap=opts.maxActions==null?SIM_CAP_ACTIONS:Math.max(0,opts.maxActions);
  const finish=(status,reason)=>({ok:status==="completed",completedOrdinary:status==="completed"||status==="conditional",
    status,reason,cost,counts,actions,operations,baseConsumed:operations>0,terminalState:simSnapshot(st),
    censored:status==="censored",unresolved:status==="unresolved",conditional:status==="conditional",
    ...(opts.trace?{trace}:{}),scope:policy.scope});
  for(;;){
    const stopped=simStopReason(opts); if(stopped) return finish("censored",stopped);
    const a=nextCraftAction(C,policy,st,rt);
    if(a.kind==="terminal") return finish(a.status,a.reason);
    // Never commit a tool that this league can't obtain (Standard-only omens in a challenge league).
    if(Object.keys(a.ledger||{}).some(k=>!toolAvailable(k,C.league||"challenge"))) return finish("failed","tool_unavailable_in_league");
    const used=Object.values(a.ledger||{}).reduce((n,q)=>n+q,0);
    if(actions+used>cap) return finish("censored","action_cap");
    // The rules decide whether the action can be used and sample its result (craftDraw).
    const result=craftDraw(C,st,a,R,keep);
    if(result.refusal) return finish("failed",result.refusal);
    // Check cancellation/deadline again before committing a sampled transition or its currency.
    const interrupted=simStopReason(opts); if(interrupted) return finish("censored",interrupted);
    const mods=craftResultMods(st,result);
    const runes=craftResultRunes(st,result);
    if(simStateError({rarity:result.rarity,mods},runes?runeLimits(C,runes):C.cap)) return finish("failed","illegal_result_state");
    for(const [k,q] of Object.entries(a.ledger||{})){ counts[k]=(counts[k]||0)+q; cost+=q*C.p(k); }
    st.rarity=result.rarity; st.mods=mods; if(runes) st.runes=runes;
    if(result.reset || result.again) restoreSockets(st,result);
    if(result.quality) st.quality={tag:result.quality.tag,pct:result.quality.pct}; else if(result.reset||result.again) delete st.quality;
    if(result.pending!=null){ st.pending=result.pending; st.owed=result.pending>0?result.owed||null:null; }
    if(result.reset){ st.corrupted=st.sanctified=st.mirrored=false; st.pending=0; st.owed=null; rt.replUsed=false; }
    if(result.again){ st.corrupted=!!result.again.corrupted; st.sanctified=!!result.again.sanctified; st.mirrored=!!result.again.mirrored; st.pending=0; st.owed=null; rt.replUsed=false; }
    if(a.kind==="essence_replace") rt.replUsed=true;
    actions+=used; operations++;
    const {removed,added,fractured}=result;
    if(opts.trace) trace.push({stageId:a.stageId,kind:a.kind,targetId:a.targetId||null,side:a.side||null,ledger:Object.assign({},a.ledger),
      removed:removed?sMod(removed,removed.ti):null,added:added?sMod(added,added.ti):null,
      fractured:fractured?fractured.id:null,...(a.want!=null?{want:a.want}:{}),...(result.socketed?{socketed:result.socketed}:{}),...(result.cleared?{cleared:true}:{}),...(result.reset?{reset:true}:{}),...(result.again?{again:true}:{}),state:simSnapshot(st)});
    if(operations%24===0) yield {type:"actions",actions,operations,cost};
  }
}
function simTrial(C,S,R,opts){
  const steps=simTrialSteps(C,S,R||mulberry(1),opts); let r=steps.next(); while(!r.done) r=steps.next(); return r.value;
}
function simSummary(policy,stats,minN){
  const costs=stats.costs.sort((a,b)=>a-b),completed=costs.length;
  const q=f=>completed?costs[Math.min(completed-1,Math.floor(completed*f))]:null;
  const mean=completed?stats.completedCost/completed:Infinity;
  const counts={}; for(const k in stats.completedCounts) counts[k]=stats.completedCounts[k]/completed;
  const rate=stats.n?completed/stats.n:0;
  const qualified=completed>=minN && rate>=0.9 && stats.unresolved===0;
  return {S:policy.S,policy,n:stats.n,ok:stats.ok,conditional:stats.conditional,completedTrials:completed,
    failed:stats.failed,censored:stats.censored,unresolved:stats.unresolved,excludedTrials:stats.n-completed,
    rate,fullRate:stats.n?stats.ok/stats.n:0,scope:policy.scope,qualified,
    qualifiesFull:qualified&&policy.scope==="full",qualifiesConditional:qualified&&policy.scope==="ordinary",
    minTrials:minN,mean,perSuccess:mean, // compatibility alias: completed-trial mean, NEVER total spend / successes
    p10:q(.1),median:q(.5),p90:q(.9),p99:q(.99),counts,costBasis:"completed_trials",
    completedCost:stats.completedCost,totalSpent:stats.totalSpent,excludedCost:stats.totalSpent-stats.completedCost,
    excludedCounts:stats.excludedCounts,reasonCounts:stats.reasonCounts,
    statuses:{completed:stats.ok,conditional:stats.conditional,failed:stats.failed,censored:stats.censored,unresolved:stats.unresolved},
    byStatus:stats.byStatus, // per-status trials, spend, currency counts and reasons: keeps failed apart from censored
    ...(stats.traces?{trials:stats.traces}:{})};
}
function* runStrategySteps(C,S,n,seed,deadline,minN,opts){
  opts=opts||{}; minN=minN==null?SIM_MIN_COMPLETIONS:Math.max(1,minN);
  const policy=S&&S.version===1&&S.stages?S:compileCraftPolicy(C,S),R=mulberry(seed==null?12345:seed);
  const stats={n:0,ok:0,conditional:0,failed:0,censored:0,unresolved:0,totalSpent:0,completedCost:0,
    costs:[],completedCounts:{},excludedCounts:{},reasonCounts:{},traces:opts.trace?[]:null,byStatus:{}};
  const trialOpts=Object.assign({},opts,{deadline});
  for(let i=0;i<Math.max(0,n);i++){
    if(simStopReason(trialOpts)) break; // minN is a qualification threshold, never permission to exceed a deadline.
    const r=yield* simTrialSteps(C,policy,R,trialOpts);
    stats.n++; stats.totalSpent+=r.cost;
    if(r.status==="completed") stats.ok++;
    else if(r.status==="conditional") stats.conditional++;
    else stats[r.status]++;
    stats.reasonCounts[r.reason]=(stats.reasonCounts[r.reason]||0)+1;
    const bucket=stats.byStatus[r.status]||(stats.byStatus[r.status]={trials:0,cost:0,counts:{},reasons:{},baseConsumedTrials:0,baseConsumedReasons:{}});
    bucket.trials++; bucket.cost+=r.cost; bucket.reasons[r.reason]=(bucket.reasons[r.reason]||0)+1;
    // A base is used up once any operation has committed to it, whatever ended the trial; the reason alone can't tell.
    if(r.baseConsumed){ bucket.baseConsumedTrials++; bucket.baseConsumedReasons[r.reason]=(bucket.baseConsumedReasons[r.reason]||0)+1; }
    for(const k in r.counts) bucket.counts[k]=(bucket.counts[k]||0)+r.counts[k];
    const destination=r.completedOrdinary?stats.completedCounts:stats.excludedCounts;
    for(const k in r.counts) destination[k]=(destination[k]||0)+r.counts[k];
    if(r.completedOrdinary){ stats.costs.push(r.cost); stats.completedCost+=r.cost; }
    if(stats.traces) stats.traces.push(r);
    yield {type:"trial",n:stats.n,completed:stats.costs.length,status:r.status};
    if(r.reason==="deadline"||r.reason==="cancelled") break;
  }
  return simSummary(policy,stats,minN);
}
function runStrategy(C,S,n,seed,deadline,minN,opts){
  const steps=runStrategySteps(C,S,n,seed,deadline,minN,opts); let r=steps.next(); while(!r.done) r=steps.next(); return r.value;
}
function candidateStrategies(C,opts){
  const T=C.targets.filter(t=>!t.des&&!t.isKeeper),startState=C.start.mods;
  const retainedCrafted=startState.filter(m=>m.crafted && C.targets.some(t=>simSatisfies(m,t))).length>=craftedCap(C.cap);
  const anchors=[null],repls=[null];
  // A target that no orb can give has to be the one the strategy's essence gives; the others have no way to it.
  const byEssenceOnly=T.filter(t=>!targetRollable(C,t)).map(t=>t.id);
  const forEssence=list=>{ const need=list.filter(t=>byEssenceOnly.includes(t.id)); return (need.length?need:list).reduce((a,m)=>m.weight<a.weight?m:a).id; };
  if(!retainedCrafted && (C.start.rarity==="normal"||C.start.rarity==="magic")){
    const up=T.filter(t=>simEssenceRecipe(C,t,"u")); if(up.length) anchors.push(forEssence(up));
  }
  if(!retainedCrafted){ const rp=T.filter(t=>simEssenceRecipe(C,t,"r")); if(rp.length) repls.push(forEssence(rp)); }
  const best={};
  C.targets.filter(t=>!t.des).forEach(t=>{ const o=methodOptions(C.base,t,startState.filter(m=>m.id!==t.id),C.itemLvl)[0]; best[t.id]=o?o.key:"exalt"; });
  const orbSets=[["cheapest",best]];
  ["exalt","gexalt","pexalt"].forEach(k=>{ if(C.itemLvl>=MIN_MOD_LVL[k]) orbSets.push(["all "+k,Object.fromEntries(C.targets.filter(t=>!t.des).map(t=>[t.id,k]))]); });
  const cost=t=>{ const o=methodOptions(C.base,t,startState.filter(m=>m.id!==t.id),C.itemLvl).find(x=>x.key===best[t.id]); return o?o.cost:Infinity; };
  const cheapFirst=[...T].sort((a,b)=>cost(a)-cost(b)).map(t=>t.id),orders=[["cheap first",cheapFirst],["hard first",[...cheapFirst].reverse()]];
  const fractures=[false]; if(!startState.some(m=>m.fractured) && C.targets.length>=5) fractures.push(true);
  const regalSides=[null];
  if(C.start.rarity!=="rare") for(const side of ["prefix","suffix"]){
    if(C.targets.some(t=>!t.des&&t.type===side)) regalSides.push(side);
  }
  const out=[];
  anchors.forEach(a=>repls.forEach(r=>{ if(a&&r) return;
    orbSets.forEach(([on,ob])=>orders.forEach(([orn,order])=>fractures.forEach(f=>regalSides.forEach(regalSide=>{
      out.push({anchor:a,anchorKind:a?"u":null,repl:r,orbFor:ob,order,fracture:f,regalSide,
        label:[a?`essence anchor (${simEssenceRecipe(C,T.find(t=>t.id===a),"u").name})`:null,
          r?`${simEssenceRecipe(C,T.find(t=>t.id===r),"r").name} swap`:null,
          regalSide?`${regalSide} Regal`:null,on,orn,f?"fracture once":null].filter(Boolean).join(" · ")});
    }))));
  }));
  const seen=new Set(); return out.filter(s=>{ const k=JSON.stringify([s.anchor,s.repl,s.orbFor,s.order,s.fracture,s.regalSide]); if(seen.has(k)) return false; seen.add(k); return true; })
    .filter(s=>byEssenceOnly.every(id=>id===s.anchor||id===s.repl))
    // Only offer strategies whose every tool is obtainable in this league.
    .filter(s=>!compileCraftPolicy(C,s).unavailableTools.length);
}
function* searchCraftStrategies(C,opts){
  opts=opts||{};
  const screenN=opts.screenN==null?400:opts.screenN,finalN=opts.finalN==null?4000:opts.finalN,seed=opts.seed==null?12345:opts.seed;
  const screenMs=opts.screenMs==null?1200:opts.screenMs,finalMs=opts.finalMs==null?1500:opts.finalMs;
  const minN=opts.minTrials==null?SIM_MIN_COMPLETIONS:opts.minTrials,now=opts.now||Date.now;
  // A value that no tier has without quality (wantValue): the tested strategies know no catalysts, so they would stop at an item that
  // does not have the value. They have no plan for it; the order worked out per craft stands alone (engine.cjs: value-needs-quality).
  if((C.targets||[]).some(t=>t.valueNeedsQuality)) return {best:null,bestConditional:null,finals:[],screened:[],tried:0,candidates:0,screenN,finalN,minTrials:minN,cancelled:false,
    reason:"The fixed recipes know no catalysts, so they have none for a value that only quality makes."};
  // (Nor do they aim for a fractured modifier: theirs is locked wherever the orb happens to lock it.)
  if((C.targets||[]).some(t=>t.mustFracture)) return {best:null,bestConditional:null,finals:[],screened:[],tried:0,candidates:0,screenN,finalN,minTrials:minN,cancelled:false,
    reason:"The fixed recipes can't aim for a fractured mod, so they have none for this craft."};
  const cands=candidateStrategies(C,opts),screened=[],finals=[]; const t0=now(),per=screenMs/Math.max(1,cands.length);
  for(let i=0;i<cands.length;i++){
    if(opts.signal&&opts.signal.aborted) break;
    const steps=runStrategySteps(C,cands[i],screenN,seed+i,screenMs?t0+per*(i+1):0,opts.screenMinTrials||10,opts);
    let r=steps.next(); while(!r.done){ yield Object.assign({phase:"screen",strategy:i+1,totalStrategies:cands.length},r.value); r=steps.next(); }
    screened.push(r.value);
  }
  const score=r=>r.rate>=0.9 && r.completedTrials>0 && !r.unresolved?r.mean:Infinity;
  screened.sort((a,b)=>score(a)-score(b)||b.rate-a.rate||b.completedTrials-a.completedTrials);
  const shortlist=screened.filter(r=>r.n>0).slice(0,3),t1=now();
  for(let i=0;i<shortlist.length;i++){
    if(opts.signal&&opts.signal.aborted) break;
    const steps=runStrategySteps(C,shortlist[i].policy,finalN,seed+1000+i,finalMs?t1+finalMs/Math.max(1,shortlist.length)*(i+1):0,minN,opts);
    let r=steps.next(); while(!r.done){ yield Object.assign({phase:"final",strategy:i+1,totalStrategies:shortlist.length},r.value); r=steps.next(); }
    // A lucky final rerun cannot erase observed unknown keeper recovery during screening.
    r.value.screenUnresolved=shortlist[i].unresolved;
    if(r.value.screenUnresolved){ r.value.qualified=false; r.value.qualifiesFull=false; r.value.qualifiesConditional=false; }
    finals.push(r.value);
  }
  finals.sort((a,b)=>Number(b.qualified)-Number(a.qualified)||score(a)-score(b)||b.rate-a.rate);
  const cancelled=!!(opts.signal&&opts.signal.aborted);
  return {best:cancelled?null:finals.find(r=>r.qualifiesFull)||null,bestConditional:cancelled?null:finals.find(r=>r.qualifiesConditional)||null,
    finals,screened,tried:screened.filter(r=>r.n>0).length,candidates:cands.length,screenN,finalN,minTrials:minN,cancelled,
    // (The tested strategies know no Bloodvials: a craft that is after a Bloodforged modifier has the order worked out per craft alone.)
    ...(craftBloodWanted(C)?{reason:"The fixed recipes know no Bloodvials, so they have none for a Bloodforged mod."}:{})};
}
function autoSimulate(C,opts){ const steps=searchCraftStrategies(C,opts); let r=steps.next(); while(!r.done) r=steps.next(); return r.value; }
async function autoSimulateAsync(C,opts){
  opts=opts||{}; const steps=searchCraftStrategies(C,opts),now=opts.now||Date.now; let slice=now(),r=steps.next();
  while(!r.done){
    if(r.value.type==="trial" && opts.onProgress) opts.onProgress(r.value);
    if(now()-slice>=20){ await new Promise(resolve=>typeof setTimeout==="function"?setTimeout(resolve,0):resolve()); slice=now(); }
    r=steps.next();
  }
  return r.value;
}

/* ===================== SHARED POLICY RECIPE ===================== */
// Render the descriptors that nextCraftAction executes. This is a repeating priority checklist,
// because an Annulment, Regal or fracture can change which action is legal next.
function policyRecipeStep(stage, C, policy){
  const esc=escapeHTML, o=ORB_CHIP, om=OMEN_CHIP;
  const target=stage.target||policy.targets.find(t=>t.id===stage.targetId);
  const names=ids=>ids.map(id=>policy.targets.find(t=>t.id===id)).filter(Boolean);
  const condition=stage.condition?`<b>When:</b> ${esc(stage.condition)}<br>`:"";
  const common={stageId:stage.id,why:"After this action, inspect the item and return to the first applicable rule in this checklist.",chips:[]};
  let h,p;
  switch(stage.kind){
    case "transmute":
      h="Make the Normal base Magic";
      p=`Apply ${o("transmute")}. Its random modifier occupies a real slot. Keep it only if it meets a selected target's identity and tier.`;break;
    case "anchor_cleanup":
      h="Prepare the Magic essence anchor";
      p=`Activate ${om("sin_annul")} to clear a prefix or ${om("dex_annul")} to clear a suffix, then use ${o("annul")} only when this rule calls for clearing the starter. A target rolled naturally can change whether the essence is needed or legal; check the next rule again.`;break;
    case "essence_upgrade":
      h=`Upgrade with ${esc(stage.essence||(target&&target.essence)||"the selected essence")}`;
      p=`Apply the selected Magic-to-Rare essence only if its guaranteed modifier can legally fit. It produces <b>${esc(target?tierVal(target,stage.outcomeTier==null?target.essTi:stage.outcomeTier):"")}</b> and uses the item's one crafted-modifier slot. If that target already rolled naturally, skip the essence and use the Regal rule instead.`;break;
    case "regal":
      h="Make it Rare and inspect the Regal modifier";
      p=`${stage.side?`Activate ${om(REGAL_OMEN[stage.side])}, then use `:"Use "}${o("regal")} on the Magic item. It adds one random ${stage.side||"prefix or suffix"} modifier. The cleanup and essence rules below use this new state, including its actual affix side; a wanted roll can satisfy a target immediately.`;break;
    case "prepare_essence_swap":
      h="Prepare a legal Rare-essence swap";
      p=`Before the swap, clear other junk and trim the chosen removal side to one removable unwanted modifier. Use ${om("sin_annul")} or ${om("dex_annul")} with ${o("annul")} for the side being cleared. A crafted keeper blocks another crafted modifier. The swap must leave room and no mod-group conflict for its guaranteed result; otherwise follow the ordinary cleanup and add rules.`;break;
    case "essence_replace":
      h=`Swap the last junk modifier with ${esc(stage.essence||(target&&target.replEssence)||"the selected essence")}`;
      p=`On the Rare item, activate ${om("sin_cryst")} for a prefix removal or ${om("dex_cryst")} for a suffix removal, then apply <b>${esc(stage.essence||(target&&target.replEssence)||"")}</b>. Only the chosen side's last junk modifier is eligible for removal. The guaranteed result is <b>${esc(target?tierVal(target,stage.outcomeTier==null?target.replEssTi:stage.outcomeTier):"")}</b>, occupying the crafted slot. If later additions miss on that side, their Annulments can remove this modifier; it is not permanently protected.`;break;
    case "cleanup":
      h="Remove unwanted modifiers and inspect every Annulment";
      p=`Choose a side with junk using this policy's priority: avoid desecrated keepers first, then crafted keepers, then choose the fewest removable ordinary keepers, prefixes first on a tie. Activate that side's ${om("sin_annul")} or ${om("dex_annul")} and use ${o("annul")}. It removes a random eligible modifier on that side. Repeat the checklist after each pull, recover any ordinary keeper through its recovery rule, and never try to remove a fractured modifier. A lost desecrated or crafted keeper ends the priced policy if its exact recovery is unknown.`;break;
    case "fracture":
      h="Apply the policy's single conditional fracture";
      p=`When the condition above is met, use ${o("fracture")} once. The Rare item must have at least four wanted modifiers and still need another target. Which modifier becomes fractured is random; inspect it and carry that actual protection through later Annulments. This conservative policy skips items with an existing fracture or crafted/desecrated modifiers. This is a required branch of the selected strategy whenever eligible; its simulated use is included in the ledger.`;break;
    case "recover_keeper":
    case "add_target": {
      const ids=stage.order||policy.targetOrder||policy.targets.map(t=>t.id);
      let targets=names(ids);
      if(stage.kind==="recover_keeper") targets=targets.filter(t=>t.isKeeper);
      else targets=targets.filter(t=>!t.isKeeper);
      if(!targets.length)return null;
      h=stage.kind==="recover_keeper"?"Recover missing ordinary keepers":"Add the first missing target in this order";
      const list=targets.map(t=>{
        const key=(stage.orbFor||policy.orbFor||{})[t.id]||"exalt";
        return `<li><b>${esc(t.name)} (${esc(t.tierLabel)})</b> — ${om(ADD_OMEN[t.type])} + ${o(key)}.</li>`;
      }).join("");
      p=`Use the first applicable missing modifier below. Skip every target already present at its chosen tier or better; do not add a duplicate or a conflicting group.<ol>${list}</ol>A wrong modifier or a lower tier returns you to cleanup. All same-side unfractured keepers remain at risk. Greater and Perfect Exalted Orbs have minimum modifier levels 35 and 50, with the excluded-modifier-type exception; neither guarantees T1.`;break;
    }
    case "complete":
      h="Check the entire modifier goal";
      p=`Finish only when every selected keeper and target is present at the required tier, provenance and affix side, every unwanted modifier is gone, and all capacities and mod groups are legal. A fractured unwanted modifier cannot be ignored. ${policy.desTargets&&policy.desTargets.length?"The simulation covers the ordinary stage only; verify the new desecrated modifier yourself after the separate attempt.":"The modifier goal is complete at this point."}`;break;
    default:return null;
  }
  return Object.assign(common,{h,p:condition+p});
}
function policyStepsHTML(steps){
  return steps.map((s,i)=>`<div class="step" data-policy-stage="${escapeHTML(s.stageId||"finishing")}"><div class="num">${i+1}</div><div><h4>${s.h}</h4><div class="step-body">${s.p}</div><div class="why">${s.why||""}</div>${s.chips&&s.chips.length?`<div class="tagline">${s.chips.join("")}</div>`:""}</div></div>`).join("");
}
function buildPolicyPlan(C, result){
  resetLedger();
  if(!result || !result.qualified) return `<p class="legend">No reliable strategy found. Generate again after adjusting the item or targets.</p>`;
  const policy=result.policy||compileCraftPolicy(C,result.S), newDes=policy.desTargets||[];
  const conditional=policy.scope==="ordinary"||newDes.length>0;
  craftTally=ledgerMerge({},result.counts||{});
  const starting=C.start.mods.map(m=>`${escapeHTML(m.name)}${m.fractured?" (fractured)":""}${m.crafted?" (crafted)":""}`).join("; ")||"no explicit modifiers";
  // Only the observed ordinary part is priced. The reveal is an explicit, separate one-attempt allowance.
  const finalMods=C.targets.concat((C.des||[]).filter(d=>d.keeper).map(d=>d.state));
  const ds=desecrateStep(C.base,newDes,{mods:finalMods,itemLvl:C.itemLvl,rarity:"rare",extraSuffix:!!C.extraSuffix});
  if(ds) ds.stageId="desecration";
  // Only show opening moves that can apply to the item you actually start with: a found Rare never needs
  // Transmute/Regal/Magic-essence steps, and a Magic item never needs Transmute. (The executed policy is unchanged.)
  const startRarity=(C.start&&C.start.rarity)||"normal";
  const notApplicable={rare:["transmute","anchor_cleanup","essence_upgrade","regal"],magic:["transmute"]}[startRarity]||[];
  const steps=policy.stages.filter(s=>!notApplicable.includes(s.kind))
    .map(s=>s.kind==="desecration"?ds:policyRecipeStep(s,C,policy)).filter(Boolean);
  // Serle's Triumph is socketed once (before or during crafting) and cannot be removed afterwards.
  let runeCost=0;
  // A starting item that already holds 4 suffixes must already have the rune: do not list or charge another.
  const runeSocketed=C.start.mods.filter(m=>m.type==="suffix").length>3;
  if(C.extraSuffix&&!runeSocketed){
    ledgerAdd(craftTally,"rune:"+AUGMENT_RUNES.serles,1); runeCost=unitPrice(AUGMENT_RUNES.serles,"rune");
    steps.unshift({stageId:"augment_serles",h:"Socket Serle's Triumph (+1 suffix allowed)",
      p:`Place <b>Serle's Triumph</b> in an empty Augment Socket on the ${escapeHTML(C.base.name)}. It grants <b>+1 Suffix Modifier allowed</b>, so the item can hold 3 prefixes and <b>4 suffixes</b>. You can socket it now or at any point before the 4th suffix is added; it cannot be removed or replaced afterwards, and it uses the socket another rune could have taken.${startRarity==="normal"?"":" If your item already has it socketed, skip this step and its cost."}`,
      why:"The planner treats the item as having 4 suffix slots for every step below. Without the rune, a Rare can hold only 3.",chips:[]});
  }
  // Astrid's Creativity, likewise. An item that already holds two crafted modifiers must already have it.
  if(C.extraCrafted && C.start.mods.filter(m=>m.crafted).length<2){
    ledgerAdd(craftTally,"rune:"+AUGMENT_RUNES.astrids,1); runeCost+=unitPrice(AUGMENT_RUNES.astrids,"rune");
    steps.unshift({stageId:"augment_astrids",h:"Socket Astrid's Creativity (a second crafted modifier allowed)",
      p:`Place <b>Astrid's Creativity</b> in an empty Augment Socket on the ${escapeHTML(C.base.name)}. It grants <b>Can have 1 additional Crafted Modifier</b>, so two essence modifiers can be on the item at once. Socket it before the second essence; it cannot be removed or replaced afterwards, and it uses the socket for good.`,
      why:"The planner allows two crafted modifiers in every step below. Without the rune an item can hold only one."+(C.extraSuffix?" Whether this rune and Serle's Triumph can both be in one item is not confirmed.":""),chips:[]});
  }
  const ordinaryCost=ledgerPrice(result.counts||{})+runeCost, attemptCost=ds&&ds.status==="ready"?ds.cost:0;
  const blockedDes=ds&&ds.status==="blocked";
  const estimate=ordinaryCost+attemptCost;
  const finishing={stageId:"optional_finishing",h:"Optional numeric rolls and final item locking",p:`Only after the entire modifier goal, including desecration, is present: ${ORB_CHIP("divine")} rerolls values within their existing tiers and cannot reroll fractured modifiers. Choose your own Divine allowance; no fixed number guarantees perfect values. Sanctification multiplies each mod's current value and then locks the item. ${C.base.jewel?"Vaal corruption is an optional final gamble; it can change the finished jewel and is outside this policy's success rate. ":""}These optional actions are excluded from the listed currency estimate.`,why:"The simulator checks modifier identities, tiers and legal item state; it does not simulate numeric perfection or corruption outcomes.",chips:[]};
  return `<h3 style="margin:0 0 10px;color:var(--gold2)">${C.mode==="finish"?"Finish":"Craft"} your ${escapeHTML(C.base.name)}</h3>
    <p><b>Starting state:</b> ${escapeHTML(C.start.rarity)}, item level ${C.itemLvl}; ${starting}.</p>
    <p class="legend"><b>League mode:</b> ${C.league==="standard"?"Standard: every modelled tool is allowed, including Standard-only omens.":"challenge league: Standard-only items (such as the Coronation and Greater Annulment omens) are never used."}</p>
    <div class="banner"><b>Follow this repeating checklist.</b> After each random action, inspect the item, return to the top and perform the first applicable rule. Skip rules whose conditions are not met. The simulator uses these same policy stages.</div>
    ${policyStepsHTML(steps.concat(finishing))}
    <div class="summary"><div class="stat"><b>~${costDisp(estimate)}</b><span>${blockedDes?"completed ordinary-stage mean only; desecration blocked":conditional?"completed ordinary-stage mean + one desecration attempt; full craft total unknown":"mean currency spend in completed trials"}</span></div></div>
    <p class="legend">${blockedDes?"No desecration attempt is scheduled or priced for this state. ":conditional?`Ordinary-stage mean: ${costDisp(ordinaryCost)}. One desecration attempt: ${costDisp(attemptCost)}. The attempt does not guarantee the chosen reveal. `:""}Unfinished-trial spending is reported separately, and base/replacement item prices are excluded. ${budgetNote()}</p>
    <p class="legend"><b>${weightsKnown(C.base)?"What the odds rest on":"⚠ Odds not known for this base"}:</b> ${oddsCaveats(C,policy).map(escapeHTML).join(" ")}</p>`;
}
// Compatibility entry points also use the shared simulator/policy; no separate analytic recipe exists.
function planContext(base, keepers, junk, targets, itemLvl, rarity, mode, opts){
  // (A Bloodforged modifier on an item is always fractured: the Reforge that makes it says so.)
  const bled=m=>m.blood && !m.fractured?Object.assign({},m,{fractured:true}):m; keepers=keepers.map(bled); junk=junk.map(bled);
  const ordinary=targets.filter(m=>!m.des).concat(keepers.filter(m=>!m.des).map(m=>Object.assign({},m,{isKeeper:true})));
  // opts.others: modifiers of the starting item that the planner does not know (unknownMod), [{type, fractured, crafted, des, name}].
  const others=(opts&&opts.others||[]).map((o,n)=>unknownMod(o.type||o.side,o,n));
  const C=simCtx(base,itemLvl||DEFAULT_ILVL,{rarity,mods:keepers.concat(junk).map(m=>sMod(m,m.tierIdx)).concat(others)},ordinary,keepers.filter(m=>m.des).map(m=>({id:m.id,keeper:true,state:sMod(m,m.tierIdx)})),mode,opts);
  C.plan={keepers,junk,targets,itemLvl:C.itemLvl,rarity}; C.desTargets=keepers.concat(targets).filter(m=>m.des);
  return C;
}
function searchAndBuild(C){
  const res=autoSimulate(C,{screenN:60,finalN:300,screenMs:300,finalMs:500});
  return buildPolicyPlan(C,res.best||res.bestConditional);
}
function buildPlan(base,pre,suf,itemLvl){return searchAndBuild(planContext(base,[],[],pre.concat(suf),itemLvl,"normal","custom"));}
function buildPerfectPlan(base,pre,suf,itemLvl){return searchAndBuild(planContext(base,[],[],pre.concat(suf),itemLvl,"normal","perfect"));}
function buildFinishPlan(base,keepers,junk,targets,itemLvl,rarity){return searchAndBuild(planContext(base,keepers,junk,targets,itemLvl,rarity||"rare","finish"));}
function buildJewelPlan(base,pre,suf,itemLvl){return searchAndBuild(planContext(base,[],[],pre.concat(suf),itemLvl,"normal","jewel"));}

/* ===================== PERFECT CRAFT (all-T1) ENGINE ===================== */
// Honest "chase every mod at T1" recipe: at most one T1 guaranteed by an essence whose real outcome is
// T1, then a force → check mod+tier → remove-wrong → retry loop for the rest (Perfect Exalts raise the
// minimum modifier level to 50 but don't guarantee T1). Full determinism is NOT possible in 1.0 either.
// The desecrated target is part of the ordered recipe: added after the normal mods and BEFORE any
// finishing (Divine, Sanctify, Vaal), which would otherwise lock or corrupt the item first.
// Faction omens (Liege/Sovereign/Blackblooded) only work on WEAPON or JEWELLERY desecration (PoE2DB).
function desOmenFor(base, tgt){
  const sk=base.jewel?"jewel":/\bfoc(?:us|i)\b/i.test(base.name)?"armour":/\btalisman\b/i.test(base.name)?"weapon":slotKeyOf(base.name);
  // The Liege, Sovereign and Blackblooded omens say "Weapon or Jewellery Desecration", and the glossary counts
  // amulets and rings as Jewellery. Quivers take a weapon's bone but are not planned with these omens (the maintainer:
  // probably not). Belts are planned with them on the maintainer's word; the plan says that this goes beyond the glossary.
  const quiver=/\bquiver\b/i.test(base.name), belt=/\bbelt\b/i.test(base.name);
  const omenOK = (sk==="weapon" && !quiver) || sk==="jewellery";
  const fac = omenOK && tgt ? (FAC_KEY[tgt.faction]||null) : null;
  return {sk, omenOK, fac, omen: fac ? FACTIONS[fac].omen : null,
    omenNote: fac&&belt ? "On a belt this omen is reported to work by the planner's maintainer; the game's glossary names only amulets and rings as Jewellery." : null};
}
// Accept both the original array-of-mods argument and an explicit item state. Preserved bones have
// no item-level minimum. Target reveal eligibility is a separate, conservatively checked condition.
function desState(presentOrState, itemLvl, rarity){
  const s=Array.isArray(presentOrState)?{mods:presentOrState}:(presentOrState||{});
  return Object.assign({},s,{
    mods:Array.isArray(s.mods)?s.mods:Array.isArray(s.present)?s.present:[],
    itemLvl:Number(s.itemLvl??s.ilvl??itemLvl??DEFAULT_ILVL),
    rarity:String(s.rarity??rarity??"rare").toLowerCase()
  });
}
// Pure one-attempt description shared by the displayed action and its ledger. No successful reveal
// is fabricated, no modifier is silently removed, and the supplied item state is never changed.
function desAttempt(base, des, presentOrState, itemLvl, rarity){
  const targets=Array.isArray(des)?des:des?[des]:[], state=desState(presentOrState,itemLvl,rarity);
  // (state.kind: a base that holds another number of modifiers than its class, baseType.)
  const m=targets[0]||null, held=limitsWith(base,!!state.extraSuffix&&canSocketAugment(base),false,state.kind), caps=craftLimits(held,"rare"), magic=craftLimits(held,"magic"), pcap=caps.prefix, scap=caps.suffix, cap=pcap;
  const counts={prefix:state.mods.filter(x=>x.type==="prefix").length,suffix:state.mods.filter(x=>x.type==="suffix").length};
  const r={status:"blocked",code:"",reason:"",target:m,state,cap,caps,counts,ledger:{},successProbability:null};
  const block=(code,reason)=>Object.assign(r,{code,reason});
  if(!m) return Object.assign(r,{status:"none",code:"no_target"});
  if(targets.length!==1) return block("multiple_targets","An item can hold only one desecrated modifier. Choose a single final desecrated target.");
  if(!m.des || !["prefix","suffix"].includes(m.type)) return block("invalid_target","Choose a known desecrated prefix or suffix before scheduling a bone.");
  if(!Number.isInteger(state.itemLvl) || state.itemLvl<1 || state.itemLvl>100) return block("item_level","Enter the item's actual item level (1–100); a found item's level cannot be raised by crafting.");
  if(state.mods.some(x=>!["prefix","suffix"].includes(x.type))) return block("unknown_modifier","The recorded item has a modifier with an unknown prefix/suffix type. Resolve its occupied side before scheduling desecration.");
  if(counts.prefix>pcap || counts.suffix>scap) return block("invalid_capacity",`The supplied item exceeds its ${pcap}-prefix/${scap}-suffix capacity. Correct its recorded modifiers first.`);
  if(state.rarity==="normal" && state.mods.length) return block("invalid_normal","A Normal item cannot already have explicit modifiers. Correct the recorded rarity or modifiers first.");
  if(state.rarity==="magic" && (counts.prefix>magic.prefix || counts.suffix>magic.suffix)) return block("invalid_magic",state.kind?`A Magic ${state.kind.name} can have at most ${magic.prefix} prefix${magic.prefix===1?"":"es"} and ${magic.suffix} suffix${magic.suffix===1?"":"es"}. Correct its recorded rarity or modifiers first.`
    :`A Magic item can have at most one prefix and ${scap>pcap?"two suffixes (with Serle's Triumph)":"one suffix"}. Correct its recorded rarity or modifiers first.`);
  const existing=state.mods.filter(x=>x.des || x.unrevealedDesecrated);
  if(existing.length>1) return block("multiple_existing","The supplied item already lists more than one desecrated modifier. Correct its recorded state first.");
  const tier=x=>x.tierIdx??x.ti??0;
  if(existing.length===1 && existing[0].id===m.id && !existing[0].unrevealedDesecrated && tier(existing[0])<=tier(m)){
    return Object.assign(r,{status:"already_present",code:"already_present",reason:"The selected desecrated modifier is already present at the requested tier or better; no bone is needed."});
  }
  const locked=["corrupted","sanctified","mirrored"].find(k=>state[k]);
  if(locked) return block("locked_item",`The item is ${locked}; this bone recipe cannot be applied to it.`);
  if(existing.length || state.unrevealedDesecrated || state.desecrated){
    return block("existing_desecrated","The item already has a different, lower-tier, or unrevealed desecrated modifier. Reveal or explicitly replace that modifier first; this plan does not remove it automatically.");
  }
  if(state.rarity!=="rare") return block("rarity",`The supplied item is ${state.rarity}. A Preserved bone needs a Rare item; complete its rarity upgrade and record the resulting random modifiers before desecrating.`);
  if(Number.isFinite(m.ilvl) && m.ilvl>state.itemLvl) return block("target_level",`The selected tier is recorded at modifier level ${m.ilvl}, above this item's level ${state.itemLvl}. Its reveal eligibility here has not been verified, so no target-specific attempt is scheduled. The Preserved bone itself has no minimum item level.`);
  // The glossary: "If modifiers are full then a random modifier is also removed." So a bone on an item with no
  // open slot at all is legal, and risky. What it does when only the target's side is full is not documented.
  const full=counts.prefix>=caps.prefix && counts.suffix>=caps.suffix;
  if(counts[m.type]>=caps[m.type] && !full) return block("target_side_full",`All ${caps[m.type]} ${m.type} slots are occupied while the other side has room. What a bone does then is not documented, so a free ${m.type} slot is required before this target is attempted.`);
  const conflict=findConflict([...state.mods,m]);
  if(conflict) return block("mod_conflict",`${conflict[0].name} and ${conflict[1].name} share a modifier group. The desecrated target cannot coexist with the recorded item.`);
  const other=m.type==="prefix"?"suffix":"prefix", needSide=full || counts[other]<caps[other];
  const {sk,omen:factionOmen,omenNote}=desOmenFor(base,m), necromancy=needSide?(m.type==="prefix"?"sin_necro":"dex_necro"):null;
  const risk=full?"The item has no open slot, so the bone also removes one random modifier. That can be one you want to keep, and which modifiers it can pick while a Necromancy omen is active is not documented.":null;
  const boneName="Preserved "+BONES[sk].bone, ledger={};
  ledgerAdd(ledger,"bone:"+boneName,1);
  ledgerAdd(ledger,"omen:ab_echoes",1);
  if(factionOmen) ledgerAdd(ledger,"omen:"+factionOmen,1);
  if(necromancy) ledgerAdd(ledger,"omen:"+necromancy,1);
  return Object.assign(r,{status:"ready",code:"ready",other,needSide,sk,boneName,factionOmen,necromancy,ledger,removesRandom:full,risk,omenNote});
}
function spendDesecration(base, m, presentOrState, itemLvl, rarity){
  const attempt=desAttempt(base,m,presentOrState,itemLvl,rarity);
  return Object.entries(attempt.ledger).reduce((sum,[key,qty])=>sum+spendExtra(key,qty),0);
}
function desecrateStep(base, des, presentOrState, itemLvl, rarity){
  const a=desAttempt(base,des,presentOrState,itemLvl,rarity);
  if(a.status==="none") return null;
  const common={status:a.status,code:a.code,ledger:a.ledger,cost:0,successProbability:null,chips:[]};
  if(a.status==="already_present") return Object.assign(common,{
    h:"Keep your existing desecrated mod",p:a.reason,
    why:"No desecration currency is scheduled, and the existing item is preserved."
  });
  if(a.status!=="ready") return Object.assign(common,{
    h:"Desecration checkpoint",p:a.reason,
    why:"No bone or omen is charged while this prerequisite remains unresolved. Re-evaluate the actual item state before applying currency."
  });
  const m=a.target, o=OMEN_CHIP;
  common.cost=Object.entries(a.ledger).reduce((sum,[key,qty])=>sum+spendExtra(key,qty),0);
  return Object.assign(common,{
    h:`Add your desecrated mod: ${m.name} — one attempt`,
    p:`Use the existing <b>Rare ${base.name}, item level ${a.state.itemLvl}</b> (${a.counts.prefix}/${a.caps.prefix} prefixes, ${a.counts.suffix}/${a.caps.suffix} suffixes), <b>before any Sanctification or Vaal step</b>. ${a.removesRandom?`<b>Risky:</b> ${a.risk} Activate ${o(a.necromancy)} before the bone so that the new modifier is a <b>${m.type}</b>. `:a.needSide?`Both sides have room, so activate ${o(a.necromancy)} before the bone to reserve a <b>${m.type}</b> slot. `:`The ${a.other} side is full, so its only open side is ${m.type}; no Necromancy omen is needed. `}${a.factionOmen?`Activate ${o(a.factionOmen)} for this target's faction before the bone. ${a.omenNote?escapeHTML(a.omenNote)+" ":""}`:""}Apply one <b>${a.boneName}</b>. Activate ${o("ab_echoes")} <b>before revealing</b> at the <b>Well of Souls</b> for one reroll of the three options, and select <b>${m.name}</b> only if it is offered. A missed reveal leaves the target unresolved; record the resulting item before planning another attempt.`,
    why:"This is the price of one attempt only. The target's reveal probability and the number of retries are unknown, so no success rate, full crafting budget, or guaranteed recovery is claimed. Preserved bones do not require item level 65.",
    chips:[`<span class="chip">🦴 ${a.boneName}</span>`,o("ab_echoes")].concat(a.necromancy?[o(a.necromancy)]:[],a.factionOmen?[o(a.factionOmen)]:[])
  });
}
function desOnlyIntro(base, des, initialState, itemLvl, rarity){
  resetLedger();
  // A caller finishing an existing item must pass its state. A genuinely new craft starts Normal;
  // do not fabricate an empty Rare after random upgrades or reset a supplied Rare to a white base.
  const state=desState(initialState??{mods:[],rarity:rarity??"normal"},itemLvl,rarity);
  const step=desecrateStep(base,des,state);
  if(!step) return `<h3 style="margin:0 0 10px;color:var(--gold2)">Craft your ${base.name}</h3><p>No desecrated target was selected.</p>`;
  let prep="";
  if(step.code==="rarity" && ["normal","magic"].includes(state.rarity)){
    prep=`<p class="legend">Your existing item is <b>${state.rarity}, item level ${state.itemLvl}</b>. ${state.rarity==="normal"?"A Transmutation followed by a Regal":"A Regal"} upgrades it to Rare and adds random modifiers. Use the ordinary preparation policy, then record every resulting modifier and recheck the target side. No empty Rare state or successful reveal is assumed here.</p>`;
  }
  return `<h3 style="margin:0 0 10px;color:var(--gold2)">Craft your ${base.name}</h3>${prep}${stepsHtmlOf([step])}
    ${step.status==="ready"?`<div class="summary"><div class="stat"><b>~${costDisp(step.cost)}</b><span>one desecration attempt only</span></div></div><p class="legend">The reveal can miss. Success odds, retries, and a completed-item budget are unknown.</p>`:""}`;
}
/* ===================== DESECRATION / WELL OF SOULS (woven into every plan) ===================== */
// Abyss crafting: desecrate a Rare item with a bone, then reveal a powerful desecrated
// modifier (1 of 3) at the Well of Souls. Appended to every craft as an available technique.
function desPrice(name){
  if(typeof PRICES==="undefined" || !PRICES.loaded) return "";
  const ex=PRICES.byName[name]; if(ex==null) return "";
  const cur=PRICES.display, rate=cur==="exalted"?1:(PRICES.rates&&PRICES.rates[cur]); if(!rate) return "";
  const a=ex/rate, u=cur==="divine"?"div":cur==="exalted"?"ex":"c";
  return ` <span class="price">≈ ${a<10?a.toFixed(1):Math.round(a).toLocaleString()} ${u}</span>`;
}
const FAC_KEY={Amanamu:"amanamu",Ulaman:"ulaman",Kurgal:"kurgal"};
function desecrationSection(base, desTargets, presentOrState, itemLvl, rarity){
  if(!base) return "";
  desTargets = desTargets || [];
  const omen=k=>`<span class="chip" data-tip="${OMENS[k].d}">🃏 ${OMENS[k].n}</span>`;
  const tgt = desTargets[0] || null;
  const {sk,omenOK, fac:recFac, omen:recOmen} = desOmenFor(base,tgt), bn=BONES[sk];
  const boneName=`Preserved ${bn.bone}`;
  const bone=`<span class="chip" data-tip="${BONE_TIERS.Preserved} — desecrates a Rare ${bn.slot}">🦴 ${boneName}</span>`;
  const attempt=tgt && presentOrState!==undefined?desAttempt(base,desTargets,presentOrState,itemLvl,rarity):null;
  // This section is reference material only. The ordered plan owns every currency charge.
  if(desTargets.length>1) return `<div class="desblock"><h3>🦴 Desecration checkpoint</h3><p>An item can hold only <b>1</b> desecrated mod. Choose one target; removing one to reveal another does not keep both.</p></div>`;

  // The target and any supplied state are displayed without changing the plan's ledger.
  let targetBlock="";
  if(tgt){
    targetBlock=`<p class="legend" style="margin:0 0 6px">Your desecrated target (an item can hold only <b>1</b> desecrated mod):</p>
      <ul class="destargets"><li><b>${tgt.name}</b> <span class="despill">🦴 ${tgt.faction||"desecrated"}</span> ${recOmen?`→ reveal with ${omen(recOmen)}`:omenOK?`→ any pool (no faction omen for it)`:`→ no faction omen on a ${bn.slot} (they only work on weapons &amp; jewellery)`}</li></ul>`;
  }

  const boneRows=Object.values(BONES).map(x=>{
    const me=x.bone===bn.bone;
    return `<tr${me?' class="hl"':''}><td>🦴 ${x.bone}${me?desPrice("Preserved "+x.bone):""}</td><td>${x.slot}${me?" ← your item":""}</td></tr>`;
  }).join("");
  const facRows=Object.keys(FACTIONS).filter(k=>FACTIONS[k].omen).map(k=>{
    const me=k===recFac;
    return `<tr${me?' class="hl"':''}><td>${omen(FACTIONS[k].omen)}${desPrice(OMENS[FACTIONS[k].omen].n)}</td><td>${FACTIONS[k].name} — ${FACTIONS[k].desc}${me?` <b style="color:var(--gold2)">· ${tgt?"your target's faction":"suggested"}</b>`:''}${omenOK?"":" · <i>weapons &amp; jewellery only</i>"}</td></tr>`;
  }).join("");
  const nec=tgt?(tgt.type==="prefix"?"sin_necro":"dex_necro"):null;
  const stateNote=attempt?`<p class="legend"><b>Recorded state:</b> ${attempt.state.rarity}, item level ${attempt.state.itemLvl}; ${attempt.counts.prefix}/${attempt.caps.prefix} prefixes and ${attempt.counts.suffix}/${attempt.caps.suffix} suffixes. ${attempt.status==="ready"?"A one-attempt desecration action fits this state.":attempt.reason}</p>`:"";
  const prereq=tgt?`Use a <b>Rare item with a free ${tgt.type} slot</b>, no existing desecrated modifier, and no Corrupted, Sanctified, or Mirrored state. Preserve the item's actual level; this Preserved bone does not require level 65.`:`Use a <b>Rare item with an open affix slot</b> and no existing desecrated modifier. Apply desecration before Sanctification or corruption. Preserved bones do not impose a minimum item level.`;
  const sideText=tgt?(attempt&&attempt.status==="ready"?(attempt.needSide?`Both sides have room: activate ${omen(nec)} <b>before applying the bone</b> to reserve the ${tgt.type} side.`:`The opposite side is full; a ${tgt.type} is the only open side, so no Necromancy omen is needed.`):`If the opposite side also has room, activate ${omen(nec)} <b>before applying the bone</b> to reserve a ${tgt.type}. If the ${tgt.type} side is full, resolve that capacity problem first.`):`For a specific prefix or suffix, use the matching Sinistral or Dextral Necromancy omen when both sides have room. A bone on a full item can remove an existing modifier.`;
  const factionText=recOmen?`For your target's faction, activate ${omen(recOmen)}${desPrice(OMENS[recOmen].n)} before applying the bone; it guarantees a ${FACTIONS[recFac].name.split(" ")[0]} modifier.`:omenOK?`Use a faction omen only when it matches your selected target; no faction is chosen by default.`:`Faction omens only work on weapons and jewellery; do not buy one for a ${bn.slot}.`;
  const steps=attempt&&attempt.status!=="ready"
    ? `<li>${attempt.reason} No desecration currency is scheduled for this state.</li>`
    : `<li>${prereq}</li><li>${sideText}</li><li>${factionText}</li>
      <li>Apply the bone, then activate ${omen("ab_echoes")}${desPrice("Omen of Abyssal Echoes")} <b>before revealing</b> at the <b>Well of Souls</b>. Reveal three choices; Echoes permits one reroll. Select the target only if it appears.</li>
      <li>If the reveal misses, the target remains unresolved. To deliberately replace the resulting desecrated mod, activate ${omen("ab_light")}${desPrice("Omen of Light")} and use an <b>Orb of Annulment</b>, then recheck the item before another bone. This removes the previous desecrated modifier; it never preserves two.</li>`;
  return `<div class="desblock">
    <h3>🦴 Desecration reference — ${tgt?"your desecrated target":"Well of Souls"}</h3>
    ${targetBlock}
    ${stateNote}
    <p class="legend" style="margin:0 0 8px">For your <b>${base.name}</b> (${bn.slot}), the matching bone is ${bone}${desPrice(boneName)}. Follow the ordered recipe before any finishing step; this reference does not add another paid attempt.</p>
    <ol class="dessteps">${steps}</ol>
    <div class="desref">
      <table><tbody>${boneRows}</tbody></table>
      <table style="margin-top:8px"><tbody>${facRows}</tbody></table>
    </div>
    <p class="legend" style="margin-top:8px">Bone tiers: Gnawed (item level ≤64) · Preserved (no minimum item level) · Ancient (minimum modifier level 40). The displayed price covers one attempt only; reveal success odds, retries, and a completed-item budget are unknown. Prices ${typeof PRICES!=="undefined"&&PRICES.loaded?`for ${escapeHTML(PRICES.league)}: yours where you typed one, live from poe.ninja otherwise`:`appear once you load prices`}.</p>
  </div>`;
}
