#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""كروت /all تبقى زي كروت الرئيسية (خصم + سعر قديم + CTA)، وتنويع عروض اليوم."""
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

if 'spreadDeals' in read('app.js'):
    print('already applied — nothing to do')
    sys.exit(0)

# ---------- 1) كارت /all ----------
sub('scripts/build-sitemap.mjs',
"""  const cards = slice.map((id) => {
    const r = products.get(id);
    const t = String(r.title || '');
    return '<li><a href="/p/' + encodeURIComponent(id) + '">' +
      (r.img ? '<img src="' + esc(r.img) + '" alt="' + esc(t) + '" loading="lazy" width="150" height="150">' : '') +
      '<span class="nm">' + esc(t) + '</span><span class="pr">' + Number(r.price || 0).toFixed(2) + ' $</span></a></li>';
  }).join('');""",
"""  const cards = slice.map((id) => {
    const r = products.get(id);
    const t = String(r.title || '');
    const price = Number(r.price || 0);
    const old = Number(r.old || 0);
    const d = Math.round(Number(r.disc || 0));
    const badge = d >= 5 ? '<span class="ag-b">-' + d + '%</span>' : '';
    const oldHtml = old > price ? '<s class="ag-o">' + old.toFixed(2) + ' $</s>' : '';
    const href = '/p/' + encodeURIComponent(id);
    return '<li><a class="ag-m" href="' + href + '">' +
      (r.img ? '<img src="' + esc(r.img) + '" alt="' + esc(t) + '" loading="lazy" width="150" height="150">' : '') +
      badge + '</a>' +
      '<a class="nm" href="' + href + '">' + esc(t) + '</a>' +
      '<span class="ag-p"><b>' + price.toFixed(2) + ' $</b>' + oldHtml + '</span>' +
      '<a class="ag-c" href="/go?p=' + encodeURIComponent(id) + '" rel="nofollow sponsored">عرض المنتج</a></li>';
  }).join('');""")

sub('scripts/build-sitemap.mjs',
"""'<style>.allgrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:14px;list-style:none;padding:0;margin:18px 0}' +
    '.allgrid li a{display:block;text-decoration:none;color:inherit}.allgrid img{width:100%;height:auto;border-radius:12px;display:block;background:#f2f2f2}' +
    '.allgrid .nm{display:block;font-size:13px;line-height:1.45;margin-top:6px}.allgrid .pr{display:block;font-size:13px;font-weight:700;margin-top:2px}' +
    '.pager{display:flex;gap:12px;justify-content:center;margin:24px 0;font-weight:700}</style></head><body>' +""",
"""'<style>.allgrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:14px;list-style:none;padding:0;margin:18px 0}' +
    '.allgrid li{display:flex;flex-direction:column}.allgrid a{text-decoration:none;color:inherit}' +
    '.allgrid img{width:100%;height:auto;border-radius:12px;display:block;background:#f2f2f2}' +
    '.allgrid .ag-m{position:relative;display:block}' +
    '.allgrid .ag-b{position:absolute;top:8px;left:8px;background:#e8590c;color:#fff;font-size:12px;font-weight:700;padding:2px 7px;border-radius:999px}' +
    '.allgrid .nm{display:block;font-size:13px;line-height:1.45;margin-top:6px}' +
    '.allgrid .ag-p{display:block;font-size:13px;margin-top:2px}.allgrid .ag-p b{font-weight:700}' +
    '.allgrid .ag-o{color:#8a8a8a;font-weight:400;font-size:12px;margin-inline-start:6px}' +
    '.allgrid .ag-c{display:block;margin-top:8px;text-align:center;background:#0f766e;color:#fff;border-radius:10px;padding:7px 6px;font-size:12.5px;font-weight:700}' +
    '.pager{display:flex;gap:12px;justify-content:center;margin:24px 0;font-weight:700}</style></head><body>' +""")

