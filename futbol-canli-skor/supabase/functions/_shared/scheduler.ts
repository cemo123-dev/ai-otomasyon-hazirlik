/**
 * AKILLI ZAMANLAYICI (F12b, saf mantık — Deno testli: tests/scheduler.test.ts). Spec: docs/inovasyon-onerileri.md §4.4.
 *
 * Sürüm 4 kapsamı: YALNIZ NBA kullanır (sync-nba `mode=tick`, 0026 `nba-sync-tick` her 5 dk). Futbol Pro API ile
 * dakikalık cron'da kalır; futbol `DEFAULT_CFG` ileride ücretsiz plana dönüş için durur (testler de onu kullanır).
 *
 * Karar DB'deki maçlardan verilir (API'ye sorulmaz): maç penceresi yoksa tick 0 API isteği yapar.
 * Pencere varsa aralık, bugünkü (UTC) kalan kotadan rezerv ve beklenen olay yoklamaları düşülerek
 * kalan pencere dakikalarına yayılır: minGapMin (4) … maxGapMin (30). Olay anları (başlama, devre arası,
 * maç sonu) ayrıca yoklanır; bütçe düşükken (lowBudget) yalnız takip edilen maçlar hızlı/olaylı yoklanır.
 *
 * Bu dosya yalnız `./types.ts` içe aktarır (env, DB, ağ yok).
 */
import { FINISHED, LIVE } from './types.ts';

export type Sport = 'football' | 'nba';
/** pre: başlamadı (NS/TBD) · live: canlı/devre arası · finished: bitti · off: ertelendi/iptal/bilinmiyor */
export type Phase = 'pre' | 'live' | 'finished' | 'off';

export function phaseOf(sport: Sport, status: string): Phase {
  if (sport === 'nba') {
    // nbaApi.normalizeStatus yalnız NS / LIVE / HT / FT üretir
    if (status === 'NS') return 'pre';
    if (status === 'LIVE' || status === 'HT') return 'live';
    if (status === 'FT') return 'finished';
    return 'off';
  }
  if (status === 'NS' || status === 'TBD') return 'pre';
  if (LIVE.includes(status)) return 'live';
  if (FINISHED.includes(status)) return 'finished';
  return 'off';
}

export type Candidate = {
  fixtureId: number;
  kickoffMs: number;
  status: string;
  /** match_follows'ta en az 1 kayıt */
  followed: boolean;
  /** futbol: biten + teaser yok; NBA: FT + (stats veya box_score yok) */
  needsDetail: boolean;
};

export type SchedulerCfg = {
  /** en sık yoklama (dk) */
  minGapMin: number;
  /** en seyrek yoklama (dk; eski sabit ritim) */
  maxGapMin: number;
  /** pencere başlangıcı: başlama − bu kadar */
  preKickoffMin: number;
  /** pencere sonu: başlama + bu kadar (DB'de hâlâ "pre" ise) */
  spanMin: number;
  /** DB'de canlı görünen maç için span'e ek süre (takılı canlı sonsuza dek yoklanmaz) */
  stuckExtraMin: number;
  /** biten + detayı eksik maç bu süre boyunca maxGap ritminde yoklanır (yalnız futbol; NBA'de 0) */
  detailWindowMin: number;
  /** başlamadan sonra olay yoklamaları (dk) */
  milestonesMin: number[];
  /** tick'in dokunmayacağı kota (günün sabit işleri + zenginleştirme payı) */
  reserve: number;
  /** bir yoklamanın ortalama istek maliyeti */
  costPerPoll: number;
  /** (kalan − rezerv) bunun altındaysa takipsiz pencereler maxGap'te, olay yoklaması yalnız takipli maçta */
  lowBudget: number;
  /** NBA "yalnız zenginleştirme" en sık aralığı (dk) */
  enrichGapMin: number;
  /**
   * Bugün (UTC) bitecek ya da detayı bekleyen maç başına zenginleştirme maliyeti (istek). Bütçeden önceden
   * düşülür ki canlı yoklama, biten maçların kutu skorunu aç bırakmasın. NBA: 2 (/games/statistics +
   * /players/statistics). Futbol: 0 (teaser AI ile, ayrı kota bekçisi).
   */
  enrichCostPerGame: number;
};

