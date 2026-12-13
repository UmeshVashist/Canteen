import fs from 'node:fs';
import path from 'node:path';

function isCloudflareD1Configured() {
  return Boolean(
    process.env.CLOUDFLARE_ACCOUNT_ID &&
    process.env.CLOUDFLARE_D1_DATABASE_ID &&
    process.env.CLOUDFLARE_API_TOKEN
  );
}

let localDb = null;

async function getLocalDb() {
  if (!localDb) {
    const { DatabaseSync } = await import('node:sqlite');
    const defaultLocalPath = process.env.VERCEL
      ? path.join('/tmp', 'canteen.db')
      : path.join(process.cwd(), 'data', 'canteen.db');
    const dbPath = process.env.LOCAL_DB_PATH || defaultLocalPath;
    if (dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    }
    localDb = new DatabaseSync(dbPath);
    localDb.exec('PRAGMA foreign_keys = ON;');
  }
  return localDb;
}

async function d1Request(sql, params = []) {
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
  const databaseId = process.env.CLOUDFLARE_D1_DATABASE_ID;
  const apiToken = process.env.CLOUDFLARE_API_TOKEN;

  const url = `https://api.cloudflare.com/client/v4/accounts/${accountId}/d1/database/${databaseId}/query`;
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${apiToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ sql, params }),
  });

  const payload = await response.json();
  if (!response.ok || !payload.success) {
    const errMsg = payload?.errors?.map((e) => e.message).join('; ') || `Cloudflare D1 error (${response.status})`;
    throw new Error(errMsg);
  }

  // Cloudflare D1 returns an array of statement results
  return payload.result?.[0] || { results: [], meta: {} };
}

export const db = {
  mode() {
    return isCloudflareD1Configured() ? 'cloudflare-d1' : 'local-sqlite';
  },

  async query(sql, params = []) {
    if (isCloudflareD1Configured()) {
      const res = await d1Request(sql, params);
      return res.results || [];
    }
    const stmt = (await getLocalDb()).prepare(sql);
    return stmt.all(...params);
  },

  async get(sql, params = []) {
    if (isCloudflareD1Configured()) {
      const rows = await this.query(sql, params);
      return rows[0] || null;
    }
    const stmt = (await getLocalDb()).prepare(sql);
    return stmt.get(...params) || null;
  },

  async run(sql, params = []) {
    if (isCloudflareD1Configured()) {
      const res = await d1Request(sql, params);
      return {
        lastInsertRowid: res.meta?.last_row_id ?? null,
        changes: res.meta?.changes ?? 0,
      };
    }
    const stmt = (await getLocalDb()).prepare(sql);
    const info = stmt.run(...params);
    return {
      lastInsertRowid: Number(info.lastInsertRowid),
      changes: Number(info.changes),
    };
  },

  async exec(sqlScript) {
    if (isCloudflareD1Configured()) {
      // Split statements safely by semicolon at line ends
      const statements = sqlScript
        .split(/;\s*(?:\r?\n|$)/)
        .map((s) => s.trim())
        .filter((s) => s && !s.startsWith('--'));
      for (const stmt of statements) {
        await d1Request(stmt, []);
      }
      return;
    }
    (await getLocalDb()).exec(sqlScript);
  },

  resetLocalForTests() {
    if (localDb) {
      localDb.close();
      localDb = null;
    }
  },
};
