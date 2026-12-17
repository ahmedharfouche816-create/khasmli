/**
 * خصملي — Cloudflare Worker (نسخة Blogger)
 *
 * 1) كرون يومي: يسحب كوبونات علي إكسبريس من Admitad، يشيل المنتهي،
 *    وينشرها كبوستات على Blogger (إنشاء/تحديث). الكوبون اللي خلص بيتحول لمسودة فيختفي من الموقع.
 * 2) /go?c=<coupon-id>: يحوّل الزائر لرابط الأفليت ويعد النقرة في KV.
 *
 * الأسرار كلها على Cloudflare. الشرح في README-blogger.md
 */

const TOKEN_URL = 'https://api.admitad.com/token/';
const COUPONS_URL = 'https://api.admitad.com/coupons/';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const BLOGGER_API = 'https://www.googleapis.com/blogger/v3';
const LABEL_COUPON = 'كوبونات';
const SITE_FALLBACK = 'https://www.aliexpress.com/';

/* ---------- Admitad ---------- */
async function admitadToken(env) {
  const cached = await env.CLICKS.get('admitad:token');
  if (cached) return cached;
  const body = new URLSearchParams({
    grant_type: 'client_credentials',
    client_id: env.ADMITAD_CLIENT_ID,
    client_secret: env.ADMITAD_CLIENT_SECRET,
    scope: 'coupons deeplink_generator'
  });
  const res = await fetch(TOKEN_URL, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body });
  if (!res.ok) throw new Error(`admitad token ${res.status}: ${await res.text()}`);
  const json = await res.json();
  await env.CLICKS.put('admitad:token', json.access_token, { expirationTtl: 3000 });
  return json.access_token;
}

async function fetchAdmitadCoupons(env) {
  const token = await admitadToken(env);
  const out = [];
  for (let offset = 0; offset < 2000; offset += 500) {
    const params = new URLSearchParams({
      campaign: env.ADMITAD_CAMPAIGN_ID, limit: '500', offset: String(offset), order_by: '-date_start'
    });
    const res = await fetch(`${COUPONS_URL}?${params}`, { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) throw new Error(`admitad coupons ${res.status}: ${await res.text()}`);
    const json = await res.json();
    const results = json.results || [];
    out.push(...results);
    if (results.length < 500) break;
  }
  return out;
}

function isForEgypt(item) {
  const regions = item.regions || [];
  if (!regions.length) return true;
  return regions.some((r) => /^(EG|WW|WORLD|ALL)$/i.test(String(r)));
}

function normalize(item, env) {
  const code = (item.promocode || '').trim();
  if (!code) return null;
  const target = item.goto_link || item.frameset_link || (item.campaign && item.campaign.site_url) || SITE_FALLBACK;
  const id = `adm-${item.id}`;
  return {
    id,
    code,
    title: (item.short_name || item.name || 'كوبون علي إكسبريس').trim(),
    discount: (item.discount || '').trim(),
    expires: (item.date_end || '').slice(0, 10),
    category: 'phones',
    url: target,
    go: `${env.CLICK_BASE || ''}${encodeURIComponent(id)}`
  };
}

/* ---------- Google / Blogger ---------- */
async function googleToken(env) {
  const cached = await env.CLICKS.get('google:token');
  if (cached) return cached;
  const body = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID,
    client_secret: env.GOOGLE_CLIENT_SECRET,
    refresh_token: env.GOOGLE_REFRESH_TOKEN,
    grant_type: 'refresh_token'
  });
  const res = await fetch(GOOGLE_TOKEN_URL, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body });
  if (!res.ok) throw new Error(`google token ${res.status}: ${await res.text()}`);
  const json = await res.json();
  await env.CLICKS.put('google:token', json.access_token, { expirationTtl: Math.max(60, (json.expires_in || 3600) - 120) });
  return json.access_token;
}

