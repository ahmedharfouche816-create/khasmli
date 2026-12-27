/**
 * خصملي — Cloudflare Worker
 *
 * وظيفتين بس:
 *  1) cron يومي: يسحب كوبونات علي إكسبريس من Admitad، يشيل المنتهي واللي مش لمصر،
 *     ويكتب الناتج في coupons.json جوه ريبو الموقع على GitHub.
 *  2) /go?c=<id>: يستقبل النقرة، يحولها لرابط الأفليت بتاع Admitad، ويعد النقرة في KV.
 *
 * المفاتيح كلها أسرار على Cloudflare، مفيش ولا مفتاح في الريبو.
 * الشرح الكامل في README.md
 */

const TOKEN_URL = 'https://api.admitad.com/token/';
const COUPONS_URL = 'https://api.admitad.com/coupons/';
const SITE_FALLBACK = 'https://www.aliexpress.com/';

function deeplinkUrl(env, target) {
  const w = env.ADMITAD_AD_SPACE_ID;
  const c = env.ADMITAD_CAMPAIGN_ID;
  return `https://api.admitad.com/deeplink/${w}/advcampaign/${c}/?ulp=${encodeURIComponent(target)}`;
}

async function admitadToken(env) {
  const cached = await env.CLICKS.get('admitad:token');
  if (cached) return cached;

  const body = new URLSearchParams({
    grant_type: 'client_credentials',
    client_id: env.ADMITAD_CLIENT_ID,
    client_secret: env.ADMITAD_CLIENT_SECRET,
    scope: 'coupons deeplink_generator'
  });
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body
  });
  if (!res.ok) throw new Error(`admitad token ${res.status}: ${await res.text()}`);
  const json = await res.json();
  if (!json.access_token) throw new Error('admitad token: no access_token in response');
  await env.CLICKS.put('admitad:token', json.access_token, { expirationTtl: 3000 });
  return json.access_token;
}

async function fetchAdmitadCoupons(env) {
  const token = await admitadToken(env);
  const out = [];
  const limit = 500;

  for (let offset = 0; offset < 2000; offset += limit) {
    const params = new URLSearchParams({
      campaign: env.ADMITAD_CAMPAIGN_ID,
      limit: String(limit),
      offset: String(offset),
      order_by: '-date_start'
    });
    const res = await fetch(`${COUPONS_URL}?${params}`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    if (!res.ok) throw new Error(`admitad coupons ${res.status}: ${await res.text()}`);
    const json = await res.json();
    const results = json.results || [];
    out.push(...results);
    if (results.length < limit) break;
  }
  return out;
}

function slug(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40);
}

function isForEgypt(item) {
  const regions = item.regions || [];
  if (!regions.length) return true; // مفيش تحديد منطقة = متاح للكل
  return regions.some((r) => /^(EG|WW|WORLD|ALL)$/i.test(String(r)));
}

/* ===== مفتاح الكوبونات =====
   مقفول بطلب صاحب الموقع (25 ديسمبر 2026): مفيش كوبونات على الموقع خالص.
   الكود باقي زي ما هو؛ رجّعه بـ true بس. */
const COUPONS_ENABLED = false;

/* المتجر الوحيد المسموح بيه دلوقتي: علي إكسبريس */
const ONLY_CAMPAIGN_ID = '6115';
function isAllowedStore(campaign) {
  const name = String((campaign && campaign.name) || '').toLowerCase();
  const id = String((campaign && campaign.id) || '');
  return id === ONLY_CAMPAIGN_ID || name.includes('aliexpress');
}

function normalize(item) {
  if (!isAllowedStore(item.campaign)) return null;
  const code = (item.promocode || '').trim();
  if (!code) return null; // الكوبونات اللي من غير كود مش بتتحط، الزائر بييجي عشان ينسخ كود
  const target = item.goto_link || item.frameset_link || (item.campaign && item.campaign.site_url) || SITE_FALLBACK;
  const campName = (item.campaign && item.campaign.name) || 'المتجر';
  const storeSlug = slug(campName).split('-')[0] || 'store';
  const store = { name: campName, slug: storeSlug, campaign_id: item.__campaign || '' };
  return {
    id: `adm-${item.id}`,
    code,
    title: (item.short_name || item.name || 'كوبون علي إكسبريس').trim(),
    discount: (item.discount || '').trim(),
    min_spend: '',
    expires: (item.date_end || '').slice(0, 10),
    category: slug(item.campaign && item.campaign.name).includes('phone') ? 'phones' : 'home',
    store: store,
    url: target,
    sample: false
  };
}

function emptyCouponsFile() {
  return {
    updated: new Date().toISOString(),
    click_base: '',
    product_base: '',
    fallback_url: SITE_FALLBACK,
    coupons: []
  };
}

async function buildCouponsFile(env) {
  if (!COUPONS_ENABLED) return emptyCouponsFile();
  const ids = campaignIds(env);
  let raw = [];
  for (const id of ids) {
    try {
      const list = await fetchAdmitadCoupons(env, id);
      list.forEach(function (item) { item.__campaign = id; raw.push(item); });
    } catch (e) {
      console.error('campaign ' + id + ' failed:', e.message);
    }
  }
  const today = new Date().toISOString().slice(0, 10);
  const seen = new Set();
  const coupons = [];

  for (const item of raw) {
    if (item.status && item.status !== 'active') continue;
    if (item.date_end && item.date_end.slice(0, 10) < today) continue;
    if (!isForEgypt(item)) continue;
    const c = normalize(item);
    if (!c || seen.has(c.code)) continue;
    seen.add(c.code);
    coupons.push(c);
  }

  return {
    updated: new Date().toISOString(),
    click_base: env.CLICK_BASE || '',
    fallback_url: SITE_FALLBACK,
    coupons
  };
}

async function writeToGithub(env, data) {
  const api = `https://api.github.com/repos/${env.GITHUB_REPO}/contents/coupons.json`;
  const headers = {
    Authorization: `Bearer ${env.GITHUB_TOKEN}`,
    Accept: 'application/vnd.github+json',
    'User-Agent': 'khasmli-worker',
    'X-GitHub-Api-Version': '2022-11-28'
  };

  let sha;
  const cur = await fetch(api, { headers });
  if (cur.ok) {
    const j = await cur.json();
    sha = j.sha;
  } else if (cur.status !== 404) {
    throw new Error(`github read ${cur.status}: ${await cur.text()}`);
  }

  const content = btoa(unescape(encodeURIComponent(JSON.stringify(data, null, 2))));
  const res = await fetch(api, {
    method: 'PUT',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message: `coupons: تحديث تلقائي (${data.coupons.length} كوبون)`,
      content,
      sha,
      committer: { name: 'khasmli-bot', email: 'bot@users.noreply.github.com' }
    })
  });
  if (!res.ok) throw new Error(`github write ${res.status}: ${await res.text()}`);
  return res.status;
}

