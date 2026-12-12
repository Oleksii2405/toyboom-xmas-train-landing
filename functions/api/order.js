// Cloudflare Pages Function — єдиний динамічний ендпоінт лендингу.
// Усе решта (HTML/CSS/JS/фото) віддається як статика з dist/, зібраного scripts/build.js.
import catalog from '../../data/products.json';

const MIN_INTERVAL_MS = 15000;
const DEDUPE_TTL_MS = 10 * 60 * 1000;

// Best-effort анти-спам: живе, поки "теплий" воркер; під високим навантаженням
// на різних edge-нодах межа може не спрацювати для кожного окремого запиту —
// це прийнятний компроміс для лендингу без KV/Durable Objects.
const lastSubmitByIp = new Map();
const seenRequestIds = new Map();

function cleanupDedupe() {
  const now = Date.now();
  for (const [id, ts] of seenRequestIds) {
    if (now - ts > DEDUPE_TTL_MS) seenRequestIds.delete(id);
  }
}

function getProductById(id) {
  return catalog.products.find((p) => p.id === id) || null;
}

function getQuantityDiscountPercent(qty) {
  const tiers = catalog.quantityDiscounts || [];
  return tiers.reduce((best, tier) => (qty >= tier.minQty && tier.percent > best ? tier.percent : best), 0);
}

function normalizePhone(raw) {
  if (!raw) return null;
  const digits = String(raw).replace(/[^\d]/g, '');
  let normalized = digits;
  if (normalized.startsWith('380')) normalized = '+' + normalized;
  else if (normalized.startsWith('0')) normalized = '+38' + normalized;
  else if (!normalized.startsWith('+')) normalized = '+' + normalized;
  return normalized;
}

function isValidUaPhone(raw) {
  const normalized = normalizePhone(raw);
  return !!normalized && /^\+380\d{9}$/.test(normalized);
}

function isValidName(raw) {
  if (!raw) return false;
  const trimmed = String(raw).trim();
  return trimmed.length >= 2 && trimmed.length <= 80;
}

function randomOrderId() {
  const bytes = crypto.getRandomValues(new Uint8Array(5));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

async function sha256Hex(value) {
  const data = new TextEncoder().encode(String(value).trim().toLowerCase());
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

async function sendTelegramOrder(order, env) {
  const token = env.TELEGRAM_BOT_TOKEN;
  const chatId = env.TELEGRAM_CHAT_ID;
  if (!token || !chatId) {
    return { ok: false, skipped: true, reason: 'TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID не налаштовані' };
  }

  const lines = [
    `🆕 *Нове замовлення* #${order.orderId}`,
    `🕒 ${order.createdAt}`,
    ``,
    `👤 ${order.name}`,
    `📞 ${order.phone}`,
    ``,
    `🚂 ${order.productName} (${order.sku})`,
    `Кількість: ${order.qty}`,
    `Ціна за од.: ${order.unitPrice} грн`,
    order.discountPercent ? `Знижка за кількість: -${order.discountPercent}% (-${order.discountAmount} грн)` : null,
    `Сума: *${order.total} грн*`,
    ``,
    order.utm && Object.keys(order.utm).length
      ? `📊 UTM: ${Object.entries(order.utm).map(([k, v]) => `${k}=${v}`).join(', ')}`
      : null,
    order.source ? `🔗 Джерело: ${order.source}` : null,
  ].filter(Boolean);

  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text: lines.join('\n'), parse_mode: 'Markdown' }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) return { ok: false, error: data.description || `HTTP ${res.status}` };
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

function base64url(bytes) {
  let str = typeof bytes === 'string' ? bytes : btoa(String.fromCharCode(...new Uint8Array(bytes)));
  return str.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function pemToArrayBuffer(pem) {
  const b64 = pem.replace(/-----BEGIN PRIVATE KEY-----/, '').replace(/-----END PRIVATE KEY-----/, '').replace(/\s+/g, '');
  const raw = atob(b64);
  const buf = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) buf[i] = raw.charCodeAt(i);
  return buf.buffer;
}

async function getGoogleAccessToken(env) {
  const email = env.GOOGLE_SERVICE_ACCOUNT_EMAIL;
  const privateKeyPem = (env.GOOGLE_PRIVATE_KEY || '').replace(/\\n/g, '\n');

  const header = { alg: 'RS256', typ: 'JWT' };
  const now = Math.floor(Date.now() / 1000);
  const claims = {
    iss: email,
    scope: 'https://www.googleapis.com/auth/spreadsheets',
    aud: 'https://oauth2.googleapis.com/token',
    exp: now + 3600,
    iat: now,
  };

  const encHeader = base64url(new TextEncoder().encode(JSON.stringify(header)));
  const encClaims = base64url(new TextEncoder().encode(JSON.stringify(claims)));
  const signInput = `${encHeader}.${encClaims}`;

  const key = await crypto.subtle.importKey(
    'pkcs8',
    pemToArrayBuffer(privateKeyPem),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(signInput));
  const jwt = `${signInput}.${base64url(signature)}`;

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: jwt,
    }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error_description || `token HTTP ${res.status}`);
  return data.access_token;
}

