# خصملي على Blogger — اللي اتعمل واللي ناقص

## اللي ناقص دلوقتي: خطوة واحدة عند صاحب الحساب
إنشاء المدونة نفسها محتاج تسجيل دخول Google من جديد على حساب ahmedharfouche816@gmail.com (جوجل بيطلب "Verify it's you" قبل ما يفتح Blogger). مفيش API لإنشاء مدونة — Blogger API v3 فيه posts و pages بس، مفيش blogs.insert (اتأكدت من مرجع الـ API في 17 ديسمبر 2026). بعد ما الخطوة دي تتعمل مرة واحدة، كل الباقي بيتعمل بالأتوماسيون.

المطلوب بالظبط: إنه يوافق على طلب جوجل (باسورد أو باسكي من تليفونه)، أو يعمل المدونة بنفسه من blogger.com في دقيقتين. الاسم المقترح: **خصملي**، والعنوان: **khasmli.blogspot.com** (لو محجوز، khasmli-eg.blogspot.com).

## الشكل اللي المدونة بتتمشي بيه
- كل كوبون = بوست، عليه ليبل `كوبونات` + ليبل القسم (`phones`, `home`, ...).
- المقالات = بوستات عليهم ليبل `مقالات`.
- صفحة الإفصاح = صفحة ثابتة (Page) في Blogger.
- صفحات الأقسام = صفحات الليبل بتاعة Blogger نفسها (`/search/label/phones`).
- الكوبون اللي تاريخه خلص = الـ Worker بيحوّله لمسودة (DRAFT)، فيختفي من الموقع من غير حذف.

## الـ Worker (worker-blogger.js)
كل يوم 4 UTC:
1. توكن Admitad (client_credentials، scope: `coupons deeplink_generator`).
2. سحب كوبونات برنامج AliExpress WW (`/coupons/?campaign=<id>`)، ويشيل: غير active، منتهي، من غير كود، مش لمصر، المكرر.
3. يقرا بوستات Blogger اللي عليها ليبل `كوبونات`، ويطابقها بالـ `data-coupon-id` جوه البوست.
4. الجديد: `POST /posts` بحالة LIVE. الموجود: `PATCH /posts/{id}`. اللي مش في القائمة: `PATCH` بحالة DRAFT.

وزرار `/go?c=<id>`:
- بيعد النقرة في KV (`clicks:<يوم>:<id>`).
- بيطلب deeplink من Admitad (`/deeplink/{ad_space}/advcampaign/{campaign}/?ulp=<url>&subid=<id>`) ويحوّل 302.
- لو Admitad واقع، بيحوّل للمتجر على طول.

كل لينك خارجي في البوستات بيتبني من `CLICK_BASE`، فتغيير الأفليت = تغيير قيمة واحدة في إعدادات الـ Worker، مش تعديل في أي بوست.

## الأسرار المطلوبة على Cloudflare
| الاسم | من فين |
| --- | --- |
| `ADMITAD_CLIENT_ID` / `ADMITAD_CLIENT_SECRET` | Admitad → API access |
| `ADMITAD_AD_SPACE_ID` | رقم الـ ad space بعد اعتماده |
| `ADMITAD_CAMPAIGN_ID` | رقم برنامج AliExpress WW |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Google Cloud Console → OAuth client (نوع Web) |
| `GOOGLE_REFRESH_TOKEN` | توكن بصلاحية `https://www.googleapis.com/auth/blogger` |
| `BLOGGER_BLOG_ID` | رقم المدونة (بيظهر في رابط لوحة Blogger) |
| `CLICK_BASE` | `https://<worker>/go?c=` |
| `SYNC_KEY` | نص عشوائي يمنع تشغيل الـ sync من أي حد |
| KV `CLICKS` | تخزين التوكنات وعدّ النقرات |

خطوات النشر:
```bash
npx wrangler kv namespace create CLICKS        # وحط الـ id في wrangler.toml
npx wrangler secret put ADMITAD_CLIENT_ID      # ... وباقي الأسرار
npx wrangler deploy
curl "https://<worker>/sync?key=<SYNC_KEY>"    # أول سحب
```

## اللي لسه مش موجود
- مدونة (محتاجة خطوة الحساب فوق).
- الثيم المخصص (CSS بتاع الموقع موجود في style.css في نفس الريبو، بيتنقل للثيم).
- المقالات الأربعة (جاهزة كـ HTML في الريبو، بتتلصق كبوستات مرة واحدة).
- حساب Admitad + اعتماد ad space + الموافقة على AliExpress WW: من غيرهم الـ coupons API بيرجع فاضي.