async function bloggerFetch(env, path, init = {}) {
  const token = await googleToken(env);
  const res = await fetch(`${BLOGGER_API}/blogs/${env.BLOGGER_BLOG_ID}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(init.headers || {}) }
  });
  if (!res.ok) throw new Error(`blogger ${path} ${res.status}: ${await res.text()}`);
  return res.json();
}

function postBody(c) {
  const cond = c.expires ? `<p class="cpn-cond">ينتهي ${c.expires}</p>` : '';
  return `<div class="cpn" data-coupon-id="${c.id}">
  <div class="cpn-val">${c.discount || ''}</div>
  <h3>${c.title}</h3>
  ${cond}
  <div class="cpn-act">
    <button class="cpn-code" type="button" data-code="${c.code}">${c.code}</button>
    <a class="cpn-go" href="${c.go}" rel="nofollow sponsored noopener" target="_blank">اذهب للمتجر</a>
  </div>
</div>
<p class="cpn-note">لو الكود مش شغال، اقرا <a href="/p/blog-post.html">ليه الكود بيترفض</a> قبل ما تسيبه.</p>`;
}

async function syncToBlogger(env) {
  const raw = await fetchAdmitadCoupons(env);
  const today = new Date().toISOString().slice(0, 10);
  const seen = new Set();
  const active = [];
  for (const item of raw) {
    if (item.status && item.status !== 'active') continue;
    if (item.date_end && item.date_end.slice(0, 10) < today) continue;
    if (!isForEgypt(item)) continue;
    const c = normalize(item, env);
    if (!c || seen.has(c.code)) continue;
    seen.add(c.code);
    active.push(c);
  }

  const existing = await bloggerFetch(env, `/posts?labels=${encodeURIComponent(LABEL_COUPON)}&maxResults=150&fetchBodies=true&status=live`);
  const byId = new Map();
  for (const post of existing.items || []) {
    const m = /data-coupon-id="([^"]+)"/.exec(post.content || '');
    if (m) byId.set(m[1], post);
  }

  let created = 0, updated = 0, drafted = 0;
  for (const c of active) {
    const payload = { title: c.title, content: postBody(c), labels: [LABEL_COUPON, c.category] };
    const post = byId.get(c.id);
    if (post) {
      await bloggerFetch(env, `/posts/${post.id}`, { method: 'PATCH', body: JSON.stringify(payload) });
      updated++;
      byId.delete(c.id);
    } else {
      await bloggerFetch(env, `/posts/`, { method: 'POST', body: JSON.stringify({ ...payload, status: 'LIVE' }) });
      created++;
    }
  }
  for (const [, post] of byId) {
    await bloggerFetch(env, `/posts/${post.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'DRAFT' }) });
    drafted++;
  }
  await env.CLICKS.put('last-sync', new Date().toISOString());
  return { active: active.length, created, updated, drafted };
}

/* ---------- clicks ---------- */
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
        `https://api.admitad.com/deeplink/${env.ADMITAD_AD_SPACE_ID}/advcampaign/${env.ADMITAD_CAMPAIGN_ID}/?ulp=${encodeURIComponent(product)}&subid=product`,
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
  const stored = await env.CLICKS.get(`coupon:${id}`, 'json');
  const target = stored && stored.url ? stored.url : SITE_FALLBACK;

  if (id) {
    const day = new Date().toISOString().slice(0, 10);
    const key = `clicks:${day}:${id}`;
    const current = parseInt((await env.CLICKS.get(key)) || '0', 10);
    ctx.waitUntil(env.CLICKS.put(key, String(current + 1)));
  }

  let location = target;
  try {
    const token = await admitadToken(env);
    const res = await fetch(
      `https://api.admitad.com/deeplink/${env.ADMITAD_AD_SPACE_ID}/advcampaign/${env.ADMITAD_CAMPAIGN_ID}/?ulp=${encodeURIComponent(target)}&subid=${encodeURIComponent(id)}`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    if (res.ok) {
      const j = await res.json();
      const link = Array.isArray(j) ? j[0] && j[0].link : j.link;
      if (link) location = link;
    }
  } catch (e) { /* Admitad down: continue to store */ }

  return Response.redirect(location, 302);
}

export default {
  async scheduled(event, env, ctx) {
    ctx.waitUntil(syncToBlogger(env).catch((e) => console.error('sync failed:', e.message)));
  },
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname === '/go') return handleClick(url, env, ctx);
    if (url.pathname === '/sync') {
      if (!env.SYNC_KEY || url.searchParams.get('key') !== env.SYNC_KEY) return new Response('forbidden', { status: 403 });
      try { return Response.json({ ok: true, ...(await syncToBlogger(env)) }); }
      catch (e) { return Response.json({ ok: false, error: e.message }, { status: 500 }); }
    }
    return new Response('khasmli worker ok', { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  }
};