async function appendOrderToSheet(order, env) {
  if (!env.GOOGLE_SERVICE_ACCOUNT_EMAIL || !env.GOOGLE_PRIVATE_KEY || !env.GOOGLE_SHEET_ID) {
    return { ok: false, skipped: true, reason: 'Google Sheets не налаштовано' };
  }
  try {
    const accessToken = await getGoogleAccessToken(env);
    const tab = env.GOOGLE_SHEET_TAB_NAME || 'Заявки';
    const url = `https://sheets.googleapis.com/v4/spreadsheets/${env.GOOGLE_SHEET_ID}/values/${encodeURIComponent(tab)}!A:M:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        values: [[
          order.orderId,
          order.createdAt,
          order.name,
          order.phone,
          order.productName,
          order.sku,
          order.qty,
          order.unitPrice,
          order.discountPercent ? `${order.discountPercent}%` : '',
          order.total,
          order.utm?.utm_source || '',
          order.utm?.utm_medium || '',
          order.utm?.utm_campaign || '',
        ]],
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, error: data.error?.message || `HTTP ${res.status}` };
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

// Спільний лід-приймач (Google Apps Script), вже підключений до того самого Google Sheet
// і Telegram-бота, що й лендинг driftfly.online (той самий бренд, та сама людина приймає заявки).
// Формат payload — точно той, що шле driftfly: лише product відрізняє товар.
const SHARED_LEADS_ENDPOINT =
  'https://script.google.com/macros/s/AKfycbxnwb5TQl5jqQnlHGNjR1PWBjKtaaADlGtBuEUAl2K7d7RPFf-JiUZ-PvrENrd4b_Bz/exec';

// Коротка назва товару саме для спільної таблиці лідів (щоб рядок одразу
// впізнавався серед заявок з інших лендингів) — не плутати з повною назвою
// товару (order.productName), яка й далі йде в Telegram/Sheets цього проєкту.
const SHARED_LEADS_PRODUCT_LABEL = 'Різдвяний потяг, радіус 89 сантиметрів';

async function forwardToSharedLeadsSheet(order) {
  try {
    const res = await fetch(SHARED_LEADS_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({
        name: order.name,
        phone: order.phone,
        qty: order.qty,
        total: order.total,
        product: SHARED_LEADS_PRODUCT_LABEL,
        source: 'landing',
      }),
    });
    const text = await res.text();
    let data = {};
    try {
      data = JSON.parse(text);
    } catch {
      // відповідь не JSON — вважаємо помилкою нижче
    }
    if (!data.success) return { ok: false, error: data.message || `HTTP ${res.status}` };
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

async function sendPurchaseEvent({ eventId, order, clientIp, userAgent, fbp, fbc, sourceUrl }, env) {
  if (!env.META_PIXEL_ID || !env.META_CAPI_ACCESS_TOKEN) {
    return { ok: false, skipped: true, reason: 'META_PIXEL_ID / META_CAPI_ACCESS_TOKEN не налаштовані' };
  }
  const userData = { client_ip_address: clientIp, client_user_agent: userAgent };
  if (order.phone) userData.ph = [await sha256Hex(order.phone.replace(/[^\d]/g, ''))];
  if (fbp) userData.fbp = fbp;
  if (fbc) userData.fbc = fbc;

  const body = {
    data: [{
      event_name: 'Purchase',
      event_time: Math.floor(Date.now() / 1000),
      event_id: eventId,
      event_source_url: sourceUrl,
      action_source: 'website',
      user_data: userData,
      custom_data: {
        currency: 'UAH',
        value: order.total,
        content_ids: [order.sku],
        contents: [{ id: order.sku, quantity: order.qty, item_price: order.unitPrice }],
        content_type: 'product',
      },
    }],
  };
  if (env.META_TEST_EVENT_CODE) body.test_event_code = env.META_TEST_EVENT_CODE;

  try {
    const res = await fetch(`https://graph.facebook.com/v21.0/${env.META_PIXEL_ID}/events?access_token=${env.META_CAPI_ACCESS_TOKEN}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, error: data.error?.message || `HTTP ${res.status}` };
    return { ok: true, data };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

export async function onRequestPost(context) {
  const { request, env } = context;
  cleanupDedupe();

  const ip = request.headers.get('cf-connecting-ip') || 'unknown';
  let body = {};
  try {
    body = await request.json();
  } catch {
    return json({ ok: false, error: 'Невірний формат запиту.' }, 400);
  }

  if (body.website) {
    return json({ ok: true, orderId: 'ignored' });
  }

  const requestId = String(body.requestId || '').slice(0, 64);
  if (requestId && seenRequestIds.has(requestId)) {
    const prev = seenRequestIds.get(requestId);
    return json({ ok: true, orderId: prev.orderId, duplicate: true });
  }

  const now = Date.now();
  const last = lastSubmitByIp.get(ip);
  if (last && now - last < MIN_INTERVAL_MS) {
    return json({ ok: false, error: 'Забагато запитів. Спробуйте за кілька секунд.' }, 429);
  }

  const { productId, qty, name, phone, utm, source } = body;

  const product = getProductById(productId);
  if (!product) return json({ ok: false, error: 'Невідома комплектація товару.' }, 400);

  const qtyNum = Number.parseInt(qty, 10);
  if (!Number.isFinite(qtyNum) || qtyNum < 1 || qtyNum > 20) {
    return json({ ok: false, error: 'Некоректна кількість товару.' }, 400);
  }
  if (!isValidName(name)) return json({ ok: false, error: "Вкажіть, будь ласка, ваше ім'я." }, 400);
  if (!isValidUaPhone(phone)) return json({ ok: false, error: 'Перевірте номер телефону — він має бути українським.' }, 400);

  const unitPrice = product.price;
  const subtotal = unitPrice * qtyNum;
  const discountPercent = getQuantityDiscountPercent(qtyNum);
  const discountAmount = Math.round((subtotal * discountPercent) / 100);
  const total = subtotal - discountAmount;

  const orderId = randomOrderId();
  const eventId = `purchase_${orderId}`;
  const createdAt = new Date().toISOString();

  const order = {
    orderId,
    eventId,
    createdAt,
    productId: product.id,
    productName: product.fullName,
    sku: product.sku,
    qty: qtyNum,
    unitPrice,
    subtotal,
    discountPercent,
    discountAmount,
    total,
    name: String(name).trim(),
    phone: normalizePhone(phone),
    utm: utm && typeof utm === 'object' ? utm : {},
    source: source || null,
    ip,
  };

  lastSubmitByIp.set(ip, now);
  if (requestId) seenRequestIds.set(requestId, { orderId, ts: now });

  const [telegramResult, sheetsResult, sharedLeadsResult] = await Promise.all([
    sendTelegramOrder(order, env).catch((err) => ({ ok: false, error: err.message })),
    appendOrderToSheet(order, env).catch((err) => ({ ok: false, error: err.message })),
    forwardToSharedLeadsSheet(order).catch((err) => ({ ok: false, error: err.message })),
  ]);

  context.waitUntil(
    sendPurchaseEvent(
      { eventId, order, clientIp: ip, userAgent: request.headers.get('user-agent'), fbp: body.fbp, fbc: body.fbc, sourceUrl: body.pageUrl },
      env
    )
  );

  return json({
    ok: true,
    orderId,
    eventId,
    total,
    integrations: {
      telegram: telegramResult.ok ? 'sent' : telegramResult.skipped ? 'not_configured' : 'error',
      sheets: sheetsResult.ok ? 'sent' : sheetsResult.skipped ? 'not_configured' : 'error',
      sharedLeadsSheet: sharedLeadsResult.ok ? 'sent' : 'error',
    },
  });
}

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}
