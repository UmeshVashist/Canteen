import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

process.env.LOCAL_DB_PATH = ':memory:';

import { initializeDatabase } from '../src/db/init.js';
import { db } from '../src/db/index.js';
import { createApp } from '../src/app.js';

let server;
let baseUrl;

async function req(path, { method = 'GET', body, cookie } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (cookie) headers.Cookie = cookie;
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const setCookie = res.headers.get('set-cookie');
  const text = await res.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    data = text;
  }
  return { status: res.status, data, cookie: setCookie ? setCookie.split(';')[0] : cookie };
}

before(async () => {
  await initializeDatabase({ seed: true });
  const app = createApp();
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  const { port } = server.address();
  baseUrl = `http://127.0.0.1:${port}`;
});

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  db.resetLocalForTests();
});

test('Admin login, non-admin 5-attempt block, and Admin password reset auto-unlock', async () => {
  const adminLogin = await req('/api/auth/login', {
    method: 'POST',
    body: { username: 'admin', password: 'admin123' },
  });
  assert.equal(adminLogin.status, 200);
  assert.equal(adminLogin.data.user.role, 'admin');
  const adminCookie = adminLogin.cookie;

  // 5 wrong password attempts for 'amit' (id 4)
  for (let i = 1; i <= 4; i++) {
    const fail = await req('/api/auth/login', {
      method: 'POST',
      body: { username: 'amit', password: 'wrong' },
    });
    assert.equal(fail.status, 401);
  }
  const fifth = await req('/api/auth/login', {
    method: 'POST',
    body: { username: 'amit', password: 'wrong' },
  });
  assert.equal(fifth.status, 403);
  assert.equal(fifth.data.blocked, true);

  // Even with old right password, amit is blocked
  const blockedAttempt = await req('/api/auth/login', {
    method: 'POST',
    body: { username: 'amit', password: 'user123' },
  });
  assert.equal(blockedAttempt.status, 403);

  // Admin resets amit's password -> auto-unlocks
  const reset = await req('/api/users/4/password', {
    method: 'PATCH',
    cookie: adminCookie,
    body: { password: 'newpass456' },
  });
  assert.equal(reset.status, 200);

  // Amit logs in with new password
  const unlockedLogin = await req('/api/auth/login', {
    method: 'POST',
    body: { username: 'amit', password: 'newpass456' },
  });
  assert.equal(unlockedLogin.status, 200);
  assert.equal(unlockedLogin.data.user.username, 'amit');
});

