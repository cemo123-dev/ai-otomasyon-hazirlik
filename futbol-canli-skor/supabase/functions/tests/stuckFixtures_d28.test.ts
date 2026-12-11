// Döngü 28 (test-raporu Döngü 20 bulgu 1): takılı NS fikstürlerin bir kez tazelenmesi (_shared/stuckFixtures.ts).
// Çalıştırma: npm run test:functions
import { assert, assertEquals, assertRejects } from 'jsr:@std/assert@1';
import {
  pickStuck,
  refreshStuck,
  STUCK_LIMITS,
  STUCK_MIN_AGE_MS,
  stuckLimit,
  type StuckDeps,
  type StuckRow,
} from '../_shared/stuckFixtures.ts';
import { estimateFootballDay, STUCK_FOOTBALL_PAID_MAX } from '../_shared/footballBudget.ts';

const NOW = Date.parse('2026-12-11T09:00:00Z');
const H = 3600_000;
const D = 24 * H;
const iso = (t: number) => new Date(t).toISOString();
const row = (id: number, koAgo: number, updAgo: number | null): StuckRow => ({
  fixture_id: id,
  kickoff_at: iso(NOW - koAgo),
  updated_at: updAgo === null ? null : iso(NOW - updAgo),
});

Deno.test('d28 stuckLimit: ücretli futbol 40, ücretsiz 6, NBA 3; env yalnız düşürür, 0 kapatır', () => {
  assertEquals(stuckLimit('football', true), 40);
  assertEquals(stuckLimit('football', false), 6);
  assertEquals(stuckLimit('nba', false), 3);
  assertEquals(stuckLimit('nba', true), 3);
  assertEquals(stuckLimit('football', false, '2'), 2);
  assertEquals(stuckLimit('football', false, '50'), 6);
  assertEquals(stuckLimit('football', true, '0'), 0);
  assertEquals(stuckLimit('football', true, 'abc'), 40);
  assertEquals(stuckLimit('football', true, '-1'), 40);
});

Deno.test('d28 pickStuck: ≥3 sa geçmiş, başlamadan sonra kontrol edilmemiş; yeniden eskiye; limit (d29: alt sınır yok)', () => {
  const rows = [
    row(1, 16 * D, 16 * D + H), // prod: 24-25 Kasım takılı → seçilir
    row(2, 2 * H, 3 * H), // 2 sa önce başlamalıydı → henüz değil
    row(3, 5 * H, 1 * H), // başlamadan sonra kontrol edildi (ertelenmiş, API yine NS) → bir kez kuralı
    row(4, 31 * D, 32 * D), // Döngü 29: 30 günden eski de seçilir (alt sınır kaldırıldı)
    row(5, 10 * H, null), // updated_at yok → seçilir
    { fixture_id: 6, kickoff_at: 'bozuk', updated_at: null },
  ];
  assertEquals(pickStuck(rows, NOW, 10), [5, 1, 4]);
  assertEquals(pickStuck(rows, NOW, 1), [5]);
  assertEquals(pickStuck(rows, NOW, 0), []);
  assertEquals(STUCK_MIN_AGE_MS, 3 * H);
});

function fakeDeps(over: Partial<StuckDeps> = {}) {
  const log = { fetched: [] as number[][], written: [] as number[], touched: [] as number[] };
  const deps: StuckDeps = {
    load: () => Promise.resolve([row(11, 20 * D, 21 * D), row(12, 19 * D, 20 * D), row(13, 18 * D, 19 * D)]),
    fetch: (ids) => {
      log.fetched.push(ids);
      // 12 API'de yok (silinmiş / kapsam dışı); 13 hâlâ NS (ertelenmiş) da yanıtta
      return Promise.resolve({ rows: ids.filter((i) => i !== 12).map((fixture_id) => ({ fixture_id })), attempted: ids });
    },
    write: (rows) => (log.written.push(...rows.map((r) => r.fixture_id)), Promise.resolve()),
    touch: (ids) => (log.touched.push(...ids), Promise.resolve()),
    limit: 6,
    nowMs: NOW,
    ...over,
  };
  return { deps, log };
}

Deno.test('d28 refreshStuck: yanıttakiler yazılır, yanıtta olmayan id damgalanır (bir daha seçilmez)', async () => {
  const { deps, log } = fakeDeps();
  const r = await refreshStuck(deps);
  assertEquals(r, { candidates: 3, requested: 3, refreshed: 2, touched: 1 });
  assertEquals(log.fetched, [[13, 12, 11]]);
  assertEquals(log.written.sort(), [11, 13]);
  assertEquals(log.touched, [12]);
});

