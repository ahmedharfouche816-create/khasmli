#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""تلميح بلد الزائر في /go + سطر صادق في صفحة المنتج عن الشحن والعملة."""
import io, os, sys

def read(p):
    with io.open(p, encoding='utf-8') as f:
        return f.read()

def write(p, s):
    with io.open(p, 'w', encoding='utf-8') as f:
        f.write(s)

if '_randl_shipto' in read('functions/go.js'):
    print('already applied — nothing to do')
    sys.exit(0)

write('functions/go.js', """// /go?p=<id> — تحويل قصير للينك الأفليت الحقيقي، ومعاه تلميح بلد الزائر.
// الهدف: كارت /all يفضل خفيف (href قصير) بدل ما نحط لينك الأفليت الطويل (1,200 حرف) في كل كارت.
// المصدر: شرائح pdata (اللي فيها u)، ولو المنتج مش هناك بنسأل الوركر، ولو الاتنين فشلوا بنروح لصفحة المنتج.
// البلد: Cloudflare بيقولنا بلد الزائر في CF-IPCountry، وبنحطها _randl_shipto على صفحة المنتج
// عشان علي إكسبريس يسأله «الشحن إلى بلدك؟» — تلميح، مش تحويل. لو البلد XX أو مش معروف مبنضيفش حاجة.
const SITE = 'https://khasmli.pages.dev';
const UP = 'https://khasmli.ahmedharfouche816.workers.dev';

function redirect(location) {
  return new Response(null, {
    status: 302,
    headers: { location, 'cache-control': 'no-store' }
  });
}

/* اللينك متداخل مرتين: rzekl/?ulp=<deep_link?dl_target_url=<صفحة المنتج>>.
   بنفك الطبقتين، بنضيف البلد على صفحة المنتج، وبنرجّع التشفير زي ما كان. */
export function withShipTo(deeplink, cc) {
  if (!cc || !/^[A-Z]{2}$/.test(cc) || cc === 'XX') return deeplink;
  try {
    const outer = new URL(deeplink);
    const ulp = outer.searchParams.get('ulp');
    if (!ulp) return deeplink;
    const deep = new URL(ulp);
    const target = deep.searchParams.get('dl_target_url');
    if (!target) return deeplink;
    const item = new URL(target);
    item.searchParams.set('_randl_shipto', cc);
    deep.searchParams.set('dl_target_url', item.toString());
    outer.searchParams.set('ulp', deep.toString());
    return outer.toString();
  } catch (e) {
    return deeplink;
  }
}

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const id = String(url.searchParams.get('p') || '').replace(/[^0-9]/g, '');
  if (!id) return redirect(SITE + '/');

  const cc = String(request.headers.get('CF-IPCountry') || '').toUpperCase();

  const key = id.slice(-3).padStart(3, '0');
  try {
    if (env && env.ASSETS) {
      const r = await env.ASSETS.fetch(new Request(SITE + '/pdata/' + key + '.json'));
      if (r.ok) {
        const all = await r.json();
        const row = all && all[id];
        if (row && row.u) return redirect(withShipTo(row.u, cc));
      }
    }
  } catch (e) {}

  try {
    const res = await fetch(UP + '/product?id=' + id, { cf: { cacheEverything: true, cacheTtl: 600 } });
    if (res.ok) {
      const j = await res.json();
      if (j && j.u) return redirect(withShipTo(j.u, cc));
    }
  } catch (e) {}

  return redirect(SITE + '/p/' + encodeURIComponent(id));
}
""")

p = 'functions/p/[id].js'
s = read(p)
old = "'<p>السعر والخصم زي ما هما ظاهرين في صفحة المنتج على علي إكسبريس وقت آخر تحديث، وممكن يتغيروا. الشراء بيتم على علي إكسبريس.</p>' +"
new = "'<p>السعر والخصم زي ما هما ظاهرين في صفحة المنتج على علي إكسبريس وقت آخر تحديث، وممكن يتغيروا. الشراء والشحن والعملة بيتحددوا على علي إكسبريس حسب بلدك.</p>' +"
if s.count(old) != 1:
    raise SystemExit('FAIL product line (%d)' % s.count(old))
write(p, s.replace(old, new))
print('patched ok')
