/**
 * بناء فهرس بحث FTS5 على جدول products — على دفعات، مش في مرة واحدة.
 *
 * ليه: البحث الحالي بيمسح الجدول كله بـ LIKE، وده بطيء مع 100 ألف صف.
 * الفهرس بيقلل الصفوف اللي المسح بيشوفها، والترتيب والنتايج بتفضل زي ما هي
 * (الفهرس مجرد فلتر مبدئي، وشروط LIKE الأصلية لسه بتشتغل بعده).
 *
 * ليه دفعات: الخطة المجانية 100,000 صف مكتوب في اليوم، والمزامنة اليومية
 * بتاخد حوالي 26 ألف. فبنبني شريحة كل تشغيل لحد ما يخلص.
 *
 * الحالة بتتسجل في جدول meta:
 *   fts_upto   آخر id اتبنى (البناء بيمشي بالـ id تصاعدي)
 *   fts_start  وقت بداية البناء (بنستخدمه في تصحيح اللي اتغير أثناء البناء)
 *   fts_ready  '1' لما البناء يخلص — الوركر بيفتح مسار FTS بس لما يكون '1'
 *
 * التشغيل: node scripts/fts-build.mjs [--status] [--chunk 40000]
 *   --status  يطبع الحالة بس، من غير أي كتابة
 */

const DEFAULT_ACC = '2bd5f92ced33c0bc0fd08a4c0501c702';
const DEFAULT_DB = '3c5b9e43-409c-46f9-b885-5a4ca0b4ab7a';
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

async function one(c, sql, params) {
  const rs = await query(c, sql, params);
  const r = (rs[0] && rs[0].results) || [];
  return r[0] || null;
}

async function metaGet(c, k) {
  const r = await one(c, 'SELECT v FROM meta WHERE k = ?', [k]);
  return r ? r.v : null;
}
async function metaSet(c, k, v) {
  await query(c, "INSERT INTO meta(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v", [k, String(v)]);
}

const DDL = [
  'CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY, v TEXT)',
  "CREATE VIRTUAL TABLE IF NOT EXISTS products_fts USING fts5(title, content='products', content_rowid='id', tokenize='trigram')",
  'CREATE TRIGGER IF NOT EXISTS products_fts_ai AFTER INSERT ON products BEGIN ' +
    'INSERT INTO products_fts(rowid,title) VALUES(new.id,new.title); END',
  'CREATE TRIGGER IF NOT EXISTS products_fts_ad AFTER DELETE ON products BEGIN ' +
    "INSERT INTO products_fts(products_fts,rowid,title) VALUES('delete',old.id,old.title); END",
  'CREATE TRIGGER IF NOT EXISTS products_fts_au AFTER UPDATE ON products BEGIN ' +
    "INSERT INTO products_fts(products_fts,rowid,title) VALUES('delete',old.id,old.title); " +
    'INSERT INTO products_fts(rowid,title) VALUES(new.id,new.title); END'
];

export async function status() {
  const c = cfg();
  const out = { rows: null, upto: null, ready: null, indexed: null, pending: null, size_mb: null };
  out.rows = (await one(c, 'SELECT COUNT(*) AS n FROM products'))?.n ?? null;
  try { out.upto = await metaGet(c, 'fts_upto'); } catch (e) { out.upto = 'no-meta-table'; }
  try { out.ready = await metaGet(c, 'fts_ready'); } catch (e) { out.ready = null; }
  try {
    out.max_id = (await one(c, 'SELECT MAX(id) AS m FROM products'))?.m ?? null;
    out.pending = (await one(c, 'SELECT COUNT(*) AS n FROM products WHERE id > ?', [String(out.upto || 0)]))?.n ?? null;
  } catch (e) { out.pending = 'no-fts-table'; }
  return out;
}

