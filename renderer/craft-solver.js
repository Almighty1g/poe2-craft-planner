/* PoE2 Craft Planner solver: works out which step to take on every item that can come up in a craft.
 * Loaded after craft-engine.js (by renderer/index.html and by engine.cjs). No DOM access.
 *
 * A craft is a game of chance with a price on every move. The solver finds, for every position, the move that
 * makes the expected total price lowest (a stochastic shortest path). It never lists orders of steps: two orders
 * that lead to the same item are the same position, so the order comes out of the solution instead of going in.
 *
 * A position is a summary of the item: its rarity, which wanted modifiers are on it, what blocks a wanted
 * modifier, how many other modifiers sit on each side, and what is fractured or crafted. The other modifiers are
 * counted, not named. What that leaves out is small and is said in the result; every plan is then played out on
 * full items by the simulator, with the same rule functions, and both numbers are reported.
 */

// ---------- the craft, as the solver sees it ----------
// Levels a roll can be asked for (0 = no minimum). Only those of orbs the item's level allows are used.
function solverLevels(C){ return [...new Set(Object.values(ORB_MIN_LVL))].filter(L=>L<=C.itemLvl).sort((a,b)=>a-b); }
function solverModel(C){
  const base=C.base, ilvl=C.itemLvl, levels=solverLevels(C), sides=["prefix","suffix"];
  // What has to be on the finished item: the ordinary targets and keepers, and desecrated keepers (which can only stay).
  const want=(C.targets||[]).filter(t=>!t.des).map(t=>({id:t.id,side:t.type,tier:simTier(t),groups:t.groups||[],name:t.name,
    needsCrafted:!!t.crafted,needsFractured:!!t.fractured,source:t.source||null,des:false,flat:t}));
  (C.des||[]).filter(d=>d.keeper).forEach(d=>{ const m=d.state||d; want.push({id:m.id,side:m.type,tier:simTier(m),groups:m.groups||[],name:m.name,
    needsCrafted:false,needsFractured:false,source:null,des:true,flat:m}); });
  const T=want, n=T.length;
  // Essences the planner would use for a target (the same choice as the staged policy makes).
  T.forEach(t=>{ t.essU=t.des?null:simEssenceRecipe(C,t.flat,"u"); t.essR=t.des?null:simEssenceRecipe(C,t.flat,"r"); });
  // Every ordinary modifier of the base is a target, a blocker of one or more targets (same group), or "other".
  const W=L=>Object.fromEntries(sides.map(x=>[x,0]));
  const hit=T.map(()=>({})), low=T.map(()=>({})), junk={}, btypes=[], bindex=new Map(), bw=[];
  // A blocker that is crafted or desecrated can only be on the item the craft starts with; it is a type of its own.
  const blockerType=(side,mask,flag)=>{ const k=side+"|"+mask.join(",")+"|"+(flag||""); if(!bindex.has(k)){ bindex.set(k,btypes.length); btypes.push({side,mask,flag:flag||"",key:k}); bw.push({}); } return bindex.get(k); };
  T.forEach((t,i)=>{ if(!t.des) t.lowType=blockerType(t.side,[i]); });      // a worse tier of the target itself
  const others=[];
  levels.forEach(L=>{ junk[L]=W(); T.forEach((t,i)=>{ hit[i][L]=0; low[i][L]=0; }); });
  const weightAt=(m,L)=>eligibleTiers(m,L,ilvl).reduce((s,x)=>s+(x.t.weight>0?x.t.weight:0),0);
  for(const m of base.mods){
    if(m.des || m.crafted) continue;
    const ti=T.findIndex(t=>!t.des && t.id===m.id && t.side===m.type);
    if(ti>=0){
      // A target that must be crafted or fractured is never satisfied by a roll: every tier of it then only blocks.
      const rollable=!T[ti].needsCrafted && !T[ti].needsFractured && !T[ti].source;
      levels.forEach(L=>eligibleTiers(m,L,ilvl).forEach(({t,i})=>{ if(!(t.weight>0)) return; if(rollable && i<=T[ti].tier) hit[ti][L]+=t.weight; else low[ti][L]+=t.weight; }));
      continue;
    }
    const mask=T.map((t,i)=>(m.groups||[]).some(g=>t.groups.includes(g))?i:-1).filter(i=>i>=0);
    if(mask.length){ const b=blockerType(m.type,mask); levels.forEach(L=>{ bw[b][L]=(bw[b][L]||0)+weightAt(m,L); }); }
    else { others.push(m); levels.forEach(L=>{ junk[L][m.type]+=weightAt(m,L); }); }
  }
  levels.forEach(L=>btypes.forEach((b,k)=>{ if(bw[k][L]==null) bw[k][L]=0; }));
  // The other modifiers are only counted, so the solver cannot know which groups they take out of the pool. It uses
  // the average: a modifier on side s that was rolled at random removes this much weight from a roll on side x.
  // (Measured against real items the average is right to within about 1 per cent; on a very small pool, such as a
  // Perfect orb on a wand with another prefix on it, it understates the chance of a hit by up to a tenth.)
  const exc={};
  sides.forEach(s=>{ exc[s]={}; const tot=junk[0][s];
    sides.forEach(x=>{ exc[s][x]={}; levels.forEach(L=>{ let sum=0;
      if(tot>0) for(const j of others){ if(j.type!==s) continue; const pj=weightAt(j,0)/tot; if(!pj) continue;
        let gone=0; for(const m of others) if(m.type===x && (m===j || (m.groups||[]).some(g=>(j.groups||[]).includes(g)))) gone+=weightAt(m,L);
        sum+=pj*gone; }
      exc[s][x][L]=sum; }); }); });
  const M={C,base,ilvl,levels,T,n,hit,low,junk,btypes,bw,exc,sides,blockerType};
  // The starting item may carry blockers of a kind no roll produces: give them their types before solving.
  for(const m of C.start.mods){ const mask=solverMask(M,m); if(mask && mask.length && (m.crafted||m.des)){ const k=blockerType(m.type,mask,m.crafted?"c":"d"); levels.forEach(L=>{ bw[k][L]=0; }); } }
  return M;
}
// Which targets a modifier blocks without satisfying them: null when it satisfies or blocks none.
function solverMask(M,m){
  const own=M.T.findIndex(t=>!t.des && t.id===m.id && t.side===m.type);
  const mask=own>=0?[own]:M.T.map((t,k)=>(m.groups||[]).some(g=>t.groups.includes(g))?k:-1).filter(k=>k>=0);
  return mask.length?mask:null;
}

