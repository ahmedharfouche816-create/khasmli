// صفحة منتج واحدة لكل المنتجات: /p/<id>
// البيانات بتيجي من شرائح JSON في الموقع نفسه (pdata/<آخر 3 أرقام>.json) اللي بيتولدها
// الجوب اليومي من قائمة البقاء — يعني صفر قراءة من D1 وقت الزيارة، وصفر 503 بسبب الحصة.
// لو المنتج مش في قائمة البقاء، بنسأل الوركر مرة واحدة (صف واحد). لو الاتنين مش متاحين: 503.
const UP = 'https://khasmli.ahmedharfouche816.workers.dev';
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
}

const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function shell(title, head, body) {
  return '<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="UTF-8">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<title>' + esc(title) + '</title>' + (head || '') +
    '<link rel="stylesheet" href="/style.css"></head><body>' +
    '<div style="max-width:880px;margin:0 auto;padding:20px 16px 40px">' + body + '</div></body></html>';
}

function page(title, head, body, status) {
  return new Response(shell(title, head, body), {
    status: status || 200,
    headers: { ...HDR, 'cache-control': 'public, max-age=1800' }
  });
}

function busy() {
  return new Response(shell('الموقع مشغول — خصملي', '',
    '<h1>الموقع مشغول دلوقتي</h1><p>جرّب تاني بعد شوية.</p><p><a href="/">ارجع للرئيسية</a></p>'),
    { status: 503, headers: { ...HDR, 'retry-after': '300', 'cache-control': 'no-store' } });
}

function gone(alts) {
  const cards = (alts || []).map((a) => '<li><a href="/p/' + encodeURIComponent(a.id) + '">' + esc(a.t) + '</a> — ' + egpText(a.p) + '</li>').join('');
  return page('المنتج مش متاح — خصملي', '<meta name="robots" content="noindex">',
    '<h1>المنتج ده مش متاح دلوقتي</h1><p>يمكن نفد أو اتشال من المتجر. جرّب بدايل قريبة:</p><ul>' +
    (cards || '<li><a href="/">كل المنتجات</a></li>') + '</ul>');
}

function renderProduct(id, row) {
  const p = Number(row.p || 0), o = Number(row.o || 0), d = Math.round(Number(row.d || 0));
  const U = SITE + '/p/' + encodeURIComponent(id);
  const title = row.t + ' — ' + egpText(p) + ' | خصملي';
  const desc = row.t + '، السعر ' + egpText(p) +
    (o > p ? ' بدل ' + egpText(o) : '') + '. شوف السعر الحالي على علي إكسبريس.';
  const head = '<meta name="description" content="' + esc(desc) + '">' +
    '<link rel="canonical" href="' + esc(U) + '">' +
    '<meta property="og:type" content="product"><meta property="og:title" content="' + esc(title) + '">' +
    '<meta property="og:description" content="' + esc(desc) + '">' +
    (row.i ? '<meta property="og:image" content="' + esc(row.i) + '">' : '') +
    '<script type="application/ld+json">' + JSON.stringify({
      '@context': 'https://schema.org', '@type': 'Product', name: row.t,
      image: row.i ? [row.i] : undefined, category: row.c || undefined, url: U,
      offers: { '@type': 'Offer', price: (p * RATE_CACHE).toFixed(2), priceCurrency: 'EGP', url: U, availability: 'https://schema.org/InStock' }
    }).replace(/</g, '\\u003c') + '</script>';
  const body = '<h1>' + esc(row.t) + '</h1>' +
    '<p>' + esc(row.c || '') + (row.ty ? ' · ' + esc(row.ty) : '') + '</p>' +
    (row.i ? '<img src="' + esc(row.i) + '" alt="' + esc(row.t) + '" width="420" height="420" style="max-width:100%;height:auto;border-radius:16px">' : '') +
    '<p><b>' + egpText(p) + '</b>' + (o > p ? ' <s>' + egpText(o) + '</s> <span>خصم ' + d + '%</span>' : '') + '</p>' +
    '<p>السعر والخصم زي ما هما ظاهرين في صفحة المنتج على علي إكسبريس وقت آخر تحديث، وممكن يتغيروا. الشراء بيتم على علي إكسبريس.</p>' +
    '<p><a href="' + esc(row.u || '/') + '" rel="nofollow sponsored noopener">شوف السعر على علي إكسبريس</a></p>';
  return page(title, head, body);
}

