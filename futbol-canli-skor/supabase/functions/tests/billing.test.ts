// src/lib/billing.ts (RevenueCat paket → paywall planı, abonelik metni) — saf modül. npm run test:functions.
// Kurallar: pazarlama §4.3 (fiyat, dönem, deneme, otomatik yenileme, iptal yolu) ve §8 (fiyat koddan gelmez).
import { assert, assertEquals } from 'jsr:@std/assert@1';
import {
  entitlementActive,
  introOfferOf,
  manageSubscriptionUrl,
  type PackageLike,
  planCta,
  planKindOf,
  plansFromPackages,
  planTerms,
  periodLabel,
  trialDaysOf,
  trialLabelOf,
} from '../../../src/lib/billing.ts';
import { findBannedShareTerms } from '../../../src/lib/share.ts';

const pkg = (id: string, type: string, price: string, freeDays: number | null, period: string | null = null): PackageLike => ({
  identifier: id,
  packageType: type,
  product: {
    identifier: `skor_pro_${id}`,
    priceString: price,
    subscriptionPeriod: period,
    defaultOption: freeDays ? { freePhase: { billingPeriod: { unit: 'DAY', value: freeDays } } } : { freePhase: null },
  },
});

Deno.test('plansFromPackages: önce yıllık, fiyat mağazadan aynen', () => {
  const plans = plansFromPackages([pkg('$rc_monthly', 'MONTHLY', '₺59,99', 7), pkg('$rc_annual', 'ANNUAL', '₺499,99', 7)]);
  assertEquals(plans.map((p) => [p.kind, p.priceString, p.per, p.trialDays, p.packageId]), [
    ['yearly', '₺499,99', '/ yıl', 7, '$rc_annual'],
    ['monthly', '₺59,99', '/ ay', 7, '$rc_monthly'],
  ]);
});

Deno.test('plansFromPackages: haftalık / ömür boyu / fiyatsız / ikinci aylık atılır', () => {
  const plans = plansFromPackages([
    pkg('w', 'WEEKLY', '₺19,99', null),
    pkg('l', 'LIFETIME', '₺999', null),
    pkg('m0', 'MONTHLY', '  ', null),
    pkg('m1', 'MONTHLY', '₺59,99', null),
    pkg('m2', 'MONTHLY', '₺49,99', null),
  ]);
  assertEquals(plans.map((p) => p.packageId), ['m1']);
  assertEquals(plansFromPackages(null), []);
});

Deno.test('planKindOf: CUSTOM paket ISO dönemden', () => {
  assertEquals(planKindOf(pkg('c', 'CUSTOM', '₺1', null, 'P1M')), 'monthly');
  assertEquals(planKindOf(pkg('c', 'CUSTOM', '₺1', null, 'P1Y')), 'yearly');
  assertEquals(planKindOf(pkg('c', 'CUSTOM', '₺1', null, 'P3M')), null);
});

Deno.test('trialDaysOf: Google freePhase, hafta, iOS introPrice, yok', () => {
  assertEquals(trialDaysOf(pkg('a', 'MONTHLY', '₺1', 7).product), 7);
  assertEquals(trialDaysOf({ identifier: 'x', priceString: '₺1', defaultOption: { freePhase: { billingPeriod: { unit: 'WEEK', value: 1 } } } }), 7);
  assertEquals(trialDaysOf({ identifier: 'x', priceString: '₺1', introPrice: { price: 0, periodUnit: 'DAY', periodNumberOfUnits: 3 } }), 3);
  assertEquals(trialDaysOf({ identifier: 'x', priceString: '₺1', introPrice: { price: 9.99, periodUnit: 'MONTH', periodNumberOfUnits: 1 } }), null);
  assertEquals(trialDaysOf(pkg('a', 'MONTHLY', '₺1', null).product), null);
});

