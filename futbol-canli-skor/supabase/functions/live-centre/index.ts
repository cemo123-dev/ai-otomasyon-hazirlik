import { admin } from "../_shared/supabaseAdmin.ts";
import {
  PitchLimit,
  pitchRows,
  type PitchState,
  reservePitch,
  settlePitch,
} from "../_shared/pitch.ts";
import {
  combine,
  discover,
  fromLiga,
  fromStore,
  interval,
  leagueIds,
  refresh,
  windowMs,
} from "../_shared/liveCore.mjs";

const table = "live_centre_cache";
const iso = (after: number) => new Date(Date.now() + after).toISOString();
const headers = {
  "Access-Control-Allow-Origin": "*",
  "Content-Type": "application/json",
  "Cache-Control": "no-store",
};
const reply = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { headers, status });
const ua =
  "SkorPlus/1.1 (+https://github.com/cemo123-dev/ai-otomasyon-hazirlik/issues)";
async function claim(name: string, args = {}) {
  const { data, error } = await admin.rpc(name, args);
  if (error) throw Error(error.code);
  return data === true;
}
function reader() {
  let blocked = false, next = 0;
  return async (path: string, params: Record<string, string>) => {
    if (blocked) throw Error("paused");
    const slot = Math.max(Date.now(), next);
    next = slot + 1050;
    await new Promise((r) => setTimeout(r, slot - Date.now()));
    if (blocked || !await claim("reserve_live_centre")) {
      blocked = true;
      throw Error("limit");
    }
    const response = await fetch(
      "https://sportscore.com/api/widget/" + path + "/?" +
        new URLSearchParams({ sport: "football", ...params }),
      {
        redirect: "error",
        signal: AbortSignal.timeout(5000),
        headers: { "User-Agent": ua },
      },
    );
    if (!response.ok) {
      if ([403, 429].includes(response.status) || response.status >= 500) {
        blocked = true;
        const v = response.headers.get("retry-after") ?? "";
        const ms = /^\d+$/.test(v)
          ? Number(v) * 1000
          : Date.parse(v) - Date.now();
        await admin.from(table).upsert({
          slug: "_pause",
          valid_until: iso(
            Math.max(response.status >= 500 ? interval : 900000, ms || 0),
          ),
        });
      }
      await response.body?.cancel();
      throw Error("unavailable");
    }
    return response.json();
  };
}
async function openLiga(id: number) {
  const code = id === 39 ? "pl" : id === 78 ? "bl1" : null;
  if (!code) return [];
  const slug = "_open_" + code;
  const { data } = await admin.from(table).select("valid_until,page").eq(
    "slug",
    slug,
  ).maybeSingle();
  if (data && Date.parse(data.valid_until) > Date.now()) {
    return data.page?.rows ?? [];
  }
  let rows: unknown[] = [], delay = interval, failures = 0;
  try {
    const response = await fetch(
      "https://api.openligadb.de/getmatchdata/" + code,
      {
        headers: { "User-Agent": ua },
        signal: AbortSignal.timeout(3500),
        redirect: "error",
      },
    );
    if (!response.ok) {
      delay = Math.max(
        delay,
        (Number(response.headers.get("retry-after")) || 0) * 1000,
      );
      await response.body?.cancel();
      throw Error("provider");
    }
    const now = Date.now(), games = await response.json();
    rows = fromLiga(games, code, now);
    const starts = games.map((m: { matchDateTimeUTC: string }) =>
      Date.parse(m.matchDateTimeUTC)
    );
    if (!starts.some((t: number) => t <= now && now - t <= windowMs)) {
      delay = Math.max(
        interval,
        Math.min(
          6 * 3600000,
          ...starts.filter((t: number) => t > now).map((t: number) => t - now),
        ),
      );
    }
  } catch {
    failures = Math.min(6, (data?.page?.failures || 0) + 1);
    delay = Math.max(delay, interval * 2 ** failures);
  }
  await admin.from(table).upsert({
    slug,
    valid_until: iso(delay),
    page: { rows, failures },
  });
  return rows;
}
async function fallback(id: number) {
  const main = admin.from("matches").select(
    "sport_type,league_id,home_team,away_team,home_score,away_score,status_short,kickoff_at,updated_at",
  )
    .eq("sport_type", "football").eq("league_id", id).gte(
      "kickoff_at",
      iso(-36 * 3600000),
    ).lte("kickoff_at", iso(36 * 3600000));
  // A schedule may have been collected days before kickoff.
  const backups = admin.from("football_backup").select("fixtures,fetched_at")
    .eq("league_id", id).gte("match_day", iso(-48 * 3600000).slice(0, 10))
    .lte("match_day", iso(48 * 3600000).slice(0, 10));
  const [m, b, open] = await Promise.all([main, backups, openLiga(id)]);
  const rows = (b.data ?? []).flatMap((s) =>
    s.fixtures.map((x: object) => ({ ...x, updated_at: s.fetched_at }))
  );
  return combine(
    fromStore(m.data ?? [], id, Date.now()),
    open,
    fromStore(rows, id, Date.now()),
  );
}
// Called only while holding claim_live_centre's exclusive lease for this league.
async function pitchBackup(key: string, league: number, started: number) {
  const slug = "_pitch_pause";
  const bucket = "_pitch_" + league;
  const { data, error } = await admin.from(table).select(
    "slug,page,valid_until",
  ).in("slug", [slug, bucket]);
  const now = Date.now();
  if (error || data.some((r) => Date.parse(r.valid_until) > now)) return [];
  const state: PitchState = data.find((r) => r.slug === bucket)?.page ?? {};
  // A schedule-only hit uses neither provider quota nor a DB write.
  if (state.idle?.league === league && state.idle.until > now) {
    return pitchRows(key, now, undefined, league, state);
  }
  if (!reservePitch(state, league, now)) return [];
  const reservation = await admin.from(table).upsert({
    slug: bucket,
    page: state,
    valid_until: new Date(started + interval).toISOString(),
  });
  if (reservation.error) return [];
  const pause = async (until: number) => {
    const saved = await admin.from(table).upsert({
      slug,
      valid_until: new Date(until).toISOString(),
    });
    if (saved.error) console.error("pitch pause", saved.error.code);
  };
  try {
    return await pitchRows(key, now, pause, league, state);
  } catch (e) {
    if (e instanceof PitchLimit) await pause(e.until);
    console.warn("PitchAPI unavailable");
    return [];
  } finally {
    settlePitch(state, league, now);
    const result = await admin.from(table).update({ page: state }).eq(
      "slug",
      bucket,
    );
    if (result.error) console.warn("PitchAPI usage", result.error.code);
  }
}

