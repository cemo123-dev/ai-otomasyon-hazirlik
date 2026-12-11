// N2 "Sessiz saatler" (Döngü 31, 0030): istemci yardımcıları. Süzgeç sunucuda (supabase/functions/_shared/quietHours.ts).
// Dakika 0–1439, Türkiye saati; aralık gece yarısını geçebilir; başlangıç = bitiş kabul edilmez (boş aralık).

export const QUIET_STEP_MIN = 30;
const DAY = 24 * 60;

/** 1380 → "23:00" */
export function formatMinute(min: number): string {
  const m = ((Math.round(min) % DAY) + DAY) % DAY;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

/** Bir adım ileri/geri (döngüsel, 30 dk ızgarasına oturur); diğer uçla çakışırsa bir adım daha atlanır */
export function stepMinute(min: number, dir: 1 | -1, other: number): number {
  const snap = (v: number) => ((v % DAY) + DAY) % DAY;
  const base = dir === 1 ? Math.floor(min / QUIET_STEP_MIN) * QUIET_STEP_MIN : Math.ceil(min / QUIET_STEP_MIN) * QUIET_STEP_MIN;
  let next = snap(base + dir * QUIET_STEP_MIN);
  if (next === snap(other)) next = snap(next + dir * QUIET_STEP_MIN);
  return next;
}

/** Aralığın süresi (dakika), gece yarısını geçebilir */
export function quietDuration(start: number, end: number): number {
  return (((end - start) % DAY) + DAY) % DAY;
}

/** "23:00–08:00 (9 sa)" */
export function quietSummary(start: number, end: number): string {
  const d = quietDuration(start, end);
  const h = Math.floor(d / 60);
  const m = d % 60;
  return `${formatMinute(start)}–${formatMinute(end)} (${h ? `${h} sa` : ''}${h && m ? ' ' : ''}${m ? `${m} dk` : ''})`;
}
