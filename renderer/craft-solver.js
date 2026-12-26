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
// opts.lifts: false for a search in which no Upgrading Forgemark is a step (it has no price, or marks are left out).
// opts.levels: true for a search with Omen of Whittling (see "levels" below).
function solverModel(C,opts){
  const base=C.base, ilvl=C.itemLvl, levels=solverLevels(C), sides=["prefix","suffix"];
  // The wanted modifiers: the ordinary targets and keepers, and desecrated keepers (which can only stay).
  // "must": it has to be on the finished item. By default that is every modifier kept from the starting item; a
  // target can be marked (must: true) and a keeper released (must: false). A desecrated keeper is always a must.
  const want=(C.targets||[]).filter(t=>!t.des).map(t=>({id:t.id,side:t.type,tier:simTier(t),groups:t.groups||[],name:t.name,
    needsCrafted:!!t.crafted,needsFractured:!!t.fractured,source:t.source||null,des:false,must:t.must!=null?!!t.must:!!t.isKeeper,flat:t}));
  (C.des||[]).filter(d=>d.keeper).forEach(d=>{ const m=d.state||d; want.push({id:m.id,side:m.type,tier:simTier(m),groups:m.groups||[],name:m.name,
    needsCrafted:false,needsFractured:false,source:null,des:true,must:true,flat:m}); });
  // Desecration is part of the search when the user gave a chance for the reveal (C.desChance) and the craft wants
  // one desecrated modifier: a bone can then add it, or add it again after it was lost. One still to be added is a
  // wanted modifier like the others.
  const toAdd=C.desChance!=null?craftDesToAdd(C):null;
  if(toAdd) want.push({id:toAdd.id,side:toAdd.type,tier:simTier(toAdd),groups:toAdd.groups||[],name:toAdd.name,
    needsCrafted:false,needsFractured:false,source:null,des:true,must:toAdd.must!==false,flat:toAdd});
  const T=want, n=T.length;
  const desWanted=C.desChance!=null?craftDesWanted(C):null, desAt=desWanted?T.findIndex(t=>t.des && t.id===desWanted.id):-1;
  // (The typed chance is taken to be for the reveal as the plan does it: with the lich omen when the modifier belongs
  // to a lord and the item takes that omen.)
  const des=desAt<0?null:{i:desAt,side:T[desAt].side,chance:C.desChance,level:desWantedLevel(C,desWanted),
    lord:desWanted.faction&&desOmenFor(base,desWanted).omen?desWanted.faction:null};
  // "At least N of the wanted modifiers" (C.atLeast): the finished item needs every must and at least N wanted
  // modifiers in all. Without the setting it needs all of them.
  const need=craftGoal(C).atLeast;
  // The essences that give a target at its tier or better: every grade of them, so that the prices decide which one is
  // used (essU on a Magic item, essR on a Rare one).
  T.forEach(t=>{ t.essU=t.des?[]:essenceRecipes(C,t.flat,"u"); t.essR=t.des?[]:essenceRecipes(C,t.flat,"r"); });
  // A must that cannot be put back once it is gone: a desecrated modifier when the search cannot desecrate, one that
  // had to be crafted and has no essence, one that has to be fractured. An item without it cannot be finished.
  T.forEach((t,i)=>{ t.lost=!!(t.must && ((t.des && !(des && des.i===i)) || ((t.needsCrafted||t.source) && !t.essU.length && !t.essR.length) || t.needsFractured)); });
  // Every ordinary modifier of the base is a target, a blocker of one or more targets (same group), or "other".
  const W=L=>Object.fromEntries(sides.map(x=>[x,0]));
  const hit=T.map(()=>({})), low=T.map(()=>({})), junk={}, btypes=[], bindex=new Map(), bw=[];
  // A blocker that is crafted or desecrated can only be on the item the craft starts with; it is a type of its own.
  // A kind of blocker is the modifiers of one group on one side: they cannot be on an item together, so at most one
  // of a kind is there. A wanted modifier with two groups (some desecrated ones: "Dexterity and Intelligence") has
  // two kinds of blocker on a side, and one of each can be on the item at once.
  const groupKey=m=>[...(m.groups||[])].sort().join("+");
  const blockerType=(side,mask,flag,name,group)=>{ const k=side+"|"+mask.join(",")+"|"+(flag||"")+"|"+(group||""); if(!bindex.has(k)){ bindex.set(k,btypes.length); btypes.push({side,mask,flag:flag||"",key:k,name:name||"",group:group||"",groups:group?group.split("+"):[]}); bw.push({}); } return bindex.get(k); };
  // The ordinary modifiers on the starting item that are to be removed are followed by name: each is a kind of its
  // own (flag "u" + id; its mask says which wanted modifiers it is in the way of, often none). The item's first
  // steps are then worked out with the real pool, not an average. They have to go ("go"), and to go again if they
  // come back. Where other modifiers may stay on the finished item (C.leftovers) these, and the crafted and
  // desecrated modifiers that were not asked for, are the only ones that still have to go.
  // (A too-low tier of a wanted modifier on the starting item is that modifier's own blocker; it is marked "go" below.
  // A marked modifier that is crafted or desecrated on the starting item is counted with the crafted and desecrated
  // ones while it is there; the name is for the same modifier coming back as an ordinary one.)
  const leftovers=!!C.leftovers, mustGo=new Map(), isWanted=m=>T.some(t=>!t.des && t.id===m.id && t.side===m.type);
  for(const m of C.start.mods){ if(!T.some(t=>simSatisfies(m,t.flat)) && !isWanted(m)) mustGo.set(m.id,-1); }
  T.forEach((t,i)=>{ if(!t.des) t.lowType=blockerType(t.side,[i],"","",groupKey(t)); });      // a worse tier of the target itself
  // On an item that takes Upgrading Forgemarks (item level 35 at most) the tier just below the wanted one is a kind of
  // its own (flag "n"): a mark lifts it to the wanted tier. On any other item it is one of the worse tiers.
  // A wanted modifier that is already good enough can be marked as well (lockable): it comes back better still, and
  // fractured, so nothing can remove it any more. The game refuses that on a modifier of the highest tier, and a
  // position does not record the tier: it is a step only where the highest tier cannot roll on this item.
  // (Only where the mark is a step of the search: telling the low tiers apart costs positions and is of no other use.)
  const lifts=!opts || opts.lifts!==false, markable=t=>lifts && !t.des && !t.needsCrafted && !t.needsFractured && !t.source;
  T.forEach((t,i)=>{ t.nextType=markable(t) && targetUpgradable(C,t.flat)?blockerType(t.side,[i],"n","",groupKey(t)):null; t.lockable=markable(t) && targetLockable(C,t.flat); });
  // (One of them on the starting item that is to be removed: like any modifier marked for removal it has to go again in
  // whatever tier it comes back, so both kinds have to go.)
  for(const m of C.start.mods){ const i=T.findIndex(t=>!t.des && t.id===m.id && t.side===m.type); if(i>=0 && !m.crafted && !simSatisfies(m,T[i].flat)) for(const k of [T[i].lowType,T[i].nextType]) if(k!=null) btypes[k].go=true; }
  const others=[];
  levels.forEach(L=>{ junk[L]=W(); T.forEach((t,i)=>{ hit[i][L]=0; low[i][L]=0; }); });
  const weightAt=(m,L)=>eligibleTiers(m,L,ilvl).reduce((s,x)=>s+(x.t.weight>0?x.t.weight:0),0);
  for(const m of base.mods){
    if(m.des || m.crafted) continue;
    const ti=T.findIndex(t=>!t.des && t.id===m.id && t.side===m.type);
    if(ti>=0){
      // A target that must be crafted or fractured is never satisfied by a roll: every tier of it then only blocks.
      const rollable=!T[ti].needsCrafted && !T[ti].needsFractured && !T[ti].source;
      levels.forEach(L=>eligibleTiers(m,L,ilvl).forEach(({t,i})=>{ if(!(t.weight>0)) return; if(rollable && i<=T[ti].tier) hit[ti][L]+=t.weight; else if(T[ti].nextType!=null && i===T[ti].tier+1) bw[T[ti].nextType][L]=(bw[T[ti].nextType][L]||0)+t.weight; else low[ti][L]+=t.weight; }));
      continue;
    }
    const mask=T.map((t,i)=>(m.groups||[]).some(g=>t.groups.includes(g))?i:-1).filter(i=>i>=0);
    if(mustGo.has(m.id)){ const b=blockerType(m.type,mask,"u"+m.id,m.name,groupKey(m)); btypes[b].go=true; mustGo.set(m.id,b); levels.forEach(L=>{ bw[b][L]=(bw[b][L]||0)+weightAt(m,L); }); }
    else if(mask.length){ const b=blockerType(m.type,mask,"","",groupKey(m)); levels.forEach(L=>{ bw[b][L]=(bw[b][L]||0)+weightAt(m,L); }); }
    // A modifier that never rolls on this item (one that only an essence or alloy gives; one whose every tier is
    // above the item's level) is not one of the others: no roll puts it on the item, and counted among them it
    // would tie together the clusters of every group it has.
    else if(weightAt(m,0)>0){ others.push(m); levels.forEach(L=>{ junk[L][m.type]+=weightAt(m,L); }); }
  }
  levels.forEach(L=>btypes.forEach((b,k)=>{ if(bw[k][L]==null) bw[k][L]=0; }));
  // The other modifiers are only counted, so the solver cannot know which of them are on the item. It takes them
  // to be drawn at random. Other modifiers that cannot be on one item together (they share a group, directly or
  // through a third) form a cluster. The chance that a cluster is taken when k other modifiers sit on a side is
  // that of drawing it among the first k when clusters are drawn one after another in proportion to their weight,
  // without putting one back (worked out exactly; k is at most the slots of a side). What can still roll on side
  // x at level L, with kx other modifiers on that side and ky on the other, is then the weight of every cluster on
  // side x times the chance that it is free: free[x][L][kx][ky].
  // With one other modifier on the item this is the plain average. With several it can never take more out of the
  // pool than is in it, which "the average times the count" did when one group holds most of the weight (on such
  // a base the plan then met items it had no step for).
  // (Measured against real items the result is right to within about 1 per cent; on a very small pool, such as a
  // Perfect orb on a wand with another prefix on it, it understates the chance of a hit by up to a tenth.)
  const cluster=new Map(), find=m=>{ let r=m; while(cluster.get(r)!==r) r=cluster.get(r); cluster.set(m,r); return r; };
  others.forEach(m=>cluster.set(m,m));
  for(let i=0;i<others.length;i++) for(let j=i+1;j<others.length;j++)
    if((others[i].groups||[]).some(g=>(others[j].groups||[]).includes(g))) cluster.set(find(others[i]),find(others[j]));
  const roots=[...new Set(others.map(find))], cw=roots.map(()=>({prefix:{},suffix:{}}));
  roots.forEach((r,c)=>sides.forEach(x=>levels.forEach(L=>{ cw[c][x][L]=others.reduce((sum,m)=>sum+(m.type===x && find(m)===r?weightAt(m,L):0),0); })));
  // (With the runes as steps an item's limits depend on what is in its sockets: caps, by the runes it holds. The most a
  // side can hold is that of the fullest set.)
  const caps=C.runeSteps?runeSets(C).map(set=>[solverRuneBits(set),runeLimits(C,set)]):[[0,C.cap]], capOf=[]; caps.forEach(([bits,cap])=>{ capOf[bits]=cap; });
  const most=Math.max(...caps.map(([,cap])=>{ const l=craftLimits(cap,"rare"); return Math.max(l.prefix,l.suffix); })), taken={};
  sides.forEach(x=>{
    // taken[x][k][c]: the chance that cluster c is among the first k drawn on side x.
    const w=cw.map(u=>u[x][0]), live=w.map((v,c)=>v>0?c:-1).filter(c=>c>=0), used=new Uint8Array(roots.length);
    const spared=(c,k,total)=>{                    // the chance that c is not among the next k drawn
      if(k===0) return 1;
      let sum=0;
      for(const h of live){ if(h===c || used[h]) continue; used[h]=1; sum+=(w[h]/total)*spared(c,k-1,total-w[h]); used[h]=0; }
      return sum;                                  // (nothing else left to draw: c is drawn)
    };
    const total=live.reduce((sum,c)=>sum+w[c],0);
    taken[x]=[...Array(most+1)].map((_,k)=>roots.map((_,c)=>w[c]>0?1-spared(c,k,total):0));
  });
  const free={};
  sides.forEach((x,xi)=>{ const y=sides[1-xi]; free[x]={};
    levels.forEach(L=>{ free[x][L]=[...Array(most+1)].map((_,kx)=>[...Array(most+1)].map((_,ky)=>
      cw.reduce((sum,u,c)=>sum+u[x][L]*(1-taken[x][kx][c])*(1-taken[y][ky][c]),0))); }); });
  for(const [id,b] of mustGo) if(b<0) mustGo.delete(id);              // (not a modifier of this base's list: counted with the others)
  // What a named modifier takes out of a roll while it is on the item: the clusters of other modifiers that share a
  // group with it (hits[k]; they are out for certain).
  const hits={};
  for(const k of mustGo.values()){
    const g=btypes[k].groups;
    hits[k]=roots.map((r,c)=>others.some(m=>find(m)===r && (m.groups||[]).some(y=>g.includes(y)))?c:-1).filter(c=>c>=0);
  }
  // Without a chance for the reveal a desecrated modifier still to be added is not part of the search; the plan then
  // ends on a Rare item that has a slot open for it on its side (reserve) and no desecrated modifier in the way.
  const pending=C.desChance==null?craftDesToAdd(C):null;
  const M={C,base,ilvl,levels,T,n,need,hit,low,junk,btypes,bw,free,most,cw,taken,sides,blockerType,leftovers,mustGo,lines:null,named:[...mustGo.values()],hits,
    des,reserve:pending?pending.type:null,capOf,sockets:C.runeSteps?augmentSockets(base):0,runesFixed:C.runeSteps?solverRuneBits(C.runesFixed):0};
  // The starting item may carry blockers of a kind no roll produces (crafted or desecrated): give them their types
  // before solving. They were not asked for, so they have to go.
  for(const m of C.start.mods){ const mask=solverMask(M,m); if(mask && mask.length && (m.crafted||m.des)){ const k=blockerType(m.type,mask,m.crafted?"c":"d","",groupKey(m)); btypes[k].go=true; levels.forEach(L=>{ bw[k][L]=0; }); } }
  // Which kinds of blocker cannot be on the item together: those that share a group (a kind with itself, always).
  M.clash=btypes.map((b,k)=>btypes.map((x,q)=>q).filter(q=>q===k || btypes[q].groups.some(g=>b.groups.includes(g))));
  if(opts&&opts.levels) solverLines(M,{others,find,roots});
  M.freshKey=solverKey(solverFresh(M));
  // The item the craft starts from, for the step that buys another one like it.
  M.startPosition=solverPosition(M,craftStart(C)); M.startKey=solverKey(M.startPosition);
  return M;
}
// ---------- levels, in a search with Omen of Whittling ----------
// The omen: "your next Chaos Orb will remove the lowest level modifier". The search uses it on an item with a single
// unwanted modifier whose level is below that of every wanted one that can be removed: that modifier goes for certain. So
// a position has to say how the level of an unwanted modifier compares with the wanted ones on the item. The lines
// (M.lines) are the levels of the wanted modifiers, each at its worst tier that is good enough, lowest first; class c
// (from 1) is a level below line c and not below line c - 1, and the last class is on or above every line. The limit of an
// item is the last class that lies below all its wanted modifiers that can be removed: what is within it, the omen takes.
// A position holds a class for each side (hp for the prefixes, hs for the suffixes; 0: no unwanted modifier there):
//   one unwanted modifier on the side: its own class;
//   two or more: 1 when all of them are below the lowest line, the last class when one is not.
// The omen needs no more than the first. The rest is there because a plan that forgot a level could hope for better at every
// turn: put a modifier on, take one off, and count the one that stayed as low this time; or lose a wanted modifier and bring
// it back. Such a plan costs more than its number says, and can go round for ever. So the level of a modifier that is alone
// on its side is never lost sight of, and among several a high one is only rid of when a removal has hit it
// (solverHighestLeft).
// M.byClass: how the weight of what can be added is spread over the classes: others[x][L][kx][ky] (as M.free), kinds[k][L]
// and worse[i][L] (the tiers of a target that are too low); each {share, upTo}: the share of every class, and of the classes
// up to it. M.within[category][c]: the share of a category's weight, at any level, in the classes up to c; a category is a
// side (one of the others there) or a kind of blocker. M.known[kind]: the class of a modifier of the starting item that is to
// be removed.
const SOLVER_LINES=2;
function solverLines(M,{others,find,roots}){
  const {C,T,ilvl,levels,sides,btypes,most,taken}=M;
  const lineOf=t=>t.des?desWantedLevel(C,t.flat):modLevel(C,{id:t.id,ti:t.tier});
  // Two lines are kept (SOLVER_LINES): more make many more items and save next to nothing. Of two neighbours with the least
  // weight between them the higher one goes, and its modifiers are held to the lower one: the omen is then used too rarely
  // rather than wrongly.
  const between=(a,b)=>M.base.mods.reduce((n,m)=>m.des||m.crafted?n:n+eligibleTiers(m,0,ilvl).reduce((q,{t})=>t.ilvl>=a && t.ilvl<b?q+t.weight:q,0),0);
  // A wanted modifier that is fractured on the starting item has no line: the omen passes over it. (Should a fresh base have to
  // get it unfractured, it is held to a line that is too low, or to none, and then the omen is not used beside it.)
  const held=t=>craftStart(C).mods.some(m=>m.fractured && simSatisfies(m,t.flat));
  M.lines=[...new Set(T.filter(t=>!held(t)).map(lineOf))].sort((a,b)=>a-b);
  while(M.lines.length>SOLVER_LINES){ let at=1; for(let k=2;k<M.lines.length;k++) if(between(M.lines[k-1],M.lines[k])<between(M.lines[at-1],M.lines[at])) at=k; M.lines.splice(at,1); }
  T.forEach(t=>{ t.level=lineOf(t); t.line=M.lines.filter(l=>l<=t.level).length; });
  const size=M.lines.length+2, empty=()=>new Float64Array(size), add=(to,m,L,keep)=>eligibleTiers(m,L,ilvl).forEach(({t,i})=>{ if(t.weight>0 && (!keep || keep(i))) to[solverClass(M,t.ilvl)]+=t.weight; });
  const inCluster=roots.map(()=>({prefix:{},suffix:{}})); roots.forEach((r,c)=>sides.forEach(x=>levels.forEach(L=>{ const w=inCluster[c][x][L]=empty(); others.forEach(m=>{ if(m.type===x && find(m)===r) add(w,m,L); }); })));
  const byClass={cluster:inCluster,others:{},kinds:btypes.map(()=>({})),worse:T.map(()=>({}))};
  sides.forEach((x,xi)=>{ const y=sides[1-xi]; byClass.others[x]={}; levels.forEach(L=>{ byClass.others[x][L]=[...Array(most+1)].map((_,kx)=>[...Array(most+1)].map((_,ky)=>{
    const w=empty(); inCluster.forEach((u,c)=>{ const free=(1-taken[x][kx][c])*(1-taken[y][ky][c]); u[x][L].forEach((v,q)=>{ w[q]+=v*free; }); }); return w; })); }); });
  levels.forEach(L=>{ btypes.forEach((b,k)=>{ byClass.kinds[k][L]=empty(); }); T.forEach((t,i)=>{ byClass.worse[i][L]=empty(); }); });
  for(const m of M.base.mods){
    if(m.des || m.crafted) continue;
    const ti=T.findIndex(t=>!t.des && t.id===m.id && t.side===m.type);
    if(ti>=0){ const t=T[ti], rolls=!t.needsCrafted && !t.needsFractured && !t.source;
      levels.forEach(L=>{ add(byClass.worse[ti][L],m,L,i=>!(rolls && i<=t.tier) && !(t.nextType!=null && i===t.tier+1)); if(t.nextType!=null) add(byClass.kinds[t.nextType][L],m,L,i=>i===t.tier+1); }); continue; }
    const k=M.mustGo.has(m.id)?M.mustGo.get(m.id):-1, mask=solverMask(M,m), kind=k>=0?k:mask?solverBlockerKind(M,m,mask):-1;
    if(kind>=0) levels.forEach(L=>add(byClass.kinds[kind][L],m,L));
  }
  const spread=w=>{ const total=w.reduce((n,v)=>n+v,0); let sum=0; const share=Array.from(w,v=>total>0?v/total:0); return {share,upTo:share.map(v=>total>0?Math.min(1,sum+=v):1)}; };
  M.within={}; sides.forEach(x=>{ M.within[x]=spread(byClass.others[x][0][0][0]).upTo; });
  btypes.forEach((b,k)=>{ const i=T.findIndex(t=>t.lowType===k); M.within[k]=spread(byClass.kinds[k][0].map((v,q)=>v+(i>=0?byClass.worse[i][0][q]:0))).upTo; });
  // A modifier of the starting item that is to be removed is known by name, and its level with it. (One of its kind that an orb
  // brings back later can be of another level; it is taken to be the same.)
  M.known={}; for(const m of craftStart(C).mods){ const k=M.mustGo.get(m.id); if(k==null || m.crafted || m.des || m.fractured) continue; const c=M.known[k]=solverClass(M,modLevel(C,m)); M.within[k]=Array.from(empty(),(v,q)=>q>=c?1:0); }
  const every=o=>{ for(const L of levels) o[L]=spread(o[L]); return o; }; byClass.kinds.forEach(every); byClass.worse.forEach(every);
  sides.forEach(x=>levels.forEach(L=>{ byClass.others[x][L]=byClass.others[x][L].map(row=>row.map(spread)); }));
  M.byClass={others:byClass.others,kinds:byClass.kinds,worse:byClass.worse};
}
const solverClass=(M,level)=>{ let c=1; while(c<=M.lines.length && level>=M.lines[c-1]) c++; return c; };
// The plain modifiers on the item that nobody asked for (crafted, desecrated and fractured ones not counted), as a list of
// their categories.
function solverUnwanted(M,s){
  const list=[]; for(const x of M.sides) for(let n=0;n<s.j[x];n++) list.push(x);
  for(let k=0;k<s.b.length;k++) if(s.b[k] && M.btypes[k].flag!=="c" && M.btypes[k].flag!=="d") for(let n=0;n<s.b[k];n++) list.push(k);
  return list;
}
function solverSideOf(M,category){ return typeof category==="string"?category:M.btypes[category].side; }
// The last class below every wanted modifier on the item that can be removed.
function solverLimit(M,s){ let c=M.lines.length+1; for(let i=0;i<M.n;i++) if(s.t[i] && !s.f[i] && M.T[i].line<c) c=M.T[i].line; return c; }
// One modifier has gone from s, or has been locked: u is the item after that. What it says of the levels on each side, as
// [[share, position], ...]. (A wanted modifier that goes changes nothing there; one that comes is solverAdd's business.)
function solverSettle(M,s,u){
  if(!M.lines || u===SOLVER_DEAD) return [[1,u]];
  const had=solverUnwanted(M,s), left=solverUnwanted(M,u); if(left.length===had.length) return [[1,u]];
  const went=had.find(k=>left.filter(q=>q===k).length<had.filter(q=>q===k).length), x=solverSideOf(M,went), field=x==="prefix"?"hp":"hs";
  return solverHighestLeft(M,left.filter(k=>solverSideOf(M,k)===x),went,s[field]).map(([p,c])=>{ const z=solverClone(u); z[field]=c; return [p,z]; });
}
// One of several unwanted modifiers on a side has gone (went; stay: the others; all by category). m is what the position said
// of them: 1 when all were below the lowest line, else the last class. What it says of the ones that are left, as [[share,
// class], ...]: the class of a single one, 1 or the last class for more.
// When not all of them were low, the high one is remembered as well as two values can: one of them is taken to be of the last
// class, the more likely the more of its category's weight is not low, and the others are as their weights say. So a high one
// is only rid of when a removal has hit it, and the plan does not hope that it was low after all.
function solverHighestLeft(M,stay,went,m){
  if(!stay.length) return [[1,0]];
  if(m===1) return [[1,1]];
  const top=M.lines.length+1, high=k=>1-M.within[k][1], all=high(went)+stay.reduce((n,k)=>n+high(k),0), hit=all>0?high(went)/all:1/(stay.length+1), out=[], put=(p,c)=>{ if(p>1e-12) out.push([p,c]); };
  if(stay.length===1){ const [k]=stay, w=M.within[k]; for(let c=1;c<=top;c++) put(hit*(w[c]-w[c-1])+(c===(M.known[k]>1?M.known[k]:top)?1-hit:0),c); return out; }
  const low=hit*stay.reduce((p,k)=>p*M.within[k][1],1); put(low,1); put(1-low,top);
  return out;
}
const solverSettled=(M,s,outs)=>!M.lines || !outs?outs:outs.flatMap(([p,u,why])=>solverSettle(M,s,u).map(([q,v])=>[p*q,v,why]));
// What the omen's Chaos Orb removes: the only unwanted modifier, when its level is within the item's limit. The search does
// not use it with several. The orb would take an unwanted one there too, but always the lowest, and which one that is the
// position does not say; one of a high level could stay for ever. Nor does it use it on an item with a modifier whose
// level the position does not know: one that is crafted or desecrated and was not asked for, or the Mark of the Abyssal Lord.
function solverLowest(M,s){
  if(!M.lines || Math.max(s.hp,s.hs)>solverLimit(M,s)) return null;
  const went=solverWithoutUnwanted(M,s); return went && [[1,went[0],went[1]+", the lowest in level"]];
}
// The item without its only unwanted modifier, and what went; null when there is none, more than one, or one of an unknown level.
function solverWithoutUnwanted(M,s){
  if(s.am || s.u || s.jc.prefix+s.jc.suffix+s.jd.prefix+s.jd.suffix || M.btypes.some((b,k)=>s.b[k] && (b.flag==="c" || b.flag==="d"))) return null;
  const list=solverUnwanted(M,s), [k]=list; if(list.length!==1) return null;
  const u=solverClone(s); u.hp=u.hs=0;
  if(typeof k==="string"){ u.j[k]--; return [u,"removes the other "+k]; }
  u.b[k]--; return [u,"removes "+(M.btypes[k].name||"the blocker")];
}
// Which targets a modifier blocks without satisfying them: null when it satisfies or blocks none.
function solverMask(M,m){
  const own=M.T.findIndex(t=>!t.des && t.id===m.id && t.side===m.type);
  const mask=own>=0?[own]:M.T.map((t,k)=>(m.groups||[]).some(g=>t.groups.includes(g))?k:-1).filter(k=>k>=0);
  return mask.length?mask:null;
}

