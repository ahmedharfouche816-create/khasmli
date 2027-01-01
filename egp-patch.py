#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""تحويل عرض الأسعار من الدولار للجنيه المصري + شيل الباجر المكرر + شيل خلاصة ميتة.

بيتشاف من .github/workflows/egp-fixes.yml مرة واحدة، وبعدها بيتشال.
كل استبدال بيتأكد إنه لقى النص مرة واحدة بالظبط، وإلا السكربت بيفشل قبل أي كوميت.
"""
import io, json, os, sys

def read(p):
    with io.open(p, encoding='utf-8') as f:
        return f.read()

if 'FALLBACK_RATE' in read('app.js'):
    print('already applied — nothing to do')
    sys.exit(0)

def write(p, s):
    with io.open(p, 'w', encoding='utf-8') as f:
        f.write(s)

def sub(path, old, new, count=1):
    s = read(path)
    n = s.count(old)
    if n != count:
        raise SystemExit('FAIL %s: expected %d occurrences, found %d for: %r' % (path, count, n, old[:80]))
    write(path, s.replace(old, new))

# ---------- 1) app.js ----------
sub('app.js',
"""  function money(n) {
    var v = Number(n);
    if (!isFinite(v)) return '';
    return '$' + (v >= 100 ? Math.round(v) : v.toFixed(2));
  }""",
"""  /* الأسعار مخزّنة بالدولار زي ما بتيجي من الخلاصة، وبتتحوّل للجنيه وقت العرض
     بسعر الصرف اللي السينك بيقيسه من Admitad نفسه ويكتبه في data/index.json. */
  var FALLBACK_RATE = 53.48;
  function rate() {
    var r = state.index && Number(state.index.rate);
    return r > 1 ? r : FALLBACK_RATE;
  }
  function egpText(e) {
    return (e >= 100 ? Math.round(e) : e.toFixed(2)) + ' ج.م';
  }
  function money(n) {
    var v = Number(n);
    if (!isFinite(v)) return '';
    return egpText(v * rate());
  }""")

sub('app.js',
"""  function priceMatch(it) {
    var p = Number(it.p);
    if (state.fPrice === '0-5') return p < 5;
    if (state.fPrice === '5-10') return p >= 5 && p < 10;
    if (state.fPrice === '10-20') return p >= 10 && p < 20;
    if (state.fPrice === '20+') return p >= 20;
    return true;
  }""",
"""  function priceMatch(it) {
    var p = Number(it.p) * rate();          /* السعر بالجنيه */
    if (state.fPrice === '0-5') return p < 300;
    if (state.fPrice === '5-10') return p >= 300 && p < 600;
    if (state.fPrice === '10-20') return p >= 600 && p < 1200;
    if (state.fPrice === '20+') return p >= 1200;
    return true;
  }""")

sub('app.js',
"""    if (state.fPrice) bits.push({ '0-5': 'أقل من $5', '5-10': '$5 إلى $10', '10-20': '$10 إلى $20', '20+': 'أكثر من $20' }[state.fPrice] || '');""",
"""    if (state.fPrice) bits.push({ '0-5': 'أقل من 300 ج.م', '5-10': '300 إلى 600 ج.م', '10-20': '600 إلى 1,200 ج.م', '20+': 'أكثر من 1,200 ج.م' }[state.fPrice] || '');""")

# ---------- 2) صفحات الفلاتر ----------
old_opts = """        <option value="0-5">أقل من $5</option>
        <option value="5-10">$5 – $10</option>
        <option value="10-20">$10 – $20</option>
        <option value="20+">أكثر من $20</option>"""
new_opts = """        <option value="0-5">أقل من 300 ج.م</option>
        <option value="5-10">300 – 600 ج.م</option>
        <option value="10-20">600 – 1,200 ج.م</option>
        <option value="20+">أكثر من 1,200 ج.م</option>"""
for p in ('index.html', 'saved.html', 'search.html', 'seen.html'):
    sub(p, old_opts, new_opts)

# ---------- 3) الفوتر في كل الصفحات ----------
old_foot = 'الأسعار بالدولار الأمريكي كما تظهر على علي إكسبريس، والدفع بالجنيه المصري عند الشراء.'
new_foot = 'الأسعار بالجنيه المصري محوّلة من سعر علي إكسبريس بسعر الصرف وقت آخر تحديث. السعر الملزم هو الظاهر على علي إكسبريس عند الدفع.'
changed = 0
for name in sorted(os.listdir('.')):
    if not name.endswith('.html'):
        continue
    s = read(name)
    if old_foot in s:
        write(name, s.replace(old_foot, new_foot))
        changed += 1
if changed < 25:
    raise SystemExit('FAIL footers: only %d files changed' % changed)

# ---------- 4) scripts/build-sitemap.mjs ----------
sub('scripts/build-sitemap.mjs',
"const STAMP_FILE = 'sm/stamp.txt';",
"""const STAMP_FILE = 'sm/stamp.txt';

/* سعر الصرف بيكتبه السينك في data/index.json كل لفة. الأسعار في D1 بالدولار،
   والعرض بالجنيه — ونفس الرقم اللي Admitad بيطلعه لو طلبت الخلاصة بالجنيه. */
