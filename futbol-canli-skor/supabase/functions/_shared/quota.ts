/**
 * KOTA BEKÇİSİ (saf mantık, Deno testli: tests/quota.test.ts).
 *
 * API-Sports kotaları ürün başına AYRIDIR: API-Football (futbol) ve API-NBA her biri kendi
 * 100 istek/gün kotasına sahiptir (prod logu 2026-11-17: aynı 30 dk'da futbol 63 → 59, NBA 49 → 30).
 * Bu yüzden her ürün kendi bekçisini kullanır ve diğer ürün için rezerv BIRAKMAZ.
 * (0004_quota.sql başlığındaki "ortak kota" yorumu eskidir; uygulanmış migration'a dokunulmadı.)
 *
 * Kota UTC gece yarısı sıfırlanır. Değer, öğrenildiği an ile saklanır:
 * - önceki UTC gününe aitse geçersizdir (bilinmiyor sayılır → bekçi izin verir, ilk yanıt başlığı tazeler);
 * - QUOTA_TTL_MS'den eskiyse `stale()` true döner ve /status ile yeniden sorulmalıdır
 *   (aynı gün içinde başka örnekler de kota harcar; eski değer kalanı fazla gösterir).
 */
export const QUOTA_TTL_MS = 10 * 60_000;

/**
 * Varsayılan rezervler (env ile ezilebilir). Her biri YALNIZ kendi ürününün günlük sabit işleri içindir:
 * - Futbol isteğe bağlı detay: günün kalan sabit işleri (skor-sync-schedule ~3, skor-sync-cleanup ~2) + 1 pay.
 * - Futbol durum düzeltmesi (canlı → MS, tarih başına 1 istek): kota neredeyse bitene kadar yapılır.
 * - NBA isteğe bağlı kutu skoru: NBA'in kendi sabit işleri için küçük pay.
 * - NBA box score geri doldurması: NBA_QUOTA_RESERVE'e ek pay (eskiden "futbol için" 20'ydi).
 *
 * Pro API (0018, inovasyon §0.7): futbol 7.500/gün olunca API_FOOTBALL_PAID=1 → futbol bekçisi `paid: true`
 * kurulur. Döngü 8 bulgu 7: ücretli planda da isteğe bağlı çekimler yalnız kalan > rezerv iken yapılır
 * (`allows` iki planda aynı kuralı uygular) → ücretli yolda FOOTBALL_QUOTA_RESERVE_PAID (varsayılan 500) fren olur;
 * bir hata/döngü 7.500'ü bitirmeden durur (Döngü 9: rezerv plana göre seçilir, bkz. footballOptionalReserve). Ücretsiz plan davranışı değişmedi. NBA ücretsiz kalır: bekçisi
 * API_NBA_PAID'e bağlıdır (varsayılan kapalı, bkz. paidFlags.ts) ve futbol bayrağından ETKİLENMEZ.
 */
export const DEFAULT_RESERVES = {
  footballOptional: 6,
  /** Döngü 9 bulgu 1: ücretli plan rezervi ayrı env'dedir (FOOTBALL_QUOTA_RESERVE_PAID) */
  footballOptionalPaid: 500,
  footballStatusFloor: 3,
  nbaOptional: 5,
  nbaBoxBackfill: 6,
} as const;

/** Ücretsiz plan günlük futbol kotası 100: bundan büyük bir ücretsiz rezerv isteğe bağlı çekimleri kalıcı durdurur */
export const FREE_FOOTBALL_RESERVE_MAX = 50;

/**
 * Plana göre futbol isteğe bağlı çekim rezervi (Döngü 9 bulgu 1).
 * - Ücretli: FOOTBALL_QUOTA_RESERVE_PAID (varsayılan 500). FOOTBALL_QUOTA_RESERVE ücretli planda OKUNMAZ.
 * - Ücretsiz: FOOTBALL_QUOTA_RESERVE (varsayılan 6), en fazla FREE_FOOTBALL_RESERVE_MAX. Geri dönüşte
 *   unutulmuş eski bir `FOOTBALL_QUOTA_RESERVE=500` secret'ı ücretsiz planı kilitleyemez.
 */
export function footballOptionalReserve(
  paid: boolean,
  freeRaw: string | undefined,
  paidRaw: string | undefined,
): number {
  if (paid) return envNumber(paidRaw, DEFAULT_RESERVES.footballOptionalPaid);
  return Math.min(envNumber(freeRaw, DEFAULT_RESERVES.footballOptional), FREE_FOOTBALL_RESERVE_MAX);
}

const DAY_MS = 86_400_000;
/** UTC gün numarası (kota bu sınırda sıfırlanır) */
export const utcDay = (ms: number) => Math.floor(ms / DAY_MS);

