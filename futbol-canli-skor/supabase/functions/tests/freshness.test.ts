// src/lib/freshness.ts (N1 veri tazelik bandı, Döngü 27) — saf modül, Deno'dan doğrudan içe aktarılır.
// Çalıştırma: npm run test:functions
import { assert, assertEquals } from 'jsr:@std/assert@1';
import {
  assessFallback,
  assessFreshness,
  FALLBACK_MAX_AGE_MS,
  freshnessBody,
  freshnessLabel,
  isMatchStale,
  OVERDUE_NS_MS_FREE,
  OVERDUE_NS_MS_PAID,
  shouldShow,
  STALE_LIVE_MS_FREE,
  STALE_LIVE_MS_PAID,
  type FreshnessRow,
} from '../../../src/lib/freshness.ts';

const NOW = Date.parse('2026-12-10T18:00:00Z');
const MIN = 60_000;
const iso = (t: number) => new Date(t).toISOString();
const row = (status_short: string, kickoffAgoMin: number, updatedAgoMin: number | null): FreshnessRow => ({
  status_short,
  kickoff_at: iso(NOW - kickoffAgoMin * MIN),
  updated_at: updatedAgoMin === null ? null : iso(NOW - updatedAgoMin * MIN),
});

Deno.test('freshness: eşikler plan temposuna uygun (ücretsiz NS eşiği 30 dk cron + pay)', () => {
  assertEquals(STALE_LIVE_MS_PAID, 10 * MIN);
  assertEquals(STALE_LIVE_MS_FREE, 45 * MIN);
  assertEquals(OVERDUE_NS_MS_PAID, 20 * MIN);
  assert(OVERDUE_NS_MS_FREE > 30 * MIN, 'ücretsizde canlı döngü 30 dk: NS eşiği daha kısa olursa her maçta yanlış alarm');
});

Deno.test('freshness 1: taze canlı maç (2 dk önce, ücretli) → stale=false', () => {
  const f = assessFreshness([row('1H', 30, 2)], NOW, true);
  assertEquals(f.stale, false);
  assertEquals(f.staleCount, 0);
});

Deno.test('freshness 2: canlı 11 dk ücretli true; ücretsiz/null false; 46 dk ücretsizde true', () => {
  assertEquals(isMatchStale(row('2H', 70, 11), NOW, true), true);
  assertEquals(isMatchStale(row('2H', 70, 11), NOW, false), false);
  assertEquals(isMatchStale(row('2H', 70, 11), NOW, null), false);
  assertEquals(isMatchStale(row('2H', 70, 46), NOW, false), true);
  assertEquals(isMatchStale(row('LIVE', 70, 46), NOW, null), true); // NBA
});

Deno.test('freshness 3: NS kickoff geçti — eşik, kickoff sonrası kontrol, gelecek', () => {
  // ücretli: 25 dk önce kickoff, kickoff'tan beri kontrol yok → true
  assertEquals(isMatchStale(row('NS', 25, 40), NOW, true), true);
  // kickoff'tan sonra kontrol edildi (hâlâ NS: gecikmeli başlama) → false
  assertEquals(isMatchStale(row('NS', 25, 5), NOW, true), false);
  // 10 dk önce → false; gelecekte → false
  assertEquals(isMatchStale(row('NS', 10, 60), NOW, true), false);
  assertEquals(isMatchStale(row('NS', -30, 60), NOW, true), false);
  // ücretsiz: 25 dk önce kickoff henüz alarm değil (bir sonraki :00/:30 tiki bekleniyor); 50 dk → true
  assertEquals(isMatchStale(row('NS', 25, 40), NOW, false), false);
  assertEquals(isMatchStale(row('NS', 50, 60), NOW, false), true);
  assertEquals(isMatchStale(row('TBD', 50, 60), NOW, null), true);
});

Deno.test('freshness 4: PST/CANC/FT/AET hiç sayılmaz', () => {
  for (const s of ['PST', 'CANC', 'FT', 'AET', 'PEN', 'ABD']) {
    assertEquals(isMatchStale(row(s, 600, 900), NOW, true), false, s);
  }
});

Deno.test('freshness 5: boş liste → stale=false, lastSyncMs=null', () => {
  assertEquals(assessFreshness([], NOW, true), { stale: false, lastSyncMs: null, staleCount: 0 });
});

Deno.test('freshness 6: updated_at null/geçersiz + canlı → stale (çökmez)', () => {
  assertEquals(isMatchStale(row('1H', 20, null), NOW, true), true);
  assertEquals(isMatchStale({ status_short: '1H', kickoff_at: iso(NOW), updated_at: 'bozuk' }, NOW, false), true);
  assertEquals(isMatchStale({ status_short: 'NS', kickoff_at: 'bozuk', updated_at: null }, NOW, false), false);
  assertEquals(assessFreshness([{ status_short: '1H', kickoff_at: iso(NOW), updated_at: 'bozuk' }], NOW, null).lastSyncMs, null);
});

