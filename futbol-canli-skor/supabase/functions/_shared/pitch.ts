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

let leagueId: string | undefined;
async function lookup(key: string) {
  const { leagues } = await request<
    { leagues: { country_code: string; name: string; id: string }[] }
  >(key, "/leagues");
  const league = leagues.find((l) =>
    /^(TR|TUR)$/i.test(l.country_code) && /^s[uü]per lig$/i.test(l.name)
  );
  if (!league || !/^l_[a-zA-Z0-9_-]+$/.test(league.id)) {
    throw new Error("PitchAPI league unavailable");
  }
  return league.id;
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
): Promise<Row[]> {
  // A full league round can have nine concurrent games, even on cold start.
  let remaining = 9;
  let pausedUntil = 0;
  const id = leagueId ??= await lookup(key);
  const data = await request<{ league: { id: string }; matches: Fixture[] }>(
    key,
    "/leagues/" + id + "/matches?status=all",
  );
  if (data.league.id !== id) return [];
  const rows = await Promise.all(
    data.matches.map(async (m): Promise<Row | null> => {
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
        remaining-- <= 0
      ) return null;
      try {
        const s = await request<Snapshot>(key, "/matches/" + m.id + "/live");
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
    }),
  );
  if (pausedUntil) await onLimit?.(pausedUntil);
  return rows.filter((r): r is Row => r !== null);
}
