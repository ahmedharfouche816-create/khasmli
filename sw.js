/* خصملي — عامل الخدمة
   بيخلي الموقع يفتح من غير نت: بيحفظ قشرة الموقع (الصفحات + الستايل + الخطوط + ملفات البيانات)
   أول زيارة، وبعد كده بيخدم من الكاش. البحث وطلبات المنتجات بتروح للوركر وبتقول
   للمستخدم إنها محتاجة نت لما النت يكون واقف. */

var V = 'kh-2026-12-25c';
var SHELL = V + '-shell';
var RUNTIME = V + '-runtime';
var IMGS = 'kh-imgs';
var WORKER_HOST = 'khasmli.ahmedharfouche816.workers.dev';
var IMG_LIMIT = 160;

var PRECACHE = [
  '/',
  '/index.html',
  '/search.html',
  '/saved.html',
  '/seen.html',
  '/product.html',
  '/about.html',
  '/articles.html',
  '/disclosure.html',
  '/404.html',
  '/offline.html',
  '/style.css',
  '/app.js',
  '/pwa.js',
  '/site.webmanifest',
  '/favicon.svg',
  '/icon-192.png',
  '/icon-512.png',
  '/icon-maskable-512.png',
  '/apple-touch-icon.png',
  '/plex-ar-400.woff2',
  '/plex-ar-500.woff2',
  '/plex-ar-700.woff2',
  '/data/index.json',
  '/data/top.json',
  '/data/featured.json',
  '/art-apply-code.html',
  '/art-choose-seller.html',
  '/art-code-rejected.html',
  '/art-egypt-order.html',
  '/art-order-status.html',
  '/art-payment.html',
  '/art-real-discount.html',
  '/art-returns.html',
  '/art-site-cost.html'
];

