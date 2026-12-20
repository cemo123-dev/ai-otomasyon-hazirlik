import {
  enabledLigaCodes,
  type LigaCode,
  openLigaFeed,
} from "./openLigaFeed.ts";
import { nextLigaCheck } from "./openLigaSchedule.ts";
import { admin } from "./supabaseAdmin.ts";
import { LEAGUES } from "./apiFootball.ts";
import { preservesResults, selectFeeds, trDay } from "./feedSelection.ts";
import { openFootballFeed } from "./openFootballFeed.ts";
import { delayedFeed } from "./delayedFeed.ts";
import type { FeedMatch } from "./feedTypes.ts";

// Do not widen the paid API's polling scope.
const leagueInfo = (league: number) =>
  league === 88
    ? { priority: 17, country: "Hollanda", name: "Eredivisie" }
    : LEAGUES[league];
async function project(m: FeedMatch) {
  const info = leagueInfo(m.league);
  const bytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(
      JSON.stringify([
        m.source,
        m.league,
        m.id,
        m.home,
        m.away,
        trDay(Date.parse(m.kickoff)),
      ]),
    ),
  );
  const id = new Uint8Array(bytes, 0, 6).reduce((n, b) => n * 256 + b, 0);
  return {
    fixture_id: -1 - id,
    backup_source: m.source,
    sport_type: "football",
    league_id: m.league,
    league_name: info.name,
    league_priority: info.priority,
    league_country: info.country,
    home_team: m.home,
    away_team: m.away,
    kickoff_at: m.kickoff,
    status_short: m.status,
    home_score: m.homeScore,
    away_score: m.awayScore,
    elapsed_minute: null,
    period_scores: null,
    status_detail: null,
    summary_teaser: null,
    analysis_status: "none",
    events: null,
    stats: null,
  };
}

// claim_football_backup serializes calls across Edge isolates.
async function scheduledLiga(
  now: number,
  code: LigaCode,
): Promise<FeedMatch[]> {
  const key = "openliga_" + code + "_schedule";
  const { data, error } = await admin.from("app_config").select("value").eq(
    "key",
    key,
  ).maybeSingle();
  if (error || data?.value?.due > now) return [];
  const games = await openLigaFeed(code);
  const value = nextLigaCheck(now, data?.value?.pending, games);
  const saved = await admin.from("app_config").upsert({ key, value }, {
    onConflict: "key",
  });
  if (saved.error) console.warn("[openliga] schedule", saved.error.code);
  return games;
}

export async function footballBackup() {
  const { data, error } = await admin.rpc("claim_football_backup");
  if (error || !data) {
    if (error) console.warn("[backup] claim", error.code);
    return;
  }
  const now = Date.now();
  const from = new Date(now - 2 * 86400000), to = new Date(now + 2 * 86400000);
  const key = Deno.env.get("FOOTBALL_DATA_KEY")?.trim();
  const results = await Promise.allSettled([
    openFootballFeed(from, to),
    ...(key ? [delayedFeed(from, to, key)] : []),
    ...(Deno.env.get("OPENLIGA_ENABLED") === "1"
      ? enabledLigaCodes(Deno.env.get("OPENLIGA_EXTRA")).map((code) =>
        scheduledLiga(now, code)
      )
      : []),
  ]);
  console.log(
    "[backup] feed counts",
    results.map((r) => r.status === "fulfilled" ? r.value.length : "failed"),
  );
  const batches = selectFeeds(
    results.flatMap((r) => r.status === "fulfilled" ? r.value : []).filter(
      (m) => leagueInfo(m.league),
    ),
    now,
    true,
  );
  if (!batches.length) return;
  const { data: old, error: readError } = await admin.from("football_backup")
    .select("*").gte("match_day", trDay(now - 14 * 86400000));
  if (readError) throw readError;
  const snapshots = [];
  for (const list of batches) {
    const league_id = list[0].league,
      match_day = trDay(Date.parse(list[0].kickoff));
    const fixtures = await Promise.all(list.map(project));
    const prior = old?.find((p) =>
      p.league_id === league_id && p.match_day === match_day
    );
    if (
      prior && Date.parse(prior.fetched_at) > now - 36 * 3600000 &&
      !preservesResults(prior.fixtures, fixtures)
    ) continue;
    snapshots.push({
      league_id,
      match_day,
      fixtures,
      fetched_at: new Date(now).toISOString(),
    });
  }
  if (snapshots.length) {
    const { error } = await admin.from("football_backup").upsert(snapshots);
    if (error) throw error;
  }
}
