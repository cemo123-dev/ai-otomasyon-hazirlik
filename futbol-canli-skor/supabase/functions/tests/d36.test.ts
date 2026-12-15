// Döngü 36: takvim P3-b (ertelendi / TBD / iptal notu), P3-c (sınır dolunca en eski eklenen düşer), T15-2 not
// parçaları; F15 kart görünümü (teamWeekView: kayan 7 gün, bayat, sıradaki maç, kimlikle eşleşme).
// Çalıştırma: npm run test:functions
import { assert, assertEquals } from 'jsr:@std/assert@1';
import {
  CALENDAR_ADDED_MAX,
  calendarChangedParts,
  calendarChangedText,
  calendarOrphanNote,
  parseCalendarAdded,
  recordCalendarAdd,
} from '../../../src/lib/calendar.ts';
import { rollingWeekRange, teamWeekNextLabel, teamWeekSummaryLabel, teamWeekView, type TeamWeekMatch } from '../../../src/lib/teamWeek.ts';

const NOW = Date.parse('2026-12-13T09:00:00Z'); // pazar 12:00 TSİ
const H = 3_600_000;
const D = 24 * H;
const iso = (t: number) => new Date(t).toISOString();
const cm = { fixture_id: 9007, status_short: 'NS', kickoff_at: iso(NOW + 3 * H), home_team: 'A', away_team: 'B' };

Deno.test('d36 P3-b: kayıtlı maç ertelendi / TBD / iptal → not; kayıt yoksa ya da NS/FT ise null', () => {
  const map = { '9007': { k: iso(NOW + H), a: NOW - H } };
  assertEquals(calendarOrphanNote(map, { ...cm, status_short: 'PST' }), { info: 'Maç ertelendi.', action: 'Takvimdeki kaydı sil.' });
  assertEquals(calendarOrphanNote(map, { ...cm, status_short: 'TBD' })?.info, 'Maç saati belirsiz.');
  assertEquals(calendarOrphanNote(map, { ...cm, status_short: 'CANC' })?.info, 'Maç iptal edildi.');
  assertEquals(calendarOrphanNote(map, { ...cm, status_short: 'NS' }), null);
  assertEquals(calendarOrphanNote(map, { ...cm, status_short: 'FT' }), null);
  // Döngü 37: ABD artık kapsamda (d37 testi)
  assertEquals(calendarOrphanNote({}, { ...cm, status_short: 'PST' }), null);
  assertEquals(calendarOrphanNote(map, { ...cm, status_short: 'PST', fixture_id: null }), null);
});

Deno.test('d36 P3-c: sınır doluyken uzak maç eklenince yeni kayıt kalır; en eski EKLENEN düşer; eski biçim önce düşer', () => {
  const full = Object.fromEntries(Array.from({ length: CALENDAR_ADDED_MAX }, (_, i) => [String(i + 1), { k: iso(NOW + (i + 1) * H), a: NOW - (i + 1) * 60_000 }]));
  const far = { ...cm, fixture_id: 5000, kickoff_at: iso(NOW + 60 * D) };
  const r = recordCalendarAdd(full, far, NOW);
  assertEquals(Object.keys(r).length, CALENDAR_ADDED_MAX);
  assertEquals(r['5000'], { k: far.kickoff_at, a: NOW }, 'uzak tarihli yeni kayıt tutulur');
  assert(!('100' in r), 'en eski eklenen (100) düştü');
  assert('1' in r && '99' in r);
  // Döngü 35 biçimli (a = 0) kayıtlar en önce düşer
  const legacy = parseCalendarAdded(JSON.stringify({ ...Object.fromEntries(Object.entries(full).slice(0, 99)), '777': iso(NOW + 2 * H) }));
  assertEquals(legacy['777'], { k: iso(NOW + 2 * H), a: 0 });
  const r2 = recordCalendarAdd(legacy, far, NOW);
  assert(!('777' in r2) && '5000' in r2 && Object.keys(r2).length === CALENDAR_ADDED_MAX);
  // aynı maç yeniden eklenince tek kayıt, ekleme anı güncel
  const r3 = recordCalendarAdd({ '9007': { k: iso(NOW + H), a: 1 } }, cm, NOW);
  assertEquals(r3, { '9007': { k: cm.kickoff_at, a: NOW } });
  // bozuk a → 0
  assertEquals(parseCalendarAdded('{"1":{"k":"2026-12-13T10:00:00Z","a":"x"},"2":{"k":"dün","a":5}}'), { '1': { k: '2026-12-13T10:00:00Z', a: 0 } });
});

Deno.test('d36 T15-2: not parçaları ve birleşik metin', () => {
  assertEquals(calendarChangedParts('2026-12-11T17:00:00Z'), { info: 'Takvimdeki kayıt eski saatte: 11 Aralık 20:00 (TSİ).', action: 'Yenisini ekle, eskisini sil.' });
  assertEquals(calendarChangedText('2026-12-11T17:00:00Z'), 'Takvimdeki kayıt eski saatte: 11 Aralık 20:00 (TSİ). Yenisini ekle, eskisini sil.');
});

