p='style.css'
s=open(p,encoding='utf-8').read()
def cut(a,b=''):
    global s
    assert a in s, a[:60]
    s=s.replace(a,b,1)

# 1. dead category-chips block
cut('''/* ===== category nav ===== */
.cats{border-top:1px solid var(--line);background:transparent}
.cats-row{
  display:flex;gap:8px;overflow-x:auto;padding-top:10px;padding-bottom:10px;
  scrollbar-width:none;-ms-overflow-style:none;
}
.cats-row::-webkit-scrollbar{display:none}
.chip{
  flex:0 0 auto;border:1px solid var(--line);background:var(--surface);color:var(--text);
  border-radius:999px;padding:7px 14px;font-size:13.5px;white-space:nowrap;
}
.chip:hover{background:var(--surface-2)}
.chip[aria-current="page"]{background:var(--accent);border-color:var(--accent);color:var(--accent-ink);font-weight:500}

''')

# 2. dead .sort rules (the sort control lives inside .filter)
cut('''.sort{display:flex;align-items:center;gap:6px;font-size:13px;color:var(--muted)}
.sort select{font:inherit;font-size:13px;color:var(--text);background:var(--surface);border:1px solid var(--line);border-radius:999px;padding:6px 10px}
''')

# 3. dead .card-tools block (cards use .card-actions)
cut('''.card-tools{position:absolute;top:8px;right:8px;display:flex;gap:6px;z-index:3}
.card-tools .tool{
  width:36px;height:36px;border-radius:999px;padding:0;display:grid;place-items:center;
  border:1px solid var(--line);background:color-mix(in srgb, var(--surface) 90%, transparent);
  color:var(--text);box-shadow:var(--shadow);backdrop-filter:blur(4px);
}
.card-tools .tool:hover{background:var(--surface)}
.card-tools .tool.save[aria-pressed="true"]{background:var(--accent);border-color:var(--accent);color:var(--accent-ink)}
.card-tools .tool.save[aria-pressed="true"] svg path{fill:currentColor}
''')

# 4. dead CTA label switching
cut('.cta .lbl-short{display:none}\n')
cut('''  .cta .lbl-full{display:none}
  .cta .lbl-short{display:inline}
''')

# 5. dead pdp note
cut('''.pdp-note{color:var(--muted);font-size:13px;margin:16px 0 0}
.pdp-note span{display:block}
''')

# 6. header height: reserve the real height instead of 136px everywhere
cut('''/* بنحجز طول الهيدر من الأول، عشان الصفحة ما تنطش لما الخط/الزرار يظهروا */
.site-head{min-height:136px}''','''/* بنحجز طول الهيدر من الأول، عشان الصفحة ما تنطش لما الخط/الزرار يظهروا */
.site-head{min-height:77px}
@media (max-width:560px){.site-head{min-height:129px}}''')

# 7. polish: focus rings, press states, transitions
cut('''img{max-width:100%;display:block}''','''img{max-width:100%;display:block}
:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.search input:focus-visible,.search input:focus{outline:none}''')

cut('''.search .go:hover{filter:brightness(.94)}''','''.search .go{transition:filter .15s ease,transform .12s ease}
.search .go:hover{filter:brightness(.94)}
.search .go:active{transform:scale(.97)}
.search:focus-within{border-color:var(--accent);box-shadow:0 0 0 3px var(--accent-soft)}''')

cut('''.cta:hover{filter:brightness(.94)}''','''.cta{transition:filter .15s ease,transform .12s ease}
.cta:hover{filter:brightness(.94)}
.cta:active{transform:scale(.99)}''')

cut('''.more:hover{background:var(--surface-2)}''','''.more{transition:background .15s ease,transform .12s ease}
.more:hover{background:var(--surface-2)}
.more:active{transform:scale(.98)}''')

cut('''.card:hover{transform:translateY(-2px);box-shadow:0 2px 4px rgba(16,24,32,.06),0 14px 30px rgba(16,24,32,.08)}''','''.card:hover{transform:translateY(-2px);box-shadow:0 2px 4px rgba(16,24,32,.06),0 14px 30px rgba(16,24,32,.08)}
.card:active{transform:translateY(0)}
@media (hover:none){.card:hover{transform:none}}''')

# 8. the "searched as" note: own row under the search box
cut('''/* ===== states ===== */''','''/* سطر «بحثنا بالكلمة دي» تحت مربع البحث */
.tr-note{flex:1 1 100%;order:4;margin:0 0 4px;font-size:12px;line-height:1.5;color:var(--muted)}
.tr-note div+div{margin-top:2px}

/* ===== states ===== */''')

# 9. footer parts used by the standalone pages (disclosure, 404)
cut('''.foot-note a{color:var(--accent);text-decoration:underline}''','''.foot-note a{color:var(--accent);text-decoration:underline}
.site-foot>.foot-links{padding:0 16px 10px;flex-wrap:wrap}
.disclosure{margin:0;padding:0 16px 18px;color:var(--text);font-size:14.5px;line-height:1.75;max-width:760px}
.disclosure a{color:var(--accent);text-decoration:underline}
.foot-meta{margin:0;padding:0 16px 20px;color:var(--muted);font-size:12.5px}''')

open(p,'w',encoding='utf-8').write(s)
print('bytes',len(s.encode()),'lines',s.count(chr(10))+1)
