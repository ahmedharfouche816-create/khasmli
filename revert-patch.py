#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""رجوع عن تعديلات العملة: الأسعار ترجع دولار زي ما كانت.
بيفضل من الدفعة: شيل الباجر المكرر فوق الشبكة، وشيل الخلاصة 17192 الميتة.
كل استبدال معكوس بالظبط، وبيتأكد إنه لقى النص مرة واحدة.
"""
import io, os, sys

def read(p):
    with io.open(p, encoding='utf-8') as f:
        return f.read()

def write(p, s):
    with io.open(p, 'w', encoding='utf-8') as f:
        f.write(s)

def sub(path, old, new, count=1):
    s = read(path)
    n = s.count(old)
    if n != count:
        raise SystemExit('FAIL %s: expected %d, found %d for %r' % (path, count, n, old[:70]))
    write(path, s.replace(old, new))

if 'FALLBACK_RATE' not in read('app.js'):
    print('already reverted — nothing to do')
    sys.exit(0)

# ---------- app.js ----------
sub('app.js',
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
  }""",
"""  function money(n) {
    var v = Number(n);
    if (!isFinite(v)) return '';
    return '$' + (v >= 100 ? Math.round(v) : v.toFixed(2));
  }""")

sub('app.js',
"""  function priceMatch(it) {
    var p = Number(it.p) * rate();          /* السعر بالجنيه */
    if (state.fPrice === '0-5') return p < 300;
    if (state.fPrice === '5-10') return p >= 300 && p < 600;
    if (state.fPrice === '10-20') return p >= 600 && p < 1200;
    if (state.fPrice === '20+') return p >= 1200;
    return true;
  }""",
"""  function priceMatch(it) {
    var p = Number(it.p);
    if (state.fPrice === '0-5') return p < 5;
    if (state.fPrice === '5-10') return p >= 5 && p < 10;
    if (state.fPrice === '10-20') return p >= 10 && p < 20;
    if (state.fPrice === '20+') return p >= 20;
    return true;
  }""")

sub('app.js',
"""    if (state.fPrice) bits.push({ '0-5': 'أقل من 300 ج.م', '5-10': '300 إلى 600 ج.م', '10-20': '600 إلى 1,200 ج.م', '20+': 'أكثر من 1,200 ج.م' }[state.fPrice] || '');""",
"""    if (state.fPrice) bits.push({ '0-5': 'أقل من $5', '5-10': '$5 إلى $10', '10-20': '$10 إلى $20', '20+': 'أكثر من $20' }[state.fPrice] || '');""")

# ---------- صفحات الفلاتر ----------
sub('index.html', """        <option value="0-5">أقل من 300 ج.م</option>
        <option value="5-10">300 – 600 ج.م</option>
        <option value="10-20">600 – 1,200 ج.م</option>
        <option value="20+">أكثر من 1,200 ج.م</option>""",
"""        <option value="0-5">أقل من $5</option>
        <option value="5-10">$5 – $10</option>
        <option value="10-20">$10 – $20</option>
        <option value="20+">أكثر من $20</option>""")
for p in ('saved.html', 'search.html', 'seen.html'):
    sub(p, """        <option value="0-5">أقل من 300 ج.م</option>
        <option value="5-10">300 – 600 ج.م</option>
        <option value="10-20">600 – 1,200 ج.م</option>
        <option value="20+">أكثر من 1,200 ج.م</option>""",
"""        <option value="0-5">أقل من $5</option>
        <option value="5-10">$5 – $10</option>
        <option value="10-20">$10 – $20</option>
        <option value="20+">أكثر من $20</option>""")

# ---------- الفوتر في كل الصفحات ----------
old_foot = 'الأسعار بالجنيه المصري محوّلة من سعر علي إكسبريس بسعر الصرف وقت آخر تحديث. السعر الملزم هو الظاهر على علي إكسبريس عند الدفع.'
new_foot = 'الأسعار بالدولار الأمريكي كما تظهر على علي إكسبريس، والدفع بالجنيه المصري عند الشراء.'
changed = 0
for name in sorted(os.listdir('.')):
    if not name.endswith('.html'):
        continue
    s = read(name)
    if old_foot in s:
        write(name, s.replace(old_foot, new_foot))
        changed += 1
if changed < 25:
    raise SystemExit('FAIL footers: only %d reverted' % changed)

# ---------- build-sitemap: نشيل كتلة السعر، ونسيب شيل الباجر ----------
sub('scripts/build-sitemap.mjs',
"""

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
}""", "")

