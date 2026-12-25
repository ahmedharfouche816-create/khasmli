/**
 * خصملي — سحب الكوبونات من Admitad وكتابة coupons.json
 *
 * بيشتغل من GitHub Actions مرة كل يوم. مفيش أي مفتاح في الريبو:
 * المفاتيح بتتقرا من أسرار الريبو (ADMITAD_CLIENT_ID / ADMITAD_CLIENT_SECRET / ADMITAD_AD_SPACE_ID).
 *
 * المصدر: /coupons/website/{ad_space}/ — ده الـ endpoint الوحيد اللي بيرجع
 * الكود نفسه (promocode) ولينك التتبع (goto_link). الـ /coupons/ العادي بيرجعهم فاضيين.
 *
 * قواعد البيانات (كلها من اللي Admitad بترجعه فعلاً، مفيش حاجة مخترعة):
 *  - كوبونات مصر بس: اللي في regions بتاعتها EG.
 *  - الكود لازم يكون كود حقيقي: Admitad بتحط "NOT REQUIRED" للعروض اللي من غير كود، ودي بتتشال.
 *  - تاريخ الانتهاء: لو Admitad رجّعت null، الكوبون بيتكتب من غير تاريخ. مش بنخترع تاريخ.
 *  - العنوان عربي، مبني على الخصم/النوع اللي في البيانات. الكود واللينك بيتنقلوا زي ما هما.
 */

const TOKEN_URL = 'https://api.admitad.com/token/';
const API = 'https://api.admitad.com';
const FALLBACK = 'https://www.aliexpress.com/';

const CLIENT_ID = process.env.ADMITAD_CLIENT_ID || '';
const CLIENT_SECRET = process.env.ADMITAD_CLIENT_SECRET || '';
const AD_SPACE = process.env.ADMITAD_AD_SPACE_ID || '3039065';

if (!CLIENT_ID || !CLIENT_SECRET) {
  console.error('missing ADMITAD_CLIENT_ID / ADMITAD_CLIENT_SECRET');
  process.exit(1);
}

const STORE_AR = {
  'aliexpress ww': 'علي إكسبريس',
  'aliexpress': 'علي إكسبريس',
  'alibaba ww': 'علي بابا',
  'alibaba': 'علي بابا',
  'geekbuying ww': 'جيك بايينج',
  'geekbuying': 'جيك بايينج',
  'chicme ww': 'شيك مي',
  'chicme': 'شيك مي',
  'stylewe ww': 'ستايل وي',
  'stylewe': 'ستايل وي',
  'noon': 'نون',
  'noon ae sa eg': 'نون',
  'trip.com': 'تريب دوت كوم',
  'klook ww': 'كلوك',
  'klook': 'كلوك',
  'nordvpn ww': 'نورد في بي إن',
  'surfshark ww': 'سيرف شارك',
  'iherb mena': 'آي هيرب',
  'iherb ww': 'آي هيرب',
  'banggood ww': 'بانج جود',
  'proton many geos': 'بروتون',
  "kiwi.com many geo's": 'كيوي دوت كوم',
  'wondershare ww': 'وندرشير'
};

const TYPE_AR = {
  'free delivery': 'شحن مجاني',
  'order discount': 'خصم على الطلب',
  'gift for an order': 'هدية مع الطلب'
};

const CATEGORY_MAP = [
  [/personal care|pharmacy|beauty|cosmetic|perfume|health/i, 'beauty'],
  [/clothing|shoes|accessories & bags|fashion/i, 'beauty'],
  [/computers|electronics|phone|mobile|tablet/i, 'phones'],
  [/watch|jewel/i, 'watches'],
  [/sport|outdoor|recreation/i, 'sports'],
  [/toy|kids|bab|child/i, 'kids'],
  [/transport|auto|car\b|moto|vehicle/i, 'car'],
  [/diy|garden|tool|hobby|stationery|industrial/i, 'tools'],
  [/homeware|home|kitchen|furniture|appliance/i, 'home']
];

