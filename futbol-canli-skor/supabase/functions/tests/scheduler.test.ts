// _shared/scheduler.ts: F12b akıllı zamanlayıcı (inovasyon §4.4 — 20 vaka + Sürüm 4 NBA vakaları).
// Saf mantık: env/DB/ağ yok. Çalıştırma: npm run test:functions
import { assert, assertEquals } from 'jsr:@std/assert@1';
import {
  type Candidate,
  candidateFromRow,
  cfgFor,
  decidePoll,
  DEFAULT_CFG,
  effectiveRemaining,
  milestonesBetween,
  nextUtcMidnight,
  parseMilestones,
  phaseOf,
  shouldEnrichOnly,
  unionMinutes,
  windowsOf,
} from '../_shared/scheduler.ts';

/** 20:00 TSİ başlama */
const T0 = Date.UTC(2026, 10, 18, 17, 0);
const m = (dk: number) => T0 + dk * 60_000;
const fb = (status: string, o: Partial<Candidate> = {}): Candidate => ({
  fixtureId: 1,
  kickoffMs: T0,
  status,
  followed: false,
  needsDetail: false,
  ...o,
});
const FB = DEFAULT_CFG.football;
const NBA = DEFAULT_CFG.nba;

// 1
Deno.test('scheduler 1: phaseOf futbol ve NBA', () => {
  assertEquals(
    ['NS', 'TBD', '1H', 'HT', 'ET', 'P', 'FT', 'AET', 'PEN', 'PST', 'CANC'].map((s) => phaseOf('football', s)),
    ['pre', 'pre', 'live', 'live', 'live', 'live', 'finished', 'finished', 'finished', 'off', 'off'],
  );
  assertEquals(['NS', 'LIVE', 'HT', 'FT', 'X'].map((s) => phaseOf('nba', s)), ['pre', 'live', 'live', 'finished', 'off']);
});

// 2
Deno.test('scheduler 2: aday yok → no_window, API yok', () => {
  const d = decidePoll({ sport: 'football', nowMs: T0, lastPollMs: null, remaining: 66, candidates: [], paid: false });
  assertEquals([d.poll, d.reason, d.nextDueMs], [false, 'no_window', null]);
});

// 3
Deno.test('scheduler 3: başlamaya 10 dk → no_window, sonraki = başlama − 5', () => {
  const d = decidePoll({ sport: 'football', nowMs: m(-10), lastPollMs: null, remaining: 66, candidates: [fb('NS')], paid: false });
  assertEquals([d.poll, d.reason, d.nextDueMs], [false, 'no_window', m(-5)]);
});

// 4
Deno.test('scheduler 4: başlamaya 4 dk, ilk yoklama → interval', () => {
  const d = decidePoll({ sport: 'football', nowMs: m(-4), lastPollMs: null, remaining: 66, candidates: [fb('NS')], paid: false });
  assertEquals([d.poll, d.reason], [true, 'interval']);
});

// 5
Deno.test('scheduler 5: canlı, son yoklama 2 dk önce → too_soon', () => {
  const d = decidePoll({ sport: 'football', nowMs: m(30), lastPollMs: m(28), remaining: 66, candidates: [fb('1H')], paid: false });
  assertEquals([d.poll, d.reason], [false, 'too_soon']);
});

// 6
Deno.test('scheduler 6: devre arası anı (+50) geçildi → milestone', () => {
  const d = decidePoll({ sport: 'football', nowMs: m(51), lastPollMs: m(44), remaining: 26, candidates: [fb('1H')], paid: false });
  assertEquals([d.poll, d.reason], [true, 'milestone']);
});

// 7
Deno.test('scheduler 7: bütçe aralığı — tek maç, kalan 66 → 4 dk', () => {
  const d = decidePoll({ sport: 'football', nowMs: m(0), lastPollMs: null, remaining: 66, candidates: [fb('NS')], paid: false });
  assertEquals(d.gapMin, 4);
  assertEquals(d.budget, 60);
});

// 8
Deno.test('scheduler 8: bütçe aralığı — kalan 26 → ~15 dk', () => {
  const d = decidePoll({ sport: 'football', nowMs: m(0), lastPollMs: null, remaining: 26, candidates: [fb('NS')], paid: false });
  assert(d.gapMin !== null && d.gapMin >= 14 && d.gapMin <= 16, String(d.gapMin));
});