export const DEFAULT_CFG: Record<Sport, SchedulerCfg> = {
  football: {
    minGapMin: 4, maxGapMin: 30, preKickoffMin: 5, spanMin: 135, stuckExtraMin: 60, detailWindowMin: 240,
    milestonesMin: [2, 50, 115, 125], reserve: 6, costPerPoll: 1.5, lowBudget: 20, enrichGapMin: 30, enrichCostPerGame: 0,
  },
  nba: {
    minGapMin: 4, maxGapMin: 30, preKickoffMin: 5, spanMin: 165, stuckExtraMin: 60, detailWindowMin: 0,
    milestonesMin: [5, 75, 140, 155], reserve: 11, costPerPoll: 1.3, lowBudget: 20, enrichGapMin: 30, enrichCostPerGame: 2,
  },
};
// NBA reserve 11 = DEFAULT_RESERVES.nbaOptional (5) + nbaBoxBackfill (6): zenginleştirme payı tick'e yedirilmez.
// Futbol milestone'ları: +2 başladı, +50 devre arası (HT ~+47..+63), +115 ve +125 maç sonu (uzatmalar dahil).
// NBA milestone'ları ⚠ AYARLANABİLİR (ilk hafta sync_poll_log ile): +5 başladı, +75 devre arası (~+70..+85),
// +140 / +155 maç sonu (~+135..+155; uzatmada geç biter). Deploy'suz değiştirmek için secret NBA_TICK_MILESTONES
// (ör. "5,75,140,155"; bkz. parseMilestones).

const MIN_MS = 60_000;
const DAY_MS = 86_400_000;
/** Aralık karşılaştırmasında cron / claim gecikmesi payı (dk); tick periyodundan (5 dk) çok küçük */
export const ELAPSED_TOLERANCE_MIN = 0.5;

/** Kota sıfırlanması: bir sonraki UTC gece yarısı (quota.ts utcDay ile aynı varsayım ⚠ API panosunda doğrula) */
export function nextUtcMidnight(nowMs: number): number {
  return (Math.floor(nowMs / DAY_MS) + 1) * DAY_MS;
}

/**
 * Aday yükleme ufku (sync_candidates p_until): en az bugünün sonu (UTC). 23:55 tick'inde 00:00–00:04 UTC başlayan
 * maçın ön penceresi (başlama − preKickoffMin) kaçmasın diye ufuk şimdi + preKickoffMin + bir tick (5 dk) kadar uzar
 * (Döngü 13 bulgu 7). Bütçe hesabı yine yalnız bugünü (nextUtcMidnight) sayar.
 */
export const TICK_PERIOD_MIN = 5;
export function candidateHorizon(nowMs: number, cfg: Pick<SchedulerCfg, 'preKickoffMin'>): number {
  return Math.max(nextUtcMidnight(nowMs), nowMs + (cfg.preKickoffMin + TICK_PERIOD_MIN) * MIN_MS);
}

/** Kısmi ayar → tam ayar (verilmeyen alanlar spor varsayılanından) */
export function cfgFor(sport: Sport, over?: Partial<SchedulerCfg>): SchedulerCfg {
  return { ...DEFAULT_CFG[sport], ...(over ?? {}) };
}

/**
 * "5,75,140,155" → [5, 75, 140, 155]. Boş / geçersiz (negatif, sayı olmayan, 600 dk üstü) → fallback.
 * Boş parçalar atılır ("5,75," → [5, 75]; `Number('')` 0 sayılıp başlamaya fazladan yoklama eklemesin);
 * hiç parça kalmazsa (" , ") fallback (Döngü 13 bulgu 5). Sıralanır, tekrarlar atılır.
 */
