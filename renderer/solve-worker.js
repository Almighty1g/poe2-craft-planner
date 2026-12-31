/* Works a craft out away from the page, so the window keeps responding while it thinks. It loads the same engine, solver and plan files
 * the page uses. The first message is a craft. While the search runs it says how far it is ({word}), and ends it when it is told to ({stop}): then what it had in hand
 * is the answer. After the plan the worker stays. It goes on playing the plan, to check what it costs ({checked}), works out a better lower limit where there can be one ({proved}), and answers what this plan does with
 * single items (planStepFor), without any new search, and runs practice on the plan's craft ({practice}: practiceCall, practice.js). The page ends it when the plan is dropped. */
importScripts("data.js","client-facts.js","craft-engine.js","craft-solver.js","plan-view.js","practice.js");
// (The solver core: the same results, sooner. Where it can't be loaded the JavaScript above does all of it.)
try{ importScripts("solver-core-wasm.js","solver-core.js"); }catch(e){}
let kept=null, search=null, practised=null, wanted=0, outline=null;      // kept: what it takes to answer for single items (planKeep); the page itself draws only the listed steps. practised: the plan as practice takes it (practicePlan). wanted: when practice last asked for something: the work behind the plan then stands still for a while, so that a click is not kept waiting.
const REST=1500;
onmessage=e=>{
  const {id,args,league,prices,options,ask,stop,practice}=e.data;
  try{
    if(stop){ if(search) search.stop(); return; }
    if(ask){ postMessage({id,answers:ask.map(item=>planStepFor(kept,item))}); return; }
    if(practice){
      wanted=Date.now(); if(practice.soon) return;      // (the player is about to: the pointer is on the button)
      if(practice.fn==="outline" && outline){ outline.then(answers=>postMessage({id,answers}),error=>postMessage({id,error:String(error&&error.message||error)})); return; }
      postMessage({id,answers:practiceCall(practised&&practised.C,practised,practice)}); return; }
    Object.assign(PRICES,prices);
    const [itemLvl,start,targets,des,mode,opts]=args.rest;
    const C=simCtx(BASES[args.base],itemLvl,start,targets,des,mode,opts);
    C.league=league; if(args.desTargets) C.desTargets=args.desTargets; if(args.plan) C.plan=args.plan;
    search=planDrive(planForPageWork(C,options),word=>postMessage({id,word}),100);
    search.done.then(({plan,sim,check,html})=>{
      const {solution,...shown}=plan;      // (plan.proof, what that limit is worked out from, is none of its data: it is not in here either)
      postMessage({id,solved:{plan:shown,sim,check,html}}); search=null; if(!plan.ok) return;
      // (From here on only what the plan does is needed, not what it could have done: that frees most of the memory.)
      plan.solution=solverSlim(solution); kept=planKeep(plan); practised=practicePlan(plan,kept);
      // (What takes longest to say of a plan is its approach: seconds, on a big craft. It is worked out first, in parts, so that practice can begin meanwhile. Its first part is the longest, so a player who is quick goes first.)
      outline=new Promise(go=>setTimeout(go,300)).then(()=>planDrive(practiceOutlineWork(practised),null,20,()=>wanted?wanted+300-Date.now():0).done); outline.catch(()=>{}).then(()=>
      planDrive(planAfterWork(plan,({checked,proved})=>{ if(checked) postMessage({id,checked}); else if(proved) postMessage({id,proved}); }),null,20,()=>wanted?wanted+REST-Date.now():0).done.catch(()=>{}));
    }).catch(error=>postMessage({id,error:String(error&&error.message||error)}));
  }catch(error){ postMessage({id,error:String(error&&error.message||error)}); }
};
