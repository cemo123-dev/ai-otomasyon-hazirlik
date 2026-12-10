// Döngü 15 test turu (F1 sabah NBA özeti, 0027): ilk sabah riskleri. Saf mantık; env/DB/ağ yok.
// BULGU vakaları `ignore: true` (düzeltilince açılır; docs/test-raporu.md Döngü 15).
import { assert, assertEquals } from 'jsr:@std/assert@1';
import {
  buildDigest,
  digestPass,
  digestWindow,
  type DigestGame,
  periodOf,
  readyForPass,
  toDigestGame,
  validateRecap,
} from '../_shared/nbaDigest.ts';
import { decidePoll, shouldEnrichOnly } from '../_shared/scheduler.ts';

const MIN = 60_000;
const game = (o: Partial<DigestGame> = {}): DigestGame => ({
  fixture_id: 1,
  home_team: 'Philadelphia 76ers',
  away_team: 'Boston Celtics',
  home_team_id: 27,
  away_team_id: 2,
  home_score: 112,
  away_score: 105,
  status_short: 'FT',
  period: 4,
  kickoff_at: '2026-12-10T00:30:00Z',
  box_score: [{ name: 'Joel Embiid', team: 'home', minutes: 34, points: 31, rebounds: 10, assists: 5, fgm: 11, fga: 21 }],
  period_scores: { home: [30, 28, 26, 28], away: [25, 27, 27, 26] },
  ...o,
});

Deno.test('d15 1: TSİ gün sınırı — 20:59Z ve 21:00Z farklı dayKey; pencere sınırları 09:00Z', () => {
  const a = digestWindow(Date.UTC(2026, 11, 9, 20, 59));
  const b = digestWindow(Date.UTC(2026, 11, 9, 21, 0));
  assertEquals(a.dayKey, '2026-12-09');
  assertEquals(b.dayKey, '2026-12-10');
  const c = digestWindow(Date.UTC(2026, 11, 10, 6, 35));
  assertEquals([c.fromIso, c.toIso, c.dayKey], ['2026-12-09T09:00:00.000Z', '2026-12-10T09:00:00.000Z', '2026-12-10']);
  // 06:05 ve 06:35 aynı dayKey → claim (user_id, digest_date) iki geçişte tek satır
  assertEquals(digestWindow(Date.UTC(2026, 11, 10, 6, 5)).dayKey, c.dayKey);
});

Deno.test('d15 2: geçiş seçimi — cron {} 06:05 → 1, 06:35 → 2; geç kalan 06:05 (06:24) hâlâ 1', () => {
  assertEquals(digestPass(Date.UTC(2026, 11, 10, 6, 5), undefined), 1);
  assertEquals(digestPass(Date.UTC(2026, 11, 10, 6, 24), undefined), 1);
  assertEquals(digestPass(Date.UTC(2026, 11, 10, 6, 35), undefined), 2);
  assertEquals(digestPass(Date.UTC(2026, 11, 10, 6, 5), '2'), 1); // string gövde yok sayılır
});

Deno.test('d15 3: geçiş 1 — biri canlı → beklet; geçiş 2 — yalnız FT; boş özet yok', () => {
  const live = game({ fixture_id: 2, status_short: 'LIVE', kickoff_at: '2026-12-10T03:00:00Z' });
  assertEquals(readyForPass([game(), live], 1), null);
  const r2 = readyForPass([game(), live], 2)!;
  assertEquals(r2.map((g) => g.fixture_id), [1]);
  const d = buildDigest(r2, [])!;
  assert(d.body.length > 0 && d.body.length <= 178);
  assertEquals(buildDigest(readyForPass([live], 2)!, []), null);
});

Deno.test('d15 4: sayı bekçisi — uydurma sayı ve bahis reddedilir, doğru özet geçer', () => {
  const g = game({ home_team: 'Houston Rockets', away_team: 'Los Angeles Lakers' });
  assertEquals(validateRecap('Rockets 112-105 kazandı; Embiid 40 sayı attı.', g), null);
  assertEquals(validateRecap('Rockets 112-105 kazandı, oran düşüktü.', g), null);
  assert(validateRecap('Rockets, Lakers karşısında 112-105 kazandı. Embiid 31 sayı, 10 ribaund.', g) !== null);
});

Deno.test({
  name: 'd15 5 (Döngü 20 düzeltildi): takım adındaki sayı ("76ers") bekçiye takılmaz',
  fn: () => {
    assert(validateRecap("76ers, Celtics'i 112-105 yendi. Embiid 31 sayı attı.", game()) !== null);
  },
});

Deno.test({
  name: 'd15 6 (Döngü 20 düzeltildi): period_scores 4 çeyrekli ama status_detail "(UZ)" → uzatma algılanır',
  fn: () => {
    assertEquals(periodOf({ period_scores: { home: [1, 2, 3, 4], away: [1, 2, 3, 4] }, status_detail: 'Maç Sonu (UZ)' }), 5);
  },
});

Deno.test('d15 7: toDigestGame — string kimlik/skor sayıya; box yoksa null', () => {
  const g = toDigestGame({ fixture_id: '9', home_team_id: '1', away_team_id: '', home_score: '100', away_score: 99, status_short: 'FT', kickoff_at: 'x', box_score: {} });
  assertEquals([g.fixture_id, g.home_team_id, g.away_team_id, g.home_score, g.box_score], [9, 1, null, 100, null]);
});

Deno.test('d15 8: Döngü 14 bulgu 1 kapandı — enrich 30 dk − claim gecikmesinde çalışır; ücretli + pencere yok → yoklama yok', () => {
  const now = Date.UTC(2026, 11, 11, 7, 2);
  const c = { fixtureId: 1, kickoffMs: Date.UTC(2026, 11, 11, 3, 0), status: 'FT', followed: false, needsDetail: true };
  assertEquals(shouldEnrichOnly({ nowMs: now, lastEnrichMs: now - 30 * MIN + 1500, candidates: [c] }), true);
  const d = decidePoll({ sport: 'nba', nowMs: Date.UTC(2026, 11, 11, 12, 0), lastPollMs: null, remaining: 100, candidates: [], paid: true });
  assertEquals(d.poll, false);
});

Deno.test('d15 9 (Döngü 20, bulgu 5): tek maç 178\'i aşarsa " +0 maç" eklenmez', () => {
  const long = 'X'.repeat(120);
  const d = buildDigest([game({ home_team: long, away_team: long, box_score: null })], [])!;
  assert(d.body.length <= 178, `${d.body.length}`);
  assert(!d.body.includes('+0 maç'), d.body);
});