# ---------- 2) تنويع عروض اليوم ----------
sub('app.js',
"""  function renderRails() {""",
"""  /* عروض اليوم: بنخلط الشرائح (90+، 70-89، 50-69...) وبنمنع نفس القسم مرتين ورا بعض،
     عشان أول شاشة تبقى متنوعة بدل حيطة كروت كلها -90%. الأرقام نفسها ما بتتغيرش. */
  function spreadDeals(list, n) {
    var bands = [[90, 999], [70, 89], [50, 69], [30, 49], [10, 29], [0, 9]];
    var pools = bands.map(function (b) {
      return list.filter(function (it) {
        var d = Math.round(discountPercent(it));
        return d >= b[0] && d <= b[1];
      });
    });
    var out = [], seen = {}, lastCat = '', guard = 0;
    while (out.length < n && guard < 400) {
      guard++;
      var moved = false;
      for (var i = 0; i < pools.length && out.length < n; i++) {
        var pool = pools[i], pick = -1;
        for (var j = 0; j < pool.length; j++) {
          var it = pool[j];
          if (seen[it.t]) continue;
          if (((it.c || it.cat) || '') !== lastCat) { pick = j; break; }
          if (pick < 0) pick = j;
        }
        if (pick < 0) continue;
        var item = pool.splice(pick, 1)[0];
        seen[item.t] = 1;
        lastCat = (item.c || item.cat) || '';
        out.push(item);
        moved = true;
      }
      if (!moved) break;
    }
    return out;
  }

  function renderRails() {""")

sub('app.js',
"""      var items = (d.items || []).filter(passesQualityGuards).slice(0, RAIL_N);""",
"""      var items = spreadDeals((d.items || []).filter(passesQualityGuards), RAIL_N);""")

sub('app.js',
"""          if (r.keep) list = list.filter(r.keep);
          list = list.slice(0, RAIL_N);""",
"""          if (r.keep) list = list.filter(r.keep);
          list = (r.id === 'deals') ? spreadDeals(list, RAIL_N) : list.slice(0, RAIL_N);""")

# ---------- 3) تحويل قصير للينك الأفليت ----------
os.makedirs('functions', exist_ok=True)
write('functions/go.js', """// /go?p=<id> — تحويل قصير للينك الأفليت الحقيقي.
// الهدف: كارت /all يفضل خفيف (href قصير) بدل ما نحط لينك الأفليت الطويل (1,200 حرف) في كل كارت.
// المصدر: شرائح pdata (اللي فيها u)، ولو المنتج مش هناك بنسأل الوركر، ولو الاتنين فشلوا بنروح لصفحة المنتج.
const SITE = 'https://khasmli.pages.dev';
const UP = 'https://khasmli.ahmedharfouche816.workers.dev';

function redirect(location) {
  return new Response(null, {
    status: 302,
    headers: { location, 'cache-control': 'no-store' }
  });
}

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const id = String(url.searchParams.get('p') || '').replace(/[^0-9]/g, '');
  if (!id) return redirect(SITE + '/');

  const key = id.slice(-3).padStart(3, '0');
  try {
    if (env && env.ASSETS) {
      const r = await env.ASSETS.fetch(new Request(SITE + '/pdata/' + key + '.json'));
      if (r.ok) {
        const all = await r.json();
        const row = all && all[id];
        if (row && row.u) return redirect(row.u);
      }
    }
  } catch (e) {}

  try {
    const res = await fetch(UP + '/product?id=' + id, { cf: { cacheEverything: true, cacheTtl: 600 } });
    if (res.ok) {
      const j = await res.json();
      if (j && j.u) return redirect(j.u);
    }
  } catch (e) {}

  return redirect(SITE + '/p/' + encodeURIComponent(id));
}
""")

# صفحات /all تتبني تاني بالكروت الجديدة
write('sm/stamp.txt', 'force-deals-cards-20270102')
print('patched ok')
