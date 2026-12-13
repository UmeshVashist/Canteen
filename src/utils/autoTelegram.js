import { db } from '../db/index.js';
import { buildTelegramBundles, sendTelegramMessage } from '../routes/dashboard.js';

function getLocalYesterdayDate() {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export async function runAutoTelegramCheck() {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) return;

  const yesterday = getLocalYesterdayDate();
  const alreadySent = await db.get(
    'SELECT report_date FROM telegram_auto_dispatch_log WHERE report_date = ?',
    [yesterday]
  );
  if (alreadySent) return;

  const bundles = await buildTelegramBundles({
    role: 'admin',
    userLocationId: null,
    locationIdQuery: null,
    dateQuery: yesterday,
  });

  let sentCount = 0;
  for (const b of bundles) {
    for (const r of b.recipients || []) {
      try {
        await sendTelegramMessage(token, r.chat_id, b.saleMessage);
        await sendTelegramMessage(token, r.chat_id, b.purchaseMessage);
        sentCount += 2;
      } catch (err) {
        console.error(`Auto-Telegram failed for ${b.location_name} (${r.label}):`, err.message);
      }
    }
  }

  await db.run(
    `INSERT OR IGNORE INTO telegram_auto_dispatch_log (report_date, sent_count, sent_at)
     VALUES (?, ?, datetime('now', 'localtime'))`,
    [yesterday, sentCount]
  );

  if (sentCount > 0) {
    console.log(`Auto-Telegram dispatched ${sentCount} report messages for ${yesterday}`);
  }
}

export function startAutoTelegramScheduler() {
  // Check 10s after startup, then every 60s so reports auto-send right after midnight
  setTimeout(() => {
    runAutoTelegramCheck().catch((err) => console.error('Auto-Telegram check error:', err));
  }, 10000);

  setInterval(() => {
    runAutoTelegramCheck().catch((err) => console.error('Auto-Telegram check error:', err));
  }, 60000);
}
