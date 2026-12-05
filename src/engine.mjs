export const LEVELS=['Beginner','Intermediate','Advanced','Expert'];
export const DAYS=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
export const WEIGHTS={skill:30,timing:20,language:15,style:15,proficiency:10,interest:10};
const aliases={js:'javascript','react.js':'react','node.js':'nodejs','node js':'nodejs','ui ux':'ui/ux','ui/ux design':'ui/ux','cyber security':'cybersecurity','ml':'machine learning'};
export function norm(s){const k=String(s??'').trim().toLowerCase().replace(/\s+/g,' ');return aliases[k]||k;}
const same=(a,b)=>norm(a)===norm(b);
const arr=a=>Array.isArray(a)?a:[];
const minOf=t=>{const [h,m]=String(t).split(':').map(Number);return h*60+m;};
export const overlaps=(a,b)=>a.start<b.end&&b.start<a.end;
export const activeSession=s=>['scheduled','in_progress','pending_confirmation','completed'].includes(s.status);
const minutes=60000, day=86400000;
// Weekly windows are local wall-clock times using a fixed UTC offset per profile.
export function windows(user,role,now=Date.now(),horizon=14){
 const out=[],off=(user.offset??330)*minutes, localNow=now+off, base=Math.floor(localNow/day)*day;
 for(let i=0;i<=horizon;i++){
  const localDay=base+i*day, weekday=new Date(localDay).getUTCDay();
  for(const w of arr(user.availability)){
   if(w.day!==weekday||!(w.role===role||w.role==='both'))continue;
   const start=localDay+minOf(w.start)*minutes-off,end=localDay+minOf(w.end)*minutes-off;
   if(end>now&&end>start)out.push({start:Math.max(start,now),end,flex:!!w.flex});
  }
 }
 return out.sort((a,b)=>a.start-b.start);
}
export function slots(trainer,learner,duration,sessions=[],now=Date.now(),limit=50,ignoreId=null){
 const busy=sessions.filter(s=>s.id!==ignoreId&&activeSession(s)&&[s.trainerId,s.learnerId].some(id=>id===trainer.id||id===learner.id));
 const output=new Map(), step=15*minutes,len=duration*minutes;
 for(const a of windows(trainer,'teach',now))for(const b of windows(learner,'learn',now)){
  let start=Math.ceil(Math.max(a.start,b.start)/step)*step,end=Math.min(a.end,b.end);
  for(;start+len<=end;start+=step){const slot={start,end:start+len,flex:a.flex||b.flex};if(!busy.some(x=>overlaps(slot,x))){const prev=output.get(start);if(!prev||prev.flex&&!slot.flex)output.set(start,slot);}}
 }
 return [...output.values()].sort((a,b)=>Number(a.flex)-Number(b.flex)||a.start-b.start).slice(0,limit);
}
const intersect=(a,b)=>arr(a).filter(x=>arr(b).some(y=>same(x,y)));
const preference=(a,b)=>!a||!b||a==='Any'||b==='Any'||same(a,b);
export function makeEdge(trainer,learner,want,sessions=[],now=Date.now()){
 if(trainer.id===learner.id||trainer.discoverable===false||learner.discoverable===false||trainer.suspended||learner.suspended||arr(trainer.blocked).includes(learner.id)||arr(learner.blocked).includes(trainer.id))return null;
 const offer=arr(trainer.teach).find(s=>same(s.name,want.name));if(!offer)return null;
 const min=LEVELS.indexOf(want.target||'Intermediate'), skillLevel=LEVELS.indexOf(offer.level);
 if(skillLevel<min||skillLevel<=LEVELS.indexOf(want.current||'Beginner')&&want.current!==want.target)return null;
 const langs=intersect(offer.languages?.length?offer.languages:trainer.languages,want.languages?.length?want.languages:learner.languages);
 if(!langs.length)return null;
 const mode=want.mode||'Any',format=want.format||'Any',method=want.method||'Any';
 if(!preference(mode,offer.mode)||!preference(format,offer.format))return null;
 if(mode==='Offline'||offer.mode==='Offline') {if(!trainer.city||!same(trainer.city,learner.city))return null;}
 const duration=Number(want.duration||30), possible=slots(trainer,learner,duration,sessions,now,80);
 const feasible=want.deadline?possible.filter(s=>s.end<=Date.parse(want.deadline+'T23:59:59Z')):possible;if(!feasible.length)return null;
 const style=preference(want.style,offer.style), teaching=preference(method,offer.method), pace=preference(want.pace,offer.pace);
 const interest=intersect(learner.interests,trainer.interests).length;
 const scores={skill:100,timing:Math.min(100,50+feasible.filter(s=>!s.flex).length*5),language:same(langs[0],arr(want.languages)[0]||arr(learner.languages)[0])?100:85,style:(Number(style)*.6+Number(teaching)*.25+Number(pace)*.15)*100,proficiency:Math.min(100,80+(skillLevel-min)*10),interest:interest?100:40};
 const score=Math.round(Object.keys(WEIGHTS).reduce((sum,k)=>sum+scores[k]*WEIGHTS[k]/100,0));
 return {trainerId:trainer.id,learnerId:learner.id,skill:offer.name,wantId:want.id,duration,language:langs[0],mode:mode==='Any'?offer.mode:mode,format:format==='Any'?offer.format:format,score,scores,slots:feasible,explanations:[`Teaches ${offer.name} at ${offer.level} level`,`Shared language: ${langs[0]}`,`${feasible.length} candidate slots in the next 14 days`,style?'Compatible learning style':'Different learning style',teaching?'Compatible teaching method':'Different teaching method',interest?'Shared interests':'Different interests']};
}
export function buildEdges(users,sessions=[],now=Date.now()){
 const edges=[];for(const t of users)for(const l of users)for(const want of arr(l.learn)){const e=makeEdge(t,l,want,sessions,now);if(e)edges.push(e);}return edges;
}
// Assign independent non-conflicting concrete slots. Bounded search avoids runaway combinations.
export function scheduleEdges(edges,count=1,existing=[],maxSteps=20000){
 const jobs=edges.flatMap(e=>Array.from({length:count},(_,i)=>({...e,sequence:i+1}))).sort((a,b)=>a.slots.length-b.slots.length);let steps=0;const result=[];
 function dfs(i){if(i===jobs.length)return true;if(++steps>maxSteps)return false;const e=jobs[i];for(const s of e.slots){const clash=[...existing.filter(activeSession),...result].some(x=>[x.trainerId,x.learnerId].some(id=>id===e.trainerId||id===e.learnerId)&&overlaps(s,x));if(clash)continue;result.push({trainerId:e.trainerId,learnerId:e.learnerId,skill:e.skill,wantId:e.wantId,language:e.language,mode:e.mode,format:e.format,duration:e.duration,sequence:e.sequence,start:s.start,end:s.end});if(dfs(i+1))return true;result.pop();}return false;}
 return dfs(0)?result.sort((a,b)=>a.start-b.start):null;
}
export function findCycles(edges,root,max=4,limit=40){
 const by=new Map();for(const e of edges){if(!by.has(e.trainerId))by.set(e.trainerId,[]);by.get(e.trainerId).push(e);}for(const es of by.values())es.sort((a,b)=>b.score-a.score);
 const found=[],keys=new Set();let visits=0;
 function dfs(node,path,seen){if(++visits>25000||found.length>=limit*4)return;for(const e of by.get(node)||[]){if(e.learnerId===root&&path.length>=1){const cycle=[...path,e], key=cycle.map(x=>`${x.trainerId}:${x.learnerId}:${norm(x.skill)}`).join('|');if(keys.has(key))continue;keys.add(key);const schedule=scheduleEdges(cycle);if(schedule){const min=Math.min(...cycle.map(x=>x.score)),avg=cycle.reduce((a,x)=>a+x.score,0)/cycle.length;found.push({type:cycle.length===2?'direct':'circular',edges:cycle,score:Math.round(avg*.7+min*.3),schedule});}}else if(path.length+1<max&&!seen.has(e.learnerId))dfs(e.learnerId,[...path,e],new Set([...seen,e.learnerId]));}}
 dfs(root,[],new Set([root]));return found.sort((a,b)=>b.score-a.score||a.edges.length-b.edges.length).slice(0,limit);
}
export function recommend(users,sessions,id,now=Date.now()){
 const edges=buildEdges(users,sessions,now);return {cycles:findCycles(edges,id),trainers:edges.filter(e=>e.learnerId===id).sort((a,b)=>b.score-a.score),teaching:edges.filter(e=>e.trainerId===id).sort((a,b)=>b.score-a.score)};
}
export function cleanProfile(body,old={}){
 const str=(v,n=100)=>String(v??'').trim().slice(0,n), list=v=>[...new Set(arr(v).map(x=>str(x,60)).filter(Boolean))].slice(0,15), option=(v,opts,fallback)=>opts.includes(v)?v:fallback;
 const levels=LEVELS,styles=['Any','Practical','Theoretical','Project-based'],modes=['Any','Online','Offline','Hybrid'],formats=['Any','One-to-one','Group','Peer collaboration'],methods=['Any','Live','Recorded','Mentoring'],paces=['Any','Slow','Moderate','Intensive'];
 const skill=(s,i,role)=>({id:str(s.id,80)||`${role}-${i}`,name:str(s.name,80),level:option(s.level,levels,'Intermediate'),current:option(s.current,levels,'Beginner'),target:option(s.target,levels,'Intermediate'),languages:list(s.languages),style:option(s.style,styles,'Any'),mode:option(s.mode,modes,'Online'),format:option(s.format,formats,'One-to-one'),method:option(s.method,methods,'Any'),pace:option(s.pace,paces,'Any'),duration:[15,30,45,60].includes(Number(s.duration))?Number(s.duration):30,goal:str(s.goal,160),deadline:/^\d{4}-\d{2}-\d{2}$/.test(s.deadline||'')?s.deadline:'',capacity:Math.max(1,Math.min(20,Number(s.capacity)||1)),proof:str(s.proof,500)});
 const unique=(items)=>{const seen=new Set();return items.filter(s=>s.name&&!seen.has(norm(s.name))&&seen.add(norm(s.name)));};
 const teach=unique(arr(body.teach).slice(0,12).map((s,i)=>skill(s,i,'teach'))),learn=unique(arr(body.learn).slice(0,12).map((s,i)=>skill(s,i,'learn')));
 const availability=arr(body.availability).slice(0,70).filter(w=>Number.isInteger(w.day)&&w.day>=0&&w.day<=6&&/^([01]\d|2[0-3]):[0-5]\d$/.test(w.start)&&/^([01]\d|2[0-3]):[0-5]\d$/.test(w.end)&&w.end>w.start).map(w=>({day:w.day,start:w.start,end:w.end,role:option(w.role,['both','teach','learn'],'both'),flex:!!w.flex}));
 return {...old,name:str(body.name,80)||old.name||'Learner',bio:str(body.bio,500),city:str(body.city,80),languages:list(body.languages),interests:list(body.interests),goal:str(body.goal,160),offset:Math.max(-720,Math.min(840,Number.isFinite(Number(body.offset))?Math.round(Number(body.offset)):330)),discoverable:body.discoverable!==false,teach,learn,availability};
}
