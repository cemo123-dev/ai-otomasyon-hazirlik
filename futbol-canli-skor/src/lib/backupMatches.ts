type BackupRow = {
  backup_source?: string;
  kickoff_at: string;
  league_id?: number | null;
  status_short: string;
  updated_at?: string | null;
};

// Apply after Realtime merges too. A league/day has one owner, even when providers spell names differently.
export function visibleMatches<T extends BackupRow>(rows: Map<number,T>, now: number) {
  if (![...rows.values()].some(m => m.backup_source)) return rows;
  const group = (m:T) => m.league_id + ':' + Math.floor((Date.parse(m.kickoff_at) + 10800000) / 86400000);
  const primary = new Set([...rows.values()].filter(m => !m.backup_source).map(group));
  return new Map([...rows].filter(([,m]) => !m.backup_source || (
    !primary.has(group(m)) && Date.parse(m.updated_at ?? '') > now - 36 * 3600000 &&
    (m.status_short === 'FT' || (m.status_short === 'LIVE'
      ? m.backup_source === 'balldontlie' && Date.parse(m.updated_at ?? '') > now - 12 * 60000
      : Date.parse(m.kickoff_at) > now))
  )));
}
