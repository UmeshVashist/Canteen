import express from 'express';
import bcrypt from 'bcryptjs';
import { db } from '../db/index.js';
import { requireAuth, signToken } from '../middleware/auth.js';

const router = express.Router();

router.post('/login', async (req, res) => {
  try {
    const { username, password } = req.body || {};
    if (!username || !password) {
      return res.status(400).json({ error: 'Username and password are required' });
    }

    const user = await db.get(
      `SELECT u.*, l.name AS location_name
       FROM users u
       LEFT JOIN locations l ON l.id = u.location_id
       WHERE LOWER(u.username) = LOWER(?)`,
      [username.trim()]
    );

    if (!user) {
      return res.status(401).json({ error: 'Invalid username or password' });
    }

    if (!user.is_active) {
      return res.status(403).json({ error: 'Your account is inactive. Please contact Admin.' });
    }

    if (user.is_blocked) {
      return res.status(403).json({
        error: 'Account blocked after 5 failed password attempts. Contact Admin to reset your password and unlock.',
        blocked: true,
      });
    }

    const valid = await bcrypt.compare(password, user.password_hash);
    if (!valid) {
      if (user.role !== 'admin') {
        const nextAttempts = Number(user.failed_attempts || 0) + 1;
        const shouldBlock = nextAttempts >= 5 ? 1 : 0;
        await db.run(
          `UPDATE users SET failed_attempts = ?, is_blocked = ? WHERE id = ?`,
          [nextAttempts, shouldBlock, user.id]
        );
        if (shouldBlock) {
          return res.status(403).json({
            error: 'Account blocked after 5 wrong password attempts! Ask Admin to change your password to unlock.',
            blocked: true,
          });
        }
        return res.status(401).json({
          error: `Invalid password. ${5 - nextAttempts} attempt(s) remaining before account is blocked.`,
          attemptsRemaining: 5 - nextAttempts,
        });
      }
      return res.status(401).json({ error: 'Invalid username or password' });
    }

    // Reset failed attempts on successful login
    if (user.failed_attempts > 0) {
      await db.run(`UPDATE users SET failed_attempts = 0 WHERE id = ?`, [user.id]);
    }

    const token = signToken(user);
    res.cookie('canteen_token', token, {
      httpOnly: true,
      sameSite: 'lax',
      maxAge: 24 * 60 * 60 * 1000,
    });

    const safeUser = {
      id: user.id,
      name: user.name,
      username: user.username,
      role: user.role,
      location_id: user.location_id,
      location_name: user.location_name,
      is_active: Boolean(user.is_active),
    };

    return res.json({ user: safeUser, token });
  } catch (err) {
    console.error('Login error:', err);
    return res.status(500).json({ error: 'Login failed' });
  }
});

router.post('/logout', (req, res) => {
  res.clearCookie('canteen_token');
  res.json({ ok: true });
});

router.get('/me', requireAuth, (req, res) => {
  res.json({
    user: {
      id: req.user.id,
      name: req.user.name,
      username: req.user.username,
      role: req.user.role,
      location_id: req.user.location_id,
      location_name: req.user.location_name,
      is_active: Boolean(req.user.is_active),
    },
  });
});

export default router;