// 9
Deno.test('scheduler 9: iki pencere (14:00 ve 17:00) → birleşim ~280, aralık tek pencereliden büyük', () => {
  const now = m(-180);
  const two = [fb('NS', { fixtureId: 1, kickoffMs: m(-180) }), fb('NS', { fixtureId: 2, kickoffMs: T0 })];
  const u = unionMinutes(windowsOf(two, 'football', FB), now, nextUtcMidnight(now));
  assert(u >= 270 && u <= 285, String(u));
  const d2 = decidePoll({ sport: 'football', nowMs: now, lastPollMs: null, remaining: 66, candidates: two, paid: false });
  const d1 = decidePoll({ sport: 'football', nowMs: now, lastPollMs: null, remaining: 66, candidates: [two[0]], paid: false });
  // İki pencereli hesap: 8 olay → hak (60 − 12) / 1,5 = 32 → u / 32
  assertEquals(d2.gapMin, Math.min(30, Math.max(4, u / 32)));
  assert(d2.gapMin! > d1.gapMin!, `${d2.gapMin} > ${d1.gapMin}`);
});

// 10
Deno.test('scheduler 10: çakışan iki maç birleşimde bir kez sayılır', () => {
  const w = windowsOf([fb('NS', { fixtureId: 1 }), fb('NS', { fixtureId: 2 })], 'football', FB);
  assertEquals(unionMinutes(w, m(-60), m(600)), 140);
});

// 11
Deno.test('scheduler 11: kalan 7, rezerv 6 → budget_exhausted', () => {
  const d = decidePoll({ sport: 'football', nowMs: m(10), lastPollMs: m(-20), remaining: 7, candidates: [fb('1H')], paid: false });
  assertEquals([d.poll, d.reason, d.gapMin], [false, 'budget_exhausted', null]);
});

// 12
Deno.test('scheduler 12: kalan bilinmiyor → 30 dk; 25 dk önce wait, 31 dk önce interval', () => {
  const base = { sport: 'football' as const, nowMs: m(40), remaining: null, candidates: [fb('1H')], paid: false };
  const a = decidePoll({ ...base, lastPollMs: m(15) });
  assertEquals([a.gapMin, a.reason, a.poll], [30, 'wait', false]);
  const b = decidePoll({ ...base, lastPollMs: m(9) });
  assertEquals([b.gapMin, b.reason, b.poll], [30, 'interval', true]);
});

// 13
Deno.test('scheduler 13: düşük bütçe — takipsiz 30 dk, takipli ölçekli', () => {
  const base = { sport: 'football' as const, nowMs: m(0), lastPollMs: null, remaining: 20, paid: false };
  assertEquals(decidePoll({ ...base, candidates: [fb('NS')] }).gapMin, 30);
  const f = decidePoll({ ...base, candidates: [fb('NS', { followed: true })] }).gapMin!;
  assert(f < 30, String(f));
});

// 14
Deno.test('scheduler 14: düşük bütçe — takipsiz maçın HT anı milestone değil, takipliysa milestone', () => {
  const base = { sport: 'football' as const, nowMs: m(51), lastPollMs: m(44), remaining: 20, paid: false };
  assert(decidePoll({ ...base, candidates: [fb('1H')] }).reason !== 'milestone');
  assertEquals(decidePoll({ ...base, candidates: [fb('1H', { followed: true })] }).reason, 'milestone');
});

// 15
Deno.test('scheduler 15: DB\'de takılı canlı — m(190) aktif, m(200) no_window', () => {
  const c = [fb('2H')];
  const a = decidePoll({ sport: 'football', nowMs: m(190), lastPollMs: m(150), remaining: 66, candidates: c, paid: false });
  assertEquals(a.activeWindows, 1);
  const b = decidePoll({ sport: 'football', nowMs: m(200), lastPollMs: m(190), remaining: 66, candidates: c, paid: false });
  assertEquals(b.reason, 'no_window');
});

// 16
Deno.test('scheduler 16: futbol FT + detay eksik → detail 30 dk; m(380) no_window', () => {
  const c = [fb('FT', { needsDetail: true })];
  const a = decidePoll({ sport: 'football', nowMs: m(300), lastPollMs: null, remaining: 66, candidates: c, paid: false });
  assertEquals([a.gapMin, a.reason, a.poll], [30, 'detail', true]);
  assertEquals(decidePoll({ sport: 'football', nowMs: m(380), lastPollMs: null, remaining: 66, candidates: c, paid: false }).reason, 'no_window');
});