export function parseMilestones(raw: string | undefined, fallback: number[]): number[] {
  if (raw == null || raw.trim() === '') return fallback;
  const parts = raw.split(',').map((s) => s.trim()).filter((s) => s !== '').map(Number);
  if (!parts.length || parts.some((n) => !Number.isFinite(n) || n < 0 || n > 600)) return fallback;
  return [...new Set(parts)].sort((a, b) => a - b);
}

/**
 * Tick'in kullanacağı kalan kota. `memory`: bu Edge örneğinin bekçisi (bugünkü değer ya da null).
 * Yoksa sync_state'teki değer bugüne aitse o; önceki UTC gününe aitse kota sıfırlanmıştır → `dailyLimit`
 * (iyimser; ilk yoklamanın yanıt başlığı gerçek değeri yazar). Hiç bilinmiyorsa null (aralık maxGap).
 */
export function effectiveRemaining(i: {
  memory: number | null;
  stored: number | null;
  storedAtMs: number | null;
  nowMs: number;
  dailyLimit: number;
}): number | null {
  if (i.memory !== null) return i.memory;
  if (i.stored === null || i.storedAtMs === null) return null;
  const today = Math.floor(i.nowMs / DAY_MS);
  const day = Math.floor(i.storedAtMs / DAY_MS);
  if (day === today) return i.stored;
  return day < today ? i.dailyLimit : null;
}

/** sync_candidates RPC satırı → Candidate (geçersiz tarih/kimlik atılır) */
export function candidateFromRow(r: {
  fixture_id: number | string;
  kickoff_at: string;
  status_short: string | null;
  followed: boolean | null;
  needs_detail: boolean | null;
}): Candidate | null {
  const kickoffMs = Date.parse(r.kickoff_at);
  const fixtureId = Number(r.fixture_id);
  if (!Number.isFinite(kickoffMs) || !Number.isFinite(fixtureId)) return null;
  return {
    fixtureId,
    kickoffMs,
    status: r.status_short ?? '',
    followed: r.followed === true,
    needsDetail: r.needs_detail === true,
  };
}

export type Window = { fixtureId: number; startMs: number; endMs: number; followed: boolean; kind: 'live' | 'detail' };

/** Adayların yoklama pencereleri ('off' ve detaysız biten maçlar pencere üretmez) */
export function windowsOf(c: Candidate[], sport: Sport, cfg: SchedulerCfg): Window[] {
  const out: Window[] = [];
  for (const x of c) {
    const k = x.kickoffMs;
    const ph = phaseOf(sport, x.status);
    const base = { fixtureId: x.fixtureId, followed: x.followed };
    if (ph === 'pre') {
      out.push({ ...base, startMs: k - cfg.preKickoffMin * MIN_MS, endMs: k + cfg.spanMin * MIN_MS, kind: 'live' });
    } else if (ph === 'live') {
      out.push({
        ...base,
        startMs: k - cfg.preKickoffMin * MIN_MS,
        endMs: k + (cfg.spanMin + cfg.stuckExtraMin) * MIN_MS,
        kind: 'live',
      });
    } else if (ph === 'finished' && x.needsDetail && cfg.detailWindowMin > 0) {
      out.push({ ...base, startMs: k, endMs: k + (cfg.spanMin + cfg.detailWindowMin) * MIN_MS, kind: 'detail' });
    }
  }
  return out;
}

/** [fromMs, toMs) içinde pencerelerin birleşim uzunluğu (dk); çakışmalar bir kez sayılır */
export function unionMinutes(w: Window[], fromMs: number, toMs: number): number {
  const iv = w
    .map((x) => [Math.max(x.startMs, fromMs), Math.min(x.endMs, toMs)] as const)
    .filter(([s, e]) => e > s)
    .sort((a, b) => a[0] - b[0]);
  let total = 0;
  let curS = -Infinity;
  let curE = -Infinity;
  for (const [s, e] of iv) {
    if (s > curE) {
      if (curE > curS) total += curE - curS;
      curS = s;
      curE = e;
    } else if (e > curE) {
      curE = e;
    }
  }
  if (curE > curS) total += curE - curS;
  return total / MIN_MS;
}