Deno.test('planTerms: deneme süresi, sonraki ücret, otomatik yenileme ve iptal yolu aynı metinde', () => {
  const [yearly] = plansFromPackages([pkg('$rc_annual', 'ANNUAL', '₺499,99', 7)]);
  const t = planTerms(yearly);
  assertEquals(
    t,
    "7 gün ücretsiz dene, deneme bitince ₺499,99 / yıl ücretlendirilir. Deneme bitmeden iptal edersen ücret alınmaz. Abonelik her yıl otomatik yenilenir; Google Play > Abonelikler'den istediğin zaman iptal edebilirsin.",
  );
  assertEquals(planCta(yearly), '7 gün ücretsiz dene');
});

Deno.test('planTerms: denemesiz plan', () => {
  const [m] = plansFromPackages([pkg('$rc_monthly', 'MONTHLY', '₺59,99', null)]);
  assertEquals(planTerms(m), "₺59,99 / ay. Abonelik her ay otomatik yenilenir; Google Play > Abonelikler'den istediğin zaman iptal edebilirsin.");
  assertEquals(planCta(m), 'Aboneliği başlat');
});

Deno.test('periodLabel: Play birimi korunur (P1M → 1 ay, P7D → 7 gün, P1W → 1 hafta)', () => {
  assertEquals(periodLabel('P1M'), '1 ay');
  assertEquals(periodLabel('P7D'), '7 gün');
  assertEquals(periodLabel('P1W'), '1 hafta');
  assertEquals(periodLabel('p1y'), '1 yıl');
  assertEquals(periodLabel({ unit: 'MONTH', value: 1 }, 3), '3 ay');
  for (const bad of ['', 'P0D', 'P1H', '1M', 'PT1H', null, undefined, { unit: 'UNKNOWN', value: 1 }, { unit: 'DAY', value: Number.NaN }]) {
    assertEquals(periodLabel(bad as never), null, JSON.stringify(bad));
  }
});

Deno.test('trialLabelOf / planTerms: 1 aylık deneme "30 gün" değil "1 ay" yazılır', () => {
  const month = { identifier: 'x', priceString: '₺1', defaultOption: { freePhase: { billingPeriod: { unit: 'MONTH', value: 1, iso8601: 'P1M' } } } };
  assertEquals(trialLabelOf(month), '1 ay');
  assertEquals(trialLabelOf({ identifier: 'x', priceString: '₺1', defaultOption: { freePhase: { billingPeriod: { unit: 'WEEK', value: 1 } } } }), '1 hafta');
  assertEquals(trialLabelOf({ identifier: 'x', priceString: '₺1', introPrice: { price: 0, periodUnit: 'DAY', periodNumberOfUnits: 3 } }), '3 gün');
  assertEquals(trialLabelOf({ identifier: 'x', priceString: '₺1', introPrice: { price: 9.99, periodUnit: 'MONTH', periodNumberOfUnits: 1 } }), null);
  const [m] = plansFromPackages([{ identifier: '$rc_monthly', packageType: 'MONTHLY', product: { ...month, priceString: '₺59,99' } }]);
  assert(planTerms(m).startsWith('1 ay ücretsiz dene, deneme bitince ₺59,99 / ay ücretlendirilir.'));
  assertEquals(planCta(m), '1 ay ücretsiz dene');
});