Deno.test('d28 refreshStuck: kota bekçisi erken durdurursa istenmeyen id damgalanmaz (reason quota)', async () => {
  const { deps, log } = fakeDeps({
    fetch: (ids) => Promise.resolve({ rows: [{ fixture_id: ids[0] }], attempted: ids.slice(0, 1) }),
  });
  const r = await refreshStuck(deps);
  assertEquals(r.reason, 'quota');
  assertEquals(r.requested, 1);
  assertEquals(log.touched, []);
  assertEquals(log.written, [13]);
});

Deno.test('d28 refreshStuck: aday yok → 0 istek; limit 0 → disabled; askı fırlatılır; diğer hata yutulur', async () => {
  const none = fakeDeps({ load: () => Promise.resolve([row(1, 1 * H, 2 * H)]) });
  assertEquals(await refreshStuck(none.deps), { candidates: 0, requested: 0, refreshed: 0, touched: 0 });
  assertEquals(none.log.fetched, []);
  const off = fakeDeps({ limit: 0 });
  assertEquals((await refreshStuck(off.deps)).reason, 'disabled');
  assertEquals(off.log.fetched, []);
  const SUSP = new Error('ASKI');
  const fatal = fakeDeps({ fetch: () => Promise.reject(SUSP), isFatal: (e) => e === SUSP });
  await assertRejects(() => refreshStuck(fatal.deps), Error, 'ASKI');
  const warns: string[] = [];
  const net = fakeDeps({ fetch: () => Promise.reject(new Error('ağ')), warn: (m) => warns.push(m) });
  assertEquals((await refreshStuck(net.deps)).reason, 'fetch_error');
  assertEquals(warns.length, 1);
  const loadErr = fakeDeps({ load: () => Promise.reject(new Error('db')) });
  assertEquals((await refreshStuck(loadErr.deps)).reason, 'load_error');
});

Deno.test('d28 kota bütçesi: tahmin takılı fikstür partilerini içerir (ücretli 2 × 2)', () => {
  assertEquals(STUCK_FOOTBALL_PAID_MAX, STUCK_LIMITS.footballPaid);
  const e = estimateFootballDay([], Date.parse('2026-12-12T00:00:00Z'));
  assertEquals(e.stuck, 4);
  assertEquals(e.total, e.liveList + e.liveDetail + e.schedule + e.standings + e.halftime + e.preview + e.cleanup + e.stuck);
  // ücretsiz plan (100/gün): schedule başına futbol 6 + NBA 3 tekil istek, ayrı kotalar
  assert(STUCK_LIMITS.footballFree <= 6 && STUCK_LIMITS.nba <= 3);
});

Deno.test('d28 kaynak: sync-matches ve sync-nba schedule sonunda (askı kontrolünden sonra) tazeler', async () => {
  const sm = await Deno.readTextFile(new URL('../sync-matches/index.ts', import.meta.url));
  const sched = sm.slice(sm.indexOf('async function syncSchedule'), sm.indexOf('function logBudget'));
  assert(sched.indexOf('refreshStuckFootball(paid)') > sched.indexOf('if (isFootballSuspended(e)) throw e'), 'tarih döngüsünden sonra');
  assert(sm.includes("stuckLimit('football', paid, Deno.env.get('STUCK_REFRESH_MAX'))"));
  assert(/if \(!hasQuotaForOptional\(\)\) break;[\s\S]{0,400}\/fixtures\?ids=/.test(sm), 'futbol: istek öncesi kota bekçisi');
  const nba = await Deno.readTextFile(new URL('../sync-nba/index.ts', import.meta.url));
  const ns = nba.slice(nba.indexOf('async function syncSchedule'), nba.indexOf('async function syncLive'));
  assert(ns.includes('await refreshStuckNba()'));
  assert(/if \(!hasNbaQuota\(\)\) break;[\s\S]{0,200}\/games\?id=\$\{toGameId\(id\)\}/.test(nba), 'NBA: istek öncesi kota bekçisi');
  assert(nba.includes('isFatal: isNbaSuspended'));
});

Deno.test('d29 refreshStuck: yazım/damga hatası fırlatmaz (schedule ve puan durumu sürer), yazılamayan tur damgalanmaz', async () => {
  const warns: string[] = [];
  const w = fakeDeps({ write: () => Promise.reject(new Error('upsert 500')), warn: (m) => warns.push(m) });
  const r = await refreshStuck(w.deps);
  assertEquals(r.reason, 'write_error');
  assertEquals(r.refreshed, 0);
  // Döngü 30: yazılamayan satırlar damgalanmaz; API'de olmayan id (12) yine damgalanır (yazımdan bağımsız)
  assertEquals(w.log.touched, [12]);
  assertEquals(warns.length, 3); // toplu + 2 satır
  const t = fakeDeps({ touch: () => Promise.reject(new Error('update 500')), warn: (m) => warns.push(m) });
  const r2 = await refreshStuck(t.deps);
  assertEquals(r2.reason, 'touch_error');
  assertEquals(r2.refreshed, 2);
  // kaynak: futbol yazımı refreshStuck içinden (fırlatılan hata yakalanır), çağrı puan durumundan önce
  const sm = await Deno.readTextFile(new URL('../sync-matches/index.ts', import.meta.url));
  const sched = sm.slice(sm.indexOf('async function syncSchedule'), sm.indexOf('function logBudget'));
  assert(sched.indexOf('await refreshStuckFootball(paid)') < sched.indexOf('await syncStandings('));
});

