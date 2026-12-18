# خصملي — كوبونات علي إكسبريس

موقع عربي (RTL) على GitHub Pages، بيتحدث من نفسه عن طريق Cloudflare Worker بيسحب الكوبونات من Admitad ويكتبها في `coupons.json`.

## الحالة دلوقتي

| حاجة | الحالة |
| --- | --- |
| الموقع | شغال على GitHub Pages |
| الكوبونات الحقيقية | **صفر** لحد ما حساب Admitad يتعمل ويتعتمد |
| الـ Worker | الكود جاهز في `worker.js`، **مش منشور** |
| عدّ النقرات | جاهز في الـ Worker، شغال أول ما ينشر |
| لينكات الأفليت | بتتحول بتغيير قيمتين في `coupons.json` |

صفحة `preview.html` بتوري الشكل النهائي ببيانات أمثلة، ممنوعة من الفهرسة ومش متوصلة من الموقع.

---

# ✅ قائمة التشغيل: يوم ما حساب Admitad يوصلك

الخطوات بالترتيب. لو عملتها كلها، الموقع بيشتغل لوحده بعد كده.

## 0. قبل أي حاجة، اتأكد إنك جوه البرنامج

- الحساب على Admitad متعتمد.
- الـ ad space (الموقع) متضاف ومتعتمد.
- برنامج **AliExpress WW** متقدم له ومتقبل.

من غير التلاتة دول، الـ coupons API بيرجع فاضي ومفيش حاجة هتشتغل.

## 1. الأرقام الأربعة من Admitad

| القيمة | من فين في لوحة Admitad | اسمها في الكود |
| --- | --- | --- |
| client id | إعدادات الوصول للـ API (client credentials) | `ADMITAD_CLIENT_ID` |
| client secret | نفس المكان | `ADMITAD_CLIENT_SECRET` |
| ad space id | رقم الموقع بعد اعتماده (الـ `w_id` في deeplink) | `ADMITAD_AD_SPACE_ID` |
| campaign id | رقم برنامج AliExpress WW (الـ `c_id` في deeplink) | `ADMITAD_CAMPAIGN_ID` |

## 2. توكن GitHub

Fine-grained token على ريبو `ahmedharfouche816-create/khasmli` بس، بصلاحية **Contents: Read and write**. ده اللي بيخلي الـ Worker يكتب `coupons.json`.

## 3. حساب Cloudflare و KV

```bash
npx wrangler login
npx wrangler kv namespace create CLICKS
```
حط الـ `id` اللي بيطلع مكان `PUT_KV_NAMESPACE_ID_HERE` في `wrangler.toml`.

## 4. الأسرار

```bash
npx wrangler secret put ADMITAD_CLIENT_ID
npx wrangler secret put ADMITAD_CLIENT_SECRET
npx wrangler secret put ADMITAD_AD_SPACE_ID
npx wrangler secret put ADMITAD_CAMPAIGN_ID
npx wrangler secret put GITHUB_TOKEN
npx wrangler secret put GITHUB_REPO        # ahmedharfouche816-create/khasmli
npx wrangler secret put SYNC_KEY           # أي نص طويل عشوائي
npx wrangler secret put CLICK_BASE         # https://<worker>/go?c=
```

## 5. النشر

```bash
npx wrangler deploy
```
بعد كده الـ cron اليومي بيشتغل الساعة 4 UTC (6 الصبح بتوقيت القاهرة).

## 6. أول سحب يدوي

المفتاح بيتقرا من الهيدر، **مش من اللينك**. اللينك بيتسجل في لوجات Cloudflare وفي هستوري الشل وأي بروكسي في النص، والمفتاح مش مكانه هناك.

```bash
curl -H "Authorization: Bearer <SYNC_KEY>" https://<worker>.workers.dev/sync
```

المفروض يرجع `{"ok":true,"coupons":<عدد أكبر من صفر>}`. لو رجع `coupons:0`، المشكلة في خطوة 0 (البرنامج مش متقبل) أو في `ADMITAD_CAMPAIGN_ID`.

الكرون اليومي مش محتاج المفتاح خالص: Cloudflare بتنادي الـ Worker من جواها، والـ `/sync` موجود بس للتشغيل اليدوي والاختبار.

## 7. القيمتين في coupons.json

في `coupons.json` بدّل القيمتين دول:

```json
"click_base": "https://<worker>.workers.dev/go?c=",
"product_base": "https://<worker>.workers.dev/go?u="
```

من اللحظة دي، كل لينك في الموقع بيمر على الـ Worker: بيتحسب في KV، وبيتحول لرابط أفليت من Admitad. **مفيش أي صفحة بتتعدل.**

---

# الاختبارات التلاتة

## أ. هل النقرة بتتحسب؟

1. افتح الموقع، دوس زرار كوبون.
2. في لوحة Cloudflare: Workers → KV → `CLICKS` → دور على مفتاح بالشكل `clicks:<تاريخ اليوم>:<id الكوبون>`.
3. القيمة لازم تكون `1`، وبتزيد مع كل نقرة.
4. في Admitad: التقارير → SubID، لازم تلاقي الـ id بتاع الكوبون ده ظاهر خلال دقايق.

لو الخطوة 2 شغالة والـ 4 لأ: التوكن أو الـ campaign id غلط، والنقرة بتتحول للمتجر من غير تتبع.

