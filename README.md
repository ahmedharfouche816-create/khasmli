# خصملي — موقع كوبونات علي إكسبريس

موقع عربي (RTL) بيعرض كوبونات علي إكسبريس، مبني على GitHub Pages، وبيتحدث من نفسه عن طريق Cloudflare Worker بيسحب الكوبونات من Admitad.

## الحالة دلوقتي (17 ديسمبر 2026)

| حاجة | الحالة |
| --- | --- |
| الموقع | شغال على GitHub Pages، مفيش فيه أي API ولا مفتاح |
| الكوبونات الحقيقية | **صفر**. فيه 3 أمثلة مكتوب عليها "مثال" في الصفحة، من غير كود |
| Worker | الكود جاهز ومتسجل هنا، **مش منشور**، مستني حساب Admitad |
| تتبع النقرات | جاهز في الـ Worker، شغال لما الـ Worker ينشر |
| لينكات الأفليت | مبنية من مكان واحد (`click_base`)، بتتحول كلها بتغيير قيمة واحدة |

اللي ناقص كله بيتحل بعد حساب Admitad: التسجيل، والموافقة على برنامج AliExpress WW، واعتماد الـ ad space. الـ coupons API بيرجع كوبونات البرامج اللي الـ ad space اتعتمد فيها بس، فقبل الاعتماد مش هيرجع حاجة.

## الملفات

```
index.html            الرئيسية: الكوبونات + الأقسام + المقالات
cat-*.html            8 صفحات أقسام
art-*.html            4 مقالات
disclosure.html       صفحة الإفصاح عن العمولة
style.css, app.js     التنسيق والسكربت (مفيش أي مكتبة خارجية ولا تتبع)
coupons.json          ملف البيانات الوحيد اللي الصفحة بتقراه
worker.js             Cloudflare Worker (سحب الكوبونات + عد النقرات)
wrangler.toml         إعدادات النشر والكرون
```

## coupons.json

الصفحة بتقرا الملف ده بس. الـ Worker هو اللي بيعيد كتابته كل يوم.

```json
{
  "updated": "2026-12-17T17:30:00+02:00",
  "click_base": "",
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
      "sample": false
    }
  ]
}
```

- `expires` بيوم واحد (`YYYY-MM-DD`). الكوبون اللي تاريخه عدّى بيتشال من الصفحة حتى لو لسه في الملف.
- `sample: true` معناها كوبون توضيحي، وبيظهر في الصفحة بشارة "مثال" ومن غير زرار نسخ.
- `category` لازم تكون واحدة من: `phones, home, tools, beauty, watches, sports, kids, car`.

## لينكات الشراء

كل زرار "اذهب للمتجر" بيتولد في `app.js` من دالة واحدة:

1. لو `click_base` متسجل → اللينك = `click_base + id` (ودي صفحة الـ Worker اللي بتحول للينك الأفليت وتعد النقرة).
2. لو `click_base` فاضي → اللينك = `url` بتاع الكوبون نفسه.

يعني تشغيل الأفليت = تغيير قيمة `click_base` في `coupons.json`. مفيش أي صفحة هتتعدل.

## تشغيل الـ Worker

المطلوب: حساب Cloudflare (الخطة المجانية كفاية) و `wrangler` مثبت.

```bash
npx wrangler login

# 1) مساحة تخزين للنقرات والكوبونات
npx wrangler kv namespace create CLICKS
# حط الـ id اللي بيطلع في wrangler.toml مكان PUT_KV_NAMESPACE_ID_HERE

# 2) الأسرار (كلها على Cloudflare، مفيش ولا واحد في الريبو)
npx wrangler secret put ADMITAD_CLIENT_ID
npx wrangler secret put ADMITAD_CLIENT_SECRET
npx wrangler secret put ADMITAD_AD_SPACE_ID
npx wrangler secret put ADMITAD_CAMPAIGN_ID
npx wrangler secret put GITHUB_TOKEN
npx wrangler secret put GITHUB_REPO
npx wrangler secret put SYNC_KEY
npx wrangler secret put CLICK_BASE

# 3) النشر
npx wrangler deploy

# 4) أول سحب يدوي (بياخد ثانية)
curl "https://khasmli.<حسابك>.workers.dev/sync?key=<SYNC_KEY>"
```

