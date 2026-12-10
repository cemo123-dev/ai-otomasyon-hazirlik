// F1 sabah NBA özeti (§0.9.8, 24 vaka + Döngü 14 R-d/R-e ekleri). Saf mantık; I/O yok.
import { assert, assertEquals } from 'jsr:@std/assert@1';
import {
  allowedNumbers,
  type BoxLine,
  BODY_MAX,
  buildDigest,
  type DigestGame,
  digestPass,
  digestWindow,
  fallbackRecap,
  featuredLines,
  parseCap,
  periodOf,
  readyForPass,
  RECAP_SCHEMA,
  RECAP_SYSTEM,
  recapInput,
  scoreLine,
  topScorer,
  userGames,
  validateRecap,
} from '../_shared/nbaDigest.ts';
import { hasFootballTerm } from '../_shared/sportTerms.ts';

const line = (name: string, team: 'home' | 'away', points: number, o: Partial<BoxLine> = {}): BoxLine => ({
  name,
  team,
  minutes: 30,
  points,
  rebounds: 5,
  assists: 3,
  fgm: 10,
  fga: 20,
  ...o,
});
const BOX: BoxLine[] = [
  line('Jalen Smith', 'home', 31, { fgm: 13, fga: 25, rebounds: 8, assists: 4 }),
  line('Alperen Şengün', 'home', 24, { rebounds: 11, assists: 7, fgm: 9, fga: 16 }),
  line('Bench Guy', 'home', 0, { minutes: 0 }),
  line('LeBron James', 'away', 28, { rebounds: 9, assists: 10, fgm: 11, fga: 21 }),
  line('Austin Reaves', 'away', 19),
];
const game = (o: Partial<DigestGame> = {}): DigestGame => ({
  fixture_id: 1,
  home_team: 'Rockets',
  away_team: 'Lakers',
  home_team_id: 10,
  away_team_id: 20,
  home_score: 112,
  away_score: 105,
  status_short: 'FT',
  period: 4,
  kickoff_at: '2026-12-10T00:00:00Z',
  box_score: BOX,
  period_scores: { home: [30, 25, 27, 30], away: [28, 26, 24, 27] },
  ...o,
});

Deno.test('digest 1: digestWindow 06:05Z → TSİ günü 10 Ara, pencere 9 Ara 09:00Z – 10 Ara 09:00Z', () => {
  assertEquals(digestWindow(Date.UTC(2026, 11, 10, 6, 5)), {
    fromIso: '2026-12-09T09:00:00.000Z',
    toIso: '2026-12-10T09:00:00.000Z',
    dayKey: '2026-12-10',
  });
});

Deno.test('digest 2 (R-e): TSİ gece yarısı sınırı — 21:30Z (00:30 TSİ) aynı TSİ günü ve aynı pencere; 20:59Z önceki gün', () => {
  assertEquals(digestWindow(Date.UTC(2026, 11, 9, 21, 30)), {
    fromIso: '2026-12-09T09:00:00.000Z',
    toIso: '2026-12-10T09:00:00.000Z',
    dayKey: '2026-12-10',
  });
  // 20:59Z = 23:59 TSİ (9 Ara): UTC günü değil TSİ günü belirler
  assertEquals(digestWindow(Date.UTC(2026, 11, 9, 20, 59)), {
    fromIso: '2026-12-08T09:00:00.000Z',
    toIso: '2026-12-09T09:00:00.000Z',
    dayKey: '2026-12-09',
  });
  // 23:30Z: UTC günü 9 Ara, TSİ günü 10 Ara
  assertEquals(digestWindow(Date.UTC(2026, 11, 9, 23, 30)).dayKey, '2026-12-10');
  // Pencere her zaman 24 saat, uç 12:00 TSİ
  for (const h of [0, 5, 9, 12, 20, 21, 23]) {
    const w = digestWindow(Date.UTC(2026, 11, 9, h, 0));
    assertEquals(Date.parse(w.toIso) - Date.parse(w.fromIso), 24 * 3_600_000);
    assertEquals(new Date(w.toIso).getUTCHours(), 9);
  }
});

