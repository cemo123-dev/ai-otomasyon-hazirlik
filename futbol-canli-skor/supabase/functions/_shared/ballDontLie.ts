export type NbaBackup = {
  fixture_id: number;
  backup_source: "balldontlie";
  sport_type: "nba";
  league_id: null;
  league_name: "NBA";
  league_country: "USA";
  league_priority: number;
  home_team: string;
  away_team: string;
  kickoff_at: string;
  home_score: number | null;
  away_score: number | null;
  status_short: "NS" | "LIVE" | "FT";
  elapsed_minute: null;
  period_scores: null;
  status_detail: null;
  summary_teaser: null;
  analysis_status: "none";
  events: null;
  stats: null;
};

const day = 86400000;
const trOffset = 3 * 3600000;
const date = (ms: number) => new Date(ms).toISOString().slice(0, 10);

function instant(value: unknown) {
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,6})?(?:Z|[+-](?:0\d|1[0-4]):[0-5]\d)$/
      .test(value)
  ) return NaN;
  const midnight = Date.parse(value.slice(0, 10));
  return Number.isFinite(midnight) && date(midnight) === value.slice(0, 10)
    ? Date.parse(value)
    : NaN;
}

function team(value: unknown) {
  if (!value || typeof value !== "object" || !("full_name" in value)) return;
  if (typeof value.full_name === "string") return value.full_name.trim();
}

function score(n: unknown): n is number {
  return typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
}

function project(
  g: Record<string, unknown>,
  start: number,
): NbaBackup | undefined {
  const t = instant(g.datetime);
  if (!(t >= start && t < start + 3 * day)) return;
  if (
    g.date !== undefined && g.date !== date(t) &&
    g.date !== date(t - 5 * 3600000) && g.date !== date(t - 4 * 3600000)
  ) return;
  const home = team(g.home_team), away = team(g.visitor_team);
  if (
    !home || !away || home === away || !score(g.id) || !g.id ||
    (g.postponed !== undefined && g.postponed !== false)
  ) return;

  const s = g.status;
  if (typeof s !== "string") return;
  const state = /^Final(?:\/(?:[1-9]\d*)?OT)?$/i.test(s)
    ? "final"
    : /^(?:1st Qtr|2nd Qtr|3rd Qtr|4th Qtr|Halftime|End of (?:1st|2nd|3rd|4th)|(?:[1-9]\d*)?OT|In Progress)$/i
        .test(s)
    ? "in_progress"
    : s === "Scheduled" || instant(s) === t ||
        /^(?:0?[1-9]|1[0-2]):[0-5]\d [AP]M E[DS]?T$/i.test(s)
    ? "scheduled"
    : undefined;
  if (!state || (g.status_state !== undefined && g.status_state !== state)) {
    return;
  }
  const ns = state === "scheduled";
  const a = g.home_team_score, b = g.visitor_team_score;
  if (
    ns
      ? (a != null && a !== 0) || (b != null && b !== 0)
      : !score(a) || !score(b) || (state === "final" && a === b)
  ) return;
  // Reserve IDs below the 48-bit football backup range.
  const id = -(2 ** 48 + g.id);
  if (!Number.isSafeInteger(id)) return;
  return {
    fixture_id: id,
    backup_source: "balldontlie",
    sport_type: "nba",
    league_id: null,
    league_name: "NBA",
    league_country: "USA",
    league_priority: 1,
    home_team: home,
    away_team: away,
    kickoff_at: new Date(t).toISOString(),
    status_short: ns ? "NS" : state === "final" ? "FT" : "LIVE",
    home_score: !ns && score(a) ? a : null,
    away_score: !ns && score(b) ? b : null,
    elapsed_minute: null,
    period_scores: null,
    status_detail: null,
    summary_teaser: null,
    analysis_status: "none",
    events: null,
    stats: null,
  };
}

export async function ballDontLie(
  key: string,
  now: Date,
): Promise<NbaBackup[]> {
  try {
    if (!key.trim() || !Number.isFinite(now.getTime())) return [];
    const start = (Math.floor((now.getTime() + trOffset) / day) - 1) * day -
      trOffset;
    const url = new URL("https://api.balldontlie.io/v1/games?per_page=100");
    // Istanbul midnight is still the previous US calendar day.
    for (let i = 0; i < 4; i++) {
      url.searchParams.append("dates[]", date(start + i * day));
    }
    const rows = new Map<number, NbaBackup>();
    const signal = AbortSignal.timeout(5000);
    for (let page = 0; page < 3; page++) {
      const res = await fetch(url, {
        headers: { Authorization: key.trim() },
        redirect: "error",
        signal,
      });
      if (!res.ok) return [];
      const body = await res.json();
      if (!Array.isArray(body?.data)) return [];
      for (const game of body.data) {
        if (!game || typeof game !== "object") continue;
        const row = project(game, start);
        if (row) rows.set(row.fixture_id, row);
      }
      const cursor = body.meta?.next_cursor;
      if (cursor == null) return [...rows.values()];
      if (!score(cursor)) return [];
      url.searchParams.set("cursor", String(cursor));
    }
  } catch {
    // Never surface provider errors or request headers.
  }
  return [];
}
