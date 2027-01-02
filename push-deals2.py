#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""عروض اليوم: المصدر الأعمق اللي فيه تنويع خصومات هو الترتيب بالسعر، مش بالخصم."""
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

old = """        var extra = (r.id === 'deals')
          ? [grab('/browse?sort=disc&page=1').catch(function () { return []; }),
             grab('/browse?sort=disc&page=8').catch(function () { return []; })]
          : [];"""
new = """        var extra = (r.id === 'deals')
          ? [grab('/browse?sort=price&page=1').catch(function () { return []; }),
             grab('/browse?sort=price&page=2').catch(function () { return []; })]
          : [];"""
if s.count(old) != 1:
    raise SystemExit('FAIL: extras block not found (%d)' % s.count(old))
write('app.js', s.replace(old, new))
print('patched ok')