// ---------- a position ----------
// {r: "normal"|"magic"|"rare", pend, t: per target 0 absent | 1 present, f: per target fractured, c: per target crafted,
//  b: per blocker type how many are on the item, j: {prefix, suffix} other modifiers that are plain,
//  jc: {prefix, suffix} other modifiers that are crafted, jd: {prefix, suffix} other modifiers that are desecrated, dead}
const SOLVER_DEAD="dead";
function solverFresh(M){ return {r:"normal",pend:0,t:M.T.map(()=>0),f:M.T.map(()=>0),c:M.T.map(()=>0),b:M.btypes.map(()=>0),
  j:{prefix:0,suffix:0},jc:{prefix:0,suffix:0},jd:{prefix:0,suffix:0}}; }
function solverClone(s){ return {r:s.r,pend:s.pend,t:s.t.slice(),f:s.f.slice(),c:s.c.slice(),b:s.b.slice(),j:{...s.j},jc:{...s.jc},jd:{...s.jd}}; }
function solverKey(s){ return s===SOLVER_DEAD?"dead":s.r[0]+s.pend+"|"+s.t.join("")+"|"+s.f.join("")+"|"+s.c.join("")+"|"+s.b.join("")+"|"+s.j.prefix+s.j.suffix+s.jc.prefix+s.jc.suffix+s.jd.prefix+s.jd.suffix; }
// The position of a real item. A modifier that satisfies a target counts as that target; one of a target's group as
// its blocker; anything else as "other". A fractured or crafted flag that the goal cannot live with makes it dead.
function solverPosition(M,st){
  const s=solverFresh(M); s.r=st.rarity; s.pend=st.pending||0;
  for(const m of st.mods){
    const i=M.T.findIndex((t,k)=>!s.t[k] && simSatisfies(m,t.flat));
    if(i>=0){ s.t[i]=1; s.f[i]=m.fractured?1:0; s.c[i]=m.crafted?1:0; continue; }
    if(m.fractured) return SOLVER_DEAD;                       // an unwanted modifier that can never be removed
    const mask=solverMask(M,m);
    if(mask){
      const flag=m.crafted?"c":m.des?"d":"", k=M.btypes.findIndex(b=>b.side===m.type && b.flag===flag && b.mask.join(",")===mask.join(","));
      if(k<0) return SOLVER_DEAD;                             // a blocker of a kind the plan does not know: no plan from here
      s.b[k]++; continue;
    }
    (m.crafted?s.jc:m.des?s.jd:s.j)[m.type]++;
  }
  return s;
}
function solverCount(M,s,side){
  let c=s.j[side]+s.jc[side]+s.jd[side];
  M.T.forEach((t,i)=>{ if(s.t[i] && t.side===side) c++; });
  M.btypes.forEach((b,k)=>{ if(b.side===side) c+=s.b[k]; });
  return c;
}
const solverCrafted=(M,s)=>s.c.reduce((a,x)=>a+x,0)+s.jc.prefix+s.jc.suffix+M.btypes.reduce((a,b,k)=>a+(b.flag==="c"?s.b[k]:0),0);
const solverBlocked=(M,s,i)=>M.btypes.some((b,k)=>s.b[k]>0 && b.mask.includes(i));
function solverDone(M,s){
  return s!==SOLVER_DEAD && s.pend===0 && s.t.every(x=>x===1) && s.b.every(x=>x===0)
    && s.j.prefix+s.j.suffix+s.jc.prefix+s.jc.suffix+s.jd.prefix+s.jd.suffix===0;
}

