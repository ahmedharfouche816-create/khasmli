// صفحة منتج واحدة لكل المنتجات: /p/<id>
// الـHTML بيتولد على السيرفر في الوركر من D1، وهنا بنمرره زي ما هو على نفس الدومين،
// فجوجل بيشوف الاسم والسعر من غير جافاسكريبت. لو الوركر مش قادر يجاوب: 503 مؤقتة، ومفيش 404.
const UP = 'https://khasmli.ahmedharfouche816.workers.dev';
const HDR = { 'content-type': 'text/html; charset=utf-8' };

function busy() {
  return new Response('<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="UTF-8">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<title>الموقع مشغول — خصملي</title><link rel="stylesheet" href="/style.css"></head><body>' +
    '<div style="max-width:880px;margin:0 auto;padding:40px 16px;text-align:center">' +
    '<h1>الموقع مشغول دلوقتي</h1><p>جرّب تاني بعد شوية.</p><p><a href="/">ارجع للرئيسية</a></p></div></body></html>',
    { status: 503, headers: { ...HDR, 'retry-after': '600', 'cache-control': 'no-store' } });
}

export async function onRequestGet({ params, request }) {
  const id = String((params && params.id) || '').replace(/[^0-9]/g, '');
  if (!id) {
    return new Response('<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="UTF-8">' +
      '<title>مش موجود — خصملي</title></head><body><p><a href="/">الرئيسية</a></p></body></html>',
      { status: 404, headers: HDR });
  }
  let res;
  try {
    res = await fetch(UP + '/p/' + id, {
      headers: { 'user-agent': request.headers.get('user-agent') || 'Googlebot', accept: 'text/html' },
      cf: { cacheEverything: true, cacheTtl: 1800 }
    });
  } catch (e) { return busy(); }
  const ct = res.headers.get('content-type') || '';
  if (res.status !== 200 || ct.indexOf('text/html') < 0) return busy();
  const html = await res.text();
  return new Response(html, { status: 200, headers: { ...HDR, 'cache-control': 'public, max-age=1800' } });
}
