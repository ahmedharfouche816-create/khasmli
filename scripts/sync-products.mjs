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

import { writeFileSync, mkdirSync, readFileSync, readdirSync, unlinkSync } from 'node:fs';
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

const CAP_PER_FAMILY = Number(process.env.CAP || 4300);   // أقصى عدد من نفس النوع جوه القسم الواحد
const MAX_ITEMS = Number(process.env.MAXITEMS || 110000);   // سقف أمان لإجمالي المنتجات المحفوظة
const MIN_SAVING = 0.50;           // نتجاهل الفروق الأقل من 50 سنت
const MAX_MS_PER_FEED = Number(process.env.MAX_MS_PER_FEED || 15 * 60 * 1000);  // سقف زمني لكل خلاصة
const MAX_ROWS_PER_FEED = Number(process.env.MAX_ROWS || 300000);        // سقف صفوف لكل خلاصة
const MAX_MS_TOTAL = Number(process.env.MAX_MS_TOTAL || 45 * 60 * 1000);     // سقف زمني للعملية كلها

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

/* ---------- أنواع المنتجات: عشان القسم ما يتملاش من نوع واحد ---------- */
const TYPE_RULES = [
  /* إلكترونيات */
  ['كارت ذاكرة', /\b(memory card|sd card|tf card|micro ?sd|sdhc|sdxc|mini ?sd|flash card|storage card|usb flash drive|flash drive|jump drive)\b/i],
  ['سماعات', /\b(earbuds?|earphones?|headphones?|headset)\b/i],
  ['سبيكر', /\b(speaker|soundbar)\b/i],
  ['شاحن', /\b(charger|charging|adapter)\b/i],
  ['باور بانك', /\b(power ?bank)\b/i],
  ['كابل', /\b(cable|cord|ribbon wire)\b/i],
  ['كفر موبايل', /\b(phone case|back cover|bumper)\b/i],
  ['شاشة حماية', /\b(screen protector|tempered glass)\b/i],
  ['كاميرا', /\b(camera|webcam|dash ?cam)\b/i],
  ['درون', /\bdrone\b/i],
  ['شاشة', /\b(monitor|display screen)\b/i],
  ['كيبورد', /\bkeyboard\b/i],
  ['ماوس', /\bmouse\b/i],
  ['راوتر', /\brouter\b/i],
  ['لابتوب', /\b(laptop|notebook)\b/i],
  ['تابلت', /\btablet\b/i],
  ['مايك', /\b(microphone|mic)\b/i],
  ['كونسول', /\b(playstation|game ?pad|console)\b/i],
  ['تلفزيون', /\b(television|\btv\b)\b/i],
  ['بروجيكتور', /\bprojector\b/i],
  /* أزياء */
  ['فستان', /\bdress(es)?\b/i],
  ['تيشيرت', /\b(t-?shirt|tees?)\b/i],
  ['قميص/بلوزة', /\b(blouse|shirt|polo)\b/i],
  ['توب', /\b(tops?|pullover|camisole|tunic)\b/i],
  ['فيست/تانك', /\b(vest|tank top|singlet|corset)\b/i],
  ['جاكيت/هودي', /\b(jacket|coat|hoodie|sweatshirt|sweater)\b/i],
  ['بنطلون', /\b(pants|trousers|jeans|shorts|leggings)\b/i],
  ['حذاء', /\b(shoes?|sneakers?|boots?|sandals?|slippers?)\b/i],
  ['شنطة', /\b(bag|handbag|backpack|tote|duffle|duffel|wallet|purse)\b/i],
  ['قبعة/طرحة', /\b(cap|hat|scarf|hijab|shawl)\b/i],
  ['جوارب/تحتية', /\b(socks?|underwear|bra|lingerie)\b/i],
  /* منزل */
  ['كوب/مج', /\b(mug|cup|tumbler|pitcher|thermos)\b/i],
  ['طبق/سلطانية', /\b(plate|dish|bowl|platter)\b/i],
  ['طاسة/حلة', /\b(pan|skillet|saucepan|pot|cookware|wok)\b/i],
  ['سكين/مائدة', /\b(knife|knives|fork|spoon|cutlery|flatware|silverware)\b/i],
  ['أداة مطبخ', /\b(grinder|mill|strainer|colander|juicer|blender|scale|thermometer|peeler|whisk|spatula)\b/i],
  ['مفارش/سفرة', /\b(placemat|coaster|doily|table mat|tablecloth)\b/i],
  ['تنظيف/منقي', /\b(purifier|cleaner|drain mat|sponge)\b/i],
  ['ستارة', /\bcurtain/i],
  ['سجادة', /\b(rug|carpet)\b/i],
  ['مفروشات', /\b(pillow|cushion|mattress|bedding|quilt|blanket|sheet)\b/i],
  ['كنبة/كرسي', /\b(sofa|couch|chair|stool)\b/i],
  ['طاولة', /\b(table|desk)\b/i],
  ['إضاءة', /\b(lamp|light|chandelier|bulb)\b/i],
  ['ديكور', /\b(decor|vase|ornament|figurine|mirror|clock)\b/i],
  ['تنظيم/تخزين', /\b(storage|organizer|hanger|shelf|cabinet|box)\b/i],
  ['حديقة', /\b(garden|planter|flower pot|hose|watering)\b/i],
  /* رياضة */
  ['أثقال', /\b(dumbbell|barbell|kettlebell|weight)\b/i],
  ['يوجا', /\byoga\b/i],
  ['أشرطة مقاومة', /\b(resistance band|exercise band)\b/i],
  ['مشاية', /\btreadmill\b/i],
  ['دراجة', /\b(bicycle|bike|cycling)\b/i],
  ['صيد', /\bfishing\b/i],
  ['تخييم', /\b(tent|camping|sleeping bag|hiking)\b/i],
  ['كرة', /\b(basketball|football|soccer|volleyball)\b/i],
  ['حبل نطة', /\bjump rope\b/i],
  ['لبس رياضي', /\b(fitness|gym|workout|running|training|sport)\b/i],
  ['سباحة', /\bswim/i],
  /* جمال */
  ['مكواة شعر', /\b(straightener|flat iron|curling|curler)\b/i],
  ['استشوار', /\b(hair dryer|blow dryer)\b/i],
  ['فرش مكياج', /\b(makeup brush|brush set|cosmetic brush|foundation brush)\b/i],
  ['باليت مكياج', /\b(palette|eyeshadow)\b/i],
  ['مكياج', /\b(makeup|cosmetic|lipstick|mascara|eyeliner|blush|concealer|foundation)\b/i],
  ['عناية بشرة', /\b(skincare|skin care|serum|cream|moisturizer|cleanser|face mask|lotion)\b/i],
  ['عناية بالشعر', /\b(shampoo|conditioner|hair mask|hair oil|hair care)\b/i],
  ['عطر', /\b(perfume|fragrance|eau de parfum|cologne)\b/i],
  ['حلاقة', /\b(shav|razor|beard|trimmer|epilator)\b/i],
  ['عناية أسنان', /\b(toothbrush|toothpaste|dental)\b/i],
  ['أظافر', /\bnail\b/i]
];

