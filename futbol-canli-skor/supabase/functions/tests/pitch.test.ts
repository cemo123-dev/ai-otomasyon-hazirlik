import { assertEquals, assertRejects } from "jsr:@std/assert@1";
import {
  pitchId,
  pitchRows,
  type PitchState,
  reservePitch,
  retryUntil,
  settlePitch,
} from "../_shared/pitch.ts";

const six: [number, string, string, number][] = [
  [203, "TUR", "Super Lig", 9],
  [39, "ENG", "Premier League", 10],
  [140, "ESP", "LaLiga", 10],
  [135, "ITA", "Serie A", 10],
  [61, "FRA", "Ligue 1", 9],
  [78, "GER", "Bundesliga", 9],
];
Deno.test("PitchAPI maps by country and division, refuses ambiguous matches", () => {
  const entries = six.map(([id, country_code, name]) => ({
    id: "l_" + id,
    country_code,
    name,
  }));
  const others = [{ id: "l_other", country_code: "AUT", name: "Bundesliga" }, {
    id: "l_other",
    country_code: "BRA",
    name: "Serie A",
  }, { id: "l_other", country_code: "ESP", name: "LaLiga2" }];
  for (const [id] of six) {
    assertEquals(pitchId(id, [...others, ...entries]), "l_" + id);
  }
  assertEquals(pitchId(78, others), undefined);
  assertEquals(pitchId(78, [...entries, ...entries]), undefined);
  assertEquals(pitchId(999, entries), undefined);
});
Deno.test("PitchAPI six simultaneous rounds share at most 57 snapshots, cache IDs separately", async () => {
  const original = fetch;
  const now = Date.UTC(2026, 11, 20, 16);
  let live = 0, discovery = 0;
  globalThis.fetch = async (input) => {
    const path = new URL(String(input)).pathname;
    const reply = (data: unknown) => Response.json({ data });
    if (path === "/v1/leagues") {
      discovery++;
      return reply({
        leagues: six.map(([id, country_code, name]) => ({
          id: "l_" + id,
          country_code,
          name,
        })),
      });
    }
    if (path.endsWith("/live")) {
      live++;
      return reply({
        match_id: path.split("/").at(-2),
        status: "started",
        live: true,
        age_seconds: 2,
        stale: false,
        score_home: 2,
        score_away: 1,
      });
    }
    const id = path.split("/").at(-2);
    return reply({
      league: { id },
      matches: Array.from(
        { length: 12 },
        (_, i) => ({
          id: "m_" + id + "_" + i,
          status: "started",
          time_utc: new Date(now - 600000).toISOString(),
          home_team: { name: id + " home " + i },
          away_team: { name: "away " + i },
        }),
      ),
    });
  };
  try {
    const states = six.map(() => ({}));
    for (let round = 0; round < 2; round++) {
      await Promise.all(six.map(async ([league, , , max], i) => {
        const result = await pitchRows(
          "dummy",
          now + round * 75000,
          undefined,
          league,
          states[i],
        );
        assertEquals(result.length, max);
        assertEquals(result[0].home, "l_" + league + " home 0");
      }));
      assertEquals(live, 57 * (round + 1));
      assertEquals(discovery, 6);
    }
  } finally {
    globalThis.fetch = original;
  }
});
Deno.test("reserve before querying, charge actual usage, release old buckets", () => {
  const state: PitchState = { usage: { "0": 2388 } };
  assertEquals(reservePitch(state, 39, 0), true);
  state.calls = 1;
  settlePitch(state, 39, 0);
  assertEquals(state.usage?.[0], 2389);
  assertEquals(reservePitch(state, 39, 86400000), false);
  assertEquals(reservePitch(state, 39, 90000000), true);
  assertEquals(reservePitch({}, 999, 0), false);
});

Deno.test("PitchAPI handles Retry-After seconds, HTTP date and malformed values", () => {
  const now = Date.UTC(2026, 10, 1);
  assertEquals(retryUntil("120", now), now + 120000);
  assertEquals(
    retryUntil(new Date(now + 300000).toUTCString(), now),
    now + 300000,
  );
  for (const value of [null, "", "0", "invalid"]) {
    assertEquals(retryUntil(value, now), now + 75000);
  }
});