// ---------- what a step can do to a position: [[chance, position, what happened], ...] or null when it cannot be used ----------
function solverAdd(M,s,sideList,L,rarity){
  const lim=craftLimits(M.C.cap,rarity), out=[]; let total=0;
  const present=x=>s.j[x]+s.jc[x];                              // the others on side x that take groups out of the pool
  for(const x of sideList){
    if(solverCount(M,s,x)>=lim[x]) continue;
    const jw=Math.max(0,M.junk[L][x]-present("prefix")*M.exc.prefix[x][L]-present("suffix")*M.exc.suffix[x][L]);
    if(jw>0){ const u=solverClone(s); u.r=rarity; u.j[x]++; out.push([jw,u,"another "+x]); total+=jw; }
    M.T.forEach((t,i)=>{
      if(t.des || t.side!==x || s.t[i] || solverBlocked(M,s,i)) return;
      const h=M.hit[i][L], l=M.low[i][L];
      if(h>0){ const u=solverClone(s); u.r=rarity; u.t[i]=1; out.push([h,u,"hits "+t.name]); total+=h; }
      if(l>0){ const u=solverClone(s); u.r=rarity; u.b[t.lowType]++; out.push([l,u,"a tier of "+t.name+" that is too low"]); total+=l; }
    });
    M.btypes.forEach((b,k)=>{
      if(b.side!==x || !(M.bw[k][L]>0)) return;
      if(b.mask.some(i=>s.t[i] || solverBlocked(M,s,i))) return;
      const u=solverClone(s); u.r=rarity; u.b[k]++; out.push([M.bw[k][L],u,"a modifier that blocks "+b.mask.map(i=>M.T[i].name).join(" and ")]); total+=M.bw[k][L];
    });
  }
  if(!(total>0)) return null;
  return out.map(([w,u,why])=>[w/total,u,why]);
}
// One removal among the modifiers that are not fractured, on the given sides.
function solverRemove(M,s,sideList){
  const out=[]; let count=0;
  M.T.forEach((t,i)=>{
    if(!s.t[i] || s.f[i] || !sideList.includes(t.side)) return;
    // A desecrated keeper, or one that had to be crafted and has no essence, cannot be put back once it is gone.
    const gone=(t.des || ((t.needsCrafted||t.source) && !t.essU && !t.essR) || t.needsFractured)?SOLVER_DEAD:(()=>{ const u=solverClone(s); u.t[i]=0; u.c[i]=0; return u; })();
    out.push([1,gone,"loses "+t.name]); count++;
  });
  M.btypes.forEach((b,k)=>{ if(s.b[k] && sideList.includes(b.side)){ const u=solverClone(s); u.b[k]--; out.push([s.b[k],u,"removes a blocker"]); count+=s.b[k]; } });
  for(const x of sideList) for(const [bag,what] of [["j","another "+x],["jc","a crafted "+x],["jd","a desecrated "+x]]){
    if(s[bag][x]){ const u=solverClone(s); u[bag][x]--; out.push([s[bag][x],u,"removes "+what]); count+=s[bag][x]; }
  }
  if(!count) return null;
  return out.map(([w,u,why])=>[w/count,u,why]);
}
// How many modifiers on one side a removal could take (everything there that is not fractured).
function solverRemovable(M,s,side){
  let c=s.j[side]+s.jc[side]+s.jd[side];
  M.T.forEach((t,i)=>{ if(s.t[i] && !s.f[i] && t.side===side) c++; });
  M.btypes.forEach((b,k)=>{ if(b.side===side) c+=s.b[k]; });
  return c;
}
function solverChain(outs,next){
  if(!outs) return null; const all=[];
  for(const [p,u,why] of outs){
    if(u===SOLVER_DEAD){ all.push([p,u,why]); continue; }
    const more=next(u); if(!more) return null;
    for(const [q,v,why2] of more) all.push([p*q,v,why+", then "+why2]);
  }
  return all;
}
function solverMerge(outs){
  const m=new Map();
  for(const [p,u,why] of outs){ const k=solverKey(u), e=m.get(k); if(e){ e[0]+=p; if(e[2].indexOf(why)<0 && e[2].length<160) e[2]+=" / "+why; } else m.set(k,[p,u,why]); }
  return [...m.values()];
}
// Steps the solver has no model for. Whittling removes the modifier with the lowest level, and a position does not
// record the level of the modifiers it only counts.
const solverUnmodelled=a=>a.kind==="chaos" && a.removal==="whittle";
// What one of the engine's actions does to a position, or null when it cannot be used there.
function solverOutcomes(M,s,a){
  const C=M.C, both=M.sides, sidesOf=x=>x==="any"?both:[x];
  if(s!==SOLVER_DEAD && s.pend>0) return a.kind!=="roll"?null:solverAdd(M,Object.assign(solverClone(s),{pend:s.pend-1}),both,0,"rare");
  if(a.kind==="restart") return C.basePrice==null||solverKey(s)===solverKey(solverFresh(M))?null:[[1,solverFresh(M),"a fresh base"]];
  if(s===SOLVER_DEAD) return null;
  if(a.kind==="roll") return null;
  if(a.minLvl!=null && C.itemLvl<a.minLvl) return null;
  switch(a.kind){
    case "transmute": return s.r==="normal"?solverAdd(M,s,both,a.minLvl,"magic"):null;
    case "augment": return s.r==="magic"?solverAdd(M,s,both,a.minLvl,"magic"):null;
    case "regal": return s.r==="magic"?solverAdd(M,s,sidesOf(a.side),a.minLvl,"rare"):null;
    case "exalt": return s.r==="rare"?solverAdd(M,s,sidesOf(a.side),a.minLvl,"rare"):null;
    case "alch": {
      if(s.r!=="normal" && s.r!=="magic") return null;
      if(s.f.some(x=>x)) return null;                           // not modelled: an Orb of Alchemy on an item with a fractured modifier
      return solverAdd(M,Object.assign(solverFresh(M),{r:"rare",pend:3}),both,0,"rare");
    }
    case "annul": return s.r==="normal"?null:solverRemove(M,s,sidesOf(a.side));
    case "chaos": {
      if(s.r!=="rare" || solverUnmodelled(a)) return null;
      return solverChain(solverRemove(M,s,sidesOf(a.removal)),u=>solverAdd(M,u,both,a.minLvl,"rare"));
    }
    case "essence_upgrade": case "essence_replace": {
      const i=M.T.findIndex(t=>!t.des && t.id===a.targetId && (a.kind==="essence_upgrade"?t.essU:t.essR) && (a.kind==="essence_upgrade"?t.essU:t.essR).name===a.essence);
      if(i<0 || s.t[i] || solverBlocked(M,s,i) || solverCrafted(M,s)>=craftedCap(C.cap)) return null;
      const t=M.T[i], lim=craftLimits(C.cap,"rare");
      const put=u=>{ if(solverCount(M,u,t.side)>=lim[t.side]) return null; const v=solverClone(u); v.r="rare"; v.t[i]=1; v.c[i]=1; return [[1,v,"adds "+t.name]]; };
      if(a.kind==="essence_upgrade") return s.r==="magic"?put(s):null;
      if(s.r!=="rare") return null;
      // The engine swaps only when exactly one modifier on the omen's side can be hit.
      if(solverRemovable(M,s,a.side)!==1) return null;
      return solverChain(solverRemove(M,s,[a.side]),put);
    }
    case "fracture": {
      if(s.r!=="rare" || s.f.some(x=>x) || solverCrafted(M,s)>0) return null;
      const out=[]; let pool=0;
      M.T.forEach((t,i)=>{ if(s.t[i] && !t.des){ const u=solverClone(s); u.f[i]=1; out.push([1,u,"locks "+t.name]); pool++; } });
      const rest=M.btypes.reduce((a,b,k)=>a+(b.flag==="d"?0:s.b[k]),0)+s.j.prefix+s.j.suffix;      // desecrated modifiers cannot be fractured
      if(rest){ out.push([rest,SOLVER_DEAD,"locks a modifier that has to go"]); pool+=rest; }
      if(pool<4) return null;
      return out.map(([w,u,why])=>[w/pool,u,why]);
    }
  }
  return null;
}

