import { assertEquals, assertRejects } from "jsr:@std/assert@1";
import { pitchRows, retryUntil } from "../_shared/pitch.ts";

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
  let fail = false;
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
    if (match_id === "m_4") {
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
    for (const count of [11, 10]) {
      calls.length = 0;
      const start = Date.now();
      let pause = 0;
      assertEquals(
        await pitchRows("dummy", now, async (until) => {
          pause = until;
        }),
        expected,
      );
      assertEquals(pause >= start + 120000, true);
      assertEquals(calls.length, count);
      assertEquals(calls.filter((x) => x.endsWith("/live")).length, 9);
    }
    fail = true;
    await assertRejects(() => pitchRows("dummy", now), Error, "429");
  } finally {
    globalThis.fetch = original;
  }
});
