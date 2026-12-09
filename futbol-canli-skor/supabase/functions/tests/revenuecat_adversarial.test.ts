// Döngü 10 (docs/test-raporu.md): _shared/revenuecat.ts için saldırgan / sınır durumları — saf. npm run test:functions.
// Döngü 10 bulguları #1–#3 düzeltildi (GELISTIRMELER 3.40); testler düzeltilmiş davranışı doğrular.
import { assert, assertEquals, assertRejects } from 'jsr:@std/assert@1';
import {
  actionFromSubscriber,
  authHeaderOk,
  DEFAULT_PRO_PRODUCTS,
  mapRevenueCatEvent,
  parseProductList,
  productAllowed,
  type RcEvent,
  resolveRefresh,
  supabaseUserId,
} from '../_shared/revenuecat.ts';

const UID = '0b5f7c1e-2d3a-4e5f-8a9b-0c1d2e3f4a5b';
const VICTIM = '2d7b9e30-4f5c-4a71-8cbd-2e3f4a5b6c7d';
const T = Date.parse('2026-11-19T10:00:00Z');
const EXP = Date.parse('2026-11-26T10:00:00Z');
const O = { entitlement: 'pro', nowMs: T };
const SECRET = 'rc-webhook-secret-0123456789';
const ev = (type: string, o: Partial<RcEvent> = {}): RcEvent => ({
  id: `adv-${type}`,
  type,
  app_user_id: UID,
  entitlement_ids: ['pro'],
  event_timestamp_ms: T,
  expiration_at_ms: EXP,
  environment: 'PRODUCTION',
  ...o,
});

Deno.test('auth: secret tanımsız / boş / kısa → her başlık reddedilir (boş başlık dahil)', () => {
  for (const s of [undefined, null, '', ' ', 'x'.repeat(15)]) {
    assertEquals(authHeaderOk('', s), false);
    assertEquals(authHeaderOk('Bearer ', s), false);
    assertEquals(authHeaderOk(String(s ?? ''), s), false);
    assertEquals(authHeaderOk(`Bearer ${s ?? ''}`, s), false);
  }
});

Deno.test('auth: yalnız birebir eşleşme; önek / sonek / boşluk / büyük-küçük harf / uzun başlık reddedilir', () => {
  assert(authHeaderOk(SECRET, SECRET));
  assert(authHeaderOk(`Bearer ${SECRET}`, SECRET));
  for (const h of [
    SECRET.slice(0, -1),
    `${SECRET} `,
    ` ${SECRET}`,
    `Bearer  ${SECRET}`,
    `bearer ${SECRET}`,
    SECRET.toUpperCase(),
    `${SECRET}\u0000`,
    `Bearer ${SECRET}x`,
    'Bearer ' + 'a'.repeat(600),
  ]) {
    assertEquals(authHeaderOk(h, SECRET), false, JSON.stringify(h.slice(0, 40)));
  }
  // Çok baytlı karakterler bayt düzeyinde karşılaştırılır
  const uni = 'şifre-ğüıöç-0123456789';
  assert(authHeaderOk(uni, uni));
  assertEquals(authHeaderOk(uni.replace('ş', 's'), uni), false);
});

Deno.test('kimlik: UUID olmayan app_user_id / alias / SQL benzeri değerler hiçbir kullanıcıya Pro vermez', () => {
  for (const id of [`${UID}' or '1'='1`, `${UID}\n`, ` ${UID}`, '$RCAnonymousID:abc', '', 'null', UID.replace(/-/g, '')]) {
    const m = mapRevenueCatEvent(ev('INITIAL_PURCHASE', { app_user_id: id, original_app_user_id: null, aliases: [id] }), O);
    assertEquals(m.actions, [], JSON.stringify(id));
    assertEquals(m.ignored, 'no_user');
  }
  assertEquals(supabaseUserId({ app_user_id: UID.toUpperCase() }), UID);
});

Deno.test('kimlik: anonim RC kimliğiyle alınan satın alma alias içindeki UUID\'ye yazılır (RevenueCat alias anlamı)', () => {
  const m = mapRevenueCatEvent(ev('INITIAL_PURCHASE', { app_user_id: '$RCAnonymousID:1', aliases: ['$RCAnonymousID:1', VICTIM] }), O);
  assertEquals(m.actions, [{ kind: 'grant', userId: VICTIM, expiresAt: new Date(EXP).toISOString() }]);
});