function typeOf(title) {
  const t = String(title || '');
  for (const row of TYPE_RULES) if (row[1].test(t)) return row[0];
  return 'أخرى';
}

/* ---------- كتابة ملفات الموقع ---------- */
const CHUNK_SIZE = 80;
const TOP_COUNT = 48;

function slim(it) {
  return { t: it.t, p: it.p, o: it.o, i: it.i, u: it.u, y: it.y };
}

function writeSiteData({ categories, typeNames, updated, outDir = 'data', currency = 'EGP' }) {
  mkdirSync(outDir, { recursive: true });
  const written = new Set();

  const cats = categories.map(c => {
    const items = c.items.slice().sort((a, b) => discountPercent(b) - discountPercent(a));
    return { slug: c.slug, name: c.name, items };
  });

  const all = [];
  cats.forEach(c => c.items.forEach(it => { it._c = c.slug; all.push(it); }));
  all.sort((a, b) => discountPercent(b) - discountPercent(a));

  const typeCount = new Array(typeNames.length).fill(0);
  all.forEach(it => { if (it.y != null && typeCount[it.y] != null) typeCount[it.y]++; });
  const types = typeNames
    .map((name, y) => ({ y, name, count: typeCount[y] }))
    .filter(t => t.count > 0)
    .sort((a, b) => b.count - a.count);

  const top = {
    updated,
    items: all.slice(0, TOP_COUNT).map(it => ({ t: it.t, p: it.p, o: it.o, i: it.i, u: it.u, y: it.y, c: it._c }))
  };
  writeFileSync(`${outDir}/top.json`, JSON.stringify(top));
  written.add('top.json');

  const indexCats = cats.map(c => {
    const chunks = Math.max(1, Math.ceil(c.items.length / CHUNK_SIZE));
    for (let i = 0; i < chunks; i++) {
      const slice = c.items.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE).map(slim);
      const name = `feed-${c.slug}-${i + 1}.json`;
      writeFileSync(`${outDir}/${name}`, JSON.stringify({ slug: c.slug, name: c.name, page: i + 1, items: slice }));
      written.add(name);
    }
    const idxName = `idx-${c.slug}.json`;
    writeFileSync(`${outDir}/${idxName}`, JSON.stringify({
      slug: c.slug,
      name: c.name,
      items: c.items.map(it => [it.t, it.p, it.o, it.y])
    }));
    written.add(idxName);
    return {
      slug: c.slug,
      name: c.name,
      count: c.items.length,
      chunks,
      chunkSize: CHUNK_SIZE,
      file: `data/feed-${c.slug}-1.json`,
      idx: `data/${idxName}`
    };
  });

  const prices = all.map(it => Number(it.p)).filter(Number.isFinite);
  const disc = all.map(discountPercent);
  const index = {
    updated,
    currency,
    total: all.length,
    types,
    priceMax: prices.length ? Math.ceil(Math.max.apply(null, prices)) : 0,
    discMax: disc.length ? Math.floor(Math.max.apply(null, disc)) : 0,
    topCount: Math.min(TOP_COUNT, all.length),
    categories: indexCats
  };
  writeFileSync(`${outDir}/index.json`, JSON.stringify(index));
  written.add('index.json');

  // نمسح أي ملفات قديمة مش من ضمن اللي اتكتبت
  let removed = 0;
  try {
    for (const f of readdirSync(outDir)) {
      if (!/\.json$/.test(f)) continue;
      if (written.has(f)) continue;
      if (!/^(cat-|feed-|search-|idx-|top|index)/.test(f)) continue;
      try { unlinkSync(`${outDir}/${f}`); removed++; } catch (e) {}
    }
  } catch (e) {}

  return { total: all.length, types: types.length, files: written.size, removed, index };
}

