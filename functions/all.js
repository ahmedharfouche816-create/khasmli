// صفحة دخول واحدة لجوجل: /all?page=N
// الوركر بيقرا بـOFFSET، فكل طلب بيرجع يعدّ من أول الجدول: الصفحة العميقة بتكلّف ملايين الصفوف.
// عشان كده: (1) سلسلة محدودة بـMAX_PAGES، (2) كاش على الحافة 6 ساعات، (3) لو الوركر واقع بنرد 503 مش 404.
const UP = 'https://khasmli.ahmedharfouche816.workers.dev';
const SITE = 'https://khasmli.pages.dev';
const WPAGE = 24;
const CALLS = 40;      // 960 منتج في صفحة الفهرس
const PER = WPAGE * CALLS;
const MAX_PAGES = 3;   // سلسلة قصيرة: 2,880 منتج. الباقي في الخريطة و/p/<id>
const HDR = { 'content-type': 'text/html; charset=utf-8' };

const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function shell(title, head, body) {
  return '<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="UTF-8">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<title>' + esc(title) + '</title>' + (head || '') +
    '<link rel="stylesheet" href="/style.css">' +
    '<style>.allgrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:14px;list-style:none;padding:0;margin:18px 0}' +
    '.allgrid li a{display:block;text-decoration:none;color:inherit}.allgrid img{width:100%;height:auto;border-radius:12px;display:block;background:#f2f2f2}' +
    '.allgrid .nm{display:block;font-size:13px;line-height:1.45;margin-top:6px}.allgrid .pr{display:block;font-size:13px;font-weight:700;margin-top:2px}' +
    '.pager{display:flex;gap:12px;justify-content:center;margin:24px 0;font-weight:700}</style>' +
    '</head><body><div style="max-width:1100px;margin:0 auto;padding:20px 16px 40px">' + body + '</div></body></html>';
}

async function grab(fromPage) {
  const out = [];
  let ok = 0;
  const pages = [];
  for (let i = 0; i < CALLS; i++) pages.push(fromPage + i);
  for (let i = 0; i < pages.length; i += 10) {
    const batch = pages.slice(i, i + 10);
    const res = await Promise.all(batch.map((p) => fetch(UP + '/browse?page=' + p, { cf: { cacheEverything: true, cacheTtl: 21600 } })
      .then((r) => (r.ok ? r.json() : null)).catch(() => null)));
    for (const j of res) if (j && j.products) { ok++; out.push(...j.products); }
  }
  return { rows: out, ok };
}

export async function onRequestGet({ request }) {
  const url = new URL(request.url);
  let n = parseInt(url.searchParams.get('page') || '1', 10);
  if (!Number.isFinite(n) || n < 1) n = 1;

  const cache = typeof caches !== 'undefined' ? caches.default : null;
  const cacheKey = new Request(SITE + '/all?page=' + n, { method: 'GET' });
  if (cache) {
    const hit = await cache.match(cacheKey);
    if (hit) return hit;
  }

  if (n > MAX_PAGES) {
    return new Response(shell('مفيش صفحة كده — خصملي', '<meta name="robots" content="noindex">',
      '<h1>مفيش صفحة كده</h1><p><a href="/all">الصفحة الأولى</a></p>'), { status: 404, headers: HDR });
  }

  const { rows: items, ok } = await grab((n - 1) * CALLS);
  if (!ok) {
    return new Response(shell('الموقع مشغول — خصملي', '',
      '<h1>الموقع مشغول دلوقتي</h1><p>جرّب تاني بعد شوية.</p><p><a href="/">ارجع للرئيسية</a></p>'),
      { status: 503, headers: { ...HDR, 'retry-after': '600', 'cache-control': 'no-store' } });
  }

  const seen = new Set();
  const rows = items.filter((p) => p && p.id && !seen.has(p.id) && seen.add(p.id)).slice(0, PER);
  const isLast = rows.length < PER || n === MAX_PAGES;
  const self = n === 1 ? SITE + '/all' : SITE + '/all?page=' + n;
  const prev = n > 1 ? (n === 2 ? SITE + '/all' : SITE + '/all?page=' + (n - 1)) : '';
  const next = isLast ? '' : SITE + '/all?page=' + (n + 1);
  const head = '<meta name="description" content="كل منتجات علي إكسبريس على خصملي، صفحة ' + n + '، بالصور والأسعار.">' +
    '<link rel="canonical" href="' + esc(self) + '">' +
    (prev ? '<link rel="prev" href="' + esc(prev) + '">' : '') +
    (next ? '<link rel="next" href="' + esc(next) + '">' : '');

  const cards = rows.map((p) => '<li><a href="/p/' + encodeURIComponent(p.id) + '">' +
    (p.i ? '<img src="' + esc(p.i) + '" alt="' + esc(p.t) + '" loading="lazy" width="150" height="150">' : '') +
    '<span class="nm">' + esc(p.t) + '</span>' +
    '<span class="pr">' + Number(p.p || 0).toFixed(2) + ' $</span></a></li>').join('');

  const pager = '<nav class="pager">' +
    (prev ? '<a href="' + esc(prev.replace(SITE, '')) + '" rel="prev">السابق</a>' : '') +
    (next ? '<a href="' + esc(next.replace(SITE, '')) + '" rel="next">التالي</a>' : '') + '</nav>';

  const body = '<h1>كل المنتجات</h1>' +
    '<p>صفحة ' + n + (isLast ? ' (الأخيرة)' : '') + ' · ' + rows.length + ' منتج</p>' + pager +
    (rows.length ? '<ul class="allgrid">' + cards + '</ul>' : '<p>مفيش منتجات في الصفحة دي. <a href="/all">ابدأ من الصفحة الأولى</a></p>') +
    pager + '<p><a href="/">الرئيسية</a></p>';

  const res = new Response(shell('كل المنتجات — صفحة ' + n + ' | خصملي', head, body),
    { status: 200, headers: { ...HDR, 'cache-control': 'public, max-age=21600' } });
  if (cache) await cache.put(cacheKey, res.clone());
  return res;
}
