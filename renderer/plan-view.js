/* The planner's answer on the page: the order craft-solver.js worked out, as cards, with its shopping list.
 * Loaded after craft-solver.js. No DOM access: it turns a solved craft into HTML. */

const pvChance=x=>x>=0.995?"100%":x<0.005?"under 1%":Math.round(x*100)+"%";
const pvBig=x=>x[0].toUpperCase()+x.slice(1);
const pvJoin=list=>list.length<2?list.join(""):list.slice(0,-1).join(", ")+" and "+list[list.length-1];
// When the item is finished, in the player's words.
function planStop(plan){
  const g=plan.goal||{}, some=g.wanted>g.atLeast;
  const have=some?`at least ${g.atLeast} of your ${g.wanted} mods are on${g.must&&g.must.length?`, including ${pvJoin(g.must)}`:""}`:"every mod you want is on";
  return `Stop when ${have}${g.leftovers?". Extra mods can stay.":" and nothing else is."}`;
}
// What else is on the item, as a player would say it. named: which of your mods a mod is in the way of. short: those of
// your mods that the item has exactly one tier too low (pvShort).
function pvExtras(p,named,short){
  const out=[], many=(n,one,more)=>n===1?one:`${n} ${more}`;
  if(p.unrevealed) out.push("an unrevealed desecrated mod");
  if(p.abyssalMark) out.push(`the Mark of the Abyssal Lord (a ${p.abyssalMark})`);
  for(const side of ["prefix","suffix"]) for(const [grade,n] of Object.entries(p.marks?p.marks[side]:{})) if(n){
    const mark=(grade==="plain"?"":pvBig(grade)+" ")+"Forgemark"; out.push(many(n,`a ${mark} in place of a ${side}`,`${mark}s in place of ${side}es`));
  }
  for(const name of p.marks&&p.marks.upgrading||[]) out.push(`an Upgrading Forgemark on ${name}`);
  if((p.toRemove||[]).length) out.push(`${pvJoin(p.toRemove)} (marked to remove)`);
  if(named) for(const b of p.blockers) out.push(b.blocks.length===1&&short&&short.has(b.blocks[0])?`a mod one tier short of ${b.blocks[0]}`:many(b.count,"a mod","mods")+` in the way of ${pvJoin(b.blocks)}`);
  else if(p.blockers.length) out.push(many(p.blockers.reduce((n,b)=>n+(b.count||1),0),"1 mod in the way of one you want","mods in the way of ones you want"));
  for(const side of ["prefix","suffix"]){
    const o=p.others[side], kinds=["crafted","desecrated","fractured"].filter(k=>o[k]), n=o.plain+kinds.reduce((sum,k)=>sum+o[k],0);
    if(n) out.push(`${n} other ${side}${n>1?"es":""}${kinds.length?` (${n===1?kinds[0]:pvJoin(kinds.map(k=>o[k]+" "+k))})`:""}`);
  }
  return out.length?pvJoin(out):"nothing else";
}
// Which of your mods an item has exactly one tier too low. The search tells such an item apart, because an Upgrading
// Forgemark can lift that mod, but its position does not say so. The words of the step and of the results that lead to
// the item do. Returns item id -> names.
function pvShort(plan){
  const at=new Map(plan.steps.map(s=>[s.id,s.position])), short=new Map(), has=(id,n)=>short.has(id)&&short.get(id).has(n), add=(id,n)=>{ if(!short.has(id)) short.set(id,new Set()); short.get(id).add(n); };
  for(const s of plan.steps){ const on=/ on the tier just below (.+)$/.exec(s.step||""); if(on) add(s.id,on[1]); }
  for(let grew=true;grew;){ grew=false;
    for(const s of plan.steps) if(!PV_AGAIN[s.kind]) for(const r of s.results||[]) for(const b of (at.get(r.to)||{}).blockers||[]){ const n=b.blocks[0];
      if(b.blocks.length===1 && !has(r.to,n) && (r.what.includes(`a tier of ${n} that is one too low`) || has(s.id,n) && !r.what.includes(n))){ add(r.to,n); grew=true; } } }
  return short;
}
// A plan with Omen of Whittling goes by the levels of the mods nobody asked for: {from, below}, null for no such end; with
// several on a side, of the highest one there. The levels that these items cover together, or nothing when that is all.
function pvCover(ranges){
  const low=r=>r.from==null?-Infinity:r.from, high=r=>r.below==null?Infinity:r.below, out=[];
  for(const r of [...ranges].sort((a,b)=>low(a)-low(b))){ const last=out[out.length-1]; if(last && low(r)<=high(last)){ if(high(r)>high(last)) last.below=r.below; } else out.push({from:r.from,below:r.below}); }
  return out.some(r=>r.from==null && r.below==null)?[]:out;
}
function pvLevels(positions){
  const say=(r,one)=>r.from==null?`${one?"":"all "}below ${r.below}`:r.below==null?`${one?"":"one at "}${r.from} or higher`:`${r.from} to ${r.below-1}`, told=(list,one)=>pvCover(list).map(r=>say(r,one)).join(" or ");
  if(positions.every(p=>p.unwantedLevel)){ const text=told(positions.map(p=>p.unwantedLevel),true); return text&&"mod level "+text; }
  if(!positions.every(p=>p.unwantedLevels)) return "";
  // Several unwanted mods: a level per side. With every mix of the two sides there, each side is told on its own; else the
  // mixes are listed. (A side with a single one is told as such. Of a mod marked to remove the side is not known.)
  const sides=["prefix","suffix"].filter(x=>positions.some(p=>p.unwantedLevels[x])), key=(p,x)=>JSON.stringify(p.unwantedLevels[x]||null);
  const single=x=>positions.every(p=>!(p.toRemove||[]).length && p.others[x].plain+p.blockers.reduce((n,b)=>n+(b.side===x?b.count:0),0)===1);
  const both=list=>{ const parts=sides.map(x=>[single(x)?x:x+"es",told(list(x),single(x))]).filter(([,t])=>t); return parts.length>1&&parts[0][1]===parts[1][1]?parts[0][1]:parts.map(([x,t])=>sides.length>1?`${x} ${t}`:t).join(", "); };
  const mixes=new Map(positions.map(p=>[sides.map(x=>key(p,x)).join(),p.unwantedLevels])), whole=mixes.size===sides.reduce((n,x)=>n*new Set(positions.map(p=>key(p,x))).size,1);
  const text=whole?both(x=>positions.map(p=>p.unwantedLevels[x])):[...mixes.values()].map(l=>both(x=>[l[x]])).join("; or "); return text&&"mod levels: "+text;
}
// Every way in which the items of one card read: text -> the items that read so.
function pvWays(items,named,short){
  const ways=new Map(); for(const s of items){ const text=pvExtras(s.position,named,short.get(s.id)); if(!ways.has(text)) ways.set(text,[]); ways.get(text).push(s.position); }
  return ways;
}
// What else is on the items of each card (c.extras). Next to a card with the same heading every way is listed, with the mod
// levels where they decide: where two cards read the same without them, and for a single unwanted mod on and next to a card
// with Omen of Whittling (the plan uses it for a single one only). Without such a neighbour "anything else" will do for more
// than three (c.any).
function pvTellApart(cards,short){
  for(const c of cards){
    if(c.position.dead){ c.extras=[]; continue; }
    const near=cards.filter(x=>x!==c && !x.position.dead && pvItem(x)===pvItem(c)), shared=(text,named)=>near.some(x=>pvWays(x.items,named,short).has(text)), omen=[c,...near].some(x=>pvUses(x,"omen:whittle"));
    let named=true, ways=[...pvWays(c.items,true,short)];
    if(ways.length>3){ const brief=[...pvWays(c.items,false,short)]; if(!brief.some(([text])=>shared(text,false))){ named=false; ways=brief; } }
    c.extras=ways.map(([text,positions])=>{ const level=shared(text,named)||omen&&positions.every(p=>p.unwantedLevel)?pvLevels(positions):""; return level&&text.endsWith(")")?`${text.slice(0,-1)}, ${level})`:level?`${text} (${level})`:text; });
    c.any=!near.length && c.extras.length>3;
  }
  return cards;
}
const pvAlsoText=c=>c.any?"anything else":c.extras.join(", or ");
// How an item gets to where nothing can finish it any more, from the results that lead there. (The engine keeps no more of
// such an item than that.)
const pvLost=what=>/^loses /.test(what)?`${what.slice(6)} is gone and can't be put back`:/modifier that has to go$/.test(what)?"a mod you can't keep is fractured, so it stays for good":what;
// Positions that show the same wanted modifiers and call for the same step are one card: the player reads
// "none of your mods > start over" once, not once for every kind of miss.
function planCards(plan){
  const cards=new Map(), lost=new Set(plan.steps.filter(s=>s.position.dead).map(s=>s.id));
  for(const s of plan.steps){
    if(s.done || !s.step) continue;
    const p=s.position;
    if(p.dead){ const ways=new Set(plan.steps.flatMap(x=>x.results||[]).filter(r=>lost.has(r.to)).flatMap(r=>r.what.split(" / ")).map(pvLost));
      cards.set("dead",{position:p,step:s.step,kind:s.kind,ledger:s.ledger||{},price:s.price||0,weight:s.chance||0,toGo:s.toGo,results:[],merged:1,items:[s],lost:[...ways]}); continue; }
    // One Reforge turns every Forgemark. The engine takes them one by one; the items in between are never in a player's hand.
    if(s.kind==="reforge" && (p.fractured.length || p.others.prefix.fractured || p.others.suffix.fractured)) continue;
    const key=JSON.stringify([p.rarity,p.on,p.fractured,p.crafted,p.pending>0,!!p.unrevealed,p.abyssalMark||"",p.runes||[],p.marks||null,s.step]);
    const c=cards.get(key), w=s.chance||0;
    if(!c) cards.set(key,{position:p,step:s.step,kind:s.kind,ledger:s.ledger||{},price:s.price||0,weight:w,toGo:s.toGo,results:s.results||[],merged:1,items:[s]});
    else {
      const total=c.weight+w; if(total>0) c.toGo=(c.toGo*c.weight+s.toGo*w)/total;
      c.weight=total; c.merged++; c.items.push(s);
    }
  }
  return pvTellApart([...cards.values()],pvShort(plan)).map(c=>Object.assign(c,{unsure:[...new Set(c.items.flatMap(s=>s.unconfirmed||[]))]}));
}
function pvItem(c){
  const p=c.position; if(p.dead) return "An item that can't be finished any more";
  const rarity=pvBig(p.rarity), runes=(p.runes||[]).length?`; ${escapeHTML(pvJoin(p.runes))} socketed`:"";
  if(p.rarity==="normal") return "A fresh Normal base"+runes;
  if(p.pending>0) return `${rarity} item, partway through an Orb of Alchemy`+runes;
  const mark=n=>escapeHTML(n)+(p.fractured.includes(n)?" (fractured)":p.crafted.includes(n)?" (crafted)":"");
  return `${rarity} item with ${p.on.length?pvJoin(p.on.map(mark)):"none of your mods"}${runes}`;
}
// The two ways to give an item up: a step of the player's, not a currency.
const PV_AGAIN={restart:"Start over on a fresh base",rebuy:"Start over: buy another one like the item you started with"};
const pvUses=(c,key)=>key in c.ledger, pvWords=c=>c.items.flatMap(s=>s.results||[]).map(r=>r.what);
// The sides on which the Mark of the Abyssal Lord can land.
const pvMarkSides=c=>["prefix","suffix"].filter(x=>pvWords(c).some(w=>w.endsWith("the Mark of the Abyssal Lord as a "+x)));
const pvRune=c=>(Object.keys(c.ledger).find(k=>k.startsWith("rune:"))||"").slice(5);
// What to do, as a sentence. A reveal and a reforge are things you do at a place, not things you use up.
const pvStep=c=>PV_AGAIN[c.kind]||(c.kind==="reveal"||c.kind==="reforge"?pvBig(c.step):c.kind==="socket"?`Use ${ORBS.artificer.n} to add a socket, then put ${pvRune(c)} in it`:"Use "+c.step);
// A step that is taken while a desecrated mod is still unrevealed, and whether it can take that mod.
const pvWaits=c=>!!c.position.unrevealed && !PV_AGAIN[c.kind] && c.kind!=="reveal" && c.kind!=="reforge";
const pvTakesHidden=c=>pvWords(c).some(w=>w.includes("Unrevealed Desecrated"));
// Why a step is there, where its name does not say it: what the omen, the Mark, a rune or a Forgemark does here.
function pvReason(c){
  const p=c.position; if(p.dead) return "";
  if(pvUses(c,"omen:whittle")){
    // The one mod nobody asked for, as the card calls it; in general where the items on the card differ in it.
    const names=new Set(c.items.map(({position:q})=>q.toRemove.length?`“${q.toRemove[0]}”`:q.blockers.length?`the mod in the way of ${pvJoin(q.blockers[0].blocks)}`:`the other ${q.others.prefix.plain?"prefix":"suffix"}`));
    const gone=names.size===1?[...names][0]:"the one mod you don't want", tops=c.items.map(s=>(s.position.unwantedLevel||{}).below), top=tops.some(x=>x==null)?null:Math.max(...tops);
    const mine=p.on.some(n=>!p.fractured.includes(n));
    return `The omen makes the orb take the mod with the lowest level. Here that is ${gone}: `+(top==null||!mine?"it is the only one that can go.":`its level is below ${top}, and your mods that could go are all level ${top} or higher.`)
      +" With the omen on, hold the orb over the item and the game marks the mod that will go. If it marks one of yours, stop.";
  }
  if(pvUses(c,"ess:"+ABYSS_ESSENCE)){
    const goes=pvUses(c,"omen:sin_cryst")?"prefix":pvUses(c,"omen:dex_cryst")?"suffix":"mod", on=pvMarkSides(c);
    return `One ${goes} goes at random. In its place the item gets “Bears the Mark of the Abyssal Lord”, ${on.length===1?`as a ${on[0]}`:"as a prefix or a suffix, half and half"}. The next bone turns that Mark into a desecrated mod.`;
  }
  if(c.kind==="desecrate" && p.abyssalMark) return pvWords(c).some(w=>/not asked for/.test(w))
    ?`The Mark is on the wrong side for your mod. The bone turns it into a desecrated ${p.abyssalMark} you didn't ask for.`
    :`The bone takes the Mark away and puts an unrevealed desecrated ${p.abyssalMark} in its place. It needs no free slot and no Necromancy omen.`;
  if(c.kind==="socket"){
    const serles=pvRune(c)===AUGMENT_RUNES.serles;
    return `The item can then hold ${serles?"one more suffix":"a second crafted mod, the kind essences give"}. The rune stays in for good.${serles?" Players say you can wear only one item with it.":""} If your item has a free socket, leave out the ${ORBS.artificer.n}.`;
  }
  if(c.kind==="mark" && Object.values(MARK_TOOLS).some(g=>g.upgrading && pvUses(c,"mark:"+g.upgrading))) return "At the Reforge this mod comes back one tier better and fractured, so nothing can remove it any more.";
  if(c.kind==="reforge"){
    const kept=p.marks&&p.marks.upgrading||[], rolled=["prefix","suffix"].some(x=>p.marks && Object.values(p.marks[x]).some(n=>n>0));
    return [kept.length?`${pvJoin(kept)} ${kept.length>1?"come":"comes"} back fractured, so nothing can remove ${kept.length>1?"them":"it"} any more.`:"",
      rolled?`Each ${kept.length?"other ":""}Forgemark turns into a new random mod that is fractured: it stays for good.`:""].filter(Boolean).join(" ");
  }
  return "";
}
const pvWhy=c=>[pvWaits(c)?`Don't reveal the desecrated mod yet. ${pvTakesHidden(c)?"This can take it away, and then the reveal would have been wasted.":"If this goes wrong, the reveal would have been wasted."}`:"",pvReason(c)].filter(Boolean).join(" ");
// What a step rests on that nobody has confirmed in the game, by the engine's codes (steps[].unconfirmed). Always shown: a
// code that is not in this list still gets a line.
const PV_UNSURE={
  forgemark:()=>"that the new mod comes on the side of the mod you marked, and with the usual odds.",
  essence_level:c=>`that ${(Object.keys(c.ledger).find(k=>k.startsWith("ess:"))||"ess:an essence").slice(4)} works on an item whose level is too low for its mod. One player saw a Greater Essence do that in patch 0.5. To plan without it, untick “Allow essences above my item's level”.`,
  upgrade_level:()=>"that the better tier can be one your item's level is too low for. Players say it can.",
  abyss_mark:c=>c.kind==="desecrate"?"that the desecrated mod comes on the Mark's side, and that the reveal then offers yours as often as you typed."
    :pvMarkSides(c).length>1?"that the bone's mod comes on the side the Mark is on."
    :"that the Mark goes to the side with room when the other side is full, and that the bone's mod then comes on that side. Players say the game may refuse the essence here and take it on another try.",
  two_runes:()=>"that one item can hold both Serle's Triumph and Astrid's Creativity.",
  emotion_side:()=>"which mod goes when the new mod's side is full. The plan takes it to be one from that side, as a player's guide says.",
  before_reveal:c=>"that this works before the desecrated mod is revealed"+(pvTakesHidden(c)?", and that it can take that mod too. One player saw an essence do that.":". So far there is only one player's report, of an essence."),
  whittle_level:()=>"that a crafted or desecrated mod counts with its own level, and that the omen skips a fractured one. So check the mod the game marks before you click.",
};
const pvUnsure=c=>c.unsure.map(code=>PV_UNSURE[code]?PV_UNSURE[code](c):`part of this step (${code}). The notes under the plan say more.`);
// What can come out of the step on a card of one item, likeliest first. Results that read the same are told once, with their
// chances together; one that leads back to the same item (a mod goes and its like comes) says so.
function pvResults(c){
  const by=new Map(); for(const r of c.results){ const what=r.to===c.items[0].id?"back to this card":r.what.replace(/ \/ /g,", or "); by.set(what,(by.get(what)||0)+r.chance); }
  return [...by].sort((a,b)=>b[1]-a[1]).slice(0,5).map(([what,chance])=>`${pvChance(chance)} ${what}`);
}
const pvMarks=p=>p.marks?(p.marks.upgrading||[]).length+["prefix","suffix"].reduce((n,x)=>n+Object.values(p.marks[x]).reduce((a,b)=>a+b,0),0):0;
// Results are exact for one position; a merged card has several, so it only says what comes next. A Reforge of several
// Forgemarks has more to it than the one the engine takes first. One certain result that the reason tells is not said twice.
const pvOneResult=c=>c.merged===1 && !PV_AGAIN[c.kind] && c.results.length>0 && !(c.results.length===1 && pvReason(c)) && !(c.kind==="reforge" && pvMarks(c.position)>1);
// What tells the item on a card, next to its heading. (There is nothing to say of a fresh base.)
const pvTell=c=>c.position.dead?(c.lost.length?`You get here when ${c.lost.length>4?"a mod you need is gone for good, or one you can't keep is fractured":c.lost.join(", or when ")}`:"")
  :c.position.pending>0||c.position.rarity==="normal"&&pvAlsoText(c)==="nothing else"?"":`Also on it: ${pvAlsoText(c)}`;
