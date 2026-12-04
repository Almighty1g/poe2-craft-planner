'use strict';
// Keeps the PR #6 scenarios, now checked against actual transitions and the rendered shared policy.
const test=require('node:test'),assert=require('node:assert/strict');
const P=require('./harness.cjs').load(),A=P.BASES['2'],B=P.BASES['39'];
const S=(targets,extra={})=>Object.assign({anchor:null,repl:null,orbFor:Object.fromEntries(targets.map(t=>[t.id,'gexalt'])),order:targets.map(t=>t.id),fracture:false,label:'Verification policy'},extra);

test('R01: cleanup of two junk mods happens before the final essence swap and no later cleanup is fabricated',()=>{
  const target=P.mod('39','5318',1),junk=['5042','5080'].map(id=>P.mod('39',id));
  const C=P.planContext(B,[],junk,[target],82,'rare','finish'),r=P.runStrategy(C,S([target],{repl:target.id}),100,5,0,10,{trace:true});
  assert.equal(r.ok,100);
  for(const trial of r.trials){const swap=trial.trace.findIndex(a=>a.kind==='essence_replace');assert.ok(swap>0);assert.equal(swap,trial.trace.length-1);assert.ok(trial.terminalState.mods.some(m=>P.simSatisfies(m,target)));}
  assert.match(P.text(P.buildPolicyPlan(C,r)),/If later additions miss on that side, their Annulments can remove this modifier/);
});

test('R04: a lost desecrated keeper ends the trial unresolved and is never restored by one paid bone',()=>{
  const keeper=P.mod('2','5862'),junk=P.mod('2','5724'),C=P.planContext(A,[keeper],[junk],[],82,'rare','finish');
  const trial=P.simTrial(C,S([]),()=>0,{trace:true});
  assert.equal(trial.ok,false);assert.equal(trial.status,'unresolved');assert.equal(trial.reason,'lost_desecrated_keeper');
  assert.equal(trial.counts['bone:Preserved Collarbone'],undefined);assert.ok(!trial.terminalState.mods.some(m=>m.id===keeper.id));
});

test('R05: ordinary junk cleanup charges its actual pulls and has no unselected fracture',()=>{
  const keep=P.mod('2','5042',3),junk=['5724','5725'].map(id=>P.mod('2',id,3)),C=P.planContext(A,[keep],junk,[],82,'rare','finish');
  const r=P.runStrategy(C,S(C.targets),500,9,0,10,{trace:true});
  assert.ok(r.qualified);P.buildPolicyPlan(C,r);assert.equal(P.state().craftTally['orb:fracture'],undefined);
  assert.ok(r.trials.some(t=>t.trace.some(a=>a.removed&&a.removed.id===keep.id)));
  for(const trial of r.trials.filter(t=>t.ok))assert.ok(trial.terminalState.mods.every(m=>m.id===keep.id));
});

test('R06: Magic-to-Rare Hysteria recipe, sampled actions and shopping ledger stay on the same policy',()=>{
  const junk=P.mod('39','5049',2),target=P.mod('39','5318',1),C=P.planContext(B,[],[junk],[target],82,'magic','finish');
  const r=P.runStrategy(C,S([target],{repl:target.id}),300,17,0,10,{trace:true});
  assert.ok(r.qualified);assert.equal(r.counts['orb:regal'],1);assert.ok(r.counts['ess:Essence of Hysteria']>0);
  const html=P.buildPolicyPlan(C,r),text=P.text(html),stages=[...html.matchAll(/data-policy-stage="([^"]+)"/g)].map(m=>m[1]);
  assert.ok(stages.indexOf('regal')<stages.indexOf('essence_swap'));
  assert.match(text,/Essence of Hysteria/);assert.match(text,/actual affix side/);
  assert.equal(P.state().craftTally['ess:Essence of Hysteria'],r.counts['ess:Essence of Hysteria']);
  assert.ok(Math.abs(P.ledgerPrice(P.state().craftTally)-r.mean)<1e-7);
  for(const trial of r.trials.filter(t=>t.ok))for(const action of trial.trace)assert.ok(stages.includes(action.stageId),`${action.stageId} missing from recipe`);
});

test('A03: an already present modifier or group cannot be rolled twice',()=>{
  const life=P.mod('2','5042');assert.equal(P.methodOptions(A,life,[life],82).length,0);
  assert.equal(P.legalAdd({rarity:'rare',mods:[P.sMod(life,0)]},life,3),false);
});

test('R07: desecration-only Finish retains Life and has one targeted attempt, no invented full success',()=>{
  const keep=P.mod('2','5042',3),target=P.mod('2','5862'),C=P.planContext(A,[keep],[],[target],82,'rare','finish');
  const res=P.autoSimulate(C,{screenN:20,finalN:100,screenMs:0,finalMs:0,seed:7});
  assert.equal(res.best,null);assert.ok(res.bestConditional);assert.equal(res.bestConditional.ok,0);
  const html=P.buildPolicyPlan(C,res.bestConditional);assert.match(P.text(html),/Omen of Sinistral Necromancy/);
  assert.equal(P.state().craftTally['omen:ab_echoes'],1);assert.equal(P.state().craftTally['omen:sin_necro'],1);
  assert.match(P.text(html),/full craft total unknown/);assert.doesNotMatch(P.text(html),/start.*clean white/i);
});

test('R07: the policy omits Necromancy when the opposite side is full',()=>{
  const keepers=['5049','5050','5055'].map(id=>P.mod('2',id,2)),C=P.planContext(A,keepers,[],[P.mod('2','5862')],82,'rare','finish');
  const r=P.runStrategy(C,S(C.targets),100,7,0,10);P.buildPolicyPlan(C,r);assert.equal(P.state().craftTally['omen:sin_necro'],undefined);
});

test('A05: no legacy Homogenising Exaltation action is recommended or charged',()=>{
  const target=P.mod('2','5724',2),C=P.planContext(A,[],[],[target],82,'rare','finish'),r=P.runStrategy(C,S([target]),100,9,0,10,{trace:true});
  const html=P.buildPolicyPlan(C,r);assert.doesNotMatch(P.text(html),/Homogenising Exaltation/);assert.equal(P.state().craftTally['omen:homog_exalt'],undefined);
  assert.ok(r.trials.every(t=>t.trace.every(a=>!a.ledger['omen:homog_exalt'])));
});
