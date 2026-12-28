/**
 * بناء فهرس البحث ورفعه على KV
 *
 * ليه مش جوه الوركر: الخطة المجانية في كلاودفلير بتدي 10 ملّي ثانية معالج
 * للطلب الواحد، وبناء فهرس 104 ألف منتج بياخد ثواني. فالبناء بيتم هنا
 * (Node، مفيش حد للوقت) والوركر بيقرا الفهرس بس.
 *
 * التشغيل:
 *   CF_API_TOKEN=... node scripts/search-index-build.mjs            (بناء ورفع)
 *   CF_API_TOKEN=... node scripts/search-index-build.mjs --dry       (بناء وقياس بس)
 *
 * المفاتيح: sidx:<حرفين> لكل شظية + sidx:meta. مفيش أي كتابة على D1.
 */
import { readFileSync } from 'node:fs';

const ACC = process.env.CF_ACCOUNT_ID || '2bd5f92ced33c0bc0fd08a4c0501c702';
const DB = process.env.CF_D1_DB || '3c5b9e43-409c-46f9-b885-5a4ca0b4ab7a';
const NS = process.env.CF_KV_NS || '1aedee306be746a89fc48e7e40ae8482';
/* توكنين: D1 للقراءة، وKV للكتابة (ممكن يكون نفس التوكن لو مفيش منفصل) */
const TOKEN = process.env.CF_API_TOKEN || '';
const KV_TOKEN = process.env.CF_KV_TOKEN || TOKEN;
const PAGE = 12000;

const okCh = (c) => (/^[a-z0-9]$/.test(c) ? c : '_');
const shardOf = (w) => okCh(String(w[0] || '').toLowerCase()) + okCh(String(w[1] || '').toLowerCase());
/* كل كلمات نفس الحرفين بيفضلوا في نفس الدلو، فمطابقة البداية ما بتتقطعش.
   الدلاء بتتعبّى لحد ميجا، عشان سحب دلو واحد يفضل رخيص وسريع. */
const BUCKET_BYTES = 2500 * 1024; /* حصة KV ألف كتابة في اليوم: الدلاء الكبيرة بتقلل عدد المفاتيح */
/* بطاقات العرض: عشان البحث ما يحتاجش D1 خالص وقت الزيارة. مقسّمة 512 شظية
   بالـid، والبحث بيجيب شظايا الـ24 نتيجة بس. */
const DISP_SHARDS = 512;
const hashId = (id) => {
  let h = 0;
  const s = String(id);
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h % DISP_SHARDS;
};
const norm = (tnorm) => ' ' + String(tnorm || '').replace(/['\u2019]/g, '').replace(/[\t\r\n]+/g, ' ') + ' ';

function firstPos(normText) {
  const out = new Map();
  const n = normText.length;
  let i = 0;
  while (i < n) {
    if (normText[i] === ' ') { i++; continue; }
    const start = i;
    while (i < n && normText[i] !== ' ') i++;
    const w = normText.slice(start, i);
    if (!out.has(w)) out.set(w, start);
  }
  return out;
}

function seqOf(normText) {
  const out = [];
  const n = normText.length;
  let i = 0;
  while (i < n) {
    if (normText[i] === ' ') { i++; continue; }
    const start = i;
    while (i < n && normText[i] !== ' ') i++;
    out.push(normText.slice(start, i));
  }
  return out;
}

export function buildShards(rows, stamp) {
  const cats = [];
  const types = [];
  const catIx = new Map();
  const typeIx = new Map();
  const codeOf = (arr, map, v) => {
    const k = String(v == null ? '' : v);
    if (!map.has(k)) { map.set(k, arr.length); arr.push(k); }
    return map.get(k);
  };
  const groups = new Map();
  const push = (key, post) => {
    const sh = shardOf(key.replace(/^\u0001/, ''));
    let bucket = groups.get(sh);
    if (!bucket) { bucket = new Map(); groups.set(sh, bucket); }
    let list = bucket.get(key);
    if (!list) { list = []; bucket.set(key, list); }
    list.push(post);
  };
  const disp = new Map();
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r];
    disp.set(row.id, [String(row.title == null ? '' : row.title), String(row.type == null ? '' : row.type),
      String(row.cat == null ? '' : row.cat), String(row.price == null ? '' : row.price),
      String(row.old == null ? '' : row.old), String(row.disc == null ? '' : row.disc),
      String(row.img == null ? '' : row.img), String(row.url == null ? '' : row.url)]);
    const text = norm(row.tnorm);
    const first = firstPos(text);
    if (!first.size) continue;
    const seq = seqOf(text);
    const disc = Math.round(Number(row.disc) || 0);
    const price = Number(row.price) || 0;
    const tail = '~' + disc + '~' + price + '~' + codeOf(cats, catIx, row.cat) + '~' + codeOf(types, typeIx, row.type) + '~' + (row.rid == null ? 0 : row.rid);
    for (const ent of first) {
      if (!ent[0] || ent[0].length > 80) continue;
      push(ent[0], row.id + '~' + ent[1] + tail);
    }
    /* ثنائيات الكلمات: مطابقة العبارة ("wrist watch") من غير ما نقرا العناوين.
       المفتاح بيبدأ بحرف تحكم عشان ما يتلخبطش مع الكلمات العادية. */
    for (let i = 0; i + 1 < seq.length; i++) {
      const a = seq[i];
      const b = seq[i + 1];
      if (!a || !b || a.length > 80 || b.length > 80) continue;
      push('\u0001' + a + ' ' + b, row.id + '~0' + tail);
    }
    /* ثلاثيات: عشان عبارة من تلات كلمات تتطابق بالظبط زي SQL من غير مسح */
    for (let i = 0; i + 2 < seq.length; i++) {
      const a = seq[i];
      const b = seq[i + 1];
      const c = seq[i + 2];
      if (!a || !b || !c || a.length > 80 || b.length > 80 || c.length > 80) continue;
      push('\u0002' + a + ' ' + b + ' ' + c, row.id + '~0' + tail);
    }
  }
  /* تعبئة: بندخل مجموعات الحرفين بالترتيب في دلاء بحجم ميجا كحد أقصى */
  const prefixes = Array.from(groups.keys()).sort();
  const out = new Map();
  const map = {};
  let bytes = 0;
  let bucketIdx = -1;
  let bucketLines = [];
  let bucketSize = 0;
  const flush = () => {
    if (!bucketLines.length) return;
    const text = bucketLines.join('\n');
    out.set('b' + bucketIdx, text);
    bytes += text.length;
    bucketLines = [];
    bucketSize = 0;
  };
  for (const pf of prefixes) {
    const g = groups.get(pf);
    groups.delete(pf);
    const keys = Array.from(g.keys()).sort();
    const lines = keys.map((k) => k + '\t' + g.get(k).join(','));
    let groupSize = 0;
    for (const l of lines) groupSize += l.length + 1;
    if (bucketIdx < 0 || bucketSize + groupSize > BUCKET_BYTES) { flush(); bucketIdx++; }
    for (const l of lines) bucketLines.push(l);
    bucketSize += groupSize;
    map[pf] = bucketIdx;
  }
  flush();
  const dsh = new Map();
  for (const ent of disp) {
    const h = hashId(ent[0]);
    let m = dsh.get(h);
    if (!m) { m = {}; dsh.set(h, m); }
    m[ent[0]] = ent[1];
  }
  for (const ent of dsh) {
    const text = JSON.stringify(ent[1]);
    out.set('pd' + ent[0], text);
    bytes += text.length;
  }
  const meta = { v: Date.now(), disp: DISP_SHARDS, stamp: String(stamp || ''), rows: rows.length, cats, types, buckets: out.size, map, bytes, tri: true };
  return { shards: out, meta };
}

