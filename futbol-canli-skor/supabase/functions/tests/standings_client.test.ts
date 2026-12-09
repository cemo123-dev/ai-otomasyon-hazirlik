// src/lib/standings.ts (F10 istemci): maçın grubunu seçme, kısa görünüm, grup başlığı. Çalıştırma: npm run test:functions
import { assertEquals } from 'jsr:@std/assert@1';
import { groupLabel, pickStandingsTable, signed, type Standing, standingsLines } from '../../../src/lib/standings.ts';

const row = (rank: number, team_id: number, group_name = 'Süper Lig', season = 2026, updated_at = '2026-12-12T03:00:00Z'): Standing => ({
  league_id: 203,
  season,
  group_name,
  rank,
  team_id,
  team_name: `T${team_id}`,
  logo: null,
  points: 40 - rank,
  played: 15,
  win: 0,
  draw: 0,
  lose: 0,
  goals_for: 0,
  goals_against: 0,
  goal_diff: 0,
  form: null,
  description: null,
  updated_at,
});
const league = (n: number) => Array.from({ length: n }, (_, i) => row(i + 1, 100 + i + 1));

Deno.test('pickStandingsTable: tek grup sıralı; en yeni sezon; en yeni updated_at', () => {
  const rows = [row(2, 2, 'Süper Lig', 2026, '2026-12-12T03:05:00Z'), row(1, 1), row(1, 9, 'Süper Lig', 2025)];
  const t = pickStandingsTable(rows, 1, 2)!;
  assertEquals(t.season, 2026);
  assertEquals(t.rows.map((r) => r.team_id), [1, 2]);
  assertEquals(t.updatedAt, '2026-12-12T03:05:00Z');
});

Deno.test('pickStandingsTable: çok grup — ortak grup, yoksa ev sahibinin, yoksa deplasmanın; takım yoksa null', () => {
  const rows = [row(1, 1, 'Group A'), row(2, 2, 'Group A'), row(1, 3, 'Group B'), row(2, 4, 'Group B')];
  assertEquals(pickStandingsTable(rows, 3, 4)!.group, 'Group B');
  assertEquals(pickStandingsTable(rows, 1, 4)!.group, 'Group A');
  assertEquals(pickStandingsTable(rows, 99, 4)!.group, 'Group B');
  assertEquals(pickStandingsTable(rows, 98, 99), null);
  assertEquals(pickStandingsTable(rows, null, undefined), null);
  // Tek grupta takımlar tabloda olmasa da tablo gösterilir
  assertEquals(pickStandingsTable([row(1, 1)], 98, 99)!.rows.length, 1);
  assertEquals(pickStandingsTable([], 1, 2), null);
});

Deno.test('standingsLines: ≤ 10 satır ya da açık görünüm tam; vurgu yoksa tam', () => {
  assertEquals(standingsLines(league(10), [105], false).length, 10);
  assertEquals(standingsLines(league(18), [105], true).length, 18);
  assertEquals(standingsLines(league(18), [null, 999], false).length, 18);
});

Deno.test('standingsLines: kısa görünüm — 1. sıra + vurgulu takımların ±2 komşusu, aralar "…"', () => {
  // 18 takım; 6. (106) ve 8. (108) vurgulu → 1, (2 boşluk), 4-10, (8 boşluk)
  const l = standingsLines(league(18), [106, 108], false);
  const shape = l.map((x) => (x.kind === 'row' ? x.row.rank : `…${x.count}`));
  assertEquals(shape, [1, '…2', 4, 5, 6, 7, 8, 9, 10, '…8']);
  // Lider vurgulu, diğeri sonda
  const l2 = standingsLines(league(18), [101, 118], false).map((x) => (x.kind === 'row' ? x.row.rank : `…${x.count}`));
  assertEquals(l2, [1, 2, 3, '…12', 16, 17, 18]);
});

Deno.test('groupLabel ve signed', () => {
  assertEquals(groupLabel('Süper Lig', 'Süper Lig'), null);
  assertEquals(groupLabel('', 'Süper Lig'), null);
  assertEquals(groupLabel('Premier League', 'Premier League'), null);
  assertEquals(groupLabel('UEFA Champions League', 'UEFA Şampiyonlar Ligi'), null);
  assertEquals(groupLabel('Group C', 'Dünya Kupası Avrupa Elemeleri · Grup C'), 'Grup C');
  assertEquals(groupLabel('UEFA Nations League - League B Group 2', 'UEFA Uluslar Ligi · Lig B'), 'Grup 2');
  assertEquals(groupLabel('League B Group 2', 'UEFA Uluslar Ligi'), 'Lig B · Grup 2');
  assertEquals([signed(12), signed(0), signed(-3)], ['+12', '0', '−3']);
});