function planCardHTML(c,n){
  const line=(text,cls)=>text?`<p class="${cls||"why"}">${text}</p>`:"";
  return `<div class="step"><div class="num">${n}</div><div><h4>${pvItem(c)}</h4>${line(pvTell(c)&&escapeHTML(pvTell(c))+".")}
    <p><b>${escapeHTML(pvStep(c))}</b> <span class="price">${costDisp(c.price)}</span></p>${line(escapeHTML(pvWhy(c)))}${line(pvOneResult(c)?`Then: ${pvResults(c).map(escapeHTML).join(" · ")}`:"")}${
    pvUnsure(c).map(text=>line(`<b>⚠ Not confirmed in game:</b> ${escapeHTML(text)}`,"unsure")).join("")}</div></div>`;
}
// What an average craft uses up. The numbers are the plan's own (how many of each tool a finished craft uses on average,
// starting over included), so the list always adds up to the plan's cost. The first base or item is not part of either.
const PV_RARE=0.05;   // a tool that fewer than one craft in twenty needs is only named
const PV_SOURCE={manual:["","your price"," ✏️"],live:["","live price",""],unit:["","the unit prices are measured in",""],
  builtin:[" na",`built-in estimate from ${FALLBACK_DATE}`," est."],guess:[" na","no price available: rough guess"," ?"],unknown:[" na","unknown source"," est."]};