Deno.test('introOfferOf / planTerms: ücretli giriş indirimi ilk ücret olarak gösterilir (Döngü 10 #4)', () => {
  const introPhase = { billingPeriod: { unit: 'MONTH', value: 1 }, billingCycleCount: 3, price: { formatted: '₺19,99', amountMicros: 19_990_000 } };
  const product = { identifier: 'skor_pro_monthly', priceString: '₺59,99', defaultOption: { freePhase: null, introPhase } };
  assertEquals(introOfferOf(product), { priceString: '₺19,99', duration: '3 ay', per: 'ay' });
  const [m] = plansFromPackages([{ identifier: '$rc_monthly', packageType: 'MONTHLY', product }]);
  assertEquals(
    planTerms(m),
    "İlk 3 ay ₺19,99 / ay, sonra ₺59,99 / ay ücretlendirilir. Abonelik her ay otomatik yenilenir; Google Play > Abonelikler'den istediğin zaman iptal edebilirsin.",
  );
  assertEquals(planCta(m), 'Aboneliği başlat');
  // Deneme + indirim birlikte
  const both = { ...product, defaultOption: { freePhase: { billingPeriod: { unit: 'DAY', value: 7 } }, introPhase } };
  const [b] = plansFromPackages([{ identifier: '$rc_monthly', packageType: 'MONTHLY', product: both }]);
  assert(planTerms(b).startsWith('7 gün ücretsiz dene, deneme bitince ilk 3 ay ₺19,99 / ay, sonra ₺59,99 / ay ücretlendirilir.'), planTerms(b));
  // Tek döngü, 3 aylık dönem → "/ 3 ay"
  assertEquals(
    introOfferOf({ ...product, defaultOption: { introPhase: { billingPeriod: { unit: 'MONTH', value: 3 }, billingCycleCount: 1, price: { formatted: '₺49,99', amountMicros: 1 } } } }),
    { priceString: '₺49,99', duration: '3 ay', per: '3 ay' },
  );
  // iOS ücretli introPrice
  assertEquals(
    introOfferOf({ identifier: 'x', priceString: '₺59,99', introPrice: { price: 19.99, priceString: '₺19,99', periodUnit: 'MONTH', periodNumberOfUnits: 1, cycles: 2 } }),
    { priceString: '₺19,99', duration: '2 ay', per: 'ay' },
  );
  // Ücretsiz faz / fiyatsız / yok → null
  assertEquals(introOfferOf({ ...product, defaultOption: { introPhase: { ...introPhase, price: { formatted: '₺0', amountMicros: 0 } } } }), null);
  assertEquals(introOfferOf({ ...product, defaultOption: { introPhase: { ...introPhase, price: { formatted: ' ' } } } }), null);
  assertEquals(introOfferOf({ identifier: 'x', priceString: '₺1' }), null);
});

Deno.test('metinlerde kodda sabit fiyat ve yasaklı vaat yok', () => {
  const plans = plansFromPackages([pkg('$rc_monthly', 'MONTHLY', 'X', 7), pkg('$rc_annual', 'ANNUAL', 'Y', null)]);
  for (const p of plans) {
    const t = planTerms(p) + planCta(p);
    assert(!/\d+,\d{2}/.test(t), 'sabit fiyat: ' + t);
    assert(!/ömür boyu|ücretsiz pro|garanti/i.test(t));
  }
  // paylaşım yasaklı listesinden 'ücretsiz pro' / 'ödül' / 'kesin' yok ('fiyat', 'abone ol' paywall'a özgü serbest)
  const all = plans.map(planTerms).join(' ');
  assertEquals(findBannedShareTerms(all).filter((x) => !['fiyat', 'abone ol'].includes(x)), []);
});

Deno.test('manageSubscriptionUrl ve entitlementActive', () => {
  assertEquals(manageSubscriptionUrl('com.skorplus.app'), 'https://play.google.com/store/account/subscriptions?package=com.skorplus.app');
  assertEquals(
    manageSubscriptionUrl('com.skorplus.app', 'skor_pro_monthly'),
    'https://play.google.com/store/account/subscriptions?sku=skor_pro_monthly&package=com.skorplus.app',
  );
  assert(entitlementActive({ entitlements: { active: { pro: {} } } }, 'pro'));
  assertEquals(entitlementActive({ entitlements: { active: { other: {} } } }, 'pro'), false);
  assertEquals(entitlementActive({ entitlements: { active: {} } }, 'toString'), false);
  assertEquals(entitlementActive(null, 'pro'), false);
});
