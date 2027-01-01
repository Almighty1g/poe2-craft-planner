/* Works a craft out away from the page, so the window keeps responding while it thinks. It loads the same engine, solver and plan files
 * the page uses. The first message is a craft. While the search runs it says how far it is ({word}), and ends it when it is told to ({stop}): then what it had in hand
 * is the answer. After the plan the worker stays. It goes on playing the plan, to check what it costs ({checked}), works out a better lower limit where there can be one ({proved}), and answers what this plan does with
 * single items (planStepFor), without any new search, and runs practice on the plan's craft ({practice}: practiceCall, practice.js). The page ends it when the plan is dropped.
 * For a craft with one item only it looks for a riskier plan behind the sure one ({risky}: planRiskWork, plan-view.js), and also where nothing is sure. Then ask and practice say which of the two they mean (risky: true). */
importScripts("data.js","client-facts.js","craft-engine.js","craft-solver.js","plan-view.js","practice.js");
// (The solver core: the same results, sooner. Where it can't be loaded the JavaScript above does all of it.)
try{ importScripts("solver-core-wasm.js","solver-core.js"); }catch(e){}
let search=null, wanted=0;      // wanted: when practice last asked for something: the work behind the plan then stands still for a while, so that a click is not kept waiting.
const REST=1500, plans={sure:{},risky:{}};      // of the plan and of the riskier one, kept: what it takes to answer for single items (planKeep); the page itself draws only the listed steps. practised: the plan as practice takes it (practicePlan). outline: its approach, once somebody works it out.
const keep=(which,plan,solution)=>{ plan.solution=solverSlim(solution); const kept=planKeep(plan); Object.assign(plans[which],{kept,practised:practicePlan(plan,kept)}); };
// (What takes longest to say of a plan is its approach: seconds, on a big craft. It is worked out in parts, so that practice can go on meanwhile.)
const outlineOf=of=>of.outline||(of.outline=planDrive(practiceOutlineWork(of.practised),null,20,()=>wanted?wanted+300-Date.now():0).done);
onmessage=e=>{
  const {id,args,league,prices,options,ask,stop,practice,risky}=e.data, of=plans[risky?"risky":"sure"];
  try{
    if(stop){ if(search) search.stop(); return; }
    if(ask){ postMessage({id,answers:ask.map(item=>planStepFor(of.kept,item))}); return; }
    if(practice){
      wanted=Date.now(); if(practice.soon) return;      // (the player is about to: the pointer is on the button)
      if(practice.fn==="outline" && of.practised){ outlineOf(of).then(answers=>postMessage({id,answers}),error=>postMessage({id,error:String(error&&error.message||error)})); return; }
      postMessage({id,answers:practiceCall(of.practised&&of.practised.C,of.practised,practice)}); return; }
    Object.assign(PRICES,prices);
    const [itemLvl,start,targets,des,mode,opts]=args.rest;
    const C=simCtx(BASES[args.base],itemLvl,start,targets,des,mode,opts);
    C.league=league; if(args.desTargets) C.desTargets=args.desTargets; if(args.plan) C.plan=args.plan;
    search=planDrive(planForPageWork(C,options),word=>postMessage({id,word}),100);
    search.done.then(({plan,sim,check,html})=>{
      const {solution,...shown}=plan, one=!!plan.gamble, rest=()=>wanted?wanted+REST-Date.now():0;      // (plan.proof and plan.gamble, what a limit and a riskier plan are worked out from, are none of its data: they are not in here either)
      postMessage({id,solved:{plan:shown,sim,check,html,...(one?{risky:true}:{})}}); search=null; if(!plan.ok && !one) return;
      // (From here on only what the plan does is needed, not what it could have done: that frees most of the memory. What a riskier plan takes goes when that is done.)
      if(plan.ok) keep("sure",plan,solution); else delete plan.solution;
      // With one item only the riskier plan comes first: it is a question to the player, and the sooner it is asked the better. (Before all of it a moment for a player who is quick: a first part is the longest.)
      const soon=new Promise(go=>setTimeout(go,300)), risk=!one?soon:soon.then(()=>planDrive(planRiskWork(plan),null,20,rest).done).then(got=>{ if(!got.plan) return void postMessage({id,risky:got}); const {solution,...shown}=got.plan; keep("risky",got.plan,solution); postMessage({id,risky:{plan:shown,sim:got.sim,check:got.check}}); }).catch(()=>postMessage({id,risky:{none:"error"}}));
      if(plan.ok) risk.then(()=>outlineOf(plans.sure)).catch(()=>{}).then(()=>
      planDrive(planAfterWork(plan,({checked,proved})=>{ if(checked) postMessage({id,checked}); else if(proved) postMessage({id,proved}); }),null,20,rest).done.catch(()=>{}));
    }).catch(error=>postMessage({id,error:String(error&&error.message||error)}));
  }catch(error){ postMessage({id,error:String(error&&error.message||error)}); }
};