async function update(
  slug: string,
  previous: {
    schedule?: unknown;
    schedule_until?: string;
    page?: { rows?: Record<string, unknown>[] };
  } | null,
) {
  const get = reader();
  const started = Date.now();
  const id = leagueIds.get(slug)!;
  const key = Deno.env.get("PITCHAPI_KEY")?.trim();
  // A live game in the primary feed doesn't prove that the other games exist.
  // Start independent lookups together under the same per-league lease.
  const pitch = key
    ? pitchBackup(key, id, started).catch(() => [])
    : Promise.resolve([]);
  const stored = fallback(id).catch(() => null);
  let list = previous?.schedule, until = previous?.schedule_until;
  let data = {
    rows: [] as Record<string, unknown>[],
    partial: true,
    at: Date.now(),
  };
  try {
    if (!list || !until || Date.parse(until) <= Date.now()) {
      const fresh = await discover(slug, get);
      if (!fresh.partial || fresh.games.length) {
        list = fresh;
        until = iso(fresh.partial ? 900000 : 3 * 3600000);
      } else throw Error("discovery");
    }
    data = await refresh(
      slug,
      list,
      get,
      (_key: string, _ttl: number, fn: () => Promise<unknown>) => fn(),
    );
  } catch {
    data.partial = true;
  }
  let backup = data.partial || !data.rows.length;
  // Successful primary responses can still omit a match. Keep verified finals
  // over short provider outages without ever extending live or upcoming data.
  const prior = (previous?.page?.rows ?? []).filter((m) =>
    m.status === "finished" &&
    Date.parse(String(m.time)) >= Date.now() - 36 * 3600000
  );
  const [secondary, extra] = await Promise.all([pitch, stored]);
  if (!extra) data.partial = true;
  const merged = combine(data.rows, secondary, extra ?? [], prior);
  if (
    merged.some((row: unknown) =>
      !data.rows.includes(row as Record<string, unknown>)
    )
  ) backup = true;
  data.rows = merged;
  const page = {
    ...data,
    at: Date.now(),
    backup,
    rows: data.rows.map(({ home, away, time, status, score, observedAt }) => ({
      home,
      away,
      time,
      status,
      score,
      observedAt,
    })),
  };
  const saved = await admin.from(table).update({
    page,
    schedule: list,
    schedule_until: until,
    // Provider latency is part of the polling period, not added to it.
    valid_until: new Date(Math.max(started + interval, Date.now() + 1000))
      .toISOString(),
    leased_until: null,
  }).eq("slug", slug);
  if (saved.error) console.error("live cache", saved.error.code);
}
Deno.serve(async (req) => {
  const slug = new URL(req.url).searchParams.get("league") ?? "";
  if (req.method !== "GET" || !leagueIds.has(slug)) return reply({}, 400);
  const { data, error } = await admin.from(table).select(
    "page,valid_until,leased_until",
  ).eq("slug", slug).maybeSingle();
  if (error) return reply({}, 503);
  if (data?.page && Date.parse(data.valid_until) > Date.now()) {
    const rows = data.page.rows.filter((
      m: { status: string; observedAt?: number; time: string },
    ) =>
      m.status === "live"
        ? Date.now() - (m.observedAt ?? data.page.at) < interval
        : m.status === "upcoming"
        ? Date.parse(m.time) > Date.now()
        : Date.now() - Date.parse(m.time) <= 36 * 3600000
    );
    return reply({
      ...data.page,
      refreshMs: Math.max(
        1000,
        Date.parse(data.valid_until) - Date.now() + 250,
      ),
      rows,
      partial: data.page.partial || rows.length < data.page.rows.length,
    });
  }
  if (
    !(Date.parse(data?.leased_until) > Date.now()) &&
    await claim("claim_live_centre", { p_slug: slug })
  ) {
    const task = admin.from(table).select("schedule,schedule_until,page").eq(
      "slug",
      slug,
    ).single().then((r) => update(slug, r.data));
    const runtime =
      (globalThis as { EdgeRuntime?: { waitUntil(p: Promise<unknown>): void } })
        .EdgeRuntime;
    if (runtime) runtime.waitUntil(Promise.resolve(task));
    else await task;
  }
  return reply({}, 202);
});
