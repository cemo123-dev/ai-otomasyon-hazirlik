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
        init.headers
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
  try {
    for (
      const response of [
        Response.json([past], { status: 503 }),
        Response.json({}),
        new Response("invalid"),
        null,
      ]
    ) {
      globalThis.fetch = () =>
        response
          ? Promise.resolve(response)
          : Promise.reject(new DOMException("timeout", "TimeoutError"));
      if ((await openLigaFeed()).length) throw Error("unexpected matches");
    }
  } finally {
    globalThis.fetch = original;
  }
});
