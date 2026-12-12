(function () {
  'use strict';

  // ---------------------------------------------------------------------
  // 0. Дані товарів (вшиті сервером у <script id="products-data">)
  // ---------------------------------------------------------------------
  var CATALOG = (function () {
    try {
      return JSON.parse(document.getElementById('products-data').textContent);
    } catch (e) {
      console.error('Не вдалося прочитати дані товарів', e);
      return { products: [], currency: 'UAH' };
    }
  })();
  var PRODUCTS = CATALOG.products || [];

  function fmt(n) { return new Intl.NumberFormat('uk-UA').format(n) + ' грн'; }
  var PRODUCT = PRODUCTS[0] || null;

  // Знижка за кількість: ті самі пороги, що й на сервері (lib/products.js getQuantityDiscountPercent),
  // клієнт лише показує суму — остаточну ціну завжди перераховує сервер.
  var QTY_DISCOUNTS = CATALOG.quantityDiscounts || [];
  function getDiscountPercent(qty) {
    return QTY_DISCOUNTS.reduce(function (best, tier) {
      return qty >= tier.minQty && tier.percent > best ? tier.percent : best;
    }, 0);
  }

  // ---------------------------------------------------------------------
  // 1. UTM / джерело переходу — зберігаємо на весь сеанс
  // ---------------------------------------------------------------------
  var utm = {};
  (function captureUtm() {
    var params = new URLSearchParams(window.location.search);
    ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'fbclid'].forEach(function (key) {
      var val = params.get(key);
      if (val) utm[key] = val;
    });
    if (Object.keys(utm).length) {
      sessionStorage.setItem('tb_utm', JSON.stringify(utm));
    } else {
      try { utm = JSON.parse(sessionStorage.getItem('tb_utm') || '{}'); } catch (e) { utm = {}; }
    }
  })();

  function getCookie(name) {
    var match = document.cookie.match(new RegExp('(^| )' + name + '=([^;]+)'));
    return match ? match[2] : null;
  }

  // ---------------------------------------------------------------------
  // 2. Плавна прокрутка до блоків
  // ---------------------------------------------------------------------
  document.querySelectorAll('[data-scroll-to]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var target = document.querySelector(btn.getAttribute('data-scroll-to'));
      if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  });

  // ---------------------------------------------------------------------
  // 3. Блок 7: характеристики товару (один список, без порівняння)
  // ---------------------------------------------------------------------
  var specsListEl = document.getElementById('specs-list');

  function yn(v) { return v ? 'Є' : 'Немає'; }

  function renderSpecsList() {
    if (!specsListEl || !PRODUCT) return;
    var d = PRODUCT.details;

    function row(label, value) {
      return '<div class="spec-row"><span class="spec-row-label">' + label + '</span><span class="spec-row-value">' + value + '</span></div>';
    }

    specsListEl.innerHTML =
      row('Кількість деталей', d.pieces + ' шт') +
      row('Діаметр колії', d.trackDiameterCm + ' см') +
      row('Світлові ефекти', yn(d.light)) +
      row('Звук', d.soundType || yn(d.sound)) +
      row('Ефект пари', d.steam ? 'Є (декоративна пара з води)' : 'Немає') +
      row('Розміщення', d.mounting) +
      row('Живлення', d.battery);
  }

  renderSpecsList();

  // ---------------------------------------------------------------------
  // 5. Блок 12: форма замовлення (один товар — Premium)
  // ---------------------------------------------------------------------
  var totalEl = document.getElementById('order-total');
  var discountRowEl = document.getElementById('order-discount-row');
  var discountValueEl = document.getElementById('order-discount');
  var photoEl = document.getElementById('order-photo-img');
  var qty = 1;

  function currentProduct() { return PRODUCT; }

  function updateOrderSummary() {
    if (!PRODUCT) return;
    var subtotal = PRODUCT.price * qty;
    var discountPercent = getDiscountPercent(qty);
    var discountAmount = Math.round((subtotal * discountPercent) / 100);
    var total = subtotal - discountAmount;

    totalEl.textContent = fmt(total);
    if (discountRowEl && discountValueEl) {
      if (discountPercent > 0) {
        discountRowEl.hidden = false;
        discountValueEl.textContent = '−' + fmt(discountAmount) + ' (' + discountPercent + '%)';
      } else {
        discountRowEl.hidden = true;
      }
    }
    if (photoEl) { photoEl.src = PRODUCT.images.card; photoEl.alt = PRODUCT.fullName; }
  }

  // Плитки "скільки штук берете" — кожна одразу показує свою підсумкову
  // ціну з урахуванням знижки за кількість (ті самі пороги, що на сервері).
  var ORDER_QTY_MAX = 2;
  var qtyGridEl = document.getElementById('order-qty-grid');
  function renderOrderQtyPills() {
    if (!qtyGridEl || !PRODUCT) return;
    qtyGridEl.innerHTML = '';
    for (var n = 1; n <= ORDER_QTY_MAX; n++) {
      var discountPercent = getDiscountPercent(n);
      var subtotal = PRODUCT.price * n;
      var total = subtotal - Math.round((subtotal * discountPercent) / 100);

      var pill = document.createElement('button');
      pill.type = 'button';
      pill.className = 'qty-pill js-qty-pill';
      pill.dataset.qty = n;
      pill.classList.toggle('is-active', n === qty);
      pill.innerHTML =
        (discountPercent > 0 ? '<span class="qty-pill-badge">−' + discountPercent + '%</span>' : '') +
        '<span class="qty-pill-qty">' + n + ' шт</span>' +
        '<span class="qty-pill-price">' + fmt(total) + '</span>';
      pill.addEventListener('click', function () {
        qty = Number(this.dataset.qty);
        document.querySelectorAll('.js-qty-pill').forEach(function (el) {
          el.classList.toggle('is-active', Number(el.dataset.qty) === qty);
        });
        updateOrderSummary();
      });
      qtyGridEl.appendChild(pill);
    }
  }

  renderOrderQtyPills();
  updateOrderSummary();

  // --- Маска українського номера телефону ---
  var phoneEl = document.getElementById('f-phone');
  if (phoneEl) {
    phoneEl.addEventListener('focus', function () {
      if (!phoneEl.value) phoneEl.value = '+380';
    });
    phoneEl.addEventListener('input', function () {
      var digits = phoneEl.value.replace(/[^\d]/g, '');
      if (digits.startsWith('380')) digits = digits.slice(3);
      if (digits.startsWith('0')) digits = digits.slice(1);
      digits = digits.slice(0, 9);
      var out = '+380';
      if (digits.length) out += ' ' + digits.slice(0, 2);
      if (digits.length > 2) out += ' ' + digits.slice(2, 5);
      if (digits.length > 5) out += ' ' + digits.slice(5, 7);
      if (digits.length > 7) out += ' ' + digits.slice(7, 9);
      phoneEl.value = out;
    });
  }

  function isValidUaPhone(value) {
    var digits = value.replace(/[^\d]/g, '');
    return /^380\d{9}$/.test(digits);
  }

  // --- Відправка форми ---
  var form = document.getElementById('checkout-form');
  var errorEl = document.getElementById('form-error');
  var submitBtn = document.getElementById('submit-btn');
  var isSubmitting = false;

  function showError(msg) {
    errorEl.textContent = msg;
    errorEl.classList.add('show');
  }
  function hideError() {
    errorEl.classList.remove('show');
    errorEl.textContent = '';
  }

  if (form) {
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (isSubmitting) return;
      hideError();

      var name = document.getElementById('f-name').value.trim();
      var phone = document.getElementById('f-phone').value.trim();
      var website = document.getElementById('f-website').value;
      var product = currentProduct();

      if (name.length < 2) { showError("Будь ласка, вкажіть ваше ім'я."); return; }
      if (!isValidUaPhone(phone)) { showError('Перевірте номер телефону — формат +380 __ ___ __ __.'); return; }
      if (!product) { showError('Оберіть комплектацію.'); return; }

      isSubmitting = true;
      submitBtn.disabled = true;
      submitBtn.textContent = 'Оформлюємо…';

      var requestId = (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : String(Date.now()) + Math.random();

      fetch('/api/order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          requestId: requestId,
          productId: product.id,
          qty: qty,
          name: name,
          phone: phone,
          website: website,
          utm: utm,
          source: document.referrer || null,
          pageUrl: window.location.href,
          fbp: getCookie('_fbp'),
          fbc: getCookie('_fbc'),
        }),
      })
        .then(function (res) { return res.json().then(function (data) { return { status: res.status, data: data }; }); })
        .then(function (result) {
          if (result.status !== 200 || !result.data.ok) {
            throw new Error(result.data.error || 'Сталася помилка. Спробуйте ще раз.');
          }
          var data = result.data;
          var qs = new URLSearchParams({
            order: data.orderId,
            eventId: data.eventId,
            value: String(data.total),
            sku: product.sku,
            name: product.name,
          }).toString();
          window.location.href = '/thank-you.html?' + qs;
        })
        .catch(function (err) {
          isSubmitting = false;
          submitBtn.disabled = false;
          submitBtn.textContent = 'ОФОРМИТИ ЗАМОВЛЕННЯ';
          showError(err.message || 'Не вдалося оформити замовлення. Перевірте інтернет-з’єднання та спробуйте ще раз.');
        });
    });
  }

  // ---------------------------------------------------------------------
  // 7. Відео: автозапуск вимагає muted, тож звук вмикаємо сам, без кнопки,
  //    на першу ж взаємодію користувача зі сторінкою (клік/тап/клавіша) —
  //    браузери дозволяють розмучування лише після такого жесту.
  // ---------------------------------------------------------------------
  var video = document.getElementById('demo-video');
  if (video) {
    var unmuteOnFirstInteraction = function () {
      video.muted = false;
      video.volume = 0.15;
      video.play().catch(function () {});
      document.removeEventListener('click', unmuteOnFirstInteraction);
      document.removeEventListener('touchstart', unmuteOnFirstInteraction);
      document.removeEventListener('keydown', unmuteOnFirstInteraction);
    };
    document.addEventListener('click', unmuteOnFirstInteraction);
    document.addEventListener('touchstart', unmuteOnFirstInteraction);
    document.addEventListener('keydown', unmuteOnFirstInteraction);
  }

  // ---------------------------------------------------------------------
  // 8. Закріплена панель замовлення (мобільна)
  // ---------------------------------------------------------------------
  var stickyCta = document.getElementById('sticky-cta');
  var heroEl = document.getElementById('top');
  var orderFormEl = document.getElementById('order-form');
  if (stickyCta && heroEl && orderFormEl && 'IntersectionObserver' in window) {
    var pastHero = false;
    var nearForm = false;

    function syncSticky() {
      if (pastHero && !nearForm) stickyCta.classList.add('visible');
      else stickyCta.classList.remove('visible');
    }

    new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) { pastHero = !entry.isIntersecting; });
      syncSticky();
    }, { threshold: 0 }).observe(heroEl);

    new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) { nearForm = entry.isIntersecting; });
      syncSticky();
    }, { rootMargin: '0px 0px -40% 0px', threshold: 0 }).observe(orderFormEl);
  }

  // ---------------------------------------------------------------------
  // 9. Meta Pixel: ViewContent / InitiateCheckout
  // ---------------------------------------------------------------------
  var viewContentFired = false;
  function fireViewContent() {
    if (viewContentFired || typeof fbq !== 'function') return;
    viewContentFired = true;
    fbq('track', 'ViewContent', {
      content_ids: PRODUCT ? [PRODUCT.sku] : [],
      content_type: 'product',
      currency: CATALOG.currency || 'UAH',
      value: PRODUCT ? PRODUCT.price : undefined,
    });
  }
  if (document.readyState !== 'loading') fireViewContent();
  else document.addEventListener('DOMContentLoaded', fireViewContent);

  var initiateCheckoutFired = false;
  function fireInitiateCheckout() {
    if (initiateCheckoutFired || typeof fbq !== 'function') return;
    initiateCheckoutFired = true;
    var p = currentProduct();
    fbq('track', 'InitiateCheckout', {
      content_ids: p ? [p.sku] : [],
      content_type: 'product',
      currency: CATALOG.currency || 'UAH',
      value: p ? p.price : undefined,
    });
  }
  if (orderFormEl && 'IntersectionObserver' in window) {
    new IntersectionObserver(function (entries, obs) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) { fireInitiateCheckout(); obs.disconnect(); }
      });
    }, { threshold: 0.3 }).observe(orderFormEl);
  }

  // ---------------------------------------------------------------------
  // Таймер акції: рахує в циклі 6 годин, щоб завжди показувати короткий,
  // "гарячий" залишок (не добу), і сам перезапускається по колу.
  // ---------------------------------------------------------------------
  var timerHours = document.getElementById('timer-hours');
  var timerMinutes = document.getElementById('timer-minutes');
  var timerSeconds = document.getElementById('timer-seconds');
  if (timerHours && timerMinutes && timerSeconds) {
    var pad2 = function (n) { return String(n).padStart(2, '0'); };
    // Таймер ніколи не опускається нижче PROMO_TIMER_MIN_SEC: рахує вниз
    // у вікні [MIN, MIN+WINDOW], а по завершенні вікна стрибає назад нагору.
    var PROMO_TIMER_MIN_SEC = 5 * 3600;
    var PROMO_TIMER_WINDOW_SEC = 12 * 3600 + 37 * 60 - PROMO_TIMER_MIN_SEC;
    var updatePromoTimer = function () {
      var nowSec = Math.floor(Date.now() / 1000);
      var diff = PROMO_TIMER_MIN_SEC + (PROMO_TIMER_WINDOW_SEC - (nowSec % PROMO_TIMER_WINDOW_SEC));
      timerHours.textContent = pad2(Math.floor(diff / 3600));
      timerMinutes.textContent = pad2(Math.floor((diff % 3600) / 60));
      timerSeconds.textContent = pad2(diff % 60);
    };
    updatePromoTimer();
    setInterval(updatePromoTimer, 1000);
  }

  // ---------------------------------------------------------------------
  // Соціальний доказ: два спливаючі тости (хтось переглядає / щойно купили),
  // показуються один раз за сесію, автоматично ховаються через 4с.
  // ---------------------------------------------------------------------
  (function initSocialProofToasts() {
    var toast1 = document.getElementById('toast-viewers');
    var toast2 = document.getElementById('toast-purchase');
    if (!toast1 || !toast2) return;

    var STORAGE_KEY = 'tb_socialProofShown';
    try {
      if (sessionStorage.getItem(STORAGE_KEY)) return;
      sessionStorage.setItem(STORAGE_KEY, '1');
    } catch (e) {}

    function showToast(el) {
      el.classList.add('is-active');
      requestAnimationFrame(function () {
        requestAnimationFrame(function () {
          el.classList.add('is-visible');
        });
      });
    }

    function hideToast(el, onHidden) {
      el.classList.remove('is-visible');
      setTimeout(function () {
        el.classList.remove('is-active');
        if (onHidden) onHidden();
      }, 350);
    }

    function runStep(el, onDone) {
      var autoTimer = setTimeout(function () {
        hideToast(el, onDone);
      }, 4000);

      var closeBtn = el.querySelector('.social-toast-close');
      function onClose() {
        clearTimeout(autoTimer);
        if (closeBtn) closeBtn.removeEventListener('click', onClose);
        hideToast(el, onDone);
      }
      if (closeBtn) closeBtn.addEventListener('click', onClose);

      showToast(el);
    }

    setTimeout(function () {
      runStep(toast1, function () {
        setTimeout(function () {
          runStep(toast2, null);
        }, 6000);
      });
    }, 5000);
  })();
})();