test('Master item uniqueness, purchase inventory update, admin notifications, and sale auto-calculation', async () => {
  const adminRes = await req('/api/auth/login', {
    method: 'POST',
    body: { username: 'admin', password: 'admin123' },
  });
  const adminCookie = adminRes.cookie;

  const staffRes = await req('/api/auth/login', {
    method: 'POST',
    body: { username: 'rahul', password: 'user123' },
  });
  const staffCookie = staffRes.cookie;

  // Non-admin cannot access users page
  const forbiddenUsers = await req('/api/users', { cookie: staffCookie });
  assert.equal(forbiddenUsers.status, 403);

  // Staff adds new item
  const addItem = await req('/api/items', {
    method: 'POST',
    cookie: staffCookie,
    body: { name: 'Poha Plate', unit: 'plate' },
  });
  assert.equal(addItem.status, 201);
  const itemId = addItem.data.item.id;

  // Duplicate item name rejected
  const dupItem = await req('/api/items', {
    method: 'POST',
    cookie: staffCookie,
    body: { name: 'poha plate', unit: 'plate' },
  });
  assert.equal(dupItem.status, 409);

  // Staff adds purchase -> updates inventory + notifies admin
  const addPur = await req('/api/purchases', {
    method: 'POST',
    cookie: staffCookie,
    body: {
      invoice_number: 'INV-9001',
      party_name: 'Indore Poha Co',
      item_id: itemId,
      qty: 20,
      purchase_rs: 400,
    },
  });
  assert.equal(addPur.status, 201);

  // Check inventory created for location 1
  const invRes = await req('/api/inventory?search=Poha', { cookie: staffCookie });
  assert.equal(invRes.data.inventory.length, 1);
  const invId = invRes.data.inventory[0].id;
  assert.equal(invRes.data.inventory[0].qty, 20);

  // Set 1 pc sale price = 30 and alert qty = 15
  await req(`/api/inventory/${invId}/price`, {
    method: 'PATCH',
    cookie: staffCookie,
    body: { sale_price: 30 },
  });
  await req(`/api/inventory/${invId}/alert`, {
    method: 'PATCH',
    cookie: staffCookie,
    body: { alert_qty: 15 },
  });

  // Staff records sale of 6 qty -> remaining 14 <= alert 15 -> triggers low stock!
  const addSale = await req('/api/sales', {
    method: 'POST',
    cookie: staffCookie,
    body: { item_id: itemId, qty: 6 },
  });
  assert.equal(addSale.status, 201);
  assert.equal(addSale.data.sale.unit_price, 30);
  assert.equal(addSale.data.sale.total_amount, 180);

  // Staff cannot edit or delete sales/purchases
  const staffEditSale = await req(`/api/sales/${addSale.data.sale.id}`, {
    method: 'PUT',
    cookie: staffCookie,
    body: { qty: 2 },
  });
  assert.equal(staffEditSale.status, 403);

  const staffDelPur = await req(`/api/purchases/${addPur.data.purchase.id}`, {
    method: 'DELETE',
    cookie: staffCookie,
  });
  assert.equal(staffDelPur.status, 403);

  // Admin sees notifications for new_item, new_purchase, and low_stock
  const notifs = await req('/api/notifications', { cookie: adminCookie });
  const types = new Set(notifs.data.notifications.map((n) => n.type));
  assert.ok(types.has('new_item'));
  assert.ok(types.has('new_purchase'));
  assert.ok(types.has('low_stock'));
});

test('Dashboard stats, Telegram summary, and Reports CSV download', async () => {
  const adminRes = await req('/api/auth/login', {
    method: 'POST',
    body: { username: 'admin', password: 'admin123' },
  });
  const adminCookie = adminRes.cookie;

  const dash = await req('/api/dashboard', { cookie: adminCookie });
  assert.equal(dash.status, 200);
  assert.ok(dash.data.stats.todaySaleRs > 0);
  assert.ok(dash.data.stats.todayPurchaseRs > 0);

  const tg = await req('/api/dashboard/telegram-summary', { cookie: adminCookie });
  assert.equal(tg.status, 200);
  assert.ok(tg.data.bundles.length >= 3);
  assert.ok(tg.data.bundles[0].recipients.length >= 2);
  assert.ok(tg.data.bundles[0].saleMessage.includes('SALE REPORT'));
  assert.ok(tg.data.bundles[0].purchaseMessage.includes('PURCHASE REPORT'));

  // Test specific date filter on Telegram summary
  const tgDate = await req('/api/dashboard/telegram-summary?date=2025-01-01', { cookie: adminCookie });
  assert.equal(tgDate.status, 200);
  assert.equal(tgDate.data.bundles[0].date, '2025-01-01');

  // Test adding & deleting multiple Telegram Chat IDs for a location
  const addTg = await req('/api/locations/2/telegram', {
    method: 'POST',
    cookie: adminCookie,
    body: { label: 'Accountant', chat_id: '990000111' },
  });
  assert.equal(addTg.status, 201);
  const delTg = await req(`/api/locations/2/telegram/${addTg.data.telegram.id}`, {
    method: 'DELETE',
    cookie: adminCookie,
  });
  assert.equal(delTg.status, 200);

  // Test Inventory SA/NSA and SPS/NSPS filters
  const saInv = await req('/api/inventory?alert_filter=SA&price_filter=SPS', { cookie: adminCookie });
  assert.equal(saInv.status, 200);
  assert.ok(saInv.data.inventory.every((i) => i.alert_qty > 0 && i.sale_price > 0));

  const csv = await req('/api/reports/download?type=all', { cookie: adminCookie });
  assert.equal(csv.status, 200);
  assert.ok(csv.data.includes('Type,ID,Location,Item Name'));
});