const CURRENCY_AR = { '€': 'يورو', '$': 'دولار', '£': 'جنيه إسترليني' };
const BAD_CODES = /^(not required|no code|nocode|none|n\/?a|-+|not needed)$/i;

function slug(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

function storeAr(name) {
  const key = String(name || '').toLowerCase().trim();
  return STORE_AR[key] || String(name || 'متجر').replace(/\s*WW$/i, '').trim();
}

function categoryOf(item) {
  const cats = (item.categories || []).map((c) => c.name).join(' | ');
  for (const [re, name] of CATEGORY_MAP) if (re.test(cats)) return name;
  return 'home';
}

// بيقرا الحد الأدنى من اسم الكوبون زي ما هو مكتوب: "15€ OFF for order over 150€" / "$60 off if order 300"
function minSpendFrom(name) {
  const s = String(name || '');
  const m = /(?:order over|if order|orders? (?:of|over))\s*([€$£]?)\s*(\d+(?:[.,]\d+)?)\s*([€$£]?)/i.exec(s);
  if (!m) return '';
  const cur = CURRENCY_AR[m[1] || m[3] || ''] || '';
  return ('الحد الأدنى ' + m[2] + (cur ? ' ' + cur : '')).trim();
}

// قيمة الخصم من حقل discount، ولو فاضي من الاسم ("15€ OFF" / "8% off")
function arMoney(s) {
  return String(s || '')
    .replace(/€/g, ' يورو')
    .replace(/\$/g, ' دولار')
    .replace(/£/g, ' جنيه إسترليني')
    .replace(/\s+/g, ' ')
    .trim();
}

function discountOf(item) {
  const d = String(item.discount || '').trim();
  if (d && /\d/.test(d)) return arMoney(d);
  const s = String(item.name || '');
  const pct = /(\d+(?:[.,]\d+)?)\s*%/.exec(s);
  if (pct) return pct[1].replace(',', '.') + '%';
  const amt = /([€$£])\s?(\d+(?:[.,]\d+)?)|(\d+(?:[.,]\d+)?)\s?([€$£])/.exec(s);
  if (amt) {
    const cur = CURRENCY_AR[amt[1] || amt[4]] || '';
    const val = amt[2] || amt[3];
    return (val + ' ' + cur).trim();
  }
  return '';
}

function typeOf(item) {
  const t = (item.types || [])[0];
  return t ? (TYPE_AR[String(t.name).toLowerCase().trim()] || String(t.name)) : '';
}

function titleAr(item, storeName) {
  const disc = discountOf(item);
  const type = typeOf(item);
  let head;
  if (disc) head = 'خصم ' + disc;
  else if (type) head = type;
  else head = 'عرض';
  return head + ' في ' + storeName;
}

function isFreeShipping(item) {
  const t = (item.types || []).map((x) => x.name).join(' ');
  const n = String(item.name || '');
  if (/free delivery|free shipping/i.test(n)) return true;
  return /free delivery/i.test(t) && !discountOf(item);
}

async function getToken() {
  const body = new URLSearchParams({
    grant_type: 'client_credentials',
    client_id: CLIENT_ID,
    client_secret: CLIENT_SECRET,
    scope: 'coupons_for_website'
  });
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body
  });
  if (!res.ok) throw new Error(`token ${res.status}: ${await res.text()}`);
  const json = await res.json();
  if (!json.access_token) throw new Error('token: no access_token');
  return json.access_token;
}

async function fetchCoupons(token) {
  const limit = 500;
  const out = [];
  for (let offset = 0; offset < 5000; offset += limit) {
    const url = `${API}/coupons/website/${AD_SPACE}/?limit=${limit}&offset=${offset}`;
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) throw new Error(`coupons ${res.status}: ${await res.text()}`);
    const json = await res.json();
    const results = json.results || [];
    out.push(...results);
    if (results.length < limit) break;
  }
  return out;
}

function withSubId(link, id) {
  if (!link) return '';
  const sep = link.includes('?') ? '&' : '?';
  return link + sep + 'subid=' + encodeURIComponent(id);
}

