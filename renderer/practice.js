/* Practice: craft an item here without spending anything in the game. No DOM access.
 * Loaded after craft-solver.js and plan-view.js (by renderer/index.html, by solve-worker.js and by engine.cjs).
 *
 * A session is plain data: the item with the numbers it rolled, the omens that are switched on, what was spent, and the
 * place in a run of random numbers. Every function takes a session and gives a new one back; none is changed.
 * The rules are the planner's own: what can be used is craftRefusal's answer, what comes of it is craftDraw's (the same
 * functions and weights that the plan is worked out with, craft-engine.js). Nothing here states a crafting rule a second
 * time. The one thing that is modelled here is what a reveal at the Well of Souls offers: see practiceOffers.
 *
 * With a solved plan (practicePlan) it also says what the plan does with the item in hand, what another choice costs
 * against the plan, what the plan's general approach is (practiceOutline), and how a finished run compares.
 * docs/practice-engine.md has the API with a worked example. */

// ---------- why something can't be used, in the player's words ----------
// One short sentence for every code the rule functions can refuse with (craftRefusal). No code ever reaches the player:
// one that is not in this list gets the last line. Where the item itself says more, practiceWhy puts the numbers in.
const PRACTICE_WHY={
  unknown_policy_action:"This can't be used that way.",
  item_cannot_be_modified:"This item is corrupted, sanctified or mirrored. Nothing can change it any more.",
  wrong_rarity_for_orb:"This can't be used on an item of this rarity.",
  ineligible_currency:"The item's level is too low for this.",
  empty_eligible_pool:"There is no free slot for a new mod there, or nothing is left that can roll.",
  no_removable_modifier:"There is no mod there that can be taken off.",
  crafted_slot_occupied:"The item already has a crafted mod, and it can't hold another one.",
  abyssal_mark_on_desecrated_item:"The item has a desecrated mod. No bone could turn the Mark of the Abyssal Lord then.",
  abyssal_mark_takes_the_bone:"The item bears the Mark of the Abyssal Lord. The bone takes its place, so switch the Necromancy omen off.",
  no_abyssal_mark:"Switch on a Necromancy omen first. Without one, nobody knows which side the bone picks.",
  abyssal_mark_fractured:"The Mark of the Abyssal Lord on this item is fractured, so a bone can't replace it.",
  wrong_essence_rarity:"This essence can't be used on an item of this rarity.",
  unsafe_essence_replacement:"The essence could take more than one mod here.",
  wrong_mark_for_item:"This is not the Forgemark currency for this kind of item.",
  mark_needs_rare_item:"A Forgemark needs a Rare item.",
  item_level_above_mark:"The item's level is too high for this Forgemark.",
  mark_at_highest_tier:"That mod is already at its best tier.",
  item_has_fractured_modifier:"The item already has a fractured mod, so it takes no Forgemark.",
  mark_needs_a_modifier:"Pick a mod on the item for the mark to replace.",
  already_marked:"That is a Forgemark already.",
  mark_not_planned_on_this_modifier:"Nobody knows what a Forgemark does on a crafted or desecrated mod, so practice leaves that out.",
  nothing_to_reforge:"There is no Forgemark on the item.",
  bloodmark_needs_a_suffix:"A Bloodvial goes on a suffix.",
  second_bloodmark:"An item takes only one Bloodmark.",
  bloodmark_has_no_modifier:"None of this vial's mods can come onto this item: each is of a kind that is already on it.",
  catalyst_not_for_item:"Catalysts work on rings and amulets only.",
  quality_already_there:"The item already has that much quality of this kind.",
  quality_above_maximum:"The item can't take that much quality.",
  quality_is_last:"The item has quality on it. Nobody knows what another step does to quality, so practice stops here.",
  forgemarks_first:"There is a Forgemark on the item. Reforge it first.",
  essence_needs_room_on_its_side:"The side the essence's mod goes on is full. Switch on the Crystallisation omen for that side, so the essence takes a mod from there.",
  essence_above_item_level:"This essence's mod is above the item's level, and this craft keeps essences within it.",
  illegal_essence_output:"The essence's mod can't go on this item: a mod of its kind is already on it, or there is no room for it.",
  ineligible_fracture:"A Fracturing Orb needs a Rare item with at least four mods it can lock, and none locked yet. Desecrated mods don't count.",
  flux_not_for_item:"A Flux works on items that can have all four kinds of resistance.",
  nothing_to_convert:"There is no resistance on the item that this Flux could change.",
  flux_type_already_there:"The item already has a resistance of the kind this Flux makes. Nobody knows what the game does then.",
  flux_above_item_level:"The resistance this Flux would make is above the item's level. Nobody knows if the game allows that.",
  flux_beside_unknown:"There is a mod on the item that this Flux might take as well. Nobody knows which one it takes, so practice leaves that out.",
  roll_pending:"The last orb still owes the item a mod.",
  needs_two_open_slots:"With Omen of Greater Exaltation the orb needs two free slots.",
  no_base_price:"Type what a fresh base costs first. Then you can start over as part of the craft.",
  base_only_comes_as_rare:"This kind of base only comes as Rare, so there is no white one to start over on.",
  wrong_bone_for_item:"This bone is for another kind of item.",
  item_level_above_bone:"A Gnawed bone works on items up to item level 64.",
  already_desecrated:"The item already has a desecrated mod. Take that one off before you use another bone.",
  bone_needs_open_slot:"There is no free slot on the side the omen names. Nobody knows what a bone takes off a full item, so practice leaves that out.",
  omen_not_for_this_bone:"The omen that is switched on works on weapons, rings, amulets and belts only, and not with a Gnawed bone.",
  no_modifier_of_that_lord:"The omen that is switched on promises a mod of its lord, and none of that lord's mods can come on that side of this item. Nobody knows what the game does then, so practice leaves that out.",
  nothing_to_reveal:"There is no unrevealed desecrated mod on the item.",
  reveal_needs_a_chance:"Type a chance for the reveal first.",
  reveal_for_another_modifier:"This reveal is for another mod.",
  unknown_modifier_level:"Omen of Whittling takes the mod with the lowest level, and the level of one mod on this item isn't known.",
  rune_already_socketed:"This rune is in the item already, and an item takes one of it.",
  no_room_for_a_socket:"The item has no room for another socket.",
  no_start_price:"Type what another item like your starting one costs first.",
  illegal_start_item:"The starting item is not one that can exist, so there is no other one like it to buy.",
  // Practice's own.
  reveal_open:"Pick one of the offered mods first.",
  no_reveal_open:"Nothing is being revealed right now.",
  no_second_look:"There is no second look left.",
  no_such_offer:"That is not one of the offered mods.",
  no_such_tool:"Practice doesn't know that for this item.",
  omens_apart:"The omens that are switched on don't go together here.",
  not_in_league:"This can't be found in this league any more. Old ones exist in Standard only.",
  nothing_to_undo:"There is nothing to take back.",
  no_way:"This can't be used on this item."};
const PRACTICE_RARITY={normal:"a Normal",magic:"a Magic",rare:"a Rare"}, practiceBig=x=>x?x[0].toUpperCase()+x.slice(1):x;
// The two ways to give an item up, as steps of the player's.
const PRACTICE_AGAIN={restart:"Start over on a fresh base",rebuy:"Start over: buy another item like the one you started with"};
// The sentence for one refusal. (a: the action that was refused, st: the item; both may be missing.)
function practiceWhy(code,C,st,a){
  const kind=a&&a.kind, level=C&&C.itemLvl;
  if(code==="wrong_rarity_for_orb" && st && ORB_RARITY[kind]) return `This needs ${ORB_RARITY[kind].map(r=>PRACTICE_RARITY[r]).join(" or ")} item. Yours is ${practiceBig(st.rarity)}.`;
  if(code==="wrong_essence_rarity" && st) return `This essence needs ${kind==="essence_upgrade"?"a Magic":"a Rare"} item. Yours is ${practiceBig(st.rarity)}.`;
  if(code==="ineligible_currency" && a){ const least=kind==="mark"?(MARK_GRADES[a.grade]||{}).minLvl:kind==="desecrate"?(CLIENT_FACTS.bones[a.bone]||{}).minModLevel:a.minLvl; if(least>0) return `This needs item level ${least} or higher. Yours is ${level}.`; }
  if(code==="item_level_above_mark" && a && MARK_GRADES[a.grade]) return `This works on items up to item level ${MARK_GRADES[a.grade].maxItemLvl}. Yours is ${level}.`;
  if(code==="needs_two_open_slots" && a && a.side!=="any") return `With Omen of Greater Exaltation the orb needs two free ${a.side} slots.`;
  if(code==="no_modifier_of_that_lord" && a && a.lord) return `The omen promises a mod of ${a.lord}, and no mod of ${a.lord} can come on that side of this item. Nobody knows what the game does then, so practice leaves that out. Switch the omen off, or use the other side.`;
  if(code==="base_only_comes_as_rare" && C && C.baseType) return `${rareOnlyNote(C.baseType)}, so there is no white one to start over on.`;
  if(code==="essence_needs_room_on_its_side" && a && a.abyss) return "One side of the item is full. Switch on a Crystallisation omen to say which side the essence takes a mod from.";
  if(code==="essence_needs_room_on_its_side" && a && a.side!=="any") return "The side the essence's mod goes on is full, and the omen names the other side. Switch to the other Crystallisation omen.";
  return PRACTICE_WHY[code]||PRACTICE_WHY.no_way;
}
// What a step rests on that nobody has confirmed in the game, by short codes; practiceUnsure gives the sentences. (The codes are those
// of the plan's steps, craft-solver.js, solverUnconfirmed, told here from the item itself, and what the plan's notes say of the same steps:
// the two reveals, the Bloodvial's odds, Omen of Greater Exaltation, which mod an essence takes off and which one a Fracturing Orb locks.)
const PRACTICE_UNSURE={
  forgemark:"that the new mod comes on the side of the mod you marked, and with the usual odds.",
  bloodmark:"how often the Bloodmark turns into each of the vial's mods. Nobody has published those odds.",
  bloodmark_typed:"how often the Bloodmark turns into each of the vial's mods. Practice uses the chance you typed.",
  bloodmark_even:"how often the Bloodmark turns into each of the vial's mods. Nobody has published those odds, so practice takes every mod of the vial as equally likely.",
  essence_level:"that an essence works on an item whose level is too low for its mod. One player saw that in patch 0.5.",
  upgrade_level:"that the better tier can be one the item's level is too low for. Players say it can.",
  breach_on_breach:"that this essence can be used on a Refined Breach Ring and that its quality adds to the ring's own.",
  abyss_mark:"that the bone's mod comes on the side the Mark is on, and that the Mark goes to the side with room when the other side is full.",
  flux_table:"which tier it makes. Practice goes by a table in the game's files; nobody has checked that the Fluxes do.",
  two_runes:"that one item can hold both Serle's Triumph and Astrid's Creativity.",
  emotion_side:"which mod goes when the new mod's side is full. Practice takes one from that side, as a player's guide says.",
  before_reveal:"that this works before the desecrated mod is revealed, and that it can take that mod too. So far there is one player's report.",
  whittle_level:"that a crafted or desecrated mod counts with its own level, and that the omen skips a fractured one.",
  patch_weight:"how often a mod you want comes now: patch 1.0.1 changed that, and its notes give only a percentage.",
  catalyst_quality:"how many catalysts it takes. Practice counts one for each 1% of quality; guides say a catalyst adds 1 to 2%.",
  greater_exaltation:"that both mods follow the side omen and the orb's minimum level, and come one after the other.",
  equal_removal:"which mod the essence takes off. Practice takes each one it can remove as equally likely.",
  fracture_pick:"which mod it locks. Practice takes each one it can lock as equally likely, crafted ones too.",
  reveal_typed:"what a reveal offers. Practice offers a mod you want as often as you typed, and fills the other places from what the bone could give.",
  reveal_weights:"what a reveal offers. Nobody knows, so practice draws the three like ordinary rolls, by the roll weights, and counts a mod that only bones give like an average mod of that side."};
const practiceUnsure=codes=>[...new Set(codes)].map(c=>PRACTICE_UNSURE[c]).filter(Boolean);
// Two results come from odds that nobody knows: what a reveal offers, and what a Bloodmark turns into. A step with such a result says what it went by:
// {typed: it was the player's own chance, text}; null for any other step.
const PRACTICE_ASSUMED={reveal_typed:"This reveal went by the chance you typed.",reveal_weights:"Nobody knows what a reveal offers. This one was drawn by the roll weights.",
  bloodmark_typed:"What the Bloodmark turned into went by the chance you typed.",bloodmark_even:"Nobody knows the odds of a Bloodvial. Each of the vial's mods was taken as equally likely."};
const practiceAssumed=codes=>{ const code=codes.find(c=>PRACTICE_ASSUMED[c]); return code?{typed:/_typed$/.test(code),text:PRACTICE_ASSUMED[code]}:null; };

// ---------- a random generator whose place is a number ----------
// The simulator's own generator (mulberry, craft-engine.js), with its place held outside: a session is plain data, so where it
// stands in the run of numbers has to be part of the session. R.at says where it stands after the draws that were made.
function practiceRandom(at){
  let a=at>>>0; const R=()=>{ a=a+0x6D2B79F5|0; let t=Math.imul(a^a>>>15,1|a); t=t+Math.imul(t^t>>>7,61|t)^t; return ((t^t>>>14)>>>0)/4294967296; };
  return Object.defineProperty(R,"at",{get:()=>a>>>0});
}

