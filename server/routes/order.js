const express = require('express');
const crypto = require('crypto');

const { getProductById, getQuantityDiscountPercent } = require('../lib/products');
const { isValidName, isValidUaPhone, normalizePhone } = require('../lib/validate');
const { sendTelegramOrder } = require('../lib/telegram');
const { appendOrderToSheet } = require('../lib/sheets');
const { sendPurchaseEvent } = require('../lib/metaCapi');
const { appendOrderLog } = require('../lib/orderLog');

const router = express.Router();

// Проста анти-спам абітриція: не частіше 1 заявки з однієї IP на 15 секунд
// + дедуплікація повторних кліків по requestId (ідемпотентність).
const lastSubmitByIp = new Map();
const seenRequestIds = new Map();
const MIN_INTERVAL_MS = 15000;
const DEDUPE_TTL_MS = 10 * 60 * 1000;

function cleanupDedupe() {
  const now = Date.now();
  for (const [id, ts] of seenRequestIds) {
    if (now - ts > DEDUPE_TTL_MS) seenRequestIds.delete(id);
  }
}

router.post('/order', express.json(), async (req, res) => {
  cleanupDedupe();

  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  const body = req.body || {};

  // Honeypot-поле: звичайний відвідувач його не бачить і не заповнює
  if (body.website) {
    return res.status(200).json({ ok: true, orderId: 'ignored' });
  }

  const requestId = String(body.requestId || '').slice(0, 64);
  if (requestId) {
    if (seenRequestIds.has(requestId)) {
      const prev = seenRequestIds.get(requestId);
      return res.status(200).json({ ok: true, orderId: prev.orderId, duplicate: true });
    }
  }

  const now = Date.now();
  const last = lastSubmitByIp.get(ip);
  if (last && now - last < MIN_INTERVAL_MS) {
    return res.status(429).json({ ok: false, error: 'Забагато запитів. Спробуйте за кілька секунд.' });
  }

  const { productId, qty, name, phone, utm, source } = body;

  const product = getProductById(productId);
  if (!product) {
    return res.status(400).json({ ok: false, error: 'Невідома комплектація товару.' });
  }

  const qtyNum = Number.parseInt(qty, 10);
  if (!Number.isFinite(qtyNum) || qtyNum < 1 || qtyNum > 20) {
    return res.status(400).json({ ok: false, error: 'Некоректна кількість товару.' });
  }

  if (!isValidName(name)) {
    return res.status(400).json({ ok: false, error: "Вкажіть, будь ласка, ваше ім'я." });
  }

  if (!isValidUaPhone(phone)) {
    return res.status(400).json({ ok: false, error: 'Перевірте номер телефону — він має бути українським.' });
  }

  // Ціна, знижка за кількість і сума рахуються ЛИШЕ на сервері з каталогу — клієнтська ціна ніколи не приймається напряму.
  const unitPrice = product.price;
  const subtotal = unitPrice * qtyNum;
  const discountPercent = getQuantityDiscountPercent(qtyNum);
  const discountAmount = Math.round((subtotal * discountPercent) / 100);
  const total = subtotal - discountAmount;

  const orderId = crypto.randomBytes(5).toString('hex');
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

  // Замовлення зберігається на диску одразу — незалежно від того, чи спрацюють інтеграції нижче.
  try {
    appendOrderLog(order);
  } catch (err) {
    console.error('Не вдалося записати замовлення в лог:', err.message);
  }

  const [telegramResult, sheetsResult] = await Promise.all([
    sendTelegramOrder(order).catch((err) => ({ ok: false, error: err.message })),
    appendOrderToSheet(order).catch((err) => ({ ok: false, error: err.message })),
  ]);

  if (!telegramResult.ok && !telegramResult.skipped) {
    console.error('Telegram integration error:', telegramResult.error);
  }
  if (!sheetsResult.ok && !sheetsResult.skipped) {
    console.error('Google Sheets integration error:', sheetsResult.error);
  }

  sendPurchaseEvent({
    eventId,
    order,
    clientIp: ip,
    userAgent: req.headers['user-agent'],
    fbp: body.fbp,
    fbc: body.fbc,
    sourceUrl: body.pageUrl,
  }).then((result) => {
    if (!result.ok && !result.skipped) {
      console.error('Meta CAPI error:', result.error);
    }
  });

  return res.status(200).json({
    ok: true,
    orderId,
    eventId,
    total,
    integrations: {
      telegram: telegramResult.ok ? 'sent' : telegramResult.skipped ? 'not_configured' : 'error',
      sheets: sheetsResult.ok ? 'sent' : sheetsResult.skipped ? 'not_configured' : 'error',
    },
  });
});

module.exports = router;
