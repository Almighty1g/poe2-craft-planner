'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const {load}=require('./harness.cjs');
const close=(a,b)=>assert.ok(Math.abs(a-b)<Math.max(1e-7,Math.abs(b)*1e-10),`${a} vs ${b}`);
function fixture(base='2'){
  const P=load(),B=P.BASES[base];
  const strategy=targets=>({anchor:null,repl:null,orbFor:Object.fromEntries(targets.map(t=>[t.id,'gexalt'])),order:targets.map(t=>t.id),fracture:false,label:'Directed test policy'});
  return {P,B,strategy};
}
function shown(html){const match=/<b>~([\d,.]+) ex<\/b>/.exec(html);assert.ok(match,'a qualified result must have an estimate');return +match[1].replace(/,/g,'');}

for(const [name,ids] of [['one target',['5071']],['several targets',['5042','5724','5034']]]){
  test(`C12: ${name} recipe and shopping ledger equal the completed-trial simulation mean`,()=>{
    const {P,B,strategy}=fixture(),targets=ids.map(id=>P.mod('2',id,Math.min(3,B.mods.find(m=>m.id===id).tiers.length-1)));
    const C=P.planContext(B,[],[],targets,82,'normal','custom');
    const r=P.runStrategy(C,strategy(targets),100,19,0,10);
    assert.ok(r.qualified);
    const html=P.buildPolicyPlan(C,r),ledger=P.state().craftTally;
    close(P.ledgerPrice(ledger),r.mean);
    assert.ok(Math.abs(shown(html)-r.mean)<=1);
    assert.deepEqual(JSON.parse(JSON.stringify(ledger)),JSON.parse(JSON.stringify(r.counts)));
  });
}

test('R02: currency quantities are independently priced, with no analytic keeper-recovery shortcut',()=>{
  const {P,B,strategy}=fixture();
  const keep=P.mod('2','5042',3),target=P.mod('2','5724',2);
  const C=P.planContext(B,[keep],[],[target],82,'rare','finish');
  const r=P.runStrategy(C,strategy(C.targets),300,21,0,10,{trace:true});
  assert.ok(r.qualified);P.buildPolicyPlan(C,r);
  const prices={'orb:annul':220,'omen:sin_annul':2,'orb:gexalt':4.5,'omen:sin_exalt':2};
  const priced=Object.entries(P.state().craftTally).reduce((sum,[key,qty])=>{assert.ok(key in prices,key);return sum+prices[key]*qty;},0);
  close(priced,r.mean);
  assert.ok(r.trials.some(t=>t.trace.some(a=>a.removed&&a.removed.id===keep.id)),'the scenario must exercise keeper loss');
});

test('cost statistics and quantities use exactly the same completed-trial population',()=>{
  const {P,B,strategy}=fixture(),target=P.mod('2','5042',2),C=P.planContext(B,[],[],[target],82,'rare','finish');
  const r=P.runStrategy(C,strategy([target]),500,8,0,10,{trace:true,maxActions:40});
  const completed=r.trials.filter(t=>t.ok),unfinished=r.trials.filter(t=>!t.ok);
  assert.ok(completed.length>0&&unfinished.length>0,'must include both outcomes');
  close(r.mean,completed.reduce((s,t)=>s+t.cost,0)/completed.length);
  close(r.excludedCost,unfinished.reduce((s,t)=>s+t.cost,0));
  close(P.ledgerPrice(r.counts),r.mean);
  const costs=completed.map(t=>t.cost).sort((a,b)=>a-b);
  assert.equal(r.median,costs[Math.floor(costs.length*.5)]);
  assert.equal(r.p90,costs[Math.floor(costs.length*.9)]);
  assert.equal(r.perSuccess,r.mean,'compatibility alias must not divide all spend by successes');
  assert.doesNotMatch(P.buildPolicyPlan(C,r),/<b>~/,'an unqualified result is not a recommendation');
});

test('live prices drive the identical action ledger and displayed estimate',()=>{
  const {P,B,strategy}=fixture(),target=P.mod('2','5042',3);
  Object.assign(P.PRICES,{loaded:true,byName:{'Greater Exalted Orb':17,'Orb of Annulment':31,'Omen of Sinistral Exaltation':5,'Omen of Sinistral Annulment':7}});
  const C=P.planContext(B,[],[],[target],82,'rare','finish'),r=P.runStrategy(C,strategy([target]),100,7,0,10);
  P.buildPolicyPlan(C,r);close(P.ledgerPrice(P.state().craftTally),r.mean);
  const q=r.counts;
  close(r.mean,(q['orb:gexalt']||0)*17+(q['orb:annul']||0)*31+(q['omen:sin_exalt']||0)*5+(q['omen:sin_annul']||0)*7);
});

test('optional Divines, Sanctification and corruption have no invented completion allowance',()=>{
  const {P,B,strategy}=fixture(),target=P.mod('2','5042',3),C=P.planContext(B,[],[],[target],82,'rare','finish');
  const r=P.runStrategy(C,strategy([target]),100,4,0,10),html=P.buildPolicyPlan(C,r),ledger=P.state().craftTally;
  for(const key of ['orb:divine','orb:vaal','omen:sanctify','orb:hinekora'])assert.equal(ledger[key],undefined);
  assert.match(P.text(html),/no fixed number guarantees perfect values/);
  assert.match(P.text(html),/Optional.*excluded/);
});

test('one new desecration attempt is separate from ordinary costs and never a finished-item total',()=>{
  const {P,B,strategy}=fixture(),keep=P.mod('2','5042',3),des=P.mod('2','5862');
  const C=P.planContext(B,[keep],[],[des],82,'rare','finish'),r=P.runStrategy(C,strategy(C.targets),100,3,0,10);
  assert.equal(r.ok,0);assert.equal(r.conditional,100);assert.equal(r.mean,0);
  const html=P.buildPolicyPlan(C,r),ledger=P.state().craftTally;
  for(const key of ['bone:Preserved Collarbone','omen:ab_echoes','omen:om_liege','omen:sin_necro'])assert.equal(ledger[key],1,key);
  assert.match(P.text(html),/full craft total unknown/);
  assert.equal(shown(html),P.ledgerPrice(ledger));
});

test('C12: directional Annulment omen is included in the method comparison heuristic',()=>{
  const {P,B}=fixture();assert.ok(P.methodOptions(B,P.mod('2','5042',2),[],82)[0].missCost>220);
});
