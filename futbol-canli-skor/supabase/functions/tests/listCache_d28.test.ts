// N3 Son listeyi önbellekten göster (Döngü 28) — src/lib/listCache.ts saf modül. Çalıştırma: npm run test:functions
import { assert, assertEquals } from 'jsr:@std/assert@1';
import {
  cacheLabel,
  decodeListCache,
  encodeListCache,
  LIST_CACHE_MAX_AGE_MS,
  LIST_CACHE_MAX_ROWS,
  LIST_CACHE_VERSION,
  listCacheKey,
} from '../../../src/lib/listCache.ts';

const NOW = Date.parse('2026-12-11T18:00:00Z');
const r = (id: number) => ({ fixture_id: id, kickoff_at: '2026-12-11T17:00:00Z', status_short: '2H', home_team: 'A' });

Deno.test('d28 listCache: yaz → oku aynı satırlar, spor anahtarı ayrı', () => {
  const raw = encodeListCache('football', [r(1), r(2)], NOW);
  const c = decodeListCache<ReturnType<typeof r>>(raw, 'football', NOW + 60_000);
  assertEquals(c?.savedAt, NOW);
  assertEquals(c?.rows.map((x) => x.fixture_id), [1, 2]);
  assertEquals(c?.rows[0].home_team, 'A');
  assert(listCacheKey('football') !== listCacheKey('nba'));
  assertEquals(decodeListCache(raw, 'nba', NOW), null);
});

Deno.test('d28 listCache: eski (48 sa+), ileri tarihli, bozuk, başka sürüm, boş → yok sayılır', () => {
  const raw = encodeListCache('nba', [r(1)], NOW);
  assert(decodeListCache(raw, 'nba', NOW + LIST_CACHE_MAX_AGE_MS) !== null);
  assertEquals(decodeListCache(raw, 'nba', NOW + LIST_CACHE_MAX_AGE_MS + 1), null);
  assertEquals(decodeListCache(raw, 'nba', NOW - 10 * 60_000), null); // cihaz saati geri alındı
  assertEquals(decodeListCache('{bozuk', 'nba', NOW), null);
  assertEquals(decodeListCache(null, 'nba', NOW), null);
  assertEquals(decodeListCache(JSON.stringify({ v: 0, sport: 'nba', savedAt: NOW, rows: [r(1)] }), 'nba', NOW), null);
  assertEquals(decodeListCache(encodeListCache('nba', [], NOW), 'nba', NOW), null);
  // geçersiz satırlar elenir
  assert(listCacheKey('football','live') !== listCacheKey('football','preview'));
  assertEquals(decodeListCache(JSON.stringify({ v: 1, sport: 'nba', savedAt: NOW, rows: [r(1)] }), 'nba', NOW), null);
  const mixed = JSON.stringify({ v: LIST_CACHE_VERSION, sport: 'nba', savedAt: NOW, rows: [r(1), { fixture_id: '2' }, null] });
  assertEquals(decodeListCache(mixed, 'nba', NOW)?.rows.length, 1);
});

Deno.test('d28 listCache: satır üst sınırı ve etiket biçimi (N1 şeridiyle aynı saat biçimi)', () => {
  const many = Array.from({ length: LIST_CACHE_MAX_ROWS + 50 }, (_, i) => r(i));
  assertEquals(decodeListCache(encodeListCache('football', many, NOW), 'football', NOW)?.rows.length, LIST_CACHE_MAX_ROWS);
  assert(/^önbellek · \d{2}[:.]\d{2}$/.test(cacheLabel(NOW - 30 * 60_000, NOW)), cacheLabel(NOW - 30 * 60_000, NOW));
  assert(/^önbellek · \d{1,2} [A-ZÇŞĞÜÖİ][a-zçşğüöı]{2} \d{2}[:.]\d{2}$/.test(cacheLabel(NOW - 3 * 86_400_000, NOW))); // T12-1
});

Deno.test('d28 listCache: native paket yok (OTA) — yalnız mevcut AsyncStorage', async () => {
  const hook = await Deno.readTextFile(new URL('../../../src/hooks/useMatches.ts', import.meta.url));
  assert(hook.includes("from '@react-native-async-storage/async-storage'"));
  const pkg = JSON.parse(await Deno.readTextFile(new URL('../../../package.json', import.meta.url)));
  assert(pkg.dependencies['@react-native-async-storage/async-storage'], 'mevcut bağımlılık');
  const lib = await Deno.readTextFile(new URL('../../../src/lib/listCache.ts', import.meta.url));
  assert(!/from 'react-native'/.test(lib));
});
