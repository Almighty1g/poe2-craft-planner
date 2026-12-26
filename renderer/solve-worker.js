/* Works a craft out away from the page, so the window keeps responding while it thinks. It loads the same engine, solver and plan files
 * the page uses. The first message is a craft and gets the plan (runes: false for one without the runes that it only may use, see
 * planCheaper); after that the worker stays, and answers what this plan does with single items (planStepFor), without any new search.
 * The page ends it when the plan is dropped. */
importScripts("data.js","client-facts.js","craft-engine.js","craft-solver.js","plan-view.js");
let kept=null;      // what it takes to answer for single items (planKeep); the page itself draws only the listed steps
onmessage=e=>{
  const {id,args,league,prices,options,runes,ask}=e.data;
  try{
    if(ask){ postMessage({id,answers:ask.map(item=>planStepFor(kept,item))}); return; }
    Object.assign(PRICES,prices);
    const [itemLvl,start,targets,des,mode,opts]=args.rest;
    const C=simCtx(BASES[args.base],itemLvl,start,targets,des,mode,opts);
    C.league=league; if(args.desTargets) C.desTargets=args.desTargets; if(args.plan) C.plan=args.plan; if(runes===false) C.runes=null;
    const {plan,sim,check,html}=planSolved(C,options), {solution,...shown}=plan;
    postMessage({id,solved:{plan:shown,sim,check,html}}); kept=plan.ok?planKeep(plan):null;
  }catch(error){ postMessage({id,error:String(error&&error.message||error)}); }
};
