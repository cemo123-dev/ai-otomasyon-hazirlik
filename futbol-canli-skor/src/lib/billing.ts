/**
 * RevenueCat paket → paywall planı ve abonelik metinleri — SAF modül (içe aktarma yok; Deno test eder:
 * supabase/functions/tests/billing.test.ts). RevenueCat tipleri yapısal olarak alınır (`PurchasesPackage` uyar).
 *
 * Kurallar (pazarlama §4.3 ve §8):
 * - Fiyat HİÇBİR ZAMAN kodda yazmaz; mağazanın yerelleştirilmiş `priceString`'i gösterilir (Play kendi fiyatını gösterir).
 * - Deneme varsa: süre + "sonra <fiyat> / <dönem>" + otomatik yenileme + iptal yolu, deneme başlamadan görünür.
 * - "Ömür boyu", "ücretsiz Pro", ödül vaadi yok.
 */

export type PlanKind = 'monthly' | 'yearly';

/** RevenueCat `PricingPhase.billingPeriod` / `Period` yapısı */
type PeriodLike = { unit: string; value: number; iso8601?: string } | null | undefined;

/** RevenueCat `PricingPhase` alt kümesi (Google teklif fazı) */
type PhaseLike = {
  billingPeriod?: PeriodLike;
  billingCycleCount?: number | null;
  price?: { formatted?: string | null; amountMicros?: number | null } | null;
} | null | undefined;

/** `PurchasesPackage` alt kümesi (yapısal) */
export type PackageLike = {
  identifier: string;
  packageType: string;
  product: {
    identifier: string;
    priceString: string;
    subscriptionPeriod?: string | null;
    defaultOption?: {
      freePhase?: { billingPeriod?: PeriodLike } | null;
      /** Ücretli giriş indirimi (ör. ilk 3 ay düşük fiyat) */
      introPhase?: PhaseLike;
    } | null;
    introPrice?: { price: number; priceString?: string; periodUnit?: string; periodNumberOfUnits?: number; cycles?: number } | null;
  };
};

export type StorePlan = {
  /** RevenueCat paket kimliği (satın alma bununla eşleşir) */
  packageId: string;
  kind: PlanKind;
  title: string;
  /** Mağazanın yerelleştirilmiş fiyat metni (ör. "₺59,99") */
  priceString: string;
  /** "/ ay" | "/ yıl" */
  per: string;
  /** Ücretsiz deneme günü (Play deneme teklifi); yoksa null */
  trialDays: number | null;
  /** Deneme süresi Play'in birimiyle ("7 gün", "1 hafta", "1 ay"); yoksa null */
  trialLabel: string | null;
  /** Ücretli giriş indirimi: "İlk 3 ay ₺19,99 / ay" bilgisi; yoksa null (Döngü 10 #4, pazarlama §4.3) */
  intro: IntroOffer | null;
};

export type IntroOffer = {
  /** Mağazanın indirimli fiyat metni (dönem başına) */
  priceString: string;
  /** Toplam indirim süresi ("3 ay") */
  duration: string;
  /** Dönem başına birim ("ay" ya da "3 ay") */
  per: string;
};

const UNIT_TR: Record<string, string> = { DAY: 'gün', WEEK: 'hafta', MONTH: 'ay', YEAR: 'yıl' };
const ISO_UNIT: Record<string, string> = { D: 'DAY', W: 'WEEK', M: 'MONTH', Y: 'YEAR' };

/**
 * Dönem → Türkçe süre, Play'in gösterdiği birimle (P1M → "1 ay", P7D → "7 gün", P1W → "1 hafta"). `times` ile çarpılır
 * (ör. 3 döngü × P1M → "3 ay"). Tanınmayan / sıfır dönem → null.
 */
export function periodLabel(p: PeriodLike | string, times = 1): string | null {
  let unit: string | undefined;
  let value = 0;
  if (typeof p === 'string') {
    const m = /^P(\d+)([DWMY])$/.exec(p.trim().toUpperCase());
    if (m) {
      unit = ISO_UNIT[m[2]];
      value = Number(m[1]);
    }
  } else if (p) {
    unit = p.unit;
    value = p.value;
  }
  const n = value * times;
  if (!unit || !UNIT_TR[unit] || !Number.isFinite(n) || n <= 0) return null;
  return `${n} ${UNIT_TR[unit]}`;
}

/** Deneme süresi metni: Google `freePhase`, yoksa (iOS) fiyatı 0 olan `introPrice` */
export function trialLabelOf(p: PackageLike['product']): string | null {
  const free = periodLabel(p.defaultOption?.freePhase?.billingPeriod);
  if (free) return free;
  const intro = p.introPrice;
  if (intro && intro.price === 0 && intro.periodUnit) {
    return periodLabel({ unit: intro.periodUnit, value: intro.periodNumberOfUnits ?? 0 });
  }
  return null;
}

