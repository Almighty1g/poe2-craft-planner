'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const P=require('./harness.cjs').load(),A=P.BASES['2'];
const S=(targets,extra={})=>Object.assign({anchor:null,repl:null,orbFor:Object.fromEntries(targets.map(t=>[t.id,'gexalt'])),order:targets.map(t=>t.id),fracture:false,label:'Rule regression'},extra);
function rollFor(C,target,key='gexalt'){
  const tab=C.table(target.type,{exalt:0,gexalt:35,pexalt:50}[key]),i=tab.items.findIndex(x=>x.mod.id===target.id&&x.ti<=target.tierIdx);
  assert.ok(i>=0,'target exists in the actual eligible pool');
  return ((i?tab.cum[i-1]:0)+tab.cum[i])/2/tab.tot;
}

test('C03: a lone non-essence target is acquired by a real add action, never silently counted as an anchor',()=>{
  const t=P.mod('2','5071'),C=P.planContext(A,[],[],[t],82,'rare','custom'),strategy=S([t],{orbFor:{[t.id]:'pexalt'}});
  assert.equal(t.essence,null);
  const trial=P.simTrial(C,strategy,()=>rollFor(C,t,'pexalt'),{trace:true});
  assert.equal(trial.ok,true);assert.equal(trial.trace[0].kind,'exalt');assert.equal(trial.trace[0].targetId,t.id);
  assert.equal(trial.terminalState.mods[0].id,t.id);
  const policy=P.compileCraftPolicy(C,strategy),step=P.policyRecipeStep(policy.stages.find(s=>s.kind==='add_target'),C,policy);
  assert.match(P.text(step.p),/Minion Skills/);
});

test('C03: the jewel policy acquires a lone non-essence target and obeys the two-per-side cap',()=>{
  const id=Object.keys(P.BASES).find(k=>P.BASES[k].name==='Ruby'),B=P.BASES[id],raw=B.mods.find(m=>!m.des&&!(m.ess||[]).length),t=P.flatten(raw,0);
  const C=P.planContext(B,[],[],[t],82,'rare','jewel'),trial=P.simTrial(C,S([t]),()=>rollFor(C,t),{trace:true});
  assert.equal(trial.ok,true);assert.equal(trial.terminalState.mods[0].id,t.id);assert.equal(C.cap,2);
});

test('C01: Greater/Perfect use minimum modifier levels 35/50 and require eligible item levels',()=>{
  const life=P.mod('2','5042'),at82=Object.fromEntries(P.methodOptions(A,life,[],82).map(o=>[o.key,o]));
  assert.equal(at82.gexalt.minLvl,35);assert.equal(at82.pexalt.minLvl,50);assert.ok(at82.pexalt.p<1);
  assert.equal(JSON.stringify(P.methodOptions(A,P.mod('2','5042',8),[],30).map(o=>o.key)),'["exalt"]');
});

test('C01: Perfect Exalt odds retain lower eligible tiers rather than using only T1 weights',()=>{
  const life=P.mod('2','5042'),pex=P.methodOptions(A,life,[],82).find(o=>o.key==='pexalt');
  const topOnly=life.tiers[0].weight/A.mods.filter(m=>m.type==='prefix'&&!m.des).reduce((s,m)=>s+m.tiers[0].weight,0);
  assert.ok(pex.p<topOnly);
});

test('C02: the method comparison includes directional Annuls and keeper recovery risk',()=>{
  const t=P.mod('2','5042',2),none=P.methodOptions(A,t,[],82,{k:0,cost:0})[0];
  const two=P.methodOptions(A,t,[],82,{k:2,cost:50}).find(o=>o.key===none.key);
  assert.ok(two.missCost>none.missCost);assert.ok(Math.abs(two.annuls-(1/two.p-1)*2)<1e-9);
});