Deno.test('freshness 7: lastSyncMs en büyük updated_at; staleCount doğru', () => {
  const f = assessFreshness([row('1H', 30, 50), row('2H', 80, 60), row('FT', 200, 3), row('NS', -60, 600)], NOW, false);
  assertEquals(f.lastSyncMs, NOW - 3 * MIN);
  assertEquals(f.staleCount, 2);
  assertEquals(f.stale, true);
});

Deno.test('freshness 8: kickoff_at +00:00 ve +03:00 aynı sonuç', () => {
  const ko = NOW - 50 * MIN;
  const utc = new Date(ko).toISOString().replace('.000Z', '+00:00');
  const tr = new Date(ko + 3 * 3600_000).toISOString().replace('.000Z', '+03:00');
  const upd = iso(NOW - 60 * MIN);
  assertEquals(
    isMatchStale({ status_short: 'NS', kickoff_at: utc, updated_at: upd }, NOW, false),
    isMatchStale({ status_short: 'NS', kickoff_at: tr, updated_at: upd }, NOW, false),
  );
  assertEquals(isMatchStale({ status_short: 'NS', kickoff_at: tr, updated_at: upd }, NOW, false), true);
});

Deno.test('freshness 9: shouldShow — kapatma lastSyncMs ilerleyene kadar geçerli', () => {
  const f = { stale: true, lastSyncMs: 1000, staleCount: 1 };
  assertEquals(shouldShow(f, undefined), true);
  assertEquals(shouldShow(f, 1000), false);
  assertEquals(shouldShow({ ...f, lastSyncMs: 2000 }, 1000), true); // yeni gecikme
  assertEquals(shouldShow({ ...f, stale: false }, undefined), false);
  assertEquals(shouldShow({ ...f, lastSyncMs: null }, null), false);
  assertEquals(shouldShow(f, null), true); // hiç senkron yokken kapatıldı, sonra veri geldi ama yine bayat
});

Deno.test('freshness d27: boş liste yedeği — askıda NS kalan son maç alarm, sezon arası FT alarm değil, TBD sayılmaz', () => {
  const day = 1440;
  const suspended = assessFallback([row('NS', 30 * 60, 31 * 60), row('FT', 32 * 60, 30 * 60)], NOW, null);
  assertEquals(suspended.stale, true);
  assertEquals(suspended.lastSyncMs, NOW - 30 * 60 * MIN);
  assertEquals(assessFallback([row('FT', 40 * day, 40 * day - 120), row('FT', 41 * day, 41 * day)], NOW, null).stale, false);
  assertEquals(assessFallback([row('TBD', 30 * day, 31 * day)], NOW, null).stale, false);
});

Deno.test('freshness: etiket ve metin (neden söylenmez, garanti/anlık yok)', () => {
  const same = freshnessLabel(NOW - 30 * MIN, NOW);
  assert(/^\d{2}[:.]\d{2}$/.test(same), same);
  const other = freshnessLabel(NOW - 3 * 86_400_000, NOW);
  assert(/^\d{1,2} (Oca|Şub|Mar|Nis|May|Haz|Tem|Ağu|Eyl|Eki|Kas|Ara) \d{2}[:.]\d{2}$/.test(other), other); // T12-1
  const body = freshnessBody({ stale: true, lastSyncMs: NOW - 30 * MIN, staleCount: 1 }, NOW);
  assert(body.startsWith('Veri kaynağı en son '), body);
  assert(body.endsWith(' güncellendi. Düzelince liste kendiliğinden yenilenir.'), body);
  assertEquals(freshnessBody({ stale: true, lastSyncMs: null, staleCount: 1 }, NOW), 'Veri kaynağından yanıt alınamıyor.');
  assert(!/askı|kota|garanti|anlık|API/i.test(body));
});

Deno.test('freshness: kaynak varsayımı — senkron her yazımda updated_at verir (yanlış alarm riski, §0.11.9)', async () => {
  const api = await Deno.readTextFile(new URL('../_shared/apiFootball.ts', import.meta.url));
  const core = api.slice(api.indexOf('export function mapCore'), api.indexOf('export function mapDetails'));
  assert(/updated_at: new Date\(\)\.toISOString\(\)/.test(core), 'mapCore updated_at yazmalı (canlı döngü her tikte)');
  const nba = await Deno.readTextFile(new URL('../sync-nba/index.ts', import.meta.url));
  assert(nba.includes('updated_at: now })'), 'sync-nba upsert updated_at yazmalı');
  const fresh = await Deno.readTextFile(new URL('../../../src/lib/freshness.ts', import.meta.url));
  assert(!/from 'react-native'/.test(fresh), 'saf modül');
});

