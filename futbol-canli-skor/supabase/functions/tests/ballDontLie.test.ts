import { strict as assert } from "node:assert";
import { ballDontLie } from "../_shared/ballDontLie.ts";

const now = new Date("2026-01-01T21:05:00Z");
const game = {
  id: 12,
  datetime: "2025-12-31T21:00:00Z",
  date: "2025-12-31",
  home_team: { full_name: "Boston Celtics" },
  visitor_team: { full_name: "Miami Heat" },
  home_team_score: 103,
  visitor_team_score: 99,
  status: "Final",
  status_state: "final",
  private_field: "discard",
};

async function mock(response: () => Response, key = "mock") {
  const original = globalThis.fetch;
  const calls: Request[] = [];
  globalThis.fetch = (input, init) => {
    calls.push(new Request(input, init));
    return Promise.resolve(response());
  };
  try {
    return { rows: await ballDontLie(key, now), calls };
  } finally {
    globalThis.fetch = original;
  }
}

Deno.test("Istanbul boundaries, US dates, projection and stable IDs", async () => {
  const data = [
    game,
    game,
    { ...game, id: 13, status: "2nd Qtr", status_state: "in_progress" },
    {
      ...game,
      id: 14,
      status: "Scheduled",
      status_state: "scheduled",
      datetime: "2026-01-03T20:59:59Z",
      date: "2026-01-03",
      home_team_score: 0,
      visitor_team_score: 0,
    },
    { ...game, id: 15, datetime: "2025-12-31T20:59:59Z" },
    { ...game, id: 16, datetime: "2026-01-03T21:00:00Z", date: "2026-01-03" },
  ];
  const { rows, calls } = await mock(() => Response.json({ data }));
  assert.equal(calls.length, 1);
  assert.equal(calls[0].headers.get("Authorization"), "mock");
  assert(!calls[0].url.includes("mock"));
  assert.equal(calls[0].redirect, "error");
  assert.deepEqual(new URL(calls[0].url).searchParams.getAll("dates[]"), [
    "2025-12-31",
    "2026-01-01",
    "2026-01-02",
    "2026-01-03",
  ]);
  assert.deepEqual(
    rows.map((r) => [r.status_short, r.home_score, r.away_score]),
    [["FT", 103, 99], ["LIVE", 103, 99], ["NS", null, null]],
  );
  assert(
    rows.every((r) =>
      Number.isSafeInteger(r.fixture_id) && r.fixture_id < 0 &&
      r.league_id === null && r.sport_type === "nba" &&
      r.backup_source === "balldontlie"
    ),
  );
  assert(!JSON.stringify(rows).includes("discard"));
  assert.equal(
    rows[0].fixture_id,
    (await mock(() => Response.json({ data: [game] }))).rows[0].fixture_id,
  );
});

Deno.test("reject unsafe games and provider failures", async () => {
  const data = [
    { status: "Postponed" },
    { postponed: true },
    { status_state: "unknown" },
    { status: "Final pending" },
    { id: 1.5 },
    { date: "invalid" },
    { datetime: "2025-12-32T21:00:00Z" },
    { datetime: "2025-12-31T21:00:00" },
    { home_team_score: -1 },
    { visitor_team_score: "99" },
    { home_team: null },
  ].map((p) => ({ ...game, ...p }));
  for (
    const reply of [
      () => Response.json({ data }),
      () => Response.json({ data: {} }),
      () => new Response("bad"),
      () => new Response(null, { status: 429 }),
      () => {
        throw new Error("mock");
      },
    ]
  ) {
    assert.deepEqual((await mock(reply)).rows, []);
  }
  assert.equal(
    (await mock(() => Response.json({ data }), " ")).calls.length,
    0,
  );
});

Deno.test("hard pagination limit", async () => {
  let cursor = 0;
  const { calls, rows } = await mock(() =>
    Response.json({ data: [game], meta: { next_cursor: ++cursor } })
  );
  assert.equal(calls.length, 3);
  assert.equal(new URL(calls[2].url).searchParams.get("cursor"), "2");
  assert.deepEqual(rows, []);
});
