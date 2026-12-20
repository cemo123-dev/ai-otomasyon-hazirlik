import type { FeedMatch } from "./feedTypes.ts";

function score(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) &&
    value >= 0 && value <= 99;
}

const initialDelay = 30_000;
const competitions = { bl1: 78, pl: 39, ERE: 88, ucl: 2 } as const;
export type LigaCode = keyof typeof competitions;
export function enabledLigaCodes(value = ""): LigaCode[] {
  const wanted = new Set(
    value.split(",").map((code) => code.trim().toLowerCase()),
  );
  return (Object.keys(competitions) as LigaCode[]).filter((code) =>
    code === "bl1" || wanted.has(code.toLowerCase())
  );
}
const backoff = new Map<LigaCode, { delay: number; retryAt: number }>();

export async function openLigaFeed(
  code: LigaCode = "bl1",
): Promise<FeedMatch[]> {
  const { delay, retryAt } = backoff.get(code) ??
    { delay: initialDelay, retryAt: 0 };
  if (Date.now() < retryAt) return [];
  try {
    const response = await fetch(
      "https://api.openligadb.de/getmatchdata/" + code,
      {
        headers: {
          "User-Agent":
            "futbol-canli-skor/1.0 (+https://github.com/cemo123-dev/ai-otomasyon-hazirlik/issues)",
        },
        signal: AbortSignal.timeout(5000),
      },
    );
    if (!response.ok) {
      backoff.set(code, {
        retryAt: Date.now() + delay,
        delay: Math.min(delay * 2, 300_000),
      });
      await response.body?.cancel();
      return [];
    }
    backoff.delete(code);
    const rows: unknown = await response.json();
    if (!Array.isArray(rows)) return [];

    const matches: FeedMatch[] = [];
    const now = Date.now();
    for (const row of rows) {
      if (!Number.isSafeInteger(row?.matchID) || row.matchID <= 0) continue;
      if (
        (code !== "bl1" || row.leagueShortcut !== undefined) &&
        String(row.leagueShortcut).toLowerCase() !== code.toLowerCase()
      ) {
        continue;
      }
      const home = row.team1?.teamName;
      const away = row.team2?.teamName;
      const utc = row.matchDateTimeUTC;
      if (
        typeof home !== "string" || !home.trim() ||
        typeof away !== "string" || !away.trim() ||
        home.trim().toLowerCase() === away.trim().toLowerCase() ||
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
        league: competitions[code],
        home: home.trim(),
        away: away.trim(),
        kickoff,
      };
      if (
        row.matchIsFinished === true && time <= now &&
        Array.isArray(row.matchResults)
      ) {
        if (
          code === "ucl" &&
          row.matchResults.some((r: { resultTypeKind?: string } | null) =>
            /extra|penalt/i.test(r?.resultTypeKind ?? "")
          )
        ) continue;
        const finals = row.matchResults.filter((
          r: { resultTypeID?: number } | null,
        ) => r?.resultTypeID === 2);
        if (finals.length !== 1) continue;
        const ft = finals[0];
        if (
          ft.resultTypeKind !== undefined &&
          ft.resultTypeKind !== "After90Minutes"
        ) continue;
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