self.addEventListener('install', function (e) {
  e.waitUntil((async function () {
    var c = await caches.open(SHELL);
    await Promise.all(PRECACHE.map(function (u) {
      /* ملف واحد وقع مينفعش يوقف التثبيت كله */
      return c.add(new Request(u, { cache: 'reload' })).catch(function () {});
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', function (e) {
  e.waitUntil((async function () {
    var keys = await caches.keys();
    await Promise.all(keys.map(function (k) {
      if (k !== SHELL && k !== RUNTIME && k !== IMGS) return caches.delete(k);
      return null;
    }));
    await self.clients.claim();
  })());
});

self.addEventListener('message', function (e) {
  if (e.data === 'skip-waiting') self.skipWaiting();
});

function offlineJSON() {
  return new Response(JSON.stringify({ offline: true, error: 'offline' }), {
    status: 503,
    headers: { 'content-type': 'application/json; charset=utf-8', 'x-kh-offline': '1' }
  });
}

async function trim(name, max) {
  var c = await caches.open(name);
  var keys = await c.keys();
  if (keys.length <= max) return;
  var drop = keys.length - max;
  for (var i = 0; i < drop; i++) await c.delete(keys[i]);
}

/* الروابط النضيفة (/about) بتتخزن باسم الملف (/about.html)، فبندوّر بالاسمين */
async function matchNav(c, req) {
  var hit = await c.match(req, { ignoreSearch: true });
  if (hit) return hit;
  var u;
  try { u = new URL(req.url); } catch (e) { return null; }
  var path = u.pathname;
  var tries = [];
  if (/\.html$/.test(path)) {
    tries.push(path.replace(/\.html$/, ''));
  } else {
    tries.push(path.replace(/\/+$/, '') + '.html');
    if (path === '/' || path === '') tries.push('/index.html');
    if (/\/$/.test(path)) tries.push(path + 'index.html');
  }
  for (var i = 0; i < tries.length; i++) {
    hit = await c.match(new Request(u.origin + tries[i]));
    if (hit) return hit;
  }
  return null;
}

/* صفحة: من الكاش فورًا (سريع، وشغال من غير نت) وبنحدّثها في الخلفية */
async function navFetch(req) {
  var c = await caches.open(SHELL);
  var hit = await matchNav(c, req);
  var net = fetch(req).then(function (res) {
    if (res && res.ok && res.type === 'basic') c.put(req, res.clone());
    return res;
  }).catch(function () { return null; });
  if (hit) { net; return hit; }
  var res = await net;
  if (res) return res;
  var off = await c.match('/offline.html');
  if (off) return off;
  var home = await c.match('/');
  return home || offlineJSON();
}

/* بيانات (data/*.json): بتتقرأ من الكاش المحفوظ أول (سواء اللي اتخزن مع التثبيت
   أو اللي اتجاب بعدين)، والتحديث بيحصل في الخلفية */
async function dataFetch(req) {
  var shell = await caches.open(SHELL);
  var rt = await caches.open(RUNTIME);
  var hit = await shell.match(req, { ignoreSearch: true });
  if (!hit) hit = await rt.match(req, { ignoreSearch: true });
  var net = fetch(req).then(function (res) {
    if (res && res.ok) rt.put(req, res.clone());
    return res;
  }).catch(function () { return null; });
  if (hit) { net; return hit; }
  var res = await net;
  return res || offlineJSON();
}

/* بيانات (data/*.json): الكاش الأول، والتحديث في الخلفية */
async function swr(req, name, ignoreSearch) {
  var c = await caches.open(name);
  var hit = await c.match(req, { ignoreSearch: ignoreSearch });
  var net = fetch(req).then(function (res) {
    if (res && res.ok) c.put(req, res.clone());
    return res;
  }).catch(function () { return null; });
  if (hit) { net; return hit; }
  var res = await net;
  return res || offlineJSON();
}

/* ستايل/سكربت/خطوط/أيقونات: من الكاش، ولو مش موجود نجيب ونحفظ */
async function cacheFirst(req) {
  var c = await caches.open(SHELL);
  var hit = await c.match(req, { ignoreSearch: true });
  if (hit) return hit;
  var rt = await caches.open(RUNTIME);
  var hit2 = await rt.match(req, { ignoreSearch: true });
  if (hit2) return hit2;
  try {
    var res = await fetch(req);
    if (res && res.ok) rt.put(req, res.clone());
    return res;
  } catch (e) {
    return offlineJSON();
  }
}

/* صور المنتجات: بتتحفظ لما تفتحها، فبتظهر تاني من غير نت */
async function imageFetch(req) {
  var c = await caches.open(IMGS);
  var hit = await c.match(req);
  if (hit) return hit;
  try {
    var res = await fetch(req);
    if (res && (res.ok || res.type === 'opaque')) {
      c.put(req, res.clone());
      trim(IMGS, IMG_LIMIT);
    }
    return res;
  } catch (e) {
    return new Response('', { status: 504, statusText: 'offline' });
  }
}

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url;
  try { url = new URL(req.url); } catch (err) { return; }
  var same = url.origin === self.location.origin;

  if (req.mode === 'navigate') { e.respondWith(navFetch(req)); return; }

  if (same) {
    if (/\/data\/[^/]*\.json$/.test(url.pathname)) { e.respondWith(dataFetch(req)); return; }
    /* الستايل والسكربت: بنخدم من الكاش فورًا وبنجيب الجديد في الخلفية،
       فأي تحديث بيوصل الزيارة اللي بعدها من غير ما نعلّق المستخدم */
    if (/\.(?:css|js)$/.test(url.pathname)) { e.respondWith(swr(req, SHELL, true)); return; }
    if (/\.(?:woff2?|svg|png|jpe?g|webp|ico|webmanifest)$/.test(url.pathname)) { e.respondWith(cacheFirst(req)); return; }
    e.respondWith(swr(req, RUNTIME, false));
    return;
  }

  if (req.destination === 'image') { e.respondWith(imageFetch(req)); return; }
  if (url.hostname === WORKER_HOST) {
    e.respondWith(fetch(req).catch(function () { return offlineJSON(); }));
    return;
  }
  e.respondWith(fetch(req).catch(function () { return offlineJSON(); }));
});