const RATE = (function () {
  try {
    const j = JSON.parse(readFileSync('data/index.json', 'utf8'));
    const r = Number(j.rate);
    return r > 1 ? r : 53.48;
  } catch (e) { return 53.48; }
})();
function egpText(n) {
  const e = Number(n) * RATE;
  return (e >= 100 ? Math.round(e) : e.toFixed(2)) + ' ج.م';
}""")

sub('scripts/build-sitemap.mjs',
"""'<span class="nm">' + esc(t) + '</span><span class="pr">' + Number(r.price || 0).toFixed(2) + ' $</span></a></li>';""",
"""'<span class="nm">' + esc(t) + '</span><span class="pr">' + egpText(r.price) + '</span></a></li>';""")

sub('scripts/build-sitemap.mjs',
"""    '<h1>كل المنتجات</h1><p>صفحة ' + n + ' من ' + pages + ' · ' + slice.length + ' منتج</p>' + pager +""",
"""    '<h1>كل المنتجات</h1><p>صفحة ' + n + ' من ' + pages + ' · ' + slice.length + ' منتج</p>' +""")

sub('scripts/build-sitemap.mjs',
"""const under5 = allRows.filter((r) => Number(r.price) > 0 && Number(r.price) < 5)""",
"""const under5 = allRows.filter((r) => Number(r.price) > 0 && Number(r.price) * RATE < 300)""")

# ---------- 5) functions/p/[id].js ----------
sub('functions/p/[id].js',
"""const UP = 'https://khasmli.ahmedharfouche816.workers.dev';
const SITE = 'https://khasmli.pages.dev';
const HDR = { 'content-type': 'text/html; charset=utf-8' };""",
"""const UP = 'https://khasmli.ahmedharfouche816.workers.dev';
const SITE = 'https://khasmli.pages.dev';
const HDR = { 'content-type': 'text/html; charset=utf-8' };

/* الأسعار في الشرائح بالدولار؛ بنحوّلها للجنيه بسعر الصرف اللي السينك بيقيسه من
   Admitad ويكتبه في data/index.json. لو الملف مش متاح بنستخدم آخر رقم معروف. */
