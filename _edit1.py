import re
p='app.js'
src=open(p,encoding='utf-8').read()

def drop_func(src,name):
    m=re.search(r'\n  function '+name+r'\s*\(',src)
    if not m: raise SystemExit('not found: '+name)
    i=src.index('{',m.start())
    d=0
    j=i
    while True:
        c=src[j]
        if c=='{': d+=1
        elif c=='}':
            d-=1
            if d==0: break
        j+=1
    end=j+1
    while end<len(src) and src[end]=='\n': end+=1
    return src[:m.start()+1]+src[end:]

for n in ['fromRow','initCursors','ensureHead','pull','loadIdxRows','hydrate','sortList','buildList','renderChips','pickInterleaved','primeFirstScreen','fillPending','typeMatch']:
    src=drop_func(src,n)

for c in [
 '  /* ---------- وضع التصفح: دمج الأقسام بالخصم ---------- */\n',
 '  /* ---------- وضع القائمة: فلترة وبحث على الكتالوج كله ---------- */\n',
 '  /* فهرس البحث: عنوان وسعر ونوع بس (صغير)، وبيانات العرض بتتجاب للمعروض فقط */\n',
 '  /* بنجيب اللينك والصورة للعناصر اللي هتتعرض بس، من صفحات القسم */\n',
 '  /* ممنوع أكتر من كرتين ورا بعض من نفس النوع، مع الحفاظ على ترتيب الخصم */\n',
 '  /* أول شاشة: ملف صغير فيه أول منتجات الموقع بالخصم */\n',
]:
    src=src.replace(c,'')

a=src.index('  function render(reset) {')
b=src.index('  function showEmpty() {')
src=src[:a]+'  function render(reset) {\n    return renderRemote(reset);\n  }\n\n'+src[b:]

old_um='''  function updateMore() {
    var more = moreEl();
    if (!more) return;
    var left = state.pending.length;
    more.hidden = state.exhausted && left === 0;
    more.textContent = state.mode === 'browse' ? 'عرض المزيد' : ('عرض المزيد' + (left ? ' (' + left + ')' : ''));
  }'''
new_um='''  function updateMore() {
    var more = moreEl();
    if (!more) return;
    more.hidden = !!state.exhausted;
  }'''
assert old_um in src
src=src.replace(old_um,new_um)

old_run='''    /* وضع السيرفر: الوركر هو اللي بيبحث وبيتصفح، فمفيش لزوم نحمّل فهارس الأقسام
       (14 ميجا) قبل أول رسم. الفهارس دي بتتحمّل بس في الوضع المحلي */
    var run = (state.mode === 'browse' || state.remote)
      ? Promise.resolve(initCursors())
      : buildList();

    return run.then(function () {
      if (state.mode === 'browse') {
        var slugs = activeSlugs();
        var counts = 0;
        slugs.forEach(function (s) { var m = catMeta(s); counts += m ? m.count : 0; });
        setMeta(counts ? arCount(counts, 'منتج واحد', 'منتجان', 'منتجات', 'منتج') +
          ' · تحديث ' + fmtUpdated(state.index.updated) : '');
      } else if (!state.remote) {
        var word = arCount(state.items.length, 'نتيجة واحدة', 'نتيجتان', 'نتائج', 'نتيجة');
        setMeta(state.fb ? '' : (state.items.length ? (state.partial ? word + ' قريبة من «' + state.q + '»' : word) : ''));
      }
      return render(true);
    });'''
new_run='''    /* الوركر هو اللي بيبحث وبيتصفح، فمفيش لزوم نحمّل فهارس الأقسام قبل أول رسم */
    if (state.mode === 'browse') {
      var counts = 0;
      activeSlugs().forEach(function (s) { var m = catMeta(s); counts += m ? m.count : 0; });
      setMeta(counts ? arCount(counts, 'منتج واحد', 'منتجان', 'منتجات', 'منتج') +
        ' · تحديث ' + fmtUpdated(state.index.updated) : '');
    }
    return render(true);'''
assert old_run in src
src=src.replace(old_run,new_run)

old_sug="      var sug = suggestWords(state.searchCacheAll || []);"
new_sug="      var sug = suggestWords(Object.keys(state.byId).map(function (k) { return state.byId[k]; }));"
assert old_sug in src
src=src.replace(old_sug,new_sug)

for line in ['    cursors: [],\n','    searchCache: {},\n','    lastTypes: [],\n','    pending: [],\n','    items: [],\n','    seen: {},\n']:
    src=src.replace(line,'')

open(p,'w',encoding='utf-8').write(src)
print("lines now:",src.count('\n')+1,"bytes:",len(src.encode()))
