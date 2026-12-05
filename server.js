import { seedDemo } from './demo-seed.js';
import { catalog } from './catalog.js';
import { fileURLToPath } from 'node:url';
import http from 'node:http';import fs from 'node:fs';import path from 'node:path';import crypto from 'node:crypto';import {edges,cycles,roadmap} from './engine.js';
import { sizes, price, reserved, maintain, restore, queueProfile } from './community.js';
const demo=process.env.DEMO_MODE==='1';const dir=process.env.DATA_DIR||(demo?'./demo-v2-data':'./data');fs.mkdirSync(dir,{recursive:true});const file=path.join(dir,'db.json');const id=()=>crypto.randomUUID();const hash=(p,s)=>crypto.scryptSync(p,s,64).toString('hex');const pref={languages:['English','Malayalam'],style:'Practical',mode:'online',duration:30,interest:'Technology',goal:'Career',pace:'Moderate',format:'One-to-one',method:'Live',deadline:'',capacity:1};
const blank=()=>({users:[],exchanges:[],sessions:[],transactions:[],reviews:[],messages:[],reports:[],roadmaps:[],notifications:[],assessments:[],tokens:{},queue:[],audit:[]});
let db={...blank(),...(fs.existsSync(file)?JSON.parse(fs.readFileSync(file)):{})};
if(demo)seedDemo(db,{id,hash,preferences:pref});
const ledger=(user,amount,kind,session)=>db.transactions.push({id:id(),user,amount,kind,session,at:new Date().toISOString()});
const release=s=>{if(s.escrow==='held'){getUser(s.learner).credits+=s.amount;s.escrow='refunded';ledger(s.learner,s.amount,'Refund',s.id);}};
const hold=s=>{const learner=getUser(s.learner);s.amount=price(s.end-s.start);must(learner.credits>=s.amount,'Insufficient available SkillCoins');learner.credits-=s.amount;s.escrow='held';ledger(s.learner,-s.amount,'Reserve',s.id);};
const payout=s=>{getUser(s.trainer).credits+=s.amount;s.escrow='paid';ledger(s.trainer,s.amount,'Payout',s.id);notify(s.trainer,'SkillCoins paid for '+s.skill);};
const settle=()=>{let changed=false;for(const s of db.sessions)if(s.escrow==='held'&&s.status==='completed'&&s.settleAt<=Date.now()){payout(s);changed=true;}return changed;};
const windowHours=Math.max(1,Math.min(168,Number(process.env.DISPUTE_HOURS)||24));
function save(){fs.writeFileSync(file+'.tmp',JSON.stringify(db,null,2));fs.renameSync(file+'.tmp',file);}save();const clean=({password,salt,email,...u})=>u;const notify=(user,message)=>db.notifications.push({id:id(),user,message,read:false,at:Date.now()});const fail=(msg,status=400)=>{throw Object.assign(new Error(msg),{status});};const must=(v,msg)=>{if(!v)fail(msg);};const member=(e,u)=>e?.participants.includes(u.id);const getUser=x=>db.users.find(u=>u.id===x);const sessionMember=(s,u)=>s&&[s.trainer,s.learner].includes(u.id);const token=()=>crypto.randomBytes(32).toString('hex');
function safeUrl(value){if(!value)return '';try{const url=new URL(String(value));if(['https:','http:'].includes(url.protocol)&&!url.username&&!url.password&&String(value).length<=2048)return url.href;}catch{}fail('Enter a valid HTTP or HTTPS link');}
const attempts=new Map();

