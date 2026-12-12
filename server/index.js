require('dotenv').config();

const path = require('path');
const fs = require('fs');
const express = require('express');

const { loadCatalog, getFeaturedProduct } = require('./lib/products');
const orderRouter = require('./routes/order');

const app = express();
const PORT = process.env.PORT || 3000;
const PUBLIC_DIR = path.join(__dirname, '..', 'public');

app.disable('x-powered-by');
app.set('trust proxy', true);

// --- Головна сторінка: сервер вшиває актуальний каталог прямо в HTML ---
// (щоб ціни/фото були на першому рендері, без зайвого запиту і без розбіжностей по блоках).
app.get('/', (req, res) => {
  const templatePath = path.join(PUBLIC_DIR, 'index.html');
  let html = fs.readFileSync(templatePath, 'utf8');

  const catalog = loadCatalog();
  const featured = getFeaturedProduct();
  const discountPercent = featured.oldPrice
    ? Math.round((1 - featured.price / featured.oldPrice) * 100)
    : 0;

  const appConfig = {
    pixelId: process.env.META_PIXEL_ID || null,
    ga4Id: process.env.GA4_MEASUREMENT_ID || null,
  };

  html = html
    .replace('"__PRODUCTS_JSON__"', JSON.stringify(catalog))
    .replace('"__APP_CONFIG_JSON__"', JSON.stringify(appConfig))
    .replace(/__FEATURED_PRICE__/g, String(featured.price))
    .replace(/__FEATURED_OLD_PRICE__/g, String(featured.oldPrice))
    .replace(/__FEATURED_DISCOUNT__/g, String(discountPercent))
    .replace(/__PRIVACY_URL__/g, catalog.privacyPolicyUrl)
    .replace(/__DELIVERY_URL__/g, catalog.deliveryInfoUrl)
    .replace(/__RETURNS_URL__/g, catalog.returnsInfoUrl);

  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache');
  res.send(html);
});

app.get('/api/products', (req, res) => {
  res.json(loadCatalog());
});

app.get('/api/config', (req, res) => {
  res.json({
    pixelId: process.env.META_PIXEL_ID || null,
    ga4Id: process.env.GA4_MEASUREMENT_ID || null,
  });
});

app.use(express.static(PUBLIC_DIR, {
  index: false, // '/' обробляється вище
  setHeaders(res, filePath) {
    if (filePath.endsWith('.html')) {
      res.setHeader('Cache-Control', 'no-cache');
    } else if (filePath.includes(`${path.sep}assets${path.sep}images${path.sep}`) || filePath.includes(`${path.sep}assets${path.sep}video${path.sep}`)) {
      res.setHeader('Cache-Control', 'public, max-age=604800'); // фото/відео — 7 днів
    } else {
      res.setHeader('Cache-Control', 'public, max-age=3600'); // css/js — 1 година
    }
  },
}));

app.use('/api', orderRouter);

// Сайт без клієнтського роутингу: на будь-який інший шлях — звичайний 404,
// а не головна сторінка (інакше відсутнє відео/фото віддавало б HTML з Range-заголовком).
app.use((req, res) => {
  res.status(404).type('text/plain').send('Not found');
});

app.listen(PORT, () => {
  console.log(`ToyBoom landing запущено: http://localhost:${PORT}`);
});
