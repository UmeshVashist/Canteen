import 'dotenv/config';
import { initializeDatabase } from './db/init.js';
import { db } from './db/index.js';
import { createApp } from './app.js';
import { startAutoTelegramScheduler } from './utils/autoTelegram.js';

const PORT = Number(process.env.PORT || 3000);

async function start() {
  await initializeDatabase({ seed: false });
  const app = createApp();
  app.listen(PORT, () => {
    console.log(`Canteen Management Server running at http://localhost:${PORT}`);
    console.log(`Database mode: ${db.mode()}`);
    startAutoTelegramScheduler();
  });
}

start().catch((err) => {
  console.error('Failed to start server:', err.message || err);
  process.exitCode = 1;
});
