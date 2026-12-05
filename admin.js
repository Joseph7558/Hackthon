import { createStore } from './store.js';

const store = createStore({ demo: process.env.DEMO_MODE === '1' });
const { db, version } = await store.load();
const user = db.users.find(u => u.email === process.argv[2]);
if (!user) throw Error('User not found');
user.role = 'admin';
await store.save(db, version);
console.log(store.isRemote ? 'Administrator granted in Redis.' : 'Administrator granted. Restart server.');