sub('scripts/build-sitemap.mjs',
"""'<span class="nm">' + esc(t) + '</span><span class="pr">' + egpText(r.price) + '</span></a></li>';""",
"""'<span class="nm">' + esc(t) + '</span><span class="pr">' + Number(r.price || 0).toFixed(2) + ' $</span></a></li>';""")

sub('scripts/build-sitemap.mjs',
"""const under5 = allRows.filter((r) => Number(r.price) > 0 && Number(r.price) * RATE < 300)""",
"""const under5 = allRows.filter((r) => Number(r.price) > 0 && Number(r.price) < 5)""")

# ---------- functions/p/[id].js ----------
sub('functions/p/[id].js',
"""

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
}""", "")

sub('functions/p/[id].js',
"""'</a> — ' + egpText(a.p) + '</li>')""",
"""'</a> — ' + Number(a.p || 0).toFixed(2) + ' $</li>')""")

sub('functions/p/[id].js',
"""  const title = row.t + ' — ' + egpText(p) + ' | خصملي';
  const desc = row.t + '، السعر ' + egpText(p) +
    (o > p ? ' بدل ' + egpText(o) : '') + '. شوف السعر الحالي على علي إكسبريس.';""",
"""  const title = row.t + ' — ' + p.toFixed(2) + ' دولار | خصملي';
  const desc = row.t + '، السعر ' + p.toFixed(2) + ' دولار' +
    (o > p ? ' بدل ' + o.toFixed(2) + ' دولار' : '') + '. شوف السعر الحالي على علي إكسبريس.';""")

sub('functions/p/[id].js',
"""price: (p * RATE_CACHE).toFixed(2), priceCurrency: 'EGP'""",
"""price: p.toFixed(2), priceCurrency: 'USD'""")

sub('functions/p/[id].js',
"""'<p><b>' + egpText(p) + '</b>' + (o > p ? ' <s>' + egpText(o) + '</s> <span>خصم ' + d + '%</span>' : '') + '</p>' +""",
"""'<p><b>' + p.toFixed(2) + ' $</b>' + (o > p ? ' <s>' + o.toFixed(2) + ' $</s> <span>خصم ' + d + '%</span>' : '') + '</p>' +""")

sub('functions/p/[id].js',
"""  await loadRate(env);
  let row = await fromShard(env, id);""",
"""  let row = await fromShard(env, id);""")

# ---------- sync-products: نشيل قياس السعر ----------
s = read('scripts/sync-products.mjs')
i = s.find('/* سعر الصرف اللي Admitad بيحوّل بيه')
j = s.find('function rowToItem(cols) {')
if i < 0 or j < 0 or j < i:
    raise SystemExit('FAIL sync: rate block not found')
s = s[:i] + s[j:]
s = s.replace("""  if (feeds.length) {
    RATE_INFO = await measureRate(feeds[0]);
    console.log('  سعر الصرف: ' + (RATE_INFO ? RATE_INFO.rate + ' ج.م للدولار (' + RATE_INFO.samples + ' عينة)' : 'ما اتقاسش — هنستخدم آخر رقم محفوظ'));
  }
""", '')
s = s.replace("function writeSiteData({ categories, typeNames, updated, outDir = 'data', currency = 'EGP' }) {",
              "function writeSiteData({ categories, typeNames, updated, outDir = 'data', currency = 'USD' }) {")
s = s.replace("""  /* سعر الصرف: من القياس، وإلا آخر رقم محفوظ من اللفة اللي قبلها */
  if (RATE_INFO && RATE_INFO.rate > 1) {
    index.currency = 'EGP';
    index.rate = RATE_INFO.rate;
    index.rate_at = RATE_INFO.at;
    index.rate_source = 'admitad';
  }
""", '')
write('scripts/sync-products.mjs', s)

# ---------- data/index.json ----------
import json
idx = json.loads(read('data/index.json'))
idx['currency'] = 'USD'
for k in ('rate', 'rate_at', 'rate_source'):
    idx.pop(k, None)
write('data/index.json', json.dumps(idx, ensure_ascii=False, separators=(',', ':')))

# ---------- تنظيف ----------
for f in ('egp-patch.py', '.github/workflows/egp-fixes.yml'):
    if os.path.exists(f):
        os.remove(f)

# صفحات /all تتبني تاني بالباجر الواحد
write('sm/stamp.txt', 'force-usd-revert-20270102')

print('reverted ok: footers=%d' % changed)
