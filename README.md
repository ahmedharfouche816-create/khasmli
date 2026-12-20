# خصملي — كوبونات وعروض

موقع عربي (RTL) على GitHub Pages، بيتحدّث من نفسه كل يوم من Admitad عن طريق GitHub Actions. مفيش أي مفتاح في الريبو، ومفيش سيرفر بيتدفع فيه.

## الحالة دلوقتي

| حاجة | الحالة |
| --- | --- |
| الموقع | شغال على GitHub Pages |
| الكوبونات | كوبونات حقيقية لمصر، بتتحدّث كل يوم 6 الصبح بتوقيت القاهرة |
| التحديث التلقائي | `.github/workflows/coupons.yml` + `scripts/sync-coupons.mjs` |
| عدّ النقرات | عن طريق Admitad نفسها: كل لينك فيه `subid` برقم الكوبون |
| Cloudflare Worker | **مش مستخدم** — المسار القديم، سايبناه للمرجع بس |

صفحة `preview.html` بتوري الشكل النهائي ببيانات أمثلة، ممنوعة من الفهرسة ومش متوصلة من الموقع.

---

# إزاي التحديث شغال

1. كل يوم الساعة **4 UTC (6 الصبح بتوقيت القاهرة)** الـ workflow بيشتغل لوحده. تقدر تشغّله بإيدك من: **Actions → تحديث الكوبونات → Run workflow**.
2. `scripts/sync-coupons.mjs` بياخد توكن من Admitad بالـ `client_id` و`client_secret` اللي في **أسرار الريبو** (مش في الملفات).
3. بيجيب الكوبونات من `GET /coupons/website/{ad_space}/` — ده الـ endpoint الوحيد اللي بيرجّع الكود نفسه (`promocode`) ولينك التتبع (`goto_link`). الـ `/coupons/` العادي بيرجّعهم فاضيين.
4. بيفلتر وبيحوّل (القواعد تحت).
5. بيكتب `coupons.json` ويعمله commit، وGitHub Pages بتنشر التغيير لوحدها.

## الأسرار (Settings → Secrets and variables → Actions)

| السر | قيمته |
| --- | --- |
| `ADMITAD_CLIENT_ID` | من Admitad: Settings → API and apps |
| `ADMITAD_CLIENT_SECRET` | نفس المكان |
| `ADMITAD_AD_SPACE_ID` | رقم الموقع (دلوقتي `3039065`) |

لو عملت reset للـ API credentials في Admitad، لازم تحدّث السرّين الأولين، وإلا التحديث اليومي هيفشل.

---

# قواعد البيانات

كلها من اللي Admitad بترجعه فعلاً، مفيش حاجة مخترعة:

- **مصر بس**: الكوبون لازم يكون `EG` موجود في `regions` بتاعته. الباقي بيتشال بدل ما الزائر يشوف كود مش شغال عنده.
- **كود حقيقي بس**: Admitad بتحط `NOT REQUIRED` في خانة الكود للعروض اللي من غير كود (زي عروض علي إكسبريس)، ودي بتتشال.
- **تاريخ الانتهاء**: لو `date_end` فاضي، الكوبون بيتعرض من غير تاريخ. مفيش تاريخ مخترع.
- **العنوان عربي من البيانات**: الخصم + المتجر (مثال: «خصم 40 يورو في جيك بايينج»)، والحد الأدنى بيتقرا من اسم الكوبون نفسه («15€ OFF for order over 150€» → «الحد الأدنى 150 يورو»).
- **الكود واللينك بيتنقلوا زي ما هما**، ومفيش ترجمة لكود.
- **`subid`**: كل لينك بيخرج بـ `&subid=<رقم الكوبون>`، فتقارير Admitad (Reports → SubID) بتوريك النقرات كوبون بكوبون.

---

# شكل coupons.json

```json
{
  "updated": "2026-12-20T09:58:02.077Z",
  "click_base": "",
  "product_base": "",
  "fallback_url": "https://www.aliexpress.com/",
  "coupons": [
    {
      "id": "adm-970762",
      "code": "26BLACKS4",
      "title": "خصم 40 يورو في جيك بايينج",
      "discount": "40 يورو",
      "min_spend": "الحد الأدنى 500 يورو",
      "expires": "2027-01-31",
      "category": "home",
      "store": { "name": "جيك بايينج", "slug": "geekbuying", "campaign_id": 15467 },
      "url": "https://bywiola.com/g/...?i=3&subid=970762",
      "image": "http://cdn.admitad.com/...svg",
      "currency": "",
      "price": "",
      "old_price": "",
      "free_shipping": false,
      "sample": false
    }
  ]
}
```

- `category` واحدة من: `phones, home, tools, beauty, watches, sports, kids, car`.
- `image` هو لوجو المتجر اللي Admitad بترجعه. `price` و`old_price` مش بتيجوا من Admitad، فسايبين مكانهم فاضي والكارت بيعرض اللوجو بدل الصورة.
- `free_shipping: true` بس لما الكوبون نفسه يقول شحن مجاني.
- `sample: true` = كوبون توضيحي (بيتعرض في `preview.html` بس).
- `expires` فاضي = من غير تاريخ انتهاء.

---

# الاختبارات

## أ. هل التحديث بيشتغل؟

Actions → تحديث الكوبونات → آخر run. لازم يكون أخضر، وفي اللوج سطر بالشكل ده: `raw=56 kept=14 no_code=4 not_eg=38`.

## ب. هل النقرة بتتحسب؟

1. افتح الموقع ودوس على كوبون.
2. في Admitad: Reports → SubID — لازم تلاقي رقم الكوبون ظاهر.
3. كل لينك أصلاً فيه `subid`، فمفيش عدّاد عندنا محتاجينه.

## ج. هل الكوبون المنتهي بيختفي؟

لو `date_end` عدّى، الكوبون بيتشال من `coupons.json` في التحديث اللي بعده، والصفحة نفسها كمان بتخفيه لو تاريخه عدّى.

---

# الملفات

```
index.html, cat-*.html, articles.html, art-*.html, disclosure.html, 404.html
style.css, app.js, coupons.json, preview.html, preview.json
scripts/sync-coupons.mjs          ← السكربت اللي بيسحب ويكتب
.github/workflows/coupons.yml     ← اللي بيشغّله كل يوم
robots.txt, sitemap.xml
worker.js, wrangler.toml          ← المسار القديم (Cloudflare)، مش مستخدم
```

---

# ملاحظة عن البرامج

الكوبونات بتيجي من البرامج اللي الـ ad space متقبل فيها. البرامج اللي لسه في المراجعة عند Admitad مش هتضيف كوبونات لحد ما تتقبل، وأول ما تتقبل السكربت بيسحبها لوحده من غير أي تعديل في الكود.