Deno.test('freshness d28: yedekte 48 saatten eski NS/TBD/PST sayılmaz (takılı fikstür, ertelenen NBA maçı)', () => {
  assertEquals(FALLBACK_MAX_AGE_MS, 48 * 3600_000);
  const day = 1440;
  // senkron sağlıklı (son yazım 1 sa önce), eski takılı NS satırlar → kalıcı şerit YOK
  const stuck = assessFallback([row('NS', 16 * day, 16 * day + 60), row('NS', 16 * day + 30, 16 * day + 90), row('FT', 2 * day, 60)], NOW, null);
  assertEquals(stuck.stale, false);
  assertEquals(stuck.staleCount, 0);
  // 47 saat: kısa gecikme yolunda sayılır; 49 saat (son yazım 1 sa önce): sayılmaz
  assertEquals(assessFallback([row('NS', 47 * 60, 48 * 60)], NOW, null).stale, true);
  assertEquals(assessFallback([row('NS', 49 * 60, 50 * 60), row('FT', 3 * day, 60)], NOW, null).stale, false);
  // eski PST hiçbir zaman sayılmaz; canlıda takılı eski satır yine sayılır (cleanup kapatır, gerçek gecikme)
  assertEquals(assessFallback([row('PST', 5 * day, 6 * day)], NOW, null).stale, false);
  assertEquals(assessFallback([row('2H', 3 * day, 3 * day)], NOW, null).stale, true);
  // liste kuralı (assessFreshness) değişmedi: 49 saatlik NS listede sayılır
  assertEquals(assessFreshness([row('NS', 49 * 60, 50 * 60)], NOW, null).stale, true);
});

Deno.test('freshness d29: boş liste — son veri yazımı 26 sa+ eski VE sonrasında başlaması gereken NS/canlı satır varsa şerit', async () => {
  const { STALE_WRITE_MS } = await import('../../../src/lib/freshness.ts');
  assertEquals(STALE_WRITE_MS, 26 * 3600_000);
  const day = 1440;
  // prod askısı: son yazım 24 Kas 09:00, 25 Kas maçları NS, bugün 17 gün sonra → şerit; lastSyncMs = son yazım
  const susp = assessFallback([row('NS', 16 * day, 17 * day), row('NS', 16 * day + 60, 17 * day), row('FT', 17 * day + 120, 17 * day)], NOW, false);
  assertEquals(susp.stale, true);
  assertEquals(susp.lastSyncMs, NOW - 17 * day * MIN);
  // 25 sa önce yazım + sonrasında başlaması gereken NS (kısa gecikme yolu 45 dk'yı geçti) → yine şerit (kısa yol)
  assertEquals(assessFallback([row('NS', 20 * 60, 25 * 60)], NOW, false).stale, true);
  // NBA All-Star arası: son yazım 4 gün önce, son maçlar FT, sonrasında başlaması gereken satır yok → şerit YOK
  assertEquals(assessFallback([row('FT', 4 * day + 300, 4 * day), row('FT', 4 * day + 200, 4 * day)], NOW, null).stale, false);
  // futbol milli ara / sezon arası: son yazım 40 gün önce, hepsi FT/PST → şerit YOK
  assertEquals(assessFallback([row('FT', 41 * day, 40 * day), row('PST', 40 * day + 600, 40 * day)], NOW, null).stale, false);
  // eşik: son yazım 25 sa önce, sonrasında başlaması gereken satır 49 sa önce değil → 26 sa altında uzun yol kapalı
  assertEquals(assessFallback([row('NS', 24 * 60, 25 * 60 + 30)].map((r) => ({ ...r, status_short: 'TBD' })), NOW, false).stale, false);
  // canlıda takılı (son yazımdan sonra başlamış görünüyor) da sayılır
  assertEquals(assessFallback([row('2H', 3 * day, 4 * day)], NOW, null).stale, true);
});

Deno.test('freshness d30: nabız varsa boş liste kararı ona bağlı (26 sa), yoksa Döngü 29 kuralı', () => {
  const day = 1440;
  const allFt = [row('FT', 17 * day + 120, 17 * day)];
  // nabız 17 gün önce (askı), satır kanıtı yok (NBA) → şerit, "en son" nabız
  const hb = NOW - 17 * day * MIN;
  assertEquals(assessFallback(allFt, NOW, null, hb), { stale: true, lastSyncMs: hb, staleCount: 1 });
  // sağlıklı sezon arası: nabız 2 sa önce, son maç 40 gün önce → şerit yok
  assertEquals(assessFallback([row('FT', 40 * day, 40 * day)], NOW, null, NOW - 120 * MIN).stale, false);
  // nabız taze ama son yazımdan sonra NS satırı (eski kural alarm verirdi) → nabız kazanır, şerit yok
  assertEquals(assessFallback([row('NS', 16 * day, 17 * day)], NOW, false, NOW - 60 * MIN).stale, false);
  // eşik: 25 sa → yok, 27 sa → var
  assertEquals(assessFallback(allFt, NOW, null, NOW - 25 * 60 * MIN).stale, false);
  assertEquals(assessFallback(allFt, NOW, null, NOW - 27 * 60 * MIN).stale, true);
  // nabız taze + kısa gecikme yolu (48 sa içinde takılı canlı) yine sayılır
  assertEquals(assessFallback([row('2H', 3 * 60, 2 * 60)], NOW, false, NOW - 10 * MIN).stale, true);
  // nabız null / undefined → Döngü 29 (satır kanıtı yok → şerit yok)
  assertEquals(assessFallback(allFt, NOW, null, null).stale, false);
  assertEquals(assessFallback(allFt, NOW, null).stale, false);
});
