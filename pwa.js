/* خصملي — طبقة التطبيق: التثبيت، الوضع الليلي/النهاري، وحالة الشبكة.
   بتتحمّل في كل صفحة قبل app.js. */
(function () {
  'use strict';

  var root = document.documentElement;
  var THEME_KEY = 'theme';
  var MARK = '<svg viewBox="0 0 32 32" width="34" height="34" aria-hidden="true">' +
    '<defs><clipPath id="khpi"><path d="M3.4 2.6h10.9a2.6 2.6 0 0 1 1.84.76l13.5 13.5a2.6 2.6 0 0 1 0 3.68l-8.2 8.2a2.6 2.6 0 0 1-3.68 0L4.26 15.24A2.6 2.6 0 0 1 3.5 13.4V4.4A1.8 1.8 0 0 1 5.3 2.6z"/></clipPath></defs>' +
    '<g clip-path="url(#khpi)"><rect width="32" height="32" fill="#15b9c5"/>' +
    '<path d="M-7.40 40 L40 -7.40 L40 40 Z" fill="#0a7f97"/>' +
    '<path d="M25.17 7.43 L8.59 24.03" stroke="#fff" stroke-width="2.2"/>' +
    '<circle cx="8.8" cy="8.6" r="1.85" fill="#fc7533"/>' +
    '<circle cx="13.388" cy="13.188" r="2.4" fill="none" stroke="#fff" stroke-width="1.6"/>' +
    '<circle cx="19.612" cy="19.412" r="2.4" fill="none" stroke="#fff" stroke-width="1.6"/></g></svg>';

  /* ---------- الوضع الليلي / النهاري ---------- */
  function isDark() { return root.getAttribute('data-theme') === 'dark'; }

  function syncBar() {
    var metas = document.querySelectorAll('meta[name="theme-color"]');
    for (var i = 0; i < metas.length; i++) {
      metas[i].setAttribute('content', isDark() ? '#0b0f14' : '#fbfbfa');
    }
  }

  function syncToggle() {
    var b = document.getElementById('theme-btn');
    if (!b) return;
    var dark = isDark();
    b.setAttribute('aria-pressed', dark ? 'true' : 'false');
    b.setAttribute('aria-label', dark ? 'الوضع النهاري' : 'الوضع الليلي');
    b.setAttribute('title', dark ? 'الوضع النهاري' : 'الوضع الليلي');
    var moon = b.querySelector('.ic-moon');
    var sun = b.querySelector('.ic-sun');
    if (moon) { if (dark) moon.setAttribute('hidden', ''); else moon.removeAttribute('hidden'); }
    if (sun) { if (dark) sun.removeAttribute('hidden'); else sun.setAttribute('hidden', ''); }
  }

  function applyTheme(t, save) {
    root.setAttribute('data-theme', t);
    if (save !== false) { try { localStorage.setItem(THEME_KEY, t); } catch (e) {} }
    syncBar();
    syncToggle();
  }

  function initTheme() {
    var t = '';
    try { t = new URLSearchParams(location.search).get('theme') || ''; } catch (e) {}
    if (t !== 'dark' && t !== 'light') {
      t = '';
      try { t = localStorage.getItem(THEME_KEY) || ''; } catch (e) {}
    }
    if (t !== 'dark' && t !== 'light') {
      t = (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light';
    }
    applyTheme(t, false);
  }
  initTheme();

  document.addEventListener('click', function (e) {
    var b = e.target && e.target.closest ? e.target.closest('#theme-btn') : null;
    if (!b) return;
    e.preventDefault();
    applyTheme(isDark() ? 'light' : 'dark');
  });

  /* ---------- أدوات صغيرة ---------- */
  function toast(msg) {
    var t = document.createElement('div');
    t.className = 'toast show';
    t.textContent = msg;
    document.body.appendChild(t);
    setTimeout(function () { t.className = 'toast'; }, 2000);
    setTimeout(function () { if (t.parentNode) t.parentNode.removeChild(t); }, 2400);
  }

  function notices() {
    var box = document.getElementById('kh-notices');
    if (box) return box;
    box = document.createElement('div');
    box.id = 'kh-notices';
    box.className = 'kh-notices';
    var head = document.querySelector('.site-head');
    if (head && head.parentNode) head.parentNode.insertBefore(box, head.nextSibling);
    else document.body.insertBefore(box, document.body.firstChild);
    return box;
  }

  /* ---------- تثبيت التطبيق ---------- */
  var standalone = (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) ||
    window.navigator.standalone === true;
  var deferred = null;
  var bar = null;

  function buildBar(ios) {
    if (bar) return bar;
    bar = document.createElement('div');
    bar.className = 'install-bar';
    bar.id = 'install-bar';
    bar.setAttribute('role', 'region');
    bar.setAttribute('aria-label', 'تثبيت التطبيق');
    bar.innerHTML =
      '<span class="install-ico" aria-hidden="true">' + MARK + '</span>' +
      '<div class="install-txt">' +
        '<b>ثبّت خصملي على موبايلك</b>' +
        (ios ? '<span>من زر المشاركة في سفاري اختار «إضافة إلى الشاشة الرئيسية».</span>' : '') +
      '</div>' +
      '<button class="install-go" type="button">' + (ios ? 'تمام' : 'تثبيت') + '</button>' +
      '<button class="install-x" type="button" aria-label="إغلاق">' +
        '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>' +
      '</button>';

    var x = bar.querySelector('.install-x');
    x.addEventListener('click', hideBar);

    var go = bar.querySelector('.install-go');
    go.addEventListener('click', function () {
      if (ios || !deferred) { hideBar(); return; }
      var p = deferred;
      deferred = null;
      hideBar();
      try { p.prompt(); p.userChoice.catch(function () {}); } catch (e) {}
    });

    notices().appendChild(bar);
    return bar;
  }

  /* الشريط بيظهر في كل زيارة والموقع مش مثبت، حتى لو اتقفل قبل كده */
  function showBar(ios) {
    if (standalone) return;
    /* لو مفيش نت، شريط «مفيش نت» أهم دلوقتي — التثبيت بيستنى لما النت يرجع */
    if (!ios && navigator.onLine === false) return;
    var b = buildBar(ios);
    if (!b) return;
    requestAnimationFrame(function () {
      requestAnimationFrame(function () { b.classList.add('show'); });
    });
  }

  function hideBar() {
    if (!bar) return;
    var el = bar;
    bar = null;
    el.classList.remove('show');
    setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 260);
  }

  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    deferred = e;
    setTimeout(function () { showBar(false); }, 700);
  });

  window.addEventListener('appinstalled', function () {
    hideBar();
    toast('تم تثبيت خصملي');
  });

  /* آيفون: سفاري مش بيبعت beforeinstallprompt، فبنقول له الطريقة */
  var ua = navigator.userAgent || '';
  var isIOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  var isSafari = isIOS && !/CriOS|FxiOS|EdgiOS|OPiOS/.test(ua);
  if (isSafari) setTimeout(function () { if (!deferred) showBar(true); }, 2600);

  /* ---------- مفيش نت ---------- */
  var offBar = null;

  function showOffline() {
    if (offBar) return;
    offBar = document.createElement('div');
    offBar.className = 'offline-bar';
    offBar.id = 'offline-bar';
    offBar.innerHTML = '<b>مفيش نت</b><span>بتشوف آخر نسخة محفوظة. البحث والمنتجات الجديدة بترجع أول ما النت يرجع.</span>';
    notices().appendChild(offBar);
    requestAnimationFrame(function () { if (offBar) offBar.classList.add('show'); });
  }

  function hideOffline() {
    if (!offBar) return;
    var el = offBar;
    offBar = null;
    el.classList.remove('show');
    setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 260);
  }

  function syncNet() {
    if (navigator.onLine === false) showOffline();
    else hideOffline();
  }
  syncNet();
  window.addEventListener('kh:netdown', function () { showOffline(); });
  window.addEventListener('offline', syncNet);
  window.addEventListener('online', function () {
    hideOffline();
    toast('النت رجع');
    if (deferred) setTimeout(function () { showBar(false); }, 1200);
  });

  window.KH = window.KH || {};
  window.KH.isOffline = function () { return navigator.onLine === false; };
  window.KH.toast = toast;

  /* ---------- الشروط والأحكام: بتظهر مرة واحدة، أول زيارة بس ---------- */
  var TERMS_KEY = 'kh:terms:ok';
  var TERMS_SENTENCE = 'خصملي لا يبيع ولا يشحن. موقع مستقل لعرض أقوى خصومات علي إكسبريس، والدفع والشحن بالكامل عبر علي إكسبريس. التفاصيل في <a href="/about#terms">الشروط والأحكام</a>.';
  var termsOk = false;

  function termsAccepted() {
    if (termsOk) return true;
    try { return localStorage.getItem(TERMS_KEY) === '1'; } catch (e) { return false; }
  }

  /* العلم بيتسجل أول ما التنبيه يظهر، مش لما يتقبل: يعني بيظهر مرة واحدة بس */
  function markTermsSeen() {
    termsOk = true;
    try { localStorage.setItem(TERMS_KEY, '1'); } catch (e) {}
  }

  function showTerms() {
    if (termsAccepted()) return;
    markTermsSeen();
    var gate = document.createElement('div');
    gate.className = 'terms-gate';
    gate.id = 'terms-gate';
    gate.setAttribute('role', 'dialog');
    gate.setAttribute('aria-modal', 'true');
    gate.setAttribute('aria-labelledby', 'terms-gate-title');
    gate.innerHTML =
      '<div class="terms-card">' +
        '<h2 id="terms-gate-title">الشروط والأحكام</h2>' +
        '<p class="terms-line">' + TERMS_SENTENCE + '</p>' +
        '<div class="terms-acts">' +
          '<button class="terms-ok" type="button">موافق</button>' +
          '<a class="terms-more" href="/about#terms">اقرأ الشروط كاملة</a>' +
        '</div>' +
      '</div>';
    document.body.appendChild(gate);
    var ok = gate.querySelector('.terms-ok');
    ok.addEventListener('click', function () {
      gate.classList.remove('show');
      setTimeout(function () { if (gate.parentNode) gate.parentNode.removeChild(gate); }, 220);
    });
    requestAnimationFrame(function () {
      requestAnimationFrame(function () { gate.classList.add('show'); });
    });
    setTimeout(function () { try { ok.focus(); } catch (e) {} }, 80);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', showTerms);
  else showTerms();

  /* ---------- عامل الخدمة ---------- */
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(function () {});
    });
  }
})();
