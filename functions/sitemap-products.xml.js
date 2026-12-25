// فهرس خرائط المنتجات: /sitemap-products.xml — بيتولد في الوركر من D1
const UP = 'https://khasmli.ahmedharfouche816.workers.dev';
const XH = { 'content-type': 'application/xml; charset=utf-8' };

export async function onRequestGet() {
  try {
    const res = await fetch(UP + '/sitemap-products.xml', { cf: { cacheEverything: true, cacheTtl: 21600 } });
    const body = await res.text();
    if (res.status !== 200 || body.indexOf('<sitemapindex') < 0) throw new Error('upstream');
    return new Response(body, { headers: { ...XH, 'cache-control': 'public, max-age=21600' } });
  } catch (e) {
    return new Response('<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"></sitemapindex>\n',
      { status: 503, headers: { ...XH, 'retry-after': '3600' } });
  }
}
