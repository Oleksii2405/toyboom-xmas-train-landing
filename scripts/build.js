// Будує статичний dist/ для Cloudflare Pages: копіює public/ і вшиває каталог
// у index.html тим самим способом, що раніше робив server/index.js на кожен запит.
// (/api/order і далі обробляється окремо — через Cloudflare Pages Function у functions/api/order.js)
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT, 'public');
const DIST_DIR = path.join(ROOT, 'dist');
const DATA_PATH = path.join(ROOT, 'data', 'products.json');

function copyDir(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) copyDir(srcPath, destPath);
    else fs.copyFileSync(srcPath, destPath);
  }
}

function main() {
  fs.rmSync(DIST_DIR, { recursive: true, force: true });
  copyDir(PUBLIC_DIR, DIST_DIR);

  const catalog = JSON.parse(fs.readFileSync(DATA_PATH, 'utf8'));
  const featured = catalog.products.find((p) => p.isBestseller) || catalog.products[0];
  const discountPercent = featured.oldPrice
    ? Math.round((1 - featured.price / featured.oldPrice) * 100)
    : 0;

  const appConfig = {
    pixelId: process.env.META_PIXEL_ID || null,
    ga4Id: process.env.GA4_MEASUREMENT_ID || null,
  };

  const indexPath = path.join(DIST_DIR, 'index.html');
  let html = fs.readFileSync(indexPath, 'utf8');
  html = html
    .replace('"__PRODUCTS_JSON__"', JSON.stringify(catalog))
    .replace('"__APP_CONFIG_JSON__"', JSON.stringify(appConfig))
    .replace(/__FEATURED_PRICE__/g, String(featured.price))
    .replace(/__FEATURED_OLD_PRICE__/g, String(featured.oldPrice))
    .replace(/__FEATURED_DISCOUNT__/g, String(discountPercent))
    .replace(/__PRIVACY_URL__/g, catalog.privacyPolicyUrl)
    .replace(/__DELIVERY_URL__/g, catalog.deliveryInfoUrl)
    .replace(/__RETURNS_URL__/g, catalog.returnsInfoUrl);
  fs.writeFileSync(indexPath, html, 'utf8');

  console.log(`dist/ зібрано: ${DIST_DIR}`);
}

main();