/* ---------- عيّنة موزعة على الملف كله ---------- */
const buckets = new Map(); // slug -> {seen, types: Map<type, item[]>}
for (const c of CATEGORIES) buckets.set(c.slug, { seen: 0, types: new Map() });

function totalKept() {
  let n = 0;
  buckets.forEach(b => { b.types.forEach(list => { n += list.length; }); });
  return n;
}

/* بنوقف السحب بدري بس لو وصلنا سقف الأمان */
function enoughData() {
  return totalKept() >= MAX_ITEMS;
}

function discountPercent(x) {
  return x.o > x.p ? 100 * (x.o - x.p) / x.o : 0;
}

/* مفتاح التكرار: نفس الاسم + نفس السعر = نفس المنتج. سعر مختلف = منتج تاني بنسيبه */
const seenKeys = new Set();
const seenIds = new Set();
function titleKey(it) {
  const t = String(it.t || '').toLowerCase().replace(/[^a-z0-9\u0600-\u06FF]+/g, ' ').trim();
  return t + '|' + Number(it.p).toFixed(2);
}

function offer(slug, item) {
  const b = buckets.get(slug);
  if (!b) return;
  b.seen++;
  if (seenIds.has(item.id)) return;
  const key = titleKey(item);
  if (seenKeys.has(key)) return;
  const type = typeOf(item.t);
  let list = b.types.get(type);
  if (!list) { list = []; b.types.set(type, list); }
  if (list.some(x => x.id === item.id)) return;
  seenIds.add(item.id);
  seenKeys.add(key);
  list.push(item);
  list.sort((x, y) => discountPercent(y) - discountPercent(x));
  if (list.length > CAP_PER_FAMILY) list.length = CAP_PER_FAMILY;
}

