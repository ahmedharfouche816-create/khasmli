// مهمة يومية واحدة: خرائط الموقع + صفحات الفهرس، كلها من قائمة البقاء (meta.keep_*).
// السبب: الوركر بيقرا بـOFFSET، فصفحة فهرس عميقة كانت بتكلّف ملايين الصفوف.
// هنا بنقرا الكتالوج مرة واحدة في اليوم، والزيارة بعد كده مش بتلمس D1 خالص.
// مفيش أي كتابة في D1.
import { writeFileSync, mkdirSync, rmSync, readdirSync, unlinkSync, existsSync, readFileSync } from 'node:fs';

const TOKEN = process.env.CF_API_TOKEN;
const ACCT = process.env.CF_ACCOUNT_ID;
const DB = process.env.CF_D1_DB;
if (!TOKEN || !ACCT || !DB) { console.error('missing CF_API_TOKEN / CF_ACCOUNT_ID / CF_D1_DB'); process.exit(1); }

const API = `https://api.cloudflare.com/client/v4/accounts/${ACCT}/d1/database/${DB}/query`;
const CHUNK = 45000;
const PER_PAGE = 960;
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

/* ---------- 0) تخطي البناء لو الكتالوج ما اتغيرش ----------
   data/index.json فيه بصمة updated بيكتبها السينك. لو نفس بصمة آخر بناء ناجح،
   مفيش داعي نقرا D1 خالص: الجوب بيخرج بـ0 صفوف. FORCE=1 بيتخطى البوابة. */
const STAMP_FILE = 'sm/stamp.txt';
function catalogueStamp() {
  try {
    const j = JSON.parse(readFileSync('data/index.json', 'utf8'));
    return String(j.updated || '') + '|' + String(j.total || '');
  } catch (e) { return ''; }
}
const stamp = catalogueStamp();
if (process.env.FORCE !== '1' && stamp && existsSync(STAMP_FILE) && existsSync('sm/index.xml') && existsSync('all.html') && existsSync('pdata')) {
  const prev = readFileSync(STAMP_FILE, 'utf8').trim();
  if (prev === stamp) {
    console.log('catalogue stamp unchanged (' + stamp + ') — nothing to build, zero rows read');
    process.exit(0);
  }
}

const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* ---------- 1) قائمة البقاء ---------- */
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
if (!ids.length) { console.error('keep list empty — not overwriting anything'); process.exit(1); }
if (ids.length > catalogue) { console.error('keep list bigger than catalogue — stopping'); process.exit(1); }

/* ---------- 2) خرائط الموقع ---------- */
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
console.log('sitemap files', parts.length, 'urls', ids.length);

/* ---------- 3) صفحات الفهرس ---------- */
const products = new Map();
for (let i = 0; i < ids.length; i += 300) {
  const batch = ids.slice(i, i + 300);
  const ph = batch.map(() => '?').join(',');
  const rs = await q('SELECT id, title, type, cat, price, old, disc, img, url FROM products WHERE id IN (' + ph + ')', batch);
  for (const r of rs) products.set(String(r.id), r);
  if (i % 3000 === 0) console.log('rows', i, 'of', ids.length);
}
const ordered = ids.filter((id) => products.has(id));
const pages = Math.max(1, Math.ceil(ordered.length / PER_PAGE));
const pageUrl = (n) => n === 1 ? SITE + '/all' : SITE + '/all-' + n + '.html';

for (const f of readdirSync('.')) {
  if (/^all(-\d+)?\.html$/.test(f)) unlinkSync(f);
}

