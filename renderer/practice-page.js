/* The Practice tab: it draws what practice.js answers and passes the player's clicks on. Nothing here knows a crafting rule.
 * The first half makes HTML from plain data (tests/practice-page.test.cjs); the second half is the page itself. */

// ---------- drawing ----------
const pgCost=t=>t.unpriced&&t.unpriced.length?"no price":costDisp(t.price==null?t.cost:t.price);
const pgLines=(list,cls)=>(list||[]).map(x=>`<p${cls?` class="${cls}"`:""}>${escapeHTML(x)}</p>`).join("");
const pgUnsure=list=>(list||[]).map(x=>`<p class="unsure"><b>⚠ Not confirmed in game:</b> ${escapeHTML(x)}</p>`).join("");

// The item in hand, as the plan's side column draws one.
function pgItemHTML(view){
  const tag=t=>` <span class="ip-tag">${t}</span>`;
  const line=m=>`<div class="ip-mod${m.desecrated||m.unrevealed?" ip-des":""}${m.wanted?" ip-mine":""}"><span class="ip-text">${m.wanted?'<span class="ip-tick" title="You want this one">✓</span> ':""}${escapeHTML(m.text)}${m.fractured?tag("fractured"):""}${m.crafted?tag("crafted"):""}${m.desecrated?tag("desecrated"):""}</span>${m.tier?`<span class="ip-tier">${escapeHTML(m.tier)}</span>`:""}</div>`;
  const rows=["prefix","suffix"].flatMap(side=>view.mods.filter(m=>m.side===side)).map(line).join(""), more=[...(view.runes||[]),...(view.quality?[view.quality.text||`${view.quality.pct}% quality`]:[])];
  return `<div class="itempreview ip-${view.rarity}"><h4 class="ip-title">${view.finished?"Your finished item":"Your practice item"}</h4>
    <div class="ip-head"><div class="ip-name">${escapeHTML(view.baseType||view.base)}</div><div class="ip-level">${view.rarity[0].toUpperCase()+view.rarity.slice(1)} · Item level ${view.itemLevel}</div></div>
    <div class="ip-body">${rows||'<div class="ip-none">No mods yet</div>'}${more.map(x=>`<div class="ip-none">${escapeHTML(typeof x==="string"?x:x.name||"")}</div>`).join("")}</div></div>`;
}
function pgSpentHTML(view){
  const {cost,unpriced,counts}=view.spent, few=counts.slice(0,8);
  return `<div class="shoplist"><h4>Practice cost</h4><p class="shoptotal"><b>${costDisp(cost)}</b> in ${view.steps} step${view.steps===1?"":"s"}. Nothing real was spent.</p>
    ${few.map(c=>`<div class="pgcount"><span class="qty">×${c.count}</span><span>${escapeHTML(c.name)}</span><span class="price">${c.price==null?"no price":costDisp(c.cost)}</span></div>`).join("")}
    ${counts.length>few.length?`<p class="legend">and ${counts.length-few.length} more kinds</p>`:""}${unpriced.length?`<p class="legend">Without a price, so not counted: ${escapeHTML(unpriced.join(", "))}.</p>`:""}</div>`;
}
// The plan's approach in a few lines, with the share of the cost that goes into each.
function pgOutlineHTML(outline){
  if(!outline) return "";
  if(!outline.lines||!outline.lines.length) return outline.none?`<div class="pgbox"><h3>The approach</h3><p>${escapeHTML(typeof outline.none==="string"?outline.none:"This plan has no outline.")}</p></div>`:"";
  return `<details class="pgbox" id="pgoutline" open><summary><h3>The approach</h3></summary><ol>${outline.lines.map(l=>`<li>${escapeHTML(l.text)}${l.share!=null&&l.share>=0.005?` <span class="legend">(${Math.round(100*l.share)}% of the cost)</span>`:""}</li>`).join("")}</ol></details>`;
}
// What the plan does with this very item.
// again: the plan does the same once more, so it can be done until something changes.
function pgGuideHTML(guide,finished,again){
  if(!guide) return "";
  if(guide.done||finished) return `<div class="asked step asked-done"><div><h4>Finished</h4><p>${escapeHTML((guide.text||"Your item has everything you asked for.").replace(/^Finished\.\s*/,""))}</p></div></div>`;
  if(guide.outside) return `<div class="asked step"><div><h4>The plan has no step for this item</h4><p>${escapeHTML(guide.text)}</p><p class="why">Go one step back, or try something yourself.</p></div></div>`;
  if(!guide.step) return guide.text?`<div class="asked step"><div><p>${escapeHTML(guide.text)}</p></div></div>`:"";
  return `<div class="asked step"><div><p class="why">Next step of the plan</p><h4>${escapeHTML(guide.text)}${guide.price!=null?` <span class="price">${costDisp(guide.price)}</span>`:""}</h4>${pgLines([].concat(guide.why||[]))}
    ${guide.then&&guide.then.length?`<p class="why">Then: ${escapeHTML([].concat(guide.then).join(" · "))}</p>`:""}${pgUnsure(guide.unsure)}
    <p><button type="button" class="btn sm" id="pgfollow">Do this step</button>${again?' <button type="button" class="btn sm ghost" id="pgkeep" title="Does the same step again and again, until the plan has another step for your item or you get a mod you want. At most 200 times.">Keep going until something changes</button>':""}${guide.toGo!=null?` <span class="legend">From here the plan needs about ${costDisp(guide.toGo)} more, on average.</span>`:""}</p></div></div>`;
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
// Everything that can be done now, under its headings; what can't, folded, each with the reason.
function pgToolsHTML(actions,marking,mods,planned){
  const {tools,omens}=actions, groups=[...new Set(tools.map(t=>t.group))], can=tools.filter(t=>t.can), blocked=tools.filter(t=>!t.can), useful=new Set(can.flatMap(t=>t.takes||[]));
  const button=t=>`<button type="button" class="btn sm ghost pgtool" data-id="${escapeHTML(t.id)}"${t.mods?' aria-haspopup="true"':""}><span>${escapeHTML(t.name)}${t.omens&&t.omens.length?` <small>with ${escapeHTML(t.omens.join(", "))}</small>`:""}${t.count>1?` <small>×${t.count}</small>`:""}</span> <span class="price">${pgCost(t)}</span></button>`;
  const chosen=marking&&can.find(t=>t.id===marking);
  const omen=o=>`<label class="pgomen${o.on?" on":""}"><input type="checkbox" class="pgomenbox" data-key="${escapeHTML(o.key)}"${o.on?" checked":""}> ${escapeHTML(o.name)} <span class="price">${o.price==null?"no price":costDisp(o.price)}</span></label>`;
  const now=omens.filter(o=>o.on||useful.has(o.name)), rest=omens.filter(o=>!now.includes(o));
  return `${chosen?`<div class="pgbox pgmark"><h3>Which mod does ${escapeHTML(chosen.name)} go on?</h3>${chosen.mods.filter(x=>x.can).map(x=>`<button type="button" class="btn sm ghost pgmod" data-mod="${x.mod}">${escapeHTML(mods[x.mod]?mods[x.mod].text:"this mod")}</button>`).join("")}<button type="button" class="linkish pgcancel">Cancel</button></div>`:""}
    <div class="pgtools"><h3>${planned?"Or try something yourself":"What do you want to use?"}</h3>
    ${now.length?`<div class="pggroup"><h4>Omens <span class="legend">Switch one on. The next step it works on uses it up.</span></h4><div class="pgomens">${now.map(omen).join("")}</div></div>`:""}
    ${groups.map(g=>{ const list=can.filter(t=>t.group===g); return list.length?`<div class="pggroup"><h4>${escapeHTML(g)}</h4><div class="pgbuttons">${list.map(button).join("")}</div></div>`:""; }).join("")}
    ${blocked.length||rest.length?`<details class="pgblocked"><summary>What can't be used right now, and why</summary><ul>${blocked.map(t=>`<li><b>${escapeHTML(t.name)}:</b> ${escapeHTML(t.why||"")}</li>`).join("")}${rest.length?`<li><b>Omens with nothing to work on now:</b> ${escapeHTML(rest.map(o=>o.name).join(", "))}.</li>`:""}</ul></details>`:""}</div>`;
}
const pgLogHTML=view=>view.log&&view.log.length?`<details class="pglog"><summary>Everything you did (${view.steps})</summary><ol reversed>${[...view.log].reverse().map(l=>`<li>${escapeHTML(l.name)}${l.omens&&l.omens.length?` with ${escapeHTML([].concat(l.omens).join(" and "))}`:""}: ${escapeHTML(l.text)}</li>`).join("")}</ol></details>`:"";
// S: {planned, outline, turn: {view, actions, guide, did}, marking, result, problem, note}
function practicePageHTML(S){
  if(!S.turn) return `${S.problem?`<p class="warn" role="alert">${escapeHTML(S.problem)}</p>`:""}`;
  const {view,actions,guide,did}=S.turn;
  return `<div class="plangrid"><div class="planmain">${S.problem?`<p class="warn" role="alert">${escapeHTML(S.problem)}</p>`:""}${S.planned?pgOutlineHTML(S.outline):`<div class="pgbox"><p>This is free practice: try anything. For a step by step guide, plan a craft first, then press “Practice this craft” on the plan.</p></div>`}
    ${view.reveal?pgRevealHTML(view.reveal,guide):`${pgGuideHTML(guide,view.finished===true,!!S.again)}${S.result?`<div class="pgbox"><h3>How it went</h3>${pgLines([].concat(S.result))}</div>`:""}${pgToolsHTML(actions,S.marking,view.mods,S.planned)}`}</div>
    <aside class="planside" aria-label="Your practice item">${pgItemHTML(view)}${pgDidHTML(did,S.times)}<div class="pgbackrow"><button type="button" class="btn sm ghost" id="pgundo"${view.canUndo?"":" disabled"}>One step back</button><button type="button" class="btn sm ghost" id="pgagain" title="The same item and the same luck: do something else this time and compare.">Start again, same luck</button><button type="button" class="btn sm ghost" id="pgnew">Start again, new luck</button></div>${pgSpentHTML(view)}${pgLogHTML(view)}</aside></div>`;
}

// ---------- the page ----------
// The tab is a view of its own over the others: what is picked and planned on them stays as it is. One run at a time.
// S.ask runs a call of practiceCall: where the plan is (SOLVED.practice), or right here for free practice.
function setUpPractice(){
  const box=$("#practice"), area=$("#pgarea"), tab=$("#tab-practice"); let S={}, turnRun=0, open=false, picking=false;
  const bases=$("#pgbase"), level=$("#pglevel"), said=$("#pgsaid");
  const current=()=>$("#tab-"+mode);
  function show(yes){
    if(picking) pick(false); open=yes; document.body.dataset.practice=yes?"yes":"no"; box.hidden=!yes; tab.classList.toggle("active",yes); if(yes) tab.setAttribute("aria-current","true"); else tab.removeAttribute("aria-current");
    const other=current(); if(other){ other.classList.toggle("active",!yes); if(yes) other.removeAttribute("aria-current"); else other.setAttribute("aria-current","true"); }
    if(yes&&!bases.options.length) for(const id of Object.keys(BASES)){ if(typeof rareOnlyBase==="function"&&rareOnlyBase(BASES[id].name)) continue; const o=document.createElement("option"); o.value=id; o.textContent=BASES[id].name; bases.append(o); }
    offer();
  }
  // The planned craft can be practised while its plan is on the page.
  const planReady=()=>typeof SOLVED!=="undefined"&&!!SOLVED&&!!SOLVED.plan&&SOLVED.plan.ok&&typeof SOLVED.practice==="function";
  function offer(){ $("#pgplan").hidden=!planReady(); $("#pgback").hidden=!planReady(); }
  // Picking mods for practice: the page's own list and Generate, seen from this tab. When there is a plan, practice begins with it.
  function pick(yes){
    picking=yes; document.body.dataset.practice=yes?"pick":"yes"; box.hidden=yes; $("#pgpicking").hidden=!yes; $("#go").textContent=yes?"Plan and practice":"Generate plan";
    if(yes) lit();
  }
  // (setMode marks its own tab: this one stays the lit one.)
  function lit(){ const other=current(); if(other){ other.classList.remove("active"); other.removeAttribute("aria-current"); } tab.classList.add("active"); tab.setAttribute("aria-current","true"); }
  function pickMods(){
    const base=bases.value, kind=BASES[base].jewel?"jewel":"custom", same=mode===kind&&$("#base").value===base;
    if(!same){ setMode(kind); $("#base").value=base; $("#base").dispatchEvent(new Event("change",{bubbles:true})); }
    if(level.value) $("#ilvl").value=level.value; out.style.display="none"; pick(true); $("#modsearch").focus({preventScroll:true}); window.scrollTo({top:0});
  }
  window.practicePlanned=()=>{ if(!open||!picking) return; if(!planReady()){ out.style.display="block"; return; } show(true); planned(); window.scrollTo({top:0}); };
  function draw(focus){
    const top=document.activeElement&&area.contains(document.activeElement)?document.activeElement:null, was=focus||(top&&(top.id?"#"+top.id:top.dataset.id?`.pgtool[data-id="${CSS.escape(top.dataset.id)}"]`:top.dataset.key?`.pgomenbox[data-key="${CSS.escape(top.dataset.key)}"]`:null));
    const folded=[...area.querySelectorAll("details")].map(d=>[d.id||d.className,d.open]);
    area.innerHTML=practicePageHTML(S);
    for(const [name,on] of folded){ const d=[...area.querySelectorAll("details")].find(x=>(x.id||x.className)===name); if(d) d.open=on; }
    const next=was&&area.querySelector(was)||(was&&area.querySelector("#pgfollow")); if(next) next.focus({preventScroll:true});
  }
  // One call after another. An answer that comes after another run has begun is dropped.
  async function call(what,after){
    const run=++turnRun, mine=S; area.setAttribute("aria-busy","true");
    try{ const got=await what(); if(run!==turnRun||mine!==S) return; S.problem=""; after(got); }
    catch(e){ if(run!==turnRun||mine!==S) return; S.problem=S.planned?"This plan is gone. Generate it again, then practice it.":"That didn't work. Start again."; }
    finally{ if(run===turnRun) area.removeAttribute("aria-busy"); }
    if(mine===S) draw();
  }
  function took(turn){
    if(turn.refused){ S.problem=turn.refused.why; return; }
    const last=S.turn&&S.turn.guide; S.P=turn.P||S.P; S.turn=turn; S.marking=null; S.result=null; S.times=turn.times||1;
    S.again=!!(turn.did&&last&&last.step&&turn.guide&&turn.guide.step&&!turn.view.reveal&&last.text===turn.guide.text);
    if(turn.view.finished===true&&S.planned){ const P=S.P, mine=S; S.ask("result",P,{}).then(r=>{ if(mine===S&&S.P===P){ S.result=r.text; draw(); } }).catch(()=>{}); }
  }
  const step=ask=>call(()=>S.ask("turn",S.P,ask),took);
  // The plan's step, over and over: until it has another one, a mod that is wanted comes or goes, or there is something to pick.
  const wanted=view=>view.mods.filter(m=>m.wanted).map(m=>m.text).sort().join("|");
  const keep=()=>call(async()=>{
    const mine=S, words=S.turn.guide.text, had=wanted(S.turn.view); let turn=S.turn, P=S.P, times=0;
    do{ const next=await mine.ask("turn",P,turn.guide.step); if(next.refused||mine!==S) break; turn=next; P=next.P; times++; }
    while(times<200&&turn.view.finished!==true&&!turn.view.reveal&&turn.guide&&turn.guide.step&&turn.guide.text===words&&wanted(turn.view)===had);
    return Object.assign({},turn,{P,times});
  },took);
  function begin(next,opts,words){
    S=next; S.marking=null; said.textContent=words;
    call(async()=>{ const P=await S.ask("start",opts), [turn,outline]=await Promise.all([S.ask("turn",P),S.planned?S.ask("outline"):null]); return {P,turn,outline}; },got=>{ S.P=got.P; S.turn=got.turn; S.outline=got.outline; });
  }
  function planned(){ const solved=SOLVED; $("#pgpaste").value=""; begin({planned:true,ask:(fn,...args)=>solved===SOLVED?solved.practice({fn,args}):Promise.reject(Error("gone"))},{},"You are practicing the craft you planned. Nothing here touches your real items or currency."); }
  function free(craft,words){ const {C,vals}=craft; begin({planned:false,ask:async(fn,...args)=>practiceCall(C,null,{fn,args})},{vals},words); }
  function pasted(text){
    if(picking) pick(false); const field=$("#pgpaste"); field.value=text.replace(/\r/g,"").trim(); field.scrollTop=0;
    // (Where the text fits several kinds of item, the base chosen above decides.)
    const read=practiceRead(text,{base:bases.value}); if(!read.ok){ said.textContent=read.problem+(read.bases?" Choose it under “New base”, then paste it again.":""); return; }
    free(practiceCraft(Object.assign({basePrice:PRICES.basePrice},read)),["You are practicing on a copy of the item you pasted. Your real item stays as it is.",...(read.notes||[])].join(" "));
  }

  tab.addEventListener("click",()=>{ show(true); if(!S.turn){ if(planReady()) planned(); else said.textContent="Pick a base and the mods you want, start with a white one, or paste your own item."; } });
  // Back to the tab one came from: its picks and its plan are still there. (Another tab begins anew, as ever.)
  document.querySelector(".tabs").addEventListener("click",e=>{ if(!open) return; const t=e.target.closest(".tab"); if(!t||t===tab) return; const same=t===current(); show(false); if(same){ e.stopImmediatePropagation(); e.preventDefault(); } },true);
  $("#pgback").addEventListener("click",()=>{ show(false); if(typeof seeAnswer==="function") seeAnswer(); });
  $("#pgplan").addEventListener("click",planned);
  $("#pgpick").addEventListener("click",pickMods);
  $("#pgnopick").addEventListener("click",()=>{ pick(false); offer(); });
  $("#pgpaste").addEventListener("input",e=>{ if(/\n/.test(e.target.value.trim())) pasted(e.target.value); });
  $("#pgstart").addEventListener("click",()=>{
    const n=Number(level.value); if(!Number.isInteger(n)||n<1||n>100){ said.textContent="Type an item level from 1 to 100."; level.focus(); return; }
    $("#pgpaste").value=""; free(practiceCraft({base:bases.value,itemLevel:n,basePrice:PRICES.basePrice}),`You are practicing on a new ${BASES[bases.value].name}, item level ${n}.`);
  });
  out.addEventListener("click",e=>{ if(e.target.closest("#practicethis")&&planReady()){ show(true); planned(); window.scrollTo({top:0}); } });
  // Ctrl+V anywhere on this tab: practice on a copy of that item. (Before the other listeners of the page, which plan with it.)
  document.addEventListener("paste",e=>{ if(!open) return; const text=e.clipboardData?e.clipboardData.getData("text"):""; if(!/^(Item Class|Rarity):/m.test(text)) return; e.preventDefault(); e.stopImmediatePropagation(); pasted(text); },true);
  area.addEventListener("click",e=>{
    const at=x=>e.target.closest(x); let t; if(area.getAttribute("aria-busy")||!S.turn) return;
    if(at("#pgfollow")) step(S.turn.guide.step);
    else if(at("#pgkeep")) keep();
    else if(t=at(".pgtool")){ const tool=S.turn.actions.tools.find(x=>x.id===t.dataset.id); if(tool&&tool.mods){ S.marking=tool.id; draw(".pgmod"); } else if(tool) step({tool:tool.id}); }
    else if(t=at(".pgmod")) step({tool:S.marking,mod:Number(t.dataset.mod)});
    else if(at(".pgcancel")){ S.marking=null; draw(); }
    else if(t=at(".pgpick")) step({pick:Number(t.dataset.n)});
    else if(at(".pgagain")) step({again:true});
    else if(at("#pgundo")) call(async()=>{ const {P}=await S.ask("undo",S.P); return Object.assign(await S.ask("turn",P),{P}); },took);
    else if(at("#pgagain")||at("#pgnew")){ const other=at("#pgnew")?{seed:Math.floor(Math.random()*4294967296)}:{}; call(async()=>{ const got=await S.ask("reset",S.P,other), P=got.P||got; return Object.assign(await S.ask("turn",P),{P}); },took); }
  });
  area.addEventListener("change",e=>{ const t=e.target.closest(".pgomenbox"); if(!t||!S.turn) return; const key=t.dataset.key, on=t.checked; call(async()=>{ const {P}=await S.ask("omen",S.P,key,on); return Object.assign(await S.ask("turn",P),{P,did:S.turn.did}); },took); });
}
