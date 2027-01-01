/* The planner's answer on the page: the order craft-solver.js worked out, as cards, with its shopping list.
 * Loaded after craft-solver.js. No DOM access: it turns a solved craft into HTML. */

// A mod that is marked to remove can be in the way of one you want, too. The engine has it in both of its lists then (toRemove and
// blockers), and on the item it is one mod: blockers[].named says which one it is, and the cards go by its name.
function planNamed(M,p){
  for(const k of p.dead?[]:M.btypes) if(k.name && k.mask.length && p.toRemove.includes(k.name) && !p.blockers.some(b=>b.named===k.name)){
    const same=p.blockers.find(b=>!b.named && b.hasToGo && b.count===1 && b.side===k.side && b.blocks.join()===k.mask.map(i=>M.T[i].name).join()); if(same) same.named=k.name; }
  return p;
}
const pvBlocking=p=>p.blockers.filter(b=>!b.named);
const planAllNamed=plan=>{ if(plan.ok && plan.solution) for(const s of plan.steps) planNamed(plan.solution.M,s.position); return plan; };
// The plan for the page: one, when the search is done. That takes as long as it takes, and nobody is shown anything cheaper to come by before. It is a generator like the search itself
// (planForPageWork): it says how far it is (planWord), and whoever drives it can end it (planDrive). Then the best plan that it had in hand is the answer, and says so (plan.stopped).
// The answer does not go by the time that anything took, so it is the same on every computer, and on one that is busy.
function planForPage(C,options){ return solverRun(planForPageWork(C,options)); }
function* planForPageWork(C,options){ const view=yield* solverForPageWork(C,Object.assign({proof:true,gamble:true},options)); planAllNamed(view.plan); if(view.plan.ok && grantsSkill(C.base)) view.plan.grantsSkill=true; return view; }
// The riskier plan for the one item there is (craft-solver.js, solverRiskPlanWork), worked out when the sure one is there or when there is none: {plan, sim, check} like that one, {ask: true} where the player has to say first what the item is worth, or {none: why}.
// What it is worked out from goes from the sure plan at once, so that nothing keeps it when this is done.
function* planRiskWork(plan,options){
  // (Played out more often than the sure plan: a try is short, and it has to show a chance as well as a cost.)
  const {gamble}=plan, o=Object.assign({trials:1000,steps:150000,seed:12345},options); delete plan.gamble; if(!gamble) return {none:"room"}; const got=yield* solverRiskPlanWork(gamble); if(!got.plan) return got;
  planAllNamed(got.plan); if(grantsSkill(gamble.C.base)) got.plan.grantsSkill=true; const sim=o.trials>0?yield* solverSimulateWork(gamble.C,got.plan.solution,o.trials,o.seed,{most:o.steps}):null, g=got.plan.risk.chance; let check=solverCheck(got.plan.expected,sim,()=>solverSpread(got.plan.solution));
  if(check.agrees && Math.abs(sim.ruined/sim.trials-g)>4*Math.sqrt(g*(1-g)/sim.trials)+0.02) check={agrees:false,verdict:"differs",margin:check.margin,difference:check.difference,note:`Played out, ${sim.ruined} of ${sim.trials} items were ruined. That is more off the chance of ${pvChance(g)} than luck explains. Treat it with care.`};
  // (From here on it keeps only its own steps, and what comes after it has that much less room: solverProveWork.)
  const S=got.plan.solution=yield* solverSlimWork(got.plan.solution); if(plan.proof && S.slim) plan.proof.own+=solverSlimSize(S)+24*S.flat.places; return {plan:got.plan,sim,check};
}
// Does every base of this kind grant a skill? (The client's table of them, CLIENT_FACTS.skillBases. Three amulets do as well: only the text of a pasted item tells.)
const grantsSkill=base=>CLIENT_FACTS.skillBases[/\bWand$/.test(base.name)?"Wands":/\bStaff$/.test(base.name)?"Staves":base.name+"s"]==="all";
// Perfect Flux: "Upgrades the Skills on an item to Level 20". It changes no modifier, so it is no part of the craft: a remark after the finished item. level: that of the pasted item's skill, where
// its text has one; at 20 or more there is nothing to say. The game's text names no other limit.
function perfectFluxNote(plan,level){
  if(!plan.grantsSkill && !(level>0) || level>=20) return ""; const price=priceSource("Perfect Flux")==="guess"?null:PRICES.byName["Perfect Flux"];
  return `Optional: Perfect Flux raises the skill on this item to level 20. ${price==null?"It has no price here. What it costs":`It costs ${costDisp(price)}. That`} comes on top of the cost above.`;
}
// Drives such work to its end in slices, with a turn for everything else in between, so a page or a worker goes on answering. told: gets a word on how far it is, a few times a second.
// hold: gives how many milliseconds the work is to stand still, asked before every slice (somebody waits for something else).
// Returns {done, stop}: done is a promise of what comes of the work. stop() ends it: done is then what it had in hand.
function planDrive(work,told,slice=40,hold=null){
  let begun=false, stopping=false, last=0;
  const done=new Promise((give,fail)=>{
    const go=()=>{ const rest=hold?hold():0; if(rest>0) return void setTimeout(go,rest); try{ for(const from=Date.now();;){ const step=stopping&&begun?work.throw(SOLVER_STOP):work.next(); begun=true; if(step.done) return give(step.value); const now=Date.now(); if(told && now-last>=200){ last=now; told(step.value); } if(now-from>=slice) break; } setTimeout(go,0); }catch(e){ fail(e); } }; go(); });
  return {done,stop:()=>{ stopping=true; }};
}
// The check goes on when the plan is there: its steps are weighed on full items (solverWeigh) until the error of its number is known to a part in 500, or for so many items. Where the
// number is surely off by over half a percent the page then shows what the plan really costs. {tries, margin, cost}: cost, that number, or null where the plan's own holds. null: it cannot be told.
function* planCheckWork(plan){
  const got=yield* solverWeighWork(plan.solution,{steps:plan.length,sharp:0.002,most:PV_CHECKED}); if(!got) return null;
  const real=plan.calculated*(1+got.off), off=Math.abs(real/plan.expected-1); return {tries:got.tries,margin:got.margin,cost:off>0.005 && off>3*got.margin?real:null};
}
// After that check a better lower limit is worked out (solverProveWork), when nothing of the search is left but what it needs. checked: what the check came to (without an answer there is no limit
// either). {least, same, proven}: see solverProveWork; proven: the plan costs no more than that limit, whatever a Reforge can bring back, and the check has found its cost to hold. null: nothing new.
function* planProveWork(plan,proof,checked){
  if(!proof || !checked) return null; const got=yield* solverProveWork(plan,proof); if(!got) return null;
  return Object.assign(got,{proven:checked.cost==null && plan.converged && !plan.stopped && !plan.marksUsed && !plan.solution.base && plan.expected===plan.calculated && plan.expected<=got.least*(1+SOLVER_PROVEN)});
}
// The two, one after the other. told: gets {checked}, then {proved}. The proof goes from the plan at once, so that nothing keeps it when this is done.
function* planAfterWork(plan,told){ const {proof}=plan; delete plan.proof; const checked=yield* planCheckWork(plan); told({checked}); told({proved:yield* planProveWork(plan,proof,checked)}); }
const PV_CHECKED=400000;
// How far a search is, in the player's words.
const pvCount=n=>n>=1000?(Math.round(n/100)*100).toLocaleString("en-US"):String(n);
function planWord(word){
  const of=word.of>word.done?` of about ${pvCount(word.of)}`:"", first=word.first?"First a small search, without the extras. ":"";
  if(word.what==="list") return `${first}Listing every item this craft can come to: ${pvCount(word.done)}${of} so far.`;
  if(word.what==="levels") return `Following the mod levels, for ${OMENS.whittle.n}: ${pvCount(word.done)}${of} items so far.`;
  if(word.what==="simple") return "Looking for a simpler plan that costs about the same."; if(word.what==="over") return "Working out when it's better to start over.";
  return word.what==="check"?"Playing the plan to check what it costs.":`${first}Finding the cheapest step for every one of those items${word.round>1?`, round ${word.round}`:""}.`;      // (rounds: 5 to 12 on most crafts)
}
// What it takes to say what a solved plan does with single items (planStepFor): the plan without the steps that it does not take (solverSlim). steps.get: by the solver's
// key of an item the plan's step for it, what is to go from there, and what can come of it (comes: [what, chance], "" where nothing has changed). It is worked out when it is asked for.
function planKeep(plan){
  // (The cost that a plan gives out can be higher than its own calculation. What is still to go on an item goes with it.)
  const R=solverSlim(plan.solution), more=plan.expected/plan.calculated, {C,M,menu,cost}=R, had=new Map();
  const work=key=>{
    const id=R.index.get(key), a=id==null || R.done[id] || R.through[id]?null:R.choice[id]; if(!a) return id!=null && R.lost && R.lost[id]?{id,ruined:true}:undefined;      // (through: an item in between, while an orb still owes a modifier. ruined: a riskier plan gives the one item up here, craft-solver.js solverRiskWork.)
    const by=new Map(); for(const [chance,to,what] of solverResults(R,id,a)){ const w=to===id?"":what; by.set(w,(by.get(w)||0)+chance); }
    const over=PV_AGAIN[menu[a.m].kind]?solverOver(R,id):null; if(over && over.more) over.more*=more; return {id,m:a.m,toGo:more*R.V[id],...(over?{over}:{}),comes:[...by]};
  };
  // (bones: what the plan's own bones leave on an item, [side ("mark": in the Mark's place, on either), the lord of its omen, the least modifier level of the bone]: planStepFor.)
  // (boneNames: for each of them the bones that leave it so, with the omen that names a lord, in the player's words.)
  const own=solverPlanMenu(R), bones=[], boneNames=[]; for(const a of own) if(a.kind==="desecrate"){
    const b=[a.side,a.lord||null,(CLIENT_FACTS.bones[a.bone]||{}).minModLevel||0], lich=a.lord?Object.keys(a.ledger).map(k=>/^omen:(.+)$/.exec(k)).filter(k=>k && !/_necro$/.test(k[1])).map(k=>(OMENS[k[1]]||{}).n).filter(Boolean):[], name=a.bone+(lich.length?" with "+lich.join(" and "):"");
    let k=bones.findIndex(x=>String(x)===String(b)); if(k<0){ k=bones.push(b)-1; boneNames.push([]); } if(!boneNames[k].includes(name)) boneNames[k].push(name); }
  return {C,M,R,menu,cost,bones,boneNames,steps:{get:key=>{ if(!had.has(key)) had.set(key,work(key)); return had.get(key); }},locks:new Set(own.filter(a=>a.cls && a.cls.lock!=null).map(a=>a.cls.lock))};
}
// What can come of an orb that draws one or two modifiers by weight, or of the Reforge of every mark on the item, on this very item:
// [{chance, what, to}], or null for any other step. The plan's own chances are an average over all items that are alike to it, it knows
// only roughly which modifier is the lowest for Omen of Whittling, and it takes one mark after the other. The rules tell the chances of
// this one; the words are the solver's, by the position that each result comes to. (An Orb of Alchemy clears the item first, so what
// comes of it is the same for all.)
// A Reforge turns every mark, however many: the game sets no limit on Forgemarks. Where that cannot be worked out here, the answer is
// PV_TOO_MANY: the paste box then says that it cannot tell, and gives no number.
// st: the item as it is; seen: its modifiers as the plan sees them; goes: what the omen can take.
let PV_DRAW_WORK=600000; const PV_TOO_MANY="too-many";      // (how many results of single draws are looked at before it gives up; a test lowers it)
function planDraw(M,s,step,st,seen,goes,id){
  const marked=st.mods.filter(m=>m.mark), marks=marked.length; if(!["transmute","augment","regal","exalt","chaos"].includes(step.kind) && step.kind!=="reforge") return null;
  const key=s=>solverKey(s).replace(/~.*/,""), as=new Map(st.mods.map((m,k)=>[m,seen[k]])), look=x=>solverPosition(M,Object.assign({},x,{mods:x.mods.map(m=>as.get(m)||m)})), said=new Map(), by=new Map();
  if(step.two || marks>1){
    // Several draws, one after another, each from the pool that the last one left. What each new modifier is to the goal says what the
    // result is (kind). What a later draw goes by is which of the modifiers that it could give are kept out: so of a new modifier, only
    // the groups that a draw still to come could give (ahead). Items whose new modifiers are alike in both are one, and their chances
    // add up: that is exact, and it keeps the number of items small. (After the last mark of one side, what came on that side is to
    // the other side's draws only what the two sides share: on most bases nothing, on a belt Thorns.)
    const rest=st.mods.filter(m=>!m.mark), bare=m=>m.fractured?Object.assign({},m,{fractured:false}):m, to=(...ms)=>look(Object.assign({},st,{mods:rest.concat(ms.map(bare))})), from=to(), kinds=new Map(), kind=m=>{ const at=m.id+"."+m.ti; if(!kinds.has(at)) kinds.set(at,key(to(m))); return kinds.get(at); };
    // (An item that could not be finished without its marks: one in the middle of a Reforge, with a mod that the first marks have fractured already. No player holds such an item, and what
    // comes of the rest cannot be said in the plan's words. Before, the page stopped with an error here.)
    if(from===SOLVER_DEAD) return PV_TOO_MANY;
    // What the mark can become: an Upgrading one its own modifier (nothing is drawn), the Bloodmark one of its vial's, any other one that rolls on its side.
    const pool=m=>m.keeps?[]:m.mark===BLOOD?bloodPool(M.C.base,m.vial):M.C.table(m.type,MARK_GRADES[m.mark].minLvl).items.map(c=>c.mod);
    // left: the marks still on the item, or null for an orb's second modifier (which may be any). -> what a new modifier keeps out of the draws to come.
    const ahead=left=>{ if(!left) return m=>(m.groups||[]).length?[...m.groups].sort().join("+"):"#"+m.id;
      const groups=new Set(), ids=new Set(); for(const mark of left) for(const c of pool(mark)){ ids.add(c.id); for(const g of c.groups||[]) groups.add(g); }
      return m=>{ const g=(m.groups||[]).filter(x=>groups.has(x)).sort(); return g.length?g.join("+"):ids.has(m.id)?"#"+m.id:""; }; };
    let work=0;
    // -> [[chance, the modifiers that came], ...] after that many draws from this item, or null when it cannot be worked out: too much
    // (PV_DRAW_WORK), or a later mark that nothing can come of on some item (the rules do not say what the game then does).
    const run=(start,turns,next)=>{ let layer=new Map([["",[1,start,[]]]]);
      for(let k=0;k<turns;k++){ const then=new Map(), last=k===turns-1; let taken=null;
        for(const [p,x,added] of layer.values()){ if(k && craftRefusal(M.C,x,next(k))) return null;
          for(const o of craftOutcomes(M.C,x,next(k))){ if(++work>PV_DRAW_WORK) return null; const y=last?null:craftResultState(x,o); if(!last && !taken) taken=ahead(step.two?null:y.mods.filter(m=>m.mark));
            const got=added.concat([o.added]), g=got.map(m=>kind(m)+(last?"":"|"+taken(m))).sort().join(" "), e=then.get(g); if(e) e[0]+=p*o.p; else then.set(g,[p*o.p,y,got]); } }
        layer=then; }
      return [...layer.values()].map(([p,x,added])=>[p,added]); };
    const ends=run(st,step.two?2:marks,k=>step.two&&k?{kind:"roll",ledger:{}}:step);
    if(!ends) return PV_TOO_MANY;
    // (An item that cannot be finished is told as that and nothing else: which of its new modifiers were wanted is no use to anyone.)
    // (Where a wanted modifier has to be fractured: none of the new ones is that one, or one of them has to go. Either way it is lost.)
    for(const [p,added] of ends){ const lost=look(Object.assign({},st,{mods:rest.concat(added)}))===SOLVER_DEAD, what=lost?M.locks?"the wrong mods are fractured, so this item can't be finished":"a fractured mod that has to go":solverAddedText(M,from,to(...added)); by.set(what,(by.get(what)||0)+p); }
    return [...by].map(([what,chance])=>({chance,what,to:-1}));
  }
  const tell=(u,what)=>{ const k=key(u), had=said.get(k); said.set(k,!had?what:had.split(" / ").includes(what)?had:`${had} / ${what}`); };
  if(goes) for(const k of goes){ const u=look(Object.assign({},st,{mods:st.mods.filter((m,i)=>i!==k)})); if(u===SOLVER_DEAD) tell(u,"loses a mod you need for good"); else for(const [,v,what] of solverAdd(M,u,M.sides,step.minLvl,"rare")||[]) tell(v,what); }
  else for(const [,u,what] of solverOutcomes(M,s,step)||[]) tell(u,what);
  for(const o of craftOutcomes(M.C,st,step)){
    const u=look(craftResultState(st,o)), k=key(u); let what=k===key(s)?"":said.get(k);
    // (On an item that has strayed from the plan a roll can come that the solver has no words for: say, when the crafted modifier on it is not the
    // one that the craft began with. Then it is said the way the solver does: what goes, and what has been added.)
    if(what==null){
      const rest=o.removed?look(Object.assign({},st,{mods:st.mods.filter(m=>m!==o.removed)})):s; if(rest===SOLVER_DEAD || u===SOLVER_DEAD) return null;
      const gone=o.removed&&!goes?(solverRemove(M,s,M.sides)||[]).find(([,v])=>v!==SOLVER_DEAD && key(v)===key(rest)):null; if(o.removed && !goes && !gone) return null;
      what=(gone?gone[2]+", then ":"")+solverAddedText(M,rest,u);
    }
    by.set(what,(by.get(what)||0)+o.p);
  }
  return [...by].map(([what,chance])=>({chance,what,to:what?-1:id}));
}
// What the plan does with one real item: an entry like those of plan.steps, or {done: true}, or {outside: why} where it has no step for
// such an item. No search is made. (planForPage, planKeep, planDraw and this are all that the page knows of the solver's insides.)
// why: runes, it is not made for those in the item; illegal, no item can be so; unknown, it never comes to one; blocks, a desecrated
// modifier on it (by) keeps wanted ordinary ones (blocks) off, and the step does not reckon with that. (That it keeps the wanted
// desecrated one off is no news to a plan: an item takes only one, so a reveal that missed is always cleared first.)
// item: {rarity, runes, mods}, each modifier {id, side, ti, crafted, fractured}, {side, unrevealed: true} for one from the plan's own
// bone, or {side, mark: its grade, keeps: {id, ti}} (keeps: the wanted modifier that an Upgrading Forgemark is on; without it, it is on
// another one). The answer names modifiers by their place in that list: goes, the ones Omen of Whittling can take, with levels, that of
// each; on, the one that a Forgemark goes on.
// (from: on an unrevealed modifier, the one of the plan's bones that the player named, {lord, minLvl, names}. bones, in the answer: the plan has a step for the item with each of these bones, and the
// text can't tell them apart. The answer itself is that for the first; plan-ask.js asks where another one's is not the same.)
// (item.had: in a plan that stops before the bone, the wanted desecrated modifier where the item has it already, [{id, side, ti}], beside mods. The plan was made for an item without one: what it
// says of the item without that modifier is not what holds for the item. A step that removes or swaps a modifier can take it, and it holds a slot. So the answer is done, where the rest of the
// item is finished and all of it is one item, or outside: "had". Never a step.)
function planStepFor(kept,item){
  const bones=[], said=planStepOf(kept,item,bones), other=said.done?null:planWhole(kept,item); if(other) return other;
  return bones.length>1?Object.assign(said,{bones}):said;
}
// A plan can leave out picks that need another kind of catalyst than its own ("at least 1 of my picks", solverValues). That is a way to get there, and no change of what the player wants: an item that has enough of all the picks with another kind of
// quality is finished too. The answer then, else null.
function planWhole(kept,item){
  const {whole,valueOut}=kept.C; if(!whole || !valueOut) return null;
  if(!kept.others) kept.others=[...new Set(valueOut.map(x=>x.tool))].map(tool=>{ const tag=Object.keys(CATALYSTS).find(g=>CATALYSTS[g]===tool), C=solverValues(Object.assign({},whole,{qualityTag:tag,qualityPlan:undefined,menu:null})); return {C,M:solverModel(C),menu:[],cost:[],bones:[],boneNames:[],locks:new Set(),steps:new Map()}; });
  for(const k of kept.others){ const said=planStepOf(k,item,[]); if(said.done) return said; } return null;
}
function planStepOf(kept,item,bones){
  const {C,M}=kept, raw=x=>C.base.mods.find(m=>m.id===x.id && (!x.side||m.type===x.side)), wanted=m=>M.T.some(t=>simSatisfies(m,t.flat));
  // (x.unknown: a modifier of the item that the planner does not know, with its side and what the text says of it: unknownMod.)
  // (A rune that the plan takes to be in every item is no news to it.)
  const given=C.runeSteps?C.runesFixed||[]:[C.extraSuffix&&"serles",C.extraCrafted&&"astrids"], runes=(item.runes||[]).filter(r=>!given.includes(r)), at=mods=>({rarity:item.rarity,mods,corrupted:false,sanctified:false,mirrored:false,...(C.runeSteps||runes.length?{runes}:{})});
  const made=(lord,minLvl)=>item.mods.map((x,k)=>x.unknown?unknownMod(x.side,{fractured:x.fractured,crafted:x.crafted,des:x.desecrated,name:x.name},k):x.unrevealed?desUnrevealed(x.side,lord,minLvl):x.mark?forgeMark(x.keeps?sMod(raw(x.keeps),x.keeps.ti):{id:"pasted:"+k,type:x.side,ti:0,groups:[]},x.mark,x.vial):sMod(raw(x),x.ti,{crafted:!!x.crafted,fractured:!!x.fractured,...(x.des?{des:true}:{})}));      // (x.des: an ordinary modifier that is a desecrated one on the item)
  // An unrevealed modifier is what its bone made it: the lord of the omen that was on and the least level of an Ancient bone decide what a reveal can offer, and the item's text has neither.
  // It is from the plan's own bone (plan-ask.js asks), so it is taken as each of the plan's bones leaves it on that side; the ones for which the plan has a step are what the item can be (bones). Without
  // this an item was not known to the plan right after its own Ancient bone, where the typed chance is for that bone.
  const hides=x=>x.unrevealed, known=mods=>{ try{ const s=solverPosition(M,at(mods)); return s!==SOLVER_DEAD && (solverDone(M,s) || !!kept.steps.get(solverKey(s))); }catch(e){ return false; } };      // (an item that cannot be: said further down)
  const hidden=item.mods.find(hides), named=hidden&&hidden.from; if(hidden && !named) (kept.bones||[]).forEach(([side,lord,minLvl],k)=>{
    if(side!=="mark" && side!==hidden.side) return; const same=bones.find(b=>b.lord===lord && b.minLvl===minLvl); if(same){ same.names=[...new Set([...same.names,...kept.boneNames[k]])]; return; }
    if(known(made(lord,minLvl))) bones.push({side:hidden.side,lord,minLvl,names:kept.boneNames[k]}); });
  const from=named||bones[0], real=from?made(from.lord,from.minLvl):made(null,0);
  // A plan with a bone counts a revealed modifier that it did not ask for as unknown, and takes it to be in no other one's way (odd).
  const odd=M.des?real.map((m,k)=>k).filter(k=>real[k].des && !real[k].unrevealed && !M.T.some(t=>t.des && t.id===real[k].id)):[], stand=real.map((m,k)=>odd.includes(k)?desOther(m.type):m);
  if(runes.length && !(C.runeSteps && runeSets(C).some(set=>set.length===runes.length && runes.every(r=>set.includes(r))))) return {outside:"runes"};
  const had=(item.had||[]).map(x=>sMod(raw(x),x.ti,{crafted:!!x.crafted,fractured:!!x.fractured,des:true}));
  if(simStateError({rarity:item.rarity,mods:stand.concat(had)},C.runeSteps?itemCap(C,at(stand)):C.cap)) return {outside:"illegal"};
  // The item as it is, which the plan knows when the craft began with such a modifier; else with the plan's unknown one in its place.
  // (grown: with the item's own quality. That counts only on an item that is finished with it: what another step leaves of it nobody knows.)
  // (The rolls that the item's text gives count for a mod that is asked for by value, solverRolled. increased: what the text says that quality adds to it; else by the mod's kind.)
  const told=item.mods.some(o=>o.increased>0), adds=(m,k)=>{ const o=item.mods[k]; return !item.quality||!(item.quality.pct>0)?0:told?(o&&o.increased)||0:!m.unknown&&!m.unrevealed&&!m.mark&&(raw({id:m.id,side:m.type}).tags||[]).includes(item.quality.tag)?item.quality.pct:0; };
  const look=(list,more,grown)=>{ const mods=list.map((m,k)=>solverRolled(M,m,(item.mods[k]||{}).vals,grown?adds(m,k):0)), st=Object.assign(at(mods),more||{}), s=solverPosition(M,st), dead=s===SOLVER_DEAD; return {st,s,dead,done:!dead&&solverDone(M,s),own:dead?null:kept.steps.get(solverKey(s))}; };
  let x=look(real); const exact=!odd.length||!!x.own||x.done; if(!exact) x=look(stand);
  // The solver also calls an item dead when it has a modifier in a wanted one's place that the plan never meets. Lost is only one that is
  // dead with everything unwanted taken off that an orb can still take off.
  // (A mark is shown as a fractured modifier, but it is not one that stays: a Reforge turns it. An item with a mark that this plan has no
  // use for is one that the plan has no step for, not one that is lost.)
  if(x.dead && solverPosition(M,at(stand.filter(m=>m.fractured&&!m.mark||wanted(m))))===SOLVER_DEAD) x.own=kept.steps.get(solverKey(x.s));
  // The item's own quality (a ring or amulet that has had catalysts; craft-engine.js, CATALYSTS). A wanted modifier that is asked for by
  // value counts with it at a tier that then has the value: an item that is finished with its quality is finished. Any other item the
  // plan takes without its quality and says so (counted: false): what a step leaves of quality is not documented, which is why the plan's
  // own catalysts come last.
  const byValue=m=>m.unrevealed||m.mark?null:M.T.find(t=>!t.des && t.id===m.id && t.side===m.type && typeof t.flat.minValue==="number");
  const q=item.quality && item.quality.pct>0 && M.T.some(t=>typeof t.flat.minValue==="number")?item.quality:null, rolls=item.mods.some(o=>o.vals&&o.vals.length===1) && M.T.some(t=>typeof t.flat.minValue==="number"), says=counted=>({quality:{tag:q.tag,pct:q.pct,name:q.name,counted}});
  if((q || rolls) && !x.done){
    // (How much the quality acts on a modifier: what the item's own text says of it, "— 20% Increased", where it says so of any; else by the
    // modifier's kind in the planner's list.)
    const has=(m,t)=>{ const k=x.st.mods.indexOf(m), v=(item.mods[k]||{}).vals; return withQuality(v&&v.length===1?v[0]:tierFloor(raw({id:m.id,side:m.type}),m.ti),adds(m,k))>=t.flat.minValue; };
    // (One that has the value of itself at a better tier stands as that tier; one that no tier has without quality counts as the plan's own
    // catalysts would make it count, and only where every such modifier on the item has its value.)
    const as=x.st.mods.map(m=>{ const t=byValue(m); return t && t.strict>=0 && m.ti>t.strict && has(m,t)?sMod(raw({id:m.id,side:m.type}),t.strict,{crafted:!!m.crafted,fractured:!!m.fractured}):m; });
    const all=x.st.mods.every(m=>{ const t=byValue(m); return !t || m.ti<=t.strict || has(m,t); }), fine=look(as,all&&M.quality?{quality:{tag:M.quality.tag,pct:M.quality.percent}}:null,true);
    if(fine.done) return {done:true,position:planNamed(M,solverPositionData(M,fine.s)),...(q?says(true):{})};
  }
  const {st,s,own}=x, {mods}=st, position=planNamed(M,solverPositionData(M,s)); if(x.done) return {done:true,position,...(M.reserve&&s.nq&&!s.q&&M.quality?{catalysts:{tool:CATALYSTS[M.quality.tag],percent:M.quality.percent}}:{})};      // (catalysts: what is still to go on the item after the bone)
  // (With one item only an item that nothing can finish any more is the end of the craft, and so is one that a riskier plan gives up although luck could still finish it. dead: it is none of these.)
  if(own && own.ruined || C.oneBase && x.dead && solverPosition(M,at(stand.filter(m=>m.fractured&&!m.mark||wanted(m))))===SOLVER_DEAD) return {ruined:true,dead:x.dead||!(kept.R.hope&&kept.R.hope[own.id]),position};
  if(had.length) return {outside:"had",position};
  // (stranger: the item has a modifier that the planner does not know, and the plan was made for an item without one: it has no kind
  // for one that can go on that side, or no room for a fractured one, which stays. by: its place.)
  const step=own&&kept.menu[own.m], on=step&&step.kind==="mark"?solverMarkTarget(M,st,step.cls):null;
  const stranger=real.findIndex(m=>m.unknown && String(m.id).indexOf(UNKNOWN_MOD)===0 && !m.crafted && !m.des && (m.fractured?!M.leftovers:!M.btypes.some(b=>b.flag==="x" && b.side===m.type)));
  if(!own || step.kind==="mark"&&!on) return stranger>=0?{outside:"stranger",by:stranger,position}:{outside:"unknown",position};
  const off=exact||x.dead?[]:odd.map(by=>({by,blocks:position.missing.concat(position.blocked).filter(n=>M.T.some(t=>!t.des && t.name===n && sharesGroup([real[by]],t)))})).filter(o=>o.blocks.length);
  if(off.length && !PV_AGAIN[step.kind] && !("omen:ab_light" in step.ledger)) return {outside:"blocks",position,...off[0]};      // (starting over or taking it away is right all the same)
  const levels=mods.map((m,k)=>m.unrevealed||m.unknown||m.mark?null:modLevel(C,m.ti!==real[k].ti&&m.id===real[k].id?real[k]:m)), low=Math.min(...levels.filter((l,k)=>l!=null && !mods[k].fractured)), open=solverUnconfirmed(M,s,step,kept.locks);
  const goes="omen:whittle" in step.ledger?mods.map((m,k)=>k).filter(k=>levels[k]===low && !mods[k].fractured):null;
  // (many: a Reforge of more marks than can be worked out for this very item. The plan's own words would be those of the first mark alone,
  // so nothing is said of what comes: the count of the marks, and no results.)
  const risk=kept.R.lost?planRisk(kept.R,st,on?Object.assign({},step,{modId:on.id}):step):null, drawn=planDraw(M,s,step,at(exact?mods:real),exact?mods:stand,goes,own.id), many=drawn===PV_TOO_MANY, results=many?[]:drawn||own.comes.map(([what,chance])=>({chance,what,to:what?-1:own.id}));
  // (The search takes an unrevealed modifier to be from the plan's own bone, with the omen of its lord. On an item where that omen was not used the lord's only modifier is not sure to be offered: then the odds are those of this item, craft-engine.js lordAlone.)
  const bare=step.kind==="reveal"&&M.des&&M.des.cands[0].alone?real.find(m=>m.unrevealed&&!m.lord):null;
  if(bare && results.length===1){ const q=revealChances(C,at(real)).get(M.T[M.des.cands[0].i].id)||0, hit=step.echoes?1-(1-q)*(1-q):q; if(hit>0 && hit<1){ results[0]=Object.assign({},results[0],{chance:hit}); results.push({chance:1-hit,what:"reveals a desecrated modifier that was not asked for",to:-1}); } }
  return {id:own.id,position,step:solverStepText(step),kind:step.kind,ledger:Object.assign({},step.ledger),price:kept.cost[own.m],toGo:own.toGo,...(own.over?{over:own.over}:{}),...(risk?{risk}:{}),results:results.sort((x,y)=>y.chance-x.chance),...(many?{marks:mods.filter(m=>m.mark).length}:{}),
    ...(open.length?{unconfirmed:open}:{}),...(on?{on:mods.indexOf(on)}:{}),...(goes?{goes,levels}:{}),
    // (fewer: the step is the catalysts themselves, and the item has some of that kind, true, or of another kind, false: those go.)
    ...(q?{quality:Object.assign(says(false).quality,step.kind==="quality"?{fewer:step.tag===q.tag}:{})}:{})};
}
// What a step can do to the one item there is, on this very item, by the rules' own chances: {now: how likely this one use ruins it, later: how likely it is that nothing is sure to finish it any more after this, and that it is ruined before something is again,
// open: how likely it is that nothing is sure to finish it any more after this, where the plan can't say how that ends}. null: none of it. R: the solution of a plan for one item, the sure one or a riskier one; a: the step, the plan's own or any other.
// (A step that adds several modifiers, or a Reforge of several marks, has too many results to list. It is taken as the search takes it, one after another, by the averages of the plan.)
function planRisk(R,st,a){
  // (A mod counts by its own roll, as everywhere for a real item: solverRolled.)
  st=Object.assign({},st,{mods:st.mods.map(m=>solverRolled(R.M,m,m.vals))}); const {C,M,lost}=R, sure=R.sure||R.safe, s=solverPosition(M,st), here=s===SOLVER_DEAD?null:R.index.of(s), was=here==null || !!sure[here], out={now:0,later:0,open:0}; let luck=false; if(!C.oneBase || s!==SOLVER_DEAD && solverDone(M,s) || s===SOLVER_DEAD) return null;
  const add=(u,p)=>{ if(u!==SOLVER_DEAD && solverDone(M,u)) return; const i=R.index.of(u); if(u===SOLVER_DEAD || i!=null && lost && lost[i]){ out.now+=p; if(u!==SOLVER_DEAD && R.hope && R.hope[i]) luck=true; } else if(i!=null && !sure[i] && was){ if(lost){ out.later+=p*R.danger[i]; if(R.hopes) luck=true; } else out.open+=p; } };
  // (A mark ruins nothing itself, but nothing else can be done then than to reforge. So it is what the Reforge can do to this item.)
  if(a.kind==="mark"){
    const o=craftOutcomes(C,st,a)[0], after=o?craftResultState(st,o):null, i=after?R.index.of(solverPosition(M,after)):null; if(!after || !was || i!=null && sure[i]) return null;
    const next=i!=null && lost?null:planRisk(R,after,{kind:"reforge",ledger:{}}), later=i!=null && lost?R.danger[i]:next?next.now:0; return later>1e-9?{now:0,later,open:0,...((i!=null && lost?R.hopes:next&&next.luck)?{luck:true}:{})}:null; }
  const walk=(u,step,p)=>{ for(const [q,v] of solverMerge(solverOutcomes(M,u,step)||[])) if(v!==SOLVER_DEAD && v.pend>0) walk(v,{kind:"roll",ledger:{}},p*q); else if(v!==SOLVER_DEAD && a.kind==="reforge" && solverMarked(v)) walk(v,a,p*q); else add(v,p*q); };
  if(a.kind==="alch" || a.two || a.kind==="reforge" && st.mods.filter(m=>m.mark).length>1) walk(s,a,1); else if(a.kind!=="reveal" || C.desChance!=null) for(const o of craftOutcomes(C,st,a)) add(solverPosition(M,craftResultState(st,o)),o.p);
  return out.now+out.later+out.open>1e-9?Object.assign(out,luck?{luck:true}:{}):null;
}
// (100% is said of what is certain only, and 0% of what can't be. What is nearly so is said as that.)
const pvChance=x=>x>=1-1e-9?"100%":x>=0.995?"over 99%":x<=1e-12?"0%":x<0.005?"under 1%":Math.round(x*100)+"%";
const pvBig=x=>x[0].toUpperCase()+x.slice(1);
const pvJoin=list=>list.length<2?list.join(""):list.slice(0,-1).join(", ")+" and "+list[list.length-1];
// When the item is finished, in the player's words.
function planStop(plan){
  const g=plan.goal||{}, some=g.wanted>g.atLeast;
  const have=some?`at least ${g.atLeast} of your ${g.wanted} mods are on${g.must&&g.must.length?`, including ${pvJoin(g.must)}`:""}`:"every mod you want is on";
  // (The ones that have to be fractured: the player's own choice.)
  if((g.fractured||[]).length) return `Stop when ${have}${g.leftovers?some&&g.must&&g.must.length?", and":" and":","} ${pvJoin(g.fractured)} ${g.fractured.length>1?"are":"is"} fractured${g.leftovers?". Extra mods can stay.":", and nothing else is on it."}`;
  return `Stop when ${have}${g.leftovers?". Extra mods can stay.":" and nothing else is."}`;
}
// What else is on the item, as a player would say it. named: which of your mods a mod is in the way of. short: those of
// your mods that the item has exactly one tier too low (pvShort).
function pvExtras(p,named,short){
  const out=[], many=(n,one,more)=>n===1?one:`${n} ${more}`;
  if(p.unrevealed) out.push(p.unrevealedWanted===false?`an unrevealed desecrated ${p.unrevealedSide} that can't be the one you want`:"an unrevealed desecrated mod");
  if(p.abyssalMark) out.push(`the Mark of the Abyssal Lord (a ${p.abyssalMark})`);
  for(const side of ["prefix","suffix"]) for(const [grade,n] of Object.entries(p.marks?p.marks[side]:{})) if(n){
    const mark=(grade==="plain"?"":pvBig(grade)+" ")+"Forgemark"; out.push(many(n,`a ${mark} in place of a ${side}`,`${mark}s in place of ${side}es`));
  }
  for(const name of p.marks&&p.marks.upgrading||[]) out.push(`an Upgrading Forgemark on ${name}`);
  if(p.marks&&p.marks.blood) out.push("a Bloodmark in place of a suffix");
  if((p.toRemove||[]).length) out.push(`${pvJoin(p.toRemove)} (marked to remove)`);
  for(const name of p.resistances||[]) out.push(name);
  const blockers=pvBlocking(p); if(named) for(const b of blockers) out.push(b.blocks.length===1&&short&&short.has(b.blocks[0])?`a mod one tier short of ${b.blocks[0]}`:many(b.count,"a mod","mods")+` in the way of ${pvJoin(b.blocks)}`);
  else if(blockers.length) out.push(many(blockers.reduce((n,b)=>n+(b.count||1),0),"1 mod in the way of one you want","mods in the way of ones you want"));
  for(const side of ["prefix","suffix"]){
    const o=p.others[side], kinds=["crafted","desecrated","fractured"].filter(k=>o[k]), n=o.plain+kinds.reduce((sum,k)=>sum+o[k],0);
    if(n) out.push(`${n} other ${side}${n>1?"es":""}${kinds.length?` (${n===1?kinds[0]:pvJoin(kinds.map(k=>o[k]+" "+k))})`:""}`);
    // (One that the planner doesn't know and that can go. A fractured, crafted or desecrated one is among the others above.)
    if(o.unknown) out.push(o.unknown>1?`${o.unknown} ${side}es that the planner doesn't know`:`1 ${side} that the planner doesn't know`);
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
// A plan with Omen of Whittling goes by the levels of the mods nobody asked for (position.levels; crafted, desecrated and
// fractured ones are not counted). The levels of your mods cut the scale into ranges. levels.lowest: the kinds of mod that have
// one in the lowest range with a mod in it. With more than one kind, each has one there, and which is the lower one is not known.
const pvSide=what=>(/^another (prefix|suffix)$/.exec(what)||[])[1], pvBlocks=what=>(/^a modifier that blocks (.+)$/.exec(what)||[])[1], pvOdd=o=>["crafted","desecrated","fractured"].filter(k=>o[k]);
const pvLowest=p=>p.levels?[...new Set(p.levels.lowest.map(x=>x.what))].sort():[];
const pvMany=(what,p)=>pvSide(what)?p.others[pvSide(what)].plain:pvBlocking(p).reduce((sum,b)=>sum+(b.blocks.join(" and ")===pvBlocks(what)?b.count:0),0)||1;
// A kind of mod, in the engine's words, as a card calls it on this item: "the other prefix", "one of the other suffixes", "the
// mod in the way of ...", or its name. all: the text has already left out the ones that are not counted.
function pvCalled(what,s,short,all){
  const p=s.position, side=pvSide(what), blocks=pvBlocks(what), n=pvMany(what,p), odd=side&&!all?pvOdd(p.others[side]):[];
  return side?(n>1?`one of the other ${side}es`:`the other ${side}`)+(odd.length?` that ${n>1?"aren't":"isn't"} ${odd.join(" or ")}`:"")
    :!blocks?`“${what}”`:n>1?`one of the mods in the way of ${blocks}`:(short.get(s.id)||new Set()).has(blocks)?`the mod one tier short of ${blocks}`:`the mod in the way of ${blocks}`;
}
const pvSpan=r=>r.from==null?`below ${r.below}`:r.below==null?`${r.from} or higher`:`${r.from} to ${r.below-1}`;
const pvMeet=(a,b)=>(a.from==null||b.below==null||a.from<b.below)&&(b.from==null||a.below==null||b.from<a.below);
// The range of the lowest mod over several items, as one text; nothing when it can be any level.
function pvRange(items){
  const low=r=>r.from==null?-Infinity:r.from, high=r=>r.below==null?Infinity:r.below, out=[];
  for(const r of items.map(s=>s.position.levels.range).sort((a,b)=>low(a)-low(b))){ const last=out[out.length-1]; if(last && low(r)<=high(last)){ if(high(r)>high(last)) last.below=r.below; } else out.push({from:r.from,below:r.below}); }
  return out.some(r=>r.from==null && r.below==null)?"":"mod level "+out.map(pvSpan).join(" or ");
}
// All that the plan knows of the levels on one item with several such mods: the lowest range with a mod in it and what is in
// there, and how many are below the levels further up. Where there is more than one kind it is told which (counts[].by): two items
// can agree in the numbers and still need different steps.
const pvKinds=p=>["prefix","suffix"].filter(x=>p.others[x].plain).map(x=>"another "+x).concat(p.toRemove,p.resistances||[],pvBlocking(p).map(b=>"a modifier that blocks "+b.blocks.join(" and ")));
function pvExact(s,short){
  const p=s.position, {of,range,mods,counts}=p.levels, who=pvLowest(p);
  if(mods){
    const [a,b]=mods; if(a.from===b.from && a.below===b.below) return "both mod level "+pvSpan(a);
    return a.what===b.what?`one mod level ${pvSpan(a)}, the other ${pvSpan(b)}`:`${pvCalled(a.what,s,short,true)}: mod level ${pvSpan(a)}, ${pvCalled(b.what,s,short,true)}: ${pvSpan(b)}`;
  }
  const here=counts.find(x=>x.below===range.below), known=(here||{count:range.below==null?of:null}).count, several=who.filter(what=>pvMany(what,p)>1), up=counts.filter(x=>x.count>0 && x.below>range.below), end=up.findIndex(x=>x.count===of);
  if(known===of) return "all mod level "+pvSpan(range);
  const only=known!=null || !pvKinds(p).every(what=>who.includes(what));
  // (How many of a kind are in there is known when the plan tells the kinds apart at this level, or when it is the only kind with
  // several mods. Else it is "other suffixes", one or more.)
  const told=here&&here.by, call=what=>{ const n=told?(told.find(k=>k.what===what)||{}).count:known!=null&&several.length===1?known-(who.length-1):0, kind=pvSide(what)?`other ${pvSide(what)}es`:`mods in the way of ${pvBlocks(what)}`; return pvMany(what,p)<2?pvCalled(what,s,short,true):n?`${n} of the ${kind}`:only&&(who.length<2||several.length>1)?kind:`at least one of the ${kind}`; };
  // Some of a kind, by how many of them there are: "the other prefix", "both other suffixes", "2 of the 3 mods in the way of ...".
  const some=k=>{ const side=pvSide(k.what), blocks=pvBlocks(k.what), kind=side?`other ${side}es`:`mods in the way of ${blocks}`; return k.of===1?pvCalled(k.what,s,short,true):k.count<k.of?`${k.count} of the ${k.of} ${kind}`:`${k.of===2?"both":`all ${k.of}`} ${kind}`; };
  const below=x=>x.count===of?`all below ${x.below}`:(x.by||[]).length>1?`below ${x.below}: ${pvJoin(x.by.filter(k=>k.count).map(some))}`:`${x.count} of the ${of} below ${x.below}`;
  return `mod level ${pvSpan(range)}: ${only?"only ":""}${pvJoin(who.map(call))}${known!=null&&!told&&several.length>1?`, ${known} in all`:""}${range.from!=null?", none lower":""}${(end<0?up:up.slice(0,end+1)).map(x=>"; "+below(x)).join("")}`;
}
// What a card says of the levels on items that read the same otherwise. No item of others, which read the same too and take
// another step, may fit it as well. So: the level of the lowest mod, or also which one that is, or all there is to know.
function pvLevels(items,others,omen,short){
  const p=items[0].position; if(!items.every(s=>s.position.levels) || !others.length&&!omen) return "";
  if(p.levels.of===1){
    const what=p.levels.lowest[0].what, level=pvRange(items), odd=pvOdd(p.others[pvSide(what)]||{}), alone=!["prefix","suffix"].some(x=>pvOdd(p.others[x]).length) && !p.unrevealed && !p.abyssalMark && !p.marks;
    return level&&!alone?`${odd.length?`the one that isn't ${odd.join(" or ")}`:pvCalled(what,items[0],short)}: ${level}`:level;
  }
  const meets=test=>others.some(({position:o})=>o.levels && items.some(({position:q})=>pvMeet(q.levels.range,o.levels.range) && test(pvLowest(q),pvLowest(o))));
  const odd=[...new Set(["prefix","suffix"].flatMap(x=>pvOdd(p.others[x])))], left=odd.reduce((n,k)=>n+p.others.prefix[k]+p.others.suffix[k],0), lowest="the lowest"+(odd.length?` that isn't ${odd.join(" or ")}`:"")+": ";
  if(!omen && !meets(()=>true)) return pvRange(items)&&lowest+pvRange(items);
  if(meets((a,b)=>a.some(what=>b.includes(what)))) return (left?`leaving out the ${odd.join(" and ")} one${left>1?"s":""}, `:"")+[...new Set(items.map(s=>pvExact(s,short)))].join("; or ");
  const by=new Map(); for(const s of items){
    const kinds=pvLowest(s.position), who=kinds.length>1&&pvKinds(s.position).every(what=>kinds.includes(what))?s.position.levels.of===2?"either one":"any of them":kinds.map(what=>pvCalled(what,s,short)).join(" or ");
    if(!by.has(who)) by.set(who,[]); by.get(who).push(s); }
  return lowest+[...by].map(([who,list])=>[who,pvRange(list)].filter(Boolean).join(", ")).join("; or ");
}
// Every way in which the items of one card read: text -> the items that read so.
function pvWays(items,named,short){
  const ways=new Map(); for(const s of items){ const text=pvExtras(s.position,named,short.get(s.id)); if(!ways.has(text)) ways.set(text,[]); ways.get(text).push(s); }
  return ways;
}
// What else is on the items of each card (c.extras). Next to a card with the same heading every way is listed. The levels of the
// mods are told where they decide: where two cards read the same or the same item takes another step at other levels (unlike), and
// on a card with Omen of Whittling. Without such a neighbour "anything else" will do for more than three (c.any).
function pvTellApart(cards,short){
  for(const c of cards){
    if(c.position.dead){ c.extras=[]; continue; }
    const near=cards.filter(x=>x!==c && !x.position.dead && pvItem(x)===pvItem(c)), same=(text,named)=>near.filter(x=>x.step!==c.step).flatMap(x=>pvWays(x.items,named,short).get(text)||[]);
    const omen=pvUses(c,"omen:whittle"), unlike=items=>items.flatMap(s=>(s.unlike||[]).map(levels=>({position:{levels}})));
    let named=true, ways=[...pvWays(c.items,true,short)];
    if(ways.length>3 && !unlike(c.items).length){ const brief=[...pvWays(c.items,false,short)]; if(!brief.some(([text])=>same(text,false).length)){ named=false; ways=brief; } }
    c.extras=ways.map(([text,items])=>{
      const level=pvLevels(items,same(text,named).concat(unlike(items)),omen,short);
      return level&&text.endsWith(")")?`${text.slice(0,-1)}; ${level})`:level?`${text} (${level})`:text; });
    c.any=!near.length && !omen && !unlike(c.items).length && c.extras.length>3;
  }
  return cards;
}
const pvAlsoText=c=>c.any?"anything else":c.extras.join(", or ");
// How an item gets to where nothing can finish it any more, from the results that lead there. (The engine keeps no more of
// such an item than that.)
const pvLost=what=>what.endsWith(SOLVER_WRONG_LOCK)?"the wrong mod is fractured, and that is for good"
  :/^loses /.test(what)?`${what.slice(6)} is gone and can't be put back`:/modifier that has to go$/.test(what)?"a mod you can't keep is fractured, so it stays for good"
  :/^a Bloodforged modifier that was not asked for/.test(what)?"the Bloodmark turns into a Bloodforged mod you didn't ask for, which stays for good":what;
// How a step of a riskier plan ruins the one item there is, where the step itself says it.
const PV_RUINS={fracture:"the Fracturing Orb locks the wrong mod",reforge:"a mark turns into a mod you don't want, which is locked"};
// Positions that show the same wanted modifiers and call for the same step are one card: the player reads
// "none of your mods > start over" once, not once for every kind of miss. (With Omen of Whittling only where the same mod
// goes, so that the card can name it.)
function planCards(plan){
  const cards=new Map(), lost=new Set(plan.steps.filter(s=>s.position.dead).map(s=>s.id)), ruined=plan.steps.filter(s=>s.ruined); planAllNamed(plan);
  for(const s of plan.steps){
    if(s.done || !s.step) continue;
    const p=s.position;
    if(p.dead){ const ways=new Set(plan.steps.flatMap(x=>x.results||[]).filter(r=>lost.has(r.to)).flatMap(r=>r.what.split(" / ")).map(pvLost));
      cards.set("dead",{position:p,step:s.step,kind:s.kind,ledger:s.ledger||{},price:s.price||0,weight:s.chance||0,toGo:s.toGo,results:[],merged:1,items:[s],lost:[...ways]}); continue; }
    // One Reforge turns every Forgemark. The engine takes them one by one; the items in between are never in a player's hand.
    if(s.kind==="reforge" && (p.fractured.length || p.others.prefix.fractured || p.others.suffix.fractured)) continue;
    const key=JSON.stringify([p.rarity,p.on,p.fractured,p.crafted,p.desecrated||[],p.pending>0,!!p.unrevealed,p.unrevealedWanted===false,p.abyssalMark||"",p.runes||[],p.marks||null,p.tiers||null,s.step,"omen:whittle" in (s.ledger||{})?pvLowest(p):0]);
    const c=cards.get(key), w=s.chance||0;
    if(!c) cards.set(key,{position:p,step:s.step,kind:s.kind,ledger:s.ledger||{},price:s.price||0,weight:w,toGo:s.toGo,results:s.results||[],merged:1,items:[s]});
    else {
      const total=c.weight+w; if(total>0) c.toGo=(c.toGo*c.weight+s.toGo*w)/total;
      c.weight=total; c.merged++; c.items.push(s);
    }
  }
  // (A riskier plan for the one item there is ends on an item that it gives up. That is one card, behind all others, with every way that leads there.)
  if(ruined.length) cards.set("ruined",{position:{dead:true},step:"",kind:"ruined",luck:!!plan.risk && !(plan.risk.hopeless>1-1e-6),ledger:{},price:0,weight:0,toGo:0,results:[],merged:1,items:ruined,lost:[...new Set(plan.steps.flatMap(x=>(x.results||[]).filter(r=>r.ruined).flatMap(r=>PV_RUINS[x.kind]||r.what.split(" / ").map(pvLost))))]});
  const short=pvShort(plan);
  return pvTellApart([...cards.values()],short).map(c=>Object.assign(c,{short,unsure:[...new Set(c.items.flatMap(s=>s.unconfirmed||[]))]}));
}
function pvItem(c){
  const p=c.position; if(c.kind==="ruined") return c.luck?"An item that the plan gives up":"A ruined item"; if(p.dead) return "An item that can't be finished any more";
  const rarity=pvBig(p.rarity), runes=(p.runes||[]).length?`; ${escapeHTML(pvJoin(p.runes))} socketed`:"";
  if(p.rarity==="normal") return "A fresh Normal base"+runes;
  if(p.pending>0) return `${rarity} item, partway through an Orb of Alchemy`+runes;
  // (needsQuality: at a tier that has the value asked for only with the quality that the plan's catalysts add at the end.)
  const mark=n=>escapeHTML(n)+(p.tiers&&p.tiers[n]?` (${p.tiers[n]})`:"")+(p.fractured.includes(n)?" (fractured)":(p.desecrated||[]).includes(n)?" (desecrated)":p.crafted.includes(n)?" (crafted)":"")+((p.toFracture||[]).includes(n)?" (still to be fractured)":"")+((p.needsQuality||[]).includes(n)?p.quality?" (with the quality)":" (only with the quality still to add)":"");
  return `${rarity} item with ${p.on.length?pvJoin(p.on.map(mark)):"none of your mods"}${runes}`;
}
// The two ways to give an item up: a step of the player's, not a currency.
const PV_AGAIN={restart:"Start over on a fresh base",rebuy:"Start over: buy another one like the item you started with"};
// How many mods on an item nobody asked for (a mark is none: it stands in the place of one).
const pvJunk=p=>["prefix","suffix"].reduce((n,x)=>{ const o=p.others[x]; return n+o.plain+o.crafted+o.desecrated+o.fractured+(o.unknown||0); },0)+pvBlocking(p).reduce((n,b)=>n+b.count,0)+p.toRemove.length+(p.resistances||[]).length+(p.unrevealed?1:0)+(p.abyssalMark?1:0);
// One number for several items, or the range that theirs are in: "3", "2 or 3", "2 to 6"; "about 97 to 130 ex".
const pvCounts=list=>{ const a=Math.min(...list), b=Math.max(...list); return a===b?String(a):`${a} ${b===a+1?"or":"to"} ${b}`; };
const pvCosts=list=>{ const a=costDisp(Math.min(...list)), b=costDisp(Math.max(...list)), unit=x=>x.replace(/^\S+/,""); return a===b?a:`${unit(a)===unit(b)?a.slice(0,a.length-unit(a).length):a} to ${b}`; };
// Why the plan gives an item up: what is wrong with it, and what it would cost to go on with it against what a new one costs. The numbers are the plan's own (over, on its steps: craft-solver.js, solverGoOnWork). over.more is what it costs more, on
// average, to work on this item until the plan goes on with it than to start over. So over.more and the price of the new one together are what the item is behind a new one. On an item with none of the wanted mods that is what fixing it costs. Of one that
// has some of them on it, "fixing" would be taken for finishing it: there only the difference is said.
// It is called close where that is no more than a quarter of the price of the new one (PV_CLOSE). A plan that goes for less trouble (plan.simple) can give an item up although going on would cost less. Then that is more work, by the plan's count: what it
// takes has the least of cost and work together. (A card can be for several items, and the numbers differ from item to item.)
const PV_CLOSE=0.25;
function pvOver(c){
  const p=c.position; if(!PV_AGAIN[c.kind] || p.dead) return ""; const over=c.items.map(s=>s.over||{}), extras=over.some(o=>o.extras), junk=c.items.map(s=>pvJunk(s.position)), most=Math.max(...junk), on=p.on.length, want=on+p.missing.length+p.blocked.length;
  const bad=`${pvCounts(junk)} ${extras?"extra ":""}mod${most===1?"":"s"}${extras?"":" you don't want"}`, mine=on===want?`all ${want} mods you want`:`${on} of the ${want} mods you want`, has=`Your item has ${!on?most?`${bad} and none that you ${extras?"want":"do"}`:"no mods on it":most?`${mine}, and ${bad}`:`only ${mine}`}.`;
  const more=over.map(o=>o.more).filter(x=>x!=null), n=more.length, below=more.filter(x=>x<0).length, near=more.filter(x=>x<=PV_CLOSE*c.price).length, some=n<over.length, again=c.kind==="rebuy", fresh=again?"another one like your first":"a fresh base", price=costDisp(c.price);
  if(over.some(o=>o.more===undefined)) return `${has} Going on with it would cost more${over.some(o=>o.simple)?" or be more work":""}, on average, than starting over.`; if(!n) return `${has} Nothing is sure to fix it.`;
  const close=near===n?", so it's close":near?", so at times it's close":"", even=below?"but it's more work":"or a little more, so it's close", but=some?`${has} At times nothing is sure to fix it. Where it can be fixed, `:`${has} `;
  if(on || more.some(x=>x<0 && x+c.price<=0)){
    const far=more.map(Math.abs), lo=costDisp(Math.min(...far)), hi=costDisp(Math.max(...far)), none=costDisp(0), go=`${but}${some?"going":"Going"} on with it would cost`, start=`starting over ${again?"with":"on"} ${fresh} (${price})`;
    return below && below<n?`${go} more or be more work, on average, than ${start}.`:hi===none?`${go} about as much as ${start}, ${even}.`:`${go} ${lo===none?`up to about ${hi}`:`about ${pvCosts(far)}`} ${below?"less":"more"}, on average, than ${start}${below?", but it's more work":close}.`;
  }
  const cost=pvCosts(more.map(x=>x+c.price)), fix=`${but}${some?"that":"Fixing it"} would cost about`;
  return cost===price?`${fix} as much as ${fresh} (${price}), ${even}.`:`${fix} ${cost} on average, and ${fresh} costs ${price}${below===n?", but fixing it is more work":below?". Where fixing it is cheaper, it's more work":close}.`;
}
const pvUses=(c,key)=>key in c.ledger, pvWords=c=>c.items.flatMap(s=>s.results||[]).map(r=>r.what);
// The sides on which the Mark of the Abyssal Lord can land.
const pvMarkSides=c=>["prefix","suffix"].filter(x=>pvWords(c).some(w=>w.endsWith("the Mark of the Abyssal Lord as a "+x)));
const pvRune=c=>(Object.keys(c.ledger).find(k=>k.startsWith("rune:"))||"").slice(5);
const pvFlux=c=>pvBig(FLUXES[(Object.keys(c.ledger).find(k=>k.startsWith("flux:"))||"").slice(5)]||"");
// What to do, as a sentence. A reveal and a reforge are things you do at a place, not things you use up.
const pvStep=c=>PV_AGAIN[c.kind]||(c.kind==="ruined"?"Stop here":c.kind==="reveal"||c.kind==="reforge"?pvBig(c.step):c.kind==="socket"?`Use ${ORBS.artificer.n} to add a socket, then put ${pvRune(c)} in it`:"Use "+c.step);
// A step that is taken while a desecrated mod is still unrevealed, and whether it can take that mod. (One that a bone left on the
// other side, in the Mark's place, can't become the wanted mod: there is nothing to wait for, and nothing to reveal.)
const pvWaits=c=>!!c.position.unrevealed && !PV_AGAIN[c.kind] && c.kind!=="reveal" && c.kind!=="reforge";
const pvTakesHidden=c=>pvWords(c).some(w=>w.includes("Unrevealed Desecrated"));
// ---------- a riskier plan for the one item ----------
// What a step can do to the item for good, in red on its card, with the step's own odds (steps[].risk: craft-solver.js solverRiskOf, or planRisk for one real item). now: it can ruin the item itself. later: it can't, but nothing is sure to finish the
// item after it, and what comes then can ruin it: a Forgemark, of which there is no way back but the Reforge.
function pvRisk(c){
  const all=(c.items||[]).map(s=>s.risk||{}), luck=all.some(r=>r.luck), span=k=>{ const list=all.map(r=>r[k]||0), a=Math.min(...list), b=Math.max(...list), x=pvChance(a), y=pvChance(b); return !(b>1e-12)?"":x===y?x:a>1e-12?`${x} to ${y}`:`up to ${y}`; }, now=span("now"), later=span("later"), open=span("open");
  // (luck: some of the items that the plan gives up could still be finished with luck. Then it is the plan that ends, and not for certain the item.)
  if(luck) return [now&&`${pvBig(now)} of the time the plan gives your item up after this: nothing is sure to finish it then.`,later&&`${pvBig(later)} of the time the plan gives your item up later on, after this step.`].filter(Boolean).join(" ");
  return [now&&`${pvBig(now)} of the time this ruins your item for good.`,later&&(c.kind==="mark"?`There is no way back after this. The Reforge that comes next ruins your item ${later} of the time.`:`${pvBig(later)} of the time your item ends up ruined after this.`),
    open&&(open==="100%"?"After this nothing is sure to finish your item any more.":`${pvBig(open)} of the time nothing is sure to finish your item any more after this.`)].filter(Boolean).join(" ");
}
const pvRiskHTML=c=>{ const text=pvRisk(c); return text?`<p class="ruins"><b>⚠ Risk:</b> ${escapeHTML(text)}</p>`:""; };
// What the player has only one of, by the item that the craft begins with.
const pvOnly=plan=>((plan.steps[0]||{}).position||{}).rarity==="normal"?"base":"item";
// Where the risk of the whole plan is, a line for each step that can ruin the item (risk.steps), the one with the most of it first.
function pvRiskWhere(risk){
  const span=x=>{ const a=pvChance(x.least), b=pvChance(x.most); return a===b?a:`${a} to ${b}`; };
  return risk.steps.slice(0,3).map(x=>x.kind==="reforge"?`${(x.marks||[]).length?`${pvJoin(x.marks)}: the Reforge after it`:"The Reforge"} ${x.luck?"ends the plan":"ruins the item"} ${span(x)} of the time. Each mark turns into a random mod that is locked.`
    :x.kind==="fracture"?`Fracturing Orb: it locks one mod at random, for good. ${span(x)} of the time that is a wrong one.`:`${pvBig(x.step)}: ${x.luck?"the plan gives the item up after that":"it ruins the item"} ${span(x)} of the time.`).concat(risk.steps.length>3?[`And ${risk.steps.length-3} more step${risk.steps.length>4?"s":""}.`]:[]);
}
// What "ruined" says. (On most crafts nothing at all leads on from there. Where luck still could, it says that.)
const pvRuined=risk=>risk.hopeless>1-1e-6?"Ruined means that nothing can finish it any more.":"Ruined means that the plan gives it up: nothing is sure to finish it any more.";
// The cost of a riskier plan in words: what it spends on the one item on average, and what that is when it works, where that is another number.
const pvRiskCost=plan=>`about ${costDisp(plan.expected)} on average, however it ends${plan.risk.won>1.05*plan.expected?`, and about ${costDisp(plan.risk.won)} when it works`:""}`;
// The question, for a window of its own: {title, html, yes, no}. plan: the riskier one; safe: what the sure plan costs, as the page shows it (null: there is none). saved: the craft was saved with the riskier plan.
function riskQuestion(plan,safe,saved){
  const {risk}=plan, only=pvOnly(plan), line=x=>`<p>${x}</p>`, even=safe==null?0:((1-risk.chance)*safe-plan.expected)/risk.chance;      // (even: at that worth a finished item costs the same either way, with every ruined one bought again)
  return {title:safe==null?`No plan is sure to work on one ${only}. Take a risk?`:`A cheaper plan, but it can ruin your only ${only}`,yes:"Take the risk",no:safe==null?"Don't take it":"Keep the safe plan",
    html:(saved?line("This craft was saved with the riskier plan."):"")+(safe==null?"":line(`<b>Safe plan:</b> about ${costDisp(safe)}. It is sure to end with your item.`))+line(`<b>Riskier plan:</b> ${pvRiskCost(plan)}.${escapeHTML(pvPlus(plan))}`)
      +`<p class="ruins"><b>${pvBig(pvChance(risk.chance))} chance that it ruins your only ${only}.</b> ${pvRuined(risk)}</p>`+line("<b>Where the risk is</b>")+`<ul>${pvRiskWhere(risk).map(x=>`<li>${escapeHTML(x)}</li>`).join("")}</ul>`
      +(even>0?line(`The risk pays off if this ${only} is worth less than about ${costDisp(even)} to you.`):"")};
}
// The line under the cost of the sure plan (or under the answer that there is none) while a riskier one is at hand, and the one under the cost of the riskier plan: the player can change their mind either way.
const riskierHTML=(plan,safe)=>`<p class="legend planwarn" id="planriskier"><b>There is a ${safe==null?"":"cheaper "}plan that takes a risk:</b> ${pvRiskCost(plan)}. ${pvBig(pvChance(plan.risk.chance))} of the time it ruins your only ${pvOnly(plan)}. <button type="button" class="btn sm ghost" id="seerisk">Look at it</button></p>`;
const riskyHTML=(plan,safe)=>`<p class="ruins" id="planrisk"><b><span id="planchance">${pvBig(pvChance(plan.risk.chance))}</span> chance that this plan ruins your only ${pvOnly(plan)}.</b> ${pvRuined(plan.risk)} ${escapeHTML(pvRiskWhere(plan.risk).join(" "))}</p>`
  +`<p class="legend planwarn" id="plansafer">${safe==null?"No plan is sure to work here.":`The safe plan costs about <span id="safecost">${costDisp(safe)}</span> and can't ruin it.`} <button type="button" class="btn sm ghost" id="takesafe">${safe==null?"Don't take the risk":"Use the safe plan"}</button></p>`;
// Why a step is there, where its name does not say it: what the omen, the Mark, a rune or a Forgemark does here.
function pvReason(c){
  const p=c.position; if(p.dead) return "";
  if(pvUses(c,"omen:whittle")){
    // The mod that goes. All items of the card agree in it, but one can have a single other suffix and the next one three.
    const gone=pvLowest(p).map(what=>[...new Set(c.items.map(s=>pvCalled(what,s,c.short)))].join(", or ")), tops=c.items.map(s=>s.position.levels.range.below), top=tops.includes(null)?null:Math.max(...tops);
    return `The omen makes the orb take the mod with the lowest level. Here that is ${gone.join(" or ")}${gone.length>1?", whichever is lower":""}. `
      +(p.on.some(n=>!p.fractured.includes(n))&&top!=null?`Its level is below ${top}, and your mods that could go are all level ${top} or higher.`:"None of your mods can go.")
      +" With the omen on, hold the orb over the item and the game marks the mod that will go. If it marks one of yours, stop.";
  }
  if(pvUses(c,"ess:"+ABYSS_ESSENCE)){
    const goes=pvUses(c,"omen:sin_cryst")?"prefix":pvUses(c,"omen:dex_cryst")?"suffix":"mod", on=pvMarkSides(c);
    return `One ${goes} goes at random. In its place the item gets “Bears the Mark of the Abyssal Lord”, ${on.length===1?`as a ${on[0]}`:"as a prefix or a suffix, half and half"}. The next bone turns that Mark into a desecrated mod.`;
  }
  if(c.kind==="flux") return `It turns one resistance of another kind into ${pvFlux(c)} Resistance${pvFlux(c)==="Chaos"?"":" of the same tier"}. If there are several it could take, it takes one at random. A fractured mod is never changed.`;
  if(c.kind==="desecrate" && p.abyssalMark) return pvWords(c).some(w=>/not asked for/.test(w))
    ?`The Mark is on the wrong side for your mod. The bone turns it into a desecrated ${p.abyssalMark} you didn't ask for.`
    :`The bone takes the Mark away and puts an unrevealed desecrated ${p.abyssalMark} in its place. It needs no free slot and no Necromancy omen.`;
  // The Fracturing Orb: the one step of an ordinary craft that can leave an item that nothing finishes. Said on the card itself, not only on the card of the lost item.
  // (With a mod that has to be fractured, any other lock ends the item: a wanted one, too.)
  // (With one item only there is no starting over: the card has its own warning, pvRisk.)
  if(c.kind==="fracture" && c.items.some(s=>s.risk)) return `The orb locks one mod at random, for good. ${(p.toFracture||[]).length?`You need it to lock ${pvJoin(p.toFracture)}. If it locks another mod`:"If it locks a mod you don't want"}, nothing ${c.items.some(s=>s.risk&&s.risk.luck)?"is sure to":"can"} finish this item any more.`;
  if(c.kind==="fracture" && (p.toFracture||[]).length) return `The orb locks one mod at random, for good. You need it to lock ${pvJoin(p.toFracture)}. If it locks another mod, this item can't be finished any more, and the plan starts over.`;
  if(c.kind==="fracture") return "The orb locks one mod at random, for good. "+(pvFatal(c)?"If it locks a mod you don't want, this item can't be finished any more, and the plan starts over.":"Every mod it can lock here is one you want.");
  if(c.kind==="socket"){
    const serles=pvRune(c)===AUGMENT_RUNES.serles;
    return `The item can then hold ${serles?"one more suffix":"a second crafted mod, the kind essences give"}. The rune is permanent: you can't take it out or replace it, and nothing else fits in that socket.${serles?` Players report that you can wear only one item with ${AUGMENT_RUNES.serles}.`:""} If your item has a free socket, leave out the ${ORBS.artificer.n}.`;
  }
  if(c.kind==="mark" && Object.values(MARK_TOOLS).some(g=>g.upgrading && pvUses(c,"mark:"+g.upgrading))) return "At the Reforge this mod comes back one tier better and fractured, so nothing can remove it any more.";
  // (A plan that goes by mod levels counts on the lower ones staying, for Omen of Whittling.)
  const side=pvSide((/ on (another (?:prefix|suffix))$/.exec(c.step)||[])[1]), highest=c.kind==="mark" && c.items.some(({position:q})=>q.levels && (side?q.others[side].plain:Math.max(0,...q.blockers.map(b=>b.count)))>1)?"If there is more than one, mark the one with the highest mod level.":"";
  // A Bloodvial: what its mark is for, and that the item gets one try.
  if(c.kind==="mark" && pvVial(c)) return ["The Bloodmark takes that suffix's place. At the Reforge it turns into one of the vial's Bloodforged mods, fractured. An item gets one try: it takes one Bloodmark, and no mark at all once it has a fractured mod.",highest].filter(Boolean).join(" ");
  if(highest) return highest;
  if(c.kind==="reforge"){
    const kept=p.marks&&p.marks.upgrading||[], rolled=["prefix","suffix"].some(x=>p.marks && Object.values(p.marks[x]).some(n=>n>0)), blood=!!(p.marks&&p.marks.blood);
    return [kept.length?`${pvJoin(kept)} ${kept.length>1?"come":"comes"} back fractured, so nothing can remove ${kept.length>1?"them":"it"} any more.`:"",
      rolled?`Each ${kept.length?"other ":""}Forgemark turns into a new random mod that is fractured: it stays for good.`:"",
      blood?`The Bloodmark turns into one of the Bloodforged mods of ${p.marks.blood}, fractured${kept.length||rolled?"":": it stays for good"}. If that isn't one you asked for, this item can't get one any more.`:""].filter(Boolean).join(" ");
  }
  return "";
}
// What an ordinary step is for, where there is nothing special to say of it (pvReason). left: is a wanted mod still missing on the items of this card?
const PV_FOR={
  chaos:"This swaps one random mod for a new one, to try to hit a mod you want.",
  annul:"This takes one mod off, to clear out junk and make room.",
  exalt:"This adds one random mod, to try to hit a mod you want.",
  augment:"This adds one random mod, to try to hit a mod you want.",
  transmute:"This makes the item Magic with a random mod, to try to hit a mod you want.",
  regal:"This makes the item Rare and adds one random mod.",
  alch:"This makes the item Rare with random mods.",
  desecrate:"This adds a hidden desecrated mod. The reveal then offers three, and you take the one you want if it is there.",
  reveal:"This shows what the bone left. Take the mod you want if it is offered."
};
const pvFor=c=>c.position.dead||PV_AGAIN[c.kind]||pvWaits(c)||pvReason(c)?"":PV_FOR[c.kind]||"";
const pvWhy=c=>c.kind==="ruined"?"You have only this one, so the plan ends here.":[pvFor(c),!pvWaits(c)?"":c.position.unrevealedWanted===false?"You don't need to reveal the desecrated mod: it can't be the one you want.":`Don't reveal the desecrated mod yet. ${pvTakesHidden(c)?"This can take it away, and then the reveal would have been wasted.":"If this goes wrong, the reveal would have been wasted."}`,pvReason(c),pvOver(c)].filter(Boolean).join(" ");
// What a step rests on that nobody has confirmed in the game, by the engine's codes (steps[].unconfirmed). Always shown: a
// code that is not in this list still gets a line.
const PV_UNSURE={
  forgemark:()=>"that the new mod comes on the side of the mod you marked, and with the usual odds.",
  bloodmark:c=>c.kind==="reforge"?"how often the Bloodmark turns into each of the vial's mods. Nobody has published those odds; the notes under the plan say what it counts on."
    :"what the Reforge then gives. Nobody has published the odds of a Bloodvial; the notes under the plan say what it counts on.",
  essence_level:c=>`that ${(Object.keys(c.ledger).find(k=>k.startsWith("ess:"))||"ess:an essence").slice(4)} works on an item whose level is too low for its mod. One player saw a Greater Essence do that in patch 0.5. To plan without it, untick “Allow essences above my item's level”.`,
  upgrade_level:()=>"that the better tier can be one your item's level is too low for. Players say it can.",
  breach_on_breach:()=>"that this essence can be used on a Refined Breach Ring and that its 20% adds to the ring's own 25%, as it does on a Breach Ring (two real ones have 60% quality). No Refined Breach Ring with it has been seen; the plan counts on the sum where you asked for both.",
  abyss_mark:c=>c.kind==="desecrate"?"that the desecrated mod comes on the Mark's side, and that the reveal then offers yours as often as you typed."
    :pvMarkSides(c).length>1?"that the bone's mod comes on the side the Mark is on."
    :"that the Mark goes to the side with room when the other side is full, and that the bone's mod then comes on that side. Players say the game may refuse the essence here and take it on another try.",
  flux_table:()=>"which tier it makes. The plan goes by a table in the game's files; nobody has checked that the Fluxes do.",
  two_runes:()=>"that one item can hold both Serle's Triumph and Astrid's Creativity.",
  emotion_side:()=>"which mod goes when the new mod's side is full. The plan takes it to be one from that side, as a player's guide says.",
  before_reveal:c=>"that this works before the desecrated mod is revealed"+(pvTakesHidden(c)?", and that it can take that mod too. One player saw an essence do that.":". So far there is only one player's report, of an essence.")
    +(c.position.unrevealedWanted===false?" If the game doesn't allow it, reveal the mod first: that costs nothing.":""),
  whittle_level:()=>"that a crafted or desecrated mod counts with its own level, and that the omen skips a fractured one. So check the mod the game marks before you click.",
  patch_weight:()=>"how often a mod you want comes now: patch 1.0.1 changed that, its notes give only a percentage, and the planner changed the weight by that much.",
  catalyst_quality:c=>`how many catalysts the ${(/(\d+)% quality/.exec(c.step)||[])[1]||"full"}% take. The plan counts one for each 1%; guides say a catalyst adds 1 to 2%, so you may need fewer.`,
};
const pvUnsure=c=>c.unsure.map(code=>PV_UNSURE[code]?PV_UNSURE[code](c):`part of this step (${code}). The notes under the plan say more.`);
// The same over a whole plan: every reason once, in the order of the cards. texts: the reasons; at: for every card the numbers of its reasons (from 1); cards: for every reason
// the numbers of its cards (from 1). The plan says each reason once at its top, and a card only carries a mark with the numbers.
function pvUnsureNotes(cards){
  const texts=[], at=cards.map(c=>[...new Set(pvUnsure(c).map(text=>{ let k=texts.indexOf(text); if(k<0) k=texts.push(text)-1; return k+1; }))]);
  return {texts,at,cards:texts.map((_,k)=>at.map((list,i)=>list.includes(k+1)?i+1:0).filter(Boolean))};
}
const pvNoteWords=list=>`note${list.length>1?"s":""} ${pvJoin(list.map(String))}`;
// What can come out of the step on a card of one item, likeliest first. Results that read the same are told once, with their
// chances together; one that leads back to the same item (a mod goes and its like comes) says so. (With Omen of Whittling the
// reason has said what goes, so only what comes is left to tell.)
function pvResults(c){
  const told=pvUses(c,"omen:whittle")&&pvLowest(c.position).length===1, by=new Map();
  for(const r of c.results){ const what=r.to===c.items[0].id?"back to this card":(told?r.what.replace(/(^| \/ )removes .+?, the lowest in level, then /g,"$1"):r.what).replace(/ \/ /g,", or "); by.set(what,(by.get(what)||0)+r.chance); }
  return [...by].sort((a,b)=>b[1]-a[1]).slice(0,5).map(([what,chance])=>`${pvChance(chance)} ${what}`);
}
const pvMarks=p=>p.marks?(p.marks.upgrading||[]).length+(p.marks.blood?1:0)+["prefix","suffix"].reduce((n,x)=>n+Object.values(p.marks[x]).reduce((a,b)=>a+b,0),0):0;
// The Bloodvial that a step uses (its name; "" for any other step).
const pvVial=c=>(Object.keys(c.ledger).find(k=>k.startsWith("mark:") && Object.prototype.hasOwnProperty.call(CLIENT_FACTS.bloodvials||{},k.slice(5)))||"").slice(5);
// Results are exact for one position; a merged card has several, so it only says what comes next. A Reforge of several
// Forgemarks has more to it than the one the engine takes first. One certain result that the reason tells is not said twice.
const pvOneResult=c=>c.merged===1 && !PV_AGAIN[c.kind] && c.kind!=="ruined" && c.results.length>0 && !(c.results.length===1 && pvReason(c)) && !(c.kind==="reforge" && pvMarks(c.position)>1);
// What tells the item on a card, next to its heading. (There is nothing to say of a fresh base.)
const pvTell=c=>c.luck?"You get here when nothing is sure to finish the item any more, and going on costs more than it is worth to you":c.position.dead?(c.lost.length?`You get here when ${c.lost.length>4?"a mod you need is gone for good, or one you can't keep is fractured":c.lost.join(", or when ")}`:"")
  :c.position.pending>0||c.position.rarity==="normal"&&pvAlsoText(c)==="nothing else"?"":`Also on it: ${pvAlsoText(c)}`;
// A long list of what else can be on the items of a card is folded: hardly anyone needs it, and it buried the step.
const PV_LONG=110, pvTellHTML=text=>!text?"":text.length<=PV_LONG||!text.startsWith("Also on it")?`<p class="why">${escapeHTML(text)}.</p>`:`<details class="alsoon"><summary>What else can be on it</summary><p class="why">${escapeHTML(text)}.</p></details>`;
// goal: the wanted mods by name (planGoal). A row of marks shows which of them are on the item, and the card carries that for the look-up.
// notes: the numbers of the notes at the top of the plan that say what this step rests on (pvUnsureNotes). The card has a short mark for them, not the reasons again.
function planCardHTML(c,n,goal=[],notes=pvUnsure(c).map((_,k)=>k+1)){
  const line=(text,cls)=>text?`<p class="${cls||"why"}">${text}</p>`:"", dead=!!c.position.dead, on=goal.map((name,k)=>!dead&&c.position.on.includes(name)?k:-1).filter(k=>k>=0), rarity=dead?"dead":c.position.rarity;
  return `<div class="step"><div class="num">${n}</div><div class="card is-${rarity}${PV_AGAIN[c.kind]?" over":""}${pvRisk(c)?" risky":c.kind==="ruined"?" ruined":""}" data-rarity="${rarity}" data-on="${on.join(" ")}"><div>${goal.length&&!dead?`<div class="pips" aria-hidden="true">${goal.map((_,k)=>`<i${on.includes(k)?' class="on"':""}></i>`).join("")}</div>`:""}<h4>${pvItem(c)}</h4>${pvTellHTML(pvTell(c))}</div>
    <div><p class="act"><b>${escapeHTML(pvStep(c))}</b>${c.kind==="ruined"?"":` <span class="price">${costDisp(c.price)}</span>`}</p>${pvRiskHTML(c)}${line(escapeHTML(pvWhy(c)))}${line(pvOneResult(c)?`Then: ${pvResults(c).map(escapeHTML).join(" · ")}`:"")}${
    notes.length?line(`<b>⚠ Not confirmed:</b> <button type="button" class="tonote linkish" data-n="${notes[0]}">${pvNoteWords(notes)} at the top</button>`,"unsure"):""}</div></div></div>`;
}
// The wanted mods, by the names that the plan's positions use.
const planGoal=cards=>[...new Set(cards.filter(c=>!c.position.dead).flatMap(c=>[...c.position.on,...(c.position.missing||[]),...(c.position.blocked||[])]))].sort();
// The look-up over the cards: what the item is and which of the wanted mods are on it. (The page shows and hides the cards by it.)
function planLookupHTML(cards,goal){
  const kinds=["normal","magic","rare"].filter(r=>cards.some(c=>!c.position.dead&&c.position.rarity===r)); if(cards.length<5||!goal.length) return "";
  const pick=(name,value,label,type,more="")=>`<label><input type="${type}" name="${name}" value="${value}"${more}>${label}</label>`;
  return `<fieldset class="lookup"><legend class="legend">Find your item</legend>${pick("lookrarity","","Any rarity","radio"," checked")}${kinds.map(r=>pick("lookrarity",r,pvBig(r),"radio")).join("")}<span class="gap"></span><span>It has:</span>${goal.map((name,k)=>pick("lookon",k,escapeHTML(name),"checkbox")).join("")}
    <output id="lookupsays"></output><button type="button" class="btn sm ghost" id="lookupall" hidden>Show all cards</button></fieldset>`;
}
// What the plan does first. Its list begins with the item that the craft begins with (craft-solver.js, solverBranches), and it has one step for that.
function planFirst(plan,cards){
  const s=plan.steps[0], n=s&&s.step&&!s.done?cards.findIndex(c=>c.items.includes(s)):-1; if(n<0) return null;
  return {card:cards[n],n:n+1};
}
// When to start over: the cards that say so. There is no rule behind it but the plan's own choice for each item, so only the cards are named.
function planAgainHTML(cards){
  const at=cards.map((c,k)=>PV_AGAIN[c.kind]?k+1:0).filter(Boolean), link=n=>`<button type="button" class="tocard linkish" data-n="${n}">${n}</button>`;
  return !at.length?"None of the cards below says to start over.":at.length===1?`Start over when your item is the one on card ${link(at[0])}.`:at.length<=5?`Start over when your item is one of those on cards ${at.slice(0,-1).map(link).join(", ")} and ${link(at[at.length-1])}.`
    :`Start over on ${at.length} of the ${cards.length} cards below. There's no simple rule for it: paste your item, or find its card.`;
}
// What an average craft uses up. The numbers are the plan's own (how many of each tool a finished craft uses on average,
// starting over included), so the list always adds up to the plan's cost. The first base or item is not part of either.
const PV_RARE=0.05;   // a tool that fewer than one craft in twenty needs is only named
const PV_SOURCE={manual:["","your price"," ✏️"],live:["","live price",""],unit:["","the unit prices are measured in",""],
  builtin:[" na",`built-in estimate from ${FALLBACK_DATE}`," est."],guess:[" na","no price available: rough guess"," ?"],unknown:[" na","unknown source"," est."]};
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
      rows.push(`<label class="shopitem"><input type="checkbox"><span class="qty">×${qty.toLocaleString()}</span><span>${escapeHTML(name)}</span><span class="price${cls}" title="${why}">≈ ${costDisp(unit*qty)}${mark}</span></label>`);
    }
    const found=(plan.steps[0].position||{}).rarity!=="normal", lots=[];      // the craft starts from an item, not from a fresh base
    const lot=(n,what,price,first)=>lots.push(`About <b>${Math.max(1,Math.round(n+(first?1:0))).toLocaleString()}</b> ${what}${first?", counting the first. After the first":""}: ≈ ${costDisp(price*n)} at your price of ${costDisp(price)} each.`);
    if(again>0) lot(again,"items like the one you start with",startPrice,true);
    if(bases>0) lot(bases,found?"fresh bases":"bases in all",basePrice,!found);
    const box=lots.length?`<div class="shoplist"><h4>Bases</h4>${lots.map(x=>`<p style="margin:0">${x}</p>`).join("")}</div>`:"";
    return box+`<div class="shoplist"><h4>Shopping list <span class="legend">rough amounts, to have before you start</span></h4>${rows.join("")}
    ${rare.length?`<p class="legend" style="margin:8px 0 0"><b>Rarely needed</b> (fewer than 1 craft in 20): ${escapeHTML(pvJoin(rare))}.</p>`:""}
    <div class="shoptotal">${lots.length?"Together with the bases":"In all"}: ≈ <b>${costDisp(plan.expected)}${escapeHTML(pvPlus(plan))}</b> <span class="legend"><span id="listsays">on average, the same as the plan's cost</span> · buying the rounded-up amounts in this list ≈ ${costDisp(stock)}</span></div>
    <p class="legend" style="margin-top:8px">${plan.risk?`Amounts are the average for your one ${pvOnly(plan)}, whether it is finished or ruined, rounded up.${plan.risk.won>1.05*plan.expected?` A craft that works needs more: about ${costDisp(plan.risk.won)} in all.`:""}`:"Amounts are the average for one finished item, starting over included, rounded up."} One craft can need far fewer or far more. ${priceSourceNote(used.map(([name])=>name))}</p></div>`;
  });
}
// The tools a plan had to do without, and the way to type a price for them.
// A pick that the plan leaves out because it needs another kind of catalyst than the plan's own (plan.valueOut): said right under the cost.
const pvValueOut=plan=>(plan.valueOut||[]).length?`<p class="legend planwarn" id="planleftout"><b>Left out:</b> ${escapeHTML(pvJoin(plan.valueOut.map(x=>`“${x.name}”`)))}. Only ${escapeHTML(pvJoin([...new Set(plan.valueOut.map(x=>x.tool+"s"))]))} make ${plan.valueOut.length>1?"them":"it"} that large, and an item takes one kind of catalyst${plan.quality?`. This plan uses ${escapeHTML(plan.quality.tool)}s`:""}. Your other picks are enough for what you asked.</p>`:"";
const pvSkipped=names=>names.length?`<p class="legend planwarn"><b>Skipped because there's no price:</b> ${escapeHTML(pvJoin(names))}. <button class="btn sm ghost typeprices" type="button">Type prices</button></p>`:"";
// Can a result of this card's step leave an item that cannot be finished? (The engine's word for the Fracturing Orb's bad result, craft-solver.js.)
function pvFatal(c){ return JSON.stringify([c.results||null,(c.items||[]).map(i=>i.results||i.outcomes||null)]).includes("has to go"); }
// No reveal chance is typed, and a bone could give these wanted mods (plan.boneUntyped): the bone is a tool that was skipped, like one without a price.
const PV_CHANCE_FIELD="🦴 Chance that one reveal offers a mod I want";
// The yardstick (plan.boneYard; craft-engine.js, boneYard): what the chance of a reveal would be IF reveals drew their three offers by the roll weights. Nobody knows that they do.
// It is a hint beside the field and in the notes of a plan, and never part of a cost. Percentages have two significant digits; a ratio is whole from 10 up, with one decimal below.
function pvAbout(x){ const p=100*x; return p>=100-1e-7?"100%":p>=99.5?"over 99%":p<0.001?"less than 0.001%":Number(p.toPrecision(2))+"%"; }
function pvTimes(x){ return x>=9.95?String(Math.round(x)):String(Math.round(x*10)/10); }
// One mod: a full sentence. Several: one frame, then the three likeliest, and how many more there are. The part for an Ancient bone is left out where there is none for the mod.
function pvYardText(plan){
  const yard=plan&&plan.boneYard||[]; if(!yard.length) return "";
  if(yard.length===1){ const y=yard[0]; return `If reveals follow the roll weights, “${y.name}” would come up in about ${pvAbout(y.chance)} of them with a Gnawed or Preserved bone, about ${pvAbout(y.echoes)} with Omen of Abyssal Echoes too${y.ancient!=null?`, about ${pvAbout(y.ancient)} with an Ancient bone`:""}. Nobody has confirmed that.`; }
  const shown=yard.slice(0,3), more=yard.length-shown.length, old=shown.some(y=>y.ancient!=null);
  return `If reveals follow the roll weights, this is how often each mod would come up with a Gnawed or Preserved bone (in brackets: with Omen of Abyssal Echoes too${old?", then with an Ancient bone":""}): `
    +shown.map(y=>`“${y.name}” about ${pvAbout(y.chance)} (${pvAbout(y.echoes)}${!old?"":y.ancient!=null?`, ${pvAbout(y.ancient)}`:", not with an Ancient bone"})`).join("; ")+(more?`; and ${more} more, lower`:"")+". Nobody has confirmed that.";
}
// The hint beside the field for the chance (index.html, #desyard): the same words, for the plan that is shown. Empty where the plan has no yardstick.
function pvYardHint(plan){ return plan&&plan.ok!==false?escapeHTML((pvYardText(plan)+pvOnlyBones(plan)).trim()):""; }
// What the page remembers of a plan for the next one (index.html, BONE_LAST): the typed chance, and per side the mod that the typed number is for. null: no typed chance for an ordinary mod.
function pvBoneMemo(plan){ const d=plan&&plan.desecration; return d&&d.inPlan&&d.easiest?{chance:d.chance,chanceFor:d.chanceFor||null,easiest:Object.assign({},d.easiest)}:null; }
// Which bone the typed chance is for (des.chanceFor; the choice beside the field, index.html #desfor): said only of an Ancient one, the other is the default.
const pvForBone=des=>des&&des.chanceFor==="ancient"?" for an Ancient bone":"";
// The typed chance beside the yardstick, where it is more than three times that: one line per side (des.suggest; craft-solver.js, solverBoneSuggest).
const pvBoneHigh=des=>(des.suggest||[]).filter(s=>s.times>3).map(s=>` You typed ${+(100*des.chance).toFixed(2)}% for “${s.name}”. That is ${pvTimes(s.times)} times what the roll weights suggest${des.chanceFor==="ancient"?" with an Ancient bone":""}.`).join("");
// The typed number is the same as in the last plan, and it is now for another mod (was: pvBoneMemo of the last plan): one line per side where that is so.
// (Not where the bone that the number is for was changed: then it is another number.)
const pvBoneMoved=(des,was)=>!was||!was.easiest||!des.easiest||Math.abs(was.chance-des.chance)>1e-9||(was.chanceFor||null)!==(des.chanceFor||null)?"":["prefix","suffix"].filter(side=>was.easiest[side]&&des.easiest[side]&&was.easiest[side]!==des.easiest[side])
  .map(side=>` Your typed ${+(100*des.chance).toFixed(2)}% was for “${was.easiest[side]}” in the last plan. Now it is for “${des.easiest[side]}”, because your list of mods changed. Check that the number still fits.`).join("");
