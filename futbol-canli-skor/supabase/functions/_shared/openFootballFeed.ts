import type { FeedMatch } from "./feedTypes.ts";
import { turkeyResults } from "./turkeyText.ts";

const leagues = [
  ["tr", 203, "Europe/Istanbul"],
  ["en", 39, "Europe/London"],
  ["es", 140, "Europe/Madrid"],
  ["de", 78, "Europe/Berlin"],
  ["it", 135, "Europe/Rome"],
  ["fr", 61, "Europe/Paris"],
] as const;

// Check both offsets around a transition. Skip missing and repeated local times.
function instant(date: string, time: string, zone: Intl.DateTimeFormat) {
  if (
    !/^\d{4}-\d\d-\d\d$/.test(date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)
  ) return;
  const wall = Date.parse(date + "T" + time + "Z");
  if (
    !Number.isFinite(wall) || new Date(wall).toISOString().slice(0, 10) !== date
  ) return;
  const offset = (ms: number) => {
    const local = zone.format(ms).replace(" ", "T");
    return Date.parse(local + "Z") - ms;
  };
  const offsets = new Set([offset(wall - 43200000), offset(wall + 43200000)]);
  const valid = [...offsets].filter((o) => offset(wall - o) === o);
  if (valid.length === 1) return wall - valid[0];
}

const cache = new Map<string, { until: number; data: Promise<FeedMatch[]> }>();

async function read(
  url: string,
  league: number,
  timeZone: string,
  season: number,
) {
  let response = await fetch(url, { signal: AbortSignal.timeout(5000) });
  const useText = league === 203 && response.status === 404;
  if (useText) {
    await response.body?.cancel();
    const folder = season + "-" + String((season + 1) % 100).padStart(2, "0");
    response = await fetch(
      "https://raw.githubusercontent.com/openfootball/europe/master/turkey/" +
        folder + "_tr1.txt",
      { signal: AbortSignal.timeout(5000) },
    );
  }
  if (!response.ok) {
    await response.body?.cancel();
    return [];
  }
  const matches = useText
    ? turkeyResults(await response.text(), season)
    : (await response.json()).matches;
  if (!Array.isArray(matches)) return [];
  const zone = new Intl.DateTimeFormat("sv-SE", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const rows: FeedMatch[] = [];
  for (const m of matches) {
    if (
      typeof m?.team1 !== "string" || typeof m.team2 !== "string" ||
      (m.time !== undefined && typeof m.time !== "string") ||
      typeof m.date !== "string"
    ) continue;
    const home = m.team1.trim(), away = m.team2.trim();
    // Date-only fixtures use end-of-day in Istanbul solely as a grouping key.
    const unknown = m.time === undefined && m.score == null;
    const ms = unknown && /^\d{4}-\d\d-\d\d$/.test(m.date)
      ? Date.parse(m.date + "T20:59:59Z")
      : instant(m.date, m.time, zone);
    if (
      unknown &&
      (!Number.isFinite(ms) ||
        new Date(ms!).toISOString().slice(0, 10) !== m.date)
    ) continue;
    if (!home || !away || ms === undefined) continue;
    const ft = m.score?.ft;
    if (
      m.score != null &&
      (!Array.isArray(ft) || ft.length !== 2 ||
        !ft.every((n) => Number.isInteger(n) && n >= 0))
    ) continue;
    rows.push({
      source: "openfootball",
      id: [league, season, home, away].map(encodeURIComponent).join(":"),
      league,
      home,
      away,
      kickoff: new Date(ms).toISOString(),
      status: ft ? "FT" : unknown ? "TBD" : "NS",
      homeScore: ft?.[0] ?? null,
      awayScore: ft?.[1] ?? null,
    });
  }
  return rows;
}

function seasonOf(d: Date) {
  return d.getUTCFullYear() - Number(d.getUTCMonth() < 6);
}

export async function openFootballFeed(
  from: Date,
  to: Date,
): Promise<FeedMatch[]> {
  const start = from.getTime(), end = to.getTime(), now = Date.now();
  if (!(start <= end)) return [];
  for (const [key, value] of cache) if (value.until <= now) cache.delete(key);
  const result: FeedMatch[] = [];
  for (let year = seasonOf(from); year <= seasonOf(to); year++) {
    const season = year + "-" + String((year + 1) % 100).padStart(2, "0");
    const batches = await Promise.all(leagues.map(([code, id, zone]) => {
      const url =
        "https://raw.githubusercontent.com/openfootball/football.json/master/" +
        season + "/" + code + ".1.json";
      const hit = cache.get(url);
      if (hit) return hit.data;
      const data = read(url, id, zone, year).catch(() => []);
      cache.set(url, { until: now + 300000, data });
      return data;
    }));
    for (const row of batches.flat()) {
      const ms = Date.parse(row.kickoff);
      if (ms >= start && ms <= end && (row.status === "FT" || ms > now)) {
        result.push(row);
      }
    }
  }
  return result.sort((a, b) => a.kickoff.localeCompare(b.kickoff));
}
