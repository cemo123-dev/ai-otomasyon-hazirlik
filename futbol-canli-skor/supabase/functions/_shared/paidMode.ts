/**
 * TEK ANAHTARLI ÜCRETLİ MOD (Döngü 22, saf mantık — Deno testli: tests/paidMode.test.ts).
 *
 * Ücretli futbol modunun tek ayarı `app_config.api_paid` (0011/0018). Bu satır:
 *   - cron takvimini değiştirir (0018/0019 tetikleyicisi),
 *   - istemcinin planını belirler (0028 football_paid_config → useApiPaid / usePaidFeature),
 *   - Edge'in modunu belirler (bu dosya + apiFootball.refreshPaidConfig; ≤ 60 sn'de bir okunur).
 * Secret `API_FOOTBALL_PAID=1` artık zorunlu değildir; tanımlıysa DB'den bağımsız olarak "yapılandırıldı" sayılır
 * (eski runbook ile geriye uyum). Her iki yolda da gerçek mod /status doğrulamasından geçer (3.39):
 * plan ücretli DOĞRULANMADAN ücretli moda girilmez (ödeme işlenmemişse api_paid=true olsa da ücretsiz yol).
 *
 * [K-API] özellikleri (docs/pazarlama-stratejisi.md §3.3): ücretli modda varsayılan AÇIK. Her biri
 * `app_config.football_features` (0028) içinde tek tek kapatılabilir (acil kapatma; deploy gerekmez).
 * Bu dosya hiçbir şey içe aktarmaz (env, DB, ağ yok).
 */
export const FOOTBALL_FEATURES = ['standings', 'smart_alarm', 'red_card', 'halftime_auto', 'live_detail'] as const;
export type FootballFeature = (typeof FOOTBALL_FEATURES)[number];
export type FeatureFlags = Record<FootballFeature, boolean>;

export const ALL_FEATURES_ON: Readonly<FeatureFlags> = Object.freeze(
  Object.fromEntries(FOOTBALL_FEATURES.map((f) => [f, true])) as FeatureFlags,
);

/** football_paid_config() (0028) yanıtı → { dbPaid, planState, features }. Okunamazsa null (mod değişmez). */
export type PaidConfig = { dbPaid: boolean; planState: string | null; features: FeatureFlags };

// deno-lint-ignore no-explicit-any
export function parsePaidConfig(raw: any): PaidConfig | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || typeof raw.paid !== 'boolean') return null;
  const f = raw.features && typeof raw.features === 'object' && !Array.isArray(raw.features) ? raw.features : {};
  // Yalnız açıkça `false` kapatır: bilinmeyen/eksik anahtar açık sayılır (yeni özellik eski satırla kilitlenmesin)
  const features = Object.fromEntries(FOOTBALL_FEATURES.map((k) => [k, f[k] !== false])) as FeatureFlags;
  const planState = typeof raw.plan_state === 'string' ? raw.plan_state : null;
  return { dbPaid: raw.paid, planState, features };
}

/** Ücretli mod YAPILANDIRILDI mı: secret '1' ya da DB api_paid=true (gerçek mod ayrıca /status ister) */
export const footballConfigured = (secretOn: boolean, dbPaid: boolean | null): boolean => secretOn || dbPaid === true;

/**
 * /status doğrulaması: 'unverified' (henüz okunmadı ya da hep okunamadı) → ücretsiz yol. 'paid' → ücretli.
 * 'degraded' → ücretsiz (abonelik bitti / ödeme işlenmedi).
 */
export type PlanGate = 'unverified' | 'paid' | 'degraded';

/** /status kararı → yeni kapı. 'unknown' (ağ hatası) mevcut kapıyı KORUR: doğrulanmış plan bir hatayla düşmez */
export function nextPlanGate(prev: PlanGate, verdict: 'paid' | 'degraded' | 'unknown'): PlanGate {
  return verdict === 'unknown' ? prev : verdict;
}

export const paidModeActive = (configured: boolean, gate: PlanGate): boolean => configured && gate === 'paid';

/** Doğrulanmamış kapıda /status daha sık denenir (1 dk); doğrulanmışta QUOTA_TTL_MS (10 dk) */
export const UNVERIFIED_RETRY_MS = 60_000;

/** Özellik bu instance'ta açık mı: ücretli mod etkin VE bayrağı kapatılmamış */
export const featureOn = (active: boolean, flags: Readonly<FeatureFlags>, f: FootballFeature): boolean => active && flags[f] !== false;