Deno.test('digest 3: digestPass dakikaya göre; gövde {pass:2} ezer; geçersiz yok sayılır', () => {
  assertEquals(digestPass(Date.UTC(2026, 11, 10, 6, 5)), 1);
  assertEquals(digestPass(Date.UTC(2026, 11, 10, 6, 35)), 2);
  assertEquals(digestPass(Date.UTC(2026, 11, 10, 6, 5), 2), 2);
  assertEquals(digestPass(Date.UTC(2026, 11, 10, 6, 35), 'x'), 2);
  assertEquals(digestPass(Date.UTC(2026, 11, 10, 6, 5), '2'), 1);
});

Deno.test('digest 4: scoreLine (UZ) yalnız period > 4; skor null → null; periodOf period_scores/status_detail', () => {
  assertEquals(scoreLine(game({ period: 5 })), 'Rockets 112-105 Lakers (UZ)');
  assertEquals(scoreLine(game()), 'Rockets 112-105 Lakers');
  assertEquals(scoreLine(game({ home_score: null })), null);
  assertEquals(periodOf({ period_scores: { home: [1, 2, 3, 4, 5], away: [1, 2, 3, 4, 5] } }), 5);
  assertEquals(periodOf({ period_scores: null, status_detail: 'Maç Sonu (UZ)' }), 5);
  assertEquals(periodOf({ period_scores: null, status_detail: 'Maç Sonu' }), null);
});

Deno.test('digest 5: topScorer kararlı; fga=0 → fgPct null; boş/null → null', () => {
  assertEquals(topScorer(BOX), { name: 'J. Smith', points: 31, fgPct: 52 });
  const tie = [line('Zed One', 'home', 20, { minutes: 30 }), line('Amy Two', 'away', 20, { minutes: 25 }), line('Bob Three', 'home', 20, { minutes: 25 })];
  assertEquals(topScorer(tie)?.name, 'A. Two');
  assertEquals(topScorer([line('No Shot', 'home', 2, { fga: 0, fgm: 0 })])?.fgPct, null);
  assertEquals(topScorer([]), null);
  assertEquals(topScorer(null), null);
});

Deno.test('digest 6: featuredLines aksan/büyük-küçük duyarsız, 0 dk yok, boş liste → []', () => {
  assertEquals(featuredLines([game()], ['alperen sengun']), ['A. Şengün: 24 sayı, 11 ribaund, 7 asist']);
  assertEquals(featuredLines([game()], ['ALPEREN ŞENGÜN']).length, 1);
  assertEquals(featuredLines([game()], ['Bench Guy']), []);
  assertEquals(featuredLines([game()], []), []);
});

Deno.test('digest 7: userGames ev ya da deplasman takımı', () => {
  const a = game({ fixture_id: 1, home_team_id: 10, away_team_id: 20 });
  const b = game({ fixture_id: 2, home_team_id: 30, away_team_id: 10, kickoff_at: '2026-12-09T23:00:00Z' });
  const c = game({ fixture_id: 3, home_team_id: 40, away_team_id: 50 });
  assertEquals(userGames([a, b, c], new Set([10])).map((g) => g.fixture_id), [2, 1]);
  assertEquals(userGames([a, b, c], new Set([99])), []);
});

Deno.test('digest 8: readyForPass(1) hepsi FT + box → liste; LIVE ya da box yok → null', () => {
  assertEquals(readyForPass([game()], 1)?.length, 1);
  assertEquals(readyForPass([game(), game({ fixture_id: 2, status_short: 'LIVE' })], 1), null);
  assertEquals(readyForPass([game({ box_score: null })], 1), null);
  assertEquals(readyForPass([game({ box_score: [] })], 1), null);
});

Deno.test('digest 9: readyForPass(2) FT olanlar; hiç FT yok → [] → buildDigest null', () => {
  assertEquals(readyForPass([game(), game({ fixture_id: 2, status_short: 'LIVE' })], 2)?.map((g) => g.fixture_id), [1]);
  const none = readyForPass([game({ status_short: 'LIVE' })], 2)!;
  assertEquals(none, []);
  assertEquals(buildDigest(none, []), null);
});

Deno.test('digest 10: 1 maç + box → en skorer ve FG%', () => {
  const d = buildDigest([game()], [])!;
  assertEquals(d.title, 'Gece ne oldu?');
  assertEquals(d.body, 'Rockets 112-105 Lakers. En skorer: J. Smith 31 sayı (FG% 52).');
});

