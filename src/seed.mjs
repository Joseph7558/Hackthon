import {openStore,seed} from './store.mjs';const db=openStore();db.write(s=>seed(s));db.close();console.log('Seed complete. Demo accounts are created only with DEMO_MODE=1.');
