import express from 'express';
import { db } from '../db/index.js';
import { requireAuth } from '../middleware/auth.js';
import { notifyAdmin } from '../utils/notifications.js';
import { broadcastChange } from '../utils/realtime.js';

const router = express.Router();
router.use(requireAuth);

router.get('/', async (req, res) => {
  try {
    const items = await db.query(
      `SELECT i.*, u.name AS created_by_name
       FROM items i
       LEFT JOIN users u ON u.id = i.created_by
       ORDER BY i.name ASC`
    );
    res.json({ items });
  } catch (err) {
    res.status(500).json({ error: 'Failed to load items' });
  }
});

router.post('/', async (req, res) => {
  try {
    const { name, unit = 'pcs' } = req.body || {};
    if (!name || !name.trim()) {
      return res.status(400).json({ error: 'Item name is required' });
    }
    const cleanName = name.trim();
    const existing = await db.get('SELECT id, name FROM items WHERE LOWER(name) = LOWER(?)', [cleanName]);
    if (existing) {
      return res.status(409).json({ error: `Item "${existing.name}" already exists! One item name can only be added once.` });
    }

    const result = await db.run(
      `INSERT INTO items (name, unit, created_by) VALUES (?, ?, ?)`,
      [cleanName, unit.trim() || 'pcs', req.user.id]
    );
    const item = await db.get('SELECT * FROM items WHERE id = ?', [result.lastInsertRowid]);

    // Notify Admin if a non-admin user added a new item
    if (req.user.role !== 'admin') {
      await notifyAdmin({
        locationId: req.user.location_id,
        type: 'new_item',
        title: `New Item Added by ${req.user.name}`,
        message: `${req.user.name} (${req.user.location_name || 'Canteen'}) added new master item: "${item.name}" (${item.unit}).`,
      });
    }

    broadcastChange('items', { action: 'create' });
    res.status(201).json({ item });
  } catch (err) {
    console.error('Create item error:', err);
    res.status(500).json({ error: 'Failed to add item' });
  }
});

export default router;
