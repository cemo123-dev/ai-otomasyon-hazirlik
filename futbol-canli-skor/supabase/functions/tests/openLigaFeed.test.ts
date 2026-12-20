import { openLigaFeed } from "../_shared/openLigaFeed.ts";

const half = { resultTypeID: 1, pointsTeam1: 1, pointsTeam2: 0 };
const full = { ...half, resultTypeID: 2, pointsTeam1: 2 };
const past = {
  matchID: 83273,
  matchDateTimeUTC: "2020-12-18T19:30:00Z",
  team1: { teamName: "Bayern" },
  team2: { teamName: "Bremen" },
  matchIsFinished: true,
  matchResults: [half, full],
};

Deno.test("current Bundesliga matchday includes only final scores and future fixtures", async () => {
  const original = fetch;
  try {
    const future = {
      ...past,
      matchID: 42,
      matchDateTimeUTC: "2099-01-01T12:00:00Z",
      matchIsFinished: false,
      matchResults: [],
    };
    globalThis.fetch = (url, init) => {
      if (
        url !== "https://api.openligadb.de/getmatchdata/bl1" || !init?.signal ||
        !new Headers(init.headers).has("User-Agent") ||
        new Headers(init.headers).has("Authorization")
      ) throw Error("request");
      return Promise.resolve(Response.json([
        null,
        past,
        { ...past, matchIsFinished: false },
        { ...past, matchResults: [half] },
        { ...past, matchResults: [{ ...full, pointsTeam2: -1 }] },
        { ...future, matchDateTimeUTC: "invalid" },
        { ...future, team1: null },
        future,
      ]));
    };
    const matches = await openLigaFeed();
    const common = {
      source: "openliga",
      league: 78,
      home: "Bayern",
      away: "Bremen",
    };
    const expected = [
      {
        ...common,
        id: "83273",
        kickoff: "2020-12-18T19:30:00.000Z",
        status: "FT",
        homeScore: 2,
        awayScore: 0,
      },
      {
        ...common,
        id: "42",
        kickoff: "2099-01-01T12:00:00.000Z",
        status: "NS",
        homeScore: null,
        awayScore: null,
      },
    ];
    if (
      matches.length !== expected.length ||
      expected.some((row, i) =>
        Object.entries(row).some(([key, value]) =>
          Reflect.get(matches[i], key) !== value
        )
      )
    ) throw Error(JSON.stringify(matches));
  } finally {
    globalThis.fetch = original;
  }
});

Deno.test("HTTP, payload and timeout failures return empty results", async () => {
  const original = fetch;
  const originalNow = Date.now;
  let now = originalNow() - 3600000;
  Date.now = () => now;
  try {
    for (
      const response of [
        Response.json([past], { status: 503 }),
        Response.json({}),
        new Response("invalid"),
        null,
      ]
    ) {
      now += 301000;
      globalThis.fetch = () =>
        response
          ? Promise.resolve(response)
          : Promise.reject(new DOMException("timeout", "TimeoutError"));
      if ((await openLigaFeed()).length) throw Error("unexpected matches");
    }
  } finally {
    Date.now = originalNow;
    globalThis.fetch = original;
  }
});

Deno.test("one request selects an unambiguous Bundesliga final, including 0-0", async () => {
  const original = fetch;
  let calls = 0;
  const zero = { ...full, resultTypeKind: "After90Minutes", pointsTeam1: 0 };
  const invalid = [null, "0", false, -1, 1.5, 100];
  try {
    globalThis.fetch = () => {
      calls++;
      return Promise.resolve(Response.json([
        ...invalid.flatMap((value) => [
          { ...past, matchResults: [{ ...full, pointsTeam1: value }] },
          { ...past, matchResults: [{ ...full, pointsTeam2: value }] },
        ]),
        { ...past, matchResults: [full, zero] },
        { ...past, matchResults: [{ ...full, resultTypeKind: "HalfTime" }] },
        { ...past, matchResults: [{ ...full, resultTypeID: "2" }] },
        { ...past, matchDateTimeUTC: "2099-01-01T00:00:00Z" },
        { ...past, matchDateTimeUTC: "2024-02-31T00:00:00Z" },
        { ...past, leagueShortcut: "bl2" },
        { ...past, matchIsFinished: "true" },
        { ...past, matchID: 0 },
        { ...past, team2: { teamName: " bayern " } },
        { ...past, leagueShortcut: "bl1", matchResults: [zero, null, half] },
      ]));
    };
    const rows = await openLigaFeed();
    if (
      calls !== 1 || rows.length !== 1 || rows[0].status !== "FT" ||
      rows[0].homeScore !== 0 || rows[0].awayScore !== 0
    ) {
      throw Error(JSON.stringify({ calls, rows }));
    }
  } finally {
    globalThis.fetch = original;
  }
});