/** Ücretli giriş indirimi: Google `defaultOption.introPhase` (fiyat > 0), yoksa (iOS) fiyatı > 0 olan `introPrice` */
export function introOfferOf(p: PackageLike['product']): IntroOffer | null {
  const ph = p.defaultOption?.introPhase;
  const formatted = String(ph?.price?.formatted ?? '').trim();
  if (ph && formatted && (ph.price?.amountMicros ?? 1) > 0) {
    const cycles = ph.billingCycleCount && ph.billingCycleCount > 0 ? ph.billingCycleCount : 1;
    const per = ph.billingPeriod?.value === 1 ? UNIT_TR[ph.billingPeriod.unit] ?? null : periodLabel(ph.billingPeriod);
    const duration = periodLabel(ph.billingPeriod, cycles);
    if (per && duration) return { priceString: formatted, duration, per };
  }
  const ios = p.introPrice;
  const iosPrice = String(ios?.priceString ?? '').trim();
  if (ios && ios.price > 0 && iosPrice && ios.periodUnit) {
    const unitPeriod = { unit: ios.periodUnit, value: ios.periodNumberOfUnits ?? 0 };
    const per = unitPeriod.value === 1 ? UNIT_TR[ios.periodUnit] ?? null : periodLabel(unitPeriod);
    const duration = periodLabel(unitPeriod, ios.cycles && ios.cycles > 0 ? ios.cycles : 1);
    if (per && duration) return { priceString: iosPrice, duration, per };
  }
  return null;
}

const DAY_PER: Record<string, number> = { DAY: 1, WEEK: 7, MONTH: 30, YEAR: 365 };

/** Deneme süresi gün olarak: Google `defaultOption.freePhase`, yoksa (iOS) `introPrice` fiyatı 0 ise */
export function trialDaysOf(p: PackageLike['product']): number | null {
  const free = p.defaultOption?.freePhase?.billingPeriod;
  if (free && DAY_PER[free.unit] && free.value > 0) return free.value * DAY_PER[free.unit];
  const intro = p.introPrice;
  if (intro && intro.price === 0 && intro.periodUnit && DAY_PER[intro.periodUnit] && (intro.periodNumberOfUnits ?? 0) > 0) {
    return (intro.periodNumberOfUnits ?? 0) * DAY_PER[intro.periodUnit];
  }
  return null;
}

/** Paket türü / ISO 8601 dönem → plan türü. Aylık ve yıllık dışındakiler paywall'da gösterilmez. */
export function planKindOf(pkg: PackageLike): PlanKind | null {
  if (pkg.packageType === 'MONTHLY') return 'monthly';
  if (pkg.packageType === 'ANNUAL') return 'yearly';
  const period = pkg.product.subscriptionPeriod ?? '';
  if (period === 'P1M') return 'monthly';
  if (period === 'P1Y') return 'yearly';
  return null;
}

/** Teklifteki paketler → en çok bir aylık + bir yıllık plan (önce yıllık); fiyat boşsa paket atılır */
export function plansFromPackages(pkgs: readonly PackageLike[] | null | undefined): StorePlan[] {
  const out: StorePlan[] = [];
  for (const pkg of pkgs ?? []) {
    const kind = planKindOf(pkg);
    if (!kind || out.some((p) => p.kind === kind)) continue;
    const priceString = String(pkg.product.priceString ?? '').trim();
    if (!priceString) continue;
    out.push({
      packageId: pkg.identifier,
      kind,
      title: kind === 'monthly' ? 'Aylık' : 'Yıllık',
      priceString,
      per: kind === 'monthly' ? '/ ay' : '/ yıl',
      trialDays: trialDaysOf(pkg.product),
      trialLabel: trialLabelOf(pkg.product),
      intro: introOfferOf(pkg.product),
    });
  }
  return out.sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'yearly' ? -1 : 1));
}

/** Seçili plan için paywall alt metni (deneme başlamadan görünür; pazarlama §4.3) */
export function planTerms(p: StorePlan): string {
  const period = p.kind === 'monthly' ? 'ay' : 'yıl';
  const renew = `Abonelik her ${period} otomatik yenilenir; Google Play > Abonelikler'den istediğin zaman iptal edebilirsin.`;
  const trial = trialText(p);
  // İlk ücret indirimliyse önce o söylenir (ilk ücret yanlış anlatılmasın — Döngü 10 #4)
  const intro = p.intro ? `ilk ${p.intro.duration} ${p.intro.priceString} / ${p.intro.per}, sonra ` : '';
  if (trial) {
    return `${trial} ücretsiz dene, deneme bitince ${intro}${p.priceString} / ${period} ücretlendirilir. Deneme bitmeden iptal edersen ücret alınmaz. ${renew}`;
  }
  if (p.intro) {
    return `İlk ${p.intro.duration} ${p.intro.priceString} / ${p.intro.per}, sonra ${p.priceString} / ${period} ücretlendirilir. ${renew}`;
  }
  return `${p.priceString} / ${period}. ${renew}`;
}

/** Deneme süresi metni (Play birimiyle; eski planlarda gün sayısından) */
export const trialText = (p: Pick<StorePlan, 'trialDays' | 'trialLabel'>): string | null =>
  p.trialLabel ?? (p.trialDays ? `${p.trialDays} gün` : null);

/** Ana düğme metni */
export const planCta = (p: StorePlan): string => {
  const trial = trialText(p);
  return trial ? `${trial} ücretsiz dene` : 'Aboneliği başlat';
};

/** Google Play abonelik yönetimi sayfası (pazarlama §4.3: "Abonelikleri yönet") */
export function manageSubscriptionUrl(packageName: string, productId?: string | null): string {
  const pkg = encodeURIComponent(packageName);
  return productId
    ? `https://play.google.com/store/account/subscriptions?sku=${encodeURIComponent(productId)}&package=${pkg}`
    : `https://play.google.com/store/account/subscriptions?package=${pkg}`;
}

/** CustomerInfo'da yetki aktif mi (yapısal) */
export function entitlementActive(info: { entitlements?: { active?: Record<string, unknown> } } | null | undefined, id: string): boolean {
  return !!info?.entitlements?.active && Object.prototype.hasOwnProperty.call(info.entitlements.active, id);
}
