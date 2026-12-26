/* Works a craft out away from the page, so the window keeps responding while it thinks.
 * It loads the same engine, solver and plan files the page uses and answers one request per message. */
importScripts("data.js","client-facts.js","craft-engine.js","craft-solver.js","plan-view.js");
onmessage=e=>{
  const {id,args,league,prices,options}=e.data;
  try{
    Object.assign(PRICES,prices);
    const [itemLvl,start,targets,des,mode,opts]=args.rest;
    const C=simCtx(BASES[args.base],itemLvl,start,targets,des,mode,opts);
    C.league=league; if(args.desTargets) C.desTargets=args.desTargets; if(args.plan) C.plan=args.plan;
    const {plan,sim,check,html}=planForPage(C,options);
    delete plan.solution;   // the full table of positions stays here; the page draws only the listed steps
    postMessage({id,solved:{plan,sim,check,html}});
  }catch(error){ postMessage({id,error:String(error&&error.message||error)}); }
};
