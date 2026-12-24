/**
 * قائمة الإبقاء (keep list) + فلتر المنع + تقليم الكتالوج
 *
 * ليه: المزامنة بتقارن الخلاصة بالجدول، فأي منتج بنمسحه ولسه في الخلاصة
 * بيرجع "جديد" تاني يوم. عشان كده بنحتفظ بقائمة المنتجات المسموح بيها في
 * جدول meta، والمزامنة بتكتب بس اللي في القائمة.
 *
 * مفيش أي مسح بيحصل من الملف ده لوحده:
 *   - بناء القائمة بيحصل مرة واحدة وبيتخزن، مش بيمسح حاجة.
 *   - المسح الفعلي محتاج meta.prune_on = '1'، ومحدود بعدد صفوف في المرة.
 */

export const TARGET_KEEP = 30000;   // عدد المنتجات المستهدفة
export const FLOOR_PER_TYPE = 300;  // أقل عدد بيفضل من كل نوع
/* حد أدنى أعلى للأساسيات: الإلكترونيات والملابس والأحذية والمنزل.
   من غيرها الإلكترونيات كانت بتاخد 38% بس من اللي عندها. */
export const CLOTH_TYPES = ['أخرى','توب','فيست/تانك','قميص/بلوزة','بنطلون','فستان','جاكيت/هودي','تيشيرت','جوارب/تحتية','لبس رياضي','قبعة/طرحة'];
export const GROUP_FLOORS = { electronics: 800, clothing: 700, shoes: 2000, home: 600 };
export const MAX_NEW_PER_RUN = 300; // أقصى عدد إحلال في المزامنة الواحدة
export const MARGIN_DISC = 5;      // لازم الجديد يزيد 5 نقاط خصم على الأقل
export const MARGIN_SAVE = 0.10;   // أو نفس الخصم وبيوفر 10% أكتر
export const KEEP_CHUNK = 4000;     // عدد المعرفات في صف meta واحد
export const MIN_KEEP = 20000;      // أقل من كده نعتبر القائمة تالفة ومش بنستخدمها

/* ---------- فلتر المنع: أربع قواعد ---------- */
const SAFE = ['cover up','coverup','pantyhose','incontinence','diaper','laundry','washing','thong sandal','fake thong','babydoll blouse','babydoll dress','babydoll top','babydoll tee','babydoll shirt'];
const R1 = ['sex toy','adult sex','adult toy','adult product','dildo','vibrator','masturbat','strapon','strap on','anal plug','butt plug','chastity','bdsm','bondage','fetish','sissy','crotchless','open crotch','shemale','sex shop','erotic lingerie','pussy','vagina','penis','cock cage','cock ring','sex doll','adult game','sex pants'];
const R2 = ['lingerie','panties','panty','pantys','bralette','bodystocking','babydoll','chemise','nightgown','nightdress','shapewear','waist trainer','garter','thong','underwear','underpants','push up bra',' bra '];
const R2_SKIP = ['sports bra','cycling','bike','maternity','doll','prolapse','hospital','nursing',' men ','men s','mens','thermal','base layer','base shirt','plush','1 3','1 4','1 6','1 12'];
const R3SWIM = ['bikini','monokini','tankini','swimsuit','swimwear','bathing suit','beachwear'];
const GARMENT = ['dress','skirt','top','blouse','shirt','jumpsuit','bodysuit','shorts','leotard','tunic','kaftan','caftan'];
const R3MOD = ['backless','open front','open back','cut out','cutout','mini skirt','mini dress','short skirt'];
const AMB_MOD = ['sexy','mesh','lace','off shoulder','v neck','crop top','tight','sleeveless','halter','tube top','camisole','padded','push up','deep v','plunge','bodycon','low cut','cleavage','fishnet','sheer','see through','see-through','transparent'];
const R4 = ['lgbt','rainbow flag','rainbow pride','gay pride','pride flag','pride month','same sex','lesbian','bisexual','transgender','trans youth','queer','nonbinary','non binary','love is love','two mommies','two daddies','drag queen','boys love','girls love','yaoi','yuri','pansexual','sapphic','lgbtqia'];
const AMB_LGBT = ['rainbow','gay'];
const AMB_OTHER = ['briefs','boxer briefs','sports bra','sleepwear','pajama','corset'];

