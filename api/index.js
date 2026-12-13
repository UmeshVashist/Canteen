import express from 'express';
import { createApp } from '../src/app.js';
import { initializeDatabase } from '../src/db/init.js';

const rootApp = express();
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

rootApp.use(async (req, res, next) => {
  try {
    await ensureDbInitialized();
    next();
  } catch (err) {
    console.error('Vercel DB initialization error:', err);
    res.status(500).json({
      error: 'Database initialization failed',
      details: err?.message || String(err),
    });
  }
});

rootApp.use(app);

export default rootApp;
