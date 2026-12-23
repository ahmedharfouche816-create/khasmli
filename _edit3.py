HEADER = '''<header class="site-head">
  <div class="wrap head-row">
    <a class="brand" href="/">
      <svg class="mark" viewBox="0 0 32 32" width="30" height="30" aria-hidden="true"><defs><clipPath id="khm"><path d="M3.4 2.6h10.9a2.6 2.6 0 0 1 1.84.76l13.5 13.5a2.6 2.6 0 0 1 0 3.68l-8.2 8.2a2.6 2.6 0 0 1-3.68 0L4.26 15.24A2.6 2.6 0 0 1 3.5 13.4V4.4A1.8 1.8 0 0 1 5.3 2.6z"/></clipPath></defs><g clip-path="url(#khm)"><rect width="32" height="32" fill="#15b9c5"/><path d="M-7.40 40 L40 -7.40 L40 40 Z" fill="#0a7f97"/><path d="M25.17 7.43 L8.59 24.03" stroke="#fff" stroke-width="2.2" stroke-linecap="butt"/><circle cx="8.8" cy="8.6" r="1.85" fill="#fc7533"/><circle cx="13.388" cy="13.188" r="2.4" fill="none" stroke="#fff" stroke-width="1.6"/><circle cx="19.612" cy="19.412" r="2.4" fill="none" stroke="#fff" stroke-width="1.6"/></g></svg>
      <span class="dv" aria-hidden="true"></span>
      <span>خصملي</span>
    </a>

    <form class="search" id="search-form" role="search" autocomplete="off" action="search.html">
      <svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" stroke-width="2"/><path d="M20 20l-4.2-4.2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>
      <input id="q" type="search" placeholder="ابحث عن منتج… كوب، قميص، حقيبة" aria-label="ابحث عن منتج">
      <button type="submit" class="go">بحث</button>
    </form>

    <button class="icon-btn" id="theme-btn" type="button" aria-label="تبديل الوضع الليلي" title="الوضع الليلي">
      <svg viewBox="0 0 24 24" width="19" height="19" aria-hidden="true"><path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>
    </button>
  </div>
</header>'''

TABBAR = '''<nav class="tabbar" aria-label="تنقل الموقع">
  <a class="tab" href="/" data-tab="home">
    <svg viewBox="0 0 24 24" width="21" height="21" aria-hidden="true"><path d="M4 11l8-7 8 7v8a1 1 0 0 1-1 1h-5v-6h-4v6H5a1 1 0 0 1-1-1z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>
    <span>الرئيسية</span>
  </a>
  <a class="tab" href="/about" data-tab="about">
    <svg viewBox="0 0 24 24" width="21" height="21" aria-hidden="true"><path d="M8.9 9.1a3.1 3.1 0 1 1 4.6 2.8c-1 .55-1.6 1.2-1.6 2.3v.7" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><circle cx="11.9" cy="17.7" r="1.1" fill="currentColor"/></svg>
    <span>عن الموقع</span>
  </a>
  <a class="tab" href="/saved" data-tab="saved">
    <svg viewBox="0 0 24 24" width="21" height="21" aria-hidden="true"><path d="M7 4h10a1 1 0 0 1 1 1v15l-6-4-6 4V5a1 1 0 0 1 1-1z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>
    <span>المحفوظات</span>
    <span class="tab-count" id="tab-saved-count" hidden></span>
  </a>
  <a class="tab" href="/seen" data-tab="seen">
    <svg viewBox="0 0 24 24" width="21" height="21" aria-hidden="true"><path d="M12 8v5l3 2M3.6 12a8.4 8.4 0 1 0 2.6-6.1M3 4.5v5h5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>
    <span>المشاهدة</span>
  </a>
</nav>'''

OLD_HEAD = '''  <header class="site-head wrap">
    <a class="brand" href="/">خصملي</a>
    <nav>
      <a href="/">الرئيسية</a>
      <a href="/articles">مقالات</a>
      <a href="/about">عن الموقع</a>
    </nav>
  </header>'''

OLD_404_HEAD = '''  <header class="site-head wrap">
    <a class="brand" href="/">خصملي</a>
    <nav>
      <a href="index.html#coupons">الكوبونات</a>
      <a href="index.html#categories">الأقسام</a>
      <a href="index.html#articles">مقالات</a>
    </nav>
  </header>'''

OLD_404_HERO = '''  <main class="wrap">
    <section class="hero">
      <h1>الصفحة غير موجودة</h1>
      <p class="lead">الرابط غير صالح أو تم نقله.</p>
      <p style="margin-top:22px"><a class="ghost" href="/">الرجوع للرئيسية</a></p>
    </section>
  </main>'''

NEW_404_HERO = '''  <main class="wrap" id="main">
    <section class="hero">
      <h1>الصفحة غير موجودة</h1>
      <p>الرابط غير صالح أو تم نقله.</p>
      <p class="hero-cta"><a class="btn" href="/">الرجوع للرئيسية</a> <a class="btn ghost" href="/articles">تصفح المقالات</a></p>
    </section>
  </main>'''

for f in ['404.html','disclosure.html']:
    s=open(f,encoding='utf-8').read()
    if f=='404.html':
        assert OLD_404_HEAD in s
        s=s.replace(OLD_404_HEAD,HEADER,1)
        assert OLD_404_HERO in s
        s=s.replace(OLD_404_HERO,NEW_404_HERO,1)
    else:
        assert OLD_HEAD in s
        s=s.replace(OLD_HEAD,HEADER,1)
    s=s.replace('  <script src="app.js" defer></script>',TABBAR+'\n\n<script src="app.js" defer></script>',1)
    open(f,'w',encoding='utf-8').write(s)
    print(f,'ok')
