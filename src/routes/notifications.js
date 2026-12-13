import express from 'express';
import { db } from '../db/index.js';
import { requireAuth } from '../middleware/auth.js';
import { broadcastChange } from '../utils/realtime.js';

const router = express.Router();
router.use(requireAuth);

router.get('/', async (req, res) => {
  try {
    let sql = `
      SELECT n.*, l.name AS location_name
      FROM notifications n
      LEFT JOIN locations l ON l.id = n.location_id
      WHERE 1=1
    `;
    const params = [];

    if (req.user.role !== 'admin') {
      sql += ` AND n.for_admin_only = 0 AND (n.location_id = ? OR n.location_id IS NULL)`;
      params.push(req.user.location_id);
    }

    sql += ` ORDER BY n.is_read ASC, n.created_at DESC, n.id DESC LIMIT 100`;

    const notifications = await db.query(sql, params);
    const unreadCount = notifications.filter((n) => !n.is_read).length;
    res.json({ notifications, unreadCount });
  } catch (err) {
    res.status(500).json({ error: 'Failed to load notifications' });
  }
});

router.patch('/:id/read', async (req, res) => {
  try {
    const id = Number(req.params.id);
    await db.run('UPDATE notifications SET is_read = 1 WHERE id = ?', [id]);
    broadcastChange('notifications', { action: 'read' });
    broadcastChange('notifications', { action: 'read_all' });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: 'Failed to mark notification as read' });
  }
});

router.patch('/read-all', async (req, res) => {
  try {
    if (req.user.role === 'admin') {
      await db.run('UPDATE notifications SET is_read = 1');
    } else {
      await db.run(
        'UPDATE notifications SET is_read = 1 WHERE for_admin_only = 0 AND (location_id = ? OR location_id IS NULL)',
        [req.user.location_id]
      );
    }
    broadcastChange('notifications', { action: 'read_all' });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: 'Failed to mark all as read' });
  }
});

export default router;
