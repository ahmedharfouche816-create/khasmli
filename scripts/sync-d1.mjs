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

import { buildKeep, loadKeep, saveKeep, isBlocked, beatsWeakest, MAX_NEW_PER_RUN, TARGET_KEEP } from './keep.mjs';

const DEFAULT_ACC = '2bd5f92ced33c0bc0fd08a4c0501c702';
const DEFAULT_DB = '3c5b9e43-409c-46f9-b885-5a4ca0b4ab7a';
const PAGE = 5000;        // صفوف في كل قراءة
const BATCH_STMTS = 200;  // statements في الطلب الواحد
const IN_CHUNK = 100;     // أقصى عدد ids في DELETE واحد
const MIN_CATALOG = 1000; // تحت كده بنفترض إن السحب فشل: ممنوع نمسح حاجة
const PRUNE_CAP = Number(process.env.D1_PRUNE_CAP || 20000); // سقف احتياطي للتقليم
/* كل صف بنكتبه بيكلف حوالي 5 صفوف في حصة D1: الصف نفسه + فهرس FTS + فهارس الأعمدة.
   الحصة 100,000 صف في اليوم، فبنسيب 5% أمان وبنقيس التقليم على اللي فاضل فعليًا. */
const ROW_COST = Number(process.env.D1_ROW_COST || 8);
const DAILY_BUDGET = Number(process.env.D1_DAILY_BUDGET || 95000);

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

/* بصمة الصف: بنقارن الحاجات اللي بتفرق في العرض، والعنوان والصورة واللينك
   بنقارنهم كنص كامل مش بطولهم. الطول كان بيفوّت تعديل بنفس الطول (صورة
   بتبدل بصورة ليها نفس عدد الحروف، عنوان بيتصلح من غير ما طوله يتغير)،
   وساعتها الصف القديم بيفضل في D1 غلط. القراءة أغلى شوية (بنقرا النص بدل
   طوله، حوالي 20 ميجا في المزامنة) والقراءات نفسها مش بتزيد. */
function sigOf(r) {
  return [money(r.price), money(r.old), String(Math.round(Number(r.disc) || 0)), r.type || '', r.cat || '',
    String(r.title || ''), String(r.img || ''), String(r.url || '')].join('|');
}

