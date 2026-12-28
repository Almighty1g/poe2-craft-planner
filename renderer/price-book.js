/* The price book: merges the user's own prices with live ones and writes the result into PRICES.
 * A manual price always wins. Every price keeps its source and time in PRICES.meta[name] =
 * {source:"manual"|"live"|"builtin", ts}. Everything in PRICES.byName is in Exalted Orbs. */
const MANUAL_UNITS=["exalted","chaos","divine"];
const MANUAL_MAX=1e9;
const UNIT_ITEM={"Divine Orb":"divine","Chaos Orb":"chaos"};
const okPrice=n=>typeof n==="number" && Number.isFinite(n) && n>0 && n<=MANUAL_MAX;

// Exalted Orb is the unit itself, and an orb can't be priced in itself.
function manualProblem(name,amount,unit){
  if(name==="Exalted Orb") return "Exalted Orb is always 1. Every other price is measured in it.";
  if(!MANUAL_UNITS.includes(unit)) return "Pick Exalted, Chaos or Divine.";
  if(UNIT_ITEM[name]===unit) return `Price ${name} in a different currency.`;
  if(!okPrice(amount)) return "Enter a number above 0.";
  return null;
}
// live: {byName, rates, times, ts}; manual: {name:{amount,unit,ts}}. Pure: returns the pieces PRICES needs.
function mergePrices(live,manual){
  live=live||{}; manual=manual||{};
  const byName={}, meta={}, unusable=[];
  for(const [name,ex] of Object.entries(live.byName||{})) if(okPrice(ex)){
    byName[name]=ex; meta[name]={source:"live", ts:(live.times&&live.times[name])||live.ts||0};
    if(okPrice(live.traded&&live.traded[name])) meta[name].traded=live.traded[name];
  }
  const rates={};
  for(const unit of ["divine","chaos"]) if(okPrice(live.rates&&live.rates[unit])) rates[unit]=live.rates[unit];
  const good=Object.entries(manual).filter(([n,m])=>m && !manualProblem(n,m.amount,m.unit));
  // The user's Divine and Chaos prices also set the exchange rates, so they are settled first. One may be
  // quoted in the other, so a second pass covers either order. Two quoted only in each other stay unresolved.
  const own=new Map(good.filter(([n])=>UNIT_ITEM[n]));
  for(const [n] of own) delete rates[UNIT_ITEM[n]];
  for(let pass=0;pass<2;pass++) for(const [n,m] of own){
    const r=m.unit==="exalted"?1:rates[m.unit];
    if(r && okPrice(m.amount*r)) rates[UNIT_ITEM[n]]=m.amount*r;
  }
  for(const [n] of own) if(!rates[UNIT_ITEM[n]] && live.rates && okPrice(live.rates[UNIT_ITEM[n]])) rates[UNIT_ITEM[n]]=live.rates[UNIT_ITEM[n]];
  for(const [n,m] of good){
    const r=m.unit==="exalted"?1:rates[m.unit], ex=r?m.amount*r:NaN;
    if(okPrice(ex)){ byName[n]=ex; meta[n]={source:"manual", ts:m.ts||0}; }
    else unusable.push(n);
  }
  const loaded=Object.keys(byName).length>0;
  byName["Exalted Orb"]=1; delete meta["Exalted Orb"];
  return {byName, meta, rates, loaded, ts:live.ts||0, unusable};
}
// Live prices that rest on few trades and matter to this craft: easy to push around, so worth a look in the game.
// counts: what an average craft uses up. Only items that make up at least a twentieth of its cost are named.
const THIN_TRADES=50;
function thinPrices(counts){
  const rows=[]; let total=0;
  for(const [k,n] of Object.entries(counts||{})){
    if(k.startsWith("base:")||!(n>0)) continue;
    const {name,kind}=keyName(k), cost=n*unitPrice(name,kind), m=PRICES.meta&&PRICES.meta[name]; total+=cost;
    if(priceSource(name)==="live" && m && m.traded<THIN_TRADES) rows.push({name,cost,traded:m.traded});
  }
  return rows.filter(r=>r.cost>=0.05*total).sort((a,b)=>a.traded-b.traded).map(({name,traded})=>({name,traded:Math.max(1,Math.round(traded))}));
}
// Saved manual prices: {league:{name:{amount,unit,ts}}}. Unreadable or invalid entries are dropped, never used.
function cleanManual(saved){
  const out={};
  if(!saved || typeof saved!=="object") return out;
  for(const [lg,items] of Object.entries(saved)) if(items && typeof items==="object") for(const [n,m] of Object.entries(items))
    if(m && !manualProblem(n,m.amount,m.unit)) (out[lg]=out[lg]||{})[n]={amount:m.amount,unit:m.unit,ts:Number.isFinite(m.ts)?m.ts:0};
  return out;
}
// Every item the engine can spend, by in-game name, with the engine's key for it: new orbs, omens, runes and Forgemark
// currencies show up here as soon as the engine knows them.
function pricedTools(){
  const tools=new Map();
  for(const [k,o] of Object.entries(ORBS)) if(k!=="exalt" && k!=="essence") tools.set(o.n,"orb:"+k);   // "essence" is a generic stand-in
  for(const [k,o] of Object.entries(OMENS)) tools.set(o.n,"omen:"+k);
  for(const b of Object.values(BONES)) for(const t of Object.keys(BONE_TIERS)) tools.set(`${t} ${b.bone}`,`bone:${t} ${b.bone}`);
  for(const b of Object.values(BASES)) for(const m of b.mods) for(const e of m.ess||[]) if(e.n) tools.set(e.n,"ess:"+e.n);
  for(const n of Object.values(AUGMENT_RUNES)) tools.set(n,"rune:"+n);            // Serle's Triumph, Astrid's Creativity
  for(const grades of Object.values(MARK_TOOLS)) for(const n of Object.values(grades)) tools.set(n,"mark:"+n);   // the Irons, Hides, Golds, the three Sanguar ones
  for(const n of Object.values(CATALYSTS)) tools.set(n,"cat:"+n);                 // the thirteen catalysts for rings and amulets
  for(const n of Object.keys(FLUXES)) tools.set(n,"flux:"+n);                    // the four Fluxes
  for(const n of Object.keys(CLIENT_FACTS.bloodvials||{})) tools.set(n,"mark:"+n);   // the four Bloodvials: no price list has them, so their price is typed
  return tools;
}
function pricedNames(){ return [...pricedTools().keys()].sort((a,b)=>a.localeCompare(b)); }