test('1.0 Coronation omens steer Regal only in Standard and are charged',()=>{
  const keeper=P.mod('2','5049',3),target=P.mod('2','5042',3);
  const C=P.planContext(A,[keeper],[],[target],82,'magic','finish'); C.league='standard';
  const strategy=S([target],{regalSide:'prefix'}),policy=P.compileCraftPolicy(C,strategy);
  const regal=policy.stages.find(s=>s.kind==='regal');
  assert.equal(regal.side,'prefix');
  assert.deepEqual(JSON.parse(JSON.stringify(regal.ledger)),{'orb:regal':1,'omen:sin_coronation':1});
  assert.deepEqual([...policy.unavailableTools],[]);
  const trial=P.simTrial(C,strategy,()=>rollFor(C,target,'exalt'),{trace:true});
  assert.equal(trial.ok,true);assert.equal(trial.trace[0].kind,'regal');assert.equal(trial.trace[0].side,'prefix');
  assert.equal(trial.trace[0].ledger['omen:sin_coronation'],1);assert.equal(trial.trace[0].added.type,'prefix');
  assert.match(P.text(P.policyRecipeStep(regal,C,policy).p),/Omen of Sinistral Coronation/);

  C.league='challenge';
  const blocked=P.compileCraftPolicy(C,strategy);
  assert.deepEqual([...blocked.unavailableTools],['omen:sin_coronation']);
  const action=P.nextCraftAction(C,blocked,C.start,{});
  assert.equal(action.kind,'terminal');assert.equal(action.reason,'tool_unavailable_in_league');
});

test('1.0 candidate search offers Coronation only in Standard',()=>{
  const prefix=P.mod('2','5042',3),suffix=P.mod('2','5071',2);
  const C=P.planContext(A,[],[],[prefix,suffix],82,'normal','custom');
  C.league='challenge';
  assert.deepEqual([...new Set(P.candidateStrategies(C).map(s=>s.regalSide))],[null]);
  C.league='standard';
  assert.deepEqual([...new Set(P.candidateStrategies(C).map(s=>s.regalSide))].sort(),[null,'prefix','suffix'].sort());

  const keeper=P.mod('2','5049',3),target=P.mod('2','5724',2);
  const directed=P.planContext(A,[keeper],[],[target],82,'magic','finish'); directed.league='standard';
  const result=P.autoSimulate(directed,{screenN:400,finalN:1200,screenMs:0,finalMs:0,seed:41});
  assert.equal(result.best.S.regalSide,'prefix');
  assert.equal(result.best.counts['omen:sin_coronation'],1);
  assert.ok(result.finals.some(r=>r.S.regalSide===null&&r.qualified));

  directed.league='challenge';
  const challenge=P.autoSimulate(directed,{screenN:400,finalN:1200,screenMs:0,finalMs:0,seed:41});
  assert.equal(challenge.best.S.regalSide,null);
  assert.equal(challenge.best.counts['omen:sin_coronation'],undefined);
  assert.ok(challenge.finals.every(r=>r.S.regalSide===null));
});

test('C06: starter modifiers occupy slots and all unwanted ones are removed before a target add',()=>{
  const t=P.mod('2','5042',3),C=P.planContext(A,[],[],[t],82,'normal','custom');
  const r=P.runStrategy(C,S([t]),30,27,0,1,{trace:true});
  assert.ok(r.trials.every(t=>t.ok));
  assert.ok(r.trials.some(t=>t.trace.some(a=>a.kind==='annul')));
  for(const trial of r.trials){
    let before={mods:[]};
    for(const action of trial.trace){
      if(action.kind==='exalt')assert.ok(before.mods.every(m=>P.simSatisfies(m,t)),'an unwanted starter still occupied the item');
      before=action.state;
    }
    assert.ok(trial.terminalState.mods.every(m=>P.simSatisfies(m,t)));
  }
});

