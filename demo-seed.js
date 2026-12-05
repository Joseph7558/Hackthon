import { edges } from './engine.js';
import { catalog } from './catalog.js';

const people = [
  ['joseph', 'Joseph', 'cybersecurity', 'sql'],
  ['group-4-1', 'Ananya', 'python', 'ui-ux'],
  ['group-4-2', 'Arjun', 'javascript', 'python'],
  ['group-4-3', 'Meera', 'react', 'javascript'],
  ['group-4-4', 'Nikhil', 'ui-ux', 'react'],
  ['group-6-1', 'Diya', 'excel', 'speaking'],
  ['group-6-2', 'Rahul', 'ml', 'excel'],
  ['group-6-3', 'Sneha', 'photography', 'ml'],
  ['group-6-4', 'Akhil', 'design', 'photography'],
  ['group-6-5', 'Neha', 'sql', 'design'],
  ['group-6-6', 'Vishnu', 'speaking', 'sql'],
  ['group-8-5', 'Priya', 'sql', 'cybersecurity'],
  ['group-8-6', 'Adith', 'design', 'speaking'],
  ['group-8-7', 'Aisha', 'photography', 'design'],
  ['group-8-8', 'Rohan', 'speaking', 'photography']
];

const eight = ['python','javascript','react','ui-ux','excel','design','photography','speaking'];

export function seedDemo(db, { id, hash, preferences }) {
  const date = new Date(Date.now()+86400000).toISOString().slice(0,10);
  const availability = [{ date, start: 1020, end: 1260 }];
  const skill = (key, teaching) => {
    const entry = catalog.find(item => item.id === key);
    return { skill: entry.name, level: teaching ? 4 : 1, ...(teaching ? {} : { target: 3 }) };
  };
  for (const [key, name, teach, learn] of people) {
    const userId = 'demo-v2-'+key;
    const seeded = db.users.find(u => u.id === userId);
    if (seeded) {
      for (const role of ['teaching','learning']) {
        if (seeded[role].length && seeded[role].every(slot => slot.date < date)) seeded[role] = availability;
      }
      continue;
    }
    if (db.users.some(u => u.email === key+'@demo.local')) continue;
    const salt = id();
    const teachSkills = [skill(teach,true)];
    const learnSkills = [skill(learn,false)];
    const index = key.startsWith('group-4-') ? Number(key.at(-1))-1 : key.startsWith('group-8-') ? Number(key.at(-1))-1 : -1;
    if (index >= 0) {
      if (eight[index] !== teach) teachSkills.push(skill(eight[index],true));
      const previous = eight[(index+7)%8];
      if (previous !== learn) learnSkills.push(skill(previous,false));
    }
    db.users.push({ id: userId, name, email: key+'@demo.local', salt,
      password: hash('Demo12345',salt), role:'user', teach:teachSkills, learn:learnSkills,
      preferences, teaching:availability, learning:availability, credits:100, blocked:[] });
  }
  if (db.exchanges.some(e => e.id === 'demo-joseph-incoming-1')) return;
  const joseph = db.users.find(u => u.id === 'demo-v2-joseph');
  const priya = db.users.find(u => u.id === 'demo-v2-group-8-5');
  if (!joseph || !priya) return;
  const link = edges([joseph,priya],db.sessions).find(e =>
    e.trainer === joseph.id && e.learner === priya.id && e.skill === 'Cybersecurity');
  if (!link) return;
  const exchange = { id:'demo-joseph-incoming-1', requester:priya.id, links:[link],
    participants:[priya.id,joseph.id], accepted:[priya.id], status:'pending', credit:true };
  db.exchanges.push(exchange);
  db.notifications.push({ id:'demo-joseph-incoming-notification-1', user:joseph.id,
    message:'Priya requested a Cybersecurity lesson with you.', exchange:exchange.id,
    read:false, at:Date.now() });
}
