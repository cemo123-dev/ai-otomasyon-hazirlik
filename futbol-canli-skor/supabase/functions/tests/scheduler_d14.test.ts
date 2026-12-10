// Döngü 14 test turu (F12b NBA tick, Döngü 18 düzeltmeleri): tolerans, gün sınırı, gece simülasyonu. Saf mantık.
import { assert, assertEquals } from 'jsr:@std/assert@1';
import { type Candidate, candidateHorizon, decidePoll, DEFAULT_CFG, shouldEnrichOnly } from '../_shared/scheduler.ts';

const MIN = 60_000;
const CLAIM_LAG = 1500;
const nba = (kickoffMs: number, o: Partial<Candidate> = {}): Candidate => ({
  fixtureId: kickoffMs / MIN,
  kickoffMs,
  status: 'NS',
  followed: false,
  needsDetail: false,
  ...o,
});

Deno.test('d14 1: candidateHorizon gün içinde = sonraki UTC gece yarısı; 23:55 tick 00:05 sonrasını da kapsar', () => {
  const noon = Date.UTC(2026, 11, 10, 12, 0);
  assertEquals(candidateHorizon(noon, DEFAULT_CFG.nba), Date.UTC(2026, 11, 11));
  const t2355 = Date.UTC(2026, 11, 10, 23, 57); // :57 (2-59/5 takvimi)
  const h = candidateHorizon(t2355, DEFAULT_CFG.nba);
  assert(h >= Date.UTC(2026, 11, 11, 0, 2), 'ufuk 00:02 başlayan maçı içermeli (pencere 23:57)');
  // 00:02 başlama → pencere 23:57'de açık
  const d = decidePoll({ sport: 'nba', nowMs: t2355, lastPollMs: null, remaining: 100, candidates: [nba(Date.UTC(2026, 11, 11, 0, 2))], paid: false });
  assertEquals(d.poll, true);
});

Deno.test('d14 2: tolerans çift yoklama üretmez (claim gecikmesi + 5 dk cron, ardışık yoklamalar ≥ 4 dk)', () => {
  const kicks = [0, 0, 30, 60, 120, 180].map((m) => Date.UTC(2026, 11, 11, 0, 0) + m * MIN);
  const cands = kicks.map((k, i) => nba(k, { fixtureId: i + 1, followed: i === 0 }));
  let remaining = 100;
  let last: number | null = null;
  const polls: number[] = [];
  for (let t = Date.UTC(2026, 11, 10, 23, 2); t < Date.UTC(2026, 11, 11, 7, 0); t += 5 * MIN) {
    // ilk yoklamadan sonra maçlar canlı sayılır (DB senkronu)
    const live = cands.map((c) => (t >= c.kickoffMs && t < c.kickoffMs + 150 * MIN ? { ...c, status: 'LIVE' } : t >= c.kickoffMs + 150 * MIN ? { ...c, status: 'FT' } : c));
    const day = Math.floor(t / 86_400_000);
    if (last !== null && Math.floor(last / 86_400_000) < day && remaining < 100) remaining = 100; // UTC sıfırlama
    const d = decidePoll({ sport: 'nba', nowMs: t, lastPollMs: last, remaining, candidates: live, paid: false });
    if (d.poll) {
      last = t + CLAIM_LAG;
      polls.push(t);
      remaining -= 1;
    }
  }
  for (let i = 1; i < polls.length; i++) assert(polls[i] - polls[i - 1] >= 4 * MIN, `aralık < 4 dk: ${i}`);
  assert(remaining >= DEFAULT_CFG.nba.reserve, `rezerv korunmalı, kalan ${remaining}`);
});

// D14 P2 (docs/test-raporu.md Döngü 14 bulgu 1): shouldEnrichOnly'de Döngü 13 bulgu 4 toleransı yok. claim_sync_enrich
// last_enrich_at = DB now() (tick'in nowMs'inden sonra) yazar; 6 tick sonra fark 30 dk − gecikme < 30 dk → 35 dk ritim.
// Döngü 19: düzeltildi (shouldEnrichOnly ELAPSED_TOLERANCE_MIN), test açıldı.
Deno.test({
  name: 'd14 3: yalnız-zenginleştirme 30 dk − claim gecikmesinde çalışır',
  fn: () => {
    const now = Date.UTC(2026, 11, 11, 7, 2);
    const ok = shouldEnrichOnly({
      nowMs: now,
      lastEnrichMs: now - 30 * MIN + CLAIM_LAG,
      candidates: [nba(Date.UTC(2026, 11, 11, 3, 0), { status: 'FT', needsDetail: true })],
    });
    assertEquals(ok, true);
    // Alt sınır korunur: 25 dk'da çalışmaz
    assertEquals(
      shouldEnrichOnly({ nowMs: now, lastEnrichMs: now - 25 * MIN, candidates: [nba(Date.UTC(2026, 11, 11, 3, 0), { status: 'FT', needsDetail: true })] }),
      false,
    );
  },
});

// Döngü 13 bulgu 8: ücretli yol pencere yokken yoklamaz (no_window önce), pencere içinde her tick yoklar.
Deno.test('d14 4: paid + pencere yok → no_window; paid + canlı pencere → paid', () => {
  const now = Date.UTC(2026, 11, 11, 12, 0);
  const none = decidePoll({ sport: 'nba', nowMs: now, lastPollMs: null, remaining: 3, candidates: [], paid: true });
  assertEquals([none.poll, none.reason], [false, 'no_window']);
  const later = decidePoll({ sport: 'nba', nowMs: now, lastPollMs: null, remaining: 3, candidates: [nba(now + 600 * MIN)], paid: true });
  assertEquals([later.poll, later.reason], [false, 'no_window']);
  assertEquals(later.nextDueMs !== null, true);
  const live = decidePoll({ sport: 'nba', nowMs: now, lastPollMs: now - 0.5 * MIN, remaining: 0, candidates: [nba(now - 30 * MIN, { status: 'LIVE' })], paid: true });
  assertEquals([live.poll, live.reason], [true, 'paid']);
});
