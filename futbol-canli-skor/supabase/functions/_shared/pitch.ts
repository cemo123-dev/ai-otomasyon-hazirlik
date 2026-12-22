type Row = {
  home: string;
  away: string;
  time: string;
  status: "live" | "upcoming" | "finished";
  score: string;
  observedAt?: number;
};
type Score = { score_home: number | null; score_away: number | null };
type Fixture = Score & {
  id: string;
  home_team: { name: string };
  away_team: { name: string };
  time_utc: string;
  status: string;
};
type Snapshot = Score & {
  match_id: string;
  live: boolean;
  status: string;
  stale: boolean;
  age_seconds: number | null;
  fetched_at?: string;
};

export class PitchLimit extends Error {
  constructor(readonly until: number) {
    super("PitchAPI HTTP 429");
  }
}

export function retryUntil(value: string | null, now: number) {
  const date = /^\d+$/.test(value ?? "")
    ? now + Number(value) * 1000
    : Date.parse(value ?? "");
  return Number.isFinite(date) && date > now && date <= 8640000000000000
    ? date
    : now + 75000;
}

async function request<T>(key: string, path: string): Promise<T> {
  const response = await fetch("https://api.pitchapi.dev/v1" + path, {
    headers: { "X-API-KEY": key },
    redirect: "error",
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) {
    await response.body?.cancel();
    if (response.status === 429) {
      throw new PitchLimit(
        retryUntil(response.headers.get("retry-after"), Date.now()),
      );
    }
    throw new Error("PitchAPI HTTP " + response.status);
  }
  return (await response.json()).data;
}

type CatalogueRow = { country_code: string; name: string; id: string };
const leagues = new Map<number, [RegExp, RegExp, number]>([
  [203, [/^(TR|TUR)$/i, /^s[uü]per lig$/i, 9]],
  [39, [/^(ENG|GB-ENG|GBR|GB)$/i, /^premier league$/i, 10]],
  [140, [/^(ES|ESP)$/i, /^la ?liga$/i, 10]],
  [135, [/^(IT|ITA)$/i, /^serie a$/i, 10]],
  [61, [/^(FR|FRA)$/i, /^ligue 1$/i, 9]],
  [78, [/^(DE|DEU|GER)$/i, /^bundesliga$/i, 9]],
]);

export function pitchId(league: number, catalogue: CatalogueRow[]) {
  const rule = leagues.get(league);
  if (!rule) return;
  const matches = catalogue.filter((l) =>
    rule[0].test(l?.country_code) && rule[1].test(l?.name?.trim()) &&
    /^l_[a-zA-Z0-9_-]+$/.test(l.id)
  );
  return matches.length === 1 ? matches[0].id : undefined;
}

export type PitchState = {
  idle?: { league: number; until: number; rows: Row[] };
  id?: string;
  expires?: number;
  calls?: number;
  usage?: Record<string, number>;
};
export function reservePitch(state: PitchState, league: number, now: number) {
  const rule = leagues.get(league);
  if (!rule) return false;
  const hour = Math.floor(now / 3600000);
  const usage = state.usage ??= {};
  for (const k of Object.keys(usage)) {
    if (Number(k) < hour - 24) delete usage[k];
  }
  const cost = rule[2] + 2;
  if (Object.values(usage).reduce((a, b) => a + b, 0) + cost > 2400) {
    return false;
  }
  usage[hour] = (usage[hour] ?? 0) + cost;
  state.calls = 0;
  return true;
}
export function settlePitch(state: PitchState, league: number, now: number) {
  const hour = Math.floor(now / 3600000);
  const rule = leagues.get(league);
  if (rule && state.usage?.[hour]) {
    state.usage[hour] -= Math.max(0, rule[2] + 2 - (state.calls ?? 0));
  }
}

function score({ score_home: h, score_away: a }: Score) {
  return h != null && a != null && Number.isInteger(h) && Number.isInteger(a) &&
      h >= 0 && a >= 0
    ? h + " – " + a
    : "–";
}

export async function pitchRows(
  key: string,
  now: number,
  onLimit?: (until: number) => Promise<void>,
  league = 203,
  state: PitchState = {},
): Promise<Row[]> {
  let remaining = leagues.get(league)?.[2] ?? 0;
  if (!remaining) return [];
  if (state.idle?.league === league && state.idle.until > now) {
    return state.idle.rows.filter((row) =>
      Math.abs(Date.parse(row.time) - now) <= 36 * 3600000
    );
  }
  delete state.idle;
  function read<T>(path: string) {
    state.calls = (state.calls ?? 0) + 1;
    return request<T>(key, path);
  }
  let pausedUntil = 0;
  if (!state.id || !state.expires || state.expires <= now) {
    const catalog = await read<{ leagues: CatalogueRow[] }>("/leagues");
    state.id = pitchId(league, catalog.leagues);
    state.expires = now + 86400000;
  }
  const id = state.id;
  if (!id || !/^l_[a-zA-Z0-9_-]+$/.test(id)) return [];
  const data = await read<{ league: { id: string }; matches: Fixture[] }>(
    "/leagues/" + id + "/matches?status=all",
  );
  if (data.league.id !== id) return [];
  const rows: Row[] = [];
  const seen = new Set<string>();
  const project = async (m: Fixture): Promise<Row | null> => {
    const kickoff = Date.parse(m.time_utc);
    if (!Number.isFinite(kickoff) || Math.abs(kickoff - now) > 36 * 3600000) {
      return null;
    }
    const home = m.home_team?.name?.trim(), away = m.away_team?.name?.trim();
    if (!home || !away || home === away || !/^m_[a-zA-Z0-9_-]+$/.test(m.id)) {
      return null;
    }
    const base = { home, away, time: new Date(kickoff).toISOString() };
    if (m.status === "finished") {
      if (kickoff > now || score(m) === "–") return null;
      return { ...base, status: "finished", score: score(m) };
    }
    if (m.status === "not_started") {
      if (kickoff <= now) return null;
      return { ...base, status: "upcoming", score: "–" };
    }
    if (
      m.status !== "started" || kickoff > now ||
      now - kickoff > 140 * 60000 ||
      pausedUntil || seen.has(m.id) || remaining-- <= 0
    ) return null;
    seen.add(m.id);
    try {
      const s = await read<Snapshot>("/matches/" + m.id + "/live");
      if (
        s.match_id !== m.id || s.stale !== false ||
        typeof s.age_seconds !== "number" || score(s) === "–" ||
        !(s.age_seconds >= 0 && s.age_seconds <= 75)
      ) return null;
      if (s.status === "finished") {
        return { ...base, status: "finished", score: score(s) };
      }
      if (s.live === true && s.status === "started") {
        const fetched = s.fetched_at == null ? now : Date.parse(s.fetched_at);
        const observedAt = Math.min(fetched, now - s.age_seconds * 1000);
        if (!Number.isFinite(observedAt) || now - observedAt >= 75000) {
          return null;
        }
        return { ...base, status: "live", score: score(s), observedAt };
      }
    } catch (e) {
      if (e instanceof PitchLimit) {
        pausedUntil = Math.max(pausedUntil, e.until);
      }
      // Isolate snapshot failures. Schedule scores can lag live play.
    }
    return null;
  };
  const eligible = data.matches.filter((m) =>
    m && Math.abs(Date.parse(m.time_utc) - now) <= 36 * 3600000
  );
  for (let i = 0; i < eligible.length; i += 3) {
    const batch = await Promise.all(eligible.slice(i, i + 3).map(project));
    for (const row of batch) if (row) rows.push(row);
  }
  if (pausedUntil) await onLimit?.(pausedUntil);
  // Only reuse complete, inactive schedules. Never cache a failed live lookup.
  if (
    rows.length === eligible.length && rows.every((r) => r.status !== "live") &&
    data.matches.every((m) => m && Number.isFinite(Date.parse(m.time_utc)))
  ) {
    // Also wake when a fixture first enters the 36-hour display window.
    const until = data.matches.reduce((end, m) => {
      const kickoff = Date.parse(m.time_utc);
      const enters = kickoff - 36 * 3600000;
      if (enters > now) return Math.min(end, enters);
      return kickoff > now ? Math.min(end, kickoff) : end;
    }, now + 900000);
    state.idle = { league, until, rows };
  }
  return rows;
}
