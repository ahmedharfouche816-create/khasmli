// /go?p=<id> — تحويل قصير للينك الأفليت الحقيقي.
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
