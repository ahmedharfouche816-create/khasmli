/* عروضك اليومية — بيرسم البطاقات وقائمة الكوبونات من coupons.json */
(function () {
  var body = document.body;
  var src = body.getAttribute('data-source') || 'coupons.json';
  var pageCat = body.getAttribute('data-category') || '';

  var AR = ['يناير','فبراير','مارس','أبريل','مايو','يونيو','يوليو','أغسطس','سبتمبر','أكتوبر','نوفمبر','ديسمبر'];
  var ICO = {
    copy: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h8"/></svg>',
    ext: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>'
  };
  /* علامة محايدة بدل صورة المنتج: مفيش صور حقيقية قبل ما البيانات تيجي */
  var MARK = '<svg viewBox="0 0 220 230" role="img" aria-label="صورة المنتج">' +
    '<rect x="55" y="55" width="110" height="120" rx="16" fill="#f6efe9" stroke="#e6d9cd" stroke-width="2"/>' +
    '<path d="M86 55v-9a24 24 0 0 1 48 0v9" fill="none" stroke="#d9c7b6" stroke-width="6" stroke-linecap="round"/>' +
    '<path d="M88 92h44M88 118h44M88 144h28" stroke="#e2d3c5" stroke-width="6" stroke-linecap="round"/></svg>';

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function fmt(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    return d.getDate() + ' ' + AR[d.getMonth()] + ' ' + d.getFullYear();
  }
  function expired(c) {
    if (!c.expires) return false;
    var d = new Date(c.expires + 'T23:59:59');
    return !isNaN(d.getTime()) && d.getTime() < Date.now();
  }
  function outbound(c, meta) {
    var base = (meta && meta.click_base) || '';
    if (base) return base + encodeURIComponent(c.id);
    return c.url || (meta && meta.fallback_url) || 'https://www.aliexpress.com/';
  }

  /* تطبيع النص العربي: أ إ آ → ا، ة → ه، ى → ي، وبيشيل التشكيل والتطويل */
  function norm(s) {
    return String(s == null ? '' : s)
      .toLowerCase()
      .replace(/[\u064B-\u0652\u0670\u0640]/g, '')
      .replace(/[\u0623\u0625\u0622\u0671]/g, '\u0627')
      .replace(/\u0649/g, '\u064A')
      .replace(/\u0629/g, '\u0647')
      .replace(/\u0624/g, '\u0648')
      .replace(/\u0626/g, '\u064A')
      .replace(/\s+/g, ' ')
      .trim();
  }

  /* لون ثابت لكل متجر، بيتحسب من اسمه */
  function tone(c) {
    var s = String((c.store && (c.store.slug || c.store.name)) || 'store');
    var h = 0;
    for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 360;
    return 'hsl(' + h + ' 52% 40%)';
  }

  /* صورة المتجر: https بس، ولو مش راضية تتحمل بنعرض بلاطة باسم المتجر بدل أيقونة مكسورة */
  function mediaOf(c) {
    var img = String(c.image || '').replace(/^http:\/\//i, 'https://');
    var name = esc((c.store && c.store.name) || 'متجر');
    var tile = '<span class="tile" style="background:' + tone(c) + '">' + name + '</span>';
    if (!img) return tile;
    return '<img class="pimg" src="' + esc(img) + '" alt="' + name + '" loading="lazy" ' +
      'onerror="this.style.display=\'none\';this.nextElementSibling.style.display=\'flex\'">' +
      '<span class="tile" style="display:none;background:' + tone(c) + '">' + name + '</span>';
  }

  /* كلمات كل متجر: بنوع اللي بيبيعه فعلاً، عربي وإنجليزي، عشان البحث يفهم
     «ملابس» و«أزياء» و«هدوم» و«fashion» كلهم يوصلوا لنفس المتاجر */
  var STORE_WORDS = {
    stylewe: 'ملابس أزياء هدوم فساتين موضة نسائي ملابيس لبس طقم clothing clothes fashion dress dresses women',
    chicme: 'ملابس أزياء هدوم فساتين موضة نسائي ملابيس لبس طقم clothing clothes fashion dress dresses women',
    geekbuying: 'إلكترونيات الكترونيات جادجتس أجهزة موبايلات لابتوب كمبيوتر شاشات كاميرات درون طيران ساعات ذكية electronics gadgets laptop computer camera drone',
    banggood: 'إلكترونيات الكترونيات جادجتس أجهزة أدوات روبوت درون طيران ألعاب electronics gadgets tools robot drone',
    aliexpress: 'متجر عام ماركت بليس كل حاجة اكسسوارات رخيص electronics marketplace general',
    alibaba: 'جملة بالجملة موردين تجاري wholesale bulk suppliers',
    trip: 'سفر فنادق طيران حجز تذاكر رحلات hotels flights travel booking',
    klook: 'سفر أنشطة تذاكر جولات فعاليات ملاهي activities travel tickets tours',
    kiwi: 'طيران رحلات تذاكر سفر flights travel',
    nordvpn: 'برامج في بي إن أمان حماية إنترنت خصوصية vpn software security privacy',
    surfshark: 'برامج في بي إن أمان حماية إنترنت خصوصية vpn software security privacy',
    proton: 'برامج في بي إن بريد تخزين سحابي خصوصية vpn software mail privacy',
    wondershare: 'برامج مونتاج فيديو بي دي إف تصميم software video editing pdf',
    iherb: 'مكملات فيتامينات صحة عافية جمال عناية طبيعي supplements vitamins health beauty',
    noon: 'متجر عام إلكترونيات بيت أزياء marketplace general'
  };
  var CAT_WORDS = {
    beauty: 'جمال مكياج عناية بشرة عطور beauty makeup skincare',
    home: 'بيت مطبخ أدوات منزلية home kitchen',
    phones: 'موبايلات إلكترونيات هواتف phones electronics',
    watches: 'ساعات watches',
    sports: 'رياضة لياقة sports fitness',
    kids: 'أطفال لعب ألعاب kids toys',
    tools: 'أدوات عدد tools',
    car: 'عربية سيارات car auto'
  };

  function storeWords(c) {
    var slug = String((c.store && c.store.slug) || '');
    var out = STORE_WORDS[slug] || '';
    var name = norm((c.store && c.store.name) || '');
    if (!out) {
      for (var k in STORE_WORDS) {
        if (name.indexOf(norm(k)) > -1 || k.indexOf(slug) > -1) { out = STORE_WORDS[k]; break; }
      }
    }
    return out;
  }

  function searchHay(c) {
    return norm([
      c.title || '',
      (c.store && c.store.name) || '',
      (c.store && c.store.slug) || '',
      c.code || '',
      storeWords(c),
      CAT_WORDS[c.category] || ''
    ].join(' '));
  }

  /* كلمة البحث: بنقبلها زي ما هي، وكمان من غير «ال» التعريف */
  function wordHit(hay, w) {
    if (!w) return true;
    if (hay.indexOf(w) > -1) return true;
    if (w.length > 4 && w.slice(0, 2) === 'ال' && hay.indexOf(w.slice(2)) > -1) return true;
    return false;
  }

  var lastOpen = {};
  function openOnce(id, link) {
    var now = Date.now();
    if (lastOpen[id] && now - lastOpen[id] < 1500) return;
    lastOpen[id] = now;
    window.open(link, '_blank', 'noopener');
  }
  function toast(msg) {
    var t = document.getElementById('toast');
    if (!t) return;
    if (msg) t.textContent = msg;
    t.classList.add('on');
    clearTimeout(t._t);
    t._t = setTimeout(function () { t.classList.remove('on'); }, 1600);
  }
  function copyCode(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).catch(function () {});
      return;
    }
    var ta = document.createElement('textarea');
    ta.value = text; ta.setAttribute('readonly', '');
    ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); } catch (e) {}
    document.body.removeChild(ta);
  }

  function card(c, meta) {
    var badge = c.discount ? '<span class="badge">خصم ' + esc(c.discount) + '</span>' : '';
    var media = mediaOf(c);
    var cur = esc(c.currency || '');
    var store = c.store && c.store.name ? '<div class="store">' + esc(c.store.name) + '</div>' : '';
    var price = c.price ? '<div class="price" dir="ltr">' + esc(c.price) + ' <small>' + cur + '</small></div>' : '';
    var old = c.old_price ? '<div class="old" dir="ltr">' + esc(c.old_price) + ' ' + cur + '</div>' : '';
    var note = [];
    if (c.min_spend) note.push(esc(c.min_spend));
    if (c.expires) note.push('ينتهي ' + fmt(c.expires));
    var link = outbound(c, meta);
    var codeRow = c.code
      ? '<button class="code" type="button" data-code="' + esc(c.code) + '" data-link="' + esc(link) + '" data-id="' + esc(c.id) + '" ' +
        'title="انسخ الكود وافتح المتجر في تاب جديد" aria-label="انسخ الكود وافتح المتجر في تاب جديد">' + ICO.copy +
        '<span class="tx">كوبون مناسب: ' + esc(c.code) + '<small>' + (note.join(' · ') || 'اضغط للنسخ والفتح') + '</small></span></button>'
      : '<div class="code" style="cursor:default">' + ICO.copy + '<span class="tx">مفيش كود معروض<small>' + (note.join(' · ') || '') + '</small></span></div>';
    var buy = c.code
      ? '<a class="buy" href="' + esc(link) + '" target="_blank" rel="nofollow sponsored noopener" data-code="' + esc(c.code) + '" data-link="' + esc(link) + '" data-id="' + esc(c.id) + '" ' +
        'title="انسخ الكود وافتح المتجر في تابل جديد" aria-label="انسخ الكود وافتح المتجر">' + ICO.ext + 'انسخ الكود واشترِ</a>'
      : '<a class="buy" href="' + esc(link) + '" target="_blank" rel="nofollow sponsored noopener">افتح المتجر</a>';
    return '<div class="prod">' + badge + media + '<h3>' + esc(c.title || '') + '</h3>' + store + price + old + codeRow + buy + '</div>';
  }

  var ICOLS = ['#f4793b', '#1f7fd0', '#7c4dcc', '#0f9d58', '#c2410c', '#0e7490'];
  /* صورة صغيرة في قائمة الكوبونات: لوجو المتجر اللي Admitad بترجعه، ولو مش موجود بلاطة باسمه */
  function railThumb(c) {
    var img = String(c.image || '').replace(/^http:\/\//i, 'https://');
    var name = esc((c.store && c.store.name) || 'متجر');
    if (!img) return '<span class="rtile" style="background:' + tone(c) + '">' + name + '</span>';
    return '<img class="rimg" src="' + esc(img) + '" alt="' + name + '" loading="lazy" ' +
      'onerror="this.style.display=\'none\';this.nextElementSibling.style.display=\'flex\'">' +
      '<span class="rtile" style="display:none;background:' + tone(c) + '">' + name + '</span>';
  }

  function railItem(c, i) {
    var note = [];
    if (c.min_spend) note.push(esc(c.min_spend));
    if (c.expires) note.push('ينتهي ' + fmt(c.expires));
    return '<div class="cp"><div><b>كوبون ' + esc(c.code || c.title || '') + '</b>' +
      '<p>' + esc(c.title || '') + '</p>' +
      '<em' + (c.expires ? '' : ' class="gr"') + '>' + (note.join(' · ') || 'محدث') + '</em></div>' +
      '<div class="ic" style="background:' + (c.image ? '#fff' : tone(c)) + '">' + railThumb(c) + '</div></div>';
  }

  function chips(real, meta) {
    var out = [];
    var best = 0;
    real.forEach(function (c) {
      var m = /(\d+)\s*%/.exec(String(c.discount || ''));
      if (m && +m[1] > best) best = +m[1];
    });
    if (best > 0) out.push('<span class="chip c1">توفير حتى ' + best + '%<svg viewBox="0 0 24 24" fill="#222"><path d="M13 2L4 14h6l-1 8 9-12h-6z"/></svg></span>');
    if (real.some(function (c) { return c.free_shipping; })) out.push('<span class="chip c2">شحن مجاني متاح<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linejoin="round"><path d="M2 6h12v10H2zM14 9h4l4 4v3h-8z"/></svg></span>');
    if (meta && meta.updated && fmt(meta.updated) === fmt(new Date().toISOString())) {
      out.push('<span class="chip c3">كوبونات محدثة النهاردة<svg viewBox="0 0 24 24" fill="none" stroke="#143d24" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M7.5 12.5l3 3 6-6.5"/></svg></span>');
    }
    return out;
  }

  function render(meta, list, q) {
    var real = list.filter(function (c) { return c && !c.sample && !expired(c); });
    if (pageCat) real = real.filter(function (c) { return c.category === pageCat; });

    var chipsEl = document.querySelector('.chips');
    if (chipsEl) {
      var ch = chips(real, meta);
      chipsEl.innerHTML = ch.join('');
      chipsEl.style.display = ch.length ? 'flex' : 'none';
    }

    var grid = document.getElementById('grid');
    var rail = document.getElementById('rail');
    var rh = document.getElementById('rt');
    var rs = document.getElementById('rs');
    var empty = document.getElementById('empty') || document.getElementById('grid-empty');

    var words = q ? norm(q).split(' ').filter(Boolean) : [];
    var shown = words.length ? real.filter(function (c) {
      var hay = searchHay(c);
      return words.every(function (w) { return wordHit(hay, w); });
    }) : real;

    if (grid) grid.innerHTML = shown.map(function (c) { return card(c, meta); }).join('');
    if (rail) rail.innerHTML = real.slice(0, 5).map(railItem).join('');
    if (rh) {
      if (q) rh.textContent = 'نتائج البحث عن «' + q + '» - ' + shown.length + ' عرض';
      else rh.textContent = 'أحدث العروض' + (shown.length ? ' - ' + shown.length + ' عرض' : '');
    }
    if (rs) rs.textContent = meta && meta.updated ? 'تم التحديث ' + fmt(meta.updated) : '';
    if (empty) {
      if (q && !shown.length) {
        empty.innerHTML = '<b>مفيش نتيجة لكلمة «' + esc(q) + '»</b><p>جرّب نوع المنتج (ملابس، إلكترونيات، سفر، برامج) أو اسم متجر أو كود. المتاح دلوقتي: ' + real.length + ' عرض.</p>';
      } else {
        empty.innerHTML = '<b>مفيش كوبون متأكد النهاردة</b><p>أول ما ينزل كود متأكد هيظهر هنا، والمنتهي بيتشال لوحده.</p>';
      }
      empty.hidden = shown.length > 0;
    }
    if (grid) grid.hidden = shown.length === 0;
    if (rail && !real.length) rail.innerHTML = '';
    renderProducts(q);
  }

  /* بحث: لينك منتج يفتح المتجر، اسم منتج يفلتر اللي عندنا */
  function search(meta) {
    var q = (document.getElementById('q') || {}).value || '';
    q = q.trim();
    if (!q) { fetchAndRender(meta, ''); return; }
    var looksLink = /^https?:\/\//i.test(q) || /aliexpress\./i.test(q);
    if (looksLink) {
      var v = /^https?:/i.test(q) ? q : 'https://' + q;
      var u;
      try { u = new URL(v); } catch (e) { u = null; }
      if (!u || !/(^|\.)aliexpress\.com$/i.test(u.hostname) || !/\/item\//i.test(u.pathname)) {
        toast('ده مش لينك منتج من علي إكسبريس');
        return;
      }
      var base = (meta && meta.product_base) || '';
      window.open(base ? base + encodeURIComponent(u.href) : u.href, '_blank', 'noopener');
      toast('فاتح المنتج على علي إكسبريس');
      return;
    }
    fetchAndRender(meta, q);
  }

  /* ===== المنتجات: خلاصات Admitad، كل حاجة من الخلاصة نفسها ===== */
  var PROD = { list: [], meta: null };

  function productCard(p) {
    var img = String(p.image || '').replace(/^http:\/\//i, 'https://');
    var store = (p.store && p.store.name) || '';
    var link = p.url || '#';
    var media = img
      ? '<img class="pimg" src="' + esc(img) + '" alt="' + esc(p.title || '') + '" loading="lazy" ' +
        'onerror="this.style.display=\'none\';this.nextElementSibling.style.display=\'flex\'">' +
        '<span class="tile" style="display:none;background:' + tone(p) + '">' + esc(store) + '</span>'
      : '<span class="tile" style="background:' + tone(p) + '">' + esc(store) + '</span>';
    return '<div class="prod pcard">' +
      '<a class="pmedia" href="' + esc(link) + '" target="_blank" rel="nofollow sponsored noopener">' + media + '</a>' +
      '<h3 class="pt">' + esc(p.title || '') + '</h3>' +
      (store ? '<div class="store">' + esc(store) + '</div>' : '') +
      (p.price ? '<div class="price" dir="ltr">' + esc(p.price) + ' <small>' + esc(p.currency || '') + '</small></div>' : '') +
      (p.old_price ? '<div class="old" dir="ltr">' + esc(p.old_price) + '</div>' : '') +
      '<a class="buy" href="' + esc(link) + '" target="_blank" rel="nofollow sponsored noopener">شوف المنتج</a>' +
      '</div>';
  }

  function renderProducts(q) {
    var grid = document.getElementById('pgrid');
    var sec = document.getElementById('products-sec');
    if (!grid || !sec) return;
    var words = q ? norm(q).split(' ').filter(Boolean) : [];
    var list = PROD.list || [];
    var shown = words.length ? list.filter(function (p) {
      var hay = norm([p.title || '', (p.store && p.store.name) || '', (p.store && p.store.slug) || '', storeWords(p)].join(' '));
      return words.every(function (w) { return wordHit(hay, w); });
    }) : list;
    var html = shown.map(productCard).join('');
    /* بنرسم مرة واحدة بس: لو نفس المحتوى، مش بنلمس الـ DOM خالص
       عشان الصور ما تتحملش من جديد وتظهر اللوجوهات مكانها */
    if (grid.__html !== html) {
      grid.innerHTML = html;
      grid.__html = html;
    }
    var empty = document.getElementById('pempty');
    if (empty) {
      empty.hidden = shown.length > 0;
      if (!shown.length) {
        empty.innerHTML = words.length
          ? '<b>مفيش منتج مطابق لكلمة «' + esc(q) + '»</b><p>جرّب كلمة تانية أو شوف الكوبونات فوق.</p>'
          : '<b>مفيش منتجات متاحة دلوقتي</b><p>الخلاصة بترجع فاضية أحيانًا، وأول ما ترجع منتجات هتظهر هنا بصورها وأسعارها.</p>';
      }
    }
    var ps = document.getElementById('ps');
    if (ps) ps.textContent = PROD.meta && PROD.meta.updated ? 'تم التحديث ' + fmt(PROD.meta.updated) : '';
    sec.hidden = false;
  }

  function loadProducts() {
    return fetch('products.json', { cache: 'no-store' })
      .then(function (r) { if (!r.ok) throw new Error('http ' + r.status); return r.json(); })
      .then(function (d) { PROD.meta = d || {}; PROD.list = (d && d.products) || []; })
      .catch(function () { PROD.meta = null; PROD.list = []; });
  }

  var LAST = { meta: null, list: [], source: '' };

  /* ترتيب المصادر: الـ Worker (/offers) ثم الملف الثابت coupons.json ثم الحالة الفاضية */
  function loadData() {
    var worker = (body.getAttribute('data-worker') || '').replace(/\/$/, '');
    var urls = [];
    if (worker) urls.push(worker + '/offers');
    urls.push(src);
    return urls.reduce(function (p, u) {
      return p.catch(function () {
        return fetch(u, { cache: 'no-store' }).then(function (r) {
          if (!r.ok) throw new Error('http ' + r.status);
          return r.json();
        });
      });
    }, Promise.reject(new Error('start')));
  }

  function fetchAndRender(meta, q) {
    if (meta) { render(meta, LAST.list, q); return; }
    loadData()
      .then(function (data) {
        LAST.meta = data || {};
        LAST.list = (data && data.coupons) || [];
        LAST.source = (data && data.source) || 'static';
        render(LAST.meta, LAST.list, q || '');
      })
      .catch(function () { LAST.source = 'empty'; render({}, [], ''); });
  }

  document.addEventListener('click', function (e) {
    var t = e.target.closest ? e.target.closest('[data-code]') : null;
    if (!t) return;
    copyCode(t.getAttribute('data-code'));
    openOnce(t.getAttribute('data-id') || t.getAttribute('data-code'), t.getAttribute('data-link'));
    toast('اتنسخ الكود وفُتح المتجر ✔');
  });

  var go = document.getElementById('go');
  var qEl = document.getElementById('q');
  if (go) go.addEventListener('click', function () { search(LAST.meta); });
  if (qEl) qEl.addEventListener('keydown', function (e) { if (e.key === 'Enter') search(LAST.meta); });

  /* الوضع الليلي: بيتحفظ في المتصفح */
  var mode = document.getElementById('mode');
  var saved = null;
  try { saved = localStorage.getItem('khasmli-theme'); } catch (e) {}
  if (saved) document.documentElement.setAttribute('data-theme', saved);
  if (mode) mode.addEventListener('click', function () {
    var dark = document.documentElement.getAttribute('data-theme') === 'dark' ||
      (!document.documentElement.getAttribute('data-theme') && matchMedia('(prefers-color-scheme:dark)').matches);
    var next = dark ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    try { localStorage.setItem('khasmli-theme', next); } catch (e) {}
  });

  /* تحميل الاتنين مع بعض، وبعدين رسمة واحدة: مفيش رسمة تانية بتمسح اللي اترسم */
  Promise.all([loadData().catch(function () { return null; }), loadProducts()])
    .then(function (res) {
      var data = res[0];
      if (data) {
        LAST.meta = data || {};
        LAST.list = (data && data.coupons) || [];
        LAST.source = (data && data.source) || 'static';
      }
      render(LAST.meta || {}, LAST.list || [], '');
    })
    .catch(function () { render({}, [], ''); });
})();
