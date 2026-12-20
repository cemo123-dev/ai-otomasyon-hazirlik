import { assertEquals, assertStrictEquals } from 'jsr:@std/assert@1';
import { filterTeams } from '../../../src/lib/search.ts';
const teams = [
  { team_name: 'Türkiye', league: 'Uluslar Ligi' },
  { team_name: 'İstanbul Gücü', league: 'Süper Lig' },
  { team_name: 'Bayern München', league: 'Bundesliga' },
];
Deno.test('D45: takım ve lig sözcükleri sırasız, aksansız ve büyük harfle aranır', () => {
  assertEquals(filterTeams(teams, 'turkiye'), [teams[0]]);
  assertEquals(filterTeams(teams, 'SUPER gucu ISTANBUL'), [teams[1]]);
  assertEquals(filterTeams(teams, 'munchen'), [teams[2]]);
  assertEquals(filterTeams(teams, 'turkiye super'), []);
});
Deno.test('D45: boş sorgu sıralamayı ve liste referansını korur', () => {
  assertStrictEquals(filterTeams(teams, '  '), teams);
});