export type QuotaGuard = {
  /** Bugün (UTC) bilinen kalan istek; hiç öğrenilmediyse ya da önceki güne aitse null */
  remaining(now?: number): number | null;
  /** Yanıt başlığından ya da /status'tan öğrenilen kalan istek */
  set(remaining: number, now?: number): void;
  /** /status ile yeniden sorulmalı mı: bilinmiyor, önceki UTC günü ya da TTL aşıldı */
  stale(now?: number): boolean;
  /** `needed` istekten sonra en az `reserve` istek kalacak mı (bilinmiyorsa izin verir) */
  allows(reserve: number, needed?: number, now?: number): boolean;
};

export function createQuotaGuard(opts: { paid: boolean; ttlMs?: number }): QuotaGuard {
  const ttl = opts.ttlMs ?? QUOTA_TTL_MS;
  let value: number | null = null;
  let at = 0;
  const remaining = (now = Date.now()) => (value === null || utcDay(at) !== utcDay(now) ? null : value);
  return {
    remaining,
    set(rem, now = Date.now()) {
      if (!Number.isFinite(rem)) return;
      value = Math.max(0, rem);
      at = now;
    },
    stale(now = Date.now()) {
      return remaining(now) === null || now - at > ttl;
    },
    allows(reserve, needed = 1, now = Date.now()) {
      // Plan fark etmez (Döngü 8): ücretli planda rezerv büyüktür (FOOTBALL_QUOTA_RESERVE_PAID, varsayılan 500)
      const rem = remaining(now);
      return rem === null || rem - needed >= reserve;
    },
  };
}

/**
 * `x-ratelimit-requests-remaining` başlığı → sayı. Başlık yoksa, boşsa ya da sayı değilse null
 * (`Number('') = 0` tüm isteğe bağlı çekimleri durdururdu).
 * Çağıran, değeri isteğin GÖNDERİLDİĞİ anla damgalamalıdır (`quota.set(rem, sentAt)`): gece yarısını
 * geçen geç yanıttaki dünkü kalan "dün" sayılır ve yeni günün kotasını kilitlemez.
 */
