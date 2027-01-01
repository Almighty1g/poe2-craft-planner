/* "Paste your item, get the next step". Reads a pasted item, asks the solved plan what it does with exactly that item, and asks
 * the player only where the answer hangs on something that the text leaves open. Loaded after item-reader.js and plan-view.js.
 * No DOM access: the page hands the text in and shows the HTML that comes out. */

const ASK_COPY="Point at the item in the game, press Ctrl+C and paste again.", ASK_MOST=400;
const askRunes=runes=>pvJoin(runes.map(r=>AUGMENT_RUNES[r])), askSaid=t=>`“${t}”`, askCap=t=>t[0].toUpperCase()+t.slice(1), askBase=id=>(BASES[id]||{name:"another base"}).name, askMod=(base,o)=>base.mods.find(m=>m.id===o.id && m.type===o.side);

// Two item levels are the same to a plan when no modifier of the base, no orb, mark or bone starts or stops at a level in between. (So a
// plan for level 82 is good for all that are higher.)
function askSameLevel(base,a,b){ return !craftLevelSteps(base).some(l=>l>Math.min(a,b) && l<=Math.max(a,b)); }
// ---------- what the text can mean for this plan ----------
// about: what the plan is for, {base: its id, itemLvl, targets: [{id, type, ti, des, name}], conditional, bones: there is a bone in it,
// bone: the player has said that unrevealed modifiers come from that one}.
// Gives {problem} in the player's words, with a title (offer: it would help to plan from this item), or {text: the item as it was
// read, parts, had}.
// parts: one per modifier, with every reading of it the way planStepFor takes a modifier (options); outside: the plan need not be asked
// about that reading, this is the answer. had: a desecrated modifier that is
// wanted and on the item already, in a plan that stops before the desecration. The plan was made for an item without one, so it is asked
// about the item without it, and told that it is there (askItems, planStepFor): it can say that such an item is finished, and nothing else.
// (Before, the plan's step for the item without that modifier was shown as the step for the item: "Use Orb of Annulment, 100% removes Mana",
// where the orb takes the wanted desecrated modifier half of the time.)
function askRead(source,about){
  const text=readItem(source), stop=(title,problem,offer)=>({title,problem,offer:!!offer,text,source}), base=BASES[about.base], parts=[], other="This item doesn't fit the plan";
  if(text.multiple) return stop("More than one item","Paste just one item to get its next step.");
  if(text.tooLong) return {title:"That text is too long",problem:`It is too long to be one item. ${ASK_COPY}`,offer:false,text,source:""};
  if(!text.rarity || !text.itemClass&&!text.mods.length) return stop("That isn't an item",`It doesn't look like text copied from the game (in English). ${ASK_COPY}`);
  if(!["normal","magic","rare"].includes(text.rarity)) return stop(other,`It is ${askCap(text.rarity)}. A plan is for Normal, Magic and Rare items.`);
  if(text.unidentified) return stop("Not identified yet","Identify the item, copy it again and paste it here.");
  const spent=["corrupted","sanctified","mirrored"].find(k=>text[k]); if(spent) return stop(`This item is ${spent}`,"Nothing in this plan works on it any more.");
  if(text.unmodifiable) return stop("This item is unmodifiable","The game lets no currency change it, so nothing in this plan works on it.");
  if(text.itemLevel==null) return stop("That isn't the whole item",`There is no item level in the text. ${ASK_COPY}`);
  const {ids,sure}=readBases(text), name=text.names[text.names.length-1]||"item";
  if(!ids.includes(about.base)) return stop(other,`The plan is for the base ${askSaid(askBase(about.base))}. Your item is ${ids.length===1?`of the base ${askSaid(askBase(ids[0]))}`:`another one, ${askSaid(name)}`}.`,ids.length===1);
  // (The base's own kind: a Penumbra Ring holds five prefixes and one suffix. A plan for a plain ring is for another craft, and the other way round.)
  const type=readBaseType(text), facts=type?CLIENT_FACTS.baseTypes[type]:null, kind=facts&&(facts.prefix||facts.suffix)?type:null, a=n=>/^[AEIOU]/.test(n)?"an "+n:"a "+n;
  if(text.allowed && !kind) return stop(other,`${askSaid(name)} allows another number of prefixes or suffixes than usual, and the planner doesn't know this base.`);
  if(kind!==(about.kind||null)) return stop(other,`The plan is for ${about.kind?a(about.kind):`a plain ${askBase(about.base).toLowerCase()}`}. Your item is ${kind?a(kind):"a plain one"}, which holds another number of prefixes and suffixes.`,true);
  // (A base that takes more quality by itself, a Breach Ring: it matters to a plan that counts on catalysts, about.quality, and to no other.)
  const takes=facts&&kindQuality(base,facts)?type:null, most=n=>QUALITY_MAX+(n?kindQuality(base,CLIENT_FACTS.baseTypes[n]):0), plain=`a ${askBase(about.base).toLowerCase()} of the usual kind`;
  if(about.quality && takes!==(about.takes||null)) return stop(other,`The plan counts on catalysts, and it is for ${about.takes?a(about.takes):plain}, which takes up to ${most(about.takes)}% quality. Your item is ${takes?a(takes):plain}, which takes up to ${most(takes)}%.`,true);
  // (needs: from which item level on a search takes this craft; fits: the levels below that which it takes as well. Both are the search's own word, askAbout: an item is called too low
  // exactly where a plan for it would be refused.)
  const low=!!about.needs && text.itemLevel<about.needs && !(about.fits||[]).some(([from,to])=>text.itemLevel>=from && text.itemLevel<=to);
  if(!askSameLevel(base,about.itemLvl,text.itemLevel)) return low?stop("This item's level is too low",`At least one mod you want needs item level ${about.needs}. This item has ${text.itemLevel}, so it can't get there. Use one of item level ${about.needs} or higher.`)
    :stop("Your item is fine, but it needs its own plan",`This plan was made for item level ${about.itemLvl}, and yours is ${text.itemLevel}. ${about.needs&&text.itemLevel>=about.needs?`Your mods need ${about.needs} or higher, so that is high enough. `:""}Other mods can come at that level, so the odds are a bit different.`,true);
  // (The bare lines of an older copy, or of a site, do not tell a modifier with two lines from two modifiers.)
  if(!text.told && text.mods.some(m=>!m.unrevealed && !m.mark)) return stop("That text has no tiers in it",`The game's own text says of every mod which one it is. ${ASK_COPY}`);
  if(!sure) parts.push({ask:"base",name,options:[{},{outside:"unknown"}]});
  for(const entry of text.mods){
    const sides=entry.side?[entry.side]:["prefix","suffix"], put=(ask,options)=>parts.push({ask,entry,options}), {crafted,fractured}=entry;
    // (What another bone left there nobody can say before the reveal, and that costs nothing.)
    if(entry.unrevealed) put("bone",sides.flatMap(side=>[...(about.bones?[{side,unrevealed:true}]:[]),...(about.bone?[]:[{side,unrevealed:true,outside:"reveal"}])]));
    // (It makes a modifier one tier better. So it helps a wanted one that is at most one tier short.)
    else if(entry.mark==="upgrading") put("under",about.targets.filter(t=>!t.des && sides.includes(t.type)).map(t=>{ const {tiers}=base.mods.find(m=>m.id===t.id && m.type===t.type), ti=Math.min(t.ti+1,tiers.length-1);
      return {side:t.type,mark:"upgrading",name:`the one for ${t.name}`,label:`${tiers[ti].val} (${tiers[ti].t})${ti?" or a better tier":""}`,keeps:{id:t.id,ti}}; }).concat({side:sides[0],mark:"upgrading",other:true,label:"Another one, or a lower tier"}));
    // (A Bloodmark stands in place of a suffix, and what it becomes depends on its vial.)
    else if(entry.mark==="blood") put("side",[{side:"suffix",mark:"blood",vial:entry.vial}]);
    else if(entry.mark) put("side",sides.map(side=>({side,mark:entry.mark})));
    else {
      const found=readMatches(base,entry,text.told);
      // A line that is in no list of this base: a mod that the planner doesn't know. It stays on the item as that (unknownMod), on the side
      // that the game's text names, fractured, crafted or desecrated as the text says. Nothing is asked.
      if(!found.length && entry.side){ put("other",[{side:entry.side,unknown:true,fractured:!!fractured,crafted:!!crafted,desecrated:!!entry.desecrated,name:entry.text}]); continue; }
      if(!found.length) return stop("One mod is new to the planner",`It doesn't know ${askSaid(entry.text)} on this base, so it can't tell what comes next.`);
      // (old: the text has the numbers that the tier had before patch 1.0.1. other: it has numbers that the planner's list does not have at all.)
      const odd=found.some(x=>x.old)?{old:true}:text.told&&!found.some(x=>x.exact)?{other:true}:{};
      // (des: an ordinary mod that the game's text calls a desecrated one: it came from a bone. craft-engine.js, flattenBone.)
      const as=(m,ti,vals=text.told?practiceReadVals(entry,m,ti):null)=>({id:m.id,side:m.type,ti,...(vals?{vals}:{}),crafted,fractured,...(entry.desecrated&&!m.des?{des:true}:{}),...(entry.increased?{increased:entry.increased}:{}),...odd});
      put("mod",found.flatMap(({m,tiers})=>(tiers.length?tiers:m.tiers.map((x,i)=>i)).map(ti=>as(m,ti))));
    }
  }
  const had=[]; if(about.conditional) for(const p of parts.filter(p=>p.entry && (p.entry.unrevealed || p.options.some(o=>o.id && (o.des || askMod(base,o).des))))){
    if(p.entry.unrevealed || !p.options.every(o=>about.targets.some(t=>t.des && t.id===o.id && o.ti<=t.ti))) return stop("This plan stops before the desecration","No reveal chance was typed for it, so it has no step for an item with a desecrated mod.");
    parts.splice(parts.indexOf(p),1); had.push(p); }
  return {text,source,parts,had};
}
// What a plan is for, as far as reading an item goes (ctx: the craft it was made for).
function askAbout(ctx,plan){
  // (A pick that the plan leaves out, because it needs another kind of catalyst than the plan's, is none of the mods it goes by: craft-solver.js, solverValues.)
  const left=new Set(((craftQuality(ctx)||{}).spare||[]).map(x=>x.t)), all=ctx.targets.filter(t=>!left.has(t)).concat((ctx.desTargets||[]).filter(t=>!ctx.targets.some(x=>x.id===t.id && x.type===t.type)));
  // (A mod that is asked for by value is the player's own at the worst tier that has the value with the quality, where the plan counts on catalysts.)
  const quality=plan.quality?craftQuality(ctx):null, tier=t=>{ const x=quality&&!t.des?quality.tiers.get(t.id+"|"+t.type):null; return Math.max(simTier(t),x?x.loose:-1); };
  // (kind: the craft's base where it holds another number of prefixes and suffixes than its class, by name. An item is held against it.)
  // (takes: the craft's base where it takes more quality than its class, by name; quality: the plan counts on catalysts.)
  // (needs, fits: the item levels at which this craft can be done at all, as the search itself says: craft-solver.js, solverLevelNeeds. 0: any.)
  const level=solverLevelNeeds(ctx,{});
  return {base:ctx.recipe.base,kind:ctx.kind&&(ctx.kind.prefix||ctx.kind.suffix)?ctx.kind.name:null,takes:kindQuality(ctx.base,ctx.kind)?ctx.kind.name:null,quality:!!(quality&&quality.tag),itemLvl:ctx.itemLvl,needs:level?level.level:0,fits:level?level.below:[],conditional:!!plan.conditional,bones:!!(plan.desecration&&plan.desecration.inPlan),targets:all.map(t=>({id:t.id,type:t.type,ti:tier(t),des:!!t.des,name:t.val||t.name,...(t.mustFracture?{lock:true}:{})}))};
}
// Every item that the open readings can make. pick: the place of the reading taken in each part. own: the answer that a reading brings.
function askItems(read){
  const picks=read.parts.reduce((list,p)=>list.flatMap(l=>p.options.map((_,i)=>[...l,i])),[[]]);
  const had=(read.had||[]).map(p=>p.options[0]);      // (the wanted desecrated modifier that is on the item already: every reading of it is that one)
  return picks.map(pick=>{ const took=pick.map((i,k)=>read.parts[k].options[i]), own=took.find(o=>o.outside); return {pick,own:own&&{outside:own.outside},item:{rarity:read.text.rarity,runes:read.text.runes,mods:took.filter(o=>o.side),...(had.length?{had}:{}),...(read.text.quality?{quality:read.text.quality}:{})}}; });
}
// Asks the plan. ask: a list of items -> a promise of its answers (planStepFor's). Adds answer and pick where the player would be told the
// same whatever the open readings are, else question: the part to ask about, the one that settles the most. (A reading that no item can
// be is none.)
async function askPlan(read,about,ask){
  if(read.problem) return read;
  if(read.parts.reduce((n,p)=>n*p.options.length,1)>ASK_MOST) return Object.assign({},read,{title:"That text leaves too much open",problem:`The game's own text has the tiers in it. ${ASK_COPY}`});
  const every=askItems(read), known=every.filter(x=>!x.own), got=known.length?await ask(known.map(x=>x.item)):[], all=every.map(x=>[x,x.own||got[known.indexOf(x)]]), can=all.filter(([,a])=>a.outside!=="illegal"), each=askBones(read,got); if(each) return askPlan(each,about,ask);
  if(!can.length) return Object.assign({},read,{title:"This item can't be read",problem:"It has more mods than such an item can hold, so something on it is not known to the planner."});
  const items=can.map(([x])=>x), told=can.map(([{pick},answer])=>Object.assign({},read,{answer,pick})), said=told.map(r=>askSays(r,about)); if(new Set(said).size===1) return told[0];
  // The plan's own bones, where it has several for that side: the ones for which the player would be told the same are one answer (askBones).
  const same=askSameBones(read,items,said); if(same) return askPlan(same,about,ask);
  const left=k=>Math.max(...read.parts[k].options.map((_,o)=>new Set(said.filter((_,i)=>items[i].pick[k]===o)).size)), size=k=>read.parts[k].options.length;
  return Object.assign({},read,{question:read.parts.map((_,k)=>k).filter(k=>size(k)>1).sort((a,b)=>left(a)-left(b) || size(a)-size(b))[0]});
}
// An unrevealed modifier that can be from more than one of the plan's bones (bones, in the answers of planStepFor): a reading for each of them, or null where there is nothing to tell apart.
function askBones(read,got){
  const all=got.flatMap(a=>a.bones||[]), open=o=>o.unrevealed && !o.outside && !o.from && all.some(b=>b.side===o.side); if(!read.parts.some(p=>p.options.some(open))) return null;
  const of=o=>all.filter((b,i)=>b.side===o.side && all.findIndex(x=>x.side===b.side && x.lord===b.lord && x.minLvl===b.minLvl)===i);
  return Object.assign({},read,{parts:read.parts.map(p=>p.options.some(open)?Object.assign({},p,{options:p.options.flatMap(o=>open(o)?of(o).map(from=>Object.assign({},o,{from})):[o])}):p)});
}
// The readings by bone put together where the plan says the same to them, whatever else is open. null: no two are the same.
function askSameBones(read,items,said){
  for(const [k,p] of read.parts.entries()){
    if(p.options.filter(o=>o.from).length<2) continue;
    const says=o=>items.map((x,i)=>x.pick[k]===o?x.pick.filter((_,j)=>j!==k).join()+said[i]:null).filter(Boolean).join("\n"), list=[], by=new Map();
    p.options.forEach((o,i)=>{ const key=o.from?o.side+"\n"+says(i):null, had=key&&by.get(key); if(had) had.from=Object.assign({},had.from,{names:[...new Set([...had.from.names,...o.from.names])],like:[...(had.from.like||[]),o.from]}); else { const own=Object.assign({},o); if(key) by.set(key,own); list.push(own); } });
    if(list.length<p.options.length) return Object.assign({},read,{parts:read.parts.map((x,j)=>j===k?Object.assign({},p,{options:list}):x)});
  }
  return null;
}
// The same after the player has answered: only that reading is left.
const askPick=(read,part,option)=>({text:read.text,source:read.source,had:read.had,parts:read.parts.map((p,k)=>k===part?Object.assign({},p,{options:[p.options[option]]}):p)});

