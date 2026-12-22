/**
 * بناء قاموس عربي للكتالوج بالترجمة الآلية (Workers AI)
 *
 * بيقرا عناوين المنتجات من data/idx-*.json، بيطلع أكتر الكلمات الإنجليزية تكرارًا،
 * بيترجمها لـعربي على دفعات، وبيحفظ data/ar-lexicon.json مفتاحه الكلمة الإنجليزية.
 * السكربت بيتشغل مرة واحدة (أو لما الكتالوج يتغير)، والناتج بيتكمّت في الريبو.
 *
 * التشغيل:
 *   CF_API_TOKEN=... CF_ACCOUNT_ID=... node scripts/translate-lexicon.mjs --top 5000
 *   خيارات: --top N (افتراضي 5000) --batch 40 --resume --dry --sample 40
 *
 * ملاحظة: التوكن لازم يكون فيه صلاحية Workers AI (Workers AI: Read).
 * لو Workers AI مش متاح، نفس السكربت بيشتغل مع DeepL لو حطيت DEEPL_KEY.
 */

import { readFileSync, writeFileSync, existsSync } from 'node:fs';

const ACC = process.env.CF_ACCOUNT_ID || '2bd5f92ced33c0bc0fd08a4c0501c702';
const TOKEN = process.env.CF_API_TOKEN || '';
const DEEPL = process.env.DEEPL_KEY || '';
const MODEL = process.env.AI_MODEL || '@cf/meta/m2m100-1.2b';

const argv = process.argv.slice(2);
const argOf = (name, def) => {
  const i = argv.indexOf('--' + name);
  return i === -1 ? def : (argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : true);
};
const TOP = Number(argOf('top', 5000));
const BATCH = Number(argOf('batch', 40));
const RESUME = argv.includes('--resume');
const DRY = argv.includes('--dry');
const SAMPLE = Number(argOf('sample', 0));
const OUT = 'data/ar-lexicon.json';

/* ---------- 1) الكلمات المرشحة ---------- */
function tokens() {
  const counts = new Map();
  for (const cat of ['apparel', 'home', 'sports', 'electronics', 'beauty']) {
    let d;
    try { d = JSON.parse(readFileSync(`data/idx-${cat}.json`, 'utf8')); } catch (e) { continue; }
    for (const it of d.items || []) {
      const t = String(it[0] || '').toLowerCase();
      for (const w of t.match(/[a-z][a-z0-9'-]*/g) || []) counts.set(w, (counts.get(w) || 0) + 1);
    }
  }
  return counts;
}

const STOP = new Set(('a an the and with for of to in on new hot sale free shipping high quality fashion women men man woman ' +
  'set 2 3 4 5 1 pcs pc piece pieces pack lot size plus 2024 2025 wholesale').split(' '));

function arabicOnly(s) {
  return /[\u0600-\u06FF]/.test(String(s || ''));
}

/* ---------- 2) الترجمة ---------- */
async function translateBatch(words) {
  const text = words.join('\n');
  if (DEEPL) {
    const body = new URLSearchParams({ text, source_lang: 'EN', target_lang: 'AR' });
    const res = await fetch('https://api-free.deepl.com/v2/translate', {
      method: 'POST',
      headers: { Authorization: `DeepL-Auth-Key ${DEEPL}`, 'Content-Type': 'application/x-www-form-urlencoded' },
      body
    });
    if (!res.ok) throw new Error('deepl ' + res.status + ': ' + (await res.text()).slice(0, 200));
    const j = await res.json();
    return String(j.translations[0].text || '').split('\n');
  }
  const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${ACC}/ai/run/${MODEL}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, source_lang: 'en', target_lang: 'ar' })
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok || !j.success) throw new Error('ai ' + res.status + ': ' + JSON.stringify(j.errors || j).slice(0, 200));
  const out = (j.result && (j.result.translations || j.result.response || j.result.text)) || '';
  return Array.isArray(out) ? out : String(out).split('\n');
}

async function main() {
  const counts = tokens();
  const ranked = Array.from(counts.entries())
    .filter(([w]) => !STOP.has(w) && !/^\d+$/.test(w) && w.length > 1)
    .sort((a, b) => b[1] - a[1]);
  const total = Array.from(counts.values()).reduce((a, b) => a + b, 0);
  console.log(`كلمات مميزة: ${ranked.length} — إجمالي التكرارات: ${total}`);

  let lex = {};
  if (RESUME && existsSync(OUT)) lex = JSON.parse(readFileSync(OUT, 'utf8'));
  const target = SAMPLE || TOP;
  const todo = ranked.slice(0, target).map(([w]) => w).filter((w) => !lex[w]);
  console.log(`مطلوب ترجمته: ${todo.length} (موجود ${Object.keys(lex).length})`);

  if (DRY) { console.log(todo.slice(0, 60).join(' ')); return; }

  let done = 0, failed = 0;
  for (let i = 0; i < todo.length; i += BATCH) {
    const slice = todo.slice(i, i + BATCH);
    try {
      const ar = await translateBatch(slice);
      slice.forEach((w, k) => {
        const v = String(ar[k] || '').trim();
        if (arabicOnly(v) && v.length < 60) lex[w] = v;
      });
      done += slice.length;
    } catch (e) {
      failed += slice.length;
      console.log('دفعة فشلت: ' + e.message);
      if (/401|403/.test(e.message)) { console.log('الصلاحية مرفوضة — التوكن مش فيه Workers AI'); break; }
    }
    if ((i / BATCH) % 10 === 0) {
      console.log(`  ${done}/${todo.length}`);
      writeFileSync(OUT, JSON.stringify(lex, null, 0));
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  writeFileSync(OUT, JSON.stringify(lex, null, 0));
  const covered = ranked.slice(0, target).reduce((a, [w, c]) => a + (lex[w] ? c : 0), 0);
  console.log(`اتحفظ: ${Object.keys(lex).length} — تغطية ${(covered / total * 100).toFixed(1)}% — فشل: ${failed}`);
  const unmapped = ranked.slice(0, target).filter(([w]) => !lex[w]).length;
  console.log(`كلمات في أول ${target} لسه من غير ترجمة: ${unmapped}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
