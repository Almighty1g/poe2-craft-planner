/* Reads the text of an item, as the game copies it with Ctrl+C. Loaded after craft-engine.js. No DOM access.
 * Since patch 0.5 that text has a line in braces before every modifier, with its side, its tier and what kind it is, and the
 * range of the roll behind each number:
 *   { Fractured Crafted Prefix Modifier "Incanter's" (Tier: 3) — Damage, Caster }
 *   88(75-89)% increased Spell Damage
 * Older copies have the bare lines, "88% increased Spell Damage (crafted)". Both are read; what a text leaves open stays open. */

// The lines of the two runes that a plan can socket, in the game's words.
const RUNE_LINES={serles:/^\+1 Suffix Modifier allowed$/i,astrids:/^Can have 1 additional Crafted Modifier$/i};
// Lines that are no modifier of the item.
const READ_META=/^(?:Item Class:|Rarity:|Item Level:|Requires:|Requirements:?$|Level:|Str:|Dex:|Int:|Strength:|Dexterity:|Intelligence:|Quality\b[^:]*:|Armour:|Evasion Rating:|Energy Shield:|Runic Ward:|Block chance:|(?:Physical|Elemental|Fire|Cold|Lightning|Chaos) Damage:|Critical Hit Chance:|Attacks per Second:|Reload Time:|Spirit:|Radius:|Limited to:|Sockets:|Rune Sockets:|Stack Size:|Grants Skill:|(?:Twice )?Corrupted$|Sanctified$|Mirrored$|Unidentified$|Fractured Item$|Split$|Unmodifiable$|Note:|Right click|Shift click|Place into)/i;
const READ_GRADE=/^(Greater |Perfect |Upgrading )?Forgemark\b/i;
// A Bloodmark has the name that the client's table gives the mark of its vial: "Bloodmarked by Rithva" (CLIENT_FACTS.bloodvials, mark;
// the notes of patch 1.0.1 call it 'the "Bloodmarked by Komaki" Forgemark'). No copied item with one has been seen: the line is
// taken to stand where a Forgemark's does. -> the vial's name, or null.
function readBloodmark(line){
  const said=String(line).replace(/\[(?:[^\]|]*\|)?([^\]]*)\]/g,"$1").trim().toLowerCase(), vials=CLIENT_FACTS.bloodvials||{};
  return Object.keys(vials).find(v=>vials[v].mark && said.startsWith(vials[v].mark.toLowerCase()))||null;
}
// The quality of a ring or amulet, "Quality (Life Modifiers): +20% (augmented)": the thirteen kinds by the word that the game's own
// table has for each -> the kind of catalyst in the engine's list (CATALYSTS).
const READ_QUALITY={life:"life",mana:"mana",defence:"defences",physical:"physical",fire:"fire",cold:"cold",lightning:"lightning",chaos:"chaos",attack:"attack",caster:"caster",speed:"speed",attribute:"attribute",minion:"minion"};

