import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';
import { db } from './index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export async function initializeDatabase({ seed = false } = {}) {
  const schemaPath = path.join(__dirname, 'schema.sql');
  const schemaSql = fs.readFileSync(schemaPath, 'utf8');
  await db.exec(schemaSql);

  // Always ensure at least one Admin account exists so the system is accessible
  const existingUsers = await db.get('SELECT COUNT(*) AS count FROM users');
  if (!existingUsers || Number(existingUsers.count) === 0) {
    const adminHash = await bcrypt.hash('admin123', 10);
    await db.run(
      `INSERT INTO users (name, username, password_hash, role, location_id, is_active, is_blocked, failed_attempts)
       VALUES (?, ?, ?, 'admin', NULL, 1, 0, 0)`,
      ['Super Admin', 'admin', adminHash]
    );
  }

  if (!seed) return;

  const existingLocs = await db.get('SELECT COUNT(*) AS count FROM locations');
  if (existingLocs && Number(existingLocs.count) > 0) {
    return;
  }

  // Optional sample data (only when seed: true, e.g. for automated tests)
  await db.run(
    `INSERT INTO locations (name, address, whatsapp_number, is_active) VALUES (?, ?, ?, 1)`,
    ['Main Campus Canteen', 'Block A, Ground Floor', '919876543210']
  );
  await db.run(
    `INSERT INTO locations (name, address, whatsapp_number, is_active) VALUES (?, ?, ?, 1)`,
    ['Hostel Canteen', 'Boys Hostel Wing B', '919876543211']
  );
  await db.run(
    `INSERT INTO locations (name, address, whatsapp_number, is_active) VALUES (?, ?, ?, 1)`,
    ['Gate 2 Express Kiosk', 'Near Main Gate 2', '919876543212']
  );

  await db.run(`UPDATE users SET location_id = 1 WHERE username = 'admin'`);

  const staffHash = await bcrypt.hash('user123', 10);
  await db.run(
    `INSERT INTO users (name, username, password_hash, role, location_id, is_active, is_blocked, failed_attempts)
     VALUES (?, ?, ?, 'user', 1, 1, 0, 0)`,
    ['Rahul Sharma', 'rahul', staffHash]
  );
  await db.run(
    `INSERT INTO users (name, username, password_hash, role, location_id, is_active, is_blocked, failed_attempts)
     VALUES (?, ?, ?, 'user', 2, 1, 0, 0)`,
    ['Priya Verma', 'priya', staffHash]
  );
  await db.run(
    `INSERT INTO users (name, username, password_hash, role, location_id, is_active, is_blocked, failed_attempts)
     VALUES (?, ?, ?, 'user', 3, 1, 0, 0)`,
    ['Amit Patel', 'amit', staffHash]
  );

  // 3. Seed Master Items (Unique Names)
  const sampleItems = [
    ['Samosa', 'pcs'],
    ['Masala Chai', 'cup'],
    ['Cold Coffee', 'cup'],
    ['Veg Sandwich', 'pcs'],
    ['Paneer Patties', 'pcs'],
    ['Mineral Water 1L', 'bottle'],
    ['Maggi Noodles', 'plate'],
    ['Biscuit Pack', 'pack'],
  ];

  for (const [name, unit] of sampleItems) {
    await db.run(
      `INSERT INTO items (name, unit, created_by) VALUES (?, ?, 1)`,
      [name, unit]
    );
  }

  // 4. Seed Inventory across Locations (with sale_price and alert_qty)
  // Location 1: Main Campus Canteen
  const loc1Inv = [
    [1, 60, 15, 15],  // Samosa: qty 60, price 15, alert 15
    [2, 120, 12, 20], // Masala Chai: qty 120, price 12, alert 20
    [3, 35, 45, 10],  // Cold Coffee: qty 35, price 45, alert 10
    [4, 24, 40, 8],   // Veg Sandwich: qty 24, price 40, alert 8
    [5, 8, 25, 10],   // Paneer Patties: qty 8 (already low stock!), price 25, alert 10
    [6, 50, 20, 12],  // Mineral Water 1L: qty 50, price 20, alert 12
    [7, 30, 35, 10],  // Maggi Noodles: qty 30, price 35, alert 10
    [8, 45, 10, 10],  // Biscuit Pack: qty 45, price 10, alert 10
  ];
  for (const [itemId, qty, salePrice, alertQty] of loc1Inv) {
    await db.run(
      `INSERT INTO inventory (location_id, item_id, qty, sale_price, alert_qty) VALUES (1, ?, ?, ?, ?)`,
      [itemId, qty, salePrice, alertQty]
    );
  }

  // Location 2: Hostel Canteen
  const loc2Inv = [
    [1, 40, 15, 10],
    [2, 90, 12, 20],
    [3, 20, 45, 8],
    [4, 15, 40, 5],
    [6, 40, 20, 10],
    [7, 50, 35, 10],
  ];
  for (const [itemId, qty, salePrice, alertQty] of loc2Inv) {
    await db.run(
      `INSERT INTO inventory (location_id, item_id, qty, sale_price, alert_qty) VALUES (2, ?, ?, ?, ?)`,
      [itemId, qty, salePrice, alertQty]
    );
  }

  // Location 3: Gate 2 Express Kiosk
  const loc3Inv = [
    [1, 25, 15, 10],
    [2, 60, 12, 15],
    [6, 30, 20, 10],
    [8, 30, 10, 10],
  ];
  for (const [itemId, qty, salePrice, alertQty] of loc3Inv) {
    await db.run(
      `INSERT INTO inventory (location_id, item_id, qty, sale_price, alert_qty) VALUES (3, ?, ?, ?, ?)`,
      [itemId, qty, salePrice, alertQty]
    );
  }

  // 5. Seed Sample Purchases (Today + Past Days)
  await db.run(
    `INSERT INTO purchases (location_id, item_id, invoice_number, party_name, qty, purchase_rs, created_by, created_at)
     VALUES (1, 1, 'INV-1001', 'Mahavir Snacks', 80, 720, 2, datetime('now', 'localtime'))`
  );
  await db.run(
    `INSERT INTO purchases (location_id, item_id, invoice_number, party_name, qty, purchase_rs, created_by, created_at)
     VALUES (1, 2, 'INV-1002', 'Assam Tea Traders', 150, 900, 1, datetime('now', 'localtime'))`
  );
  await db.run(
    `INSERT INTO purchases (location_id, item_id, invoice_number, party_name, qty, purchase_rs, created_by, created_at)
     VALUES (2, 7, 'INV-2001', 'Metro Wholesale', 50, 1100, 3, datetime('now', 'localtime', '-2 days'))`
  );

  // 6. Seed Sample Sales (Today + Last Week + Last Month)
  await db.run(
    `INSERT INTO sales (location_id, item_id, qty, unit_price, total_amount, created_by, created_at)
     VALUES (1, 1, 12, 15, 180, 2, datetime('now', 'localtime'))`
  );
  await db.run(
    `INSERT INTO sales (location_id, item_id, qty, unit_price, total_amount, created_by, created_at)
     VALUES (1, 2, 20, 12, 240, 2, datetime('now', 'localtime'))`
  );
  await db.run(
    `INSERT INTO sales (location_id, item_id, qty, unit_price, total_amount, created_by, created_at)
     VALUES (2, 7, 10, 35, 350, 3, datetime('now', 'localtime'))`
  );
  await db.run(
    `INSERT INTO sales (location_id, item_id, qty, unit_price, total_amount, created_by, created_at)
     VALUES (1, 3, 15, 45, 675, 2, datetime('now', 'localtime', '-3 days'))`
  );
  await db.run(
    `INSERT INTO sales (location_id, item_id, qty, unit_price, total_amount, created_by, created_at)
     VALUES (1, 4, 25, 40, 1000, 1, datetime('now', 'localtime', '-12 days'))`
  );

  // 7. Seed Initial Notifications
  await db.run(
    `INSERT INTO notifications (location_id, type, title, message, is_read, for_admin_only)
     VALUES (1, 'low_stock', 'Low Stock Alert: Paneer Patties', 'Paneer Patties at Main Campus Canteen has only 8 pcs left (Alert level: 10). Please purchase!', 0, 0)`
  );
  await db.run(
    `INSERT INTO notifications (location_id, type, title, message, is_read, for_admin_only)
     VALUES (1, 'new_purchase', 'New Purchase Added by Rahul Sharma', 'Rahul Sharma added purchase: Samosa x 80 (Rs. 720, Invoice INV-1001) at Main Campus Canteen.', 0, 1)`
  );

  // 8. Seed Multiple Telegram Chat IDs per Location (for tests)
  await db.run(
    `INSERT INTO location_telegram_chats (location_id, label, chat_id) VALUES (1, 'Canteen Manager', '100000001')`
  );
  await db.run(
    `INSERT INTO location_telegram_chats (location_id, label, chat_id) VALUES (1, 'Owner', '100000002')`
  );
  await db.run(
    `INSERT INTO location_telegram_chats (location_id, label, chat_id) VALUES (2, 'Hostel Manager', '100000003')`
  );
  await db.run(
    `INSERT INTO location_telegram_chats (location_id, label, chat_id) VALUES (3, 'Kiosk Supervisor', '100000004')`
  );
}