// ---------- solving ----------
// The positions that can come up, and every step that can be taken in each with where it leads. Prices play no
// part here, so one graph serves every price table.
function solverGraph(C,opts){
  opts=opts||{};
  const M=solverModel(C), league=C.league||"challenge", maxStates=opts.maxStates||SOLVER_MAX_POSITIONS;
  // A tool with no price at all is left out: the engine would count it at a rough guess (2 ex for an omen that may
  // cost a thousand, nothing for an orb), and a plan cannot be ranked on that. opts.guessed: true keeps such tools
  // in; the plan then says that it is not reliable. leftOut names what was left out, so the user can enter a price.
  const priced=k=>k===NEW_BASE || priceSource(keyName(k).name)!=="guess", leftOut=new Set(), notModelled=new Set();
  const menu=craftMenu(C).filter(a=>Object.keys(a.ledger).every(k=>toolAvailable(k,league))).filter(a=>{
    // A step the solver has no model for is never offered (see solverOutcomes); it is named so the result can say so.
    if(solverUnmodelled(a)){ Object.keys(a.ledger).filter(k=>/^omen:/.test(k)).forEach(k=>notModelled.add(keyName(k).name)); return false; }
    const missing=Object.keys(a.ledger).filter(k=>!priced(k));
    if(!missing.length || opts.guessed) return true;
    // Essences are listed only when they could give a target: the others are of no use to this craft anyway.
    if(a.kind!=="essence_upgrade"&&a.kind!=="essence_replace" || M.T.some(t=>t.id===a.targetId)) missing.forEach(k=>leftOut.add(keyName(k).name));
    return false;
  });
  const index=new Map(), states=[], acts=[];
  const add=s=>{ const k=solverKey(s); let i=index.get(k); if(i==null){ i=states.length; index.set(k,i); states.push(s); acts.push(null); } return i; };
  const start=add(solverPosition(M,craftStart(C))), queue=[start]; let limited=false;
  while(queue.length){
    const i=queue.pop(), s=states[i];
    if(s!==SOLVER_DEAD && solverDone(M,s)){ acts[i]=[]; continue; }
    const list=[];
    for(let m=0;m<menu.length;m++){
      const raw=solverOutcomes(M,s,menu[m]); if(!raw) continue;
      const outs=solverMerge(raw), to=new Int32Array(outs.length), p=new Float64Array(outs.length), why=[];
      outs.forEach(([q,u,w],k)=>{ const had=index.size; const j=add(u); if(index.size>had) queue.push(j); to[k]=j; p[k]=q; why.push(w); });
      list.push({m,to,p,why});
    }
    acts[i]=list;
    if(states.length>maxStates){ limited=true; break; }
  }
  for(let i=0;i<states.length;i++) if(!acts[i]) acts[i]=[];
  const N=states.length, done=states.map(s=>s!==SOLVER_DEAD && solverDone(M,s));
  // From which positions can the craft be finished for certain? Shrink the set until every position in it has a
  // step that stays inside it and can make progress. (A graph computation; no numbers.)
  let safe=new Uint8Array(N).fill(1); const first=new Array(N).fill(null);
  for(;;){
    const reach=new Uint8Array(N); for(let i=0;i<N;i++) if(done[i]) reach[i]=1;
    first.fill(null);
    for(let grew=true;grew;){ grew=false;
      for(let i=0;i<N;i++){ if(reach[i]||!safe[i]) continue;
        for(const a of acts[i]){ let inside=true,progress=false; for(let k=0;k<a.to.length;k++){ if(!safe[a.to[k]]){ inside=false; break; } if(reach[a.to[k]]) progress=true; }
          if(inside&&progress){ reach[i]=1; first[i]=a; grew=true; break; } } } }
    let same=true; for(let i=0;i<N;i++) if(safe[i]!==reach[i]){ same=false; break; }
    safe=reach; if(same) break;
  }
  // first[i]: for every position with a certain finish, a step that stays among such positions and can get closer
  // to a finished item. Following these steps is a plan that finishes for certain; the solver starts from it.
  return {C,M,menu,states,index,acts,done,safe,first,start,limited,positions:N,leftOut:[...leftOut].sort(),notModelled:[...notModelled].sort()};
}
const SOLVER_MAX_POSITIONS=60000;
// The expected cost from every position when each position keeps one given step: the exact solution of the linear
// equations V(i) = price(i) + sum of chance x V(result), with V = 0 on a finished item. The unknowns are eliminated
// one at a time, the one with the fewest connections first, so the work stays small although a craft has loops.
// act(i) is the step of position i (null for a finished or unreachable one); returns V as a Float64Array.
// (The order of elimination is found afresh every time: reusing the order of an earlier plan was measured and
// made the work eight times larger, because a different plan connects the positions differently.)
function solverExactValues(N,act,cost){
  const V=new Float64Array(N), rows=new Array(N).fill(null), rhs=new Float64Array(N), users=new Array(N).fill(null), todo=[];
  for(let i=0;i<N;i++){ const a=act(i); if(!a) continue;
    const row=new Map(); let diag=1;
    for(let k=0;k<a.to.length;k++){ const j=a.to[k]; if(j===i) diag-=a.p[k]; else if(act(j)) row.set(j,(row.get(j)||0)-a.p[k]); }
    if(!(diag>1e-12)){ V[i]=Infinity; continue; }           // a step that never leaves the position
    row.forEach((v,j)=>row.set(j,v/diag)); rows[i]=row; rhs[i]=cost[a.m]/diag; todo.push(i);
  }
  for(const i of todo) users[i]=new Set();
  for(const i of todo) rows[i].forEach((v,j)=>{ if(users[j]) users[j].add(i); else rows[i].delete(j); });
  // Eliminate: V(i) = rhs(i) - sum row(i)[j] V(j). Substituting it into every row that mentions i removes i.
  const alive=new Set(todo), order=[];
  while(alive.size){
    let pick=-1, score=Infinity;
    for(const i of alive){ const sc=users[i].size*rows[i].size; if(sc<score){ score=sc; pick=i; if(sc===0) break; } }
    const i=pick, ri=rows[i]; alive.delete(i); order.push(i);
    for(const r of users[i]){
      const rr=rows[r], f=rr.get(i); rr.delete(i);
      let diag=1;
      for(const [j,v] of ri){ if(j===r) diag-=f*v; else { const had=rr.has(j); rr.set(j,(rr.get(j)||0)-f*v); if(!had) users[j].add(r); } }
      rhs[r]-=f*rhs[i];
      // r may now mention itself (through i): fold that back into its own coefficient.
      if(diag!==1){ if(!(diag>1e-12)){ rhs[r]=Infinity; } else { for(const [j,v] of rr) rr.set(j,v/diag); rhs[r]/=diag; } }
    }
    for(const j of ri.keys()) users[j].delete(i);
    users[i]=null;
  }
  for(let n=order.length-1;n>=0;n--){ const i=order[n]; let v=rhs[i]; for(const [j,c] of rows[i]) v-=c*V[j]; V[i]=v; }
  return V;
}
// The cheapest expected cost among the plans that finish for certain, for one price of every step. Howard's
// policy iteration: start from a plan that is known to finish, work out its cost exactly, then in every position
// switch to the step that is cheapest given those costs; repeat until no position switches.
// priceOf(ledgerKey) defaults to the craft's own prices.
function solverSolve(G,priceOf,opts){
  opts=opts||{}; priceOf=priceOf||G.C.p;
  const {states,acts,done,safe,menu}=G, N=states.length;
  const cost=menu.map(a=>Object.entries(a.ledger).reduce((sum,[k,q])=>sum+q*priceOf(k),0));
  const live=[]; for(let i=0;i<N;i++) if(safe[i] && !done[i]) live.push(i);
  // Only steps that stay among the positions with a certain finish; of two that do exactly the same, the cheaper.
  const usable=new Array(N).fill(null);
  for(const i of live) usable[i]=solverPrune(acts[i].filter(a=>{ for(let k=0;k<a.to.length;k++) if(!safe[a.to[k]]) return false; return true; }),cost);
  // A first plan that finishes for certain, then improved round by round: the plan of an earlier solution of the
  // same graph when one is given (opts.from; a small change of prices then needs few rounds), else the graph's own.
  const from=opts.from&&opts.from.states===states?opts.from.choice:null;
  const choice=new Array(N).fill(null); for(const i of live) choice[i]=(from&&from[i])||G.first[i];
  let V=new Float64Array(N), rounds=0, changed=true;
  const clock=opts.now||Date.now, until=opts.maxMs>0?clock()+opts.maxMs:Infinity;
  const value=(i,a)=>{ let self=0,sum=cost[a.m]; for(let k=0;k<a.to.length;k++){ if(a.to[k]===i) self+=a.p[k]; else sum+=a.p[k]*V[a.to[k]]; } return self>=1-1e-12?Infinity:sum/(1-self); };
  // Every round ends with a plan that finishes for certain and whose cost is known exactly, so the work can be cut
  // short (opts.maxRounds, opts.maxMs): the plan in hand is then valid, only not proven to be the cheapest.
  let stopped=false;
  while(changed && !stopped){
    rounds++; changed=false;
    V=solverExactValues(N,i=>choice[i],cost);
    for(let i=0;i<N;i++) if(!safe[i]) V[i]=Infinity;
    if(rounds>=(opts.maxRounds||200) || clock()>=until){ stopped=true; break; }
    for(const i of live){
      const now=value(i,choice[i]); let bv=now, ba=choice[i];
      for(const a of usable[i]){ if(a===choice[i]) continue; const v=value(i,a); if(v<bv*(1-1e-10)-1e-12){ bv=v; ba=a; } }
      if(ba!==choice[i]){ choice[i]=ba; changed=true; }
    }
  }
  return Object.assign({},G,{choice,V,cost,certain:!!safe[G.start],expected:V[G.start],rounds,converged:!changed&&!stopped});
}
function solveCraft(C,opts){ return solverSolve(solverGraph(C,opts),null,opts); }
// Drop a step that does exactly what a cheaper step does: it can never be part of a cheaper plan.
function solverPrune(list,cost){
  const seen=new Map();
  for(const a of list){
    if(!a.sig) a.sig=[...a.to].map((j,k)=>j+":"+a.p[k].toFixed(12)).sort().join(",");
    const e=seen.get(a.sig); if(!e || cost[a.m]<cost[e.m]) seen.set(a.sig,a);
  }
  return [...seen.values()];
}