// The kind of blocker a modifier that is not wanted is: an index into M.btypes, or -1 for one the search does not know.
// (mask: what solverMask says of it.)
function solverBlockerKind(M,m,mask){
  const flag=m.crafted?"c":m.des?"d":"", own=mask.length===1?M.T[mask[0]]:null;
  if(!flag && own && own.nextType!=null && m.id===own.id && m.type===own.side && m.ti===own.tier+1) return own.nextType;
  const group=[...(m.groups||[])].sort().join("+"), key=mask.join(",");
  return M.btypes.findIndex(b=>b.side===m.type && b.flag===flag && b.group===group && b.mask.join(",")===key);
}

// The runes in an item's sockets as bits (1: Serle's Triumph, 2: Astrid's Creativity), and the limits they give.
const SOLVER_RUNES=["serles","astrids"], solverRuneBits=list=>(list||[]).reduce((n,r)=>n|1<<SOLVER_RUNES.indexOf(r),0);
const solverCap=(M,s)=>M.capOf[s.rn], solverRunes=s=>SOLVER_RUNES.filter((r,i)=>s.rn>>i&1);
// ---------- a position ----------
// {r: "normal"|"magic"|"rare", pend: how many modifiers the last orb still owes, os and ol: on which side ("any",
//  "prefix", "suffix") and from which minimum level they are drawn (an Orb of Alchemy: anywhere, any level),
//  t: per target 0 absent | 1 present, f: per target fractured, c: per target crafted,
//  b: per blocker type how many are on the item, j: {prefix, suffix} other modifiers that are plain,
//  jc: {prefix, suffix} other modifiers that are crafted, jd: {prefix, suffix} other modifiers that are desecrated,
//  jf: {prefix, suffix} other modifiers that are fractured and stay for good (only where other modifiers may stay),
//  u: 1 while an Unrevealed Desecrated modifier is on the item that can still become the wanted one (on its side),
//  am: the side of the Mark of the Abyssal Lord on the item ("" when there is none); it is a crafted modifier,
//  hp, hs: what is known of the levels of the unwanted prefixes and suffixes, 0 when there is none (only in a search with
//  levels, see solverLines),
//  rn: the runes in the item's sockets, one bit each (only in a craft whose runes are steps; 0 otherwise),
//  mk: {prefix, suffix} the Forgemarks on each side, by grade [plain, Greater, Perfect],
//  up: the wanted modifiers with an Upgrading Forgemark on them (on the tier just below the wanted one, or on one that
//  is good enough), one bit each (0: none). The Reforge gives the wanted modifier, fractured, in both cases}
const SOLVER_DEAD="dead";
function solverFresh(M){ return {r:"normal",pend:0,os:"any",ol:0,u:0,am:"",rn:0,hp:0,hs:0,t:M.T.map(()=>0),f:M.T.map(()=>0),c:M.T.map(()=>0),b:M.btypes.map(()=>0),
  j:{prefix:0,suffix:0},jc:{prefix:0,suffix:0},jd:{prefix:0,suffix:0},jf:{prefix:0,suffix:0},mk:{prefix:[0,0,0],suffix:[0,0,0]},up:0}; }
function solverClone(s){ return {r:s.r,pend:s.pend,os:s.os,ol:s.ol,u:s.u,am:s.am,rn:s.rn,hp:s.hp,hs:s.hs,t:s.t.slice(),f:s.f.slice(),c:s.c.slice(),b:s.b.slice(),j:{...s.j},jc:{...s.jc},jd:{...s.jd},jf:{...s.jf},
  mk:{prefix:s.mk.prefix.slice(),suffix:s.mk.suffix.slice()},up:s.up}; }
const SOLVER_GRADES=["plain","greater","perfect"];
// How many Forgemarks a plan places on one item. The game sets no limit; each further mark multiplies the items the
// search has to work out, and most of what marks save comes with the first. The search tries two; when that makes
// it too large it tries one, and then none (solverPlanOf).
const SOLVER_MAX_MARKS=2;
const solverMarks=(s,side)=>s.mk[side][0]+s.mk[side][1]+s.mk[side][2];
const solverMarked=s=>s.up>0 || solverMarks(s,"prefix")+solverMarks(s,"suffix")>0;
// The two steps that go with the Mark of the Abyssal Lord: the essence that gives it, and the bone that replaces it.
const solverOnMark=a=>!!a.abyss || (a.kind==="desecrate" && a.side==="mark");
const solverMarkCount=s=>{ let n=solverMarks(s,"prefix")+solverMarks(s,"suffix"); for(let u=s.up;u>0;u>>=1) n+=u&1; return n; };
// The key is worked out once and kept on the position, so a position must not be changed after its key was asked for
// (every step makes a copy first; solverClone does not copy the key).
function solverKey(s){
  if(s===SOLVER_DEAD) return "dead";
  if(s.k) return s.k;
  let k=s.r[0]+s.pend+(s.pend?s.os[0]+s.ol:"")+"|"; const n=s.t.length;
  for(let i=0;i<n;i++) k+=s.t[i]+2*s.f[i]+4*s.c[i];                // one digit per target: on, fractured, crafted
  k+="|"; for(let i=0;i<s.b.length;i++) k+=s.b[i];
  return s.k=k+"|"+s.j.prefix+s.j.suffix+s.jc.prefix+s.jc.suffix+s.jd.prefix+s.jd.suffix+s.jf.prefix+s.jf.suffix+(s.u?"u":"")+(s.am?"a"+s.am[0]:"")+(s.rn?"r"+s.rn:"")+(s.hp||s.hs?"v"+s.hp+s.hs:"")+(solverMarked(s)?"m"+s.mk.prefix.join("")+s.mk.suffix.join("")+(s.up?"^"+s.up:""):"");
}
// The position of a real item. A modifier that satisfies a target counts as that target; one of a target's group as
// its blocker; anything else as "other". A fractured or crafted flag that the goal cannot live with makes it dead.
function solverPosition(M,st){
  const s=solverFresh(M); s.r=st.rarity; s.pend=st.pending||0; s.rn=solverRuneBits(st.runes);
  if(s.pend && st.owed){ s.os=st.owed.side; s.ol=st.owed.minLvl; }
  for(const m of st.mods){
    // An Unrevealed Desecrated modifier that can still become the wanted one (its side, the lord a lich omen named,
    // the minimum level of an Ancient bone); any other is a desecrated modifier that was not asked for.
    if(m.keeps){ const i=M.T.findIndex(t=>(t.nextType!=null || t.lockable) && t.id===m.keeps.id && t.side===m.type && m.keeps.ti-1<=t.tier); if(i<0) return SOLVER_DEAD; s.up|=1<<i; continue; }
    if(m.mark){ s.mk[m.type][SOLVER_GRADES.indexOf(m.mark)]++; continue; }
    if(isAbyssMark(m) && !M.T.some(t=>t.id===m.id && t.side===m.type)){ if(m.fractured) return SOLVER_DEAD; s.am=m.type; continue; }
    if(m.unrevealed){ const D=M.des; if(D && m.type===D.side && (!m.lord || m.lord===T_LORD(M,D)) && D.level>=(m.minLvl||0)) s.u=1; else s.jd[m.type]++; continue; }
    const i=M.T.findIndex((t,k)=>!s.t[k] && simSatisfies(m,t.flat));
    if(i>=0){ s.t[i]=1; s.f[i]=m.fractured?1:0; s.c[i]=m.crafted?1:0; continue; }
    const mask=solverMask(M,m);
    if(m.fractured){
      // An unwanted modifier that can never be removed ends the craft, unless other modifiers may stay and this is
      // one of them (not marked for removal, not in a wanted modifier's way): it then stays for good and keeps its slot.
      if(M.leftovers && !mask && !m.crafted && !m.des && !M.mustGo.has(m.id)){ s.jf[m.type]++; continue; }
      return SOLVER_DEAD;
    }
    const marked=!m.crafted && !m.des?M.mustGo.get(m.id):undefined;
    if(marked!=null){ s.b[marked]++; continue; }                  // one of the starting item's modifiers that are to be removed
    if(mask){
      const k=solverBlockerKind(M,m,mask);
      if(k<0) return SOLVER_DEAD;                             // a blocker of a kind the plan does not know: no plan from here
      s.b[k]++; continue;
    }
    (m.crafted?s.jc:m.des?s.jd:s.j)[m.type]++;
  }
  // An item that has lost a must which cannot be put back is one that cannot be finished, as a removal that takes
  // such a modifier says (solverRemove).
  for(let i=0;i<M.n;i++) if(!s.t[i] && M.T[i].lost) return SOLVER_DEAD;
  if(M.lines) for(const x of M.sides){
    const list=st.mods.filter(m=>m.type===x && !m.mark && !m.crafted && !m.des && !m.fractured && !M.T.some(t=>simSatisfies(m,t.flat))).map(m=>solverClass(M,modLevel(M.C,m)));
    if(list.length) s[x==="prefix"?"hp":"hs"]=list.length===1?list[0]:list.some(c=>c>1)?M.lines.length+1:1;
  }
  return s;
}
// The lord of the wanted desecrated modifier, whether or not the item takes that lord's omen.
const T_LORD=(M,D)=>M.T[D.i].flat.faction||null;
function solverCount(M,s,side){
  let c=s.j[side]+s.jc[side]+s.jd[side]+s.jf[side]+(s.u && M.des && M.des.side===side?1:0)+(s.am===side?1:0)+solverMarks(s,side);
  M.T.forEach((t,i)=>{ if((s.t[i] || s.up>>i&1) && t.side===side) c++; });
  M.btypes.forEach((b,k)=>{ if(b.side===side) c+=s.b[k]; });
  return c;
}
const solverCrafted=(M,s)=>s.c.reduce((a,x)=>a+x,0)+s.jc.prefix+s.jc.suffix+(s.am?1:0)+M.btypes.reduce((a,b,k)=>a+(b.flag==="c"?s.b[k]:0),0);
// A desecrated modifier on the item, revealed or not.
const solverDesecrated=(M,s)=>!!s.u || M.T.some((t,i)=>t.des && s.t[i]) || s.jd.prefix+s.jd.suffix>0 || M.btypes.some((b,k)=>b.flag==="d" && s.b[k]>0);
const solverBlocked=(M,s,i)=>M.btypes.some((b,k)=>s.b[k]>0 && b.mask.includes(i));
// Finished: every must is on the item and at least M.need wanted modifiers in all; nothing that has to go is left
// (a modifier marked for removal, a crafted or desecrated modifier that was not asked for); and no other modifier
// at all, unless other modifiers may stay.
function solverDone(M,s){
  if(s===SOLVER_DEAD || s.pend!==0 || s.u || s.am || solverMarked(s)) return false;
  // A desecrated modifier that is still to come needs a Rare item with a slot open on its side.
  if(M.reserve && (s.r!=="rare" || solverCount(M,s,M.reserve)>=craftLimits(solverCap(M,s),"rare")[M.reserve])) return false;
  let on=0; for(let i=0;i<M.n;i++){ if(s.t[i]) on++; else if(M.T[i].must) return false; }
  if(on<M.need) return false;
  if(s.jc.prefix+s.jc.suffix+s.jd.prefix+s.jd.suffix) return false;
  for(let k=0;k<s.b.length;k++) if(s.b[k] && (!M.leftovers || M.btypes[k].go)) return false;
  return M.leftovers || s.j.prefix+s.j.suffix===0;
}

