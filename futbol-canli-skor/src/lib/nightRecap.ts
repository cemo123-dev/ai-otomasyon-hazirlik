// F1 "Gece ne oldu?" kartının saf kuralları (Döngü 16 bulgu 2): saat ve pencere TSİ'ye (Europe/Istanbul) göre, cihaz
// saat diliminden bağımsız; sunucudaki digestWindow ile aynı: [dün 12:00 TSİ, bugün 12:00 TSİ).
// İçe aktarma yok (Deno testi doğrudan okur): TSİ gün başı `lib/days.ts` istanbulDayStartMs parametreyle gelir.

export type DayStartFn = (offset: number, now?: number) => number;
type NightMatch = {
  sport_type: string;
  status_short: string;
  home_score: number | null;
  away_score: number | null;
  home_team_id?: number | null;
  away_team_id?: number | null;
  kickoff_at: string;
};

const HOUR = 3_600_000;
export const NIGHT_CUTOFF_H = 12;

/** Bugünün TSİ 12:00'si (ms) */
export const tsiNoonMs = (nowMs: number, dayStart: DayStartFn) => dayStart(0, nowMs) + NIGHT_CUTOFF_H * HOUR;

/** [dün 12:00 TSİ, bugün 12:00 TSİ); önizlemede zorlanırsa son 24 saat (dakikaya yuvarlı: render'lar arasında sabit) */
export function nightWindow(nowMs: number, forced: boolean, dayStart: DayStartFn): { from: number; to: number } {
  if (forced) {
    const m = Math.floor(nowMs / 60_000) * 60_000;
    return { from: m - 24 * HOUR, to: m + 60_000 };
  }
  const to = tsiNoonMs(nowMs, dayStart);
  return { from: to - 24 * HOUR, to };
}

/** Kart sabah görünür: TSİ saat < 12:00 (önizlemede zorlanabilir) */
export const nightCardVisibleAt = (nowMs: number, forced: boolean, dayStart: DayStartFn) => forced || nowMs < tsiNoonMs(nowMs, dayStart);

/** Pencere + FT + skorlu + takip edilen takım süzgeci; başlama sırasıyla */
export function nightGames<T extends NightMatch>(all: Iterable<T>, teamIds: Set<number>, win: { from: number; to: number }): T[] {
  return [...all]
    .filter((m) => m.sport_type === 'nba' && m.status_short === 'FT' && m.home_score != null && m.away_score != null)
    .filter((m) => teamIds.has(m.home_team_id ?? -1) || teamIds.has(m.away_team_id ?? -1))
    .filter((m) => {
      const t = Date.parse(m.kickoff_at);
      return t >= win.from && t < win.to;
    })
    .sort((a, b) => a.kickoff_at.localeCompare(b.kickoff_at));
}
