// بناء خرائط الموقع من D1: قراءة واحدة محدودة (keyset، بدون OFFSET وبدون أي كتابة في D1)
import { writeFileSync, mkdirSync, rmSync } from 'node:fs';

const TOKEN = process.env.CF_API_TOKEN;
const ACCT = process.env.CF_ACCOUNT_ID;
const DB = process.env.CF_D1_DB;
if (!TOKEN || !ACCT || !DB) { console.error('missing CF_API_TOKEN / CF_ACCOUNT_ID / CF_D1_DB'); process.exit(1); }

const API = `https://api.cloudflare.com/client/v4/accounts/${ACCT}/d1/database/${DB}/query`;
const BATCH = 10000;
const CHUNK = 45000;
const CAP = 200000;
const SITE = 'https://khasmli.pages.dev';

async function q(sql, params) {
  const r = await fetch(API, {
    method: 'POST',
    headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' },
    body: JSON.stringify({ sql, params })
  });
  const j = await r.json();
  if (!j.success) throw new Error('d1: ' + JSON.stringify(j.errors || j).slice(0, 300));
  const first = (j.result && j.result[0]) || {};
  if (first.success === false) throw new Error('d1 query failed: ' + JSON.stringify(first).slice(0, 300));
  return first.results || [];
}

const ids = [];
let last = '';
while (ids.length < CAP) {
  const rows = await q('SELECT id FROM products WHERE id > ? ORDER BY id LIMIT ?', [last, BATCH]);
  if (!rows.length) break;
  for (const row of rows) ids.push(String(row.id));
  last = String(rows[rows.length - 1].id);
  console.log('read', ids.length);
}
console.log('total ids', ids.length);
if (!ids.length) { console.error('no ids'); process.exit(1); }

rmSync('sm', { recursive: true, force: true });
mkdirSync('sm', { recursive: true });

const today = new Date().toISOString().slice(0, 10);
const parts = [];
for (let i = 0, n = 0; i < ids.length; i += CHUNK, n++) {
  const urls = ids.slice(i, i + CHUNK)
    .map((id) => `  <url><loc>${SITE}/p/${encodeURIComponent(id)}</loc></url>`).join('\n');
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
  writeFileSync(`sm/p-${n}.xml`, xml);
  parts.push(`  <sitemap><loc>${SITE}/sm/p-${n}.xml</loc><lastmod>${today}</lastmod></sitemap>`);
}
writeFileSync('sm/index.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${parts.join('\n')}\n</sitemapindex>\n`);
console.log('files', parts.length + 1, 'urls', ids.length);
