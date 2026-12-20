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
  backup_source?: string;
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
    // A backup download does not confirm a successful primary source check.
    if (m.backup_source) continue;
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
 * görmez. Liste boşken sporun kickoff'u geçmiş son birkaç satırı + en son yazılan satırı (dataSource.recentPastMatches)
 * değerlendirir. İki yol:
 *
 * 1) Kısa gecikme (Döngü 27/28): 48 saatten genç satırlara satır kuralı (assessFreshness). TBD ve 48 saatten eski
 *    NS/TBD/PST sayılmaz (takılı fikstür / ertelenen NBA maçı sağlıklı senkronda kalıcı şerit açmasın).
 *
 * 2) Uzun kesinti (Döngü 29, test-raporu Döngü 21 bulgu 1): başlama saatine değil SON VERİ YAZIMINA bakılır.
 *    Sporun en son matches.updated_at'i (lastSyncMs) STALE_WRITE_MS'ten (26 sa) eskiyse VE son yazımdan SONRA
 *    başlaması gereken, hâlâ NS/canlı bir satır varsa şerit çıkar. Askıda son yazım ilerlemez; hesap açılınca
 *    schedule / takılı fikstür damgası (_shared/stuckFixtures.ts) lastSyncMs'i ileri alır, şerit kendiliğinden kalkar.
 *
 *    Eşik gerekçesi: fikstür döngüsü sağlıklıyken en seyrek günde 1 yazar (futbol ücretsiz 09:00Z, ücretli 03/15Z;
 *    NBA 20:00Z) → maç olan dönemde son yazım ≤ 24 sa; +2 sa cron/pg_net/Edge gecikme payı = 26 sa.
 *    Sezon arası / NBA All-Star arası (~6 gün maçsız) / futbol milli ara: fikstür penceresi (−1…+1 gün) boş kalınca
 *    yazım gerçekten durur ve 26 sa eşiği tek başına yanlış alarm verirdi. Bu yüzden ikinci koşul şart: arada maç yoksa
 *    "son yazımdan sonra başlaması gereken" satır da yoktur (kesintisiz senkron ertesi gün o maçı yeniden yazar ya da
 *    3 sa sonra takılı fikstür olarak damgalar → updated_at > kickoff). Yalnız kesintide satır NS/canlı kalır.
 *    Bilinen sınır: kesinti maçsız bir arada başlarsa ve sonraki fikstürler hiç çekilmediyse (satır yok) uyarı çıkmaz.
 */
export const STALE_WRITE_MS = 26 * 3600_000;

export function assessFallback(rows: FreshnessRow[], nowMs: number, paid: boolean | null, heartbeatMs?: number | null): Freshness {
  const recent = assessFreshness(rows.filter((r) => r.status_short !== 'TBD' && !isAbandonedRow(r, nowMs)), nowMs, paid);
  // 3) Döngü 30 (test-raporu Döngü 22 bulgu 1): sunucu nabzı (0029 sync_heartbeat; her başarılı API çalışmasında,
  //    pencere boş olsa da) varsa karar ona bağlıdır: 26 sa+ eski → şerit, "en son" saati nabız. Satır kanıtı gerekmez
  //    (askı maçsız arada başlasa da yakalanır: prod NBA). Sağlıklı sezon arasında nabız her gün ilerler → alarm yok.
  //    Nabız yoksa (eski sunucu / 0029 uygulanmadı / okunamadı) aşağıdaki Döngü 29 kuralı geçerli.
  if (typeof heartbeatMs === 'number' && Number.isFinite(heartbeatMs)) {
    const dead = nowMs - heartbeatMs > STALE_WRITE_MS ? 1 : 0;
    const staleCount = Math.max(recent.staleCount, dead);
    return { stale: staleCount >= 1, lastSyncMs: dead ? heartbeatMs : (recent.lastSyncMs ?? heartbeatMs), staleCount };
  }
  const lastSyncMs = assessFreshness(rows, nowMs, paid).lastSyncMs;
  const overdue = paid === true ? OVERDUE_NS_MS_PAID : OVERDUE_NS_MS_FREE;
  const missed =
    lastSyncMs !== null && nowMs - lastSyncMs > STALE_WRITE_MS
      ? rows.filter((r) => {
          const ko = parse(r.kickoff_at);
          return (r.status_short === 'NS' || isLive(r.status_short)) && ko !== null && ko > lastSyncMs && nowMs - ko > overdue;
        }).length
      : 0;
  const staleCount = Math.max(recent.staleCount, missed);
  return { stale: staleCount >= 1, lastSyncMs, staleCount };
}

/**
 * Döngü 28 (test-raporu Döngü 20 bulgu 1): başlama saati 48 saatten eski NS/TBD/PST satırı kısa gecikme yolunda
 * sayılmaz. Askı öncesi/sırası takılı kalan fikstür ve NBA'de NS kalan ertelenmiş maç, senkron sağlıklıyken boş
 * günlerde kalıcı "gecikmiş" şeridi açmasın. Uzun kesinti yukarıdaki son yazım yolundan yakalanır (Döngü 29).
 */
export const FALLBACK_MAX_AGE_MS = 48 * 3600_000;
const ABANDON_STATUSES = new Set(['NS', 'TBD', 'PST']);
function isAbandonedRow(r: FreshnessRow, nowMs: number): boolean {
  const ko = parse(r.kickoff_at);
  return ABANDON_STATUSES.has(r.status_short) && ko !== null && nowMs - ko > FALLBACK_MAX_AGE_MS;
}

const TR_MONTHS_SHORT = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];

/**
 * "19:42" (bugün) ya da "24 Kas 03:39" (başka gün; tasarım tur 12 T12-1: Türkçe kısa ay adı, cihaz/Intl'den bağımsız
 * sabit liste). Cihaz saati (days.clockTime ile aynı, maç ekranı satırıyla tutarlı; Türkiye'de TSİ).
 */
export function freshnessLabel(lastSyncMs: number, nowMs: number): string {
  const day = (t: number) => new Date(t).toLocaleDateString('en-CA');
  const time = new Date(lastSyncMs).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
  if (day(lastSyncMs) === day(nowMs)) return time;
  const [, mm, dd] = day(lastSyncMs).split('-');
  return `${Number(dd)} ${TR_MONTHS_SHORT[Number(mm) - 1]} ${time}`;
}

export function freshnessBody(f: Freshness, nowMs: number): string {
  return f.lastSyncMs === null
    ? 'Veri kaynağından yanıt alınamıyor.'
    : `Veri kaynağı en son ${freshnessLabel(f.lastSyncMs, nowMs)} güncellendi. Düzelince liste kendiliğinden yenilenir.`;
}
