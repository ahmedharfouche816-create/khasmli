/* عروضك اليومية — منطق المتجر */

(function () {
  'use strict';

  var PAGE = 24;
  var EAGER = /(?:^|[?&])eager=1/.test(location.search);
  var state = {
    index: null,
    cat: '',
    q: '',
    sort: 'saving',
    fType: '',
    fPrice: '',
    fDisc: '',
    mode: 'browse',
    items: [],
    shown: 0,
    cursors: [],
    seen: {},
    cache: {},
    searchCache: {},
    partial: false,
    loading: false,
    exhausted: false,
    pending: [],
    lastTypes: [],
    remote: true,
    rpage: 0,
    savedSet: false
  };

  /* ---------- أدوات ---------- */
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
  function discountPercent(p) {
    var old = Number(p.o);
    var price = Number(p.p);
    return old > price ? 100 * (old - price) / old : 0;
  }
  function passesQualityGuards(p) {
    return Number(p.p) >= 2 && discountPercent(p) <= 90;
  }
  function fromRow(r) {
    return { t: r[0], p: r[1], o: r[2], u: r[3], i: r[4], y: r[5] };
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

  /* ---------- تحميل البيانات ---------- */
  function getJSON(url) {
    return fetch(url, { cache: 'no-cache' }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    });
  }
  function loadJSON(url) {
    if (!state.cache[url]) {
      state.cache[url] = getJSON(url).catch(function (e) {
        delete state.cache[url];
        throw e;
      });
    }
    return state.cache[url];
  }
  function catMeta(slug) {
    var list = (state.index && state.index.categories) || [];
    for (var i = 0; i < list.length; i++) if (list[i].slug === slug) return list[i];
    return null;
  }
  function activeSlugs() {
    if (state.cat) return [state.cat];
    return ((state.index && state.index.categories) || []).map(function (c) { return c.slug; });
  }
  function hasFilters() {
    return !!(state.q || state.fType || state.fPrice || state.fDisc);
  }

  /* ---------- وضع التصفح: دمج الأقسام بالخصم ---------- */
  function initCursors() {
    state.cursors = activeSlugs().map(function (slug) {
      var meta = catMeta(slug);
      return { slug: slug, page: 1, chunks: meta ? meta.chunks : 1, items: [], i: 0, done: false };
    });
  }
  function ensureHead(cur) {
    if (cur.i < cur.items.length) return Promise.resolve();
    if (cur.done) return Promise.resolve();
    if (cur.page > cur.chunks) { cur.done = true; return Promise.resolve(); }
    var url = 'data/feed-' + cur.slug + '-' + cur.page + '.json';
    return loadJSON(url).then(function (d) {
      cur.items = d.items || [];
      cur.i = 0;
      cur.page++;
      if (!cur.items.length) cur.done = true;
    }).catch(function () {
      /* توافق مؤقت: لو الداتا القديمة لسه موجودة */
      if (cur.legacyTried) { cur.done = true; return; }
      cur.legacyTried = true;
      return loadJSON('data/cat-' + cur.slug + '.json').then(function (d) {
        cur.items = (d.items || []).map(function (it) { return { t: it.t, p: it.p, o: it.o, i: it.i, u: it.u, y: 0 }; });
        cur.i = 0;
        cur.page = cur.chunks + 1;
        if (!cur.items.length) cur.done = true;
      }).catch(function () { cur.done = true; });
    });
  }
  function pull(n) {
    var out = [];
    function step() {
      if (out.length >= n) return Promise.resolve(out);
      return Promise.all(state.cursors.map(ensureHead)).then(function () {
        var best = null, bestCur = null;
        state.cursors.forEach(function (c) {
          var h = c.items[c.i];
          if (!h) return;
          if (!best || discountPercent(h) > discountPercent(best)) { best = h; bestCur = c; }
        });
        if (!best) return out;
        bestCur.i++;
        if (!state.seen[best.u]) { state.seen[best.u] = 1; out.push(best); }
        return step();
      });
    }
    return step();
  }

  /* ---------- وضع القائمة: فلترة وبحث على الكتالوج كله ---------- */
  /* فهرس البحث: عنوان وسعر ونوع بس (صغير)، وبيانات العرض بتتجاب للمعروض فقط */
  function loadIdxRows() {
    var slugs = activeSlugs();
    return Promise.all(slugs.map(function (slug) {
      if (state.searchCache[slug]) return state.searchCache[slug];
      var meta = catMeta(slug);
      var url = meta && meta.idx ? meta.idx : ('data/idx-' + slug + '.json');
      return loadJSON(url).then(function (d) {
        var rows = (d.items || []).map(function (r, i) {
          return { t: r[0], p: r[1], o: r[2], y: r[3], _s: slug, _i: i };
        });
        state.searchCache[slug] = rows;
        return rows;
      }).catch(function () {
        return loadJSON('data/cat-' + slug + '.json').then(function (d) {
          var rows = (d.items || []).map(function (it, i) {
            return { t: it.t, p: it.p, o: it.o, y: 0, u: it.u, i: it.i, _s: slug, _i: i };
          });
          state.searchCache[slug] = rows;
          return rows;
        }).catch(function () { state.searchCache[slug] = []; return []; });
      });
    })).then(function (parts) {
      var all = [];
      parts.forEach(function (p) { p.forEach(function (it) { all.push(it); }); });
      return all;
    });
  }

  /* بنجيب اللينك والصورة للعناصر اللي هتتعرض بس، من صفحات القسم */
  function hydrate(items) {
    var need = {};
    items.forEach(function (it) {
      if (it.u && it.i) return;
      var meta = catMeta(it._s) || {};
      var size = meta.chunkSize || 80;
      var page = Math.floor(it._i / size) + 1;
      var key = it._s + '-' + page;
      if (!need[key]) need[key] = { slug: it._s, page: page, size: size, items: [] };
      need[key].items.push(it);
    });
    var keys = Object.keys(need);
    if (!keys.length) return Promise.resolve(items);
    return Promise.all(keys.map(function (k) {
      var grp = need[k];
      return loadJSON('data/feed-' + grp.slug + '-' + grp.page + '.json').then(function (d) {
        var list = d.items || [];
        grp.items.forEach(function (it) {
          var full = list[it._i % grp.size];
          if (full) { it.u = full.u; it.i = full.i; }
        });
      }).catch(function () {});
    })).then(function () { return items; });
  }

  function priceMatch(it) {
    var p = Number(it.p);
    if (state.fPrice === '0-5') return p < 5;
    if (state.fPrice === '5-10') return p >= 5 && p < 10;
    if (state.fPrice === '10-20') return p >= 10 && p < 20;
    if (state.fPrice === '20+') return p >= 20;
    return true;
  }
  function discMatch(it) {
    return state.fDisc ? discountPercent(it) >= Number(state.fDisc) : true;
  }
  function typeMatch(it) {
    return state.fType === '' ? true : String(it.y) === String(state.fType);
  }
  function sortList(items) {
    if (state.sort === 'cheap') items.sort(function (a, b) { return a.p - b.p; });
    else if (state.sort === 'expensive') items.sort(function (a, b) { return b.p - a.p; });
    else items.sort(function (a, b) { return discountPercent(b) - discountPercent(a); });
    return items;
  }

  function buildList() {
    return loadIdxRows().then(function (all) {
      var base = all.filter(passesQualityGuards);
      state.searchCacheAll = base;
      var res = state.q ? searchItems(base, state.q) : { items: base, partial: false };
      state.partial = !!res.partial;
      var items = res.items.filter(function (it) {
        return priceMatch(it) && discMatch(it) && typeMatch(it);
      });
      if (state.sort !== 'saving' || !state.q) sortList(items);
      state.items = items;
    });
  }

  /* ---------- عرض ---------- */
  function renderChips() {
    var row = document.getElementById('cats-row');
    if (!row || !state.index) return;
    var html = '<a class="chip" href="' + linkWith({ cat: '' }) + '"' + (state.cat ? '' : ' aria-current="page"') + '>كل المنتجات</a>';
    state.index.categories.forEach(function (c) {
      var on = state.cat === c.slug;
      html += '<a class="chip" href="' + linkWith({ cat: c.slug }) + '"' + (on ? ' aria-current="page"' : '') + '>' +
        esc(c.name) + '</a>';
    });
    row.innerHTML = html;
  }

  function renderFilters() {
    var typeSel = document.getElementById('f-type');
    if (!typeSel || !state.index) return;
    var types = state.index.types || [];
    var html = '<option value="">كل الأنواع</option>';
    types.forEach(function (t) {
      html += '<option value="' + t.y + '">' + esc(t.name) + ' (' + t.count + ')</option>';
    });
    typeSel.innerHTML = html;
    typeSel.value = state.fType;
    var priceSel = document.getElementById('f-price');
    if (priceSel) priceSel.value = state.fPrice;
    var discSel = document.getElementById('f-disc');
    if (discSel) discSel.value = state.fDisc;
    var sortSel = document.getElementById('sort');
    if (sortSel) sortSel.value = state.sort;
  }

  function cardHTML(p, eager) {
    var price = money(p.p);
    var d = Math.round(discountPercent(p));
    var badge = d >= 5 ? '<span class="badge">-' + d + '%</span>' : '';
    var old = p.o && p.o > p.p ? '<span class="old">' + money(p.o) + '</span>' : '';
    return '' +
      '<article class="card" data-y="' + esc(String(p.y || 0)) + '">' +
        '<a class="card-media" href="' + esc(p.u) + '" target="_blank" rel="nofollow sponsored noopener" tabindex="-1" aria-hidden="true">' +
          '<img loading="' + ((EAGER || eager) ? 'eager' : 'lazy') + '" decoding="async" src="' + esc(p.i) + '" alt="" referrerpolicy="no-referrer">' +
          badge +
        '</a>' +
        '<div class="card-body">' +
          '<h3 class="card-title">' + esc(p.t) + '</h3>' +
          '<div class="price-row"><span class="price">' + price + '</span>' + old + '</div>' +
          '<a class="cta" href="' + esc(p.u) + '" target="_blank" rel="nofollow sponsored noopener"><span class="lbl-full">شوف على علي إكسبريس</span><span class="lbl-short">شوف المنتج</span></a>' +
        '</div>' +
      '</article>';
  }

  function gridEl() { return document.getElementById('grid'); }
  function moreEl() { return document.getElementById('more'); }
  function stateBox() { return document.getElementById('state'); }

  function appendCards(list) {
    var grid = gridEl();
    if (!grid || !list.length) return;
    var eagerLeft = 8 - state.shown;   /* أول 8 صور تتحمّل فورًا */
    var html = list.map(function (it, i) { return cardHTML(it, i < eagerLeft); }).join('');
    grid.insertAdjacentHTML('beforeend', html);
    state.shown += list.length;
  }

  /* ممنوع أكتر من كرتين ورا بعض من نفس النوع، مع الحفاظ على ترتيب الخصم */
  function pickInterleaved(pool, n, lastTypes) {
    var out = [];
    var rest = pool.slice();
    var last = lastTypes.slice();
    while (out.length < n && rest.length) {
      var pick = -1;
      for (var i = 0; i < rest.length; i++) {
        var t = rest[i].y;
        if (last.length >= 2 && last[last.length - 1] === t && last[last.length - 2] === t) continue;
        pick = i;
        break;
      }
      if (pick === -1) pick = 0;
      var it = rest.splice(pick, 1)[0];
      out.push(it);
      last.push(it.y);
      if (last.length > 2) last.shift();
    }
    return { out: out, rest: rest, last: last };
  }

  function updateMore() {
    var more = moreEl();
    if (!more) return;
    var left = state.pending.length;
    more.hidden = state.exhausted && left === 0;
    more.textContent = state.mode === 'browse' ? 'عرض المزيد' : ('عرض المزيد' + (left ? ' (' + left + ')' : ''));
  }

  /* أول شاشة: ملف صغير فيه أول منتجات الموقع بالخصم */
  function primeFirstScreen() {
    return loadJSON('data/top.json').then(function (d) {
      var list = (d.items || []).filter(function (it) {
        return passesQualityGuards(it) && (!state.cat || it.c === state.cat);
      });
      list.forEach(function (it) {
        if (state.seen[it.u]) return;
        state.seen[it.u] = 1;
        state.pending.push(it);
      });
    }).catch(function () {});
  }

  function fillPending(min) {
    if (state.pending.length >= min) return Promise.resolve();
    if (state.mode !== 'browse') return Promise.resolve();
    return pull(min - state.pending.length + 12).then(function (list) {
      list.forEach(function (it) { state.pending.push(it); });
    });
  }

  /* ---------- وضع السيرفر: البحث والتصفح من الوركر، ومعاه نسخة محفوظة ---------- */
  var WORKER = 'https://khasmli.ahmedharfouche816.workers.dev';

  function typeIndexMap() {
    if (state._tmap) return state._tmap;
    var m = {};
    ((state.index && state.index.types) || []).forEach(function (t) { m[t.name] = t.y; });
    state._tmap = m;
    return m;
  }

  function mapRemote(r) {
    var tm = typeIndexMap();
    return { t: r.t, p: r.p, o: r.o, i: r.i, u: r.u, c: r.c, _id: r.id,
             y: (tm[r.ty] !== undefined ? tm[r.ty] : 0) };
  }

  function workerURL(path, params) {
    var parts = [];
    Object.keys(params).forEach(function (k) {
      var val = params[k];
      if (val === '' || val === null || val === undefined) return;
      parts.push(k + '=' + encodeURIComponent(val));
    });
    return WORKER + path + (parts.length ? '?' + parts.join('&') : '');
  }

  /* بنحوّل الاستعلام العربي لمصطلحات إنجليزي، لأن عناوين المنتجات إنجليزي */
  function remoteTerms(q) {
    var toks = normText(q).split(' ').filter(Boolean).slice(0, 4);
    var out = [];
    toks.forEach(function (t) {
      var alts = (typeof SEARCH_SYN_IDX !== 'undefined' && SEARCH_SYN_IDX[t]) || [];
      if (alts.length) { alts.slice(0, 4).forEach(function (a) { out.push(a); }); }
      else out.push(t);
    });
    return out.slice(0, 8);
  }

  function remoteLoad(reset) {
    if (reset) { state.rpage = 0; state.exhausted = false; }
    var path = state.q ? '/search' : '/browse';
    var qs = ['page=' + state.rpage];
    if (state.cat) qs.push('cat=' + encodeURIComponent(state.cat));
    if (state.fType) qs.push('type=' + encodeURIComponent(state.fType));
    if (state.sort === 'cheap') qs.push('sort=price');
    if (state.q) {
      remoteTerms(state.q).forEach(function (t) { qs.push('q=' + encodeURIComponent(t)); });
    }
    return fetch(WORKER + path + '?' + qs.join('&'), { cache: 'no-store' }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }).then(function (d) {
      var raw = d.products || [];
      state.rpage++;
      if (raw.length < PAGE) state.exhausted = true;
      return raw.map(mapRemote).filter(function (it) { return priceMatch(it) && discMatch(it); });
    });
  }

  /* لما الوركر ما يردش: بنعرض نسخة محفوظة جوه الموقع نفسه */
  function useSavedSet() {
    state.remote = false;
    state.savedSet = true;
    setMeta('نسخة محفوظة');
    return loadJSON('data/featured.json').then(function (d) {
      var q = (state.q || '').toLowerCase();
      var items = (d.items || []).filter(function (it) {
        if (state.cat && it.c !== state.cat) return false;
        if (!priceMatch(it) || !discMatch(it)) return false;
        if (q && String(it.t).toLowerCase().indexOf(q) < 0) return false;
        return true;
      });
      state._saved = items;
      var grid = gridEl();
      if (grid) grid.innerHTML = '';
      state.shown = 0;
      state.exhausted = items.length <= PAGE;
      appendCards(items.slice(0, PAGE));
      var sb = stateBox();
      if (sb) sb.hidden = state.shown > 0;
      if (!state.shown) showEmpty();
      updateMore();
    }).catch(function () { showEmpty(); });
  }

  function renderRemote(reset) {
    if (state.savedSet) {
      if (!reset) {
        var next = state._saved.slice(state.shown, state.shown + PAGE);
        appendCards(next);
        state.exhausted = state.shown >= state._saved.length;
        updateMore();
        return Promise.resolve();
      }
      return useSavedSet();
    }
    if (state.loading) return Promise.resolve();
    state.loading = true;
    if (reset) {
      state.shown = 0;
      var g = gridEl();
      if (g) g.innerHTML = '';
    }
    return remoteLoad(reset).then(function (list) {
      state.loading = false;
      appendCards(list);
      var sb = stateBox();
      if (sb) sb.hidden = state.shown > 0;
      if (!state.shown) showEmpty();
      updateMore();
    }).catch(function () {
      state.loading = false;
      return useSavedSet();
    });
  }

  function render(reset) {
    if (state.remote || state.savedSet) return renderRemote(reset);
    if (state.loading) return Promise.resolve();
    state.loading = true;
    if (reset) {
      state.shown = 0;
      state.exhausted = false;
      state.pending = [];
      state.lastTypes = [];
      var grid = gridEl();
      if (grid) grid.innerHTML = '';
      if (state.mode === 'list') state.pending = state.items.slice();
    }
    var prep = (reset && state.mode === 'browse') ? primeFirstScreen() : Promise.resolve();
    return prep
      .then(function () { return fillPending(PAGE + 12); })
      .then(function () {
        var take = pickInterleaved(state.pending, PAGE, state.lastTypes);
        state.pending = take.rest;
        state.lastTypes = take.last;
        if (!take.out.length) { state.exhausted = true; return; }
        return hydrate(take.out).then(function (list) { appendCards(list); });
      })
      .then(function () {
        state.loading = false;
        var sb = stateBox();
        if (sb) sb.hidden = state.shown > 0;
        if (!state.shown) showEmpty();
        updateMore();
        if (!window.__firstRenderMs && state.shown) window.__firstRenderMs = Math.round(performance.now());
      })
      .catch(function () {
        state.loading = false;
        var sb = stateBox();
        if (sb && !state.shown) {
          sb.hidden = false;
          setState('مفيش منتجات متاحة دلوقتي', 'مقدرناش نجيب المنتجات المرة دي. جرّب تحديث الصفحة بعد شوية.');
        }
      });
  }

  function showEmpty() {
    var sb = stateBox();
    if (!sb) return;
    sb.hidden = false;
    if (state.q) {
      var sug = suggestWords(state.searchCacheAll || []);
      setState('مفيش نتيجة للبحث ده',
        'مفيش حاجة اسمها «' + state.q + '» في المنتجات المتاحة دلوقتي.' +
        (sug.length ? ' جرّب: ' + sug.map(function (s) { return '«' + s + '»'; }).join(' أو ') + '.' : ''));
    } else if (hasFilters()) {
      setState('مفيش منتجات بالفلتر ده', 'جرّب توسّع الفلتر أو تشيله.');
    } else {
      setState('مفيش منتجات متاحة دلوقتي', 'لسه مفيش منتجات اتسحبت. أول ما ترجع هتظهر هنا.');
    }
  }

  function setState(title, text) {
    var t = document.getElementById('state-title');
    var x = document.getElementById('state-text');
    if (t) t.textContent = title;
    if (x) x.textContent = text;
  }
  function setTitle(t) {
    var el = document.getElementById('title');
    if (el) el.textContent = t;
  }
  function setMeta(t) {
    var el = document.getElementById('meta');
    if (el) el.textContent = t;
  }
  function fmtUpdated(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d)) return '';
    try {
      return d.toLocaleDateString('ar-EG', { day: 'numeric', month: 'long' });
    } catch (e) { return d.toISOString().slice(0, 10); }
  }

  /* ---------- الرابط ---------- */
  function params() {
    return {
      cat: state.cat || '',
      q: state.q || '',
      sort: state.sort !== 'saving' ? state.sort : '',
      type: state.fType || '',
      price: state.fPrice || '',
      disc: state.fDisc || ''
    };
  }
  function linkWith(over) {
    var p = params();
    Object.keys(over || {}).forEach(function (k) { p[k] = over[k]; });
    var parts = [];
    Object.keys(p).forEach(function (k) { if (p[k]) parts.push(k + '=' + encodeURIComponent(p[k])); });
    return 'index.html' + (parts.length ? '?' + parts.join('&') : '');
  }
  function syncURL() {
    try { history.replaceState(null, '', linkWith({})); } catch (e) {}
  }

  /* ---------- العناوين ---------- */
  function describe() {
    var cat = state.cat ? catMeta(state.cat) : null;
    var bits = [];
    if (state.q) bits.push('بحث: ' + state.q);
    if (cat) bits.push(cat.name);
    if (state.fType !== '') {
      var ty = null;
      (state.index.types || []).forEach(function (t) { if (String(t.y) === String(state.fType)) ty = t; });
      if (ty) bits.push(ty.name);
    }
    if (state.fPrice) bits.push({ '0-5': 'أقل من $5', '5-10': '$5 إلى $10', '10-20': '$10 إلى $20', '20+': 'أكثر من $20' }[state.fPrice] || '');
    if (state.fDisc) bits.push('خصم ' + state.fDisc + '% وأكثر');
    return bits.filter(Boolean).join(' · ') || 'كل المنتجات';
  }

  function refresh() {
    setTitle(describe());
    var cat = state.cat ? catMeta(state.cat) : null;
    document.title = (state.q ? 'بحث: ' + state.q + ' — ' : (cat ? cat.name + ' — ' : '')) + 'عروضك اليومية';
    var hero = document.getElementById('hero');
    if (hero) hero.hidden = !!(state.cat || state.q || hasFilters());

    state.mode = hasFilters() ? 'list' : 'browse';
    state.shown = 0;
    state.exhausted = false;
    state.seen = {};
    var grid = gridEl();
    if (grid) grid.innerHTML = '';
    var sb = stateBox();
    if (sb) sb.hidden = true;

    var run = state.mode === 'browse'
      ? Promise.resolve(initCursors())
      : buildList();

    return run.then(function () {
      if (state.mode === 'browse') {
        var slugs = activeSlugs();
        var counts = 0;
        slugs.forEach(function (s) { var m = catMeta(s); counts += m ? m.count : 0; });
        setMeta(counts ? arCount(counts, 'منتج واحد', 'منتجين', 'منتجات', 'منتج') +
          ' · تحديث ' + fmtUpdated(state.index.updated) : '');
      } else {
        var word = arCount(state.items.length, 'نتيجة واحدة', 'نتيجتين', 'نتائج', 'نتيجة');
        setMeta(state.items.length ? (state.partial ? word + ' قريبة من «' + state.q + '»' : word) : '');
      }
      return render(true);
    });
  }

  /* ---------- boot ---------- */
  function boot() {
    var legacy = document.body.getAttribute('data-category');
    if (legacy) {
      var map = { beauty: 'beauty', home: 'home', phones: 'electronics', sports: 'sports', watches: 'watches', kids: 'apparel', tools: 'home', car: 'electronics' };
      location.replace('index.html' + (map[legacy] ? '?cat=' + map[legacy] : ''));
      return;
    }
    if (!document.getElementById('grid')) return;

    var p = new URLSearchParams(location.search);
    state.cat = p.get('cat') || '';
    state.q = (p.get('q') || '').trim();
    var sortParam = p.get('sort');
    if (sortParam === 'cheap' || sortParam === 'expensive') state.sort = sortParam;
    state.fType = p.get('type') || '';
    state.fPrice = p.get('price') || '';
    state.fDisc = p.get('disc') || '';

    var input = document.getElementById('q');
    if (input && state.q) input.value = state.q;

    var form = document.getElementById('search-form');
    if (form) form.addEventListener('submit', function (e) {
      e.preventDefault();
      var v = (input.value || '').trim();
      location.href = 'index.html' + (v ? '?q=' + encodeURIComponent(v) : '');
    });

    var more = moreEl();
    if (more) more.addEventListener('click', function () { render(false); });

    ['f-type', 'f-price', 'f-disc', 'sort'].forEach(function (id) {
      var el = document.getElementById(id);
      if (!el) return;
      el.addEventListener('change', function () {
        if (id === 'f-type') state.fType = el.value;
        else if (id === 'f-price') state.fPrice = el.value;
        else if (id === 'f-disc') state.fDisc = el.value;
        else state.sort = el.value;
        syncURL();
        refresh();
      });
    });

    if (typeof IntersectionObserver === 'function' && more) {
      var io = new IntersectionObserver(function (entries) {
        entries.forEach(function (en) {
          if (en.isIntersecting && !more.hidden) render(false);
        });
      }, { rootMargin: '600px' });
      io.observe(more);
    }

    getJSON('data/index.json').then(function (idx) {
      state.index = idx;
      renderChips();
      renderFilters();
      if (state.fType !== '') {
        var ok = false;
        (idx.types || []).forEach(function (t) { if (String(t.y) === String(state.fType)) ok = true; });
        if (!ok) state.fType = '';
      }
      return refresh();
    }).catch(function () {
      var sb = stateBox();
      if (sb) sb.hidden = false;
      setState('مفيش منتجات متاحة دلوقتي', 'ملف البيانات مش موجود لحد دلوقتي. أول ما الخلاصة تشتغل هتلاقي المنتجات هنا.');
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