// 17
Deno.test('scheduler 17: gece yarısı — NBA 23:30 UTC, şimdi 23:40 → birleşim 20 dk', () => {
  const k = Date.UTC(2026, 10, 18, 23, 30);
  const now = Date.UTC(2026, 10, 18, 23, 40);
  assertEquals(nextUtcMidnight(now), Date.UTC(2026, 10, 19, 0, 0));
  assertEquals(nextUtcMidnight(Date.UTC(2026, 10, 19, 0, 0)), Date.UTC(2026, 10, 20, 0, 0));
  const w = windowsOf([fb('LIVE', { kickoffMs: k })], 'nba', NBA);
  assertEquals(unionMinutes(w, now, nextUtcMidnight(now)), 20);
});

// 18
// Döngü 19 (Döngü 13 bulgu 8): pencere yokken ücretli yol da yoklamaz; pencere içinde her tick yoklar.
Deno.test('scheduler 18: paid → pencere içinde her durumda poll, pencere yokken no_window', () => {
  for (const c of [[], [fb('NS', { kickoffMs: m(600) })]]) {
    const d = decidePoll({ sport: 'nba', nowMs: m(0), lastPollMs: m(-0.5), remaining: 0, candidates: c, paid: true });
    assertEquals([d.poll, d.reason], [false, 'no_window']);
  }
  const d = decidePoll({ sport: 'nba', nowMs: m(0), lastPollMs: m(-0.5), remaining: 0, candidates: [fb('LIVE')], paid: true });
  assertEquals([d.poll, d.reason], [true, 'paid']);
});

// 19
Deno.test('scheduler 19: shouldEnrichOnly', () => {
  const c = [fb('FT', { needsDetail: true })];
  assertEquals(shouldEnrichOnly({ nowMs: m(300), lastEnrichMs: m(290), candidates: c }), false);
  assertEquals(shouldEnrichOnly({ nowMs: m(300), lastEnrichMs: m(269), candidates: c }), true);
  assertEquals(shouldEnrichOnly({ nowMs: m(300), lastEnrichMs: null, candidates: c }), true);
  assertEquals(shouldEnrichOnly({ nowMs: m(300), lastEnrichMs: null, candidates: [fb('FT')] }), false);
  assertEquals(shouldEnrichOnly({ nowMs: m(300), lastEnrichMs: null, candidates: [fb('LIVE', { needsDetail: true })] }), false);
});

// 20
Deno.test('scheduler 20: kısmi cfg diğer varsayılanları korur', () => {
  const c = cfgFor('nba', { minGapMin: 2 });
  assertEquals(c.minGapMin, 2);
  assertEquals({ ...c, minGapMin: NBA.minGapMin }, NBA);
  // Varsayılan nesne değişmedi
  assertEquals(DEFAULT_CFG.nba.minGapMin, 4);
  // decidePoll da kısmi ayarı kullanır: 3 dk önceki yoklama minGap 2 ile too_soon değil
  const d = decidePoll({ sport: 'football', nowMs: m(30), lastPollMs: m(27), remaining: 66, candidates: [fb('1H')], paid: false, cfg: { minGapMin: 2 } });
  assert(d.reason !== 'too_soon');
});

// ─────────────────────────────────────────────── Sürüm 4: NBA vakaları
/** 02:00 UTC başlama (TSİ 05:00), kota 00:00 UTC'de sıfırlandı */
const N0 = Date.UTC(2026, 11, 10, 2, 0);
const nb = (status: string, o: Partial<Candidate> = {}) => fb(status, { kickoffMs: N0, ...o });
const n = (dk: number) => N0 + dk * 60_000;

Deno.test('scheduler NBA 21: maçsız gece / maçtan 6 sa önce → no_window (0 API isteği)', () => {
  const d = decidePoll({ sport: 'nba', nowMs: n(-360), lastPollMs: null, remaining: 90, candidates: [nb('NS')], paid: false });
  assertEquals([d.poll, d.reason, d.nextDueMs], [false, 'no_window', n(-5)]);
  assertEquals(decidePoll({ sport: 'nba', nowMs: n(0), lastPollMs: null, remaining: 90, candidates: [], paid: false }).poll, false);
});