/* المتجر الوحيد المسموح بيه دلوقتي: علي إكسبريس. أي برنامج تاني بيتشال من الخلاصة. */
const ONLY_CAMPAIGN_ID = '6115';
function isAllowedStore(campaign) {
  const name = String((campaign && campaign.name) || '').toLowerCase();
  const id = String((campaign && campaign.id) || '');
  return id === ONLY_CAMPAIGN_ID || name.includes('aliexpress');
}

export function transform(raw, today) {
  const seen = new Set();
  const coupons = [];
  const skipped = { noCode: 0, notEg: 0, expired: 0, inactive: 0, dup: 0, otherStore: 0 };

  for (const item of raw) {
    if (!isAllowedStore(item.campaign)) { skipped.otherStore++; continue; }
    if (item.status && item.status !== 'active') { skipped.inactive++; continue; }
    if (item.date_end && item.date_end.slice(0, 10) < today) { skipped.expired++; continue; }
    const regions = item.regions || [];
    if (!regions.includes('EG')) { skipped.notEg++; continue; }
    const code = String(item.promocode || '').trim();
    if (!code || BAD_CODES.test(code) || !/^[A-Z0-9][A-Z0-9._-]{2,29}$/i.test(code)) { skipped.noCode++; continue; }
    if (seen.has(code)) { skipped.dup++; continue; }
    seen.add(code);

    const campaign = item.campaign || {};
    const storeName = storeAr(campaign.name);
    const target = item.goto_link || item.frameset_link || campaign.site_url || FALLBACK;
    coupons.push({
      id: 'adm-' + item.id,
      code,
      title: titleAr(item, storeName),
      discount: discountOf(item),
      min_spend: minSpendFrom(item.name),
      expires: item.date_end ? item.date_end.slice(0, 10) : '',
      category: categoryOf(item),
      store: { name: storeName, slug: slug(campaign.name).split('-')[0] || 'store', campaign_id: campaign.id || null },
      url: withSubId(target, item.id),
      image: item.image || '',
      currency: '',
      price: '',
      old_price: '',
      free_shipping: isFreeShipping(item),
      sample: false
    });
  }

  coupons.sort((a, b) => (parseFloat(b.discount) || 0) - (parseFloat(a.discount) || 0));

  return { coupons, skipped };
}

/* ===== مفتاح الكوبونات =====
   مقفول بطلب صاحب الموقع (25 ديسمبر 2026): مفيش كوبونات على الموقع خالص.
   الكود كله باقي زي ما هو؛ رجّعه بـ true بس. */
const COUPONS_ENABLED = false;

async function main() {
  if (!COUPONS_ENABLED) {
    const fs = await import('node:fs/promises');
    const data = {
      updated: new Date().toISOString(),
      click_base: '',
      product_base: '',
      fallback_url: FALLBACK,
      coupons: []
    };
    await fs.writeFile(new URL('../coupons.json', import.meta.url), JSON.stringify(data, null, 2) + '\n', 'utf8');
    console.log('الكوبونات مقفولة: coupons.json اتفضّى ومفيش سحب من Admitad');
    return;
  }
  const token = await getToken();
  const raw = await fetchCoupons(token);
  const today = new Date().toISOString().slice(0, 10);
  const { coupons, skipped } = transform(raw, today);

  const data = {
    updated: new Date().toISOString(),
    click_base: '',
    product_base: '',
    fallback_url: FALLBACK,
    coupons
  };

  const fs = await import('node:fs/promises');
  await fs.writeFile(new URL('../coupons.json', import.meta.url), JSON.stringify(data, null, 2) + '\n', 'utf8');

  console.log(`raw=${raw.length} kept=${coupons.length} other_store=${skipped.otherStore} no_code=${skipped.noCode} not_eg=${skipped.notEg} expired=${skipped.expired} inactive=${skipped.inactive} dup=${skipped.dup}`);
  for (const c of coupons) console.log(`  ${c.store.name} | ${c.code} | ${c.title} | ${c.min_spend || '-'} | ${c.expires || 'بدون تاريخ'}`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => { console.error(e); process.exit(1); });
}
