import { assertEquals } from 'jsr:@std/assert@1';
import { assessFreshness, shouldShow } from '../../../src/lib/freshness.ts';

const now = Date.parse('2026-12-20T15:00Z');
const old = '2026-12-20T13:00:00Z';
const primary = { status_short: '1H', kickoff_at: old, updated_at: old };
const backup = { ...primary, status_short: 'FT', updated_at: new Date(now).toISOString(), backup_source: 'openfootball' };

Deno.test('D44: yedek veri ana kaynağın son kontrol saatini değiştirmez', () => {
  const state = assessFreshness([primary, backup], now, false);
  assertEquals(state, { stale: true, lastSyncMs: Date.parse(old), staleCount: 1 });
  assertEquals(shouldShow(state, Date.parse(old)), false);
});
Deno.test('D44: tek başına yedek kayıt canlı kaynak kontrolü sayılmaz', () => {
  assertEquals(assessFreshness([backup], now, true).lastSyncMs, null);
});