/* سعر الصرف اللي Admitad بيحوّل بيه: بنجيب نفس الخلاصة بالدولار وبالجنيه وبنقارن
   أسعار نفس المنتجات. مفيش جدول أسعار محلي بنحافظ عليه — الرقم بيتقاس كل لفة. */
let RATE_INFO = null;
function fetchHead(url, maxBytes) {
  return new Promise((resolve) => {
    const lib = url.startsWith('https:') ? https : http;
    const chunks = [];
    let size = 0;
    let done = false;
    const finish = () => { if (done) return; done = true; resolve(Buffer.concat(chunks).toString('utf8')); };
    try {
      const req = lib.get(url, { headers: { 'User-Agent': 'khasmli-bot/1.0', 'Accept-Encoding': 'identity' }, timeout: 60000 }, res => {
        if (res.statusCode !== 200) { res.resume(); return finish(); }
        res.on('data', c => {
          chunks.push(c); size += c.length;
          if (size >= maxBytes) { try { req.destroy(); } catch (e) {} finish(); }
        });
        res.on('end', finish);
        res.on('error', finish);
      });
      req.on('error', finish);
      req.on('timeout', () => { try { req.destroy(); } catch (e) {} finish(); });
    } catch (e) { finish(); }
  });
}
function priceMapOf(text) {
  const map = new Map();
  const parser = makeParser(cols => {
    if (!cols || cols.length < 9) return;
    const id = String(cols[0] || '').trim();
    const p = Number(String(cols[8] || '').trim());
    if (/^\d{6,}$/.test(id) && Number.isFinite(p) && p > 0 && !map.has(id)) map.set(id, p);
  });
  parser.push(Buffer.from(text, 'utf8'));
  parser.end();
  return map;
}
async function measureRate(feedUrl) {
  try {
    const usdUrl = feedUrl.replace(/currency=[A-Za-z]+/, 'currency=USD');
    const egpUrl = feedUrl.replace(/currency=[A-Za-z]+/, 'currency=EGP');
    if (usdUrl === egpUrl) return null;
    const both = await Promise.all([fetchHead(usdUrl, 400000), fetchHead(egpUrl, 400000)]);
    const um = priceMapOf(both[0]), em = priceMapOf(both[1]);
    const ratios = [];
    um.forEach((up, id) => {
      const ep = em.get(id);
      if (ep && up > 0) ratios.push(ep / up);
    });
    if (ratios.length < 20) return null;
    ratios.sort((a, b) => a - b);
    const med = ratios[Math.floor(ratios.length / 2)];
    return { rate: Math.round(med * 100) / 100, at: new Date().toISOString(), samples: ratios.length };
  } catch (e) { return null; }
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
  let feeds = raw.split(/[,\n]/).map(s => s.trim()).filter(Boolean)
    .map(line => { const parts = line.split('|'); return parts.length > 1 ? parts[parts.length - 1].trim() : parts[0].trim(); })
    .filter(u => /^https?:\/\//.test(u));
  /* توسيع الخلاصات: نفس القالب لكل معرف في feed-ids.txt، زي سكربت القياس */
  let feedIds = [];
  try { feedIds = readFileSync(new URL('./feed-ids.txt', import.meta.url), 'utf8').split(/[\s,]+/).map(x => x.trim()).filter(x => /^\d+$/.test(x)); } catch (e) { feedIds = []; }
  if (feedIds.length && feeds.length) {
    const tpl = feeds[0];
    feeds = feedIds.map(id => tpl.replace(/feed_id=\d+/, 'feed_id=' + id));
    console.log('  خلاصات: ' + feeds.length + ' (من ملف feed-ids.txt)');
  }

  if (!feeds.length) {
    console.error('ADMITAD_FEED_URLS فاضي — مفيش خلاصات');
    writeEmpty();
    process.exit(0);
  }

  let total = 0;
  const startedAt = Date.now();
  const diag = [];
  for (const url of feeds) {
    if (enoughData()) { diag.push({ feed: url.split('feed_id=')[1] || url, rows: 0, err: 'skipped: enough data' }); continue; }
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
      else if (rows % 5000 === 0 && enoughData()) stop = true;
    });
    console.log(`خلاصة: ${url.slice(0, 60)}…`);
    try {
      const err = await get(url, chunk => parser.push(chunk), MAX_MS_PER_FEED, () => stop || enoughData() || (Date.now() - startedAt > MAX_MS_TOTAL));
      parser.end();
      if (err) console.log(`  اتقطعت: ${err.message} — بنكمل باللي اتقرا`);
      console.log(`  صفوف: ${rows}`);
      diag.push({ feed: url.split('feed_id=')[1] || url, rows, err: err ? String(err.message) : null, early: stop || enoughData() });
    } catch (e) {
      console.log(`  فشلت: ${e.message}`);
      diag.push({ feed: url.split('feed_id=')[1] || url, rows, err: String(e.message) });
    }
    total += rows;
  }

  if (feeds.length) {
    RATE_INFO = await measureRate(feeds[0]);
    console.log('  سعر الصرف: ' + (RATE_INFO ? RATE_INFO.rate + ' ج.م للدولار (' + RATE_INFO.samples + ' عينة)' : 'ما اتقاسش — هنستخدم آخر رقم محفوظ'));
  }
  await writeOutput(diag);

  /* بوابة التقرير: اللفة تبقى خضرا بس لو تقريرها النهارده اتكتب فعلًا.
     اللي خلّانا نضيفها: لفة 26 ديسمبر كتبت 200 ألف صف في D1 وطلعت خضرا
     وdata/index.json فضل بتاع اليوم اللي قبله، فمحدش شاف اللي حصل. */
  try {
    const chk = JSON.parse(readFileSync('data/index.json', 'utf8'));
    const today = new Date().toISOString().slice(0, 10);
    const stamp = String(chk.updated || '').slice(0, 10);
    if (stamp !== today) {
      console.error('تقرير اللفة مش مكتوب: data/index.json بتاريخ ' + stamp + ' والنهارده ' + today);
      process.exit(3);
    }
    const d = chk.d1 || {};
    console.log('  التقرير: mode=' + (d.mode || '?') + ' written=' + (d.written === undefined ? '?' : d.written) + ' pruned=' + (d.pruned === undefined ? '?' : d.pruned) + ' est=' + (d.est_rows_written === undefined ? '?' : d.est_rows_written) + ' failed=' + (d.failed || 'null'));
    if (d.error || d.skipped) { console.error('D1 ما اشتغلتش: ' + (d.error || d.skipped)); process.exit(4); }
    if (d.failed) { console.error('D1 وقفت في النص: ' + d.failed); process.exit(5); }
  } catch (e) {
    console.error('فحص التقرير فشل: ' + ((e && e.message) || e));
    process.exit(6);
  }
  console.log(`خلصنا. صفوف: ${total}`);
}