async function syncCoupons(env) {
  const data = await buildCouponsFile(env);
  await env.CLICKS.put('coupons.json', JSON.stringify(data));
  const status = await writeToGithub(env, data);
  return { coupons: data.coupons.length, github: status };
}

function isAliHost(u) {
  try {
    const h = new URL(u).hostname;
    return /(^|\.)aliexpress\.com$/i.test(h);
  } catch (e) { return false; }
}

async function handleClick(url, env, ctx) {
  const product = url.searchParams.get('u') || '';
  if (product) {
    if (!isAliHost(product)) return Response.redirect(SITE_FALLBACK, 302);
    let link = product;
    try {
      const token = await admitadToken(env);
      const res = await fetch(
        `https://api.admitad.com/deeplink/${env.ADMITAD_AD_SPACE_ID}/advcampaign/${campaignIds(env)[0]}/?ulp=${encodeURIComponent(product)}&subid=product`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      if (res.ok) {
        const j = await res.json();
        const l = Array.isArray(j) ? j[0] && j[0].link : j.link;
        if (l) link = l;
      }
    } catch (e) { /* Admitad down: continue to the product */ }
    return Response.redirect(link, 302);
  }

  const id = url.searchParams.get('c') || url.searchParams.get('id') || '';
  const stored = await env.CLICKS.get(OFFERS_KEY, 'json');
  const list = (stored && stored.data && stored.data.coupons) || [];
  const coupon = list.find((c) => c.id === id) || null;
  const target = coupon ? coupon.url : SITE_FALLBACK;

  if (id) {
    const day = new Date().toISOString().slice(0, 10);
    const key = `clicks:${day}:${id}`;
    const current = parseInt((await env.CLICKS.get(key)) || '0', 10);
    ctx.waitUntil(env.CLICKS.put(key, String(current + 1)));
  }

  let location = target;
  try {
    const token = await admitadToken(env);
    const res = await fetch(deeplinkUrl(env, target), {
      headers: { Authorization: `Bearer ${token}` }
    });
    if (res.ok) {
      const j = await res.json();
      const link = Array.isArray(j) ? j[0] && j[0].link : j.link;
      if (link) location = link;
    }
  } catch (e) {
    // لو Admitad واقع، الزائر يكمل للمتجر على طول بدل ما يشوف خطأ
  }

  return Response.redirect(location, 302);
}

/* ===== طبقة الكاش: الصفحة بتسأل الـ Worker، والـ Worker بيخدم من KV ===== */
const OFFERS_KEY = 'offers:cache';
const FRESH_MS = 15 * 60 * 1000;      // أقل من كده: خدمة من الكاش على طول
const HARD_MS = 12 * 60 * 60 * 1000;  // أكبر من كده: تحديث متزامن قبل الرد

async function refreshOffers(env) {
  const data = await buildCouponsFile(env);
  await env.CLICKS.put(OFFERS_KEY, JSON.stringify({ savedAt: Date.now(), data }));
  // الملف الثابت على GitHub بيتكتب كخطة احتياطية، من غير ما يعطّل الرد
  try { await writeToGithub(env, data); } catch (e) { console.error('github write failed:', e.message); }
  return data;
}

async function getOffers(env, ctx, force) {
  const cached = await env.CLICKS.get(OFFERS_KEY, 'json');
  const age = cached ? Date.now() - cached.savedAt : Infinity;

  if (!force && cached && age < FRESH_MS) return { data: cached.data, source: 'cache' };

  if (!force && cached && age < HARD_MS) {
    // stale-while-revalidate: الزائر بياخد آخر نسخة صح، والتحديث بيحصل في الخلفية
    ctx.waitUntil(refreshOffers(env).catch((e) => console.error('bg refresh failed:', e.message)));
    return { data: cached.data, source: 'stale' };
  }

  try {
    return { data: await refreshOffers(env), source: 'fresh' };
  } catch (e) {
    if (cached) return { data: cached.data, source: 'stale' };
    throw e;
  }
}

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Cache-Control': 'no-store',
  'Content-Type': 'application/json; charset=utf-8'
};