test('C07: the selected fracture branch locks one actual random modifier at four mods and is rendered as required when eligible',()=>{
  const keepers=['5042','5724','5725','5049'].map(id=>P.mod('2',id,3)),target=P.mod('2','5050',3);
  const C=P.planContext(A,keepers,[],[target],82,'rare','finish'),strategy=S(C.targets,{fracture:true});
  let calls=0;const trial=P.simTrial(C,strategy,()=>calls++===0?0:rollFor(C,target),{trace:true});
  assert.equal(trial.ok,true);assert.equal(trial.trace.filter(a=>a.kind==='fracture').length,1);
  assert.equal(trial.trace[0].state.mods.length,4);assert.equal(trial.trace[0].fractured,keepers[0].id);
  assert.equal(trial.terminalState.mods.filter(m=>m.fractured).length,1);
  const policy=P.compileCraftPolicy(C,strategy),step=P.policyRecipeStep(policy.stages.find(s=>s.kind==='fracture'),C,policy);
  assert.match(P.text(step.p),/required branch/);assert.doesNotMatch(step.h,/Optional/);
});

test('C04/C05: T1 Life has no invented Perfect Essence policy',()=>{
  const t=P.mod('2','5042'),C=P.planContext(A,[],[],[t],82,'normal','perfect');
  assert.ok(P.candidateStrategies(C).every(s=>!s.anchor&&!s.repl));
});

test('C05: Rare Hysteria swap is aimed at the single junk suffix and has the exact crafted result',()=>{
  const B=P.BASES['39'],junk=P.mod('39','5049',2),target=P.mod('39','5318',1),C=P.planContext(B,[],[junk],[target],82,'rare','finish');
  const trial=P.simTrial(C,S([target],{repl:target.id}),P.mulberry(3),{trace:true});
  assert.equal(trial.ok,true);assert.equal(trial.trace.length,1);
  assert.equal(trial.trace[0].ledger['omen:dex_cryst'],1);assert.equal(trial.trace[0].removed.id,junk.id);
  assert.equal(trial.terminalState.mods[0].ti,1);assert.equal(trial.terminalState.mods[0].crafted,true);
});

test('C05: a Rare item never receives a Magic-only essence',()=>{
  const t=P.mod('2','5042',3),C=P.planContext(A,[],[],[t],82,'rare','finish');
  const r=P.runStrategy(C,S([t],{anchor:t.id,anchorKind:'u'}),30,13,0,1,{trace:true});
  assert.ok(r.trials.every(t=>t.trace.every(a=>a.kind!=='essence_upgrade')));
  assert.equal(r.counts['ess:Essence of the Body'],undefined);
});

test('1.0 Fracturing: a desecrated keeper neither blocks nor counts, and is never the fractured modifier',()=>{
  const des=A.mods.find(m=>m.des&&m.type==='suffix'),target=P.mod('2','5050',3);
  const ordinary=['5042','5724','5725','5049'].map(id=>P.mod('2',id,3)),desKeeper=P.mod('2',des.id,0);
  assert.equal(desKeeper.des,true);
  // Four fracturable keepers plus one desecrated keeper: the fracture runs first and locks an ordinary keeper.
  const C=P.planContext(A,ordinary.concat([desKeeper]),[],[target],82,'rare','finish'),strategy=S([target],{fracture:true});
  for(const pick of [0,0.999]){
    let first=true;const trial=P.simTrial(C,strategy,()=>{ if(first){first=false;return pick;} return rollFor(C,target); },{trace:true});
    assert.equal(trial.trace[0].kind,'fracture',JSON.stringify(trial.trace.map(a=>a.kind)));
    assert.ok(ordinary.some(m=>m.id===trial.trace[0].fractured),'fractured '+trial.trace[0].fractured);
    assert.notEqual(trial.trace[0].fractured,desKeeper.id);
    assert.equal(trial.terminalState.mods.find(m=>m.id===desKeeper.id).fractured,false);
  }
  // Three fracturable keepers plus one desecrated keeper is not enough: no fracture is attempted.
  const C3=P.planContext(A,ordinary.slice(0,3).concat([desKeeper]),[],[target],82,'rare','finish');
  const t3=P.simTrial(C3,strategy,P.mulberry(5),{trace:true});
  assert.equal(t3.trace.filter(a=>a.kind==='fracture').length,0);
});
