import 'dotenv/config';
import { initializeDatabase } from './init.js';
import { db } from './index.js';

await initializeDatabase({ seed: false });
console.log(`Database initialized (schema + admin only, no sample data) in mode: ${db.mode()}`);
