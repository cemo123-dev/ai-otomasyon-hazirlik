import { assertEquals } from 'jsr:@std/assert@1';
import { visibleMatches } from '../../../src/lib/backupMatches.ts';
const now = Date.parse('2026-12-20T05:00:00Z');
const row = {
  league_id: null, kickoff_at: '2026-12-20T03:00Z', status_short: 'LIVE',
  backup_source: 'balldontlie', updated_at: new Date(now - 11 * 60000).toISOString(),
};
Deno.test('D47: NBA yedeği 12 dakika sonra canlı listeden düşer', () => {
  const rows = new Map([[-1, row]]);
  assertEquals(visibleMatches(rows, now).size, 1);
  assertEquals(visibleMatches(rows, now + 60000).size, 0);
  assertEquals(visibleMatches(new Map([[-1, { ...row, status_short: 'FT' }]]), now + 60000).size, 1);
});
Deno.test('D47: NBA ana akışı döndüğünde aynı günün yedeği gizlenir', () => {
  const rows = new Map([[10, { ...row, backup_source: '' }], [-1, row]]);
  assertEquals([...visibleMatches(rows, now).keys()], [10]);
});