Deno.test('scheduler NBA 22: olay anları — başlama +5, devre arası +75, bitiş +140/+155', () => {
  assertEquals(milestonesBetween([nb('LIVE')], 'nba', NBA, N0, n(200), false), [n(5), n(75), n(140), n(155)]);
  const d = decidePoll({ sport: 'nba', nowMs: n(76), lastPollMs: n(70), remaining: 60, candidates: [nb('LIVE')], paid: false });
  assertEquals([d.poll, d.reason], [true, 'milestone']);
  // Biten maç olay üretmez
  assertEquals(milestonesBetween([nb('FT')], 'nba', NBA, N0, n(200), false), []);
});

Deno.test('scheduler NBA 23: bütçe aralığı rezerv 11 ve zenginleştirme payıyla', () => {
  // Tek maç 02:00, şimdi 02:00, kalan 89 → bütçe 78; 4 olay × 1,3 = 5,2; zenginleştirme 2 → hak 70,8/1,3 ≈ 54,5
  // pencere 165 dk → 3,03 → 4 dk (alt sınır)
  const one = decidePoll({ sport: 'nba', nowMs: n(0), lastPollMs: null, remaining: 89, candidates: [nb('NS')], paid: false });
  assertEquals([one.gapMin, one.budget], [4, 78]);
  // Kalan 40 → bütçe 29; hak (29 − 5,2 − 2)/1,3 ≈ 16,8 → 165/16,8 ≈ 9,8 dk
  const mid = decidePoll({ sport: 'nba', nowMs: n(0), lastPollMs: null, remaining: 40, candidates: [nb('NS')], paid: false });
  assert(mid.gapMin! > 9 && mid.gapMin! < 11, String(mid.gapMin));
  // Kalan 12 → bütçe 1 < 1,3 → dur (rezerv günün fikstür + zenginleştirme işlerine kalır)
  const ex = decidePoll({ sport: 'nba', nowMs: n(30), lastPollMs: n(10), remaining: 12, candidates: [nb('LIVE')], paid: false });
  assertEquals(ex.reason, 'budget_exhausted');
});

Deno.test('scheduler NBA 24: kalabalık gece — zenginleştirme payı aralığı uzatır, 30 dk\'yı aşmaz', () => {
  const games = [0, 30, 60, 90, 120, 150, 180, 210].map((dk, i) => nb('NS', { fixtureId: i + 1, kickoffMs: n(dk) }));
  const withEnrich = decidePoll({ sport: 'nba', nowMs: n(0), lastPollMs: null, remaining: 95, candidates: games, paid: false });
  const noEnrich = decidePoll({ sport: 'nba', nowMs: n(0), lastPollMs: null, remaining: 95, candidates: games, paid: false, cfg: { enrichCostPerGame: 0 } });
  assert(withEnrich.gapMin! > noEnrich.gapMin!, `${withEnrich.gapMin} > ${noEnrich.gapMin}`);
  assert(withEnrich.gapMin! <= 30 && noEnrich.gapMin! >= 4);
});

Deno.test('scheduler NBA 25: düşük bütçede takipli maç öncelikli', () => {
  const two = [nb('LIVE', { fixtureId: 1 }), nb('LIVE', { fixtureId: 2, followed: true, kickoffMs: n(30) })];
  // Bütçe 30 − 11 = 19 < 20 (düşük): aktif pencerede takipli maç var → ölçekli; takipli yoksa 30
  const f = decidePoll({ sport: 'nba', nowMs: n(40), lastPollMs: n(20), remaining: 30, candidates: two, paid: false });
  assert(f.gapMin! < 30, String(f.gapMin));
  const u = decidePoll({ sport: 'nba', nowMs: n(40), lastPollMs: n(20), remaining: 30, candidates: two.map((c) => ({ ...c, followed: false })), paid: false });
  assertEquals(u.gapMin, 30);
  // Düşük bütçede takipsiz maçın devre arası anı yoklatmaz, takiplininki yoklatır
  const ht = { sport: 'nba' as const, nowMs: n(76), lastPollMs: n(70), remaining: 30, paid: false };
  assertEquals(decidePoll({ ...ht, candidates: [nb('LIVE')] }).reason, 'wait');
  assertEquals(decidePoll({ ...ht, candidates: [nb('LIVE', { followed: true })] }).reason, 'milestone');
});