export function remainingFromHeader(raw: string | null | undefined): number | null {
  const s = raw?.trim();
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/** Env değişkeninden sayısal ayar; boş/geçersizse varsayılan */
export function envNumber(raw: string | undefined, fallback: number): number {
  if (raw == null || raw.trim() === '') return fallback;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

/**
 * ÜCRETLİ PLAN EMNİYETİ (GELISTIRMELER 3.39). Pano (dashboard.api-football.com) aboneliği otomatik YENİLENMEZ
 * (docs/rakip-arastirmasi.md §13). Abonelik biterken API_FOOTBALL_PAID=1 ve app_config.api_paid=true kalırsa
 * dakikalık canlı cron ücretsiz 100/gün kotayı ~1 saatte bitirir. Bu yüzden ücretli bayrak açıkken /status
 * (günlük kotaya sayılmaz) okunur; plan gerçekten ücretli değilse Edge ücretsiz moda düşer (bkz. apiFootball.checkPaidPlan).
 */
export const FREE_FOOTBALL_DAILY_LIMIT = 100;
/** subscription.end bu kadar gün içindeyse günlük uyarı loglanır */
export const PLAN_EXPIRY_WARN_DAYS = 3;

/** /status yanıtının plan ve kota alanları (okunamayan alan null) */
export type FootballPlanStatus = {
  plan: string | null;
  /** subscription.end (API'nin döndürdüğü metin, ör. "2027-01-09T09:15:00+00:00") */
  end: string | null;
  endMs: number | null;
  active: boolean | null;
  limitDay: number | null;
  current: number | null;
};

const numOrNull = (v: unknown): number | null => {
  if (v === null || v === undefined || (typeof v === 'string' && v.trim() === '')) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/**
 * API-Football /status gövdesi → plan durumu (saf). `response` nesne ya da (hata durumunda) dizi gelebilir.
 * Hiçbir alan okunamazsa null (ör. `{"errors":{"token":…},"response":[]}`).
 */
// deno-lint-ignore no-explicit-any
export function parsePlanStatus(body: any): FootballPlanStatus | null {
  const r = Array.isArray(body?.response) ? body.response[0] : body?.response;
  if (!r || typeof r !== 'object') return null;
  const s = r.subscription && typeof r.subscription === 'object' ? r.subscription : {};
  const plan = typeof s.plan === 'string' && s.plan.trim() ? s.plan.trim() : null;
  const endMs = typeof s.end === 'string' && s.end.trim() ? Date.parse(s.end) : NaN;
  const end = Number.isFinite(endMs) ? (s.end as string) : null;
  const active = typeof s.active === 'boolean' ? s.active : null;
  const limitDay = numOrNull(r.requests?.limit_day);
  const current = numOrNull(r.requests?.current);
  if (plan === null && end === null && active === null && limitDay === null) return null;
  return { plan, end, endMs: end === null ? null : endMs, active, limitDay, current };
}

/**
 * - `paid`: plan ücretli ve geçerli → ücretli mod.
 * - `degraded`: plan "Free", active=false, end geçmiş ya da limit_day ≤ 100 → ücretsiz moda düşülür.
 * - `unknown`: /status okunamadı → mevcut mod KORUNUR (bir ağ hatası prod planını değiştirmesin).
 */
export type PlanVerdict = {
  state: 'paid' | 'degraded' | 'unknown';
  reasons: string[];
  /** subscription.end'e kalan gün (kesirli; geçmişse negatif), bilinmiyorsa null */
  daysLeft: number | null;
  /** plan geçerli ama PLAN_EXPIRY_WARN_DAYS gün içinde bitiyor */
  expiringSoon: boolean;
};

export function paidPlanVerdict(st: FootballPlanStatus | null, now: number): PlanVerdict {
  if (!st) return { state: 'unknown', reasons: ['status_okunamadi'], daysLeft: null, expiringSoon: false };
  const reasons: string[] = [];
  if (st.plan !== null && /^free$/i.test(st.plan)) reasons.push(`plan=${st.plan}`);
  if (st.active === false) reasons.push('active=false');
  if (st.endMs !== null && st.endMs <= now) reasons.push(`end=${st.end} (geçti)`);
  if (st.limitDay !== null && st.limitDay <= FREE_FOOTBALL_DAILY_LIMIT) reasons.push(`limit_day=${st.limitDay}`);
  const daysLeft = st.endMs === null ? null : (st.endMs - now) / DAY_MS;
  const state = reasons.length ? 'degraded' : 'paid';
  return { state, reasons, daysLeft, expiringSoon: state === 'paid' && daysLeft !== null && daysLeft <= PLAN_EXPIRY_WARN_DAYS };
}

/** Bitiş uyarısı bu UTC gününde loglanmalı mı (instance başına günde bir kez) */
export const shouldWarnExpiry = (v: PlanVerdict, lastWarnDay: number | null, now: number): boolean =>
  v.expiringSoon && lastWarnDay !== utcDay(now);

/** app_config.football_plan_state satırına yazılan özet (sırrı/anahtarı içermez) */
export function planStateRecord(st: FootballPlanStatus | null, v: PlanVerdict, now: number) {
  return {
    state: v.state,
    reasons: v.reasons,
    plan: st?.plan ?? null,
    end: st?.end ?? null,
    active: st?.active ?? null,
    limit_day: st?.limitDay ?? null,
    current: st?.current ?? null,
    days_left: v.daysLeft === null ? null : Math.round(v.daysLeft * 10) / 10,
    checked_at: new Date(now).toISOString(),
  };
}

/**
 * HESAP ASKISI (Döngü 24, test-raporu Döngü 18 bulgu 1/5). Askıdaki API-Sports hesabı her isteğe
 * `{"errors":{"access":"Your account is suspended, check on https://dashboard.api-football.com."}}` (ya da kökte `access`)
 * döndürür. Genel hata gibi görünmesin: tanınır, instance başına en çok SUSPEND_WARN_MS'de bir tek satır uyarı basılır.
 * Ürün başına (futbol / NBA) aynı hesap: ikisi de bu yardımcıyı kullanır. Saf (env/ağ yok).
 */
export const SUSPEND_WARN_MS = 10 * 60_000;

// deno-lint-ignore no-explicit-any
export function suspendedReason(body: any): string | null {
  const errs = body?.errors;
  const cands: unknown[] = [body?.access, errs?.access, ...(Array.isArray(errs) ? errs : [])];
  for (const c of cands) {
    const s = typeof c === 'string' ? c : c && typeof c === 'object' ? JSON.stringify(c) : '';
    if (/suspend/i.test(s)) return s.slice(0, 200);
  }
  return null;
}

/** Tek satırlık askı uyarısı (ürün adıyla) */
export const suspendedLine = (product: string, reason: string) =>
  `[api-sports] HESAP ASKIDA (${product}) — tüm istekler reddediliyor, veri güncellenmez. dashboard.api-football.com → hesap/abonelik durumunu kontrol edin. API yanıtı: ${reason}`;

/** Instance başına kısıtlı uyarıcı: true dönerse çağıran uyarıyı basar */
export function createSuspendWarner(intervalMs = SUSPEND_WARN_MS) {
  let last = -Infinity;
  return (now = Date.now()): boolean => {
    if (now - last < intervalMs) return false;
    last = now;
    return true;
  };
}