async function fetchExisting(c) {
  const map = new Map();
  const meta = new Map();
  let lastId = '';
  for (;;) {
    const rs = await query(c,
      'SELECT id, price, old, disc, type, cat, title, img, url ' +
      'FROM products WHERE id > ? ORDER BY id LIMIT ' + PAGE, [lastId]);
    const rows = (rs[0] && rs[0].results) || [];
    for (const r of rows) {
      map.set(r.id, sigOf(r));
      meta.set(r.id, { disc: Number(r.disc) || 0, save: (Number(r.old) || 0) - (Number(r.price) || 0), type: r.type || '' });
    }
    if (rows.length < PAGE) break;
    lastId = rows[rows.length - 1].id;
  }
  return { map, meta };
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

  const ex = await fetchExisting(c);
  const existing = ex.map;
  const existingMeta = ex.meta;
  const dq = (sql, params) => query(c, sql, params);
  const seen = new Set();
  for (const r of rows) {
    if (!r || !r.id || seen.has(r.id)) continue;
    seen.add(r.id);
  }

  /* ---------- قائمة الإبقاء ---------- */
  let keep = await loadKeep(dq);
  const feedOk = rows.length >= MIN_CATALOG;
  if (keep.ids.size === 0) {
    if (!feedOk) {
      return { skipped: 'الخلاصة صغيرة والقائمة مش موجودة — مفيش كتابة' };
    }
    const built = buildKeep(rows);
    if (built.total < 20000) {
      return { skipped: 'قائمة الإبقاء صغيرة (' + built.total + ') — مش هنسجلها', feed: built.feed };
    }
    const stmts = await saveKeep(dq, built.ids, {
      target: TARGET_KEEP, built_at: new Date().toISOString(), feed: built.feed, blocked: built.blocked, per_type: built.perType
    });
    const res = await applyBatch(c, stmts);
    return {
      keep_built: built.total, blocked: built.blocked, feed: built.feed,
      keep_rows_written: res.ok, failed: res.failed, ms: Date.now() - t0,
      note: 'اتبنت قائمة الإبقاء — مفيش أي مسح في اللفة دي'
    };
  }
  const pruneFlag = keep.meta ? String(keep.meta.prune_on || '') : '';
  const pruneOn = pruneFlag === '1';
  /* prune_on = 'off' يعني مزامنة بس: لا تقليم ولا مسح للي خرج من الخلاصة. */
  const deletesOff = pruneFlag === 'off';
  const mode = pruneOn ? 'prune' : (deletesOff ? 'off' : 'deletes');

  /* الأضعف في كل نوع من اللي محتفظينه: الإحلال بيحصل عليه بس،
     فعدد المنتجات بيفضل 30,000 بالظبط ومش بيكبر لوحده. */
  const weakestByType = new Map();
  if (pruneOn) {
    for (const [id, m] of existingMeta) {
      if (!keep.ids.has(String(id))) continue;
      const t = m.type || 'أخرى';
      if (!weakestByType.has(t)) weakestByType.set(t, []);
      weakestByType.get(t).push({ id: String(id), disc: m.disc, save: m.save });
    }
    for (const arr of weakestByType.values()) {
      arr.sort((a, b) => (a.disc - b.disc) || (a.save - b.save));
    }
  }

  /* القائمة فيها ids لمنتجات مش موجودة في products ولا في الخلاصة: اتضافت في
     تعبئة وخرجت من الخلاصة قبل ما تتسجل، فبتاخد مكان في الـ30,000 ومش بتتسجل
     أبداً (المسح اليومي بيشيل اللي موجود في D1 بس). بنشيلها هنا. */
  let droppedDead = 0;
  for (const id of Array.from(keep.ids)) {
    if (!existing.has(id) && !seen.has(id)) { keep.ids.delete(id); droppedDead++; }
  }

  const upsertsNew = [], upsertsChanged = [], intake = [], displaced = [];
  for (const r of rows) {
    if (!r || !r.id) continue;
    if (!keep.ids.has(String(r.id))) {
      if (isBlocked(r.title)) continue;
      if (!pruneOn) continue;
      if (intake.length >= MAX_NEW_PER_RUN) continue;
      const arr = weakestByType.get(r.type || 'أخرى');
      if (!arr || !arr.length) continue;
      const w = arr[0];
      if (!beatsWeakest(r, w)) continue;
      arr.shift();
      displaced.push(w.id);
      intake.push(r);
      continue;
    }
    const prev = existing.get(r.id);
    if (prev === undefined) upsertsNew.push(r);
    else if (prev !== sigOf(r)) upsertsChanged.push(r);
  }
  const stale = [];
  if (feedOk) {
    for (const id of existing.keys()) if (!seen.has(id)) stale.push(id);
  }

  /* التعبئة بتحصل قبل حساب المسح عن قصد: اللي بيدخل القائمة الليلة مايتشالش
     في نفس اللفة، والقائمة نفسها هي الأرضية اللي المسح بيقف عندها. */
  let refilled = 0;
  if (feedOk && keep.ids.size < TARGET_KEEP) {
    const built = buildKeep(rows);
    /* الأولوية لمنتجاته موجودة فعلاً في D1، وبعدها للي في الخلاصة وهيتسجل
       في اللفة الجاية. */
    for (const pass of [1, 2]) {
      for (const id of built.ids) {
        if (keep.ids.size >= TARGET_KEEP) break;
        if (keep.ids.has(id)) continue;
        const live = existing.has(id);
        if (pass === 1 && !live) continue;
        if (pass === 2 && live) continue;
        keep.ids.add(id);
        refilled++;
      }
    }
  }

  /* مود التنضيف: بنكتب الجديد بس ونسيب تحديث الأسعار، عشان حصة اليوم كلها
     تروح في المسح. الأسعار بتفضل زي آخر مزامنة كاملة لحد ما المود يتقفل. */
  const purge = String(process.env.D1_PURGE || '') === '1';
  const plan = purge ? upsertsNew.concat(intake) : upsertsNew.concat(upsertsChanged, intake);
  const todo = plan.slice(0, maxWrites);
  /* وقت التقليم بنوقف مسح "اللي خرج من الخلاصة": التقليم بيمسحه على أي حال،
     ومسحه اليومي لوحده بياكل نص الحصة (14,428 صف × 5 = 72,000 صف). */
  const deleteBudget = (pruneOn || deletesOff) ? 0 : Math.max(0, maxWrites - todo.length);
  const toDelete = stale.slice(0, deleteBudget);

  /* التقليم: بيتشغّل بس لو meta.prune_on = '1'، وبسقف في المرة الواحدة */
  const displacedSet = new Set(displaced);
  let pruneTargets = displaced.slice();
  /* التكلفة الحقيقية مش رقم واحد: المنتج الجديد بيكلف 6 صفوف (الصف + 5 فهارس)،
     والتعديل على السعر بس 4 (الصف + 3 فهارس)، والمسح 6. اتقاست على لفة
     27 ديسمبر بعد ما شلنا تريجرز FTS. */
  const COST_NEW = Number(process.env.D1_COST_NEW || 6);
  const COST_CHG = Number(process.env.D1_COST_CHG || 4);
  const COST_DEL = Number(process.env.D1_COST_DEL || 6);
  const estWriteRows = upsertsNew.length * COST_NEW +
    (purge ? 0 : upsertsChanged.length * COST_CHG) +
    intake.length * COST_NEW + displaced.length * COST_DEL;
  const pruneRoom = Math.max(0, Math.floor((DAILY_BUDGET - estWriteRows) / COST_DEL) - displaced.length);
  if (pruneOn && feedOk) {
    const room = Math.min(PRUNE_CAP, pruneRoom, Math.max(0, maxWrites - todo.length - toDelete.length));
    /* اللي خرج من الخلاصة هو أول اللي المفروض يمشي، فمش بنستثنيه من المسح.
       الحماية الحقيقية هي القائمة: أي id فيها مش بيتلمس. */
    for (const id of existing.keys()) {
      if (pruneTargets.length >= room) break;
      if (keep.ids.has(String(id)) || displacedSet.has(id)) continue;
      pruneTargets.push(id);
    }
  }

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
  let pruned = 0;
  if (!failed) {
    for (let i = 0; i < pruneTargets.length; i += IN_CHUNK) {
      const chunk = pruneTargets.slice(i, i + IN_CHUNK);
      const res = await applyBatch(c, ['DELETE FROM products WHERE id IN (' + chunk.map(q).join(',') + ')']);
      pruned += res.ok ? chunk.length : 0;
      written += res.ok ? chunk.length : 0;
      if (res.failed) { failed = res.failed; break; }
    }
  }

  /* تحديث القائمة: اللي دخل جديد يتضاف، واللي خرج من الخلاصة يتشال */
  let keepUpdated = 0;
  /* في مود off القائمة متجمدة زي ما هي: مفيش مسح ومفيش إحلال، فمش بنلمسها. */
  if (!failed && !deletesOff) {
    for (const r of intake) keep.ids.add(String(r.id));
    for (const id of displaced) keep.ids.delete(String(id));
    for (const id of stale) keep.ids.delete(String(id));
    /* لو اللي خرج من الخلاصة نزّل القائمة، بنكمّلها تاني قبل الحفظ: تحت 20,000
       المحمّل بيعتبرها تالفة ويبنيها من الصفر. */
    if (feedOk && keep.ids.size < TARGET_KEEP) {
      const built2 = buildKeep(rows);
      for (const pass of [1, 2]) {
        for (const id of built2.ids) {
          if (keep.ids.size >= TARGET_KEEP) break;
          if (keep.ids.has(id)) continue;
          const live = existing.has(id);
          if (pass === 1 && !live) continue;
          if (pass === 2 && live) continue;
          keep.ids.add(id);
          refilled++;
        }
      }
    }
    if (intake.length || stale.length || displaced.length || refilled) {
      const stmts = await saveKeep(dq, keep.ids, Object.assign({}, keep.meta, { updated_at: new Date().toISOString() }));
      const res = await applyBatch(c, stmts);
      keepUpdated = res.ok ? 1 : 0;
    }
  }

  return {
    d1_before: existing.size,
    keep_total: keep.ids.size,
    prune_on: pruneOn,
    mode,
    intake: intake.length,
    prune_candidates: pruneTargets.length,
    est_rows_written: estWriteRows + pruneTargets.length * COST_DEL,
    pruned,
    keep_saved: keepUpdated,
    refilled,
    dropped_dead: droppedDead,
    purge,
    skipped_changed: purge ? upsertsChanged.length : 0,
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
