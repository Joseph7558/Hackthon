import {DatabaseSync} from 'node:sqlite';
import {mkdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {randomUUID,randomBytes,scryptSync,timingSafeEqual,createHash} from 'node:crypto';
export const id=()=>randomUUID();
export const token=()=>randomBytes(32).toString('hex');
export const hash=t=>createHash('sha256').update(t).digest('hex');
export function passwordHash(p){const salt=randomBytes(16).toString('hex');return salt+':'+scryptSync(p,salt,64).toString('hex');}
export function passwordOK(p,h){try{const [salt,key]=h.split(':');return timingSafeEqual(Buffer.from(key,'hex'),scryptSync(p,salt,64));}catch{return false;}}
const blank=()=>({users:[],auth:[],exchanges:[],sessions:[],transactions:[],reviews:[],roadmaps:[],messages:[],notifications:[],reports:[],resets:[],skills:[]});
export function openStore(dir=process.env.DATA_DIR||'./data'){
 mkdirSync(dir,{recursive:true});const db=new DatabaseSync(resolve(dir,'skillloop.sqlite'));db.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS state (id INTEGER PRIMARY KEY CHECK(id=1), body TEXT NOT NULL)');db.prepare('INSERT OR IGNORE INTO state VALUES(1,?)').run(JSON.stringify(blank()));
 const read=()=>({...blank(),...JSON.parse(db.prepare('SELECT body FROM state WHERE id=1').get().body)});
 const write=fn=>{db.exec('BEGIN IMMEDIATE');try{const s=read(),result=fn(s);db.prepare('UPDATE state SET body=? WHERE id=1').run(JSON.stringify(s));db.exec('COMMIT');return result;}catch(e){db.exec('ROLLBACK');throw e;}};
 return {read,write,close:()=>db.close()};
}
export const demoPassword='SkillLoop123!';
export function seed(s,demo=process.env.DEMO_MODE==='1'){
 const add=(name,email,pass,role='user',teaches=[],learns=[])=>{if(s.users.some(u=>u.email===email))return;const user={id:id(),name,email,password:passwordHash(pass),role,bio:'Peer learning enthusiast',city:'Kannur',languages:['Malayalam','English'],interests:['Technology','Design'],goal:'Career growth',offset:330,discoverable:true,credits:demo?60:0,blocked:[],verified:[],createdAt:Date.now(),teach:teaches.map((name,i)=>({id:`t${i}`,name,level:'Advanced',languages:['Malayalam','English'],style:'Practical',mode:'Online',format:'One-to-one',method:'Live',pace:'Moderate',capacity:1})),learn:learns.map((name,i)=>({id:`l${i}`,name,current:'Beginner',target:'Intermediate',languages:['Malayalam','English'],style:'Practical',mode:'Online',format:'One-to-one',method:'Live',pace:'Moderate',duration:30,goal:'Build a project',deadline:''})),availability:Array.from({length:7},(_,day)=>({day,start:'18:00',end:'21:00',role:'both',flex:false}))};s.users.push(user);if(demo)s.transactions.push({id:id(),userId:user.id,amount:60,reason:'Demo welcome balance',createdAt:Date.now()});};
 if(demo){for(const [name,email,t,l] of [['Asha','asha',['Python'],['Cybersecurity']],['Basil','basil',['Cybersecurity'],['UI/UX']],['Chitra','chitra',['UI/UX'],['Python']],['Dev','dev',['Cybersecurity'],['Python']],['Esha','esha',['React'],['Python']],['Farhan','farhan',['JavaScript'],['React']],['Gauri','gauri',['Python'],['JavaScript']],['Hari','hari',['Machine Learning'],['Python']],['Isha','isha',['Photography'],['UI/UX']],['Jin','jin',['Excel'],['Photography']],['Kiran','kiran',['React'],['Machine Learning']],['Leena','leena',['Public Speaking'],['Excel']]])add(name,email+'@demo.local',demoPassword,'user',t,l);add('Demo Admin','admin@demo.local',demoPassword,'admin');}
 else if(process.env.ADMIN_EMAIL&&process.env.ADMIN_PASSWORD){if(process.env.ADMIN_PASSWORD.length<12)throw Error('ADMIN_PASSWORD must be at least 12 characters');add('Administrator',process.env.ADMIN_EMAIL.toLowerCase(),process.env.ADMIN_PASSWORD,'admin');}
 for(const name of ['Python','Cybersecurity','UI/UX','React','JavaScript','Machine Learning','Photography','Excel','Public Speaking','Node.js','SQL','Graphic Design'])if(!s.skills.some(x=>x.name===name))s.skills.push({id:id(),name,category:['Photography','Graphic Design','UI/UX'].includes(name)?'Design':'General'});
}