function writeEmpty() {
  const updated = new Date().toISOString();
  writeSiteData({ categories: CATEGORIES.map(c => ({ slug: c.slug, name: c.name, items: [] })), typeNames: [], updated });
}

function checkImage(url) {
  return new Promise((resolve) => {
    const lib = url.startsWith('https:') ? https : http;
    let done = false;
    const finish = (v) => { if (!done) { done = true; resolve(v); } };
    const fail = { ok: false, w: 0, h: 0, bytes: 0, type: '?' };
    try {
      const req = lib.get(url, { headers: { 'User-Agent': 'Mozilla/5.0 khasmli-bot' }, timeout: 12000 }, res => {
        if (res.statusCode !== 200 || !/^image\//i.test(res.headers['content-type'] || '')) {
          res.destroy();
          return finish(fail);
        }
        const chunks = [];
        let bytes = 0;
        res.on('data', (c) => {
          chunks.push(c);
          bytes += c.length;
          if (bytes >= 200000) res.destroy();
        });
        const done2 = () => {
          const buf = Buffer.concat(chunks);
          const info = imageInfo(buf);
          finish({ ok: bytes >= 4000, w: info.w, h: info.h, bytes, trunc: bytes >= 200000, type: info.type });
        };
        res.on('close', done2);
        res.on('end', done2);
        res.on('error', () => finish(fail));
      });
      req.on('error', () => finish(fail));
      req.on('timeout', () => { req.destroy(); finish(fail); });
      setTimeout(() => { try { req.destroy(); } catch (e) {} finish(fail); }, 14000);
    } catch (e) { finish(fail); }
  });
}

