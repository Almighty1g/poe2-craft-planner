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
    needsCrafted:!!t.crafted,needsFractured:!!t.fractured,source:t.source||null,des:false,must:t.mustFracture||(t.must!=null?!!t.must:!!t.isKeeper),flat:t,
    // (mustLock: it has to be fractured on the finished item, the player's choice, mustFracture. On the item and not fractured yet it is a wanted modifier like any other: a step on the way, and
    // the item is not finished. needsFractured is the older notion: one of the starting item that is fractured and stays.)
    mustLock:!!t.mustFracture,
    blood:!!t.blood && !t.isKeeper}));      // (blood: the Bloodforged modifier the craft is after, bloodTarget: only a Bloodvial brings it)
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
  // (w101: a wanted modifier whose weight the planner changed by what the notes of patch 1.0.1 say, the factor; see build_data.py.)
  T.forEach(t=>{ const raw=t.des?null:base.mods.find(m=>!m.des && m.id===t.id && m.type===t.side); t.w101=raw&&raw.w101||null; });
  // The wanted modifiers that a bone may give (boneCandidates): the one that only desecration gives, or every ordinary one that a reveal could offer. cands: of each
  // which wanted modifier it is, its side, the level of the tier that the reveal gives and the lord whose omen the plan uses; at: its place in cands by wanted modifier
  // (-1: none); only: the wanted modifier that only desecration gives, or -1.
  // (The typed chance is taken to be for the reveal as the plan does it: with the lich omen when the modifier belongs
  // to a lord and the item takes that omen. It is the chance that a reveal offers the easiest of them on its side; the plan counts on each one's own share of it, chance in
  // cands (craft-engine.js, boneShare), for the one that the reveal goes for. des.chance stays the typed number: a lower limit goes by that for every one.)
  // (Not one that rolls or comes from an essence as one entry, solverSmallest: such a search does not say how it came.)
  const cands=boneCandidates(C).map(c=>({i:T.findIndex(t=>!!t.des===!!c.des && t.id===c.id && t.side===c.type),side:c.type,level:desWantedLevel(C,c),chance:C.desChance*boneShare(C,c).share,lord:c.des&&c.faction&&desOmenFor(base,c).omen?c.faction:null,alone:lordAlone(C,c) && !C.start.mods.some(m=>m.unrevealed && !m.lord)}))
    .filter(c=>c.i>=0 && !T[c.i].either && T[c.i].strict===T[c.i].tier).slice(0,30);
  // (crowded: on some side they add up to more than the three offers of a reveal can hold. Then the chance of each is cut on an item where that many can come: the reveal in solverOutcomesOf.)
  const des=!cands.length?null:{chance:C.desChance,cands,at:T.map((t,i)=>cands.findIndex(c=>c.i===i)),only:cands.length===1 && T[cands[0].i].des?cands[0].i:-1,lord:cands[0].lord,...(cands.length===1?{i:cands[0].i,side:cands[0].side}:{}),      // (i, side: of the only one, where there is one)
    crowded:sides.some(x=>cands.reduce((sum,c)=>sum+(c.side===x?c.chance:0),0)>REVEAL_OFFERS)};
  // "At least N of the wanted modifiers" (C.atLeast): the finished item needs every must and at least N wanted
  // modifiers in all. Without the setting it needs all of them.
  const need=craftGoal(C).atLeast;
  // The essences that give a target at its tier or better: every grade of them, so that the prices decide which one is
  // used (essU on a Magic item, essR on a Rare one).
  T.forEach(t=>{ t.essU=t.des?[]:essenceRecipes(C,t.flat,"u"); t.essR=t.des?[]:essenceRecipes(C,t.flat,"r"); });
  // A must that cannot be put back once it is gone: a desecrated modifier when the search cannot desecrate, one that
  // had to be crafted and has no essence, one that has to be fractured, one that only the Genesis Tree gives. An item without it cannot be finished.
  T.forEach((t,i)=>{ t.lost=!!(t.must && ((t.des && !(des && des.at[i]>=0)) || ((t.needsCrafted||t.source) && !t.essU.length && !t.essR.length) || t.needsFractured || treeOnly(base,t.flat))); });
  // (locks: some wanted modifier has to be fractured. selfLocks: an essence gives it fractured, so it can still come so on an item that has a fractured modifier.)
  T.forEach(t=>{ t.selfLocks=t.essU.concat(t.essR).some(r=>r.output.fractured); }); const locks=T.some(t=>t.mustLock);
  // Every ordinary modifier of the base is a target, a blocker of one or more targets (same group), or "other".
  const W=L=>Object.fromEntries(sides.map(x=>[x,0]));
  const hit=T.map(()=>({})), hitQ=T.map(()=>({})), low=T.map(()=>({})), junk={}, btypes=[], bindex=new Map(), bw=[];      // (hitQ: the tiers that need the quality)
  // A blocker that is crafted or desecrated can only be on the item the craft starts with; it is a type of its own.
  // A kind of blocker is the modifiers of one group on one side: they cannot be on an item together, so at most one
  // of a kind is there. A wanted modifier with two groups (some desecrated ones: "Dexterity and Intelligence") has
  // two kinds of blocker on a side, and one of each can be on the item at once.
  const groupKey=m=>[...(m.groups||[])].sort().join("+");
  const blockerType=(side,mask,flag,name,group,part)=>{ const k=side+"|"+mask.join(",")+"|"+(flag||"")+"|"+(group||"")+(part==null?"":"|"+part); if(!bindex.has(k)){ bindex.set(k,btypes.length); btypes.push({side,mask,flag:flag||"",key:k,name:name||"",group:group||"",groups:group?group.split("+"):[]}); bw.push({}); } return bindex.get(k); };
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
  const lifts=!opts || opts.lifts!==false, markable=t=>lifts && !t.des && !t.blood && !t.needsCrafted && !t.needsFractured && !t.source && t.strict===t.tier && typeof t.flat.minValue!=="number";
  T.forEach((t,i)=>{ t.nextType=markable(t) && targetUpgradable(C,t.flat)?blockerType(t.side,[i],"n","",groupKey(t)):null; t.lockable=markable(t) && targetLockable(C,t.flat); });
  // Fluxes that are steps of this search (opts.flux: the elements they make): what they turn into each other is followed by name and by tier (solverFluxFamilies).
  const F=opts && opts.flux && opts.flux.length && !(C.either||[]).length?solverFluxFamilies(C,T,opts.flux,blockerType,btypes,groupKey,opts.gives||[]):null;
  // (One of them on the starting item that is to be removed: like any modifier marked for removal it has to go again in
  // whatever tier it comes back, so both kinds have to go.)
  for(const m of C.start.mods){ const i=T.findIndex(t=>!t.des && t.id===m.id && t.side===m.type); if(i>=0 && !m.crafted && !simSatisfies(m,T[i].flat)) for(const k of [T[i].lowType,T[i].nextType].concat(F && F.byId.has(m.id)?F.byId.get(m.id).k:[])) if(k!=null) btypes[k].go=true; }
  if(F) for(const m of C.start.mods){ const f=F.byId.get(m.id); if(f && f.i<0 && !m.des){ f.go=true; for(const k of f.k) if(k!=null) Object.assign(btypes[k],{go:true,name:btypes[k].flux.label}); } }
  const others=[], kindMods=[];                                        // (kindMods: the modifiers of each kind of blocker, with the tiers that count)
  const ofKind=(k,m,keep)=>{ (kindMods[k]=kindMods[k]||[]).push([m,keep]); };
  levels.forEach(L=>{ junk[L]=W(); T.forEach((t,i)=>{ hit[i][L]=0; hitQ[i][L]=0; low[i][L]=0; }); });
  const weightAt=(m,L)=>eligibleTiers(m,L,ilvl).reduce((s,x)=>s+(x.t.weight>0?x.t.weight:0),0);
  for(const m of base.mods){
    if(m.des || m.crafted || m.blood) continue;      // (a Bloodforged modifier never rolls: only its vial brings it)
    const flux=F && F.byId.get(m.id); if(flux && flux.side===m.type){
      flux.cls.forEach((c,n)=>{ const mine=i=>c.tiers.includes(i); levels.forEach(L=>{ const w=eligibleTiers(m,L,ilvl).reduce((sum,x)=>sum+(mine(x.i) && x.t.weight>0?x.t.weight:0),0); c.w[L]=w; if(flux.k[n]==null) (c.status==="q"?hitQ:hit)[flux.i][L]+=w; else { const b=flux.k[n]; bw[b][L]=(bw[b][L]||0)+w; } }); if(flux.k[n]!=null) ofKind(flux.k[n],m,mine); });
      continue; }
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
  // A modifier of the starting item that the planner does not know (unknownMod) and that can go: a kind of its own on its side, with
  // flag "x". It is in no wanted modifier's way (no mask, no group), no roll brings one (weight 0), and it may stay where other
  // modifiers may. Its level is not known, so it is not among the modifiers whose levels the search follows, and Omen of Whittling is
  // not used while one is on the item. (A fractured one stays for good: jf. A crafted or desecrated one is counted with jc and jd.)
  for(const m of C.start.mods) if(m.unknown && !m.unrevealed && !m.fractured && !m.crafted && !m.des) blockerType(m.type,[],"x","","");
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
  const M={C,base,ilvl,levels,T,n,need,locks,hit,hitQ,low,junk,btypes,bw,free,most,cw,taken,sides,blockerType,leftovers,mustGo,named:[...mustGo.values()],hits,
    // (lines, notes: only in a search with levels, solverLines; track: the steps note which unwanted modifier leaves or comes.)
    lines:null,notes:null,track:false,pool:{others,find,roots},kindMods,
    quality:catalysts?quality:null,flux:F,
    des,reserve:pending?pending.type:null,capOf,sockets:C.runeSteps?augmentSockets(base):0,runesFixed:C.runeSteps?solverRuneBits(C.runesFixed):0};
  // The wanted Bloodforged modifier and the vials that can bring it (craft-engine.js, Bloodvials): for each vial its modifiers on
  // this base. hit: one of those asked for. needed: the craft cannot be finished without it.
  // A modifier of the vial cannot come while one of its group is on the item. off: the other wanted modifiers of its group. The kinds
  // of modifier that a position follows (M.btypes) are looked at where the mark is turned. The other modifiers are only counted,
  // so which of them are there is not known: by[side] holds, for each cluster of them that has one of the group, the share of
  // the cluster's weight on that side that is of the group, and the chance that one is there follows from the count as it does for
  // a roll (M.taken). A crafted or desecrated modifier that is only counted, and one that the planner does not know, is taken to be
  // in no modifier's way.
  // stays: as a miss it is in no wanted modifier's way (as solverPosition has it of any fractured modifier), so it can stay where
  // other modifiers may.
  const bt=T.findIndex(t=>t.blood), shares=m=>o=>(o.groups||[]).some(g=>(m.groups||[]).includes(g));
  const byCluster=m=>Object.fromEntries(sides.map(x=>[x,roots.map((r,c)=>{ const all=cw[c][x][0], of=others.reduce((sum,o)=>sum+(o.type===x && find(o)===r && shares(m)(o)?weightAt(o,0):0),0); return [c,all>0?of/all:0]; }).filter(e=>e[1]>0)]));
  M.blood=bt<0 || ilvl<MARK_GRADES.blood.minLvl?null:{i:bt,needed:!!T[bt].must || need>=n,vials:T[bt].flat.blood.map(tool=>({tool,pool:bloodPool(base,tool).map(m=>({id:m.id,name:m.tiers[0].val,groups:m.groups||[],hit:bloodAsked(T[bt].flat,m.id),
    off:T.map((t,j)=>j!==bt && shares(m)(t)?j:-1).filter(j=>j>=0),by:byCluster(m),stays:!T.some(t=>shares(m)(t))}))})).filter(v=>v.pool.some(m=>m.hit))};
  if(M.blood && !M.blood.vials.length) M.blood=null;
  // The starting item may carry blockers of a kind no roll produces (crafted or desecrated): give them their types
  // before solving. They were not asked for, so they have to go.
  for(const m of C.start.mods){ const mask=solverMask(M,m); if(mask && mask.length && (m.crafted||m.des) && !(F && !m.des && F.byId.has(m.id))){ const k=blockerType(m.type,mask,m.crafted?"c":"d","",groupKey(m)); btypes[k].go=true; levels.forEach(L=>{ bw[k][L]=0; }); } }
  // The crafted modifiers that are only counted (jc): the craft makes none, so they are the starting item's, and it is known which they
  // are. They are none of the others that a roll gives. While all of them of a side are on the item they keep out what shares a group
  // with them: clusters of others, and kinds of blocker.
  M.crafts={}; for(const x of sides){ const own=C.start.mods.filter(m=>m.crafted && !m.des && m.type===x && !(F && F.byId.has(m.id)) && !(isAbyssMark(m) && !T.some(t=>t.id===m.id && t.side===m.type)) && !T.some(t=>simSatisfies(m,t.flat)) && !solverMask(M,m)), shares=g=>own.some(m=>(m.groups||[]).some(y=>g.includes(y)));
    M.crafts[x]={n:own.length,clusters:roots.map((r,c)=>others.some(m=>find(m)===r && shares(m.groups||[]))?c:-1).filter(c=>c>=0),kinds:btypes.map((b,k)=>shares(b.groups)?k:-1).filter(k=>k>=0)}; }
  // Which kinds of blocker cannot be on the item together: those that share a group (a kind with itself, always).
  M.clash=btypes.map((b,k)=>btypes.map((x,q)=>q).filter(q=>q===k || btypes[q].groups.some(g=>b.groups.includes(g))));
  M.btypes.forEach((b,k)=>{ if(!kindMods[k]) kindMods[k]=[]; });
  // The crafted modifiers of the starting item that are fractured and that nobody asked for (one that the planner does not know): they stay for good where others may stay, per side.
  M.heldCrafted={prefix:0,suffix:0}; if(leftovers) for(const m of C.start.mods) if(m.fractured && m.crafted && !m.des && !T.some(t=>simSatisfies(m,t.flat)) && !solverMask(M,m) && !M.mustGo.has(m.id)) M.heldCrafted[m.type]++;
  M.freshKey=solverKey(solverFresh(M));
  // The item the craft starts from, for the step that buys another one like it.
  M.startPosition=solverPosition(M,craftStart(C)); M.startKey=solverKey(M.startPosition);
  return M;
}
// ---------- Fluxes ----------
// What a Flux makes hangs on which resistances are on the item and on their tiers. So where one is a step of the search (it has a price, and the craft wants an ordinary
// resistance), the modifiers that Fluxes turn into each other (fluxLines) are not among the others that are only counted. Each is a family here, and its tiers are parted into
// classes: two tiers are in one class where they are the same to the goal in every element that they can be turned into, and where what they become fits the item's level or
// does not. The three elements have the same classes, for they turn into each other tier for tier; chaos resistance has its own (chaosOf: the class that each becomes).
//   byId      the family of a modifier's id: {at, line, e (element), side, raw, i (which wanted modifier it is, or -1), go (it was marked for removal),
//             cls: [{tiers, status, w}], of: the class of each tier, k and ck: the kind of blocker (M.btypes) of each class, plain and crafted; null where it is good enough}
//             status: "" not wanted, g good enough, q good enough with the quality, n the tier an Upgrading Forgemark lifts, l too low
//   slot      by wanted modifier: where in the position field w its class stands (four bits), or -1 where all its good tiers are one class (only)
// The kinds of M.btypes that belong here have flux: {at, c (class), crafted, label}. Of an unwanted one that is fractured and stays the position notes the family (field lk).
function solverFluxFamilies(C,T,els,blockerType,btypes,groupKey,gives){
  const lines=fluxLines(C.base), wanted=raw=>T.findIndex(t=>!t.des && t.id===raw.id && t.side===raw.type); if(!lines.some(l=>FLUX_ELEMENTS.some(e=>wanted(l.mods[e])>=0))) return null;
  const F={els,byId:new Map(),fams:[],lines:[],slot:T.map(()=>-1),only:T.map(()=>0),of:T.map(()=>null),open:[]}, made=C.start.mods.some(m=>m.crafted && !m.des && fluxOf(C.base,m)); let slots=0, crafted=made;
  // An essence that gives one of them (gives: what those give that have a price): then a crafted one can be on the item. It need not be a wanted one: a Flux can make it one.
  if(gives.some(m=>fluxOf(C.base,m)) || T.some(t=>!t.des && fluxOf(C.base,t) && t.essU.concat(t.essR).length)) crafted=true;
  const status=(i,ti)=>{ if(i<0) return ""; const t=T[i]; return t.needsCrafted||t.needsFractured||t.source?"l":ti<=t.strict?"g":ti<=t.tier?"q":t.nextType!=null && ti===t.tier+1?"n":"l"; };
  lines.forEach((line,n)=>{
    const use=FLUX_ELEMENTS.filter(e=>e!=="chaos" || els.includes("chaos")), fams={}; for(const e of use){ const raw=line.mods[e]; fams[e]={at:F.fams.length,line:n,e,raw,side:raw.type,i:wanted(raw),go:false,cls:[],of:[],k:[],ck:[]}; F.fams.push(fams[e]); F.byId.set(raw.id,fams[e]); }
    const part=(list,sign,of)=>{ const at=new Map(); list.forEach(ti=>{ const key=sign(ti); if(!at.has(key)) at.set(key,at.size); of[ti]=at.get(key); }); return at.size; };
    const chaos=fams.chaos, high=(e,ti)=>line.mods[e].tiers[fluxTier(line,ti,e)].ilvl>C.itemLvl, tiers=line.chaosTier.map((_,ti)=>ti), of=[], parts=part(tiers,ti=>use.map(e=>status(fams[e].i,fluxTier(line,ti,e))).join()+"|"+els.map(e=>high(e,ti)?1:0).join(""),of);
    for(const e of use) if(e!=="chaos") Object.assign(fams[e],{of,cls:Array.from({length:parts},(_,c)=>({tiers:tiers.filter(ti=>of[ti]===c),w:{}}))});
    if(chaos){ const m=part(chaos.raw.tiers.map((_,ti)=>ti),ti=>status(chaos.i,ti),chaos.of); chaos.cls=Array.from({length:m},(_,c)=>({tiers:chaos.of.map((x,ti)=>x===c?ti:-1).filter(ti=>ti>=0),w:{}})); }
    // (Which classes can be there as a crafted one: those that an essence gives, or that the starting item has; a Flux keeps the class.)
    const given=new Set(), chaosGiven=new Set(); for(const m of C.start.mods.filter(m=>m.crafted && !m.des).concat(gives,T.filter(t=>!t.des).flatMap(t=>t.essU.concat(t.essR).map(r=>Object.assign({},r.output,{ti:r.ti}))))){ const f=fluxOf(C.base,m); if(!f || f.line!==line) continue; if(f.element!=="chaos") given.add(of[m.ti]); else if(chaos) chaosGiven.add(chaos.of[m.ti]); }
    if(chaos) for(const c of given) chaosGiven.add(chaos.of[line.chaosTier[of.indexOf(c)]]);
    // (above: for each class of the elements the Fluxes whose result has a higher level than the item.)
    F.lines.push({fams,chaosOf:chaos?Array.from({length:parts},(_,c)=>chaos.of[line.chaosTier[of.indexOf(c)]]):null,above:Array.from({length:parts},(_,c)=>els.filter(e=>high(e,of.indexOf(c))))});
    if(tiers.some(ti=>els.some(e=>high(e,ti) && ["fire","cold","lightning"].some(x=>x!==e && line.mods[x].tiers[ti].ilvl<=C.itemLvl)))) F.open.push("level");
    for(const f of Object.values(fams)){
      const good=[], group=groupKey(f.raw), mask=f.i>=0?[f.i]:T.map((t,i)=>f.raw.groups.some(g=>t.groups.includes(g))?i:-1).filter(i=>i>=0); f.mask=mask; let low=false;
      f.cls.forEach((c,x)=>{ c.status=status(f.i,c.tiers[0]); const names=c.tiers.map(ti=>f.raw.tiers[ti].t), label=f.raw.name+(f.cls.length>1?` (${names.length>1?names[0]+" to "+names[names.length-1]:names[0]})`:"");
        const kind=(flag,own)=>{ const k=own!=null?own:blockerType(f.side,mask,flag,"",group,"f"+x); btypes[k].flux={at:f.at,c:x,crafted:flag==="c",label}; return k; };
        if(c.status==="g" || c.status==="q"){ good.push(x); f.k.push(null); f.ck.push(null); return; }
        f.k.push(kind("f",c.status==="n"?T[f.i].nextType:c.status==="l" && !low?T[f.i].lowType:null)); if(c.status==="l") low=true;
        const own=(f.e==="chaos"?chaosGiven:given).has(x); f.ck.push(own?kind("c",null):null); if(own) btypes[f.ck[x]].go=true; });
      if(f.i>=0){ F.of[f.i]=f; F.only[f.i]=good.length?good[0]:0; if(good.length>1) F.slot[f.i]=slots++; f.good=good; }
    }
  });
  // What is open of the Fluxes in this craft (docs/review/remaining-mechanics.md, section 23): the plan takes none of it for granted, and a lower limit has to allow for all of it.
  if(crafted) F.open.push("crafted"); if(lines.length>1) F.open.push("type"); if(C.desChance!=null && (T.some(t=>t.des) || boneCandidates(C).length) || C.start.mods.some(m=>!m.fractured && (m.unknown || els.some(e=>fluxDesecrated(C.base,m,e))))) F.open.push("beside");
  F.open=[...new Set(F.open)]; F.crafted=crafted; return F;
}
// The class of wanted modifier i on an item, and an item with another one there.
const solverFluxClass=(M,s,i)=>M.flux.slot[i]<0?M.flux.only[i]:s.w>>4*M.flux.slot[i]&15, solverFluxSet=(M,u,i,c)=>{ if(M.flux && M.flux.slot[i]>=0) u.w=u.w&~(15<<4*M.flux.slot[i])|c<<4*M.flux.slot[i]; return u; };
// The kind of blocker (M.btypes) that a modifier of an item is by its family: undefined where it is of none, null where the search has no kind for it.
function solverFluxKind(M,m){ const f=M.flux && !m.des && !m.unrevealed && !m.mark?M.flux.byId.get(m.id):null; if(!f || f.side!==m.type) return undefined; const k=(m.crafted?f.ck:f.k)[f.of[m.ti]]; return k==null?null:k; }
// How many of the fractured others on a side are of a family (field lk): none of those that are only counted.
const solverLocked=(M,s,x)=>s.lk?M.flux.fams.reduce((n,f)=>n+(f.side===x && s.lk>>f.at&1),0):0;
// An essence step that gives a resistance which is not good enough as it is, but which a Flux of this search turns into a wanted one that is: {f (its family), k (its kind)}, or null.
function solverFluxGiven(M,a){
  const F=M.flux, f=F && (a.kind==="essence_upgrade"||a.kind==="essence_replace") && !a.abyss?F.byId.get(a.targetId):null; if(!f || f.e==="chaos") return null; const c=f.of[a.output.ti], line=F.lines[f.line], k=f.ck[c]; if(k==null) return null;
  return F.els.some(e=>{ const g=line.fams[e], d=e==="chaos"?line.chaosOf[c]:c; return e!==f.e && g.i>=0 && g.k[d]==null; })?{f,k}:null;
}
// What a Flux to an element finds on an item: {from: [{f, c (class), i or k (which wanted modifier, or which kind), crafted}, ...], held: the type that would come is there already for one of them,
// high: the result of one of them has a higher level than the item, beside: a desecrated modifier that it could take as well, or one that nobody can name}.
function solverFluxFinds(M,s,to){
  const F=M.flux, got={from:[],held:false,high:false,beside:false}, has=f=>f.i>=0 && s.t[f.i] || s.lk>>f.at&1 || f.k.some(k=>k!=null && s.b[k]) || f.ck.some(k=>k!=null && s.b[k]);
  for(const line of F.lines){ const there=has(line.fams[to]); for(const e of ["fire","cold","lightning"]){ const f=line.fams[e], from=[]; if(e===to) continue;
    // (One that has to be crafted counts by no roll, so its tier is not noted: then nothing is settled.)
    if(f.i>=0 && s.t[f.i] && !s.f[f.i] && s.dz!==f.i+1){ if(f.good.length) from.push({f,c:solverFluxClass(M,s,f.i),i:f.i,crafted:!!s.c[f.i]}); else { got.beside=true; f.cls.forEach((c,n)=>{ if(c.tiers[0]<=M.T[f.i].tier) from.push({f,c:n,i:f.i,crafted:!!s.c[f.i]}); }); } } f.cls.forEach((_,c)=>{ if(f.k[c]!=null && s.b[f.k[c]]) from.push({f,c,k:f.k[c],crafted:false}); if(f.ck[c]!=null && s.b[f.ck[c]]) from.push({f,c,k:f.ck[c],crafted:true}); });
    for(const x of from){ x.held=there; x.high=line.above[x.c].includes(to); if(x.held) got.held=true; if(x.high) got.high=true; got.from.push(x); } } }
  got.beside=s.dz>0 && fluxDesecrated(M.C.base,solverAsDesecrated(M.T[s.dz-1]),to) || !s.hd && s.jd.prefix+s.jd.suffix>0 && (!!M.des || M.C.start.mods.some(m=>fluxDesecrated(M.C.base,m,to))) || M.btypes.some((b,k)=>s.b[k] && (b.flag==="x" || b.flag==="d" && M.C.start.mods.some(m=>m.des && fluxDesecrated(M.C.base,m,to))));
  return got;
}
// The item once one of them has been turned (as: how the result counts, true for a crafted one), in the form of a result: [1, item, words, change]. The change says from what to what
// (turn: {f, c, k (null: a wanted or a crafted one, which no note counts), g (family), d (class), to (kind, null: a wanted modifier)}), for the search with levels.
function solverFluxTurn(M,s,x,to,as=x.crafted){
  const F=M.flux, line=F.lines[x.f.line], g=line.fams[to], d=to==="chaos"?line.chaosOf[x.c]:x.c, u=solverClone(s), k=(as?g.ck:g.k)[d], good=g.k[d]==null; if(!good && k==null) return null;
  if(x.i!=null){ u.t[x.i]=0; u.c[x.i]=0; u.nq&=~(1<<x.i); solverFluxSet(M,u,x.i,0); } else u.b[x.k]--;
  const goes=x.i!=null?M.T[x.i].name:M.btypes[x.k].flux.label, dead=x.i!=null && M.T[x.i].lost; if(dead) return [1,SOLVER_DEAD,"loses "+goes];
  if(good){ u.t[g.i]=1; u.c[g.i]=as?1:0; solverFluxSet(M,u,g.i,d); if(g.cls[d].status==="q") u.nq|=1<<g.i; } else u.b[k]++;
  const plain=x.k!=null && !x.crafted, comes=!good && !as, said=good?(g.cls[d].status==="q"?SOLVER_NEEDS_QUALITY:"")+"hits "+M.T[g.i].name:"turns it into "+M.btypes[k].flux.label;
  return [1,u,`changes ${goes}, then ${said}`,M.track?Object.assign({turn:{f:x.f.at,c:x.c,k:plain?x.k:null,g:g.at,d,to:good?null:k}},plain?{o:x.k+2}:{},comes?{i:k+2,key:SOLVER_DRAW_KIND+k*M.levels.length}:{}):null];
}
// What a Flux does to an item: one of the modifiers it can take, each as likely. null: it is no step there, because there is none or because what the game does is not settled.
function solverFluxOutcomes(M,s,to){
  if(s.r==="normal" || s.q || !M.flux) return null; const got=solverFluxFinds(M,s,to); if(!got.from.length || got.held || got.high || got.beside) return null;
  if(got.from.some(x=>x.crafted && solverFluxNeeds(M,x,to))) return null;
  const out=got.from.map(x=>solverFluxTurn(M,s,x,to)); return out.some(o=>!o)?null:out.map(([,u,why,chg])=>[1/out.length,u,why,chg]);
}
// (A wanted modifier that has to be a crafted one: whether a converted one still is, nobody knows, so nothing is counted on.)
const solverFluxNeeds=(M,x,to)=>{ const i=M.flux.lines[x.f.line].fams[to].i; return i>=0 && (M.T[i].needsCrafted || !!M.T[i].source); };
// For a lower limit: what a Flux could do on this item besides, in every reading of what is not settled. A list of results as solverOutcomes has them; the player may take any.
//   crafted   the result of a crafted modifier is an ordinary one
//   type, beside  the Flux takes any one of those it can change (which is never worse than one drawn among some of them)
//   beside    a desecrated resistance of the starting item, or the wanted one, becomes the resistance that is wanted. (One that a reveal gave and nobody asked for has no name here: the planner
//             takes it to be in no other modifier's way, and so to be no resistance either. That is one of its averages, and no reading.)
function solverFluxReadings(M,s,to){
  const F=M.flux; if(!F || !F.open.length || s===SOLVER_DEAD || s.pend || s.r==="normal" || s.q || solverMarked(s)) return []; const got=solverFluxFinds(M,s,to), out=[], one=o=>{ if(o && o[1]!==SOLVER_DEAD) out.push([o]); };
  const known=to=>M.C.start.mods.some(m=>fluxDesecrated(M.C.base,m,to)), free=got.from.filter(x=>!x.held); if(!got.held && !got.high && !got.beside && !got.from.some(x=>x.crafted && solverFluxNeeds(M,x,to))){ if(!got.from.some(x=>x.crafted)) return []; const all=got.from.map(x=>solverFluxTurn(M,s,x,to,false)); if(all.every(Boolean)) out.push(all.map(([,u,why,chg])=>[1/all.length,u,why,chg])); return out; }
  for(const x of free) for(const as of x.crafted?[true,false]:[false]) one(solverFluxTurn(M,s,x,to,as));
  // (A must-be-crafted modifier that would come out right.)
  for(const x of free) if(x.crafted && solverFluxNeeds(M,x,to)){ const g=F.lines[x.f.line].fams[to], u=solverClone(s), t=M.T[g.i], ti=to==="chaos"?fluxLines(M.C.base)[x.f.line].chaosTier[x.f.cls[x.c].tiers[0]]:x.f.cls[x.c].tiers[0]; if(ti>t.tier) continue; if(x.i!=null){ if(M.T[x.i].lost) continue; u.t[x.i]=0; u.c[x.i]=0; u.nq&=~(1<<x.i); solverFluxSet(M,u,x.i,0); } else u.b[x.k]--; u.t[g.i]=1; u.c[g.i]=1; one([1,u,"",null]); }
  if(got.beside) for(const line of F.lines){ const g=line.fams[to]; if(g.i<0 || s.t[g.i] || solverBlocked(M,s,g.i) || !g.good.length) continue; const put=u=>{ u.t[g.i]=1; solverFluxSet(M,u,g.i,g.good[0]); one([1,u,"",null]); };
    if(known(to)) for(const x of M.sides) if(!s.hd && s.jd[x]){ const u=solverClone(s); u.jd[x]--; put(u); } M.btypes.forEach((b,k)=>{ if(b.flag==="d" && s.b[k] && known(to)){ const u=solverClone(s); u.b[k]--; if(!solverBlocked(M,u,g.i)) put(u); } }); M.T.forEach((t,i)=>{ if(s.dz===i+1 && !t.lost && fluxDesecrated(M.C.base,solverAsDesecrated(t),to)){ const u=solverClone(s); solverTakeOff(M,u,i); put(u); { const v=solverClone(u); v.t[g.i]=1; solverFluxSet(M,v,g.i,g.good[0]); v.dz=g.i+1; one([1,v,"",null]); } } }); }
  if(got.beside && M.des && M.des.only>=0 && !s.hd && known(to) && !s.t[M.des.only]) for(const x of M.sides) if(s.jd[x]){ const u=solverClone(s); u.jd[x]--; u.t[M.des.only]=1; u.dz=M.des.only+1; one([1,u,"",null]); }
  return out;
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
// above: for the lower limit (solverLimitGraphWork) a line just above the highest level that each wanted modifier can have as well.
function solverLines(M,most,rolls,above){
  const {C,T,ilvl,levels,taken}=M, {others,find,roots}=M.pool, start=craftStart(C).mods, nL=levels.length, K=M.most+1;
  const lineOf=t=>t.des?desWantedLevel(C,t.flat):modLevel(C,{id:t.id,ti:t.tier});
  // One that an essence gives can have another level than the tier that rolls with the same numbers (modLevel). Where that is so, and the
  // craft has it from the essence, a crafted one has a line of its own: the lowest level of those that are good enough.
  const madeOf=t=>{ const raw=t.made?M.base.mods.find(m=>m.id===t.id && !m.des):null, own=(raw&&raw.ess||[]).filter(e=>Number.isInteger(e.ti) && e.ti<=t.tier); return own.some(e=>e.lvl!==raw.tiers[e.ti].ilvl)?Math.min(...own.map(e=>tierLevel(raw,e.ti,true))):lineOf(t); };
  // A wanted modifier that is fractured on the starting item has no line: the omen passes over it. (Should a fresh base have to
  // get it unfractured, it is held to a line that is too low, or to none, and then the omen is not used beside it.)
  const held=t=>start.some(m=>m.fractured && simSatisfies(m,t.flat));
  const between=(a,b)=>M.base.mods.reduce((n,m)=>m.des||m.crafted?n:n+eligibleTiers(m,0,ilvl).reduce((q,{t})=>t.ilvl>=a && t.ilvl<b?q+t.weight:q,0),0);
  const lines=[...new Set(T.filter(t=>!held(t) && !t.blood).flatMap(t=>[lineOf(t),madeOf(t)]))].sort((a,b)=>a-b), all=lines.length;
  // More lines than asked for: of two neighbours with the least weight between them the higher one goes, and its modifiers are
  // held to the lower one. The omen is then used too rarely, never wrongly, and the plan says that it was cut down.
  while(lines.length>(most||SOLVER_LINES)){ let at=1; for(let k=2;k<lines.length;k++) if(between(lines[k-1],lines[k])<between(lines[at-1],lines[at])) at=k; lines.splice(at,1); }
  // Where the modifiers of the base have only a few different levels (a low item level), each of these is a line as well. The notes then
  // know every level as it is.
  const steps=[...new Set(M.base.mods.filter(m=>!m.des && !m.crafted).flatMap(m=>eligibleTiers(m,0,ilvl).filter(({t})=>t.weight>0).map(({t})=>t.ilvl)))];
  if(lines.length===all && steps.length<=SOLVER_FEW_LEVELS){ for(const l of steps) if(!lines.includes(l)) lines.push(l); lines.sort((a,b)=>a-b); }
  const over=above?T.map((t,i)=>held(t) || t.blood?null:Math.max(solverLimitLevels(M,i,false)[1],t.made?solverLimitLevels(M,i,true)[1]:0)+1).map(l=>l<=100?l:null):null; if(over){ for(const l of over) if(l!=null && !lines.includes(l)) lines.push(l); lines.sort((a,b)=>a-b); }
  const L=Object.assign({},M,{lines,allLines:all,wanted:Math.min(all,most||SOLVER_LINES),T:T.map((t,k)=>{ const level=lineOf(t), madeLevel=madeOf(t), at=x=>lines.filter(l=>l<=x).length; return Object.assign({},t,{level,line:at(level),madeLevel,madeLine:at(madeLevel),above:over && over[k]!=null?at(over[k]):0}); })});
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
  const kindOf=m=>{ const own=solverFluxKind(M,m); if(own!==undefined) return own==null?-1:own; const mask=solverMask(M,m), named=M.mustGo.get(m.id); return named!=null?named:mask?solverBlockerKind(M,m,mask):-1; };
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
  // What a Flux makes of a level (the change turn of solverFluxTurn): for the tiers of the class that it is from, [level before, level after, weight]; same: in no
  // case does the class of levels change.
  const turned=new Map(), turns=t=>{ const key=[t.f,t.c,t.g].join(); let v=turned.get(key); if(v) return v; const f=M.flux.fams[t.f], g=M.flux.fams[t.g], line=fluxLines(M.base)[f.line], pairs=f.cls[t.c].tiers.map(ti=>[f.raw.tiers[ti].ilvl,g.raw.tiers[fluxTier(line,ti,g.e)].ilvl,Math.max(1e-9,f.raw.tiers[ti].weight||0)]);
    turned.set(key,v={pairs,same:pairs.every(([a,b])=>classOf(a)===classOf(b)),of:c=>{ const by=new Map(); for(const [a,b,w] of pairs) if(c==null || classOf(a)===c) by.set(classOf(b),(by.get(classOf(b))||0)+w); if(!by.size) for(const [,b,w] of pairs) by.set(classOf(b),(by.get(classOf(b))||0)+w); const all=[...by.values()].reduce((x,y)=>x+y,0); return [...by].map(([k,w])=>[k,w/all]); }}); return v; };
  L.lv={top,classOf,draw,prior,given,comesFor,turns}; L.notes=solverNotes(L);
  return L;
}
// The notes and what a step makes of them. A list is the kinds of the unwanted modifiers on an item, sorted (solverKinds);
// sorts are the different ones among them, many how many there are of each. cut is the item's cut of the classes (solverCut):
// its parts lie between the levels of the wanted modifiers on it that can be removed. A note is a number: one: the class; two:
// first + B second; three and more: a number of the list's own for (how many of each sort in each part, lowest class, sorts in it).
// The functions return [[note, chance], ...], and work from all the ways the modifiers can lie, each with the chance that the
// weights of their kinds give it.
function solverNotes(M){
  const {top,classOf,draw,prior,given,comesFor,turns}=M.lv, B=top+1, lists=[], byKey=new Map(), drawId=new Map(), picks=new Map(), cuts=[], cutAt=new Map();
  // The cut of the classes 1 to top behind each of the lines ends (class numbers, lowest first): part b holds the classes lo[b] + 1 to hi[b].
  const cutOf=ends=>{ const key=ends.join(); let q=cutAt.get(key); if(!q){ const hi=[...ends,top], lo=[0,...ends], of=[]; for(let c=1;c<=top;c++) of[c]=hi.findIndex(h=>c<=h); q={id:cuts.length,parts:hi.length,lo,hi,of,limit:hi[0]}; cuts.push(q); cutAt.set(key,q); } return q; };
  const listOf=kinds=>{ const key=kinds.join(); let s=byKey.get(key); if(!s){ const sorts=[...new Set(kinds)]; s={id:lists.length,kinds,n:kinds.length,side:kinds.map(g=>g<2?g:M.btypes[g-2].side==="prefix"?0:1),sorts,many:sorts.map(g=>kinds.filter(k=>k===g).length),gone:sorts.flatMap(g=>g>1&&M.hits[g-2]||[]),less:[],plus:[],code:new Map(),notes:[],memo:[new Map(),new Map(),new Map(),new Map(),new Map(),new Map(),new Map(),new Map()]}; lists.push(s); byKey.set(key,s); } return s; };
  const without=(s,g)=>s.less[g]||(s.less[g]=(()=>{ const k=s.kinds.slice(); k.splice(k.indexOf(g),1); return listOf(k); })());
  const withOne=(s,g)=>s.plus[g]||(s.plus[g]=listOf(s.kinds.concat([g]).sort((a,b)=>a-b)));
  // (memo: 0 move, 1 drop, 2 add, 3 lowest, 4 the ways, 5 what they say of the others, 6 fresh, 7 ways)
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
  // For a lower limit (solverLimitGraphWork): the ways one of kind g can go, by how the levels can lie behind the note. Each way is [[chance, [notes that can be left]], ...]:
  // which one of them goes is drawn, or, where the player picks it (best), any of them is a way of its own.
  const ways=(s,note,g,best)=>{
    const key=note+N*(g*2+(best?1:0)); let out=s.memo[7].get(key); if(out) return out;
    if(s.n===1) out=[[[1,[0]]]]; else if(s.n===2){ const c=pairOf(note); out=s.kinds[0]!==s.kinds[1]?[[[1,[c[s.kinds[0]===g?1:0]]]]]:best?c.map(n=>[[1,[n]]]):[[[0.5,[c[0]]],[0.5,[c[1]]]]]; }
    else { const by=new Map(); goes(s,note,s.sorts.indexOf(g),false,(w,p,left)=>{ const l=new Set(); left((n,v)=>{ if(v>0) l.add(n); }); if(!by.has(w)) by.set(w,[]); by.get(w).push([p,[...l].sort((a,b)=>a-b)]); }); out=[...by.values()]; if(best) out=out.flat().map(([,l])=>[[1,l]]); const own=new Map(out.map(w=>[JSON.stringify(w),w])); out=[...own.values()]; }
    s.memo[7].set(key,out); return out;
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
    const d=draw(key); if(key>=SOLVER_DRAW_LOW || !s.n || M.even) return {cls:d.cls,room:1}; const at=note+N*key; let v=s.memo[6].get(at); if(v) return v;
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
  // What a Flux makes of a note (c: the change with its turn): an unwanted modifier becomes another unwanted one, or a wanted one does. s, q: the list and the cut of the item before,
  // q2 the cut after it. Where no level changes its class it is the same note with another name on one modifier. Else the class of the one that is turned is drawn by what the note says
  // of it, and that of the new one follows from it. [[note, chance], ...]: every note that can follow is there, so a lower limit can take them for a choice.
  const turn=(s,note,c,q,q2)=>{
    const t=c.turn, way=turns(t), out=new Map(), put=(n,p)=>{ if(p>0) out.set(n,(out.get(n)||0)+p); };
    if(t.k==null){ for(const [n,p] of move(s,note,q,q2)) for(const [k,w] of way.of(null)) put(joined(s,n,c.i,q2)(k),p*w); return [...out]; }
    const g=t.k+2, h=c.i, rest=without(s,g), to=withOne(rest,h);
    if(way.same){
      if(s.n===1) return [[note,1]]; if(s.n===2){ const at=pairOf(note), other=at[s.kinds[0]===g?1:0], own=at[s.kinds[0]===g?0:1]; return [[to.kinds[0]===h?two(own,other):two(other,own),1]]; }
      const {q:cut,at,c:low,mask}=s.notes[note], from=x=>s.sorts.indexOf(x===h?g:x); let bits=0; to.sorts.forEach((x,y)=>{ if(mask>>from(x)&1) bits|=1<<y; }); return [[some(to,cut,to.sorts.map(x=>at[from(x)].slice()),low,bits),1]];
    }
    const then=(n,k,p)=>{ for(const [d,w] of way.of(k)) put(joined(rest,n,h,q)(d),p*w); };
    if(s.n===1){ then(0,note,1); return [...out]; } if(s.n===2){ const at=pairOf(note), i=s.kinds[0]===g?0:1; then(at[1-i],at[i],1); return [...out]; }
    // (There is one of the kind: it is in the lowest class, above it in the same part, or in another part.)
    const {q:cut,at,c:low}=s.notes[note], x=s.sorts.indexOf(g), b=cut.of[low]; for(const w of waysOf(s,note)){ const at2=k=>lessAt(at,x,k), leave=(at3,e,r2,k,p)=>leaves((n,v)=>then(n,k,v),s,x,cut,at3,e,r2,low,p,-1);
      if(w.e[x]) leave(at2(b),lessOne(w.e,x),w.r,low,w.p); else if(w.r[x]) for(const [k,p] of classes(g,low,cut.hi[b])) leave(at2(b),w.e,lessOne(w.r,x),k,w.p*p);
      else for(let k2=0;k2<cut.parts;k2++) if(k2!==b && at[x][k2]) for(const [k,p] of classes(g,cut.lo[k2],cut.hi[k2])) leave(at2(k2),w.e,w.r,k,w.p*p); }
    return [...out];
  };
  // What the omen takes, when it is an unwanted modifier for certain: [[chance, kind, note of the rest], ...], or null. (any: which of the unwanted ones is the lowest, whatever is wanted.)
  const lowest=(s,note,q,any)=>{
    if(!s.n) return null; const memo=s.memo[3], key=note+N*(2*q.id+(any?1:0)); if(memo.has(key)) return memo.get(key);
    let out=null; const m=new Map(), put=(g,rest,p)=>{ if(p>0){ const k=rest+N*g; m.set(k,(m.get(k)||0)+p); } }, L=any?top:q.limit;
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
  // (What has been worked out once is remembered, and that is much on a large graph. When all steps are there it can go; what is asked for later is worked out again.)
  const forget=()=>{ for(const s of lists) s.memo.forEach(m=>m.clear()); picks.clear(); };
  // The notes as the solver core has numbered them, in the place of those that are here: those of list s are from[s.id] to from[s.id+1]; of note k rows[3k] is the cut, rows[3k+1] the lowest class and (from bit 8 on) the sorts in it, and
  // at rows[3k+2] of parts stands how many of each sort are in each part. A list gets its own when somebody looks at it: hardly any is ever looked at.
  const numbered=(from,rows,parts)=>{ for(const s of lists){ const a=from[s.id], z=from[s.id+1]; if(!(z>a)) continue; const fill=()=>{ const list=[], code=new Map(); for(let k=a;k<z;k++){ const q=cuts[rows[3*k]], c=rows[3*k+1]&255, mask=rows[3*k+1]>>>8, x=rows[3*k+2], at=s.sorts.map((_,y)=>Array.from(parts.subarray(x+y*q.parts,x+(y+1)*q.parts))); code.set(q.id+"|"+at.join(";")+"|"+c+"|"+mask,list.length); list.push({q,at,c,mask}); }
    for(const [name,value] of [["notes",list],["code",code]]) Object.defineProperty(s,name,{value,writable:true,configurable:true,enumerable:true}); }; for(const name of ["notes","code"]) Object.defineProperty(s,name,{get:()=>{ fill(); return s[name]; },configurable:true,enumerable:true}); } };
  return {turn,ways,forget,numbered,cuts,cutOf,listOf,without,withOne,move,drop,dropped,fresh,add,coming,lowest,read,noteOf,pick,least,lists,pairOf};
}
// The kinds of the unwanted modifiers of an item, sorted: 0 and 1 for the others of a side, 2 + k for kind k. (Plain ones only:
// crafted, desecrated and fractured modifiers are not counted.)
const SOLVER_NO_LEVEL=["c","d","x"];      // kinds of M.btypes whose level the search does not follow: crafted, desecrated, not known
function solverKinds(M,s){
  const list=[]; for(let n=0;n<s.j.prefix;n++) list.push(0); for(let n=0;n<s.j.suffix;n++) list.push(1);
  for(let k=0;k<s.b.length;k++) if(s.b[k] && !SOLVER_NO_LEVEL.includes(M.btypes[k].flag)) for(let n=0;n<s.b[k];n++) list.push(k+2);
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
  { const k=solverFluxKind(M,m); if(k!==undefined) return k==null?-1:k; }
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
//  (a modifier that the planner does not know is one of these by what the item's text says of it, or, plain, a kind of b with flag "x"),
//  u: while an Unrevealed Desecrated modifier is on the item that can still become a wanted one: which of them, one bit for each of M.des.cands (they are all of its side),
//  dz: which wanted modifier is on the item as a desecrated one, its number plus one (0: none). An item holds one desecrated modifier,
//  hd: 1 while there is one that cannot (on the other side, or of another lord): it is the one that jd counts,
//  am: the side of the Mark of the Abyssal Lord on the item ("" when there is none); it is a crafted modifier,
//  note: what is known of the levels of its unwanted modifiers (only in a search with levels, see solverNotes),
//  rn: the runes in the item's sockets, one bit each (only in a craft whose runes are steps; 0 otherwise),
//  mk: {prefix, suffix} the Forgemarks on each side, by grade [plain, Greater, Perfect],
//  bm: the Bloodmark on the item, always in place of a suffix: 0 for none, else the place of its vial in M.blood.vials plus one,
//  up: the wanted modifiers with an Upgrading Forgemark on them (on the tier just below the wanted one, or on one that
//  is good enough), one bit each (0: none). The Reforge gives the wanted modifier, fractured, in both cases,
//  nq: the wanted modifiers that are on the item at a tier which only has the value asked for with the quality of the
//  craft's catalysts, one bit each (0: none), q: 1 once those catalysts have been used (the last step of a craft),
//  w: where Fluxes are steps, the class of tiers of each wanted resistance (solverFluxFamilies; 0 for one that is fractured), lk: which
//  families of unwanted resistances have a fractured modifier on the item that stays for good, one bit each (it counts in jf as well),
//  fc: how many of the fractured others that stay (jf) are crafted as well: each holds a crafted modifier's place for good, so an essence has that much less room (0 to 2)}
const SOLVER_DEAD="dead";
function solverFresh(M){ return {r:"normal",pend:0,os:"any",ol:0,u:0,hd:0,am:"",rn:0,t:M.T.map(()=>0),f:M.T.map(()=>0),c:M.T.map(()=>0),b:M.btypes.map(()=>0),
  j:{prefix:0,suffix:0},jc:{prefix:0,suffix:0},jd:{prefix:0,suffix:0},jf:{prefix:0,suffix:0},mk:{prefix:[0,0,0],suffix:[0,0,0]},up:0,bm:0,nq:0,q:0,w:0,lk:0,dz:0,fc:0}; }
function solverClone(s){ return {r:s.r,pend:s.pend,os:s.os,ol:s.ol,u:s.u,hd:s.hd,am:s.am,rn:s.rn,t:s.t.slice(),f:s.f.slice(),c:s.c.slice(),b:s.b.slice(),j:{...s.j},jc:{...s.jc},jd:{...s.jd},jf:{...s.jf},
  mk:{prefix:s.mk.prefix.slice(),suffix:s.mk.suffix.slice()},up:s.up,bm:s.bm||0,nq:s.nq,q:s.q,w:s.w||0,lk:s.lk||0,dz:s.dz||0,fc:s.fc||0}; }
const SOLVER_GRADES=["plain","greater","perfect"];
// How many Forgemarks a plan places on one item: as many as is cheapest. The game sets no limit on Forgemarks (glossary: "There is
// no limit to the number of Forgemarks an item can have"), and neither do the rule functions, the checker or the search. An item
// holds no more marks than it holds modifiers (solverSlots), so that many is no limit. The Bloodmark is not one of them: an item
// takes one (the game's own limit), beside any number of Forgemarks.
// Each further mark multiplies the items that the search has to work out. Where a craft with every mark has no room, the search
// is made again with two per item, then one, then none (solverPlanWork), and a caller can ask for fewer (opts.maxMarks). Such a
// limit can keep a cheaper plan out. Measured on four rings where other modifiers may stay, with two per item and with every mark
// allowed: 686 against 559 ex and 1,946 against 1,305 ex (each with a Bloodvial, the Greater Forgemark's currency at 0.1 ex), 512
// against 364 ex (no vial, the currencies at 3 and 4 ex), 2,796 against 2,723 ex (no vial, the currencies at 30 and 120 ex). So a
// plan under such a limit says which one it was and is never called the cheapest (marksLimited, solverPlanWork).
const SOLVER_FEWER_MARKS=[2,1,0];
const solverSlots=C=>{ const holds=craftLimits(limitsWith(C.base,canSocketAugment(C.base),false,C.kind),"rare"); return holds.prefix+holds.suffix; };
const solverMarks=(s,side)=>s.mk[side][0]+s.mk[side][1]+s.mk[side][2];
const solverMarked=s=>s.up>0 || s.bm>0 || solverMarks(s,"prefix")+solverMarks(s,"suffix")>0;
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
  return s.k=k+"|"+s.j.prefix+s.j.suffix+s.jc.prefix+s.jc.suffix+s.jd.prefix+s.jd.suffix+s.jf.prefix+s.jf.suffix+(s.u?"u"+(s.u>1?s.u:""):s.hd?"h":"")+(s.dz?"z"+s.dz:"")+(s.am?"a"+s.am[0]:"")+(s.rn?"r"+s.rn:"")+(solverMarked(s)?"m"+s.mk.prefix.join("")+s.mk.suffix.join("")+(s.up?"^"+s.up:"")+(s.bm?"B"+s.bm:""):"")+(s.nq?"n"+s.nq:"")+(s.w?"w"+s.w:"")+(s.lk?"l"+s.lk:"")+(s.fc?"x"+s.fc:"")+(s.q?"Q":"")+(s.note?"~"+s.note:"");
}
// The position of a real item. A modifier that satisfies a target counts as that target; one of a target's group as
// its blocker; anything else as "other". A fractured or crafted flag that the goal cannot live with makes it dead.
// It is called dead as well when it has a modifier that the plan does not know: one in a wanted one's place of a kind that it never comes to, or
// an Upgrading Forgemark on one that it has no use for. With a list (odd) such modifiers are put on that instead, and the answer is for
// the item without them: then dead is only an item that is lost.
function solverPosition(M,st,odd){
  const s=solverFresh(M); s.r=st.rarity; s.pend=st.pending||0; s.rn=solverRuneBits(st.runes); s.q=M.quality&&st.quality&&st.quality.tag===M.quality.tag&&st.quality.pct>=M.quality.percent?1:0;      // (the quality that the craft's catalysts bring, no other)
  if(s.pend && st.owed){ s.os=st.owed.side; s.ol=st.owed.minLvl; }
  const found=M.lines?[]:null, held={prefix:0,suffix:0};             // (found: the plain unwanted modifiers, with their levels. held: the fractured crafted ones that stay, so far)
  for(const m of st.mods){
    // An Unrevealed Desecrated modifier that can still become the wanted one (its side, the lord a lich omen named,
    // the minimum level of an Ancient bone); any other is a desecrated modifier that was not asked for.
    if(m.keeps){ const i=M.T.findIndex(t=>(t.nextType!=null || t.lockable) && t.id===m.keeps.id && t.side===m.type && m.keeps.ti-1<=t.tier); if(i>=0) s.up|=1<<i; else if(odd) odd.push(m); else return SOLVER_DEAD; continue; }
    // (A Bloodmark of a vial that this craft has no use for: no plan from here.)
    if(m.mark===BLOOD){ const v=M.blood?M.blood.vials.findIndex(x=>x.tool===m.vial):-1; if(v>=0 && !s.bm && m.type==="suffix") s.bm=v+1; else if(odd) odd.push(m); else return SOLVER_DEAD; continue; }
    if(m.mark){ s.mk[m.type][SOLVER_GRADES.indexOf(m.mark)]++; continue; }
    if(isAbyssMark(m) && !M.T.some(t=>t.id===m.id && t.side===m.type)){ if(m.fractured) return SOLVER_DEAD; s.am=m.type; continue; }
    if(m.unrevealed){ const can=solverHiddenCan(M,m.type,m.lord||null,m.minLvl||0,true); if(can) s.u=can; else { s.jd[m.type]++; s.hd=1; } continue; }
    const i=M.T.findIndex((t,k)=>!s.t[k] && simSatisfies(m,t.flat));
    if(i>=0){ s.t[i]=1; if(m.des) s.dz=i+1; s.f[i]=m.fractured?1:0; s.c[i]=m.crafted||M.T[i].either?1:0; if(m.ti>M.T[i].strict) s.nq|=1<<i; if(M.flux && M.flux.of[i] && !m.fractured) solverFluxSet(M,s,i,M.flux.of[i].of[m.ti]); continue; }
    // One of those that Fluxes turn into each other.
    { const k=solverFluxKind(M,m); if(k!==undefined){ const f=M.flux.byId.get(m.id);
      if(m.fractured){ if(M.leftovers && f.i<0 && !f.mask.length && !f.go && !m.crafted){ s.jf[m.type]++; s.lk|=1<<f.at; continue; } return SOLVER_DEAD; }
      if(k==null){ if(!odd) return SOLVER_DEAD; odd.push(m); continue; } s.b[k]++; if(found && !m.crafted) found.push([k+2,modLevel(M.C,m)]); continue; } }
    const mask=solverMask(M,m);
    if(m.fractured){
      // An unwanted modifier that can never be removed ends the craft, unless other modifiers may stay and this is
      // one of them (not marked for removal, not in a wanted modifier's way): it then stays for good and keeps its slot.
      // (A crafted one as well, where the starting item has it so: it keeps the place of a crafted modifier too, fc. Before, such an item was called one that cannot be finished, though
      // nothing of the goal was in its way: a ring with a fractured crafted suffix that the planner does not know got no plan. As many of them per side as the starting item has, M.heldCrafted:
      // a crafted modifier that was not asked for and can go has to go, so one that the craft itself locks with a Fracturing Orb still ends it.)
      if(M.leftovers && !mask && !m.des && !M.mustGo.has(m.id) && (!m.crafted || ++held[m.type]<=M.heldCrafted[m.type])){ s.jf[m.type]++; if(m.crafted) s.fc++; continue; }
      return SOLVER_DEAD;
    }
    // One that the planner does not know and that can go: its own kind (a craft that did not start with one has no step for such an item).
    if(m.unknown && !m.crafted && !m.des){ const k=M.btypes.findIndex(b=>b.flag==="x" && b.side===m.type); if(k<0) return SOLVER_DEAD; s.b[k]++; continue; }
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
  if(solverBloodless(M,s) || solverLockless(M,s)) return SOLVER_DEAD;
  if(found && found.length) s.note=M.notes.read(found,solverCut(M,s)).note;
  return s;
}
// A craft that cannot do without its Bloodforged modifier (M.blood.needed): an item with a fractured modifier takes no mark, so one
// that has neither that modifier nor its Bloodmark cannot be finished.
function solverBloodless(M,s){ return !!M.blood && M.blood.needed && !s.t[M.blood.i] && !s.bm && (s.jf.prefix+s.jf.suffix>0 || s.f.some(x=>x)); }
// A craft with a wanted modifier that has to be fractured (M.locks): an item with a fractured modifier takes no Fracturing Orb and no mark. So one that has another fractured modifier, and
// not that one, cannot be finished. (Not where an essence gives it fractured. And while a Reforge is under way a mark that is still on the item may give it: an Upgrading one that is on it,
// or one on its side, which can draw it as long as it is not on the item. With no such mark left the item is lost in the middle of the Reforge already: an item between two marks of one
// Reforge is in nobody's hand, and it takes no new mark.)
const solverLockOpen=(M,s,i)=>!!(s.up>>i&1) || (!s.t[i] && solverMarks(s,M.T[i].side)>0);
// (The wanted modifiers of such an item that can no longer be fractured: none where it is not lost.)
function solverLockedOut(M,s){ return !M.locks || !(s.jf.prefix+s.jf.suffix>0 || s.f.some(x=>x))?[]:M.T.filter((t,i)=>t.mustLock && !s.f[i] && !t.selfLocks && !solverLockOpen(M,s,i)); }
function solverLockless(M,s){ return solverLockedOut(M,s).length>0; }
// Which of the wanted modifiers that a bone may give an Unrevealed Desecrated modifier can become: on its side, of the lord that a lich omen named, of the minimum
// level of an Ancient bone, of the item's level or below. One bit each (0: none). real: of an item, where the lord counts whether or not the item takes that lord's omen.
function solverHiddenCan(M,side,lord,minLvl,real){
  const D=M.des; let bits=0; if(D) D.cands.forEach((c,k)=>{ const of=real?M.T[c.i].flat.faction||null:c.lord; if(c.side===side && (real?!lord || lord===of:lord===of) && c.level>=minLvl && c.level<=M.C.itemLvl && !(M.C.desFor==="ancient" && !(minLvl>0))) bits|=1<<k; }); return bits;      // (desFor: the typed chance is for an Ancient bone, and none was typed for another, craft-engine.js)
}
// The side of the hidden modifier that can still become a wanted one.
const solverUSide=(M,s)=>s.u?M.des.cands[31-Math.clz32(s.u&-s.u)].side:null;
// A wanted modifier as the desecrated one it is on the item.
const solverAsDesecrated=t=>t.des?t.flat:Object.assign({},t.flat,{des:true});
// The item once the reveal has given the wanted modifier i, as the desecrated one.
function solverRevealed(M,s,i){ const v=solverClone(s); v.u=0; v.t[i]=1; v.dz=i+1; if(M.flux && M.flux.of[i]) solverFluxSet(M,v,i,M.flux.of[i].of[M.T[i].tier]); return v; }
// A wanted modifier leaves the item.
function solverTakeOff(M,u,i){ u.t[i]=0; u.c[i]=0; u.nq&=~(1<<i); if(u.dz===i+1) u.dz=0; return solverFluxSet(M,u,i,0); }
function solverCount(M,s,side){
  let c=s.j[side]+s.jc[side]+s.jd[side]+s.jf[side]+(s.u && solverUSide(M,s)===side?1:0)+(s.am===side?1:0)+solverMarks(s,side)+(s.bm && side==="suffix"?1:0);
  M.T.forEach((t,i)=>{ if((s.t[i] || s.up>>i&1) && t.side===side) c++; });
  M.btypes.forEach((b,k)=>{ if(b.side===side) c+=s.b[k]; });
  return c;
}
const solverCrafted=(M,s)=>s.c.reduce((a,x)=>a+x,0)+s.jc.prefix+s.jc.suffix+(s.fc||0)+(s.am?1:0)+M.btypes.reduce((a,b,k)=>a+(b.flag==="c"?s.b[k]:0),0);
// A desecrated modifier on the item, revealed or not.
// The sides on which an item has some of the others that a roll gives, which keep others of their group out: 1 prefix, 2 suffix. And the
// sides on which all the crafted modifiers of the starting item that are only counted are still there (see M.crafts).
const solverOthers=s=>(s.j.prefix+s.jf.prefix?1:0)|(s.j.suffix+s.jf.suffix?2:0), solverHeld=(M,s)=>M.sides.filter(x=>s.jc[x]>0 && s.jc[x]>=M.crafts[x].n);
const solverDesecrated=(M,s)=>!!s.u || s.dz>0 || s.jd.prefix+s.jd.suffix>0 || M.btypes.some((b,k)=>b.flag==="d" && s.b[k]>0);
const solverBlocked=(M,s,i)=>M.btypes.some((b,k)=>s.b[k]>0 && b.mask.includes(i));
// Finished: every must is on the item and at least M.need wanted modifiers in all; nothing that has to go is left
// (a modifier marked for removal, a crafted or desecrated modifier that was not asked for); and no other modifier
// at all, unless other modifiers may stay.
function solverDone(M,s){
  if(s===SOLVER_DEAD || s.pend!==0 || s.u || s.am || solverMarked(s)) return false;
  // A desecrated modifier that is still to come needs a Rare item with a slot open on its side.
  // (And an item holds one desecrated modifier: with another one on it, a wanted one that came from a bone too, that modifier can't be added.)
  if(M.reserve && (s.dz || s.jd.prefix+s.jd.suffix || s.r!=="rare" || solverCount(M,s,M.reserve)>=craftLimits(solverCap(M,s),"rare")[M.reserve])) return false;
  // (A wanted modifier at a tier that needs the quality counts once the catalysts have been used. Where the bone is still to come it counts as it is: catalysts are the last step, so they come after the bone, and are no step of this plan.)
  // (One that has to be fractured counts once it is.)
  if(M.locks) for(let i=0;i<M.n;i++) if(M.T[i].mustLock && !s.f[i]) return false;
  let on=0; for(let i=0;i<M.n;i++){ if(s.t[i] && (s.q || M.reserve || !(s.nq>>i&1))) on++; else if(M.T[i].must) return false; }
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
  const F=M.flux, present=x=>s.j[x]+s.jf[x]-solverLocked(M,s,x), held=solverHeld(M,s);        // the others on side x that take groups out of the pool; the crafted ones that do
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
      if(F && F.of[i]){ const f=F.of[i]; for(const c of f.good){ const h=f.cls[c].w[L]; if(!(h>0)) continue; const u=solverClone(s), q=f.cls[c].status==="q"; u.r=rarity; u.t[i]=1; solverFluxSet(M,u,i,c); if(q) u.nq|=1<<i; total+=h; out.push([h,u,(q?SOLVER_NEEDS_QUALITY:"")+"hits "+t.name]); } return; }
      const h=M.hit[i][L], w=M.low[i][L];
      if(h>0){ const u=solverClone(s); u.r=rarity; u.t[i]=1; if(t.either) u.c[i]=1; total+=h; out.push([h,u,"hits "+t.name]); }
      const hq=M.hitQ[i][L]; if(hq>0){ const u=solverClone(s); u.r=rarity; u.t[i]=1; if(t.either) u.c[i]=1; u.nq|=1<<i; total+=hq; out.push([hq,u,SOLVER_NEEDS_QUALITY+"hits "+t.name]); }
      if(w>0){ const u=solverClone(s); u.r=rarity; u.b[t.lowType]++; total+=w; out.push([w,u,"a tier of "+t.name+" that is too low",comes(t.lowType+2,SOLVER_DRAW_LOW+i*M.levels.length+l)]); }
    });
    M.btypes.forEach((b,k)=>{
      if(b.side!==x || !(M.bw[k][L]>0)) return;
      // Not while a wanted modifier it would be in the way of is on the item, nor while a modifier of its own group is
      // (one of its kind, on either side, crafted, desecrated or named).
      if(b.mask.some(i=>s.t[i]) || M.clash[k].some(q=>s.b[q]>0) || held.some(z=>M.crafts[z].kinds.includes(k)) || b.flux && s.lk>>b.flux.at&1) return;
      const u=solverClone(s); u.r=rarity; u.b[k]++;
      total+=M.bw[k][L]; out.push([M.bw[k][L],u,b.name?"brings back "+b.name+", which was marked for removal":b.flag==="n"?"a tier of "+M.T[b.mask[0]].name+" that is one too low":b.flux?solverFluxSaid(M,b):"a modifier that blocks "+b.mask.map(i=>M.T[i].name).join(" and "),comes(k+2,SOLVER_DRAW_KIND+k*M.levels.length+l)]);
    });
  }
  if(!(total>0)) return null;
  return out.map(([w,u,why,chg])=>[w/total,u,why,chg]);
}
// How a result reads that brings a modifier of a family which Fluxes turn into another.
const solverFluxSaid=(M,b)=>M.flux.fams[b.flux.at].i>=0?"a tier of "+M.T[b.mask[0]].name+" that is too low"+(M.flux.fams[b.flux.at].k.filter(k=>k!=null).length>1?`: ${b.flux.label}`:""):`another ${b.side}: ${b.flux.label}`;
// One removal among the modifiers that are not fractured, on the given sides.
function solverRemove(M,s,sideList){
  const out=[]; let count=0;
  M.T.forEach((t,i)=>{
    if(!s.t[i] || s.f[i] || !sideList.includes(t.side)) return;
    // A desecrated keeper, or one that had to be crafted and has no essence, cannot be put back once it is gone.
    // If it is a must that ends the craft (t.lost); if not, the item simply goes on without it.
    const gone=t.lost?SOLVER_DEAD:solverTakeOff(M,solverClone(s),i);
    out.push([1,gone,"loses "+t.name]); count++;
  });
  M.btypes.forEach((b,k)=>{ if(s.b[k] && sideList.includes(b.side)){ const u=solverClone(s); u.b[k]--; out.push([s.b[k],u,b.name?"removes "+b.name:b.flag==="x"?"removes the "+b.side+" that the planner does not know":b.flux?"removes "+b.flux.label:"removes a blocker",M.track && !SOLVER_NO_LEVEL.includes(b.flag)?{o:k+2}:null]); count+=s.b[k]; } });
  if(s.u && sideList.includes(solverUSide(M,s))){ const u=solverClone(s); u.u=0; out.push([1,u,"removes the Unrevealed Desecrated modifier"]); count++; }
  if(s.am && sideList.includes(s.am)){ const u=solverClone(s); u.am=""; out.push([1,u,"removes the Mark of the Abyssal Lord"]); count++; }
  for(const x of sideList) for(const [bag,what] of [["j","another "+x],["jc","a crafted "+x],["jd",s.hd?"the Unrevealed Desecrated modifier":"a desecrated "+x]]){
    if(s[bag][x]){ const u=solverClone(s); u[bag][x]--; if(bag==="jd") u.hd=0; out.push([s[bag][x],u,"removes "+what,M.track && bag==="j"?{o:x==="prefix"?0:1}:null]); count+=s[bag][x]; }
  }
  if(!count) return null;
  return out.map(([w,u,why,chg])=>[w/count,u,why,chg]);
}
// How many modifiers on one side a removal could take (everything there that is not fractured).
function solverRemovable(M,s,side){
  let c=s.j[side]+s.jc[side]+s.jd[side]+(s.am===side?1:0)+(s.u && solverUSide(M,s)===side?1:0);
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
// And one that leaves a wanted modifier which has to be fractured without a way to be: another modifier is fractured now. The words name the one that is left out.
const SOLVER_WRONG_LOCK=" can't be fractured any more";
// What one of the engine's actions does to a position, or null when it cannot be used there.
function solverOutcomes(M,s,a){
  const out=solverOutcomesOf(M,s,a);
  // (A result that leaves the item without a way to a Bloodforged modifier which the craft cannot do without: solverBloodless.)
  if(out && M.blood && M.blood.needed) for(const r of out) if(r[1]!==SOLVER_DEAD && solverBloodless(M,r[1])){ r[1]=SOLVER_DEAD; r[2]+=", and an item with a fractured modifier takes no Bloodmark"; }
  // (The same for one that has to be fractured, where another modifier now is: solverLockless.)
  if(out && M.locks) for(const r of out){ const left=r[1]===SOLVER_DEAD?[]:solverLockedOut(M,r[1]); if(left.length){ r[1]=SOLVER_DEAD; r[2]=r[2].replace(/, which now stays for good$|: it stays for good$/,"")+", and "+left.map(t=>t.name).join(" and ")+SOLVER_WRONG_LOCK; } }
  return out;
}
// Can a modifier of the lord that a bone's lich omen names come on this side of the item whatever else is on it? True where the lord has one there, of a tier that the bone and the item's level
// allow, of a kind that no ordinary modifier of this base is of. Where each of them is of a kind that something on the item can be, the search can't tell (it knows an unwanted modifier by its
// side alone): then it does without that step, which only ever brings a modifier that nobody asked for.
function solverLordSure(M,a,side){
  const had=M.lordSure||(M.lordSure=new Map()), k=a.bone+"|"+a.lord+"|"+side; if(had.has(k)) return had.get(k); const {C}=M, least=(CLIENT_FACTS.bones[a.bone]||{}).minModLevel||0, plain=C.base.mods.filter(m=>!m.des);
  const sure=C.base.mods.some(m=>m.des && m.faction===a.lord && m.type===side && m.tiers.some(t=>t.ilvl>=least && t.ilvl<=C.itemLvl) && !sharesGroup(plain,m)); had.set(k,sure); return sure;
}
function solverOutcomesOf(M,s,a){
  const C=M.C, both=M.sides, sidesOf=x=>x==="any"?both:[x];
  // Modifiers the last orb still owes come first: the next one is drawn on the side and from the level noted.
  if(s!==SOLVER_DEAD && s.pend>0) return a.kind!=="roll"?null
    :solverAdd(M,Object.assign(solverClone(s),s.pend>1?{pend:s.pend-1}:{pend:0,os:"any",ol:0}),sidesOf(s.os),s.ol,"rare");
  // An Unrevealed Desecrated modifier can be revealed at any time; until then it is a modifier like the others, on its side. (An
  // essence before the reveal can be worth it: what it takes may be the unrevealed one, and then the reveal is saved.)
  if(s!==SOLVER_DEAD && s.u && !solverMarked(s) && a.kind==="reveal"){
    // (a.want: the wanted modifier that this reveal goes for, where a bone may give several. The chance is that one's alone: the typed number, or its share of it.)
    const D=M.des, k=a.want==null?(D.cands.length===1?0:-1):D.cands.findIndex(c=>M.T[c.i].id===a.want), x=solverUSide(M,s); if(k<0) return null; const i=D.cands[k].i;
    // (Where it cannot come the reveal for it is no step. Where none of them can, the first one's is, and gives one that was not asked for.)
    const can=k=>!!(s.u>>k&1) && !s.t[D.cands[k].i] && !solverBlocked(M,s,D.cands[k].i); if(a.want!=null && !can(k) && (k>0 || D.cands.some((c,j)=>can(j)))) return null;
    // (A reveal has three offers. Where the chances of those that can come here add up to more than three, each is cut by the same factor, as the rules do on the item itself:
    // craft-engine.js, revealChances. Before, four wanted modifiers at a typed 100% were each certain, and the plan had no step for the reveal that offers three of them.)
    let q=D.cands[k].chance; if(D.crowded){ let total=0; for(let j=0;j<D.cands.length;j++) if(can(j)) total+=D.cands[j].chance; if(total>REVEAL_OFFERS) q=q*REVEAL_OFFERS/total; }
    if(D.cands[k].lord && D.cands[k].alone) q=1;      // (after the omen of its lord, and that lord has no other one here: craft-engine.js, lordAlone)
    const hit=!can(k)?0:a.echoes?1-(1-q)*(1-q):q, out=[];
    if(hit>0) out.push([hit,solverRevealed(M,s,i),"reveals "+M.T[i].name]);
    if(hit<1){ const w=solverClone(s); w.u=0; w.jd[x]++; out.push([1-hit,w,"reveals a desecrated modifier that was not asked for"]); }
    return out;
  }
  if(a.kind==="reveal") return null;
  // Forgemarks. A mark replaces one modifier of a class the position knows: one that is in a wanted modifier's way
  // or marked for removal (a.cls.b: its kind), or another ordinary one (a.cls.j: its side). The Reforge then turns
  // the marks into Fractured modifiers one after another, prefixes first and plain before Greater before Perfect:
  // each is drawn like an add on its side at its grade's level, and stays for good. A new modifier that is wanted is
  // a locked wanted modifier; one that has to go ends the craft; any other stays where other modifiers may stay and
  // ends the craft where none may. With a mark on the item nothing else is a step.
  // A Bloodvial (grade "blood"): one Bloodmark per item, in place of a suffix that is not wanted, on a Rare item without a fractured
  // modifier. It takes no Forgemark's place: whatever the search allows of those (M.maxMarks), the Bloodmark goes on beside them.
  if(s!==SOLVER_DEAD && a.kind==="mark" && a.grade===BLOOD){
    const B=M.blood, v=B?B.vials.findIndex(x=>x.tool===a.tool):-1;
    if(v<0 || !a.cls || solverLifts(a) || s.bm || s.t[B.i] || s.r!=="rare" || s.f.some(x=>x) || s.jf.prefix+s.jf.suffix>0) return null;
    const u=solverClone(s); u.bm=v+1;
    if(a.cls.j){ if(a.cls.j!=="suffix" || !s.j.suffix) return null; u.j.suffix--; return [[1,u,"a Bloodmark in place of another suffix",M.track?{o:1,best:true}:null]]; }
    const k=a.cls.b, b=M.btypes[k]; if(!b || b.side!=="suffix" || !s.b[k] || SOLVER_NO_LEVEL.includes(b.flag)) return null;
    u.b[k]--;
    return [[1,u,"a Bloodmark in place of "+(b.name||(b.flux?b.flux.label:"")||"a modifier that blocks "+b.mask.map(i=>M.T[i].name).join(" and ")),M.track?{o:k+2,best:true}:null]];
  }
  if(s!==SOLVER_DEAD && a.kind==="mark"){
    if(!a.cls || solverLifts(a)!==(a.grade==="upgrading") || s.r!=="rare" || s.f.some(x=>x) || s.jf.prefix+s.jf.suffix>0) return null;
    if(solverMarkCount(s)>=M.maxMarks) return null;      // (only where a limit is in force: an item never holds more marks than modifiers. A Bloodmark is not counted.)
    const g=SOLVER_GRADES.indexOf(a.grade), grade=MARK_GRADES[a.grade], u=solverClone(s);
    if(grade.maxItemLvl!=null && a.tool!==MARK_TOOLS.jewel.plain && M.ilvl>grade.maxItemLvl || M.ilvl<grade.minLvl) return null;
    // An Upgrading Forgemark goes on a wanted modifier, one tier too low or good enough, and keeps it there.
    if(a.cls.lock!=null){ const i=a.cls.lock, t=M.T[i]; if(!t.lockable || !s.t[i] || s.c[i] || s.dz===i+1) return null; u.t[i]=0; u.nq&=~(1<<i); solverFluxSet(M,u,i,0); u.up|=1<<i; return [[1,u,"an Upgrading Forgemark on "+t.name]]; }
    if(a.cls.up!=null){ const t=M.T[a.cls.up]; if(t.nextType==null || !s.b[t.nextType]) return null; u.b[t.nextType]--; u.up|=1<<a.cls.up; return [[1,u,"an Upgrading Forgemark on the tier just below "+t.name,M.track?{o:t.nextType+2,best:true}:null]]; }
    if(a.cls.j){ if(!s.j[a.cls.j]) return null; u.j[a.cls.j]--; u.mk[a.cls.j][g]++; return [[1,u,"a "+(g?a.grade[0].toUpperCase()+a.grade.slice(1)+" ":"")+"Forgemark in place of another "+a.cls.j,M.track?{o:a.cls.j==="prefix"?0:1,best:true}:null]]; }
    const k=a.cls.b, b=M.btypes[k]; if(!b || !s.b[k] || SOLVER_NO_LEVEL.includes(b.flag)) return null;
    u.b[k]--; u.mk[b.side][g]++;
    return [[1,u,"a "+(g?a.grade[0].toUpperCase()+a.grade.slice(1)+" ":"")+"Forgemark in place of "+(b.name||(b.flux?b.flux.label:"")||"a modifier that blocks "+b.mask.map(i=>M.T[i].name).join(" and ")),M.track?{o:k+2,best:true}:null]];
  }
  if(s!==SOLVER_DEAD && a.kind==="reforge"){
    if(!solverMarked(s)) return null;
    // The Upgrading ones first (the engine's order: by side, then by modifier): the wanted tier for certain, fractured.
    if(s.up){ const i=solverNextUpgrade(M,s), u=solverClone(s); u.up&=~(1<<i); u.t[i]=1; u.f[i]=1; if(M.T[i].either) u.c[i]=1; return [[1,u,"lifts a modifier to "+M.T[i].name+", fractured"]]; }
    // The Bloodmark last, as in the rule functions: one of its vial's modifiers that can come, fractured. One that was asked for is the
    // wanted modifier. Any other stays for good, and the item takes no second Bloodmark: where the craft needs the wanted one, or
    // no other modifier may stay, or the new one is in another wanted modifier's way, the craft cannot be finished on this item.
    if(s.bm && !solverMarks(s,"prefix") && !solverMarks(s,"suffix")){
      const B=M.blood, u=solverClone(s); u.bm=0;
      const can=B.vials[s.bm-1].pool.filter(m=>!m.off.some(j=>u.t[j]) && !M.btypes.some((b,k)=>u.b[k]>0 && b.groups.some(g=>m.groups.includes(g))));
      if(!can.length) return null;
      // (Which of the modifiers that are only counted are on the item is not known: the chance that one of them keeps a modifier of
      // the vial out, and with it every set of modifiers that can then come. See M.blood.)
      const count=x=>Math.min(M.most,u.j[x]+u.jf[x]-solverLocked(M,u,x)), out_=m=>1-M.sides.reduce((free,x)=>free*(1-m.by[x].reduce((sum,[c,share])=>sum+M.taken[x][count(x)][c]*share,0)),1);
      const odd=can.map(m=>[m,out_(m)]).filter(e=>e[1]>1e-12).slice(0,4), q=M.C.bloodChance;
      let won=0, kept=0, lost=0;
      for(let set=0;set<1<<odd.length;set++){
        let chance=1; const gone=new Set(); odd.forEach(([m,pr],b)=>{ if(set>>b&1){ chance*=pr; gone.add(m); } else chance*=1-pr; });
        if(!(chance>0)) continue;
        const here=can.filter(m=>!gone.has(m)); if(!here.length){ lost+=chance; continue; }
        const hits=here.filter(m=>m.hit).length, p=m=>q!=null && hits>0 && hits<here.length?(m.hit?q/hits:(1-q)/(here.length-hits)):1/here.length;
        for(const m of here){ if(m.hit) won+=chance*p(m); else if(m.stays && M.leftovers && !B.needed) kept+=chance*p(m); else lost+=chance*p(m); }
      }
      // (In the words of the other steps: "hits" a wanted modifier, as a Forgemark's Reforge says it.)
      const out=[];
      if(won>0){ const v=solverClone(u); v.t[B.i]=1; v.f[B.i]=1; out.push([won,v,"hits "+M.T[B.i].name+", fractured"]); }
      if(kept>0){ const v=solverClone(u); v.jf.suffix++; out.push([kept,v,"a Bloodforged modifier that was not asked for, fractured: it stays for good"]); }
      if(lost>0) out.push([lost,SOLVER_DEAD,"a Bloodforged modifier that was not asked for, fractured: the item cannot be finished"]);
      return out;
    }
    const x=solverMarks(s,"prefix")?"prefix":"suffix", g=s.mk[x].findIndex(n=>n>0), u=solverClone(s); u.mk[x][g]--;
    const drawn=solverAdd(M,u,[x],MARK_GRADES[SOLVER_GRADES[g]].minLvl,"rare"); if(!drawn||!drawn.length) return null;
    const out=[]; let dead=0;
    for(const [p,v,why] of drawn){
      const i=M.T.findIndex((t,k)=>v.t[k] && !u.t[k]);
      // (The new modifier is fractured, so it is none of the unwanted ones: no change to note.)
      if(i>=0){ v.f[i]=1; solverFluxSet(M,v,i,0); out.push([p,v,why+", fractured"]); continue; }
      { const k=solverFluxStays(M,u,v); if(k>=0){ v.b[k]--; v.jf[x]++; v.lk|=1<<M.btypes[k].flux.at; out.push([p,v,M.btypes[k].flux.label+", fractured: it stays for good"]); continue; } }
      if(v.j[x]>u.j[x] && M.leftovers){ v.j[x]--; v.jf[x]++; out.push([p,v,"another "+x+", fractured: it stays for good"]); continue; }
      dead+=p;
    }
    if(dead>0) out.push([dead,SOLVER_DEAD,"a fractured modifier that has to go"]);
    return out;
  }
  if(s!==SOLVER_DEAD && (solverMarked(s) || s.q) && a.kind!=="restart" && a.kind!=="rebuy") return null;      // (with a mark only mark and Reforge; after the catalysts nothing)
  if(a.kind==="restart") return !startsOver(C)||solverKey(s)===M.freshKey?null:[[1,solverFresh(M),"a fresh base",M.track?{z:1}:null]];      // (never on a base that only comes as Rare)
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
      const mine=s.dz-1; if(mine>=0){ if(M.T[mine].lost) return [[1,SOLVER_DEAD,"loses "+M.T[mine].name]]; return [[1,solverTakeOff(M,solverClone(s),mine),"removes "+M.T[mine].name]]; }
      for(const x of M.sides) if(s.jd[x]){ const u=solverClone(s); u.jd[x]--; u.hd=0; return [[1,u,s.hd?"removes the Unrevealed Desecrated modifier":"removes the desecrated modifier"]]; }
      const k=M.btypes.findIndex((b,q)=>b.flag==="d" && s.b[q]>0);
      if(k>=0){ const u=solverClone(s); u.b[k]--; return [[1,u,"removes the desecrated modifier"]]; }
      return null;
    }
    case "desecrate": {
      if(!solverBoneFits(M,a) || s.r!=="rare" || solverDesecrated(M,s)) return null;       // (an item takes one desecrated modifier)
      // On an item with the Mark of the Abyssal Lord the bone takes the Mark's place, on the Mark's side: that is of use
      // where a wanted modifier that the bone may give is of that side; else the new modifier is one that was not asked for, whatever it is.
      if((a.side==="mark")!==!!s.am) return null;
      // (With a lich omen the rules want a modifier of that lord that can come on that side: craft-engine.js, no_modifier_of_that_lord. solverLordSure: one always can, whatever is on the item.)
      if(s.am){ const u=solverClone(s), x=s.am, can=solverBoneCan(M,a,x); u.am=""; if(can){ u.u=can; return [[1,u,"an Unrevealed Desecrated modifier in place of the Mark"]]; }
        if(a.lord && !solverLordSure(M,a,x)) return null; u.jd[x]++; u.hd=1; return [[1,u,"an Unrevealed Desecrated "+x+" that was not asked for in place of the Mark"]]; }
      // Without the Mark: a slot open on that side.
      if(solverCount(M,s,a.side)>=craftLimits(solverCap(M,s),"rare")[a.side]) return null;
      const u=solverClone(s); u.u=solverBoneCan(M,a,a.side); return [[1,u,"an Unrevealed Desecrated modifier"]];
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
      const i=M.T.findIndex(t=>t.id===a.targetId && solverRecipe(t,a)), given=i<0?solverFluxGiven(M,a):null;
      if(solverCrafted(M,s)>=craftedCap(solverCap(M,s)) || (given?M.clash[given.k].some(q=>s.b[q]) || M.btypes[given.k].mask.some(j=>s.t[j]) || s.lk>>given.f.at&1:i<0 || s.t[i] || solverBlocked(M,s,i))) return null;
      const t=given?{side:given.f.side}:M.T[i], lim=craftLimits(solverCap(M,s),"rare"), recipe=given?null:solverRecipe(t,a);
      const put=given?u=>{ if(solverCount(M,u,t.side)>=lim[t.side]) return null; const v=solverClone(u); v.r="rare"; v.b[given.k]++; return [[1,v,`adds ${M.btypes[given.k].flux.label}, for a Flux to change`]]; }:u=>{ if(solverCount(M,u,t.side)>=lim[t.side]) return null; const v=solverClone(u); v.r="rare"; v.t[i]=1; v.c[i]=1; if(recipe.output.fractured) v.f[i]=1; else if(M.flux && M.flux.of[i]) solverFluxSet(M,v,i,M.flux.of[i].of[recipe.ti]); if(recipe.ti>t.strict) v.nq|=1<<i; return [[1,v,(recipe.ti>t.strict?SOLVER_NEEDS_QUALITY:"")+"adds "+t.name]]; };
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
    case "flux": return solverFluxOutcomes(M,s,a.to);
    case "quality": {
      // The catalysts: the last step, on an item that is finished but for the quality. (What another step leaves of the quality is
      // not documented, so nothing comes after them.)
      if(!s.nq || s.q || !M.quality || M.reserve) return null; const u=solverClone(s); u.q=1;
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
      M.T.forEach((t,i)=>{ if(s.t[i] && s.dz!==i+1){ const u=solverClone(s); u.f[i]=1; solverFluxSet(M,u,i,0); out.push([1,u,"locks "+t.name]); pool++; } });
      // A locked modifier can never be removed. On one that has to go (a blocker, a modifier marked for removal, or
      // any other modifier when none may stay) that ends the craft. Where other modifiers may stay, a locked one
      // stays for good and keeps its slot. A crafted modifier is in the draw like any other; a crafted one that was
      // not asked for always has to go, so locking it ends the craft. (Desecrated modifiers are not in the draw.)
      // (One that the planner does not know is like any other modifier here: it stays for good where others may stay.)
      // (An unwanted resistance that Fluxes follow by name is one of the others, too.)
      if(M.flux && M.leftovers) M.btypes.forEach((b,k)=>{ if(s.b[k] && solverFluxLoose(M,b)){ const u=solverClone(s); u.b[k]--; u.jf[b.side]++; u.lk|=1<<b.flux.at; out.push([s.b[k],u,`locks ${b.flux.label}, which now stays for good`,M.track?{o:k+2}:null]); pool+=s.b[k]; } });
      let fatal=M.btypes.reduce((a,b,k)=>a+(b.flag==="d" || b.flag==="x" && M.leftovers || M.leftovers && solverFluxLoose(M,b)?0:s.b[k]),0)+s.jc.prefix+s.jc.suffix+(s.am?1:0);
      if(M.leftovers) M.btypes.forEach((b,k)=>{ if(b.flag==="x" && s.b[k]){ const u=solverClone(s); u.b[k]--; u.jf[b.side]++; out.push([s.b[k],u,"locks the "+b.side+" that the planner does not know, which now stays for good"]); pool+=s.b[k]; } });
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

// The kind of the unwanted resistance that item v has more than item u, where it may stay for good; else -1.
function solverFluxStays(M,u,v){ return M.flux && M.leftovers?v.b.findIndex((n,k)=>n>u.b[k] && solverFluxLoose(M,M.btypes[k])):-1; }
const solverFluxLoose=(M,b)=>!!b.flux && !b.flux.crafted && !b.mask.length && !b.go;
// ---------- for a lower limit: what a bone could do besides ----------
// The plan counts on the typed chance for the one modifier that a reveal goes for. A limit has to hold however the offers of several wanted modifiers hang together. Each of them
// is offered with the typed chance q, the rarer ones too: that they are offered less often is the plan's careful reading (craft-engine.js, boneShare), not a fact. The best that can be for a player: never two of them at once while the chances add up to no more than one, so that one of the first j in
// the player's own order is among the three with chance min(1, j q); with Omen of Abyssal Echoes the player has the better of both sets, 1 - (1 - min(1, j q))^2. (Any way of hanging
// together gives one of the first j with no more than that, for every j at once, and whatever the player then does can be done here as well.) Which order is the best hangs on
// what the items cost, so the limit has a step for every order: a list of results as solverOutcomes has them, for each.
function solverRevealReadings(M,s,echoes){
  const D=M.des; if(!D || D.cands.length<2 || s===SOLVER_DEAD || !s.u || s.pend || solverMarked(s)) return [];
  // (One alone that can come: the search's own step has it, but where the plan counts on less than the typed number for it. A limit keeps the typed number.)
  const open=D.cands.filter((c,k)=>s.u>>k&1 && !s.t[c.i] && !solverBlocked(M,s,c.i)), can=open.map(c=>c.i); if(!can.length || can.length<2 && !(open[0].chance<D.chance)) return [];
  const q=D.chance, within=j=>1-Math.pow(Math.max(0,1-j*q),echoes?2:1), miss=solverClone(s), orders=l=>l.length<2?[l]:l.flatMap((i,k)=>orders(l.filter((_,j)=>j!==k)).map(r=>[i].concat(r))); miss.u=0; miss.jd[solverUSide(M,s)]++;
  return orders(can).map(order=>{ const out=order.map((i,j)=>[within(j+1)-within(j),solverRevealed(M,s,i),"",null]).filter(o=>o[0]>1e-15), all=within(order.length); if(all<1-1e-12) out.push([1-all,miss,"",null]); return out; });
}
// A bone without a Necromancy omen goes to a side that the game picks, and on a full item it takes a modifier off first (glossary: "If modifiers are full then a random modifier is
// also removed"). Which side, and which modifier, no text says, so the plan names the side with the omen every time. A player has the bone alone all the same. For a limit: the bone
// at its own price (with the lich omen where the step has one), on the side of the player's choice, and where that side is full in place of any one modifier there that can go.
// bare: such steps, one for each bone of the menu. solverBareBone: what one does on an item, a list of results; the player may take any.
function solverBareBones(menu){
  const seen=new Map(); for(const a of menu) if(a.kind==="desecrate" && a.side!=="mark"){ const k=a.bone+"|"+(a.lord||""); if(seen.has(k)) continue; const ledger={}; for(const key in a.ledger) if(!/^omen:(sin|dex)_necro$/.test(key)) ledger[key]=a.ledger[key]; seen.set(k,{kind:"desecrate",bone:a.bone,grade:a.grade,side:"any",lord:a.lord||null,bare:true,ledger}); }
  return [...seen.values()];
}
function solverBareBone(M,s,a){
  if(s===SOLVER_DEAD || s.r!=="rare" || s.pend || s.q || s.am || solverMarked(s) || solverDesecrated(M,s)) return []; const out=[];
  for(const x of M.sides){ const can=solverBoneCan(M,a,x); if(!can) continue;
    if(solverCount(M,s,x)<craftLimits(solverCap(M,s),"rare")[x]){ const u=solverClone(s); u.u=can; out.push([1,u,"",null]); continue; }
    for(const [,v,,chg] of solverRemove(M,s,[x])||[]){ if(v===SOLVER_DEAD) continue; const u=solverClone(v); u.u=can; out.push([1,u,"",chg||null]); } }
  return out;
}
// A bone that can give the wanted desecrated modifier: on its side, with the lich omen exactly when the modifier has
// a lord whose omen the item takes, of a grade the item's level and the modifier's level allow.
function solverBoneFits(M,a){ return M.sides.some(x=>(a.side===x || a.side==="mark") && solverBoneCan(M,a,x)>0); }
// Which of them (one bit each, as the position field u) the bone of this step can give on that side.
function solverBoneCan(M,a,side){
  const bone=CLIENT_FACTS.bones[a.bone], lvl=M.C.itemLvl; if(!M.des || !bone || bone.maxItemLevel!=null && lvl>bone.maxItemLevel || bone.minModLevel>lvl) return 0;
  return solverHiddenCan(M,side,a.lord||null,bone.minModLevel,false);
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
  return solverApart(()=>runeContext(solverValues(C),rune=>["orb:artificer","rune:"+AUGMENT_RUNES[rune]].every(k=>toolAvailable(k,C.league||"challenge") && (opts&&opts.guessed || priceSource(keyName(k).name)!=="guess"))));
}
// A wanted modifier that is asked for by value, that only another kind of catalyst than this craft's would make large enough, and that the goal can do without (craft-engine.js, craftQuality:
// spare): an item takes one kind of catalyst, so no plan with this kind can ever count it. The search goes on without it, for the same "at least N" of the others, with this kind of catalyst.
// valueOut: what was left out, [{name, tool: the catalyst that would make it}]; the plan says so, and is not called the cheapest: a craft that goes for that one instead could cost less.
function solverValues(C){
  const q=C.valueOut?null:craftQuality(C); if(!q || !q.spare) return C; const out=new Set(q.spare.map(x=>x.t));
  return Object.assign({},C,{targets:C.targets.filter(t=>!out.has(t)),qualityTag:q.tag,qualityPlan:undefined,menu:null,whole:C,valueOut:q.spare.map(x=>({name:x.t.name,tool:x.tool}))});
}
// Does a modifier of an item in hand still need the plan's catalysts for the number that is asked for? (A plan that stops before the bone leaves them for after it, solverDone.)
function solverLacksQuality(M,item){
  const q=item.quality&&item.quality.pct>0?item.quality:null, tagged=m=>((M.C.base.mods.find(x=>x.id===m.id && x.type===m.type)||{}).tags||[]).includes(q.tag);
  return !!M.quality && item.mods.some(m=>{ if(m.unrevealed||m.mark||m.unknown) return false; const t=M.T.find(t=>!t.des && t.id===m.id && t.side===m.type && typeof t.flat.minValue==="number"); if(!t || solverRolled(M,m,m.vals).ti<=t.strict || m.ti>t.tier) return false;
    const raw=M.C.base.mods.find(x=>x.id===m.id && x.type===m.type && !x.des); return withQuality(m.vals&&m.vals.length===1?m.vals[0]:tierFloor(raw,m.ti),q&&tagged(m)?q.pct:0)<t.flat.minValue; });
}
// Is an item in hand finished without the catalysts that the plan counts on, because its rolls have the numbers by themselves? (vals: the rolls of each modifier of the item.)
function solverRolledDone(M,item,vals){
  if(!M.quality || item.quality || !vals.some(v=>v&&v.length===1)) return false; const mods=item.mods.map((m,k)=>solverRolled(M,m,vals[k]));
  const needs=m=>m.unrevealed||m.mark||m.unknown?null:M.T.find(t=>!t.des && t.id===m.id && t.side===m.type && typeof t.flat.minValue==="number" && m.ti>t.strict && m.ti<=t.tier);
  if(!mods.every((m,k)=>{ const t=needs(m); return !t || !!vals[k] && vals[k].length===1 && vals[k][0]>=t.flat.minValue; })) return false;
  const s=solverPosition(M,Object.assign({},item,{mods,quality:{tag:M.quality.tag,pct:M.quality.percent}})); return s!==SOLVER_DEAD && solverDone(M,s);
}
// A modifier on an item in hand whose roll is known (vals), as the tier that it counts as for the one that is asked for by value. The search knows a tier by its lowest roll, because that is all that can be counted on of one that is still to come. An item in
// hand has a number: "+96 or more" is on it at +96, although that tier starts at 80, and it is not on a copy from before a patch that still shows less than the tier has now. acts: what quality adds to it, in percent.
function solverRolled(M,m,vals,acts){
  if(!vals || vals.length!==1 || m.unrevealed || m.mark || m.unknown) return m; const t=M.T.find(t=>!t.des && t.id===m.id && t.side===m.type && typeof t.flat.minValue==="number"); if(!t || !(t.strict>=0)) return m;
  const has=withQuality(vals[0],acts||0)>=t.flat.minValue, raw=M.C.base.mods.find(x=>x.id===m.id && x.type===m.type && !x.des), ti=has&&m.ti>t.strict?t.strict:!has&&m.ti<=t.strict&&raw&&raw.tiers[t.strict+1]?t.strict+1:m.ti;
  return ti===m.ti?m:Object.assign({},m,{ti,tierIdx:ti});
}
// A step of an item as an object, made when somebody asks for it: menu entry m leads to item to[k] with chance p[k]. why: every result in words,
// worked out only when somebody asks for it (say). u: the number of the step in the flat arrays.
class SolverStep{
  constructor(m,to,p,say,u){ this.m=m; this.to=to; this.p=p; this.say=say; this.u=u; }
  get why(){ if(typeof this.say==="function") this.say=this.say(); return this.say; }
}
// A list that is only made as far as it is read: at(i) for number i, of n.
function solverView(n,at){
  const number=k=>typeof k==="string" && k!=="" && k>=0 && +k<n && Number.isInteger(+k);
  return new Proxy([],{get:(t,k)=>number(k)?at(+k):k==="length"?n:Reflect.get(t,k),has:(t,k)=>number(k)||Reflect.has(t,k)});
}
// ---------- steps in flat arrays ----------
// A large search has some hundred million results of steps. As objects they would take tens of gigabytes. Here a result takes four bytes and a step twelve.
// Place i has count[i] steps, from number from[i] on. A step is entry m of the menu and leads to n places (to, from number at on), with a row of chances in p
// from row on. Very many steps have the same chances, so a row is kept once. A chance is that after "nothing has changed" is left out. How often the step is
// then taken, until something changes, stands in p right before the row, for the steps that have SOLVER_AGAIN in m; for all others it is once.
// Steps and results are kept in blocks, and the steps of a place, like the results of a step, are in one block. So nothing is ever copied to make room, and what is no
// longer needed can go. room: how many bytes there may be (SolverRoom).
const SOLVER_STEPS=14, SOLVER_RESULTS=18, SOLVER_AGAIN=0x8000, SOLVER_ENTRY=0x7fff, SOLVER_NONE=0xffffffff, SOLVER_STEP_OF=2**SOLVER_STEPS-1, SOLVER_RESULT_OF=2**SOLVER_RESULTS-1;
class SolverFlat{
  constructor(room){
    this.room=room||new SolverRoom(); this.places=0; this.steps=0; this.results=0; this.from=new Uint32Array(256); this.count=new Uint16Array(256); this.blocks=[]; this.to=[];
    this.p=new Float64Array(1024); this.held=0; this.rows=0; this.slots=new Uint32Array(1024); this.long=new Uint16Array(1024); this.room.take(1024*8+1024*6+256*6);
  }
  // Room for places up to n.
  place(n){ if(n>this.places) this.places=n; if(n>this.from.length){ const size=Math.max(n,2*this.from.length); this.room.take(6*(size-this.from.length)); const a=new Uint32Array(size), b=new Uint16Array(size); a.set(this.from); b.set(this.count); this.from=a; this.count=b; } }
  // The steps of place i come next, n of them.
  open(i,n){ this.place(i+1); let u=this.steps; if((u&SOLVER_STEP_OF)+n>=2**SOLVER_STEPS) u=(u|SOLVER_STEP_OF)+1; this.steps=u; this.from[i]=u; this.count[i]=n; }
  // One step: entry m, n places to[s], to[s+1], ... with the chances p[s], ... (these after "nothing has changed" is left out: again times, 1 where that cannot be).
  add(m,to,p,s,n,again){
    const u=this.steps++, b=u>>>SOLVER_STEPS; if(b>=this.blocks.length){ const size=2**SOLVER_STEPS; this.room.take(12*size); while(this.blocks.length<b) this.blocks.push(null); this.blocks.push({at:new Uint32Array(size),row:new Uint32Array(size),n:new Uint16Array(size),m:new Uint16Array(size)}); }
    let at=this.results; if((at&SOLVER_RESULT_OF)+n>2**SOLVER_RESULTS) at=(at|SOLVER_RESULT_OF)+1; const c=at>>>SOLVER_RESULTS; if(c>=this.to.length && n){ this.room.take(4*2**SOLVER_RESULTS); while(this.to.length<c) this.to.push(null); this.to.push(new Int32Array(2**SOLVER_RESULTS)); }
    if(n){ const T=this.to[c], q=at&SOLVER_RESULT_OF; for(let k=0;k<n;k++) T[q+k]=to[s+k]; } this.results=at+n;
    const B=this.blocks[b], x=u&SOLVER_STEP_OF; B.at[x]=at; B.n[x]=n; B.m[x]=again>1?m|SOLVER_AGAIN:m; B.row[x]=this.row(p,s,n,again); return u;
  }
  // Where these chances stand in p: written there unless they are already.
  row(p,s,n,again){
    const more=again>1?1:0, size=n+more, at=this.held; if(at+size>this.p.length){ const long=Math.max(at+size,Math.ceil(1.5*this.p.length)); this.room.take(8*(long-this.p.length)); const a=new Float64Array(long); a.set(this.p.subarray(0,at)); this.p=a; this.words=null; }
    const P=this.p; if(more) P[at]=again; for(let k=0;k<n;k++) P[at+more+k]=p[s+k]; if(!this.words) this.words=new Int32Array(P.buffer);
    const slots=this.slots, mask=slots.length-1; let z=this.hash(at,size)&mask; for(;;){ const had=slots[z]; if(!had) break; if(this.long[z]===size && this.same(had-1,at,size)) return had-1+more; z=(z+1)&mask; }
    slots[z]=at+1; this.long[z]=size; this.held=at+size; if(++this.rows*2>slots.length) this.widen(); return at+more;
  }
  // (By the numbers' bits: both halves of each, for some differ in one of them only.)
  hash(at,size){ const W=this.words; let h=size; for(let k=2*at,end=k+2*size;k<end;k+=2) h=Math.imul(h^W[k]^W[k+1]<<7^W[k+1]>>>9,0x9E3779B1); h^=h>>>16; h=Math.imul(h,0x85EBCA6B); return h^h>>>13; }
  same(a,b,size){ const P=this.p; for(let k=0;k<size;k++) if(P[a+k]!==P[b+k]) return false; return true; }
  widen(){
    const old=this.slots, was=this.long; this.room.take(6*old.length); this.slots=new Uint32Array(2*old.length); this.long=new Uint16Array(2*old.length); const mask=this.slots.length-1;
    for(let k=0;k<old.length;k++) if(old[k]){ let y=this.hash(old[k]-1,was[k])&mask; while(this.slots[y]) y=(y+1)&mask; this.slots[y]=old[k]; this.long[y]=was[k]; }
  }
  // (When no more steps come: what was only there to find equal rows can go.)
  close(){ this.slots=new Uint32Array(1024); this.long=new Uint16Array(1024); this.rows=0; this.words=null; }
  many(u){ return this.blocks[u>>>SOLVER_STEPS].n[u&SOLVER_STEP_OF]; }
  entry(u){ return this.blocks[u>>>SOLVER_STEPS].m[u&SOLVER_STEP_OF]&SOLVER_ENTRY; }
  again(u){ const B=this.blocks[u>>>SOLVER_STEPS], x=u&SOLVER_STEP_OF; return B.m[x]&SOLVER_AGAIN?this.p[B.row[x]-1]:1; }
  // f(place, chance) for every result of step u.
  each(u,f){ const B=this.blocks[u>>>SOLVER_STEPS], x=u&SOLVER_STEP_OF, n=B.n[x]; if(!n) return; const T=this.to[B.at[x]>>>SOLVER_RESULTS], q=B.at[x]&SOLVER_RESULT_OF, row=B.row[x]; for(let k=0;k<n;k++) f(T[q+k],this.p[row+k]); }
  // The average of the values V over the results of step u.
  mean(u,V){ const B=this.blocks[u>>>SOLVER_STEPS], x=u&SOLVER_STEP_OF, n=B.n[x]; if(!n) return 0; const T=this.to[B.at[x]>>>SOLVER_RESULTS], P=this.p; let sum=0; for(let q=B.at[x]&SOLVER_RESULT_OF,row=B.row[x],end=q+n;q<end;q++,row++) sum+=P[row]*V[T[q]]; return sum; }
  // Whether every result of step u is (all) or one of them is (some) a place that the list marks.
  all(u,mark){ const B=this.blocks[u>>>SOLVER_STEPS], x=u&SOLVER_STEP_OF, n=B.n[x]; if(!n) return true; const T=this.to[B.at[x]>>>SOLVER_RESULTS]; for(let q=B.at[x]&SOLVER_RESULT_OF,end=q+n;q<end;q++) if(!mark[T[q]]) return false; return true; }
  some(u,mark){ const B=this.blocks[u>>>SOLVER_STEPS], x=u&SOLVER_STEP_OF, n=B.n[x]; if(!n) return false; const T=this.to[B.at[x]>>>SOLVER_RESULTS]; for(let q=B.at[x]&SOLVER_RESULT_OF,end=q+n;q<end;q++) if(mark[T[q]]) return true; return false; }
}
// How much a search may keep in such arrays, in bytes: one room for all that belongs to one plan (opts.maxBytes; the page goes by the memory that the computer has). take(n): n
// bytes more. Where there is no room for them SOLVER_FULL is thrown, and the search that wanted them is given up; one that is smaller can still be made. give(n): n bytes
// are free again. SOLVER_ROOM: the limit where nobody has set one. SOLVER_BEGIN: what the empty lists of a search take, and a little more. SOLVER_ITEM, SOLVER_LEVEL_ITEM: about what an item takes in a search without and with levels, solving included.
const SOLVER_FULL=Symbol("full"), SOLVER_ROOM=3*2**30, SOLVER_BEGIN=2**18, SOLVER_ITEM=2000, SOLVER_LEVEL_ITEM=750;
// The room above counts what a search keeps in arrays of numbers. Its items are also kept by name, in the memory that the program itself has for its objects, and that has a limit of its own
// (about 4 GB in a browser). A search that fills it would end the page. So while items are listed, that memory is looked at: where over SOLVER_HEAP of it is in use, the search is given up like one
// that has no room, and a smaller one is made. Where it cannot be measured (solverHeapUse: a function that gives the part in use, set by whoever runs the search outside a browser; in a browser
// performance.memory, which Chromium has), nothing is looked at.
const SOLVER_HEAP=0.9;
function solverHeapShort(){
  try{
    if(typeof solverHeapUse==="function") return solverHeapUse()>SOLVER_HEAP;
    const m=typeof performance!=="undefined" && performance.memory; return !!m && m.jsHeapSizeLimit>0 && m.usedJSHeapSize/m.jsHeapSizeLimit>SOLVER_HEAP;
  }catch(e){ return false; }
}
class SolverRoom{
  constructor(most){ this.most=most>0?most:SOLVER_ROOM; this.used=0; this.peak=0; this.short=false; }
  take(n){ if(this.used+n>this.most){ this.short=true; throw SOLVER_FULL; } this.used+=n; if(this.used>this.peak) this.peak=this.used; }
  give(n){ this.used-=n; }
  // What has been taken since (a number that used had then) is free again.
  back(to){ this.used=Math.min(this.used,to); }
  get left(){ return this.most-this.used; }
  // Is there room for n bytes more? (short: there was none for something that would have been looked at.)
  holds(n){ if(n<=this.left) return true; this.short=true; return false; }
}
// Whole numbers by pairs of whole numbers (not below 0): for the notes of the items, of which there can be many millions. -1: none.
class SolverPairs{
  constructor(room){ this.room=room; this.n=0; this.a=new Int32Array(1024).fill(-1); this.b=new Int32Array(1024); this.v=new Int32Array(1024); room.take(12*1024); }
  at(x,y){ const mask=this.a.length-1; let z=Math.imul(x,0x9E3779B1)^Math.imul(y,0x85EBCA6B); z=(z^z>>>15)&mask; while(this.a[z]>=0 && (this.a[z]!==x || this.b[z]!==y)) z=(z+1)&mask; return z; }
  get(x,y){ const z=this.at(x,y); return this.a[z]<0?-1:this.v[z]; }
  set(x,y,v){
    if(2*(this.n+1)>this.a.length){ const {a,b,v:w}=this, size=2*a.length; this.room.take(12*size); this.a=new Int32Array(size).fill(-1); this.b=new Int32Array(size); this.v=new Int32Array(size); for(let k=0;k<a.length;k++) if(a[k]>=0){ const z=this.at(a[k],b[k]); this.a[z]=a[k]; this.b[z]=b[k]; this.v[z]=w[k]; } this.room.used-=12*a.length; }
    const z=this.at(x,y); if(this.a[z]<0) this.n++; this.a[z]=x; this.b[z]=y; this.v[z]=v;
  }
}
// The same to read only, when all pairs are there, in a third of the room: number i belongs to the pair of of(i), which is x, and y[i]. n: how many numbers, most: above every x.
class SolverFound{
  constructor(room,n,most,of,y){ this.y=y; this.from=new Int32Array(most+1); this.list=new Int32Array(n); room.take(4*(most+1+n)); const {from,list}=this; for(let i=0;i<n;i++) from[of(i)+1]++; for(let x=0;x<most;x++) from[x+1]+=from[x]; const at=from.slice(0,most); for(let i=0;i<n;i++) list[at[of(i)]++]=i; }
  get(x,y){ for(let k=this.from[x],end=this.from[x+1];k<end;k++) if(this.y[this.list[k]]===y) return this.list[k]; return -1; }
}
// Lists of numbers, each kept once: number(list, n) is the number of the first n entries of list, the same for the same numbers in the same order, from 0 on. (In the place of a text of them as a key.)
class SolverLists{
  constructor(){ this.from=new Int32Array(1024); this.n=0; this.pool=new Float64Array(4096); this.words=new Int32Array(this.pool.buffer); this.slots=new Int32Array(2048).fill(-1); }
  hash(at,end){ const W=this.words; let h=end-at; for(let k=2*at,z=2*end;k<z;k+=2) h=Math.imul(h^W[k]^W[k+1]<<7^W[k+1]>>>9,0x9E3779B1)^h>>>15; h^=h>>>16; h=Math.imul(h,0x85EBCA6B); return h^h>>>13; }
  number(list,n){
    const from=this.from[this.n], end=from+n; if(end>this.pool.length){ const wide=new Float64Array(Math.max(end,2*this.pool.length)); wide.set(this.pool.subarray(0,from)); this.pool=wide; this.words=new Int32Array(wide.buffer); }
    const P=this.pool; for(let k=0;k<n;k++) P[from+k]=list[k]; const mask=this.slots.length-1; let z=this.hash(from,end)&mask;
    for(;;){ const i=this.slots[z]; if(i<0) break; const a=this.from[i]; if(this.from[i+1]-a===n){ let k=0; while(k<n && P[a+k]===P[from+k]) k++; if(k===n) return i; } z=(z+1)&mask; }
    const i=this.n++; this.slots[z]=i; if(i+2>this.from.length){ const wide=new Int32Array(2*this.from.length); wide.set(this.from); this.from=wide; } this.from[i+1]=end;
    if(2*this.n>this.slots.length){ const m=2*this.slots.length-1; this.slots=new Int32Array(m+1).fill(-1); for(let j=0;j<this.n;j++){ let y=this.hash(this.from[j],this.from[j+1])&m; while(this.slots[y]>=0) y=(y+1)&m; this.slots[y]=j; } } return i;
  }
}
// The items of a craft that can come up and every step from them (solverListWork). An item is kept as a few numbers (index, SolverItems; keys: their keys, for those who ask for them), and read again when it is looked
// at (stateAt); its steps are in flat arrays (flat), and are objects only for those who ask for them (stepsAt). states, acts: lists that are made as they are read.
// For a search with levels (track) the graph also keeps how its steps are put together (parts): the results of step u are the parts from partOf[u] to partOf[u+1]: with chance p an item (to, not below 0)
// or a draw (to=-1-d) comes, and with it a change c to the unwanted modifiers (changes[c], 0: none; see solverAdd). Draw d is what an orb adds to an item at spot spotOf[d]: with the parts
// from drawOf[d] to drawOf[d+1]. A spot is an item that something is added to; it need not come up by itself. An Exalted Orb is the draw of the item, a Chaos Orb that after each of its
// removals. So whatever a draw comes to is worked out once.
class SolverGraph{
  constructor(own){ Object.assign(this,own); }
  get states(){ return this.keep("states",()=>solverView(this.keys.length,i=>this.stateAt(i))); }
  get acts(){ return this.keep("acts",()=>solverView(this.keys.length,i=>this.stepsAt(i))); }
  keep(name,make){ if(!this.made[name]) this.made[name]=make(); return this.made[name]; }
  stateAt(i){ const {read}=this.made, had=read.get(i); if(had) return had; const s=this.index.stateOf(i); if(read.size>=5000) read.clear(); read.set(i,s); return s; }
  // (On a solution, what it does on the item is the same object as in choice.)
  stepsAt(i){ const {from,count}=this.flat, own=this.taken?this.taken[i]:SOLVER_NONE, list=[]; for(let u=from[i],end=u+count[i];u<end;u++) if(!this.gone || !this.gone[this.flat.entry(u)]) list.push(u===own?this.choice[i]:this.step(i,u)); return list; }
  // Step u of item i as an object, with "nothing has changed" as a result again.
  step(i,u){
    const f=this.flat, m=f.entry(u), again=f.again(u), to=[], p=[]; f.each(u,(j,q)=>{ to.push(j); p.push(q/again); }); if(again>1){ to.push(i); p.push(1-1/again); }
    return new SolverStep(m,Int32Array.from(to),Float64Array.from(p),()=>this.words(i,m,to),u);
  }
  // The results of a step in words, in the order of its items.
  words(i,m,to){ const by=new Map(); for(const [,u,why] of solverMerge(solverOutcomes(this.M,this.stateAt(i),this.menu[m])||[])){ const j=this.index.of(u); by.set(j,by.has(j)?by.get(j)+" / "+why:why); } return to.map(j=>by.get(j)); }
}
// The item that a key stands for (solverKey).
const SOLVER_KEY=/^(.)(\d)(?:(.)(\d+))?\|(\d*)\|(\d*)\|(\d{8})(u\d*|h)?(?:z(\d+))?(?:a(.))?(?:r(\d+))?(?:m(\d{6})(?:\^(\d+))?(?:B(\d+))?)?(?:n(\d+))?(?:w(\d+))?(?:l(\d+))?(?:x(\d))?(Q)?$/;
function solverOfKey(M,key){
  if(key===SOLVER_DEAD) return SOLVER_DEAD; const [,r,pend,os,ol,t,b,n,u,dz,am,rn,mk,up,bm,nq,w,lk,fc,q]=SOLVER_KEY.exec(key), side=x=>x==="p"?"prefix":x==="s"?"suffix":"", s=solverFresh(M);
  s.r=r==="n"?"normal":r==="m"?"magic":"rare"; s.pend=+pend; if(s.pend){ s.os=os==="a"?"any":side(os); s.ol=+ol; } for(let i=0;i<t.length;i++){ const x=+t[i]; s.t[i]=x&1; s.f[i]=x>>1&1; s.c[i]=x>>2&1; } for(let k=0;k<b.length;k++) s.b[k]=+b[k];
  s.j.prefix=+n[0]; s.j.suffix=+n[1]; s.jc.prefix=+n[2]; s.jc.suffix=+n[3]; s.jd.prefix=+n[4]; s.jd.suffix=+n[5]; s.jf.prefix=+n[6]; s.jf.suffix=+n[7]; s.u=!u || u==="h"?0:u==="u"?1:+u.slice(1); s.hd=u==="h"?1:0; s.dz=dz?+dz:0; s.am=am?side(am):""; s.rn=rn?+rn:0;
  if(mk) for(let k=0;k<3;k++){ s.mk.prefix[k]=+mk[k]; s.mk.suffix[k]=+mk[k+3]; } s.up=up?+up:0; s.bm=bm?+bm:0; s.nq=nq?+nq:0; s.w=w?+w:0; s.lk=lk?+lk:0; s.fc=fc?+fc:0; s.q=q?1:0; s.k=key; return s;
}
// Items, each kept once and numbered from 0 on in the order in which they came: the same item is one with the same key (solverKey). In the place of the key stand a few whole numbers that say the same (pack), so a search with
// some million items has no text and no object of them. add(item), of(item): its number (of: undefined where it is not there); stateOf(i): the item again; keys: their keys, made as they are read; get(key): the number of an item
// by its key. What the numbers are, 32 bits each: 0 rarity, how many modifiers an orb owes and from where, and other small things (the two highest bits: fc); 1 the counts of the others, by side; 2 marks; then the wanted modifiers, three bits each;
// the kinds of unwanted ones, four bits each; and u, up, nq, w and lk as they are. (Counts are single digits in the key, too.) load(i) and owe(n, side, level): item i in hand, with n modifiers owed; addHeld() goes on from there.
const SOLVER_ITEMS=12, SOLVER_RARITIES=["normal","magic","rare"], SOLVER_FROM=["any","prefix","suffix"], SOLVER_AM=["","prefix","suffix"];
class SolverItems{
  constructor(M){ this.of_=M.n; this.kinds=M.btypes.length; this.b=3+Math.ceil(this.of_/10); this.last=this.b+Math.ceil(this.kinds/8); this.wide=this.last+5; this.n=0; this.dead=-1; this.held=new Int32Array(this.wide); this.blocks=[]; this.slots=new Int32Array(1024); }
  get size(){ return this.n; }
  get keys(){ return solverView(this.n,i=>solverKey(this.stateOf(i))); }
  pack(s){
    const w=this.held, {t,f,c,b,j,jc,jd,jf}=s, a=s.mk.prefix, z=s.mk.suffix; let x=0, k=3;
    const r=s.r[0];      // (No item without a rarity: that ends here, as it does in solverKey.)
    w[0]=(r==="n"?0:r==="m"?1:2)|(s.pend?s.pend<<2|(s.os==="any"?0:s.os==="prefix"?1:2)<<6|s.ol<<8:0)|(s.u?0:s.hd)<<15|s.q<<16|(s.am?s.am==="prefix"?1:2:0)<<17|s.rn<<19|s.dz<<23|(s.fc||0)<<30;
    w[1]=j.prefix|j.suffix<<4|jc.prefix<<8|jc.suffix<<12|jd.prefix<<16|jd.suffix<<20|jf.prefix<<24|jf.suffix<<28; w[2]=a[0]|a[1]<<4|a[2]<<8|z[0]<<12|z[1]<<16|z[2]<<20|s.bm<<24;
    for(let i=0,n=this.of_,at=0;i<n;i++){ x|=(t[i]|f[i]<<1|c[i]<<2)<<at; at+=3; if(at===30 || i===n-1){ w[k++]=x; x=at=0; } } for(let i=0,n=this.kinds,at=0;i<n;i++){ x|=b[i]<<at; at+=4; if(at===32 || i===n-1){ w[k++]=x; x=at=0; } }
    w[k]=s.u; w[k+1]=s.up; w[k+2]=s.nq; w[k+3]=s.w; w[k+4]=s.lk;
  }
  load(i){ const B=this.blocks[i>>>SOLVER_ITEMS], w=this.held, n=this.wide; for(let k=0,q=(i&2**SOLVER_ITEMS-1)*n;k<n;k++) w[k]=B[q+k]; }
  owe(n,side,level){ this.held[0]=this.held[0]&~0x7ffc|(n?n<<2|(side==="any"?0:side==="prefix"?1:2)<<6|level<<8:0); }
  // (How many modifiers item i owes, and from where; not for a dead one.)
  owes(i){ return i===this.dead?0:this.blocks[i>>>SOLVER_ITEMS][(i&2**SOLVER_ITEMS-1)*this.wide]>>2&15; }
  owesFrom(i){ return SOLVER_FROM[this.blocks[i>>>SOLVER_ITEMS][(i&2**SOLVER_ITEMS-1)*this.wide]>>6&3]; }
  owesLevel(i){ return this.blocks[i>>>SOLVER_ITEMS][(i&2**SOLVER_ITEMS-1)*this.wide]>>8&127; }
  hash(B,q){ let h=0; for(let k=q,end=q+this.wide;k<end;k++) h=Math.imul(h^B[k],0x9E3779B1)^h>>>15; h^=h>>>16; h=Math.imul(h,0x85EBCA6B); return h^h>>>13; }
  // The number of what is in hand, and with put a new one where it is not there (-1 without).
  at(put){
    const w=this.held, n=this.wide, {slots,blocks}=this, mask=slots.length-1; let z=this.hash(w,0)&mask;
    for(;;){ const i=slots[z]-1; if(i<0) break; if(i!==this.dead){ const B=blocks[i>>>SOLVER_ITEMS], q=(i&2**SOLVER_ITEMS-1)*n; let k=0; while(k<n && B[q+k]===w[k]) k++; if(k===n) return i; } z=(z+1)&mask; }
    if(!put) return -1; const i=this.next(); blocks[i>>>SOLVER_ITEMS].set(w,(i&2**SOLVER_ITEMS-1)*n); slots[z]=i+1; if(2*this.n>slots.length) this.widen(); return i;
  }
  next(){ const i=this.n++; if(i>>>SOLVER_ITEMS===this.blocks.length) this.blocks.push(new Int32Array(this.wide<<SOLVER_ITEMS)); return i; }
  widen(){ const mask=2*this.slots.length-1, slots=this.slots=new Int32Array(mask+1); for(let i=0;i<this.n;i++){ if(i===this.dead) continue; let z=this.hash(this.blocks[i>>>SOLVER_ITEMS],(i&2**SOLVER_ITEMS-1)*this.wide)&mask; while(slots[z]) z=(z+1)&mask; slots[z]=i+1; } }
  addHeld(){ return this.at(true); }
  add(s){ if(s===SOLVER_DEAD){ if(this.dead<0) this.dead=this.next(); return this.dead; } this.pack(s); return this.at(true); }
  of(s){ let i=this.dead; if(s!==SOLVER_DEAD){ this.pack(s); i=this.at(false); } return i<0?undefined:i; }
  get(key){ if(key===SOLVER_DEAD) return this.of(key); const m=SOLVER_KEY.exec(key); return m && m[5].length===this.of_ && m[6].length===this.kinds?this.of(solverOfKey({T:new Array(this.of_).fill(0),btypes:new Array(this.kinds).fill(0)},key)):undefined; }
  has(key){ return this.get(key)!==undefined; }
  stateOf(i){
    if(i===this.dead) return SOLVER_DEAD; const B=this.blocks[i>>>SOLVER_ITEMS], q=(i&2**SOLVER_ITEMS-1)*this.wide, h=B[q], n=B[q+1], m=B[q+2], z=q+this.last, t=[], f=[], c=[], b=[];
    for(let k=0,x=q+3;k<this.of_;k++){ const v=B[x+(k/10|0)]>>3*(k%10)&7; t.push(v&1); f.push(v>>1&1); c.push(v>>2); } for(let k=0,x=q+this.b;k<this.kinds;k++) b.push(B[x+(k>>3)]>>4*(k&7)&15);
    return {r:SOLVER_RARITIES[h&3],pend:h>>2&15,os:SOLVER_FROM[h>>6&3],ol:h>>8&127,u:B[z],hd:h>>15&1,am:SOLVER_AM[h>>17&3],rn:h>>19&15,t,f,c,b,j:{prefix:n&15,suffix:n>>4&15},jc:{prefix:n>>8&15,suffix:n>>12&15},jd:{prefix:n>>16&15,suffix:n>>20&15},jf:{prefix:n>>24&15,suffix:n>>28&15},
      mk:{prefix:[m&15,m>>4&15,m>>8&15],suffix:[m>>12&15,m>>16&15,m>>20&15]},up:B[z+1],bm:m>>24&15,nq:B[z+2],q:h>>16&1,w:B[z+3],lk:B[z+4],dz:h>>23&127,fc:h>>30&3};
  }
}
// Sums of chances by place, in the order in which the places come up: put(place, chance) returns which one of them it is, first whether it had not come yet. to, p: the places and their sums, n of them.
class SolverSums{
  constructor(){ this.n=0; this.to=[]; this.p=[]; this.where=new Int32Array(1024); }
  put(j,p){ if(j>=this.where.length){ const wide=new Int32Array(Math.max(j+1,2*this.where.length)); wide.set(this.where); this.where=wide; } const k=this.where[j]; if(k){ this.p[k-1]+=p; return k-1; } const n=this.n++; this.to[n]=j; this.p[n]=p; this.where[j]=n+1; return n; }
  of(j){ const k=j<this.where.length?this.where[j]:0; return k?this.p[k-1]:0; }
  clear(){ for(let k=0;k<this.n;k++) this.where[this.to[k]]=0; this.n=0; }
}
// A list of numbers that grows. (Twice as long each time: only for lists that stay small against the steps.)
class SolverList{
  constructor(Kind,room){ this.room=room; this.n=0; this.of=new Kind(1024); room.take(this.of.byteLength); }
  push(x){ if(this.n===this.of.length) this.wider(); this.of[this.n]=x; return this.n++; }
  wider(){ const had=this.of, wide=new had.constructor(2*had.length); this.room.take(had.byteLength); wide.set(had); this.of=wide; }
  // Room for k more, which the caller writes itself: from where on.
  more(k){ while(this.n+k>this.of.length) this.wider(); const at=this.n; this.n+=k; return at; }
}
function* solverListWork(C,opts){
  const league=C.league||"challenge", maxStates=opts.maxStates||Infinity, maxMarks=Math.min(solverSlots(C),opts.maxMarks==null?Infinity:opts.maxMarks);      // (as many as the item holds modifiers: no limit)
  // A tool with no price at all is left out: the engine would count it at a rough guess (2 ex for an omen that may
  // cost a thousand, nothing for an orb), and a plan cannot be ranked on that. opts.guessed: true keeps such tools
  // in; the plan then says that it is not reliable. leftOut names what was left out, so the user can enter a price.
  const priced=k=>k===NEW_BASE || k===SAME_ITEM || priceSource(keyName(k).name)!=="guess", leftOut=new Set(), whittles=[];
  const gives=craftMenu(C).filter(a=>(a.kind==="essence_upgrade"||a.kind==="essence_replace") && a.output && Object.keys(a.ledger).every(k=>toolAvailable(k,league) && (opts.guessed || priced(k)))).map(a=>a.output);
  const lifter=craftMenu(C).find(a=>a.kind==="mark" && a.grade==="upgrading");
  const catalyst=craftMenu(C).find(a=>a.kind==="quality"), fluxes=craftMenu(C).filter(a=>a.kind==="flux"), usable=a=>!!a && Object.keys(a.ledger).every(k=>toolAvailable(k,league) && (opts.guessed || priced(k)));
  // (opts.flux: false leaves them out; "few": only those that make a wanted resistance, and no essence that gives another one. For a search that has no room for all: solverPlanWork.)
  const resists=new Set(C.targets.flatMap(t=>{ const f=t.des?null:fluxOf(C.base,t); return f?[f.element]:[]; }));
  const M=solverModel(C,{lifts:maxMarks>0 && !!lifter && Object.keys(lifter.ledger).every(k=>opts.guessed || priced(k)),quality:usable(catalyst),flux:opts.flux===false?[]:fluxes.filter(a=>usable(a) && (opts.flux!=="few" || resists.has(a.to))).map(a=>a.to),gives:opts.flux==="few"?[]:gives}); M.maxMarks=maxMarks;
  // Fluxes are steps of a craft that wants an ordinary resistance (M.flux); of one without a price only those are named that make a wanted one.
  const fluxed=M.flux?opts.flux==="few"?"few":true:opts.flux===false && resists.size && fluxes.some(usable)?false:null;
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
    if(a.kind==="flux" && !(resists.size && (M.flux && opts.flux!=="few" || resists.has(a.to)) && opts.flux!==false && !(C.either||[]).length)) return false;
    if(a.kind==="desecrate" && !solverBoneFits(M,a)) return false;
    if(a.kind==="annul" && a.side==="des" && !M.des && !C.start.mods.some(m=>m.des)) return false;
    // A Forgemark of a grade this item's level does not take is no step, and is not named as left out.
    // A Bloodvial is a step only for a craft that is after one of its Bloodforged modifiers.
    if(a.kind==="mark" && a.grade===BLOOD && !(M.blood && M.blood.vials.some(v=>v.tool===a.tool))) return false;
    if(a.kind==="mark"){ const g=MARK_GRADES[a.grade]; if(g.maxItemLvl!=null && a.tool!==MARK_TOOLS.jewel.plain && M.ilvl>g.maxItemLvl || M.ilvl<g.minLvl) return false;
      if(a.grade==="upgrading" && !M.T.some(t=>!t.des && (targetUpgradable(C,t.flat) || targetLockable(C,t.flat)))) return false; }      // no wanted modifier it could be put on
    // Essence of the Abyss serves the bone that follows it: only in a craft that is after a desecrated modifier. Its Mark
    // adds to the items to work out, so a search that grows too large is made again without it (opts.abyss: false).
    if(a.abyss && !M.des) return false;
    if(a.abyss && opts.abyss===false) return false;
    const turns=solverFluxGiven(M,a); const essence=a.kind==="essence_upgrade"||a.kind==="essence_replace", missing=Object.keys(a.ledger).filter(k=>!priced(k));
    if(missing.length && !opts.guessed){
      // Essences are listed only when they could give a target: the others are of no use to this craft anyway.
      if(!essence || a.abyss || turns || M.T.some(t=>t.id===a.targetId)) missing.forEach(k=>leftOut.add(keyName(k).name));
      return false;
    }
    if(a.abyss) return true;
    // An essence or alloy is a step only where it gives a wanted modifier (any other has no result in any position).
    // On a Rare item the step is the game's own, with its random removal; the tested strategies' "only when exactly
    // one modifier can be hit" is the same step in the positions where it applies.
    // (Or one that a Flux can turn into a wanted one.)
    if(essence && !turns && !M.T.some(t=>t.id===a.targetId && solverRecipe(t,a))) return false;
    return !(a.kind==="essence_replace" && !a.random);
  });
  // A Forgemark is one step per class of modifier it can replace (the rule functions' menu holds the grades only),
  // and the Reforge is a step only where a mark is.
  // (A Bloodvial goes on a suffix that is not wanted. It is a step even where the search allows no Forgemark.)
  const forge=a=>a.kind==="mark" && a.grade!==BLOOD, vial=a=>a.kind==="mark" && a.grade===BLOOD;
  const marks=M.maxMarks>0 && offered.some(forge), bled=offered.some(vial), classes=marks||bled?solverMarkClasses(M):[];
  const onSuffix=c=>c.cls.j==="suffix" || c.cls.b!=null && M.btypes[c.cls.b].side==="suffix";
  const menu=offered.filter(a=>(a.kind!=="reforge"||marks||bled) && (!forge(a)||marks)).flatMap(a=>a.kind!=="mark"?[a]:vial(a)?classes.filter(onSuffix).map(c=>Object.assign({},a,c)):classes.filter(c=>solverLifts(c)===(a.grade==="upgrading")).map(c=>Object.assign({},a,c)));
  // (made: a wanted modifier can come from an essence in this craft, or is there as one: see solverLines.)
  M.T.forEach((t,i)=>{ t.made=!t.des && (M.flux && M.flux.of[i] && M.flux.of[i].ck.length && M.flux.crafted || menu.some(a=>(a.kind==="essence_upgrade"||a.kind==="essence_replace") && !a.abyss && a.targetId===t.id) || C.start.mods.some(m=>m.crafted && simSatisfies(m,t.flat))); });
  // (marks: how many Forgemarks per item this search allows, or null when no mark is a step of it. As many as the item holds modifiers, solverSlots: no limit.)
  const marksPerItem=marks?M.maxMarks:offered.some(forge)?0:null;
  // (abyss: whether Essence of the Abyss is a step of this search; false when it was left out for size.)
  const abyss=menu.some(a=>a.abyss)?true:opts.abyss===false?false:null;
  if(opts.count) return {size:solverSize(M,menu),marksPerItem,abyss,fluxed};      // (only how large it would be)
  // With the omen in reach the graph also keeps how its steps are put together, for the search with levels (parts, see SolverGraph).
  M.track=whittles.length>0 && opts.levels!==false;
  const room=opts.room||new SolverRoom(opts.maxBytes); if(!room.holds(SOLVER_BEGIN)) return {C,M,menu,limited:"memory",positions:0,leftOut:[...leftOut].sort(),marksPerItem,abyss}; const flat=new SolverFlat(room), index=new SolverItems(M), done=new SolverList(Uint8Array,room), through=new SolverList(Uint8Array,room), leftOutNames=()=>[...leftOut].sort();
  // (maxMs can be a function of what this search has in it: a search that can be made with less in it gets less time, see solverPlanOf. Where
  // that is so, smaller, it is given up as soon as it is plain that it takes far too long: by its pace so far and by its size, solverSize.)
  const clock=opts.now||Date.now, maxMs=typeof opts.maxMs==="function"?opts.maxMs({marksPerItem,abyss}):opts.maxMs, began=clock(), until=maxMs>0?began+maxMs:Infinity;
  const size=opts.smaller && opts.smaller({marksPerItem,abyss})?solverSize(M,menu):null; let seen=0; const none=why=>({C,M,menu,limited:why,positions:0,leftOut:leftOutNames(),marksPerItem,abyss}); if(size && size.items>(maxMs>0?1:2)*SOLVER_SIZE_OFF*maxStates) return none("size"); if(size && !room.holds(size.items*SOLVER_ITEM/SOLVER_SIZE_OFF)) return none("memory");
  // The items. queue: those whose steps are still to be worked out, the latest first. (The numbers of the items, and so the choice between steps of the same cost, go by that.)
  const queue=[], owing=[]; let limited=false, visited=0, ordinary=0;
  const came=(i,owes,dead)=>{ if(i<done.n) return i; room.take(120); done.push(0); through.push(owes?1:0); queue.push(i); if(dead || !owes) ordinary++; return i; }, add=u=>u===SOLVER_DEAD?came(index.add(u),false,true):came(index.add(u),u.pend>0,false);
  // The changes to the unwanted modifiers that come with results, each kept once. (0: none.)
  const changes=[null], byNumber=new Map(), byText=new Map(), change=c=>{ if(!c) return 0; const plain=c.i!=null && c.key!=null && !c.from && c.o==null && !c.z && !c.best && !c.turn, k=plain?c.i*2**23+c.key:JSON.stringify(c), had=plain?byNumber:byText; let n=had.get(k); if(n==null){ n=changes.length; changes.push(c); had.set(k,n); } return n; };
  const part=M.track?{of:new SolverList(Uint32Array,room),n:new SolverList(Uint16Array,room),to:new SolverList(Int32Array,room),p:new SolverList(Float64Array,room),c:new SolverList(Uint32Array,room)}:null;
  // The draws: what an orb adds to an item, worked out once per item, side and minimum level.
  const spots=new SolverItems(M), per=3*M.levels.length, spotDraw=new SolverList(Int32Array,room), draw={of:new SolverList(Uint32Array,room),spot:new SolverList(Uint32Array,room),to:new SolverList(Int32Array,room),p:new SolverList(Float64Array,room),c:new SolverList(Uint32Array,room)}, added=new SolverSums();
  const spot=w=>{ if(w*per===spotDraw.n){ room.take(120); for(let x=0;x<per;x++) spotDraw.push(-1); } return w; };
  // (w: the spot; make: a function that gives the item, asked only where the draw is new.)
  const drawn=(w,side,L,make)=>{
    const at=w*per+(side==="any"?0:side==="prefix"?1:2)*M.levels.length+M.levels.indexOf(L); if(spotDraw.of[at]!==-1) return spotDraw.of[at];
    const raw=solverAdd(M,make(),side==="any"?M.sides:[side],L,"rare"); if(!raw) return spotDraw.of[at]=-2;
    merged(raw,added); const d=draw.of.push(draw.to.n); draw.spot.push(w); const n=added.n, at_=draw.to.more(n); draw.p.more(n); if(M.track) draw.c.more(n); const T=draw.to.of, P=draw.p.of, Q=draw.c.of; for(let k=0;k<n;k++){ T[at_+k]=added.to[k]; P[at_+k]=added.p[k]; if(M.track) Q[at_+k]=change(with_[k]); } added.clear(); return spotDraw.of[at]=d;
  };
  // Results of a rule function by item, as solverMerge puts them together, without the words: sums, and with_ the change that comes with each.
  const with_=[], merged=(raw,sums)=>{ for(const [p,u,,c] of raw){ const had=sums.n, j=add(u), k=j<sums.where.length && sums.where[j]?sums.where[j]-1:-1; if(k<0){ sums.put(j,p); with_[had]=c||null; continue; } const e=with_[k]; if(c && e && c.i!=null && e.i===c.i) with_[k]=solverBoth(e,sums.p[k],c,p); sums.p[k]+=p; } };
  // The steps of one item, gathered until all are there: sums of chances by item, in the order in which they come up.
  // (parts: an item or a draw, its chance and its change, one after another. A step that never changes anything leads to the item itself.)
  const sum=new SolverSums(), own=[], ownTo=[], ownP=[], partTo=[], partP=[], partC=[]; let used=0, parted=0, partFrom=0; const piece=(t,p,c)=>{ if(part){ partTo[parted]=t; partP[parted]=p; partC[parted++]=c; } };
  const shut=(i,m)=>{ const stay=sum.of(i), stuck=stay>=1-1e-12, again=stuck||!stay?1:1/(1-stay), from=used; if(stuck){ ownTo[used]=i; ownP[used++]=1; } else for(let k=0;k<sum.n;k++) if(sum.to[k]!==i){ ownTo[used]=sum.to[k]; ownP[used++]=stay?sum.p[k]*again:sum.p[k]; } sum.clear(); own.push(m,from,used-from,again,partFrom,parted-partFrom); partFrom=parted; };
  const write=i=>{ flat.open(i,own.length/6); for(let e=0;e<own.length;e+=6){ const u=flat.add(own[e],ownTo,ownP,own[e+1],own[e+2],own[e+3]); if(part){ while(part.of.n<u){ part.of.push(0); part.n.push(0); } part.of.push(part.to.n); part.n.push(own[e+5]); const x=own[e+4], k=own[e+5], at=part.to.more(k); part.p.more(k); part.c.more(k); const T=part.to.of, P=part.p.of, Q=part.c.of; for(let y=0;y<k;y++){ T[at+y]=partTo[x+y]; P[at+y]=partP[x+y]; Q[at+y]=partC[x+y]; } } } own.length=0; used=parted=partFrom=0; };
  const direct=(i,m,raw)=>{ merged(raw,sum); if(part) for(let k=0;k<sum.n;k++) piece(sum.to[k],sum.p[k],change(with_[k])); shut(i,m); };
  const eachOf=(d,q)=>{ const T=draw.to.of, P=draw.p.of; for(let x=draw.of.of[d],end=d+1<draw.of.n?draw.of.of[d+1]:draw.to.n;x<end;x++) sum.put(T[x],q===1?P[x]:q*P[x]); };
  const ofDraw=(i,m,d)=>{ eachOf(d,1); piece(-1-d,1,0); shut(i,m); };
  // Omen of Greater Exaltation. Its first modifier is drawn exactly like that of the same Exalted Orb without the
  // omen, so the step is made from that one (twin): same chances, each result with one more modifier owed. A position
  // that owes one modifier has a single step, and that is the draw of the item underneath, without a price.
  // Such positions are many (one per item, side and level) and cost next to nothing. The number of positions that is
  // reported, and held against the limit, is that of the items between steps: those that owe nothing.
  const twin=new Map(), rollAt=menu.findIndex(a=>a.kind==="roll");
  menu.forEach((a,m)=>{ if(a.kind==="exalt" && !a.two){ const m2=menu.findIndex(b=>b.kind==="exalt" && b.two && b.orb===a.orb && b.side===a.side); if(m2>=0) twin.set(m,m2); } });
  const begin=solverPosition(M,craftStart(C)); let start=0;
  try{
    start=add(begin);
    for(;;){
      while(queue.length){
        const i=queue.pop(), s=index.stateOf(i);
        if(s!==SOLVER_DEAD && solverDone(M,s)){ done.of[i]=1; continue; }
        if(s!==SOLVER_DEAD && s.pend===1 && rollAt>=0){ owing.push(i); continue; }
        const limits=s===SOLVER_DEAD?null:craftLimits(solverCap(M,s),"rare"), plain=s!==SOLVER_DEAD && s.r==="rare" && !s.pend && !solverMarked(s) && !s.q, removals=new Map(), itself=()=>s; let w=-1;
        for(let m=0;m<menu.length;m++){
          const a=menu[m], m2=twin.get(m);
          if(a.kind==="exalt" && a.two) continue;                        // made from its twin, just below
          if(plain && a.kind==="exalt" && C.itemLvl>=a.minLvl){
            if(w<0) w=spot(spots.add(s)); const d=drawn(w,a.side,a.minLvl,itself); if(d<0) continue; ofDraw(i,m,d);
            if(m2!=null && (a.side==="any"?["prefix","suffix"]:[a.side]).reduce((n,x)=>n+limits[x]-solverCount(M,s,x),0)>=2){
              for(let x=draw.of.of[d],end=d+1<draw.of.n?draw.of.of[d+1]:draw.to.n;x<end;x++){ let t=draw.to.of[x]; const p=draw.p.of[x]; if(t!==index.dead){ index.load(t); index.owe(1,a.side,a.minLvl); t=came(index.addHeld(),true,false); } sum.put(t,p); piece(t,p,part?draw.c.of[x]:0); } shut(i,m2); }
          } else if(plain && a.kind==="chaos" && C.itemLvl>=a.minLvl){
            // (What a removal leaves is the same for every such orb: {the chance, the item, the change, its spot once something has been added to it}.)
            let less=removals.get(a.removal); if(less===undefined){ less=solverRemove(M,s,a.removal==="any"?M.sides:[a.removal]); if(less) less=less.map(([p,u,,c])=>({p,u,c,w:-1,make:()=>u})); removals.set(a.removal,less); } if(!less) continue; let whole=true;
            for(const e of less){ if(e.u===SOLVER_DEAD){ const j=add(e.u); sum.put(j,e.p); piece(j,e.p,change(e.c)); continue; } if(e.w<0) e.w=spot(spots.add(e.u)); const d=drawn(e.w,"any",a.minLvl,e.make); if(d<0){ whole=false; break; } eachOf(d,e.p); piece(-1-d,e.p,change(e.c)); }
            if(whole) shut(i,m); else{ sum.clear(); parted=partFrom; }
          } else { const raw=solverOutcomes(M,s,a); if(raw) direct(i,m,raw); }
        }
        write(i); if(s===SOLVER_DEAD || !s.pend) seen+=s!==SOLVER_DEAD && solverMarked(s)?SOLVER_SIZE_MARKED:1;
        // Too many positions, or too long (opts.maxMs): nothing is claimed about such a craft.
        if(ordinary>maxStates){ limited="positions"; break; }
        if((++visited&127)===0){ yield {what:"list",done:ordinary,of:opts.about}; if((visited&4095)===0 && solverHeapShort()){ room.short=true; throw SOLVER_FULL; } const at=clock(); if(at>=until){ limited="time"; break; } const part=maxMs>0?(at-began)/maxMs:0; if(size && part>=SOLVER_SIZE_AFTER[0] && part*size.work>seen*(part<SOLVER_SIZE_AFTER[1]?SOLVER_SIZE_OFF:SOLVER_SIZE_SURE)){ limited="size"; break; } }
      }
      if(limited || !owing.length) break;
      for(const i of owing.splice(0)){ index.load(i); index.owe(0); spots.held.set(index.held); const w=spot(spots.addHeld()), d=drawn(w,index.owesFrom(i),index.owesLevel(i),()=>spots.stateOf(w)); if(d>=0) ofDraw(i,rollAt,d); write(i); if((++visited&1023)===0) yield {what:"list",done:ordinary,of:opts.about}; }
    }
  }catch(e){ if(e!==SOLVER_FULL) throw e; limited="memory"; }
  const pace=(clock()-began)/Math.max(1,seen);                     // (how long it took for one item of the count, solverSize, in milliseconds)
  if(limited && (opts.smaller || limited==="memory")) return {C,M,menu,limited,positions:ordinary,leftOut:leftOutNames(),marksPerItem,abyss,pace};      // (nobody wants the rest of it, and where the room has ended the last steps are not whole)
  flat.place(index.n); flat.close(); const over=done.of.slice(0,index.n), pass=through.of.slice(0,index.n), {safe,first}=yield* solverSafeWork(flat,over,null,null,false);
  // first[i]: for every position with a certain finish, a step that stays among such positions and can get closer
  // to a finished item. Following these steps is a plan that finishes for certain; the solver starts from it.
  // (through: positions that only pass on. They owe a modifier, so their one step is forced and free.)
  if(part) part.of.push(part.to.n); draw.of.push(draw.to.n);
  return new SolverGraph({C,M,menu,keys:index.keys,index,flat,done:over,safe,first,start,limited,through:pass,positions:ordinary,leftOut:leftOutNames(),whittles,marksPerItem,abyss,fluxed,pace,room,gone:null,
    parts:part?{of:part.of.of,n:part.n.of,to:part.to.of,p:part.p.of,c:part.c.of,changes,spots,per,spotDraw:spotDraw.of,drawOf:draw.of.of,drawSpot:draw.spot.of,drawTo:draw.to.of,drawP:draw.p.of,drawC:draw.c.of}:null,made:{read:new Map()}});
}
// From which places can the craft be finished for certain? Shrink the set until every place in it has a
// step that stays inside it and can make progress. (A graph computation; no numbers.) given: only these count; gone: entries of the menu that are not used; down: the places from the last to
// the first. more: further steps of the places, {from, count} (solverBoundWork). first: for each such place the step that was found.
function* solverSafeWork(flat,done,given,gone,down,more){ return yield* (solverCore?solverCore.safe:solverSafePlacesWork)(flat,done,given,gone,down,more); }
function* solverSafePlacesWork(flat,done,given,gone,down,more){
  const N=flat.places, {from,count}=flat, first=new Uint32Array(N).fill(SOLVER_NONE); let safe=given||new Uint8Array(N).fill(1), looks=0;
  for(;;){
    const reach=new Uint8Array(N); for(let i=0;i<N;i++) if(done[i] && safe[i]) reach[i]=1; first.fill(SOLVER_NONE);
    for(let grew=true;grew;){ grew=false;
      for(let n=0;n<N;n++){ const i=down?N-1-n:n; if((++looks&131071)===0) yield {what:"solve"}; if(reach[i]||!safe[i]) continue;
        for(let part=0;part<(more?2:1) && !reach[i];part++) for(let u=part?more.from[i]:from[i],end=u+(part?more.count[i]:count[i]);u<end;u++) if(!(gone && gone[flat.entry(u)]) && flat.some(u,reach) && flat.all(u,safe)){ reach[i]=1; first[i]=u; grew=true; break; } } }
    let same=true; for(let i=0;i<N;i++) if(safe[i]!==reach[i]){ same=false; break; }
    if(same) return {safe:reach,first}; safe=reach;
  }
}
// The tools that make a search large and that it can do without. Each multiplies the items, for it leaves something on them.
// (A Bloodvial stays, and so does the Reforge: the craft has no other way to a Bloodforged modifier.)
const SOLVER_LARGE={Forgemarks:a=>a.kind==="mark" && a.grade!==BLOOD,runes:a=>a.kind==="socket","Essence of the Abyss":solverOnMark};
// Which of them does the plan R of the graph G use, from its start on?
function solverUses(G,R){
  const used=new Set(), {flat}=G, seen=new Uint8Array(flat.places), queue=[G.start], entries=new Set(); seen[G.start]=1;
  while(queue.length){ const u=R.taken[queue.pop()]; if(u===SOLVER_NONE) continue; entries.add(flat.entry(u)); flat.each(u,j=>{ if(!seen[j]){ seen[j]=1; queue.push(j); } }); }
  for(const m of entries) for(const n in SOLVER_LARGE) if(SOLVER_LARGE[n](G.menu[m])) used.add(n); return used;
}
// Every step (entry of the menu) that a plan takes on the items it can come to.
function solverEntries(R){
  const {flat,taken}=R, seen=new Uint8Array(flat.places), queue=[R.start], used=new Set(); seen[R.start]=1;
  while(queue.length){ const u=taken[queue.pop()]; if(u===SOLVER_NONE) continue; used.add(flat.entry(u)); flat.each(u,j=>{ if(!seen[j]){ seen[j]=1; queue.push(j); } }); } return [...used].map(m=>R.menu[m]);
}
// The graph G without some of them (names): the same items under the same numbers and the same steps, but for those of these tools (gone). Of the items only those count that come
// up without them. Nothing has to be listed again. whole: G.
function solverWithout(G,names){
  const {flat}=G, gone=Uint8Array.from(G.menu,a=>names.some(n=>SOLVER_LARGE[n](a))?1:0), seen=new Uint8Array(flat.places), queue=[G.start]; seen[G.start]=1; let positions=0;
  while(queue.length){ const i=queue.pop(); if(!G.through[i]) positions++; for(let u=flat.from[i],end=u+flat.count[i];u<end;u++) if(!gone[flat.entry(u)]) flat.each(u,j=>{ if(!seen[j]){ seen[j]=1; queue.push(j); } }); }
  return Object.assign(Object.create(SolverGraph.prototype),G,solverRun(solverSafeWork(flat,G.done,seen.slice(),gone,false)),{gone,seen,positions,without:names,whole:G,made:{read:G.made.read}});
}
// The solution R of a search as the start for one on the graph Q: its steps on the items that both have, as long as they lead to such items only (elsewhere
// none: the solving begins there with steps that lead to an end for certain). So where Q has every step of R, the search on it begins with a plan that costs what R does. Q can be R's own
// graph without some tools, or the graph of a search that has more in it: with another menu, and with other kinds of unwanted modifiers.
function solverCarry(Q,R){
  const {flat}=Q, N=flat.places, bad=new Uint8Array(N), had=Q.flat===R.flat?i=>{ const u=R.taken[i]; return u===SOLVER_NONE || Q.gone && Q.gone[flat.entry(u)]?SOLVER_NONE:u; }:solverStepsOf(Q,R), taken=new Uint32Array(N).fill(SOLVER_NONE);
  // (Who leads to an item, in lists of their own: how many first, then who.)
  const into=new Uint32Array(N+1), queue=[], out=i=>{ if(!bad[i]){ bad[i]=1; queue.push(i); } }; for(let i=0;i<N;i++){ if(!Q.safe[i]){ out(i); continue; } if(Q.done[i]) continue; const u=had(i); if(u===SOLVER_NONE){ out(i); continue; } taken[i]=u; flat.each(u,j=>{ into[j+1]++; }); }
  for(let i=0;i<N;i++) into[i+1]+=into[i]; const at=into.slice(0,N), who=new Uint32Array(into[N]); for(let i=0;i<N;i++) if(taken[i]!==SOLVER_NONE) flat.each(taken[i],j=>{ who[at[j]++]=i; });
  while(queue.length){ const j=queue.pop(); for(let k=into[j];k<into[j+1];k++) out(who[k]); } for(let i=0;i<N;i++) if(bad[i]) taken[i]=SOLVER_NONE; return {flat,taken};
}
// i => the number of the step of Q that does on item i what R does there (SOLVER_NONE: R does not know the item, or Q has no such step).
function solverStepsOf(Q,R){
  const M=Q.M, M0=R.M, {flat}=Q, kind=b=>[b.side,b.mask.join(),b.flag,b.name||"",b.group].join("|"), at=new Map(M0.btypes.map((b,k)=>[kind(b),k])), kinds=M.btypes.map(b=>at.has(kind(b))?at.get(kind(b)):-1);
  const entry=new Map(Q.menu.map((a,m)=>[JSON.stringify(a),m])), menu=R.menu.map(a=>{ const m=entry.get(JSON.stringify(a)); return m==null?-1:m; });
  const found=(i,j)=>{ const u=j==null?SOLVER_NONE:R.taken[j], m=u===SOLVER_NONE?-1:menu[R.flat.entry(u)]; if(m>=0) for(let x=flat.from[i],end=x+flat.count[i];x<end;x++) if(flat.entry(x)===m) return x; return SOLVER_NONE; };
  return i=>{
    const s=Q.index.stateOf(i); if(s===SOLVER_DEAD) return found(i,R.index.of(s));
    const b=new Array(M0.btypes.length).fill(0); for(let k=0;k<kinds.length;k++) if(s.b[k]){ if(kinds[k]<0) return SOLVER_NONE; b[kinds[k]]+=s.b[k]; }
    s.b=b; s.c=s.c.map((x,k)=>s.t[k] && M0.T[k].either?1:x); return found(i,R.index.of(s)); };
}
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
  const fresh=menu.some(a=>a.kind==="restart"), bound=i=>T[i].lost && !fresh, kept=T.some((t,i)=>bound(i) && start.f[i]), orb=!kept && menu.some(a=>a.kind==="fracture"), abyss=menu.some(a=>a.abyss), grades=new Set(menu.filter(a=>a.kind==="mark" && a.grade!==BLOOD).map(a=>a.grade)).size, marks=grades && !kept?M.maxMarks:0,
    vials=kept?0:new Set(menu.filter(a=>a.kind==="mark" && a.grade===BLOOD).map(a=>a.tool)).size;
  const hidden=!!M.des && menu.some(a=>a.kind==="desecrate"), des=hidden || sides.some(x=>start.jd[x]) || start.dz>0, locked=start.f.reduce((n,x)=>n+x,start.jf.prefix+start.jf.suffix);
  // The ways to fill a side: a list of [slots taken, fractured, crafted, desecrated, how many ways]. Everything that can be on it is a choice of its own.
  // (sole: only a wanted modifier that has to be fractured is ever a fractured one on an item that can still be finished, where no mark can bring several.)
  const sole=M.locks && !marks && !vials && !locked;
  const fill=(x,slots,most,crafted)=>{ let ways=[[0,0,0,0,1]];
    const choose=options=>{ const sum=new Map(); for(const w of ways) for(const o of options){ const n=w[0]+o[0], f=w[1]+o[1], c=w[2]+o[2], d=w[3]+o[3]; if(n>slots || f>most || c>crafted || d>1) continue; const k=n+16*f+256*c+4096*d; sum.set(k,(sum.get(k)||0)+w[4]*o[4]); } ways=[...sum].map(([k,q])=>[k&15,k>>4&15,k>>8&15,k>>12,q]); };
    const none=[0,0,0,0,1], can=k=>M.bw[k][0]>0 || start.b[k]>0, as=b=>[1,0,b.flag==="c"?1:0,b.flag==="d"?1:0,1], upTo=(n,one)=>[...Array(n+1)].map((_,k)=>[...one.map(v=>k*v),1]);
    T.forEach((t,i)=>{ if(t.side!==x) return; const options=bound(i)?[]:[none];
      if(t.des){ if(des) options.push([1,0,0,1,1]); }
      else if(t.blood){ if(most>0) options.push([1,1,0,0,1]); }      // (it only comes fractured)
      else { const has=M.hit[i][0]>0 || start.t[i] && !start.c[i], from=gives.has(t.id) || start.c[i], rolls=has || t.either && from, made=from && !t.either;
        // (loose: it can also be there at a tier that has the value asked for only with the quality of the catalysts.)
        const loose=M.flux && M.flux.of[i]?Math.max(1,M.flux.of[i].good.length):M.hitQ[i][0]>0 || start.nq>>i&1?2:1; for(const f of bound(i) && start.f[i]?[1]:most>0 && !(sole && !t.mustLock)?[0,1]:[0]){ if(rolls) options.push([1,f,0,0,loose]); if(made && !(f && !orb && !start.f[i])) options.push([1,f,1,0,t.essU.concat(t.essR).some(r=>r.ti<=t.strict) && t.essU.concat(t.essR).some(r=>r.ti>t.strict)?2:1]); }
        if(des && (M.des && M.des.at[i]>=0 || start.dz===i+1)) options.push([1,0,0,1,1]);      // (as the desecrated one)
        if(!bound(i)) btypes.forEach((b,k)=>{ if(b.side===x && b.mask[0]===i && (can(k) || k===t.lowType && M.low[i][0]>0)) options.push(as(b)); }); }
      choose(options); });
    // (Of a family that Fluxes follow one at most is there: of any class, crafted where an essence gives one, or fractured for good.)
    if(M.flux) for(const f of M.flux.fams) if(f.side===x && f.i<0 && !(f.mask.length && T[f.mask[0]].side===x)) choose([none,...f.k.filter((k,c)=>f.e==="chaos" || M.flux.fams.some(g=>g.line===f.line && g.e!=="chaos" && g.cls[c].w[0]>0) || start.b[k]).map(k=>as(btypes[k])),...f.ck.filter(k=>k!=null).map(k=>as(btypes[k])),...(M.leftovers && most>0 && !sole && !f.go?[[1,1,0,0,1]]:[])]);
    btypes.forEach((b,k)=>{ if(b.side===x && can(k) && !(b.flux && M.flux.fams[b.flux.at].i<0) && !(b.mask.length && T[b.mask[0]].side===x)) choose(b.flag==="x"?upTo(start.b[k],[1,0,0,0]):[none,as(b)]); });      // (x: ones of the starting item that nobody can name; there can be several)
    if(M.junk[0][x]>0 || start.j[x]) choose(upTo(slots,[1,0,0,0])); if(start.jc[x]) choose(upTo(start.jc[x],[1,0,1,0])); if(M.leftovers && most>0 && !sole) choose(upTo(most,[1,1,0,0]));
    // (A desecrated modifier that nobody asked for, and on the side of the wanted one a hidden one that can be it. The Mark of the Abyssal Lord counts as
    // one of them: a bone takes its place, and it never stands next to one.)
    if(des) choose([none,[1,0,0,1,1+(hidden?new Set(menu.filter(a=>a.kind==="desecrate").map(a=>solverBoneCan(M,a,x)).filter(Boolean)).size:0)]]); if(abyss) choose([none,[1,0,1,1,1]]); return ways; };
  let plain=0, marked=0; for(const cap of M.capOf) if(cap){ const slots=craftLimits(cap,"rare"), crafted=craftedCap(cap);
    const items=(most,put)=>{ const [a,b]=sides.map(x=>fill(x,slots[x],most,crafted)); let n=0; for(const u of a) for(const v of b) if(u[1]+v[1]<=most && u[2]+v[2]<=crafted && u[3]+v[3]<=1) n+=u[4]*v[4]*put(slots.prefix-u[0],slots.suffix-v[0]); return n; };
    plain+=items(Math.max(orb?1:0,locked,marks,vials?1:0),()=>1);
    // (With Forgemarks on it: no fractured modifier, and marks in the slots that are free, as many as the search allows: on each side
    // any number of each grade. A Bloodmark in the place of a suffix, alone or beside Forgemarks.)
    const some=k=>{ let n=1; for(let i=1;i<=k;i++) n=n*(grades+i-1)/i; return n; }, ways=(p,s)=>{ let n=0; for(let i=0;i<=p;i++) for(let j=0;j<=s;j++) if(i+j>0 && i+j<=marks) n+=some(i)*some(j); return n; };
    if((marks>0 || vials) && (!locked || fresh)) marked+=items(0,(p,s)=>ways(p,s)+(s>0?vials*(1+ways(p,s-1)):0)); }
  return {items:plain+marked,work:plain+SOLVER_SIZE_MARKED*marked};
}
// ---------- the search with levels ----------
// A graph like solverGraph's whose items also carry a note (solverNotes): the items of G, each once for every note it can
// have, and the steps of G, each with what it makes of the note, and the omen's steps. It is put together from G: which item
// a step leads to is known there, and which unwanted modifier leaves or comes with it (chg, see solverAdd and solverRemove).
// So only the notes are new work.
// Its places are the items and the draws. A draw is what an orb adds to an item with a given note: every step that ends with
// that add leads to it (an Exalted Orb, a Chaos Orb once its removal is known, the modifier an orb still owes), and it leads on
// to the items. It costs nothing and is no choice, so it only passes on (through). base: which item of G a place is, or -1-d for draw d of G; note: with which note.
class SolverLevelGraph{
  constructor(own){ Object.assign(this,own); }
  // The items, their steps and the look-up by key in the form that G has them, made as they are read. (A draw has no item of its own.)
  get states(){ return this.keep("states",()=>solverView(this.base.length,i=>this.stateAt(i))); }
  get acts(){ return this.keep("acts",()=>solverView(this.base.length,i=>this.stepsAt(i))); }
  stateAt(i){ const b=this.base[i]; return b<0?SOLVER_DEAD:this.stateOf(b,this.note[i]); }
  stepsAt(i){ const {from,count}=this.flat, list=[]; for(let u=from[i],end=u+count[i];u<end;u++) list.push(this.step(i,u)); return list; }
  get index(){ return this.keep("index",()=>({get:key=>{ const at=key.lastIndexOf("~"), b=this.G.index.get(at<0?key:key.slice(0,at)), i=b==null?-1:this.find(b,at<0?0:Number(key.slice(at+1))); return i<0?undefined:i; },has(key){ return this.get(key)!=null; },of:s=>{ const b=this.G.index.of(s), i=b==null?-1:this.find(b,s===SOLVER_DEAD?0:s.note||0); return i<0?undefined:i; }})); }
  keep(name,make){ if(!this.made[name]) this.made[name]=make(); return this.made[name]; }
  stateOf(b,note){ const s=this.G.stateAt(b); if(s===SOLVER_DEAD || !note) return s; const z=Object.create(s); z.note=note; z.k=solverKey(s)+"~"+note; return z; }
  // Step u of place i as an object: with "nothing has changed" as a result again, with the draws at its end replaced by their
  // results (one that an orb still owes stays: the item in between is one a craft comes to), and in words when asked.
  step(i,u){
    const f=this.flat, m=f.entry(u), a=this.menu[m], owes=a.kind==="alch" || a.two || a.kind==="roll", sum=new Map(), put=(j,p)=>sum.set(j,(sum.get(j)||0)+p), again=f.again(u);
    f.each(u,(j,p)=>{ const q=p/again; if(owes || this.base[j]>=0) put(j,q); else f.each(f.from[j],(x,w)=>put(x,q*w)); });
    if(again>1) put(i,1-1/again); const to=Int32Array.from(sum.keys()); return new SolverStep(m,to,Float64Array.from(sum.values()),()=>this.words(i,m,to),u);
  }
  // For every place what the plan R of G costs from there: a start for solverSolve. (Infinity: R has no answer.)
  costsOf(R){
    const {base,flat}=this, N=base.length, V=new Float64Array(N); for(let i=0;i<N;i++) if(base[i]>=0) V[i]=this.done[i]?0:R.certain && this.G.safe[base[i]]?R.V[base[i]]:Infinity;
    // (A draw that leads to other draws comes after them: those were made first.)
    for(let i=0;i<N;i++) if(base[i]<0) V[i]=flat.mean(flat.from[i],V); return V;
  }
}
function solverLevelGraph(G,opts){ return solverRun(solverLevelWork(G,opts)); }
function* solverLevelWork(G,opts){
  opts=opts||{}; const M=solverLines(G.M,opts.lines,opts.rolls), {notes}=M, {menu:plain,whittles,parts,index}=G, menu=plain.concat(whittles), B=index.n, room=opts.room||G.room||new SolverRoom(); if(!room.holds(SOLVER_BEGIN)) return new SolverLevelGraph({C:G.C,M,G,menu,limited:"memory",positions:0,came:0,room,made:{}});
  let rollAt=menu.findIndex(a=>a.kind==="roll"); if(rollAt<0) rollAt=menu.push({kind:"roll",ledger:{}})-1;
  const clock=opts.now||Date.now, began=clock(), until=opts.maxMs>0?began+opts.maxMs:Infinity, maxStates=opts.maxStates||Infinity; let ordinary=0, limited=false;
  const base=new SolverList(Int32Array,room), note=new SolverList(Int32Array,room), had=new Uint8Array(B); let flat=new SolverFlat(room), at=new SolverPairs(room);
  // What is known of every item of G: the list of its unwanted modifiers, the cut of the levels, and whether the omen can be used there at all: on
  // a Rare item with nothing on it whose level is not known.
  const none=notes.listOf([]), lists=new Array(B), cuts=new Array(B), open=new Uint8Array(B), stateOf=b=>index.stateOf(b); let dead=-1;
  for(let b=0;b<B;b++){ const s=stateOf(b); if((b&16383)===16383) yield {what:"levels",done:0,of:opts.about}; if(s===SOLVER_DEAD){ lists[b]=none; cuts[b]=null; dead=b; continue; } lists[b]=G.done[b] || G.seen && !G.seen[b]?none:notes.listOf(solverKinds(M,s)); cuts[b]=solverCut(M,s);
    open[b]=s.r==="rare" && !s.pend && !s.u && !s.am && !solverMarked(s) && !G.done[b] && lists[b].n>0 && cuts[b].limit>0 && !(s.jc.prefix+s.jc.suffix+s.jd.prefix+s.jd.suffix) && !M.btypes.some((t,k)=>s.b[k] && (t.flag==="c" || t.flag==="d" || t.flag==="x"))?1:0; }
  // The same of the spots that something is added to (an item between the removal and the add of one step).
  const spotList=new Array(parts.spots.n).fill(null), spotCut=new Array(parts.spots.n).fill(null), spotOf=w=>{ if(!spotList[w]){ const u=parts.spots.stateOf(w); spotList[w]=notes.listOf(solverKinds(M,u)); spotCut[w]=solverCut(M,u); } return w; };
  // The draw that an item which owes a modifier passes on to. (-1: an item that owes none, or several.)
  const passes=b=>{ if(!G.through[b] || G.flat.count[b]!==1) return -1; const u=G.flat.from[b]; return parts.n[u]===1 && parts.to[parts.of[u]]<0?-1-parts.to[parts.of[u]]:-1; };
  // The place of a note of item b of G, a new one when it has not come up yet. (No unwanted modifier, or an item that is finished or
  // cannot be finished any more: no note. An item that owes one modifier is the draw of it.)
  const find=(b,n)=>{ if(!lists[b].n) n=0; const i=at.get(b,n), d=i<0?passes(b):-1; return d<0?i:at.get(B+d,n); };
  const item=(b,n)=>{ if(!lists[b].n) n=0; let i=at.get(b,n); if(i<0){ const d=passes(b); if(d>=0) i=drawn(d,lists[b],cuts[b],n); else { i=base.push(b); note.push(n); if(!G.through[b]) ordinary++; had[b]=1; } at.set(b,n,i); } return i; };
  // The draw d of G from an item with this list and this cut, with this note.
  const range=d=>[parts.drawOf[d],parts.drawOf[d+1]], sTo=[], sP=[], drawn=(d,list,L,n)=>{
    let i=at.get(B+d,n); if(i>=0) return i; const [a,z]=range(d), chance=chances(list,n,parts.drawP,parts.drawC,a,z), by=new Map();
    for(let x=a;x<z;x++){ const c=parts.changes[parts.drawC[x]], b=parts.drawTo[x]; for(const [n2,q] of c?comes(list,n,c,L):G.done[b]?SOLVER_NO_NOTE:notes.move(list,n,L,cuts[b])){ const j=item(b,n2), w=chance[x-a]*q, was=by.get(j); by.set(j,was==null?w:was+w); } }
    // (Its one step is written at once. A draw that this one leads to has been by now.)
    i=base.push(-1-d); note.push(n); at.set(B+d,n,i); flat.open(i,1); flat.add(rollAt,[...by.keys()],[...by.values()],0,by.size,1); return i;
  };
  // The chances of the results of an add, p[a] to p[z]. Which of the others can come depends on those that are on the item: the note says more of
  // them than their number, which is all that the search without levels goes by.
  const chances=(list,n,p,c,a,z)=>{ const w=Float64Array.from(p.subarray(a,z)); if(!list.n) return w; let sum=0; for(let k=0;k<w.length;k++){ const x=parts.changes[c[a+k]]; if(x && x.i!=null && x.i<2 && !x.z) w[k]*=notes.fresh(list,n,x.key).room; sum+=w[k]; } for(let k=0;k<w.length;k++) w[k]/=sum; return w; };
  // What one that comes with a change c makes of a note.
  const comes=(list,n,c,L)=>{ if(!c.from) return notes.add(list,n,c.i,c.key,L); const all=c.from.reduce((v,x)=>v+x[1],0); return c.from.flatMap(([key,w])=>notes.add(list,n,c.i,key,L).map(([n2,q])=>[n2,q*w/all])); };
  const startNote=(()=>{ const s=solverPosition(M,craftStart(M.C)); return s===SOLVER_DEAD?0:s.note||0; })();
  // What a result makes of the note n of an item with this list and this cut L: c is the change that comes with the result
  // (see solverAdd), list2 and L2 are those of the item it leads to.
  const each=(out,f)=>{ if(out.length===1 && out[0][1]===1) return f(out[0][0]); const all=[]; for(const [n,p] of out) for(const [n2,q] of f(n)) all.push([n2,p*q]); return all; };
  const after=(list,L,n,c,list2,L2)=>{
    if(!list2.n) return SOLVER_NO_NOTE;
    if(c && c.z) return c.z===1?SOLVER_NO_NOTE:c.z===2?[[startNote,1]]:c.i==null?SOLVER_NO_NOTE:comes(none,0,c,L2);
    if(c && c.turn && c.i!=null) return notes.turn(list,n,c,L,L2);
    let out=[[n,1]], to=list; if(c && c.o!=null){ out=notes.drop(to,n,c.o,c.best); to=notes.without(to,c.o); }
    if(L!==L2) out=each(out,m=>notes.move(to,m,L,L2));
    return c && c.i!=null?each(out,m=>comes(to,m,c,L2)):out;
  };
  // The results of step u of item b of G, one after another: put(place, chance).
  const results=(b,n,u,put)=>{
    const list=lists[b], L=cuts[b], a=parts.of[u], z=a+parts.n[u], chance=z-a===1?null:chances(list,n,parts.p,parts.c,a,z);
    for(let x=a;x<z;x++){ const t=parts.to[x], p=chance?chance[x-a]:parts.p[x], c=parts.changes[parts.c[x]];
      if(t<0){ const d=-1-t, w=spotOf(parts.drawSpot[d]); for(const [n2,q] of after(list,L,n,c,spotList[w],spotCut[w])) put(drawn(d,spotList[w],spotCut[w],n2),p*q); }
      else for(const [n2,q] of G.done[t] || t===dead?SOLVER_NO_NOTE:after(list,L,n,c,lists[t],cuts[t])) put(item(t,n2),p*q); }
  };
  // The omen with the orb of a (of the menu's end): what goes is the lowest modifier. less: for every item where it can be used, which spot the removal of each kind leads to.
  const less=new Map(), lessOf=b=>{ let of=less.get(b); if(!of){ of=new Map(); for(const [,u,why,c] of solverRemove(M,stateOf(b),M.sides)||[]) if(u!==SOLVER_DEAD && c && c.o!=null){ const w=parts.spots.of(u); of.set(c.o,[w==null?-1:w,why]); } if(less.size>=20000) less.clear(); less.set(b,of); } return of; };
  const anyDraw=(w,L)=>w<0?-1:parts.spotDraw[w*parts.per+M.levels.indexOf(L)];
  const omen=(b,n,a,put)=>{
    const out=notes.lowest(lists[b],n,cuts[b]); if(!out) return false; const of=lessOf(b);
    for(const [p,g,rest] of out){ const w=(of.get(g)||[-1])[0], d=anyDraw(w,a.minLvl); if(d<0) return false; spotOf(w); put(drawn(d,spotList[w],spotCut[w],rest),p); }
    return true;
  };
  // Of the steps of an item that do the same the ones that need nothing the others do not (an omen that names the only side there
  // is). That holds at any prices, so the graph can still be solved for others.
  const ledger=plain.map(a=>Object.keys(a.ledger)), G0=G.flat, alike=(u,v)=>{ if(parts.n[u]!==parts.n[v]) return false; const a=parts.of[u], b=parts.of[v]; if(parts.n[u]===1 && parts.to[a]<0 && parts.to[b]<0 && parts.c[a]===parts.c[b] && plain[G0.entry(u)].kind===plain[G0.entry(v)].kind) return sameDraw(-1-parts.to[a],-1-parts.to[b]); for(let k=0;k<parts.n[u];k++) if(parts.to[a+k]!==parts.to[b+k] || parts.p[a+k]!==parts.p[b+k] || parts.c[a+k]!==parts.c[b+k]) return false; return true; };
  const sameDraw=(d,e)=>{ if(d===e) return true; const [a,z]=range(d), [b,y]=range(e); if(z-a!==y-b) return false; for(let k=0;k<z-a;k++) if(parts.drawTo[a+k]!==parts.drawTo[b+k] || parts.drawP[a+k]!==parts.drawP[b+k] || parts.drawC[a+k]!==parts.drawC[b+k]) return false; return true; };
  let kept=new SolverList(Uint32Array,room); const keptAt=new Int32Array(B).fill(-1), keptN=new Uint16Array(B), need=u=>ledger[G0.entry(u)], stepsOf=b=>{
    if(keptAt[b]<0){ let list=[]; if(!(G.seen && !G.seen[b])) for(let u=G0.from[b],end=u+G0.count[b];u<end;u++) if(!(G.gone && G.gone[G0.entry(u)])) list.push(u);
      list=list.filter(u=>!list.some(v=>v!==u && need(v).length<need(u).length && need(v).every(k=>need(u).includes(k)) && alike(u,v))); keptAt[b]=kept.n; keptN[b]=list.length; for(const u of list) kept.push(u); }
    return kept.of.subarray(keptAt[b],keptAt[b]+keptN[b]); };
  // Buying the starting item again is no step from that item itself. With levels it is one from an item that only looks like it: its
  // modifier that is to be removed has come back with another level.
  const again=M.C.startPrice==null?-1:plain.findIndex(a=>a.kind==="rebuy"), other=(b,n)=>again>=0 && b===G.start && n!==startNote;
  // The steps of one item, gathered until all are there.
  let sum=new Float64Array(4096), used=0, starts=[]; const touched=[], put=(j,q)=>{ if(j>=sum.length){ const wide=new Float64Array(Math.max(j+1,2*sum.length)); room.take(8*(wide.length-sum.length)); wide.set(sum); sum=wide; } if(sum[j]===0) touched.push(j); sum[j]+=q; }, clear=()=>{ for(const j of touched) sum[j]=0; touched.length=0; };
  const close=(i,m)=>{ const stay=i<sum.length?sum[i]:0; if(stay>=1-1e-12){ clear(); return; } const f=1/(1-stay), a=used; for(const j of touched) if(j!==i){ sTo[used]=j; sP[used]=sum[j]*f; used++; } clear(); starts.push([m,a,used-a,f]); };
  // (As soon as the items that are known take longer than there is time for, at the pace so far, it is given up, and fewer lines get the rest. i: the place that is done, n: how many there are.)
  const late=(i,n)=>{ if((i&4095)===4095 && solverHeapShort()){ room.short=true; throw SOLVER_FULL; } const now=clock(); return now>=until?"time":until<Infinity && now-began>=SOLVER_SIZE_AFTER[0]*(until-began) && (now-began)*n>(until-began)*(i+1)?"size":false; };
  // The solver core does the loop below, and what a step does to a note. It asks for what the rules say of a case, once. (null: it can't, and the loop below does it.)
  const listed=solverCore && solverCore.levels?yield* solverCore.levels({G,M,notes,lists,cuts,open,dead,none,plain,whittles,again,startNote,rollAt,maxStates,room,flat,late,about:opts.about,spot:w=>{ spotOf(w); return [spotList[w].id,spotCut[w].id]; },removed:b=>[...lessOf(b)].flatMap(([g,[w]])=>[g,w])}):null;
  let start=0; if(listed) { ({start,ordinary,limited}=listed); had.set(listed.had); } else try{
    start=item(G.start,startNote);
    for(let i=0;i<base.n;i++){
      const b=base.of[i], n=note.of[i]; if(b<0) continue;
      if(!G.done[b]){
        for(const u of stepsOf(b)){ results(b,n,u,put); close(i,G0.entry(u)); }
        if(other(b,n)){ put(start,1); close(i,again); }
        if(open[b]) whittles.forEach((a,q)=>{ if(M.C.itemLvl>=a.minLvl && omen(b,n,a,put)) close(i,plain.length+q); else clear(); });
        flat.open(i,starts.length); for(const [m,a,k,f] of starts) flat.add(m,sTo,sP,a,k,f); starts.length=0; used=0;
      }
      if(ordinary>maxStates){ limited="positions"; break; }
      if((i&127)===127){ yield {what:"levels",done:ordinary,of:opts.about}; limited=late(i,base.n); if(limited) break; }
    }
  }catch(e){ if(e!==SOLVER_FULL) throw e; limited="memory"; }
  // (came: with too many items, what part of the items of G had come up by then. So about how many there would have been. Nobody wants the rest of it.)
  const cut=()=>{ let some=0, all=0; for(let b=0;b<B;b++) if(b!==dead && !G.through[b] && G.safe[b]){ all++; if(had[b]) some++; } return new SolverLevelGraph({C:G.C,M,G,menu,limited,positions:ordinary,came:some/all,room,made:{}}); }; if(limited) return cut();
  // (What only the listing needed goes.)
  const N=listed?listed.base.length:base.n; flat.place(N); flat.close(); room.give(listed?listed.over:8*(sum.length-4096)+4*kept.of.length+12*at.a.length); sum=kept=at=null; const places=listed?listed.base:base.of.slice(0,N), marks=listed?listed.note:note.of.slice(0,N); room.give(listed?8*(listed.wide-N):4*(base.of.length+note.of.length-2*N)); base.of=note.of=null;
  try{ at=new SolverFound(room,N,B+parts.drawSpot.length,i=>places[i]<0?B-1-places[i]:places[i],marks); }catch(e){ if(e!==SOLVER_FULL) throw e; limited="memory"; return cut(); }
  const through=Uint8Array.from(places,b=>b<0 || G.through[b]?1:0), done=Uint8Array.from(places,b=>b>=0 && G.done[b]?1:0);
  // A step (menu entry m) of a place, with what is drawn apart from what is as it is, however often the step is taken: how the
  // levels lie behind the note, which of the modifiers in the lowest class the omen takes, and which modifiers cannot come because
  // they are on the item. Four lists in each other: of the first any one has to lead on (what goes, or comes), of the second all
  // (how the levels lie), of the third any (which of several alike goes), of the last all (places, what the note does not say). An
  // entry of the first can be a question instead (coming, in solverNotes).
  const come=(list,n,c,L,place,of)=>(c.from?c.from.map(x=>x[0]):[c.key]).flatMap(key=>notes.coming(list,n,c.i,key,L,place,of.others,of.held)), bare={others:0,held:[]}, others=u=>({others:solverOthers(u),held:solverHeld(M,u).flatMap(x=>M.crafts[x].clusters)});
  const stepOf=(b,m)=>{ for(let u=G0.from[b],end=u+G0.count[b];u<end;u++) if(G0.entry(u)===m) return u; return -1; };
  const hidden=(i,m)=>{
    if(places[i]<0){ const d=-1-places[i], n=marks[i], w=spotOf(parts.drawSpot[d]), list=spotList[w], L=spotCut[w], of=others(parts.spots.stateOf(w)), [a,z]=range(d), out=[]; for(let x=a;x<z;x++){ const c=parts.changes[parts.drawC[x]], b=parts.drawTo[x], place=k=>find(b,k); if(c) out.push(...come(list,n,c,L,place,of)); else out.push([[G.done[b]?[place(0)]:notes.move(list,n,L,cuts[b]).map(([k])=>place(k))]]); } return out; }
    const b=places[i], n=marks[i], list=lists[b], L=cuts[b], out=[]; if(m===again && other(b,n)) return [[[[start]]]];
    if(solverWhittles(menu[m])) return [[[notes.lowest(list,n,L).map(([,g,rest])=>{ const w=spotOf(lessOf(b).get(g)[0]); return drawn(anyDraw(w,menu[m].minLvl),spotList[w],spotCut[w],rest); })]]];
    const u=stepOf(b,m), a=parts.of[u], z=a+parts.n[u]; if(menu[m].kind!=="chaos" && z-a===1 && parts.to[a]<0) return [[[[drawn(-1-parts.to[a],list,L,n)]]]];
    const go=(c,list2,L2,place)=>{
      if(!list2.n) return [[[[place(0)]]]];
      if(c && c.z===1) return [[[[place(0)]]]]; if(c && c.z===2) return [[[[place(startNote)]]]];
      if(c && c.turn && c.i!=null) return [[[notes.turn(list,n,c,L,L2).map(([k])=>place(k))]]];
      if(c && c.i!=null) return come(c.z?none:list,c.z?0:n,c,L2,place,c.z?bare:others(stateOf(b)));
      if(c && c.z) return [[[[place(0)]]]]; if(!c || c.o==null) return [[[notes.move(list,n,L,L2).map(([n2])=>place(n2))]]];
      const rest=notes.without(list,c.o); return [notes.dropped(list,n,c.o,c.best).map(way=>way.map(l=>l.flatMap(k=>notes.move(rest,k,L,L2).map(([n2])=>place(n2)))))];
    };
    for(let x=a;x<z;x++){ const t=parts.to[x], c=parts.changes[parts.c[x]];
      if(t<0){ const d=-1-t, w=spotOf(parts.drawSpot[d]); out.push(...go(c,spotList[w],spotCut[w],k=>drawn(d,spotList[w],spotCut[w],k))); }
      else out.push(...(G.done[t] || t===dead?[[[[find(t,0)]]]]:go(c,lists[t],cuts[t],k=>find(t,k)))); }
    return out;
  };
  // The results of a step in words, in the order of its items.
  const words=(i,m,order)=>{
    if(places[i]<0) return Array.from(order,()=>""); if(m===again && other(places[i],marks[i])) return ["the starting item again"];
    const by=new Map(), say=(j,text)=>{ const t=by.get(j); if(!t) by.set(j,text); else if(t.indexOf(text)<0 && t.length<160) by.set(j,t+" / "+text); }, b=places[i], n=marks[i], list=lists[b], L=cuts[b], s=stateOf(b);
    // (What a draw adds, in the solver's words: by the item that each of its results is without levels.)
    const adds=(w,side,level,l,Lu,n1,front)=>{ const u=parts.spots.stateOf(w), d=parts.spotDraw[w*parts.per+(side==="any"?0:side==="prefix"?1:2)*M.levels.length+M.levels.indexOf(level)], why=new Map(solverMerge(solverAdd(M,u,side==="any"?M.sides:[side],level,"rare")).map(([,v,t])=>[G.index.of(v),t])), [a,z]=range(d);
      for(let x=a;x<z;x++){ const c=parts.changes[parts.drawC[x]], t=parts.drawTo[x], text=(front?front+", then ":"")+why.get(t); for(const [n2] of c?comes(l,n1,c,Lu):G.done[t]?SOLVER_NO_NOTE:notes.move(l,n1,Lu,cuts[t])) say(find(t,n2),text); } };
    if(solverWhittles(menu[m])) for(const [,g,rest] of notes.lowest(list,n,L)){ const [w,why]=lessOf(b).get(g); spotOf(w); adds(w,"any",menu[m].minLvl,spotList[w],spotCut[w],rest,why+", the lowest in level"); }
    else { const u=stepOf(b,m), a=parts.of[u], z=a+parts.n[u], e=menu[m];
      if(e.kind!=="chaos" && z-a===1 && parts.to[a]<0) adds(parts.drawSpot[-1-parts.to[a]],e.kind==="roll"?s.os:e.side,e.kind==="roll"?s.ol:e.minLvl,list,L,n,"");
      else if(e.kind==="chaos") for(const [,v,why,c] of solverRemove(M,s,e.removal==="any"?M.sides:[e.removal])){ if(v===SOLVER_DEAD){ say(find(dead,0),why); continue; } const w=spotOf(parts.spots.of(v)); for(const [n2] of after(list,L,n,c,spotList[w],spotCut[w])) adds(w,"any",e.minLvl,spotList[w],spotCut[w],n2,why); }
      else { const told=G.step(b,u), why=new Map(Array.from(told.to,(j,k)=>[j,told.why[k]])); for(let x=a;x<z;x++){ const t=parts.to[x], c=parts.changes[parts.c[x]]; for(const [n2] of G.done[t] || t===dead?SOLVER_NO_NOTE:after(list,L,n,c,lists[t],cuts[t])) say(find(t,n2),why.get(t)); } } }
    return Array.from(order,j=>by.get(j)||"nothing changes");
  };
  const H=new SolverLevelGraph({C:G.C,M,G,menu,base:places,note:marks,find,words,hidden,flat,done,through,start,limited,positions:ordinary,leftOut:G.leftOut,whittles,marksPerItem:G.marksPerItem,abyss:G.abyss,room,gone:null,made:{}});
  { let whole=true; for(let i=0;i<N;i++) if(places[i]>=0 && !G.safe[places[i]]){ whole=false; break; } if(whole){ H.safe=new Uint8Array(N).fill(1); H.first=null; } else Object.assign(H,yield* solverSafeWork(flat,done,null,null,true)); }
  // (The graph has its steps. The functions above must not keep them from going when somebody makes a lighter copy of a plan, solverSlim.)
  flat=null; notes.forget(); return H;
}
const SOLVER_NO_NOTE=[[0,1]];
// Omen of Whittling, the search with levels (solverWithOmen). It is made when the omen could save anything at all (LEAST: one part in 100,000), with a limit of time when it could save one part in a hundred (WORTH). How many items it
// will have is counted first (solverLevelSize; SHARE: how many of those come up, on average), and where the caller limits the items (opts.maxStates) it may have
// six times as many as the first search (ROOM). An item of it takes two fifths of the time that one of the first search does (PACE), there is no plan before all are
// found, and the solving after that takes three fifths as long and can be cut short: so it is begun where finding them takes no more than three
// fifths of the time that is left (PART), and with tools that the plan has no use for only where it takes no more than a quarter (WHOLE). LAST: share
// and part for the smallest one, which is begun on a good chance. FEW: the least share there is. SHOWN: what one with too many items shows of the share is
// off by so much at times. LESS: without some tools it has to be this much smaller, or it is not worth a try.
const SOLVER_WHITTLE_WORTH=0.01, SOLVER_WHITTLE_LEAST=1e-5, SOLVER_UNDER=0.1, SOLVER_LEVEL_ROOM=6, SOLVER_LEVEL_SHARE=0.6, SOLVER_LEVEL_PACE=0.4, SOLVER_LEVEL_PART=0.6, SOLVER_LEVEL_WHOLE=0.25, SOLVER_LEVEL_LAST=[0.35,0.8], SOLVER_LEVEL_FEW=0.1, SOLVER_LEVEL_SHOWN=0.7, SOLVER_LEVEL_LESS=0.75, SOLVER_ENDS_TRIES=4;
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
function solverExactValues(...given){ return solverRun(solverExactValuesWork(...given)); }
// (spend: gets what every step of the elimination takes, solverSpend.)
function* solverExactValuesWork(N,act,cost,fullMax,through,spend=solverUncounted){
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
    const V=yield* solverExactValuesWork(N,i=>own[i],flatCost,fullMax,null,spend);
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
      state[i]=3; left--; order.push(i); filled-=bn; let steps=0;
      for(const r of users[i]){
        const ai=ridx[r], av=rval[r], an=rlen[r]; steps+=an+bn;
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
      users[i]=null; if(spend(SOLVER_WEIGHTS.merge*steps)) yield {what:"solve"};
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
      let steps=K; if(dead) b[k]=Infinity;                            // this position never reaches the end
      for(let r=0;r<K;r++){
        if(gone[r]) continue;
        const rk=r*K, q=A[rk+k]; if(q===0) continue;
        A[rk+k]=0; rows[r]--;
        if(dead){ b[r]=Infinity; continue; }
        const f=q/pivot; steps+=L;
        for(let n=0;n<L;n++){ const c=nz[n], at=rk+c, old=A[at]; if(old===0){ rows[r]++; cols[c]++; } A[at]=old-f*pv[n]; }
        b[r]-=f*b[k];
      }
      if(spend(SOLVER_WEIGHTS.full*steps)) yield {what:"solve"};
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
// The places of list by their values in V, lowest first (as they stand where they are the same). A long list goes by the first 32 bits of the numbers only, about one part in a million:
// the order is no more than a good one to go by, and this way it takes a moment.
function solverSorted(list,V){
  const n=list.length; if(n<50000) return list.sort((x,y)=>V[x]<V[y]?-1:V[x]>V[y]?1:x-y);
  const one=new Float64Array(1), bits=new Uint32Array(one.buffer), key=new Uint32Array(n); for(let k=0;k<n;k++){ one[0]=V[list[k]]; key[k]=bits[1]; }
  let from=list, keys=key, to=new Int32Array(n), next=new Uint32Array(n); for(const shift of [0,16]){ const at=new Uint32Array(65537); for(let k=0;k<n;k++) at[(keys[k]>>>shift&65535)+1]++; for(let k=0;k<65536;k++) at[k+1]+=at[k]; for(let k=0;k<n;k++){ const q=at[keys[k]>>>shift&65535]++; to[q]=from[k]; next[q]=keys[k]; } [from,to]=[to,from]; [keys,next]=[next,keys]; }
  if(from!==list) list.set(from); return list;
}
// A first plan that finishes for certain and already looks at the prices. Every place takes the step that gets
// it nearer to the finished item most cheaply, counting only the results that lead to a place already worked
// out and treating the others as "try again". Each step so chosen has a result with a lower estimate than its own,
// so the plan finishes for certain; it is too hopeful about bad results, which the solver then corrects.
// Returns the number of the step for every place of live (the safe ones that are not finished), ok(u) saying which steps can be used.
function* solverFirstWork(G,live,ok,price,spend){
  const {flat,done}=G, N=flat.places, {from,count}=flat, est=new Float64Array(N).fill(Infinity), cu=new Uint32Array(N).fill(SOLVER_NONE), near=new Int32Array(N).fill(-1);
  for(let i=0;i<N;i++) if(done[i]){ est[i]=0; near[i]=0; }
  // Places near the finished item first, so that one pass gives every place an estimate.
  for(let grew=true;grew;){ grew=false; yield {what:"solve"}; let looked=live.length;
    for(const i of live){ if(near[i]>=0) continue; let best=-1;
      for(let u=from[i],end=u+count[i];u<end;u++) if(ok(u)) looked+=flat.many(u), flat.each(u,j=>{ const d=near[j]; if(d>=0 && (best<0||d<best)) best=d; });
      if(best>=0){ near[i]=best+1; grew=true; } } spend(looked); }
  const order=live.slice().sort((x,y)=>near[x]-near[y]);
  for(let turn=0;turn<4;turn++){
    let changed=false, looked=live.length; yield {what:"solve"};
    for(const i of order){
      let be=est[i], bu=SOLVER_NONE;
      for(let u=from[i],end=u+count[i];u<end;u++){ if(!ok(u)) continue; let p=0, sum=0; looked+=flat.many(u); flat.each(u,(j,q)=>{ if(j!==i && est[j]<Infinity){ p+=q; sum+=q*est[j]; } });
        if(!(p>0)) continue; const e=(price(u)+sum)/p; if(e<be*(1-1e-9)){ be=e; bu=u; } }
      if(bu!==SOLVER_NONE){ est[i]=be; cu[i]=bu; changed=true; }
    }
    spend(looked); if(!changed) break;
  }
  if(G.first) for(const i of live) if(cu[i]===SOLVER_NONE) cu[i]=G.first[i]; return cu;
}
// What every entry of the menu costs (trueCost), and what it counts for while solving (cost). floored: whether the two differ.
// A step that costs nothing could be repeated for ever at no cost, and then a plan that never ends would look
// as good as one that does. Every step is given a price of at least a billionth of an Exalted Orb while solving. (Not the steps that never cost
// anything: each of them uses up what one with a price has left on the item, a modifier still owed, a mark, an unrevealed modifier.)
// trouble (opts.trouble of a solving, a function of an entry of the menu): what a step counts for on top of its price while solving, and only then (solverSimpleWork). The plan is the best one with it; what the plan is said to cost is without it.
function solverStepCosts(menu,priceOf,trouble){
  const trueCost=solverApart(()=>menu.map(a=>Object.entries(a.ledger).reduce((sum,[k,q])=>sum+q*priceOf(k),0)));
  const least=menu.map(a=>["roll","reforge","reveal"].includes(a.kind)?0:SOLVER_MIN_STEP), cost=Float64Array.from(trueCost,(c,m)=>c>=least[m]?c:least[m]); if(trouble) menu.forEach((a,m)=>{ cost[m]+=trouble(a); });
  return {trueCost,floored:!!trouble || trueCost.some((c,m)=>!(c>=least[m])),cost};
}
// Does the item at place i of the graph have an unrevealed modifier?
function solverUnrevealed(G){ if(!G.base) return i=>{ const s=G.stateAt(i); return s!==SOLVER_DEAD && !!s.u; }; const of=Uint8Array.from(G.G.keys,k=>{ const s=k===SOLVER_DEAD?null:solverOfKey(G.M,k); return s && s.u?1:0; }); return i=>G.base[i]>=0 && of[G.base[i]]===1; }
// The same work outside of JavaScript (solver-core.js, where it could be loaded), with the same results to the last bit: {rounds, safe}, which stand in for solverRoundsWork and solverSafeWork.
// The JavaScript here is the reference, and what is used where there is no core.
let solverCore=null;
// How much work the solving is, as a number that is the same on every computer (and in the core): about one for every result that is looked at, SOLVER_WEIGHTS for what takes longer or less long (measured roughly; parts of 2, so that the sums are exact). opts.work: {done, most}, a count that
// several solvings can share. Where done gets above most the solving ends at once, in the middle of a round too: SOLVER_SPENT. As when it is stopped, the plan in hand is the answer then (spent), and
// where there is none yet, SOLVER_SPENT is thrown on. solverSpend: a function that adds to the count, and says when it is time for a look at who drives the search.
const SOLVER_SPENT=Symbol("spent"), SOLVER_LOOK=5e7, SOLVER_WEIGHTS={merge:0.5,full:0.125,exact:6};
// (most: can be set higher on the function, for what has to be done all the same.)
function solverSpend(work){ let since=0; const spend=n=>{ work.done+=n; if(work.done>spend.most) throw SOLVER_SPENT; since+=n; if(since<SOLVER_LOOK) return false; since=0; return true; }; spend.most=work.most; return spend; }
const solverUncounted=()=>false, SOLVER_OWN={cheapest:null,goOn:null,simple:false};      // (SOLVER_OWN: what a solution does not take over from another that it is made from, see solverSimpleWork and solverGoOnWork)
// The cheapest expected cost among the plans that finish for certain, for one price of every step.
// Policy iteration: take a plan that is known to finish, work out exactly what it costs from every place, then let every place switch
// to the step that is cheapest given those costs, one place after another, each using the improvements of those before it;
// repeat until the exact costs offer no place a cheaper step.
// priceOf(ledgerKey) defaults to the craft's own prices. opts.from: an earlier solution of the same graph to start from (a
// small change of prices then needs few rounds), or a plan carried over from another (solverCarry). opts.upper: for every place what some plan costs from there, Infinity where
// none is known: that plan need not be given, the first pass finds one that is no dearer (the search with levels starts from
// the costs without levels that way). opts.skip: steps (by number) that are not to be used (except on an item that has no other). opts.trouble: see solverStepCosts.
function solverSolve(G,priceOf,opts){ return solverRun(solverSolveWork(G,priceOf,opts)); }
function* solverSolveWork(G,priceOf,opts){
  // (What it keeps while it works comes out of the graph's room and goes back into it, all but the answer: a cost and a step for every place.)
  const room=G.room||new SolverRoom(), N=G.flat.places; let mine=0;
  try{ const R=yield* (solverCore?solverCore.rounds:solverRoundsWork)(G,priceOf,opts,n=>{ room.take(n); mine+=n; }); mine-=12*N; return R; } finally{ room.give(mine); }
}
function* solverRoundsWork(G,priceOf,opts,take){
  opts=opts||{}; priceOf=priceOf||G.C.p;
  const {done,safe,menu,through,flat,gone}=G, N=flat.places, {from,count,blocks,to:results,p:chance}=flat, more=G.more||null, clock=opts.now||Date.now, began=clock(); let until=opts.maxMs>0?began+opts.maxMs:Infinity;
  const prices=solverStepCosts(menu,priceOf,opts.trouble), {trueCost,floored}=prices; let {cost}=prices; const count_=opts.work||{done:0,most:Infinity}, before_=count_.done, spend=solverSpend(count_);
  const live=(()=>{ let n=0; for(let i=0;i<N;i++) if(safe[i] && !done[i]) n++; const a=new Int32Array(n); n=0; for(let i=0;i<N;i++) if(safe[i] && !done[i]) a[n++]=i; return a; })();
  const {MASK,ALL}={MASK:SOLVER_STEP_OF,ALL:SOLVER_RESULT_OF};
  // What a step costs, for as often as it is taken until something changes.
  const price=u=>{ const B=blocks[u>>>SOLVER_STEPS], x=u&MASK, m=B.m[x]; return m&SOLVER_AGAIN?cost[m&SOLVER_ENTRY]*chance[B.row[x]-1]:cost[m]; };
  take(29*N+44*live.length+blocks.length*2**SOLVER_STEPS);      // (for every place V, cu, held, acc and the marks on the way; for every one that counts order, its row's ends and what solverGroupsWork keeps; and use)
  // Which steps can be used: only those that stay among the places with a certain finish; of two of a place that do exactly the same, the cheaper. use: a mark for every step, in blocks.
  const use=blocks.map(B=>B?new Uint8Array(B.m.length):null), ok=u=>use[u>>>SOLVER_STEPS][u&MASK]===1, skip=opts.skip&&opts.skip.size?opts.skip:null, ranges=i=>more && more.count[i]?[[from[i],count[i]],[more.from[i],more.count[i]]]:[[from[i],count[i]]];
  const same=(u,v)=>{ const A=blocks[u>>>SOLVER_STEPS], a=u&MASK, B=blocks[v>>>SOLVER_STEPS], b=v&MASK, n=A.n[a]; if(n!==B.n[b] || A.row[a]!==B.row[b]) return false; const S=results[A.at[a]>>>SOLVER_RESULTS], T=results[B.at[b]>>>SOLVER_RESULTS], s=A.at[a]&ALL, t=B.at[b]&ALL; for(let k=0;k<n;k++) if(S[s+k]!==T[t+k]) return false; return true; };
  // (Where every place has a certain finish and nothing is left out, every step can be used.)
  const free=!gone && !skip && !!G.base && safe.every(x=>x); if(free) for(const B of use) if(B) B.fill(1);
  let looks=0; if(!free) for(const i of live){ if((++looks&65535)===0) yield {what:"solve"}; let any=0;
    for(const [a,n] of ranges(i)) for(let u=a;u<a+n;u++){ if(gone && gone[blocks[u>>>SOLVER_STEPS].m[u&MASK]&SOLVER_ENTRY] || skip && skip.has(u) || !flat.all(u,safe)) continue; use[u>>>SOLVER_STEPS][u&MASK]=1; any++; }
    if(!any && skip) for(const [a,n] of ranges(i)) for(let u=a;u<a+n;u++) if(flat.all(u,safe)) use[u>>>SOLVER_STEPS][u&MASK]=1;
    if(any>1 && !G.base) for(let u=from[i],end=u+count[i];u<end;u++) if(ok(u)) for(let v=u+1;v<end;v++) if(ok(v) && same(u,v)){ if(price(v)<price(u)){ use[u>>>SOLVER_STEPS][u&MASK]=0; break; } use[v>>>SOLVER_STEPS][v&MASK]=0; } }
  // The plan to start from: that of an earlier solution (a step that has a twin which costs less now: that one), else a first plan made from the prices, or with costs given any step.
  const had=opts.from && opts.from.flat===flat?opts.from.taken:null, cu=had?Uint32Array.from(had):opts.upper?new Uint32Array(N).fill(SOLVER_NONE):yield* solverFirstWork(G,live,ok,price,spend);
  if(had && live.some(i=>cu[i]===SOLVER_NONE)){ const plan=yield* solverFirstWork(G,live,ok,price,spend); for(const i of live) if(cu[i]===SOLVER_NONE) cu[i]=plan[i]; }
  for(const i of live){ const u=cu[i]; if(u!==SOLVER_NONE && ok(u)) continue; let v=SOLVER_NONE; if(u!==SOLVER_NONE && !skip) for(let x=from[i],end=x+count[i];x<end;x++) if(ok(x) && same(x,u)){ v=x; break; }
    if(v===SOLVER_NONE && G.first && G.first[i]!==SOLVER_NONE && ok(G.first[i])) v=G.first[i]; if(v===SOLVER_NONE) for(const [a,n] of ranges(i)){ for(let x=a;x<a+n && v===SOLVER_NONE;x++) if(ok(x)) v=x; } cu[i]=v; }
  // (A place without a step has no cost, and nothing is said about the craft. Every one that can be finished for certain has one.)
  // (G can be a solution itself: SOLVER_OWN.)
  const answer=x=>Object.assign(Object.create(Object.getPrototypeOf(G)),G,SOLVER_OWN,{taken:cu,choice:solverChoice(G,cu),work:count_.done-before_},x);
  for(const i of live) if(cu[i]===SOLVER_NONE) return answer({V:new Float64Array(N).fill(Infinity),cost:trueCost,certain:false,expected:Infinity,rounds:0,converged:false,trace:null});
  // The exact costs of the plan in hand, from every place. In the row of a place (the results of its step) one that only passes on is replaced by its own results, so it is no unknown. of: the
  // step that the row from[x] to end[x] of place own[x] is for: it is kept until the place takes another one, for from round to round most do not. over: see solverGroupsWork.
  let V=opts.upper?Float64Array.from(opts.upper):new Float64Array(N), rounds=0, converged=false, unsure=false; for(let i=0;i<N;i++) if(!safe[i]) V[i]=Infinity;
  const own=(()=>{ let n=0; for(const i of live) if(!through[i]) n++; const a=new Int32Array(n); n=0; for(const i of live) if(!through[i]) a[n++]=i; return a; })(), n=own.length;
  const rows={of:new Uint32Array(n).fill(SOLVER_NONE),from:new Uint32Array(n),end:new Uint32Array(n),over:new Float64Array(n),price:new Float64Array(n),to:new Int32Array(8192),p:new Float64Array(8192),n:0,gone:0};
  const acc=new Float64Array(N), touched=[], spread=(u,q)=>{ const B=blocks[u>>>SOLVER_STEPS], x=u&MASK, n=B.n[x], T=results[B.at[x]>>>SOLVER_RESULTS], s=B.at[x]&ALL, row=B.row[x]; for(let k=0;k<n;k++){ const j=T[s+k], w=q*chance[row+k]; if(through[j] && cu[j]!==SOLVER_NONE) spread(cu[j],w); else { if(acc[j]===0) touched.push(j); acc[j]+=w; } } };
  const widen=more=>{ if(rows.n+more<=rows.to.length) return; const long=Math.max(rows.n+more,Math.ceil(1.5*rows.to.length)); take(12*(long-rows.to.length)); const a=new Int32Array(long), b=new Float64Array(long); a.set(rows.to.subarray(0,rows.n)); b.set(rows.p.subarray(0,rows.n)); rows.to=a; rows.p=b; };
  const row=(x,u)=>{ const i=own[x]; if(rows.of[x]!==SOLVER_NONE) rows.gone+=rows.end[x]-rows.from[x]; let stay=0; spread(u,1); widen(touched.length); const {to,p}=rows; let k=rows.n; rows.from[x]=k; for(const j of touched){ if(j===i) stay+=acc[j]; else { to[k]=j; p[k++]=acc[j]; } acc[j]=0; } touched.length=0; rows.end[x]=rows.n=k; rows.of[x]=u; rows.over[x]=1/(1-stay); rows.price[x]=price(u); };
  // (When more than half of what is in the rows is of no use any more, it goes.)
  const tidy=()=>{ if(rows.gone<100000 || 2*rows.gone<rows.n) return; const to=new Int32Array(rows.n-rows.gone), p=new Float64Array(rows.n-rows.gone); take(12*(to.length-rows.to.length)); let k=0; for(let x=0;x<n;x++) if(rows.of[x]!==SOLVER_NONE){ const a=rows.from[x], z=rows.end[x]; to.set(rows.to.subarray(a,z),k); p.set(rows.p.subarray(a,z),k); rows.from[x]=k; rows.end[x]=k+=z-a; } rows.to=to; rows.p=p; rows.n=k; rows.gone=0; };
  // The places that only pass on, in an order in which each comes after those that it leads to. (Every one has a single step, and what an orb still owes gets less from one
  // to the next, so there is no way round.)
  const passed=new Int32Array(live.length-n); { const known=new Uint8Array(N); let k=0; const next=i=>{ known[i]=1; flat.each(cu[i],j=>{ if(through[j] && safe[j] && !done[j] && !known[j]) next(j); }); passed[k++]=i; }; for(const i of live) if(through[i] && !known[i]) next(i); }
  // (A plan that hardly ever comes to an end from some place costs more there than the arithmetic can tell from nothing. Such a cost is none that is known: Infinity, so that no other
  // place is led there. unsure: for some places the costs did not come out.)
  const exact=function*(){
    tidy(); let looked=n; for(let x=0;x<n;x++){ if((x&65535)===65535) yield {what:"solve"}; const u=cu[own[x]]; if(rows.of[x]!==u){ row(x,u); looked+=rows.end[x]-rows.from[x]; } } spend(looked);
    unsure=!(yield* solverGroupsWork(V,own,rows.from,rows.end,rows.to,rows.p,rows.price,rows.over,0,spend));
    for(const i of passed) V[i]=price(cu[i])+flat.mean(cu[i],V); for(const i of live) if(!(V[i]>=0 && V[i]<=SOLVER_MOST)) V[i]=Infinity;
  };
  // Where the costs that it began with were none of a plan in this graph (opts.upper: an orb's chances differ a little by what a note says), the first plan can go round for ever among some
  // places, and none of them finds a way out by looking at the costs of the others. So each of them takes a step that can lead to a place from which the plan ends, or to one that has
  // such a step already: then it ends from all of them. Returns whether there were any.
  const mend=()=>{
    let left=live.filter(i=>V[i]===Infinity); if(!left.length) return false; const good=Uint8Array.from(V,v=>v<Infinity?1:0);
    for(let before=-1;left.length && left.length!==before;){ before=left.length; left=left.filter(i=>{ for(const [a,n] of ranges(i)) for(let u=a;u<a+n;u++) if(ok(u) && flat.some(u,good)){ cu[i]=u; good[i]=1; return false; } return true; }); }
    return true;
  };
  // One pass over places, cheapest to finish first: each takes its cheapest step given the costs so far and
  // its own cost is lowered to match. Costs only ever go down, and never below those of the best plan. Returns how many places take another step than before.
  // (Over the numbers a to b of order, so that a long pass can be broken off.)
  const order=Int32Array.from(live), some=(a,b)=>{
    let switched=0, looked=b-a;
    for(let n=a;n<b;n++){
      const i=order[n], now=cu[i]; let bu=now, bv, B=blocks[now>>>SOLVER_STEPS], x=now&MASK, m=B.m[x], row=B.row[x], sum=m&SOLVER_AGAIN?cost[m&SOLVER_ENTRY]*chance[row-1]:cost[m], s=B.at[x], T=results[s>>>SOLVER_RESULTS]; s&=ALL; looked+=B.n[x];
      for(let k=B.n[x];k>0;k--) sum+=chance[row++]*V[T[s++]]; bv=sum;
      for(let part=0,u=from[i],end=u+count[i];;){
        for(;u<end;u++){
          x=u&MASK; const c=u>>>SOLVER_STEPS; if(u===now || use[c][x]===0) continue; B=blocks[c]; m=B.m[x]; row=B.row[x]; sum=m&SOLVER_AGAIN?cost[m&SOLVER_ENTRY]*chance[row-1]:cost[m]; s=B.at[x]; T=results[s>>>SOLVER_RESULTS]; s&=ALL; looked+=B.n[x];
          for(let k=B.n[x];k>0;k--) sum+=chance[row++]*V[T[s++]];
          if(sum<bv*(1-1e-9)-1e-12){ bv=sum; bu=u; }
        }
        if(part || !more || !more.count[i]) break; part=1; u=more.from[i]; end=u+more.count[i];
      }
      if(bu!==now){ cu[i]=bu; switched++; }
      if(bv<V[i]) V[i]=bv;
    }
    spend(looked); return switched;
  };
  const passes=opts.passes==null?1:opts.passes, pass=function*(){ solverSorted(order,V); let switched=0; for(let a=0;a<order.length;a+=65536){ if(a) yield {what:"solve",round:rounds}; switched+=some(a,Math.min(order.length,a+65536)); } return switched; };
  // Every round begins with a plan that finishes for certain, and its exact costs. When no place has a cheaper step by them, that is the proof that no plan is cheaper. The work can be cut short
  // (opts.maxRounds, opts.maxMs): the plan in hand is then valid, only not proven to be the cheapest.
  const trace=opts.trace?[]:null; let before=Infinity, unknown=Infinity, stalled=0, last=Infinity, held=null, stopped=false;
  // (stopped: whoever drives the search has ended it, SOLVER_STOP, or there is no more room, SOLVER_FULL, or the work is more than it may be, SOLVER_SPENT. Then the last plan with its exact costs is the answer, and where there is none yet, the end goes on.)
  try{
    if(opts.upper && passes) yield* pass();
    for(;;){
      rounds++; yield {what:"solve",round:rounds}; const t0=trace?clock():0; yield* exact(); if(rounds===1 && mend()) yield* exact(); const t1=trace?clock():0, value=V[G.start];
      // (No round is dearer than the one before, but for what the arithmetic cannot hold. Then the plan before it is the answer, and nothing is claimed.)
      if(held && !(value<=held.value*(1+1e-6))){ cu.set(held.cu); V.set(held.V); break; }
      if(value<Infinity){ if(!held) held={cu:new Uint32Array(N),V:new Float64Array(N)}; held.value=value; held.cu.set(cu); held.V.set(V); }
      // A round that lowers the costs by less than the arithmetic can tell apart has found nothing: two such rounds
      // end the search (otherwise two plans of the same cost could be swapped for ever).
      let total=0, open=0; for(const i of live) if(V[i]<Infinity) total+=V[i]; else open++;
      stalled=open<unknown || before-total>1e-9*total?0:stalled+1; before=open<unknown?total:Math.min(before,total); unknown=Math.min(unknown,open);
      if(stalled>=2){ converged=!unsure && value<Infinity; break; }
      // (opts.grace: the first plan is a poor one, and most of the work is to find it. The rounds after that are quick, so they get
      // this part of the time that it took, even when there is none left.)
      if(rounds===1 && opts.grace){ const now=clock(); until=Math.max(until,now+opts.grace*(now-began)); }
      // (opts.more: and as long as every round makes the plan cheaper by over a hundredth, they can go on for so long in all. The rounds of a heavy
      // craft are short, and one of the early ones can take off half of the cost or more.)
      if(rounds>=(opts.maxRounds||200)) break; { const now=clock(); if(now>=until && !(now<began+opts.more && value<0.99*last)) break; }
      let switched=passes?yield* pass():0; if(trace) trace.push({round:rounds,exactMs:t1-t0,passMs:clock()-t1,value,switched});
      if(!switched){ converged=!unsure && passes>0 && value<Infinity; if(held) V.set(held.V); break; }        // no place found a cheaper step: these exact costs are the answer
      for(let k=1;k<passes && switched;k++) switched=yield* pass(); last=value;
    }
  }catch(e){ if(e!==SOLVER_STOP && e!==SOLVER_FULL && e!==SOLVER_SPENT || !held) throw e; stopped=e; cu.set(held.cu); V=held.V; }
  // An unrevealed modifier is revealed at once where that costs no more: a step before the reveal rests on a player's report only.
  if(converged && G.M.des){
    const asks=menu.map(a=>a.kind==="reveal"), hidden=solverUnrevealed(G);
    for(const i of live){ if(through[i] || asks[flat.entry(cu[i])] || !hidden(i)) continue; for(let u=from[i],end=u+count[i];u<end;u++) if(ok(u) && asks[flat.entry(u)]){ if(price(u)+flat.mean(u,V)<=V[i]*(1+1e-9)){ cu[i]=u; break; } } }
  }
  // The cost reported is that of the plan at the real prices.
  if(floored && !stopped){ spend.most=Infinity; cost=Float64Array.from(trueCost); for(let x=0;x<n;x++) if(rows.of[x]!==SOLVER_NONE) rows.price[x]=price(rows.of[x]); yield* exact(); }
  return answer({V,cost:trueCost,certain:!!safe[G.start] && V[G.start]<Infinity,expected:V[G.start],rounds,converged,trace,...(stopped===SOLVER_FULL?{full:true}:stopped===SOLVER_SPENT?{spent:true}:stopped?{stopped:true}:{})});
}
// What a solution does on every item, as steps that are made when they are asked for (null: nothing). taken: the numbers of the steps.
function solverChoice(G,taken){
  const made=new Map(); return solverView(G.flat.places,i=>{ const u=taken[i]; if(u===SOLVER_NONE) return null; let a=made.get(i); if(!a || a.u!==u) made.set(i,a=G.step(i,u)); return a; });
}
const solverSlimSize=S=>S.flat.room.used+31*S.flat.places;      // (its own lists by item as well)
// The solution R without the steps that it does not take. It still says what is done on every item, and what can come of that, in a third to a tenth of the room. (It has no plan without
// the omen beside it, and at other prices it says nothing: solverPlainGraph lists the craft again then.) small: also where that saves next to nothing.
// (In parts: solverSlimWork.)
function solverSlim(R,small){ return solverRun(solverSlimWork(R,small)); }
function* solverSlimWork(R,small){
  const {flat}=R, N=flat.places, slim=new SolverFlat(new SolverRoom(Infinity)), taken=new Uint32Array(N).fill(SOLVER_NONE), to=[], p=[]; if(flat.steps<20000 && !small || R.slim) return R;
  for(let i=0;i<N;i++){ if((i&8191)===8191) yield {what:"solve"}; const u=R.taken[i]; if(u===SOLVER_NONE){ slim.open(i,0); continue; } to.length=p.length=0; flat.each(u,(j,q)=>{ to.push(j); p.push(q); }); slim.open(i,1); taken[i]=slim.add(flat.entry(u),to,p,0,to.length,flat.again(u)); }
  if(R.base) R.M.notes.forget(); slim.close(); const S=Object.assign(Object.create(Object.getPrototypeOf(R)),R,{flat:slim,taken,made:{read:new Map()},slim:true,cheapest:null,skip:null},R.base?{plain:null}:{}); S.choice=solverChoice(S,taken); return S;
}
// Solves V(i) = over(i) (price(i) + sum of p V(j)) for the positions ids, with the values of all others given (over(i) is 1 / (1 - the chance to stay), which is in no
// sum; the results of ids[x] are the entries from[x] to end[x] of to and p). Most positions lead on and never come back. So each group of positions that lead back to each
// other is solved by itself, after the groups that it leads to; they come in that order by themselves (Tarjan's way of finding them). One position is a sum. A few are solved
// by elimination without a subtraction (solverFew), so that nothing is lost where a craft hardly ever leaves a group. More of them: by elimination in sparse
// rows, or by passes where they are very many (within: how exactly). Infinity where the end is never reached. Returns whether it all came out: where it did not, the values of a group are as they were.
function* solverGroupsWork(V,ids,from,end,to,p,price,over,within,spend=solverUncounted){
  const n=ids.length, where=new Int32Array(V.length).fill(-1), number=new Int32Array(n), low=new Int32Array(n), next=new Uint32Array(n), stack=new Int32Array(n), path=new Int32Array(n), CLOSED=0x7fffffff, few=solverFew(); for(let x=0;x<n;x++) where[ids[x]]=x;
  // walk: goes on until a group is found that takes longer (it is returned), a while has passed (0), or all is done (null). Of a closed position low is its number in its group, and next the group.
  let count=0, top=0, d=-1, at=0, groups=0, fine=true, looked=0; const open=x=>{ number[x]=low[x]=++count; next[x]=from[x]; stack[top++]=x; path[++d]=x; };
  const walk=()=>{
    for(let looks=0;;){
      if(d<0){ while(at<n && number[at]) at++; if(at===n) return null; if(++looks>50000) return 0; open(at); }
      const v=path[d]; let down=false;
      while(next[v]<end[v]){ const w=where[to[next[v]++]]; if(w<0) continue; if(!number[w]){ open(w); down=true; break; } if(number[w]<low[v]) low[v]=number[w]; }
      if(down) continue; d--; if(d>=0 && low[v]<low[path[d]]) low[path[d]]=low[v];
      if(low[v]!==number[v]) continue;
      let a=top; do a--; while(stack[a]!==v); const m=top-a; top=a; groups++; for(let k=0;k<m;k++){ const x=stack[a+k]; number[x]=CLOSED; low[x]=k; next[x]=groups; }
      if(m===1){ looked+=1+end[v]-from[v]; let sum=price[v]; for(let e=from[v],z=end[v];e<z;e++) sum+=p[e]*V[to[e]]; V[ids[v]]=sum*over[v]; }
      else if(m<=SOLVER_GROUP){ few.begin(m); looked+=m*m*m; for(let k=0;k<m;k++){ const x=stack[a+k], f=over[x]; looked+=end[x]-from[x]; let b=price[x]*f, out=0; for(let e=from[x],z=end[x];e<z;e++){ const w=where[to[e]], q=p[e]*f; if(w>=0 && number[w]===CLOSED && next[w]===groups) few.link(k,low[w],q); else { out+=q; b+=q*V[to[e]]; } } few.row(k,b,out); } const v=few.solve(); for(let k=0;k<m;k++) V[ids[stack[a+k]]]=v[k]; }
      else return stack.slice(a,a+m);
    }
  };
  for(let got;;){
    got=walk(); spend(looked); looked=0; if(got===null) break; yield {what:"solve"}; if(!got) continue; const m=got.length, group=groups, mine=w=>w>=0 && number[w]===CLOSED && next[w]===group;
    // (Nothing leads out of it: the end is never reached.)
    let leaves=false; for(let k=0;k<m && !leaves;k++) for(let e=from[got[k]],z=end[got[k]];e<z;e++) if(!mine(where[to[e]])){ leaves=true; break; } if(!leaves){ for(const x of got) V[ids[x]]=Infinity; continue; }
    if(m>=SOLVER_DIRECT){ const list=solverSorted(Int32Array.from(got,x=>ids[x]),V), pick=(Kind,of)=>Kind.from(list,i=>of[where[i]]); if(yield* solverPassesWork(V,list,{from:pick(Uint32Array,from),end:pick(Uint32Array,end)},to,p,pick(Float64Array,price),pick(Float64Array,over),within,spend)) continue; if(m>SOLVER_SPARSE){ fine=false; continue; } }
    const own=new Float64Array(m), acts=Array.from(got,(x,k)=>{ const f=over[x], t=[], q=[]; let b=price[x]*f; for(let e=from[x],z=end[x];e<z;e++){ const w=where[to[e]]; if(mine(w)){ t.push(low[w]); q.push(p[e]*f); } else b+=p[e]*f*V[to[e]]; } own[k]=b; return {m:k,to:t,p:q}; }), v=yield* solverExactValuesWork(m,k=>acts[k],own,0,null,spend); for(let k=0;k<m;k++) V[ids[got[k]]]=v[k];
  }
  return fine;
}
// The equations of a few positions that lead back to each other: v(i) = b(i) + sum of q(i, j) v(j), where the q of a row and what leaves the group (out) make up 1. Solved by elimination in which no
// two numbers are subtracted: what is left of a row's own share is known as the sum of all others and out (Grassmann, Taksar and Heyman). link: q more from i to j.
function solverFew(){
  let m=0; const A=new Float64Array(SOLVER_GROUP*SOLVER_GROUP), b=new Float64Array(SOLVER_GROUP), out=new Float64Array(SOLVER_GROUP), left=new Float64Array(SOLVER_GROUP), v=new Float64Array(SOLVER_GROUP);
  return {begin(n){ m=n; A.fill(0,0,n*n); }, link(i,j,q){ A[i*m+j]+=q; }, row(i,x,y){ b[i]=x; out[i]=y; },
    solve(){
      for(let k=m-1;k>=0;k--){
        let d=out[k]; for(let j=0;j<k;j++) d+=A[k*m+j]; left[k]=d;
        for(let i=0;i<k;i++){ const q=A[i*m+k]; if(q===0) continue; if(!(d>0)){ b[i]=Infinity; continue; } const f=q/d; for(let j=0;j<k;j++) if(j!==i) A[i*m+j]+=f*A[k*m+j]; out[i]+=f*out[k]; b[i]+=f*b[k]; }
      }
      for(let k=0;k<m;k++){ let sum=b[k]; if(!(left[k]>0)){ v[k]=Infinity; continue; } for(let j=0;j<k;j++){ const q=A[k*m+j]; if(q!==0) sum+=q*v[j]; } v[k]=sum/left[k]; }
      return v;
    }};
}
// Solves the same equations by passes over
// the equations: one position after another, forwards and backwards, until no value moves by more than one part in 10^12 (or
// by more than within).
// Plain passes are slow where a craft can go round for long among these positions. So after a few of them come rounds that
// look at how each pass moves the values and take the combination of them that leaves the smallest change (GMRES, with the
// passes as what it is preconditioned with, restarted after SOLVER_ROUND of them). Returns whether the values fit; when they do
// not, V is as it was.
function solverPasses(...given){ return solverRun(solverPassesWork(...given)); }
// (ids: each place once. The results of ids[i] are the entries at.from[i] to at.end[i] of to and p; or at is one list of where they begin, one after another.)
function* solverPassesWork(V,ids,at,to,p,price,over,within,spend=solverUncounted,once=false){
  // (Every round of them keeps as many lists of values: with very many positions the rounds are shorter, and there are more of them.)
  const enough=within||1e-12, n=ids.length, from=at.from||at, end=at.end||at.subarray(1), K=Math.min(SOLVER_ROUND,n,Math.max(12,Math.floor(4e7/n))), last=Math.ceil(SOLVER_ROUNDS*SOLVER_ROUND/Math.max(1,K)), inside=new Uint8Array(V.length), was=new Float64Array(n); for(let i=0;i<n;i++){ inside[ids[i]]=1; was[i]=V[ids[i]]; }
  // (What comes from outside of the set has to have a value. A position that has none yet begins with what comes from there.)
  const back=()=>{ for(let i=0;i<n;i++) V[ids[i]]=was[i]; return false; };
  for(let i=0;i<n;i++){ let c=price[i]; for(let e=from[i],z=end[i];e<z;e++) if(!inside[to[e]]) c+=p[e]*V[to[e]]; c*=over[i]; if(!(c<Infinity)) return back(); if(!(V[ids[i]]<Infinity)) V[ids[i]]=c; }
  // (A value far below the largest one need not be so exact: that is of use for visits, which go down to nothing.)
  let all=2*n; for(let i=0;i<n;i++) all+=2*(end[i]-from[i]);
  let least=0; const size=()=>{ let most=0; for(let i=0;i<n;i++){ const v=V[ids[i]]; if(v>most) most=v; } least=1e-9*most; };
  // One pass forwards and one backwards over the values. Returns the largest move.
  const pass=()=>{
    let most=0; spend(all);
    for(let i=0;i<n;i++){ let sum=price[i]; for(let e=from[i],z=end[i];e<z;e++) sum+=p[e]*V[to[e]]; sum*=over[i]; const at=ids[i]; let d=(sum-V[at])/(sum+least); if(d<0) d=-d; if(d>most) most=d; V[at]=sum; }
    for(let i=n-1;i>=0;i--){ let sum=price[i]; for(let e=from[i],z=end[i];e<z;e++) sum+=p[e]*V[to[e]]; sum*=over[i]; const at=ids[i]; let d=(sum-V[at])/(sum+least); if(d<0) d=-d; if(d>most) most=d; V[at]=sum; }
    return most;
  };
  for(let k=0;k<(n>20000?SOLVER_FEW_PASSES:SOLVER_FIRST_PASSES);k++){ if(n>200000) yield {what:"solve"}; size(); if(pass()<=enough) return true; }
  // The same without the prices: only what the values pass on to each other. y: a value for every position of V, 0 for those outside of the set.
  const y=new Float64Array(V.length), only=()=>{
    for(let i=0;i<n;i++){ let sum=0; for(let e=from[i],z=end[i];e<z;e++) sum+=p[e]*y[to[e]]; y[ids[i]]=sum*over[i]; }
    for(let i=n-1;i>=0;i--){ let sum=0; for(let e=from[i],z=end[i];e<z;e++) sum+=p[e]*y[to[e]]; y[ids[i]]=sum*over[i]; } };
  const x=new Float64Array(n), scale=new Float64Array(n), basis=[new Float64Array(n)], H=Array.from({length:K+1},()=>new Float64Array(K)), dot=(a,b)=>{ let s=0; for(let i=0;i<n;i++) s+=a[i]*b[i]*scale[i]; return s; };
  for(let round=0;round<Math.max(SOLVER_ROUNDS,Math.min(last,80));round++){
    // (Every value counts by its own size.)
    size(); for(let i=0;i<n;i++){ const v=x[i]=V[ids[i]]; scale[i]=1/(v*v+least*least+1e-300); }
    if(pass()<=enough) return true; const first=basis[0]; for(let i=0;i<n;i++) first[i]=V[ids[i]]-x[i];
    const length=Math.sqrt(dot(first,first)); if(!(length>0) || !(length<Infinity)) return back(); for(let i=0;i<n;i++) first[i]/=length;
    const c=new Float64Array(K), sn=new Float64Array(K), g=new Float64Array(K+1); g[0]=length; let k=0;
    while(k<K){
      if(!basis[k+1]) basis.push(new Float64Array(n));
      if(n>20000 || (k&15)===15) yield {what:"solve"}; const v=basis[k], w=basis[k+1]; for(let i=0;i<n;i++) y[ids[i]]=v[i]; only(); for(let i=0;i<n;i++) w[i]=v[i]-y[ids[i]]; spend(all+4*n*(k+1));
      for(let j=0;j<=k;j++){ const b=basis[j], h=dot(w,b); H[j][k]=h; for(let i=0;i<n;i++) w[i]-=h*b[i]; }
      const h=Math.sqrt(dot(w,w)); if(h>0) for(let i=0;i<n;i++) w[i]/=h;
      for(let j=0;j<k;j++){ const a=H[j][k], b=H[j+1][k]; H[j][k]=c[j]*a+sn[j]*b; H[j+1][k]=c[j]*b-sn[j]*a; }
      const a=H[k][k], r=Math.sqrt(a*a+h*h); if(!(r>0)) break; c[k]=a/r; sn[k]=h/r; H[k][k]=r; g[k+1]=-sn[k]*g[k]; g[k]*=c[k]; k++;
      if(!(h>0) || Math.abs(g[k])<0.03*enough*Math.sqrt(n)) break;
    }
    const q=new Float64Array(K); for(let j=k-1;j>=0;j--){ let s=g[j]; for(let m=j+1;m<k;m++) s-=H[j][m]*q[m]; q[j]=s/H[j][j]; }
    for(let j=0;j<k;j++){ const b=basis[j], f=q[j]; for(let i=0;i<n;i++) x[i]+=f*b[i]; }
    for(let i=0;i<n;i++){ if(!(x[i]>-Infinity && x[i]<Infinity)) return back(); V[ids[i]]=x[i]; }
  }
  return !once && (yield* solverRefineWork(V,ids,{from,end},to,p,price,over,enough,spend)) || back();
}
// Where the passes above don't come to rest. That happens in large groups with a few places that move on slowly for long: the rounds end at a small move on average, and with many places at rest a few that are
// not count for too little, so round after round ends where it began, just above what is allowed. (A shield with Fluxes: a group of 72,000 positions stays at moves of 1.1 * 10^-12. The elimination takes
// 20 seconds for it.) The values are all but solved then. So what is wrong with them (off) is worked out in twice the digits, and the same equations say how much each of them is off by it: that is taken off. (low:
// what a value has beyond its own digits.)
// They are taken only with a proof of how far off they can still be. Say v = f (price + sum of p v) with f = over, and B v is what is left of v when that sum is taken from it: (B v)(i) = v(i) - f sum of p v. All
// p are 0 or more, so a list w above 0 with B w above 0 everywhere shows that B has an inverse without a number below 0. With B w >= v everywhere and no value off by more than part * v, no error is above
// part * w. w comes from the same passes; what they are wrong by does not matter, for B w is looked at afterwards, with the rounding of its sums on the safe side. The largest error has to be no more than
// enough, as a part of its value. (Against v and not against 1: small values have to be as exact as large ones.) Returns whether that was shown; where not, the elimination has to do it.
function* solverRefineWork(V,ids,at,to,p,price,over,enough,spend){
  const n=ids.length, {from,end}=at, up=new Float64Array(n), down=new Float64Array(n), size=new Float64Array(n), a=new Float64Array(V.length), b=new Float64Array(V.length), low=new Float64Array(V.length), E=2**-52; let all=0, far=0; for(let i=0;i<n;i++) all+=1+end[i]-from[i];
  for(let turn=0;turn<4;turn++){
    // (sum and rest: the sum so far and what it has lost by rounding. A product is split up for that: Dekker, Veltkamp. What rest itself loses is far below that: the last part of off.)
    let part=0;
    for(let i=0;i<n;i++){
      let sum=price[i], rest=0; for(let e=from[i],z=end[i];e<z;e++){ const x=p[e], y=V[to[e]], q=x*y, cx=134217729*x, hx=cx-(cx-x), lx=x-hx, cy=134217729*y, hy=cy-(cy-y), ly=y-hy, s=sum+q, t=s-sum; rest+=((hx*hy-q)+hx*ly+lx*hy)+lx*ly+((sum-(s-t))+(q-t))+x*low[to[e]]; sum=s; }
      const f=over[i], v=V[ids[i]], q=sum*f, cx=134217729*sum, hx=cx-(cx-sum), lx=sum-hx, cy=134217729*f, hy=cy-(cy-f), ly=f-hy, off=(q-v)+(((hx*hy-q)+hx*ly+lx*hy)+lx*ly+rest*f-low[ids[i]]), long=8+end[i]-from[i]; if(!(v>0 && off>-Infinity && off<Infinity)) return false;
      const one=(off<0?-off:off)*(1+8*E)+4*long*long*E*E*q; if(turn && one>part*size[i]) part=one/size[i]; up[i]=off>0?off/f:0; down[i]=off<0?-off/f:0;
    }
    if(spend(SOLVER_WEIGHTS.exact*all)) yield {what:"solve"};
    // far: no error is above part * far * the value. (size: the values that it was worked out against.)
    if(turn && part*far*(1+8*E)<=0.9*enough) return true;      // (the rest of enough: the value itself has no more digits)
    a.fill(0); b.fill(0); if(!(yield* solverPassesWork(a,ids,at,to,p,up,over,1e-3,spend,true)) || !(yield* solverPassesWork(b,ids,at,to,p,down,over,1e-3,spend,true))) return false;
    for(let i=0;i<n;i++){ const j=ids[i], v=V[j], more=low[j]+(a[j]-b[j]), s=v+more; low[j]=more-(s-v); V[j]=s; if(!(s>0)) return false; }
    if(turn) continue;
    for(let i=0;i<n;i++){ size[i]=V[ids[i]]; up[i]=size[i]/over[i]; } a.fill(0); if(!(yield* solverPassesWork(a,ids,at,to,p,up,over,1e-3,spend,true))) return false;
    let least=Infinity, most=0; for(let i=0;i<n;i++){ let sum=0; for(let e=from[i],z=end[i];e<z;e++) sum+=p[e]*a[to[e]]; const w=a[ids[i]], low=(w-sum*over[i]*(1+(8+end[i]-from[i])*E))/size[i]; if(!(w>0)) return false; if(!(low>=least)) least=low; if(w/size[i]>most) most=w/size[i]; }
    spend(all); if(!(least>0)) return false; far=most/least*(1+8*E);
  }
  return false;
}
const SOLVER_MOST=1e12, SOLVER_GROUP=40, SOLVER_DIRECT=100, SOLVER_SPARSE=200000, SOLVER_FIRST_PASSES=20, SOLVER_FEW_PASSES=4, SOLVER_ROUND=80, SOLVER_ROUNDS=12;
const SOLVER_MIN_STEP=1e-9;
function solveCraft(C,opts){ return solverSolve(solverGraph(C,opts),null,opts); }

// ---------- Forgemarks in a lower limit ----------
// The search puts no Forgemark on a wanted modifier (solverMarksUntried), and nothing says whether a Reforge can bring back the very modifier that a mark has replaced. A lower
// limit has to hold all the same. So in one a mark can go on a wanted modifier too, and at each mark that turns the player may have it either way, whichever is better: what the rule functions
// say, or the same draw without the modifier that was marked, one of its tiers, or all of its group. Which one that was the search does not know: it can be any that the draw could give.
// Can a limit take in all that marks can do in this craft? Not with Upgrading Forgemarks or a Bloodvial, whose missing steps are others, nor on an item with a modifier that the planner does not know.
function solverMarksBounded(C,opts){
  if(solverMarksUntried(C,opts).includes("Bloodmark") || C.start.mods.some(m=>m.unknown)) return false; const up=craftMenu(C).find(a=>a.kind==="mark" && a.grade==="upgrading");
  return !up || C.itemLvl>MARK_GRADES.upgrading.maxItemLvl || !Object.keys(up.ledger).every(k=>toolAvailable(k,C.league||"challenge") && (opts&&opts.guessed || priceSource(keyName(k).name)!=="guess"));
}
// The menu's entries that are Fluxes: [[entry, action], ...].
const solverFluxEntries=menu=>menu.map((a,m)=>[m,a]).filter(e=>e[1].kind==="flux");
// The menu's entry for each grade of Forgemark: [[number of the grade, entry], ...].
const solverMarkEntries=menu=>SOLVER_GRADES.map((g,k)=>[k,menu.findIndex(a=>a.kind==="mark" && a.grade===g)]).filter(e=>e[1]>=0);
// The items that a mark on a wanted modifier of item s makes: [the wanted one, its side, the item without it]. (One that the craft cannot get back: no better than starting again at once.)
function solverMarkable(M,s){
  if(s===SOLVER_DEAD || s.r!=="rare" || s.pend || s.f.some(x=>x) || s.jf.prefix+s.jf.suffix>0 || solverMarkCount(s)>=M.maxMarks) return [];
  return M.T.flatMap((t,i)=>{ if(!s.t[i] || s.dz===i+1 || t.blood || s.c[i] || t.lost) return []; const u=solverClone(s); u.t[i]=0; u.nq&=~(1<<i); return [[i,t.side,solverFluxSet(M,u,i,0)]]; });
}
// What the next mark of item s can turn into without the modifier that it has replaced: a list of [[chance, item], ...], one for each part of the draw that may be missing. (Of the wanted modifiers
// and those of their groups: any of what the draw tells apart in one group. A part of one of them, some of its tiers, is never better than all or nothing of it. Of the counted ones: nothing, or as much as their largest cluster has.
// Only weights matter, not levels: what a Reforge brings is fractured, so neither the omen nor a note ever asks for its level.)
function solverReforges(M,s){
  if(s===SOLVER_DEAD || s.up || s.bm || !solverMarked(s)) return []; const x=solverMarks(s,"prefix")?"prefix":"suffix", g=s.mk[x].findIndex(n=>n>0), L=MARK_GRADES[SOLVER_GRADES[g]].minLvl, u=solverClone(s); u.mk[x][g]--;
  const raw=solverAdd(M,u,[x],L,"rare"); if(!raw) return []; const list=raw.map(([p,v])=>{ const i=M.T.findIndex((t,k)=>v.t[k] && !u.t[k]); if(i>=0){ v.f[i]=1; solverFluxSet(M,v,i,0); return [p,v,M.T[i].groups]; } const stays=solverFluxStays(M,u,v); if(stays>=0){ v.b[stays]--; v.jf[x]++; v.lk|=1<<M.btypes[stays].flux.at; return [p,v,M.btypes[stays].groups]; } if(v.j[x]>u.j[x]){ if(!M.leftovers) return [p,SOLVER_DEAD,null]; v.j[x]--; v.jf[x]++; return [p,v,null]; } return [p,SOLVER_DEAD,M.btypes[v.b.findIndex((n,k)=>n>u.b[k])].groups]; }).map(e=>e[1]!==SOLVER_DEAD && solverLockless(M,e[1])?[e[0],SOLVER_DEAD,e[2]]:e);
  // (other: the counted ones, and the part of the whole draw that their largest cluster has at most. The weight of the draw is that of a result over its chance.)
  const other=list.findIndex(e=>!e[2]); let most=0; if(other>=0){ const kx=Math.min(M.most,u.j[x]+u.jf[x]-solverLocked(M,u,x)), y=x==="prefix"?"suffix":"prefix", ky=Math.min(M.most,u.j[y]+u.jf[y]-solverLocked(M,u,y)), gone=new Set(); let own=M.free[x][L][kx][ky]; for(const k of M.named) if(u.b[k]) M.hits[k].forEach(c=>gone.add(c)); solverHeld(M,u).forEach(z=>M.crafts[z].clusters.forEach(c=>gone.add(c))); for(const c of gone) own-=M.cw[c][x][L]*(1-M.taken[x][kx][c])*(1-M.taken[y][ky][c]); most=list[other][0]*Math.min(1,Math.max(...M.cw.map(w=>w[x][L]))/own); }
  const out=[], seen=new Set(), less=(take,part)=>{ const key=take.join()+"|"+part; if(!take.length && !part || seen.has(key)) return; seen.add(key); let sum=0; const left=list.map(([p,v],k)=>[take.includes(k)?0:k===other?Math.max(0,p-part):p,v]).filter(e=>e[0]>1e-15); for(const e of left) sum+=e[0]; if(sum>1e-12) out.push(left.map(([p,v])=>[p/sum,v])); };
  less([],most); for(const e of list) if(e[2]){ const own=list.map((o,k)=>o[2] && o[2].some(g=>e[2].includes(g))?k:-1).filter(k=>k>=0); for(let bits=1;bits<1<<own.length;bits++){ const take=own.filter((k,n)=>bits>>n&1); less(take,0); less(take,most); } }
  return out;
}

// ---------- Omen of Whittling: is it worth a search with levels? ----------
// The least the craft can cost with the omen, however it is used: the cost if a Chaos Orb with the omen always took the
// modifier the plan would like to lose. (That can be a wanted one: "any three of these four", and the lowest of them is in the
// place of one that has to be there. The search with levels does not use the omen for that, so the limit has to allow for it.)
// It is worked out on the items the search has already (G, R: its graph and its solution at the prices priceOf). V: that least
// cost from every position. null when the time ran out in R or here: a plan that is not proven the cheapest says nothing about a
// lower limit.
function solverWhittleBound(G,R,opts){ return solverRun(solverBoundWork(G,R,opts)); }
const solverMenuPrice=(G,m,priceOf)=>solverApart(()=>Object.entries(G.menu[m].ledger).reduce((n,[k,q])=>n+q*priceOf(k),0));
function* solverBoundWork(G,R,opts){
  if(!R.converged) return null; const marks=opts&&opts.marks?solverMarkEntries(G.menu):[], reforge=marks.length?G.menu.findIndex(a=>a.kind==="reforge"):-1, fluxAt=opts&&opts.flux && G.M.flux?solverFluxEntries(G.menu):[];
  // (bone: with what a bone could do besides, solverRevealReadings and solverBareBone. The bare bones are steps behind the omen's.)
  const boned=!(opts&&opts.bone===false) && !!G.M.des, bare=boned?solverBareBones(G.menu):[], reveals=boned?[false,true].map(e=>[G.menu.findIndex(a=>a.kind==="reveal" && !!a.echoes===e),e]).filter(x=>x[0]>=0):[];
  const M=G.M, C=G.C, {parts,flat}=G, B=G.index.n, priceOf=opts&&opts.priceOf||C.p, price=solverApart(()=>G.whittles.map(a=>Object.entries(a.ledger).reduce((n,[k,q])=>n+q*priceOf(k),0))); let better=false, lost=false;
  // (The omen's steps come behind those of the graph, in the same arrays, and are taken away again: more, their places.)
  const {steps,results,held}=flat, blocks=flat.blocks.length, lists=flat.to.length, from=new Uint32Array(B), count=new Uint16Array(B), own=[], mark=flat.room.used;
  const barePrice=solverApart(()=>bare.map(a=>Object.entries(a.ledger).reduce((n,[k,q])=>n+q*priceOf(k),0)));
  const undo=()=>{ flat.steps=steps; flat.results=results; flat.held=held; flat.blocks.length=blocks; flat.to.length=lists; flat.close(); flat.room.back(mark); };
  try{
    for(let i=0;i<B;i++){
      if((i&16383)===16383) yield {what:"solve"}; if(G.done[i] || G.through[i] || G.seen && !G.seen[i]) continue; if(!G.safe[i]) lost=true; const s=G.index.stateOf(i);
      if(s===SOLVER_DEAD) continue;
      // (marks: with what Forgemarks could do besides, see above. flux: with what Fluxes could, solverFluxReadings.)
      const add=(m,to,p,c=solverMenuPrice(G,m,priceOf))=>{ let sum=c; to.forEach((j,k)=>{ sum+=p[k]*R.V[j]; }); if(sum<R.V[i]*(1-1e-9)) better=true; own.push([m,to,p,1]); };
      for(const [m,a] of fluxAt) for(const outs of solverFluxReadings(M,s,a.to)){ const to=new Map(); for(const [p,v] of outs){ const j=G.index.of(v); if(j==null) return null; to.set(j,(to.get(j)||0)+p); } if(!to.has(i)) add(m,[...to.keys()],[...to.values()]); }
      if(boned){ const mixed=(m,outs,c)=>{ const to=new Map(); for(const [p,v] of outs){ const j=G.index.of(v); if(j==null) return false; to.set(j,(to.get(j)||0)+p); } if(!to.has(i)) add(m,[...to.keys()],[...to.values()],c); return true; };
        for(const [m,e] of reveals) for(const outs of solverRevealReadings(M,s,e)) if(!mixed(m,outs)) return null;
        for(let e=0;e<bare.length;e++) for(const o of solverBareBone(M,s,bare[e])) if(!mixed(G.menu.length+G.whittles.length+e,[o],barePrice[e])) return null; }
      if(marks.length){
        for(const [,side,u] of solverMarkable(M,s)) for(const [g,m] of marks){ const v=solverClone(u); v.mk[side][g]++; const j=G.index.of(v); if(j==null) return null; add(m,[j],[1]); }
        for(const mix of solverReforges(M,s)){ const to=new Map(); for(const [p,v] of mix){ const j=G.index.of(v); if(j==null) return null; to.set(j,(to.get(j)||0)+p); } add(reforge,[...to.keys()],[...to.values()]); }
      }
      const less=s.r!=="rare" || s.u || solverMarked(s) || s.q?null:solverRemove(M,s,M.sides); if(less) G.whittles.forEach((a,q)=>{
        if(!(price[q]<R.V[i]) || C.itemLvl<a.minLvl) return;
        for(const [,u] of less){
          if(u===SOLVER_DEAD) continue; const w=parts.spots.of(u), d=w==null?-1:parts.spotDraw[w*parts.per+M.levels.indexOf(a.minLvl)]; if(d<0) continue;
          let sum=price[q]; const to=[], p=[]; for(let x=parts.drawOf[d];x<parts.drawOf[d+1];x++){ to.push(parts.drawTo[x]); p.push(parts.drawP[x]); sum+=parts.drawP[x]*R.V[parts.drawTo[x]]; } if(sum<R.V[i]*(1-1e-9)) better=true;
          const at=to.indexOf(i), stay=at<0?0:p[at]; if(stay>=1-1e-12) continue; if(at>=0){ to.splice(at,1); p.splice(at,1); } const again=1/(1-stay); own.push([G.menu.length+q,to,stay?p.map(x=>x*again):p,stay?again:1]);
        }
      });
      if(own.length){ const places=flat.places, was=[flat.from[i],flat.count[i]]; flat.open(i,own.length); from[i]=flat.from[i]; count[i]=own.length; flat.from[i]=was[0]; flat.count[i]=was[1]; flat.places=places; for(const [m,to,p,again] of own) flat.add(m,to,p,0,to.length,again); own.length=0; }
    }
    const wide=Object.assign(Object.create(SolverGraph.prototype),G,{menu:G.menu.concat(G.whittles,bare),gone:G.gone?Uint8Array.from([...G.gone,...G.whittles.map(()=>0),...bare.map(()=>0)]):null,more:{from,count}});
    // (An item from which the craft may never be finished without the omen can be one from which it is with it: the omen spares a modifier that could not be put back. So which items count is
    // worked out again with the omen's steps.)
    if(lost){ const {safe,first}=yield* solverSafeWork(flat,G.done,G.seen?G.seen.slice():null,wide.gone,false,wide.more); if(safe.some((x,i)=>x && !G.safe[i])){ Object.assign(wide,{safe,first}); better=true; } }
    // (Better nowhere: then the plan in hand is the best with the omen too.)
    if(!better) return {least:R.expected,V:R.V};
    const S=yield* solverSolveWork(wide,priceOf,Object.assign({},opts,{from:{flat,taken:R.taken},upper:R.V})); return S.converged?{least:S.expected,V:S.V}:null;
  } catch(e){ if(e!==SOLVER_FULL && e!==SOLVER_SPENT) throw e; return null; } finally{ undo(); }
}
// ---------- a lower limit that knows the levels ----------
// What no craft can cost less than, where Omen of Whittling is a step (docs/review/remaining-mechanics.md, section 21: the argument). A graph like the one of
// solverLevelWork, with one difference: whatever a note does not say, the player may choose. What really happens is always one of the choices, or an average over
// some of them, and an average is never below the least. So no craft costs less than the best way through this graph.
// Two chances only are in it: those of the graph without levels (which goes by how many modifiers are on the item, solverAdd), and the level of a new modifier, by the
// weights of its kind (M.lv.draw, whatever is on the item). Nothing is guessed of a modifier that is on the item already.
// The levels that wanted modifier i can have on an item: [lowest, highest]. crafted: the item has it as a crafted one.
function solverLimitLevels(M,i,crafted){
  const C=M.C, t=M.T[i], all=C.start.mods.filter(m=>simSatisfies(m,t.flat)).map(m=>modLevel(C,m));
  if(t.des) all.push(desWantedLevel(C,t.flat)); else {
    const raw=M.base.mods.find(m=>m.id===t.id && m.type===t.side && !m.des);
    if(raw && (!crafted || t.either)) eligibleTiers(raw,0,C.itemLvl).forEach(x=>{ if(x.i<=t.tier) all.push(x.t.ilvl); });
    if(raw && crafted && M.flux && M.flux.of[i]) raw.tiers.forEach((x,ti)=>{ if(ti<=t.tier && x.ilvl<=C.itemLvl) all.push(tierLevel(raw,ti,true)); });      // (one that a Flux has made of another crafted one)
    if(crafted) t.essU.concat(t.essR).forEach(r=>all.push(modLevel(C,Object.assign({},r.output,{ti:r.ti,crafted:true}))));
  }
  return all.length?[Math.min(...all),Math.max(...all)]:[0,Infinity];
}
// (SOLVER_NO_LIMIT: something is missing or has no room in the lists, so that a choice would not have all that can happen. Then there is no limit.)
const SOLVER_NO_LIMIT=Symbol("no limit"), SOLVER_LIMIT_ITEMS=5000;
function* solverLimitGraphWork(G,opts){
  opts=opts||{}; const M=solverLines(G.M,opts.lines,null,true), {notes}=(M.even=true,M), {menu:plain,whittles,parts,index}=G, menu=plain.concat(whittles,[{kind:"roll",ledger:{}}]), marks=opts.marks?solverMarkEntries(plain):[], reforge=plain.findIndex(a=>a.kind==="reforge"), freeAt=menu.length-1, fluxAt=solverFluxEntries(plain), boned=opts.bone!==false && !!G.M.des, bareAt=menu.length, bare=boned?solverBareBones(plain):[], reveals=boned?[false,true].map(e=>[plain.findIndex(a=>a.kind==="reveal" && !!a.echoes===e),e]).filter(x=>x[0]>=0):[], B=index.n, D=parts.drawSpot.length, room=opts.room||G.room||new SolverRoom(), maxStates=opts.maxStates||Infinity;
  const none=why=>({limited:why}); if(!room.holds(SOLVER_BEGIN)) return none("memory"); menu.push(...bare);
  const mark=room.used, back=why=>{ room.back(mark); return none(why); };
  try{
    const base=new SolverList(Int32Array,room), note=new SolverList(Int32Array,room), at=new SolverPairs(room), flat=new SolverFlat(room), empty=notes.listOf([]), levels=new Map(), levelsOf=(i,c)=>{ const k=2*i+(c?1:0); if(!levels.has(k)) levels.set(k,solverLimitLevels(M,i,c)); return levels.get(k); };
    // The cut of an item: at the line of every wanted modifier on it that can be removed, and just above the highest level that it can have.
    const cutOf=s=>{ const ends=[]; for(let i=0;i<M.n;i++) if(s.t[i] && !s.f[i]) for(const e of [s.c[i]?M.T[i].madeLine:M.T[i].line,M.T[i].above]) if(e && !ends.includes(e)) ends.push(e); const q=notes.cutOf(ends.sort((a,b)=>a-b)); if(q.id>=256) throw SOLVER_NO_LIMIT; return q; };      // (add, in solverNotes, has room for so many)
    const lists=new Array(B), cuts=new Array(B), stateOf=b=>index.stateOf(b); let dead=-1;
    for(let b=0;b<B;b++){ if((b&16383)===16383) yield {what:"limit"}; const s=stateOf(b); if(s===SOLVER_DEAD){ lists[b]=empty; cuts[b]=null; dead=b; continue; } lists[b]=G.done[b]?empty:notes.listOf(solverKinds(M,s)); cuts[b]=cutOf(s); }
    const spotList=new Array(parts.spots.n).fill(null), spotCut=new Array(parts.spots.n).fill(null), spotOf=w=>{ if(!spotList[w]){ const u=parts.spots.stateOf(w); spotList[w]=notes.listOf(solverKinds(M,u)); spotCut[w]=cutOf(u); } return w; };
    const passes=b=>{ if(!G.through[b] || G.flat.count[b]!==1) return -1; const u=G.flat.from[b]; return parts.n[u]===1 && parts.to[parts.of[u]]<0?-1-parts.to[parts.of[u]]:-1; };
    const item=(b,n)=>{ if(!lists[b].n) n=0; let i=at.get(b,n); if(i<0){ const d=passes(b); if(d>=0) i=drawn(d,lists[b],cuts[b],n); else { i=base.push(b); note.push(n); } at.set(b,n,i); } return i; };
    // A mix is [[place, chance], ...]. blend: several of them, each with a chance, as one. choice: the place where the player takes any one of these mixes (a mix that is one
    // place, and no other: that place). It costs nothing.
    // (Few places: a look through them is quicker than a Map.)
    const blend=list=>{ if(list.length===1 && list[0][1]===1 && list[0][0].length===1) return list[0][0]; let n=0; for(const e of list) n+=e[0].length; const out=[];
      if(n<=24){ for(const [mix,p] of list) for(const [j,q] of mix){ let k=0; while(k<out.length && out[k][0]!==j) k++; if(k<out.length) out[k][1]+=p*q; else out.push([j,p*q]); } return out; }
      const by=new Map(); for(const [mix,p] of list) for(const [j,q] of mix){ const e=by.get(j); if(e) e[1]+=p*q; else { const own=[j,p*q]; by.set(j,own); out.push(own); } } return out; };
    // (A mix has a number: -1-j where it is the place j and no other, else that of its places and chances, the places in their order. A choice goes by the numbers of its mixes, each once, in their order. Its room is counted
    // by the texts that its steps are put in order by.)
    const mixed=new SolverLists(), chosen=new SolverLists(), chosenAt=[], line=[], sorted=mix=>{ for(let k=1;k<mix.length;k++) if(mix[k][0]<mix[k-1][0]) return mix.slice().sort((a,b)=>a[0]-b[0]); return mix; };
    const mixNumber=mix=>{ if(mix.length===1 && mix[0][1]===1) return -1-mix[0][0]; let n=0; for(const [j,p] of sorted(mix)){ line[n++]=j; line[n++]=p; } return mixed.number(line,n); };
    // (ids: the numbers of the mixes; mixes: a function that gives them, asked only where the choice is new.)
    const chosenOf=(ids,mixes)=>{ ids.sort((a,b)=>a-b); let n=0; for(let k=0;k<ids.length;k++) if(!k || ids[k]!==ids[n-1]) ids[n++]=ids[k]; if(n>=2**SOLVER_STEPS) throw SOLVER_NO_LIMIT; const had=chosen.number(ids,n); if(had<chosenAt.length) return chosenAt[had];
      const texts=new Map(); for(const mix of mixes()){ const l=sorted(mix); texts.set(l.map(x=>x[0]+":"+x[1]).join(";"),l); } const names=[...texts.keys()].sort(); room.take(2*names.join("|").length+100); const i=base.push(-1-D); note.push(0); chosenAt.push(i);
      flat.open(i,names.length); for(const name of names){ const l=texts.get(name); flat.add(freeAt,l.map(x=>x[0]),l.map(x=>x[1]),0,l.length,1); } return i; };
    const choice=mixes=>{ const ids=mixes.map(mixNumber); if(ids.length && mixes[0].length===1 && ids.every(x=>x===ids[0])) return mixes[0][0][0]; return chosenOf(ids,()=>mixes); };
    const any=places=>{ if(places.length && places.every(j=>j===places[0])) return places[0]; return chosenOf(places.map(j=>-1-j),()=>[...new Set(places)].map(j=>[[j,1]])); };
    // What one that comes with the change c makes of a note, with the chance of each: the level is drawn.
    const comes=(list,n,c,L,place)=>{ const from=c.from||[[c.key,1]], all=from.reduce((v,x)=>v+x[1],0); return blend(from.map(([key,w])=>[notes.add(list,n,c.i,key,L).map(([n2,q])=>[place(n2),q]),w/all])); };
    // The draw d of G from an item with this list, this cut and this note.
    const drawn=(d,list,L,n)=>{
      if(!list.n) n=0; let i=at.get(B+d,n); if(i>=0) return i; const mixes=[]; for(let x=parts.drawOf[d];x<parts.drawOf[d+1];x++){ const c=parts.changes[parts.drawC[x]], b=parts.drawTo[x], p=parts.drawP[x]; mixes.push([G.done[b] || b===dead?[[item(b,0),1]]:c?comes(list,n,c,L,n2=>item(b,n2)):[[any(notes.move(list,n,L,cuts[b]).map(([n2])=>item(b,n2))),1]],p]); }
      const mix=blend(mixes); if(mix.length>=2**16) throw SOLVER_NO_LIMIT; i=base.push(-1-d); note.push(n); at.set(B+d,n,i); flat.open(i,1); flat.add(freeAt,mix.map(x=>x[0]),mix.map(x=>x[1]),0,mix.length,1); return i; };
    // (The note of a real item: its unwanted modifiers with their levels, as solverPosition finds them, and the cut above.)
    const noteOf=st=>{ const s=solverPosition(Object.assign({},M,{notes:{cutOf:()=>null,read:found=>({note:found})}}),st); return s===SOLVER_DEAD || !s.note?0:notes.read(s.note,cutOf(s)).note; }, startNote=noteOf(craftStart(M.C));
    // What becomes of the note n where a result has the change c and leads to an item with list2 and L2 (place: of a note there): a mix.
    const after=(list,L,n,c,list2,L2,place)=>{
      if(!list2.n || c && c.z===1) return [[place(0),1]]; if(c && c.z===2) return [[place(startNote),1]];
      if(c && c.z) return c.i==null?[[place(0),1]]:comes(empty,0,c,L2,place);
      if(c && c.turn && c.i!=null) return [[any(notes.turn(list,n,c,L,L2).map(([n2])=>place(n2))),1]];
      const gone=c && c.o!=null, rest=gone?notes.without(list,c.o):list, ways=gone?notes.ways(list,n,c.o,c.best):[[[1,[n]]]];
      const left=set=>{ const to=new Set(); for(const m of set) for(const [n2] of notes.move(rest,m,L,L2)) to.add(n2); return c && c.i!=null?choice([...to].map(m=>comes(rest,m,c,L2,place))):any([...to].map(place)); };
      const own=ways.map(way=>blend(way.map(([p,set])=>[[[left(set),1]],p]))); return own.length===1?own[0]:[[choice(own),1]]; };
    const results=(b,n,u)=>{ const mixes=[]; for(let x=parts.of[u],z=x+parts.n[u];x<z;x++){ const t=parts.to[x], c=parts.changes[parts.c[x]];
      if(t<0){ const d=-1-t, w=spotOf(parts.drawSpot[d]); mixes.push([after(lists[b],cuts[b],n,c,spotList[w],spotCut[w],n2=>drawn(d,spotList[w],spotCut[w],n2)),parts.p[x]]); }
      else mixes.push([G.done[t] || t===dead?[[item(t,0),1]]:after(lists[b],cuts[b],n,c,lists[t],cuts[t],n2=>item(t,n2)),parts.p[x]]); } return blend(mixes); };
    // What holds for every note of an item of G, worked out once (as long as it is among the last few thousand asked for): the item, for the omen what is left after each removal (as its spot, -1: lost for good, -2: none that
    // is known; and the kind that goes), and the steps that G does not have: entry of the menu, and the results of it: chance, item of G (-1: none), change.
    // (What Forgemarks could do besides: solverMarkable, solverReforges. What a bone could do besides: solverRevealReadings, solverBareBone.)
    const items=new Map(), itemOf=b=>{ let e=items.get(b); if(e) return e; const s=stateOf(b), rare=s!==SOLVER_DEAD && s.r==="rare", less=whittles.length && rare?solverRemove(M,s,M.sides):null, more=[];
      const at_=v=>{ const j=index.of(v); return j==null?-1:j; }, put=(m,outs)=>more.push([m,outs.map(([p,v,,c])=>[p,at_(v),c])]);
      if(!G.done[b]){
        if(opts.flux && M.flux) for(const [m,a] of fluxAt) for(const outs of solverFluxReadings(M,s,a.to)) more.push([m,outs.map(([p,v,,c])=>[p,v===SOLVER_DEAD?-1:at_(v),c])]);
        if(boned){ for(const [m,e] of reveals) for(const outs of solverRevealReadings(M,s,e)) put(m,outs); bare.forEach((a,e)=>{ for(const o of solverBareBone(M,s,a)) put(bareAt+e,[o]); }); }
        if(marks.length){ for(const [,side,u] of solverMarkable(M,s)) for(const [g,m] of marks){ const v=solverClone(u); v.mk[side][g]++; put(m,[[1,v]]); } for(const mix of solverReforges(M,s)) put(reforge,mix); } }
      e={s,less:less && less.map(([,u,,c])=>{ const w=u===SOLVER_DEAD?-1:parts.spots.of(u); return [w==null?-2:w,c?c.o:null]; }),more}; if(items.size>=SOLVER_LIMIT_ITEMS) items.clear(); items.set(b,e); return e; };
    // Every modifier that, by all that is known, can be the lowest of those that can be removed. Of each: what is left (w), how many of them there are that are alike (k: only where they
    // have the lowest level for certain, all of them) and the notes that can be left. sure: just these have the lowest level, all the same, and any one of them goes, each as likely.
    const lowest=(b,n)=>{
      const {s,less}=itemOf(b), list=lists[b], L=cuts[b]; if(!less) return null;
      const on=M.T.map((t,i)=>s.t[i] && !s.f[i]?levelsOf(i,!!s.c[i]):null).filter(Boolean), c=list.n?notes.least(list,n):0, from=c>1?M.lines[c-2]:c?0:Infinity, to=c && c<=M.lines.length?M.lines[c-1]-1:Infinity, out=[]; let unknown=false, x=0;
      const under=k=>on.every((r,j)=>j===k || on[k][0]<=r[1]) && on[k][0]<=to, high=Math.min(Infinity,...on.map(r=>r[1])), low=new Map(); for(const [,g,r] of list.n?notes.lowest(list,n,L,true)||[]:[]){ if(!low.has(g)) low.set(g,[]); low.get(g).push(r); }
      // (The results of solverRemove: the wanted ones first, in their order.)
      for(const [w,o] of less){
        if(x<on.length){ const k=x++; if(under(k)) out.push({w,k:1,of:on[k]}); continue; }
        if(o!=null){ if(from<=high && low.has(o)) out.push({w,g:o,rest:low.get(o)}); continue; } unknown=true; out.push({w,k:1,of:null}); }
      // One and the same level for certain?
      const level=Math.min(from,...on.map(r=>r[0])); let sure=!unknown && on.every(r=>r[0]>level || r[1]===level) && (from>level || to===level);
      if(sure && from===level){ const many=new Map(); if(list.n<3) (list.n===1?[n]:notes.pairOf(n)).forEach((v,k)=>{ if(v===c) many.set(list.kinds[k],(many.get(list.kinds[k])||0)+1); }); else { const {q,at}=list.notes[n], part=q.of[c]; if(q.lo[part]!==c-1 || q.hi[part]!==c) sure=false; else list.sorts.forEach((g,y)=>{ if(at[y][part]) many.set(g,at[y][part]); }); } for(const o of out) if(o.g!=null){ o.k=many.get(o.g)||0; if(!o.k) sure=false; } }
      return {out,sure}; };
    // (Can the omen be used on item s, by what is known of it?)
    const noted=s=>s.r==="rare" && !s.u && !s.pend && !s.q && !solverMarked(s) && !M.btypes.some((t,k)=>t.flag==="x" && s.b[k]);
    const omen=(b,n,a,held)=>{
      const {s}=itemOf(b); if(s===SOLVER_DEAD || !noted(s)) return null; const got=held.got===undefined?held.got=lowest(b,n):held.got; if(!got) return null; const mixes=[]; let whole=got.sure;
      for(const {w,k,rest} of got.out){
        // (An item that is lost for good: no better than starting again at once, so it need not be among the choices.)
        if(w===-1){ if(dead<0) whole=false; else mixes.push([[[item(dead,0),1]],k]); continue; } const d=w<0?-1:parts.spotDraw[w*parts.per+M.levels.indexOf(a.minLvl)]; if(d===-1) throw SOLVER_NO_LIMIT; if(d<0){ whole=false; continue; }
        spotOf(w); const l2=spotList[w], L2=spotCut[w], left=rest?[...new Set(rest)]:lists[b].n?notes.move(lists[b],n,cuts[b],L2).map(([m])=>m):[0]; mixes.push([[[any(left.map(m=>drawn(d,l2,L2,m))),1]],k]); }
      if(!mixes.length) return null; if(!whole) return [[choice(mixes.map(m=>m[0])),1]]; const all=mixes.reduce((v,m)=>v+m[1],0); return blend(mixes.map(([m,k])=>[m,k/all])); };
    const again=M.C.startPrice==null?-1:plain.findIndex(a=>a.kind==="rebuy"), G0=G.flat;
    // (The solver core does the loop below and what it calls, where it can: see solverLevelWork.)
    const told=(b,number)=>{ const {s,less,more}=itemOf(b), on=s===SOLVER_DEAD?[]:M.T.map((t,i)=>s.t[i] && !s.f[i]?levelsOf(i,!!s.c[i]):null).filter(Boolean); return [s!==SOLVER_DEAD && noted(s)?1:0,on.length,...on.flat(),...(less?[less.length,...less.flatMap(([w,o])=>[w,o==null?-1:o])]:[-1]),more.length,...more.flatMap(([m,outs])=>[m,outs.length,...outs.flatMap(([p,j,c])=>[p,j,number(c)])])]; };
    const listed=solverCore && solverCore.limit?yield* solverCore.limit({G,M,notes,lists,cuts,dead,none:empty,plain,whittles,again,startNote,maxStates,room,flat,free:freeAt,spot:w=>{ spotOf(w); return [spotList[w].id,spotCut[w].id]; },item:told}):null; if(listed && listed.limited) return back(listed.limited);
    if(!listed) item(G.start,startNote); const start=listed?listed.start:at.get(G.start,lists[G.start].n?startNote:0);
    if(!listed) for(let i=0;i<base.n;i++){
      const b=base.of[i], n=note.of[i]; if(b<0) continue; const own=[], step=(m,mix)=>{ if(!mix) return; const stay=mix.reduce((v,[j,p])=>j===i?v+p:v,0); if(stay>=1-1e-12) return; const f=1/(1-stay), to=mix.filter(x=>x[0]!==i); own.push([m,to.map(x=>x[0]),to.map(x=>x[1]*f),f]); };
      if(!G.done[b]){ for(let u=G0.from[b],end=u+G0.count[b];u<end;u++) step(G0.entry(u),results(b,n,u)); if(again>=0 && b===G.start && n!==startNote) step(again,[[start,1]]); const held={}; whittles.forEach((a,q)=>{ if(M.C.itemLvl>=a.minLvl) step(plain.length+q,omen(b,n,a,held)); });
        for(const [m,outs] of itemOf(b).more) step(m,blend(outs.map(([p,j,c])=>{ if(j<0) throw SOLVER_NO_LIMIT; return [G.done[j] || j===dead?[[item(j,0),1]]:after(lists[b],cuts[b],n,c,lists[j],cuts[j],n2=>item(j,n2)),p]; }))); }
      if(own.length>=2**SOLVER_STEPS || own.some(e=>e[1].length>=2**16)) throw SOLVER_NO_LIMIT; flat.open(i,own.length); for(const [m,to,p,f] of own) flat.add(m,to,p,0,to.length,f); if(base.n>maxStates) return back("positions"); if((i&255)===255) yield {what:"limit",done:i,of:base.n};
    }
    const N=listed?listed.base.length:base.n; flat.place(N); flat.close(); room.give(listed?listed.over:12*at.a.length); const places=listed?listed.base:base.of.slice(0,N), through=Uint8Array.from(places,(b,i)=>flat.count[i]===1 && (b<0 || G.through[b])?1:0), done=Uint8Array.from(places,b=>b>=0 && G.done[b]?1:0); if(!listed && notes.lists.some(l=>l.notes.length>=2**20)) return back("step"); notes.forget();
    const H=Object.assign(Object.create(SolverGraph.prototype),{C:G.C,M:Object.assign({},M,{des:null}),G,menu,base:places,note:listed?listed.note:note.of.slice(0,N),flat,done,through,start,room,mark,gone:null,made:{read:new Map()}}); return Object.assign(H,yield* solverSafeWork(flat,done,null,null,true),opts.keep?{placeOf:st=>{ const b=index.of(solverPosition(G.M,st)); if(b==null) return -1; const n=lists[b].n?noteOf(st):0; const d=passes(b), x=d<0?b:-1-d; for(let i=0;i<N;i++) if(places[i]===x && H.note[i]===n) return i; return -1; }}:{});
  }catch(e){ if(e===SOLVER_NO_LIMIT) return back("step"); if(e!==SOLVER_FULL) throw e; return back("memory"); }
}

// The limit itself: the least cost through that graph, and the proof of it by itself, whatever way the costs were found: numbers V, 0 on a finished item, such that no step
// anywhere costs less than V(item) - the average of V over its results. Then no way through the graph costs less than V(start). (The costs of the solving fit to about
// one part in a billion. What is left of a misfit is taken off.) R: the solution of G. Returns {least, places} or {least: null, why}.
const SOLVER_LIMIT_FIT=1e-9;
function* solverLimitWork(G,R,opts){
  opts=opts||{}; if(!R.certain || !G.parts || !G.whittles.length) return {least:null,why:"no plan"}; const H=yield* solverLimitGraphWork(G,opts); if(H.limited) return {least:null,why:H.limited};
  const {flat,done,safe,base,room}=H, N=flat.places, priceOf=opts.priceOf||G.C.p;
  try{
    room.take(8*N); const upper=new Float64Array(N); for(let i=0;i<N;i++) if(base[i]>=0) upper[i]=done[i]?0:G.safe[base[i]]?R.V[base[i]]:Infinity; for(let i=0;i<N;i++) if(base[i]<0){ let v=Infinity; for(let u=flat.from[i],end=u+flat.count[i];u<end;u++) v=Math.min(v,flat.mean(u,upper)); upper[i]=v; }
    const S=yield* solverSolveWork(H,priceOf,Object.assign({},opts.solve,{upper})); if(!S.converged) return {least:null,why:"not solved",places:N};
    const V=S.V, cost=S.cost, least=i=>{ let v=Infinity; for(let u=flat.from[i],end=u+flat.count[i];u<end;u++){ let sum=cost[flat.entry(u)]*flat.again(u)+flat.mean(u,V); if(sum<v) v=sum; } return v; };
    // (The places that cost nothing and only pass on, each after those that it leads to: a choice, a draw, an item that owes a modifier. Their costs follow from the others, exactly.)
    const free=i=>base[i]<0 || G.through[base[i]]===1, order=new Int32Array(N), known=new Uint8Array(N), stack=[]; let m=0; for(let k=0;k<N;k++){ if(known[k] || !free(k)) continue; stack.push(k); while(stack.length){ const i=stack[stack.length-1]; if(known[i]===2){ stack.pop(); continue; } if(known[i]===1){ known[i]=2; order[m++]=i; stack.pop(); continue; } known[i]=1; for(let u=flat.from[i],end=u+flat.count[i];u<end;u++) flat.each(u,j=>{ if(!known[j] && free(j)) stack.push(j); }); } }
    const follow=()=>{ for(let k=0;k<m;k++) V[order[k]]=least(order[k]); };
    for(let pass=0;pass<40;pass++){ let far=0; follow(); for(let i=0;i<N;i++) if(safe[i] && !done[i] && !free(i)){ if((i&65535)===0) yield {what:"limit"}; const v=least(i); if(v<V[i]){ far=Math.max(far,1-v/V[i]); V[i]=v; } } yield {what:"limit"}; if(far<1e-12) break; } follow();
    let off=0; for(let i=0;i<N;i++) if(safe[i] && !done[i]){ if((i&65535)===0) yield {what:"limit"}; if(!(V[i]<Infinity)) return {least:null,why:"not finished",places:N}; for(let u=flat.from[i],end=u+flat.count[i];u<end;u++){ const c=cost[flat.entry(u)]*flat.again(u), r=V[i]-flat.mean(u,V); if(!(r>c)) continue; if(r-c>1e-12*V[i]){ if(!(c>0)) return {least:null,why:"not finished",places:N,far:(r-c)/V[i]}; off=Math.max(off,1-c/r); } } }
    if(off>1e-6) return {least:null,why:"not finished",places:N,off}; return {least:V[H.start]*(1-off)*(1-SOLVER_LIMIT_FIT),places:N,...(opts.keep?{H,V}:{})};
  }catch(e){ if(e!==SOLVER_FULL) throw e; return {least:null,why:"memory"}; } finally{ if(!opts.keep) room.back(H.mark); }
}
function solverLimit(G,R,opts){ return solverRun(solverLimitWork(G,R,opts)); }
// What a plan S that goes by levels costs by the averages of that limit. Its own number goes by others: what its notes say of the levels, and what they say of what a roll can
// still give. So the plan is followed on items of which every level is known, with just the chances of the limit's graph, and its steps are weighed as solverWeigh does it on full items.
// Returns {off, margin, tries} like that: off is a part of the plan's number, margin the standard error. null: it cannot be told. opts: steps (how many a craft takes on average), sharp, most, seed.
const SOLVER_SAME={tries:150,sharp:0.002,most:60000,sure:3,least:0.001};
function* solverSameWork(S,opts){
  opts=opts||{}; const {C,M}=S, W=SOLVER_SAME, rng=mulberry(opts.seed==null?12345:opts.seed), share=Math.min(1,Math.max(SOLVER_WEIGH.share,SOLVER_WEIGH.steps/(opts.steps||1))), startState=craftStart(C), startAt=solverPosition(Object.assign({},M,{lines:null}),startState); if(!S.base || startAt===SOLVER_DEAD) return null;
  const pickOf=list=>{ let sum=0; for(const x of list) sum+=x[1]; let r=rng()*sum; for(const x of list){ r-=x[1]; if(r<0) return x[0]; } return list[list.length-1][0]; };
  // An item: its position, its unwanted modifiers as [kind, level], and the levels of the wanted ones on it.
  const begin=()=>{ const list=solverPosition(Object.assign({},M,{notes:{cutOf:()=>null,read:found=>({note:found})}}),startState).note||[]; return {s:solverClone(startAt),lv:list.map(x=>x.slice()),w:M.T.map((t,i)=>{ const m=startAt.t[i]?startState.mods.find(m=>simSatisfies(m,t.flat)):null; return m?modLevel(C,m):0; })}; };
  const placeOf=x=>{ if(x.s===SOLVER_DEAD) return S.index.of(SOLVER_DEAD); const note=x.lv.length && !solverDone(M,x.s)?M.notes.read(x.lv,solverCut(M,x.s)).note:0; const s=Object.create(x.s); s.note=note; return S.index.of(s); };
  const toGo=x=>{ if(x.s!==SOLVER_DEAD && solverDone(M,x.s)) return 0; const i=placeOf(x); return i==null?NaN:S.V[i]; };
  // The level of a wanted modifier that step a has brought.
  const levelOf=(u,s,a,i)=>{ const t=M.T[i]; if(u.f[i]) return 0; if(u.dz===i+1) return desWantedLevel(C,t.flat); if(a.output && u.c[i] && !t.either) return modLevel(C,Object.assign({},a.output,{crafted:true})); const raw=M.base.mods.find(m=>m.id===t.id && m.type===t.side && !m.des), L=a.kind==="roll"?s.ol:a.kind==="alch"?0:a.minLvl||0, low=u.nq>>i&1; return pickOf(eligibleTiers(raw,L,C.itemLvl).filter(x=>x.t.weight>0 && (low?x.i>t.strict && x.i<=t.tier:x.i<=t.strict)).map(x=>[x.t.ilvl,x.t.weight])); };
  // Every result of a step, [chance, item, class of the new modifier (0: none), its draw]: the item with the lowest level of the class for the new one.
  const results=(x,a)=>{
    const {s,lv}=x, out=[], put=(p,u,left,c)=>{ if(u===SOLVER_DEAD) return out.push([p,{s:u,lv:[],w:x.w},0,null]); if(!c || c.i==null) return out.push([p,{s:u,lv:left,w:x.w},0,null]); const d=M.lv.draw(c.key); for(let k=1;k<=M.lv.top;k++) if(d.cls[k]>0) out.push([p*d.cls[k],{s:u,lv:left.concat([[c.i,d.at[k][0][0]]]),w:x.w},k,d]); };
    const without=k=>lv.filter((_,j)=>j!==k);
    if(solverWhittles(a)){
      const less=solverRemove(M,s,M.sides), can=[]; let j=0; const on=M.T.map((t,i)=>s.t[i] && !s.f[i]?i:-1).filter(i=>i>=0); for(const [,u,,c] of less){ if(j<on.length){ can.push([x.w[on[j++]],u,lv]); continue; } if(!c || c.o==null) return null; lv.forEach(([g,l],k)=>{ if(g===c.o) can.push([l,u,without(k)]); }); }
      const low=Math.min(...can.map(e=>e[0])), goes=can.filter(e=>e[0]===low); for(const [,u,left] of goes){ if(u===SOLVER_DEAD){ put(1/goes.length,u,[],null); continue; } const add=solverAdd(M,u,M.sides,a.minLvl,"rare"); if(!add) return null; for(const [p,v,,c] of add) put(p/goes.length,v,left,c); } return out; }
    const all=solverOutcomes(M,s,a); if(!all) return null;
    // (A Flux: the level of what it makes follows from that of what it takes.)
    if(a.kind==="flux"){ const line=t=>fluxLines(C.base)[M.flux.fams[t.f].line], level=(t,l)=>{ const f=M.flux.fams[t.f], g=M.flux.fams[t.g], own=f.cls[t.c].tiers, ti=own.find(ti=>f.raw.tiers[ti].ilvl===l); return g.raw.tiers[fluxTier(line(t),ti==null?own[0]:ti,g.e)].ilvl; };
      for(const [p,u,,c] of all){ if(u===SOLVER_DEAD){ out.push([p,{s:u,lv:[],w:x.w},0,null]); continue; } const t=c.turn, at=t.k==null?-1:lv.findIndex(e=>e[0]===t.k+2), i=M.flux.fams[t.f].i, j=M.flux.fams[t.g].i, l=level(t,at>=0?lv[at][1]:i>=0?x.w[i]:null), left=at>=0?without(at):lv.slice(), w=x.w.slice(); if(t.to==null) w[j]=l; else if(c.i!=null) left.push([c.i,l]); out.push([p,{s:u,lv:left,w},0,null]); }
      return out; }
    for(const [p,u,,c] of all){ if(u===SOLVER_DEAD || !c || c.o==null){ put(p,u,c && c.z===2?begin().lv:c && c.z?[]:lv,c); continue; }
      const mine=lv.map((e,k)=>e[0]===c.o?k:-1).filter(k=>k>=0), goes=c.best?[mine.reduce((m,k)=>lv[k][1]>lv[m][1]?k:m,mine[0])]:mine; for(const k of goes) put(p/goes.length,u,without(k),c); }
    return out; };
  let items=0, tries=0, sum=0, squares=0; const error=()=>Math.sqrt(Math.max(0,squares/tries-(sum/tries)**2)/(tries-1)), sharp=opts.sharp||W.sharp, most=opts.most||W.most;
  return yield* solverApartWork((function*(){
    for(;;){
      if(tries>=W.tries && error()<sharp || items>=most) break; let x=begin(), off=0; if((tries&15)===15) yield {what:"limit"};
      for(let n=1;;n++){
        if((n&63)===0) yield {what:"limit"}; if(x.s!==SOLVER_DEAD && solverDone(M,x.s)) break; const i=placeOf(x); if(i==null) return null; const owes=x.s!==SOLVER_DEAD && x.s.pend>0, u=S.taken[i]; if(!owes && u===SOLVER_NONE) return null;
        const m=owes?-1:S.flat.entry(u), a=owes?{kind:"roll"}:S.menu[m], all=results(x,a); if(!all || !all.length) return null;
        if(share>=1 || rng()<share){ let d=(owes?0:S.cost[m])-toGo(x); for(const [p,y] of all) d+=p*toGo(y); if(!(Math.abs(d)<Infinity)) return null; off+=d/share; items++; }
        const [,y,k,d]=pickOf(all.map(e=>[e,e[0]])), next={s:y.s,lv:y.lv.slice(),w:x.w.slice()}; if(d) next.lv[next.lv.length-1]=[next.lv[next.lv.length-1][0],pickOf(d.at[k])];
        if(y.s!==SOLVER_DEAD){ const fresh=a.kind==="restart" || a.kind==="alch"; if(a.kind==="rebuy") next.w=begin().w; else if(a.kind==="flux") next.w=next.w.map((l,j)=>y.s.t[j]?l:0); else for(let j=0;j<M.n;j++) next.w[j]=!y.s.t[j]?0:!fresh && x.s!==SOLVER_DEAD && x.s.t[j]?x.w[j]:levelOf(y.s,x.s,a,j); }
        x=next;
      }
      off/=S.expected; tries++; sum+=off; squares+=off*off;
    }
    return tries<SOLVER_WEIGH.least?null:{off:sum/tries,margin:error(),tries}; })());
}
// After the plan: a better lower limit than the plan came with, and what the plan costs by the same averages. proof: what solverPlanWork has kept for it (opts.proof): the search with everything
// in it (G), its solution without the omen (R), what that takes of the room (own), and whether marks can be used (marks). It is only done when the plan's own graph has gone (solverSlim), and has
// the room that this one had. Fewer lines where there is no room for all of them, and no more than so many places, by their count: nothing goes by the clock.
// Returns {least, same}: least, a limit for every plan whatever a Reforge can bring back; same: what the plan costs at most by these averages (three standard errors above what came out, and an error of no less than one part in a thousand: an item that
// hardly any craft comes to can be missing from the tries), null
// where the plan's own number goes by them. null: there is no better limit, or it was not finished.
// (A craft with Fluxes has more items, and gets twice as many places. With two lines it has hardly fewer of them than with all, so that is not tried.)
const SOLVER_LIMIT_PLACES=4e6, SOLVER_LIMIT_LINES=[7,2,1], SOLVER_LIMIT_FLUX={places:8e6,lines:[7,1]};
function solverProve(plan,proof){ return solverRun(solverProveWork(plan,proof)); }
function* solverProveWork(plan,proof){
  if(!plan.ok || !proof) return null; const {G,R,marks,flux,own}=proof, S=plan.solution, {room}=G; let least=plan.least, same=null; room.back(own); if(S.slim) { try{ room.take(solverSlimSize(S)); }catch(e){ if(e!==SOLVER_FULL) throw e; return null; } }
  if(marks || flux || G.M.des){ const bound=yield* solverBoundWork(G,R,{marks,flux}); if(!bound) return null; least=bound.least; }
  if(!(least>0)) return null;
  if(G.whittles.length && G.parts && least<R.expected*(1-SOLVER_PROVEN)) for(const lines of G.M.flux?SOLVER_LIMIT_FLUX.lines:SOLVER_LIMIT_LINES){ const L=yield* solverLimitWork(G,R,{lines,marks,flux,maxStates:G.M.flux?SOLVER_LIMIT_FLUX.places:SOLVER_LIMIT_PLACES}); if(L.least!=null){ least=Math.max(least,L.least); break; } if(L.why!=="memory" && L.why!=="positions") break; }
  if(plan.least!=null && !(least>plan.least*(1+SOLVER_PROVEN))) return null;
  if(S.base){ const got=yield* solverSameWork(S,{steps:plan.length}); if(!got) return null; same=S.expected*(1+got.off+SOLVER_SAME.sure*Math.max(SOLVER_SAME.least,got.margin)); }
  return {least,same};
}
// Does a craft that follows S, a plan of a graph with levels, come to an end from every item it can come to? By the chances of
// the graph it does. But some things behind them stay as they are, however often a step is taken: how the levels lie behind a
// note, which of the modifiers that share the lowest class the omen takes, and what cannot come because it is on the item
// already (hidden, in solverLevelGraph). Here the plan has to lead on whatever they are. Returns the places of the plan from
// which it does not (an empty list: it ends), those first where the omen or another step leads on some of the time.
function solverEnds(S){ return solverRun(solverEndsWork(S)); }
function* solverEndsWork(S){
  const {flat,taken,done,V}=S, N=taken.length, good=Uint8Array.from(done), seen=new Uint8Array(N), order=[S.start]; seen[S.start]=1;
  for(let n=0;n<order.length;n++){ if((n&4095)===4095) yield {what:"solve"}; const u=taken[order[n]]; if(u!==SOLVER_NONE) flat.each(u,j=>{ if(!seen[j]){ seen[j]=1; order.push(j); } }); }
  order.sort((x,y)=>V[x]-V[y]); let left=order.filter(i=>!good[i] && taken[i]!==SOLVER_NONE); const how=new Map(), ok=i=>good[i]===1;
  for(let before=-1;left.length && left.length!==before;){ before=left.length; const stay=[];
    for(let k=0;k<before;k++){ const i=left[k]; if((k&1023)===1023) yield {what:"solve"}; if(!flat.some(taken[i],good)){ stay.push(i); continue; }
      let h=how.get(i); if(!h) how.set(i,h=S.hidden(i,flat.entry(taken[i]))); if(!h.some(all=>typeof all==="function"?all(ok):all.length && all.every(any=>any.some(l=>l.every(ok))))) stay.push(i); else good[i]=1; } left=stay; }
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
  const by=new Map(); G.done.forEach((_,b)=>{ if(b===G.index.dead || G.through[b] || !G.safe[b]) return; const s=G.index.stateOf(b), work=solverMarked(s)?SOLVER_SIZE_MARKED:1, kinds=G.done[b]?[]:solverKinds(G.M,s), key=kinds.length?kinds.join()+"/"+s.t.map((x,i)=>x && !s.f[i]?1+s.c[i]:0).join(""):"", g=by.get(key); if(g){ g[2]++; g[3]+=work; } else by.set(key,[s,kinds,1,work]); }); return [...by.values()];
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
  opts=opts||{}; const clock=opts.now||Date.now, began=clock(), left=()=>opts.maxMs>0?{maxMs:Math.max(1,opts.maxMs-(clock()-began))}:{}, priceOf=opts.priceOf||G.C.p, work=opts.work||{done:0,most:Infinity}, spent=()=>work.done>=work.most, more=x=>Object.assign({now:clock,priceOf,work},opts.solve||{},left(),x||{});
  const bound=opts.bound!==undefined?opts.bound:R.certain && !(opts.maxMs>0 && opts.maxMs<=1)?yield* solverBoundWork(G,R,Object.assign({now:clock,priceOf,work},opts.solve||{},left())):null, atBest=bound&&bound.least, worth=atBest==null || atBest<R.expected*(1-(opts.maxMs>0?SOLVER_WHITTLE_WORTH:SOLVER_WHITTLE_LEAST));
  const whittling={searched:false,atBest,...(worth?{tooLarge:true}:{})}; if(!worth) return {R,whittling};
  // (A modifier that counts as crafted however it came, solverSmallest: where the essence's has another level than the one that rolls, nobody knows
  // which one the omen would take.)
  if((G.C.either||[]).length && solverLines(G.M,SOLVER_LINES).T.some(t=>t.either && t.level!==t.madeLevel)) return {R,whittling:{searched:false,atBest:null,tooLarge:true}};
  // What the search with levels can do without. A tool that the plan has no use for: that costs next to nothing (with the same lines 31 heavy crafts
  // came out the same, and one of 130 random ones 4 in 100 dearer). Forgemarks that it does use: that is the worse of the two more often than not, but where there is no
  // time for more than a line or none, the omen can save more than the mark does. So that is tried after the other, where there is time left,
  // and the cheaper plan is taken. (names: what a search does without; P: its solution without the omen, the start for the one with it.)
  const large=R.certain?Object.keys(SOLVER_LARGE).filter(n=>G.menu.some(SOLVER_LARGE[n])):[], uses=large.length?solverUses(G,R):new Set(), idle=large.filter(n=>!uses.has(n)), timed=opts.maxMs>0 && G.pace>0;
  const {room}=G, graphs=opts.graphs||[], maxStates=SOLVER_LEVEL_ROOM*(opts.maxStates||Infinity), all=solverLines(G.M,SOLVER_LINES).wanted, without=names=>{ const Q=solverWithout(G,names); return Q.safe[G.start] && Q.positions<=SOLVER_LEVEL_LESS*G.positions?{names,G:Q,part:SOLVER_LEVEL_PART}:null; };
  const lean=idle.length?without(idle):null, whole={names:[],G,P:R,part:lean?SOLVER_LEVEL_WHOLE:SOLVER_LEVEL_PART}, bare=()=>uses.has("Forgemarks")?without(large.filter(n=>n==="Forgemarks" || !uses.has(n))):null;
  const solved=function*(w){ return w.P||(w.P=yield* solverSolveWork(w.G,priceOf,more({from:solverCarry(w.G,R)}))); };
  // Is there room and time for a search like this with so many lines? (Before it comes the solution without the omen, where there is none yet. The
  // last one, for which there is nothing smaller, is begun where it can work out: the time is there, and it is given up in time.)
  let took=0; const fits=(w,lines,last)=>{
    if(w.none || opts.maxMs>0 && left().maxMs<=1 || spent()) return false; if(!w.groups) w.groups=solverLevelGroups(w.G);
    // (One that has too many items after all is given up when it has them. That costs time only: so without a limit of time a small chance is
    // enough, and a good one where there is nothing smaller. But after such a one it is known better how many of the items that are counted come up here: shown. With other tools
    // it can be another part of them.) There are too many where they take more than there is left of the room, or are more than the caller allows.
    const size=solverLevelSize(w.groups,solverLines(G.M,lines)), least=(w.shown || (!timed?SOLVER_LEVEL_FEW:last?SOLVER_LEVEL_LAST[0]:SOLVER_LEVEL_SHARE))*size.items; if(least>maxStates || !room.holds(least*SOLVER_LEVEL_ITEM)) return false;
    const [share,part]=last?SOLVER_LEVEL_LAST:[SOLVER_LEVEL_SHARE,w.part]; return !timed || (w.P?0:(opts.used||0)/3*w.G.positions/G.positions)+(took||SOLVER_LEVEL_PACE*G.pace*share)*size.work<=part*left().maxMs; };
  // The graph for it: one that is there already (graphs), or a new one.
  const listed=function*(w,lines,last){
    let H=graphs.find(g=>g.wanted===lines && (g.G.without||[]).join()===w.names.join())||null; if(H){ if(w.G!==H.G){ w.G=H.G; w.P=null; } return (yield* solved(w)).certain || !R.certain?H:null; }
    if(!fits(w,lines,last)) return null; if(!w.P){ if(!(yield* solved(w)).certain){ w.none=true; return null; } if(!fits(w,lines,last)) return null; }
    const t0=clock(), mark=room.used, {items,work}=solverLevelSize(w.groups,solverLines(G.M,lines)); H=yield* solverLevelWork(w.G,Object.assign({},left(),{now:clock,lines,maxStates,about:Math.round(SOLVER_LEVEL_SHARE*items),rolls:w.P.certain?solverRolls(w.P):null}));
    if(H.limited){ room.back(mark); if(!H.came) w.none=true; else if(H.limited==="positions" || H.limited==="memory") w.shown=Math.max(w.shown||0,SOLVER_LEVEL_SHOWN*H.positions/H.came/items); return null; } H.mark=mark; took=(clock()-t0)/work; H.wanted=lines; graphs.push(H); return H; };
  // With all the lines where that fits, else with fewer.
  let best=null; const both=lean?[whole,lean]:[whole], search=function*(list,from,again){ for(let lines=all;lines>=from;lines--) for(const w of list){ const H=yield* listed(w,lines,!again && lines===from && w===list[list.length-1]); if(!H) continue;
    // (No room to solve it: then it goes, and what comes after it has fewer items.)
    try{ return yield* solverLevelPlanWork(H,w.P,priceOf,atBest,Object.assign({},opts,{more,left,clock,work})); }catch(e){ if(e!==SOLVER_FULL && e!==SOLVER_SPENT) throw e; graphs.splice(graphs.indexOf(H),1); room.back(H.mark); w.shown=Math.max(w.shown||0,room.left/SOLVER_LEVEL_ITEM*1.001/solverLevelSize(w.groups,solverLines(G.M,lines)).items); } } return null; };
  best=yield* search(both,Math.min(1,all));      // (no line: nothing that is wanted can be lost, and the levels tell only which one the omen takes)
  const unmarked=best && !best.whittling.linesOf?null:bare(); if(unmarked){ const other=yield* search([unmarked],best?best.whittling.lines+1:1); if(other && (!best || other.S && (!best.S || other.S.expected<best.S.expected))) best=other; }
  // Time left all the same? Then with more lines, as many as it is enough for by what the last list has taken (took). (At the same cost the plan
  // that tells more apart is the better one to have.)
  if(best && best.whittling.linesOf && timed){ const other=yield* search(both,best.whittling.lines+1,true); if(other && other.S && (!best.S || other.S.expected<=best.S.expected*(1+1e-9))) best=other; }
  if(!best) return {R,whittling};
  const {S}=best; if(!S) return {R,whittling:best.whittling};
  // (Cut short, and nothing cheaper in hand: then the omen was not worked out, and the plan says so.)
  // (At the same cost the plan without levels is the simpler one.)
  const cheaper=S.certain && (!R.certain || S.expected<R.expected*(1-1e-9)); if(!cheaper && !S.converged) return {R,whittling};
  return {R:cheaper?Object.assign(S,{positions:Math.max(S.positions,G.positions),plain:R}):R,whittling:best.whittling};      // (positions: the larger of the two searches)
}
// The plan of a graph with levels H: {S, whittling}, S being its solution, or null where it is of no use. P: the solution without levels of the
// graph that it is made from.
function* solverLevelPlanWork(H,P,priceOf,atBest,{more,left,clock,maxMs,trace,work}){
  // Where the plan might not end (solverEnds) the steps that lead there are left out and it is worked out again, a few times.
  // Should that not do, the items that are left keep to the plan without the omen, which ends from every one of them.
  const upper=H.costsOf(P), skip=new Set(); let S=yield* solverSolveWork(H,priceOf,more({upper}));
  for(let n=0;S.certain;n++){
    const open=solverEnds(S); if(!open.length) break; const late=maxMs>0 && left().maxMs<=1 || !!work && work.done>=work.most;
    if(S.stopped) throw SOLVER_STOP;      // (ended by whoever drives the search: no time to put it right)
    // (Only where the item has another step.)
    const {flat}=H, others=i=>{ for(let u=flat.from[i],end=u+flat.count[i];u<end;u++) if(u!==S.taken[i] && !skip.has(u)) return true; return false; }, omens=open.filter(i=>solverWhittles(H.menu[flat.entry(S.taken[i])])), at=(omens.length?omens:open).filter(others);
    if(n<SOLVER_ENDS_TRIES && !late && at.length){ at.forEach(i=>skip.add(S.taken[i])); S=yield* solverSolveWork(H,priceOf,more({upper,skip})); continue; }
    if(!P.certain || n>SOLVER_ENDS_TRIES+3){ S=null; break; }
    const taken=S.taken.slice(); for(const i of open){ let best=Infinity; for(let u=flat.from[i],end=u+flat.count[i];u<end;u++){ const m=flat.entry(u); if(solverWhittles(H.menu[m])) continue; let sum=S.cost[m]*flat.again(u); flat.each(u,(j,p)=>{ sum+=p*upper[j]; }); if(sum<best*(1-1e-12)){ best=sum; taken[i]=u; } } }
    S=yield* solverSolveWork(H,priceOf,{from:{flat:H.flat,taken},maxRounds:1,now:clock}); S.converged=false;
  }
  if(trace) trace.skipped=skip.size; if(S) S.skip=skip;      // (skip: the search for a simpler plan does without these steps too, solverSimpleWork)
  // The lower limit goes by the average of what a roll can give. The notes say more of that, and a plan that uses it can come out a little
  // lower. The limit is none then, and is not stated.
  const under=!!S && S.certain && atBest!=null && S.expected<atBest*(1-1e-9), out={searched:true,atBest:under?null:atBest,lines:H.wanted,...(H.wanted<H.M.allLines?{linesOf:H.M.allLines}:{}),...(H.G.without?{without:H.G.without}:{})};
  // (No plan that is sure to end, or one that costs far less than any can, which would be a fault: it is not used.)
  if(!S || under && S.expected<atBest*(1-SOLVER_UNDER)) return {S:null,whittling:Object.assign(out,{atBest,refused:true})};
  return {S,whittling:out};
}
// ---------- the simplest of the plans that cost about the same ----------
// On a dear craft most of the early choices come to nearly the same in the end. The cheapest plan takes the best of them all the same, however little it saves. On a ring of 350,000 ex it throws 690 bases away and takes 7,700 steps, where
// a plan that costs 4 in 100 more throws away 210 and takes 3,500. Nobody crafts like the first, and 690 bases do not cost what the first one does. So when the cheapest plan R is there, the craft is solved once more on the same graph, with
// the trouble of a step as a price on top of its own: h for every step, and base times h more for every base that is bought again (a fresh one, or another item like the first). (base: a step takes a second or so, and buying another base about a minute.)
// The trouble T of a plan is its steps and base times the bases it throws away, for one finished craft on average (solverTrouble). The new plan S is the best there is for cost + h T, by the same solver. So it is sure to finish like any other, and
//   cost(S) + h T(S) <= cost(R) + h T(R), while cost(S) >= cost(R), for R is the cheapest.
// So S is never more trouble than R, and what it costs more is no more than h (T(R) - T(S)). h is rate times what the cheapest plan costs for each unit of its trouble: then a plan that costs one part in a hundred more saves ten parts in a hundred
// of the trouble or more. (At most, that would let it cost a tenth more. share is the limit that is set.) What S costs is worked out at the real prices alone, exactly, from every item: nothing of h is in the answer. Is it over the limit, then
// smaller h are tried: the one at which the best plan within the limit and the best one beyond it are equally good. The next solution is a plan between those two, or there is none between them. (Each try begins with the last plan, so it takes few rounds.)
// Is there none, then a plan is put together from the two (solverMixWork). Without that a craft on which the simple plan costs 5.2% more would get nothing of it.
// fewer: a plan with less than so much less trouble is not worth another word: then the cheapest stays. tries: how often it is solved at most. mixes: how many plans are put together at most.
// SOLVER_HEAVY: a plan that comes to more items than this is not kept in the program's memory while another is worked out.
const SOLVER_SIMPLE={share:0.05,rate:0.1,base:60,fewer:0.05,tries:4,mixes:8}, SOLVER_HEAVY=100000, solverGivesUp=a=>a.kind==="restart"||a.kind==="rebuy";
// Is a plan with the trouble b clearly simpler than one with a? It never throws more bases away, and it throws so many fewer away, or takes so many fewer steps (SOLVER_SIMPLE.fewer), and one at least.
const solverSimpler=(a,b)=>{ const fewer=k=>a[k]-b[k]>=Math.max(1,SOLVER_SIMPLE.fewer*a[k]); return b.bases<=a.bases*(1+1e-9)+1e-9 && (fewer("bases") || fewer("steps")); };
// What a plan asks of the player, by how a craft passes through its items (solverPassing): bases, how many it throws away; steps, how many it takes (buying a base is one, and a Reforge is one, however many marks it turns: the search takes them one
// after another); all: the trouble as the solving above counts it.
function solverTrouble(R,{chain,visits}){
  let bases=0, steps=0, all=0; chain.ids.forEach((i,v)=>{ if(!chain.results[v]) return; const a=R.menu[R.flat.entry(R.taken[i])], n=visits[v]; all+=n; if(solverGivesUp(a)){ bases+=n; all+=SOLVER_SIMPLE.base*n; }
    if(a.kind==="reforge"){ const s=R.stateAt(i); if(s.f.some(x=>x) || s.jf.prefix+s.jf.suffix>0) return; } steps+=n; }); return {bases,steps,all};
}
// Said by a plan like that, among its notes. (x: plan.simple.)
const simpleNote=x=>`Simplest good plan: the planner found a cheaper plan (${costDisp(x.cheapest.expected)}) and gave it up for one that is less work. A step counts as one, and a base that is thrown away as ${SOLVER_SIMPLE.base} more. It looks for the least work at a cost of up to ${Math.round(100*SOLVER_SIMPLE.share)}% more, `
  +`and pays 1% more only where that saves ${Math.round(1/SOLVER_SIMPLE.rate)}% of the work or more.${x.cheapest.bases-x.bases>=1?" It also hangs less on what bases cost: the cheap ones can run out.":""}`;
// Is this finished plan (solverPlanWork) a simple one that costs more than the cheapest that was found? (One that costs the same is the cheapest as well, and nothing has to be said of it.)
const solverDearer=plan=>!!plan.simple && plan.simple.more>SOLVER_PROVEN;
// Does a craft that follows the solution S take the steps taken all the way?
function solverAlike(S,taken){
  const {flat}=S, seen=new Uint8Array(flat.places), queue=[S.start]; seen[S.start]=1;
  while(queue.length){ const i=queue.pop(), u=S.taken[i]; if(u!==taken[i]) return false; if(u!==SOLVER_NONE) flat.each(u,j=>{ if(!seen[j]){ seen[j]=1; queue.push(j); } }); } return true;
}
// The simplest plan that costs about what the solution R does: {S: its solution, passing: how a craft passes through it, trouble: solverTrouble}, or null where there is none with less trouble. trouble: that of R. opts: priceOf, work, now, left (a function that gives the time
// that is left, as an option), other (called as soon as there is another plan to look at).
function* solverSimpleWork(R,trouble,opts){
  const {share,rate,base,tries}=SOLVER_SIMPLE, {room}=R, N=R.flat.places, prices=opts.priceOf||R.C.p, mark=room.used, limit=R.expected*(1+share); if(!(R.expected>0 && trouble.all>1+1e-9)) return null;
  const skip=new Set(R.skip||[]); let h=rate*R.expected/trouble.all, low={cost:R.expected,all:trouble.all,taken:R.taken}, high=null, last=null, best=null, bad=0;
  // (The best plan for cost + h T, from the steps of another one on. of: what a solution is worth; of a large plan not two at a time. where: the items that a craft comes to with it, and how often. keep: the room that all of them take. ended: the room or the
  // work has come to its end. What was found by then holds.)
  const solve=taken=>solverSolveWork(R,prices,Object.assign({work:opts.work,now:opts.now,from:{flat:R.flat,taken},skip,trouble:a=>a.kind==="roll"?0:solverGivesUp(a)?h*(1+base):h},opts.left?opts.left():{}));
  const of=S=>{ if(best && best.passing && best.passing.chain.ids.length>SOLVER_HEAVY){ best.passing=null; best.S.choice=solverChoice(best.S,best.S.taken); } const passing=solverPassing(S); return {S,passing,trouble:solverTrouble(S,passing)}; };
  const where=({passing:{chain:{ids,results},visits}})=>{ const by=ids.map((i,v)=>v).filter(v=>results[v]); return {items:Int32Array.from(by,v=>ids[v]),visits:Float64Array.from(by,v=>visits[v])}; };
  const keep=()=>{ room.back(mark); if(best) room.take(12*N); for(const x of [high,last]) if(x) room.take(4*N+12*x.items.length); }, ended=e=>{ if(e!==SOLVER_FULL && e!==SOLVER_SPENT || !best) throw e; };
  try{ for(let n=0;n<tries;n++){
    const S=yield* solve(low.taken); if(S.stopped) throw SOLVER_STOP; if(!S.converged || !S.certain) break; if(!n && !bad){ if(solverAlike(S,R.taken)) break; if(opts.other) opts.other(); }
    // (A plan with levels has to lead on whatever lies behind a note, solverEnds. Where it does not, the steps in question are left out and it is solved again.)
    const within=S.expected<=limit, open=within && R.base?solverEnds(S):[]; if(open.length){ room.give(12*N); if(++bad>=SOLVER_ENDS_TRIES) break; for(const i of open) skip.add(S.taken[i]); n--; continue; }
    // (over: between the plan within the limit and the one beyond it there is none that is better at this h than they are. Then this one is as good as they are, at the most.)
    const mine=of(S), at={cost:S.expected,all:mine.trouble.all,taken:S.taken}, over=!!high && !(at.cost+h*at.all<(low.cost+h*low.all)*(1-1e-8));
    if(within && (!over || at.all<low.all*(1-1e-9))){ best=mine; low=at; } if(over){ if(within) last=Object.assign({},at,where(mine)); break; }
    if(!within) high=Object.assign(at,where(mine)); keep(); if(!high) break; h=(high.cost-low.cost)/(low.all-high.all); if(!(h>0 && h<Infinity)) break;
  } }catch(e){ ended(e); }
  if(high && h>0 && h<Infinity && limit-low.cost>SOLVER_SIMPLE.fewer*(limit-R.expected)) try{ keep(); const S=yield* solverMixWork(R,last||low,high,limit,solve); if(S && !(R.base && solverEnds(S).length)){ const mine=of(S); if(mine.trouble.all<low.all*(1-1e-9)) best=mine; } }catch(e){ ended(e); }
  // (The same trouble as before: then it is no other plan, or one that is no better.)
  if(best && best.trouble.all>=trouble.all*(1-1e-9)) best=null; high=last=null; keep(); if(best){ best.S.skip=skip; if(!best.passing) best.passing=solverPassing(best.S); } return best;
}
// A plan within the limit from two that are equally good at some h, where no other one is better: from is within the limit, high is beyond it ({taken: the step on every item, items: those that a craft comes to, visits: how often}; from.items can be missing).
// At that h the step of either is a best one on every item that it comes to. So a plan that has some of its steps from the one and some from the other is as good as they are: what it costs more than the one it saves in trouble at the same rate. The items get the step
// of the simpler plan as long as the limit allows it, the ones that a craft comes to most often first: all of a list that fits, or else the one half of it and then the other (halves by how often a craft comes there). solve: solves the craft at that h from such steps
// on. It leaves a step that is as good as any, and gives the plan's cost at the real prices. Returns the last solution that keeps to the limit, or null.
function* solverMixWork(R,from,high,limit,solve){
  const {room}=R, N=R.flat.places, mark=room.used, first=limit-from.cost, list=[]; room.take(8*N); const often=new Float64Array(N); for(const {items,visits} of [high,from]) if(items) items.forEach((i,k)=>{ if(!often[i] && from.taken[i]!==high.taken[i]) list.push(i); often[i]+=visits[k]; }); list.sort((a,b)=>often[b]-often[a] || a-b);
  const halves=(a,b)=>{ let all=0, m=a, sum=0; for(let k=a;k<b;k++) all+=often[list[k]]; do sum+=often[list[m++]]; while(m<b-1 && 2*sum<all); return [[m,b],[a,m]]; }, parts=list.length>1?halves(0,list.length):[]; let {taken}=from, best=null;
  for(let n=0;parts.length && n<SOLVER_SIMPLE.mixes && !(best && limit-best.expected<0.02*first);n++){
    const [a,b]=parts.pop(), mix=Uint32Array.from(taken); for(let k=a;k<b;k++) mix[list[k]]=high.taken[list[k]]; room.take(4*N);
    const S=yield* solve(mix); if(S.stopped) throw SOLVER_STOP; if(S.full || S.spent) break; if(S.certain && S.expected<=limit){ best=S; taken=S.taken; } else if(b-a>1) parts.push(...halves(a,b)); room.back(mark); room.take((best?20:8)*N);
  }
  room.back(mark); if(best) room.take(12*N); return best;
}
// Why a plan starts over: what it would cost to fix the item instead. For every item that R gives up (for a fresh base, or for another item like the first): the least that is to pay, on average, when it is not given up but worked on until it is an item that
// the plan goes on with, and the plan is followed from there; less what the plan says of the item. So that and the price of the new base together are what the item is behind a fresh one. The same equations as those of a plan: the items that are given up are the places,
// starting over is no step, and an item that the plan goes on with is an end that costs what the plan says. Infinity: nothing is sure to get the item there. NaN: the plan does not start over on it.
// For the cheapest plan it is never below 0 (what comes out below is rounding). A simple one (solverSimpleWork, R.simple) can give an item up although fixing it would cost less: where that is more trouble. null: not known (the plan has only its own
// steps, solverSlim; no room, no time).
// SOLVER_FIX: how much work that may take: this part of what the search took, and least in any case (a few seconds in the core). On a craft on which junk leads to junk in large circles it can take as long as the search itself.
// (One more step on the item and then the same choice again would not do: an orb for 1 ex that changes nothing for the better fixes nothing. And a place in between, G.through, is worth what it leads to: what the plan says of it counts on starting over
// where a bad item comes of it. So the ones that can come up are places here too.)
const SOLVER_FIX={part:0.25,least:1e9};
function* solverGoOnWork(R,opts){
  const {flat,taken,menu,room,through}=R, N=flat.places, over=menu.map(solverGivesUp); if(R.slim || !over.includes(true)) return null; const mark=room.used, up=new Uint8Array(N); let any=false; for(let i=0;i<N;i++) if(taken[i]!==SOLVER_NONE && over[flat.entry(taken[i])]){ up[i]=1; any=true; } if(!any) return null;
  try{
    room.take(10*N); const gone=Uint8Array.from(menu,(a,m)=>over[m] || R.gone && R.gone[m]?1:0), open=up.slice(), ahead=[], look=i=>{ for(let u=flat.from[i],end=u+flat.count[i];u<end;u++) if(!gone[flat.entry(u)]) flat.each(u,j=>{ if(through[j] && R.safe[j] && !open[j]){ open[j]=1; ahead.push(j); } }); };
    for(let i=0;i<N;i++){ if((i&65535)===65535) yield {what:"solve"}; if(!up[i]) continue; look(i); while(ahead.length) look(ahead.pop()); }
    const done=Uint8Array.from(R.safe,(x,i)=>x && !open[i]?1:0), {safe,first}=yield* solverSafeWork(flat,done,Uint8Array.from(R.safe),gone,false);
    const S=yield* solverSolveWork(Object.assign(Object.create(Object.getPrototypeOf(R)),R,{done,gone,safe,first}),opts.priceOf||R.C.p,Object.assign({},opts,{upper:Float64Array.from(R.V,(v,i)=>open[i]?Infinity:v),skip:R.skip})); if(!S.converged) return null;
    return Float32Array.from(up,(x,i)=>{ if(!x) return NaN; const more=S.V[i]-R.V[i]; return more<0 && (!R.simple || more>-1e-9*R.V[i])?0:more; });
  }catch(e){ if(e!==SOLVER_FULL && e!==SOLVER_SPENT) throw e; return null; } finally{ room.back(mark); }
}
// The same for one item, as the plan's steps carry it: {more, extras, simple}. more: what fixing the item costs more than a new one (null: nothing is sure to fix it; absent: not known). extras: other modifiers may stay on the finished item.
// simple: the plan goes for less trouble at a little more cost, so what it gives up need not be what costs more.
function solverOver(R,i){ const x=R.goOn?R.goOn[i]:NaN; return {...(x===x?{more:x<Infinity?x:null}:{}),...(R.M.leftovers?{extras:true}:{}),...(R.simple?{simple:true}:{})}; }
// ---------- a riskier plan for the one item there is ----------
// With one item only (C.oneBase) the plan above never starts over, so it has to be sure to finish on that item. It has no step that can leave the item without a sure way on: no Fracturing Orb that can lock the wrong modifier, no Forgemark
// whose Reforge can bring one that has to go. That can cost ten or a hundred times as much. So the same graph is solved once more with those steps in it, for a plan that costs less and can ruin the item, and the player is asked.
// The model. W: the items from which the plan above is sure to finish (R.safe), at a cost that the arithmetic can tell. On an item outside of W, and on none in W, the plan may give the item up. The solving takes that for buying the starting item again at a price L, what the item is worth to the
// player, and starts from it anew. So a craft is a run of tries, each like the first: a try begins with the starting item and ends finished or given up. With N the number of items that a finished craft gives up on average, E what the solving says that it costs,
// and g the chance that a try ends with the item given up,
//   N = g / (1 - g), so g = N / (1 + N): the tries up to the first that finishes are the throws of a coin;
//   E = (1 + N) c + N L, so c = (E - N L) / (1 + N): c is what one try costs on average, however it ends (Wald's equation).
// The player has one item, so one try. g and c are what the plan says; L is in neither. Both are worked out from the steps themselves (solverOneTry), and the tests hold them against the two equations. E = c + g (L + E) says what the plan goes by: an item that
// is ruined costs its worth and doing it all again. The argument in full: docs/review/remaining-mechanics.md, section 28.
// What "ruined" says: the plan gives the item up. Nothing is sure to finish it then. On most crafts nothing can finish it at all; where luck still could (hopeless, solverRiskPlanWork), g is more than the chance that the item is lost for good, never less.
// Ruining an item must never be what makes a step a good one. An item in W can be so bad that going on with it costs more than L + E. Then the solving would gain by any step that ruins it, and there is such a step: an orb on the wrong item. As the plan goes on with
// every item in W, whatever that costs, the item is worth at least as much to the player as the worst of these costs more than a new one. So L is doubled until no item in W that the plan comes to is worse than one given up and still put at risk.
// SOLVER_RISK: worth, parts: the item counts as being worth that many Exalted Orbs at least, or this part of what the sure plan costs, where the player has not said what it is worth (solverWorth; the second part where no risk is worth a question at the first). less: the riskier plan is worth a question where it costs so
// much less than the sure one, with every ruined item counted at its worth, and saves as much as the item is worth (solverWorthAsking). turns: how often L is doubled at most; first: to this part of E at least, for what is smaller than that changes next to nothing (F is L + E). work, least: how much work it may take, as a part of what the search took (seconds in the core). look: solverLuckWork.
const SOLVER_RISK={worth:100,parts:[0.1,0.01],less:0.25,turns:12,first:0.01,work:1,least:3e10,look:50};
// What the item counts as being worth, in Exalted Orbs: {worth, typed: the player has said it}, or null where nothing says it. C.worth: what the player has typed, {item: for another one like the item, base: for a new base}. safe: what the sure plan costs (null: there
// is none). guess: which of SOLVER_RISK.parts. (The price of a new base is that of a plain one, which the item is not: with it at hand nobody has "only this one". So it is the least that the item is worth.)
function solverWorth(C,safe,guess=0){
  const {item,base}=C.worth||{}, known=x=>typeof x==="number" && x>=0; if(known(item)) return {worth:item,typed:true}; if(!(safe>0) && !known(base)) return null;
  return {worth:Math.max(SOLVER_RISK.worth,safe>0?SOLVER_RISK.parts[guess]*safe:0,known(base)?base:0),typed:false};
}
// Is a riskier plan worth a question? all: what a finished item costs with it when every ruined one costs what the item is worth; spend: what it spends on the one item; safe: what the sure plan costs (null: there is none, then any other is).
const solverWorthAsking=({safe,all,spend,worth})=>safe==null || all<=(1-SOLVER_RISK.less)*safe && safe-spend>=worth;
// The cheapest plan that may ruin the item, on the graph of R: the sure plan, or what the search came to where there is none. worth: L. opts: after (the riskier plan at another worth, to begin with), priceOf, work, now, left (a function that gives the time that is left, as an option), told (gets never: true where
// nothing leads to a finished item, with any luck, and work: true where the work that it may take was used up).
// Returns the solution of one try: a finished item and one that the plan gives up are its ends (done; finished, lost: which of the two), V is what a try still spends from an item on, however it ends, and expected what the whole try does. With it:
//   sure     W                                           ruin     the chance that a try which is at the item ends with it ruined
//   value    what the solving goes by: E from there, with L + E for an item that is given up. Which of two items is the better one is told by it, and by nothing else
//   danger   outside of W: the chance that the item is ruined before it is one of W again or finished
//   hope     a mark for every item that luck could still finish, hopes: the plan gives some of those up (both set by solverRiskPlanWork)
//   worth    L, all: E. null: the plan can't gain anything by a risk, nothing leads to a finished item, or there was no room or not enough work.
function solverRisk(R,worth,opts){ return solverRun(solverRiskWork(R,worth,opts)); }
// A mark for each of n places, 1 where f says so of its number. (A loop: Uint8Array.from with a function takes twenty times as long, a tenth of a second and more on a large graph, and nobody is answered meanwhile.)
const solverWhere=(n,f)=>{ const out=new Uint8Array(n); for(let i=0;i<n;i++) if(f(i)) out[i]=1; return out; };
function* solverRiskWork(R,worth,opts){
  opts=opts||{}; if(R.slim) return null; const {flat,menu,done,through,room,start}=R, N=flat.places, sure=solverWhere(N,i=>R.safe[i] && (done[i] || R.V[i]<Infinity)), priceOf=opts.priceOf||R.C.p, price=k=>k===SAME_ITEM?worth:priceOf(k), mark=room.used, skip=new Set(R.skip||[]);
  // (Giving up is one step more, the same for all of these items. It comes behind those of the graph, in the same arrays, and is taken away again.)
  const {steps,results,held}=flat, blocks=flat.blocks.length, lists=flat.to.length, undo=()=>{ flat.steps=steps; flat.results=results; flat.held=held; flat.blocks.length=blocks; flat.to.length=lists; flat.close(); };
  try{
    room.take(10*N); const from=new Uint32Array(N), count=new Uint16Array(N), was=[flat.from[start],flat.count[start]]; flat.open(start,1); const out=flat.add(menu.length,[start],[1],0,1,1); flat.from[start]=was[0]; flat.count[start]=was[1];
    let any=false; for(let i=0;i<N;i++) if(!sure[i] && !done[i] && !through[i] && i!==start && !(R.seen && !R.seen[i])){ from[i]=out; count[i]=1; any=true; } if(!any) return null;
    const G=Object.assign(Object.create(Object.getPrototypeOf(R)),R,{menu:menu.concat([{kind:"rebuy",ledger:{[SAME_ITEM]:1}}]),gone:R.gone?Uint8Array.from([...R.gone,0]):null,more:{from,count}},R.base?{hidden:(i,m)=>m===menu.length?[[[[start]]]]:R.hidden(i,m)}:{});
    Object.assign(G,yield* solverSafeWork(flat,done,R.seen?R.seen.slice():null,G.gone,false,G.more)); const {safe}=G; if(!safe[start]){ if(opts.told) opts.told.never=true; return null; }
    // It begins with the sure plan on the items in W, and gives all others up. (Or with the riskier plan at another worth, which gives up what has no step in it.)
    let S=null, seen=null, taken=new Uint32Array(N).fill(SOLVER_NONE); for(let i=0;i<N;i++) if(safe[i] && !done[i]) taken[i]=opts.after && opts.after.taken[i]!==SOLVER_NONE?opts.after.taken[i]:count[i]?out:through[i]?flat.from[i]:R.taken[i]; yield {what:"solve"};
    const solve=function*(){ if(S) room.give(12*N); S=yield* solverSolveWork(G,price,Object.assign({work:opts.work,now:opts.now,from:{flat,taken},skip},opts.left?opts.left():{})); if(S.stopped) throw SOLVER_STOP; taken=S.taken; };
    for(let turn=0,bad=0;;){
      yield* solve(); if(!S.certain) return null;
      // (A plan with levels has to lead on whatever lies behind a note, solverEnds. Where it does not, the steps in question are left out.)
      const over=S.spent || S.full, open=R.base?(yield* solverEndsWork(S)).filter(i=>S.taken[i]!==out):[]; if(open.length){ if(over || ++bad>SOLVER_ENDS_TRIES){ if(over && opts.told) opts.told.work=true; return null; } for(const i of open) skip.add(S.taken[i]); continue; }
      const pays=solverRuinPays(S,sure,out,worth); yield {what:"solve"}; if(!pays.length || !(seen=solverComesTo(S,out),pays.some(i=>seen[i]))) break; if(over || ++turn>SOLVER_RISK.turns){ if(over && opts.told) opts.told.work=true; return null; } worth=Math.max(2*worth,SOLVER_RISK.first*S.expected);
    }
    // (The same on items that the plan never comes to, but somebody can ask about. From such an item on the sure plan's steps are taken, until it is one that the plan comes to or is finished: they stay in W, and they come to an end. So nothing is solved for it
    // again, and what the plan does on its own items stays as it is. Items that lead there cost more then, and can be such ones themselves. After a few rounds all that are left take the sure plan's steps.)
    const whole=S.converged && !S.spent && !S.full;
    for(let turn=0;;turn++){
      let ahead=solverRuinPays(S,sure,out,worth); yield {what:"solve"}; if(!ahead.length) break; const own=new Uint8Array(N); taken=Uint32Array.from(S.taken); if(turn>2) for(let i=0;i<N;i++) if(sure[i] && !seen[i] && !done[i]) ahead.push(i);
      while(ahead.length){ const i=ahead.pop(); if(own[i] || seen[i] || done[i]) continue; own[i]=1; taken[i]=R.taken[i]; flat.each(taken[i],j=>{ if(!own[j] && !seen[j] && !done[j]) ahead.push(j); }); }
      const work={done:0,most:Infinity}, {V}=S; room.give(12*N); S=yield* solverSolveWork(G,price,{work,now:opts.now,from:{flat,taken},passes:0,upper:V}); if(opts.work) opts.work.done+=work.done; if(S.stopped) throw SOLVER_STOP; if(R.base && (yield* solverEndsWork(S)).some(i=>S.taken[i]!==out)) return null;
    }
    const lost=new Uint8Array(N); for(let i=0;i<N;i++) if(safe[i] && S.taken[i]===out) lost[i]=1; undo(); yield {what:"solve"};
    const T=yield* solverOneTry(R,S,lost,sure,priceOf,opts); return Object.assign(T,{value:S.V,worth,all:S.expected,converged:whole});
  }finally{ undo(); room.back(mark); }
}
// The items in W that are worse than one given up and that the plan S puts at risk all the same.
function solverRuinPays(S,sure,out,worth){ const {flat,start,taken,V}=S, most=(V[start]+worth)*(1+1e-9), list=[]; for(let i=0;i<flat.places;i++) if(sure[i] && V[i]>most && V[i]<Infinity && taken[i]!==SOLVER_NONE && !flat.all(taken[i],sure)) list.push(i); return list; }
// The items that the plan S comes to, a mark for every place. out: the step that gives an item up.
function solverComesTo({flat,start,taken},out){ const seen=new Uint8Array(flat.places), queue=[start]; seen[start]=1; while(queue.length){ const u=taken[queue.pop()]; if(u!==SOLVER_NONE && u!==out) flat.each(u,j=>{ if(!seen[j]){ seen[j]=1; queue.push(j); } }); } return seen; }
// One try with the steps of S on the graph of R: from an item until it is finished or given up (lost).
// The items that these steps never ruin are found first, and are ends where the chances are worked out. Theirs is 0, and the passes over a large group of items go on until every value is exact as a part of itself, which nothing but 0 ever is there:
// on a helmet of 1.4 million items that took four minutes, for items that the plan never comes to. (What the solving says of such an item is what the try costs from there, for L is not in it. Of the items of which that is so, or nearly, those stay that lead to no others.)
function* solverOneTry(R,S,lost,sure,priceOf,opts){
  const {flat,done:finished}=R, {safe}=S, N=flat.places, taken=S.taken.slice(), ends=solverWhere(N,i=>finished[i]||lost[i]), own=Object.assign(Object.create(Object.getPrototypeOf(R)),R,{done:ends,safe,first:null}), nothing=()=>0; for(let i=0;i<N;i++) if(lost[i]) taken[i]=SOLVER_NONE; yield {what:"solve"};
  // (It is counted, but has no limit: it is a part of what the solving took.)
  const along=function*(G,cost,upper){ const work={done:0,most:Infinity}, T=yield* solverSolveWork(G,cost,Object.assign({work,now:opts.now,from:{flat,taken},passes:0},upper?{upper}:{})); if(opts.work) opts.work.done+=work.done; if(T.stopped) throw SOLVER_STOP; return T; };
  const T=yield* along(own,priceOf), never=solverWhere(N,i=>finished[i] || taken[i]!==SOLVER_NONE && !(S.V[i]-T.V[i]>1e-6*S.V[i]));
  for(let less=true;less;){ less=false; for(let i=0;i<N;i++){ if((i&65535)===65535) yield {what:"solve"}; if(never[i] && !finished[i] && !flat.all(taken[i],never)){ never[i]=0; less=true; } } }
  const chance=function*(stop){ return (yield* along(Object.assign(Object.create(Object.getPrototypeOf(own)),own,{done:solverWhere(N,i=>ends[i]||never[i]||stop&&stop[i])}),nothing,Float64Array.from(lost))).V; }, ruin=yield* chance(null), danger=yield* chance(sure);
  return Object.assign(T,{taken,choice:solverChoice(own,taken),finished,lost,sure,ruin,danger});
}
// What the step of a riskier plan S on item i can do to it: {now: how likely it is that this one use ruins the item, later: that the item is none of W any more after it and is ruined before it is again, luck: luck could still finish some of the items that it leaves
// ruined}. null: nothing. (One Reforge turns every mark; the search takes them one after another.)
function solverRiskOf(S,i){
  if(!S.lost || S.done[i] || S.taken[i]===SOLVER_NONE) return null; const forged=j=>!S.done[j] && S.taken[j]!==SOLVER_NONE && S.menu[S.flat.entry(S.taken[j])].kind==="reforge", all=forged(i); let luck=false; const ruined=(j,first)=>{ let sum=0; for(const [k,p] of solverLeads(S,j)) if(S.lost[k]){ sum+=p; if(S.hope && S.hope[k]) luck=true; } else if(first?all && forged(k):forged(k)) sum+=p*ruined(k,false); return sum; };
  const now=ruined(i,true); let later=0; if(S.sure[i]) for(const [j,p] of solverLeads(S,i)) if(!S.done[j] && !S.sure[j]) later+=p*S.danger[j]; if(later>0 && S.hopes) luck=true; return now+later>1e-12?{now,later,...(luck?{luck:true}:{})}:null;
}
// ---------- using the solution ----------
// The step the solution takes on a real item: an action for the trial loop, or a terminal answer.
function solverNextAction(C,policy,st){
  const R=policy.solver, s=solverPosition(R.M,st), i=R.index.of(s);
  if(s!==SOLVER_DEAD && solverDone(R.M,s)) return {stageId:"solver",kind:"terminal",status:"completed",reason:"targets_satisfied"};
  if(i!=null && R.lost && R.lost[i]) return {stageId:"solver",kind:"terminal",status:"ruined",reason:"item_ruined"};      // (a riskier plan, solverRiskWork: here it gives the one item up)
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
    if(SOLVER_NO_LEVEL.includes(b.flag)) return;
    const low=M.T.findIndex(t=>t.lowType===k), next=M.T.findIndex(t=>t.nextType===k);
    out.push({cls:{b:k},what:b.name||(b.flux && M.flux.fams[b.flux.at].i<0?b.flux.label:null)||(next>=0?"a tier of "+M.T[next].name+" that is one too low":low>=0?"a tier of "+M.T[low].name+" that is too low"+(b.flux?M.flux.fams[b.flux.at].cls.length>2?`: ${b.flux.label}`:"":", or another modifier in its way"):b.flux?solverFluxSaid(M,b):"a modifier that blocks "+b.mask.map(i=>M.T[i].name).join(" and "))});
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
    const named=M.mustGo.get(m.id), mask=solverMask(M,m), flux=solverFluxKind(M,m);
    if(flux!==undefined) return flux!=null && cls.b===flux;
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
const solverHidden=(M,s)=>s.u?solverUSide(M,s):s.hd?(s.jd.prefix?"prefix":"suffix"):null;
// A position in words: "Rare: +80–99 to maximum Life on; +31–35% to Fire Resistance missing; 2 other suffixes".
function solverDescribe(M,s){
  if(s===SOLVER_DEAD) return "an item that cannot be finished";
  const rarity=s.r[0].toUpperCase()+s.r.slice(1), parts=[];
  M.T.forEach((t,i)=>{ parts.push(t.name+(s.t[i]?" on"+(M.flux && M.flux.slot[i]>=0 && !s.f[i]?` (tier class ${solverFluxClass(M,s,i)+1})`:"")+(s.f[i]?" (fractured)":t.mustLock?" (still to be fractured)":"")+(s.dz===i+1 && !t.des?" (desecrated)":"")+(s.c[i] && !M.T[i].either?" (crafted)":"")+(s.nq>>i&1?s.q?" (with the quality)":" (needs the quality)":""):s.up>>i&1?" under an Upgrading Forgemark":solverBlocked(M,s,i)?" blocked":" missing")); });
  M.btypes.forEach((b,k)=>{ if(s.b[k]) parts.push(b.name?`${b.name} still to remove`:b.flag==="x"?`${s.b[k]} ${b.side}${s.b[k]>1?"es":""} that the planner does not know`:b.flux && !b.mask.length?`${b.flux.label}${b.flux.crafted?" (crafted)":""}, not asked for`:`${s.b[k]} modifier${s.b[k]>1?"s":""} that block${s.b[k]>1?"":"s"} ${b.mask.map(i=>M.T[i].name).join(" and ")}`); });
  for(const x of M.sides){ const d=s.hd?0:s.jd[x], n=s.j[x]+s.jc[x]+d; if(n) parts.push(`${n} other ${x}${n>1?"es":""}`+(s.jc[x]?" (one crafted)":"")+(d?" (one desecrated)":""));
    if(s.jf[x]) parts.push(`${s.jf[x]} fractured other ${x}${s.jf[x]>1?"es":""} that stay${s.jf[x]>1?"":"s"}`); }
  if(s.u) parts.push("an Unrevealed Desecrated modifier");
  if(s.hd) parts.push(`an Unrevealed Desecrated ${solverHidden(M,s)} that cannot be the wanted modifier`);
  if(s.am) parts.push(`the Mark of the Abyssal Lord (a ${s.am})`);
  if(s.rn) parts.push(solverRunes(s).map(r=>AUGMENT_RUNES[r]).join(" and ")+" in a socket");
  const levels=solverNoteText(M,s); if(levels) parts.push(levels);
  for(const x of M.sides){ const n=solverMarks(s,x); if(n) parts.push(`${n} Forgemark${n>1?"s":""} in place of ${x}es`); }
  if(s.bm) parts.push("a Bloodmark in place of a suffix");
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
  const kind=g=>{ const b=g<2?null:M.btypes[g-2]; return {side:b?b.side:sides[g],what:!b?"another "+sides[g]:b.name||(b.flux && !b.mask.length?b.flux.label:"")||"a modifier that blocks "+b.mask.map(k=>M.T[k].name).join(" and ")}; };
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
  // (unknown: the ones that the planner does not know and that can go; one that is fractured, crafted or desecrated is counted there.)
  for(const x of M.sides){ others[x]={plain:s.j[x],crafted:s.jc[x],desecrated:s.hd?0:s.jd[x],fractured:s.jf[x]}; const n=M.btypes.reduce((a,b,k)=>a+(b.flag==="x" && b.side===x?s.b[k]:0),0); if(n) others[x].unknown=n; }
  // (resistances: the ones nobody asked for that a Flux could change, by name. They are in none of the other counts.)
  const like=M.btypes.filter((b,k)=>s.b[k] && b.flux && !b.mask.length && !b.name);
  // (tiers: of a wanted resistance whose good tiers are not all the same to a Flux, which of them it has.)
  const tiers={}; if(M.flux) M.T.forEach((t,i)=>{ if(s.t[i] && !s.f[i] && M.flux.slot[i]>=0){ const f=M.flux.of[i], of=f.cls[solverFluxClass(M,s,i)].tiers.map(ti=>f.raw.tiers[ti].t); tiers[t.name]=of.length>1?of[0]+" to "+of[of.length-1]:of[0]; } });
  return {rarity:s.r,on:names(i=>s.t[i]===1),missing:names(i=>!s.t[i] && !blocked(i)),blocked:names(blocked),
    // (toFracture: on the item, and still to be fractured. Present only when there is one.)
    ...(M.locks && M.T.some((t,i)=>t.mustLock && s.t[i] && !s.f[i])?{toFracture:names(i=>M.T[i].mustLock && s.t[i]===1 && !s.f[i])}:{}),
    fractured:names(i=>s.f[i]===1),crafted:names(i=>s.c[i]===1 && !M.T[i].either),
    // (desecrated: the wanted ordinary modifier that is on the item as its desecrated one, from a bone. Present only when there is one.)
    ...(s.dz>0 && !M.T[s.dz-1].des?{desecrated:[M.T[s.dz-1].name]}:{}),
    blockers:M.btypes.map((b,k)=>({side:b.side,blocks:b.mask.map(i=>M.T[i].name),count:s.b[k],hasToGo:!!b.go})).filter(b=>b.count>0 && b.blocks.length>0),
    toRemove:M.btypes.filter((b,k)=>b.name && s.b[k]>0).map(b=>b.name),
    others,pending:s.pend,...(Object.keys(tiers).length?{tiers}:{}),...(like.length?{resistances:like.map(b=>b.flux.label+(b.flux.crafted?" (crafted)":""))}:{}),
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
    ...(solverMarked(s)?{marks:{prefix:Object.fromEntries(SOLVER_GRADES.map((g,i)=>[g,s.mk.prefix[i]])),suffix:Object.fromEntries(SOLVER_GRADES.map((g,i)=>[g,s.mk.suffix[i]])),...(s.up?{upgrading:M.T.filter((t,i)=>s.up>>i&1).map(t=>t.name)}:{}),
      // (blood: the vial whose Bloodmark is on the item, in place of a suffix.)
      ...(s.bm?{blood:M.blood.vials[s.bm-1].tool}:{})}}:{})};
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
  if(a.kind==="reveal") return "reveal at the Well of Souls"+(a.echoes?" with Omen of Abyssal Echoes":"")+(a.wantName?", for "+a.wantName:"");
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
  M.btypes.forEach((b,k)=>{ const n=u.b[k]-s.b[k]; if(n>0) parts.push(b.name?"brings back "+b.name+", which was marked for removal":b.flux && !b.mask.length?solverFluxSaid(M,b)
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
  const forced=j=>R.through && R.through[j]?(R.choice && R.choice[j])||R.stepsAt(j)[0]||null:null;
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
// The same without the words: a map from each item to its chance.
function solverLeads(R,i){
  if(!R.flat){ const sum=new Map(); for(const [p,j] of solverResults(R,i,R.choice[i])) sum.set(j,(sum.get(j)||0)+p); return sum; }      // (a plan that somebody has written by hand)
  const {flat,base,through,taken,menu}=R; let cur=new Map(), next=cur; const put=(j,p)=>{ next.set(j,(next.get(j)||0)+p); };
  const step=(j,u,scale)=>{ const again=flat.again(u), a=menu[flat.entry(u)], owes=a.kind==="alch" || a.two || a.kind==="roll", f=scale/again; flat.each(u,(x,p)=>{ if(!base || owes || base[x]>=0) put(x,p*f); else flat.each(flat.from[x],(y,w)=>put(y,p*f*w)); }); if(again>1) put(j,scale*(1-1/again)); };
  step(i,taken[i],1);
  for(let more=true;more;){ more=false; for(const j of cur.keys()) if(through[j]){ more=true; break; } if(!more) break; next=new Map(); for(const [j,p] of cur) if(!through[j]) put(j,p); else step(j,taken[j]===SOLVER_NONE?flat.from[j]:taken[j],p); cur=next; }
  return cur;
}
// ---------- which items a craft passes through ----------
// The plan as a chain over the items it can reach from the start: for each, where its step leads and how likely.
// (Item 0 is the start. A finished item, and one the plan has no step for, lead nowhere.)
function* solverPlanChainWork(R){
  // (results: whether the plan has a step there.)
  const ids=[R.start], at=new Map([[R.start,0]]), succ=[], results=[];
  for(let n=0;n<ids.length;n++){
    const i=ids[n]; if((n&1023)===1023) yield {what:"solve"};
    if(R.done[i] || !(R.taken?R.taken[i]!==SOLVER_NONE:R.choice[i])){ succ.push([]); results.push(false); continue; }
    const list=[]; for(const [j,p] of solverLeads(R,i)){ let v=at.get(j); if(v==null){ at.set(j,v=ids.length); ids.push(j); } list.push([v,p]); }
    succ.push(list); results.push(true);
  }
  return {ids,at,succ,results};
}
// A craft is a run of attempts: each begins at the start and ends when the item is finished or the plan is back at
// the start (it started over, or bought the starting item again). Within one attempt the items fall into groups
// that can come back to each other; the groups are given here so that each comes after every group it can lead to.
function solverLoops(succ){ return solverRun(solverLoopsWork(succ)); }
function* solverLoopsWork(succ){
  let looked=0; const n=succ.length, num=new Int32Array(n).fill(-1), low=new Int32Array(n), on=new Uint8Array(n), stack=[], out=[]; let counter=0;
  for(let root=0;root<n;root++){
    if(num[root]>=0) continue;
    const work=[[root,0]]; num[root]=low[root]=counter++; stack.push(root); on[root]=1;
    while(work.length){
      const top=work[work.length-1], v=top[0], list=succ[v]; if(++looked>200000){ looked=0; yield {what:"solve"}; }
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
// links of v that stay in the group, by passes (solverPasses). order: the group in the order in which a craft comes to its items (or the
// other way round), so that one pass carries a value a long way. links: from[v] to from[v+1] are those of v in to and p; inside(v, u); place: room for a number for every item.
function* solverGroupPassesWork(order,given,links,self){
  const m=order.length, at=links.place, from=new Int32Array(m+1); order.forEach((v,x)=>{ at[v]=x; }); let long=0; for(let x=0;x<m;x++){ const v=order[x]; if((x&4095)===4095) yield {what:"solve"}; for(let e=links.from[v];e<links.from[v+1];e++) if(links.inside(v,links.to[e])) long++; }
  const U=new Int32Array(long), P=new Float64Array(long); let k=0; for(let x=0;x<m;x++){ const v=order[x]; if((x&4095)===4095) yield {what:"solve"}; for(let e=links.from[v],end=links.from[v+1];e<end;e++) if(links.inside(v,links.to[e])){ U[k]=at[links.to[e]]; P[k++]=links.p[e]; } from[x+1]=k; }
  const start=Float64Array.from(order,given), scale=Float64Array.from(order,v=>1/(1-Math.min(self[v],1-1e-15))), y=new Float64Array(m);
  if(yield* solverPassesWork(y,Int32Array.from(order,(v,x)=>x),from,U,P,start,scale,1e-10)) return y;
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
// (In parts: solverPassingWork, for whoever has to go on answering meanwhile.)
function solverPassing(R){ return solverRun(solverPassingWork(R)); }
function* solverPassingWork(R){
  const chain=yield* solverPlanChainWork(R), loops=yield* solverLoopsWork(chain.succ), n=chain.succ.length; yield {what:"solve"};
  const groupOf=new Int32Array(n), local=new Int32Array(n); loops.forEach((group,k)=>group.forEach((v,x)=>{ groupOf[v]=k; local[v]=x; }));
  const inside=[]; let looked=0; for(const group of loops){ inside.push(solverLoopVisits(chain,group,local)); looked+=group.length>400?0:group.length**3; if(looked>4e6){ looked=0; yield {what:"solve"}; } }
  // (A number for each item of a list, in parts where it is a long one.)
  const eachOf=function*(list,f){ const out=new Float64Array(list.length); for(let x=0;x<list.length;x++){ if((x&4095)===4095) yield {what:"solve"}; out[x]=f(list[x],x); } return out; };
  const self=yield* eachOf(chain.succ,(list,v)=>{ let sum=0; if(v!==0) for(const [j,p] of list) if(j===v) sum+=p; return sum; });
  const toGo=v=>R.V[chain.ids[v]];
  // (Who leads on to an item, but for the start and the item itself, and where an item leads: flat lists, those of item v from from[v] to from[v+1].)
  const each=function*(f){ for(let u=0;u<n;u++){ if((u&4095)===4095) yield {what:"solve"}; for(const x of chain.succ[u]) if(x[0]!==0 && x[0]!==u) f(u,x[0],x[1]); } };
  const listed=function*(back){ const from=new Int32Array(n+1); yield* each((u,v)=>{ from[(back?v:u)+1]++; }); for(let v=0;v<n;v++) from[v+1]+=from[v]; const at=from.slice(0,n), to=new Int32Array(from[n]), p=new Float64Array(from[n]); yield* each((u,v,q)=>{ const a=back?v:u; to[at[a]]=back?u:v; p[at[a]++]=q; }); return {from,to,p,place:new Int32Array(n)}; };
  const into=yield* listed(true), out=yield* listed(false); into.inside=out.inside=(v,u)=>groupOf[u]===groupOf[v];
  // How often one attempt is at each item: groups in the order an attempt meets them.
  const perAttempt=new Float64Array(n);
  for(let k=loops.length-1;k>=0;k--){
    const group=loops[k], m=group.length, B=inside[k];
    const come=v=>{ let sum=v===0?1:0; for(let e=into.from[v];e<into.from[v+1];e++) if(groupOf[into.to[e]]!==k) sum+=into.p[e]*perAttempt[into.to[e]]; return sum; }, entering=m>4096?yield* eachOf(group,come):group.map(come);
    if(B) for(let x=0;x<m;x++){ let sum=0; for(let w=0;w<m;w++) sum+=entering[w]*B[w*m+x]; perAttempt[group[x]]=sum; }
    else { const order=group.slice().sort((a,b)=>toGo(b)-toGo(a) || a-b), y=yield* solverGroupPassesWork(order,v=>entering[local[v]],into,self); order.forEach((v,x)=>{ perAttempt[v]=y[x]; }); }
  }
  // The chance that an attempt which is at an item finishes before it is back at the start: groups from the end.
  const finishes=new Float64Array(n);
  for(let k=0;k<loops.length;k++){
    const group=loops[k], m=group.length, B=inside[k];
    if(m===1 && !chain.results[group[0]]){ finishes[group[0]]=R.done[chain.ids[group[0]]]?1:0; continue; }
    const go=v=>{ let sum=0; for(const [j,p] of chain.succ[v]) if(j!==0 && groupOf[j]!==k) sum+=p*finishes[j]; return sum; }, leaving=m>4096?yield* eachOf(group,go):group.map(go);
    if(B) for(let x=0;x<m;x++){ let sum=0; for(let w=0;w<m;w++) sum+=B[x*m+w]*leaving[w]; finishes[group[x]]=sum; }
    else { const order=group.slice().sort((a,b)=>toGo(a)-toGo(b) || a-b), y=yield* solverGroupPassesWork(order,v=>leaving[local[v]],out,self); order.forEach((v,x)=>{ finishes[v]=y[x]; }); }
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
// (In parts: solverBranchesWork. On a long plan the looking for lines through all of its items takes seconds.)
function solverBranches(R,opts,passing){ return solverRun(solverBranchesWork(R,opts,passing)); }
function* solverBranchesWork(R,opts,passing){
  const rest={what:"solve"}; opts=opts||{}; const minChance=opts.minChance==null?0.01:opts.minChance, max=opts.max||24;
  const P=passing||(yield* solverPassingWork(R)), chain=P.chain, n=chain.succ.length, listed=new Set([0]);
  // Items that show the same wanted modifiers and take the same step read as one (a page shows them as one card):
  // "the +4 is on, the essence's modifier is missing: use the essence", whatever else is on the item. Such a kind
  // of item is ranked by the chance that a craft passes through any of them (taken as the sum of their chances, 1
  // at most), so that a step every craft takes is listed even where each single item it is taken on is rare. First
  // the likeliest item of every kind, kinds in that order; then the remaining items, likeliest first.
  // (Of a riskier plan, solverRiskWork, a try can also end with an item that the plan gives up, lost. One entry for each kind of those is enough.)
  const isLost=v=>!!R.lost && R.lost[chain.ids[v]]===1, isDone=v=>!!R.done[chain.ids[v]] && !isLost(v);
  const kindOf=v=>{ if(isLost(v)) return "ruined"; const i=chain.ids[v], st=R.states[i], a=R.choice[i], step=isDone(v)?"done":a?solverStepText(R.menu[a.m]):"stuck";
    return st===SOLVER_DEAD?"dead|"+step:st.r+"|"+st.t.join("")+"|"+st.f.join("")+"|"+R.M.T.map((t,k)=>solverBlocked(R.M,st,k)?1:0).join("")+"|"+step; };
  const kinds=new Map(); for(let v=1;v<n;v++) if(P.chance[v]>=minChance){ const key=kindOf(v); if(!kinds.has(key)) kinds.set(key,[]); kinds.get(key).push(v); }
  const byChance=(x,y)=>P.chance[y]-P.chance[x] || x-y;
  const ranked=[...kinds.values()].map(members=>({members:members.sort(byChance),weight:Math.min(1,members.reduce((sum,v)=>sum+P.chance[v],0))}))
    .sort((x,y)=>y.weight-x.weight || byChance(x.members[0],y.members[0]));
  for(const kind of ranked){ if(listed.size>=max) break; listed.add(kind.members[0]); }
  for(const v of ranked.flatMap(kind=>kind.members.slice(1)).filter(v=>!isLost(v)).sort(byChance)){ if(listed.size>=max) break; listed.add(v); }
  let ending=-1; for(let v=0;v<n;v++) if(isDone(v) && (ending<0 || P.chance[v]>P.chance[ending])) ending=v;
  if(ending>=0) listed.add(ending); if(R.lost){ let worst=-1; for(let v=0;v<n;v++) if(isLost(v) && (worst<0 || P.chance[v]>P.chance[worst])) worst=v; if(worst>=0) listed.add(worst); }
  // Every tool of which a finished craft uses half a piece or more on average (so, every tool that at least half of
  // all finished crafts use): the likeliest item whose step uses it.
  const ledgerOf=v=>chain.results[v]?R.menu[R.choice[chain.ids[v]].m].ledger:{};
  const tools=new Set(); for(let v=0;v<n;v++){ if((v&4095)===4095) yield rest; for(const key in ledgerOf(v)) tools.add(key); }
  for(const key of tools){ yield rest;
    if(!(P.counts[solverToolName(key)]>=0.5) || [...listed].some(v=>key in ledgerOf(v))) continue;
    let best=-1; for(let v=0;v<n;v++) if(key in ledgerOf(v) && (best<0 || P.chance[v]>P.chance[best])) best=v;
    if(best>=0) listed.add(best);
  }
  // The likeliest line of results from the start to each item.
  const reach=new Float64Array(n), from=new Int32Array(n).fill(-1); reach[0]=1;
  for(let changed=true, pass=0; changed && pass<n; pass++){ changed=false;
    for(let u=0;u<n;u++){ if((u&4095)===4095) yield rest; if(reach[u]>0) for(const [v,p] of chain.succ[u]) if(v!==u && reach[u]*p>reach[v]*(1+1e-12)){ reach[v]=reach[u]*p; from[v]=u; changed=true; } } }
  // From every listed item to a finished one through listed items. A listed finished item comes with the whole line
  // from the start (how a craft that ends there goes; listed below), and the items on such a line have their way.
  // Every other listed item gets the shortest way to one of them (often: start over, and on from the start), or to
  // a finished item of its own.
  const settled=new Set(); for(const d of listed) if(isDone(d)) for(let u=d; u>=0 && !settled.has(u); u=from[u]) settled.add(u);
  const far=new Int32Array(n).fill(-1), next=new Int32Array(n).fill(-1), queue=[];
  for(let v=0;v<n;v++) if(settled.has(v) || isDone(v)){ far[v]=0; queue.push(v); }
  const before=chain.succ.map(()=>[]); for(let u=0;u<n;u++){ if((u&4095)===4095) yield rest; for(const [v,p] of chain.succ[u]) if(v!==u) before[v].push([u,p]); }
  for(let k=0;k<queue.length;k++){ if((k&4095)===4095) yield rest; const v=queue[k]; for(const [u] of before[v]) if(far[u]<0){ far[u]=far[v]+1; queue.push(u); } }
  yield rest; for(let u=0;u<n;u++) if(far[u]>0){ let best=0; for(const [v,p] of chain.succ[u]) if(v!==u && far[v]===far[u]-1 && p>best){ best=p; next[u]=v; } }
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
    if(isLost(v)) return Object.assign(entry,{ruined:true,toGo:0});
    if(R.done[i]) return Object.assign(entry,{done:true,toGo:0});
    if(!a) return Object.assign(entry,{stuck:true,toGo:R.V[i]});
    const step=R.menu[a.m], results=solverResults(R,i,a).map(([p,j,what])=>Object.assign({chance:p,what,to:j,done:!!R.done[j]},R.lost && R.lost[j]?{done:false,ruined:true}:{})).sort((x,y)=>y.chance-x.chance);
    const risk=solverRiskOf(R,i), open=solverUnconfirmed(R.M,R.states[i],step,locks), over=solverGivesUp(step)?solverOver(R,i):null;      // (over: on an item that the plan gives up, what fixing it would cost more)
    return Object.assign(entry,{step:solverStepText(step),kind:step.kind,tools:solverTools(step),ledger:Object.assign({},step.ledger),price:R.cost[a.m],toGo:R.V[i],results},over?{over}:{},risk?{risk}:{},open.length?{unconfirmed:open}:{});
  });
}
// In a plan that goes by modifier levels the same item can need another step at other levels, and the list may not show that, for it has the
// likeliest items only. unlike, on a step of the list: the levels (range and lowest as in position.levels, with mods or counts) at which
// the plan takes another step on an item that is the same otherwise, and that step.
function solverUnlike(R,steps){
  if(!R.base) return; const listed=new Map(); for(const x of steps) if(x.step && x.position.levels){ const b=R.base[x.id]; if(!listed.has(b)) listed.set(b,[]); listed.get(b).push(x); }
  const said=R.menu.map(solverStepText); if(listed.size) R.base.forEach((b,i)=>{
    const like=R.taken[i]!==SOLVER_NONE && !R.done[i] && listed.get(b); if(!like) return; const step=said[R.flat.entry(R.taken[i])], other=like.filter(x=>x.step!==step); if(!other.length) return;
    const {range,lowest,mods,counts}=solverNoteData(R.M,R.stateAt(i)), one={step,range,lowest,...(mods?{mods}:{counts})}, name=JSON.stringify(one); for(const x of other){ x.unlike=x.unlike||[]; if(!x.unlike.some(y=>JSON.stringify(y)===name)) x.unlike.push(one); }
  });
}
// What a step rests on that is not confirmed in game, as short codes (the plan's notes say each in a sentence):
//   forgemark       the side and the weights of a reforged modifier
//   essence_level   an essence on an item whose level is below that of the essence's modifier
//   upgrade_level   an Upgrading Forgemark that lifts a modifier to a tier above the item's level (or can: one that is
//                   good enough can be of the best tier the item's level allows)
//   flux_table      a Flux: that what it makes comes from the table in the game's files that pairs the resistances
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
//   patch_weight    a step that rolls for a wanted modifier whose weight rests on the notes of patch 1.0.1 ("appear 25% more
//                   often"): the game has no weights to check it against
//   bloodmark       a Bloodvial, and the Reforge of its Bloodmark: which of the vial's modifiers comes (nobody has published the
//                   odds), and that it is reforged together with the Forgemarks on the item
function solverUnconfirmed(M,s,a,locks){
  const C=M.C, live=s!==SOLVER_DEAD, side=a.output&&a.output.type;
  // (A Reforge turns every mark on the item: with Forgemarks and a Bloodmark on it, it rests on what is not known of either.)
  const blood=a.kind==="mark"?a.grade===BLOOD:live && a.kind==="reforge" && !!s.bm, forge=a.kind==="mark"?a.grade!==BLOOD:a.kind==="reforge" && !(live && s.bm && !solverMarks(s,"prefix") && !solverMarks(s,"suffix"));
  // (The Reforge turns one mark after another: this step is about the first of those on the item.)
  const lifted=!live?-1:a.kind==="mark"&&solverLifts(a)?(a.cls.up!=null?a.cls.up:a.cls.lock):a.kind==="reforge"&&s.up?solverNextUpgrade(M,s):-1;
  const past=lifted>=0 && (M.T[lifted].flat.ilvl>C.itemLvl || (a.kind==="mark"?a.cls.lock!=null:!!locks && locks.has(lifted)));
  return [forge && lifted<0?"forgemark":null,blood?"bloodmark":null,past?"upgrade_level":null,a.kind==="flux"?"flux_table":null,essenceAboveLevel(C,a)?"essence_level":null,essenceOnQualityBase(C,a)?"breach_on_breach":null,solverOnMark(a)?"abyss_mark":null,live && a.kind==="socket" && (s.rn|M.runesFixed)?"two_runes":null,a.kind==="quality"?"catalyst_quality":null,
    live && solverWaits(s,a)?"before_reveal":null,
    live && solverWhittles(a) && Object.values(solverWhittleRests(M,s)).some(Boolean)?"whittle_level":null,
    live && a.emotion && solverCount(M,s,side)>=craftLimits(solverCap(M,s),"rare")[side]?"emotion_side":null,
    live && SOLVER_ROLLS.includes(a.kind) && !(a.kind==="reforge" && !forge) && M.T.some((t,i)=>t.w101 && !s.t[i])?"patch_weight":null].filter(Boolean);
}
// The steps that draw a modifier from the pool of what can roll.
const SOLVER_ROLLS=["transmute","augment","regal","exalt","alch","roll","chaos","reforge"];
// Said by a plan that rolls for a modifier whose weight the planner took from the notes of patch 1.0.1.
function patchWeightNote(M){
  const said={1.25:"appears 25% more often",1.5:"can roll roughly 50% more often",0.8:"appears 20% less often"}, list=M.T.filter(t=>t.w101);
  return `Patch 1.0.1 weights: ${list.map(t=>`“${t.name}” ${said[t.w101]||`comes ${t.w101} times as often`}`).join("; ")} since patch 1.0.1, by its notes (23 December 2026). `
    +`The game has no weights to read, so the planner multiplied the weight it had by that much. `
    // (build_data.py, PATCH_WEIGHTS: measured on the pools, the four kinds of damage come 1.38 to 1.40 times as often with a weight of 1.5 times.)
    +(list.some(t=>t.w101===1.5)?`The four kinds of damage on a ring grew together, and the pool with them, so with that weight each comes about 40% more often, not 50%; if the notes mean 50% for each, ${list.filter(t=>t.w101===1.5).length>1?"these come":"this one comes"} a little more often still than the planner says. `:"")
    +`How often a modifier appears is not quite its weight, and the notes give no more than these words: the odds of ${list.length>1?"these mods":"this mod"} are that uncertain.`;
}
// A step that changes an item whose desecrated modifier is not revealed yet.
const solverWaits=(s,a)=>!!(s.u||s.hd) && !["reveal","restart","rebuy","reforge","roll"].includes(a.kind);
// What nobody confirms about Omen of Whittling, on this item: crafted, desecrated: there is a wanted modifier of that sort that can
// be removed (does it count with its own modifier level?); locked: there is a fractured one that can have a lower level than the
// unwanted one that goes, whose class reaches up to the next line (does the omen pass over it?). That the omen can take a desecrated
// modifier is the game's own word: it marks them "if they can be rerolled" (patch notes 0.3.1).
function solverWhittleRests(M,s){
  const c=M.notes.least(M.notes.listOf(solverKinds(M,s)),s.note||0), end=c<=M.lines.length?M.lines[c-1]:Infinity;
  return {crafted:s.c.some((x,i)=>x && !s.f[i]),desecrated:s.dz>0,locked:M.T.some((t,i)=>s.f[i] && (s.c[i]?t.madeLevel:t.level)<end) || s.jf.prefix+s.jf.suffix>0};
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
function* solverHoldsWork(R,test){
  const seen=new Set([R.start]), queue=[R.start]; let looked=0;
  while(queue.length){ if(++looked>4096){ looked=0; yield {what:"solve"}; } const i=queue.pop(), a=R.choice[i]; if(test(R.states[i],a&&R.menu[a.m])) return true; if(a) for(const j of a.to) if(!seen.has(j)){ seen.add(j); queue.push(j); } }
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
// What the plan counts on for a wanted modifier that rolls less often than the easiest one a bone may give on its side (craft-engine.js, boneShare), as sentences. des: solverDesecration's. The page uses the same words.
const boneTimes=x=>x>=9.95?String(Math.round(x)):String(Math.round(x*10)/10), bonePct=x=>(x>=0.0995?Math.round(x*1000)/10:+(100*x).toPrecision(3))+"%";
// The typed chance held against the yardstick (craft-engine.js, boneYardstick), side by side: of the modifier that the typed number is for, the easiest one of the side, with a bone
// that has no minimum modifier level, or with an Ancient one where the typed chance is for that (C.desFor), and one look: what the typed number means. A side where nothing is to get has no entry. [{side, name, yardstick, times (typed over yardstick)}]; none on a base without real weights.
function solverBoneSuggest(C){
  const cands=boneCandidates(C).filter(t=>!t.des), out=[];
  for(const side of ["prefix","suffix"]){ const on=cands.filter(t=>t.type===side), top=on.some(t=>!t.isKeeper)?on.find(t=>t.name===boneShare(C,t).easiest):null, y=top?boneYardstick(C,top,C.desFor==="ancient"?boneAncientLevel():0):null; if(y) out.push({side,name:top.name,yardstick:y.chance,times:C.desChance/y.chance}); }
  return out;
}
function solverBoneCounts(des){
  const less=(des.counts||[]).filter(c=>c.times>1.0000001), typed=pctText(des.chance);
  // (crowded: a reveal has three offers, and more of the wanted mods of a side can come than three offers hold at these chances. craft-engine.js, revealChances.)
  const tight=(des.crowded||[]).map(x=>` A reveal offers three mods, so it can't offer all ${x.names.length} of your ${x.side}es that often. On an item that can still get every one of them, the plan counts on ${bonePct(x.chance)} for the most common one, and less for the others in step.`).join("");
  if(des.flat) return " No roll weights are known for this base, so the plan counts on that chance for every one of them alike."+tight;
  return tight+less.map(c=>` The plan counts on the bone offering “${c.name}” ${bonePct(c.chance)} of the time: you typed ${typed} for your most common ${des.sides?c.side:"mod"} (“${c.easiest}”), and “${c.name}” rolls ${boneTimes(c.times)} times less often.`).join("")
    +(less.length?" That a reveal follows the roll weights is the planner's assumption, not confirmed in game; it is the careful one.":"");
}
// What a plan says about the desecrated modifier of its craft: whether the bone is part of the plan (it is when the
// user gave a chance for the reveal), what one try costs and what clearing a miss costs, at the craft's prices.
// null when the craft wants no desecrated modifier that is still to be added or could have to be added again.
function solverDesecration(C){
  // (only: the one that desecration alone gives. any: the ordinary wanted modifiers that a bone may give here, with a typed chance: boneCandidates.)
  const only=craftDesWanted(C), toAdd=craftDesToAdd(C), every=only?[]:boneCandidates(C), get=every.filter(t=>!t.isKeeper), any=get.length?get:every, list=only?[only]:any, wanted=list[0];
  // (any: the ones still to get. One that is on the item from the start and stays is a candidate too, for it could come back from a bone if it were lost, but it is not what the bone is for:
  // it is not named, and the try that is priced is one on the side of a modifier still to get. Only where nothing is to get are the kept ones named.)
  if(!wanted || only && !(toAdd || C.desChance!=null)) return null;
  const cost=a=>Object.entries(a.ledger).reduce((sum,[k,q])=>sum+q*C.p(k),0), lord=only&&only.faction&&desOmenFor(C.base,only).omen?only.faction:null;
  // The steps the craft's league has and that have a price (a plan with a chance may leave unpriced ones out too).
  const league=C.league||"challenge", usable=craftMenu(C).filter(a=>Object.keys(a.ledger).every(k=>toolAvailable(k,league) && priceSource(keyName(k).name)!=="guess"));
  // The bones that can give it, as the search uses them; the cheapest is the try.
  const bones=usable.filter(a=>{ const b=CLIENT_FACTS.bones[a.bone]; return a.kind==="desecrate" && (a.lord||null)===lord && b && !(b.maxItemLevel!=null && C.itemLvl>b.maxItemLevel) && b.minModLevel<=C.itemLvl && !(C.desFor==="ancient" && !(b.minModLevel>0))
    && list.some(w=>{ const level=desWantedLevel(C,w); return a.side===w.type && b.minModLevel<=level && level<=C.itemLvl; }); }).sort((x,y)=>cost(x)-cost(y));
  const light=usable.find(a=>a.kind==="annul"&&a.side==="des"), echoes=usable.find(a=>a.kind==="reveal"&&a.echoes);
  const tryStep=bones[0]||null, perTry=tryStep?cost(tryStep):null, undo=light?cost(light):null;
  // (counts: what the plan counts on for each of them, where a bone may give several: the typed chance, or its share for one that rolls less often than the easiest on its side,
  // craft-engine.js boneShare. flat: the base has no real weights, so every one has the typed number. sides: they are on both sides, and each side has an easiest one.)
  const shares=any.map(w=>Object.assign({name:w.name,side:w.type},boneShare(C,w))), counts=C.desChance!=null && any.length?shares.map(x=>({name:x.name,side:x.side,chance:C.desChance*x.share,times:x.times,easiest:x.easiest})):null;
  const out={target:list.map(w=>w.name).join(" or "),side:wanted.type,chance:C.desChance,inPlan:C.desChance!=null,...(C.desFor?{chanceFor:C.desFor}:{}),...(any.length?{any:any.map(w=>w.name)}:{}),
    ...(counts?{counts,easiest:Object.fromEntries(shares.map(x=>[x.side,x.easiest])),suggest:solverBoneSuggest(C),...(shares.some(x=>x.flat)?{flat:true}:{}),...(new Set(any.map(w=>w.type)).size>1?{sides:true}:{}),...(revealCrowded(C).length?{crowded:revealCrowded(C)}:{})}:{}),
    perTry,tryWith:tryStep?solverStepText(tryStep):null,undo,undoWith:light?solverStepText(light):null,echoes:echoes?cost(echoes):null};
  const each=perTry==null?"No bone for this item has a price, so a try cannot be priced."
    :`Each try costs ${costDisp(perTry)} (${out.tryWith})`+(undo==null?"; clearing a reveal that does not offer it cannot be priced (Omen of Light or the Orb of Annulment has no price).":`; a reveal that does not offer it costs ${costDisp(undo)} more to clear (${out.undoWith}).`);
  out.note=out.inPlan
    ?any.length?`A bone is part of this plan, at the chance you typed${C.desFor?" for an Ancient bone":""}: ${pctText(C.desChance)} that one reveal offers ${any.length>1?"the mod you want that rolls most often":"the mod you want"}. That number is yours, not the game's.${solverBoneCounts(out)} ${each}`
    :`The desecrated modifier is part of this plan, at the chance you typed${C.desFor?" for an Ancient bone":""}: ${pctText(C.desChance)} that one reveal offers it. That number is yours, not the game's. ${each}`
    :`The desecrated modifier (${wanted.name}) is not part of the cost above: what the Well of Souls offers is not published, so the planner has no chance for it. The plan ends with a ${wanted.type} slot left open for it. ${each}`
      +(perTry!=null&&undo!=null?` If one try in N succeeds, that is about N × ${costDisp(perTry)} + (N − 1) × ${costDisp(undo)}.`:"")+" Type the chance you expect and the planner works the bone into the order of steps.";
  return out;
}
// What the plan's numbers rest on, as plain sentences: the engine's own caveats for the tools the plan uses, and
// the solver's.
// Said by a plan that uses a Bloodvial (craft-engine.js, Bloodvials): what the vial does, what the odds rest on, and why the marks go on together.
function bloodNote(M,tools){
  const q=M.C.bloodChance, said=M.blood.vials.filter(v=>tools.includes(v.tool)).map(v=>{ const n=v.pool.length, hits=v.pool.filter(m=>m.hit).length, yours=hits>1?`one of the ${hits} you asked for`:"the one you asked for";
    return `${v.tool} puts a Bloodmark in place of a suffix, and the Reforge turns it into one of the vial's ${n} Bloodforged mods for this item, fractured. `
      +(q!=null?`The plan uses the chance you typed: ${pctText(q)} that it is ${yours}.`:`Nobody has published the real odds. The planner takes the ${n} as equally likely: ${hits} in ${n} that it is ${yours}. Type your own chance to change that.`); });
  return `Bloodvial: ${said.join(" ")} Any other result stays on the item for good. An item takes one Bloodmark, and no mark at all once it has a fractured mod, so the Bloodmark and any Forgemarks go on first and are reforged together. `
    +"The game's glossary allows that, and a real ring with a Bloodforged mod and a second fractured mod fits it. Not confirmed in game: the order in which one Reforge turns the marks. The plan takes the Bloodmark last.";
}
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
// The modifiers of the starting item that the planner does not know (unknownMod), and what a plan from such an item says.
const solverStrangers=C=>C.start.mods.filter(m=>m.unknown && String(m.id).indexOf(UNKNOWN_MOD)===0);
function unknownNote(list){
  const one=list.length===1, can=list.filter(m=>!m.fractured), named=list.map(m=>`“${String(m.name).replace(/(\d)\([^)]*\)/g,"$1")}”`).join(" and ");
  return `Unknown mod: your item has ${one?"a mod":list.length+" mods"} that the planner does not know: ${named}. ${one?"It keeps its place":"Each keeps its place"} on the item${list.some(m=>m.fractured)?(can.length?"; a fractured one never leaves":", and being fractured never leaves"):""}. `
    +`The plan takes ${one?"it":"them"} to be in no other mod's way and leaves ${one?"it":"them"} out of the odds, which can only make a mod you want a little likelier than said. `
    +`But if ${one?"it is":"one of them is"} of the same kind as a mod you want, the game never adds that mod while ${one?"it":"that one"} is on the item: if a mod you want does not come after many more tries than the plan counts, that is the likely reason, and no more tries will help.`
    +(can.length?` Omen of Whittling is not used while ${can.length===1?"the one":"one"} that can go is on the item: the omen takes the mod with the lowest level, and that level is not known.`:"");
}
// (A fractured one that is crafted as well holds the place of the item's crafted modifier for good: said with the note.)
function unknownNoteOf(list){
  const held=list.filter(m=>m.fractured && m.crafted), note=unknownNote(list); if(!held.length) return note;
  return note.replace(/(being fractured never leaves|a fractured one never leaves)\./,`$1. ${list.length===1?"It is":held.length===1?"The fractured one is":"The fractured ones are"} crafted as well, so ${held.length===1?"it holds":"they hold"} the place of the item's crafted mod: no essence adds another.`);
}
// Said by a plan that uses a Flux, and by one that could cost less if the game does what is open of them (solverFluxFamilies, open).
const FLUX_NOTE="Fluxes: which resistance a Flux makes of which is taken from a table in the game's files (fire, cold and lightning keep their tier; chaos has its own). Nobody has confirmed that the Fluxes go by that table. Which one it takes is assumed to be equally likely among those it can change, and the number is rolled again within the tier. A fractured mod is never changed (the game's own text).";
const FLUX_OPEN={crafted:"whether a resistance from an essence is still a crafted mod after a Flux has changed it",level:"whether a Flux can make a resistance of a higher level than the item",type:"what a Flux does when the item already has the kind of resistance it makes",beside:"whether a Flux can take a desecrated mod with a resistance"};
const fluxOpenNote=open=>`Not known of the Fluxes: ${open.map(x=>FLUX_OPEN[x]).join("; ")}. The plan doesn't count on it.`;
// Said by a plan that uses catalysts. (a: its step.)
function qualityNote(C,a){
  const count=a.ledger["cat:"+a.tool];
  return `Quality: ${a.tool}s add quality to a ring or amulet that makes its ${a.tag} modifiers larger (the game's own text and table; ${a.to}% at most on this item). `
    +`Each 1% of quality makes those values 1% larger, rounded down (the item's own text says how much, and the game shows the larger numbers). `
    +`Not confirmed in game, and how the plan takes it: one catalyst adds 1% (guides say 1 to 2%, more on a low item level), so ${count} are counted and you may need fewer. The plan uses them last: whether another step leaves quality on the item is not documented. `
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
// Said by a plan for a base that holds another number of modifiers than its class (craft-engine.js, baseType): what it holds, and why.
function baseKindNote(C){
  const k=C.kind, lim=limitsWith(C.base,false,false,k), rare=craftLimits(lim,"rare"), magic=craftLimits(lim,"magic"), n=(x,w)=>x?`${x} ${w}${x===1?"":"es"}`:`no ${w}`;
  const own=[["prefix","Prefix"],["suffix","Suffix"]].filter(([s])=>k[s]).map(([s,w])=>`“${k[s]>0?"+":""}${k[s]} ${w} Modifier${Math.abs(k[s])===1?"":"s"} allowed”`);
  return `${k.name}: this base holds ${n(rare.prefix,"prefix")} and ${n(rare.suffix,"suffix")} when Rare, and ${n(magic.prefix,"prefix")} and ${n(magic.suffix,"suffix")} when Magic. Its own ${own.join(" and ")} ${own.length>1?"are":"is"} applied to what an item of that rarity holds, as the game's glossary says.`
    +(magic.prefix+magic.suffix===0?" A Magic one holds no modifier at all, so the plan uses no Orb of Transmutation on it.":"");
}
// G: the largest search that was made for the plan, which says what was left out (R's own, where there is no other).
function solverCaveats(C,R,G=R){ return solverRun(solverCaveatsWork(C,R,G)); }
function* solverCaveatsWork(C,R,G=R){
  const menu=solverPlanMenu(R), kinds=new Set(menu.map(a=>a.kind)), out=[];
  if(C.kind && (C.kind.prefix||C.kind.suffix)) out.push(baseKindNote(C));
  if(rareOnlyBase(C.baseType)) out.push(`${rareOnlyNote(C.baseType)}, so this plan never starts over on a white one${C.startPrice!=null?". Where it gives an item up, it buys another Rare one":""}.`);
  { const more=kindQualityNote(C); if(more) out.push(more); }      // (a Breach Ring: craft-engine.js)
  if(!weightsKnown(C.base)) out.push(`No weights are known for ${C.base.name}: every tier of every modifier is treated as equally likely, so the odds and costs of this plan are not real. Use the steps, not the numbers.`);
  else out.push("The odds use community weights for each modifier tier (Craft of Exile's); the game does not publish weights.");
  if(kinds.has("fracture")) out.push("Which modifier a Fracturing Orb locks is assumed to be equally likely among the fracturable ones.",FRACTURE_CRAFTED_NOTE);
  if(kinds.has("chaos")||kinds.has("annul")) out.push("Which modifier a Chaos Orb or an Orb of Annulment removes is assumed to be equally likely among those it can remove.");
  if(menu.some(solverWhittles)){
    const rests=k=>solverHoldsWork(R,(s,a)=>!!a && solverWhittles(a) && solverWhittleRests(R.M,s)[k]), open=[(yield* rests("crafted"))?"that a crafted modifier counts with its own modifier level (one player's report fits)":null,(yield* rests("desecrated"))?"that a desecrated modifier counts with its own modifier level (the omen marks those too, by the patch notes 0.3.1)":null,(yield* rests("locked"))?"that the omen passes over a fractured modifier":null].filter(Boolean);
    out.push(WHITTLE_NOTE+(open.length?` Not confirmed in game: ${open.join(", and ")}.`:""));
  }
  if(kinds.has("alch")) out.push("The four modifiers of an Orb of Alchemy are assumed to be drawn one after another from the ordinary pool.");
  if(menu.some(a=>a.kind==="essence_replace" && !a.emotion)) out.push(ESSENCE_REMOVAL_NOTE);
  if(menu.some(a=>a.emotion)) out.push(EMOTION_NOTE);
  const above=menu.filter(a=>essenceAboveLevel(C,a)); if(above.length) out.push(essenceLevelNote(C,above));
  const lifts=menu.filter(a=>a.kind==="mark" && a.grade==="upgrading"), vials=[...new Set(menu.filter(a=>a.kind==="mark" && a.grade===BLOOD).map(a=>a.tool))],
    // (A limit is in force only where the search with every mark had no room, or the caller asked for one: SOLVER_FEWER_MARKS, opts.maxMarks.)
    perItem=" The game sets no limit on Forgemarks"+(G.marksPerItem>0 && G.marksPerItem<solverSlots(C)?`. This search placed ${G.marksPerItem===1?"one Forgemark":(["","one","two","three","four","five"][G.marksPerItem]||G.marksPerItem)+" Forgemarks"} per item at most${vials.length?" (the Bloodmark is not counted)":""}. A plan with more of them on one item can be cheaper, so this one is not called the cheapest.`
      :", and neither does the planner: a plan puts as many on one item as is cheapest.");
  // (Which of several like modifiers a mark goes on matters to a plan that follows their levels, see solverMarkTarget.)
  if(vials.length) out.push(bloodNote(R.M,vials));
  if(menu.some(a=>a.kind==="mark" && a.grade!=="upgrading" && a.grade!==BLOOD)) out.push(FORGEMARK_NOTE+perItem+(R.M.lines?" Where a mark can go on one of several modifiers alike to the plan, it goes on the one with the highest modifier level.":""));
  if(lifts.length) out.push(upgradeNote(R.M,lifts)+(lifts.length===menu.filter(a=>a.kind==="mark").length?perItem:""));
  if(G.abyss===false) out.push("Essence of the Abyss was not considered for this craft: with it it has more items to work out than the search allows. The plan is the best one without it.");
  if(G.marksPerItem===0) out.push("Forgemarks were not considered for this craft: with them it has more items to work out than the search allows. The plan is the best one without them.");
  if(kinds.has("desecrate")){
    // (Named: the ones still to get, as in solverDesecration. One that is on the item from the start and stays is not what the bone is for.)
    const D=R.M.des, ord=D?D.cands.filter(c=>!R.M.T[c.i].des):[], toGet=ord.filter(c=>!R.M.T[c.i].flat.isKeeper), any=(toGet.length?toGet:ord).map(c=>R.M.T[c.i].name), kept=(C.targets||[]).some(t=>t.bone && !t.isKeeper), desOf=any.length?solverDesecration(C):null;
    out.push(`What the Well of Souls offers is not published. The plan uses the chance you typed${C.desFor?" for an Ancient bone":""}: ${pctText(C.desChance)} that one reveal offers ${R.M.des&&(R.M.des.cands||[]).some(c=>!R.M.T[c.i].des)?(any.length>1?"the mod you want that rolls most often on its side":"the mod you want"):"the desecrated modifier you asked for"}`
      +(R.M.des&&R.M.des.lord?", with the lich omen the plan uses":"")+". Every cost that follows a bone rests on that number.");
    const onMark=menu.filter(a=>a.kind==="desecrate" && a.side==="mark");
    if(menu.some(a=>a.kind==="desecrate" && a.side!=="mark")) out.push((onMark.length?"On an item without the Mark of the Abyssal Lord the plan":"The plan")+" names the side with a Necromancy omen every time and only desecrates with a slot open on that side: what a bone does without the omen, or on a full side, is not documented.");
    if(onMark.length || menu.some(a=>a.abyss)) out.push(abyssNote(onMark.some(a=>a.lord)));
    out.push("A revealed modifier that was not asked for is taken not to be in any other modifier's way.");
    // (An ordinary modifier that is asked for through a bone: craft-engine.js, flattenBone.)
    // (A bone for any wanted modifier: craft-engine.js, boneCandidates.)
    if(any.length) out.push(`A bone for any wanted mod: a reveal can give ${any.map(n=>`“${n}”`).join(" or ")} here, as a desecrated mod. Reveals have offered ordinary mods like ${any.length>1?"these":"this one"} on real items; how often is not published, so the chance is yours${any.length>1?": the number you typed is for the one of them that rolls most often on its side":""}.${desOf?solverBoneCounts(desOf):""} `
      +(any.length>1?"The plan counts on one mod per reveal, the one that the step names. If the reveal offers another mod you want, take it and paste your item: the plan goes on from there. ":"")+(kept?"You kept the bone for "+(any.length>1?"these":"this one")+". ":"")+"A mod counts however it comes: from the bone, from an orb or from an essence.");
    // (Only the ones still to get are named: one that is on the item and stays is not.)
    const out_=boneLeftOut(C).filter(x=>!(C.targets||[]).some(t=>t.isKeeper && t.name===x.name)); if(out_.length) out.push(`Not taken from a bone in this plan: ${out_.map(x=>`“${x.name}” (${x.why==="value"?"asked for by value: which tier a reveal gives is not known":"you kept the bone for another mod"})`).join("; ")}. A craft that takes ${out_.length>1?"one of them":"it"} from a bone could cost less, so this plan is not called the cheapest.`);
    if(menu.some(a=>a.kind==="reveal"&&a.echoes)) out.push("With Omen of Abyssal Echoes a second set of three is taken to be as likely to hold the modifier as the first, and the omen is counted as used up at every reveal.");
    if(menu.some(a=>a.kind==="desecrate"&&a.grade==="Ancient")) out.push(C.desFor==="ancient"?"The chance you typed is for an Ancient bone, which only offers modifiers of level 40 and above. Nothing was typed for another bone, so the plan uses none.":"An Ancient bone only offers modifiers of level 40 and above; the chance the plan counts on for a mod is the same for it as for any other bone. That is the careful side: you typed it for a bone without a minimum modifier level.");
    // (A lich omen on a belt: the maintainer's word; the game's glossary names amulets and rings as Jewellery.)
    const belt=menu.some(a=>a.kind==="desecrate"&&a.lord)?desOmenFor(C.base,craftDesWanted(C)).omenNote:null;
    if(belt) out.push(belt);
  }
  if(yield* solverHoldsWork(R,(s,a)=>s!==SOLVER_DEAD && !!a && solverWaits(s,a))) out.push("On some items the plan uses an orb or an essence before it reveals the desecrated modifier, or takes one away without revealing it. The game's texts neither allow nor forbid that; a player reports that an essence works there and can take the unrevealed modifier away, as the plan has it.");
  if(menu.some(a=>a.two)) out.push(GREATER_EXALTATION_NOTE);
  if(menu.some(a=>a.minLvl>0)) out.push("A modifier with no tier at or above a Greater or Perfect orb's minimum level is assumed to roll at its highest tier.");
  const catalysts=menu.find(a=>a.kind==="quality"); if(catalysts) out.push(qualityNote(C,catalysts));
  if(kinds.has("flux")) out.push(FLUX_NOTE);
  if(G.fluxed==="few") out.push("Not every use of the Fluxes was considered for this craft: with all of them it has more items to work out than the search allows. The plan has those that make a resistance you want, and no essence for another one that a Flux could then change.");
  if(G.fluxed===false) out.push("Fluxes were not considered for this craft: with them it has more items to work out than the search allows. The plan is the best one without them.");
  const strangers=solverStrangers(C); if(strangers.length) out.push(unknownNoteOf(strangers));
  if(R.M.T.some(t=>t.w101) && menu.some(a=>SOLVER_ROLLS.includes(a.kind))) out.push(patchWeightNote(R.M));
  const sockets=menu.filter(a=>a.kind==="socket"), free=C.runeSteps?C.runesFixed||[]:[C.extraSuffix?"serles":null,C.extraCrafted?"astrids":null].filter(Boolean);
  if(sockets.length) out.push(runeNote(C,sockets.map(a=>a.rune)));
  // (A rune the craft asks for that is no step of the plan: it has no price, or runes were not to be steps.)
  if(free.length) out.push(`The plan takes ${free.map(r=>AUGMENT_RUNES[r]).join(" and ")} to be in every item from the start, a fresh base too, and leaves the cost out.`);
  for(const r of C.runesLeft||[]) out.push(`${AUGMENT_RUNES[r]} is left out of the plan: this item has a socket for one rune only${priceSource(AUGMENT_RUNES[r])==="guess"?", and it has no price":""}.`);
  // (Both in one item, whether the plan sockets them, the item had them, or the craft takes one to be there.)
  const fixed=solverRuneBits(free); if(fixed===3 || (yield* solverHoldsWork(R,s=>s!==SOLVER_DEAD && (s.rn|fixed)===3))) out.push("Serle's Triumph and Astrid's Creativity in the same item: not confirmed.");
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
  const policy=solverPolicy(C,R), rng=mulberry(seed==null?12345:seed), costs=[], reasons={}, counts={}; let trials=0, cut=0, ruined=0;
  const clock=opts.now||Date.now, deadline=opts.maxMs>0?clock()+opts.maxMs:null, trialOpts=deadline?Object.assign({},opts,{deadline}):opts;
  // (Ended by whoever drives it: then it is about the tries that there were.)
  try{ yield* solverApartWork((function*(){
    let steps=0; for(let i=0;i<n;i++){
      if(deadline && clock()>=deadline) break; if(opts.most>0 && steps>=opts.most){ n=i; break; }
      const run=simTrialSteps(C,policy,rng,trialOpts); let t; for(let k=1;;k++){ const step=run.next(); if(step.done){ t=step.value; break; } if((k&63)===0) yield {what:"check"}; } trials++; steps+=t.operations;
      reasons[t.reason]=(reasons[t.reason]||0)+1;
      if(t.status==="completed" || t.status==="ruined"){ costs.push(t.cost); for(const k in t.counts) counts[k]=(counts[k]||0)+t.counts[k]; if(t.status==="ruined") ruined++; }      // (ruined: a riskier plan's try that ended with the item given up; it has cost what it cost)
      else if(t.status==="censored") cut++;
      yield {what:"check"};
    }
  })()); }catch(e){ if(e!==SOLVER_STOP) throw e; n=trials; }
  const m=costs.length, mean=m?costs.reduce((a,b)=>a+b,0)/m:Infinity;
  const variance=m>1?costs.reduce((a,b)=>a+(b-mean)*(b-mean),0)/(m-1):0;
  for(const k in counts) counts[k]/=m||1;
  return {asked:n,trials,completed:m,cut,allFinished:m===n,mean,standardError:m?Math.sqrt(variance/m):Infinity,reasons,counts,...(R.lost?{ruined}:{})};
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
  const toGo=st=>{ const s=solverPosition(M,st); if(s!==SOLVER_DEAD && solverDone(M,s)) return 0; const i=S.index.of(s); return i==null?NaN:S.V[i]; };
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
        const a=solverNextAction(C,policy,st); if(a.kind==="terminal"){ if(a.status==="completed" || a.status==="ruined") break; return null; }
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
//   search-limited    more positions than the caller allows, or no time or no memory to list them (detail: "positions", "time" or "memory"); nothing is claimed
//   no-certain-plan   the search found no plan that is sure to finish: each of those it knows can end on an item that cannot be finished. One that it does not know may exist
//                     (Omen of Whittling on a wanted modifier, to roll it again, is no step of it). (And no price was given to start again with:
//                     detail needs_a_start_price for a craft from an item, needs_a_base_price for one from a fresh base)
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
const SOLVER_BUDGET=6e10, SOLVER_AT_ONCE=2500, SOLVER_COSTS={flux:0.4,few:0.02,runes:0.1,every:0.06,second:0.11,first:0.17,abyss:0.4,essence:0.05,either:0.03}, SOLVER_OMEN=0.6;
const SOLVER_LISTING=0.45, SOLVER_FITS=0.9, SOLVER_LAST=0.3, SOLVER_GRACE=0.3, SOLVER_MORE=[1.3,2000];
// What keeps a craft from ending with the modifiers fractured that have to be (mustFracture): null, or {detail, names?, leftOut?}. Only what is certain without a search:
//   A desecrated modifier is never fractured, and one that the bone is kept for comes as a desecrated one.
//   One Fracturing Orb locks one modifier, on a Rare item with at least four that can be, and an item with a fractured modifier takes neither orb nor mark. So the orb gives one. Several come from
//   one Reforge alone, a Bloodforged modifier among them. A Reforge gives only what rolls: a modifier that has to be crafted, or that only an essence gives, is not among them.
// marks: the craft has no other way than a Reforge of Forgemarks.
function solverFractureRefusal(C,opts){
  const all=(C.targets||[]).concat((C.desTargets||[]).filter(t=>!(C.targets||[]).includes(t))).filter(t=>t.mustFracture), names=l=>l.map(t=>t.name); if(!all.length) return null;
  const des=all.filter(t=>t.des); if(des.length) return {detail:"fracture_of_a_desecrated_modifier",names:names(des)};
  const boned=all.filter(t=>t.bone && !t.isKeeper); if(boned.length) return {detail:"fracture_of_a_modifier_from_a_bone",names:names(boned)};
  // (An essence that gives its modifier fractured does so on any item: Essence of the Breach.)
  const self=t=>essenceRecipes(C,t,"u").concat(essenceRecipes(C,t,"r")).some(r=>r.output.fractured), has=t=>C.start.mods.some(m=>m.fractured && simSatisfies(m,t)), open=all.filter(t=>!self(t) && !has(t)); if(!open.length) return null;
  // (On an item with a fractured modifier it takes a fresh base, and no fresh base has the fractured modifier that this item has and that must stay. tried: a fresh base is of no use,
  // whether it has a price or not: the answer then does not ask for that price.)
  const stays=C.targets.some(t=>t.fractured && (t.must!=null?t.must:t.isKeeper));
  // (noFresh: the base only comes as Rare, so there is no fresh one whatever it costs: the answer does not ask for its price.)
  if(C.start.mods.some(m=>m.fractured) && (!startsOver(C) || stays)) return {detail:"fracture_on_a_fractured_item",names:names(open),tried:stays,...(rareOnlyBase(C.baseType)?{noFresh:true}:{})};
  const league=C.league||"challenge", here=a=>Object.keys(a.ledger).every(k=>toolAvailable(k,league)), priced=a=>opts&&opts.guessed || Object.keys(a.ledger).every(k=>priceSource(keyName(k).name)!=="guess"), menu=solverApart(()=>craftMenu(C)).filter(here);
  const forge=menu.filter(a=>{ const g=MARK_GRADES[a.grade]; return a.kind==="mark" && a.grade!==BLOOD && !(g.maxItemLvl!=null && a.tool!==MARK_TOOLS.jewel.plain && C.itemLvl>g.maxItemLvl) && C.itemLvl>=g.minLvl; });
  const by=(t,a)=>!t.crafted && !t.source && (a.grade==="upgrading"?targetUpgradable(C,t) || targetLockable(C,t):targetRollable(C,t));
  const blood=craftBloodWanted(C), bled=!!blood && (blood.must===true || craftGoal(C).atLeast>=craftGoal(C).wanted), needed=all.filter(t=>!self(t)), several=needed.length+(bled?1:0)>1;
  const room=Math.max(...(C.runeSteps?runeSets(C).map(set=>runeLimits(C,set)):[C.cap]).map(cap=>craftLimits(cap,"rare").total)), orb=several || room<4?[]:menu.filter(a=>a.kind==="fracture");
  const stuck=needed.filter(t=>!orb.length && !forge.some(a=>by(t,a))); if(stuck.length) return {detail:several?"several_fractured_and_no_forgemark_for_one":"no_way_to_fracture",names:names(stuck),...(bled?{blood:true}:{})};
  const short=needed.filter(t=>!orb.some(priced) && !forge.some(a=>priced(a) && by(t,a))); if(short.length) return {detail:"needs_a_forgemark_without_a_price",names:names(short),leftOut:[...new Set(orb.concat(forge.filter(a=>short.some(t=>by(t,a)))).flatMap(a=>Object.keys(a.ledger)).map(k=>keyName(k).name).filter(n=>priceSource(n)==="guess"))].sort()};
  return null;
}
// How many Forgemarks one Reforge has to turn at least in this craft, because it needs more than one fractured modifier (0: one will do, or the orb). A search with fewer per item says nothing of it.
function solverMarksNeeded(C){
  const n=(C.targets||[]).filter(t=>t.mustFracture && !essenceRecipes(C,t,"u").concat(essenceRecipes(C,t,"r")).some(r=>r.output.fractured)).length, blood=craftBloodWanted(C), g=craftGoal(C);
  return n>1 || n>0 && !!blood && (blood.must===true || g.atLeast>=g.wanted)?n:0;
}
// The craft as its goal is checked. A wanted modifier that is asked for by value counts at the worst tier that has the value with the
// quality of the craft's catalysts, where those are a step of the search (they have a price); else at the tier that has it by itself.
// (So a value whose own tier is above the item's level is no impossible goal when a tier within it does with the quality.)
function solverGoalContext(C,opts){
  const q=qualityInReach(C,opts.guessed); if(!q) return C;
  const targets=C.targets.map(t=>{ const x=t.des?null:q.tiers.get(t.id+"|"+t.type); if(!x || !(x.loose>x.strict)) return t;
    return Object.assign({},t,flatten(C.base.mods.find(m=>!m.des && m.id===t.id && m.type===t.type),x.loose),{name:t.name}); });
  return Object.assign({},C,{targets});
}
// The rule functions let a mark take the place of any ordinary modifier, a wanted one too. The search puts one only on modifiers that nobody asked for, and an
// Upgrading Forgemark only where it is sure to give a wanted tier. On small rings of which every item was listed the missing steps made crafts cheaper: a Forgemark
// on the wanted modifier brings it back, fractured, where nothing else can come, and an Upgrading one keeps a tier that was good enough. So where marks can be
// used at all no plan is called the cheapest, and there is no lower limit. Which marks: "Forgemark" where a currency for one has a price and fits the item, "Bloodmark"
// where the craft is after a Bloodforged modifier and a vial for it has a price; an empty list: none.
// (SOLVER_PROVEN: a plan is the cheapest where it costs no more than the lower limit and this part of it, which is what the arithmetic can leave.)
const SOLVER_PROVEN=1e-6;
function solverMarksUntried(C,opts){
  const usable=a=>{ const g=MARK_GRADES[a.grade]; return a.kind==="mark" && !(g.maxItemLvl!=null && a.tool!==MARK_TOOLS.jewel.plain && C.itemLvl>g.maxItemLvl) && C.itemLvl>=g.minLvl && Object.keys(a.ledger).every(k=>toolAvailable(k,C.league||"challenge") && (opts&&opts.guessed || priceSource(keyName(k).name)!=="guess")); };
  const blood=craftBloodWanted(C), marks=solverApart(()=>craftMenu(C).filter(usable)); return [marks.some(a=>a.grade!==BLOOD)?"Forgemark":"",blood && marks.some(a=>a.grade===BLOOD && blood.blood.includes(a.tool))?"Bloodmark":""].filter(Boolean);
}
// What is open of the Fluxes in this craft (FLUX_OPEN), where one has a price. (A craft that wants a two-element resistance from a bone and no ordinary one: whether a Flux turns the other
// ones into it is open, and it is no step.)
function solverFluxOpen(C,G,opts){
  if(G.M.flux) return G.M.flux.open; if(G.fluxed===false) return []; const both=Object.values(CLIENT_FACTS.conversions.hybrid), usable=craftMenu(C).some(a=>a.kind==="flux" && Object.keys(a.ledger).every(k=>opts.guessed || priceSource(keyName(k).name)!=="guess"));
  return usable && (C.targets||[]).concat(C.des||[]).some(t=>{ const m=t.state||t; return !!m.des && (m.groups||[]).some(g=>both.includes(g)); })?["beside"]:[];
}
// Omen of Catalysing Exaltation: "your next Exalted Orb will consume all Catalyst Quality to increase the chance of the corresponding type of Modifier". No text and no table of the game says by how
// much, so it is no step. It could serve a ring or an amulet that wants a modifier of a catalyst's kind which rolls.
const CATALYSING_NOTE="Omen of Catalysing Exaltation isn't counted: it makes a mod of the kind of the ring's or amulet's quality more likely, but the game doesn't say by how much. It could make this craft cheaper.";
const solverCatalysing=C=>takesCatalysts(C.base) && priceSource("Omen of Catalysing Exaltation")!=="guess" && (C.targets||[]).some(t=>!t.des && !t.blood && targetRollable(C,t) && ((C.base.mods.find(m=>!m.des && m.id===t.id && m.type===t.type)||{}).tags||[]).some(x=>CATALYSTS[x]));
// Said by a plan that leaves a wanted modifier out because it needs another kind of catalyst (solverValues). quality: the plan's own, where it has one.
function valueOutNote(out,quality){
  return `Left out: ${out.map(x=>`“${x.name}”`).join(" and ")}. ${out.length>1?"They need":"It needs"} ${[...new Set(out.map(x=>x.tool+"s"))].join(" or ")} to be that large, and an item takes one kind of catalyst${quality?`: this plan's is ${quality.tool}`:""}. The plan goes for your other picks, which are enough for what you asked. A craft that goes for ${out.length>1?"one of these":"this one"} instead could cost less.`;
}
function solvePlan(C,opts){ return solverRun(solvePlanWork(C,opts)); }
// A search with a bone can use up its amount of work on a craft that it would finish without one, and then its plan in hand can cost more than the one without a bone (seen at a reveal chance of
// 1%). A plan without a bone is one of this craft too. So the craft is searched without it as well, with an amount of work of its own, and the cheaper plan is the answer. boneDropped: it is that
// one. Nothing is known then of what a bone could save, so such a plan is never the cheapest and has no lower limit.
function* solvePlanWork(C,opts){
  opts=opts||{}; const plan=yield* solverApartWork(solverPlanWork(C,opts)), none=!plan.ok && plan.reason==="search-limited" && plan.detail==="time" && !(opts.maxMs>0);
  if(!(plan.ok?plan.spent && !plan.stopped:none) || C.desChance==null || craftDesWanted(C) || !boneCandidates(C).length) return plan;
  // (The plan in hand keeps only its own steps meanwhile: two whole searches would take twice the memory.)
  if(plan.ok){ delete plan.proof; delete plan.gamble; plan.solution=solverSlim(plan.solution); }
  let bare; try{ bare=yield* solverApartWork(solverPlanWork(Object.assign({},C,{desChance:null,desFor:null}),Object.assign({},opts,{boneDropped:true}))); }catch(e){ if(e!==SOLVER_STOP) throw e; return plan.ok?Object.assign(plan,{stopped:true}):plan; }
  if(bare.ok && !(plan.ok && plan.expected<=(bare.simple?bare.simple.cheapest.expected:bare.expected))) return bare;      // (a simple plan costs a little more than the cheapest one: that is no reason against it)
  // (Stop while the craft is searched without a bone: that search keeps its end to itself. Where its plan is not the answer, the answer says for it that the search was stopped: the plan
  // with a bone that was in hand, or that there is none. Without this the page said that the work was used up, of a search that somebody had stopped.)
  const ended=bare.ok?bare.stopped:bare.reason==="stopped";
  return !ended?plan:plan.ok?Object.assign(plan,{stopped:true}):bare;
}
// What the search says of a craft before it begins: {C: the craft as it is searched (solverContext), setting: its goal and the sentences that state it, no: its answer where there is
// nothing to search, or null}. (solverLevelNeeds asks the same of the craft at other item levels: so what the page says of an item's level is what the search goes by.)
function solverRefused(asked,opts){
  const C=solverContext(asked,opts);
  const startError=simStateError(craftStart(C),itemCap(C,craftStart(C)));
  // The goal the plan is made for, and the sentences that state it: for this plan, and for the tested strategies
  // shown with it (which always aim for every wanted modifier and remove everything else).
  const setting={goal:craftGoal(C),goalNote:craftGoalNote(C,"solver"),goalNotes:[craftGoalNote(C,"solver"),craftGoalNote(C,"staged")]}, no=answer=>({C,setting,no:Object.assign(answer,setting)});
  if(C.atLeast!=null && C.atLeast>setting.goal.wanted) return no({ok:false,reason:"impossible-goal",detail:"at_least_more_than_wanted"});
  if(startError) return no({ok:false,reason:"invalid-item",detail:startError});
  // A base that only comes as Rare (craft-engine.js, rareOnlyBase): nobody holds a Normal or a Magic one, so no plan begins with one.
  if(rareOnlyBase(C.baseType) && C.start.rarity!=="rare") return no({ok:false,reason:"invalid-item",detail:"base_only_comes_as_rare"});
  const goal=craftGoalError(solverGoalContext(C,opts));
  if(goal){
    // Would the catalysts make it a goal, which have no price? (A value whose own tier is above the item's level.) Then the answer names them.
    const catalysts=craftMenu(C).find(a=>a.kind==="quality");
    if(catalysts && !craftGoalError(solverGoalContext(C,{guessed:true}))) return no({ok:false,reason:"impossible-goal",detail:"needs_quality_without_a_price",leftOut:Object.keys(catalysts.ledger).map(k=>keyName(k).name)});
    // Would a rune make it a goal, one that has no price? Then the answer names what is missing.
    const could=(C.runeSteps||[]).length?null:runeContext(asked,()=>true), gone=could && (could.runeSteps||[]).length && !craftGoalError(could)
      ?[...could.runeSteps.map(r=>"rune:"+AUGMENT_RUNES[r]),"orb:artificer"].map(k=>keyName(k).name).filter(n=>priceSource(n)==="guess"):[];
    return no(Object.assign({ok:false,reason:"impossible-goal",detail:gone.length?"needs_a_rune_without_a_price":goal},gone.length?{leftOut:gone}:{}));
  }
  // A wanted modifier that is asked for by value which no tier of it has: with the quality that the item's catalysts bring it may, and
  // then the catalysts need a price.
  const wish=craftQuality(C), short=wish?[...wish.tiers.values()].filter(q=>q.strict<0):[];
  if(short.length){
    const step=craftMenu(C).find(a=>a.kind==="quality"), keys=step?Object.keys(step.ledger):[], priced=keys.every(k=>opts.guessed || priceSource(keyName(k).name)!=="guess"), here=keys.every(k=>toolAvailable(k,C.league||"challenge"));
    if(!step || short.some(q=>q.loose<0) || !here) return no({ok:false,reason:"impossible-goal",detail:"value_out_of_reach"});
    if(!priced) return no({ok:false,reason:"impossible-goal",detail:"needs_quality_without_a_price",leftOut:keys.map(k=>keyName(k).name)});
  }
  // A wanted Bloodforged modifier comes from its vial alone. Nobody publishes a price for the vials, so the player types one: without a
  // price for any vial that brings it, the answer names them. On an item below level 65 no vial is used, and none on an item that
  // starts with a fractured modifier.
  const bled=craftBloodWanted(C);
  if(bled && C.targets.some(t=>t.blood && t.isKeeper)) return no({ok:false,reason:"impossible-goal",detail:"one_bloodforged_modifier_per_item"});
  // (Only where the craft cannot do without it: with "at least N of the wanted modifiers" it may.)
  if(bled && (bled.must===true || setting.goal.atLeast>=setting.goal.wanted)){
    if(C.itemLvl<MARK_GRADES.blood.minLvl) return no({ok:false,reason:"impossible-goal",detail:"bloodvial_needs_item_level"});
    if(C.start.mods.some(m=>m.fractured) && !startsOver(C)) return no(Object.assign({ok:false,reason:"impossible-goal",detail:"bloodvial_not_on_a_fractured_item"},rareOnlyBase(C.baseType)?{noFresh:true}:{}));
    const here=bled.blood.filter(v=>toolAvailable("mark:"+v,C.league||"challenge"));
    if(!here.some(v=>opts.guessed || priceSource(v)!=="guess")) return no({ok:false,reason:"impossible-goal",detail:"needs_a_bloodvial_without_a_price",leftOut:here});
  }
  // A wanted modifier that has to be fractured (mustFracture), where that cannot be done, or has no price.
  const unlocked=solverFractureRefusal(C,opts); if(unlocked){ const {detail,names,...more}=unlocked; return no(Object.assign({ok:false,reason:"impossible-goal",detail,fracture:Object.assign({names},more),...(more.leftOut?{leftOut:more.leftOut}:{})})); }
  // A desecrated modifier above the item's level cannot be revealed on it.
  // (Without a chance for the reveal as well: the plan would stop before a bone that can never give the modifier on this item. Before, such a craft got its plan.)
  const hoped=craftDesToAdd(C);
  if(hoped && hoped.must!==false && desWantedLevel(C,hoped)>C.itemLvl) return no({ok:false,reason:"impossible-goal",detail:"desecrated_target_above_item_level"});
  return {C,setting,no:null};
}
// From which item level on the search takes this craft, by its own checks before it begins (solverRefused, for the craft at every level at which something starts or stops: craftLevelSteps):
// {level, below: [[from, to], ...] the levels under it that it takes as well (an Upgrading Forgemark lifts a tier on an item of level 35 at most)}. null where it takes every level, or none.
// So "this item's level is too low" is said of an item exactly where a search for it would say that the craft can't be done.
function solverLevelNeeds(C,opts){
  const steps=craftLevelSteps(C.base), takes=steps.map(L=>!solverApart(()=>solverRefused(craftAtLevel(C,L),opts||{})).no); if(!takes[takes.length-1] || takes.every(x=>x)) return null;
  let k=steps.length-1; while(k>0 && takes[k-1]) k--; const below=[];
  for(let i=0;i<k;i++) if(takes[i]){ let j=i; while(j+1<k && takes[j+1]) j++; below.push([steps[i],steps[j+1]-1]); i=j; }
  return {level:steps[k],below};
}
function* solverPlanWork(asked,opts){
  let {C,setting,no:refused}=solverRefused(asked,opts); if(refused) return refused;
  const room=opts.room||new SolverRoom(opts.maxBytes); opts=Object.assign({},opts,{room});
  const clock=opts.now||Date.now, began=clock(), timed=opts.maxMs>0, left=()=>timed?{maxMs:Math.max(1,opts.maxMs-(clock()-began))}:{};
  // What the search can do without: runes that the goal can do without, one Forgemark per item or both, Essence of the Abyss. Each of these multiplies the
  // items. (bare: the craft with the runes that it cannot do without. An essence can need one that the goal itself can do without, see runeContext; barest has no such
  // rune either. slim, last: the same two, and of a modifier that rolls and that an essence gives as well the two ways are not told apart, see solverSmallest.)
  const stepsOf=X=>(X.runeSteps||[]).length, full=C, fewer=(X,more)=>{ if(!stepsOf(X)) return X; const Y=solverContext(Object.assign({},asked,{runes:null,extraSuffix:false,extraCrafted:false,cap:limitsWith(asked.base,false,false,asked.kind)},more),opts); return stepsOf(Y)<stepsOf(X)?Y:X; };
  const bare=fewer(full), barest=fewer(bare,{runesForEssences:false}), slim=solverSmallest(bare,opts), last=barest===bare?slim:solverSmallest(barest,opts);
  // The ways to search it, each a craft and options, from the one with everything (nothing lost) to the smallest. lost: what a plan costs more without what is missing.
  const all=solverGraph(full,Object.assign({},opts,{count:true})), marks=opts.maxMarks==null && all.marksPerItem>0, two=marks && all.marksPerItem>1, abyss=opts.abyss==null && all.abyss===true, ways=[];
  // (flux: with the Fluxes as steps. Where they are there is every way without them as well: they, too, multiply the items.)
  const fluxed=opts.flux==null && all.fluxed===true, uses=flux=>flux===true?2:flux?1:0, add=(craft,most,has)=>{ if(fluxed && !craft.either) for(const flux of [true,"few"]) one(craft,most,has,flux); one(craft,most,has,false); }, one=(craft,most,has,flux)=>{ const lost=(fluxed && flux!==true?flux?SOLVER_COSTS.few:SOLVER_COSTS.flux:0)+(stepsOf(craft)<stepsOf(bare)?SOLVER_COSTS.essence:0)+(stepsOf(bare)<stepsOf(full) && craft!==full?SOLVER_COSTS.runes:0)+(craft.either?SOLVER_COSTS.either:0)+(marks && most<all.marksPerItem?SOLVER_COSTS.every:0)+(marks && most<2 && two?SOLVER_COSTS.second:0)+(marks && !most?SOLVER_COSTS.first:0)+(abyss && !has?SOLVER_COSTS.abyss:0);
    if(!ways.some(w=>w.craft===craft && w.most===most && w.has===has && w.flux===flux)) ways.push({craft,most,has,flux,lost,less:Object.assign({},fluxed && flux!==true?{flux}:{},marks && most<all.marksPerItem?{maxMarks:most}:{},abyss && !has?{abyss:false}:{})}); };
  const most=marks?all.marksPerItem:0, crafts=[...new Set([full,bare])]; for(const n of [...new Set([most,...SOLVER_FEWER_MARKS.filter(n=>n<most)])]) for(const X of crafts) for(const has of new Set([abyss,false])) add(X,n,has); if(abyss) add(slim,0,true); for(const X of [bare,slim,barest,last]) add(X,0,false); ways.sort((a,b)=>a.lost-b.lost); ways[0].size=all.size;
  // Every plan of a smaller search is one of the larger ones too, so the largest that fits has the cheapest plan. But whether it fits is only known when it is done, and how
  // long it takes when a part of it is. So the smallest is worked out first: its plan is in hand whatever becomes of the others, they begin with it, and its pace says what
  // they will take. Then comes the largest that there is room for, and time. (A small craft is searched with everything at once.)
  // (work: a search without a limit of time still has to end, and with the same answer on every computer. So what its solvings take is counted, not timed (solverSpend), and ends at opts.maxWork, SOLVER_BUDGET where
  // nothing is set: a net for a search that has gone astray, about seven minutes in JavaScript on an M4 and under three in the core. When it is used up the best plan in hand is the answer, and it says
  // that the search was not done. Listing the items is not counted. opts.maxWork: false for no end.)
  const work={done:0,most:opts.maxWork===false?Infinity:opts.maxWork>0?opts.maxWork:SOLVER_BUDGET};
  const smallest=ways[ways.length-1], sized=w=>w.size||(w.size=solverGraph(w.craft,Object.assign({},opts,w.less,{count:true})).size), searched=[]; let floor=null, failed=null, stopped=false;
  const search=function*(w,least){
    const t0=clock(), mark=room.used, size=sized(w), G=yield* solverGraphWork(w.craft,Object.assign({},opts,w.less,{about:Math.round(size.items),smaller:least?null:()=>true},timed?{maxMs:least?Math.max(SOLVER_LAST*opts.maxMs,left().maxMs):Math.max(1,SOLVER_LISTING*left().maxMs)}:{})), t1=clock();
    if(G.limited){ room.back(mark); return {way:w,G:{limited:G.limited,positions:G.positions},R:null}; } G.pace=(t1-t0)/Math.max(1,size.work);
    let R; try{ R=yield* solverSolveWork(G,null,Object.assign({},opts,left(),{work,grace:floor?0:SOLVER_GRACE,more:timed?Math.min(SOLVER_MORE[0]*opts.maxMs,opts.maxMs+SOLVER_MORE[1])-(clock()-began):0},floor && floor.plain.certain?{from:solverCarry(G,floor.plain)}:{})); }catch(e){ if(e!==SOLVER_FULL && e!==SOLVER_SPENT) throw e; room.back(mark); return {way:w,G:{limited:e===SOLVER_FULL?"memory":"time",positions:G.positions},R:null}; }
    return {way:w,G,R,plain:R,whittling:null,mark,own:room.used,took:clock()-t0,rate:(clock()-t0)/Math.max(1,size.work)}; };
  // Omen of Whittling. It needs a search that follows the levels of the unwanted modifiers, on more items (solverWithOmen). What it can save at most is known before.
  const limit=function*(run){ if(run.bound===undefined) run.bound=run.R.certain && run.G.whittles.length && opts.levels!==false?yield* solverBoundWork(run.G,run.R,Object.assign({now:clock,work},left())):null; return run.bound; };
  const withOmen=function*(run){ if(run.whittling || !run.G.whittles.length || opts.levels===false) return; yield* limit(run); run.whittling={searched:false,atBest:run.bound&&run.bound.least,tooLarge:true};
    const {R,whittling}=yield* solverOmenWork(run.G,run.R,Object.assign({now:clock,used:run.took,maxStates:opts.maxStates,bound:run.bound},left(),{work})); Object.assign(run,{R,whittling}); };
  // Did it have to do without something that counts: a tool that the plan has a use for, or half of the levels? (One level less of many costs next to nothing.)
  const wanting=run=>{ const x=run.whittling; if(!x) return false; if(x.tooLarge || x.refused || x.linesOf>=2*x.lines) return true; if(!x.without) return false; const uses=solverUses(run.G,run.plain); return x.without.some(n=>uses.has(n)); };
  // The same search with less in the room: its plans without the steps they do not take. (What a plan with levels says in words takes the graph without them.)
  const lighten=run=>{
    if(run===floor || run.G.slim) return; const {way,plain}=run; if(run.R!==plain){ room.back(run.own); run.R=solverSlim(run.R,true); room.take(solverSlimSize(run.R)); return; }
    room.back(run.mark); run.R=run.plain=run.G=solverSlim(plain,true); room.take(solverSlimSize(run.R)); run.G.again=()=>solverGraph(way.craft,Object.assign({},opts,way.less,{maxMs:0,room:new SolverRoom(room.most)}));
  };
  // (whole: it has everything in it, and nothing was left out on request either.)
  const whole=run=>run.way===ways[0] && !run.way.craft.either && run.G.abyss!==false && (run.G.fluxed==null || run.G.fluxed===true) && (run.G.marksPerItem==null || run.G.marksPerItem>=solverSlots(C)), open=run=>!!run.whittling && !!(run.whittling.tooLarge || run.whittling.linesOf || run.whittling.without || run.whittling.refused);
  try{
    const small=ways.length<2 || sized(ways[0]).items<=SOLVER_AT_ONCE; if(!small){ floor=yield* solverTold(search(smallest,true),{first:true}); if(floor.G.limited) failed=floor; else searched.push(floor); }
    if(!failed){
      // (tooMany: the smallest search, by the items it was taken to have, that was given up for want of memory. One that is taken to have as many or more is not begun: listing it would take a minute or more for nothing.)
      let tooMany=Infinity; const fits=w=>work.done<work.most && sized(w).items<tooMany && room.holds(sized(w).items*SOLVER_ITEM/SOLVER_SIZE_OFF) && (!timed || !floor || sized(w).work*floor.rate<=SOLVER_FITS*left().maxMs), larger=small?ways:ways.slice(0,-1);
      // (With little time the omen can promise more than anything that a larger search has: then it goes first.)
      if(timed && floor && floor.R.converged && floor.R.certain){ const next=larger.find(fits), least=yield* limit(floor); if(least && SOLVER_OMEN*Math.log(floor.R.expected/Math.max(1e-9,least.least))>floor.way.lost-(next?next.lost:floor.way.lost)) yield* withOmen(floor); }
      let late=0, top=floor; for(const w of larger){ const least=small && w===smallest; if(!least && !fits(w)) continue; const run=yield* search(w,least); if(!run.G.limited){ searched.push(top=run); break; } failed=run; if(run.G.limited==="memory") tooMany=Math.min(tooMany,sized(w).items); if(run.G.limited==="time" && ++late>1) break; }
      if(top) yield* withOmen(top);
      if(timed){ if(floor && top!==floor && open(top)) yield* withOmen(floor); }
      // Without a limit of time only the room can keep the omen's search from having everything. Then the smaller searches have their turn, with more room for the levels, and the cheapest plan of
      // all counts. One that has nothing but what another had cannot be cheaper than that one, and one that is no cheaper without the omen is hardly cheaper with it. (Of those that are done only
      // the plans are kept.)
      else if(top){
        const whole=[], done=run=>{ if(!wanting(run)) whole.push(run); }, part=(w,v)=>w.most<=v.most && uses(v.flux)>=uses(w.flux) && (v.has || !w.has) && stepsOf(w.craft)<=stepsOf(v.craft); done(top);
        for(const w of larger.slice(larger.indexOf(top.way)+1).concat(floor && top!==floor?[smallest]:[])){
          if(whole.some(v=>part(w,v.way))) continue; lighten(searched[searched.length-1]); let run=w===smallest && floor; if(!run){ if(!fits(w)) continue; run=yield* search(w,w===smallest); if(run.G.limited){ if(run.G.limited==="memory") tooMany=Math.min(tooMany,sized(w).items); continue; } searched.push(run); }
          if(whole.some(v=>v.plain.expected<=run.plain.expected*(1+1e-9))) continue; const least=yield* limit(run); if(least && least.least>=(1-SOLVER_WHITTLE_LEAST)*Math.min(...searched.filter(x=>x.R.certain).map(x=>x.R.expected))) continue; yield* withOmen(run); done(run);
        }
      }
    }
  }catch(e){ if(e!==SOLVER_STOP) throw e; stopped=true; }
  // (The solving keeps an end that comes in the middle of it to itself: its answer says so.)
  if(searched.some(run=>run.plain.stopped || run.R.stopped)) stopped=true;
  if(!searched.length) return Object.assign({ok:false,reason:stopped?"stopped":"search-limited",...(stopped?{}:{detail:!failed?"memory":failed.G.limited!=="size"?failed.G.limited:timed?"time":"positions",positions:failed?failed.G.positions:0})},setting);
  // The cheapest plan of them all, and the largest search that was made: that one says what was left out.
  let best=searched.reduce((a,b)=>b.R.certain && (!a.R.certain || b.R.expected<=a.R.expected*(1+1e-9))?b:a), {R}=best; const largest=searched.reduce((a,b)=>b.way.lost<a.way.lost?b:a), {G}=largest, every=searched.find(whole)||null;
  // (detail: the price that would make a plan certain, where none was given: with it a craft that has gone wrong starts again.)
  const again=asked.oneBase?"one_base":C.start.rarity==="normal" && !C.start.mods.length?(C.basePrice==null?"needs_a_base_price":null):C.startPrice==null?"needs_a_start_price":null;
  // (A starting item with a fractured modifier takes no Bloodmark, and buying another one like it changes nothing: where the craft cannot
  // do without its Bloodforged modifier, that is why there is no plan.)
  const stuck=!!G.M.blood && G.M.blood.needed && C.start.mods.some(m=>m.fractured)?"bloodvial_not_on_a_fractured_item":again;
  // (Where it takes several Forgemarks on one item and no search with so many had room, nothing is known of the craft.)
  if(!R.certain && G.marksPerItem!=null && G.marksPerItem<solverMarksNeeded(C) && !stopped && opts.maxMarks==null) return Object.assign({ok:false,reason:"search-limited",detail:failed?failed.G.limited==="size"?timed?"time":"positions":failed.G.limited:"memory",positions:R.positions},setting);
  // (gamble: what a riskier plan for the one item is worked out from, solverRiskPlanWork. It is no part of the plan's data. Where nothing is sure: from the largest search that has all of its steps still.)
  const gamble=(plan,of,safe,G)=>{ if(asked.oneBase && opts.gamble && !stopped && of && !of.slim) Object.defineProperty(plan,"gamble",{value:{C:of.C,G,R:of,setting,safe,spent:work.done},configurable:true}); return plan; }, all_=searched.filter(run=>!run.plain.slim).sort((a,b)=>a.way.lost-b.way.lost)[0];
  if(!R.certain) return gamble(Object.assign({ok:false,reason:"no-certain-plan",...(stuck?{detail:stuck}:{}),positions:R.positions,leftOut:G.leftOut,solution:R},setting),all_&&all_.plain,null,all_&&all_.G);
  // The number of a plan that goes by modifier levels rests on guesses where a note does not say them. So it is held against the rules on
  // full items (solverWeigh). Where the plan surely costs more than it says, the higher number is given out, and all that is still to
  // go on an item and every count of the plan with it. A plan that then costs more than the one without the omen is not used.
  let passing=solverPassing(R), weighed=null, more=1; const weighMs=()=>opts.maxMs>0?Math.min(SOLVER_WEIGH.maxMs,Math.max(SOLVER_WEIGH.part/2*opts.maxMs,Math.min(SOLVER_WEIGH.part*opts.maxMs,left().maxMs))):0;
  if(R.base && opts.weigh!==false){
    // (Stopped in the middle of it: the plan is as it is, and its number is not held against anything yet.)
    try{ yield {what:"check"}; weighed=yield* solverWeighWork(R,{now:clock,steps:passing.visits.reduce((n,x)=>n+x,0),maxMs:weighMs()}); }catch(e){ if(e!==SOLVER_STOP) throw e; stopped=true; }
    // (Of the number a small error is no matter. Against the plan without the omen it is, where the omen saves no more than that.)
    const sure=weighed && weighed.off>2*weighed.margin?1+weighed.off:1; if(sure>1+SOLVER_WEIGH.small) more=sure;
    const other=searched.filter(run=>run.plain.certain).sort((a,b)=>a.plain.expected-b.plain.expected)[0]; if(sure>1 && other && sure*R.expected>=other.plain.expected){ best=other; R=other.plain; passing=solverPassing(R); weighed=null; more=1; }
  }
  // Now the simplest plan that costs about the same (solverSimpleWork; opts.simple: false leaves it out). cheapest: the cheapest plan that was found. What is said of a lower limit, and of what stands between a plan and "cheapest", is about that one.
  // (It has to come from a search that was done, and to have all of its steps still: one of a search that was made lighter stays as it is. The work that this takes is no part of the search's own: it has what is left of that. The room is as it was where nothing
  // comes of it, and the search is not said to have been short of it. A large plan is not kept twice in the memory of the program.)
  const cheapest={R,more,...solverTrouble(R,passing)}; let simple=null;
  if(opts.simple!==false && !stopped && R.converged && !R.slim && work.done<work.most){
    const mark=room.used, {short}=room, other=()=>{ if(passing.chain.ids.length>SOLVER_HEAVY){ passing=null; R.choice=solverChoice(R,R.taken); } };
    try{
      yield {what:"simple"}; const got=yield* solverTold(solverSimpleWork(R,cheapest,{work:{done:0,most:work.most-work.done},now:clock,left,other}),{what:"simple"});
      if(got && solverSimpler(cheapest,got.trouble)){ const {S,passing:p}=got; let w=null, up=1;
        // (Its number is held against the rules on full items like that of any plan that goes by levels. By that number, too, it has to keep to the limit.)
        if(S.base && opts.weigh!==false){ w=yield* solverTold(solverWeighWork(S,{now:clock,steps:p.visits.reduce((n,x)=>n+x,0),maxMs:weighMs()}),{what:"simple"}); if(w && w.off>2*w.margin && w.off>SOLVER_WEIGH.small) up=1+w.off; }
        if(up*S.expected<=(1+SOLVER_SIMPLE.share)*more*R.expected){ simple=got.trouble; passing=p; weighed=w; more=up; R=S; R.cheapest=cheapest.R; R.simple=true; } }
    }catch(e){ if(e===SOLVER_STOP) stopped=true; else if(e!==SOLVER_FULL && e!==SOLVER_SPENT) throw e; }
    if(!simple){ room.back(mark); room.short=short; if(!passing) passing=solverPassing(R); }
  }
  C=best.way.craft;
  const keys=solverPlanKeys(R), sourceOf=k=>k===NEW_BASE||k===SAME_ITEM?"typed":priceSource(keyName(k).name);
  const sources={}; keys.forEach(k=>{ sources[solverToolName(k)]=sourceOf(k); });
  const guessed=Object.keys(sources).filter(n=>sources[n]==="guess"), dated=Object.keys(sources).filter(n=>sources[n]==="builtin");
  // Is there no cheaper plan? least: no plan costs less than this, by the planner's averages (null: not known). A search with everything in it that has a price says so, when it has
  // come to its end (nothing left out for size, and nothing on request: opts.maxMarks, abyss, levels). Without Omen of Whittling it is what that search comes to. With
  // the omen it is what the craft would cost if the omen always took what the plan would like to lose. The search with levels goes by what the planner notes
  // of the levels of the unwanted modifiers, which is not all a player can see. So a plan is only proven the cheapest where it costs no more than that limit.
  let bound=!every?null:every.G.whittles.length?every.whittling?every.whittling.atBest:null:every.plain.converged?every.plain.expected:null; const holds=b=>cheapest.more===1 && b!=null && cheapest.R.expected<=b*(1+SOLVER_PROVEN);
  // (openFlux: what nobody knows of the Fluxes in this craft. That limit then has to allow for all of it: solverFluxReadings. Where it cannot, there is none. fluxOpen: the readings that alone stand between
  // this plan and "cheapest", or between it and a limit.)
  const openFlux=solverFluxOpen(C,G,opts), other=!opts.boneDropped && holds(bound); if(openFlux.length && bound!=null){ let b=null; if(!openFlux.includes("level") && every.G.M.flux && !every.G.slim && !stopped) try{ b=yield* solverBoundWork(every.G,every.plain,Object.assign({flux:true},left())); }catch(e){ if(e!==SOLVER_STOP) throw e; stopped=true; } bound=b?Math.min(bound,b.least):null; }
  const fluxOpen=openFlux.length && (bound==null || other && !holds(bound))?openFlux:[];
  // (What a bone could do besides, solverRevealReadings and solverBareBone: the omen's limit has it. Without the omen the plan's own cost is the limit of its graph, and that of the
  // graph with those steps is worked out here. boneOpen: the plan is not proven the cheapest, and they may be why.)
  if(bound!=null && every.G.M.des && !every.G.whittles.length){ let b=null; if(!every.G.slim && !stopped) try{ b=yield* solverBoundWork(every.G,every.plain,Object.assign({flux:openFlux.length>0 && !openFlux.includes("level") && !!every.G.M.flux},left())); }catch(e){ if(e!==SOLVER_STOP) throw e; stopped=true; } bound=b?Math.min(bound,b.least):null; }
  const within=!opts.boneDropped && holds(bound), boneOpen=!!(every && every.G.M.des) && !within;
  // (untried: marks that the rules allow in more places than the search puts them, see solverMarksUntried. Then nothing is proven, and no lower limit is stated.)
  // Where the marks per item were limited by the search (no room for all of them, or on request: opts.maxMarks), a plan with more of
  // them on an item can cost less. marksLimited: how many this search allowed, where that can keep a cheaper plan out: a Forgemark that takes a modifier's
  // place is a step of it (any number of those fit on an item), or more wanted modifiers can take an Upgrading Forgemark than the
  // limit. Such a plan is the cheapest among those with that many marks at most (within), and is not called the cheapest; the
  // lower limit is one for those plans only, so there is none (least: null), with the omen or without.
  // (An item holds no more marks than it holds modifiers: a search that allows that many has no limit in force.)
  const marked=G.menu.filter(a=>a.kind==="mark" && a.grade!==BLOOD), lifted=new Set(marked.filter(a=>a.grade==="upgrading").map(a=>a.cls.up!=null?a.cls.up:a.cls.lock));
  const slots=solverSlots(C);
  const marksLimited=G.marksPerItem>0 && G.marksPerItem<slots && (marked.some(a=>a.grade!=="upgrading") || lifted.size>G.marksPerItem)?G.marksPerItem:null;
  // (valueOut: wanted modifiers asked for by value that the plan leaves out, because they need another kind of catalyst than its own: solverValues. A craft that goes for one of them instead could cost less.)
  const valueOut=C.valueOut||[];
  const boneOut=boneLeftOut(C), untried=solverMarksUntried(C,opts), proven=within && !marksLimited && !untried.length && !boneOut.length && !valueOut.length && work.done<work.most, least=marksLimited || untried.length || boneOut.length || valueOut.length || opts.boneDropped?null:bound;
  // (Of a plan from a smaller search: what the omen's search did without, against the largest one that was made.)
  const {way}=largest, runesDropped=stepsOf(way.craft)<stepsOf(full), lacks=best===largest?[]:[best.way.most<way.most?"Forgemarks":"",stepsOf(C)<stepsOf(way.craft)?"runes":"",way.has && !best.way.has?ABYSS_ESSENCE:"",uses(way.flux)>uses(best.way.flux)?"Fluxes":""].filter(Boolean);
  let whittling=best.whittling||largest.whittling; if(whittling){ const without=best.whittling && best.whittling.searched?[...new Set((best.whittling.without||[]).concat(lacks))]:[]; whittling=Object.assign({},whittling,{atBest:least}); delete whittling.without; if(without.length) whittling.without=without; }
  // What the plan has to say of the omen's search, where it is not all there could be.
  const below=least!=null?`${costDisp(least)} by the planner's averages`:null, omen=!whittling?null
    :whittling.tooLarge?`Omen of Whittling was not worked out for this craft: that takes more items or more time than the search has. It could make the craft cheaper${below?`, but not below ${below}`:""}.`
    :whittling.linesOf||whittling.without?`For the omen the plan ${[whittling.linesOf?`tells ${whittling.lines} of the ${whittling.linesOf} levels of the wanted modifiers apart`:"",whittling.without?`does without ${whittling.without.join(" and ")}`:""].filter(Boolean).join(" and ")}: all of it takes more items or more time than the search has. A cheaper plan may exist${below?`, but none below ${below}`:""}.`
    :whittling.refused?`With Omen of Whittling a cheaper plan than this one may exist${below?`, but none below ${below}`:""}: the search came to none that is sure to end.`
    :whittling.searched && !within?`With Omen of Whittling a cheaper plan than this one may exist${below?`, but none below ${below}`:""}: the planner goes by what it notes of the modifier levels, and that is less than you can see on the item.`:null;
  // And of modifiers that can come two ways, where the search was too large to tell them apart.
  const named=ids=>C.targets.filter(t=>!t.des && (ids||[]).includes(t.id)).map(t=>t.name), either=named(way.craft.either), oneWay=named(way.craft.oneWay);
  const simpler=either.concat(oneWay).length?[`${[either.length?`counts ${either[0]} as a crafted modifier, whether an essence gives it or it rolls`:"",oneWay.length?`has ${oneWay.join(" and ")} from rolls only, not from an essence`:""].filter(Boolean).join(", and ")}`].map(x=>`The plan ${x}: anything else takes more items or more time than the search has. A cheaper plan may exist.`):[];
  const marksNote=untried.length?`The game's rules let a ${untried.join(" or a ")} go on a modifier you want as well. The planner does not try that yet, and a craft that does could cost less. So this plan is not called the cheapest, and no lower limit is given.`:null;
  // (All of this is about the cheapest plan that was found. A simpler one that costs more is not the cheapest; one that costs the same is. costsMore: what it costs more, as a part of what the cheapest one costs.)
  const costsMore=simple?more*R.expected/(cheapest.more*cheapest.R.expected)-1:0, same=!(costsMore>SOLVER_PROVEN), provenCheapest=proven && same;
  // What was given up for the simpler plan: what both cost and ask of the player, for one finished craft on average (solverTrouble). cheapest: the cheapest plan that was found, with what is said of it: proven, and the rest as on a plan. plain: its
  // number goes by the planner's averages alone, so a better limit that comes later can still prove it (it has no mark in it, and no levels).
  const gaveUp=!simple?null:{expected:more*R.expected,more:costsMore,bases:more*simple.bases,steps:more*simple.steps,cheapest:{expected:cheapest.more*cheapest.R.expected,bases:cheapest.more*cheapest.bases,steps:cheapest.more*cheapest.steps,provenCheapest:proven,
    ...(marksLimited?{cheapestWithinMarks:within && !untried.length}:{}),...(untried.length?{cheapestButForMarks:within}:{}),...(fluxOpen.length?{otherwiseCheapest:other && !marksLimited && !untried.length}:{}),plain:cheapest.more===1 && !cheapest.R.base && !solverEntries(cheapest.R).some(a=>a.kind==="mark")}};
  // (What fixing an item would cost where the plan starts over: for the steps, and for any item that somebody asks about. It is no part of the search, and has a share of
  // work of its own, SOLVER_FIX. Where that is not enough it is not known, and neither is it where somebody ends it here. The plan is the finished one either way.)
  if(!stopped && work.done<work.most){ const {short}=room; try{ R.goOn=yield* solverTold(solverGoOnWork(R,{work:{done:0,most:Math.min(work.most-work.done,Math.max(SOLVER_FIX.least,SOLVER_FIX.part*work.done))},now:clock,...left()}),{what:"over"}); }catch(e){ if(e!==SOLVER_STOP) throw e; } room.short=short; }
  const steps=solverBranches(R,opts,passing), counts=passing.counts; solverUnlike(R,steps); if(more>1){ for(const x of steps){ x.toGo*=more; if(x.over && x.over.more) x.over.more*=more; } for(const n in counts) counts[n]*=more; }
  // What a better limit is worked out from when the plan is there (solverProveWork). It is no part of the plan's data.
  const keep=plan=>{ if(opts.proof && !opts.boneDropped && every && !every.G.slim && !stopped && !proven && !marksLimited && (!untried.length || solverMarksBounded(C,opts)) && !openFlux.includes("level") && (!openFlux.length || every.G.M.flux)) Object.defineProperty(plan,"proof",{value:{G:every.G,R:every.plain,own:every.own,marks:untried.length>0,flux:openFlux.length>0},configurable:true}); return gamble(plan,R,more*R.expected,G); };
  return keep({ok:true,expected:more*R.expected,positions:Math.max(...searched.map(run=>Math.max(run.G.positions,run.R.positions))),
    // calculated: the plan's own number, by its averages and guesses; expected is higher where the plan turned out to cost more. weighed:
    // how that was found, {off, margin, tries} (solverWeigh; null: the plan does not go by levels, or there was no time for it).
    calculated:R.expected,weighed,
    // length: how many steps a finished craft takes on average.
    length:passing.visits.reduce((n,x)=>n+x,0),
    // converged: the search that the plan is from came to its end by itself. provenCheapest: and there is no cheaper plan. least: what no plan costs less than, null
    // where nobody knows (see above). stopped: somebody has ended the search before it was done.
    // marksLimited: the marks per item that the search allowed, where more of them could make a cheaper plan (absent where that cannot be).
    // cheapestWithinMarks: the plan is proven the cheapest among those with that many marks at most. (Never as long as marks are untried.)
    // marksUntried: the marks that could also go on a wanted modifier, which the search does not try, by name (absent: none can be used). cheapestButForMarks: it is
    // the cheapest of all plans that the search knows of. marksNote: the sentence among the caveats that says so. marksUsed: the plan has a mark in it, so its cost hangs on what a Reforge can bring back.
    converged:cheapest.R.converged && !stopped,provenCheapest,least,
    // simple: this plan is not the cheapest that was found, but one that costs a little more and asks less of the player: {expected, more, bases, steps, cheapest: {expected, bases, steps, provenCheapest, ...}}, see solverSimpleWork. more: what it costs more, as
    // a part of what the cheapest one costs (at most SOLVER_SIMPLE.share; below 0 where the check on full items has found the simple one to be the cheaper one as well: then it is the best plan found, and nothing more is said). Absent where the plan is the cheapest one itself. (All that a plan says of "cheapest", provenCheapest and the like, is said of the plan it is on.)
    ...(gaveUp?{simple:gaveUp}:{}),
    ...(marksLimited?{marksLimited,cheapestWithinMarks:within && !untried.length && same,...(opts.maxMarks!=null?{marksAsked:true}:{})}:{}),...(untried.length?{marksUntried:untried,marksNote,cheapestButForMarks:within && same,marksUsed:solverPlanMenu(R).some(a=>a.kind==="mark")}:{}),...(stopped?{stopped:true}:{}),
    // (spent: the search's amount of work was used up, SOLVER_BUDGET or opts.maxWork: what it has is the best plan in hand, and the page says that it gave up after a set amount of work.)
    ...(work.done>=work.most?{spent:true}:{}),
    // fluxes: whether Fluxes were steps of the search ("few": only those that make a wanted resistance, false: left out for size, null: no use, or no price). fluxOpen: what nobody knows of them that could make this craft cheaper, by the
    // codes of FLUX_OPEN (absent: nothing); the plan counts on none of it, and a lower limit allows for all of it. otherwiseCheapest: nothing else stands against it.
    fluxes:G.fluxed,...(fluxOpen.length?{fluxOpen,otherwiseCheapest:other && !marksLimited && !untried.length && same}:{}),
    // (boneOpen: the plan counts on one modifier per reveal and on no bone without a Necromancy omen, and that alone stands between it and "cheapest". boneOut: wanted modifiers that a bone might
    // give and that this craft does not take from one, boneLeftOut. boneUntyped: no chance was typed, and a bone could give these. boneUnpriced: and no bone for the item has a price either. boneYard: what the chance would be if reveals drew like ordinary rolls, a yardstick that is shown and never used, craft-engine.js.)
    ...(boneOpen?{boneOpen:true}:{}),...(boneOut.length?{boneOut}:{}),...(opts.boneDropped?{boneDropped:true}:boneUntyped(C).length?{boneUntyped:boneUntyped(C),...(bonePriced(C)?{}:{boneUnpriced:true})}:{}),...(boneYard(C).length?{boneYard:boneYard(C)}:{}),
    // (boneDropped: a chance was typed, but the search with a bone used up its work and had no plan as cheap as this one, which has none: solvePlanWork.)
    // catalysing: Omen of Catalysing Exaltation has a price and could serve this craft. It is no step of the search: how much it does is not known (CATALYSING_NOTE).
    ...(solverCatalysing(C)?{catalysing:true}:{}),...(valueOut.length?{valueOut}:{}),
    // memory: how many bytes the search could keep, how many it did at most, and short: whether that was too little for something it would have looked at.
    memory:{most:room.most,used:room.peak,short:room.short},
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
    // searched: the search that follows the levels was made; false without tooLarge: the omen could not save anything worth it (one part in 100,000; with a
    // limit of time one in a hundred). lines: how many different levels of wanted modifiers it told apart, and linesOf, when that is not all of them, of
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
    neededLevel:neededItemLevel(C),oddsBasis:weightsKnown(C.base)?"community":"placeholder",caveats:solverCaveats(C,R,G).concat(costsMore>SOLVER_PROVEN?[simpleNote(gaveUp)]:[],valueOut.length?[valueOutNote(valueOut,G.M.quality)]:[],openFlux.length?[fluxOpenNote(openFlux)]:[],solverCatalysing(C)?[CATALYSING_NOTE]:[],more>1?[`The cost given is ${pctText(more-1)} above the plan's own calculation (${costDisp(R.expected)}). The planner does not know every modifier level, and where it has to guess it was too hopeful here: held against the rules on full items, step by step, the plan came out that much dearer.`]:[],omen?[omen]:[],marksNote?[marksNote]:[],runesDropped?["Socketing a rune was not considered for this craft: with it the craft has more items to work out than the search allows. The plan is the best one without it."]:[],simpler),
    goal:setting.goal,goalNote:setting.goalNote,goalNotes:setting.goalNotes,
    // When the plan gives an item up for a fresh base: from how many of the items it can reach, and what that assumes.
    startOver:solverStartOver(C,R),
    // A plan that spends something whose price is only a guess cannot be ranked against other plans on that number.
    guessedPrices:guessed,reliable:guessed.length===0,solution:R});
}

// ---------- the riskier plan, as data ----------
// The riskier plan for the one item there is (solverRiskWork), like the plan of solverPlanWork and next to it. from: what the search has kept for it (plan.gamble): {C, G, R, setting, safe: what the sure plan costs or null, spent: the work the search took}.
// Returns {plan}, {ask: true} where nobody has said what the item is worth and there is no sure plan to go by, or {none: why}: "same" where nothing is to be gained by a risk, or not enough to ask about it; "never" where nothing is sure and no risk leads to a finished item
// either; "room", "work" where the search had no more of it.
// (When whoever drives it ends it, SOLVER_STOP goes on.)
function solverRiskPlan(from,opts){ return solverRun(solverRiskPlanWork(from,opts)); }
// (A tenth of a very dear craft can be far more than the item is worth, and then no risk is worth a question. So where the worth is only a guess and nothing comes of it, a hundredth is tried. The question says up to which worth the risk pays.)
function* solverRiskPlanWork(from,opts){
  opts=opts||{}; const {C,R,safe,spent}=from, work={done:0,most:Math.max(SOLVER_RISK.least,SOLVER_RISK.work*(spent||0))}; let got=null, last=Infinity;
  for(let k=0;k<SOLVER_RISK.parts.length;k++){ const count=solverWorth(C,safe,k); if(!count) return {ask:true}; if(R.slim) return {none:"room"}; if(!(count.worth<last)) break; last=count.worth; got=yield* solverRiskAtWork(from,count,work,opts,got && got.S); if(got.plan || got.none!=="same") break; } return got.none?{none:got.none}:got;
}
// The same at one worth of the item (count: solverWorth). work: how much all of it may take. after: what it can begin with, S of the answer at another worth.
function* solverRiskAtWork({C,G,R,setting,safe},count,work,opts,after){
  const {room}=R, {short}=room, mark=room.used, clock=opts.now||Date.now, told={}; let S=null;
  try{ S=yield* solverApartWork(solverRiskWork(R,count.worth,{work,now:clock,told,after})); }catch(e){ if(e!==SOLVER_FULL && e!==SOLVER_SPENT) throw e; return {none:e===SOLVER_FULL?"room":"work"}; } finally{ room.back(mark); room.short=short; }
  if(!S && told.work) return {none:"work"}; if(!S || !(S.ruin[S.start]>1e-9) || !(S.ruin[S.start]<1-1e-9)) return {none:safe!=null?"same":told.never || S?"never":"work"};
  const g=S.ruin[S.start], passing=yield* solverPassingWork(S), {chain,visits,counts}=passing, length=visits.reduce((n,x)=>n+x,0); let weighed=null, more=1;
  // (Of a plan that goes by levels the number is held against the rules on full items, as that of any such plan.)
  if(S.base && opts.weigh!==false){ weighed=yield* solverWeighWork(S,{now:clock,steps:length}); if(weighed && weighed.off>2*weighed.margin && weighed.off>SOLVER_WEIGH.small) more=1+weighed.off; }
  const spend=more*S.expected, all=(spend+g*count.worth)/(1-g); if(!solverWorthAsking({safe,all,spend,worth:count.worth})) return {none:"same",S};
  // Where the risk is: for every step of the plan that can ruin the item at once, how much of the whole chance it has (share), and how likely one use of it does (each, on average; least and most over the items it is used on). luck: luck could still finish some of the items that it ruins. marks: the marks whose
  // Reforge it is, by name. hopeless: how much of the chance is of items from which nothing leads to a finished one. won: what a try costs that finishes.
  const by=new Map(), marks=new Set(), {flat,menu}=S, hope=S.hope=yield* solverLuckWork(R,S); let won=0, hopeless=0; S.hopes=false; for(let i=0;i<hope.length && !S.hopes;i++) if(hope[i] && S.lost[i]) S.hopes=true;
  for(let v=0;v<chain.ids.length;v++){ const i=chain.ids[v]; if((v&4095)===4095) yield {what:"solve"}; if(S.lost[i] && !hope[i]) hopeless+=visits[v]; if(!chain.results[v]) continue; const a=menu[S.choice[i].m]; won+=visits[v]*S.cost[S.choice[i].m]*(1-S.ruin[i]); if(a.kind==="mark" && !flat.all(S.taken[i],S.sure)) solverTools(a).forEach(n=>marks.add(n));
    // (One Reforge turns every mark: what it is used on is the item before the first of them has turned.)
    if(a.kind!=="reforge" && !chain.succ[v].some(([w])=>S.lost[chain.ids[w]])) continue; const own=a.kind==="reforge" && solverHalfForged(S.stateAt(i))?null:solverRiskOf(S,i); if(!own || !own.now) continue; const text=solverStepText(a), x=by.get(text)||{step:text,kind:a.kind,flow:0,uses:0,least:1,most:0,luck:false}; if(own.luck) x.luck=true;
    x.flow+=visits[v]*own.now; x.uses+=visits[v]; x.least=Math.min(x.least,own.now); x.most=Math.max(x.most,own.now); by.set(text,x); }
  yield {what:"solve"}; const steps=yield* solverBranchesWork(S,opts,passing); yield {what:"solve"}; solverUnlike(S,steps); yield {what:"solve"}; const caveats=yield* solverCaveatsWork(C,S,G); yield {what:"solve"}; if(more>1){ for(const x of steps) x.toGo*=more; for(const n in counts) counts[n]*=more; }
  const keys=solverPlanKeys(S), sources={}; keys.forEach(k=>{ sources[solverToolName(k)]=priceSource(keyName(k).name); }); const from_=what=>Object.keys(sources).filter(n=>sources[n]===what), guessed=from_("guess");
  const risk={chance:g,spend,won:more*won/(1-g),safe,worth:count.worth,typed:count.typed,counted:S.worth,all,...(safe==null?{}:{even:((1-g)*safe-spend)/g}),hopeless:Math.min(1,hopeless/g),steps:[...by.values()].map(x=>({step:x.step,kind:x.kind,share:Math.min(1,x.flow/g),each:Math.min(1,x.flow/x.uses),least:x.least,most:x.most,...(x.luck?{luck:true}:{}),...(x.kind==="reforge" && marks.size?{marks:[...marks].sort()}:{})})).sort((x,y)=>y.share-x.share)};
  return {plan:{ok:true,risk,expected:spend,calculated:S.expected,weighed,length,positions:R.positions,converged:S.converged,provenCheapest:false,least:null,...(S.converged?{}:{spent:true}),
    // (What the search had in it, and what it did without: as on the sure plan, solverPlanWork.)
    fluxes:G.fluxed,marksPerItem:G.marksPerItem,abyss:G.abyss,runes:C.runeSteps&&C.runeSteps.length?C.runeSteps.map(r=>AUGMENT_RUNES[r]):null,quality:G.M.quality?{tag:G.M.quality.tag,tool:G.M.quality.tool,percent:G.M.quality.percent,count:G.M.quality.count,used:solverPlanMenu(S).some(a=>a.kind==="quality")}:null,
    ...((C.valueOut||[]).length?{valueOut:C.valueOut}:{}),...(boneLeftOut(C).length?{boneOut:boneLeftOut(C)}:{}),...(boneUntyped(C).length?{boneUntyped:boneUntyped(C),...(bonePriced(C)?{}:{boneUnpriced:true})}:{}),...(boneYard(C).length?{boneYard:boneYard(C)}:{}),whittling:null,notModelled:[],memory:{most:room.most,used:room.peak,short:room.short},
    leftOut:[...new Set(G.leftOut.concat((C.runesLeft||[]).map(r=>AUGMENT_RUNES[r]).filter(n=>priceSource(n)==="guess")))].sort(),builtinPrices:from_("builtin"),conditional:C.desChance==null && !!craftDesToAdd(C),desecration:solverDesecration(C),
    steps,tools:Object.keys(sources),priceSources:sources,expectedCounts:counts,neededLevel:neededItemLevel(C),oddsBasis:weightsKnown(C.base)?"community":"placeholder",caveats:[riskNote(risk)].concat(caveats,(C.valueOut||[]).length?[valueOutNote(C.valueOut,G.M.quality)]:[]),
    goal:setting.goal,goalNote:setting.goalNote,goalNotes:setting.goalNotes,startOver:solverStartOver(C,S),guessedPrices:guessed,reliable:guessed.length===0,solution:S}};
}
// From which items outside of W could luck still lead to a finished one? A mark for every place of the graph R. So every item that the plan S gives up has the right word, also one that the plan never comes to and that somebody can paste. (On most crafts there is none, and
// one look at each of them says so: no step of theirs leads to one of W or to a finished item. Else the marks go on from item to item. Where that takes more than SOLVER_RISK.look rounds it is not known, and then luck could.)
function* solverLuckWork(R,S){
  const {flat,gone}=R, N=flat.places, way=new Uint8Array(N), good=solverWhere(N,i=>S.finished[i]||S.sure[i]);
  const round=function*(marks){ let any=false; for(let i=0;i<N;i++){ if((i&4095)===4095) yield {what:"solve"}; if(good[i] || way[i]) continue; for(let u=flat.from[i],end=u+flat.count[i];u<end;u++) if(!(gone && gone[flat.entry(u)]) && flat.some(u,marks)){ way[i]=1; any=true; break; } } return any; };
  for(let n=0, more=yield* round(good);more;more=yield* round(way)) if(++n>SOLVER_RISK.look) return S.lost; return way;
}
// An item in the middle of a Reforge: some of its marks have turned and others have not. No player holds one.
const solverHalfForged=s=>s!==SOLVER_DEAD && solverMarked(s) && (s.f.some(x=>x) || s.jf.prefix+s.jf.suffix>0);
// Said by a riskier plan, among its notes.
const riskNote=x=>`Riskier plan: it can ruin the item. ${x.hopeless>1-1e-6?"Ruined means that nothing can finish it any more, by the steps the planner knows.":"Ruined means that the plan gives the item up: nothing is sure to finish it any more, though luck still could."} `
  +`The chance is worked out from every step's own odds, for one item from start to end. The cost is what the plan spends on that one item on average, however it ends${x.won>1.05*x.spend?`; when it works, that is ${costDisp(x.won)} on average`:""}. The planner looked for the best plan for an item that is worth ${costDisp(x.worth)} to you${x.typed?", as you typed":". You didn't say what it is worth, so that is a guess"}.`;
// ---------- prices: what the plan hangs on ----------
// The cost of keeping to a solved plan when the prices are different (every position keeps its step).
function solverEvaluate(R,priceOf){
  const cost=solverApart(()=>R.menu.map(a=>Object.entries(a.ledger).reduce((sum,[k,q])=>sum+q*priceOf(k),0))); return solverAlong(R,i=>cost[R.choice[i].m]);
}
// The graph without levels of a graph or a solution, and the best plan at some prices from there: with Omen of Whittling where it
// pays at those prices, whether or not it did at others. from: an earlier solution of that graph; graphs: see solverWithOmen.
const solverPlainGraph=G=>{ const base=G.G||G, all=base.whole||base; return all.slim && all.again?all.again():all; };
function solverBest(G,priceOf,opts){
  const clock=opts.now||Date.now, began=clock(), left=()=>opts.maxMs>0?{maxMs:Math.max(1,opts.maxMs-(clock()-began))}:{};
  const R=solverSolve(G,priceOf,Object.assign({now:clock,from:opts.from},left())); if(!G.whittles || !G.whittles.length || opts.levels===false) return {R,whittling:null,plain:R};
  const S=Object.assign(solverWithOmen(G,R,Object.assign({now:clock,priceOf,graphs:opts.graphs,used:clock()-began,maxStates:opts.maxStates},left())),{plain:R}); if(S.whittling && solverMarksUntried(G.C,opts).length) S.whittling.atBest=null; return S;
}
// Which prices decide the plan. One tool at a time, its price is moved to half, double, a tenth and ten times and
// the craft is solved again (the positions and chances do not change, only the costs). For each tool the nearest
// move that makes another set of tools the best plan is reported, with what the old plan would then cost and what
// the new best plan costs. A tool that is not listed does not change the plan within a factor of ten.
// (Omen of Whittling is one of them, and is in every one of these plans where it pays, also when the plan itself does without
// it. An entry whose plan could not have it, for want of room or time, says so: whittling, as in a plan.)
// opts.maxMs: the time for all of it, 20 seconds unless given, 0 for no limit. The tools the plan spends most on come first. left, on
// the list that is returned: the tools there was no time or no room for, by name; nothing is said about those.
function solverSensitivity(R,opts){
  if(R.cheapest) R=R.cheapest;      // (a simple plan, solverSimpleWork: which prices decide is asked of the cheapest one)
  opts=Object.assign({maxMs:20000},opts||{}); const clock=opts.now||Date.now, until=opts.maxMs>0?clock()+opts.maxMs:Infinity, G=solverPlainGraph(R), graphs=R.base && !R.slim?[R]:[];
  // (A search with levels can have done without some tools. At other prices they count all the same.)
  const used=new Set(), entries=({flat,menu})=>{ const has=new Uint8Array(menu.length); for(let i=0;i<flat.places;i++) for(let u=flat.from[i],end=u+flat.count[i];u<end;u++) has[flat.entry(u)]=1; return menu.filter((a,m)=>has[m]); }; for(const a of [...(R.base?entries(R):[]),...(R.base && !R.G.without?[]:entries(G))]) Object.keys(a.ledger).forEach(k=>used.add(k));
  if(opts.levels!==false) (G.whittles||[]).forEach(a=>Object.keys(a.ledger).forEach(k=>used.add(k)));
  const now=solverPlanKeys(R).join("|"), out=[], left=[], known={}; solverApart(()=>used.forEach(k=>{ known[k]=R.C.p(k); }));
  const price=k=>k in known?known[k]:solverApart(()=>R.C.p(k)), counts=solverPassing(R).counts, spent=k=>(counts[solverToolName(k)]||0)*price(k);
  const order=[...used].filter(k=>price(k)>0).sort((a,b)=>spent(b)-spent(a) || (a<b?-1:1)); let from=R.slim?null:R.plain||(R.base?null:R);
  for(const key of order){
    let late=false; const mine=[];
    try{ for(const direction of [[0.5,0.1],[2,10]]) for(const factor of direction){
      if(clock()>=until){ late=true; break; }
      const moved=k=>k===key?price(k)*factor:price(k), S=solverBest(G,moved,Object.assign({},opts,{now:clock,from,graphs,maxMs:opts.maxMs>0?until-clock():0})), tools=solverPlanKeys(S.R); if(!from) from=S.plain;
      if(clock()>=until && !S.R.converged){ late=true; break; }
      if(tools.join("|")===now) continue;
      mine.push({tool:solverToolName(key),key,price:price(key),factor,priceThen:price(key)*factor,
        expectedNow:R.expected,expectedIfPlanKept:solverEvaluate(R,moved),expectedBestThen:S.R.expected,
        toolsThen:tools.map(solverToolName),...(S.whittling?{whittling:S.whittling}:{})});
      break;
    } }catch(e){ if(e!==SOLVER_FULL) throw e; late=true; }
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
  opts=opts||{}; const names=Object.keys(tables), own={}, base=solverPlainGraph(G), graphs=G.base && !G.slim?[G]:[]; solverApart(()=>base.menu.concat(base.whittles||[]).forEach(a=>Object.keys(a.ledger).forEach(k=>{ own[k]=base.C.p(k); })));
  const label=solverToolName;
  const priceOf=table=>k=>{ const v=table[label(k)]; return v!=null?v:own[k]; };
  const solved={}, whittling={}; let from=null;
  for(const n of names) try{ const S=solverBest(base,priceOf(tables[n]),Object.assign({},opts,{from,graphs})); solved[n]=S.R; whittling[n]=S.whittling; from=S.plain; }catch(e){ if(e!==SOLVER_FULL) throw e; }
  // (No room for one more plan: then that table has none, expected null.)
  return names.map(n=>{
    if(!solved[n]) return {market:n,expected:null,converged:false,tools:[],costOfThisPlanAt:{},whittling:null,solution:null}; const at={}; for(const m of names) at[m]=m===n?solved[n].expected:solverEvaluate(solved[n],priceOf(tables[m]));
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
  const {done,menu}=G, N=G.through.length, stateAt=i=>G.stateAt(i);
  const cost=solverApart(()=>menu.map(a=>Object.entries(a.ledger).reduce((sum,[k,q])=>sum+q*priceOf(k),0)));
  const choice=new Array(N).fill(null), seen=new Uint8Array(N), queue=[G.start], reached=[]; seen[G.start]=1;
  while(queue.length){
    const i=queue.pop(); if(done[i]) continue;
    let a=null; const own=G.stepsAt(i);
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
    const plan=yield* solvePlanWork(C,{maxMs:opts.maxMs,maxStates:opts.maxStates,maxBytes:opts.maxBytes,guessed:!!opts.guessed,proof:!!opts.proof,gamble:!!opts.gamble,simple:opts.simple});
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
      "search-limited":"the craft is too large to work out in the time and size allowed","no-certain-plan":"the planner found no plan that is sure to finish, though one that it does not try may exist; with a base price it can start over instead"}[plan&&plan.reason]||"no plan";
    return `<div class="simbox"><h4>Order worked out for this craft</h4><p class="legend">No plan: ${escapeHTML(why)}.</p>${plan&&plan.goalNotes?`<p class="legend"><b>Goal:</b> ${plan.goalNotes.map(escapeHTML).join(" ")}</p>`:""}</div>`;
  }
  const pct=x=>x>=1-1e-9?"100%":x>=0.995?">99%":x<0.005?"<1%":Math.round(x*100)+"%";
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
    <p>Expected cost about <b>${costDisp(plan.expected)}</b>.${played}${plan.conditional?" The desecrated modifier is not part of this number.":""}</p>${solverDearer(plan)?`
    <p class="legend">This is not the cheapest plan that was found (${costDisp(plan.simple.cheapest.expected)}), but one that is less work: on average it throws ${plan.simple.bases.toFixed(1)} bases away, not ${plan.simple.cheapest.bases.toFixed(1)}, and takes ${Math.round(plan.simple.steps)} steps, not ${Math.round(plan.simple.cheapest.steps)}.</p>`:""}${notes}
    <p class="legend">After every step look at the item, find it in this list and take the step given there. The list shows the items this craft most often passes through; ${plan.positions} positions were worked out in all.</p>
    <ol>${rows}</ol>
    <p class="legend"><b>Goal:</b> ${plan.goalNotes.map(escapeHTML).join(" ")}</p>${plan.desecration?`
    <p class="legend"><b>Desecration:</b> ${escapeHTML(plan.desecration.note)}</p>`:""}${plan.startOver.positions||plan.startOver.boughtAgain?`
    <p class="legend"><b>Starting over:</b> ${escapeHTML(plan.startOver.note)}</p>`:""}
    <p class="legend">${plan.oddsBasis==="placeholder"?"<b>⚠ </b>":""}${plan.caveats.map(escapeHTML).join(" ")}</p></div>`;
}
