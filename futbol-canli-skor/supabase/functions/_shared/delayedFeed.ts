import type { FeedMatch } from './feedTypes.ts';

// Intersection of football-data.org/coverage (free tier) and apiFootball.LEAGUES.
const leagues = new Map<string, number>([
  ['WC', 1], ['CL', 2], ['EC', 4], ['PL', 39],
  ['FL1', 61], ['BL1', 78], ['SA', 135], ['PD', 140],
]);

const day = (date: Date) => date.toISOString().slice(0, 10);
const validScore = (n: unknown): n is number =>
  typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;

// Both input UTC calendar days are included.
export async function delayedFeed(from: Date, to: Date, key: string): Promise<FeedMatch[]> {
  if (!key.trim()) return [];
  try {
    const first = day(from), last = day(to);
    if (first > last) return [];
    const url = new URL('https://api.football-data.org/v4/matches');
    url.searchParams.set('competitions', [...leagues.keys()].join(','));
    url.searchParams.set('dateFrom', first);
    url.searchParams.set('dateTo', day(new Date(to.getTime() + 86400000)));
    const response = await fetch(url, {
      headers: { 'X-Auth-Token': key.trim() },
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) return [];
    const matches = (await response.json())?.matches;
    if (!Array.isArray(matches)) return [];
    const result: FeedMatch[] = [];
    for (const m of matches) {
      const league = leagues.get(m?.competition?.code);
      if (!league || !Number.isSafeInteger(m.id) || m.id <= 0) continue;
      const finished = m.status === 'FINISHED';
      if (!finished && m.status !== 'TIMED' && m.status !== 'SCHEDULED') continue;
      const home = m.homeTeam?.name, away = m.awayTeam?.name;
      if (typeof home !== 'string' || !home.trim() || typeof away !== 'string' || !away.trim()) continue;
      if (typeof m.utcDate !== 'string' || !Number.isFinite(Date.parse(m.utcDate))) continue;
      const kickoff = new Date(m.utcDate).toISOString();
      if (kickoff.slice(0, 10) < first || kickoff.slice(0, 10) > last) continue;
      const score = m.score?.fullTime;
      if (finished && (!validScore(score?.home) || !validScore(score?.away))) continue;
      result.push({
        source: 'football-data', id: String(m.id), league, home: home.trim(), away: away.trim(),
        kickoff, status: finished ? 'FT' : 'NS',
        homeScore: finished ? score.home : null, awayScore: finished ? score.away : null,
      });
    }
    return result;
  } catch {
    // Optional feed: never propagate request details or credentials.
    return [];
  }
}
