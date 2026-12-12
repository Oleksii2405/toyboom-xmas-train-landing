// Віддає клієнту pixelId/ga4Id — потрібно сторінці "Дякуємо" (thank-you.html),
// щоб ініціалізувати Meta Pixel і відправити подію Purchase після редіректу з форми.
export async function onRequestGet(context) {
  const { env } = context;
  return new Response(
    JSON.stringify({
      pixelId: env.META_PIXEL_ID || null,
      ga4Id: env.GA4_MEASUREMENT_ID || null,
    }),
    { headers: { 'Content-Type': 'application/json; charset=utf-8' } }
  );
}