/* داتا الريبو الجاهزة: data/top.json فيه أول 48 منتج اللي الرئيسية بترسمهم فورًا.
   مفيهوش id ظاهر، بس اللينك جوّاه فيه /item/<id>.html. بنستخدمه عشان صفحات
   المنتجات دي تشتغل من غير D1 خالص حتى قبل ما الشرائح الكاملة تتولد. */
function idFromUrl(u) {
  let s = String(u || '');
  for (let i = 0; i < 3; i++) {           // اللينك متشفّر مرتين
    try { const d = decodeURIComponent(s); if (d === s) break; s = d; } catch (e) { break; }
  }
  const m = s.match(/item\/(\d{6,})\.html/i);
  return m ? m[1] : '';
}

async function fromTopJson(env, id) {
  if (!env || !env.ASSETS) return null;
  try {
    const r = await env.ASSETS.fetch(new Request(SITE + '/data/top.json'));
    if (!r.ok) return null;
    const j = await r.json();
    const items = (j && j.items) || [];
    for (const it of items) {
      if (idFromUrl(it.u) === id) {
        const p = Number(it.p || 0), o = Number(it.o || 0);
        return {
          t: it.t || '', ty: '', c: it.c || '',
          p, o, d: o > p ? Math.round((1 - p / o) * 100) : 0,
          i: it.i || '', u: it.u || ''
        };
      }
    }
  } catch (e) {}
  return null;
}

async function fromShard(env, id) {
  if (!env || !env.ASSETS) return null;
  const key = id.slice(-3).padStart(3, '0');
  try {
    const r = await env.ASSETS.fetch(new Request(SITE + '/pdata/' + key + '.json'));
    if (!r.ok) return null;
    const all = await r.json();
    return all && all[id] ? all[id] : null;
  } catch (e) { return null; }
}

export async function onRequestGet({ params, request, env }) {
  const id = String((params && params.id) || '').replace(/[^0-9]/g, '');
  if (!id) return new Response(shell('مش موجود — خصملي', '', '<p><a href="/">الرئيسية</a></p>'), { status: 404, headers: HDR });

  const cache = typeof caches !== 'undefined' ? caches.default : null;
  const cacheKey = new Request(SITE + '/p/' + id, { method: 'GET' });
  if (cache) {
    const hit = await cache.match(cacheKey);
    if (hit) return hit;
  }
  const store = async (res) => {
    if (cache) { try { await cache.put(cacheKey, res.clone()); } catch (e) {} }
    return res;
  };

  await loadRate(env);
  let row = await fromShard(env, id);
  if (!row) row = await fromTopJson(env, id);
  if (row) return store(renderProduct(id, row));

  let res = null;
  try {
    res = await fetch(UP + '/product?id=' + id, { cf: { cacheEverything: true, cacheTtl: 1800 } });
  } catch (e) { return busy(); }

  if (res.status === 200) {
    let j = null;
    try { j = await res.json(); } catch (e) { return busy(); }
    if (j && j.id) return store(renderProduct(id, j));
  } else if (res.status !== 404) {
    return busy();
  }

  let alts = [];
  try {
    const f = await fetch(UP + '/featured', { cf: { cacheEverything: true, cacheTtl: 21600 } });
    if (f.status === 200) { const j = await f.json(); alts = (j.products || []).slice(0, 6); }
  } catch (e) {}
  return store(gone(alts));
}
