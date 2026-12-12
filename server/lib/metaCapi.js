const crypto = require('crypto');

function sha256(value) {
  return crypto.createHash('sha256').update(String(value).trim().toLowerCase()).digest('hex');
}

function isConfigured() {
  return !!(process.env.META_PIXEL_ID && process.env.META_CAPI_ACCESS_TOKEN);
}

async function sendPurchaseEvent({ eventId, order, clientIp, userAgent, fbp, fbc, sourceUrl }) {
  if (!isConfigured()) {
    return { ok: false, skipped: true, reason: 'META_PIXEL_ID / META_CAPI_ACCESS_TOKEN не налаштовані' };
  }

  const pixelId = process.env.META_PIXEL_ID;
  const token = process.env.META_CAPI_ACCESS_TOKEN;

  const userData = {
    client_ip_address: clientIp,
    client_user_agent: userAgent,
  };
  if (order.phone) userData.ph = [sha256(order.phone.replace(/[^\d]/g, ''))];
  if (fbp) userData.fbp = fbp;
  if (fbc) userData.fbc = fbc;

  const body = {
    data: [
      {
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
      },
    ],
  };

  if (process.env.META_TEST_EVENT_CODE) {
    body.test_event_code = process.env.META_TEST_EVENT_CODE;
  }

  try {
    const res = await fetch(
      `https://graph.facebook.com/v21.0/${pixelId}/events?access_token=${token}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { ok: false, error: data.error?.message || `HTTP ${res.status}` };
    }
    return { ok: true, data };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

module.exports = { sendPurchaseEvent, isConfigured };
