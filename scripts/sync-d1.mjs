/**
 * مزامنة كتالوج D1 — الفرق بس (upsert للجديد والمتغير + مسح اللي اتشال)
 *
 * ليه: الخطة المجانية في Cloudflare بتسمح بـ100,000 صف مكتوب في اليوم.
 * إعادة كتابة الكتالوج كله كل يوم (102,000 صف) بتاكل الحصة كلها وتفشل.
 * فبنقرا اللي في D1 دلوقتي، بنقارن، وبنكتب اللي اتغير بس.
 *
 * التشغيل: بيتنادى من scripts/sync-products.mjs بعد ما يكتب ملفات data/.
 *   CF_API_TOKEN   توكن Cloudflare صلاحية D1 Edit (سر في الريبو)
 *   CF_ACCOUNT_ID  حساب Cloudflare
 *   CF_D1_DB       معرف قاعدة khasmli_catalog
 *   D1_MAX_WRITES  أقصى عدد صفوف نكتبها في المرة الواحدة (افتراضي 90000)
 *
 * الاختبار اليدوي: node scripts/sync-d1.mjs --check  (بيقرا بس، مفيش كتابة)
 */

const DEFAULT_ACC = '2bd5f92ced33c0bc0fd08a4c0501c702';
const DEFAULT_DB = '3c5b9e43-409c-46f9-b885-5a4ca0b4ab7a';
const PAGE = 5000;        // صفوف في كل قراءة
const BATCH_STMTS = 200;  // statements في الطلب الواحد
const IN_CHUNK = 100;     // أقصى عدد ids في DELETE واحد
const MIN_CATALOG = 1000; // تحت كده بنفترض إن السحب فشل: ممنوع نمسح حاجة

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function cfg() {
  return {
    token: process.env.CF_API_TOKEN || '',
    acc: process.env.CF_ACCOUNT_ID || DEFAULT_ACC,
    db: process.env.CF_D1_DB || DEFAULT_DB
  };
}

async function query(c, sql, params) {
  const body = JSON.stringify(params && params.length ? { sql, params } : { sql });
  let last;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${c.acc}/d1/database/${c.db}/query`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${c.token}`, 'Content-Type': 'application/json' },
        body
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok && json.success) return json.result || [];
      const detail = JSON.stringify(json.errors || json).slice(0, 300);
      const err = new Error(`D1 ${res.status}: ${detail}`);
      if (res.status === 429 || res.status >= 500) { last = err; await sleep(1500 * (attempt + 1)); continue; }
      throw err;
    } catch (e) {
      if (/^D1 \d\d\d:/.test(e.message)) throw e;
      last = e;
      await sleep(1500 * (attempt + 1));
    }
  }
  throw last;
}

