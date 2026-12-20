import { assertEquals } from "jsr:@std/assert@1";
import { enabledLigaCodes, openLigaFeed } from "../_shared/openLigaFeed.ts";
import { selectFeeds } from "../_shared/feedSelection.ts";
const now = Date.parse("2026-12-20T18:00:00Z");
Deno.test("D50 only approved league codes; no duplicates or path injection", () => {
  assertEquals(enabledLigaCodes(), ["bl1"]);
  assertEquals(enabledLigaCodes("pl,ERE,ere,ucl,ucl2026,bl1,../foo"), [
    "bl1",
    "pl",
    "ERE",
    "ucl",
  ]);
});
Deno.test("D50 distinct feeds, timeout isolation, finalized archive and knockout safety", async () => {
  const original = globalThis.fetch;
  const base = {
    matchID: 42,
    matchDateTimeUTC: "2020-12-08T20:00:00Z",
    team1: { teamName: "A" },
    team2: { teamName: "B" },
    matchIsFinished: true,
    matchResults: [{ resultTypeID: 2, pointsTeam1: 2, pointsTeam2: 0 }],
  };
  try {
    globalThis.fetch = (url) => {
      const leagueShortcut = String(url).split("/").pop();
      if (leagueShortcut === "bl1") {
        return Promise.resolve(new Response(null, { status: 429 }));
      }
      return Promise.resolve(
        Response.json([{ ...base, leagueShortcut }, {
          ...base,
          leagueShortcut: "WCL",
        }, {
          ...base,
          matchID: 43,
          leagueShortcut,
          matchResults: [...base.matchResults, {
            resultTypeID: 4,
            resultTypeKind: "AfterPenalty",
          }],
        }]),
      );
    };
    const [de, pl, nl, cl] = await Promise.all(
      enabledLigaCodes("PL,ERE,ucl").map((code) => openLigaFeed(code)),
    );
    assertEquals([
      de.length,
      pl[0].league,
      nl[0].league,
      cl.length,
      cl[0].league,
    ], [0, 39, 88, 1, 2]);
    const match = { ...cl[0], kickoff: "2026-12-08T20:00Z" };
    assertEquals(selectFeeds([match], now).length, 0);
    assertEquals(selectFeeds([match], now, true).length, 1);
    assertEquals(
      selectFeeds([{ ...match, kickoff: "2026-12-01T20:00Z" }], now, true)
        .length,
      0,
    );
  } finally {
    globalThis.fetch = original;
  }
});