/**
 * (afterMs, untilMs] aralığına düşen olay anları (sıralı, tekil); followedOnly ise yalnız takip edilen maçlar.
 * Yalnız başlamamış / canlı maçlar olay üretir (biten ya da ertelenen maç için olay yoklaması yapılmaz).
 */
export function milestonesBetween(
  c: Candidate[],
  sport: Sport,
  cfg: SchedulerCfg,
  afterMs: number,
  untilMs: number,
  followedOnly: boolean,
): number[] {
  const out = new Set<number>();
  for (const x of c) {
    const ph = phaseOf(sport, x.status);
    if (ph !== 'pre' && ph !== 'live') continue;
    if (followedOnly && !x.followed) continue;
    for (const m of cfg.milestonesMin) {
      const t = x.kickoffMs + m * MIN_MS;
      if (t > afterMs && t <= untilMs) out.add(t);
    }
  }
  return [...out].sort((a, b) => a - b);
}

export type PollReason =
  | 'paid'
  | 'no_window'
  | 'budget_exhausted'
  | 'too_soon'
  | 'milestone'
  | 'interval'
  | 'detail'
  | 'wait';

export type PollInput = {
  sport: Sport;
  nowMs: number;
  lastPollMs: number | null;
  /** bugünkü (UTC) kalan kota; bilinmiyorsa null */
  remaining: number | null;
  candidates: Candidate[];
  paid: boolean;
  cfg?: Partial<SchedulerCfg>;
};

export type PollDecision = {
  poll: boolean;
  reason: PollReason;
  /** uygulanan aralık (dk); no_window / budget_exhausted'ta null */
  gapMin: number | null;
  /** tahmini sonraki yoklama (log ve F12c için) */
  nextDueMs: number | null;
  activeWindows: number;
  /** remaining − reserve */
  budget: number | null;
};

/** Bütçeye göre aralık (dk): §4.4 adım 6 */
function budgetGap(i: PollInput, cfg: SchedulerCfg, all: Window[], active: Window[], budget: number | null, low: boolean): number {
  const onlyDetail = active.every((w) => w.kind === 'detail');
  if (onlyDetail || budget === null) return cfg.maxGapMin;
  const reset = nextUtcMidnight(i.nowMs);
  const events = milestonesBetween(i.candidates, i.sport, cfg, i.nowMs, reset, low).length;
  // Bugün bitecek (pencere sonu sıfırlamadan önce) ya da detayı bekleyen maçların zenginleştirme payı
  const pendingEnrich = cfg.enrichCostPerGame > 0
    ? i.candidates.filter((c) => {
      const ph = phaseOf(i.sport, c.status);
      if (ph === 'finished') return c.needsDetail;
      return (ph === 'pre' || ph === 'live') && c.kickoffMs + cfg.spanMin * MIN_MS <= reset;
    }).length * cfg.enrichCostPerGame
    : 0;
  const allowance = (budget - events * cfg.costPerPoll - pendingEnrich) / cfg.costPerPoll;
  // Yalnız canlı pencereler: detay penceresi zaten maxGap ritminde yoklanır
  const windowMin = unionMinutes(all.filter((w) => w.kind === 'live' && w.endMs > i.nowMs), i.nowMs, reset);
  let gap = allowance <= 0 ? cfg.maxGapMin : Math.min(cfg.maxGapMin, Math.max(cfg.minGapMin, windowMin / allowance));
  // Düşük bütçe: takip edilmeyen maçlar için hız yok
  if (low && !active.some((w) => w.kind === 'live' && w.followed)) gap = cfg.maxGapMin;
  return gap;
}

