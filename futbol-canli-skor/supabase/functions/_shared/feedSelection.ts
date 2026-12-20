import type { FeedMatch } from "./feedTypes.ts";

export const trDay = (ms: number) =>
  new Date(ms + 10800000).toISOString().slice(0, 10);
const team = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");

export function selectFeeds(rows: FeedMatch[], now: number, archiveLiga = false) {
  const groups = new Map<string, Map<string, FeedMatch[]>>();
  for (const m of rows) {
    const at = Date.parse(m.kickoff);
    if (
      !Number.isFinite(at) || !m.id || !team(m.home) || !team(m.away) ||
      team(m.home) === team(m.away)
    ) continue;
    if (
      m.status === "FT"
        ? (at > now ||
          ![m.homeScore, m.awayScore].every((n) =>
            n !== null && Number.isInteger(n) && n >= 0 && n <= 99
          ))
        : ((m.status !== "NS" && m.status !== "TBD") || m.homeScore !== null ||
          m.awayScore !== null)
    ) continue;
    const day = trDay(at);
    const days = archiveLiga && m.source === "openliga" && m.status === "FT" ? 14 : 1;
    if (day < trDay(now - days * 86400000) || day > trDay(now + 86400000)) continue;
    const key = m.league + ":" + day;
    const group = groups.get(key) ?? new Map<string, FeedMatch[]>();
    group.set(m.source, [...(group.get(m.source) ?? []), m]);
    groups.set(key, group);
  }
  const chosen: FeedMatch[][] = [];
  for (const group of groups.values()) {
    // One provider per competition/day. Different spellings cannot create duplicate games.
    const valid = [...group.values()].filter((list) => {
      const names = list.flatMap((m) => [team(m.home), team(m.away)]);
      return new Set(names).size === names.length &&
        new Set(list.map((m) => m.id)).size === list.length;
    });
    const finals = (list: FeedMatch[]) =>
      list.filter((m) => m.status === "FT").length;
    valid.sort((a, b) =>
      finals(b) - finals(a) || b.length - a.length ||
      a[0].source.localeCompare(b[0].source)
    );
    if (valid.length) chosen.push(valid[0]);
  }
  return chosen;
}

type Result = {
  fixture_id: number;
  status_short: string;
  home_score: number | null;
  away_score: number | null;
};
export function preservesResults(previous: Result[], next: Result[]) {
  return previous.every((p) =>
    p.status_short !== "FT" ||
    next.some((n) =>
      n.fixture_id === p.fixture_id && n.status_short === "FT" &&
      p.home_score === n.home_score && p.away_score === n.away_score
    )
  );
}