for (let n = 1; n <= pages; n++) {
  const slice = ordered.slice((n - 1) * PER_PAGE, n * PER_PAGE);
  const cards = slice.map((id) => {
    const r = products.get(id);
    const t = String(r.title || '');
    return '<li><a href="/p/' + encodeURIComponent(id) + '">' +
      (r.img ? '<img src="' + esc(r.img) + '" alt="' + esc(t) + '" loading="lazy" width="150" height="150">' : '') +
      '<span class="nm">' + esc(t) + '</span><span class="pr">' + Number(r.price || 0).toFixed(2) + ' $</span></a></li>';
  }).join('');
  const prev = n > 1 ? pageUrl(n - 1) : '';
  const next = n < pages ? pageUrl(n + 1) : '';
  const head = '<meta name="description" content="كل منتجات علي إكسبريس على خصملي، صفحة ' + n + '، بالصور والأسعار.">' +
    '<link rel="canonical" href="' + pageUrl(n) + '">' +
    (prev ? '<link rel="prev" href="' + prev + '">' : '') +
    (next ? '<link rel="next" href="' + next + '">' : '');
  const pager = '<nav class="pager">' +
    (prev ? '<a href="' + prev.replace(SITE, '') + '" rel="prev">السابق</a>' : '') +
    (next ? '<a href="' + next.replace(SITE, '') + '" rel="next">التالي</a>' : '') + '</nav>';
  const html = '<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="UTF-8">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<title>كل المنتجات — صفحة ' + n + ' | خصملي</title>' + head +
    '<link rel="stylesheet" href="/style.css">' +
    '<style>.allgrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:14px;list-style:none;padding:0;margin:18px 0}' +
    '.allgrid li a{display:block;text-decoration:none;color:inherit}.allgrid img{width:100%;height:auto;border-radius:12px;display:block;background:#f2f2f2}' +
    '.allgrid .nm{display:block;font-size:13px;line-height:1.45;margin-top:6px}.allgrid .pr{display:block;font-size:13px;font-weight:700;margin-top:2px}' +
    '.pager{display:flex;gap:12px;justify-content:center;margin:24px 0;font-weight:700}</style></head><body>' +
    '<div style="max-width:1100px;margin:0 auto;padding:20px 16px 40px">' +
    '<h1>كل المنتجات</h1><p>صفحة ' + n + ' من ' + pages + ' · ' + slice.length + ' منتج</p>' + pager +
    '<ul class="allgrid">' + cards + '</ul>' + pager + '<p><a href="/">الرئيسية</a></p></div></body></html>';
  writeFileSync(n === 1 ? 'all.html' : 'all-' + n + '.html', html);
}
console.log('index pages', pages, 'products', ordered.length);

/* ---------- 4) شرائح بيانات المنتجات ----------
   صفحة المنتج لازم ترد 200 من غير ما تلمس D1، حتى لرابط قديم مش في قائمة البقاء.
   فبنكتب الكتالوج كله في شرائح حسب آخر 3 أرقام من الـid: كل شريحة ~116 منتج،
   والزيارة بتقرا شريحة واحدة بس. المنتج اللي اتشال من الجدول مش هيكون في شريحة،
   وساعتها الصفحة بتروح للوركر اللي بيرد 404 من غير ما يقرا صفوف، فبتطلع صفحة "مش متاح". */
const allRows = [];
let cursor = '';
while (true) {
  const batch = await q('SELECT id, title, type, cat, price, old, disc, img, url FROM products WHERE id > ? ORDER BY id LIMIT 5000', [cursor]);
  if (!batch.length) break;
  for (const r of batch) allRows.push(r);
  cursor = String(batch[batch.length - 1].id);
  if (allRows.length % 25000 === 0) console.log('catalogue rows', allRows.length);
}
console.log('catalogue rows read', allRows.length);

rmSync('pdata', { recursive: true, force: true });
mkdirSync('pdata', { recursive: true });
const shards = new Map();
for (const r of allRows) {
  const id = String(r.id);
  const key = id.slice(-3).padStart(3, '0');
  if (!shards.has(key)) shards.set(key, {});
  shards.get(key)[id] = {
    t: r.title || '', ty: r.type || '', c: r.cat || '',
    p: r.price == null ? null : Number(r.price),
    o: r.old == null ? null : Number(r.old),
    d: r.disc == null ? null : Number(r.disc),
    i: r.img || '', u: r.url || ''
  };
}
for (const [key, obj] of shards) writeFileSync('pdata/' + key + '.json', JSON.stringify(obj));
const shardCount = shards.size;
console.log('shards', shardCount, 'products', allRows.length);

writeFileSync(STAMP_FILE, stamp + '\n');
writeFileSync('sm/summary.json', JSON.stringify({
  generated_at: new Date().toISOString(), source: 'meta.keep_*',
  keep_ids: ids.length, catalogue, sitemap_chunks: parts.length,
  index_pages: pages, index_products: ordered.length, per_page: PER_PAGE, shards: shardCount, shard_products: allRows.length
}, null, 2) + '\n');
