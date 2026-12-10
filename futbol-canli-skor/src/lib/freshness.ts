/**
 * N1 Veri tazelik bandı (docs/inovasyon-onerileri.md §0.11) — saf modül, React Native içe aktarması yok
 * (supabase/functions/tests/freshness.test.ts Deno'dan doğrudan içe aktarır).
 *
 * Kaynak: matches.updated_at = "veri kaynağının bu maç için son kontrol edildiği an". Doğrulandı (Döngü 27):
 * sync-matches her yazımda updated_at'i açıkça verir (apiFootball.mapCore → canlı döngü her tikte canlı maçları,
 * fikstür döngüsü günlük −1…+1 günü yazar); sync-nba upsert'ü de `updated_at: now` ekler. 0013 tetikleyicisi
 * açık verilen damgayı korur. Yani sağlıklı canlı maç her tikte tazelenir; şerit yalnız senkron durunca çıkar.
 *
 * Eşikler plan temposundan: ücretli futbol dakikalık (09–23 UTC), ücretsiz futbol ve NBA :00/:30 (30 dk) + pay.
 * Kickoff'u geçmiş NS maçı canlı döngünün bir sonraki tikinde canlı listeye girer; ücretsizde bu 30 dk'yı bulabilir,
 * bu yüzden NS gecikme eşiği de plana bağlıdır (spesifikasyondaki tek 20 dk ücretsizde her maçta yanlış alarm verirdi).
 */
import { isFinished, isLive, isOff } from './status.ts';

export const STALE_LIVE_MS_PAID = 10 * 60_000; // canlı maç, dakikalık senkron varken
export const STALE_LIVE_MS_FREE = 45 * 60_000; // 30 dk cron + pay
export const OVERDUE_NS_MS_PAID = 20 * 60_000; // kickoff geçti, hâlâ NS/TBD, kickoff'tan sonra hiç kontrol edilmedi
export const OVERDUE_NS_MS_FREE = 45 * 60_000;

/** Değerlendirmede kullanılan alanlar (Match'in alt kümesi; boş liste yedeği de bu kadarını okur) */
export type FreshnessRow = {
  status_short: string;
  kickoff_at: string;
  updated_at?: string | null;
};
export type Freshness = { stale: boolean; lastSyncMs: number | null; staleCount: number };

const parse = (iso: string | null | undefined): number | null => {
  if (!iso) return null;
  const t = Date.parse(iso);
  return Number.isNaN(t) ? null : t;
};

/** `paid === null` (plan bilinmiyor) → ücretsiz eşikler (daha az alarm) */
export function isMatchStale(m: FreshnessRow, nowMs: number, paid: boolean | null): boolean {
  const s = m.status_short;
  if (isOff(s) || isFinished(s)) return false;
  const upd = parse(m.updated_at);
  if (isLive(s)) {
    if (upd === null) return true; // bilinmeyen = gecikmiş (güvenli taraf)
    return nowMs - upd > (paid === true ? STALE_LIVE_MS_PAID : STALE_LIVE_MS_FREE);
  }
  if (s === 'NS' || s === 'TBD') {
    const ko = parse(m.kickoff_at);
    if (ko === null) return false;
    if (nowMs - ko <= (paid === true ? OVERDUE_NS_MS_PAID : OVERDUE_NS_MS_FREE)) return false;
    return upd === null || upd < ko;
  }
  return false;
}

export function assessFreshness(rows: Iterable<FreshnessRow>, nowMs: number, paid: boolean | null): Freshness {
  let lastSyncMs: number | null = null;
  let staleCount = 0;
  for (const m of rows) {
    const upd = parse(m.updated_at);
    if (upd !== null && (lastSyncMs === null || upd > lastSyncMs)) lastSyncMs = upd;
    if (isMatchStale(m, nowMs, paid)) staleCount++;
  }
  return { stale: staleCount >= 1, lastSyncMs, staleCount };
}

/**
 * Kapatma: oturum içi `dismissedAtSync` (kapatıldığı andaki lastSyncMs; kapatılmadıysa `undefined`).
 * lastSyncMs ilerlemedikçe gizli; ilerleyip yine bayatsa (yeni gecikme) tekrar görünür.
 */
export function shouldShow(f: Freshness, dismissedAtSync: number | null | undefined): boolean {
  if (!f.stale) return false;
  if (dismissedAtSync === undefined) return true;
  if (f.lastSyncMs === null) return false; // kapatıldı, hâlâ hiç senkron yok
  return dismissedAtSync === null || f.lastSyncMs > dismissedAtSync;
}

/**
 * Boş liste yedeği (Döngü 27): askıda fikstür de gelmez, Dün–Yarın penceresi boş kalır ve satır kuralı hiçbir şey
 * görmez. Liste boşken sporun kickoff'u geçmiş son birkaç satırı (dataSource.recentPastMatches) aynı kuralla
 * değerlendirilir. TBD sayılmaz (saati bilinmeyen eski satır kalıcı alarm vermesin). Sezon arası son maçlar FT
 * olduğundan alarm yok.
 */
export function assessFallback(rows: FreshnessRow[], nowMs: number, paid: boolean | null): Freshness {
  return assessFreshness(rows.filter((r) => r.status_short !== 'TBD'), nowMs, paid);
}

/** "19:42" (bugün) ya da "08.12 19:42" (başka gün); cihaz saati (days.clockTime ile aynı, maç ekranı satırıyla tutarlı) */
export function freshnessLabel(lastSyncMs: number, nowMs: number): string {
  const day = (t: number) => new Date(t).toLocaleDateString('en-CA');
  const time = new Date(lastSyncMs).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
  if (day(lastSyncMs) === day(nowMs)) return time;
  const [, mm, dd] = day(lastSyncMs).split('-');
  return `${dd}.${mm} ${time}`;
}

export function freshnessBody(f: Freshness, nowMs: number): string {
  return f.lastSyncMs === null
    ? 'Veri kaynağından yanıt alınamıyor.'
    : `Veri kaynağı en son ${freshnessLabel(f.lastSyncMs, nowMs)} güncellendi. Düzelince liste kendiliğinden yenilenir.`;
}
