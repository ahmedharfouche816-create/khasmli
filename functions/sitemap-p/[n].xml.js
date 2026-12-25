// جزء من خريطة المنتجات: /sitemap-p/<n>.xml — بيتولد في الوركر من D1
const UP = 'https://khasmli.ahmedharfouche816.workers.dev';
const XH = { 'content-type': 'application/xml; charset=utf-8' };

export async function onRequestGet({ params }) {
  const n = String((params && params.n) || '').replace(/[^0-9]/g, '');
  if (!n) return new Response('not found', { status: 404 });
  try {
    const res = await fetch(UP + '/sitemap-p/' + n + '.xml', { cf: { cacheEverything: true, cacheTtl: 21600 } });
    const body = await res.text();
    if (res.status !== 200 || body.indexOf('<urlset') < 0) throw new Error('upstream');
    return new Response(body, { headers: { ...XH, 'cache-control': 'public, max-age=21600' } });
  } catch (e) {
    return new Response('', { status: 503, headers: { 'retry-after': '3600' } });
  }
}