/* بنشغّل مزامنة المنتجات على جيتهاب: الجدولة بتاعة جيتهاب بتتأخر ساعات، فالوركر هو المسار المضمون */
async function dispatchSync(env) {
  if (!env.GITHUB_DISPATCH_TOKEN) throw new Error('GITHUB_DISPATCH_TOKEN مش متظبط');
  const repo = env.GITHUB_REPO;
  const wf = env.SYNC_WORKFLOW || 'coupons.yml';
  const res = await fetch(`https://api.github.com/repos/${repo}/actions/workflows/${wf}/dispatches`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.GITHUB_DISPATCH_TOKEN}`,
      Accept: 'application/vnd.github+json',
      'User-Agent': 'khasmli-worker',
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ ref: env.SYNC_REF || 'main' })
  });
  if (res.status !== 204) throw new Error(`dispatch ${res.status}: ${await res.text()}`);
  return { dispatched: wf, at: new Date().toISOString() };
}


/* ===== كتالوج D1: البحث والتصفح والمنتجات المميزة ===== */
const PAGE_SIZE = 24;
/* سقف عمق التصفح: الوركر بيستخدم OFFSET، فكل صفحة بتكلّف (page*24 + 24) صف مقروء.
   من غير سقف، أي زاحف بيلف على /browse?page=N بيكلّف ملايين الصفوف. 40 صفحة = 960 منتج. */
const MAX_BROWSE_PAGE = 40;

function rowOut(r) {
  return { id: r.id, t: r.title, ty: r.type, c: r.cat, p: r.price, o: r.old, d: r.disc, i: r.img, u: r.url };
}

async function getFeatured(env, ctx) {
  const cached = await env.CLICKS.get('featured', 'json');
  if (cached && cached.savedAt && Date.now() - cached.savedAt < 6 * 3600 * 1000) return cached.data;
  const rs = await env.DB.prepare('SELECT * FROM products ORDER BY disc DESC LIMIT 300').all();
  const data = { updated: new Date().toISOString(), products: (rs.results || []).map(rowOut) };
  if (ctx && ctx.waitUntil && data.products.length) ctx.waitUntil(env.CLICKS.put('featured', JSON.stringify({ savedAt: Date.now(), data })));
  return data;
}

/* هل فهرس البحث جاهز؟ البناء بيمشي على دفعات على مدى كام يوم، والوركر
   بيفتح مسار FTS بس لما العلم يتحط. لو الجدول لسه مش موجود بنرجع false. */
async function ftsReady(env) {
  try {
    const r = await env.DB.prepare("SELECT v FROM meta WHERE k = 'fts_ready'").first();
    return !!(r && String(r.v) === '1');
  } catch (e) {
    return false;
  }
}

/* الفهرس مجرد فلتر مبدئي: بيقلل الصفوف اللي المسح بيشوفها، وشروط LIKE
   والترتيب بيفضلوا زي ما هما. trigram مش بيطابق أقل من 3 حروف، فأي استعلام
   فيه كلمة أقصر من كده بيمشي على المسح العادي. */
function ftsClause(terms) {
  const ok = terms.length && terms.every((t) => Array.from(t).length >= 3);
  if (!ok) return null;
  const q = terms.map((t) => '"' + String(t).replace(/"/g, '""') + '"').join(' OR ');
  return { sql: " AND id IN (SELECT CAST(rowid AS TEXT) FROM products_fts WHERE products_fts MATCH ?)", param: q };
}

async function catalogQuery(env, url) {
  const t0 = Date.now();
  const terms = url.searchParams.getAll('q').map((x) => String(x || '').trim().toLowerCase()).filter(Boolean).slice(0, 8);
  const andIn = url.searchParams.getAll('and').map((x) => String(x || '').trim().toLowerCase()).filter(Boolean).slice(0, 4);
  const phraseIn = String(url.searchParams.get('phrase') || '').trim().toLowerCase();
  const type = url.searchParams.get('type');
  const cat = url.searchParams.get('cat');
  const page = Math.max(0, parseInt(url.searchParams.get('page') || '0', 10) || 0);
  const sort = url.searchParams.get('sort') === 'price' ? 'price ASC' : 'disc DESC';

  /* المطابقة بحدود كلمة: بنحط مسافة قبل العنوان وبعديه، والباترن بيبدأ بمسافة،
     عشان "watch" ما تطابقش جوه "swatch"، و"hair clip" تلاقي "Hair Clips" */
  const clean = (t) => String(t).replace(/[%_]/g, '').replace(/[\u2019'`]/g, '').replace(/\s+/g, ' ').trim();
  /* العنوان من غير علامات اقتباس، عشان "men's" تتطابق مع "mens" اللي الصفحة بتبعتها */
  const NORM = "(' ' || replace(replace(tnorm, '''', ''), '\u2019', '') || ' ')";
  const frag = (t) => {
    const c = clean(t);
    return { sql: NORM + ' LIKE ?', param: '% ' + c + '%', pos: ' ' + c };
  };

  if (!terms.length) {
    const w = [];
    const p = [];
    if (type) { w.push('type = ?'); p.push(type); }
    if (cat) { w.push('cat = ?'); p.push(cat); }
    const sql = 'SELECT * FROM products ' + (w.length ? 'WHERE ' + w.join(' AND ') + ' ' : '') +
      'ORDER BY ' + sort + ' LIMIT ' + PAGE_SIZE + ' OFFSET ' + (page * PAGE_SIZE);
    const rs = await env.DB.prepare(sql).bind(...p).all();
    return { took_ms: Date.now() - t0, page, count: (rs.results || []).length, tier: 0, products: (rs.results || []).map(rowOut) };
  }

  /* الترتيب بالطبقات: العبارة الكاملة، وبعدها كل الكلمات، وبعدها أي كلمة.
     وجوه كل طبقة: موضع الكلمة الأساسية (آخر كلمة في العبارة) في العنوان، والخصم يفصل */
  const phrase = phraseIn || (terms.length > 1 ? terms.join(' ') : terms[0]);
  const andTerms = andIn.length ? andIn : terms.slice(0, 4);
  const posTerm = andTerms.length ? andTerms[andTerms.length - 1] : phrase;
  const phF = frag(phrase);
  const posF = frag(posTerm);
  const innerParams = [phF.param];
  andTerms.forEach((t) => innerParams.push(frag(t).param));
  innerParams.push(posF.pos, posF.pos);

  const where = [];
  if (cat) { where.push('cat = ?'); innerParams.push(cat); }
  if (type) { where.push('type = ?'); innerParams.push(type); }
  const anyFrags = terms.map(frag);
  const anyClause = anyFrags.map((f) => f.sql).join(' OR ');
  anyFrags.forEach((f) => innerParams.push(f.param));
  /* مسار FTS: بيتحط في آخر الـWHERE عشان ترتيب الباراميترز يفضل زي ما هو */
  const fts = (await ftsReady(env)) ? ftsClause(terms) : null;
  if (fts) innerParams.push(fts.param);

  const mExpr = andTerms.map((t) => 'CASE WHEN ' + frag(t).sql + ' THEN 1 ELSE 0 END').join(' + ');
  const posExpr = 'CASE WHEN instr(' + NORM + ', ?) > 0 THEN instr(' + NORM + ', ?) ELSE 9999 END';

  const sql = 'SELECT *, (CASE WHEN ph = 1 THEN 3 WHEN m = ? THEN 2 ELSE 1 END) AS tier FROM (' +
    'SELECT id,title,type,cat,price,old,disc,img,url,' +
    ' (CASE WHEN ' + phF.sql + ' THEN 1 ELSE 0 END) AS ph,' +
    ' (' + mExpr + ') AS m,' +
    ' ' + posExpr + ' AS pos' +
    ' FROM products WHERE ' + (where.length ? where.join(' AND ') + ' AND ' : '') + '(' + anyClause + ')' + (fts ? fts.sql : '') +
    ') ORDER BY tier DESC, CAST(pos / 25 AS INTEGER) ASC, ' + sort +
    ' LIMIT ' + PAGE_SIZE + ' OFFSET ' + (page * PAGE_SIZE);

  const bindParams = [andTerms.length].concat(innerParams);
  const rs = await env.DB.prepare(sql).bind(...bindParams).all();
  const rows = rs.results || [];
  const tier = rows.reduce((mx, r) => Math.max(mx, r.tier || 0), 0);
  return { took_ms: Date.now() - t0, page, count: rows.length, tier, products: rows.map(rowOut) };
}

/* ---------- أقسام الصفحة الرئيسية ----------
   كل قسم بيتبني باستعلام واحد وبيتكاش في KV 6 ساعات، عشان كل زيارة للصفحة
   ما تعملش 8 مسحات على الجدول (القراءات في الخطة المجانية محدودة). */
const SEC_TTL = 24 * 3600 * 1000;
const SEC_N = 12;
const SEC_CATS = ['apparel', 'home', 'sports', 'electronics', 'beauty'];

function sectionSql(kind) {
  if (kind === 'deals') return { sql: 'SELECT * FROM products ORDER BY disc DESC LIMIT ?', bind: (n) => [n] };
  if (kind === 'under5') return { sql: 'SELECT * FROM products WHERE price > 0 AND price < 5 ORDER BY price ASC LIMIT ?', bind: (n) => [n] };
  if (kind === 'save') return { sql: 'SELECT * FROM products WHERE old > price ORDER BY (old - price) DESC LIMIT ?', bind: (n) => [n] };
  if (kind === 'cat') return { sql: 'SELECT * FROM products WHERE cat = ? ORDER BY disc DESC LIMIT ?', bind: (n, cat) => [cat, n] };
  return null;
}