## ب. هل الكوبون المنتهي بيختفي؟

1. في Admitad، خد كوبون لسه شغال وسجّل الـ id بتاعه.
2. شغّل `/sync` تاني بالهيدر، وتأكد إنه ظهر في الموقع.
3. في KV، افتح مفتاح `coupons.json` وبدّل `expires` بتاع الكوبون ده لتاريخ ماضي (مثال `2020-01-01`).
4. شغّل `/sync` تاني بالهيدر، واعمل refresh للموقع.

**المتوقع:** الكوبون يختفي من الصفحة. فيه طبقتين حماية: الـ Worker بيشيل المنتهي قبل ما يكتب الملف، والصفحة نفسها بتستخبيه لو تاريخه عدّى.

## ج. هل الموقع بيعرض الكوبونات الحقيقية؟

افتح `https://ahmedharfouche816-create.github.io/khasmli/coupons.json` في المتصفح: لازم تلاقي `coupons` فيها عناصر، و`updated` بتاريخ النهاردة. الصفحة بتقرا الملف ده مباشرة.

---

# شكل coupons.json

```json
{
  "updated": "2026-12-17T18:00:00+02:00",
  "click_base": "",
  "product_base": "",
  "fallback_url": "https://www.aliexpress.com/",
  "coupons": [
    {
      "id": "adm-12345",
      "code": "ALI10",
      "title": "خصم 10% على الإلكترونيات",
      "discount": "10%",
      "min_spend": "الحد الأدنى 30 دولار",
      "expires": "2026-12-31",
      "category": "phones",
      "url": "https://www.aliexpress.com/...",
      "image": "",
      "price": "",
      "old_price": "",
      "free_shipping": false,
      "sample": false
    }
  ]
}
```

- `category` واحدة من: `phones, home, tools, beauty, watches, sports, kids, car`.
- `image` و `price` و `old_price` مش بتيجي من Admitad؛ سايبين مكانهم فاضي، والكارت بيعرض علامة المتجر بدل الصورة. أول ما يتوفر مصدر منتجات، بيتعبوا ويظهروا من غير أي تعديل في التصميم.
- `free_shipping: true` هو اللي بيخلي شيبس "شحن مجاني" تظهر. مفيش قيمة = مفيش شيبس.
- `sample: true` = كوبون توضيحي، بيتعرض بشارة "مثال" ومن غير كود.

# الملفات

```
index.html, cat-*.html, articles.html, art-*.html, disclosure.html, 404.html
style.css, app.js, coupons.json, preview.html, preview.json
worker.js, wrangler.toml
robots.txt, sitemap.xml
```

---

# طبقة البيانات: الصفحة بتسأل الـ Worker

الصفحة مش بتعتمد على ملف بيتكتب مرة في اليوم. الترتيب كده:

1. **`GET /offers`** على الـ Worker — بيرجع العروض الحالية من كاش KV.
2. لو الـ Worker مش متاح أو رجّع 503 → الصفحة بتقرا `coupons.json` الثابت (آخر نسخة نجحت).
3. لو الاتنين فشلوا → الحالة الفاضية الأمينة.

### شكل الرد

```json
{
  "updated": "2026-12-18T10:00:00.000Z",
  "click_base": "https://<worker>/go?c=",
  "product_base": "https://<worker>/go?u=",
  "fallback_url": "https://www.aliexpress.com/",
  "coupons": [ { "id": "...", "code": "...", "title": "...", "discount": "10%", "expires": "2026-12-31", "category": "phones", "url": "https://..." } ],
  "source": "cache"
}
```

- `source` بيقول أي طبقة خدمت الطلب: `cache` (أقل من 15 دقيقة)، `stale` (نسخة قديمة صح والتحديث شغال في الخلفية)، `fresh` (تحديث متزامن).
- الرد دايماً عليه `Access-Control-Allow-Origin: *` و`Cache-Control: no-store`.
- **503** معناها: مفيش كاش ومش قادرين نوصل لـ Admitad. ساعتها الصفحة بتروح للملف الثابت.
- **200 بـ `coupons: []`** معناها: اتصلنا بـ Admitad ومفيش كوبونات (لسه البرنامج مش متعتمد). الصفحة بتعرض الحالة الفاضية، ومش بتحاول الملف الثابت.

### سياسة الكاش

| عمر الكاش | اللي بيحصل |
| --- | --- |
| أقل من 15 دقيقة | خدمة من الكاش، مفيش أي نداء لـ Admitad |
| 15 دقيقة – 12 ساعة | خدمة من الكاش فورًا + تحديث في الخلفية (stale-while-revalidate) |
| أكثر من 12 ساعة أو مفيش كاش | تحديث متزامن قبل الرد؛ لو فشل، آخر نسخة صح تُخدم |
| فشل ومفيش أي نسخة | 503، والصفحة تروح للملف الثابت |

الزائر عمره ما بينتظر نداء Admitad إلا في الحالة التالتة، وعمره ما بيشوف خطأ.

### تشغيله

بعد `wrangler deploy`، حط عنوان الـ Worker في `data-worker` جوه `index.html` و`preview.html`:

```html
<body data-worker="https://<worker>.workers.dev" ...>
```

سيبها فاضية قبل كده: الصفحة هتقرا `coupons.json` على طول من غير أي خطأ.