function q(v) {
  return "'" + String(v == null ? '' : v).replace(/\u0000/g, '').replace(/'/g, "''") + "'";
}
function money(v) {
  const n = Number(v);
  return Number.isFinite(n) ? String(Math.round(n * 100) / 100) : '0';
}

/* بصمة الصف: بنقارن الحاجات اللي بتفرق في العرض. العنوان والصورة واللينك
   بنقارن طولهم بس (مش محتوى) عشان القراءة تفضل رخيصة. */
function sigExisting(r) {
  return [money(r.price), money(r.old), String(Math.round(Number(r.disc) || 0)), r.type || '', r.cat || '',
    String(Number(r.tl) || 0), String(Number(r.il) || 0), String(Number(r.ul) || 0)].join('|');
}
function sigNew(r) {
  return [money(r.price), money(r.old), String(Math.round(Number(r.disc) || 0)), r.type || '', r.cat || '',
    String(String(r.title || '').length), String(String(r.img || '').length), String(String(r.url || '').length)].join('|');
}

async function fetchExisting(c) {
  const map = new Map();
  let lastId = '';
  for (;;) {
    const rs = await query(c,
      'SELECT id, price, old, disc, type, cat, length(title) AS tl, length(img) AS il, length(url) AS ul ' +
      'FROM products WHERE id > ? ORDER BY id LIMIT ' + PAGE, [lastId]);
    const rows = (rs[0] && rs[0].results) || [];
    for (const r of rows) map.set(r.id, sigExisting(r));
    if (rows.length < PAGE) break;
    lastId = rows[rows.length - 1].id;
  }
  return map;
}

function upsertSql(r, upd) {
  return 'INSERT INTO products(id,title,tnorm,type,cat,price,old,disc,img,url,upd) VALUES(' +
    q(r.id) + ',' + q(r.title) + ',' + q(String(r.title || '').toLowerCase()) + ',' + q(r.type) + ',' + q(r.cat) + ',' +
    money(r.price) + ',' + money(r.old) + ',' + String(Math.round(Number(r.disc) || 0)) + ',' +
    q(r.img) + ',' + q(r.url) + ',' + q(upd || r.upd || '') + ') ' +
    'ON CONFLICT(id) DO UPDATE SET title=excluded.title, tnorm=excluded.tnorm, type=excluded.type, cat=excluded.cat, ' +
    'price=excluded.price, old=excluded.old, disc=excluded.disc, img=excluded.img, url=excluded.url, upd=excluded.upd';
}

/* بننفذ دفعة؛ لو فشلت بنجربها واحدة واحدة عشان نعرف فين وقفت (الحصة خلصت مثلًا) */
async function applyBatch(c, stmts) {
  try {
    await query(c, stmts.join(';\n'));
    return { ok: stmts.length, failed: null };
  } catch (e) {
    let ok = 0;
    for (const s of stmts) {
      try { await query(c, s); ok++; }
      catch (e2) { return { ok, failed: String(e2.message).slice(0, 300) }; }
    }
    return { ok, failed: String(e.message).slice(0, 300) };
  }
}

export async function syncD1(rows, opts = {}) {
  const c = cfg();
  if (!c.token) return { skipped: 'CF_API_TOKEN مش متظبط — مفيش مزامنة D1' };
  const maxWrites = opts.maxWrites === undefined || opts.maxWrites === null
    ? Number(process.env.D1_MAX_WRITES || 90000)
    : Number(opts.maxWrites);
  const t0 = Date.now();

  const existing = await fetchExisting(c);
  const upsertsNew = [], upsertsChanged = [];
  const seen = new Set();
  for (const r of rows) {
    if (!r || !r.id || seen.has(r.id)) continue;
    seen.add(r.id);
    const prev = existing.get(r.id);
    if (prev === undefined) upsertsNew.push(r);
    else if (prev !== sigNew(r)) upsertsChanged.push(r);
  }
  const stale = [];
  if (rows.length >= MIN_CATALOG) {
    for (const id of existing.keys()) if (!seen.has(id)) stale.push(id);
  }

  const plan = upsertsNew.concat(upsertsChanged);
  const todo = plan.slice(0, maxWrites);
  const deleteBudget = Math.max(0, maxWrites - todo.length);
  const toDelete = stale.slice(0, deleteBudget);

  let written = 0, failed = null;
  for (let i = 0; i < todo.length; i += BATCH_STMTS) {
    const slice = todo.slice(i, i + BATCH_STMTS);
    const res = await applyBatch(c, slice.map((r) => upsertSql(r, opts.updated)));
    written += res.ok;
    if (res.failed) { failed = res.failed; break; }
  }
  if (!failed) {
    for (let i = 0; i < toDelete.length; i += IN_CHUNK) {
      const chunk = toDelete.slice(i, i + IN_CHUNK);
      const res = await applyBatch(c, ['DELETE FROM products WHERE id IN (' + chunk.map(q).join(',') + ')']);
      written += res.ok ? chunk.length : 0;
      if (res.failed) { failed = res.failed; break; }
    }
  }

  return {
    d1_before: existing.size,
    catalog: rows.length,
    new: upsertsNew.length,
    changed: upsertsChanged.length,
    stale: stale.length,
    written,
    deferred: (plan.length - todo.length) + (stale.length - toDelete.length),
    max_writes: maxWrites,
    failed,
    ms: Date.now() - t0
  };
}

/* ---------- تشغيل يدوي: فحص بس ---------- */
if (process.argv[1] && /sync-d1\.mjs$/.test(process.argv[1])) {
  const c = cfg();
  if (!c.token) { console.log('CF_API_TOKEN مش متظبط'); process.exit(1); }
  const rs = await query(c, 'SELECT COUNT(*) AS n FROM products');
  console.log('D1 rows: ' + ((rs[0] && rs[0].results && rs[0].results[0] && rs[0].results[0].n) || 0));
  const sample = await query(c, 'SELECT id, title, price, disc FROM products ORDER BY disc DESC LIMIT 3');
  console.log(JSON.stringify((sample[0] && sample[0].results) || [], null, 1));
}
