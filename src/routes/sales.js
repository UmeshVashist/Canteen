import express from 'express';
import { db } from '../db/index.js';
import { requireAuth, requireAdmin } from '../middleware/auth.js';
import { checkAndNotifyLowStock } from '../utils/notifications.js';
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
      SELECT s.*, i.name AS item_name, i.unit, l.name AS location_name, u.name AS created_by_name
      FROM sales s
      JOIN items i ON i.id = s.item_id
      JOIN locations l ON l.id = s.location_id
      LEFT JOIN users u ON u.id = s.created_by
      WHERE 1=1
    `;
    const params = [];
    if (locationId) {
      sql += ` AND s.location_id = ?`;
      params.push(locationId);
    }
    sql += ` ORDER BY s.created_at DESC, s.id DESC`;

    const sales = await db.query(sql, params);
    res.json({ sales });
  } catch (err) {
    res.status(500).json({ error: 'Failed to load sales' });
  }
});

router.post('/', async (req, res) => {
  try {
    const { item_id, qty } = req.body || {};
    const locationId =
      req.user.role === 'admin' && req.body?.location_id
        ? Number(req.body.location_id)
        : req.user.location_id;

    if (!locationId) {
      return res.status(400).json({ error: 'Canteen location is required' });
    }

    const itemIdNum = Number(item_id);
    const qtyNum = Number(qty);
    if (!itemIdNum || Number.isNaN(qtyNum) || qtyNum <= 0) {
      return res.status(400).json({ error: 'Valid item and positive quantity are required' });
    }

    const inv = await db.get(
      `SELECT inv.*, i.name AS item_name
       FROM inventory inv
       JOIN items i ON i.id = inv.item_id
       WHERE inv.location_id = ? AND inv.item_id = ?`,
      [locationId, itemIdNum]
    );

    if (!inv || Number(inv.qty) <= 0) {
      return res.status(400).json({ error: 'Selected item is out of stock in inventory' });
    }
    if (Number(inv.qty) < qtyNum) {
      return res.status(400).json({
        error: `Insufficient inventory for ${inv.item_name}. Available: ${inv.qty}, Requested: ${qtyNum}`,
      });
    }

    // Price is strictly picked from inventory sale_price (non-editable)
    const unitPrice = Number(inv.sale_price || 0);
    const totalAmount = Number((unitPrice * qtyNum).toFixed(2));

    const result = await db.run(
      `INSERT INTO sales (location_id, item_id, qty, unit_price, total_amount, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, datetime('now', 'localtime'))`,
      [locationId, itemIdNum, qtyNum, unitPrice, totalAmount, req.user.id]
    );

    await db.run(
      `UPDATE inventory SET qty = qty - ?, updated_at = datetime('now', 'localtime') WHERE id = ?`,
      [qtyNum, inv.id]
    );

    await checkAndNotifyLowStock(locationId, itemIdNum);

    const created = await db.get(
      `SELECT s.*, i.name AS item_name, i.unit, l.name AS location_name, u.name AS created_by_name
       FROM sales s
       JOIN items i ON i.id = s.item_id
       JOIN locations l ON l.id = s.location_id
       LEFT JOIN users u ON u.id = s.created_by
       WHERE s.id = ?`,
      [result.lastInsertRowid]
    );

    broadcastChange('sales', { action: 'create', locationId });
    res.status(201).json({ sale: created });
  } catch (err) {
    console.error('Create sale error:', err);
    res.status(500).json({ error: 'Failed to record sale' });
  }
});

// Admin-only Edit Sale
router.put('/:id', requireAdmin, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const existing = await db.get('SELECT * FROM sales WHERE id = ?', [id]);
    if (!existing) {
      return res.status(404).json({ error: 'Sale record not found' });
    }

    const qtyNum = Number(req.body?.qty);
    if (Number.isNaN(qtyNum) || qtyNum <= 0) {
      return res.status(400).json({ error: 'Valid positive quantity is required' });
    }

    const delta = qtyNum - Number(existing.qty);
    const inv = await db.get(
      'SELECT * FROM inventory WHERE location_id = ? AND item_id = ?',
      [existing.location_id, existing.item_id]
    );

    if (delta > 0 && (!inv || Number(inv.qty) < delta)) {
      return res.status(400).json({ error: 'Insufficient inventory to increase sale quantity' });
    }

    const totalAmount = Number((Number(existing.unit_price) * qtyNum).toFixed(2));
    await db.run(
      `UPDATE sales SET qty = ?, total_amount = ? WHERE id = ?`,
      [qtyNum, totalAmount, id]
    );

    if (inv) {
      await db.run(
        `UPDATE inventory SET qty = MAX(0, qty - ?), updated_at = datetime('now', 'localtime') WHERE id = ?`,
        [delta, inv.id]
      );
      await checkAndNotifyLowStock(existing.location_id, existing.item_id);
    }

    const updated = await db.get(
      `SELECT s.*, i.name AS item_name, i.unit, l.name AS location_name, u.name AS created_by_name
       FROM sales s
       JOIN items i ON i.id = s.item_id
       JOIN locations l ON l.id = s.location_id
       LEFT JOIN users u ON u.id = s.created_by
       WHERE s.id = ?`,
      [id]
    );
    broadcastChange('sales', { action: 'update', locationId: existing.location_id });
    res.json({ sale: updated });
  } catch (err) {
    res.status(500).json({ error: 'Failed to update sale' });
  }
});

// Admin-only Delete Sale
router.delete('/:id', requireAdmin, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const existing = await db.get('SELECT * FROM sales WHERE id = ?', [id]);
    if (!existing) {
      return res.status(404).json({ error: 'Sale record not found' });
    }

    await db.run('DELETE FROM sales WHERE id = ?', [id]);
    await db.run(
      `UPDATE inventory SET qty = qty + ?, updated_at = datetime('now', 'localtime')
       WHERE location_id = ? AND item_id = ?`,
      [existing.qty, existing.location_id, existing.item_id]
    );

    broadcastChange('sales', { action: 'delete', locationId: existing.location_id });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: 'Failed to delete sale' });
  }
});

export default router;