const PV_ICON={omen:"🃏",ess:"🟢",bone:"🦴",rune:"🔷",mark:"🔨"};
function planShoppingHTML(plan,basePrice,startPrice){
  const counts=Object.assign({},plan&&plan.expectedCounts), fresh=solverToolName(NEW_BASE), same=solverToolName(SAME_ITEM), bases=counts[fresh]||0, again=counts[same]||0;
  delete counts[fresh]; delete counts[same];
  const tools=pricedTools(), used=Object.entries(counts).filter(([,n])=>n>0).sort((a,b)=>b[1]-a[1]); if(!used.length && !bases && !again) return "";
  // (Pricing a tool can note it as unpriced for the older recipe's own warning; that note is kept out of it.)
  return solverApart(()=>{
    let stock=0; const rows=[], rare=[];
    for(const [name,n] of used){
      const key=name===ORBS.exalt.n?"orb:exalt":tools.get(name)||"orb:", kind=key.split(":")[0], unit=unitPrice(name,kind), qty=Math.ceil(n-1e-9), [cls,why,mark]=PV_SOURCE[priceSource(name)]||PV_SOURCE.unknown;
      if(n<PV_RARE){ rare.push(name); continue; }
      stock+=unit*qty;
      rows.push(`<label class="shopitem"><input type="checkbox"><span class="qty">×${qty.toLocaleString()}</span><span>${PV_ICON[kind]||(ORBS[key.slice(4)]||{}).e||"•"} ${escapeHTML(name)}</span><span class="price${cls}" title="${why}">≈ ${costDisp(unit*qty)}${mark}</span></label>`);
    }
    const found=(plan.steps[0].position||{}).rarity!=="normal", lots=[];      // the craft starts from an item, not from a fresh base
    const lot=(n,what,price,first)=>lots.push(`About <b>${(Math.ceil(n-1e-9)+(first?1:0)).toLocaleString()}</b> ${what}${first?", counting the first. After the first":""}: ≈ ${costDisp(price*n)} at your price of ${costDisp(price)} each.`);
    if(again>0) lot(again,"items like the one you start with",startPrice,true);
    if(bases>0) lot(bases,found?"fresh bases":"bases in all",basePrice,!found);
    const box=lots.length?`<div class="shoplist"><h4>🧱 Bases</h4>${lots.map(x=>`<p style="margin:0">${x}</p>`).join("")}</div>`:"";
    return box+`<div class="shoplist"><h4>🛒 Shopping list <span style="color:var(--muted);font-weight:400">— rough amounts to stock before you start</span></h4>${rows.join("")}
    ${rare.length?`<p class="legend" style="margin:8px 0 0"><b>Rarely needed</b> (fewer than 1 craft in 20): ${escapeHTML(pvJoin(rare))}.</p>`:""}
    <div class="shoptotal">${lots.length?"Together with the bases":"In all"}: ≈ <b>${costDisp(plan.expected)}</b> <span style="color:var(--muted);font-size:12.5px">on average, the same as the plan's cost · buying the rounded-up amounts in this list ≈ ${costDisp(stock)}</span></div>
    <p class="legend" style="margin-top:8px">Amounts are the average for one finished item, starting over included, rounded up. One craft can need far fewer or far more. ${priceSourceNote(used.map(([name])=>name))}</p></div>`;
  });
}
const PV_LONGER='<button class="btn sm ghost" type="button" id="searchlonger">⏳ Search longer (up to a minute)</button>';
// The tools a plan had to do without, and the way to type a price for them.
const pvSkipped=names=>names.length?`<p class="legend"><b>Skipped because there's no price:</b> ${escapeHTML(pvJoin(names))}. Add one under My prices to include it. <button class="btn sm ghost typeprices" type="button">✏️ Type prices</button></p>`:"";
// view: {plan, sim, check} from solverForPage. options: {basePrice, startPrice, finish, runes, longer}. runes: the names a craft
// may socket whenever that is cheaper (the engine only names one without a price when the item cannot do without it).
// longer: the page can search again with more time.
function planViewHTML(view,options){
  const {plan,sim}=view, o=options||{}, hasBase=Number.isFinite(o.basePrice)&&o.basePrice>=0, whittling=plan.whittling||{};
  const bought=Number.isFinite(o.startPrice);
  const cards=planCards(plan), done=planStop(plan), spread=sim&&sim.completed&&sim.allFinished&&sim.standardError>0?2*sim.standardError:null, verdict=(view.check||{}).verdict;
  const check=!sim||!sim.completed?"Not played out.":sim.allFinished
    ?`Checked by playing it ${sim.completed} times: ${costDisp(sim.mean)} on average${spread?`, give or take ${costDisp(spread)}`:""}.${verdict==="within-chance"?" That is a bit off the plan's number, but no more than luck explains.":""}`
    :`Playing it out ran out of time (${sim.completed} of ${sim.trials} finished), so that check is incomplete.`;
  const warn=[], unsure=cards.filter(c=>c.unsure.length).length;
  if(verdict==="differs"||verdict==="unsound") warn.push(`<b>⚠ The check doesn't fit:</b> ${escapeHTML(view.check.note)}`);
  if(plan.oddsBasis==="placeholder") warn.push("<b>⚠ The odds for this base aren't known.</b> Use the steps, not the costs.");
  if(unsure) warn.push(`<b>⚠ Not confirmed in game:</b> ${unsure} of the ${cards.length} cards below ${unsure>1?"rest":"rests"} on something nobody has confirmed. ${unsure>1?"Each of them says":"It says"} what.`);
  if(plan.guessedPrices.length) warn.push(`<b>⚠ Rests on a guess:</b> no price for ${escapeHTML(pvJoin(plan.guessedPrices))}.`);
  if(plan.builtinPrices.length) warn.push(`<b>⚠ Old prices:</b> ${escapeHTML(pvJoin(plan.builtinPrices))} from the built-in list of ${FALLBACK_DATE}. Press Get prices.`);
  const thin=sim&&sim.completed?thinPrices(sim.counts):[];
  if(thin.length) warn.push(`<b>⚠ Few trades:</b> ${escapeHTML(pvJoin(thin.slice(0,4).map(x=>`${x.name} (about ${x.traded} sold)`)))}. Prices like that can be way off. Check the in-game Currency Exchange, then type what you see under My prices.`);
  const least=whittling.atBest!=null?costDisp(whittling.atBest):null, more=whittling.tooLarge||!plan.converged;
  if(whittling.tooLarge) warn.push(`<b>⚠ ${OMENS.whittle.n} wasn't tried:</b> this craft needs more time for that. The omen could make it cheaper${least?`, but not below ${least}`:""}.`);
  if(!plan.converged) warn.push(`<b>⚠ Stopped early:</b> this plan works, but a ${whittling.narrow&&least?`cheaper one may exist, though not below ${least}`:"much cheaper one may exist"}.`);
  if(more&&o.longer) warn.push(PV_LONGER+" Worth it before you spend anything.");
  const large=[plan.marksPerItem===0?"Forgemarks":"",plan.abyss===false?ABYSS_ESSENCE:"",plan.runesDropped?"runes":""].filter(Boolean);
  if(large.length) warn.push(`<b>⚠ Left out:</b> ${pvJoin(large)}. With ${large.length>1?"them":"that"} this craft is too big to work out.`);
  if(plan.conditional) warn.push("<b>⚠ The desecrated mod isn't in this cost.</b> Type your guess for the reveal chance to include it.");
  // (The engine's note prices a bone with its Necromancy omen, and Omen of Light for a miss. A plan can do without either.)
  const des=plan.desecration, has=name=>plan.tools.includes(name);
  if(des) warn.push(`<b>🦴 Desecration:</b> ${escapeHTML(!des.inPlan?des.note:`your desecrated mod is in this plan, at the chance you typed: ${+(100*des.chance).toFixed(2)}% that one reveal offers it. That number is yours, not the game's.`
    +(des.tryWith&&[OMENS.sin_necro.n,OMENS.dex_necro.n].some(has)?` Each try costs ${costDisp(des.perTry)} (${des.tryWith}).`:"")+(des.undoWith&&has(OMENS.ab_light.n)?` Clearing a miss costs ${costDisp(des.undo)} (${des.undoWith}).`:""))}`);
  if(cards.some(c=>pvUses(c,"omen:whittle")||/mod level/.test(pvAlsoText(c)))) warn.push("<b>Mod levels:</b> some cards go by the level of a mod. The tier lists above show it as “ilvl”.");
  if(o.finish){ if(!bought) warn.push("<b>Tip:</b> if you can buy another item like this one, type what it costs. Buying again is often much cheaper than fixing a bad item."); }
  else if(!hasBase) warn.push("<b>Tip:</b> type what a new base costs, next to the prices above. Starting over is often much cheaper than fixing a bad item.");
  const left=[...new Set([...plan.leftOut,...(o.runes||[]).filter(n=>priceSource(n)==="guess")])].sort();
  return `<div class="simbox planview"><h4>Cheapest plan for this craft</h4>
    <div class="simgrid"><div class="simstat hl"><b>${costDisp(plan.expected)}</b><span>average cost, ${o.finish?"from the item you have":"start to finish (first base not counted)"}</span></div></div>
    <p class="legend">${check} Any one craft can cost much less or much more.</p>
    ${warn.map(w=>`<p class="legend planwarn">${w}</p>`).join("")}
    <p class="legend planwarn"><b>Goal:</b> ${escapeHTML(done.replace(/^Stop when /,"").replace(/^./,c=>c.toUpperCase()))}</p>
    <p style="margin:14px 0 0"><b>After every step, look at your item, find the card that matches, and do what it says.</b></p>
    ${cards.map((c,i)=>planCardHTML(c,i+1)).join("")}
    <p class="legend" style="margin-top:10px">These are the ${cards.length} situations you'll meet most often.${plan.steps.some(s=>s.done)?" "+escapeHTML(planStop(plan)):""}</p>
    ${pvSkipped(left)}<ul class="legend notes">${plan.caveats.map(x=>`<li>${escapeHTML(x)}</li>`).join("")}</ul></div>`;
}
// No plan. Where a price is all that is missing the page says which one, and where it was time (view.longer: there can be
// more of it) it offers a longer search. For the rest it has the engine's words.
function planNoneHTML(view){
  const plan=(view&&view.plan)||{}, left=[...(plan.leftOut||[])].sort(), box=(title,text)=>`<div class="simbox planview"><h4>${title}</h4><p>${text}</p>`;
  if(plan.detail==="needs_a_rune_without_a_price") return box("Your picks need a rune",`They only fit on one item with a rune in it, and there's no price for ${escapeHTML(pvJoin(left))}. Type what ${left.length>1?"they cost":"it costs"} under My prices and the plan will include ${left.length>1?"them":"it"}.`)
    +'<p><button class="btn sm ghost typeprices" type="button">✏️ Type prices</button></p></div>';
  const late=!!(view&&view.longer)&&plan.reason==="search-limited"&&plan.detail==="time";
  return (view&&view.html||"")+(left.length||late?`<div class="simbox planview">${pvSkipped(left)}${late?`<p>${PV_LONGER}</p>`:""}</div>`:"");
}
// The same cards as plain text, for the Copy steps button.
function planText(plan,title){
  const bare=h=>h.replace(/&lt;/g,"<").replace(/&gt;/g,">").replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&amp;/g,"&");
  const lines=[title,`Average cost: about ${costDisp(plan.expected)}. After every step, find the line that matches your item.`,""];
  planCards(plan).forEach((c,i)=>{
    const why=pvWhy(c);
    lines.push(`${i+1}. ${bare(pvItem(c))}${pvTell(c)&&` (${pvTell(c).replace(/^./,x=>x.toLowerCase())})`}: ${pvStep(c).replace(/^./,x=>x.toLowerCase())} (${costDisp(c.price)})`,...(why?["   "+why]:[]),...pvUnsure(c).map(text=>"   Not confirmed in game: "+text));
  });
  lines.push("",planStop(plan));
  return lines.join("\n");
}
// Base prices the user typed: {league:{baseId:{amount,unit}}}. Zero is allowed: a base can be free to its owner.
function baseProblem(amount,unit){
  if(!MANUAL_UNITS.includes(unit)) return "Pick Exalted, Chaos or Divine.";
  return typeof amount==="number" && Number.isFinite(amount) && amount>=0 && amount<=MANUAL_MAX?null:"Enter a base price of 0 or more.";
}
function cleanBases(saved){
  const out={};
  if(!saved || typeof saved!=="object") return out;
  for(const [lg,items] of Object.entries(saved)) if(items && typeof items==="object") for(const [id,m] of Object.entries(items))
    if(BASES[id] && m && !baseProblem(m.amount,m.unit)) (out[lg]=out[lg]||{})[id]={amount:m.amount,unit:m.unit};
  return out;
}
// In Exalted, or null when nothing usable was typed (null means the planner never starts over).
function basePriceExalted(entry,rates){
  if(!entry || baseProblem(entry.amount,entry.unit)) return null;
  const rate=entry.unit==="exalted"?1:rates&&rates[entry.unit];
  return Number.isFinite(rate)&&rate>0?entry.amount*rate:null;
}