Deno.test("PitchAPI filters schedule, verifies freshness and bounds requests", async () => {
  const original = globalThis.fetch;
  const now = Date.UTC(2026, 10, 1);
  const date = (hours: number) => new Date(now + hours * 3600000).toISOString();
  const fixture = {
    home_team: { name: "A" },
    away_team: { name: "B" },
    time_utc: date(0),
    score_home: 2,
    score_away: 0,
    status: "started",
    id: "m_0",
  };
  const league = { id: "l_tr", country_code: "TUR", name: "Super Lig" };
  const calls: string[] = [];
  let fail = false, throttle = false;
  globalThis.fetch = (input, init) => {
    const url = String(input);
    calls.push(url);
    assertEquals(init?.redirect, "error");
    assertEquals(init?.signal instanceof AbortSignal, true);
    assertEquals(new Headers(init?.headers).get("X-API-KEY"), "dummy");
    const reply = (data: unknown) => Promise.resolve(Response.json({ data }));
    if (url.endsWith("/leagues")) {
      return reply({
        leagues: [{ ...league, country_code: "RS", id: "l_rs" }, league],
      });
    }
    if (url.endsWith("/leagues/l_tr/matches?status=all")) {
      if (fail) return Promise.resolve(new Response(null, { status: 429 }));
      return reply({
        league,
        matches: [
          { ...fixture, time_utc: date(-36), status: "finished" },
          { ...fixture, time_utc: date(36), status: "not_started" },
          { ...fixture, time_utc: date(37) },
          { ...fixture, time_utc: date(-37) },
          ...Array.from(
            { length: 11 },
            (_, i) => ({ ...fixture, id: "m_" + i }),
          ),
        ],
      });
    }
    const match_id = url.split("/").at(-2);
    if (match_id === "m_3") return Promise.reject(new Error("offline"));
    if (match_id === "m_4" && throttle) {
      return Promise.resolve(
        new Response(null, { status: 429, headers: { "Retry-After": "120" } }),
      );
    }
    if (match_id === "m_5") {
      return reply({
        match_id,
        live: true,
        status: "started",
        age_seconds: 1,
        stale: false,
        score_home: 2,
        score_away: 0,
        fetched_at: date(-1),
      });
    }
    return reply({
      match_id,
      live: true,
      status: "started",
      age_seconds: match_id === "m_2" ? 76 : 5,
      stale: match_id !== "m_0" && match_id !== "m_2",
      score_home: 1,
      score_away: 0,
    });
  };
  try {
    const base = { home: "A", away: "B" };
    const expected = [
      { ...base, time: date(-36), status: "finished", score: "2 – 0" },
      { ...base, time: date(36), status: "upcoming", score: "–" },
      {
        ...base,
        time: date(0),
        status: "live",
        score: "1 – 0",
        observedAt: now - 5000,
      },
    ];
    const state = {};
    for (const count of [11, 8]) {
      calls.length = 0;
      const start = Date.now();
      let pause = 0;
      assertEquals(
        await pitchRows(
          "dummy",
          now,
          async (until) => {
            pause = until;
          },
          203,
          state,
        ),
        expected,
      );
      assertEquals(pause >= start + 120000, throttle);
      assertEquals(calls.length, count);
      assertEquals(
        calls.filter((x) => x.endsWith("/live")).length,
        throttle ? 7 : 9,
      );
      throttle = true;
    }
    fail = true;
    await assertRejects(() => pitchRows("dummy", now), Error, "429");
  } finally {
    globalThis.fetch = original;
  }
});
Deno.test("idle league polls 96 times per day, wakes on kickoff, retries unresolved match", async () => {
  const original = globalThis.fetch;
  let requests = 0;
  const start = Date.now(), kickoff = start + 86400000 + 120000;
  globalThis.fetch = () => {
    requests++;
    return Promise.resolve(
      Response.json({
        data: {
          league: { id: "l_203" },
          matches: [{
            id: "m_1",
            time_utc: new Date(kickoff).toISOString(),
            status: "not_started",
            home_team: { name: "A" },
            away_team: { name: "B" },
          }],
        },
      }),
    );
  };
  try {
    const state: PitchState = { id: "l_203", expires: kickoff + 3600000 };
    for (let t = start; t < start + 86400000; t += 75000) {
      assertEquals(reservePitch(state, 203, t), true);
      assertEquals(
        (await pitchRows("test", t, undefined, 203, state)).length,
        1,
      );
      settlePitch(state, 203, t);
    }
    assertEquals(requests, 96);
    assertEquals(
      Object.values(state.usage ?? {}).reduce((a, b) => a + b, 0),
      96,
    );
    for (const t of [kickoff - 75000, kickoff, kickoff + 75000]) {
      assertEquals(
        (await pitchRows("test", t, undefined, 203, state)).length,
        t < kickoff ? 1 : 0,
      );
    }
    assertEquals(requests, 99);
  } finally {
    globalThis.fetch = original;
  }
});
Deno.test("idle expires when tomorrow's fixture enters the window", async () => {
  const original = globalThis.fetch, start = Date.now();
  const state: PitchState = { id: "l_203", expires: start + 86400000 };
  globalThis.fetch = () =>
    Promise.resolve(Response.json({
      data: {
        league: { id: "l_203" },
        matches: [{
          id: "m_1",
          time_utc: new Date(start + 36 * 3600000 + 120000).toISOString(),
          status: "not_started",
          home_team: { name: "A" },
          away_team: { name: "B" },
        }],
      },
    }));
  try {
    assertEquals(await pitchRows("test", start, undefined, 203, state), []);
    assertEquals(state.idle?.until, start + 120000);
    assertEquals(
      (await pitchRows("test", start + 120000, undefined, 203, state)).length,
      1,
    );
  } finally {
    globalThis.fetch = original;
  }
});
