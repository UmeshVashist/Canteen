import express from 'express';
import { db } from '../db/index.js';
import { requireAuth } from '../middleware/auth.js';

const router = express.Router();
router.use(requireAuth);

router.get('/', async (req, res) => {
  try {
    const locationId =
      req.user.role === 'admin'
        ? req.query.location_id
          ? Number(req.query.location_id)
          : null
        : req.user.location_id;

    const locFilter = locationId ? ' AND location_id = ?' : '';
    const params = locationId ? [locationId] : [];

    const todaySales = await db.get(
      `SELECT COUNT(*) AS count, COALESCE(SUM(total_amount), 0) AS total_rs, COALESCE(SUM(qty), 0) AS total_qty
       FROM sales
       WHERE date(created_at) = date('now', 'localtime')${locFilter}`,
      params
    );

    const todayPurchases = await db.get(
      `SELECT COUNT(*) AS count, COALESCE(SUM(qty), 0) AS total_qty, COALESCE(SUM(purchase_rs), 0) AS total_rs
       FROM purchases
       WHERE date(created_at) = date('now', 'localtime')${locFilter}`,
      params
    );

    const lastWeekSales = await db.get(
      `SELECT COALESCE(SUM(total_amount), 0) AS total_rs
       FROM sales
       WHERE date(created_at) >= date('now', 'localtime', '-6 days')${locFilter}`,
      params
    );

    const lastMonthSales = await db.get(
      `SELECT COALESCE(SUM(total_amount), 0) AS total_rs
       FROM sales
       WHERE date(created_at) >= date('now', 'localtime', '-29 days')${locFilter}`,
      params
    );

    const recentSales = await db.query(
      `SELECT s.id, s.qty, s.unit_price, s.total_amount, s.created_at, i.name AS item_name, l.name AS location_name
       FROM sales s
       JOIN items i ON i.id = s.item_id
       JOIN locations l ON l.id = s.location_id
       WHERE 1=1 ${locationId ? 'AND s.location_id = ?' : ''}
       ORDER BY s.created_at DESC, s.id DESC LIMIT 5`,
      params
    );

    const recentPurchases = await db.query(
      `SELECT p.id, p.invoice_number, p.party_name, p.qty, p.purchase_rs, p.created_at, i.name AS item_name, l.name AS location_name
       FROM purchases p
       JOIN items i ON i.id = p.item_id
       JOIN locations l ON l.id = p.location_id
       WHERE 1=1 ${locationId ? 'AND p.location_id = ?' : ''}
       ORDER BY p.created_at DESC, p.id DESC LIMIT 5`,
      params
    );

    res.json({
      stats: {
        todaySaleCount: Number(todaySales?.count || 0),
        todaySaleRs: Number(todaySales?.total_rs || 0),
        todayPurchaseQty: Number(todayPurchases?.total_qty || 0),
        todayPurchaseRs: Number(todayPurchases?.total_rs || 0),
        lastWeekSaleRs: Number(lastWeekSales?.total_rs || 0),
        lastMonthSaleRs: Number(lastMonthSales?.total_rs || 0),
      },
      recentSales,
      recentPurchases,
    });
  } catch (err) {
    console.error('Dashboard error:', err);
    res.status(500).json({ error: 'Failed to load dashboard' });
  }
});

