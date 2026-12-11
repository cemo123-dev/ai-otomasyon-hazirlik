// N2 "Sessiz saatler" (Döngü 31, 0030): saf yardımcılar. Aralık Türkiye saatiyle (Europe/Istanbul) dakika 0–1439.
// Gece yarısını geçen aralık (23:00–08:00) desteklenir; başlangıç = bitiş → kapalı (boş aralık).

export const QUIET_TZ = 'Europe/Istanbul';

export type QuietRow = { quiet_enabled?: unknown; quiet_start?: unknown; quiet_end?: unknown };

const fmt = new Intl.DateTimeFormat('en-GB', { timeZone: QUIET_TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

/** nowMs anının Türkiye saatindeki günün dakikası (0–1439) */
export function istanbulMinute(nowMs: number): number {
  const parts = fmt.formatToParts(new Date(nowMs));
  const h = Number(parts.find((p) => p.type === 'hour')?.value);
  const m = Number(parts.find((p) => p.type === 'minute')?.value);
  return (h % 24) * 60 + m;
}

const validMin = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 1439;

/** Dakika [start, end) aralığında mı (gece yarısını geçebilir) */
export function inQuietWindow(minute: number, start: number, end: number): boolean {
  if (start === end) return false;
  return start < end ? minute >= start && minute < end : minute >= start || minute < end;
}

/** Satır sessiz saatte mi. Bozuk / eksik değer → sessiz DEĞİL (bildirim gider; tür süzgeci yine geçerli). */
export function isQuietNow(row: QuietRow, nowMs: number): boolean {
  if (row.quiet_enabled !== true || !validMin(row.quiet_start) || !validMin(row.quiet_end)) return false;
  return inQuietWindow(istanbulMinute(nowMs), row.quiet_start, row.quiet_end);
}
