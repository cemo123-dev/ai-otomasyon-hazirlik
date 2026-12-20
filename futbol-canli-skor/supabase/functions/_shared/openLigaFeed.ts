import type { FeedMatch } from "./feedTypes.ts";

function score(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

export async function openLigaFeed(): Promise<FeedMatch[]> {
  try {
    const response = await fetch("https://api.openligadb.de/getmatchdata/bl1", {
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) return [];
    const rows: unknown = await response.json();
    if (!Array.isArray(rows)) return [];

    const matches: FeedMatch[] = [];
    const now = Date.now();
    for (const row of rows) {
      if (!Number.isSafeInteger(row?.matchID) || row.matchID <= 0) continue;
      const home = row.team1?.teamName;
      const away = row.team2?.teamName;
      const utc = row.matchDateTimeUTC;
      if (
        typeof home !== "string" || !home.trim() ||
        typeof away !== "string" || !away.trim() ||
        typeof utc !== "string" ||
        !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z$/.test(utc)
      ) continue;
      const time = Date.parse(utc);
      if (!Number.isFinite(time)) continue;
      const kickoff = new Date(time).toISOString();
      if (kickoff.slice(0, 19) !== utc.slice(0, 19)) continue;
      const base = {
        source: "openliga" as const,
        id: String(row.matchID),
        league: 78,
        home: home.trim(),
        away: away.trim(),
        kickoff,
      };
      if (row.matchIsFinished === true && Array.isArray(row.matchResults)) {
        const ft = row.matchResults.find((
          r: { resultTypeID?: number } | null,
        ) => r?.resultTypeID === 2);
        if (!score(ft?.pointsTeam1) || !score(ft?.pointsTeam2)) continue;
        matches.push({
          ...base,
          status: "FT",
          homeScore: ft.pointsTeam1,
          awayScore: ft.pointsTeam2,
        });
      } else if (row.matchIsFinished === false && time > now) {
        matches.push({
          ...base,
          status: "NS",
          homeScore: null,
          awayScore: null,
        });
      }
    }
    return matches;
  } catch {
    return [];
  }
}