async function d1(sql, params) {
  const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${ACC}/d1/database/${DB}/query`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(params && params.length ? { sql, params } : { sql })
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok || !j.success) throw new Error('D1 ' + res.status + ': ' + JSON.stringify(j.errors || j).slice(0, 300));
  const r = (j.result || [])[0] || {};
  return { rows: r.results || [], meta: r.meta || {} };
}

async function kvPut(key, value) {
  const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${ACC}/storage/kv/namespaces/${NS}/values/${encodeURIComponent(key)}`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${KV_TOKEN}`, 'Content-Type': 'text/plain' },
    body: value
  });
  if (!res.ok) throw new Error('KV ' + key + ' ' + res.status + ' ' + (await res.text()).slice(0, 200));
}

async function kvGet(key) {
  const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${ACC}/storage/kv/namespaces/${NS}/values/${encodeURIComponent(key)}`, {
    headers: { Authorization: `Bearer ${KV_TOKEN}` }
  });
  if (!res.ok) return null;
  return await res.text();
}

async function main() {
  const dry = process.argv.includes('--dry');
  const force = process.argv.includes('--force');
  /* البصمة: من البيئة أو من ملف الكتالوج اللي المزامنة لسه كاتباه */
  let stamp = process.env.CATALOG_STAMP || '';
  if (!stamp) {
    try { stamp = String(JSON.parse(readFileSync(new URL('../data/index.json', import.meta.url), 'utf8')).updated || ''); } catch (e) {}
  }
  /* لو الفهرس مبني على نفس البصمة، مفيش داعي نقرا الكتالوج تاني */
  const cur = await kvGet('sidx:meta').catch(() => null);
  if (cur && !dry && !force) {
    try {
      const m = JSON.parse(cur);
      if (m && m.stamp && stamp && String(m.stamp) === String(stamp) && !m.failed) {
        console.log('up to date, stamp', stamp);
        return;
      }
    } catch (e) {}
  }
  const rows = [];
  let readRows = 0;
  let last = 0;
  for (;;) {
    const r = await d1('SELECT rowid AS rid,id,title,tnorm,type,cat,price,old,disc,img,url FROM products WHERE rowid > ? ORDER BY rowid LIMIT ?', [last, PAGE]);
    for (const row of r.rows) rows.push(row);
    readRows += r.meta.rows_read || r.rows.length;
    if (r.rows.length) last = r.rows[r.rows.length - 1].rid;
    if (r.rows.length < PAGE) break;
  }
  console.log('rows', rows.length, 'rows_read', readRows);
  const { shards, meta } = buildShards(rows, stamp);
  console.log('shards', shards.size, 'bytes', meta.bytes, 'largest', Math.max(...Array.from(shards.values(), (v) => v.length)));
  if (dry) return;
  /* الرفع بمجموعة صغيرة متوازية: 605 مفاتيح واحد واحد بتاخد دقيقتين ونص،
     والمهل الزمنية للتنفيذ أقصر من كده. 6 في المرة = حوالي 30 ثانية. */
  let n = 0;
  const entries = Array.from(shards.entries());
  for (let i = 0; i < entries.length; i += 6) {
    const chunk = entries.slice(i, i + 6);
    await Promise.all(chunk.map(([k, v]) => kvPut('sidx:' + k, v)));
    for (const [k] of chunk) shards.delete(k);
    n += chunk.length;
  }
  await kvPut('sidx:meta', JSON.stringify(meta));
  console.log('uploaded', n + 1, 'keys, stamp', meta.stamp);
}

if (process.argv[1] && /search-index-build\.mjs$/.test(process.argv[1])) {
  main().catch((e) => { console.error('FAILED', e.message); process.exit(1); });
}
