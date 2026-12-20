import { admin } from './supabaseAdmin.ts';
import { ballDontLie, type NbaBackup } from './ballDontLie.ts';
import { preservesResults, trDay } from './feedSelection.ts';

// Uses only the alternate provider. Never touches matches, the primary heartbeat,
// push notifications, AI jobs or API-Sports request counters.
export async function syncNbaBackup() {
  const key = Deno.env.get('BALLDONTLIE_API_KEY')?.trim();
  if (!key) return 'disabled';
  const { data: claimed, error } = await admin.rpc('claim_nba_backup');
  if (error) return 'claim_failed';
  if (!claimed) return 'throttled';
  const now = new Date();
  const rows = await ballDontLie(key, now);
  if (!rows.length) return 'empty';
  const groups = new Map<string, NbaBackup[]>();
  for (const row of rows) {
    const day = trDay(Date.parse(row.kickoff_at));
    const group = groups.get(day) ?? [];
    group.push(row);
    groups.set(day, group);
  }
  const { data: old, error: readError } = await admin.from('nba_backup')
    .select('match_day,fixtures,fetched_at').in('match_day', [...groups.keys()]);
  if (readError) return 'read_failed';
  const updates = [];
  for (const [match_day, fixtures] of groups) {
    const prior = old?.find(s => s.match_day === match_day);
    if (prior && (Date.parse(prior.fetched_at) >= now.getTime() ||
      !preservesResults(prior.fixtures, fixtures))) continue;
    updates.push({ match_day, fixtures, fetched_at: now.toISOString() });
  }
  if (!updates.length) return 'preserved';
  const result = await admin.from('nba_backup').upsert(updates);
  return result.error ? 'write_failed' : 'updated';
}
