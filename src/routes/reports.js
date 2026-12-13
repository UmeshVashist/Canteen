import express from 'express';
import { db } from '../db/index.js';
import { requireAuth } from '../middleware/auth.js';

const router = express.Router();
router.use(requireAuth);

async function fetchReportRows({ role, userLocationId, type = 'all', from, to, item_id, location_id }) {
  const effectiveLocId =
    role === 'admin'
      ? location_id
        ? Number(location_id)
        : null
      : userLocationId;

  const rows = [];

  if (type === 'all' || type === 'sales') {
    let sql = `
      SELECT 'Sale' AS record_type, s.id, l.name AS location_name, i.name AS item_name,
             s.qty, s.unit_price AS rate_rs, s.total_amount AS total_rs,
             '-' AS invoice_number, '-' AS party_name,
             u.name AS created_by_name, s.created_at
      FROM sales s
      JOIN items i ON i.id = s.item_id
      JOIN locations l ON l.id = s.location_id
      LEFT JOIN users u ON u.id = s.created_by
      WHERE 1=1
    `;
    const params = [];
    if (effectiveLocId) {
      sql += ` AND s.location_id = ?`;
      params.push(effectiveLocId);
    }
    if (item_id) {
      sql += ` AND s.item_id = ?`;
      params.push(Number(item_id));
    }
    if (from) {
      sql += ` AND date(s.created_at) >= date(?)`;
      params.push(from);
    }
    if (to) {
      sql += ` AND date(s.created_at) <= date(?)`;
      params.push(to);
    }
    sql += ` ORDER BY s.created_at DESC`;
    const sales = await db.query(sql, params);
    rows.push(...sales);
  }

  if (type === 'all' || type === 'purchases') {
    let sql = `
      SELECT 'Purchase' AS record_type, p.id, l.name AS location_name, i.name AS item_name,
             p.qty, ROUND(p.purchase_rs / NULLIF(p.qty, 0), 2) AS rate_rs, p.purchase_rs AS total_rs,
             p.invoice_number, p.party_name,
             u.name AS created_by_name, p.created_at
      FROM purchases p
      JOIN items i ON i.id = p.item_id
      JOIN locations l ON l.id = p.location_id
      LEFT JOIN users u ON u.id = p.created_by
      WHERE 1=1
    `;
    const params = [];
    if (effectiveLocId) {
      sql += ` AND p.location_id = ?`;
      params.push(effectiveLocId);
    }
    if (item_id) {
      sql += ` AND p.item_id = ?`;
      params.push(Number(item_id));
    }
    if (from) {
      sql += ` AND date(p.created_at) >= date(?)`;
      params.push(from);
    }
    if (to) {
      sql += ` AND date(p.created_at) <= date(?)`;
      params.push(to);
    }
    sql += ` ORDER BY p.created_at DESC`;
    const purchases = await db.query(sql, params);
    rows.push(...purchases);
  }

  rows.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
  return rows;
}

router.get('/data', async (req, res) => {
  try {
    const rows = await fetchReportRows({
      role: req.user.role,
      userLocationId: req.user.location_id,
      ...req.query,
    });
    res.json({ rows });
  } catch (err) {
    console.error('Report data error:', err);
    res.status(500).json({ error: 'Failed to generate report' });
  }
});

router.get('/download', async (req, res) => {
  try {
    const rows = await fetchReportRows({
      role: req.user.role,
      userLocationId: req.user.location_id,
      ...req.query,
    });

    const headers = [
      'Type',
      'ID',
      'Location',
      'Item Name',
      'Qty',
      'Rate (Rs)',
      'Total Amount (Rs)',
      'Invoice Number',
      'Party Name',
      'Recorded By',
      'Date & Time',
    ];

    const escapeCsv = (val) => {
      const s = String(val ?? '');
      if (s.includes(',') || s.includes('"') || s.includes('\n')) {
        return `"${s.replace(/"/g, '""')}"`;
      }
      return s;
    };

    const csvLines = [
      headers.join(','),
      ...rows.map((r) =>
        [
          r.record_type,
          r.id,
          r.location_name,
          r.item_name,
          r.qty,
          r.rate_rs ?? 0,
          r.total_rs ?? 0,
          r.invoice_number,
          r.party_name,
          r.created_by_name || '',
          r.created_at,
        ]
          .map(escapeCsv)
          .join(',')
      ),
    ];

    const filename = `canteen-report-${req.query.type || 'all'}-${new Date().toISOString().slice(0, 10)}.csv`;
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(csvLines.join('\r\n'));
  } catch (err) {
    console.error('Report download error:', err);
    res.status(500).json({ error: 'Failed to download report' });
  }
});

export default router;
