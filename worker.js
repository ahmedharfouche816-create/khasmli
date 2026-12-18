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

function normalize(item) {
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

async function buildCouponsFile(env) {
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

export default {
  async scheduled(event, env, ctx) {
    ctx.waitUntil(refreshOffers(env).catch((e) => console.error('cron refresh failed:', e.message)));
  },

  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    if (url.pathname === '/go') return handleClick(url, env, ctx);

    if (url.pathname === '/offers') {
      try {
        const { data, source } = await getOffers(env, ctx, false);
        return new Response(JSON.stringify({ ...data, source }), { headers: CORS });
      } catch (e) {
        // 503 معناها: مفيش كاش ومش قادرين نوصل لـ Admitad، فالصفحة تروح للملف الثابت
        return new Response(JSON.stringify({ error: 'upstream', detail: e.message }), { status: 503, headers: CORS });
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

    return new Response('khasmli worker ok', {
      headers: { 'Content-Type': 'text/plain; charset=utf-8' }
    });
  }
};
