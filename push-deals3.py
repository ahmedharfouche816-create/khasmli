#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""عروض اليوم: نضيف صفحتين مرتّبين بالسعر (فيهم تنويع خصومات حقيقي) للقائمة قبل الخلط."""
import io, sys

def read(p):
    with io.open(p, encoding='utf-8') as f:
        return f.read()

def write(p, s):
    with io.open(p, 'w', encoding='utf-8') as f:
        f.write(s)

s = read('app.js')
if "/browse?sort=price&page=1" in s:
    print('already applied — nothing to do')
    sys.exit(0)

old = """      if (r.src) {
        return loadJSON(r.src).then(function (d) {
          var list = (d.items || []).filter(passesQualityGuards);
          if (r.keep) list = list.filter(r.keep);
          list = (r.id === 'deals') ? spreadDeals(list, RAIL_N) : list.slice(0, RAIL_N);
          if (!list.length) throw new Error('empty');
          fillRail(r, list, i === 0);
        }).catch(function () {"""
new = """      if (r.src) {
        /* عروض اليوم: ملف featured.json كله أعلى الخصومات (85-90%)، فالخلط لوحده مش كفاية.
           بنسحب كمان صفحتين مرتّبين بالسعر — فيهم خصومات من 30% لـ85% — وبنخلط الكل. */
        var extra = (r.id === 'deals')
          ? [grab('/browse?sort=price&page=1').catch(function () { return []; }),
             grab('/browse?sort=price&page=2').catch(function () { return []; })]
          : [];
        return Promise.all([loadJSON(r.src), Promise.all(extra)]).then(function (res) {
          var d = res[0] || {}, lists = res[1] || [];
          var list = (d.items || []).filter(passesQualityGuards);
          if (r.keep) list = list.filter(r.keep);
          if (r.id === 'deals') {
            lists.forEach(function (l) { list = list.concat(l); });
            list = spreadDeals(list, RAIL_N);
          } else {
            list = list.slice(0, RAIL_N);
          }
          if (!list.length) throw new Error('empty');
          fillRail(r, list, i === 0);
        }).catch(function () {"""
if s.count(old) != 1:
    raise SystemExit('FAIL: src branch not found (%d)' % s.count(old))
write('app.js', s.replace(old, new))
print('patched ok')