// ---------- using the solution ----------
// The step the solution takes on a real item: an action for the trial loop, or a terminal answer.
function solverNextAction(C,policy,st){
  const R=policy.solver, s=solverPosition(R.M,st), i=R.index.get(solverKey(s));
  if(s!==SOLVER_DEAD && solverDone(R.M,s)) return {stageId:"solver",kind:"terminal",status:"completed",reason:"targets_satisfied"};
  if(i==null || !R.choice[i]) return {stageId:"solver",kind:"terminal",status:"failed",reason:i==null?"position_not_in_plan":"no_certain_plan_from_here"};
  return Object.assign({stageId:"solver"},R.menu[R.choice[i].m]);
}
function solverPolicy(C,R,label){
  return {version:1,solver:R,stages:[],scope:"full",S:{label:label||"solver"},targets:[],all:[],desKeepers:[],desTargets:[],tools:[],unavailableTools:[],goalError:null,warnings:[]};
}

// ---------- a plan, as plain data ----------
// A position in words: "Rare: +80–99 to maximum Life on; +31–35% to Fire Resistance missing; 2 other suffixes".
function solverDescribe(M,s){
  if(s===SOLVER_DEAD) return "an item that cannot be finished";
  const rarity=s.r[0].toUpperCase()+s.r.slice(1), parts=[];
  M.T.forEach((t,i)=>{ parts.push(t.name+(s.t[i]?" on"+(s.f[i]?" (fractured)":"")+(s.c[i]?" (crafted)":""):solverBlocked(M,s,i)?" blocked":" missing")); });
  M.btypes.forEach((b,k)=>{ if(s.b[k]) parts.push(`${s.b[k]} modifier${s.b[k]>1?"s":""} that block${s.b[k]>1?"":"s"} ${b.mask.map(i=>M.T[i].name).join(" and ")}`); });
  for(const x of M.sides){ const n=s.j[x]+s.jc[x]+s.jd[x]; if(n) parts.push(`${n} other ${x}${n>1?"es":""}`+(s.jc[x]?" (one crafted)":"")+(s.jd[x]?" (one desecrated)":"")); }
  if(s.pend) parts.push(`${s.pend} more modifier${s.pend>1?"s":""} of the Orb of Alchemy to come`);
  return rarity+": "+(parts.length?parts.join("; "):"no modifiers");
}
// What a step uses up, by in-game name. A further modifier of an Orb of Alchemy uses up nothing.
function solverTools(a){
  return Object.keys(a.ledger).map(k=>k===NEW_BASE?"a fresh base":keyName(k).name);
}
// The step in words: "Greater Chaos Orb with Omen of Dextral Erasure".
function solverStepText(a){
  if(a.kind==="roll") return "the Orb of Alchemy's next modifier";
  if(a.kind==="restart") return "start over on a fresh base";
  const names=solverTools(a), omens=names.filter(n=>/^Omen /.test(n)), rest=names.filter(n=>!/^Omen /.test(n));
  return rest.join(" + ")+(omens.length?" with "+omens.join(" and "):"");
}
// The positions the plan passes through, most likely first, each with its step and where every result leads.
// A position is listed when the chance of reaching it along some line of results is at least minChance.
function solverBranches(R,opts){
  opts=opts||{}; const minChance=opts.minChance==null?0.01:opts.minChance, max=opts.max||60;
  const reach=new Map([[R.start,1]]), order=[R.start], out=[];
  for(let n=0;n<order.length && out.length<max;n++){
    const i=order[n], a=R.choice[i], pr=reach.get(i);
    if(R.done[i]){ out.push({id:i,item:solverDescribe(R.M,R.states[i]),chance:pr,done:true,toGo:0}); continue; }
    if(!a){ out.push({id:i,item:solverDescribe(R.M,R.states[i]),chance:pr,stuck:true,toGo:R.V[i]}); continue; }
    const step=R.menu[a.m], results=[];
    for(let k=0;k<a.to.length;k++){
      const j=a.to[k]; results.push({chance:a.p[k],what:a.why[k],to:j,done:!!R.done[j]});
      if(j!==i && !reach.has(j) && pr*a.p[k]>=minChance){ reach.set(j,pr*a.p[k]); order.push(j); }
    }
    results.sort((x,y)=>y.chance-x.chance);
    out.push({id:i,item:solverDescribe(R.M,R.states[i]),chance:pr,step:solverStepText(step),kind:step.kind,tools:solverTools(step),
      ledger:Object.assign({},step.ledger),price:R.cost[a.m],toGo:R.V[i],results});
  }
  return out;
}
// Every ledger key the plan can spend from the positions it can reach.
function solverPlanKeys(R){
  const seen=new Set([R.start]), queue=[R.start], keys=new Set();
  while(queue.length){ const i=queue.pop(), a=R.choice[i]; if(!a) continue;
    Object.keys(R.menu[a.m].ledger).forEach(k=>keys.add(k));
    for(let k=0;k<a.to.length;k++) if(!seen.has(a.to[k])){ seen.add(a.to[k]); queue.push(a.to[k]); } }
  return [...keys].sort();
}
// Play the plan on full items with the trial loop and the rule functions. Returns the mean cost with its standard
// error, so that the solver's own number can be compared with it honestly.
function solverSimulate(C,R,n,seed,opts){
  const policy=solverPolicy(C,R), rng=mulberry(seed==null?12345:seed), costs=[], reasons={}, counts={}; let trials=0;
  for(let i=0;i<n;i++){
    const t=simTrial(C,policy,rng,opts); trials++;
    reasons[t.reason]=(reasons[t.reason]||0)+1;
    if(t.status==="completed"){ costs.push(t.cost); for(const k in t.counts) counts[k]=(counts[k]||0)+t.counts[k]; }
  }
  const m=costs.length, mean=m?costs.reduce((a,b)=>a+b,0)/m:Infinity;
  const variance=m>1?costs.reduce((a,b)=>a+(b-mean)*(b-mean),0)/(m-1):0;
  for(const k in counts) counts[k]/=m||1;
  return {trials,completed:m,mean,standardError:m?Math.sqrt(variance/m):Infinity,reasons,counts};
}
// Solve a craft and describe the outcome. ok is false, with a reason, when there is nothing to plan:
//   impossible-goal   the wanted item cannot exist, or a target can never come onto this item
//   invalid-item      the starting item is not a legal item
//   search-limited    more positions than the limit; nothing is claimed
//   no-certain-plan   every plan can end on an item that cannot be finished (and no base price was given)
function solvePlan(C,opts){
  opts=opts||{};
  const startError=simStateError(craftStart(C),C.cap);
  if(startError) return {ok:false,reason:"invalid-item",detail:startError};
  const goal=compileCraftPolicy(C,{}).goalError;
  if(goal) return {ok:false,reason:"impossible-goal",detail:goal};
  const G=solverGraph(C,opts);
  if(G.limited) return {ok:false,reason:"search-limited",positions:G.positions};
  const R=solverSolve(G,null,opts);
  if(!R.certain) return {ok:false,reason:"no-certain-plan",positions:R.positions,leftOut:G.leftOut,solution:R};
  const keys=solverPlanKeys(R), sourceOf=k=>k===NEW_BASE?"typed":priceSource(keyName(k).name);
  const sources={}; keys.forEach(k=>{ sources[k===NEW_BASE?"a fresh base":keyName(k).name]=sourceOf(k); });
  const guessed=Object.keys(sources).filter(n=>sources[n]==="guess"), dated=Object.keys(sources).filter(n=>sources[n]==="builtin");
  return {ok:true,expected:R.expected,positions:R.positions,converged:R.converged,
    // Tools that were not considered because they have no price, and tools of the plan priced from the dated built-in table.
    leftOut:G.leftOut,builtinPrices:dated,
    // Tools the solver has no model for (today: Omen of Whittling); the staged plans can use them, the solver cannot.
    notModelled:G.notModelled,
    // New desecrated targets are not part of the search: the plan covers the ordinary modifiers, as the staged plan does.
    conditional:!!((C.desTargets||[]).length || (C.targets||[]).some(t=>t.des)),
    steps:solverBranches(R,opts),tools:Object.keys(sources),priceSources:sources,
    // A plan that spends something whose price is only a guess cannot be ranked against other plans on that number.
    guessedPrices:guessed,reliable:guessed.length===0,solution:R};
}

