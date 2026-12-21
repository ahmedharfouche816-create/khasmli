/**
 * عروضك اليومية — سحب منتجات علي إكسبريس من خلاصات Admitad وكتابة ملفات data/
 *
 * الخلاصات في سر الريبو ADMITAD_FEED_URLS، سطر لكل خلاصة:
 *   https://export.admitad.com/...
 * أو سطر بالشكل: اسم|اللينك
 *
 * الخلاصة سيمي-كولون (;) والأعمدة:
 *   id;name;url;category;currencyId;param;picture;oldprice;price
 *
 * الملفات كبيرة (مئات الآلاف من الصفوف)، فبنقراها كـ stream وبناخد عينة
 * موزعة على الملف كله (reservoir sampling) لكل قسم، مش أول صفحة منه.
 * كل حاجة من الخلاصة نفسها: الاسم، السعر، السعر القديم، الصورة، ولينك التتبع.
 * مفيش سعر مخترع ولا خصم محسوب غير الفرق الحقيقي بين السعرين.
 */

import { writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import https from 'node:https';
import http from 'node:http';
import { StringDecoder } from 'node:string_decoder';

/* لو بيانات النهارده اتنشرت خلاص، منسحبش تاني (إلا لو FORCE=true) */
function alreadyFresh() {
  try {
    const j = JSON.parse(readFileSync('data/index.json', 'utf8'));
    const today = new Date().toISOString().slice(0, 10);
    return String(j.updated || '').slice(0, 10) === today;
  } catch (e) { return false; }
}
if (String(process.env.FORCE || '').toLowerCase() !== 'true' && alreadyFresh()) {
  console.log('بيانات النهارده موجودة خلاص (' + new Date().toISOString().slice(0, 10) + ') — تم تخطي السحب. لو عايز تسحب بالإجبار استخدم force=true.');
  process.exit(0);
}

const CAP_PER_CATEGORY = 40;      // عدد المنتجات المحفوظة لكل قسم
const MIN_SAVING = 0.50;           // نتجاهل الفروق الأقل من 50 سنت
const MAX_MS_PER_FEED = 10 * 60 * 1000;  // سقف زمني لكل خلاصة
const MAX_ROWS_PER_FEED = 120000;        // سقف صفوف لكل خلاصة
const MAX_MS_TOTAL = 20 * 60 * 1000;     // سقف زمني للعملية كلها

const CATEGORIES = [
  { slug: 'electronics', name: 'الإلكترونيات' },
  { slug: 'apparel',     name: 'الأزياء' },
  { slug: 'home',        name: 'المنزل والحديقة' },
  { slug: 'sports',      name: 'الرياضة' },
  { slug: 'beauty',      name: 'الجمال والعناية' }
];

/* ترتيب القواعد مهم: أول قسم يطابق كلمة من عنوان الفئة في الخلاصة بيكسب. */
const RULES = [
  ['beauty', /\b(beauty|makeup|cosmetic|skin ?care|skincare|hair|nail|perfume|fragrance|oral|personal care|shaving|razor|health)\b/i],
  ['watches', /\b(watch|watches|jewel|jewelry|jewellery|eyewear|sunglass|glasses|bracelet|necklace|ring|earring|accessor)/i],
  ['sports', /\b(sport|outdoor|fitness|bicycle|bike|camp|fishing|yoga|gym|hunting|cycling|swim)/i],
  ['apparel', /\b(tops? & tees|apparel|cloth|dress|shirt|blouse|pants|trouser|jean|shoe|sneaker|boot|bag|handbag|backpack|jacket|coat|hoodie|sweater|skirt|suit|underwear|lingerie|sock|scarf|hat|cap|swimwear|uniform)\b/i],
  ['home', /\b(home|decor|kitchen|dining|bar|garden|furniture|bedding|bath|lighting|light|lamp|storage|curtain|rug|carpet|pillow|cushion|mattress|bed|table|chair|sofa|tool|tools|hardware|pet|flower|plant|stroller)\b/i],
  ['electronics', /\b(phone|mobile|tablet|computer|laptop|consumer electronic|electronic|electrical|earphone|headphone|headset|earbud|speaker|camera|tv|television|monitor|charger|cable|adapter|case|cover|keyboard|mouse|router|smart|drone|game|console|audio|video|power bank|battery|component)\b/i]
];

function categoryOf(feedCategory) {
  const s = String(feedCategory || '');
  for (const [slug, re] of RULES) if (re.test(s)) return slug;
  return null; // مش بنحط حاجة في قسم غلط
}

/* لو فئة الخلاصة مش معروفة، بنصنّف من اسم المنتج نفسه */
const TITLE_RULES = [
  ['beauty', /\b(makeup|lipstick|mascara|eyeliner|foundation|serum|cream for face|face cream|skincare|shampoo|hair dryer|hair straightener|curling iron|nail polish|perfume|deodorant|toothbrush|razor|trimmer|epilator)\b/i],
  ['watches', /\b(watch|watches|smartwatch|bracelet|necklace|earrings?|ring for|jewelry|jewellery|sunglasses|eyeglasses|eyewear)\b/i],
  ['sports', /\b(dumbbell|yoga mat|resistance band|treadmill|bicycle|cycling|fishing rod|tent for camping|sleeping bag|basketball|football|soccer|jump rope|gym gloves|fitness)\b/i],
  ['apparel', /\b(dress|t-shirt|tee shirt|shirt|blouse|hoodie|sweatshirt|jacket|coat|pants|trousers|jeans|shorts|skirt|suit|underwear|bra|lingerie|socks?|sneakers?|shoes|boots|sandals|handbag|backpack|scarf|hijab)\b/i],
  ['home', /\b(curtain|rug|carpet|pillow|cushion|mattress|bed sheet|bedding|quilt|sofa|chair|table lamp|wall lamp|chandelier|vase|storage box|organizer|kitchen|knife set|cookware|flower pot|garden|hose|towel|bath mat)\b/i],
  ['electronics', /\b(earbuds|earphones?|headphones?|headset|bluetooth speaker|charger|power bank|usb cable|phone case|screen protector|smart ?watch band|laptop|keyboard|mouse pad|webcam|projector|camera|drone|router|ssd|hard drive|monitor)\b/i]
];

function categoryOfTitle(title) {
  const s = String(title || '');
  for (const [slug, re] of TITLE_RULES) if (re.test(s)) return slug;
  return null;
}


/* بوّابة على اسم المنتج نفسه: القسم لازم يبان في الاسم، مش بس في فئة الخلاصة */
const OFF_TOPIC = /\b(storage box|storage bag|organizer|organiser|holder|stand|rack|mount|bracket|clip|clamp|fender|trim|harness|connector|adapter|socket|relay|sensor|pcb|module|chip|heatsink|heat sink|dust filter|cooler|screw|bolt|nut|washer|bearing|spare part|spare parts|replacement|accessories for|for raspberry|for arduino|esc |doll|bjd|toy figure|action figure|dispenser|electrophoresis|lab equipment|laboratory|testing machine|industrial|tester|bottles?|container|packaging|empty |figurine|statue|ornament|model kit|drill|screwdriver|wrench|pliers|clamp|hose |brush kit|sander|welding|pestle|curtain tape|bracket|hook |valve|compatible with|accessories sh|for stihl|air conditioning|manillar|elevador|spare|nozzle|filter element|gasket|tube |pipe |motor |pump |injection|refillable|axle|spindle|socket|faucet|drilling|hanging plate|refrigerant|razor tour|pen |tour |jewelry making|beading|raw brass|punch stamp|sublimation|wholesale|promotional|dental|medical|stage light|dmx |grooming kit|tool parts|diy |pump|cnc|lathe|lubricat|emergency stop|limit switch|rocker switch|cooling fan|fan blade|fan motor|compressor|bearing|spudger|pry bar|opening tool|repair kit|repair tool|tweezers|suction cup|solder|multimeter|screw ?driver|disassembly|teardown|cosplay|headband|whistle|dog |pet |luggage|protective cover|crafting|for kids|kids |children|toddler |soldering|marking machine|engraving|honeycomb|optical fiber|dj |kitty|brass|copper|foil|ingot|alloy|sheet|strip |granule|pigment|resin |sawing|dremel|splint|machine tool|press plate|telescope |tool kit|tools |tool |stretcher|polishing|polisher|loupe|magnifier|expander|mallet|bending|solder|engrav|mould|mold |cast |pliers|caliper|tweezers|brush for |punch|rod |rod,|adjustment sh|lettering|mark punch|stamp |glasses case|sunglasses case|spectacle case|eyeglass case|case for glasses|pouch|keychain|key chain|kawaii|anime|jujutsu|dragon ball|dragonball|pokemon|eevee|mimikyu|simpsons|sailor moon|my little pony|naruto|one piece|sanrio|hello kitty|chiikawa|rilakkuma|kuromi|cinnamoroll|toy|jewelry set|jewellery set|girls|girl |kids|children|factory|manufacturing machine|mixing machine|pneumatic|syringes?|needles?|action figures?|doll clothes|manga|trafalgar law|one p.?pieces|zenless zone zero|honkai star rail|gundam|flex cable|ribbon cable|repair parts|repair toolbox|maintenance tools|mounting|mounts?|maintenance|repair|miffy|cartoon )\b/i;

const TITLE_GATE = {
  electronics: /\b(phone|laptop|tablet|earbuds?|earphones?|headphones?|headset|speaker|camera|monitor|keyboard|mouse|router|power bank|projector|drone|smart ?watch|console|gamepad|microphone|webcam|printer|scanner|smartphone|soundbar|television)\b/i,
  apparel: /\b(dress|shirt|t-shirt|tee|blouse|hoodie|sweater|jacket|coat|pants|trousers|jeans|shorts|skirt|suit|underwear|bra|socks?|shoes?|sneakers?|boots|sandals|slippers|bag|handbag|backpack|purse|wallet|scarf|hijab|cap|hat|gloves|leggings|swimwear|uniform)\b/i,
  home: /\b(curtain|rug|carpet|pillow|cushion|mattress|bedding|quilt|blanket|sofa|chair|table|desk|lamp|light|chandelier|vase|storage|organizer|kitchen|cookware|knife|pot|pan|cup|mug|plate|bowl|garden|towel|bath|mat|shelf|cabinet|mirror|clock|planter|flower pot)\b/i,
  watches: /\b(watch|watches|smartwatch|smart watch|bracelet|necklace|earrings?|jewelry|jewellery|ring|pendant|sunglasses|glasses|eyewear|brooch)\b/i,
  sports: /\b(dumbbell|yoga|resistance band|treadmill|bicycle|bike|fishing|tent|camping|basketball|football|soccer|jump rope|fitness|gym|swim|hiking|cycling|sport)\b/i,
  beauty: /\b(lipstick|mascara|eyeliner|eyeshadow|foundation makeup|blush|concealer|makeup brush|makeup palette|makeup set|cosmetic|skincare|skin care|face cream|eye cream|facial serum|face serum|lotion|cleanser|moisturizer|shampoo|conditioner|hair mask|hair oil|hair dryer|hair straightener|curling iron|nail polish|nail gel|nail art|perfume|eau de parfum|fragrance|toothbrush|toothpaste|razor|shaving|epilator|lip gloss|face mask|body lotion|hand cream|essential oil|aroma oil|beauty device|hair removal)\b/i
};

/* عدد الكلمات المطلوبة من بوّابة القسم: كلمة واحدة سهل تصادفها بالغلط */
const MIN_HITS = { apparel: 1, sports: 1, electronics: 2, home: 2, watches: 2, beauty: 2 };
const TERMS = {};
for (const slug of Object.keys(TITLE_GATE)) {
  TERMS[slug] = TITLE_GATE[slug].source
    .split('|')
    .map(function (x) { return x.replace(/[\\^$()*+?.\[\]{}]/g, '').trim(); })
    .filter(Boolean);
}

function gateOk(slug, title) {
  const t = String(title || '');
  const re = TITLE_GATE[slug];
  if (!re || !re.test(t)) return false;
  if (OFF_TOPIC.test(t)) return false;
  const need = MIN_HITS[slug] || 1;
  if (need > 1) {
    const low = t.toLowerCase();
    let hits = 0;
    for (const term of TERMS[slug]) {
      if (low.indexOf(term.toLowerCase()) !== -1) { hits++; if (hits >= need) break; }
    }
    if (hits < need) return false;
  }
  return true;
}

/* ---------- CSV parser (سيمي-كولون مع علامات تنصيص) ---------- */
function makeParser(onRow) {
  let inQuotes = false, field = '', row = [];
  const dec = new StringDecoder('utf8');
  return {
    push(chunk) {
      if (typeof chunk !== 'string') chunk = dec.write(chunk);
      for (let i = 0; i < chunk.length; i++) {
        const ch = chunk[i];
        if (inQuotes) {
          if (ch === '"') {
            if (chunk[i + 1] === '"') { field += '"'; i++; } else inQuotes = false;
          } else field += ch;
        } else if (ch === '"') {
          inQuotes = true;
        } else if (ch === ';') {
          row.push(field); field = '';
        } else if (ch === '\n') {
          row.push(field); field = '';
          onRow(row); row = [];
        } else if (ch !== '\r') {
          field += ch;
        }
      }
    },
    end() {
      const tail = dec.end();
      if (tail) this.push(tail);
      if (field || row.length) { row.push(field); onRow(row); row = []; field = ''; }
    }
  };
}

/* ---------- عيّنة موزعة على الملف كله ---------- */
const buckets = new Map(); // slug -> {seen, items[]}
for (const c of CATEGORIES) buckets.set(c.slug, { seen: 0, items: [] });

function allFilled() {
  for (const c of CATEGORIES) {
    const b = buckets.get(c.slug);
    if (!b || b.items.length < CAP_PER_CATEGORY) return false;
  }
  return true;
}

function discountPercent(x) {
  return x.o > x.p ? 100 * (x.o - x.p) / x.o : 0;
}

function offer(slug, item) {
  const b = buckets.get(slug);
  if (!b) return;
  b.seen++;
  const duplicate = b.items.findIndex(x => x.id === item.id);
  if (duplicate >= 0) {
    if (discountPercent(item) > discountPercent(b.items[duplicate])) b.items[duplicate] = item;
    return;
  }
  if (b.items.length < CAP_PER_CATEGORY) {
    b.items.push(item);
    return;
  }
  let worst = 0;
  for (let i = 1; i < b.items.length; i++) {
    if (discountPercent(b.items[i]) < discountPercent(b.items[worst])) worst = i;
  }
  if (discountPercent(item) > discountPercent(b.items[worst])) b.items[worst] = item;
}

function rowToItem(cols) {
  // id;name;url;category;currencyId;param;picture;oldprice;price
  const id = (cols[0] || '').trim();
  const name = (cols[1] || '').replace(/\s+/g, ' ').trim();
  const url = (cols[2] || '').trim();
  const feedCat = (cols[3] || '').trim();
  const picture = (cols[6] || '').trim();
  const oldRaw = (cols[7] || '').trim();
  const priceRaw = (cols[8] || '').trim();

  if (!id || !name || !url || !picture) return null;
  if (!/^https?:\/\//.test(url) || !/^https?:\/\//.test(picture)) return null;
  const price = Number(priceRaw);
  if (!Number.isFinite(price) || price < 2 || price > 200) return null;
  const old = Number(oldRaw);
  const oldOk = Number.isFinite(old) && old > price;
  const itemPrice = Number(price.toFixed(2));
  const itemOld = oldOk ? Number(old.toFixed(2)) : 0;
  if (!oldOk || old - price < MIN_SAVING || discountPercent({ p: itemPrice, o: itemOld }) > 90) return null;

  let slug = categoryOf(feedCat);
  if (slug && gateOk(slug, name)) {
    // تمام: الفئة والاسم متفقين
  } else {
    const byTitle = categoryOfTitle(name);
    slug = byTitle && gateOk(byTitle, name) ? byTitle : null;
  }
  if (!slug) return null;

  return {
    slug,
    item: {
      id,
      t: name.slice(0, 160),
      p: itemPrice,
      o: itemOld,
      i: picture.replace(/^http:\/\//, 'https://'),
      u: url
    }
  };
}

function get(url, onChunk, timeoutMs, shouldStop) {
  return new Promise((resolve, reject) => {
    const lib = url.startsWith('https:') ? https : http;
    const req = lib.get(url, {
      headers: { 'User-Agent': 'khasmli-bot/1.0', 'Accept-Encoding': 'identity' },
      timeout: 60000
    }, res => {
      if (res.statusCode !== 200) { reject(new Error(`HTTP ${res.statusCode}`)); res.resume(); return; }
      let done = false;
      const finish = (err) => { if (done) return; done = true; resolve(err || null); };
      const timer = setTimeout(() => { req.destroy(); finish(new Error('timeout')); }, timeoutMs);
      res.on('data', chunk => {
        try { onChunk(chunk); } catch (e) { /* keep streaming */ }
        if (shouldStop && shouldStop()) { try { req.destroy(); } catch (e) {} finish(null); }
      });
      res.on('end', () => { clearTimeout(timer); finish(null); });
      res.on('error', e => { clearTimeout(timer); finish(e); });
      res.on('aborted', () => { clearTimeout(timer); finish(new Error('aborted')); });
    });
    req.on('error', reject);
    req.on('timeout', () => { req.destroy(); reject(new Error('socket timeout')); });
  });
}

async function main() {
  // ملف الخلاصات في الريبو هو المصدر الأول؛ السر لو موجود ومفيهوش حاجة بنستخدمه
  let raw = '';
  try { raw = readFileSync(new URL('./feeds.txt', import.meta.url), 'utf8'); } catch (e) { raw = ''; }
  if (!raw.trim()) raw = process.env.ADMITAD_FEED_URLS || '';
  const feeds = raw.split('\n').map(s => s.trim()).filter(Boolean)
    .map(line => { const parts = line.split('|'); return parts.length > 1 ? parts[parts.length - 1].trim() : parts[0].trim(); })
    .filter(u => /^https?:\/\//.test(u));

  if (!feeds.length) {
    console.error('ADMITAD_FEED_URLS فاضي — مفيش خلاصات');
    writeEmpty();
    process.exit(0);
  }

  let total = 0;
  const startedAt = Date.now();
  const diag = [];
  for (const url of feeds) {
    if (allFilled()) { diag.push({ feed: url.split('feed_id=')[1] || url, rows: 0, err: 'skipped: all categories full' }); continue; }
    if (Date.now() - startedAt > MAX_MS_TOTAL) { diag.push({ feed: url.split('feed_id=')[1] || url, rows: 0, err: 'skipped: total time budget spent' }); continue; }
    let rows = 0;
    let stop = false;
    const parser = makeParser(cols => {
      if (stop) return;
      if (rows === 0) { rows++; return; } // سطر العناوين
      rows++;
      const r = rowToItem(cols);
      if (r) offer(r.slug, r.item);
      if (rows % 200000 === 0) console.log(`  ${rows} صف…`);
      if (rows >= MAX_ROWS_PER_FEED) stop = true;
      else if (rows % 5000 === 0 && allFilled()) stop = true;
    });
    console.log(`خلاصة: ${url.slice(0, 60)}…`);
    try {
      const err = await get(url, chunk => parser.push(chunk), MAX_MS_PER_FEED, () => stop || allFilled() || (Date.now() - startedAt > MAX_MS_TOTAL));
      parser.end();
      if (err) console.log(`  اتقطعت: ${err.message} — بنكمل باللي اتقرا`);
      console.log(`  صفوف: ${rows}`);
      diag.push({ feed: url.split('feed_id=')[1] || url, rows, err: err ? String(err.message) : null, early: stop || allFilled() });
    } catch (e) {
      console.log(`  فشلت: ${e.message}`);
      diag.push({ feed: url.split('feed_id=')[1] || url, rows, err: String(e.message) });
    }
    total += rows;
  }

  await writeOutput(diag);
  console.log(`خلصنا. صفوف: ${total}`);
}

function writeEmpty() {
  // لو مفيش خلاصات أصلاً
  mkdirSync('data', { recursive: true });
  const index = {
    updated: new Date().toISOString(),
    currency: 'USD',
    total: 0,
    categories: CATEGORIES.map(c => ({ slug: c.slug, name: c.name, count: 0, file: `data/cat-${c.slug}.json` }))
  };
  writeFileSync('data/index.json', JSON.stringify(index));
  for (const c of CATEGORIES) {
    writeFileSync(`data/cat-${c.slug}.json`, JSON.stringify({ slug: c.slug, name: c.name, updated: index.updated, items: [] }));
  }
}

function checkImage(url) {
  return new Promise((resolve) => {
    const lib = url.startsWith('https:') ? https : http;
    let done = false;
    const finish = (ok) => { if (!done) { done = true; resolve(ok); } };
    try {
      const req = lib.get(url, { headers: { 'User-Agent': 'Mozilla/5.0 khasmli-bot' }, timeout: 12000 }, res => {
        const typeOk = res.statusCode === 200 && /^image\//i.test(res.headers['content-type'] || '');
        if (!typeOk) { res.destroy(); return finish(false); }
        let bytes = 0;
        res.on('data', (c) => { bytes += c.length; if (bytes >= 4000) { res.destroy(); finish(true); } });
        res.on('end', () => finish(bytes >= 4000));
        res.on('error', () => finish(false));
      });
      req.on('error', () => finish(false));
      req.on('timeout', () => { req.destroy(); finish(false); });
      setTimeout(() => { try { req.destroy(); } catch (e) {} finish(false); }, 14000);
    } catch (e) { finish(false); }
  });
}

async function keepGoodImages(items) {
  const out = [];
  const CONC = 8;
  for (let i = 0; i < items.length; i += CONC) {
    const slice = items.slice(i, i + CONC);
    const oks = await Promise.all(slice.map(x => checkImage(x.i)));
    slice.forEach((x, k) => { if (oks[k]) out.push(x); });
  }
  return out;
}

async function writeOutput(diag) {
  mkdirSync('data', { recursive: true });
  const updated = new Date().toISOString();
  let total = 0;
  const cats = [];
  for (const c of CATEGORIES) {
    const b = buckets.get(c.slug);
    // الأكبر نسبةً من السعر القديم أولاً
    const seen = new Set();
    const itemsRaw = b.items
      .filter(x => { if (seen.has(x.id)) return false; seen.add(x.id); return true; })
      .sort((x, y) => discountPercent(y) - discountPercent(x));
    const items = await keepGoodImages(itemsRaw);
    total += items.length;
    cats.push({ slug: c.slug, name: c.name, count: items.length, file: `data/cat-${c.slug}.json` });
    writeFileSync(`data/cat-${c.slug}.json`, JSON.stringify({ slug: c.slug, name: c.name, updated, items }));
    console.log(`  ${c.name}: ${items.length} (شاف ${b.seen})`);
  }
  writeFileSync('data/index.json', JSON.stringify({ updated, currency: 'USD', total, categories: cats, diag: diag || [] }));
}

main().catch(e => { console.error(e); process.exit(1); });