Deno.test('bitiş: sayı olmayan / NaN / negatif / 0 bitiş → grant yok (süresiz Pro doğmaz)', () => {
  for (const x of [null, undefined, 0, -1, Number.NaN, Number.POSITIVE_INFINITY, '1893456000000' as unknown as number]) {
    const m = mapRevenueCatEvent(ev('RENEWAL', { expiration_at_ms: x }), O);
    assertEquals(m.actions, [], String(x));
    assertEquals(m.ignored, 'no_expiration');
  }
});

Deno.test('iade: CUSTOMER_SUPPORT iptali hemen revoke; başka yetkinin iadesi yok sayılır', () => {
  const m = mapRevenueCatEvent(ev('CANCELLATION', { cancel_reason: 'CUSTOMER_SUPPORT' }), O);
  assertEquals(m.actions, [{ kind: 'revoke', userId: UID, expiresAt: new Date(T).toISOString() }]);
  const other = mapRevenueCatEvent(ev('CANCELLATION', { cancel_reason: 'CUSTOMER_SUPPORT', entitlement_ids: ['other'] }), O);
  assertEquals(other.ignored, 'other_entitlement');
});

Deno.test('TRANSFER: anonim kaynaklar atlanır; aynı kullanıcı hem veren hem alan ise revoke edilmez', () => {
  const m = mapRevenueCatEvent(
    ev('TRANSFER', { app_user_id: null, transferred_from: ['$RCAnonymousID:x', UID], transferred_to: [UID.toUpperCase(), 'junk'] }),
    O,
  );
  assertEquals(m.actions, [{ kind: 'refresh', userId: UID }]);
  const none = mapRevenueCatEvent(ev('TRANSFER', { transferred_from: ['$RCAnonymousID:x'], transferred_to: ['$RCAnonymousID:y'] }), O);
  assertEquals(none.ignored, 'no_user');
});

Deno.test('REST alıcı: bozuk / geçmiş / süresiz bitiş → revoke', () => {
  for (const d of [null, '', 'not-a-date', '2020-01-01T00:00:00Z']) {
    const a = actionFromSubscriber(UID, { subscriber: { entitlements: { pro: { expires_date: d } } } }, 'pro', T);
    assertEquals(a.kind, 'revoke', String(d));
  }
  assertEquals(actionFromSubscriber(UID, null, 'pro', T).kind, 'revoke');
});

Deno.test('Döngü 10 #3: SANDBOX grant eşlemede korunur, ortam RPC parametresine taşınır (süzgeç 0021: yalnız test hesabı)', () => {
  const m = mapRevenueCatEvent(ev('INITIAL_PURCHASE', { environment: 'SANDBOX' }), O);
  assertEquals(m.actions.length, 1);
  assertEquals(m.actions[0].kind, 'grant');
  assertEquals(m.environment, 'SANDBOX');
});

Deno.test('Döngü 10 #2: yetki listesi boş / yok → yalnız izinli ürün Pro verir', () => {
  for (const ents of [[], null]) {
    const bad = mapRevenueCatEvent(ev('NON_RENEWING_PURCHASE', { entitlement_ids: ents, entitlement_id: null, product_id: 'some_other_product' }), O);
    assertEquals(bad.actions, [], JSON.stringify(ents));
    assertEquals(bad.ignored, 'no_entitlement');
    const noProduct = mapRevenueCatEvent(ev('RENEWAL', { entitlement_ids: ents, entitlement_id: null, product_id: null }), O);
    assertEquals(noProduct.ignored, 'no_entitlement');
    for (const pid of ['skor_pro_monthly', 'skor_pro_yearly:yearly', 'skor_pro_monthly:monthly']) {
      const ok = mapRevenueCatEvent(ev('RENEWAL', { entitlement_ids: ents, entitlement_id: null, product_id: pid }), O);
      assertEquals(ok.actions.length, 1, pid);
      assertEquals(ok.actions[0].kind, 'grant');
    }
    // CANCELLATION (dönem sonuna kadar grant) ve BILLING_ISSUE da aynı kurala tabi
    assertEquals(mapRevenueCatEvent(ev('CANCELLATION', { entitlement_ids: ents, product_id: 'x' }), O).ignored, 'no_entitlement');
    assertEquals(mapRevenueCatEvent(ev('BILLING_ISSUE', { entitlement_ids: ents, product_id: 'x' }), O).ignored, 'no_entitlement');
  }
  // Yetki listesi `pro` içeriyorsa ürün kimliği önemsiz
  assertEquals(mapRevenueCatEvent(ev('RENEWAL', { product_id: 'yeni_urun' }), O).actions.length, 1);
  // Revoke (iade / bitiş) yetkisiz olayda da uygulanır: güvenli yön
  assertEquals(mapRevenueCatEvent(ev('EXPIRATION', { entitlement_ids: [], product_id: 'x' }), O).actions[0]?.kind, 'revoke');
  // Özel izin listesi
  const custom = { ...O, products: ['skor_pro_weekly'] };
  assertEquals(mapRevenueCatEvent(ev('RENEWAL', { entitlement_ids: null, product_id: 'skor_pro_monthly' }), custom).ignored, 'no_entitlement');
  assertEquals(mapRevenueCatEvent(ev('RENEWAL', { entitlement_ids: null, product_id: 'skor_pro_weekly:w' }), custom).actions.length, 1);
});

