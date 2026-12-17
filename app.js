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

  function cardHTML(c, meta) {
    var sample = !!c.sample;
    var cls = 'code-card' + (sample ? ' sample' : '');
    var badge = sample ? '<span class="badge">مثال</span>' : '';
    var codeBtn = sample
      ? '<span class="code-btn is-sample">كود تجريبي</span>'
      : '<button class="code-btn" type="button" data-code="' + esc(c.code) + '">' + esc(c.code) + '</button>';
    return '' +
      '<article class="' + cls + '">' +
        '<div class="code-val">' + esc(c.discount || '') + '</div>' +
        '<div class="code-body">' +
          '<h3>' + esc(c.title || '') + badge + '</h3>' +
          (condLine(c) ? '<p class="code-cond">' + condLine(c) + '</p>' : '') +
        '</div>' +
        '<div class="code-act">' + codeBtn +
          '<a class="go" href="' + esc(outbound(c, meta)) + '" target="_blank" rel="nofollow sponsored noopener">اذهب للمتجر</a>' +
        '</div>' +
      '</article>';
  }

  function copy(text, btn) {
    function done() {
      btn.textContent = 'اتنسخ ✓';
      btn.classList.add('done');
      setTimeout(function () { btn.textContent = text; btn.classList.remove('done'); }, 1800);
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

  document.addEventListener('click', function (e) {
    var btn = e.target.closest ? e.target.closest('.code-btn[data-code]') : null;
    if (btn) copy(btn.getAttribute('data-code'), btn);
  });


  /* صندوق لينك المنتج: بيتحقق من اللينك، وبيستخدم product_base لما يتسجل. */
  var pasteForm = document.getElementById('paste-form');
  if (pasteForm) {
    var pasteInput = document.getElementById('paste-url');
    var pasteMsg = document.getElementById('paste-msg');
    var META = null;
    var isAliProduct = function (raw) {
      var v = String(raw || '').trim();
      if (!v) return null;
      if (!/^https?:\/\//i.test(v)) v = 'https://' + v;
      var u;
      try { u = new URL(v); } catch (e) { return null; }
      if (!/(^|\.)aliexpress\.com$/i.test(u.hostname)) return null;
      if (!/\/item\//i.test(u.pathname)) return null;
      return u.href;
    };
    pasteForm.addEventListener('submit', function (e) {
      e.preventDefault();
      var clean = isAliProduct(pasteInput.value);
      if (!clean) {
        pasteMsg.className = 'paste-msg err';
        pasteMsg.textContent = 'ده مش لينك منتج من علي إكسبريس. اللينك بيكون فيه aliexpress.com/item/';
        return;
      }
      var base = (META && META.product_base) || '';
      if (base) {
        pasteMsg.className = 'paste-msg ok';
        pasteMsg.textContent = 'فاتح المنتج على علي إكسبريس…';
        window.open(base + encodeURIComponent(clean), '_blank', 'noopener');
      } else {
        pasteMsg.className = 'paste-msg ok';
        pasteMsg.textContent = 'اللينك صح. الأسعار هتظهر هنا أول ما نوصّل الاتصال بعلي إكسبريس. السعر النهائي بيزيد بالشحن والجمارك.';
      }
    });
    window.__setPasteMeta = function (m) { META = m; };
  }

  fetch('coupons.json', { cache: 'no-cache' })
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

      if (listEl) {
        if (real.length) {
          listEl.innerHTML = real.map(function (c) { return cardHTML(c, meta); }).join('');
          if (emptyEl) emptyEl.hidden = true;
        } else {
          listEl.innerHTML = '';
          if (emptyEl) emptyEl.hidden = false;
        }
      }
      if (samplesWrap && samples.length) {
        samplesWrap.innerHTML = samples.map(function (c) { return cardHTML(c, meta); }).join('');
        var sec = samplesWrap.closest ? samplesWrap.closest('section') : null;
        if (sec) sec.hidden = false; else samplesWrap.hidden = false;
      }
    })
    .catch(function () {
      if (emptyEl) emptyEl.hidden = false;
    });
})();