// ---------- the numbers of a modifier ----------
// The list has each tier as a text with its ranges: "45–50% increased Armour", "Adds 12–19 to 22–32 Physical Damage", on jewels
// "(1-2)% increased Accuracy Rating". A number that stands alone never rolls ("+20% to Maximum Quality"). Each range rolls by itself,
// every value equally likely: whole numbers, or steps of the last digit shown where the range has one ("13.1–18").
const PRACTICE_NUMBER=/\((-?\d+(?:\.\d+)?)[-–](-?\d+(?:\.\d+)?)\)|(\d+(?:\.\d+)?)–(\d+(?:\.\d+)?)|\d+(?:\.\d+)?/g, PRACTICE_SLOTS=new Map();
function practiceSlots(text){
  let had=PRACTICE_SLOTS.get(text); if(had) return had; const slots=[], places=x=>(x.split(".")[1]||"").length;
  const cut=String(text).replace(PRACTICE_NUMBER,(all,a,b,c,d)=>{ const lo=a!=null?a:c, hi=a!=null?b:d; if(lo==null) return all;
    slots.push({lo:Math.min(+lo,+hi),hi:Math.max(+lo,+hi),places:Math.max(places(lo),places(hi))}); return "\u0000"; });
  PRACTICE_SLOTS.set(text,had={cut,slots}); return had;
}
function practiceRoll(text,R){ return practiceSlots(text).slots.map(s=>{ const f=10**s.places, n=Math.round((s.hi-s.lo)*f)+1; return Math.round(s.lo*f+Math.min(n-1,Math.floor(R()*n)))/f; }); }
// The numbers of a tier's text that are values of the modifier and do not roll: "+3 to Level of all Spell Skills". [[from, to], ...], their places in the text. template: the modifier's
// own text, with # where a value stands ("+# to Level of all Spell Skills"). A number that the template has itself belongs to the words ("per 100 maximum Mana") and is none of them.
const PRACTICE_FIXED=new Map(), PRACTICE_VALUE="(\\(-?\\d+(?:\\.\\d+)?[-–]-?\\d+(?:\\.\\d+)?\\)|\\d+(?:\\.\\d+)?–\\d+(?:\\.\\d+)?|\\d+(?:\\.\\d+)?)";
function practiceFixed(text,template){
  const key=template+"\n"+text; let had=PRACTICE_FIXED.get(key); if(had) return had; had=[];
  const found=new RegExp("^"+String(template).replace(/[.*+?^${}()|[\]\\]/g,"\\$&").replace(/#/g,PRACTICE_VALUE)+"$","d").exec(String(text));
  if(found) for(let k=1;k<found.length;k++) if(/^\d+(?:\.\d+)?$/.test(found[k])) had.push(found.indices[k]);
  PRACTICE_FIXED.set(key,had); return had;
}
// The text with its numbers in. percent: the quality that acts on this modifier (each number 1% larger per 1%, rounded down, craft-engine.js withQuality).
// template: the modifier's text with # for its values. With it a value that does not roll grows with the quality too, as in the game: "+3 to Level of all Spell Skills" shows +4 at 40%
// (a real amulet, tests/support/item-text.cjs). Before, only rolled numbers grew: the craft was "finished" for "+4 or more" while the item still read +3.
function practiceText(text,vals,percent,template){
  if(percent>0 && template){ let out="", from=0; for(const [a,b] of practiceFixed(text,template)){ const v=+text.slice(a,b); out+=text.slice(from,a)+(Number.isInteger(v)?String(withQuality(v,percent)):text.slice(a,b)); from=b; } text=out+text.slice(from); }
  const {cut,slots}=practiceSlots(text); let k=0;
  return cut.replace(/\u0000/g,()=>{ const s=slots[k], v=vals&&vals[k]!=null?vals[k]:null; k++; if(v==null) return s.lo===s.hi?String(s.lo):`${s.lo}–${s.hi}`; return percent>0 && Number.isInteger(v)?String(withQuality(v,percent)):s.places?v.toFixed(s.places):String(v); });
}
// A modifier with numbers of its own. (The engine's item has none: it goes by tiers. A mark and an unrevealed modifier have no numbers.)
const practiceValued=(m,R,vals)=>{ const n=practiceSlots(m.name||"").slots.length; return !n||m.mark||m.unrevealed||m.unknown?m:Object.assign({},m,{vals:vals&&vals.length===n?vals.slice():practiceRoll(m.name,R)}); };

// ---------- what can be used: the tools of a craft ----------
// A tool is what the player holds: an orb, an essence, a bone, a catalyst, a rune with its Artificer's Orb, or a thing done at a bench
// (the reveal, the Reforge), or starting over. Its ways are the engine's own actions for it (craftMenu), one for each set of omens
// that the rules know with it. Which way is taken follows from the omens that are switched on, as in the game.
// Three things are added to the engine's list, as actions of the same shape that its rule functions take: the lich omen of every
// lord on a bone (the list has only the lord of the craft's own desecrated modifier), every catalyst on a ring or amulet (the list
// has only the craft's own), and one reveal in place of the list's reveals "for" a wanted modifier (practiceOffers).
const PRACTICE_TOOLS=new WeakMap(), PRACTICE_GROUP={orb:"Orbs",ess:"Essences",bone:"Bones",mark:"Marks",cat:"Catalysts",flux:"Fluxes",rune:"Runes",base:"Start over"};
const practiceOmenKeys=ledger=>Object.keys(ledger).filter(k=>k.startsWith("omen:")).sort(), practiceToolKeys=ledger=>Object.keys(ledger).filter(k=>!k.startsWith("omen:")).sort();
function practiceTools(C){
  let had=PRACTICE_TOOLS.get(C); if(had) return had;
  const tools=new Map(), menu=craftMenu(C).filter(a=>a.kind!=="roll" && a.kind!=="reveal" && a.kind!=="quality" && !(a.kind==="essence_replace" && !a.random));
  // (An essence on a Rare item: the game's own step, with its random removal. The list has the tested strategies' narrower step under the same currencies too.)
  // (A bone: with the Necromancy omen of either side or with none, and with the lich omen of every lord or with none. Whether such a step can be used is
  // for the rules to say, so each of them has its reason: without a Necromancy omen a bone is for an item that bears the Mark, a lich omen is not for a Gnawed bone.)
  const lords=Object.keys(FAC_KEY).filter(lord=>desOmenFor(C.base,{faction:lord}).omen), has=(a,side,lord)=>menu.some(b=>b.kind==="desecrate" && b.bone===a.bone && b.side===side && (b.lord||null)===lord);
  for(const a of menu.filter(a=>a.kind==="desecrate" && !a.lord && a.side!=="mark")){
    if(!has(a,"mark",null)) menu.push({kind:"desecrate",bone:a.bone,grade:a.grade,side:"mark",lord:null,ledger:{["bone:"+a.bone]:1}});
    for(const lord of lords) for(const side of [a.side,"mark"]) if(!has(a,side,lord)) menu.push({kind:"desecrate",bone:a.bone,grade:a.grade,side,lord,ledger:Object.assign(side==="mark"?{["bone:"+a.bone]:1}:Object.assign({},a.ledger),{["omen:"+desOmenFor(C.base,{faction:lord}).omen]:1})});
  }
  // (A base that only comes as Rare has no fresh one to start over on, craft-engine.js rareOnlyBase: the engine's list leaves that step out. Here it is listed, so that the player is told why not.)
  if(C.basePrice!=null && rareOnlyBase(C.baseType)) menu.push({kind:"restart",ledger:{[NEW_BASE]:1}});
  const bones=menu.filter(a=>a.kind==="desecrate");
  if(bones.length) menu.push({kind:"reveal",echoes:false,ledger:{}},{kind:"reveal",echoes:true,ledger:{"omen:ab_echoes":1}});
  if(takesCatalysts(C.base)) for(const tag in CATALYSTS) menu.push({kind:"quality",tag,tool:CATALYSTS[tag],ledger:{["cat:"+CATALYSTS[tag]]:1}});
  for(const a of menu){
    const keys=practiceToolKeys(a.ledger), omens=practiceOmenKeys(a.ledger), id=keys.length?keys.join("+"):a.kind;
    let t=tools.get(id); if(!t) tools.set(id,t={id,kind:a.kind,keys,omens:[],ways:new Map(),group:keys.length?PRACTICE_GROUP[keys[keys.length-1].split(":")[0]]:"At a bench"});
    t.ways.set(omens.join("+"),a); for(const o of omens) if(!t.omens.includes(o)) t.omens.push(o);
  }
  // Two omens that the rules never use together on a tool they both go with: switching one on switches the other off.
  const all=[...new Set([...tools.values()].flatMap(t=>t.omens))], apart=new Map(all.map(o=>[o,new Set()]));
  for(const t of tools.values()) for(const x of t.omens) for(const y of t.omens) if(x<y && ![...t.ways.keys()].some(k=>{ const on=k.split("+"); return on.includes(x)&&on.includes(y); })){ apart.get(x).add(y); apart.get(y).add(x); }
  for(const [x,set] of apart) for(const y of [...set]) if([...tools.values()].some(t=>[...t.ways.keys()].some(k=>{ const on=k.split("+"); return on.includes(x)&&on.includes(y); }))){ set.delete(y); apart.get(y).delete(x); }
  PRACTICE_TOOLS.set(C,had={tools,omens:all.sort((a,b)=>Object.keys(OMENS).indexOf(a.slice(5))-Object.keys(OMENS).indexOf(b.slice(5))),apart}); return had;
}
// A tool by name, as the player says it.
function practiceToolName(t){
  if(t.kind==="restart"||t.kind==="rebuy") return PRACTICE_AGAIN[t.kind];
  if(t.kind==="reveal") return "Reveal at the Well of Souls";
  if(t.kind==="reforge") return "Reforge at the Reforging Bench";
  if(t.kind==="socket") return `${keyName(t.keys.find(k=>k.startsWith("rune:"))).name} in a new socket (${ORBS.artificer.n})`;
  return t.keys.map(k=>keyName(k).name).join(" + ");
}
// What a key of a ledger costs, by the craft's prices; null where there is no price at all (the engine would count a rough guess).
function practicePrice(C,k){ return k===NEW_BASE?C.basePrice:k===SAME_ITEM?C.startPrice:priceSource(keyName(k).name)==="guess"?null:C.p(k); }
// A ledger's cost: {cost, unpriced}. cost counts what has a price; unpriced names what has none.
function practiceCost(C,ledger){
  let cost=0; const unpriced=[]; for(const k in ledger){ const p=practicePrice(C,k); if(p==null) unpriced.push(solverToolName(k)); else cost+=ledger[k]*p; }
  return {cost,unpriced};
}
// The engine's action for a tool with these omens switched on, on this item: null where the rules know no such set of omens. (on: a mod of
// the item, for a mark. Catalysts: as many as bring the item to the most quality it takes; the craft's own step where the plan has one.)
function practiceWay(C,st,t,omens,on){
  const mine=omens.filter(o=>t.omens.includes(o)).sort(), a=t.ways.get(mine.join("+")); if(!a) return null;
  if(a.kind==="mark") return on==null?a:Object.assign({},a,{modId:(st.mods[on]||{}).id});
  if(a.kind==="quality"){
    const own=craftMenu(C).find(x=>x.kind==="quality" && x.tag===a.tag); if(own) return own;
    const to=qualityMax(st.mods,kindQuality(C.base,C.kind)), have=st.quality&&st.quality.tag===a.tag?st.quality.pct:0;
    return Object.assign({},a,{to,ledger:{["cat:"+a.tool]:Math.max(1,Math.ceil((to-have)/QUALITY_PER_CATALYST))}});
  }
  return a;
}
// Why this action can't be used on this item, as a code, or null. The league first: a tool that the craft's league can't have.
function practiceRefusal(C,st,a){
  if(!Object.keys(a.ledger).every(k=>toolAvailable(k,C.league||"challenge"))) return "not_in_league";
  if(a.kind==="reveal") return st.mods.some(m=>m.unrevealed)?craftPrecheck(C,st,a):"nothing_to_reveal";
  return craftRefusal(C,st,a);
}
// What an action rests on that is not confirmed in game: codes of PRACTICE_UNSURE, told from the item and the action.
function practiceOpen(C,st,a){
  const out=[], marks=st.mods.filter(m=>m.mark);
  if(a.kind==="mark"?a.grade!==BLOOD && a.grade!=="upgrading":a.kind==="reforge" && marks.some(m=>m.mark!==BLOOD && !m.keeps)) out.push("forgemark");
  if(a.kind==="mark"?a.grade===BLOOD:a.kind==="reforge" && marks.some(m=>m.mark===BLOOD)) out.push(a.kind==="mark"?"bloodmark":C.bloodChance!=null && craftBloodWanted(C)?"bloodmark_typed":"bloodmark_even");
  { const lifted=a.kind==="mark" && a.grade==="upgrading"?st.mods.find(m=>m.id===a.modId):a.kind==="reforge"?(marks.find(m=>m.keeps)||{}).keeps:null, raw=lifted&&C.base.mods.find(x=>x.id===lifted.id), up=raw&&raw.tiers[lifted.ti-1];
    if(up && up.ilvl>C.itemLvl) out.push("upgrade_level"); }
  if(a.kind==="flux") out.push("flux_table");
  if(essenceAboveLevel(C,a)) out.push("essence_level");
  if(essenceOnQualityBase(C,a)) out.push("breach_on_breach");
  if(a.abyss || a.kind==="desecrate" && a.side==="mark") out.push("abyss_mark");
  if(a.kind==="socket" && ((st.runes||[]).length || (C.runesFixed||[]).length)) out.push("two_runes");
  if(a.kind==="quality") out.push("catalyst_quality");
  if(st.mods.some(m=>m.unrevealed) && !["reveal","restart","rebuy","reforge"].includes(a.kind)) out.push("before_reveal");
  if(a.kind==="chaos" && a.removal==="whittle" && st.mods.some(m=>m.fractured || (m.crafted||m.des) && !m.fractured)) out.push("whittle_level");
  if(a.emotion && a.output && st.mods.filter(m=>m.type===a.output.type).length>=craftLimits(itemCap(C,st),"rare")[a.output.type]) out.push("emotion_side");
  if(a.kind==="exalt" && a.two) out.push("greater_exaltation");
  // (As the planner says it of its own steps: of an essence on a Rare item, and of the Fracturing Orb.)
  if(a.kind==="essence_replace" && st.mods.filter(m=>!m.fractured).length>1) out.push("equal_removal");
  if(a.kind==="fracture") out.push("fracture_pick");
  if(SOLVER_ROLLS.includes(a.kind) && (C.targets||[]).some(t=>!t.des && !st.mods.some(m=>simSatisfies(m,t)) && (C.base.mods.find(x=>x.id===t.id && x.type===t.type && !x.des)||{}).w101)) out.push("patch_weight");
  if(a.kind==="reveal") out.push(C.desChance!=null?"reveal_typed":"reveal_weights");
  return out;
}

// ---------- a session ----------
// {v, seed, at (the place in the run of random numbers), start (the item it began with), item, omens (the keys of those switched on),
//  reveal (while three mods are on offer: {offers, again: a second look is left, basis}), spent (a ledger: how many of each),
//  steps (how many were taken), log (the last of them, for the page: {name, omens, cost, text}), past (what undo goes back to),
//  tally (with a plan: what the run's cost is made of, practiceTally)}
// The item is the engine's own ({rarity, mods, runes, quality, ...}, craft-engine.js "Item state"), and each modifier has vals as well,
// the numbers it rolled.
const PRACTICE_PAST=60, PRACTICE_LOG=200;
// opts: seed (a whole number; without one the luck is new each time), item: the item to begin with in place of the craft's own start,
// as planStepFor takes one ({rarity, runes, quality, mods: [{id, side, ti, crafted, fractured, des, vals}]}); vals: by a modifier's id,
// the numbers it has on the player's own item, for the craft's start.
function practiceStart(C,opts){
  opts=opts||{}; const seed=(opts.seed==null?Math.floor(Math.random()*2**32):opts.seed)>>>0, R=practiceRandom(seed);
  const from=opts.item?practiceItem(C,opts.item):craftStart(C), problem=simStateError(from,itemCap(C,from)); if(problem) throw new Error("That is not an item this base can be.");
  const item=Object.assign({},from,{mods:from.mods.map(m=>practiceValued(m,R,m.vals||(opts.vals&&opts.vals[m.id])))});
  return {v:1,seed,from:R.at,at:R.at,start:item,item,omens:[],reveal:null,spent:{},steps:0,undone:0,log:[],past:[],tally:null};
}
// An item as planStepFor takes it, as the engine's own. (An unrevealed modifier says what its bone left: lord, minLvl.)
function practiceItem(C,item){
  const raw=x=>{ const m=C.base.mods.find(m=>m.id===x.id && (!x.side||m.type===x.side)); if(!m || !m.tiers[x.ti]) throw new Error("That is not a mod of this base."); return m; };
  const mods=item.mods.map((x,k)=>x.unknown?unknownMod(x.side,{fractured:x.fractured,crafted:x.crafted,des:x.desecrated,name:x.name},k):x.unrevealed?desUnrevealed(x.side,x.lord||(x.from||{}).lord||null,x.minLvl||(x.from||{}).minLvl||0)
    :x.mark?forgeMark(x.keeps?sMod(raw(Object.assign({side:x.side},x.keeps)),x.keeps.ti):{id:"pasted:"+k,type:x.side,ti:0,groups:[]},x.mark,x.vial):Object.assign(sMod(raw(x),x.ti,{crafted:!!x.crafted,fractured:!!x.fractured,...(x.des?{des:true}:{})}),x.vals?{vals:x.vals}:{}));
  return Object.assign({rarity:item.rarity,mods,corrupted:false,sanctified:false,mirrored:false},C.runeSteps?{runes:runeKeysOf(item.runes)}:{},item.quality&&item.quality.pct>0?{quality:{tag:item.quality.tag,pct:item.quality.pct}}:{});
}
// The item of a session as planStepFor takes one: the plan is asked about exactly this item.
function practiceAsked(st){
  return Object.assign({rarity:st.rarity,runes:(st.runes||[]).slice(),mods:st.mods.map(m=>m.unrevealed?{side:m.type,unrevealed:true,from:{lord:m.lord||null,minLvl:m.minLvl||0,names:[]}}
    :m.mark?Object.assign({side:m.type,mark:m.mark},m.keeps?{keeps:{id:m.keeps.id,ti:m.keeps.ti}}:{},m.vial?{vial:m.vial}:{})
    :m.unknown?{unknown:true,side:m.type,fractured:!!m.fractured,crafted:!!m.crafted,desecrated:!!m.des,name:m.name}
    :Object.assign({id:m.id,side:m.type,ti:m.ti,crafted:!!m.crafted,fractured:!!m.fractured},m.des?{des:true}:{},m.vals?{vals:m.vals.slice()}:{}))},st.quality&&st.quality.pct>0?{quality:{tag:st.quality.tag,pct:st.quality.pct}}:{});
}
// The same session from its start again. seed: other luck; without it the same luck as before ("try the same luck again").
function practiceReset(C,P,opts){
  const fresh=opts&&opts.seed!=null&&(opts.seed>>>0)!==P.seed, seed=fresh?opts.seed>>>0:P.seed, from=fresh?seed:P.from;
  return Object.assign({},P,{seed,from,at:from,item:P.start,omens:[],reveal:null,spent:{},steps:0,undone:0,log:[],past:[],tally:null});
}
// One step back: the item, the omens, what was spent, and the luck. The same step again gives the same result, so undo is no way to roll again.
function practiceUndo(P){
  if(!P.past.length) return {P,refused:{code:"nothing_to_undo",why:PRACTICE_WHY.nothing_to_undo}};
  const was=P.past[P.past.length-1];
  return {P:Object.assign({},P,was,{past:P.past.slice(0,-1),log:P.log.slice(0,-1),undone:P.undone+1})};
}
const practiceKeep=P=>({at:P.at,item:P.item,omens:P.omens,reveal:P.reveal,spent:P.spent,steps:P.steps,tally:P.tally});
// A session after a step: what it was goes to the past (the last PRACTICE_PAST of them), a line goes to the log.
function practiceNext(P,now,line){
  return Object.assign({},P,now,{steps:P.steps+1,past:P.past.concat([practiceKeep(P)]).slice(-PRACTICE_PAST),log:P.log.concat([line]).slice(-PRACTICE_LOG)});
}
// An omen switched on or off. One that the rules never use together with it goes off when it comes on.
function practiceOmen(C,P,key,on){
  const {omens,apart}=practiceTools(C), k=key.startsWith("omen:")?key:"omen:"+key; if(!omens.includes(k)) return {P,refused:{code:"no_such_tool",why:PRACTICE_WHY.no_such_tool}};
  if(P.reveal) return {P,refused:{code:"reveal_open",why:PRACTICE_WHY.reveal_open}};
  const off=on===false || on==null && P.omens.includes(k), left=P.omens.filter(o=>o!==k && (off || !apart.get(k).has(o)));
  return {P:Object.assign({},P,{omens:off?left:left.concat([k]).sort()}),...(off?{}:{off:P.omens.filter(o=>apart.get(k).has(o)).map(o=>keyName(o).name)})};
}
const practiceSpend=(spent,ledger)=>{ const out=Object.assign({},spent); for(const k in ledger) out[k]=(out[k]||0)+ledger[k]; return out; };
const practiceRefused=(P,code,C,st,a)=>({P,refused:{code,why:practiceWhy(code,C,st,a)}});

// ---------- doing a step ----------
// ask: {tool: its id, omens: the keys of the omens to use with it (without it: those that are switched on), mod: for a mark, the place of
// the modifier it goes on}. Gives {P, did} or {P, refused: {code, why}}; nothing is used up by a step that is refused.
// did: {name, omens, ledger, cost, unpriced, kind, parts: every single result the rules gave ([{kind, ledger, removed, added, fractured, before, state}],
// as a trial's trace has them: an Orb of Alchemy has four), removed, added, fractured (places, for the page), text (what happened, in a sentence),
// unsure (what the step rests on that is not confirmed in game), assumed (practiceAssumed), weighed (practiceWeighed)}.
// plan (optional, practicePlan): the step is then also weighed against the plan (practiceTally).
function practiceDo(C,P,ask,plan){
  if(ask.pick!=null || ask.again) return practicePick(C,P,ask,plan);
  if(P.reveal) return practiceRefused(P,"reveal_open");
  const t=practiceTools(C).tools.get(ask.tool), st=P.item; if(!t) return practiceRefused(P,"no_such_tool");
  const {apart}=practiceTools(C), given=ask.omens?ask.omens.map(o=>o.startsWith("omen:")?o:"omen:"+o):null;
  // (Omens that are named with the step count as switched on for it, in place of any that can't be on beside them.)
  const omens=given?P.omens.filter(o=>!given.includes(o) && !t.omens.includes(o) && !given.some(g=>apart.has(g) && apart.get(g).has(o))).concat(given).sort():P.omens;
  const a=practiceWay(C,st,t,omens,ask.mod); if(!a) return practiceRefused(P,"omens_apart");
  if(a.kind==="mark" && a.modId==null) return practiceRefused(P,"mark_needs_a_modifier");
  const code=practiceRefusal(C,st,a); if(code) return practiceRefused(P,code,C,st,a);
  const R=practiceRandom(P.at), unsure=practiceOpen(C,st,a), {cost,unpriced}=practiceCost(C,a.ledger), name=practiceToolName(t), used=practiceOmenKeys(a.ledger);
  const line={name,omens:used.map(o=>keyName(o).name),cost}, left=omens.filter(o=>!used.includes(o)), spent=practiceSpend(P.spent,a.ledger), base={name,omens:line.omens,ledger:Object.assign({},a.ledger),cost,unpriced,kind:a.kind,unsure:practiceUnsure(unsure),assumed:practiceAssumed(unsure)};
  if(a.kind==="reveal"){
    // The reveal shows what is on offer; the item changes when one is picked (practicePick). The omen is used up now.
    const shown=practiceOffers(C,st,R), reveal={offers:shown.offers,again:!!a.echoes,basis:shown.basis,looks:1,echoes:!!a.echoes};
    const now={at:R.at,omens:left,spent,reveal,tally:plan?practiceTally(C,plan,P,{st,a,reveal}):P.tally};
    return {P:practiceNext(P,now,Object.assign(line,{text:"Three mods are on offer."})),did:Object.assign(base,{parts:[],offers:practiceOffered(C,st,reveal),text:"Three mods are on offer. Pick one.",weighed:practiceWeighed(plan,now.tally,P.tally)})};
  }
  const parts=[]; let item=st, note="";
  // One result of the rules, drawn as a trial of the plan draws it, and the item after it. A result that is no item is a fault of the engine: say so loudly.
  const draw=step=>{ const r=craftDraw(C,item,step,R); if(r.refusal) return r.refusal; let next=craftResultState(item,r);
    if(r.added) next=Object.assign({},next,{mods:next.mods.map(m=>m===r.added?practiceValued(m,R):m)}); if(r.again) next=Object.assign({},next,{mods:next.mods.map(m=>practiceValued(m,R))});
    if(simStateError(next,itemCap(C,next))) throw new Error("practice: a step gave an item that cannot exist");
    parts.push({kind:step.kind,ledger:Object.assign({},step.ledger),...(step.want!=null?{want:step.want}:{}),removed:r.removed||null,added:r.added?next.mods[next.mods.length-1]:null,fractured:r.fractured?r.fractured.id:null,...(r.socketed?{socketed:r.socketed}:{}),...(r.cleared?{cleared:true}:{}),...(r.reset?{reset:true}:{}),...(r.again?{again:true}:{}),before:item,state:next});
    item=next; return null; };
  const first=draw(a); if(first) return practiceRefused(P,first,C,st,a);
  // What the orb still owes follows at once (an Orb of Alchemy: three more; Omen of Greater Exaltation: one more), and one Reforge turns
  // every mark, one after the other, as the rules take them. Where nothing can come for one, it stops there and says so.
  while(item.pending>0){ const stuck=draw({kind:"roll",ledger:{}}); if(stuck){ item=Object.assign({},item); delete item.pending; delete item.owed; note=" Nothing was left that could roll for the last mod, so it didn't come."; break; } }
  if(a.kind==="reforge") while(item.mods.some(m=>m.mark)){ const stuck=draw(a); if(stuck){ note=" Nothing could come of the last mark, so it is still on the item. Nobody knows what the game does then."; break; } }
  const did=Object.assign(base,{parts,text:practiceTold(C,st,item,parts)+note},practiceChange(st,item,parts));
  const now={at:R.at,item,omens:left,spent,tally:plan?practiceTally(C,plan,P,{st,a,item}):P.tally};
  return {P:practiceNext(P,now,Object.assign(line,{text:did.text})),did:Object.assign(did,{weighed:practiceWeighed(plan,now.tally,P.tally)})};
}
// With a plan: what this step cost against the plan's own step (choice) and how its result turned out against the step's average (luck), with a sentence
// for the player: {known: true, choice, luck, own: it was the plan's own step, text}; {known: false, text} where that can't be told (practiceTally: never a
// number then); null without a plan. was: the tally before the step.
function practiceWeighed(plan,tally,was){
  if(!plan || !tally) return null; const last=tally.last, own=!!last && tally.own===(was?was.own:0);
  if(plan.R.lost){ const {same,ruin,was:before}=tally.step||{}; return same?{known:true,own:true,text:"That was the plan's own step."}:ruin!=null?{known:true,own:false,ruin,was:before,text:`That wasn't the plan's own step. With it your item had a ${pvChance(ruin)} chance to end up ruined, and with the plan's own step ${pvChance(before)}.`}:{known:false,text:"That wasn't the plan's own step."}; }
  if(!last) return {known:false,text:"The plan can't weigh this step: the item is one it has no step for, or part of the step has no price."};
  const small=Math.abs(last.choice)<0.005*Math.max(1,tally.start||0);
  return {known:true,choice:last.choice,luck:last.luck,own,text:own?"That was the plan's own step.":small?"That costs about as much as the plan's own step, on average.":`That costs ${costDisp(Math.abs(last.choice))} ${last.choice<0?"less":"more"} than the plan's own step, on average.`};
}
// What a step did, for the page: the places (in the item before) of what went and of what was locked, and the places (in the item after) of what came.
function practiceChange(before,after,parts){
  const gone=parts.filter(p=>p.removed).map(p=>before.mods.findIndex(m=>m===p.removed||m.id===p.removed.id)).filter(k=>k>=0), came=parts.filter(p=>p.added).map(p=>after.mods.findIndex(m=>m===p.added||m.id===p.added.id)).filter(k=>k>=0);
  return {removed:[...new Set(gone)],added:[...new Set(came)],fractured:parts.filter(p=>p.fractured).map(p=>after.mods.findIndex(m=>m.id===p.fractured)).filter(k=>k>=0)};
}
// The same in a sentence.
function practiceTold(C,before,after,parts){
  if(parts.some(p=>p.reset)) return "You have a fresh Normal base.";
  if(parts.some(p=>p.again)) return "You have another item like the one you started with.";
  const said=[], text=m=>`“${practiceModText(m)}”`, last=parts[parts.length-1];
  for(const p of parts){
    if(p.socketed) said.push(`${AUGMENT_RUNES[p.socketed]} is in the item now.`);
    if(p.kind==="quality") said.push(`The item has ${p.state.quality.pct}% quality now.`);
    if(p.kind==="flux" && p.removed && p.added){ said.push(`${text(p.removed)} became ${text(p.added)}.`); continue; }
    if(p.kind==="mark" && p.removed){ said.push(`${p.added.name} is on the item in place of ${text(p.removed)}.`); continue; }
    if(p.kind==="reforge" && p.added){ said.push(`A mark turned into ${text(p.added)}, fractured.`); continue; }
    if(p.removed && !p.removed.mark) said.push(`${text(p.removed)} is gone.`);
    if(p.added) said.push(p.added.unrevealed?"The item has an unrevealed desecrated mod now.":`${text(p.added)} was added.`);
    if(p.fractured) said.push(`${text(p.state.mods.find(m=>m.id===p.fractured))} is fractured now: it stays for good.`);
  }
  return (said.join(" ")||"Nothing changed.")+(last && last.state.rarity!==before.rarity && !parts.some(p=>p.reset||p.again)?` The item is ${practiceBig(last.state.rarity)} now.`:"");
}
// A modifier of a practice item as one line of text.
// (template: the modifier's own text with # for its values, for the quality: practiceText.)
function practiceModText(m,percent,template){ return m.mark?m.name:m.unrevealed?`Unrevealed desecrated ${m.type}`:m.unknown&&!m.vals?(m.id===DES_OTHER?"A desecrated mod":m.name):practiceText(m.name,m.vals,percent,template); }

// ---------- the reveal ----------
// What the Well of Souls offers is not published. The planner's own rule says one thing of it: how often a wanted modifier is among the
// offers (craftSpec, "reveal": the chance that was typed, or its share for one that rolls less often than the easiest; never where its
// side, its lord, its level or a modifier of its group on the item rule it out). Practice shows the three offers, as the game does, and
// lets the player pick. So it needs more than "wanted or not", and this is what it takes:
//   1. Each wanted modifier that the planner counts on is among the offers exactly as often as the planner says: its chance is read from
//      craftOutcomes for the reveal that goes for it. Without a typed chance the planner counts on none; practice then takes what the
//      planner shows beside the field, the chance if a reveal drew its three offers like ordinary rolls (boneYardstick), and for a wanted
//      modifier that only bones give, the chance that the draw below would give it.
//      Several of them are drawn together so that each has its own chance exactly (one draw on a line that holds them end to end; where
//      their chances add up to less than one, no two are offered at once). Three are offered, so the chances of those that can come add up to
//      three at most: the planner cuts them where they would not (revealChances), and what practice says and draws is the planner's.
//   2. The other places are filled by weight, without putting one back, from everything else the bone could give on that side: the
//      modifiers that only desecration gives and the ordinary ones that roll here, each at a tier by its weights, from the level of an Ancient bone
//      on. Where a lich omen named a lord, one place goes to a modifier of that lord first: the omen "guarantees" one. A modifier that only
//      desecration gives has no known weight: it counts like an average ordinary modifier of the side. None of a kind that is on the item, and
//      none that the craft wants: so "wanted or not" is settled by 1 alone, and the planner's chance holds. (With a lich omen the planner counts
//      on a wanted modifier of that lord only; so does 1.)
// With Omen of Abyssal Echoes the player may look a second time: a new draw of the same kind, as the planner takes it ("a second set of
// three is as likely to hold the modifier as the first").
// Gives {offers: the modifiers as they would be on the item, basis: "typed" or "weights"}. Without R nothing is drawn: {hoped: the wanted modifiers
// that one look can offer, each with its chance ([{p, mod}]), basis}.
function practiceOffers(C,st,R){
  const hidden=st.mods.find(m=>m.unrevealed), side=hidden.type, rest={rarity:st.rarity,mods:st.mods.filter(m=>m!==hidden)}, cap=itemCap(C,st), least=hidden.minLvl||0, fits=m=>legalAdd(rest,m,cap);
  const wanted=(C.targets||[]).concat(C.desTargets||[],(C.des||[]).map(d=>d.state||d)), isWanted=x=>wanted.some(t=>t.id===x.id), typed=C.desChance!=null;
  // What the bone could give: [raw modifier, its tiers that can come], and each with its weight.
  const ordinary=C.base.mods.filter(x=>x.type===side && !x.des && !x.essOnly && !x.blood && !x.tree).map(x=>[x,eligibleTiers(x,least,C.itemLvl).filter(({t})=>t.weight>0)]).filter(e=>e[1].length);
  const weight=tiers=>tiers.reduce((n,{t})=>n+t.weight,0), average=ordinary.length?ordinary.reduce((n,e)=>n+weight(e[1]),0)/ordinary.length:1;
  const only=C.base.mods.filter(x=>x.type===side && x.des).map(x=>[x,x.tiers.map((t,i)=>({t,i})).filter(({t})=>t.ilvl>=least && t.ilvl<=C.itemLvl)]).filter(e=>e[1].length);
  const pool=ordinary.map(([x,tiers])=>({x,tiers,w:weight(tiers)})).concat(only.map(([x,tiers])=>({x,tiers,w:average,lord:x.faction||null})));
  const as=(x,ti)=>sMod(x,ti,x.des?undefined:{des:true});
  // 1. The wanted ones, each with its chance (hoped: with a typed chance the planner's own, {p, mod}; else {p, x, good: the tiers that are good enough}).
  const hoped=()=>{ const out=[];
    if(typed){ const cands=boneCandidates(C); for(const t of cands){ const a=Object.assign({kind:"reveal",echoes:false,ledger:{}},cands.length>1?{want:t.id}:{}); if(t.type!==side || craftRefusal(C,st,a)) continue;
      const hit=craftOutcomes(C,st,a).find(o=>o.added && !o.added.unknown); if(hit && hit.p>0) out.push({p:hit.p,mod:hit.added}); } }
    else for(const e of pool){ if(!isWanted(e.x)) continue; const t=wanted.find(t=>t.id===e.x.id), good=e.tiers.filter(({i})=>i<=simTier(t)); if(!good.length || t.type!==side || t.crafted || t.fractured || t.source || hidden.lord && e.lord!==hidden.lord || !fits(as(e.x,good[0].i))) continue;      // (with a lich omen: one of its lord only, as the planner has it)
      // (At the wanted tier or a better one, by the weights, as the yardstick counts it. The chance for one that only bones give: that of three draws by weight from the pool.)
      const y=e.x.des?null:boneYardstick(C,t,least), p=y?y.chance:practiceAmong(pool.map(o=>o.w),pool.indexOf(e))*good.length/e.tiers.length; if(p>0) out.push({p:Math.min(1,p),x:e.x,good}); }
    return out; };
  // Three are offered, so these chances add up to three at most. The planner's own do (with a typed chance: craft-engine.js, revealChances). Practice's own, without one, are cut the
  // same way where they do not. So what is said of a reveal before it (practiceOdds) is what the draw then goes by. (Before, the cut was made in the draw alone: four wanted mods
  // at a typed 100% were each said to be certain, and each was offered in three reveals of four.)
  const all=hoped(), total=all.reduce((n,h)=>n+h.p,0); if(total>REVEAL_OFFERS) for(const h of all) h.p=h.p*REVEAL_OFFERS/total;
  else if(!typed && hidden.lord && total>0 && total<1 && wanted.some(t=>t.type===side && t.faction===hidden.lord && lordAlone(C,t) && all.some(h=>(h.mod||h.x).id===t.id))) for(const h of all) h.p/=total;      // (the omen's word, as in revealChances)
  if(!R) return {hoped:all.map(h=>({p:h.p,mod:h.mod||as(h.x,h.good[h.good.length-1].i)})),basis:typed?"typed":"weights"};      // (only the chances are asked for)
  const sure=all.map(h=>({p:h.p,mod:h.mod||as(h.x,practiceByWeight(h.good,g=>h.x.des?1:g.t.weight,R).i)})), offers=[];
  // (One draw on a line that holds them end to end: each is among the offers with its own chance exactly, three of them at most, and one with a chance of 1 every time.)
  if(sure.length){ for(let k=sure.length-1;k>0;k--){ const j=Math.floor(R()*(k+1)); [sure[k],sure[j]]=[sure[j],sure[k]]; } let from=0; const u=R(); for(const s of sure){ const to=from+s.p; if(Math.floor(to-u)>Math.floor(from-u) && offers.length<REVEAL_OFFERS) offers.push(s.mod); from=to; } }
  // 2. The other places.
  const left=pool.filter(e=>!isWanted(e.x)).map(e=>Object.assign({},e,{tiers:e.tiers.filter(({i})=>fits(as(e.x,i)))})).filter(e=>e.tiers.length);
  const take=list=>{ const e=practiceByWeight(list,o=>o.w,R); left.splice(left.indexOf(e),1); offers.push(as(e.x,practiceByWeight(e.tiers,g=>e.x.des?1:g.t.weight,R).i)); };
  if(hidden.lord && !offers.some(m=>m.faction===hidden.lord) && offers.length<3){ const own=left.filter(e=>e.lord===hidden.lord); if(own.length) take(own); else { const h=all.filter(h=>(h.mod||h.x).faction===hidden.lord)[0]; if(h) offers.push(h.mod||as(h.x,h.good[0].i)); } }      // (only a wanted one of that lord is left: the omen's word holds)
  while(offers.length<3 && left.length) take(left);
  // (Nothing at all that could come: the engine's own stand-in, so that the reveal always has an end.)
  if(!offers.length) offers.push(desOther(side));
  for(let k=offers.length-1;k>0;k--){ const j=Math.floor(R()*(k+1)); [offers[k],offers[j]]=[offers[j],offers[k]]; }
  return {offers,basis:typed?"typed":"weights"};
}
// One of a list, by weight.
function practiceByWeight(list,weight,R){ let total=0; for(const x of list) total+=weight(x); let r=R()*total; for(const x of list){ r-=weight(x); if(r<0) return x; } return list[list.length-1]; }
// The chance that entry k is among three drawn one after the other by weight, without putting one back (as boneYardstick counts it).
function practiceAmong(w,k){
  const W=w.reduce((n,x)=>n+x,0), mine=w[k]; if(!(mine>0)) return 0; let among=mine/W;
  for(let a=0;a<w.length;a++){ if(a===k || !(w[a]>0)) continue; const p1=w[a]/W, W1=W-w[a]; among+=p1*mine/W1; for(let b=0;b<w.length;b++) if(b!==a && b!==k && w[b]>0) among+=p1*(w[b]/W1)*mine/(W1-w[b]); }
  return Math.min(1,among);
}
// The offers of an open reveal, for the page: [{text, tier, wanted, desecrated}].
function practiceOffered(C,st,reveal){ return reveal.offers.map(m=>practiceLine(C,m)); }
// The player's choice at an open reveal. ask: {pick: the place of the offer} or {again: true} (the second look that Omen of Abyssal Echoes gives).
function practicePick(C,P,ask,plan){
  const open=P.reveal, st=P.item; if(!open) return practiceRefused(P,"no_reveal_open");
  const R=practiceRandom(P.at), basis=[open.basis==="typed"?"reveal_typed":"reveal_weights"], unsure=practiceUnsure(basis), assumed=practiceAssumed(basis);
  if(ask.again){
    if(!open.again) return practiceRefused(P,"no_second_look");
    const shown=practiceOffers(C,st,R), reveal=Object.assign({},open,{offers:shown.offers,again:false,looks:open.looks+1}), text="Three new mods are on offer. Pick one.";
    const now={at:R.at,reveal,tally:plan?practiceTally(C,plan,P,{st,again:true,reveal}):P.tally};
    return {P:practiceNext(P,now,{name:"Look again",omens:[],cost:0,text}),did:{name:"Look again",omens:[],ledger:{},cost:0,unpriced:[],kind:"reveal",parts:[],offers:practiceOffered(C,st,reveal),unsure,assumed,text,weighed:practiceWeighed(plan,now.tally,P.tally)}};
  }
  const offer=open.offers[ask.pick], hidden=st.mods.find(m=>m.unrevealed); if(!offer || !hidden) return practiceRefused(P,"no_such_offer");
  // The item after the pick, by the engine's own result of a reveal: the unrevealed modifier goes, the chosen one comes.
  const added=practiceValued(offer,R), result={rarity:st.rarity,removed:hidden,added,fractured:null}, item=craftResultState(st,result);
  if(simStateError(item,itemCap(C,item))) throw new Error("practice: a reveal gave an item that cannot exist");
  const parts=[{kind:"reveal",ledger:open.echoes?{"omen:ab_echoes":1}:{},removed:hidden,added,fractured:null,before:st,state:item}], text=`You took “${practiceModText(added)}”.`;
  const now={at:R.at,item,reveal:null,tally:plan?practiceTally(C,plan,P,{st,picked:ask.pick,item}):P.tally};
  return {P:practiceNext(P,now,{name:"Pick",omens:[],cost:0,text}),did:Object.assign({name:"Pick",omens:[],ledger:{},cost:0,unpriced:[],kind:"reveal",parts,unsure,assumed,text,weighed:practiceWeighed(plan,now.tally,P.tally)},practiceChange(st,item,parts))};
}

// What a step can do to the item, with the chances of this very item (craftOutcomes): for those who want to see the odds before they click.
// ask: as practiceDo takes it. {adds: [{name, chance}], removes: [{mod, chance}], locks: [{mod, chance}]} or {refused} or null.
//   adds      for each mod the craft wants that the step can bring: the chance that it does, at the wanted tier or a better one
//   removes   for each mod of the item (its place) that the step can take off: the chance that it is that one
//   locks     the same for a Fracturing Orb
// null for a step that adds several modifiers at once (an Orb of Alchemy, Omen of Greater Exaltation, a Reforge of several marks): its results are
// too many to list. For a reveal: the chance that one look offers each wanted mod.
function practiceOdds(C,P,ask){
  const t=practiceTools(C).tools.get(ask.tool), st=P.item; if(!t || P.reveal) return practiceRefused(P,t?"reveal_open":"no_such_tool");
  const a=practiceWay(C,st,t,ask.omens?ask.omens.map(o=>o.startsWith("omen:")?o:"omen:"+o):P.omens,ask.mod); if(!a) return practiceRefused(P,"omens_apart");
  const code=a.kind==="mark"&&a.modId==null?"mark_needs_a_modifier":practiceRefusal(C,st,a); if(code) return practiceRefused(P,code,C,st,a);
  if(a.kind==="reveal") return {adds:practiceOffers(C,st,null).hoped.map(h=>({name:h.mod.name,chance:a.echoes?1-(1-h.p)*(1-h.p):h.p})),removes:[],locks:[]};
  if(a.kind==="alch" || a.kind==="exalt" && a.two || a.kind==="reforge" && st.mods.filter(m=>m.mark).length>1) return null;
  const wanted=(C.targets||[]).concat(C.desTargets||[]), adds=wanted.map(()=>0), removes=st.mods.map(()=>0), locks=st.mods.map(()=>0);
  for(const o of craftOutcomes(C,st,a)){ if(o.removed) removes[st.mods.indexOf(o.removed)]+=o.p; if(o.fractured) locks[st.mods.indexOf(o.fractured)]+=o.p; if(o.added) wanted.forEach((w,k)=>{ if(simSatisfies(o.added,w)) adds[k]+=o.p; }); }
  const list=(chances,what)=>chances.map((chance,k)=>({[what]:k,chance})).filter(x=>x.chance>0);
  return {adds:wanted.map((w,k)=>({name:w.name,chance:adds[k]})).filter(x=>x.chance>0),removes:list(removes,"mod"),locks:list(locks,"mod")};
}

// ---------- what the page shows ----------
// One modifier: {side, text, tier ("T1", or "" where it has none), level, fractured, crafted, desecrated, mark, unrevealed, wanted}.
function practiceLine(C,m,quality){
  const raw=m.mark||m.unrevealed||m.unknown?null:C.base.mods.find(x=>x.id===m.id && x.type===m.type), tier=raw&&raw.tiers[m.ti], acts=quality&&raw&&(raw.tags||[]).includes(quality.tag)?quality.pct:0;
  const wanted=!m.mark && !m.unrevealed && (C.targets||[]).concat(C.desTargets||[],(C.des||[]).map(d=>d.state||d)).some(t=>simSatisfies(m,t) || typeof t.minValue==="number" && !t.des && m.vals && m.vals.length===1 && withQuality(m.vals[0],acts)>=t.minValue && simSatisfies(Object.assign({},m,{ti:simTier(t)}),t));      // (a roll that has the number counts in a lower tier too, solverRolled)
  return {side:m.type,text:practiceModText(m,acts,raw&&raw.name),tier:tier&&raw.tiers.length>1?tier.t:"",range:tier?tier.val:"",tiers:raw?raw.tiers.length:0,level:raw?modLevel(C,m):null,fractured:!!m.fractured,crafted:!!m.crafted,desecrated:!!m.des,mark:m.mark||null,unrevealed:!!m.unrevealed,wanted,...(acts?{quality:acts}:{})};
}
// What was spent: {cost, unpriced, counts: [{name, count, price, cost}]}, the dearest first. unpriced: what has no price and is not in the cost.
function practiceSpent(C,P){
  const counts=Object.keys(P.spent).map(k=>{ const price=practicePrice(C,k); return {name:solverToolName(k),count:P.spent[k],price,cost:price==null?null:price*P.spent[k]}; }).sort((a,b)=>(b.cost||0)-(a.cost||0) || a.name.localeCompare(b.name));
  return {cost:counts.reduce((n,c)=>n+(c.cost||0),0),unpriced:counts.filter(c=>c.price==null).map(c=>c.name),counts};
}
// The model of the craft's goal, to tell when the item is finished: the plan's own where there is one, else one made for the craft (once).
const PRACTICE_GOALS=new WeakMap();
function practiceModel(C,plan){ if(plan) return plan.M; let M=PRACTICE_GOALS.get(C); if(!M) PRACTICE_GOALS.set(C,M=solverModel(C)); return M; }
// Is the item what the craft is after? null for a craft without a goal (practice on a bare base).
// (A craft that wants a desecrated mod and has no chance for the reveal: its plan stops before the bone, on an item with a slot left for that mod. Practice
// goes on where the player does: the item is finished as well once that mod is on it and everything else is as the plan leaves it.)
function practiceFinished(C,st,plan){
  if(!(C.targets||[]).length && !(C.desTargets||[]).length && !(C.des||[]).length) return null;
  const M=practiceModel(C,plan), done=item=>{ const s=solverPosition(M,Object.assign({},item,{mods:item.mods.map(m=>solverRolled(M,m,m.vals))})); return s!==SOLVER_DEAD && (solverDone(M,s) || solverRolledDone(M,item,item.mods.map(m=>m.vals))); }; if(done(st)) return true;
  if(plan && plan.C.whole && !M.reserve && planWhole(plan.kept,practiceAsked(st))) return true;
  const want=M.reserve?craftDesToAdd(C):null, on=want?st.mods.find(m=>simSatisfies(m,want)):null;
  return !!on && !solverLacksQuality(M,st) && done(Object.assign({},st,{mods:st.mods.filter(m=>m!==on)}));
}
// A plan that stops before the bone, on an item that has everything but the quality that one of its mods needs for its number: {tool, percent}, the catalysts that are left. (They are the last step, so they come after the bone.)
function practiceCatalysts(C,st,plan){
  if(!plan || !plan.conditional || !plan.M.quality || !solverLacksQuality(plan.M,st)) return null; const on=practiceBoned(C,st); if(!on) return null;
  const s=solverPosition(plan.M,Object.assign({},st,{mods:st.mods.filter(m=>m!==on).map(m=>solverRolled(plan.M,m,m.vals))})); return s!==SOLVER_DEAD && solverDone(plan.M,s)?{tool:CATALYSTS[plan.M.quality.tag],percent:plan.M.quality.percent}:null;
}
// The desecrated mod that the craft wants and has no chance for, where it is on the item: the plan stops before the bone, and was made for an item without it.
function practiceBoned(C,st){ const want=C.desChance==null?craftDesToAdd(C):null; return want?st.mods.find(m=>!m.unrevealed && simSatisfies(m,want))||null:null; }
// (holds: how many prefixes and suffixes the item can have as a Rare one.)
// A plan that stops before the bone (no reveal chance was typed) has done its part, and the wanted desecrated mod is not on the item yet: no more steps, and not a finished item.
// (Before, that was "finished", with the cost of the part called the whole craft's.)
function practiceStopped(C,st,plan){ return !!(plan && plan.conditional) && !st.mods.some(m=>m.des && !m.unrevealed) && practiceFinished(C,st,plan)===true; }
// With one item only (C.oneBase): is it ruined? Then nothing can finish it any more, or the riskier plan gives it up here (planStepFor). {dead: nothing can finish it}, or null. No other item is ever bought for it.
function practiceRuined(C,plan,P){
  if(!C.oneBase || !plan || P.reveal || practiceFinished(C,P.item,plan)) return null; const a=planStepFor(plan.kept,practiceAsked(P.item)); return a.ruined?{dead:!!a.dead}:null;
}
// What a step can do to the one item there is, before it is done: null where it can't ruin it, else {now, later, open: planRisk's, for this very item, name, text: that in a sentence, locks, removes: what the step can lock or take off, each with its chance}.
// ask: as practiceDo takes it. (A reveal shows three mods and changes nothing. Which one is taken can.)
function practiceRisk(C,plan,P,ask){
  if(!C.oneBase || !plan || ask.again || !P.reveal!==(ask.pick==null) || practiceRuined(C,plan,P)) return null; const st=P.item, {R}=plan, said=(risk,kind,name,more)=>!risk?null:Object.assign({},risk,{name,text:pvRisk({kind,items:[{risk}]}),locks:[],removes:[]},more);
  if(P.reveal){
    const hidden=st.mods.find(m=>m.unrevealed), at=m=>practiceLook(plan,craftResultState(st,{rarity:st.rarity,removed:hidden,added:m,fractured:null}),true), lost=m=>{ const x=at(m); return !!x.ruined || x.s===SOLVER_DEAD; }, m=P.reveal.offers[ask.pick]; if(!m || !lost(m) || !P.reveal.offers.some(o=>!lost(o))) return null;
    const {s}=at(m), luck=s!==SOLVER_DEAD && !!R.hope && R.hope[R.index.of(s)]===1; return said({now:1,later:0,open:0,...(luck?{luck}:{})},"reveal",practiceModText(m),{text:`With this mod ${luck?"the plan gives your item up: nothing is sure to finish it then":"your item is ruined for good"}. Another one on offer leaves a way on.`}); }
  const t=practiceTools(C).tools.get(ask.tool), a=t&&practiceWay(C,st,t,ask.omens?ask.omens.map(o=>o.startsWith("omen:")?o:"omen:"+o):P.omens,ask.mod); if(!a || a.kind==="reveal" || a.kind==="mark" && a.modId==null || practiceRefusal(C,st,a)) return null;
  const risk=planRisk(R,st,a); if(!risk) return null; const odds=practiceOdds(C,P,ask), list=x=>(odds&&!odds.refused&&odds[x]||[]).map(r=>({text:practiceModText(st.mods[r.mod],0),chance:r.chance})).sort((x,y)=>y.chance-x.chance); return said(risk,a.kind,practiceToolName(t),{locks:list("locks"),removes:list("removes")});
}
// The session for the page: the item with its lines, what is switched on, what was spent, and whether the item is finished.
function practiceView(C,P,plan){
  const st=P.item, quality=st.quality&&st.quality.pct>0?st.quality:null, stopped=!P.reveal && practiceStopped(C,st,plan), finished=P.reveal||stopped?false:practiceFinished(C,st,plan), ruined=!!practiceRuined(C,plan,P);
  return {base:C.base.name,baseType:C.baseType||null,itemLevel:C.itemLvl,rarity:st.rarity,holds:(({prefix,suffix})=>({prefix,suffix}))(craftLimits(itemCap(C,st),"rare")),mods:st.mods.map(m=>practiceLine(C,m,quality)),runes:(st.runes||[]).map(r=>AUGMENT_RUNES[r]),
    quality:quality?{kind:quality.tag,percent:quality.pct}:null,omens:P.omens.map(o=>keyName(o).name),reveal:P.reveal?{offers:practiceOffered(C,st,P.reveal),again:P.reveal.again}:null,
    spent:practiceSpent(C,P),steps:P.steps,undone:P.undone,canUndo:P.past.length>0,finished,stopped,...(ruined?{ruined}:{}),seed:P.seed,log:P.log};
}
// Everything that can be done to the item now. omens: [{key, name, on, price, off: the omens that go off when this one comes on}].
// tools: [{id, name, group, kind, omens: the names of the switched-on omens it would use up, takes: the names of every omen that goes with it, price, unpriced, can, why (when it can't), unsure,
// count (catalysts), mods (a mark: for each modifier of the item {mod, can, why})}]. While a reveal is open: its offers, and nothing else.
function practiceActions(C,P){
  const {tools,omens,apart}=practiceTools(C), st=P.item, name=o=>keyName(o).name;
  const list=[]; for(const t of tools.values()){
    const a=practiceWay(C,st,t,P.omens), row={id:t.id,name:practiceToolName(t),group:t.group,kind:t.kind,does:practiceUse(C,t),omens:a?practiceOmenKeys(a.ledger).map(name):[],takes:t.omens.map(name)};
    if(!a){ list.push(Object.assign(row,{price:null,unpriced:[],can:false,why:PRACTICE_WHY.omens_apart})); continue; }
    const {cost,unpriced}=practiceCost(C,a.ledger); Object.assign(row,{price:cost,unpriced});
    if(P.reveal){ list.push(Object.assign(row,{can:false,why:PRACTICE_WHY.reveal_open})); continue; }
    if(a.kind==="quality") row.count=a.ledger["cat:"+a.tool];
    if(a.kind==="mark"){
      row.mods=st.mods.map((m,k)=>{ const way=practiceWay(C,st,t,P.omens,k), code=practiceRefusal(C,st,way); return code?{mod:k,can:false,why:practiceWhy(code,C,st,way)}:{mod:k,can:true}; });
      const ok=row.mods.some(m=>m.can), code=ok?null:st.mods.length?practiceRefusal(C,st,practiceWay(C,st,t,P.omens,0)):"mark_needs_a_modifier";
      list.push(Object.assign(row,ok?{can:true,unsure:practiceUnsure(practiceOpen(C,st,practiceWay(C,st,t,P.omens,row.mods.find(m=>m.can).mod)))}:{can:false,why:st.mods.length?row.mods[0].why:practiceWhy(code,C,st,a)})); continue;
    }
    const code=practiceRefusal(C,st,a);
    list.push(Object.assign(row,code?{can:false,why:practiceWhy(code,C,st,a)}:{can:true,unsure:practiceUnsure(practiceOpen(C,st,a))}));
  }
  // (works: with this omen on, and the ones off that it switches off, some tool can be used that would use it up.)
  const works=o=>{ if(P.reveal) return false; const on=P.omens.includes(o)?P.omens:practiceOmen(C,P,o,true).P.omens; return [...tools.values()].some(t=>{ if(!t.omens.includes(o)) return false; const a=practiceWay(C,st,t,on); return !!a && practiceOmenKeys(a.ledger).includes(o) && !practiceRefusal(C,st,a); }); };
  return {omens:omens.map(o=>({key:o,name:name(o),does:PRACTICE_OMENS[o.slice(5)]||"",works:works(o),on:P.omens.includes(o),price:practicePrice(C,o),off:[...apart.get(o)].filter(x=>P.omens.includes(x)).map(name)})),tools:list,
    reveal:P.reveal?{offers:practiceOffered(C,st,P.reveal),again:P.reveal.again}:null};
}

// ---------- what a tool does ----------
// One sentence or two for a tool, in the player's words, whatever the item is. (a: one of its ways, for what it gives and its lowest modifier level.)
function practiceUse(C,t){
  const a=t.ways.get("")||[...t.ways.values()][0], least=n=>n>0?` The new mod's tier is of level ${n} or higher. Mods that have no tier that high can still come, at the best tier your item level allows.`:"", gives=()=>`“${a.output.name}”`;
  switch(a.kind){
    case "transmute": return "Makes a Normal item Magic and adds 1 random mod."+least(a.minLvl);
    case "augment": return "Adds 1 random mod to a Magic item."+least(a.minLvl);
    case "regal": return "Makes a Magic item Rare and adds 1 random mod."+least(a.minLvl);
    case "alch": return "Makes a Normal or Magic item Rare with 4 new random mods. The mods it had are gone.";
    case "exalt": return "Adds 1 random mod to a Rare item."+least(a.minLvl);
    case "chaos": return "Takes 1 random mod off a Rare item and adds a new random one."+least(a.minLvl);
    case "annul": return "Takes 1 random mod off the item.";
    case "fracture": return "Locks 1 random mod of a Rare item for good. The item needs at least 4 mods that can be locked.";
    case "essence_upgrade": return `Makes a Magic item Rare and adds ${gives()}.`;
    case "essence_replace": return a.abyss?"Takes 1 random mod off a Rare item and adds the Mark of the Abyssal Lord. The next bone turns that Mark into a desecrated mod.":`Takes 1 random mod off a Rare item and adds ${gives()}.`;
    case "flux": return `Turns 1 random resistance of another kind on the item into ${practiceBig(a.to)} Resistance.`;
    case "desecrate": { const f=CLIENT_FACTS.bones[a.bone]||{}; return "Puts a hidden desecrated mod on a Rare item. At the Well of Souls you then pick 1 of 3."+least(f.minModLevel)+(f.maxItemLevel?` Only for items up to item level ${f.maxItemLevel}.`:""); }
    case "mark": { const g=MARK_GRADES[a.grade]||{}, upTo=g.maxItemLvl?` For items up to item level ${g.maxItemLvl}${a.grade==="plain"&&C.base.jewel?" (any jewel)":""}.`:"";
      return a.grade===BLOOD?"Goes in place of a suffix you choose. The Reforging Bench turns it into a mod that only this vial can give. An item holds 1 Bloodmark."
        :a.grade==="upgrading"?"Goes in place of a mod you choose. The Reforging Bench brings that mod back one tier better, and locked for good (fractured)."+upTo
        :"Goes in place of a mod you choose. The Reforging Bench turns it into a new random mod that is locked for good (fractured)."+least(g.minLvl)+upTo; }
    case "reforge": return "Turns every mark on the item into its new mod.";
    case "reveal": return "Shows 3 mods for the hidden desecrated one. You pick 1.";
    case "quality": return `Adds quality that makes the item's ${a.tag} mods stronger. Quality of another kind is replaced.`;
    case "socket": return a.rune==="serles"?"Adds a socket and puts this rune in it, for good. The item can then hold 1 more suffix.":"Adds a socket and puts this rune in it, for good. The item can then hold 1 more crafted mod, the kind essences give.";
    case "restart": return "Leaves this item and starts over on a fresh base.";
    case "rebuy": return "Leaves this item and starts over on another one like the first.";
  }
  return "";
}
const PRACTICE_OMENS={sin_exalt:"Your next Exalted Orb adds only a prefix.",dex_exalt:"Your next Exalted Orb adds only a suffix.",sin_coronation:"Your next Regal Orb adds only a prefix.",dex_coronation:"Your next Regal Orb adds only a suffix.",
  greater_exalt:"Your next Exalted Orb adds 2 mods.",sin_annul:"Your next Orb of Annulment takes only a prefix off.",dex_annul:"Your next Orb of Annulment takes only a suffix off.",ab_light:"Your next Orb of Annulment takes only the desecrated mod off.",
  whittle:"Your next Chaos Orb takes the mod with the lowest level off.",sin_erase:"Your next Chaos Orb takes a prefix off. The new mod can be of either side.",dex_erase:"Your next Chaos Orb takes a suffix off. The new mod can be of either side.",
  sin_cryst:"Your next Alloy, or Perfect or Corrupted Essence, takes only a prefix off.",dex_cryst:"Your next Alloy, or Perfect or Corrupted Essence, takes only a suffix off.",ab_echoes:"At your next reveal you can look again once for 3 new mods. Switch it on before you reveal.",
  sin_necro:"Your next bone adds only a prefix.",dex_necro:"Your next bone adds only a suffix.",om_liege:"Your next bone gives a mod of Amanamu.",om_sovereign:"Your next bone gives a mod of Ulaman.",om_blackblood:"Your next bone gives a mod of Kurgal."};
// The long answer to "what does this do", for the item as it is now and with the omens that are switched on. ask: {tool}, or {omen: its key}.
//   {does, why (when it can't be used), omens: [{name, does}] that go with it, tools: names (an omen: what it goes with), unsure: [], count: how many mods can come,
//    removes, locks, adds: [{text, chance}], the likeliest first; sides: {prefix, suffix}, the chances that the new mod is one; many: more than one mod comes, so there is no list; rough}
// (rough: nobody has published how often each mod rolls on this base, so every tier counts the same. The chances are those that the step itself is rolled with: craftOutcomes.)
function practiceExplain(C,P,ask){
  const {tools}=practiceTools(C), st=P.item, words=o=>({name:keyName(o).name,does:PRACTICE_OMENS[o.slice(5)]||""});
  if(ask.omen) return {does:words(ask.omen).does,tools:[...tools.values()].filter(t=>t.omens.includes(ask.omen)).map(practiceToolName)};
  const t=tools.get(ask.tool); if(!t) return null;
  const out={does:practiceUse(C,t),omens:t.omens.map(words)}, a=practiceWay(C,st,t,P.omens);
  if(!a) return Object.assign(out,{why:PRACTICE_WHY.omens_apart});
  if(P.reveal) return Object.assign(out,{why:PRACTICE_WHY.reveal_open});
  if(a.kind==="mark") return out;
  const code=practiceRefusal(C,st,a); if(code) return Object.assign(out,{why:practiceWhy(code,C,st,a)});
  out.unsure=practiceUnsure(practiceOpen(C,st,a)); if(["reveal","restart","rebuy","quality","socket"].includes(a.kind)) return out;
  if(a.kind==="alch" || a.kind==="exalt" && a.two || a.kind==="reforge" && st.mods.filter(m=>m.mark).length>1) return Object.assign(out,{many:true});
  // (Each mod of the item is a row of its own, and so is each mod that can come: where two say the same, their side is said with them.)
  const removes=new Map(), locks=new Map(), adds=new Map(), sides={prefix:0,suffix:0}, sum=(map,k,m,text,p)=>map.set(k,{text,side:m.type,chance:(map.has(k)?map.get(k).chance:0)+p});
  for(const o of craftOutcomes(C,st,a)){
    if(o.removed) sum(removes,st.mods.indexOf(o.removed),o.removed,practiceModText(o.removed,0),o.p); if(o.fractured) sum(locks,st.mods.indexOf(o.fractured),o.fractured,practiceModText(o.fractured,0),o.p);
    if(o.added){ sides[o.added.type]+=o.p; const raw=o.added.unrevealed||o.added.mark?null:C.base.mods.find(m=>m.id===o.added.id && m.type===o.added.type); const text=raw&&a.kind!=="essence_upgrade"&&a.kind!=="essence_replace"&&a.kind!=="flux"&&!o.added.fractured?raw.name:practiceModText(o.added,0); sum(adds,o.added.type+" "+text,o.added,text,o.p); }
  }
  const list=map=>{ const rows=[...map.values()]; return rows.map(r=>({text:rows.some(x=>x!==r&&x.text===r.text)?`${r.text} (${r.side})`:r.text,chance:r.chance})).sort((x,y)=>y.chance-x.chance); }, all=list(adds);
  return Object.assign(out,{removes:list(removes),locks:list(locks),adds:all.slice(0,6),count:all.length,sides,rough:all.length>1&&!weightsKnown(C.base)});
}

// ---------- with a solved plan ----------
// What practice takes of a solved plan: its solution without the steps it does not take (what it does on every item, and what is still to
// pay there), and what "the next step for a pasted item" keeps of it (planKeep, plan-view.js). Made where the plan is: on the page or in
// its worker, while the plan still has its solution. more: what the plan gives out over its own calculation (planKeep).
function practicePlan(plan,kept){
  const R=solverSlim(plan.solution);
  // (risk: a riskier plan for one item, craft-solver.js solverRiskWork. What is still to pay by it is for the one item, whether it ends finished or ruined. conditional: the plan stops before the bone, because no chance was typed for the reveal. simple: it is not the cheapest one, but one that costs a little more and is less work, craft-solver.js solverSimpleWork.)
  return {R,C:R.C,M:R.M,kept:kept||planKeep(Object.assign({},plan,{solution:R})),more:plan.expected/plan.calculated,expected:plan.expected,risk:plan.risk||null,goal:plan.goal||null,conditional:!!plan.conditional,simple:solverDearer(plan),made:{}};
}
// What the plan makes of an item, as planStepFor does it (plan-view.js, planStepOf; a test holds the two against each other), without
// the words: {s: the item as the plan sees it, i: its place in the plan, step: the plan's step there, toGo: what is still to pay on
// average, done} or {outside: why the plan has no step for it}. value: by which of two items the better one is told. That is what is still to pay, but for a riskier plan: there a ruined item (ruined) costs nothing more and is the worst there is.
// A revealed desecrated modifier that the plan did not ask for is one
// that nobody named to it. sure: the item is one that the rules gave, so it need not be checked.
function practiceLook(plan,st,sure){
  const {M,R,C,more}=plan;
  // (Quality on an item: it is finished with the craft's own catalysts on it; any other the plan takes without its quality, as planStepFor does.)
  if(st.quality){ const s=solverPosition(M,st); if(s!==SOLVER_DEAD && solverDone(M,s)) return {s,done:true,toGo:0,value:0,i:null}; st=Object.assign({},st); delete st.quality; }
  const odd=M.des?st.mods.filter(m=>m.des && !m.unrevealed && !M.T.some(t=>t.des && t.id===m.id)):[];
  const stand=odd.length?Object.assign({},st,{mods:st.mods.map(m=>odd.includes(m)?desOther(m.type):m)}):st;
  if(!sure && simStateError(stand,itemCap(C,stand))) return {outside:"illegal"};
  const at=s=>{ const i=R.index.of(s); return i==null||R.done[i]||R.through[i]||!R.choice[i]?null:i; };
  const look=item=>{ const s=solverPosition(M,Object.assign({},item,{mods:item.mods.map(m=>solverRolled(M,m,m.vals))})), dead=s===SOLVER_DEAD, done=!dead&&(solverDone(M,s) || solverRolledDone(M,item,item.mods.map(m=>m.vals))); return {item,s,dead,done,i:dead||done?null:at(s)}; };
  let x=look(st); const exact=!odd.length||x.i!=null||x.done; if(!exact) x=look(stand);
  if(x.done || C.whole && planWhole(plan.kept,practiceAsked(st))) return {s:x.s,done:true,toGo:0,value:0,i:null};
  // (The solver also calls an item dead that has a modifier which the plan never meets. Lost is only one that is dead with everything unwanted taken off that an
  // orb can still take off: for that one the plan has its step, giving the item up.)
  if(x.dead && solverPosition(M,Object.assign({},stand,{mods:stand.mods.filter(m=>m.fractured&&!m.mark||M.T.some(t=>simSatisfies(m,t.flat)))}))===SOLVER_DEAD) x.i=at(x.s);
  if(x.i==null){ const i=R.lost?R.index.of(x.s):null; return i!=null && R.lost[i]?{s:x.s,ruined:true,toGo:0,value:more*R.value[i],i:null}:{s:x.s,outside:"unknown"}; }
  const step=R.menu[R.choice[x.i].m];
  if(step.kind==="mark" && !solverMarkTarget(M,x.item,step.cls)) return {s:x.s,outside:"unknown"};
  if(!exact && !x.dead && step.kind!=="restart" && step.kind!=="rebuy" && !("omen:ab_light" in step.ledger) && odd.some(o=>M.T.some((t,k)=>!t.des && !x.s.t[k] && sharesGroup([o],t)))) return {s:x.s,outside:"blocks"};
  return {s:x.s,i:x.i,step,item:x.item,toGo:more*R.V[x.i],value:more*(R.value||R.V)[x.i],dead:x.dead};
}
// Is this action of practice the plan's own step on the item? (x: practiceLook's answer for the item.)
function practiceSame(plan,x,st,a){
  const step=x&&x.step; if(!step || step.kind!==a.kind) return false; const mine=Object.keys(a.ledger), theirs=Object.keys(step.ledger);
  if(mine.length!==theirs.length || mine.some(k=>a.ledger[k]!==step.ledger[k])) return false;
  if(a.kind==="mark"){ const on=solverMarkTarget(plan.M,x.item,step.cls); return !!on && on.id===a.modId; }
  return a.kind!=="quality" || a.to===step.to;
}
// What is still to pay after an action on an item, on average, by the plan's values, without the action's own price: {worth, basis} or {open: why not}.
// basis "item": the chance of every result is that of this very item (craftOutcomes), and each result is looked up in the plan. basis "plan": an action
// that adds several modifiers (an Orb of Alchemy, Omen of Greater Exaltation, a Reforge of several marks) has too many results to list, so it is
// taken as the plan's own search takes it: one modifier after the other, with the plan's averages (solverOutcomes).
const PRACTICE_OPEN={outside:"After this the item can be one that the plan has no step for.",never:"From here the plan can't be sure to finish.",many:"This has too many results to work out here.",price:"Part of this has no price.",stuck:"The plan's own step can't be used on this very item, so there is nothing to hold this against."};
function practiceWorth(C,plan,st,a){
  const {M,R,more}=plan, marks=st.mods.filter(m=>m.mark).length;
  if(a.kind==="alch" || a.kind==="exalt" && a.two || a.kind==="reforge" && marks>1){
    const x=practiceLook(plan,st), value=u=>{ if(u!==SOLVER_DEAD && solverDone(M,u)) return 0; const i=R.index.of(u); return i==null || !(R.V[i]<Infinity)?null:more*R.V[i]; }; if(!x.s) return {open:"outside"};
    const walk=(s,step)=>{ const outs=solverOutcomes(M,s,step); if(!outs) return null; let sum=0;
      for(const [p,u] of outs){ const v=u!==SOLVER_DEAD && u.pend>0?walk(u,{kind:"roll",ledger:{}}):u!==SOLVER_DEAD && a.kind==="reforge" && solverMarked(u)?walk(u,a):value(u); if(v==null) return null; sum+=p*v; } return sum; };
    const worth=walk(x.s,a); return worth==null?{open:"many"}:{worth,basis:"plan"};
  }
  let worth=0; for(const o of craftOutcomes(C,st,a)){ const x=practiceLook(plan,craftResultState(st,o),true); if(x.toGo==null) return {open:"outside"}; if(!(x.toGo<Infinity)) return {open:"never"}; worth+=o.p*x.toGo; }
  return {worth,basis:"item"};
}
// The reveal as the plan counts it, on an item with an unrevealed modifier: which wanted modifier it goes for (aim: the plan's own where its step here
// is the reveal, else the one that is best to get), q: the chance that one look offers it, hit and miss: what is still to pay with it on the item
// and with one that was not asked for. null where the plan can't say (no chance typed, or an item it has no step for).
function practiceAim(C,plan,st){
  if(C.desChance==null) return null; const hidden=st.mods.find(m=>m.unrevealed), cands=boneCandidates(C), x=practiceLook(plan,st), own=x.step&&x.step.kind==="reveal"?x.step:null;
  const with_=m=>practiceLook(plan,craftResultState(st,{rarity:st.rarity,removed:hidden,added:m,fractured:null}),true), miss=with_(desOther(hidden.type)).value; if(miss==null) return null;
  let best=null; for(const t of cands){ if(own && own.want!=null && own.want!==t.id) continue; const a=Object.assign({kind:"reveal",echoes:false,ledger:{}},cands.length>1?{want:t.id}:{}); if(craftRefusal(C,st,a)) continue;
    const got=craftOutcomes(C,st,a).find(o=>o.added && !o.added.unknown), hit=got?with_(got.added).value:null; if(hit==null) continue;
    const one={id:t.id,name:t.name,q:got.p,hit,miss,mod:got.added}; if(!best || one.q*one.hit+(1-one.q)*miss<best.q*best.hit+(1-best.q)*miss) best=one; }
  return best||{id:null,q:0,hit:miss,miss};
}
// What is still to pay at an open reveal when the best of what is on offer is taken (or the second look, where that is better): {worth, best: the place
// of the offer to take, or "again", each: what is still to pay with each offer (null: the plan has no step for that item), again}.
function practiceOpenWorth(C,plan,st,reveal){
  const hidden=st.mods.find(m=>m.unrevealed), aim=practiceAim(C,plan,st), each=reveal.offers.map(m=>{ const x=practiceLook(plan,craftResultState(st,{rarity:st.rarity,removed:hidden,added:m,fractured:null}),true); return x.value==null?null:x.value; });
  const again=reveal.again && aim?aim.q*aim.hit+(1-aim.q)*aim.miss:null; let best=null, worth=Infinity;
  each.forEach((v,k)=>{ if(v!=null && v<worth){ worth=v; best=k; } }); if(again!=null && again<worth-1e-12){ worth=again; best="again"; }
  return {worth:best==null?null:worth,best,each,again,aim};
}
// What a run's cost is made of, kept as the run goes. Each step adds three numbers, and over a run they add up to what was spent less what the plan
// says the starting item costs on average (start):
//   choice  what the step costs against the plan's own step on that item (after the step, on average, less after the plan's step; 0 for the plan's step)
//   luck    how the result turned out against the average of that step (what is still to pay now, less what was to be expected of the step)
//   drift   the plan's own rounding: what the plan's step really costs on this very item, less what the plan says of items like it
// open counts the steps that could not be weighed (the item left what the plan covers, or a step has no price): then the three say nothing of the whole run.
// own counts the steps that were not the plan's own.
// ev: {st, a, item} for a step, {st, a, reveal} for a reveal's first look, {st, again, reveal} for its second, {st, picked, item} for the choice.
function practiceTally(C,plan,P,ev){
  const T=Object.assign({},P.tally||{start:practiceLook(plan,P.start).toGo,luck:0,choice:0,drift:0,open:0,own:0}), {st}=ev, miss=()=>Object.assign(T,{open:T.open+1,own:T.own+1,last:null});
  if(T.start==null) return miss();
  // (With a riskier plan what is spent is not all: a step can be cheap and ruin the item. So nothing is said of luck and choice in money. own: as ever. ruin: how likely the item ends ruined after the player's step, was: after the plan's own, by the plan's count.)
  if(plan.R.lost){
    const x=practiceLook(plan,st), after=ev.item?practiceLook(plan,ev.item,true):null, same=ev.picked!=null || ev.again?ev.again?practiceOpenWorth(C,plan,st,P.reveal).best==="again":practiceOpenWorth(C,plan,st,P.reveal).best===ev.picked:practiceSame(plan,x,st,ev.a);
    const ruin=same || x.i==null || ev.reveal || !ev.a?null:practiceRuinAfter(plan,st,ev.a); return Object.assign(T,{open:T.open+1,own:T.own+(same?0:1),last:null,step:{same,...(ruin!=null?{ruin,was:plan.R.ruin[x.i]}:{}),known:!!after && !after.outside}}); }
  // (own: how many steps were not the plan's own.)
  const add=(choice,luck,drift,same)=>Object.assign(T,{choice:T.choice+choice,luck:T.luck+luck,drift:T.drift+drift,own:T.own+(same?0:1),last:{choice,luck}});
  if(ev.picked!=null || ev.again){
    // (worth: what the open reveal was worth before this choice, kept with it.)
    const was=P.reveal.worth; if(was==null) return miss();
    if(ev.again){ const aim=practiceAim(C,plan,st), now=practiceOpenWorth(C,plan,st,ev.reveal); if(!aim || now.worth==null) return miss(); const mean=aim.q*aim.hit+(1-aim.q)*aim.miss; ev.reveal.worth=now.worth; return add(mean-was,now.worth-mean,0,Math.abs(mean-was)<1e-9); }
    const got=practiceLook(plan,ev.item,true).toGo; return got==null?miss():add(got-was,0,0,Math.abs(got-was)<1e-9);
  }
  const x=practiceLook(plan,st), {a}=ev, price=practiceCost(C,a.ledger); if(x.toGo==null || !x.step || price.unpriced.length) return miss();
  // The plan's own step on this item, weighed the same way, so that it comes to 0 against itself.
  const same=practiceSame(plan,x,st,a), own=same?null:practiceStepWorth(C,plan,st,x), mine=a.kind==="reveal"?practiceRevealWorth(C,plan,st,a):practiceWorth(C,plan,st,a);
  if(mine.worth==null || !same && own.worth==null) return miss();
  const q=price.cost+mine.worth, best=same?q:own.cost+own.worth;
  if(a.kind==="reveal"){ const now=practiceOpenWorth(C,plan,st,ev.reveal); if(now.worth==null) return miss(); ev.reveal.worth=now.worth; return add(q-best,now.worth-mine.worth,best-x.toGo,same); }
  const after=practiceLook(plan,ev.item,true).toGo; return after==null?miss():add(q-best,after-mine.worth,best-x.toGo,same);
}
// With a riskier plan: how likely the item ends ruined when this step is done now and the plan is followed from there, by the plan's count. null: a result is an item that the plan has no step for, or there are too many to list.
function practiceRuinAfter(plan,st,a){
  const {C,M,R}=plan; st=Object.assign({},st,{mods:st.mods.map(m=>solverRolled(M,m,m.vals))}); if(a.kind==="alch" || a.kind==="exalt" && a.two || a.kind==="reforge" && st.mods.filter(m=>m.mark).length>1 || a.kind==="reveal") return null; let sum=0;
  for(const o of craftOutcomes(C,st,a)){ const s=solverPosition(M,craftResultState(st,o)); if(s!==SOLVER_DEAD && solverDone(M,s)) continue; const i=R.index.of(s); if(i==null && s!==SOLVER_DEAD || i!=null && !R.safe[i]) return null; sum+=o.p*(i==null?1:R.ruin[i]); } return sum;
}
// The reveal by the plan's count: with the chance h that the wanted modifier is offered (two looks with the omen) what is to pay with it, else with one that was not asked for.
function practiceRevealWorth(C,plan,st,a){
  const aim=practiceAim(C,plan,st); if(!aim) return {open:"outside"}; const h=a.echoes?1-(1-aim.q)*(1-aim.q):aim.q;
  return {worth:h*aim.hit+(1-h)*aim.miss,basis:"plan"};
}
// The plan's own step on an item as practice does it, with its price and what is to pay after it: {cost, worth} or {open}. (x: practiceLook's answer.)
function practiceStepWorth(C,plan,st,x){
  const step=x.step, on=step.kind==="mark"?solverMarkTarget(plan.M,x.item,step.cls):null, a=on?Object.assign({},step,{modId:on.id}):step;
  const price=practiceCost(C,a.ledger); if(price.unpriced.length) return {open:"price"};
  // (Where the rules refuse the plan's step on this very item, there is nothing to hold another step against.)
  if(a.kind!=="reveal" && craftRefusal(C,st,a)) return {open:"stuck"};
  const got=a.kind==="reveal"?practiceRevealWorth(C,plan,st,a):practiceWorth(C,plan,st,a); return got.worth==null?got:{cost:price.cost,worth:got.worth,basis:got.basis};
}

// ---------- what the plan says to the item in hand ----------
const PRACTICE_OUTSIDE={
  illegal:"This is not an item that can exist, so the plan can't say anything about it.",
  runes:"The plan isn't made for an item with these runes in it, so it can't say what is best here.",
  unknown:"The plan never comes to an item like this one, so it can't say what is best here. Take a step back, or start over.",
  stranger:"The item has a mod that the planner doesn't know, and the plan was not made for an item with it.",
  blocks:"A desecrated mod on the item keeps a mod you want off it. The plan doesn't go into that, so it can't say what is best here.",
  quality:"The item has quality on it, so nothing else can be used on it. Take a step back, or start over.",
  bone:"This plan stops before the bone, because no reveal chance was typed. So it has no step for an item with a desecrated mod."};
// The plan's step for the session's item, for the page:
//   {done: true, text}                                the item is finished
//   {outside: why, text}                              the plan has no step for this item; text says so
//   {step: {tool, omens, mod}, text, price, toGo, why, then, chances, unsure, have, need, goes}
//       step is what practiceDo takes; text the step as a sentence ("Use Chaos Orb with Omen of Whittling"); toGo what is still to pay from here,
//       on average; why what it is for; then what can come of it, with the chances of this very item, as lines to show, and chances the same as
//       numbers ([{chance, what}]); unsure what it rests on that is not confirmed; have and need: the wanted mods that are on the item and those
//       still to get, by name; goes: with Omen of Whittling, the places of the mods that the orb can take.
//   at an open reveal: {pick: the place of the offer to take, or again: true, text, why, each: what is still to pay with each offer}
function practiceGuide(C,plan,P){
  const st=P.item, named=k=>`“${practiceModText(st.mods[k])}”`; if(P.reveal) return practiceRevealGuide(C,plan,P);
  const full="Finished. Your item has everything you asked for. Stop here."; if(plan.conditional && st.mods.some(m=>m.des && !m.unrevealed) && practiceFinished(C,st,plan)) return {done:true,toGo:0,text:full};
  // (A plan that stops before the bone was made for an item without the wanted desecrated mod. With that mod on the item and something else still to do it has no step: to the plan the
  // mod is one that nobody asked for, and where it knows such items, its step is to take it off.)
  { const last=practiceCatalysts(C,st,plan); if(last) return {outside:"catalysts",text:`Only the catalysts are left. Use ${last.tool} until the item has ${last.percent}% quality. They go on last, and this plan stops before the bone, so they aren't in its cost.`}; }
  if(plan.conditional && practiceBoned(C,st)) return {outside:"bone",text:PRACTICE_OUTSIDE.bone};
  const a=planStepFor(plan.kept,practiceAsked(st));
  if(a.done) return {done:true,toGo:0,text:plan.conditional && !st.mods.some(m=>m.des)?"The part this plan covers is finished: every ordinary mod you want is on. What is left is your desecrated mod. The plan stops before it, because no reveal chance was typed."+(a.catalysts?` Don't use catalysts yet. They go on last: after the bone, use ${a.catalysts.tool} until the item has ${a.catalysts.percent}% quality.`:"")
    :full};
  if(a.ruined) return {ruined:true,text:`${a.dead?"A mod you need is gone for good, or one you can't keep is locked. Nothing can finish this item any more.":"The plan gives this item up: nothing is sure to finish it any more."} You have only this one, so in the game the craft ends here.`};
  if(a.outside && plan.conditional && st.mods.some(m=>m.des)) return {outside:"bone",text:PRACTICE_OUTSIDE.bone};
  if(a.outside) return {outside:a.outside,text:a.outside==="blocks"?`${named(a.by)} keeps ${pvJoin(a.blocks)} off your item, because an item can't have both. The plan doesn't go into that, so it can't say what is best here.`:PRACTICE_OUTSIDE[a.outside]||PRACTICE_OUTSIDE.unknown};
  const card=planCards({steps:[Object.assign({chance:1,results:[]},a)]})[0], keys=practiceToolKeys(a.ledger), p=a.position, lines=[];
  // (An item with quality on it takes nothing but catalysts: the rules' own "quality is last".)
  if(st.quality && st.quality.pct>0 && a.kind!=="quality") return {outside:"quality",text:PRACTICE_OUTSIDE.quality};
  if(p.dead) lines.push("The plan gives this item up: a mod you need is gone for good, or a fractured one is in the way.");
  else if(a.goes){
    const mine=k=>plan.M.T.some(t=>simSatisfies(st.mods[k],t.flat)), risk=a.goes.filter(mine), own=a.levels.filter((l,k)=>l!=null && !st.mods[k].fractured && mine(k));
    lines.push(`The omen makes the orb take the mod with the lowest level. On your item that is ${a.goes.map(named).join(" or ")} (level ${a.levels[a.goes[0]]}).${risk.length?` You want ${pvJoin(risk.map(named))}, so this can go wrong.`:own.length?` Your own mods that could go are all level ${Math.min(...own)} or higher.`:""}`);
  } else { if(a.on!=null) lines.push(`Put it on ${named(a.on)}.`); lines.push(pvWhy(card)); }
  const get=p.dead?[]:p.missing.concat(p.blocked), go=p.dead?[]:p.toRemove; if(!PV_AGAIN[card.kind]) lines.push(get.length?`Still to get: ${pvJoin(get)}.`:"",go.length?`Still to go: ${pvJoin(go)}.`:"");
  const then=a.marks?[`One Reforge turns all ${a.marks} marks on your item. The planner can't work out what comes of them all together on this very item, so it gives no chances here.`]
    :PV_AGAIN[card.kind]||card.results.length===1&&pvReason(card)?[]:pvResults(card).map(t=>t.replace(/back to this card$/,"an item like this one again"));
  return {step:Object.assign({tool:keys.length?keys.join("+"):a.kind,omens:practiceOmenKeys(a.ledger)},a.on!=null?{mod:a.on}:{}),text:pvStep(card),price:a.price,toGo:a.toGo,...(pvRisk(card)?{risk:pvRisk(card)}:{}),why:lines.filter(Boolean).join(" "),then,
    chances:a.marks?[]:a.results.map(r=>({chance:r.chance,what:r.what||"an item like this one again"})),unsure:pvUnsure(card),have:p.dead?[]:p.on,need:get,...(a.goes?{goes:a.goes}:{})};
}
// At an open reveal: which offer to take, by what is still to pay with each, or to look again.
function practiceRevealGuide(C,plan,P){
  const st=P.item, open=practiceOpenWorth(C,plan,st,P.reveal), {offers}=P.reveal, wanted=k=>plan.M.T.some(t=>simSatisfies(offers[k],t.flat)), said=k=>`“${practiceModText(offers[k])}”`;
  if(open.best==null) return plan.conditional?{outside:"bone",each:open.each,text:PRACTICE_OUTSIDE.bone}:{outside:"unknown",each:open.each,text:"The plan has no step for an item with any of these mods, so it can't say which one to take."};
  // (What is still to pay is not what the choice goes by with a riskier plan: practiceLook.)
  const hidden=st.mods.find(m=>m.unrevealed), left=j=>plan.R.lost?practiceLook(plan,craftResultState(st,{rarity:st.rarity,removed:hidden,added:offers[j],fractured:null}),true).toGo:open.worth;
  if(open.best==="again") return {again:true,step:{again:true},each:open.each,toGo:plan.R.lost?null:open.worth,text:"Look again",why:"None of these is the mod you want. Omen of Abyssal Echoes gives you one more look."};
  const k=open.best, none=!offers.some((m,j)=>wanted(j));
  return {pick:k,step:{pick:k},each:open.each,toGo:left(k),text:`Take ${said(k)}`,why:wanted(k)?"It is a mod you want.":none?plan.R.lost?"None of these is a mod you want. This is the best one to go on from.":"None of these is a mod you want. This one costs the least to go on from.":plan.R.lost?"This is the best one to go on from.":"With this one the least is left to pay."};
}
// What another choice costs against the plan. ask: as practiceDo takes it ({tool, omens, mod}, or {pick} or {again} at an open reveal).
//   {known: true, cost, after, plan, basis}   cost: what is still to pay after this choice, on average, less after the plan's own step (0 for the
//                                             plan's own step; below 0 where the choice is better than the plan's by the plan's own values)
//   {known: false, why}                       it can't be worked out from the plan: why, in plain words. Never a number then.
function practiceCompare(C,plan,P,ask){
  const st=P.item, no=why=>({known:false,why}); if(plan.R.lost) return no("With a riskier plan a step can cost less and be the worse one, so a cost alone says nothing.");
  if(P.reveal){
    const open=practiceOpenWorth(C,plan,st,P.reveal), mine=ask.again?open.again:open.each[ask.pick]; if(open.worth==null) return no(PRACTICE_OPEN.outside);
    return mine==null?no(ask.again?PRACTICE_WHY.no_second_look:PRACTICE_OPEN.outside):{known:true,cost:mine-open.worth,after:mine,plan:open.worth,basis:"plan"};
  }
  const t=practiceTools(C).tools.get(ask.tool); if(!t) return no(PRACTICE_WHY.no_such_tool);
  const a=practiceWay(C,st,t,ask.omens?ask.omens.map(o=>o.startsWith("omen:")?o:"omen:"+o):P.omens,ask.mod); if(!a) return no(PRACTICE_WHY.omens_apart);
  const code=a.kind==="mark"&&a.modId==null?"mark_needs_a_modifier":practiceRefusal(C,st,a); if(code) return no(practiceWhy(code,C,st,a));
  const x=practiceLook(plan,st); if(x.toGo==null || !x.step) return no(x.done?"The item is finished: the plan has no further step.":PRACTICE_OUTSIDE[x.outside]||PRACTICE_OUTSIDE.unknown);
  const price=practiceCost(C,a.ledger); if(price.unpriced.length) return no(`${price.unpriced.join(" and ")} ${price.unpriced.length>1?"have":"has"} no price, so this can't be held against the plan.`);
  const own=practiceStepWorth(C,plan,st,x); if(own.worth==null) return no(PRACTICE_OPEN[own.open]||PRACTICE_OPEN.outside);
  if(practiceSame(plan,x,st,a)) return {known:true,cost:0,after:own.cost+own.worth,plan:own.cost+own.worth,basis:own.basis,same:true};
  const mine=a.kind==="reveal"?practiceRevealWorth(C,plan,st,a):practiceWorth(C,plan,st,a); if(mine.worth==null) return no(PRACTICE_OPEN[mine.open]||PRACTICE_OPEN.outside);
  return {known:true,cost:price.cost+mine.worth-own.cost-own.worth,after:price.cost+mine.worth,plan:own.cost+own.worth,basis:mine.basis==="item"&&own.basis==="item"?"item":"plan"};
}

// ---------- how a run compares ----------
// The plan played out from an item, as often as the amount of work allows: what crafts that follow the plan cost, sorted. For where a
// run's cost lies among them. Counted, not timed, so the same answer comes every time. null where a try did not end as the plan says it
// must (then nothing is claimed). opts: trials (at most, 1000), steps (in all, 400,000), seed.
function practiceSpread(C,plan,start,opts){
  opts=opts||{}; const most=opts.trials||1000, room=opts.steps||400000, policy=solverPolicy(C,plan.R), R=mulberry(opts.seed==null?20261230:opts.seed), costs=[]; let steps=0;
  const key=JSON.stringify([practiceAsked(start),most,room,opts.seed==null?null:opts.seed]); if(plan.made.spread && plan.made.spread.key===key) return plan.made.spread.got;
  const bare=Object.assign({},start,{mods:start.mods.map(m=>{ const x=Object.assign({},m); delete x.vals; return x; })});
  for(let n=0;n<most && steps<room;n++){
    let st=bare, cost=0;
    for(;;){ const a=solverNextAction(C,policy,st); if(a.kind==="terminal"){ if(a.status!=="completed") return null; break; }
      const r=craftDraw(C,st,a,R); if(r.refusal || ++steps>4*room) return null; st=craftResultState(st,r); for(const k in a.ledger) cost+=a.ledger[k]*C.p(k); }
    costs.push(cost);
  }
  costs.sort((a,b)=>a-b); const at=f=>costs[Math.min(costs.length-1,Math.floor(costs.length*f))], got={trials:costs.length,costs,mean:costs.reduce((a,b)=>a+b,0)/costs.length,low:at(0.1),median:at(0.5),high:at(0.9)};
  plan.made.spread={key,got}; return got;
}
// How a run stands, for the page:
//   finished, spent, unpriced (what has no price and is not in it), steps, undone (how many steps were taken back)
//   average    what a craft that follows the plan costs on average from the item this run began with (null: the plan has no step for that item)
//   against    spent less average, for a finished run
//   parts      {choice, luck, rounding, own}: what that difference is made of (practiceTally; luck has the plan's own rounding in it; own: how many
//              steps were not the plan's), or null where a step could not be weighed
//   place      {cheaper, trials, low, median, high}: of crafts that follow the plan, played out trials times, the share that cost more than this run,
//              with the cost that one in ten stays below, the middle one, and the one that one in ten goes above; null where that can't be
//              told soundly (not finished, the run did not begin where the plan has a step, too few tries for the work allowed)
//   text       the same in sentences
// opts: place: false leaves the playing-out away (it can take a moment); trials, steps, seed for it.
const PRACTICE_PLACE=200;      // (fewer tries than this say too little about where a cost lies)
function practiceResult(C,plan,P,opts){
  const spent=practiceSpent(C,P), stopped=!P.reveal && practiceStopped(C,P.item,plan), full=!P.reveal && !stopped && practiceFinished(C,P.item,plan)===true;
  // (With such a plan the average is that of its own part, so only a run that ended there is held against it: what the bone cost is in the one and not in the other.)
  const apart=full && !!plan.conditional, finished=stopped || full, T=P.tally, average=T?T.start:practiceLook(plan,P.start).toGo, text=[];
  const parts=T && !T.open && average!=null?{choice:T.choice,luck:T.luck+T.drift,rounding:T.drift,own:T.own}:null, sum=x=>costDisp(Math.abs(x));
  const spread=finished && !apart && average!=null && !(opts&&opts.place===false)?practiceSpread(C,plan,P.start,opts):null;
  const place=spread && spread.trials>=PRACTICE_PLACE?{cheaper:spread.costs.filter(c=>c>spent.cost).length/spread.trials,trials:spread.trials,low:spread.low,median:spread.median,high:spread.high}:null;
  if(plan.risk){
    const ruined=!!practiceRuined(C,plan,P), n=`${P.steps} step${P.steps===1?"":"s"}`, {risk}=plan; text.push(ruined?`Ruined after ${n}.`:stopped?`This plan's part is done, in ${n}.`:full?`Finished in ${n}.`:"Not finished yet.",`You spent ${costDisp(spent.cost)}.`);
    if(spent.unpriced.length) text.push(`${spent.unpriced.join(", ")} ${spent.unpriced.length>1?"have":"has"} no price and ${spent.unpriced.length>1?"are":"is"} not in that.`);
    if(T && !T.own && P.steps) text.push("You followed the plan."); else if(T && T.own) text.push(`${T.own} of your steps ${T.own>1?"were":"was"} not the plan's.`);
    text.push(`With this plan ${pvChance(risk.chance)} of the items end up ruined, and it costs ${costDisp(plan.expected)} on average${risk.won>1.05*plan.expected?`, or ${costDisp(risk.won)} when it works`:""}.`); if(P.undone) text.push(`You took ${P.undone} step${P.undone===1?"":"s"} back.`);
    return {finished:full,stopped,ruined,spent:spent.cost,unpriced:spent.unpriced,steps:P.steps,undone:P.undone,average,against:null,parts:null,place:null,text};
  }
  text.push(stopped?`This plan's part is done, in ${P.steps} step${P.steps===1?"":"s"}. Your desecrated mod is still to come.`:finished?`Finished in ${P.steps} step${P.steps===1?"":"s"}.`:"Not finished yet.",`You spent ${costDisp(spent.cost)}.`);
  if(spent.unpriced.length) text.push(`${spent.unpriced.join(", ")} ${spent.unpriced.length>1?"have":"has"} no price and ${spent.unpriced.length>1?"are":"is"} not in that.`);
  if(average==null) text.push("The plan has no step for the item this run began with, so there is no average to hold it against.");
  else if(apart) text.push(`The plan stops before the bone, and its average of ${costDisp(average)} is for the part before it. So there is nothing to hold your whole craft against.`);
  else if(finished){
    const d=spent.cost-average; text.push(`${stopped?"This part":"A craft that follows the plan"} costs ${costDisp(average)} on average. ${Math.abs(d)<0.005*Math.max(1,average)?"Yours cost about the same.":`Yours cost ${sum(d)} ${d<0?"less":"more"}.`}`);
    if(parts){ const small=x=>Math.abs(x)<0.005*Math.max(1,average);
      text.push(!parts.own?"You followed the plan.":small(parts.choice)?"Your own choices cost about as much as the plan's steps would have.":`Your own choices cost ${sum(parts.choice)} ${parts.choice<0?"less":"more"} than the plan's steps would have, on average.`,
        small(parts.luck)?"Your luck was average.":`Your rolls came out ${sum(parts.luck)} ${parts.luck<0?"cheaper":"dearer"} than average: that part is luck.`); }
    else text.push("Part of this run was on items that the plan has no step for, so luck and your own choices can't be told apart.");
    if(place) text.push(`Of ${place.trials} crafts that followed the plan, ${Math.round(100*place.cheaper)} in 100 cost more than yours.`);
  } else text.push(`A craft that follows the plan costs ${costDisp(average)} on average.`);
  if(P.undone) text.push(`You took ${P.undone} step${P.undone===1?"":"s"} back.`);
  return {finished:full,stopped,spent:spent.cost,unpriced:spent.unpriced,steps:P.steps,undone:P.undone,average,against:finished&&!apart&&average!=null?spent.cost-average:null,parts,place,text};
}

// ---------- the plan's general approach ----------
// A short outline of a solved plan: what it does first, where it locks, what it rolls for after that, when the bone comes, where the
// money goes and where it starts over. Every line is worked out from the plan itself, and carries what it claims as numbers (claim), so
// that a test can hold each claim against the plan's graph and against the plan played out. Nothing here is a text that is true of
// plans in general.
//
// What it is worked out from (all exact, from the items the plan can come to and the chances of its steps):
//   visits     how often a finished craft has been at an item, on average, starting over included (solverPassing)
//   spend      visits x the price of the item's step. Over all items that is the plan's cost, so a share of it is a share of the cost.
//   ends       the chance that a try which is at an item gets finished before the plan starts over. With it the last try of a craft, the one
//              that finishes, is a chain of its own: a step from v to w has the chance p x ends(w) / ends(v) in it.
//   first      in that last try, which of the wanted mods comes onto the item first (and by which kind of step)
//   last       and which one comes last, after which no other one comes any more
// A line belongs to one part of the plan's steps, and the parts share out the cost between them: the steps before any wanted mod is on
// (start), a Fracturing Orb (lock), Forgemarks and the Reforge (marks), the bone with its reveal and the clearing of a miss (bone), a rune,
// the catalysts, giving up an item that can't be finished (lost), and everything else on an item that has a wanted mod (fill).
// The lines come in the order in which a craft meets them: by what is still to pay, on average, where their steps are taken (at).
const PRACTICE_SOLVE=400;      // (a group of items that lead back to each other is solved exactly up to this size)
// x = c + A x for the n unknowns of one group, A given as rows of [column, value]: by elimination. null where it has no single answer.
function practiceDense(n,rows,c){
  const a=new Float64Array(n*(n+1)); for(let r=0;r<n;r++){ a[r*(n+1)+r]=1; for(const [k,v] of rows[r]) a[r*(n+1)+k]-=v; a[r*(n+1)+n]=c[r]; }
  for(let col=0;col<n;col++){
    let piv=col; for(let r=col+1;r<n;r++) if(Math.abs(a[r*(n+1)+col])>Math.abs(a[piv*(n+1)+col])) piv=r; if(Math.abs(a[piv*(n+1)+col])<1e-300) return null;
    if(piv!==col) for(let k=col;k<=n;k++){ const t=a[col*(n+1)+k]; a[col*(n+1)+k]=a[piv*(n+1)+k]; a[piv*(n+1)+k]=t; }
    const d=a[col*(n+1)+col]; for(let k=col;k<=n;k++) a[col*(n+1)+k]/=d;
    for(let r=0;r<n;r++){ const f=a[r*(n+1)+col]; if(r===col || f===0) continue; for(let k=col;k<=n;k++) a[r*(n+1)+k]-=f*a[col*(n+1)+k]; }
  }
  return Float64Array.from({length:n},(_,r)=>a[r*(n+1)+n]);
}
// The plan's items as a chain, with what the outline needs of each: {n, succ, loops, visits, on (the wanted mods on it, as bits), dead, done, step, price, toGo}.
function practiceChain(plan){
  const {R,M}=plan, P=solverPassing(R), chain=P.chain, n=chain.succ.length, at=i=>R.stateAt?R.stateAt(i):R.states[i];
  const on=new Int32Array(n), locked=new Int32Array(n), dead=new Uint8Array(n), done=new Uint8Array(n), step=new Array(n).fill(null), price=new Float64Array(n), toGo=new Float64Array(n);
  for(let v=0;v<n;v++){ const i=chain.ids[v], s=at(i); done[v]=(R.finished||R.done)[i]?1:0; toGo[v]=R.V[i]; if(s===SOLVER_DEAD || R.lost && R.lost[i]) dead[v]=1; else for(let k=0;k<M.n;k++){ if(s.t[k] || s.up>>k&1) on[v]|=1<<k; if(s.f[k]) locked[v]|=1<<k; }
    if(chain.results[v]){ const a=R.choice[i]; step[v]=R.menu[a.m]; price[v]=R.cost[a.m]; } }
  return {n,succ:chain.succ,loops:solverLoops(chain.succ),visits:P.visits,on,locked,dead,done,step,price,toGo,state:v=>at(chain.ids[v])};
}
// A large group of items that lead back to each other: x = c + rows*x, by going over it again and again until nothing moves (down: from the last item to the first). null: it does not settle.
// On a big craft this is most of the work of the outline, seconds of it. So it lies in flat arrays, and it is work in parts (planDrive): whoever does it can answer something else in between.
function* practiceSweepWork(m,rows,c,down){
  const from=new Int32Array(m+1), free=new Float64Array(m), x=new Float64Array(m); let size=0; for(let k=0;k<m;k++){ let self=0; for(const [j,v] of rows[k]) if(j===k) self+=v; else size++; free[k]=1/(1-Math.min(self,1-1e-13)); from[k+1]=size; }
  const at=new Int32Array(size), by=new Float64Array(size); for(let k=0,e=0;k<m;k++) for(const [j,v] of rows[k]) if(j!==k){ at[e]=j; by[e++]=v; }
  const every=Math.max(1,Math.floor(2e6/(size+m))); let moved=1;
  for(let pass=0;pass<20000 && moved>1e-13;pass++){ moved=0;
    for(let q=0;q<m;q++){ const k=down?m-1-q:q; let sum=c[k]; for(let e=from[k];e<from[k+1];e++) sum+=by[e]*x[at[e]]; sum*=free[k]; const d=Math.abs(sum-x[k]); if(d>moved) moved=d; x[k]=sum; }
    if(pass%every===every-1) yield {what:"outline"}; }
  return moved>1e-9?null:x;
}
// Solves, for every item of the chain, x(v) = sum over the steps from v of p x gain(v, w, x(w)), where a step back to the start counts as
// nothing: group by group from the end, each exactly (elimination) or, for a very large one, by passes. gain(v, w): what a step from v to w
// passes on of x(w), as [factor, plus] (null: nothing). own(v): the value of an item that has no step. null where a group did not come out.
function* practiceBackWork(K,gain,own){
  const {n,succ,loops}=K, x=new Float64Array(n), local=new Int32Array(n).fill(-1);
  for(const group of loops){
    const m=group.length; group.forEach((v,k)=>{ local[v]=k; });
    const rows=group.map(()=>[]), c=new Float64Array(m);
    group.forEach((v,k)=>{ if(!K.step[v]){ c[k]=own(v); return; } for(const [w,p] of succ[v]){ if(w===0) continue; const g=gain(v,w); if(!g) continue; if(local[w]>=0 && group[local[w]]===w) rows[k].push([local[w],p*g[0]]); else c[k]+=p*g[0]*x[w]; c[k]+=p*g[1]; } });
    let got=null;
    if(m===1){ let self=0; for(const [k,v] of rows[0]) self+=v; got=self<1-1e-13?[c[0]/(1-self)]:null; }
    else if(m<=PRACTICE_SOLVE) got=practiceDense(m,rows,c);
    else got=yield* practiceSweepWork(m,rows,c,true);
    if(!got) return null; group.forEach((v,k)=>{ x[v]=got[k]; local[v]=-1; });
  }
  return x;
}
// How much of the last try's passing through the chain comes to each item before a mark is met for the first time: forward, from the start,
// group by group. chance(u, w, p): the chance of the step from u to w in the last try; inside(v): the walk goes on at v (it ends where it leaves).
function* practiceForwardWork(K,chance,inside){
  const {n,succ,loops}=K, flow=new Float64Array(n), into=new Float64Array(n), local=new Int32Array(n).fill(-1); into[0]=1;
  for(let g=loops.length-1;g>=0;g--){
    const group=loops[g].filter(inside), m=group.length; if(!m) continue; group.forEach((v,k)=>{ local[v]=k; });
    // (flow = into + what comes back from the group's own items: the same equations as backward, with the steps turned round.)
    const rows=group.map(()=>[]), c=Float64Array.from(group,v=>into[v]);
    group.forEach((u,j)=>{ if(K.step[u]) for(const [w,p] of succ[u]) if(w!==0 && local[w]>=0 && group[local[w]]===w){ const q=chance(u,w,p); if(q>0) rows[local[w]].push([j,q]); } });
    let got=null;
    if(m===1){ let self=0; for(const [k,v] of rows[0]) self+=v; got=self<1-1e-13?[c[0]/(1-self)]:null; }
    else if(m<=PRACTICE_SOLVE) got=practiceDense(m,rows,c);
    else got=yield* practiceSweepWork(m,rows,c,false);
    if(!got) return null;
    group.forEach((u,j)=>{ flow[u]=got[j]; });
    group.forEach(u=>{ if(K.step[u]) for(const [w,p] of succ[u]) if(w!==0 && !(local[w]>=0 && group[local[w]]===w) && inside(w)){ const q=chance(u,w,p); if(q>0) into[w]+=flow[u]*q; } });
    group.forEach(v=>{ local[v]=-1; });
  }
  return flow;
}
// Which part of the plan a step belongs to (see above). fresh: a wanted mod is on the item that the starting item did not have. forged: the step before it
// was a Reforge. (Starting over right after a Reforge belongs to the marks: the Reforge did not bring what the plan needs. The plan's search turns the marks
// of one Reforge one after the other and can give the item up in between; a player's Reforge turns them all, and the item is given up after it.)
function practicePart(a,dead,fresh,forged){
  const k=a.kind, over=k==="restart"||k==="rebuy"; if(k==="desecrate" || k==="reveal" || k==="annul" && a.side==="des" || a.abyss) return "bone";
  if(k==="mark" || k==="reforge" || over && forged) return "marks"; if(k==="fracture") return "lock"; if(k==="socket") return "rune"; if(k==="quality") return "quality";
  return over && dead?"lost":fresh?"fill":"start";
}
const practicePct=x=>pvChance(x), practiceAbout=x=>x>=9.5?String(Math.round(x)):String(Math.round(x*10)/10), practiceSaid=name=>`“${name}”`;
// The numbers behind the outline: {K (the chain), total, parts, ends, first, last, lock, bone, lost}. parts: by name {spend, uses, at, tools: [[name, spend, uses]], bases}.
// first, last: [{mods (the names of the wanted mods that come together), share, bone (they come by a reveal)}], with none: the share of crafts
// whose last try brings no wanted mod at all. null where a group of items was too large to work out exactly.
function practiceFacts(plan){ return solverRun(practiceFactsWork(plan)); }
function* practiceFactsWork(plan){
  const {R,M}=plan, K=practiceChain(plan), {n,succ,visits,on,locked,dead,done,step,price,toGo}=K, A0=on[0], fresh=v=>on[v]&~A0, names=mask=>M.T.filter((t,k)=>mask>>k&1).map(t=>t.name);
  const parts={}, over=v=>!!step[v] && (step[v].kind==="restart"||step[v].kind==="rebuy"), forged=new Float64Array(n); let total=0;
  // (forged: how many of an item's visits come right after a Reforge. Only starting over is shared out by it.)
  for(let u=0;u<n;u++) if(step[u] && step[u].kind==="reforge") for(const [w,p] of succ[u]) if(over(w)) forged[w]+=visits[u]*p;
  // (bare: how many of a part's fresh starts are from an item with none of the wanted mods on it; missing: for each wanted mod, how much of the part's spending is on items without it.)
  const count=(v,name,times)=>{ if(!(times>0)) return; const p=parts[name]||(parts[name]={spend:0,uses:0,at:0,tools:new Map(),bases:0,bare:0,missing:M.T.map(()=>0)}), a=step[v], spend=times*price[v];
    total+=spend; p.spend+=spend; p.uses+=times; p.at+=times*toGo[v]; if(over(v)){ p.bases+=times; if(!on[v]) p.bare+=times; } else M.T.forEach((t,k)=>{ if(!(on[v]>>k&1)) p.missing[k]+=spend; });
    for(const k in a.ledger){ const tool=p.tools.get(k)||[0,0]; tool[0]+=times*a.ledger[k]*plan.C.p(k); tool[1]+=times*a.ledger[k]; p.tools.set(k,tool); } };
  for(let v=0;v<n;v++){ if(!step[v]) continue; const after=over(v)?Math.min(visits[v],forged[v]):0; count(v,practicePart(step[v],dead[v],fresh(v),true),after); count(v,practicePart(step[v],dead[v],fresh(v),false),visits[v]-after); }
  for(const name in parts){ const p=parts[name]; p.at=p.uses?p.at/p.uses:0; p.tools=[...p.tools].map(([k,[spend,uses]])=>[k,spend,uses]).sort((a,b)=>b[1]-a[1] || b[2]-a[2]); }
  // The chance that a try which is at an item gets finished before the plan is back at the start.
  // (Of a riskier plan: before the item is ruined. done has only the finished ones then.)
  const ends=yield* practiceBackWork(K,()=>[1,0],v=>done[v]?1:0), sets=map=>[...map].map(([key,share])=>({mods:names(+key.split("|")[0]),share,bone:key.endsWith("|bone")})).sort((a,b)=>b.share-a.share);
  let first=null, last=null;
  if(ends && ends[0]>0){
    // first: the last try is followed from the start for as long as no new wanted mod is on the item.
    const chance=(u,w,p)=>ends[u]>0?p*ends[w]/ends[u]:0, flow=yield* practiceForwardWork(K,chance,v=>!fresh(v) && !done[v] && ends[v]>0);
    // last: z, the chance that no wanted mod comes any more before the item is finished.
    const z=yield* practiceBackWork(K,(v,w)=>on[w]&~on[v] || !(ends[v]>0)?null:[ends[w]/ends[v],0],v=>done[v]?1:0);
    if(flow && z){ const a=new Map(), b=new Map(); let none=0;
      for(let u=0;u<n;u++){ if(!step[u] || !(ends[u]>0)) continue; const via=step[u].kind==="reveal"?"|bone":"";
        for(const [w,p] of succ[u]){ if(w===0 || !(ends[w]>0)) continue;
          if(flow[u]>0 && !fresh(u)){ const q=flow[u]*chance(u,w,p); if(fresh(w)) a.set(fresh(w)+via,(a.get(fresh(w)+via)||0)+q); else if(done[w]) none+=q; }
          const came=on[w]&~on[u]; if(came) b.set(came+via,(b.get(came+via)||0)+visits[u]*p*ends[w]*z[w]); } }
      first=Object.assign(sets(a),{none}); last=Object.assign(sets(b),{none:z[0]}); }
  }
  // The Fracturing Orb: how often it is used, and what it locks.
  const lock={uses:0,hit:0,lost:0,other:0,by:M.T.map(()=>0)}, bone={uses:0,looks:0,hit:0,clears:0,abyss:0}, lost={by:new Map(),flow:0};
  for(let v=0;v<n;v++){ const a=step[v]; if(!a) continue; const kind=a.kind;
    if(kind==="desecrate") bone.uses+=visits[v]; if(kind==="reveal") bone.looks+=visits[v]; if(kind==="annul" && a.side==="des") bone.clears+=visits[v]; if(a.abyss) bone.abyss+=visits[v];
    if(kind==="fracture") lock.uses+=visits[v];
    for(const [w,p] of succ[v]){ const f=visits[v]*p;
      if(dead[w] && !dead[v] && kind!=="reforge"){ lost.flow+=f; lost.by.set(kind,(lost.by.get(kind)||0)+f); }      // (after a Reforge: counted with the marks)
      if(kind==="reveal" && on[w]&~on[v]) bone.hit+=f;
      if(kind==="fracture"){ const got=locked[w]&~locked[v]; if(dead[w]) lock.lost+=f; else if(got){ lock.hit+=f; M.T.forEach((t,k)=>{ if(got>>k&1) lock.by[k]+=f; }); } else lock.other+=f; } } }
  return {K,total,parts,ends,first,last,lock,bone,lost,names};
}
// The outline: {cost, lines: [{part, text, share, uses, at, claim}]}. share: the part of the plan's average cost that goes into the line's
// steps (null on the closing line); uses: how often a finished craft takes one of its steps, on average; claim: what the text says, as numbers.
// Worked out once per plan.
// (The same in parts, for whoever has to go on answering: practiceOutlineWork, with planDrive.)
function practiceOutline(plan){ return plan.made.outline||solverRun(practiceOutlineWork(plan)); }
function* practiceOutlineWork(plan){
  if(plan.made.outline) return plan.made.outline;
  const F=yield* practiceFactsWork(plan), {parts,total,first,last,lock,bone,lost}=F, {M,C,R}=plan, lines=[], said=practiceSaid, join=pvJoin, tool=k=>solverToolName(k);
  const share=p=>total>0?p.spend/total:0, using=(p,skip)=>{ const list=p.tools.filter(([k])=>!k.startsWith("base:") && !(skip&&skip(k))), sum=list.reduce((n,t)=>n+t[1],0); let got=0; const out=[];
    for(const [k,spend] of list){ if(out.length>=3 || out.length && got>=0.85*sum) break; out.push(tool(k)); got+=spend; } return out; };
  // Starting over, as a part does it: said with its reason only where nine in ten of those starts are from an item with none of the wanted mods on it.
  const over=p=>{ if(!(p.bases>=0.5)) return ""; const again=p.tools.find(([k])=>k===SAME_ITEM), fresh=p.tools.find(([k])=>k===NEW_BASE), base=fresh&&(!again||fresh[2]>=again[2]);
    return ` ${p.bare>=0.9*p.bases?"Start over when none of your mods is on the item":"At times the plan starts over here"}: ${base?`a fresh base costs ${costDisp(C.basePrice)}`:`another item like yours costs ${costDisp(C.startPrice)}`}, and by the plan's count ${plan.simple?"going on costs more or is more work":"that is less than going on"}. That happens about ${practiceAbout(p.bases)} times for each finished item.`; };
  const add=(part,text,claim)=>{ const p=parts[part]; lines.push({part,text,share:share(p),uses:p.uses,at:p.at,claim:Object.assign({share:share(p)},claim)}); };
  // Which mods come first, in the try that finishes: one mod where the first to come is that one alone in three of five finished crafts, else
  // the two that come first most often where the first ones are among them in four of five. (share: the chance that the first to come are all among those named.)
  const firstOf=M.T.map((t,k)=>first?first.filter(x=>!x.bone && x.mods.includes(t.name)).reduce((n,x)=>n+x.share,0):0), order=M.T.map((t,k)=>k).sort((x,y)=>firstOf[y]-firstOf[x]);
  const within=list=>first?first.filter(x=>!x.bone && x.mods.every(name=>list.some(k=>M.T[k].name===name))).reduce((n,x)=>n+x.share,0):0;
  const lead=within(order.slice(0,1))>=0.6?order.slice(0,1):order.length>1 && within(order.slice(0,2))>=0.8?order.slice(0,2):[], leadShare=within(lead), leadNames=lead.map(k=>M.T[k].name);
  if(parts.start){
    const p=parts.start, tools=using(p), use=tools.length?` Use ${join(tools)}.`:"";
    const head=first&&first.none>=0.5?"You have every mod you need. What is left is to take off the rest.":lead.length?`\u0001 ${leadNames.map(said).join(" or ")} onto the item${lead.length>1?", whichever comes":""}.`:first&&first.length&&!first[0].bone?"\u0001 one of your mods onto the item.":"";
    add("start",(head+use+over(p)).trim(),{first:lead.length?{mods:leadNames,share:leadShare}:null,bases:p.bases,bare:p.bases>0?p.bare/p.bases:null,tools});
  }
  if(parts.lock && lock.uses>0){
    const top=lock.by.indexOf(Math.max(...lock.by)), which=lock.hit>0 && lock.by[top]>=0.8*lock.hit?said(M.T[top].name):lock.hit>0?"one of your mods":null, miss=lock.lost+lock.other;
    add("lock",which?`Lock ${which} with a Fracturing Orb, so that nothing can take it off again. The orb picks at random: it locks a mod you want ${practicePct(lock.hit/lock.uses)} of the time.${miss>0.005*lock.uses?lock.other<0.1*miss?plan.risk?" When it locks another one, the item is ruined.":" When it locks another one, the item can't be finished any more: start over.":lock.lost<0.1*miss?" When it locks another one, that mod stays on the item.":" When it locks another one, that mod stays on the item, or the item can't be finished any more.":""}`
      :"Use a Fracturing Orb.",{hit:lock.hit/lock.uses,lost:lock.lost/lock.uses,which:which&&lock.by[top]>=0.8*lock.hit?M.T[top].name:null});
  }
  if(parts.marks){
    const p=parts.marks, own=p.tools.filter(([k])=>k.startsWith("mark:")).map(([k])=>k.slice(5)), upgrading=own.filter(n=>Object.values(MARK_TOOLS).some(g=>g.upgrading===n)), vials=own.filter(n=>bloodVials(C.base).includes(n)), plain=own.filter(n=>!upgrading.includes(n) && !vials.includes(n)), text=[];
    if(plain.length) text.push(`Put ${join(plain)} on mods you don't need, then reforge: each mark turns into a new random mod that is locked.`);
    if(upgrading.length) text.push(`Put ${join(upgrading)} on a mod you want, then reforge: it comes back one tier better and locked.`);
    if(vials.length) text.push(`Put ${join(vials)} on a suffix you don't need, then reforge: the Bloodmark turns into one of the vial's mods, locked. An item gets one try.`);
    if(p.bases>=0.5) text.push(`When the Reforge doesn't bring what the plan needs, it starts over: about ${practiceAbout(p.bases)} times for each finished item.`);
    // (With one item only: how often a Reforge ruins it, on average.)
    const forged=(plan.risk?plan.risk.steps:[]).find(x=>x.kind==="reforge"); if(forged) text.push(`The Reforge ruins the item ${practicePct(forged.each)} of the time.`);
    add("marks",text.join(" "),{tools:own,bases:p.bases,...(forged?{ruins:forged.each}:{})});
  }
  if(parts.fill){
    // (What it rolls for: the wanted mods that are missing where a quarter or more of this part's spending goes.)
    const p=parts.fill, need=M.T.map((t,k)=>({name:t.name,share:p.spend>0?p.missing[k]/p.spend:0})).filter(x=>x.share>=0.25).sort((x,y)=>y.share-x.share), tools=using(p);
    const names=need.map(x=>said(x.name)), what=!need.length||need.length>3?"the mods that are still missing":need.length===1 && need[0].share>=0.9?names[0]:`what is still missing, mostly ${names.length>1?names.slice(0,-1).join(", ")+" or "+names[names.length-1]:names[0]},`;
    add("fill",`\u0002 for ${what}${tools.length?` with ${join(tools)}`:""}.${over(p)}`,{bases:p.bases,bare:p.bases>0?p.bare/p.bases:null,missing:need,tools});
  }
  if(parts.bone && bone.uses>0){
    const p=parts.bone, by=x=>x?x.filter(s=>s.bone).reduce((n,s)=>n+s.share,0):0, lastBone=by(last), firstBone=by(first), bones=p.tools.filter(([k])=>k.startsWith("bone:")).map(([k])=>tool(k)), when=lastBone>=0.7 && firstBone<0.7?"Use the bone last":firstBone>=0.7 && lastBone<0.7?"Use the bone first":"Use the bone";
    // (The second look: named where nine in ten of the plan's reveals have the omen.)
    const echo=(p.tools.find(([k])=>k==="omen:ab_echoes")||[0,0,0])[2]>=0.9*bone.looks && bone.looks>0;
    add("bone",`${when}: ${join(bones)}, then reveal${echo?" with Omen of Abyssal Echoes, which gives a second look":""}.${bone.looks>0?` A reveal brings a mod you want ${practicePct(bone.hit/bone.looks)} of the time, by the chance you typed.`:""} It takes about ${practiceAbout(bone.uses)} ${bone.uses>=1.5?"bones":"bone"} for each finished item.${bone.abyss>=0.9*bone.uses?" Essence of the Abyss puts its Mark on the item first, and the bone takes the Mark's place.":bone.abyss>0?" At times Essence of the Abyss puts its Mark on the item first, and the bone takes the Mark's place.":""}${bone.clears>0?" A miss is taken off with Orb of Annulment and Omen of Light.":""}`,
      {bones:bone.uses,hit:bone.looks>0?bone.hit/bone.looks:null,last:lastBone,first:firstBone,echoes:echo});
  }
  if(parts.rune){ const p=parts.rune, runes=p.tools.filter(([k])=>k.startsWith("rune:")).map(([k])=>tool(k)); add("rune",`Put ${join(runes)} in a new socket: the item then holds ${runes.includes(AUGMENT_RUNES.serles)?"one more suffix":"a second crafted mod"}${runes.length>1?" and a second crafted mod":""}. The rune stays in for good.`,{runes}); }
  if(parts.quality){ const p=parts.quality, cats=p.tools.map(([k])=>tool(k)); add("quality",`Last, use ${join(cats)} until the item has all the quality it takes: that makes a mod you asked for by value large enough.`,{tools:cats}); }
  if(parts.lost && parts.lost.bases>=0.05){
    // (What loses an item: named where one kind of step does it more than half of the time. Else what "can't be finished" means, which holds for all of them.)
    const p=parts.lost, cause=[...lost.by].sort((a,b)=>b[1]-a[1])[0], most=cause&&lost.flow>0?cause[1]/lost.flow:0, why=most>0.5 && cause[0]==="fracture"?"mostly when a Fracturing Orb locks a mod you don't want":"when a mod you need is gone for good, or one you can't keep is locked";
    add("lost",`Give the item up when it can't be finished any more: ${why}. That happens about ${practiceAbout(p.bases)} times for each finished item.`,{bases:p.bases,cause:most>0.5?cause[0]:null,causeShare:cause?most:null});
  }
  // In the order a craft meets them; the catalysts are its last step, and what can go wrong comes after everything else. Seven lines at most: the ones that cost least go first.
  const late=l=>l.part==="lost"?2:l.part==="quality"?1:0; lines.sort((a,b)=>late(a)-late(b) || b.at-a.at);
  while(lines.length>6){ const least=lines.filter(l=>l.part!=="start").reduce((a,b)=>b.share<a.share?b:a); lines.splice(lines.indexOf(least),1); }
  lines.forEach((l,k)=>{ l.text=l.text.replace("\u0001",k?"Then get":"First get").replace("\u0002",k?"Then go":"Go"); });
  lines.push({part:"end",text:`${planStop({goal:plan.goal||craftGoal(C)})} ${plan.conditional?`That is where this plan stops: it doesn't count the bone, because no reveal chance was typed. On average this part costs ${costDisp(plan.expected)}.`:plan.risk?`On average it costs ${costDisp(plan.expected)}, however it ends. ${practicePct(plan.risk.chance)} of the items end up ruined.`:`On average the whole craft costs ${costDisp(plan.expected)}.`}`,share:null,uses:null,at:0,claim:{cost:plan.expected}});
  return plan.made.outline={cost:plan.expected,lines,first:first?first.map(s=>s):null,last:last?last.map(s=>s):null,none:first?first.none:null};
}

// ---------- one way in, for the page and for the plan's worker ----------
// ask: {fn, args}: one of the functions below, with what it takes after the craft and the plan. The answer is plain data.
// (The plan stays where it was made, so the page asks the worker: solveCraft's answer has practice(ask) for this.)
const PRACTICE_CALLS={
  start:(C,plan,opts)=>practiceStart(C,opts),
  reset:(C,plan,P,opts)=>practiceReset(C,P,opts),
  // A new session with all that the page shows of it, in one go.
  open:(C,plan,opts)=>PRACTICE_CALLS.turn(C,plan,practiceStart(C,opts)),
  undo:(C,plan,P)=>practiceUndo(P),
  omen:(C,plan,P,key,on)=>practiceOmen(C,P,key,on),
  actions:(C,plan,P)=>practiceActions(C,P),
  view:(C,plan,P)=>practiceView(C,P,plan),
  do:(C,plan,P,ask)=>practiceDo(C,P,ask,plan),
  guide:(C,plan,P)=>plan?practiceGuide(C,plan,P):null,
  compare:(C,plan,P,ask)=>plan?practiceCompare(C,plan,P,ask):null,
  odds:(C,plan,P,ask)=>practiceOdds(C,P,ask),
  about:(C,plan,P,ask)=>practiceExplain(C,P,ask),
  outline:(C,plan)=>plan?practiceOutline(plan):null,
  result:(C,plan,P,opts)=>plan?practiceResult(C,plan,P,opts):null,
  risk:(C,plan,P,ask)=>practiceRisk(C,plan,P,ask),
  // All that a page shows after a step, in one go. risky: the step can ruin the one item there is (practiceRisk). Then nothing is done and nothing is used, until the same step comes again with sure: true.
  turn:(C,plan,P,ask)=>{ const risky=ask && !ask.sure?practiceRisk(C,plan,P,ask):null; if(risky) return {P,risky}; const got=ask?practiceDo(C,P,ask,plan):{P}; return Object.assign(got,{view:practiceView(C,got.P,plan),actions:practiceActions(C,got.P),guide:plan?practiceGuide(C,plan,got.P):null}); }};
function practiceCall(C,plan,ask){
  const fn=PRACTICE_CALLS[ask&&ask.fn]; if(!fn) throw new Error("practice: no such call"); if(!C) throw new Error("practice: there is no craft to practise on yet");
  return fn(C,plan||null,...(ask.args||[]));
}

// ---------- where a session begins ----------
// A craft to practise on without a goal: a bare base, or an item. spec: {base: its id, itemLevel, baseType (the name of a base that holds another
// number of modifiers, or takes more quality), item: as practiceRead gives one, basePrice, startPrice, desChance, bloodChance, league}.
// Gives {C, vals}: the craft for the functions here, and the item's own numbers for practiceStart. Both runes can be socketed where the base takes one.
// (A craft with a goal is the page's own: the one a plan was made for. With a plan, practice runs on the plan's craft, where the plan is.)
// (A base that only comes as Rare, craft-engine.js rareOnlyBase: without an item this still gives a Normal one, which no player has. The page makes its random Rare one that way, with an
// Orb of Alchemy on it (practice-page.js, madeUpRare), and then practises on that. Starting over on a fresh base is refused on such a base, and a copied item of one has to be Rare: practiceRead.)
function practiceCraft(spec){
  const base=BASES[spec.base]; if(!base) throw new Error("practice: no such base");
  const item=spec.item||{rarity:"normal",mods:[],runes:[]}, vals={}, raw=x=>base.mods.find(m=>m.id===x.id && (!x.side||m.type===x.side));
  const on=item.mods.filter(x=>!x.unknown).map(x=>{ const m=raw(x); if(!m || !m.tiers[x.ti]) throw new Error("practice: that is not a mod of this base"); if(x.vals) vals[m.id]=x.vals;
    return Object.assign(x.des&&!m.des?flattenBone(m,x.ti):flatten(m,x.ti),x.crafted?{crafted:true}:{},x.fractured?{fractured:true}:{}); });
  const others=item.mods.filter(x=>x.unknown).map(x=>({type:x.side,fractured:!!x.fractured,crafted:!!x.crafted,des:!!x.desecrated,name:x.name}));
  const opts=Object.assign({runeSteps:true,startRunes:item.runes||[]},spec.baseType?{baseType:spec.baseType}:{},others.length?{others}:{});
  for(const k of ["basePrice","startPrice","desChance","bloodChance"]) if(spec[k]!=null) opts[k]=spec[k];
  const C=planContext(base,[],on,[],spec.itemLevel||DEFAULT_ILVL,item.rarity||"normal","practice",opts); if(spec.league) C.league=spec.league;
  return {C:runeContext(C,()=>true),vals};
}
// An item's text, as the game copies it (item-reader.js), for practiceCraft: {ok: true, base, itemLevel, baseType, item, notes} or
// {ok: false, problem, bases}. problem: what is wrong, in the player's words; bases: where the text fits several kinds of item (a wand, a
// staff), the ones to choose from ({id, name}; say which with opts.base). notes: what was left out, as sentences.
// Only the game's own text is taken, which says of every mod what it is; no item with something on it that a look in the game settles first.
function practiceRead(source,opts){
  const text=readItem(source), no=(problem,more)=>Object.assign({ok:false,problem},more||{}), again="Point at the item in the game, press Ctrl+C and paste again.";
  if(text.multiple) return no("More than one item. Paste just one item to practice on a copy.");
  if(text.tooLong) return no("That text is too long to be one item.");
  if(!text.rarity || !text.itemClass&&!text.mods.length) return no(`That doesn't look like an item copied from the game. ${again}`);
  if(!["normal","magic","rare"].includes(text.rarity)) return no(`This item is ${practiceBig(text.rarity)}. Practice is for Normal, Magic and Rare items.`);
  if(text.unidentified) return no("Identify the item first, then copy it again.");
  const spent=["corrupted","sanctified","mirrored","unmodifiable"].find(k=>text[k]); if(spent) return no(`This item is ${spent}. Nothing can change it any more.`);
  if(text.itemLevel==null) return no(`There is no item level in the text. ${again}`);
  const {ids}=readBases(text); if(!ids.length) return no("The planner doesn't know this kind of item.");
  const id=opts&&opts.base&&ids.includes(opts.base)?opts.base:ids.length===1?ids[0]:null; if(!id) return no("Which kind of item is this? The text doesn't say.",{bases:ids.map(k=>({id:k,name:BASES[k].name}))});
  const base=BASES[id], type=readBaseType(text), facts=type?CLIENT_FACTS.baseTypes[type]:null, mods=[], notes=[];
  if(text.allowed && !(facts&&(facts.prefix||facts.suffix))) return no("This base holds another number of prefixes or suffixes than usual, and the planner doesn't know it.");
  if(rareOnlyBase(type) && text.rarity!=="rare") return no(`${rareOnlyNote(type)}. This text says ${practiceBig(text.rarity)}.`);
  if(!text.told && text.mods.some(m=>!m.unrevealed && !m.mark)) return no(`That text has no tiers in it. ${again}`);
  if(text.mods.some(m=>m.unrevealed)) return no("Reveal the desecrated mod in the game first, then copy the item again.");
  if(text.mods.some(m=>m.mark)) return no("Reforge the item in the game first, then copy it again.");
  for(const entry of text.mods){
    const found=readMatches(base,entry,text.told), ways=found.flatMap(({m,tiers})=>tiers.map(ti=>[m,ti])), line=entry.text.replace(/(\d)\([^)]*\)/g,"$1");
    if(!found.length){ if(!entry.side) return no(`The planner doesn't know “${line}” on this base.`); mods.push({unknown:true,side:entry.side,fractured:!!entry.fractured,crafted:!!entry.crafted,desecrated:!!entry.desecrated,name:line}); continue; }
    if(ways.length!==1) return no(`The text doesn't settle which mod “${line}” is. ${again}`);
    const [m,ti]=ways[0], vals=practiceReadVals(entry,m,ti);
    mods.push(Object.assign({id:m.id,side:m.type,ti,crafted:!!entry.crafted,fractured:!!entry.fractured},entry.desecrated&&!m.des?{des:true}:{},vals?{vals}:{}));
  }
  if(text.quality) notes.push("The item's quality is left out: nobody knows what another step does to quality.");
  if(mods.some(x=>x.unknown)) notes.push("The item has a mod that the planner doesn't know. It keeps its place on the item.");
  return {ok:true,base:id,name:base.name,itemLevel:text.itemLevel,baseType:facts&&ownKind(base,facts)?type:null,item:{rarity:text.rarity,runes:text.runes,mods},notes};
}
// The numbers that a mod of a copied item rolled, in the order of its tier's ranges; null where the text does not give them one for one.
function practiceReadVals(entry,m,ti){
  const tier=readWords(m.tiers[ti].val), wide=tier.nums.map(n=>n.lo!==n.hi);
  for(const lines of readOrders(entry.lines)){ const t=readWords(lines.join(" ")); if(t.nums.length!==tier.nums.length || (t.words!==tier.words && t.words!==readWords(m.name).words)) continue;
    const vals=t.nums.filter((n,k)=>wide[k]).map(n=>n.v); if(vals.every(Number.isFinite) && vals.length===practiceSlots(m.tiers[ti].val).slots.length) return vals; }
  return null;
}
