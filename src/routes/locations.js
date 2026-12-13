import express from 'express';
import { db } from '../db/index.js';
import { requireAuth, requireAdmin } from '../middleware/auth.js';
import { broadcastChange } from '../utils/realtime.js';

const router = express.Router();
router.use(requireAuth);

async function attachTelegramChats(locations) {
  const allChats = await db.query('SELECT * FROM location_telegram_chats ORDER BY id ASC');
  return locations.map((loc) => ({
    ...loc,
    telegram_chats: allChats.filter((c) => c.location_id === loc.id),
  }));
}

router.get('/', async (req, res) => {
  try {
    if (req.user.role === 'admin') {
      const locations = await db.query('SELECT * FROM locations ORDER BY id ASC');
      return res.json({ locations: await attachTelegramChats(locations) });
    }
    const locations = await db.query('SELECT * FROM locations WHERE id = ?', [req.user.location_id]);
    return res.json({ locations: await attachTelegramChats(locations) });
  } catch (err) {
    res.status(500).json({ error: 'Failed to load locations' });
  }
});

router.post('/', requireAdmin, async (req, res) => {
  try {
    const { name, address = '', whatsapp_number = '', is_active = 1 } = req.body || {};
    if (!name || !name.trim()) {
      return res.status(400).json({ error: 'Location name is required' });
    }
    const existing = await db.get('SELECT id FROM locations WHERE LOWER(name) = LOWER(?)', [name.trim()]);
    if (existing) {
      return res.status(409).json({ error: 'Location name already exists' });
    }
    const cleanWa = String(whatsapp_number || '').replace(/[^\d]/g, '');
    const result = await db.run(
      `INSERT INTO locations (name, address, whatsapp_number, is_active) VALUES (?, ?, ?, ?)`,
      [name.trim(), address.trim(), cleanWa, is_active ? 1 : 0]
    );
    const location = await db.get('SELECT * FROM locations WHERE id = ?', [result.lastInsertRowid]);
    broadcastChange('locations', { action: 'create' });
    res.status(201).json({ location });
  } catch (err) {
    res.status(500).json({ error: 'Failed to create location' });
  }
});

router.put('/:id', requireAdmin, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { name, address = '', whatsapp_number = '', is_active = 1 } = req.body || {};
    if (!name || !name.trim()) {
      return res.status(400).json({ error: 'Location name is required' });
    }
    const cleanWa = String(whatsapp_number || '').replace(/[^\d]/g, '');
    await db.run(
      `UPDATE locations SET name = ?, address = ?, whatsapp_number = ?, is_active = ? WHERE id = ?`,
      [name.trim(), address.trim(), cleanWa, is_active ? 1 : 0, id]
    );
    const location = await db.get('SELECT * FROM locations WHERE id = ?', [id]);
    broadcastChange('locations', { action: 'update' });
    res.json({ location });
  } catch (err) {
    res.status(500).json({ error: 'Failed to update location' });
  }
});

router.post('/:id/telegram', requireAdmin, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { label = 'Manager', chat_id = '' } = req.body || {};
    const cleanChatId = String(chat_id).trim();
    if (!cleanChatId || !/^-?\d+$/.test(cleanChatId)) {
      return res.status(400).json({ error: 'Valid numeric Telegram Chat ID is required (e.g. 123456789 or -1001234567890)' });
    }
    const result = await db.run(
      `INSERT INTO location_telegram_chats (location_id, label, chat_id) VALUES (?, ?, ?)`,
      [id, String(label || 'Manager').trim(), cleanChatId]
    );
    const entry = await db.get('SELECT * FROM location_telegram_chats WHERE id = ?', [result.lastInsertRowid]);
    broadcastChange('locations', { action: 'telegram_add' });
    res.status(201).json({ telegram: entry });
  } catch (err) {
    res.status(500).json({ error: 'Failed to add Telegram Chat ID' });
  }
});

router.delete('/:id/telegram/:tgId', requireAdmin, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const tgId = Number(req.params.tgId);
    await db.run('DELETE FROM location_telegram_chats WHERE id = ? AND location_id = ?', [tgId, id]);
    broadcastChange('locations', { action: 'telegram_delete' });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: 'Failed to remove Telegram Chat ID' });
  }
});

router.delete('/:id', requireAdmin, async (req, res) => {
  try {
    const id = Number(req.params.id);
    await db.run('DELETE FROM locations WHERE id = ?', [id]);
    broadcastChange('locations', { action: 'delete' });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: 'Failed to delete location' });
  }
});

export default router;