// A mod that only desecration gives has no roll weights, so no yardstick.
const pvOnlyBones=plan=>plan.desecration&&plan.desecration.target&&!plan.desecration.any?` Only bones give “${plan.desecration.target}”, so there are no roll weights to go by.`:"";
const pvNoChance=plan=>(plan.boneUntyped||[]).length?`<p class="legend planwarn"><b>Skipped:</b> bones, because no reveal chance is typed${plan.boneUnpriced?" and no bone for this item has a price":""}. A bone could give ${escapeHTML(plan.boneUntyped.map(n=>`“${n}”`).join(" or "))}, and that could make this craft cheaper.${pvYardText(plan)&&" "+escapeHTML(pvYardText(plan))} To plan with bones, type your chance under the list of mods, at “${PV_CHANCE_FIELD}”${plan.boneUnpriced?", and what a bone costs under My prices":""}. <button class="btn sm ghost typechance" type="button">Type the chance</button>${plan.boneUnpriced?' <button class="btn sm ghost typeprices" type="button">Type prices</button>':""}</p>`:"";
// A mod that only desecration gives is wanted and no reveal chance is typed (plan.conditional): the plan stops before the bone, and every cost says that the bone comes on top.
const pvBoneFor=plan=>plan.desecration&&plan.desecration.target?`“${plan.desecration.target}”`:"your desecrated mod", pvPlus=plan=>plan&&plan.conditional?` + the bone for ${pvBoneFor(plan)}`:"";
// Wanted mods that a bone might give and that this plan does not take from one (plan.boneOut): the ones still to get, by name. One that is on the item from the start and stays is not named.
function pvBoneOut(plan){
  const all=plan.boneOut||[]; if(!all.length) return "";
  const had=((plan.steps&&plan.steps[0]||{}).position||{}).on||[], get=all.filter(x=>!had.includes(x.name));
  return get.length?`Not taken from a bone in this plan: ${pvJoin(get.map(x=>`“${escapeHTML(x.name)}” (${x.why==="value"?"you asked for it by value, and which tier a reveal gives is not known":"you kept the bone for another mod"})`))}. A craft that takes ${get.length>1?"one of them":"it"} from a bone could cost less.`
    :"You kept the bone for one mod, so this plan never uses it to bring back a mod that is on your item. A craft that does could cost less.";
}
const pvBytes=n=>n>=2**30?`${(n/2**30).toFixed(1).replace(/\.0$/,"")} GB`:`${Math.round(n/2**20)} MB`;
// Why there may be a cheaper plan than this one, in the player's words, and how much can still be saved at most. {why: sentences, most: one, stopped: one or none}, or null where the plan is proven the cheapest.
// (Of a simple plan, plan.simple: why there may be a cheaper one than the cheapest that was found. That there is a cheaper one than this is known, and said by pvSimple. most is about this plan all the same.)
function planOpen(plan){
  if(plan.provenCheapest) return null; if(solverDearer(plan)){ const {why,stopped}=planOpen(Object.assign({},plan,plan.simple.cheapest,{simple:null}))||{why:[],stopped:""}; return {why,stopped,most:planMost(plan)}; } const w=plan.whittling||{}, omen=OMENS.whittle.n, short=plan.stopped?"time":plan.spent?"work left":"room", ways=[...(plan.either||[]),...(plan.oneWay||[])].map(escapeHTML), {least,expected}=plan, why=[];
  const large=[plan.marksPerItem===0?"Forgemarks":"",plan.abyss===false?ABYSS_ESSENCE:"",plan.runesDropped?"runes":"",plan.fluxes===false?"Fluxes":plan.fluxes==="few"?"every use of the Fluxes":""].filter(Boolean);
  if(large.length) why.push(`The search had no ${short} for ${pvJoin(large)}.`);
  if(w.tooLarge) why.push(`${omen} wasn't tried: the search had no ${short} for it.`);
  if(w.linesOf) why.push(`For ${omen} the plan only tells ${w.lines} of the ${w.linesOf} levels of your mods apart, so it uses the omen less than it could.`);
  if(w.without) why.push(`With ${omen} the search had no ${short} for ${pvJoin(w.without)}.`);
  if(ways.length) why.push(`${pvJoin(ways)} can roll or come from an essence. The search had no ${short} to look at both in full.`);
  if(!plan.converged && !plan.stopped) why.push(plan.memory && plan.memory.short?"The search ran out of memory before it was done.":plan.spent?"The search gave up after a set amount of work, the same on every computer, before it was done.":"The search ended before it was sure of the cheapest plan.");
  else if(plan.spent && !plan.stopped) why.push("The search used up its set amount of work, the same on every computer, so it may have left something out.");
  if(plan.boneDropped) why.push("The bone was left out: with it the search gave up after a set amount of work, the same on every computer, and had no cheaper plan.");
  if(plan.memory && plan.memory.short && !plan.stopped) why.push(`It could use ${pvBytes(plan.memory.most)} of memory on this PC. Close other programs and try again to let it look further.`);
  // (marksLimited: the search had Forgemarks as steps and placed that many per item at most, because it had no room for more or was asked to, marksAsked. The game sets no limit,
  // so a plan with more could cost less; cheapestWithinMarks: nothing else stands against this plan.)
  // (marksUntried: marks that the rules also allow on a wanted mod, which the search does not try; cheapestButForMarks: nothing else stands against this plan.)
  const marks=plan.marksLimited || plan.marksUntried;
  // (boneOpen: a bone is in the craft and the plan is not proven: the search takes one mod per reveal and no bone without a Necromancy omen, and the lower limit counts on both.
  // boneOut: pvBoneOut.)
  if(plan.boneOpen) why.push("The plan counts on one mod per reveal and never uses a bone without a Necromancy omen; a craft that gains from either could cost less.");
  if(pvBoneOut(plan)) why.push(pvBoneOut(plan));
  // (valueOut: a pick that needs another kind of catalyst than the plan's was left out, craft-solver.js solverValues.)
  if((plan.valueOut||[]).length) why.push(`This plan leaves ${escapeHTML(pvJoin(plan.valueOut.map(x=>`“${x.name}”`)))} out, because an item takes one kind of catalyst. A craft that goes for ${plan.valueOut.length>1?"one of them":"it"} instead could cost less.`);
  if(!why.length && !plan.stopped && !plan.otherwiseCheapest && !(marks && (plan.cheapestWithinMarks || plan.cheapestButForMarks || !(w.refused || w.searched)))) why.push(w.refused?`${omen} could help, but the search found no plan with it that is sure to finish.`:w.searched?"You can see more of the mod levels on your item than this plan goes by.":"Some tools were left out of the search.");
  if(plan.marksLimited){ const n=plan.marksLimited===1?"one Forgemark":`${["","one","two","three","four","five"][plan.marksLimited]||plan.marksLimited} Forgemarks`;
    why.push(`The game sets no limit on the Forgemarks an item can carry. ${plan.marksAsked?`This search was asked to put ${n} on an item at most`:`The search had no ${short} for more than ${n} on one item`}, and a craft with more of them on one item could cost less.`); }
  if(plan.marksUntried) why.push(`The planner doesn't yet try putting a ${plan.marksUntried.join(" or a ")} on a mod you want to keep. The rules allow it, and it could make the craft cheaper.`);
  if(plan.fluxOpen) why.push(fluxOpenNote(plan.fluxOpen));
  // (What can be saved at most: the engine's lower limit for every plan there is, by its averages.)
  return {why,most:planMost(plan),stopped:plan.stopped?"You stopped the search before it was done. This is the best plan it had found.":""};
}
// The lines of its own that a base has in the game (base-items.js), for an item card. Where a base comes with one of several skills the list marks each with {variant:N}: no item has them all, so they are folded away and named as what they are.
function ownLinesHTML(text){
  const all=String(text||"").split("\n").filter(Boolean), one=all.filter(l=>/^\{variant:/.test(l)).map(l=>escapeHTML(l.replace(/^(\{[^}]*\})+/,""))), own=all.filter(l=>!/^\{variant:/.test(l)).map(escapeHTML); if(!all.length) return "";
  return `<div class="ip-own">${own.join("<br>")}${one.length?`<details><summary>Comes with one of ${one.length} skills</summary>${one.join("<br>")}</details>`:""}${/Catalysts can be applied/.test(text)?"<br>(The planner and Practice can't use catalysts on this base yet.)":""}</div>`;
}
// How much can still be saved at most, in a sentence.
// (Of the cost shown, or of what the plan costs by the averages of the limit, whichever is more: that is its own number, calculated, or sameCost where that one goes by other averages. A plan with a mark
// in it costs something else where the Reforge does: no share then.)
function planMost(plan){
  const {least,expected}=plan, save=least>0?1-least/Math.max(expected,plan.proved?plan.sameCost||plan.calculated||0:0):null;
  return least>0 && plan.marksUsed?`No plan costs less than ${costDisp(least)}, by the planner's averages.`:save==null?"How much a better plan could save isn't known.":costDisp(least)===costDisp(expected)||save<0.005?"It can't save much: under 1%.":`At most ${Math.ceil(100*save)}% could be saved: no plan costs less than ${costDisp(least)}, by the planner's averages.`;
}
// ---------- a simple plan ----------
// plan.simple (craft-solver.js, solverSimpleWork): the plan is not the cheapest that was found, but one that costs a little more, throws fewer bases away and takes fewer steps. The page never calls it the cheapest, and says what it costs more and what
// that buys. (One that costs the same is the cheapest too, and needs no word: solverDearer.)
// A number of bases or steps, on average: 7,700, 207, 2.4.
const pvAmount=n=>n>=1000?pvCount(n):n>=9.95?String(Math.round(n)):String(Math.round(10*n)/10);
// A cost rounded up, as it is shown: nothing below it is shown for more.
const pvNoLess=ex=>{ const cur=PRICES.display||"exalted", rate=cur==="exalted"?1:(PRICES.rates||{})[cur]||1, x=ex/rate; return costDisp((x<=9.9?Math.ceil(10*x-1e-9)/10:Math.ceil(x-1e-9))*rate); };
// Is the cheapest plan that was found the cheapest there is? As soon as the search has said so, or the better limit that comes after the plan (plan.proved), which holds by the planner's averages.
const pvCheapestProven=({simple,proved,least,stopped,converged})=>simple.cheapest.provenCheapest || !!proved && simple.cheapest.plain && converged && !stopped && simple.cheapest.expected<=least*(1+SOLVER_PROVEN);
// The line under the cost when the check of the plan is done, and while the search for a better lower limit goes on (index.html, showChecked). A simple plan is known not to be the cheapest: then that is not what is looked for.
const planCheckedWord=plan=>plan.provenCheapest||solverDearer(plan)&&pvCheapestProven(plan)?"Cost checked.":solverDearer(plan)?"Cost checked. Still working out how much could be saved at most.":"Cost checked. Still looking for proof that it is the cheapest.";
function pvSimple(plan){
  const {more,bases,steps,cheapest:c}=plan.simple, less=100*more/(1+more), n=pvAmount, say=(x,what)=>`${n(x)} ${what}${n(x)==="1"?"":"s"}`, fewer=n(c.bases)!==n(bases), shorter=n(c.steps)!==n(steps) && steps<c.steps, longer=n(c.steps)!==n(steps) && steps>c.steps;
  // (From which price of a base on this very plan costs less than that one: both costs go up with that price, each by the bases that the plan buys.)
  const {basePrice,startPrice,positions,boughtAgain}=plan.startOver||{}, one=positions && !boughtAgain?basePrice:boughtAgain && !positions?startPrice:null, dear=one>0 && c.bases-bases>=1?one+(plan.simple.expected-c.expected)/(c.bases-bases):null;
  return `${pvCheapestProven(plan)?"The cheapest plan":"The cheapest one we found"} costs ${less<0.1?"under 0.1":less<9.95?String(Math.round(10*less)/10):String(Math.round(less))}% less by the planner's averages, but it ${pvJoin([fewer?`throws away about ${say(c.bases,"base")}`:"",shorter?`takes about ${say(c.steps,"step")}`:""].filter(Boolean))}. `
    +`This one ${pvJoin([fewer?n(bases)==="0"?"throws away none":`throws away about ${shorter||longer?say(bases,"base"):n(bases)}`:"",shorter?`takes about ${fewer?say(steps,"step"):n(steps)}`:""].filter(Boolean))}${longer?`, but it takes more steps: about ${n(steps)}, not ${n(c.steps)}`:""}.`
    +(dear!=null && dear<=2*one?` If ${boughtAgain?"another item like your first":"a base"} costs more than ${pvNoLess(dear)}, this plan is the cheaper one.`:"");
}
// The heading, and the line that says what it rests on (proved: the better limit is there, planProveWork. Then the line says that the check has finished, for it can change both).
// (Omen of Catalysing Exaltation is no step of the search, whatever the search has proven of the others.)
function planClaim(plan,left){ const said=planClaimed(plan,left); if(plan.catalysing) said.claim=[said.claim,CATALYSING_NOTE].filter(Boolean).join(" "); return said; }
function planClaimed(plan,left){
  // (A riskier plan for the one item is never called the cheapest or the best there is: it is the best one that the search found for an item worth so much.)
  if(plan.risk) return {title:`Riskier plan for your one ${pvOnly(plan)}`,claim:`This is the best risk the planner found for ${pvOnly(plan)==="base"?"a base":"an item"} that is worth about ${costDisp(plan.risk.worth)} to you${plan.risk.typed?"":". That is the planner's guess"}. If yours is worth more or less, type that and generate again. <button type="button" class="btn sm ghost typeworth">Type what it is worth</button>${plan.converged?"":" The search used up its set amount of work, so there may be a better one."}`};
  const open=planOpen(plan), cheapest=!open && plan.oddsBasis!=="placeholder" && !plan.guessedPrices.length, done=plan.proved?"The check in the background has finished":"";
  if(solverDearer(plan)){ const sure=pvCheapestProven(plan);
    return {title:"Simplest good plan for this craft",claim:`<b>This is the simplest good plan, not the cheapest.</b> ${escapeHTML(pvSimple(plan))}${open.stopped&&` ${open.stopped}`}${sure?done&&` ${done}.`:` <b id="planmost">${open.most}</b>${done&&` ${done}.`}`}${!sure&&open.why.length?`<details><summary>Why the cheapest isn't proven</summary> ${open.why.join(" ")}</details>`:""}`}; }
  // (A bone that was skipped because no reveal chance is typed is a tool that was skipped, like one without a price: plan.boneUntyped.)
  return {title:!cheapest?"Best plan found for this craft":left.length||(plan.boneUntyped||[]).length?"Cheapest plan with the tools that have a price":"Cheapest plan for this craft",
    claim:open?`<b class="care">⚠ Not proven to be the cheapest.</b> ${open.stopped&&open.stopped+" "}<b id="planmost">${open.most}</b>${done&&` ${done}.`}${open.why.length?`<details><summary>Why it isn't proven</summary> ${open.why.join(" ")}</details>`:""}`
      :cheapest?`${done&&`<b>${done}: no plan is cheaper${plan.marksUntried?", with a Forgemark on a mod you want or without":""}.</b> `}<b>Cheapest</b> goes by the planner's averages. You see the very mods on your item, so at times you can do a little better.`:""};
}
const planLeft=(plan,runes)=>[...new Set([...plan.leftOut,...(runes||[]).filter(n=>priceSource(n)==="guess")])].sort();
// From this average cost on (in Exalted Orbs) a missing base price is a warning.
const PV_DEAR=1000;
// What item level to buy (neededItemLevel). The plan itself is for the level that was set.
function pvLevel(need){
  if(!need) return "";
  const more=need.names.length-1;
  return `<p id="planlevel"><b>Item level:</b> get a base of item level ${need.level} or higher. “${escapeHTML(need.names[0])}”${more?` and ${more} more need`:" needs"} it.${need.plannedFor!==need.level?` This plan is for item level ${need.plannedFor}. If yours differs, type its level and search again.`:""}</p>`;
}
// view: {plan, sim, check} from planForPage. options: {basePrice, startPrice, finish, runes, ask, boneWas}. boneWas: pvBoneMemo of the last plan shown, or nothing. runes: the names a craft
// may socket whenever that is cheaper (the engine only names one without a price when the item cannot do without it).
// ask: it can say what to do with a pasted item (plan-ask.js).
function planViewHTML(view,options){
  const {plan,sim}=view, o=options||{}, hasBase=Number.isFinite(o.basePrice)&&o.basePrice>=0;
  const bought=Number.isFinite(o.startPrice);
  const cards=planCards(plan), done=planStop(plan), spread=sim&&sim.completed&&sim.allFinished&&sim.standardError>0?2*sim.standardError:null, verdict=(view.check||{}).verdict;
  const check=!sim||!sim.completed?"Not played out.":sim.allFinished
    ?`Checked by playing it ${sim.completed===1?"once":sim.completed+" times"}: ${costDisp(sim.mean)} on average${spread?`, give or take ${costDisp(spread)}`:""}${plan.risk?`, and ${sim.ruined} of the ${sim.completed} were ruined`:""}.${verdict==="within-chance"?" That is a bit off the plan's number, but no more than luck explains.":""}`
    :`Playing it out ran out of time (${sim.completed} of ${sim.trials} finished), so that check is incomplete.`;
  const warn=[], money=[], tips=[], unsure=cards.filter(c=>c.unsure.length).length, goal=planGoal(cards), first=planFirst(plan,cards);
  // money: what changes how the cost is to be read. It stands right under the cost. warn: the rest that has to be known before the first step.
  if(verdict==="differs"||verdict==="unsound") money.push(`<b>⚠ The check doesn't fit:</b> ${escapeHTML(view.check.note)}`);
  if(plan.oddsBasis==="placeholder") money.push("<b>⚠ The odds for this base aren't known.</b> Use the steps, not the costs.");
  if(plan.guessedPrices.length) money.push(`<b>⚠ Rests on a guess:</b> no price for ${escapeHTML(pvJoin(plan.guessedPrices))}.`);
  if(plan.builtinPrices.length) money.push(`<b>⚠ Old prices:</b> ${escapeHTML(pvJoin(plan.builtinPrices))} from the built-in list of ${FALLBACK_DATE}. Press Get prices.`);
  const thin=sim&&sim.completed?thinPrices(sim.counts):[];
  if(thin.length) money.push(`<b>⚠ Few trades:</b> ${escapeHTML(pvJoin(thin.slice(0,4).map(x=>`${x.name} (about ${x.traded} sold)`)))}. Prices like that can be way off. Check the in-game Currency Exchange, then type what you see under My prices.`);
  if(plan.conditional) money.push(`<b>⚠ The bone for ${escapeHTML(pvBoneFor(plan))} isn't in this cost.</b> The planner has no chance for the reveal.${escapeHTML(pvOnlyBones(plan))}${plan.quality&&plan.quality.tool?` It may also take up to ${plan.quality.count} × ${escapeHTML(plan.quality.tool)} after the bone. They aren't in the cost either.`:""} Type yours under the list of mods, at “${PV_CHANCE_FIELD}”, and the plan includes the bone. <button class="btn sm ghost typechance" type="button">Type the chance</button>`);
  // The heading claims the cheapest plan only where the engine has proven it, with odds and prices that are known. Where tools were skipped for want of a price, it is the cheapest
  // with those that have one, and says so. Else the page says that it isn't proven, with what a better plan could save at most; the reasons are folded. All of it holds by the planner's averages.
  const left=planLeft(plan,o.runes), {title,claim}=planClaim(plan,left);
  // What nobody has confirmed in the game: every reason once, here, with its number and its cards. A card has only a mark with the number.
  const notes=pvUnsureNotes(cards), tocard=n=>`<button type="button" class="tocard linkish" data-n="${n}">${n}</button>`;
  notes.texts.forEach((reason,k)=>{ const on=notes.cards[k]; warn.push(`<span class="unsurenote" id="unsure${k+1}" tabindex="-1"><b>⚠ Not confirmed in game:</b> ${escapeHTML(reason)} <span class="where">This is note ${k+1}, for ${on.length>6?`${on.length} of the ${cards.length} cards below`:`card${on.length>1?"s":""} ${pvJoin(on.map(tocard))}`}.</span></span>`); });
  // (The engine's note prices a bone with its Necromancy omen, and Omen of Light for a miss. A plan can do without either.)
  const des=plan.desecration, has=name=>plan.tools.includes(name);
  // (des.any: the bone may give any of these ordinary wanted mods, craft-engine.js, boneCandidates. The plan uses it where that is cheaper, so it can do without.)
  // (Named: the ones still to get. One that is on the item from the start and stays could come back from a bone if it were lost, and is not named.)
  const boned=plan.steps.some(s=>s.kind==="desecrate"), pct=des&&des.inPlan?+(100*des.chance).toFixed(2):0, had=((plan.steps[0]||{}).position||{}).on||[], toGet=des&&des.any?des.any.filter(n=>!had.includes(n)):[], gives=toGet.length?toGet:des&&des.any||[], many=gives.length>1;
  if(des&&des.inPlan&&des.any) warn.push(`<b>🦴 Bones:</b> ${escapeHTML(!boned?`this plan uses no bone. At your chance of ${pct}% for a reveal${des.chanceFor==="ancient"?" with an Ancient bone":""}, the other ways cost less by the planner's averages.`+pvBoneHigh(des)+pvBoneMoved(des,o.boneWas)+(pvYardText(plan)&&" "+pvYardText(plan))
    :`a bone is in this plan, at the chance you typed${pvForBone(des)}: ${pct}% that one reveal offers ${many?"the mod you want that rolls most often":"the mod you want"}. That number is yours, not the game's. The bone can give ${gives.map(n=>`“${n}”`).join(" or ")}.`
    // (What the plan counts on for one that rolls less often than the easiest one: craft-solver.js, solverBoneCounts.)
    +solverBoneCounts(des)
    +(many?" With two or more of them missing the plan counts on one mod per reveal, the one the card names. If the reveal offers another mod you want, take it and paste the item.":"")
    // (What a try costs is said where the bone is for one mod alone: with several the side differs, and the cards have each price.)
    +(des.any.length===1&&des.tryWith&&[OMENS.sin_necro.n,OMENS.dex_necro.n].some(has)?` Each try costs ${costDisp(des.perTry)} (${des.tryWith}).`:"")+(des.undoWith&&has(OMENS.ab_light.n)?` Clearing a miss costs ${costDisp(des.undo)} (${des.undoWith}).`:"")
    // (The typed number beside the yardstick, and whether it is still for the same mod as in the last plan. o.boneWas: pvBoneMemo of the last plan shown.)
    +pvBoneHigh(des)+pvBoneMoved(des,o.boneWas)+(pvYardText(plan)&&" "+pvYardText(plan)))}`);
  else if(des) warn.push(`<b>🦴 Desecration:</b> ${escapeHTML(!des.inPlan?des.note+(plan.conditional?"":pvOnlyBones(plan)):`your desecrated mod is in this plan, at the chance you typed${pvForBone(des)}: ${+(100*des.chance).toFixed(2)}% that one reveal offers it. That number is yours, not the game's.`
    +pvOnlyBones(plan)+(des.tryWith&&[OMENS.sin_necro.n,OMENS.dex_necro.n].some(has)?` Each try costs ${costDisp(des.perTry)} (${des.tryWith}).`:"")+(des.undoWith&&has(OMENS.ab_light.n)?` Clearing a miss costs ${costDisp(des.undo)} (${des.undoWith}).`:""))}`);
  const levels=cards.some(c=>pvUses(c,"omen:whittle")||/mod level/.test(pvAlsoText(c)))?'<p class="legend planwarn"><b>Mod levels:</b> some cards go by the level of a mod. The tier lists above show it as “ilvl”.</p>':"";
  // (What a riskier plan says of the one item stands in red under the cost: riskyHTML.)
  if(o.oneBase){ if(!plan.risk) money.unshift("<b>For your one base:</b> this plan never starts over and has no step that can ruin the item for good. It pays to fix bad rolls, so it can cost a lot more than a plan that may throw bases away."); }
  else if(o.finish&&!bought&&plan.expected>=PV_DEAR) money.unshift('<b>⚠ This cost may be far too high: no price is typed for another item like this one.</b> So the plan never gives a bad one up and pays to fix it. With that price it can cost much less. <button type="button" class="btn sm ghost typestart">Type that price</button>');
  else if(o.finish){ if(!bought) tips.push('<b>Tip:</b> if you can buy another item like this one, type what it costs. Buying again is often much cheaper than fixing a bad item. <button type="button" class="btn sm ghost typestart">Type that price</button>'); }
  // On a dear craft this can halve the cost, or better, so there it stands right under the cost and not as a tip.
  else if(!hasBase && plan.expected>=PV_DEAR) money.unshift('<b>⚠ This cost may be far too high: no price is typed for a new base.</b> So the plan never starts over and pays to fix every bad item. With that price it can cost much less. <button type="button" class="btn sm ghost typebase">Type that price</button>');
  else if(!hasBase) tips.push('<b>Tip:</b> type what a new base costs. Starting over is often much cheaper than fixing a bad item. <button type="button" class="btn sm ghost typebase">Type that price</button>');
  const small=list=>list.map(w=>`<p class="legend planwarn">${w}</p>`).join("");
  return `<div class="simbox planview"><h4><span id="plantitle">${title}</span></h4>
    <div class="planhead"><div class="lead"><b id="plancost">${costDisp(plan.expected)}</b>${pvPlus(plan)&&`<b id="planplus">${escapeHTML(pvPlus(plan))}</b>`}<span class="leadname">average cost, ${plan.risk?`however it ends${o.finish?", from the item you have":" (the base not counted)"}`:o.finish?"from the item you have":"start to finish (first base not counted)"}</span>
      ${plan.risk?`${plan.risk.won>1.05*plan.expected?`<p class="legend">When it works, it costs about ${costDisp(plan.risk.won)}.</p>`:""}${riskyHTML(plan,o.safe)}`:o.riskier?riskierHTML(o.riskier,o.safe):""}${pvSkipped(left)}${pvValueOut(plan)}${pvNoChance(plan)}${small(money).replace(/planwarn"/g,'planwarn money"')}${claim?`<div class="legend planwarn" id="planclaim">${claim}</div>`:""}<p class="legend"><span id="plancheck">${check}</span> Any one craft can cost much less or much more.</p><div class="legend" id="plannews" role="status">${view.checked&&!plan.risk?"Still checking this plan in the background.":""}</div></div>
    <div class="leads"><div class="lead now"><span class="leadname">Do this first</span>${first?`<p class="step-do">${escapeHTML(pvStep(first.card))} <span class="price">${costDisp(first.card.price)}</span></p>${pvRiskHTML(first.card)}${pvWhy(first.card)?`<p class="why">${escapeHTML(pvWhy(first.card))}</p>`:""}<p>${pvItem(first.card)}.${first.card.unsure.length?` This step is not confirmed in game: <button type="button" class="tonote linkish" data-n="${notes.at[first.n-1][0]}">${pvNoteWords(notes.at[first.n-1])} below</button> ${notes.at[first.n-1].length>1?"say":"says"} why.`:""}</p>`:"<p>Find your item among the cards below.</p>"}</div>
    <div class="lead"><p><b>Goal:</b> ${escapeHTML(done.replace(/^Stop when /,"").replace(/^./,c=>c.toUpperCase()))} Then stop.</p>${o.finish?"":pvLevel(plan.neededLevel)}${perfectFluxNote(plan,o.skillLevel)&&`<p>${escapeHTML(perfectFluxNote(plan,o.skillLevel))}</p>`}${o.ask||plan.risk?"":`<p>${planAgainHTML(cards)}</p>`}${small(tips)}</div></div></div>
    ${o.ask?askBoxHTML():""}${!warn.length?"":o.ask?`<details class="careful"><summary>⚠ Good to know about this plan (${warn.length}${notes.texts.length?`, ${notes.texts.length} not confirmed in game`:""})</summary>${small(warn)}</details>`:`<div class="careful">${small(warn)}</div>`}${o.ask?`<details class="everycard"><summary>Show every situation (${cards.length} card${cards.length===1?"":"s"})</summary><p><b>You don't need these if you paste your item.</b> Your item decides the card: each one says what to do if your item looks like that. After every step, find the card that matches.${plan.risk?"":" "+planAgainHTML(cards)}</p>`:'<p style="margin:18px 0 0"><b>After every step, look at your item, find the card that matches, and do what it says.</b></p>'}${levels}
    ${planLookupHTML(cards,goal)}
    ${cards.map((c,i)=>planCardHTML(c,i+1,goal,notes.at[i])).join("")}
    <p class="legend" style="margin-top:10px">These are the ${cards.length} situations you'll meet most often.${o.ask?" If no card fits your item, paste it into the box above.":""}${plan.steps.some(s=>s.done)?" "+escapeHTML(planStop(plan)):""}</p>${o.ask?"</details>":""}
    ${o.ask?'<div class="askjump"><button type="button" class="btn sm">Paste your item</button><span class="legend">Copy it in the game (Ctrl+C), then press Ctrl+V here. You get the next step.</span></div>':""}
    <details class="rests"><summary>What this plan counts on: odds, averages and sources (${plan.caveats.length})</summary><ul class="legend notes">${plan.caveats.map(x=>`<li>${x===plan.marksNote?`<span id="planmarks">${escapeHTML(x)}</span>`:escapeHTML(x)}</li>`).join("")}</ul></details></div>`;
}
// ---------- a value asked for on the page ("96 or more", craft-engine.js: wantValue) ----------
// The wanted modifiers as the checks before a search see them: one that is asked for by value at the worst tier that has the value
// with the quality of the craft's catalysts. (The item's level may allow that tier and not the one that has the value by itself.)
function valueLoose(C){
  const q=craftQuality(C);
  return m=>{ const x=q && q.tag && !m.des && m.minValue!=null?q.tiers.get(m.id+"|"+m.type):null, raw=x && x.loose>x.strict?C.base.mods.find(r=>!r.des && r.id===m.id && r.type===m.type):null;
    return raw?Object.assign({},m,flatten(raw,x.loose),{name:m.name}):m; };
}
// Is a craft refused before any search, as the search itself would refuse it (craft-solver.js, solverPlanWork)? null, or the code.
// Runes and catalysts count as if they had a price: where one is missing, the answer to the craft names it.
function valueRefusal(C){
  // (solverValues: a value that only another kind of catalyst makes is left out where the goal can do without it, as the search does.)
  const R=runeContext(solverValues(C),()=>true), goal=craftGoalError(solverGoalContext(R,{guessed:true})); if(goal) return goal;
  const wish=craftQuality(R), short=wish?[...wish.tiers.values()].filter(q=>q.strict<0):[]; if(!short.length) return null;
  const step=craftMenu(R).find(a=>a.kind==="quality");
  return !step || short.some(q=>q.loose<0) || !Object.keys(step.ledger).every(k=>toolAvailable(k,R.league||"challenge"))?"value_out_of_reach":null;
}
// The largest value that a plan of this craft could promise for a wanted modifier that is asked for by value: {most, tier, quality}, or
// null where no value of it makes the craft one that can be planned (then something else is in the way). A plan counts on the lowest
// roll of a tier, and on the quality that its catalysts bring. It is a limit: above it the search refuses the craft outright. Whether
// there is a plan at it is the search's to say (a tier that only an Upgrading Forgemark reaches may have none from a fresh base). The other values asked for stand at their lowest meanwhile, so each
// is judged by itself. fits(craft): a check of the caller's own (the item's level), true where it passes.
function valueMost(C,t,fits){
  const rawOf=x=>C.base.mods.find(m=>!m.des && m.id===x.id && m.type===x.type), raw=rawOf(t), valued=x=>!x.des && !x.isKeeper && typeof x.minValue==="number";
  const ask=(x,v)=>{ const w=wantValue(rawOf(x),v); return Object.assign({},x,w,{valueNeedsQuality:!!w.valueNeedsQuality}); };
  const low=x=>{ const r=rawOf(x); return ask(x,tierFloor(r,r.tiers.length-1)); };
  const withValue=v=>Object.assign({},C,{targets:C.targets.map(x=>x===t?ask(x,v):valued(x)?low(x):x),qualityPlan:undefined,menu:undefined});      // (what the craft keeps of its quality and its steps is worked out anew)
  const ok=X=>!valueRefusal(X) && (!fits || fits(X));
  const percent=(craftQuality(withValue(t.minValue))||{percent:0}).percent, grows=takesCatalysts(C.base) && (raw.tags||[]).some(g=>CATALYSTS[g]);
  const values=[...new Set(raw.tiers.flatMap((x,k)=>{ const f=tierFloor(raw,k); return grows?[f,withQuality(f,percent)]:[f]; }))].sort((a,b)=>b-a);
  for(const v of values){ const X=withValue(v); if(!ok(X)) continue;
    const q=craftQuality(X), x=q.tiers.get(t.id+"|"+t.type), tier=Math.max(x.strict,x.loose);
    return {most:v,tier,quality:x.loose>x.strict && q.tag?{percent:q.percent,tool:q.tool}:null}; }
  return null;
}
// A value that is asked for and that no plan of this craft can promise: the words for the page, with the most that one can. null where
// the values are not what is in the way.
function valueProblem(C,fits){
  if(!valueRefusal(C) && (!fits || fits(C))) return null;
  const asked=C.targets.filter(t=>!t.des && !t.isKeeper && typeof t.minValue==="number"), said=[];
  for(const t of asked){
    const got=valueMost(C,t,fits); if(!got || got.most>=t.minValue) continue;
    const raw=C.base.mods.find(m=>!m.des && m.id===t.id && m.type===t.type), at=raw.tiers[got.tier], better=got.tier>0?raw.tiers[got.tier-1]:null;
    const grows=(raw.tags||[]).some(g=>CATALYSTS[g]);
    said.push(`“${t.name}” is out of reach here. No plan can promise more than “${raw.name.replace("#",got.most)}”: that is ${at.t} (${at.val}) at its lowest roll${got.quality?`, with ${got.quality.percent}% quality from ${got.quality.tool}s`:""}.`
      +(better && better.ilvl>C.itemLvl?` ${better.t} needs item level ${better.ilvl}.`:"")
      +(got.quality?"":!takesCatalysts(C.base)?C.base.name==="Grasping Mail"?" This base takes catalysts in the game, but the planner can't count on them yet.":" Catalysts only work on rings and amulets.":!grows?" No catalyst makes this mod larger.":"")
      +" A roll can come out higher, but a plan can't count on that.");
  }
  if(said.length) return said.join(" ");
  // (Each value by itself can be had, and still not all of them on one item.)
  return valueRefusal(C)==="value_out_of_reach"?"Your values can't all be had on one item: an item takes one kind of catalyst, and it makes only the mods of its own kind larger. Lower one of the values.":null;
}
// No plan. Where a price is all that is missing the page says which one. A craft that was too much for the search is said to be that, with
// what the player can do about it (recipe: a tested one follows below), and so is a search that was stopped before it had a plan. For the rest it has the engine's words.
function planNoneHTML(view,recipe){
  const plan=(view&&view.plan)||{}, left=[...(plan.leftOut||[])].sort(), box=(title,text)=>`<div class="simbox planview planoutcome"><h4>${title}</h4><p>${text}</p>`, below=recipe?"<p>Or use the recipe below. It was tested for this craft, but it can cost more than a plan would.</p>":"";
  if(plan.detail==="needs_a_rune_without_a_price") return box("Your picks need a rune",`They only fit on one item with a rune in it, and there's no price for ${escapeHTML(pvJoin(left))}. Type what ${left.length>1?"they cost":"it costs"} under My prices and the plan will include ${left.length>1?"them":"it"}.`)
    +'<p><button class="btn sm ghost typeprices" type="button">Type prices</button></p></div>';
  // A mod that was asked for by value (craft-engine.js, wantValue): only quality makes it that large here and the catalysts have no price; or
  // nothing makes it that large.
  if(plan.detail==="needs_quality_without_a_price") return box("Your value needs catalysts",`Only quality makes that mod as large as you asked for on this item, and there's no price for ${escapeHTML(pvJoin(left))}. Type what it costs under My prices and the plan will include it.`)
    +'<p><button class="btn sm ghost typeprices" type="button">Type prices</button></p></div>';
  // A Bloodforged mod comes from its vial alone (craft-engine.js, Bloodvials), and nobody publishes a price for the vials.
  if(plan.detail==="needs_a_bloodvial_without_a_price") return box("Your pick needs a Bloodvial",`Only ${escapeHTML(pvJoin(left).replace(/ and (?=[^,]*$)/," or "))} gives that Bloodforged mod, and there's no price for ${left.length>1?"either":"it"}: no price list has the Bloodvials. Type what ${left.length>1?"one of them":"it"} costs under My prices and the plan will include it.`)
    +'<p><button class="btn sm ghost typeprices" type="button">Type prices</button></p></div>';
  if(plan.detail==="bloodvial_needs_item_level") return box("A Bloodvial needs item level 65","A Bloodforged mod has modifier level 65, so the planner uses a Bloodvial only on an item of level 65 or higher.")+"</div>";
  // (With a price for a fresh base the search has tried one: it never makes a mod again that has to be fractured, so a fractured mod that
  // is kept leaves it without a plan. As picks for a new item the same mods are a craft it can plan.)
  if(plan.detail==="bloodvial_not_on_a_fractured_item"){ const tried=plan.reason==="no-certain-plan";
    return box("This item can't take a Bloodvial","It has a fractured mod, and an item with a fractured mod takes no mark (the game's glossary says so of Forgemarks, and that Bloodmarks behave the same). "
      +(tried?"A fresh base doesn't help either: the planner can't make the fractured mod you keep a second time. To plan a new item with both, pick the mods under Custom Craft. There a mod only has to be fractured if you tick “Must be fractured” on it."
        // (noFresh: a base that only comes as Rare, craft-engine.js rareOnlyBase: no fresh one to start on, whatever it costs.)
        :plan.noFresh?"This kind of base only comes as Rare, so the planner can't start on a new one. Use one without a fractured mod."
        :"Type what a fresh base costs, under “A new base costs” in Prices, and the planner starts on a new one."))
      +(tried||plan.noFresh?"":'<p><button class="btn sm ghost typebase" type="button">Type that price</button></p>')+"</div>"; }
  if(plan.detail==="one_bloodforged_modifier_per_item") return box("One Bloodforged mod per item","Your item has a Bloodforged mod already. An item takes one Bloodmark, and none once it has a fractured mod, so it can't get a second one. Drop the one you picked.")+"</div>";
  if(plan.detail==="value_out_of_reach") return box("That value is out of reach","No tier of the mod is as large as you asked for, and quality doesn't get it there: catalysts work on rings and amulets, on mods of their own kind, up to 20% (40% with “+20% to Maximum Quality” on the item or on a Breach Ring, 45% on a Refined Breach Ring, 60% and 65% on those rings with that mod as well).")+"</div>";
  // A mod that has to be fractured (craft-solver.js, solverFractureRefusal), in one sentence each.
  if(plan.fracture){
    const {names,tried,blood,noFresh}=plan.fracture, of=escapeHTML(pvJoin(names.map(n=>`“${n}”`))), many=names.length>1, end="</div>";
    if(plan.detail==="fracture_of_a_desecrated_modifier") return box("A desecrated mod can't be fractured",`${of} only ${many?"come":"comes"} from a bone, and the game never fractures a desecrated mod. Untick “Must be fractured” on ${many?"them":"it"}.`)+end;
    if(plan.detail==="fracture_of_a_modifier_from_a_bone") return box("A mod from a bone can't be fractured",`The bone is kept for ${of}, and the game never fractures a desecrated mod. Untick “Must be fractured” or “🦴 keep the bone for this one” on ${many?"them":"it"}.`)+end;
    if(plan.detail==="fracture_on_a_fractured_item") return box("This item can't get another fractured mod",`Your item has a fractured mod already, so no Fracturing Orb and no Forgemark works on it, and ${of} can't be fractured there. `
      +(tried?"A new base doesn't help either: the planner can't make the fractured mod you keep a second time. Plan a new item under Custom Craft instead."
        :noFresh?"This kind of base only comes as Rare, so the planner can't start on a new one. Use one without a fractured mod.":"Type what a new base costs, under “A new base costs” in Prices, and the planner starts on a new one."))
      +(tried||noFresh?"":'<p><button class="btn sm ghost typebase" type="button">Type that price</button></p>')+end;
    if(plan.detail==="needs_a_forgemark_without_a_price") return box("One price is missing",`The plan needs one of these to fracture ${of}, and there's no price for ${escapeHTML(pvJoin(left).replace(/ and (?=[^,]*$)/," or "))}. Type what ${left.length>1?"one of them":"it"} costs under My prices and the plan will include it.`)
      +'<p><button class="btn sm ghost typeprices" type="button">Type prices</button></p></div>';
    if(plan.detail==="several_fractured_and_no_forgemark_for_one") return box("Not all of these can be fractured",`A Fracturing Orb locks one mod per item. ${blood?"A Bloodforged mod is always fractured, so any other fractured mod":"More than one"} has to come from Forgemarks, and no Forgemark can give ${of} on this item. Untick “Must be fractured” on ${many?"them":"it"}.`)+end;
    if(plan.detail==="no_way_to_fracture") return box("Nothing can fracture that mod here",`A Fracturing Orb needs four mods that it can lock, and this item can't hold that many. No Forgemark can give ${of} either. Untick “Must be fractured” on ${many?"them":"it"}.`)+end;
  }
  // (A base that only comes as Rare, and a starting item that is not: nobody has such an item. craft-engine.js, rareOnlyBase.)
  if(plan.detail==="base_only_comes_as_rare") return box("This base only comes as Rare","There is no white or Magic one to start from. Paste a Rare one under Finish My Item, and the plan starts from that.")+"</div>";
  if(plan.reason==="stopped") return box("Stopped before there was a plan","The search hadn't found one yet. Press Generate to start it again.")+below+"</div>";
  // The search found no plan that is sure to finish, because a step can take a mod that can't be put back, and nothing says what starting again costs. (It does not know every step: with the omen on a wanted
  // mod, to roll it again, there is one at times. So it says what it found, not that there is none.)
  if(plan.reason==="no-certain-plan" && plan.detail==="one_base") return box("No safe plan for one base","You ticked “I only have this one base”. Every way the planner tried can go wrong for good, so none of them is sure to end with your mods on this item. You can:")
    +`<ul class="notes"><li>Pick fewer mods, or lower tiers.</li><li>Tick “Extra mods may stay on the item”, or set “I need” to fewer than all of your picks.</li><li>Untick “I only have this one base”. Then the plan can start over on another one.</li>${view.risky&&view.risky.ask?'<li>Take a risk: type what this one is worth to you, and generate again. Then the planner looks for the best plan that can ruin it, and says how likely that is. <button type="button" class="btn sm ghost typeworth">Type what it is worth</button></li>':""}</ul>${view.risky&&view.risky.plan?riskierHTML(view.risky.plan,null):view.risk&&!view.risky?'<p class="legend" role="status">The planner is looking for a plan that takes a risk…</p>':view.risky&&view.risky.none?`<p class="legend">${({never:"The planner looked for a plan that takes a risk as well. It found none that can get there.",room:"The planner had no memory left to look for a plan that takes a risk. Close other programs and try again."})[view.risky.none]||"The planner could not work out a plan that takes a risk."}</p>`:""}${pvSkipped(left)}</div>`;
  if(plan.reason==="no-certain-plan" && (plan.detail==="needs_a_start_price" || plan.detail==="needs_a_base_price")){ const item=plan.detail==="needs_a_start_price";
    return box(item?"One price is missing: another item like yours":"One price is missing: a new base",`Every way the planner tried can go wrong for good, and then you ${item?"need another item":"start again on a new base"}. The planner needs to know what that costs. `
      +`Type what ${item?"another item like yours costs, under “Another one like it costs” above your mods":"a plain one costs, under “A new base costs” in Prices"}, and generate again.${left.length?" Or a tool that was left out for want of a price would do it without: see below.":""}`)
      +`<p><button class="btn sm ghost ${item?"typestart":"typebase"}" type="button">Type that price</button></p>${pvSkipped(left)}</div>`; }
  // (A mod that has to be fractured, and a search that came to no plan although nothing speaks against one: a mark goes only on mods that nobody asked for, so this says what was found.)
  if(plan.reason==="no-certain-plan" && plan.goal && plan.goal.fractured && !plan.detail) return box("No plan found",`The planner found no way that is sure to end with ${escapeHTML(pvJoin(plan.goal.fractured.map(n=>`“${n}”`)))} fractured. Untick “Must be fractured” on ${plan.goal.fractured.length>1?"one of them":"it"}, or pick other mods or tiers.`)+`</div>${left.length?`<div class="simbox planview">${pvSkipped(left)}</div>`:""}`;
  if(plan.reason==="search-limited"){
    const ways=[...(plan.detail==="memory"?["Close other programs and try again."]:[]),"Pick fewer mods, or lower tiers. Get the rest later: put the half-finished item under Finish My Item.","Tick “Extra mods may stay on the item”, or set “I need” to fewer than all of your picks."];
    // (detail "time": the search's set amount of work was used up before there was any plan, craft-solver.js SOLVER_BUDGET. The page gives no limit of time.)
    return box("No plan: this craft is too big",(plan.detail==="time"?"The planner gave up after a set amount of work, the same on every computer, before it had a plan.":`It can lead to more different items than ${plan.detail==="memory"?"this PC has free memory for":"the planner can keep track of"}.`)+" That doesn't mean your item can't be made. You can:")
      +`<ul class="notes">${ways.map(x=>`<li>${x}</li>`).join("")}</ul>${below}${pvSkipped(left)}</div>`;
  }
  return (view&&view.html||"")+(left.length?`<div class="simbox planview">${pvSkipped(left)}</div>`:"");
}
// The same cards as plain text, for the Copy steps button.
function planText(plan,title){
  const bare=h=>h.replace(/&lt;/g,"<").replace(/&gt;/g,">").replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&amp;/g,"&");
  const cards=planCards(plan), notes=pvUnsureNotes(cards);
  const lines=[title,...(plan.risk?[`Riskier plan: ${pvChance(plan.risk.chance)} chance that it ruins your only ${pvOnly(plan)}. ${pvRuined(plan.risk)}`,`Cost: ${pvRiskCost(plan)}${pvPlus(plan)}. After every step, find the line that matches your item.`]:[`Average cost: about ${costDisp(plan.expected)}${pvPlus(plan)}. After every step, find the line that matches your item.`]),...(solverDearer(plan)?[`This is the simplest good plan, not the cheapest. ${pvSimple(plan)}`]:[]),
    ...(plan.conditional?["The bone is not in this cost: no reveal chance was typed, so the plan stops before it."]:[]),...((plan.boneUntyped||[]).length?[`Skipped: bones, because no reveal chance is typed${plan.boneUnpriced?" and no bone for this item has a price":""}. A bone could give ${plan.boneUntyped.map(n=>`“${n}”`).join(" or ")}.`]:[]),
    ...notes.texts.map((reason,k)=>`Not confirmed in game (note ${k+1}): ${reason}`),""];
  cards.forEach((c,i)=>{
    const why=pvWhy(c), risk=pvRisk(c);
    lines.push(`${i+1}. ${bare(pvItem(c))}${pvTell(c)&&` (${pvTell(c).replace(/^./,x=>x.toLowerCase())})`}: ${pvStep(c).replace(/^./,x=>x.toLowerCase())}${c.kind==="ruined"?"":` (${costDisp(c.price)})`}`,...(risk?["   RISK: "+risk]:[]),...(why?["   "+why]:[]),...(notes.at[i].length?[`   Not confirmed: ${pvNoteWords(notes.at[i])} above`]:[]));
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
