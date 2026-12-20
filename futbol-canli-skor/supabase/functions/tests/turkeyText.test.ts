import { assertEquals } from "jsr:@std/assert@1";
import { turkeyResults } from "../_shared/turkeyText.ts";
import { openFootballFeed } from "../_shared/openFootballFeed.ts";

const sample = `Fri Aug 14 2026
 21:30   Galatasaray  2-2 (0-0)  Çorum
         A  0-0 (0-0)  B
Sun Dec 20
         Samsunspor   v   Gaziantep
Sun Jan 17 2027
 20:00   İstanbul  1-2 (0-1)  Trabzonspor`;
Deno.test("Turkish season year boundary, same-time final, provisional dates", () => {
  const rows = turkeyResults(sample, 2026);
  assertEquals(rows.map((r) => [r.date, r.time, r.score?.ft]), [
    ["2026-08-14", "21:30", [2, 2]],
    ["2026-08-14", "21:30", [0, 0]],
    ["2027-01-17", "20:00", [1, 2]],
  ]);
});
Deno.test("Turkish JSON 404 falls back to CC0 text, not provisional dates", async () => {
  const original = fetch;
  try {
    globalThis.fetch = (url) =>
      Promise.resolve(
        String(url).endsWith("2026-27_tr1.txt")
          ? new Response(sample)
          : new Response(null, { status: 404 }),
      );
    const rows = await openFootballFeed(
      new Date("2026-08-13"),
      new Date("2026-08-15"),
    );
    assertEquals(rows.map((r) => [r.league, r.home, r.kickoff]), [[
      203,
      "Galatasaray",
      "2026-08-14T18:30:00.000Z",
    ], [203, "A", "2026-08-14T18:30:00.000Z"]]);
  } finally {
    globalThis.fetch = original;
  }
});
