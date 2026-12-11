// F8 "Takvime ekle" (Döngü 32; docs/inovasyon-onerileri.md §0.10 sıra 2, F8). Saf modül: Deno testinden doğrudan
// içe aktarılır (supabase/functions/tests/calendar_d32.test.ts). Native modül YOK: Google Takvim şablon bağlantısı
// Linking.openURL ile açılır (expo-calendar eklenmedi; OTA uyumu).
import { isPlayStoreUrl } from './store.ts';

export type CalendarMatch = {
  sport_type?: string | null;
  status_short: string;
  kickoff_at: string;
  home_team: string;
  away_team: string;
  league_name?: string | null;
};

/** Takvim kaydı süresi: futbol 2 sa (90 dk + devre arası + uzatma payı), NBA 2,5 sa */
export const CALENDAR_DURATION_MS = { football: 2 * 3_600_000, nba: 2.5 * 3_600_000 } as const;

export const CALENDAR_BASE = 'https://calendar.google.com/calendar/render';

// Türkiye 2016'dan beri sabit UTC+3 (src/lib/days.ts, growth.ts ile aynı kabul)
const TSI_MS = 3 * 3_600_000;
const TR_MONTHS = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];

/**
 * Yalnız saati belli, başlamamış (NS) ve başlama anı gelecekte olan maç. TBD (saat belli değil), PST (ertelendi),
 * canlı / biten / iptal ve saati geçmiş NS maçta düğme çizilmez.
 */
export function canAddToCalendar(m: CalendarMatch, nowMs: number): boolean {
  if (m.status_short !== 'NS') return false;
  const ko = Date.parse(m.kickoff_at);
  return Number.isFinite(ko) && ko > nowMs;
}

/** 2026-12-11T18:30:00.000Z → "20261211T183000Z" (Google Takvim UTC biçimi; milisaniye atılır) */
export function calendarUtc(ms: number): string {
  return new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z').replace(/[-:]/g, '');
}

/** "11 Aralık 21:30" (TSİ) */
function tsiLabel(ms: number): string {
  const d = new Date(ms + TSI_MS);
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  return `${d.getUTCDate()} ${TR_MONTHS[d.getUTCMonth()]} ${hh}:${mm}`;
}

export function calendarTitle(m: CalendarMatch): string {
  return `${m.sport_type === 'nba' ? '🏀' : '⚽'} ${m.home_team.trim()} – ${m.away_team.trim()}`;
}

export function calendarDetails(m: CalendarMatch, playUrl: string | null): string {
  const lines = [
    `${m.home_team.trim()} – ${m.away_team.trim()}`,
    m.league_name?.trim() ? m.league_name.trim() : null,
    `Başlama: ${tsiLabel(Date.parse(m.kickoff_at))} (TSİ)`,
    '',
    'Canlı skor ve maç bildirimleri: Skor+',
    playUrl && isPlayStoreUrl(playUrl) ? playUrl.trim() : null,
  ];
  return lines.filter((l) => l !== null).join('\n');
}

/**
 * Google Takvim şablon adresi; maç uygun değilse null. text / details encodeURIComponent ile kodlanır
 * (boşluk %20, & # + ? / ve Türkçe karakterler güvenli); dates ham "başlangıçZ/bitişZ" (Google biçimi).
 * playUrl yalnız Play mağaza adresiyse eklenir (önizleme `.invalid` adresi takvime yazılmaz).
 */
export function buildCalendarUrl(m: CalendarMatch, opts: { nowMs: number; playUrl?: string | null }): string | null {
  if (!canAddToCalendar(m, opts.nowMs)) return null;
  const start = Date.parse(m.kickoff_at);
  const end = start + (m.sport_type === 'nba' ? CALENDAR_DURATION_MS.nba : CALENDAR_DURATION_MS.football);
  const q = [
    'action=TEMPLATE',
    `text=${encodeURIComponent(calendarTitle(m))}`,
    `dates=${calendarUtc(start)}/${calendarUtc(end)}`,
    `details=${encodeURIComponent(calendarDetails(m, opts.playUrl ?? null))}`,
  ];
  return `${CALENDAR_BASE}?${q.join('&')}`;
}
