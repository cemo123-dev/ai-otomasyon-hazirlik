// Döngü 13 test turu (F12b NBA tick, 0026): risk vakaları. Saf mantık; env/DB/ağ yok.
// BULGU A/B (docs/test-raporu.md Döngü 13 bulgu 5/4) Döngü 18'de düzeltildi; testler açık. Bulgu 7: d13 7.
import { assert, assertEquals } from 'jsr:@std/assert@1';
import { type Candidate, candidateHorizon, decidePoll, DEFAULT_CFG, effectiveRemaining, nextUtcMidnight, parseMilestones } from '../_shared/scheduler.ts';

const MIN = 60_000;
/** 00:30 UTC başlama (TSİ 03:30; tipik NBA gecesi) */
const K = Date.UTC(2026, 11, 11, 0, 30);
const nba = (o: Partial<Candidate> = {}): Candidate => ({
  fixtureId: 1,
  kickoffMs: K,
  status: 'LIVE',
  followed: false,
  needsDetail: false,
  ...o,
});
/** Cron tick'i ile claim_sync_poll'un DB now() damgası arasındaki gecikme (okuma + RPC'ler) */
const CLAIM_LAG = 1500;

Deno.test('d13 1: kota rezervin altına inince takipli maçın olay anı bile yoklanmaz (100/gün, rezerv 11)', () => {
  const d = decidePoll({
    sport: 'nba', nowMs: K + 6 * MIN, lastPollMs: K - 10 * MIN, remaining: 12,
    candidates: [nba({ status: 'NS', followed: true })], paid: false,
  });
  assertEquals(d.reason, 'budget_exhausted');
  assertEquals(d.poll, false);
  assertEquals(d.nextDueMs, nextUtcMidnight(K));
});

Deno.test('d13 2: rezerv sınırı — kalan 13 (bütçe 2 ≥ 1.3) yoklar, 12 durur', () => {
  const at = (remaining: number) =>
    decidePoll({ sport: 'nba', nowMs: K + 60 * MIN, lastPollMs: K + 20 * MIN, remaining, candidates: [nba()], paid: false }).reason;
  assert(at(13) !== 'budget_exhausted');
  assertEquals(at(12), 'budget_exhausted');
});

// Döngü 19: bulgu 8 düzeltildi; ücretli yol da pencere yokken yoklamaz (no_window önce gelir).
Deno.test('d13 3: ücretli yol pencere yokken yoklamaz (API_NBA_PAID=1)', () => {
  const d = decidePoll({ sport: 'nba', nowMs: K, lastPollMs: null, remaining: 3, candidates: [], paid: true });
  assertEquals([d.poll, d.reason], [false, 'no_window']);
});

Deno.test('d13 4: effectiveRemaining — DB değeri gelecek güne damgalıysa (saat kayması) null', () => {
  assertEquals(effectiveRemaining({ memory: null, stored: 5, storedAtMs: K + 86_400_000, nowMs: K, dailyLimit: 100 }), null);
  // 23:59:59 UTC'de yazılmış değer 00:00:01'de "dünkü" sayılır → 100 (iyimser; ilk yanıt düzeltir)
  const mid = nextUtcMidnight(K);
  assertEquals(effectiveRemaining({ memory: null, stored: 4, storedAtMs: mid - 1000, nowMs: mid + 1000, dailyLimit: 100 }), 100);
});

Deno.test('d13 5: parseMilestones — boş parçalar atılır, açık 0 korunur (Döngü 18)', () => {
  assertEquals(parseMilestones('5,,75', [1]), [5, 75]);
  assertEquals(parseMilestones(',', [1]), [1]);
  assertEquals(parseMilestones('0,5', [1]), [0, 5]);
});

Deno.test({
  name: 'd13 BULGU A: boş parça fallback\'e düşmeli (" , " tüm olay anlarını [0]\'a indirmemeli)',
  fn: () => {
    assertEquals(parseMilestones(' , ', [5, 75]), [5, 75]);
    assertEquals(parseMilestones('5,75,', [1]), [5, 75]);
  },
});

Deno.test('d13 6: tolerans 0,5 dk ile sınırlı — 29 dk sonraki tick hâlâ bekler (Döngü 18)', () => {
  const prevTick = K + 20 * MIN;
  const d = decidePoll({
    sport: 'nba', nowMs: prevTick + 29 * MIN, lastPollMs: prevTick + CLAIM_LAG, remaining: null,
    candidates: [nba()], paid: false,
  });
  assertEquals([d.reason, d.gapMin], ['wait', 30]);
});

Deno.test({
  name: 'd13 BULGU B: 30 dk sonraki tick yoklamalı (eski 0004 ritminden seyrek olmamalı)',
  fn: () => {
    const prevTick = K + 20 * MIN;
    const d = decidePoll({
      sport: 'nba', nowMs: prevTick + 30 * MIN, lastPollMs: prevTick + CLAIM_LAG, remaining: null,
      candidates: [nba()], paid: false,
    });
    assertEquals(d.poll, true);
  },
});

Deno.test('d13 7: aday ufku — 23:55 UTC tick\'i 00:00–00:04 maçlarını da yükler; gün içinde gece yarısı (Döngü 18)', () => {
  const mid = Date.UTC(2026, 11, 11, 0, 0);
  const at2355 = mid - 5 * MIN;
  const h = candidateHorizon(at2355, DEFAULT_CFG.nba);
  assert(h >= mid + 4 * MIN, `ufuk ${new Date(h).toISOString()}`);
  assertEquals(candidateHorizon(K, DEFAULT_CFG.nba), nextUtcMidnight(K));
  // 00:00 maçı 23:55'te yüklenince ön penceresi açıktır (başlama − 5 dk)
  const d = decidePoll({
    sport: 'nba', nowMs: at2355, lastPollMs: at2355 - 40 * MIN, remaining: null,
    candidates: [nba({ kickoffMs: mid, status: 'NS' })], paid: false,
  });
  assert(d.poll, d.reason);
  // 00:04 maçı: 23:55'te pencere yok ama sonraki güncelleme bilinir (F12c)
  const e = decidePoll({
    sport: 'nba', nowMs: at2355, lastPollMs: null, remaining: null,
    candidates: [nba({ kickoffMs: mid + 4 * MIN, status: 'NS' })], paid: false,
  });
  assertEquals([e.reason, e.nextDueMs], ['no_window', mid - MIN]);
});
