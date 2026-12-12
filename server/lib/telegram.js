async function sendTelegramOrder(order) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_CHAT_ID;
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
      ? `📊 UTM: ${Object.entries(order.utm)
          .map(([k, v]) => `${k}=${v}`)
          .join(', ')}`
      : null,
    order.source ? `🔗 Джерело: ${order.source}` : null,
  ].filter(Boolean);

  const text = lines.join('\n');

  const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId, text, parse_mode: 'Markdown' }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.ok) {
    return { ok: false, error: data.description || `HTTP ${res.status}` };
  }
  return { ok: true };
}

module.exports = { sendTelegramOrder };
