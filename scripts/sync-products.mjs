/**
 * خصملي — سحب المنتجات من خلاصات Admitad (Product Feeds) وكتابة products.json
 *
 * الخلاصات بتتقرا من سر الريبو ADMITAD_FEED_URLS، سطر لكل خلاصة بالشكل:
 *   اسم المتجر|اللينك
 * اللينك هو اللي بيتولّد من لوحة Admitad: Product Feeds → اختار البرنامج والخلاصة → Generate.
 *
 * كل حاجة هنا من الخلاصة نفسها: الاسم، الصورة، السعر، ولينك المنتج المتتبع.
 * مفيش منتج مخترع ولا صورة من عندنا. لو خلاصة رجعت فاضية، المتجر بيتشال.
 */

const MAX_PER_STORE = 20;
const MAX_TOTAL = 60;
const MAX_BYTES = 14 * 1024 * 1024;

const STORE_AR = {
  geekbuying: 'جيك بايينج',
  chicme: 'شيك مي',
  stylewe: 'ستايل وي',
  aliexpress: 'علي إكسبريس',
  alibaba: 'علي بابا',
  banggood: 'بانج جود'
};

function decode(s) {
  return String(s || '')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

function tag(block, name) {
  const m = new RegExp(`<${name}>([\\s\\S]*?)</${name}>`, 'i').exec(block);
  return m ? decode(m[1].replace(/<!\[CDATA\[|\]\]>/g, '')) : '';
}

function slugify(s) {
  return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

async function download(url) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 120000);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { 'User-Agent': 'khasmli-bot/1.0' } });
    if (!res.ok) throw new Error(`feed ${res.status}`);
    const reader = res.body.getReader();
    const chunks = [];
    let total = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      total += value.length;
      if (total > MAX_BYTES) { ctrl.abort(); break; }
    }
    const buf = new Uint8Array(total);
    let off = 0;
    for (const c of chunks) { buf.set(c, off); off += c.length; }
    return new TextDecoder('utf-8').decode(buf.subarray(0, off));
  } finally {
    clearTimeout(timer);
  }
}

export function parseFeed(xml, storeSlug, storeName) {
  const out = [];
  const re = /<offer\b[^>]*>([\s\S]*?)<\/offer>/gi;
  let m;
  while ((m = re.exec(xml))) {
    const block = m[1];
    const name = tag(block, 'name');
    const picture = tag(block, 'picture');
    const url = tag(block, 'url');
    const price = parseFloat(tag(block, 'price'));
    const oldPrice = parseFloat(tag(block, 'oldprice'));
    const currency = tag(block, 'currencyId') || 'USD';
    const available = /available="(true|1)"/i.test(m[0]);
    if (!name || !picture || !url || !isFinite(price) || price <= 0) continue;
    if (!/^https?:\/\//i.test(picture) || !/^https?:\/\//i.test(url)) continue;
    if (!available) continue;
    out.push({
      id: `${storeSlug}-${tag(block, 'id') || Math.abs(hash(name))}`,
      title: name,
      price: price.toFixed(2),
      old_price: isFinite(oldPrice) && oldPrice > price ? oldPrice.toFixed(2) : '',
      currency,
      image: picture.replace(/^http:\/\//i, 'https://'),
      url,
      store: { name: storeName, slug: storeSlug }
    });
  }
  return out;
}

function hash(s) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return h;
}

function sample(list, n) {
  if (list.length <= n) return list;
  const step = Math.floor(list.length / n);
  const out = [];
  for (let i = 0; i < list.length && out.length < n; i += step) out.push(list[i]);
  return out;
}

async function main() {
  const raw = process.env.ADMITAD_FEED_URLS || '';
  const feeds = raw.split('\n').map((l) => l.trim()).filter(Boolean).map((line) => {
    const [name, url] = line.split('|');
    return { name: (name || '').trim(), url: (url || '').trim() };
  }).filter((f) => f.name && f.url);

  if (!feeds.length) {
    console.error('ADMITAD_FEED_URLS is empty - nothing to sync');
    process.exit(1);
  }

  const products = [];
  const report = [];

  for (const feed of feeds) {
    const slug = slugify(feed.name);
    try {
      const xml = await download(feed.url);
      const parsed = parseFeed(xml, slug, STORE_AR[slug] || feed.name);
      const picked = sample(parsed, MAX_PER_STORE);
      products.push(...picked);
      report.push(`${feed.name}: ${parsed.length} offers -> kept ${picked.length}`);
    } catch (e) {
      report.push(`${feed.name}: failed (${e.message})`);
    }
  }

  const final = products.slice(0, MAX_TOTAL);
  const data = { updated: new Date().toISOString(), products: final };

  const fs = await import('node:fs/promises');
  await fs.writeFile(new URL('../products.json', import.meta.url), JSON.stringify(data, null, 2) + '\n', 'utf8');

  report.forEach((r) => console.log(r));
  console.log(`products.json: ${final.length} products`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => { console.error(e); process.exit(1); });
}