// ---------- prices: what the plan hangs on ----------
// The cost of keeping to a solved plan when the prices are different (every position keeps its step).
function solverEvaluate(R,priceOf){
  const cost=R.menu.map(a=>Object.entries(a.ledger).reduce((sum,[k,q])=>sum+q*priceOf(k),0));
  return solverExactValues(R.states.length,i=>R.choice[i],cost)[R.start];
}
// Which prices decide the plan. One tool at a time, its price is moved to half, double, a tenth and ten times and
// the craft is solved again (the positions and chances do not change, only the costs). For each tool the nearest
// move that makes another set of tools the best plan is reported, with what the old plan would then cost and what
// the new best plan costs. A tool that is not listed does not change the plan within a factor of ten.
function solverSensitivity(R,opts){
  opts=opts||{};
  const used=new Set(); R.acts.forEach(list=>list.forEach(a=>Object.keys(R.menu[a.m].ledger).forEach(k=>used.add(k))));
  const now=solverPlanKeys(R).join("|"), out=[], price=R.C.p;
  for(const key of [...used].sort()){
    if(!(price(key)>0)) continue;
    for(const direction of [[0.5,0.1],[2,10]]){
      for(const factor of direction){
        const moved=k=>k===key?price(k)*factor:price(k), S=solverSolve(R,moved,Object.assign({},opts,{from:R})), tools=solverPlanKeys(S);
        if(tools.join("|")===now) continue;
        out.push({tool:key===NEW_BASE?"a fresh base":keyName(key).name,key,price:price(key),factor,priceThen:price(key)*factor,
          expectedNow:R.expected,expectedIfPlanKept:solverEvaluate(R,moved),expectedBestThen:S.expected,
          toolsThen:tools.map(k=>k===NEW_BASE?"a fresh base":keyName(k).name)});
        break;
      }
    }
  }
  return out;
}