export async function buildTelegramBundles({ role, userLocationId, locationIdQuery, dateQuery }) {
  const locationId =
    role === 'admin'
      ? locationIdQuery
        ? Number(locationIdQuery)
        : null
      : userLocationId;

  const requestedDate = dateQuery && /^\d{4}-\d{2}-\d{2}$/.test(dateQuery) ? dateQuery : null;

  const locations = locationId
    ? await db.query('SELECT * FROM locations WHERE id = ?', [locationId])
    : await db.query('SELECT * FROM locations WHERE is_active = 1 ORDER BY id ASC');

  const dateLabel = requestedDate
    ? new Date(`${requestedDate}T00:00:00`).toLocaleDateString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      })
    : new Date().toLocaleDateString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      });

  const dateFilterSql = requestedDate ? `date(?)` : `date('now', 'localtime')`;
  const bundles = [];

  for (const loc of locations) {
    const salesParams = requestedDate ? [loc.id, requestedDate] : [loc.id];
    const salesRows = await db.query(
      `SELECT i.name AS item_name, SUM(s.qty) AS qty, SUM(s.total_amount) AS amount
       FROM sales s
       JOIN items i ON i.id = s.item_id
       WHERE s.location_id = ? AND date(s.created_at) = ${dateFilterSql}
       GROUP BY s.item_id, i.name
       ORDER BY i.name ASC`,
      salesParams
    );

    const purchaseParams = requestedDate ? [loc.id, requestedDate] : [loc.id];
    const purchaseRows = await db.query(
      `SELECT i.name AS item_name, SUM(p.qty) AS qty, SUM(p.purchase_rs) AS amount
       FROM purchases p
       JOIN items i ON i.id = p.item_id
       WHERE p.location_id = ? AND date(p.created_at) = ${dateFilterSql}
       GROUP BY p.item_id, i.name
       ORDER BY i.name ASC`,
      purchaseParams
    );

    const totalSaleRs = salesRows.reduce((acc, r) => acc + Number(r.amount || 0), 0);
    const totalSaleQty = salesRows.reduce((acc, r) => acc + Number(r.qty || 0), 0);

    const totalPurRs = purchaseRows.reduce((acc, r) => acc + Number(r.amount || 0), 0);
    const totalPurQty = purchaseRows.reduce((acc, r) => acc + Number(r.qty || 0), 0);

    const saleLines = salesRows.length
      ? salesRows.map((r, idx) => `${idx + 1}. ${r.item_name}: ${r.qty} qty = Rs. ${Number(r.amount).toFixed(2)}`).join('\n')
      : 'No sales recorded for this date.';

    const purchaseLines = purchaseRows.length
      ? purchaseRows.map((r, idx) => `${idx + 1}. ${r.item_name}: ${r.qty} qty = Rs. ${Number(r.amount).toFixed(2)}`).join('\n')
      : 'No purchases recorded for this date.';

    const saleMessage =
      `📊 *SALE REPORT (${dateLabel})*\n` +
      `📍 Location: ${loc.name}\n` +
      `------------------\n` +
      `${saleLines}\n` +
      `------------------\n` +
      `Total Qty: ${totalSaleQty}\n` +
      `Total Sale: Rs. ${totalSaleRs.toFixed(2)}`;

    const purchaseMessage =
      `📦 *PURCHASE REPORT (${dateLabel})*\n` +
      `📍 Location: ${loc.name}\n` +
      `------------------\n` +
      `${purchaseLines}\n` +
      `------------------\n` +
      `Total Qty: ${totalPurQty}\n` +
      `Total Purchase: Rs. ${totalPurRs.toFixed(2)}`;

    const recipients = await db.query(
      'SELECT id, label, chat_id FROM location_telegram_chats WHERE location_id = ? ORDER BY id ASC',
      [loc.id]
    );

    bundles.push({
      location_id: loc.id,
      location_name: loc.name,
      date: requestedDate || new Date().toISOString().slice(0, 10),
      recipients,
      saleMessage,
      purchaseMessage,
    });
  }

  return bundles;
}

router.get('/telegram-summary', async (req, res) => {
  try {
    const bundles = await buildTelegramBundles({
      role: req.user.role,
      userLocationId: req.user.location_id,
      locationIdQuery: req.query.location_id,
      dateQuery: req.query.date,
    });
    res.json({
      bundles,
      botConfigured: Boolean(process.env.TELEGRAM_BOT_TOKEN),
    });
  } catch (err) {
    console.error('Telegram summary error:', err);
    res.status(500).json({ error: 'Failed to generate Telegram summary' });
  }
});

export async function sendTelegramMessage(token, chatId, text) {
  const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: chatId,
      text,
      parse_mode: 'Markdown',
    }),
  });
  const data = await res.json();
  if (!res.ok || !data.ok) {
    throw new Error(data.description || `Telegram API error (${res.status})`);
  }
  return data;
}

router.post('/telegram-send', async (req, res) => {
  try {
    const token = process.env.TELEGRAM_BOT_TOKEN;
    if (!token) {
      return res.status(400).json({
        error: 'TELEGRAM_BOT_TOKEN is not set in .env. Please create a free bot via @BotFather and add TELEGRAM_BOT_TOKEN to .env.',
      });
    }

    const { date, location_id, chat_id } = req.body || {};
    const bundles = await buildTelegramBundles({
      role: req.user.role,
      userLocationId: req.user.location_id,
      locationIdQuery: location_id,
      dateQuery: date,
    });

    let sentCount = 0;
    const errors = [];

    for (const b of bundles) {
      const targets = chat_id
        ? b.recipients.filter((r) => String(r.chat_id) === String(chat_id))
        : b.recipients;

      for (const r of targets) {
        try {
          await sendTelegramMessage(token, r.chat_id, b.saleMessage);
          await sendTelegramMessage(token, r.chat_id, b.purchaseMessage);
          sentCount += 2;
        } catch (err) {
          errors.push(`${b.location_name} (${r.label}): ${err.message}`);
        }
      }
    }

    if (sentCount === 0 && errors.length === 0) {
      return res.status(400).json({ error: 'No Telegram Chat IDs configured for the selected location(s).' });
    }

    res.json({
      ok: errors.length === 0,
      sentCount,
      errors,
    });
  } catch (err) {
    console.error('Telegram send error:', err);
    res.status(500).json({ error: err.message || 'Failed to send Telegram report' });
  }
});

export default router;
