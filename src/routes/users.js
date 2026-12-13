import express from 'express';
import bcrypt from 'bcryptjs';
import { db } from '../db/index.js';
import { requireAuth, requireAdmin } from '../middleware/auth.js';
import { broadcastChange } from '../utils/realtime.js';

const router = express.Router();
router.use(requireAuth, requireAdmin);

router.get('/', async (req, res) => {
  try {
    const users = await db.query(
      `SELECT u.id, u.name, u.username, u.role, u.location_id, u.is_active, u.is_blocked, u.failed_attempts, u.created_at,
              l.name AS location_name
       FROM users u
       LEFT JOIN locations l ON l.id = u.location_id
       ORDER BY u.id DESC`
    );
    res.json({ users });
  } catch (err) {
    res.status(500).json({ error: 'Failed to load users' });
  }
});

router.post('/', async (req, res) => {
  try {
    const { name, username, password, role = 'user', location_id, is_active = 1 } = req.body || {};
    if (!name || !username || !password) {
      return res.status(400).json({ error: 'Name, username, and password are required' });
    }
    if (role !== 'admin' && !location_id) {
      return res.status(400).json({ error: 'Canteen location is required for non-admin users' });
    }

    const existing = await db.get('SELECT id FROM users WHERE LOWER(username) = LOWER(?)', [username.trim()]);
    if (existing) {
      return res.status(409).json({ error: 'Username already exists' });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const result = await db.run(
      `INSERT INTO users (name, username, password_hash, role, location_id, is_active, is_blocked, failed_attempts)
       VALUES (?, ?, ?, ?, ?, ?, 0, 0)`,
      [
        name.trim(),
        username.trim(),
        passwordHash,
        role === 'admin' ? 'admin' : 'user',
        location_id ? Number(location_id) : null,
        is_active ? 1 : 0,
      ]
    );

    const created = await db.get(
      `SELECT u.id, u.name, u.username, u.role, u.location_id, u.is_active, u.is_blocked, u.failed_attempts, u.created_at,
              l.name AS location_name
       FROM users u LEFT JOIN locations l ON l.id = u.location_id WHERE u.id = ?`,
      [result.lastInsertRowid]
    );
    broadcastChange('users', { action: 'create' });
    res.status(201).json({ user: created });
  } catch (err) {
    console.error('Create user error:', err);
    res.status(500).json({ error: 'Failed to create user' });
  }
});

router.put('/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { name, username, role, location_id, is_active } = req.body || {};
    if (!name || !username) {
      return res.status(400).json({ error: 'Name and username are required' });
    }

    const duplicate = await db.get(
      'SELECT id FROM users WHERE LOWER(username) = LOWER(?) AND id != ?',
      [username.trim(), id]
    );
    if (duplicate) {
      return res.status(409).json({ error: 'Username already taken by another user' });
    }

    await db.run(
      `UPDATE users SET name = ?, username = ?, role = ?, location_id = ?, is_active = ? WHERE id = ?`,
      [
        name.trim(),
        username.trim(),
        role === 'admin' ? 'admin' : 'user',
        location_id ? Number(location_id) : null,
        is_active ? 1 : 0,
        id,
      ]
    );

    const updated = await db.get(
      `SELECT u.id, u.name, u.username, u.role, u.location_id, u.is_active, u.is_blocked, u.failed_attempts, u.created_at,
              l.name AS location_name
       FROM users u LEFT JOIN locations l ON l.id = u.location_id WHERE u.id = ?`,
      [id]
    );
    broadcastChange('users', { action: 'update' });
    res.json({ user: updated });
  } catch (err) {
    res.status(500).json({ error: 'Failed to update user' });
  }
});

router.patch('/:id/status', async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (id === req.user.id) {
      return res.status(400).json({ error: 'You cannot deactivate your own admin account' });
    }
    const { is_active } = req.body || {};
    await db.run('UPDATE users SET is_active = ? WHERE id = ?', [is_active ? 1 : 0, id]);
    broadcastChange('users', { action: 'status' });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: 'Failed to update user status' });
  }
});

router.patch('/:id/password', async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { password } = req.body || {};
    if (!password || String(password).length < 4) {
      return res.status(400).json({ error: 'New password must be at least 4 characters' });
    }
    const passwordHash = await bcrypt.hash(String(password), 10);
    // Changing password by Admin automatically unlocks the user and resets failed_attempts
    await db.run(
      `UPDATE users SET password_hash = ?, is_blocked = 0, failed_attempts = 0 WHERE id = ?`,
      [passwordHash, id]
    );
    res.json({ ok: true, message: 'Password updated and account unlocked' });
  } catch (err) {
    res.status(500).json({ error: 'Failed to reset password' });
  }
});

router.delete('/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (id === req.user.id) {
      return res.status(400).json({ error: 'You cannot delete your own account' });
    }
    await db.run('DELETE FROM users WHERE id = ?', [id]);
    broadcastChange('users', { action: 'delete' });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: 'Failed to delete user' });
  }
});

export default router;
