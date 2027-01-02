#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""نشر الكتالوج كله في /all وخرائط الموقع: من جدول المنتجات مباشرة، مش من قائمة البقاء."""
import io, sys

def read(p):
    with io.open(p, encoding='utf-8') as f:
        return f.read()

def write(p, s):
    with io.open(p, 'w', encoding='utf-8') as f:
        f.write(s)

p = 'scripts/build-sitemap.mjs'
s = read(p)
if "meta.keep_*" not in s:
    print('already applied — nothing to do')
    sys.exit(0)

old1 = """/* ---------- 1) قائمة البقاء ---------- */
const rows = await q("SELECT k, v FROM meta WHERE k LIKE 'keep_%' AND k <> 'keep_meta'");
rows.sort((a, b) => Number(String(a.k).slice(5)) - Number(String(b.k).slice(5)));
const ids = [];
const seen = new Set();
for (const r of rows) {
  let arr = [];
  try { arr = JSON.parse(r.v); } catch (e) { console.error('bad chunk', r.k); continue; }
  for (const id of arr) { const s = String(id); if (!seen.has(s)) { seen.add(s); ids.push(s); } }
}
const total = await q('SELECT count(*) AS n FROM products');
const catalogue = Number((total[0] || {}).n || 0);
console.log('keep chunks', rows.length, 'keep ids', ids.length, 'catalogue', catalogue);
if (!ids.length) { console.error('keep list empty — not overwriting anything'); process.exit(1); }
if (ids.length > catalogue) { console.error('keep list bigger than catalogue — stopping'); process.exit(1); }"""
new1 = """/* ---------- 1) الكتالوج كله ----------
   /all وخرائط الموقع بقوا من جدول المنتجات نفسه، مش من قائمة البقاء.
   قائمة البقاء كانت 30,000 id، منها 12,957 مش موجود في الجدول، فكانت بتخفي تلت الكتالوج.
   القراءة دي هي نفسها اللي بتتبني منها شرائح pdata تحت، فمفيش قراءة زيادة. */
const allRows = [];
let cursor = '';
while (true) {
  const batch = await q('SELECT id, title, type, cat, price, old, disc, img, url FROM products WHERE id > ? ORDER BY id LIMIT 5000', [cursor]);
  if (!batch.length) break;
  for (const r of batch) allRows.push(r);
  cursor = String(batch[batch.length - 1].id);
}
const ids = allRows.map((r) => String(r.id));
const catalogue = allRows.length;
console.log('catalogue rows read', catalogue);
if (!catalogue) { console.error('catalogue empty — not overwriting anything'); process.exit(1); }"""
if s.count(old1) != 1:
    raise SystemExit('FAIL block1 (%d)' % s.count(old1))
s = s.replace(old1, new1)

old2 = """const products = new Map();
for (let i = 0; i < ids.length; i += 90) {   // D1 بيسمح بعدد متغيّرات محدود في الاستعلام
  const batch = ids.slice(i, i + 90);
  const ph = batch.map(() => '?').join(',');
  const rs = await q('SELECT id, title, type, cat, price, old, disc, img, url FROM products WHERE id IN (' + ph + ')', batch);
  for (const r of rs) products.set(String(r.id), r);
  if (i % 2700 === 0) console.log('rows', i, 'of', ids.length);
}
const ordered = ids.filter((id) => products.has(id));"""
new2 = """const products = new Map();
for (const r of allRows) products.set(String(r.id), r);
const ordered = ids.filter((id) => products.has(id));"""
if s.count(old2) != 1:
    raise SystemExit('FAIL block2 (%d)' % s.count(old2))
s = s.replace(old2, new2)

old3 = """const allRows = [];
let cursor = '';
while (true) {
  const batch = await q('SELECT id, title, type, cat, price, old, disc, img, url FROM products WHERE id > ? ORDER BY id LIMIT 5000', [cursor]);
  if (!batch.length) break;
  for (const r of batch) allRows.push(r);
  cursor = String(batch[batch.length - 1].id);
  if (allRows.length % 25000 === 0) console.log('catalogue rows', allRows.length);
}
console.log('catalogue rows read', allRows.length);

rmSync('pdata'"""
new3 = """rmSync('pdata'"""
if s.count(old3) != 1:
    raise SystemExit('FAIL block3 (%d)' % s.count(old3))
s = s.replace(old3, new3)

s = s.replace("// مهمة يومية واحدة: خرائط الموقع + صفحات الفهرس، كلها من قائمة البقاء (meta.keep_*).",
              "// مهمة يومية واحدة: خرائط الموقع + صفحات الفهرس، كلها من جدول المنتجات (الكتالوج كله).")
s = s.replace("  generated_at: new Date().toISOString(), source: 'meta.keep_*',",
              "  generated_at: new Date().toISOString(), source: 'products',")
s = s.replace("  keep_ids: ids.length, catalogue, sitemap_chunks: parts.length,",
              "  ids: ids.length, catalogue, sitemap_chunks: parts.length,")
write(p, s)
print('patched ok')
