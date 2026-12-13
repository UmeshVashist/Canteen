import express from 'express';
import { db } from '../db/index.js';
import { requireAuth } from '../middleware/auth.js';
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

    const search = req.query.search ? `%${req.query.search.trim()}%` : null;
    const onlyAvailable = req.query.available === '1';
    const alertFilter = req.query.alert_filter || 'all';
    const priceFilter = req.query.price_filter || 'all';

    let sql = `
      SELECT inv.id, inv.location_id, inv.item_id, inv.qty, inv.sale_price, inv.alert_qty, inv.updated_at,
             i.name AS item_name, i.unit,
             l.name AS location_name
      FROM inventory inv
      JOIN items i ON i.id = inv.item_id
      JOIN locations l ON l.id = inv.location_id
      WHERE 1=1
    `;
    const params = [];

    if (locationId) {
      sql += ` AND inv.location_id = ?`;
      params.push(locationId);
    }
    if (onlyAvailable) {
      sql += ` AND inv.qty > 0`;
    }
    if (alertFilter === 'SA') {
      sql += ` AND inv.alert_qty > 0`;
    } else if (alertFilter === 'NSA') {
      sql += ` AND (inv.alert_qty IS NULL OR inv.alert_qty <= 0)`;
    }
    if (priceFilter === 'SPS') {
      sql += ` AND inv.sale_price > 0`;
    } else if (priceFilter === 'NSPS') {
      sql += ` AND (inv.sale_price IS NULL OR inv.sale_price <= 0)`;
    }
    if (search) {
      sql += ` AND i.name LIKE ?`;
      params.push(search);
    }

    sql += ` ORDER BY i.name ASC, l.name ASC`;

    const inventory = await db.query(sql, params);
    res.json({ inventory });
  } catch (err) {
    console.error('Inventory list error:', err);
    res.status(500).json({ error: 'Failed to load inventory' });
  }
});

// Button 1: Qty Alert Set
router.patch('/:id/alert', async (req, res) => {
  try {
    const id = Number(req.params.id);
    const alertQty = Number(req.body?.alert_qty);
    if (Number.isNaN(alertQty) || alertQty < 0) {
      return res.status(400).json({ error: 'Valid non-negative alert quantity is required' });
    }

    const inv = await db.get('SELECT * FROM inventory WHERE id = ?', [id]);
    if (!inv) {
      return res.status(404).json({ error: 'Inventory record not found' });
    }
    if (req.user.role !== 'admin' && inv.location_id !== req.user.location_id) {
      return res.status(403).json({ error: 'Access denied for this location' });
    }

    await db.run(
      `UPDATE inventory SET alert_qty = ?, updated_at = datetime('now', 'localtime') WHERE id = ?`,
      [alertQty, id]
    );
    await checkAndNotifyLowStock(inv.location_id, inv.item_id);

    const updated = await db.get('SELECT * FROM inventory WHERE id = ?', [id]);
    broadcastChange('inventory', { action: 'alert', locationId: inv.location_id });
    res.json({ inventory: updated });
  } catch (err) {
    res.status(500).json({ error: 'Failed to update alert quantity' });
  }
});

// Button 2: 1 Piece Sale Price Set
router.patch('/:id/price', async (req, res) => {
  try {
    const id = Number(req.params.id);
    const salePrice = Number(req.body?.sale_price);
    if (Number.isNaN(salePrice) || salePrice < 0) {
      return res.status(400).json({ error: 'Valid non-negative sale price is required' });
    }

    const inv = await db.get('SELECT * FROM inventory WHERE id = ?', [id]);
    if (!inv) {
      return res.status(404).json({ error: 'Inventory record not found' });
    }
    if (req.user.role !== 'admin' && inv.location_id !== req.user.location_id) {
      return res.status(403).json({ error: 'Access denied for this location' });
    }

    await db.run(
      `UPDATE inventory SET sale_price = ?, updated_at = datetime('now', 'localtime') WHERE id = ?`,
      [salePrice, id]
    );

    const updated = await db.get('SELECT * FROM inventory WHERE id = ?', [id]);
    broadcastChange('inventory', { action: 'alert', locationId: inv.location_id });
    res.json({ inventory: updated });
  } catch (err) {
    res.status(500).json({ error: 'Failed to update sale price' });
  }
});

export default router;
