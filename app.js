/* عروضك اليومية — منطق المتجر */

(function () {
  'use strict';

  var PAGE = 24;
  var EAGER = /(?:^|[?&])eager=1/.test(location.search);
  var state = { index: null, cat: '', q: '', sort: 'saving', items: [], shown: 0, cache: {}, isSearch: false };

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
  function arCount(n, one, two, few, many) {
    if (n === 1) return one;
    if (n === 2) return two;
    if (n >= 3 && n <= 10) return n + ' ' + few;
    return n + ' ' + many;
  }

  function normText(s) {
    var x = String(s == null ? '' : s);
    try { x = x.normalize('NFD'); } catch (e) {}
    x = x.replace(/[\u0300-\u036f\u0610-\u061a\u064b-\u065f\u0670\u06d6-\u06ed\u0640]/g, '')
      .toLowerCase()
      .replace(/[أإآٱ]/g, 'ا')
      .replace(/ى/g, 'ي')
      .replace(/ؤ/g, 'و')
      .replace(/ئ/g, 'ي')
      .replace(/ة/g, 'ه')
      .replace(/[’'`´]/g, '')
      .replace(/[^a-z0-9\u0600-\u06ff]+/g, ' ');
    return x.trim();
  }

  function stemEn(w) {
    if (w.length > 4 && /ies$/.test(w)) return w.slice(0, -3) + 'y';
    if (w.length > 4 && /(ches|shes|sses|xes|zes)$/.test(w)) return w.slice(0, -2);
    if (w.length > 3 && /s$/.test(w) && !/(ss|us|is)$/.test(w)) return w.slice(0, -1);
    return w;
  }

  function arForms(w) {
    var out = [];
    var push = function (v) { if (v && v.length > 1 && out.indexOf(v) === -1) out.push(v); };
    push(w);
    var base = w;
    if (/^ال/.test(base) && base.length > 3) { base = base.slice(2); push(base); }
    if (/^و/.test(base) && base.length > 4) push(base.slice(1));
    var stripped = [];
    if (/ات$/.test(base) && base.length > 4) stripped.push(base.slice(0, -2));
    if (/ين$/.test(base) && base.length > 4) stripped.push(base.slice(0, -2));
    if (/ون$/.test(base) && base.length > 4) stripped.push(base.slice(0, -2));
    if (/ه$/.test(base) && base.length > 3) stripped.push(base.slice(0, -1));
    if (/ي$/.test(base) && base.length > 4) stripped.push(base.slice(0, -1));
    stripped.forEach(function (v) {
      push(v);
      if (/^ال/.test(v) && v.length > 3) push(v.slice(2));
    });
    return out;
  }

  /* عربي → إنجليزي: كل صف [كلمات عربي], [كلمات إنجليزي] — أي كلمة في الإنجليزي تكفي */
  var SEARCH_SYN = [
    /* إلكترونيات */
    [['سماعة', 'سماعات', 'سماعه', 'سماعات اذن', 'هيدفون', 'هيدفونات', 'هيدسيت', 'ايربودز', 'ايربود', 'جراب اذن'], ['headphone', 'earphone', 'earbuds', 'headset', 'airpods']],
    [['شاحن', 'شواحن', 'شاحن موبايل', 'شاحن سريع', 'تشارجر'], ['charger', 'charging', 'adapter']],
    [['باور بانك', 'بطارية', 'بطاريه', 'بطاريات', 'شاحن متنقل'], ['power bank', 'battery', 'powerbank']],
    [['كابل', 'كيبل', 'وصلة', 'وصله', 'وصلات', 'سلك'], ['cable', 'cord', 'wire']],
    [['موبايل', 'جوال', 'هاتف', 'تليفون', 'موبايلات', 'هواتف'], ['phone', 'mobile', 'smartphone', 'cellphone']],
    [['ايفون', 'ابل'], ['iphone', 'apple']],
    [['شاومي', 'موي'], ['xiaomi', 'redmi', 'poco']],
    [['سامسونج'], ['samsung']],
    [['لابتوب', 'لاب توب', 'كمبيوتر محمول', 'نوت بوك'], ['laptop', 'notebook']],
    [['كمبيوتر', 'كومبيوتر', 'بي سي'], ['computer', 'pc']],
    [['تابلت', 'ايباد'], ['tablet', 'ipad']],
    [['كيبورد', 'لوحة مفاتيح'], ['keyboard']],
    [['ماوس', 'ماوسه', 'فارة'], ['mouse']],
    [['شاشة', 'شاشه', 'مونيتور'], ['monitor', 'display', 'screen']],
    [['تلفزيون', 'تليفزيون'], ['tv', 'television']],
    [['كاميرا', 'كاميرات', 'كاميره'], ['camera']],
    [['درون', 'طائرة تصوير'], ['drone']],
    [['بطاقة', 'بطاقه', 'كارت', 'كارت ميموري', 'بطاقة ذاكرة', 'بطاقه ذاكره', 'ميموري', 'ذاكرة', 'ذاكره', 'فلاشة', 'فلاشه'], ['card', 'memory', 'flash', 'sd', 'tf', 'microsd']],
    [['فلاش ديسك', 'فلاشة usb'], ['flash drive', 'usb', 'jump drive']],
    [['كفر', 'جراب', 'غطاء موبايل', 'كفرات'], ['case', 'cover']],
    [['شاشة حماية', 'شاشه حمايه', 'زجاج حماية'], ['screen protector', 'tempered glass']],
    [['سبيكر', 'مكبر صوت', 'مكبرات', 'سماعة خارجية'], ['speaker']],
    [['مايك', 'ميكروفون'], ['microphone', 'mic']],
    [['راوتر', 'راوتر واي فاي'], ['router']],
    [['هارد', 'هارد ديسك', 'اس اس دي'], ['hard drive', 'ssd', 'storage']],
    [['بروجيكتور', 'بروجكتر', 'جهاز عرض'], ['projector']],
    [['بلايستيشن', 'بلاي ستيشن', 'سوني'], ['playstation', 'console']],
    [['مروحة', 'مروحه'], ['fan', 'cooling']],
    /* أزياء */
    [['تيشيرت', 'تيشيرتات', 'تي شيرت', 'تشيرت', 'تيشرت'], ['t shirt', 'tee', 'tshirt']],
    [['قميص', 'قمصان', 'قميص رجالي', 'قميص حريمي'], ['shirt']],
    [['بلوزة', 'بلوزه', 'بلوزات', 'بلوز'], ['blouse', 'shirt']],
    [['توب', 'توبس'], ['top', 'tops']],
    [['فستان', 'فساتين'], ['dress', 'dresses']],
    [['هودي', 'هودى', 'سويت شيرت'], ['hoodie', 'sweatshirt']],
    [['جاكيت', 'جاكت', 'معطف', 'بالطو'], ['jacket', 'coat']],
    [['بنطلون', 'بنطالون', 'بنطلونات'], ['pants', 'trousers']],
    [['جينز', 'جينزات'], ['jeans', 'denim']],
    [['شورت', 'شورتات'], ['shorts']],
    [['بدلة', 'بدله', 'طقم رسمي'], ['suit', 'uniform']],
    [['بولو', 'قميص بولو'], ['polo']],
    [['فيست', 'تانك توب', 'مشد', 'كورسيه'], ['vest', 'tank top', 'singlet']],
    [['ملابس', 'هدوم', 'لبس'], ['clothing', 'apparel', 'wear']],
    [['رجالي'], ['men', 'mens', 'man']],
    [['نسائي', 'حريمي'], ['women', 'womens', 'woman', 'female']],
    [['اطفال', 'بيبي', 'ولادي', 'بناتي'], ['kids', 'baby', 'children', 'child']],
    [['حذاء', 'احذية', 'جزمة', 'جزمه', 'كوتشي', 'سنيكرز'], ['shoe', 'shoes', 'sneaker', 'sneakers', 'footwear']],
    [['صندل', 'صنادل', 'شبشب', 'شباشب'], ['sandals', 'slippers']],
    [['شنطة', 'شنطه', 'حقيبة', 'حقيبه', 'شنط', 'حقائب', 'جزدان'], ['bag', 'handbag', 'backpack', 'tote', 'duffle', 'duffel', 'luggage']],
    [['محفظة', 'محفظه', 'بورتفوي'], ['wallet', 'purse']],
    [['شنطة سفر', 'شنطه سفر', 'حقيبة سفر', 'ترولي'], ['luggage', 'suitcase', 'weekender', 'duffle']],
    [['كاب', 'قبعة', 'قبعه', 'طاقية'], ['cap', 'hat']],
    [['طرحة', 'حجاب', 'شال', 'ايشارب'], ['scarf', 'hijab', 'shawl']],
    [['جوارب', 'شرابات', 'شراب'], ['socks', 'sock']],
    [['حزام', 'احزمة'], ['belt']],
    [['نظارة', 'نظارات', 'سن جلاس'], ['glasses', 'sunglasses', 'eyewear']],
    /* منزل ومطبخ */
    [['حلة', 'حله', 'حلل', 'كسرولة', 'كسروله', 'طنجرة'], ['pot', 'saucepan', 'cookware', 'pan']],
    [['مقلاة', 'مقلاية', 'طاسة', 'طاسه'], ['frying pan', 'skillet', 'pan']],
    [['كوب', 'كوباية', 'مج', 'اكواب', 'مجات'], ['mug', 'cup', 'tumbler', 'glass']],
    [['ترمس', 'كوب حراري'], ['tumbler', 'thermos', 'vacuum cup']],
    [['طبق', 'اطباق', 'صحن', 'صحون'], ['plate', 'dish', 'bowl']],
    [['شوكة', 'سكينة', 'معلقة', 'شوك وسكاكين', 'ادوات مائدة', 'طقم مائدة'], ['fork', 'knife', 'spoon', 'flatware', 'cutlery', 'silverware']],
    [['مطحنة', 'مطحنه', 'توابل', 'فلفل'], ['grinder', 'mill', 'pepper', 'salt']],
    [['مصفاة', 'مصفاه', 'صفاية'], ['strainer', 'colander']],
    [['عصارة', 'عصاره', 'خلاط', 'عصارة فواكه'], ['juicer', 'juice', 'blender']],
    [['ميزان', 'ميزان مطبخ'], ['scale']],
    [['ترمومتر', 'ميزان حرارة', 'ثرمومتر'], ['thermometer', 'temperature']],
    [['صينية', 'صينيه', 'قوالب'], ['pan', 'tray', 'mold', 'mould']],
    [['مفرش', 'مفارش', 'سفرة', 'مفرش سفرة'], ['placemat', 'mat', 'coaster', 'doily']],
    [['سجادة', 'سجاده', 'سجاد', 'موكيت'], ['rug', 'carpet']],
    [['ستارة', 'ستائر'], ['curtain']],
    [['وسادة', 'وساده', 'مخدة', 'مخده', 'كوشة'], ['pillow', 'cushion']],
    [['مرتبة', 'مرتبه', 'سرير'], ['mattress', 'bed']],
    [['كنبة', 'كنبه', 'صالون'], ['sofa', 'couch']],
    [['كرسي', 'كراسي'], ['chair', 'stool']],
    [['ترابيزة', 'ترابيزه', 'طاولة', 'طاوله', 'مكتب'], ['table', 'desk']],
    [['لمبة', 'لمبه', 'اضاءة', 'اضاءه', 'نجفة', 'اباجورة'], ['lamp', 'light', 'lighting']],
    [['ديكور', 'زينة', 'ديكورات'], ['decor', 'decoration', 'ornament']],
    [['شيشة', 'شيشه', 'اركيلة'], ['hookah', 'shisha']],
    [['منظم', 'منظمات', 'علاقة', 'علاقه', 'تخزين'], ['storage', 'organizer', 'hanger']],
    [['ادوات', 'عدة', 'عدة يدوية', 'شنيور'], ['tool', 'tools', 'drill']],
    [['سكين', 'سكاكين', 'ساطور'], ['knife', 'knives']],
    [['زجاجة', 'زجاجه', 'بولة', 'بوله', 'علبة', 'علبه'], ['bottle', 'jar', 'container']],
    [['قلاية', 'قلاية هوائية', 'اير فراير'], ['fryer']],
    /* رياضة */
    [['رياضة', 'رياضه', 'جيم', 'فتنس', 'لياقة', 'لياقه'], ['sport', 'sports', 'fitness', 'gym', 'workout', 'training']],
    [['جري', 'ركض', 'ماراثون'], ['running', 'run', 'marathon', 'jogging']],
    [['كورة', 'كرة سلة', 'كورة قدم', 'بسكتبول'], ['basketball', 'football', 'soccer', 'jersey']],
    [['دراجة', 'دراجه', 'عجلة', 'بسكليت'], ['bicycle', 'bike', 'cycling', 'cycle']],
    [['يوجا'], ['yoga']],
    [['تخييم', 'خيمة', 'خيمه', 'كامبينج'], ['camping', 'tent', 'hiking']],
    [['صيد', 'سمك'], ['fishing']],
    [['طاقة شمسية', 'طاقه شمسيه', 'الواح شمسية', 'لوح شمسي', 'سولار'], ['solar', 'panel']],
    /* جمال وعناية */
    [['مكواة شعر', 'مكواه شعر', 'مكواة', 'مكواه', 'سيشوار', 'استشوار', 'بيبي ليس'], ['straightener', 'curling', 'iron', 'hair dryer']],
    [['كيرلي', 'تجعيد'], ['curling', 'curler']],
    [['فرشاة شعر', 'فرشاة', 'فرش', 'مشط'], ['brush', 'comb']],
    [['مكياج', 'ميك اب'], ['makeup', 'cosmetic']],
    [['فرش مكياج', 'فرشاة مكياج'], ['makeup brush', 'brush set']],
    [['باليت', 'ظلال عيون'], ['palette', 'eyeshadow']],
    [['كريم', 'مرطب', 'لوشن'], ['cream', 'lotion', 'moisturizer']],
    [['عطر', 'برفان', 'برفوم', 'عطور'], ['perfume', 'fragrance', 'cologne']],
    [['بخور', 'عود'], ['incense', 'oud']],
    [['شامبو', 'بلسم'], ['shampoo', 'conditioner']],
    [['شعر'], ['hair']],
    [['بشرة', 'بشره', 'سكين كير'], ['skin', 'skincare', 'face']],
    [['اظافر', 'مانيكير'], ['nail', 'manicure']],
    [['حلاقة', 'حلاقه', 'ماكينة حلاقة', 'موس', 'دقن'], ['shaving', 'shaver', 'razor', 'beard', 'trimmer']],
    [['فرشاة اسنان', 'اسنان', 'معجون'], ['toothbrush', 'tooth', 'dental']],
    [['صابون', 'غسول'], ['soap', 'cleanser', 'wash']],
    [['مزيل عرق', 'ديودرانت'], ['deodorant', 'antiperspirant']],
    [['واقي شمس', 'صن بلوك'], ['sunscreen', 'sunblock', 'spf']],
    /* ساعات ومجوهرات وألعاب */
    [['ساعة', 'ساعه', 'ساعات', 'ساعة يد', 'ساعة ذكية'], ['watch', 'clock']],
    [['سلسلة', 'سلسله', 'قلادة', 'قلاده'], ['necklace', 'chain', 'pendant']],
    [['خاتم', 'خواتم', 'دبلة'], ['ring']],
    [['اسورة', 'اسوره', 'غوايش', 'انسيال'], ['bracelet', 'bangle']],
    [['حلق', 'اقراط', 'حلقان'], ['earring', 'earrings']],
    [['مجوهرات', 'ذهب', 'فضة'], ['jewelry', 'jewellery', 'gold', 'silver']],
    [['لعبة', 'لعبه', 'العاب'], ['toy', 'toys', 'game', 'puzzle']],
    [['هدية', 'هدايا', 'جيفت'], ['gift', 'present']],
    [['كريسماس', 'عيد الميلاد', 'عيد ميلاد'], ['christmas', 'xmas', 'holiday', 'birthday']],
    [['هالوين'], ['halloween']],
    /* صفات عامة */
    [['رخيص', 'ارخص'], ['cheap', 'budget']],
    [['جديد', 'جديدة', 'احدث'], ['new', 'latest']],
    [['اصلي', 'اوريجنال'], ['original', 'genuine']],
    [['صغير', 'ميني'], ['mini', 'small', 'portable']],
    [['كبير', 'جامبو'], ['large', 'big', 'jumbo']],
    [['معدن', 'ستانلس', 'استانلس'], ['stainless', 'metal', 'steel']],
    [['زجاج', 'كريستال'], ['glass', 'crystal']],
    [['خشب', 'خشبي'], ['wood', 'wooden']],
    [['قطن', 'قطني'], ['cotton']],
    [['جلد', 'جلدي'], ['leather', 'pu']],
    [['حراري', 'عازل'], ['insulated', 'thermal', 'vacuum']],
    [['لاسلكي', 'بلوتوث'], ['wireless', 'bluetooth']],
    [['قابل للشحن'], ['rechargeable', 'usb']]
  ];

  /* كلمات إنجليزي مكتوبة ورا بعضها أو مختصرة */
  var LATIN_SYN = {
    'tshirt': 't shirt', 'tshirts': 't shirt', 'tshrit': 't shirt', 'tshart': 't shirt',
    'smartwatch': 'smart watch', 'powerbank': 'power bank', 'powerbanks': 'power bank',
    'sunglass': 'sunglasses', 'eyeglass': 'glasses', 'hairdryer': 'hair dryer',
    'straightner': 'straightener', 'earbud': 'earbuds', 'airpod': 'airpods',
    'dumbell': 'dumbbell', 'waterbottle': 'water bottle', 'phonecase': 'phone case'
  };

  var SEARCH_SYN_IDX = (function () {
    var idx = {};
    SEARCH_SYN.forEach(function (row) {
      var lat = row[1].map(function (p) { return normText(p); });
      row[0].forEach(function (ar) {
        var k = normText(ar);
        if (!k) return;
        if (!idx[k]) idx[k] = [];
        lat.forEach(function (l) { if (l && idx[k].indexOf(l) === -1) idx[k].push(l); });
      });
    });
    return idx;
  })();

  var SUGGEST_WORDS = ['بطاقة ذاكرة', 'بلوزة', 'تيشيرت', 'كوب', 'شنطة', 'مقلاة', 'مكواة شعر', 'سماعة', 'ساعة'];

  function phrasesOf(list) {
    return list.map(function (p) { return p.split(' ').filter(Boolean); });
  }

  function expandToken(tok) {
    if (/^[a-z0-9]+$/.test(tok)) {
      var alias = LATIN_SYN[tok];
      return { raw: tok, latin: true, alts: alias ? phrasesOf([normText(alias)]) : [[tok]] };
    }
    var alts = [];
    arForms(tok).forEach(function (f) {
      var hit = SEARCH_SYN_IDX[f];
      if (!hit) return;
      phrasesOf(hit).forEach(function (words) {
        if (!words.length) return;
        var dup = alts.some(function (w) { return w.join(' ') === words.join(' '); });
        if (!dup) alts.push(words);
      });
    });
    return { raw: tok, latin: false, alts: alts };
  }

  /* عبارات عربي من كلمتين/تلاتة تتطابق كوحدة واحدة قبل تقسيمها */
  function buildTerms(toks) {
    var terms = [];
    var i = 0;
    while (i < toks.length) {
      var took = false;
      for (var n = 3; n >= 2 && !took; n--) {
        if (i + n > toks.length) continue;
        var phrase = toks.slice(i, i + n).join(' ');
        if (/^[a-z0-9 ]+$/.test(phrase)) continue;
        var hit = SEARCH_SYN_IDX[phrase];
        if (hit) {
          terms.push({ raw: phrase, latin: false, alts: phrasesOf(hit) });
          i += n;
          took = true;
        }
      }
      if (!took) { terms.push(expandToken(toks[i])); i++; }
    }
    return terms;
  }

  function tokHit(qt, titleToks, titleStems, qStem) {
    var qs = qStem || stemEn(qt);
    for (var i = 0; i < titleToks.length; i++) {
      var tt = titleToks[i];
      if (tt === qt) return true;
      if (titleStems[i] === qs) return true;
      if (qt.length >= 3 && tt.indexOf(qt) === 0 && tt.length - qt.length <= 3) return true;
      if (tt.length >= 3 && qt.indexOf(tt) === 0) {
        var tail = qt.slice(tt.length);
        if (tail === 's' || tail === 'es' || tail === 'e' || tail === 'y' || tail === 'ies') return true;
      }
    }
    return false;
  }

  function matchTerms(items, terms) {
    var scored = [];
    items.forEach(function (p) {
      var titleNorm = normText(p.t);
      var titleToks = titleNorm.split(' ').filter(Boolean);
      var titleStems = titleToks.map(stemEn);
      var matched = 0;
      var score = 0;
      terms.forEach(function (ex) {
        var ok = false;
        if (ex.alts.length) {
          ok = ex.alts.some(function (words) {
            for (var i = 0; i < words.length; i++) {
              if (!tokHit(words[i], titleToks, titleStems)) return false;
            }
            return true;
          });
        }
        if (!ok) ok = tokHit(ex.raw, titleToks, titleStems);
        if (ok) { matched++; score += 10; }
      });
      if (!score) return;
      if ((' ' + titleNorm + ' ').indexOf(' ' + terms.map(function (t) { return t.raw; }).join(' ') + ' ') !== -1) score += 15;
      if (matched === terms.length) score += 25;
      scored.push({ p: p, s: score, m: matched, d: discountPercent(p) });
    });
    return scored;
  }

  function searchItems(items, q) {
    var nq = normText(q);
    var toks = nq ? nq.split(' ').filter(Boolean) : [];
    var pool = items.filter(passesQualityGuards);
    if (!toks.length) return { items: pool, partial: false, tokens: 0, query: '' };

    var terms = buildTerms(toks);
    var scored = matchTerms(pool, terms);
    var strict = scored.filter(function (x) { return x.m === terms.length; });
    var list = strict;
    var partial = false;

    /* مفيش تطابق كامل: نرجّع نتايج الكلمة الأساسية (أول كلمة) ونقول إنها قريبة */
    if (!list.length && terms.length > 1) {
      var head = [expandToken(toks[0])];
      if (SEARCH_SYN_IDX[toks[0]]) head = [{ raw: toks[0], latin: false, alts: phrasesOf(SEARCH_SYN_IDX[toks[0]]) }];
      var headScored = matchTerms(pool, head).filter(function (x) { return x.m === 1; });
      if (headScored.length) { list = headScored; partial = true; }
    }

    list.sort(function (a, b) { return b.s - a.s || b.d - a.d || a.p.p - b.p.p; });
    return { items: list.map(function (x) { return x.p; }), partial: partial, tokens: terms.length, query: nq };
  }

  function suggestWords(items) {
    var out = [];
    for (var i = 0; i < SUGGEST_WORDS.length && out.length < 4; i++) {
      var r = searchItems(items, SUGGEST_WORDS[i]);
      if (r.items.length >= 2) out.push(SUGGEST_WORDS[i]);
    }
    return out;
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
    var items = state.isSearch && state.sort === 'saving' ? state.items : sortItems(state.items, state.sort);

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
      setMeta(all.length ? arCount(all.length, 'منتج واحد', 'منتجين', 'منتجات', 'منتج') + ' · تحديث ' + fmtUpdated(newest) : '');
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
    state.isSearch = true;

    /* البحث في كل المنتجات، مش في القسم اللي المستخدم واقف فيه بس */
    var slugs = state.index.categories.map(function (c) { return c.slug; });
    Promise.all(slugs.map(function (s) { return loadCat(s).catch(function () { return { items: [] }; }); }))
      .then(function (parts) {
        var seen = {};
        var all = [];
        parts.forEach(function (p) {
          (p.items || []).forEach(function (it) {
            if (!it || !it.u || seen[it.u]) return;
            seen[it.u] = 1;
            all.push(it);
          });
        });
        var res = searchItems(all, q);
        state.items = res.items;
        var resWord = arCount(state.items.length, 'نتيجة واحدة', 'نتيجتين', 'نتائج', 'نتيجة');
        if (res.partial) setMeta(resWord + ' قريبة من «' + q + '»');
        else setMeta(state.items.length ? resWord : '');
        if (!state.items.length) {
          var sug = suggestWords(all);
          setState('مفيش نتيجة للبحث ده',
            'مفيش حاجة اسمها «' + q + '» في المنتجات المتاحة دلوقتي.' +
            (sug.length ? ' جرّب: ' + sug.map(function (s) { return '«' + s + '»'; }).join(' أو ') + '.' : ''));
        }
        paint(true);
      })
      .catch(function () {
        state.items = [];
        setState('مفيش منتجات متاحة دلوقتي', 'مقدرناش نجيب المنتجات المرة دي. جرّب تحديث الصفحة بعد شوية.');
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