Deno.test('scheduler NBA 26: NBA biten maç pencere üretmez (detailWindow 0) — yalnız zenginleştirme', () => {
  const c = [nb('FT', { needsDetail: true })];
  assertEquals(windowsOf(c, 'nba', NBA), []);
  const d = decidePoll({ sport: 'nba', nowMs: n(200), lastPollMs: n(150), remaining: 50, candidates: c, paid: false });
  assertEquals(d.reason, 'no_window');
  assert(shouldEnrichOnly({ nowMs: n(200), lastEnrichMs: null, candidates: c }));
});

Deno.test('scheduler NBA 27: takılı LIVE (DB) +225 dk sonra yoklanmaz', () => {
  const c = [nb('LIVE')];
  assertEquals(decidePoll({ sport: 'nba', nowMs: n(224), lastPollMs: n(150), remaining: 50, candidates: c, paid: false }).activeWindows, 1);
  assertEquals(decidePoll({ sport: 'nba', nowMs: n(226), lastPollMs: n(150), remaining: 50, candidates: c, paid: false }).reason, 'no_window');
  // DB'de hâlâ NS (API geç başlattı): pencere +165'te kapanır
  assertEquals(decidePoll({ sport: 'nba', nowMs: n(166), lastPollMs: n(150), remaining: 50, candidates: [nb('NS')], paid: false }).reason, 'no_window');
});

Deno.test('scheduler NBA 28: effectiveRemaining — bellek > bugünkü DB > dünkü DB (sıfırlandı) > bilinmiyor', () => {
  const now = n(0);
  const yesterday = Date.UTC(2026, 11, 9, 23, 50);
  const base = { nowMs: now, dailyLimit: 100 };
  assertEquals(effectiveRemaining({ ...base, memory: 42, stored: 80, storedAtMs: n(-30) }), 42);
  assertEquals(effectiveRemaining({ ...base, memory: null, stored: 80, storedAtMs: n(-30) }), 80);
  assertEquals(effectiveRemaining({ ...base, memory: null, stored: 15, storedAtMs: yesterday }), 100);
  assertEquals(effectiveRemaining({ ...base, memory: null, stored: null, storedAtMs: null }), null);
  // Saat kayması: gelecekteki gün → bilinmiyor
  assertEquals(effectiveRemaining({ ...base, memory: null, stored: 50, storedAtMs: Date.UTC(2026, 11, 11, 1) }), null);
});

Deno.test('scheduler NBA 29: parseMilestones (NBA_TICK_MILESTONES ayarı)', () => {
  const fallback = NBA.milestonesMin;
  assertEquals(parseMilestones(undefined, fallback), fallback);
  assertEquals(parseMilestones('  ', fallback), fallback);
  assertEquals(parseMilestones('80, 5,150,150', fallback), [5, 80, 150]);
  assertEquals(parseMilestones('5,abc', fallback), fallback);
  assertEquals(parseMilestones('5,-1', fallback), fallback);
  assertEquals(parseMilestones('5,700', fallback), fallback);
});

Deno.test('scheduler NBA 30: candidateFromRow (sync_candidates satırı)', () => {
  assertEquals(
    candidateFromRow({ fixture_id: '9000012345', kickoff_at: '2026-12-10T02:00:00+00:00', status_short: 'NS', followed: true, needs_detail: null }),
    { fixtureId: 9000012345, kickoffMs: N0, status: 'NS', followed: true, needsDetail: false },
  );
  assertEquals(candidateFromRow({ fixture_id: 1, kickoff_at: 'x', status_short: 'NS', followed: false, needs_detail: false }), null);
});

Deno.test('scheduler NBA 31: gece yarısından önce az pencere → hızlı (kota 00:00 UTC yenilenir)', () => {
  const k = Date.UTC(2026, 11, 9, 23, 30);
  const now = Date.UTC(2026, 11, 9, 23, 30);
  const d = decidePoll({ sport: 'nba', nowMs: now, lastPollMs: null, remaining: 85, candidates: [nb('NS', { kickoffMs: k })], paid: false });
  assertEquals([d.poll, d.gapMin], [true, 4]);
});
