// Test turu 21 (Döngü 28 doğrulama): stuckFixtures kenar durumları + 48 saat kuralının prod senaryosu.
// Çalıştırma: npm run test:functions
import { assert, assertEquals } from 'jsr:@std/assert@1';
import { pickStuck, refreshStuck } from '../_shared/stuckFixtures.ts';
import { assessFallback } from '../../../src/lib/freshness.ts';
import { decodeListCache, encodeListCache } from '../../../src/lib/listCache.ts';

const H = 3600_000;
const D = 86_400_000;
const NOW = Date.parse('2026-12-11T00:00:00Z');
const iso = (ms: number) => new Date(ms).toISOString();

Deno.test('d21 stuck: ertelenip yeni tarihe alınan maç yeni başlama saatinden 3 sa sonra yeniden aday olur (bir kez / başlama saati)', () => {
  // Damgalandı (upd > eski ko), sonra fikstür döngüsü yeni kickoff yazdı; upd yeni ko'dan önce
  const newKo = NOW - 4 * H;
  const rows = [{ fixture_id: 1, kickoff_at: iso(newKo), updated_at: iso(newKo - 2 * D) }];
  assertEquals(pickStuck(rows, NOW, 6), [1]);
  // Yeniden damgalanınca bir daha seçilmez
  assertEquals(pickStuck([{ ...rows[0], updated_at: iso(NOW) }], NOW, 6), []);
});

Deno.test('d21 stuck (d29 bulgu 2 düzeltildi): askı 30 günü aşsa da takılı satır aday kalır', () => {
  const ko = Date.parse('2026-11-24T18:00:00Z');
  const row = [{ fixture_id: 9, kickoff_at: iso(ko), updated_at: iso(ko - D) }];
  assertEquals(pickStuck(row, NOW, 6), [9]); // bugün (17 gün) aday
  assertEquals(pickStuck(row, ko + 31 * D, 6), [9]); // 25 Aralık sonrası da aday (alt sınır yok)
  assertEquals(pickStuck(row, ko + 400 * D, 6), [9]);
});

Deno.test('d21 stuck: kısmi kota → yalnız istenen id damgalanır, kalanlar sonraki çalıştırmada aday', async () => {
  const touched: number[] = [];
  const res = await refreshStuck({
    limit: 6,
    nowMs: NOW,
    load: () => Promise.resolve([1, 2, 3].map((id) => ({ fixture_id: id, kickoff_at: iso(NOW - id * D), updated_at: null }))),
    fetch: () => Promise.resolve({ rows: [], attempted: [1] }),
    write: () => Promise.resolve(),
    touch: (ids) => {
      touched.push(...ids);
      return Promise.resolve();
    },
  });
  assertEquals(touched, [1]);
  assertEquals(res.reason, 'quota');
});

Deno.test('d21 cache: boş liste yazımı önceki dolu önbelleği ezer ve okunmaz (boş gün önbellekten dolu gösterilmez)', () => {
  const raw = encodeListCache('football', [], NOW);
  assertEquals(decodeListCache(raw, 'football', NOW), null);
});

// BULGU d21 1 (P1): prod durumu — liste boş, askı 17 gün, yedek satırlar 24–25 Kasım NS. 48 sa kuralı hepsini düşürür →
// şerit çıkmaz, kullanıcı yalnız "Bugün için bu filtrede maç yok" görür. Beklenen: veri yazımı (max updated_at) çok
// eskiyse boş listede de uyarı. Düzeltilince ignore kaldırılmalı.
Deno.test({
  name: 'd21 BULGU 1: 48 sa+ askıda boş liste yine "gecikmiş" demeli',
  // Döngü 29: düzeltildi (freshness.assessFallback son veri yazımı yolu, STALE_WRITE_MS 26 sa)
  ignore: false,
  fn: () => {
    const upd = iso(Date.parse('2026-11-24T09:00:20Z'));
    const rows = [0, 1, 2, 3, 4].map((i) => ({ status_short: 'NS', kickoff_at: iso(Date.parse('2026-11-25T19:00:00Z') - i * H), updated_at: upd }));
    assert(assessFallback(rows, NOW, false).stale);
  },
});

// Test turu 22 BULGU d22 1 (P2): prod NBA — son yazım 2026-11-24 06:00Z, sonrasında hiç satır yok (fikstür −1…+1 gün
// yazılmadan askı başladı). Son yazım yolu "son yazımdan sonra başlaması gereken satır" bulamaz → NBA sekmesinde şerit yok.
// Kalıcı çözüm sunucu nabzı (senkron boş pencerede de başarılı çalışınca damga). Düzeltilince ignore kaldırılmalı.
Deno.test({
  name: 'd22 BULGU 1: NBA 17 gün askı, sonraki satır yok — şerit yine çıkmalı',
  // Döngü 30: düzeltildi — sunucu nabzı (0029 sync_heartbeat; tohum = son matches.updated_at) 26 sa+ eski → şerit
  ignore: false,
  fn: () => {
    const rows = [0, 1, 2, 3, 4].map((i) => ({
      status_short: 'FT',
      kickoff_at: iso(Date.parse('2026-11-24T03:00:00Z') - i * H),
      updated_at: iso(Date.parse('2026-11-24T06:00:29Z') - i * H),
    }));
    const heartbeat = Date.parse('2026-11-24T06:00:29Z');
    const f = assessFallback(rows, NOW, false, heartbeat);
    assert(f.stale);
    assertEquals(f.lastSyncMs, heartbeat);
    // nabız yoksa (eski sunucu) Döngü 29 kuralı: satır kanıtı yok → şerit yok (bilinen sınır, değişmedi)
    assert(!assessFallback(rows, NOW, false).stale);
  },
});