const FALLBACK_RATE = 53.48;
let RATE_CACHE = FALLBACK_RATE;
let RATE_AT = 0;
async function loadRate(env) {
  if (Date.now() - RATE_AT < 600000) return;
  RATE_AT = Date.now();
  try {
    if (!env || !env.ASSETS) return;
    const r = await env.ASSETS.fetch(new Request(SITE + '/data/index.json'));
    if (!r.ok) return;
    const j = await r.json();
    const v = Number(j && j.rate);
    if (v > 1) RATE_CACHE = v;
  } catch (e) {}
}
function egpText(n) {
  const e = Number(n) * RATE_CACHE;
  return (e >= 100 ? Math.round(e) : e.toFixed(2)) + ' ج.م';
}""")

sub('functions/p/[id].js',
"""  const cards = (alts || []).map((a) => '<li><a href="/p/' + encodeURIComponent(a.id) + '">' + esc(a.t) + '</a> — ' + Number(a.p || 0).toFixed(2) + ' $</li>').join('');""",
"""  const cards = (alts || []).map((a) => '<li><a href="/p/' + encodeURIComponent(a.id) + '">' + esc(a.t) + '</a> — ' + egpText(a.p) + '</li>').join('');""")

sub('functions/p/[id].js',
"""  const title = row.t + ' — ' + p.toFixed(2) + ' دولار | خصملي';
  const desc = row.t + '، السعر ' + p.toFixed(2) + ' دولار' +
    (o > p ? ' بدل ' + o.toFixed(2) + ' دولار' : '') + '. شوف السعر الحالي على علي إكسبريس.';""",
"""  const title = row.t + ' — ' + egpText(p) + ' | خصملي';
  const desc = row.t + '، السعر ' + egpText(p) +
    (o > p ? ' بدل ' + egpText(o) : '') + '. شوف السعر الحالي على علي إكسبريس.';""")

sub('functions/p/[id].js',
"""      offers: { '@type': 'Offer', price: p.toFixed(2), priceCurrency: 'USD', url: U, availability: 'https://schema.org/InStock' }""",
"""      offers: { '@type': 'Offer', price: (p * RATE_CACHE).toFixed(2), priceCurrency: 'EGP', url: U, availability: 'https://schema.org/InStock' }""")

sub('functions/p/[id].js',
"""    '<p><b>' + p.toFixed(2) + ' $</b>' + (o > p ? ' <s>' + o.toFixed(2) + ' $</s> <span>خصم ' + d + '%</span>' : '') + '</p>' +""",
"""    '<p><b>' + egpText(p) + '</b>' + (o > p ? ' <s>' + egpText(o) + '</s> <span>خصم ' + d + '%</span>' : '') + '</p>' +""")

sub('functions/p/[id].js',
"""  let row = await fromShard(env, id);""",
"""  await loadRate(env);
  let row = await fromShard(env, id);""")

# ---------- 6) scripts/sync-products.mjs: قياس سعر الصرف ----------
sub('scripts/sync-products.mjs',
"""function rowToItem(cols) {""",
"""/* سعر الصرف اللي Admitad بيحوّل بيه: بنجيب نفس الخلاصة بالدولار وبالجنيه وبنقارن
   أسعار نفس المنتجات. مفيش جدول أسعار محلي بنحافظ عليه — الرقم بيتقاس كل لفة. */
let RATE_INFO = null;
function fetchHead(url, maxBytes) {
  return new Promise((resolve) => {
    const lib = url.startsWith('https:') ? https : http;
    const chunks = [];
    let size = 0;
    let done = false;
    const finish = () => { if (done) return; done = true; resolve(Buffer.concat(chunks).toString('utf8')); };
    try {
      const req = lib.get(url, { headers: { 'User-Agent': 'khasmli-bot/1.0', 'Accept-Encoding': 'identity' }, timeout: 60000 }, res => {
        if (res.statusCode !== 200) { res.resume(); return finish(); }
        res.on('data', c => {
          chunks.push(c); size += c.length;
          if (size >= maxBytes) { try { req.destroy(); } catch (e) {} finish(); }
        });
        res.on('end', finish);
        res.on('error', finish);
      });
      req.on('error', finish);
      req.on('timeout', () => { try { req.destroy(); } catch (e) {} finish(); });
    } catch (e) { finish(); }
  });
}
function priceMapOf(text) {
  const map = new Map();
  const parser = makeParser(cols => {
    if (!cols || cols.length < 9) return;
    const id = String(cols[0] || '').trim();
    const p = Number(String(cols[8] || '').trim());
    if (/^\\d{6,}$/.test(id) && Number.isFinite(p) && p > 0 && !map.has(id)) map.set(id, p);
  });
  parser.push(Buffer.from(text, 'utf8'));
  parser.end();
  return map;
}
async function measureRate(feedUrl) {
  try {
    const usdUrl = feedUrl.replace(/currency=[A-Za-z]+/, 'currency=USD');
    const egpUrl = feedUrl.replace(/currency=[A-Za-z]+/, 'currency=EGP');
    if (usdUrl === egpUrl) return null;
    const both = await Promise.all([fetchHead(usdUrl, 400000), fetchHead(egpUrl, 400000)]);
    const um = priceMapOf(both[0]), em = priceMapOf(both[1]);
    const ratios = [];
    um.forEach((up, id) => {
      const ep = em.get(id);
      if (ep && up > 0) ratios.push(ep / up);
    });
    if (ratios.length < 20) return null;
    ratios.sort((a, b) => a - b);
    const med = ratios[Math.floor(ratios.length / 2)];
    return { rate: Math.round(med * 100) / 100, at: new Date().toISOString(), samples: ratios.length };
  } catch (e) { return null; }
}

function rowToItem(cols) {""")

sub('scripts/sync-products.mjs',
"""  await writeOutput(diag);""",
"""  if (feeds.length) {
    RATE_INFO = await measureRate(feeds[0]);
    console.log('  سعر الصرف: ' + (RATE_INFO ? RATE_INFO.rate + ' ج.م للدولار (' + RATE_INFO.samples + ' عينة)' : 'ما اتقاسش — هنستخدم آخر رقم محفوظ'));
  }
  await writeOutput(diag);""")

sub('scripts/sync-products.mjs',
"""function writeSiteData({ categories, typeNames, updated, outDir = 'data', currency = 'USD' }) {""",
"""function writeSiteData({ categories, typeNames, updated, outDir = 'data', currency = 'EGP' }) {""")

sub('scripts/sync-products.mjs',
"""  const index = JSON.parse(readFileSync('data/index.json', 'utf8'));
  index.diag = diag || [];""",
"""  const index = JSON.parse(readFileSync('data/index.json', 'utf8'));
  /* سعر الصرف: من القياس، وإلا آخر رقم محفوظ من اللفة اللي قبلها */
  if (RATE_INFO && RATE_INFO.rate > 1) {
    index.currency = 'EGP';
    index.rate = RATE_INFO.rate;
    index.rate_at = RATE_INFO.at;
    index.rate_source = 'admitad';
  }
  index.diag = diag || [];""")

# ---------- 7) خلاصة ميتة ----------
s = read('scripts/feed-ids.txt')
lines = [l for l in s.split('\n') if l.strip() != '17192']
write('scripts/feed-ids.txt', '\n'.join(lines))

# ---------- 8) data/index.json: السعر الحالي ----------
idx = json.loads(read('data/index.json'))
idx['currency'] = 'EGP'
idx['rate'] = 53.48
idx['rate_at'] = '2027-01-01T22:00:00.000Z'
idx['rate_source'] = 'admitad'
write('data/index.json', json.dumps(idx, ensure_ascii=False, separators=(',', ':')))

# ---------- 9) إجبار إعادة بناء صفحات /all (البصمة نفسها، فالجوب كان هيعديها) ----------
write('sm/stamp.txt', 'force-egp-20270102')

print('patched ok: footers=%d' % changed)
