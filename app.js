/* خصملي — يرسم الكوبونات من coupons.json. مفيش تتبع، مفيش طلبات خارجية. */
(function () {
  var body = document.body;
  var pageCat = body.getAttribute('data-category') || '';
  var listEl = document.getElementById('codes');
  var emptyEl = document.getElementById('empty');
  var samplesWrap = document.getElementById('samples');
  var updatedEls = document.querySelectorAll('[data-updated]');

  var AR_MONTHS = ['يناير','فبراير','مارس','أبريل','مايو','يونيو','يوليو','أغسطس','سبتمبر','أكتوبر','نوفمبر','ديسمبر'];

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function fmtDate(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    return d.getDate() + ' ' + AR_MONTHS[d.getMonth()] + ' ' + d.getFullYear();
  }

  function isExpired(c) {
    if (!c.expires) return false;
    var d = new Date(c.expires + 'T23:59:59');
    return !isNaN(d.getTime()) && d.getTime() < Date.now();
  }

  /* كل لينك خارجي بيتبني من مكان واحد: لو click_base متسجل في coupons.json
     (لينك الـ Worker بعد ما يتشغل) بيتحول له، وإلا بيروح لينك الكوبون نفسه. */
  function outbound(c, meta) {
    var base = (meta && meta.click_base) || '';
    if (base) return base + encodeURIComponent(c.id);
    return c.url || (meta && meta.fallback_url) || 'https://www.aliexpress.com/';
  }

  function condLine(c) {
    var bits = [];
    if (c.min_spend) bits.push(esc(c.min_spend));
    if (c.expires) bits.push('ينتهي ' + fmtDate(c.expires));
    return bits.join(' · ');
  }

  var MARK = '<svg viewBox="0 0 48 48" width="30" height="30" aria-hidden="true">' +
    '<path d="M13 17h22l-2 20H15z" fill="none" stroke="#cfcabf" stroke-width="2.4" stroke-linejoin="round"/>' +
    '<path d="M19 17v-3a5 5 0 0 1 10 0v3" fill="none" stroke="#cfcabf" stroke-width="2.4" stroke-linecap="round"/></svg>';

  function miniCard(c) {
    var note = [];
    if (c.min_spend) note.push(esc(c.min_spend));
    if (c.expires) note.push('ينتهي ' + fmtDate(c.expires));
    var right = c.sample ? '<span class="mini-code" style="color:#8a6100;background:#fff8ea;border-color:#f0dcae">مثال</span>'
                         : '<span class="mini-code">' + esc(c.code) + '</span>';
    return '<div class="mini-card">' +
      '<div class="mini-val">' + esc(c.discount || '—') + '</div>' +
      '<div class="mini-body"><b>' + esc(c.title || '') + '</b>' +
      (note.length ? '<span>' + note.join(' · ') + '</span>' : '') + '</div>' +
      right + '</div>';
  }

  function productCard(c, meta) {
    var sample = !!c.sample;
    var badge = '<span class="pbadge' + (sample ? ' is-sample' : '') + '">' + esc(c.discount || '') + '</span>';
    var media = '<div class="pcard-media">' + badge +
      (c.image ? '<img src="' + esc(c.image) + '" alt="" loading="lazy">' : MARK) + '</div>';
    var priceHtml = '';
    if (c.price) {
      priceHtml = '<div class="price"><b>' + esc(c.price) + '</b>' +
        (c.old_price ? '<s>' + esc(c.old_price) + '</s>' : '') + '</div>';
    }
    var note = [];
    if (c.min_spend) note.push(esc(c.min_spend));
    if (c.expires) note.push('ينتهي ' + fmtDate(c.expires));
    var row = sample
      ? '<div class="crow is-sample"><span class="cnote">بدون كود — مثال توضيحي</span></div>'
      : '<div class="crow"><code>' + esc(c.code) + '</code>' +
        '<button class="copy-ico" type="button" data-code="' + esc(c.code) + '" data-link="' + esc(outbound(c, meta)) + '" data-id="' + esc(c.id) + '" title="انسخ الكود وافتح المتجر في تاب جديد" aria-label="انسخ الكود وافتح المتجر في تاب جديد">' +
        '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M15 9V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h3" fill="none" stroke="currentColor" stroke-width="1.7"/></svg>' +
        '</button></div>';
    var cta = sample
      ? '<span class="cta is-off">مثال</span>'
      : '<a class="cta" href="' + esc(outbound(c, meta)) + '" target="_blank" rel="nofollow sponsored noopener" data-code="' + esc(c.code) + '">انسخ الكود واشترِ</a>';
    return '<article class="pcard">' + media +
      '<div class="pcard-body">' +
        '<h3>' + esc(c.title || '') + '</h3>' +
        priceHtml +
        (note.length ? '<p class="pcard-note">' + note.join(' · ') + '</p>' : '') +
        row + cta +
      '</div></article>';
  }

  function copy(text, btn, label) {
    function done() {
      btn.textContent = 'اتنسخ الكود ✓';
      btn.classList.add('done');
      setTimeout(function () { btn.textContent = label; btn.classList.remove('done'); }, 2000);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, function () { fallback(); });
    } else { fallback(); }
    function fallback() {
      var t = document.createElement('textarea');
      t.value = text; t.setAttribute('readonly', '');
      t.style.position = 'absolute'; t.style.insetInlineStart = '-9999px';
      document.body.appendChild(t); t.select();
      try { document.execCommand('copy'); done(); } catch (e) {}
      document.body.removeChild(t);
    }
  }

  /* فتح المتجر مع منع فتح تابين لو اتنين كليك ورا بعض على نفس الكارت */
  var lastOpen = {};
  function openOnce(id, link) {
    var now = Date.now();
    if (lastOpen[id] && now - lastOpen[id] < 1500) return false;
    lastOpen[id] = now;
    window.open(link, '_blank', 'noopener');
    return true;
  }

  /* الزرار الواحد: اللينك بيفتح في تاب جديد لوحده (target=_blank)، وهنا بننسخ الكود
     في نفس اللحظة. لو النسخ فشل، المتجر مفتوح برضه. */
  /* الوضع الليلي: بيتحفظ في المتصفح */
  var themeBtn = document.getElementById('theme-btn');
  var saved = null;
  try { saved = localStorage.getItem('khasmli-theme'); } catch (e) {}
  if (saved) document.documentElement.setAttribute('data-theme', saved);
  if (themeBtn) themeBtn.addEventListener('click', function () {
    var next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    try { localStorage.setItem('khasmli-theme', next); } catch (e) {}
  });

  document.addEventListener('click', function (e) {
    var ci = e.target.closest ? e.target.closest('.copy-ico[data-code]') : null;
    if (ci) {
      openOnce(ci.getAttribute('data-id') || ci.getAttribute('data-code'), ci.getAttribute('data-link'));
      copy(ci.getAttribute('data-code'), ci, ci.innerHTML);
      return;
    }
    var btn = e.target.closest ? e.target.closest('.go-one[data-code]') : null;
    if (!btn) return;
    var card = btn.closest ? btn.closest('.pcard, .code-card') : null;
    var gid = card ? (card.querySelector('.copy-ico[data-id]') || {}).getAttribute?.('data-id') : null;
    if (gid) lastOpen[gid] = Date.now();
    var code = btn.getAttribute('data-code');
    var label = btn.getAttribute('data-label') || btn.textContent;
    btn.setAttribute('data-label', label);
    copy(code, btn, label);
  });


  /* صندوق لينك المنتج: بيتحقق من اللينك، وبيستخدم product_base لما يتسجل. */
  var pasteForm = document.getElementById('paste-form');
  if (pasteForm) {
    var pasteInput = document.getElementById('paste-url');
    var pasteMsg = document.getElementById('paste-msg');
    var META = null;
    var asUrl = function (raw) {
      var v = String(raw || '').trim();
      if (!v) return null;
      if (!/^https?:\/\//i.test(v)) v = 'https://' + v;
      var u;
      try { u = new URL(v); } catch (e) { return null; }
      if (!/(^|\.)aliexpress\.com$/i.test(u.hostname)) return null;
      return u;
    };
    var openLink = function (href) {
      var base = (META && META.product_base) || '';
      window.open(base ? base + encodeURIComponent(href) : href, '_blank', 'noopener');
    };
    pasteForm.addEventListener('submit', function (e) {
      e.preventDefault();
      var raw = String(pasteInput.value || '').trim();
      if (!raw) {
        pasteMsg.className = 'paste-msg err';
        pasteMsg.textContent = 'الصق لينك المنتج أو اكتب اسمه.';
        return;
      }
      var looksLikeLink = /\//.test(raw) || /\./.test(raw);
      if (looksLikeLink) {
        var u = asUrl(raw);
        if (!u) {
          pasteMsg.className = 'paste-msg err';
          pasteMsg.textContent = 'ده مش لينك من علي إكسبريس.';
          return;
        }
        if (!/\/item\//i.test(u.pathname)) {
          pasteMsg.className = 'paste-msg err';
          pasteMsg.textContent = 'ده لينك مش منتج. لينك المنتج فيه aliexpress.com/item/';
          return;
        }
        pasteMsg.className = 'paste-msg ok';
        pasteMsg.textContent = 'فاتح المنتج على علي إكسبريس. السعر النهائي بيزيد بالشحن والجمارك.';
        openLink(u.href);
        return;
      }
      if (raw.length < 3) {
        pasteMsg.className = 'paste-msg err';
        pasteMsg.textContent = 'اكتب اسم المنتج كامل.';
        return;
      }
      var search = 'https://www.aliexpress.com/w/wholesale-' + encodeURIComponent(raw).replace(/%20/g, '-') + '.html';
      pasteMsg.className = 'paste-msg ok';
      pasteMsg.textContent = 'فتحنا بحث علي إكسبريس بالاسم ده. السعر النهائي بيزيد بالشحن والجمارك.';
      openLink(search);
    });
    window.__setPasteMeta = function (m) { META = m; };
  }

  var dataSrc = body.getAttribute('data-source') || 'coupons.json';
  fetch(dataSrc, { cache: 'no-cache' })
    .then(function (r) { if (!r.ok) throw new Error('http ' + r.status); return r.json(); })
    .then(function (data) {
      var meta = data || {};
      if (window.__setPasteMeta) window.__setPasteMeta(meta);
      var all = (meta.coupons || []).filter(function (c) { return c && !isExpired(c); });
      if (pageCat) all = all.filter(function (c) { return c.category === pageCat; });
      var real = all.filter(function (c) { return !c.sample; });
      var samples = all.filter(function (c) { return c.sample; });

      if (updatedEls.length) {
        var when = meta.updated ? fmtDate(meta.updated) : '';
        for (var i = 0; i < updatedEls.length; i++) {
          updatedEls[i].textContent = when ? 'آخر تحديث ' + when : '';
        }
      }

      var shown = real;
      if (listEl) {
        listEl.innerHTML = shown.filter(function (c) { return !c.grid_only; }).map(miniCard).join('');
        if (emptyEl) emptyEl.hidden = real.length > 0;
      }
      /* الشيبس بتتحسب من البيانات بس. مفيش بيانات = مفيش شيبس. */
      var chipsEl = document.getElementById('chips');
      if (chipsEl) {
        var chips = [];
        if (real.length) {
          chips.push(real.length + ' كوبون شغال');
          var best = 0;
          real.forEach(function (c) {
            var m = /(\d+)\s*%/.exec(String(c.discount || ''));
            if (m && +m[1] > best) best = +m[1];
          });
          if (best > 0) chips.push('توفير حتى ' + best + '%');
          if (real.some(function (c) { return c.free_shipping; })) chips.push('شحن مجاني');
        }
        chipsEl.innerHTML = chips.map(function (t) { return '<span class="tchip">' + esc(t) + '</span>'; }).join('');
        chipsEl.hidden = chips.length === 0;
      }

      var colsEl = document.getElementById('cols');
      if (colsEl) colsEl.classList.toggle('is-empty', shown.length === 0);
      var gridEl = document.getElementById('grid');
      var gridEmpty = document.getElementById('grid-empty');
      if (gridEl) {
        gridEl.innerHTML = shown.map(function (c) { return productCard(c, meta); }).join('');
        if (gridEmpty) gridEmpty.hidden = shown.length > 0;
      }
    })
    .catch(function () {
      if (emptyEl) emptyEl.hidden = false;
    });
})();