function classify(title) {
  const t = ' ' + String(title || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ') + ' ';
  const has = (arr) => arr.some((w) => t.includes(w));
  const safe = has(SAFE);
  let r = 0;
  if (!safe) {
    if (has(R1)) r = 1;
    else if (has(R2) && !has(R2_SKIP)) {
      if (t.includes('chemise') && !['lingerie','satin','silk','sexy','nightgown'].some((w) => t.includes(w))) { /* chemise فرنساوي = قميص */ }
      else r = 2;
    }
    if (!r) {
      if (has(R3SWIM)) r = 3;
      else if (has(GARMENT) && has(R3MOD)) r = 3;
    }
    if (!r && has(R4)) r = 4;
  }
  let amb = null;
  if (!r && !safe) {
    if (has(AMB_LGBT)) amb = 'lgbt_symbol';
    else if (has(GARMENT) && has(AMB_MOD)) amb = 'revealing_modifier';
    else if (has(AMB_OTHER)) amb = 'underwear_generic';
  }
  return { r, amb };
}

export function isBlocked(title) { return classify(title).r !== 0; }
export function ruleOf(title) { return classify(title).r; }

/* ---------- ترتيب الأفضل ---------- */

function saveOf(r) {
  const s = Number(r.old) - Number(r.price);
  return Number.isFinite(s) ? s : 0;
}

/* هل الجديد أحسن من الأضعف بفارق يستاهل الإحلال؟
   الفارق 5 نقاط خصم: أقل من كده بيبقى تبديل كل يوم على فرق بسيط،
   وكل تبديل بيكلف كتابة صف + مسح صف + فهرسة، والمستخدم مش شايف فرق.
   ولو الخصم متساوي، لازم يوفر 10% أكتر عشان يستاهل. */
export function beatsWeakest(cand, weakest) {
  const cd = Number(cand.disc) || 0, wd = Number(weakest.disc) || 0;
  if (cd >= wd + MARGIN_DISC) return true;
  if (cd === wd) {
    const cs = (Number(cand.old) || 0) - (Number(cand.price) || 0);
    const ws = Number(weakest.save) || 0;
    if (cs >= ws * (1 + MARGIN_SAVE)) return true;
  }
  return false;
}

export function scoreCmp(a, b) {
  const da = Number(a.disc) || 0, db = Number(b.disc) || 0;
  if (db !== da) return db - da;
  const sa = saveOf(a), sb = saveOf(b);
  if (sb !== sa) return sb - sa;
  return String(a.id) < String(b.id) ? 1 : -1;
}

/**
 * بيبني قائمة الإبقاء من صفوف الخلاصة:
 * كل نوع بياخد أفضل FLOOR_PER_TYPE على الأقل، والباقي من التارجت بيتوزع
 * على الأنواع بنسبة حجمها. مفيش مسح هنا — النتيجة قائمة معرفات بس.
 */
export function buildKeep(rows, opts = {}) {
  const target = opts.target || TARGET_KEEP;
  const floorN = opts.floor || FLOOR_PER_TYPE;
  const groupFloors = opts.groupFloors || GROUP_FLOORS;
  const floorOf = (type, cat) => {
    if (type === 'حذاء') return groupFloors.shoes || floorN;
    if (CLOTH_TYPES.includes(type)) return groupFloors.clothing || floorN;
    if (cat === 'electronics') return groupFloors.electronics || floorN;
    if (cat === 'home') return groupFloors.home || floorN;
    return floorN;
  };
  const byType = new Map();
  let blocked = 0;
  const seen = new Set();
  for (const r of rows) {
    if (!r || !r.id || seen.has(r.id)) continue;
    seen.add(r.id);
    if (isBlocked(r.title)) { blocked++; continue; }
    const k = r.type || 'أخرى';
    if (!byType.has(k)) byType.set(k, { rows: [], cat: r.cat || '' });
    byType.get(k).rows.push(r);
  }
  const types = [...byType.keys()];
  for (const k of types) byType.get(k).rows.sort(scoreCmp);

  const base = new Map();
  let floorTotal = 0;
  for (const k of types) {
    const n = Math.min(byType.get(k).rows.length, floorOf(k, byType.get(k).cat));
    base.set(k, n);
    floorTotal += n;
  }
  const pool = types.reduce((s, k) => s + byType.get(k).rows.length, 0);
  const extraPool = pool - floorTotal;
  const budget = Math.max(0, target - floorTotal);
  const quota = new Map();
  for (const k of types) {
    const extra = extraPool > 0 ? (byType.get(k).rows.length - base.get(k)) * (budget / extraPool) : 0;
    quota.set(k, Math.min(byType.get(k).rows.length, Math.round(base.get(k) + extra)));
  }
  // تصحيح فرق التقريب على أكبر الأنواع
  let total = types.reduce((s, k) => s + quota.get(k), 0);
  const sorted = [...types].sort((a, b) => byType.get(b).rows.length - byType.get(a).rows.length);
  let i = 0;
  while (total > target && i < sorted.length) {
    const k = sorted[i % sorted.length];
    const min = Math.min(base.get(k), byType.get(k).rows.length);
    if (quota.get(k) > min) { quota.set(k, quota.get(k) - 1); total--; }
    i++;
  }
  i = 0;
  while (total < target && i < sorted.length) {
    const k = sorted[i % sorted.length];
    if (quota.get(k) < byType.get(k).rows.length) { quota.set(k, quota.get(k) + 1); total++; }
    i++;
  }

  const ids = [];
  const perType = {};
  for (const k of types) {
    const keep = byType.get(k).rows.slice(0, quota.get(k));
    perType[k] = { have: byType.get(k).rows.length, keep: keep.length, floor: base.get(k) };
    for (const r of keep) ids.push(String(r.id));
  }
  return { ids, perType, total: ids.length, blocked, feed: seen.size };
}

/* ---------- تخزين القائمة في meta ---------- */

export const KEEP_KEY = 'keep';

export async function loadKeep(query) {
  const rs = await query("SELECT k, v FROM meta WHERE k IN ('keep_meta','prune_on') OR k LIKE 'keep_%'");
  const rows = (rs[0] && rs[0].results) || [];
  const chunks = [];
  let meta = null;
  let pruneFlag = null;
  for (const r of rows) {
    if (r.k === 'keep_meta') { try { meta = JSON.parse(r.v); } catch (e) { meta = null; } }
    else if (r.k === 'prune_on') pruneFlag = String(r.v);
    else if (/^keep_\d+$/.test(r.k)) chunks.push({ i: Number(r.k.slice(5)), v: r.v });
  }
  // مفتاح التقليم صف مستقل في meta، وبيتحفظ لوحده عشان بناء القائمة ميمسحهوش
  if (meta) meta.prune_on = pruneFlag === null ? meta.prune_on : pruneFlag;
  if (!meta) return { ids: new Set(), meta: null, chunks: 0 };
  chunks.sort((a, b) => a.i - b.i);
  const ids = new Set();
  for (const ch of chunks) {
    try { for (const id of JSON.parse(ch.v)) ids.add(String(id)); } catch (e) { /* صف تالف */ }
  }
  if (ids.size < MIN_KEEP) return { ids: new Set(), meta, chunks: chunks.length, corrupt: true };
  return { ids, meta, chunks: chunks.length };
}

export async function saveKeep(query, ids, meta) {
  const list = [...ids];
  const stmts = [];
  let i = 0, n = 0;
  for (; i < list.length; i += KEEP_CHUNK, n++) {
    const v = JSON.stringify(list.slice(i, i + KEEP_CHUNK));
    stmts.push("INSERT INTO meta(k,v) VALUES('keep_" + n + "','" + v.replace(/'/g, "''") + "') ON CONFLICT(k) DO UPDATE SET v=excluded.v");
  }
  // صفوف زيادة من نسخة أقدم
  stmts.push("DELETE FROM meta WHERE k LIKE 'keep_%' AND k <> 'keep_meta' AND CAST(substr(k,6) AS INTEGER) >= " + n);
  const m = Object.assign({}, meta, { chunks: n, saved_at: new Date().toISOString(), total: list.length });
  stmts.push("INSERT INTO meta(k,v) VALUES('keep_meta','" + JSON.stringify(m).replace(/'/g, "''") + "') ON CONFLICT(k) DO UPDATE SET v=excluded.v");
  return stmts;
}