export function decidePoll(i: PollInput): PollDecision {
  const cfg = cfgFor(i.sport, i.cfg);
  const now = i.nowMs;
  const all = windowsOf(i.candidates, i.sport, cfg);
  const active = all.filter((w) => w.startMs <= now && now <= w.endMs);
  const budget = i.remaining === null ? null : i.remaining - cfg.reserve;

  // 1) Pencere yok → API'ye gidilmez. Ücretli planda da önce gelir (Döngü 13 bulgu 8): API_NBA_PAID yanlışlıkla
  // ücretsiz planda açılırsa pencere dışı tick'ler kotayı harcamasın.
  if (!active.length) {
    const future = all.filter((w) => w.startMs > now).map((w) => w.startMs);
    return {
      poll: false,
      reason: 'no_window',
      gapMin: null,
      nextDueMs: future.length ? Math.min(...future) : null,
      activeWindows: 0,
      budget,
    };
  }
  // 2) Ücretli plan (API_NBA_PAID): pencere içinde her tick yoklar (kota bekçisi ayrıca korur)
  if (i.paid) {
    return { poll: true, reason: 'paid', gapMin: 1, nextDueMs: now + MIN_MS, activeWindows: active.length, budget };
  }
  // 3) Rezerv korunur
  if (budget !== null && budget < cfg.costPerPoll) {
    return { poll: false, reason: 'budget_exhausted', gapMin: null, nextDueMs: nextUtcMidnight(now), activeWindows: active.length, budget };
  }
  // 4) Çok sık değil (sert alt sınır: tolerans uygulanmaz)
  const elapsed = i.lastPollMs === null ? Infinity : (now - i.lastPollMs) / MIN_MS;
  if (elapsed < cfg.minGapMin) {
    return {
      poll: false,
      reason: 'too_soon',
      gapMin: cfg.minGapMin,
      nextDueMs: (i.lastPollMs ?? now) + cfg.minGapMin * MIN_MS,
      activeWindows: active.length,
      budget,
    };
  }
  const low = budget !== null && budget < cfg.lowBudget;
  const gap = budgetGap(i, cfg, all, active, budget, low);
  const nextDueMs = (i.lastPollMs ?? now) + gap * MIN_MS;
  // 5) Son yoklamadan bu yana olay anı geçtiyse hemen
  const since = i.lastPollMs ?? now - cfg.maxGapMin * MIN_MS;
  if (milestonesBetween(i.candidates, i.sport, cfg, since, now, low).length) {
    return { poll: true, reason: 'milestone', gapMin: gap, nextDueMs: now + gap * MIN_MS, activeWindows: active.length, budget };
  }
  // 6-7) Aralık doldu mu?
  const onlyDetail = active.every((w) => w.kind === 'detail');
  // Tolerans: last_poll_at claim anındaki DB now() (tick'in nowMs'inden ~1 sn sonra). Toleranssız 30 dk aralık
  // 5 dk cron'da fiilen 35 dk olurdu (Döngü 13 bulgu 4).
  if (elapsed + ELAPSED_TOLERANCE_MIN >= gap) {
    return {
      poll: true,
      reason: onlyDetail ? 'detail' : 'interval',
      gapMin: gap,
      nextDueMs: now + gap * MIN_MS,
      activeWindows: active.length,
      budget,
    };
  }
  return { poll: false, reason: 'wait', gapMin: gap, nextDueMs, activeWindows: active.length, budget };
}

/** NBA: yoklama yapılmayan tick'te yalnız zenginleştirme çalışsın mı? */
export function shouldEnrichOnly(i: {
  nowMs: number;
  lastEnrichMs: number | null;
  candidates: Candidate[];
  cfg?: Partial<SchedulerCfg>;
}): boolean {
  const cfg = cfgFor('nba', i.cfg);
  const pending = i.candidates.some((c) => c.needsDetail && phaseOf('nba', c.status) === 'finished');
  if (!pending) return false;
  // Tolerans: last_enrich_at claim anındaki DB now() (decidePoll ile aynı; Döngü 14 bulgu 1)
  return i.lastEnrichMs === null || i.nowMs - i.lastEnrichMs + ELAPSED_TOLERANCE_MIN * MIN_MS >= cfg.enrichGapMin * MIN_MS;
}