Deno.test('digest 11: box yok → "Box score hazır olunca maç ekranında."; zaman vaadi yok', () => {
  const d = buildDigest([game({ box_score: null })], [])!;
  assert(d.body.includes('Box score hazır olunca maç ekranında.'));
  assert(!/\d{1,2}:\d{2}|dakika|saat/.test(d.body));
});

Deno.test('digest 12: 5 maç → gövde ≤ 178, " +N maç" ile biter', () => {
  const names = ['Golden State Warriors', 'Oklahoma City Thunder', 'Minnesota Timberwolves', 'Portland Trail Blazers', 'New Orleans Pelicans'];
  const gs = names.map((n, i) =>
    game({ fixture_id: i + 1, home_team: n, away_team: 'Philadelphia 76ers', kickoff_at: `2026-12-10T0${i}:00:00Z` })
  );
  const d = buildDigest(gs, [])!;
  assert(d.body.length <= BODY_MAX, `${d.body.length}`);
  assert(/ \+\d+ maç$/.test(d.body), d.body);
});

Deno.test('digest 13: push metni futbol terimi ve "canlı/anlık/hemen" içermez; AI metni yok', () => {
  for (const gs of [[game()], [game({ box_score: null })], [game(), game({ fixture_id: 2, period: 6 })]]) {
    const b = buildDigest(gs, ['Alperen Sengun'])!.body;
    assert(!hasFootballTerm(b), b);
    assert(!/canlı|anlık|hemen/i.test(b), b);
    assert(b.length <= BODY_MAX);
  }
  const two = buildDigest([game(), game({ fixture_id: 2, home_team: 'Celtics', away_team: 'Knicks', home_score: 98, away_score: 101 })], ['Alperen Sengun'])!;
  assertEquals(two.body, "Rockets 112-105 Lakers · Celtics 98-101 Knicks. Ayrıntı Box Score'da. · A. Şengün: 24 sayı, 11 ribaund, 7 asist.");
});

Deno.test('digest 14: primaryFixtureId en erken maç; fixtureIds tam liste', () => {
  const late = game({ fixture_id: 7, kickoff_at: '2026-12-10T03:00:00Z' });
  const early = game({ fixture_id: 9, kickoff_at: '2026-12-10T00:30:00Z' });
  const d = buildDigest([late, early], [])!;
  assertEquals(d.primaryFixtureId, 9);
  assertEquals(d.fixtureIds, [9, 7]);
});

Deno.test('digest 15: "Golden State" futbol bekçisine takılmaz', () => {
  const d = buildDigest([game({ home_team: 'Golden State Warriors' })], [])!;
  assert(!hasFootballTerm(d.body));
  assertEquals(validateRecap('Golden State Warriors, Lakers karşısında 112-105 kazandı.', game({ home_team: 'Golden State Warriors' })) !== null, true);
});

Deno.test('digest 16: recapInput yalnız maç verisi, kullanıcı alanı yok, < 1200 karakter', () => {
  const s = recapInput(game());
  assert(s.length < 1200, `${s.length}`);
  assert(!/user|uid|token|email/i.test(s));
  const o = JSON.parse(s);
  assertEquals(o.home_top.length, 2);
  assertEquals(o.away_top.length, 2);
  assertEquals(o.score, [112, 105]);
});

Deno.test('digest 17 (R-d): allowedNumbers skor, fark, toplam, çeyrek, devre toplamı, ilk 2 skorer, FG%', () => {
  const a = allowedNumbers(game());
  for (const n of [112, 105, 7, 217, 30, 25, 27, 28, 26, 24, 55, 57, 54, 51, 31, 8, 4, 24, 11, 7, 28, 9, 10, 52, 1, 2, 3]) assert(a.has(n), `${n}`);
  assert(!a.has(40));
  assert(allowedNumbers(game({ period: 6 })).has(2)); // iki uzatma
});

Deno.test('digest 18 (R-d): validateRecap girdide olmayan sayı → null; tire, yüzde, ondalık, devre toplamı', () => {
  const g = game();
  assertEquals(validateRecap('J. Smith 40 sayı attı.', g), null);
  assert(validateRecap('Rockets, Lakers karşısında 112-105 kazandı; Smith 31 sayıyla oynadı.', g));
  assert(validateRecap('Smith %52 isabet oranıyla 31 sayı buldu.', g));
  assert(validateRecap('Smith 52,4 isabetle 31 sayı buldu.', g));
  assert(validateRecap('Rockets ilk yarıyı 55-54 önde kapattı, 112-105 kazandı.', g));
  assertEquals(validateRecap('Rockets -7 farkla...', g)?.includes('7'), true); // işaretsiz \d+
  assertEquals(validateRecap('Rockets 113-105 kazandı.', g), null);
});

