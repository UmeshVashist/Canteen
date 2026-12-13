import { db } from '../db/index.js';

export async function checkAndNotifyLowStock(locationId, itemId) {
  const inv = await db.get(
    `SELECT inv.qty, inv.alert_qty, i.name AS item_name, i.unit, l.name AS location_name
     FROM inventory inv
     JOIN items i ON i.id = inv.item_id
     JOIN locations l ON l.id = inv.location_id
     WHERE inv.location_id = ? AND inv.item_id = ?`,
    [locationId, itemId]
  );

  if (!inv) return;

  if (Number(inv.qty) <= Number(inv.alert_qty)) {
    const title = `Low Stock Alert: ${inv.item_name}`;
    const existing = await db.get(
      `SELECT id FROM notifications
       WHERE location_id = ? AND type = 'low_stock' AND title = ? AND is_read = 0`,
      [locationId, title]
    );

    const message = `${inv.item_name} at ${inv.location_name} has only ${inv.qty} ${inv.unit} left (Alert threshold: ${inv.alert_qty}). Please purchase!`;

    if (existing) {
      await db.run(
        `UPDATE notifications SET message = ?, created_at = datetime('now', 'localtime') WHERE id = ?`,
        [message, existing.id]
      );
    } else {
      await db.run(
        `INSERT INTO notifications (location_id, type, title, message, is_read, for_admin_only, created_at)
         VALUES (?, 'low_stock', ?, ?, 0, 0, datetime('now', 'localtime'))`,
        [locationId, title, message]
      );
    }
  }
}

export async function notifyAdmin({ locationId, type, title, message }) {
  await db.run(
    `INSERT INTO notifications (location_id, type, title, message, is_read, for_admin_only, created_at)
     VALUES (?, ?, ?, ?, 0, 1, datetime('now', 'localtime'))`,
    [locationId || null, type, title, message]
  );
}