بعد النشر، غيّر `click_base` في `coupons.json` لـ:

```
https://khasmli.<حسابك>.workers.dev/go?c=
```

ومن هنا كل لينك في الموقع بيعدي على الـ Worker.

### الأسرار: كل واحد بيجي من فين

| الاسم | من فين |
| --- | --- |
| `ADMITAD_CLIENT_ID` / `ADMITAD_CLIENT_SECRET` | حساب Admitad → إعدادات الوصول للـ API (client credentials) |
| `ADMITAD_AD_SPACE_ID` | رقم الـ ad space (الموقع) بعد ما يتضاف ويتعتمد. ده الـ `w_id` في deeplink |
| `ADMITAD_CAMPAIGN_ID` | رقم برنامج AliExpress WW في Admitad. ده الـ `c_id` في deeplink |
| `GITHUB_TOKEN` | Fine-grained token على الريبو ده بس، بصلاحية Contents: Read and write |
| `GITHUB_REPO` | `ahmedharfouche816-create/khasmli` |
| `SYNC_KEY` | أي نص طويل عشوائي، بيمنع أي حد يشغل الـ sync |
| `CLICK_BASE` | `https://<worker>/go?c=` |
| KV `CLICKS` | بيتعمل في الخطوة 1، بيشيل الكوبونات وعدّ النقرات |

## الـ Worker بيعمل إيه بالظبط

- **كل يوم 4 UTC (6 الصبح القاهرة):** ياخد توكن من Admitad، يسحب كوبونات برنامج AliExpress، يشيل:
  - الكوبونات اللي مش `active` أو اللي `date_end` بتاعها عدّى،
  - الكوبونات اللي من غير كود (الزائر بييجي ينسخ كود)،
  - الكوبونات اللي مناطقها مش مصر (لو المناطق فاضية بتتحسب متاحة للكل)،
  - الكوبونات المكررة بنفس الكود،
  
  وبعدين يكتب `coupons.json` في الريبو عن طريق GitHub API، وGitHub Pages بينشر التحديث لوحده.
- **`/go?c=<id>`:** بيدور على الكوبون في KV، بيعد النقرة (مفتاح لكل يوم ولكل كوبون)، بياخد لينك أفليت من Admitad deeplink generator (`subid` = id الكوبون عشان تعرف أنهي كوبون بيجيب مبيعات)، ويحوّل الزائر بـ 302. لو Admitad واقع، بيحوّل للمتجر على طول بدل ما يعرض خطأ.
- **`/sync?key=...`:** نفس السحب بس بالطلب، للتجربة.

## حاجات معروفة وناقصة

- **تصنيف الأقسام تقريبي.** الـ Worker بيحط كل كوبون في `phones` أو `home` حسب اسم البرنامج. لما الكوبونات الحقيقية تظهر لازم قاعدة تصنيف حقيقية (حسب اسم الكوبون أو كلمات في الوصف)، وإلا الأقسام هتبقى غلط.
- **الكوبونات من غير كود بتتشال** لأن فكرة الموقع كود بيتنسخ. لو عايز تعرض عروض من غير كود، ده تغيير في `normalize()` وسطر في الصفحة.
- **الأسعار مش موجودة في بيانات Admitad للكوبونات**، فالصفحة بتعرض نسبة الخصم وشروط الكوبون زي ما البرنامج بيبعتها، مش سعر نهائي.
- **الموقع مبني على إن الكود القديم يتشال**، وده شغل الـ Worker اليومي. لو الكرون اتوقف، الكوبونات المنتهية بتتشال برضه في الصفحة (فلترة `expires` في `app.js`)، بس الجديد مش هينزل.