// ---------- in words ----------
function askQuestion(read,about){
  const {ask,entry,options,name}=read.parts[read.question], base=BASES[about.base], differ=f=>new Set(options.map(f)).size>1;
  if(ask==="base") return {text:`Is your ${askSaid(name)} a ${askSaid(askBase(about.base))}?`,labels:["Yes","No"]};
  if(ask==="bone" && options.filter(o=>o.from).length>1 && (new Set(options.filter(o=>o.from).map(o=>o.side)).size<options.filter(o=>o.from).length))
    return {text:"This plan uses more than one bone. Which one did the unrevealed mod come from?",labels:options.map(o=>`${differ(o=>o.side)?askCap(o.side)+": ":""}${o.from?o.from.names.join(" or "):o.outside?"another one":"this plan's bone"}`).map(askCap)};
  if(ask==="bone") return {text:"Did the unrevealed mod come from the bone and the omens that this plan uses?",labels:options.map(o=>`${differ(o=>o.side)?askCap(o.side)+": ":""}${o.outside?"no, from another one":"yes"}`).map(askCap)};
  if(ask==="under") return {text:`Which ${entry.side||"mod"} did you put the Upgrading Forgemark on?`,labels:options.map(o=>o.label)};
  if(ask==="side" || differ(o=>o.side) && !differ(o=>askMod(base,o).name)) return {text:`Is ${askSaid(entry.text)} a prefix or a suffix?`,labels:options.map(o=>askCap(o.side))};
  if(!differ(o=>o.id)) return {text:`Which tier is ${askSaid(entry.text)}? Hold Alt over the item in the game to see it.`,labels:options.map(o=>{ const t=askMod(base,o).tiers[o.ti]; return `${t.t}: ${t.val}`; })};
  return {text:`Which mod is ${askSaid(entry.text)}?`,labels:options.map(o=>{ const m=askMod(base,o), t=m.tiers[o.ti]; return `${m.tiers.length>1?t.t+": ":""}${t.val}${m.essOnly?` (only from ${m.ess[0].n})`:m.des?" (desecrated)":""}`; })};
}
// A modifier of the item as the text has it, without the ranges, and what is known of it.
const askPlain=entry=>entry.text.replace(/(\d)\([^)]*\)/g,"$1");
// (What is still open here makes no difference to the answer; it is not made out to be known.)
function askTold(base,{entry,options},about){
  const [o]=options, open=options.length>1; if(o.unrevealed) return `an unrevealed desecrated ${entry.side||"mod"}${open||o.outside||about.conditional?"":", from this plan's bone"+(o.from?` (${o.from.names.join(" or ")})`:"")}`;
  if(o.unknown) return `${askPlain(entry)} (${[o.side,o.fractured?"fractured":"",o.crafted?"crafted":"",o.desecrated?"desecrated":"","not known to the planner"].filter(Boolean).join(", ")})`;
  if(!o.id) return `${entry.text}${open?"":o.name?` on ${o.name}`:o.other?" on another mod":""}`;
  const m=askMod(base,o), t=m.tiers[o.ti], more=[open?"tier not clear":m.tiers.length>1?t.t:"",o.fractured?"fractured":"",o.crafted?"crafted":"",m.des||o.des?"desecrated":"",!o.fractured&&options.every(x=>about.targets.some(t=>t.lock && t.id===x.id && t.type===x.side && x.ti<=t.ti))?"still to be fractured":"",open||base.jewel?"":`level ${tierLevel(m,o.ti,o.crafted)}`,
    o.old&&!open?`the numbers from before patch 1.0.1; a Divine Orb brings ${(ranges=>ranges.length===1?ranges[0]:t.val)(t.val.match(/[\d.]+(?:–[\d.]+)?/g)||[])}`:"",o.other?"the game shows other numbers than the planner has":""].filter(Boolean).join(", ");
  return askPlain(entry)+(more&&` (${more})`);
}
// The item as it was read, for the player to see: what counts for the goal, and what else is on it.
function askSeen(read,about){
  const base=BASES[about.base], yours=[], others=[]; for(const p of read.parts.concat(read.had)) if(p.entry)
    (p.options.every(o=>o.id && about.targets.some(t=>t.id===o.id && t.type===o.side && o.ti<=t.ti))?yours:others).push(askTold(base,p,about));
  const {rarity,runes}=read.text; return `${askCap(rarity)} item${runes.length?` with ${askRunes(runes)}`:""}. ${yours.length?`Yours: ${yours.join("; ")}. `:rarity==="normal"?"":"None of your mods is on it. "}${others.length?`Also on it: ${others.join("; ")}.`:rarity==="normal"?"":"Nothing else is on it."}`;
}
// The modifiers of the item with their readings, in the order in which planStepFor names them; and the words for one of them.
const askOn=read=>read.parts.map((p,k)=>[p,p.options[read.pick[k]]]).filter(([,o])=>o.side), askNamed=read=>{ const on=askOn(read); return k=>askSaid(askPlain(on[k][0].entry)); };
// Why this step: what the omen takes or the mark goes on, by the item's own modifiers; else what the cards say; and what is still to do.
function askWhy(read,about,card){
  const {answer:a}=read, base=BASES[about.base], p=a.position, on=askOn(read), named=askNamed(read), lines=[];
  if(p.dead) return about.targets.some(t=>t.lock)?"The plan gives this item up: a mod you need is gone for good, or the wrong mod is fractured.":"The plan gives this item up: a mod you need is gone for good, or a fractured one is in the way.";
  if(a.goes){
    const mine=k=>about.targets.some(t=>t.id===on[k][1].id && t.type===on[k][1].side && on[k][1].ti<=t.ti), own=a.levels.filter((l,k)=>l!=null && !on[k][1].fractured && mine(k)), risk=a.goes.filter(mine), {length:n}=a.goes;
    lines.push(`The omen makes the orb take the mod with the lowest level. On your item that is ${a.goes.map(named).join(" or ")} (${n>2?"all ":n>1?"both ":""}level ${a.levels[a.goes[0]]}).${risk.length?` You want ${pvJoin(risk.map(named))}, so this can go wrong.`:own.length?` Your own mods that could go are all level ${Math.min(...own)} or higher.`:""} With the omen on, hold the orb over the item and the game marks the mod that will go. If it marks one of yours, stop.`);
  } else {
    if(a.on!=null) lines.push(`Put it on ${named(a.on)}.`);
    lines.push(pvWhy(card));
  }
  const get=p.missing.concat(p.blocked), go=p.toRemove, lock=p.toFracture||[]; if(!PV_AGAIN[card.kind]) lines.push(get.length?`Still to get: ${pvJoin(get)}.`:"",lock.length?`Still to be fractured: ${pvJoin(lock)}.`:"",go.length?`Still to go: ${pvJoin(go)}.`:"");
  return lines.filter(Boolean).join(" ");
}