// ---------- what a step can do to a position: [[chance, position, what happened], ...] or null when it cannot be used ----------
function solverAdd(M,s,sideList,L,rarity){
  const lim=craftLimits(solverCap(M,s),rarity), out=[]; let total=0;
  // In a search with levels the first unwanted modifier on side x has a class of its own (spread: how its weight is spread
  // over the classes). With a second one the side only says whether all of them are below the lowest line.
  const put=(w,u,why,x,spread)=>{ total+=w; if(!M.lines){ out.push([w,u,why]); return; }
    const field=x==="prefix"?"hp":"hs", now=s[field], top=M.lines.length+1;
    if(!now){ for(let c=1;c<=top;c++) if(spread.share[c]>0){ const z=solverClone(u); z[field]=c; out.push([w*spread.share[c],z,why]); } return; }
    const low=now===1?spread.upTo[1]:0; if(low>1e-12) out.push([w*low,u,why]);
    if(low<1-1e-12){ const z=solverClone(u); z[field]=top; out.push([w*(1-low),z,why]); } };
  const present=x=>s.j[x]+s.jc[x]+s.jf[x];                      // the others on side x that take groups out of the pool
  for(const x of sideList){
    if(solverCount(M,s,x)>=lim[x]) continue;
    const y=x==="prefix"?"suffix":"prefix", kx=Math.min(M.most,present(x)), ky=Math.min(M.most,present(y));
    let jw=M.free[x][L][kx][ky];
    // A named modifier on the item takes the clusters of its groups out of the pool for certain.
    const classes=M.lines?M.byClass.others[x][L][kx][ky]:null;
    if(M.named.length){ let gone=null;
      for(const k of M.named) if(s.b[k]) for(const c of M.hits[k]){ if(!gone) gone=new Set(); if(!gone.has(c)){ gone.add(c); jw-=M.cw[c][x][L]*(1-M.taken[x][kx][c])*(1-M.taken[y][ky][c]); } }
      if(jw<1e-12) jw=0; }
    if(jw>0){ const u=solverClone(s); u.r=rarity; u.j[x]++; put(jw,u,"another "+x,x,classes); }
    M.T.forEach((t,i)=>{
      if(t.des || t.side!==x || s.t[i] || solverBlocked(M,s,i)) return;
      const h=M.hit[i][L], l=M.low[i][L];
      if(h>0){ const u=solverClone(s); u.r=rarity; u.t[i]=1; total+=h; out.push([h,u,"hits "+t.name]); }
      if(l>0){ const u=solverClone(s); u.r=rarity; u.b[t.lowType]++; put(l,u,"a tier of "+t.name+" that is too low",x,M.lines?M.byClass.worse[i][L]:null); }
    });
    M.btypes.forEach((b,k)=>{
      if(b.side!==x || !(M.bw[k][L]>0)) return;
      // Not while a wanted modifier it would be in the way of is on the item, nor while a modifier of its own group is
      // (one of its kind, on either side, crafted, desecrated or named).
      if(b.mask.some(i=>s.t[i]) || M.clash[k].some(q=>s.b[q]>0)) return;
      const u=solverClone(s); u.r=rarity; u.b[k]++;
      put(M.bw[k][L],u,b.name?"brings back "+b.name+", which was marked for removal":b.flag==="n"?"a tier of "+M.T[b.mask[0]].name+" that is one too low":"a modifier that blocks "+b.mask.map(i=>M.T[i].name).join(" and "),x,M.lines?M.byClass.kinds[k][L]:null);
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
    // If it is a must that ends the craft (t.lost); if not, the item simply goes on without it.
    const gone=t.lost?SOLVER_DEAD:(()=>{ const u=solverClone(s); u.t[i]=0; u.c[i]=0; return u; })();
    out.push([1,gone,"loses "+t.name]); count++;
  });
  M.btypes.forEach((b,k)=>{ if(s.b[k] && sideList.includes(b.side)){ const u=solverClone(s); u.b[k]--; out.push([s.b[k],u,b.name?"removes "+b.name:"removes a blocker"]); count+=s.b[k]; } });
  if(s.am && sideList.includes(s.am)){ const u=solverClone(s); u.am=""; out.push([1,u,"removes the Mark of the Abyssal Lord"]); count++; }
  for(const x of sideList) for(const [bag,what] of [["j","another "+x],["jc","a crafted "+x],["jd","a desecrated "+x]]){
    if(s[bag][x]){ const u=solverClone(s); u[bag][x]--; out.push([s[bag][x],u,"removes "+what]); count+=s[bag][x]; }
  }
  if(!count) return null;
  return solverSettled(M,s,out.map(([w,u,why])=>[w/count,u,why]));
}
// How many modifiers on one side a removal could take (everything there that is not fractured).
function solverRemovable(M,s,side){
  let c=s.j[side]+s.jc[side]+s.jd[side]+(s.am===side?1:0);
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
// What this essence step gives a target: its recipe, or undefined when it is not one that gives the wanted tier.
const solverRecipe=(t,a)=>(a.kind==="essence_upgrade"?t.essU:t.essR).find(r=>r.name===a.essence);
// A mark step of the class that keeps the modifier it is on: an Upgrading Forgemark.
const solverLifts=a=>!!a.cls && (a.cls.up!=null || a.cls.lock!=null);
// Which of the Upgrading Forgemarks on an item the Reforge turns first, as the engine does: prefixes before suffixes,
// then by the modifier's id.
function solverNextUpgrade(M,s){
  let best=-1; for(let i=0;i<M.n;i++){ if(!(s.up>>i&1)) continue; const t=M.T[i], b=best<0?null:M.T[best]; if(!b || (t.side!==b.side?t.side==="prefix":"forgemark:upgrading:"+t.id<"forgemark:upgrading:"+b.id)) best=i; }
  return best;
}
const solverWhittles=a=>a.kind==="chaos" && a.removal==="whittle";
// The start of the search with levels (H) from the solution of the one without (G, R): every item takes the step that the same
// item without its levels takes, or the omen where that is cheaper by the costs of that plan. (Such a change makes no item
// dearer, so this plan finishes for certain like the one it comes from.) null where that is not a whole plan. The menu of H is
// that of G with the omen's steps in between.
function solverCarryOver(G,R,H){
  const step=[]; H.menu.forEach((a,m)=>{ if(!solverWhittles(a)) step.push(m); }); if(!R.certain || step.length!==G.menu.length) return null;
  const price=H.menu.map(a=>solverWhittles(a)?Object.entries(a.ledger).reduce((n,[k,q])=>n+q*H.C.p(k),0):null);
  const same=H.states.map(s=>{ if(s===SOLVER_DEAD) return G.index.get("dead"); const u=solverClone(s); u.hp=u.hs=0; return G.index.get(solverKey(u)); });
  const choice=H.states.map((s,i)=>{
    if(H.done[i] || !H.safe[i]) return null;
    const c=same[i]==null?null:R.choice[same[i]]; let take=c?H.acts[i].find(x=>x.m===step[c.m])||null:null, least=R.V[same[i]];
    if(take) for(const a of H.acts[i]) if(price[a.m]!=null){ let sum=price[a.m]; for(let k=0;k<a.to.length;k++) sum+=a.p[k]*R.V[same[a.to[k]]]; if(sum<least){ least=sum; take=a; } }
    return take;
  });
  return H.states.every((s,i)=>H.done[i] || !H.safe[i] || choice[i])?{states:H.states,choice}:null;
}
// What one of the engine's actions does to a position, or null when it cannot be used there.
function solverOutcomes(M,s,a){
  const C=M.C, both=M.sides, sidesOf=x=>x==="any"?both:[x];
  // Modifiers the last orb still owes come first: the next one is drawn on the side and from the level noted.
  if(s!==SOLVER_DEAD && s.pend>0) return a.kind!=="roll"?null
    :solverAdd(M,Object.assign(solverClone(s),s.pend>1?{pend:s.pend-1}:{pend:0,os:"any",ol:0}),sidesOf(s.os),s.ol,"rare");
  // With an Unrevealed Desecrated modifier on the item the plan reveals it at once. Nothing is gained by waiting: a
  // removal can take it revealed or not, and no other step tells the two apart.
  if(s!==SOLVER_DEAD && s.u && !solverMarked(s)){
    if(a.kind!=="reveal") return null;
    const D=M.des, hit=solverBlocked(M,s,D.i)?0:a.echoes?1-(1-D.chance)*(1-D.chance):D.chance, out=[];
    if(hit>0){ const v=solverClone(s); v.u=0; v.t[D.i]=1; out.push([hit,v,"reveals "+M.T[D.i].name]); }
    if(hit<1){ const w=solverClone(s); w.u=0; w.jd[D.side]++; out.push([1-hit,w,"reveals a desecrated modifier that was not asked for"]); }
    return solverSettled(M,s,out);
  }
  if(a.kind==="reveal") return null;
  // Forgemarks. A mark replaces one modifier of a class the position knows: one that is in a wanted modifier's way
  // or marked for removal (a.cls.b: its kind), or another ordinary one (a.cls.j: its side). The Reforge then turns
  // the marks into Fractured modifiers one after another, prefixes first and plain before Greater before Perfect:
  // each is drawn like an add on its side at its grade's level, and stays for good. A new modifier that is wanted is
  // a locked wanted modifier; one that has to go ends the craft; any other stays where other modifiers may stay and
  // ends the craft where none may. With a mark on the item nothing else is a step.
  if(s!==SOLVER_DEAD && a.kind==="mark"){
    if(!a.cls || solverLifts(a)!==(a.grade==="upgrading") || s.r!=="rare" || s.f.some(x=>x) || s.jf.prefix+s.jf.suffix>0) return null;
    if(solverMarkCount(s)>=M.maxMarks) return null;
    const g=SOLVER_GRADES.indexOf(a.grade), grade=MARK_GRADES[a.grade], u=solverClone(s);
    if(grade.maxItemLvl!=null && a.tool!==MARK_TOOLS.jewel.plain && M.ilvl>grade.maxItemLvl || M.ilvl<grade.minLvl) return null;
    // An Upgrading Forgemark goes on a wanted modifier, one tier too low or good enough, and keeps it there.
    if(a.cls.lock!=null){ const i=a.cls.lock, t=M.T[i]; if(!t.lockable || !s.t[i] || s.c[i]) return null; u.t[i]=0; u.up|=1<<i; return solverSettled(M,s,[[1,u,"an Upgrading Forgemark on "+t.name]]); }
    if(a.cls.up!=null){ const t=M.T[a.cls.up]; if(t.nextType==null || !s.b[t.nextType]) return null; u.b[t.nextType]--; u.up|=1<<a.cls.up; return solverSettled(M,s,[[1,u,"an Upgrading Forgemark on the tier just below "+t.name]]); }
    if(a.cls.j){ if(!s.j[a.cls.j]) return null; u.j[a.cls.j]--; u.mk[a.cls.j][g]++; return solverSettled(M,s,[[1,u,"a "+(g?a.grade[0].toUpperCase()+a.grade.slice(1)+" ":"")+"Forgemark in place of another "+a.cls.j]]); }
    const k=a.cls.b, b=M.btypes[k]; if(!b || !s.b[k] || b.flag==="c" || b.flag==="d") return null;
    u.b[k]--; u.mk[b.side][g]++;
    return solverSettled(M,s,[[1,u,"a "+(g?a.grade[0].toUpperCase()+a.grade.slice(1)+" ":"")+"Forgemark in place of "+(b.name||"a modifier that blocks "+b.mask.map(i=>M.T[i].name).join(" and "))]]);
  }
  if(s!==SOLVER_DEAD && a.kind==="reforge"){
    if(!solverMarked(s)) return null;
    // The Upgrading ones first (the engine's order: by side, then by modifier): the wanted tier for certain, fractured.
    if(s.up){ const i=solverNextUpgrade(M,s), u=solverClone(s); u.up&=~(1<<i); u.t[i]=1; u.f[i]=1; return [[1,u,"lifts a modifier to "+M.T[i].name+", fractured"]]; }
    const x=solverMarks(s,"prefix")?"prefix":"suffix", g=s.mk[x].findIndex(n=>n>0), u=solverClone(s); u.mk[x][g]--;
    const drawn=solverAdd(M,u,[x],MARK_GRADES[SOLVER_GRADES[g]].minLvl,"rare"); if(!drawn||!drawn.length) return null;
    const out=[]; let dead=0;
    for(const [p,v,why] of drawn){
      const i=M.T.findIndex((t,k)=>v.t[k] && !u.t[k]);
      // (The new modifier is fractured: it counts neither as a wanted one that can be removed nor as an unwanted one.)
      v.hp=u.hp; v.hs=u.hs;
      if(i>=0){ v.f[i]=1; out.push([p,v,why+", fractured"]); continue; }
      if(v.j[x]>u.j[x] && M.leftovers){ v.j[x]--; v.jf[x]++; out.push([p,v,"another "+x+", fractured: it stays for good"]); continue; }
      dead+=p;
    }
    if(dead>0) out.push([dead,SOLVER_DEAD,"a fractured modifier that has to go"]);
    return out;
  }
  if(s!==SOLVER_DEAD && solverMarked(s) && a.kind!=="restart" && a.kind!=="rebuy") return null;
  if(a.kind==="restart") return C.basePrice==null||solverKey(s)===M.freshKey?null:[[1,solverFresh(M),"a fresh base"]];
  // Another item like the starting one: from any item but that one itself (and pointless when it cannot be finished).
  if(a.kind==="rebuy") return C.startPrice==null||solverKey(s)===M.startKey||M.startPosition===SOLVER_DEAD?null:[[1,solverClone(M.startPosition),"the starting item again"]];
  if(s===SOLVER_DEAD) return null;
  if(a.kind==="roll") return null;
  if(a.minLvl!=null && C.itemLvl<a.minLvl) return null;
  switch(a.kind){
    case "transmute": return s.r==="normal"?solverAdd(M,s,both,a.minLvl,"magic"):null;
    case "augment": return s.r==="magic"?solverAdd(M,s,both,a.minLvl,"magic"):null;
    case "regal": return s.r==="magic"?solverAdd(M,s,sidesOf(a.side),a.minLvl,"rare"):null;
    case "exalt": {
      if(s.r!=="rare") return null;
      if(!a.two) return solverAdd(M,s,sidesOf(a.side),a.minLvl,"rare");
      // Omen of Greater Exaltation: two open slots are needed (on the side omen's side when there is one); the second
      // modifier is owed and follows as a step of its own.
      const lim=craftLimits(solverCap(M,s),"rare"), open=sidesOf(a.side).reduce((n,x)=>n+lim[x]-solverCount(M,s,x),0);
      return open<2?null:solverAdd(M,Object.assign(solverClone(s),{pend:1,os:a.side,ol:a.minLvl}),sidesOf(a.side),a.minLvl,"rare");
    }
    case "alch": {
      if(s.r!=="normal" && s.r!=="magic") return null;
      if(s.f.some(x=>x)) return null;                           // not modelled: an Orb of Alchemy on an item with a fractured modifier
      return solverAdd(M,Object.assign(solverFresh(M),{r:"rare",pend:3,rn:s.rn}),both,0,"rare");
    }
    case "annul": {
      if(a.side!=="des") return s.r==="normal"?null:solverRemove(M,s,sidesOf(a.side));
      // Omen of Light: the Annulment takes the desecrated modifier and nothing else. The plan uses it on one that
      // has to go, never on the one that was asked for.
      for(const x of M.sides) if(s.jd[x]){ const u=solverClone(s); u.jd[x]--; return [[1,u,"removes the desecrated modifier"]]; }
      const k=M.btypes.findIndex((b,q)=>b.flag==="d" && s.b[q]>0);
      if(k>=0){ const u=solverClone(s); u.b[k]--; return [[1,u,"removes the desecrated modifier"]]; }
      return null;
    }
    case "desecrate": {
      const D=M.des;
      if(!solverBoneFits(M,a) || s.r!=="rare" || solverDesecrated(M,s)) return null;       // (an item takes one desecrated modifier)
      // On an item with the Mark of the Abyssal Lord the bone takes the Mark's place, on the Mark's side: that is of use
      // on the wanted modifier's side; on the other the new modifier is one that was not asked for, whatever it is.
      if((a.side==="mark")!==!!s.am) return null;
      if(s.am){ const u=solverClone(s), x=s.am; u.am=""; if(x===D.side){ u.u=1; return [[1,u,"an Unrevealed Desecrated modifier in place of the Mark"]]; }
        u.jd[x]++; return [[1,u,"a desecrated "+x+" that was not asked for in place of the Mark"]]; }
      // Without the Mark: a slot open on that side.
      if(solverCount(M,s,D.side)>=craftLimits(solverCap(M,s),"rare")[D.side]) return null;
      const u=solverClone(s); u.u=1; return [[1,u,"an Unrevealed Desecrated modifier"]];
    }
    case "chaos": {
      if(s.r!=="rare") return null;
      return solverChain(solverWhittles(a)?solverLowest(M,s):solverRemove(M,s,sidesOf(a.removal)),u=>solverAdd(M,u,both,a.minLvl,"rare"));
    }
    case "essence_upgrade": case "essence_replace": {
      if(a.abyss){
        // Essence of the Abyss: one modifier goes at random, the Mark comes on either side, or on the omen's side when
        // the other one is full (the engine's rule). Not on an item with a desecrated modifier.
        if(s.r!=="rare" || s.am || solverCrafted(M,s)>=craftedCap(solverCap(M,s)) || solverDesecrated(M,s)) return null;
        const lim=craftLimits(solverCap(M,s),"rare"), full=x=>solverCount(M,s,x)>=lim[x];
        if(a.side==="any" && both.some(full)) return null;
        const goes=a.side!=="any" && full(a.side==="prefix"?"suffix":"prefix")?[a.side]:both, p=abyssMarks(C).p;
        return solverChain(solverRemove(M,s,sidesOf(a.side)),u=>goes.map(x=>{ const v=solverClone(u); v.am=x; return [goes.length>1?p[x]:1,v,"the Mark of the Abyssal Lord as a "+x]; }));
      }
      const i=M.T.findIndex(t=>t.id===a.targetId && solverRecipe(t,a));
      if(i<0 || s.t[i] || solverBlocked(M,s,i) || solverCrafted(M,s)>=craftedCap(solverCap(M,s))) return null;
      const t=M.T[i], lim=craftLimits(solverCap(M,s),"rare"), recipe=solverRecipe(t,a);
      const put=u=>{ if(solverCount(M,u,t.side)>=lim[t.side]) return null; const v=solverClone(u); v.r="rare"; v.t[i]=1; v.c[i]=1; if(recipe.output.fractured) v.f[i]=1; return [[1,v,"adds "+t.name]]; };
      if(a.kind==="essence_upgrade") return s.r==="magic"?put(s):null;
      if(s.r!=="rare") return null;
      if(a.random){
        // One of the modifiers it can remove, at random: on the omen's side, or anywhere without an omen. The new
        // modifier needs a slot on its own side afterwards; when that side is full the removal has to be named to
        // come from it (the engine's rule). A Liquid Emotion has no omen: its removal then comes from that side.
        const full=solverCount(M,s,t.side)>=lim[t.side]; if(full && a.side!==t.side && !a.emotion) return null;
        const pool=full && a.emotion?[t.side]:sidesOf(a.side); if(!pool.some(x=>solverRemovable(M,s,x)>0)) return null;
        return solverChain(solverRemove(M,s,pool),put);
      }
      // (The tested strategies' own step: only when exactly one modifier on the omen's side can be hit.)
      if(solverRemovable(M,s,a.side)!==1) return null;
      return solverChain(solverRemove(M,s,[a.side]),put);
    }
    case "socket": {
      // A rune in a new socket: each once, as many as the item has room for. The item's limits are wider from then on.
      // (One that the craft takes to be in every item fills a socket as well.)
      const bit=1<<SOLVER_RUNES.indexOf(a.rune), full=s.rn|M.runesFixed; if(full&bit || (full&1)+(full>>1)>=M.sockets) return null;
      const u=solverClone(s); u.rn|=bit; return [[1,u,AUGMENT_RUNES[a.rune]+" in a new socket"]];
    }
    case "fracture": {
      if(s.r!=="rare" || s.f.some(x=>x) || s.jf.prefix+s.jf.suffix>0) return null;
      const out=[]; let pool=0;
      M.T.forEach((t,i)=>{ if(s.t[i] && !t.des){ const u=solverClone(s); u.f[i]=1; out.push([1,u,"locks "+t.name]); pool++; } });
      // A locked modifier can never be removed. On one that has to go (a blocker, a modifier marked for removal, or
      // any other modifier when none may stay) that ends the craft. Where other modifiers may stay, a locked one
      // stays for good and keeps its slot. A crafted modifier is in the draw like any other; a crafted one that was
      // not asked for always has to go, so locking it ends the craft. (Desecrated modifiers are not in the draw.)
      let fatal=M.btypes.reduce((a,b,k)=>a+(b.flag==="d"?0:s.b[k]),0)+s.jc.prefix+s.jc.suffix+(s.am?1:0);
      for(const x of M.sides){
        if(!s.j[x]) continue;
        if(!M.leftovers){ fatal+=s.j[x]; continue; }
        const u=solverClone(s); u.j[x]--; u.jf[x]++; out.push([s.j[x],u,"locks another "+x+", which now stays for good"]); pool+=s.j[x];
      }
      if(fatal){ out.push([fatal,SOLVER_DEAD,"locks a modifier that has to go"]); pool+=fatal; }
      if(pool<4) return null;
      return solverSettled(M,s,out.map(([w,u,why])=>[w/pool,u,why]));
    }
  }
  return null;
}

// A bone that can give the wanted desecrated modifier: on its side, with the lich omen exactly when the modifier has
// a lord whose omen the item takes, of a grade the item's level and the modifier's level allow.
function solverBoneFits(M,a){
  const D=M.des, bone=CLIENT_FACTS.bones[a.bone], lvl=M.C.itemLvl;
  return !!D && !!bone && (a.side===D.side || a.side==="mark") && (a.lord||null)===D.lord
    && !(bone.maxItemLevel!=null && lvl>bone.maxItemLevel) && bone.minModLevel<=lvl && bone.minModLevel<=D.level && D.level<=lvl;
}
// The engine notes every tool it had to price by a guess, for the staged plan's own warning. The solver prices tools
// the staged plan may never touch, so whatever it does is kept out of that note.
function solverApart(work){
  const gaps=new Set(priceGaps), zero=new Set(priceZero);
  try{ return work(); } finally{ priceGaps=gaps; priceZero=zero; }
}

// ---------- solving ----------
// The positions that can come up, and every step that can be taken in each with where it leads. Prices play no
// part here, so one graph serves every price table.
function solverGraph(C,opts){ return solverApart(()=>solverGraphOf(solverContext(C,opts),opts||{})); }
// The craft as the search takes it: with the runes as steps where they are (runeContext). What the search needs of a
// rune to use it: a price for it and for the Artificer's Orb (or opts.guessed), and a league that has them.
function solverContext(C,opts){
  return solverApart(()=>runeContext(C,rune=>["orb:artificer","rune:"+AUGMENT_RUNES[rune]].every(k=>toolAvailable(k,C.league||"challenge") && (opts&&opts.guessed || priceSource(keyName(k).name)!=="guess"))));
}
// A step of an item as the graph keeps it: menu entry m leads to item to[k] with chance p[k]. why: every result in words,
// worked out only when somebody asks for it (say).
class SolverStep{
  constructor(m,to,p,say){ this.m=m; this.to=to; this.p=p; this.say=say; }
  get why(){ if(typeof this.say==="function") this.say=this.say(); return this.say; }
}
function solverGraphOf(C,opts){
  const league=C.league||"challenge", maxStates=opts.maxStates||SOLVER_MAX_POSITIONS, maxMarks=opts.maxMarks==null?SOLVER_MAX_MARKS:opts.maxMarks;
  // A tool with no price at all is left out: the engine would count it at a rough guess (2 ex for an omen that may
  // cost a thousand, nothing for an orb), and a plan cannot be ranked on that. opts.guessed: true keeps such tools
  // in; the plan then says that it is not reliable. leftOut names what was left out, so the user can enter a price.
  const priced=k=>k===NEW_BASE || k===SAME_ITEM || priceSource(keyName(k).name)!=="guess", leftOut=new Set(), whittles=[];
  const lifter=craftMenu(C).find(a=>a.kind==="mark" && a.grade==="upgrading");
  const M=solverModel(C,{lifts:maxMarks>0 && !!lifter && Object.keys(lifter.ledger).every(k=>opts.guessed || priced(k)),levels:opts.levels===true}); M.maxMarks=maxMarks;
  const offered=craftMenu(C).filter(a=>Object.keys(a.ledger).every(k=>toolAvailable(k,league))).filter(a=>{
    // Omen of Whittling is a step of a search with levels only; solverPlanOf makes one where the omen can pay.
    if(solverWhittles(a) && !M.lines){ const missing=Object.keys(a.ledger).filter(k=>!priced(k)); if(missing.length && !opts.guessed) missing.forEach(k=>leftOut.add(keyName(k).name)); else whittles.push(a); return false; }
    // Desecration is for a craft that is after a desecrated modifier and has a chance for the reveal: the bones that
    // can give that modifier, and the reveal. Omen of Light also serves a craft that starts with a desecrated
    // modifier to remove. For any other craft these steps are of no use, and are not named as left out.
    if(a.kind==="reveal" && !M.des) return false;
    if(a.kind==="desecrate" && !solverBoneFits(M,a)) return false;
    if(a.kind==="annul" && a.side==="des" && !M.des && !C.start.mods.some(m=>m.des)) return false;
    // A Forgemark of a grade this item's level does not take is no step, and is not named as left out.
    if(a.kind==="mark"){ const g=MARK_GRADES[a.grade]; if(g.maxItemLvl!=null && a.tool!==MARK_TOOLS.jewel.plain && M.ilvl>g.maxItemLvl || M.ilvl<g.minLvl) return false;
      if(a.grade==="upgrading" && !M.T.some(t=>!t.des && (targetUpgradable(C,t.flat) || targetLockable(C,t.flat)))) return false; }      // no wanted modifier it could be put on
    // Essence of the Abyss serves the bone that follows it: only in a craft that is after a desecrated modifier. Its Mark
    // adds to the items to work out, so a search that grows too large is made again without it (opts.abyss: false).
    if(a.abyss && !M.des) return false;
    if(a.abyss && opts.abyss===false) return false;
    const essence=a.kind==="essence_upgrade"||a.kind==="essence_replace", missing=Object.keys(a.ledger).filter(k=>!priced(k));
    if(missing.length && !opts.guessed){
      // Essences are listed only when they could give a target: the others are of no use to this craft anyway.
      if(!essence || a.abyss || M.T.some(t=>t.id===a.targetId)) missing.forEach(k=>leftOut.add(keyName(k).name));
      return false;
    }
    if(a.abyss) return true;
    // An essence or alloy is a step only where it gives a wanted modifier (any other has no result in any position).
    // On a Rare item the step is the game's own, with its random removal; the tested strategies' "only when exactly
    // one modifier can be hit" is the same step in the positions where it applies.
    if(essence && !M.T.some(t=>t.id===a.targetId && solverRecipe(t,a))) return false;
    return !(a.kind==="essence_replace" && !a.random);
  });
  // A Forgemark is one step per class of modifier it can replace (the rule functions' menu holds the grades only),
  // and the Reforge is a step only where a mark is.
  const marks=M.maxMarks>0 && offered.some(a=>a.kind==="mark"), classes=marks?solverMarkClasses(M):[];
  const menu=offered.filter(a=>a.kind!=="reforge"||marks).flatMap(a=>a.kind!=="mark"?[a]:classes.filter(c=>solverLifts(c)===(a.grade==="upgrading")).map(c=>Object.assign({},a,c)));
  // (marks: how many Forgemarks per item this search allows, or null when no mark is a step of it.)
  const marksPerItem=marks?M.maxMarks:offered.some(a=>a.kind==="mark")?0:null;
  // (abyss: whether Essence of the Abyss is a step of this search; false when it was left out for size.)
  const abyss=menu.some(a=>a.abyss)?true:opts.abyss===false?false:null;
  // opts.only (a search with levels): which steps are worth working out, by item (see solverWhittleBound).
  const index=new Map(), states=[], acts=[], worth=opts.only?opts.only(menu):null;
  const add=s=>{ const k=solverKey(s); let i=index.get(k); if(i==null){ i=states.length; index.set(k,i); states.push(s); acts.push(null); } return i; };
  const start=add(solverPosition(M,craftStart(C))), queue=[start]; let limited=false, visited=0, ordinary=1;
  const clock=opts.now||Date.now, until=opts.maxMs>0?clock()+opts.maxMs:Infinity;
  // Omen of Greater Exaltation. Its first modifier is drawn exactly like that of the same Exalted Orb without the
  // omen, so the step is made from that one (twin): same chances, each result with one more modifier owed. A position
  // that owes one modifier has a single step, and that step is the plain Exalted Orb step of the item underneath
  // (same side, same level), without its price; it is linked once the item underneath has been worked out.
  // Such positions are many (one per item, side and level) and cost next to nothing. The number of positions that is
  // reported, and held against the limit, is that of the items between steps: those that owe nothing.
  const twin=new Map(), rollAt=menu.findIndex(a=>a.kind==="roll"), owing=[], underOf=new Map();
  menu.forEach((a,m)=>{ if(a.kind==="exalt" && !a.two){ const m2=menu.findIndex(b=>b.kind==="exalt" && b.two && b.orb===a.orb && b.side===a.side); if(m2>=0) twin.set(m,m2); } });
  const fresh=u=>{ const had=index.size, j=add(u); if(index.size>had){ queue.push(j); if(u===SOLVER_DEAD || u.pend===0) ordinary++; } return j; };
  const build=(m,raw)=>{ const outs=solverMerge(raw), to=new Int32Array(outs.length), p=new Float64Array(outs.length), why=[];
    outs.forEach(([q,u,w],k)=>{ to[k]=fresh(u); p[k]=q; why.push(w); }); return new SolverStep(m,to,p,why); };
  // What an orb adds to a Rare item is worked out once per item, side and minimum level (item key -> "side level" -> step).
  // An Exalted Orb's step is just that; a Chaos Orb's is that after each of its removals, put together from the parts.
  const sidesOf=x=>x==="any"?M.sides:[x], added=new Map(), adds=(u,side,L)=>{ const k=solverKey(u); let of=added.get(k); if(!of) added.set(k,of={}); const at=side+L; if(of[at]===undefined){ const raw=solverAdd(M,u,sidesOf(side),L,"rare"); of[at]=raw?build(-1,raw):null; } return of[at]; };
  const words=(s,a,to)=>()=>{ const by=new Map(solverMerge(solverOutcomes(M,s,a)).map(([q,u,w])=>[index.get(solverKey(u)),w])); return Array.from(to,j=>by.get(j)); };
  const stepOf=(m,s)=>{
    const a=menu[m];
    if(s!==SOLVER_DEAD && s.r==="rare" && !s.pend && !s.u && !solverMarked(s) && (a.kind==="exalt" || a.kind==="chaos") && C.itemLvl>=a.minLvl){
      if(a.kind==="exalt"){ const e=adds(s,a.side,a.minLvl); return e&&new SolverStep(m,e.to,e.p,words(s,a,e.to)); }
      const less=solverWhittles(a)?solverLowest(M,s):solverRemove(M,s,sidesOf(a.removal)); if(!less) return null;
      const sum=new Map(); for(const [p,u] of less){ if(u===SOLVER_DEAD){ const j=fresh(u); sum.set(j,(sum.get(j)||0)+p); continue; } const e=adds(u,"any",a.minLvl); if(!e) return null; for(let k=0;k<e.to.length;k++) sum.set(e.to[k],(sum.get(e.to[k])||0)+p*e.p[k]); }
      const to=Int32Array.from(sum.keys()); return new SolverStep(m,to,Float64Array.from(sum.values()),words(s,a,to));
    }
    const raw=solverOutcomes(M,s,a); return raw&&build(m,raw);
  };
  for(;;){
    while(queue.length){
      const i=queue.pop(), s=states[i];
      if(s!==SOLVER_DEAD && solverDone(M,s)){ acts[i]=[]; continue; }
      if(s!==SOLVER_DEAD && s.pend===1 && rollAt>=0){ owing.push(i); continue; }
      const list=[], limits=s===SOLVER_DEAD?null:craftLimits(solverCap(M,s),"rare"), may=worth?worth(s):null;
      for(let m=0;m<menu.length;m++){
        const a=menu[m], m2=twin.get(m), both=m2!=null && (!may || may[m2]===1);
        if(a.kind==="exalt" && a.two) continue;                        // made from its twin, just below
        if(may && !may[m] && !both) continue;
        const act=stepOf(m,s); if(!act) continue; if(!may || may[m]) list.push(act);
        if(both && (a.side==="any"?["prefix","suffix"]:[a.side]).reduce((n,x)=>n+limits[x]-solverCount(M,s,x),0)>=2){
          const to=new Int32Array(act.to.length);
          for(let k=0;k<to.length;k++){
            const u=states[act.to[k]]; if(u===SOLVER_DEAD){ to[k]=act.to[k]; continue; }
            // The item in between shares its modifiers with the item underneath (a position is never changed once
            // it is made), and remembers which item that is.
            const z={r:u.r,pend:1,os:a.side,ol:a.minLvl,am:u.am,rn:u.rn,hp:u.hp,hs:u.hs,t:u.t,f:u.f,c:u.c,b:u.b,j:u.j,jc:u.jc,jd:u.jd,jf:u.jf,mk:u.mk,up:u.up};
            to[k]=fresh(z); underOf.set(to[k],act.to[k]);
          }
          list.push(new SolverStep(m2,to,act.p,()=>act.why));
        }
      }
      acts[i]=list;
      // Too many positions, or too long (opts.maxMs): nothing is claimed about such a craft.
      if(ordinary>maxStates){ limited="positions"; break; }
      if((++visited&127)===0 && clock()>=until){ limited="time"; break; }
    }
    if(limited || !owing.length) break;
    for(const i of owing.splice(0)){
      const s=states[i]; let j=underOf.get(i);
      if(j==null){ const u=solverClone(s); u.pend=0; u.os="any"; u.ol=0; j=index.get(solverKey(u)); }     // (the last modifier of an Orb of Alchemy)
      const under=j!=null && acts[j]?acts[j].find(x=>{ const a=menu[x.m]; return a.kind==="exalt" && !a.two && a.side===s.os && a.minLvl===s.ol; }):null;
      if(under) acts[i]=[new SolverStep(rollAt,under.to,under.p,()=>under.why)];
      else { const raw=solverOutcomes(M,s,menu[rollAt]); acts[i]=raw?[build(rollAt,raw)]:[]; }      // (no such plain step in this menu: worked out directly)
    }
  }
  for(let i=0;i<states.length;i++) if(!acts[i]) acts[i]=[];
  // Positions that only pass on: they owe a modifier, so their one step is forced and free.
  const through=new Uint8Array(states.length); states.forEach((u,i)=>{ if(u!==SOLVER_DEAD && u.pend>0) through[i]=1; });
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
  return {C,M,menu,states,index,acts,done,safe,first,start,limited,through,positions:ordinary,leftOut:[...leftOut].sort(),whittles,marksPerItem,abyss};
}
const SOLVER_MAX_POSITIONS=40000;
// Omen of Whittling, the search with levels (solverPlanOf). It is made when the omen could save one part in a hundred
// (WORTH). It has 1.6 to 4.6 times the items of the first search, mostly three to four times (ITEMS), and may have twice as
// many as that one is allowed (ROOM). Finding them takes about twice as long as the first search and the bound (TIMES), and
// there is no plan before they are all found: with less time, or without the room, the narrow search is made instead. It
// works out only the steps that are close to the best on their item, to within one part in a hundred of the craft's cost
// (NEAR), and takes about as long as the first search. With less than 0.3 seconds left nothing is begun.
const SOLVER_WHITTLE_WORTH=0.01, SOLVER_LEVEL_ITEMS=3, SOLVER_LEVEL_ROOM=2, SOLVER_LEVEL_TIMES=2, SOLVER_LEVEL_NEAR=0.01, SOLVER_LEVEL_MIN_MS=300;
// The expected cost from every position when each position keeps one given step: the exact solution of the linear
// equations V(i) = price(i) + sum of chance x V(result), with V = 0 on a finished item.
// The unknowns are eliminated one at a time, the one that ties the fewest others together first, so the work
// stays small although a craft has loops. Two stores are used for the rows:
//   while there are many unknowns and the rows are short: each row as sorted columns in typed arrays;
//   once at most SOLVER_FULL_MAX unknowns are left and the rows have filled up: one full matrix, in which the
//   elimination still skips every zero. (Most of the arithmetic happens there, and an indexed update of a full
//   matrix is several times quicker than merging two sorted rows.)
// Every row reads D(i) V(i) + sum of c(j) V(j) = rhs(i); all c(j) are negative or zero and stay so, and every D(i)
// stays positive, so nothing is lost to cancellation and no pivoting for size is needed (these are the equations
// of a chain that always ends).
// act(i) is the step of position i (null for a finished or unreachable one); returns V as a Float64Array.
// fullMax (optional) replaces SOLVER_FULL_MAX; the tests use it to make both stores do the same work.
// through (optional) marks positions that only pass on (they owe a modifier: one forced step). They are not
// unknowns: wherever a step leads to one, its results are put in its place, and its own cost is read off at the end.
const SOLVER_FULL_MAX=2000, SOLVER_FULL_FILL=0.02;
let solverScratch=null;                                             // the full matrix is kept between calls
function solverExactValues(N,act,cost,fullMax,through){
  if(through && through.some(x=>x)){
    // The same equations with every passing position replaced by its results (and its price, if it has one).
    const direct=new Array(N).fill(null), flatten=(i,depth)=>{
      if(direct[i]) return direct[i];
      const a=act(i); if(!a) return null;
      let passes=false; for(let k=0;k<a.to.length;k++) if(through[a.to[k]]){ passes=true; break; }
      if(!passes) return direct[i]={m:a.m,extra:cost[a.m],to:a.to,p:a.p};
      if(depth>8) throw new Error("solver: owed modifiers that never run out");       // cannot happen: each such step owes one fewer
      const sum=new Map(); let extra=cost[a.m];
      for(let k=0;k<a.to.length;k++){
        const j=a.to[k];
        if(through[j]){ const inner=flatten(j,depth+1); if(!inner){ sum.set(j,(sum.get(j)||0)+a.p[k]); continue; }
          extra+=a.p[k]*inner.extra; for(let q=0;q<inner.to.length;q++) sum.set(inner.to[q],(sum.get(inner.to[q])||0)+a.p[k]*inner.p[q]); }
        else sum.set(j,(sum.get(j)||0)+a.p[k]);
      }
      return direct[i]={m:a.m,extra,to:Int32Array.from(sum.keys()),p:Float64Array.from(sum.values())};
    };
    const flatCost=new Float64Array(N), view=i=>through[i]?null:(act(i)?flatten(i,0):null);
    for(let i=0;i<N;i++) if(!through[i] && act(i)) flatCost[i]=flatten(i,0).extra;
    // Each position gets a step entry of its own (m = i), so that its price can include what it passed through.
    const own=new Array(N).fill(null); for(let i=0;i<N;i++){ const d=view(i); if(d) own[i]={m:i,to:d.to,p:d.p}; }
    const V=solverExactValues(N,i=>own[i],flatCost,fullMax,null);
    const read=i=>{ const d=flatten(i,0); if(!d) return Infinity; let v=d.extra; for(let k=0;k<d.to.length;k++) v+=d.p[k]*V[d.to[k]]; return v; };
    for(let i=0;i<N;i++) if(through[i]) V[i]=act(i)?read(i):0;
    return V;
  }
  const V=new Float64Array(N), rhs=new Float64Array(N), ridx=new Array(N).fill(null), rval=new Array(N).fill(null), rlen=new Int32Array(N);
  const users=new Array(N).fill(null), todo=[], state=new Uint8Array(N);       // state: 0 no unknown, 1 unknown, 2 never reaches the end, 3 eliminated
  for(let i=0;i<N;i++){ const a=act(i); if(!a) continue;
    let self=0; for(let k=0;k<a.to.length;k++) if(a.to[k]===i) self+=a.p[k];
    if(self>=1-1e-12){ state[i]=2; V[i]=Infinity; } else { state[i]=1; todo.push(i); }      // a step that never leaves the position
  }
  const pair=[]; let filled=0;
  for(const i of todo){
    const a=act(i); let self=0, stuck=false; pair.length=0;
    for(let k=0;k<a.to.length;k++){ const j=a.to[k]; if(j===i) self+=a.p[k]; else if(state[j]===1) pair.push([j,a.p[k]]); else if(state[j]===2) stuck=true; }
    pair.sort((x,y)=>x[0]-y[0]);
    const d=1-self, n=pair.length, idx=new Int32Array(Math.max(4,n)), val=new Float64Array(Math.max(4,n)); let m=0;
    for(let k=0;k<n;k++){ if(m && idx[m-1]===pair[k][0]) val[m-1]-=pair[k][1]/d; else { idx[m]=pair[k][0]; val[m]=-pair[k][1]/d; m++; } }
    ridx[i]=idx; rval[i]=val; rlen[i]=m; rhs[i]=stuck?Infinity:cost[a.m]/d; filled+=m;       // (here D(i) = 1)
  }
  let left=todo.length; const order=[];
  const most=fullMax>0?fullMax:SOLVER_FULL_MAX, full=()=>left<=most && filled>=SOLVER_FULL_FILL*left*left;
  if(left && !full()){
    // Sorted rows. The next unknown to eliminate comes from a heap of (score, position); a score that has grown
    // since it was put in is put back with its present value.
    for(const i of todo) users[i]=new Set();
    for(const i of todo){ const idx=ridx[i]; for(let k=0;k<rlen[i];k++) users[idx[k]].add(i); }
    const hk=[], hi=[];
    const push=(key,id)=>{ let n=hk.length; hk.push(key); hi.push(id);
      while(n>0){ const up=(n-1)>>1; if(hk[up]<=key) break; hk[n]=hk[up]; hi[n]=hi[up]; n=up; } hk[n]=key; hi[n]=id; };
    const pop=()=>{ const key=hk[0], id=hi[0], lastK=hk.pop(), lastI=hi.pop(), size=hk.length;
      if(size){ let n=0; for(;;){ let c=2*n+1; if(c>=size) break; if(c+1<size && hk[c+1]<hk[c]) c++; if(hk[c]>=lastK) break; hk[n]=hk[c]; hi[n]=hi[c]; n=c; } hk[n]=lastK; hi[n]=lastI; }
      return [key,id]; };
    for(const i of todo) push(users[i].size*rlen[i],i);
    const wi=new Int32Array(N), wv=new Float64Array(N);
    while(left && !full()){
      const [key,i]=pop(); if(state[i]!==1) continue;
      const score=users[i].size*rlen[i];
      if(score>key){ push(score,i); continue; }
      // Eliminate i: V(i) = rhs(i) - sum c(j) V(j) goes into every row that mentions i.
      const bi=ridx[i], bv=rval[i], bn=rlen[i];
      state[i]=3; left--; order.push(i); filled-=bn;
      for(const r of users[i]){
        const ai=ridx[r], av=rval[r], an=rlen[r];
        // The coefficient of i in row r (binary search), then one merge of the two rows.
        let lo=0, hi2=an-1, at=-1; while(lo<=hi2){ const mid=(lo+hi2)>>1; if(ai[mid]<i) lo=mid+1; else if(ai[mid]>i) hi2=mid-1; else { at=mid; break; } }
        const f=av[at]; let x=0,y=0,n=0,diag=1;
        while(x<an || y<bn){
          if(x===at){ x++; continue; }
          if(y<bn && bi[y]===r){ diag-=f*bv[y]; y++; continue; }           // row r now mentions itself: fold it into its own coefficient
          const ja=x<an?ai[x]:0x7fffffff, jb=y<bn?bi[y]:0x7fffffff;
          if(ja<jb){ wi[n]=ja; wv[n++]=av[x++]; }
          else if(ja>jb){ wi[n]=jb; wv[n++]=-f*bv[y++]; users[jb].add(r); }
          else { wi[n]=ja; wv[n++]=av[x++]-f*bv[y++]; }
        }
        let b=rhs[r]-f*rhs[i];
        if(!(diag>1e-12)){ b=Infinity; diag=1; }
        if(diag!==1){ const inv=1/diag; for(let k=0;k<n;k++) wv[k]*=inv; b*=inv; }
        rhs[r]=b; filled+=n-an-1;
        if(n>ai.length){ const cap=Math.max(n,2*ai.length); ridx[r]=new Int32Array(cap); rval[r]=new Float64Array(cap); }
        ridx[r].set(wi.subarray(0,n)); rval[r].set(wv.subarray(0,n)); rlen[r]=n;
      }
      for(let k=0;k<bn;k++) users[bi[k]].delete(i);
      users[i]=null;
    }
  }
  if(left){
    // The full matrix of what is left. Rows and columns keep a count of their entries; the next unknown is the one
    // with the smallest product of the two.
    const ids=todo.filter(i=>state[i]===1), K=ids.length, where=new Int32Array(N).fill(-1); ids.forEach((i,k)=>{ where[i]=k; });
    if(!solverScratch || solverScratch.length<K*K) solverScratch=new Float64Array(K*K);
    const A=solverScratch; A.fill(0,0,K*K);
    const b=new Float64Array(K), x=new Float64Array(K), rows=new Int32Array(K), cols=new Int32Array(K), gone=new Uint8Array(K);
    const nz=new Int32Array(K), pv=new Float64Array(K), seq=new Int32Array(K);
    ids.forEach((i,r)=>{ A[r*K+r]=1; const idx=ridx[i], val=rval[i]; for(let k=0;k<rlen[i];k++){ const c=where[idx[k]]; A[r*K+c]=val[k]; rows[r]++; cols[c]++; } b[r]=rhs[i]; });
    for(let step=0;step<K;step++){
      let k=-1, best=Infinity; for(let r=0;r<K;r++){ if(gone[r]) continue; const sc=rows[r]*cols[r]; if(sc<best){ best=sc; k=r; if(sc===0) break; } }
      gone[k]=1; seq[step]=k;
      const kk=k*K, pivot=A[kk+k], dead=!(pivot>1e-13); let L=0;
      for(let c=0;c<K;c++){ if(gone[c]) continue; const v=A[kk+c]; if(v!==0){ nz[L]=c; pv[L]=v; L++; cols[c]--; } }
      if(dead) b[k]=Infinity;                                        // this position never reaches the end
      for(let r=0;r<K;r++){
        if(gone[r]) continue;
        const rk=r*K, q=A[rk+k]; if(q===0) continue;
        A[rk+k]=0; rows[r]--;
        if(dead){ b[r]=Infinity; continue; }
        const f=q/pivot;
        for(let n=0;n<L;n++){ const c=nz[n], at=rk+c, old=A[at]; if(old===0){ rows[r]++; cols[c]++; } A[at]=old-f*pv[n]; }
        b[r]-=f*b[k];
      }
    }
    for(let step=K-1;step>=0;step--){
      const k=seq[step], kk=k*K; let v=b[k];
      if(v!==Infinity) for(let c=0;c<K;c++){ if(c===k) continue; const q=A[kk+c]; if(q!==0) v-=q*x[c]; }
      x[k]=v===Infinity?Infinity:v/A[kk+k];
    }
    ids.forEach((i,k)=>{ V[i]=x[k]; });
  }
  for(let n=order.length-1;n>=0;n--){ const i=order[n], idx=ridx[i], val=rval[i]; let v=rhs[i]; for(let k=0;k<rlen[i];k++) v-=val[k]*V[idx[k]]; V[i]=v; }
  return V;
}
// A first plan that finishes for certain and already looks at the prices. Every position takes the step that gets
// it nearer to the finished item most cheaply, counting only the results that lead to a position already worked
// out and treating the others as "try again". Each step so chosen has a result with a lower estimate than its own,
// so the plan finishes for certain; it is too hopeful about bad results, which the solver then corrects.
function solverFirstPlan(G,live,usable,cost){
  const N=G.states.length, est=new Float64Array(N).fill(Infinity), choice=new Array(N).fill(null);
  for(let i=0;i<N;i++) if(G.done[i]) est[i]=0;
  // Positions near the finished item first, so that one pass gives every position an estimate.
  const near=new Int32Array(N).fill(-1); for(let i=0;i<N;i++) if(G.done[i]) near[i]=0;
  for(let grew=true;grew;){ grew=false;
    for(const i of live){ if(near[i]>=0) continue; let best=-1;
      for(const a of usable[i]) for(let k=0;k<a.to.length;k++){ const d=near[a.to[k]]; if(d>=0 && (best<0||d<best)) best=d; }
      if(best>=0){ near[i]=best+1; grew=true; } } }
  const order=live.slice().sort((x,y)=>near[x]-near[y]);
  for(let pass=0;pass<4;pass++){
    let changed=false;
    for(const i of order){
      let be=est[i], ba=null;
      for(const a of usable[i]){
        let p=0,sum=0; for(let k=0;k<a.to.length;k++){ const j=a.to[k]; if(j!==i && est[j]<Infinity){ p+=a.p[k]; sum+=a.p[k]*est[j]; } }
        if(!(p>0)) continue;
        const e=(cost[a.m]+sum)/p; if(e<be*(1-1e-9)){ be=e; ba=a; }
      }
      if(ba){ est[i]=be; choice[i]=ba; changed=true; }
    }
    if(!changed) break;
  }
  for(const i of live) if(!choice[i]) choice[i]=G.first[i];
  return choice;
}
// The cheapest expected cost among the plans that finish for certain, for one price of every step.
// Policy iteration: take a plan that is known to finish, work out its cost exactly, then let every position switch
// to the step that is cheapest given those costs (a few passes, each using the improvements of the one before);
// repeat until the exact costs offer no position a cheaper step.
// priceOf(ledgerKey) defaults to the craft's own prices.
function solverSolve(G,priceOf,opts){
  opts=opts||{}; priceOf=priceOf||G.C.p;
  const {states,acts,done,safe,menu}=G, N=states.length;
  const trueCost=solverApart(()=>menu.map(a=>Object.entries(a.ledger).reduce((sum,[k,q])=>sum+q*priceOf(k),0)));
  // A step that costs nothing could be repeated for ever at no cost, and then a plan that never ends would look
  // as good as one that does. Every step is given a price of at least a billionth of an Exalted Orb while solving.
  const floored=trueCost.some(c=>!(c>=SOLVER_MIN_STEP)), cost=floored?trueCost.map(c=>c>=SOLVER_MIN_STEP?c:SOLVER_MIN_STEP):trueCost;
  const live=[]; for(let i=0;i<N;i++) if(safe[i] && !done[i]) live.push(i);
  // Only steps that stay among the positions with a certain finish; of two that do exactly the same, the cheaper.
  const usable=new Array(N).fill(null);
  for(const i of live) usable[i]=solverPrune(acts[i].filter(a=>{ for(let k=0;k<a.to.length;k++) if(!safe[a.to[k]]) return false; return true; }),cost);
  // The plan to start from: that of an earlier solution of the same graph when one is given (opts.from; a small
  // change of prices then needs few rounds), else a first plan made from the prices.
  const from=opts.from&&opts.from.states===states?opts.from.choice:null;
  const choice=from?from.slice():solverFirstPlan(G,live,usable,cost);
  for(const i of live){ if(!choice[i]) choice[i]=G.first[i]; if(usable[i].indexOf(choice[i])<0) usable[i].push(choice[i]); }
  // The same steps once more in flat arrays, for the passes: per step its price, 1 / (1 - chance of no change) and
  // its results other than "no change".
  let steps=0, results=0; for(const i of live){ steps+=usable[i].length; for(const a of usable[i]) results+=a.to.length; }
  const uFrom=new Int32Array(N+1), uCost=new Float64Array(steps), uInv=new Float64Array(steps), uEdge=new Int32Array(steps+1), uAct=new Array(steps),
    eTo=new Int32Array(results), eP=new Float64Array(results), cu=new Int32Array(N).fill(-1);
  { let u=0,e=0, at=0;
    for(let i=0;i<N;i++){
      uFrom[i]=u; if(at>=live.length || live[at]!==i) continue; at++;
      for(const a of usable[i]){
        let self=0; uEdge[u]=e;
        for(let k=0;k<a.to.length;k++){ if(a.to[k]===i) self+=a.p[k]; else { eTo[e]=a.to[k]; eP[e]=a.p[k]; e++; } }
        uCost[u]=cost[a.m]; uInv[u]=self>=1-1e-12?0:1/(1-self); uAct[u]=a; if(a===choice[i]) cu[i]=u; u++;
      }
    }
    uFrom[N]=u; uEdge[u]=e; }
  let V=new Float64Array(N), rounds=0, converged=false;
  const clock=opts.now||Date.now, until=opts.maxMs>0?clock()+opts.maxMs:Infinity, passes=opts.passes==null?SOLVER_PASSES:opts.passes;
  // One pass over the positions, cheapest to finish first: each takes its cheapest step given the costs so far and
  // its own cost is lowered to match. Costs only ever go down, and never below those of the best plan.
  const pass=order=>{
    let switched=0;
    for(let n=0;n<order.length;n++){
      const i=order[n], now=cu[i]; let bu=now, sum=uCost[now];
      for(let e=uEdge[now],end=uEdge[now+1];e<end;e++) sum+=eP[e]*V[eTo[e]];
      let bv=sum*uInv[now];
      for(let u=uFrom[i],last=uFrom[i+1];u<last;u++){
        if(u===now || uInv[u]===0) continue;
        sum=uCost[u]; for(let e=uEdge[u],end=uEdge[u+1];e<end;e++) sum+=eP[e]*V[eTo[e]];
        const v=sum*uInv[u]; if(v<bv*(1-1e-9)-1e-12){ bv=v; bu=u; }
      }
      if(bu!==now){ cu[i]=bu; choice[i]=uAct[bu]; switched++; }
      if(bv<V[i]) V[i]=bv;
    }
    return switched;
  };
  const exact=()=>{ const v=solverExactValues(N,i=>choice[i],cost,0,G.through); for(let i=0;i<N;i++) if(!safe[i]) v[i]=Infinity; return v; };
  // Every round begins with a plan that finishes for certain and its exact cost, so the work can be cut short
  // (opts.maxRounds, opts.maxMs): the plan in hand is then valid, only not proven to be the cheapest.
  const trace=opts.trace?[]:null, order=Int32Array.from(live); let before=Infinity, stalled=0;
  for(;;){
    rounds++;
    const t0=trace?clock():0;
    V=exact();
    const t1=trace?clock():0;
    // A round that lowers the costs by less than the arithmetic can tell apart has found nothing: two such rounds
    // end the search (otherwise two plans of the same cost could be swapped for ever).
    let total=0; for(const i of live) total+=V[i];
    stalled=before-total>1e-9*total?0:stalled+1; before=Math.min(before,total);
    if(stalled>=2){ converged=true; break; }
    if(rounds>=(opts.maxRounds||200) || clock()>=until) break;
    order.sort((x,y)=>V[x]-V[y]); const value=V[G.start], kept=V.slice();
    const first=pass(order);
    if(!first){ converged=true; V=kept; break; }               // no position found a cheaper step: these exact costs are the answer
    let more=0; for(let n=1;n<passes;n++){ const sw=pass(order); more+=sw; if(!sw) break; }
    if(trace) trace.push({round:rounds,exactMs:t1-t0,passesMs:clock()-t1,value,switchedFirst:first,switchedLater:more});
  }
  // The cost reported is that of the plan at the real prices.
  if(floored){ V=solverExactValues(N,i=>choice[i],trueCost,0,G.through); for(let i=0;i<N;i++) if(!safe[i]) V[i]=Infinity; }
  return Object.assign({},G,{choice,V,cost:trueCost,certain:!!safe[G.start],expected:V[G.start],rounds,converged,trace});
}
const SOLVER_MIN_STEP=1e-9, SOLVER_PASSES=12;
function solveCraft(C,opts){ return solverSolve(solverGraph(C,opts),null,opts); }
// Drop a step that does exactly what a cheaper step does: it can never be part of a cheaper plan.
function solverPrune(list,cost){
  if(list.length<2) return list;
  const seen=new Map();
  for(const a of list){
    if(!a.sig) a.sig=[...a.to].map((j,k)=>j+":"+a.p[k].toFixed(12)).sort().join(",");
    const e=seen.get(a.sig); if(!e || cost[a.m]<cost[e.m]) seen.set(a.sig,a);
  }
  return [...seen.values()];
}

// ---------- Omen of Whittling: is it worth a search with levels? ----------
// The cost of the craft if a Chaos Orb with the omen always took the unwanted modifier where there is only one (the search
// uses it nowhere else, see solverLowest). The real step does so only when that one has a level below the wanted ones, so no
// plan of the search with levels costs less than this. It is worked out on the items the search has already (G, R: its graph
// and its solution), and only where the step's price is below what is left to pay.
// null when the time ran out in R or here: a plan that is not proven the cheapest says nothing about a lower limit.
function solverWhittleBound(G,R,opts){
  if(!R.converged) return null;
  const M=G.M, C=G.C, steps=G.whittles.map(a=>({a,price:Object.entries(a.ledger).reduce((n,[k,q])=>n+q*C.p(k),0)})), menu=G.menu.concat(steps.map(x=>x.a)), acts=G.acts.slice(); let better=false, known=true;
  G.states.forEach((s,i)=>{
    if(s===SOLVER_DEAD || G.done[i] || !G.safe[i] || s.r!=="rare" || s.pend || solverMarked(s)) return;
    const u=solverWithoutUnwanted(M,s); if(!u) return;
    steps.forEach((x,q)=>{
      if(!(x.price<R.V[i]) || C.itemLvl<x.a.minLvl) return;
      const outs=solverAdd(M,u[0],M.sides,x.a.minLvl,"rare"), to=[], p=[]; let sum=x.price; if(!outs) return;
      for(const [w,v] of outs){ const j=G.index.get(solverKey(v)); if(j==null){ known=false; return; } to.push(j); p.push(w); sum+=w*R.V[j]; }
      if(acts[i]===G.acts[i]) acts[i]=acts[i].slice();
      acts[i].push({m:G.menu.length+q,to:Int32Array.from(to),p:Float64Array.from(p),why:to.map(()=>"")}); if(sum<R.V[i]*(1-1e-9)) better=true;
    });
  });
  // (Every result is one the plain Chaos Orb can have too, so all of them are among the items. Better nowhere: then the plan
  // in hand is the best with the omen too.)
  if(!known) return null;
  if(!better) return {least:R.expected};
  const S=solverSolve(Object.assign({},G,{menu,acts}),null,Object.assign({},opts,{from:R})); if(!S.converged) return null;
  // For the narrow search with levels: the steps that are among the best on the item in either solution. (own: the menu of
  // that search. It is the one of G with the omen's steps in between.) The best plan with levels can need others: on 240
  // random crafts the narrow search's plan was 1.8 per cent dearer on average, and once 59. So it is only for crafts for
  // which the whole one is too large, and its plan is not called the cheapest.
  const near=SOLVER_LEVEL_NEAR*S.expected, at=new Array(G.states.length);
  return {least:S.expected,only:own=>{
    let k=0, q=0; const from=own.map(a=>solverWhittles(a)?G.menu.length+q++:k++); if(k!==G.menu.length || q!==steps.length) return ()=>null;
    return s=>{
      let i; if(s===SOLVER_DEAD) i=G.index.get("dead"); else { if(s.pend) return null; const u=solverClone(s); u.hp=u.hs=0; i=G.index.get(solverKey(u)); }
      if(i==null || !G.safe[i]) return null;
      if(!at[i]){
        const good=new Uint8Array(menu.length);
        for(const a of acts[i]){ let least=S.cost[a.m], most=least; for(let e=0;e<a.to.length;e++){ least+=a.p[e]*S.V[a.to[e]]; most+=a.p[e]*R.V[a.to[e]]; } if(least-S.V[i]<=near || most-R.V[i]<=near) good[a.m]=1; }
        at[i]=Uint8Array.from(from,m=>good[m]);
      }
      return at[i];
    };
  }};
}
// ---------- using the solution ----------
// The step the solution takes on a real item: an action for the trial loop, or a terminal answer.
function solverNextAction(C,policy,st){
  const R=policy.solver, s=solverPosition(R.M,st), i=R.index.get(solverKey(s));
  if(s!==SOLVER_DEAD && solverDone(R.M,s)) return {stageId:"solver",kind:"terminal",status:"completed",reason:"targets_satisfied"};
  if(i==null || !R.choice[i]) return {stageId:"solver",kind:"terminal",status:"failed",reason:i==null?"position_not_in_plan":"no_certain_plan_from_here"};
  const a=R.menu[R.choice[i].m];
  if(a.kind==="mark"){ const m=solverMarkTarget(R.M,st,a.cls); return m?Object.assign({stageId:"solver"},a,{modId:m.id}):{stageId:"solver",kind:"terminal",status:"failed",reason:"position_not_in_plan"}; }
  return Object.assign({stageId:"solver"},a);
}
// The classes of modifier a Forgemark can replace in this craft, each with its name in a step: another ordinary
// modifier on either side, and each kind of modifier that is in a wanted one's way or marked for removal (not a
// crafted or desecrated one: the planner does not mark those). An Upgrading Forgemark has classes of its own: a wanted
// modifier that is one tier too low (cls.up), and one that is good enough (cls.lock).
function solverMarkClasses(M){
  const out=M.sides.map(x=>({cls:{j:x},what:"another "+x}));
  M.btypes.forEach((b,k)=>{
    if(b.flag==="c" || b.flag==="d") return;
    const low=M.T.findIndex(t=>t.lowType===k), next=M.T.findIndex(t=>t.nextType===k);
    out.push({cls:{b:k},what:b.name||(next>=0?"a tier of "+M.T[next].name+" that is one too low":low>=0?"a tier of "+M.T[low].name+" that is too low, or another modifier in its way":"a modifier that blocks "+b.mask.map(i=>M.T[i].name).join(" and "))});
  });
  M.T.forEach((t,i)=>{ if(t.nextType!=null) out.push({cls:{up:i},what:"the tier just below "+t.name}); if(t.lockable) out.push({cls:{lock:i},what:t.name}); });
  return out;
}
// The modifier of a real item that a mark of this class replaces: the first ordinary one of that class.
function solverMarkTarget(M,st,cls){
  if(solverLifts({cls})){ const t=M.T[cls.up!=null?cls.up:cls.lock];
    return st.mods.find(m=>m.id===t.id && m.type===t.side && (cls.up!=null?m.ti===t.tier+1:m.ti<=t.tier) && !m.mark && !m.fractured && !m.crafted && !m.des)||null; }
  return st.mods.find(m=>{
    if(m.mark||m.unrevealed||m.unknown||m.fractured||m.crafted||m.des||M.T.some(t=>simSatisfies(m,t.flat))) return false;
    const named=M.mustGo.get(m.id), mask=solverMask(M,m);
    if(named!=null) return cls.b===named;
    if(!mask) return cls.j===m.type;
    return cls.b!=null && cls.b===solverBlockerKind(M,m,mask);
  })||null;
}
function solverPolicy(C,R,label){
  return {version:1,solver:R,stages:[],scope:"full",S:{label:label||"solver"},targets:[],all:[],desKeepers:[],desTargets:[],tools:[],unavailableTools:[],goalError:null,warnings:[]};
}

// ---------- a plan, as plain data ----------
// A position in words: "Rare: +80–99 to maximum Life on; +31–35% to Fire Resistance missing; 2 other suffixes".
function solverDescribe(M,s){
  if(s===SOLVER_DEAD) return "an item that cannot be finished";
  const rarity=s.r[0].toUpperCase()+s.r.slice(1), parts=[];
  M.T.forEach((t,i)=>{ parts.push(t.name+(s.t[i]?" on"+(s.f[i]?" (fractured)":"")+(s.c[i]?" (crafted)":""):s.up>>i&1?" under an Upgrading Forgemark":solverBlocked(M,s,i)?" blocked":" missing")); });
  M.btypes.forEach((b,k)=>{ if(s.b[k]) parts.push(b.name?`${b.name} still to remove`:`${s.b[k]} modifier${s.b[k]>1?"s":""} that block${s.b[k]>1?"":"s"} ${b.mask.map(i=>M.T[i].name).join(" and ")}`); });
  for(const x of M.sides){ const n=s.j[x]+s.jc[x]+s.jd[x]; if(n) parts.push(`${n} other ${x}${n>1?"es":""}`+(s.jc[x]?" (one crafted)":"")+(s.jd[x]?" (one desecrated)":""));
    if(s.jf[x]) parts.push(`${s.jf[x]} fractured other ${x}${s.jf[x]>1?"es":""} that stay${s.jf[x]>1?"":"s"}`); }
  if(s.u) parts.push("an Unrevealed Desecrated modifier");
  if(s.am) parts.push(`the Mark of the Abyssal Lord (a ${s.am})`);
  if(s.rn) parts.push(solverRunes(s).map(r=>AUGMENT_RUNES[r]).join(" and ")+" in a socket");
  if((s.hp || s.hs) && M.lines.length){
    const on=x=>solverUnwanted(M,s).filter(k=>solverSideOf(M,k)===x).length, single=on("prefix")+on("suffix")===1;
    for(const [x,c] of [["prefix",s.hp],["suffix",s.hs]]) if(c){ const {from,below}=solverLevelRange(M,c,on(x));
      parts.push(`the ${on(x)>1?"highest ":""}unwanted ${single?"modifier":x} has `+(below==null?`level ${from} or higher`:from==null?`a level below ${below}`:`a level from ${from} to ${below-1}`)); }
  }
  for(const x of M.sides){ const n=solverMarks(s,x); if(n) parts.push(`${n} Forgemark${n>1?"s":""} in place of ${x}es`); }
  if(s.pend) parts.push(`${s.pend} more modifier${s.pend>1?"s":""} of the last orb to come`);
  return rarity+": "+(parts.length?parts.join("; "):"no modifiers");
}
// The modifier levels of a class (see solverLines): from and below, null where there is no such end. With several (n) on a
// side: the level of the highest of them.
const solverLevelRange=(M,c,n)=>n>1 && c>1?{from:M.lines[0],below:null}:{from:c>1?M.lines[c-2]:null,below:c<=M.lines.length?M.lines[c-1]:null};
// The same position as data, for a page that wants to draw it: which wanted modifiers are on the item, missing or
// blocked, and how many other modifiers sit on each side.
function solverPositionData(M,s){
  if(s===SOLVER_DEAD) return {dead:true};
  // (A wanted modifier under an Upgrading Forgemark counts as blocked: its place is taken, it is not on the item yet.)
  const names=test=>M.T.filter((t,i)=>test(i)).map(t=>t.name), others={}, blocked=i=>!s.t[i] && (solverBlocked(M,s,i) || !!(s.up>>i&1));
  for(const x of M.sides) others[x]={plain:s.j[x],crafted:s.jc[x],desecrated:s.jd[x],fractured:s.jf[x]};
  return {rarity:s.r,on:names(i=>s.t[i]===1),missing:names(i=>!s.t[i] && !blocked(i)),blocked:names(blocked),
    fractured:names(i=>s.f[i]===1),crafted:names(i=>s.c[i]===1),
    blockers:M.btypes.map((b,k)=>({side:b.side,blocks:b.mask.map(i=>M.T[i].name),count:s.b[k],hasToGo:!!b.go})).filter(b=>b.count>0 && b.blocks.length>0),
    toRemove:M.btypes.filter((b,k)=>b.name && s.b[k]>0).map(b=>b.name),
    others,pending:s.pend,unrevealed:!!s.u,
    // The Mark of the Abyssal Lord: the side it is on (present only when it is on the item).
    ...(s.am?{abyssalMark:s.am}:{}),
    // The runes in its sockets (present only in a craft whose runes are steps, when there is one).
    ...(s.rn?{runes:solverRunes(s).map(r=>AUGMENT_RUNES[r])}:{}),
    // The modifier level of the only unwanted modifier: {from, below}. With several: that of the highest one on each side,
    // {prefix: {from, below}, suffix: {from, below}} (both present only in a plan whose search followed levels).
    ...(!s.hp && !s.hs || !M.lines.length?{}:solverUnwanted(M,s).length===1?{unwantedLevel:solverLevelRange(M,s.hp||s.hs,1)}
      :{unwantedLevels:Object.assign({},...[["prefix",s.hp],["suffix",s.hs]].filter(([x,c])=>c).map(([x,c])=>({[x]:solverLevelRange(M,c,solverUnwanted(M,s).filter(k=>solverSideOf(M,k)===x).length)})))}),
    // Forgemarks on the item, by side and grade (present only when there is one).
    ...(solverMarked(s)?{marks:{prefix:Object.fromEntries(SOLVER_GRADES.map((g,i)=>[g,s.mk.prefix[i]])),suffix:Object.fromEntries(SOLVER_GRADES.map((g,i)=>[g,s.mk.suffix[i]])),...(s.up?{upgrading:M.T.filter((t,i)=>s.up>>i&1).map(t=>t.name)}:{})}}:{})};
}
// What a ledger key stands for, by in-game name; the two items the planner buys to start over are named in words.
function solverToolName(k){ return k===NEW_BASE?"a fresh base":k===SAME_ITEM?"another item like the starting one":keyName(k).name; }
// What a step uses up. A further modifier that an orb owes uses up nothing.
function solverTools(a){ return Object.keys(a.ledger).map(solverToolName); }
// The step in words: "Greater Chaos Orb with Omen of Dextral Erasure".
function solverStepText(a){
  if(a.kind==="roll") return "the next modifier the orb still owes";
  if(a.kind==="reveal") return "reveal at the Well of Souls"+(a.echoes?" with Omen of Abyssal Echoes":"");
  if(a.kind==="restart") return "start over on a fresh base";
  if(a.kind==="rebuy") return "start over on another item like the starting one";
  if(a.kind==="reforge") return "reforge at the Reforging Bench";
  if(a.kind==="socket") return AUGMENT_RUNES[a.rune]+" in a new socket (Artificer's Orb)";
  if(a.kind==="mark") return solverTools(a).join(" + ")+" on "+(a.what||"a modifier of your choice");
  const names=solverTools(a), omens=names.filter(n=>/^Omen /.test(n)), rest=names.filter(n=>!/^Omen /.test(n));
  return rest.join(" + ")+(a.kind==="desecrate" && a.side==="mark"?" on the Mark of the Abyssal Lord":"")+(omens.length?" with "+omens.join(" and "):"");
}
// What was added between two positions, in words: "hits +# to maximum Life; another suffix".
function solverAddedText(M,s,u){
  const parts=[];
  M.T.forEach((t,i)=>{ if(u.t[i] && !s.t[i]) parts.push("hits "+t.name); });
  M.btypes.forEach((b,k)=>{ const n=u.b[k]-s.b[k]; if(n>0) parts.push(b.name?"brings back "+b.name+", which was marked for removal"
    :`${n>1?n+" modifiers":"a modifier"} that block${n>1?"":"s"} ${b.mask.map(i=>M.T[i].name).join(" and ")}`); });
  for(const x of M.sides){ const n=u.j[x]-s.j[x]; if(n>0) parts.push(n>1?`${n} other ${x}es`:"another "+x); }
  return parts.join("; ")||"no change";
}
// Where a step of the plan leads once every modifier it owes has been added. An Exalted Orb with Omen of Greater
// Exaltation adds two modifiers and an Orb of Alchemy four; the solver works with the items in between (they owe
// one or more modifiers and have a single, forced step), a person never sees them. Returns [chance, position, text].
function solverResults(R,i,a){
  const direct=[]; let passes=false;
  // (The forced step of an item in between: the plan's own, or the only one the search knows for it.)
  const forced=j=>R.through && R.through[j]?(R.choice && R.choice[j])||R.acts[j][0]||null:null;
  for(let k=0;k<a.to.length;k++){ direct.push([a.p[k],a.to[k],a.why[k]]); if(forced(a.to[k])) passes=true; }
  if(!passes) return direct;
  let cur=new Map(direct.map(([p,j])=>[j,p]));
  for(let depth=0;depth<8;depth++){
    const next=new Map(); let more=false;
    for(const [j,p] of cur){
      const b=forced(j);
      if(!b){ next.set(j,(next.get(j)||0)+p); continue; }
      more=true; for(let k=0;k<b.to.length;k++) next.set(b.to[k],(next.get(b.to[k])||0)+p*b.p[k]);
    }
    cur=next; if(!more) break;
  }
  // An Orb of Alchemy clears the item first; every other step adds to the item it is used on.
  const before=R.menu[a.m].kind==="alch"?solverFresh(R.M):R.states[i];
  return [...cur].map(([j,p])=>[p,j,R.states[j]===SOLVER_DEAD||before===SOLVER_DEAD?"an item that can no longer be finished":solverAddedText(R.M,before,R.states[j])]);
}
// ---------- which items a craft passes through ----------
// The plan as a chain over the items it can reach from the start: for each, where its step leads and how likely.
// (Item 0 is the start. A finished item, and one the plan has no step for, lead nowhere.)
function solverPlanChain(R){
  const ids=[R.start], at=new Map([[R.start,0]]), succ=[], results=[];
  for(let n=0;n<ids.length;n++){
    const i=ids[n], a=R.choice[i];
    if(R.done[i] || !a){ succ.push([]); results.push(null); continue; }
    const list=solverResults(R,i,a), merged=new Map();
    for(const [p,j] of list){ if(!at.has(j)){ at.set(j,ids.length); ids.push(j); } const v=at.get(j); merged.set(v,(merged.get(v)||0)+p); }
    succ.push([...merged]); results.push(list);
  }
  return {ids,at,succ,results};
}
// A craft is a run of attempts: each begins at the start and ends when the item is finished or the plan is back at
// the start (it started over, or bought the starting item again). Within one attempt the items fall into groups
// that can come back to each other; the groups are given here so that each comes after every group it can lead to.
function solverLoops(succ){
  const n=succ.length, num=new Int32Array(n).fill(-1), low=new Int32Array(n), on=new Uint8Array(n), stack=[], out=[]; let counter=0;
  for(let root=0;root<n;root++){
    if(num[root]>=0) continue;
    const work=[[root,0]]; num[root]=low[root]=counter++; stack.push(root); on[root]=1;
    while(work.length){
      const top=work[work.length-1], v=top[0], list=succ[v];
      if(top[1]<list.length){
        const w=list[top[1]++][0]; if(w===0 || w===v) continue;           // back at the start: the attempt is over
        if(num[w]<0){ num[w]=low[w]=counter++; stack.push(w); on[w]=1; work.push([w,0]); }
        else if(on[w] && num[w]<low[v]) low[v]=num[w];
      } else {
        work.pop(); if(work.length){ const u=work[work.length-1][0]; if(low[v]<low[u]) low[u]=low[v]; }
        if(low[v]===num[v]){ const group=[]; let w; do{ w=stack.pop(); on[w]=0; group.push(w); }while(w!==v); out.push(group); }
      }
    }
  }
  return out;
}
// For a group of items that lead back to each other within an attempt: how often an attempt that is at item w is
// at item v before it leaves the group, for every pair (the inverse of "one minus the chances of going from one to
// the other", worked out by elimination). For a single item that is 1 / (1 - the chance of staying on it).
// A group too large to work out that way (more than 400 items) is given as null and handled by repeated passes.
function solverLoopVisits(chain,group,local){
  const m=group.length;
  // (A step on the start that leaves the item as it is: the attempt is over and the next one begins, like any other
  // way back to the start. So the start never "stays".)
  if(m===1){ let self=0; if(group[0]!==0) for(const [j,p] of chain.succ[group[0]]) if(j===group[0]) self+=p; return Float64Array.of(self>=1-1e-15?1:1/(1-self)); }
  if(m>400) return null;
  const A=new Float64Array(m*m), B=new Float64Array(m*m), inGroup=new Set(group);
  for(let x=0;x<m;x++){ A[x*m+x]=1; B[x*m+x]=1; for(const [j,p] of chain.succ[group[x]]) if(inGroup.has(j)) A[x*m+local[j]]-=p; }
  for(let c=0;c<m;c++){
    let pivot=c; for(let r=c+1;r<m;r++) if(Math.abs(A[r*m+c])>Math.abs(A[pivot*m+c])) pivot=r;
    if(pivot!==c) for(let k=0;k<m;k++){ let t=A[c*m+k]; A[c*m+k]=A[pivot*m+k]; A[pivot*m+k]=t; t=B[c*m+k]; B[c*m+k]=B[pivot*m+k]; B[pivot*m+k]=t; }
    const d=A[c*m+c]; if(Math.abs(d)<1e-300) return null;
    for(let k=0;k<m;k++){ A[c*m+k]/=d; B[c*m+k]/=d; }
    for(let r=0;r<m;r++){ const f=A[r*m+c]; if(r===c || f===0) continue; for(let k=0;k<m;k++){ A[r*m+k]-=f*A[c*m+k]; B[r*m+k]-=f*B[c*m+k]; } }
  }
  return B;
}
// The same for a group too large for elimination: passes over the equations y(v) (1 - self(v)) = given(v) + the sum of
// p y(u) over the [u, p] that links(v) lists, until no value moves by more than enough. order: the group in the order in
// which a craft comes to its items (or the other way round), so that one pass carries a value a long way. (Thousands of
// passes can be needed; no global name in the loop, because looking one up is slow where the engine runs in a context.)
function solverGroupPasses(order,given,links,self,enough){
  const m=order.length, at=new Map(order.map((v,x)=>[v,x])), from=new Int32Array(m+1), link=[], part=[];
  order.forEach((v,x)=>{ for(const [u,p] of links(v)){ link.push(at.get(u)); part.push(p); } from[x+1]=link.length; });
  const U=Int32Array.from(link), P=Float64Array.from(part), start=Float64Array.from(order,given), scale=Float64Array.from(order,v=>1/(1-Math.min(self[v],1-1e-15))), y=new Float64Array(m);
  for(let pass=0;pass<20000;pass++){
    let change=0;
    for(let x=0;x<m;x++){ let sum=start[x]; for(let e=from[x],end=from[x+1];e<end;e++) sum+=P[e]*y[U[e]]; sum*=scale[x]; let d=sum-y[x]; if(d<0) d=-d; if(d>change) change=d; y[x]=sum; }
    if(change<enough) break;
  }
  return y;
}
// How a craft that follows the plan passes through the items, restarts included.
//   chance[v]  the chance that the craft comes to item v at least once before it is finished
//   visits[v]  how often a finished craft has been at item v, on average
//   counts     for every tool of the plan, how many of it a finished craft has used, on average
// A craft is a run of attempts, each from the start until the item is finished or the plan is back at the start.
// With a the chance that one attempt comes to the item, g the chance that an attempt which is at the item finishes
// before it is back at the start, and q the chance that an attempt finishes, the craft comes to the item with
// chance a / (q + a (1 - g)). a is the number of times an attempt is at the item, divided by the number of times an
// attempt that is at it is at it. All of it is exact (elimination within each group of items that lead back to
// each other); only in a group of more than 400 such items, which a search with levels can have, a is taken a
// little too high.
function solverPassing(R){
  const chain=solverPlanChain(R), loops=solverLoops(chain.succ), n=chain.succ.length;
  const groupOf=new Int32Array(n), local=new Int32Array(n); loops.forEach((group,k)=>group.forEach((v,x)=>{ groupOf[v]=k; local[v]=x; }));
  const inside=loops.map(group=>solverLoopVisits(chain,group,local));
  const self=Float64Array.from(chain.succ,(list,v)=>{ let sum=0; if(v!==0) for(const [j,p] of list) if(j===v) sum+=p; return sum; });
  const toGo=v=>R.V[chain.ids[v]];
  const into=chain.succ.map(()=>[]); chain.succ.forEach((list,u)=>list.forEach(([v,p])=>{ if(v!==0 && v!==u) into[v].push([u,p]); }));
  // How often one attempt is at each item: groups in the order an attempt meets them.
  const perAttempt=new Float64Array(n);
  for(let k=loops.length-1;k>=0;k--){
    const group=loops[k], m=group.length, B=inside[k];
    const entering=group.map(v=>{ let sum=v===0?1:0; for(const [u,p] of into[v]) if(groupOf[u]!==k) sum+=p*perAttempt[u]; return sum; });
    if(B) for(let x=0;x<m;x++){ let sum=0; for(let w=0;w<m;w++) sum+=entering[w]*B[w*m+x]; perAttempt[group[x]]=sum; }
    else { const order=group.slice().sort((a,b)=>toGo(b)-toGo(a) || a-b), y=solverGroupPasses(order,v=>entering[local[v]],v=>into[v].filter(([u])=>groupOf[u]===k),self,1e-13); order.forEach((v,x)=>{ perAttempt[v]=y[x]; }); }
  }
  // The chance that an attempt which is at an item finishes before it is back at the start: groups from the end.
  const finishes=new Float64Array(n);
  for(let k=0;k<loops.length;k++){
    const group=loops[k], m=group.length, B=inside[k];
    if(m===1 && !chain.results[group[0]]){ finishes[group[0]]=R.done[chain.ids[group[0]]]?1:0; continue; }
    const leaving=group.map(v=>{ let sum=0; for(const [j,p] of chain.succ[v]) if(j!==0 && groupOf[j]!==k) sum+=p*finishes[j]; return sum; });
    if(B) for(let x=0;x<m;x++){ let sum=0; for(let w=0;w<m;w++) sum+=B[x*m+w]*leaving[w]; finishes[group[x]]=sum; }
    else { const order=group.slice().sort((a,b)=>toGo(a)-toGo(b) || a-b), y=solverGroupPasses(order,v=>leaving[local[v]],v=>chain.succ[v].filter(([j])=>j!==v && j!==0 && groupOf[j]===k),self,1e-15); order.forEach((v,x)=>{ finishes[v]=y[x]; }); }
  }
  const q=finishes[0], chance=new Float64Array(n), visits=new Float64Array(n);
  for(let v=0;v<n;v++){
    const k=groupOf[v], m=loops[k].length, B=inside[k], own=B?B[local[v]*m+local[v]]:1/(1-Math.min(self[v],1-1e-15));
    const a=Math.min(1,perAttempt[v]/own);
    chance[v]=v===0?1:a>0?Math.min(1,a/(q+a*(1-finishes[v]))):0;
    visits[v]=q>0?perAttempt[v]/q:0;
  }
  const counts={};
  chain.ids.forEach((i,v)=>{ if(!chain.results[v]) return; const ledger=R.menu[R.choice[i].m].ledger; for(const key in ledger){ const name=solverToolName(key); counts[name]=(counts[name]||0)+ledger[key]*visits[v]; } });
  return {chain,chance,visits,counts,finishes:q};
}
// The items the plan lists, each with its step and where every result leads (after every modifier the step adds,
// see solverResults). chance is the chance that a craft passes through the item before it is finished, counting
// every time it starts over: an item on the way to the goal scores high however many bases the craft uses up,
// and rare side paths stay out.
//   opts.minChance  an item is listed when that chance is at least this (default 1 in 100)
//   opts.max        and at most this many of them (default 24), chosen as said below; what the three guarantees
//                   need comes on top
// Three things are then made sure of, whatever that leaves out: every tool that at least half of all finished crafts
// use is in a listed step; the likeliest finished item is listed with the whole line of items that leads to it from
// the start; and from every listed item there is a way to a finished item through listed items.
function solverBranches(R,opts,passing){
  opts=opts||{}; const minChance=opts.minChance==null?0.01:opts.minChance, max=opts.max||24;
  const P=passing||solverPassing(R), chain=P.chain, n=chain.succ.length, listed=new Set([0]);
  // Items that show the same wanted modifiers and take the same step read as one (a page shows them as one card):
  // "the +4 is on, the essence's modifier is missing: use the essence", whatever else is on the item. Such a kind
  // of item is ranked by the chance that a craft passes through any of them (taken as the sum of their chances, 1
  // at most), so that a step every craft takes is listed even where each single item it is taken on is rare. First
  // the likeliest item of every kind, kinds in that order; then the remaining items, likeliest first.
  const isDone=v=>!!R.done[chain.ids[v]];
  const kindOf=v=>{ const i=chain.ids[v], st=R.states[i], a=R.choice[i], step=isDone(v)?"done":a?solverStepText(R.menu[a.m]):"stuck";
    return st===SOLVER_DEAD?"dead|"+step:st.r+"|"+st.t.join("")+"|"+st.f.join("")+"|"+R.M.T.map((t,k)=>solverBlocked(R.M,st,k)?1:0).join("")+"|"+step; };
  const kinds=new Map(); for(let v=1;v<n;v++) if(P.chance[v]>=minChance){ const key=kindOf(v); if(!kinds.has(key)) kinds.set(key,[]); kinds.get(key).push(v); }
  const byChance=(x,y)=>P.chance[y]-P.chance[x] || x-y;
  const ranked=[...kinds.values()].map(members=>({members:members.sort(byChance),weight:Math.min(1,members.reduce((sum,v)=>sum+P.chance[v],0))}))
    .sort((x,y)=>y.weight-x.weight || byChance(x.members[0],y.members[0]));
  for(const kind of ranked){ if(listed.size>=max) break; listed.add(kind.members[0]); }
  for(const v of ranked.flatMap(kind=>kind.members.slice(1)).sort(byChance)){ if(listed.size>=max) break; listed.add(v); }
  let ending=-1; for(let v=0;v<n;v++) if(isDone(v) && (ending<0 || P.chance[v]>P.chance[ending])) ending=v;
  if(ending>=0) listed.add(ending);
  // Every tool of which a finished craft uses half a piece or more on average (so, every tool that at least half of
  // all finished crafts use): the likeliest item whose step uses it.
  const ledgerOf=v=>chain.results[v]?R.menu[R.choice[chain.ids[v]].m].ledger:{};
  for(const key of new Set(chain.ids.flatMap((i,v)=>Object.keys(ledgerOf(v))))){
    if(!(P.counts[solverToolName(key)]>=0.5) || [...listed].some(v=>key in ledgerOf(v))) continue;
    let best=-1; for(let v=0;v<n;v++) if(key in ledgerOf(v) && (best<0 || P.chance[v]>P.chance[best])) best=v;
    if(best>=0) listed.add(best);
  }
  // The likeliest line of results from the start to each item.
  const reach=new Float64Array(n), from=new Int32Array(n).fill(-1); reach[0]=1;
  for(let changed=true, pass=0; changed && pass<n; pass++){ changed=false;
    for(let u=0;u<n;u++) if(reach[u]>0) for(const [v,p] of chain.succ[u]) if(v!==u && reach[u]*p>reach[v]*(1+1e-12)){ reach[v]=reach[u]*p; from[v]=u; changed=true; } }
  // From every listed item to a finished one through listed items. A listed finished item comes with the whole line
  // from the start (how a craft that ends there goes; listed below), and the items on such a line have their way.
  // Every other listed item gets the shortest way to one of them (often: start over, and on from the start), or to
  // a finished item of its own.
  const settled=new Set(); for(const d of listed) if(isDone(d)) for(let u=d; u>=0 && !settled.has(u); u=from[u]) settled.add(u);
  const far=new Int32Array(n).fill(-1), next=new Int32Array(n).fill(-1), queue=[];
  for(let v=0;v<n;v++) if(settled.has(v) || isDone(v)){ far[v]=0; queue.push(v); }
  const before=chain.succ.map(()=>[]); chain.succ.forEach((list,u)=>list.forEach(([v,p])=>{ if(v!==u) before[v].push([u,p]); }));
  for(let k=0;k<queue.length;k++){ const v=queue[k]; for(const [u] of before[v]) if(far[u]<0){ far[u]=far[v]+1; queue.push(u); } }
  for(let u=0;u<n;u++) if(far[u]>0){ let best=0; for(const [v,p] of chain.succ[u]) if(v!==u && far[v]===far[u]-1 && p>best){ best=p; next[u]=v; } }
  for(const v of [...listed].sort((x,y)=>far[x]-far[y] || x-y)) for(let w=v; w>=0 && !settled.has(w); w=next[w]){ settled.add(w); listed.add(w); }
  // The whole line from the start to every listed finished item.
  for(const v of [...listed]) if(isDone(v)) for(let u=from[v]; u>0; u=from[u]) listed.add(u);
  // In the order a craft comes to them: from the start, each step's likeliest result first.
  const order=[0], seen=new Set([0]);
  // (An item that this walk through the listed items does not come to follows after them, likeliest first, with
  // whatever the walk comes to from it.)
  const walk=()=>{ for(let k=0;k<order.length;k++) for(const [w] of [...chain.succ[order[k]]].sort((x,y)=>y[1]-x[1] || x[0]-y[0])) if(listed.has(w) && !seen.has(w)){ seen.add(w); order.push(w); } };
  walk();
  for(const v of [...listed].sort((x,y)=>P.chance[y]-P.chance[x] || x-y)) if(!seen.has(v)){ seen.add(v); order.push(v); walk(); }
  // (The wanted modifiers that the plan marks while they are good enough: the Reforge then lifts them past the wanted tier.)
  const locks=new Set(solverPlanMenu(R).filter(a=>a.cls && a.cls.lock!=null).map(a=>a.cls.lock));
  return order.map(v=>{
    const i=chain.ids[v], a=R.choice[i], entry={id:i,item:solverDescribe(R.M,R.states[i]),position:solverPositionData(R.M,R.states[i]),chance:P.chance[v]};
    if(R.done[i]) return Object.assign(entry,{done:true,toGo:0});
    if(!a) return Object.assign(entry,{stuck:true,toGo:R.V[i]});
    const step=R.menu[a.m], results=chain.results[v].map(([p,j,what])=>({chance:p,what,to:j,done:!!R.done[j]})).sort((x,y)=>y.chance-x.chance);
    const open=solverUnconfirmed(R.M,R.states[i],step,locks);
    return Object.assign(entry,{step:solverStepText(step),kind:step.kind,tools:solverTools(step),ledger:Object.assign({},step.ledger),price:R.cost[a.m],toGo:R.V[i],results},open.length?{unconfirmed:open}:{});
  });
}
// What a step rests on that is not confirmed in game, as short codes (the plan's notes say each in a sentence):
//   forgemark       the side and the weights of a reforged modifier
//   essence_level   an essence on an item whose level is below that of the essence's modifier
//   upgrade_level   an Upgrading Forgemark that lifts a modifier to a tier above the item's level (or can: one that is
//                   good enough can be of the best tier the item's level allows)
//   abyss_mark      Essence of the Abyss, and the bone that replaces its Mark
//   two_runes       both runes in one item
//   emotion_side    a Liquid Emotion on a jewel with no slot left on the new modifier's side: that the removal comes
//                   from that side
//   whittle_level   Omen of Whittling on an item with a crafted or desecrated modifier that could go as well: that it
//                   counts with its own modifier level; or with a fractured one that may be the lowest: that it is
//                   passed over
function solverUnconfirmed(M,s,a,locks){
  const C=M.C, live=s!==SOLVER_DEAD, side=a.output&&a.output.type;
  // (The Reforge turns one mark after another: this step is about the first of those on the item.)
  const lifted=!live?-1:a.kind==="mark"&&solverLifts(a)?(a.cls.up!=null?a.cls.up:a.cls.lock):a.kind==="reforge"&&s.up?solverNextUpgrade(M,s):-1;
  const past=lifted>=0 && (M.T[lifted].flat.ilvl>C.itemLvl || (a.kind==="mark"?a.cls.lock!=null:!!locks && locks.has(lifted)));
  return [(a.kind==="mark"||a.kind==="reforge") && lifted<0?"forgemark":null,past?"upgrade_level":null,essenceAboveLevel(C,a)?"essence_level":null,solverOnMark(a)?"abyss_mark":null,live && a.kind==="socket" && (s.rn|M.runesFixed)?"two_runes":null,
    live && solverWhittles(a) && Object.values(solverWhittleRests(M,s)).some(Boolean)?"whittle_level":null,
    live && a.emotion && solverCount(M,s,side)>=craftLimits(solverCap(M,s),"rare")[side]?"emotion_side":null].filter(Boolean);
}
// The two things nobody confirms about Omen of Whittling, on this item: own: there is a wanted modifier that is crafted or
// desecrated and can be removed; locked: there is a fractured one that can have a lower level than the unwanted one, whose
// class reaches up to the next line.
const solverWhittleRests=(M,s)=>({own:M.T.some((t,i)=>s.t[i] && !s.f[i] && (s.c[i] || t.des)),locked:M.T.some((t,i)=>s.f[i] && !(t.level>=M.lines[Math.max(s.hp,s.hs)-1])) || s.jf.prefix+s.jf.suffix>0});
// The steps (entries of the menu) the plan can take from the positions it can reach.
function solverPlanMenu(R){
  const seen=new Set([R.start]), queue=[R.start], used=new Set();
  while(queue.length){ const i=queue.pop(), a=R.choice[i]; if(!a) continue;
    used.add(a.m);
    for(let k=0;k<a.to.length;k++) if(!seen.has(a.to[k])){ seen.add(a.to[k]); queue.push(a.to[k]); } }
  return [...used].sort((x,y)=>x-y).map(m=>R.menu[m]);
}
// Can the plan come to an item of this kind? (test: gets the position and the step the plan takes there, if any.)
function solverHolds(R,test){
  const seen=new Set([R.start]), queue=[R.start];
  while(queue.length){ const i=queue.pop(), a=R.choice[i]; if(test(R.states[i],a&&R.menu[a.m])) return true; if(a) for(const j of a.to) if(!seen.has(j)){ seen.add(j); queue.push(j); } }
  return false;
}
// Every ledger key the plan can spend from the positions it can reach.
function solverPlanKeys(R){
  const keys=new Set(); solverPlanMenu(R).forEach(a=>Object.keys(a.ledger).forEach(k=>keys.add(k)));
  return [...keys].sort();
}
// When the plan starts over on a fresh base: the items (among those it can reach) on which it does so, and what
// that assumes about the item given up.
function solverStartOver(C,R){
  const seen=new Set([R.start]), queue=[R.start]; let positions=0, unfinishable=0, again=0, againUnfinishable=0;
  while(queue.length){ const i=queue.pop(), a=R.choice[i]; if(!a) continue;
    if(R.menu[a.m].kind==="restart"){ positions++; if(R.states[i]===SOLVER_DEAD) unfinishable++; }
    if(R.menu[a.m].kind==="rebuy"){ again++; if(R.states[i]===SOLVER_DEAD) againUnfinishable++; }
    for(let k=0;k<a.to.length;k++) if(!seen.has(a.to[k])){ seen.add(a.to[k]); queue.push(a.to[k]); } }
  const parts=[];
  if(positions) parts.push(`The plan gives the item up for a fresh base (${costDisp(C.basePrice)}) on ${positions} of the items it can reach${unfinishable?", among them every item that can no longer be finished":""}; they are marked “start over” in the list.`);
  if(again) parts.push(`The plan gives the item up for another one like the starting item (${costDisp(C.startPrice)}) on ${again} of the items it can reach${againUnfinishable&&!unfinishable?", among them every item that can no longer be finished":""}. That assumes such an item is for sale at that price whenever one is needed; the first one is not part of the cost.`);
  if(parts.length) parts.push("An item that is given up is counted as worth nothing.");
  // positions: how often for a fresh base; boughtAgain: how often for another item like the starting one.
  return {positions,basePrice:C.basePrice,boughtAgain:again,startPrice:C.startPrice,note:parts.length?parts.join(" "):"The plan never starts over."};
}
const pctText=x=>(Math.round(x*1000)/10)+"%";
// What a plan says about the desecrated modifier of its craft: whether the bone is part of the plan (it is when the
// user gave a chance for the reveal), what one try costs and what clearing a miss costs, at the craft's prices.
// null when the craft wants no desecrated modifier that is still to be added or could have to be added again.
function solverDesecration(C){
  const wanted=craftDesWanted(C), toAdd=craftDesToAdd(C);
  if(!wanted || !(toAdd || C.desChance!=null)) return null;
  const cost=a=>Object.entries(a.ledger).reduce((sum,[k,q])=>sum+q*C.p(k),0), lord=wanted.faction&&desOmenFor(C.base,wanted).omen?wanted.faction:null, level=desWantedLevel(C,wanted);
  // The steps the craft's league has and that have a price (a plan with a chance may leave unpriced ones out too).
  const league=C.league||"challenge", usable=craftMenu(C).filter(a=>Object.keys(a.ledger).every(k=>toolAvailable(k,league) && priceSource(keyName(k).name)!=="guess"));
  // The bones that can give it, as the search uses them; the cheapest is the try.
  const bones=usable.filter(a=>{ const b=CLIENT_FACTS.bones[a.bone]; return a.kind==="desecrate" && a.side===wanted.type && (a.lord||null)===lord && b
    && !(b.maxItemLevel!=null && C.itemLvl>b.maxItemLevel) && b.minModLevel<=C.itemLvl && b.minModLevel<=level && level<=C.itemLvl; }).sort((x,y)=>cost(x)-cost(y));
  const light=usable.find(a=>a.kind==="annul"&&a.side==="des"), echoes=usable.find(a=>a.kind==="reveal"&&a.echoes);
  const tryStep=bones[0]||null, perTry=tryStep?cost(tryStep):null, undo=light?cost(light):null;
  const out={target:wanted.name,side:wanted.type,chance:C.desChance,inPlan:C.desChance!=null,
    perTry,tryWith:tryStep?solverStepText(tryStep):null,undo,undoWith:light?solverStepText(light):null,echoes:echoes?cost(echoes):null};
  const each=perTry==null?"No bone for this item has a price, so a try cannot be priced."
    :`Each try costs ${costDisp(perTry)} (${out.tryWith})`+(undo==null?"; clearing a reveal that does not offer it cannot be priced (Omen of Light or the Orb of Annulment has no price).":`; a reveal that does not offer it costs ${costDisp(undo)} more to clear (${out.undoWith}).`);
  out.note=out.inPlan
    ?`The desecrated modifier is part of this plan, at the chance you typed: ${pctText(C.desChance)} that one reveal offers it. That number is yours, not the game's. ${each}`
    :`The desecrated modifier (${wanted.name}) is not part of the cost above: what the Well of Souls offers is not published, so the planner has no chance for it. The plan ends with a ${wanted.type} slot left open for it. ${each}`
      +(perTry!=null&&undo!=null?` If one try in N succeeds, that is about N × ${costDisp(perTry)} + (N − 1) × ${costDisp(undo)}.`:"")+" Type the chance you expect and the planner works the bone into the order of steps.";
  return out;
}
// What the plan's numbers rest on, as plain sentences: the engine's own caveats for the tools the plan uses, and
// the solver's.
const FORGEMARK_NOTE="Forgemarks, not confirmed in game: that the new modifier comes on the side of the modifier that was marked, and that the usual weights decide which modifier it is. The plan takes both as given; treat its numbers for these steps as a best reading. It marks ordinary modifiers on Rare items only, does nothing but mark and reforge while a mark is on the item, and takes several marks to be turned one after another.";
// Said by a plan that uses an Upgrading Forgemark: what is the game's own text, and what only players report.
// (steps: the mark steps of the plan that use one.)
function upgradeNote(M,steps){
  const C=M.C, above=steps.filter(a=>a.cls.up!=null && M.T[a.cls.up].flat.ilvl>C.itemLvl).map(a=>`${M.T[a.cls.up].name} (modifier level ${M.T[a.cls.up].flat.ilvl})`);
  const locked=steps.filter(a=>a.cls.lock!=null).map(a=>M.T[a.cls.lock].name);
  const relies=[above.length?`to reach ${above.join(" and ")}`:null,locked.length?`where it marks ${locked.join(" and ")} to lock a modifier that is already good enough`:null].filter(Boolean);
  return "An Upgrading Forgemark comes only from Acts 1 and 2 and works up to item level 35. At the Reforge the modifier it is on comes back one tier better and fractured."
    +(relies.length?` Not confirmed in game: that the better tier can be above the item's level, which players report. On this item of level ${C.itemLvl} the plan relies on it ${relies.join(", and ")}.`:"");
}
// Said by a plan that uses Omen of Whittling.
const WHITTLE_NOTE="Omen of Whittling: the Chaos Orb takes the modifier with the lowest modifier level. That is not the tier (players' reports; the omen says “the lowest level modifier”). The plan uses it only where a single unwanted modifier is on the item and its level is below that of every wanted one that can be removed. With the omen active the game shows which modifier will go when you hold the orb over the item: look before you click.";
// Said by a plan that sockets a rune.
function runeNote(C,runes){
  const what={serles:"Serle's Triumph (one more suffix)",astrids:"Astrid's Creativity (a second crafted modifier)"};
  return `${runes.map(r=>what[r]).join(" and ")}: a rune fills an Augment Socket for good. It cannot be removed or replaced, and no other augment can use that socket. The plan counts an Artificer's Orb for the socket; leave the orb out if your item has a free one. A fresh base has neither.`
    +(runes.includes("serles")?" Players report that a character can wear only one item with Serle's Triumph.":"")+(/^Sceptre/.test(C.base.name)?" The text of the Artificer's Orb does not name sceptres; a wiki says that it works on them.":"");
}
// Said by a plan that uses Essence of the Abyss, or a bone on an item with its Mark (lich: with a lich omen).
const abyssNote=lich=>"Essence of the Abyss puts the Mark of the Abyssal Lord on the item, as a prefix or a suffix with equal chances (the weights in the game's own table). The next bone always replaces the Mark (the game's glossary), so it needs no open slot and no Necromancy omen. Not confirmed in game: that the desecrated modifier comes on the Mark's side; that the Mark ends on the side the Crystallisation omen names when the other side has no slot left (players report that the game sometimes refuses the essence there and takes it on another try); "
  +(lich?"that a lich omen works on that bone; ":"")+"and that the reveal then offers your modifier with the chance you typed (the glossary says the new modifier is “of a higher tier”).";
const ESSENCE_REMOVAL_NOTE="A Perfect Essence, a Corrupted Essence or an Alloy removes one modifier before it adds its own: one on the side its Crystallisation omen names, or any one without an omen. Which one is assumed to be equally likely among those it can remove.";
function solverCaveats(C,R){
  const menu=solverPlanMenu(R), kinds=new Set(menu.map(a=>a.kind)), out=[];
  if(!weightsKnown(C.base)) out.push(`No weights are known for ${C.base.name}: every tier of every modifier is treated as equally likely, so the odds and costs of this plan are not real. Use the steps, not the numbers.`);
  else out.push("The odds use community weights for each modifier tier (Craft of Exile's); the game does not publish weights.");
  if(kinds.has("fracture")) out.push("Which modifier a Fracturing Orb locks is assumed to be equally likely among the fracturable ones.",FRACTURE_CRAFTED_NOTE);
  if(kinds.has("chaos")||kinds.has("annul")) out.push("Which modifier a Chaos Orb or an Orb of Annulment removes is assumed to be equally likely among those it can remove.");
  if(menu.some(solverWhittles)){
    const rests=k=>solverHolds(R,(s,a)=>!!a && solverWhittles(a) && solverWhittleRests(R.M,s)[k]), open=[rests("own")?"that a crafted or desecrated modifier counts with its own modifier level (one player's report fits)":null,rests("locked")?"that the omen passes over a fractured modifier":null].filter(Boolean);
    out.push(WHITTLE_NOTE+(open.length?` Not confirmed in game: ${open.join(", and ")}.`:""));
  }
  if(kinds.has("alch")) out.push("The four modifiers of an Orb of Alchemy are assumed to be drawn one after another from the ordinary pool.");
  if(menu.some(a=>a.kind==="essence_replace" && !a.emotion)) out.push(ESSENCE_REMOVAL_NOTE);
  if(menu.some(a=>a.emotion)) out.push(EMOTION_NOTE);
  const above=menu.filter(a=>essenceAboveLevel(C,a)); if(above.length) out.push(essenceLevelNote(C,above));
  const lifts=menu.filter(a=>a.kind==="mark" && a.grade==="upgrading"), perItem=R.marksPerItem===1?" For this craft it places one mark per item at most: with two the search grows past its limit.":" It places two marks per item at most.";
  if(menu.some(a=>a.kind==="mark" && a.grade!=="upgrading")) out.push(FORGEMARK_NOTE+perItem);
  if(lifts.length) out.push(upgradeNote(R.M,lifts)+(lifts.length===menu.filter(a=>a.kind==="mark").length?perItem:""));
  if(R.abyss===false) out.push("Essence of the Abyss was not considered for this craft: with it it has more items to work out than the search allows. The plan is the best one without it.");
  if(R.marksPerItem===0) out.push("Forgemarks were not considered for this craft: with them it has more items to work out than the search allows. The plan is the best one without them.");
  if(kinds.has("desecrate")){
    out.push(`What the Well of Souls offers is not published. The plan uses the chance you typed: ${pctText(C.desChance)} that one reveal offers the desecrated modifier you asked for`
      +(R.M.des&&R.M.des.lord?", with the lich omen the plan uses":"")+". Every cost that follows a bone rests on that number.");
    const onMark=menu.filter(a=>a.kind==="desecrate" && a.side==="mark");
    if(menu.some(a=>a.kind==="desecrate" && a.side!=="mark")) out.push((onMark.length?"On an item without the Mark of the Abyssal Lord the plan":"The plan")+" names the side with a Necromancy omen every time and only desecrates with a slot open on that side: what a bone does without the omen, or on a full side, is not documented.");
    if(onMark.length || menu.some(a=>a.abyss)) out.push(abyssNote(onMark.some(a=>a.lord)));
    out.push("A revealed modifier that was not asked for is taken not to be in any other modifier's way.");
    if(menu.some(a=>a.kind==="reveal"&&a.echoes)) out.push("With Omen of Abyssal Echoes a second set of three is taken to be as likely to hold the modifier as the first, and the omen is counted as used up at every reveal.");
    if(menu.some(a=>a.kind==="desecrate"&&a.grade==="Ancient")) out.push("An Ancient bone only offers modifiers of level 40 and above; the chance you typed is used for it unchanged.");
    // (A lich omen on a belt: the maintainer's word; the game's glossary names amulets and rings as Jewellery.)
    const belt=menu.some(a=>a.kind==="desecrate"&&a.lord)?desOmenFor(C.base,craftDesWanted(C)).omenNote:null;
    if(belt) out.push(belt);
  }
  if(menu.some(a=>a.two)) out.push(GREATER_EXALTATION_NOTE);
  if(menu.some(a=>a.minLvl>0)) out.push("A modifier with no tier at or above a Greater or Perfect orb's minimum level is assumed to roll at its highest tier.");
  const sockets=menu.filter(a=>a.kind==="socket"), free=C.runeSteps?C.runesFixed||[]:[C.extraSuffix?"serles":null,C.extraCrafted?"astrids":null].filter(Boolean);
  if(sockets.length) out.push(runeNote(C,sockets.map(a=>a.rune)));
  // (A rune the craft asks for that is no step of the plan: it has no price, or runes were not to be steps.)
  if(free.length) out.push(`The plan takes ${free.map(r=>AUGMENT_RUNES[r]).join(" and ")} to be in every item from the start, a fresh base too, and leaves the cost out.`);
  for(const r of C.runesLeft||[]) out.push(`${AUGMENT_RUNES[r]} is left out of the plan: this item has a socket for one rune only${priceSource(AUGMENT_RUNES[r])==="guess"?", and it has no price":""}.`);
  // (Both in one item, whether the plan sockets them, the item had them, or the craft takes one to be there.)
  const fixed=solverRuneBits(free); if(fixed===3 || solverHolds(R,s=>s!==SOLVER_DEAD && (s.rn|fixed)===3)) out.push("Serle's Triumph and Astrid's Creativity in the same item: not confirmed.");
  out.push("Modifiers that are neither wanted nor in a wanted modifier's way are counted, not named. For the part of the pool they take out of a roll the plan uses the average, so its cost can differ a little from the same plan played out on full items.");
  return out;
}
// Play the plan on full items with the trial loop and the rule functions. Returns the mean cost with its standard
// error, so that the solver's own number can be compared with it honestly.
// opts.maxMs stops the playing-out after that time; opts.maxActions bounds one trial (the trial loop's own limit
// otherwise). A trial cut short by either is counted in "cut", not in the mean: the mean of the finished trials
// is then too low (the long, dear trials are the ones that were cut), and "allFinished" is false.
// (The trial loop plays it on the craft as the search took it: with the runes as steps where they are.)
function solverSimulate(C,R,n,seed,opts){
  opts=opts||{};
  const policy=solverPolicy(C,R), rng=mulberry(seed==null?12345:seed), costs=[], reasons={}, counts={}; let trials=0, cut=0;
  const clock=opts.now||Date.now, deadline=opts.maxMs>0?clock()+opts.maxMs:null, trialOpts=deadline?Object.assign({},opts,{deadline}):opts;
  solverApart(()=>{
    for(let i=0;i<n;i++){
      if(deadline && clock()>=deadline) break;
      const t=simTrial(C,policy,rng,trialOpts); trials++;
      reasons[t.reason]=(reasons[t.reason]||0)+1;
      if(t.status==="completed"){ costs.push(t.cost); for(const k in t.counts) counts[k]=(counts[k]||0)+t.counts[k]; }
      else if(t.status==="censored") cut++;
    }
  });
  const m=costs.length, mean=m?costs.reduce((a,b)=>a+b,0)/m:Infinity;
  const variance=m>1?costs.reduce((a,b)=>a+(b-mean)*(b-mean),0)/(m-1):0;
  for(const k in counts) counts[k]/=m||1;
  return {asked:n,trials,completed:m,cut,allFinished:m===n,mean,standardError:m?Math.sqrt(variance/m):Infinity,reasons,counts};
}
// The spread (standard deviation) of what one craft costs when it follows the plan, from the solution itself. The variance
// of the cost from an item on is that from its results, on average, plus the average square of how far a result leads away
// from the expected cost: the same equations as those of the costs, with another price per step.
function solverSpread(R){
  const {states,choice,cost,V,through,start}=R;
  const off=states.map((s,i)=>{ const a=choice[i]; if(!a || !(V[i]<Infinity)) return 0; let sum=0; for(let k=0;k<a.to.length;k++){ const d=cost[a.m]+V[a.to[k]]-V[i]; sum+=a.p[k]*d*d; } return sum; });
  return Math.sqrt(solverExactValues(states.length,i=>choice[i]?{m:i,to:choice[i].to,p:choice[i].p}:null,off,0,through)[start]);
}
// How the plan played out compares with the solver's number.
//   margin    two standard errors of the played-out average: about 19 runs in 20 of this check land within it
//   verdict   "agrees"         every try finished and the difference is within the margin
//             "within-chance"  every try finished; the difference is larger than the margin, but no larger than a run
//                              of this size can produce by chance (four standard errors plus 2 per cent of the cost).
//                              spreadOf (optional) gives the plan's own spread (solverSpread), for the case that the
//                              tries say too little about it: a rare and very dear turn that few of them took, or none
//             "differs"        every try finished and the difference is larger than that
//             "cut-short"      tries were cut by the limit of time or of steps, or not run at all: the average of the
//                              finished ones leaves out the longest and is too low, so it says nothing either way
//             "unsound"        a try ended without the wanted item for another reason: a fault in the plan
//             "not-played"     nothing was played out
//   agrees    true for "agrees" and "within-chance"; note says the verdict in a sentence
function solverCheck(expected,sim,spreadOf){
  if(!sim || !sim.trials) return {agrees:false,verdict:"not-played",margin:null,difference:null,note:"The plan was not played out."};
  const margin=sim.completed?2*sim.standardError:null, difference=sim.completed?sim.mean-expected:null;
  const notRun=sim.asked-sim.trials, byTime=(sim.reasons.deadline||0)+notRun, bySteps=sim.reasons.action_cap||0, other=sim.trials-sim.completed-(sim.reasons.deadline||0)-bySteps;
  if(other>0) return {agrees:false,verdict:"unsound",margin,difference,
    note:`${other} of ${sim.trials} tries ended without the wanted item (${Object.keys(sim.reasons).filter(r=>!["targets_satisfied","deadline","action_cap"].includes(r)).join(", ")}). That is a fault in the plan, not bad luck.`};
  if(!sim.allFinished){
    const why=byTime&&bySteps?"the limits of time and of steps":bySteps?"the limit of steps for one try":"the limit of time";
    return {agrees:false,verdict:"cut-short",margin,difference,cutByTime:byTime,cutBySteps:bySteps,
      note:`Only ${sim.completed} of ${sim.asked} tries finished within ${why}. Their average leaves out the longest tries and is too low, so it can neither confirm nor contradict the expected cost.`};
  }
  const off=Math.abs(difference);
  if(off<=margin) return {agrees:true,verdict:"agrees",margin,difference,note:"The expected cost lies within that margin."};
  if(off<=4*sim.standardError+0.02*expected) return {agrees:true,verdict:"within-chance",margin,difference,
    note:`The expected cost lies ${difference>0?"below":"above"} that margin, but no further than a run of ${sim.completed} tries can be off by chance.`};
  if(spreadOf && off<=4*spreadOf()/Math.sqrt(sim.completed)+0.02*expected) return {agrees:true,verdict:"within-chance",margin,difference,
    note:`The expected cost lies ${difference>0?"below":"above"} that margin. The plan has a rare and very dear turn that ${difference>0?"more of these tries took than usual":"few of these tries took, or none"}: a run of ${sim.completed} tries can be off this far by chance.`};
  return {agrees:false,verdict:"differs",margin,difference,
    note:`The expected cost lies ${difference>0?"below":"above"} that margin by more than chance explains. Treat it with care.`};
}
// Solve a craft and describe the outcome. ok is false, with a reason, when there is nothing to plan:
//   impossible-goal   the wanted item cannot exist, or a target can never come onto this item
//   invalid-item      the starting item is not a legal item
//   search-limited    more positions than the limit, or no time to list them (detail: "positions" or "time"); nothing is claimed
//   no-certain-plan   every plan can end on an item that cannot be finished (and no base price was given)
function solvePlan(C,opts){ return solverApart(()=>solverPlanOf(C,opts||{})); }
function solverPlanOf(asked,opts){
  let C=solverContext(asked,opts);
  const startError=simStateError(craftStart(C),itemCap(C,craftStart(C)));
  // The goal the plan is made for, and the sentences that state it: for this plan, and for the tested strategies
  // shown with it (which always aim for every wanted modifier and remove everything else).
  const setting={goal:craftGoal(C),goalNote:craftGoalNote(C,"solver"),goalNotes:[craftGoalNote(C,"solver"),craftGoalNote(C,"staged")]};
  if(C.atLeast!=null && C.atLeast>setting.goal.wanted) return Object.assign({ok:false,reason:"impossible-goal",detail:"at_least_more_than_wanted"},setting);
  if(startError) return Object.assign({ok:false,reason:"invalid-item",detail:startError},setting);
  const goal=craftGoalError(C);
  if(goal){
    // Would a rune make it a goal, one that has no price? Then the answer names what is missing.
    const could=(C.runeSteps||[]).length?null:runeContext(asked,()=>true), gone=could && (could.runeSteps||[]).length && !craftGoalError(could)
      ?[...could.runeSteps.map(r=>"rune:"+AUGMENT_RUNES[r]),"orb:artificer"].map(k=>keyName(k).name).filter(n=>priceSource(n)==="guess"):[];
    return Object.assign({ok:false,reason:"impossible-goal",detail:gone.length?"needs_a_rune_without_a_price":goal},gone.length?{leftOut:gone}:{},setting);
  }
  // A desecrated modifier above the item's level cannot be revealed on it.
  const hoped=C.desChance!=null?craftDesToAdd(C):null;
  if(hoped && hoped.must!==false && desWantedLevel(C,hoped)>C.itemLvl) return Object.assign({ok:false,reason:"impossible-goal",detail:"desecrated_target_above_item_level"},setting);
  const clock=opts.now||Date.now, began=clock(); let G=solverGraph(C,opts);
  // Forgemarks multiply the items to work out. A search that grows past the limit with two marks per item is made
  // again with one, and then with none: a craft that can be worked out without marks always is, and the plan says
  // how many marks per item it considered.
  for(let fewer=(G.marksPerItem||0)-1; G.limited==="positions" && fewer>=0 && opts.maxMarks==null; fewer--) G=solverGraph(C,Object.assign({},opts,{maxMarks:fewer}));
  // The same for Essence of the Abyss, last: a craft that can be worked out without it always is, and the plan says so.
  if(G.limited==="positions" && G.abyss && opts.abyss==null) G=solverGraph(C,Object.assign({},opts,G.marksPerItem!=null?{maxMarks:0}:{},{abyss:false}));
  // And for a rune that the goal can do without (one the craft only allows): each of them multiplies the items again.
  let runesDropped=false;
  if(G.limited==="positions" && (C.runeSteps||[]).length){
    const bare=solverContext(Object.assign({},asked,{runes:null,extraSuffix:false,extraCrafted:false,cap:limitsWith(asked.base,false,false)}),opts);
    if((bare.runeSteps||[]).length<C.runeSteps.length){ C=bare; runesDropped=true; G=solverGraph(C,Object.assign({},opts,G.marksPerItem!=null?{maxMarks:0}:{},G.abyss===false?{abyss:false}:{})); }
  }
  if(G.limited) return Object.assign({ok:false,reason:"search-limited",detail:G.limited,positions:G.positions},setting);
  // The time allowed (opts.maxMs) covers both parts; the search always gets to work out one plan exactly.
  const left=()=>opts.maxMs>0?{maxMs:Math.max(1,opts.maxMs-(clock()-began))}:{};
  let R=solverSolve(G,null,Object.assign({},opts,left())), whittling=null;
  // Omen of Whittling. It needs a search that follows the level of an unwanted modifier, on more items, so a bound comes
  // first: what could the omen save at best? Only where that is worth something is the search made.
  if(G.whittles.length && opts.levels!==false){
    const bound=R.certain?solverWhittleBound(G,R,Object.assign({now:clock},left())):null, atBest=bound&&bound.least, worth=atBest==null || atBest<R.expected*(1-SOLVER_WHITTLE_WORTH);
    whittling={searched:false,atBest,...(worth?{tooLarge:true}:{})};
    const used=clock()-began, most=SOLVER_LEVEL_ROOM*(opts.maxStates||SOLVER_MAX_POSITIONS), time=n=>!(opts.maxMs>0) || opts.maxMs-(clock()-began)>=Math.max(SOLVER_LEVEL_MIN_MS,n*used);
    // The whole search where there is room and time for it, else the narrow one.
    for(const narrow of [false,true]){
      if(!worth || whittling.searched || (narrow?!bound || !bound.only || !time(1):SOLVER_LEVEL_ITEMS*G.positions>most || !time(SOLVER_LEVEL_TIMES))) continue;
      const H=solverGraph(C,Object.assign({},opts,left(),{levels:true,maxStates:most,only:narrow?bound.only:null},G.marksPerItem!=null?{maxMarks:G.marksPerItem}:{},G.abyss===false?{abyss:false}:{}));
      if(H.limited) continue;
      const S=solverSolve(H,null,Object.assign({},opts,left(),{from:solverCarryOver(G,R,H)})), cheaper=S.certain && (!R.certain || S.expected<R.expected);
      // (Narrow or cut short, and nothing cheaper in hand: then the omen was not worked out, and the plan says so.)
      if(cheaper || (S.converged && !narrow)) whittling=Object.assign({searched:true,atBest},narrow?{narrow:true}:{});
      if(cheaper){ H.leftOut=G.leftOut; Object.assign(S,narrow?{converged:false}:{},{positions:Math.max(S.positions,G.positions)}); G=H; R=S; }      // (positions: the larger of the two searches)
      break;
    }
  }
  if(!R.certain) return Object.assign({ok:false,reason:"no-certain-plan",positions:R.positions,leftOut:G.leftOut,solution:R},setting);
  const keys=solverPlanKeys(R), sourceOf=k=>k===NEW_BASE||k===SAME_ITEM?"typed":priceSource(keyName(k).name);
  const sources={}; keys.forEach(k=>{ sources[solverToolName(k)]=sourceOf(k); });
  const guessed=Object.keys(sources).filter(n=>sources[n]==="guess"), dated=Object.keys(sources).filter(n=>sources[n]==="builtin");
  const passing=solverPassing(R);
  return {ok:true,expected:R.expected,positions:R.positions,converged:R.converged,
    // Tools that were not considered because they have no price, and tools of the plan priced from the dated built-in table.
    leftOut:[...new Set(G.leftOut.concat((C.runesLeft||[]).map(r=>AUGMENT_RUNES[r]).filter(n=>priceSource(n)==="guess")))].sort(),builtinPrices:dated,
    // Forgemarks: how many per item the search considered (two unless that made it too large; 0: left out for size;
    // null: not a step of this craft, or without a price).
    marksPerItem:G.marksPerItem,
    // Essence of the Abyss: true when it was a step of the search, false when it was left out because the search grew too
    // large with it, null when it is no step of this craft or has no price.
    abyss:G.abyss,
    // The runes that were steps of the search, by name (null: none was); runesDropped: true when some were left out
    // because the search grew too large with them.
    runes:C.runeSteps&&C.runeSteps.length?C.runeSteps.map(r=>AUGMENT_RUNES[r]):null,...(runesDropped?{runesDropped:true}:{}),
    // Omen of Whittling (null: no price, or no step of this craft). atBest: with the omen, used as the search uses it, no plan
    // costs less than this (null: not known, because there is no plan without it or the time ran out).
    // searched: the search that follows levels was made; narrow: only its narrow form, so a cheaper plan may exist (the plan
    // is not called converged then). tooLarge: the omen could have saved something, but there was no room or no time for it.
    whittling,
    // Tools the solver has no model for: none today.
    notModelled:[],
    // A desecrated modifier that has yet to be added is not part of the search: the plan covers the ordinary
    // modifiers, as the staged plan does. (One that is already on the item and must stay is part of it.)
    // (With a chance for the reveal, C.desChance, the bone is part of the search and the plan is not conditional.)
    conditional:C.desChance==null && !!craftDesToAdd(C),
    // What the plan says about the desecrated modifier: one try, clearing a miss, and whether the bone is in the plan.
    desecration:solverDesecration(C),
    steps:solverBranches(R,opts,passing),tools:Object.keys(sources),priceSources:sources,
    // For every tool of the plan, how many of it a finished craft has used on average (restarts included); exact,
    // from the plan itself. (solverSimulate counts the same by playing the plan out.)
    expectedCounts:passing.counts,
    oddsBasis:weightsKnown(C.base)?"community":"placeholder",caveats:solverCaveats(C,R).concat(whittling&&whittling.narrow?[`Omen of Whittling was worked out only in part for this craft: all of it takes more items or more time than the search has. A cheaper plan may exist, but none below ${costDisp(whittling.atBest)} the way the planner uses the omen.`]:[],whittling&&whittling.tooLarge?[`Omen of Whittling was not worked out for this craft: that takes more items or more time than the search has. It could make the craft cheaper${whittling.atBest!=null?`, but not below ${costDisp(whittling.atBest)} the way the planner uses it`:""}.`]:[],runesDropped?["Socketing a rune was not considered for this craft: with it the craft has more items to work out than the search allows. The plan is the best one without it."]:[]),
    goal:setting.goal,goalNote:setting.goalNote,goalNotes:setting.goalNotes,
    // When the plan gives an item up for a fresh base: from how many of the items it can reach, and what that assumes.
    startOver:solverStartOver(C,R),
    // A plan that spends something whose price is only a guess cannot be ranked against other plans on that number.
    guessedPrices:guessed,reliable:guessed.length===0,solution:R};
}

// ---------- prices: what the plan hangs on ----------
// The cost of keeping to a solved plan when the prices are different (every position keeps its step).
function solverEvaluate(R,priceOf){
  const cost=solverApart(()=>R.menu.map(a=>Object.entries(a.ledger).reduce((sum,[k,q])=>sum+q*priceOf(k),0)));
  return solverExactValues(R.states.length,i=>R.choice[i],cost,0,R.through)[R.start];
}
// Which prices decide the plan. One tool at a time, its price is moved to half, double, a tenth and ten times and
// the craft is solved again (the positions and chances do not change, only the costs). For each tool the nearest
// move that makes another set of tools the best plan is reported, with what the old plan would then cost and what
// the new best plan costs. A tool that is not listed does not change the plan within a factor of ten.
function solverSensitivity(R,opts){
  opts=opts||{};
  const used=new Set(); R.acts.forEach(list=>list.forEach(a=>Object.keys(R.menu[a.m].ledger).forEach(k=>used.add(k))));
  const now=solverPlanKeys(R).join("|"), out=[], known={}; solverApart(()=>used.forEach(k=>{ known[k]=R.C.p(k); }));
  const price=k=>k in known?known[k]:solverApart(()=>R.C.p(k));
  for(const key of [...used].sort()){
    if(!(price(key)>0)) continue;
    for(const direction of [[0.5,0.1],[2,10]]){
      for(const factor of direction){
        const moved=k=>k===key?price(k)*factor:price(k), S=solverSolve(R,moved,Object.assign({},opts,{from:R})), tools=solverPlanKeys(S);
        if(tools.join("|")===now) continue;
        out.push({tool:solverToolName(key),key,price:price(key),factor,priceThen:price(key)*factor,
          expectedNow:R.expected,expectedIfPlanKept:solverEvaluate(R,moved),expectedBestThen:S.expected,
          toolsThen:tools.map(solverToolName)});
        break;
      }
    }
  }
  return out;
}

// The same craft under several price tables. tables: {name: {tool name: price in Exalted Orbs}}; "a fresh base" names
// the base price; a tool a table does not name keeps the craft's own price. For every table: the best plan, its
// cost, and what that plan would cost at each of the other tables' prices (so "today's plan at yesterday's prices"
// can be read off). The positions and chances are those of G, so a tool that was left out of G stays out.
function solverCompare(G,tables,opts){
  const names=Object.keys(tables), own={}; solverApart(()=>G.menu.forEach(a=>Object.keys(a.ledger).forEach(k=>{ own[k]=G.C.p(k); })));
  const label=solverToolName;
  const priceOf=table=>k=>{ const v=table[label(k)]; return v!=null?v:own[k]; };
  const solved={}; let from=null;
  for(const n of names){ solved[n]=solverSolve(G,priceOf(tables[n]),Object.assign({},opts||{},from?{from}:{})); from=solved[n]; }
  return names.map(n=>{
    const at={}; for(const m of names) at[m]=m===n?solved[n].expected:solverEvaluate(solved[n],priceOf(tables[m]));
    return {market:n,expected:solved[n].expected,converged:solved[n].converged,tools:solverPlanKeys(solved[n]).map(label),costOfThisPlanAt:at,solution:solved[n]};
  });
}

// ---------- a method given as a rule ----------
// What a craft costs when every item is handled by a fixed rule instead of the solver's plan. This is how a method
// that players describe is held against the plan at the same prices: the method has to be expressible with the steps
// the search knows, and the plan must not cost more than it.
// rule(item, steps, id) is asked for every item the method can come to that is not finished. item is the position
// as data (solverPositionData; {dead: true} for an item that can no longer be finished); steps are the steps known
// for it, each {step (the menu entry), text, tools, price, act}; id is the position's number in G.states. It returns
// one of the steps, or nothing when the method has no answer for that item. Modifiers that an orb still owes are
// added without asking.
// G is a graph (solverGraph) or a solution. Returns {ok: true, expected, positions, tools}, or {ok: false, reason}
// with reason "no-step" (item names the item the rule had no step for), "not-certain" (following the rule can
// leave an item from which it never finishes) or "search-limited" (the craft was too large to list every item).
function solverFollow(G,rule,priceOf){
  if(G.limited) return {ok:false,reason:"search-limited",detail:G.limited};
  priceOf=priceOf||G.C.p;
  const {states,acts,done,menu}=G, N=states.length;
  const cost=solverApart(()=>menu.map(a=>Object.entries(a.ledger).reduce((sum,[k,q])=>sum+q*priceOf(k),0)));
  const choice=new Array(N).fill(null), seen=new Uint8Array(N), queue=[G.start], reached=[]; seen[G.start]=1;
  while(queue.length){
    const i=queue.pop(); if(done[i]) continue;
    let a=null;
    if(G.through[i]) a=acts[i][0]||null;
    else {
      const options=acts[i].map(x=>({step:menu[x.m],text:solverStepText(menu[x.m]),tools:solverTools(menu[x.m]),price:cost[x.m],act:x}));
      const picked=rule(solverPositionData(G.M,states[i]),options,i);
      a=picked && acts[i].indexOf(picked.act)>=0?picked.act:null;
    }
    if(!a) return {ok:false,reason:"no-step",item:solverDescribe(G.M,states[i]),positions:reached.length};
    choice[i]=a; reached.push(i);
    for(let k=0;k<a.to.length;k++){ const j=a.to[k]; if(!seen[j]){ seen[j]=1; queue.push(j); } }
  }
  // Does it finish for certain? Every item it can come to must have a line of results that ends on a finished item.
  const ends=new Uint8Array(N); for(let i=0;i<N;i++) if(done[i]) ends[i]=1;
  for(let grew=true;grew;){ grew=false;
    for(const i of reached){ if(ends[i]) continue; const a=choice[i]; for(let k=0;k<a.to.length;k++) if(ends[a.to[k]]){ ends[i]=1; grew=true; break; } } }
  const stuck=reached.find(i=>!ends[i]);
  if(stuck!=null) return {ok:false,reason:"not-certain",item:solverDescribe(G.M,states[stuck]),positions:reached.length};
  const V=solverExactValues(N,i=>choice[i],cost,0,G.through), tools=new Set();
  for(const i of reached) solverTools(menu[choice[i].m]).forEach(t=>tools.add(t));
  return {ok:true,expected:V[G.start],positions:reached.length,tools:[...tools].sort()};
}

// ---------- the smallest display ----------
// Everything the page needs for one craft, in one call that never throws: the plan, the plan played out, and a
// block of HTML. opts: maxMs for the search (default 6 s; a plan cut short is valid, only not proven cheapest),
// trials and simMs for the playing-out (default 300 trials or 1.5 s, whichever comes first), seed.
function solverForPage(C,opts){
  opts=Object.assign({maxMs:6000,trials:300,simMs:1500,seed:12345},opts||{});
  try{
    const plan=solvePlan(C,{maxMs:opts.maxMs,guessed:!!opts.guessed});
    const sim=plan.ok && opts.trials>0?solverSimulate(C,plan.solution,opts.trials,opts.seed,{maxMs:opts.simMs}):null;
    return {plan,sim,check:plan.ok?solverCheck(plan.expected,sim,()=>solverSpread(plan.solution)):null,html:solverPlanHTML(plan,sim)};
  }catch(e){
    const message=String(e&&e.message||e);
    return {plan:{ok:false,reason:"error",detail:message},sim:null,check:null,
      html:`<div class="simbox"><h4>Order worked out for this craft</h4><p class="legend">The order could not be worked out (${escapeHTML(message)}). The plan below is not affected.</p></div>`};
  }
}
// The plan as a short block of HTML: its cost, what the number rests on, and the positions the craft most often
// passes through with the step to take in each. simulated (optional) is the result of solverSimulate.
function solverPlanHTML(plan,simulated){
  if(!plan || !plan.ok){
    const why={"impossible-goal":"the wanted item cannot be made as entered","invalid-item":"the starting item is not a legal item",
      "search-limited":"the craft is too large to work out in the time and size allowed","no-certain-plan":"every plan can end on an item that cannot be finished; with a base price the planner can start over instead"}[plan&&plan.reason]||"no plan";
    return `<div class="simbox"><h4>Order worked out for this craft</h4><p class="legend">No plan: ${escapeHTML(why)}.</p>${plan&&plan.goalNotes?`<p class="legend"><b>Goal:</b> ${plan.goalNotes.map(escapeHTML).join(" ")}</p>`:""}</div>`;
  }
  const pct=x=>x>=0.995?"100%":x<0.005?"<1%":Math.round(x*100)+"%";
  const rows=plan.steps.filter(s=>!s.done).slice(0,14).map(s=>`<li><b>${escapeHTML(s.item)}</b><br>${s.kind==="restart"||s.kind==="rebuy"||s.kind==="reveal"||s.kind==="reforge"?"":"use "}<b>${escapeHTML(s.step||"nothing")}</b> (${costDisp(s.price||0)}; about ${costDisp(s.toGo)} still to go)`+
    `<br><span class="legend">${(s.results||[]).slice(0,4).map(r=>pct(r.chance)+" "+escapeHTML(r.what)).join(" · ")}</span></li>`).join("");
  // The played-out average with its margin, and what the two numbers say about each other.
  const check=simulated?solverCheck(plan.expected,simulated,()=>solverSpread(plan.solution)):null;
  const played=!check?"":!simulated.completed?" "+escapeHTML(check.note)
    :` Played out ${simulated.completed} times on full items: <b>${costDisp(simulated.mean)}</b> on average, give or take ${costDisp(check.margin)}. ${escapeHTML(check.note)}`;
  const notes=(plan.converged?"":`<p class="legend"><b>⚠ Search cut short:</b> this plan finishes for certain and its cost is exact, but a cheaper plan may exist.</p>`)
    +(plan.guessedPrices.length?`<p class="legend"><b>⚠ Not reliable:</b> no price is known for ${plan.guessedPrices.map(escapeHTML).join(", ")}, so this plan rests on a rough guess.</p>`:"")
    +(plan.builtinPrices.length?`<p class="legend"><b>⚠ Dated prices:</b> ${plan.builtinPrices.map(escapeHTML).join(", ")} ${plan.builtinPrices.length>1?"are":"is"} priced from the built-in estimates of ${FALLBACK_DATE}, which may be far off.</p>`:"")
    +(plan.leftOut.length?`<p class="legend"><b>Not considered, for lack of a price:</b> ${plan.leftOut.map(escapeHTML).join(", ")}. Enter a price for any of them and the planner will use it where it pays.</p>`:"")
  return `<div class="simbox"><h4>Order worked out for this craft</h4>
    <p>Expected cost about <b>${costDisp(plan.expected)}</b>.${played}${plan.conditional?" The desecrated modifier is not part of this number.":""}</p>${notes}
    <p class="legend">After every step look at the item, find it in this list and take the step given there. The list shows the items this craft most often passes through; ${plan.positions} positions were worked out in all.</p>
    <ol>${rows}</ol>
    <p class="legend"><b>Goal:</b> ${plan.goalNotes.map(escapeHTML).join(" ")}</p>${plan.desecration?`
    <p class="legend"><b>Desecration:</b> ${escapeHTML(plan.desecration.note)}</p>`:""}${plan.startOver.positions||plan.startOver.boughtAgain?`
    <p class="legend"><b>Starting over:</b> ${escapeHTML(plan.startOver.note)}</p>`:""}
    <p class="legend">${plan.oddsBasis==="placeholder"?"<b>⚠ </b>":""}${plan.caveats.map(escapeHTML).join(" ")}</p></div>`;
}
