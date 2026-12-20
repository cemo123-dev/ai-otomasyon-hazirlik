import { preservesResults, selectFeeds } from "../_shared/feedSelection.ts";
import type { FeedMatch } from "../_shared/feedTypes.ts";
import { visibleMatches } from "../../../src/lib/backupMatches.ts";
const now = Date.parse("2026-12-20T10:00Z");
const m: FeedMatch = {
  source: "openfootball",
  id: "a",
  league: 78,
  home: "A",
  away: "B",
  kickoff: "2026-12-19T21:30Z",
  status: "FT",
  homeScore: 0,
  awayScore: 1,
};
Deno.test("one feed per Istanbul league-day, completed result beats provisional fixture", () => {
  const pending: FeedMatch = {
    ...m,
    source: "football-data",
    status: "TBD",
    homeScore: null,
    awayScore: null,
  };
  const batches = selectFeeds([pending, m], now);
  if (batches.length !== 1 || batches[0].length !== 1 || batches[0][0] !== m) {
    throw Error("duplicate");
  }
});
Deno.test("reject corrupt, ambiguous and out-of-window rows", () => {
  if (
    selectFeeds([m, m], now).length ||
    selectFeeds([{ ...m, homeScore: -1 }, { ...m, kickoff: "2026-11-01" }, {
      ...m,
      away: "a",
    }], now).length
  ) throw Error("invalid");
});
Deno.test("finished results cannot disappear or change on fallback", () => {
  const ft = {
    fixture_id: -1,
    status_short: "FT",
    home_score: 0,
    away_score: 1,
  };
  if (
    !preservesResults([ft], [ft]) || preservesResults([ft], []) ||
    preservesResults([ft], [{ ...ft, away_score: 2 }])
  ) throw Error("regression");
});
Deno.test("primary returns via Realtime, other league remains visible and stale backup expires", () => {
  const b = {
    league_id: 78,
    kickoff_at: m.kickoff,
    status_short: "FT",
    backup_source: "openfootball",
    updated_at: new Date(now).toISOString(),
  };
  const rows = new Map<number, Omit<typeof b, "backup_source"> & { backup_source?: string }>([
    [1, { ...b, backup_source: undefined, kickoff_at: "2026-12-20T03:00Z" }],
    [-1, b],
    [-2, { ...b, league_id: 39 }],
  ]);
  if (
    [...visibleMatches(rows, now).keys()].join() !== "1,-2" ||
    visibleMatches(rows, now + 36 * 3600000).size !== 1
  ) throw Error("visibility");
});
