// N5 "Skor gizle" modu (Döngü 38; inovasyon Sürüm 7). Saf kısım (Deno testi: tests/spoiler_d38.test.ts).
// Ayar cihazda (AsyncStorage SPOILER_KEY); "Skoru göster" ile açılan maçlar yalnız bu oturumda açık kalır
// (uygulama yeniden açılınca yine gizli — bir sonraki maçı izlerken sızıntı olmasın).
// Kapsam: uygulama içi tüm skor gösterimleri. Kilit ekranındaki push metinleri sunucuda üretilir → kapsam dışı
// (Ayarlar'da açıkça yazar); uygulama ön plandayken gelen bildirim bu modda banner olarak gösterilmez.

import { FINISHED_STATUSES, isFinished, isLive, LIVE_STATUSES } from './status.ts';

export const SPOILER_KEY = 'skor.spoiler.v1';

export type SpoilerMatch = { fixture_id: number; status_short: string; home_score: number | null; away_score: number | null };

const SCORE_STATUSES = new Set<string>([...LIVE_STATUSES, ...FINISHED_STATUSES, 'ABD', 'AWD', 'WO']);

/** Skor (ya da sonuç) bilgisi taşıyan maç: başlamış/bitmiş durum ya da dolu skor alanı */
export function hasScoreInfo(m: SpoilerMatch): boolean {
  return SCORE_STATUSES.has(m.status_short) || m.home_score != null || m.away_score != null;
}

export function isSpoilerHidden(enabled: boolean, revealed: ReadonlySet<number>, m: SpoilerMatch): boolean {
  return enabled && !revealed.has(m.fixture_id) && hasScoreInfo(m);
}

/**
 * Döngü 39 (test turu 31 P3): ayar henüz okunmadıysa 'pending' — skor da "Skoru göster" de çizilmez (nötr yer
 * tutucu); mod kapalıyken ilk karede düğme titremesin. Skor bilgisi olmayan maç her zaman 'show'.
 */
export type SpoilerState = 'show' | 'hidden' | 'pending';
export function spoilerState(loaded: boolean, enabled: boolean, revealed: ReadonlySet<number>, m: SpoilerMatch): SpoilerState {
  if (!hasScoreInfo(m) || revealed.has(m.fixture_id)) return 'show';
  if (!loaded) return 'pending';
  return enabled ? 'hidden' : 'show';
}

/**
 * Döngü 39 (test turu 31 P2, dolaylı sızıntı): skor gizliyken canlı rozeti. Futbolda dakika yerine "Canlı" (90+,
 * uzatma / penaltı dakikası beraberliği ele verir). Döngü 40 (test turu 32 P2): NBA'de de her canlı maç "Canlı" —
 * normal sürede "Q4 00:30", uzatmada "Canlı" olunca fark uzatmayı ele veriyordu. Devre arası / askı / ara sonucu
 * ele vermez → kalır.
 */
export function spoilerLiveLabel(status: string, sport: 'football' | 'nba', detail?: string | null): string {
  if (status === 'HT') return sport === 'nba' ? (detail ?? 'Devre Arası') : 'İY';
  if (status === 'SUSP') return 'Askı';
  if (status === 'INT') return 'Ara';
  return 'Canlı';
}

/** Gizliyken ekran okuyucu durum metni (statusSpeech'in sızıntısız karşılığı) */
export function spoilerStatusSpeech(status: string): string {
  if (status === 'HT') return 'devre arası';
  if (status === 'SUSP') return 'maç askıya alındı';
  if (status === 'INT') return 'maç durduruldu';
  if (isLive(status)) return 'canlı';
  if (isFinished(status)) return 'maç sonu';
  return '';
}


export function parseSpoilerSetting(raw: string | null | undefined): boolean {
  return raw === '1';
}

/** Ekran okuyucu / görünür yer tutucu */
export const SPOILER_PLACEHOLDER = '•';
export const SPOILER_REVEAL_LABEL = 'Skoru göster';