export async function build(opts = {}) {
  const c = cfg();
  if (!c.token) return { skipped: 'CF_API_TOKEN مش متظبط' };
  const chunk = Number(opts.chunk || process.env.FTS_CHUNK || 40000);
  const force = !!opts.force;
  const t0 = Date.now();

  for (const sql of DDL) await query(c, sql);

  const ready = await metaGet(c, 'fts_ready');
  if (ready === '1') {
    const st = await status();
    return { already: true, ...st, ms: Date.now() - t0 };
  }
  /* دفعة واحدة في اليوم: المزامنة اليومية بتاخد حوالي 26 ألف من الـ100 ألف،
     وبناء الفهرس بياخد حوالي 40 ألف. لو خليت الووركفلو بيشغّل دفعة كل ساعتين
     هنعدي السقف اليومي ونجوّع المزامنة نفسها. */
  const today = new Date().toISOString().slice(0, 10);
  const lastRun = await metaGet(c, 'fts_last');
  if (!opts.force && lastRun === today) {
    return { skipped: 'دفعة النهارده اتعملت خلاص (' + today + ')', ms: Date.now() - t0 };
  }
  await metaSet(c, 'fts_last', today);

  let upto = Number(await metaGet(c, 'fts_upto') || 0);
  let start = await metaGet(c, 'fts_start');
  if (!start) { start = new Date().toISOString(); await metaSet(c, 'fts_start', start); }

  const last = (await one(c, 'SELECT MAX(id) AS m FROM products'))?.m || 0;
  const endRow = await one(c, 'SELECT id FROM products WHERE id > ? ORDER BY id LIMIT 1 OFFSET ?', [upto, chunk - 1]);
  const end = endRow ? endRow.id : last;

  const before = (await one(c, 'SELECT COUNT(*) AS n FROM products_fts'))?.n || 0;
  await query(c,
    'INSERT OR REPLACE INTO products_fts(rowid,title) SELECT id,title FROM products WHERE id > ? AND id <= ?',
    [upto, end]);
  const after = (await one(c, 'SELECT COUNT(*) AS n FROM products_fts'))?.n || 0;
  await metaSet(c, 'fts_upto', end);

  const remaining = (await one(c, 'SELECT COUNT(*) AS n FROM products WHERE id > ?', [end]))?.n || 0;
  let done = false;
  if (remaining === 0) {
    /* تصحيح اللي اتغير أثناء البناء: الفهرس اتبني على دفعات، فأي صف اتعدل
       بعد ما اتبنى (أو قبلها) بيتكتب تاني بالنسخة الحالية. */
    await query(c,
      'INSERT OR REPLACE INTO products_fts(rowid,title) SELECT id,title FROM products WHERE upd >= ?', [start]);
    /* عدّ الصفوف مش دليل هنا: جدول external content بيقرا العد من products
       نفسه، فالعد هيتساوى دايمًا. الدليل الحقيقي هو integrity-check. */
    let integrity = 'ok';
    try { await query(c, "INSERT INTO products_fts(products_fts) VALUES('integrity-check')"); }
    catch (e) { integrity = String(e.message).slice(0, 200); }
    if (integrity === 'ok') { await metaSet(c, 'fts_ready', '1'); done = true; }
    return { built: after - before, integrity, ready: done, ms: Date.now() - t0 };
  }
  return { built: after - before, upto: end, remaining, ready: false, ms: Date.now() - t0 };
}

if (process.argv[1] && /fts-build\.mjs$/.test(process.argv[1])) {
  const c = cfg();
  if (!c.token) { console.log('CF_API_TOKEN مش متظبط'); process.exit(1); }
  if (process.argv.includes('--status')) {
    console.log(JSON.stringify(await status(), null, 1));
  } else {
    const i = process.argv.indexOf('--chunk');
    const chunk = i > -1 ? Number(process.argv[i + 1]) : undefined;
    console.log(JSON.stringify(await build({ chunk, force: process.argv.includes('--force') }), null, 1));
  }
}
