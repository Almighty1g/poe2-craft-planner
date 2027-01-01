/* The Practice tab: it draws what practice.js answers and passes the player's clicks on. Nothing here knows a crafting rule.
 * The first half makes HTML from plain data (tests/practice-page.test.cjs); the second half is the page itself. */

// ---------- drawing ----------
const pgCost=t=>t.unpriced&&t.unpriced.length?"no price":costDisp(t.price==null?t.cost:t.price);
const pgLines=(list,cls)=>(list||[]).map(x=>`<p${cls?` class="${cls}"`:""}>${escapeHTML(x)}</p>`).join("");
const pgUnsure=list=>(list||[]).map(x=>`<p class="unsure"><b>⚠ Not confirmed in game:</b> ${escapeHTML(x)}</p>`).join("");

// The item in hand, as the plan's side column draws one.
// look: {name, line} of the base in the game, where one is chosen or known (base-items.js): for show.
function pgItemHTML(view,look){
  const tag=t=>` <span class="ip-tag">${t}</span>`;
  const line=m=>`<div data-line="${view.mods.indexOf(m)}" class="ip-mod${m.desecrated||m.unrevealed?" ip-des":""}${m.wanted?" ip-mine":""}"><span class="ip-text">${m.wanted?'<span class="ip-tick" title="You want this one">✓</span> ':""}${escapeHTML(m.text)}${m.fractured?tag("fractured"):""}${m.crafted?tag("crafted"):""}${m.desecrated?tag("desecrated"):""}</span>${m.tier?`<span class="ip-tier">${escapeHTML(m.tier)}</span>`:""}</div>`;
  // (Each side with its count: how many a base holds is what makes a Penumbra Ring another craft than a plain one.)
  const part=side=>{ const on=view.mods.filter(m=>m.side===side), most=view.holds&&view.rarity==="rare"; return `${most||on.length?`<div class="ip-side">${side==="prefix"?"Prefixes":"Suffixes"}${most?` ${on.length} of ${view.holds[side]}`:""}</div>`:""}${on.map(line).join("")}`; };
  const rows=view.mods.length?part("prefix")+part("suffix"):"", n=(k,one,many)=>`${k} ${k===1?one:many}`, holds=view.holds&&view.rarity!=="rare"?`<div class="ip-level">Holds ${n(view.holds.prefix,"prefix","prefixes")} and ${n(view.holds.suffix,"suffix","suffixes")} as a Rare</div>`:"", more=[...(view.runes||[]),...(view.quality?[`${view.quality.percent}% quality (${view.quality.kind} mods)`]:[])];
  return `<div class="itempreview ip-${view.rarity}"><h4 class="ip-title">${view.finished?"Your finished item":view.ruined?"Your ruined item":view.stopped?"Ready for the bone":"Your practice item"}</h4>
    <div class="ip-head"><div class="ip-name">${escapeHTML(view.baseType||look&&look.name||view.base)}</div><div class="ip-level">${view.rarity[0].toUpperCase()+view.rarity.slice(1)} · Item level ${view.itemLevel}</div>${holds}</div>${look?ownLinesHTML(look.line):""}
    <div class="ip-body">${rows||'<div class="ip-none">No mods yet</div>'}${more.map(x=>`<div class="ip-none">${escapeHTML(typeof x==="string"?x:x.name||"")}</div>`).join("")}</div></div>`;
}
function pgSpentHTML(view){
  const {cost,unpriced,counts}=view.spent, few=counts.slice(0,8);
  return `<div class="shoplist"><h4>Spending</h4><p class="shoptotal"><b>${costDisp(cost)}</b> in ${view.steps} step${view.steps===1?"":"s"}. Nothing real was spent.</p>
    ${few.map(c=>`<div class="pgcount"><span class="qty">×${c.count}</span><span>${escapeHTML(c.name)}</span><span class="price">${c.price==null?"no price":costDisp(c.cost)}</span></div>`).join("")}
    ${counts.length>few.length?`<p class="legend">and ${counts.length-few.length} more kinds</p>`:""}${unpriced.length?`<p class="legend">Without a price, so not counted: ${escapeHTML(unpriced.join(", "))}.</p>`:""}</div>`;
}
// The plan's approach in a few lines, with the share of the cost that goes into each.
function pgOutlineHTML(outline){
  if(!outline) return ""; if(outline.wait) return '<div class="pgbox" id="pgoutline"><h3>The approach</h3><p class="legend">Working it out…</p></div>';
  if(!outline.lines||!outline.lines.length) return outline.none?`<div class="pgbox"><h3>The approach</h3><p>${escapeHTML(typeof outline.none==="string"?outline.none:"This plan has no outline.")}</p></div>`:"";
  return `<details class="pgbox" id="pgoutline" open><summary><h3>The approach</h3></summary><ol>${outline.lines.map(l=>`<li>${escapeHTML(l.text)}${l.share!=null&&l.share>=0.005?` <span class="legend">(${Math.round(100*l.share)}% of the cost)</span>`:""}</li>`).join("")}</ol></details>`;
}
// What the plan does with this very item.
// again: the plan does the same once more, so it can be done until something changes.
// one: it is a riskier plan for one item only: what is still to pay is for that item, whether it ends finished or ruined.
function pgGuideHTML(guide,finished,again,stopped,one){
  if(!guide) return "";
  if(guide.done||finished) return `<div class="asked step asked-done"><div><h4>${stopped?"This plan's part is done":"Finished"}</h4><p>${escapeHTML((guide.text||"Your item has everything you asked for.").replace(/^Finished\.\s*/,""))}</p></div></div>`;
  if(guide.ruined) return `<div class="asked step pgruined"><div><h4>Your item is ruined</h4><p>${escapeHTML(guide.text)}</p><p><button type="button" class="btn sm" id="pgretry">Try again from the start</button></p></div></div>`;
  if(guide.outside) return `<div class="asked step"><div><h4>The plan has no step for this item</h4><p>${escapeHTML(guide.text)}</p><p class="why">Go one step back, or try something yourself.</p></div></div>`;
  if(!guide.step) return guide.text?`<div class="asked step"><div><p>${escapeHTML(guide.text)}</p></div></div>`:"";
  return `<div class="asked step"><div><p class="why">Next step of the plan</p><h4>${escapeHTML(guide.text)}${guide.price!=null?` <span class="price">${costDisp(guide.price)}</span>`:""}</h4>${guide.risk?`<p class="ruins"><b>⚠ Risk:</b> ${escapeHTML(guide.risk)}</p>`:""}${pgLines([].concat(guide.why||[]))}
    ${guide.then&&guide.then.length?`<p class="why">Then: ${escapeHTML([].concat(guide.then).join(" · "))}</p>`:""}${pgUnsure(guide.unsure)}
    <p><button type="button" class="btn sm" id="pgfollow">Do this step</button>${again&&!guide.risk?' <button type="button" class="btn sm ghost" id="pgkeep" title="Does the same step again and again, until the plan has another step for your item or you get a mod you want. At most 200 times.">Keep going until something changes</button>':""}${guide.toGo!=null?` <span class="legend">From here the plan needs about ${costDisp(guide.toGo)} more, on average${one?", however it ends":""}.</span>`:""}</p></div></div>`;
}
// What the last click did.
// times: how often it was done in one go (the last one is told).
function pgDidHTML(did,times){
  if(!did) return "";
  const w=times>1?null:did.weighed;
  return `<div class="pgdid" role="status"><p><b>${escapeHTML(did.name)}${did.omens&&did.omens.length?` with ${escapeHTML(did.omens.join(" and "))}`:""}${times>1?`, ${times} times. The last one`:""}:</b> ${escapeHTML(did.text)}</p>${w&&w.text?`<p class="why">${escapeHTML(w.text)}</p>`:""}${did.assumed?`<p class="why">${escapeHTML(did.assumed.text)}</p>`:""}</div>`;
}
// Three mods on offer at the Well of Souls. Nothing else can be done until one is taken.
function pgRevealHTML(reveal,guide){
  if(!reveal) return "";
  const best=guide&&Number.isInteger(guide.pick)?guide.pick:null, again=guide&&guide.again;
  return `<div class="pgbox pgreveal"><h3>Pick one of the three</h3><p class="legend">Nobody knows how often the game offers each mod, so this is the planner's best guess.</p>
    ${reveal.offers.map((m,i)=>`<button type="button" class="btn ghost pgpick" data-n="${i}">${m.wanted?"✓ ":""}${escapeHTML(m.text)}${m.tier?` (${escapeHTML(m.tier)})`:""}${best===i?" — the plan takes this one":""}</button>`).join("")}
    ${reveal.again?`<button type="button" class="btn ghost pgagain">Look again (Omen of Abyssal Echoes)${again?" — the plan does this":""}</button>`:""}</div>`;
}
// The tray: every tool of this base in one place, a tab for each kind. What can't be used now is dim and says why when it is pressed.
// group: the open tab. (All of them are in the page, so a tab opens at once.)
const PG_ICON={Essences:"🟢",Bones:"🦴",Marks:"🔨",Catalysts:"⚗️",Fluxes:"🔥",Runes:"💎","At a bench":"🛠️","Start over":"↩️",Omens:"🃏"};
// The game's own pictures where the app has them (price-source.js), by name; else a sign.
const PG_PICTURES={};
const pgPicture=(name,sign)=>PG_PICTURES[name]?`<img src="${PG_PICTURES[name]}" alt="" width="40" height="40">`:sign;
const pgIcon=t=>{ const orb=Object.values(ORBS).find(o=>o.n===t.name); return pgPicture(t.name,orb&&orb.e||PG_ICON[t.group]||"🔹"); };
// Each orb keeps its place whether it can be used or not: a second click must not land on another one that has moved there. The long lists have what can be used first.
function pgTrayHTML(actions,group){
  const {tools,omens}=actions, names=["Orbs",...(omens.length?["Omens"]:[]),...new Set(tools.map(t=>t.group).filter(g=>g!=="Orbs"))], open=names.includes(group)?group:"Orbs";
  const face=(t,icon)=>`<span class="pgicon" aria-hidden="true">${icon}</span><span class="pgname">${escapeHTML(t.name)}${t.omens&&t.omens.length?` <small>with ${escapeHTML(t.omens.join(", "))}</small>`:""}${t.count>1?` <small>×${t.count}</small>`:""}</span><span class="price">${pgCost(t)}</span>`;
  const tile=t=>t.can?`<button type="button" class="pgtile pgtool" data-id="${escapeHTML(t.id)}"${t.mods?' aria-haspopup="true"':""}>${face(t,pgIcon(t))}</button>`
    :`<button type="button" class="pgtile pgoff" data-id="${escapeHTML(t.id)}" data-why="${escapeHTML(t.why||"")}">${face(t,pgIcon(t))}</button>`;
  const omen=o=>`<label class="pgtile pgomen${o.on?" on":""}${o.works?"":" pgidle"}" data-omen="${escapeHTML(o.key)}"><span class="pgicon" aria-hidden="true">${pgPicture(o.name,"🃏")}</span><span class="pgname">${escapeHTML(o.name)}</span><span class="price">${o.price==null?"no price":costDisp(o.price)}</span><input type="checkbox" class="pgomenbox" data-key="${escapeHTML(o.key)}"${o.on?" checked":""}></label>`;
  const on=omens.filter(o=>o.on), can=g=>g==="Omens"?omens.filter(o=>o.works).length:tools.filter(t=>t.group===g&&t.can).length;
  return `<div class="pgtray"><div class="pgtabs" role="group" aria-label="Kinds of currency">${names.map(g=>`<button type="button" class="pgtab${g===open?" active":""}" data-group="${escapeHTML(g)}" aria-pressed="${g===open}">${escapeHTML(g)} <small>${can(g)}</small></button>`).join("")}</div>
    ${names.map(g=>`<div class="pgtiles" data-group="${escapeHTML(g)}"${g===open?"":" hidden"}>${g==="Omens"?omens.map(omen).join(""):tools.filter(t=>t.group===g).sort((a,b)=>g==="Orbs"?0:(b.can?1:0)-(a.can?1:0)).map(tile).join("")}</div>`).join("")}
    ${on.length?`<p class="legend pgon">Switched on: <b>${escapeHTML(on.map(o=>o.name).join(", "))}</b>. The next step it works on uses it up.</p>`:""}<p id="pgwhy" class="legend" role="status"></p></div>`;
}
function pgMarkHTML(actions,marking,mods){
  const chosen=marking&&actions.tools.find(t=>t.can&&t.id===marking); if(!chosen) return "";
  return `<div class="pgbox pgmark"><h3>Which mod does ${escapeHTML(chosen.name)} go on?</h3>${chosen.mods.filter(x=>x.can).map(x=>`<button type="button" class="btn sm ghost pgmod" data-mod="${x.mod}">${escapeHTML(mods[x.mod]?mods[x.mod].text:"this mod")}</button>`).join("")}<button type="button" class="linkish pgcancel">Cancel</button></div>`;
}
const pgLogHTML=view=>view.log&&view.log.length?`<details class="pglog" open><summary>History (${view.steps})</summary><ol reversed>${[...view.log].reverse().map(l=>`<li>${escapeHTML(l.name)}${l.omens&&l.omens.length?` with ${escapeHTML([].concat(l.omens).join(" and "))}`:""}: ${escapeHTML(l.text)}</li>`).join("")}</ol></details>`:"";
// What the pointer is on, in a small box: a line or two, and with more (Alt held) all there is to say of it on this very item.
const pgPercent=p=>p>=1-1e-9?"100%":p>=0.995?"over 99%":p>=0.1?`${Math.round(100*p)}%`:p>=0.001?`${(100*p).toFixed(1)}%`:"under 0.1%";
function pgTipHTML(x,about,more){
  const rows=(title,list,rest)=>list&&list.length?`<h5>${title}</h5><ul>${list.map(r=>`<li><span>${escapeHTML(r.text)}</span><b>${pgPercent(r.chance)}</b></li>`).join("")}</ul>${rest||""}`:"", para=(s,c)=>s?`<p${c?` class="${c}"`:""}>${escapeHTML(s)}</p>`:"";
  let html=`<h4>${escapeHTML(x.name)}</h4>${para(x.does)}${para(x.can===false?x.why:"","pgtipno")}`;
  if(!more) return html+'<p class="legend">Hold Alt for more</p>'; if(!about) return html+para("One moment…","legend");
  if(about.many) html+=para("It brings more than one mod, so there is no short list of chances.");
  const n=about.sides||{prefix:0,suffix:0}, one=about.count===1, left=(about.count||0)-(about.adds||[]).length;
  html+=rows("On your item now, it takes off",about.removes)+rows("On your item now, it locks",about.locks)
    +rows(one?"It adds":"It adds one of these",about.adds,(left>0?para(`and ${left} other${left===1?"":"s"}.`,"legend"):"")+(!one&&n.prefix+n.suffix>0?para(`Prefix ${pgPercent(n.prefix/(n.prefix+n.suffix))}, suffix ${pgPercent(n.suffix/(n.prefix+n.suffix))}.`):""))
    +(about.rough?para("Nobody has published the real odds for this kind of item, so take these as a rough guess.","legend"):"");
  if(about.omens&&about.omens.length) html+=`<h5>Omens that work with it</h5>${about.omens.map(o=>`<p><b>${escapeHTML(o.name)}:</b> ${escapeHTML(o.does)}</p>`).join("")}`;
  if(about.tools&&about.tools.length) html+=`<h5>Works with</h5>${para(about.tools.join(", ")+".")}`;
  if(x.lines) html+=x.lines.map(s=>para(s)).join("");
  return html+(about.unsure||[]).map(u=>para(typeof u==="string"?u:u.text||"","legend")).join("");
}
// A mod of the item, for the same box.
function pgLineTip(m){
  const side=m.side==="prefix"?"Prefix":"Suffix", notes=[m.fractured?"Fractured: it is locked and never leaves the item.":"",m.crafted?"Crafted: it came from an essence or the like.":"",m.desecrated?"Desecrated: it came from a bone.":"",m.wanted?"You want this one.":""].filter(Boolean);
  return {name:m.text,does:[side,m.tier?`${m.tier} of ${m.tiers}`:""].filter(Boolean).join(" · ")+". "+notes.join(" "),lines:[m.range?`This tier: ${m.range}.`:"",m.level!=null&&Number.isFinite(m.level)&&m.level>0?`Mod level ${m.level}: the item needs that item level or higher for it to roll.`:""].filter(Boolean)};
}
// The question before a step that can ruin the one item there is (practiceRisk), for the page's window: with the odds of this very item.
function pgRiskQuestion(risk){
  const list=(title,rows)=>rows.length?`<p>${title}</p><ul class="odds">${rows.slice(0,8).map(r=>`<li><span>${escapeHTML(r.text)}</span> <b>${pgPercent(r.chance)}</b></li>`).join("")}</ul>`:"";
  return {title:"This can ruin your only item",yes:"Do it",no:"Don't do it",html:`<p><b>${escapeHTML(risk.name)}</b></p><p class="ruins"><b>⚠ Risk:</b> ${escapeHTML(risk.text)}</p>${list("On your item now, it locks one of these:",risk.locks)}${list("On your item now, it takes one of these off:",risk.removes)}<p>If you don't, nothing is used.</p>`};
}
// S: {planned, outline, turn: {view, actions, guide, did}, marking, group, times, again, result, problem}
// A bench: the tray over everything, then the guide, the item in the middle, and what it has cost.
function practicePageHTML(S){
  const problem=S.problem?`<p class="warn" role="alert">${escapeHTML(S.problem)}</p>`:""; if(!S.turn) return problem;
  const {view,actions,guide,did}=S.turn;
  return `${problem}${view.reveal?"":pgTrayHTML(actions,S.group)}<div class="pgbench"><div class="planmain">${S.planned?pgOutlineHTML(S.outline):`<div class="pgbox"><h3>Free practice</h3><p>Try anything from the tray. For a step by step guide, paste the item you want above and press “Make this item”, or press “Pick mods”.</p></div>`}
      ${view.reveal?pgRevealHTML(view.reveal,guide):`${pgMarkHTML(actions,S.marking,view.mods)}${pgGuideHTML(guide,view.finished===true,!!S.again,!!view.stopped,!!S.risk)}${S.result?`<div class="pgbox"><h3>How it went</h3>${pgLines([].concat(S.result))}</div>`:""}`}</div>
    <div class="pgitemcol" aria-label="Your practice item">${pgItemHTML(view,S.look)}${pgDidHTML(did,S.times)}<div class="pgbackrow"><button type="button" class="btn sm ghost" id="pgundo"${view.canUndo?"":" disabled"}>One step back</button><button type="button" class="btn sm ghost" id="pgagain" title="The same item and the same luck: do something else this time and compare.">Start again, same luck</button><button type="button" class="btn sm ghost" id="pgnew">Start again, new luck</button></div></div>
    <aside class="pgsidecol" aria-label="Spending and history">${pgSpentHTML(view)}${pgLogHTML(view)}</aside></div>`;
}