Deno.test('digest 19: futbol terimi ve yasaklı kelimeler → null', () => {
  const g = game();
  assertEquals(validateRecap('Rockets son çeyrekte gol üstüne gol attı.', g), null);
  assertEquals(validateRecap('Bahis oynayanlar için 112-105 sürpriz değil.', g), null);
  assertEquals(validateRecap('Oran düşüktü ama Rockets kazandı.', g), null);
  assertEquals(validateRecap('Rockets canlı yayında kazandı.', g), null);
});

Deno.test('digest 20: 300 karakter → null; kırpılır; boş → null', () => {
  const g = game();
  assertEquals(validateRecap('a'.repeat(300), g), null);
  assertEquals(validateRecap('   Rockets kazandı.  ', g), 'Rockets kazandı.');
  assertEquals(validateRecap('   ', g), null);
  assertEquals(validateRecap(null, g), null);
});

Deno.test('digest 21: fallbackRecap galip doğru, box yoksa skorer yok, bekçiden geçer', () => {
  assertEquals(fallbackRecap(game()), 'Rockets, Lakers karşısında 112-105 kazandı. En skorer J. Smith (31 sayı).');
  assertEquals(fallbackRecap(game({ home_score: 98, away_score: 101, box_score: null })), 'Lakers, Rockets karşısında 101-98 kazandı.');
  assertEquals(fallbackRecap(game({ period: 5, box_score: null })), 'Rockets, Lakers karşısında 112-105 kazandı (uzatmada).');
  assert(validateRecap(fallbackRecap(game()), game()));
});

Deno.test('digest 22: parseCap (0023 anlamı)', () => {
  assertEquals(parseCap(20, 5), 20);
  assertEquals(parseCap('abc', 5), 5);
  assertEquals(parseCap(null, 5), 5);
  assertEquals(parseCap(0, 5), 0);
  assertEquals(parseCap(-1, 5), 0);
  assertEquals(parseCap(7.9, 5), 7);
});

Deno.test('digest 23: RECAP_SCHEMA required recap; RECAP_SYSTEM "YALNIZ verilen sayılar" kuralı', () => {
  assertEquals(RECAP_SCHEMA.required, ['recap']);
  assert(RECAP_SYSTEM.includes('YALNIZ verilen sayılar'));
  assert(RECAP_SYSTEM.includes('Bahis'));
});

Deno.test('digest 24: send-nba-digest API istemcisini içe aktarmaz (0 API isteği); sahiplenme tercihten sonra (R-c)', async () => {
  const src = await Deno.readTextFile(new URL('../send-nba-digest/index.ts', import.meta.url));
  const imports = src.split('\n').filter((l) => /^\s*import\b|from '/.test(l)).join('\n');
  assert(!/nbaApi|footballApi|apiSports|nbaGet/.test(imports), imports);
  assert(!/v[12]\.(basketball|football)\.api-sports\.io/.test(src));
  // R-c: filterByPref + tokensByUser, claim_nba_digest'ten ÖNCE çağrılır
  const pref = src.indexOf("filterByPref(admin, 'nba_digest'");
  const tok = src.indexOf('tokensByUser(admin');
  const claim = src.indexOf("rpc('claim_nba_digest'");
  assert(pref > 0 && tok > pref && claim > tok, `${pref} ${tok} ${claim}`);
  // AI metni push'a girmez: push gövdesi yalnız buildDigest'ten
  assert(/body: d\.body/.test(src));
  assert(!/body:\s*recap/.test(src));
  // Döngü 15 bulgu 2: özetler push gönderiminden SONRA (waitUntil ya da sıralı)
  const del = src.indexOf('await deliver(admin, messages');
  const rec = src.indexOf('ensureRecaps(admin, games');
  assert(del > 0 && rec > del, `${del} ${rec}`);
  assert(src.includes('edgeRuntime.waitUntil(recapTask)'));
});
