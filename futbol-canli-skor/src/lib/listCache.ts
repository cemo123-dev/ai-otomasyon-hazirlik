/**
 * N3 Son listeyi önbellekten göster (Döngü 28; inovasyon Sürüm 6 §0.10 madde 3) — saf modül, RN içe aktarması yok
 * (supabase/functions/tests/listCache_d28.test.ts). Depolama: mevcut AsyncStorage (yeni native paket yok, OTA uyumlu);
 * okuma/yazma useMatches'te.
 *
 * Kural: her başarılı liste yüklemesi sporun anahtarına yazılır. Açılışta (ya da spor değişince) ağ yanıtı gelene kadar
 * önbellekteki liste "önbellek · HH:MM" etiketiyle gösterilir; ilk başarılı yükleme etiketi kaldırır. 48 saatten eski,
 * başka sürüm/spor ya da bozuk kayıt yok sayılır. Önbellek gösterilirken tazelik şeridi (N1) çıkmaz: etiket zaten
 * "eski veri" der (tek uyarı kuralı); ağ yüklemesi başarısızsa "Liste yenilenemedi" şeridi önbellekli listenin üstünde.
 */
import { freshnessLabel } from './freshness.ts';

export const LIST_CACHE_VERSION = 2;
export const LIST_CACHE_MAX_AGE_MS = 48 * 3600_000;
/** Dün–+7 gün futbol listesi ~100–300 satır; üst sınır AsyncStorage'ı (Android ~6 MB) korur */
export const LIST_CACHE_MAX_ROWS = 400;

export type CacheableRow = { fixture_id: number; kickoff_at: string; status_short: string };
export type ListCache<T extends CacheableRow> = { v: number; sport: string; savedAt: number; rows: T[] };

// Eski ortak anahtarda örnek veri olabilir. İki mod da yeni, ayrı anahtar kullanır.
export const listCacheKey = (sport: string, mode: 'live' | 'preview' = 'live') =>
  `skor:listCache:v${LIST_CACHE_VERSION}:${mode}:${sport}`;

export function encodeListCache<T extends CacheableRow>(sport: string, rows: T[], nowMs: number): string {
  const cache: ListCache<T> = { v: LIST_CACHE_VERSION, sport, savedAt: nowMs, rows: rows.slice(0, LIST_CACHE_MAX_ROWS) };
  return JSON.stringify(cache);
}

export function decodeListCache<T extends CacheableRow>(raw: string | null | undefined, sport: string, nowMs: number): ListCache<T> | null {
  if (!raw) return null;
  let c: unknown;
  try {
    c = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!c || typeof c !== 'object') return null;
  const o = c as Partial<ListCache<T>>;
  if (o.v !== LIST_CACHE_VERSION || o.sport !== sport || typeof o.savedAt !== 'number' || !Array.isArray(o.rows)) return null;
  if (nowMs - o.savedAt > LIST_CACHE_MAX_AGE_MS || o.savedAt - nowMs > 5 * 60_000) return null; // eski ya da ileri tarihli
  const rows = o.rows.filter(
    (r): r is T =>
      !!r && typeof r === 'object' && typeof r.fixture_id === 'number' && typeof r.kickoff_at === 'string' && typeof r.status_short === 'string',
  );
  if (!rows.length) return null; // boş liste önbellekten gösterilmez (iskelet / boş durum ağdan gelsin)
  return { v: o.v, sport, savedAt: o.savedAt, rows };
}

/** "önbellek · 19:42" (bugün) / "önbellek · 08.12 19:42" (başka gün); cihaz saati, N1 şeridiyle aynı biçim */
export const cacheLabel = (savedAt: number, nowMs: number) => `önbellek · ${freshnessLabel(savedAt, nowMs)}`;
