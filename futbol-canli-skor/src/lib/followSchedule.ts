type Fixture = {
  fixture_id: number;
  sport_type: string;
  home_team_id?: number | null;
  away_team_id?: number | null;
};
type Selection = { fixtures: ReadonlySet<number>; teams: ReadonlySet<string> };

export function followsMatch(m: Fixture, selection?: Selection) {
  return !!selection && (selection.fixtures.has(m.fixture_id) ||
    (m.home_team_id != null && selection.teams.has(`${m.sport_type}:${m.home_team_id}`)) ||
    (m.away_team_id != null && selection.teams.has(`${m.sport_type}:${m.away_team_id}`)));
}

// Only consider fixtures the day strip can actually display.
export function nearestFollow<T extends Fixture & {
  kickoff_at: string; status_short: string; backup_source?: string;
}, D extends number>(
  rows: Iterable<T>, selection: Selection, days: Map<string, D>,
  dayOf: (iso: string) => string, now: number,
) {
  let next: { match: T; day: D; at: number } | null = null;
  for (const match of rows) {
    if (match.status_short !== 'NS' || match.backup_source || !followsMatch(match, selection)) continue;
    const at = Date.parse(match.kickoff_at);
    if (!Number.isFinite(at) || at <= now || (next && next.at <= at)) continue;
    const day = days.get(dayOf(match.kickoff_at));
    if (day !== undefined) next = { match, day, at };
  }
  return next;
}
