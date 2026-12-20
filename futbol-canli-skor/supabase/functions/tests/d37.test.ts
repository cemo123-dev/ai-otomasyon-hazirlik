// Döngü 37: N4 liste araması (src/lib/search.ts), F15 kart düzeltmeleri (PEN, satır sınırı, taraf başına kimlik /
// ad eşleşmesi, metinler), takvim notu kapsamı (ABD / AWD / WO, saatinde başlamayan NS). Çalıştırma: npm run test:functions
import { assert, assertEquals } from 'jsr:@std/assert@1';
import { filterSections, foldSearch, matchesSearch, SEARCH_MAX_LEN, searchTokens } from '../../../src/lib/search.ts';
import {
  buildTeamWeek,
  teamWeekGoalsText,
  teamWeekRecordText,
  teamWeekResultLabel,
  teamWeekResultWord,
  teamWeekRowLimit,
  teamWeekShareText,
  teamWeekView,
  type TeamWeekMatch,
} from '../../../src/lib/teamWeek.ts';
import { CALENDAR_NS_LATE_MS, calendarOrphanNote } from '../../../src/lib/calendar.ts';

Deno.test('d37 N4: Türkçe karakter duyarsız katlama', () => {
  assertEquals(foldSearch('Boğaziçi SK'), 'bogazici sk');
  assertEquals(foldSearch('İSKOÇYA'), 'iskocya');
  assertEquals(foldSearch('IŞIK Ğ Ü Ö Ç'), 'isik g u o c');
  assertEquals(foldSearch('Atlético  Madrid!'), 'atletico madrid');
  assertEquals(foldSearch('Gießen Ærø Łódź'), 'giessen aero lodz'); // Döngü 38: ß → ss
  assertEquals(foldSearch('  '), '');
  assertEquals(searchTokens('  ege   YILDIZI '), ['ege', 'yildizi']);
  assertEquals(searchTokens('x'.repeat(60)).join('').length, SEARCH_MAX_LEN);
});

const m = (home: string, away: string, league: string, country: string | null = null) => ({ home_team: home, away_team: away, league_name: league, league_country: country });

Deno.test('d37 N4: eşleşme — takım, lig, ülke; tüm sözcükler; boş sorgu her şey', () => {
  const a = m('Anadolu Gücü', 'Karadeniz FK', 'Süper Lig', 'Türkiye');
  assert(matchesSearch(a, searchTokens('anadolu')));
  assert(matchesSearch(a, searchTokens('GUCU')));
  assert(matchesSearch(a, searchTokens('super lig')));
  assert(matchesSearch(a, searchTokens('turkiye karadeniz')));
  assert(!matchesSearch(a, searchTokens('anadolu ege')));
  assert(matchesSearch(a, searchTokens('')));
  assert(matchesSearch(a, []));
});

Deno.test('d37 N4: filterSections — boş bölüm düşer, sorgu boşsa aynı dizi', () => {
  const sections = [
    { league_name: 'Süper Lig', data: [m('Anadolu Gücü', 'Karadeniz FK', 'Süper Lig'), m('Boğaziçi SK', 'Ege Yıldızı', 'Süper Lig')] },
    { league_name: 'Elemeler', data: [m('Türkiye', 'İskoçya', 'Elemeler')] },
  ];
  assert(filterSections(sections, '  ') === sections);
  const r = filterSections(sections, 'ege');
  assertEquals(r.length, 1);
  assertEquals(r[0].data.map((x) => x.home_team), ['Boğaziçi SK']);
  assertEquals(r[0].league_name, 'Süper Lig');
  assertEquals(filterSections(sections, 'iskocya').map((s) => s.league_name), ['Elemeler']);
  assertEquals(filterSections(sections, 'zzz'), []);
});

const NOW = Date.parse('2026-12-13T09:00:00Z');
const H = 3_600_000;
const D = 24 * H;
const iso = (t: number) => new Date(t).toISOString();
const row = (id: number, ko: number, home: string, away: string, hs: number | null, as: number | null, st = 'FT', ids: [number | null, number | null] = [null, null]): TeamWeekMatch => ({
  fixture_id: id, kickoff_at: iso(ko), home_team: home, away_team: away, home_score: hs, away_score: as, status_short: st,
  home_team_id: ids[0], away_team_id: ids[1], sport_type: 'football',
});

