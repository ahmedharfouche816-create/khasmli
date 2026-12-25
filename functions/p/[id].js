// صفحة منتج واحدة لكل المنتجات: /p/<id>
// الـHTML بيتولد هنا على السيرفر من بيانات الوركر (صف واحد من D1)، فجوجل بيشوف
// الاسم والسعر والوصف من غير جافاسكريبت. مفيش ملفات لكل منتج، ومفيش كتابة في D1.
const UP = 'https://khasmli.ahmedharfouche816.workers.dev';
const SITE = 'https://khasmli.pages.dev';
const HDR = { 'content-type': 'text/html; charset=utf-8' };

const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function shell(title, head, body) {
  return '<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="UTF-8">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<title>' + esc(title) + '</title>' + (head || '') +
    '<link rel="stylesheet" href="/style.css"></head><body>' +
    '<div style="max-width:880px;margin:0 auto;padding:20px 16px 40px">' + body + '</div></body></html>';
}

function page(title, head, body) {
  return new Response(shell(title, head, body), { status: 200, headers: { ...HDR, 'cache-control': 'public, max-age=1800' } });
}

function busy() {
  return new Response(shell('الموقع مشغول — خصملي', '',
    '<h1>الموقع مشغول دلوقتي</h1><p>جرّب تاني بعد شوية.</p><p><a href="/">ارجع للرئيسية</a></p>'),
    { status: 503, headers: { ...HDR, 'retry-after': '600', 'cache-control': 'no-store' } });
}

function card(a) {
  const p = Number(a.p || 0);
  return '<li><a href="/p/' + encodeURIComponent(a.id) + '">' + esc(a.t) + '</a> — ' + p.toFixed(2) + ' $</li>';
}

export async function onRequestGet({ params, request }) {
  const id = String((params && params.id) || '').replace(/[^0-9]/g, '');
  if (!id) return new Response(shell('مش موجود — خصملي', '', '<p><a href="/">الرئيسية</a></p>'), { status: 404, headers: HDR });

  let res, row = null;
  try {
    res = await fetch(UP + '/product?id=' + id, { cf: { cacheEverything: true, cacheTtl: 1800 } });
  } catch (e) { return busy(); }

  if (res.status === 200) {
    try { row = await res.json(); } catch (e) { return busy(); }
  } else if (res.status !== 404) {
    return busy();
  }

  // المنتج مش موجود في الخلاصة: صفحة 200 بتقول كده وبتقترح بدايل — مش 404
  if (!row || !row.id) {
    let alts = [];
    try {
      const f = await fetch(UP + '/featured', { cf: { cacheEverything: true, cacheTtl: 21600 } });
      if (f.status === 200) { const j = await f.json(); alts = (j.products || []).slice(0, 6); }
    } catch (e) {}
    return page('المنتج مش متاح — خصملي', '<meta name="robots" content="noindex">',
      '<h1>المنتج ده مش متاح دلوقتي</h1><p>يمكن نفد أو اتشال من المتجر. جرّب بدايل قريبة:</p><ul>' +
      (alts.length ? alts.map(card).join('') : '<li><a href="/">كل المنتجات</a></li>') + '</ul>');
  }

  const p = Number(row.p || 0), o = Number(row.o || 0), d = Math.round(Number(row.d || 0));
  const U = SITE + '/p/' + encodeURIComponent(id);
  const title = row.t + ' — ' + p.toFixed(2) + ' دولار | خصملي';
  const desc = row.t + '، السعر ' + p.toFixed(2) + ' دولار' +
    (o > p ? ' بدل ' + o.toFixed(2) + ' دولار' : '') + '. شوف السعر الحالي على علي إكسبريس.';
  const head = '<meta name="description" content="' + esc(desc) + '">' +
    '<link rel="canonical" href="' + esc(U) + '">' +
    '<meta property="og:type" content="product"><meta property="og:title" content="' + esc(title) + '">' +
    '<meta property="og:description" content="' + esc(desc) + '">' +
    (row.i ? '<meta property="og:image" content="' + esc(row.i) + '">' : '') +
    '<script type="application/ld+json">' + JSON.stringify({
      '@context': 'https://schema.org', '@type': 'Product', name: row.t,
      image: row.i ? [row.i] : undefined, category: row.c || undefined, url: U,
      offers: { '@type': 'Offer', price: p.toFixed(2), priceCurrency: 'USD', url: U, availability: 'https://schema.org/InStock' }
    }).replace(/</g, '\\u003c') + '</script>';
  const body = '<h1>' + esc(row.t) + '</h1>' +
    '<p>' + esc(row.c || '') + (row.ty ? ' · ' + esc(row.ty) : '') + '</p>' +
    (row.i ? '<img src="' + esc(row.i) + '" alt="' + esc(row.t) + '" width="420" height="420" style="max-width:100%;height:auto;border-radius:16px">' : '') +
    '<p><b>' + p.toFixed(2) + ' $</b>' + (o > p ? ' <s>' + o.toFixed(2) + ' $</s> <span>خصم ' + d + '%</span>' : '') + '</p>' +
    '<p>السعر والخصم زي ما هما ظاهرين في صفحة المنتج على علي إكسبريس وقت آخر تحديث، وممكن يتغيروا. الشراء بيتم على علي إكسبريس.</p>' +
    '<p><a href="' + esc(row.u || '/') + '" rel="nofollow sponsored noopener">شوف السعر على علي إكسبريس</a></p>';
  return page(title, head, body);
}
