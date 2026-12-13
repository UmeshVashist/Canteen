# CanteenPOS — Multi-Location Canteen Management System

A full-stack Node.js + Express + Cloudflare D1 web application for managing multiple canteen locations, user authentication, sales, purchases, inventory, low-stock alerts, reports, and WhatsApp daily summaries.

## Features
- **Admin-Only User Auth & Management**: Create, edit, delete, activate/deactivate users, and assign canteen locations.
- **5-Attempt Auto-Block & Auto-Unlock**: Non-admin accounts automatically lock after 5 failed password attempts; Admin password reset automatically unlocks the account.
- **Multi-Location Canteen & WhatsApp Settings**: Admin manages locations and per-location WhatsApp numbers; non-admin users are scoped strictly to their assigned location.
- **Dashboard & WhatsApp Share**: Today Sale (Rs. & count), Today Purchase (Qty & Rs.), Last Week & Last Month Sale amounts, plus one-click **WhatsApp Share** generating separate Today Sale & Today Purchase messages per location.
- **Add Sale**: Searchable dropdown showing **only available inventory items**, live stock qty display, **non-editable auto-calculated Amount** (`Sale Price × Qty`), newest entries on top, and **auto-focus back to Input 1** after submission.
- **Purchase & Master Items**: Unique master item names (1 item name added only once), searchable dropdown, Invoice/Party/Qty/Rs. tracking, and **auto-focus back to Input 1**.
- **Inventory**: Item search bar, **Qty Alert Set** button (triggers Notification when stock drops to/below threshold), and **1 Pc Sale Price** button.
- **Notifications**: Low-stock alerts + Admin notifications whenever other users add a new item or purchase.
- **Reports**: Filter by type (Sales/Purchases/All), date range, item name, and location, with **CSV Download**.
- **Edit/Delete Restriction**: Only Admin can edit or delete Sales and Purchases.

## Quick Start (Local)
```bash
npm install
npm start
```
Open `http://localhost:3000`.

### Sample Accounts
- **Admin**: `admin` / `admin123`
- **Main Campus Canteen Staff**: `rahul` / `user123`
- **Hostel Canteen Staff**: `priya` / `user123`
- **Gate 2 Express Kiosk Staff**: `amit` / `user123`

## Connecting to Cloudflare D1
1. Create a Cloudflare D1 database:
   ```bash
   npx wrangler d1 create canteen-db
   ```
2. Apply the schema:
   ```bash
   npx wrangler d1 execute canteen-db --remote --file=./src/db/schema.sql
   ```
3. Set your credentials in `.env`:
   ```env
   CLOUDFLARE_ACCOUNT_ID=your_account_id
   CLOUDFLARE_D1_DATABASE_ID=your_database_id
   CLOUDFLARE_API_TOKEN=your_api_token
   ```
4. Seed initial sample data into Cloudflare D1:
   ```bash
   npm run db:seed
   ```
5. Start the server:
   ```bash
   npm start
   ```

## Run Automated Tests
```bash
npm test
```
