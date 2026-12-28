/* The solving of a finished graph in Rust (solver-core/, as WebAssembly in solver-core-wasm.js), in the place of solverRoundsWork and solverSafePlacesWork. It does the same
 * arithmetic in the same order, so costs, steps and rounds are the same to the last bit (tests/solver-core.test.cjs). Where it can't be loaded, or anything fails in it, the JavaScript does the work.
 *
 * Memory. A graph can take gigabytes, so there are never two of a large one: its blocks move into the module's memory one after another, and those of the graph (SolverFlat) are views on them from
 * then on. The memory belongs to the graph and goes when the graph goes, as arrays do. (A WebAssembly memory can't get smaller. What the solving kept in it for itself is used
 * again by the next solving of the same graph.) Small graphs are copied into one module that all of them share. */
(()=>{
  const HOME=200000, KEEP=64*2**20, PAGE=65536, STEPS=2**SOLVER_STEPS, RESULTS=2**SOLVER_RESULTS, STEP_BYTES=12*STEPS, RESULT_BYTES=4*RESULTS, CHUNK=64*2**20;
  const LISTS={from:0,count:1,moreFrom:2,moreCount:3,p:4,done:5,safe:6,through:7,first:8,kind:9,skip:10,had:11,upper:12,cost:13,real:14,given:15};
  const NO_ROOM=Symbol("no room in the module"), homes=new WeakMap(); let shared=null, module=null;
  // most: how many pages of 64 KB a module's memory may get (4 GB is the most there can be). used: how many solvings went through a module, moved: how many graphs have their home in one, failed: how often the JavaScript had to do it after all.
  // clock: set by who measures; then spent says how long it took to bring the graphs over, to work, and to bring the answers back.
  const core={most:65536,home:HOME,used:0,moved:0,failed:0,why:null,clock:null,spent:{over:0,work:0,back:0},rounds:roundsWork,safe:safeWork};
  class Module{
    constructor(home){
      this.home=home; this.busy=false; this.dead=false; this.room=null; this.steps=[]; this.results=[]; this.memory=new WebAssembly.Memory({initial:Math.min(32,core.most),maximum:core.most}); this.seen=this.memory.buffer;
      this.x=new WebAssembly.Instance(module,{env:{memory:this.memory},page:{now:()=>this.now(),take:n=>{ try{ this.room(n); return 1; }catch(e){ if(e!==SOLVER_FULL) throw e; return 0; } }}}).exports;
    }
    // The numbers that stand there. (Whenever the memory grows, all views on it end: so they are made when they are needed, and those of the graph by look.)
    view(Kind,at,n){ return new Kind(this.memory.buffer,at,n); }
    put(name,Kind,list,n=list.length){ const at=this.x.list(LISTS[name],n)>>>0; if(!n) return; if(!at) throw NO_ROOM; const to=this.view(Kind,at,n); to.set(list.length===n?list:list.subarray(0,n)); }
    stepViews(at,n=STEPS){ return {at:this.view(Uint32Array,at,n),row:this.view(Uint32Array,at+4*STEPS,n),n:this.view(Uint16Array,at+8*STEPS,n),m:this.view(Uint16Array,at+10*STEPS,n)}; }
    // The steps and results of the graph: all that is not here yet.
    fill(flat){
      const {blocks,to}=flat, mine=a=>this.home && a.buffer===this.memory.buffer; let grew=false, left=0, room=0;
      if(this.home){ for(const B of blocks) if(B && B.at.length && !mine(B.at)) left+=STEP_BYTES+16; for(const T of to) if(T && T.length && !mine(T)) left+=RESULT_BYTES+16; } const next=n=>{ if(!this.home) return; if(room<n){ room=Math.min(CHUNK,left); this.x.reserve(room); } room-=n+16; left-=n+16; };
      for(let b=0;b<blocks.length;b++){
        const B=blocks[b]; if(!B || mine(B.at) || this.home && !B.at.length) continue; next(STEP_BYTES); const at=this.x.steps(b)>>>0; if(!at) throw NO_ROOM; const n=this.home?STEPS:Math.min(STEPS,flat.steps-b*STEPS); if(!(n>0)) continue; const views=this.stepViews(at,n);
        for(const k of ["at","row","n","m"]){ views[k].set(n<STEPS?B[k].subarray(0,n):B[k]); if(this.home) B[k]=views[k]; } if(this.home){ this.steps[b]=at; grew=true; } }
      for(let c=0;c<to.length;c++){
        const T=to[c]; if(!T || mine(T) || this.home && !T.length) continue; next(RESULT_BYTES); const at=this.x.results(c)>>>0; if(!at) throw NO_ROOM; const n=this.home?RESULTS:Math.min(RESULTS,flat.results-c*RESULTS); if(!(n>0)) continue; const view=this.view(Int32Array,at,n);
        view.set(n<RESULTS?T.subarray(0,n):T); if(this.home){ to[c]=view; this.results[c]=at; grew=true; } }
      if(grew) this.look(flat,true);
    }
    // The graph's views again, where the memory has grown. (Their length is 0 then.)
    look(flat,must){
      const {buffer}=this.memory; if(!this.home || buffer===this.seen && !must) return; this.seen=buffer; const {blocks,to}=flat;
      for(let b=0;b<blocks.length;b++) if(this.steps[b] && blocks[b] && !blocks[b].at.length) Object.assign(blocks[b],this.stepViews(this.steps[b]));
      for(let c=0;c<to.length;c++) if(this.results[c] && to[c] && !to[c].length) to[c]=this.view(Int32Array,this.results[c],RESULTS);
    }
  }
  // The module for a graph: its own, or the one for small ones.
  const moduleFor=flat=>{
    const own=homes.get(flat); if(own) return own.dead||own.busy?null:own;
    if(flat.steps>=core.home){ if(flat.blocks.length*STEP_BYTES+flat.to.length*RESULT_BYTES+100*flat.places>0.95*PAGE*core.most) return null; const M=new Module(true); homes.set(flat,M); core.moved++; return M; }
    if(!shared || shared.dead || shared.busy) shared=new Module(false); return shared;
  };
  // Does the work of one call in a module: begin(M) fills it and starts, read(M) takes the answer out. Nothing of it: null, and then the JavaScript has to do it.
  const timed=(what,f)=>{ if(!core.clock) return f(); const t=core.clock(), got=f(); core.spent[what]+=core.clock()-t; return got; };
  function* work(flat,room,now,begin,read,ask,count){
    let M=null, stopped=false; try{ M=moduleFor(flat); }catch(e){ core.why=e; } if(!M){ core.failed++; return null; } M.busy=true; M.room=room; M.now=now;
    try{
      timed("over",()=>{ M.fill(flat); begin(M); }); let got=null;
      for(;;){
        const s=timed("work",()=>M.x.go()); if(s===0){ got=timed("back",()=>read(M)); break; } if(s===3) throw SOLVER_STOP; if(s===4) throw SOLVER_FULL; if(s===5) throw SOLVER_SPENT; if(s===2){ ask(M); continue; }
        const round=M.x.round(); M.look(flat); try{ yield round?{what:"solve",round}:{what:"solve"}; }catch(e){ if(e!==SOLVER_STOP) throw e; stopped=true; M.x.stop(); }
      }
      core.used++; return got;
    }catch(e){
      if(e===SOLVER_STOP || e===SOLVER_FULL || e===SOLVER_SPENT) throw e; if(e!==NO_ROOM && !(e instanceof WebAssembly.RuntimeError) && !(e instanceof RangeError)){ M.dead=true; throw e; }
      M.dead=true; core.failed++; core.why=e; if(stopped) throw SOLVER_STOP; return null;
    }finally{
      if(count && !M.dead) count(M.x.worked()); M.busy=false; M.room=M.now=null; if(!M.dead) try{ M.x.clear(); }catch(e){ M.dead=true; } M.look(flat); if(M===shared && (M.dead || M.memory.buffer.byteLength>KEEP)) shared=null;
    }
  }
  function* roundsWork(G,priceOf,opts,take){
    const asked=opts||{}, {flat,done,safe,through,menu,gone,first}=G, N=flat.places, more=G.more||null;
    if(asked.trace) return yield* solverRoundsWork(G,priceOf,opts,take);
    let mine=0; const {trueCost,floored,cost}=solverStepCosts(menu,priceOf||G.C.p), clock=asked.now||Date.now, began=clock(), number=x=>x==null?NaN:x, tally=asked.work||{done:0,most:Infinity}, had=tally.done;
    const got=yield* work(flat,n=>{ take(n); mine+=n; },()=>clock(),M=>{
      M.put("from",Uint32Array,flat.from,N); M.put("count",Uint16Array,flat.count,N); if(more){ M.put("moreFrom",Uint32Array,lengthened(more.from,N)); M.put("moreCount",Uint16Array,lengthened(more.count,N)); }
      M.put("p",Float64Array,flat.p,flat.held); M.put("done",Uint8Array,done); M.put("safe",Uint8Array,safe); M.put("through",Uint8Array,through); if(first) M.put("first",Uint32Array,first); M.put("kind",Uint8Array,menu.map((a,m)=>(gone && gone[m]?1:0)|(a.kind==="reveal"?2:0)));
      if(asked.skip && asked.skip.size) M.put("skip",Uint32Array,Uint32Array.from(asked.skip).sort()); if(asked.from && asked.from.flat===flat) M.put("had",Uint32Array,asked.from.taken); if(asked.upper) M.put("upper",Float64Array,asked.upper); M.put("cost",Float64Array,cost); M.put("real",Float64Array,trueCost);
      M.x.begin_rounds(N,flat.blocks.length,G.start,G.base?1:0,floored?1:0,G.M.des?1:0,began,asked.maxMs>0?asked.maxMs:0,number(asked.grace),number(asked.more),asked.passes==null?1:asked.passes,asked.maxRounds||200,had,tally.most);
    },M=>{ const {got}=M.x, end=got(5); return {V:M.view(Float64Array,got(0)>>>0,N).slice(),taken:M.view(Uint32Array,got(1)>>>0,N).slice(),rounds:got(2),converged:got(3)===1,found:got(4)===1,end}; },
    M=>{ const pairs=M.view(Uint32Array,M.x.asked(1)>>>0,2*M.x.asked(0)), hidden=solverUnrevealed(G); for(let k=0;k<pairs.length;k+=2) if(!hidden(pairs[k])) pairs[k+1]=SOLVER_NONE; },done=>{ tally.done=done; });
    if(!got){ take(-mine); return yield* solverRoundsWork(G,priceOf,opts,take); }
    const {V,taken,rounds,converged,found,end}=got; return Object.assign(Object.create(Object.getPrototypeOf(G)),G,{taken,choice:solverChoice(G,taken),V,cost:trueCost,certain:found && !!safe[G.start] && V[G.start]<Infinity,expected:V[G.start],rounds,converged,trace:null,work:tally.done-had,...(end===3?{spent:true}:end===2?{full:true}:end===1?{stopped:true}:{})});
  }
  // (A list that ends before the last place: nothing for those behind it.)
  const lengthened=(list,n)=>{ if(list.length>=n) return list.subarray(0,n); const long=new list.constructor(n); long.set(list); return long; };
  function* safeWork(flat,done,given,gone,down,more){
    const N=flat.places; let most=0; if(gone) most=gone.length; else for(const B of flat.blocks) if(B) most=2**15;
    const got=yield* work(flat,()=>{},()=>0,M=>{
      M.put("from",Uint32Array,flat.from,N); M.put("count",Uint16Array,flat.count,N); if(more){ M.put("moreFrom",Uint32Array,lengthened(more.from,N)); M.put("moreCount",Uint16Array,lengthened(more.count,N)); }
      M.put("done",Uint8Array,done); M.put("kind",Uint8Array,gone?Uint8Array.from(gone,g=>g?1:0):new Uint8Array(most)); if(given) M.put("given",Uint8Array,given); M.x.begin_safe(N,down?1:0);
    },M=>({safe:M.view(Uint8Array,M.x.got(0)>>>0,N).slice(),first:M.view(Uint32Array,M.x.got(1)>>>0,N).slice()}));
    return got||(yield* solverSafePlacesWork(flat,done,given,gone,down,more));
  }
  try{
    const text=atob(SOLVER_CORE_WASM), bytes=new Uint8Array(text.length); for(let k=0;k<bytes.length;k++) bytes[k]=text.charCodeAt(k); module=new WebAssembly.Module(bytes); shared=new Module(false); solverCore=core;
  }catch(e){ solverCore=null; }
})();
