/**
 * FUTBOL ÜCRETLİ PLAN GÜNLÜK KOTA TAHMİNİ (Döngü 22, saf mantık — Deno testli: tests/footballBudget.test.ts).
 *
 * API-Football Pro: 7.500 istek/gün (UTC gece yarısı sıfırlanır). Ücretli takvim (0018): canlı iş `* 9-23` UTC
 * her dakika, fikstür `0 3,15` UTC (−1…+fixture_days_ahead gün), temizlik 23:15 UTC. Tahmin bir UTC gününün
 * takip edilen maç başlama saatlerinden yapılır (fikstür senkronu zaten çektiği veriden; ek istek yok):
 *   canlı liste    : penceredeki her dakika 1 (maç olmasa da)                      → 900
 *   canlı detay    : dakika başına ceil((canlı + yeni biten) / 20) (fixtures?ids=)  → maç saatlerine göre
 *   fikstür        : 2 × (gün sayısı + 2) + biten maç detay partileri
 *   puan durumu    : lig+sezon başına ≤ 6 saatte 1 → fikstür çalıştırması başına 1 (günde 2)
 *   devre arası    : maç başına 1 (otomatik rapor, generate-halftime)
 *   maç önü (AI)   : maç başına en kötü 8 (ilk 11 ×4 deneme + sakatlık + 2 takım formu + toplu detay)
 *   temizlik       : 1 + 1
 *   takılı fikstür : 2 × ceil(40 / 20) (Döngü 28; stuckFixtures.STUCK_LIMITS.footballPaid ile aynı, testte sınanır)
 * Sonuç `budgetVerdict` ile sınanır: tahmin × güvenlik çarpanı + rezerv ≤ günlük limit.
 * Bu dosya hiçbir şey içe aktarmaz.
 */
export const PRO_DAILY_LIMIT = 7500;
/** quota.DEFAULT_RESERVES.footballOptionalPaid ile aynı (isteğe bağlı çekimler bu eşiğin altında durur) */
export const PRO_RESERVE = 500;
/** Tahmin hatası payı (uzatmalar, ertelenen maçlar, elle yeniden deneme, ikinci instance) */
export const SAFETY_FACTOR = 1.5;

const MIN_MS = 60_000;
const DAY_MS = 86_400_000;
/** stuckFixtures.STUCK_LIMITS.footballPaid (içe aktarma yok; eşitlik tests/stuckFixtures_d28.test.ts'te) */
export const STUCK_FOOTBALL_PAID_MAX = 40;

export type BudgetOpts = {
  /** ücretli canlı cron penceresi (UTC saat, [start, end)) */
  liveStartHour: number;
  liveEndHour: number;
  /** başlamadan sonra canlı listede kalma süresi (dk; 90 + devre arası 15 + uzatmalar) */
  liveSpanMin: number;
  /** fixture_days_ahead (1–7) */
  daysAhead: number;
  /** puan durumu çekilen lig+sezon sayısı */
  standingsTargets: number;
  halftimePerMatch: number;
  previewPerMatch: number;
};

export const DEFAULT_BUDGET_OPTS: BudgetOpts = {
  liveStartHour: 9,
  liveEndHour: 24,
  liveSpanMin: 125,
  daysAhead: 7,
  standingsTargets: 16,
  halftimePerMatch: 1,
  previewPerMatch: 8,
};

export type BudgetEstimate = {
  matches: number;
  liveList: number;
  liveDetail: number;
  schedule: number;
  standings: number;
  halftime: number;
  preview: number;
  cleanup: number;
  /** Döngü 28: takılı NS fikstür tazeleme (schedule başına ids= partisi; _shared/stuckFixtures.ts) */
  stuck: number;
  total: number;
};

/** UTC günü (dayStartMs = o günün 00:00Z) için tahmini istek sayısı; kickoffs: takip edilen maçların başlama anları */
export function estimateFootballDay(kickoffsMs: number[], dayStartMs: number, over: Partial<BudgetOpts> = {}): BudgetEstimate {
  const o = { ...DEFAULT_BUDGET_OPTS, ...over };
  const dayEnd = dayStartMs + DAY_MS;
  const ko = kickoffsMs.filter((k) => Number.isFinite(k) && k >= dayStartMs && k < dayEnd);
  const winStart = dayStartMs + o.liveStartHour * 60 * MIN_MS;
  const winEnd = dayStartMs + o.liveEndHour * 60 * MIN_MS;
  const winMin = Math.max(0, Math.round((winEnd - winStart) / MIN_MS));

  let liveDetail = 0;
  for (let i = 0; i < winMin; i++) {
    const t = winStart + i * MIN_MS;
    let n = 0;
    for (const k of ko) {
      // canlı [k, k+span) + biten dakika (k+span): ikisi de aynı ids= partisine girer
      if (t >= k && t <= k + o.liveSpanMin * MIN_MS) n++;
    }
    if (n) liveDetail += Math.ceil(n / 20);
  }
  const finishedBatches = Math.ceil(ko.length / 20);
  const schedule = 2 * (o.daysAhead + 2) + 2 * finishedBatches;
  const standings = 2 * o.standingsTargets;
  const halftime = ko.length * o.halftimePerMatch;
  const preview = ko.length * o.previewPerMatch;
  const cleanup = 2;
  // Döngü 28: ücretli schedule günde 2 (03:00/15:00Z) × en çok 40 id / 20 = 2 istek (çoğu gün 0; tavan sayılır)
  const stuck = 2 * Math.ceil(STUCK_FOOTBALL_PAID_MAX / 20);
  const total = winMin + liveDetail + schedule + standings + halftime + preview + cleanup + stuck;
  return { matches: ko.length, liveList: winMin, liveDetail, schedule, standings, halftime, preview, cleanup, stuck, total };
}

export type BudgetVerdict = { ok: boolean; total: number; withMargin: number; limit: number; reserve: number; headroom: number };

/** tahmin × SAFETY_FACTOR + rezerv ≤ limit mi; headroom = limit − rezerv − tahmin×çarpan */
export function budgetVerdict(total: number, limit = PRO_DAILY_LIMIT, reserve = PRO_RESERVE, factor = SAFETY_FACTOR): BudgetVerdict {
  const withMargin = Math.ceil(total * factor);
  const headroom = limit - reserve - withMargin;
  return { ok: headroom >= 0, total, withMargin, limit, reserve, headroom };
}
