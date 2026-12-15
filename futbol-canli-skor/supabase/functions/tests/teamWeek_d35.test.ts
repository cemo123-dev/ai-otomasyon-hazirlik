// F15 "Takımının haftası" iskeleti (Döngü 35): src/lib/teamWeek.ts saf fonksiyonları, mock veriyle. UI yok.
// Çalıştırma: npm run test:functions
import { assert, assertEquals } from 'jsr:@std/assert@1';
import {
  buildTeamWeek,
  isTeamWeekDay,
  type TeamWeekMatch,
  teamWeekLabel,
  teamWeekRange,
  teamWeekShareText,
} from '../../../src/lib/teamWeek.ts';

const FRI = Date.parse('2026-12-11T12:00:00Z'); // cuma
const MON_EARLY = Date.parse('2026-12-06T21:30:00Z'); // pazartesi 00:30 TSİ
const SUN_LATE = Date.parse('2026-12-06T20:30:00Z'); // pazar 23:30 TSİ

const m = (id: number, ko: string, home: string, away: string, hs: number | null, as: number | null, st = 'FT', sport = 'football'): TeamWeekMatch => ({
  fixture_id: id, kickoff_at: ko, home_team: home, away_team: away, home_score: hs, away_score: as, status_short: st, sport_type: sport,
});

Deno.test('d35 F15: hafta aralığı — son geçmiş pazartesi 00:00 TSİ, 7 gün; pazartesi günü', () => {
  assertEquals(teamWeekRange(FRI), { fromMs: Date.parse('2026-11-29T21:00:00Z'), toMs: Date.parse('2026-12-06T21:00:00Z') });
  assertEquals(teamWeekRange(MON_EARLY), teamWeekRange(FRI), 'pazartesi 00:30 TSİ: biten hafta');
  assertEquals(teamWeekRange(SUN_LATE).toMs, Date.parse('2026-11-29T21:00:00Z'), 'pazar gecesi: hafta henüz bitmedi');
  assert(isTeamWeekDay(MON_EARLY));
  assert(!isTeamWeekDay(SUN_LATE));
  assert(!isTeamWeekDay(FRI));
  assertEquals(teamWeekLabel(teamWeekRange(FRI)), '30 Kasım – 6 Aralık');
  assertEquals(teamWeekLabel(teamWeekRange(Date.parse('2026-12-17T12:00:00Z'))), '7–13 Aralık');
});

const week = [
  m(1, '2026-12-01T17:00:00Z', 'Galatasaray', 'Fenerbahçe', 2, 1),
  m(2, '2026-12-04T17:00:00Z', 'Beşiktaş', 'Galatasaray', 1, 1),
  m(3, '2026-12-06T18:00:00Z', 'Galatasaray', 'Trabzonspor', 0, 2),
  m(4, '2026-11-29T20:59:00Z', 'Galatasaray', 'X', 5, 0), // aralık öncesi
  m(5, '2026-12-06T21:00:00Z', 'Galatasaray', 'Y', 5, 0), // aralık sonrası (bu hafta)
  m(6, '2026-12-03T17:00:00Z', 'Galatasaray', 'Z', null, null, 'PST'), // ertelendi: sayılmaz
  m(7, '2026-12-02T17:00:00Z', 'Fenerbahçe', 'Sivasspor', 3, 0),
];

Deno.test('d35 F15: futbol — sonuçlar, G/B/M, gol, en yüksek puan; ad eşleşmesi büyük/küçük harf duyarsız', () => {
  const players = [
    { fixture_id: 1, team: 'Galatasaray', name: 'Oyuncu A', rating: 7.9 },
    { fixture_id: 3, team: 'Galatasaray', name: 'Oyuncu B', rating: 8.4 },
    { fixture_id: 1, team: 'Fenerbahçe', name: 'Rakip C', rating: 9.1 }, // rakip sayılmaz
    { fixture_id: 4, team: 'Galatasaray', name: 'Eski D', rating: 9.9 }, // hafta dışı
    { fixture_id: 2, team: 'Galatasaray', name: 'Puansız', rating: null },
  ];
  const w = buildTeamWeek(' galatasaray ', week, FRI, players)!;
  assert(w);
  assertEquals(w.team, 'galatasaray');
  assertEquals(w.sport, 'football');
  assertEquals(w.items.map((i) => [i.fixture_id, i.result, i.gf, i.ga, i.home, i.opponent]), [
    [1, 'G', 2, 1, true, 'Fenerbahçe'],
    [2, 'B', 1, 1, false, 'Beşiktaş'],
    [3, 'M', 0, 2, true, 'Trabzonspor'],
  ]);
  assertEquals(w.record, { g: 1, b: 1, m: 1 });
  assertEquals([w.goalsFor, w.goalsAgainst], [3, 4]);
  assertEquals(w.best, { name: 'Oyuncu B', value: 8.4, label: 'Haftanın en yüksek puanı' });
  const text = teamWeekShareText({ ...w, team: 'Galatasaray' });
  assertEquals(text.split('\n')[0], 'Galatasaray — haftası (30 Kasım – 6 Aralık): 1G 1B 1M');
  assert(text.includes('B Beşiktaş 1-1 Galatasaray'));
  assert(text.includes('Haftanın en yüksek puanı: Oyuncu B (8.4)'));
  assert(!/oyuncusu|sezon|wrapped/i.test(text), 'yasaklı ifade yok');
});

Deno.test('d35 F15: boş / eksik hafta → kart yok; oyuncu verisi yoksa best null', () => {
  assertEquals(buildTeamWeek('Kasımpaşa', week, FRI), null, 'maçı olmayan takım');
  assertEquals(buildTeamWeek('Galatasaray', [m(6, '2026-12-03T17:00:00Z', 'Galatasaray', 'Z', null, null, 'PST')], FRI), null, 'yalnız ertelenen');
  assertEquals(buildTeamWeek('Galatasaray', [...week, m(8, '2026-12-05T17:00:00Z', 'Galatasaray', 'W', null, 1)], FRI), null, 'skoru eksik biten maç');
  assertEquals(buildTeamWeek('Fenerbahçe', week, FRI)?.best, null);
});

Deno.test('d35 F15: NBA — galibiyet/mağlubiyet, haftalık toplam sayıda en skorer', () => {
  const nba = [
    m(11, '2026-12-02T01:00:00Z', 'Capital Monarchs', 'Pacific Surfers', 110, 102, 'FT', 'nba'),
    m(12, '2026-12-04T01:00:00Z', 'Harbor Kings', 'Capital Monarchs', 99, 95, 'AET', 'nba'),
  ];
  const players = [
    { fixture_id: 11, team: 'Capital Monarchs', name: 'P1', points: 30 },
    { fixture_id: 12, team: 'Capital Monarchs', name: 'P1', points: 10 },
    { fixture_id: 11, team: 'Capital Monarchs', name: 'P2', points: 22 },
    { fixture_id: 12, team: 'Capital Monarchs', name: 'P2', points: 25 },
  ];
  const w = buildTeamWeek('Capital Monarchs', nba, FRI, players)!;
  assertEquals(w.sport, 'nba');
  assertEquals(w.record, { g: 1, b: 0, m: 1 });
  assertEquals(w.best, { name: 'P2', value: 47, label: 'Haftanın en skoreri' });
  assertEquals(teamWeekShareText(w).split('\n')[0], 'Capital Monarchs — haftası (30 Kasım – 6 Aralık): 1 galibiyet, 1 mağlubiyet');
});
