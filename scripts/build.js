// Будує статичний dist/ для Cloudflare Pages: копіює public/ і вшиває каталог
// у index.html тим самим способом, що раніше робив server/index.js на кожен запит.
// (/api/order і далі обробляється окремо — через Cloudflare Pages Function у functions/api/order.js)
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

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

function fileHash(filePath) {
  return crypto.createHash('md5').update(fs.readFileSync(filePath)).digest('hex').slice(0, 8);
}

function main() {
  fs.rmSync(DIST_DIR, { recursive: true, force: true });
  copyDir(PUBLIC_DIR, DIST_DIR);

  const catalog = JSON.parse(fs.readFileSync(DATA_PATH, 'utf8'));
  catalog.products.forEach((p) => {
    if (p.images && p.images.card) {
      const cardHash = fileHash(path.join(DIST_DIR, p.images.card));
      p.images.card = `${p.images.card}?v=${cardHash}`;
    }
  });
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

  // Хеш вмісту замість ручного ?v=N: браузер більше ніколи не кешуватиме
  // стару версію CSS/JS, бо посилання завжди змінюється разом із файлом.
  const cssHash = fileHash(path.join(DIST_DIR, 'css', 'style.css'));
  const jsHash = fileHash(path.join(DIST_DIR, 'js', 'main.js'));
  const videoHash = fileHash(path.join(DIST_DIR, 'assets', 'video', 'train-demo.mp4'));
  const heroPhotoHash = fileHash(path.join(DIST_DIR, 'assets', 'images', 'premium-family.webp'));
  html = html
    .replace(/\/css\/style\.css(\?v=\d+)?/, `/css/style.css?v=${cssHash}`)
    .replace(/\/js\/main\.js(\?v=\d+)?/, `/js/main.js?v=${jsHash}`)
    .replace(/\/assets\/video\/train-demo\.mp4(\?v=[a-z0-9]+)?/, `/assets/video/train-demo.mp4?v=${videoHash}`)
    .replace(/\/assets\/images\/premium-family\.webp(\?v=[a-z0-9]+)?/g, `/assets/images/premium-family.webp?v=${heroPhotoHash}`);

  fs.writeFileSync(indexPath, html, 'utf8');

  console.log(`dist/ зібрано: ${DIST_DIR}`);
}

main();