Deno.test('ürün izin listesi: ayrıştırma ve eşleşme', () => {
  assertEquals(parseProductList(undefined), DEFAULT_PRO_PRODUCTS);
  assertEquals(parseProductList(' , '), DEFAULT_PRO_PRODUCTS);
  assertEquals(parseProductList(' a ,b,, c '), ['a', 'b', 'c']);
  assert(productAllowed('skor_pro_monthly:monthly', DEFAULT_PRO_PRODUCTS));
  assertEquals(productAllowed('skor_pro_monthly_x', DEFAULT_PRO_PRODUCTS), false);
  assertEquals(productAllowed('', DEFAULT_PRO_PRODUCTS), false);
  assertEquals(productAllowed(null, DEFAULT_PRO_PRODUCTS), false);
});

const okFetch = (body: unknown, status = 200, seen: string[] = []) =>
  ((url: string | URL | Request, init?: RequestInit) => {
    seen.push(`${String(url)} ${new Headers(init?.headers).get('authorization')}`);
    return Promise.resolve(new Response(JSON.stringify(body), { status }));
  }) as typeof fetch;

Deno.test('Döngü 10 #1: TRANSFER alıcısı — REST anahtarı yok / boş → fırlatır (webhook 500, olay kaydedilmez)', async () => {
  for (const key of [undefined, null, '', '   ']) {
    await assertRejects(
      () => resolveRefresh({ kind: 'refresh', userId: UID }, { key, entitlement: 'pro', nowMs: T, fetchFn: okFetch({}) }),
      Error,
      'REVENUECAT_REST_KEY',
    );
  }
});

Deno.test('Döngü 10 #1: TRANSFER alıcısı — REST hata / bozuk gövde → fırlatır', async () => {
  for (const status of [401, 404, 429, 500]) {
    await assertRejects(
      () => resolveRefresh({ kind: 'refresh', userId: UID }, { key: 'sk_x', entitlement: 'pro', nowMs: T, fetchFn: okFetch({}, status) }),
      Error,
      `revenuecat rest ${status}`,
    );
  }
  const broken = (() => Promise.resolve(new Response('<html>', { status: 200 }))) as typeof fetch;
  await assertRejects(() => resolveRefresh({ kind: 'refresh', userId: UID }, { key: 'sk_x', entitlement: 'pro', nowMs: T, fetchFn: broken }));
  const down = (() => Promise.reject(new TypeError('network'))) as typeof fetch;
  await assertRejects(() => resolveRefresh({ kind: 'refresh', userId: UID }, { key: 'sk_x', entitlement: 'pro', nowMs: T, fetchFn: down }));
});

Deno.test('Döngü 10 #1: TRANSFER alıcısı — REST başarılı → grant; grant/revoke eylemleri için REST çağrılmaz', async () => {
  const seen: string[] = [];
  const body = { subscriber: { entitlements: { pro: { expires_date: '2027-01-01T00:00:00Z' } } } };
  const a = await resolveRefresh({ kind: 'refresh', userId: UID }, { key: ' sk_x ', entitlement: 'pro', nowMs: T, fetchFn: okFetch(body, 200, seen) });
  assertEquals(a, { kind: 'grant', userId: UID, expiresAt: '2027-01-01T00:00:00.000Z' });
  assertEquals(seen, [`https://api.revenuecat.com/v1/subscribers/${UID} Bearer sk_x`]);
  const g = { kind: 'grant' as const, userId: UID, expiresAt: 'x' };
  assertEquals(await resolveRefresh(g, { key: null, entitlement: 'pro', nowMs: T, fetchFn: okFetch({}, 500, seen) }), g);
  assertEquals(seen.length, 1);
});

Deno.test('BİLGİ (Döngü 10): event_timestamp_ms yoksa olay zamanı = alındığı an (yeniden denemede sıra koruması zayıflar)', () => {
  const a = mapRevenueCatEvent(ev('RENEWAL', { event_timestamp_ms: null }), { entitlement: 'pro', nowMs: T + 3_600_000 });
  assertEquals(a.eventAt, new Date(T + 3_600_000).toISOString());
});
