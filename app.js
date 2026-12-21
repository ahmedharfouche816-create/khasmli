/* عروضك اليومية — منطق المتجر */

(function () {
  'use strict';

  var PAGE = 24;
  var EAGER = /(?:^|[?&])eager=1/.test(location.search);
  var state = { index: null, cat: '', q: '', sort: 'saving', items: [], shown: 0, cache: {} };

  function familyOf(t) {
    return String(t || '').toLowerCase().replace(/[^a-z0-9\u0600-\u06ff ]+/g, ' ').split(/\s+/).filter(Boolean).slice(0, 3).join(' ');
  }

  function capFamilies(arr, perFamily) {
    var seen = {};
    var out = [];
    arr.forEach(function (it) {
      var k = familyOf(it.t);
      seen[k] = (seen[k] || 0) + 1;
      if (seen[k] <= perFamily) out.push(it);
    });
    return out;
  }

  function discountPercent(p) {
    var old = Number(p.o);
    var price = Number(p.p);
    return old > price ? 100 * (old - price) / old : 0;
  }

  function passesQualityGuards(p) {
    return Number(p.p) >= 2 && discountPercent(p) <= 90;
  }

  function sortItems(items, mode) {
    var arr = items.slice();
    if (mode === 'cheap') arr.sort(function (a, b) { return a.p - b.p; });
    else if (mode === 'expensive') arr.sort(function (a, b) { return b.p - a.p; });
    else arr.sort(function (a, b) {
      return discountPercent(b) - discountPercent(a);
    });
    if (mode === 'saving') return capFamilies(arr, 2);
    return arr;
  }

  /* ---------- theme ---------- */
  var root = document.documentElement;
  function applyTheme(t) {
    root.setAttribute('data-theme', t);
    try { localStorage.setItem('theme', t); } catch (e) {}
  }
  (function initTheme() {
    var forced = new URLSearchParams(location.search).get('theme');
    if (forced === 'dark' || forced === 'light') { applyTheme(forced); return; }
    var saved = null;
    try { saved = localStorage.getItem('theme'); } catch (e) {}
    if (saved === 'light' || saved === 'dark') { applyTheme(saved); return; }
    var dark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    applyTheme(dark ? 'dark' : 'light');
  })();
  var themeBtn = document.getElementById('theme-btn');
  if (themeBtn) themeBtn.addEventListener('click', function () {
    applyTheme(root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark');
  });

  /* ---------- helpers ---------- */
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function money(n) {
    var v = Number(n);
    if (!isFinite(v)) return '';
    return '$' + (v >= 100 ? Math.round(v) : v.toFixed(2));
  }
  function normAr(s) {
    return String(s || '')
      .replace(/[\u064B-\u0652\u0670\u0640]/g, '')
      .replace(/[أإآٱ]/g, 'ا')
      .replace(/ى/g, 'ي')
      .replace(/ؤ/g, 'و')
      .replace(/ئ/g, 'ي')
      .replace(/ة/g, 'ه')
      .toLowerCase()
      .trim();
  }

  /* عربي → كلمات إنجليزية بتظهر في أسامي منتجات علي إكسبريس */
  var AR2EN = {
    'موبايل': ['phone', 'mobile'], 'جوال': ['phone', 'mobile'], 'هاتف': ['phone', 'mobile'],
    'تليفون': ['phone', 'mobile'], 'ايفون': ['iphone', 'phone'], 'شاومي': ['xiaomi'], 'سامسونج': ['samsung'],
    'كفر': ['case', 'cover'], 'جراب': ['case', 'cover'], 'شاشه حمايه': ['screen protector', 'glass'],
    'شاحن': ['charger', 'charging'], 'كابل': ['cable', 'cord'], 'وصله': ['cable'],
    'بطاريه': ['battery', 'power bank'], 'باور بانك': ['power bank'],
    'سماعه': ['earphone', 'headphone', 'headset', 'earbuds', 'headphones'],
    'سماعات': ['earphone', 'headphone', 'headset', 'earbuds', 'headphones'],
    'هيدفون': ['headphone', 'headset'], 'ايربودز': ['earbuds', 'airpods'],
    'سبيكر': ['speaker'], 'مكبر صوت': ['speaker'],
    'ساعه': ['watch'], 'ساعات': ['watch'], 'ساعه ذكيه': ['smart watch', 'smartwatch'],
    'سلسله': ['necklace', 'chain'], 'قلاده': ['necklace'], 'خاتم': ['ring'], 'اسواره': ['bracelet'],
    'حلق': ['earring'], 'اقراط': ['earring'], 'مجوهرات': ['jewelry', 'jewellery'],
    'نظاره': ['sunglasses', 'glasses', 'eyewear'], 'نظارات': ['sunglasses', 'glasses', 'eyewear'],
    'لابتوب': ['laptop', 'notebook'], 'كمبيوتر': ['computer', 'pc'], 'تابلت': ['tablet'], 'ايباد': ['tablet', 'ipad'],
    'كيبورد': ['keyboard'], 'ماوس': ['mouse'], 'راوتر': ['router'], 'هارد': ['hard drive', 'ssd'],
    'كاميرا': ['camera'], 'تلفزيون': ['tv', 'television'], 'شاشه': ['monitor', 'display', 'screen'],
    'بروجيكتور': ['projector'], 'درون': ['drone'], 'مايك': ['microphone', 'mic'],
    'فستان': ['dress'], 'فساتين': ['dress', 'dresses'],
    'تيشيرت': ['t-shirt', 'tee', 'tops'], 'تي شيرت': ['t-shirt', 'tee', 'tops'],
    'قميص': ['shirt'], 'بلوزه': ['blouse', 'shirt'], 'هودي': ['hoodie'], 'سويت شيرت': ['sweatshirt', 'hoodie'],
    'بنطلون': ['pants', 'trousers', 'jeans'], 'جينز': ['jeans'], 'شورت': ['shorts'],
    'جاكيت': ['jacket'], 'معطف': ['coat'], 'بالطو': ['coat'], 'بدله': ['suit'],
    'حذاء': ['shoe', 'shoes', 'sneaker', 'sneakers'], 'جزمه': ['shoe', 'shoes', 'boot'],
    'صنادل': ['sandals'], 'شبشب': ['slippers'],
    'شنطه': ['bag', 'handbag'], 'حقيبه': ['bag', 'backpack'], 'محفظه': ['wallet'],
    'ملابس': ['clothing', 'apparel', 'tops', 'dress'],
    'طرحه': ['scarf', 'hijab'], 'قبعه': ['hat', 'cap'], 'كاب': ['cap', 'hat'],
    'منزل': ['home'], 'ديكور': ['decor'], 'مطبخ': ['kitchen'], 'حديقه': ['garden'],
    'سجاده': ['rug', 'carpet'], 'ستاره': ['curtain'], 'وساده': ['pillow', 'cushion'], 'مخده': ['pillow'],
    'سرير': ['bed'], 'مرتبه': ['mattress'], 'كنبه': ['sofa'], 'كرسي': ['chair'], 'ترابيزه': ['table'],
    'لمبه': ['lamp', 'light'], 'اضاءه': ['light', 'lighting'], 'نجفه': ['chandelier', 'light'],
    'ادوات': ['tools', 'tool'], 'منظم': ['storage', 'organizer'], 'علاقه': ['hanger'],
    'رياضه': ['sports', 'fitness', 'gym'], 'جيم': ['gym', 'fitness'], 'دراجه': ['bicycle', 'bike'],
    'تخييم': ['camping', 'tent'], 'خيمه': ['tent'], 'صيد': ['fishing'], 'يوجا': ['yoga'],
    'مكياج': ['makeup', 'cosmetic'], 'عطر': ['perfume', 'fragrance'], 'بخور': ['incense'],
    'عنايه': ['care', 'skincare'], 'بشره': ['skin', 'skincare'], 'شعر': ['hair'], 'استشوار': ['hair dryer'],
    'مكواه شعر': ['hair straightener', 'flat iron'], 'اظافر': ['nail'], 'حلاقه': ['shaver', 'razor', 'trimmer'],
    'فرشاه اسنان': ['toothbrush'], 'صحه': ['health'],
    'اطفال': ['kids', 'baby', 'children'], 'بيبي': ['baby'], 'العاب': ['toy', 'toys', 'game'],
    'لعبه': ['toy', 'game'], 'بلايستيشن': ['playstation'], 'بلاي ستيشن': ['playstation'],
    'سكين': ['knife'], 'شنط سفر': ['luggage', 'suitcase'], 'ساعه رجالي': ['watch', 'men'],
    'ساعه حريمي': ['watch', 'women']
  };

  function expandQuery(q) {
    var nq = normAr(q);
    if (!nq) return { latin: [], ar: [] };
    var words = nq.split(/\s+/).filter(Boolean);
    var latin = [], ar = [];
    var i = 0;
    // جرّب عبارات من كلمتين وبعدين كلمة واحدة
    while (i < words.length) {
      var two = words.slice(i, i + 2).join(' ');
      if (AR2EN[two]) { latin = latin.concat(AR2EN[two]); i += 2; continue; }
      var one = words[i];
      if (AR2EN[one]) { latin = latin.concat(AR2EN[one]); }
      else if (/^[a-z0-9]+$/.test(one)) latin.push(one);
      else ar.push(one);
      i++;
    }
    return { latin: latin, ar: ar };
  }

  /* ---------- data ---------- */
  function getJSON(url) {
    return fetch(url, { cache: 'no-cache' }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    });
  }
  function loadCat(slug) {
    if (state.cache[slug]) return Promise.resolve(state.cache[slug]);
    return getJSON('data/cat-' + slug + '.json').then(function (d) {
      state.cache[slug] = d;
      return d;
    });
  }

  /* ---------- render ---------- */
  function renderChips() {
    var row = document.getElementById('cats-row');
    if (!row || !state.index) return;
    var html = '<a class="chip" href="index.html"' + (state.cat ? '' : ' aria-current="page"') + '>كل المنتجات</a>';
    state.index.categories.forEach(function (c) {
      var on = state.cat === c.slug;
      html += '<a class="chip" href="index.html?cat=' + encodeURIComponent(c.slug) + '"' + (on ? ' aria-current="page"' : '') + '>' + esc(c.name) + '</a>';
    });
    row.innerHTML = html;
  }

  function cardHTML(p) {
    var price = money(p.p);
    var old = p.o && p.o > p.p ? '<span class="old">' + money(p.o) + '</span>' : '';
    return '' +
      '<article class="card">' +
        '<a class="card-media" href="' + esc(p.u) + '" target="_blank" rel="nofollow sponsored noopener" tabindex="-1" aria-hidden="true">' +
          '<img loading="' + (EAGER ? 'eager' : 'lazy') + '" decoding="async" src="' + esc(p.i) + '" alt="" referrerpolicy="no-referrer">' +
        '</a>' +
        '<div class="card-body">' +
          '<h3 class="card-title">' + esc(p.t) + '</h3>' +
          '<div class="price-row"><span class="price">' + price + '</span>' + old + '</div>' +
          '<a class="cta" href="' + esc(p.u) + '" target="_blank" rel="nofollow sponsored noopener"><span class="lbl-full">شوف على علي إكسبريس</span><span class="lbl-short">شوف المنتج</span></a>' +
        '</div>' +
      '</article>';
  }

  function paint(reset) {
    var grid = document.getElementById('grid');
    var more = document.getElementById('more');
    var stateBox = document.getElementById('state');
    var items = sortItems(state.items, state.sort);

    if (!items.length) {
      grid.innerHTML = '';
      stateBox.hidden = false;
      more.hidden = true;
      return;
    }
    stateBox.hidden = true;
    if (reset) state.shown = 0;
    var next = items.slice(state.shown, state.shown + PAGE);
    var html = next.map(cardHTML).join('');
    if (reset) grid.innerHTML = html;
    else grid.insertAdjacentHTML('beforeend', html);
    state.shown += next.length;
    more.hidden = state.shown >= items.length;
    more.textContent = 'عرض المزيد (' + (items.length - state.shown) + ')';
  }

  function setTitle(t) {
    var el = document.getElementById('title');
    if (el) el.textContent = t;
  }
  function setMeta(t) {
    var el = document.getElementById('meta');
    if (el) el.textContent = t;
  }
  function setState(title, text) {
    document.getElementById('state-title').textContent = title;
    document.getElementById('state-text').textContent = text;
  }

  function fmtUpdated(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d)) return '';
    try {
      return d.toLocaleDateString('ar-EG', { day: 'numeric', month: 'long' });
    } catch (e) { return d.toISOString().slice(0, 10); }
  }

  /* ---------- views ---------- */
  function showCategory() {
    var cat = state.index.categories.filter(function (c) { return c.slug === state.cat; })[0];
    var name = cat ? cat.name : 'كل المنتجات';
    setTitle(name);
    document.title = (state.cat ? name + ' — ' : '') + 'عروضك اليومية';
    document.getElementById('hero').hidden = !!state.cat;

    var slugs = state.cat ? [state.cat] : state.index.categories.map(function (c) { return c.slug; });
    if (!slugs.length) { setState('مفيش منتجات متاحة دلوقتي', 'لسه مفيش خلاصة اتسحبت.'); paint(true); return; }

    Promise.all(slugs.map(function (s) { return loadCat(s).catch(function () { return { items: [], updated: null }; }); })).then(function (parts) {
      var seen = {};
      var all = [];
      var newest = null;
      parts.forEach(function (d) {
        (d.items || []).forEach(function (it) {
          if (seen[it.u]) return;
          seen[it.u] = 1;
          all.push(it);
        });
        if (d.updated && (!newest || d.updated > newest)) newest = d.updated;
      });
      all = all.filter(function (it) { return it.p > 0 && it.p <= 200 && passesQualityGuards(it); });
      state.items = all;
      setMeta(all.length ? all.length + ' منتج · تحديث ' + fmtUpdated(newest) : '');
      if (!all.length) setState('مفيش منتجات في القسم ده دلوقتي', 'الخلاصة رجعت فاضية للقسم ده. أول ما ترجع منتجات هتظهر هنا.');
      paint(true);
    }).catch(function () {
      state.items = [];
      setState('مفيش منتجات متاحة دلوقتي', 'مقدرناش نجيب المنتجات المرة دي. جرّب تحديث الصفحة بعد شوية.');
      paint(true);
    });
  }

  function showSearch(q) {
    setTitle('نتيجة البحث: ' + q);
    document.title = 'بحث: ' + q + ' — عروضك اليومية';
    document.getElementById('hero').hidden = true;
    var exp = expandQuery(q);
    var terms = exp.latin.map(function (t) { return t.toLowerCase(); });
    var latinQuery = normAr(q);

    var slugs = state.cat ? [state.cat] : state.index.categories.map(function (c) { return c.slug; });
    Promise.all(slugs.map(function (s) { return loadCat(s).catch(function () { return { items: [] }; }); }))
      .then(function (parts) {
        var all = [];
        parts.forEach(function (p) { all = all.concat(p.items || []); });
        all = all.filter(passesQualityGuards);
        var scored = [];
        all.forEach(function (p) {
          var title = String(p.t || '').toLowerCase();
          var score = 0;
          if (terms.length) {
            var hitAll = true;
            terms.forEach(function (t) { if (title.indexOf(t) !== -1) score += 2; else hitAll = false; });
            if (!hitAll) score = 0;
          }
          if (!score && latinQuery && /^[a-z0-9 ]+$/.test(latinQuery)) {
            if (title.indexOf(latinQuery) !== -1) score = 3;
          }
          if (score > 0) scored.push({ p: p, s: score });
        });
        scored.sort(function (a, b) { return b.s - a.s || a.p.p - b.p.p; });
        state.items = scored.map(function (x) { return x.p; });
        setMeta(state.items.length ? state.items.length + ' نتيجة' : '');
        if (!state.items.length) {
          setState('مفيش نتيجة للبحث ده', 'جرّب كلمة أعم، زي «ساعة» أو «سماعة» أو «فستان»، أو بالإنجليزي زي watch.');
        }
        paint(true);
      });
  }

  /* ---------- boot ---------- */
  function boot() {
    // صفحات الأقسام القديمة تحوّل للمتجر الجديد
    var legacy = document.body.getAttribute('data-category');
    if (legacy) {
      var map = { beauty: 'beauty', home: 'home', phones: 'electronics', sports: 'sports', watches: 'watches', kids: 'apparel', tools: 'home', car: 'electronics' };
      location.replace('index.html' + (map[legacy] ? '?cat=' + map[legacy] : ''));
      return;
    }
    if (!document.getElementById('grid')) return;

    var params = new URLSearchParams(location.search);
    state.cat = params.get('cat') || '';
    state.q = (params.get('q') || '').trim();
    var sortParam = params.get('sort');
    if (sortParam === 'cheap' || sortParam === 'expensive' || sortParam === 'saving') state.sort = sortParam;

    var sortSel = document.getElementById('sort');
    if (sortSel) {
      sortSel.value = state.sort;
      sortSel.addEventListener('change', function () {
        state.sort = sortSel.value;
        var u = new URL(location.href);
        u.searchParams.set('sort', state.sort);
        history.replaceState(null, '', u.toString());
        paint(true);
      });
    }

    var form = document.getElementById('search-form');
    var input = document.getElementById('q');
    if (input && state.q) input.value = state.q;
    if (form) form.addEventListener('submit', function (e) {
      e.preventDefault();
      var v = (input.value || '').trim();
      var url = 'index.html' + (v ? '?q=' + encodeURIComponent(v) : (state.cat ? '?cat=' + encodeURIComponent(state.cat) : ''));
      location.href = url;
    });
    var more = document.getElementById('more');
    if (more) more.addEventListener('click', function () { paint(false); });

    getJSON('data/index.json').then(function (idx) {
      state.index = idx;
      renderChips();
      if (state.q) showSearch(state.q);
      else showCategory();
    }).catch(function () {
      setState('مفيش منتجات متاحة دلوقتي', 'ملف البيانات مش موجود لحد دلوقتي. أول ما الخلاصة تشتغل هتلاقي المنتجات هنا.');
      paint(true);
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