const TID = 42;
const m = (id: number, ko: number, home: string, away: string, hs: number | null, as: number | null, st = 'FT', ids?: [number | null, number | null]): TeamWeekMatch => ({
  fixture_id: id, kickoff_at: iso(ko), home_team: home, away_team: away, home_score: hs, away_score: as, status_short: st,
  home_team_id: ids?.[0] ?? null, away_team_id: ids?.[1] ?? null, sport_type: 'football',
});
const team = { name: 'Olympique Riviera', id: TID };

Deno.test('d36 F15: kart görünümü — kayan 7 gün, sıradaki maç, kimlikle eşleşme (yerelleştirilmiş ad)', () => {
  assertEquals(rollingWeekRange(NOW), { fromMs: NOW - 7 * D, toMs: NOW });
  const rows = [
    m(1, NOW - 8 * D, 'Olympique Riviera', 'X', 9, 0, 'FT', [TID, 1]), // pencere dışı
    m(2, NOW - 6 * D, 'Olympique Riviera', 'Stade Armorique', 1, 3, 'FT', [TID, 2]),
    m(3, NOW - 2 * D, 'Massif', 'Riviera Olimpik', 0, 0, 'FT', [3, TID]), // ad farklı, kimlik aynı
    m(4, NOW + 3 * H, 'Olympique Riviera', 'Stade Armorique', null, null, 'NS', [TID, 2]),
    m(5, NOW + 5 * D, 'Y', 'Olympique Riviera', null, null, 'NS', [9, TID]),
    m(6, NOW - 3 * D, 'Olympique Riviera', 'Z', null, null, 'PST', [TID, 7]), // ertelendi: sayılmaz, bayat değil
  ];
  const v = teamWeekView(team, rows, NOW);
  assert(v.kind === 'ok');
  if (v.kind !== 'ok') return;
  assertEquals(v.week.items.map((i) => [i.fixture_id, i.result, i.home, i.opponent]), [[2, 'M', true, 'Stade Armorique'], [3, 'B', false, 'Massif']]);
  assertEquals(v.next, { fixture_id: 4, kickoff_at: iso(NOW + 3 * H), opponent: 'Stade Armorique', home: true });
  assertEquals(teamWeekSummaryLabel(v.week), 'Son 7 gün: 0 galibiyet, 1 beraberlik, 1 mağlubiyet. Atılan gol 1, yenilen 3.');
  assertEquals(teamWeekNextLabel(iso(NOW + 3 * H), NOW), 'Bugün 15:00');
  assertEquals(teamWeekNextLabel(iso(NOW + 1 * D), NOW), 'Yarın 12:00');
  assertEquals(teamWeekNextLabel(iso(NOW + 5 * D), NOW), 'Cum 18 Aralık 12:00');
  // 7 günden uzak sıradaki maç gösterilmez
  const v2 = teamWeekView(team, rows.filter((r) => r.fixture_id !== 4 && r.fixture_id !== 5).concat(m(8, NOW + 8 * D, 'Olympique Riviera', 'Q', null, null, 'NS', [TID, 8])), NOW);
  assert(v2.kind === 'ok' && v2.next === null);
});

Deno.test('d36 F15: bayat (≥ 3 sa önce başlamalıydı, NS/TBD; ya da skoru eksik biten) → stale; maç yok → hidden', () => {
  const ok = m(2, NOW - 2 * D, 'Olympique Riviera', 'S', 1, 0, 'FT', [TID, 2]);
  assertEquals(teamWeekView(team, [ok, m(3, NOW - 4 * H, 'Olympique Riviera', 'T', null, null, 'NS', [TID, 3])], NOW).kind, 'stale');
  assertEquals(teamWeekView(team, [ok, m(3, NOW - 2 * H, 'Olympique Riviera', 'T', null, null, 'NS', [TID, 3])], NOW).kind, 'ok', '3 sa dolmadı');
  assertEquals(teamWeekView(team, [ok, m(3, NOW - D, 'Olympique Riviera', 'T', null, null, 'TBD', [TID, 3])], NOW).kind, 'stale');
  assertEquals(teamWeekView(team, [ok, m(3, NOW - D, 'Olympique Riviera', 'T', 1, null, 'FT', [TID, 3])], NOW).kind, 'stale');
  assertEquals(teamWeekView(team, [m(4, NOW + 3 * H, 'Olympique Riviera', 'S', null, null, 'NS', [TID, 2])], NOW).kind, 'hidden', 'yalnız sıradaki maç kart açmaz');
  assertEquals(teamWeekView(team, [], NOW).kind, 'hidden');
  // başka takımın takılı maçı bu takımı bayat yapmaz
  assertEquals(teamWeekView(team, [ok, m(9, NOW - D, 'A', 'B', null, null, 'NS', [1, 2])], NOW).kind, 'ok');
});
