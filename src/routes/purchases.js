import express from 'express';
import { db } from '../db/index.js';
import { requireAuth, requireAdmin } from '../middleware/auth.js';
import { checkAndNotifyLowStock, notifyAdmin } from '../utils/notifications.js';
import { broadcastChange } from '../utils/realtime.js';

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

    let sql = `
      SELECT p.*, i.name AS item_name, i.unit, l.name AS location_name, u.name AS created_by_name
      FROM purchases p
      JOIN items i ON i.id = p.item_id
      JOIN locations l ON l.id = p.location_id
      LEFT JOIN users u ON u.id = p.created_by
      WHERE 1=1
    `;
    const params = [];
    if (locationId) {
      sql += ` AND p.location_id = ?`;
      params.push(locationId);
    }
    sql += ` ORDER BY p.created_at DESC, p.id DESC`;

    const purchases = await db.query(sql, params);
    res.json({ purchases });
  } catch (err) {
    res.status(500).json({ error: 'Failed to load purchases' });
  }
});

router.post('/', async (req, res) => {
  try {
    const { invoice_number, party_name, item_id, qty, purchase_rs } = req.body || {};
    const locationId =
      req.user.role === 'admin' && req.body?.location_id
        ? Number(req.body.location_id)
        : req.user.location_id;

    if (!locationId) {
      return res.status(400).json({ error: 'Canteen location is required' });
    }
    if (!invoice_number || !String(invoice_number).trim()) {
      return res.status(400).json({ error: 'Invoice number is required' });
    }
    if (!party_name || !String(party_name).trim()) {
      return res.status(400).json({ error: 'Party name is required' });
    }
    const itemIdNum = Number(item_id);
    const qtyNum = Number(qty);
    const rsNum = Number(purchase_rs);

    if (!itemIdNum || Number.isNaN(qtyNum) || qtyNum <= 0) {
      return res.status(400).json({ error: 'Valid item and positive quantity are required' });
    }
    if (Number.isNaN(rsNum) || rsNum < 0) {
      return res.status(400).json({ error: 'Valid purchase amount (Rs.) is required' });
    }

    const item = await db.get('SELECT * FROM items WHERE id = ?', [itemIdNum]);
    if (!item) {
      return res.status(404).json({ error: 'Item not found' });
    }
    const location = await db.get('SELECT * FROM locations WHERE id = ?', [locationId]);
    if (!location) {
      return res.status(404).json({ error: 'Location not found' });
    }

    const result = await db.run(
      `INSERT INTO purchases (location_id, item_id, invoice_number, party_name, qty, purchase_rs, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now', 'localtime'))`,
      [locationId, itemIdNum, String(invoice_number).trim(), String(party_name).trim(), qtyNum, rsNum, req.user.id]
    );

    // Upsert inventory
    const existingInv = await db.get(
      'SELECT * FROM inventory WHERE location_id = ? AND item_id = ?',
      [locationId, itemIdNum]
    );
    if (existingInv) {
      await db.run(
        `UPDATE inventory SET qty = qty + ?, updated_at = datetime('now', 'localtime') WHERE id = ?`,
        [qtyNum, existingInv.id]
      );
    } else {
      await db.run(
        `INSERT INTO inventory (location_id, item_id, qty, sale_price, alert_qty, updated_at)
         VALUES (?, ?, ?, 0, 5, datetime('now', 'localtime'))`,
        [locationId, itemIdNum, qtyNum]
      );
    }

    await checkAndNotifyLowStock(locationId, itemIdNum);

    if (req.user.role !== 'admin') {
      await notifyAdmin({
        locationId,
        type: 'new_purchase',
        title: `New Purchase Added by ${req.user.name}`,
        message: `${req.user.name} added purchase at ${location.name}: ${item.name} x ${qtyNum} ${item.unit} (Rs. ${rsNum}, Invoice: ${String(invoice_number).trim()}, Party: ${String(party_name).trim()}).`,
      });
    }

    const created = await db.get(
      `SELECT p.*, i.name AS item_name, i.unit, l.name AS location_name, u.name AS created_by_name
       FROM purchases p
       JOIN items i ON i.id = p.item_id
       JOIN locations l ON l.id = p.location_id
       LEFT JOIN users u ON u.id = p.created_by
       WHERE p.id = ?`,
      [result.lastInsertRowid]
    );

    broadcastChange('purchases', { action: 'create', locationId });
    res.status(201).json({ purchase: created });
  } catch (err) {
    console.error('Create purchase error:', err);
    res.status(500).json({ error: 'Failed to add purchase' });
  }
});

// Admin-only Edit Purchase
router.put('/:id', requireAdmin, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const existing = await db.get('SELECT * FROM purchases WHERE id = ?', [id]);
    if (!existing) {
      return res.status(404).json({ error: 'Purchase record not found' });
    }

    const { invoice_number, party_name, qty, purchase_rs } = req.body || {};
    const qtyNum = Number(qty);
    const rsNum = Number(purchase_rs);
    if (!invoice_number || !party_name || Number.isNaN(qtyNum) || qtyNum <= 0 || Number.isNaN(rsNum) || rsNum < 0) {
      return res.status(400).json({ error: 'Valid invoice number, party name, qty, and Rs. are required' });
    }

    const delta = qtyNum - Number(existing.qty);
    await db.run(
      `UPDATE purchases SET invoice_number = ?, party_name = ?, qty = ?, purchase_rs = ? WHERE id = ?`,
      [String(invoice_number).trim(), String(party_name).trim(), qtyNum, rsNum, id]
    );

    await db.run(
      `UPDATE inventory SET qty = MAX(0, qty + ?), updated_at = datetime('now', 'localtime')
       WHERE location_id = ? AND item_id = ?`,
      [delta, existing.location_id, existing.item_id]
    );
    await checkAndNotifyLowStock(existing.location_id, existing.item_id);

    const updated = await db.get(
      `SELECT p.*, i.name AS item_name, i.unit, l.name AS location_name, u.name AS created_by_name
       FROM purchases p
       JOIN items i ON i.id = p.item_id
       JOIN locations l ON l.id = p.location_id
       LEFT JOIN users u ON u.id = p.created_by
       WHERE p.id = ?`,
      [id]
    );
    broadcastChange('purchases', { action: 'update', locationId: existing.location_id });
    res.json({ purchase: updated });
  } catch (err) {
    res.status(500).json({ error: 'Failed to update purchase' });
  }
});

// Admin-only Delete Purchase
router.delete('/:id', requireAdmin, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const existing = await db.get('SELECT * FROM purchases WHERE id = ?', [id]);
    if (!existing) {
      return res.status(404).json({ error: 'Purchase record not found' });
    }

    await db.run('DELETE FROM purchases WHERE id = ?', [id]);
    await db.run(
      `UPDATE inventory SET qty = MAX(0, qty - ?), updated_at = datetime('now', 'localtime')
       WHERE location_id = ? AND item_id = ?`,
      [existing.qty, existing.location_id, existing.item_id]
    );
    await checkAndNotifyLowStock(existing.location_id, existing.item_id);

    broadcastChange('purchases', { action: 'delete', locationId: existing.location_id });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: 'Failed to delete purchase' });
  }
});

export default router;
