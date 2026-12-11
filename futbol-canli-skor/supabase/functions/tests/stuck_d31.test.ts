// Döngü 31 (test-raporu Döngü 23 iki P3): pickStuck en yeni başta + dönen kuyruk; ücretli futbolda 12 sa rotasyon dönemi.
// Çalıştırma: npm run test:functions
import { assert, assertEquals } from 'jsr:@std/assert@1';
import { pickStuck, refreshStuck, STUCK_ROTATE_MS, stuckRotateMs, type StuckRow } from '../_shared/stuckFixtures.ts';

const NOW = Date.parse('2026-12-11T03:00:00Z');
const H = 3600_000;
const D = 24 * H;
const iso = (t: number) => new Date(t).toISOString();
// 50 aday, yeniden eskiye 1..50 (id küçük = daha yeni), hiçbiri başlamadan sonra yazılmamış
const rows: StuckRow[] = Array.from({ length: 50 }, (_, i) => ({
  fixture_id: i + 1,
  kickoff_at: iso(NOW - 4 * H - i * D),
  updated_at: iso(NOW - 5 * H - i * D),
}));
const koOf = new Map(rows.map((r) => [r.fixture_id, Date.parse(r.kickoff_at)]));
const newestFirst = (ids: number[]) => ids.every((id, i) => i === 0 || koOf.get(ids[i - 1])! > koOf.get(id)!);

Deno.test('d31 P3-1: limit aşılınca en yeni floor(limit/2) id hep başta, tüm seçim yeniden eskiye sıralı', () => {
  for (let r = 0; r < 12; r++) {
    const ids = pickStuck(rows, NOW, 40, r);
    assertEquals(ids.length, 40);
    assertEquals(ids.slice(0, 20), Array.from({ length: 20 }, (_, i) => i + 1));
    assert(newestFirst(ids), `rotate=${r} sırası bozuk: ${ids}`);
    assertEquals(new Set(ids).size, 40);
  }
  // ücretsiz 6: 3 sabit + 3 dönen; sarmalayan pencere de sıralı
  for (let r = 0; r < 20; r++) {
    const ids = pickStuck(rows, NOW, 6, r);
    assertEquals(ids.slice(0, 3), [1, 2, 3]);
    assert(newestFirst(ids));
  }
  // limit 1: baş yok, tek yuva tüm adaylarda döner
  const seen = new Set<number>();
  for (let r = 0; r < 50; r++) seen.add(pickStuck(rows, NOW, 1, r)[0]);
  assertEquals(seen.size, 50);
});

Deno.test('d31 P3-1: kuyruk ceil((n-baş)/kuyruk) çalıştırmada tüm adayları kapsar', () => {
  const seen = new Set<number>();
  for (let r = 0; r < 2; r++) for (const id of pickStuck(rows, NOW, 40, r)) seen.add(id); // (50-20)/20 → 2 tur
  assertEquals(seen.size, 50);
  const seenFree = new Set<number>();
  for (let r = 0; r < 16; r++) for (const id of pickStuck(rows, NOW, 6, r)) seenFree.add(id); // ceil(47/3)=16
  assertEquals(seenFree.size, 50);
});

Deno.test('d31 P3-2: ücretli futbol 12 sa dönem → 03Z ve 15Z çalıştırmaları farklı pencere seçer', async () => {
  assertEquals(stuckRotateMs('football', true), 12 * H);
  assertEquals(stuckRotateMs('football', false), 24 * H);
  assertEquals(stuckRotateMs('nba', true), STUCK_ROTATE_MS.nba);
  const pick = async (nowMs: number, rotateMs?: number) => {
    let asked: number[] = [];
    await refreshStuck({
      load: () => Promise.resolve(rows),
      fetch: (ids) => {
        asked = ids;
        return Promise.resolve({ rows: [], attempted: ids });
      },
      write: () => Promise.resolve(),
      touch: () => Promise.resolve(),
      limit: 40,
      nowMs,
      rotateMs,
    });
    return asked;
  };
  const morning = await pick(NOW, 12 * H);
  const evening = await pick(NOW + 12 * H, 12 * H);
  assert(morning.slice(20).some((id) => !evening.includes(id)), 'iki çalıştırma aynı kuyruğu seçti');
  assertEquals(new Set([...morning, ...evening]).size, 50); // iki çalıştırmada tüm birikim
  // eski davranış (24 sa) aynı gün iki çalıştırmada aynı pencere: regresyon tanığı
  assertEquals(await pick(NOW), await pick(NOW + 12 * H));
});

Deno.test('d31 kaynak: iki sync fonksiyonu rotasyon dönemini stuckRotateMs ile verir', async () => {
  const fm = await Deno.readTextFile(new URL('../sync-matches/index.ts', import.meta.url));
  const nba = await Deno.readTextFile(new URL('../sync-nba/index.ts', import.meta.url));
  assert(fm.includes("rotateMs: stuckRotateMs('football', paid)"));
  assert(nba.includes("rotateMs: stuckRotateMs('nba', PAID)"));
});