/* كاش القراءات: كل استعلام بيقرا الكتالوج كله (104 ألف صف)، والخطة المجانية
   بتسمح بحوالي 48 قراءة كاملة في اليوم. الكاش هنا هو الفرق بين متجر شغال ومتجر واقع. */
/* الكتالوج بيتحدث مرة واحدة في اليوم (المزامنة بتبدأ 00:00 UTC).
   فبدل تي تي إل قصير بيخلّي نفس البحث يمسح الجدول كل شوية، بنخزّن النتيجة
   لحد المزامنة الجاية + ساعة. النتيجة اللي الزائر بيشوفها هي نفسها اللي
   كانت هتطلعله من نفس نسخة الكتالوج، فمفيش أي فرق في اللي بيتعرض. */
function ttlUntilNextSync() {
  const now = Date.now();
  const next = Date.UTC(
    new Date(now).getUTCFullYear(),
    new Date(now).getUTCMonth(),
    new Date(now).getUTCDate() + 1,
    0, 0, 0, 0
  );
  return Math.max(60 * 1000, next - now + 60 * 60 * 1000);
}
const READ_TTL = { '/browse': ttlUntilNextSync(), '/search': ttlUntilNextSync(), '/product': ttlUntilNextSync() };

const STALE_TTL = 30 * 24 * 3600;
const RATE_MAX = 60; // بحث لكل IP في الساعة

async function cachedJSON(env, ctx, key, ttlMs, producer) {
  let hit = null;
  try { hit = await env.CLICKS.get(key, 'json'); } catch (e) {}
  if (hit && hit.savedAt && Date.now() - hit.savedAt < ttlMs && hit.data) return hit.data;
  try {
    const data = await producer();
    if (data && data.__nocache) return data;
    if (ctx && ctx.waitUntil) {
      /* بنسيب النسخة في KV 30 يوم مش بس مدة الصلاحية: لو D1 وقع أو حدّ
         القراءات خلص، الزائر بياخد نسخة قديمة صح بدل صفحة خطأ */
      ctx.waitUntil(env.CLICKS.put(key, JSON.stringify({ savedAt: Date.now(), data }), { expirationTtl: STALE_TTL }).catch(() => {}));
    }
    return data;
  } catch (e) {
    if (hit && hit.data) return hit.data;
    throw e;
  }
}

async function getSection(env, ctx, kind, cat) {
  const key = 'sec:' + kind + (kind === 'cat' ? ':' + cat : '');
  const cached = await env.CLICKS.get(key, 'json');
  if (cached && cached.savedAt && Date.now() - cached.savedAt < SEC_TTL && cached.data) return cached.data;
  const spec = sectionSql(kind);
  if (!spec) throw new Error('kind');
  let rows = [];
  try {
    const st = env.DB.prepare(spec.sql).bind(...spec.bind(SEC_N, cat));
    const rs = await st.all();
    rows = rs.results || [];
  } catch (e) {
    if (cached && cached.data) return cached.data;
    throw e;
  }
  const data = { kind, cat: cat || '', updated: new Date().toISOString(), count: rows.length, products: rows.map(rowOut) };
  if (rows.length && ctx && ctx.waitUntil) ctx.waitUntil(env.CLICKS.put(key, JSON.stringify({ savedAt: Date.now(), data })));
  return data;
}