async function api(req,res,url){let b={};if(req.method==='POST'){let raw='';for await(const c of req){raw+=c;if(raw.length>200000)fail('Request too large',413);}try{b=JSON.parse(raw||'{}')}catch{fail('Invalid JSON')}}let route=url.pathname.slice(5),ticket=db.tokens[req.headers.authorization?.replace('Bearer ','')],u=ticket&&(!ticket.expires||ticket.expires>Date.now())?getUser(ticket.user):null;if(req.method==='POST'&&(route==='login'||route==='register')){const ip=req.socket.remoteAddress;const now=Date.now();if(attempts.size>1000)for(const [k,v] of attempts)if(v.until<=now)attempts.delete(k);const old=attempts.get(ip);const limit=old?.until>now?old:{count:0,until:now+60000};attempts.set(ip,limit);if(++limit.count>30)fail('Too many sign-in attempts. Try again in a minute.',429);let email=String(b.email||'').trim().toLowerCase(),p=String(b.password||'');if(route==='register'){must(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)&&email.length<=254&&p.length>=8&&p.length<=256&&String(b.name||'').trim(),'Name, email and 8-character password required');must(!db.users.some(x=>x.email===email),'Email already registered');let salt=id();u={id:id(),name:String(b.name).trim().slice(0,100),email,salt,password:hash(p,salt),teach:[],learn:[],preferences:pref,teaching:[],learning:[],credits:100,blocked:[],role:'user'};db.users.push(u);ledger(u.id,100,'Welcome grant');}else{u=db.users.find(x=>x.email===email);if(!u||p.length>256||!crypto.timingSafeEqual(Buffer.from(hash(p,u.salt),'hex'),Buffer.from(u.password,'hex')))fail('Invalid credentials',401);}let t=token();db.tokens[t]={user:u.id,expires:Date.now()+86400000};save();return {token:t};}if(!u)fail('Login required',401);
const queueUpdate=maintain(db,notify);const walletUpdate=settle();if(queueUpdate||walletUpdate)save();
if(req.method==='GET'){if(route==='state'){let es=edges(db.users,db.sessions).filter(e=>e.slots.some(s=>s.date>=new Date().toISOString().slice(0,10)));return {demo,catalog,me:{...clean(u),reserved:reserved(db,u.id)},queue:db.queue.find(q=>q.user===u.id),
leaderboard:[7,30].map(days=>Object.entries(db.sessions.filter(s=>s.status==='completed'&&s.completedAt>=Date.now()-days*86400000).reduce((counts,s)=>(counts[s.trainer]=(counts[s.trainer]||0)+1,counts),{})).sort((a,b)=>b[1]-a[1]).slice(0,5)),
disputes:u.role==='admin'?db.sessions.filter(s=>s.escrow==='disputed'):[],
users:db.users.map(x=>({id:x.id,name:x.name,teach:x.teach})),matches:es.filter(e=>e.learner===u.id||e.trainer===u.id),cycles:cycles(es).filter(c=>c.links.some(e=>e.trainer===u.id)),exchanges:db.exchanges.filter(e=>member(e,u)),sessions:db.sessions.filter(s=>sessionMember(s,u)),transactions:db.transactions.filter(t=>[t.from,t.to,t.user].includes(u.id)),reviews:db.reviews,roadmaps:db.roadmaps.filter(r=>r.user===u.id),notifications:db.notifications.filter(n=>n.user===u.id),messages:db.messages.filter(m=>member(db.exchanges.find(e=>e.id===m.exchange),u)),assessments:db.assessments.filter(a=>a.user===u.id),reports:u.role==='admin'?db.reports:[]};}fail('Not found',404);}
if(req.method!=='POST')fail('Method not allowed',405);
switch(route){
case 'queue': {
  const existing=db.queue.find(q=>q.user===u.id);
  if(b.action==='cancel'){
    if(existing?.proposal){const e=db.exchanges.find(e=>e.id===existing.proposal);e.status='rejected';restore(db,e,[u.id]);e.participants.filter(id=>id!==u.id).forEach(id=>notify(id,'Community proposal declined'));}
    else db.queue=db.queue.filter(q=>q.user!==u.id);
  }else{
    must(!existing,'Already queued');
    must(u.teach.length&&u.learn.length&&u.teaching.length&&u.learning.length,'Add skills and availability in Profile first');
    const size=Number(b.size||0),duration=Number(b.duration||0),level=Number(b.level||0);
    must([0,...sizes].includes(size)&&[0,15,30,45,60].includes(duration)&&[0,1,2,3,4].includes(level),'Invalid search filters');
    must(!b.skill||u.learn.some(s=>s.skill===b.skill),'Choose a learning skill from your profile');
    must(!b.language||u.preferences.languages.includes(b.language),'Choose a profile language');
    must(!b.mode||['online','offline','hybrid'].includes(b.mode),'Invalid mode');
    must(!b.method||['Live','Recorded','Mentoring'].includes(b.method),'Invalid method');
    must(!b.date||u.learning.some(s=>s.date===b.date),'Choose an available learning date');
    must(!b.specialization||u.learn.some(s=>s.specialization===b.specialization&&(!b.skill||s.skill===b.skill)),'Choose a learning specialization from your profile');
    db.queue.push({user:u.id,at:Date.now(),size,duration,level,skill:b.skill,specialization:b.specialization,language:b.language,mode:b.mode,method:b.method,date:b.date});
  }
  maintain(db,notify);break;
}
case 'demoTopUp':must(demo,'Demo top-up is available only in demo mode');must(!db.transactions.some(t=>t.user===u.id&&t.kind==='Demo grant'),'Demo grant already claimed');u.credits+=50;ledger(u.id,50,'Demo grant');break;
case 'profile':{must(Array.isArray(b.teach)&&Array.isArray(b.learn)&&b.preferences&&Array.isArray(b.teaching)&&Array.isArray(b.learning),'Invalid profile');for(const x of [...b.teach,...b.learn])must(typeof x.skill==='string'&&x.skill.trim()&&[1,2,3,4].includes(Number(x.level)),'Invalid skill');for(const x of [...b.teaching,...b.learning])must(/^\d{4}-\d{2}-\d{2}$/.test(x.date)&&Number.isInteger(x.start)&&Number.isInteger(x.end)&&x.start>=0&&x.end<=1440&&x.start<x.end,'Invalid availability');must([15,30,45,60].includes(Number(b.preferences.duration))&&Array.isArray(b.preferences.languages),'Invalid preferences');must(b.teach.length<=30&&b.learn.length<=30&&b.teaching.length<=50&&b.learning.length<=50,'Too many profile entries');
const checked=(entries)=>entries.map(entry=>({...entry,skill:entry.skill.trim().slice(0,100),specialization:String(entry.specialization||'').trim().slice(0,100),evidence:safeUrl(entry.evidence)}));
const teach=checked(b.teach),learn=checked(b.learn);
must(learn.every(x=>!x.target||[1,2,3,4].includes(Number(x.target))),'Invalid target proficiency');
must(b.preferences.languages.length>0&&b.preferences.languages.every(l=>typeof l==='string'&&l.trim()&&l.length<=40),'Enter at least one valid language');
Object.assign(u,{teach,learn,preferences:{...u.preferences,...b.preferences},teaching:b.teaching,learning:b.learning});break;}
case 'exchange':{let es=edges(db.users,db.sessions);must(Array.isArray(b.links)&&b.links.length>=1&&b.links.length<=2,'Invalid exchange');must(new Set(b.links.map(l=>JSON.stringify([l.trainer,l.learner]))).size===b.links.length,'Duplicate teaching link');let links=b.links.map(l=>es.find(e=>e.trainer===l.trainer&&e.learner===l.learner&&e.skill===l.skill));must(links.every(Boolean),'Match no longer eligible');must(!db.exchanges.some(e=>['pending','accepted'].includes(e.status)&&e.links.length===links.length&&links.every(l=>e.links.some(x=>x.trainer===l.trainer&&x.learner===l.learner&&x.skill===l.skill))),'An exchange for these lessons already exists');let participants=[...new Set(links.flatMap(e=>[e.trainer,e.learner]))];must(participants.includes(u.id),'Not a participant');if(links.length>1)must(cycles(es).some(c=>c.links.length===links.length&&c.links.every(e=>links.includes(e))),'Invalid cycle');let e={id:id(),requester:u.id,links,participants,accepted:[u.id],status:'pending',credit:links.length===1};db.exchanges.push(e);participants.filter(x=>x!==u.id).forEach(x=>notify(x,'New exchange request'));break;}
case 'respond':{let e=db.exchanges.find(x=>x.id===b.id);must(member(e,u)&&e.status==='pending','Invalid request');if(!b.accept){e.status='rejected';if(e.community)restore(db,e,[u.id]);e.participants.filter(id=>id!==u.id).forEach(id=>notify(id,'Exchange declined'));}
else{
  const accepted=[...new Set([...e.accepted,u.id])];
  if(accepted.length===e.participants.length){
    if(e.community){
      const participants=db.users.filter(x=>e.participants.includes(x.id)).map(x=>{const q=db.queue.find(y=>y.user===x.id&&y.proposal===e.id);return q?queueProfile(x,q):x;});
      const current=edges(participants,db.sessions,{allSlots:true,community:true});
      const planned=e.rounds.flat().map(slot=>({id:id(),exchange:e.id,...slot,status:'booked',confirmed:[],notes:'',meeting:''}));
      const valid=planned.every(s=>s.date>=new Date().toISOString().slice(0,10)&&current.some(l=>l.trainer===s.trainer&&l.learner===s.learner&&l.skill===s.skill&&l.slots.some(x=>x.date===s.date&&x.start===s.start&&x.end===s.end))&&getUser(s.learner).credits>=price(s.end-s.start));
      if(!valid){e.status='unavailable';restore(db,e);e.participants.forEach(id=>notify(id,'A booking or balance changed. Your search has resumed.'));break;}
      planned.forEach(hold);db.sessions.push(...planned);db.queue=db.queue.filter(q=>q.proposal!==e.id);
    }
    e.status='accepted';e.participants.forEach(id=>notify(id,'Everyone accepted the exchange'));
  }
  e.accepted=accepted;
}break;}
case 'cancelExchange':{let e=db.exchanges.find(x=>x.id===b.id);must(member(e,u),'Invalid exchange');if(e.community&&e.status==='pending')restore(db,e,[u.id]);e.status='cancelled';for(let s of db.sessions.filter(s=>s.exchange===e.id&&s.status==='booked')){release(s);s.status='cancelled';}e.participants.filter(id=>id!==u.id).forEach(id=>notify(id,'Exchange cancelled. Completed sessions are preserved.'));break;}
case 'book':{let e=db.exchanges.find(x=>x.id===b.exchange);must(member(e,u)&&e.status==='accepted','Accept exchange first');let l=e.links.find(x=>x.trainer===b.trainer&&x.learner===b.learner&&x.skill===b.skill);must(l,'Invalid teaching link');must([l.trainer,l.learner].includes(u.id),'Only the teaching pair can book');must(!db.sessions.some(s=>s.exchange===e.id&&s.trainer===l.trainer&&s.learner===l.learner&&s.skill===l.skill&&s.status!=='cancelled'),'This lesson already has a session');let fresh=edges(db.users,db.sessions).find(x=>x.trainer===l.trainer&&x.learner===l.learner&&x.skill===l.skill);let slot=fresh?.slots.find(x=>x.date===b.date&&x.start===b.start);must(slot&&slot.date>=new Date().toISOString().slice(0,10),'Slot unavailable');let s={id:id(),exchange:e.id,trainer:l.trainer,learner:l.learner,skill:l.skill,...slot,status:'booked',confirmed:[],notes:'',meeting:''};if(e.credit)hold(s);db.sessions.push(s);notify(l.trainer,'Session booked');notify(l.learner,'Session booked');break;}
case 'dispute':{
  const s=db.sessions.find(s=>s.id===b.id);
  must(sessionMember(s,u)&&s.escrow==='held'&&String(b.reason||'').trim(),'Dispute unavailable');
  const evidence=safeUrl(b.evidence);s.escrow='disputed';s.dispute={reason:String(b.reason).slice(0,2000),by:u.id,evidence};
  notify(s.trainer,'Session funds frozen for review');notify(s.learner,'Session funds frozen for review');break;
}
case 'resolveDispute':{
  must(u.role==='admin','Admin only');const s=db.sessions.find(s=>s.id===b.id);
  must(s?.escrow==='disputed','Dispute unavailable');const refund=Number(b.refund);
  must(Number.isInteger(refund)&&refund>=0&&refund<=s.amount,'Invalid refund');
  getUser(s.learner).credits+=refund;getUser(s.trainer).credits+=s.amount-refund;
  ledger(s.learner,refund,'Dispute refund',s.id);ledger(s.trainer,s.amount-refund,'Dispute payout',s.id);
  s.escrow='resolved';s.status=s.status==='completed'?'completed':'cancelled';db.audit.push({id:id(),actor:u.id,session:s.id,refund,at:Date.now()});notify(s.trainer,'Session dispute resolved');notify(s.learner,'Session dispute resolved');break;
}
case 'session':{let s=db.sessions.find(x=>x.id===b.id);must(sessionMember(s,u)&&s.status==='booked','Invalid session');if(b.action==='cancel'){must(s.escrow!=='disputed','Moderator review required');release(s);s.status='cancelled';notify(s.trainer,'Session cancelled');notify(s.learner,'Session cancelled');}else if(b.action==='notes'){const meeting=safeUrl(b.meeting);must(u.id===s.trainer||meeting===(s.meeting||''),'Only the trainer can set a meeting link');const resources=safeUrl(b.resources);s.notes=String(b.notes||'').slice(0,4000);s.meeting=meeting;s.resources=resources;s.objectives=String(b.objectives||'').slice(0,2000);}else if(b.action==='complete'){let confirmations=[...new Set([...s.confirmed,u.id])];if(confirmations.length===2){let e=db.exchanges.find(x=>x.id===s.exchange);if(e.credit&&!s.escrow){let learner=getUser(s.learner),trainer=getUser(s.trainer),amount=s.end-s.start;must(learner.credits>=amount,'Insufficient credits');learner.credits-=amount;trainer.credits+=amount;db.transactions.push({id:id(),from:learner.id,to:trainer.id,amount,session:s.id});}s.status='completed';s.completedAt=Date.now();if(s.escrow==='held')s.settleAt=Date.now()+windowHours*3600000;notify(s.learner,'Session completed. You can review your trainer.');notify(s.trainer,'Session completed');}s.confirmed=confirmations;}break;}
case 'roadmap':{let skill=String(b.skill||'').trim();must(skill,'Skill required');let steps=roadmap(skill,b.level,u.preferences.style,u.preferences.goal),source='Template';if(process.env.GEMINI_API_KEY){try{let r=await fetch('https://generativelanguage.googleapis.com/v1beta/models/'+(process.env.GEMINI_MODEL||'gemini-2.5-flash')+':generateContent',{method:'POST',headers:{'Content-Type':'application/json','x-goog-api-key':process.env.GEMINI_API_KEY},body:JSON.stringify({contents:[{parts:[{text:`Return JSON array of four objects with title and task for a ${b.level} learner of ${skill}, style ${u.preferences.style}, goal ${u.preferences.goal}.`}]}],generationConfig:{responseMimeType:'application/json'}}),signal:AbortSignal.timeout(15000)});let j=await r.json();let a=JSON.parse(j.candidates[0].content.parts[0].text);if(Array.isArray(a)&&a.every(x=>typeof x.title==='string'&&typeof x.task==='string')){steps=a.map(x=>({...x,done:false}));source='Gemini';}}catch{}}db.roadmaps.push({id:id(),user:u.id,skill,steps,source});break;}
case 'milestone':{let r=db.roadmaps.find(x=>x.id===b.id&&x.user===u.id);must(r?.steps[b.index],'Invalid milestone');r.steps[b.index].done=!!b.done;break;}
case 'message':{let e=db.exchanges.find(x=>x.id===b.exchange);must(member(e,u)&&String(b.text||'').trim(),'Invalid message');db.messages.push({id:id(),exchange:e.id,user:u.id,text:String(b.text).slice(0,2000),at:new Date().toISOString()});break;}
case 'review':{let s=db.sessions.find(x=>x.id===b.session);must(s?.learner===u.id&&s.status==='completed'&&!db.reviews.some(r=>r.session===s.id),'Review unavailable');must(Number(b.rating)>=1&&Number(b.rating)<=5,'Invalid rating');db.reviews.push({id:id(),session:s.id,trainer:s.trainer,user:u.id,rating:Number(b.rating),text:String(b.text||'').slice(0,2000),criteria:Object.fromEntries(['knowledge','clarity','practical','communication','punctuality','achievement'].filter(k=>[1,2,3,4,5].includes(Number(b[k]))).map(k=>[k,Number(b[k])]))});notify(s.trainer,'New session review');break;}
case 'assessment':db.assessments.push({id:id(),user:u.id,skill:String(b.skill),answer:String(b.answer),at:new Date().toISOString()});break;
case 'report':must(getUser(b.user)&&b.user!==u.id,'Invalid user');db.reports.push({id:id(),reporter:u.id,user:b.user,reason:String(b.reason),status:'open'});break;
case 'block':must(getUser(b.user)&&b.user!==u.id,'Invalid user');u.blocked=[...new Set([...u.blocked,b.user])];break;
case 'read':db.notifications.filter(n=>n.user===u.id).forEach(n=>n.read=true);break;
case 'moderate':must(u.role==='admin','Admin only');{let r=db.reports.find(x=>x.id===b.id);must(r,'Unknown report');r.status='resolved';db.audit.push({id:id(),actor:u.id,report:r.id,at:Date.now()});}break;
case 'logout':delete db.tokens[req.headers.authorization?.replace('Bearer ','')];break;
default:fail('Not found',404);}save();return {ok:true};}
export async function handleRequest(req,res){try{let url=new URL(req.url,'http://localhost');if(url.pathname.startsWith('/api/')){let data=await api(req,res,url);res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(data));}else{let name=url.pathname==='/'?'index.html':url.pathname.slice(1);if(!['index.html','app.js','dashboard.js','style.css'].includes(name))fail('Not found',404);res.writeHead(200,{'X-Content-Type-Options':'nosniff','Referrer-Policy':'same-origin','Content-Security-Policy':"default-src 'self'; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",'Content-Type':{'index.html':'text/html','app.js':'text/javascript','dashboard.js':'text/javascript','style.css':'text/css'}[name]});res.end(fs.readFileSync(new URL('./public/'+name,import.meta.url)));}}catch(e){res.writeHead(e.status||500,{'Content-Type':'application/json'});res.end(JSON.stringify({error:e.status?e.message:'Server error'}));if(!e.status)console.error(e);}}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))http.createServer(handleRequest).listen(Number(process.env.PORT)||3000,'0.0.0.0',()=>console.log('SkillLoop running'));