// ---------- the page ----------
// The tab is a view of its own over the others: what is picked and planned on them stays as it is. One run at a time.
// S.ask runs a call of practiceCall: where the plan is (SOLVED.practice), or right here for free practice.
function setUpPractice(){
  const box=$("#practice"), area=$("#pgarea"), tab=$("#tab-practice"); let S={}, turnRun=0, open=false, picking=false;
  const bases=$("#pgbase"), kinds=$("#pgkind"), level=$("#pglevel"), said=$("#pgsaid");
  function show(yes){
    if(picking) pick(false); open=yes; if(yes) $("#note").hidden=true; document.body.dataset.practice=yes?"yes":"no"; box.hidden=!yes;
    if(yes&&!bases.options.length) for(const id of Object.keys(BASES)){ if(typeof rareOnlyBase==="function"&&rareOnlyBase(BASES[id].name)) continue; const o=document.createElement("option"); o.value=id; o.textContent=BASES[id].name; bases.append(o); }
    showOwnKinds(kinds.value); offer();
  }
  // Which base of that class: the ones that hold another number of prefixes and suffixes, or take more quality. (value: the one to keep chosen)
  function showOwnKinds(value){
    fillKinds(kinds,BASES[bases.value],value); $("#pgkindrow").hidden=!kinds.options.length; $("#pgstart").textContent=rareOnlyBase(kinds.value)?"Start with a Rare one":"Start with a white one";
  }
  // A Rare item of a base that is only found as Rare, with four random mods, as an Orb of Alchemy would make it. without: ids of mods it is not to have.
  function madeUpRare(base,kind,itemLevel,without){
    const {C,vals}=practiceCraft({base,itemLevel,baseType:kind});
    for(let n=0;n<300;n++){ const {P}=practiceDo(C,practiceStart(C,{vals}),{tool:"orb:alch"}), mods=P&&P.item.rarity==="rare"?P.item.mods.map(m=>({id:m.id,side:m.type,ti:m.ti})):[]; if(mods.length&&!mods.some(m=>(without||[]).includes(m.id))) return {rarity:"rare",mods,runes:[]}; }
    return null;
  }
  // The planned craft can be practised while its plan is on the page.
  const planReady=()=>typeof SOLVED!=="undefined"&&!!SOLVED&&!!SOLVED.plan&&SOLVED.plan.ok&&typeof SOLVED.practice==="function";
  function offer(){ $("#pgplan").hidden=!planReady(); $("#pgback").hidden=!planReady(); }
  // Picking mods for practice: the page's own list and Generate, seen from this tab. When there is a plan, practice begins with it.
  function pick(yes){
    picking=yes; document.body.dataset.practice=yes?"pick":"yes"; box.hidden=yes; $("#pgpicking").hidden=!yes; $("#go").textContent=yes?"Plan and practice":"Generate plan"; $("#raremade").hidden=!yes;
  }
  function pickMods(){
    const base=bases.value, kind=BASES[base].jewel?"jewel":"custom", same=mode===kind&&$("#base").value===base;
    if(!same){ setMode(kind); $("#basekind").value=""; $("#base").value=base; $("#base").dispatchEvent(new Event("change",{bubbles:true})); }
    if($("#basekind").value!==kinds.value){ $("#basekind").value=kinds.value; $("#basekind").dispatchEvent(new Event("change",{bubbles:true})); }
    if(level.value) $("#ilvl").value=level.value; out.style.display="none"; pick(true); $("#modsearch").focus({preventScroll:true}); window.scrollTo({top:0});
  }
  window.practicePlanned=()=>{ if(!open||!picking) return; if(!planReady()){ out.style.display="block"; return; } show(true); planned(); window.scrollTo({top:0}); };
  function draw(focus){
    const top=document.activeElement&&area.contains(document.activeElement)?document.activeElement:null, was=focus||(top&&(top.id?"#"+top.id:top.dataset.id?`.pgtool[data-id="${CSS.escape(top.dataset.id)}"]`:top.dataset.key?`.pgomenbox[data-key="${CSS.escape(top.dataset.key)}"]`:null));
    const folded=[...area.querySelectorAll("details")].map(d=>[d.id||d.className,d.open]);
    area.innerHTML=practicePageHTML(S); $("#pgtip").hidden=true;
    for(const [name,on] of folded){ const d=[...area.querySelectorAll("details")].find(x=>(x.id||x.className)===name); if(d) d.open=on; }
    const next=was&&area.querySelector(was)||(was&&area.querySelector("#pgfollow")); if(next) next.focus({preventScroll:true});
  }
  // One call after another. An answer that comes after another run has begun is dropped.
  async function call(what,after){
    const run=++turnRun, mine=S; area.setAttribute("aria-busy","true");
    try{ const got=await what(); if(run!==turnRun||mine!==S) return; S.problem=""; after(got); }
    catch(e){ if(run!==turnRun||mine!==S) return; S.problem=e&&e.message==="other"?"You took the other plan since. Press “Practice this craft” there to practice that one.":S.planned?"This plan is gone. Generate it again, then practice it.":"That didn't work. Start again."; }
    finally{ if(run===turnRun) area.removeAttribute("aria-busy"); }
    if(mine===S) draw();
  }
  // A few at a time, in the background: each batch shows as soon as it is there.
  const wantedPictures=new Set(); let picturing=false;
  async function picture(actions){
    if(!window.poeapi||!window.poeapi.fetchPictures||picturing) return; picturing=true;
    try{
      const names=[...actions.tools,...actions.omens].map(t=>t.name).filter(n=>!PG_PICTURES[n]&&!wantedPictures.has(n)); names.forEach(n=>wantedPictures.add(n));
      for(let i=0;i<names.length;i+=8){ const got=await window.poeapi.fetchPictures(names.slice(i,i+8)); if(Object.keys(got||{}).length){ Object.assign(PG_PICTURES,got); if(S.turn) draw(); } }
      names.forEach(n=>{ if(!PG_PICTURES[n]) wantedPictures.delete(n); });      // (asked for again when the next run begins)
    }catch(e){ /* the signs stay */ }finally{ picturing=false; }
  }
  function took(turn){
    if(turn.refused){ S.problem=turn.refused.why; return; } if(turn.risky) return;      // (nothing was done: step asks the player)
    const last=S.turn&&S.turn.guide; S.P=turn.P||S.P; S.turn=turn; S.marking=null; S.result=null; S.times=turn.times||1;
    S.again=!!(turn.did&&last&&last.step&&turn.guide&&turn.guide.step&&!turn.view.reveal&&last.text===turn.guide.text);
    if((turn.view.finished===true||turn.view.ruined||turn.view.stopped)&&S.planned){ const P=S.P, mine=S; S.ask("result",P,{}).then(r=>{ if(mine===S&&S.P===P){ S.result=r.text; draw(); } }).catch(()=>{}); }
  }
  // (A step that can ruin the one item there is comes back undone, with its odds. The player says whether to do it all the same.)
  const step=ask=>{ const mine=S, {P}=S; let risky=null; return call(()=>S.ask("turn",P,ask),turn=>{ risky=turn.risky||null; took(turn); }).then(()=>risky&&mine===S&&S.P===P?askFirst(pgRiskQuestion(risky)):null).then(yes=>{ if(yes&&mine===S&&S.P===P) return step(Object.assign({},ask,{sure:true})); }); };
  // The plan's step, over and over: until it has another one, a mod that is wanted comes or goes, or there is something to pick.
  const wanted=view=>view.mods.filter(m=>m.wanted).map(m=>m.text).sort().join("|");
  const keep=()=>call(async()=>{
    const mine=S, words=S.turn.guide.text, had=wanted(S.turn.view); let turn=S.turn, P=S.P, times=0;
    do{ const next=await mine.ask("turn",P,turn.guide.step); if(next.refused||next.risky||mine!==S) break; turn=next; P=next.P; times++; }
    while(times<200&&turn.view.finished!==true&&!turn.view.reveal&&turn.guide&&turn.guide.step&&turn.guide.text===words&&wanted(turn.view)===had);
    return Object.assign({},turn,{P,times});
  },took);
  function begin(next,opts,words){
    S=next; S.marking=null; tipHide(); area.innerHTML='<p class="legend pgwait">Getting your bench ready…</p>'; said.textContent=words;      // (nothing of the last run stays while the new one is made)
    $("#note").hidden=true;
    call(()=>S.ask("open",opts),got=>{ S.P=got.P; S.turn=got; picture(got.actions);
      // (The approach can take a moment on a big craft. The bench does not wait for it.)
      const mine=S; if(S.planned){ S.outline={wait:true}; setTimeout(()=>mine.ask("outline").then(o=>{ mine.outline=o; if(mine===S) draw(); }).catch(()=>{ mine.outline=null; if(mine===S) draw(); }),0); } });
  }
  const lookOf=(base,name)=>{ const x=baseItem(BASES[base],name); return x?{name:x[0],line:x[2]||""}:null; };
  function planned(){ const solved=SOLVED, {practice,plan}=solved, craft=lastPlanned&&lastPlanned.ctx.craft; $("#pgchoice").hidden=true; begin({planned:true,solved,risk:!!plan.risk,look:craft?lookOf(craft.base,craft.kind):null,ask:(fn,...args)=>solved!==SOLVED?Promise.reject(Error("gone")):solved.practice!==practice?Promise.reject(Error("other")):practice({fn,args})},{},`You are practicing the craft you planned${plan.risk?", with the riskier plan":""}. Nothing here touches your real items or currency.`); }
  function free(craft,words,look){ const {C,vals}=craft; begin({planned:false,look,ask:async(fn,...args)=>practiceCall(C,null,{fn,args})},{vals},words); }
  // A pasted item is the one to make, or one to go on with: the player says which.
  function pasted(text){
    if(picking) pick(false); const field=$("#pgpaste"); field.value=text.replace(/\r/g,"").trim(); field.scrollTop=0; $("#pgchoice").hidden=false; $("#pgmake").focus({preventScroll:true});
    said.textContent="Is this the item you want to make, or one you have?";
  }
  function onCopy(){
    // (Where the text fits several kinds of item, the base chosen above decides.)
    const text=$("#pgpaste").value, read=practiceRead(text,{base:bases.value}); if(!read.ok){ said.textContent=read.problem+(read.bases?" Choose it under “New base”, then try again.":""); return; }
    free(practiceCraft(Object.assign({basePrice:PRICES.basePrice},read)),["You are practicing on a copy of the item you pasted. Your real item stays as it is.",...(read.notes||[])].join(" "),lookOf(read.base,read.baseType||kindNamed(BASES[read.base],readItem(text)))); $("#pgpaste").value=text; $("#pgchoice").hidden=true;
  }
  // Its mods become the picks for a new item (the page's own reading of a wish list). They can be looked over and changed before the plan is made.
  function makeIt(){
    const text=$("#pgpaste").value, base=importBase(readItem(text)); if(base.stop){ said.textContent=base.stop; return; }
    if([...bases.options].some(o=>o.value===base.id)) bases.value=base.id; showOwnKinds(base.kind||"");
    const kind=base.jewel?"jewel":"custom"; if(mode!==kind) setMode(kind); $("#pasteitem").value=text; $("#pasteimport").click(); out.style.display="none";
    if(!$("#baseprice").value) $("#pgneeds").hidden=false; pick(true); $("#pgchoice").hidden=true; window.scrollTo({top:0});
  }

  // (openTab, on the page, opens and closes this tab like every other one. home: its own tab clicked again, from the list of mods.)
  // (The plan that was practiced is gone once another one is made: its steps can't be asked for any more, so they are not left on the page.)
  function retire(){ if(!S.planned||S.solved===(typeof SOLVED==="undefined"?null:SOLVED)) return; S={}; turnRun++; area.innerHTML=""; area.removeAttribute("aria-busy"); tipHide(); said.textContent=planReady()?"You made a new plan. Press “Practice the craft I planned” to start with it.":"The plan you were practicing is gone. Generate one again, or start with a new base."; }
  window.practiceTab={open(){ show(true); retire(); if(!S.turn&&!said.textContent) said.textContent="Paste the item you want to make, or pick a base and its mods."; },close(){ show(false); tipHide(); },home(){ if(picking) pick(false); offer(); }};
  // The plan is on the tab it was made on: for one that was made here, under the list of mods.
  $("#pgback").addEventListener("click",()=>{ if(planTab==="practice"){ pick(true); out.style.display="block"; } else openTab(planTab); if(typeof seeAnswer==="function") seeAnswer(); if(typeof riskAsk==="function") riskAsk(); });
  $("#pgplan").addEventListener("click",planned);
  $("#pgpick").addEventListener("click",()=>{ $("#pgneeds").hidden=true; pickMods(); });
  $("#pgmake").addEventListener("click",makeIt);
  $("#pgcopy").addEventListener("click",onCopy);
  $("#pgnopick").addEventListener("click",()=>{ pick(false); offer(); });
  $("#pgpaste").addEventListener("input",e=>{ if(/\n/.test(e.target.value.trim())) pasted(e.target.value); });
  bases.addEventListener("change",()=>showOwnKinds("")); kinds.addEventListener("change",()=>showOwnKinds(kinds.value));
  // Picked for a base that only comes as Rare, and none at hand: practice needs no real one.
  $("#raremade").addEventListener("click",()=>{
    const goal=captureCraft(), kind=$("#basekind").value, item=madeUpRare(goal.base,kind,Number($("#ilvl").value)||82,goal.picks.map(p=>p.id)); if(!item) return;
    applyCraft(Object.assign({},goal,{mode:"finish",rarity:"rare",runes:[],startPrice:null,importState:null,picks:[...goal.picks.map(p=>Object.assign({},p,{role:"add",ti:mode==="perfect"?0:p.ti})),...item.mods.map(m=>({id:m.id,role:"junk",ti:m.ti}))]}));
    $("#rarebox").hidden=true; warn.textContent=""; sayNote(`This is a made-up ${kind} with ${item.mods.length} random mods, set to “remove”. Type what a cheap one costs, so the plan can start over. Then press ${$("#go").textContent}.`);
    const price=$("#startprice"); price.scrollIntoView({block:"center"}); price.focus({preventScroll:true});
  });
  $("#pgstart").addEventListener("click",()=>{
    const n=Number(level.value); if(!Number.isInteger(n)||n<1||n>100){ said.textContent="Type an item level from 1 to 100."; level.focus(); return; }
    $("#pgpaste").value=""; $("#pgchoice").hidden=true; const kind=kinds.value, name=kind||BASES[bases.value].name, rare=rareOnlyBase(kind);
    if(rare){ const item=madeUpRare(bases.value,kind,n); if(!item){ said.textContent="That didn't work. Try another item level."; return; } free(practiceCraft({base:bases.value,itemLevel:n,baseType:kind,item}),`${name}s only come as Rare, so you are practicing on one with random mods, item level ${n}.`,lookOf(bases.value,kind)); return; }
    free(practiceCraft(Object.assign({base:bases.value,itemLevel:n,basePrice:PRICES.basePrice},ownKind(BASES[bases.value],baseType(BASES[bases.value],kind))?{baseType:kind}:{})),`You are practicing on a new ${name}, item level ${n}.`,lookOf(bases.value,kind));
  });
  // The pointer on a way into practice: the work behind the plan makes room for it already, so that the click is not kept waiting.
  document.addEventListener("pointerover",e=>{ if(e.target.closest&&e.target.closest("#practicethis,#pgplan,#tab-practice")&&planReady()&&SOLVED.practice.soon) SOLVED.practice.soon(); });
  out.addEventListener("click",e=>{ if(e.target.closest("#practicethis")&&planReady()){ if(tabNow!=="practice") openTab("practice"); else pick(false); offer(); planned(); window.scrollTo({top:0}); } });
  // Ctrl+V anywhere on this tab: practice on a copy of that item. (Before the other listeners of the page, which plan with it.)
  document.addEventListener("paste",e=>{ if(!open) return; const text=e.clipboardData?e.clipboardData.getData("text"):""; if(e.target.id==="rareitem"||picking&&e.target.id==="pasteitem"||!/^(Item Class|Rarity):/m.test(text)) return; e.preventDefault(); e.stopImmediatePropagation(); pasted(text); },true);
  area.addEventListener("click",e=>{
    const at=x=>e.target.closest(x); let t; if(area.getAttribute("aria-busy")||!S.turn) return;
    if(t=at(".pgtab")){ S.group=t.dataset.group; draw(`.pgtab[data-group="${CSS.escape(S.group)}"]`); }
    else if(t=at(".pgoff")) $("#pgwhy").textContent=t.dataset.why;
    else if(at("#pgfollow")) step(S.turn.guide.step);
    else if(at("#pgkeep")) keep();
    else if(t=at(".pgtool")){ const tool=S.turn.actions.tools.find(x=>x.id===t.dataset.id); if(tool&&tool.mods){ S.marking=tool.id; draw(".pgmod"); } else if(tool) step({tool:tool.id}); }
    else if(t=at(".pgmod")) step({tool:S.marking,mod:Number(t.dataset.mod)});
    else if(at(".pgcancel")){ S.marking=null; draw(); }
    else if(t=at(".pgpick")) step({pick:Number(t.dataset.n)});
    else if(at(".pgagain")) step({again:true});
    else if(at("#pgundo")) call(async()=>{ const {P}=await S.ask("undo",S.P); return Object.assign(await S.ask("turn",P),{P}); },took);
    else if(at("#pgagain")||at("#pgnew")||at("#pgretry")){ const other=at("#pgnew")||at("#pgretry")?{seed:Math.floor(Math.random()*4294967296)}:{}; call(async()=>{ const got=await S.ask("reset",S.P,other), P=got.P||got; return Object.assign(await S.ask("turn",P),{P}); },took); }
  });
  // The box beside what the pointer or the keyboard is on. Alt shows all of it, as in the game. The long answer is asked for only then, once for each state of the item.
  const tip=$("#pgtip"); let tipOn=null, tipMore=false, tipAbout=null, tipRun=0;
  function tipFor(el){
    if(!S.turn) return null; const {tools,omens}=S.turn.actions;
    if(el.dataset.line!=null){ const m=S.turn.view.mods[+el.dataset.line]; return m?{x:pgLineTip(m),about:{}}:null; }
    if(el.dataset.omen){ const o=omens.find(o=>o.key===el.dataset.omen); return o?{x:Object.assign({},o,el.classList.contains("pgidle")?{can:false,why:"It has nothing to work on right now."}:{}),ask:{omen:o.key}}:null; }
    const t=tools.find(t=>t.id===el.dataset.id); return t?{x:t,ask:{tool:t.id}}:null;
  }
  function tipHide(){ tipOn=null; tipRun++; tip.hidden=true; }
  function tipDraw(){
    const got=tipOn&&tipOn.isConnected?tipFor(tipOn):null; if(!got) return tipHide();
    tip.innerHTML=pgTipHTML(got.x,got.about||tipAbout,tipMore); tip.hidden=false;
    const at=tipOn.getBoundingClientRect(), w=tip.offsetWidth, h=tip.offsetHeight, below=at.bottom+8+h<=innerHeight, above=at.top-8-h>=0;
    tip.style.left=`${Math.max(8,Math.min(below||above?at.left:at.right+8+w<=innerWidth?at.right+8:at.left-8-w,innerWidth-w-8))}px`; tip.style.top=`${below?at.bottom+8:above?at.top-8-h:Math.max(8,innerHeight-h-8)}px`;
    if(tipMore&&!got.about&&!tipAbout){ const run=++tipRun, P=S.P; S.ask("about",P,got.ask).then(a=>{ if(run===tipRun&&P===S.P){ tipAbout=a||{}; tipDraw(); } }).catch(()=>{ if(run===tipRun){ tipAbout={}; tipDraw(); } }); }
  }
  const tipAt=e=>{ const el=e.target.closest&&e.target.closest(".pgtile,.ip-mod[data-line]"); if(el===tipOn) return; tipAbout=null; tipRun++; tipOn=el; if(el) tipDraw(); else tipHide(); };
  area.addEventListener("pointerover",e=>{ if(e.pointerType!=="touch") tipAt(e); }); area.addEventListener("pointerleave",tipHide); area.addEventListener("focusin",e=>{ if(e.target.matches(":focus-visible")) tipAt(e); }); area.addEventListener("focusout",tipHide);
  // (Alt also opens the menu bar of the window: not while it is for this box.)
  document.addEventListener("keydown",e=>{ if(!open||picking) return; if(e.key==="Escape"&&tipOn) return tipHide(); if(e.key!=="Alt") return; e.preventDefault(); if(tipMore) return; tipMore=true; if(tipOn) tipDraw(); });
  document.addEventListener("keyup",e=>{ if(e.key!=="Alt"||!tipMore) return; e.preventDefault(); tipMore=false; if(tipOn) tipDraw(); });
  window.addEventListener("blur",()=>{ tipMore=false; tipHide(); }); window.addEventListener("scroll",tipHide,true);
  area.addEventListener("change",e=>{ const t=e.target.closest(".pgomenbox"); if(!t||!S.turn) return; const key=t.dataset.key, on=t.checked; call(async()=>{ const {P}=await S.ask("omen",S.P,key,on); return Object.assign(await S.ask("turn",P),{P,did:S.turn.did}); },took); });
}
