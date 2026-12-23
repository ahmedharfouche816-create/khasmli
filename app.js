/* عروضك اليومية — منطق المتجر */

(function () {
  'use strict';

  var PAGE = 24;
  var EAGER = /(?:^|[?&])eager=1/.test(location.search);
  var state = {
    index: null,
    page: (document.body && document.body.getAttribute('data-view')) || '',
    cat: '',
    q: '',
    view: '',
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
    byId: {},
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

  /* عربي → إنجليزي: كل صف [كلمات عربي], [كلمات إنجليزي] — أي كلمة في الإنجليزي تكفي
     مرتبة بالأقسام، وأهم كلمة إنجليزي الأول في كل صف */
  var SEARCH_SYN = [
    /* ملابس وأزياء */
    [['تيشيرت','تيشرت','تي شيرت','تشيرت'], ['t-shirt','t shirt','shirt','tee']],
    [['قميص','قمصان','قميص رجالي'], ['shirt','blouse','button']],
    [['بلوزة','بلوز','بلوزات'], ['blouse','shirt','top']],
    [['توب','توبس','كروب توب'], ['top','crop','cami']],
    [['فستان','فساتين','dress'], ['dress','gown','frock']],
    [['فستان سهرة','فساتين سهرة','فستان زفاف','فستان فرح'], ['evening dress','prom','wedding dress','gown']],
    [['هودي','سويت شيرت','هودي هود'], ['hoodie','hooded','sweatshirt','sweater']],
    [['بلوفر','بلوفرات','سويتر','كنزة'], ['sweater','pullover','knit','jumper']],
    [['كارديجان','كاردن','جاكيت صوف'], ['cardigan','knit','sweater']],
    [['جاكيت','جاكت','معطف','بالطو','جاكيتات'], ['jacket','coat','outerwear','parka']],
    [['بليزر','بليزر رجالي','جاكيت رسمي'], ['blazer','suit','jacket']],
    [['بنطلون','بنطالون','بنطلونات','سروال'], ['pants','trousers','pant']],
    [['جينز','جينزات','بنطلون جينز'], ['jeans','denim']],
    [['شورت','شورتات'], ['shorts','short']],
    [['جيبة','جيبات','تنورة','تنانير'], ['skirt','skirts']],
    [['بدلة','طقم رسمي','بدلة رجالي'], ['suit','tuxedo','blazer','formal']],
    [['بولو','قميص بولو'], ['polo']],
    [['فيست','تانك توب','كروب','حمالة'], ['vest','tank','camisole','sleeveless']],
    [['سوتيان','حمالات صدر','برا'], ['bra','bralette','lingerie']],
    [['ملابس داخلية','اندر وير','كلوت'], ['underwear','panties','briefs','lingerie']],
    [['بيجامة','بيجامات','ملابس نوم'], ['pajamas','pajama','sleepwear','nightwear']],
    [['روب','برنس حمام','رداء'], ['robe','bathrobe','nightgown']],
    [['ملابس','هدوم','لبس','ملابس نسائية'], ['clothing','clothes','apparel','wear','outfit']],
    [['طقم','طقم ملابس','سيت'], ['set','suit','outfit','two piece']],
    [['رياضي','ملابس رياضية','تراك سوت'], ['sportswear','tracksuit','activewear','gym']],
    [['يونيفورم','زي مدرسي','زي شغل'], ['uniform','school','workwear']],
    [['عباية','عبايات','جلباب','قفطان'], ['abaya','kaftan','caftan','jalabiya']],
    [['حجاب','طرحة','ايشارب','شال','خمار'], ['hijab','scarf','shawl','headscarf']],
    [['جوارب','شرابات','شراب','كلسات'], ['socks','sock','stockings','tights']],
    [['حزام','احزمة','حزام جلد'], ['belt','waistband']],
    [['كاب','قبعة','طاقية','برنيطة'], ['cap','hat','beanie','bucket']],
    [['ربطة عنق','كرافتة','بابيون'], ['tie','necktie','bowtie']],
    [['كمامة','ماسك وجه','كمامات'], ['mask','face mask']],
    [['قفاز','قفازات','جوانتي'], ['gloves','glove','mitten']],
    /* أحذية وشنط */
    [['حذاء','احذية','جزمة','جزم','كوتشي','كوتشيات','شوز','سنيكرز','جزم رياضية'], ['shoes','shoe','sneakers','footwear','trainers']],
    [['كعب عالي','كعب','حذاء نسائي بكعب','هاي هيل'], ['heels','high heels','pumps','stiletto']],
    [['بوت','بوتات','هاف بوت','حذاء طويل'], ['boots','boot','ankle boots']],
    [['صندل','صنادل','شبشب','شباشب','خفس'], ['sandals','slippers','flip flop','slides']],
    [['كروكس','شبشب طبي'], ['crocs','clogs','slippers']],
    [['حذاء رياضي','احذية رياضية','حذاء جري','حذاء كرة'], ['sneakers','running shoes','sports shoes','trainers']],
    [['شنطة','شنط','حقيبة','حقائب','باج'], ['bag','bags','handbag','handbags','purse']],
    [['شنطة يد','شنطة كتف','شنطة نسائية'], ['handbag','shoulder bag','tote','crossbody']],
    [['شنطة ظهر','باك باك','حقيبة ظهر','ظهر'], ['backpack','backpacks','rucksack','daypack']],
    [['شنطة سفر','حقيبة سفر','ترولي','جنطة سفر'], ['luggage','suitcase','travel bag','duffle','trolley']],
    [['محفظة','بورتفوي','جزدان','كاش'], ['wallet','purse','card holder']],
    [['حقيبة مدرسية','شنطة مدرسة','شنطة كتب'], ['school bag','backpack','bookbag']],
    [['كيس','اكياس','شنطة قماش'], ['bag','pouch','tote','sack']],
    [['علبة نظارة','جراب نظارة'], ['glasses','case']],
    [['حزام شنطة','ستراب','شرابة'], ['strap','belt','shoulder strap']],
    /* ساعات ومجوهرات */
    [['ساعة','ساعات','ساعة يد'], ['watch','watches','wristwatch']],
    [['ساعة ذكية','سمارت ووتش','ساعة رياضية'], ['smart watch','smartwatch','watch']],
    [['ساعة حائط','ساعة حيطان'], ['wall clock','clock']],
    [['منبه','ساعة منبه','ساعة مكتب'], ['alarm clock','clock','desk clock']],
    [['سلسلة','قلادة','عقد'], ['necklace','chain','pendant','necklaces']],
    [['خاتم','خواتم','دبلة'], ['ring','rings','band']],
    [['اسورة','غوايش','انسيال','سوارة'], ['bracelet','cuff']],
    [['حلق','اقراط','حلقان'], ['earring','earrings','stud']],
    [['مجوهرات','مجوهرات نسائية','جواهر'], ['jewelry','jewellery']],
    [['ذهب','ذهبي'], ['gold','golden']],
    [['فضة','فضي'], ['silver','sterling']],
    [['الماس','ألماظ','زركون'], ['diamond','zircon','crystal','rhinestone']],
    [['لؤلؤ'], ['pearl']],
    [['طقم مجوهرات','طقم اكسسوار'], ['jewelry']],
    [['اكسسوارات','اكسسوار','زينة شخصية'], ['accessories','jewelry','ornament']],
    [['مشبك شعر','بكل','توكة'], ['hair clip','hairpin']],
    [['تاج','اكليل','تاج عروسة'], ['crown','tiara','headpiece']],
    [['خلخال','خلاخيل'], ['ankle','chain','bracelet']],
    /* موبايل وإلكترونيات */
    [['موبايل','جوال','هاتف','تليفون','موبايلات','هواتف','محمول'], ['phone','smartphone','mobile','cellphone']],
    [['ايفون','ابل','اي فون'], ['iphone','apple']],
    [['شاومي','موي','ريدمي','بوكو'], ['xiaomi','redmi','poco']],
    [['سامسونج','سامسونغ'], ['samsung','galaxy']],
    [['اوبو','فيفو','ريلمي','هونر','هواوي'], ['oppo','vivo','honor','huawei']],
    [['سماعة','سماعات','سماعات اذن','هيدفون','هيدفونات','هيدسيت'], ['earphone','earphones','headphone','headphones','headset','earbuds']],
    [['ايربودز','ايربود','سماعة بلوتوث','سماعة لاسلكية'], ['earbuds','airpods','tws','bluetooth']],
    [['سماعة خارجية','سبيكر','مكبر صوت','مكبرات'], ['speaker','speakers','soundbar','bluetooth speaker']],
    [['مايك','ميكروفون','ميك'], ['microphone','mic']],
    [['شاحن','شواحن','شاحن موبايل','شاحن سريع','تشارجر'], ['charger','charging','adapter','chargers']],
    [['باور بانك','بطارية','بطاريات','شاحن متنقل'], ['power bank','battery','batteries']],
    [['كابل','كيبل','وصلة','وصلات','سلك شحن','كورد'], ['cable','cord','wire','usb cable']],
    [['كفر','جراب','غطاء موبايل','كفرات','كفر موبايل'], ['case','cover','phone case','shell']],
    [['شاشة حماية','زجاج حماية','اسكرينة'], ['screen protector','tempered glass','protective film']],
    [['حامل موبايل','ستاند موبايل','حامل تليفون'], ['stand','bracket','mount']],
    [['بطاقة ذاكرة','ميموري','ذاكرة','كارت ميموري','فلاشة'], ['memory card','sd card','micro sd','tf card']],
    [['فلاش ديسك','فلاشة usb','يو اس بي'], ['usb flash','flash drive','usb drive','pendrive']],
    [['راوتر','واي فاي','راوتر واي فاي','مقوي شبكة'], ['router','wifi','modem','repeater']],
    [['شاشة','مونيتور','monitor'], ['monitor','display','screen']],
    [['تلفزيون','تليفزيون','تلفاز'], ['tv','television','smart tv']],
    [['كاميرا','كاميرات','كاميره'], ['camera','cameras','webcam']],
    [['كاميرا مراقبة','كاميرا حماية','كاميرا تجسس'], ['security camera','ip camera','cctv','surveillance']],
    [['درون','طائرة تصوير','دрон'], ['drone','quadcopter']],
    [['مثبت','جيمبال','ستابليزر'], ['gimbal','stabilizer']],
    [['ترايبود','حامل كاميرا','ستاند كاميرا'], ['tripod','stand']],
    [['بروجيكتور','بروجكتر','جهاز عرض'], ['projector']],
    [['سماعة راس','هيدفون جيمنج'], ['gaming headset','headset','headphone']],
    [['ريموت','ريموت كنترول','جهاز تحكم'], ['remote','remote control','controller']],
    [['رسيفر','ستالايت'], ['receiver','satellite']],
    [['محول','ادابتر','مشترك كهرباء','فيشة'], ['adapter','converter','plug']],
    [['بطارية شمسية','طاقة شمسية','الواح شمسية','لوح شمسي','سولار'], ['solar','solar panel','photovoltaic']],
    [['مروحة','مروحة مكتب'], ['fan','ventilator']],
    /* كمبيوتر وألعاب */
    [['لابتوب','لاب توب','كمبيوتر محمول','نوت بوك'], ['laptop','notebook','laptops']],
    [['كمبيوتر','كومبيوتر','بي سي','ديسك توب'], ['computer','pc','desktop']],
    [['تابلت','تابليت','ايباد'], ['tablet','tablets','ipad']],
    [['كيبورد','لوحة مفاتيح','كيبورد ميكانيكي'], ['keyboard','keyboards','keycap']],
    [['ماوس','ماوسه','فارة','ماوس جيمنج'], ['mouse','mice','gaming mouse']],
    [['هارد','هارد ديسك','اس اس دي','هارد خارجي'], ['hard drive','ssd','hdd','storage']],
    [['رام','ذاكرة كمبيوتر'], ['ram','memory']],
    [['كارت شاشة','جرافيك'], ['graphics card','gpu','video card']],
    [['كارت صوت','سبيكر كمبيوتر'], ['sound card','speaker']],
    [['بلوتوث','لاسلكي','وايرلس'], ['bluetooth','wireless']],
    [['بلايستيشن','بلاي ستيشن','سوني','اكس بوكس'], ['playstation','console','xbox','ps5']],
    [['يد تحكم','دراع','جويستيك'], ['controller','gamepad','joystick']],
    [['لعبة كمبيوتر','العاب فيديو'], ['video game','gaming','game']],
    [['ويب كام','كاميرا كمبيوتر'], ['webcam','camera']],
    [['يو بي اس','ups'], ['ups','uninterruptible']],
    [['طابعة','برنتر','حبر طابعة'], ['printer','ink','toner']],
    [['مروحة كمبيوتر','تبريد','كولر'], ['cooler','cooling','fan']],
    [['كيبورد عربي','لوحة مفاتيح عربي'], ['arabic keyboard','keyboard']],
    /* سيارات وأدوات */
    [['سيارة','سيارات','عربية','كماليات سيارات'], ['car','auto','automotive','vehicle']],
    [['كفر سيارة','غطاء سيارة','مفارش سيارة'], ['car cover','seat cover','car mat']],
    [['كاميرا سيارة','داش كام'], ['dash cam','car camera','dvr']],
    [['حامل موبايل سيارة','مثبت موبايل سيارة'], ['mount']],
    [['شاحن سيارة'], ['car charger','charger']],
    [['اطارات','كاوتش','عجلة'], ['tire','tyre','wheel']],
    [['ادوات','عدة','عدة يدوية','شنيور','درل'], ['tool','tools','drill','toolkit']],
    [['مفك','مفكات','مفك براغي'], ['screwdriver','screwdrivers','screw']],
    [['مفتاح انجليزي','مفتاح ربط','بنسة','زرجينة'], ['pliers','clamp']],
    [['شاكوش','مطرقة'], ['hammer']],
    [['مسدس شمع','مسدس غراء','شمع لاصق'], ['glue']],
    [['شريط لاصق','لاصق','سيلوتيب'], ['tape','adhesive','duct tape']],
    [['منشار','صاروخ','جلاخة'], ['saw','grinder','cutter']],
    [['متر','شريط قياس','ميزان ليزر'], ['ruler']],
    [['لمبة','لمبات','اضاءة','نجفة','اباجورة'], ['lamp','light','lights','lighting','bulb']],
    [['لمبة ليد','اضاءة ليد'], ['led','led light']],
    [['كشاف','torch','flashlight'], ['flashlight','torch','headlamp']],
    /* منزل ومفروشات */
    [['مفرش','مفارش','مفرش سرير','مفرش سفرة'], ['mat','placemat','tablecloth','bedspread']],
    [['ملاية','ملايات','شرشف','شراشف'], ['sheet','bedding','linen']],
    [['غطاء سرير','لحاف','بطانية','بطاطين'], ['blanket','quilt','duvet','comforter']],
    [['وسادة','مخدة','كوشة','خدادية'], ['pillow','pillowcase','cushion']],
    [['كسوة وسادة','غطاء مخدة'], ['pillowcase','cushion cover','pillow cover']],
    [['مرتبة','سرير'], ['mattress','bed','bed frame']],
    [['سجادة','سجاد','موكيت','سجادات'], ['rug','carpet','carpets','mat']],
    [['ستارة','ستائر'], ['curtain','curtains','drape']],
    [['كنبة','صالون','اريكة','كنب'], ['sofa','couch','sofa cover','sectional']],
    [['كرسي','كراسي','كرسي مكتب','كرسي سفرة'], ['chair','chairs','stool','seat']],
    [['ترابيزة','طاولة','مكتب','طاولات'], ['table','desk','tables']],
    [['دولاب','خزانة','خزنة','رف','رفوف','مكتبة'], ['cabinet','wardrobe','shelf','shelves','closet']],
    [['مرآة','مرايا'], ['mirror','mirrors']],
    [['فازة','مزهرية','اصيص','زرع صناعي'], ['vase','planter','pot','flower pot']],
    [['ديكور','ديكورات','زينة'], ['decor','decoration','ornament','decorative']],
    [['لوحة','لوحات','برواز','فريم'], ['painting','picture frame','poster','wall art']],
    [['شمعة','شمع','شمعدان'], ['candle','candles','candle holder']],
    [['بخور','عود','فواحة','معطر جو'], ['incense','oud','diffuser','fragrance']],
    [['منظم','منظمات','علاقة','تخزين','منظم ادراج'], ['storage','organizer','hanger']],
    [['سلة','سلال','صندوق تخزين','كارتونة'], ['basket','storage box','bin','container']],
    [['خطاف','هوك','مسمار','مسامير'], ['hook','hooks','nail','screw']],
    [['ساعة حائط','مرايا حائط'], ['wall clock','wall mirror','wall']],
    [['طقم حمام','ستارة حمام','سجادة حمام'], ['bath mat','shower curtain']],
    [['فوطة','فوط','منشفة','مناشف'], ['towel','towels','bath towel']],
    [['ممسحة','مساحة','مكنسة','مقشة','جردل'], ['mop','broom','brush','bucket']],
    [['منظف','منظفات','صابون سائل','كلور'], ['cleaner','cleaning','detergent','soap']],
    [['موزع صابون','ديسينسر'], ['dispenser']],
    [['سلك مواعين','ليفة','اسفنجة'], ['sponge','scrubber']],
    [['علاقة ملابس','شماعة','مشابك'], ['hanger','clothes hanger','clips']],
    [['مكواة','مكواة بخار','طاولة كوي'], ['iron','ironing board']],
    [['دفاية','سخان','مشعاع'], ['heater','radiator']],
    [['مكيف','تكييف','مكيف صحراوي'], ['air conditioner','conditioner']],
    [['منقي هواء','فلتر هواء','مرطب جو'], ['air purifier','filter','humidifier']],
    [['مكنسة كهربائية','فاكيوم'], ['vacuum','vacuum cleaner']],
    /* مطبخ وأدوات مائدة */
    [['حلة','حلل','كسرولة','طنجرة','طقم حلل'], ['pot','cookware','saucepan','stockpot']],
    [['طاسة','مقلاة','مقلاية','تيفال'], ['frying pan','pan','skillet','wok']],
    [['كوب','كوباية','مج','اكواب','مجات','كوب سيراميك'], ['cup','mug','cups','mugs']],
    [['كوب حراري','ترمس','ترموس'], ['tumbler','thermos','vacuum flask','flask']],
    [['طبق','اطباق','صحن','صحون','سلطانية','بولة'], ['plate','plates','dish','bowl']],
    [['طقم مائدة','طقم سفرة','ادوات مائدة'], ['dinnerware','tableware','dinner set','plate set']],
    [['شوكة','سكينة','معلقة','شوك وسكاكين','ملاعق'], ['fork','knife','spoon','cutlery','flatware']],
    [['سكين','سكاكين','ساطور','سكينة تقطيع'], ['knife','knives','cleaver']],
    [['لوح تقطيع','قطاعة','بورد'], ['cutting board','chopping board','board']],
    [['مبشرة','فرامة','قطاعة خضار'], ['grater','slicer','chopper','mandoline']],
    [['مصفاة','صفاية'], ['strainer','colander','drainer']],
    [['مضرب بيض','خافق','وير'], ['whisk','egg beater','mixer']],
    [['ملقاط','مغرفة','كاتش','سباتولا'], ['spatula','ladle','tongs','turner']],
    [['عصارة','عصارة فواكه','عصارة يدوية'], ['juicer','squeezer','juice']],
    [['ميزان','ميزان مطبخ','ميزان رقمي'], ['scale','kitchen scale','weighing']],
    [['ترمومتر','ميزان حرارة','ثرمومتر'], ['thermometer','temperature']],
    [['صينية','قوالب','قالب كيك'], ['tray','baking pan','mold','mould','cake mold']],
    [['قوالب ثلج','قوالب سيليكون'], ['ice mold','silicone mold','mold']],
    [['برطمان','برطمانات','علبة','علب'], ['jar','jars','container','box']],
    [['زجاجة','قربة ماء','تيرموس ماء'], ['bottle','flask']],
    [['منظم مطبخ','رف مطبخ','منظم توابل'], ['kitchen organizer','spice rack','rack']],
    [['مرش','مصفاة شاي','فلتر'], ['filter','tea strainer','strainer']],
    [['مفرمة','فرامة لحمة','مفرمة لحم'], ['meat grinder','grinder','mincer']],
    [['حوض','بانيو','مواسير','خلاط مياه'], ['sink','faucet','tap','basin']],
    [['مريلة','مريلة مطبخ','افرهول'], ['apron','kitchen apron']],
    [['قفاز فرن','قفازات حرارية','حمالة قدر'], ['oven mitt','oven glove','pot holder']],
    [['مشبك','مشابك غسيل','مشبك طعام'], ['clip','clips','peg']],
    [['سلك','شبكة','سلك تنظيف'], ['wire','mesh','rack']],
    /* أجهزة مطبخ */
    [['قلاية','قلاية هوائية','اير فراير','قلاية بدون زيت'], ['air fryer','fryer','deep fryer']],
    [['غلاية','كاتل','غلاية ماء'], ['kettle','electric kettle','water boiler']],
    [['توستر','محمصة خبز','محمصة'], ['toaster','bread maker','toaster oven']],
    [['خلاط','بلندر','خلاط يدوي'], ['blender','mixer','smoothie']],
    [['محضر طعام','كيتشن ماشين','عجان'], ['food processor','kitchen machine']],
    [['ماكينة قهوة','الة قهوة','اسبريسو','مكينة اسبريسو'], ['coffee machine','espresso','coffee maker','coffee']],
    [['مطحنة قهوة','مطحنة بن','مطحنة توابل'], ['coffee grinder','grinder','mill']],
    [['ميكروويف','مايكروويف'], ['microwave','microwave oven']],
    [['فرن','فرن كهربائي','شواية'], ['oven','grill','toaster oven']],
    [['ثلاجة','براد','فريزر'], ['refrigerator','fridge','freezer']],
    [['غسالة','غسالة اطباق','غسالة ملابس'], ['washing machine','dishwasher','washer']],
    [['سخان مياه','سخان كهربائي'], ['water heater','heater','boiler']],
    [['مضخة مياه','موتور مياه'], ['water pump','pump']],
    [['فلتر مياه','فلاتر مياه'], ['water filter','filter','purifier']],
    [['مكنسة سيارة','مكنسة صغيرة'], ['vacuum']],
    [['مروحة سقف','مروحة حائط'], ['ceiling fan','fan']],
    /* رياضة ولياقة */
    [['رياضة','جيم','فتنس','لياقة'], ['fitness','gym','sport','sports','workout','training']],
    [['جري','ركض','ماراثون'], ['running','run','jogging','marathon']],
    [['كورة','كورة قدم','كرة سلة','بسكتبول','كورة يد'], ['football','soccer','basketball','ball']],
    [['دراجة','عجلة','بسكليت','دراجة هوائية'], ['bicycle','bike','cycling','cycle']],
    [['يوجا','سجادة يوجا'], ['yoga','yoga mat','pilates']],
    [['دمبل','اثقال','دامبل','بار'], ['dumbbell','dumbbells','weights','barbell']],
    [['مقعد وزن','بنش','جهاز رياضي'], ['bench','weight bench','gym equipment']],
    [['حبل نط','حبل قفز'], ['jump rope','skipping rope','rope']],
    [['قفاز ملاكمة','ملاكمة','كيس ملاكمة'], ['boxing','boxing gloves']],
    [['تخييم','خيمة','كامبينج'], ['camping','tent','outdoor','hiking']],
    [['صيد','سمك','سنارة','صنارة'], ['fishing','fishing rod','fish']],
    [['سباحة','نظارة سباحة','عوامة'], ['swimming','swim','goggles','pool']],
    [['تنس','مضرب تنس','بيتلمينتون','بادل'], ['tennis','racket','badminton','paddle']],
    [['سكيت','سكوتر','رولر','ترامبولين'], ['skateboard','scooter','roller','trampoline']],
    [['حماية','واقي ركبة','خوذة','واقي'], ['protective','knee pad','helmet','guard']],
    [['زجاجة مياه','شاكر بروتين','زجاجة رياضية'], ['shaker']],
    [['ساعة رياضية','تراكر لياقة'], ['smart watch','band']],
    /* جمال وعناية */
    [['مكواة شعر','سيشوار','استشوار','بيبي ليس'], ['hair straightener','flat iron','straightener','iron','hair dryer']],
    [['كيرلي','تجعيد','مكواة تجعيد'], ['curling','curler','curling iron']],
    [['فرشاة شعر','فرشاة','مشط','مشاط'], ['brush','comb','hair brush']],
    [['مكياج','ميك اب','مستحضرات تجميل'], ['makeup','cosmetic','cosmetics']],
    [['فرش مكياج','فرشاة مكياج','طقم فرش'], ['makeup brush','brush set','brushes']],
    [['باليت','ظلال عيون','ايشادو'], ['palette','eyeshadow','shadow']],
    [['روج','أحمر شفاه','احمر شفايف','ليب ستيك'], ['lipstick','lip']],
    [['ماسكارا','مسكرة','رموش'], ['eyelash','lashes']],
    [['كونسيلر','كريم اساس','فاونديشن','بودرة'], ['concealer','foundation','powder']],
    [['بلاشر','هايلايتر','هاي لايت'], ['blush']],
    [['كريم','مرطب','لوشن','كريم بشرة'], ['cream','lotion']],
    [['سيروم','امبول','فيتامين سي'], ['serum','vitamin c']],
    [['ماسك وجه','ماسك','اقنعة'], ['face mask','mask']],
    [['غسول وجه','منظف بشرة','تونر'], ['cleanser','toner']],
    [['عطر','برفان','برفوم','عطور','برفانات'], ['perfume','fragrance','parfum']],
    [['شامبو','بلسم','حمام كريم'], ['shampoo','conditioner','hair mask']],
    [['زيت شعر','زيت جوز الهند','زيت'], ['hair oil','oil']],
    [['بشرة','سكين كير','العناية بالبشرة'], ['skin','skincare','face care']],
    [['اظافر','مانيكير','طلاء اظافر','مقص اظافر'], ['nail','nails','manicure','nail polish']],
    [['حلاقة','ماكينة حلاقة','موس','دقن','لحية'], ['shaving','shaver','razor','beard','trimmer']],
    [['فرشاة اسنان','اسنان','معجون','خيط اسنان'], ['toothbrush','dental','tooth']],
    [['صابون','غسول','صابون طبيعي'], ['soap','cleanser','wash']],
    [['مزيل عرق','ديودرانت','انتيسبرانت'], ['underarm','sweat','spray']],
    [['واقي شمس','صن بلوك','كريم شمس'], ['sunscreen','sunblock','spf']],
    [['شفاه','ترطيب شفايف','بلسم شفاه'], ['lip','lips']],
    [['مرآة مكياج','مرآة يد'], ['makeup mirror','mirror']],
    [['حقيبة مكياج','شنطة مكياج','منظم مكياج'], ['cosmetic bag']],
    [['شمع ازالة شعر','واكس','ازالة الشعر'], ['wax','hair removal','epilator']],
    /* أطفال وألعاب */
    [['اطفال','بيبي','ولادي','بناتي','للاطفال'], ['kids','baby','children','child','infant']],
    [['لعبة','العاب','لعبة اطفال','تويز'], ['toy','toys','game','puzzle']],
    [['دمية','عرايس','باربي'], ['doll','dolls','plush','stuffed']],
    [['ليجو','مكعبات','بازل'], ['lego','building blocks','blocks','puzzle']],
    [['عربة اطفال','عربة بيبي','ستولر'], ['stroller','baby stroller','pram']],
    [['كرسي سيارة','كرسي اطفال'], ['car seat','baby seat','booster']],
    [['سرير اطفال','مهد'], ['baby bed','crib','cot']],
    [['رضاعة','ببرونة'], ['bottle']],
    [['حفاضات','بامبرز'], ['diaper','diapers','nappy']],
    [['مصاصة','تيتينة','عضاضة'], ['soother']],
    [['ملابس اطفال','هدوم اطفال','طقم بيبي'], ['baby clothes','baby set']],
    [['حقيبة اطفال','شنطة مدرسة اطفال'], ['school bag','backpack']],
    [['ادوات مدرسية','مقلمة','كشكول','دفتر رسم'], ['stationery','pencil case','notebook','school supplies']],
    [['قلم','اقلام','قلم رصاص','اقلام ملونة'], ['pen','pens','pencil','marker']],
    [['الوان','تلوين','دفتر رسم'], ['crayon','colors','coloring','paint']],
    /* مناسبات ومواسم */
    [['هدية','هدايا','جيفت','هدية رجالي'], ['gift','gifts','present','gift box']],
    [['عيد ميلاد','كريسماس','عيد الميلاد','xmas'], ['birthday','christmas','xmas','holiday']],
    [['هالوين','تنكر','زي تنكري'], ['halloween','costume','cosplay']],
    [['زفاف','فرح','عرس','عروسة','عريس'], ['wedding','bridal','bride','groom']],
    [['خطوبة','خاتم خطوبة','دبلة فرح'], ['engagement','ring','wedding ring']],
    [['رمضان','فانوس رمضان','زينة رمضان'], ['ramadan','lantern','eid']],
    [['عيد الفطر','عيد الاضحي','العيد'], ['eid','festival','holiday']],
    [['تخرج','حفلة تخرج'], ['graduation','party','ceremony']],
    [['حفلة','بارتي','ديكور حفلة'], ['party','celebration','decorations']],
    [['شتاء','شتوي','ملابس شتاء'], ['winter','warm','thermal']],
    [['صيف','صيفي','ملابس صيف'], ['summer','beach','cool']],
    [['سفر','رحلات','حقيبة سفر'], ['travel','trip','luggage','travel bag']],
    [['مدرسة','العودة للمدرسة','مستلزمات مدرسة'], ['school','back to school','student']],
    [['مكتب','شغل','مكتبي'], ['office','desk','business']],
    /* ألوان وصفات */
    [['اسود','سوداء'], ['black']],
    [['ابيض','بيضاء'], ['white']],
    [['احمر','حمراء'], ['red']],
    [['ازرق','زرقاء'], ['blue']],
    [['اخضر','خضراء'], ['green']],
    [['اصفر','صفراء'], ['yellow']],
    [['وردي','بمبي','زهري'], ['pink','rose']],
    [['بني','بني غامق'], ['brown','coffee']],
    [['رمادي','رمادي غامق'], ['grey','gray']],
    [['بيج','كريمي'], ['beige','cream','khaki']],
    [['بنفسجي','موف'], ['purple','violet','lavender']],
    [['برتقالي'], ['orange']],
    [['ذهبي','دهبي'], ['gold','golden']],
    [['فضي','سيلفر'], ['silver']],
    [['ملون','متعدد الالوان'], ['colorful','multicolor','color']],
    [['رخيص','ارخص','اقتصادي'], ['cheap','budget','affordable']],
    [['جديد','جديدة','احدث','موديل جديد'], ['new','latest','2026']],
    [['اصلي','اوريجنال','ماركة'], ['original','genuine','brand']],
    [['صغير','ميني','حجم صغير'], ['mini','small','portable']],
    [['كبير','جامبو','حجم كبير'], ['large','big','jumbo','oversized']],
    [['معدن','ستانلس','استانلس','فولاذ'], ['stainless','metal','steel']],
    [['زجاج','كريستال'], ['glass','crystal']],
    [['خشب','خشبي'], ['wood','wooden']],
    [['قطن','قطني'], ['cotton']],
    [['جلد','جلدي'], ['leather','pu']],
    [['حراري','عازل','حافظ حرارة'], ['insulated','thermal','vacuum']],
    [['قابل للشحن','شحن usb'], ['rechargeable','usb']],
    [['مقاوم للماء','ضد الماء','ووتر بروف'], ['waterproof','water resistant','ipx']],
    [['لاسلكي','بلوتوث','بدون سلك'], ['wireless','bluetooth','cordless']],
    [['قابل للطي','يطوي','محمول'], ['foldable','folding','portable']],
    [['مقاس','مقاسات','سايز'], ['size','sizes','plus size']],
    [['رجالي','للرجال'], ['men','mens','male']],
    [['نسائي','حريمي','للنساء','ستاتي'], ['women','womens','female','ladies']],
    [['يونيسكس','للجنسين'], ['unisex','couple']],
    /* إضافات */
    [['نظارة','نظارات','سن جلاس','نظارة شمس','نظارة شمسية'], ['glasses','sunglasses','eyewear','eyeglass']],
    [['بلايز','بلوزات نسائية'], ['blouse','top','shirt']],
    [['شيشة','اركيلة','معسل'], ['hookah','smoking']],
    [['منزل','بيت','ادوات منزلية','مستلزمات المنزل'], ['home','household','house']],
    [['مطبخ','ادوات مطبخ','مستلزمات مطبخ'], ['kitchen','cookware','kitchenware']],
    [['حمام','ادوات حمام','مستلزمات حمام'], ['bathroom','bath','toilet']],
    [['غرفة نوم','اوضة نوم','سرير وغرفة'], ['bedroom','bed','bedding']],
    [['اوضة','غرفة','اوض'], ['room','home','furniture']],
    [['اثاث','موبيليا','فرش بيت'], ['furniture','home furniture','sofa']],
    [['سفرة','طعام','اكل'], ['dining','food','tableware']],
    [['قهوة','بن','كافيه'], ['coffee','coffee bean','espresso']],
    [['شاي','براد شاي','كوب شاي'], ['tea','teapot','tea set']],
    [['حلويات','كيك','خبز','معجنات'], ['cake','baking','dessert','bread']],
    [['بهارات','توابل','ملح','فلفل'], ['spice','spices','pepper','salt']],
    [['عسل','مربى','مكسرات'], ['honey','jam','nuts']],
    [['مياه','ماء','فلتر مياه'], ['water','filter']],
    [['كهرباء','كهربائي','ادوات كهربائية'], ['electric','electrical','power']],
    [['بلاستيك','سيليكون','مطاط'], ['plastic','silicone','rubber']],
    [['ورق','كرتون','تغليف'], ['paper','cardboard']],
    [['خياطة','ماكينة خياطة','ادوات خياطة'], ['sewing','sewing machine']],
    [['حياكة','تريكو','صوف'], ['knitting','crochet','wool','yarn']],
    [['رسم','فن','ادوات رسم','فرشاة رسم'], ['painting','art','drawing','brush']],
    [['موسيقى','الة موسيقية','جيتار','بيانو'], ['music','guitar','piano','instrument']],
    [['كتب','كتاب','مذكرات'], ['book','books','notebook']],
    [['حيوانات','كلب','قط','قطة'], ['pet','dog','cat','animal']],
    [['حديقة','زراعة','نباتات','بذور'], ['garden','plant','seeds','gardening']],
    [['طيور','عصافير','قفص'], ['bird','cage','parrot']],
    [['سمك زينة','حوض سمك'], ['fish tank','aquarium','fish']],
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
      if (state.q && !items.length) {
        state.fb = true;
        items = base.filter(function (it) { return priceMatch(it) && discMatch(it) && typeMatch(it); });
        showFallbackNote();
      }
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

  /* أزرار أيقونات في صف واحد على كل كارت: حفظ، نسخ الرابط، مشاركة */
  function cardActions(pid) {
    var on = isSaved(pid);
    var saveLbl = on ? 'محفوظ' : 'حفظ في المحفوظات';
    return '<div class="card-actions">' +
      '<button class="act act-save" type="button" data-save="' + esc(pid) + '" aria-pressed="' + (on ? 'true' : 'false') + '"' +
        ' aria-label="' + saveLbl + '" title="' + saveLbl + '">' +
        '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M12 20s-7-4.6-7-9.4A4 4 0 0 1 12 7a4 4 0 0 1 7 3.6C19 15.4 12 20 12 20z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>' +
      '</button>' +
      '<button class="act" type="button" data-copy="' + esc(pid) + '" aria-label="نسخ الرابط" title="نسخ الرابط">' +
        '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M10 13a4 4 0 0 0 5.7 0l2.3-2.3a4 4 0 1 0-5.7-5.7L11 6.3M14 11a4 4 0 0 0-5.7 0L6 13.3a4 4 0 1 0 5.7 5.7L13 17.7" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>' +
      '</button>' +
      '<button class="act" type="button" data-share="' + esc(pid) + '" aria-label="مشاركة" title="مشاركة">' +
        '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M12 16V4m0 0L8 8m4-4l4 4M5 14v5a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>' +
      '</button>' +
    '</div>';
  }

  function cardHTML(p, eager) {
    var price = money(p.p);
    var d = Math.round(discountPercent(p));
    var badge = d >= 5 ? '<span class="badge">-' + d + '%</span>' : '';
    var old = p.o && p.o > p.p ? '<span class="old">' + money(p.o) + '</span>' : '';
    return '' +
      '<article class="card" data-y="' + esc(String(p.y || 0)) + '"' + (p._id ? ' data-id="' + esc(String(p._id)) + '"' : '') + '>' +
        '<a class="card-media" href="' + esc(p.u) + '" target="_blank" rel="nofollow sponsored noopener" tabindex="-1" aria-hidden="true">' +
          '<img loading="' + ((EAGER || eager) ? 'eager' : 'lazy') + '" decoding="async" src="' + esc(p.i) + '" alt="" referrerpolicy="no-referrer">' +
          badge +
        '</a>' +
        '<div class="card-body">' +
          '<h3 class="card-title">' + esc(p.t) + '</h3>' +
          '<div class="price-row"><span class="price">' + price + '</span>' + old + '</div>' +
          (p._id ? cardActions(String(p._id)) : '') +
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
    var it = { t: r.t, p: r.p, o: r.o, i: r.i, u: r.u, c: r.c, _id: r.id,
               y: (tm[r.ty] !== undefined ? tm[r.ty] : 0) };
    if (it._id) state.byId[String(it._id)] = it;
    return it;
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

  /* بنحوّل الاستعلام العربي لمصطلحات إنجليزي، لأن عناوين المنتجات إنجليزي.
     بنجرّب العبارة (٣ أو ٢ كلمة) كوحدة واحدة الأول، وبعدين كل كلمة لوحدها بأشكالها */
  /* ---------- الترجمة: بنحوّل العربي لإنجليزي حقيقي قبل ما نروح للوركر ----------
     الخدمة دي مش موثّقة، فبنتعامل معاها بحذر: مهلة قصيرة، كاش، ولو رجعت 429
     بنبطل نطلبها خالص في الصفحة دي ونكمّل بالقاموس */
  var TR_URL = 'https://translate.googleapis.com/translate_a/single?client=gtx&sl=ar&tl=en&dt=t&q=';
  var TR_MEM = {};
  var TR_DEAD = false;

  function hasArabic(s) { return /[\u0600-\u06ff]/.test(String(s || '')); }

  /* الكاش في الذاكرة + sessionStorage، وبمفتاح مُجزّأ: نص الزائر نفسه ما بيتخزنش */
  function trHash(s) {
    var h = 2166136261;
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = (h * 16777619) >>> 0; }
    return h.toString(36);
  }
  function trCacheGet(k) {
    if (TR_MEM[k]) return TR_MEM[k];
    try {
      var v = sessionStorage.getItem('khtr:' + trHash(k));
      if (v) { TR_MEM[k] = v; return v; }
    } catch (e) {}
    return '';
  }
  function trCacheSet(k, v) {
    TR_MEM[k] = v;
    try { sessionStorage.setItem('khtr:' + trHash(k), v); } catch (e) {}
  }
  /* اتصال بجوجل بيتفتح أول ما فيه بحث عربي فعلي، مش مع كل تحميل صفحة */
  function trWarm() {
    if (state._trWarm) return;
    state._trWarm = true;
    try {
      var l = document.createElement('link');
      l.rel = 'preconnect';
      l.href = 'https://translate.googleapis.com';
      l.crossOrigin = 'anonymous';
      document.head.appendChild(l);
    } catch (e) {}
  }

  /* بترجع ترجمة إنجليزي أو '' — ثانيتين بالكتير، وبتبطل بهدوء لو الخدمة رفضت */
  function translateQuery(q) {
    var key = normText(q);
    if (!key || !hasArabic(q)) return Promise.resolve('');
    var hit = trCacheGet(key);
    if (hit) return Promise.resolve(hit);
    if (TR_DEAD || typeof AbortController !== 'function') return Promise.resolve('');
    trWarm();
    var ctl = new AbortController();
    var timer = setTimeout(function () { try { ctl.abort(); } catch (e) {} }, 2800);
    return fetch(TR_URL + encodeURIComponent(q), { signal: ctl.signal }).then(function (r) {
      clearTimeout(timer);
      if (r.status === 429) TR_DEAD = true;
      if (!r.ok) return null;
      return r.json();
    }).then(function (d) {
      var out = '';
      if (d && d[0] && d[0].length) {
        out = d[0].map(function (seg) { return seg && seg[0] ? String(seg[0]) : ''; }).join(' ');
      }
      out = out.replace(/[^A-Za-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
      if (out) trCacheSet(key, out);
      return out;
    }).catch(function () { clearTimeout(timer); return ''; });
  }

  /* المصطلحات اللي بتروح للوركر: الترجمة الأول، وبعدين كلماتها، وبعدين القاموس */
  function searchTerms(q) {
    return translateQuery(q).then(function (tr) {
      var out = [];
      var push = function (t) {
        t = String(t || '').trim().toLowerCase();
        if (t && out.indexOf(t) === -1) out.push(t);
      };
      var words = tr ? tr.split(' ').filter(Boolean) : [];
      if (tr) {
        push(tr);
        if (words.length >= 2 && words.length <= 4) words.forEach(push);
      }
      remoteTerms(q).forEach(function (t) {
        if (tr && hasArabic(t)) return;   /* العربي ملوش لازمة لما عندنا ترجمة */
        push(t);
      });
      var phrase = tr || normText(q);
      var andTerms = (words.length >= 2 && words.length <= 4) ? words.slice(0, 4) : (phrase ? [phrase] : []);
      return { terms: out.slice(0, 8), tr: tr, phrase: phrase, andTerms: andTerms };
    });
  }

  /* بنقول للزائر إحنا بحثنا بالكلمة دي (نص بس، مش HTML) */
  function showTranslated(tr, loose) {
    var form = document.getElementById('search-form');
    if (!form || !form.parentNode) return;
    var el = document.getElementById('tr-note');
    if (!el) {
      el = document.createElement('div');
      el.id = 'tr-note';
      el.style.cssText = 'font-size:12px;line-height:1.5;color:#6b7280;margin:4px 0 0;padding:0 2px';
      form.parentNode.insertBefore(el, form.nextSibling);
    }
    el.textContent = '';
    var line = function (txt) {
      var d = document.createElement('div');
      d.textContent = txt;   /* نص بس، مفيش HTML */
      el.appendChild(d);
    };
    if (tr && state.q) line('بنبحث بالكلمة دي: ' + tr.slice(0, 80));
    if (loose && state.q) line('مفيش مطابقة دقيقة للكلمة دي — دي أقرب حاجة عندنا، الأعلى خصمًا.');
    el.hidden = !el.childNodes.length;
  }

  function remoteTerms(q) {
    var toks = normText(q).split(' ').filter(Boolean).slice(0, 4);
    var out = [];
    var push = function (t) { if (t && out.indexOf(t) === -1) out.push(t); };
    var i = 0;
    while (i < toks.length && out.length < 8) {
      var took = false;
      for (var n = 3; n >= 2 && !took; n--) {
        if (i + n > toks.length) continue;
        var phrase = toks.slice(i, i + n).join(' ');
        if (/^[a-z0-9 ]+$/.test(phrase)) continue;
        var hit = SEARCH_SYN_IDX[phrase];
        if (hit && hit.length) { hit.slice(0, 6).forEach(push); i += n; took = true; }
      }
      if (took) continue;
      var t = toks[i];
      if (/^[a-z0-9]+$/.test(t)) { push(t); i++; continue; }
      var alts = [];
      arForms(t).forEach(function (f) {
        (SEARCH_SYN_IDX[f] || []).forEach(function (a) { if (alts.indexOf(a) === -1) alts.push(a); });
      });
      if (alts.length) alts.slice(0, 6).forEach(push);
      else push(t);
      i++;
    }
    return out.slice(0, 8);
  }

  /* ترتيب محلي احتياطي: نفس منطق الطبقات، بس على اللي رجع من الوركر.
     بنستخدمه لما الوركر ما بيرجّعش tier (نسخة قديمة) */
  function rankLocal(list, res) {
    var phrase = String(res.phrase || '').toLowerCase();
    var terms = (res.andTerms || []).filter(Boolean);
    if (!phrase && !terms.length) { state.localTier = 0; return list; }
    var scored = list.map(function (it, i) {
      var t = String(it.t || '').toLowerCase();
      var ph = !!(phrase && t.indexOf(phrase) !== -1);
      var hit = 0;
      terms.forEach(function (w) { if (t.indexOf(w) !== -1) hit++; });
      var tier = ph ? 3 : ((terms.length && hit === terms.length) ? 2 : 1);
      var pos = t.indexOf(terms[0] || phrase);
      if (pos < 0) pos = 9999;
      return { it: it, tier: tier, pos: pos, i: i };
    });
    scored.sort(function (a, b) {
      return (b.tier - a.tier) || (Math.floor(a.pos / 25) - Math.floor(b.pos / 25)) ||
        (discountPercent(b.it) - discountPercent(a.it)) || (a.i - b.i);
    });
    state.localTier = scored.length ? scored[0].tier : 0;
    return scored.map(function (x) { return x.it; });
  }

  /* ---------- الصفحة الرئيسية: أقسام أفقية ----------
     كل قسم بياخد 12 منتج من /section على الوركر (مكاش هناك 6 ساعات)،
     وأول قسم بيرسم فورًا من الطقم الجاهز top.json قبل أي نداء. */
  var RAILS = [
    { id: 'deals', title: 'عروض اليوم', all: 'index.html?view=grid', sec: 'kind=deals' },
    { id: 'deep', title: 'خصم 70% وأكثر', all: 'index.html?view=grid&disc=70', path: '/browse?sort=disc', start: 5, more: true, keep: function (it) { var d = Math.round(discountPercent(it)); return d >= 70 && d <= 85; } },
    { id: 'save', title: 'أكبر انخفاض في السعر', all: 'index.html?view=grid&sort=save', sec: 'kind=save' },
    { id: 'apparel', title: 'الأزياء', all: 'index.html?cat=apparel', sec: 'kind=cat&cat=apparel', cat: 'apparel' },
    { id: 'home', title: 'المنزل والحديقة', all: 'index.html?cat=home', sec: 'kind=cat&cat=home', cat: 'home' },
    { id: 'sports', title: 'الرياضة', all: 'index.html?cat=sports', sec: 'kind=cat&cat=sports', cat: 'sports' },
    { id: 'electronics', title: 'الإلكترونيات', all: 'index.html?cat=electronics', sec: 'kind=cat&cat=electronics', cat: 'electronics' },
    { id: 'beauty', title: 'الجمال والعناية', all: 'index.html?cat=beauty', sec: 'kind=cat&cat=beauty', cat: 'beauty' }
  ];
  var RAIL_N = 12;

  function railShell(r) {
    var sk = '';
    for (var i = 0; i < 4; i++) sk += skeletonHTML();
    return '<section class="rail-sec" data-rail="' + esc(r.id) + '">' +
      '<div class="rail-head"><h2>' + esc(r.title) + '</h2>' +
      '<a class="rail-all" href="' + esc(r.all) + '">شوف الكل</a></div>' +
      '<div class="rail" data-body="' + esc(r.id) + '">' + sk + '</div>' +
      '</section>';
  }

  function fillRail(r, items, eager) {
    var body = document.querySelector('[data-body="' + r.id + '"]');
    if (!body) return;
    if (!items.length) {
      var sec = body.parentNode;
      if (sec && sec.classList) sec.hidden = true;
      return;
    }
    var html = '';
    for (var i = 0; i < items.length; i++) html += cardHTML(items[i], eager && i < 3);
    body.innerHTML = html;
    /* الرتل RTL: أول كارت لازم يبقى ملزوق في أول المحتوى. في كروم RTL
       سكرول ليفت بيتراوح من -(scrollWidth-clientWidth) لـ 0، والصفر هو البداية */
    body.scrollLeft = 0;
    if (body.scrollWidth > body.clientWidth + 4) body.scrollLeft = 0;
  }

  /* لو الوركر وقع: نفس فكرة النسخة المحفوظة، بس لكل قسم لوحده */
  function railFallback(r) {
    return loadJSON('data/featured.json').then(function (d) {
      var items = (d.items || []).filter(function (it) {
        if (r.cat && it.c !== r.cat) return false;
        return passesQualityGuards(it);
      });
      if (r.keep) items = items.filter(r.keep);
      return items.slice(0, RAIL_N);
    }).catch(function () { return []; });
  }

  /* ---------- المحفوظات ونسخ اللينك ---------- */
  var SAVED_KEY = 'kh:saved';
  var SNAP_KEY = 'kh:saved:snap';

  function savedIds() {
    try {
      var v = JSON.parse(localStorage.getItem(SAVED_KEY) || '[]');
      return Array.isArray(v) ? v.map(String) : [];
    } catch (e) { return []; }
  }
  function isSaved(id) { return savedIds().indexOf(String(id)) !== -1; }
  function readSnaps() {
    try { var v = JSON.parse(localStorage.getItem(SNAP_KEY) || '{}'); return v && typeof v === 'object' ? v : {}; } catch (e) { return {}; }
  }
  function writeSnaps(m) { try { localStorage.setItem(SNAP_KEY, JSON.stringify(m)); } catch (e) {} }

  function toast(msg) {
    var t = document.getElementById('toast');
    if (!t) {
      t = document.createElement('div');
      t.id = 'toast';
      t.className = 'toast';
      t.setAttribute('role', 'status');
      t.setAttribute('aria-live', 'polite');
      document.body.appendChild(t);
    }
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(t._h);
    t._h = setTimeout(function () { t.classList.remove('show'); }, 1600);
  }

  function syncSaveButtons(id) {
    var on = isSaved(id);
    var list = document.querySelectorAll('[data-save="' + String(id).replace(/"/g, '') + '"]');
    for (var i = 0; i < list.length; i++) {
      list[i].setAttribute('aria-pressed', on ? 'true' : 'false');
      list[i].setAttribute('aria-label', on ? 'محفوظ' : 'حفظ في المحفوظات');
      list[i].setAttribute('title', on ? 'محفوظ' : 'حفظ في المحفوظات');
    }
  }

  function toggleSave(id) {
    id = String(id);
    var ids = savedIds();
    var at = ids.indexOf(id);
    var snaps = readSnaps();
    if (at === -1) {
      ids.push(id);
      var it = state.byId[id];
      if (it) snaps[id] = { t: it.t, p: it.p, o: it.o, i: it.i, u: it.u, c: it.c, y: it.y, _id: id };
      writeSnaps(snaps);
      toast('اتحفظ في المحفوظات');
    } else {
      ids.splice(at, 1);
      delete snaps[id];
      writeSnaps(snaps);
      toast('اتشال من المحفوظات');
    }
    try { localStorage.setItem(SAVED_KEY, JSON.stringify(ids)); } catch (e) {}
    syncSaveButtons(id);
    updateSavedCount();
    if (document.body.classList.contains('saved-mode')) renderSaved();
  }

  function productURL(id) {
    var base = location.href.split('#')[0].split('?')[0].replace(/[^/]*$/, '');
    return base + 'product.html?id=' + encodeURIComponent(id);
  }

  function fallbackCopy(text) {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '-1000px';
    document.body.appendChild(ta);
    ta.select();
    var ok = false;
    try { ok = document.execCommand('copy'); } catch (e) {}
    document.body.removeChild(ta);
    toast(ok ? 'اتنسخ اللينك' : 'مقدرناش ننسخ، جرّب تاني');
  }

  function shareLink(id) {
    var url = productURL(id);
    var it = state.byId[String(id)];
    var title = it && it.t ? it.t : 'منتج من عروضك اليومية';
    if (navigator.share) {
      /* لو الجهاز مش بيعرف يشارك (ديسكتوب غالبًا) أو المشاركة فشلت، ننسخ اللينك
         ونقول للمستخدم. لو هو اللي قفل الشيت بنفسه، منعملش حاجة */
      navigator.share({ title: title, text: title, url: url }).catch(function (e) {
        if (e && e.name === 'AbortError') return;
        fallbackCopy(url);
      });
    } else {
      fallbackCopy(url);
    }
  }

  function copyLink(id) {
    var url = productURL(id);
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(function () { toast('اتنسخ اللينك'); }, function () { fallbackCopy(url); });
    } else {
      fallbackCopy(url);
    }
  }

  function updateSavedCount() {
    var n = savedIds().length;
    var el = document.getElementById('tab-saved-count');
    if (el) { el.textContent = n ? String(n) : ''; el.hidden = !n; }
  }

  /* الشريط السفلي: بنعلّم التاب اللي إحنا فيه */
  function markTab() {
    var key = state.page === 'saved' ? 'saved' : state.page === 'seen' ? 'seen' : (state.page === 'search' || state.q) ? 'search' : 'home';
    var tabs = document.querySelectorAll('.tabbar .tab');
    for (var i = 0; i < tabs.length; i++) {
      var on = tabs[i].getAttribute('data-tab') === key;
      if (on) tabs[i].setAttribute('aria-current', 'page');
      else tabs[i].removeAttribute('aria-current');
    }
  }

  /* ---------- اللي فتحته: آخر 20 منتج على الجهاز بس ---------- */
  var SEEN_KEY = 'kh:seen';

  function readSeen() {
    try { var v = JSON.parse(localStorage.getItem(SEEN_KEY) || '[]'); return Array.isArray(v) ? v : []; } catch (e) { return []; }
  }

  function recordSeen(id) {
    var it = state.byId[String(id)];
    if (!it) return;
    var list = readSeen().filter(function (x) { return String(x && x._id) !== String(id); });
    list.unshift({ _id: String(id), t: it.t, p: it.p, o: it.o, i: it.i, u: it.u, c: it.c, y: it.y, ts: Date.now() });
    list = list.slice(0, 40);
    try { localStorage.setItem(SEEN_KEY, JSON.stringify(list)); } catch (e) {}
  }

  function renderSeen() {
    document.body.classList.add('saved-mode');
    var grid = gridEl();
    if (!grid) return Promise.resolve();
    var list = readSeen();
    grid.innerHTML = '';
    state.shown = 0;
    setTitle('اللي فتحته');
    document.title = 'اللي فتحته — عروضك اليومية';
    var sb = stateBox();
    if (!list.length) {
      if (sb) { sb.hidden = false; setState('لسه مفتحتش حاجة', 'أول ما تفتح منتج هتلاقيه هنا. بنسيب آخر 40 منتج بس.'); }
    } else {
      if (sb) sb.hidden = true;
      appendCards(list);
    }
    var tools = document.querySelector('.bar-tools');
    if (tools && !document.getElementById('clear-seen')) {
      var b = document.createElement('button');
      b.id = 'clear-seen';
      b.type = 'button';
      b.className = 'clear-list';
      b.textContent = 'امسح القائمة';
      b.addEventListener('click', function () {
        try { localStorage.removeItem(SEEN_KEY); } catch (e) {}
        toast('اتمسحت القائمة');
        renderSeen();
      });
      tools.appendChild(b);
    }
    return Promise.resolve();
  }

  /* صفحة المحفوظات: بترسم من اللقطة المحفوظة فورًا، وبعدين بتحدّث الأسعار من الوركر */
  function renderSaved() {
    document.body.classList.add('saved-mode');
    var grid = gridEl();
    if (!grid) return Promise.resolve();
    var ids = savedIds();
    var snaps = readSnaps();
    var cached = ids.map(function (id) { return snaps[id]; }).filter(Boolean);
    grid.innerHTML = '';
    state.shown = 0;
    if (cached.length) appendCards(cached);
    setTitle('المحفوظات');
    document.title = 'المحفوظات — عروضك اليومية';
    var sb = stateBox();
    if (sb) {
      if (!ids.length) {
        sb.hidden = false;
        setState('مفيش حاجات محفوظة', 'دوس على القلب على أي منتج وهتلاقيه هنا.');
      } else {
        sb.hidden = true;
      }
    }
    updateSavedCount();
    if (!ids.length) return Promise.resolve();

    var queue = ids.slice(0, 60);
    function one() {
      if (!queue.length) return Promise.resolve();
      var id = queue.shift();
      return fetch(WORKER + '/product?id=' + encodeURIComponent(id), { cache: 'no-store' })
        .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
        .then(function (d) { if (d && d.id) mapRemote(d); })
        .catch(function () {})
        .then(one);
    }
    var lanes = [];
    for (var i = 0; i < 4; i++) lanes.push(one());
    return Promise.all(lanes).then(function () {
      var fresh = savedIds().map(function (id) { return state.byId[String(id)]; }).filter(Boolean);
      if (!fresh.length) return;
      grid.innerHTML = '';
      state.shown = 0;
      appendCards(fresh);
      var box = stateBox();
      if (box) box.hidden = true;
    });
  }

  function renderRails() {
    var box = document.getElementById('rails');
    if (!box) return Promise.resolve();
    document.body.classList.add('rails-mode');
    box.hidden = false;
    var html = '';
    for (var i = 0; i < RAILS.length; i++) html += railShell(RAILS[i]);
    box.innerHTML = html;

    var instant = loadJSON('data/top.json').then(function (d) {
      var items = (d.items || []).filter(passesQualityGuards).slice(0, RAIL_N);
      if (items.length) fillRail(RAILS[0], items, true);
      return items.length > 0;
    }).catch(function () { return false; });

    function grab(url) {
      return fetch(WORKER + url, { cache: 'no-store' }).then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.json();
      }).then(function (d) { return (d.products || []).map(mapRemote).filter(passesQualityGuards); });
    }

    function one(r, i) {
      /* أول 24 في الترتيب كله 90% (نفس عروض اليوم)، فنطاق 70-85% بيبدأ من صفحة 5 */
      var start = r.start || 0;
      var url = r.path ? (r.path + '&page=' + start) : ('/section?' + r.sec);
      return grab(url)
        .then(function (list) {
          if (r.keep) list = list.filter(r.keep);
          if (r.more && list.length < RAIL_N && r.path) {
            return grab(r.path + '&page=' + (start + 1)).then(function (more) {
              if (r.keep) more = more.filter(r.keep);
              return list.concat(more);
            });
          }
          return list;
        })
        .then(function (list) {
          list = list.slice(0, RAIL_N);
          if (!list.length) throw new Error('empty');
          fillRail(r, list, i === 0);
        })
        .catch(function () {
          return railFallback(r).then(function (items) { fillRail(r, items, i === 0); });
        });
    }

    return instant.then(function () {
      /* 4 نداءات بالتوازي كحد أقصى، والباقي بعده */
      var groups = [[0, 1, 2, 3], [4, 5, 6, 7]];
      return groups.reduce(function (p, g) {
        return p.then(function () {
          return Promise.all(g.map(function (i) { return one(RAILS[i], i); }));
        });
      }, Promise.resolve());
    }).then(function () {
      var sb = stateBox();
      if (sb) sb.hidden = true;
    });
  }

  function remoteLoad(reset) {
    if (reset) { state.rpage = 0; state.exhausted = false; }
    var path = (state.q && !state.fb) ? '/search' : '/browse';
    var qs = ['page=' + state.rpage];
    if (state.cat) qs.push('cat=' + encodeURIComponent(state.cat));
    if (state.fType) {
      /* الوركر بيخزّن اسم النوع بالعربي، والقائمة بتبعث رقم الفهرس — بنحوّل الاسم قبل الطلب */
      var tyName = '';
      var tyList = (state.index && state.index.types) || [];
      for (var ti = 0; ti < tyList.length; ti++) {
        if (String(tyList[ti].y) === String(state.fType)) { tyName = tyList[ti].name || ''; break; }
      }
      if (tyName) qs.push('type=' + encodeURIComponent(tyName));
    }
    if (state.sort === 'cheap') qs.push('sort=price');
    else if (state.sort === 'save') qs.push('sort=save');
    var isSearch = !!(state.q && !state.fb);
    var termsReady = isSearch ? searchTerms(state.q) : Promise.resolve({ terms: [], tr: '' });
    return termsReady.then(function (res) {
      if (isSearch) {
        if (res.phrase) qs.push('phrase=' + encodeURIComponent(res.phrase));
        (res.andTerms || []).forEach(function (t) { qs.push('and=' + encodeURIComponent(t)); });
        res.terms.forEach(function (t) { qs.push('q=' + encodeURIComponent(t)); });
      }
      return fetch(WORKER + path + '?' + qs.join('&'), { cache: 'no-store' }).then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      }).then(function (d) {
        var raw = d.products || [];
        state.rpage++;
        if (raw.length < PAGE) state.exhausted = true;
        var list = raw.map(mapRemote).filter(function (it) { return priceMatch(it) && discMatch(it); });
        if (isSearch) {
          /* الوركر الجديد بيرتّب بنفسه وبيعطينا tier، فمنلمسش ترتيبه */
          if (typeof d.tier !== 'number') list = rankLocal(list, res);
          var tier = (typeof d.tier === 'number') ? d.tier : state.localTier;
          /* مفيش ترجمة عربي؟ منقدرش نحكم على دقة المطابقة، فمنحذّرش */
          var canJudge = !!res.tr || !hasArabic(state.q);
          showTranslated(res.tr, canJudge && tier <= 1 && raw.length > 0);
        } else {
          showTranslated('');
        }
        return list;
      });
    });
  }

  /* لما الوركر ما يردش: بنعرض نسخة محفوظة جوه الموقع نفسه */
  function useSavedSet() {
    state.remote = false;
    state.sk = false;
    state.savedSet = true;
    setMeta('نسخة محفوظة');
    return loadJSON('data/featured.json').then(function (d) {
      var q = (state.q || '').toLowerCase();
      var base = (d.items || []).filter(function (it) {
        if (state.cat && it.c !== state.cat) return false;
        return priceMatch(it) && discMatch(it);
      }).sort(function (a, b) { return discountPercent(b) - discountPercent(a); });
      var items = q ? base.filter(function (it) { return String(it.t).toLowerCase().indexOf(q) >= 0; }) : base;
      if (q && !items.length) {
        if (state.fType || state.fPrice || state.fDisc) { showEmpty(); return; }
        items = base; state.fb = true; showFallbackNote();
      }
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

  /* مفيش نتائج مطابقة: بنعرض أقرب حاجة عندنا (الأعلى خصم في نفس القسم) بدل صفحة فاضية */
  function showFallbackNote() {
    var sb = stateBox();
    if (!sb) return;
    var grid = gridEl();
    if (grid && sb.parentNode && sb.nextElementSibling !== grid) sb.parentNode.insertBefore(sb, grid);
    sb.hidden = false;
    var cn = state.cat ? (catMeta(state.cat) || {}).name : '';
    setState('مفيش نتائج مطابقة لـ «' + state.q + '»',
      'دي أقرب حاجة عندنا دلوقتي' + (cn ? ' في ' + cn : '') + ' — الأعلى خصمًا. جرّب كلمة تانية أو شوف الأقسام.');
  }

  function renderFallback() {
    state.fb = true;
    state.sk = false;
    state.exhausted = false;
    setMeta('');
    showFallbackNote();
    var g = gridEl();
    if (g) g.innerHTML = '';
    state.shown = 0;
    return remoteLoad(true).then(function (list) {
      appendCards(list);
      var sb = stateBox();
      if (sb) sb.hidden = false;
      if (!state.shown) showEmpty();
      updateMore();
    }).catch(function () { showEmpty(); });
  }

  /* أول رسم فوري: طقم جاهز صغير (data/top.json) بيترسم قبل ما الوركر يرد،
     وبعدين بيتستبدل بنتايج الوركر. بيشتغل في وضع التصفح بس — البحث بيعرض
     حالة تحميل لحد ما الوركر يرد، عشان مفيش نتايج غلط تظهر لحظة */
  function paintInstant() {
    if (state.instantDone) return Promise.resolve(false);
    state.instantDone = true;
    return loadJSON('data/top.json').then(function (d) {
      var items = (d.items || []).filter(passesQualityGuards).slice(0, 24);
      if (!items.length || state.shown) return false;
      appendCards(items);
      var sb = stateBox();
      if (sb) sb.hidden = true;
      return true;
    }).catch(function () { return false; });
  }

  /* بنستبدل الطقم الفوري بنتايج الوركر من غير ما الصفحة تنط */
  function swapGrid(list) {
    var grid = gridEl();
    if (!grid) { appendCards(list); return; }
    var y = window.pageYOffset || document.documentElement.scrollTop || 0;
    var h = grid.offsetHeight;
    if (h) grid.style.minHeight = h + 'px';   /* بنحجز نفس الطول قبل ما نمسح */
    grid.innerHTML = '';
    state.shown = 0;
    appendCards(list);
    if (y) window.scrollTo(0, y);
  }

  /* سكيليتون بنفس هيكل الكارت الحقيقي: مفيش فراغ ومفيش نطة لما النتايج توصل */
  function skeletonHTML() {
    return '<article class="card sk" aria-hidden="true">' +
      '<div class="card-media sk-media"></div>' +
      '<div class="card-body">' +
        '<h3 class="card-title sk-line"></h3>' +
        '<h3 class="card-title sk-line" style="width:70%"></h3>' +
        '<div class="price-row"><span class="sk-price"></span></div>' +
        '<div class="cta sk-cta"></div>' +
      '</div>' +
    '</article>';
  }

  function paintSkeleton(n) {
    var grid = gridEl();
    if (!grid) return;
    var html = '';
    for (var i = 0; i < n; i++) html += skeletonHTML();
    grid.innerHTML = html;
    state.sk = true;
    state.shown = 0;
  }

  function clearSkeleton() {
    if (!state.sk) return;
    state.sk = false;
    var grid = gridEl();
    if (grid) grid.innerHTML = '';
    state.shown = 0;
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
    if (reset && state.q && !state.fb) paintSkeleton(PAGE);
    var instant = (reset && state.mode === 'browse' && !state.q && !hasFilters())
      ? paintInstant() : Promise.resolve(false);
    return instant.then(function (painted) {
      return remoteLoad(reset).then(function (list) {
        state.loading = false;
        if (reset && !list.length && state.q && !state.fb) return renderFallback();
        clearSkeleton();
        if (painted) swapGrid(list); else appendCards(list);
        var sb = stateBox();
        if (sb) sb.hidden = state.shown > 0 && !state.fb;
        if (!state.shown) showEmpty();
        updateMore();
      });
    }).catch(function () {
      state.loading = false;
      clearSkeleton();
      /* النسخة المحفوظة للتصفح العادي بس: لو فيه بحث أو فلتر شغّال، الفاضي أصدق */
      if (hasFilters()) { if (!state.shown) showEmpty(); updateMore(); return; }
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
    state.fb = false;
    state.instantDone = false;
    state.shown = 0;
    state.exhausted = false;
    state.seen = {};
    var grid = gridEl();
    if (grid) grid.innerHTML = '';
    var sb = stateBox();
    if (sb) sb.hidden = true;

    /* وضع السيرفر: الوركر هو اللي بيبحث وبيتصفح، فمفيش لزوم نحمّل فهارس الأقسام
       (14 ميجا) قبل أول رسم. الفهارس دي بتتحمّل بس في الوضع المحلي */
    var run = (state.mode === 'browse' || state.remote)
      ? Promise.resolve(initCursors())
      : buildList();

    return run.then(function () {
      if (state.mode === 'browse') {
        var slugs = activeSlugs();
        var counts = 0;
        slugs.forEach(function (s) { var m = catMeta(s); counts += m ? m.count : 0; });
        setMeta(counts ? arCount(counts, 'منتج واحد', 'منتجين', 'منتجات', 'منتج') +
          ' · تحديث ' + fmtUpdated(state.index.updated) : '');
      } else if (!state.remote) {
        var word = arCount(state.items.length, 'نتيجة واحدة', 'نتيجتين', 'نتائج', 'نتيجة');
        setMeta(state.fb ? '' : (state.items.length ? (state.partial ? word + ' قريبة من «' + state.q + '»' : word) : ''));
      }
      return render(true);
    });
  }

  /* ---------- boot ---------- */
  /* حفظ/نسخ من أي كارت، بتفويض واحد على الصفحة كلها */
  document.addEventListener('click', function (e) {
    var a = e.target && e.target.closest ? e.target.closest('a.cta, a.card-media') : null;
    if (a) {
      var card = a.closest('.card[data-id]');
      if (card) recordSeen(card.getAttribute('data-id'));
      return;
    }
    var t = e.target && e.target.closest ? e.target.closest('[data-save],[data-copy],[data-share]') : null;
    if (!t) return;
    e.preventDefault();
    e.stopPropagation();
    if (t.hasAttribute('data-save')) toggleSave(t.getAttribute('data-save'));
    else if (t.hasAttribute('data-share')) shareLink(t.getAttribute('data-share'));
    else copyLink(t.getAttribute('data-copy'));
  });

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
    state.view = p.get('view') || '';
    var sortParam = p.get('sort');
    if (sortParam === 'cheap' || sortParam === 'expensive' || sortParam === 'save') state.sort = sortParam;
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
      updateSavedCount();
      markTab();
      if (state.page === 'seen' || p.get('seen')) return renderSeen();
      if (state.page === 'saved' || p.get('saved')) return renderSaved();
      if (state.page === 'search' && !state.q) {
        var sb0 = stateBox();
        if (sb0) { sb0.hidden = false; setState('دوّر على أي حاجة', 'اكتب اسم المنتج فوق، مثل watch أو شنطة أو mat.'); }
        return Promise.resolve();
      }
      if (!state.cat && !state.q && !state.fType && !state.fPrice && !state.fDisc && state.view !== 'grid') {
        return renderRails();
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