// ---------- on the page ----------
// The box. It stays; what the plan says to the last item that was pasted comes under it (askHTML).
const askBoxHTML=()=>`<div class="askbox"><label for="askitem"><b>After every step: copy your item in the game (Ctrl+C) and paste it here.</b> You get the one next step for exactly that item. The next paste replaces it.</label>
    <textarea id="askitem" class="search" rows="2" spellcheck="false" autocomplete="off" placeholder="Paste your item (Ctrl+V)"></textarea><div id="askanswer" aria-label="Your next step" role="status" aria-live="polite"></div></div>`;
const askLine=(text,cls="why")=>text?`<p${cls&&` class="${cls}"`}>${text}</p>`:"", askCard=(title,body,cls)=>`<div class="asked step${cls?" "+cls:""}"><div><h4>${title}</h4>${body}</div></div>`;
// What the plan says to the item as it was read (more: what goes under it).
function askSays(read,about,more=""){
  const {answer:a}=read, line=askLine, esc=escapeHTML, q=a.quality, has=q?`${q.pct}% quality (${q.name||q.tag} Modifiers)`:"";
  // The quality that is on the item (planStepFor): counted where the item is finished with it, else left out, and said either way.
  if(q) more=(q.counted?line(esc(`This counts the ${has} on your item.`))
    :line(esc(q.fewer?`Your item has ${has} on it already, so it takes fewer catalysts than the price here counts.`:q.fewer===false?`Your item has ${has} on it. These catalysts put their own kind in its place.`
      :`Your item has ${has} on it already. The plan doesn't count it, and its cost is with all the catalysts: what a step leaves of the quality on an item is not documented.`)))+more;
  if(a.outside==="reveal") return askCard("Reveal the desecrated mod first",line("That costs nothing at the Well of Souls, and before it nobody can say what the mod is. Then copy the item again and paste it here.","")+more);
  if(a.outside) return askCard("This plan has no step for your item",line(esc(a.outside==="runes"?`It isn't made for an item with ${askRunes(read.text.runes)} in it, so it can't say what is best here.`
    :a.outside==="blocks"?`${askNamed(read)(a.by)} keeps ${pvJoin(a.blocks)} off your item, because an item can't have both. The plan doesn't go into that, so it can't say what is best here.`
    :a.outside==="stranger"?`It has a mod that the planner doesn't know, ${askNamed(read)(a.by)}, and this plan was not made for an item with it. A new plan from this item keeps that mod as it is.`
    // (had: a plan that stops before the bone, and the wanted desecrated mod is on the item already with something still to do. No step of this plan reckons with that mod.)
    :a.outside==="had"?"Your item already has the desecrated mod you want, and something else is still to do. This plan was made for an item without that mod, so its steps could take it off. It can't say what is safe here."
    :"It never comes to an item like this one, so it can't say what is best here."),"")+more);
  // (ruined: with one item only, where the plan can do nothing more for it, planStepFor.)
  if(a.ruined) return askCard("Your item is ruined",line(a.dead?"A mod you need is gone for good, or one you can't keep is fractured. Nothing can finish this item any more.":"The plan gives this item up: nothing is sure to finish it any more.","")+line("You have only this one, so the plan ends here.")+more,"asked-ruined");
  // (Catalysts are the last step: with a plan that stops before the bone they are left for after it.)
  if(a.done && a.catalysts && read.had.length) return askCard("Only the catalysts are left",line(`Use ${a.catalysts.tool} until the item has ${a.catalysts.percent}% quality. Then it has everything you asked for.`,"")+more);
  if(a.done){ const left=about.conditional&&!read.had.length; return askCard(left?"The part this plan covers is finished":"Finished",line(left?"Every ordinary mod you want is on it. What is left is your desecrated mod: this plan stops before it, because no reveal chance was typed."+(a.catalysts?` Don't use catalysts yet. They go on last: after the bone, use ${a.catalysts.tool} until the item has ${a.catalysts.percent}% quality.`:""):"Your item has everything you asked for. Stop here.","")+more,"asked-done"); }
  // (a.marks: a Reforge of several marks where what comes of them all could not be worked out for this very item: said, with no number.)
  const card=planCards({steps:[Object.assign({chance:1,results:[]},a)]})[0], results=a.marks?esc(`One Reforge turns all ${a.marks} marks on your item. The planner can't work out what comes of them all together on this very item, so it gives no chances here. Reforge it, then copy the item and paste it again.`)
    :PV_AGAIN[card.kind]||card.results.length===1&&pvReason(card)?"":`Then: ${pvResults(card).map(t=>esc(t.replace(/back to this card$/,"an item like this one again"))).join(" · ")}`;
  return askCard(`${esc(pvStep(card))} <span class="price">${costDisp(card.price)}</span>`,pvRiskHTML(card)+line(esc(askWhy(read,about,card)))+line(results)+pvUnsure(card).map(t=>line(`<b>⚠ Not confirmed in game:</b> ${esc(t)}`,"unsure")).join("")+more);
}
// finish: the page can plan from an item (not from a jewel).
function askHTML(read,about,finish){
  const line=askLine, box=askCard, esc=escapeHTML;
  const has=k=>read.text&&read.text.mods.some(m=>m[k]), offer=!finish?"":has("mark")?line("The planner can't plan from an item with a Forgemark on it."):has("unrevealed")?line("To plan from this item, reveal its desecrated mod first."):`<p><button class="btn sm askfinish" type="button">Plan from this item</button> <span class="legend">You get a new plan for this item, for the same mods. You can go back to this one.</span></p>`;
  if(read.problem) return box(esc(read.title),line(esc(read.problem),"")+(read.offer?offer:""));
  if(read.question!=null){ const q=askQuestion(read,about); return box("One question first",line(esc(q.text),"")+`<p class="askoptions">${q.labels.map((l,i)=>`<button class="btn sm ghost askoption" type="button" data-n="${i}">${esc(l)}</button>`).join(" ")}</p>`); }
  return askSays(read,about,(read.answer.outside&&read.answer.outside!=="reveal"?offer:"")+line(`<b>Read from your item:</b> ${esc(askSeen(read,about))}`,"legend"));
}
