const { google } = require('googleapis');

function isConfigured() {
  return !!(
    process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL &&
    process.env.GOOGLE_PRIVATE_KEY &&
    process.env.GOOGLE_SHEET_ID
  );
}

async function appendOrderToSheet(order) {
  if (!isConfigured()) {
    return { ok: false, skipped: true, reason: 'Google Sheets не налаштовано (перевірте .env)' };
  }

  try {
    const auth = new google.auth.JWT(
      process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL,
      undefined,
      process.env.GOOGLE_PRIVATE_KEY.replace(/\\n/g, '\n'),
      ['https://www.googleapis.com/auth/spreadsheets']
    );
    const sheets = google.sheets({ version: 'v4', auth });
    const tab = process.env.GOOGLE_SHEET_TAB_NAME || 'Заявки';

    await sheets.spreadsheets.values.append({
      spreadsheetId: process.env.GOOGLE_SHEET_ID,
      range: `${tab}!A:M`,
      valueInputOption: 'USER_ENTERED',
      insertDataOption: 'INSERT_ROWS',
      requestBody: {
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
      },
    });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

module.exports = { appendOrderToSheet, isConfigured };