Deno.test('d37 F15: PEN — kazanan veride yok → "B (pen.)", a11y belirsizliği söyler, paylaşım metninde de', () => {
  const w = buildTeamWeek({ name: 'A', id: 1 }, [row(1, NOW - 2 * D, 'A', 'B', 1, 1, 'PEN', [1, 2]), row(2, NOW - 3 * D, 'C', 'A', 0, 2, 'FT', [3, 1])], NOW, [], { fromMs: NOW - 7 * D, toMs: NOW })!;
  const pen = w.items.find((i) => i.fixture_id === 1)!;
  assertEquals([pen.result, pen.pen], ['B', true]);
  assertEquals(teamWeekResultLabel(pen), 'B (pen.)');
  assertEquals(teamWeekResultWord(pen), 'penaltılarla bitti, kazanan bilgisi yok');
  const ft = w.items.find((i) => i.fixture_id === 2)!;
  assertEquals([teamWeekResultLabel(ft), teamWeekResultWord(ft)], ['G', 'galibiyet']);
  assert(teamWeekShareText(w).includes('B (pen.) A 1-1 B'));
  // skor farklı PEN (veri böyle gelirse) → G/M + (pen.)
  assertEquals(teamWeekResultLabel({ result: 'G', pen: true }), 'G (pen.)');
});

Deno.test('d37/d38 F15: kimlikli takım yalnız kimlikle eşleşir (Döngü 38); kimliksiz referans adla', () => {
  const team = { name: 'Olympique Riviera', id: 42 };
  const rows = [
    row(1, NOW - 2 * D, 'Olympique Riviera', 'X', 2, 0, 'FT', [null, 7]), // kimlik yok → kimlikli takımla eşleşmez
    row(2, NOW - 3 * D, 'Y', 'olympique riviera', 1, 1, 'FT', [8, null]),
    row(3, NOW - 4 * D, 'Olympique Riviera', 'Z', 0, 1, 'FT', [99, 9]), // aynı ad, başka kimlik → başka takım
    row(4, NOW - 5 * D, 'Riviera Olimpik', 'W', 3, 3, 'FT', [42, 5]), // ad farklı, kimlik aynı
  ];
  const v = teamWeekView(team, rows, NOW);
  assert(v.kind === 'ok');
  if (v.kind === 'ok') assertEquals(v.week.items.map((i) => [i.fixture_id, i.home]), [[4, true]]);
  const byName = teamWeekView('Olympique Riviera', rows, NOW);
  assert(byName.kind === 'ok');
  if (byName.kind === 'ok') assertEquals(byName.week.items.map((i) => i.fixture_id), [3, 2, 1]);
});

Deno.test('d37 F15: satır sınırı ve metinler', () => {
  assertEquals([teamWeekRowLimit(0), teamWeekRowLimit(1), teamWeekRowLimit(3), teamWeekRowLimit(4), teamWeekRowLimit(10), teamWeekRowLimit(25)], [40, 40, 40, 48, 120, 240]);
  assertEquals(teamWeekGoalsText({ goalsFor: 3, goalsAgainst: 4 }), 'Attı 3 · Yedi 4');
  assertEquals(teamWeekRecordText({ sport: 'football', record: { g: 1, b: 1, m: 1 } }), '1G 1B 1M');
  assertEquals(teamWeekRecordText({ sport: 'nba', record: { g: 2, b: 0, m: 1 } }), '2G 1M');
});

Deno.test('d37 takvim: ABD / AWD / WO notu; saatinde başlamayan NS (NBA ertelemesi) ≥ 3 sa → "ertelenmiş olabilir"', () => {
  const map = { '5': { k: iso(NOW - 5 * H), a: NOW - D } };
  const c = { fixture_id: 5, status_short: 'NS', kickoff_at: iso(NOW - 5 * H), home_team: 'A', away_team: 'B', sport_type: 'nba' };
  assertEquals(calendarOrphanNote(map, { ...c, status_short: 'ABD' })?.info, 'Maç yarıda kaldı.');
  assertEquals(calendarOrphanNote(map, { ...c, status_short: 'AWD' })?.info, 'Maç hükmen sonuçlandı.');
  assertEquals(calendarOrphanNote(map, { ...c, status_short: 'WO' })?.info, 'Maç hükmen sonuçlandı.');
  assertEquals(calendarOrphanNote(map, c, NOW), { info: 'Maç saatinde başlamadı, ertelenmiş olabilir.', action: 'Takvimdeki kaydı kontrol et.' });
  assertEquals(calendarOrphanNote(map, { ...c, kickoff_at: iso(NOW - CALENDAR_NS_LATE_MS + 60_000) }, NOW), null, '3 sa dolmadı');
  assertEquals(calendarOrphanNote(map, c), null, 'nowMs yoksa yalnız durum kodu');
  assertEquals(calendarOrphanNote({}, c, NOW), null, 'kayıt yok');
});