/* أبعاد الصورة من الهيدر (PNG / JPEG / WEBP) */
function imageInfo(buf) {
  try {
    if (buf.length > 24 && buf[0] === 0x89 && buf[1] === 0x50) {
      return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20), type: 'png' };
    }
    if (buf.length > 30 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
      const chunk = buf.toString('ascii', 12, 16);
      if (chunk === 'VP8X' && buf.length > 30) {
        const w = 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16));
        const h = 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16));
        return { w, h, type: 'webp' };
      }
      if (chunk === 'VP8 ' && buf.length > 30) {
        return { w: buf.readUInt16LE(26) & 0x3fff, h: buf.readUInt16LE(28) & 0x3fff, type: 'webp' };
      }
      if (chunk === 'VP8L' && buf.length > 25) {
        const b = buf.readUInt32LE(21);
        return { w: 1 + (b & 0x3fff), h: 1 + ((b >> 14) & 0x3fff), type: 'webp' };
      }
      return { w: 0, h: 0, type: 'webp' };
    }
    if (buf.length > 4 && buf[0] === 0xff && buf[1] === 0xd8) {
      let i = 2;
      while (i + 9 < buf.length) {
        if (buf[i] !== 0xff) { i++; continue; }
        const m = buf[i + 1];
        if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
          return { w: buf.readUInt16BE(i + 7), h: buf.readUInt16BE(i + 5), type: 'jpeg' };
        }
        const len = buf.readUInt16BE(i + 2);
        if (!len) break;
        i += 2 + len;
      }
      return { w: 0, h: 0, type: 'jpeg' };
    }
  } catch (e) {}
  return { w: 0, h: 0, type: '?' };
}

/* الصورة لازم تكون أبعادها معقولة، مش مربعة صغيرة ولا شريط طويل، ومش فاضية */
function imageOk(info) {
  if (!info || !info.ok) return false;
  const w = info.w, h = info.h;
  /* لو مقدرناش نقرأ الأبعاد، بنسيبها بدل ما نرفض صورة سليمة */
  if (!w || !h) return true;
  if (w < 200 || h < 200) return false;
  const ratio = w / h;
  if (ratio > 3 || ratio < 1 / 3) return false;
  if (!info.trunc && info.bytes / (w * h) < 0.008) return false;
  return true;
}

let IMG_CACHE = new Map();
try {
  const raw = JSON.parse(readFileSync('data/imgcache.json', 'utf8'));
  IMG_CACHE = new Map(Object.entries(raw));
  console.log('  كاش الصور: ' + IMG_CACHE.size + ' صورة');
} catch (e) {}

