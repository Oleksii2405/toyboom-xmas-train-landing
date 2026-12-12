# ToyBoom — лендинг «Різдвяний потяг на ялинку»

Продаючий односторінковий лендинг (Mobile First) для трьох моделей різдвяних потягів
(Classic / Comfort / Premium) з формою замовлення, інтеграціями в Telegram і Google
Sheets та подіями Meta Pixel / Conversions API.

## Запуск

```bash
npm install
cp .env.example .env   # і заповнити токени (можна запустити і без них — сайт працює,
                        # заявки просто не підуть у Telegram/Sheets, але збережуться в data/orders.log.jsonl)
npm start
```

Сайт підніметься на `http://localhost:3000` (порт можна змінити через `PORT` у `.env`).

## Структура проєкту

```
data/products.json       ← ЄДИНЕ джерело цін/характеристик. Зміна тут одразу
                            оновлює ціну в hero, картках, перемикачі характеристик,
                            формі замовлення і закріпленій панелі.
data/orders.log.jsonl     ← резервний лог усіх заявок (append-only), пишеться завжди,
                            навіть якщо Telegram/Sheets недоступні.
public/index.html         ← розмітка лендинга (сервер вшиває products.json у <script>)
public/thank-you.html     ← сторінка подяки (сюди редіректить після вдалого замовлення)
public/css/style.css      ← стилі (фірмові кольори — у :root на початку файлу)
public/js/main.js         ← вся клієнтська логіка (картки, форма, FAQ, маска телефону,
                            sticky-кнопка, Pixel-події)
public/assets/images/     ← реальні фото ToyBoom (завантажені з toyboom.com.ua)
public/assets/video/      ← СЮДИ покласти video/train-demo.mp4 (поки файлу немає)
server/index.js           ← Express-сервер, віддає сторінки й API
server/routes/order.js    ← обробка замовлення: валідація, анти-спам, запис, інтеграції
server/lib/*.js           ← Telegram / Google Sheets / Meta CAPI / валідація
```

## Як редагувати ціни й характеристики

Відкрити `data/products.json` і змінити потрібні поля (`price`, `oldPrice`,
`details.*`, `images.*`). Перезапускати сервер не обов'язково для продакшн-білда —
дані читаються з файлу (з кешем на 5 секунд).

## Налаштування інтеграцій (`.env`)

| Змінна | Навіщо |
|---|---|
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` | Заявки падають повідомленням у Telegram |
| `GOOGLE_SERVICE_ACCOUNT_EMAIL`, `GOOGLE_PRIVATE_KEY`, `GOOGLE_SHEET_ID` | Заявки дублюються рядком у Google-таблицю |
| `META_PIXEL_ID`, `META_CAPI_ACCESS_TOKEN` | Pixel + Conversions API (PageView/ViewContent/InitiateCheckout/Purchase), дедуп через спільний `event_id` |
| `GA4_MEASUREMENT_ID` | Необов'язково, підʼєднує Google Analytics 4 |

Без заповнення жодна інтеграція не ламає сайт — просто тихо пропускається
(`not_configured`), заявка все одно зберігається в `data/orders.log.jsonl`.

## Що ще потрібно від клієнта перед запуском реклами

1. **Відеоролик** демонстрації потяга — покласти як
   `public/assets/video/train-demo.mp4` (зараз блок відео показує лише фото-прев'ю,
   деградація коректна, без помилок у консолі).
2. **Реальні відгуки/UGC** — секція «Новорічна магія в домівках наших клієнтів»
   зараз прихована (`hidden`) в `public/index.html`, бо реальних відгуків ще немає.
   Коли з'являться — наповнити `#reviews-track` картками й прибрати `hidden`.
2bis. **Юридичні реквізити продавця** (ФОП/ТОВ, ЄДРПОУ) — на сайті toyboom.com.ua
   їх не вдалося знайти у відкритому доступі, тому у футер вони НЕ додавались
   (щоб не вигадувати дані). Якщо потрібні — додати в `public/index.html` (footer).
3. **Токени** Telegram/Sheets/Meta CAPI — див. таблицю вище.
4. Телефон для batарейок Classic/Comfort у явному вигляді на сайті магазину не
   вказаний (тільки для Premium: 4×AA) — позначено як «тип уточнюється» в
   характеристиках; уточнити в постачальника за потреби.

## Деплой

Будь-який Node.js хостинг (Render, Railway, VPS із PM2/systemd тощо):
`npm install --production && npm start`, не забути `.env` на сервері.
Для продакшну бажано поставити зворотний проксі (Nginx/Caddy) з HTTPS.
