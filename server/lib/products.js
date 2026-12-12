const fs = require('fs');
const path = require('path');

const DATA_PATH = path.join(__dirname, '..', '..', 'data', 'products.json');

let cache = null;
let cacheTime = 0;

function loadCatalog() {
  const now = Date.now();
  if (cache && now - cacheTime < 5000) return cache;
  const raw = fs.readFileSync(DATA_PATH, 'utf8');
  cache = JSON.parse(raw);
  cacheTime = now;
  return cache;
}

function getProductById(id) {
  const catalog = loadCatalog();
  return catalog.products.find((p) => p.id === id) || null;
}

// Товар-прапор лендинга: той, що показуємо на першому екрані й у закріпленій панелі.
function getFeaturedProduct() {
  const catalog = loadCatalog();
  return catalog.products.find((p) => p.isBestseller) || catalog.products[0];
}

// Знижка за кількість (у %), авторитетна — завжди рахується на сервері, ніколи з клієнта.
function getQuantityDiscountPercent(qty) {
  const catalog = loadCatalog();
  const tiers = catalog.quantityDiscounts || [];
  return tiers.reduce((best, tier) => (qty >= tier.minQty && tier.percent > best ? tier.percent : best), 0);
}

module.exports = { loadCatalog, getProductById, getFeaturedProduct, getQuantityDiscountPercent };
