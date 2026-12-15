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
  /** Döngü 35: takvime eklenen saat kaydı için (yoksa saat değişim tespiti yapılmaz) */
  fixture_id?: number | null;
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

/**
 * Döngü 35 (açık P3): Google Takvim etkinliği eklendikten sonra uygulama onu güncelleyemez (şablon bağlantısı tek
 * yönlü). En azından istemci, eklediği başlama saatini cihazda tutar (AsyncStorage `CALENDAR_ADDED_KEY`); maçın saati
 * sonradan değişirse düğme "Saat değişti — yeniden ekle" olur ve eski saat gösterilir. Saf kısım burada.
 * Döngü 36 (test turu 28 P3-c): kayıt { k: başlama, a: ekleme anı }; sınır dolunca EN ESKİ EKLENEN düşer, yeni kayıt
 * hep tutulur (uzak tarihli maç eklenince düşmez). Döngü 35 biçimi (yalnız başlama metni) okunur, ekleme anı 0 sayılır.
 */
export const CALENDAR_ADDED_KEY = 'skor.calendarAdded.v1';
export const CALENDAR_ADDED_MAX = 100;
export type CalendarAddedEntry = { k: string; a: number };
export type CalendarAddedMap = Record<string, CalendarAddedEntry>;
export type CalendarAddedState = { kind: 'none' } | { kind: 'same' } | { kind: 'changed'; previous: string };

const validIso = (t: unknown): t is string => typeof t === 'string' && Number.isFinite(Date.parse(t));

export function parseCalendarAdded(raw: string | null | undefined): CalendarAddedMap {
  if (!raw) return {};
  try {
    const v = JSON.parse(raw);
    if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
    const out: CalendarAddedMap = {};
    for (const [id, e] of Object.entries(v as Record<string, unknown>)) {
      if (!/^\d+$/.test(id)) continue;
      if (validIso(e)) out[id] = { k: e, a: 0 }; // Döngü 35 biçimi
      else if (e && typeof e === 'object' && validIso((e as CalendarAddedEntry).k)) {
        const a = Number((e as CalendarAddedEntry).a);
        out[id] = { k: (e as CalendarAddedEntry).k, a: Number.isFinite(a) && a > 0 ? a : 0 };
      }
    }
    return out;
  } catch {
    return {};
  }
}

/** Karşılaştırma ISO metni değil an üzerinden ("…+00:00" ile "…Z" aynı saat sayılır) */
export function calendarAddedState(map: CalendarAddedMap, m: CalendarMatch): CalendarAddedState {
  if (m.fixture_id == null) return { kind: 'none' };
  const prev = map[String(m.fixture_id)]?.k;
  if (!prev) return { kind: 'none' };
  return Date.parse(prev) === Date.parse(m.kickoff_at) ? { kind: 'same' } : { kind: 'changed', previous: prev };
}

/**
 * Ekleme kaydı: başlama saati 1 günden eski kayıtlar düşer; CALENDAR_ADDED_MAX aşılırsa en eski eklenenler düşer
 * (eşitlikte uzak başlama önce düşer). Yeni eklenen her durumda kalır.
 */
export function recordCalendarAdd(map: CalendarAddedMap, m: CalendarMatch, nowMs: number): CalendarAddedMap {
  const others = Object.entries(map).filter(
    ([id, e]) => id !== String(m.fixture_id) && Date.parse(e.k) > nowMs - 86_400_000,
  );
  const room = m.fixture_id != null ? CALENDAR_ADDED_MAX - 1 : CALENDAR_ADDED_MAX;
  const kept = others
    .sort((x, y) => y[1].a - x[1].a || Date.parse(x[1].k) - Date.parse(y[1].k))
    .slice(0, Math.max(0, room));
  const next: CalendarAddedMap = Object.fromEntries(kept);
  if (m.fixture_id != null) next[String(m.fixture_id)] = { k: m.kickoff_at, a: nowMs };
  return next;
}

/** Saat değişti notu iki parça (T15-2): bilgi (soluk) + eylem cümlesi (metin rengi, 13 pt) */
export function calendarChangedParts(previous: string): { info: string; action: string } {
  return { info: `Takvimdeki kayıt eski saatte: ${tsiLabel(Date.parse(previous))} (TSİ).`, action: 'Yenisini ekle, eskisini sil.' };
}

/** "Takvimdeki kayıt eski saatte: 11 Aralık 21:30 (TSİ). Yenisini ekle, eskisini sil." */
export function calendarChangedText(previous: string): string {
  const p = calendarChangedParts(previous);
  return `${p.info} ${p.action}`;
}

/**
 * Döngü 36 (test turu 28 P3-b): takvime eklenmiş maç ertelenir / saati belirsizleşir / iptal olursa düğme kalkar;
 * kayıt varsa bunun yerine not gösterilir. Kayıt yoksa ya da durum bunlardan biri değilse null.
 */
/**
 * Döngü 37 (test turu 29 P3): kapsam genişledi — ABD (yarıda kaldı), AWD / WO (hükmen) ve başlama saatinden ≥ 3 sa
 * geçtiği hâlde NS kalan maç (NBA'de ertelenen maç normalizeStatus gereği NS kalır; futbolda senkron gecikmesi de
 * olabilir → "ertelenmiş olabilir", kesin dil yok). `nowMs` verilmezse yalnız durum kodları değerlendirilir.
 */
const ORPHAN_REASON: Record<string, string> = {
  PST: 'Maç ertelendi.',
  TBD: 'Maç saati belirsiz.',
  CANC: 'Maç iptal edildi.',
  ABD: 'Maç yarıda kaldı.',
  AWD: 'Maç hükmen sonuçlandı.',
  WO: 'Maç hükmen sonuçlandı.',
};
export const CALENDAR_NS_LATE_MS = 3 * 3_600_000;

export function calendarOrphanNote(map: CalendarAddedMap, m: CalendarMatch, nowMs?: number): { info: string; action: string } | null {
  if (m.fixture_id == null || !map[String(m.fixture_id)]) return null;
  const late = nowMs != null && m.status_short === 'NS' && nowMs - Date.parse(m.kickoff_at) >= CALENDAR_NS_LATE_MS;
  if (late) return { info: 'Maç saatinde başlamadı, ertelenmiş olabilir.', action: 'Takvimdeki kaydı kontrol et.' };
  const why = ORPHAN_REASON[m.status_short] ?? null;
  return why ? { info: why, action: 'Takvimdeki kaydı sil.' } : null;
}