async function keepGoodImages(items) {
  const out = [];
  const CONC = 24;
  let dropped = 0, cached = 0, fresh = 0;
  for (let i = 0; i < items.length; i += CONC) {
    const slice = items.slice(i, i + CONC);
    const verdicts = await Promise.all(slice.map(async (x) => {
      const hit = IMG_CACHE.get(x.i);
      if (hit !== undefined) { cached++; return hit === 1; }
      const inf = await checkImage(x.i);
      const ok = imageOk(inf);
      IMG_CACHE.set(x.i, ok ? 1 : 0);
      fresh++;
      return ok;
    }));
    slice.forEach((x, k) => { if (verdicts[k]) out.push(x); else dropped++; });
  }
  try { writeFileSync('data/imgcache.json', JSON.stringify(Object.fromEntries(IMG_CACHE))); } catch (e) {}
  if (dropped) console.log('  صور مرفوضة: ' + dropped);
  console.log('  فحص صور: ' + fresh + ' جديد، ' + cached + ' من الكاش');
  return out;
}

async function writeOutput(diag) {
  const updated = new Date().toISOString();
  const typeNames = [];
  const typeIndex = new Map();
  function yOf(name) {
    if (!typeIndex.has(name)) { typeIndex.set(name, typeNames.length); typeNames.push(name); }
    return typeIndex.get(name);
  }
  const categories = [];
  for (const c of CATEGORIES) {
    const b = buckets.get(c.slug);
    const itemsRaw = [];
    b.types.forEach((list, type) => {
      list.forEach(it => { it.y = yOf(type); itemsRaw.push(it); });
    });
    const items = await keepGoodImages(itemsRaw);
    items.sort((x, y) => discountPercent(y) - discountPercent(x));
    categories.push({ slug: c.slug, name: c.name, items });
    console.log(`  ${c.name}: ${items.length} (شاف ${b.seen}) — أنواع: ${b.types.size}`);
  }
  const res = writeSiteData({ categories, typeNames, updated });

  /* نسخة محفوظة جوه الموقع: 300 منتج بأعلى خصم، الصفحة بتعرضها لو الوركر مش متاح */
  var savedAll = [];
  categories.forEach(function (c) {
    (c.items || []).forEach(function (it) { savedAll.push({ t: it.t, p: it.p, o: it.o, i: it.i, u: it.u, y: it.y, c: c.slug }); });
  });
  savedAll.sort(function (a, b) { return discountPercent(b) - discountPercent(a); });
  writeFileSync('data/featured.json', JSON.stringify({ updated: updated, items: savedAll.slice(0, 300) }));
  console.log('  النسخة المحفوظة: ' + Math.min(300, savedAll.length) + ' منتج');
  /* مزامنة D1: الفرق بس، عشان نفضل جوه حصة الـ100 ألف صف في اليوم */
  let d1 = null;
  try {
    const mod = await import('./sync-d1.mjs');
    const rows = [];
    categories.forEach(function (c) {
      (c.items || []).forEach(function (it) {
        rows.push({ id: it.id, title: it.t, type: typeNames[it.y] || '', cat: c.slug,
          price: it.p, old: it.o, disc: Math.round(discountPercent(it)), img: it.i, url: it.u, upd: updated });
      });
    });
    d1 = await mod.syncD1(rows, { updated: updated });
    console.log('  D1: ' + JSON.stringify(d1));
  } catch (e) {
    d1 = { error: String(e && e.message || e).slice(0, 300) };
    console.log('  D1 فشل: ' + d1.error);
  }

  const index = JSON.parse(readFileSync('data/index.json', 'utf8'));
  /* سعر الصرف: من القياس، وإلا آخر رقم محفوظ من اللفة اللي قبلها */
  if (RATE_INFO && RATE_INFO.rate > 1) {
    index.currency = 'EGP';
    index.rate = RATE_INFO.rate;
    index.rate_at = RATE_INFO.at;
    index.rate_source = 'admitad';
  }
  index.diag = diag || [];
  if (d1) index.d1 = d1;
  writeFileSync('data/index.json', JSON.stringify(index));
  console.log(`  إجمالي: ${res.total} منتج، ${res.types} نوع، ${res.files} ملف (اتمسح ${res.removed})`);
}

main().catch(e => { console.error(e); process.exit(1); });
