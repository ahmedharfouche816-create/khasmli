// خرائط الموقع من قائمة البقاء (meta.keep_*) مش من كل الجدول.
// السبب: التقليم بينزّل الكتالوج لـ30 ألف، فملف فيه 103 آلاف رابط بيبعت جوجل لصفحات هتختفي.
// قراءة واحدة محدودة، وبدون أي كتابة في D1.
import { writeFileSync, mkdirSync, rmSync } from 'node:fs';

const TOKEN = process.env.CF_API_TOKEN;
const ACCT = process.env.CF_ACCOUNT_ID;
const DB = process.env.CF_D1_DB;
if (!TOKEN || !ACCT || !DB) { console.error('missing CF_API_TOKEN / CF_ACCOUNT_ID / CF_D1_DB'); process.exit(1); }

const API = `https://api.cloudflare.com/client/v4/accounts/${ACCT}/d1/database/${DB}/query`;
const CHUNK = 45000;
const SITE = 'https://khasmli.pages.dev';

async function q(sql, params) {
  const r = await fetch(API, {
    method: 'POST',
    headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' },
    body: JSON.stringify({ sql, params: params || [] })
  });
  const j = await r.json();
  if (!j.success) throw new Error('d1: ' + JSON.stringify(j.errors || j).slice(0, 300));
  const first = (j.result && j.result[0]) || {};
  if (first.success === false) throw new Error('d1 query failed: ' + JSON.stringify(first).slice(0, 300));
  return first.results || [];
}

const rows = await q("SELECT k, v FROM meta WHERE k LIKE 'keep_%' AND k <> 'keep_meta'");
rows.sort((a, b) => Number(String(a.k).slice(5)) - Number(String(b.k).slice(5)));
const ids = [];
const seen = new Set();
for (const r of rows) {
  let arr = [];
  try { arr = JSON.parse(r.v); } catch (e) { console.error('bad chunk', r.k); continue; }
  for (const id of arr) { const s = String(id); if (!seen.has(s)) { seen.add(s); ids.push(s); } }
}
const total = await q('SELECT count(*) AS n FROM products');
const catalogue = Number((total[0] || {}).n || 0);
console.log('keep chunks', rows.length, 'keep ids', ids.length, 'catalogue', catalogue);

if (!ids.length) { console.error('keep list empty — not overwriting the sitemap'); process.exit(1); }
if (ids.length > catalogue) { console.error('keep list bigger than catalogue — looks wrong, stopping'); process.exit(1); }

rmSync('sm', { recursive: true, force: true });
mkdirSync('sm', { recursive: true });

const today = new Date().toISOString().slice(0, 10);
const parts = [];
for (let i = 0, n = 0; i < ids.length; i += CHUNK, n++) {
  const urls = ids.slice(i, i + CHUNK)
    .map((id) => `  <url><loc>${SITE}/p/${encodeURIComponent(id)}</loc></url>`).join('\n');
  writeFileSync(`sm/p-${n}.xml`, `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`);
  parts.push(`  <sitemap><loc>${SITE}/sm/p-${n}.xml</loc><lastmod>${today}</lastmod></sitemap>`);
}
writeFileSync('sm/index.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${parts.join('\n')}\n</sitemapindex>\n`);
writeFileSync('sm/summary.json', JSON.stringify({ generated_at: new Date().toISOString(), source: 'meta.keep_*', keep_ids: ids.length, catalogue, chunks: parts.length }, null, 2) + '\n');
console.log('wrote', parts.length, 'files with', ids.length, 'urls');
