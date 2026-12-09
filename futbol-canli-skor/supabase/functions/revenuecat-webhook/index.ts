// RevenueCat webhook → profiles.is_premium / subscription_expires_at (P2, GELISTIRMELER 3.38 + 3.40; migration 0021).
// Deploy: --no-verify-jwt (RevenueCat Supabase JWT taşımaz). Kimlik doğrulama: Authorization başlığı
// REVENUECAT_WEBHOOK_AUTH secret'ı ile birebir (ya da "Bearer <secret>"). Idempotent: olay kimliği başına tek
// işlem (`apply_billing_event` RPC'si tek SQL işleminde kaydeder + günceller; tekrar → 'duplicate', 200).
// Hata → 500 ve olay KAYDEDİLMEZ: RevenueCat olayı geri çekilerek yeniden dener; olay kaybolmaz. Kayıt yalnız RPC
// başarıyla döndüğünde olur (REST okuması, eylem çözümü vb. RPC'den ÖNCE yapılır).
// Secret'lar: REVENUECAT_WEBHOOK_AUTH (zorunlu), REVENUECAT_REST_KEY (ZORUNLU, gizli v1 anahtarı: TRANSFER
// alıcısının güncel durumunu okur; yoksa ya da REST hata verirse TRANSFER 500 döner ve yeniden denenir — Döngü 10 #1),
// REVENUECAT_ENTITLEMENT (varsayılan "pro"), REVENUECAT_PRO_PRODUCTS (varsayılan "skor_pro_monthly,skor_pro_yearly":
// yetki listesi boş gelen grant olayında Pro verebilecek ürünler — Döngü 10 #2), REVENUECAT_ALLOW_SANDBOX
// (varsayılan kapalı; "1" değilse SANDBOX grant'ı yalnız app_config.test_user_ids hesaplarına uygulanır — Döngü 10 #3).
import { authHeaderOk, mapRevenueCatEvent, parseProductList, resolveRefresh, type RcEvent } from '../_shared/revenuecat.ts';
import { admin, json } from '../_shared/supabaseAdmin.ts';

const ENTITLEMENT = Deno.env.get('REVENUECAT_ENTITLEMENT')?.trim() || 'pro';
const PRO_PRODUCTS = parseProductList(Deno.env.get('REVENUECAT_PRO_PRODUCTS'));
const ALLOW_SANDBOX = Deno.env.get('REVENUECAT_ALLOW_SANDBOX')?.trim() === '1';
const MAX_BODY = 64 * 1024;

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  if (!authHeaderOk(req.headers.get('authorization'), Deno.env.get('REVENUECAT_WEBHOOK_AUTH'))) {
    return json({ error: 'unauthorized' }, 401);
  }
  const text = await req.text().catch(() => '');
  if (!text || text.length > MAX_BODY) return json({ error: 'body' }, 400);
  let event: RcEvent | null = null;
  try {
    event = (JSON.parse(text) as { event?: RcEvent }).event ?? null;
  } catch {
    event = null;
  }
  if (!event || typeof event !== 'object') return json({ error: 'event' }, 400);

  const m = mapRevenueCatEvent(event, { entitlement: ENTITLEMENT, nowMs: Date.now(), products: PRO_PRODUCTS });
  if (!m.eventId) return json({ error: 'event_id' }, 400);

  try {
    // TRANSFER alıcısı: anahtar yok / REST hatası → fırlatır → 500, olay kaydedilmez (RevenueCat yeniden dener)
    const restKey = Deno.env.get('REVENUECAT_REST_KEY');
    const resolved = await Promise.all(m.actions.map((a) => resolveRefresh(a, { key: restKey, entitlement: ENTITLEMENT, nowMs: Date.now() })));
    const actions = resolved.map((a) => ({ kind: a.kind, user_id: a.userId, expires_at: a.kind === 'refresh' ? null : a.expiresAt }));
    const { data, error } = await admin.rpc('apply_billing_event', {
      p_event_id: m.eventId,
      p_type: m.type || 'UNKNOWN',
      p_event_at: m.eventAt,
      p_environment: m.environment,
      p_product_id: m.productId,
      p_actions: actions,
      p_ignored: m.ignored,
      p_allow_sandbox: ALLOW_SANDBOX,
    });
    if (error) throw new Error(error.message);
    if (data === 'invalid') {
      console.error(`[revenuecat-webhook] ${m.type} ${m.eventId}: geçersiz eylem`);
      return json({ ok: false, result: 'invalid' }, 400);
    }
    console.log(`[revenuecat-webhook] ${m.type} ${m.environment ?? '-'} ${m.eventId} → ${data}${m.ignored ? ` (yok sayıldı: ${m.ignored})` : ''} · eylem=${actions.length}`);
    return json({ ok: true, result: data });
  } catch (e) {
    console.error(`[revenuecat-webhook] ${m.type} ${m.eventId}:`, (e as Error).message);
    return json({ ok: false }, 500);
  }
});
