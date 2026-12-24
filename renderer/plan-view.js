/* The planner's answer on the page: the order craft-solver.js worked out, as cards, with its shopping list.
 * Loaded after craft-solver.js. No DOM access: it turns a solved craft into HTML. */

const pvChance=x=>x>=0.995?"100%":x<0.005?"under 1%":Math.round(x*100)+"%";
const pvJoin=list=>list.length<2?list.join(""):list.slice(0,-1).join(", ")+" and "+list[list.length-1];
// When the item is finished, in the player's words.
function planStop(plan){
  const g=plan.goal||{}, some=g.wanted>g.atLeast;
  const have=some?`at least ${g.atLeast} of your ${g.wanted} mods are on${g.must&&g.must.length?`, including ${pvJoin(g.must)}`:""}`:"every mod you want is on";
  return `Stop when ${have}${g.leftovers?". Extra mods can stay.":" and nothing else is."}`;
}
// What else is on the item, as a player would say it.
function pvExtras(p){
  const out=[];
  if(p.unrevealed) out.push("an unrevealed desecrated mod");
  for(const side of ["prefix","suffix"]){
    const n=p.marks?Object.values(p.marks[side]).reduce((a,b)=>a+b,0):0;
    if(n) out.push(n===1?`a Forgemark in place of a ${side}`:`${n} Forgemarks in place of ${side}es`);
  }
  if((p.toRemove||[]).length) out.push(`${pvJoin(p.toRemove)} (marked to remove)`);
  if(p.blockers.length) out.push(p.blockers.length===1?"1 mod in the way of one you want":p.blockers.length+" mods in the way of ones you want");
  for(const side of ["prefix","suffix"]){
    const o=p.others[side], n=o.plain+o.crafted+o.desecrated+(o.fractured||0);
    if(n) out.push(`${n} other ${side}${n>1?"es":""}${o.fractured?` (${o.fractured} fractured)`:""}`);
  }
  return out.length?pvJoin(out):"nothing else";
}
// Positions that show the same wanted modifiers and call for the same step are one card: the player reads
// "none of your mods > start over" once, not once for every kind of miss.
function planCards(plan){
  const cards=new Map();
  for(const s of plan.steps){
    if(s.done || !s.step) continue;
    const p=s.position, key=JSON.stringify([p.rarity,p.on,p.fractured,p.crafted,p.pending>0,!!p.unrevealed,p.marks||null,s.step]);
    const c=cards.get(key);
    if(!c) cards.set(key,{position:p,step:s.step,kind:s.kind,price:s.price||0,extras:[pvExtras(p)],weight:s.chance||0,toGo:s.toGo,results:s.results||[],merged:1});
    else {
      const w=s.chance||0, total=c.weight+w;
      if(total>0) c.toGo=(c.toGo*c.weight+s.toGo*w)/total;
      c.weight=total; c.merged++; const e=pvExtras(p); if(!c.extras.includes(e)) c.extras.push(e);
    }
  }
  return [...cards.values()];
}
function pvItem(c){
  const p=c.position, rarity=p.rarity[0].toUpperCase()+p.rarity.slice(1);
  if(p.rarity==="normal") return "A fresh Normal base";
  if(p.pending>0) return `${rarity} item, partway through an Orb of Alchemy`;
  const mark=n=>escapeHTML(n)+(p.fractured.includes(n)?" (fractured)":p.crafted.includes(n)?" (crafted)":"");
  return `${rarity} item with ${p.on.length?pvJoin(p.on.map(mark)):"none of your mods"}`;
}
// The two ways to give an item up: a step of the player's, not a currency.
const PV_AGAIN={restart:"Start over on a fresh base",rebuy:"Start over: buy another one like the item you started with"};
// What to do, as a sentence. A reveal and a reforge are things you do at a place, not things you use up.
const pvStep=c=>PV_AGAIN[c.kind]||(c.kind==="reveal"||c.kind==="reforge"?c.step[0].toUpperCase()+c.step.slice(1):"Use "+c.step);
function planCardHTML(c,n){
  const also=c.position.rarity==="normal"||c.position.pending>0?"":`<p class="why">Also on it: ${escapeHTML(c.extras.length>3?"anything else":c.extras.join(", or "))}.</p>`;
  // Results are exact for one position; a merged card has several, so it only says what comes next.
  const results=c.merged>1||PV_AGAIN[c.kind]||!c.results.length?"":`<p class="why">Then: ${c.results.slice(0,5).map(r=>`${pvChance(r.chance)} ${escapeHTML(r.what)}`).join(" · ")}</p>`;
  const step=pvStep(c);
  return `<div class="step"><div class="num">${n}</div><div><h4>${pvItem(c)}</h4>${also}
    <p><b>${escapeHTML(step)}</b> <span class="price">${costDisp(c.price)}</span></p>${results}</div></div>`;
}
// What an average craft uses up, from the plan played out on full items.
function planShoppingHTML(sim,basePrice,startPrice){
  if(!sim || !sim.completed) return "";
  const counts=Object.assign({},sim.counts), bases=counts["base:new"]||0, again=counts["base:start"]||0; delete counts["base:new"]; delete counts["base:start"];
  const saved=craftTally, gaps=new Set(priceGaps), zero=new Set(priceZero); craftTally=counts;
  let html; try{ html=shoppingListHTML(); } finally { craftTally=saved; priceGaps=gaps; priceZero=zero; }
  // With a price for another starting item, the first item is that one and not a fresh base.
  const bought=Number.isFinite(startPrice), rows=[];
  if(again>0) rows.push(`About <b>${Math.ceil(again)+1}</b> items like the one you start with, counting the first: ≈ ${costDisp(startPrice*(again+1))} at your price of ${costDisp(startPrice)} each.`);
  if(bases>0) rows.push(bought?`About <b>${Math.ceil(bases)}</b> fresh bases: ≈ ${costDisp(basePrice*bases)} at your price of ${costDisp(basePrice)} each.`:`About <b>${Math.ceil(bases)+1}</b> bases in all, counting the first: ≈ ${costDisp(basePrice*(bases+1))} at your price of ${costDisp(basePrice)} each.`);
  if(rows.length) html=`<div class="shoplist"><h4>🧱 Bases</h4>${rows.map(x=>`<p style="margin:0">${x}</p>`).join("")}</div>`+html;
  return html;
}
// view: {plan, sim} from solverForPage. options: {basePrice, startPrice, finish, oldCost}.
function planViewHTML(view,options){
  const {plan,sim}=view, o=options||{}, hasBase=Number.isFinite(o.basePrice)&&o.basePrice>=0;
  const bought=Number.isFinite(o.startPrice);
  const cards=planCards(plan), done=planStop(plan), spread=sim&&sim.completed&&sim.allFinished&&sim.standardError>0?2*sim.standardError:null;
  const check=!sim||!sim.completed?"Not played out.":sim.allFinished
    ?`Checked by playing it ${sim.completed} times: ${costDisp(sim.mean)} on average${spread?`, give or take ${costDisp(spread)}`:""}.`
    :`Playing it out ran out of time (${sim.completed} of ${sim.trials} finished), so that check is incomplete.`;
  const warn=[];
  if(plan.oddsBasis==="placeholder") warn.push("<b>⚠ The odds for this base aren't known.</b> Use the steps, not the costs.");
  if(plan.guessedPrices.length) warn.push(`<b>⚠ Rests on a guess:</b> no price for ${escapeHTML(pvJoin(plan.guessedPrices))}.`);
  if(plan.builtinPrices.length) warn.push(`<b>⚠ Old prices:</b> ${escapeHTML(pvJoin(plan.builtinPrices))} from the built-in list of ${FALLBACK_DATE}. Press Get prices.`);
  const thin=sim&&sim.completed?thinPrices(sim.counts):[];
  if(thin.length) warn.push(`<b>⚠ Few trades:</b> ${escapeHTML(pvJoin(thin.slice(0,4).map(x=>`${x.name} (about ${x.traded} sold)`)))}. Prices like that can be way off. Check the in-game Currency Exchange, then type what you see under My prices.`);
  if(!plan.converged) warn.push("<b>⚠ Stopped early:</b> this plan works, but a cheaper one may exist.");
  if(plan.conditional) warn.push("<b>⚠ The desecrated mod isn't in this cost.</b> Type your guess for the reveal chance to include it.");
  if(plan.desecration) warn.push(`<b>🦴 Desecration:</b> ${escapeHTML(plan.desecration.note)}`);
  if(o.finish){ if(!bought) warn.push("<b>Tip:</b> if you can buy another item like this one, type what it costs. Buying again is often much cheaper than fixing a bad item."); }
  else if(!hasBase) warn.push("<b>Tip:</b> type what a new base costs, next to the prices above. Starting over is often much cheaper than fixing a bad item.");
  const left=plan.leftOut.length?`<p class="legend"><b>Skipped because there's no price:</b> ${escapeHTML(pvJoin(plan.leftOut))}. Add one under My prices to include it.</p>`:"";
  return `<div class="simbox planview"><h4>Cheapest plan for this craft</h4>
    <div class="simgrid"><div class="simstat hl"><b>${costDisp(plan.expected)}</b><span>average cost, ${o.finish?"from the item you have":`start to finish${hasBase?"":" (first base not counted)"}`}</span></div></div>
    <p class="legend">${check} Any one craft can cost much less or much more.</p>
    ${warn.map(w=>`<p class="legend planwarn">${w}</p>`).join("")}
    <p class="legend planwarn"><b>Goal:</b> ${escapeHTML(done.replace(/^Stop when /,"").replace(/^./,c=>c.toUpperCase()))}</p>
    <p style="margin:14px 0 0"><b>After every step, look at your item, find the card that matches, and do what it says.</b></p>
    ${cards.map((c,i)=>planCardHTML(c,i+1)).join("")}
    <p class="legend" style="margin-top:10px">These are the ${cards.length} situations you'll meet most often.${plan.steps.some(s=>s.done)?" "+escapeHTML(planStop(plan)):""}</p>
    ${left}<p class="legend">${plan.caveats.map(escapeHTML).join(" ")}</p></div>`;
}
// The same cards as plain text, for the Copy steps button.
function planText(plan,title){
  const bare=h=>h.replace(/&lt;/g,"<").replace(/&gt;/g,">").replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&amp;/g,"&");
  const lines=[title,`Average cost: about ${costDisp(plan.expected)}. After every step, find the line that matches your item.`,""];
  planCards(plan).forEach((c,i)=>lines.push(`${i+1}. ${bare(pvItem(c))}${c.position.rarity==="normal"||c.position.pending>0?"":` (also on it: ${c.extras.length>3?"anything else":c.extras.join(", or ")})`}: `+
    `${pvStep(c).replace(/^./,x=>x.toLowerCase())} (${costDisp(c.price)})`));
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
