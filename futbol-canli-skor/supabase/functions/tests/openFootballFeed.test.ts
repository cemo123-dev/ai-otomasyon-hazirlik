import { openFootballFeed } from "../_shared/openFootballFeed.ts";

Deno.test("season requests, DST, scores, filtering and partial availability", async () => {
  const original = fetch;
  const urls = new Set<string>();
  let calls = 0;
  globalThis.fetch = (input) => {
    const url = String(input);
    urls.add(url);
    calls++;
    if (url.endsWith("fr.1.json")) {
      return Promise.resolve(new Response(null, { status: 404 }));
    }
    const match = {
      team1: "A",
      team2: "B",
      time: "20:00",
      score: { ft: [0, 2] },
    };
    const matches = url.includes("2024-25")
      ? [
        { ...match, date: "2025-01-01" },
        { ...match, date: "2025-05-01", team1: "C" },
        { ...match, date: "2025-03-30", time: "01:30" },
        { ...match, date: "2025-04-01", time: null },
        { ...match, date: "2025-04-01", score: { ht: [1, 0] } },
        { ...match, date: "2025-04-01", score: undefined },
      ]
      : url.includes("2098-99")
      ? [{ ...match, date: "2098-08-01", score: undefined }]
      : [];
    return Promise.resolve(Response.json({ matches }));
  };
  try {
    const run = () =>
      openFootballFeed(new Date("2025-01-01"), new Date("2025-08-01"));
    const rows = await run();
    await run();
    if (calls !== 12 || urls.size !== 12) throw Error("season caching");
    const times = (id: number) =>
      rows.filter((m) => m.league === id).map((m) => m.kickoff.slice(11, 16))
        .join();
    if (
      times(39) !== "20:00,19:00" || times(203) !== "17:00,22:30,17:00" ||
      times(78) !== "19:00,00:30,18:00" || times(61)
    ) throw Error(JSON.stringify(rows));
    if (
      rows.some((m) =>
        m.homeScore !== 0 || m.awayScore !== 2 || m.status !== "FT"
      )
    ) throw Error("scores");
    const date = new Date("2098-08-01T19:00Z");
    const future = await openFootballFeed(date, date);
    if (
      future.length !== 1 || future[0].status !== "NS" ||
      future[0].homeScore !== null
    ) throw Error("future");
  } finally {
    globalThis.fetch = original;
  }
});