const SITEMAP_CHUNK = 45000;
const xmlOut = (b) => new Response(b, { headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=21600' } });
const HTML_HDR = { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=1800' };

function esc2(v) {
  return String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function htmlPage(title, body) {
  return '<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="UTF-8">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<title>' + esc2(title) + '</title><link rel="stylesheet" href="/style.css"></head><body>' +
    '<div style="max-width:880px;margin:0 auto;padding:20px 16px 40px">' + body + '</div></body></html>';
}

function renderProductPage(pid, data) {
  const U = 'https://khasmli.pages.dev/p/' + encodeURIComponent(pid);
  if (!data || data.gone || !data.row) {
    const alts = (data && data.alts) || [];
    const cards = alts.map((a) => '<li><a href="/p/' + encodeURIComponent(a.id) + '">' + esc2(a.t) + '</a> — ' + Number(a.p).toFixed(2) + ' $</li>').join('');
    return htmlPage('المنتج مش متاح — خصملي',
      '<h1>المنتج ده مش متاح دلوقتي</h1><p>يمكن نفد أو اتشال من المتجر. جرّب بدايل قريبة:</p><ul>' + (cards || '<li><a href="/">كل المنتجات</a></li>') + '</ul>');
  }
  const r = data.row;
  const p = Number(r.p || 0), o = Number(r.o || 0), d = Math.round(Number(r.d || 0));
  const title = r.t + ' — ' + p.toFixed(2) + ' دولار | خصملي';
  const desc = r.t + '، السعر ' + p.toFixed(2) + ' دولار' + (o > p ? ' بدل ' + o.toFixed(2) + ' دولار' : '') + '. شوف السعر الحالي على علي إكسبريس.';
  const body =
    '<h1>' + esc2(r.t) + '</h1>' +
    '<p>' + esc2(r.c || '') + (r.ty ? ' · ' + esc2(r.ty) : '') + '</p>' +
    (r.i ? '<img src="' + esc2(r.i) + '" alt="' + esc2(r.t) + '" width="420" height="420" style="max-width:100%;height:auto;border-radius:16px">' : '') +
    '<p><b>' + p.toFixed(2) + ' $</b>' + (o > p ? ' <s>' + o.toFixed(2) + ' $</s> <span>خصم ' + d + '%</span>' : '') + '</p>' +
    '<p>السعر والخصم زي ما هما ظاهرين في صفحة المنتج على علي إكسبريس وقت آخر تحديث، وممكن يتغيروا. الشراء بيتم على علي إكسبريس.</p>' +
    '<p><a href="' + esc2(r.u || '/') + '" rel="nofollow sponsored noopener">شوف السعر على علي إكسبريس</a></p>';
  return '<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="UTF-8">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<title>' + esc2(title) + '</title>' +
    '<meta name="description" content="' + esc2(desc) + '">' +
    '<link rel="canonical" href="' + U + '">' +
    '<meta property="og:type" content="product"><meta property="og:title" content="' + esc2(title) + '">' +
    '<meta property="og:description" content="' + esc2(desc) + '">' +
    (r.i ? '<meta property="og:image" content="' + esc2(r.i) + '">' : '') +
    '<link rel="stylesheet" href="/style.css"></head><body>' +
    '<div style="max-width:880px;margin:0 auto;padding:20px 16px 40px">' + body + '</div></body></html>';
}

/* ---------- فهرس البحث ----------
   المشكلة: كل بحث بيعمل مسح على 104 ألف صف (5,481 لـ49,929 صف مقروء للبحث
   الواحد)، والخطة المجانية بتسمح بـ5 مليون قراءة في اليوم، يعني حوالي 100
   بحث بياكلوا اليوم كله.
   الحل: الفهرس بيتحسب مرة في اليوم من الكتالوج نفسه (قراءة واحدة كاملة =
   حوالي 2% من حصة اليوم)، وبيتخزن في KV على هيئة شظايا (shard) لكل حرف
   أول من الكلمة. البحث بعد كده بيجيب شظية واحدة ويختار منها، وبيسأل D1 عن
   الـ24 صف النهائيين بس.
   الفهرس بيتعامل كنسخة من الكتالوج: لو مش موجود، أو أقدم من 26 ساعة، أو فشل
   بناؤه، الوركر بيرجع لمسار SQL القديم. */
const IDX_MAX_AGE = 26 * 3600 * 1000;
const IDX_PAGE = 12000;
const IDX_MEM = { meta: null, metaAt: 0, shards: new Map() };
/* سبب آخر تراجع لمسار SQL — بيظهر في رد البحث عشان نشوفه في الأرقام */
let IDX_REASON = '';

/* مفتاح البحث = أول حرفين من الكلمة. كل كلمات نفس الحرفين في دلو واحد،
   والفهرس بيقولنا رقم الدلو، فالبحث بيسحب دلو واحد (ميجا كحد أقصى). */
function idxShardOf(w) {
  const ok = (c) => (/^[a-z0-9]$/.test(c) ? c : '_');
  const t = String(w || '').toLowerCase();
  return ok(t[0] || '') + ok(t[1] || '');
}
function idxClean(t) {
  return String(t || '').replace(/[%_]/g, '').replace(/[\u2019'`]/g, '').replace(/\s+/g, ' ').trim();
}
function idxNorm(tnorm) {
  return ' ' + String(tnorm || '').replace(/['\u2019]/g, '') + ' ';
}
/* أول موضع لكل كلمة جوه النص المطبَّع — نفس اللي instr بيطلعه في SQL */
function idxWords(norm) {
  const out = new Map();
  const n = norm.length;
  let i = 0;
  while (i < n) {
    if (norm[i] === ' ') { i++; continue; }
    const start = i;
    while (i < n && norm[i] !== ' ') i++;
    const w = norm.slice(start, i);
    /* نفس اللي instr بيرجعه: موضع المسافة اللي قبل الكلمة (1-based) = فهرس
       أول حرف من الكلمة (0-based) جوه النص المطبَّع */
    if (!out.has(w)) out.set(w, start);
  }
  return out;
}

/* ترتيب الكلمات زي ما هي في النص، بالتكرار — لازم للثنائيات:
   كلمة متكررة في العنوان بتعمل ثنائيتين، والـMap بيدوّبها */
function idxSeq(norm) {
  const out = [];
  const n = norm.length;
  let i = 0;
  while (i < n) {
    if (norm[i] === ' ') { i++; continue; }
    const start = i;
    while (i < n && norm[i] !== ' ') i++;
    out.push(norm.slice(start, i));
  }
  return out;
}

/* بصمة الكتالوج الحالية (data/index.json على الموقع). لو مش عارفينها
   بنمشي على فحص العمر بس، عشان البحث ما يقفش لو الصفحة نفسها وقعت. */
async function idxLiveStamp() {
  const key = 'https://stamp.internal/index.json';
  try {
    const hit = await caches.default.match(new Request(key));
    if (hit) return await hit.text();
  } catch (e) {}
  try {
    const r = await fetch('https://khasmli.pages.dev/data/index.json?_=' + Math.floor(Date.now() / 600000));
    if (!r.ok) return null;
    const j = await r.json();
    const st = String(j.updated || '');
    try {
      await caches.default.put(new Request(key), new Response(st, { headers: { 'Cache-Control': 'max-age=600' } }));
    } catch (e) {}
    return st;
  } catch (e) { return null; }
}

async function idxMeta(env) {
  if (IDX_MEM.meta && Date.now() - IDX_MEM.metaAt < 60 * 1000) return IDX_MEM.meta;
  let meta = null;
  try { meta = await env.CLICKS.get('sidx:meta', 'json'); } catch (e) { IDX_MEM.why = 'kv_error'; return null; }
  if (!meta || !meta.v) { IDX_MEM.why = 'no_meta'; return null; }
  if (meta.failed) { IDX_MEM.why = 'build_failed'; return null; }
  if (Date.now() - meta.v > IDX_MAX_AGE) { IDX_MEM.why = 'stale'; return null; }
  /* الفهرس لازم يكون مبني على نفس نسخة الكتالوج المعروضة دلوقتي */
  const live = await idxLiveStamp();
  if (live && meta.stamp && String(meta.stamp) !== String(live)) { IDX_MEM.why = 'stamp_mismatch'; return null; }
  IDX_MEM.meta = meta;
  IDX_MEM.metaAt = Date.now();
  IDX_MEM.shards = new Map();
  return meta;
}

/* بطاقات العرض من الفهرس: نفس تقسيم سكربت البناء (512 شظية بالـid) */
function idxHashId(id) {
  let h = 0;
  const t = String(id);
  for (let i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) >>> 0;
  return h % (IDX_MEM.meta && IDX_MEM.meta.disp ? IDX_MEM.meta.disp : 512);
}

async function idxDisplay(env, ids) {
  const keys = [];
  const seen = new Set();
  for (let i = 0; i < ids.length; i++) {
    const k = 'pd' + idxHashId(ids[i]);
    if (!seen.has(k)) { seen.add(k); keys.push(k); }
  }
  const out = new Map();
  const texts = await Promise.all(keys.map((k) => idxShard(env, k).catch(() => null)));
  for (let i = 0; i < keys.length; i++) {
    if (!texts[i]) continue;
    let m = null;
    try { m = JSON.parse(texts[i]); } catch (e) { m = null; }
    if (!m) continue;
    for (let j = 0; j < ids.length; j++) {
      const d = m[ids[j]];
      if (d) out.set(ids[j], d);
    }
  }
  return out;
}

async function idxShard(env, sh) {
  if (IDX_MEM.shards.has(sh)) return IDX_MEM.shards.get(sh);
  let text = null;
  try { text = await env.CLICKS.get('sidx:' + sh); } catch (e) { return null; }
  if (text == null) return null;
  IDX_MEM.shards.set(sh, text);
  return text;
}

/* كل السطور اللي كلمتها بتبدأ بالمدخل. بنلف على النص نفسه بـindexOf
   بدل ما نقسمه لمصفوفة: الشظية حوالي ميجا، والتقسيم بياكل معالج أكتر من
   اللي الخطة المجانية بتسمح بيه في الطلب الواحد. */
function idxPrefixLines(text, term) {
  const out = [];
  const startOf = (s) => {
    const t = text.indexOf('\t', s);
    if (t < 0) return;
    const e = text.indexOf('\n', s);
    out.push(text.slice(t + 1, e < 0 ? text.length : e));
  };
  if (text.startsWith(term)) startOf(0);
  const needle = '\n' + term;
  let from = 0;
  for (;;) {
    const i = text.indexOf(needle, from);
    if (i < 0) break;
    startOf(i + 1);
    from = i + 1;
  }
  return out;
}

/* بيرجّع null لو الفهرس مش متاح (وقتها بنرجع لـ SQL)، أو نتيجة البحث حتى لو فاضية */
async function indexSearch(env, url) {
  const t0 = Date.now();
  const terms = url.searchParams.getAll('q').map((x) => idxClean(String(x || '').toLowerCase())).filter(Boolean).slice(0, 8);
  if (!terms.length) return null;
  const andIn = url.searchParams.getAll('and').map((x) => idxClean(String(x || '').toLowerCase())).filter(Boolean).slice(0, 4);
  const phraseIn = idxClean(String(url.searchParams.get('phrase') || '').toLowerCase());
  const type = url.searchParams.get('type');
  const cat = url.searchParams.get('cat');
  const page = Math.max(0, parseInt(url.searchParams.get('page') || '0', 10) || 0);
  const sortPrice = url.searchParams.get('sort') === 'price';
  const phrase = phraseIn || (terms.length > 1 ? terms.join(' ') : terms[0]);
  const andTerms = andIn.length ? andIn : terms.slice(0, 4);
  const posTerm = andTerms.length ? andTerms[andTerms.length - 1] : phrase;

  const meta = await idxMeta(env);
  if (!meta) { IDX_REASON = IDX_MEM.why || 'no_index'; return null; }

  /* مطابقة العبارة: كلمة واحدة = مفتاح الكلمة، كلمتين = مفتاح الثنائية.
     تلات كلمات أو أكتر بترجع للمسح القديم (مفيش فهرس تلاتيات). */
  const phToks = phrase.split(' ').filter(Boolean);
  let phraseKey = null;
  if (phToks.length === 1) phraseKey = phToks[0];
  else if (phToks.length === 2) phraseKey = '\u0001' + phToks[0] + ' ' + phToks[1];
  else if (phToks.length === 3 && meta.tri) phraseKey = '\u0002' + phToks.join(' ');
  else phraseKey = '\u0001' + phToks[0] + ' ' + phToks[1]; /* تقريب لحد أول بناء بثلاثيات */

  /* كلمة من حرف واحد كانت بترجّعنا لمسح الجدول كله (96 ألف صف). مفيش فهرس
     بيحل حرف واحد من غير ما يقرا نص الكتالوج، فبنرجّع نتيجة فاضية ونقول السبب
     في الرد بدل ما ناكل حصة اليوم. */
  const allTerms = terms.concat(andTerms, [posTerm, phToks[0]]);
  for (let i = 0; i < allTerms.length; i++) {
    if (!allTerms[i] || allTerms[i].length < 2) {
      IDX_REASON = 'short_term';
      return { took_ms: Date.now() - t0, page, count: 0, tier: 0, products: [], src: 'index', note: 'short_term' };
    }
  }

  const need = [];
  const seen = new Set();
  const addTerm = (key, word) => {
    if (!key || seen.has(key)) return;
    seen.add(key);
    need.push({ key, shard: idxShardOf(word) });
  };
  terms.forEach((t) => addTerm(t, t));
  andTerms.forEach((t) => addTerm(t, t));
  addTerm(posTerm, posTerm);
  addTerm(phraseKey, phToks[0]);

  const linesOf = new Map();
  const post = new Map();
  for (let i = 0; i < need.length; i++) {
    const term = need[i].key;
    const sh = need[i].shard;
    const bucket = meta.map && meta.map[sh];
    if (bucket == null) {
      /* مفيش كلمة بتبدأ بالحرفين دول — مش إن الفهرس ناقص */
      post.set(term, new Map());
      continue;
    }
    if (!linesOf.has(bucket)) linesOf.set(bucket, await idxShard(env, 'b' + bucket));
    const m = new Map();
    const blocks = idxPrefixLines(linesOf.get(bucket) || '', term);
    for (let b = 0; b < blocks.length; b++) {
      const parts = blocks[b].split(',');
      for (let k = 0; k < parts.length; k++) {
        const f = parts[k].split('~');
        const id = f[0];
        const pos = +f[1];
        const cur = m.get(id);
        if (!cur) m.set(id, { pos, disc: +f[2], price: +f[3], cat: +f[4], type: +f[5], rid: +f[6] });
        else if (pos < cur.pos) cur.pos = pos;
      }
    }
    post.set(term, m);
  }

  const anyMap = new Map();
  for (let i = 0; i < terms.length; i++) {
    const m = post.get(terms[i]);
    for (const ent of m) if (!anyMap.has(ent[0])) anyMap.set(ent[0], ent[1]);
  }
  const phMap = post.get(phraseKey) || new Map();
  const posMap = post.get(posTerm) || new Map();
  const andMaps = andTerms.map((t) => post.get(t) || new Map());

  const list = [];
  for (const ent of anyMap) {
    const id = ent[0];
    const rec = ent[1];
    if (cat && meta.cats[rec.cat] !== cat) continue;
    if (type && meta.types[rec.type] !== type) continue;
    let m = 0;
    for (let i = 0; i < andMaps.length; i++) if (andMaps[i].has(id)) m++;
    const ph = phMap.has(id) ? 1 : 0;
    const pos = posMap.has(id) ? posMap.get(id).pos : 9999;
    list.push({ id, tier: ph ? 3 : (m === andTerms.length ? 2 : 1), pos, disc: rec.disc, price: rec.price, rid: rec.rid, c: rec.cat, y: rec.type });
  }
  list.sort((a, b) => (b.tier - a.tier) || (Math.trunc(a.pos / 25) - Math.trunc(b.pos / 25)) ||
    (sortPrice ? a.price - b.price : b.disc - a.disc) || (a.rid - b.rid));

  const slice = list.slice(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE);
  if (!slice.length) return { took_ms: Date.now() - t0, page, count: 0, tier: 0, products: [], src: 'index' };
  /* لو الفهرس فيه بطاقات العرض، مفيش أي قراءة من D1 وقت البحث */
  if (meta.disp) {
    const dispMap = await idxDisplay(env, slice.map((x) => x.id));
    const cards = [];
    for (let i = 0; i < slice.length; i++) {
      const d = dispMap.get(slice[i].id);
      if (!d) continue;
      cards.push({ id: slice[i].id, t: d[0], ty: d[1], c: d[2], p: d[3], o: d[4], d: d[5], i: d[6], u: d[7] });
    }
    if (cards.length === slice.length) {
      return { took_ms: Date.now() - t0, page, count: cards.length, tier: slice[0].tier, products: cards, src: 'index' };
    }
    /* بطاقة ناقصة معناها الفهرس قديم أو البناء ناقص: بنكمّل من D1 ونقولها */
    IDX_REASON = 'disp_missing';
  }
  const marks = slice.map((x, i) => '?' + (i + 1)).join(',');
  let rs;
  try {
    rs = await env.DB.prepare('SELECT * FROM products WHERE id IN (' + marks + ')').bind(...slice.map((x) => x.id)).all();
  } catch (e) {
    /* حصة D1 خلصت: بنرجّع فاضي بدل 500، ومن غير ما نخزّنه عشان يتجرب تاني */
    return { took_ms: Date.now() - t0, page, count: 0, tier: 0, products: [], src: 'index', note: 'd1_limited', __nocache: true };
  }
  const byId = new Map((rs.results || []).map((r) => [r.id, r]));
  const products = [];
  for (let i = 0; i < slice.length; i++) {
    const row = byId.get(slice[i].id);
    if (row) products.push(rowOut(row));
  }
  const out = { took_ms: Date.now() - t0, page, count: products.length, tier: slice[0].tier, products, src: 'index' };
  if (IDX_REASON === 'disp_missing') out.fallback = 'disp_missing';
  return out;
}

export default {
  async scheduled(event, env, ctx) {
    const cron = (event && event.cron) || '';
    if (cron === '0 4 * * *') {
      if (!COUPONS_ENABLED) return; // الكوبونات مقفولة: مفيش سحب ولا كتابة
      ctx.waitUntil(refreshOffers(env).catch((e) => console.error('cron refresh failed:', e.message)));
      return;
    }
    ctx.waitUntil(dispatchSync(env).catch((e) => console.error('cron dispatch failed:', e.message)));
  },

  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    if (url.pathname === '/go') return handleClick(url, env, ctx);

    if (url.pathname === '/offers') {
      if (!COUPONS_ENABLED) {
        return new Response(JSON.stringify({ ...emptyCouponsFile(), source: 'off' }), { headers: CORS });
      }
      try {
        const { data, source } = await getOffers(env, ctx, false);
        return new Response(JSON.stringify({ ...data, source }), { headers: CORS });
      } catch (e) {
        // 503 معناها: مفيش كاش ومش قادرين نوصل لـ Admitad، فالصفحة تروح للملف الثابت
        return new Response(JSON.stringify({ error: 'upstream', detail: e.message }), { status: 503, headers: CORS });
      }
    }

    if (url.pathname === '/dispatch') {
      const bearer = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
      if (!env.SYNC_KEY || bearer !== env.SYNC_KEY) return new Response('forbidden', { status: 403 });
      try {
        return Response.json({ ok: true, ...(await dispatchSync(env)) });
      } catch (e) {
        return Response.json({ ok: false, error: e.message }, { status: 500 });
      }
    }

    if (url.pathname === '/sync') {
      // المفتاح بييجي في الهيدر مش في اللينك: اللينك بيتسجل في اللوجات وهستوري الشل وأي بروكسي في النص
      const bearer = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
      if (!env.SYNC_KEY || bearer !== env.SYNC_KEY) {
        return new Response('forbidden', { status: 403 });
      }
      try {
        const data = await refreshOffers(env);
        return Response.json({ ok: true, coupons: data.coupons.length, updated: data.updated });
      } catch (e) {
        return Response.json({ ok: false, error: e.message }, { status: 500 });
      }
    }

    if (url.pathname === '/section') {
      const kind = String(url.searchParams.get('kind') || 'deals');
      const cat = String(url.searchParams.get('cat') || '');
      const okKind = ['deals', 'under5', 'save', 'cat'].indexOf(kind) !== -1;
      if (!okKind || (kind === 'cat' && SEC_CATS.indexOf(cat) === -1)) {
        return new Response(JSON.stringify({ error: 'bad_request' }), { status: 400, headers: CORS });
      }
      /* بلوك جاهز من KV (نفس اللي الجوب الليلي بيكتبه): صفر D1 */
      try {
        const secKey = kind === 'cat' ? 'blk:sec:cat=' + cat : 'blk:sec:' + kind;
        const raw = await env.CLICKS.get(secKey);
        if (raw) {
          const arr = JSON.parse(raw);
          if (Array.isArray(arr) && arr.length) {
            return new Response(JSON.stringify({ kind, cat: cat || '', count: arr.length, products: arr, src: 'block' }),
              { headers: { ...CORS, 'X-Src': 'block', 'Cache-Control': 'public, max-age=21600' } });
          }
        }
      } catch (e) {}
      try {
        const data = await getSection(env, ctx, kind, cat);
        return new Response(JSON.stringify(data), { headers: { ...CORS, 'X-Src': 'd1' } });
      } catch (e) {
        return new Response(JSON.stringify({ error: 'section_failed', detail: String(e && e.message || e).slice(0, 200) }), { status: 503, headers: CORS });
      }
    }

    /* حد أقصى للبحث لكل IP: كل بحث بيلمس الجدول، ومسح واحد لكل زائر
       بياكل حصة اليوم. 60 بحث في الساعة كفاية لإنسان وبتوقف الزاحف.
       العدّاد في كاش الحافة (مش KV) عشان ما يستهلكش حصة الكتابة. */
    if (url.pathname === '/search' && request.method === 'GET') {
      const ip = request.headers.get('CF-Connecting-IP') || '';
      if (ip) {
        const bucket = 'https://ratelimit.internal/search/' + encodeURIComponent(ip) + '/' + Math.floor(Date.now() / 3600000);
        let n = 0;
        try {
          const prev = await caches.default.match(new Request(bucket));
          if (prev) n = parseInt(await prev.text(), 10) || 0;
        } catch (e) {}
        if (n >= RATE_MAX) {
          return new Response(JSON.stringify({ error: 'rate_limited', retry_after: 3600 }), { status: 429, headers: CORS });
        }
        if (ctx && ctx.waitUntil) ctx.waitUntil(caches.default.put(new Request(bucket), new Response(String(n + 1), { headers: { 'Cache-Control': 'max-age=3600' } })).catch(() => {}));
      }
    }

    if (url.pathname === '/browse') {
      const pg = Math.max(0, parseInt(url.searchParams.get('page') || '0', 10) || 0);
      if (pg > MAX_BROWSE_PAGE) {
        return new Response(JSON.stringify({ error: 'page_out_of_range', page: pg, max_page: MAX_BROWSE_PAGE }), { status: 404, headers: CORS });
      }
    }

    if (url.pathname === '/search' || url.pathname === '/browse') {
      const ttl = ttlUntilNextSync();
      /* مفتاح واحد لكل صيغة من نفس البحث: الحروف الكبيرة والصغيرة وترتيب
         الكلمات ما يعملوش نسخة جديدة، عشان البحث المتكرر ياخد من الكاش */
      const norm = [];
      url.searchParams.forEach((v, k) => {
        const val = String(v || '').trim().toLowerCase();
        if (val) norm.push(k + '=' + val);
      });
      norm.sort();
      const key = 'read:' + url.pathname + '?' + norm.join('&');
      /* كاش الحافة كمان: مفتاحه الـURL المطبّع بس (مش بيختلف بالـuser agent)،
         فالزاحف والزائر بياخدوا نفس النسخة، وإعادة الزيارة بتكلّف صفر صفوف. */
      const edgeKey = new Request('https://edge.internal' + url.pathname + '?' + norm.join('&'), { method: 'GET' });
      try {
        const edgeHit = await caches.default.match(edgeKey);
        if (edgeHit) return edgeHit;
      } catch (e) {}
      try {
        const data = await cachedJSON(env, ctx, key, ttl, async () => {
          /* الفهرس الأول؛ لو مش موجود أو فشل بنرجع للمسح القديم وبنقول السبب */
          if (url.pathname === '/search') {
            IDX_REASON = '';
            try {
              const out = await indexSearch(env, url);
              if (out) return out;
            } catch (e) { IDX_REASON = 'error:' + String((e && e.message) || e).slice(0, 60); }
            const fb = await catalogQuery(env, url);
            return Object.assign({}, fb, { src: 'sql', fallback: IDX_REASON || 'unknown' });
          }
          return catalogQuery(env, url);
        });
        /* X-Src بيقول مين جاوب: index (فهرس) أو sql (مسح الجدول) أو d1 للتصفح */
        const srcTag = (data && data.src) ? data.src : (url.pathname === '/browse' ? 'd1' : 'sql');
        const out = new Response(JSON.stringify(data), { headers: { ...CORS, 'X-Src': srcTag, 'Cache-Control': 'public, max-age=21600' } });
        if (ctx && ctx.waitUntil) ctx.waitUntil(caches.default.put(edgeKey, out.clone()).catch(() => {}));
        return out;
      } catch (e) { return new Response(JSON.stringify({ error: e.message }), { status: 500, headers: CORS }); }
    }

    if (url.pathname === '/featured') {
      try { return new Response(JSON.stringify(await getFeatured(env, ctx)), { headers: CORS }); }
      catch (e) { return new Response(JSON.stringify({ error: e.message }), { status: 500, headers: CORS }); }
    }

    if (url.pathname === '/product') {
      const id = url.searchParams.get('id') || '';
      if (!id) return new Response(JSON.stringify({ error: 'not found' }), { status: 404, headers: CORS });
      try {
        const data = await cachedJSON(env, ctx, 'prod:' + id, ttlUntilNextSync(), async () => {
          const r = await env.DB.prepare('SELECT * FROM products WHERE id = ?').bind(id).first();
          return r ? rowOut(r) : { error: 'not found' };
        });
        const ok = !!(data && data.id);
        return new Response(JSON.stringify(data), { status: ok ? 200 : 404, headers: CORS });
      } catch (e) { return new Response(JSON.stringify({ error: e.message }), { status: 500, headers: CORS }); }
    }

    /* ===== صفحات المنتج المولّدة على السيرفر (Googlebot بيشوفها من غير JS) =====
       مسار واحد لكل المنتجات: /p/<id>. مفيش ملفات، ومفيش أي كتابة في D1.
       لو المنتج اتشال من الخلاصة، الصفحة بتقول إنه مش متاح وبتقترح بدايل — مش 404. */
    if (url.pathname === '/p' || url.pathname.startsWith('/p/')) {
      const pid = url.pathname.startsWith('/p/')
        ? decodeURIComponent(url.pathname.slice(3)).replace(/\/$/, '')
        : (url.searchParams.get('id') || '');
      if (!pid) return new Response(htmlPage('مش موجود', '<h1>الصفحة مش موجودة</h1><p><a href="/">ارجع للرئيسية</a></p>'), { status: 404, headers: HTML_HDR });
      const data = await cachedJSON(env, ctx, 'ssr:' + pid, 12 * 3600 * 1000, async () => {
        const r = await env.DB.prepare('SELECT * FROM products WHERE id = ?').bind(pid).first();
        if (!r) return { gone: true, alts: [] };
        const alts = await env.DB.prepare('SELECT * FROM products WHERE cat = ? AND id != ? ORDER BY disc DESC LIMIT 4').bind(r.cat, pid).all();
        return { row: rowOut(r), alts: (alts.results || []).map(rowOut) };
      });
      return new Response(renderProductPage(pid, data), { headers: HTML_HDR });
    }

    /* ===== خرائط الموقع: فهرس + أجزاء =====
       جوجل بياخد 50 ألف رابط في الملف الواحد، والكتالوج أكبر من كده،
       فبنطلع فهرس بيشاور على أجزاء، وكل جزء بيتقري مرة ويتركن في KV يوم كامل. */
    if (url.pathname === '/sitemap-products.xml') {
      const cachedSm = await env.CLICKS.get('sitemap:index');
      if (cachedSm) return xmlOut(cachedSm);
      const cnt = await cachedJSON(env, ctx, 'ssr:count', 24 * 3600 * 1000, async () => {
        const c = await env.DB.prepare('SELECT count(*) AS n FROM products').first();
        return { n: Number((c && c.n) || 0) };
      });
      const pages = Math.max(1, Math.ceil(Number(cnt.n || 0) / SITEMAP_CHUNK));
      const today = new Date().toISOString().slice(0, 10);
      const items = [];
      for (let i = 0; i < pages; i++) {
        items.push('  <sitemap><loc>https://khasmli.pages.dev/sitemap-p/' + i + '.xml</loc><lastmod>' + today + '</lastmod></sitemap>');
      }
      const xml = '<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + items.join('\n') + '\n</sitemapindex>\n';
      if (ctx && ctx.waitUntil) ctx.waitUntil(env.CLICKS.put('sitemap:index', xml, { expirationTtl: 86400 }).catch(() => {}));
      return xmlOut(xml);
    }

    const chunkMatch = url.pathname.match(/^\/sitemap-p\/(\d+)\.xml$/);
    if (chunkMatch) {
      const idx = parseInt(chunkMatch[1], 10);
      const key = 'sitemap:p:' + idx;
      const hit = await env.CLICKS.get(key);
      if (hit) return xmlOut(hit);
      const rs = await env.DB.prepare('SELECT id FROM products ORDER BY id LIMIT ? OFFSET ?')
        .bind(SITEMAP_CHUNK, idx * SITEMAP_CHUNK).all();
      const urls = (rs.results || []).map((r) => '  <url><loc>https://khasmli.pages.dev/p/' + encodeURIComponent(r.id) + '</loc><changefreq>daily</changefreq></url>').join('\n');
      const xml = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + urls + '\n</urlset>\n';
      if (ctx && ctx.waitUntil) ctx.waitUntil(env.CLICKS.put(key, xml, { expirationTtl: 86400 }).catch(() => {}));
      return xmlOut(xml);
    }

    return new Response('khasmli worker ok', {
      headers: { 'Content-Type': 'text/plain; charset=utf-8' }
    });
  }
};
