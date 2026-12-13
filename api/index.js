import { createApp } from '../src/app.js';
import { initializeDatabase } from '../src/db/init.js';

const app = createApp();
let initPromise = null;

async function ensureDbInitialized() {
  if (!initPromise) {
    initPromise = initializeDatabase({ seed: false }).catch((err) => {
      initPromise = null;
      throw err;
    });
  }
  await initPromise;
}

export default async function handler(req, res) {
  try {
    await ensureDbInitialized();
    return app(req, res);
  } catch (err) {
    console.error('Vercel handler initialization error:', err);
    return res.status(500).json({
      error: 'Server initialization failed',
      details: err?.message || String(err),
    });
  }
}
