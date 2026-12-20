// Döngü 40: N6 lig sabitle / gizle (src/lib/leaguePrefs.ts). Çalıştırma: npm run test:functions
import { assert, assertEquals, assertStrictEquals } from 'jsr:@std/assert@1';
import {
  applyLeaguePrefs,
  EMPTY_LEAGUE_PREFS,
  hideLeague,
  LEAGUE_PREFS_MAX,
  leagueId,
  parseLeaguePrefs,
  togglePin,
  unhideLeague,
} from '../../../src/lib/leaguePrefs.ts';

type M = { id: number };
const g = (name: string, country: string | null, ids: number[]) => ({ league_name: name, league_country: country, data: ids.map((id) => ({ id })) });
const groups = [g('Süper Lig', 'Türkiye', [1, 2]), g('Premier League', 'England', [3]), g('Serie A', 'Italy', [4, 5])];
const ref = (name: string, country: string | null) => ({ id: leagueId('football', country, name), name, country });
const none = (_: M) => false;

Deno.test('tercih yoksa liste birebir aynı (aynı dizi)', () => {
  const r = applyLeaguePrefs(groups, EMPTY_LEAGUE_PREFS, 'football', none);
  assertStrictEquals(r.groups, groups);
  assertEquals(r.hiddenCount, 0);
});

Deno.test('sabitlenenler en üstte, sabitleme sırasıyla; diğerleri varsayılan sırada', () => {
  let p = togglePin(EMPTY_LEAGUE_PREFS, ref('Serie A', 'Italy'));
  p = togglePin(p, ref('Premier League', 'England'));
  const r = applyLeaguePrefs(groups, p, 'football', none);
  assertEquals(r.groups.map((x) => x.league_name), ['Serie A', 'Premier League', 'Süper Lig']);
  assert(r.groups[0].pinned && r.groups[1].pinned && !r.groups[2].pinned);
  // ikinci kez → sabitlik kalkar
  p = togglePin(p, ref('Serie A', 'Italy'));
  assertEquals(applyLeaguePrefs(groups, p, 'football', none).groups.map((x) => x.league_name), ['Premier League', 'Süper Lig', 'Serie A']);
});

Deno.test('gizli lig düşer; takip edilen maçı varsa yalnız o maçla "gizli lig" olarak kalır', () => {
  const p = hideLeague(hideLeague(EMPTY_LEAGUE_PREFS, ref('Süper Lig', 'Türkiye')), ref('Serie A', 'Italy'));
  const r = applyLeaguePrefs(groups, p, 'football', (m: M) => m.id === 5);
  assertEquals(r.groups.map((x) => [x.league_name, x.data.map((m) => m.id), !!x.hiddenLeague]), [
    ['Premier League', [3], false],
    ['Serie A', [5], true],
  ]);
  assertEquals(r.hiddenCount, 1);
});

Deno.test('arama gizli ligleri de (tüm maçlarıyla) döndürür, etiketli', () => {
  const p = hideLeague(EMPTY_LEAGUE_PREFS, ref('Süper Lig', 'Türkiye'));
  const r = applyLeaguePrefs(groups, p, 'football', none, true);
  const sl = r.groups.find((x) => x.league_name === 'Süper Lig');
  assertEquals(sl?.data.map((m) => m.id), [1, 2]);
  assert(sl?.hiddenLeague);
  assertEquals(r.hiddenCount, 0);
});

Deno.test('sabit ↔ gizli birbirini kaldırır; geri alma; spor ayrımı', () => {
  let p = togglePin(EMPTY_LEAGUE_PREFS, ref('Serie A', 'Italy'));
  p = hideLeague(p, ref('Serie A', 'Italy'));
  assertEquals([p.pinned.length, p.hidden.length], [0, 1]);
  p = togglePin(p, ref('Serie A', 'Italy'));
  assertEquals([p.pinned.length, p.hidden.length], [1, 0]);
  p = unhideLeague(hideLeague(EMPTY_LEAGUE_PREFS, ref('Serie A', 'Italy')), ref('Serie A', 'Italy').id);
  assertEquals(p.hidden.length, 0);
  // NBA'de aynı adlı grup etkilenmez
  const q = hideLeague(EMPTY_LEAGUE_PREFS, ref('Serie A', 'Italy'));
  assertEquals(applyLeaguePrefs(groups, q, 'nba', none).groups.length, 3);
});

Deno.test('okuma: bozuk / eksik veri boş tercih; alanlar temizlenir; üst sınır', () => {
  assertEquals(parseLeaguePrefs(null), EMPTY_LEAGUE_PREFS);
  assertEquals(parseLeaguePrefs('{bozuk'), EMPTY_LEAGUE_PREFS);
  assertEquals(parseLeaguePrefs('{"pinned":[{"id":1}],"hidden":[{"id":"x","name":"X","country":5}]}'), { pinned: [], hidden: [{ id: 'x', name: 'X', country: null }] });
  const many = { pinned: [], hidden: Array.from({ length: LEAGUE_PREFS_MAX + 5 }, (_, i) => ({ id: `i${i}`, name: `L${i}`, country: null })) };
  assertEquals(parseLeaguePrefs(JSON.stringify(many)).hidden.length, LEAGUE_PREFS_MAX);
});