Deno.test('d30 refreshStuck: toplu yazım düşerse satır satır; yalnız hatalı id atlanır, diğerleri yazılır', async () => {
  const written: number[] = [];
  const { deps, log } = fakeDeps({
    write: (rows) => {
      if (rows.length > 1 || rows[0].fixture_id === 13) return Promise.reject(new Error('kalıcı hata 13'));
      written.push(rows[0].fixture_id);
      return Promise.resolve();
    },
  });
  const r = await refreshStuck(deps);
  assertEquals(written, [11]);
  assertEquals(r.refreshed, 1);
  assertEquals(r.reason, 'write_error');
  assertEquals(log.touched, [12]); // 13 damgalanmaz → sonraki turda yeniden aday
});

Deno.test('d30 pickStuck rotasyonu: aday limiti aşınca başlangıç her gün kayar, hepsi ceil(n/limit) günde döner', () => {
  const rows = Array.from({ length: 7 }, (_, i) => row(100 + i, (i + 1) * D, (i + 2) * D)); // yeniden eskiye 100..106
  assertEquals(pickStuck(rows, NOW, 3), [100, 101, 102]); // rotasyonsuz: en yeni
  const seen = new Set<number>();
  for (let day = 0; day < 3; day++) for (const id of pickStuck(rows, NOW, 3, day)) seen.add(id);
  assertEquals(seen.size, 7);
  // Döngü 31: en yeni (100) hep başta; kalan 2 yuva 101..106 üzerinde döner, sıra yeniden eskiye
  assertEquals(pickStuck(rows, NOW, 3, 1), [100, 103, 104]);
  assertEquals(pickStuck(rows, NOW, 3, 2), [100, 105, 106]);
  // aday ≤ limit: rotasyon yok
  assertEquals(pickStuck(rows.slice(0, 2), NOW, 3, 5), [100, 101]);
});

Deno.test('d30 kaynak: aday yükleme 0029 SQL süzgeci (RPC), yoksa eski sorgu; iki fonksiyon da kullanır', async () => {
  const sf = await Deno.readTextFile(new URL('../_shared/stuckFixtures.ts', import.meta.url));
  assert(sf.includes("db.rpc('stuck_fixture_candidates'"));
  for (const fn of ['sync-matches', 'sync-nba']) {
    const src = await Deno.readTextFile(new URL(`../${fn}/index.ts`, import.meta.url));
    assert(src.includes('loadStuckCandidates(admin,'), fn);
  }
});

Deno.test('d30 nabız: başarılı API çalışmasında damga (askıda fırlatılır → damga yok), ayrı anahtar', async () => {
  const { heartbeatKey, stampHeartbeat } = await import('../_shared/heartbeat.ts');
  assertEquals(heartbeatKey('football'), 'sync_heartbeat_football');
  assertEquals(heartbeatKey('nba'), 'sync_heartbeat_nba');
  const ups: unknown[] = [];
  const db = { from: () => ({ upsert: (row: { key: string; value: unknown }) => (ups.push(row), Promise.resolve({ error: null })) }) };
  assert(await stampHeartbeat(db, 'nba', new Date('2026-12-11T00:00:00Z')));
  assertEquals(ups, [{ key: 'sync_heartbeat_nba', value: '2026-12-11T00:00:00.000Z' }]);
  const bad = { from: () => ({ upsert: () => Promise.resolve({ error: { message: 'x' } }) }) };
  assertEquals(await stampHeartbeat(bad, 'football'), false); // fırlatmaz
  const sm = await Deno.readTextFile(new URL('../sync-matches/index.ts', import.meta.url));
  const chain = sm.slice(sm.indexOf('const task ='), sm.indexOf('.catch((e)', sm.indexOf('const task =')));
  assert(chain.includes("(r as { apiOk?: boolean }).apiOk !== false && (await stampHeartbeat(admin, 'football'))"), 'futbol: başarılı zincirde, catch öncesi');
  assert(sm.includes('apiOk: datesOk > 0'));
  const nba = await Deno.readTextFile(new URL('../sync-nba/index.ts', import.meta.url));
  assert(nba.includes("await stampHeartbeat(admin, 'nba'); // Döngü 30: yoklama başarılı"));
  assert(nba.includes('apiOk: datesOk > 0'));
});
