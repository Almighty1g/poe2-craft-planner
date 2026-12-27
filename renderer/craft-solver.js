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
function solverModel(C,opts){
  const base=C.base, ilvl=C.itemLvl, levels=solverLevels(C), sides=["prefix","suffix"];
  // The wanted modifiers: the ordinary targets and keepers, and desecrated keepers (which can only stay).
  // "must": it has to be on the finished item. By default that is every modifier kept from the starting item; a
  // target can be marked (must: true) and a keeper released (must: false). A desecrated keeper is always a must.
  // either: one that rolls and that an essence gives, in a search that does not tell the two apart (solverSmallest). However it came, it counts
  // as crafted: so it can take the place of another crafted modifier for nothing, and never one that is not there.
  const want=(C.targets||[]).filter(t=>!t.des).map(t=>({id:t.id,side:t.type,tier:simTier(t),groups:t.groups||[],name:t.name,either:(C.either||[]).includes(t.id) && !t.crafted,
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
  // A wanted modifier that is asked for by value ("+120 or more to maximum Life", craftQuality): tier is the worst tier that has the
  // value with the quality that catalysts bring, strict the worst one that has it without (-1: none has). An item with the modifier
  // at a tier between the two needs the quality (position field nq), and the catalysts are the last step of its craft. Every other
  // wanted modifier has strict = tier. opts.quality: false where the catalysts are no step of this search (no price, another league):
  // then only strict counts.
  const quality=craftQuality(C), catalysts=!!quality && !!quality.tag && !(opts && opts.quality===false);
  T.forEach(t=>{ const q=!t.des && quality?quality.tiers.get(t.id+"|"+t.side):null; t.strict=q?q.strict:t.tier; const loose=q && catalysts?q.loose:t.strict;
    if(Math.max(t.strict,loose)!==t.tier){ t.tier=Math.max(t.strict,loose); const at=(base.mods.find(m=>!m.des && m.id===t.id && m.type===t.side)||{tiers:[]}).tiers[t.tier];
      t.flat=Object.assign({},t.flat,{ti:t.tier,tierIdx:t.tier},at?{ilvl:at.ilvl,weight:at.weight,tierLabel:at.t}:{}); } });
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
  const hit=T.map(()=>({})), hitQ=T.map(()=>({})), low=T.map(()=>({})), junk={}, btypes=[], bindex=new Map(), bw=[];      // (hitQ: the tiers that need the quality)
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
  // (Not on one that is asked for by value: which tier the mark's better one is says nothing of the value without the quality.)
  const lifts=!opts || opts.lifts!==false, markable=t=>lifts && !t.des && !t.needsCrafted && !t.needsFractured && !t.source && t.strict===t.tier && typeof t.flat.minValue!=="number";
  T.forEach((t,i)=>{ t.nextType=markable(t) && targetUpgradable(C,t.flat)?blockerType(t.side,[i],"n","",groupKey(t)):null; t.lockable=markable(t) && targetLockable(C,t.flat); });
  // (One of them on the starting item that is to be removed: like any modifier marked for removal it has to go again in
  // whatever tier it comes back, so both kinds have to go.)
  for(const m of C.start.mods){ const i=T.findIndex(t=>!t.des && t.id===m.id && t.side===m.type); if(i>=0 && !m.crafted && !simSatisfies(m,T[i].flat)) for(const k of [T[i].lowType,T[i].nextType]) if(k!=null) btypes[k].go=true; }
  const others=[], kindMods=[];                                        // (kindMods: the modifiers of each kind of blocker, with the tiers that count)
  const ofKind=(k,m,keep)=>{ (kindMods[k]=kindMods[k]||[]).push([m,keep]); };
  levels.forEach(L=>{ junk[L]=W(); T.forEach((t,i)=>{ hit[i][L]=0; hitQ[i][L]=0; low[i][L]=0; }); });
  const weightAt=(m,L)=>eligibleTiers(m,L,ilvl).reduce((s,x)=>s+(x.t.weight>0?x.t.weight:0),0);
  for(const m of base.mods){
    if(m.des || m.crafted) continue;
    const ti=T.findIndex(t=>!t.des && t.id===m.id && t.side===m.type);
    if(ti>=0){
      // A target that must be crafted or fractured is never satisfied by a roll: every tier of it then only blocks.
      const rollable=!T[ti].needsCrafted && !T[ti].needsFractured && !T[ti].source;
      levels.forEach(L=>eligibleTiers(m,L,ilvl).forEach(({t,i})=>{ if(!(t.weight>0)) return; if(rollable && i<=T[ti].strict) hit[ti][L]+=t.weight; else if(rollable && i<=T[ti].tier) hitQ[ti][L]+=t.weight; else if(T[ti].nextType!=null && i===T[ti].tier+1) bw[T[ti].nextType][L]=(bw[T[ti].nextType][L]||0)+t.weight; else low[ti][L]+=t.weight; }));
      if(T[ti].nextType!=null) ofKind(T[ti].nextType,m,i=>i===T[ti].tier+1);
      continue;
    }
    const mask=T.map((t,i)=>(m.groups||[]).some(g=>t.groups.includes(g))?i:-1).filter(i=>i>=0);
    if(mustGo.has(m.id)){ const b=blockerType(m.type,mask,"u"+m.id,m.name,groupKey(m)); btypes[b].go=true; mustGo.set(m.id,b); ofKind(b,m); levels.forEach(L=>{ bw[b][L]=(bw[b][L]||0)+weightAt(m,L); }); }
    else if(mask.length){ const b=blockerType(m.type,mask,"","",groupKey(m)); ofKind(b,m); levels.forEach(L=>{ bw[b][L]=(bw[b][L]||0)+weightAt(m,L); }); }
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
  const M={C,base,ilvl,levels,T,n,need,hit,hitQ,low,junk,btypes,bw,free,most,cw,taken,sides,blockerType,leftovers,mustGo,named:[...mustGo.values()],hits,
    // (lines, notes: only in a search with levels, solverLines; track: the steps note which unwanted modifier leaves or comes.)
    lines:null,notes:null,track:false,pool:{others,find,roots},kindMods,
    quality:catalysts?quality:null,
    des,reserve:pending?pending.type:null,capOf,sockets:C.runeSteps?augmentSockets(base):0,runesFixed:C.runeSteps?solverRuneBits(C.runesFixed):0};
  // The starting item may carry blockers of a kind no roll produces (crafted or desecrated): give them their types
  // before solving. They were not asked for, so they have to go.
  for(const m of C.start.mods){ const mask=solverMask(M,m); if(mask && mask.length && (m.crafted||m.des)){ const k=blockerType(m.type,mask,m.crafted?"c":"d","",groupKey(m)); btypes[k].go=true; levels.forEach(L=>{ bw[k][L]=0; }); } }
  // The crafted modifiers that are only counted (jc): the craft makes none, so they are the starting item's, and it is known which they
  // are. They are none of the others that a roll gives. While all of them of a side are on the item they keep out what shares a group
  // with them: clusters of others, and kinds of blocker.
  M.crafts={}; for(const x of sides){ const own=C.start.mods.filter(m=>m.crafted && !m.des && m.type===x && !(isAbyssMark(m) && !T.some(t=>t.id===m.id && t.side===m.type)) && !T.some(t=>simSatisfies(m,t.flat)) && !solverMask(M,m)), shares=g=>own.some(m=>(m.groups||[]).some(y=>g.includes(y)));
    M.crafts[x]={n:own.length,clusters:roots.map((r,c)=>others.some(m=>find(m)===r && shares(m.groups||[]))?c:-1).filter(c=>c>=0),kinds:btypes.map((b,k)=>shares(b.groups)?k:-1).filter(k=>k>=0)}; }
  // Which kinds of blocker cannot be on the item together: those that share a group (a kind with itself, always).
  M.clash=btypes.map((b,k)=>btypes.map((x,q)=>q).filter(q=>q===k || btypes[q].groups.some(g=>b.groups.includes(g))));
  M.btypes.forEach((b,k)=>{ if(!kindMods[k]) kindMods[k]=[]; });
  M.freshKey=solverKey(solverFresh(M));
  // The item the craft starts from, for the step that buys another one like it.
  M.startPosition=solverPosition(M,craftStart(C)); M.startKey=solverKey(M.startPosition);
  return M;
}
// ---------- what an item says of the levels, in a search with Omen of Whittling ----------
// The omen: "your next Chaos Orb will remove the lowest level modifier". It is of use where the lowest of the modifiers that
// can be removed is an unwanted one, for certain. So the search with levels adds a note to every item that has unwanted
// modifiers. The lines (M.lines) are the levels of the wanted modifiers, each at its worst tier that is good enough, lowest
// first; class c (from 1) is a level below line c and not below line c - 1, and the last class (top) is on or above every line.
// The limit of an item is the last class that lies below all its wanted modifiers that can be removed (top when it has none):
// the omen takes an unwanted modifier within it before every wanted one. A note says:
//   one unwanted modifier    its class
//   two                      the class of each
//   three and more           the class of the lowest, and of which kinds there are any in it; and for every wanted modifier on the
//                            item that can be removed how many of each kind are below it (solverCut)
// So the plan knows what the omen would take, or, where two kinds share the lowest class, that it is one of them. It does not
// go by which of two in one class is the lower one, although a player can see it: such a plan could wait for ever for a new
// modifier to come out lower than one that is already as low as can be.
// A note must not lose what an item has shown. A plan that can forget a level hopes again: it would put a low wanted modifier on
// the item, so that all others are "higher", take it off again and count on one of them to be low. That is why the classes do not
// depend on the limit, and why with three and more the numbers for the wanted modifiers that stay are kept when one of them goes.
// What a step makes of a note is worked out from every way the levels can lie behind it (solverNotes). So a note always comes
// with every note that can follow it. Where a note does not say which modifier has which level, the weights of their kinds
// do (M.lv.prior).
const SOLVER_LINES=7, SOLVER_FEW_LEVELS=16;
// The lines, and how the weight of a new modifier is spread over the classes and, inside a class, over the levels. key: which draw
// (solverAdd): others of side x at minimum level number l with kx and ky others on the two sides; the tiers of target i that are
// too low; kind k.
const SOLVER_DRAW_LOW=1e6, SOLVER_DRAW_KIND=2e6;
function solverDrawKey(M,x,l,kx,ky){ return (((x==="prefix"?0:1)*M.levels.length+l)*(M.most+1)+kx)*(M.most+1)+ky; }
function solverLines(M,most,rolls){
  const {C,T,ilvl,levels,taken}=M, {others,find,roots}=M.pool, start=craftStart(C).mods, nL=levels.length, K=M.most+1;
  const lineOf=t=>t.des?desWantedLevel(C,t.flat):modLevel(C,{id:t.id,ti:t.tier});
  // One that an essence gives can have another level than the tier that rolls with the same numbers (modLevel). Where that is so, and the
  // craft has it from the essence, a crafted one has a line of its own: the lowest level of those that are good enough.
  const madeOf=t=>{ const raw=t.made?M.base.mods.find(m=>m.id===t.id && !m.des):null, own=(raw&&raw.ess||[]).filter(e=>Number.isInteger(e.ti) && e.ti<=t.tier); return own.some(e=>e.lvl!==raw.tiers[e.ti].ilvl)?Math.min(...own.map(e=>tierLevel(raw,e.ti,true))):lineOf(t); };
  // A wanted modifier that is fractured on the starting item has no line: the omen passes over it. (Should a fresh base have to
  // get it unfractured, it is held to a line that is too low, or to none, and then the omen is not used beside it.)
  const held=t=>start.some(m=>m.fractured && simSatisfies(m,t.flat));
  const between=(a,b)=>M.base.mods.reduce((n,m)=>m.des||m.crafted?n:n+eligibleTiers(m,0,ilvl).reduce((q,{t})=>t.ilvl>=a && t.ilvl<b?q+t.weight:q,0),0);
  const lines=[...new Set(T.filter(t=>!held(t)).flatMap(t=>[lineOf(t),madeOf(t)]))].sort((a,b)=>a-b), all=lines.length;
  // More lines than asked for: of two neighbours with the least weight between them the higher one goes, and its modifiers are
  // held to the lower one. The omen is then used too rarely, never wrongly, and the plan says that it was cut down.
  while(lines.length>(most||SOLVER_LINES)){ let at=1; for(let k=2;k<lines.length;k++) if(between(lines[k-1],lines[k])<between(lines[at-1],lines[at])) at=k; lines.splice(at,1); }
  // Where the modifiers of the base have only a few different levels (a low item level), each of these is a line as well. The notes then
  // know every level as it is.
  const steps=[...new Set(M.base.mods.filter(m=>!m.des && !m.crafted).flatMap(m=>eligibleTiers(m,0,ilvl).filter(({t})=>t.weight>0).map(({t})=>t.ilvl)))];
  if(lines.length===all && steps.length<=SOLVER_FEW_LEVELS){ for(const l of steps) if(!lines.includes(l)) lines.push(l); lines.sort((a,b)=>a-b); }
  const L=Object.assign({},M,{lines,allLines:all,wanted:Math.min(all,most||SOLVER_LINES),T:T.map(t=>{ const level=lineOf(t), madeLevel=madeOf(t), at=x=>lines.filter(l=>l<=x).length; return Object.assign({},t,{level,line:at(level),madeLevel,madeLine:at(madeLevel)}); })});
  const top=lines.length+1, classOf=level=>{ let c=1; while(c<top && level>=lines[c-1]) c++; return c; };
  // Every modifier a draw can give, as [level, weight], for each number of others on the item.
  const draws=(key)=>{
    const out=[], add=(m,l,keep,part)=>eligibleTiers(m,levels[l],ilvl).forEach(({t,i})=>{ if(t.weight>0 && (!keep || keep(i))) out.push([t.ilvl,t.weight*(part==null?1:part)]); });
    if(key>=SOLVER_DRAW_KIND){ const k=Math.floor((key-SOLVER_DRAW_KIND)/nL), l=(key-SOLVER_DRAW_KIND)%nL; M.kindMods[k].forEach(([m,keep])=>add(m,l,keep)); }
    else if(key>=SOLVER_DRAW_LOW){ const i=Math.floor((key-SOLVER_DRAW_LOW)/nL), l=(key-SOLVER_DRAW_LOW)%nL, t=T[i], rolls=!t.needsCrafted && !t.needsFractured && !t.source;
      M.base.mods.forEach(m=>{ if(!m.des && !m.crafted && m.id===t.id && m.type===t.side) add(m,l,j=>!(rolls && j<=t.tier) && !(t.nextType!=null && j===t.tier+1)); }); }
    else { const ky=key%K, r=Math.floor(key/K), kx=r%K, q=Math.floor(r/K), l=q%nL, x=Math.floor(q/nL)?"suffix":"prefix", y=x==="prefix"?"suffix":"prefix";
      others.forEach(m=>{ if(m.type===x){ const c=roots.indexOf(find(m)); add(m,l,null,(1-taken[x][kx][c])*(1-taken[y][ky][c])); } }); }
    return out;
  };
  // One distribution: cls[c] the chance of class c, at[c] the levels in it as [level, chance within the class], lowest first.
  const spread=list=>{
    const total=list.reduce((n,x)=>n+x[1],0), cls=new Float64Array(top+1), by=Array.from({length:top+1},()=>new Map());
    for(const [level,w] of list){ const c=classOf(level); cls[c]+=w/total; by[c].set(level,(by[c].get(level)||0)+w); }
    return {cls,at:by.map(m=>{ const n=[...m.values()].reduce((a,b)=>a+b,0); return [...m].sort((a,b)=>a[0]-b[0]).map(([l,w])=>[l,w/n]); })};
  };
  const memo=new Map(), draw=key=>{ let d=memo.get(key); if(!d) memo.set(key,d=spread(draws(key))); return d; };
  // What is known of a modifier that is on the item already, by its category (0 and 1: the others of a side, 2 + k: kind k).
  // One of the starting item's modifiers that are to be removed is most likely the very one it started with; one of its kind
  // that an orb brought back can be of any level.
  const known=[], priors=[], spare=[[],[]];
  const kindOf=m=>{ const mask=solverMask(M,m), named=M.mustGo.get(m.id); return named!=null?named:mask?solverBlockerKind(M,m,mask):-1; };
  for(const m of start){ if(m.crafted || m.des || m.fractured || m.mark || T.some(t=>simSatisfies(m,t.flat))) continue; const k=kindOf(m); if(k>=0) known[k+2]=modLevel(C,m); else spare[m.type==="prefix"?0:1].push(modLevel(C,m)); }
  // Any other was put there by some orb. rolls: how many modifiers the plan draws at each minimum level, as shares (solverRolls; without
  // them all count as drawn without a minimum); each of the draws gives a modifier by its part of the whole pool of that level.
  const part=levels.map((l,k)=>{ const pool=M.junk[l].prefix+M.junk[l].suffix+T.reduce((n,t,i)=>n+M.hit[i][l]+M.hitQ[i][l]+M.low[i][l],0)+M.bw.reduce((n,b)=>n+b[l],0); return pool>0?(rolls?rolls[k]:k?0:1)/pool:0; });
  const prior=g=>{
    if(priors[g]) return priors[g];
    const i=g<2?-1:T.findIndex(t=>t.lowType===g-2), at=k=>g<2?draws(solverDrawKey(M,g?"suffix":"prefix",k,0,0)):draws(SOLVER_DRAW_KIND+(g-2)*nL+k).concat(i<0?[]:draws(SOLVER_DRAW_LOW+i*nL+k));
    let list=levels.flatMap((l,k)=>part[k]>0?at(k).map(([v,w])=>[v,w*part[k]]):[]);
    const n=list.reduce((a,x)=>a+x[1],0); if(known[g]!=null) list=list.map(([l,w])=>[l,0.1*w/n]).concat([[known[g],n>0?0.9:1]]);
    // (One of the starting item's that this base does not roll is among the others: it has to be possible as well.)
    if(g<2 && spare[g].length) list=list.concat(spare[g].map(l=>[l,n>0?0.1*n:1]));
    if(!list.length) list=[[lines.length?lines[lines.length-1]:1,1]];
    return priors[g]=spread(list);
  };
  // The classes of a new modifier among the others of a side, as draw has them, but with what the note says of those that are on the
  // item: a modifier (or one of its group) that is there cannot come again. known: for each side [[lo, hi, n], ...]: n of its others
  // have a class above lo up to hi; gone: clusters that a modifier followed by name takes out; name: the two in one text. room: the
  // weight that is left of these others, against what solverAdd takes it to be.
  // Which clusters the n are: of those with such a class, drawn by weight one after another. The chance that a cluster is spared is
  // then close to exp(-a w), with one a for all of them that makes the numbers add up.
  const weights=(x,l)=>{ const by=roots.map(()=>new Float64Array(top+1)); others.forEach(m=>{ if(m.type===x){ const c=roots.indexOf(find(m)); eligibleTiers(m,levels[l],ilvl).forEach(({t})=>{ if(t.weight>0) by[c][classOf(t.ilvl)]+=t.weight; }); } }); return by; }, table={}, tableOf=(x,l)=>table[x+l]||(table[x+l]=weights(x,l));
  const shares=new Map(), spared=(x,lo,hi,n)=>{
    const key=x+lo+","+hi+","+n; let out=shares.get(key); if(out) return out; const w=tableOf(x,0).map(by=>{ let sum=0; for(let c=lo+1;c<=hi;c++) sum+=by[c]; return sum; }), on=w.filter(v=>v>0).length;
    if(on<=n) out=w.map(v=>v>0?0:1); else { const most=Math.max(...w); let a=0, b=1; const taken=a=>w.reduce((sum,v)=>sum+1-Math.exp(-a*v/most),0); while(taken(b)<n) b*=2; for(let k=0;k<50;k++){ const mid=(a+b)/2; if(taken(mid)<n) a=mid; else b=mid; } out=w.map(v=>Math.exp(-b*v/most)); }
    shares.set(key,out); return out;
  };
  // Does a draw of others give one of the classes in good for certain, whatever is on the item? (solverEnds: a craft must not wait for
  // a modifier that cannot come.) What is there keeps clusters out: each of the kx others of that side one, each of the ky of the
  // other side one that has modifiers on both, and a modifier followed by name its own (gone). So there have to be more clusters
  // with a modifier of these classes than that.
  const comesFor=(key,gone,good)=>{
    const ky=key%K, r=Math.floor(key/K), kx=r%K, q=Math.floor(r/K), x=Math.floor(q/nL)?1:0, sides=["prefix","suffix"]; let all=0, both=0;
    tableOf(sides[x],q%nL).forEach((by,c)=>{ if(gone.includes(c) || !good.some((on,k)=>on && by[k]>0)) return; all++; if(M.cw[c][sides[1-x]][0]>0) both++; });
    return all>kx+Math.min(ky,both);
  };
  const givens=new Map(), given=(key,{known,gone,name})=>{
    const id=key+"|"+name; let cls=givens.get(id); if(cls) return cls; givens.set(id,cls=new Float64Array(top+1));
    const d=draw(key), ky=key%K, r=Math.floor(key/K), kx=r%K, q=Math.floor(r/K), l=q%nL, x=Math.floor(q/nL)?1:0, count=[0,0], free=new Float64Array(roots.length).fill(1), sides=["prefix","suffix"];
    known.forEach((list,z)=>{ for(const [lo,hi,n] of list){ count[z]+=n; const f=spared(sides[z],lo,hi,n); for(let c=0;c<free.length;c++) free[c]*=f[c]; } });
    // (Fractured ones take groups out as well; their levels are not known.)
    [x,1-x].forEach((z,i)=>{ const more=(i?ky:kx)-count[z]; if(more>0){ const f=spared(sides[z],0,top,more); for(let c=0;c<free.length;c++) free[c]*=f[c]; } }); for(const c of gone) free[c]=0;
    const by=tableOf(sides[x],l), tx=taken[sides[x]][kx], ty=taken[sides[1-x]][ky]; let sum=0, usual=0;
    for(let c=0;c<free.length;c++) for(let k=1;k<=top;k++){ const v=by[c][k]*free[c]; cls[k]+=v; sum+=v; if(!gone.includes(c)) usual+=by[c][k]*(1-tx[c])*(1-ty[c]); }
    // (Nothing that can come by its weight is left out, however unlikely: groups that go through a third are not told apart.)
    for(let k=1;k<=top;k++) cls[k]=sum>0?Math.max(cls[k]/sum,1e-9*d.cls[k]):d.cls[k];
    cls.room=usual>0?Math.max(sum/usual,1e-9):1; return cls;
  };
  L.lv={top,classOf,draw,prior,given,comesFor}; L.notes=solverNotes(L);
  return L;
}
// The notes and what a step makes of them. A list is the kinds of the unwanted modifiers on an item, sorted (solverKinds);
// sorts are the different ones among them, many how many there are of each. cut is the item's cut of the classes (solverCut):
// its parts lie between the levels of the wanted modifiers on it that can be removed. A note is a number: one: the class; two:
// first + B second; three and more: a number of the list's own for (how many of each sort in each part, lowest class, sorts in it).
// The functions return [[note, chance], ...], and work from all the ways the modifiers can lie, each with the chance that the
// weights of their kinds give it.
function solverNotes(M){
  const {top,classOf,draw,prior,given,comesFor}=M.lv, B=top+1, lists=[], byKey=new Map(), drawId=new Map(), picks=new Map(), cuts=[], cutAt=new Map();
  // The cut of the classes 1 to top behind each of the lines ends (class numbers, lowest first): part b holds the classes lo[b] + 1 to hi[b].
  const cutOf=ends=>{ const key=ends.join(); let q=cutAt.get(key); if(!q){ const hi=[...ends,top], lo=[0,...ends], of=[]; for(let c=1;c<=top;c++) of[c]=hi.findIndex(h=>c<=h); q={id:cuts.length,parts:hi.length,lo,hi,of,limit:hi[0]}; cuts.push(q); cutAt.set(key,q); } return q; };
  const listOf=kinds=>{ const key=kinds.join(); let s=byKey.get(key); if(!s){ const sorts=[...new Set(kinds)]; s={id:lists.length,kinds,n:kinds.length,side:kinds.map(g=>g<2?g:M.btypes[g-2].side==="prefix"?0:1),sorts,many:sorts.map(g=>kinds.filter(k=>k===g).length),gone:sorts.flatMap(g=>g>1&&M.hits[g-2]||[]),less:[],plus:[],code:new Map(),notes:[],memo:[new Map(),new Map(),new Map(),new Map(),new Map(),new Map(),new Map()]}; lists.push(s); byKey.set(key,s); } return s; };
  const without=(s,g)=>s.less[g]||(s.less[g]=(()=>{ const k=s.kinds.slice(); k.splice(k.indexOf(g),1); return listOf(k); })());
  const withOne=(s,g)=>s.plus[g]||(s.plus[g]=listOf(s.kinds.concat([g]).sort((a,b)=>a-b)));
  // (memo: 0 move, 1 drop, 2 add, 3 lowest, 4 the ways, 5 what they say of the others, 6 fresh)
  const N=2**20, kept=(memo,key,make)=>{ let v=memo.get(key); if(!v){ const m=new Map(); make((note,p)=>{ if(p>0) m.set(note,(m.get(note)||0)+p); }); let sum=0; for(const p of m.values()) sum+=p; v=[...m].map(([note,p])=>[note,p/sum]); memo.set(key,v); } return v; };
  const two=(a,b)=>a+B*b, pairOf=note=>[note%B,Math.floor(note/B)];
  // The number of a note of three and more. at: for each sort how many are in each part of the cut q; c: the lowest class; mask: the sorts in it.
  const some=(s,q,at,c,mask)=>{ const key=q.id+"|"+at.join(";")+"|"+c+"|"+mask; let id=s.code.get(key); if(id==null){ id=s.notes.length; s.code.set(key,id); s.notes.push({q,at:at.map(r=>r.slice()),c,mask}); } return id; };
  // The sorts of list s in mask, and rows by sort, as those of list t (one that has gone altogether: left out; a new one: none).
  const over=(s,t,mask)=>{ if(s===t) return mask; let out=0; for(let x=0;x<s.sorts.length;x++) if(mask>>x&1){ const y=t.sorts.indexOf(s.sorts[x]); if(y>=0) out|=1<<y; } return out; };
  const rows=(s,t,at,q)=>t.sorts.map(g=>{ const x=s.sorts.indexOf(g); return x<0?new Array(q.parts).fill(0):at[x].slice(); });
  // Of a kind: the chance of a class above lo up to hi.
  const part=(g,lo,hi)=>{ const q=prior(g).cls; let s=0; for(let k=lo+1;k<=hi;k++) s+=q[k]; return s; };
  // The classes above lo up to hi of a kind as [class, chance], in all 1. (Where the kind has none of them every one counts the same.)
  const classes=(g,lo,hi)=>{ const q=prior(g).cls, n=part(g,lo,hi), out=[]; for(let k=lo+1;k<=hi;k++) if(n>0?q[k]>0:true) out.push([k,n>0?q[k]/n:1/(hi-lo)]); return out; };
  const power=(x,n)=>n?x**n:1, choose=(n,k)=>{ let v=1; for(let i=0;i<k;i++) v=v*(n-i)/(i+1); return v; };
  // Every way the modifiers of a list of three or more can lie in the part of the lowest one: for each sort how many are in the lowest
  // class (e) and how many above it (r), with its chance. The other parts are as the note has them.
  const waysOf=(s,note)=>{
    let out=s.memo[4].get(note); if(out) return out; const {q,at,c,mask}=s.notes[note], b=q.of[c], hi=q.hi[b]; out=[{e:[],p:1}];
    s.sorts.forEach((g,x)=>{ const l=at[x][b], a=part(g,c-1,c), z=part(g,c,hi), from=mask>>x&1?1:0, most=from?l:0; let sum=0; const each=[];
      for(let n=from;n<=most;n++){ const w=choose(l,n)*(a+z>0?power(a/(a+z),n)*power(z/(a+z),l-n):1); if(w>0 || most===from){ sum+=w; each.push([n,w]); } }
      // (Levels that no orb gives these modifiers: every way counts the same.)
      out=out.flatMap(w=>(sum>0?each.map(([n,v])=>[n,v/sum]):Array.from({length:most-from+1},(_,n)=>[from+n,1/(most-from+1)])).map(([n,v])=>({e:w.e.concat([n]),p:w.p*v}))); });
    out=out.filter(w=>w.p>0).map(w=>({e:w.e,r:at.map((row,x)=>row[b]-w.e[x]),p:w.p}));
    s.memo[4].set(note,out); return out;
  };
  // Of modifiers of these sorts (r of each) with classes above lo up to hi: the lowest class and the sorts in it. put(class, mask, p).
  const settle=(s,r,lo,hi,p,put)=>{
    const on=r.map((n,x)=>n?x:-1).filter(x=>x>=0), none=x=>!(part(s.sorts[x],lo,hi)>0), share=(x,from)=>none(x)?(hi-from)/(hi-lo):part(s.sorts[x],from,hi)/part(s.sorts[x],lo,hi); let sum=0; const out=[];
    for(let c=lo+1;c<=hi;c++){
      const from=on.map(x=>share(x,c-1)), above=on.map(x=>share(x,c));
      for(let bits=1;bits<1<<on.length;bits++){ let v=p, mask=0; for(let i=0;i<on.length;i++){ const n=r[on[i]]; if(bits>>i&1){ v*=power(from[i],n)-power(above[i],n); mask|=1<<on[i]; } else v*=power(above[i],n); } if(v>1e-300){ sum+=v; out.push([c,mask,v]); } }
    }
    for(const [c,mask,v] of out) put(c,mask,v*p/sum);
  };
  // Which sort the lowest one is of, among e of each sort in class c (of those with the same level any). An array by sort.
  const pick=(s,e,c)=>{
    const key=s.sorts.map((g,x)=>e[x]?g+"x"+e[x]:"").join()+"|"+c; let v=picks.get(key); if(v) return v; const at=s.sorts.map((g,x)=>e[x]?(prior(g).at[c].length?prior(g).at[c]:[[c>1?M.lines[c-2]:0,1]]):null);
    v=at.map((a,x)=>{ if(!a) return 0; let sum=0;
      for(const [l,p] of a){ let poly=[1]; at.forEach((b,y)=>{ const n=e[y]-(x===y?1:0); if(!b || !n) return; let gt=0, eq=0; for(const [m,q] of b){ if(m>l) gt+=q; else if(m===l) eq+=q; } for(let i=0;i<n;i++){ const next=new Array(poly.length+1).fill(0); poly.forEach((w,j)=>{ next[j]+=w*gt; next[j+1]+=w*eq; }); poly=next; } }); poly.forEach((w,j)=>{ sum+=p*w/(j+1); }); }
      return sum*e[x]; });
    const n=v.reduce((a,b)=>a+b,0); v=v.map(x=>x/n); picks.set(key,v); return v;
  };
  // The note of what is left of a list s of three or more when one of sort x has gone. at: what is left of each sort in each part of the
  // cut q; e and r: the same for the part of the lowest class c, those in that class and those above it. low: the part that the one
  // which has gone was in, when it was the highest of its sort there (else -1).
  const leaves=(put,s,x,q,at,e,r,c,p,low)=>{
    const t=without(s,s.sorts[x]), b=q.of[c];
    if(t.n===2){
      const left=[], one=(g,y,b2,lo,hi)=>{ const all=classes(g,lo,hi); left.push([g,y===x && b2===low?all.map(([k,v],n)=>{ const up=all.slice(n+1).reduce((a,z)=>a+z[1],0); return [k,(v+up)**2-up**2]; }):all]); };
      s.sorts.forEach((g,y)=>{ for(let i=0;i<e[y];i++) left.push([g,[[c,1]]]); for(let i=0;i<r[y];i++) one(g,y,b,c,q.hi[b]); at[y].forEach((n,b2)=>{ if(b2!==b) for(let i=0;i<n;i++) one(g,y,b2,q.lo[b2],q.hi[b2]); }); });
      for(const [a,pa] of left[0][1]) for(const [z,pz] of left[1][1]) put(left[0][0]===left[1][0] && a>z?two(z,a):two(a,z),p*pa*pz); return;
    }
    const now=rows(s,t,at,q), say=(c2,mask,v)=>put(some(t,q,now,c2,over(s,t,mask)),v);
    if(e.some(Boolean)) return say(c,e.reduce((m,v,y)=>v?m|1<<y:m,0),p);
    if(r.some(Boolean)) return settle(s,r,c,q.hi[b],p,say);
    for(let b2=b+1;b2<q.parts;b2++) if(at.some(row=>row[b2])) return settle(s,at.map(row=>row[b2]),q.lo[b2],q.hi[b2],p,say);
  };
  const lessOne=(a,x)=>{ const b=a.slice(); b[x]--; return b; }, lessAt=(at,x,b)=>at.map((row,y)=>y===x?lessOne(row,b):row);
  // The note of an item whose cut goes from q to q2 (a wanted modifier has come or gone). One and two unwanted modifiers have their classes;
  // with more of them a part that is cut up is shared out by the weights.
  const move=(s,note,q,q2)=>{ if(!s.n) return SOLVER_NO_NOTE; if(q===q2 || s.n<3) return [[note,1]]; return kept(s.memo[0],note+N*q2.id,put=>{
    const {c,mask}=s.notes[note], b=q.of[c];
    // (n modifiers of a sort with classes above lo up to hi, over the parts of q2: [[row, chance], ...])
    const share=(g,n,lo,hi)=>{ const to=[], all=part(g,lo,hi); for(let k=0;k<q2.parts;k++){ const l=Math.max(lo,q2.lo[k]), h=Math.min(hi,q2.hi[k]); if(h>l){ const v=all>0?part(g,l,h)/all:(h-l)/(hi-lo); if(v>0) to.push([k,v]); } }
      let out=[[new Array(q2.parts).fill(0),1,n]]; to.forEach(([k],i)=>{ const rest=to.slice(i).reduce((a,z)=>a+z[1],0), v=to[i][1]/rest; out=out.flatMap(([row,p,m])=>{ if(i===to.length-1){ const r2=row.slice(); r2[k]+=m; return [[r2,p,0]]; } const l=[]; for(let j=0;j<=m;j++){ const r2=row.slice(); r2[k]+=j; l.push([r2,p*choose(m,j)*power(v,j)*power(1-v,m-j),m-j]); } return l; }); }); return out; };
    for(const w of waysOf(s,note)){
      let all=[[[],w.p]];
      s.sorts.forEach((g,x)=>{ let own=[[new Array(q2.parts).fill(0),1]]; own[0][0][q2.of[c]]+=w.e[x];
        const more=(n,lo,hi)=>{ if(!n) return; const l=share(g,n,lo,hi), m=new Map(); for(const [row,p] of own) for(const [r2,v] of l){ const sum=row.map((z,k)=>z+r2[k]), key=sum.join(); const e=m.get(key); if(e) e[1]+=p*v; else m.set(key,[sum,p*v]); } own=[...m.values()]; };
        more(w.r[x],c,q.hi[b]); s.notes[note].at[x].forEach((n,b2)=>{ if(b2!==b) more(n,q.lo[b2],q.hi[b2]); });
        all=all.flatMap(([at,p])=>own.map(([row,v])=>[at.concat([row]),p*v])); });
      for(const [at,p] of all) put(some(s,q2,at,c,mask),p);
    }
  }); };
  // The ways one of sort x can go: [[chance, note of what is left, by put], ...]. best: the one with the highest level.
  const goes=(s,note,x,best,f)=>{
    const {q,at,c}=s.notes[note], b=q.of[c], m=s.many[x]; let high=-1; if(best) for(let k=q.parts-1;k>=0;k--) if(at[x][k]){ high=k; break; }
    for(const w of waysOf(s,note)){
      const from=best && high===b?(w.r[x]?"r":"e"):null;
      if(best?from==="e":w.e[x]) f(w,best?1:w.e[x]/m,put=>leaves(put,s,x,q,lessAt(at,x,b),lessOne(w.e,x),w.r,c,1,-1));
      if(best?from==="r":w.r[x]) f(w,best?1:w.r[x]/m,put=>leaves(put,s,x,q,lessAt(at,x,b),w.e,lessOne(w.r,x),c,1,best?b:-1));
      for(let k=0;k<q.parts;k++) if(k!==b && at[x][k] && (!best || k===high)) f(w,best?1:at[x][k]/m,put=>leaves(put,s,x,q,lessAt(at,x,k),w.e,w.r,c,1,best?k:-1));
    }
  };
  // One modifier of kind g goes, each of them as likely (best: the player picks the one with the highest level, for a Forgemark).
  const drop=(s,note,g,best)=>kept(s.memo[1],note+N*(g*2+(best?1:0)),put=>{
    if(s.n===1) return put(0,1);
    if(s.n===2){ const c=pairOf(note); if(s.kinds[0]!==s.kinds[1]) put(c[s.kinds[0]===g?1:0],1); else { put(c[0],best?1:0.5); if(!best) put(c[1],0.5); } return; }
    goes(s,note,s.sorts.indexOf(g),best,(w,p,left)=>left((n,v)=>put(n,w.p*p*v)));
  });
  // The same with the two kinds of chance apart: for every way the modifiers can lie (which is as it is) the notes that can follow
  // for every modifier that can go (which is drawn): [[[note, ...], ...], ...].
  const dropped=(s,note,g,best)=>{
    if(s.n===1) return [[[0]]]; if(s.n===2){ const c=pairOf(note); return [s.kinds[0]!==s.kinds[1]?[[c[s.kinds[0]===g?1:0]]]:best?[[c[0]]]:[[c[0]],[c[1]]]]; }
    const by=new Map(); goes(s,note,s.sorts.indexOf(g),best,(w,p,left)=>{ const l=new Set(); left((n,v)=>{ if(v>0) l.add(n); }); if(!by.has(w)) by.set(w,[]); by.get(w).push([...l]); }); return [...by.values()];
  };
  // What a note says of the others of each side, for every way the levels can lie: [{p, known, gone, name}, ...] (see given in solverLines).
  const knownOf=(s,note)=>{
    let out=s.memo[5].get(note); if(out) return out; const {gone}=s;
    if(s.n<3){ const known=[[],[]]; (s.n===1?[note]:pairOf(note)).forEach((c,i)=>{ if(s.kinds[i]<2) known[s.kinds[i]].push([c-1,c,1]); }); if(s.n===2 && s.kinds[1]<2 && s.kinds[0]===s.kinds[1] && note%B===Math.floor(note/B)) known[s.kinds[0]]=[[note%B-1,note%B,2]]; out=[{p:1,known,gone}]; }
    else { const {q,at,c}=s.notes[note], b=q.of[c]; out=waysOf(s,note).map(w=>{ const known=[[],[]]; s.sorts.forEach((g,x)=>{ if(g>1) return; if(w.e[x]) known[g].push([c-1,c,w.e[x]]); if(w.r[x]) known[g].push([c,q.hi[b],w.r[x]]); at[x].forEach((n,k)=>{ if(n && k!==b) known[g].push([q.lo[k],q.hi[k],n]); }); }); return {p:w.p,known,gone}; }); }
    for(const w of out) w.name=w.known.map(l=>l.join(";")).join("/")+"/"+gone.join(); s.memo[5].set(note,out); return out;
  };
  // The classes of a new modifier, drawn as key says, on an item with this note; and for one that is only counted the weight of all of
  // them against the average that solverAdd goes by (room: 1 where the note says nothing of it).
  const fresh=(s,note,key)=>{
    const d=draw(key); if(key>=SOLVER_DRAW_LOW || !s.n) return {cls:d.cls,room:1}; const at=note+N*key; let v=s.memo[6].get(at); if(v) return v;
    const cls=new Float64Array(top+1); let room=0; for(const w of knownOf(s,note)){ const one=given(key,w), p=w.p*one.room; room+=p; for(let c=1;c<=top;c++) cls[c]+=p*one[c]; } for(let c=1;c<=top;c++) cls[c]/=room;
    s.memo[6].set(at,v={cls,room}); return v;
  };
  // The note once one of kind g has come to an item with this note and the cut q, by the class of the new one: a function.
  const joined=(s,note,g,q)=>{
    if(s.n===0) return k=>k; if(s.n===1){ const h=s.kinds[0]; return k=>g===h?two(Math.min(k,note),Math.max(k,note)):g<h?two(k,note):two(note,k); }
    const t=withOne(s,g), mine=t.sorts.indexOf(g), own=1<<mine; let at, c, mask=0;
    if(s.n===2){ const l=pairOf(note); at=t.sorts.map(()=>new Array(q.parts).fill(0)); c=Math.min(...l); l.forEach((v,i)=>{ const x=t.sorts.indexOf(s.kinds[i]); at[x][q.of[v]]++; if(v===c) mask|=1<<x; }); }
    else { const n=s.notes[note]; at=rows(s,t,n.at,q); c=n.c; mask=over(s,t,n.mask); }
    return k=>some(t,q,at.map((row,x)=>x===mine?row.map((v,b)=>b===q.of[k]?v+1:v):row),Math.min(k,c),k<c?own:k===c?mask|own:mask);
  };
  // One of kind g comes, drawn as key says, on an item with the cut q.
  const add=(s,note,g,key,q)=>{ let id=drawId.get(key); if(id==null) drawId.set(key,id=drawId.size); return kept(s.memo[2],note+N*(q.id+256*(g+256*id)),put=>{
    const d=draw(key), {cls}=fresh(s,note,key), then=joined(s,note,g,q); for(let c=1;c<=top;c++) if(d.cls[c]>0) put(then(c),cls[c]);
  }); };
  // The same for solverEnds: what can come whatever is on the item. Each entry is a place (place: of a note) that a modifier of a
  // kind leads to, or, for one that is only counted, a question: do the places that are of use (ok) take in one that can come? A
  // modifier followed by name cannot while one of its group is on the item, and that can be one that is only counted (others: the
  // sides that have such a one, see solverOthers; held: the clusters that a crafted one keeps out).
  const coming=(s,note,g,key,q,place,others,held)=>{
    const d=draw(key), then=joined(s,note,g,q), can=[]; for(let c=1;c<=top;c++) if(d.cls[c]>0) can[c]=place(then(c));
    if(key<SOLVER_DRAW_LOW) return [ok=>comesFor(key,held.length?s.gone.concat(held):s.gone,can.map(ok))];
    return (M.hits[g-2]||[]).some(c=>others&1 && M.cw[c].prefix[0]>0 || others&2 && M.cw[c].suffix[0]>0)?[]:can.filter(i=>i!=null).map(i=>[[[i]]]);
  };
  // What the omen takes, when it is an unwanted modifier for certain: [[chance, kind, note of the rest], ...], or null.
  const lowest=(s,note,q)=>{
    if(!s.n) return null; const memo=s.memo[3], key=note+N*q.id; if(memo.has(key)) return memo.get(key);
    let out=null; const m=new Map(), put=(g,rest,p)=>{ if(p>0){ const k=rest+N*g; m.set(k,(m.get(k)||0)+p); } }, L=q.limit;
    if(s.n===1){ if(note<=L) put(s.kinds[0],0,1); }
    else if(s.n===2){ const [a,b]=pairOf(note), [g,h]=s.kinds; if(Math.min(a,b)<=L){ if(a!==b) (a<b?put(g,b,1):put(h,a,1)); else if(g===h) put(g,a,1); else { const v=pick(s,[1,1],a); put(g,a,v[0]); put(h,a,v[1]); } } }
    else { const {at,c}=s.notes[note], b=q.of[c]; if(c<=L) for(const w of waysOf(s,note)) pick(s,w.e,c).forEach((v,x)=>{ if(v>0) leaves((rest,p)=>put(s.sorts[x],rest,p),s,x,q,lessAt(at,x,b),lessOne(w.e,x),w.r,c,w.p*v,-1); }); }
    if(m.size){ let sum=0; for(const p of m.values()) sum+=p; out=[...m].map(([k,p])=>[p/sum,Math.floor(k/N),k%N]); }
    memo.set(key,out); return out;
  };
  // The note for these classes of the modifiers of a list (in its order; of one kind the lowest first) on an item with the cut q.
  const noteOf=(s,c,q)=>{
    if(!s.n) return 0; if(s.n===1) return c[0]; if(s.n===2) return s.kinds[0]===s.kinds[1] && c[0]>c[1]?two(c[1],c[0]):two(c[0],c[1]);
    const at=s.sorts.map(()=>new Array(q.parts).fill(0)), least=Math.min(...c); let mask=0; c.forEach((v,i)=>{ const x=s.sorts.indexOf(s.kinds[i]); at[x][q.of[v]]++; if(v===least) mask|=1<<x; }); return some(s,q,at,least,mask);
  };
  // The note of a real item: found is its unwanted modifiers as [kind, level], in any order.
  const read=(found,q)=>{ const list=found.slice().sort((a,b)=>a[0]-b[0] || a[1]-b[1]), s=listOf(list.map(x=>x[0])); return {list:s,note:noteOf(s,list.map(x=>classOf(x[1])),q)}; };
  // The lowest class on an item with this note.
  const least=(s,note)=>s.n===1?note:s.n===2?Math.min(...pairOf(note)):s.notes[note].c;
  return {cutOf,listOf,without,withOne,move,drop,dropped,fresh,add,coming,lowest,read,noteOf,pick,least,lists,pairOf};
}
// The kinds of the unwanted modifiers of an item, sorted: 0 and 1 for the others of a side, 2 + k for kind k. (Plain ones only:
// crafted, desecrated and fractured modifiers are not counted.)
function solverKinds(M,s){
  const list=[]; for(let n=0;n<s.j.prefix;n++) list.push(0); for(let n=0;n<s.j.suffix;n++) list.push(1);
  for(let k=0;k<s.b.length;k++) if(s.b[k] && M.btypes[k].flag!=="c" && M.btypes[k].flag!=="d") for(let n=0;n<s.b[k];n++) list.push(k+2);
  return list;
}
// The cut of the classes that belongs to an item: at the lines of the wanted modifiers on it that can be removed. (Its limit is the last
// class below all of these.)
function solverCut(M,s){ const ends=[]; for(let i=0;i<M.n;i++) if(s.t[i] && !s.f[i]){ const line=s.c[i]?M.T[i].madeLine:M.T[i].line; if(!ends.includes(line)) ends.push(line); } return M.notes.cutOf(ends.sort((a,b)=>a-b)); }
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
//  hd: 1 while there is one that cannot (on the other side, or of another lord): it is the one that jd counts,
//  am: the side of the Mark of the Abyssal Lord on the item ("" when there is none); it is a crafted modifier,
//  note: what is known of the levels of its unwanted modifiers (only in a search with levels, see solverNotes),
//  rn: the runes in the item's sockets, one bit each (only in a craft whose runes are steps; 0 otherwise),
//  mk: {prefix, suffix} the Forgemarks on each side, by grade [plain, Greater, Perfect],
//  up: the wanted modifiers with an Upgrading Forgemark on them (on the tier just below the wanted one, or on one that
//  is good enough), one bit each (0: none). The Reforge gives the wanted modifier, fractured, in both cases,
//  nq: the wanted modifiers that are on the item at a tier which only has the value asked for with the quality of the
//  craft's catalysts, one bit each (0: none), q: 1 once those catalysts have been used (the last step of a craft)}
const SOLVER_DEAD="dead";
function solverFresh(M){ return {r:"normal",pend:0,os:"any",ol:0,u:0,hd:0,am:"",rn:0,t:M.T.map(()=>0),f:M.T.map(()=>0),c:M.T.map(()=>0),b:M.btypes.map(()=>0),
  j:{prefix:0,suffix:0},jc:{prefix:0,suffix:0},jd:{prefix:0,suffix:0},jf:{prefix:0,suffix:0},mk:{prefix:[0,0,0],suffix:[0,0,0]},up:0,nq:0,q:0}; }
function solverClone(s){ return {r:s.r,pend:s.pend,os:s.os,ol:s.ol,u:s.u,hd:s.hd,am:s.am,rn:s.rn,t:s.t.slice(),f:s.f.slice(),c:s.c.slice(),b:s.b.slice(),j:{...s.j},jc:{...s.jc},jd:{...s.jd},jf:{...s.jf},
  mk:{prefix:s.mk.prefix.slice(),suffix:s.mk.suffix.slice()},up:s.up,nq:s.nq,q:s.q}; }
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
  return s.k=k+"|"+s.j.prefix+s.j.suffix+s.jc.prefix+s.jc.suffix+s.jd.prefix+s.jd.suffix+s.jf.prefix+s.jf.suffix+(s.u?"u":s.hd?"h":"")+(s.am?"a"+s.am[0]:"")+(s.rn?"r"+s.rn:"")+(solverMarked(s)?"m"+s.mk.prefix.join("")+s.mk.suffix.join("")+(s.up?"^"+s.up:""):"")+(s.nq?"n"+s.nq:"")+(s.q?"Q":"")+(s.note?"~"+s.note:"");
}
// The position of a real item. A modifier that satisfies a target counts as that target; one of a target's group as
// its blocker; anything else as "other". A fractured or crafted flag that the goal cannot live with makes it dead.
// It is called dead as well when it has a modifier that the plan does not know: one in a wanted one's place of a kind that it never comes to, or
// an Upgrading Forgemark on one that it has no use for. With a list (odd) such modifiers are put on that instead, and the answer is for
// the item without them: then dead is only an item that is lost.
function solverPosition(M,st,odd){
  const s=solverFresh(M); s.r=st.rarity; s.pend=st.pending||0; s.rn=solverRuneBits(st.runes); s.q=M.quality&&st.quality&&st.quality.tag===M.quality.tag&&st.quality.pct>=M.quality.percent?1:0;      // (the quality that the craft's catalysts bring, no other)
  if(s.pend && st.owed){ s.os=st.owed.side; s.ol=st.owed.minLvl; }
  const found=M.lines?[]:null;                                       // (the plain unwanted modifiers, with their levels)
  for(const m of st.mods){
    // An Unrevealed Desecrated modifier that can still become the wanted one (its side, the lord a lich omen named,
    // the minimum level of an Ancient bone); any other is a desecrated modifier that was not asked for.
    if(m.keeps){ const i=M.T.findIndex(t=>(t.nextType!=null || t.lockable) && t.id===m.keeps.id && t.side===m.type && m.keeps.ti-1<=t.tier); if(i>=0) s.up|=1<<i; else if(odd) odd.push(m); else return SOLVER_DEAD; continue; }
    if(m.mark){ s.mk[m.type][SOLVER_GRADES.indexOf(m.mark)]++; continue; }
    if(isAbyssMark(m) && !M.T.some(t=>t.id===m.id && t.side===m.type)){ if(m.fractured) return SOLVER_DEAD; s.am=m.type; continue; }
    if(m.unrevealed){ const D=M.des; if(D && m.type===D.side && (!m.lord || m.lord===T_LORD(M,D)) && D.level>=(m.minLvl||0)) s.u=1; else { s.jd[m.type]++; s.hd=1; } continue; }
    const i=M.T.findIndex((t,k)=>!s.t[k] && simSatisfies(m,t.flat));
    if(i>=0){ s.t[i]=1; s.f[i]=m.fractured?1:0; s.c[i]=m.crafted||M.T[i].either?1:0; if(m.ti>M.T[i].strict) s.nq|=1<<i; continue; }
    const mask=solverMask(M,m);
    if(m.fractured){
      // An unwanted modifier that can never be removed ends the craft, unless other modifiers may stay and this is
      // one of them (not marked for removal, not in a wanted modifier's way): it then stays for good and keeps its slot.
      if(M.leftovers && !mask && !m.crafted && !m.des && !M.mustGo.has(m.id)){ s.jf[m.type]++; continue; }
      return SOLVER_DEAD;
    }
    const marked=!m.crafted && !m.des?M.mustGo.get(m.id):undefined;
    if(marked!=null){ s.b[marked]++; if(found) found.push([marked+2,modLevel(M.C,m)]); continue; }      // one of the starting item's modifiers that are to be removed
    if(mask){
      const k=solverBlockerKind(M,m,mask);
      if(k<0){ if(!odd) return SOLVER_DEAD; odd.push(m); continue; }      // a blocker of a kind the plan does not know: no plan from here
      s.b[k]++; if(found && !m.crafted && !m.des) found.push([k+2,modLevel(M.C,m)]); continue;
    }
    (m.crafted?s.jc:m.des?s.jd:s.j)[m.type]++; if(found && !m.crafted && !m.des) found.push([m.type==="prefix"?0:1,modLevel(M.C,m)]);
  }
  // An item that has lost a must which cannot be put back is one that cannot be finished, as a removal that takes
  // such a modifier says (solverRemove).
  for(let i=0;i<M.n;i++) if(!s.t[i] && M.T[i].lost) return SOLVER_DEAD;
  if(found && found.length) s.note=M.notes.read(found,solverCut(M,s)).note;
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
// The sides on which an item has some of the others that a roll gives, which keep others of their group out: 1 prefix, 2 suffix. And the
// sides on which all the crafted modifiers of the starting item that are only counted are still there (see M.crafts).
const solverOthers=s=>(s.j.prefix+s.jf.prefix?1:0)|(s.j.suffix+s.jf.suffix?2:0), solverHeld=(M,s)=>M.sides.filter(x=>s.jc[x]>0 && s.jc[x]>=M.crafts[x].n);
const solverDesecrated=(M,s)=>!!s.u || M.T.some((t,i)=>t.des && s.t[i]) || s.jd.prefix+s.jd.suffix>0 || M.btypes.some((b,k)=>b.flag==="d" && s.b[k]>0);
const solverBlocked=(M,s,i)=>M.btypes.some((b,k)=>s.b[k]>0 && b.mask.includes(i));
// Finished: every must is on the item and at least M.need wanted modifiers in all; nothing that has to go is left
// (a modifier marked for removal, a crafted or desecrated modifier that was not asked for); and no other modifier
// at all, unless other modifiers may stay.
function solverDone(M,s){
  if(s===SOLVER_DEAD || s.pend!==0 || s.u || s.am || solverMarked(s)) return false;
  // A desecrated modifier that is still to come needs a Rare item with a slot open on its side.
  if(M.reserve && (s.r!=="rare" || solverCount(M,s,M.reserve)>=craftLimits(solverCap(M,s),"rare")[M.reserve])) return false;
  // (A wanted modifier at a tier that needs the quality counts once the catalysts have been used.)
  let on=0; for(let i=0;i<M.n;i++){ if(s.t[i] && (s.q || !(s.nq>>i&1))) on++; else if(M.T[i].must) return false; }
  if(on<M.need) return false;
  if(s.jc.prefix+s.jc.suffix+s.jd.prefix+s.jd.suffix) return false;
  for(let k=0;k<s.b.length;k++) if(s.b[k] && (!M.leftovers || M.btypes[k].go)) return false;
  return M.leftovers || s.j.prefix+s.j.suffix===0;
}

// ---------- what a step can do to a position: [[chance, position, what happened], ...] or null when it cannot be used ----------
// (With M.track every result has a fourth entry, the change to the unwanted modifiers, or null when there is none: o: one of
// that kind goes (best: the player picks it), i: one of that kind comes, drawn as key says (solverLines); z: they are those of
// a fresh base (1), of the starting item (2), or none before the add (3). Kinds as in solverKinds.)
function solverAdd(M,s,sideList,L,rarity){
  const lim=craftLimits(solverCap(M,s),rarity), out=[]; let total=0;
  const l=M.track?M.levels.indexOf(L):-1, comes=(i,key)=>l<0?null:{i,key};
  const present=x=>s.j[x]+s.jf[x], held=solverHeld(M,s);        // the others on side x that take groups out of the pool; the crafted ones that do
  for(const x of sideList){
    if(solverCount(M,s,x)>=lim[x]) continue;
    const y=x==="prefix"?"suffix":"prefix", kx=Math.min(M.most,present(x)), ky=Math.min(M.most,present(y));
    let jw=M.free[x][L][kx][ky];
    // A named modifier on the item takes the clusters of its groups out of the pool for certain.
    if(M.named.length || held.length){ const gone=new Set(), out=c=>{ if(!gone.has(c)){ gone.add(c); jw-=M.cw[c][x][L]*(1-M.taken[x][kx][c])*(1-M.taken[y][ky][c]); } };
      for(const k of M.named) if(s.b[k]) M.hits[k].forEach(out); held.forEach(z=>M.crafts[z].clusters.forEach(out));
      if(jw<1e-12) jw=0; }
    if(jw>0){ const u=solverClone(s); u.r=rarity; u.j[x]++; total+=jw; out.push([jw,u,"another "+x,comes(x==="prefix"?0:1,l<0?0:solverDrawKey(M,x,l,kx,ky))]); }
    M.T.forEach((t,i)=>{
      if(t.des || t.side!==x || s.t[i] || solverBlocked(M,s,i)) return;
      const h=M.hit[i][L], w=M.low[i][L];
      if(h>0){ const u=solverClone(s); u.r=rarity; u.t[i]=1; if(t.either) u.c[i]=1; total+=h; out.push([h,u,"hits "+t.name]); }
      const hq=M.hitQ[i][L]; if(hq>0){ const u=solverClone(s); u.r=rarity; u.t[i]=1; if(t.either) u.c[i]=1; u.nq|=1<<i; total+=hq; out.push([hq,u,SOLVER_NEEDS_QUALITY+"hits "+t.name]); }
      if(w>0){ const u=solverClone(s); u.r=rarity; u.b[t.lowType]++; total+=w; out.push([w,u,"a tier of "+t.name+" that is too low",comes(t.lowType+2,SOLVER_DRAW_LOW+i*M.levels.length+l)]); }
    });
    M.btypes.forEach((b,k)=>{
      if(b.side!==x || !(M.bw[k][L]>0)) return;
      // Not while a wanted modifier it would be in the way of is on the item, nor while a modifier of its own group is
      // (one of its kind, on either side, crafted, desecrated or named).
      if(b.mask.some(i=>s.t[i]) || M.clash[k].some(q=>s.b[q]>0) || held.some(z=>M.crafts[z].kinds.includes(k))) return;
      const u=solverClone(s); u.r=rarity; u.b[k]++;
      total+=M.bw[k][L]; out.push([M.bw[k][L],u,b.name?"brings back "+b.name+", which was marked for removal":b.flag==="n"?"a tier of "+M.T[b.mask[0]].name+" that is one too low":"a modifier that blocks "+b.mask.map(i=>M.T[i].name).join(" and "),comes(k+2,SOLVER_DRAW_KIND+k*M.levels.length+l)]);
    });
  }
  if(!(total>0)) return null;
  return out.map(([w,u,why,chg])=>[w/total,u,why,chg]);
}
// One removal among the modifiers that are not fractured, on the given sides.
function solverRemove(M,s,sideList){
  const out=[]; let count=0;
  M.T.forEach((t,i)=>{
    if(!s.t[i] || s.f[i] || !sideList.includes(t.side)) return;
    // A desecrated keeper, or one that had to be crafted and has no essence, cannot be put back once it is gone.
    // If it is a must that ends the craft (t.lost); if not, the item simply goes on without it.
    const gone=t.lost?SOLVER_DEAD:(()=>{ const u=solverClone(s); u.t[i]=0; u.c[i]=0; u.nq&=~(1<<i); return u; })();
    out.push([1,gone,"loses "+t.name]); count++;
  });
  M.btypes.forEach((b,k)=>{ if(s.b[k] && sideList.includes(b.side)){ const u=solverClone(s); u.b[k]--; out.push([s.b[k],u,b.name?"removes "+b.name:"removes a blocker",M.track && b.flag!=="c" && b.flag!=="d"?{o:k+2}:null]); count+=s.b[k]; } });
  if(s.u && sideList.includes(M.des.side)){ const u=solverClone(s); u.u=0; out.push([1,u,"removes the Unrevealed Desecrated modifier"]); count++; }
  if(s.am && sideList.includes(s.am)){ const u=solverClone(s); u.am=""; out.push([1,u,"removes the Mark of the Abyssal Lord"]); count++; }
  for(const x of sideList) for(const [bag,what] of [["j","another "+x],["jc","a crafted "+x],["jd",s.hd?"the Unrevealed Desecrated modifier":"a desecrated "+x]]){
    if(s[bag][x]){ const u=solverClone(s); u[bag][x]--; if(bag==="jd") u.hd=0; out.push([s[bag][x],u,"removes "+what,M.track && bag==="j"?{o:x==="prefix"?0:1}:null]); count+=s[bag][x]; }
  }
  if(!count) return null;
  return out.map(([w,u,why,chg])=>[w/count,u,why,chg]);
}
// How many modifiers on one side a removal could take (everything there that is not fractured).
function solverRemovable(M,s,side){
  let c=s.j[side]+s.jc[side]+s.jd[side]+(s.am===side?1:0)+(s.u && M.des.side===side?1:0);
  M.T.forEach((t,i)=>{ if(s.t[i] && !s.f[i] && t.side===side) c++; });
  M.btypes.forEach((b,k)=>{ if(b.side===side) c+=s.b[k]; });
  return c;
}
function solverChain(outs,next){
  if(!outs) return null; const all=[];
  for(const [p,u,why,chg] of outs){
    if(u===SOLVER_DEAD){ all.push([p,u,why]); continue; }
    const more=next(u); if(!more) return null;
    for(const [q,v,why2,then] of more) all.push([p*q,v,why+", then "+why2,chg||then?Object.assign({},chg,then):null]);
  }
  return all;
}
// Two draws that give the same item (a tier of a wanted modifier that is too low, and another modifier of its group): one change
// with the chance of each (from: [[key, chance], ...]).
function solverBoth(a,p,b,q){
  const from=(a.from||[[a.key,p]]).map(x=>x.slice()); for(const [key,r] of b.from||[[b.key,q]]){ const e=from.find(x=>x[0]===key); if(e) e[1]+=r; else from.push([key,r]); }
  return from.length>1?Object.assign({},a,{from}):a;
}
function solverMerge(outs){
  const m=new Map();
  for(const [p,u,why,chg] of outs){ const k=solverKey(u), e=m.get(k); if(e){ if(chg && e[3] && chg.i!=null && e[3].i===chg.i) e[3]=solverBoth(e[3],e[0],chg,p); e[0]+=p; if(e[2].indexOf(why)<0 && e[2].length<160) e[2]+=" / "+why; } else m.set(k,[p,u,why,chg||null]); }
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
// How a result reads that brings a wanted modifier at a tier which has the value asked for only with the quality.
const SOLVER_NEEDS_QUALITY="at a tier that needs the quality: ";
// What one of the engine's actions does to a position, or null when it cannot be used there.
function solverOutcomes(M,s,a){
  const C=M.C, both=M.sides, sidesOf=x=>x==="any"?both:[x];
  // Modifiers the last orb still owes come first: the next one is drawn on the side and from the level noted.
  if(s!==SOLVER_DEAD && s.pend>0) return a.kind!=="roll"?null
    :solverAdd(M,Object.assign(solverClone(s),s.pend>1?{pend:s.pend-1}:{pend:0,os:"any",ol:0}),sidesOf(s.os),s.ol,"rare");
  // An Unrevealed Desecrated modifier can be revealed at any time; until then it is a modifier like the others, on its side. (An
  // essence before the reveal can be worth it: what it takes may be the unrevealed one, and then the reveal is saved.)
  if(s!==SOLVER_DEAD && s.u && !solverMarked(s) && a.kind==="reveal"){
    const D=M.des, hit=solverBlocked(M,s,D.i)?0:a.echoes?1-(1-D.chance)*(1-D.chance):D.chance, out=[];
    if(hit>0){ const v=solverClone(s); v.u=0; v.t[D.i]=1; out.push([hit,v,"reveals "+M.T[D.i].name]); }
    if(hit<1){ const w=solverClone(s); w.u=0; w.jd[D.side]++; out.push([1-hit,w,"reveals a desecrated modifier that was not asked for"]); }
    return out;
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
    if(a.cls.lock!=null){ const i=a.cls.lock, t=M.T[i]; if(!t.lockable || !s.t[i] || s.c[i]) return null; u.t[i]=0; u.nq&=~(1<<i); u.up|=1<<i; return [[1,u,"an Upgrading Forgemark on "+t.name]]; }
    if(a.cls.up!=null){ const t=M.T[a.cls.up]; if(t.nextType==null || !s.b[t.nextType]) return null; u.b[t.nextType]--; u.up|=1<<a.cls.up; return [[1,u,"an Upgrading Forgemark on the tier just below "+t.name,M.track?{o:t.nextType+2,best:true}:null]]; }
    if(a.cls.j){ if(!s.j[a.cls.j]) return null; u.j[a.cls.j]--; u.mk[a.cls.j][g]++; return [[1,u,"a "+(g?a.grade[0].toUpperCase()+a.grade.slice(1)+" ":"")+"Forgemark in place of another "+a.cls.j,M.track?{o:a.cls.j==="prefix"?0:1,best:true}:null]]; }
    const k=a.cls.b, b=M.btypes[k]; if(!b || !s.b[k] || b.flag==="c" || b.flag==="d") return null;
    u.b[k]--; u.mk[b.side][g]++;
    return [[1,u,"a "+(g?a.grade[0].toUpperCase()+a.grade.slice(1)+" ":"")+"Forgemark in place of "+(b.name||"a modifier that blocks "+b.mask.map(i=>M.T[i].name).join(" and ")),M.track?{o:k+2,best:true}:null]];
  }
  if(s!==SOLVER_DEAD && a.kind==="reforge"){
    if(!solverMarked(s)) return null;
    // The Upgrading ones first (the engine's order: by side, then by modifier): the wanted tier for certain, fractured.
    if(s.up){ const i=solverNextUpgrade(M,s), u=solverClone(s); u.up&=~(1<<i); u.t[i]=1; u.f[i]=1; if(M.T[i].either) u.c[i]=1; return [[1,u,"lifts a modifier to "+M.T[i].name+", fractured"]]; }
    const x=solverMarks(s,"prefix")?"prefix":"suffix", g=s.mk[x].findIndex(n=>n>0), u=solverClone(s); u.mk[x][g]--;
    const drawn=solverAdd(M,u,[x],MARK_GRADES[SOLVER_GRADES[g]].minLvl,"rare"); if(!drawn||!drawn.length) return null;
    const out=[]; let dead=0;
    for(const [p,v,why] of drawn){
      const i=M.T.findIndex((t,k)=>v.t[k] && !u.t[k]);
      // (The new modifier is fractured, so it is none of the unwanted ones: no change to note.)
      if(i>=0){ v.f[i]=1; out.push([p,v,why+", fractured"]); continue; }
      if(v.j[x]>u.j[x] && M.leftovers){ v.j[x]--; v.jf[x]++; out.push([p,v,"another "+x+", fractured: it stays for good"]); continue; }
      dead+=p;
    }
    if(dead>0) out.push([dead,SOLVER_DEAD,"a fractured modifier that has to go"]);
    return out;
  }
  if(s!==SOLVER_DEAD && (solverMarked(s) || s.q) && a.kind!=="restart" && a.kind!=="rebuy") return null;      // (with a mark only mark and Reforge; after the catalysts nothing)
  if(a.kind==="restart") return C.basePrice==null||solverKey(s)===M.freshKey?null:[[1,solverFresh(M),"a fresh base",M.track?{z:1}:null]];
  // Another item like the starting one: from any item but that one itself (and pointless when it cannot be finished).
  if(a.kind==="rebuy") return C.startPrice==null||solverKey(s)===M.startKey||M.startPosition===SOLVER_DEAD?null:[[1,solverClone(M.startPosition),"the starting item again",M.track?{z:2}:null]];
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
      const four=solverAdd(M,Object.assign(solverFresh(M),{r:"rare",pend:3,rn:s.rn}),both,0,"rare"); if(M.track && four) four.forEach(o=>{ o[3]=Object.assign({z:3},o[3]); }); return four;
    }
    case "annul": {
      if(a.side!=="des") return s.r==="normal"?null:solverRemove(M,s,sidesOf(a.side));
      // Omen of Light: the Annulment takes the desecrated modifier and nothing else, whichever it is.
      if(s.u){ const u=solverClone(s); u.u=0; return [[1,u,"removes the Unrevealed Desecrated modifier"]]; }
      const mine=M.T.findIndex((t,i)=>t.des && s.t[i]); if(mine>=0){ if(M.T[mine].lost) return [[1,SOLVER_DEAD,"loses "+M.T[mine].name]]; const u=solverClone(s); u.t[mine]=0; return [[1,u,"removes "+M.T[mine].name]]; }
      for(const x of M.sides) if(s.jd[x]){ const u=solverClone(s); u.jd[x]--; u.hd=0; return [[1,u,s.hd?"removes the Unrevealed Desecrated modifier":"removes the desecrated modifier"]]; }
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
        u.jd[x]++; u.hd=1; return [[1,u,"an Unrevealed Desecrated "+x+" that was not asked for in place of the Mark"]]; }
      // Without the Mark: a slot open on that side.
      if(solverCount(M,s,D.side)>=craftLimits(solverCap(M,s),"rare")[D.side]) return null;
      const u=solverClone(s); u.u=1; return [[1,u,"an Unrevealed Desecrated modifier"]];
    }
    case "chaos": {
      if(s.r!=="rare") return null;
      // (Omen of Whittling is a step of the search with levels only, solverLevelGraph.)
      return solverWhittles(a)?null:solverChain(solverRemove(M,s,sidesOf(a.removal)),u=>solverAdd(M,u,both,a.minLvl,"rare"));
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
      const put=u=>{ if(solverCount(M,u,t.side)>=lim[t.side]) return null; const v=solverClone(u); v.r="rare"; v.t[i]=1; v.c[i]=1; if(recipe.output.fractured) v.f[i]=1; if(recipe.ti>t.strict) v.nq|=1<<i; return [[1,v,(recipe.ti>t.strict?SOLVER_NEEDS_QUALITY:"")+"adds "+t.name]]; };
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
    case "quality": {
      // The catalysts: the last step, on an item that is finished but for the quality. (What another step leaves of the quality is
      // not documented, so nothing comes after them.)
      if(!s.nq || s.q || !M.quality) return null; const u=solverClone(s); u.q=1;
      return solverDone(M,u)?[[1,u,"the quality that "+M.T.filter((t,i)=>s.nq>>i&1).map(t=>t.name).join(" and ")+" need"+(s.nq&(s.nq-1)?"":"s")]]:null;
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
        const u=solverClone(s); u.j[x]--; u.jf[x]++; out.push([s.j[x],u,"locks another "+x+", which now stays for good",M.track?{o:x==="prefix"?0:1}:null]); pool+=s.j[x];
      }
      if(fatal){ out.push([fatal,SOLVER_DEAD,"locks a modifier that has to go"]); pool+=fatal; }
      if(pool<4) return null;
      return out.map(([w,u,why,chg])=>[w/pool,u,why,chg]);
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

// ---------- work that takes long ----------
// A search can take minutes. So whatever takes long in it is a generator (function*, its name ends in Work): every now and then it hands over (yield), with a
// word on how far it is, and who drives it says when it goes on. The page drives it from a worker, which can answer in between, show how
// far it is, and end it: SOLVER_STOP is thrown in then (generator.throw), and what is in hand is the answer (solverPlanWork). Everybody else calls the function
// without Work, which runs it to its end at once.
// The word: {what, done, of}: what it works on (list, solve, levels, ...), and how much of about how much there is, where that is known.
const SOLVER_STOP=Symbol("stop");
function solverRun(work){ for(;;){ const {done,value}=work.next(); if(done) return value; } }
// The same work, with more in its words.
function* solverTold(work,more){
  let step=work.next(); while(!step.done){ let end=null; try{ yield Object.assign({},step.value,more); }catch(e){ end=e; } step=end?work.throw(end):work.next(); } return step.value;
}
function* solverApartWork(work){
  const gaps=new Set(priceGaps), zero=new Set(priceZero);
  try{ return yield* work; } finally{ priceGaps=gaps; priceZero=zero; }
}

// ---------- solving ----------
// The positions that can come up, and every step that can be taken in each with where it leads. Prices play no
// part here, so one graph serves every price table.
function solverGraph(C,opts){ return solverRun(solverGraphWork(C,opts)); }
function* solverGraphWork(C,opts){ return yield* solverApartWork(solverListWork(solverContext(C,opts),opts||{})); }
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
function* solverListWork(C,opts){
  const league=C.league||"challenge", maxStates=opts.maxStates||SOLVER_MAX_POSITIONS, maxMarks=opts.maxMarks==null?SOLVER_MAX_MARKS:opts.maxMarks;
  // A tool with no price at all is left out: the engine would count it at a rough guess (2 ex for an omen that may
  // cost a thousand, nothing for an orb), and a plan cannot be ranked on that. opts.guessed: true keeps such tools
  // in; the plan then says that it is not reliable. leftOut names what was left out, so the user can enter a price.
  const priced=k=>k===NEW_BASE || k===SAME_ITEM || priceSource(keyName(k).name)!=="guess", leftOut=new Set(), whittles=[];
  const lifter=craftMenu(C).find(a=>a.kind==="mark" && a.grade==="upgrading");
  const catalyst=craftMenu(C).find(a=>a.kind==="quality"), usable=a=>!!a && Object.keys(a.ledger).every(k=>toolAvailable(k,league) && (opts.guessed || priced(k)));
  const M=solverModel(C,{lifts:maxMarks>0 && !!lifter && Object.keys(lifter.ledger).every(k=>opts.guessed || priced(k)),quality:usable(catalyst)}); M.maxMarks=maxMarks;
  // (Where every modifier has the same level, as on jewels, the lowest is any of them: the omen does nothing there.)
  const depths=new Set([...C.start.mods,...M.T.filter(t=>t.des).map(t=>t.flat),...M.T.flatMap(t=>t.essU.concat(t.essR)).map(r=>r.output)].map(m=>modLevel(C,m)).concat(C.base.mods.flatMap(m=>m.des?[]:eligibleTiers(m,0,C.itemLvl).map(({t})=>t.ilvl)))), apart=depths.size>1;
  const offered=craftMenu(C).filter(a=>Object.keys(a.ledger).every(k=>toolAvailable(k,league))).filter(a=>{
    // Omen of Whittling is a step of the search with levels only (solverLevelGraph).
    if(solverWhittles(a) && !apart) return false;
    if(solverWhittles(a)){ const missing=Object.keys(a.ledger).filter(k=>!priced(k)); if(missing.length && !opts.guessed) missing.forEach(k=>leftOut.add(keyName(k).name)); else whittles.push(a); return false; }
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
  // (made: a wanted modifier can come from an essence in this craft, or is there as one: see solverLines.)
  M.T.forEach(t=>{ t.made=!t.des && (menu.some(a=>(a.kind==="essence_upgrade"||a.kind==="essence_replace") && !a.abyss && a.targetId===t.id) || C.start.mods.some(m=>m.crafted && simSatisfies(m,t.flat))); });
  // (marks: how many Forgemarks per item this search allows, or null when no mark is a step of it.)
  const marksPerItem=marks?M.maxMarks:offered.some(a=>a.kind==="mark")?0:null;
  // (abyss: whether Essence of the Abyss is a step of this search; false when it was left out for size.)
  const abyss=menu.some(a=>a.abyss)?true:opts.abyss===false?false:null;
  if(opts.count) return {size:solverSize(M,menu),marksPerItem,abyss};      // (only how large it would be)
  // With the omen in reach the graph also keeps how its steps are put together, for the search with levels: chg of a step, the
  // change to the unwanted modifiers that comes with each result (see solverAdd); rec, the orb's add it is made of; less and
  // at, the removals of a Chaos Orb and which add follows them.
  M.track=whittles.length>0 && opts.levels!==false;
  const index=new Map(), states=[], acts=[], lessOf=[];
  const add=s=>{ const k=solverKey(s); let i=index.get(k); if(i==null){ i=states.length; index.set(k,i); states.push(s); acts.push(null); } return i; };
  const start=add(solverPosition(M,craftStart(C))), queue=[start]; let limited=false, visited=0, ordinary=1;
  // (maxMs can be a function of what this search has in it: a search that can be made with less in it gets less time, see solverPlanOf. Where
  // that is so, smaller, it is given up as soon as it is plain that it takes far too long: by its pace so far and by its size, solverSize.)
  const clock=opts.now||Date.now, maxMs=typeof opts.maxMs==="function"?opts.maxMs({marksPerItem,abyss}):opts.maxMs, began=clock(), until=maxMs>0?began+maxMs:Infinity;
  const size=opts.smaller && opts.smaller({marksPerItem,abyss})?solverSize(M,menu):null; let seen=0; if(size && size.items>(maxMs>0?1:2)*SOLVER_SIZE_OFF*maxStates) return {C,M,menu,limited:"size",positions:0,leftOut:[...leftOut].sort(),marksPerItem,abyss};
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
    outs.forEach(([q,u,w],k)=>{ to[k]=fresh(u); p[k]=q; why.push(w); }); const step=new SolverStep(m,to,p,why); if(M.track) step.chg=outs.map(o=>o[3]); return step; };
  // What an orb adds to a Rare item is worked out once per item, side and minimum level (item key -> "side level" -> step).
  // An Exalted Orb's step is just that; a Chaos Orb's is that after each of its removals, put together from the parts.
  const sidesOf=x=>x==="any"?M.sides:[x], added=new Map(), adds=(u,side,L)=>{ const k=solverKey(u); let of=added.get(k); if(!of) added.set(k,of={}); const at=side+L; if(of[at]===undefined){ const raw=solverAdd(M,u,sidesOf(side),L,"rare"); of[at]=raw?Object.assign(build(-1,raw),{others:solverOthers(u),held:solverHeld(M,u).flatMap(x=>M.crafts[x].clusters)}):null; } return of[at]; };
  const words=(s,a,to)=>()=>{ const by=new Map(solverMerge(solverOutcomes(M,s,a)).map(([q,u,w])=>[index.get(solverKey(u)),w])); return Array.from(to,j=>by.get(j)); };
  const stepOf=(m,s)=>{
    const a=menu[m];
    if(s!==SOLVER_DEAD && s.r==="rare" && !s.pend && !solverMarked(s) && (a.kind==="exalt" || a.kind==="chaos") && C.itemLvl>=a.minLvl){
      if(a.kind==="exalt"){ const e=adds(s,a.side,a.minLvl); return e&&Object.assign(new SolverStep(m,e.to,e.p,words(s,a,e.to)),M.track?{rec:e,chg:e.chg}:{}); }
      const less=solverRemove(M,s,sidesOf(a.removal)); if(!less) return null;
      if(M.track && a.removal==="any") lessOf[index.get(solverKey(s))]=less;
      const sum=new Map(); for(const [p,u] of less){ if(u===SOLVER_DEAD){ const j=fresh(u); sum.set(j,(sum.get(j)||0)+p); continue; } const e=adds(u,"any",a.minLvl); if(!e) return null; for(let k=0;k<e.to.length;k++) sum.set(e.to[k],(sum.get(e.to[k])||0)+p*e.p[k]); }
      const to=Int32Array.from(sum.keys()); return Object.assign(new SolverStep(m,to,Float64Array.from(sum.values()),words(s,a,to)),M.track?{less,at:"any"+a.minLvl}:{});
    }
    const raw=solverOutcomes(M,s,a); return raw&&build(m,raw);
  };
  for(;;){
    while(queue.length){
      const i=queue.pop(), s=states[i];
      if(s!==SOLVER_DEAD && solverDone(M,s)){ acts[i]=[]; continue; }
      if(s!==SOLVER_DEAD && s.pend===1 && rollAt>=0){ owing.push(i); continue; }
      const list=[], limits=s===SOLVER_DEAD?null:craftLimits(solverCap(M,s),"rare");
      for(let m=0;m<menu.length;m++){
        const a=menu[m], m2=twin.get(m);
        if(a.kind==="exalt" && a.two) continue;                        // made from its twin, just below
        const act=stepOf(m,s); if(!act) continue; list.push(act);
        if(m2!=null && (a.side==="any"?["prefix","suffix"]:[a.side]).reduce((n,x)=>n+limits[x]-solverCount(M,s,x),0)>=2){
          const to=new Int32Array(act.to.length);
          for(let k=0;k<to.length;k++){
            const u=states[act.to[k]]; if(u===SOLVER_DEAD){ to[k]=act.to[k]; continue; }
            // The item in between shares its modifiers with the item underneath (a position is never changed once
            // it is made), and remembers which item that is.
            const z={r:u.r,pend:1,os:a.side,ol:a.minLvl,u:u.u,hd:u.hd,am:u.am,rn:u.rn,t:u.t,f:u.f,c:u.c,b:u.b,j:u.j,jc:u.jc,jd:u.jd,jf:u.jf,mk:u.mk,up:u.up,nq:u.nq,q:u.q};
            to[k]=fresh(z); underOf.set(to[k],act.to[k]);
          }
          list.push(Object.assign(new SolverStep(m2,to,act.p,()=>act.why),M.track?{chg:act.chg}:{}));
        }
      }
      acts[i]=list; if(s===SOLVER_DEAD || !s.pend) seen+=s!==SOLVER_DEAD && solverMarked(s)?SOLVER_SIZE_MARKED:1;
      // Too many positions, or too long (opts.maxMs): nothing is claimed about such a craft.
      if(ordinary>maxStates){ limited="positions"; break; }
      if((++visited&127)===0){ yield {what:"list",done:ordinary,of:opts.about}; const at=clock(); if(at>=until){ limited="time"; break; } const part=maxMs>0?(at-began)/maxMs:0; if(size && part>=SOLVER_SIZE_AFTER[0] && part*size.work>seen*(part<SOLVER_SIZE_AFTER[1]?SOLVER_SIZE_OFF:SOLVER_SIZE_SURE)){ limited="size"; break; } }
    }
    if(limited || !owing.length) break;
    for(const i of owing.splice(0)){
      const s=states[i]; let j=underOf.get(i);
      if(j==null){ const u=solverClone(s); u.pend=0; u.os="any"; u.ol=0; j=index.get(solverKey(u)); }     // (the last modifier of an Orb of Alchemy)
      const under=j!=null && acts[j]?acts[j].find(x=>{ const a=menu[x.m]; return a.kind==="exalt" && !a.two && a.side===s.os && a.minLvl===s.ol; }):null;
      if(under) acts[i]=[Object.assign(new SolverStep(rollAt,under.to,under.p,()=>under.why),M.track?{rec:under.rec,chg:under.chg}:{})];
      else { const raw=solverOutcomes(M,s,menu[rollAt]); acts[i]=raw?[build(rollAt,raw)]:[]; }      // (no such plain step in this menu: worked out directly)
    }
  }
  const pace=(clock()-began)/Math.max(1,seen);                     // (how long it took for one item of the count, solverSize, in milliseconds)
  if(limited && opts.smaller) return {C,M,menu,limited,positions:ordinary,leftOut:[...leftOut].sort(),marksPerItem,abyss,pace};      // (nobody wants the rest of it)
  for(let i=0;i<states.length;i++) if(!acts[i]) acts[i]=[];
  // Positions that only pass on: they owe a modifier, so their one step is forced and free.
  const through=new Uint8Array(states.length); states.forEach((u,i)=>{ if(u!==SOLVER_DEAD && u.pend>0) through[i]=1; });
  const done=states.map(s=>s!==SOLVER_DEAD && solverDone(M,s)), {safe,first}=solverSafe(acts,done);
  // first[i]: for every position with a certain finish, a step that stays among such positions and can get closer
  // to a finished item. Following these steps is a plan that finishes for certain; the solver starts from it.
  return {C,M,menu,states,index,acts,done,safe,first,start,limited,through,positions:ordinary,leftOut:[...leftOut].sort(),whittles,marksPerItem,abyss,added,less:lessOf,pace};
}
// From which positions can the craft be finished for certain? Shrink the set until every position in it has a
// step that stays inside it and can make progress. (A graph computation; no numbers.) within: only these positions count.
function solverSafe(acts,done,within){
  const N=acts.length, first=new Array(N).fill(null); let safe=within||new Uint8Array(N).fill(1);
  for(;;){
    const reach=new Uint8Array(N); for(let i=0;i<N;i++) if(done[i] && safe[i]) reach[i]=1;
    first.fill(null);
    for(let grew=true;grew;){ grew=false;
      for(let i=0;i<N;i++){ if(reach[i]||!safe[i]) continue;
        for(const a of acts[i]){ let inside=true,progress=false; for(let k=0;k<a.to.length;k++){ if(!safe[a.to[k]]){ inside=false; break; } if(reach[a.to[k]]) progress=true; }
          if(inside&&progress){ reach[i]=1; first[i]=a; grew=true; break; } } } }
    let same=true; for(let i=0;i<N;i++) if(safe[i]!==reach[i]){ same=false; break; }
    if(same) return {safe:reach,first}; safe=reach;
  }
}
// The tools that make a search large and that it can do without. Each multiplies the items, for it leaves something on them.
const SOLVER_LARGE={Forgemarks:a=>a.kind==="mark"||a.kind==="reforge",runes:a=>a.kind==="socket","Essence of the Abyss":solverOnMark};
// Which of them does the plan R of the graph G use, from its start on?
function solverUses(G,R){
  const used=new Set(), seen=new Uint8Array(G.states.length), queue=[G.start]; seen[G.start]=1;
  while(queue.length){ const a=R.choice[queue.pop()]; if(!a) continue; for(const n in SOLVER_LARGE) if(SOLVER_LARGE[n](G.menu[a.m])) used.add(n); for(const j of a.to) if(!seen[j]){ seen[j]=1; queue.push(j); } } return used;
}
// The graph G without some of them (names): a graph of its own with the same items under the same numbers, of which only those count that come
// up without these tools. Nothing has to be listed again. whole: G.
function solverWithout(G,names){
  const gone=new Set(G.menu.map((a,m)=>m).filter(m=>names.some(n=>SOLVER_LARGE[n](G.menu[m])))), acts=G.acts.map(list=>list.some(a=>gone.has(a.m))?list.filter(a=>!gone.has(a.m)):list);
  const seen=new Uint8Array(acts.length), queue=[G.start]; seen[G.start]=1; let positions=0; while(queue.length){ const i=queue.pop(); if(!G.through[i]) positions++; for(const a of acts[i]) for(const j of a.to) if(!seen[j]){ seen[j]=1; queue.push(j); } }
  return Object.assign({},G,solverSafe(acts,G.done,seen),{acts,seen,positions,without:names,whole:G});
}
// The solution R of a search as the start for one on the graph Q: its steps on the items that both have, as long as they lead to such items only, and elsewhere
// steps that lead to an end for certain. So where Q has every step of R, the search on it begins with a plan that costs what R does. Q can be R's own
// graph without some tools, or the graph of a search that has more in it: with another menu, and with other kinds of unwanted modifiers.
function solverCarry(Q,R){
  const N=Q.states.length, into=new Array(N).fill(null), bad=new Uint8Array(N), queue=[], out=i=>{ if(!bad[i]){ bad[i]=1; queue.push(i); } }, had=Q.states===R.states?i=>R.choice[i]:solverStepsOf(Q,R), choice=new Array(N).fill(null);
  for(let i=0;i<N;i++){ if(!Q.safe[i]){ out(i); continue; } if(Q.done[i]) continue; const a=had(i); if(!a || Q.acts[i].indexOf(a)<0){ out(i); continue; } choice[i]=a; for(const j of a.to) (into[j]||(into[j]=[])).push(i); }
  while(queue.length) for(const i of into[queue.pop()]||[]) out(i); return {states:Q.states,choice:choice.map((a,i)=>bad[i]?Q.first[i]:a)};
}
// i => the step of Q that does on item i what R does there (null: R does not know the item, or Q has no such step).
function solverStepsOf(Q,R){
  const M=Q.M, M0=R.M, kind=b=>[b.side,b.mask.join(),b.flag,b.name||""].join("|"), at=new Map(M0.btypes.map((b,k)=>[kind(b),k])), kinds=M.btypes.map(b=>at.has(kind(b))?at.get(kind(b)):-1);
  const entry=new Map(Q.menu.map((a,m)=>[JSON.stringify(a),m])), menu=R.menu.map(a=>{ const m=entry.get(JSON.stringify(a)); return m==null?-1:m; });
  return i=>{
    const s=Q.states[i]; if(s===SOLVER_DEAD){ const j=R.index.get(SOLVER_DEAD), a=j==null?null:R.choice[j], m=a?menu[a.m]:-1; return m<0?null:Q.acts[i].find(x=>x.m===m)||null; }
    const z=Object.assign({},s,{b:new Array(M0.btypes.length).fill(0),c:s.c.map((x,k)=>s.t[k] && M0.T[k].either?1:x)}); delete z.k;
    for(let k=0;k<kinds.length;k++) if(s.b[k]){ if(kinds[k]<0) return null; z.b[kinds[k]]+=s.b[k]; }
    const j=R.index.get(solverKey(z)), a=j==null?null:R.choice[j], m=a?menu[a.m]:-1; return m<0?null:Q.acts[i].find(x=>x.m===m)||null; };
}
const SOLVER_MAX_POSITIONS=40000;
// About how much there is to do in a search: in how many ways a Rare item can be filled with what the search tells apart, with every side
// within its slots and the item within its limits of crafted, desecrated and fractured modifiers and of Forgemarks. It is counted, not
// searched for, in about a millisecond. Not every such item comes up, and what keeps modifiers of the two sides apart is not looked at. On half
// of the lists it is the very number of items (positions), on eight of ten 0.8 to 1.3 times that, and twice at most. {items, work}: an item
// with a mark on it has few steps, so in work it counts for a fifth (SOLVER_SIZE_MARKED). With the time of the first few hundred items the
// work says how long a list will take: 0.75 to 1.25 times as long as it does, on eight of ten.
// SOLVER_SIZE_OFF: a search is given up at once when even this part of its count is too many (without a limit of time only when half of that is:
// a list that is made for nothing costs time only), and after the first of the two parts of its time (SOLVER_SIZE_AFTER) when it would take
// so many times as long as it has. SOLVER_SIZE_SURE: the same after the second part, when the pace is known better. SOLVER_SIZE_GIVE: for one
// that is not begun yet, see solverPlanOf.
const SOLVER_SIZE_OFF=1.6, SOLVER_SIZE_SURE=1.25, SOLVER_SIZE_AFTER=[0.08,0.2], SOLVER_SIZE_MARKED=0.2, SOLVER_SIZE_GIVE=[1.25,1];
function solverSize(M,menu){
  const {T,btypes,sides}=M, start=M.startPosition===SOLVER_DEAD?solverFresh(M):M.startPosition, gives=new Set(menu.filter(a=>(a.kind==="essence_upgrade"||a.kind==="essence_replace") && !a.abyss).map(a=>a.targetId));
  // (kept: a fractured modifier of the starting item has to stay, and the craft never starts from a fresh base. Then it is on every item, no
  // other one is ever fractured, and no Forgemark goes on such an item. bound: a must that is on every item for the same reason.)
  const fresh=menu.some(a=>a.kind==="restart"), bound=i=>T[i].lost && !fresh, kept=T.some((t,i)=>bound(i) && start.f[i]), orb=!kept && menu.some(a=>a.kind==="fracture"), abyss=menu.some(a=>a.abyss), grades=new Set(menu.filter(a=>a.kind==="mark").map(a=>a.grade)).size, marks=grades && !kept?M.maxMarks:0;
  const hidden=!!M.des && menu.some(a=>a.kind==="desecrate"), des=hidden || sides.some(x=>start.jd[x]) || T.some((t,i)=>t.des && start.t[i]), locked=start.f.reduce((n,x)=>n+x,start.jf.prefix+start.jf.suffix);
  // The ways to fill a side: a list of [slots taken, fractured, crafted, desecrated, how many ways]. Everything that can be on it is a choice of its own.
  const fill=(x,slots,most,crafted)=>{ let ways=[[0,0,0,0,1]];
    const choose=options=>{ const sum=new Map(); for(const w of ways) for(const o of options){ const n=w[0]+o[0], f=w[1]+o[1], c=w[2]+o[2], d=w[3]+o[3]; if(n>slots || f>most || c>crafted || d>1) continue; const k=n+16*f+256*c+4096*d; sum.set(k,(sum.get(k)||0)+w[4]*o[4]); } ways=[...sum].map(([k,q])=>[k&15,k>>4&15,k>>8&15,k>>12,q]); };
    const none=[0,0,0,0,1], can=k=>M.bw[k][0]>0 || start.b[k]>0, as=b=>[1,0,b.flag==="c"?1:0,b.flag==="d"?1:0,1], upTo=(n,one)=>[...Array(n+1)].map((_,k)=>[...one.map(v=>k*v),1]);
    T.forEach((t,i)=>{ if(t.side!==x) return; const options=bound(i)?[]:[none];
      if(t.des){ if(des) options.push([1,0,0,1,1]); }
      else { const has=M.hit[i][0]>0 || start.t[i] && !start.c[i], from=gives.has(t.id) || start.c[i], rolls=has || t.either && from, made=from && !t.either;
        // (loose: it can also be there at a tier that has the value asked for only with the quality of the catalysts.)
        const loose=M.hitQ[i][0]>0 || start.nq>>i&1?2:1; for(const f of bound(i) && start.f[i]?[1]:most>0?[0,1]:[0]){ if(rolls) options.push([1,f,0,0,loose]); if(made && !(f && !orb && !start.f[i])) options.push([1,f,1,0,t.essU.concat(t.essR).some(r=>r.ti<=t.strict) && t.essU.concat(t.essR).some(r=>r.ti>t.strict)?2:1]); }
        if(!bound(i)) btypes.forEach((b,k)=>{ if(b.side===x && b.mask[0]===i && (can(k) || k===t.lowType && M.low[i][0]>0)) options.push(as(b)); }); }
      choose(options); });
    btypes.forEach((b,k)=>{ if(b.side===x && can(k) && !(b.mask.length && T[b.mask[0]].side===x)) choose([none,as(b)]); });
    if(M.junk[0][x]>0 || start.j[x]) choose(upTo(slots,[1,0,0,0])); if(start.jc[x]) choose(upTo(start.jc[x],[1,0,1,0])); if(M.leftovers && most>0) choose(upTo(most,[1,1,0,0]));
    // (A desecrated modifier that nobody asked for, and on the side of the wanted one a hidden one that can be it. The Mark of the Abyssal Lord counts as
    // one of them: a bone takes its place, and it never stands next to one.)
    if(des) choose([none,[1,0,0,1,hidden && x===M.des.side?2:1]]); if(abyss) choose([none,[1,0,1,1,1]]); return ways; };
  let plain=0, marked=0; for(const cap of M.capOf) if(cap){ const slots=craftLimits(cap,"rare"), crafted=craftedCap(cap);
    const items=(most,put)=>{ const [a,b]=sides.map(x=>fill(x,slots[x],most,crafted)); let n=0; for(const u of a) for(const v of b) if(u[1]+v[1]<=most && u[2]+v[2]<=crafted && u[3]+v[3]<=1) n+=u[4]*v[4]*put(slots.prefix-u[0],slots.suffix-v[0]); return n; };
    plain+=items(Math.max(orb?1:0,locked,marks),()=>1);
    // (With Forgemarks on it: no fractured modifier, and a mark of one of the grades in one slot that is free, or two.)
    if(marks>0 && (!locked || fresh)) marked+=items(0,(p,s)=>grades*((p>0)+(s>0))+(marks>1?grades*(grades+1)/2*((p>1)+(s>1))+grades*grades*(p>0 && s>0):0)); }
  return {items:plain+marked,work:plain+SOLVER_SIZE_MARKED*marked};
}
// ---------- the search with levels ----------
// A graph like solverGraph's whose items also carry a note (solverNotes): the items of G, each once for every note it can
// have, and the steps of G, each with what it makes of the note, and the omen's steps. It is put together from G: which item
// a step leads to is known there, and which unwanted modifier leaves or comes with it (chg, see solverAdd and solverRemove).
// So only the notes are new work.
// Its places are the items and the draws. A draw is what an orb adds to an item with a given note: every step that ends with
// that add leads to it (an Exalted Orb, a Chaos Orb once its removal is known, the modifier an orb still owes), and it leads on
// to the items. It costs nothing and is no choice, so it only passes on (through). The steps are kept in flat arrays (flat), as
// solverSolve uses them: place i has the steps from[i] to from[i+1]; step u is menu entry m[u], and leads to the places to[e]
// with the chances p[e], e from edge[u] to edge[u+1]. A chance is that after "nothing has changed" is left out, and inv[u] says
// how often the step is taken then.
class SolverLevelGraph{
  constructor(own){ Object.assign(this,own); }
  // The items, their steps and the look-up by key in the form that G has them. (A draw has no item of its own.) A caller that needs a
  // few of them only asks for these (stateAt, stepsAt): all the steps of a large graph as objects take gigabytes.
  get states(){ return this.keep("states",()=>Array.from(this.base,(b,i)=>this.stateAt(i))); }
  get acts(){ return this.keep("acts",()=>Array.from(this.base,(b,i)=>this.stepsAt(i))); }
  stateAt(i){ const b=this.base[i]; return b<0?SOLVER_DEAD:this.stateOf(b,this.note[i]); }
  stepsAt(i){ const list=[]; for(let u=this.flat.from[i];u<this.flat.from[i+1];u++) list.push(this.step(i,u)); return list; }
  get index(){ return this.keep("index",()=>({get:key=>{ const at=key.lastIndexOf("~"), b=this.G.index.get(at<0?key:key.slice(0,at)), i=b==null?-1:this.find(b,at<0?0:Number(key.slice(at+1))); return i<0?undefined:i; },has(key){ return this.get(key)!=null; }})); }
  keep(name,make){ if(!this.made[name]) this.made[name]=make(); return this.made[name]; }
  stateOf(b,note){ const s=this.G.states[b]; if(s===SOLVER_DEAD || !note) return s; const z=Object.create(s); z.note=note; z.k=solverKey(s)+"~"+note; return z; }
  // Step u of place i as an object: with "nothing has changed" as a result again, with the draws at its end replaced by their
  // results (one that an orb still owes stays: the item in between is one a craft comes to), and in words when asked.
  step(i,u){
    const f=this.flat, a=this.menu[f.m[u]], owes=a.kind==="alch" || a.two || a.kind==="roll", sum=new Map(), put=(j,p)=>sum.set(j,(sum.get(j)||0)+p), inv=f.inv[u];
    for(let e=f.edge[u];e<f.edge[u+1];e++){ const j=f.to[e], q=f.p[e]/inv; if(owes || this.base[j]>=0){ put(j,q); continue; } const d=f.from[j]; for(let x=f.edge[d];x<f.edge[d+1];x++) put(f.to[x],q*f.p[x]); }
    if(inv>1) put(i,1-1/inv); const to=Int32Array.from(sum.keys()); return Object.assign(new SolverStep(f.m[u],to,Float64Array.from(sum.values()),()=>this.words(i,f.m[u],to)),{u});
  }
  // For every place what the plan R of G costs from there: a start for solverSolve. (Infinity: R has no answer.)
  costsOf(R){
    const V=Float64Array.from(this.base,(b,i)=>b<0?0:this.done[i]?0:R.certain && this.G.safe[b]?R.V[b]:Infinity), f=this.flat;
    for(let i=0;i<V.length;i++) if(this.base[i]<0){ let sum=0; for(let e=f.edge[f.from[i]];e<f.edge[f.from[i]+1];e++) sum+=f.p[e]*V[f.to[e]]; V[i]=sum; } return V;
  }
}
function solverLevelGraph(G,opts){ return solverRun(solverLevelWork(G,opts)); }
function* solverLevelWork(G,opts){
  opts=opts||{}; const M=solverLines(G.M,opts.lines,opts.rolls), {notes}=M, {menu:plain,whittles,added}=G, menu=plain.concat(whittles), base=[], note=[], slots=new Array(G.states.length).fill(null);
  let rollAt=menu.findIndex(a=>a.kind==="roll"); if(rollAt<0) rollAt=menu.push({kind:"roll",ledger:{}})-1;
  const clock=opts.now||Date.now, began=clock(), until=opts.maxMs>0?began+opts.maxMs:Infinity, maxStates=opts.maxStates||SOLVER_MAX_POSITIONS; let ordinary=0, limited=false;
  const none=notes.listOf([]), lists=G.states.map((s,b)=>s===SOLVER_DEAD || G.done[b] || G.seen && !G.seen[b]?none:notes.listOf(solverKinds(M,s))), cuts=G.states.map(s=>s===SOLVER_DEAD?null:solverCut(M,s));
  // The place of a note of item b of G, a new one when it has not come up yet. (No unwanted modifier, or an item that is finished or
  // cannot be finished any more: no note. An item that owes one modifier is the draw of it.)
  const find=(b,n)=>{ const i=slots[b]&&slots[b][lists[b].n?n:0]; return i==null?-1:i; };
  const item=(b,n)=>{ if(!lists[b].n) n=0; const at=slots[b]||(slots[b]=[]); let i=at[n]; if(i==null){ const a=G.through[b] && G.acts[b].length===1?G.acts[b][0]:null; if(a && a.rec) i=draw(a.rec,lists[b],cuts[b],n); else { i=base.length; base.push(b); note.push(n); if(!G.through[b]) ordinary++; } at[n]=i; } return i; };
  // The draw of what an orb adds to an item (rec, see adds in solverGraphOf) with this note.
  // (recs: every rec with the list and the cut of its item; keys: which rec and which note a draw is of.)
  const draws=[], drawn=new Map(), ids=new Map(), recs=[], keys=[];
  const draw=(rec,list,L,n)=>{
    let id=ids.get(rec); if(id==null){ ids.set(rec,id=ids.size); recs.push([rec,list,L]); } const key=id*2**20+n; let at=drawn.get(key); if(at!=null) return at;
    const by=new Map(), chance=chances(list,n,rec); rec.chg.forEach((c,k)=>{ for(const [n2,q] of c?comes(list,n,c,L):G.done[rec.to[k]]?SOLVER_NO_NOTE:notes.move(list,n,L,cuts[rec.to[k]])){ const j=item(rec.to[k],n2); by.set(j,(by.get(j)||0)+chance[k]*q); } });
    at=base.length; base.push(-1); note.push(draws.length); draws.push(by); keys.push(key); drawn.set(key,at); return at;
  };
  // The chances of the results of an add a. Which of the others can come depends on those that are on the item: the note says more of
  // them than their number, which is all that the search without levels goes by.
  const chances=(list,n,a)=>{
    if(!list.n) return a.p; const w=Float64Array.from(a.p,(p,k)=>{ const c=a.chg[k]; return c && c.i!=null && c.i<2 && !c.z?p*notes.fresh(list,n,c.key).room:p; }), sum=w.reduce((x,y)=>x+y,0); return w.map(x=>x/sum);
  };
  // What one that comes with a change c makes of a note.
  const comes=(list,n,c,L)=>{ if(!c.from) return notes.add(list,n,c.i,c.key,L); const all=c.from.reduce((v,x)=>v+x[1],0); return c.from.flatMap(([key,w])=>notes.add(list,n,c.i,key,L).map(([n2,q])=>[n2,q*w/all])); };
  const startNote=(()=>{ const s=solverPosition(M,craftStart(M.C)); return s===SOLVER_DEAD?0:s.note||0; })(), start=item(G.start,startNote);
  // An item between the removal and the add of one step, with what is known of it (known: the graph the two are worked out for).
  const between=u=>{ const h=added.get(solverKey(u)); if(h && h.known!==notes){ h.known=notes; h.list=notes.listOf(solverKinds(M,u)); h.cut=solverCut(M,u); } return h; };
  // What a result makes of the note n of an item with this list and this cut L: c is the change that comes with the result
  // (chg), list2 and L2 are those of the item it leads to.
  const each=(out,f)=>{ if(out.length===1 && out[0][1]===1) return f(out[0][0]); const all=[]; for(const [n,p] of out) for(const [n2,q] of f(n)) all.push([n2,p*q]); return all; };
  const after=(list,L,n,c,list2,L2)=>{
    if(!list2.n) return SOLVER_NO_NOTE;
    if(c && c.z) return c.z===1?SOLVER_NO_NOTE:c.z===2?[[startNote,1]]:c.i==null?SOLVER_NO_NOTE:comes(none,0,c,L2);
    let out=[[n,1]], at=list; if(c && c.o!=null){ out=notes.drop(at,n,c.o,c.best); at=notes.without(at,c.o); }
    if(L!==L2) out=each(out,m=>notes.move(at,m,L,L2));
    return c && c.i!=null?each(out,m=>comes(at,m,c,L2)):out;
  };
  // The results of a step on an item, one after another: put(place, chance).
  const results=(b,n,a,put)=>{
    const list=lists[b], L=cuts[b];
    if(a.less){ for(const [p,u,why,c] of a.less){ if(u===SOLVER_DEAD){ put(item(G.index.get("dead"),0),p); continue; } const h=between(u); for(const [n2,q] of after(list,L,n,c,h.list,h.cut)) put(draw(h[a.at],h.list,h.cut,n2),p*q); } return; }
    if(a.rec && a.to===a.rec.to){ put(draw(a.rec,list,L,n),1); return; }
    const chance=a.chg?chances(list,n,a):a.p; for(let k=0;k<a.to.length;k++){ const j=a.to[k]; for(const [n2,q] of G.done[j]?SOLVER_NO_NOTE:after(list,L,n,a.chg&&a.chg[k],lists[j],cuts[j])) put(item(j,n2),chance[k]*q); }
  };
  // The omen with the orb of a (of the menu's end): what goes is the lowest modifier.
  const omen=(b,n,a,put)=>{
    const s=G.states[b], out=notes.lowest(lists[b],n,cuts[b]); if(!out) return false; const less=G.less[b]||(G.less[b]=solverRemove(M,s,M.sides));
    for(const [p,g,rest] of out){ const h=between(less.find(x=>x[3]&&x[3].o===g)[1]), rec=h&&h["any"+a.minLvl]; if(!rec) return false; put(draw(rec,h.list,h.cut,rest),p); }
    return true;
  };
  // Where the omen can be used at all: a Rare item with nothing on it whose level is not known.
  const open=G.states.map((s,b)=>s!==SOLVER_DEAD && s.r==="rare" && !s.pend && !s.u && !s.am && !solverMarked(s) && !G.done[b] && lists[b].n>0 && cuts[b].limit>0 && !(s.jc.prefix+s.jc.suffix+s.jd.prefix+s.jd.suffix) && !M.btypes.some((t,k)=>s.b[k] && (t.flag==="c" || t.flag==="d")));
  const steps=G.acts.map((list,b)=>G.seen && !G.seen[b]?[]:solverPlainer(list,menu));
  // Buying the starting item again is no step from that item itself. With levels it is one from an item that only looks like it: its
  // modifier that is to be removed has come back with another level.
  const again=M.C.startPrice==null?-1:plain.findIndex(a=>a.kind==="rebuy"), other=(b,n)=>again>=0 && b===G.start && n!==startNote;
  // The flat arrays grow as the places come up.
  let from=new Int32Array(1024), edge=new Int32Array(4096), m=new Int16Array(4096), inv=new Float64Array(4096), to=new Int32Array(65536), p=new Float64Array(65536), U=0, E=0;
  const grown=(a,n)=>{ if(n<a.length) return a; const b=new a.constructor(Math.max(n+1,Math.ceil(1.6*a.length))); b.set(a); return b; };
  let sum=new Float64Array(4096); const touched=[], put=(j,q)=>{ if(j>=sum.length) sum=grown(sum,j); if(sum[j]===0) touched.push(j); sum[j]+=q; }, clear=()=>{ for(const j of touched) sum[j]=0; touched.length=0; };
  const room=n=>{ if(E+n>=to.length){ to=grown(to,E+n); p=grown(p,E+n); } if(U+1>=m.length){ m=grown(m,U+1); inv=grown(inv,U+1); edge=grown(edge,U+2); } };
  const close=(i,at)=>{
    const stay=i<sum.length?sum[i]:0; if(stay>=1-1e-12){ clear(); return; } const f=1/(1-stay); room(touched.length);
    for(const j of touched) if(j!==i){ to[E]=j; p[E]=sum[j]*f; E++; } clear(); m[U]=at; inv[U]=f; U++; edge[U]=E;
  };
  for(let i=0;i<base.length;i++){
    if(i+1>=from.length) from=grown(from,i+2); from[i]=U; const b=base[i], n=note[i];
    // (A draw is only needed until its results are in the arrays.)
    if(b<0){ const by=draws[n]; draws[n]=null; room(by.size); for(const [j,q] of by){ to[E]=j; p[E]=q; E++; } m[U]=rollAt; inv[U]=1; U++; edge[U]=E; }
    else if(!G.done[b]){
      for(const a of steps[b]){ results(b,n,a,put); close(i,a.m); }
      if(other(b,n)){ put(start,1); close(i,again); }
      if(open[b]) whittles.forEach((a,q)=>{ if(M.C.itemLvl>=a.minLvl && omen(b,n,a,put)) close(i,plain.length+q); else clear(); });
    }
    if(ordinary>maxStates){ limited="positions"; break; }
    // (As soon as the items that are known take longer than there is time for, at the pace so far, it is given up, and fewer lines get the rest.)
    if((i&127)===127){ yield {what:"levels",done:ordinary,of:opts.about}; const at=clock(); if(at>=until){ limited="time"; break; } if(until<Infinity && at-began>=SOLVER_SIZE_AFTER[0]*(until-began) && (at-began)*base.length>(until-began)*(i+1)){ limited="size"; break; } }
  }
  const N=base.length; from=grown(from,N+1); from[N]=U;
  const flat={from,edge,m,inv,to,p,steps:U}, through=Uint8Array.from(base,b=>b<0 || G.through[b]?1:0), done=base.map(b=>b>=0 && G.done[b]);
  // A step (menu entry at) of a place, with what is drawn apart from what is as it is, however often the step is taken: how the
  // levels lie behind the note, which of the modifiers in the lowest class the omen takes, and which modifiers cannot come because
  // they are on the item. Four lists in each other: of the first any one has to lead on (what goes, or comes), of the second all
  // (how the levels lie), of the third any (which of several alike goes), of the last all (places, what the note does not say). An
  // entry of the first can be a question instead (coming, in solverNotes).
  const come=(list,n,c,L,place,of)=>(c.from?c.from.map(x=>x[0]):[c.key]).flatMap(key=>notes.coming(list,n,c.i,key,L,place,of.others,of.held)), bare={others:0,held:[]};
  const hidden=(i,at)=>{
    if(base[i]<0){ const key=keys[note[i]], n=key%2**20, [rec,list,L]=recs[Math.floor(key/2**20)]; return rec.chg.flatMap((c,k)=>{ const j=rec.to[k], place=m=>find(j,m); return c?come(list,n,c,L,place,rec):[[[G.done[j]?[place(0)]:notes.move(list,n,L,cuts[j]).map(([m])=>place(m))]]]; }); }
    const b=base[i], n=note[i], list=lists[b], L=cuts[b], out=[]; if(at===again && other(b,n)) return [[[[start]]]];
    if(solverWhittles(menu[at])) return [[[notes.lowest(list,n,L).map(([,g,rest])=>{ const h=between(G.less[b].find(x=>x[3]&&x[3].o===g)[1]); return draw(h["any"+menu[at].minLvl],h.list,h.cut,rest); })]]];
    const a=G.acts[b].find(x=>x.m===at); if(a.rec && a.to===a.rec.to) return [[[[draw(a.rec,list,L,n)]]]];
    const go=(c,list2,L2,place)=>{
      if(!list2.n) return [[[[place(0)]]]];
      if(c && c.z===1) return [[[[place(0)]]]]; if(c && c.z===2) return [[[[place(startNote)]]]];
      if(c && c.i!=null) return come(c.z?none:list,c.z?0:n,c,L2,place,c.z?bare:{others:solverOthers(G.states[b]),held:solverHeld(M,G.states[b]).flatMap(x=>M.crafts[x].clusters)});
      if(c && c.z) return [[[[place(0)]]]]; if(!c || c.o==null) return [[[notes.move(list,n,L,L2).map(([n2])=>place(n2))]]];
      const rest=notes.without(list,c.o); return [notes.dropped(list,n,c.o,c.best).map(way=>way.map(l=>l.flatMap(m=>notes.move(rest,m,L,L2).map(([n2])=>place(n2)))))];
    };
    if(a.less) for(const [,u,,c] of a.less){ if(u===SOLVER_DEAD){ out.push([[[find(G.index.get("dead"),0)]]]); continue; } const h=between(u); out.push(...go(c,h.list,h.cut,m=>draw(h[a.at],h.list,h.cut,m))); }
    else a.to.forEach((j,k)=>out.push(...(G.done[j]?[[[[find(j,0)]]]]:go(a.chg&&a.chg[k],lists[j],cuts[j],m=>find(j,m)))));
    return out;
  };
  // The results of a step in words, in the order of its items.
  const words=(i,at,order)=>{
    if(base[i]<0) return Array.from(order,()=>""); if(at===again && other(base[i],note[i])) return ["the starting item again"];
    const by=new Map(), say=(j,text)=>{ const t=by.get(j); if(!t) by.set(j,text); else if(t.indexOf(text)<0 && t.length<160) by.set(j,t+" / "+text); }, b=base[i], n=note[i], list=lists[b], L=cuts[b];
    const adds=(rec,l,Lu,n1,front)=>rec.chg.forEach((c,k)=>{ const j=rec.to[k], text=(front?front+", then ":"")+rec.why[k]; for(const [n2] of c?comes(l,n1,c,Lu):G.done[j]?SOLVER_NO_NOTE:notes.move(l,n1,Lu,cuts[j])) say(find(j,n2),text); });
    if(solverWhittles(menu[at])){ const less=G.less[b]; for(const [,g,rest] of notes.lowest(list,n,L)){ const e=less.find(x=>x[3]&&x[3].o===g), h=between(e[1]); adds(h["any"+menu[at].minLvl],h.list,h.cut,rest,e[2]+", the lowest in level"); } }
    else { const a=G.acts[b].find(x=>x.m===at);
      if(a.less) for(const [,u,why,c] of a.less){ if(u===SOLVER_DEAD){ say(find(G.index.get("dead"),0),why); continue; } const h=between(u); for(const [n2] of after(list,L,n,c,h.list,h.cut)) adds(h[a.at],h.list,h.cut,n2,why); }
      else if(a.rec && a.to===a.rec.to) adds(a.rec,list,L,n,"");
      else a.to.forEach((j,k)=>{ for(const [n2] of G.done[j]?SOLVER_NO_NOTE:after(list,L,n,a.chg&&a.chg[k],lists[j],cuts[j])) say(find(j,n2),a.why[k]); }); }
    return Array.from(order,j=>by.get(j)||"nothing changes");
  };
  const H=new SolverLevelGraph({C:G.C,M,G,menu,base:Int32Array.from(base),note:Int32Array.from(note),find,words,hidden,flat,done,through,start,limited,positions:ordinary,leftOut:G.leftOut,whittles,marksPerItem:G.marksPerItem,abyss:G.abyss,made:{}});
  // (came: with too many items, what part of the items of G had come up by then. So about how many there would have been.)
  if(!limited) H.safe=solverSafeItems(H,G); else if(limited==="positions"){ let some=0, all=0; G.states.forEach((s,b)=>{ if(s!==SOLVER_DEAD && !G.through[b] && G.safe[b]){ all++; if(slots[b]) some++; } }); H.came=some/all; } return H;
}
const SOLVER_NO_NOTE=[[0,1]];
// Of steps that do the same on an item the ones that need nothing the others do not (an omen that names the only side there
// is). That holds at any prices, so the graph can still be solved for others.
function solverPlainer(list,menu){
  if(list.length<2) return list; const by=new Map();
  for(const a of list){ let h=a.to.length; for(let k=0;k<a.to.length;k++) h=(h+(a.to[k]+1)*Math.round(a.p[k]*0x3fffffff))%9007199254740881; const at=by.get(h); if(at) at.push(a); else by.set(h,[a]); }
  if(by.size===list.length) return list; const out=new Set(list), keys=a=>Object.keys(menu[a.m].ledger);
  const alike=(a,b)=>{ if(a.to.length!==b.to.length || !!a.less!==!!b.less || (a.less && a.less.length!==b.less.length)) return false; const q=new Map(); for(let k=0;k<a.to.length;k++) q.set(a.to[k],a.p[k]); for(let k=0;k<b.to.length;k++) if(!(Math.abs(q.get(b.to[k])-b.p[k])<1e-12)) return false; return true; };
  for(const group of by.values()) if(group.length>1) for(const a of group) for(const b of group) if(a!==b && out.has(b) && keys(b).length<keys(a).length && keys(b).every(k=>k in menu[a.m].ledger) && alike(a,b)){ out.delete(a); break; }
  return list.filter(a=>out.has(a));
}
// From which items of H the craft can be finished for certain, and a step for each that gets it closer (as in solverGraphOf).
// Mostly those whose item in G is one; the omen can add some, because it never takes a wanted modifier.
function solverSafeItems(H,G){
  const N=H.base.length, {from,edge,to}=H.flat; H.first=null; let whole=true; for(let i=0;i<N;i++) if(H.base[i]>=0 && !G.safe[H.base[i]]){ whole=false; break; } if(whole) return new Uint8Array(N).fill(1);
  let safe=new Uint8Array(N).fill(1); const first=new Int32Array(N).fill(-1);
  for(;;){
    const reach=Uint8Array.from(H.done,x=>x?1:0); first.fill(-1);
    for(let grew=true;grew;){ grew=false; for(let i=N-1;i>=0;i--){ if(reach[i] || !safe[i]) continue;
      for(let u=from[i];u<from[i+1];u++){ let inside=true, closer=false; for(let e=edge[u];e<edge[u+1];e++){ if(!safe[to[e]]){ inside=false; break; } if(reach[to[e]]) closer=true; } if(inside && closer){ reach[i]=1; first[i]=u; grew=true; break; } } } }
    let same=true; for(let i=0;i<N;i++) if(safe[i]!==reach[i]){ same=false; break; } safe=reach; if(same) break;
  }
  H.first=first; return safe;
}
// Omen of Whittling, the search with levels (solverWithOmen). It is made when the omen could save one part in a hundred (WORTH). How many items it
// will have is counted first (solverLevelSize; SHARE: how many of those come up, on average), and it may have six times as many as the first
// search is allowed (ROOM). An item of it takes two fifths of the time that one of the first search does (PACE), there is no plan before all are
// found, and the solving after that takes three fifths as long and can be cut short: so it is begun where finding them takes no more than three
// fifths of the time that is left (PART), and with tools that the plan has no use for only where it takes no more than a quarter (WHOLE). LAST: share
// and part for the smallest one, which is begun on a good chance. FEW: the least share there is. SHOWN: what one with too many items shows of the share is
// off by so much at times. LESS: without some tools it has to be this much smaller, or it is not worth a try.
const SOLVER_WHITTLE_WORTH=0.01, SOLVER_UNDER=0.1, SOLVER_LEVEL_ROOM=6, SOLVER_LEVEL_SHARE=0.6, SOLVER_LEVEL_PACE=0.4, SOLVER_LEVEL_PART=0.6, SOLVER_LEVEL_WHOLE=0.25, SOLVER_LEVEL_LAST=[0.35,0.8], SOLVER_LEVEL_FEW=0.1, SOLVER_LEVEL_SHOWN=0.7, SOLVER_LEVEL_LESS=0.75, SOLVER_ENDS_TRIES=4;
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
// priceOf(ledgerKey) defaults to the craft's own prices. opts.from: an earlier solution of the same graph to start from (a
// small change of prices then needs few rounds). opts.upper: for every position what some plan costs from there, Infinity where
// none is known: that plan need not be given, the first pass finds one that is no dearer (the search with levels starts from
// the costs without levels that way).
function solverSolve(G,priceOf,opts){ return solverRun(solverSolveWork(G,priceOf,opts)); }
function* solverSolveWork(G,priceOf,opts){
  opts=opts||{}; priceOf=priceOf||G.C.p;
  const {done,safe,menu,through}=G, N=through.length, clock=opts.now||Date.now, began=clock(); let until=opts.maxMs>0?began+opts.maxMs:Infinity;
  const trueCost=solverApart(()=>menu.map(a=>Object.entries(a.ledger).reduce((sum,[k,q])=>sum+q*priceOf(k),0)));
  // A step that costs nothing could be repeated for ever at no cost, and then a plan that never ends would look
  // as good as one that does. Every step is given a price of at least a billionth of an Exalted Orb while solving.
  const floored=trueCost.some(c=>!(c>=SOLVER_MIN_STEP)), cost=floored?trueCost.map(c=>c>=SOLVER_MIN_STEP?c:SOLVER_MIN_STEP):trueCost;
  const live=[]; for(let i=0;i<N;i++) if(safe[i] && !done[i]) live.push(i);
  const F=G.flat?solverFlatSteps(G,live,opts):solverListedSteps(G,live,cost,opts), {from,edge,to,p,inv,cu}=F;
  // (A position without a step has no cost, and nothing is said about the craft. Every one that can be finished for certain has one.)
  if(live.some(i=>cu[i]<0)) return Object.assign(Object.create(Object.getPrototypeOf(G)),G,{choice:new Array(N).fill(null),taken:null,V:new Float64Array(N).fill(Infinity),cost:trueCost,certain:false,expected:Infinity,rounds:0,converged:false,trace:null});
  // A step's price, for as often as it is taken until something changes; and the step a position keeps, for solverExactValues.
  const price=(m,c)=>{ const w=new Float64Array(m.length); for(let u=0;u<w.length;u++) w[u]=c[m[u]]*inv[u]; return w; };
  let uCost=price(F.m,cost); const own=new Float64Array(N), kept=new Array(N).fill(null);
  const stepOf=i=>{ const u=cu[i]; if(u<0) return null; let a=kept[i]; if(!a || a.u!==u) a=kept[i]={u,m:i,to:to.subarray(edge[u],edge[u+1]),p:p.subarray(edge[u],edge[u+1])}; own[i]=uCost[u]; return a; };
  // The exact cost of the plan in hand: from every position, or only from those the plan can come to from the start (then the
  // others keep a cost that is too high, never too low).
  let V=opts.upper?Float64Array.from(opts.upper):new Float64Array(N), rounds=0, converged=false; for(let i=0;i<N;i++) if(!safe[i]) V[i]=Infinity;
  const reached=()=>{ const seen=new Uint8Array(N), queue=[G.start]; seen[G.start]=1; while(queue.length){ const i=queue.pop(), u=cu[i]; if(u<0) continue; for(let e=edge[u];e<edge[u+1];e++) if(!seen[to[e]]){ seen[to[e]]=1; queue.push(to[e]); } } return seen; };
  const exact=function*(whole,rough){
    const seen=reached(), on=live.filter(i=>seen[i] && !through[i]);
    // (Few positions: the equations are solved directly. Many: by passes, see solverPasses, and directly if those do not get there.)
    if(on.length<SOLVER_DIRECT || !(yield* settle(on)) || !owed(i=>seen[i])){ const v=solverExactValues(N,i=>seen[i]?stepOf(i):null,own,0,through); for(let i=0;i<N;i++) if(seen[i]) V[i]=v[i]; }
    if(!whole) return;
    const off=live.filter(i=>!seen[i] && !through[i] && V[i]<Infinity || !seen[i] && !through[i] && !opts.upper);
    yield {what:"solve"}; if((yield* settle(off,rough?SOLVER_ROUGH:0)) && owed(i=>!seen[i])) return;
    const all=solverExactValues(N,stepOf,own,0,through); for(let i=0;i<N;i++) if(safe[i]) V[i]=all[i];
  };
  // The costs of these positions by passes, those of all others being known.
  const straight=new Map(), flat=u=>{            // a step with every position that only passes on replaced by its results
    let f=straight.get(u); if(f) return f; const sum=new Map(), go=(x,q)=>{ for(let e=edge[x];e<edge[x+1];e++){ const j=to[e]; if(through[j] && cu[j]>=0) go(cu[j],q*p[e]); else sum.set(j,(sum.get(j)||0)+q*p[e]); } };
    go(u,1); straight.set(u,f={to:Int32Array.from(sum.keys()),p:Float64Array.from(sum.values())}); return f; };
  const settle=function*(list,within){
    if(!list.length) return true; list.sort((x,y)=>V[x]-V[y] || x-y);
    const n=list.length, parts=list.map(i=>flat(cu[i])), at=new Int32Array(n+1), price=new Float64Array(n), over=new Float64Array(n); parts.forEach((f,x)=>{ at[x+1]=at[x]+f.to.length; });
    const T=new Int32Array(at[n]), P=new Float64Array(at[n]); parts.forEach((f,x)=>{ let e=at[x], stay=0; for(let k=0;k<f.to.length;k++){ if(f.to[k]===list[x]){ stay+=f.p[k]; continue; } T[e]=f.to[k]; P[e]=f.p[k]; e++; } for(;e<at[x+1];e++){ T[e]=list[x]; P[e]=0; } over[x]=1/(1-stay); price[x]=uCost[cu[list[x]]]; });
    return yield* solverPassesWork(V,Int32Array.from(list),at,T,P,price,over,within);
  };
  // The costs of the positions that only pass on, those that owe least first.
  const passed=[]; for(let i=0;i<N;i++) if(through[i] && safe[i] && !done[i]) passed.push(i);
  const owed=test=>{
    let wait=passed.filter(test), before=-1; const open=new Uint8Array(N); for(const i of wait) open[i]=1;
    while(wait.length && wait.length!==before){ before=wait.length; const later=[], now=[]; for(const i of wait){ const u=cu[i]; let sum=uCost[u], ok=true; for(let e=edge[u];e<edge[u+1];e++){ if(open[to[e]]){ ok=false; break; } sum+=p[e]*V[to[e]]; } if(ok){ V[i]=sum; now.push(i); } else later.push(i); } for(const i of now) open[i]=0; wait=later; }
    return !wait.length;
  };
  const passes=opts.passes==null?SOLVER_PASSES:opts.passes;
  // One pass over the positions, cheapest to finish first: each takes its cheapest step given the costs so far and
  // its own cost is lowered to match. Costs only ever go down, and never below those of the best plan.
  const pass=order=>{
    let switched=0;
    for(let n=0;n<order.length;n++){
      const i=order[n], now=cu[i]; let bu=now, sum=uCost[now];
      for(let e=edge[now],end=edge[now+1];e<end;e++) sum+=p[e]*V[to[e]];
      let bv=sum;
      for(let u=from[i],last=from[i+1];u<last;u++){
        if(u===now) continue;
        sum=uCost[u]; for(let e=edge[u],end=edge[u+1];e<end;e++) sum+=p[e]*V[to[e]];
        if(sum<bv*(1-1e-9)-1e-12){ bv=sum; bu=u; }
      }
      if(bu!==now){ cu[i]=bu; switched++; }
      if(bv<V[i]) V[i]=bv;
    }
    return switched;
  };
  // Every round begins with a plan that finishes for certain and its exact cost from the start, so the work can be cut short
  // (opts.maxRounds, opts.maxMs): the plan in hand is then valid, only not proven to be the cheapest. First come rounds that
  // work out the costs only where the plan goes, which is a small part of the positions. When they gain nothing more, the
  // costs are worked out for every position until none has a cheaper step: that is the proof. opts.quick leaves it out.
  // (Off the plan a rough value does while many positions still change their step; the last rounds have the exact ones.)
  const trace=opts.trace?[]:null, order=Int32Array.from(live); let before=Infinity, unknown=Infinity, stalled=0, last=Infinity, whole=true, proof=false, rough=false;
  // A plan that hardly ever comes to an end from some position costs more there than the arithmetic can tell from nothing: what comes out can
  // even be negative. Such a cost is none that is known (Infinity), so that no other position is led there. And a round has to be no dearer
  // than the one before. It can be, where the costs it began with were none of a plan in this graph (opts.upper: an orb's chances differ a
  // little by what a note says). Then it goes on from the plan before it, with that one's exact costs everywhere, which cannot go wrong.
  let held=null, strict=false; const known=()=>{ for(const i of live) if(!(V[i]>=0 && V[i]<=SOLVER_MOST)) V[i]=Infinity; };
  if(opts.upper){ order.sort((x,y)=>V[x]-V[y]); for(let n=0;n<passes;n++) if(!pass(order)) break; whole=live.some(i=>V[i]===Infinity); }
  // (stopped: whoever drives the search has ended it. Then the last plan with its exact costs is the answer, and where there is none yet, the stop goes on.)
  let stopped=false; try{ for(;;){
    rounds++;
    const t0=trace?clock():0;
    yield {what:"solve",round:rounds}; yield* exact(whole,rough); known();
    if(held && !(V[G.start]<=held.value*(1+1e-6))){
      cu.set(held.cu); if(strict){ yield* exact(false,false); known(); break; } strict=true; whole=true; rough=false; yield* exact(true,false); known(); }
    const t1=trace?clock():0, value=V[G.start]; if(value<Infinity) held={cu:cu.slice(),value,V:V.slice()};
    if(whole && !rough){
      // A round that lowers the costs by less than the arithmetic can tell apart has found nothing: two such rounds
      // end the search (otherwise two plans of the same cost could be swapped for ever).
      let total=0, open=0; for(const i of live) if(V[i]<Infinity) total+=V[i]; else open++;
      stalled=open<unknown || before-total>1e-9*total?0:stalled+1; before=open<unknown?total:Math.min(before,total); unknown=Math.min(unknown,open);
      if(stalled>=2){ converged=true; break; }
    }
    // (opts.grace: the first plan is a poor one, and most of the work is to find it. The rounds after that are quick, so they get
    // this part of the time that it took, even when there is none left.)
    if(rounds===1 && opts.grace){ const now=clock(); until=Math.max(until,now+opts.grace*(now-began)); }
    // (opts.more: and as long as every round makes the plan cheaper by over a hundredth, they can go on for so long in all. The rounds of a heavy
    // craft are short, and one of the early ones can take off half of the cost or more.)
    if(rounds>=(opts.maxRounds||200)) break; { const now=clock(); if(now>=until && !(now<began+opts.more && value<0.99*last)) break; }
    order.sort((x,y)=>V[x]-V[y]); const sure=whole && !rough?V.slice():null;
    const first=pass(order); yield {what:"solve",round:rounds};
    if(!first && whole && !rough){ converged=true; V=sure; break; }        // no position found a cheaper step: these exact costs are the answer
    let more=0; if(first) for(let n=1;n<passes;n++){ const sw=pass(order); more+=sw; if(!sw) break; yield {what:"solve",round:rounds}; }
    if(trace) trace.push({round:rounds,whole,exactMs:t1-t0,passesMs:clock()-t1,value,switchedFirst:first,switchedLater:more});
    if(!proof && (!first || last-value<=1e-6*value)){ if(opts.quick) break; proof=true; }
    whole=proof||strict; last=value; rough=proof && !strict && first>live.length/500;
  } }catch(e){ if(e!==SOLVER_STOP || !held) throw e; stopped=true; cu.set(held.cu); V=held.V; }
  // An unrevealed modifier is revealed at once where that costs no more: a step before the reveal rests on a player's report only.
  if(converged && G.M.des){
    const asks=menu.map(a=>a.kind==="reveal"), itemOf=i=>G.flat?G.base[i]<0?null:G.G.states[G.base[i]]:G.states[i];
    for(const i of live){ const s=itemOf(i); if(!s || s===SOLVER_DEAD || !s.u || asks[F.m[cu[i]]]) continue; for(let u=from[i];u<from[i+1];u++) if(asks[F.m[u]]){ let sum=uCost[u]; for(let e=edge[u];e<edge[u+1];e++) sum+=p[e]*V[to[e]]; if(sum<=V[i]*(1+1e-9)){ cu[i]=u; break; } } }
  }
  // The cost reported is that of the plan at the real prices.
  if(floored){ uCost=price(F.m,trueCost); yield* exact(true,false); }
  // (Object.create: a graph with levels makes its items and steps only when they are asked for.)
  // (Of a graph with levels only the steps of the places the plan comes to; taken: the number of the step of every place.)
  const on=G.flat?reached():null, choice=new Array(N).fill(null); for(const i of live) if(cu[i]>=0 && (!on || on[i])) choice[i]=F.step(i,cu[i]);
  return Object.assign(Object.create(Object.getPrototypeOf(G)),G,{choice,taken:F.taken?F.taken():null,V,cost:trueCost,certain:!!safe[G.start] && V[G.start]<Infinity,expected:V[G.start],rounds,converged,trace,...(stopped?{stopped}:{})});
}
// Solves V(i) = over(i) (price(i) + sum of p V(j)) for the positions ids, with the values of all others given, by passes over
// the equations: one position after another, forwards and backwards, until no value moves by more than one part in 10^12 (or
// by more than within).
// Plain passes are slow where a craft can go round for long among these positions. So after a few of them come rounds that
// look at how each pass moves the values and take the combination of them that leaves the smallest change (GMRES, with the
// passes as what it is preconditioned with, restarted after SOLVER_ROUND of them). Returns whether the values fit; when they do
// not, V is as it was.
function solverPasses(...given){ return solverRun(solverPassesWork(...given)); }
function* solverPassesWork(V,ids,at,to,p,price,over,within){
  const enough=within||1e-12, n=ids.length, K=Math.min(SOLVER_ROUND,n), x=new Float64Array(n), where=new Int32Array(V.length).fill(-1); for(let i=0;i<n;i++) where[ids[i]]=i;
  // The positions of this set as columns of their own, and what comes from outside of it as part of the price.
  const F=new Int32Array(n+1), J=new Int32Array(at[n]), Q=new Float64Array(at[n]), given=new Float64Array(n); let E=0;
  for(let i=0;i<n;i++){ let c=price[i]; for(let e=at[i];e<at[i+1];e++){ const j=where[to[e]]; if(j<0) c+=p[e]*V[to[e]]; else if(p[e]>0){ J[E]=j; Q[E]=p[e]*over[i]; E++; } } given[i]=c*over[i]; F[i+1]=E; x[i]=V[ids[i]]; }
  for(let i=0;i<n;i++){ if(!(given[i]<Infinity)) return false; if(!(x[i]<Infinity)) x[i]=given[i]; }
  // (A value far below the largest one need not be so exact: that is of use for visits, which go down to nothing.)
  let least=0; const size=()=>{ let most=0; for(let i=0;i<n;i++) if(x[i]>most) most=x[i]; least=1e-9*most; };
  // One pass forwards and one backwards over y; plus: with the prices (else only what the values pass on to each other).
  // Returns the largest move.
  const pass=(y,plus)=>{
    let most=0;
    for(let i=0;i<n;i++){ let sum=plus?given[i]:0; for(let e=F[i],end=F[i+1];e<end;e++) sum+=Q[e]*y[J[e]]; if(plus){ let d=(sum-y[i])/(sum+least); if(d<0) d=-d; if(d>most) most=d; } y[i]=sum; }
    for(let i=n-1;i>=0;i--){ let sum=plus?given[i]:0; for(let e=F[i],end=F[i+1];e<end;e++) sum+=Q[e]*y[J[e]]; if(plus){ let d=(sum-y[i])/(sum+least); if(d<0) d=-d; if(d>most) most=d; } y[i]=sum; }
    return most;
  };
  const good=()=>{ for(let i=0;i<n;i++) V[ids[i]]=x[i]; return true; };
  for(let k=0;k<SOLVER_FIRST_PASSES;k++){ size(); if(pass(x,true)<=enough) return good(); }
  const scale=new Float64Array(n), basis=[new Float64Array(n)], H=Array.from({length:K+1},()=>new Float64Array(K)), dot=(a,b)=>{ let s=0; for(let i=0;i<n;i++) s+=a[i]*b[i]*scale[i]; return s; };
  for(let round=0;round<SOLVER_ROUNDS;round++){
    // (Every value counts by its own size.)
    size(); for(let i=0;i<n;i++) scale[i]=1/(x[i]*x[i]+least*least+1e-300);
    const first=basis[0]; first.set(x); if(pass(first,true)<=enough){ x.set(first); return good(); } for(let i=0;i<n;i++) first[i]-=x[i];
    const length=Math.sqrt(dot(first,first)); if(!(length>0) || !(length<Infinity)) return false; for(let i=0;i<n;i++) first[i]/=length;
    const c=new Float64Array(K), sn=new Float64Array(K), g=new Float64Array(K+1); g[0]=length; let k=0;
    while(k<K){
      if(!basis[k+1]) basis.push(new Float64Array(n));
      if(n>20000 || (k&15)===15) yield {what:"solve"}; const v=basis[k], w=basis[k+1]; w.set(v); pass(w,false); for(let i=0;i<n;i++) w[i]=v[i]-w[i];
      for(let j=0;j<=k;j++){ const b=basis[j], h=dot(w,b); H[j][k]=h; for(let i=0;i<n;i++) w[i]-=h*b[i]; }
      const h=Math.sqrt(dot(w,w)); if(h>0) for(let i=0;i<n;i++) w[i]/=h;
      for(let j=0;j<k;j++){ const a=H[j][k], b=H[j+1][k]; H[j][k]=c[j]*a+sn[j]*b; H[j+1][k]=c[j]*b-sn[j]*a; }
      const a=H[k][k], r=Math.sqrt(a*a+h*h); if(!(r>0)) break; c[k]=a/r; sn[k]=h/r; H[k][k]=r; g[k+1]=-sn[k]*g[k]; g[k]*=c[k]; k++;
      if(!(h>0) || Math.abs(g[k])<0.03*enough*Math.sqrt(n)) break;
    }
    const y=new Float64Array(K); for(let j=k-1;j>=0;j--){ let s=g[j]; for(let q=j+1;q<k;q++) s-=H[j][q]*y[q]; y[j]=s/H[j][j]; }
    for(let j=0;j<k;j++){ const b=basis[j], q=y[j]; for(let i=0;i<n;i++) x[i]+=q*b[i]; }
    if(x.some(v=>!(v>-Infinity && v<Infinity))) return false;
  }
  return false;
}
const SOLVER_MOST=1e12, SOLVER_ROUGH=1e-6, SOLVER_DIRECT=1200, SOLVER_FIRST_PASSES=20, SOLVER_ROUND=80, SOLVER_ROUNDS=12;
// The steps of a graph in flat arrays, for solverSolve (see SolverLevelGraph for the form), and the step every position starts
// with (cu, -1: none). "Nothing has changed" is left out of the results: the others are divided by the rest, and inv says how
// often the step is taken. For a graph whose steps are lists of objects:
function solverListedSteps(G,live,cost,opts){
  const {states,acts,safe}=G, N=states.length;
  // Only steps that stay among the positions with a certain finish; of two that do exactly the same, the cheaper.
  const usable=new Array(N).fill(null);
  for(const i of live) usable[i]=solverPrune(acts[i].filter(a=>{ for(let k=0;k<a.to.length;k++) if(!safe[a.to[k]]) return false; return true; }),cost);
  // The plan to start from: that of an earlier solution, else a first plan made from the prices.
  const had=opts.from&&opts.from.states===states?opts.from.choice:null, choice=had?had.slice():solverFirstPlan(G,live,usable,cost);
  for(const i of live){ if(!choice[i]) choice[i]=G.first[i]; if(usable[i].indexOf(choice[i])<0) usable[i].push(choice[i]); }
  let steps=0, results=0; for(const i of live){ steps+=usable[i].length; for(const a of usable[i]) results+=a.to.length; }
  const from=new Int32Array(N+1), m=new Int32Array(steps), inv=new Float64Array(steps), edge=new Int32Array(steps+1), to=new Int32Array(results), p=new Float64Array(results), cu=new Int32Array(N).fill(-1), act=[];
  let u=0, e=0, at=0;
  for(let i=0;i<N;i++){
    from[i]=u; if(at>=live.length || live[at]!==i) continue; at++;
    for(const a of usable[i]){
      let stay=0; for(let k=0;k<a.to.length;k++) if(a.to[k]===i) stay+=a.p[k]; if(stay>=1-1e-12) continue;
      const f=1/(1-stay); edge[u]=e; for(let k=0;k<a.to.length;k++) if(a.to[k]!==i){ to[e]=a.to[k]; p[e]=a.p[k]*f; e++; }
      m[u]=a.m; inv[u]=f; act.push(a); if(a===choice[i]) cu[i]=u; u++;
    }
    edge[u]=e;
  }
  from[N]=u; edge[u]=e;
  return {from,edge,to,p,inv,cu,m:m.subarray(0,u),step:(i,x)=>act[x]};
}
// For a graph with levels, whose steps are in that form already. opts.skip: steps (by number) that are not to be used. (Except on an
// item that has no other: without a step it would pass for a finished one.)
function solverFlatSteps(G,live,opts){
  let {from,edge,m,inv,to,p,steps}=G.flat; const {safe}=G, N=G.through.length, cu=new Int32Array(N).fill(-1), skip=opts.skip&&opts.skip.size?opts.skip:null, had=opts.from&&opts.from.flat===G.flat?opts.from.taken:null;
  if(!skip && !safe.some(x=>!x)){
    for(const i of live) cu[i]=had && had[i]>=0?had[i]:from[i];
    return {from,edge,to,p,inv,cu,m:m.subarray(0,steps),step:(i,x)=>G.step(i,x),taken:()=>cu.slice()};
  }
  // Steps that can lead to an item without a certain finish are left out.
  const f2=new Int32Array(N+1), e2=new Int32Array(steps+1), m2=new Int32Array(steps), i2=new Float64Array(steps), t2=new Int32Array(edge[steps]), p2=new Float64Array(edge[steps]), was=new Int32Array(steps), now=new Int32Array(steps).fill(-1); let u=0, e=0;
  const take=x=>{ for(let k=edge[x];k<edge[x+1];k++) if(!safe[to[k]]) return; e2[u]=e; for(let k=edge[x];k<edge[x+1];k++){ t2[e]=to[k]; p2[e]=p[k]; e++; } m2[u]=m[x]; i2[u]=inv[x]; was[u]=x; now[x]=u; u++; };
  for(let i=0;i<N;i++){ f2[i]=u; if(!safe[i]) continue; for(let x=from[i];x<from[i+1];x++) if(!skip || !skip.has(x)) take(x); if(skip && u===f2[i]) for(let x=from[i];x<from[i+1];x++) take(x); e2[u]=e; }
  f2[N]=u; e2[u]=e; for(const i of live){ const x=had && had[i]>=0?now[had[i]]:G.first && G.first[i]>=0?now[G.first[i]]:-1; cu[i]=x>=0?x:f2[i]<f2[i+1]?f2[i]:-1; }
  return {from:f2,edge:e2,to:t2,p:p2,inv:i2,cu,m:m2.subarray(0,u),step:(i,x)=>G.step(i,was[x]),taken:()=>Int32Array.from(cu,x=>x<0?-1:was[x])};
}
const SOLVER_MIN_STEP=1e-9, SOLVER_PASSES=3;
function solveCraft(C,opts){ return solverSolve(solverGraph(C,opts),null,opts); }
// Drop a step that does exactly what a cheaper step does: it can never be part of a cheaper plan.
function solverPrune(list,cost){
  if(list.length<2) return list;
  // (Steps with other results have another sum, but for a chance in millions of millions. Mostly there are no two alike.)
  const sums=new Set(); for(const a of list){ if(a.sum==null){ let h=a.to.length; for(let k=0;k<a.to.length;k++) h=(h+(a.to[k]+1)*Math.round(a.p[k]*0x3fffffff))%9007199254740881; a.sum=h; } sums.add(a.sum); } if(sums.size===list.length) return list;
  const seen=new Map();
  for(const a of list){
    if(!a.sig) a.sig=[...a.to].map((j,k)=>j+":"+a.p[k].toFixed(12)).sort().join(",");
    const e=seen.get(a.sig); if(!e || cost[a.m]<cost[e.m]) seen.set(a.sig,a);
  }
  return [...seen.values()];
}

// ---------- Omen of Whittling: is it worth a search with levels? ----------
// The least the craft can cost with the omen, however it is used: the cost if a Chaos Orb with the omen always took the
// modifier the plan would like to lose. (That can be a wanted one: "any three of these four", and the lowest of them is in the
// place of one that has to be there. The search with levels does not use the omen for that, so the limit has to allow for it.)
// It is worked out on the items the search has already (G, R: its graph and its solution at the prices priceOf). V: that least
// cost from every position. null when the time ran out in R or here: a plan that is not proven the cheapest says nothing about a
// lower limit.
function solverWhittleBound(G,R,opts){ return solverRun(solverBoundWork(G,R,opts)); }
function* solverBoundWork(G,R,opts){
  if(!R.converged) return null;
  const M=G.M, C=G.C, priceOf=opts&&opts.priceOf||C.p, price=solverApart(()=>G.whittles.map(a=>Object.entries(a.ledger).reduce((n,[k,q])=>n+q*priceOf(k),0))), acts=G.acts.slice(); let better=false;
  G.states.forEach((s,i)=>{
    if(s===SOLVER_DEAD || G.done[i] || !G.safe[i] || s.r!=="rare" || s.pend || s.u || solverMarked(s)) return;
    const less=G.less[i]||(G.less[i]=solverRemove(M,s,M.sides)); if(!less) return;
    G.whittles.forEach((a,q)=>{
      if(!(price[q]<R.V[i]) || C.itemLvl<a.minLvl) return;
      for(const [,u] of less){
        if(u===SOLVER_DEAD) continue;
        const h=G.added.get(solverKey(u)), rec=h&&h["any"+a.minLvl]; if(!rec) continue;
        if(acts[i]===G.acts[i]) acts[i]=acts[i].slice(); acts[i].push({m:G.menu.length+q,to:rec.to,p:rec.p});
        let sum=price[q]; for(let k=0;k<rec.to.length;k++) sum+=rec.p[k]*R.V[rec.to[k]]; if(sum<R.V[i]*(1-1e-9)) better=true;
      }
    });
  });
  // (Better nowhere: then the plan in hand is the best with the omen too.)
  if(!better) return {least:R.expected,V:R.V};
  const S=yield* solverSolveWork(Object.assign({},G,{menu:G.menu.concat(G.whittles),acts}),priceOf,Object.assign({},opts,{from:R,upper:R.V})); return S.converged?{least:S.expected,V:S.V}:null;
}
// Does a craft that follows S, a plan of a graph with levels, come to an end from every item it can come to? By the chances of
// the graph it does. But some things behind them stay as they are, however often a step is taken: how the levels lie behind a
// note, which of the modifiers that share the lowest class the omen takes, and what cannot come because it is on the item
// already (hidden, in solverLevelGraph). Here the plan has to lead on whatever they are. Returns the places of the plan from
// which it does not (an empty list: it ends), those first where the omen or another step leads on some of the time.
function solverEnds(S){
  const {from,edge,to,m}=S.flat, {taken,done,V}=S, N=taken.length, good=Uint8Array.from(done,x=>x?1:0), seen=new Uint8Array(N), order=[S.start]; seen[S.start]=1;
  for(let n=0;n<order.length;n++){ const u=taken[order[n]]; if(u<0) continue; for(let e=edge[u];e<edge[u+1];e++) if(!seen[to[e]]){ seen[to[e]]=1; order.push(to[e]); } }
  order.sort((x,y)=>V[x]-V[y]); let left=order.filter(i=>!good[i] && taken[i]>=0); const how=new Map(), ok=i=>good[i]===1;
  for(let before=-1;left.length && left.length!==before;){ before=left.length;
    left=left.filter(i=>{ let near=false; const u=taken[i]; for(let e=edge[u];e<edge[u+1];e++) if(good[to[e]]){ near=true; break; } if(!near) return true;
      let h=how.get(i); if(!h) how.set(i,h=S.hidden(i,m[u])); if(!h.some(all=>typeof all==="function"?all(ok):all.length && all.every(any=>any.some(l=>l.every(ok))))) return true; good[i]=1; return false; }); }
  return left.filter(i=>S.base[i]>=0).sort((x,y)=>(how.has(y)?1:0)-(how.has(x)?1:0));
}
// How many modifiers a craft that follows R draws on Rare items at each minimum level (of M.levels), as shares. The levels that the search
// guesses, where a note does not say them, are those of modifiers that such orbs have put on the item (prior, in solverLines). A tenth
// is taken to be drawn without a minimum, so that no level is held to be impossible.
function solverRolls(R){
  const {levels}=R.M, n=new Float64Array(levels.length), {chain,visits}=solverPassing(R); let all=0;
  chain.ids.forEach((i,v)=>{ if(!chain.results[v]) return; const a=R.menu[R.choice[i].m], q=visits[v]*(a.kind==="alch"?4:a.two?2:["chaos","exalt","regal"].includes(a.kind)?1:0); if(q>0){ n[a.kind==="alch"?0:levels.indexOf(a.minLvl)]+=q; all+=q; } });
  const w=n.map(x=>all>0?0.9*x/all:0); w[0]+=1-w.reduce((x,y)=>x+y,0); return w;
}
// About how many items the search with the levels of L (solverLines) will have on the items of G, by how many notes each can have: a level for
// one unwanted modifier, two for two, and for more the number in each part and the lowest (solverNotes). 0.35 to 0.9 times as many come up.
// {items, work}: in work one with a Forgemark on it counts for a fifth, as in solverSize.
// groups: the items of G by what their notes depend on, [an item, its unwanted modifiers, how many like it, their work].
function solverLevelGroups(G){
  const by=new Map(); G.states.forEach((s,b)=>{ if(s===SOLVER_DEAD || G.through[b] || !G.safe[b]) return; const work=solverMarked(s)?SOLVER_SIZE_MARKED:1, kinds=G.done[b]?[]:solverKinds(G.M,s), key=kinds.length?kinds.join()+"/"+s.t.map((x,i)=>x && !s.f[i]?1+s.c[i]:0).join(""):"", g=by.get(key); if(g){ g[2]++; g[3]+=work; } else by.set(key,[s,kinds,1,work]); }); return [...by.values()];
}
function solverLevelSize(groups,L){
  const top=L.lv.top, choose=(n,k)=>{ let r=1; for(let i=1;i<=k;i++) r=r*(n-k+i)/i; return r; }; let items=0, work=0;
  for(const [s,kinds,n,w] of groups){ const of=kinds.length; if(!of){ items+=n; work+=w; continue; } const many=[...new Set(kinds)].map(k=>kinds.filter(x=>x===k).length), {parts}=solverCut(L,s);
    const notes=of===1?top:of===2?(many.length===1?top*(top+1)/2:top*top):many.reduce((p,m)=>p*choose(m+parts-1,parts-1),1)*(1+(top-1)/parts)*(many.length>1?1.5:1); items+=n*notes; work+=w*notes; } return {items,work};
}
// The plan with the omen: R, a solution of the graph G without levels at the prices priceOf, or the cheaper one that the search
// with levels finds. Returns {R, whittling}, whittling being what a plan says about it (see solverPlanOf). opts: maxMs, now;
// used: how long the first search took; graphs: a list in which the graphs with levels are kept (they hold for any prices).
function solverWithOmen(G,R,opts){ return solverRun(solverOmenWork(G,R,opts)); }
function* solverOmenWork(G,R,opts){
  opts=opts||{}; const clock=opts.now||Date.now, began=clock(), left=()=>opts.maxMs>0?{maxMs:Math.max(1,opts.maxMs-(clock()-began))}:{}, priceOf=opts.priceOf||G.C.p, more=x=>Object.assign({now:clock,priceOf},opts.solve||{},left(),x||{});
  const bound=opts.bound!==undefined?opts.bound:R.certain && !(opts.maxMs>0 && opts.maxMs<=1)?yield* solverBoundWork(G,R,more()):null, atBest=bound&&bound.least, worth=atBest==null || atBest<R.expected*(1-SOLVER_WHITTLE_WORTH);
  const whittling={searched:false,atBest,...(worth?{tooLarge:true}:{})}; if(!worth) return {R,whittling};
  // (A modifier that counts as crafted however it came, solverSmallest: where the essence's has another level than the one that rolls, nobody knows
  // which one the omen would take.)
  if((G.C.either||[]).length && solverLines(G.M,SOLVER_LINES).T.some(t=>t.either && t.level!==t.madeLevel)) return {R,whittling:{searched:false,atBest:null,tooLarge:true}};
  // What the search with levels can do without. A tool that the plan has no use for: that costs next to nothing (with the same lines 31 heavy crafts
  // came out the same, and one of 130 random ones 4 in 100 dearer). Forgemarks that it does use: that is the worse of the two more often than not, but where there is no
  // time for more than a line or none, the omen can save more than the mark does. So that is tried after the other, where there is time left,
  // and the cheaper plan is taken. (names: what a search does without; P: its solution without the omen, the start for the one with it.)
  const large=R.certain?Object.keys(SOLVER_LARGE).filter(n=>G.menu.some(SOLVER_LARGE[n])):[], uses=large.length?solverUses(G,R):new Set(), idle=large.filter(n=>!uses.has(n)), timed=opts.maxMs>0 && G.pace>0;
  const graphs=opts.graphs||[], maxStates=SOLVER_LEVEL_ROOM*(opts.maxStates||SOLVER_MAX_POSITIONS), all=solverLines(G.M,SOLVER_LINES).wanted, without=names=>{ const Q=solverWithout(G,names); return Q.safe[G.start] && Q.positions<=SOLVER_LEVEL_LESS*G.positions?{names,G:Q,part:SOLVER_LEVEL_PART}:null; };
  const lean=idle.length?without(idle):null, whole={names:[],G,P:R,part:lean?SOLVER_LEVEL_WHOLE:SOLVER_LEVEL_PART}, bare=()=>uses.has("Forgemarks")?without(large.filter(n=>n==="Forgemarks" || !uses.has(n))):null;
  const solved=function*(w){ return w.P||(w.P=yield* solverSolveWork(w.G,priceOf,more({from:solverCarry(w.G,R)}))); };
  // Is there room and time for a search like this with so many lines? (Before it comes the solution without the omen, where there is none yet. The
  // last one, for which there is nothing smaller, is begun where it can work out: the time is there, and it is given up in time.)
  let took=0; const fits=(w,lines,last)=>{
    if(w.none || opts.maxMs>0 && left().maxMs<=1) return false; if(!w.groups) w.groups=solverLevelGroups(w.G);
    // (One that has too many items after all is given up when it has them. That costs time only: so without a limit of time a small chance is
    // enough, and a good one where there is nothing smaller. But after such a one it is known better how many of the items that are counted come up here: shown. With other tools
    // it can be another part of them.)
    const size=solverLevelSize(w.groups,solverLines(G.M,lines)); if((w.shown || (!timed?SOLVER_LEVEL_FEW:last?SOLVER_LEVEL_LAST[0]:SOLVER_LEVEL_SHARE))*size.items>maxStates) return false;
    const [share,part]=last?SOLVER_LEVEL_LAST:[SOLVER_LEVEL_SHARE,w.part]; return !timed || (w.P?0:(opts.used||0)/3*w.G.positions/G.positions)+(took||SOLVER_LEVEL_PACE*G.pace*share)*size.work<=part*left().maxMs; };
  // The graph for it: one that is there already (graphs), or a new one.
  const listed=function*(w,lines,last){
    let H=graphs.find(g=>g.wanted===lines && (g.G.without||[]).join()===w.names.join())||null; if(H){ if(w.G!==H.G){ w.G=H.G; w.P=null; } return (yield* solved(w)).certain || !R.certain?H:null; }
    if(!fits(w,lines,last)) return null; if(!w.P){ if(!(yield* solved(w)).certain){ w.none=true; return null; } if(!fits(w,lines,last)) return null; }
    const t0=clock(), {items,work}=solverLevelSize(w.groups,solverLines(G.M,lines)); H=yield* solverLevelWork(w.G,Object.assign({},left(),{now:clock,lines,maxStates,about:Math.round(SOLVER_LEVEL_SHARE*items),rolls:w.P.certain?solverRolls(w.P):null}));
    if(H.limited==="positions") w.shown=Math.max(w.shown||0,SOLVER_LEVEL_SHOWN*maxStates/H.came/items); if(H.limited) return null; took=(clock()-t0)/work; H.wanted=lines; graphs.push(H); return H; };
  // With all the lines where that fits, else with fewer.
  let best=null; const both=lean?[whole,lean]:[whole], search=function*(list,from,again){ for(let lines=all;lines>=from;lines--) for(const w of list){ const H=yield* listed(w,lines,!again && lines===from && w===list[list.length-1]); if(H) return yield* solverLevelPlanWork(H,w.P,priceOf,atBest,Object.assign({},opts,{more,left,clock})); } return null; };
  best=yield* search(both,Math.min(1,all));      // (no line: nothing that is wanted can be lost, and the levels tell only which one the omen takes)
  const unmarked=best && !best.whittling.linesOf?null:bare(); if(unmarked){ const other=yield* search([unmarked],best?best.whittling.lines+1:1); if(other && (!best || other.S && (!best.S || other.S.expected<best.S.expected))) best=other; }
  // Time left all the same? Then with more lines, as many as it is enough for by what the last list has taken (took). (At the same cost the plan
  // that tells more apart is the better one to have.)
  if(best && best.whittling.linesOf && timed){ const other=yield* search(both,best.whittling.lines+1,true); if(other && other.S && (!best.S || other.S.expected<=best.S.expected*(1+1e-9))) best=other; }
  if(!best) return {R,whittling};
  const {S}=best; if(!S) return {R,whittling:best.whittling};
  // (Cut short, and nothing cheaper in hand: then the omen was not worked out, and the plan says so.)
  const cheaper=S.certain && (!R.certain || S.expected<R.expected); if(!cheaper && !S.converged) return {R,whittling};
  return {R:cheaper?Object.assign(S,{positions:Math.max(S.positions,G.positions),plain:R}):R,whittling:best.whittling};      // (positions: the larger of the two searches)
}
// The plan of a graph with levels H: {S, whittling}, S being its solution, or null where it is of no use. P: the solution without levels of the
// graph that it is made from.
function* solverLevelPlanWork(H,P,priceOf,atBest,{more,left,clock,maxMs,trace}){
  // Where the plan might not end (solverEnds) the steps that lead there are left out and it is worked out again, a few times.
  // Should that not do, the items that are left keep to the plan without the omen, which ends from every one of them.
  const upper=H.costsOf(P), skip=new Set(); let S=yield* solverSolveWork(H,priceOf,more({upper}));
  for(let n=0;S.certain;n++){
    const open=solverEnds(S); if(!open.length) break; const late=maxMs>0 && left().maxMs<=1;
    if(S.stopped){ S=null; break; }      // (ended by whoever drives the search: no time to put it right)
    // (Only where the item has another step.)
    const others=i=>{ for(let u=H.flat.from[i];u<H.flat.from[i+1];u++) if(u!==S.taken[i] && !skip.has(u)) return true; return false; }, omens=open.filter(i=>solverWhittles(H.menu[H.flat.m[S.taken[i]]])), at=(omens.length?omens:open).filter(others);
    if(n<SOLVER_ENDS_TRIES && !late && at.length){ at.forEach(i=>skip.add(S.taken[i])); S=yield* solverSolveWork(H,priceOf,more({upper,skip})); continue; }
    if(!P.certain || n>SOLVER_ENDS_TRIES+3){ S=null; break; }
    const taken=S.taken.slice(), {from,edge,to,p,inv,m}=H.flat; for(const i of open){ let best=Infinity; for(let u=from[i];u<from[i+1];u++){ if(solverWhittles(H.menu[m[u]])) continue; let sum=S.cost[m[u]]*inv[u]; for(let e=edge[u];e<edge[u+1];e++) sum+=p[e]*upper[to[e]]; if(sum<best*(1-1e-12)){ best=sum; taken[i]=u; } } }
    S=yield* solverSolveWork(H,priceOf,{from:{flat:H.flat,taken},maxRounds:1,now:clock}); S.converged=false;
  }
  if(trace) trace.skipped=skip.size;
  // The lower limit goes by the average of what a roll can give. The notes say more of that, and a plan that uses it can come out a little
  // lower. The limit is none then, and is not stated.
  const under=!!S && S.certain && atBest!=null && S.expected<atBest*(1-1e-9), out={searched:true,atBest:under?null:atBest,lines:H.wanted,...(H.wanted<H.M.allLines?{linesOf:H.M.allLines}:{}),...(H.G.without?{without:H.G.without}:{})};
  // (No plan that is sure to end, or one that costs far less than any can, which would be a fault: it is not used.)
  if(!S || under && S.expected<atBest*(1-SOLVER_UNDER)) return {S:null,whittling:Object.assign(out,{atBest,refused:true})};
  return {S,whittling:out};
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
// The modifier of a real item that a mark of this class replaces: of the ordinary ones of that class the one with the highest
// modifier level. (What stays is then of more use to Omen of Whittling; the search with levels counts on it.)
function solverMarkTarget(M,st,cls){
  if(solverLifts({cls})){ const t=M.T[cls.up!=null?cls.up:cls.lock];
    return st.mods.find(m=>m.id===t.id && m.type===t.side && (cls.up!=null?m.ti===t.tier+1:m.ti<=t.tier) && !m.mark && !m.fractured && !m.crafted && !m.des)||null; }
  return st.mods.filter(m=>{
    if(m.mark||m.unrevealed||m.unknown||m.fractured||m.crafted||m.des||M.T.some(t=>simSatisfies(m,t.flat))) return false;
    const named=M.mustGo.get(m.id), mask=solverMask(M,m);
    if(named!=null) return cls.b===named;
    if(!mask) return cls.j===m.type;
    return cls.b!=null && cls.b===solverBlockerKind(M,m,mask);
  }).sort((a,b)=>modLevel(M.C,b)-modLevel(M.C,a))[0]||null;
}
function solverPolicy(C,R,label){
  return {version:1,solver:R,stages:[],scope:"full",S:{label:label||"solver"},targets:[],all:[],desKeepers:[],desTargets:[],tools:[],unavailableTools:[],goalError:null,warnings:[]};
}

// ---------- a plan, as plain data ----------
// The side of the Unrevealed Desecrated modifier on an item (null: there is none).
const solverHidden=(M,s)=>s.u?M.des.side:s.hd?(s.jd.prefix?"prefix":"suffix"):null;
// A position in words: "Rare: +80–99 to maximum Life on; +31–35% to Fire Resistance missing; 2 other suffixes".
function solverDescribe(M,s){
  if(s===SOLVER_DEAD) return "an item that cannot be finished";
  const rarity=s.r[0].toUpperCase()+s.r.slice(1), parts=[];
  M.T.forEach((t,i)=>{ parts.push(t.name+(s.t[i]?" on"+(s.f[i]?" (fractured)":"")+(s.c[i] && !M.T[i].either?" (crafted)":"")+(s.nq>>i&1?s.q?" (with the quality)":" (needs the quality)":""):s.up>>i&1?" under an Upgrading Forgemark":solverBlocked(M,s,i)?" blocked":" missing")); });
  M.btypes.forEach((b,k)=>{ if(s.b[k]) parts.push(b.name?`${b.name} still to remove`:`${s.b[k]} modifier${s.b[k]>1?"s":""} that block${s.b[k]>1?"":"s"} ${b.mask.map(i=>M.T[i].name).join(" and ")}`); });
  for(const x of M.sides){ const d=s.hd?0:s.jd[x], n=s.j[x]+s.jc[x]+d; if(n) parts.push(`${n} other ${x}${n>1?"es":""}`+(s.jc[x]?" (one crafted)":"")+(d?" (one desecrated)":""));
    if(s.jf[x]) parts.push(`${s.jf[x]} fractured other ${x}${s.jf[x]>1?"es":""} that stay${s.jf[x]>1?"":"s"}`); }
  if(s.u) parts.push("an Unrevealed Desecrated modifier");
  if(s.hd) parts.push(`an Unrevealed Desecrated ${solverHidden(M,s)} that cannot be the wanted modifier`);
  if(s.am) parts.push(`the Mark of the Abyssal Lord (a ${s.am})`);
  if(s.rn) parts.push(solverRunes(s).map(r=>AUGMENT_RUNES[r]).join(" and ")+" in a socket");
  const levels=solverNoteText(M,s); if(levels) parts.push(levels);
  for(const x of M.sides){ const n=solverMarks(s,x); if(n) parts.push(`${n} Forgemark${n>1?"s":""} in place of ${x}es`); }
  if(s.pend) parts.push(`${s.pend} more modifier${s.pend>1?"s":""} of the last orb to come`);
  return rarity+": "+(parts.length?parts.join("; "):"no modifiers");
}
// What the note of an item says (solverNotes), as data; null when there is none.
//   of       how many unwanted modifiers there are
//   lowest   what the lowest of them is, and so what the omen takes where the plan uses it: [{side, what (its kind in words)}, ...], more
//            than one where the plan does not tell which of them is the lower one
//   range    {from, below}: the ends of the range its level is in, null where there is no such end
//   mods     with one or two of them: each, {side, what, from, below}
//   counts   with more of them: how many are below the level of each wanted modifier on the item that can be removed, lowest first:
//            [{below, count, by}, ...] (none, when there is no such modifier); by: how many of each kind that is, [{side, what, of (how many
//            of the kind there are in all), count}, ...]. Without that two items could read the same that are not.
function solverNoteData(M,s){
  if(s===SOLVER_DEAD || !M.lines || !M.lines.length || solverDone(M,s)) return null;
  const list=M.notes.listOf(solverKinds(M,s)), n=s.note||0, L=M.lines, sides=["prefix","suffix"], range=c=>({from:c>1?L[c-2]:null,below:c<=L.length?L[c-1]:null});
  const kind=g=>{ const b=g<2?null:M.btypes[g-2]; return {side:b?b.side:sides[g],what:!b?"another "+sides[g]:b.name||"a modifier that blocks "+b.mask.map(k=>M.T[k].name).join(" and ")}; };
  if(!list.n) return null; const least=M.notes.least(list,n), out=lowest=>({of:list.n,lowest:[...new Set(lowest)].map(kind),range:range(least)});
  if(list.n<3){ const at=list.n===1?[n]:M.notes.pairOf(n); return Object.assign(out(list.kinds.filter((g,i)=>at[i]===least)),{mods:at.map((c,i)=>Object.assign(kind(list.kinds[i]),range(c))).sort((a,b)=>a.side<b.side?-1:a.side>b.side?1:0)}); }
  const {q,at,mask}=list.notes[n], counts=[], by=list.sorts.map((g,x)=>Object.assign(kind(g),{of:list.many[x],count:0}));
  for(let b=0;b<q.parts-1;b++){ by.forEach((k,x)=>{ k.count+=at[x][b]; }); if(q.hi[b]>0) counts.push({below:L[q.hi[b]-1],count:by.reduce((m,k)=>m+k.count,0),by:by.map(k=>Object.assign({},k))}); }
  return Object.assign(out(list.sorts.filter((g,x)=>mask>>x&1)),{counts});
}
const solverRangeText=({from,below})=>below==null?(from==null?"any level":`level ${from} or higher`):from==null?`a level below ${below}`:`a level from ${from} to ${below-1}`;
// The same in words, for a person who has to tell which item of the plan theirs is.
function solverNoteText(M,s){
  const d=solverNoteData(M,s); if(!d) return "";
  if(d.mods && d.mods.length===1) return d.mods[0].from==null && d.mods[0].below==null?"":`the unwanted ${d.mods[0].side} has ${solverRangeText(d.mods[0])}`;
  if(d.mods){
    const [a,b]=d.mods, apart=a.side!==b.side, name=m=>apart?"the unwanted "+m.side:m.what, same=a.from===b.from && a.below===b.below;
    if(same) return a.from==null && a.below==null?"":`both unwanted modifiers have ${solverRangeText(a)}`;
    return a.what===b.what?`one unwanted ${a.side} has ${solverRangeText(a)}, the other ${solverRangeText(b)}`:`${name(a)} has ${solverRangeText(a)}, ${name(b)} ${solverRangeText(b)}`;
  }
  // How many are below each of the levels, and the lowest one: its range where that says more than the numbers do.
  const {of,range}=d, which=d.lowest.map(x=>x.what).join(" or "), steps=d.counts, first=steps.findIndex(x=>x.count>0), last=steps.findIndex(x=>x.count===of);
  const own={from:first<0?steps.length?steps[steps.length-1].below:null:first>0?steps[first-1].below:null,below:first<0?null:steps[first].below}, finer=range.from!==own.from || range.below!==own.below;
  const lowest=`the lowest ${steps.length?"":"unwanted modifier "}${finer?`has ${solverRangeText(range)} (${which})`:`is ${which}`}`; if(!steps.length) return lowest;
  // (Which ones, where the number and the lowest one leave that open.)
  const kinds=k=>k.what.replace(/^another (prefix|suffix)$/,"other $1es").replace(/^a modifier that blocks /,"modifiers that block "), some=k=>k.of===1?k.what:k.count===k.of?`${k.of===2?"both":"all"} ${kinds(k)}`:`${k.count===1?"one":k.count} of the ${k.of} ${kinds(k)}`;
  const who=x=>x.count===of || !x.count || x.by.length<2 || x.count===1 && d.lowest.length===1?"":` (${x.by.filter(k=>k.count).map(some).join(", ")})`;
  const told=(last<0?steps:steps.slice(0,last+1)).map((x,i)=>(i?`${x.count===of?"all":x.count||"none"} below ${x.below}`:`${x.count===of?"every unwanted modifier has":!x.count?"no unwanted modifier has":`${x.count} of ${of} unwanted modifiers ${x.count>1?"have":"has"}`} a level below ${x.below}`)+who(x));
  return `${told.join(", ")}; ${lowest}`;
}
// The same position as data, for a page that wants to draw it: which wanted modifiers are on the item, missing or
// blocked, and how many other modifiers sit on each side.
function solverPositionData(M,s){
  if(s===SOLVER_DEAD) return {dead:true};
  // (A wanted modifier under an Upgrading Forgemark counts as blocked: its place is taken, it is not on the item yet.)
  const names=test=>M.T.filter((t,i)=>test(i)).map(t=>t.name), others={}, blocked=i=>!s.t[i] && (solverBlocked(M,s,i) || !!(s.up>>i&1));
  for(const x of M.sides) others[x]={plain:s.j[x],crafted:s.jc[x],desecrated:s.hd?0:s.jd[x],fractured:s.jf[x]};
  return {rarity:s.r,on:names(i=>s.t[i]===1),missing:names(i=>!s.t[i] && !blocked(i)),blocked:names(blocked),
    fractured:names(i=>s.f[i]===1),crafted:names(i=>s.c[i]===1 && !M.T[i].either),
    blockers:M.btypes.map((b,k)=>({side:b.side,blocks:b.mask.map(i=>M.T[i].name),count:s.b[k],hasToGo:!!b.go})).filter(b=>b.count>0 && b.blocks.length>0),
    toRemove:M.btypes.filter((b,k)=>b.name && s.b[k]>0).map(b=>b.name),
    others,pending:s.pend,
    // An Unrevealed Desecrated modifier (it is none of the others). With one: the side it is on, and whether it can still become the
    // wanted modifier. (It cannot on the other side: a bone takes the place of the Mark, wherever that is.)
    unrevealed:!!(s.u||s.hd),...(s.u||s.hd?{unrevealedSide:solverHidden(M,s),unrevealedWanted:!!s.u}:{}),
    // The Mark of the Abyssal Lord: the side it is on (present only when it is on the item).
    ...(s.am?{abyssalMark:s.am}:{}),
    // The runes in its sockets (present only in a craft whose runes are steps, when there is one).
    ...(s.rn?{runes:solverRunes(s).map(r=>AUGMENT_RUNES[r])}:{}),
    // The wanted modifiers that are on the item at a tier which has the value asked for only with the quality of the craft's
    // catalysts (present only when there is one), and quality: true once the catalysts have been used.
    ...(s.nq?{needsQuality:M.T.filter((t,i)=>s.nq>>i&1).map(t=>t.name)}:{}),...(s.q?{quality:true}:{}),
    // What the plan goes by of the levels of the unwanted modifiers (present only in a plan whose search followed them and on an
    // item that has some): levels, see solverNoteData, and in it text, the same in words. And for one unwanted modifier unwantedLevel,
    // {from, below}; for several unwantedLevels, that of the highest one on each side, as far as it is known.
    ...solverLevelData(M,s),
    // Forgemarks on the item, by side and grade (present only when there is one).
    ...(solverMarked(s)?{marks:{prefix:Object.fromEntries(SOLVER_GRADES.map((g,i)=>[g,s.mk.prefix[i]])),suffix:Object.fromEntries(SOLVER_GRADES.map((g,i)=>[g,s.mk.suffix[i]])),...(s.up?{upgrading:M.T.filter((t,i)=>s.up>>i&1).map(t=>t.name)}:{})}}:{})};
}
function solverLevelData(M,s){
  const d=solverNoteData(M,s); if(!d) return {}; const out={levels:Object.assign({text:solverNoteText(M,s)},d)}, range=m=>({from:m.from,below:m.below});
  if(d.mods && d.mods.length===1) return Object.assign({unwantedLevel:range(d.mods[0])},out);
  const high={};
  if(d.mods) for(const m of d.mods){ const h=high[m.side]; if(!h || (m.from||0)>(h.from||0)) high[m.side]=range(m); }
  else { const list=M.notes.listOf(solverKinds(M,s)), {q,at}=list.notes[s.note||0], L=M.lines; list.sorts.forEach((g,x)=>{ const side=list.side[list.kinds.indexOf(g)]?"suffix":"prefix"; for(let b=0;b<q.parts;b++) if(at[x][b] && !(high[side] && high[side].b>b)) high[side]={b,from:q.lo[b]>0?L[q.lo[b]-1]:null,below:q.hi[b]<=L.length?L[q.hi[b]-1]:null}; }); for(const x in high) high[x]=range(high[x]); }
  return Object.assign({unwantedLevels:high},out);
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
  if(a.kind==="quality") return `${a.tool} until the item has ${a.to}% quality`;
  if(a.kind==="mark") return solverTools(a).join(" + ")+" on "+(a.what||"a modifier of your choice");
  const names=solverTools(a), omens=names.filter(n=>/^Omen /.test(n)), rest=names.filter(n=>!/^Omen /.test(n));
  return rest.join(" + ")+(a.kind==="desecrate" && a.side==="mark"?" on the Mark of the Abyssal Lord":"")+(omens.length?" with "+omens.join(" and "):"");
}
// What was added between two positions, in words: "hits +# to maximum Life; another suffix".
function solverAddedText(M,s,u){
  const parts=[];
  M.T.forEach((t,i)=>{ if(u.t[i] && !s.t[i]) parts.push((u.nq>>i&1?SOLVER_NEEDS_QUALITY:"")+"hits "+t.name); });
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
// The same for a group too large for elimination: the equations y(v) (1 - self(v)) = given(v) + the sum of p y(u) over the
// [u, p] that links(v) lists, by passes (solverPasses). order: the group in the order in which a craft comes to its items (or the
// other way round), so that one pass carries a value a long way.
function solverGroupPasses(order,given,links,self){
  const m=order.length, at=new Map(order.map((v,x)=>[v,x])), from=new Int32Array(m+1), link=[], part=[];
  order.forEach((v,x)=>{ for(const [u,p] of links(v)){ link.push(at.get(u)); part.push(p); } from[x+1]=link.length; });
  const U=Int32Array.from(link), P=Float64Array.from(part), start=Float64Array.from(order,given), scale=Float64Array.from(order,v=>1/(1-Math.min(self[v],1-1e-15))), y=new Float64Array(m);
  if(solverPasses(y,Int32Array.from(order,(v,x)=>x),from,U,P,start,scale,1e-10)) return y;
  // (Should they not get there: plain passes, thousands if need be.)
  for(let pass=0;pass<20000;pass++){
    let change=0;
    for(let x=0;x<m;x++){ let sum=start[x]; for(let e=from[x],end=from[x+1];e<end;e++) sum+=P[e]*y[U[e]]; sum*=scale[x]; let d=sum-y[x]; if(d<0) d=-d; if(d>change) change=d; y[x]=sum; }
    if(change<1e-13) break;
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
    else { const order=group.slice().sort((a,b)=>toGo(b)-toGo(a) || a-b), y=solverGroupPasses(order,v=>entering[local[v]],v=>into[v].filter(([u])=>groupOf[u]===k),self); order.forEach((v,x)=>{ perAttempt[v]=y[x]; }); }
  }
  // The chance that an attempt which is at an item finishes before it is back at the start: groups from the end.
  const finishes=new Float64Array(n);
  for(let k=0;k<loops.length;k++){
    const group=loops[k], m=group.length, B=inside[k];
    if(m===1 && !chain.results[group[0]]){ finishes[group[0]]=R.done[chain.ids[group[0]]]?1:0; continue; }
    const leaving=group.map(v=>{ let sum=0; for(const [j,p] of chain.succ[v]) if(j!==0 && groupOf[j]!==k) sum+=p*finishes[j]; return sum; });
    if(B) for(let x=0;x<m;x++){ let sum=0; for(let w=0;w<m;w++) sum+=B[x*m+w]*leaving[w]; finishes[group[x]]=sum; }
    else { const order=group.slice().sort((a,b)=>toGo(a)-toGo(b) || a-b), y=solverGroupPasses(order,v=>leaving[local[v]],v=>chain.succ[v].filter(([j])=>j!==v && j!==0 && groupOf[j]===k),self); order.forEach((v,x)=>{ finishes[v]=y[x]; }); }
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
// In a plan that goes by modifier levels the same item can need another step at other levels, and the list may not show that, for it has the
// likeliest items only. unlike, on a step of the list: the levels (range and lowest as in position.levels, with mods or counts) at which
// the plan takes another step on an item that is the same otherwise, and that step.
function solverUnlike(R,steps){
  if(!R.base) return; const listed=new Map(); for(const x of steps) if(x.step && x.position.levels){ const b=R.base[x.id]; if(!listed.has(b)) listed.set(b,[]); listed.get(b).push(x); }
  if(listed.size) R.base.forEach((b,i)=>{
    const like=R.choice[i] && !R.done[i] && listed.get(b); if(!like) return; const step=solverStepText(R.menu[R.choice[i].m]), other=like.filter(x=>x.step!==step); if(!other.length) return;
    const {range,lowest,mods,counts}=solverNoteData(R.M,R.stateAt(i)), one={step,range,lowest,...(mods?{mods}:{counts})}, name=JSON.stringify(one); for(const x of other){ x.unlike=x.unlike||[]; if(!x.unlike.some(y=>JSON.stringify(y)===name)) x.unlike.push(one); }
  });
}
// What a step rests on that is not confirmed in game, as short codes (the plan's notes say each in a sentence):
//   forgemark       the side and the weights of a reforged modifier
//   essence_level   an essence on an item whose level is below that of the essence's modifier
//   upgrade_level   an Upgrading Forgemark that lifts a modifier to a tier above the item's level (or can: one that is
//                   good enough can be of the best tier the item's level allows)
//   abyss_mark      Essence of the Abyss, and the bone that replaces its Mark
//   two_runes       both runes in one item
//   catalyst_quality  the catalysts: how much larger a value gets with quality, how it is rounded, and how many catalysts it takes
//   emotion_side    a Liquid Emotion on a jewel with no slot left on the new modifier's side: that the removal comes
//                   from that side
//   before_reveal   an orb or an essence on an item with an Unrevealed Desecrated modifier: that it works, and that it can
//                   take that modifier (a player's report)
//   whittle_level   Omen of Whittling on an item with a wanted crafted or desecrated modifier that could go as well: that it
//                   counts with its own modifier level; or with a fractured one that may be the lowest: that it is
//                   passed over
function solverUnconfirmed(M,s,a,locks){
  const C=M.C, live=s!==SOLVER_DEAD, side=a.output&&a.output.type;
  // (The Reforge turns one mark after another: this step is about the first of those on the item.)
  const lifted=!live?-1:a.kind==="mark"&&solverLifts(a)?(a.cls.up!=null?a.cls.up:a.cls.lock):a.kind==="reforge"&&s.up?solverNextUpgrade(M,s):-1;
  const past=lifted>=0 && (M.T[lifted].flat.ilvl>C.itemLvl || (a.kind==="mark"?a.cls.lock!=null:!!locks && locks.has(lifted)));
  return [(a.kind==="mark"||a.kind==="reforge") && lifted<0?"forgemark":null,past?"upgrade_level":null,essenceAboveLevel(C,a)?"essence_level":null,solverOnMark(a)?"abyss_mark":null,live && a.kind==="socket" && (s.rn|M.runesFixed)?"two_runes":null,a.kind==="quality"?"catalyst_quality":null,
    live && solverWaits(s,a)?"before_reveal":null,
    live && solverWhittles(a) && Object.values(solverWhittleRests(M,s)).some(Boolean)?"whittle_level":null,
    live && a.emotion && solverCount(M,s,side)>=craftLimits(solverCap(M,s),"rare")[side]?"emotion_side":null].filter(Boolean);
}
// A step that changes an item whose desecrated modifier is not revealed yet.
const solverWaits=(s,a)=>!!(s.u||s.hd) && !["reveal","restart","rebuy","reforge","roll"].includes(a.kind);
// What nobody confirms about Omen of Whittling, on this item: crafted, desecrated: there is a wanted modifier of that sort that can
// be removed (does it count with its own modifier level?); locked: there is a fractured one that can have a lower level than the
// unwanted one that goes, whose class reaches up to the next line (does the omen pass over it?). That the omen can take a desecrated
// modifier is the game's own word: it marks them "if they can be rerolled" (patch notes 0.3.1).
function solverWhittleRests(M,s){
  const c=M.notes.least(M.notes.listOf(solverKinds(M,s)),s.note||0), end=c<=M.lines.length?M.lines[c-1]:Infinity;
  return {crafted:s.c.some((x,i)=>x && !s.f[i]),desecrated:M.T.some((t,i)=>t.des && s.t[i]),locked:M.T.some((t,i)=>s.f[i] && (s.c[i]?t.madeLevel:t.level)<end) || s.jf.prefix+s.jf.suffix>0};
}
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
const WHITTLE_NOTE="Omen of Whittling: the Chaos Orb takes the modifier with the lowest modifier level. That is not the tier (players' reports; the omen says “the lowest level modifier”). The plan uses it only where the lowest one that can be removed is a modifier you did not ask for, for certain. With the omen active the game shows which modifier will go when you hold the orb over the item: look before you click.";
// Said by a plan that uses catalysts. (a: its step.)
function qualityNote(C,a){
  const count=a.ledger["cat:"+a.tool];
  return `Quality: ${a.tool}s add quality to a ring or amulet that makes its ${a.tag} modifiers larger (the game's own text and table; ${a.to}% at most on this item). `
    +`Not confirmed in game, and how the plan takes it: each 1% of quality makes those values 1% larger (three guides say so, no text of the game), a value is rounded down, `
    +`and one catalyst adds 1% (guides say 1 to 2%, more on a low item level), so ${count} are counted and you may need fewer. The plan uses them last: whether another step leaves quality on the item is not documented. `
    +`It goes by the lowest value a tier can roll, so a modifier it calls good enough is so whatever it rolled.`;
}
// Said by a plan that sockets a rune.
function runeNote(C,runes){
  const what={serles:"Serle's Triumph (one more suffix)",astrids:"Astrid's Creativity (a second crafted modifier)"};
  return `${runes.map(r=>what[r]).join(" and ")}: a rune fills an Augment Socket for good. It cannot be removed or replaced, and no other augment can use that socket. The plan counts an Artificer's Orb for the socket; leave the orb out if your item has a free one. A fresh base has neither.`
    +(runes.includes("serles")?" Players report that a character can wear only one item with Serle's Triumph.":"")+(/^Sceptre/.test(C.base.name)?" The text of the Artificer's Orb does not name sceptres; a wiki says that it works on them.":"");
}
// Said by a plan that uses Essence of the Abyss, or a bone on an item with its Mark (lich: with a lich omen).
const abyssNote=lich=>"Essence of the Abyss puts the Mark of the Abyssal Lord on the item, as a prefix or a suffix with equal chances (the weights in the game's own table). The next bone always replaces the Mark (the game's glossary), so it needs no open slot and no Necromancy omen. Not confirmed in game: that the desecrated modifier comes on the Mark's side; that the Mark ends on the side the Crystallisation omen names when the other side has no slot left (players report that the game sometimes refuses the essence there and takes it on another try); "
  +(lich?"that a lich omen works on that bone (one player reports that it did not); ":"")+"and that the reveal then offers your modifier with the chance you typed (the glossary says the new modifier is “of a higher tier”).";
const ESSENCE_REMOVAL_NOTE="A Perfect Essence, a Corrupted Essence or an Alloy removes one modifier before it adds its own: one on the side its Crystallisation omen names, or any one without an omen. Which one is assumed to be equally likely among those it can remove.";
// G: the largest search that was made for the plan, which says what was left out (R's own, where there is no other).
function solverCaveats(C,R,G=R){
  const menu=solverPlanMenu(R), kinds=new Set(menu.map(a=>a.kind)), out=[];
  if(!weightsKnown(C.base)) out.push(`No weights are known for ${C.base.name}: every tier of every modifier is treated as equally likely, so the odds and costs of this plan are not real. Use the steps, not the numbers.`);
  else out.push("The odds use community weights for each modifier tier (Craft of Exile's); the game does not publish weights.");
  if(kinds.has("fracture")) out.push("Which modifier a Fracturing Orb locks is assumed to be equally likely among the fracturable ones.",FRACTURE_CRAFTED_NOTE);
  if(kinds.has("chaos")||kinds.has("annul")) out.push("Which modifier a Chaos Orb or an Orb of Annulment removes is assumed to be equally likely among those it can remove.");
  if(menu.some(solverWhittles)){
    const rests=k=>solverHolds(R,(s,a)=>!!a && solverWhittles(a) && solverWhittleRests(R.M,s)[k]), open=[rests("crafted")?"that a crafted modifier counts with its own modifier level (one player's report fits)":null,rests("desecrated")?"that a desecrated modifier counts with its own modifier level (the omen marks those too, by the patch notes 0.3.1)":null,rests("locked")?"that the omen passes over a fractured modifier":null].filter(Boolean);
    out.push(WHITTLE_NOTE+(open.length?` Not confirmed in game: ${open.join(", and ")}.`:""));
  }
  if(kinds.has("alch")) out.push("The four modifiers of an Orb of Alchemy are assumed to be drawn one after another from the ordinary pool.");
  if(menu.some(a=>a.kind==="essence_replace" && !a.emotion)) out.push(ESSENCE_REMOVAL_NOTE);
  if(menu.some(a=>a.emotion)) out.push(EMOTION_NOTE);
  const above=menu.filter(a=>essenceAboveLevel(C,a)); if(above.length) out.push(essenceLevelNote(C,above));
  const lifts=menu.filter(a=>a.kind==="mark" && a.grade==="upgrading"), perItem=R.marksPerItem===1?" For this craft it places one mark per item at most: with two the search grows past its limit.":" It places two marks per item at most.";
  // (Which of several like modifiers a mark goes on matters to a plan that follows their levels, see solverMarkTarget.)
  if(menu.some(a=>a.kind==="mark" && a.grade!=="upgrading")) out.push(FORGEMARK_NOTE+perItem+(R.M.lines?" Where a mark can go on one of several modifiers alike to the plan, it goes on the one with the highest modifier level.":""));
  if(lifts.length) out.push(upgradeNote(R.M,lifts)+(lifts.length===menu.filter(a=>a.kind==="mark").length?perItem:""));
  if(G.abyss===false) out.push("Essence of the Abyss was not considered for this craft: with it it has more items to work out than the search allows. The plan is the best one without it.");
  if(G.marksPerItem===0) out.push("Forgemarks were not considered for this craft: with them it has more items to work out than the search allows. The plan is the best one without them.");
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
  if(solverHolds(R,(s,a)=>s!==SOLVER_DEAD && !!a && solverWaits(s,a))) out.push("On some items the plan uses an orb or an essence before it reveals the desecrated modifier, or takes one away without revealing it. The game's texts neither allow nor forbid that; a player reports that an essence works there and can take the unrevealed modifier away, as the plan has it.");
  if(menu.some(a=>a.two)) out.push(GREATER_EXALTATION_NOTE);
  if(menu.some(a=>a.minLvl>0)) out.push("A modifier with no tier at or above a Greater or Perfect orb's minimum level is assumed to roll at its highest tier.");
  const catalysts=menu.find(a=>a.kind==="quality"); if(catalysts) out.push(qualityNote(C,catalysts));
  const sockets=menu.filter(a=>a.kind==="socket"), free=C.runeSteps?C.runesFixed||[]:[C.extraSuffix?"serles":null,C.extraCrafted?"astrids":null].filter(Boolean);
  if(sockets.length) out.push(runeNote(C,sockets.map(a=>a.rune)));
  // (A rune the craft asks for that is no step of the plan: it has no price, or runes were not to be steps.)
  if(free.length) out.push(`The plan takes ${free.map(r=>AUGMENT_RUNES[r]).join(" and ")} to be in every item from the start, a fresh base too, and leaves the cost out.`);
  for(const r of C.runesLeft||[]) out.push(`${AUGMENT_RUNES[r]} is left out of the plan: this item has a socket for one rune only${priceSource(AUGMENT_RUNES[r])==="guess"?", and it has no price":""}.`);
  // (Both in one item, whether the plan sockets them, the item had them, or the craft takes one to be there.)
  const fixed=solverRuneBits(free); if(fixed===3 || solverHolds(R,s=>s!==SOLVER_DEAD && (s.rn|fixed)===3)) out.push("Serle's Triumph and Astrid's Creativity in the same item: not confirmed.");
  out.push("Modifiers that are neither wanted nor in a wanted modifier's way are counted, not named. For the part of the pool they take out of a roll the plan uses the average, so its cost can differ a little from the same plan played out on full items. That no plan is cheaper, or none below some cost, holds by this average too: a player who sees which modifiers are on an item can at times do a little better.");
  return out;
}
// Play the plan on full items with the trial loop and the rule functions. Returns the mean cost with its standard
// error, so that the solver's own number can be compared with it honestly.
// opts.maxMs stops the playing-out after that time; opts.maxActions bounds one trial (the trial loop's own limit
// otherwise). A trial cut short by either is counted in "cut", not in the mean: the mean of the finished trials
// is then too low (the long, dear trials are the ones that were cut), and "allFinished" is false.
// opts.most ends it as well, after so many steps in all, but never in the middle of a try: then there are fewer tries, each played to its end, and it does not go by the time.
// (The trial loop plays it on the craft as the search took it: with the runes as steps where they are.)
function solverSimulate(C,R,n,seed,opts){ return solverRun(solverSimulateWork(C,R,n,seed,opts)); }
function* solverSimulateWork(C,R,n,seed,opts){
  opts=opts||{};
  const policy=solverPolicy(C,R), rng=mulberry(seed==null?12345:seed), costs=[], reasons={}, counts={}; let trials=0, cut=0;
  const clock=opts.now||Date.now, deadline=opts.maxMs>0?clock()+opts.maxMs:null, trialOpts=deadline?Object.assign({},opts,{deadline}):opts;
  yield* solverApartWork((function*(){
    let steps=0; for(let i=0;i<n;i++){
      if(deadline && clock()>=deadline) break; if(opts.most>0 && steps>=opts.most){ n=i; break; }
      const run=simTrialSteps(C,policy,rng,trialOpts); let t; for(let k=1;;k++){ const step=run.next(); if(step.done){ t=step.value; break; } if((k&63)===0) yield {what:"check"}; } trials++; steps+=t.operations; yield {what:"check"};
      reasons[t.reason]=(reasons[t.reason]||0)+1;
      if(t.status==="completed"){ costs.push(t.cost); for(const k in t.counts) counts[k]=(counts[k]||0)+t.counts[k]; }
      else if(t.status==="censored") cut++;
    }
  })());
  const m=costs.length, mean=m?costs.reduce((a,b)=>a+b,0)/m:Infinity;
  const variance=m>1?costs.reduce((a,b)=>a+(b-mean)*(b-mean),0)/(m-1):0;
  for(const k in counts) counts[k]/=m||1;
  return {asked:n,trials,completed:m,cut,allFinished:m===n,mean,standardError:m?Math.sqrt(variance/m):Infinity,reasons,counts};
}
// How far the number of the plan S is from what the plan costs on full items. The plan goes by a summary of the item: by what it notes of
// the levels of the unwanted modifiers, and by an average of what a roll can still give. So here it is played out with the rule
// functions, and the steps are weighed: the price of a step and what its results cost from there on by the plan, each with its exact
// chance on the real item, less what the plan says of that item. Along a craft all this adds up to the error of the plan's number, on
// average, for everything else cancels out. And it varies far less than the costs do: a second gives the error to about one part in a
// hundred, where the costs themselves would take minutes. (Of a long craft only a share of the steps is weighed, each for the more.)
// Returns {off, margin, tries}: off is a part of the plan's number (0.1: it really costs a tenth more), margin the standard error of it.
// null: too few tries came to their end, or one did not end well (solverSimulate then says why). opts: steps, how many a craft takes on
// average; maxMs, now, seed.
// (The error can sit in a few steps that only some of the tries come to. So a run of them does not end early before it has had 150.)
const SOLVER_WEIGH={steps:20,share:0.02,items:6000,tries:2000,least:12,early:150,sharp:0.004,small:0.01,maxMs:1500,part:1/6,more:1.5};      // (part of the whole time: that much, or half of it when there is no time left)
function solverWeigh(S,opts){ return solverRun(solverWeighWork(S,opts)); }
function* solverWeighWork(S,opts){
  if(!(S.expected>0)) return null; const C=S.C, M=S.M, W=SOLVER_WEIGH, policy=solverPolicy(C,S), rng=mulberry(opts.seed==null?12345:opts.seed), clock=opts.now||Date.now, until=opts.maxMs>0?clock()+opts.maxMs:Infinity, share=Math.min(1,Math.max(W.share,W.steps/(opts.steps||1)));
  // (It may take longer for the first few tries of a very long craft, and where the number seems too low but chance could still be why.)
  const open=()=>tries>=W.least && sum/tries>W.small && sum/tries<=2*error(), room=()=>open()?1+W.more:1;
  const over=()=>{ const now=clock(); return now>=until && (tries>=W.least && !open() || now>=until+W.more*opts.maxMs); };
  const toGo=st=>{ const s=solverPosition(M,st); if(s!==SOLVER_DEAD && solverDone(M,s)) return 0; const i=S.index.get(solverKey(s)); return i==null?NaN:S.V[i]; };
  // Results that are one item to the plan are looked up once: those with new modifiers of one kind and one class.
  const kinds=new Map(), kindOf=m=>{
    if(!m) return ""; const id=m.id+"."+m.ti; if(m.crafted || m.des || m.fractured || m.mark || m.unrevealed || !M.lines) return id; let k=kinds.get(id); if(k) return k;
    const t=M.T.findIndex(x=>simSatisfies(m,x.flat)), mask=solverMask(M,m), b=M.mustGo.has(m.id)?M.mustGo.get(m.id):mask?solverBlockerKind(M,m,mask):-1; k=t>=0?"wanted "+t+(m.ti>M.T[t].strict?" with quality":""):(b>=0?"kind "+b:mask?id:m.type)+"/"+M.lv.classOf(modLevel(C,m)); kinds.set(id,k); return k;
  };
  let items=0, tries=0, sum=0, squares=0; const error=()=>Math.sqrt(Math.max(0,squares/tries-(sum/tries)**2)/(tries-1)), said=()=>tries<W.least?null:{off:sum/tries,margin:error(),tries};
  // (sharp: go on until the error is known this well, or for so many items, opts.most. Every now and then it says how far it is: weighed.)
  const sharp=opts.sharp||0, enough=()=>sharp?tries>=W.early && error()<sharp || opts.most>0 && items>=opts.most:!(tries<W.tries*room() && items<W.items*room());
  return yield* solverApartWork((function*(){
    while(!enough()){
      let st=craftStart(C), off=0; if((tries&15)===15) yield {what:"check",weighed:said()};
      for(let n=1;;n++){
        if((n&63)===0) yield {what:"check",weighed:said()};
        if(over()){ off=NaN; break; }
        const a=solverNextAction(C,policy,st); if(a.kind==="terminal"){ if(a.status==="completed") break; return null; }
        if(share<1 && rng()>=share){ st=craftResultState(st,craftDraw(C,st,a,rng)); continue; }
        const seen=new Map(); let d=-toGo(st), r=rng(), next=null; for(const k in a.ledger) d+=a.ledger[k]*C.p(k); items++;
        for(const o of craftOutcomes(C,st,a)){ const id=(o.removed?o.removed.id:"")+">"+kindOf(o.added)+(o.fractured?"!"+o.fractured.id:""); let v=seen.get(id); if(v==null) seen.set(id,v=toGo(craftResultState(st,o))); d+=o.p*v; if(r>=0){ next=o; r-=o.p; } }
        if(!(Math.abs(d)<Infinity)) return null; off+=d/share; st=craftResultState(st,next);
      }
      if(off!==off) break; off/=S.expected; tries++; sum+=off; squares+=off*off;
      if(!sharp && tries>=W.early){ const margin=error(); if(margin<W.sharp || Math.abs(sum/tries)+2*margin<W.small) break; }
    }
    return said();
  })());
}
// What builds up along a craft that follows the plan, from the start on, when an item adds priceAt(i) each time its step is
// taken: the equations V(i) = priceAt(i) + sum of chance x V(result) for the items the plan comes to.
function solverAlong(R,priceAt){
  const N=R.through.length, {choice,through}=R, flat=i=>{ const sum=new Map(); let extra=priceAt(i); const go=(a,q)=>{ for(let k=0;k<a.to.length;k++){ const j=a.to[k], b=through[j]?choice[j]:null; if(b){ extra+=q*a.p[k]*priceAt(j); go(b,q*a.p[k]); } else sum.set(j,(sum.get(j)||0)+q*a.p[k]); } }; go(choice[i],1); return {i,extra,sum}; };
  const at=new Map(), rows=[]; if(!choice[R.start]) return 0; const queue=[R.start]; at.set(R.start,0);
  while(queue.length){ const row=flat(queue.pop()); rows.push(row); for(const j of row.sum.keys()) if(choice[j] && !at.has(j)){ at.set(j,1); queue.push(j); } }
  if(rows.length>=SOLVER_DIRECT){
    // Many items: by passes (solverPasses), the ones closest to the end first.
    rows.sort((x,y)=>R.V[x.i]-R.V[y.i]); const n=rows.length, from=new Int32Array(n+1), price=new Float64Array(n), over=new Float64Array(n), to=[], p=[], V=new Float64Array(N);
    rows.forEach((row,x)=>{ let stay=0; for(const [j,q] of row.sum){ if(j===row.i){ stay+=q; continue; } to.push(j); p.push(q); } from[x+1]=to.length; price[x]=row.extra; over[x]=1/(1-stay); V[row.i]=row.extra>0?row.extra/(1-stay):0; });
    if(solverPasses(V,Int32Array.from(rows,r=>r.i),from,Int32Array.from(to),Float64Array.from(p),price,over)) return V[R.start];
  }
  const own=new Float64Array(N), step=new Array(N).fill(null); for(const row of rows){ own[row.i]=row.extra; step[row.i]={m:row.i,to:Int32Array.from(row.sum.keys()),p:Float64Array.from(row.sum.values())}; }
  return solverExactValues(N,i=>step[i],own,0,null)[R.start];
}
// The spread (standard deviation) of what one craft costs when it follows the plan, from the solution itself. The variance
// of the cost from an item on is that from its results, on average, plus the average square of how far a result leads away
// from the expected cost: the same equations as those of the costs, with another price per step.
function solverSpread(R){
  const {choice,cost,V}=R;
  return Math.sqrt(solverAlong(R,i=>{ const a=choice[i]; if(!(V[i]<Infinity)) return 0; let sum=0; for(let k=0;k<a.to.length;k++){ const d=cost[a.m]+V[a.to[k]]-V[i]; sum+=a.p[k]*d*d; } return sum; }));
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
// The craft for the smallest search there is, where a wanted modifier rolls and an essence gives it as well. (It was two modifiers in the list
// once, and what could be worked out for one of them still has to be.) To tell the two ways apart takes a tenth to a half more items. So here one such
// modifier counts as crafted however it came (either): both its ways are open, in a search that is no larger than one with rolls only. What that
// costs: no essence gives another modifier next to it, not even where it rolled by itself. So it is only one of them, the one that rolls most rarely of
// those that the goal has room for as a crafted one. The others come by rolls only (oneWay). C itself where there is none.
function solverSmallest(C,opts){
  const two=joinedTargets(C,true).filter(t=>!t.crafted && targetRollable(C,t)); if(!two.length) return C;
  const league=C.league||"challenge", sold=t=>["u","r"].some(kind=>essenceRecipes(C,t,kind).some(r=>toolAvailable("ess:"+r.name,league) && (opts.guessed || priceSource(r.name)!=="guess")));
  const weight=(m,good)=>m.tiers.reduce((n,x,i)=>x.ilvl<=C.itemLvl && good(i)?n+x.weight:n,0), share=t=>{ const own=C.base.mods.filter(m=>!m.des && m.type===t.type); return weight(own.find(m=>m.id===t.id),i=>i<=simTier(t))/own.reduce((n,m)=>n+weight(m,()=>true),0); };
  const either=two.filter(t=>sold(t) && !craftGoalError(Object.assign({},C,{made:[t.id]}))).sort((a,b)=>share(a)-share(b)).slice(0,1).map(t=>t.id);
  return Object.assign({},C,{either,oneWay:two.map(t=>t.id).filter(id=>!either.includes(id)),menu:null,startLegal:null,againItem:null});
}
// How a craft is searched when not everything fits. SOLVER_AT_ONCE: a search of no more items than this is made at once, with everything in it. SOLVER_COSTS: what a heavy
// craft costs more without a thing, as logarithms (on average over 70 of them): without the runes 1.11 times as much, with one Forgemark per item in
// place of two 1.12, with none in place of one 1.18, without Essence of the Abyss 1.5. essence: the rune that only an essence needs; either: see
// solverSmallest. SOLVER_OMEN: of what the omen can save at most (solverWhittleBound), as a logarithm, about this part comes true.
// With a limit of time (opts.maxMs): SOLVER_LISTING: the part of what is left in which the items of a larger search have to be found. SOLVER_FITS: a larger search is only begun
// when it takes no more than this part of what is left, by its count and the pace of the smallest one. SOLVER_LAST: the part of the whole time that the smallest one
// gets at least. SOLVER_GRACE: see solverSolve. SOLVER_MORE: where it still makes the plan cheaper the solving can have so many times the whole time, or so
// many milliseconds more than that, whichever is less, counted from the start of it all.
const SOLVER_AT_ONCE=2500, SOLVER_COSTS={runes:0.1,second:0.11,first:0.17,abyss:0.4,essence:0.05,either:0.03}, SOLVER_OMEN=0.6;
const SOLVER_LISTING=0.45, SOLVER_FITS=0.9, SOLVER_LAST=0.3, SOLVER_GRACE=0.3, SOLVER_MORE=[1.3,2000];
// The craft as its goal is checked. A wanted modifier that is asked for by value counts at the worst tier that has the value with the
// quality of the craft's catalysts, where those are a step of the search (they have a price); else at the tier that has it by itself.
// (So a value whose own tier is above the item's level is no impossible goal when a tier within it does with the quality.)
function solverGoalContext(C,opts){
  const q=craftQuality(C), step=q && q.tag?craftMenu(C).find(a=>a.kind==="quality"):null;
  if(!step || !Object.keys(step.ledger).every(k=>toolAvailable(k,C.league||"challenge") && (opts.guessed || priceSource(keyName(k).name)!=="guess"))) return C;
  const targets=C.targets.map(t=>{ const x=t.des?null:q.tiers.get(t.id+"|"+t.type); if(!x || !(x.loose>x.strict)) return t;
    return Object.assign({},t,flatten(C.base.mods.find(m=>!m.des && m.id===t.id && m.type===t.type),x.loose),{name:t.name}); });
  return Object.assign({},C,{targets});
}
function solvePlan(C,opts){ return solverRun(solvePlanWork(C,opts)); }
function* solvePlanWork(C,opts){ return yield* solverApartWork(solverPlanWork(C,opts||{})); }
function* solverPlanWork(asked,opts){
  let C=solverContext(asked,opts);
  const startError=simStateError(craftStart(C),itemCap(C,craftStart(C)));
  // The goal the plan is made for, and the sentences that state it: for this plan, and for the tested strategies
  // shown with it (which always aim for every wanted modifier and remove everything else).
  const setting={goal:craftGoal(C),goalNote:craftGoalNote(C,"solver"),goalNotes:[craftGoalNote(C,"solver"),craftGoalNote(C,"staged")]};
  if(C.atLeast!=null && C.atLeast>setting.goal.wanted) return Object.assign({ok:false,reason:"impossible-goal",detail:"at_least_more_than_wanted"},setting);
  if(startError) return Object.assign({ok:false,reason:"invalid-item",detail:startError},setting);
  const goal=craftGoalError(solverGoalContext(C,opts));
  if(goal){
    // Would the catalysts make it a goal, which have no price? (A value whose own tier is above the item's level.) Then the answer names them.
    const catalysts=craftMenu(C).find(a=>a.kind==="quality");
    if(catalysts && !craftGoalError(solverGoalContext(C,{guessed:true}))) return Object.assign({ok:false,reason:"impossible-goal",detail:"needs_quality_without_a_price",leftOut:Object.keys(catalysts.ledger).map(k=>keyName(k).name)},setting);
    // Would a rune make it a goal, one that has no price? Then the answer names what is missing.
    const could=(C.runeSteps||[]).length?null:runeContext(asked,()=>true), gone=could && (could.runeSteps||[]).length && !craftGoalError(could)
      ?[...could.runeSteps.map(r=>"rune:"+AUGMENT_RUNES[r]),"orb:artificer"].map(k=>keyName(k).name).filter(n=>priceSource(n)==="guess"):[];
    return Object.assign({ok:false,reason:"impossible-goal",detail:gone.length?"needs_a_rune_without_a_price":goal},gone.length?{leftOut:gone}:{},setting);
  }
  // A wanted modifier that is asked for by value which no tier of it has: with the quality that the item's catalysts bring it may, and
  // then the catalysts need a price.
  const wish=craftQuality(C), short=wish?[...wish.tiers.values()].filter(q=>q.strict<0):[];
  if(short.length){
    const step=craftMenu(C).find(a=>a.kind==="quality"), keys=step?Object.keys(step.ledger):[], priced=keys.every(k=>opts.guessed || priceSource(keyName(k).name)!=="guess"), here=keys.every(k=>toolAvailable(k,C.league||"challenge"));
    if(!step || short.some(q=>q.loose<0) || !here) return Object.assign({ok:false,reason:"impossible-goal",detail:"value_out_of_reach"},setting);
    if(!priced) return Object.assign({ok:false,reason:"impossible-goal",detail:"needs_quality_without_a_price",leftOut:keys.map(k=>keyName(k).name)},setting);
  }
  // A desecrated modifier above the item's level cannot be revealed on it.
  const hoped=C.desChance!=null?craftDesToAdd(C):null;
  if(hoped && hoped.must!==false && desWantedLevel(C,hoped)>C.itemLvl) return Object.assign({ok:false,reason:"impossible-goal",detail:"desecrated_target_above_item_level"},setting);
  const clock=opts.now||Date.now, began=clock(), timed=opts.maxMs>0, left=()=>timed?{maxMs:Math.max(1,opts.maxMs-(clock()-began))}:{};
  // What the search can do without: runes that the goal can do without, one Forgemark per item or both, Essence of the Abyss. Each of these multiplies the
  // items. (bare: the craft with the runes that it cannot do without. An essence can need one that the goal itself can do without, see runeContext; barest has no such
  // rune either. slim, last: the same two, and of a modifier that rolls and that an essence gives as well the two ways are not told apart, see solverSmallest.)
  const stepsOf=X=>(X.runeSteps||[]).length, full=C, fewer=(X,more)=>{ if(!stepsOf(X)) return X; const Y=solverContext(Object.assign({},asked,{runes:null,extraSuffix:false,extraCrafted:false,cap:limitsWith(asked.base,false,false)},more),opts); return stepsOf(Y)<stepsOf(X)?Y:X; };
  const bare=fewer(full), barest=fewer(bare,{runesForEssences:false}), slim=solverSmallest(bare,opts), last=barest===bare?slim:solverSmallest(barest,opts);
  // The ways to search it, each a craft and options, from the one with everything (nothing lost) to the smallest. lost: what a plan costs more without what is missing.
  const all=solverGraph(full,Object.assign({},opts,{count:true})), marks=opts.maxMarks==null && all.marksPerItem>0, two=marks && all.marksPerItem>1, abyss=opts.abyss==null && all.abyss===true, ways=[];
  const add=(craft,most,has)=>{ const lost=(stepsOf(craft)<stepsOf(bare)?SOLVER_COSTS.essence:0)+(stepsOf(bare)<stepsOf(full) && craft!==full?SOLVER_COSTS.runes:0)+(craft.either?SOLVER_COSTS.either:0)+(marks && most<2 && two?SOLVER_COSTS.second:0)+(marks && !most?SOLVER_COSTS.first:0)+(abyss && !has?SOLVER_COSTS.abyss:0);
    if(!ways.some(w=>w.craft===craft && w.most===most && w.has===has)) ways.push({craft,most,has,lost,less:Object.assign({},marks && most<all.marksPerItem?{maxMarks:most}:{},abyss && !has?{abyss:false}:{})}); };
  const most=marks?all.marksPerItem:0, some=two?1:most, crafts=[...new Set([full,bare])]; for(const n of [...new Set([most,some,0])]) for(const X of crafts) add(X,n,abyss); if(abyss) add(slim,0,true); for(const X of [bare,slim,barest,last]) add(X,0,false); ways.sort((a,b)=>a.lost-b.lost); ways[0].size=all.size;
  // Every plan of a smaller search is one of the larger ones too, so the largest that fits has the cheapest plan. But whether it fits is only known when it is done, and how
  // long it takes when a part of it is. So the smallest is worked out first: its plan is in hand whatever becomes of the others, they begin with it, and its pace says what
  // they will take. Then comes the largest that there is room for, and time. (A small craft is searched with everything at once.)
  const smallest=ways[ways.length-1], sized=w=>w.size||(w.size=solverGraph(w.craft,Object.assign({},opts,w.less,{count:true})).size), searched=[]; let floor=null, failed=null, stopped=false;
  const search=function*(w,least){
    const t0=clock(), size=sized(w), G=yield* solverGraphWork(w.craft,Object.assign({},opts,w.less,{about:Math.round(size.items),smaller:least?null:()=>true},timed?{maxMs:least?Math.max(SOLVER_LAST*opts.maxMs,left().maxMs):Math.max(1,SOLVER_LISTING*left().maxMs)}:{})), t1=clock();
    if(G.limited) return {way:w,G,R:null}; G.pace=(t1-t0)/Math.max(1,size.work);
    const R=yield* solverSolveWork(G,null,Object.assign({},opts,left(),{grace:floor?0:SOLVER_GRACE,more:timed?Math.min(SOLVER_MORE[0]*opts.maxMs,opts.maxMs+SOLVER_MORE[1])-(clock()-began):0},floor && floor.plain.certain?{from:solverCarry(G,floor.plain)}:{}));
    return {way:w,G,R,plain:R,whittling:null,took:clock()-t0,rate:(clock()-t0)/Math.max(1,size.work)}; };
  // Omen of Whittling. It needs a search that follows the levels of the unwanted modifiers, on more items (solverWithOmen). What it can save at most is known before.
  const limit=function*(run){ if(run.bound===undefined) run.bound=run.R.certain && run.G.whittles.length && opts.levels!==false?yield* solverBoundWork(run.G,run.R,Object.assign({now:clock},left())):null; return run.bound; };
  const withOmen=function*(run){ if(run.whittling || !run.G.whittles.length || opts.levels===false) return; yield* limit(run); run.whittling={searched:false,atBest:run.bound&&run.bound.least,tooLarge:true};
    const {R,whittling}=yield* solverOmenWork(run.G,run.R,Object.assign({now:clock,used:run.took,maxStates:opts.maxStates,bound:run.bound},left())); Object.assign(run,{R,whittling}); };
  // (whole: it has everything in it, and nothing was left out on request either.)
  const whole=run=>run.way===ways[0] && !run.way.craft.either && run.G.abyss!==false && (run.G.marksPerItem==null || run.G.marksPerItem>=SOLVER_MAX_MARKS), open=run=>!!run.whittling && !!(run.whittling.tooLarge || run.whittling.linesOf || run.whittling.without || run.whittling.refused);
  try{
    const small=ways.length<2 || sized(ways[0]).items<=SOLVER_AT_ONCE; if(!small){ floor=yield* solverTold(search(smallest,true),{first:true}); if(floor.G.limited) failed=floor; else searched.push(floor); }
    if(!failed){
      const fits=w=>!timed || !floor || sized(w).work*floor.rate<=SOLVER_FITS*left().maxMs, larger=small?ways:ways.slice(0,-1);
      // (With little time the omen can promise more than anything that a larger search has: then it goes first.)
      if(timed && floor && floor.R.converged && floor.R.certain){ const next=larger.find(fits), least=yield* limit(floor); if(least && SOLVER_OMEN*Math.log(floor.R.expected/Math.max(1e-9,least.least))>floor.way.lost-(next?next.lost:floor.way.lost)) yield* withOmen(floor); }
      let late=0, top=floor; for(const w of larger){ const least=small && w===smallest; if(!least && !fits(w)) continue; const run=yield* search(w,least); if(!run.G.limited){ searched.push(top=run); break; } failed=run; if(run.G.limited==="time" && ++late>1) break; }
      if(top) yield* withOmen(top); if(floor && top!==floor && open(top)) yield* withOmen(floor);
    }
  }catch(e){ if(e!==SOLVER_STOP) throw e; stopped=true; }
  if(!searched.length) return Object.assign({ok:false,reason:stopped?"stopped":"search-limited",...(stopped?{}:{detail:failed.G.limited!=="size"?failed.G.limited:timed?"time":"positions",positions:failed.G.positions})},setting);
  // The cheapest plan of them all, and the largest search that was made: that one says what was left out.
  let best=searched.reduce((a,b)=>b.R.certain && (!a.R.certain || b.R.expected<=a.R.expected*(1+1e-9))?b:a), {R}=best; const largest=searched.reduce((a,b)=>b.way.lost<a.way.lost?b:a), {G}=largest, every=searched.find(whole)||null;
  if(!R.certain) return Object.assign({ok:false,reason:"no-certain-plan",positions:R.positions,leftOut:G.leftOut,solution:R},setting);
  // The number of a plan that goes by modifier levels rests on guesses where a note does not say them. So it is held against the rules on
  // full items (solverWeigh). Where the plan surely costs more than it says, the higher number is given out, and all that is still to
  // go on an item and every count of the plan with it. A plan that then costs more than the one without the omen is not used.
  let passing=solverPassing(R), weighed=null, more=1;
  if(R.flat && opts.weigh!==false){
    weighed=solverWeigh(R,{now:clock,steps:passing.visits.reduce((n,x)=>n+x,0),maxMs:opts.maxMs>0?Math.min(SOLVER_WEIGH.maxMs,Math.max(SOLVER_WEIGH.part/2*opts.maxMs,Math.min(SOLVER_WEIGH.part*opts.maxMs,left().maxMs))):0});
    // (Of the number a small error is no matter. Against the plan without the omen it is, where the omen saves no more than that.)
    const sure=weighed && weighed.off>2*weighed.margin?1+weighed.off:1; if(sure>1+SOLVER_WEIGH.small) more=sure;
    const other=searched.filter(run=>run.plain.certain).sort((a,b)=>a.plain.expected-b.plain.expected)[0]; if(sure>1 && other && sure*R.expected>=other.plain.expected){ best=other; R=other.plain; passing=solverPassing(R); weighed=null; more=1; }
  }
  C=best.way.craft;
  const keys=solverPlanKeys(R), sourceOf=k=>k===NEW_BASE||k===SAME_ITEM?"typed":priceSource(keyName(k).name);
  const sources={}; keys.forEach(k=>{ sources[solverToolName(k)]=sourceOf(k); });
  const guessed=Object.keys(sources).filter(n=>sources[n]==="guess"), dated=Object.keys(sources).filter(n=>sources[n]==="builtin");
  // Is there no cheaper plan? least: no plan costs less than this, by the planner's averages (null: not known). A search with everything in it that has a price says so, when it has
  // come to its end (nothing left out for size, and nothing on request: opts.maxMarks, abyss, levels). Without Omen of Whittling it is what that search comes to. With
  // the omen it is what the craft would cost if the omen always took what the plan would like to lose. The search with levels goes by what the planner notes
  // of the levels of the unwanted modifiers, which is not all a player can see. So a plan is only proven the cheapest where it costs no more than that limit.
  const least=!every?null:every.G.whittles.length?every.whittling?every.whittling.atBest:null:every.plain.converged?every.plain.expected:null, provenCheapest=more===1 && least!=null && R.expected<=least*(1+1e-9);
  // (Of a plan from a smaller search: what the omen's search did without, against the largest one that was made.)
  const {way}=largest, runesDropped=stepsOf(way.craft)<stepsOf(full), lacks=best===largest?[]:[best.way.most<way.most?"Forgemarks":"",stepsOf(C)<stepsOf(way.craft)?"runes":"",way.has && !best.way.has?ABYSS_ESSENCE:""].filter(Boolean);
  let whittling=best.whittling||largest.whittling; if(whittling){ const without=best.whittling && best.whittling.searched?[...new Set((best.whittling.without||[]).concat(lacks))]:[]; whittling=Object.assign({},whittling,{atBest:least}); delete whittling.without; if(without.length) whittling.without=without; }
  // What the plan has to say of the omen's search, where it is not all there could be.
  const below=least!=null?`${costDisp(least)} by the planner's averages`:null, omen=!whittling?null
    :whittling.tooLarge?`Omen of Whittling was not worked out for this craft: that takes more items or more time than the search has. It could make the craft cheaper${below?`, but not below ${below}`:""}.`
    :whittling.linesOf||whittling.without?`For the omen the plan ${[whittling.linesOf?`tells ${whittling.lines} of the ${whittling.linesOf} levels of the wanted modifiers apart`:"",whittling.without?`does without ${whittling.without.join(" and ")}`:""].filter(Boolean).join(" and ")}: all of it takes more items or more time than the search has. A cheaper plan may exist${below?`, but none below ${below}`:""}.`
    :whittling.refused?`With Omen of Whittling a cheaper plan than this one may exist${below?`, but none below ${below}`:""}: the search came to none that is sure to end.`
    :whittling.searched && !provenCheapest?`With Omen of Whittling a cheaper plan than this one may exist${below?`, but none below ${below}`:""}: the planner goes by what it notes of the modifier levels, and that is less than you can see on the item.`:null;
  // And of modifiers that can come two ways, where the search was too large to tell them apart.
  const named=ids=>C.targets.filter(t=>!t.des && (ids||[]).includes(t.id)).map(t=>t.name), either=named(way.craft.either), oneWay=named(way.craft.oneWay);
  const simpler=either.concat(oneWay).length?[`${[either.length?`counts ${either[0]} as a crafted modifier, whether an essence gives it or it rolls`:"",oneWay.length?`has ${oneWay.join(" and ")} from rolls only, not from an essence`:""].filter(Boolean).join(", and ")}`].map(x=>`The plan ${x}: anything else takes more items or more time than the search has. A cheaper plan may exist.`):[];
  const steps=solverBranches(R,opts,passing), counts=passing.counts; solverUnlike(R,steps); if(more>1){ for(const x of steps) x.toGo*=more; for(const n in counts) counts[n]*=more; }
  return {ok:true,expected:more*R.expected,positions:Math.max(...searched.map(run=>Math.max(run.G.positions,run.R.positions))),
    // calculated: the plan's own number, by its averages and guesses; expected is higher where the plan turned out to cost more. weighed:
    // how that was found, {off, margin, tries} (solverWeigh; null: the plan does not go by levels, or there was no time for it).
    calculated:R.expected,weighed,
    // length: how many steps a finished craft takes on average.
    length:passing.visits.reduce((n,x)=>n+x,0),
    // converged: the search that the plan is from came to its end by itself. provenCheapest: and there is no cheaper plan. least: what no plan costs less than, null
    // where nobody knows (see above). stopped: somebody has ended the search before it was done.
    converged:R.converged && !stopped,provenCheapest,least,...(stopped?{stopped:true}:{}),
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
    runes:C.runeSteps&&C.runeSteps.length?C.runeSteps.map(r=>AUGMENT_RUNES[r]):null,
    // Quality (catalysts on a ring or amulet), in a craft that asks for a modifier by value: {tag, tool, percent, count, used}; used: the
    // plan can come to an item that needs them. null: no wanted modifier is asked for by value, or no catalyst helps one.
    quality:G.M.quality?{tag:G.M.quality.tag,tool:G.M.quality.tool,percent:G.M.quality.percent,count:G.M.quality.count,used:solverPlanMenu(R).some(a=>a.kind==="quality")}:null,...(runesDropped?{runesDropped:true}:{}),
    // Wanted modifiers that roll and that an essence gives as well, by name, where the search was too large to tell the two ways apart
    // (either) or came without the essence's (oneWay). Absent when there is none.
    ...(either.length?{either}:{}),...(oneWay.length?{oneWay}:{}),
    // Omen of Whittling (null: no price, or no step of this craft). atBest: however the omen is used, no plan costs less than this, by
    // the planner's averages (null: not known, because something was left out for size, there is no plan without the omen, the time
    // ran out, or this very plan comes out lower). refused: true when the search with levels came to no plan that could be used.
    // searched: the search that follows the levels was made; false without tooLarge: the omen could not save one part in a
    // hundred. lines: how many different levels of wanted modifiers it told apart, and linesOf, when that is not all of them, of
    // how many (a cheaper plan may exist then). without: the tools that it did without for want of room or time ("Forgemarks", "runes",
    // "Essence of the Abyss"; absent when it had them all; the search without the omen has them). tooLarge: the omen could have saved something, but there was no room or no time.
    whittling,
    // Tools the solver has no model for: none today.
    notModelled:[],
    // A desecrated modifier that has yet to be added is not part of the search: the plan covers the ordinary
    // modifiers, as the staged plan does. (One that is already on the item and must stay is part of it.)
    // (With a chance for the reveal, C.desChance, the bone is part of the search and the plan is not conditional.)
    conditional:C.desChance==null && !!craftDesToAdd(C),
    // What the plan says about the desecrated modifier: one try, clearing a miss, and whether the bone is in the plan.
    desecration:solverDesecration(C),
    steps,tools:Object.keys(sources),priceSources:sources,
    // For every tool of the plan, how many of it a finished craft has used on average (restarts included); exact,
    // from the plan itself. (solverSimulate counts the same by playing the plan out.)
    expectedCounts:counts,
    oddsBasis:weightsKnown(C.base)?"community":"placeholder",caveats:solverCaveats(C,R,G).concat(more>1?[`The cost given is ${pctText(more-1)} above the plan's own calculation (${costDisp(R.expected)}). The planner does not know every modifier level, and where it has to guess it was too hopeful here: held against the rules on full items, step by step, the plan came out that much dearer.`]:[],omen?[omen]:[],runesDropped?["Socketing a rune was not considered for this craft: with it the craft has more items to work out than the search allows. The plan is the best one without it."]:[],simpler),
    goal:setting.goal,goalNote:setting.goalNote,goalNotes:setting.goalNotes,
    // When the plan gives an item up for a fresh base: from how many of the items it can reach, and what that assumes.
    startOver:solverStartOver(C,R),
    // A plan that spends something whose price is only a guess cannot be ranked against other plans on that number.
    guessedPrices:guessed,reliable:guessed.length===0,solution:R};
}

// ---------- prices: what the plan hangs on ----------
// The cost of keeping to a solved plan when the prices are different (every position keeps its step).
function solverEvaluate(R,priceOf){
  const cost=solverApart(()=>R.menu.map(a=>Object.entries(a.ledger).reduce((sum,[k,q])=>sum+q*priceOf(k),0))); return solverAlong(R,i=>cost[R.choice[i].m]);
}
// The graph without levels of a graph or a solution, and the best plan at some prices from there: with Omen of Whittling where it
// pays at those prices, whether or not it did at others. from: an earlier solution of that graph; graphs: see solverWithOmen.
const solverPlainGraph=G=>{ const base=G.G||G; return base.whole||base; };
function solverBest(G,priceOf,opts){
  const clock=opts.now||Date.now, began=clock(), left=()=>opts.maxMs>0?{maxMs:Math.max(1,opts.maxMs-(clock()-began))}:{};
  const R=solverSolve(G,priceOf,Object.assign({now:clock,from:opts.from},left())); if(!G.whittles || !G.whittles.length || opts.levels===false) return {R,whittling:null,plain:R};
  return Object.assign(solverWithOmen(G,R,Object.assign({now:clock,priceOf,graphs:opts.graphs,used:clock()-began,maxStates:opts.maxStates},left())),{plain:R});
}
// Which prices decide the plan. One tool at a time, its price is moved to half, double, a tenth and ten times and
// the craft is solved again (the positions and chances do not change, only the costs). For each tool the nearest
// move that makes another set of tools the best plan is reported, with what the old plan would then cost and what
// the new best plan costs. A tool that is not listed does not change the plan within a factor of ten.
// (Omen of Whittling is one of them, and is in every one of these plans where it pays, also when the plan itself does without
// it. An entry whose plan could not have it, for want of room or time, says so: whittling, as in a plan.)
// opts.maxMs: the time for all of it, 20 seconds unless given, 0 for no limit. The tools the plan spends most on come first. left, on
// the list that is returned: the tools there was no time for, by name; nothing is said about those.
function solverSensitivity(R,opts){
  opts=Object.assign({maxMs:20000},opts||{}); const clock=opts.now||Date.now, until=opts.maxMs>0?clock()+opts.maxMs:Infinity, G=solverPlainGraph(R), graphs=R.flat?[R]:[];
  // (A search with levels can have done without some tools. At other prices they count all the same.)
  const used=new Set(), steps=[...(R.flat?new Set(R.flat.m.subarray(0,R.flat.steps)):[])].concat(R.flat && !R.G.without?[]:[...new Set(G.acts.flatMap(list=>list.map(a=>a.m)))]); for(const m of new Set(steps)) Object.keys(R.menu[m].ledger).forEach(k=>used.add(k));
  if(opts.levels!==false) (G.whittles||[]).forEach(a=>Object.keys(a.ledger).forEach(k=>used.add(k)));
  const now=solverPlanKeys(R).join("|"), out=[], left=[], known={}; solverApart(()=>used.forEach(k=>{ known[k]=R.C.p(k); }));
  const price=k=>k in known?known[k]:solverApart(()=>R.C.p(k)), counts=solverPassing(R).counts, spent=k=>(counts[solverToolName(k)]||0)*price(k);
  const order=[...used].filter(k=>price(k)>0).sort((a,b)=>spent(b)-spent(a) || (a<b?-1:1)); let from=R.plain||(R.flat?null:R);
  for(const key of order){
    let late=false; const mine=[];
    for(const direction of [[0.5,0.1],[2,10]]) for(const factor of direction){
      if(clock()>=until){ late=true; break; }
      const moved=k=>k===key?price(k)*factor:price(k), S=solverBest(G,moved,Object.assign({},opts,{now:clock,from,graphs,maxMs:opts.maxMs>0?until-clock():0})), tools=solverPlanKeys(S.R); if(!from) from=S.plain;
      if(clock()>=until && !S.R.converged){ late=true; break; }
      if(tools.join("|")===now) continue;
      mine.push({tool:solverToolName(key),key,price:price(key),factor,priceThen:price(key)*factor,
        expectedNow:R.expected,expectedIfPlanKept:solverEvaluate(R,moved),expectedBestThen:S.R.expected,
        toolsThen:tools.map(solverToolName),...(S.whittling?{whittling:S.whittling}:{})});
      break;
    }
    if(late) left.push(solverToolName(key)); else out.push(...mine);
  }
  out.sort((a,b)=>a.key<b.key?-1:a.key>b.key?1:a.factor-b.factor); out.left=left.sort(); return out;
}

// The same craft under several price tables. tables: {name: {tool name: price in Exalted Orbs}}; "a fresh base" names
// the base price; a tool a table does not name keeps the craft's own price. For every table: the best plan, its
// cost, and what that plan would cost at each of the other tables' prices (so "today's plan at yesterday's prices"
// can be read off). The positions and chances are those of G (a graph, or a solution of one), so a tool that was left out of G
// stays out. Omen of Whittling is in a plan where it pays at that table's prices; whittling says what became of it, as in a plan.
// opts.maxMs: the time for each table.
function solverCompare(G,tables,opts){
  opts=opts||{}; const names=Object.keys(tables), own={}, base=solverPlainGraph(G), graphs=G.flat?[G]:[]; solverApart(()=>base.menu.concat(base.whittles||[]).forEach(a=>Object.keys(a.ledger).forEach(k=>{ own[k]=base.C.p(k); })));
  const label=solverToolName;
  const priceOf=table=>k=>{ const v=table[label(k)]; return v!=null?v:own[k]; };
  const solved={}, whittling={}; let from=null;
  for(const n of names){ const S=solverBest(base,priceOf(tables[n]),Object.assign({},opts,{from,graphs})); solved[n]=S.R; whittling[n]=S.whittling; from=S.plain; }
  return names.map(n=>{
    const at={}; for(const m of names) at[m]=m===n?solved[n].expected:solverEvaluate(solved[n],priceOf(tables[m]));
    return {market:n,expected:solved[n].expected,converged:solved[n].converged,tools:solverPlanKeys(solved[n]).map(label),costOfThisPlanAt:at,whittling:whittling[n],solution:solved[n]};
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
  const {done,menu}=G, N=G.through.length, stateAt=i=>G.flat?G.stateAt(i):G.states[i];
  const cost=solverApart(()=>menu.map(a=>Object.entries(a.ledger).reduce((sum,[k,q])=>sum+q*priceOf(k),0)));
  const choice=new Array(N).fill(null), seen=new Uint8Array(N), queue=[G.start], reached=[]; seen[G.start]=1;
  while(queue.length){
    const i=queue.pop(); if(done[i]) continue;
    let a=null; const own=G.flat?G.stepsAt(i):G.acts[i];
    if(G.through[i]) a=own[0]||null;
    else {
      const options=own.map(x=>({step:menu[x.m],text:solverStepText(menu[x.m]),tools:solverTools(menu[x.m]),price:cost[x.m],act:x}));
      const picked=rule(solverPositionData(G.M,stateAt(i)),options,i);
      a=picked && own.indexOf(picked.act)>=0?picked.act:null;
    }
    if(!a) return {ok:false,reason:"no-step",item:solverDescribe(G.M,stateAt(i)),positions:reached.length};
    choice[i]=a; reached.push(i);
    for(let k=0;k<a.to.length;k++){ const j=a.to[k]; if(!seen[j]){ seen[j]=1; queue.push(j); } }
  }
  // Does it finish for certain? Every item it can come to must have a line of results that ends on a finished item.
  const ends=new Uint8Array(N); for(let i=0;i<N;i++) if(done[i]) ends[i]=1;
  for(let grew=true;grew;){ grew=false;
    for(const i of reached){ if(ends[i]) continue; const a=choice[i]; for(let k=0;k<a.to.length;k++) if(ends[a.to[k]]){ ends[i]=1; grew=true; break; } } }
  const stuck=reached.find(i=>!ends[i]);
  if(stuck!=null) return {ok:false,reason:"not-certain",item:solverDescribe(G.M,stateAt(stuck)),positions:reached.length};
  const V=solverExactValues(N,i=>choice[i],cost,0,G.through), tools=new Set();
  for(const i of reached) solverTools(menu[choice[i].m]).forEach(t=>tools.add(t));
  return {ok:true,expected:V[G.start],positions:reached.length,tools:[...tools].sort()};
}

// ---------- the smallest display ----------
// Everything the page needs for one craft, in one call that never throws: the plan, the plan played out, and a
// block of HTML. The search takes as long as it takes (opts.maxMs: a limit all the same; a plan cut short is valid, only not proven cheapest).
// opts: trials and steps for the playing-out (default 300 tries, or as many as take 150,000 steps in all: not by the time, so that everybody sees the same), simMs, a limit of time
// for it all the same, seed; maxStates, guessed as in solvePlan.
function solverForPage(C,opts){ return solverRun(solverForPageWork(C,opts)); }
function* solverForPageWork(C,opts){
  opts=Object.assign({trials:300,steps:150000,simMs:0,seed:12345},opts||{});
  try{
    const plan=yield* solvePlanWork(C,{maxMs:opts.maxMs,maxStates:opts.maxStates,guessed:!!opts.guessed});
    const sim=plan.ok && opts.trials>0?yield* solverSimulateWork(C,plan.solution,opts.trials,opts.seed,{maxMs:opts.simMs,most:opts.steps}):null;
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