// ---------- the smallest display ----------
// The plan as a short block of HTML: its cost, what the number rests on, and the positions the craft most often
// passes through with the step to take in each. simulated (optional) is the result of solverSimulate.
function solverPlanHTML(plan,simulated){
  if(!plan || !plan.ok){
    const why={"impossible-goal":"the wanted item cannot be made as entered","invalid-item":"the starting item is not a legal item",
      "search-limited":"the craft has more positions than the search limit","no-certain-plan":"every plan can end on an item that cannot be finished; with a base price the planner can start over instead"}[plan&&plan.reason]||"no plan";
    return `<div class="simbox"><h4>Order worked out for this craft</h4><p class="legend">No plan: ${escapeHTML(why)}.</p></div>`;
  }
  const pct=x=>x>=0.995?"100%":x<0.005?"<1%":Math.round(x*100)+"%";
  const rows=plan.steps.filter(s=>!s.done).slice(0,14).map(s=>`<li><b>${escapeHTML(s.item)}</b><br>use <b>${escapeHTML(s.step||"nothing")}</b> (${costDisp(s.price||0)}; about ${costDisp(s.toGo)} still to go)`+
    `<br><span class="legend">${(s.results||[]).slice(0,4).map(r=>pct(r.chance)+" "+escapeHTML(r.what)).join(" · ")}</span></li>`).join("");
  const check=simulated&&simulated.completed?` Played out ${simulated.completed} times on full items: about <b>${costDisp(simulated.mean)}</b>.`:"";
  const guess=(plan.guessedPrices.length?`<p class="legend"><b>⚠ Not reliable:</b> no price is known for ${plan.guessedPrices.map(escapeHTML).join(", ")}, so this plan rests on a rough guess.</p>`:"")
    +(plan.builtinPrices.length?`<p class="legend"><b>⚠ Dated prices:</b> ${plan.builtinPrices.map(escapeHTML).join(", ")} ${plan.builtinPrices.length>1?"are":"is"} priced from the built-in estimates of ${FALLBACK_DATE}, which may be far off.</p>`:"")
    +(plan.leftOut.length?`<p class="legend"><b>Not considered, for lack of a price:</b> ${plan.leftOut.map(escapeHTML).join(", ")}. Enter a price for any of them and the planner will use it where it pays.</p>`:"");
  return `<div class="simbox"><h4>Order worked out for this craft</h4>
    <p>Expected cost about <b>${costDisp(plan.expected)}</b>.${check}${plan.conditional?" The desecrated modifier is not part of this number.":""}</p>${guess}
    <p class="legend">After every step look at the item, find it in this list and take the step given there. The list shows the items this craft most often passes through; ${plan.positions} positions were worked out in all.</p>
    <ol>${rows}</ol></div>`;
}
