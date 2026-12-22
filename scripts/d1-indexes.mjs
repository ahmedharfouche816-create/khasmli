/**
 * فهارس D1 وقياس القراءات
 *
 *   node scripts/d1-indexes.mjs measure   // بيقيس rows_read ووقت كل استعلام قبل الفهارس
 *   node scripts/d1-indexes.mjs apply     // بيشغّل migrations/0001_read_indexes.sql
 *   node scripts/d1-indexes.mjs check     // بيسرد الفهارس الموجودة
 *   node scripts/d1-indexes.mjs measure   // تاني بعد apply للمقارنة
 *
 * محتاج CF_API_TOKEN (D1 Edit) و CF_ACCOUNT_ID و CF_D1_DB، نفس اللي sync-d1.mjs بيستخدمه.
 * بيروح على D1 مباشرة (مش على الوركر) عشان الأرقام تبقى من غير كاش KV.
 */

import { readFile } from 'node:fs/promises';

const DEFAULT_ACC = '2bd5f92ced33c0bc0fd08a4c0501c702';
const DEFAULT_DB = '3c5b9e43-409c-46f9-b885-5a4ca0b4ab7a';

function cfg() {
  return {
    token: process.env.CF_API_TOKEN || '',
    acc: process.env.CF_ACCOUNT_ID || DEFAULT_ACC,
    db: process.env.CF_D1_DB || DEFAULT_DB
  };
}

async function query(c, sql, params) {
  const body = JSON.stringify(params && params.length ? { sql, params } : { sql });
  const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${c.acc}/d1/database/${c.db}/query`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${c.token}`, 'Content-Type': 'application/json' },
    body
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json.success) {
    throw new Error(`D1 ${res.status}: ${JSON.stringify(json.errors || json).slice(0, 300)}`);
  }
  return json.result || [];
}

const NORM = "(' ' || replace(replace(tnorm, '''', ''), '\u2019', '') || ' ')";

const PROBES = [
  { name: 'browse (default disc)', sql: 'SELECT * FROM products ORDER BY disc DESC LIMIT 24 OFFSET 0' },
  { name: 'browse (cat=apparel)', sql: "SELECT * FROM products WHERE cat = 'apparel' ORDER BY disc DESC LIMIT 24 OFFSET 0" },
  { name: 'browse (sort=price)', sql: 'SELECT * FROM products ORDER BY price ASC LIMIT 24 OFFSET 0' },
  { name: 'section deals (12)', sql: 'SELECT * FROM products ORDER BY disc DESC LIMIT 12' },
  { name: 'section under5 (12)', sql: 'SELECT * FROM products WHERE price > 0 AND price < 5 ORDER BY price ASC LIMIT 12' },
  { name: 'section save (12)', sql: 'SELECT * FROM products WHERE old > price ORDER BY (old - price) DESC LIMIT 12' },
  {
    name: 'search watch (24)',
    sql: `SELECT * FROM products WHERE ${NORM} LIKE '% watch%' ORDER BY disc DESC LIMIT 24`
  },
  { name: 'product by id', sql: "SELECT * FROM products WHERE id = '1005013461436951'" }
];

async function measure(c) {
  const out = [];
  for (const p of PROBES) {
    const t0 = Date.now();
    let rows = null, ms = null, err = null;
    try {
      const rs = await query(c, p.sql);
      const first = (rs && rs[0]) || {};
      rows = first.meta ? first.meta.rows_read : null;
      ms = first.meta && first.meta.duration != null ? Math.round(first.meta.duration * 1000) : Date.now() - t0;
    } catch (e) {
      err = String(e.message).slice(0, 120);
    }
    out.push({ name: p.name, rows_read: rows, ms, err });
  }
  return out;
}

async function main() {
  const c = cfg();
  if (!c.token) { console.log('CF_API_TOKEN مش متظبط'); process.exit(1); }
  const mode = process.argv[2] || 'measure';

  if (mode === 'apply') {
    const sqlText = await readFile(new URL('../migrations/0001_read_indexes.sql', import.meta.url), 'utf8');
    const stmts = sqlText.split(';').map((s) => s.replace(/--[^\n]*/g, '').trim()).filter(Boolean);
    for (const s of stmts) {
      const t0 = Date.now();
      try {
        const rs = await query(c, s);
        const meta = (rs && rs[0] && rs[0].meta) || {};
        console.log(`OK  ${(s.split('\n')[0] || '').slice(0, 70)}  rows_read=${meta.rows_read ?? '?'}  ${Date.now() - t0}ms`);
      } catch (e) {
        console.log(`ERR ${s.slice(0, 70)}  ${String(e.message).slice(0, 160)}`);
      }
    }
    return;
  }

  if (mode === 'check') {
    const rs = await query(c, "SELECT name, tbl_name, sql FROM sqlite_master WHERE type = 'index' ORDER BY name");
    const rows = (rs[0] && rs[0].results) || [];
    console.log(JSON.stringify(rows.map((r) => ({ name: r.name, table: r.tbl_name })), null, 1));
    return;
  }

  const out = await measure(c);
  console.log(JSON.stringify(out, null, 1));
}

main().catch((e) => { console.log('FATAL ' + e.message); process.exit(1); });