// An item's text taken apart. mods: one entry per modifier, {lines, text, side, tier, crafted, fractured, desecrated} and, where it is
// no ordinary one, unrevealed or mark (the grade of a Forgemark; "blood" for a Bloodmark, with vial: the Bloodvial it is of). told: the
// text says of each what it is (the new format). row: the place of a bare line in the text, so that lines that follow each other are known.
// The longest text that is read as an item. A copied item has a few thousand characters at most; a text far beyond that is no item,
// and it is refused before any of it is read (readTooLong; the item then comes back empty, with tooLong).
const READ_MOST=20000;
function readTooLong(text){ return String(text==null?"":text).length>READ_MOST; }
function readItem(text){
  const tooLong=readTooLong(text); if(tooLong) text="";
  const raw=String(text).replace(/[\u200b\ufeff]/g,"").split(/\r?\n/).map(l=>l.trim()).filter(Boolean), has=re=>raw.some(l=>re.test(l)), told=has(/^\{.*\b(?:Prefix|Suffix) Modifier\b.*\}$/);
  const head=re=>{ const l=raw.find(l=>re.test(l)); return l?l.replace(re,"").trim():null; }, ruled=l=>/^[-─]+$/.test(l), level=head(/^Item Level:\s*(?=\d)/i), top=raw.findIndex(ruled), first=raw.findIndex(l=>/^Rarity:/i.test(l));
  // Full item headers come before the item level. A fragment without them is taken as modifier lines.
  const at=raw.findIndex(l=>/^Item Level:\s*\d/i.test(l)), from=at>=0?at+1:first>=0?first+3:0, mods=[], runes=[], allowed={}; let open=null, unknownRune=false;
  for(const [row,line] of raw.slice(from).entries()){
    const brace=/^\{\s*(.*?)\s*\}$/.exec(line);
    if(ruled(line)){ open=null; continue; }
    if(brace){
      const words=brace[1].split(" — ")[0], side=(/\b(Prefix|Suffix) Modifier\b/.exec(words)||[])[1], kind=words.split(/\b(?:Prefix|Suffix) Modifier\b/)[0];
      // (" — 20% Increased" at the end: the item's quality acts on this modifier, by that much. The numbers under it are the roll without it.)
      open=side?{lines:[],side:side.toLowerCase(),tier:+(/\bTier: (\d+)/.exec(words)||[])[1]||null,crafted:/\bCrafted\b/.test(kind),fractured:/\bFractured\b/.test(kind),desecrated:/\bDesecrated\b/.test(kind),
        increased:+(/ — (\d{1,3})% Increased$/.exec(brace[1])||[])[1]||0}:{skip:true,implicit:/^Implicit Modifier\b/.test(words)}; if(side) mods.push(open); continue;
    }
    let bare=line.replace(/\s+— Unscalable Value$/,""), note; const flags={};
    while((note=/\s*\((fractured|crafted|desecrated|implicit|rune|enchant)\)\s*$/i.exec(bare))){ flags[note[1].toLowerCase()]=true; bare=bare.slice(0,note.index).trim(); }
    if(flags.rune){
      const key=Object.keys(RUNE_LINES).find(r=>RUNE_LINES[r].test(bare));
      if(key && !runes.includes(key)) runes.push(key); else unknownRune=true;
    }
    // (The base's own line that it holds another number of modifiers: "+2 Prefix Modifiers allowed". A rune's line of that kind is not the base's.)
    const more=!flags.rune && (flags.implicit || open&&open.implicit)?/^([+-]\d+) (Prefix|Suffix) Modifiers? allowed$/i.exec(bare):null; if(more) allowed[more[2].toLowerCase()]=(allowed[more[2].toLowerCase()]||0)+parseInt(more[1],10);
    // (A skill that the item itself grants is a line of its head. One under a modifier's line in braces is that modifier: some Bloodforged
    // ones grant a skill. In a text without braces the item's own has its level, "Grants Skill: Level 19 Bone Blast", and the modifier has none.)
    if(open&&open.skip || /^\(.*\)$/.test(bare) || READ_META.test(bare) && !(told ? open && !open.skip && !open.lines.length && /^Grants Skill:/.test(bare) : /^Grants Skill: (?!Level )/.test(bare)) || flags.implicit||flags.rune||flags.enchant) continue;
    const hidden=(/^Desecrated (Prefix|Suffix)$/i.exec(bare)||[])[1], mark=READ_GRADE.exec(bare), vial=mark?null:readBloodmark(bare), odd=hidden?{unrevealed:true,desecrated:true}:mark?{mark:(mark[1]||"plain").trim().toLowerCase()}:vial?{mark:"blood",vial}:null;
    // (These two may come without a line in braces of their own.)
    if(open && !(odd && open.lines.length)){ open.lines.push(bare); if(odd) Object.assign(open,odd); }
    else if(odd || !told) mods.push(Object.assign({row,lines:[bare],side:hidden?hidden.toLowerCase():vial?"suffix":null,tier:null,crafted:!!flags.crafted,fractured:!!flags.fractured,desecrated:!!flags.desecrated},odd||{}));
  }
  // (A desecrated modifier without a line of its own is one that is not revealed.)
  for(const m of mods){ if(!m.lines.length && m.desecrated) m.unrevealed=true; m.text=m.lines.join(" / "); }
  const sockets=head(/^(?:Rune )?Sockets:\s*/i), present=sockets?(sockets.match(/\bS\b/gi)||[]).length:0;
  const defence=[["STR",/^Armour:/i],["DEX",/^Evasion Rating:/i],["INT",/^Energy Shield:/i]].filter(([,re])=>has(re)).map(([a])=>a).join("/");
  const q=/^Quality \(([a-z]+) Modifiers\):\s*\+?(\d{1,3})%/i.exec(raw.find(l=>/^Quality \(/i.test(l))||""), kind=q&&READ_QUALITY[q[1].toLowerCase()];
  const skills=raw.map(l=>/^Grants Skill:\s*Level (\d+)\b/i.exec(l)).filter(Boolean).map(x=>+x[1]);      // (skillLevel: the lowest level of the skills that the item grants, where its text has one)
  return {itemClass:head(/^Item Class:\s*/i),rarity:first<0?null:raw[first].replace(/^Rarity:\s*/i,"").toLowerCase(),names:first<0?[]:raw.slice(first+1,top<first?first+3:top),itemLevel:level==null?null:parseInt(level,10),defence,told,mods,runes,...(present||unknownRune?{sockets:{present,unknown:unknownRune,bound:runes.length}}:{}),allowed:Object.keys(allowed).length?allowed:null,
    quality:kind&&+q[2]>0?{tag:kind,pct:+q[2],name:q[1][0].toUpperCase()+q[1].slice(1).toLowerCase()}:null,      // (null: none, or of a kind that is not known)
    corrupted:has(/^(?:Twice )?Corrupted$/i),sanctified:has(/^Sanctified$/i),mirrored:has(/^Mirrored$/i),unidentified:has(/^Unidentified$/i),
    // ("Unmodifiable": the game's own word on an item that no currency can change; its error for one is "Target is unmodifiable.")
    ...(has(/^Unmodifiable$/i)?{unmodifiable:true}:{}),...(tooLong?{tooLong:true}:{}),...(skills.length?{skillLevel:Math.min(...skills)}:{})};
}

// A single line (two parts, " / ", for a modifier with two lines) as an entry of its own, where nothing else is known of it.
const readLine=line=>({lines:String(line).split(" / "),text:String(line),side:null,tier:null,crafted:false,fractured:false,desecrated:false,told:/\d\([-+\d.]+[-–][-+\d.]+\)/.test(line)});

// ---------- which modifier of the planner's list a text means ----------
// Words that the list and the game put differently.
const READ_SAME=[[/\ban additional attack\b(?!s)/,"1 additional attacks"],[/spirit reservation efficiency of skills/,"spirit reservation efficiency"],[/increased movement speed penalty while readied/,"reduced movement speed penalty while readied"],
  [/effect of socketed items/,"effect of socketed augment items"],[/^allocates .+$/,"allocates a random notable passive skill"],[/radius to large(?=\d)/,"radius to large "]];
// A text without its numbers, and the numbers: {v} the roll, {lo, hi} its range, given when the text itself has the range.
function readWords(s){
  let t=String(s).replace(/\[(?:[^\]|]*\|)?([^\]]*)\]/g,"$1").toLowerCase(); for(const [a,b] of READ_SAME) t=t.replace(a,b);
  // (A range below zero: the game writes "-23(-25--15)%" and the list "-(15–25)%". The sign stays in the words, and the range is the
  // sizes, smaller first. One that crosses zero keeps its signs: "12(-50-30)%" and "(-50–30)%".)
  const below=(lo,hi)=>lo<0&&hi<=0?{lo:Math.min(-lo,-hi),hi:Math.max(-lo,-hi)}:{lo,hi};
  const nums=[]; t=t.replace(/(\d+(?:\.\d+)?)\(([-+]?\d+(?:\.\d+)?)[-–]([-+]?\d+(?:\.\d+)?)\)|\(([-+]?\d+(?:\.\d+)?)[-–](\d+(?:\.\d+)?)\)|(\d+(?:\.\d+)?)(?:\s*[–—]\s*(\d+(?:\.\d+)?))?/g,(all,v,lo,hi,a,b,n,m)=>{
    nums.push(v!=null?{v:+v,...below(+lo,+hi),given:true}:a!=null?{lo:+a,hi:+b}:m!=null?{lo:+n,hi:+m}:{v:+n,lo:+n,hi:+n}); return "#"; });
  return {words:t.replace(/\+#/g,"#").replace(/,/g," ").replace(/\s+/g," ").trim(),nums};
}
// The quality of a ring or amulet in a text without the game's lines in braces (bare lines, a trade listing). The game's own text gives the
// roll without the quality; its window and the listings show the larger number: 70% for a roll of 44% at 60% quality. How the numbers of
// such a text are meant shows in the text itself: a number that only one of the two readings allows settles it for the whole item. how:
// "with" (the numbers have the quality in them), "without", or "either", when nothing tells; then both readings count, and where they
// come to different tiers the player is asked. This gives the item's quality with how, for readMatches.
function readShown(base,item){
  const q=item.quality; if(!q || item.told) return q;
  const says={with:false,without:false}, fits=(e,how)=>readMatches(base,e,false,{...q,how}).some(x=>x.fits);
  for(const e of item.mods){ if(e.unrevealed||e.mark) continue; const all=readMatches(base,e,false); if(!all.length || !all.every(({m})=>(m.tags||[]).includes(q.tag))) continue;
    const a=fits(e,"with"), b=fits(e,"without"); if(a!==b) says[a?"with":"without"]=true; }
  return {...q,how:says.with===says.without?"either":says.with?"with":"without"};
}
// The roll behind a number that has the quality in it, in a tier's range r: null when no roll in it shows as that number. (A range that
// is not in whole numbers: how the game rounds those is not known, so any number that comes near counts, and the roll is not named.)
function readRoll(shown,r,pct){
  if(![r.lo,r.hi].every(Number.isInteger)) return shown>=Math.floor(r.lo*(100+pct)/100) && shown<=r.hi*(100+pct)/100+0.01?NaN:null;
  for(let v=r.lo;v<=r.hi;v++) if(withQuality(v,pct)===shown) return v; return null;
}
const readKnown=new Map(), readVal=s=>{ let w=readKnown.get(s); if(!w) readKnown.set(s,w=readWords(s)); return w; };
const readOrders=l=>l.length<2?[l]:l.length>4?[l]:l.flatMap((x,i)=>readOrders(l.filter((_,k)=>k!==i)).map(r=>[x,...r]));
// The modifiers of a base that an entry can be: [{m, tiers, fits}], tiers by place in its list, the ones that fit the numbers. (A modifier with
// two lines can have them in either order.) Of several that read alike the numbers decide, then its kind, where the text has it: only an
// essence, an alloy or a Liquid Emotion crafts one, and only the Well of Souls gives a desecrated one. Where the range in the text is that of one
// and the kind that of another, which only has the roll in its range, both stay: the player can tell. (quality: readShown. rolls: the
// numbers without the quality, where the text's numbers have it in them and the tier is known.)
function readMatches(base,entry,told,quality){
  const texts=readOrders(entry.lines).map(l=>readWords(l.join(" "))), found=[];
  for(const m of base.mods){
    if(entry.side && m.type!==entry.side) continue;
    const t=texts.find(t=>t.words===readVal(m.name).words || t.words===readVal(m.tiers[0].val).words); if(!t) continue;
    const fits=test=>m.tiers.map((x,i)=>i).filter(i=>{ const r=readVal(m.tiers[i].val).nums; return r.length===t.nums.length && t.nums.every((n,k)=>test(n,r[k])); }), within=(n,r)=>n.v>=r.lo&&n.v<=r.hi;
    const how=quality&&quality.how&&!told&&(m.tags||[]).includes(quality.tag)?quality.how:"without", larger=(n,r)=>n.given||t.nums.length>1&&r.lo===r.hi&&n.v===r.lo?within(n,r):readRoll(n.v,r,quality.pct)!=null;      // (a number that never rolls, beside one that does, "15% increased Light Radius": whether the quality makes it larger is not known, so both count)
    let tiers=told?fits((n,r)=>n.lo===r.lo&&n.hi===r.hi):how==="with"?fits(larger):how==="either"?[...new Set([...fits(within),...fits(larger)])].sort((a,b)=>a-b):fits(within), exact=told&&tiers.length>0, old=false;
    // The range that the tier had before a patch (tier.was: patch 1.0.1 raised some, and "existing items can be updated by using a
    // Divine Orb", so an item that was not updated still shows it). Such an item is of that tier.
    if(told && !tiers.length){ const before=m.tiers.map((x,i)=>i).filter(i=>{ const r=m.tiers[i].was?readVal(m.tiers[i].was).nums:[]; return r.length===t.nums.length && r.length>0 && t.nums.every((n,k)=>n.lo===r[k].lo&&n.hi===r[k].hi); });
      if(before.length){ tiers=before; exact=true; old=true; } }
    // The game's range is not in the list: the tier it names, where the roll fits that one; else every tier the roll fits. (exact: false
    // then, and whoever shows the item says that the game has other numbers than the planner.)
    if(!tiers.length && told){ const near=fits(within); tiers=near.includes(entry.tier-1)?[entry.tier-1]:near; }
    if(tiers.length>1 && entry.tier && tiers.includes(entry.tier-1)) tiers=[entry.tier-1];
    const rolls=how==="with"&&tiers.length===1?t.nums.map((n,k)=>n.given?n.v:readRoll(n.v,readVal(m.tiers[tiers[0]].val).nums[k],quality.pct)):null;
    found.push({m,tiers:tiers.length?tiers:m.tiers.length===1?[0]:[],fits:tiers.length>0,exact,...(old?{old:true}:{}),...(rolls&&rolls.length&&rolls.every(Number.isFinite)?{rolls}:{})});
  }
  const made=m=>(m.ess||[]).length>0, close=found.some(x=>x.fits)?found.filter(x=>x.fits):found;
  const kind=close.filter(told?({m})=>!!m.des===entry.desecrated && (entry.crafted?made(m):!m.essOnly):({m})=>(!entry.desecrated||m.des) && (!entry.crafted||made(m)));
  return !kind.length?close:kind.some(x=>x.exact)?kind:close.filter(x=>x.exact||kind.includes(x));
}
// ---------- a text without the lines in braces: lines that can be one modifier ----------
const READ_WAYS=200;
const readOpen=e=>!e.unrevealed && !e.mark, readKinds=e=>[e.crafted,e.fractured,e.desecrated].join();
// Lines as one entry: a modifier with that many lines.
const readJoined=list=>list.length===1?list[0]:Object.assign({},list[0],{lines:list.flatMap(e=>e.lines),text:list.map(e=>e.text).join(" / ")});
// Bare lines do not tell a modifier with two (or three) lines from two modifiers. Here every way is tried in which lines that follow each other are one modifier of the base at one tier, or each a
// modifier of its own, and the item as a whole has to be one that can exist: its rarity, prefixes and suffixes, modifier groups, one desecrated modifier, tiers within its level. cap: what the item can
// hold (limitsWith). Gives {quality, groups: [{at: places in item.mods, options: [[[place, ...], ...], ...]}], ways}: a group is lines that hang together, an option one way to read them, each list in
// it one modifier. One option: nothing else can be. ways: the options that go together, a list with one number per group (null: too many to say). none: no way fits the whole item, so nothing was ruled out.
// Not tried, and for whoever shows the item to say: lines of one modifier that do not follow each other, and a number that two modifiers make together.
function readJoins(base,item,cap){
  const {mods}=item; if(item.told) return {quality:readShown(base,item),groups:[],ways:null};
  const low=(m,ti)=>item.itemLevel==null || !aboveItemLevel(flatten(m,ti),item.itemLevel,true), runs=quality=>{
    const got=new Map(); for(let i=0;i<mods.length;i++) for(let n=2;n<=3 && i+n<=mods.length;n++){
      const list=mods.slice(i,i+n); if(!list.every((e,k)=>readOpen(e) && (!k || e.row===list[k-1].row+1) && readKinds(e)===readKinds(list[0]))) break;
      const fit=readMatches(base,readJoined(list),false,quality).filter(x=>x.fits && x.tiers.some(ti=>low(x.m,ti))); if(fit.length) got.set(i+"+"+n,fit.map(x=>x.m)); }
    return got; };
  // (How the numbers of an item with quality are meant is told by the lines that can be nothing but modifiers of their own.)
  let quality=item.quality; if(quality){ const maybe=new Set([...runs({...quality,how:"either"}).keys()].flatMap(k=>{ const [i,n]=k.split("+").map(Number); return Array.from({length:n},(_,j)=>i+j); })); quality=readShown(base,Object.assign({},item,{mods:mods.filter((e,i)=>!maybe.has(i))})); }
  const joined=runs(quality), groups=[]; if(!joined.size) return {quality,groups,ways:null};
  const tied=(i,n=2)=>[...joined.keys()].some(k=>{ const [a,m]=k.split("+").map(Number); return a<=i && i+1<a+m; });      // (are line i and the next one in one of them?)
  for(let i=0;i<mods.length;i++) if(tied(i)){ const at=[i]; while(tied(i)) at.push(++i); groups.push({at}); }
  const alone=mods.map((e,i)=>readOpen(e)?readMatches(base,e,false,quality):[]), own=alone.map(f=>f.filter(x=>x.fits && x.tiers.some(ti=>low(x.m,ti))).map(x=>x.m)), inside=new Set(groups.flatMap(g=>g.at));
  const split=(at,k)=>k===at.length?[[]]:[1,2,3].filter(n=>k+n<=at.length && (n===1?own[at[k]].length:joined.has(at[k]+"+"+n))).flatMap(n=>split(at,k+n).map(rest=>[at.slice(k,k+n),...rest]));
  for(const g of groups) g.options=split(g.at,0);
  // What a list of lines can be on the item. One that the planner knows nothing of, a mark and an unrevealed one take a place all the same.
  const what=list=>{ const e=mods[list[0]], any=(id,sides,more)=>sides.map(type=>({id,type,ti:0,groups:[],...more})), kinds={crafted:e.crafted,fractured:e.fractured,...(e.desecrated?{des:true}:{})};
    if(!readOpen(e)) return any("line:"+list[0],e.side?[e.side]:["prefix","suffix"],e.unrevealed?{des:true}:{});
    const ms=list.length>1?joined.get(list[0]+"+"+list.length):inside.has(list[0])||own[list[0]].length?own[list[0]]:alone[list[0]].map(x=>x.m); return ms.length?ms.map(m=>sMod(m,0,kinds)):any("line:"+list[0],["prefix","suffix"],kinds); };
  const rarity=item.rarity==="magic"?"magic":"rare", fixed=mods.map((e,i)=>i).filter(i=>!inside.has(i)).map(i=>what([i]));
  const can=(lists,held)=>{ if(!lists.length) return true; const [first,...rest]=lists; return first.some(m=>legalAdd({rarity,mods:held},m,cap) && can(rest,[...held,m])); };
  const count=groups.reduce((n,g)=>n*g.options.length,1); if(!count || count>READ_WAYS) return {quality,groups:groups.map(g=>({...g,options:g.options.length?g.options:[g.at.map(i=>[i])]})),ways:null,none:true};
  const all=groups.reduce((list,g)=>list.flatMap(w=>g.options.map((_,i)=>[...w,i])),[[]]), good=all.filter(w=>can([...w.flatMap((o,k)=>groups[k].options[o].map(what)),...fixed].sort((a,b)=>a.length-b.length),[])), ways=good.length?good:all;
  const left=groups.map((g,k)=>[...new Set(ways.map(w=>w[k]))].sort((a,b)=>a-b));
  return {quality,groups:groups.map((g,k)=>({at:g.at,options:left[k].map(o=>g.options[o])})),ways:ways.map(w=>w.map((o,k)=>left[k].indexOf(o))),...(good.length?{}:{none:true})};
}
// One way to read lines, in the player's words (option: a list of modifiers, each a list of its lines).
function readWay(option){
  const many=n=>["no","one","two","three","four","five","six"][n]||n, lines=option.reduce((n,l)=>n+l.length,0), short=l=>`“${l.join(" / ").replace(/(\d)\([^)]*\)/g,"$1")}”`;
  if(option.length===1) return lines===2?"one mod with both lines":`one mod with all ${many(lines)} lines`;
  if(option.length===lines) return `${many(lines)} separate mods`;
  return `${many(option.length)} mods: ${option.map(short).join(" and ")}`;
}
// ---------- which base of the planner a text means ----------
const READ_CLASS={Warstaff:"Quarterstaves",Staff:"Staves",Focus:"Foci",Gloves:"Gloves",Boots:"Boots"};
// Wands and staves that roll spell modifiers of one kind only, by the name of the base. The others roll all of them.
const READ_KIND={Chaos:["Withered Wand","Primordial Wand","Rending Staff"],Physical:["Bone Wand","Offering Wand","Druidic Staff","Reaping Staff"],Fire:["Volatile Wand","Searing Wand","Ashen Staff","Pyrophyte Staff"],Ice:["Frigid Wand","Gelid Staff","Icicle Staff"],Lightning:["Galvanic Wand","Voltaic Staff","Paralysing Staff"],
  "":["Attuned Wand","Siphoning Wand","Acrid Wand","Torture Wand","Critical Wand","Dueling Wand","Chiming Staff","Roaring Staff","Sanctified Staff","Dark Staff","Ravenous Staff"]};
// The item's base where that is one that holds another number of modifiers than its class, or more quality (craft-engine.js, baseType;
// CLIENT_FACTS.baseTypes): its name, as it stands in the item's name lines ("Dragon Knuckle / Penumbra Ring", or within the name of a
// Magic item). null: a plain base.
function readSocketBase(base,item){
  const text=item.names.join(" ");
  return Object.keys(SOCKET_BASES).find(n=>socketBase(base,n) && text.includes(n))||null;
}
function readBaseType(item){
  const name=item.names.join(" "), all=CLIENT_FACTS.baseTypes||{};
  return Object.keys(all).filter(n=>all[n].class===item.itemClass && name.includes(n)).sort((a,b)=>b.length-a.length)[0]||null;
}
// The ids of the planner's bases that this item can be: one, none, or several where the text does not tell (sure: false).
function readBases(item){
  const name=item.names.join(" "), kinds=Object.keys(READ_KIND).filter(k=>READ_KIND[k].some(n=>name.includes(n))), sure=!/^(Wands|Staves)$/.test(item.itemClass)||kinds.length>0;
  const fits=b=>{
    const armour=/^(Shield|Helmet|Gloves|Boots|Body Armour) \((.+)\)$/.exec(b.name), magic=/^(?:(\w+) )?(Wand|Staff)$/.exec(b.name), many=n=>READ_CLASS[n]||n+"s", grasping=/Grasping Mail/.test(name);
    if(b.jewel) return item.itemClass==="Jewels" && name.includes(b.name) && /Time-Lost/.test(name)===/Time-Lost/.test(b.name);
    if(b.name==="Grasping Mail") return grasping;
    if(armour) return !grasping && (armour[1]==="Shield"?/^(?:\w+ )?Shields$|^Bucklers$|^Targes$/.test(item.itemClass):many(armour[1])===item.itemClass) && (!item.defence||item.defence===armour[2]);
    return magic?item.itemClass===many(magic[2]) && (!kinds.length||kinds.includes(magic[1]||"")):item.itemClass===many(b.name);
  };
  return {ids:Object.keys(BASES).filter(k=>fits(BASES[k])),sure};
}
